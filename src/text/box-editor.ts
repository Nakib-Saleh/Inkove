// The editor of one box of typed text on a notebook page. It types like a typed page does, with the
// same keys, marks and menus. What a page has around its text (a name, notes, pictures, handwriting
// that sticks to words) is left out: on paper everything around the text is ink.
import { toggleMark } from 'prosemirror-commands';
import { gapCursor } from 'prosemirror-gapcursor';
import { closeHistory, history, redo, redoDepth, undo, undoDepth } from 'prosemirror-history';
import { keymap } from 'prosemirror-keymap';
import { Fragment, Slice, type Mark, type Node } from 'prosemirror-model';
import { EditorState, NodeSelection, Plugin, Selection, TextSelection, type Command } from 'prosemirror-state';
import { CellSelection, isInTable, tableEditing } from 'prosemirror-tables';
import { Decoration, DecorationSet, EditorView } from 'prosemirror-view';
import { pasted } from '../ink/clipboard';
import { common } from '../sync/merge';
import { homeHref } from '../data/links';
import type { DocJson, Item } from '../data/types';
import { penIsDown } from '../ink/pen';
import { around, insertBlock, insertMath, keys, lineInToggle, tidyTables, typing } from './commands';
import { looksLikeMarkdown, nodeKey, pasteTyped, sliceOf, type Editing, type EditorNow, type Rect } from './editor';
import { awayLinks, linkPlugin, linkTyped, putLink, signNow, type Sign } from './links';
import { parseMarkdown, writeMarkdown } from './markdown';
import { schema } from './schema';
import { nodeViews } from './views';

const n = schema.nodes, m = schema.marks;
/** What has no place in a box of text. */
const OUT = new Set([n.ink, n.image, n.page, n.footnote, n.footnote_def]);
function fitting(slice: Slice) {
  let left = false;
  const clean = (f: Fragment): Fragment => { const out: Node[] = []; f.forEach(c => { if (OUT.has(c.type)) left = true; else out.push(c.isText ? c : c.copy(clean(c.content))); }); return Fragment.from(out); };
  const content = clean(slice.content), most = Slice.maxOpen(content);
  return { left, slice: left ? new Slice(content, Math.min(slice.openStart, most.openStart), Math.min(slice.openEnd, most.openEnd)) : slice };
}
/** Whether there is nothing in it, so that nobody would miss it. */
export function isBlank(doc: Node) {
  let blank = true;
  doc.descendants(c => { if ((c.isText && c.text!.trim()) || c.type === n.math || c.type === n.math_block || c.type === n.table || c.type === n.divider) blank = false; return blank; });
  return blank;
}

export interface BoxOutside {
  /** The text, the cursor or a menu changed. */
  tell: () => void; typed: () => void; leave: () => void; note: (text: string) => void; follow: (href: string, newTab: boolean) => void;
  /** The cursor may be off the screen. */
  look: () => void;
  /** Ctrl+Z when nothing is left to undo in the text. */
  undo: () => void;
}

export class BoxEditor implements Editing {
  readonly view: EditorView;
  private slash: Sign | null = null;
  private dismissed = -1;
  private mathAt: number | null = null;
  private held = false;
  private stops: (() => void)[] = [];
  /** How much of the history is from before the box was moved or got another width. Undo takes that back first, outside the text. */
  private older = 0;
  /** Set by the / menu while it is open. True means the key was used. */
  slashKey: ((key: string) => boolean) | null = null;

  constructor(host: HTMLElement, doc: Node | null, private outside: BoxOutside) {
    const nothing = () => {};
    this.view = new EditorView(host, {
      state: EditorState.create({ doc: doc ?? n.doc.create(null, n.paragraph.create()), plugins: [
        typing(() => { const { selection } = this.view.state; if (selection instanceof NodeSelection) this.editMath(selection.from); }),
        linkPlugin(penIsDown), keymap(keys), tableEditing(), tidyTables, gapCursor(), history(), new Plugin({ props: { decorations: hint } }),
      ] }),
      nodeViews: nodeViews({ page: '', editMath: pos => this.editMath(pos), openPage: nothing, goToNote: nothing }),
      attributes: { class: 'typed', 'aria-label': 'Text on the page', role: 'textbox', 'aria-multiline': 'true', spellcheck: 'true' },
      // The page moves, not a scroll bar.
      handleScrollToSelection: () => { outside.look(); return true; },
      dispatchTransaction: tr => {
        this.view.updateState(this.view.state.apply(tr));
        if (this.mathAt !== null && tr.docChanged) { const r = tr.mapping.mapResult(this.mathAt); this.mathAt = r.deleted ? null : r.pos; }
        if (tr.docChanged && !tr.getMeta('remote')) outside.typed();
        outside.tell();
      },
      handleTextInput: (view, from, _, text) => {
        if (text === '/' && !view.state.selection.$from.parent.type.spec.code) { const before = view.state.doc.textBetween(view.state.selection.$from.start(), from, '', ' '); if (!before || /\s$/.test(before)) { this.slash = { from, sign: '/' }; this.dismissed = -1; } }
        return this.typedLink(from, text);
      },
      handleKeyDown: (view, e) => {
        const { selection } = view.state, command = (e.ctrlKey || e.metaKey) && !e.altKey, k = e.key.toLowerCase();
        if (this.slashNow() && this.slashKey && !e.isComposing && ['ArrowUp', 'ArrowDown', 'Enter', 'Tab', 'Escape'].includes(e.key)) return this.slashKey(e.key);
        if (e.key === 'Escape' && !e.isComposing) { outside.leave(); return true; }
        if (command && k === 'z' && !e.shiftKey && !this.canUndo) { outside.undo(); return true; }
        if (command && k === 'm' && e.shiftKey) { this.addMath(); return true; }
        if (e.key === 'Enter' && selection instanceof NodeSelection && [n.math, n.math_block].includes(selection.node.type)) { this.editMath(selection.from); return true; }
        return false;
      },
      handleClick: (view, _, e) => {
        if (lineInToggle(view, e.target, e.clientY)) return true;
        if (!(e.target instanceof Element) || !e.target.closest('a') || e.shiftKey) return false;
        const href = e.target.closest('a')!.getAttribute('href');
        if (href) outside.follow(href, e.ctrlKey || e.metaKey);
        return !!href;
      },
      handleDOMEvents: {
        pointerdown: () => { this.held = true; return false; },
        click: (_, e) => { if (e.target instanceof Element && e.target.closest('a')) e.preventDefault(); return false; },
        mousedown: (view, e) => { if (e.button || !lineInToggle(view, e.target, e.clientY)) return false; e.preventDefault(); return true; },
        focus: () => { outside.tell(); return false; }, blur: () => { setTimeout(() => outside.tell()); return false; },
      },
      transformPasted: slice => { const f = fitting(slice); if (f.left) outside.note('Pictures and handwriting go on the page itself, not in the text.'); return f.slice; },
      handlePaste: (view, e) => this.paste(view, e),
      clipboardTextParser: (text, $at, plain) => plain || $at.parent.type.spec.code ? undefined as unknown as Slice : sliceOf(parseMarkdown(text)),
      clipboardTextSerializer: slice => {
        const { content } = slice, one = content.childCount === 1 && content.firstChild!.isTextblock ? content.firstChild! : null, line = one ? one.content : content;
        if (one || content.firstChild?.isInline) return line.textBetween(0, line.size, '\n', leaf => leaf.type === n.math ? `$${leaf.attrs.tex as string}$` : leaf.type === n.hard_break ? '\n' : '');
        try { return writeMarkdown(n.doc.create(null, awayLinks(slice).content)).trimEnd(); } catch { return content.textBetween(0, content.size, '\n'); }
      },
    });
    const up = () => { this.held = false; outside.tell(); };
    addEventListener('pointerup', up); addEventListener('pointercancel', up);
    this.stops.push(() => { removeEventListener('pointerup', up); removeEventListener('pointercancel', up); });
  }

  /* ---------- what the menus show ---------- */
  private slashNow() { return signNow(this.view.state, this.slash, this.dismissed); }
  private typedLink(from: number, text: string) {
    const { opens, picks } = linkTyped(this.view.state, from, text, this.slashNow());
    if (picks) { this.pickLink(picks); return true; }
    if (opens) { this.slash = opens; this.dismissed = -1; }
    return false;
  }
  askLink() { this.slash = { from: this.view.state.selection.from, sign: '@' }; this.dismissed = -1; this.view.dispatch(this.view.state.tr.insertText('@').scrollIntoView()); this.focus(); }
  pickLink(item: Item) {
    const now = this.slashNow(), { selection } = this.view.state;
    this.slash = null;
    this.view.dispatch(putLink(this.view.state, item, now?.from ?? selection.from, now?.to ?? selection.to)); this.focus();
  }
  private rectOf(from: number, to: number): Rect {
    const a = this.view.coordsAtPos(from), b = this.view.coordsAtPos(to, -1), x = Math.min(a.left, b.left), right = a.top === b.top ? Math.max(a.right, b.right) : Math.max(a.left, b.right), y = Math.min(a.top, b.top);
    return { x, y, w: Math.max(0, right - x), h: Math.max(a.bottom, b.bottom) - y };
  }
  now(): EditorNow {
    const { view } = this, { state } = view, { selection } = state, slash = this.slashNow(), focused = view.hasFocus();
    if (!slash) this.slash = this.slash && state.selection.$from.pos >= this.slash.from && this.dismissed !== this.slash.from ? this.slash : null;
    const text = selection instanceof TextSelection && !selection.empty && !selection.$from.parent.type.spec.code && !this.held && focused;
    const link = text ? m.link.isInSet(state.doc.nodeAt(selection.from)?.marks ?? []) as Mark | undefined : undefined;
    const math = this.mathAt === null ? null : state.doc.nodeAt(this.mathAt), dom = math && view.nodeDOM(this.mathAt!);
    const table = isInTable(state) && focused ? around(selection instanceof CellSelection ? selection.$anchorCell : selection.$from, n.table) : null, tableDom = table && view.nodeDOM(table.pos), cell = table && around(selection.$from, n.table_cell, n.table_header);
    const marked = (name: string) => { let all = true, any = false; state.doc.nodesBetween(selection.from, selection.to, c => { if (c.isText) { any = true; if (!m[name].isInSet(c.marks)) all = false; } }); return any && all; };
    return {
      canUndo: this.canUndo, canRedo: redoDepth(state) > 0,
      slash: slash?.sign === '/' && focused ? { text: slash.text, rect: this.rectOf(slash.from, slash.to) } : null,
      link: slash && slash.sign !== '/' && focused ? { text: slash.text.replace(/\]$/, ''), sign: slash.sign, rect: this.rectOf(slash.from, slash.to) } : null,
      chosen: text ? { rect: this.rectOf(selection.from, selection.to), marks: Object.keys(m).filter(marked), href: link?.attrs.href as string | undefined ?? '' } : null,
      math: math && dom instanceof HTMLElement ? { pos: this.mathAt!, tex: math.attrs.tex as string, block: math.type === n.math_block, dom } : null,
      table: tableDom instanceof HTMLElement ? { dom: tableDom, align: (cell?.node.attrs.align as string | undefined) ?? null } : null,
    };
  }
  /** Where the cursor is on the screen, or the formula that is being written. */
  cursor() { const { view, mathAt } = this, dom = mathAt === null ? null : view.nodeDOM(mathAt); return dom instanceof HTMLElement ? dom.getBoundingClientRect() : view.coordsAtPos(view.state.selection.head); }
  focus() { this.view.focus(); }
  run(command: Command) { command(this.view.state, this.view.dispatch, this.view); this.focus(); }
  mark(name: string) { this.run(toggleMark(m[name], undefined, { removeWhenPresent: false })); }
  setLink(href: string) {
    const { from, to } = this.view.state.selection, tr = this.view.state.tr.removeMark(from, to, m.link), at = href.trim();
    if (at) tr.addMark(from, to, m.link.create({ href: homeHref(at) !== at ? homeHref(at) : /^([a-z][\w+.-]*:|#|\/)/i.test(at) ? at : `https://${at}` }));
    this.view.dispatch(tr); this.focus();
  }
  private get canUndo() { return undoDepth(this.view.state) > this.older; }
  /** The box itself changed: what was typed until now is an older step than that. */
  settle() { this.view.dispatch(closeHistory(this.view.state.tr)); this.older = undoDepth(this.view.state); }
  undo() { if (!this.canUndo) return false; this.run(undo); return true; }
  redo() { if (!redoDepth(this.view.state)) return false; this.run(redo); return true; }
  /** Takes away the typed "/word" before running what was picked. */
  pickSlash(run: () => void) {
    const now = this.slashNow();
    this.slash = null;
    if (now) this.view.dispatch(this.view.state.tr.delete(now.from, now.to));
    run();
  }
  closeSlash() { this.dismissed = this.slash?.from ?? -1; this.slash = null; this.outside.tell(); }

  /* ---------- formulas ---------- */
  editMath(pos: number) { this.mathAt = pos; this.outside.tell(); }
  addMath() { this.editMath(insertMath(this.view.state, this.view.dispatch)); }
  addMathBlock() {
    const node = n.math_block.create(); let at = -1;
    insertBlock(node)(this.view.state, this.view.dispatch);
    this.view.state.doc.descendants((c, pos) => { if (at < 0 && c === node) at = pos; });
    if (at >= 0) this.editMath(at);
  }
  writeMath(tex: string) { if (this.mathAt !== null) this.view.dispatch(this.view.state.tr.setNodeAttribute(this.mathAt, 'tex', tex)); }
  /** Ends writing a formula, with the cursor right after it. An empty one goes away. */
  closeMath(focus = true) {
    const at = this.mathAt;
    this.mathAt = null;
    if (at === null || this.view.isDestroyed) return;
    const { state } = this.view, node = state.doc.nodeAt(at), tr = state.tr, tex = node?.attrs.tex as string | undefined;
    if (!node || tex === undefined) { this.outside.tell(); return; }
    if (!tex.trim()) { if (node.isBlock) tr.replaceWith(at, at + 1, n.paragraph.create()); else tr.delete(at, at + 1); if (focus) tr.setSelection(Selection.near(tr.doc.resolve(at), 1)); }
    else {
      if (tex.trim() !== tex) tr.setNodeAttribute(at, 'tex', tex.trim());
      const $at = tr.doc.resolve(at);   // last in its place: a new line under it, so writing goes on there
      if (focus && node.isBlock && $at.index() === $at.parent.childCount - 1) tr.insert(at + 1, n.paragraph.create());
      if (focus) tr.setSelection(Selection.near(tr.doc.resolve(at + 1), 1));
    }
    this.view.dispatch(tr);
    if (focus) this.focus();
  }

  private paste(view: EditorView, e: ClipboardEvent) {
    const data = e.clipboardData;
    if (!data) return false;
    const html = data.getData('text/html'), text = data.getData('text/plain'), pictures = [...data.files].some(f => f.type.startsWith('image/'));
    if (pasted(data).ink && pasteTyped(view)) { e.stopPropagation(); return true; }
    // Pictures and handwriting go on the page: the notebook takes them.
    if (pasted(data).ink || (pictures && !text)) { this.outside.leave(); return true; }
    e.stopPropagation();
    if (view.state.selection.$from.parent.type.spec.code) return false;
    if (html && text && !html.includes('data-pm-slice') && looksLikeMarkdown(text) && !/<(h[1-6]|ul|ol|table|strong|b|em|blockquote|img|math)[\s>]|class="katex/i.test(html)) {
      view.dispatch(view.state.tr.replaceSelection(fitting(sliceOf(parseMarkdown(text))).slice).scrollIntoView().setMeta('paste', true));
      return true;
    }
    return false;
  }

  /** Puts letters in as if they were typed just now, so that marks such as # work. */
  enter(text: string) {
    const { view } = this;
    for (const letter of text) {
      if (letter === '\n') { view.someProp('handleKeyDown', f => f(view, new KeyboardEvent('keydown', { key: 'Enter' }))); continue; }
      const { from, to } = view.state.selection, usual = () => view.state.tr.insertText(letter);
      if (!view.someProp('handleTextInput', f => f(view, from, to, letter, usual))) view.dispatch(usual());
    }
  }
  /** Puts the cursor where the finger or the mouse touched, or at the end. */
  cursorAt(x: number, y: number) {
    const { state } = this.view, at = this.view.posAtCoords({ left: x, top: y });
    this.view.dispatch(state.tr.setSelection(at ? Selection.near(state.doc.resolve(at.pos), -1) : Selection.atEnd(state.doc)));
  }
  /** Shows a version that has changes from another device in it. The cursor stays, and undo keeps working for what was typed here. */
  show(json: DocJson) {
    let doc: Node;
    try { doc = schema.nodeFromJSON(json); doc.check(); } catch (error) { console.error(error); return; }
    const { state } = this.view, { tr } = state, before = [...state.doc.children], after = [...doc.children], gaps: number[][] = [];
    const starts = [0]; for (const c of before) starts.push(starts[starts.length - 1] + c.nodeSize);
    let a = 0, b = 0;
    for (const [x, y] of [...common(before, after, nodeKey), [before.length, after.length]]) { if (x > a || y > b) gaps.push([a, x, b, y]); a = x + 1; b = y + 1; }
    for (const [a0, a1, b0, b1] of gaps.reverse()) tr.replaceWith(starts[a0], starts[a1], after.slice(b0, b1));
    if (tr.steps.length) this.view.dispatch(tr.setMeta('addToHistory', false).setMeta('remote', true));
  }
  destroy() { this.stops.forEach(f => f()); this.view.destroy(); }
}

/** A quiet hint while the box is empty. */
function hint({ doc }: EditorState) {
  const first = doc.firstChild!;
  return doc.childCount === 1 && first.type === n.paragraph && !first.content.size ? DecorationSet.create(doc, [Decoration.node(0, first.nodeSize, { class: 'hint-text', 'data-hint': 'Type, or / for more' })]) : null;
}
