// Draw and hold: rough strokes that must become shapes, and writing that must stay as it is.
import { describe, expect, it } from 'vitest';
import { coverOf, edgeOf, inset, isBox, isScribble, recognise, reshape, strands, type Found, type Point } from '../src/ink/shapes';
import { pack } from '../src/ink/ink';

/** The same numbers every time. */
function dice(seed: number) { let s = seed * 7919 + 13; return () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; }; }
const lerp = (a: Point, b: Point, t: number) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
const path = (list: [number, number][]) => list.map(([x, y]) => ({ x, y }));
const turned = (p: Point[], degrees: number, c: Point = { x: 0, y: 0 }) => { const a = degrees * Math.PI / 180, k = Math.cos(a), s = Math.sin(a); return p.map(q => ({ x: c.x + (q.x - c.x) * k - (q.y - c.y) * s, y: c.y + (q.x - c.x) * s + (q.y - c.y) * k })); };
const regular = (n: number, r: number, from = -90) => Array.from({ length: n }, (_, i) => { const a = (from + i * 360 / n) * Math.PI / 180; return { x: r * Math.cos(a), y: r * Math.sin(a) }; });

/**
 * A line as a hand draws it: it sways slowly, cuts its corners a little, and the pen reports whole pixels.
 * `sway` is a part of `size`.
 */
function byHand(p: Point[], size: number, seed: number, sway = 0.018, round = 0.03) {
  const rnd = dice(seed), out: Point[] = [], waves = Array.from({ length: 4 }, (_, i) => ({ f: (0.7 + rnd()) * (i + 1), x: rnd() * 6.3, y: rnd() * 6.3, a: sway * size / (i + 1) }));
  let total = 0;
  for (let i = 1; i < p.length; i++) total += Math.hypot(p[i].x - p[i - 1].x, p[i].y - p[i - 1].y);
  const step = 2.2, dense: Point[] = [];
  for (let i = 1; i < p.length; i++) { const d = Math.hypot(p[i].x - p[i - 1].x, p[i].y - p[i - 1].y), n = Math.max(1, Math.round(d / step)); for (let k = 0; k < n; k++) dense.push(lerp(p[i - 1], p[i], k / n)); }
  dense.push(p[p.length - 1]);
  const reach = Math.round(size * round / step);
  dense.forEach((_, i) => {
    let x = 0, y = 0, n = 0;
    for (let k = Math.max(0, i - reach); k <= Math.min(dense.length - 1, i + reach); k++) { x += dense[k].x; y += dense[k].y; n++; }
    const t = i * step / total * 6.3;
    for (const w of waves) { x += n * w.a * Math.sin(t * w.f + w.x); y += n * w.a * Math.sin(t * w.f + w.y); }
    out.push({ x: Math.round(500 + x / n), y: Math.round(500 + y / n) });
  });
  const end = out[out.length - 1];
  for (let i = 0; i < 20; i++) out.push({ x: end.x + (i % 2), y: end.y });   // holding still, with a small shake
  return out;
}
/** Around a closed shape, starting somewhere, and stopping short of the start or going past it. */
function lap(corners: Point[], start: number, more: number, back = false) {
  const p = back ? [...corners].reverse() : corners, n = p.length, at = (t: number) => { const i = Math.floor(t); return lerp(p[((i % n) + n) % n], p[(((i + 1) % n) + n) % n], t - i); };
  const out = [at(start)], end = start + n + more;
  for (let i = Math.floor(start) + 1; i < end; i++) out.push(at(i));
  out.push(at(end));
  return out;
}
const oval = (a: number, b: number, from: number, sweep: number) => Array.from({ length: 121 }, (_, i) => { const t = (from + sweep * i / 120) * Math.PI / 180; return { x: a * Math.cos(t), y: b * Math.sin(t) }; });

/** How often a kind of drawing comes out right, over many tries at several sizes. */
function rate(make: (seed: number, size: number) => Point[], right: (f: Found | null, size: number) => boolean, sizes = [60, 100, 180, 340], tries = 40) {
  let good = 0; const wrong: string[] = [];
  for (const size of sizes) for (let i = 0; i < tries; i++) { const f = recognise(make(i + size, size)); if (right(f, size)) good++; else wrong.push(`${size}/${i}: ${f ? `${f.shape} ${f.pts.map(q => `${q.x.toFixed(0)},${q.y.toFixed(0)}`).join(' ')}` : 'nothing'}`); }
  return { part: good / (sizes.length * tries), wrong: wrong.slice(0, 6).join('\n') };
}
const expectRate = (r: { part: number; wrong: string }, least: number) => expect(r.part, r.wrong).toBeGreaterThanOrEqual(least);
const more = (seed: number) => dice(seed + 5)() * 0.45 - 0.2;   // from a gap to going too far, as a part of one side
const sides = (f: Found | null) => f?.shape === 'polygon' ? f.pts.length : 0;
const level = (f: Found) => f.pts.every((q, i) => { const b = f.pts[(i + 1) % f.pts.length]; return Math.abs(q.x - b.x) < 0.01 || Math.abs(q.y - b.y) < 0.01; });
const box = (f: Found) => { const xs = f.pts.map(q => q.x), ys = f.pts.map(q => q.y); return { w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) }; };

describe('draw and hold', () => {
  it('rectangles, started anywhere, in both directions, with a gap or going too far', () => {
    const r = (seed: number, s: number) => { const rnd = dice(seed), h = s * (0.35 + rnd() * 0.4); return byHand(turned(lap(path([[0, 0], [s, 0], [s, h], [0, h]]), Math.floor(rnd() * 4) + (rnd() < 0.3 ? rnd() * 0.8 : 0), more(seed), rnd() < 0.5), rnd() * 8 - 4), s, seed); };
    expectRate(rate(r, f => sides(f) === 4 && level(f!) && isBox({ shape: 'polygon', pts: pack(f!.pts.map(q => ({ ...q, w: 2 }))) })), 0.95);
  });
  it('squares become exactly square', () => {
    const r = (seed: number, s: number) => { const rnd = dice(seed), h = s * (0.95 + rnd() * 0.1); return byHand(lap(path([[0, 0], [s, 0], [s, h], [0, h]]), Math.floor(rnd() * 4), more(seed), rnd() < 0.5), s, seed); };
    expectRate(rate(r, f => sides(f) === 4 && level(f!) && Math.abs(box(f!).w - box(f!).h) < 0.01), 0.95);
  });
  it('a tilted rectangle stays tilted', () => {
    const r = (seed: number, s: number) => { const rnd = dice(seed); return byHand(turned(lap(path([[0, 0], [s, 0], [s, s * 0.5], [0, s * 0.5]]), Math.floor(rnd() * 4), more(seed)), 25), s, seed); };
    expectRate(rate(r, f => { if (sides(f) !== 4 || level(f!)) return false; const [a, b] = f!.pts, t = Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI; return Math.abs(((t % 90) + 90) % 90 - 25) < 6; }), 0.94);
  });
  it('triangles', () => {
    const r = (seed: number, s: number) => { const rnd = dice(seed); return byHand(lap(path([[0, s * 0.85], [s, s * (0.83 + rnd() * 0.04)], [s * (0.1 + rnd() * 0.8), 0]]), Math.floor(rnd() * 3), more(seed), rnd() < 0.5), s, seed); };
    expectRate(rate(r, f => sides(f) === 3 && f!.pts.some((q, i) => q.y === f!.pts[(i + 1) % 3].y)), 0.95);
  });
  it('circles become exactly round', () => {
    const r = (seed: number, s: number) => { const rnd = dice(seed); return byHand(oval(s / 2, s / 2 * (0.93 + rnd() * 0.14), rnd() * 360, (rnd() < 0.5 ? -1 : 1) * (325 + rnd() * 65)), s, seed); };
    expectRate(rate(r, f => f?.shape === 'ellipse' && Math.abs(box(f).w - box(f).h) < 0.01), 0.96);
  });
  it('ovals, level and tilted', () => {
    const r = (tilt: number) => (seed: number, s: number) => { const rnd = dice(seed); return byHand(turned(oval(s / 2, s / 2 * (0.45 + rnd() * 0.2), rnd() * 360, (rnd() < 0.5 ? -1 : 1) * (335 + rnd() * 50)), tilt), s, seed); };
    expectRate(rate(r(3), f => f?.shape === 'ellipse' && level(f)), 0.94);
    expectRate(rate(r(35), f => f?.shape === 'ellipse' && !level(f)), 0.94);
  });
  it('shapes with five and six sides, and a diamond', () => {
    const r = (n: number, from: number) => (seed: number, s: number) => { const rnd = dice(seed); return byHand(lap(regular(n, s / 2, from), Math.floor(rnd() * n), more(seed), rnd() < 0.5), s, seed, 0.012, 0.02); };
    expectRate(rate(r(5, -90), f => sides(f) === 5, [120, 200, 340]), 0.9);
    expectRate(rate(r(6, 0), f => sides(f) === 6, [140, 200, 340]), 0.85);
    expectRate(rate(r(4, -90), f => sides(f) === 4 && f!.pts[1].y === f!.pts[3].y, [80, 180, 340]), 0.95);
  });
  it('a star and a block arrow', () => {
    const star = Array.from({ length: 10 }, (_, i) => { const a = (-90 + i * 36) * Math.PI / 180, q = i % 2 ? 0.42 : 1; return { x: q * Math.cos(a), y: q * Math.sin(a) }; }), block = path([[0, 0.3], [0.6, 0.3], [0.6, 0], [1, 0.5], [0.6, 1], [0.6, 0.7], [0, 0.7]]);
    const r = (p: Point[], k: number) => (seed: number, s: number) => byHand(lap(p.map(q => ({ x: q.x * s * k, y: q.y * s * k })), 0, 0.05), s, seed, 0.007, 0.012);
    expectRate(rate(r(star, 0.5), f => sides(f) === 10, [200, 340]), 0.75);
    expectRate(rate(r(block, 1), f => sides(f) === 7, [200, 340]), 0.75);
  });
  it('lines, exactly level or upright when they nearly are', () => {
    const r = (tilt: number) => (seed: number, s: number) => byHand(turned(path([[0, 0], [s, 0]]), tilt), s, seed, 0.008);
    expectRate(rate(r(0.5), f => f?.shape === 'line' && f.pts[0].y === f.pts[1].y), 0.95);
    expectRate(rate(r(90.5), f => f?.shape === 'line' && f.pts[0].x === f.pts[1].x), 0.95);
    expectRate(rate(r(30), f => f?.shape === 'line' && Math.abs(Math.atan2(f.pts[1].y - f.pts[0].y, f.pts[1].x - f.pts[0].x) * 180 / Math.PI - 30) < 4), 0.98);
  });
  it('arrows in every direction, with both ways of drawing the head', () => {
    const r = (seed: number, s: number) => {
      const rnd = dice(seed), h = Math.max(14, s * (0.16 + rnd() * 0.12)), a = (25 + rnd() * 22) * Math.PI / 180, k = 0.8 + rnd() * 0.4, up = { x: s - h * Math.cos(a), y: -h * Math.sin(a) }, down = { x: s - h * k * Math.cos(a), y: h * k * Math.sin(a) }, tip = { x: s, y: 0 }, tail = { x: 0, y: 0 };
      return byHand(turned(rnd() < 0.6 ? [tail, tip, up, tip, down] : [tail, tip, up, down, ...(rnd() < 0.5 ? [tip] : [])], rnd() * 360), s, seed, 0.007, 0.01);
    };
    expectRate(rate(r, (f, s) => f?.shape === 'arrow' && Math.abs(Math.hypot(f.pts[1].x - f.pts[0].x, f.pts[1].y - f.pts[0].y) - s) < s * 0.12 + 4, [70, 120, 200, 340]), 0.93);
  });
});

/* ---------- writing ---------- */
const curve = (p: Point[]) => { const out: Point[] = []; for (let i = 0; i < p.length - 1; i++) { const a = p[Math.max(0, i - 1)], b = p[i], c = p[i + 1], d = p[Math.min(p.length - 1, i + 2)]; for (let k = 0; k < 8; k++) { const t = k / 8, h = (w: number, x: number, y: number, z: number) => 0.5 * (2 * x + (y - w) * t + (2 * w - 5 * x + 4 * y - z) * t * t + (3 * x - w - 3 * y + z) * t ** 3); out.push({ x: h(a.x, b.x, c.x, d.x), y: h(a.y, b.y, c.y, d.y) }); } } out.push(p[p.length - 1]); return out; };
const LETTERS: Record<string, Point[]> = {
  a: curve(path([[.75, .2], [.4, .1], [.1, .4], [.15, .8], [.5, .9], [.75, .5], [.78, .15], [.76, .7], [.95, .95]])),
  b: curve(path([[.1, 0], [.1, .5], [.1, 1], [.15, .65], [.5, .5], [.75, .75], [.45, 1], [.12, .95]])),
  c: curve(path([[.85, .2], [.5, 0], [.1, .35], [.15, .8], [.5, 1], [.9, .8]])),
  e: curve(path([[.1, .55], [.6, .5], [.85, .3], [.5, 0], [.1, .4], [.2, .85], [.6, 1], [.95, .8]])),
  g: curve(path([[.8, .15], [.4, 0], [.1, .3], [.4, .6], [.8, .3], [.8, .15], [.8, .9], [.4, 1.2], [.1, 1]])),
  h: curve(path([[.1, 0], [.1, .5], [.1, 1], [.15, .6], [.5, .45], [.7, .65], [.7, 1]])),
  k: path([[.1, 0], [.1, 1], [.1, .6], [.7, .3], [.25, .55], [.75, 1]]),
  m: curve(path([[0, .3], [.05, 1], [.1, .45], [.3, .3], [.4, .5], [.42, 1], [.5, .45], [.7, .3], [.8, .5], [.85, 1]])),
  n: curve(path([[0, .3], [.05, 1], [.1, .45], [.4, .3], [.6, .5], [.62, 1]])),
  r: curve(path([[.1, .3], [.12, 1], [.15, .55], [.4, .32], [.6, .4]])),
  s: curve(path([[.8, .15], [.4, 0], [.15, .25], [.5, .5], [.8, .75], [.5, 1], [.1, .85]])),
  u: curve(path([[.05, .3], [.08, .8], [.35, 1], [.65, .8], [.7, .3], [.7, .8], [.9, 1]])),
  w: path([[0, .2], [.25, 1], [.5, .3], [.75, 1], [1, .2]]),
  y: curve(path([[.05, 0], [.2, .45], [.5, .5], [.75, 0], [.6, .7], [.3, 1.2], [.05, 1.1]])),
  z: path([[0, 0], [.9, 0], [0, 1], [.95, 1]]),
  8: curve(path([[.5, .5], [.1, .25], [.5, 0], [.9, .25], [.5, .5], [.05, .75], [.5, 1], [.95, .75], [.5, .5]])),
  6: curve(path([[.7, 0], [.2, .4], [.1, .8], [.5, 1], [.85, .75], [.5, .55], [.15, .75]])),
  3: curve(path([[.1, .1], [.5, 0], [.8, .25], [.4, .48], [.85, .75], [.5, 1], [.05, .85]])),
  2: curve(path([[.1, .25], [.4, 0], [.8, .25], [.5, .65], [.05, 1], [.3, .95], [.95, 1]])),
  S: curve(path([[.9, .1], [.4, 0], [.1, .25], [.5, .5], [.9, .75], [.5, 1], [.05, .9]])),
  M: path([[0, 1], [.15, 0], [.5, .8], [.85, 0], [1, 1]]),
  N: path([[0, 1], [0, 0], [.8, 1], [.8, 0]]),
  U: curve(path([[0, 0], [.02, .7], [.4, 1], [.78, .7], [.8, 0]])),
  V: path([[0, 0], [.4, 1], [.8, 0]]),
  L: path([[0, 0], [0, 1], [.7, 1]]),
  7: path([[0, 0], [.8, 0], [.3, 1]]),
};
const word = (text: string) => { const out: Point[] = []; [...text].forEach((l, i) => out.push(...(LETTERS[l] ?? LETTERS.c).map(q => ({ x: q.x + i * 1.05, y: q.y })))); return out; };

describe('writing stays as it is', () => {
  const kept = (p: Point[], sizes: number[]) => { const wrong: string[] = []; for (const s of sizes) for (let i = 0; i < 12; i++) { const f = recognise(byHand(p.map(q => ({ x: q.x * s, y: q.y * s })), s, i + s, 0.012, 0.02)); if (f) wrong.push(`${s}: ${f.shape} ${f.pts.length}`); } return wrong; };
  for (const [name, p] of Object.entries(LETTERS)) it(`the letter ${name}`, () => expect(kept(p, [24, 40, 70, 130])).toEqual([]));
  it('words', () => { for (const w of ['hey', 'summer', 'ange', 'worse', 'buzzes', 'been']) expect(kept(word(w), [18, 30, 60]), w).toEqual([]); });
  it('small letters o and d, and dots', () => {
    expect(kept(oval(0.5, 0.5, 200, 380), [14, 22, 30])).toEqual([]);
    expect(kept(path([[0, 0], [0.05, 0.02]]), [20, 60])).toEqual([]);
  });
  it('scribbles, spirals and waves', () => {
    const zig = Array.from({ length: 12 }, (_, i) => ({ x: i % 2 ? 1 : 0, y: i * 0.05 })), spiral = Array.from({ length: 200 }, (_, i) => ({ x: i / 200 * Math.cos(i / 10), y: i / 200 * Math.sin(i / 10) }));
    const wave = Array.from({ length: 100 }, (_, i) => ({ x: i / 25, y: 0.3 * Math.sin(i / 5) })), loops = Array.from({ length: 200 }, (_, i) => ({ x: i / 80 + 0.4 * Math.cos(i / 6), y: 0.4 * Math.sin(i / 6) }));
    for (const p of [zig, spiral, wave, loops]) expect(kept(p, [60, 150])).toEqual([]);
  });
});

describe('neat shapes', () => {
  const rec = (shape: 'line' | 'arrow' | 'ellipse' | 'polygon', p: [number, number][]) => ({ shape, pts: pack(p.map(([x, y]) => ({ x, y, w: 2 }))) });
  const RECT: [number, number][] = [[0, 0], [100, 0], [100, 50], [0, 50]];
  it('a rectangle stays one when a corner is dragged, and the corner across from it stays', () => {
    const r = rec('polygon', RECT);
    expect([...reshape(r, 2, { x: 140, y: 90 })]).toEqual([0, 0, 2, 140, 0, 2, 140, 90, 2, 0, 90, 2]);
    const t = { shape: 'polygon' as const, pts: reshape(rec('polygon', turned(path(RECT), 30).map(q => [q.x, q.y])), 0, { x: -30, y: -20 }) };
    expect(isBox(t)).toBe(true);
  });
  it('a triangle changes only that corner, and a line gets level', () => {
    expect([...reshape(rec('polygon', [[0, 0], [100, 0], [50, 80]]), 2, { x: 10, y: 60 })].slice(0, 9)).toEqual([0, 0, 2, 100, 0, 2, 10, 60, 2]);
    expect([...reshape(rec('line', [[0, 0], [100, 40]]), 1, { x: 120, y: 3 })]).toEqual([0, 0, 2, 120, 0, 2]);
  });
  it('an oval touches the box around it', () => {
    const e = edgeOf(rec('ellipse', RECT)), xs = e.map(q => q.x), ys = e.map(q => q.y);
    expect(Math.min(...xs)).toBeCloseTo(0, 0); expect(Math.max(...xs)).toBeCloseTo(100, 0); expect(Math.min(...ys)).toBeCloseTo(0, 0); expect(Math.max(...ys)).toBeCloseTo(50, 0);
    expect(strands(rec('polygon', RECT))).toHaveLength(4);
  });
});

describe('scribble to erase', () => {
  const zig = (w: number, h: number, runs: number) => Array.from({ length: runs + 1 }, (_, i) => ({ x: i % 2 ? w : 0, y: h * i / runs }));
  it('back and forth over the same place is a scribble, in any direction', () => {
    for (const t of [0, 30, 90, 200]) for (let i = 0; i < 10; i++) expect(isScribble(byHand(turned(zig(120, 40, 8), t), 80, i))).toBe(true);
  });
  it('letters, words, a few lines and an open zigzag are not', () => {
    for (const [name, p] of Object.entries(LETTERS)) for (const s of [30, 80, 160]) expect(isScribble(byHand(p.map(q => ({ x: q.x * s, y: q.y * s })), s, s)), name).toBe(false);
    for (const w of ['summer', 'mmmm', 'wwww', 'nnunu']) for (const s of [20, 40]) expect(isScribble(byHand(word(w).map(q => ({ x: q.x * s, y: q.y * s })), s, s)), w).toBe(false);
    expect(isScribble(byHand(zig(120, 8, 3), 60, 1))).toBe(false);
    expect(isScribble(byHand(turned(zig(40, 300, 9), 90), 60, 1))).toBe(false);
  });
  it('covers what is under it, and not what is next to it', () => {
    const over = coverOf(byHand(zig(120, 40, 10), 80, 3).map(q => ({ x: q.x - 500, y: q.y - 500 })));
    expect(over({ x: 60, y: 20 })).toBe(true); expect(over({ x: 100, y: 30 })).toBe(true);
    expect(over({ x: 60, y: 70 })).toBe(false); expect(over({ x: 150, y: 20 })).toBe(false);
  });
});

describe('the fill of a highlighter shape', () => {
  const flat = (...p: [number, number][]) => Float32Array.from(p.flatMap(([x, y]) => [x, y, 10]));
  const xy = (p: Float32Array) => Array.from(p).filter((_, i) => i % 3 < 2).map(v => Math.round(v * 100) / 100);
  it('stays inside the line, whichever way round it was drawn', () => {
    expect(xy(inset({ shape: 'polygon', pts: flat([0, 0], [100, 0], [100, 60], [0, 60]) }, 5))).toEqual([5, 5, 95, 5, 95, 55, 5, 55]);
    expect(xy(inset({ shape: 'polygon', pts: flat([0, 0], [0, 60], [100, 60], [100, 0]) }, 5))).toEqual([5, 5, 5, 55, 95, 55, 95, 5]);
    expect(xy(inset({ shape: 'ellipse', pts: flat([0, 0], [80, 0], [80, 80], [0, 80]) }, 10))).toEqual([10, 10, 70, 10, 70, 70, 10, 70]);
  });
  it('is gone when the line covers it all', () => {
    expect(new Set(xy(inset({ shape: 'polygon', pts: flat([0, 0], [100, 0], [100, 8], [0, 8]) }, 5)))).toEqual(new Set([0]));
  });
});
