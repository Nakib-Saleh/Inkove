// One open typed page: the editor, saving, pasting, and what the menus around it need to know.
import { toggleMark } from 'prosemirror-commands';
import { gapCursor } from 'prosemirror-gapcursor';
import { history, redo, redoDepth, redoNoScroll, undo, undoDepth, undoNoScroll } from 'prosemirror-history';
import { keymap } from 'prosemirror-keymap';
import { Slice, type Mark, type Node } from 'prosemirror-model';
import { EditorState, NodeSelection, Plugin, Selection, TextSelection, type Command, type Transaction } from 'prosemirror-state';
import { CellSelection, isInTable, tableEditing } from 'prosemirror-tables';
import { Decoration, DecorationSet, EditorView } from 'prosemirror-view';
import { waiting } from '../data/db';
import { addPicture, onOtherTab, pageStamp, readPage, saveDoc } from '../data/docs';
import { clip, pasted, pastedSheet } from '../ink/clipboard';
import { windowId } from '../data/window-id';
import { device } from '../sync/clock';
import { onRemote } from '../sync/events';
import { homeHref, targetOf, type Target } from '../data/links';
import { common, keyOf, mergePage, readable, type PageVersion } from '../sync/merge';
import type { DocJson, Item, Jot } from '../data/types';
import { booksIn, DONE, onlyBooks, perform } from './bookstep';
import { coKey, coPlugin, Shared } from './collab';
import { around, goToEnd, insertBlock, insertMath, keys, lineInToggle, tidyTables, typing } from './commands';
import type { InkLayer } from './ink-layer';
import { blockChoice } from './block-choice';
import { diagramEditing } from './diagram-view';
import { jotPlugin, jotsOf, JotStep } from './jots';
import { awayLinks, linkPlugin, linkTyped, putLink, signNow, type Sign } from './links';
import { parseMarkdown, writeMarkdown } from './markdown';
import { schema } from './schema';
import { nodeViews } from './views';
import { readyWindows, windowsIn } from './window-node';

const n = schema.nodes, m = schema.marks;
export interface Rect { x: number; y: number; w: number; h: number }
export interface EditorNow {
  canUndo: boolean; canRedo: boolean;
  /** The / menu: what was typed after it, and where it is on the screen. */
  slash: { text: string; rect: Rect } | null;
  /** The list of things to link to, opened with [[ or @. */
  link: { text: string; rect: Rect; sign: string } | null;
  /** The selected text, for the format bar. */
  chosen: { rect: Rect; marks: string[]; href: string } | null;
  /** The formula that is being written. */
  math: { pos: number; tex: string; block: boolean; dom: HTMLElement } | null;
  table: { dom: HTMLElement; align: string | null } | null;
}
export interface Outside {
  openPage: (id: string) => void; openLink: (to: Target, newTab: boolean) => void; changed: (now: EditorNow) => void; stale: () => void; toTitle: () => void; note: (text: string) => void;
  /** Handwriting on the page. */
  ink: InkLayer;
}

/** Text only counts as Markdown when something in it would look different. */
export const looksLikeMarkdown = (s: string) => /^(#{1,6} |[-*+] |\d+[.)] |> |```|~~~|\|.+\|)/m.test(s) || /\$\$|\\[([]|\$[^$\s][^$\n]*\$|\*\*\S|\]\(\S/.test(s);
/** Only letters and numbers, so that every program's way of writing links to headings matches. */
const bare = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}\p{M}]/gu, '');

const titleHint = (title: Node) => title.attrs.level ? `Toggle heading ${title.attrs.level as number}` : 'Toggle';

/** What the bars and menus around the text use of its editor. Typed text on notebook pages has the same ones. */
export type Editing = Pick<PageEditor, 'view' | 'run' | 'mark' | 'setLink' | 'focus' | 'editMath' | 'addMath' | 'addMathBlock' | 'writeMath' | 'closeMath' | 'askLink' | 'pickLink' | 'closeSlash' | 'slashKey'>;

/** The last pages that were open, so that undo goes on where it was after looking at a notebook and coming back. */
const before = new Map<string, EditorState>(), KEPT = 3;

export class PageEditor {
  readonly view: EditorView;
  private slash: Sign | null = null;
  private dismissed = -1;
  private mathAt: number | null = null;
  private timer = 0;
  private dirty = false;
  private since = 0;
  private held = false;
  private saving = 0;
  /** The version that is saved on this device, to merge changes from another device with, and its stamp. */
  private known: PageVersion;
  private knownW: string | null = null;
  /** The page as it was saved when it opened, until its stamp is known. */
  private opened: PageVersion | null = null;
  /** Saved versions from elsewhere that are already in the page here. */
  private seen = new Set<string>();
  private remotes = 0;
  private later_remote: { v: PageVersion; w: string } | null = null;
  /** Editing this page live with another device that has it open too. */
  private shared: Shared;
  private stops: (() => void)[] = [];
  /** Set by the / menu while it is open. True means the key was used. */
  slashKey: ((key: string) => boolean) | null = null;

  static async open(host: HTMLElement, id: string, outside: Outside) {
    // The stamp can wait behind a long save of something else, such as many strokes from another device. The page opens without it.
    const stamp = pageStamp(id).catch(() => null), rec = await readPage(id);
    let doc: Node;
    try { doc = rec ? schema.nodeFromJSON(rec.doc) : n.doc.create(null, n.paragraph.create()); doc.check(); } catch (error) { throw new Error('This page could not be read', { cause: error }); }
    const jots = rec?.jots ?? [], was = before.get(id), loose = await readyWindows(rec?.doc);
    before.delete(id);
    const same = was && was.doc.eq(doc) && keyOf(jotsOf(was)) === keyOf(jots);   // not when it was changed meanwhile
    const editor = new PageEditor(host, id, doc, jots, outside, same ? was : null);
    editor.stamped(stamp, rec ? { doc: rec.doc, jots } : null);
    loose();
    return editor;
  }
  private constructor(host: HTMLElement, readonly id: string, doc: Node, jots: Jot[], private outside: Outside, was: EditorState | null) {
    this.known = { doc: doc.toJSON() as DocJson, jots };
    const flush = () => this.flush();
    let state = EditorState.create({ doc, plugins: this.plugins(jots) });
    if (was) { state = was.reconfigure({ plugins: state.plugins }); state = state.apply(state.tr.setSelection(Selection.atStart(state.doc))); }
    this.view = new EditorView(host, {
      state,
      nodeViews: nodeViews({ page: id, windows: outside.ink.windows, editMath: pos => this.editMath(pos), openPage: outside.openPage, goToNote: (label, from) => this.goToNote(label, from) }),
      attributes: { class: 'typed', 'aria-label': 'Page', role: 'textbox', 'aria-multiline': 'true', spellcheck: 'true' },
      scrollMargin: { top: 90, bottom: 110, left: 0, right: 0 }, scrollThreshold: { top: 60, bottom: 90, left: 0, right: 0 },
      dispatchTransaction: tr => {
        this.view.updateState(this.view.state.apply(tr));
        if (this.mathAt !== null && tr.docChanged) { const r = tr.mapping.mapResult(this.mathAt); this.mathAt = r.deleted ? null : r.pos; }
        // What was written in a window is kept by its notebook. Nothing on this page changed.
        const books = tr.docChanged && !tr.getMeta('live') && !tr.getMeta(DONE) ? booksIn(tr) : [], here = tr.docChanged && !onlyBooks(tr);
        if (here && !tr.getMeta('remote')) this.later();
        if (here) this.shared?.changed();
        if (books.length) {
          const did = books.filter(s => perform(s.change)), way = tr.getMeta('history$') as { redo: boolean } | undefined;
          // It was undone in the notebook already: undo goes on with what was done before it.
          if (way && !here && !did.length) { (way.redo ? redoNoScroll : undoNoScroll)(this.view.state, this.view.dispatch); return; }
          this.wrote = books[0].change.page;
        }
        this.tell();
      },
      handleTextInput: (view, from, _, text) => {
        if (text === '/' && !view.state.selection.$from.parent.type.spec.code) { const before = view.state.doc.textBetween(view.state.selection.$from.start(), from, '', ' '); if (!before || /\s$/.test(before)) { this.slash = { from, sign: '/' }; this.dismissed = -1; } }
        return this.typedLink(from, text);
      },
      handleKeyDown: (_, e) => {
        if (this.slashNow() && this.slashKey && !e.isComposing && ['ArrowUp', 'ArrowDown', 'Enter', 'Tab', 'Escape'].includes(e.key)) return this.slashKey(e.key);
        if (e.key === 'ArrowUp' && !e.shiftKey && this.atTop()) { outside.toTitle(); return true; }
        if (e.key === 'Backspace' && this.view.state.selection.empty && this.view.state.selection.$from.pos === 1 && doc && !this.view.state.selection.$from.parent.content.size && this.view.state.doc.childCount === 1 && this.view.state.doc.firstChild!.type === n.paragraph) { outside.toTitle(); return true; }
        if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'm' && e.shiftKey) { this.addMath(); return true; }
        if (e.key === 'Enter' && this.view.state.selection instanceof NodeSelection && [n.math, n.math_block].includes(this.view.state.selection.node.type)) { this.editMath(this.view.state.selection.from); return true; }
        return false;
      },
      handleClick: (_, pos, e) => this.click(pos, e),
      handleDOMEvents: {
        pointerdown: () => { this.held = true; return false; },
        // On the press, not the click: a second quick tap there would count as a double click and do nothing.
        mousedown: (view, e) => { if (e.button || this.outside.ink.reading || !lineInToggle(view, e.target, e.clientY)) return false; e.preventDefault(); return true; },
        click: (_, e) => { if (e.target instanceof Element && e.target.closest('a')) e.preventDefault(); return false; },   // `click` below opens links
        focus: () => { this.tell(); return false; }, blur: () => { setTimeout(() => this.tell()); return false; },
      },
      handlePaste: (view, e) => this.paste(view, e),
      handleDrop: (view, e) => {
        const files = [...e.dataTransfer?.files ?? []].filter(f => f.type.startsWith('image/'));
        if (!files.length || files.length !== e.dataTransfer!.files.length) return false;
        const at = view.posAtCoords({ left: e.clientX, top: e.clientY });
        if (at) view.dispatch(view.state.tr.setSelection(Selection.near(view.state.doc.resolve(at.pos))));
        void this.addPictures(files);
        return true;
      },
      clipboardTextParser: (text, $at, plain) => {
        if (plain || $at.parent.type.spec.code) return undefined as unknown as Slice;
        return sliceOf(parseMarkdown(text));
      },
      clipboardTextSerializer: slice => {
        const { content } = slice, one = content.childCount === 1 && content.firstChild!.isTextblock ? content.firstChild! : null;
        const line = one ? one.content : content;
        if (one || content.firstChild?.isInline) return line.textBetween(0, line.size, '\n', leaf => leaf.type === n.math ? `$${leaf.attrs.tex as string}$` : leaf.type === n.hard_break ? '\n' : '');
        try { return writeMarkdown(n.doc.create(null, awayLinks(slice).content)).trimEnd(); } catch { return content.textBetween(0, content.size, '\n'); }
      },
    });
    const up = () => { this.held = false; this.tell(); }, hidden = () => { if (document.visibilityState === 'hidden') flush(); };
    addEventListener('pointerup', up); addEventListener('pointercancel', up); addEventListener('pagehide', flush); document.addEventListener('visibilitychange', hidden);
    waiting.add(flush);
    this.stops.push(() => { removeEventListener('pointerup', up); removeEventListener('pointercancel', up); removeEventListener('pagehide', flush); document.removeEventListener('visibilitychange', hidden); waiting.delete(flush); }, onOtherTab(id => { if (id === this.id) this.reload(); }),
      onRemote(a => { const mine = a.docs.find(d => d.id === this.id); if (mine) this.remote(mine, mine.w); }));
    const editor = this;
    this.shared = new Shared({
      id, view: this.view, me: device,
      busy: () => this.outside.ink.busy,
      saved: () => this.known,
      show: (target, extra) => this.showVersion(target, extra),
      saveSoon: () => editor.later(),
    });
    this.tell();
  }

  private plugins(jots: Jot[]) {
    return [
      this.outside.ink.plugin(), jotPlugin(jots),
      typing(() => { const { selection } = this.view.state; if (selection instanceof NodeSelection) this.editMath(selection.from); }),
      linkPlugin(() => this.outside.ink.busy), keymap(keys), blockChoice, diagramEditing, tableEditing(), tidyTables, gapCursor(), history(), coPlugin(),
      new Plugin({ props: { decorations: state => this.hints(state) } }),
    ];
  }
  /** A quiet hint on the empty line with the cursor, like in Notion. */
  private hints(state: EditorState) {
    const { $from, empty } = state.selection, block = $from.parent, out: Decoration[] = [];
    const hint = (at: number, node: Node, text: string) => out.push(Decoration.node(at, at + node.nodeSize, { class: 'hint-text', 'data-hint': text }));
    if (state.doc.childCount === 1 && state.doc.firstChild!.type === n.paragraph && !state.doc.firstChild!.content.size) hint(0, state.doc.firstChild!, 'Start writing, or type / to add something');
    else if (empty && block.isTextblock && !block.content.size && $from.depth) {
      const type = block.type.name, inside = around($from, n.table, n.blockquote);
      const last = $from.depth > 1 && $from.node(-1).type === n.toggle && $from.index(-1) === $from.node(-1).childCount - 1;
      const text = type === 'heading' ? block.attrs.level ? `Heading ${block.attrs.level as number}` : 'Name of the group' : type === 'toggle_title' ? titleHint(block) : type === 'code_block' ? 'Write code, or press Enter to leave' : type === 'paragraph' && last ? 'Write inside, or press Enter to leave' : type === 'paragraph' && $from.depth === 1 && !inside ? 'Type / to add something' : '';
      if (text) hint($from.before(), block, text);
    }
    // Empty titles stay visible, or a closed toggle would look like nothing.
    state.doc.descendants((node, pos) => { if (node.type === n.toggle_title && !node.content.size && !out.some(d => d.from === pos)) hint(pos, node, titleHint(node)); return !node.isTextblock && node.type !== n.table; });
    if (this.found) out.push(Decoration.inline(this.found.from, Math.min(this.found.to, state.doc.content.size), { class: 'found' }));
    return DecorationSet.create(state.doc, out);
  }

  /* ---------- what the menus show ---------- */
  private slashNow() { return signNow(this.view.state, this.slash, this.dismissed); }
  /** Opens the list of things to link to after [[ or @, and takes [[Name]] when there is something with that name. */
  private typedLink(from: number, text: string) {
    const { opens, picks } = linkTyped(this.view.state, from, text, this.slashNow());
    if (picks) { this.pickLink(picks); return true; }
    if (opens) { this.slash = opens; this.dismissed = -1; }
    return false;
  }
  /** Opens the list of things to link to from a button. */
  askLink() { this.slash = { from: this.view.state.selection.from, sign: '@' }; this.dismissed = -1; this.view.dispatch(this.view.state.tr.insertText('@').scrollIntoView()); this.focus(); }
  /** Puts a link to an item in place of what was typed after [[ or @. */
  pickLink(item: Item) {
    const now = this.slashNow(), { selection } = this.view.state;
    this.slash = null;
    this.view.dispatch(putLink(this.view.state, item, now?.from ?? selection.from, now?.to ?? selection.to)); this.focus();
  }
  private rectOf(from: number, to: number): Rect {
    const a = this.view.coordsAtPos(from), b = this.view.coordsAtPos(to, -1), left = Math.min(a.left, b.left), right = a.top === b.top ? Math.max(a.right, b.right) : Math.max(a.left, b.right) ;
    return { x: left, y: Math.min(a.top, b.top), w: Math.max(0, right - left), h: Math.max(a.bottom, b.bottom) - Math.min(a.top, b.top) };
  }
  tell() {
    const { view } = this;
    if (!view || view.isDestroyed) return;
    const { state } = view, { selection } = state, slash = this.slashNow(), focused = view.hasFocus();
    if (!slash) this.slash = this.slash && state.selection.$from.pos >= this.slash.from && this.dismissed !== this.slash.from ? this.slash : null;
    const text = selection instanceof TextSelection && !selection.empty && !selection.$from.parent.type.spec.code && !this.held && focused;
    const link = text ? m.link.isInSet(state.doc.nodeAt(selection.from)?.marks ?? []) : undefined;
    const math = this.mathAt === null ? null : state.doc.nodeAt(this.mathAt), dom = math && view.nodeDOM(this.mathAt!);
    const table = isInTable(state) && focused ? around(selection instanceof CellSelection ? selection.$anchorCell : selection.$from, n.table) : null, tableDom = table && view.nodeDOM(table.pos), cell = table && around(selection.$from, n.table_cell, n.table_header);
    this.outside.changed({
      canUndo: undoDepth(state) > 0, canRedo: redoDepth(state) > 0,
      slash: slash?.sign === '/' && focused ? { text: slash.text, rect: this.rectOf(slash.from, slash.to) } : null,
      link: slash && slash.sign !== '/' && focused ? { text: slash.text.replace(/\]$/, ''), sign: slash.sign, rect: this.rectOf(slash.from, slash.to) } : null,
      chosen: text ? { rect: this.rectOf(selection.from, selection.to), marks: Object.keys(m).filter(name => { let all = true, any = false; state.doc.nodesBetween(selection.from, selection.to, c => { if (c.isText) { any = true; if (!m[name].isInSet(c.marks)) all = false; } }); return any && all; }), href: (link as Mark | undefined)?.attrs.href as string ?? '' } : null,
      math: math && dom instanceof HTMLElement ? { pos: this.mathAt!, tex: math.attrs.tex as string, block: math.type === n.math_block, dom } : null,
      table: tableDom instanceof HTMLElement ? { dom: tableDom, align: (cell?.node.attrs.align as string | undefined) ?? null } : null,
    });
  }
  /** For typing. Handwriting turns that off, so it is turned on again first. */
  focus() { this.outside.ink.allowTyping(); this.view.focus(); }
  /**
   * After writing, a key on a keyboard types on where the cursor was, and the pens go away. When nothing was typed yet, or the cursor is out of
   * sight, `after` is what was written last: typing goes on at the end of its line, or on an empty line below its block, made when there is none. Then only a letter is
   * typed, and other keys just bring the cursor there, so that Backspace can't take away what was just written. False when the browser does the
   * rest, now in the text: for keys the page leaves to it, like the arrows, and for ones that begin a letter in some languages.
   */
  typeOn(e: KeyboardEvent, after: { pos: number; line: boolean } | null) {
    const { view } = this;
    if (after) {
      const { doc, tr } = view.state;
      if (after.line) tr.setSelection(Selection.near(doc.resolve(doc.resolve(after.pos).end())));
      else {
        const at = after.pos + (doc.nodeAt(after.pos)?.nodeSize ?? 0), next = doc.nodeAt(at);
        if (next?.type === n.paragraph && !next.content.size) tr.setSelection(TextSelection.create(doc, at + 1));
        else tr.insert(at, n.paragraph.create()).setSelection(TextSelection.create(tr.doc, at + 1));
      }
      view.dispatch(tr.scrollIntoView());
    }
    this.focus();
    if (e.isComposing || e.key === 'Process' || e.key === 'Dead') return false;
    const letter = e.key.length === 1;
    if (after) { if (!letter) return true; }
    else if (view.someProp('handleKeyDown', f => f(view, e))) return true;
    else if (!letter) return false;
    const { from, to } = view.state.selection, typed = () => view.state.tr.insertText(e.key, from, to);
    if (!view.someProp('handleTextInput', f => f(view, from, to, e.key, typed))) view.dispatch(typed().scrollIntoView());
    return true;
  }
  run(command: Command) { command(this.view.state, this.view.dispatch, this.view); this.focus(); }
  mark(name: string) { this.run(toggleMark(m[name], undefined, { removeWhenPresent: false })); }
  setLink(href: string) {
    const { from, to } = this.view.state.selection, tr = this.view.state.tr.removeMark(from, to, m.link), at = href.trim();
    if (at) tr.addMark(from, to, m.link.create({ href: homeHref(at) !== at ? homeHref(at) : /^([a-z][\w+.-]*:|#|\/)/i.test(at) ? at : `https://${at}` }));
    this.view.dispatch(tr); this.focus();
  }
  // After writing, undo must not bring the keyboard up, or scroll to where the text cursor was.
  undo() { if (this.outside.ink.writing) undoNoScroll(this.view.state, this.view.dispatch); else this.run(undo); }
  /** The page of a notebook that the last change was on. */
  private wrote = '';
  /** Undo or redo from a tap with fingers. Gives words for it when nothing on the screen shows what changed. */
  step(back: boolean): string | null {
    const { view } = this, was = view.state, jots = new Map(jotsOf(was).map(j => [j.id, j]));
    if (!(back ? undoDepth(was) : redoDepth(was))) return back ? 'Nothing to undo' : 'Nothing to redo';
    this.wrote = '';
    if (back) this.undo(); else this.redo();
    const now = view.state, next = jotsOf(now), at = was.doc.content.findDiffStart(now.doc.content) ?? next.find(j => jots.get(j.id) !== j)?.pos ?? [...jots.values()].find(j => !next.some(k => k.id === j.id))?.pos;
    if (this.wrote && windowsIn(now.doc).some(w => { const r = w.page === this.wrote && (view.nodeDOM(w.pos) as HTMLElement | null)?.getBoundingClientRect(); return r && r.bottom > 60 && r.top < innerHeight - 40; })) return null;
    const y = at == null ? null : view.coordsAtPos(Math.min(at, now.doc.content.size)).top;
    return y !== null && y > 40 && y < innerHeight - 40 ? null : back ? 'Undone' : 'Redone';
  }
  redo() { if (this.outside.ink.writing) redoNoScroll(this.view.state, this.view.dispatch); else this.run(redo); }

  /** Takes away the typed "/word" before running what was picked. */
  pickSlash(run: () => void) {
    const now = this.slashNow();
    this.slash = null;
    if (now) this.view.dispatch(this.view.state.tr.delete(now.from, now.to));
    run();
  }
  closeSlash() { this.dismissed = this.slash?.from ?? -1; this.slash = null; this.tell(); }

  /* ---------- formulas ---------- */
  editMath(pos: number) { this.mathAt = pos; this.tell(); }
  addMath() { this.editMath(insertMath(this.view.state, this.view.dispatch)); }
  addMathBlock() {
    const before = new Set<Node>();
    this.view.state.doc.descendants(c => { if (c.type === n.math_block) before.add(c); });
    const node = n.math_block.create();
    insertBlock(node)(this.view.state, this.view.dispatch);
    let at = -1;
    this.view.state.doc.descendants((c, pos) => { if (at < 0 && c === node) at = pos; });
    if (at >= 0) this.editMath(at);
  }
  writeMath(tex: string) {
    if (this.mathAt === null) return;
    this.view.dispatch(this.view.state.tr.setNodeAttribute(this.mathAt, 'tex', tex));
  }
  /** Ends writing a formula, with the cursor right after it. An empty one goes away. */
  closeMath(focus = true) {
    const at = this.mathAt;
    if (at === null) return;
    this.mathAt = null;
    const { state } = this.view, node = state.doc.nodeAt(at);
    if (!node) { this.tell(); return; }
    const tr = state.tr;
    if (!(node.attrs.tex as string).trim()) { if (node.isBlock) tr.replaceWith(at, at + 1, n.paragraph.create()); else tr.delete(at, at + 1); if (focus) tr.setSelection(Selection.near(tr.doc.resolve(at), 1)); }
    else {
      if ((node.attrs.tex as string).trim() !== node.attrs.tex) tr.setNodeAttribute(at, 'tex', (node.attrs.tex as string).trim());
      // Last in the page, or in a toggle: a new line under it, in the same place, so writing goes on there.
      const $at = tr.doc.resolve(at);
      if (focus && node.isBlock && $at.index() === $at.parent.childCount - 1) tr.insert(at + 1, n.paragraph.create());
      if (focus) tr.setSelection(Selection.near(tr.doc.resolve(at + 1), 1));
    }
    this.view.dispatch(tr);
    if (focus) this.focus();
  }

  /* ---------- taps, links and finding things ---------- */
  private click(_: number, e: MouseEvent) {
    const { state } = this.view, last = state.doc.lastChild!, dom = this.view.dom.lastElementChild;
    if (dom && !this.outside.ink.reading && e.clientY > dom.getBoundingClientRect().bottom && !(last.type === n.paragraph && !last.content.size)) {   // below the last line: start a new one
      const tr = state.tr.insert(state.doc.content.size, n.paragraph.create());
      this.view.dispatch(tr.setSelection(TextSelection.atEnd(tr.doc)));
      return true;
    }
    if (!this.outside.ink.reading && lineInToggle(this.view, e.target, e.clientY)) return true;
    const href = e.target instanceof Element ? e.target.closest('a')?.getAttribute('href') : null, to = targetOf(href);
    if (!href || e.shiftKey) return false;
    if (to) this.outside.openLink(to, e.ctrlKey || e.metaKey);
    else if (href.startsWith('#')) { if (!this.goToHeading(href.slice(1))) this.outside.note('No heading on this page matches that link.'); }
    else if (/^(https?|mailto|tel):/i.test(href)) window.open(href, '_blank', 'noopener');
    else this.outside.note(`This link points to a file outside Inkove: ${href}`);
    return true;
  }
  private show(pos: number) {
    const dom = this.view.nodeDOM(pos);
    // Toggles around it are opened first, so that it can be seen.
    const tr = this.view.state.tr, $pos = this.view.state.doc.resolve(pos);
    for (let d = $pos.depth; d > 0; d--) if ($pos.node(d).type === n.toggle && !$pos.node(d).attrs.open) tr.setNodeMarkup($pos.before(d), null, { open: true }).setMeta('addToHistory', false);
    if (tr.docChanged) this.view.dispatch(tr);
    (dom instanceof HTMLElement ? dom : dom?.parentElement)?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }
  goToHeading(link: string) {
    let name = link;
    try { name = decodeURIComponent(link); } catch { /* used as it is */ }
    const want = bare(name); let at = -1;
    this.view.state.doc.descendants((node, pos) => { if (at < 0 && (node.type === n.heading || (node.type === n.toggle_title && node.attrs.level)) && bare(node.textBetween(0, node.content.size, '', leaf => leaf.type === n.math ? leaf.attrs.tex as string : '')) === want) at = pos; return !node.isTextblock; });
    if (at < 0) return false;
    this.show(at);
    return true;
  }
  /** Tapping a footnote goes to its text. */
  private goToNote(label: string, from: number) {
    let at = -1;
    this.view.state.doc.descendants((node, pos) => { if (node.type === n.footnote_def && node.attrs.label === label && pos !== from) at = pos; });
    if (at >= 0) this.show(at); else this.outside.note('This note has no text on this page.');
  }
  private found: { from: number; to: number } | null = null;
  /** Goes to the first place with these words, after a search. */
  find(words: string) {
    const want = words.trim().toLowerCase(); let hit: { from: number; to: number } | null = null;
    for (const w of [want, ...want.split(/\s+/)]) {
      this.view.state.doc.descendants((node, pos) => {
        if (hit) return false;
        if ((node.type === n.math || node.type === n.math_block) && (node.attrs.tex as string).toLowerCase().includes(w)) hit = { from: pos, to: pos + node.nodeSize };
        if (!node.isTextblock) return true;
        const i = node.textBetween(0, node.content.size, '', '\ufffc').toLowerCase().indexOf(w);
        if (i >= 0) hit = { from: pos + 1 + i, to: pos + 1 + i + w.length };
        return !hit;
      });
      if (hit) break;
    }
    if (!hit) return;
    this.found = hit;
    const { from } = hit as { from: number }, $from = this.view.state.doc.resolve(from);
    this.show($from.depth ? $from.before() : from);
    this.view.dispatch(this.view.state.tr);
    setTimeout(() => { this.found = null; if (!this.view.isDestroyed) this.view.dispatch(this.view.state.tr); }, 2500);
  }

  /* ---------- pasting and pictures ---------- */
  private paste(view: EditorView, e: ClipboardEvent) {
    const data = e.clipboardData;
    if (!data) return false;
    const html = data.getData('text/html'), text = data.getData('text/plain'), files = [...data.files].filter(f => f.type.startsWith('image/'));
    if (view.state.selection.$from.parent.type.spec.code) return false;
    const sheet = pastedSheet(data);
    if (sheet) { insertBlock(n.page.create({ id: windowId(sheet) }))(view.state, view.dispatch); return true; }
    if (pasted(data).ink) { if (pasteTyped(view)) return true; this.outside.ink.paste(); return true; }
    if (files.length && !text) { void this.addPictures(files); return true; }
    // Code editors also give coloured HTML, which only hides that the text itself is Markdown.
    if (html && text && !html.includes('data-pm-slice') && looksLikeMarkdown(text) && !/<(h[1-6]|ul|ol|table|strong|b|em|blockquote|img|math)[\s>]|class="katex/i.test(html)) {
      view.dispatch(view.state.tr.replaceSelection(sliceOf(parseMarkdown(text))).scrollIntoView().setMeta('paste', true));
      return true;
    }
    return false;
  }
  /** Pictures go on the page like handwriting, where they can be moved and resized. */
  async addPictures(files: File[]) {
    const srcs = (await Promise.all(files.map(f => addPicture(f).catch(() => null)))).flatMap(src => src ? [src.slice(5)] : []);
    if (srcs.length < files.length) this.outside.note('Some pictures could not be added.');
    if (!this.view.isDestroyed && srcs.length) await this.outside.ink.addPictures(srcs);
  }

  private atTop() {
    const { $from, empty } = this.view.state.selection;
    if (!empty) return false;
    const first = this.view.state.doc.firstChild!;
    return $from.pos <= first.nodeSize && $from.depth > 0 && $from.index(0) === 0 && $from.parent === this.firstLine() && this.view.endOfTextblock('up');
  }
  private firstLine() { let b: Node | null = this.view.state.doc.firstChild; while (b && !b.isTextblock) b = b.firstChild; return b; }
  /** Puts the cursor at the start. `text` is what was after the cursor in the title. */
  start(text = '') {
    const tr = this.view.state.tr;
    if (text) tr.insert(0, n.paragraph.create(null, schema.text(text)));
    this.view.dispatch(tr.setSelection(Selection.atStart(tr.doc)).scrollIntoView());
    this.focus();
  }
  /** For a tap on the empty space below the text. */
  end() { goToEnd(this.view.state, this.view.dispatch); this.focus(); }
  /** Puts the cursor into the block at this place. */
  placeIn(pos: number) { const { state } = this.view; this.view.dispatch(state.tr.setSelection(Selection.near(state.doc.resolve(pos + 1)))); }

  /* ---------- saving ---------- */
  private later() {
    if (!this.dirty) this.since = Date.now();
    this.dirty = true; clearTimeout(this.timer);
    // Saving waits while the pen is down. After a while without a pause, it happens right after a stroke.
    this.timer = window.setTimeout(() => { if (this.outside.ink.busy) this.later(); else this.flush(); }, Date.now() - this.since > 4000 && !this.outside.ink.busy ? 0 : 400);
  }
  flush() {
    if (!this.dirty) return;
    clearTimeout(this.timer);
    this.dirty = false;
    const version: PageVersion = { doc: this.view.state.doc.toJSON() as DocJson, jots: jotsOf(this.view.state) }, remotes = this.remotes;
    this.saving++;
    // If the saved page changed meanwhile, from another device or tab, it is merged instead of written over.
    void saveDoc(this.id, version.doc, version.jots, () => ({ w: this.knownW, was: this.opened, base: this.known, merge: mergePage })).then(r => {
      this.saving--;
      if (!r) { if (!this.view.isDestroyed) this.dirty = true; return; }
      if (r.found === null && remotes !== this.remotes) return;   // a version from elsewhere came after this one, and includes it
      if (r.found !== null && !this.seen.has(r.found)) {
        if (!readable(r.doc)) { if (!this.view.isDestroyed) this.outside.stale(); return; }
        // The page here doesn't have what was merged in yet.
        this.seen.add(r.found);
        if (!this.view.isDestroyed) {
          const now: PageVersion = { doc: this.view.state.doc.toJSON() as DocJson, jots: jotsOf(this.view.state) };
          this.showVersion(mergePage(version, now, r), this.shared.shared() ? tr => tr.setMeta('addToHistory', false) : undefined);
        }
      }
      this.known = { doc: r.doc, jots: r.jots }; this.knownW = r.w; this.opened = null;
    });
  }
  private stamped(stamp: Promise<string | null>, opened: PageVersion | null) {
    this.opened = opened;
    void stamp.then(w => { if (w === null || this.knownW !== null) return; this.knownW = w; this.opened = null; });
  }

  /* ---------- changes from another device ---------- */
  /**
   * Shows a version of this page that came from another device. What was typed here since the
   * last save is merged into it, and undo keeps working for what was done here.
   */
  remote(theirs: PageVersion, w: string, waited = false) {
    if (this.view.isDestroyed || this.seen.has(w)) return;
    // Written by a newer Inkove, with blocks that this one doesn't know. It can't be shown, and nothing may be saved over it.
    if (!readable(theirs.doc)) { this.outside.stale(); return; }
    // Never while the pen is writing: the page must not move under it. And while the page is edited live, the steps
    // for what was saved there may still be on their way: they come first, or the same text would be put in twice.
    if (this.outside.ink.busy || (!waited && this.shared.shared())) {
      this.later_remote = { v: theirs, w };
      setTimeout(() => { if (this.later_remote?.w !== w) return; this.later_remote = null; this.remote(theirs, w, true); }, this.outside.ink.busy ? 300 : 800);
      return;
    }
    this.seen.add(w); this.remotes++;
    const { state } = this.view, live = !!this.shared.shared(), ahead = this.dirty || this.saving > 0 || live;
    const mine: PageVersion = { doc: state.doc.toJSON() as DocJson, jots: jotsOf(state) };
    const target = ahead ? mergePage(this.known, mine, theirs) : theirs;
    this.known = theirs; this.knownW = w; this.opened = null;
    // While the page is edited live with another device, what came the slow way goes to it as steps too.
    if (live) { this.showVersion(target, tr => tr.setMeta('addToHistory', false)); return; }
    this.showVersion(target);
    // The merged version has to be saved, so that the other device gets what was typed here too.
    if (ahead) this.later();
  }
  private showVersion(target: PageVersion, extra: (tr: Transaction) => void = tr => tr.setMeta('addToHistory', false).setMeta('remote', true)) {
    let doc: Node;
    try { doc = schema.nodeFromJSON(target.doc); doc.check(); } catch (error) { console.error(error); return; }
    const { state } = this.view, tr = state.tr, before: Node[] = [], after: Node[] = [], starts: number[] = [];
    state.doc.forEach((c, at) => { before.push(c); starts.push(at); });
    starts.push(state.doc.content.size);
    doc.forEach(c => after.push(c));
    const pairs = [...common(before, after, nodeKey), [before.length, after.length] as [number, number]], gaps: number[][] = [];
    let a = 0, b = 0;
    for (const [x, y] of pairs) { if (x > a || y > b) gaps.push([a, x, b, y]); a = x + 1; b = y + 1; }
    for (const [a0, a1, b0, b1] of gaps.reverse()) tr.replaceWith(starts[a0], starts[a1], after.slice(b0, b1));
    // The cursor stays in its line. Left to itself it can move onto a database, a picture or a formula below, and the next letter typed would take that one's place.
    const { selection } = state;
    if (selection instanceof TextSelection && tr.docChanged) {
      const i = selection.$head.index(0), gap = gaps.find(g => i >= g[0] && i < g[1]);
      if (gap) {
        let at = 0; const to = Math.min(gap[2] + i - gap[0], gap[3] - 1);
        after.slice(0, Math.max(0, to)).forEach(c => { at += c.nodeSize; });
        const $at = tr.doc.resolve(Math.min(at + Math.min(selection.head - starts[i], Math.max(1, (after[to]?.nodeSize ?? 2) - 1)), tr.doc.content.size));
        tr.setSelection($at.parent.inlineContent ? TextSelection.create(tr.doc, $at.pos) : Selection.findFrom($at, -1, true) ?? Selection.findFrom($at, 1, true) ?? tr.selection);
      }
    }
    // Handwriting on the text: new and changed notes come from the other version.
    const now = new Map(jotsOf(state).map(j => [j.id, j])), want = new Map(target.jots.map(j => [j.id, j]));
    // Also what is somewhere else there: a mark whose line was changed or deleted, or a drawing that stayed when its line went.
    const drop = [...now.values()].filter(j => { const w = want.get(j.id); return !w || keyOf(w.strokes) !== keyOf(j.strokes) || w.side !== j.side || w.to !== j.to || w.pos !== tr.mapping.map(j.pos, j.to === 'line' ? -1 : 1); });
    const add = target.jots.filter(j => { const o = now.get(j.id); return !o || drop.includes(o); }).filter(j => j.pos <= tr.doc.content.size);
    if (drop.length || add.length) {
      if (drop.length) tr.step(new JotStep(drop, []));
      if (add.length) tr.step(new JotStep([], add));
    }
    extra(tr);
    if (!tr.steps.length && !tr.getMeta(coKey)) return;
    this.view.dispatch(tr);
  }
  /** The page was changed in another tab. Shows that version, unless something here is still being written. */
  private reload() { if (!this.dirty) this.outside.stale(); }
  destroy() {
    if (this.mathAt !== null) this.closeMath(false);
    // Room with nothing written in it is not kept. Not while the page is edited live: the other device may be about to write there.
    if (!this.outside.ink.reading && !this.shared.shared()) this.outside.ink.closeHoles();
    this.shared.close();
    this.flush();
    this.stops.forEach(f => f());
    const { state } = this.view;
    if (undoDepth(state) || redoDepth(state)) { before.delete(this.id); before.set(this.id, state); if (before.size > KEPT) before.delete(before.keys().next().value!); }
    this.view.destroy();
  }
}

const keysOfNodes = new WeakMap<Node, string>();
/** The same text for blocks with the same contents. Blocks never change, so it is worked out once. */
export function nodeKey(node: Node) {
  let k = keysOfNodes.get(node);
  if (k === undefined) keysOfNodes.set(node, k = keyOf(node.toJSON() as object));
  return k;
}

/** Typed text that was copied from a notebook page goes in as text. Handwriting copied with it is left out. */
export function pasteTyped(view: EditorView) {
  const docs = clip().flatMap(i => i.rec.typed ? [i.rec.typed.doc] : []);
  if (!docs.length) return false;
  try { view.dispatch(view.state.tr.replaceSelection(sliceOf(n.doc.create(null, docs.flatMap(d => [...schema.nodeFromJSON(d).children])))).scrollIntoView()); } catch (error) { console.error(error); }
  return true;
}
/** What to paste for a whole page: its first and last lines join the text around them. */
export function sliceOf(doc: Node) {
  const { content } = doc;
  return new Slice(content, content.firstChild?.type === n.paragraph ? 1 : 0, content.lastChild?.type === n.paragraph ? 1 : 0);
}
