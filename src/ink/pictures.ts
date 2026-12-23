// Pictures placed on pages like handwriting: on notebook pages and typed pages alike. A picture is
// kept as a stroke with `src` set; its `pts` are its top left and bottom right corners, with width 0.
import { pictureUrl } from '../data/docs';
import type { StrokeRec } from '../data/types';
import type { Box } from './stroke';

const loading = new Map<string, Promise<HTMLImageElement | null>>(), loaded = new Map<string, HTMLImageElement | null>();
const listeners = new Set<(arrived?: string[]) => void>();
/** Called when a picture that was asked for is there, so pages can be drawn again. `arrived` are pictures that have just come from another device. */
export const onPictures = (f: (arrived?: string[]) => void) => { listeners.add(f); return () => { listeners.delete(f); }; };

/** Loads a stored picture. Gives null when it is missing. */
export function loadPicture(id: string) {
  let p = loading.get(id);
  if (!p) loading.set(id, p = pictureUrl(id).then(url => !url ? null : new Promise<HTMLImageElement | null>(done => {
    const img = new Image();
    img.onload = () => done(img); img.onerror = () => done(null);
    img.src = url;
  })).then(img => { loaded.set(id, img); listeners.forEach(f => f()); return img; }));
  return p;
}
/** Pictures that were missing and have now come from another device. */
export function picturesArrived(ids: string[]) {
  let any = false;
  for (const id of ids) if (loaded.get(id) === null) { loading.delete(id); loaded.delete(id); any = true; }
  if (any) listeners.forEach(f => f(ids));
}
/** The picture if it is loaded: undefined while it is still loading, null when it is missing. */
export function pictureOf(id: string) {
  if (!loading.has(id)) void loadPicture(id);
  return loaded.get(id);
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
