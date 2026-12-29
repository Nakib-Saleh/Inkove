// How the special blocks look while you edit: formulas, checkboxes, toggles, code, pictures and pages.
import katex from 'katex';
import type { Node } from 'prosemirror-model';
import { NodeSelection, TextSelection } from 'prosemirror-state';
import type { EditorView, NodeView, NodeViewConstructor } from 'prosemirror-view';
import { onMoved } from '../data/coming';
import { pictureUrl, showing } from '../data/docs';
import { getItem, inTrash, onLibrary } from '../data/library';
import { windowOf } from '../data/window-id';
import { DiagramView, isDiagram } from './diagram-view';
import { schema } from './schema';
import { WindowNode, type Windows } from './window-node';

const drawn = new Map<string, string>();
/** A formula as HTML. Mistakes are shown in red, with the formula as it was typed. */
export function mathHtml(tex: string, display: boolean) {
  const key = `${display ? 1 : 0}${tex}`;
  let html = drawn.get(key);
  if (html === undefined) {
    try { html = katex.renderToString(tex, { displayMode: display, output: 'html', throwOnError: false, errorColor: 'var(--red)', strict: false, maxSize: 60, maxExpand: 500 }); } catch { html = ''; }
    if (drawn.size > 5000) drawn.clear();
    drawn.set(key, html);
  }
  return html;
}
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = '') => { const e = document.createElement(tag); if (className) e.className = className; if (text) e.textContent = text; return e; };
/** lucide's icons, for the parts that React does not draw. */
const icon = (paths: string, size = 16) => `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
const fixed = (button: HTMLButtonElement, label: string) => { button.type = 'button'; button.contentEditable = 'false'; button.setAttribute('aria-label', label); button.title = label; button.tabIndex = -1; };
type Where = () => number | undefined;

export interface Actions { page: string; windows?: Windows; editMath: (pos: number) => void; openPage: (id: string) => void; goToNote: (label: string, from: number) => void }

export function nodeViews(act: Actions): Record<string, NodeViewConstructor> {
  const math = (block: boolean): NodeViewConstructor => (node, view, getPos) => {
    const dom = el(block ? 'div' : 'span', block ? 'math-block' : 'math');
    const draw = (n: Node) => {
      const tex = n.attrs.tex as string, big = block || n.attrs.display as boolean;
      dom.classList.toggle('big', big && !block); dom.classList.toggle('blank', !tex.trim());
      dom.setAttribute('role', 'math'); dom.setAttribute('aria-label', tex || 'Empty formula');
      if (tex.trim()) dom.innerHTML = mathHtml(tex, big); else dom.textContent = block ? 'Empty formula. Tap to write it.' : 'formula';
    };
    draw(node);
    dom.addEventListener('click', e => { const at = getPos(); if (at === undefined || !view.editable) return; e.preventDefault(); act.editMath(at); });
    return { dom, update(n) { if (n.type !== node.type) return false; if (n.attrs.tex !== node.attrs.tex || n.attrs.display !== node.attrs.display) draw(n); node = n; return true; }, ignoreMutation: () => true };
  };
  return {
    math: math(false), math_block: math(true),
    list_item: (node, view, getPos) => new Item(node, view, getPos as Where),
    toggle: (node, view, getPos) => new Toggle(node, view, getPos as Where),
    code_block: (node, view, getPos) => new Code(node, view, getPos as Where),
    image: node => new Picture(node),
    page: node => act.windows && windowOf(node.attrs.id) ? new WindowNode(node, act.windows) : new PageLink(node, act),
    footnote: (node, _, getPos) => {
      const dom = el('sup', 'note', node.attrs.label as string);
      dom.addEventListener('click', () => { const at = getPos(); if (at !== undefined) act.goToNote(node.attrs.label as string, at); });
      return { dom };
    },
    footnote_def: node => { const dom = el('aside', 'note-text'), label = el('span', '', `${node.attrs.label as string}.`), contentDOM = el('div'); label.contentEditable = 'false'; dom.append(label, contentDOM); return { dom, contentDOM, update: n => n.type === node.type && n.attrs.label === node.attrs.label, ignoreMutation: m => m.type !== 'selection' && !contentDOM.contains(m.target) }; },
    raw: () => { const dom = el('div', 'raw'), label = el('span', '', 'Kept as it was in the file'), pre = el('pre'), contentDOM = el('code'); label.contentEditable = 'false'; pre.append(contentDOM); dom.append(label, pre); return { dom, contentDOM, ignoreMutation: m => m.type !== 'selection' && !contentDOM.contains(m.target) }; },
  };
}

class Item implements NodeView {
  dom = el('li'); contentDOM = el('div');
  private box: HTMLButtonElement | null = null;
  constructor(private node: Node, private view: EditorView, private at: Where) { this.dom.append(this.contentDOM); this.show(); }
  private show() {
    const checked = this.node.attrs.checked as boolean | null;
    this.dom.classList.toggle('task', checked !== null);
    if (checked === null) { this.box?.remove(); this.box = null; return; }
    if (!this.box) {
      this.box = el('button', 'check'); fixed(this.box, 'Done'); this.box.setAttribute('role', 'checkbox');
      this.box.innerHTML = icon('<path d="M20 6 9 17l-5-5"/>', 13).replace('1.75', '3');
      this.box.addEventListener('pointerdown', e => e.preventDefault());   // keeps the keyboard as it is
      // In read mode nothing changes, not even a tick.
      this.box.addEventListener('click', () => { const pos = this.at(); if (pos !== undefined && !this.view.dom.closest('.reading')) this.view.dispatch(this.view.state.tr.setNodeMarkup(pos, null, { checked: !this.node.attrs.checked })); });
      this.dom.prepend(this.box);
    }
    this.box.setAttribute('aria-checked', String(checked));
  }
  update(n: Node) { if (n.type !== this.node.type) return false; const changed = n.attrs.checked !== this.node.attrs.checked; this.node = n; if (changed) this.show(); return true; }
  ignoreMutation(m: { type: string; target: globalThis.Node }) { return m.type !== 'selection' && !this.contentDOM.contains(m.target); }
}

class Toggle implements NodeView {
  dom = el('div', 'toggle'); contentDOM = el('div', 'inside');
  private arrow = el('button', 'arrow');
  constructor(private node: Node, private view: EditorView, private at: Where) {
    fixed(this.arrow, 'Open or close');
    this.arrow.innerHTML = icon('<path d="m9 18 6-6-6-6"/>', 18);
    this.arrow.addEventListener('pointerdown', e => e.preventDefault());
    this.arrow.addEventListener('click', () => {
      const pos = this.at();
      if (pos === undefined) return;
      const { state } = this.view, open = !this.node.attrs.open, end = pos + this.node.nodeSize, title = pos + 1 + this.node.firstChild!.nodeSize;
      const tr = state.tr.setNodeMarkup(pos, null, { open }).setMeta('addToHistory', false), { from } = state.selection;
      if (open && this.node.childCount === 1) tr.insert(title, schema.nodes.paragraph.create());
      if (!open && from > title && from < end) tr.setSelection(TextSelection.create(tr.doc, title - 1));   // the cursor can't stay in hidden text
      this.view.dispatch(tr);
    });
    this.dom.append(this.arrow, this.contentDOM); this.show();
  }
  private show() {
    const open = this.node.attrs.open as boolean;
    this.dom.classList.toggle('open', open); this.arrow.setAttribute('aria-expanded', String(open));
    // Ending with a formula, handwriting or a table, it keeps room below to tap or write in, so more can go inside.
    this.dom.classList.toggle('ends-block', this.node.childCount > 1 && !this.node.lastChild!.isTextblock);
  }
  update(n: Node) { if (n.type !== this.node.type) return false; this.node = n; this.show(); return true; }
  ignoreMutation(m: { type: string; target: globalThis.Node }) { return m.type !== 'selection' && !this.contentDOM.contains(m.target); }
}

class Code implements NodeView {
  dom = el('div', 'code'); contentDOM = el('code');
  private lang = el('input');
  /** For Mermaid code: its diagram. */
  private picture: DiagramView | null = null;
  constructor(private node: Node, private view: EditorView, private at: Where) {
    const pre = el('pre'), bar = el('div', 'code-bar'), copy = el('button');
    bar.contentEditable = 'false'; pre.append(this.contentDOM); pre.spellcheck = false;
    Object.assign(this.lang, { value: node.attrs.lang as string, placeholder: 'Plain text', spellcheck: false, autocapitalize: 'off', autocomplete: 'off' });
    this.lang.setAttribute('aria-label', 'Language');
    this.lang.addEventListener('change', () => { const pos = at(); if (pos !== undefined) view.dispatch(view.state.tr.setNodeMarkup(pos, null, { lang: this.lang.value.trim() })); });
    this.lang.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); view.focus(); } });
    fixed(copy, 'Copy the code'); copy.innerHTML = icon('<rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>', 15);
    copy.addEventListener('click', () => { void navigator.clipboard.writeText(this.node.textContent).then(() => { copy.classList.add('done'); setTimeout(() => copy.classList.remove('done'), 900); }, () => {}); });
    bar.append(this.lang, copy); this.dom.append(bar, pre);
    this.diagram(false);
  }
  private diagram(writing: boolean) {
    const want = isDiagram(this.node.attrs.lang);
    if (want && !this.picture) this.picture = new DiagramView(this.dom, this.view, this.at);
    else if (!want && this.picture) { this.picture.destroy(); this.picture = null; }
    this.picture?.show(this.node.textContent, writing);
  }
  update(n: Node) {
    if (n.type !== this.node.type) return false;
    const writing = n.textContent !== this.node.textContent;
    this.node = n;
    if (document.activeElement !== this.lang) this.lang.value = n.attrs.lang as string;
    this.diagram(writing);
    return true;
  }
  stopEvent(e: Event) { return e.target === this.lang || !!this.picture?.dom.contains(e.target as globalThis.Node); }
  ignoreMutation(m: { type: string; target: globalThis.Node }) { return m.type !== 'selection' && !this.contentDOM.contains(m.target); }
  destroy() { this.picture?.destroy(); }
}

class Picture implements NodeView {
  dom = el('span', 'picture');
  private img = el('img');
  private turn = 0;
  constructor(private node: Node) { this.img.addEventListener('error', () => this.missing()); this.img.draggable = false; this.show(); }
  private stop = onMoved(ids => { if (ids.includes((this.node.attrs.src as string).slice(5))) this.show(); });
  private missing() {
    const { src, alt } = this.node.attrs as { src: string; alt: string };
    this.dom.replaceChildren(el('span', 'gone', src.startsWith('file:') ? `${alt ? `${alt}: this` : 'This'} picture is not on this device yet.` : `Picture not found: ${alt || src}`));
  }
  destroy() { this.stop(); this.turn++; }
  private show() {
    const src = this.node.attrs.src as string;
    this.turn++;
    this.img.alt = this.node.attrs.alt as string;
    if (src.startsWith('file:')) { void this.stored(src); return; }
    this.dom.replaceChildren(this.img);
    if (/^(https?|data:image)/i.test(src)) this.img.src = src;
    else this.missing();
  }
  /** While the picture is not on this device, its small copy takes just as much room, so that the text doesn't move when it comes. */
  private async stored(src: string) {
    const turn = ++this.turn, id = src.slice(5), at = await pictureUrl(id), small = at?.small;
    if (this.turn !== turn) return;
    showing(id, !!at && !small);
    if (!at) { this.missing(); return; }
    if (this.dom.classList.contains('away')) {   // its small copy stays until the picture is ready
      const next = new Image();
      next.src = at.url; await next.decode().catch(() => {});
      if (this.turn !== turn) return;
    }
    this.img.src = at.url; this.img.style.cssText = small?.w ? `width: min(${small.w}px, 100%, ${80 * small.w / small.h}vh); aspect-ratio: ${small.w} / ${small.h}` : '';
    this.dom.classList.toggle('away', !!small); this.dom.replaceChildren(this.img);
  }
  update(n: Node) { if (n.type !== this.node.type) return false; const changed = n.attrs.src !== this.node.attrs.src; this.node = n; if (changed) this.show(); return true; }
  ignoreMutation() { return true; }
}

const PAPER = icon('<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M16 13H8"/><path d="M16 17H8"/><path d="M10 9H8"/>', 18);
/**
 * A page inside this one, as a link, or a database, shown right here. Both are the same kind of block, which only holds an id:
 * versions of the app from before databases know it, so there a page with a database in it opens as always, and nothing is lost.
 */
class PageLink implements NodeView {
  dom = el('div', 'page-link');
  /** The page's emoji, or a drawing of a page when it has none. */
  private sign = el('i');
  private name = el('span');
  private icon: string | null | undefined;
  private stop: () => void;
  private base: { dom: HTMLElement; end: () => void } | null = null;
  constructor(node: Node, act: Actions) {
    const id = node.attrs.id as string;
    this.dom.append(this.sign, this.name); this.dom.setAttribute('role', 'link');
    const show = () => {
      const item = getItem(id), here = item && !inTrash(item); this.showBase(!!here && item.kind === 'base', id, act.page);
      const text = here ? item.title || 'Untitled' : item ? `${item.title || 'Untitled'} (in the trash)` : 'This page was deleted'; if (this.name.textContent !== text) this.name.textContent = text; this.dom.classList.toggle('gone', !here);
      const icon = here && typeof item.icon === 'string' ? item.icon : null;
      if (icon !== this.icon) { this.icon = icon; this.sign.className = icon ? 'emoji' : ''; if (icon) this.sign.textContent = icon; else this.sign.innerHTML = PAPER; }
    };
    show(); this.stop = onLibrary(show);
    this.dom.addEventListener('click', () => { if (this.base) return; const item = getItem(id); if (item && !inTrash(item)) act.openPage(id); });
  }
  private showBase(on: boolean, id: string, page: string) {
    if (on === !!this.base) return;
    if (!on) { this.base!.end(); this.base = null; }
    this.dom.classList.toggle('base-block', on); this.dom.classList.toggle('page-link', !on);
    if (!on) { this.dom.setAttribute('role', 'link'); return; }
    this.dom.removeAttribute('role');
    let gone = false, unmount = () => {};
    const dom = el('div'); this.base = { dom, end: () => { gone = true; unmount(); dom.remove(); } };
    this.dom.append(dom);
    void import('../base/block').then(m => { if (!gone) unmount = m.mount(dom, id, page); }).catch((e: unknown) => { console.error(e); dom.textContent = 'This database could not be shown here. Reload Inkove to see it.'; });
  }
  destroy() { this.stop(); this.base?.end(); }
  /** What happens in a database is its own business, not the text's. */
  stopEvent() { return !!this.base; }
  ignoreMutation() { return true; }
}
export const selectNode = (view: EditorView, pos: number) => view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, pos)));
