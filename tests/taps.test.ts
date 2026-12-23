// Two finger taps undo and three redo, and nothing else that touches the screen does.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Taps } from '../src/ink/taps';

const touch = (pointerId: number, clientX: number, clientY: number, timeStamp: number, size = 40) => ({ pointerId, clientX, clientY, timeStamp, width: size, height: size });
let got: number[], t: Taps;
beforeEach(() => { vi.useFakeTimers(); got = []; t = new Taps(n => got.push(n)); });
afterEach(() => { vi.useRealTimers(); });
/** Fingers that land and lift together, `apart` ms after each other. */
const tap = (n: number, at: number, { apart = 15, held = 90, move = 0, size = 40 } = {}) => {
  for (let i = 0; i < n; i++) t.down(touch(i, 100 + i * 80, 200, at + i * apart, size));
  if (move) for (let i = 0; i < n; i++) t.move(touch(i, 100 + i * 80 + move, 200, at + held / 2, size));
  for (let i = 0; i < n; i++) t.up(touch(i, 100 + i * 80 + move, 200, at + held + i * apart, size));
};
const after = () => { vi.advanceTimersByTime(300); return got; };

describe('finger taps', () => {
  it('two and three fingers', () => { tap(2, 1000); tap(3, 1400); expect(after()).toEqual([2, 3]); });
  it('several taps quickly after each other all count', () => { tap(2, 1000); tap(2, 1180); tap(2, 1360); expect(after()).toEqual([2, 2, 2]); });
  it('not one finger, and not four or five', () => { tap(1, 1000); tap(4, 1500); tap(5, 2000); expect(after()).toEqual([]); });
  it('not when a finger moves: a scroll or the start of a pinch', () => { tap(2, 1000, { move: 14 }); expect(after()).toEqual([]); });
  it('not when the fingers stay, land one after the other, or are as wide as a hand', () => {
    tap(2, 1000, { held: 400 }); tap(2, 2000, { apart: 200 }); tap(2, 3000, { size: 90 });
    expect(after()).toEqual([]);
  });
  it('not while or just after the pen writes', () => { t.pen(900); tap(2, 1000); tap(2, 1300); expect(after()).toEqual([]); tap(2, 1700); expect(after()).toEqual([2]); });
  it('not when the pen lands right after: that was the hand', () => { tap(2, 1000); t.pen(1160); expect(after()).toEqual([]); });
  it('not when the system takes the touches away, or they began as something else', () => {
    t.down(touch(1, 0, 0, 1000)); t.down(touch(2, 90, 0, 1010)); t.up(touch(1, 0, 0, 1050), true); t.up(touch(2, 90, 0, 1060));
    t.no(); tap(2, 2000);
    expect(after()).toEqual([]);
    tap(2, 3000); expect(after()).toEqual([2]);
  });
  it('not when a third finger rests while two tap', () => {
    t.down(touch(9, 400, 400, 500));
    t.down(touch(1, 0, 0, 1000)); t.down(touch(2, 90, 0, 1010)); t.up(touch(1, 0, 0, 1050)); t.up(touch(2, 90, 0, 1060)); t.up(touch(9, 400, 400, 1100));
    expect(after()).toEqual([]);
  });
});
