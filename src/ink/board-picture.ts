// The small picture of a whole whiteboard that is kept on the device: for the shelf, and so that something is there at once when the board is opened.
import { database } from '../data/db';
import { getItem } from '../data/library';
import type { PageRec, ThumbRec } from '../data/types';
import { farTarget, farPicture, inkSteps, type FarPicture } from './board-draw';
import type { Ink } from './ink';
import { Places, wholeOf, type Place } from './places';
import { join, type Box } from './stroke';
import { free } from './surface';

export const pictureId = (page: string) => `board:${page}`;
const LONG = 1100;   // canvas pixels

/** The picture that was kept, drawn on a canvas. */
export async function savedPicture(page: string): Promise<FarPicture & { stamp?: number } | null> {
  const rec = await (await database()).get('thumbs', pictureId(page));
  if (!rec?.area) return null;
  const img = await createImageBitmap(new Blob([rec.data], { type: 'image/png' })).catch(() => null);
  if (!img) return null;
  const canvas = document.createElement('canvas');
  canvas.width = img.width; canvas.height = img.height;
  canvas.getContext('2d')!.drawImage(img, 0, 0);
  img.close();
  return { canvas, area: rec.area, res: canvas.width / (rec.area.x1 - rec.area.x0), stamp: rec.stamp };
}

async function put(book: string, page: PageRec, p: FarPicture, typed: Ink[], old: boolean) {
  const stamp = old ? 0 : getItem(book)?.updated;
  if (typed.length) {
    const { pagePainter } = await import('../text/box-paint'), draw = await pagePainter(page, typed, true), t = farTarget(p);
    t.ctx.setTransform(t.res, 0, 0, t.res, t.x, t.y); draw(t.ctx); t.ctx.setTransform(1, 0, 0, 1, 0, 0);
  }
  const blob = await new Promise<Blob | null>(done => p.canvas.toBlob(done, 'image/png'));
  if (!blob) return;
  const rec: ThumbRec = { id: pictureId(page.id), data: await blob.arrayBuffer(), area: p.area, stamp };
  await (await database()).put('thumbs', rec).catch(() => {});   // no room to keep it: it can be made again
}
/** Keeps a smaller copy of the coarse picture that an open board has: of `seen`, or nothing when that is empty. `old`: something is missing in it, so the shelf draws its own. */
export function keepPicture(book: string, page: PageRec, far: FarPicture, old: boolean, seen: Box | null, typed: Ink[]) {
  if (!seen) { void database().then(db => db.delete('thumbs', pictureId(page.id))).catch(console.error); return; }
  const { area, res } = far, outside = seen.x0 < area.x0 || seen.y0 < area.y0 || seen.x1 > area.x1 || seen.y1 > area.y1;
  const pad = Math.max(12, Math.max(seen.x1 - seen.x0, seen.y1 - seen.y0) * 0.04), x0 = Math.max(0, Math.floor((seen.x0 - pad - area.x0) * res)), y0 = Math.max(0, Math.floor((seen.y0 - pad - area.y0) * res));
  const w = Math.min(far.canvas.width, Math.ceil((seen.x1 + pad - area.x0) * res)) - x0, h = Math.min(far.canvas.height, Math.ceil((seen.y1 + pad - area.y0) * res)) - y0;
  if (w < 1 || h < 1) return;
  const k = Math.min(1, LONG / Math.max(w, h)), canvas = document.createElement('canvas'), ctx = canvas.getContext('2d')!;
  canvas.width = Math.max(1, Math.round(w * k)); canvas.height = Math.max(1, Math.round(h * k));
  ctx.imageSmoothingQuality = 'high'; ctx.drawImage(far.canvas, x0, y0, w, h, 0, 0, canvas.width, canvas.height);
  const at = { x0: area.x0 + x0 / res, y0: area.y0 + y0 / res, x1: area.x0 + (x0 + w) / res, y1: area.y0 + (y0 + h) / res };
  void put(book, page, { canvas, area: at, res: canvas.width / (at.x1 - at.x0) }, typed, old || outside).catch(console.error).finally(() => free(canvas));
}
/** What a picture of a board shows: everything, but no stray marks when those are so far away that they would make all the rest tiny. */
export function worthSeeing(all: Ink[], found: Place[]): Box | null {
  const real = wholeOf(found), long = (b: Box) => Math.max(b.x1 - b.x0, b.y1 - b.y0), whole = all.length ? all.map(i => i.box).reduce(join) : null;
  return whole && real && long(whole) > long(real) * 2 ? real : whole ?? real;
}
/** Makes the picture of a board that isn't open, and keeps it. */
export async function makePicture(book: string, page: PageRec, inks: Ink[], typed: Ink[]): Promise<FarPicture | null> {
  const places = new Places();
  for (const i of inks) places.add(i);
  const seen = worthSeeing(inks.concat(typed), places.find(inks, typed));
  if (!seen) return null;
  const p = farPicture(seen, 0.7e6, LONG, 0.04), t = farTarget(p);
  t.ctx.setTransform(t.res, 0, 0, t.res, t.x, t.y);
  for (const step of inkSteps(t, inks, page.paper.color)) step();
  t.ctx.setTransform(1, 0, 0, 1, 0, 0);
  await put(book, page, p, typed, false);
  return p;
}
