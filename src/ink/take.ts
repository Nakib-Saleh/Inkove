// Taking a colour from the page.
import type { Ink } from './ink';
import { touches } from './ink';
import { isPeeled, isTape } from './tape';

/** The colour of the stroke at this place, the top one first. Highlighter only counts when there is nothing on it. Tape hides what is under it, until it is peeled. */
export function colorAt(inks: Ink[], x: number, y: number, r: number) {
  const hit = inks.filter(i => touches(i, { ax: x, ay: y, bx: x, by: y, r }) && !(isTape(i.rec) && isPeeled(i.rec.id))).reverse();
  return (hit.find(i => isTape(i.rec)) ?? hit.find(i => i.rec.pen !== 'marker') ?? hit[0])?.rec.color ?? null;
}
/** The colour of one point of a picture or canvas. It is copied first, because reading from a canvas makes drawing on it slow. */
export function pixelOf(from: CanvasImageSource, x: number, y: number) {
  const c = document.createElement('canvas'), ctx = c.getContext('2d')!;
  c.width = c.height = 1;
  ctx.drawImage(from, Math.floor(x), Math.floor(y), 1, 1, 0, 0, 1, 1);
  const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
  return a < 128 ? null : hexOf([r, g, b]);
}
const hexOf = (rgb: number[]) => `#${rgb.map(v => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
/** The colour of what is typed or shown at this place on the screen. */
export function shownAt(x: number, y: number) {
  const el = document.elementFromPoint(x, y);
  if (!el) return null;
  if (el instanceof HTMLImageElement && el.naturalWidth) { const r = el.getBoundingClientRect(); return pixelOf(el, (x - r.left) / r.width * el.naturalWidth, (y - r.top) / r.height * el.naturalHeight); }
  const rgb = getComputedStyle(el).color.match(/^rgba?\((\d+), (\d+), (\d+)/);
  return rgb ? hexOf(rgb.slice(1).map(Number)) : null;
}
