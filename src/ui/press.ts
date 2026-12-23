// Buttons around the page that answer the first tap. A browser only makes a click of a touch when it is the only one on the
// screen and hardly moves. While writing, a hand rests on the page and a pen slips a little, so many taps on the pens were
// lost. Here the touch itself presses the button. Lists, the text and everything that is dragged are left to the browser.
import { penIsDown } from '../ink/pen';

const BARS = '.topbar, .pen-bar, .popover, .selbar, .tablebar, .pad-bar, .where, .add-page, .tape-buttons, .shelf, .window-bar, .desk-bar';
const NEAR = 12, LONG = 1200, HAND = 80;   // px around a button that still count, ms after which it is a resting hand, and px that only a hand covers
const down = new Map<number, { button: HTMLElement; x: number; y: number; t: number; scrolls: boolean }>();

/** The button that was just pressed here. If the browser clicks it as well, that is the same tap. */
let pressed: { button: HTMLElement; until: number } | null = null;

const isScrolled = (from: Element) => {
  for (let e: Element | null = from; e && !e.matches(BARS); e = e.parentElement) if (scrollable(e)) return true;
  return scrollable(from.closest(BARS)!);
};
const scrollable = (e: Element) => (e.scrollHeight > e.clientHeight + 1 || e.scrollWidth > e.clientWidth + 1) && /auto|scroll/.test(getComputedStyle(e).overflow);

/** Presses it the way a click does: what listens for the mouse first can keep the cursor in the text. */
function press(button: HTMLElement) {
  const goes = button.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true })), on = document.activeElement;
  if (goes && on instanceof HTMLElement && on !== document.body && !button.contains(on) && !on.closest('dialog')) on.blur();
  button.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true }));
  button.click();
}

export function quickButtons() {
  document.addEventListener('touchstart', e => {
    for (const t of e.changedTouches) {
      const button = t.target instanceof Element ? t.target.closest<HTMLElement>('button, a[href]') : null;
      if (!button?.closest(BARS) || (button as HTMLButtonElement).disabled || penIsDown() || Math.max(t.radiusX || 0, t.radiusY || 0) * 2 > HAND) continue;
      down.set(t.identifier, { button, x: t.clientX, y: t.clientY, t: e.timeStamp, scrolls: isScrolled(button) });
    }
  }, { capture: true, passive: true });
  document.addEventListener('touchend', e => {
    for (const t of e.changedTouches) {
      const d = down.get(t.identifier);
      if (!down.delete(t.identifier) || !d || !d.button.isConnected || e.timeStamp - d.t > LONG) continue;
      const r = d.button.getBoundingClientRect(), { clientX: x, clientY: y } = t;
      if (d.scrolls ? Math.hypot(x - d.x, y - d.y) > NEAR : x < r.left - NEAR || x > r.right + NEAR || y < r.top - NEAR || y > r.bottom + NEAR) continue;
      if (e.cancelable) e.preventDefault();
      press(d.button);
      pressed = { button: d.button, until: performance.now() + 500 };
    }
  }, { capture: true, passive: false });
  document.addEventListener('touchcancel', e => { for (const t of e.changedTouches) down.delete(t.identifier); }, { capture: true, passive: true });
  document.addEventListener('click', e => {
    if (e.isTrusted && pressed && performance.now() < pressed.until && e.target instanceof Node && pressed.button.contains(e.target)) { e.preventDefault(); e.stopImmediatePropagation(); }
    if (e.isTrusted) pressed = null;
  }, { capture: true });
}
