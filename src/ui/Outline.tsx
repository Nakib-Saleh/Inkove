// The headings of a typed page, as short lines at its right edge. Pointing at them, or a tap, shows them with their
// words, and a click goes there. Only in the empty space beside the text, so it never covers what the pen writes on.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import type { Node } from 'prosemirror-model';
import type { EditorView } from 'prosemirror-view';
import { schema } from '../text/schema';

const n = schema.nodes;
export interface Head { pos: number; level: number; text: string }
/** Formulas in a heading show as what was written for them. */
const words = (node: Node) => node.textBetween(0, node.content.size, ' ', leaf => (leaf.attrs.tex as string | undefined) ?? '').replace(/\s+/g, ' ').trim();
const levelOf = (node: Node) => node.type === n.heading || node.type === n.toggle_title ? Number(node.attrs.level) || 0 : 0;

/** The headings that can be seen, in order: not those inside a closed toggle, although its own title counts. */
export function headsOf(doc: Node): Head[] {
  const out: Head[] = [];
  const add = (node: Node, pos: number) => { const level = levelOf(node), text = level ? words(node) : ''; if (text) out.push({ pos, level: Math.min(level, 3), text }); };
  doc.descendants((node, pos) => {
    if (node.isTextblock) { add(node, pos); return false; }
    if (node.type === n.toggle && !node.attrs.open) { add(node.firstChild!, pos + 1); return false; }
    return node.type !== n.table && !node.isAtom;
  });
  return out;
}

interface Room { right: number; top: number; height: number }
const SPACE = 40;   // the least room beside the text it needs

export function Outline({ view, doc, scroller, body }: { view: EditorView; doc: Node; scroller: RefObject<HTMLDivElement | null>; body: RefObject<HTMLDivElement | null> }) {
  const heads = useMemo(() => headsOf(doc), [doc]);
  const [room, setRoom] = useState<Room | null>(null), [open, setOpen] = useState(false), [at, setAt] = useState(-1);
  const box = useRef<HTMLDivElement>(null), shut = useRef(0), touch = useRef(false);
  const shown = heads.length >= 2 && room !== null;

  useEffect(() => {
    const s = scroller.current, b = body.current;
    if (!s || !b) return;
    const look = () => {
      const sr = s.getBoundingClientRect(), bar = s.offsetWidth - s.clientWidth, free = sr.right - bar - b.getBoundingClientRect().right;
      const next = free >= SPACE ? { right: bar + Math.min(14, free / 4), top: s.offsetTop + 12, height: s.clientHeight - 24 } : null;
      setRoom(old => old && next && old.right === next.right && old.top === next.top && old.height === next.height ? old : next);
    };
    const sized = new ResizeObserver(look);
    sized.observe(s); sized.observe(b); look();
    return () => sized.disconnect();
  }, [scroller, body]);

  // The heading of the part of the page at the top of the screen
  useEffect(() => {
    const s = scroller.current;
    if (!shown || !s) return;
    let frame = 0;
    const look = () => {
      frame = 0;
      const top = s.getBoundingClientRect().top + 80;
      let i = -1;
      for (let k = 0; k < heads.length; k++) { const dom = view.nodeDOM(heads[k].pos); if (!(dom instanceof HTMLElement)) continue; if (dom.getBoundingClientRect().top > top) break; i = k; }
      setAt(i);
    };
    const soon = () => { if (!frame) frame = requestAnimationFrame(look); };
    s.addEventListener('scroll', soon, { passive: true }); soon();
    return () => { s.removeEventListener('scroll', soon); cancelAnimationFrame(frame); };
  }, [shown, heads, view, scroller]);

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as globalThis.Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', away, true); document.addEventListener('keydown', key);
    return () => { document.removeEventListener('pointerdown', away, true); document.removeEventListener('keydown', key); };
  }, [open]);
  useLayoutEffect(() => { if (open) box.current?.querySelector('.here')?.scrollIntoView({ block: 'nearest' }); }, [open]);
  useEffect(() => () => clearTimeout(shut.current), []);
  if (!shown) return null;

  const go = (h: Head) => {
    const s = scroller.current, dom = view.nodeDOM(h.pos);
    if (!s || !(dom instanceof HTMLElement)) return;
    s.scrollTo({ top: s.scrollTop + dom.getBoundingClientRect().top - s.getBoundingClientRect().top - 24, behavior: 'smooth' });
    if (touch.current) setOpen(false);
  };
  const gap = Math.max(2, Math.min(9, (room.height - 40) / heads.length - 2));
  return (
    <div className="outline" style={{ right: room.right, top: room.top, height: room.height }}>
      <div ref={box} className="outline-in"
        onPointerDown={e => { touch.current = e.pointerType !== 'mouse'; }}
        onPointerEnter={e => { if (e.pointerType !== 'mouse') return; clearTimeout(shut.current); setOpen(true); }}
        onPointerLeave={e => { if (e.pointerType === 'mouse') shut.current = window.setTimeout(() => setOpen(false), 200); }}
        onMouseDown={e => e.preventDefault()}>
        {open
          ? <nav className="outline-list" aria-label="Headings on this page" style={{ maxHeight: room.height }}>
            {heads.map((h, i) => <button key={h.pos} className={`l${h.level}${i === at ? ' here' : ''}`} onClick={() => go(h)}>{h.text}</button>)}
          </nav>
          : <button className="outline-lines" aria-label="Headings on this page" aria-expanded="false" style={{ gap }} onClick={() => setOpen(true)}>
            {heads.map((h, i) => <i key={h.pos} className={`l${h.level}${i === at ? ' here' : ''}`} />)}
          </button>}
      </div>
    </div>
  );
}
