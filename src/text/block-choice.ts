// Several blocks chosen together, as whole blocks, to move, copy or delete at once. They are chosen by dragging
// the mouse down the space beside the text, by Escape for the blocks the cursor or the selected text is in,
// and by a click with Shift on the handle of another block.
import { Slice, type Node, type ResolvedPos } from 'prosemirror-model';
import { Plugin, Selection, TextSelection, type EditorState, type Transaction } from 'prosemirror-state';
import type { Mappable } from 'prosemirror-transform';
import { Decoration, DecorationSet } from 'prosemirror-view';
import { schema } from './schema';

const n = schema.nodes;
export interface Block { pos: number; node: Node }
/** What blocks can be chosen together in. */
export const holds = (node: Node) => node.type === n.doc || node.type === n.toggle || node.type === n.blockquote || node.type === n.bullet_list || node.type === n.ordered_list;
const fits = ($from: ResolvedPos, $to: ResolvedPos) => $to.pos > $from.pos && $from.sameParent($to) && holds($from.parent) && !($from.parent.type === n.toggle && $from.index() === 0);

export class BlockSelection extends Selection {
  constructor($from: ResolvedPos, $to: ResolvedPos) { super($from, $to); }
  /** The blocks, in order. */
  get blocks(): Block[] {
    const out: Block[] = [], parent = this.$from.parent;
    for (let i = this.$from.index(), pos = this.from; i < this.$to.index(); i++) { const node = parent.child(i); out.push({ pos, node }); pos += node.nodeSize; }
    return out;
  }
  map(doc: Node, mapping: Mappable): Selection {
    const $from = doc.resolve(mapping.map(this.from, 1)), $to = doc.resolve(mapping.map(this.to, -1));
    return fits($from, $to) ? new BlockSelection($from, $to) : Selection.near($from);
  }
  content() { return this.$from.doc.slice(this.from, this.to, true); }
  /** Deleting takes out the list or quote around them too when nothing else is in there. */
  replace(tr: Transaction, content = Slice.empty) {
    if (content.size) { super.replace(tr, content); return; }
    const from = tr.mapping.map(this.from, 1), to = tr.mapping.map(this.to, -1);
    removeRange(tr, from, to);
    tr.setSelection(Selection.near(tr.doc.resolve(Math.min(tr.mapping.map(from, -1), tr.doc.content.size))));
  }
  eq(other: Selection): boolean { return other instanceof BlockSelection && other.from === this.from && other.to === this.to; }
  toJSON() { return { type: 'blocks', anchor: this.from, head: this.to }; }
  static fromJSON(doc: Node, json: { anchor: number; head: number }) { return new BlockSelection(doc.resolve(json.anchor), doc.resolve(json.head)); }
  getBookmark() { return new BlockBookmark(this.from, this.to); }
}
BlockSelection.prototype.visible = false;
Selection.jsonID('blocks', BlockSelection);

class BlockBookmark {
  constructor(readonly from: number, readonly to: number) {}
  map(mapping: Mappable) { return new BlockBookmark(mapping.map(this.from, 1), mapping.map(this.to, -1)); }
  resolve(doc: Node) { const $from = doc.resolve(this.from), $to = doc.resolve(this.to); return fits($from, $to) ? new BlockSelection($from, $to) : Selection.near($from); }
}

/** The whole blocks between two places, next to each other in the one place that holds them all. */
export function blocksBetween(doc: Node, a: number, b: number): BlockSelection | null {
  const $a = doc.resolve(Math.min(a, b)), $b = doc.resolve(Math.max(a, b)), range = $a.blockRange($b, holds);
  if (!range) return null;
  // The title of a toggle is not a block of its own: then the toggle is chosen
  if (range.parent.type === n.toggle && range.startIndex === 0) {
    const at = range.$from.before(range.depth);
    return blocksBetween(doc, at, at + range.parent.nodeSize);
  }
  const $start = doc.resolve(range.start), $end = doc.resolve(range.end);
  return fits($start, $end) ? new BlockSelection($start, $end) : null;
}
/** The blocks a selection is in. One block is chosen as a whole only when `one` is true. */
export function chosenBlocks(state: EditorState, one = false): Block[] | null {
  const sel = state.selection;
  if (sel instanceof BlockSelection) return sel.blocks;
  const range = blocksBetween(state.doc, sel.from, sel.to), list = range?.blocks ?? [];
  return list.length > 1 || (one && list.length) ? list : null;
}
export const chooseBlocks = (state: EditorState, list: Block[]) => {
  const last = list[list.length - 1];
  return state.tr.setSelection(new BlockSelection(state.doc.resolve(list[0].pos), state.doc.resolve(last.pos + last.node.nodeSize)));
};

/**
 * Takes out blocks next to each other, with the list or quote around them when nothing else is in there.
 * When that would leave the page empty, an empty line stays.
 */
export function removeRange(tr: Transaction, from: number, to: number) {
  let $from = tr.doc.resolve(from), $to = tr.doc.resolve(to);
  while ($from.depth > 0 && $from.index() === 0 && $to.index() === $to.parent.childCount && $from.parent.type !== n.toggle) {
    from = $from.before(); to = $to.after(); $from = tr.doc.resolve(from); $to = tr.doc.resolve(to);
  }
  if ($from.depth === 0 && $from.index() === 0 && $to.index() === $to.parent.childCount) tr.replaceWith(from, to, n.paragraph.create());
  else tr.delete(from, to);
}

/** What is typed with blocks chosen takes their place, on a line of the same kind: an item in a list, with a checkbox after one. */
function typedOver(state: EditorState, sel: BlockSelection, text: string) {
  const last = sel.blocks[sel.blocks.length - 1].node, line = n.paragraph.create(null, text ? schema.text(text) : null);
  const block = last.type === n.list_item ? n.list_item.create({ checked: last.attrs.checked === null ? null : false }, line) : line;
  const tr = state.tr.replaceWith(sel.from, sel.to, block);
  return tr.setSelection(TextSelection.create(tr.doc, sel.from + (block === line ? 1 : 2) + text.length)).scrollIntoView();
}

/** Shows the chosen blocks. Escape chooses the blocks the cursor or the selected text is in, and again puts the cursor back. */
export const blockChoice = new Plugin({
  props: {
    decorations(state) {
      const sel = state.selection;
      if (!(sel instanceof BlockSelection)) return null;
      return DecorationSet.create(state.doc, sel.blocks.map(b => Decoration.node(b.pos, b.pos + b.node.nodeSize, { class: 'chosen-block' })));
    },
    handleKeyDown(view, e) {
      if (e.key !== 'Escape' || e.isComposing || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return false;
      const { state } = view, sel = state.selection;
      if (sel instanceof BlockSelection) { view.dispatch(state.tr.setSelection(Selection.near(state.doc.resolve(sel.to), -1))); return true; }
      if (!(sel instanceof TextSelection) && sel.constructor !== Selection && !('node' in sel)) return false;
      const range = blocksBetween(state.doc, sel.from, sel.to);
      if (!range) return false;
      view.dispatch(state.tr.setSelection(range));
      return true;
    },
    // A key on a keyboard
    handleKeyPress(view, e) {
      const sel = view.state.selection, text = e.charCode ? String.fromCharCode(e.charCode) : '';
      if (!(sel instanceof BlockSelection) || !text || /[\r\n]/.test(text) || e.ctrlKey || e.metaKey) return false;
      view.dispatch(typedOver(view.state, sel, text));
      return true;
    },
    handleDOMEvents: {
      // The keyboard on the screen, dictation and others write without a key, into the browser's hidden selection
      beforeinput(view, e) {
        const input = e as InputEvent, sel = view.state.selection;
        if (!(sel instanceof BlockSelection) || input.inputType !== 'insertText' || !input.data) return false;
        input.preventDefault();
        view.dispatch(typedOver(view.state, sel, input.data));
        return true;
      },
      // What a keyboard puts together from several keys, such as Bangla, goes into the empty line in their place
      compositionstart(view) {
        const sel = view.state.selection;
        if (sel instanceof BlockSelection) view.dispatch(typedOver(view.state, sel, ''));
        return false;
      },
    },
  },
});
