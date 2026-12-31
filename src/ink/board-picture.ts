// The small picture of a whole whiteboard that is kept on the device: for the shelf, and so that something is there at once when the board is opened.
import { boxesOf, database, queued, strokesOf } from '../data/db';
import { getItem } from '../data/library';
import type { PageRec, ThumbRec } from '../data/types';
import { drawGround, inkSteps, type FarPicture } from './board-draw';
import { shownColor, type Target } from './draw';
import { Ink } from './ink';
import { pictureScale } from './picture-scale';
import { ready } from './pictures';
import { arrange, groupsOf, placeFor, placesIn, wholeOf, type Place } from './places';
import { hits, join, type Box } from './stroke';
import { drawTape, isTape } from './tape';
import { typedInk } from './typed';
import { shownOn } from './shown';
import { free } from './surface';

export const pictureId = (page: string) => `board:${page}`;
const LONG = 1100;   // canvas pixels

type Piece = NonNullable<ThumbRec['parts']>[number];
/** `parts` says which part of the board is where on the picture. */
export interface BoardPicture { canvas: HTMLCanvasElement; res: number; parts: Piece[]; stamp?: number }
/** The picture that was kept, drawn on a canvas. */
export async function savedPicture(page: string): Promise<BoardPicture | null> {
  const rec = await (await database()).get('thumbs', pictureId(page));
  if (!rec?.area) return null;
  const img = await createImageBitmap(new Blob([rec.data], { type: 'image/png' })).catch(() => null);
  if (!img) return null;
  const canvas = document.createElement('canvas'), parts = rec.parts ?? [{ area: rec.area, x: 0, y: 0, w: img.width, h: img.height }];
  canvas.width = img.width; canvas.height = img.height;
  canvas.getContext('2d')!.drawImage(img, 0, 0);
  img.close();
  return { canvas, res: parts[0].w / (parts[0].area.x1 - parts[0].area.x0), parts, stamp: rec.stamp };
}
/** Its parts, each as a picture of its own. */
export const partsOf = ({ canvas, parts }: BoardPicture): FarPicture[] => parts.map(({ area, x, y, w, h }) => {
  const one = document.createElement('canvas');
  one.width = Math.max(1, Math.round(w)); one.height = Math.max(1, Math.round(h));
  one.getContext('2d')!.drawImage(canvas, x, y, w, h, 0, 0, one.width, one.height);
  return { canvas: one, area, res: w / (area.x1 - area.x0) };
});

/** An empty picture with room for all of these, close together. */
function emptyPicture(boxes: Box[]): BoardPicture {
  const areas = boxes.map(b => { const pad = Math.max(12, Math.max(b.x1 - b.x0, b.y1 - b.y0) * 0.04); return { x0: b.x0 - pad, y0: b.y0 - pad, x1: b.x1 + pad, y1: b.y1 + pad }; }), sizes = areas.map(b => ({ w: b.x1 - b.x0, h: b.y1 - b.y0 }));
  const all = arrange(boxes, sizes, sizes.reduce((n, { w, h }) => n + Math.max(w, h), 0) / sizes.length * 0.1, 200 / 148), k = Math.min(1, Math.sqrt(0.7e6 / (all.w * all.h)), LONG / Math.max(all.w, all.h)), canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(all.w * k)); canvas.height = Math.max(1, Math.round(all.h * k));
  return { canvas, res: k, parts: areas.map((area, i) => ({ area, x: all.at[i].x * k, y: all.at[i].y * k, w: sizes[i].w * k, h: sizes[i].h * k })) };
}
/** Draws on every part, in the units of the board. */
function onParts({ canvas, res, parts }: BoardPicture, draw: (t: Target, area: Box) => void) {
  const ctx = canvas.getContext('2d')!;
  for (const { area, x, y, w, h } of parts) {
    const t = { ctx, res, x: x - area.x0 * res, y: y - area.y0 * res };
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
    ctx.setTransform(res, 0, 0, res, t.x, t.y); draw(t, area); ctx.restore();
  }
}
async function put(book: string, page: PageRec, p: BoardPicture, typed: Ink[], old: boolean) {
  const stamp = old ? 0 : getItem(book)?.updated;
  if (typed.length) { const { pagePainter } = await import('../text/box-paint'), draw = await pagePainter(page, typed, true); onParts(p, t => draw(t.ctx)); }
  const blob = await new Promise<Blob | null>(done => p.canvas.toBlob(done, 'image/png'));
  if (!blob) return;
  const rec: ThumbRec = { id: pictureId(page.id), data: await blob.arrayBuffer(), area: p.parts.map(q => q.area).reduce(join), parts: p.parts, stamp };
  await (await database()).put('thumbs', rec).catch(() => {});   // no room to keep it: it can be made again
}
/** Keeps a smaller copy of the coarse pictures that an open board has. `old`: something is missing in them, so the shelf draws its own. */
export function keepPicture(book: string, page: PageRec, fars: FarPicture[], old: boolean, places: Place[], typed: Ink[]) {
  if (!places.length) { void database().then(db => db.delete('thumbs', pictureId(page.id))).catch(console.error); return; }
  const boxes = shownParts(places), p = emptyPicture(boxes);
  onParts(p, ({ ctx }, area) => { ctx.imageSmoothingQuality = 'high'; for (const f of fars) if (hits(f.area, area)) ctx.drawImage(f.canvas, f.area.x0, f.area.y0, f.canvas.width / f.res, f.canvas.height / f.res); });
  const all = boxes.every(b => fars.some(f => b.x0 >= f.area.x0 && b.y0 >= f.area.y0 && b.x1 <= f.area.x1 && b.y1 <= f.area.y1));
  void put(book, page, p, typed, old || !all).catch(console.error).finally(() => free(p.canvas));
}
/** What the small picture of a board shows: its groups, and stray marks only when there is nothing else. */
const shownParts = (places: Place[]) => { const real = places.filter(p => !p.stray); return groupsOf(real.length ? real : places).map(g => g.box); };
/** What a picture of a board shows: everything, but no stray marks when those are so far away that they would make all the rest tiny. */
export function worthSeeing(all: Ink[], found: Place[]): Box | null {
  const real = wholeOf(found), long = (b: Box) => Math.max(b.x1 - b.x0, b.y1 - b.y0), whole = all.length ? all.map(i => i.box).reduce(join) : null;
  return whole && real && long(whole) > long(real) * 2 ? real : whole ?? real;
}
/** Makes the picture of a board that isn't open, and keeps it. */
export async function makePicture(book: string, page: PageRec, inks: Ink[], typed: Ink[]): Promise<BoardPicture | null> {
  const places = placesIn(inks, typed);
  if (!places.length) return null;
  const p = emptyPicture(shownParts(places)), shown = await shownOn(inks, page.paper.color === 'dark');
  onParts(p, (t, area) => { for (const step of inkSteps(t, inks.filter(i => hits(i.box, area)), page.paper.color, shown?.steps, area)) step(); });
  shown?.destroy();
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
