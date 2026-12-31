// What the slides and cards on a whiteboard show: pages of notebooks, live, and cards for anything in Inkove.
//
// On the board each is a picture with a link (`show` in data/types.ts). Here the page that its link leads to is opened, followed
// and drawn in its place. It has no ink of its own: it shows the open notebook, which it shares with everything else that shows
// it, as a window on a typed page does (text/window.ts). Slides of a PDF are drawn from their small pictures at first, and
// sharply once their turn comes. Used by an open board, and for pictures of a board.
import { onMoved } from '../data/coming';
import { database, queued } from '../data/db';
import { getItem, inTrash, onLibrary } from '../data/library';
import { targetOf } from '../data/links';
import { Notebook, type InkChange } from '../data/notebook';
import type { PageRec, PaperColor, Slide, StrokeRec } from '../data/types';
import { Slides, thumbOf, type Want } from '../pdf/pdf';
import { inkSteps, isOther, type Shows } from './board-draw';
import { Card } from './card';
import { drawInk, drawSheet, drawTapes, goesOnTop, type Target } from './draw';
import type { Ink } from './ink';
import { pictureBox, pictureOf } from './pictures';
import { hits, type Box } from './stroke';
import { allCovered, isTape, onTape, tapesOf } from './tape';

const THUMB = 400, MANY = 60;      // how wide the small picture of a slide is, and from how many on they are kept half as wide
const WHOLE = 8e6;                 // pixels: a slide that is bigger on the screen is drawn in parts

/** The page of a notebook that a box on a board shows. */
export function pageOf({ link, show }: StrokeRec) {
  const to = show && show !== 'card' ? targetOf(link) : null;
  return to?.page ? { book: to.id, page: to.page } : null;
}
export const cardOf = ({ link, show }: StrokeRec) => show === 'card' ? targetOf(link)?.id : undefined;

/** Where a page is on the board, in the box of this stroke: see `OnBoard`. */
export function placeOn(rec: StrokeRec, page: PageRec) {
  const { show } = rec, b = pictureBox(rec), area = Array.isArray(show) && show[2] > show[0] && show[3] > show[1] ? { x0: show[0], y0: show[1], x1: show[2], y1: show[3] } : { x0: 0, y0: 0, x1: page.w, y1: page.h }, k = (b.x1 - b.x0) / (area.x1 - area.x0);
  return { k, x: b.x0 - area.x0 * k, y: b.y0 - area.y0 * k, area: { ...area, y1: Math.min(area.y1, area.y0 + (b.y1 - b.y0) / k) } };
}
/** A page on the board: a unit of it is `k` units of the board, its zero point is at (x, y), and `area` of it is seen. */
export interface OnBoard { ink: Ink; doc: Notebook; page: PageRec; k: number; x: number; y: number; area: Box }
interface Sheet {
  id: string; book: string; doc: Notebook | null; page: PageRec | null; closed: boolean; round: number;
  /** It was looked for. Without a `page` it is gone then. */
  known: boolean;
  text: { draw: (ctx: CanvasRenderingContext2D) => void; boxes: Box[] } | null; timer: number;
  /** Its slide, small. `none`: there is none on this device. */
  thumb: HTMLCanvasElement | null; thumbs: 'no' | 'busy' | 'none';
  /** The last sharp picture of all of its slide: shown, a little unsharp, until there is one for another zoom. */
  last: Want | null;
  /** One that was made for a picture of the board. */
  fixed: { canvas: HTMLCanvasElement; res: number } | null;
  stop: () => void;
}
/** What an open board does when something that it shows has changed. */
export interface Outside {
  /** All of these pages or cards changed, or of a page only this part, where `added` just goes on top. */
  redraw(id: string, box?: Box, added?: Ink[]): void;
  /** Slides can be drawn more sharply than before. `again`: also those that were drawn with what was there, because a PDF came to this device. */
  sharper(again?: boolean): void;
  /** Names, or which of them are there. */
  named(): void;
}

export class Shown {
  private sheets = new Map<string, Sheet>();
  private cards = new Map<string, Card>();
  private loads = new Set<Promise<unknown>>();
  private stops: (() => void)[] = [];
  private slides: Slides | null = null;
  private boxes: Ink[] = [];
  private held = new Map<string, HTMLCanvasElement>(); private heldTimer = 0; private cardTimer = 0;
  private gone = false;
  dark = false;
  /** Tape as it is on the screen, all of it in place, or none. */
  tape: 'live' | 'all' | 'none' = 'live';
  /** Something was drawn from a small picture. Set back by whoever looks. */
  soft = false;

  constructor(private outside?: Outside) {
    if (!outside) return;
    this.stops.push(
      onLibrary(() => { for (const s of this.sheets.values()) this.pages(s); outside.named(); clearTimeout(this.cardTimer); this.cardTimer = window.setTimeout(() => this.readCards(), [...this.cards.values()].some(c => c.known && !c.item !== !c.now) ? 0 : 700); }),   // at once when one went to the trash or came back
      onTape(ids => { for (const s of this.sheets.values()) for (const i of tapesOf(s.doc?.ink(s.id) ?? [])) if (!ids || ids.includes(i.rec.id)) outside.redraw(s.id, i.box); }),
      onMoved(ids => { for (const s of this.sheets.values()) if (s.page?.slide && ids.includes(s.page.slide.file) && !s.thumb) { s.thumbs = 'no'; void this.thumb(s); } }),
    );
  }
  destroy() {
    this.gone = true;
    clearTimeout(this.heldTimer); clearTimeout(this.cardTimer);
    this.stops.forEach(f => f());
    for (const s of this.sheets.values()) this.close(s);
    for (const c of this.cards.values()) c.free();
    this.held.forEach(free); this.held.clear(); this.sheets.clear(); this.cards.clear();
    this.slides?.destroy(); this.slides = null;
  }
  /** How many strips of tape there are on what is shown. */
  get tapes() { let n = 0; for (const s of this.sheets.values()) n += tapesOf(s.doc?.ink(s.id) ?? []).length; return n; }
  /** The PDFs and papers that the slides are made of. */
  get files() { return [...this.sheets.values()].flatMap(s => s.page?.slide?.file ?? s.page?.paper.file ?? []); }
  /** These are on the board now. */
  set(boxes: Ink[]) {
    this.boxes = boxes;
    const pages = new Map<string, string>(), cards = new Set<string>();
    for (const { rec } of boxes) { const p = pageOf(rec), c = cardOf(rec); if (p) pages.set(p.page, p.book); if (c) cards.add(c); }
    for (const [id, s] of this.sheets) if (!pages.has(id)) { this.sheets.delete(id); this.close(s); }
    for (const [id, c] of this.cards) if (!cards.has(id)) { this.cards.delete(id); c.free(); }
    for (const [id, book] of pages) if (!this.sheets.has(id)) {
      const s: Sheet = { id, book, doc: null, page: null, closed: false, round: 0, known: false, text: null, timer: 0, thumb: null, thumbs: 'no', last: null, fixed: null, stop: () => {} };
      this.sheets.set(id, s); this.load(this.look(s));
    }
    for (const id of cards) if (!this.cards.has(id)) { const c = new Card(id); this.cards.set(id, c); this.load(c.read().then(() => this.told(c))); }
  }
  private load(work: Promise<unknown>) { const p: Promise<unknown> = work.catch(console.error).finally(() => { this.loads.delete(p); }); this.loads.add(p); }
  /** Resolves once everything is there that was asked for. */
  async ready() { while (this.loads.size) await Promise.all(this.loads); }
  private tell(id: string) { if (!this.gone) this.outside?.redraw(id); }
  private readCards() { for (const c of this.cards.values()) this.load(c.read().then(changed => { if (changed) this.told(c); })); }
  private told(c: Card) { this.tell(c.id); if (!this.gone) this.outside?.named(); }

  /* ---------- the pages of notebooks ---------- */
  /** Finds the page, also when it moved to another notebook, was deleted, or came back. */
  private async look(s: Sheet) {
    const round = ++s.round, late = () => s.closed || round !== s.round;
    let doc = getItem(s.book) ? await Notebook.open(s.book) : null;
    if (!late() && !doc?.page(s.id)) {
      await queued();
      const there = await (await database()).get('pages', s.id), was = doc;
      doc = there && getItem(there.notebook) ? await Notebook.open(there.notebook) : null;
      was?.close();
    }
    if (late() || !doc) { doc?.close(); if (!late()) { this.leave(s); s.known = true; this.tell(s.id); this.outside?.named(); } return; }
    if (doc === s.doc) doc.close(); else this.follow(s, doc);
    doc.keepOnly(new Set([s.id]), s);
    await doc.load(s.id);
    if (late()) return;
    s.known = true;
    this.pages(s);
    if (!s.page) { this.tell(s.id); this.outside?.named(); return; }
    await Promise.all([this.words(s), this.thumb(s)]);
    if (s.text) this.tell(s.id);
  }
  private follow(s: Sheet, doc: Notebook) {
    this.leave(s);
    s.doc = doc; s.book = doc.id;
    const ink = (c: InkChange) => { if (c.page === s.id && s.page) this.outside?.redraw(s.id, c.box, c.added); };
    const pages = () => this.pages(s), typed = (all: Set<string>) => { if (all.has(s.id)) { clearTimeout(s.timer); s.timer = window.setTimeout(() => void this.words(s).then(() => this.tell(s.id), console.error), s.text ? 60 : 0); } };
    if (this.outside) { doc.onInk.add(ink); doc.onChange.add(pages); doc.onTyped.add(typed); }
    s.stop = () => { doc.onInk.delete(ink); doc.onChange.delete(pages); doc.onTyped.delete(typed); };
  }
  private leave(s: Sheet) { s.stop(); s.stop = () => {}; clearTimeout(s.timer); s.doc?.close(s); s.doc = null; s.page = null; }
  private close(s: Sheet) { s.closed = true; this.leave(s); if (s.thumb) free(s.thumb); if (s.fixed) free(s.fixed.canvas); }
  /** The pages of its notebook changed: this one may look different, or be gone, or the notebook is in the trash. */
  private pages(s: Sheet) {
    const { doc } = s, item = doc && getItem(doc.id), there = doc?.page(s.id) ?? null, page = item && !inTrash(item) ? there : null;
    if (!doc) { if (s.known && getItem(s.book)) this.load(this.look(s)); return; }   // it may be back
    if (page === s.page) return;
    const was = s.page?.slide;
    s.page = page;
    if (!there) this.load(this.look(s));   // moved to another notebook, or deleted
    else if (page?.slide && was && was !== page.slide && (was.file !== page.slide.file || was.page !== page.slide.page)) { if (s.thumb) free(s.thumb); s.thumb = null; s.thumbs = 'no'; void this.thumb(s); }
    this.tell(s.id); this.outside?.named();
  }
  private async words(s: Sheet) {
    const { doc, page } = s;
    if (!doc || !page) return;
    await doc.typedReady;
    const inks = doc.typed(s.id), draw = inks.length ? await (await import('../text/box-paint')).pagePainter(page, inks) : null;
    if (s.doc === doc) s.text = draw && { draw, boxes: inks.map(i => i.box) };
  }
  /** Its slide, small. It is there at once, and enough from far away. */
  private async thumb(s: Sheet) {
    const slide = s.page?.slide;
    if (!slide || s.thumb || s.thumbs !== 'no') return;
    s.thumbs = 'busy';
    const img = await thumbOf(slide, () => !s.closed);
    if (!img) { s.thumbs = 'none'; this.tell(s.id); return; }
    if (!s.closed && s.page?.slide === slide) {
      const c = document.createElement('canvas'), ctx = c.getContext('2d')!, k = this.boxes.length > MANY ? 0.5 : 1;
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      ctx.imageSmoothingQuality = 'high'; ctx.drawImage(img, 0, 0, c.width, c.height);
      s.thumb = c; this.tell(s.id);
    }
    img.close();
  }

  /** The page that this box shows, and where it is. Null while it is read, and when it is gone. */
  on(ink: Ink): OnBoard | null {
    const to = pageOf(ink.rec), s = to && this.sheets.get(to.page), page = s?.page;
    return s?.doc && page && s.doc.ink(s.id) ? { ink, doc: s.doc, page, ...placeOn(ink.rec, page) } : null;
  }
  /** Whether what it shows is deleted, in the trash, or not on this device yet. */
  isGone(ink: Ink) {
    const to = pageOf(ink.rec), id = cardOf(ink.rec), s = to && this.sheets.get(to.page), card = id && this.cards.get(id);
    return s ? s.known && !s.page : card ? card.known && !card.item : false;
  }
  /** Its name, as it is written above it: that of the notebook, and which page it is. A card has its name on it. */
  nameOf(ink: Ink) {
    const to = pageOf(ink.rec), s = to && this.sheets.get(to.page), item = getItem(s ? s.book : cardOf(ink.rec) ?? null), title = item?.title || 'Untitled';
    if (this.isGone(ink)) return item && inTrash(item) ? `${title} is in the trash` : 'Deleted, or not on this device yet';
    return s?.page ? `${title} · ${s.doc!.pages.indexOf(s.page) + 1}` : '';
  }
  /** Where a tap on it leads. The page may have moved to another notebook. */
  linkOf(ink: Ink) { const to = pageOf(ink.rec), s = to && this.sheets.get(to.page); return s ? `#/notebook/${s.book}/${s.id}` : ink.rec.link!; }
  pen(down: boolean) { this.slides?.pen(down); }

  /* ---------- drawing ---------- */
  /** The picture of a slide that is needed to draw it sharply at this size: all of it, or the part on this canvas. Null when the small one is enough. */
  private wantFor(slide: Slide, { ctx: { canvas }, res, x, y }: Target): Want | null {
    if (slide.w * res <= THUMB * 1.15) return null;
    if (slide.w * slide.h * res * res <= WHOLE) return { slide, res };
    const x0 = Math.max(0, -x), y0 = Math.max(0, -y), w = Math.min(Math.round(slide.w * res), canvas.width - x) - x0, h = Math.min(Math.round(slide.h * res), canvas.height - y) - y0;
    return w > 0 && h > 0 ? { slide, res, crop: { x: x0, y: y0, w, h } } : null;
  }
  /** Whether every slide in this part can be drawn sharply now. */
  sharpOn(t: Target, area: Box) {
    return this.boxes.every(ink => {
      const on = hits(ink.box, area) ? this.on(ink) : null, want = on?.page.slide && this.wantFor(on.page.slide, this.inner(t, on));
      return !want || !!this.slides?.get(want) || this.sheets.get(on!.page.id)!.thumbs === 'none';
    });
  }
  private inner(t: Target, on: OnBoard): Target { return { ctx: t.ctx, res: t.res * on.k, x: Math.round(t.x + on.x * t.res), y: Math.round(t.y + on.y * t.res) }; }   // whole pixels, so that a slide stays sharp
  /** What has to be ready so that these canvases can be drawn sharply. Everything else is let go. */
  want(all: { t: Target; area: Box }[]) {
    if (!this.sheets.size) return;
    const wants: Want[] = [], old: Want[] = [], used = new Set<Sheet>();
    for (const ink of this.boxes) {
      const on = this.on(ink), slide = on?.page.slide, s = on && this.sheets.get(on.page.id)!;
      if (!slide || !s) continue;
      for (const { t, area } of all) {
        if (!hits(ink.box, area)) continue;
        const want = this.wantFor(slide, this.inner(t, on));
        if (!want) continue;
        this.slides ??= new Slides(() => this.outside?.sharper(), () => this.outside?.sharper(true));
        used.add(s); wants.push(want);
        if (this.slides.get(want)) { if (!want.crop) s.last = want; } else if (s.last) old.push(s.last);
        if (want.crop && s.last) old.push(s.last);
      }
    }
    for (const s of this.sheets.values()) if (!used.has(s)) s.last = null;
    this.slides?.want(wants.filter(w => !this.slides!.get(w))); this.slides?.keep([...wants, ...old]);
  }
  private slideOn(s: Sheet, slide: Slide, t: Target, ink: Ink) {
    const { ctx } = t, none = s.thumbs === 'none', want = s.fixed ? null : this.wantFor(slide, t), sharp = !none && want && this.slides?.get(want);
    ctx.imageSmoothingQuality = 'high';
    if (sharp) { ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(sharp, t.x + (want.crop?.x ?? 0), t.y + (want.crop?.y ?? 0)); ctx.restore(); return; }
    if (want && !none) this.soft = true;
    const last = s.fixed?.canvas ?? (want && s.last && this.slides?.get(s.last)) ?? s.thumb;
    if (last?.width) { ctx.drawImage(last, 0, 0, slide.w, slide.h); return; }
    // Its PDF isn't on this device, and no small picture of it was made here: what was there when it was put on the board.
    const kept = none && pictureOf(ink.rec.src!), on = this.on(ink);
    if (kept && on) ctx.drawImage(kept, on.area.x0, on.area.y0, on.area.x1 - on.area.x0, on.area.y1 - on.area.y0);
  }
  private edge(ctx: CanvasRenderingContext2D, { x0, y0, x1, y1 }: Box, res: number, fill?: string) {
    const thick = Math.max(1, Math.round(Math.min(devicePixelRatio || 1, res)));
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (fill) { ctx.fillStyle = fill; ctx.fillRect(x0, y0, x1 - x0, y1 - y0); }
    ctx.strokeStyle = this.dark ? 'rgba(255,255,255,.22)' : 'rgba(50,48,44,.2)'; ctx.lineWidth = thick;
    ctx.strokeRect(x0 + thick / 2, y0 + thick / 2, x1 - x0 - thick, y1 - y0 - thick);
    ctx.restore();
  }
  /** Drawing what a box shows, in small steps: only what lies in `area` of the board, and without what is being dragged. */
  private draws(t: Target, ink: Ink, area?: Box, skip?: Set<Ink> | null): (() => void)[] | null {
    const id = cardOf(ink.rec), card = id && this.cards.get(id), to = pageOf(ink.rec), s = to && this.sheets.get(to.page), { ctx } = t, b = pictureBox(ink.rec), on = this.on(ink);
    const edge = { x0: Math.round(t.x + b.x0 * t.res), y0: Math.round(t.y + b.y0 * t.res), x1: Math.round(t.x + b.x1 * t.res), y1: Math.round(t.y + b.y1 * t.res) };
    if (card && card.item) return [() => card.draw(ctx, b, this.dark)];
    if (!on || !s) {
      if (this.isGone(ink)) return [() => { ctx.save(); ctx.globalAlpha = 0.4; drawInk(t, ink, 'white'); ctx.restore(); }, () => this.edge(ctx, edge, t.res)];
      return s || card ? [() => this.edge(ctx, edge, t.res, this.dark ? 'rgba(255,255,255,.05)' : 'rgba(50,48,44,.03)')] : null;   // it is there in a moment
    }
    const inner = this.inner(t, on), { page } = on, { color } = page.paper, near = area ?? { x0: -Infinity, y0: -Infinity, x1: Infinity, y1: Infinity };
    const x0 = Math.max(0, edge.x0, Math.floor(t.x + near.x0 * t.res) - 1), y0 = Math.max(0, edge.y0, Math.floor(t.y + near.y0 * t.res) - 1), x1 = Math.min(ctx.canvas.width, edge.x1, Math.ceil(t.x + near.x1 * t.res) + 1), y1 = Math.min(ctx.canvas.height, edge.y1, Math.ceil(t.y + near.y1 * t.res) + 1);
    if (x1 <= x0 || y1 <= y0) return [];
    const seen: Box = { x0: (x0 - inner.x) / inner.res, y0: (y0 - inner.y) / inner.res, x1: (x1 - inner.x) / inner.res, y1: (y1 - inner.y) / inner.res };
    const within = (f: () => void) => () => {
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.beginPath(); ctx.rect(x0, y0, x1 - x0, y1 - y0); ctx.clip();
      ctx.setTransform(inner.res, 0, 0, inner.res, inner.x, inner.y);
      if (this.tape === 'all') allCovered(f); else f();
      ctx.restore();
    };
    const all = on.doc.ink(page.id)!, inks = all.filter(i => hits(i.box, seen) && !skip?.has(i) && (this.tape !== 'none' || !isTape(i.rec)));
    return [
      within(() => { drawSheet(inner, page, seen); if (page.slide) this.slideOn(s, page.slide, inner, ink); }),
      ...inkSteps(inner, inks, color).map(within),
      ...(s.text ? [within(() => { s.text!.draw(ctx); if (this.tape !== 'none') drawTapes(ctx, inks, color); })] : []),
      () => this.edge(ctx, edge, t.res),   // a thin line around it
    ];
  }
  /** All of it, or without something that is being dragged. */
  without(skip: Set<Ink> | null): Shows { return (t, ink, area) => { const steps = this.draws(t, ink, area, skip); return steps && { steps, paper: this.on(ink)?.page.paper.color }; }; }
  readonly steps = this.without(null);
  /** Whether a slide in this part needs other colours for the ink on top of it than the board. */
  differs(box: Box, paper: PaperColor) { return this.boxes.some(i => hits(i.box, box) && isOther(this.on(i)?.page.paper.color ?? paper, paper)); }
  /** Whether new ink on a page can just be put on top of what is there. */
  goesOn(id: string, box: Box, added?: Ink[]) {
    const s = this.sheets.get(id), inks = s?.doc?.ink(id);
    return !!added && !!inks && added.every(i => goesOnTop(i.rec) && (isTape(i.rec) || !tapesOf(inks).some(t => hits(t.box, i.box)))) && !s!.text?.boxes.some(b => hits(b, box));
  }
  /** Puts new ink on top. */
  over(t: Target, on: OnBoard, added: Ink[]) {
    const inner = this.inner(t, on), { ctx } = t, b = pictureBox(on.ink.rec), x0 = Math.round(t.x + b.x0 * t.res), y0 = Math.round(t.y + b.y0 * t.res);
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.beginPath(); ctx.rect(x0, y0, Math.round(t.x + b.x1 * t.res) - x0, Math.round(t.y + b.y1 * t.res) - y0); ctx.clip();
    ctx.setTransform(inner.res, 0, 0, inner.res, inner.x, inner.y);
    for (const i of added) drawInk(inner, i, on.page.paper.color);
    ctx.restore();
  }
  /** Draws a box while it is dragged: as a picture that is made once, so that a full page moves as smoothly as a word. False when it isn't known here. */
  drag(t: Target, ink: Ink): boolean {
    const b = pictureBox(ink.rec), w = b.x1 - b.x0, h = b.y1 - b.y0;
    let c = this.held.get(ink.rec.id);
    if (!c) {
      c = document.createElement('canvas');
      const res = Math.min(t.res, Math.sqrt((this.held.size < 3 ? 3e6 : 0.7e6) / (w * h))), on: Target = { ctx: c.getContext('2d')!, res, x: -b.x0 * res, y: -b.y0 * res };
      c.width = Math.max(1, Math.round(w * res)); c.height = Math.max(1, Math.round(h * res));
      const all = this.steps(on, ink);
      if (!all) return false;
      for (const step of all.steps) { on.ctx.setTransform(res, 0, 0, res, on.x, on.y); step(); }
      this.held.set(ink.rec.id, c);
    }
    t.ctx.imageSmoothingQuality = 'high'; t.ctx.drawImage(c, b.x0, b.y0, w, h);
    clearTimeout(this.heldTimer); this.heldTimer = window.setTimeout(() => { this.held.forEach(free); this.held.clear(); }, 600);
    return true;
  }
  /** Makes a slide sharp for a picture of the board, where a unit of the board gets `res` pixels. `blunt` lets it go again. */
  async sharpen(ink: Ink, res: number) {
    const on = this.on(ink), slide = on?.page.slide, s = on && this.sheets.get(on.page.id)!;
    if (!slide || !s) return;
    const want: Want = { slide, res: Math.min(res * on.k, Math.sqrt(8e6 / (slide.w * slide.h))) };
    if (slide.w * want.res <= THUMB * 1.15 && s.thumb) return;
    let done = () => {};
    const there = new Promise<void>(r => { done = r; }), slides = new Slides(() => done());
    try {
      slides.want([want]); await there;
      const got = slides.get(want);
      if (!got) return;
      const canvas = document.createElement('canvas');
      canvas.width = got.width; canvas.height = got.height; canvas.getContext('2d')!.drawImage(got, 0, 0);
      s.fixed = { canvas, res: want.res };
    } finally { slides.destroy(); }
  }
  blunt(ink: Ink) { const to = pageOf(ink.rec), s = to && this.sheets.get(to.page); if (s?.fixed) { free(s.fixed.canvas); s.fixed = null; } }
}
const free = (c: HTMLCanvasElement) => { c.width = c.height = 0; };

/** What these strokes of a board that isn't open show, read once. Null when there is nothing of that kind. `destroy` it when the picture is drawn. */
export async function shownOn(inks: Ink[], dark: boolean, tape: Shown['tape'] = 'all'): Promise<Shown | null> {
  const boxes = inks.filter(i => i.rec.show);
  if (!boxes.length) return null;
  const s = new Shown();
  s.dark = dark; s.tape = tape;
  s.set(boxes);
  await s.ready();
  return s;
}
