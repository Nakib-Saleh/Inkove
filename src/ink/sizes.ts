// Page sizes, in page units: 96 to the inch.
import type { Size } from '../data/notebook';
import { A4 } from '../data/types';

export type SizeName = 'A4' | 'A5' | 'B5' | 'Letter' | 'Screen' | 'Custom';
const NAMED: [SizeName, Size][] = [['A4', A4], ['A5', { w: 559, h: 794 }], ['B5', { w: 665, h: 945 }], ['Letter', { w: 816, h: 1056 }]];
export const mm = (units: number) => Math.round(units * 25.4 / 96);
/** Custom sizes are from 5 cm to 1.2 metres. */
export const units = (millimetres: number) => Math.round(Math.max(50, Math.min(1200, millimetres)) * 96 / 25.4);
export const isWide = ({ w, h }: Size) => w > h;
export const turned = ({ w, h }: Size): Size => ({ w: h, h: w });

/**
 * A page with the shape of the space for pages on this screen, below the bar with the buttons. On a computer
 * it has the shape it would have on an iPad. `bar` is how tall that bar is.
 */
export function screenSize(wide: boolean, bar: number): Size {
  const pad = matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) >= 700;
  const short = pad ? Math.min(screen.width, screen.height) : 820, long = pad ? Math.max(screen.width, screen.height) : 1180, top = pad ? bar : 74;
  return wide ? { w: A4.h, h: Math.round(A4.h * (short - top) / long) } : { w: A4.w, h: Math.round(A4.w * (long - top) / short) };
}
export function sizeOf(name: SizeName, wide: boolean, bar: number): Size {
  if (name === 'Screen') return screenSize(wide, bar);
  const size = NAMED.find(([n]) => n === name)?.[1] ?? A4;
  return wide ? turned(size) : size;
}
/** What a size is called. A screen page made on another device has nearly the same shape. */
export function nameOf(size: Size, bar: number): SizeName {
  const up = isWide(size) ? turned(size) : size, near = (a: number, b: number) => Math.abs(a - b) < 1.5;
  const named = NAMED.find(([, s]) => near(s.w, up.w) && near(s.h, up.h));
  if (named) return named[0];
  const s = screenSize(isWide(size), bar);
  return near(size.w, s.w) && Math.abs(size.h / s.h - 1) < 0.035 ? 'Screen' : 'Custom';
}
