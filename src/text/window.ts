// Windows on a typed page: each shows a page of a notebook, or a part of one, live. Loaded when a page with one is opened.
//
// A window is drawn like a picture, in tiles that are only there near the screen. It has no ink of its own: it shows the open
// notebook, which it shares with everything else that shows it (`Notebook.open`), and draws only what changed. Writing in it
// is done by ink-layer.ts, on the same canvas and with the same pens as the rest of the page: for it a window is one more kind
// of place, and what is written there goes to the notebook instead of the text (bookstep.ts).
import './window.css';
import { database, queued } from '../data/db';
import { getItem, inTrash, onLibrary } from '../data/library';
import { Notebook, type InkChange } from '../data/notebook';
import type { PageRec, StrokeRec } from '../data/types';
import { windowOf, type Win } from '../data/window-id';
import { clipTo, drawInk, drawSheet, drawTapes, goesOnTop, layered, paint, PAPER, type Target } from '../ink/draw';
import type { Ink } from '../ink/ink';
import { linksOf, signLinks } from '../ink/links';
import { penIsDown } from '../ink/pen';
import { onPictures } from '../ink/pictures';
import { hits, type Box } from '../ink/stroke';
import { pixelOf } from '../ink/take';
import { onTape, tapesOf } from '../ink/tape';
import { Slides, thumbOf, type Want } from '../pdf/pdf';
import { onRemote } from '../sync/events';
import { inkOf, recsOf } from './ink-piece';
import { strokeChange } from './inkstep';
import type { BoardPart } from './window-board';

const TALL = 480;   // CSS pixels of one tile
/** What the windows of one typed page need from it. */
export interface HubOutside {
  scroller: HTMLElement;
  /** Opens the notebook at a page. */
  open(book: string, page: string, box?: Box): void;
  menu(view: WindowView, button: HTMLElement): void;
  /** A window can be written in now, or can't any more. */
  ready(): void;
  /** The ink in a window changed. */
  changed(view: WindowView): void;
}
interface Tile { el: HTMLElement; canvas: HTMLCanvasElement | null; view: WindowView; at: number; near: boolean; /** Has to be drawn again. */ stale: boolean; /** Drawn while the slide was not ready. */ soft: boolean; /** The same for slides on a whiteboard. */ blur?: boolean; job: Iterator<void> | null }

/** What shows a place on a whiteboard, loaded with the first window that does. */
let boards: typeof import('./window-board') | null = null;
export const forBoards = async () => boards ??= await import('./window-board');

/** What the windows of one page share: which of them are near the screen, and their turns to draw. */
export class Hub {
  private tiles = new Map<Element, Tile>();
  private views = new Set<WindowView>();
  private seen: IntersectionObserver;
  readonly sized = new ResizeObserver(all => { for (const e of all) for (const v of this.views) if (v.paper === e.target) v.settle(); });
  private frame = 0;
  readonly slides = new Slides(() => { for (const t of this.tiles.values()) if (t.near && t.soft && this.slides.get(t.view.want(t)!)) t.stale = true; this.soon(); }, () => { for (const t of this.tiles.values()) if (t.near && t.view.page?.slide) t.stale = true; });
  private stops: (() => void)[] = [];

  constructor(readonly outside: HubOutside) {
    this.seen = new IntersectionObserver(all => {
      for (const { target, isIntersecting } of all) { const t = this.tiles.get(target); if (t) { t.near = isIntersecting; if (isIntersecting) t.stale ||= !t.canvas; else drop(t); t.view.nearby(); } }
      this.soon();
    }, { root: outside.scroller, rootMargin: '70% 0px' });
    this.stops.push(
      onTape(ids => this.views.forEach(v => v.taped(ids))),
      onPictures(() => this.views.forEach(v => v.pictures())),
      onLibrary(() => this.views.forEach(v => v.named())),
      onRemote(a => { if (a.pages.length) for (const v of this.views) if (!v.page && a.pages.some(p => p.id === v.win.page)) v.look(); }),
    );
  }
  destroy() { cancelAnimationFrame(this.frame); this.frame = -1; this.seen.disconnect(); this.sized.disconnect(); this.stops.forEach(f => f()); this.views.forEach(v => v.destroy()); this.slides.destroy(); }
  add(v: WindowView) { this.views.add(v); this.sized.observe(v.paper); }
  gone(v: WindowView) { this.views.delete(v); this.sized.unobserve(v.paper); }
  watch(t: Tile) { this.tiles.set(t.el, t); this.seen.observe(t.el); }
  leave(t: Tile) { this.tiles.delete(t.el); this.seen.unobserve(t.el); drop(t); }
  /** Draws what is missing, a little per frame. The pen comes first: this goes on when it lifts. */
  soon() { this.frame ||= requestAnimationFrame(this.pump); }
  private pump = () => {
    this.frame = 0;
    if (penIsDown()) { setTimeout(() => this.soon(), 120); return; }
    const until = performance.now() + 9;
    for (const t of this.tiles.values()) {
      if (!t.near || !(t.stale || t.job) || !t.view.doc) continue;
      t.job ??= t.view.draw(t);
      while (t.job && !t.job.next().done) if (performance.now() >= until) { this.soon(); return; }
      t.job = null;
    }
    const near = [...this.tiles.values()].filter(t => t.near), wants = near.flatMap(t => t.view.want(t) ?? []);
    this.slides.want(near.flatMap(t => t.soft ? t.view.want(t) ?? [] : [])); this.slides.keep(wants);
    if (near.some(t => (t.stale || t.job) && t.view.doc)) this.soon(); else for (const v of this.views) v.rested();
  };
}
// Safari frees canvas memory late unless the canvas is shrunk first.
function drop(t: Tile) { t.job = null; t.soft = false; if (t.canvas) { t.canvas.width = t.canvas.height = 0; t.canvas.remove(); t.canvas = null; } }

const el = (tag: string, className: string, more: Partial<HTMLButtonElement> = {}) => Object.assign(document.createElement(tag), { className, ...more });
const DOTS = '<svg xmlns="http://www.w3.org/2000/svg" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M5 12h.01M12 12h.01M19 12h.01"/></svg>';
const spot = (e: Event) => e.isTrusted;

export class WindowView {
  readonly paper = el('div', 'window-paper');
  private sheet = el('div', 'window-sheet');
  private note = el('p', 'window-note');
  private name = el('button', 'window-name', { type: 'button' }) as HTMLButtonElement;
  private more = el('button', 'window-more', { type: 'button', ariaLabel: 'Window actions', title: 'Window actions', innerHTML: DOTS }) as HTMLButtonElement;
  win: Win;
  doc: Notebook | null = null;
  page: PageRec | null = null;
  /** The part of the page that is shown, and how many pixels one unit of it is. */
  area: Box = { x0: 0, y0: 0, x1: 1, y1: 1 };
  k = 0;
  private wide = 0;
  /** The page only got longer: what is drawn already stays. */
  private longer = false;
  private tiles: Tile[] = [];
  private round = 0;
  private closed = false;
  private asked = false;
  private pressed = -1e9;
  private thumb: ImageBitmap | null | undefined;
  /** The typed text on the page, once it can be drawn. */
  private typed: { draw: (ctx: CanvasRenderingContext2D) => void; boxes: Box[] } | null = null;
  private typing = 0;
  /** When it shows a whiteboard: the place on it. */
  private part: BoardPart | null = null;

  constructor(readonly dom: HTMLElement, id: string, private hub: Hub) {
    this.win = windowOf(id)!;
    const bar = el('div', 'window-bar');
    bar.append(this.name, this.more);
    this.paper.append(this.sheet, this.note, bar); dom.append(this.paper);
    // The pen presses these itself, in ink-layer.ts. When the browser clicks as well, that is the same tap.
    const on = (b: HTMLElement, f: () => void) => b.addEventListener('click', e => { if (!spot(e)) this.pressed = performance.now(); else if (performance.now() - this.pressed < 500) return; f(); });
    on(this.name, () => { if (this.doc && this.page) hub.outside.open(this.doc.id, this.page.id, this.onBoard); });
    on(this.more, () => hub.outside.menu(this, this.more));
    hub.add(this);
    this.shape();
    const now = Notebook.holding(this.win.page);
    if (now && !this.trashed(now.id)) { void Notebook.open(now.id); this.use(now); } else this.look();
  }
  destroy() {
    if (this.closed) return;
    this.closed = true; this.round++;
    clearTimeout(this.typing);
    this.leave(); this.thumb?.close(); this.hub.gone(this);
    this.dom.replaceChildren();
  }
  /** Another part, or another width. False when it is a window onto something else. */
  change(id: string) {
    const w = windowOf(id);
    if (!w || w.page !== this.win.page) return false;
    this.win = w; this.part?.aim(w); this.shape(); this.wide = 0; this.settle(); this.named(); this.hub.outside.ready();
    return true;
  }

  /* ---------- which notebook, and which page ---------- */
  private trashed(book: string) { const item = getItem(book); return !item || inTrash(item); }
  /** Finds the page, also when it moved to another notebook, was deleted, or came back. */
  look() { const round = ++this.round; void this.find(() => round !== this.round).catch((error: unknown) => { console.error(error); this.tell('This page could not be shown. Reload Inkove to see it.'); }); }
  private async find(late: () => boolean) {
    let book = this.win.book, doc = getItem(book) ? await Notebook.open(book) : null;
    if (!late() && !doc?.page(this.win.page)) {   // moved, or gone
      await queued();
      const there = await (await database()).get('pages', this.win.page), was = doc;
      if (there && getItem(there.notebook)) { book = there.notebook; doc = await Notebook.open(book); was?.close(); }
    }
    if (late()) { doc?.close(); return; }
    if (doc) this.use(doc); else this.missing();
  }
  private use(doc: Notebook) {
    if (this.doc === doc) doc.close(); else {
      this.leave();
      this.doc = doc;
      doc.onInk.add(this.ink); doc.onChange.add(this.pages); doc.onTyped.add(this.text);
    }
    this.pages();
  }
  private leave() {
    const { doc } = this;
    if (!doc) return;
    doc.onInk.delete(this.ink); doc.onChange.delete(this.pages); doc.onTyped.delete(this.text);
    this.doc = null; this.page = null; this.clear();
    this.part?.destroy(); this.part = null;
    doc.close(this);
  }
  /** The part of a whiteboard that it shows. */
  get onBoard() { return this.part?.area; }
  private clear() { this.part?.empty(); this.tiles.forEach(t => { this.hub.leave(t); t.el.remove(); }); this.tiles = []; this.wide = 0; this.asked = false; this.doc?.keepOnly(null, this); }
  /** The pages of the notebook changed: this one may have another size or paper, or be gone. */
  private pages = () => {
    const page = this.doc?.page(this.win.page) ?? null, was = this.page;
    if (!page || this.trashed(this.doc!.id)) { this.missing(); if (was) { this.hub.outside.ready(); if (!page) this.look(); } return; }
    if (getItem(this.doc!.id)?.board && !this.part) {
      if (!boards) { void forBoards().then(() => { if (!this.closed && this.doc) this.pages(); }, (error: unknown) => { console.error(error); this.tell('This whiteboard could not be shown here. Reload Inkove to see it.'); }); return; }
      const of = (): WindowView => this;
      this.part = new boards.BoardPart(this.win, {
        get page() { return of().page; }, inks: () => this.doc?.ink(page.id) ?? null, typed: () => this.doc?.typed(page.id) ?? [], get busy() { return !!of().was; },
        grown: () => { this.grown(); },
        renew: box => { for (const t of this.tiles) if (box ? hits(this.box(t), box) : t.blur && t.canvas && this.part!.sharpOn(this.target(t, t.canvas), this.box(t))) { t.stale = true; t.job = null; } this.hub.soon(); },
      });
    }
    this.page = page;
    this.named();
    if (page === was) return;
    this.tell('');
    this.paper.style.background = PAPER[page.paper.color].page; this.paper.classList.toggle('on-dark', page.paper.color === 'dark');
    this.shape();
    if (was && this.k && was.w === page.w && was.h === page.h && was.slide === page.slide) this.again(); else { this.longer = !!was && was.w === page.w && was.paper === page.paper && !page.slide; if (!this.longer) this.wide = 0; this.settle(); }
    if (!was) { this.text(new Set([page.id])); this.hub.outside.ready(); }
  };
  private missing() {
    const item = this.doc && getItem(this.doc.id);
    this.page = null; this.clear(); this.shape();
    this.paper.style.background = ''; this.paper.classList.remove('on-dark');
    this.tell(item && inTrash(item) ? `"${item.title || 'Untitled'}" is in the trash. This shows again when you restore it.` : 'This handwriting page was deleted, or is not on this device yet.');
  }
  private tell(text: string) { this.note.textContent = text; this.dom.classList.toggle('gone', !!text); this.name.hidden = !!text; }
  /** The name in the corner, which can change, just as the notebook can go to the trash and come back. */
  named = () => {
    const { doc, page } = this;
    if (doc && this.trashed(doc.id) !== !page) { this.pages(); return; }
    if (!doc) { if (getItem(this.win.book) && !this.closed) this.look(); return; }
    if (!page) return;
    const title = getItem(doc.id)?.title || 'Untitled', more = this.part ? this.part.name : `${doc.pages.indexOf(page) + 1}`, text = more ? `${title} · ${more}` : title;
    if (this.name.textContent !== text) { this.name.textContent = text; this.name.setAttribute('aria-label', this.part ? `Open ${text.replace(' · ', ' at ')}` : `Open ${title}, page ${more}`); this.name.title = this.part ? 'Open the whiteboard here' : 'Open in the notebook'; }
  };

  /* ---------- size ---------- */
  /** The room it takes is set before anything is drawn, so that the text below never jumps. */
  private shape() {
    const { page, part, win: { area, wide } } = this;
    this.area = part ? part.area : area ? { x0: Math.max(0, area.x0), y0: Math.max(0, area.y0), x1: area.x1, y1: area.y1 } : { x0: 0, y0: 0, x1: page?.w ?? 794, y1: page?.h ?? 300 };
    this.dom.style.width = wide || part ? `${wide ?? part!.wide}%` : '';
    this.paper.style.aspectRatio = page ? `${this.area.x1 - this.area.x0} / ${this.area.y1 - this.area.y0}` : '';
  }
  /** Divides it into tiles once its width is known. What is on the screen is drawn right away, when its ink is there already. */
  settle() {
    if (this.part?.fill()) { this.shape(); this.wide = 0; }   // its ink is there: it is as big as the place is now
    if (this.part) this.named();
    const { page } = this, wide = page ? this.paper.clientWidth : 0;
    if (!wide || !page || (wide === this.wide && this.tiles.length && !this.longer)) return;
    const { area } = this, r = this.paper.getBoundingClientRect(), s = this.hub.outside.scroller.getBoundingClientRect(), first = !this.wide, longer = this.longer && wide === this.wide;
    this.longer = false;
    this.wide = wide; this.k = r.width / (area.x1 - area.x0);
    const res = this.res, tall = Math.round((area.y1 - area.y0) * res), step = Math.round(TALL * devicePixelRatio), n = Math.max(1, Math.round(tall / step));
    for (const t of this.tiles.splice(n)) { this.hub.leave(t); t.el.remove(); }
    for (let i = 0; i < n; i++) {
      const top = i * step / devicePixelRatio, h = this.high(i, n, tall, step) / devicePixelRatio, t = this.tiles[i] ??= this.tile(i);
      if (longer && t.canvas && !t.stale && t.el.style.height === `${h}px`) continue;
      t.el.style.top = `${top}px`; t.el.style.height = `${h}px`; t.stale = true; t.job = null;
      if (t.canvas && !longer) { t.canvas.style.width = '100%'; t.canvas.style.height = '100%'; }
      if (first && this.doc!.ink(page.id) && !page.slide && r.top + top < s.bottom && r.top + top + h > s.top) { t.near = true; for (const job = this.draw(t); !job.next().done;); }
    }
    this.nearby(); this.sign(); this.hub.soon();
  }
  /** The place on the whiteboard got bigger, or has another name. */
  private grown() {
    if (!this.page) return;
    this.shape(); this.named(); this.wide = 0; this.settle();
    this.hub.outside.ready(); this.hub.outside.changed(this);
  }
  private filled() { if (this.part?.fill()) this.grown(); else if (this.part) this.named(); }
  private get res() { return this.k * devicePixelRatio; }
  private high(i: number, n: number, tall: number, step: number) { return i === n - 1 ? tall - i * step : step; }
  private tile(at: number): Tile {
    const t: Tile = { el: el('i', 'window-tile'), canvas: null, view: this, at, near: false, stale: true, soft: false, job: null };
    this.sheet.append(t.el); this.hub.watch(t);
    return t;
  }
  /** Reads the ink once the window comes near the screen, and lets it go when it is far away. */
  nearby() {
    const { doc, page } = this, near = this.tiles.some(t => t.near);
    if (!doc || !page || near === this.asked) return;
    this.asked = near;
    doc.keepOnly(near ? new Set([page.id]) : null, this);
    if (!near) { this.part?.empty(); this.hub.outside.ready(); return; }
    if (!doc.ink(page.id)) void doc.load(page.id).then(() => { if (this.doc === doc && this.page) { this.filled(); this.again(); this.hub.outside.ready(); } }, console.error); else { this.filled(); this.hub.outside.ready(); }
    if (page.slide && this.thumb === undefined) { this.thumb = null; void thumbOf(page.slide).then(b => { if (this.closed) b?.close(); else { this.thumb = b; this.again(t => t.soft); } }, console.error); }
  }

  /* ---------- drawing ---------- */
  private box(t: Tile): Box {
    const step = Math.round(TALL * devicePixelRatio) / this.res, y = this.area.y0 + t.at * step;
    return { x0: this.area.x0, y0: y, x1: this.area.x1, y1: t.at === this.tiles.length - 1 ? this.area.y1 : y + step };
  }
  /** Where the corner of a tile is on the whole page, in whole pixels. */
  private corner(t: Tile) { return { x: Math.round(this.area.x0 * this.res), y: Math.round(this.area.y0 * this.res) + t.at * Math.round(TALL * devicePixelRatio) }; }
  private size(t: Tile) {
    const tall = Math.round((this.area.y1 - this.area.y0) * this.res), step = Math.round(TALL * devicePixelRatio);
    return { w: Math.round(this.wide * devicePixelRatio), h: this.high(t.at, this.tiles.length, tall, step) };
  }
  /** The part of the slide that a tile shows. */
  want(t: Tile): Want | null {
    const { page } = this, slide = page?.slide, b = slide && this.box(t);
    return b && b.x0 < slide.w && b.y0 < slide.h ? { slide, res: this.res, crop: { ...this.corner(t), ...this.size(t) } } : null;
  }
  private target(t: Tile, canvas: HTMLCanvasElement): Target {
    const c = this.corner(t), want = this.want(t);
    return { ctx: canvas.getContext('2d', { alpha: false })!, res: this.res, x: -c.x, y: -c.y, base: want && this.hub.slides.get(want) };
  }
  /** Draws a tile from nothing, in small steps, and shows it when it is done. */
  *draw(t: Tile): Generator<void> {
    const { doc, page, part } = this, inks = page && doc?.ink(page.id);
    if (!page || !inks || !this.wide) { t.stale = false; return; }   // it is asked for again when the ink is there
    const canvas = document.createElement('canvas'), { w, h } = this.size(t), box = this.box(t);
    canvas.width = Math.max(1, w); canvas.height = Math.max(1, h);
    const target = this.target(t, canvas), soft = !!this.want(t) && !target.base, list = part ? [] : layered(inks.filter(i => hits(i.box, box)));
    t.stale = false;
    const within = (f: (a: Box) => void) => { target.ctx.save(); const a = this.clip(target, box); if (a) f(a); target.ctx.restore(); };
    target.ctx.fillStyle = PAPER[page.paper.color].page; target.ctx.fillRect(0, 0, w, h);
    if (part) for (const step of part.steps(target, page, inks, box)) { within(step); yield; } else {
      within(a => drawSheet(target, page, a));
      if (soft && this.thumb) within(() => target.ctx.drawImage(this.thumb!, 0, 0, page.slide!.w, page.slide!.h));   // not sharp, but there at once
      yield;
      for (let i = 0; i < list.length; i += 24) { within(() => { for (const ink of list.slice(i, i + 24)) drawInk(target, ink, page.paper.color); }); yield; }
    }
    this.over(target, inks, box);
    if (t.stale || !t.near) { canvas.width = canvas.height = 0; return; }   // something changed meanwhile: its turn comes again
    const old = t.canvas;
    t.canvas = canvas; t.soft = soft; t.blur = !!part?.soft;
    canvas.style.width = `${w / devicePixelRatio}px`; canvas.style.height = `${h / devicePixelRatio}px`;
    t.el.append(canvas);
    if (old) { old.remove(); old.width = old.height = 0; }
  }
  private clip(t: Target, box: Box) { return this.part ? boards!.clipBoard(t, box) : clipTo(t, this.page!, box); }
  /** Slides on a whiteboard are made sharp once nothing else has to be drawn. */
  rested() {
    const { part, page } = this, near = part && page ? this.tiles.filter(t => t.near && t.canvas) : [];
    if (!near.length) return;
    part!.want(near.map(t => ({ t: this.target(t, t.canvas!), area: this.box(t) })));
    for (const t of near) if (t.blur && part!.sharpOn(this.target(t, t.canvas!), this.box(t))) { t.stale = true; this.hub.soon(); }
  }
  /** Typed text goes over the ink, and tape over that. */
  private over(target: Target, inks: Ink[], box: Box) {
    if (!this.typed) return;
    target.ctx.save();
    if (this.clip(target, box)) { this.typed.draw(target.ctx); drawTapes(target.ctx, inks, this.page!.paper.color); }
    target.ctx.restore();
  }
  /** Everything has to be drawn again, or only some tiles. */
  private again(which = (_: Tile) => true) { for (const t of this.tiles) if (which(t)) { t.stale = true; t.job = null; } this.sign(); this.hub.soon(); }
  /** Draws only what changed. New ink goes right on top, so it is there the moment the wet ink is wiped away. */
  private ink = (c: InkChange) => {
    const { doc, page } = this, inks = page && doc!.ink(page.id);
    if (!inks || c.page !== page.id) return;
    this.part?.changed(c);
    const { added } = c, quick = added?.every(i => goesOnTop(i.rec) && (i.rec.pen === 'tape' || !tapesOf(inks).some(t => hits(t.box, i.box)))) && !this.typed?.boxes.some(b => hits(b, c.box)) && !this.part?.differs(c.box, page);
    for (const t of this.tiles) {
      if (!hits(this.box(t), c.box)) continue;
      if (!t.canvas || t.stale || t.job) { t.stale = true; t.job = null; continue; }
      const target = this.target(t, t.canvas);
      if (!quick && !target.base && this.want(t)) { t.stale = true; continue; }
      if (!quick) { if (this.part) this.part.paint(target, page, inks, c.box); else paint(target, page, inks, c.box); this.over(target, inks, c.box); continue; }
      target.ctx.save();
      if (this.clip(target, c.box)) for (const i of added!) drawInk(target, i, page.paper.color);
      target.ctx.restore();
    }
    if (this.tiles.some(t => t.near && t.stale)) this.hub.soon();
    this.sign();
    this.hub.outside.changed(this);
  };
  private text = (pages: Set<string>) => {
    if (!this.page || !pages.has(this.page.id)) return;
    this.part?.retyped();
    clearTimeout(this.typing);
    this.typing = window.setTimeout(() => {
      const { doc, page } = this, inks = page ? doc!.typed(page.id) : [];
      if (!page || (!inks.length && !this.typed)) return;
      if (!inks.length) { this.typed = null; this.again(); return; }
      void import('./box-paint').then(m => m.pagePainter(page, inks, !!this.part)).then(draw => { if (this.page?.id === page.id) { this.typed = { draw, boxes: inks.map(i => i.box) }; this.again(); } }, console.error);
    }, this.typed ? 60 : 0);
  };
  taped(ids: string[] | null) {
    const inks = this.page && this.doc!.ink(this.page.id);
    if (inks) for (const i of tapesOf(inks)) if (!ids || ids.includes(i.rec.id)) this.ink({ page: this.page!.id, box: i.box });
  }
  pictures() { const { page } = this; if (page && (page.paper.file || this.doc!.ink(page.id)?.some(i => i.rec.src))) this.again(); }
  private sign() {
    const { k, area: a } = this, inks = this.page && this.doc!.ink(this.page.id);
    signLinks(this.sheet, !inks ? [] : this.part ? this.part.links(inks) : linksOf(inks, i => i), b => ({ left: `${(b.x0 - a.x0) * k}px`, top: `${(b.y0 - a.y0) * k}px`, width: `${(b.x1 - b.x0) * k}px`, height: `${(b.y1 - b.y0) * k}px` }));
  }

  /* ---------- for writing in it ---------- */
  /** Whether it can be written in: its page is there, and its ink. */
  get open() { return !!this.page && !!this.k && !!this.doc!.ink(this.page.id); }
  /** What is written on the page. While an eraser or the lasso is changing it, how it was before. */
  get strokes(): StrokeRec[] { const inks = this.page && this.doc!.ink(this.page.id); return this.was ?? (!inks ? [] : this.part ? this.part.strokes(inks) : recsOf(inks)); }
  private was: StrokeRec[] | null = null;
  private shown: StrokeRec[] | null = null;
  /** Shows these strokes while the pen is still changing them, without saving. Null puts back how it was. */
  preview(next: StrokeRec[] | null) {
    if (!next && !this.was) return;
    const from = this.shown ?? this.strokes, to = next ?? this.was!, { before, after } = strokeChange(from, to);
    if (next) this.was ??= from; else this.was = null;
    this.shown = next;
    this.doc?.swap(before.map(inkOf), after.map(inkOf));
  }
  /** The colour that shows at a place on the page, where there is no ink. */
  colorAt(x: number, y: number) {
    const t = this.tiles.find(t => { const b = this.box(t); return t.canvas && y >= b.y0 && y < b.y1; }), c = t && this.corner(t);
    return t && c ? pixelOf(t.canvas!, x * this.res - c.x, y * this.res - c.y) : null;
  }
  /** The place on the screen where its menu goes. */
  get button() { return this.more; }
}
