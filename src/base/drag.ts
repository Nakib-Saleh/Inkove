// Dragging cards, columns and days. A mouse or pen picks something up as soon as it moves; a finger has to rest on it
// first, because a moving finger scrolls.
const HOLD_MS = 260, FAR = 6, EDGE = 56;

/** True while something is carried. Lists keep everything they show until it is let go. */
export let carrying = false;
/**
 * For what holds things to drag, as its `ref`. Once something is picked up, moving must not scroll, and the pen never scrolls
 * from a card. Safari needs to know before the first touch that someone may say so, so this stays on.
 */
export function steady(el: HTMLElement | null) {
  if (!el) return;
  const still = (e: TouchEvent) => { if (carrying || ((e.touches[0] as Touch & { touchType?: string } | undefined)?.touchType === 'stylus' && e.target instanceof Element && e.target.closest('.base-hold'))) e.preventDefault(); };
  el.addEventListener('touchmove', still, { passive: false });
  return () => el.removeEventListener('touchmove', still);
}
export interface Carry { start?: () => void; move: (x: number, y: number) => void; end: (dropped: boolean, x: number, y: number) => void }

/** Called when a pointer goes down on something that can be dragged. `ghost` is what follows the pointer, and `scrollers` move when it is held near their edges. */
export function pickUp(e: React.PointerEvent, ghost: HTMLElement, scrollers: (HTMLElement | null)[], on: Carry) {
  if (e.button || carrying || !e.isPrimary) return;
  const { pointerId, pointerType } = e, stop = new AbortController(), { signal } = stop;
  const touch = pointerType === 'touch', x0 = e.clientX, y0 = e.clientY, box = ghost.getBoundingClientRect();
  let x = x0, y = y0, copy: HTMLElement | null = null, frame = 0;
  const place = () => { copy!.style.transform = `translate(${box.left + x - x0}px, ${box.top + y - y0}px) rotate(1.2deg)`; };
  const begin = () => {
    carrying = true;
    copy = ghost.cloneNode(true) as HTMLElement;
    copy.classList.add('base-carried'); copy.removeAttribute('data-row'); copy.style.cssText = `position: fixed; left: 0; top: 0; width: ${box.width}px; height: ${box.height}px;`;
    document.body.append(copy); document.body.classList.add('dragging'); ghost.classList.add('base-lifted');
    getSelection()?.removeAllRanges();
    on.start?.(); place(); on.move(x, y);
    frame = requestAnimationFrame(near);
  };
  /** Scrolls while it is held near an edge. */
  const near = () => {
    let moved = false;
    for (const s of scrollers) {
      if (!s) continue;
      const r = s.getBoundingClientRect(), pull = (at: number, from: number, to: number) => at < from + EDGE ? at - from - EDGE : at > to - EDGE ? at - to + EDGE : 0;
      const dx = s.scrollWidth > s.clientWidth ? pull(x, Math.max(0, r.left), Math.min(innerWidth, r.right)) : 0, dy = s.scrollHeight > s.clientHeight ? pull(y, Math.max(0, r.top), Math.min(innerHeight, r.bottom)) : 0;
      if (dx || dy) { const l = s.scrollLeft, t = s.scrollTop; s.scrollLeft += dx / 5; s.scrollTop += dy / 5; moved ||= l !== s.scrollLeft || t !== s.scrollTop; }
    }
    if (moved) on.move(x, y);
    frame = requestAnimationFrame(near);
  };
  const finish = (dropped: boolean) => {
    stop.abort(); clearTimeout(timer); cancelAnimationFrame(frame);
    if (!copy) return;
    carrying = false;
    copy.remove(); document.body.classList.remove('dragging'); ghost.classList.remove('base-lifted');
    // The click that follows a drag must not open it.
    addEventListener('click', c => { c.stopPropagation(); c.preventDefault(); }, { capture: true, once: true, signal: AbortSignal.timeout(80) });
    on.end(dropped, x, y);
  };
  const timer = touch ? window.setTimeout(begin, HOLD_MS) : 0;
  addEventListener('pointermove', m => {
    if (m.pointerId !== pointerId) return;
    x = m.clientX; y = m.clientY;
    if (copy) { m.preventDefault(); place(); on.move(x, y); return; }
    if (Math.hypot(x - x0, y - y0) < FAR) return;
    if (touch) finish(false); else begin();
  }, { signal });
  addEventListener('pointerup', m => { if (m.pointerId === pointerId) finish(true); }, { signal });
  addEventListener('pointercancel', m => { if (m.pointerId === pointerId) finish(false); }, { signal });
  addEventListener('keydown', k => { if (k.key === 'Escape' && copy) { k.preventDefault(); k.stopPropagation(); finish(false); } }, { signal, capture: true });
}
