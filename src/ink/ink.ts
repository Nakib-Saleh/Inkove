// A finished stroke on a page, and the geometry for erasing and selecting it.
import { newId, type StrokeRec } from '../data/types';
import { pencilPaths, type Shades } from './pencil';
import { grow, hits, newBox, outline, refine, type Box, type LinePoint } from './stroke';

export class Ink {
  readonly box: Box;
  private coarse?: Path2D;
  private fine?: Path2D;
  private shaded: Shades<Path2D>[] = [];

  constructor(readonly rec: StrokeRec) {
    this.box = newBox();
    const p = rec.pts;
    for (let i = 0; i < p.length; i += 3) grow(this.box, p[i], p[i + 1], p[i + 2] * 0.75 + 0.5);
  }

  /** The shape to fill, in page units. `res` is how many canvas pixels one unit covers. */
  path(res: number) {
    return res > 3.2 ? this.fine ??= outline(unpack(this.rec.pts), 0.35) : this.coarse ??= outline(unpack(this.rec.pts), 1);
  }
  /** The shapes to fill for a pencil, one for each darkness. */
  shades(res: number) { const near = res > 3.2; return this.shaded[+near] ??= pencilPaths(unpack(this.rec.pts), this.rec.size, near ? 0.35 : 1); }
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

/** What is left of a stroke after erasing: null if untouched, otherwise the remaining pieces. */
/** Pictures are not erased: they are taken away with the lasso. */
export function cut(ink: Ink, s: Swipe): Ink[] | null {
  if (ink.rec.src || !hits(ink.box, swipeBox(s))) return null;
  const line = refine(unpack(ink.rec.pts), 1), pieces: LinePoint[][] = [];
  let run: LinePoint[] | null = null, any = false;
  for (const p of line) {
    if (touched(p, s)) { any = true; run = null; } else if (run) run.push(p); else pieces.push(run = [p]);
  }
  return any ? pieces.filter(p => p.length > 1).map(p => variant(ink, { pts: pack(p) })) : null;
}
export function touches(ink: Ink, s: Swipe) {
  return !ink.rec.src && hits(ink.box, swipeBox(s)) && refine(unpack(ink.rec.pts), 2).some(p => touched(p, s));
}

/** Whether most of a stroke, or the middle of a picture, lies inside a drawn loop. */
export function inside(ink: Ink, loop: { x: number; y: number }[]) {
  const p = ink.rec.pts;
  if (ink.rec.src) return contains(loop, (p[0] + p[3]) / 2, (p[1] + p[4]) / 2);
  let count = 0;
  for (let i = 0; i < p.length; i += 3) if (contains(loop, p[i], p[i + 1])) count++;
  return count * 3 > p.length * 0.55;
}
function contains(loop: { x: number; y: number }[], x: number, y: number) {
  let odd = false;
  for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
    const a = loop[i], b = loop[j];
    if (a.y > y !== b.y > y && x < (b.x - a.x) * (y - a.y) / (b.y - a.y) + a.x) odd = !odd;
  }
  return odd;
}
