import { describe, expect, it } from 'vitest';
import { cut, Ink, inside, moved, pack, touches } from '../src/ink/ink';
import { Stroke } from '../src/ink/stroke';
import type { StrokeRec } from '../src/data/types';

const line = (x0: number, y0: number, x1: number, y1: number, w = 2, n = 20) =>
  pack(Array.from({ length: n + 1 }, (_, i) => ({ x: x0 + (x1 - x0) * i / n, y: y0 + (y1 - y0) * i / n, w })));
const ink = (pts: Float32Array, more: Partial<StrokeRec> = {}) => new Ink({ id: 'a', page: 'p', order: 5, pen: 'ball', color: '#111111', size: 2, pts, ...more });
const ends = (i: Ink) => [i.rec.pts[0], i.rec.pts[i.rec.pts.length - 3]];

describe('smoothing', () => {
  const write = (f: (t: number) => [number, number], n: number, whole = true) => {
    const s = new Stroke(2);
    for (let i = 0; i <= n; i++) { const [x, y] = f(i / n); s.add(whole ? Math.round(x) : x, whole ? Math.round(y) : y, i * 4.4); }
    return s;
  };
  it('turns a slanted line of whole pixels back into a straight line', () => {
    const s = write(t => [100 + 60 * t, 100 + 23 * t], 90), pts = s.finish();
    const off = pts.slice(4, -4).map(p => Math.abs((p.x - 100) * 23 - (p.y - 100) * 60) / Math.hypot(60, 23));
    expect(Math.max(...off)).toBeLessThan(0.35);
  });
  it('skips samples that Safari sends twice', () => {
    const s = new Stroke(2);
    expect(s.add(10, 10, 100)).toBe(true);
    expect(s.add(14, 10, 104)).toBe(true);
    expect(s.add(10, 10, 100)).toBe(false);
    expect(s.add(14, 10, 104)).toBe(false);
    expect(s.add(18, 10, 108)).toBe(true);
  });
  it('straightens only strokes that are nearly straight', () => {
    expect(write(t => [100 + 200 * t, 100 + 6 * Math.sin(t * 3)], 90).straightish).toBe(true);
    expect(write(t => [100 + 60 * Math.cos(t * 5), 100 + 60 * Math.sin(t * 5)], 90).straightish).toBe(false);
    expect(write(t => [100 + 20 * t, 100], 30).straightish).toBe(false);
  });
});

describe('erasing', () => {
  const swipe = (x: number, y0: number, y1: number, r: number) => ({ ax: x, ay: y0, bx: x, by: y1, r });
  it('splits a line where the eraser crosses it, up to the edge of the eraser', () => {
    const pieces = cut(ink(line(0, 0, 100, 0)), swipe(50, -20, 20, 5))!;
    expect(pieces).toHaveLength(2);
    const [, a] = ends(pieces[0]), [b] = ends(pieces[1]);
    expect(a).toBeGreaterThan(42.5); expect(a).toBeLessThan(44.6);
    expect(b).toBeGreaterThan(55.4); expect(b).toBeLessThan(57.5);
    expect(pieces[0].rec).toMatchObject({ order: 5, color: '#111111', pen: 'ball', page: 'p' });
    expect(new Set(pieces.map(p => p.rec.id)).size).toBe(2);
  });
  it('catches a fast swipe over a thin line, and leaves other strokes alone', () => {
    expect(touches(ink(line(0, 0, 100, 0)), swipe(50, -200, 200, 1))).toBe(true);
    expect(touches(ink(line(0, 0, 100, 0)), swipe(150, -200, 200, 5))).toBe(false);
    expect(cut(ink(line(0, 0, 100, 0)), swipe(50, 20, 40, 5))).toBeNull();
  });
  it('leaves nothing when everything is covered', () => expect(cut(ink(line(48, 0, 52, 0)), swipe(50, -20, 20, 9))).toEqual([]));
  it('finds sparse points: two far apart still make a line between them', () =>
    expect(touches(ink(line(0, 0, 20, 0, 2, 1)), swipe(10, -9, 9, 1))).toBe(true));
});

describe('selecting and moving', () => {
  const loop = [{ x: 0, y: 0 }, { x: 60, y: 0 }, { x: 60, y: 60 }, { x: 0, y: 60 }];
  it('selects strokes that are mostly inside the loop', () => {
    expect(inside(ink(line(10, 10, 50, 50)), loop)).toBe(true);
    expect(inside(ink(line(10, 10, 80, 10)), loop)).toBe(true);
    expect(inside(ink(line(40, 10, 140, 10)), loop)).toBe(false);
  });
  it('moves and scales around a point, including the thickness', () => {
    const p = moved(line(10, 10, 20, 10, 2, 1), 5, 7, 2, 10, 10);
    expect([...p]).toEqual([15, 17, 4, 35, 17, 4]);
  });
});
