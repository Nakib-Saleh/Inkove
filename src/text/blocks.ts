// The handle beside a block: drag it to move the block, or tap it for a menu.
import type { Node } from 'prosemirror-model';
import { NodeSelection, Selection, type EditorState, type Transaction } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { schema } from './schema';

const n = schema.nodes;
export interface Block { pos: number; node: Node }
/** What can be moved on its own: whole blocks, and single list items. */
const movable = (parent: Node, child: Node) => child.type === n.list_item || (child.type !== n.bullet_list && child.type !== n.ordered_list && child.type !== n.toggle_title && (parent.type === n.doc || parent.type === n.toggle || parent.type === n.blockquote));

export function blocksIn(doc: Node): Block[] {
  const out: Block[] = [];
  doc.descendants((node, pos, parent) => { if (movable(parent!, node)) out.push({ pos, node }); return !node.isTextblock && node.type !== n.table; });
  return out;
}
/** The smallest movable block around a place in the text. */
export function blockAt(doc: Node, pos: number): Block | null {
  const $pos = doc.resolve(pos);
  if ($pos.nodeAfter && !$pos.nodeAfter.isText && $pos.depth === 0) return { pos, node: $pos.nodeAfter };
  for (let d = $pos.depth; d > 0; d--) if (movable($pos.node(d - 1), $pos.node(d))) return { pos: $pos.before(d), node: $pos.node(d) };
  return null;
}
const boxOf = (view: EditorView, b: Block) => { const dom = view.nodeDOM(b.pos); return dom instanceof HTMLElement && dom.offsetParent !== null ? dom.getBoundingClientRect() : null; };
/** The first line of a block, to put the handle next to. */
export function lineOf(view: EditorView, b: Block): { left: number; top: number; height: number } | null {
  const box = boxOf(view, b);
  if (!box) return null;
  const dom = view.nodeDOM(b.pos) as HTMLElement, text = b.node.isTextblock ? dom : dom.querySelector('p, h1, h2, h3, h4, h5, h6, summary, .title') ?? dom;
  const style = getComputedStyle(text), line = parseFloat(style.lineHeight) || 24, top = text.getBoundingClientRect().top + parseFloat(style.paddingTop);
  // Bullets, numbers and checkboxes hang to the left of a list item, so the handle goes past them.
  return { left: box.left - (b.node.type === n.list_item ? 22 : 0), top: b.node.isAtom || b.node.type === n.table || b.node.type === n.code_block ? box.top : top, height: Math.min(line, box.height) };
}
/** The block at a height on the screen. */
export function blockNear(view: EditorView, y: number): Block | null {
  let best: Block | null = null;
  for (const b of blocksIn(view.state.doc)) { const box = boxOf(view, b); if (box && box.top <= y && box.bottom >= y) best = b; }   // later ones are further inside
  return best;
}

export interface Drop { pos: number; y: number; left: number; width: number }
/** Where a block would go when it is let go at this height. */
export function dropAt(view: EditorView, moved: Block, y: number): Drop | null {
  let best: Drop | null = null, near = Infinity;
  const doc = view.state.doc, end = moved.pos + moved.node.nodeSize;
  for (const b of blocksIn(doc)) {
    if (b.pos >= moved.pos && b.pos < end) continue;
    const box = boxOf(view, b);
    if (!box) continue;
    const below = b.pos + b.node.nodeSize, open = b.node.type === n.list_item && b.node.childCount > 1 ? null : box.bottom;   // below an item with more inside it, the last one inside counts
    for (const [pos, at] of [[b.pos, box.top], [below, open]] as const) {
      if (at === null) continue;
      const far = Math.abs(at - y);
      if (far < near - 0.5) { near = far; best = { pos, y: at, left: box.left, width: box.width }; }
    }
  }
  return best;
}
/** Moves a block. A list item stays one when it lands outside a list, and other blocks become items inside one. */
export function moveBlock(state: EditorState, moved: Block, to: number): Transaction | null {
  const { pos, node } = moved, end = pos + node.nodeSize;
  if (to >= pos && to <= end) return null;
  const $to = state.doc.resolve(to), inList = $to.parent.type === n.bullet_list || $to.parent.type === n.ordered_list, from = state.doc.resolve(pos).parent;
  let piece: Node = node;
  if (inList && node.type !== n.list_item) piece = n.list_item.create(null, node);
  else if (!inList && node.type === n.list_item) piece = (from.type === n.ordered_list ? n.ordered_list : n.bullet_list).create(null, node);
  if (!$to.parent.canReplaceWith($to.index(), $to.index(), piece.type)) return null;
  const tr = state.tr;
  // First where it goes, then where it was, so that a place in the same list still fits.
  tr.insert(to, piece);
  remove(tr, tr.mapping.map(pos), node);
  const at = tr.mapping.slice(1).map(to, -1);
  if (tr.doc.nodeAt(at)) tr.setSelection(Selection.near(tr.doc.resolve(at + 1)));
  return tr;
}
/** Takes out a block, with the list or quote around it when nothing else is in there. */
export function remove(tr: Transaction, pos: number, node: Node) {
  let $at = tr.doc.resolve(pos), end = pos + node.nodeSize;
  while ($at.depth > 0 && $at.parent.childCount === 1) { pos = $at.before(); end = $at.after(); $at = tr.doc.resolve(pos); }
  if ($at.depth === 0 && $at.parent.childCount === 1) tr.replaceWith(pos, end, n.paragraph.create()); else tr.delete(pos, end);
}
export function deleteBlock(state: EditorState, b: Block) { const tr = state.tr; remove(tr, b.pos, b.node); return tr.setSelection(Selection.near(tr.doc.resolve(Math.min(b.pos, tr.doc.content.size)))); }
/** A new line below a block. Inside a list, the new line is an item too. */
export function lineBelow(state: EditorState, b: Block) {
  const at = b.pos + b.node.nodeSize, line = n.paragraph.create(), tr = state.tr.insert(at, b.node.type === n.list_item ? n.list_item.create({ checked: b.node.attrs.checked === null ? null : false }, line) : line);
  return tr.setSelection(Selection.near(tr.doc.resolve(at + 1)));
}
export function copyBlock(state: EditorState, b: Block) { const at = b.pos + b.node.nodeSize; return state.tr.insert(at, b.node); }
/** Moves a block one place up or down among its neighbours. */
export function shiftBlock(state: EditorState, b: Block, up: boolean): Transaction | null {
  const $b = state.doc.resolve(b.pos), i = $b.index(), other = $b.parent.maybeChild(i + (up ? -1 : 1));
  if (!other || other.type === n.toggle_title) return null;
  return moveBlock(state, b, up ? b.pos - other.nodeSize : b.pos + b.node.nodeSize + other.nodeSize);
}
export const select = (state: EditorState, b: Block) => state.tr.setSelection(NodeSelection.create(state.doc, b.pos));
