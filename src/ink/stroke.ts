// Turns raw pen samples into one smooth, filled shape per stroke.
//
// Browsers can report pen positions rounded to whole pixels, which turns a slanted line into
// stair-steps. A rounded sample still tells us the true position to within half a pixel, so we
// look for the smoothest curve that stays inside that margin. Straight lines come out straight,
// and small letters keep their shape because no point can move further than the margin.
//
// Everything here works in screen pixels, because that is where the rounding happens.
import type { Pen } from '../data/types';

export interface Box { x0: number; y0: number; x1: number; y1: number }
export interface LinePoint { x: number; y: number; w: number }
interface Sample { x: number; y: number; t: number; p: number | null; lean: number }
interface Node extends Sample { s: number; n: number }

const SPACING = 0.9;      // average samples together until the pen has moved this far (px)
// How much of the line to look at around each point (px), widest first. The widest one that still
// explains every sample wins: long for straight lines, short for small curves and corners.
const WINDOWS = [36, 26, 18, 12, 8, 5];
const RAW = [5];          // with steadiness off
const MIN_NEIGHBOURS = 3; // fast strokes have few samples, so always look at this many each side
const SETTLE = 44;        // points this far behind the pen no longer change
// Steadiness: how long the string is that pulls the ink behind the pen (px), and how far a point may still be smoothed.
const STRING = [0, 0, 8, 20], EASE = [0, 0, 0.8, 1.4];
const EVEN = 6;           // widths that can change a lot are averaged over this many points each side

/** What can be set on a pen that changes the shape of its line. Without it, a pen does what is usual for it. */
export interface Habits { steady?: number; sharp?: boolean; speed?: boolean; tilt?: boolean }

export const newBox = (): Box => ({ x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity });
export function grow(b: Box, x: number, y: number, pad: number) {
  if (x - pad < b.x0) b.x0 = x - pad;
  if (y - pad < b.y0) b.y0 = y - pad;
  if (x + pad > b.x1) b.x1 = x + pad;
  if (y + pad > b.y1) b.y1 = y + pad;
}
export function join(a: Box, b: Box): Box {
  return { x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) };
}
export const hits = (a: Box, b: Box) => a.x0 <= b.x1 && a.x1 >= b.x0 && a.y0 <= b.y1 && a.y1 >= b.y0;

// How far a reported position can be from the real one, judged from the numbers themselves.
export function marginOf(samples: { x: number; y: number }[]) {
  const on = (step: number) => samples.every(p => Number.isInteger(p.x / step) && Number.isInteger(p.y / step));
  return on(1) ? 0.55 : on(0.5) ? 0.3 : 0.2;
}

// Weighted quadratic fit of x(s) and y(s) around point i, evaluated at that point.
// Unlike a plain average, this does not shrink curves. Also reports how badly it misses the samples.
function fitAt(p: Node[], i: number, lo: number, hi: number, reach: number) {
  let w0 = 0, w1 = 0, w2 = 0, w3 = 0, w4 = 0, x0 = 0, x1 = 0, x2 = 0, y0 = 0, y1 = 0, y2 = 0;
  for (let j = lo; j <= hi; j++) {
    const d = (p[j].s - p[i].s) / reach, a = 1 - Math.abs(d) ** 3;
    if (a <= 0) continue;
    const w = a * a * a, wd = w * d, wdd = wd * d;
    w0 += w; w1 += wd; w2 += wdd; w3 += wdd * d; w4 += wdd * d * d;
    x0 += w * p[j].x; x1 += wd * p[j].x; x2 += wdd * p[j].x;
    y0 += w * p[j].y; y1 += wd * p[j].y; y2 += wdd * p[j].y;
  }
  const c00 = w2 * w4 - w3 * w3, c01 = w2 * w3 - w1 * w4, c02 = w1 * w3 - w2 * w2;
  const c11 = w0 * w4 - w2 * w2, c12 = w1 * w2 - w0 * w3, c22 = w0 * w2 - w1 * w1;
  const det = w0 * c00 + w1 * c01 + w2 * c02;
  if (det < 1e-7) return null;
  const ax = (x0 * c00 + x1 * c01 + x2 * c02) / det, bx = (x0 * c01 + x1 * c11 + x2 * c12) / det, cx = (x0 * c02 + x1 * c12 + x2 * c22) / det;
  const ay = (y0 * c00 + y1 * c01 + y2 * c02) / det, by = (y0 * c01 + y1 * c11 + y2 * c12) / det, cy = (y0 * c02 + y1 * c12 + y2 * c22) / det;
  let worst = 0, sum = 0;
  for (let j = lo; j <= hi; j++) {
    const d = (p[j].s - p[i].s) / reach;
    const ex = Math.abs(ax + bx * d + cx * d * d - p[j].x), ey = Math.abs(ay + by * d + cy * d * d - p[j].y);
    worst = Math.max(worst, ex, ey); sum += ex * ex + ey * ey;
  }
  return { x: ax, y: ay, worst, rms: Math.sqrt(sum / (hi - lo + 1) / 2) };
}

const clamp = (v: number, lo: number, hi: number) => v < lo ? lo : v > hi ? hi : v;

export class Stroke {
  raw: Sample[] = [];          // every sample as reported; p is null without pressure
  private nodes: Node[] = [];  // samples averaged to even spacing
  line: LinePoint[] = [];      // smoothed centre line
  private margin = 0.55;

  private steady: number; private sharp: boolean; private speed: boolean; private tilt: boolean;
  private own: boolean;        // a pen whose width changes a lot, so it is evened out
  private string = { x: 0, y: 0, gone: 0 };   // the end of the string, and how far the pen has gone

  constructor(readonly size: number, readonly pen: Pen = 'ball', { steady = 1, sharp = pen === 'fountain' || pen === 'brush', speed = true, tilt = false }: Habits = {}) {
    this.steady = steady; this.sharp = sharp; this.speed = speed; this.tilt = tilt;
    this.own = pen === 'brush' || pen === 'pencil' || (tilt && pen !== 'marker');
  }

  /** How far the pen has travelled, in pixels. */
  get length() { return this.nodes.length ? this.nodes[this.nodes.length - 1].s : 0; }

  // Returns false for a sample that was skipped. Safari sometimes sends samples it already sent,
  // which would drag the line backwards and draw over itself.
  /** `lean` is how far the pen leans over, from 0 for writing to 1 for flat. */
  add(x: number, y: number, t: number, p: number | null = null, lean = 0) {
    const last = this.raw[this.raw.length - 1];
    if (last && (t < last.t || (t === last.t && x === last.x && y === last.y))) return false;
    this.raw.push({ x, y, t, p, lean });
    if (STRING[this.steady]) {
      const q = this.string;
      if (!last) { q.x = x; q.y = y; this.margin = EASE[this.steady]; }
      else {
        // The string gets its length on the way, so that the line starts at once and small things keep their shape.
        q.gone += Math.hypot(x - last.x, y - last.y);
        const d = Math.hypot(x - q.x, y - q.y), long = Math.min(STRING[this.steady], q.gone * 0.25);
        if (d <= long) return true;
        const k = 1 - long / d;
        q.x += (x - q.x) * k; q.y += (y - q.y) * k;
      }
      this.place({ x: q.x, y: q.y, t, p, lean });
      return true;
    }
    if (this.raw.length <= 40) this.margin = marginOf(this.raw);
    this.place({ x, y, t, p, lean });
    return true;
  }
  /** The pen lifts: the end of the string goes to where it stopped. */
  private catchUp() {
    const to = this.raw[this.raw.length - 1], n = this.nodes[this.nodes.length - 1];
    if (!STRING[this.steady] || !to) return;
    const d = Math.hypot(to.x - n.x, to.y - n.y), steps = Math.ceil(d / 2), from = this.nodes[Math.max(0, this.nodes.length - 6)], pace = n.s > from.s ? (n.t - from.t) / (n.s - from.s) : 1;
    for (let i = 1; i <= steps; i++) this.place({ x: n.x + (to.x - n.x) * i / steps, y: n.y + (to.y - n.y) * i / steps, t: n.t + d * pace * i / steps, p: n.p, lean: n.lean });
  }

  private place(r: Sample) {
    const nodes = this.nodes, n = nodes[nodes.length - 1];
    if (!n) { nodes.push({ ...r, n: 1, s: 0 }); return; }
    const d = Math.hypot(r.x - n.x, r.y - n.y);
    if (d >= SPACING) { nodes.push({ ...r, n: 1, s: n.s + d }); return; }
    if (nodes.length < 2) return;
    const k = 1 / (n.n + 1), prev = nodes[nodes.length - 2];   // same spot: average it in
    const x = n.x + (r.x - n.x) * k, y = n.y + (r.y - n.y) * k;
    nodes[nodes.length - 1] = { x, y, t: r.t, p: r.p, lean: r.lean, n: n.n + 1, s: prev.s + Math.hypot(x - prev.x, y - prev.y) };
  }

  // Smooths the stroke from point `from` to its end.
  private smooth(from: number) {
    const nodes = this.nodes, n = nodes.length, m = this.margin, windows = this.steady ? WINDOWS : RAW, start = Math.max(0, from - SETTLE);
    const wide: { x: number; y: number }[] = [];
    for (let i = start; i < n; i++) {
      let f: { x: number; y: number } = nodes[i];
      for (const size of windows) {
        let lo = i, hi = i;
        while (lo > 0 && (i - lo < MIN_NEIGHBOURS || nodes[i].s - nodes[lo].s < size)) lo--;
        while (hi < n - 1 && (hi - i < MIN_NEIGHBOURS || nodes[hi].s - nodes[i].s < size)) hi++;
        if (hi - lo < 3) break;
        const reach = Math.max(nodes[i].s - nodes[lo].s, nodes[hi].s - nodes[i].s) * 1.05;
        const fit = fitAt(nodes, i, lo, hi, reach);
        if (!fit) break;
        f = fit;
        if (fit.worst <= m * 1.1 && fit.rms <= m * 0.58) break;
      }
      wide.push({ x: clamp(f.x, nodes[i].x - m, nodes[i].x + m), y: clamp(f.y, nodes[i].y - m, nodes[i].y + m) });
    }
    const line: LinePoint[] = [];
    for (let i = from; i < n; i++) {
      const k = i - start, a = wide[k - 1], b = wide[k], c = wide[k + 1], a2 = wide[k - 2], c2 = wide[k + 2];
      // Light finishing pass; symmetric, so it never makes the line trail behind the pen.
      const q = !a || !c ? b : !a2 || !c2
        ? { x: (a.x + 2 * b.x + c.x) / 4, y: (a.y + 2 * b.y + c.y) / 4 }
        : { x: (a2.x + 4 * a.x + 6 * b.x + 4 * c.x + c2.x) / 16, y: (a2.y + 4 * a.y + 6 * b.y + 4 * c.y + c2.y) / 16 };
      line.push({ x: q.x, y: q.y, w: this.own ? 0 : this.width(i) });
    }
    if (this.own) this.even(line, from);
    return line;
  }
  private even(line: LinePoint[], from: number) {
    const n = this.nodes.length, first = Math.max(0, from - EVEN), w: number[] = [];
    for (let i = first; i < n; i++) w.push(this.width(i));
    for (let i = from; i < n; i++) {
      let sum = 0, all = 0;
      for (let j = Math.max(0, i - EVEN); j <= Math.min(n - 1, i + EVEN); j++) { const k = EVEN + 1 - Math.abs(j - i); sum += w[j - first] * k; all += k; }
      line[i - from].w = sum / all;
    }
  }

  private width(i: number) {
    if (this.pen === 'marker') return this.size;
    if (this.pen === 'brush') return this.brush(i);
    if (this.pen === 'pencil') return this.pencil(i);
    const nodes = this.nodes, a = nodes[Math.max(0, i - 5)], b = nodes[Math.min(nodes.length - 1, i + 5)];
    const fountain = this.pen === 'fountain';
    let w: number;
    if (nodes[i].p !== null) {
      let sum = 0, count = 0;
      for (let j = Math.max(0, i - 3); j <= Math.min(nodes.length - 1, i + 3); j++) { sum += nodes[j].p ?? 0; count++; }
      const p = Math.pow(sum / count, 0.6);
      w = this.size * (fountain ? 0.2 + 1.5 * p : 0.35 + 1.1 * p);
    } else {
      const speed = !this.speed ? 0.3 : b.t > a.t ? Math.min(1, (b.s - a.s) / (b.t - a.t) / 1.5) : 0;   // 1 is 1.5 px per ms
      w = this.size * (fountain ? 1.4 - 0.75 * speed : 1.08 - 0.3 * speed);
    }
    if (this.tilt) w *= 1 + 1.2 * nodes[i].lean;
    if (!fountain) return w;
    // A fountain nib draws thinner sideways than downwards, and starts and ends in a fine point.
    const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy);
    if (len > 0) w *= 1.08 - 0.3 * Math.abs(dx * 0.82 - dy * 0.57) / len;
    if (!this.sharp) return w;
    const reach = Math.min(24, this.size * 4), edge = Math.min(nodes[i].s, this.length - nodes[i].s) / reach;
    return edge < 1 && this.length > reach ? w * (0.4 + 0.6 * Math.sqrt(edge)) : w;
  }

  /** How fast the pen goes here, in px per ms. */
  private pace(i: number) {
    const { nodes } = this, a = nodes[Math.max(0, i - 5)], b = nodes[Math.min(nodes.length - 1, i + 5)];
    return b.t > a.t ? (b.s - a.s) / (b.t - a.t) : 0;
  }
  /** Down is thick and up is thin, the way people letter with a brush. Slow is thicker, and so is leaning over. */
  private brush(i: number) {
    const { nodes, size } = this, reach = Math.max(4, Math.min(18, size * 0.8)), n = nodes[i];
    let a = i, b = i;   // looked at over about its own width, so that it swells and thins gradually
    while (a > 0 && i - a < 14 && n.s - nodes[a].s < reach) a--;
    while (b < nodes.length - 1 && b - i < 14 && nodes[b].s - n.s < reach) b++;
    const dx = nodes[b].x - nodes[a].x, dy = nodes[b].y - nodes[a].y, len = Math.hypot(dx, dy), u = len ? (1 + (dy * 0.96 - dx * 0.28) / len) / 2 : 0.7, down = u * u * (3 - 2 * u);
    const press = n.p === null ? 1 : 0.35 + 1.5 * Math.pow(n.p, 0.8), slow = this.speed && n.p === null ? 1.14 - 0.4 * Math.min(1, this.pace(i) / 2) : 1;
    return size * (n.p === null ? 0.3 + 0.82 * down : 0.6 + 0.45 * down) * press * slow * (this.tilt ? 1 + 0.9 * n.lean : 1);
  }
  /** Leaning over makes it wide, and `pencil.ts` draws what is wide lighter. */
  private pencil(i: number) {
    const { p, lean } = this.nodes[i];
    return this.size * ((p === null ? 1.12 - 0.36 * Math.min(1, this.pace(i) / 1.6) : 0.6 + 0.9 * Math.pow(p, 0.7)) + (this.tilt ? 7 * lean : 0));
  }
  /** Sharp ends: the line begins and ends in a point. A dot stays a dot. */
  private point(line: LinePoint[]) {
    if (!this.sharp || this.pen === 'fountain' || this.pen === 'marker' || line.length !== this.nodes.length) return line;
    const { nodes, size, length } = this, brush = this.pen === 'brush', short = Math.min(1, length / (size * (brush ? 2 : 4)));
    if (short < 0.4) return line;
    const start = Math.min(size * (brush ? 1.5 : 5), length * 0.3), end = Math.min(size * (brush ? 2.6 : 8), length * 0.45), thin = 1 - short * (brush ? 0.86 : 0.8);
    const at = (i: number, edge: number) => { if (edge < 1) line[i] = { ...line[i], w: line[i].w * (thin + (1 - thin) * Math.sin(edge * Math.PI / 2)) }; };
    for (let i = 0; i < line.length && nodes[i].s < start; i++) at(i, 0.25 + 0.75 * nodes[i].s / start);
    for (let i = line.length - 1; i >= 0 && length - nodes[i].s < end; i--) at(i, (length - nodes[i].s) / end);
    return line;
  }

  /** The stroke as it looks right now. Cheap even for long strokes: settled parts are kept. */
  livePath() { return outline(this.live()); }
  /** Its centre line. The first `line.length` points no longer change, except for the sharp point at the start. */
  live() {
    const from = Math.max(0, this.nodes.length - SETTLE);
    this.line.length = Math.min(this.line.length, from);
    const missing = this.line.length, end = this.smooth(missing), settled = Math.max(0, from - missing);
    this.line.push(...end.slice(0, settled));
    return this.point(this.line.concat(end.slice(settled)));
  }

  /** What it would be if the pen lifted now, while it can still go on. */
  soFar() {
    const { nodes, line } = this;
    this.nodes = nodes.slice();
    const all = this.finish();
    this.nodes = nodes; this.line = line;
    return all;
  }
  /** Smooths the whole stroke one last time and returns its centre line. */
  finish() {
    this.catchUp();
    this.line = this.point(this.smooth(0));
    if (this.line.length < 3) for (const p of this.line) p.w = Math.max(p.w, this.size * 1.15);
    return this.line;
  }

  /** True when the stroke is close enough to a line that holding the pen should straighten it. */
  get straightish() {
    const n = this.nodes, a = n[0], b = n[n.length - 1];
    if (!a) return false;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len < 40 || this.length > len * 1.25) return false;
    return n.every(p => Math.abs((p.x - a.x) * (b.y - a.y) - (p.y - a.y) * (b.x - a.x)) / len < Math.max(6, len * 0.1));
  }
}

// One closed shape around the line. Filling it once gives clean, soft edges.
// `step` is the longest straight piece allowed; use a smaller one when drawing zoomed in.
export function outline(line: LinePoint[], step = 1.2) {
  const path = new Path2D();
  trace(line, step, path);
  return path;
}
/** Where an outline is drawn: a canvas path, or a page of an exported PDF. */
export type Path = Pick<Path2D, 'moveTo' | 'lineTo' | 'arc' | 'closePath'>;
export function trace(line: LinePoint[], step: number, path: Path) {
  if (!line.length) return;
  const circle = (p: LinePoint) => { path.moveTo(p.x + p.w / 2, p.y); path.arc(p.x, p.y, p.w / 2, 0, Math.PI * 2); };
  const pts = refine(line, step);
  if (pts.length < 2) { circle(line[0]); return; }
  const left: number[] = [], right: number[] = [], last = pts.length - 1;
  let px = 0, py = 0;
  for (let i = 0; i <= last; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(last, i + 1)];
    let dx = b.x - a.x, dy = b.y - a.y;
    const len = Math.hypot(dx, dy);
    if (len < 1e-6) { dx = px; dy = py; } else { dx /= len; dy /= len; }
    if (i && dx * px + dy * py < 0.3) circle(pts[i]);   // sharp turn: round it off
    px = dx; py = dy;
    const r = pts[i].w / 2;
    left.push(pts[i].x + dy * r, pts[i].y - dx * r);
    right.push(pts[i].x - dy * r, pts[i].y + dx * r);
  }
  path.moveTo(left[0], left[1]);
  for (let i = 2; i < left.length; i += 2) path.lineTo(left[i], left[i + 1]);
  const e = pts[last], ea = Math.atan2(left[left.length - 1] - e.y, left[left.length - 2] - e.x);
  path.arc(e.x, e.y, e.w / 2, ea, ea + Math.PI);
  for (let i = right.length - 2; i >= 0; i -= 2) path.lineTo(right[i], right[i + 1]);
  const b = pts[0], ba = Math.atan2(right[1] - b.y, right[0] - b.x);
  path.arc(b.x, b.y, b.w / 2, ba, ba + Math.PI);
  path.closePath();
}

/** How many pieces `refine` makes between two points. */
export const parts = (a: LinePoint, b: LinePoint, step: number, most = Math.ceil(28.8 / step)) => Math.min(most, Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / step)));
/** Adds points along a Catmull-Rom curve where the line's points are far apart. */
export function refine(line: LinePoint[], step: number): LinePoint[] {
  const out: LinePoint[] = [], most = Math.ceil(28.8 / step);
  for (let i = 0; i < line.length - 1; i++) {
    const p0 = line[Math.max(0, i - 1)], p1 = line[i], p2 = line[i + 1], p3 = line[Math.min(line.length - 1, i + 2)];
    const n = parts(p1, p2, step, most);
    for (let k = 0; k < n; k++) {
      const t = k / n, t2 = t * t, t3 = t2 * t;
      const h = (a: number, b: number, c: number, d: number) => 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (3 * b - a - 3 * c + d) * t3);
      out.push({ x: h(p0.x, p1.x, p2.x, p3.x), y: h(p0.y, p1.y, p2.y, p3.y), w: p1.w + (p2.w - p1.w) * t });
    }
  }
  if (line.length) out.push(line[line.length - 1]);
  return out;
}

/** Leaves out points that make no visible difference, so that exported files stay small. */
export function simplify(line: LinePoint[], tolerance: number): LinePoint[] {
  if (line.length < 3) return line;
  const keep = new Uint8Array(line.length), parts = [[0, line.length - 1]];
  keep[0] = keep[line.length - 1] = 1;
  for (let part = parts.pop(); part; part = parts.pop()) {
    const [from, to] = part, a = line[from], b = line[to], dx = b.x - a.x, dy = b.y - a.y, len2 = dx * dx + dy * dy;
    let worst = tolerance, at = 0;
    for (let i = from + 1; i < to; i++) {
      const p = line[i], t = len2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2)) : 0;
      const off = Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy) + Math.abs(p.w - a.w - t * (b.w - a.w)) / 2;
      if (off > worst) { worst = off; at = i; }
    }
    if (at) { keep[at] = 1; parts.push([from, at], [at, to]); }
  }
  return line.filter((_, i) => keep[i]);
}
