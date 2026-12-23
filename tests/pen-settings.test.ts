import { beforeAll, describe, expect, it, vi } from 'vitest';
import { darkness, grain, shades, tone, type Shades } from '../src/ink/pencil';
import { Stroke, type Habits, type LinePoint, type Path } from '../src/ink/stroke';
import type { Pen } from '../src/data/types';

// Settings are read once when the file loads, so the storage has to be there first.
let T: typeof import('../src/ink/tools');
beforeAll(async () => {
  const kept = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, v); } });
  T = await import('../src/ink/tools');
});

/** Keeps the shapes as numbers instead of drawing them. */
class Lines implements Path {
  shapes: number[][] = [];
  moveTo(x: number, y: number) { this.shapes.push([x, y]); }
  lineTo(x: number, y: number) { this.shapes.at(-1)!.push(x, y); }
  arc(x: number, y: number, r: number) { this.shapes.at(-1)!.push(x, y, r); }
  closePath() {}
}
const draw = (pen: Pen, habits: Habits, at: (u: number) => [number, number], { n = 200, size = 5, lean = (_: number): number => 0, gap = 8 } = {}) => {
  const s = new Stroke(size, pen, habits);
  for (let i = 0; i <= n; i++) { const [x, y] = at(i / n); s.add(x, y, i * gap, null, lean(i / n)); }
  return s;
};
const middle = (line: LinePoint[]) => line[line.length >> 1].w;

describe('steadiness', () => {
  const shaky = (u: number): [number, number] => { const a = u * Math.PI * 2, r = 90 + 3 * Math.sin(u * 300); return [200 + r * Math.cos(a), 200 + r * Math.sin(a)]; };
  /** How much the line turns altogether, in circles. */
  const turning = (line: LinePoint[]) => {
    let sum = 0;
    for (let i = 4; i < line.length - 2; i += 2) {
      const a = Math.atan2(line[i - 2].y - line[i - 4].y, line[i - 2].x - line[i - 4].x), b = Math.atan2(line[i].y - line[i - 2].y, line[i].x - line[i - 2].x);
      sum += Math.abs(Math.atan2(Math.sin(b - a), Math.cos(b - a)));
    }
    return sum / Math.PI / 2;
  };
  it('a shaky circle gets rounder with every step', () => {
    const [light, medium, strong] = [1, 2, 3].map(steady => turning(draw('ball', { steady }, shaky, { n: 400, size: 1.3 }).finish()));
    expect(medium).toBeLessThan(light / 2); expect(strong).toBeLessThan(medium); expect(strong).toBeLessThan(1.6);
  });
  it('the line still ends where the pen lifts', () => {
    for (const steady of [0, 1, 2, 3]) {
      const s = draw('ball', { steady }, u => [100 + 200 * u, 100 + 40 * Math.sin(u * 9)]), before = s.live().at(-1)!, end = s.finish().at(-1)!;
      expect(Math.hypot(end.x - 300, end.y - (100 + 40 * Math.sin(9)))).toBeLessThan(1);
      if (steady === 3) expect(Math.hypot(before.x - end.x, before.y - end.y)).toBeGreaterThan(8);   // it was pulled behind
    }
  });
  it('looking at the finished line halfway changes nothing', () => {
    for (const pen of ['ball', 'fountain', 'brush', 'pencil'] as const) for (const steady of [1, 3]) {
      const go = (look: boolean) => { const s = new Stroke(5, pen, { steady, sharp: true }); for (let i = 0; i <= 160; i++) { s.add(100 + 2 * i, 100 + Math.round(30 * Math.sin(i / 9)), i * 6); if (look && i % 40 === 0) s.soFar(); if (i % 5 === 0) s.live(); } return [s.live().slice(), s.finish()]; };
      expect(go(true)).toEqual(go(false));
    }
  });
  it('a dot stays where it was tapped', () => {
    for (const steady of [0, 1, 2, 3]) { const s = new Stroke(1.3, 'ball', { steady }); s.add(50, 60, 0); s.add(50, 61, 8); const l = s.finish(); expect(l.length).toBeGreaterThan(0); expect(Math.hypot(l[0].x - 50, l[0].y - 60)).toBeLessThan(1.1); }
  });
});

describe('the brush pen', () => {
  it('is thick downwards and thin upwards', () => {
    const down = middle(draw('brush', {}, u => [100, 100 + 150 * u]).finish()), up = middle(draw('brush', {}, u => [100, 250 - 150 * u]).finish());
    expect(down).toBeGreaterThan(up * 2);
  });
  it('is thinner when it goes fast, unless that is off', () => {
    const at = (u: number): [number, number] => [100, 100 + 300 * u], w = (speed: boolean, n: number) => middle(draw('brush', { speed }, at, { n }).finish());
    expect(w(true, 20)).toBeLessThan(w(true, 200) * 0.85); expect(w(false, 20)).toBeCloseTo(w(false, 200), 1);
  });
  it('has pointed ends, unless they are round', () => {
    const at = (u: number): [number, number] => [100, 100 + 150 * u], sharp = draw('brush', { sharp: true }, at).finish(), round = draw('brush', { sharp: false }, at).finish();
    expect(sharp.at(-1)!.w).toBeLessThan(middle(sharp) * 0.3); expect(round.at(-1)!.w).toBeGreaterThan(middle(round) * 0.8);
  });
});

describe('the pencil', () => {
  const wave = (u: number): [number, number] => [100 + 300 * u, 200 + 40 * Math.sin(u * 12)], lean = (u: number) => u < 0.5 ? 0 : 1;
  it('gets wide and light when it leans over', () => {
    const line = draw('pencil', { tilt: true }, wave, { size: 1.6, lean }).finish(), levels = (l: LinePoint[]) => shades([l], 1.6, 1.2, () => new Lines()).flatMap((p, i) => p ? [i] : []);
    expect(line[150].w).toBeGreaterThan(line[30].w * 5);
    expect(Math.max(...levels(line.slice(130, 180)))).toBeLessThan(Math.min(...levels(line.slice(10, 70))));
    const never = draw('pencil', { tilt: false }, wave, { size: 1.6, lean }).finish();
    expect(never[150].w).toBeLessThan(never[30].w * 1.5);
  });
  it('is darker at every next level, and covers the same spots', () => {
    for (let l = 1; l < 8; l++) {
      expect(darkness(l)).toBeGreaterThan(darkness(l - 1)); expect(tone(l)).toBeGreaterThan(tone(l - 1));
      const a = grain(l - 1), b = grain(l);
      expect(a.every((v, i) => v <= b[i] + 1e-6)).toBe(true);
    }
  });
  it('is cut in pieces without leaving anything out', () => {
    const line = draw('pencil', { tilt: true }, wave, { size: 1.6, lean, n: 400 }).finish(), all = shades([line], 1.6, 1.2, () => new Lines()) as Shades<Lines>;
    const near = all.flatMap(p => p?.shapes ?? []).flatMap(s => { const out: [number, number][] = []; for (let i = 0; i + 1 < s.length; i += 2) out.push([s[i], s[i + 1]]); return out; });
    for (const p of line) expect(near.some(([x, y]) => Math.hypot(x - p.x, y - p.y) < p.w / 2 + 1.3)).toBe(true);
    expect(all.flatMap(p => p?.shapes ?? []).flat().every(Number.isFinite)).toBe(true);
  });
  it('a dot is a dot', () => {
    const s = new Stroke(1.6, 'pencil'); s.add(10, 10, 0);
    expect(shades([s.finish()], 1.6, 1.2, () => new Lines()).filter(Boolean).length).toBe(1);
  });
});

describe('the highlighter that is always straight', () => {
  it('goes from where it began to the pen, level when it nearly is, and never becomes a shape', async () => {
    const { Shaping } = await import('../src/ink/shaping'), look = { ...T.tools().pens.marker, straight: true, shapes: true }, make = (l: typeof look) => { const s = new Stroke(17, 'marker', l); for (let i = 0; i <= 60; i++) s.add(100 + 4 * i, 100 + Math.round(6 * Math.sin(i / 9)), i * 6); return new Shaping(s, 'marker', l, 17); };
    const s = make(look), from = { x: 100, y: 100 };
    expect(s.straight(from, { x: 340, y: 120 })).toEqual([{ x: 100, y: 100, w: 17 }, { x: 340, y: 100, w: 17 }]);
    expect(s.straight(from, { x: 340, y: 160 })![1]).toEqual({ x: 340, y: 160, w: 17 });
    expect(s.straight(from, { x: 100.5, y: 100 })).toBeNull();
    expect(s.held({ x: 340, y: 100 })).toBe(false); s.lifted({ x: 340, y: 100 }); expect(s.neat).toBeNull();
    expect(make({ ...look, straight: false }).straight(from, { x: 340, y: 120 })).toBeNull();
  });
});

describe('kept settings', () => {
  it('those from before pens had settings keep their colours, sizes and favourites', () => {
    const old = { tool: 'fountain', pens: { ball: { color: '#d92d20', size: 2.7 }, fountain: { color: '#1f3a8a', size: 1.6 }, marker: { color: '#b9f2a1', size: 24 } }, eraser: { whole: false, size: 5 }, favourites: [{ pen: 'ball', color: '#15803d', size: 0.9 }] };
    const t = T.mend(JSON.parse(JSON.stringify(old)));
    expect(t.tool).toBe('fountain'); expect(t.eraser).toEqual({ whole: false, size: 5, only: 'all', back: false }); expect(t.lasso.only).toBe('all'); expect(t.writing.hold).toBe(true); expect(t.favourites).toEqual(old.favourites);
    expect(t.pens.ball).toEqual({ color: '#d92d20', size: 2.7, steady: 1, sharp: false, speed: true, tilt: false, straight: false });
    expect(t.pens.fountain.sharp).toBe(true); expect(t.pens.brush.size).toBe(5); expect(t.colors.ink).toEqual(T.INK_COLORS);
  });
  it('no favourites stays no favourites, and an empty palette stays empty', () => {
    const t = T.mend({ favourites: [], colors: { ink: [], marker: ['#ffffff'] } } as unknown as Parameters<typeof T.mend>[0]);
    expect(t.favourites).toEqual([]); expect(t.colors).toEqual({ ink: [], marker: ['#ffffff'], tape: T.TAPE_COLORS });
  });
  it('what a newer version made is left out, and the rest is used', () => {
    const t = T.mend(JSON.parse('{"tool":"crayon","lastPen":"crayon","more":"stamp","pens":{"crayon":{"color":"#123456","size":3},"ball":{"color":"rainbow","size":3},"brush":{"color":"#123456","size":9,"glow":true}},"favourites":[{"pen":"crayon","color":"#123456","size":3},null,{"pen":"brush","color":"#123456","size":9}],"colors":{"ink":["#123456",7,"rainbow"]},"recent":"none"}'));
    expect(t.tool).toBe('ball'); expect(t.more).toBe('brush'); expect(t.pens.ball.color).toBe('#1f1f1f'); expect(t.pens.brush.size).toBe(9);
    expect(t.lastPen).toBe('ball'); expect(t.favourites.map(f => f.pen)).toEqual(['brush']); expect(t.colors.ink).toEqual(['#123456']); expect(t.recent).toEqual({ ink: [], marker: [], tape: [] });
  });
  it('the tools that are not pens are remembered too', () => {
    for (const tool of ['tape', 'laser', 'lasso'] as const) { const t = T.mend({ tool, more: tool }); expect(t.tool).toBe(tool); expect(t.more).toBe(tool); }
  });
  it('at most ten favourites', () => { expect(T.mend({ favourites: Array.from({ length: 14 }, (_, i) => ({ pen: 'ball', color: '#123456', size: i + 1 })) }).favourites.length).toBe(10); });
  it('remembers the last colours, each one once', () => {
    T.wrote('ball', '#111111'); T.wrote('brush', '#222222'); T.wrote('ball', '#111111'); T.wrote('marker', '#ffe66b');
    expect(T.tools().recent).toEqual({ ink: ['#111111', '#222222'], marker: ['#ffe66b'], tape: [] });
  });
});

describe('a device without any room left', () => {
  it('still takes the settings, and goes on after a stroke', () => {
    const set = vi.spyOn(localStorage, 'setItem').mockImplementation(() => { throw new DOMException('full', 'QuotaExceededError'); });
    expect(() => T.wrote('ball', '#123456')).not.toThrow();
    expect(T.tools().recent.ink[0]).toBe('#123456');
    set.mockRestore();
  });
});
