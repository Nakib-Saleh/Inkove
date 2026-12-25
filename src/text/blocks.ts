// The handle beside a block: drag it to move the block, or tap it for a menu. Several blocks chosen together move as one.
import { Fragment, type Node } from 'prosemirror-model';
import { NodeSelection, Selection, TextSelection, type EditorState, type Transaction } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { BlockSelection, blocksBetween, removeRange, type Block } from './block-choice';
import { schema } from './schema';

const n = schema.nodes;
export type { Block };
/** How far in the blocks inside a toggle or a list item are. */
const INDENT = 26;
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

/** The blocks from the one at one height on the screen to the one at another, all in the one place that holds them. */
export function blocksAcross(view: EditorView, top: number, bottom: number): BlockSelection | null {
  let first: Block | null = null, last: Block | null = null, above: Block | null = null, below: Block | null = null;
  for (const b of blocksIn(view.state.doc)) {
    const box = boxOf(view, b);
    if (!box) continue;
    if (box.top <= top && box.bottom >= top) first = b;   // later ones are further inside
    if (box.top <= bottom && box.bottom >= bottom) last = b;
    if (!above && box.top >= top && box.top <= bottom) above = b;   // in the space between blocks
    if (box.bottom <= bottom && box.bottom >= top) below = b;
  }
  first ??= above; last ??= below;
  return first && last && last.pos >= first.pos ? blocksBetween(view.state.doc, first.pos, Math.max(first.pos + first.node.nodeSize, last.pos + last.node.nodeSize)) : null;
}

export interface Drop { pos: number; y: number; left: number; width: number }
const edges = (list: Block | Block[]) => { const all = Array.isArray(list) ? list : [list], last = all[all.length - 1]; return { all, from: all[0].pos, end: last.pos + last.node.nodeSize }; };
/**
 * Where blocks would go when they are let go at this place: the nearest place between blocks. Further right than the
 * start of a place inside the block above, it is that one instead: inside a toggle, or under a list item.
 */
export function dropAt(view: EditorView, moved: Block | Block[], y: number, x = -Infinity): Drop | null {
  const doc = view.state.doc, { from, end } = edges(moved), places: (Drop & { depth: number })[] = [];
  for (const b of blocksIn(doc)) {
    if (b.pos >= from && b.pos < end) continue;
    const box = boxOf(view, b);
    if (!box) continue;
    const depth = doc.resolve(b.pos).depth, below = b.pos + b.node.nodeSize, inner = { left: box.left + INDENT, width: box.width - INDENT, depth: depth + 1 };
    places.push({ pos: b.pos, y: box.top, left: box.left, width: box.width, depth });
    // Below an item with more inside it, the last one inside counts
    if (!(b.node.type === n.list_item && b.node.childCount > 1)) places.push({ pos: below, y: box.bottom, left: box.left, width: box.width, depth });
    // Into a toggle with nothing to go next to inside: closed, or open and empty. And under an item that has nothing under it yet.
    if (b.node.type === n.toggle && (!b.node.attrs.open || b.node.childCount === 1)) {
      const title = view.nodeDOM(b.pos + 1);
      places.push({ pos: below - 1, y: title instanceof HTMLElement ? title.getBoundingClientRect().bottom : box.bottom, ...inner });
    } else if (b.node.type === n.list_item && b.node.childCount === 1) places.push({ pos: below - 1, y: box.bottom, ...inner });
  }
  let best: (Drop & { depth: number }) | null = null, near = Infinity;
  for (const p of places) { const far = Math.abs(p.y - y); if (far < near - 0.5) { near = far; best = p; } }
  if (!best) return null;
  for (const p of places) if (p.depth > best.depth && Math.abs(p.y - best.y) <= 6 && p.left + 6 <= x) best = p;
  return { pos: best.pos, y: best.y, left: best.left, width: best.width };
}
/**
 * Moves blocks that are next to each other. List items stay items when they land outside a list, and other blocks become
 * items inside one. Several blocks stay chosen at their new place; one gets the cursor.
 */
export function moveBlock(state: EditorState, moved: Block | Block[], to: number): Transaction | null {
  const { all, from, end } = edges(moved);
  if (to >= from && to <= end) return null;
  const $to = state.doc.resolve(to), inList = $to.parent.type === n.bullet_list || $to.parent.type === n.ordered_list, source = state.doc.resolve(from).parent;
  let pieces = all.map(b => b.node);
  if (inList) {
    // In a list of checkboxes, they become checkboxes too
    const next = $to.parent.maybeChild($to.index()) ?? $to.parent.maybeChild($to.index() - 1), checked = next?.attrs.checked === null || next?.attrs.checked === undefined ? null : false;
    pieces = pieces.map(p => p.type === n.list_item ? p : n.list_item.create({ checked }, p));
  } else if (pieces[0].type === n.list_item) pieces = [(source.type === n.ordered_list ? n.ordered_list : n.bullet_list).create(null, pieces)];
  if (!$to.parent.canReplace($to.index(), $to.index(), Fragment.from(pieces))) return null;
  const tr = state.tr, size = pieces.reduce((s, p) => s + p.nodeSize, 0);
  // First where they go, then where they were, so that a place in the same list still fits.
  tr.insert(to, pieces);
  removeRange(tr, tr.mapping.map(from), tr.mapping.map(end));
  const at = tr.mapping.slice(1).map(to, -1);
  if (all.length > 1) { const $a = tr.doc.resolve(at), $b = tr.doc.resolve(at + size); if ($a.sameParent($b)) return tr.setSelection(new BlockSelection($a, $b)); }
  if (tr.doc.nodeAt(at)) tr.setSelection(Selection.near(tr.doc.resolve(at + 1)));
  return tr;
}
export function deleteBlock(state: EditorState, list: Block | Block[]) {
  const { from, end } = edges(list), tr = state.tr;
  removeRange(tr, from, end);
  return tr.setSelection(Selection.near(tr.doc.resolve(Math.min(from, tr.doc.content.size))));
}
/** A new line below a block, or below the last of several. Inside a list, the new line is an item too. */
export function lineBelow(state: EditorState, list: Block | Block[]) {
  const all = Array.isArray(list) ? list : [list], b = all[all.length - 1];
  const at = b.pos + b.node.nodeSize, line = n.paragraph.create(), tr = state.tr.insert(at, b.node.type === n.list_item ? n.list_item.create({ checked: b.node.attrs.checked === null ? null : false }, line) : line);
  return tr.setSelection(Selection.near(tr.doc.resolve(at + 1)));
}
/** A copy below. Copies of several blocks are chosen then. */
export function copyBlock(state: EditorState, list: Block | Block[]) {
  const { all, end } = edges(list), tr = state.tr.insert(end, all.map(b => b.node));
  if (all.length < 2) return tr;
  const $a = tr.doc.resolve(end), $b = tr.doc.resolve(end + all.reduce((s, b) => s + b.node.nodeSize, 0));
  return $a.sameParent($b) ? tr.setSelection(new BlockSelection($a, $b)) : tr;
}
/** Moves blocks one place up or down among their neighbours. */
export function shiftBlock(state: EditorState, list: Block | Block[], up: boolean): Transaction | null {
  const { all, from, end } = edges(list), $b = state.doc.resolve(from), other = up ? $b.nodeBefore : state.doc.resolve(end).nodeAfter;
  if (!other || other.type === n.toggle_title) return null;
  return moveBlock(state, all, up ? from - other.nodeSize : end + other.nodeSize);
}
/** One block chosen as a whole, or several. */
export const select = (state: EditorState, list: Block | Block[]) => {
  const { all, from, end } = edges(list);
  return state.tr.setSelection(all.length > 1 ? new BlockSelection(state.doc.resolve(from), state.doc.resolve(end)) : NodeSelection.create(state.doc, from));
};
/** The text of several blocks as one selection, so that "Turn into" changes all of them. */
export function textOf(state: EditorState, list: Block[]) {
  const { from, end } = edges(list), a = Selection.findFrom(state.doc.resolve(from), 1, true), b = Selection.findFrom(state.doc.resolve(end), -1, true);
  return a && b && b.from >= a.from ? state.tr.setSelection(TextSelection.between(a.$from, b.$to)) : null;
}
