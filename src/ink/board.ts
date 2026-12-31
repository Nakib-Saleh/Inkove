// A whiteboard: the writing surface of a notebook, without edges. Loaded when one is opened.
//
// The pen, the eraser, the lasso and the fingers are those of `Surface`. What is different is how it is drawn and how you find
// your way. It is drawn in squares, only those on the screen and just around it, centre first and a little in every frame.
//
// Behind the squares lies the stage: one canvas as big as the screen. While you zoom, the squares are hidden, and in every frame
// all of it is drawn on the stage in one go: the paper with dots that adapt to the zoom, a coarse picture of every group, and
// the squares that are there already. So moving and zooming never show an empty screen where something is written, and nothing on
// the screen is ever stretched by the browser: Safari keeps everything that it stretches at full sharpness, and zooming out fast
// would need a hundred screens full of it.
//
// Positions on a board can be millions of points away from its zero point. So on the screen everything is placed from an
// `origin` that stays nearby, which keeps the numbers small and the lines sharp.
import { perform, type BookChange } from '../data/book-change';
import type { InkChange, Notebook } from '../data/notebook';
import { BOARD_END, newId, type PaperColor, type StrokeRec } from '../data/types';
import type { Win } from '../data/window-id';
import { keepPicture, partsOf, savedPicture } from './board-picture';
import { drawGround, farPictures, farTarget, inkSteps, paintBoard, type FarPicture } from './board-draw';
import { goesOnTop, type Target } from './draw';
import { Ink } from './ink';
import { linksOf, signLinks } from './links';
import { pictureBox } from './pictures';
import { arrows, groupAt, groupsOf, placeIn, Places, roomAround, wholeOf, type Group, type Place } from './places';
import { canPick, pickedBy } from './selecting';
import { cardOf, pageOf } from './box-link';
import { Shown, type OnBoard } from './shown';
import { hits, join, type Box } from './stroke';
import { free, keep, MAX_SCALE, Surface, timings, type PageView, type Point, type Spot, type SurfaceState, type View } from './surface';
import { pixelOf } from './take';
import { tapesOf } from './tape';
import type { Tool } from './tools';

const SIDE = 512, MOST = 26;                // how wide a square is on the screen, and how many are kept
const AHEAD = 200, STAY = 320;              // squares this near the screen are drawn, and kept
const NEW = { x: 397, y: 561 };             // the middle of the page that an older version of the app shows
const OUT = 0.5;                            // below this part of the size you write at, a tap goes into a place, and the pen gets thicker
const FAR = 0.05;                           // every board can be zoomed out to this part of 100%
const SAME = 0.04;                          // sizes that differ less than this are the same
const LOST_MS = 1000;                       // how long the screen is empty and still before the arrows come
const READ = 13;                            // a name is not repeated while its own letters are this big on the screen
const TIGHT = 240;                          // a group smaller than this on the screen only has its own name, and not those of its places
const TOUCH = 44;                           // a place is never smaller than this to a finger
const SLIP = 14;                            // a stroke that begins on a slide and leaves it by less than this still belongs to the slide

/** `soft`: a slide on it was drawn from its small picture, because the sharp one wasn't ready. */
interface Tile { key: string; canvas: HTMLCanvasElement; s: number; i: number; j: number; area: Box; stale: boolean; soft: boolean }
/** A square, or the coarse picture, that is being drawn in small steps. */
interface Work { key: string; area: Box | null; t: Target; steps: (() => void)[]; at: number; soft?: boolean; done: () => void; drop: () => void }
interface Middle { x: number; y: number; s: number }
/** The name of a place, or of a `group`. `of` is the group that a place is in. */
interface Name { to: Place | Group; group: boolean; of: Group; el: HTMLElement; w: number; h: number; box: Box | null }

const NO_LINK = { rec: {} } as Ink;
const near = (a: Middle, b: Middle) => Math.abs(a.s / b.s - 1) < 0.002 && Math.hypot(a.x - b.x, a.y - b.y) * a.s < 2;

export class Board extends Surface {
  override readonly endless = true;
  private places = new Places();
  /** The places as they were looked up last. Looking takes a moment on a full board, so it is done when the pen rests. */
  private found: Place[] = [];
  private grouped: { of: Place[] | null; groups: Group[] } = { of: null, groups: [] };
  private tiles = new Map<string, Tile>();
  private spare: HTMLCanvasElement[] = [];
  private layer = document.createElement('div');
  private stage = document.createElement('canvas');
  private labels = document.createElement('div'); private names: Name[] = []; private named: Place[] | null = null;   // the places that have their names there
  private origin: Point = { x: 0, y: 0 };
  /** How big typed text and names are laid out. It follows a zoom in big steps, and is the same as `S` when nothing moves. */
  private T = 1;
  private staged = true;                    // the squares don't cover the whole screen, or have another size: then the stage is seen
  private due = false;                      // the view moved, or the stage has to be drawn again: once in every frame
  private slice = 9;                        // ms of drawing in a frame. Less when the frames come late: some browsers draw later than they say
  private pumped = 0;
  private side = 0;                         // of a square, in canvas pixels
  private rim = 1;                          // how far a square goes on under the next one, in canvas pixels. A whole point, because Safari puts a canvas that begins at half a point one pixel off
  private fars: FarPicture[] = []; private farDue = true;
  private bridges: Ink[] = [];              // what is on none of the coarse pictures, such as a long arrow from one group to another
  private work: Work | null = null;
  private ready = false;
  private shows = false;                    // where to begin is known
  private sizes: number[] = []; private lock = 0;
  /** Where a movement goes, so that the squares there are drawn before it arrives. */
  private aim: View | null = null;
  private flying = false;
  private trail: Middle[] = [];
  private wholeAt: Middle | null = null;
  private all = false;                      // the overview of the groups is open
  private lost: (Place | Group)[] | null = null; private looked = false; private lostTimer = 0; private calmTimer = 0; private wakeTimer = 0;
  private changed = false;                  // since the picture was saved
  /** Slides and cards: pictures on the board, and what they show, which lives elsewhere. */
  private boxes: Ink[] = []; private guests: Shown | null = null;
  private slideViews = new Map<string, PageView>(); private used = '';   // the slide that was used last, for a page that is on the board twice
  private tags = document.createElement('div'); private tagged = new Map<string, { el: HTMLElement; text: string }>();   // their names
  private space = false; private tabbed = false;   // the space bar is held; and a button was reached with Tab, so that the space bar is for that
  /** Hears, once everything is still, that the places or the part on the screen may have changed. */
  watch: (() => void) | null = null;
  get isReady() { return this.ready; }
  /** How much of the screen the list of places covers, on the right. */
  panel = 0;
  get book() { return this.doc; }
  /** The coarse pictures of the groups. */
  get pictures() { return this.fars; }
  get window() { return this.seen(this.aim ?? this.view); }

  constructor(host: HTMLElement, doc: Notebook, tell: (s: SurfaceState) => void, start?: Spot | null) { super(host, doc, tell); this.begins(start ?? null); }
  protected override begins(start: Spot | null) {
    const { host, world, doc } = this;
    host.classList.add('endless');
    this.stage.className = 'board-stage'; host.prepend(this.stage);
    this.layer.className = 'board-squares'; world.prepend(this.layer);
    this.end.remove();
    this.labels.className = 'place-names'; world.after(this.labels);
    this.tags.className = 'box-names';
    this.sizes = start?.sizes?.filter(s => s > 0).slice(-40) ?? []; this.lock = start?.lock ?? 0;
    this.measure();
    this.buildPages();
    this.v.el.append(this.tags);
    let { id } = this.v.page;
    this.shows = start?.x !== undefined || !!start?.box;
    this.goBack(start);
    this.apply();
    if (import.meta.env.MODE === 'lan') void import('./zoom-frames').then(m => m.watchZoom(this));
    const typed = (pages: Set<string>) => { if (pages.has(id) && this.ready) { this.places.changed(); this.changed = true; this.later(); } };
    doc.onTyped.add(typed);
    const hidden = () => { if (document.hidden) this.save(); };
    document.addEventListener('visibilitychange', hidden);
    // The space bar or the middle button of the mouse takes hold of the board.
    const up = (e: KeyboardEvent) => { if (e.key === ' ') { this.space = false; host.classList.remove('hand'); } }, off = () => { this.space = false; host.classList.remove('hand'); };
    const down = (e: PointerEvent) => { if (e.pointerType === 'mouse' && (this.space || e.button === 1) && !this.live) { e.preventDefault(); e.stopImmediatePropagation(); this.pull(e); } };
    const tab = (e: Event) => { if (e instanceof PointerEvent) this.tabbed = false; else if ((e as KeyboardEvent).key === 'Tab') this.tabbed = true; };
    addEventListener('keydown', tab, true); addEventListener('pointerdown', tab, true);
    addEventListener('keyup', up); addEventListener('blur', off); host.addEventListener('pointerdown', down, true);
    this.stops.push(() => { doc.onTyped.delete(typed); document.removeEventListener('visibilitychange', hidden); removeEventListener('keydown', tab, true); removeEventListener('pointerdown', tab, true); removeEventListener('keyup', up); removeEventListener('blur', off); host.removeEventListener('pointerdown', down, true); });
    if (doc.pages.length < 2) void this.bring(id);
    else void import('./board-gather').then(m => m.gather(doc)).catch(console.error).finally(() => { if (this.raf !== -1) { this.rebuild(true); void this.bring(id = this.v.page.id); } });
  }
  /** Reads what is on the board. Until then its saved picture is there: on a full board, reading keeps the processor busy for a moment, so the picture comes first. */
  private async bring(id: string) {
    this.doc.keepOnly(new Set([id]), this);
    const p = await savedPicture(id).catch(() => null);
    if (this.raf === -1) { if (p) free(p.canvas); return; }
    if (p) {
      const parts = partsOf(p);
      free(p.canvas); this.showFar(parts); if (!this.shows) this.put(this.fitView(parts.map(f => f.area).reduce(join)));
      await new Promise<void>(done => { setTimeout(done, 60); requestAnimationFrame(() => setTimeout(done)); });
    }
    try { await Promise.all([this.doc.load(id), this.doc.typedReady]); } catch (error) { console.error(error); return; }
    const inks = this.doc.ink(id);
    if (this.raf === -1 || !inks) return;
    for (const i of inks) this.places.add(i);
    this.takeBoxes([], inks);
    this.found = this.places.find(inks, this.doc.typed(id));
    this.ready = true;
    if (!this.shows) { this.shows = true; if (this.found.length) this.put(this.lastView()); }
    this.sign(this.v);
    this.apply();
    this.watch?.();
  }

  override destroy() {
    this.save();
    clearTimeout(this.lostTimer); clearTimeout(this.calmTimer); clearTimeout(this.wakeTimer);
    super.destroy();
    this.guests?.destroy(); this.guests = null;
    this.host.classList.remove('endless', 'hand');
    this.dropWork();
    for (const t of this.tiles.values()) free(t.canvas);
    for (const c of [...this.spare, this.stage]) free(c);
    for (const f of this.fars) free(f.canvas);
    this.tiles.clear(); this.spare = []; this.fars = [];
  }

  /* ---------- size and layout ---------- */
  private get v() { return this.views[0]; }
  protected override measure() {
    const was = this.dpr;
    super.measure();
    const { stage, dpr } = this;
    if (dpr !== was || !this.side) { this.side = Math.round(SIDE * dpr); this.rim = Number.isInteger(dpr) ? dpr : 1; this.dropWork(); for (const t of [...this.tiles.values()]) this.dropTile(t, false); this.spare.forEach(free); this.spare = []; }
    stage.width = Math.round(this.W * dpr); stage.height = Math.round(this.H * dpr);
    stage.style.width = `${stage.width / dpr}px`; stage.style.height = `${stage.height / dpr}px`;
  }
  /** The scale that is called 100%: an A4 page then fits the longer side of the screen. It stays the same when the iPad is turned, and beside a typed page. */
  protected override fitScale() { return Math.max(0.2, Math.min(1.6, (Math.max(innerWidth, innerHeight) - 32) / 794)); }
  /** The size you write at. */
  get home() {
    if (this.lock) return this.lock;
    const all = [...this.sizes].sort((a, b) => a - b);
    return all.length < 5 ? this.fitScale() : all[all.length >> 1];
  }
  private out(s = this.view.s) { return s < this.home * OUT * 0.999; }
  /**
   * You can always zoom out to about twenty screens side by side, and further until all your writing is on the screen, however far you went.
   * It depends on where a pinch began, not on where it is now: a limit that moves under the fingers feels stuck. And it never pushes you in.
   */
  protected override minScale(from: View) {
    const b = wholeOf(this.found), least = Math.min(this.fitScale() * FAR, this.home * OUT * 0.8);
    if (!b) return Math.min(from.s, least);
    const { x, y } = this.middle(from), far = (a: number, z: number, m: number) => Math.max(1, Math.abs(a - m), Math.abs(z - m));
    return Math.min(from.s, least, this.fitView(b).s * 0.8, this.W * 0.42 / far(b.x0, b.x1, x), this.H * 0.42 / far(b.y0, b.y1, y));
  }
  protected override buildPages(page = this.doc.pages[0]) {
    let v = this.views[0];
    if (!v) {
      const el = document.createElement('div'), marks = document.createElement('div');
      el.className = 'sheet'; marks.className = 'marks'; el.append(marks); this.world.append(el);
      v = { page, el, marks, strips: [], canvas: null, res: 0, top: 0, mid: 0, x: 0, y: 0, version: 1, drawn: 0, from: 0, to: 0 };
      v.strips.push(v); this.views = [v];
    }
    v.page = page;
    this.host.dataset.paper = page.paper.color;
    if (this.guests) this.guests.dark = this.dark;
  }
  protected override rebuild(gathered = false) {
    const [first] = this.doc.pages, old = this.v.page, page = gathered ? first : this.doc.page(old.id) ?? first;
    if (!page || page === old) return;
    this.buildPages(page);
    if (page.paper !== old.paper) this.repaint(this.v, null);
    this.layout(); this.apply();
  }
  protected override layout() {
    for (const t of this.tiles.values()) if (t.s !== this.S) t.canvas.remove();   // from before the zoom: only on the stage
    this.lay(this.S);
  }
  /** Lays typed text and names out at this size. */
  private lay(T: number) {
    const { v } = this, { style } = v.el;
    this.T = T;
    this.world.style.setProperty('--s', `${T}`);
    style.width = `${v.page.w * T}px`; style.height = `${v.page.h * T}px`;
    this.anchor();
  }
  /** Puts everything near the zero point of the world again. */
  private anchor() {
    this.origin = { x: -Math.round(this.view.tx), y: -Math.round(this.view.ty) };   // whole points: see `rim`
    this.v.el.style.left = `${-this.origin.x}px`; this.v.el.style.top = `${-this.origin.y}px`;
    for (const t of this.tiles.values()) if (t.canvas.isConnected) this.placeTile(t);
  }
  /** Where a square goes. It is always shown as big as it was drawn. */
  private placeTile({ canvas: { style }, i, j }: Tile) {
    const { side, rim, origin, dpr } = this;
    style.left = `${(i * side - rim) / dpr - origin.x}px`; style.top = `${(j * side - rim) / dpr - origin.y}px`;
    style.width = style.height = `${(side + 2 * rim) / dpr}px`;
  }
  /** Shows the squares that are ready and not on the screen yet, a few in every frame. True when there are more. */
  private mount() {
    const { S } = this;
    if (this.view.s !== S || this.T !== S) return false;
    let n = 0;
    for (const t of this.tiles.values()) if (t.s === S && !t.canvas.isConnected) { if (++n > 4) return true; this.placeTile(t); this.layer.append(t.canvas); }
    if (n) this.uncover(false);
    return false;
  }
  private showFar(all: FarPicture[]) {
    for (const f of this.fars) free(f.canvas);
    this.fars = all;
    this.again();
  }

  protected override apply(soon = false) {
    const v = this.view;
    if (!this.flying) this.keepIn(v);
    if (v.s === this.S) { v.tx = this.snap(v.tx); v.ty = this.snap(v.ty); }
    this.fitting = false;
    this.quietSince = performance.now();
    this.lost = null;
    this.due = true;
    if (!soon) this.refresh();
    this.schedule();
  }
  protected override follow() { this.apply(true); }
  /** Puts the view on the screen. */
  protected override refresh() {
    if (!this.due) return;
    this.due = false;
    const v = this.view, { S } = this, stretched = v.s / this.T;   // zooming out needs it soon, or the browser keeps many screens full of text. Zooming in, it is only less sharp
    if (v.s === S ? this.T !== S : stretched < 0.55 || stretched > 3) this.lay(v.s);
    else if (v.s === S && (Math.abs(v.tx + this.origin.x) > 8000 || Math.abs(v.ty + this.origin.y) > 8000)) this.anchor();
    const k = v.s / this.T;
    this.world.style.transform = `translate3d(${v.tx + this.origin.x * k}px, ${v.ty + this.origin.y * k}px, 0)${k === 1 ? '' : ` scale(${k})`}`;
    this.uncover(); this.placeNames(); this.placeFrame();
    this.typed?.moved();
    this.report();
    this.later();
  }
  /** Something on the stage changed. */
  private again() { if (this.staged) { this.due = true; this.schedule(); } }
  /** The board goes on without an end. Only where numbers get too big to be exact, hundreds of screens away, it stops. */
  private keepIn(v: View) {
    const far = BOARD_END * v.s;
    v.tx = Math.max(-far, Math.min(far + this.W, v.tx)); v.ty = Math.max(-far, Math.min(far + this.H, v.ty));
  }
  /** The part of the board that is on the screen, or within so many points of it. */
  private seen({ s, tx, ty } = this.view, more = 0): Box { return { x0: (-tx - more) / s, y0: (-ty - more) / s, x1: (this.W - tx + more) / s, y1: (this.H - ty + more) / s }; }
  protected override shown() { return this.views; }
  protected override pageAt(): PageView | undefined { return this.v; }

  /* ---------- drawing ---------- */
  /** The stage is only shown while the squares leave something open: every layer costs time in every frame. */
  private uncover(moved = true) {
    const zooming = this.view.s !== this.S, open = zooming || !this.covered(), { style } = this.layer, how = zooming ? 'hidden' : '';
    if (style.visibility !== how) style.visibility = how;
    if (open !== this.staged) { this.staged = open; this.stage.style.visibility = open ? '' : 'hidden'; moved = true; }
    if (open && moved) this.compose(zooming);
  }
  /** Draws all that is on the screen on the stage: the paper, the coarse pictures, and the squares, unless they are shown themselves. */
  private compose(zooming: boolean) {
    const { stage, dpr, view: { s, tx, ty } } = this, res = s * dpr, x = Math.round(tx * dpr), y = Math.round(ty * dpr), ctx = stage.getContext('2d', { alpha: false })!;
    const seen = { x0: -x / res, y0: -y / res, x1: (stage.width - x) / res, y1: (stage.height - y) / res };
    const full = zooming && this.covered(false);   // zooming in, the squares from before cover it all: nothing under them is seen
    if (!full) { ctx.setTransform(res, 0, 0, res, x, y); drawGround({ ctx, res, x, y }, this.v.page.paper, seen, s); }
    if (!full && this.bridges.length) for (const step of inkSteps({ ctx, res, x, y }, this.bridges.filter(i => hits(i.box, seen) && !this.lifted?.has(i)), this.v.page.paper.color)) { ctx.setTransform(res, 0, 0, res, x, y); step(); }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const fars = full ? [] : this.fars.filter(f => hits(f.area, seen));
    for (const far of fars) {   // only the part that is seen: it can be a tiny piece of it
      const { area: a, canvas: c } = far, x0 = Math.max(a.x0, seen.x0), y0 = Math.max(a.y0, seen.y0), x1 = Math.min(a.x0 + c.width / far.res, seen.x1), y1 = Math.min(a.y0 + c.height / far.res, seen.y1);
      ctx.imageSmoothingQuality = 'medium';
      if (x1 > x0 && y1 > y0) ctx.drawImage(c, (x0 - a.x0) * far.res, (y0 - a.y0) * far.res, (x1 - x0) * far.res, (y1 - y0) * far.res, x0 * res + x, y0 * res + y, (x1 - x0) * res, (y1 - y0) * res);
      ctx.imageSmoothingQuality = 'low';
    }
    const fine = !full && !this.farDue && fars.every(f => f.res > res * 0.7), { side, rim } = this, wide = side + 2 * rim;   // from far away the coarse pictures are sharp enough, and calmer to look at
    for (const t of this.tiles.values()) {
      if ((!zooming && t.canvas.isConnected) || !hits(t.area, seen) || (fine && s < t.s * 0.45)) continue;
      const k = s / t.s;
      ctx.drawImage(t.canvas, (t.i * side - rim) * k + x, (t.j * side - rim) * k + y, wide * k, wide * k);
    }
  }
  /** Whether squares cover the whole screen: those that are shown, or also those that are only there. */
  private covered(shown = true) {
    const { S } = this, w = this.side / this.dpr, k = S / this.view.s, x = -this.view.tx * k, y = -this.view.ty * k;
    for (let i = Math.floor(x / w); i * w < x + this.W * k; i++) for (let j = Math.floor(y / w); j * w < y + this.H * k; j++) { const t = this.tiles.get(`${S}:${i}:${j}`); if (!t || (shown && !t.canvas.isConnected)) return false; }
    return true;
  }
  /** The squares on the screen, or within so many points of it, the middle one first. */
  private around({ tx, ty }: View, more: number): [number, number][] {
    const w = this.side / this.dpr, out: [number, number][] = [], mx = (this.W / 2 - tx) / w - 0.5, my = (this.H / 2 - ty) / w - 0.5;
    for (let i = Math.floor((-tx - more) / w); i * w < this.W - tx + more; i++) for (let j = Math.floor((-ty - more) / w); j * w < this.H - ty + more; j++) out.push([i, j]);
    return out.sort((a, b) => Math.hypot(a[0] - mx, a[1] - my) - Math.hypot(b[0] - mx, b[1] - my));
  }
  private areaOf(s: number, i: number, j: number): Box { const k = 1 / (s * this.dpr), { side, rim } = this; return { x0: (i * side - rim) * k, y0: (j * side - rim) * k, x1: ((i + 1) * side + rim) * k, y1: ((j + 1) * side + rim) * k }; }
  private targetFor(canvas: HTMLCanvasElement, s: number, i: number, j: number): Target { return { ctx: canvas.getContext('2d', { alpha: false })!, res: s * this.dpr, x: this.rim - i * this.side, y: this.rim - j * this.side }; }

  protected override pump() {
    const inks = this.doc.ink(this.v.page.id), moving = this.motion !== 0 || (this.gesture?.moved ?? false) || this.view.s !== this.S;
    if (this.typed?.show([this.v])) this.schedule();
    if (!inks || !this.ready) return;
    if (this.view.s !== this.S && !this.aim) {   // the fingers pause while they zoom: make it sharp
      if (performance.now() - this.quietSince > 120) { this.settle(); return; }
      this.wakeIn(130);
    }
    if (this.mount()) this.schedule();
    const began = performance.now(), gap = began - this.pumped, until = began + Math.min(moving ? 4 : 9, this.slice);
    this.pumped = began;
    if (gap > 26 && gap < 200) this.slice = Math.max(1.5, this.slice * 0.6); else if (gap < 19) this.slice = Math.min(9, this.slice + 0.5);
    for (;;) {
      const work = this.work ??= this.next(inks, moving);
      if (!work) break;
      const began = performance.now();
      while (work.at < work.steps.length && performance.now() < until) this.step(work);
      keep(timings.render, performance.now() - began, 500);
      if (work.at < work.steps.length) { this.schedule(); return; }
      this.work = null;
      work.done();
      if (performance.now() >= until) { this.schedule(); return; }
    }
    if (moving || !this.guests) return;
    this.guests.want(this.around(this.view, AHEAD).flatMap(([i, j]) => { const t = this.tiles.get(`${this.S}:${i}:${j}`); return t ? [{ t: this.targetFor(t.canvas, t.s, i, j), area: t.area }] : []; }));
    this.sharpen();
  }
  /** Slides that were drawn from their small pictures are drawn again once the sharp ones are there. */
  private sharpen() { for (const t of this.tiles.values()) if (t.soft && !t.stale && this.guests!.sharpOn(this.targetFor(t.canvas, t.s, t.i, t.j), t.area)) { t.stale = true; this.schedule(); } }
  private step(w: Work) {
    const { t } = w, { guests } = this;
    t.ctx.setTransform(t.res, 0, 0, t.res, t.x, t.y); w.steps[w.at++]();
    if (guests?.soft) { w.soft = true; guests.soft = false; }
  }
  private wakeIn(ms: number) { clearTimeout(this.wakeTimer); this.wakeTimer = window.setTimeout(() => this.schedule(), ms); }
  private next(inks: Ink[], moving: boolean): Work | null {
    const to = this.aim ?? (this.view.s === this.S ? this.view : null);
    if (to) for (const [i, j] of this.around(to, moving ? AHEAD * 1.6 : AHEAD)) {
      const t = this.tiles.get(`${to.s}:${i}:${j}`);
      if (!t || t.stale) return this.square(to.s, i, j, inks);
    }
    this.tidy(moving);
    if (moving || !this.farDue) return null;
    const still = performance.now() - Math.max(this.quietSince, this.lastPen);
    if (this.fars.length && still < 300) { this.wakeIn(320 - still); return null; }
    return this.coarse(inks);
  }
  private square(s: number, i: number, j: number, inks: Ink[]): Work {
    const canvas = this.spare.pop() ?? Object.assign(document.createElement('canvas'), { className: 'board-square', width: this.side + 2 * this.rim, height: this.side + 2 * this.rim });
    const t = this.targetFor(canvas, s, i, j), area = this.areaOf(s, i, j), key = `${s}:${i}:${j}`, { paper } = this.v.page;
    const work: Work = {
      key, area, t, at: 0, drop: () => this.keepSpare(canvas),
      steps: [() => drawGround(t, paper, area, s), ...inkSteps(t, inks.filter(k => hits(k.box, area) && !this.lifted?.has(k)), paper.color, this.contents, area)],
      done: () => {
        const old = this.tiles.get(key), tile: Tile = { key, canvas, s, i, j, area, stale: false, soft: !!work.soft };
        this.tiles.delete(key); this.tiles.set(key, tile);
        const now = s === this.S && s === this.view.s && s === this.T;
        if (now) { this.placeTile(tile); this.layer.append(canvas); }
        if (old) this.dropTile(old);
        if (now) this.uncover(false); else this.again();
      },
    };
    return work;
  }
  /** The coarse pictures: one for every group, and small ones for stray marks. */
  private coarse(inks: Ink[]): Work {
    const all = this.groupsOn(this.allPlaces()).map(g => g.box), parts = farPictures(all.length ? all : [{ x0: NEW.x, y0: NEW.y, x1: NEW.x, y1: NEW.y }]), within = (b: Box, a: Box) => b.x0 >= a.x0 && b.y0 >= a.y0 && b.x1 <= a.x1 && b.y1 <= a.y1;
    const strays = this.found.filter(p => p.stray && !parts.some(f => within(p.box, f.area)) && !all.includes(p.box)).slice(0, 40).map(p => farPictures([p.box], 1e5)[0]);
    parts.push(...strays);
    const steps = parts.flatMap(p => { const t = farTarget(p); return inkSteps(t, inks.filter(i => hits(i.box, p.area) && !this.lifted?.has(i)), this.v.page.paper.color, this.contents, p.area).map(step => () => { t.ctx.setTransform(t.res, 0, 0, t.res, t.x, t.y); step(); }); });
    const bridges = inks.filter(i => !parts.some(f => within(i.box, f.area))).slice(0, 60);
    return { key: 'far', area: null, t: farTarget(parts[0]), at: 0, steps, drop: () => parts.forEach(p => free(p.canvas)), done: () => { this.farDue = false; this.bridges = bridges; this.showFar(parts); this.watch?.(); } };
  }
  private dropWork() { this.work?.drop(); this.work = null; }
  private dropTile(t: Tile, spare = true) { if (this.tiles.get(t.key) === t) this.tiles.delete(t.key); t.canvas.remove(); if (spare) this.keepSpare(t.canvas); else free(t.canvas); }
  private keepSpare(c: HTMLCanvasElement) { if (this.spare.length < 6) this.spare.push(c); else free(c); }
  /** Lets go of squares that are far away, and of those from before the zoom once the sharp ones are all there. */
  private tidy(moving: boolean) {
    if (this.view.s !== this.S && !this.aim) return;   // the fingers may come back
    const { S, aim } = this, at = this.view.s === S ? this.view : null, seen = this.seen(this.view, STAY), stay = moving ? STAY * 2 : STAY;
    const wanted = new Set([...at ? this.around(at, stay).map(([i, j]) => `${S}:${i}:${j}`) : [], ...aim ? this.around(aim, AHEAD * 1.6).map(([i, j]) => `${aim.s}:${i}:${j}`) : []]);
    const sharp = !aim && !!at && this.around(at, 0).every(([i, j]) => this.tiles.has(`${S}:${i}:${j}`));
    for (const t of [...this.tiles.values()]) if (!wanted.has(t.key) && (sharp || (at && t.s === S) || !hits(t.area, seen))) this.dropTile(t);
    for (const t of [...this.tiles.values()]) { if (this.tiles.size <= MOST) break; if (!wanted.has(t.key) || t.s !== (aim ?? this.view).s) this.dropTile(t); }
  }

  protected override redraw(c: InkChange) {
    const inks = this.doc.ink(c.page), { v } = this;
    if (c.page !== v.page.id || !inks) return;
    if (this.ready && c.put) {
      for (const i of c.gone!) this.places.drop(i);
      for (const i of c.put) this.places.add(i);
      this.changed = true;
      this.takeBoxes(c.gone!, c.put);
    }
    v.version++;
    this.repaint(v, c.box, c.added);
    this.stillChosen(c.page);
    this.sign(v);
    this.lost = null;
    this.later();
    this.schedule();
  }
  /** Draws a part again on every square and in the coarse pictures, or all of it when there is no `box`. */
  protected override repaint(v: PageView, box: Box | null, added?: Ink[]) {
    const inks = this.doc.ink(this.v.page.id);
    if (!inks || !this.ready) return false;
    if (v.doc) { this.guestDrawn(v.page.id, box ?? undefined, added); return true; }
    if (!box) { for (const t of this.tiles.values()) t.stale = true; this.dropWork(); this.farDue = true; this.again(); this.schedule(); return true; }
    // New ink goes on top of the picture. Highlighter and fills belong under the ink, and tape over it, so those need a repaint.
    const quick = added?.every(i => goesOnTop(i.rec) && (i.rec.pen === 'tape' || !tapesOf(inks).some(t => hits(t.box, i.box)))) && !this.guests?.differs(box, v.page.paper.color);
    this.renew(box, inks, quick ? (t, area) => inkSteps(t, area ? added!.filter(i => hits(i.box, area)) : added!, v.page.paper.color) : undefined);
    return true;
  }
  /** Draws this part again wherever it is seen. `top` only puts something on top of what is there already. */
  private renew(box: Box, inks: Ink[], top?: (t: Target, area: Box | null) => (() => void)[]) {
    const { work, guests } = this, { paper } = this.v.page, shows = this.contents;
    const onTop = (t: Target, area: Box) => { t.ctx.save(); t.ctx.setTransform(t.res, 0, 0, t.res, t.x, t.y); for (const step of top!(t, area)) step(); t.ctx.restore(); };
    if (work && (!work.area || hits(work.area, box))) { if (top && work.area) work.steps.push(...top(work.t, null)); else this.dropWork(); }
    const known = new Map<number, Ink[]>(), by = (res: number) => {   // what lies in that part, and as far around it as the edge of a pixel can reach
      let some = known.get(res);
      if (!some) { const pad = 4 / res, wide = { x0: box.x0 - pad, y0: box.y0 - pad, x1: box.x1 + pad, y1: box.y1 + pad }; known.set(res, some = inks.filter(i => hits(i.box, wide) && !this.lifted?.has(i))); }
      return some;
    };
    for (const t of [...this.tiles.values()]) {
      if (!hits(t.area, box) || t.stale) continue;
      const on = this.targetFor(t.canvas, t.s, t.i, t.j);
      if (top) onTop(on, t.area);
      else if (!this.live && by(on.res).length > 500) { t.stale = true; }   // much at once: in steps, like a new square
      else { paintBoard(on, box, by(on.res), paper, t.s, shows); if (guests?.soft) { t.soft = true; guests.soft = false; } }
    }
    // The pen was faster than the drawing: then the square it wrote on is drawn now, so that the stroke never blinks.
    if (top && this.view.s === this.S) for (const [i, j] of this.around(this.view, 0)) {
      const area = this.areaOf(this.S, i, j);
      if (!hits(area, box) || this.tiles.has(`${this.S}:${i}:${j}`) || inks.filter(k => hits(k.box, area)).length > 250) continue;
      if (this.work?.key === `${this.S}:${i}:${j}`) this.dropWork();
      const now = this.square(this.S, i, j, inks);
      while (now.at < now.steps.length) this.step(now);
      now.done();
    }
    if (!this.fars.some(({ area: a }) => box.x0 >= a.x0 && box.y0 >= a.y0 && box.x1 <= a.x1 && box.y1 <= a.y1)) this.farDue = true;
    for (const far of this.fars) {
      const { area } = far, t = farTarget(far);
      if (hits(area, box)) { if (top) onTop(t, area); else if (by(t.res).length > 1500 && !this.live) this.farDue = true; else paintBoard(t, box, by(t.res), paper, null, shows); }
    }
    this.again();
  }
  /** Shows which handwriting is a link. */
  protected override sign(v: PageView) {
    const { w, h } = v.page, part = (a: number, all: number) => `${a / all * 100}%`;
    signLinks(v.el, this.linked(v), b => ({ left: part(b.x0, w), top: part(b.y0, h), width: part(b.x1 - b.x0, w), height: part(b.y1 - b.y0, h) }));
  }
  /** Keeps the picture for the shelf, and for the next time the board is opened. */
  private save() {
    if (!this.changed || !this.fars.length || !this.ready) return;
    this.changed = false;
    const { page } = this.v, typed = this.doc.typed(page.id);
    keepPicture(this.doc.id, page, this.fars, this.farDue, this.allPlaces(), typed);
  }

  /* ---------- pen ---------- */
  protected override paperOf(v?: PageView): Box { return v?.part ?? { x0: -BOARD_END, y0: -BOARD_END, x1: BOARD_END, y1: BOARD_END }; }
  protected override reaches() { return true; }
  protected override drawWet(box: Box, draw: (ctx: CanvasRenderingContext2D) => void) { super.drawWet(box, draw); }
  /** Far out the pen gets thicker, in steps, so that two headings written at nearly the same zoom match. */
  protected override penSize(size: number) { const far = this.home / this.S; return size * (far < 1.999 ? 1 : far < 4 ? 2 : far < 8 ? 4 : 8); }
  protected override penned() { this.sizes.push(this.S); if (this.sizes.length > 40) this.sizes.shift(); }
  protected override seenAt(_v: PageView, x: number, y: number) {
    const k = this.S * this.dpr / this.side, i = Math.floor(x * k), j = Math.floor(y * k), t = this.tiles.get(`${this.S}:${i}:${j}`);
    return t ? pixelOf(t.canvas, x * this.S * this.dpr - i * this.side + this.rim, y * this.S * this.dpr - j * this.side + this.rim) : null;
  }
  protected override roomOn() { return { w: this.W / this.home, h: this.H / this.home }; }
  protected override shrinkFor() { return 1; }
  protected override cornerFor(_v: PageView, middle: Point, w: number, h: number): Point { return { x: middle.x - w / 2, y: middle.y - h / 2 }; }

  /* ---------- slides and cards ---------- */
  private get dark() { return this.v.page.paper.color === 'dark'; }
  /** What the slides and cards show, without what is being dragged. */
  get contents() { return this.guests?.without(this.lifted); }
  /** The files that the slides are made of. */
  get files() { return this.guests?.files ?? []; }
  /** Slides or cards came to the board, or left it. */
  private takeBoxes(gone: Ink[], put: Ink[]) {
    const mine = put.filter(i => i.rec.show), out = new Set(gone);
    if (!mine.length && !gone.some(i => i.rec.show)) return;
    this.boxes = this.boxes.filter(i => !out.has(i)).concat(mine).sort((a, b) => a.rec.order - b.rec.order);
    this.guests ??= new Shown({
      redraw: (id, box, added) => { this.guestDrawn(id, box, added); this.stillChosen(id); this.schedule(); },
      sharper: again => {
        if (again) for (const t of this.tiles.values()) if (this.boxes.some(i => hits(i.box, t.area))) t.stale = true;
        this.sharpen(); this.schedule();
      },
      named: () => this.tagAll(),
    });
    this.guests.dark = this.dark;
    this.guests.set(this.boxes);
    this.tagAll();
    if (this.selected && !this.lifted && !this.viewOf(this.selected.page)) this.select(null);
  }
  /** What a slide or a card shows has changed: all of it, or a part of the page, or ink that only goes on top. */
  private guestDrawn(id: string, box?: Box, added?: Ink[]) {
    const inks = this.doc.ink(this.v.page.id), { guests } = this;
    if (!inks || !guests || !this.ready) return;
    this.changed = true;
    for (const ink of this.boxes) {
      const { rec } = ink;
      if (this.lifted?.has(ink) || (pageOf(rec)?.page ?? cardOf(rec)) !== id) continue;
      const on = guests.on(ink), all = pictureBox(rec), b = on && box ? { x0: on.x + box.x0 * on.k, y0: on.y + box.y0 * on.k, x1: on.x + box.x1 * on.k, y1: on.y + box.y1 * on.k } : all;
      if (!hits(b, all)) continue;
      const part = { x0: Math.max(b.x0, all.x0), y0: Math.max(b.y0, all.y0), x1: Math.min(b.x1, all.x1), y1: Math.min(b.y1, all.y1) };
      const quick = !!on && !!box && guests.goesOn(id, box, added) && !inks.some(i => !i.rec.show && hits(i.box, part));
      this.renew(part, inks, quick ? t => [() => guests.over(t, on, added!)] : undefined);
    }
    this.schedule();
  }
  protected override pen(down: boolean) { super.pen(down); this.guests?.pen(down); }

  /** Writes the names above the slides, and says which of them are gone. */
  private tagAll() {
    const { guests } = this, left = new Set(this.tagged.keys());
    if (!guests) return;
    for (const ink of this.boxes) {
      const { id } = ink.rec, text = guests.nameOf(ink), b = pictureBox(ink.rec);
      if (!text) continue;
      left.delete(id);
      let tag = this.tagged.get(id);
      if (!tag) { const el = document.createElement('span'); this.tagged.set(id, tag = { el, text: '' }); this.tags.append(el); }
      if (tag.text !== text) { tag.text = text; tag.el.textContent = text; tag.el.classList.toggle('gone', guests.isGone(ink)); }
      const at = `--x:${b.x0};--y:${b.y0};--w:${b.x1 - b.x0}`;
      if (tag.el.dataset.at !== at) { tag.el.dataset.at = at; tag.el.style.cssText = at; }
    }
    for (const id of left) { this.tagged.get(id)!.el.remove(); this.tagged.delete(id); }
  }
  /** The slide or card whose name is at this place on the screen. */
  private tagAt(p: Point) {
    if (this.tags.hidden || !this.tagged.size) return undefined;
    const at = this.toPage(this.v)(p), more = 8 / this.S;
    return this.boxes.findLast(({ rec }) => {
      const tag = this.tagged.get(rec.id), b = pictureBox(rec);
      return !!tag && at.x > b.x0 - more && at.x < b.x0 + tag.el.offsetWidth / this.S + more && at.y < b.y0 && at.y > b.y0 - tag.el.offsetHeight / this.S - more;
    });
  }
  /** Where a page is on the board, when it is there. */
  boxOf(page: string): Box | undefined { return this.boxes.find(i => pageOf(i.rec)?.page === page)?.box; }
  private boxAt(p: Point) { const { x, y } = this.toPage(this.v)(p); return this.boxes.findLast(({ rec }) => { const b = pictureBox(rec); return x > b.x0 && x < b.x1 && y > b.y0 && y < b.y1; }); }
  /** A slide as a page that can be written on. It stays the same object until the slide moves or changes. */
  private slideView(on: OnBoard): PageView {
    const { ink, page, k, doc, area } = on, { S, v } = this, x = on.x * S, y = on.y * S, old = this.slideViews.get(ink.rec.id);
    if (old && old.page === page && old.doc === doc && old.x === x && old.y === y && old.k === k) return old;
    const made: PageView = { page, doc, k, x, y, part: area, slide: ink, el: v.el, marks: v.marks, strips: [], canvas: null, res: 0, top: 0, mid: 0, version: 1, drawn: 0, from: 0, to: 0 };
    this.slideViews.set(ink.rec.id, made);
    return made;
  }
  /** The slide at this place on the screen, when it can be written on. */
  private slideAt(p: Point) { const box = this.out() ? undefined : this.boxAt(p), on = box && this.guests!.on(box); return on ? this.slideView(on) : undefined; }
  /** How far something on the screen sticks out of a slide. */
  private outside({ slide }: PageView, b: Box) {
    const { x0, y0, x1, y1 } = pictureBox(slide!.rec), { S, view: { tx, ty } } = this;
    return Math.max(tx + x0 * S - b.x0, ty + y0 * S - b.y0, b.x1 - tx - x1 * S, b.y1 - ty - y1 * S);
  }
  private use(v: PageView) { if (v.slide) this.used = v.slide.rec.id; return v; }
  protected override viewOf(page: string) {
    if (page === this.v.page.id) return this.v;
    const all = this.boxes.filter(i => pageOf(i.rec)?.page === page), on = this.guests?.on(all.find(i => i.rec.id === this.used) ?? all[0]);
    return on ? this.slideView(on) : undefined;
  }
  protected override thingsOn(v: PageView) { return v.doc ? v.doc.ink(v.page.id) ?? [] : super.thingsOn(v); }
  protected override fields() {
    if (this.out() || !this.boxes.length) return this.views;
    const seen = this.seen();
    return [this.v, ...this.boxes.flatMap(i => { const on = hits(i.box, seen) && this.guests!.on(i); return on ? [this.slideView(on)] : []; })];
  }
  protected override homeOf(v: PageView, start: Point, box?: Box) { const on = this.slideAt(start); return on && (!box || this.outside(on, box) < SLIP) ? this.use(on) : v; }
  /** Ink from a slide that is let go beside it goes to the board. What is on the board stays there, also over a slide. */
  protected override dropOn(v: PageView, b: Box) {
    if (!v.doc) return v;
    const on = this.slideAt({ x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2 });
    return on && on.slide === v.slide ? v : on ? this.use(on) : this.v;
  }
  protected override pick(v: PageView, points: Point[], tap: boolean) {
    const name = tap ? this.tagAt(points[0]) : undefined;
    if (name) return canPick(name.rec) ? [name] : [];
    const on = this.slideAt(points[0]);
    if (!on || points.some(p => this.outside(on, { x0: p.x, y0: p.y, x1: p.x, y1: p.y }) > 0)) return super.pick(v, points, tap);
    const own = pickedBy(this.thingsOn(on), points.map(this.toPage(on)), tap, 9 / this.unit(on));
    if (own.length) { this.use(on); return own; }
    const over = pickedBy(this.thingsOn(v).filter(i => !i.rec.show), points.map(this.toPage(v)), tap, 9 / this.S);
    return over.length || !tap || !canPick(on.slide!.rec) ? over : [on.slide!];
  }
  protected override linked(v: PageView) { return v.doc || !this.boxes.length ? super.linked(v) : linksOf(this.doc.ink(v.page.id) ?? [], i => i.rec.show ? NO_LINK : i); }
  /** On the board: tape and links, the names of slides, cards, and what is on a slide. Far out a tap goes into a place instead. */
  protected override under(v: PageView, p: Point, links: boolean, tool?: Tool) {
    if (this.out()) return null;
    const mine = super.under(v, p, links, tool);
    if (mine || v.doc || !this.boxes.length) return mine;
    const box = this.tagAt(p) ?? this.boxAt(p);
    if (!box) return null;
    if (box === this.tagAt(p) || box.rec.show === 'card') return tool === 'lasso' || tool === 'laser' ? null : { link: this.guests!.linkOf(box) };
    const on = this.guests!.on(box);
    return on && super.under(this.slideView(on), p, links, tool);
  }
  protected override drawHeld(t: Target, ink: Ink, paper: PaperColor) { if (!ink.rec.show || !this.guests?.drag(t, ink)) super.drawHeld(t, ink, paper); }

  /** Puts slides or cards on the board, in rows and chosen: in the middle of the screen, or further down when something is there already. */
  addBoxes(recs: StrokeRec[]) {
    const { v } = this, n = recs.length, wide = Math.max(...recs.map(r => pictureBox(r).x1)), least = this.home * OUT * 1.1;   // still big enough to read
    const cols = Math.max(1, Math.min(n < 5 ? n : Math.ceil(Math.sqrt(n * 1.4)), Math.floor(((this.W - this.panel - 112) / least + 40) / (wide + 40)))), made: Ink[] = [];
    for (let i = 0, y = 0; i < n; i += cols) {
      let x = 0, tall = 0;
      for (const r of recs.slice(i, i + cols)) { const b = pictureBox(r), w = b.x1 - b.x0, h = b.y1 - b.y0; made.push(new Ink({ ...r, page: v.page.id, order: this.doc.nextOrder(), pts: Float32Array.from([x, y, 0, x + w, y + h, 0]) })); x += w + 40; tall = Math.max(tall, h); }
      y += tall + 60;
    }
    if (!n) return;
    const { x1: w, y1: h } = made.map(i => i.box).reduce(join), mid = this.middle(), x = mid.x - w / 2 - this.panel / 2 / this.view.s, there = this.thingsOn(v);
    let y = mid.y - h / 2;
    for (let on = there; on.length;) { const room = { x0: x - 20, y0: y - 40, x1: x + w + 20, y1: y + h + 20 }; on = there.filter(i => hits(i.box, room)); if (on.length) y = Math.max(...on.map(i => i.box.y1)) + 60; }
    this.place(made, v.page.id, x, y);
    const box = { x0: x, y0: y - 20, x1: x + w, y1: y + h }, seen = this.seen(), fit = this.fitView(box);
    if (this.out() || box.x0 < seen.x0 || box.y0 < seen.y0 || box.x1 > seen.x1 || box.y1 > seen.y1) this.jump(fit.s < least ? this.placeView({ box }, undefined, least) : fit);
  }

  // What is written on a slide is saved in its notebook. Undo on the board undoes it too, wherever it was made.
  protected override change(removed: Ink[], added: Ink[]) { this.each(removed, added, (doc, gone, put, key) => { if (!key) { doc.change(gone, put); return; } doc.swap(gone, put); doc.commit(gone, put, key); }); }
  protected override commit(removed: Ink[], added: Ink[]) { this.each(removed, added, (doc, gone, put, key) => doc.commit(gone, put, key)); }
  private each(removed: Ink[], added: Ink[], f: (doc: Notebook, gone: Ink[], put: Ink[], key?: string) => void) {
    const home = this.v.page.id, on = (page: string) => (i: Ink) => i.rec.page === page;
    this.doc.together(() => {
      for (const page of new Set([...removed, ...added].map(i => i.rec.page))) {
        const gone = removed.filter(on(page)), put = added.filter(on(page)), v = page === home ? null : this.viewOf(page);
        if (page === home) { f(this.doc, gone, put); continue; }
        const doc = v?.doc, key = newId(), change: BookChange = { book: doc?.id ?? '', page, key, removed: gone.map(i => i.rec), added: put.map(i => i.rec) };
        if (!doc) { perform(change); continue; }
        f(doc, gone, put, key);
        const b = [...gone, ...put].map(i => i.box).reduce(join), k = v.k!, x = v.x / this.S, y = v.y / this.S;
        this.doc.remember({ at: { page: home, box: { x0: x + b.x0 * k, y0: y + b.y0 * k, x1: x + b.x1 * k, y1: y + b.y1 * k } }, undo: () => perform({ ...change, back: true }), redo: () => perform(change) });
      }
    });
  }

  /* ---------- finding the way ---------- */
  private middle({ s, tx, ty } = this.view): Middle { return { x: (this.W / 2 - tx) / s, y: (this.H / 2 - ty) / s, s }; }
  private viewAt({ x, y, s }: Middle): View { return { s, tx: this.W / 2 - x * s, ty: this.H / 2 - y * s }; }
  /** The same, in the middle of what the list of places leaves free. */
  private viewFor(at: Middle): View { const v = this.viewAt(at); v.tx -= this.panel / 2; return v; }
  private put(to: View) { this.stopMotion(); this.view = { ...to }; this.S = to.s; this.layout(); this.apply(); }
  override position() {
    const { x, y, s } = this.middle(this.aim ?? this.view), r = (n: number) => Math.round(n * 1000) / 1000;
    return { page: this.v.page.id, offset: 0, x: r(x), y: r(y), s, ...(this.sizes.length && { sizes: this.sizes.map(r) }), ...(this.lock && { lock: this.lock }) };
  }
  protected override goBack(at: Spot | null) {
    const s = Math.max(1e-4, Math.min(MAX_SCALE, at?.box ? this.home : at?.s ?? this.home));
    this.view = at?.box ? this.placeView({ box: at.box }, undefined, s) : this.viewAt({ x: at?.x ?? NEW.x, y: at?.y ?? NEW.y, s });
    this.S = s;
    this.layout();
  }
  override goTo() {}
  /** Shows all of this, or as much as fits at the size you write at. */
  private fitView(b: Box, pad = 56): View {
    const s = Math.min(this.home, (this.W - this.panel - 2 * pad) / Math.max(1, b.x1 - b.x0), (this.H - 2 * pad) / Math.max(1, b.y1 - b.y0));
    return this.viewFor({ x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2, s: Math.max(1e-4, s) });
  }
  /** At the size you write at: a place that fits is in the middle, of a bigger one you see its beginning, or the part around `on`. */
  private placeView({ box: b }: Pick<Place, 'box'>, on?: Point, s = this.home): View {
    const w = (this.W - this.panel) / s, h = this.H / s, pad = 40 / s;
    const along = (a: number, z: number, room: number, at?: number) => z - a + 2 * pad <= room ? (a + z) / 2 : Math.max(a - pad + room / 2, Math.min(z + pad - room / 2, at ?? -Infinity));
    return this.viewFor({ x: along(b.x0, b.x1, w, on?.x), y: along(b.y0, b.y1, h, on?.y), s });
  }
  /** Where something was written last. */
  private lastView(): View { const p = this.found.find(p => !p.stray) ?? this.found[0]; return p ? this.placeView(p, { x: (p.at.x0 + p.at.x1) / 2, y: (p.at.y0 + p.at.y1) / 2 }) : this.viewAt({ ...NEW, s: this.home }); }
  /** The places on the board, the newest first, and stray marks at the end. */
  allPlaces(): Place[] { if (this.ready) this.found = this.places.find(this.doc.ink(this.v.page.id) ?? [], this.doc.typed(this.v.page.id)); return this.found; }
  private groupsOn(places: Place[]) {
    if (this.grouped.of !== places) { const real = places.filter(p => !p.stray); this.grouped = { of: places, groups: groupsOf(real.length ? real : places) }; }
    return this.grouped.groups;
  }
  /** The groups of places, the newest first. */
  get groups() { return this.groupsOn(this.found); }
  private jump(to: View) {
    this.all = false;
    const from = this.middle(this.aim ?? this.view), last = this.trail[this.trail.length - 1];
    if (!last || !near(from, last)) this.trail.push(from);
    if (this.trail.length > 40) this.trail.shift();
    this.fly(to);
  }
  goToPlace(p: Place, on?: Point) { this.jump(this.placeView(p, on)); }
  /** The strokes of a place that has nothing else near it. */
  inksOf({ box }: Place) { return (this.doc.ink(this.v.page.id) ?? []).filter(i => i.box.x0 >= box.x0 && i.box.x1 <= box.x1 && i.box.y0 >= box.y0 && i.box.y1 <= box.y1); }
  /** Shows all of a group, or goes into it when there is only one place in it. */
  goToGroup(g: Group) { if (g.places.length < 2) this.goToPlace(g.places[0]); else { const to = this.fitView(g.box); this.jump(to); this.wholeAt = this.middle(to); this.report(); } }
  toGroup(id: string) { this.allPlaces(); const g = this.groups.find(g => g.id === id); if (g) this.goToGroup(g); }
  toPlace(id: string) { const p = this.allPlaces().find(p => p.id === id); if (p) this.goToPlace(p); }
  /** The place that this belongs to, for a window on a typed page. */
  windowOn(box: Box): Win | null { const p = placeIn(this.allPlaces(), box); return p && { book: this.doc.id, page: this.v.page.id, area: roomAround(p.box), place: p.first }; }
  toWriting() { this.allPlaces(); this.jump(this.lastView()); }
  /** The whole board, and with another tap back to where you were. With more groups: first the one you are in, then all of them, and then back. */
  toggleWhole() {
    this.allPlaces();
    if (this.all) { this.all = false; if (this.isWhole) this.goBackOne(); else this.report(); return; }
    if (this.groups.length > 1) {
      const seen = this.seen(this.aim ?? this.view), g = this.isWhole ? null : groupAt(this.groups, seen);
      if (g && (g.box.x0 < seen.x0 || g.box.y0 < seen.y0 || g.box.x1 > seen.x1 - this.panel / this.view.s || g.box.y1 > seen.y1)) {
        const to = this.fitView(g.box);
        this.jump(to); this.wholeAt = this.middle(to);
      } else this.all = true;
      this.report();
      return;
    }
    if (this.isWhole) { this.goBackOne(); return; }
    const b = wholeOf(this.found), to = b ? this.fitView(b) : this.viewAt({ ...NEW, s: this.home });
    this.jump(to);
    this.wholeAt = this.middle(to);
    this.report();
  }
  private get isWhole() { return !!this.wholeAt && near(this.middle(this.aim ?? this.view), this.wholeAt); }
  /** One step back from the last jump. */
  goBackOne() { const now = this.middle(this.aim ?? this.view); let p = this.trail.pop(); while (p && near(p, now)) p = this.trail.pop(); this.wholeAt = null; this.all = false; if (p) this.fly(this.viewAt(p)); else this.report(); }
  private scaled(s: number): View { const { x, y } = this.middle(); return this.viewAt({ x, y, s }); }
  /** Back to the size you write at. */
  override fit() { this.glide(this.scaled(this.home)); }
  get locked() { return !!this.lock; }
  /** Locked, two fingers only move the board. The size is the one on the screen, or the one you write at when that is far away. */
  set locked(on: boolean) { this.lock = on ? this.out() ? this.home : this.view.s : 0; this.report(); }
  protected override zoomed(from: View, scale: number, x: number, y: number): View { return super.zoomed(from, this.lock && Math.abs(from.s / this.lock - 1) < SAME ? from.s : scale, x, y); }
  override jumpTo(at: Spot) { if (at.x === undefined && !at.box) return; this.shows = true; super.jumpTo(at); }
  /** Brings something into view if it is off the screen, for undo, redo and words that were found. */
  override reveal(at?: { page: string; box?: Box }, edge = 24) {
    if (!at?.box || at.page !== this.v.page.id) return;
    const { box: b } = at, words = edge > 24, s = words && this.out() ? this.home : this.view.s, seen = this.seen(this.view, -edge);
    if (s === this.view.s && hits(b, seen)) return;
    this.jump(this.viewAt({ x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2, s }));
  }
  override key(k: string) {
    if (k === ' ') { if (this.tabbed && document.activeElement?.matches('button, a')) return false; this.space = true; this.host.classList.add('hand'); return true; }
    if (k === 'home') { this.toggleWhole(); return true; }
    const page = k.startsWith('page'), way = { arrowdown: [0, 1], arrowup: [0, -1], arrowleft: [-1, 0], arrowright: [1, 0], pagedown: [0, 1], pageup: [0, -1] }[k];
    if (!way) return false;
    const by = page ? this.H * 0.86 : 90, from = this.aim ?? this.view;
    this.glide({ s: from.s, tx: from.tx - way[0] * by, ty: from.ty - way[1] * by });
    return true;
  }
  /** Drags the board with the mouse. */
  private pull(e: PointerEvent) {
    const from = { ...this.view }, go = (m: PointerEvent) => { if (m.pointerId !== e.pointerId) return; this.view = { s: from.s, tx: from.tx + m.clientX - e.clientX, ty: from.ty + m.clientY - e.clientY }; this.follow(); };
    const end = (m: PointerEvent) => { if (m.pointerId !== e.pointerId) return; removeEventListener('pointermove', go); removeEventListener('pointerup', end); removeEventListener('pointercancel', end); this.host.classList.remove('holds'); this.rest(); };
    this.stopMotion(); from.tx = this.view.tx; from.ty = this.view.ty;
    this.host.classList.add('holds');
    addEventListener('pointermove', go); addEventListener('pointerup', end); addEventListener('pointercancel', end);
  }

  protected override stopMotion() { super.stopMotion(); this.aim = null; this.flying = false; }
  protected override glide(to: View) { const end = { ...to }; this.keepIn(end); super.glide(end); this.aim = end; }
  protected override rest() {
    this.aim = null; this.flying = false;
    const off = Math.abs(this.view.s / this.home - 1);
    if (off > 1e-6 && off < SAME) { this.glide(this.scaled(this.home)); return; }
    this.settle();
    this.schedule();
  }
  /** Goes to another part of the board. Over a long way it zooms out and in again, so that you see where you go. */
  private fly(to: View) {
    this.stopMotion();
    const end = { ...to };
    this.keepIn(end);
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { this.view = end; this.apply(); this.rest(); return; }
    const a = this.middle(), b = this.middle(end), path = flight(a, b, this.W), ms = Math.max(240, Math.min(800, path.long * 260)), began = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, Math.max(0, (now - began) / ms)), e = t < 0.5 ? 2 * t * t : 1 - 2 * (1 - t) ** 2;
      if (t === 1) { this.view = { ...end }; this.flying = false; this.aim = null; this.motion = 0; this.apply(); this.rest(); return; }
      this.view = this.viewAt(path.at(e));
      this.apply();
      this.motion = requestAnimationFrame(step);
    };
    this.aim = end; this.flying = true;
    this.motion = requestAnimationFrame(step);
  }

  protected override report() {
    const { s } = this.view, seen = this.seen();
    this.say({
      page: 0, pages: 1, scale: Math.round(s / this.fitScale() * 100) / 100, fit: false,
      board: {
        off: Math.abs((this.aim ?? this.view).s / this.home - 1) > SAME, whole: this.all || (this.isWhole && this.groups.length < 2), group: this.isWhole && this.groups.length > 1, all: this.all, back: this.trail.length > 0, locked: this.locked,
        lost: this.lost && !this.all ? arrows<Place | Group>(this.lost, { ...seen, x1: seen.x1 - this.panel / s }, s, { x: 70, top: 46, bottom: 144 }).map(({ to, screens, x, y, turn }) => ({ id: to.id, group: 'places' in to, name: to.name, screens, x: Math.round(x), y: Math.round(y), turn: Math.round(turn * 100) / 100 })) : null,
      },
    });
  }
  /** What is done once nothing moves: looking for places, and whether anything is on the screen. */
  private later() {
    clearTimeout(this.calmTimer); clearTimeout(this.lostTimer);
    if (!this.ready) return;
    const busy = () => !!this.live || !!this.motion || !!this.gesture?.moved;
    this.calmTimer = window.setTimeout(() => { if (busy()) { this.later(); return; } this.allPlaces(); this.placeNames(); this.report(); this.watch?.(); }, this.out() || this.watch ? 250 : 2500);
    this.lostTimer = window.setTimeout(() => {
      this.looked = true;
      if (busy() || this.selected || this.typed?.typing) return;
      const seen = this.seen(), { id } = this.v.page;
      if (this.doc.ink(id)?.some(i => hits(i.box, seen)) || this.doc.typed(id).some(i => hits(i.box, seen))) return;
      this.allPlaces();
      const { groups } = this, { x, y } = this.middle(), inside = groups.find(g => hits(g.box, { x0: x, y0: y, x1: x, y1: y })) ?? (groups.length === 1 ? groups[0] : null);
      this.lost = inside ? inside.places : groups.length ? groups : null;   // in a gap of a group its places are what you look for
      this.report();
    }, this.looked ? LOST_MS : 150);   // opened where nothing is: the way back is there at once
  }

  /* ---------- from far away ---------- */
  /** Makes the names of the places, for when you are far out. */
  private nameAll() {
    if (this.named === this.found) return;
    const real = this.found.some(p => !p.stray), all = real ? this.groups.flatMap((g): Pick<Name, 'to' | 'group' | 'of'>[] => [...g.places.length > 1 ? [{ to: g, group: true, of: g }] : [], ...g.places.map(p => ({ to: p, group: false, of: g }))]) : [];
    this.names = []; this.named = this.found;
    if (!all.length) { this.labels.replaceChildren(); return; }
    const most = Math.max(...all.map(n => n.to.count));
    this.labels.replaceChildren(...all.map(n => {
      const { to } = n;
      const el = document.createElement('div');
      el.className = 'place-name';
      if (to.name) el.append(Object.assign(document.createElement('b'), { textContent: to.name }));
      el.style.fontSize = `${Math.round(14 + 6 * Math.sqrt(to.count / most))}px`;
      this.names.push({ ...n, el, w: 0, h: 0, box: null });
      return el;
    }));
    for (const n of this.names) if (n.to.name) { const b = n.el.firstElementChild as HTMLElement; n.w = b.offsetWidth; n.h = b.offsetHeight; }
    this.names.sort((a, b) => b.to.count - a.to.count);
  }
  /** Names go above their places. A group that is small on the screen only has its own name. Where two would cover each other, the place with more on it keeps its name. A place too small for a finger gets a ring. */
  private placeNames() {
    const on = this.out();
    this.labels.hidden = !on; this.tags.hidden = on || this.view.s < 0.55;
    if (!on) return;
    this.nameAll();
    const { s, tx, ty } = this.view, taken: Box[] = [];
    for (const n of this.names) {
      const g = n.of, tight = g.places.length > 1 && Math.max(g.box.x1 - g.box.x0, g.box.y1 - g.box.y0) * s < TIGHT, on = n.group ? tight || !!g.titled : !tight;
      if (n.el.hidden === on) n.el.hidden = !on;
      if (!on) { n.box = null; continue; }
      const { box: b } = n.to, cx = tx + (b.x0 + b.x1) / 2 * s, cy = ty + (b.y0 + b.y1) / 2 * s, w = (b.x1 - b.x0) * s, h = (b.y1 - b.y0) * s, small = w < TOUCH && h < TOUCH, top = small ? cy - TOUCH / 2 : cy - h / 2;
      const at = { x0: cx - n.w / 2 - 3, x1: cx + n.w / 2 + 3, y0: top - n.h - 5, y1: top - 2 }, seen = cx > -200 && cx < this.W + 200 && cy > -this.H && cy < this.H * 2;
      const free = !!n.w && seen && (s * n.to.size! < READ || (tight && !g.titled)) && !taken.some(t => hits(t, at));
      n.box = { x0: Math.min(cx - Math.max(w, TOUCH) / 2, free ? at.x0 : Infinity), x1: Math.max(cx + Math.max(w, TOUCH) / 2, free ? at.x1 : -Infinity), y0: free ? at.y0 : top, y1: Math.max(cy + h / 2, cy + TOUCH / 2) };
      if (free) taken.push(at);
      n.el.classList.toggle('small', small); n.el.classList.toggle('mute', !free);
      n.el.style.transform = `translate(${cx}px, ${small ? cy : top}px)`;
    }
  }
  /** Far out a tap goes into a place, and never types. */
  protected override tapAt(p: Point, mouse: boolean) {
    if (!this.out() || this.live || this.selected || this.hushed || this.taps.busy) { super.tapAt(p, mouse); return; }
    this.typed?.leave();
    let best: Name | null = null, least = 24;
    for (const n of this.names) {
      const b = n.box;
      if (!b || (n.group && Math.max(n.to.box.x1 - n.to.box.x0, n.to.box.y1 - n.to.box.y0) * this.view.s >= TIGHT)) continue;   // of a big group you mean the place
      const off = Math.hypot(Math.max(b.x0 - p.x, 0, p.x - b.x1), Math.max(b.y0 - p.y, 0, p.y - b.y1));
      if (off < least || (off === 0 && least === 0 && n.to.count < best!.to.count)) { best = n; least = off; }
    }
    if (best) { if (best.group) this.goToGroup(best.of); else this.goToPlace(best.to as Place, this.toPage(this.v)(p)); }
  }
}

/** The way from one view to another that is smoothest to look at, after Van Wijk and Nuij: over a long way it zooms out first. `long` says how much there is to see on it. */
export function flight(a: Middle, b: Middle, W: number): { at: (t: number) => Middle; long: number } {
  const R = 1.35, w0 = W / a.s, w1 = W / b.s, dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
  if (d < 1e-6 * w0 || d * a.s < 1) {
    const all = Math.log(w1 / w0) / R;
    return { long: Math.abs(all), at: t => ({ x: a.x + dx * t, y: a.y + dy * t, s: W / (w0 * Math.exp(R * all * t)) }) };
  }
  const r0 = -Math.asinh((w1 * w1 - w0 * w0 + R ** 4 * d * d) / (2 * w0 * R * R * d)), r1 = -Math.asinh((w1 * w1 - w0 * w0 - R ** 4 * d * d) / (2 * w1 * R * R * d)), long = (r1 - r0) / R;
  return {
    long,
    at: t => {
      const u = Math.min(1, Math.max(0, w0 / (R * R * d) * (Math.cosh(r0) * Math.tanh(R * long * t + r0) - Math.sinh(r0))));
      return { x: a.x + dx * u, y: a.y + dy * u, s: W * Math.cosh(R * long * t + r0) / (w0 * Math.cosh(r0)) };
    },
  };
}
