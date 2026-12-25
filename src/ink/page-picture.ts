// A page of a notebook, or a part of one, as a picture: for choosing a part, for files and for other apps.
import { boxesOf, queued, strokesOf } from '../data/db';
import type { PageRec, PaperColor } from '../data/types';
import { Slides, type Want } from '../pdf/pdf';
import { clipTo, drawInk, drawSheet, layered, PAPER, shownColor, type Target } from './draw';
import { Ink } from './ink';
import { pictureScale } from './picture-scale';
import { loadPicture, ready } from './pictures';
import type { Box } from './stroke';
import { drawTape, isTape } from './tape';
import { typedInk } from './typed';

/** One page of a PDF, exactly as big as the canvas it goes on. */
async function slideOf(want: Want, draw: (slide: HTMLCanvasElement) => void) {
  let done = () => {};
  const there = new Promise<void>(r => { done = r; }), slides = new Slides(() => done());
  try { slides.want([want]); await there; const slide = slides.get(want); if (slide) draw(slide); } finally { slides.destroy(); }
}
/** `res` is how many pixels one unit of the page gets, or less when that is more than iPadOS can hold. With the tape, or with what is under it. */
export async function pictureOfPage(page: PageRec, area: Box = { x0: 0, y0: 0, x1: page.w, y1: page.h }, res = 2, tape = true): Promise<HTMLCanvasElement> {
  await queued();
  const recs = await strokesOf(page.id), inks = recs.map(r => new Ink(r)), typed = (await boxesOf(page.id)).map(typedInk);
  const [paint] = await Promise.all([typed.length ? import('../text/box-paint').then(m => m.pagePainter(page, typed)) : null, ready(recs), page.paper.file && loadPicture(page.paper.file)]);
  const w = area.x1 - area.x0, h = area.y1 - area.y0, k = pictureScale(w, h, res), canvas = document.createElement('canvas'), { color } = page.paper;
  canvas.width = Math.max(1, Math.round(w * k)); canvas.height = Math.max(1, Math.round(h * k));
  const at = { x: Math.round(area.x0 * k), y: Math.round(area.y0 * k) }, ctx = canvas.getContext('2d')!;
  const all = (base: HTMLCanvasElement | null) => {
    const target: Target = { ctx, res: k, x: -at.x, y: -at.y, base };
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = PAPER[color].page; ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.save();
    const part = clipTo(target, page, area);
    if (part) {
      drawSheet(target, page, part);
      for (const i of layered(inks)) if (!isTape(i.rec)) drawInk(target, i, color);
      paint?.(ctx);
      if (tape) for (const i of inks) if (isTape(i.rec)) drawTape(ctx, i.rec, shownColor(i.rec.color, color as PaperColor), false);
    }
    ctx.restore();
  };
  if (page.slide) await slideOf({ slide: page.slide, res: k, crop: { ...at, w: canvas.width, h: canvas.height } }, all); else all(null);
  return canvas;
}
/** The same as a file. */
export async function pngOfPage(page: PageRec, area?: Box, tape = true): Promise<Blob> {
  const canvas = await pictureOfPage(page, area, 2, tape), file = await new Promise<Blob | null>(r => canvas.toBlob(r, 'image/png'));
  canvas.width = canvas.height = 0;
  if (!file) throw new Error('A picture of the page could not be made');
  return file;
}
