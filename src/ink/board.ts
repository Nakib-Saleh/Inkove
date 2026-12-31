// A whiteboard: the writing surface of a notebook, without edges. Loaded when one is opened.
//
// The pen, the eraser, the lasso and the fingers are those of `Surface`. What is different is how it is drawn and how you find
// your way. It is drawn in squares, only those on the screen and just around it, centre first and a little in every frame. Under
// them lies a coarse picture of the whole board that is always there, so moving and zooming never show an empty screen where
// something is written. And under that lies the paper, with dots that adapt to the zoom.
//
// Positions on a board can be millions of points away from its zero point. So on the screen everything is placed from an
// `origin` that stays nearby, which keeps the numbers small and the lines sharp.
import type { InkChange, Notebook } from '../data/notebook';
import { BOARD_END } from '../data/types';
import { keepPicture, savedPicture, worthSeeing } from './board-picture';
import { drawGround, dotsAt, farPicture, farTarget, inkSteps, paintBoard, type FarPicture } from './board-draw';
import { gapOf, goesOnTop, type Target } from './draw';
import type { Ink } from './ink';
import { linksOf, signLinks } from './links';
import { arrows, Places, wholeOf, type Place } from './places';
import { hits, join, type Box } from './stroke';
import { free, keep, MAX_SCALE, Surface, timings, type PageView, type Point, type Spot, type SurfaceState, type View } from './surface';
import { pixelOf } from './take';
import { tapesOf } from './tape';

const SIDE = 512, MOST = 26;                // how wide a square is on the screen, and how many are kept
const AHEAD = 200, STAY = 320;              // squares this near the screen are drawn, and kept
const NEW = { x: 397, y: 561 };             // the middle of the page that an older version of the app shows
const OUT = 0.5;                            // below this part of the size you write at, a tap goes into a place, and the pen gets thicker
const SAME = 0.04;                          // sizes that differ less than this are the same
const LOST_MS = 1000;                       // how long the screen is empty and still before the arrows come
const READ = 13;                            // a name is not repeated while its own letters are this big on the screen
const TOUCH = 44;                           // a place is never smaller than this to a finger

interface Tile { key: string; canvas: HTMLCanvasElement; s: number; i: number; j: number; area: Box; stale: boolean }
/** A square, or the coarse picture, that is being drawn in small steps. */
interface Work { key: string; area: Box | null; t: Target; steps: (() => void)[]; at: number; done: () => void; drop: () => void }
interface Middle { x: number; y: number; s: number }
interface Name { place: Place; el: HTMLElement; w: number; h: number; box?: Box }

const mod = (a: number, b: number) => ((a % b) + b) % b;
const near = (a: Middle, b: Middle) => Math.abs(a.s / b.s - 1) < 0.002 && Math.hypot(a.x - b.x, a.y - b.y) * a.s < 2;

export class Board extends Surface {
  override readonly endless = true;
  private places = new Places();
  /** The places as they were looked up last. Looking takes a moment on a full board, so it is done when the pen rests. */
  private found: Place[] = [];
  private tiles = new Map<string, Tile>();
  private spare: HTMLCanvasElement[] = [];
  private layer = document.createElement('div');
  private ground = document.createElement('canvas'); private groundKey = '';
  private labels = document.createElement('div'); private names: Name[] = []; private named: Place[] | null = null;   // the places that have their names there
  private origin: Point = { x: 0, y: 0 };
  private seenThrough = true;                     // the squares don't cover the whole screen
  private side = 0;                         // of a square, in canvas pixels
  private far: FarPicture | null = null; private farDue = true;
  private work: Work | null = null;
  /** All that is written, and room to begin. It never gets smaller while the board is open, so that erasing moves nothing. */
  private reach: Box | null = null;
  private ready = false;
  private shows = false;                    // where to begin is known
  private sizes: number[] = []; private lock = 0;
  /** Where a movement goes, so that the squares there are drawn before it arrives. */
  private aim: View | null = null;
  private flying = false;
  private trail: Middle[] = [];
  private wholeAt: Middle | null = null;
  private lost: Place[] | null = null; private lostTimer = 0; private calmTimer = 0; private wakeTimer = 0;
  private changed = false;                  // since the picture was saved
  private space = false; private tabbed = false;   // the space bar is held; and a button was reached with Tab, so that the space bar is for that
  /** Hears, once everything is still, that the places or the part on the screen may have changed. */
  watch: (() => void) | null = null;
  get isReady() { return this.ready; }
  /** How much of the screen the list of places covers, on the right. */
  panel = 0;
  /** The coarse picture of the whole board. */
  get picture() { return this.far; }
  get window() { return this.seen(this.aim ?? this.view); }

  constructor(host: HTMLElement, doc: Notebook, tell: (s: SurfaceState) => void, start?: Spot | null) { super(host, doc, tell); this.begins(start ?? null); }
  protected override begins(start: Spot | null) {
    const { host, world, doc } = this;
    host.classList.add('endless');
    this.ground.className = 'ground'; host.prepend(this.ground);
    this.layer.className = 'tiles'; world.prepend(this.layer);
    this.end.remove();
    this.labels.className = 'place-names'; world.after(this.labels);
    this.sizes = start?.sizes?.filter(s => s > 0).slice(-40) ?? []; this.lock = start?.lock ?? 0;
    this.measure();
    this.buildPages();
    let { id } = this.v.page;
    this.shows = start?.x !== undefined;
    this.goBack(start);
    this.apply();
    const typed = (pages: Set<string>) => { if (pages.has(id) && this.ready) { this.places.changed(); this.changed = true; for (const i of doc.typed(id)) this.reach = join(this.reach!, i.box); this.later(); } };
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
      this.showFar(p); if (!this.shows) this.put(this.fitView(p.area));
      await new Promise<void>(done => { setTimeout(done, 60); requestAnimationFrame(() => setTimeout(done)); });
    }
    try { await Promise.all([this.doc.load(id), this.doc.typedReady]); } catch (error) { console.error(error); return; }
    const inks = this.doc.ink(id);
    if (this.raf === -1 || !inks) return;
    for (const i of inks) this.places.add(i);
    this.found = this.places.find(inks, this.doc.typed(id));
    this.ready = true;
    const { x, y } = this.shows ? this.middle() : NEW, all = this.found.map(p => p.box);
    this.reach = [...all, { x0: x, y0: y, x1: x, y1: y }].reduce(join);
    if (!this.shows) { this.shows = true; if (this.found.length) this.put(this.lastView()); }
    this.sign(this.v);
    this.apply();
    this.watch?.();
  }

  override destroy() {
    this.save();
    clearTimeout(this.lostTimer); clearTimeout(this.calmTimer); clearTimeout(this.wakeTimer);
    super.destroy();
    this.host.classList.remove('endless', 'hand');
    this.dropWork();
    for (const t of this.tiles.values()) free(t.canvas);
    for (const c of [...this.spare, this.ground]) free(c);
    if (this.far) free(this.far.canvas);
    this.tiles.clear(); this.spare = []; this.far = null;
  }

  /* ---------- size and layout ---------- */
  private get v() { return this.views[0]; }
  protected override measure() {
    const was = this.dpr;
    super.measure();
    const { ground, dpr } = this;
    if (dpr !== was || !this.side) { this.side = Math.round(SIDE * dpr); this.dropWork(); for (const t of [...this.tiles.values()]) this.dropTile(t, false); this.spare.forEach(free); this.spare = []; }
    ground.width = Math.round((this.W + 210) * dpr); ground.height = Math.round((this.H + 210) * dpr);
    ground.style.width = `${ground.width / dpr}px`; ground.style.height = `${ground.height / dpr}px`;
    this.groundKey = '';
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
  protected override get minScale() { const b = wholeOf(this.found) ?? this.reach; return Math.min(this.home * OUT * 0.8, b ? this.fitView(b).s * 0.8 : 1); }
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
    this.groundKey = '';
  }
  protected override rebuild(gathered = false) {
    const [first] = this.doc.pages, old = this.v.page, page = gathered ? first : this.doc.page(old.id) ?? first;
    if (!page || page === old) return;
    this.buildPages(page);
    if (page.paper !== old.paper) this.repaint(this.v, null);
    this.layout(); this.apply();
  }
  protected override layout() {
    const { S, v } = this, { style } = v.el;
    this.world.style.setProperty('--s', `${S}`);
    style.width = `${v.page.w * S}px`; style.height = `${v.page.h * S}px`;
    this.anchor();
  }
  /** Puts everything near the zero point of the world again. */
  private anchor() {
    this.origin = { x: -this.snap(this.view.tx), y: -this.snap(this.view.ty) };
    this.v.el.style.left = `${-this.origin.x}px`; this.v.el.style.top = `${-this.origin.y}px`;
    for (const t of this.tiles.values()) this.placeTile(t);
    this.placeFar();
  }
  private placeTile({ canvas: { style }, s, i, j }: Tile) {
    const k = this.S / s / this.dpr, { side, origin } = this;
    style.left = `${(i * side - 1) * k - origin.x}px`; style.top = `${(j * side - 1) * k - origin.y}px`;
    style.width = style.height = `${(side + 2) * k}px`;
  }
  private placeFar() {
    const { far, S, origin } = this;
    if (!far) return;
    const { style } = far.canvas;
    style.left = `${far.area.x0 * S - origin.x}px`; style.top = `${far.area.y0 * S - origin.y}px`;
    style.width = `${far.canvas.width / far.res * S}px`; style.height = `${far.canvas.height / far.res * S}px`;
  }
  private showFar(p: FarPicture) {
    if (this.far) { this.far.canvas.remove(); free(this.far.canvas); }
    this.far = p; p.canvas.className = 'far'; p.canvas.style.visibility = this.seenThrough ? '' : 'hidden';
    this.placeFar(); this.world.prepend(p.canvas);
  }

  protected override apply() {
    const v = this.view;
    if (!this.flying) this.keepIn(v);
    const k = v.s / this.S;
    if (k === 1) {
      v.tx = this.snap(v.tx); v.ty = this.snap(v.ty);
      if (Math.abs(v.tx + this.origin.x) > 8000 || Math.abs(v.ty + this.origin.y) > 8000) this.anchor();
    }
    this.world.style.transform = `translate3d(${v.tx + this.origin.x * k}px, ${v.ty + this.origin.y * k}px, 0)${k === 1 ? '' : ` scale(${k})`}`;
    this.fitting = false;
    this.quietSince = performance.now();
    this.lost = null;
    this.uncover(); this.placeGround(); this.placeNames(); this.placeFrame();
    this.typed?.moved();
    this.report();
    this.later();
    this.schedule();
  }
  /** The board ends one screen past the writing. */
  private keepIn(v: View) {
    const end = { x0: -BOARD_END, y0: -BOARD_END, x1: BOARD_END, y1: BOARD_END }, r = this.reach ?? end, { W, H } = this;
    v.tx = Math.max(-r.x1 * v.s, Math.min(W - r.x0 * v.s, v.tx));
    v.ty = Math.max(-r.y1 * v.s - this.hidden, Math.min(H - r.y0 * v.s, v.ty));
  }
  /** The part of the board that is on the screen, or within so many points of it. */
  private seen({ s, tx, ty } = this.view, more = 0): Box { return { x0: (-tx - more) / s, y0: (-ty - more) / s, x1: (this.W - tx + more) / s, y1: (this.H - ty + more) / s }; }
  protected override shown() { return this.views; }
  protected override pageAt(): PageView | undefined { return this.v; }

  /* ---------- drawing ---------- */
  /** The paper is only drawn again when the zoom changes. Otherwise it moves along, by less than its dots are apart. */
  private placeGround() {
    const { paper } = this.v.page, { s, tx, ty } = this.view, gap = gapOf(paper), key = `${s} ${paper.color} ${paper.pattern} ${gap}`;
    if (key !== this.groundKey && this.groundKey && this.covered()) return;
    const { ground, dpr } = this;
    if (key !== this.groundKey) {
      this.groundKey = key;
      const res = s * dpr, ctx = ground.getContext('2d', { alpha: false })!;
      ctx.setTransform(res, 0, 0, res, 0, 0);
      drawGround({ ctx, res, x: 0, y: 0 }, paper, { x0: 0, y0: 0, x1: ground.width / res, y1: ground.height / res }, s);
    }
    const d = dotsAt(gap || 1, s), wide = (d.some === 1 ? d.gap : d.gap * 4) * s;
    ground.style.transform = `translate3d(${mod(tx, wide) - wide}px, ${mod(ty, wide) - wide}px, 0)`;
  }
  /** The paper and the coarse picture are only shown while the squares leave something open: every layer costs time in every frame. */
  private uncover() {
    const open = !this.covered();
    if (open === this.seenThrough) return;
    this.seenThrough = open;
    const how = open ? '' : 'hidden';
    this.ground.style.visibility = how; if (this.far) this.far.canvas.style.visibility = how;
  }
  /** Whether squares cover the whole screen, sharp or not. */
  private covered() {
    const k = this.S / this.view.s, w = this.side / this.dpr, x = -this.view.tx * k, y = -this.view.ty * k;
    for (let i = Math.floor(x / w); i * w < x + this.W * k; i++) for (let j = Math.floor(y / w); j * w < y + this.H * k; j++) if (!this.tiles.has(`${this.S}:${i}:${j}`)) return false;
    return true;
  }
  /** The squares on the screen, or within so many points of it, the middle one first. */
  private around({ tx, ty }: View, more: number): [number, number][] {
    const w = this.side / this.dpr, out: [number, number][] = [], mx = (this.W / 2 - tx) / w - 0.5, my = (this.H / 2 - ty) / w - 0.5;
    for (let i = Math.floor((-tx - more) / w); i * w < this.W - tx + more; i++) for (let j = Math.floor((-ty - more) / w); j * w < this.H - ty + more; j++) out.push([i, j]);
    return out.sort((a, b) => Math.hypot(a[0] - mx, a[1] - my) - Math.hypot(b[0] - mx, b[1] - my));
  }
  private areaOf(s: number, i: number, j: number): Box { const k = 1 / (s * this.dpr), { side } = this; return { x0: (i * side - 1) * k, y0: (j * side - 1) * k, x1: ((i + 1) * side + 1) * k, y1: ((j + 1) * side + 1) * k }; }
  private targetFor(canvas: HTMLCanvasElement, s: number, i: number, j: number): Target { return { ctx: canvas.getContext('2d', { alpha: false })!, res: s * this.dpr, x: 1 - i * this.side, y: 1 - j * this.side }; }

  protected override pump() {
    const inks = this.doc.ink(this.v.page.id), moving = this.motion !== 0 || (this.gesture?.moved ?? false) || this.view.s !== this.S;
    if (this.typed?.show([this.v])) this.schedule();
    if (!inks || !this.ready) return;
    if (this.view.s !== this.S && !this.aim) {   // the fingers pause while they zoom: make it sharp
      if (performance.now() - this.quietSince > 120) { this.settle(); return; }
      this.wakeIn(130);
    }
    const until = performance.now() + (moving ? 4 : 9);
    for (;;) {
      const work = this.work ??= this.next(inks, moving);
      if (!work) break;
      const { t } = work, began = performance.now();
      while (work.at < work.steps.length && performance.now() < until) { t.ctx.setTransform(t.res, 0, 0, t.res, t.x, t.y); work.steps[work.at++](); }
      keep(timings.render, performance.now() - began, 500);
      if (work.at < work.steps.length) { this.schedule(); return; }
      this.work = null;
      work.done();
      if (performance.now() >= until) { this.schedule(); return; }
    }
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
    if (this.far && still < 300) { this.wakeIn(320 - still); return null; }
    return this.coarse(inks);
  }
  private square(s: number, i: number, j: number, inks: Ink[]): Work {
    const canvas = this.spare.pop() ?? Object.assign(document.createElement('canvas'), { className: 'tile', width: this.side + 2, height: this.side + 2 });
    const t = this.targetFor(canvas, s, i, j), area = this.areaOf(s, i, j), key = `${s}:${i}:${j}`, { paper } = this.v.page;
    return {
      key, area, t, at: 0, drop: () => this.keepSpare(canvas),
      steps: [() => drawGround(t, paper, area, s), ...inkSteps(t, inks.filter(k => hits(k.box, area) && !this.lifted?.has(k)), paper.color)],
      done: () => {
        const old = this.tiles.get(key), tile: Tile = { key, canvas, s, i, j, area, stale: false };
        this.tiles.delete(key); this.tiles.set(key, tile);
        this.placeTile(tile); this.layer.append(canvas);
        if (old) this.dropTile(old);
        this.uncover();
      },
    };
  }
  /** The coarse picture of the whole board. Stray marks very far away are left out: they would make all the rest tiny. */
  private coarse(inks: Ink[]): Work {
    const p = farPicture(worthSeeing(inks, this.found) ?? { x0: NEW.x, y0: NEW.y, x1: NEW.x, y1: NEW.y }), t = farTarget(p);
    return { key: 'far', area: null, t, at: 0, steps: inkSteps(t, inks.filter(i => hits(i.box, p.area) && !this.lifted?.has(i)), this.v.page.paper.color), drop: () => free(p.canvas), done: () => { this.farDue = false; this.showFar(p); this.watch?.(); } };
  }
  private dropWork() { this.work?.drop(); this.work = null; }
  private dropTile(t: Tile, spare = true) { if (this.tiles.get(t.key) === t) this.tiles.delete(t.key); this.uncover(); t.canvas.remove(); if (spare) this.keepSpare(t.canvas); else free(t.canvas); }
  private keepSpare(c: HTMLCanvasElement) { if (this.spare.length < 6) this.spare.push(c); else free(c); }
  /** Lets go of squares that are far away, and of those from before the zoom once the sharp ones are all there. */
  private tidy(moving: boolean) {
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
      for (const i of c.put) { this.places.add(i); this.reach = join(this.reach!, i.box); }
      this.changed = true;
    }
    v.version++;
    this.repaint(v, c.box, c.added);
    this.stillChosen(c.page);
    this.sign(v);
    this.lost = null;
    this.later();
    this.schedule();
  }
  /** Draws a part again on every square and in the coarse picture, or all of it when there is no `box`. */
  protected override repaint(v: PageView, box: Box | null, added?: Ink[]) {
    const inks = this.doc.ink(v.page.id), { paper } = v.page;
    if (!inks || !this.ready) return false;
    if (!box) { for (const t of this.tiles.values()) t.stale = true; this.dropWork(); this.farDue = true; this.schedule(); return true; }
    // New ink goes on top of the picture. Highlighter and fills belong under the ink, and tape over it, so those need a repaint.
    const quick = added?.every(i => goesOnTop(i.rec) && (i.rec.pen === 'tape' || !tapesOf(inks).some(t => hits(t.box, i.box))));
    const { work } = this, onTop = (t: Target, area: Box) => { t.ctx.save(); t.ctx.setTransform(t.res, 0, 0, t.res, t.x, t.y); for (const step of inkSteps(t, added!.filter(i => hits(i.box, area)), paper.color)) step(); t.ctx.restore(); };
    if (work && (!work.area || hits(work.area, box))) { if (quick) work.steps.push(...inkSteps(work.t, added!, paper.color)); else this.dropWork(); }
    const known = new Map<number, Ink[]>(), by = (res: number) => {   // what lies in that part, and as far around it as the edge of a pixel can reach
      let some = known.get(res);
      if (!some) { const pad = 4 / res, wide = { x0: box.x0 - pad, y0: box.y0 - pad, x1: box.x1 + pad, y1: box.y1 + pad }; known.set(res, some = inks.filter(i => hits(i.box, wide) && !this.lifted?.has(i))); }
      return some;
    };
    for (const t of [...this.tiles.values()]) {
      if (!hits(t.area, box) || t.stale) continue;
      const on = this.targetFor(t.canvas, t.s, t.i, t.j);
      if (quick) onTop(on, t.area);
      else if (!this.live && by(on.res).length > 500) { t.stale = true; }   // much at once: in steps, like a new square
      else paintBoard(on, box, by(on.res), paper, t.s);
    }
    // The pen was faster than the drawing: then the square it wrote on is drawn now, so that the stroke never blinks.
    if (quick && this.view.s === this.S) for (const [i, j] of this.around(this.view, 0)) {
      const area = this.areaOf(this.S, i, j);
      if (!hits(area, box) || this.tiles.has(`${this.S}:${i}:${j}`) || inks.filter(k => hits(k.box, area)).length > 250) continue;
      if (this.work?.key === `${this.S}:${i}:${j}`) this.dropWork();
      const now = this.square(this.S, i, j, inks);
      for (const step of now.steps) { now.t.ctx.setTransform(now.t.res, 0, 0, now.t.res, now.t.x, now.t.y); step(); }
      now.done();
    }
    if (this.far) {
      const { area } = this.far, t = farTarget(this.far);
      if (box.x0 < area.x0 || box.y0 < area.y0 || box.x1 > area.x1 || box.y1 > area.y1) this.farDue = true;
      if (hits(area, box)) { if (quick) onTop(t, area); else if (by(t.res).length > 1500 && !this.live) this.farDue = true; else paintBoard(t, box, by(t.res), paper, null); }
    }
    return true;
  }
  /** Shows which handwriting is a link. */
  protected override sign(v: PageView) {
    const { w, h } = v.page, part = (a: number, all: number) => `${a / all * 100}%`;
    signLinks(v.el, linksOf(this.doc.ink(v.page.id) ?? [], i => i), b => ({ left: part(b.x0, w), top: part(b.y0, h), width: part(b.x1 - b.x0, w), height: part(b.y1 - b.y0, h) }));
  }
  /** Keeps the picture for the shelf, and for the next time the board is opened. */
  private save() {
    if (!this.changed || !this.far || !this.ready) return;
    this.changed = false;
    const { page } = this.v, typed = this.doc.typed(page.id);
    keepPicture(this.doc.id, page, this.far, this.farDue, worthSeeing((this.doc.ink(page.id) ?? []).concat(typed), this.allPlaces()), typed);
  }

  /* ---------- pen ---------- */
  protected override paperOf(): Box { return { x0: -BOARD_END, y0: -BOARD_END, x1: BOARD_END, y1: BOARD_END }; }
  protected override reaches() { return true; }
  protected override drawWet(box: Box, draw: (ctx: CanvasRenderingContext2D) => void) { super.drawWet(box, draw); }
  /** Far out the pen gets thicker, in steps, so that two headings written at nearly the same zoom match. */
  protected override penSize(size: number) { const far = this.home / this.S; return size * (far < 1.999 ? 1 : far < 4 ? 2 : far < 8 ? 4 : 8); }
  protected override penned() { this.sizes.push(this.S); if (this.sizes.length > 40) this.sizes.shift(); }
  protected override under(v: PageView, p: Point, links: boolean) { return this.out() ? null : super.under(v, p, links); }
  protected override seenAt(_v: PageView, x: number, y: number) {
    const k = this.S * this.dpr / this.side, i = Math.floor(x * k), j = Math.floor(y * k), t = this.tiles.get(`${this.S}:${i}:${j}`);
    return t ? pixelOf(t.canvas, x * this.S * this.dpr - i * this.side + 1, y * this.S * this.dpr - j * this.side + 1) : null;
  }
  protected override roomOn() { return { w: this.W / this.home, h: this.H / this.home }; }
  protected override shrinkFor() { return 1; }
  protected override cornerFor(_v: PageView, middle: Point, w: number, h: number): Point { return { x: middle.x - w / 2, y: middle.y - h / 2 }; }

  /* ---------- finding the way ---------- */
  private middle({ s, tx, ty } = this.view): Middle { return { x: (this.W / 2 - tx) / s, y: (this.H / 2 - ty) / s, s }; }
  private viewAt({ x, y, s }: Middle): View { return { s, tx: this.W / 2 - x * s, ty: this.H / 2 - y * s }; }
  /** The same, in the middle of what the list of places leaves free. */
  private viewOf(at: Middle): View { const v = this.viewAt(at); v.tx -= this.panel / 2; return v; }
  private put(to: View) { this.stopMotion(); this.view = { ...to }; this.S = to.s; this.layout(); this.apply(); }
  override position() {
    const { x, y, s } = this.middle(this.aim ?? this.view), r = (n: number) => Math.round(n * 1000) / 1000;
    return { page: this.v.page.id, offset: 0, x: r(x), y: r(y), s, ...(this.sizes.length && { sizes: this.sizes.map(r) }), ...(this.lock && { lock: this.lock }) };
  }
  protected override goBack(at: Spot | null) {
    const s = Math.max(1e-4, Math.min(MAX_SCALE, at?.s ?? this.home));
    this.view = this.viewAt({ x: at?.x ?? NEW.x, y: at?.y ?? NEW.y, s });
    this.S = s;
    this.layout();
  }
  override goTo() {}
  /** Shows all of this, or as much as fits at the size you write at. */
  private fitView(b: Box, pad = 56): View {
    const s = Math.min(this.home, (this.W - this.panel - 2 * pad) / Math.max(1, b.x1 - b.x0), (this.H - 2 * pad) / Math.max(1, b.y1 - b.y0));
    return this.viewOf({ x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2, s: Math.max(1e-4, s) });
  }
  /** At the size you write at: a place that fits is in the middle, of a bigger one you see its beginning, or the part around `on`. */
  private placeView({ box: b }: Place, on?: Point): View {
    const s = this.home, w = (this.W - this.panel) / s, h = this.H / s, pad = 40 / s;
    const along = (a: number, z: number, room: number, at?: number) => z - a + 2 * pad <= room ? (a + z) / 2 : Math.max(a - pad + room / 2, Math.min(z + pad - room / 2, at ?? -Infinity));
    return this.viewOf({ x: along(b.x0, b.x1, w, on?.x), y: along(b.y0, b.y1, h, on?.y), s });
  }
  /** Where something was written last. */
  private lastView(): View { const p = this.found.find(p => !p.stray) ?? this.found[0]; return p ? this.placeView(p, { x: (p.at.x0 + p.at.x1) / 2, y: (p.at.y0 + p.at.y1) / 2 }) : this.viewAt({ ...NEW, s: this.home }); }
  /** The places on the board, the newest first, and stray marks at the end. */
  allPlaces(): Place[] { if (this.ready) this.found = this.places.find(this.doc.ink(this.v.page.id) ?? [], this.doc.typed(this.v.page.id)); return this.found; }
  private jump(to: View) {
    const from = this.middle(this.aim ?? this.view), last = this.trail[this.trail.length - 1];
    if (!last || !near(from, last)) this.trail.push(from);
    if (this.trail.length > 40) this.trail.shift();
    this.fly(to);
  }
  goToPlace(p: Place, on?: Point) { this.jump(this.placeView(p, on)); }
  /** The strokes of a place that has nothing else near it. */
  inksOf({ box }: Place) { return (this.doc.ink(this.v.page.id) ?? []).filter(i => i.box.x0 >= box.x0 && i.box.x1 <= box.x1 && i.box.y0 >= box.y0 && i.box.y1 <= box.y1); }
  toPlace(id: string) { const p = this.allPlaces().find(p => p.id === id); if (p) this.goToPlace(p); }
  toWriting() { this.allPlaces(); this.jump(this.lastView()); }
  /** The whole board, and with another tap back to where you were. */
  toggleWhole() {
    if (this.isWhole) { this.goBackOne(); return; }
    const b = wholeOf(this.allPlaces()), to = b ? this.fitView(b) : this.viewAt({ ...NEW, s: this.home });
    this.jump(to);
    this.wholeAt = this.middle(to);
    this.report();
  }
  private get isWhole() { return !!this.wholeAt && near(this.middle(this.aim ?? this.view), this.wholeAt); }
  /** One step back from the last jump. */
  goBackOne() { const now = this.middle(this.aim ?? this.view); let p = this.trail.pop(); while (p && near(p, now)) p = this.trail.pop(); this.wholeAt = null; if (p) this.fly(this.viewAt(p)); else this.report(); }
  private scaled(s: number): View { const { x, y } = this.middle(); return this.viewAt({ x, y, s }); }
  /** Back to the size you write at. */
  override fit() { this.glide(this.scaled(this.home)); }
  get locked() { return !!this.lock; }
  /** Locked, two fingers only move the board. The size is the one on the screen, or the one you write at when that is far away. */
  set locked(on: boolean) { this.lock = on ? this.out() ? this.home : this.view.s : 0; this.report(); }
  protected override zoomed(from: View, scale: number, x: number, y: number): View { return super.zoomed(from, this.lock && Math.abs(from.s / this.lock - 1) < SAME ? from.s : scale, x, y); }
  override jumpTo(at: Spot) { if (at.x === undefined) return; this.shows = true; super.jumpTo(at); }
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
    const from = { ...this.view }, go = (m: PointerEvent) => { if (m.pointerId !== e.pointerId) return; this.view = { s: from.s, tx: from.tx + m.clientX - e.clientX, ty: from.ty + m.clientY - e.clientY }; this.apply(); };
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
    const { s } = this.view;
    this.say({
      page: 0, pages: 1, scale: Math.round(s / this.fitScale() * 100) / 100, fit: false,
      board: {
        off: Math.abs((this.aim ?? this.view).s / this.home - 1) > SAME, whole: this.isWhole, back: this.trail.length > 0, locked: this.locked,
        lost: this.lost && arrows(this.lost, this.seen(), s, { x: 70, top: 46, bottom: 110 }).map(({ place, x, y, turn }) => ({ id: place.id, name: place.name, x: Math.round(x), y: Math.round(y), turn: Math.round(turn * 100) / 100 })),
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
      if (busy() || this.selected || this.typed?.typing) return;
      const seen = this.seen(), { id } = this.v.page;
      if (this.doc.ink(id)?.some(i => hits(i.box, seen)) || this.doc.typed(id).some(i => hits(i.box, seen))) return;
      const all = this.allPlaces(), real = all.filter(p => !p.stray);
      this.lost = real.length ? real : all.length ? all : null;
      this.report();
    }, LOST_MS);
  }

  /* ---------- from far away ---------- */
  /** Makes the names of the places, for when you are far out. */
  private nameAll() {
    const all = this.found.filter(p => !p.stray);
    if (this.named === this.found) return;
    this.names = []; this.named = this.found;
    if (!all.length) { this.labels.replaceChildren(); return; }
    const most = Math.max(...all.map(p => p.count));
    this.labels.replaceChildren(...all.map(place => {
      const el = document.createElement('div');
      el.className = 'place-name';
      if (place.name) el.append(Object.assign(document.createElement('b'), { textContent: place.name }));
      el.style.fontSize = `${Math.round(14 + 6 * Math.sqrt(place.count / most))}px`;
      this.names.push({ place, el, w: 0, h: 0 });
      return el;
    }));
    for (const n of this.names) if (n.place.name) { const b = n.el.firstElementChild as HTMLElement; n.w = b.offsetWidth; n.h = b.offsetHeight; }
    this.names.sort((a, b) => b.place.count - a.place.count);
  }
  /** Names go above their places. Where two would cover each other, the place with more on it keeps its name. A place too small for a finger gets a ring. */
  private placeNames() {
    const on = this.out();
    this.labels.hidden = !on;
    if (!on) return;
    this.nameAll();
    const { s, tx, ty } = this.view, taken: Box[] = [];
    for (const n of this.names) {
      const { box: b } = n.place, cx = tx + (b.x0 + b.x1) / 2 * s, cy = ty + (b.y0 + b.y1) / 2 * s, w = (b.x1 - b.x0) * s, h = (b.y1 - b.y0) * s, small = w < TOUCH && h < TOUCH, top = small ? cy - TOUCH / 2 : cy - h / 2;
      const at = { x0: cx - n.w / 2 - 3, x1: cx + n.w / 2 + 3, y0: top - n.h - 5, y1: top - 2 }, seen = cx > -200 && cx < this.W + 200 && cy > -this.H && cy < this.H * 2;
      const free = !!n.w && seen && s * n.place.size! < READ && !taken.some(t => hits(t, at));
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
      const b = n.box!, off = Math.hypot(Math.max(b.x0 - p.x, 0, p.x - b.x1), Math.max(b.y0 - p.y, 0, p.y - b.y1));
      if (off < least || (off === 0 && least === 0 && n.place.count < best!.place.count)) { best = n; least = off; }
    }
    if (best) this.goToPlace(best.place, this.toPage(this.v)(p));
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
