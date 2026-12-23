import { describe, expect, it } from 'vitest';
import { drawnBy, type Hand } from './pen-samples';
import { Stroke, type Habits } from '../src/ink/stroke';
import type { Pen } from '../src/data/types';

const line = (hand: Hand, pen: Pen, habits?: Habits, size = 1.6) => { const s = new Stroke(size, pen, habits); for (const p of hand) s.add(p.x, p.y, p.t, p.p); return s; };
/** One number for a whole line: another line gives another number. */
const sum = (pts: { x: number; y: number; w: number }[]) => {
  let h = 2166136261;
  for (const p of pts) for (const v of [p.x, p.y, p.w]) h = Math.imul(h ^ Math.round(v * 1e5), 16777619) >>> 0;
  return `${pts.length}:${h.toString(16)}`;
};
const SAMPLES = { word: drawnBy('word'), fast: drawnBy('fast'), pressed: drawnBy('pressed') };

describe('handwriting as it always was', () => {
  // These numbers were made by the code from before pens had settings. They must never change.
  const BEFORE: Record<string, string> = {
    'ball word': '260:746e109a', 'ball fast': '40:976e7c56', 'ball pressed': '260:f97c0b7f',
    'fountain word': '260:5c3a2de2', 'fountain fast': '40:d9f1c6f7', 'fountain pressed': '260:fdcdf710',
    'marker word': '260:b16ba56d', 'marker fast': '40:d850d156', 'marker pressed': '260:b16ba56d',
  };
  for (const pen of ['ball', 'fountain', 'marker'] as const) for (const [name, hand] of Object.entries(SAMPLES)) it(`${pen}, ${name}: every point is the same`, () => {
    const usual = { steady: 1, sharp: pen === 'fountain', speed: true, tilt: false };
    expect(sum(line(hand, pen).finish())).toBe(BEFORE[`${pen} ${name}`]);
    expect(sum(line(hand, pen, usual).finish())).toBe(BEFORE[`${pen} ${name}`]);
  });
});
