// The block of a window in the text. What it shows is made by window.ts, which is loaded with the first window.
import type { Node } from 'prosemirror-model';
import type { NodeView } from 'prosemirror-view';
import { getItem } from '../data/library';
import { Notebook } from '../data/notebook';
import type { DocJson } from '../data/types';
import { windowOf, type Win } from '../data/window-id';
import type { Hub, HubOutside, WindowView } from './window';

let code: typeof import('./window') | null = null;
const load = async () => code ??= await import('./window');

/** The windows on a page, the first on top. */
export function windowsIn(doc: Node) {
  const out: (Win & { id: string; pos: number })[] = [];
  doc.descendants((n, pos) => { const w = n.type.name === 'page' && windowOf(n.attrs.id); if (w) out.push({ ...w, id: n.attrs.id as string, pos }); return !n.isTextblock; });
  return out;
}
/** Before a page with windows is shown: loads what draws them, and the list of pages of their notebooks. So each has its right size at once, and nothing jumps. Gives what lets go of them again. */
export async function readyWindows(doc: DocJson | undefined): Promise<() => void> {
  const books = new Set<string>(), prepare = async () => { const code = await load(); if ([...books].some(b => getItem(b)?.board)) await code.forBoards(); }, walk = (n: DocJson) => { const w = n.type === 'page' && windowOf(n.attrs?.id); if (w && getItem(w.book)) books.add(w.book); n.content?.forEach(walk); };
  if (doc) walk(doc);
  if (!books.size) return () => {};
  const [open] = await Promise.all([Promise.all([...books].map(b => Notebook.open(b).catch(() => null))), prepare().catch(() => null)]);
  return () => open.forEach(d => d?.close());
}

const nodes = new WeakMap<globalThis.Node, WindowNode>();
export const windowAt = (dom: globalThis.Node | null) => dom ? nodes.get(dom)?.view ?? null : null;

/** All windows of one open page. */
export class Windows {
  private hub: Hub | null = null;
  private closed = false;
  constructor(private outside: HubOutside) {}
  /** What draws them, right away when it is loaded. */
  with(f: (hub: Hub, code: typeof import('./window')) => void, failed: (e: unknown) => void) {
    const go = (c: typeof import('./window')) => { if (!this.closed) f(this.hub ??= new c.Hub(this.outside), c); };
    if (code) go(code); else load().then(go).catch(failed);
  }
  wake() { this.hub?.soon(); }
  destroy() { this.closed = true; this.hub?.destroy(); }
}

export class WindowNode implements NodeView {
  dom = document.createElement('div');
  view: WindowView | null = null;
  private gone = false;
  constructor(private node: Node, all: Windows) {
    this.dom.className = 'window'; this.dom.contentEditable = 'false';
    nodes.set(this.dom, this);
    all.with((hub, c) => { if (!this.gone) this.view = new c.WindowView(this.dom, this.node.attrs.id as string, hub); },
      e => { console.error(e); this.dom.textContent = 'This handwriting could not be shown here. Reload Inkove to see it.'; });
    // Tapping it is not tapping the text: no cursor goes there, and no keyboard comes.
    this.dom.addEventListener('mousedown', e => e.preventDefault());
  }
  update(n: Node) {
    if (n.type !== this.node.type || !windowOf(n.attrs.id)) return false;
    if (n.attrs.id !== this.node.attrs.id && this.view && !this.view.change(n.attrs.id as string)) return false;
    if (!this.view && windowOf(n.attrs.id)!.page !== windowOf(this.node.attrs.id)!.page) return false;
    this.node = n;
    return true;
  }
  destroy() { this.gone = true; this.view?.destroy(); }
  stopEvent() { return true; }
  ignoreMutation() { return true; }
}
