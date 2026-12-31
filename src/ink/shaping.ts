// While the pen is still down, a held line becomes a neat shape. Used on notebook pages and typed pages, in screen pixels.
import type { PaperColor, Pen, StrokeRec } from '../data/types';
import { drawInk, layered } from './draw';
import { Ink, linesOf, moved, pack, unpack } from './ink';
import { coverOf, isScribble, levelled, recognise, type Point } from './shapes';
import type { Grain } from './pencil';
import { hits, type LinePoint, type Stroke } from './stroke';
import { isPeeled, tapesOf } from './tape';
import { tools, type PenLook } from './tools';

const FREE = 8;              // the pen moves a little while it lifts: up to this far, the shape stays as it is
const LEAST = 40, BIG = 64;  // smallest shapes, with holding and in the shape pen, and without holding in other pens, where letters are too

export class Shaping {
  /** The neat shape, once there is one. */
  neat: Ink | null = null;
  /** The line as it was drawn. */
  rough: LinePoint[] = [];
  private first!: StrokeRec;
  private from: Point = { x: 0, y: 0 };
  private away = false;
  constructor(private stroke: Stroke, private pen: Pen, private look: PenLook, private size: number) { this.always = pen === 'marker' && look.straight; }
  private always: boolean;

  /** For a highlighter that is always straight: the line from where it began to `to`, level or upright when it nearly is. A dot stays a dot. */
  straight(from: Point, to: Point): LinePoint[] | null {
    if (!this.always || Math.hypot(to.x - from.x, to.y - from.y) <= 1) return null;
    return [from, levelled(from, to, 0.12)].map(p => ({ x: p.x, y: p.y, w: this.size }));
  }

  /** The pen holds still at `at`. True when the line is a shape now. */
  held(at: Point) { return !this.always && tools().writing.hold && !this.neat && this.make(at, LEAST); }
  /** The pen lifted. Without holding, this is when lines become shapes. */
  lifted(at: Point) {
    const { hold, needHold } = tools().writing;
    if (!this.neat && !this.always && (this.look.shapes || (hold && !needHold && this.pen !== 'marker'))) this.make(at, this.look.shapes ? LEAST : BIG);
  }
  private make(at: Point, least: number) {
    const line = this.stroke.soFar(), found = recognise(line, least);
    if (!found) return false;
    const { fill } = tools().writing, { shape } = found, closed = shape === 'ellipse' || shape === 'polygon';
    this.rough = line.map(p => ({ ...p })); this.from = at;
    this.first = {
      id: '', page: '', order: 0, pen: this.pen, color: this.look.color, size: this.size, shape, pts: pack(found.pts.map(p => ({ ...p, w: this.size }))),
      ...(closed && fill !== 'none' && { fill: fill === 'solid' ? this.look.color : 'tint' }),
    };
    this.neat = new Ink(this.first);
    return true;
  }
  /** The pen moves on: the end of a line goes along, and any other shape gets bigger or smaller. */
  follow(p: Point) {
    const mx = p.x - this.from.x, my = p.y - this.from.y, far = Math.hypot(mx, my), { pts, shape } = this.first;
    if (!this.away && far < FREE) return;
    this.away = true;
    const k = far ? Math.max(0, far - FREE) / far : 0, dx = mx * k, dy = my * k;
    if (shape === 'line' || shape === 'arrow') {
      const [a, b] = unpack(pts), to = levelled(a, { x: b.x + dx, y: b.y + dy });
      if (Math.hypot(to.x - a.x, to.y - a.y) > 4) this.neat = new Ink({ ...this.first, pts: pack([a, { ...to, w: b.w }]) });
      return;
    }
    const { box } = new Ink(this.first), cx = (box.x0 + box.x1) / 2, cy = (box.y0 + box.y1) / 2;
    const grow = Math.max(0.15, Math.min(12, Math.hypot(this.from.x + dx - cx, this.from.y + dy - cy) / Math.max(8, Math.hypot(this.from.x - cx, this.from.y - cy))));
    this.neat = new Ink({ ...this.first, pts: moved(pts, 0, 0, grow, cx, cy).map((v, i) => i % 3 === 2 ? this.size : v) });
  }
  draw(ctx: CanvasRenderingContext2D, res: number, paper: PaperColor, grain?: Grain) { for (const i of layered([this.neat!])) drawInk({ ctx, res, x: 0, y: 0, grain }, i, paper); }
}

/** What a scribble goes over, when scribbling erases: nearly all of a stroke has to be under it. */
export function scribbled(pen: Pen, line: Point[], inks: Ink[], toScreen: (p: Point) => Point): Ink[] {
  if (!tools().writing.scribble || pen === 'marker' || pen === 'pencil' || pen === 'tape' || !isScribble(line)) return [];
  const over = coverOf(line), tapes = tapesOf(inks).filter(i => !isPeeled(i.rec)), xs = line.map(p => p.x), ys = line.map(p => p.y), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  return inks.filter(({ rec, box }) => {
    const a = toScreen({ x: box.x0, y: box.y0 }), b = toScreen({ x: box.x1, y: box.y1 });
    if (a.x > x1 || b.x < x0 || a.y > y1 || b.y < y0) return false;
    if (rec.src || rec.pen === 'tape' || tapes.some(t => hits(t.box, box))) return false;   // never something that is hidden
    const points = linesOf(rec).flat(), step = Math.max(1, Math.floor(points.length / 60)), some = points.filter((_, i) => i % step === 0);
    return some.filter(p => over(toScreen(p))).length >= some.length * 0.75;
  });
}
