// A finished stroke on a page, and the geometry for erasing and selecting it.
import { newId, type StrokeRec } from '../data/types';
import { pencilPaths, type Shades } from './pencil';
import { edgeOf, inset, isClosed, isShape, strands, type Point } from './shapes';
import { grow, hits, newBox, refine, trace, type Box, type LinePoint } from './stroke';

export class Ink {
  readonly box: Box;
  private coarse?: Path2D;
  private fine?: Path2D;
  private shaded: Shades<Path2D>[] = [];
  private body?: Ink;
  /** How wide the words in typed text are, once somebody looked: its box is mostly wider. */
  wide?: number;
  /** On a whiteboard: the first square it is in, as `places.ts` counts them. */
  square?: number;

  constructor(readonly rec: StrokeRec) {
    this.box = newBox();
    const p = rec.pts;
    if (rec.src && rec.turn) { for (const q of cornersOf(rec)) grow(this.box, q.x, q.y, 0.5); return; }
    if (isShape(rec)) { for (const line of strands(rec)) for (const q of line) grow(this.box, q.x, q.y, q.w * 0.75 + 0.5); return; }
    for (let i = 0; i < p.length; i += 3) grow(this.box, p[i], p[i + 1], p[i + 2] * 0.75 + 0.5);
  }

  /** The shape to fill, in page units. `res` is how many canvas pixels one unit covers. */
  path(res: number) {
    return res > 3.2 ? this.fine ??= pathOf(this.rec, 0.35) : this.coarse ??= pathOf(this.rec, 1);
  }
  /** The shapes to fill for a pencil, one for each darkness. */
  shades(res: number) { const near = res > 3.2; return this.shaded[+near] ??= pencilPaths(linesOf(this.rec), this.rec.size, near ? 0.35 : 1); }
  /** The fill of a filled shape, which is drawn under all ink. */
  get fill() { return this.body ??= new Ink(partsOf(this.rec)[0]); }
}
function pathOf(rec: StrokeRec, step: number) {
  const path = new Path2D();
  linesOf(rec).forEach(l => trace(l, l.length === 2 && rec.shape ? 1e4 : step, path));
  return path;
}
/** The lines that a stroke is drawn with: itself, or the sides of a shape. */
export const linesOf = (rec: StrokeRec) => isShape(rec) ? strands(rec) : [unpack(rec.pts)];

const parts = new WeakMap<StrokeRec, [StrokeRec, StrokeRec]>();
/** Whether this is only the fill of a shape, without its line. */
export const isFill = (rec: StrokeRec) => !!rec.fill && !rec.size;
/** A filled shape as its fill alone, which has no thickness, and its line alone. The wide line of a highlighter
 *  is see-through too, so its fill stays inside it: where they overlap would be darker. */
export function partsOf(rec: StrokeRec) {
  let p = parts.get(rec);
  if (!p) parts.set(rec, p = [{ ...rec, size: 0, ...(rec.pen === 'marker' && { pts: inset(rec, rec.size / 2) }) }, { ...rec, fill: undefined }]);
  return p;
}

/** The four corners of a picture, which can be turned around its middle. */
export function cornersOf({ pts: p, turn = 0 }: StrokeRec): Point[] {
  const cx = (p[0] + p[3]) / 2, cy = (p[1] + p[4]) / 2, c = Math.cos(turn), s = Math.sin(turn);
  return [[p[0], p[1]], [p[3], p[1]], [p[3], p[4]], [p[0], p[4]]].map(([x, y]) => ({ x: cx + (x - cx) * c - (y - cy) * s, y: cy + (x - cx) * s + (y - cy) * c }));
}

export function unpack(pts: Float32Array): LinePoint[] {
  const out: LinePoint[] = [];
  for (let i = 0; i < pts.length; i += 3) out.push({ x: pts[i], y: pts[i + 1], w: pts[i + 2] });
  return out;
}
export function pack(line: LinePoint[]) {
  const out = new Float32Array(line.length * 3);
  line.forEach((p, i) => { out[i * 3] = p.x; out[i * 3 + 1] = p.y; out[i * 3 + 2] = p.w; });
  return out;
}
/** A copy with a new id, and any changes on top. */
export const variant = (ink: Ink, changes: Partial<StrokeRec>) => new Ink({ ...ink.rec, ...changes, id: newId() });

/** Moves by (dx, dy) and scales by k around (cx, cy). */
export function moved(pts: Float32Array, dx: number, dy: number, k = 1, cx = 0, cy = 0) {
  const out = new Float32Array(pts.length);
  for (let i = 0; i < pts.length; i += 3) {
    out[i] = cx + (pts[i] - cx) * k + dx;
    out[i + 1] = cy + (pts[i + 1] - cy) * k + dy;
    out[i + 2] = pts[i + 2] * k;
  }
  return out;
}

/** Turned by `angle` around (cx, cy). A picture turns around its own middle, and that middle moves. */
export function turned(rec: StrokeRec, angle: number, cx: number, cy: number): Pick<StrokeRec, 'pts' | 'turn'> {
  const c = Math.cos(angle), s = Math.sin(angle), { pts } = rec, out = new Float32Array(pts);
  if (rec.src) {
    const x = (pts[0] + pts[3]) / 2 - cx, y = (pts[1] + pts[4]) / 2 - cy, dx = x * c - y * s - x, dy = x * s + y * c - y;
    out[0] += dx; out[3] += dx; out[1] += dy; out[4] += dy;
    const turn = Math.atan2(Math.sin((rec.turn ?? 0) + angle), Math.cos((rec.turn ?? 0) + angle));
    return { pts: out, turn: rec.typed || rec.show || Math.abs(turn) < 1e-4 ? undefined : turn };   // typed text and slides stay level
  }
  for (let i = 0; i < pts.length; i += 3) { const x = pts[i] - cx, y = pts[i + 1] - cy; out[i] = cx + x * c - y * s; out[i + 1] = cy + x * s + y * c; }
  return { pts: out };
}

/** The path an eraser took between two moments, as a thick line. */
export interface Swipe { ax: number; ay: number; bx: number; by: number; r: number }
export const swipeBox = (s: Swipe): Box => ({
  x0: Math.min(s.ax, s.bx) - s.r, y0: Math.min(s.ay, s.by) - s.r,
  x1: Math.max(s.ax, s.bx) + s.r, y1: Math.max(s.ay, s.by) + s.r,
});
function touched(p: LinePoint, s: Swipe) {
  const dx = s.bx - s.ax, dy = s.by - s.ay, l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((p.x - s.ax) * dx + (p.y - s.ay) * dy) / l2)) : 0;
  return Math.hypot(p.x - s.ax - dx * t, p.y - s.ay - dy * t) < s.r + p.w / 2;
}

/** Points along a line, close together, also where a straight part has only its two ends. */
function along(line: LinePoint[], step: number): LinePoint[] {
  if (line.length !== 2) return refine(line, step);
  const [a, b] = line, n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / step));
  return Array.from({ length: n + 1 }, (_, i) => ({ x: a.x + (b.x - a.x) * i / n, y: a.y + (b.y - a.y) * i / n, w: a.w + (b.w - a.w) * i / n }));
}

/** What is left of a stroke after erasing: null if untouched, otherwise the remaining pieces. */
/** Pictures are not erased: they are taken away with the lasso. */
export function cut(ink: Ink, s: Swipe): Ink[] | null {
  const { rec } = ink;
  if (rec.src || !hits(ink.box, swipeBox(s))) return null;
  // What is left of a shape is plain ink. The sides of a closed one stay together as one line, without its fill.
  const closed = isClosed(rec), lines = linesOf(rec), pieces: LinePoint[][] = [];
  let any = false;
  for (const line of closed ? [lines.flatMap((l, i) => along(l, 1.5).slice(i ? 1 : 0))] : lines.map(l => along(l, 1))) {
    let run: LinePoint[] | null = null;
    const mine: LinePoint[][] = [];
    for (const p of line) {
      if (touched(p, s)) { any = true; run = null; } else if (run) run.push(p); else mine.push(run = [p]);
    }
    // The place where a closed line begins is no gap.
    if (closed && mine.length > 1 && mine[0][0] === line[0] && run) mine[0] = [...mine.pop()!, ...mine[0].slice(1)];
    pieces.push(...mine.map(m => rec.shape && !closed && m.length > 1 ? [m[0], m[m.length - 1]] : m));
  }
  return any ? pieces.filter(p => p.length > 1).map(p => variant(ink, { pts: pack(p), ...(rec.shape && { shape: undefined, fill: undefined }) })) : null;
}
export function touches(ink: Ink, s: Swipe) {
  return !ink.rec.src && hits(ink.box, swipeBox(s)) && linesOf(ink.rec).some(l => along(l, 2).some(p => touched(p, s)));
}

/** Whether most of a stroke, or the middle of a picture, lies inside a drawn loop. */
export function inside(ink: Ink, loop: Point[]) {
  const p = ink.rec.pts;
  if (ink.rec.src) return contains(loop, (p[0] + Math.min(p[3], p[0] + (ink.wide ?? Infinity))) / 2, (p[1] + p[4]) / 2);
  let count = 0, all = p.length / 3;
  if (isShape(ink.rec)) { const points = linesOf(ink.rec).flatMap(l => along(l, 5)); all = points.length; for (const q of points) if (contains(loop, q.x, q.y)) count++; }
  else for (let i = 0; i < p.length; i += 3) if (contains(loop, p[i], p[i + 1])) count++;
  return count > all * 0.55;
}
/** The shape or picture at a place, the one on top first: on its line, or anywhere inside when it is filled. */
export function pickAt<T extends Ink>(inks: T[], x: number, y: number, reach: number): T | undefined {
  const at = { ax: x, ay: y, bx: x, by: y, r: reach }, on = (i: T) => i.rec.src ? contains(cornersOf(i.rec), x, y) : isShape(i.rec) && (touches(i, at) || (!!i.rec.fill && isClosed(i.rec) && contains(edgeOf(i.rec), x, y)));
  const under = inks.filter(on), lines = under.filter(i => !i.rec.src);
  return lines.find(i => touches(i, at)) ?? lines[lines.length - 1] ?? under[under.length - 1];
}
export function contains(loop: Point[], x: number, y: number) {
  let odd = false;
  for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
    const a = loop[i], b = loop[j];
    if (a.y > y !== b.y > y && x < (b.x - a.x) * (y - a.y) / (b.y - a.y) + a.x) odd = !odd;
  }
  return odd;
}
