// How typed text on a notebook page looks: the same as on typed pages, in the colours of the paper
// and on its lines. Used on the page itself, and out of sight to draw it on canvases and in a PDF.
import 'katex/dist/katex.min.css';
import 'prosemirror-view/style/prosemirror.css';
import './text.css';
import './typing.css';
import type { Node } from 'prosemirror-model';
import { EditorState } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import { sheetOf, type BoxRec, type PageRec, type Paper } from '../data/types';
import { gapOf } from '../ink/draw';
import { linkPlugin } from './links';
import { schema } from './schema';
import { nodeViews } from './views';

/** How far apart the lines of the text are, when the paper has lines to write on. */
const linesOf = (paper: Paper) => paper.pattern === 'lined' || paper.pattern === 'cornell' ? gapOf(paper) : 0;
/** Gives an element the look that text has on this page. */
export function look(el: HTMLElement, page: PageRec) {
  const gap = linesOf(page.paper);
  el.className = `typing${page.paper.color === 'dark' ? ' on-dark' : ''}${gap ? ' on-lines' : ''}`;
  el.style.setProperty('--gap', `${gap}px`); el.style.width = `${page.w}px`; el.style.height = `${page.h}px`;
}
/** The nearest place where the text stands on the lines of the paper. */
export function onLine(page: PageRec, y: number) {
  const gap = linesOf(page.paper);
  if (!gap) return Math.max(0, y);
  const top = page.paper.pattern === 'cornell' ? Math.floor(Math.max(0, y) / sheetOf(page)) * sheetOf(page) : 0, off = gap / 2 - 10;
  return top + Math.max(0, Math.round((y - top - off) / gap)) * gap + off;
}

/** The text of a box, or null when a newer version of the app wrote something in it that this one doesn't know. */
export function readBox(doc: BoxRec['doc']): Node | null {
  try { const node = schema.nodeFromJSON(doc); node.check(); return node; } catch { return null; }
}
/** The text as plain elements, without an editor behind them. */
export function renderBox({ doc, text }: Pick<BoxRec, 'doc' | 'text'>): HTMLElement {
  const node = readBox(doc);
  if (!node) {
    const el = document.createElement('div');
    el.className = 'typed unread';
    el.append(...text.split('\n').map(line => Object.assign(document.createElement('p'), { textContent: line })));
    return el;
  }
  const none = () => {}, view = new EditorView(null, { state: EditorState.create({ doc: node, plugins: [linkPlugin(() => false)] }), editable: () => false, attributes: { class: 'typed' }, nodeViews: nodeViews({ page: '', editMath: none, openPage: none, goToNote: none }) });
  const { dom } = view;
  view.destroy();
  dom.removeAttribute('contenteditable');
  return dom;
}
/** An element where the text of a box goes. */
export function boxEl(x: number, y: number, w: number) {
  const el = document.createElement('div');
  el.className = 'text-box';
  placeBox(el, x, y, w);
  return el;
}
export function placeBox(el: HTMLElement, x: number, y: number, w: number) { el.style.left = `${x}px`; el.style.top = `${y}px`; el.style.width = `${w}px`; }
