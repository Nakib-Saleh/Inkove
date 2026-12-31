// A long press with a finger or the pen, or a right click, opens the menu of what was pressed, as in Notion and GoodNotes.
// One press at a time, so the state lives here and not in what is drawn: the menu that opens draws everything again.
import type { Anchor } from './bits';

const LONG = 480, SLIP = 10;
let timer = 0, start: { x: number; y: number } | null = null, held = false;
const stop = () => { clearTimeout(timer); start = null; };
/** The finger that opened the menu lifts: that is no tap on the link, nor on the menu, which can lie under it by now. The next touch counts again. */
function hold() {
  const over = () => { held = false; removeEventListener('pointerdown', over, true); removeEventListener('click', lift, true); };
  const lift = (e: MouseEvent) => { e.preventDefault(); e.stopImmediatePropagation(); over(); };
  held = true; addEventListener('pointerdown', over, true); addEventListener('click', lift, true);
}

/** What to put on a row or a card. `open` gets where the menu goes. */
export function holdMenu(open: (at: Anchor) => void) {
  return {
    onContextMenu: (e: React.MouseEvent) => {
      e.preventDefault();
      if (held) return;   // the long press opened it already
      stop(); open({ x: e.clientX, y: e.clientY, w: 0, h: 0 });
    },
    onPointerDown: (e: React.PointerEvent) => {
      stop();
      if (e.pointerType === 'mouse') return;
      start = { x: e.clientX, y: e.clientY };
      const el = e.currentTarget;
      timer = window.setTimeout(() => { start = null; hold(); const r = el.getBoundingClientRect(); open({ x: r.left, y: r.top, w: r.width, h: r.height }); }, LONG);
    },
    onPointerMove: (e: React.PointerEvent) => { if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > SLIP) stop(); },
    onPointerUp: stop, onPointerCancel: stop,
  };
}
