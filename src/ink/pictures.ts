// Pictures placed on pages like handwriting: on notebook pages and typed pages alike. A picture is
// kept as a stroke with `src` set; its `pts` are its top left and bottom right corners, with width 0.
import { onMoved } from '../data/coming';
import { pictureUrl, showing } from '../data/docs';
import type { StrokeRec } from '../data/types';
import type { Box } from './stroke';

const loading = new Map<string, Promise<HTMLImageElement | null>>(), loaded = new Map<string, HTMLImageElement | null>();
/** Those that are not on this device. When there is a small copy, it is loaded in their place. */
const away = new Set<string>();
const listeners = new Set<(moved?: string[]) => void>();
/** Called when a picture that was asked for is there, so pages can be drawn again. `moved` are pictures that have just come to this device, or left it. */
export const onPictures = (f: (moved?: string[]) => void) => { listeners.add(f); return () => { listeners.delete(f); }; };

/** Loads a stored picture, or the small copy of one that is not on this device. Gives null when there is neither. */
export function loadPicture(id: string) {
  const now = loading.get(id);
  if (now) return now;
  const made = pictureUrl(id).then(async at => {
    const img = at && await new Promise<HTMLImageElement | null>(done => { const i = new Image(); i.onload = () => done(i); i.onerror = () => done(null); i.src = at.url; });
    if (loading.get(id) !== made) return img;   // it came or left meanwhile
    if (!at || at.small) away.add(id); else away.delete(id);
    loaded.set(id, img); listeners.forEach(f => f());
    return img;
  });
  loading.set(id, made);
  return made;
}
// What is shown now stays until it has been read again.
onMoved(ids => { const mine = ids.filter(id => loading.delete(id)); if (mine.length) listeners.forEach(f => f(mine)); });

let quiet = false;
/** Draws a cover, or another small picture of a page. That doesn't open what is on it, so it doesn't ask for what is not on this device. */
export function quietly(draw: () => void) { quiet = true; try { draw(); } finally { quiet = false; } }
/** The picture if it is loaded: undefined while it is still loading, null when it is missing. */
export function pictureOf(id: string) {
  if (!loading.has(id)) void loadPicture(id);
  const img = loaded.get(id);
  if (img !== undefined && !quiet) showing(id, !away.has(id));
  return img;
}
/** Waits for the pictures among these strokes, before drawing them where nothing is drawn again. */
export const ready = (strokes: StrokeRec[]) => Promise.all([...new Set(strokes.flatMap(s => s.src && !s.typed ? [s.src] : []))].map(loadPicture));

/** Where a picture is, in page units. */
export function pictureBox({ pts }: StrokeRec): Box {
  return { x0: Math.min(pts[0], pts[3]), y0: Math.min(pts[1], pts[4]), x1: Math.max(pts[0], pts[3]), y1: Math.max(pts[1], pts[4]) };
}
/** A new picture with its top left corner at (x, y). */
export const pictureStroke = (id: string, src: string, x: number, y: number, w: number, h: number): StrokeRec =>
  ({ id, page: '', order: 0, pen: 'ball', color: '#000000', size: 0, src, pts: Float32Array.from([x, y, 0, x + w, y + h, 0]) });
/** How big a picture is put on a page at first: at most `wide` wide and `tall` tall. */
export function firstSize(img: HTMLImageElement, wide: number, tall: number) {
  const k = Math.min(1 / Math.min(devicePixelRatio || 1, 2), wide / img.naturalWidth, tall / img.naturalHeight);
  return { w: Math.max(8, img.naturalWidth * k), h: Math.max(8, img.naturalHeight * k) };
}
