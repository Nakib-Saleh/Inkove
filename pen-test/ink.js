// Turns raw pen samples into one smooth, filled shape per stroke.
//
// Browsers can report pen positions rounded to whole pixels, which turns a slanted line into
// stair-steps. A rounded sample still tells us the true position to within half a pixel, so we
// look for the smoothest curve that stays inside that margin. Straight lines come out straight,
// and small letters keep their shape because no point can move further than the margin.

const SPACING = 0.9;      // average samples together until the pen has moved this far (px)
// How much of the line to look at around each point (px), widest first. The widest one that still
// explains every sample wins: long for straight lines, short for small curves and corners.
const WINDOWS = [36, 26, 18, 12, 8, 5];
const MIN_NEIGHBOURS = 3; // fast strokes have few samples, so always look at this many each side
const SETTLE = 44;        // points this far behind the pen no longer change

export const newBox = () => ({ x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity });
export function grow(b, x, y, pad) {
  if (x - pad < b.x0) b.x0 = x - pad;
  if (y - pad < b.y0) b.y0 = y - pad;
  if (x + pad > b.x1) b.x1 = x + pad;
  if (y + pad > b.y1) b.y1 = y + pad;
}

// How far a reported position can be from the real one, judged from the numbers themselves.
export function marginOf(samples) {
  const on = step => samples.every(p => Number.isInteger(p.x / step) && Number.isInteger(p.y / step));
  return on(1) ? 0.55 : on(0.5) ? 0.3 : 0.2;
}

// Weighted quadratic fit of x(s) and y(s) around point i, evaluated at that point.
// Unlike a plain average, this does not shrink curves. Also reports how badly it misses the samples.
function fitAt(p, i, lo, hi, reach) {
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

const clamp = (v, lo, hi) => v < lo ? lo : v > hi ? hi : v;

export class Stroke {
  constructor(size) {
    this.size = size;
    this.raw = [];       // every sample as reported: { x, y, t, p }  (p is null without pressure)
    this.nodes = [];     // samples averaged to even spacing: { x, y, t, p, s, n }
    this.line = [];      // smoothed centre line: { x, y, w }
    this.box = newBox();
    this.margin = 0.55;
  }

  // Returns false for a sample that was skipped. Safari sometimes sends samples it already sent,
  // which would drag the line backwards and draw over itself.
  add(x, y, t, p = null) {
    const last = this.raw[this.raw.length - 1];
    if (last && (t < last.t || (t === last.t && x === last.x && y === last.y))) return false;
    this.raw.push({ x, y, t, p });
    if (this.raw.length <= 40) this.margin = marginOf(this.raw);
    this.#place(this.nodes, { x, y, t, p });
    return true;
  }

  #place(nodes, r) {
    const n = nodes[nodes.length - 1];
    if (n) {
      const d = Math.hypot(r.x - n.x, r.y - n.y);
      if (d < SPACING && nodes.length > 1) {   // same spot: average it in
        const k = 1 / (n.n + 1), prev = nodes[nodes.length - 2];
        const x = n.x + (r.x - n.x) * k, y = n.y + (r.y - n.y) * k;
        nodes[nodes.length - 1] = { x, y, t: r.t, p: r.p, n: n.n + 1, s: prev.s + Math.hypot(x - prev.x, y - prev.y) };
        return;
      }
      if (d < SPACING) return;
      nodes.push({ ...r, n: 1, s: n.s + d });
    } else nodes.push({ ...r, n: 1, s: 0 });
  }

  // Smooths the end of the stroke, and all of it when asked. `ahead` holds predicted samples.
  #smooth(ahead, from) {
    const nodes = ahead.length ? this.nodes.slice() : this.nodes;
    for (const a of ahead) this.#place(nodes, { ...a, p: nodes[nodes.length - 1].p });
    const n = nodes.length, m = this.margin, start = Math.max(0, from - SETTLE), wide = [];
    for (let i = start; i < n; i++) {
      let f = nodes[i];
      for (const size of WINDOWS) {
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
      wide.push({ x: clamp(f.x, nodes[i].x - m, nodes[i].x + m), y: clamp(f.y, nodes[i].y - m, nodes[i].y + m), s: nodes[i].s });
    }
    const line = [];
    for (let i = from; i < n; i++) {
      const k = i - start, a = wide[k - 1], b = wide[k], c = wide[k + 1];
      const a2 = wide[k - 2], c2 = wide[k + 2];
      // Light finishing pass; symmetric, so it never makes the line trail behind the pen.
      const q = !a || !c ? b : !a2 || !c2
        ? { x: (a.x + 2 * b.x + c.x) / 4, y: (a.y + 2 * b.y + c.y) / 4 }
        : { x: (a2.x + 4 * a.x + 6 * b.x + 4 * c.x + c2.x) / 16, y: (a2.y + 4 * a.y + 6 * b.y + 4 * c.y + c2.y) / 16 };
      line.push({ x: q.x, y: q.y, w: this.#width(nodes, i) });
    }
    return line;
  }

  #width(nodes, i) {
    const a = nodes[Math.max(0, i - 5)], b = nodes[Math.min(nodes.length - 1, i + 5)];
    if (nodes[i].p !== null) {
      let sum = 0, count = 0;
      for (let j = Math.max(0, i - 3); j <= Math.min(nodes.length - 1, i + 3); j++) { sum += nodes[j].p; count++; }
      return this.size * (0.35 + 1.1 * Math.pow(sum / count, 0.6));
    }
    const speed = b.t > a.t ? (b.s - a.s) / (b.t - a.t) : 0;   // px per ms
    return this.size * (1.08 - 0.3 * Math.min(1, speed / 1.5));
  }

  // The stroke as it looks right now, including where the pen is about to be.
  livePath(ahead = []) {
    const from = Math.max(0, this.nodes.length - SETTLE);
    this.line.length = Math.min(this.line.length, from);
    const missing = this.line.length;
    const end = this.#smooth(ahead, missing);
    const settled = Math.max(0, from - missing);
    this.line.push(...end.slice(0, settled));
    return outline(this.line.concat(end.slice(settled)));
  }

  finish() {
    this.line = this.#smooth([], 0);
    if (this.line.length < 3) for (const p of this.line) p.w = Math.max(p.w, this.size * 1.15);
    this.box = newBox();
    for (const p of this.line) grow(this.box, p.x, p.y, p.w);
    this.path = outline(this.line);
    return this.path;
  }
}

// One closed shape around the line. Filling it once gives clean, soft edges.
export function outline(line) {
  const path = new Path2D(), n = line.length;
  if (!n) return path;
  const circle = p => { path.moveTo(p.x + p.w / 2, p.y); path.arc(p.x, p.y, p.w / 2, 0, Math.PI * 2); };
  const pts = refine(line);
  if (pts.length < 2) { circle(line[0]); return path; }
  const left = [], right = [], last = pts.length - 1;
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
  return path;
}

// Adds points along a Catmull-Rom curve where the line's points are far apart.
function refine(line) {
  const out = [];
  for (let i = 0; i < line.length - 1; i++) {
    const p0 = line[Math.max(0, i - 1)], p1 = line[i], p2 = line[i + 1], p3 = line[Math.min(line.length - 1, i + 2)];
    const n = Math.min(24, Math.max(1, Math.ceil(Math.hypot(p2.x - p1.x, p2.y - p1.y) / 1.2)));
    for (let k = 0; k < n; k++) {
      const t = k / n, t2 = t * t, t3 = t2 * t;
      const h = (a, b, c, d) => 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (3 * b - a - 3 * c + d) * t3);
      out.push({ x: h(p0.x, p1.x, p2.x, p3.x), y: h(p0.y, p1.y, p2.y, p3.y), w: p1.w + (p2.w - p1.w) * t });
    }
  }
  if (line.length) out.push(line[line.length - 1]);
  return out;
}
