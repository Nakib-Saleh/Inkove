// The writing surface: shows a notebook's pages, and handles the pen, fingers and mouse.
//
// Layers, back to front: one canvas per page near the screen; a sharp canvas the size of the
// screen, used only when zoomed in further than a page canvas can hold; and the "wet" canvas,
// which holds only the stroke being written so it can be redrawn on every pen movement.
//
// Coordinates: the view maps page units to screen pixels with one scale and one offset. Moving
// and zooming only move finished pictures; pages are redrawn sharply once the movement ends.
//
// Slides from a PDF are drawn once as a separate picture, by `Slides`, away from the pen. That
// picture is then part of the paper, so everything else works the same on slides and on paper.
import type { InkChange, Notebook, Place } from '../data/notebook';
import { newId, sheetOf, type PageRec, type PaperColor, type Pen, type StrokeRec } from '../data/types';
import { Slides, type Crop, type Want } from '../pdf/pdf';
import { boxesOf, placeAt, textOf, wordAt, type PageText } from '../pdf/text';
import { onGlass } from './pen';
import { clipTo, drawInk, drawSheet, goesOnTop, layered, paint, PAPER, shownColor, targetOf, type Target } from './draw';
import { cut, Ink, moved, pack, swipeBox, touches, turned, unpack, variant, type Swipe } from './ink';
import { canErase, dragOf, handled, lookOf, Loop, makeFrame, partAt, pickedBy, recoloured, refilled, roomFor, showCorners, type Change, type Part } from './selecting';
import { reshape } from './shapes';
import { scribbled, Shaping } from './shaping';
import { grow, hits, join, newBox, outline, Stroke, type Box } from './stroke';
import { Taps } from './taps';
import { clip, setClip } from './clipboard';
import { study } from './extras';
import { linkAt, linkOf, linksOf, signLinks } from './links';
import { felt, LivePencil } from './pencil';
import { firstSize, loadPicture, onPictures, pictureStroke } from './pictures';
import { colorAt, pixelOf } from './take';
import { flipTape, freshTape, isPeeled, onTape, overTape, tapeAt, tapesOf } from './tape';
import { eraserLifted, isPen, onTools, takingColor, tookColor, tools, wrote, type Tool } from './tools';

const GAP = 18, TOP = 18, BOTTOM = 120, SIDE = 16;   // space around pages
const MAX_PIXELS = 8.5e6;                            // largest page canvas; bigger ones risk iPad memory
export const MAX_SCALE = 7;
const HOLD_MS = 450, HOLD_MOVE = 3.5;                // keep the pen this still to straighten a line
const PALM_MS = 350;                                 // touches this soon after the pen are a palm
const HAND_MS = 120, FLICK_MS = 400, FINGER = 60;    // unless it lands a little later, is no wider than a finger, and goes somewhere within this time
const SLIDE_PIXELS = 16e6;                           // slide pictures to keep ready for pages off the screen
const TWICE_MS = 450, TWICE_MOVE = 32;               // a second finger tap this soon and this near makes a double tap, which types

export interface View { s: number; tx: number; ty: number }
export interface Point { x: number; y: number }
/** Part of a page with a canvas of its own. Most pages are one strip. A long page has one for every sheet, so that it stays sharp and only what is near the screen uses memory. */
export interface Strip {
  canvas: HTMLCanvasElement | null;
  res: number;                 // canvas pixels per page unit
  drawn: number;               // the version the canvas shows
  from: number; to: number;    // which part of the page, in page units
}
/** A page. It is also its own first strip, so for most pages `canvas` is all of it. */
export interface PageView extends Strip {
  page: PageRec; el: HTMLDivElement;
  strips: Strip[];
  marks: HTMLDivElement;       // found and selected words on a slide
  top: number;                 // page units from the top of the notebook
  mid: number;                 // page units from the middle of the first page, when pages are side by side
  x: number; y: number;        // position in CSS pixels at the current layout scale
  version: number;             // goes up whenever the page needs a different picture
  /** A page that is shown on a whiteboard: how big one unit of it is there, its own notebook, which part of it is shown, and the picture on the board that stands for it. */
  k?: number; doc?: Notebook; part?: Box; slide?: Ink;
}
/** A page being drawn in small steps. `pv` is null for the sharp canvas. */
interface Job { pv: PageView | null; strip: Strip | null; canvas: HTMLCanvasElement; base: HTMLCanvasElement | null; steps: (() => void)[]; at: number; version: number; done: () => void }
/** What the pen is doing between touching and leaving the screen. */
export interface Action { move(events: PointerEvent[]): void; end(cancelled: boolean): void }
interface Gesture {
  from: View; began: number; moved: boolean;   // the view when the first finger landed
  base: View; mx: number; my: number; pinch: number;
  trail: { t: number; x: number; y: number }[];
  turns?: boolean; again?: boolean;            // swiping to another page, and doing so while the last one was still coming in
  shut?: boolean;                              // pinched closed while the pages already fitted
}

/** `ink` is false when only pictures are chosen, which have no colour. `fill` is there with a closed shape: '' is no fill, null is several. `link` is where all of it goes, when tapped. `text` when only typed text is chosen. */
export interface Selection { count: number; color: string | null; ink: boolean; fill?: string | null; link?: string; text?: boolean; rect: { x: number; y: number; w: number; h: number } }
/** Words selected on a slide. */
export interface Words { text: string; rect: Selection['rect'] }
export interface SurfaceState { page: number; pages: number; scale: number; fit: boolean; selection: Selection | null; words: Words | null; clipboard: boolean; tape: boolean; board?: BoardState }
/** On a whiteboard. `off`: not at the size you write at. `whole`: all of it is shown, and a tap on the zoom goes back. `group`: a whole group is shown, and a tap shows all groups. `all`: the overview of the groups is open. `back`: there was a jump to go back from. `lost`: nothing is on the screen, and these places or groups are the nearest. */
export interface BoardState { off: boolean; whole: boolean; group: boolean; all: boolean; back: boolean; locked: boolean; lost: { id: string; group: boolean; name?: string; screens: number; x: number; y: number; turn: number }[] | null }
/** A page, and how far it is scrolled. Its top when `offset` is missing. On a whiteboard, `x` and `y` are in the middle of the screen, `s` is the scale, `sizes` are the scales at which was written last, and `lock` is the scale that is kept. */
/** `box` is a part of a whiteboard to go to, at the size you write at. */
export interface Spot { page: string; box?: Box; offset?: number; x?: number; y?: number; s?: number; sizes?: number[]; lock?: number }
/** A place where searched words were found. */
export interface Hit { page: string; boxes: Box[] }

/** Where a finger or the mouse tapped a page: in page units, and in the window. `el` is the page on the screen. `again` is the second tap of a double tap with a finger. */
export interface TapAt { page: PageRec; el: HTMLElement; x: number; y: number; cx: number; cy: number; mouse: boolean; again?: boolean }
/** Typed text on the pages, made by `text/boxes.ts`, which is only loaded once there is some. */
export interface TextLayer {
  /** Shows the text of these pages. True when there is more to do. */
  show(near: { page: PageRec; el: HTMLElement }[]): boolean;
  /** Whether this is part of the text that is being typed, which then gets the finger or the mouse. */
  holds(target: EventTarget | null): boolean;
  readonly typing: boolean;
  /** Ends typing, because something else begins. */
  leave(): void;
  tap(at: TapAt): void;
  /** The pages moved on the screen. */
  moved(): void;
  /** Looks how wide the words on a page really are, for the lasso. */
  widths(page: string): void;
  /** Hides text while a picture of it is dragged. */
  lift(inks: Ink[]): void;
}

/** Timings of the pen, kept so a test report can show how writing feels on a real device. */
export const timings = {
  delay: [] as number[], draw: [] as number[], render: [] as number[], touches: [] as string[],
  slowFrames: 0, frames: 0, strokes: 0, repeats: 0, cancelled: 0,
};
export const keep = <T,>(list: T[], v: T, most = 3000) => { list.push(v); if (list.length > most) list.shift(); };

let pressureSeen = 0, lastPressure = 0;   // some pens always report the same pressure: ignore those

export class Surface {
  /** A whiteboard has no edges: what is on it can be anywhere, also left of and above its zero point. */
  readonly endless: boolean = false;
  protected view: View = { s: 1, tx: 0, ty: TOP };
  protected S = 1;                 // scale the pages are laid out and drawn at
  protected W = 0; protected H = 0; protected dpr = 1;
  private left = 0; private topEdge = 0;
  protected views: PageView[] = [];
  protected world = document.createElement('div');
  protected end = document.createElement('div');
  private wet = document.createElement('canvas');
  private wetBox: Box | null = null;
  private frame = document.createElement('div');   // outline around selected ink
  private detail: { canvas: HTMLCanvasElement; base: HTMLCanvasElement | null; x: number; y: number; res: number } | null = null;
  private detailDue = true;
  protected live: { id: number; action: Action; pen: boolean } | null = null;
  protected lastPen = -1e9;
  protected wrote = -1e9;            // when the pen last wrote something
  private calm = true;             // nothing moved when the finger landed, and it is alone
  /** In read mode the pen and the mouse move the pages like a finger, and nothing is written. */
  protected reads = false;
  /** The pen that is moving the pages in read mode: fingers that touch meanwhile are a resting hand. */
  private panPen: number | null = null;
  /** A finger that landed so soon after the pen that it may be the hand. If it goes on like a finger, it still counts. Without a number there is more than one. */
  private early: { id: number | null; x: number; y: number; t: number } | null = null;
  get reading() { return this.reads; }
  set reading(on: boolean) {
    if (on === this.reads) return;
    this.reads = on;
    if (on) { this.live?.action.end(true); this.live = null; this.pen(false); this.clearWet(); this.clearSelection(); }
  }
  private fingers = new Map<number, Point>();
  protected gesture: Gesture | null = null;
  protected motion = 0;
  protected raf = 0;
  private job: Job | null = null;
  protected quietSince = 0;
  private wheelTimer = 0;
  private wheelTo: View | null = null;   // where the wheel of a mouse zooms to
  protected selected: { page: string; inks: Ink[]; box: Box } | null = null;
  protected lifted: Set<Ink> | null = null;          // selected ink while it is being dragged
  private slides = new Slides(() => { this.quietSince = 0; this.schedule(); }, ({ slide }) => {   // its PDF was not here before
    for (const v of this.views) if (v.page.slide?.file === slide.file && v.page.slide.page === slide.page) v.version++;
    this.detailDue = true;
  });
  private wants: Want[] = [];                      // slide pictures still to be made
  private crops: Want[] = [];                      // the ones the sharp canvas is waiting for, ready or not
  private texts = new Map<string, PageText | 'reading'>();
  private words: { page: string; from: number; to: number } | null = null;
  private hits = new Map<string, { hit: Hit; now: boolean }[]>();
  /** Called when the text tool is used on a page without text. */
  noText = () => {};
  /** Called when a link in the handwriting is tapped. */
  openLink = (_to: string) => {};
  /** Called when two fingers (undo) or three (redo) tapped the page. */
  tapped = (_fingers: number) => {};
  /** Called when the pages were pinched closed while they already fitted the screen. */
  pinchedShut = () => {};
  protected taps = new Taps(n => { if (!this.reads && tools().writing.taps) this.tapped(n); });
  /** Typed text on the pages, once there is some. Until then a click, or a double tap with a finger, where text could go is given to `onType`. */
  typed: TextLayer | null = null;
  onType = (_at: TapAt) => {};
  private single = false;         // one finger, alone and at rest: it may be a tap
  private own = false;            // that finger is in the text that is being typed
  protected hushed = false;         // a menu or a field elsewhere was open, so this tap only closes it
  private tapDue: Point | null = null;
  private lastTap: (Point & { t: number }) | null = null;   // the finger tap before, on paper, for a double tap
  protected hidden = 0;             // pixels at the bottom that the on-screen keyboard covers
  protected stops: (() => void)[] = [];
  protected state = '';
  private told = { at: -1e9, scale: 0, timer: 0 };   // when the bars heard how big everything is
  protected fitting = true;
  /** Pages side by side, one at a time, instead of below each other. */
  private sideways = false;
  private now = 0;                // the page on the screen, when they are side by side
  private loose = false;          // between two pages: the view is not kept to one of them
  private goal: View = this.view; // where the page that is coming in will be
  private burst = { at: -1e9, pull: 0, turned: false, top: false, bottom: false };   // wheel movements that belong together

  constructor(protected host: HTMLElement, protected doc: Notebook, protected tell: (s: SurfaceState) => void, start?: Spot | null, addPage?: HTMLElement, sideways = false) {
    this.sideways = sideways;
    this.world.className = 'world';
    this.end.className = 'world-end';
    if (addPage) this.end.append(addPage);
    this.wet.className = 'wet';
    makeFrame(this.frame);
    this.world.append(this.end);
    host.append(this.world, this.wet, this.frame);

    const on = <K extends keyof HTMLElementEventMap>(type: K, f: (e: HTMLElementEventMap[K]) => void, o?: AddEventListenerOptions) => {
      host.addEventListener(type, f, o); this.stops.push(() => host.removeEventListener(type, f, o));
    };
    on('pointerdown', this.down); on('pointermove', this.move);
    on('pointerup', e => this.up(e, false)); on('pointercancel', e => this.up(e, true));
    on('wheel', this.wheel, { passive: false });
    // Without this iPadOS treats fast pen strokes as handwriting-to-text and drops some of them.
    for (const type of ['touchstart', 'touchmove'] as const)
      on(type, e => { if (!onButton(e.target) && !(this.typed?.holds(e.target) && !fromPen(e))) e.preventDefault(); }, { passive: false });
    // iPadOS only brings up its keyboard from here.
    // Cancelled as well: when Chrome could not cancel the start, it follows with a click of its own, which takes the cursor out of the text.
    on('touchend', e => { const p = this.tapDue; this.tapDue = null; if (p && !e.touches.length) { if (e.cancelable) e.preventDefault(); this.tapAt(p, false); } });   // with more on the screen, one of them is a hand
    const open = (e: PointerEvent) => { if (e.pointerType !== 'pen') { const a = document.activeElement; this.hushed = !!document.querySelector('.popover:not(.blocks), dialog[open]') || (!!a && a.matches('input, textarea') && !a.closest('.typing-ui, .typing')); } };
    addEventListener('pointerdown', open, true); this.stops.push(() => removeEventListener('pointerdown', open, true));
    for (const type of ['touchstart', 'touchend', 'touchcancel'] as const) on(type, this.compare, { passive: true });
    const hidden = () => { if (document.hidden) { this.lose(); this.loseFingers(0); } };
    document.addEventListener('visibilitychange', hidden); this.stops.push(() => document.removeEventListener('visibilitychange', hidden));
    on('contextmenu', e => e.preventDefault());

    this.stops.push(() => doc.keepOnly(null, this), onTape(ids => {
      for (const v of this.views) for (const i of tapesOf(this.doc.ink(v.page.id) ?? [])) if (!ids || ids.includes(i.rec.id)) this.inkChanged({ page: v.page.id, box: i.box });
    }));
    doc.onInk.add(this.inkChanged); doc.onChange.add(this.pagesChanged);
    this.stops.push(() => { doc.onInk.delete(this.inkChanged); doc.onChange.delete(this.pagesChanged); });
    this.stops.push(onPictures(() => {   // a picture that was still loading is there now
      for (const v of this.views) if (v.page.paper.file || this.doc.ink(v.page.id)?.some(i => i.rec.src)) { v.version++; this.repaint(v, null); }
      this.schedule();
    }));
    this.stops.push(onTools(() => {
      if (tools().tool !== 'lasso') this.select(null);
      if (tools().tool !== 'text') this.selectWords(null); else this.schedule();
    }));
    const size = new ResizeObserver(() => this.resize());
    size.observe(host); this.stops.push(() => size.disconnect());

    if (new.target === Surface) this.begins(start ?? null);
  }
  /** Shows the pages for the first time. A whiteboard calls it itself, once its own parts are there. */
  protected begins(start: Spot | null) {
    this.measure();
    this.buildPages();
    this.view.s = this.S = this.fitScale();
    this.layout();
    this.goBack(start);
    this.apply();
  }

  destroy() {
    this.live?.action.end(true); this.live = null;
    this.stopMotion(); cancelAnimationFrame(this.raf); clearTimeout(this.wheelTimer); clearTimeout(this.told.timer); this.taps.stop();
    this.raf = -1;   // nothing may start drawing again
    this.stops.forEach(f => f());
    this.dropJob(); this.dropDetail();
    for (const v of this.views) this.dropCanvas(v);
    this.slides.destroy();
    free(this.wet);
    this.host.replaceChildren();
  }

  /* ---------- size and layout ---------- */
  protected measure() {
    const r = this.host.getBoundingClientRect();
    this.locate();
    this.W = Math.round(r.width); this.H = Math.round(r.height); this.dpr = devicePixelRatio || 1;
    this.wet.width = Math.round(this.W * this.dpr); this.wet.height = Math.round(this.H * this.dpr);
    // Exact size, so each canvas pixel lands on one screen pixel and nothing is stretched.
    this.wet.style.width = `${this.wet.width / this.dpr}px`; this.wet.style.height = `${this.wet.height / this.dpr}px`;
    this.wetBox = null;
  }
  protected resize() {
    const r = this.host.getBoundingClientRect();
    this.locate();
    if (Math.round(r.width) === this.W && Math.round(r.height) === this.H && devicePixelRatio === this.dpr) return;
    if (!r.width || !r.height) return;
    if (this.live) { this.live.action.end(true); this.live = null; this.pen(false); }
    this.stopMotion();
    const at = this.position(), fitting = this.fitting;
    this.measure();
    this.arrange();
    if (fitting) this.view.s = this.fitScale();
    this.S = this.view.s;
    this.layout();
    this.goBack(at);
    this.detailDue = true;
    this.apply();
  }
  protected snap(v: number) { return Math.round(v * this.dpr) / this.dpr; }
  private get widest() { return Math.max(...this.views.map(v => v.page.w), 1); }
  /** A page with the shape of the screen fills it, without space around it. */
  private bare({ page }: PageView) { return Math.abs(sheetOf(page) / page.w * this.W / this.H - 1) < 0.03; }
  private get allBare() { return this.views.every(v => this.bare(v)); }
  private get above() { return this.allBare ? 0 : TOP; }
  private get beside() { return (this.sideways ? this.bare(this.views[this.now]) : this.allBare) ? 0 : SIDE; }
  protected fitScale() { return this.sideways ? this.fitOf(this.views[this.now]) : Math.max(0.2, Math.min(1.6, (this.W - 2 * this.beside) / this.widest)); }
  /** The scale at which one page fits: as wide as the screen, or a little less when all of it is then on the screen. */
  private fitOf(v: PageView) {
    const { w, h, grows } = v.page, bare = this.bare(v), wide = (this.W - (bare ? 0 : 2 * SIDE)) / w, tall = (this.H - (bare ? 0 : 16)) / h;
    return Math.max(0.2, Math.min(1.6, !grows && wide > tall && wide < tall * 1.14 ? tall : wide));
  }
  protected minScale(_from: View) { return Math.min(this.fitScale(), 0.35); }

  protected buildPages() {
    const old = new Map(this.views.map(v => [v.page.id, v]));
    let top = 0;
    this.views = this.doc.pages.map(page => {
      let v = old.get(page.id);
      if (v) {
        old.delete(page.id);
        if (v.page.paper !== page.paper || sheetOf(v.page) !== sheetOf(page)) v.version++;
        if (v.page.w !== page.w) this.dropCanvas(v);
        v.page = page;
      } else {
        const el = document.createElement('div');
        el.className = 'sheet';
        const marks = document.createElement('div');
        marks.className = 'marks';
        el.append(marks);
        this.world.insertBefore(el, this.end);
        v = { page, el, marks, strips: [], canvas: null, res: 0, top: 0, mid: 0, x: 0, y: 0, version: 1, drawn: 0, from: 0, to: 0 };
        v.strips.push(v);
      }
      this.divide(v);
      v.el.style.background = PAPER[page.paper.color].page;
      if (page.mark === undefined) delete v.el.dataset.mark; else v.el.dataset.mark = page.mark;
      v.top = top; top += page.h + GAP;
      return v;
    });
    for (const v of old.values()) { this.dropCanvas(v); v.el.remove(); }
    this.arrange();
  }
  /** Divides a page into strips. When a page gets longer, the strips it already has stay as they are. */
  private divide(v: PageView) {
    const { page } = v, one = page.slide ? page.h : page.sheet ?? (page.h > 2200 ? page.h / Math.ceil(page.h / 1600) : page.h), n = Math.max(1, Math.round(page.h / one));
    for (const s of v.strips.splice(n)) this.dropStrip(s);
    for (let i = 0; i < n; i++) {
      const s = v.strips[i] ??= { canvas: null, res: 0, drawn: 0, from: 0, to: 0 }, from = i * one, to = i === n - 1 ? page.h : from + one;
      if (s.from !== from || s.to !== to) { this.dropStrip(s); s.from = from; s.to = to; }
    }
  }
  /** Side by side, every page is just off the screen when the one next to it fits the screen. */
  private arrange() {
    if (!this.sideways) return;
    this.now = Math.max(0, Math.min(this.views.length - 1, this.now));
    let mid = 0, half = 0;
    this.views.forEach((v, i) => { const mine = this.W / 2 / this.fitOf(v); v.mid = mid += i ? half + mine : 0; v.top = 0; half = mine; });
  }
  private get total() { const l = this.views[this.views.length - 1]; return l ? l.top + l.page.h : 0; }

  /** Places pages at scale S, on whole device pixels so nothing is blurred. */
  protected layout() {
    const { S } = this;
    this.world.style.setProperty('--s', `${S}`);   // typed text is laid out at full size, and scaled with this
    for (const v of this.views) {
      v.x = this.snap((v.mid - v.page.w / 2) * S); v.y = this.snap(v.top * S);
      const css = v.el.style;
      css.left = `${v.x}px`; css.top = `${v.y}px`;
      css.width = `${this.snap(v.page.w * S)}px`; css.height = `${this.snap(v.page.h * S)}px`;
      for (const s of v.strips) this.placeStrip(v, s);
    }
    this.placeEnd();
    this.placeDetail();
  }
  private placeStrip(v: PageView, s: Strip) {
    if (!s.canvas) return;
    const css = s.canvas.style, whole = v.strips.length === 1, y = this.snap(s.from * this.S);
    css.position = whole ? '' : 'absolute'; css.top = whole ? '' : `${y}px`; css.height = whole ? '' : `${this.snap(s.to * this.S) - y}px`;
  }
  /** The button to add a page comes after the last page. */
  private placeEnd() {
    const last = this.views[this.views.length - 1];
    this.end.style.top = `${this.total * this.S}px`; this.end.style.left = last?.mid ? `${last.mid * this.S - 100}px` : '';
  }
  private placeDetail() {
    const d = this.detail;
    if (!d) return;
    const css = d.canvas.style;
    css.left = `${d.x * this.S}px`; css.top = `${d.y * this.S}px`;
    css.width = `${d.canvas.width / d.res * this.S}px`; css.height = `${d.canvas.height / d.res * this.S}px`;
  }

  /** Moves everything to the current view. Cheap: no drawing happens here. */
  protected apply() {
    const v = this.view;
    if (this.sideways) {
      if (!this.loose) { const b = this.bounds(this.now, v.s); v.tx = Math.max(b.x0, Math.min(b.x1, v.tx)); v.ty = Math.max(b.y0, Math.min(b.y1, v.ty)); }
    } else {
      const total = this.total * v.s, wide = this.widest * v.s, above = this.above;
      const minY = this.H - this.hidden - total - BOTTOM, slack = wide / 2 + this.beside - this.W / 2;
      v.ty = minY > above ? above : Math.min(above, Math.max(minY, v.ty));
      v.tx = this.W / 2 + (slack > 0 ? Math.max(-slack, Math.min(slack, v.tx - this.W / 2)) : 0);
    }
    this.fitting = Math.abs(v.s - this.fitScale()) < 0.005;
    const k = v.s / this.S;
    if (k === 1) { v.tx = this.snap(v.tx); v.ty = this.snap(v.ty); }
    this.world.style.transform = `translate3d(${v.tx}px, ${v.ty}px, 0)${k === 1 ? '' : ` scale(${k})`}`;
    this.quietSince = performance.now();
    this.placeFrame();
    this.typed?.moved();
    this.report();
    this.schedule();
  }
  /** The same, for every movement of a finger or a wheel. They come more often than the screen is drawn. */
  protected follow() { this.apply(); }
  /** Lays pages out at the new scale after zooming, which makes them redraw sharply. */
  protected settle() {
    if (this.view.s === this.S) return;
    this.S = this.view.s;
    this.detailDue = true;
    this.layout();
    this.apply();
  }
  /** Pages on the screen, or within `margin` pixels of it. */
  protected shown(margin = 0) {
    const { s, tx, ty } = this.view;
    if (this.sideways) {
      margin *= this.W / this.H;
      return this.views.filter(v => tx + (v.mid + v.page.w / 2) * s > -margin && tx + (v.mid - v.page.w / 2) * s < this.W + margin);
    }
    return this.views.filter(v => ty + (v.top + v.page.h) * s > -margin && ty + v.top * s < this.H + margin);
  }
  /** The parts of these pages that are on the screen, or within `margin` pixels of it. */
  private strips(views: PageView[], margin = 0): [PageView, Strip][] {
    const { s, ty } = this.view;
    return views.flatMap(v => (v.strips.length === 1 ? v.strips : v.strips.filter(p => ty + (v.top + p.to) * s > -margin && ty + (v.top + p.from) * s < this.H + margin)).map((p): [PageView, Strip] => [v, p]));
  }
  protected report() {
    const { s, ty } = this.view, middle = (this.H * 0.4 - ty) / s;
    let page = this.now;
    if (!this.sideways) this.views.forEach((v, i) => { if (!i || v.top <= middle) page = i; });
    this.say({ page, pages: this.views.length, scale: Math.round(s / this.fitScale() * 100) / 100, fit: this.fitting });
  }
  protected say(where: Pick<SurfaceState, 'page' | 'pages' | 'scale' | 'fit' | 'board'>) {
    const next: SurfaceState = {
      ...where,
      selection: this.selectionState(), words: this.wordsState(), clipboard: clip().length > 0,
      tape: this.shown().some(v => tapesOf(this.doc.ink(v.page.id) ?? []).length > 0),
    };
    const { scale } = next, key = JSON.stringify({ ...next, scale: 0 }), { told } = this, now = performance.now();
    if (key === this.state) {
      if (scale === told.scale) return;
      // The number changes in every frame while you zoom, and each time all bars are drawn again. A few times in a second is enough.
      if (now - told.at < 110) { told.timer ||= window.setTimeout(() => { told.timer = 0; this.report(); }, 110); return; }
    }
    this.state = key; told.scale = scale; told.at = now;
    this.tell(next);
  }

  /* ---------- drawing pages ---------- */
  private targetRes(v: PageView, s = this.S) { return Math.min(s * this.dpr, Math.sqrt(MAX_PIXELS / (v.page.w * (v.to - v.from)))); }
  private dropCanvas(v: PageView) { for (const s of v.strips) this.dropStrip(s); }
  private dropStrip(s: Strip) {
    if (s.canvas) { free(s.canvas); s.canvas.remove(); s.canvas = null; s.res = 0; s.drawn = 0; }
    if (this.job?.strip === s) this.dropJob();
  }
  private dropJob() { if (this.job) { free(this.job.canvas); this.job = null; } }
  private dropDetail() {
    const d = this.detail;
    if (d) { d.canvas.remove(); free(d.canvas); if (d.base) free(d.base); this.detail = null; }
  }
  protected schedule() { this.raf ||= requestAnimationFrame(this.tick); }
  private tick = () => { this.raf = 0; this.refresh(); if (!this.live) this.pump(); };   // the pen comes first; this continues when it lifts
  /** What has to be on the screen in this frame, also while the pen is down. */
  protected refresh() {}

  /** Draws whatever is missing, a little per frame so moving and writing never wait for it. */
  protected pump() {
    const moving = this.motion !== 0 || (this.gesture?.moved ?? false) || this.view.s !== this.S;
    const near = this.shown(this.H * 0.8), visible = this.shown(), close = this.strips(near, this.H * 0.8);
    // Let go of pages that are far away. While moving, wait a little longer in case we come back.
    const far = this.H * (moving ? 1.8 : 0.8), wanted = new Set(this.strips(this.shown(far), far).map(([, s]) => s));
    for (const v of this.views) for (const s of v.strips) if (s.canvas && !wanted.has(s)) this.dropStrip(s);
    if (!moving) this.doc.keepOnly(new Set(this.shown(this.H * 3).map(v => v.page.id)), this);
    if (this.job?.strip && !close.some(([, s]) => s === this.job!.strip)) this.dropJob();
    if (this.typed?.show(near)) this.schedule();

    const until = performance.now() + (moving ? 4 : 9);
    for (;;) {
      const job = this.job ??= this.nextJob(visible, close, moving);
      if (!job) break;
      if (job.pv && job.pv.version !== job.version) { this.dropJob(); continue; }
      if (job.pv && job.base && !job.base.width) { this.dropJob(); continue; }   // its slide picture was let go
      const began = performance.now();
      while (job.at < job.steps.length && performance.now() < until) job.steps[job.at++]();
      keep(timings.render, performance.now() - began, 500);
      if (job.at < job.steps.length) { this.schedule(); return; }
      this.job = null;
      job.done();
      if (performance.now() >= until) { this.schedule(); return; }
    }
    this.slides.want(this.wants);
    if (moving) return;
    this.keepSlides(visible, near);
    if (tools().tool === 'text') for (const v of visible) this.readText(v.page);
    if (this.detailDue && !this.wants.length) this.schedule();   // otherwise the slide pictures wake it up
  }
  /** Slide pictures are needed for as long as ink on them can change, so the ones on the screen always stay. */
  private keepSlides(visible: PageView[], near: PageView[]) {
    const keep: Want[] = [...this.wants, ...this.crops];
    let pixels = 0;
    for (const v of new Set([...visible, ...near])) if (v.page.slide) {
      const res = v.res || this.targetRes(v);
      pixels += v.page.slide.w * v.page.slide.h * res * res;
      if (visible.includes(v) || pixels < SLIDE_PIXELS) keep.push({ slide: v.page.slide, res }, { slide: v.page.slide, res: this.targetRes(v) });
    }
    this.slides.keep(keep);
  }
  private nextJob(visible: PageView[], close: [PageView, Strip][], moving: boolean): Job | null {
    this.wants = []; this.crops = [];
    const first = this.strips(visible), before = new Set(first.map(([, s]) => s));
    for (const [v, strip] of [...first, ...close.filter(([, s]) => !before.has(s))]) {
      const { slide } = v.page, res = this.targetRes(v, moving && !slide ? this.view.s : this.S);
      const stale = strip.drawn !== v.version || Math.abs(strip.res - res) > 1e-6;
      if (strip.canvas && (moving || !stale)) {
        if (slide && !moving && visible.includes(v) && !this.slides.get({ slide, res })) this.wants.push({ slide, res });
        continue;
      }
      const inks = this.doc.ink(v.page.id), base = slide ? this.slides.get({ slide, res }) : null;
      if (slide && !base) this.wants.push({ slide, res, later: !visible.includes(v) });
      if (inks && base !== undefined) return this.pageJob(v, strip, res, inks, base);
      if (inks) continue;
      this.doc.load(v.page.id).then(() => { this.detailDue = true; this.schedule(); }, error => console.error(error));
    }
    // Once everything is still, sharpen what is on the screen.
    if (moving || !this.detailDue || performance.now() - this.quietSince < 70) return null;
    this.detailDue = false;
    const res = this.S * this.dpr;
    if (visible.every(v => this.targetRes(v) >= res * 0.98)) { this.dropDetail(); return null; }
    for (const v of visible) if (v.page.slide) {
      const crop = this.crop(v, res);
      if (crop) this.crops.push({ slide: v.page.slide, res, crop });
    }
    const missing = this.crops.filter(w => !this.slides.get(w));
    if (missing.length) { this.wants.push(...missing); this.detailDue = true; return null; }
    return visible.every(v => this.doc.ink(v.page.id)) ? this.detailJob(visible, res) : null;
  }
  /** Where the sharp canvas has its corner on a page, in its own pixels. Always whole pixels. */
  private corner(v: PageView): Point { return { x: Math.round((v.x + this.view.tx) * this.dpr), y: Math.round((v.y + this.view.ty) * this.dpr) }; }
  /** The part of a slide that is on the screen, in pixels at `res`. */
  private crop(v: PageView, res: number): Crop | null {
    const c = this.corner(v), slide = v.page.slide!, x = Math.max(0, -c.x), y = Math.max(0, -c.y);
    const w = Math.min(Math.round(slide.w * res), this.wet.width - c.x) - x, h = Math.min(Math.round(slide.h * res), this.wet.height - c.y) - y;
    return w > 0 && h > 0 ? { x, y, w, h } : null;
  }
  private pageJob(v: PageView, strip: Strip, res: number, inks: Ink[], base: HTMLCanvasElement | null): Job {
    const canvas = document.createElement('canvas'), version = v.version, start = Math.round(strip.from * res), whole = v.strips.length === 1;
    canvas.width = Math.round(v.page.w * res); canvas.height = Math.round(strip.to * res) - start;
    const t: Target = { ctx: canvas.getContext('2d', { alpha: false })!, res, x: 0, y: -start, base };
    return {
      pv: v, strip, canvas, base, version, at: 0, steps: this.steps(t, v.page, inks, whole ? null : { x0: 0, y0: strip.from, x1: v.page.w, y1: strip.to }),
      done: () => {
        const old = strip.canvas;
        strip.canvas = canvas; strip.res = res; strip.drawn = version;
        this.placeStrip(v, strip);
        v.el.prepend(canvas);
        if (old) { old.remove(); free(old); }
        this.sign(v); this.report();
      },
    };
  }
  private detailJob(visible: PageView[], res: number): Job {
    const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d')!;
    canvas.width = this.wet.width; canvas.height = this.wet.height; canvas.className = 'detail';
    // The corner of the screen in page units, matching the pages' whole-pixel positions.
    const { tx, ty } = this.view, x = -tx / this.S, y = -ty / this.S;
    const versions = visible.map(v => v.version), steps: (() => void)[] = [];
    let base: HTMLCanvasElement | null = null;
    for (const v of visible) {
      const crop = v.page.slide && this.crop(v, res), picture = crop && this.slides.get({ slide: v.page.slide!, res, crop }), c = this.corner(v);
      if (crop && picture) {
        if (!base) { base = document.createElement('canvas'); base.width = canvas.width; base.height = canvas.height; }
        base.getContext('2d')!.drawImage(picture, c.x + crop.x, c.y + crop.y);
      }
    }
    for (const v of visible) {
      const t: Target = { ctx, res, x: (v.x + tx) * this.dpr, y: (v.y + ty) * this.dpr, base };
      const area = { x0: -t.x / res, y0: -t.y / res, x1: (canvas.width - t.x) / res, y1: (canvas.height - t.y) / res };
      steps.push(...this.steps(t, v.page, this.doc.ink(v.page.id)!, area));
    }
    return {
      pv: null, strip: null, canvas, base, version: 0, at: 0, steps,
      done: () => {
        // Something changed or moved while drawing: throw this one away and start again.
        if (this.detailDue || visible.some((v, i) => v.version !== versions[i])) { free(canvas); if (base) free(base); this.detailDue = true; return; }
        this.dropDetail();
        this.detail = { canvas, base, x, y, res };
        this.placeDetail();
        this.world.insertBefore(canvas, this.end);
      },
    };
  }
  /** Splits drawing a page into small pieces. */
  private steps(t: Target, page: PageRec, inks: Ink[], area: Box | null): (() => void)[] {
    const list = layered(inks.filter(i => (!area || hits(i.box, area)) && !this.lifted?.has(i))), out: (() => void)[] = [];
    const within = (f: (area: Box) => void) => { t.ctx.save(); const a = clipTo(t, page, area); if (a) f(a); t.ctx.restore(); };
    out.push(() => within(a => drawSheet(t, page, a)));
    for (let i = 0; i < list.length; i += 24)
      out.push(() => within(() => { for (const ink of list.slice(i, i + 24)) drawInk(t, ink, page.paper.color); }));
    return out;
  }

  /** Every canvas that currently shows a page. */
  private targets(v: PageView): Target[] {
    const out: Target[] = [], d = this.detail, { slide } = v.page;
    for (const s of v.strips) if (s.canvas) out.push({ ...targetOf(s.canvas, s.res, slide && this.slides.get({ slide, res: s.res })), y: -Math.round(s.from * s.res) });
    if (d) out.push({ ctx: d.canvas.getContext('2d')!, res: d.res, base: d.base, x: (v.x / this.S - d.x) * d.res, y: (v.y / this.S - d.y) * d.res });
    return out;
  }
  private inkChanged = (c: InkChange) => this.redraw(c);
  protected redraw(c: InkChange) {
    const v = this.views.find(p => p.page.id === c.page), inks = this.doc.ink(c.page);
    if (!v || !inks) return;
    const current = v.strips.filter(s => s.canvas && s.drawn === v.version);
    v.version++;
    if (this.job && !this.job.pv) { this.dropJob(); this.detailDue = true; }
    const complete = this.repaint(v, c.box, c.added);
    if (complete) for (const s of current) s.drawn = v.version;   // these canvases were up to date and still are
    this.stillChosen(c.page);
    this.sign(v);
    this.schedule();
  }
  /** Undo and erasing can take away ink that is selected. */
  protected stillChosen(page: string) {
    if (this.selected?.page !== page || this.lifted) return;
    const v = this.viewOf(page), all = new Set(v && this.thingsOn(v));
    if (!this.selected.inks.every(i => all.has(i))) this.select(null);
  }
  protected linked(v: PageView) { return linksOf(this.docOf(v).ink(v.page.id) ?? [], i => i); }
  /** Shows which handwriting is a link. */
  protected sign(v: PageView) {
    const { w, h } = v.page, part = (a: number, all: number) => `${a / all * 100}%`;
    signLinks(v.el, this.linked(v), b => ({ left: part(b.x0, w), top: part(b.y0, h), width: part(b.x1 - b.x0, w), height: part(b.y1 - b.y0, h) }));
  }
  /** Returns false when a slide's picture is not ready, so that the page has to be drawn again later. */
  protected repaint(v: PageView, box: Box | null, added?: Ink[]) {
    const inks = this.doc.ink(v.page.id);
    let complete = true;
    if (!inks) return false;
    // New ink goes on top of the picture. Highlighter and fills belong under the ink, and tape over it, so those need a repaint.
    const quick = added?.every(i => goesOnTop(i.rec) && (i.rec.pen === 'tape' || !tapesOf(inks).some(t => hits(t.box, i.box))));
    for (const t of this.targets(v)) {
      if (!quick && v.page.slide && !t.base) { complete = false; continue; }
      if (!quick) { paint(t, v.page, inks, box, this.lifted ?? undefined); continue; }
      t.ctx.save();
      if (clipTo(t, v.page, box)) for (const i of added!) drawInk(t, i, v.page.paper.color);
      t.ctx.restore();
    }
    return complete;
  }
  private pagesChanged = () => this.rebuild();
  protected rebuild() {
    const pages = this.doc.pages;
    if (pages.length === this.views.length && pages.every((p, i) => this.views[i].page === p)) return;
    if (this.selected && !this.doc.page(this.selected.page)) this.select(null);
    if (this.words && !this.doc.page(this.words.page)) this.selectWords(null);
    if (this.loose) { this.stopMotion(); this.fingers.clear(); this.gesture = null; }   // not while pages move
    const at = this.position(), fitting = this.fitting;   // stay here, even if pages were added or removed above
    // A page that only got longer keeps its sharp picture: the pen may be about to write there again.
    const d = this.detail, longer = this.views.findIndex((v, i) => v.page !== pages[i]), v = this.views[longer];
    const only = d && v && pages.length === this.views.length && pages.every((p, i) => i === longer || p === this.views[i].page)
      && pages[longer].id === v.page.id && pages[longer].paper === v.page.paper && pages[longer].w === v.page.w && pages[longer].h > v.page.h && sheetOf(pages[longer]) === sheetOf(v.page);
    if (!only || (!this.sideways && v.top + v.page.h + GAP < d.y + d.canvas.height / d.res)) this.dropDetail();
    this.buildPages();
    if (fitting) this.view.s = this.S = this.fitScale();
    this.layout();
    this.drawMarks();
    this.goBack(at);
    this.detailDue = true;
    this.apply();
  }

  /* ---------- moving around ---------- */
  /** The page at the top of the screen and how far it is scrolled, to come back to later. */
  position(): (Spot & { offset: number }) | null {
    const v = this.sideways ? this.views[this.now] : this.shown()[0];
    return v ? { page: v.page.id, offset: (this.view.ty + v.top * this.view.s) / this.view.s } : null;
  }
  protected goBack(at: Spot | null) {
    const v = at && this.views.find(p => p.page.id === at.page);
    if (this.sideways) {
      if (v) this.now = this.views.indexOf(v);
      this.loose = false;
      const s = this.fitting ? this.fitScale() : this.view.s;   // pages can differ in size
      if (s !== this.S) { this.view.s = this.S = s; this.layout(); }
    }
    if (v) this.view.ty = at.offset === undefined ? this.above - v.top * this.view.s : (at.offset - v.top) * this.view.s;
  }
  /** Goes straight to a place, for links and the way back from them. */
  jumpTo(at: Spot) { this.stopMotion(); this.goBack(at); this.apply(); this.rest(); }
  goTo(index: number) {
    if (this.sideways) { this.turn(index); return; }
    const v = this.views[Math.max(0, Math.min(this.views.length - 1, index))];
    if (v) this.glide({ ...this.view, ty: this.above - v.top * this.view.s });
  }
  /** Brings a place into view if it is off the screen, for undo and redo. */
  reveal(at?: Place, edge = 24) {
    const v = at && this.views.find(p => p.page.id === at.page);
    if (!v) return;
    if (this.sideways && this.views[this.now] !== v) { this.turn(this.views.indexOf(v), at.box?.y0 ?? 0); return; }
    const { s, ty } = this.view, box = at.box ?? { y0: 0, y1: 0 }, y0 = ty + (v.top + box.y0) * s, y1 = ty + (v.top + box.y1) * s;
    const x0 = this.view.tx + (v.x / this.S + (at.box?.x0 ?? 0)) * s, wide = v.page.w * s > this.W;   // only then can it be off to the side
    const above = y1 <= edge || y0 >= this.H - edge, beside = wide && at.box && (x0 < 8 || x0 > this.W - 40);
    if (above || beside) this.glide({ ...this.view, ...(above && { ty: this.H * 0.35 - (v.top + box.y0) * s }), ...(beside && { tx: this.view.tx + this.W * 0.3 - x0 }) });
  }
  fit() { this.glide(this.zoomed(this.view, this.fitScale(), this.W / 2, this.H * 0.3)); }
  zoomBy(k: number) { this.glide(this.zoomed(this.view, this.view.s * k, this.W / 2, this.H / 2)); }
  protected zoomed(from: View, scale: number, x: number, y: number): View {
    const s = Math.max(this.minScale(from), Math.min(MAX_SCALE, scale)), k = s / from.s;
    return { s, tx: x - (x - from.tx) * k, ty: y - (y - from.ty) * k };
  }
  protected glide(to: View) {
    this.stopMotion();
    const from = { ...this.view }, began = performance.now(), ms = matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : 260;
    const step = (now: number) => {
      const t = Math.min(1, Math.max(0, (now - began) / ms)), e = 1 - (1 - t) ** 3, mix = (a: number, b: number) => a + (b - a) * e;
      this.view = t === 1 ? { ...to } : { s: mix(from.s, to.s), tx: mix(from.tx, to.tx), ty: mix(from.ty, to.ty) };
      if (t === 1) this.loose = false;
      this.apply();
      if (t < 1) { this.motion = requestAnimationFrame(step); return; }
      this.motion = 0;
      this.rest();
    };
    this.motion = requestAnimationFrame(step);
  }
  /** The pen is down or was a moment ago, so what touches a button now is a resting hand. */
  get writing() { return !!this.live || performance.now() - this.lastPen < PALM_MS; }
  /** Movement has ended: make everything sharp again. */
  protected rest() {
    if (Math.abs(this.view.s / this.fitScale() - 1) < 0.04 && !this.fitting) return this.fit();
    this.settle();
    this.detailDue = true;
    this.schedule();
  }
  protected stopMotion() { this.wheelTo = null; if (this.motion) { cancelAnimationFrame(this.motion); this.motion = 0; } }
  /** Keeps moving after a flick, slowing down the way iPad scrolling does. */
  private coast(vx: number, vy: number) {
    let prev = performance.now(), { tx, ty } = this.view;   // exact values, since the view is rounded
    const step = (now: number) => {
      const dt = Math.min(40, Math.max(0, now - prev)), slow = 0.998 ** dt; prev = now;
      tx += vx * dt; ty += vy * dt; vx *= slow; vy *= slow;
      this.view.tx = tx; this.view.ty = ty;
      this.apply();
      if (Math.abs(this.view.tx - tx) > 1) { vx = 0; tx = this.view.tx; }   // reached an edge
      if (Math.abs(this.view.ty - ty) > 1) { vy = 0; ty = this.view.ty; }
      if (Math.hypot(vx, vy) < 0.03) { this.motion = 0; this.rest(); return; }
      this.motion = requestAnimationFrame(step);
    };
    this.motion = requestAnimationFrame(step);
  }
  private wheel = (e: WheelEvent) => {
    e.preventDefault();
    if (this.live || (this.loose && e.ctrlKey)) return;
    const unit = e.deltaMode === 1 ? 20 : 1, zooms = e.ctrlKey || e.metaKey, by = e.deltaY * unit, x = e.clientX - this.left, y = e.clientY - this.topEdge;
    // The wheel of a mouse comes in big steps, which are made smooth. A touchpad sends many small ones, which are smooth already.
    if (zooms && Math.abs(by) >= 40 && !this.sideways) {
      const from = this.motion && this.wheelTo || this.view, to = this.zoomed(from, from.s * Math.exp(-Math.sign(by) * Math.max(1, Math.min(3, Math.abs(by) / 100)) * 0.42), x, y);
      this.glide(to); this.wheelTo = to;
      return;
    }
    if (!this.loose) this.stopMotion();
    if (this.sideways && !zooms && this.wheelTurns(e, (e.shiftKey ? e.deltaY : e.deltaX) * unit, (e.shiftKey ? 0 : e.deltaY) * unit)) return;
    if (zooms) this.view = this.zoomed(this.view, this.view.s * Math.exp(-by * 0.008), x, y);
    else { this.view.tx -= (e.shiftKey ? e.deltaY : e.deltaX) * unit; this.view.ty -= (e.shiftKey ? 0 : e.deltaY) * unit; }
    this.follow();
    clearTimeout(this.wheelTimer);
    this.wheelTimer = window.setTimeout(() => this.rest(), 140);
  };

  /* ---------- pages side by side ---------- */
  get across() { return this.sideways; }
  set across(on: boolean) {
    if (on === this.sideways) return;
    if (this.live) { this.live.action.end(true); this.live = null; this.pen(false); }
    this.stopMotion();
    const at = this.position(), fitting = this.fitting;
    this.sideways = on; this.loose = false;
    if (on) this.now = Math.max(0, this.views.findIndex(v => v.page.id === at?.page));
    this.dropDetail();
    this.buildPages();
    for (const v of this.views) if (!on) v.mid = 0;
    if (fitting) this.view.s = this.fitScale();
    this.S = this.view.s;
    this.layout();
    this.goBack(at);
    this.detailDue = true;
    this.apply();
  }
  /** Where a page is at rest: in the middle when it fits the screen, and otherwise at its top. */
  private restY(v: PageView, s: number) { const room = this.H - v.page.h * s; return room > 0 ? room / 2 : this.bare(v) ? 0 : TOP; }
  /** How far the view can move on one page. Below the last page there is room for the button to add one. */
  private bounds(i: number, s: number) {
    const v = this.views[i], side = this.bare(v) ? 0 : SIDE, y1 = this.restY(v, s) - v.top * s, end = this.H - (v.top + v.page.h) * s, fits = this.H >= v.page.h * s;
    const y0 = Math.min(y1, i === this.views.length - 1 ? end - BOTTOM : fits ? y1 : end - (side && TOP)) - this.hidden;
    const x = this.W / 2 - v.mid * s, slack = Math.max(0, v.page.w * s / 2 + side - this.W / 2);
    return { x0: x - slack, x1: x + slack, y0, y1 };
  }
  /** Moves a page that is off the screen up or down, so that it comes in at its top and not as far down as this one is. */
  private lineUp(i: number, s = this.view.s) {
    const v = this.views[i];
    if (!v || i === this.now || this.shown().includes(v)) return;
    v.top = (this.restY(v, s) - this.view.ty) / this.view.s; v.y = this.snap(v.top * this.S);
    v.el.style.top = `${v.y}px`;
    if (i === this.views.length - 1) this.placeEnd();
  }
  /** Goes to a page: to its top, its end, or a place on it in page units. The page beside this one slides in, others are just shown. */
  private turn(to: number, place: 'top' | 'end' | number = 'top') {
    const i = Math.max(0, Math.min(this.views.length - 1, to)), v = this.views[i], step = i - this.now;
    const zoomed = (this.loose ? this.goal : this.view).s > this.fitScale() * 1.02, s = zoomed ? (this.loose ? this.goal : this.view).s : this.fitOf(v);
    this.stopMotion();
    this.lineUp(i, s);
    this.now = i;
    const b = this.bounds(i, s), y = place === 'top' ? b.y1 : place === 'end' ? Math.max(b.y0, Math.min(b.y1, this.H - (v.top + v.page.h) * s - TOP)) : this.H * 0.35 - (v.top + place) * s;
    const view = { s, tx: step > 0 ? b.x1 : step < 0 ? b.x0 : Math.max(b.x0, Math.min(b.x1, this.view.tx)), ty: Math.max(b.y0, Math.min(b.y1, y)) };
    if (Math.abs(step) < 2) { this.loose = true; this.goal = view; this.glide(view); return; }
    this.loose = false; this.view = view;
    this.apply(); this.rest();
  }
  /** Whether a finger that starts to move turns the page. Only one finger does, sideways, on a page that cannot move further that way itself. The pen never does. */
  private mayTurn(e: PointerEvent, dx: number, dy: number) {
    if (!this.sideways || this.fingers.size > 1 || e.pointerType === 'pen') return false;
    const b = this.bounds(this.now, this.view.s), { tx } = this.view;
    if (!this.loose && (Math.abs(dx) < Math.abs(dy) * 1.3 || (dx > 0 ? tx < b.x1 - 1 : tx > b.x0 + 1))) return false;
    this.lineUp(this.now - 1); this.lineUp(this.now + 1);
    return true;
  }
  /** The page follows the finger, up to the next one. At the first and the last page it holds back. */
  private swipe(base: View, dx: number) {
    const { s } = this.view, b = this.bounds(this.now, s), at = base.tx + dx, over = at > b.x1 ? at - b.x1 : at < b.x0 ? at - b.x0 : 0;
    const beside = this.views[this.now - Math.sign(over)], most = beside ? Math.abs(beside.mid - this.views[this.now].mid) * s : 0;
    if (!this.loose) this.goal = { ...this.view };
    this.loose = true;
    this.view.tx = at - over + (beside ? Math.max(-most, Math.min(most, over)) : over * 0.3);
    this.apply();
  }
  private endSwipe(g: Gesture, e: PointerEvent, cancelled: boolean) {
    const b = this.bounds(this.now, this.view.s), { tx } = this.view, over = tx > b.x1 ? tx - b.x1 : tx < b.x0 ? tx - b.x0 : 0;
    const last = g.trail[g.trail.length - 1], first = g.trail.find(p => last.t - p.t < 90), dt = first ? last.t - first.t : 0, moved = last ? last.x - g.mx : 0;
    const speed = first && dt > 8 && e.timeStamp - last.t < 60 ? (last.x - first.x) / dt : 0;
    // Just after writing it may be the hand, so then a small flick is not enough.
    const flick = Math.abs(speed) > 0.3 && speed * moved > 0 && Math.abs(moved) > 20 && (g.again || speed * over > 0) && g.began - this.lastPen > 900;
    const way = flick ? Math.sign(speed) : !g.again && Math.abs(over) > this.W * 0.3 && speed * over >= 0 ? Math.sign(over) : 0;
    if (!cancelled && g.turns && way && this.views[this.now - way]) { this.turn(this.now - way); return; }
    this.loose = true;
    this.glide(g.again || !g.moved ? this.goal : { ...this.view, tx: tx - over, ty: Math.max(b.y0, Math.min(b.y1, this.view.ty)) });
  }
  /** A second finger came. Just after a swipe began it is a pinch after all. */
  private stopTurn() {
    const b = this.bounds(this.now, this.view.s), { tx } = this.view;
    if (tx > b.x1 + 40 || tx < b.x0 - 40) return false;
    this.gesture!.turns = false; this.loose = false;
    this.apply();
    return true;
  }
  /** Turns the page with the wheel or a touchpad: sideways, or by going on where a page ends. One movement turns one page. */
  private wheelTurns(e: WheelEvent, dx: number, dy: number) {
    const w = this.burst, b = this.bounds(this.now, this.view.s), { tx, ty } = this.view, across = Math.abs(dx) > Math.abs(dy);
    if (e.timeStamp - w.at > 180) this.burst = { at: 0, pull: 0, turned: false, top: ty > b.y1 - 2, bottom: ty < b.y0 + 2 };
    const now = this.burst;
    now.at = e.timeStamp;
    if (now.turned || this.loose) return true;
    const on = across ? (dx > 0 ? tx < b.x0 + 1 : tx > b.x1 - 1) : dy > 0 ? now.bottom : now.top, d = across ? dx : dy, to = this.now + Math.sign(d);
    if (!on || !this.views[to]) return false;
    now.pull += d;
    if (Math.abs(now.pull) > 50) { now.turned = true; this.turn(to, across || d > 0 ? 'top' : 'end'); }
    return true;
  }
  /** Moves with the keys of a keyboard. Gives false for keys that do nothing here. */
  key(k: string) {
    const down = k === 'arrowdown' || k === 'pagedown', page = k.startsWith('page');
    if (this.sideways && (k === 'arrowleft' || k === 'arrowright')) { const to = this.now + (k === 'arrowright' ? 1 : -1); if (this.views[to]) this.turn(to); return true; }
    if (k === 'home' || k === 'end') { this.goTo(k === 'end' ? this.views.length - 1 : 0); return true; }
    if (!page && !k.startsWith('arrow')) return false;
    if (!page && !down && k !== 'arrowup') return false;
    if (this.loose) return true;
    const ty = this.view.ty - (page ? this.H * 0.86 : 90) * (down ? 1 : -1);
    if (this.sideways) {
      const b = this.bounds(this.now, this.view.s), at = this.view.ty, to = this.now + (down ? 1 : -1);
      if (page && (down ? at < b.y0 + 2 : at > b.y1 - 2)) { if (this.views[to]) this.turn(to, down ? 'top' : 'end'); return true; }
      this.glide({ ...this.view, ty: Math.max(b.y0, Math.min(b.y1, ty)) }); return true;
    }
    this.glide({ ...this.view, ty });
    return true;
  }

  /* ---------- typed text ---------- */
  /** A tap with a finger or a click of the mouse, on a place where nothing else wants it. */
  protected tapAt(p: Point, mouse: boolean) {
    const before = this.lastTap, now = performance.now();
    this.lastTap = null;
    if (this.live || this.hushed || this.taps.busy) return;
    if (this.selected || this.words) { this.clearSelection(); return; }   // the first tap only lets go of what is chosen
    const v = this.pageAt(p.y), at = v && this.toPage(v)(p);
    if (!v || !at || !hits({ x0: at.x, y0: at.y, x1: at.x, y1: at.y }, this.paperOf(v))) { this.typed?.leave(); return; }
    // A finger types with a double tap: one light touch may be the hand, and the keyboard would cover half the screen.
    const again = !mouse && !!before && now - before.t < TWICE_MS && Math.hypot(p.x - before.x, p.y - before.y) < TWICE_MOVE;
    if (!mouse && !again) this.lastTap = { ...p, t: now };
    const tap: TapAt = { page: v.page, el: v.el, ...at, cx: p.x + this.left, cy: p.y + this.topEdge, mouse, again };
    if (this.typed) this.typed.tap(tap); else if (!this.reads && (mouse || again)) this.onType(tap);
  }
  /** Which page is at a place in the window. */
  placeAt(cx: number, cy: number): TapAt | null {
    this.locate();
    const p = { x: cx - this.left, y: cy - this.topEdge }, v = this.pageAt(p.y);
    return v ? { page: v.page, el: v.el, ...this.toPage(v)(p), cx, cy, mouse: true } : null;
  }
  get scale() { return this.view.s; }
  sheetOf(page: string) { return this.views.find(v => v.page.id === page)?.el; }
  wake() { this.schedule(); }
  /** Moves the pages a little, so that the place where you type stays on the screen. */
  nudge(dx: number, dy: number) { if (this.live || this.gesture?.moved) return; this.stopMotion(); this.view.tx += dx; this.view.ty += dy; this.apply(); this.detailDue = true; }
  /** The on-screen keyboard covers this much. Pages can then be moved up that far more. */
  cover(px: number) { if (px === this.hidden) return; this.hidden = px; if (!this.loose) this.apply(); }
  /** What is chosen turned out to have another size, or is gone. */
  reframe() {
    const sel = this.selected;
    if (!sel || this.lifted) return;
    const v = this.viewOf(sel.page), all = new Set(v && this.thingsOn(v));
    if (sel.inks.every(i => all.has(i))) this.select(sel.inks); else if (!v || this.docOf(v).ink(sel.page)) this.select(null);
  }
  /** With the mouse a click is for typing, so a pen only starts to write once the mouse moves, or is held still for a moment. */
  private orTap(e: PointerEvent, start: () => Action | null): Action {
    const p = this.at(e);
    let action: Action | null = null;
    return {
      move: events => { const q = this.at(events[events.length - 1]); if (!action) { if (Math.hypot(q.x - p.x, q.y - p.y) < 3) return; action = start(); } action?.move(events); },
      end: cancelled => {
        if (!action && !cancelled && performance.now() - e.timeStamp > 400) action = start();
        if (action) action.end(cancelled); else if (!cancelled) this.tapAt(p, true);
      },
    };
  }

  /* ---------- fingers ---------- */
  private fingerDown(e: PointerEvent, own = false) {
    this.single = !this.gesture && !this.motion && !this.live && Math.max(e.width, e.height) < FINGER && !this.taps.busy; this.own = own;
    if (this.panPen !== null && e.pointerId !== this.panPen) return;   // a hand resting while the pen reads
    keep(timings.touches, `${Math.round(e.width)}x${Math.round(e.height)}${this.live ? ' while writing' : ''}`, 60);
    if (this.live) return;   // a resting hand
    const since = e.timeStamp - this.lastPen;
    if (since < PALM_MS) { this.early = { id: since < HAND_MS || (this.early && e.timeStamp - this.early.t < FLICK_MS) ? null : e.pointerId, x: e.clientX, y: e.clientY, t: e.timeStamp }; return; }
    this.takeFinger(e, own);
  }
  /** Moves that begin right after writing: a small touch that goes somewhere at once is a finger, not a hand. */
  private late(e: PointerEvent) {
    const w = this.early;
    if (!w || w.id !== e.pointerId) return;
    if (this.live || e.timeStamp - w.t > FLICK_MS || Math.max(e.width, e.height) > FINGER) { this.early = null; return; }
    if (Math.hypot(e.clientX - w.x, e.clientY - w.y) > 22) { this.early = null; this.takeFinger(e); this.calm = false; }
  }
  private takeFinger(e: PointerEvent, own = false) {
    if (this.gesture?.turns && !this.stopTurn()) return;
    if (!own) this.host.setPointerCapture(e.pointerId);   // in the text, the finger may only want to put the cursor somewhere
    this.locate();
    this.calm = !this.motion && !this.fingers.size && e.width < 60;   // stopping the pages, two fingers or a resting hand is not a tap
    this.stopMotion();
    this.fingers.set(e.pointerId, { x: e.clientX - this.left, y: e.clientY - this.topEdge });
    this.startGesture(this.gesture ?? { from: { ...this.view }, began: e.timeStamp, moved: false });
  }
  private startGesture({ from, began, moved, turns }: Pick<Gesture, 'from' | 'began' | 'moved' | 'turns'>) {
    if (this.loose && this.fingers.size > 1) { this.loose = false; this.apply(); }   // a pinch is about one page
    this.gesture = { from, began, moved, turns, again: turns && this.loose, base: { ...this.view }, trail: [], ...this.pinchOf() };
  }
  /** The middle point of the fingers, and how far apart they are. */
  private pinchOf() {
    const [a, b] = this.fingers.values();
    return b ? { mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, pinch: Math.max(20, Math.hypot(a.x - b.x, a.y - b.y)) } : { mx: a.x, my: a.y, pinch: 0 };
  }
  private fingerMove(e: PointerEvent) {
    const f = this.fingers.get(e.pointerId), g = this.gesture;
    if (!f || !g) return;
    f.x = e.clientX - this.left; f.y = e.clientY - this.topEdge;
    const now = this.pinchOf(), dx = now.mx - g.mx, dy = now.my - g.my;
    if (!g.moved) {
      // Start from here, so the page does not jump by the distance it took to notice.
      if (Math.hypot(dx, dy) <= 7 && Math.abs(now.pinch - g.pinch) <= 7) return;
      if (this.own && e.timeStamp - g.began > 250) { this.fingers.clear(); this.gesture = null; return; }   // choosing words, not scrolling
      this.startGesture({ ...g, moved: true, turns: this.mayTurn(e, dx, dy) });
      return;
    }
    if (g.turns) { this.swipe(g.base, dx); keep(g.trail, { t: e.timeStamp, x: now.mx, y: now.my }, 12); return; }
    if (g.pinch && !g.shut && g.base.s <= this.fitScale() * 1.02 && now.pinch / g.pinch < 0.6) { g.shut = true; this.pinchedShut(); }
    const z = g.pinch ? this.zoomed(g.base, g.base.s * now.pinch / g.pinch, g.mx, g.my) : g.base;
    this.view = { s: z.s, tx: z.tx + dx, ty: z.ty + dy };
    keep(g.trail, { t: e.timeStamp, x: now.mx, y: now.my }, 12);
    this.follow();
  }
  private fingerUp(e: PointerEvent, cancelled: boolean) {
    const g = this.gesture;
    if (!this.fingers.delete(e.pointerId) || !g) return;
    const took = takingColor() && !g.moved && !cancelled;
    if (took) this.takeColor(this.at(e));
    if (this.fingers.size) { this.startGesture(g); return; }
    this.gesture = null;
    if (took || (!g.moved && this.calm && !this.own && !cancelled && e.timeStamp - g.began < 400 && this.open(this.at(e)))) this.single = false;   // only a tap that nothing else wants is for typing
    if (g.turns || (this.loose && !g.moved)) { this.endSwipe(g, e, cancelled); return; }
    if (!g.moved) {
      // Soon after writing it may be the hand.
      if (this.single && !this.own && !cancelled && e.timeStamp - g.began < 400 && g.began - this.lastPen > 900) { if (e.pointerType === 'touch') this.tapDue = this.at(e); else this.tapAt(this.at(e), true); }
      this.schedule(); return;
    }
    const last = g.trail[g.trail.length - 1], first = g.trail.find(p => last.t - p.t < 90), dt = last && first ? last.t - first.t : 0;
    if (!cancelled && !g.pinch && first && dt > 8 && e.timeStamp - last.t < 60) {
      const vx = (last.x - first.x) / dt, vy = (last.y - first.y) / dt;
      // A mostly vertical flick should not drift sideways.
      if (Math.hypot(vx, vy) > 0.15) { this.coast(Math.abs(vx) < Math.abs(vy) * 0.35 ? 0 : vx, vy); return; }
    }
    this.rest();
  }
  // iPadOS can take a touch away without telling, for example when one of its own gestures begins. The app would go on thinking
  // that the pen is down, and listen to nothing else. So what is down here is compared with what the browser says is there.
  private compare = (e: TouchEvent) => {
    const { fingers, pen } = onGlass(e), { live, panPen } = this, lost = pen === false && (live?.pen || panPen !== null);
    if (e.type === 'touchstart') { if (lost) this.lose(); this.loseFingers(fingers + (this.panPen === null ? 0 : 1)); return; }
    // The end of this touch itself may still be on its way.
    const left = fingers ? [] : [...this.fingers.keys()].filter(id => id !== panPen);
    if (lost || left.length) setTimeout(() => { if (lost && live === this.live && panPen === this.panPen) this.lose(); for (const id of left) if (this.fingers.has(id)) this.loseFinger(id); }, 60);
  };
  /** Ends what the pen was doing as if it lifted, so the stroke is kept. */
  private lose() {
    if (this.panPen !== null) { const id = this.panPen; this.panPen = null; this.loseFinger(id); }
    if (!this.live) return;
    const { action } = this.live;
    this.live = null; this.pen(false);
    action.end(false);
    this.schedule();
  }
  /** Forgets the oldest fingers when there are more here than on the screen. */
  private loseFingers(there: number) { for (const id of [...this.fingers.keys()].slice(0, Math.max(0, this.fingers.size - there))) this.loseFinger(id); }
  private loseFinger(id: number) { const e = new PointerEvent('pointercancel', { pointerId: id, pointerType: 'touch' }); this.fingerUp(e, true); this.taps.up(e, true); }
  /** The pen has landed, so any fingers on the screen are a resting hand: undo what they just did. */
  private rejectPalm(now: number) {
    this.stopMotion();
    clearTimeout(this.wheelTimer);
    const g = this.gesture;
    this.fingers.clear(); this.gesture = null; this.early = null;
    if (g?.moved && (g.turns || now - g.began < 700)) this.view = { ...g.from };
    this.loose = false;
    this.settle();
    this.apply();
  }

  /* ---------- pages, and what is shown on a whiteboard ---------- */
  protected docOf(v: PageView) { return v.doc ?? this.doc; }
  /** The pen went down or up: slides are not drawn meanwhile. */
  protected pen(down: boolean) { this.slides.pen(down); }
  /** How big one unit of a page is on the screen. */
  protected unit(v: PageView) { return this.S * (v.k ?? 1); }
  protected viewOf(page: string): PageView | undefined { return this.views.find(v => v.page.id === page); }
  protected thingsOn(v: PageView) { return this.docOf(v).things(v.page.id); }
  /** What can be written on: the pages on the screen, and on a whiteboard the slides there too. */
  protected fields() { return this.shown(); }
  /** The page that something belongs to which begins at `start` on the screen and covers `box`: this one, or a slide on it. */
  protected homeOf(v: PageView, _start: Point, _box?: Box) { return v; }
  /** Where something goes that was dragged to this place on the screen. */
  protected dropOn(v: PageView, box: Box) { return this.pageAt((box.y0 + box.y1) / 2) ?? v; }
  protected change(removed: Ink[], added: Ink[]) { this.doc.change(removed, added); }
  /** Saves what an eraser has changed on the pages already. */
  protected commit(removed: Ink[], added: Ink[]) { this.doc.commit(removed, added); }
  /** Draws something that is being dragged. */
  protected drawHeld(t: Target, ink: Ink, paper: PaperColor) { drawInk(t, ink, paper); }
  /** What a loop, or a tap, chooses. */
  protected pick(v: PageView, points: Point[], tap: boolean) { return pickedBy(this.thingsOn(v), points.map(this.toPage(v)), tap, 9 / this.unit(v)); }

  /* ---------- pen and mouse ---------- */
  /** Where there is paper to write on, in page units. */
  protected paperOf({ page }: PageView): Box { return { x0: 0, y0: 0, x1: page.w, y1: page.h }; }
  /** Whether the pen can start here: on the page, or just beside it. */
  protected reaches(v: PageView, p: Point) { return Math.abs(p.x - this.view.tx - v.mid * this.S) <= v.page.w * this.S / 2 + 40; }
  /** How thick a pen of this size writes, in page units, and how far an eraser reaches on the screen: finer when zoomed in. */
  protected penSize(size: number) { return size; }
  protected eraserSize(size: number) { return size * Math.min(this.S, 1.6); }
  /** Something was written, with a pen as thick as usual. */
  protected penned() {}
  private down = (e: PointerEvent) => {
    if (onButton(e.target)) return;
    const own = e.pointerType !== 'pen' && !!this.typed?.holds(e.target);
    if (own && e.pointerType === 'touch') { this.fingerDown(e, true); return; }
    if (own) return;
    if (e.pointerType === 'touch') { if (this.live || this.motion) this.taps.no(); this.taps.down(e); this.fingerDown(e); return; }
    this.taps.pen(e.timeStamp);
    if (this.reads) {
      if (e.button > 0) return;
      if (this.panPen !== null) { if (e.pointerType !== 'pen') return; this.lose(); }
      this.rejectPalm(e.timeStamp);
      this.panPen = e.pointerId; this.fingerDown(e);
      return;
    }
    const eraserEnd = e.button === 5;
    if (this.live?.pen && e.pointerType === 'pen') this.lose();   // there is only one pen, so its last stroke is over
    if (this.live || (e.button > 0 && !eraserEnd)) return;
    e.preventDefault();
    this.typed?.leave();
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    this.host.setPointerCapture(e.pointerId);
    this.locate();
    this.rejectPalm(e.timeStamp);
    this.lastPen = e.timeStamp;
    const action = this.actionFor(eraserEnd ? 'eraser' : tools().tool, e);
    if (action) { this.live = { id: e.pointerId, action, pen: e.pointerType === 'pen' }; this.pen(true); }
  };
  private move = (e: PointerEvent) => {
    if (e.pointerType === 'touch' || e.pointerId === this.panPen) { this.taps.move(e); this.late(e); this.fingerMove(e); return; }
    if (!this.live || e.pointerId !== this.live.id) return;
    const began = performance.now(), all = e.getCoalescedEvents?.() ?? [], events = all.length ? all : [e];
    this.lastPen = e.timeStamp;
    this.live.action.move(events);
    const now = performance.now();
    keep(timings.delay, now - events[events.length - 1].timeStamp); keep(timings.draw, now - began);
  };
  private up(e: PointerEvent, cancelled: boolean) {
    if (e.pointerType === 'touch') { this.fingerUp(e, cancelled); this.taps.up(e, cancelled); return; }
    if (e.pointerId === this.panPen) { this.panPen = null; this.fingerUp(e, cancelled); return; }
    if (!this.live || e.pointerId !== this.live.id) return;
    this.lastPen = e.timeStamp; this.taps.pen(e.timeStamp);
    const { action } = this.live;
    this.live = null;
    this.pen(false);
    this.wrote = e.timeStamp;
    action.end(cancelled);
    this.schedule();
  }
  /** The iPad keyboard can shift the page without a resize, so check where we are at every touch. */
  private locate() {
    const r = this.host.getBoundingClientRect();
    this.left = Math.round(r.left); this.topEdge = Math.round(r.top);
  }
  protected at(e: PointerEvent): Point { return { x: e.clientX - this.left, y: e.clientY - this.topEdge }; }
  protected pageAt(y: number) {
    const u = (y - this.view.ty) / this.S;
    if (this.sideways) { const v = this.views[this.now]; return u >= v.top - GAP / 2 && u < v.top + v.page.h + GAP / 2 ? v : undefined; }
    return this.views.find(v => u >= v.top - GAP / 2 && u < v.top + v.page.h + GAP / 2);
  }
  private actionFor(tool: Tool, e: PointerEvent): Action | null {
    const p = this.at(e);
    if (takingColor()) { this.takeColor(p); return { move() {}, end() {} }; }
    if (tool === 'lasso' && this.selected) {
      const part = this.frameHit(p);
      if (part) return this.dragSelection(part, p);
      this.select(null);
    }
    const v = this.pageAt(p.y);
    if (v && tool !== 'eraser' && this.under(v, p, e.pointerType === 'mouse', tool)) return this.tapOr(v, p, e, tool);
    return this.begin(v, p, e, tool);
  }
  protected begin(v: PageView | undefined, p: Point, e: PointerEvent, tool: Tool): Action | null {
    if (tool === 'laser') return study()?.point(this.host, e) ?? null;
    if (!v || !this.reaches(v, p)) return null;
    if (tool === 'tape') return this.stick(v, e);
    return tool === 'eraser' ? this.erase(p, e.button !== 5) : tool === 'lasso' ? this.lasso(v, p) : tool === 'text' ? this.pickWords(v, p) : isPen(tool) ? e.pointerType === 'mouse' ? this.orTap(e, () => this.write(v, tool, e)) : this.write(v, tool, e) : null;
  }
  /** Tape or a link at a place on the screen, if there is one. `_tool` is what the pen or the mouse is there for, and missing for a tap that opens things. */
  protected under(v: PageView, p: Point, links: boolean, _tool?: Tool): { tape: Ink; link?: undefined } | { link: string; tape?: undefined } | null {
    const inks = this.docOf(v).ink(v.page.id);
    if (!inks) return null;
    const { x, y } = this.toPage(v)(p), tape = tapeAt(inks, x, y), link = tape || !links ? undefined : linkAt(this.linked(v), x, y);
    return tape ? { tape } : link ? { link } : null;
  }
  /** Does this tap belong to something? Then that is opened, and the answer is yes. Whatever else a tap can do has to ask here first. */
  protected open(p: Point) {
    const v = this.pageAt(p.y), on = v && this.under(v, p, true);
    if (on?.tape) flipTape(on.tape.rec); else if (on?.link) this.openLink(on.link);
    return !!on;
  }
  /** The pen landed on tape, or the mouse on a link. A tap opens it. Once it moves, or right after writing, it is a stroke like any other. */
  private tapOr(v: PageView, p: Point, e: PointerEvent, tool: Tool): Action {
    const held: PointerEvent[] = [], tape = this.under(v, p, false)?.tape;
    const dot = e.pointerType === 'pen' && isPen(tool) && tool !== 'tape' && (!tape || isPeeled(tape.rec)) && e.timeStamp - this.wrote < 900;
    let inner: Action | null = null, started = false;
    const start = () => { started = true; inner = this.begin(v, p, e, tool); if (held.length) inner?.move(held); };
    if (dot) start();
    return {
      move: events => {
        if (started) { inner?.move(events); return; }
        held.push(...events);
        const q = this.at(events[events.length - 1]);
        if (Math.hypot(q.x - p.x, q.y - p.y) >= 5) start();
      },
      end: cancelled => { if (started) inner?.end(cancelled); else if (!cancelled) { this.wrote = -1e9; this.open(p); } },
    };
  }
  /** Puts tape on the page. */
  private stick(v: PageView, e: PointerEvent): Action | null {
    const usual = tools().pens.tape, look = { ...usual, size: this.penSize(usual.size) }, { S } = this;
    return study()?.tape(e, look, S, v.page.paper.color, {
      at: m => this.at(m), draw: (box, f) => this.drawWet(box, f, v), clear: () => this.clearWet(),
      put: line => {
        const box = newBox();
        for (const p of line) grow(box, p.x, p.y, 0);
        const to = this.homeOf(v, line[0], box), place = this.toPage(to), unit = this.unit(to);
        const ink = new Ink({ id: newId(), page: to.page.id, order: this.docOf(to).nextOrder(), pen: 'tape', color: look.color, size: look.size / (to.k ?? 1), pts: pack(line.map(p => ({ ...place(p), w: p.w / unit }))) });
        freshTape(ink.rec);
        this.change([], [ink]);
        wrote('tape', look.color);
      },
    }) ?? null;
  }
  /** Gives the pen the colour of the stroke at this place, or else of the paper, slide or picture there. */
  protected takeColor(p: Point) {
    const v = this.pageAt(p.y), { x, y } = v ? this.toPage(v)(p) : p;
    tookColor((v && (colorAt(this.doc.ink(v.page.id) ?? [], x, y, 5 / this.S) ?? this.seenAt(v, x, y))) ?? null);
  }
  /** The colour that is drawn at a place on a page. */
  protected seenAt(v: PageView, x: number, y: number) {
    const strip = x >= 0 && x < v.page.w ? v.strips.find(s => s.canvas && y >= s.from && y < s.to) : null;
    return strip ? pixelOf(strip.canvas!, x * strip.res, y * strip.res - Math.round(strip.from * strip.res)) : null;
  }
  /** Turns screen positions into page units, using the exact place the page is drawn at. */
  protected toPage(v: PageView) {
    const ox = this.view.tx + v.x, oy = this.view.ty + v.y, S = this.unit(v);
    return (p: Point): Point => ({ x: (p.x - ox) / S, y: (p.y - oy) / S });
  }

  protected wetContext() {
    const ctx = this.wet.getContext('2d')!;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    return ctx;
  }
  private clearWet() {
    const b = this.wetBox;
    if (b) this.wetContext().clearRect(Math.floor(b.x0) - 2, Math.floor(b.y0) - 2, Math.ceil(b.x1 - b.x0) + 5, Math.ceil(b.y1 - b.y0) + 5);
    this.wetBox = null;
  }
  /** Replaces what is on the wet layer. `box` covers everything that `draw` draws. */
  protected drawWet(box: Box, draw: (ctx: CanvasRenderingContext2D) => void, only?: PageView) {
    this.clearWet();
    this.wetBox = { ...box };
    const ctx = this.wetContext();
    ctx.save();
    if (only) {   // keep to the page
      ctx.beginPath();
      ctx.rect(this.view.tx + only.x, this.view.ty + only.y, this.snap(only.page.w * this.S), this.snap(only.page.h * this.S));
      ctx.clip();
    }
    draw(ctx);
    ctx.restore();
  }

  private write(v: PageView, pen: Pen, e: PointerEvent): Action {
    const start = this.at(e), { paper } = this.homeOf(v, start).page, look = tools().pens[pen], own = this.penSize(look.size), size = own * this.S, dark = paper.color === 'dark', stroke = new Stroke(size, pen, look), pencil = pen === 'pencil' ? new LivePencil(stroke) : null;
    const color = shownColor(look.color, paper.color), box = newBox(), pad = padOf(pen, size), marker = pen === 'marker';
    const grain = { x: this.view.tx + v.x, y: this.view.ty + v.y, k: this.S }, { frames, slowFrames } = timings;
    const shaping = new Shaping(stroke, pen, look, size);
    let now = start, still = start, hold = 0, down = true;
    if (marker) this.wet.style.mixBlendMode = dark ? 'normal' : 'multiply';
    const draw = () => shaping.neat ? this.drawWet(shaping.neat.box, ctx => shaping.draw(ctx, this.dpr, paper.color, grain), v) : this.drawWet(box, ctx => {
      if (marker && dark) ctx.globalAlpha = 0.35;
      ctx.fillStyle = color;
      if (pencil) pencil.draw(ctx, color, this.S * this.dpr, grain);
      else { const line = shaping.straight(start, now); ctx.fill(line ? outline(line) : stroke.livePath()); }
    }, v);
    const holding = () => { if (down && shaping.held(now)) draw(); };
    const add = (event: PointerEvent) => {
      const p = this.at(event);
      if (shaping.neat) { shaping.follow(p); return; }
      if (!stroke.add(p.x, p.y, event.timeStamp, pressureOf(event), leanOf(event))) { timings.repeats++; return; }
      grow(box, p.x, p.y, pad);
      now = p;
      if (Math.hypot(p.x - still.x, p.y - still.y) < HOLD_MOVE) return;
      still = p;
      clearTimeout(hold);
      hold = window.setTimeout(holding, HOLD_MS);
    };
    lastPressure = 0;
    add(e);
    draw();
    timings.strokes++;
    watchFrames(() => down);
    return {
      move: events => { events.forEach(add); draw(); },
      // A stroke that the system cuts off is kept too: writing is never thrown away.
      end: cancelled => {
        down = false;
        clearTimeout(hold);
        if (pencil) felt(timings.frames - frames, timings.slowFrames - slowFrames);
        if (cancelled) timings.cancelled++; else shaping.lifted(now);
        const { neat } = shaping, line = neat ? shaping.rough : shaping.straight(start, now) ?? stroke.finish(), to = this.homeOf(v, start, neat?.box ?? { x0: box.x0 + pad, y0: box.y0 + pad, x1: box.x1 - pad, y1: box.y1 - pad }), place = this.toPage(to), S = this.unit(to);
        const inUnits = (l: { x: number; y: number; w: number }[]) => pack(l.map(p => ({ ...place(p), w: p.w / S }))), base = { page: to.page.id, pen, color: look.color, size: own / (to.k ?? 1) };
        const ink = new Ink({ ...base, id: newId(), order: this.docOf(to).nextOrder(), pts: inUnits(line) });
        if (own === look.size) this.penned();
        const gone = neat || cancelled ? [] : scribbled(pen, line, this.docOf(to).ink(to.page.id) ?? [], p => ({ x: this.view.tx + to.x + p.x * S, y: this.view.ty + to.y + p.y * S }));
        if (gone.length) this.change(gone, []);
        else if (hits(ink.box, this.paperOf(to))) {
          this.change([], [ink]);
          // Two steps, so that undo brings back the line as it was drawn first.
          if (neat) this.change([ink], [variant(ink, { shape: neat.rec.shape, fill: neat.rec.fill, pts: inUnits(unpack(neat.rec.pts)) })]);
        }
        if (!gone.length) wrote(pen, look.color);
        this.clearWet();
        this.wet.style.mixBlendMode = '';
      },
    };
  }

  private erase(start: Point, back = false): Action {
    const { whole, size } = tools().eraser, r = this.eraserSize(size), fields = this.fields(), inkOn = (v: PageView) => this.docOf(v).ink(v.page.id);
    const removed = new Set<Ink>(), pieces = new Set<Ink>(), covers = new Map<PageView, Ink[]>();
    // What one movement of the pen takes, by page, so that each page changes and is drawn again once, not for every sample the pen sends.
    const taking = new Map<PageView, { gone: Set<Ink>; left: Set<Ink> }>();
    // What lies around the eraser, so that not all ink is looked at for every sample. `list` is the ink it was taken from.
    const near = new Map<PageView, { list: Ink[] | undefined; area: Box; inks: Ink[] }>();
    const around = (points: Point[]) => {
      for (const v of fields) {
        const list = inkOn(v), now = near.get(v), all = points.map(this.toPage(v)), more = r / this.unit(v);
        const area = { x0: Math.min(...all.map(p => p.x)) - more, y0: Math.min(...all.map(p => p.y)) - more, x1: Math.max(...all.map(p => p.x)) + more, y1: Math.max(...all.map(p => p.y)) + more }, on = now?.area;
        if (on && now.list === list && on.x0 <= area.x0 && on.y0 <= area.y0 && on.x1 >= area.x1 && on.y1 >= area.y1) continue;
        const wide = 160 / this.unit(v), a = { x0: area.x0 - wide, y0: area.y0 - wide, x1: area.x1 + wide, y1: area.y1 + wide };
        near.set(v, { list, area: a, inks: list?.filter(i => hits(i.box, a)) ?? [] });
      }
    };
    let last = start;
    const sweep = (p: Point) => {
      for (const v of fields) {
        const was = taking.get(v), some = near.get(v), inks = some?.list && some.inks, place = this.toPage(v), a = place(last), b = place(p);
        const s: Swipe = { ax: a.x, ay: a.y, bx: b.x, by: b.y, r: r / this.unit(v) };
        const area = swipeBox(s);
        if (!inks || !hits(area, this.paperOf(v))) continue;
        // What is hidden under tape is not erased together with the tape: that would delete things unseen.
        let cover = covers.get(v);
        if (!cover) covers.set(v, cover = tapesOf(some.list!).filter(i => !isPeeled(i.rec)));
        const hiding = cover.filter(i => overTape(i.rec, b.x, b.y, s.r) || overTape(i.rec, a.x, a.y, s.r));
        const gone: Ink[] = [], left: Ink[] = [];
        for (const ink of inks) {
          if (!hits(ink.box, area)) continue;
          if (hiding.length && ink.rec.pen !== 'tape' && hiding.some(i => hits(i.box, ink.box))) continue;
          if (!canErase(ink.rec)) continue;
          if (whole) { if (touches(ink, s)) gone.push(ink); continue; }
          const rest = cut(ink, s);
          if (rest) { gone.push(ink); left.push(...rest); }
        }
        if (!gone.length) continue;
        for (const i of gone) if (!pieces.delete(i)) removed.add(i);
        for (const i of left) pieces.add(i);
        const w = was ?? { gone: new Set<Ink>(), left: new Set<Ink>() }, out = new Set(gone);
        for (const i of gone) if (!w.left.delete(i)) w.gone.add(i);   // a piece cut off a moment ago was never on the page
        for (const i of left) w.left.add(i);
        some.inks = inks.filter(i => !out.has(i)).concat(left);
        taking.set(v, w);
      }
      last = p;
    };
    const show = () => { for (const [v, { gone, left }] of taking) { this.docOf(v).swap([...gone], [...left]); near.get(v)!.list = inkOn(v); } taking.clear(); };
    const cursor = () => this.drawWet({ x0: last.x - r - 2, y0: last.y - r - 2, x1: last.x + r + 2, y1: last.y + r + 2 }, ctx => {
      ctx.beginPath(); ctx.arc(last.x, last.y, r, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(128,128,128,.18)'; ctx.fill();
      ctx.strokeStyle = 'rgba(110,110,110,.7)'; ctx.lineWidth = 1; ctx.stroke();
    });
    around([start]); sweep(start); show(); cursor();
    return {
      move: events => { const all = events.map(e => this.at(e)); around([last, ...all]); all.forEach(sweep); show(); cursor(); },
      end: () => { show(); this.clearWet(); this.commit([...removed], [...pieces]); if (back) eraserLifted(); },
    };
  }

  /* ---------- lasso and selection ---------- */
  private lasso(v: PageView, start: Point): Action {
    const loop = new Loop(start);
    return {
      move: events => {
        for (const e of events) loop.add(this.at(e));
        this.drawWet(loop.box, ctx => loop.draw(ctx));
      },
      end: cancelled => {
        this.clearWet();
        if (cancelled) return;
        this.typed?.widths(v.page.id);
        this.select(this.pick(v, loop.points, loop.tap));
      },
    };
  }
  protected select(inks: Ink[] | null) {
    this.selected = inks?.length ? { page: inks[0].rec.page, inks, box: inks.map(i => i.box).reduce(join) } : null;
    this.placeFrame();
    this.report();
  }
  private selectionRect() {
    const sel = this.selected, v = sel && this.viewOf(sel.page);
    if (!sel || !v) return null;
    const { tx, ty } = this.view, k = this.view.s / this.S, s = this.unit(v) * k, pad = roomFor(sel.inks.map(i => i.rec));
    return {
      x: tx + v.x * k + sel.box.x0 * s - pad, y: ty + v.y * k + sel.box.y0 * s - pad,
      w: (sel.box.x1 - sel.box.x0) * s + pad * 2, h: (sel.box.y1 - sel.box.y0) * s + pad * 2,
    };
  }
  /** The corners of a chosen shape that can be dragged, on the screen. */
  private corners(): Point[] {
    const sel = this.selected, v = sel && this.viewOf(sel.page), one = sel && handled(sel.inks.map(i => i.rec));
    if (!v || !one) return [];
    const { tx, ty } = this.view, k = this.view.s / this.S, s = this.unit(v) * k;
    return unpack(one.pts).map(p => ({ x: tx + v.x * k + p.x * s, y: ty + v.y * k + p.y * s }));
  }
  protected placeFrame({ dx, dy, k, a }: Change = { dx: 0, dy: 0, k: 1, a: 0 }) {
    const r = this.selectionRect(), css = this.frame.style;
    this.frame.hidden = !r;
    if (!r) return;
    css.transform = `translate(${r.x + dx}px, ${r.y + dy}px)${a ? ` rotate(${a}rad)` : ''}`; css.width = `${r.w * k}px`; css.height = `${r.h * k}px`;
    showCorners(this.frame, this.corners().map(p => ({ x: (p.x - r.x) * k, y: (p.y - r.y) * k })));
  }
  protected selectionState(): Selection | null {
    const r = this.selectionRect();
    if (!r || !this.selected || this.lifted) return null;
    const ink = this.selected.inks.map(i => i.rec).filter(i => !i.typed && !i.show);
    return {
      ...lookOf(this.selected.inks.map(i => i.rec)),
      link: linkOf(ink), ...(!ink.length && { text: true }),
      rect: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.w), h: Math.round(r.h) },
    };
  }
  private frameHit(p: Point): Part | null {
    const r = this.selectionRect();
    return r && partAt(p, r, this.corners());
  }
  private dragSelection(part: Part, start: Point): Action {
    if (typeof part === 'number') return this.dragCorner(part, start);
    const sel = this.selected!, b = sel.box, v = this.viewOf(sel.page)!, change = dragOf(part, start, this.selectionRect()!, sel.inks.map(i => i.rec));
    const S = this.unit(v), ox = this.view.tx + v.x, oy = this.view.ty + v.y, inks = layered(sel.inks), cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2, half = Math.hypot(b.x1 - b.x0, b.y1 - b.y0) / 2 * S;
    let now: Change = { dx: 0, dy: 0, k: 1, a: 0 }, started = false, last: PointerEvent | null = null;
    const draw = () => {
      const { dx, dy, k, a } = now, x0 = ox + b.x0 * S + dx, y0 = oy + b.y0 * S + dy, res = S * this.dpr * k, mx = ox + cx * S, my = oy + cy * S;
      this.drawWet(a ? { x0: mx - half, y0: my - half, x1: mx + half, y1: my + half } : { x0, y0, x1: x0 + (b.x1 - b.x0) * S * k, y1: y0 + (b.y1 - b.y0) * S * k }, ctx => {
        ctx.setTransform(res, 0, 0, res, (x0 - b.x0 * S * k) * this.dpr, (y0 - b.y0 * S * k) * this.dpr);
        if (a) { ctx.translate(cx, cy); ctx.rotate(a); ctx.translate(-cx, -cy); }
        for (const ink of inks) this.drawHeld({ ctx, res, x: 0, y: 0 }, ink, v.page.paper.color);
      });
      this.placeFrame(now);
    };
    return {
      move: events => {
        last = events[events.length - 1];
        const p = this.at(last);
        if (!started) {
          if (Math.hypot(p.x - start.x, p.y - start.y) < 3) return;
          started = true;
          this.lifted = new Set(sel.inks); this.typed?.lift(sel.inks);
          this.repaint(v, b);
          this.report();
        }
        now = change(p);
        draw();
        if (part === 'move') this.dragOver?.(last.clientX, last.clientY);
      },
      end: cancelled => {
        if (!started) { if (!cancelled && part === 'move') this.tapInside(v, start); return; }
        this.dragOver?.(NaN, NaN);
        this.lifted = null; this.typed?.lift([]);
        const { dx, dy, k, a } = now;
        if (cancelled || (!dx && !dy && !a && k === 1)) { this.repaint(v, b); this.clearWet(); this.select(sel.inks); return; }
        if (part === 'move' && last && this.dropOut?.(last.clientX, last.clientY)) { this.repaint(v, b); this.clearWet(); this.select(null); return; }
        // Dropping over another page moves the ink to that page.
        const x0 = ox + b.x0 * S + dx, y0 = oy + b.y0 * S + dy, to = part === 'move' ? this.dropOn(v, { x0, y0, x1: x0 + (b.x1 - b.x0) * S, y1: y0 + (b.y1 - b.y0) * S }) : v;
        const kk = to === v ? k : k * S / this.unit(to), corner = this.toPage(to)({ x: x0, y: y0 }), mx = to === v ? dx / S : corner.x - b.x0, my = to === v ? dy / S : corner.y - b.y0;
        const next = sel.inks.map(i => variant(i, a ? turned(i.rec, a, cx, cy) : {
          page: to.page.id, order: to === v ? i.rec.order : this.docOf(to).nextOrder(), size: i.rec.size * kk,
          pts: moved(i.rec.pts, mx, my, kk, b.x0, b.y0),
        }));
        this.change(sel.inks, next);
        this.clearWet();
        this.select(next);
      },
    };
  }
  /** A tap inside the frame chooses the shape or picture under it, so that something in or on a chosen shape can be reached. */
  private tapInside(v: PageView, p: Point) {
    const next = this.pick(v, [p], true);
    if (next.length && !this.selected?.inks.includes(next[0])) this.select(next);
  }
  private dragCorner(corner: number, start: Point): Action {
    const sel = this.selected!, [old] = sel.inks, v = this.viewOf(sel.page)!, place = this.toPage(v), at = this.corners()[corner];
    let next: Ink | null = null;
    return {
      move: events => {
        const p = this.at(events[events.length - 1]);
        if (!next) {
          if (Math.hypot(p.x - start.x, p.y - start.y) < 3) return;
          this.lifted = new Set(sel.inks);
          this.repaint(v, old.box);
          this.report();
        }
        next = variant(old, { pts: reshape(old.rec, corner, place({ x: at.x + p.x - start.x, y: at.y + p.y - start.y })) });
        this.selected = { page: sel.page, inks: [next], box: next.box };
        const S = this.unit(v), res = S * this.dpr, ox = this.view.tx + v.x, oy = this.view.ty + v.y, b = next.box, parts = layered([next]);
        this.drawWet({ x0: ox + b.x0 * S, y0: oy + b.y0 * S, x1: ox + b.x1 * S, y1: oy + b.y1 * S }, ctx => {
          ctx.setTransform(res, 0, 0, res, ox * this.dpr, oy * this.dpr);
          for (const i of parts) drawInk({ ctx, res, x: 0, y: 0 }, i, v.page.paper.color);
        });
        this.placeFrame();
      },
      end: cancelled => {
        if (!next) return;
        this.lifted = null;
        if (cancelled) { this.repaint(v, old.box); this.clearWet(); this.select([old]); return; }
        this.change([old], [next]);
        this.clearWet();
        this.select([next]);
      },
    };
  }
  /** Changes how the chosen strokes look, and keeps them chosen. */
  private restyle(change: (r: StrokeRec) => StrokeRec) {
    const all = this.selected?.inks ?? [], next = all.map(i => { const r = change(i.rec); return r === i.rec ? i : new Ink({ ...r, id: newId() }); }), old = all.filter((i, n) => next[n] !== i);
    if (!old.length) return;
    this.change(old, next.filter((i, n) => all[n] !== i));
    this.select(next);
  }
  recolor(color: string) { this.restyle(r => recoloured(r, color)); }
  refill(fill: string) { this.restyle(r => refilled(r, fill)); }
  /** The chosen strokes, for a picture of them. */
  chosenStrokes() { return this.selected?.inks.map(i => i.rec) ?? []; }
  /** What is chosen, as a part of its page. */
  chosenPart() { const s = this.selected; return s && !this.lifted ? { page: s.page, box: s.box } : null; }
  /** Chosen ink that is dragged here and let go at this point on the screen (not on the canvas) goes there instead, and stays where it was. */
  dropOut: ((x: number, y: number) => boolean) | null = null;
  /** Hears where such a drag is now, to show where it would go. NaN when it ended. */
  dragOver: ((x: number, y: number) => void) | null = null;
  remove() {
    if (!this.selected) return;
    const old = this.selected.inks;
    this.select(null);
    this.change(old, []);
  }
  /** Makes what is chosen a link, or takes the link away. */
  setLink(link: string | undefined) {
    if (!this.selected) return;
    const { inks } = this.selected, own = (i: Ink) => !i.rec.typed && !i.rec.show, old = inks.filter(own), next = old.map(i => variant(i, { link }));   // text and slides have links of their own
    if (old.length) this.change(old, next);
    this.select([...inks.filter(i => !own(i)), ...next]);
  }
  copy() { if (this.selected) { setClip(this.selected.inks); this.report(); } }
  /** Pastes in the middle of the screen, ready to be dragged into place. */
  /** Puts pictures in the middle of the screen, chosen so they can be moved and resized right away. */
  async addPictures(srcs: string[]) {
    const v = this.pageAt(this.H / 2) ?? this.shown()[0];
    if (!v) return;
    const middle = this.toPage(v)({ x: this.W / 2, y: this.H / 2 }), made: Ink[] = [];
    let y = 0;
    for (const src of srcs) {
      const img = await loadPicture(src);
      if (!img) continue;
      const room = this.roomOn(v), { w, h } = firstSize(img, room.w * 0.6, room.h * 0.45);
      made.push(new Ink({ ...pictureStroke(newId(), src, 0, y, w, h), page: v.page.id, order: this.doc.nextOrder() }));
      y += h + 12;
    }
    if (!made.length) return;
    const box = made.map(i => i.box).reduce(join), at = this.cornerFor(v, middle, box.x1 - box.x0, box.y1 - box.y0);
    this.place(made, v.page.id, at.x, at.y);
  }
  paste(clipboard = clip()) {
    const v = this.pageAt(this.H / 2) ?? this.shown()[0];
    if (!clipboard.length || !v) return;
    if (!this.endless) clipboard = clipboard.map(i => i.rec.show ? variant(i, { show: undefined }) : i);   // only whiteboards have slides and cards: elsewhere they are pictures with a link
    let box = clipboard.map(i => i.box).reduce(join);
    const k = this.shrinkFor(v, box.x1 - box.x0, box.y1 - box.y0);
    if (k < 1) { clipboard = clipboard.map(i => variant(i, { size: i.rec.size * k, pts: moved(i.rec.pts, 0, 0, k) })); box = clipboard.map(i => i.box).reduce(join); }
    const at = this.cornerFor(v, this.toPage(v)({ x: this.W / 2, y: this.H / 2 }), box.x1 - box.x0, box.y1 - box.y0);
    this.place(clipboard, v.page.id, at.x - box.x0, at.y - box.y0);
  }
  /** How much room there is for something new. */
  protected roomOn({ page }: PageView) { return { w: page.w, h: page.h }; }
  /** What was copied from a larger page is made to fit. */
  protected shrinkFor({ page }: PageView, w: number, h: number) { return Math.min(1, page.w * 0.96 / w, page.h * 0.96 / h); }
  /** The top left corner of something that goes in the middle of the screen, kept on the page. */
  protected cornerFor({ page }: PageView, middle: Point, w: number, h: number): Point {
    const within = (at: number, size: number, most: number) => Math.max(0, Math.min(Math.max(0, most - size), at));
    return { x: within(middle.x - w / 2, w, page.w), y: within(middle.y - h / 2, h, page.h) };
  }
  duplicate() { if (this.selected) this.place(this.selected.inks, this.selected.page, 14, 14); }
  protected place(inks: Ink[], page: string, dx: number, dy: number) {
    const v = this.viewOf(page), doc = v ? this.docOf(v) : this.doc, next = inks.map(i => variant(i, { page, order: doc.nextOrder(), pts: moved(i.rec.pts, dx, dy) }));
    this.change([], next);
    this.select(next);
  }
  clearSelection() { this.select(null); this.selectWords(null); }

  /* ---------- text on slides ---------- */
  private readText({ id, slide }: PageRec) {
    if (!slide || this.texts.has(id)) return;
    this.texts.set(id, 'reading');
    textOf(slide).then(t => this.texts.set(id, t), error => { this.texts.delete(id); console.error(error); });
  }
  private pickWords(v: PageView, start: Point): Action | null {
    const text = this.texts.get(v.page.id), place = this.toPage(v), first = place(start);
    this.selectWords(null);
    if (!text || text === 'reading') { this.readText(v.page); if (!v.page.slide) this.noText(); return null; }
    if (!text.runs.length) { this.noText(); return null; }
    const from = placeAt(text, first.x, first.y)!;
    let moved = false;
    return {
      move: events => {
        const p = this.at(events[events.length - 1]);
        if (!moved && Math.hypot(p.x - start.x, p.y - start.y) < 5) return;
        moved = true;
        const { x, y } = place(p), to = placeAt(text, x, y)!;
        this.words = { page: v.page.id, from: Math.min(from, to), to: Math.max(from, to) };
        this.drawMarks();
      },
      end: () => {
        if (moved) { if (this.words && this.words.from === this.words.to) this.words = null; this.drawMarks(); this.report(); return; }
        // A tap selects the word under it.
        const at = placeAt(text, first.x, first.y, 14), word = at === null ? null : wordAt(text, at);
        this.selectWords(word && word[0] < word[1] ? { page: v.page.id, from: word[0], to: word[1] } : null);
      },
    };
  }
  private selectWords(words: Surface['words']) {
    if (!words && !this.words) return;
    this.words = words;
    this.drawMarks();
    this.report();
  }
  private wordBoxes() {
    const text = this.words && this.texts.get(this.words.page);
    return text && text !== 'reading' ? { text, boxes: boxesOf(text, this.words!.from, this.words!.to) } : null;
  }
  private wordsState(): Words | null {
    const w = this.live ? null : this.wordBoxes(), v = w && this.views.find(p => p.page.id === this.words!.page);
    if (!w?.boxes.length || !v) return null;
    const { s, tx, ty } = this.view, k = s / this.S, box = w.boxes.reduce(join);
    return {
      text: w.text.text.slice(this.words!.from, this.words!.to).trim(),
      rect: { x: Math.round(tx + v.x * k + box.x0 * s), y: Math.round(ty + v.y * k + box.y0 * s), w: Math.round((box.x1 - box.x0) * s), h: Math.round((box.y1 - box.y0) * s) },
    };
  }
  wordsText() { return this.wordsState()?.text ?? null; }
  /** Draws over the selected words with the highlighter, as ordinary ink. */
  highlightWords() {
    const w = this.wordBoxes(), { color } = tools().pens.marker;
    if (!w) return;
    const { page } = this.words!;
    this.doc.change([], w.boxes.map(b => {
      const size = (b.y1 - b.y0) * 1.05, y = (b.y0 + b.y1) / 2, inset = Math.min(size * 0.3, (b.x1 - b.x0) / 2);   // the ends are round
      return new Ink({ id: newId(), page, order: this.doc.nextOrder(), pen: 'marker', color, size, pts: pack([{ x: b.x0 + inset, y, w: size }, { x: b.x1 - inset, y, w: size }]) });
    }));
    this.selectWords(null);
  }
  /** Marks where searched words were found, and goes to one of them. */
  showHits(list: Hit[], at: number, go = true) {
    this.hits.clear();
    list.forEach((hit, i) => { const on = this.hits.get(hit.page) ?? []; on.push({ hit, now: i === at }); this.hits.set(hit.page, on); });
    this.drawMarks();
    const hit = list[at];
    if (go && hit) this.reveal({ page: hit.page, box: hit.boxes.reduce(join) }, 90);
  }
  // Placed in percentages, so they stay right at every zoom without any work.
  private drawMarks() {
    const words = this.wordBoxes();
    for (const v of this.views) {
      const { w, h } = v.page, out: HTMLElement[] = [];
      const mark = (b: Box, name: string) => {
        const el = document.createElement('i');
        el.className = name;
        Object.assign(el.style, { left: `${b.x0 / w * 100}%`, top: `${b.y0 / h * 100}%`, width: `${(b.x1 - b.x0) / w * 100}%`, height: `${(b.y1 - b.y0) / h * 100}%` });
        out.push(el);
      };
      for (const { hit, now } of this.hits.get(v.page.id) ?? []) for (const b of hit.boxes) mark(b, now ? 'found now' : 'found');
      if (words && this.words!.page === v.page.id) for (const b of words.boxes) mark(b, 'picked');
      if (out.length || v.marks.childElementCount) v.marks.replaceChildren(...out);
    }
  }
}

const fromPen = (e: TouchEvent) => (e.changedTouches[0] as Touch & { touchType?: string } | undefined)?.touchType === 'stylus';
const onButton = (t: EventTarget | null) => t instanceof Element && !!t.closest('button');
// Safari frees canvas memory late unless the canvas is shrunk first.
export const free = (c: HTMLCanvasElement) => { c.width = c.height = 0; };
export function pressureOf(e: PointerEvent) {
  if (e.pointerType !== 'pen') return null;
  if (e.pressure > 0 && lastPressure > 0 && Math.abs(e.pressure - lastPressure) > 0.004) pressureSeen++;
  lastPressure = e.pressure;
  return pressureSeen > 3 ? e.pressure : null;
}
/** How far the pen leans over: 0 as in writing, 1 when it lies nearly flat. Safari and newer Chromes give one angle, others two. */
export function leanOf({ pointerType, altitudeAngle, tiltX, tiltY }: PointerEvent) {
  if (pointerType !== 'pen') return 0;
  const up = altitudeAngle ?? Math.atan(1 / Math.hypot(Math.tan(tiltX * Math.PI / 180), Math.tan(tiltY * Math.PI / 180)));
  const k = Math.max(0, Math.min(1, (0.76 - up) / 0.4));   // from 44 degrees down to 21
  return k * k * (3 - 2 * k);
}
/** How far from the pen its ink can reach. */
export const padOf = (pen: Pen, size: number) => size * (pen === 'pencil' ? 4.6 : pen === 'brush' ? 2 : 1.5) + 2;
export function watchFrames(going: () => boolean) {
  let prev = 0;
  requestAnimationFrame(function step(now) {
    if (!going()) return;
    if (prev) { timings.frames++; if (now - prev > 25) timings.slowFrames++; }
    prev = now;
    requestAnimationFrame(step);
  });
}
