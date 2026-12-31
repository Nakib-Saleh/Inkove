// A Mermaid diagram, drawn under the code that makes it. The code shows only while the cursor is in it: a tap on
// the diagram goes there. Mermaid itself is loaded the first time a diagram comes near the screen, and only then.
import { Plugin, TextSelection } from 'prosemirror-state';
import { Decoration, DecorationSet, type EditorView } from 'prosemirror-view';
import { saved } from '../data/db';

export const isDiagram = (lang: unknown) => typeof lang === 'string' && /^(mermaid|mmd)$/i.test(lang.trim());

type Drawn = { svg: string } | { error: string };
const drawn = new Map<string, Drawn>();
const keep = (key: string, d: Drawn) => { drawn.delete(key); drawn.set(key, d); if (drawn.size > 60) drawn.delete(drawn.keys().next().value!); };
const dark = () => document.documentElement.dataset.theme === 'dark';
let loading: Promise<typeof import('./diagram')> | null = null;
const load = () => loading ??= import('./diagram').catch((error: unknown) => { loading = null; throw error; });

/** The diagrams that are shown, to draw again in the other colours. */
const live = new Set<DiagramView>();
let colours: MutationObserver | null = null;
/** One watcher for each scrolling page, for what comes near the screen. */
const watchers = new WeakMap<Element, IntersectionObserver>();
const near = new WeakMap<Element, DiagramView>();

// What did not load is tried again when the connection returns, when Inkove is shown again, and now and then meanwhile.
const waiting = new Set<DiagramView>(), SOON = 4000;
let next = 0, pause = SOON;
function again() {
  clearTimeout(next); next = 0;
  if (document.visibilityState !== 'visible') return;
  const all = [...waiting]; waiting.clear();
  all.forEach(d => void d.draw());
}
addEventListener('online', again); document.addEventListener('visibilitychange', again);

export class DiagramView {
  readonly dom = document.createElement('div');
  private text = '';
  private shown = '';
  private timer = 0;
  private close = false;
  private watcher: IntersectionObserver | null = null;
  constructor(private holder: HTMLElement, private view: EditorView, private at: () => number | undefined) {
    this.dom.className = 'diagram-view'; this.dom.contentEditable = 'false';
    this.dom.addEventListener('click', () => this.edit());
    holder.classList.add('diagram'); holder.append(this.dom);
    live.add(this);
    colours ??= new MutationObserver(() => live.forEach(d => d.draw()));
    colours.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  }
  /** What the code says now. While it is being written, it is drawn once the writing pauses. */
  show(text: string, writing = false) {
    if (text === this.text && this.shown) return;
    this.text = text;
    clearTimeout(this.timer);
    if (!this.watcher) this.watch();
    if (writing) this.timer = window.setTimeout(() => void this.draw(), 350); else void this.draw();
  }
  private watch() {
    const scroller = this.view.dom.closest('.text-scroll');
    if (!scroller) { this.close = true; return; }   // not on a page that scrolls: it is on the screen
    let w = watchers.get(scroller);
    if (!w) {
      w = new IntersectionObserver(all => { for (const e of all) { const d = near.get(e.target); if (d) { d.close = e.isIntersecting; if (d.close) void d.draw(); } } }, { root: scroller, rootMargin: '800px 0px' });
      watchers.set(scroller, w);
    }
    near.set(this.holder, this); w.observe(this.holder); this.watcher = w;
  }
  async draw() {
    const text = this.text.trim(), key = `${dark() ? 'd' : 'l'}${text}`;
    if (key === this.shown) return;
    const known = text ? drawn.get(key) : { svg: '' };
    if (known) { this.shown = key; this.put(known); return; }
    if (!this.close) return;
    this.holder.classList.add('drawing');
    let d: Drawn | null = null, wrong: unknown;
    try { d = await (await load()).drawDiagram(text, key[0] === 'd'); keep(key, d); pause = SOON; } catch (error) { wrong = error; }
    this.holder.classList.remove('drawing');
    if (this.text.trim() !== text || `${dark() ? 'd' : 'l'}${text}` !== key || !live.has(this)) return;   // changed meanwhile: drawn again then
    if (d) { this.shown = key; this.put(d); } else void this.wait(wrong);
  }
  /** A part of Inkove that draws it did not load. Nothing is wrong with its code: it is drawn as soon as that part loads. */
  private async wait(wrong: unknown) {
    waiting.add(this);
    if (!next) { next = window.setTimeout(again, pause); pause = Math.min(pause * 2, 60_000); }
    if (this.shown.slice(1) === this.text.trim()) return;   // still there, in the other colours
    // With a connection, its file is gone: Inkove was updated, and this window still runs the version before.
    const updated = await fetch('./sw.js', { cache: 'no-store', signal: AbortSignal.timeout(3000) }).then(r => r.ok, () => false);
    const says = updated ? 'Inkove was updated. Reload it to draw this diagram.' : 'There is no connection. The diagram is drawn as soon as there is one.';
    if (!waiting.has(this) || this.dom.firstChild?.firstChild?.textContent === says) return;
    console.error(wrong);
    const p = document.createElement('p'); p.className = 'diagram-wait'; p.textContent = says;
    if (updated) {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'link'; b.textContent = 'Reload';
      b.addEventListener('click', e => { e.stopPropagation(); void saved().then(() => location.reload()); });
      p.append(b);
    }
    this.shown = ''; this.holder.classList.remove('empty'); this.holder.classList.add('broken'); this.dom.replaceChildren(p);
  }
  private put(d: Drawn) {
    const svg = 'svg' in d ? d.svg : '';
    this.holder.classList.toggle('empty', !this.text.trim());
    this.holder.classList.toggle('broken', 'error' in d);
    if ('error' in d) { const p = document.createElement('p'); p.className = 'diagram-error'; p.textContent = d.error; this.dom.replaceChildren(p); }
    else this.dom.innerHTML = svg;
  }
  /** Puts the cursor at the end of its code, which shows it. */
  private edit() {
    const pos = this.at(), node = pos === undefined ? null : this.view.state.doc.nodeAt(pos);
    if (pos === undefined || !node || !this.view.editable) return;
    this.view.dispatch(this.view.state.tr.setSelection(TextSelection.create(this.view.state.doc, pos + node.nodeSize - 1)));
    this.view.focus();
  }
  destroy() {
    clearTimeout(this.timer); live.delete(this); waiting.delete(this); this.watcher?.unobserve(this.holder);
    this.holder.classList.remove('diagram', 'empty', 'broken', 'drawing'); this.dom.remove();
    if (!live.size) { colours?.disconnect(); colours = null; }
  }
}

/** The diagram with the cursor in its code shows that code. */
export const diagramEditing = new Plugin({
  props: {
    decorations(state) {
      const { $from } = state.selection, node = $from.parent;
      if (node.type.name !== 'code_block' || !isDiagram(node.attrs.lang)) return null;
      const pos = $from.before();
      return DecorationSet.create(state.doc, [Decoration.node(pos, pos + node.nodeSize, { class: 'editing' })]);
    },
  },
});
