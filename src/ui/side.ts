// A typed page with a notebook beside it. Both listen to keys and pasting, so only the side that was used last acts on them.
// And what is chosen in the notebook can go into the page, at its cursor.
import type { Win } from '../data/window-id';

let last: Element | null = null;
const note = (e: Event) => { last = e.target instanceof Element ? e.target : null; };
addEventListener('pointerdown', note, true); addEventListener('focusin', note, true);

/** Whether keys and pasting are for the view in `root`. Without a notebook beside a page there is only one view. */
export function usedHere(root: Element | null) {
  const pane = root?.closest('main.pair > .pane');
  if (!pane) return true;
  const used = last?.isConnected ? last.closest('main.pair > .pane') : null;
  return used ? used === pane : pane.classList.contains('page-pane');
}
/** The typed page, while a notebook is beside it: puts a window onto part of a notebook page at its cursor, or where it was dropped. */
export const pair: { put: ((win: Win, at?: { x: number; y: number }) => void) | null } = { put: null };
/** Whether a point on the screen is on the typed page beside, and not on the notebook that may lie over it. */
export const onPage = (x: number, y: number) => !!pair.put && Number.isFinite(x + y) && !!document.elementFromPoint(x, y)?.closest('main.pair > .page-pane');
