// Turns one rough stroke into a neat shape, and knows how neat shapes are built up from their corners.
//
// The rough stroke is compared with an oval and with shapes of 3 to 10 straight sides, and the simplest
// one that fits well wins. When nothing fits well the answer is null, and the ink stays as it was drawn.
import type { Shape, StrokeRec } from '../data/types';
import type { LinePoint } from './stroke';

export interface Point { x: number; y: number }
export interface Found { shape: Shape; pts: Point[] }

const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const mid = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const cross = (a: Point, b: Point, c: Point) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
const lengthOf = (p: Point[]) => { let s = 0; for (let i = 1; i < p.length; i++) s += dist(p[i - 1], p[i]); return s; };
const around = (p: Point[]) => lengthOf(p) + dist(p[p.length - 1], p[0]);
const areaOf = (p: Point[]) => { let s = 0; for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; s += a.x * b.y - b.x * a.y; } return s / 2; };
const angleAt = (a: Point, c: Point, b: Point) => Math.acos(Math.max(-1, Math.min(1, ((a.x - c.x) * (b.x - c.x) + (a.y - c.y) * (b.y - c.y)) / (dist(a, c) * dist(b, c) || 1))));
const tan = (degrees: number) => Math.tan(degrees * Math.PI / 180);

/** The same line with `n` points, evenly spread. */
export function spread(p: Point[], n: number): Point[] {
  const step = lengthOf(p) / (n - 1), out = [p[0]];
  if (!step) return out;
  let done = 0;
  for (let i = 1; i < p.length && out.length < n; i++) {
    const a = p[i - 1], b = p[i], d = dist(a, b);
    while (d && done + d >= step * out.length - 1e-9 && out.length < n) { const t = (step * out.length - done) / d; out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }); }
    done += d;
  }
  while (out.length < n) out.push(p[p.length - 1]);
  return out;
}

/** The end of a line, moved to be exactly level or upright when it nearly is. */
export function levelled(from: Point, to: Point, by = 0.05): Point {
  const dx = Math.abs(to.x - from.x), dy = Math.abs(to.y - from.y);
  return dy < dx * by ? { x: to.x, y: from.y } : dx < dy * by ? { x: from.x, y: to.y } : to;
}

/** The shape that a stroke was meant to be, or null. `least` is how big it has to be, in the same units. */
export function recognise(drawn: Point[], least = 40): Found | null {
  // A pen that holds still shakes a little, which would count as a longer line.
  const raw: Point[] = [];
  for (const q of drawn) if (!raw.length || dist(q, raw[raw.length - 1]) >= 2) raw.push(q);
  if (raw.length < 2) return null;
  const whole = lengthOf(raw);
  if (whole < least) return null;
  return lineIn(raw, whole, least) ?? closedIn(raw, whole, least) ?? arrowIn(raw, whole, least);
}

function straight(p: Point[], from: Point, to: Point, length: number, loose = 1) {
  const len = dist(from, to);
  return len > 0 && length <= len * 1.25 && p.every(q => Math.abs(cross(from, to, q)) / len < Math.max(6, len * 0.1) * loose);
}
function lineIn(p: Point[], whole: number, least: number): Found | null {
  const a = p[0], b = p[p.length - 1];
  return dist(a, b) >= least && straight(p, a, b, whole) ? { shape: 'line', pts: [a, levelled(a, b)] } : null;
}

/** A shaft, and then a head: back from the tip on both sides, in either order, with or without a line between its two ends. */
function arrowIn(raw: Point[], whole: number, least: number): Found | null {
  const p = spread(raw, 120), far = p.map(q => dist(p[0], q)), most = Math.max(...far);
  if (most < least) return null;
  let tip = far.findIndex(d => d > most * 0.92);
  while (tip < p.length - 1 && Math.max(far[tip + 1], far[tip + 2] ?? 0) > far[tip]) tip++;
  const a = p[0], b = p[tip], len = far[tip], head = p.slice(tip);
  if (head.length < 6 || !straight(p.slice(0, tip + 1), a, b, lengthOf(p.slice(0, tip + 1)), 1.1)) return null;
  const ux = (b.x - a.x) / len, uy = (b.y - a.y) / len;
  let left = { back: 0, side: 0 }, right = { back: 0, side: 0 };
  for (const q of head) {
    const back = (b.x - q.x) * ux + (b.y - q.y) * uy, side = (q.x - b.x) * -uy + (q.y - b.y) * ux;
    if (back < -len * 0.12 - 3 || back > len * 0.65) return null;
    if (side < left.side) left = { back, side };
    if (side > right.side) right = { back, side };
  }
  const l = -left.side, r = right.side, small = Math.min(l, r), big = Math.max(l, r), wings = Math.hypot(left.back, l) + Math.hypot(right.back, r);
  if (small < Math.max(4, len * 0.04) || small < big * 0.28 || left.back < l * 0.25 || right.back < r * 0.25 || big > len * 0.6) return null;
  const ink = whole * (p.length - tip) / p.length;
  return ink < wings * 2.7 + 8 ? { shape: 'arrow', pts: [a, levelled(a, b)] } : null;
}

/* ---------- closed shapes ---------- */
const N = 60, MOST = 10;
/** How much better a shape with more sides has to fit. An oval has no corners to choose, but a shape with many corners looks like one. */
const COST = [0, 0, 0, 1, 1.3, 2.3, 2.7, 3, 3.1, 3.2, 3.3], OVAL = 1.4;

/** Leaves out what sticks out past the place where the line meets itself. Null when it doesn't close. */
function closeUp(raw: Point[], whole: number): Point[] | null {
  const n = 160, p = spread(raw, n), step = whole / (n - 1);
  let best = Infinity, from = 0, to = n - 1;
  for (let i = 0; i < n * 0.25; i++) for (let j = n - 1; j > n * 0.7; j--) {
    const d = dist(p[i], p[j]) + (i + n - 1 - j) * step * 0.12;
    if (d < best) { best = d; from = i; to = j; }
  }
  return dist(p[from], p[to]) > whole * 0.14 || from + n - 1 - to > n * 0.17 ? null : p.slice(from, to + 1);
}

function closedIn(raw: Point[], whole: number, least: number): Found | null {
  const loop = closeUp(raw, whole);
  if (!loop) return null;
  const area = Math.abs(areaOf(loop)), R = Math.sqrt(area / Math.PI), xs = loop.map(q => q.x), ys = loop.map(q => q.y);
  if (Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) < least * 1.1 || R < least * 0.2) return null;
  // Once around, and no more: an 8, a knot or a scribble goes around another number of times. The corner where it began and ended doesn't count.
  const p = spread(loop, N);
  let turn = 0;
  for (let i = 2; i < N - 2; i++) { const a = p[i - 1], b = p[i], c = p[i + 1]; turn += Math.atan2(cross(a, b, c), (b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y)); }
  if (Math.abs(turn) < 3 || Math.abs(turn) > 7.4) return null;

  const oval = ovalOf(loop), floor = R * 0.01 + 0.3;
  let win: { score: number; corners: Point[] | null; miss: number } = { score: (oval.miss + floor) * OVAL, corners: null, miss: oval.miss };
  for (const { corners, miss } of sided(p)) {
    const score = (miss + floor) * COST[corners.length];
    if (score < win.score) win = { score, corners, miss };
  }
  const length = around(loop), near = (l: number) => length > l * 0.82 && length < l * 1.2;
  if (!win.corners) {
    if (oval.miss > R * 0.1 + 0.6 || oval.b < 6 || !near(around(dense(oval.box)))) return null;
    return { shape: 'ellipse', pts: neatOval(oval) };
  }
  const corners = unbend(sharpen(win.corners, Math.sqrt(area), loop[0], loop[loop.length - 1])), miss = missOf(p, corners), k = corners.length, sizes = corners.map((c, i) => dist(c, corners[(i + 1) % k]));
  const bends = corners.map((c, i) => cross(corners[(i + k - 1) % k], c, corners[(i + 1) % k]) * Math.sign(turn)), hollow = bends.some(b => b < 0);
  if (miss > R * (hollow ? 0.05 : k > 4 ? 0.06 : k > 3 ? 0.085 : 0.11) + 0.6 || !near(around(corners)) || Math.min(...sizes) < Math.max(least * 0.22, length * 0.035)) return null;
  if (hollow ? k < 5 || R * 2 < least * 1.5 : k > 6) return null;
  for (let i = 0; i < k; i++) {
    const angle = angleAt(corners[(i + k - 1) % k], corners[i], corners[(i + 1) % k]);
    if (angle < 0.22 || angle > (k > 4 ? 2.79 : 2.62)) return null;
  }
  return { shape: 'polygon', pts: neatSides(corners) };
}

/**
 * A corner that was drawn round can look like a short side of its own, and so can the opening between the
 * start and the end. Then the sides next to it are made longer until they meet.
 */
function sharpen(p: Point[], size: number, start: Point, end: Point): Point[] {
  const gap = dist(start, end), open = mid(start, end);
  for (let i = 0; i < p.length && p.length > 3; i++) {
    const k = p.length, b = p[i], c = p[(i + 1) % k], a = p[(i + k - 1) % k], d = p[(i + 2) % k], len = dist(b, c), opening = gap > size * 0.08 && dist(mid(b, c), open) < gap * 0.6 && len < gap * 1.8;
    if (len > size * 0.55 && !opening) continue;
    const at = meet({ ...a, turn: Math.atan2(b.y - a.y, b.x - a.x) }, { ...d, turn: Math.atan2(c.y - d.y, c.x - d.x) });
    if (!at || Math.abs(cross(b, c, at)) / len > size * (opening ? 0.7 : k === 4 ? 0.26 : 0.13) || dist(at, b) + dist(at, c) > len * (opening || k === 4 ? 4 : 2)) continue;
    const rest = p.filter((_, j) => j !== (i + 1) % k); rest[rest.indexOf(b)] = at;
    return sharpen(rest, size, start, end);
  }
  return p;
}

/** A side that was drawn a little bent can look like two. */
function unbend(p: Point[]): Point[] {
  const i = p.length > 3 && p.length < 6 ? p.findIndex((c, i) => angleAt(p[(i + p.length - 1) % p.length], c, p[(i + 1) % p.length]) > 2.6) : -1;
  return i < 0 ? p : unbend(p.filter((_, j) => j !== i));
}
/** How far points are from the sides of a shape, on average. */
function missOf(p: Point[], corners: Point[]) {
  let sum = 0;
  for (const q of p) {
    let near = Infinity;
    for (let i = 0; i < corners.length; i++) {
      const a = corners[i], b = corners[(i + 1) % corners.length], dx = b.x - a.x, dy = b.y - a.y, t = Math.max(0, Math.min(1, ((q.x - a.x) * dx + (q.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
      near = Math.min(near, (q.x - a.x - dx * t) ** 2 + (q.y - a.y - dy * t) ** 2);
    }
    sum += near;
  }
  return Math.sqrt(sum / p.length);
}

interface Oval { c: Point; a: number; b: number; turn: number; miss: number; box: Point[] }
/** The oval with the same area, middle and spread as the inside of a closed line, and how far the line is from it. */
function ovalOf(p: Point[]): Oval {
  const o = p[0];
  let A = 0, cx = 0, cy = 0, xx = 0, yy = 0, xy = 0;
  for (let i = 0; i < p.length; i++) {
    const x0 = p[i].x - o.x, y0 = p[i].y - o.y, q = p[(i + 1) % p.length], x1 = q.x - o.x, y1 = q.y - o.y, f = x0 * y1 - x1 * y0;
    A += f / 2; cx += (x0 + x1) * f / 6; cy += (y0 + y1) * f / 6;
    xx += (x0 * x0 + x0 * x1 + x1 * x1) * f / 12; yy += (y0 * y0 + y0 * y1 + y1 * y1) * f / 12;
    xy += (x0 * y1 + 2 * x0 * y0 + 2 * x1 * y1 + x1 * y0) * f / 24;
  }
  cx /= A; cy /= A; xx = xx / A - cx * cx; yy = yy / A - cy * cy; xy = xy / A - cx * cy;
  const half = (xx + yy) / 2, off = Math.hypot((xx - yy) / 2, xy), a = 2 * Math.sqrt(Math.max(0, half + off)), b = 2 * Math.sqrt(Math.max(1e-6, half - off));
  const turn = Math.atan2(2 * xy, xx - yy) / 2, c = { x: cx + o.x, y: cy + o.y }, cos = Math.cos(turn), sin = Math.sin(turn);
  let sum = 0;
  for (const q of p) {
    const x = q.x - c.x, y = q.y - c.y, u = x * cos + y * sin, v = y * cos - x * sin, rho = Math.hypot(u / a, v / b);
    sum += rho ? ((rho - 1) * rho / Math.hypot(u / (a * a), v / (b * b))) ** 2 : b * b;
  }
  return { c, a, b, turn, miss: Math.sqrt(sum / p.length), box: boxAround(c, a, b, turn) };
}
const boxAround = (c: Point, a: number, b: number, turn: number): Point[] => {
  const cos = Math.cos(turn), sin = Math.sin(turn);
  return [[-a, -b], [a, -b], [a, b], [-a, b]].map(([u, v]) => ({ x: c.x + u * cos - v * sin, y: c.y + u * sin + v * cos }));
};

/** For every number of sides, the straight sides that lie closest to a closed line. */
function sided(p: Point[]): { corners: Point[]; miss: number }[] {
  const X = [0], Y = [0], XX = [0], YY = [0], XY = [0], o = p[0];
  for (let i = 0; i < N * 2; i++) { const x = p[i % N].x - o.x, y = p[i % N].y - o.y; X.push(X[i] + x); Y.push(Y[i] + y); XX.push(XX[i] + x * x); YY.push(YY[i] + y * y); XY.push(XY[i] + x * y); }
  // The straight line through points i to j, and how far they are from it, squared and added up.
  const side = (i: number, j: number) => {
    const n = j - i + 1, x = (X[j + 1] - X[i]) / n, y = (Y[j + 1] - Y[i]) / n, xx = (XX[j + 1] - XX[i]) / n - x * x, yy = (YY[j + 1] - YY[i]) / n - y * y, xy = (XY[j + 1] - XY[i]) / n - x * y;
    return { x: x + o.x, y: y + o.y, turn: Math.atan2(2 * xy, xx - yy) / 2, miss: Math.max(0, (xx + yy) / 2 - Math.hypot((xx - yy) / 2, xy)) * n };
  };
  const cost = new Float64Array(N * (N + 1));
  for (let i = 0; i < N; i++) for (let l = 2; l < N; l++) cost[i * (N + 1) + l] = side(i, i + l).miss;
  const out: { corners: Point[]; miss: number }[] = [], best = new Float64Array(MOST + 1).fill(Infinity), cuts: number[][] = [];
  const at = new Float64Array((MOST + 1) * (N + 1)), came = new Uint8Array((MOST + 1) * (N + 1));
  for (let start = 0; start < N; start++) {
    at.fill(Infinity); at[0] = 0;
    for (let k = 1; k <= MOST; k++) for (let e = 2 * k; e <= N; e++) for (let b = 2 * (k - 1); b <= e - 2; b++) {
      const v = at[(k - 1) * (N + 1) + b] + cost[(start + b) % N * (N + 1) + e - b];
      if (v < at[k * (N + 1) + e]) { at[k * (N + 1) + e] = v; came[k * (N + 1) + e] = b; }
    }
    for (let k = 3; k <= MOST; k++) if (at[k * (N + 1) + N] < best[k]) {
      best[k] = at[k * (N + 1) + N];
      const list: number[] = [];
      for (let e = N, j = k; j > 0; j--) { e = came[j * (N + 1) + e]; list.unshift(start + e); }
      cuts[k] = list;
    }
  }
  for (let k = 3; k <= MOST; k++) {
    const list = cuts[k];
    if (!list) break;
    // The ends of a side are rounded by the hand, so its direction comes from the part between them.
    const sides = list.map((from, i) => { const to = i + 1 < k ? list[i + 1] : list[0] + N, trim = to - from > 7 ? Math.round((to - from) * 0.14) : 0; return side(from % N + trim, from % N + to - from - trim); });
    const corners = sides.map((s, i) => meet(sides[(i + k - 1) % k], s) ?? p[list[i] % N]), size = Math.sqrt(Math.abs(areaOf(p)));
    if (corners.some((c, i) => dist(c, p[list[i] % N]) > size * 0.45)) continue;
    out.push({ corners, miss: Math.sqrt(best[k] / N) });
  }
  return out;
}
/** Where two straight lines cross, unless they nearly run the same way. */
function meet(a: { x: number; y: number; turn: number }, b: { x: number; y: number; turn: number }): Point | null {
  const s = Math.sin(b.turn - a.turn);
  if (Math.abs(s) < 0.12) return null;
  const t = ((b.x - a.x) * Math.sin(b.turn) - (b.y - a.y) * Math.cos(b.turn)) / s;
  return { x: a.x + t * Math.cos(a.turn), y: a.y + t * Math.sin(a.turn) };
}

/* ---------- making it neat ---------- */
/** An angle brought to the nearest quarter turn when it is close to one. */
const settle = (turn: number, by: number) => { const quarter = Math.round(turn / (Math.PI / 2)) * (Math.PI / 2); return Math.abs(turn - quarter) < by * Math.PI / 180 ? quarter : turn; };

function neatOval({ c, a, b, turn }: Oval): Point[] {
  if (b > a * 0.84) return boxAround(c, Math.sqrt(a * b), Math.sqrt(a * b), 0);
  return upright(boxAround(c, a, b, settle(turn, b > a * 0.7 ? 18 : 10)));
}
/** The box around an oval or rectangle that isn't tilted, always from its top left corner, so that it is the same however it was drawn. */
function upright(box: Point[]): Point[] {
  if (Math.abs(box[0].x - box[1].x) > 0.01 && Math.abs(box[0].y - box[1].y) > 0.01) return box;
  const xs = box.map(p => p.x), ys = box.map(p => p.y), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  return [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
}

function neatSides(p: Point[]): Point[] {
  if (p.length === 4) {
    const box = diamond(p) ?? rectangle(p);
    if (box) return box;
  }
  const out = p.map(q => ({ ...q })), k = p.length, tilt = tan(7);
  // Sides that are nearly level or upright become so. Corners joined by such sides share their height, or their place across.
  for (const [along, across] of [['x', 'y'], ['y', 'x']] as const) {
    const flat = p.map((q, i) => { const b = p[(i + 1) % k]; return Math.abs(b[across] - q[across]) < Math.abs(b[along] - q[along]) * tilt; });
    const from = flat.indexOf(false);
    if (from < 0) continue;
    for (let i = 1; i <= k; i++) {
      const group = [(from + i) % k];
      while (flat[group[group.length - 1]] && group.length < k) { group.push((group[group.length - 1] + 1) % k); i++; }
      const v = group.reduce((s, g) => s + p[g][across], 0) / group.length;
      if (group.length > 1) for (const g of group) out[g][across] = v;
    }
  }
  // The top of a triangle that is nearly over the middle of its level side goes there.
  if (k === 3) for (const [along, across] of [['x', 'y'], ['y', 'x']] as const) for (let i = 0; i < 3; i++) {
    const a = out[i], b = out[(i + 1) % 3], top = out[(i + 2) % 3], middle = (a[along] + b[along]) / 2;
    if (a[across] === b[across] && Math.abs(top[along] - middle) < Math.abs(a[along] - b[along]) * 0.09) top[along] = middle;
  }
  return out;
}
function rectangle(p: Point[]): Point[] | null {
  let s = 0, c = 0;
  for (let i = 0; i < 4; i++) {
    const a = p[(i + 3) % 4], q = p[i], b = p[(i + 1) % 4], corner = Math.atan2(cross(a, q, b), (q.x - a.x) * (b.x - q.x) + (q.y - a.y) * (b.y - q.y));
    if (Math.abs(Math.abs(corner) - Math.PI / 2) > 0.27) return null;
    const turn = Math.atan2(b.y - q.y, b.x - q.x) * 4, len = dist(q, b);
    s += Math.sin(turn) * len; c += Math.cos(turn) * len;
  }
  const turn = settle(Math.atan2(s, c) / 4, 9), cos = Math.cos(turn), sin = Math.sin(turn), middle = mid(mid(p[0], p[2]), mid(p[1], p[3]));
  const u = p.map(q => Math.abs((q.x - middle.x) * cos + (q.y - middle.y) * sin)), v = p.map(q => Math.abs((q.y - middle.y) * cos - (q.x - middle.x) * sin)), mean = (l: number[]) => (l[0] + l[1] + l[2] + l[3]) / 4;
  let a = mean(u), b = mean(v);
  if (Math.min(a, b) > Math.max(a, b) * 0.88) a = b = (a + b) / 2;
  return upright(boxAround(middle, a, b, turn));
}
/** Four equal sides standing on a point, as in a flow chart. */
function diamond(p: Point[]): Point[] | null {
  const [flat, tall] = Math.abs(p[0].x - p[2].x) > Math.abs(p[1].x - p[3].x) ? [[p[0], p[2]], [p[1], p[3]]] : [[p[1], p[3]], [p[0], p[2]]];
  let w = Math.abs(flat[0].x - flat[1].x), h = Math.abs(tall[0].y - tall[1].y);
  if (Math.abs(flat[0].y - flat[1].y) > w * tan(10) || Math.abs(tall[0].x - tall[1].x) > h * tan(10)) return null;
  const a = mid(flat[0], flat[1]), b = mid(tall[0], tall[1]);
  if (dist(a, b) > Math.min(w, h) * 0.13) return null;
  const c = mid(a, b);
  if (Math.min(w, h) > Math.max(w, h) * 0.88) w = h = (w + h) / 2;
  return [{ x: c.x, y: c.y - h / 2 }, { x: c.x + w / 2, y: c.y }, { x: c.x, y: c.y + h / 2 }, { x: c.x - w / 2, y: c.y }];
}

/* ---------- neat shapes as lines ---------- */
/** An oval, from the four corners of the box around it, as a line that ends where it began. */
function dense(p: Point[]): Point[] {
  const c = mid(p[0], p[2]), ax = (p[1].x - p[0].x) / 2, ay = (p[1].y - p[0].y) / 2, bx = (p[3].x - p[0].x) / 2, by = (p[3].y - p[0].y) / 2;
  const n = 4 * Math.max(6, Math.min(30, Math.round(Math.hypot(ax, ay, bx, by) / 9))), out: Point[] = [];
  for (let i = 0; i <= n; i++) { const t = i / n * Math.PI * 2, s = Math.sin(t), k = Math.cos(t); out.push({ x: c.x + ax * k + bx * s, y: c.y + ay * k + by * s }); }
  return out;
}
const corners = ({ pts }: Pick<StrokeRec, 'pts'>): LinePoint[] => { const out: LinePoint[] = []; for (let i = 0; i + 2 < pts.length; i += 3) out.push({ x: pts[i], y: pts[i + 1], w: pts[i + 2] }); return out; };
const enough = { line: 2, arrow: 2, ellipse: 4, polygon: 3 };
/** Whether a stroke is a shape that this version can draw. Any other is drawn as plain ink. */
export const isShape = (r: Pick<StrokeRec, 'shape' | 'pts'>) => !!r.shape && r.pts.length >= (enough[r.shape] ?? Infinity) * 3;
export const isClosed = (r: Pick<StrokeRec, 'shape' | 'pts' | 'src'>) => !r.src && isShape(r) && (r.shape === 'ellipse' || r.shape === 'polygon');

/** The edge of a closed shape, for filling it and for what is inside. */
export const edgeOf = (r: Pick<StrokeRec, 'shape' | 'pts'>): Point[] => r.shape === 'ellipse' ? dense(corners(r)) : corners(r);

/** The corners of a closed shape, moved inwards by this much. None are left when it is too small for that. */
export function inset(r: Pick<StrokeRec, 'shape' | 'pts'>, by: number): Float32Array {
  const p = corners(r), n = p.length, area = (q: Point[]) => q.reduce((s, a, i) => { const b = q[(i + 1) % n]; return s + a.x * b.y - b.x * a.y; }, 0), side = Math.sign(area(p)) || 1;
  const out = p.map((b, i) => {
    const a = p[(i + n - 1) % n], c = p[(i + 1) % n], l = dist(a, b) || 1, m = dist(b, c) || 1;
    const u = { x: (b.x - a.x) / l, y: (b.y - a.y) / l }, v = { x: (c.x - b.x) / m, y: (c.y - b.y) / m }, turn = 1 + u.x * v.x + u.y * v.y;
    return turn < 0.05 ? b : { x: b.x - side * (u.y + v.y) * by / turn, y: b.y + side * (u.x + v.x) * by / turn };
  });
  // A side that points the other way now has nothing left inside it
  const gone = out.some((a, i) => { const b = out[(i + 1) % n], c = p[i], d = p[(i + 1) % n]; return (b.x - a.x) * (d.x - c.x) + (b.y - a.y) * (d.y - c.y) <= 0; });
  return Float32Array.from(gone ? p.flatMap(() => [p[0].x, p[0].y, 0]) : out.flatMap(q => [q.x, q.y, 0]));
}

/** The lines a shape is drawn with. Every one is either straight, with two points, or a smooth curve. */
export function strands(r: Pick<StrokeRec, 'shape' | 'pts'>): LinePoint[][] {
  const p = corners(r), { w } = p[0];
  if (r.shape === 'ellipse') return [dense(p).map(q => ({ ...q, w }))];
  if (r.shape === 'polygon') return p.map((q, i) => [q, p[(i + 1) % p.length]]);
  const [a, b] = p;
  if (r.shape === 'line') return [[a, b]];
  const len = dist(a, b) || 1, head = Math.min(len * 0.45, 9 + w * 3), ux = (b.x - a.x) / len * head, uy = (b.y - a.y) / len * head, wing = (s: number): LinePoint => ({ x: b.x - ux * 0.87 - uy * s, y: b.y - uy * 0.87 + ux * s, w });
  return [[a, b], [wing(0.5), b], [wing(-0.5), b]];
}

/** A shape after one of its corners was dragged somewhere else. A rectangle stays one, and so does the box around an oval. */
export function reshape(r: Pick<StrokeRec, 'shape' | 'pts'>, corner: number, to: Point): Float32Array {
  const p = corners(r), pts = Float32Array.from(r.pts), put = (i: number, q: Point) => { pts[i * 3] = q.x; pts[i * 3 + 1] = q.y; };
  if (r.shape === 'line' || r.shape === 'arrow') { put(corner, levelled(p[1 - corner], to)); return pts; }
  if (!isBox(r)) { put(corner, to); return pts; }
  const a = (corner + 1) % 4, o = (corner + 2) % 4, b = (corner + 3) % 4, O = p[o];
  const along = (q: Point) => { const l = dist(q, O) || 1, x = (q.x - O.x) / l, y = (q.y - O.y) / l; return { x, y, l: Math.max(8, (to.x - O.x) * x + (to.y - O.y) * y) }; };
  const u = along(p[a]), v = along(p[b]);
  if (Math.abs(u.l - v.l) < Math.max(u.l, v.l) * 0.035) u.l = v.l = (u.l + v.l) / 2;   // nearly square: exactly square
  put(a, { x: O.x + u.x * u.l, y: O.y + u.y * u.l }); put(b, { x: O.x + v.x * v.l, y: O.y + v.y * v.l });
  put(corner, { x: O.x + u.x * u.l + v.x * v.l, y: O.y + u.y * u.l + v.y * v.l });
  return pts;
}
/** A rectangle, or the box around an oval. */
export function isBox(r: Pick<StrokeRec, 'shape' | 'pts'>) {
  if (r.shape === 'ellipse') return true;
  const p = corners(r);
  return r.shape === 'polygon' && p.length === 4 && p.every((q, i) => { const a = p[(i + 3) % 4], b = p[(i + 1) % 4]; return Math.abs((a.x - q.x) * (b.x - q.x) + (a.y - q.y) * (b.y - q.y)) < 0.02 * dist(a, q) * dist(b, q); });
}
/** How far a shape is tilted: the direction of its first side. */
export const tiltOf = (r: Pick<StrokeRec, 'pts'>) => Math.atan2(r.pts[4] - r.pts[1], r.pts[3] - r.pts[0]);

/* ---------- a scribble ---------- */
/** Whether a stroke goes back and forth over the same place, at least five times, in lines close together. */
export function isScribble(raw: Point[]) {
  const whole = lengthOf(raw);
  if (whole < 150) return false;
  const p = spread(raw, Math.min(400, Math.ceil(whole / 3)));
  let s = 0, c = 0;
  for (let i = 1; i < p.length; i++) { const t = Math.atan2(p[i].y - p[i - 1].y, p[i].x - p[i - 1].x) * 2; s += Math.sin(t); c += Math.cos(t); }
  if (Math.hypot(s, c) < p.length * 0.55) return false;   // it goes in all directions
  const turn = Math.atan2(s, c) / 2, cos = Math.cos(turn), sin = Math.sin(turn), u = p.map(q => q.x * cos + q.y * sin), v = p.map(q => q.y * cos - q.x * sin);
  const wide = Math.max(...u) - Math.min(...u), runs: number[] = [];
  if (wide < 22) return false;
  let from = u[0], last = u[0], way = 0;
  for (const q of u) {
    if (!way) { if (Math.abs(q - from) > wide * 0.2) { way = Math.sign(q - from); last = q; } continue; }
    if ((q - last) * way > 0) last = q;
    else if ((last - q) * way > wide * 0.25) { runs.push(Math.abs(last - from)); from = last; last = q; way = -way; }
  }
  runs.push(Math.abs(last - from));
  const mean = runs.reduce((a, b) => a + b, 0) / runs.length, tall = Math.max(...v) - Math.min(...v);
  return runs.length >= 6 && mean > wide * 0.5 && tall / runs.length < mean * 0.17;
}
/** Tells which places a scribble covers. */
export function coverOf(raw: Point[]): (q: Point) => boolean {
  const p = spread(raw, Math.min(260, Math.ceil(lengthOf(raw) / 5)));
  const sorted = [...p].sort((a, b) => a.x - b.x || a.y - b.y), half = (list: Point[]) => { const h: Point[] = []; for (const q of list) { while (h.length > 1 && cross(h[h.length - 2], h[h.length - 1], q) <= 0) h.pop(); h.push(q); } h.pop(); return h; };
  const hull = [...half(sorted), ...half(sorted.reverse())], area = Math.abs(areaOf(hull)), near = Math.max(9, Math.min(22, area / Math.max(1, lengthOf(p)) * 1.6));
  return q => hull.every((a, i) => { const b = hull[(i + 1) % hull.length]; return cross(a, b, q) / (dist(a, b) || 1) > -4; }) && p.some(a => Math.abs(a.x - q.x) < near && Math.abs(a.y - q.y) < near);
}
