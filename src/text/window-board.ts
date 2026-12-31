// What a window on a typed page shows of a whiteboard: one place, all of it, also when it grows or moves. Loaded with the first one.
//
// The window knows the place by its oldest stroke, and else by where it was. It is as big as the place, with some room around it
// to write on. When that is nearly used up and the pen rests for a moment, the window gets bigger. While it is open it never gets
// smaller, so that nothing moves while you erase.
import { keep } from '../data/keep';
import type { InkChange } from '../data/notebook';
import type { PageRec, StrokeRec } from '../data/types';
import type { Win } from '../data/window-id';
import { clipBoard, drawGround, inkSteps, paintBoard } from '../ink/board-draw';
import type { Target } from '../ink/draw';
import type { Ink } from '../ink/ink';
import { linksOf } from '../ink/links';
import { penIsDown } from '../ink/pen';
import { placeFor, Places, roomAround } from '../ink/places';
import { Shown } from '../ink/shown';
import { hits, join, type Box } from '../ink/stroke';

export { clipBoard };
const NATURAL = 794;                              // units: a place as wide as an A4 page is as wide as the text
const EDGE = 10, LINE = 36;                       // units: with less room than this around the writing the window grows, and below it with less than a line
const SPARE = 120;                               // units: a window that is this much bigger than it has to be stays so when its page is opened
const REST = 900;                                 // ms after the last stroke

/** How big each of them was on this device, so that a page with windows opens without anything jumping. */
const KEY = 'window-areas', MOST = 120;
const sizes = (): Record<string, number[]> => { try { return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, number[]>; } catch { return {}; } };
const nameOf = (w: Win) => `${w.page}:${w.place ?? ''}`;
function lastArea(w: Win): Box | null { const a = sizes()[nameOf(w)]; return Array.isArray(a) && a.length === 4 && a[2] > a[0] && a[3] > a[1] ? { x0: a[0], y0: a[1], x1: a[2], y1: a[3] } : null; }
function remember(w: Win, { x0, y0, x1, y1 }: Box) {
  const all = Object.entries(sizes()).filter(([k]) => k !== nameOf(w)).slice(1 - MOST), a = [x0, y0, x1, y1].map(Math.round);
  if (lastArea(w)?.x1 !== a[2] || lastArea(w)?.y1 !== a[3] || lastArea(w)?.x0 !== a[0] || lastArea(w)?.y0 !== a[1]) keep(KEY, JSON.stringify(Object.fromEntries([...all, [nameOf(w), a]])));
}

/** What it needs from its window. */
export interface Frame {
  readonly page: PageRec | null;
  inks(): Ink[] | null; typed(): Ink[];
  /** The ink is being changed and may still be put back. */
  readonly busy: boolean;
  /** There is another area to show, or another name. */
  grown(): void;
  /** What a slide or a card shows has changed there. Without a box: slides can be drawn more sharply now. */
  renew(box: Box | null): void;
}

export class BoardPart {
  area: Box;
  /** The name of the place. */
  name = '';
  private places = new Places();
  private filled: Ink[] | null = null;
  private boxes: Ink[] = [];
  private guests: Shown | null = null;
  private timer = 0; private last = 0;
  private some: { inks: Ink[]; area: Box; recs: StrokeRec[] } | null = null;

  constructor(private win: Win, private frame: Frame) { this.area = this.begin(); }
  private begin(): Box { return lastArea(this.win) ?? this.win.area ?? { x0: 0, y0: 0, x1: NATURAL, y1: 300 }; }
  destroy() { clearTimeout(this.timer); this.guests?.destroy(); this.guests = null; this.boxes = []; }
  /** In per cent of the text, when no other width was chosen: writing is then about as big as in a notebook. */
  get wide() { return Math.max(30, Math.min(100, (this.area.x1 - this.area.x0) / NATURAL * 100)); }
  /** Another place. */
  aim(win: Win) {
    const same = nameOf(win) === nameOf(this.win);
    this.win = win;
    if (!same) { this.area = this.begin(); if (this.filled) { this.look(true); this.take(this.frame.inks() ?? []); } }
  }

  /* ---------- finding the place ---------- */
  /** The ink of the board is there. True when the window has another size now. */
  fill(): boolean {
    const inks = this.frame.inks();
    if (!inks || this.filled) return false;
    this.filled = inks;
    this.places.clear();
    for (const i of inks) this.places.add(i);
    const other = this.look(true);
    this.take(inks);
    return other;
  }
  /** Its ink was let go of. */
  empty() { this.filled = null; clearTimeout(this.timer); this.guests?.destroy(); this.guests = null; this.boxes = []; }
  changed(c: InkChange) {
    if (!this.filled || !c.put) return;
    for (const i of c.gone!) this.places.drop(i);
    for (const i of c.put) this.places.add(i);
    if (c.put.some(i => i.rec.show) || c.gone!.some(i => i.rec.show)) this.take(this.frame.inks() ?? []);
    this.soon();
  }
  retyped() { if (this.filled) { this.places.changed(); this.soon(); } }
  private soon() { this.last = performance.now(); clearTimeout(this.timer); this.timer = window.setTimeout(this.rest, REST); }
  private rest = () => {
    if (penIsDown() || this.frame.busy || performance.now() - this.last < REST - 50) { this.timer = window.setTimeout(this.rest, 400); return; }
    const { name } = this;
    if (this.look(false)) { this.take(this.frame.inks() ?? []); this.frame.grown(); } else if (name !== this.name) this.frame.grown();
  };
  private look(first: boolean): boolean {
    const inks = this.frame.inks(), typed = this.frame.typed();
    if (!inks) return false;
    const all = this.places.find(inks, typed), p = placeFor(all, typed.length ? inks.concat(typed) : inks, { place: this.win.place, area: this.area }), a = this.area;
    this.name = p?.name ?? '';
    if (!p) return false;
    const { box: b } = p, need = roomAround(b);
    const fits = b.x0 - EDGE >= a.x0 && b.y0 - EDGE >= a.y0 && b.x1 + EDGE <= a.x1 && b.y1 + LINE <= a.y1, wide = (o: Box) => o.x1 - o.x0, high = (o: Box) => o.y1 - o.y0;
    if (fits && (!first || (wide(a) <= wide(need) + SPARE && high(a) <= high(need) + SPARE))) return false;
    const to = !first && hits(need, a) ? join(need, a) : need;   // what is there already stays where it is, when that is possible
    remember(this.win, to);
    if ([to.x0 - a.x0, to.y0 - a.y0, to.x1 - a.x1, to.y1 - a.y1].every(d => Math.abs(d) < 0.6)) return false;
    this.area = to;
    return true;
  }
  /** The ink that can be reached in the window: on a full board there is far more. */
  strokes(inks: Ink[]): StrokeRec[] {
    if (this.some?.inks !== inks || this.some.area !== this.area) this.some = { inks, area: this.area, recs: inks.filter(i => hits(i.box, this.area)).map(i => i.rec) };
    return this.some.recs;
  }

  /* ---------- drawing ---------- */
  private take(inks: Ink[]) {
    this.boxes = inks.filter(i => i.rec.show);
    if (!this.boxes.length && !this.guests) return;
    this.guests ??= new Shown({
      redraw: id => { for (const i of this.boxes) if (hits(i.box, this.area) && i.rec.link?.includes(id)) this.frame.renew(i.box); },
      sharper: again => { if (again) { for (const i of this.boxes) this.frame.renew(i.box); } else this.frame.renew(null); },
      named: () => {},
    });
    this.guests.dark = this.frame.page?.paper.color === 'dark';
    this.guests.set(this.boxes.filter(i => hits(i.box, this.area)));
  }
  /** Everything on this part but the typed text, in small steps. Each needs the canvas in units of the board. */
  steps(t: Target, page: PageRec, inks: Ink[], box: Box): (() => void)[] {
    if (this.guests) this.guests.dark = page.paper.color === 'dark';
    return [() => drawGround(t, page.paper, box, this.zoom(t)), ...inkSteps(t, inks.filter(i => hits(i.box, box)), page.paper.color, this.guests?.steps, box)];
  }
  paint(t: Target, page: PageRec, inks: Ink[], box: Box) { paintBoard(t, box, inks, page.paper, this.zoom(t), this.guests?.steps); }
  private zoom(t: Target) { return t.res / devicePixelRatio; }
  /** Whether new ink there needs more than being put on top. */
  differs(box: Box, page: PageRec) { return !!this.guests?.differs(box, page.paper.color); }
  /** A slide was drawn from its small picture since the last look. */
  get soft() { const { guests } = this, is = !!guests?.soft; if (guests) guests.soft = false; return is; }
  /** The parts that are near the screen: their slides are made sharp. */
  want(all: { t: Target; area: Box }[]) { this.guests?.want(all); }
  sharpOn(t: Target, box: Box) { return !this.guests || this.guests.sharpOn(t, box); }
  links(inks: Ink[]) { const { boxes } = this; return linksOf(boxes.length ? inks.filter(i => hits(i.box, this.area) && (!i.rec.show || i.rec.show === 'card')) : inks, i => i); }
}
