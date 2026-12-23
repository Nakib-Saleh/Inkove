// The pencil. Its line is filled with grain, as if it only touches the high spots of the paper. The
// grain belongs to the page and not to the stroke, so that shading twice in the same place leaves the
// same spots white, as on real paper.
//
// How dark a line is comes from its width compared with the thickness of the pencil, so nothing more
// has to be stored: about as wide is dark, much wider was shaded with the pencil leaning over, and
// thinner was drawn fast.
import { parts, refine, type LinePoint, type Path, type Stroke } from './stroke';

const LEVELS = 8, SIDE = 160, FINE = 2.5;   // the grain repeats every 160 points, and there are 2.5 to a page unit
const LONG = 48;                          // points in one piece of a line: finished pieces are kept while the pen goes on
/** How much of the paper is covered at this level, and how dark the covered spots are. */
const cover = (level: number) => 0.5 + 0.45 * level / (LEVELS - 1);
export const darkness = (level: number) => 0.46 + 0.48 * level / (LEVELS - 1);
/** The same without grain. */
export const tone = (level: number) => cover(level) * darkness(level);
/** A place between the levels for a line that is `r` times as wide as the pencil. */
const levelOf = (r: number) => (LEVELS - 1) * (r < 1.25 ? Math.max(0.3, Math.min(1, 0.5 + (r - 0.6) * 1.25)) : 1.3 / (1 + 0.42 * (r - 1.25)) - 0.3);

/** The shape of each level, by its number. */
export type Shades<P> = (P | undefined)[];

/** Adds one piece of a line to the shapes of the levels it has. Neighbours share an edge, so no seam shows. */
function piece<P extends Path>(line: LinePoint[], from: number, to: number, size: number, step: number, into: Shades<P>, make: () => P) {
  // Two points more at each side, so that the curve and its edges are the same as without cutting.
  const a = Math.max(0, from - 2), b = Math.min(line.length - 1, to + 2), pts = refine(line.slice(a, b + 1), step);
  let first = 0, last = 0;
  for (let i = a; i < to; i++) { const n = parts(line[i], line[i + 1], step); if (i < from) first += n; last += n; }
  let level = -1, px = 0, py = 0, side: number[] = [], back: number[] = [], path!: P;
  const close = () => { path.moveTo(side[0], side[1]); for (let k = 2; k < side.length; k += 2) path.lineTo(side[k], side[k + 1]); for (let k = back.length - 2; k >= 0; k -= 2) path.lineTo(back[k], back[k + 1]); path.closePath(); };
  const round = (p: LinePoint) => { path.moveTo(p.x + p.w / 2, p.y); path.arc(p.x, p.y, p.w / 2, 0, Math.PI * 2); path.closePath(); };
  for (let i = first; i <= last; i++) {
    const p = pts[i], q = pts[Math.max(0, i - 1)], n = pts[Math.min(pts.length - 1, i + 1)], r = p.w / 2, dark = Math.max(0, Math.min(LEVELS - 1, levelOf(p.w / size)));
    let dx = n.x - q.x, dy = n.y - q.y;
    const len = Math.hypot(dx, dy);
    if (len < 1e-6) { dx = px; dy = py; } else { dx /= len; dy /= len; }
    const turn = i > first && (dx * px + dy * py < 0.3 || Math.abs(dx * py - dy * px) * r > Math.hypot(p.x - q.x, p.y - q.y) * 0.9);   // tighter than the line is wide
    px = dx; py = dy;
    side.push(p.x + dy * r, p.y - dx * r); back.push(p.x - dy * r, p.y + dx * r);
    if (level < 0 || Math.abs(dark - level) > 0.7) {
      if (level >= 0) { close(); side = side.slice(-2); back = back.slice(-2); }
      level = Math.round(dark);
      path = into[level] ??= make();
    }
    if (turn || (from === 0 && i === first) || (to === line.length - 1 && i === last)) round(p);
  }
  if (side.length > 2) close();
}

/** Cuts a finished line into the shapes to fill. */
export function shades<P extends Path>(line: LinePoint[], size: number, step: number, make: () => P): Shades<P> {
  const out: Shades<P> = [];
  for (let i = 0; i === 0 || i < line.length - 1; i += LONG) piece(line, i, Math.min(line.length - 1, i + LONG), size, step, out, make);
  return out;
}

const newPath = () => new Path2D();
export const pencilPaths = (line: LinePoint[], size: number, step: number) => shades(line, size, step, newPath);

/** A pencil line that is still being drawn. */
export class LivePencil {
  private done: Shades<Path2D> = [];
  private upTo = 0;
  constructor(private stroke: Stroke) {}
  /** `straight` is drawn instead, while the pen is held still to make its line straight. */
  draw(ctx: CanvasRenderingContext2D, color: string, res: number, at: Grain, straight: LinePoint[] | null) {
    if (straight) { fill(ctx, pencilPaths(straight, this.stroke.size, 1.2), color, tooSlow ? 0 : res, at); return; }
    const line = this.stroke.live(), settled = this.stroke.line.length, { size } = this.stroke, rest: Shades<Path2D> = [];
    while (this.upTo + LONG + 2 < settled) { piece(line, this.upTo, this.upTo + LONG, size, 1.2, this.done, newPath); this.upTo += LONG; }
    for (let i = this.upTo; i === this.upTo || i < line.length - 1; i += LONG) piece(line, i, Math.min(line.length - 1, i + LONG), size, 1.2, rest, newPath);
    fill(ctx, this.done, color, tooSlow ? 0 : res, at); fill(ctx, rest, color, tooSlow ? 0 : res, at);
  }
}
/** Where the grain is while the pen is down: the zero point of the page, and its scale. */
export interface Grain { x: number; y: number; k: number }
const PAGE: Grain = { x: 0, y: 0, k: 1 };

// If this device can't keep up with the grain, the line is plain while the pen is down, and gets its grain when it lifts.
let tooSlow = false;
export function felt(frames: number, slow: number) { if (frames > 40 && slow > frames * 0.12) tooSlow = true; }

/** Fills the shapes. `res` is how many canvas pixels a page unit covers: when that is very few, the grain is too fine to see. */
export function fill(ctx: CanvasRenderingContext2D, all: Shades<Path2D>, color: string, res: number, at = PAGE) {
  const before = ctx.globalAlpha;
  all.forEach((path, level) => {
    if (!path) return;
    if (res < 0.7) { ctx.globalAlpha = before * tone(level); ctx.fillStyle = color; } else {
      const p = patternOf(ctx, color, level);
      p.setTransform({ a: at.k / FINE, d: at.k / FINE, e: at.x, f: at.y });
      ctx.fillStyle = p;
    }
    ctx.fill(path);
    ctx.globalAlpha = before;
  });
}

/** For every point of the grain, how much of the paper is higher: 0 is the highest spot. Always the same, and its edges fit together. */
let heights: Float32Array | null = null;
export function paper() {
  if (heights) return heights;
  let seed = 20261223;
  const random = () => { seed = Math.imul(seed ^ seed >>> 15, seed | 1); seed ^= seed + Math.imul(seed ^ seed >>> 7, seed | 61); return ((seed ^ seed >>> 14) >>> 0) / 2 ** 32; };
  // Speckles of two sizes: noise that is blurred a little, and noise that is blurred more. It goes on around the edges.
  const n = SIDE * SIDE, sum = new Float32Array(n), wrap = (v: number) => (v + SIDE) % SIDE;
  for (const [blur, weight] of [[0.68, 1], [1.4, 0.5]]) {
    const far = Math.ceil(blur * 2.5), k = Array.from({ length: far * 2 + 1 }, (_, i) => Math.exp(-((i - far) ** 2) / (2 * blur * blur)));
    const from = Float32Array.from({ length: n }, () => random() - 0.5), half = new Float32Array(n);
    for (let y = 0; y < SIDE; y++) for (let x = 0; x < SIDE; x++) k.forEach((v, i) => { half[y * SIDE + x] += v * from[y * SIDE + wrap(x + i - far)]; });
    for (let y = 0; y < SIDE; y++) for (let x = 0; x < SIDE; x++) k.forEach((v, i) => { sum[y * SIDE + x] += weight * v * half[wrap(y + i - far) * SIDE + x] / blur; });
  }
  const order = Array.from(sum.keys()).sort((a, b) => sum[b] - sum[a]);
  heights = new Float32Array(n);
  order.forEach((at, i) => { heights![at] = i / n; });
  return heights;
}
export const grainSize = { side: SIDE, fine: FINE };
/** How dark each point is at a level, from 0 to 1. What is covered at one level is covered at every darker one. */
export function grain(level: number, soft = 0.5) {
  const c = cover(level), d = darkness(level);
  return paper().map(h => Math.max(0, Math.min(1, (c - h) / soft + 0.5)) * d);
}
const patterns = new Map<string, CanvasPattern>();
function patternOf(ctx: CanvasRenderingContext2D, color: string, level: number) {
  const key = `${color}${level}`;
  let p = patterns.get(key);
  if (!p) {
    const c = document.createElement('canvas'), k = c.getContext('2d')!, data = new ImageData(SIDE, SIDE);
    c.width = c.height = SIDE;
    grain(level).forEach((v, i) => { data.data[i * 4 + 3] = v * 255; });
    k.putImageData(data, 0, 0);
    k.globalCompositeOperation = 'source-in'; k.fillStyle = color; k.fillRect(0, 0, SIDE, SIDE);
    patterns.set(key, p = ctx.createPattern(c, 'repeat')!);
    if (patterns.size > 80) patterns.delete(patterns.keys().next().value!);
  }
  return p;
}
