// One open notebook: its pages, the ink on the pages near the screen, and undo.
import { Ink } from '../ink/ink';
import type { Box } from '../ink/stroke';
import { join } from '../ink/stroke';
import { pagesOf, save, strokesOf } from './db';
import { getItem, rememberPaper, update } from './library';
import { A4, newId, type PageRec, type Paper, type StrokeRec } from './types';
import type { Applied } from '../sync/store';

/** Where a slide has room for notes. */
export type Space = 'none' | 'right' | 'below';
export function spaceOf({ w, h, slide }: PageRec): Space {
  return !slide || (w <= slide.w && h <= slide.h) ? 'none' : w > slide.w ? 'right' : 'below';
}
// Slides are light, so the paper around them is too. Otherwise dark ink would be shown lightened on both.
const besideSlide = (paper: Paper): Paper => paper.color === 'dark' ? { ...paper, color: 'white' } : paper;

/** What changed on a page. `added` is set when ink was only put on top of what was there. */
export interface InkChange { page: string; box: Box; added?: Ink[] }
/** A place on a page, so the screen can go there. */
export interface Place { page: string; box?: Box }
interface Step { undo(): void; redo(): void; at?: Place }

export class Notebook {
  pages: PageRec[] = [];
  private inks = new Map<string, Ink[]>();
  private loading = new Map<string, Promise<Ink[]>>();
  private past: Step[] = [];
  private future: Step[] = [];
  private order = 0;
  private touchedAt = 0;
  readonly onInk = new Set<(c: InkChange) => void>();
  /** Called when pages or the undo list change. */
  readonly onChange = new Set<() => void>();
  version = 0;

  private constructor(readonly id: string) {}
  static async open(id: string) {
    const n = new Notebook(id);
    n.pages = await pagesOf(id);
    if (!n.pages.length) {   // should not happen, but a notebook must never be unusable
      const page: PageRec = { id: newId(), notebook: id, order: 1, ...A4, paper: n.paper };
      n.pages = [page];
      void save(['pages'], tx => { void tx.objectStore('pages').put(page); });
    }
    return n;
  }

  get paper(): Paper { return getItem(this.id)?.paper ?? { pattern: 'lined', color: 'white' }; }
  get canUndo() { return this.past.length > 0; }
  get canRedo() { return this.future.length > 0; }
  page(id: string) { return this.pages.find(p => p.id === id); }
  /** Ink on a page, if it has been loaded. */
  ink(page: string) { return this.inks.get(page); }

  load(page: string): Promise<Ink[]> {
    const ready = this.inks.get(page);
    if (ready) return Promise.resolve(ready);
    let wait = this.loading.get(page);
    if (!wait) this.loading.set(page, wait = strokesOf(page).then(recs => {
      const list = recs.map(r => new Ink(r));
      this.order = Math.max(this.order, ...recs.map(r => r.order));
      this.inks.set(page, list);
      this.loading.delete(page);
      return list;
    }, error => { this.loading.delete(page); throw error; }));
    return wait;
  }
  /** Forgets ink that is far from the screen, to save memory. It is all stored on the device. */
  keepOnly(pages: Set<string>) {
    for (const id of this.inks.keys()) if (!pages.has(id)) this.inks.delete(id);
  }
  nextOrder() { return this.order = Math.max(this.order + 1, Date.now()); }

  /** Changes what is on the page without saving, for erasing while the pen is still moving. */
  swap(removed: Ink[], added: Ink[]) {
    const gone = new Set(removed);
    for (const page of new Set([...removed, ...added].map(i => i.rec.page))) {
      const mine = added.filter(i => i.rec.page === page), lost = removed.filter(i => i.rec.page === page);
      const list = this.inks.get(page);
      if (!list) {   // still being read from storage: apply the change once it is there
        void this.loading.get(page)?.then(() => this.swap(lost, mine));
        continue;
      }
      const top = list.length ? list[list.length - 1].rec.order : -Infinity;
      const onTop = !lost.length && mine.every(i => i.rec.order >= top);
      let next = lost.length ? list.filter(i => !gone.has(i)) : list;
      if (mine.length) {
        next = next.concat(mine);
        if (!onTop) next.sort((a, b) => a.rec.order - b.rec.order);
      }
      this.inks.set(page, next);
      const box = [...lost, ...mine].map(i => i.box).reduce(join);
      this.onInk.forEach(f => f({ page, box, ...(onTop && { added: mine }) }));
    }
  }
  private store(removed: Ink[], added: Ink[]) {
    void save(['strokes'], tx => {
      for (const i of removed) void tx.objectStore('strokes').delete(i.rec.id);
      for (const i of added) void tx.objectStore('strokes').put(i.rec);
    });
    this.touch();
  }
  /** Saves a change that is already on the page, and makes it undoable. */
  commit(removed: Ink[], added: Ink[]) {
    if (!removed.length && !added.length) return;
    this.store(removed, added);
    const all = [...added, ...removed], page = all[0].rec.page;
    this.remember({
      at: { page, box: all.filter(i => i.rec.page === page).map(i => i.box).reduce(join) },
      undo: () => { this.swap(added, removed); this.store(added, removed); },
      redo: () => { this.swap(removed, added); this.store(removed, added); },
    });
  }
  change(removed: Ink[], added: Ink[]) { this.swap(removed, added); this.commit(removed, added); }

  private remember(step: Step) {
    this.past.push(step);
    if (this.past.length > 300) this.past.shift();
    this.future = [];
    this.changed();
  }
  /** Both return where the change happened. */
  undo() { const s = this.past.pop(); if (s) { s.undo(); this.future.push(s); this.changed(); } return s?.at; }
  redo() { const s = this.future.pop(); if (s) { s.redo(); this.past.push(s); this.changed(); } return s?.at; }
  private changed() { this.version++; this.onChange.forEach(f => f()); }
  // Marks the notebook as edited, at most every ten seconds while writing.
  private touch() {
    if (Date.now() - this.touchedAt < 10_000) return;
    this.touchedAt = Date.now();
    update(this.id, { updated: this.touchedAt });
  }

  /** Shows changes made on another device. They are not added to undo. */
  remote(a: Applied) {
    const puts = a.pages.filter(p => p.notebook === this.id), gone = new Set(a.pagesGone.filter(p => p.notebook === this.id).map(p => p.id));
    if (puts.length || gone.size) {
      const all = new Map(this.pages.map(p => [p.id, p]));
      for (const p of puts) all.set(p.id, p);
      for (const id of gone) { all.delete(id); this.inks.delete(id); }
      if (all.size) { this.pages = [...all.values()].sort((x, y) => x.order - y.order); this.changed(); }
    }
    const mine = new Set(this.pages.map(p => p.id)), byPage = new Map<string, { put: StrokeRec[]; gone: Set<string> }>();
    const of = (page: string) => { let e = byPage.get(page); if (!e) byPage.set(page, e = { put: [], gone: new Set() }); return e; };
    for (const s of a.strokes) if (mine.has(s.page)) of(s.page).put.push(s);
    for (const s of a.strokesGone) if (mine.has(s.page)) of(s.page).gone.add(s.id);
    for (const [page, change] of byPage) this.remoteInk(page, change.put, change.gone);
  }
  private remoteInk(page: string, put: StrokeRec[], gone: Set<string>) {
    const list = this.inks.get(page);
    if (!list) { void this.loading.get(page)?.then(() => this.remoteInk(page, put, gone), () => {}); return; }
    const ids = new Set(put.map(s => s.id)), removed = list.filter(i => gone.has(i.rec.id) || ids.has(i.rec.id));
    if (!removed.length && !put.length) return;
    this.order = Math.max(this.order, ...put.map(s => s.order));
    this.swap(removed, put.map(s => new Ink(s)));
  }

  /* ---------- pages ---------- */
  private setPages(next: PageRec[], removed: PageRec[] = [], strokes: { put?: Ink[]; drop?: Ink[] } = {}) {
    const before = new Map(this.pages.map(p => [p.id, p])), changed = next.filter(p => before.get(p.id) !== p);
    this.pages = [...next].sort((a, b) => a.order - b.order);
    void save(['pages', 'strokes'], tx => {
      for (const p of changed) void tx.objectStore('pages').put(p);
      for (const p of removed) void tx.objectStore('pages').delete(p.id);
      for (const i of strokes.put ?? []) void tx.objectStore('strokes').put(i.rec);
      for (const i of strokes.drop ?? []) void tx.objectStore('strokes').delete(i.rec.id);
    });
    this.touch();
    this.changed();
  }
  // An order value that puts a page after position `index` (-1 for the very start).
  private orderAfter(index: number, pages = this.pages) {
    const a = pages[index]?.order, b = pages[index + 1]?.order;
    return a === undefined ? (b ?? 1) - 1 : b === undefined ? a + 1 : (a + b) / 2;
  }
  addPage(after = this.pages.length - 1): PageRec {
    const base = this.pages[after] ?? this.pages[this.pages.length - 1];
    const page: PageRec = { id: newId(), notebook: this.id, order: this.orderAfter(after), w: base?.w ?? A4.w, h: base?.h ?? A4.h, paper: base && !base.slide ? base.paper : this.paper };
    this.insert(page, []);
    return page;
  }
  async duplicatePage(id: string) {
    const inks = await this.load(id), at = this.pages.findIndex(p => p.id === id);
    if (at < 0) return;
    const page = { ...this.pages[at], id: newId(), order: this.orderAfter(at) };
    this.insert(page, inks.map(i => new Ink({ ...i.rec, id: newId(), page: page.id })));
    return page;
  }
  private insert(page: PageRec, inks: Ink[]) {
    const add = () => { this.inks.set(page.id, inks); this.setPages([...this.pages, page], [], { put: inks }); };
    // Anything written on the page later has already been undone by the time this runs.
    const take = () => this.setPages(this.pages.filter(p => p.id !== page.id), [page], { drop: inks });
    add();
    this.remember({ undo: take, redo: add, at: { page: page.id } });
  }
  /** Deletes a page. The last page is replaced by an empty one, so there is always one to write on. */
  async deletePage(id: string) {
    const page = this.page(id);
    if (!page) return;
    const inks = await this.load(id);
    const spare: PageRec | null = this.pages.length === 1 ? { ...page, id: newId(), slide: undefined } : null;
    const remove = () => {
      if (spare) this.inks.set(spare.id, []);
      const rest = this.pages.filter(p => p.id !== id);
      this.setPages(spare ? [...rest, spare] : rest, [page], { drop: inks });
    };
    remove();
    this.remember({
      undo: () => {
        this.inks.set(id, inks);
        this.setPages([...this.pages.filter(p => p.id !== spare?.id), page], spare ? [spare] : [], { put: inks });
      },
      redo: remove,
    });
  }
  /** Moves a page so that it ends up at position `to`. */
  movePage(id: string, to: number) {
    const page = this.page(id);
    if (!page) return;
    const rest = this.pages.filter(p => p.id !== id), order = this.orderAfter(to - 1, rest);
    if (this.pages.indexOf(page) === to) return;
    const place = (o: number) => this.setPages(this.pages.map(p => p.id === id ? { ...p, order: o } : p));
    place(order);
    this.remember({ undo: () => place(page.order), redo: () => place(order) });
  }
  setPaper(ids: string[], paper: Paper) {
    const old = new Map(this.pages.filter(p => ids.includes(p.id)).map(p => [p.id, p.paper]));
    const apply = (of: (p: PageRec) => Paper) => this.setPages(this.pages.map(p => old.has(p.id) ? { ...p, paper: of(p) } : p));
    const next = (p: PageRec) => p.slide ? besideSlide(paper) : paper;
    apply(next);
    rememberPaper(paper);
    update(this.id, { paper });
    this.remember({ undo: () => apply(p => old.get(p.id)!), redo: () => apply(next) });
  }
  /** Adds paper beside or below slides, half a slide wide. The slide and its ink stay where they are. */
  setSpace(ids: string[], space: Space) {
    const old = new Map(this.pages.filter(p => p.slide && ids.includes(p.id)).map(p => [p.id, { w: p.w, h: p.h }]));
    const apply = (of: (p: PageRec) => { w: number; h: number }) => this.setPages(this.pages.map(p => old.has(p.id) ? { ...p, ...of(p) } : p));
    const next = ({ slide }: PageRec) => ({ w: slide!.w * (space === 'right' ? 1.5 : 1), h: slide!.h + (space === 'below' ? slide!.w * 0.5 : 0) });
    apply(next);
    this.remember({ undo: () => apply(p => old.get(p.id)!), redo: () => apply(next), at: { page: ids[0] } });
  }
  /** Whether any of these pages has ink that is outside the paper, and so is hidden. */
  async hidesInk(ids: string[]) {
    for (const p of this.pages) if (ids.includes(p.id)) {
      const inks = this.inks.get(p.id) ?? (await strokesOf(p.id)).map(r => new Ink(r));
      if (inks.some(i => i.box.x0 > p.w || i.box.y0 > p.h)) return true;
    }
    return false;
  }
}
