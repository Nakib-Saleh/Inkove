// Makes slides and cards for a whiteboard. Each is a picture with a link: see `show` in data/types.ts, and shown.ts for how it is
// drawn live. The picture is small enough to stay on every device, and is what an older version of Inkove shows.
import { boxesOf, queued, strokesOf } from '../data/db';
import { addPicture } from '../data/docs';
import { SMALL } from '../data/small';
import { newId, sheetOf, type PageRec, type StrokeRec } from '../data/types';
import { thumbOf } from '../pdf/pdf';
import { Card, CARD } from './card';
import { drawThumb } from './draw';
import { Ink } from './ink';
import { pictureOfPage } from './page-picture';
import { loadPicture, pictureStroke, ready } from './pictures';
import type { Box } from './stroke';
import { typedInk } from './typed';

const LYING = 460, STANDING = 400, LEAST = 220, WIDE = 560;   // how wide slides and pages are on the board, how small a part of one can be, and pixels of the picture
/** A page of a notebook, all of it or a part, or anything as a card. */
export type Choice = { page: PageRec; area?: Box } | { card: string };

/** The strokes for these, each with its corner at (0, 0). Those that there was no room to store are missing. */
export async function makeBoxes(list: Choice[], step: (done: number) => void = () => {}): Promise<StrokeRec[]> {
  const out: StrokeRec[] = [];
  await queued();
  for (const [i, c] of list.entries()) {
    step(i);
    const made = 'card' in c ? await cardOf(c.card) : await slideOf(c.page, c.area);
    if (made) out.push(made);
  }
  return out;
}
async function keep(canvas: HTMLCanvasElement) {
  let file: Blob | null = null;
  for (const quality of [0.82, 0.65, 0.45]) { file = await new Promise<Blob | null>(r => canvas.toBlob(r, 'image/jpeg', quality)); if (!file || file.size < SMALL * 0.95) break; }
  canvas.width = canvas.height = 0;
  return file && (await addPicture(new File([file], 'On a whiteboard', { type: 'image/jpeg' })))?.slice(5);
}
async function slideOf(page: PageRec, part?: Box): Promise<StrokeRec | null> {
  // Of a long page there is one sheet. More of it can be shown as a part.
  const tall = sheetOf(page), area = part ?? (page.h > tall * 1.1 ? { x0: 0, y0: 0, x1: page.w, y1: tall } : undefined), w = area ? area.x1 - area.x0 : page.w, h = area ? area.y1 - area.y0 : page.h;
  const usual = (page.w > tall ? LYING : STANDING) / page.w, k = part ? Math.max(usual, Math.min(1.2, LEAST / w)) : usual;
  const src = await keep(area ? await pictureOfPage(page, area, WIDE / w) : await small(page));
  return src ? { ...pictureStroke(newId(), src, 0, 0, w * k, h * k), link: `#/notebook/${page.notebook}/${page.id}`, show: area ? [area.x0, area.y0, area.x1, area.y1].map(v => Math.round(v * 100) / 100) : 'page' } : null;
}
async function small(page: PageRec) {
  const canvas = document.createElement('canvas'), recs = await strokesOf(page.id), typed = (await boxesOf(page.id)).map(typedInk), slide = page.slide ? await thumbOf(page.slide) : null;
  const [text] = await Promise.all([typed.length ? import('../text/box-paint').then(m => m.pagePainter(page, typed)) : null, ready(recs), page.paper.file && loadPicture(page.paper.file)]);
  drawThumb(canvas, page, recs.map(r => new Ink(r)), WIDE / Math.min(2, devicePixelRatio || 1), slide, text);
  slide?.close();
  return canvas;
}
async function cardOf(id: string): Promise<StrokeRec | null> {
  const card = new Card(id), canvas = document.createElement('canvas'), ctx = canvas.getContext('2d')!;
  await card.read();
  if (!card.item) return null;
  canvas.width = CARD.w * 2; canvas.height = CARD.h * 2;
  ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.scale(2, 2); card.draw(ctx, { x0: 0, y0: 0, x1: CARD.w, y1: CARD.h }, false);
  card.free();
  const src = await keep(canvas);
  return src ? { ...pictureStroke(newId(), src, 0, 0, CARD.w, CARD.h), link: `#/${card.item.kind}/${id}`, show: 'card' } : null;
}
