// A place in a typed page that means the same on a screen of another size: something in the text, and how far below the top of
// the screen it is. The text wraps differently there, so how far the page is scrolled says nothing.
import type { EditorView } from 'prosemirror-view';
import type { Spot } from '../ui/here';

/** Where on the screen a position in the text begins. What is in a closed toggle is where the toggle is. */
function topOf(view: EditorView, pos: number): number | null {
  const { node, offset } = view.domAtPos(pos), child = node.childNodes[offset];
  let el = child instanceof Element ? child : node instanceof Element ? node : node.parentElement;
  if (el?.getClientRects().length) return view.coordsAtPos(pos).top;
  while (el && !el.getClientRects().length) el = el.parentElement;
  return el && view.dom.contains(el) ? el.getBoundingClientRect().top : null;
}
export function placeIn(view: EditorView, scroll: HTMLElement): Spot | null {
  const box = scroll.getBoundingClientRect(), text = view.dom.getBoundingClientRect(), { head } = view.state.selection, cursor = topOf(view, head);
  // The line with the cursor when that is in sight, or else what is at the top.
  if (cursor !== null && cursor >= box.top && cursor < box.bottom - 30) return { pos: head, down: Math.round(cursor - box.top) };
  const at = view.posAtCoords({ left: text.left + 30, top: Math.max(box.top + 10, text.top + 2) });
  if (!at) return null;
  // Handwriting, a picture or a formula is one thing, however tall it is.
  const whole = at.inside >= 0 && view.state.doc.nodeAt(at.inside)?.isAtom, pos = whole ? at.inside : at.pos, top = topOf(view, pos);
  return top === null ? null : { pos, down: Math.round(top - box.top) };
}
export function goToPlace(view: EditorView, scroll: HTMLElement, { pos, down = 0 }: Spot) {
  const go = () => {
    const top = view.isDestroyed || pos === undefined ? null : topOf(view, Math.max(0, Math.min(view.state.doc.content.size, Math.round(pos))));
    if (top !== null) scroll.scrollTop += top - scroll.getBoundingClientRect().top - Math.min(down, scroll.clientHeight * 0.6);
  };
  go();
  // What is above it, such as the details of a row or a picture, can still be coming in.
  const was = scroll.scrollTop;
  setTimeout(() => { if (scroll.scrollTop === was) go(); }, 300);
}
