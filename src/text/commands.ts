// What keys, menus and typed Markdown do on a page.
import { baseKeymap, chainCommands, deleteSelection, exitCode, joinBackward, selectNodeBackward, setBlockType, toggleMark, wrapIn } from 'prosemirror-commands';
import { redo, undo } from 'prosemirror-history';
import { InputRule, inputRules, textblockTypeInputRule, undoInputRule, wrappingInputRule } from 'prosemirror-inputrules';
import { Fragment, Slice, type MarkType, type Node, type NodeType, type ResolvedPos } from 'prosemirror-model';
import { liftListItem, sinkListItem, splitListItem, wrapInList } from 'prosemirror-schema-list';
import { NodeSelection, Plugin, Selection, TextSelection, type Command, type EditorState, type Transaction } from 'prosemirror-state';
import { goToNextCell, isInTable } from 'prosemirror-tables';
import { ReplaceAroundStep } from 'prosemirror-transform';
import type { EditorView } from 'prosemirror-view';
import { BlockSelection } from './block-choice';
import { lineBelow } from './blocks';
import { schema } from './schema';

const n = schema.nodes, m = schema.marks;

/** The nearest block of this type around a place, with where it starts. */
export function around($pos: ResolvedPos, ...types: NodeType[]) {
  for (let d = $pos.depth; d > 0; d--) if (types.includes($pos.node(d).type)) return { node: $pos.node(d), pos: $pos.before(d), depth: d };
  return null;
}
const atStart = (state: EditorState) => { const { $cursor } = state.selection as TextSelection; return $cursor && $cursor.parentOffset === 0 ? $cursor : null; };

/* ---------- lists ---------- */
export type ListKind = 'bullet' | 'number' | 'check';
/** Makes the selected lines a list, changes the kind of list, or turns the list off when it is already that kind. */
export const setList = (kind: ListKind): Command => (state, dispatch, view) => {
  const list = kind === 'number' ? n.ordered_list : n.bullet_list, checked = kind === 'check' ? false : null;
  const item = around(state.selection.$from, n.list_item), outer = item && state.doc.resolve(item.pos).parent;
  if (item && outer) {
    if (outer.type === list && (item.node.attrs.checked === null) === (checked === null)) return liftListItem(n.list_item)(state, dispatch, view);
    if (!dispatch) return true;
    const $item = state.doc.resolve(item.pos), at = $item.before(), tr = state.tr;
    if (outer.type !== list) tr.setNodeMarkup(at, list);
    // Checkboxes change one by one; the kind of list changes for all of it.
    const { from, to } = state.selection;
    let pos = $item.start();
    outer.forEach(child => {
      const chosen = pos < to && pos + child.nodeSize > from;
      if (chosen || kind === 'number' || outer.type !== list) tr.setNodeMarkup(pos, null, { checked: kind === 'check' && (chosen || child.attrs.checked !== null) ? child.attrs.checked ?? false : null });
      pos += child.nodeSize;
    });
    dispatch(tr);
    return true;
  }
  const block = state.selection.$from.parent;
  if (block.type === n.heading || block.type === n.code_block) {   // a list line is plain text first
    let next = state;
    if (!setBlockType(n.paragraph)(state, tr => { next = state.apply(tr); })) return false;
    let ok = false;
    const all = state.tr.setBlockType(state.selection.from, state.selection.to, n.paragraph);
    ok = wrapInList(list)(next, tr => { tr.steps.forEach(s => all.step(s)); mark(all, checked); });
    if (ok) dispatch?.(all);
    return ok;
  }
  return wrapInList(list)(state, dispatch && (tr => { mark(tr, checked); dispatch(tr); }), view);
};
function mark(tr: Transaction, checked: boolean | null) {
  if (checked === null) return;
  const { from, to } = tr.selection;
  tr.doc.nodesBetween(from, to, (node, pos) => { if (node.type === n.list_item) { tr.setNodeMarkup(pos, null, { checked }); return false; } return true; });
}
const splitItem: Command = (state, dispatch, view) => {
  const item = around(state.selection.$from, n.list_item);
  return !!item && splitListItem(n.list_item, { checked: item.node.attrs.checked === null ? null : false })(state, dispatch, view);
};

/* ---------- other blocks ---------- */
export const setHeading = (level: number): Command => (state, dispatch, view) => {
  const now = state.selection.$from.parent;
  if (now.type === n.toggle_title) return setToggle(now.attrs.level === level ? 0 : level)(state, dispatch, view);
  return setBlockType(now.type === n.heading && now.attrs.level === level ? n.paragraph : n.heading, { level })(state, dispatch, view);
};
/** Plain text again: out of a list, quote, heading or toggle. */
export const setText: Command = (state, dispatch, view) => {
  if (state.selection.$from.parent.type === n.toggle_title) return state.selection.$from.parent.attrs.level ? setToggle(0)(state, dispatch, view) : openToggle(state, dispatch);
  if (around(state.selection.$from, n.list_item)) return liftListItem(n.list_item)(state, dispatch, view);
  return setBlockType(n.paragraph)(state, dispatch, view);
};
export const setCode: Command = (state, dispatch, view) => setBlockType(state.selection.$from.parent.type === n.code_block ? n.paragraph : n.code_block)(state, dispatch, view);
export const setQuote: Command = (state, dispatch, view) => {
  const quote = around(state.selection.$from, n.blockquote);
  if (!quote) return wrapIn(n.blockquote)(state, dispatch, view);
  dispatch?.(state.tr.replaceWith(quote.pos, quote.pos + quote.node.nodeSize, quote.node.content));
  return true;
};
/** Makes a line a toggle. With a level, its title is a heading; without one, a heading keeps its own. */
export const setToggle = (level?: number): Command => (state, dispatch) => {
  const { $from, $to } = state.selection, block = $from.parent, range = $from.sameParent($to) ? null : $from.blockRange($to);
  // Several lines chosen: each becomes a toggle of its own
  if (range && range.endIndex - range.startIndex > 1) {
    const lines: { at: number; node: Node }[] = [];
    for (let i = range.startIndex, at = range.start; i < range.endIndex; i++) { const c = range.parent.child(i); if (c.type === n.paragraph || c.type === n.heading) lines.push({ at, node: c }); at += c.nodeSize; }
    if (!lines.length || !range.parent.canReplaceWith(range.startIndex, range.startIndex + 1, n.toggle)) return false;
    if (dispatch) {
      const tr = state.tr;
      for (const { at, node } of [...lines].reverse()) tr.replaceWith(at, at + node.nodeSize, n.toggle.create({ open: true }, [n.toggle_title.create({ level: level ?? (node.type === n.heading ? node.attrs.level as number : 0) }, node.content), n.paragraph.create()]));
      dispatch(tr.setSelection(Selection.near(tr.doc.resolve(tr.mapping.map(lines[0].at, -1) + 2))).scrollIntoView());
    }
    return true;
  }
  if (block.type === n.toggle_title) { dispatch?.(state.tr.setNodeMarkup($from.before(), null, { level: level ?? 0 })); return true; }
  if (block.type !== n.paragraph && block.type !== n.heading) return false;
  if (!$from.node(-1).canReplaceWith($from.index(-1), $from.indexAfter(-1), n.toggle)) return false;
  if (dispatch) {
    const at = $from.before(), tr = state.tr.replaceWith(at, $from.after(), n.toggle.create({ open: true }, [n.toggle_title.create({ level: level ?? (block.type === n.heading ? block.attrs.level as number : 0) }, block.content), n.paragraph.create()]));
    dispatch(tr.setSelection(TextSelection.create(tr.doc, at + 2 + $from.parentOffset)).scrollIntoView());
  }
  return true;
};
const toggleEnter: Command = (state, dispatch) => {
  const { $from, empty } = state.selection;
  if (!empty || $from.parent.type !== n.toggle_title) return false;
  if (!dispatch) return true;
  const at = $from.before(-1), title = $from.parent, rest = title.content.cut($from.parentOffset), tr = state.tr, open = $from.node(-1).attrs.open as boolean;
  const below = $from.node(-1).maybeChild(1);
  if (open && !rest.size && below?.type === n.paragraph && !below.content.size) { dispatch(tr.setSelection(TextSelection.create(tr.doc, $from.after() + 1)).scrollIntoView()); return true; }
  tr.delete($from.pos, $from.end());
  // Open: go on inside it. Closed: go on below it.
  const to = open ? tr.mapping.map($from.after()) : at + tr.doc.nodeAt(at)!.nodeSize;
  tr.insert(to, n.paragraph.create(null, rest));
  dispatch(tr.setSelection(TextSelection.create(tr.doc, to + 1)).scrollIntoView());
  return true;
};
const toggleBackspace: Command = (state, dispatch, view) => {
  const $c = atStart(state);
  if ($c?.parent.type !== n.toggle_title) return false;
  return $c.parent.attrs.level ? setToggle(0)(state, dispatch, view) : openToggle(state, dispatch);
};
/** Takes a toggle away and keeps what is in it. */
const openToggle = (state: EditorState, dispatch?: (tr: Transaction) => void) => {
  if (dispatch) {
    const $c = state.selection.$from, at = $c.before(-1), toggle = $c.node(-1), inside = toggle.content.cut(toggle.firstChild!.nodeSize), tr = state.tr.replaceWith(at, at + toggle.nodeSize, [n.paragraph.create(null, $c.parent.content), ...inside.content]);
    dispatch(tr.setSelection(TextSelection.create(tr.doc, at + 1 + $c.parentOffset)).scrollIntoView());
  }
  return true;
};
/** Backspace at the start of a line first takes away what is special about it. */
const plainFirst: Command = (state, dispatch, view) => {
  const $c = atStart(state);
  if (!$c) return false;
  if ($c.parent.type === n.heading || ($c.parent.type === n.code_block && !$c.parent.content.size)) return setBlockType(n.paragraph)(state, dispatch, view);
  if ($c.depth > 1 && $c.node(-1).type === n.list_item && $c.index(-1) === 0) return liftListItem(n.list_item)(state, dispatch, view);
  return false;
};

/** Right after the block this place is in, still inside the open toggles around it (lists and quotes are gone past). */
export function afterBlock($pos: ResolvedPos) {
  let depth = 1;
  for (let d = 1; d <= $pos.depth; d++) {
    const parent = $pos.node(d - 1);
    if (parent.type === n.toggle && !parent.attrs.open) break;
    if (parent.type === n.doc || parent.type === n.toggle) depth = d;
  }
  return $pos.depth ? $pos.after(depth) : $pos.pos;
}

/** Puts a block where the cursor is: in place of an empty line, or below the current one. A chosen block gets it right below, in the same place. */
export function insertBlock(node: Node, { inside = false } = {}): Command {
  return (state, dispatch) => {
    if (!dispatch) return true;
    const { $from } = state.selection, tr = state.tr;
    if (state.selection instanceof NodeSelection && state.selection.node.isBlock) {
      const at = state.selection.to;
      tr.insert(at, node);
      const after = at + node.nodeSize;
      if (inside) tr.setSelection(Selection.near(tr.doc.resolve(at + 1)));
      else {
        if (!tr.doc.resolve(after).nodeAfter?.isTextblock) tr.insert(after, n.paragraph.create());
        tr.setSelection(TextSelection.create(tr.doc, after + 1));
      }
      dispatch(tr.scrollIntoView());
      return true;
    }
    let depth = Math.max(1, $from.depth);
    // Tables hold only text, so a block goes below the whole table.
    for (let d = 1; d <= $from.depth; d++) if ($from.node(d).type === n.table || $from.node(d).type === n.toggle_title) { depth = d; break; }
    if ($from.depth === 0) { tr.replaceSelectionWith(node); dispatch(tr.scrollIntoView()); return true; }
    let at = $from.before(depth);
    const block = $from.node(depth), blank = block.type === n.paragraph && !block.content.size && !(block === $from.node(-1).firstChild && $from.node(-1).type === n.list_item);
    if (blank) tr.replaceWith(at, at + block.nodeSize, node); else { at += block.nodeSize; tr.insert(at, node); }
    const after = at + node.nodeSize, $after = tr.doc.resolve(after);
    if (inside) tr.setSelection(Selection.near(tr.doc.resolve(at + 1)));
    else {
      if (!$after.nodeAfter?.isTextblock) tr.insert(after, n.paragraph.create());
      tr.setSelection(TextSelection.create(tr.doc, after + 1));
    }
    dispatch(tr.scrollIntoView());
    return true;
  };
}
export const newTable = (rows = 3, columns = 3) => n.table.create(null, Array.from({ length: rows }, (_, y) => n.table_row.create(null, Array.from({ length: columns }, () => n[y ? 'table_cell' : 'table_header'].createAndFill()!))));

/** Puts a formula into the sentence, made from the selected text if there is any. Gives its place. */
export function insertMath(state: EditorState, dispatch: (tr: Transaction) => void) {
  const { from, to } = state.selection, tex = state.doc.textBetween(from, to, ' ').trim(), tr = state.tr.replaceSelectionWith(n.math.create({ tex }), false);
  dispatch(tr.scrollIntoView());
  return from;
}

/* ---------- keys ---------- */
/**
 * Tab on a line right below a toggle puts it at the end of that toggle; Shift+Tab on the last line of a toggle takes it out again.
 * The toggle's edge moves around the line, so the line itself, and handwriting on it, stay as they are.
 */
const toggleTab = (back: boolean): Command => (state, dispatch) => {
  const { $from, $to } = state.selection;
  if ($from.depth < 1 || !$from.sameParent($to) || !$from.parent.isTextblock || $from.parent.type === n.toggle_title) return false;
  const holder = $from.node(-1), index = $from.index(-1), at = $from.before(), size = $from.parent.nodeSize, edge = new Slice(Fragment.from(n.toggle.create()), 1, 0);
  if (!back) {
    const above = index ? holder.child(index - 1) : null;
    if (above?.type !== n.toggle || (holder.type !== n.doc && holder.type !== n.toggle)) return false;
    if (dispatch) {
      const tr = state.tr;
      if (!above.attrs.open) tr.setNodeMarkup(at - above.nodeSize, null, { open: true });
      dispatch(tr.step(new ReplaceAroundStep(at - 1, at + size, at, at + size, edge, 0, true)).scrollIntoView());
    }
    return true;
  }
  if (holder.type !== n.toggle || index !== holder.childCount - 1) return false;
  dispatch?.(state.tr.step(new ReplaceAroundStep(at, at + size + 1, at, at + size, edge, 1, true)).scrollIntoView());
  return true;
};
const tab = (back: boolean): Command => (state, dispatch, view) => {
  if (isInTable(state)) return goToNextCell(back ? -1 : 1)(state, dispatch) || true;
  if (state.selection.$from.parent.type.spec.code) { if (!back) dispatch?.(state.tr.insertText('  ')); return true; }
  if (toggleTab(back)(state, dispatch)) return true;
  (back ? liftListItem : sinkListItem)(n.list_item)(state, dispatch, view);
  return true;   // never jump out of the page
};
const fence: Command = (state, dispatch) => {   // ```js and Enter
  const { $from, empty } = state.selection, block = $from.parent, found = /^```(\S*)$/.exec(block.textContent);
  if (!empty || block.type !== n.paragraph || !found || $from.parentOffset !== block.content.size) return false;
  dispatch?.(state.tr.delete($from.start(), $from.end()).setBlockType($from.start(), $from.start(), n.code_block, { lang: found[1] }));
  return true;
};
/* Ways out of a block. Enter works with every keyboard, also the one on the screen. */
const newLineAt = (tr: Transaction, at: number) => { tr.insert(at, n.paragraph.create()); return tr.setSelection(TextSelection.create(tr.doc, at + 1)).scrollIntoView(); };
/** Enter leaves an empty code block, and one that already ends with two empty lines. Those lines go away. */
const leaveCode: Command = (state, dispatch) => {
  const { $from, empty } = state.selection, block = $from.parent, text = block.textContent;
  if (!empty || !block.type.spec.code || $from.parentOffset !== block.content.size) return false;
  if (block.type === n.code_block && (!text || /^\s*\n\n$/.test(text))) { dispatch?.(state.tr.delete($from.start(), $from.end()).setBlockType($from.start(), $from.start(), n.paragraph).scrollIntoView()); return true; }
  if (!text.endsWith('\n\n')) return false;
  if (dispatch) { const tr = state.tr.delete($from.end() - /\n+$/.exec(text)![0].length, $from.end()); dispatch(newLineAt(tr, tr.mapping.map($from.after()))); }
  return true;
};
/** Enter on an empty last line of a toggle goes on below it. In a toggle with nothing in it, the toggle goes away. */
const leaveToggle: Command = (state, dispatch) => {
  const { $from, empty } = state.selection, block = $from.parent;
  if (!empty || $from.depth < 2 || block.content.size) return false;
  const toggle = $from.node(-1), at = $from.before(-1);
  if (toggle.type !== n.toggle) return false;
  if (block.type === n.toggle_title) {
    if (toggle.childCount > 2 || toggle.maybeChild(1)?.content.size || (toggle.childCount > 1 && toggle.child(1).type !== n.paragraph)) return false;
    if (dispatch) { const tr = state.tr.replaceWith(at, at + toggle.nodeSize, n.paragraph.create()); dispatch(tr.setSelection(TextSelection.create(tr.doc, at + 1)).scrollIntoView()); }
    return true;
  }
  if (block.type !== n.paragraph || $from.index(-1) !== toggle.childCount - 1) return false;
  if (dispatch) { const tr = state.tr.delete($from.before(), $from.after()); dispatch(newLineAt(tr, tr.mapping.map(at + toggle.nodeSize))); }
  return true;
};
/** The down arrow at the end of a code block, table, toggle or quote makes a line below it, when there is nothing there yet. */
const goBelow: Command = (state, dispatch, view) => {
  const { $from, empty } = state.selection;
  if (!empty || !$from.depth || (view && !view.endOfTextblock('down'))) return false;
  for (let d = $from.depth; d > 0; d--) {
    const node = $from.node(d), parent = $from.node(d - 1), closed = parent.type === n.toggle && !parent.attrs.open && node.type === n.toggle_title;
    if ((node.type.spec.code || [n.table, n.toggle, n.blockquote].includes(node.type)) && $from.index(d - 1) === parent.childCount - 1 && parent.type !== n.list_item) { dispatch?.(newLineAt(state.tr, $from.after(d))); return true; }
    if (!closed && node.type !== n.table_cell && node.type !== n.table_header && $from.index(d - 1) !== parent.childCount - 1) return false;
  }
  return false;
};
/** A tap in the room under the last block of a toggle (a formula, handwriting, a picture) starts a new line there, inside the toggle. */
export function lineInToggle(view: EditorView, target: EventTarget | null, y: number) {
  if (!(target instanceof HTMLElement) || !target.matches('.toggle.ends-block > .inside')) return false;
  const last = target.lastElementChild;
  if (!last || y < last.getBoundingClientRect().bottom) return false;
  const end = view.posAtDOM(target, target.childNodes.length), $end = view.state.doc.resolve(end);
  if ($end.parent.type !== n.toggle || $end.parent.lastChild?.isTextblock) return false;
  const tr = view.state.tr.insert(end, n.paragraph.create());
  view.dispatch(tr.setSelection(TextSelection.create(tr.doc, end + 1)).scrollIntoView());
  view.focus();
  return true;
}
/** For a tap below everything: goes on in the last line, or in a new one when the page ends with something else. */
export const goToEnd: Command = (state, dispatch) => {
  const last = state.doc.lastChild!;
  dispatch?.(last.type === n.paragraph || last.type === n.heading ? state.tr.setSelection(Selection.atEnd(state.doc)).scrollIntoView() : newLineAt(state.tr, state.doc.content.size));
  return true;
};

const lineBreak: Command = (state, dispatch) => { if (state.selection.$from.parent.type.spec.code) return false; dispatch?.(state.tr.replaceSelectionWith(n.hard_break.create()).scrollIntoView()); return true; };
const check: Command = (state, dispatch) => {
  const item = around(state.selection.$from, n.list_item);
  if (!item || item.node.attrs.checked === null) return false;
  dispatch?.(state.tr.setNodeMarkup(item.pos, null, { checked: !item.node.attrs.checked }));
  return true;
};
/** Enter with blocks chosen goes on below them, on a new line. */
const belowChosen: Command = (state, dispatch) => {
  if (!(state.selection instanceof BlockSelection)) return false;
  dispatch?.(lineBelow(state, state.selection.blocks).scrollIntoView());
  return true;
};
/** In a table, Enter goes to the cell below, and Shift+Enter makes a new line in the cell. */
const cellEnter: Command = (state, dispatch) => {
  const { $from } = state.selection, row = around($from, n.table_row), cell = around($from, n.table_cell, n.table_header);
  if (!row || !cell) return false;
  const $row = state.doc.resolve(row.pos), next = $row.parent.maybeChild($row.index() + 1), column = $from.index(row.depth);
  if (!dispatch) return true;
  if (next) { let at = row.pos + row.node.nodeSize + 1; for (let i = 0; i < Math.min(column, next.childCount - 1); i++) at += next.child(i).nodeSize; dispatch(state.tr.setSelection(Selection.near(state.doc.resolve(at + 1))).scrollIntoView()); return true; }
  const end = $row.after($row.depth), after = state.doc.resolve(end).nodeAfter, tr = state.tr;
  if (!after?.isTextblock) tr.insert(end, n.paragraph.create());
  dispatch(tr.setSelection(Selection.near(tr.doc.resolve(end + 1))).scrollIntoView());
  return true;
};
export const keys: Record<string, Command> = {
  ...baseKeymap,
  'Mod-z': undo, 'Mod-y': redo, 'Shift-Mod-z': redo,
  'Mod-b': toggleMark(m.strong), 'Mod-i': toggleMark(m.em), 'Mod-u': toggleMark(m.underline), 'Mod-e': toggleMark(m.code), 'Mod-Shift-s': toggleMark(m.strike), 'Mod-Shift-h': toggleMark(m.highlight),
  'Mod-Alt-0': setText, 'Mod-Alt-1': setHeading(1), 'Mod-Alt-2': setHeading(2), 'Mod-Alt-3': setHeading(3), 'Mod-Alt-4': setList('check'), 'Mod-Alt-5': setList('bullet'), 'Mod-Alt-6': setList('number'), 'Mod-Alt-7': setToggle(), 'Mod-Alt-8': setCode,
  Enter: chainCommands(belowChosen, fence, leaveCode, cellEnter, leaveToggle, toggleEnter, splitItem, baseKeymap.Enter),
  ArrowDown: goBelow,
  'Shift-Enter': chainCommands(lineBreak, baseKeymap.Enter),
  'Mod-Enter': chainCommands(exitCode, check),
  Backspace: chainCommands(undoInputRule, deleteSelection, toggleBackspace, plainFirst, joinBackward, selectNodeBackward),
  Tab: tab(false), 'Shift-Tab': tab(true),
};

/* ---------- Markdown while typing ---------- */
const markRule = (pattern: RegExp, type: MarkType) => new InputRule(pattern, (state, match, start, end) => {
  const text = match[2], from = start + match[1].length;
  if (state.doc.rangeHasMark(from, end, m.code)) return null;
  const open = (match[0].length - match[1].length - text.length + 1) >> 1, tr = state.tr;   // the last sign isn't in the text yet
  if (end > from + open + text.length) tr.delete(from + open + text.length, end);
  return tr.delete(from, from + open).addMark(from, from + text.length, type.create()).removeStoredMark(type);
}, { inCodeMark: false });
/** A formula typed as $x$. "$5 to $" is not one. */
const typedMath = new InputRule(/(?<![\\$])\$((?:\\.|[^$\\\s])(?:(?:\\.|[^$\\])*(?:\\.|[^$\\\s]))?)\$$/, (state, match, start, end) =>
  /^[\d.,]+\s*(-|–|,|and|or|to)$/.test(match[1]) || match[1].includes('\ufffc') ? null : state.tr.replaceWith(start, end, n.math.create({ tex: match[1] })), { inCodeMark: false });
const checkbox = new InputRule(/^\[([ xX]?)\]\s$/, (state, match, start, end) => {
  const $s = state.doc.resolve(start), item = around($s, n.list_item), checked = /x/i.test(match[1]);
  if ($s.parent.type !== n.paragraph) return null;
  if (item) return $s.index(item.depth) === 0 ? state.tr.delete(start, end).setNodeMarkup(item.pos, null, { checked }) : null;
  const tr = state.tr.delete(start, end), range = tr.doc.resolve(start).blockRange();
  return range && tr.wrap(range, [{ type: n.bullet_list }, { type: n.list_item, attrs: { checked } }]);
});
const divider = new InputRule(/^(?:---|\*\*\*|___)$/, (state, _, start, end) => {
  const $s = state.doc.resolve(start);
  if ($s.parent.type !== n.paragraph || $s.parent.content.size !== end - start) return null;
  const at = $s.before(), tr = state.tr.replaceWith(at, $s.after(), [n.divider.create(), n.paragraph.create()]);
  return tr.setSelection(TextSelection.create(tr.doc, at + 2));
});
/** `openMath` is called after $$ and a space, with the place of the new formula block. */
export const typing = (openMath: () => void) => inputRules({ rules: [
  new InputRule(/^(#{1,6})\s$/, (state, match, start, end) => {   // in the title of a toggle
    const $s = state.doc.resolve(start);
    return $s.parent.type === n.toggle_title ? state.tr.delete(start, end).setNodeMarkup($s.before(), null, { level: match[1].length }) : null;
  }),
  textblockTypeInputRule(/^(#{1,6})\s$/, n.heading, x => ({ level: x[1].length })),
  checkbox,
  wrappingInputRule(/^\s*[-+*]\s$/, n.bullet_list),
  wrappingInputRule(/^(\d{1,9})[.)]\s$/, n.ordered_list, x => ({ start: Number(x[1]) }), (x, node) => node.childCount + (node.attrs.start as number) === Number(x[1])),
  wrappingInputRule(/^\s*>\s$/, n.blockquote),
  textblockTypeInputRule(/^```(\S*)\s$/, n.code_block, x => ({ lang: x[1] })),
  divider,
  new InputRule(/^\$\$\s$/, (state, _, start) => {
    const $s = state.doc.resolve(start);
    if ($s.parent.type !== n.paragraph) return null;
    const at = $s.before(), tr = state.tr.replaceWith(at, $s.after(), n.math_block.create());
    setTimeout(openMath);
    return tr.setSelection(NodeSelection.create(tr.doc, at));
  }),
  typedMath,
  markRule(/(^|[^*])\*\*([^*\s](?:[^*]*[^*\s])?)\*\*$/, m.strong),
  markRule(/(^|[^*])\*([^*\s](?:[^*]*[^*\s])?)\*$/, m.em),
  markRule(/(^|[^_\p{L}\p{N}])_([^_\s](?:[^_]*[^_\s])?)_$/u, m.em),
  markRule(/(^|[^~])~~([^~\s](?:[^~]*[^~\s])?)~~$/, m.strike),
  markRule(/(^|[^`])`([^`\s](?:[^`]*[^`\s])?)`$/, m.code),
] });

/** Keeps tables in the only shape Markdown knows: one heading row on top, and one alignment for each column. */
export const tidyTables = new Plugin({
  appendTransaction(changes, _, state) {
    if (!changes.some(t => t.docChanged)) return null;
    const tr = state.tr;
    state.doc.descendants((table, at) => {
      if (table.type !== n.table) return !table.isTextblock;
      const align: unknown[] = [];
      table.forEach((row, y, i) => row.forEach((cell, x, j) => {
        if (!i) align.push(cell.attrs.align);
        const type = i ? n.table_cell : n.table_header, want = align[j] ?? null;
        if (cell.type !== type || cell.attrs.align !== want) tr.setNodeMarkup(at + 1 + y + 1 + x, type, { ...cell.attrs, align: want });
      }));
      return false;
    });
    return tr.docChanged ? tr : null;
  },
});
/** Sets how the column with the cursor is lined up. */
export const alignColumn = (align: string | null): Command => (state, dispatch) => {
  const table = around(state.selection.$from, n.table), row = around(state.selection.$from, n.table_row);
  if (!table || !row) return false;
  let at = table.pos + 2;
  for (let i = 0; i < state.selection.$from.index(row.depth); i++) at += table.node.firstChild!.child(i).nodeSize;
  const cell = state.doc.nodeAt(at);
  if (cell) dispatch?.(state.tr.setNodeMarkup(at, null, { ...cell.attrs, align }));
  return true;
};
