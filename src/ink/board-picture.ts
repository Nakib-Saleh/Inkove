// The small picture of a whole whiteboard that is kept on the device: for the shelf, and so that something is there at once when the board is opened.
import { boxesOf, database, queued, strokesOf } from '../data/db';
import { getItem } from '../data/library';
import type { PageRec, ThumbRec } from '../data/types';
import { drawGround, farTarget, farPicture, inkSteps, type FarPicture } from './board-draw';
import { shownColor } from './draw';
import { Ink } from './ink';
import { pictureScale } from './picture-scale';
import { ready } from './pictures';
import { placeFor, placesIn, wholeOf, type Place } from './places';
import { hits, join, type Box } from './stroke';
import { drawTape, isTape } from './tape';
import { typedInk } from './typed';
import { shownOn } from './shown';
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
  const seen = worthSeeing(inks.concat(typed), placesIn(inks, typed));
  if (!seen) return null;
  const p = farPicture(seen, 0.7e6, LONG, 0.04), t = farTarget(p);
  const shown = await shownOn(inks, page.paper.color === 'dark');
  t.ctx.setTransform(t.res, 0, 0, t.res, t.x, t.y);
  for (const step of inkSteps(t, inks, page.paper.color, shown?.steps, p.area)) step();
  shown?.destroy();
  t.ctx.setTransform(1, 0, 0, 1, 0, 0);
  await put(book, page, p, typed, false);
  return p;
}
/** What is on a board now, and what draws its typed text. */
async function contentOf(page: PageRec) {
  await queued();
  const recs = await strokesOf(page.id), inks = recs.map(r => new Ink(r)), typed = (await boxesOf(page.id)).map(typedInk);
  const [text] = await Promise.all([typed.length ? import('../text/box-paint').then(m => m.pagePainter(page, typed, true)) : null, ready(recs)]);
  return { inks, typed, text };
}
/** Draws a part of a board on its paper, sharply, as a file. `strips` is how much tape is on its slides. */
async function pngOf(page: PageRec, { inks, text }: Awaited<ReturnType<typeof contentOf>>, area: Box, tape: boolean, sharp = 2, jpeg = false, hide?: Set<string>): Promise<{ file: Blob; w: number; h: number; strips: number }> {
  const w = area.x1 - area.x0, h = area.y1 - area.y0, res = pictureScale(w, h, sharp), canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w * res)); canvas.height = Math.max(1, Math.round(h * res));
  const ctx = canvas.getContext('2d')!, t = { ctx, res, x: -area.x0 * res, y: -area.y0 * res }, { color } = page.paper;
  ctx.setTransform(res, 0, 0, res, t.x, t.y);
  drawGround(t, page.paper, { ...area, x1: area.x0 + Math.ceil(canvas.width / res), y1: area.y0 + Math.ceil(canvas.height / res) }, res / 2);   // also under the last row, which can be a part of a pixel
  const all = inks.filter(i => hits(i.box, area)), near = hide?.size ? all.filter(i => !hide.has(i.rec.id)) : all, some = near.filter(i => !isTape(i.rec)), shown = await shownOn(some, color === 'dark', tape ? 'all' : 'none');
  let until = performance.now() + 30;
  const run = async (list: Ink[], shows = shown?.steps) => {
    for (const step of inkSteps(t, list, color, shows, area)) {
      step();
      if (performance.now() > until) { await new Promise(r => setTimeout(r)); until = performance.now() + 30; }   // the screen goes on meanwhile
    }
  };
  if (near !== all) for (const { rec, box: b } of all) if (hide!.has(rec.id)) { ctx.fillStyle = '#9b9a9733'; ctx.fillRect(b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0); }
  // Pictures lie under everything else. Each slide is drawn sharply, and let go before the next.
  if (shown) for (const i of some) if (i.rec.src) { await shown.sharpen(i, res); await run([i]); shown.blunt(i); }
  if (shown) await run(some.filter(i => !i.rec.src || i.rec.show), (_, i) => ({ steps: [], paper: shown.on(i)?.page.paper.color })); else await run(some);
  const strips = shown?.tapes ?? 0;
  shown?.destroy();
  text?.(ctx);
  if (tape) for (const i of near) if (isTape(i.rec)) drawTape(ctx, i.rec, shownColor(i.rec.color, color), false);
  const file = await new Promise<Blob | null>(done => jpeg ? canvas.toBlob(done, 'image/jpeg', 0.85) : canvas.toBlob(done, 'image/png')), size = { w: canvas.width, h: canvas.height };
  free(canvas);
  if (!file) throw new Error('A picture of the whiteboard could not be made');
  return { file, ...size, strips };
}
/** A picture of the whole board on its paper. `stray` is how many stray marks were too far away to be in it. */
export async function pngOfBoard(page: PageRec, tape: boolean): Promise<{ file: Blob; w: number; h: number; stray: number; tape: number }> {
  const all = await contentOf(page), { inks, typed } = all, found = placesIn(inks, typed), PAD = 48;
  const b = worthSeeing(inks.concat(typed), found) ?? { x0: PAD, y0: PAD, x1: page.w - PAD, y1: page.h - PAD };
  const { strips, ...made } = await pngOf(page, all, { x0: b.x0 - PAD, y0: b.y0 - PAD, x1: b.x1 + PAD, y1: b.y1 + PAD }, tape);
  return { ...made, tape: inks.filter(i => isTape(i.rec)).length + strips, stray: found.filter(p => !hits(p.box, { x0: b.x0 - PAD, y0: b.y0 - PAD, x1: b.x1 + PAD, y1: b.y1 + PAD })).length };
}
/** A picture of what a window on a typed page shows of a board: one place, as it is now. Without tape, so that nothing is missing. */
export async function pngOfPlace(page: PageRec, win: { place?: number; area?: Box }): Promise<Blob> {
  const all = await contentOf(page), { inks, typed } = all, p = placeFor(placesIn(inks, typed), inks.concat(typed), win), b = p?.box, PAD = 16;
  return (await pngOf(page, all, b ? { x0: b.x0 - PAD, y0: b.y0 - PAD, x1: b.x1 + PAD, y1: b.y1 + PAD } : win.area ?? { x0: 0, y0: 0, x1: page.w, y1: 300 }, false)).file;
}
/** Draws parts of a board as it is now, for AI tools: without tape, and with an empty grey box for each of these strokes. */
export async function picturesOf(page: PageRec, hide: Set<string>) {
  const all = await contentOf(page);
  return async (area: Box, res: number, jpeg: boolean) => (await pngOf(page, all, area, false, res, jpeg, hide)).file;
}
