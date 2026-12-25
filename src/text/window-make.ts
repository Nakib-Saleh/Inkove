// Adding windows to a typed page, and changing them. Loaded when it is used first.
import type { Transaction } from 'prosemirror-state';
import { queued } from '../data/db';
import { getItem } from '../data/library';
import { Notebook } from '../data/notebook';
import { makePage, type Made } from '../data/own-notebook';
import { A4, newId, type StrokeRec } from '../data/types';
import { windowId, windowOf, type Win } from '../data/window-id';
import { BookStep, DONE } from './bookstep';
import type { PageEditor } from './editor';
import type { InkLayer } from './ink-layer';
import { boxOf } from './ink-piece';
import { schema } from './schema';
import { windowAt, windowsIn } from './window-node';

const n = schema.nodes;
/** Undo takes the page away with the window, and redo puts both back. */
const madeStep = (made: Made, added: StrokeRec[]) => new BookStep({ book: made.page.notebook, page: made.page.id, key: newId(), removed: [], added, made });
const oops = 'The page for it could not be made. Is there room left on this device?';

/** Shows a page of a notebook, where the cursor is. */
export function showPage(layer: InkLayer, win: Win, more: (tr: Transaction) => void = () => {}, at?: { x: number; y: number }) { layer.putBlock(n.page.create({ id: windowId(win) }), more, at); }
/** A new page in the notebook of this typed page, ready to write on. */
export async function newWindow(layer: InkLayer, owner: string) {
  const made = await makePage(owner);
  if (!made) return oops;
  showPage(layer, { book: made.page.notebook, page: made.page.id }, tr => tr.step(madeStep(made, [])).setMeta(DONE, true));
  layer.penIn();
  return null;
}
/** Where a window is in the text now. */
export function placeOf(editor: PageEditor, dom: HTMLElement) {
  const view = windowAt(dom);
  return view && windowsIn(editor.view.state.doc).find(w => windowAt(editor.view.nodeDOM(w.pos)) === view)?.pos;
}
export function setWindow(editor: PageEditor, dom: HTMLElement, change: Partial<Win>) {
  const { state } = editor.view, pos = placeOf(editor, dom), win = pos == null ? null : windowOf(state.doc.nodeAt(pos)?.attrs.id);
  if (pos == null || !win) return;
  const id = windowId({ ...win, ...change });
  if (id !== state.doc.nodeAt(pos)!.attrs.id) editor.view.dispatch(state.tr.setNodeAttribute(pos, 'id', id));
}
/** Takes a window away. The page stays in its notebook. */
export function removeWindow(editor: PageEditor, dom: HTMLElement) {
  const { state } = editor.view, pos = placeOf(editor, dom);
  if (pos == null) return;
  const only = state.doc.childCount === 1;
  editor.view.dispatch(only ? state.tr.replaceWith(pos, pos + 1, n.paragraph.create()) : state.tr.delete(pos, pos + 1));
}
/** Copies the page of a window in its notebook, and shows the copy below it. */
export async function copyWindow(editor: PageEditor, dom: HTMLElement) {
  const pos0 = placeOf(editor, dom), win = pos0 == null ? null : windowOf(editor.view.state.doc.nodeAt(pos0)?.attrs.id), now = win && Notebook.holding(win.page);
  if (!win || !now) return;
  const doc = await Notebook.open(now.id);
  try {
    const copy = await doc.copyOf(win.page), pos = placeOf(editor, dom);
    if (!copy || pos == null) return;
    const strokes = copy.inks.map(i => i.rec);
    doc.add(copy.page, strokes);
    editor.view.dispatch(editor.view.state.tr.insert(pos + 1, n.page.create({ id: windowId({ ...win, book: doc.id, page: copy.page.id }) })).step(madeStep({ page: copy.page }, strokes)).setMeta(DONE, true));
  } finally { doc.close(); }
}

const EDGE = 2, GAP = 4;   // GAP: the room above and below a window, as in window.css
/** Turns a sketch into a page of the notebook of this typed page, with a window onto exactly the part where it was. */
export async function toNotebook(editor: PageEditor, owner: string, sketch: string): Promise<string | null> {
  const { view } = editor, find = () => { let at = -1; view.state.doc.descendants((c, pos) => { if (c.type === n.ink && c.attrs.id === sketch) at = pos; return !c.isTextblock; }); return at; };
  const was = find(), node = was < 0 ? null : view.state.doc.nodeAt(was)!, old = (node?.attrs.strokes ?? []) as StrokeRec[], dom = was < 0 ? null : view.nodeDOM(was) as HTMLElement | null;
  if (!node || !dom) return null;
  const col = (dom.parentElement ?? view.dom).clientWidth || dom.clientWidth, b = boxOf(old) ?? { x0: 0, y0: 0, x1: 240, y1: 120 }, small = !!node.attrs.small, zoom = (b.x1 - b.x0) / Math.max(1, dom.clientWidth - 16), edge = 8 * zoom;
  // Where the text is narrower than where the sketch was written, it is shown smaller (ink-layer.ts): what is seen is wider in its own units.
  const fit = small ? 1 : Math.min(1, view.dom.clientWidth / ((node.attrs.w as number) || b.x1)) || 1;
  // In the text a sketch has no paper of its own: what is seen is as wide as the text, or for a small picture as wide as what is on it.
  // Such a picture hangs out 8 px to the left, and a window doesn't: it has less room there instead, so that the ink stays where it is.
  const seen = small ? { x0: b.x0 - EDGE * zoom, y0: b.y0 - edge, x1: b.x1 + edge, y1: b.y1 + edge }
    : { x0: Math.min(0, b.x0 - EDGE), y0: Math.min(GAP, b.y0 - EDGE), x1: Math.max((dom.clientWidth || col) / fit, b.x1 + EDGE), y1: Math.max((node.attrs.h as number) - GAP, b.y1 + EDGE) };
  const w = Math.max(A4.w, Math.ceil(seen.x1 - seen.x0)), dx = Math.max(0, Math.round((w - (seen.x1 - seen.x0)) / 2)) - seen.x0, dy = 40 - seen.y0, base = Date.now();
  const strokes = old.map((s, i): StrokeRec => ({ ...s, id: newId(), page: '', order: base + i, pts: moved(s.pts, dx, dy) }));
  const area = { x0: seen.x0 + dx, y0: seen.y0 + dy, x1: seen.x1 + dx, y1: seen.y1 + dy }, wide = small ? (dom.getBoundingClientRect().width - 8 + EDGE) / col * 100 : undefined;
  const made = await makePage(owner, strokes, { w, h: Math.max(A4.h, Math.ceil(area.y1) + 40), paper: { pattern: 'blank', color: document.documentElement.dataset.theme === 'dark' ? 'dark' : 'white' } });
  if (!made) return oops;
  // Its page is on the screen at once when its ink is there already.
  const doc = await Notebook.open(made.page.notebook);
  await doc.load(made.page.id);
  const { readyWindows } = await import('./window-node'), loose = await readyWindows({ type: 'page', attrs: { id: windowId({ book: made.page.notebook, page: made.page.id }) } });
  const pos = find(), added = strokes.map(s => ({ ...s, page: made.page.id }));
  if (pos >= 0 && view.state.doc.nodeAt(pos)!.attrs.strokes === old) view.dispatch(view.state.tr.replaceWith(pos, pos + 1, n.page.create({ id: windowId({ book: made.page.notebook, page: made.page.id, area, wide: wide && Math.max(10, wide) }) })).step(madeStep(made, added)).setMeta(DONE, true));
  else { const { takePage } = await import('../data/own-notebook'); await takePage(made, added); }   // it was written on meanwhile, or taken away
  loose(); doc.close();
  await queued();
  return null;
}
function moved(pts: Float32Array, dx: number, dy: number) { const out = Float32Array.from(pts); for (let i = 0; i < out.length; i += 3) { out[i] += dx; out[i + 1] += dy; } return out; }
/** The name of the notebook that a window shows, for messages. */
export const bookName = (win: Win) => getItem(Notebook.holding(win.page)?.id ?? win.book)?.title || 'Untitled';
