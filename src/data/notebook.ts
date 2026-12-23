// One open notebook: its pages, the ink on the pages near the screen, and undo.
import { Ink } from '../ink/ink';
import type { Box } from '../ink/stroke';
import { join } from '../ink/stroke';
import { isTyped, typedInk, boxOf } from '../ink/typed';
import { boxesOn, pagesOf, save, strokesOf } from './db';
import { getItem, rememberPaper, rememberSize, update } from './library';
import { A4, newId, sheetOf, type PageRec, type Paper, type StrokeRec } from './types';
import type { Applied } from '../sync/store';

/** Where a slide has room for notes. */
export type Space = 'none' | 'right' | 'below';
export function spaceOf({ w, h, slide }: PageRec): Space {
  return !slide || (w <= slide.w && h <= slide.h) ? 'none' : w > slide.w ? 'right' : 'below';
}
// Slides are light, so the paper around them is too. Otherwise dark ink would be shown lightened on both.
// Papers that are made for a whole page don't fit in the room beside a slide.
export const besideSlide = ({ file, ...paper }: Paper): Paper => ({
  ...paper, color: paper.color === 'dark' ? 'white' : paper.color, pattern: file ? 'blank' : paper.pattern === 'cornell' || paper.pattern === 'music' ? 'lined' : paper.pattern,
});
/** The size of a page, or of one sheet of a long page. */
export interface Size { w: number; h: number }
// A page that grows gets another sheet when the writing comes this close to its end, in sheets, up to a length that is still quick to work with.
const NEAR_END = 0.3, MOST_SHEETS = 30;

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
  /** Typed text on all pages, by id. There is little of it, so it stays in memory once it has been read. */
  private boxes = new Map<string, Ink>();
  /** Resolves once the typed text has been read. */
  typedReady: Promise<void>;
  /** Called with the pages where typed text changed. */
  readonly onTyped = new Set<(pages: Set<string>) => void>();
  /** Puts the change from `base` to `mine` on top of what another device made of it. Set while typed text is shown. */
  mergeTyped: ((base: Ink, mine: Ink, theirs: Ink) => Ink) | null = null;
  /** Typed text that was taken away by undo after another device had changed it. */
  private lost = new Map<string, Ink>();

  private constructor(readonly id: string, pages: PageRec[]) { this.pages = pages; this.typedReady = this.readTyped(); }
  static async open(id: string) {
    const n = new Notebook(id, await pagesOf(id));
    if (!n.pages.length) {   // should not happen, but a notebook must never be unusable
      const page: PageRec = { id: newId(), notebook: id, order: 1, ...(getItem(id)?.size ?? A4), paper: n.paper };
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
  /* ---------- typed text ---------- */
  private async readTyped() {
    const found = (await boxesOn(this.pages.map(p => p.id)).catch((error: unknown) => { console.error(error); return []; })).filter(b => !this.boxes.has(b.id));
    if (!found.length) return;
    for (const b of found) { this.boxes.set(b.id, typedInk(b)); this.order = Math.max(this.order, b.order); }
    this.tellTyped(found.map(b => b.page));
  }
  private tellTyped(pages: Iterable<string>) { const all = new Set(pages); if (all.size) this.onTyped.forEach(f => f(all)); }
  get hasTyped() { return this.boxes.size > 0; }
  box(id: string) { return this.boxes.get(id); }
  /** The typed text on a page, in the order it was made. */
  typed(page: string) { const out: Ink[] = []; for (const i of this.boxes.values()) if (i.rec.page === page) out.push(i); return out.sort((a, b) => a.rec.order - b.rec.order); }
  /** Everything on a page that can be chosen. */
  things(page: string) { const inks = this.inks.get(page) ?? [], typed = this.boxes.size ? this.typed(page) : []; return typed.length ? inks.concat(typed) : inks; }
  /** Saves what is being typed, which is not a step to undo yet. `now` is null while nothing is in the box. */
  type(id: string, now: Ink | null) {
    const page = (now ?? this.boxes.get(id))?.rec.page;
    if (!page) return;
    if (now) this.boxes.set(id, now); else this.boxes.delete(id);
    if (now) this.roomFor(page, [now])?.(true);
    this.storeTyped([id]);
    this.touch(); this.tellTyped([page]);
  }
  private storeTyped(ids: string[]) {
    void save(['boxes'], tx => { for (const id of ids) { const now = this.boxes.get(id); if (now) void tx.objectStore('boxes').put(boxOf(now)); else void tx.objectStore('boxes').delete(id); } });
  }
  private swapTyped(removed: Ink[], added: Ink[]) {
    const next = new Map(added.map(i => [i.rec.id, i])), pages = new Set<string>([...removed, ...added].map(i => i.rec.page));
    for (const old of removed) {
      const { id } = old.rec, now = this.boxes.get(id), to = next.get(id);
      if (now) pages.add(now.rec.page);
      if (to && now && now !== old && this.mergeTyped) next.set(id, this.mergeTyped(old, to, now));
      if (!to) { if (now && now !== old) this.lost.set(id, now); this.boxes.delete(id); }
    }
    for (const [id, i] of next) { this.boxes.set(id, (!this.boxes.has(id) && this.lost.get(id)) || i); this.lost.delete(id); }
    this.tellTyped(pages);
  }

  nextOrder() { return this.order = Math.max(this.order + 1, Date.now()); }

  /** Changes what is on the page without saving, for erasing while the pen is still moving. */
  swap(removed: Ink[], added: Ink[]) {
    if (this.anyTyped(removed, added)) { this.swapTyped(removed.filter(typed), added.filter(typed)); removed = removed.filter(plain); added = added.filter(plain); }
    const gone = new Set(removed.map(i => i.rec.id));   // by id: a page that was read again has the same strokes as new objects
    for (const page of new Set([...removed, ...added].map(i => i.rec.page))) {
      const mine = added.filter(i => i.rec.page === page), lost = removed.filter(i => i.rec.page === page);
      const list = this.inks.get(page);
      if (!list) {   // still being read from storage: apply the change once it is there
        void this.loading.get(page)?.then(() => this.swap(lost, mine));
        continue;
      }
      const top = list.length ? list[list.length - 1].rec.order : -Infinity;
      const onTop = !lost.length && mine.every(i => i.rec.order >= top);
      let next = lost.length ? list.filter(i => !gone.has(i.rec.id)) : list;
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
    if (this.anyTyped(removed, added)) { this.storeTyped([...new Set([...removed, ...added].filter(typed).map(i => i.rec.id))]); removed = removed.filter(plain); added = added.filter(plain); }
    if (removed.length || added.length) void save(['strokes'], tx => {
      for (const i of removed) void tx.objectStore('strokes').delete(i.rec.id);
      for (const i of added) void tx.objectStore('strokes').put(i.rec);
    });
    this.touch();
  }
  private anyTyped(...lists: Ink[][]) { return lists.some(l => l.some(typed)); }
  /** Saves a change that is already on the page, and makes it undoable. */
  commit(removed: Ink[], added: Ink[]) {
    if (!removed.length && !added.length) return;
    this.store(removed, added);
    this.step(removed, added);
  }
  /** Makes a change that is saved already undoable. `tall` is how long the page was before, when it has become longer meanwhile. */
  step(removed: Ink[], added: Ink[], tall?: number) {
    const all = [...added, ...removed], page = all[0].rec.page, longer = added.length ? this.roomFor(page, added, tall) : null;
    longer?.(true);
    this.remember({
      at: { page, box: all.filter(i => i.rec.page === page).map(i => i.box).reduce(join) },
      undo: () => { this.swap(added, removed); this.store(added, removed); longer?.(false); },
      redo: () => { longer?.(true); this.swap(removed, added); this.store(removed, added); },
    });
  }
  /** Makes a page that grows longer when these are near its end, and back again. Null when there is room enough. */
  private roomFor(id: string, inks: Ink[], from = this.page(id)?.h ?? 0) {
    const p = this.page(id);
    if (!p?.grows) return null;
    const to = Math.max(from < p.h ? p.h : 0, sheets(p, Math.max(...inks.map(i => i.rec.page === id ? i.box.y1 : 0)) + sheetOf(p) * NEAR_END));
    if (to <= from + 1) return null;
    const tall = (h: number) => this.setPages(this.pages.map(q => q.id === id ? { ...q, sheet: sheetOf(q), h } : q));
    return (on: boolean) => {
      const now = this.page(id);
      // Something may have been written further down on another device.
      if (now && (on ? now.h < to : now.h === to && !this.things(id).some(i => i.box.y1 > from))) tall(on ? to : from);
    };
  }
  change(removed: Ink[], added: Ink[]) {
    // Typed text that is moved stays the same text, so that another device that is typing in it goes on.
    const from = removed.filter(typed), to = added.filter(typed);
    if (from.length === to.length) to.forEach((i, k) => { i.rec.id = from[k].rec.id; });
    this.swap(removed, added); this.commit(removed, added);
  }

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
    for (const p of a.pages) if (p.notebook !== this.id && this.page(p.id)) gone.add(p.id);   // moved to another notebook
    if (puts.length || gone.size) {
      const had = new Set(this.pages.map(p => p.id));
      const all = new Map(this.pages.map(p => [p.id, p]));
      for (const p of puts) all.set(p.id, p);
      for (const id of gone) { all.delete(id); this.inks.delete(id); for (const b of this.typed(id)) this.boxes.delete(b.rec.id); }
      if (all.size) { this.pages = [...all.values()].sort((x, y) => x.order - y.order); this.changed(); }
      if (puts.some(p => !had.has(p.id))) this.typedReady = this.readTyped();   // a page from another notebook brings its text
    }
    const mine = new Set(this.pages.map(p => p.id)), byPage = new Map<string, { put: StrokeRec[]; gone: Set<string> }>();
    const of = (page: string) => { let e = byPage.get(page); if (!e) byPage.set(page, e = { put: [], gone: new Set() }); return e; };
    for (const s of a.strokes) if (mine.has(s.page)) of(s.page).put.push(s);
    for (const s of a.strokesGone) if (mine.has(s.page)) of(s.page).gone.add(s.id);
    for (const [page, change] of byPage) this.remoteInk(page, change.put, change.gone);
    const boxes = new Set<string>();
    for (const b of a.boxesGone) if (this.boxes.has(b.id)) { boxes.add(this.boxes.get(b.id)!.rec.page); this.boxes.delete(b.id); }
    for (const b of a.boxes) {
      const now = this.boxes.get(b.id);
      if (now) boxes.add(now.rec.page);
      if (mine.has(b.page)) { this.boxes.set(b.id, typedInk(b)); boxes.add(b.page); this.order = Math.max(this.order, b.order); } else this.boxes.delete(b.id);
    }
    this.tellTyped(boxes);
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
    void save(['pages', 'strokes', 'boxes'], tx => {
      for (const p of changed) void tx.objectStore('pages').put(p);
      for (const p of removed) void tx.objectStore('pages').delete(p.id);
      for (const i of strokes.put ?? []) if (typed(i)) void tx.objectStore('boxes').put(boxOf(i)); else void tx.objectStore('strokes').put(i.rec);
      for (const i of strokes.drop ?? []) void tx.objectStore(typed(i) ? 'boxes' : 'strokes').delete(i.rec.id);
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
    const page: PageRec = { id: newId(), notebook: this.id, order: this.orderAfter(after), w: base?.w ?? A4.w, h: base ? sheetOf(base) : A4.h, paper: base && !base.slide ? base.paper : this.paper, ...(base?.grows && { grows: true, sheet: sheetOf(base) }) };
    this.insert(page, []);
    return page;
  }
  /** Everything on a page, also when it is not near the screen. */
  private async all(id: string) { await this.typedReady; return [...await this.load(id), ...this.typed(id)]; }
  private fill(page: string, all: Ink[]) {
    this.inks.set(page, all.filter(plain));
    for (const i of this.typed(page)) this.boxes.delete(i.rec.id);
    for (const i of all) if (typed(i)) this.boxes.set(i.rec.id, i);
  }
  async duplicatePage(id: string) {
    const inks = await this.all(id), at = this.pages.findIndex(p => p.id === id);
    if (at < 0) return;
    const { mark: _, ...same } = this.pages[at], page = { ...same, id: newId(), order: this.orderAfter(at) };
    this.insert(page, inks.map(i => new Ink({ ...i.rec, id: newId(), page: page.id })));
    return page;
  }
  private insert(page: PageRec, inks: Ink[]) {
    const add = () => { this.fill(page.id, inks); this.setPages([...this.pages, page], [], { put: inks }); };
    // Anything written on the page later has already been undone by the time this runs.
    const take = () => { this.fill(page.id, []); this.setPages(this.pages.filter(p => p.id !== page.id), [page], { drop: inks }); };
    add();
    this.remember({ undo: take, redo: add, at: { page: page.id } });
  }
  /** Deletes a page. The last page is replaced by an empty one, so there is always one to write on. */
  async deletePage(id: string) {
    const page = this.page(id);
    if (!page) return;
    const inks = await this.all(id);
    const spare: PageRec | null = this.pages.length === 1 ? { ...page, id: newId(), slide: undefined, mark: undefined, h: sheetOf(page) } : null;
    const remove = () => {
      if (spare) this.inks.set(spare.id, []);
      const rest = this.pages.filter(p => p.id !== id);
      this.fill(id, []);
      this.setPages(spare ? [...rest, spare] : rest, [page], { drop: inks });
    };
    remove();
    this.remember({
      undo: () => {
        this.fill(id, inks);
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
  /** Bookmarks a page, gives its bookmark another name, or takes it away. */
  setMark(id: string, mark: string | undefined) {
    const old = this.page(id)?.mark;
    if (!this.page(id) || old === mark) return;
    const apply = (to: string | undefined) => this.setPages(this.pages.map(p => { if (p.id !== id) return p; const { mark: _, ...rest } = p; return to === undefined ? rest : { ...rest, mark: to }; }));
    apply(mark);
    this.remember({ undo: () => apply(old), redo: () => apply(mark), at: { page: id } });
  }
  /**
   * Moves pages into another notebook, after its last page. They stay the same pages, so their ink, their typed text
   * and links to them stay as they are.
   */
  async giveAway(ids: string[], to: string) {
    const last = (await pagesOf(to)).at(-1)?.order ?? 0, given = this.pages.filter(p => ids.includes(p.id));
    if (!given.length) return false;
    const spare: PageRec | null = given.length === this.pages.length ? { ...given[0], id: newId(), slide: undefined, mark: undefined, h: sheetOf(given[0]) } : null;
    const write = (put: PageRec[], drop: PageRec[]) => save(['pages'], tx => {
      for (const p of put) void tx.objectStore('pages').put(p);
      for (const p of drop) void tx.objectStore('pages').delete(p.id);
    });
    const give = async () => {
      if (!await write([...given.map((p, i) => ({ ...p, notebook: to, order: last + 1 + i })), ...(spare ? [spare] : [])], [])) return false;
      if (spare) this.inks.set(spare.id, []);
      this.pages = spare ? [spare] : this.pages.filter(p => !ids.includes(p.id));
      for (const id of ids) { this.inks.delete(id); for (const b of this.typed(id)) this.boxes.delete(b.rec.id); }   // it can change there before this is undone
      this.touch(); this.changed();
      return true;
    };
    const back = () => {
      this.pages = [...this.pages.filter(p => p.id !== spare?.id), ...given].sort((a, b) => a.order - b.order);
      void write(given, spare ? [spare] : []);
      this.touch(); this.changed();
      this.typedReady = this.readTyped();
    };
    if (!await give()) return false;
    this.remember({ undo: back, redo: () => void give(), at: { page: given[0].id } });
    return true;
  }
  /** Changes the paper or the size of pages. What is written stays where it is: outside the page it is hidden, and shows again when there is room. */
  private reshape(ids: string[], change: (p: PageRec) => Partial<PageRec>) {
    const old = new Map<string, Partial<PageRec>>(), next = new Map<string, Partial<PageRec>>();
    for (const p of this.pages) if (ids.includes(p.id)) { const { paper, w, h, sheet, grows } = p; old.set(p.id, { paper, w, h, sheet, grows }); next.set(p.id, change(p)); }
    const apply = (to: typeof old) => this.setPages(this.pages.map(p => to.has(p.id) ? { ...p, ...to.get(p.id) } : p));
    apply(next);
    this.remember({ undo: () => apply(old), redo: () => apply(next) });
  }
  setPaper(ids: string[], paper: Paper) {
    this.reshape(ids, p => ({ paper: p.slide ? besideSlide(paper) : paper }));
    if (paper.file) return;   // a worksheet belongs to these pages, not to every new notebook
    rememberPaper(paper);
    update(this.id, { paper });
  }
  /** Uses a stored picture as the paper. The pages get its shape. */
  async setOwnPaper(ids: string[], file: string, size: Size) {
    const ends = await this.ends(ids), now = this.pages.find(p => ids.includes(p.id))?.paper.color;
    this.reshape(ids, p => p.slide ? {} : { paper: { pattern: 'blank', color: now === 'cream' ? 'cream' : 'white', file }, ...sized(p, size, ends) });
  }
  async setSize(ids: string[], size: Size) {
    const ends = await this.ends(ids);
    this.reshape(ids, p => p.slide ? {} : sized(p, size, ends));
    const kept = size.w === A4.w && size.h === A4.h ? null : size;
    rememberSize(kept);
    update(this.id, { size: kept ?? undefined });
  }
  /** Lets pages get longer as they are written on. When it is turned off, empty sheets at the end go. */
  async setGrows(ids: string[], on: boolean) {
    const ends = await this.ends(ids, true);
    this.reshape(ids, p => p.slide ? {} : sized({ ...p, grows: on || undefined }, { w: p.w, h: sheetOf(p) }, ends));
  }
  /** How far down each of these pages is written on, for the ones where that decides how long they are. */
  private async ends(ids: string[], all = false) {
    const out = new Map<string, number>();
    await this.typedReady;
    for (const p of this.pages) if (ids.includes(p.id) && (all || p.sheet)) {
      const inks = [...this.inks.get(p.id) ?? (await strokesOf(p.id)).map(r => new Ink(r)), ...this.typed(p.id)];
      out.set(p.id, Math.max(0, ...inks.map(i => i.box.y1)));
    }
    return out;
  }
  /** Adds paper beside or below slides, half a slide wide. The slide and its ink stay where they are. */
  setSpace(ids: string[], space: Space) {
    const old = new Map(this.pages.filter(p => p.slide && ids.includes(p.id)).map(p => [p.id, { w: p.w, h: p.h }]));
    const apply = (of: (p: PageRec) => { w: number; h: number }) => this.setPages(this.pages.map(p => old.has(p.id) ? { ...p, ...of(p) } : p));
    const next = ({ slide }: PageRec) => ({ w: slide!.w * (space === 'right' ? 1.5 : 1), h: slide!.h + (space === 'below' ? slide!.w * 0.5 : 0) });
    apply(next);
    this.remember({ undo: () => apply(p => old.get(p.id)!), redo: () => apply(next), at: { page: ids[0] } });
  }
  /** Whether any of these pages has ink or typed text that is outside the paper, and so is hidden. */
  async hidesInk(ids: string[]) {
    await this.typedReady;
    for (const p of this.pages) if (ids.includes(p.id)) {
      if (this.typed(p.id).some(i => i.box.x0 + 40 > p.w || i.box.y1 > p.h + 8)) return true;
      const inks = this.inks.get(p.id) ?? (await strokesOf(p.id)).map(r => new Ink(r));
      if (inks.some(i => (i.box.x0 + i.box.x1) / 2 > p.w || (i.box.y0 + i.box.y1) / 2 > p.h)) return true;
    }
    return false;
  }
}

const typed = (i: Ink) => isTyped(i.rec), plain = (i: Ink) => !isTyped(i.rec);
/** How tall a page of whole sheets has to be to hold something that ends at `end`. */
const sheets = (p: { h: number; sheet?: number }, end: number) => sheetOf(p) * Math.max(1, Math.min(MOST_SHEETS, Math.ceil(end / sheetOf(p))));
/** A page in a new size. A page that grows gets as many sheets as its writing needs. */
function sized(p: PageRec, { w, h }: Size, ends: Map<string, number>): Partial<PageRec> {
  if (p.grows) return { w, h: sheets({ h }, (ends.get(p.id) ?? 0) + h * NEAR_END), sheet: h, grows: true };
  const all = ends.has(p.id) && p.sheet ? sheets({ h }, ends.get(p.id)!) : h;   // stops growing: it stays as long as the writing on it
  return { w, h: all, sheet: all > h ? h : undefined, grows: undefined };
}
