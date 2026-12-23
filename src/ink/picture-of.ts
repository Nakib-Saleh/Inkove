// Handwriting as one picture, for files and other apps that can't hold strokes.
import type { StrokeRec } from '../data/types';
import { drawInk, layered } from './draw';
import { Ink } from './ink';
import { ready } from './pictures';
import { join } from './stroke';
import { isTape } from './tape';

/** On white, so that it can be read in every program. With the tape, or with what is under it. */
export async function pictureOfInk(strokes: StrokeRec[], withTape = true): Promise<Blob> {
  await ready(strokes);
  const inks = strokes.map(s => new Ink(s)), EDGE = 12, b = inks.map(i => i.box).reduce(join), w = b.x1 - b.x0 + EDGE * 2, h = b.y1 - b.y0 + EDGE * 2;
  const res = Math.min(2, 8000 / Math.max(w, h), Math.sqrt(16e6 / (w * h))), c = document.createElement('canvas'), ctx = c.getContext('2d')!;   // what iPadOS can hold
  c.width = Math.ceil(w * res); c.height = Math.ceil(h * res);
  ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, c.width, c.height);
  ctx.setTransform(res, 0, 0, res, (EDGE - b.x0) * res, (EDGE - b.y0) * res);
  for (const ink of layered(inks)) if (withTape || !isTape(ink.rec)) drawInk({ ctx, res, x: 0, y: 0 }, ink, 'white');
  const file = await new Promise<Blob | null>(r => c.toBlob(r, 'image/png'));
  c.width = c.height = 0;
  if (!file) throw new Error('A picture of the handwriting could not be made');
  return file;
}
/** Copies strokes as a picture for other apps. Call it inside the tap: Safari only allows it then, so it gets the promise of a picture. */
export const copyAsPicture = async (strokes: StrokeRec[]) => navigator.clipboard.write([new ClipboardItem({ 'image/png': pictureOfInk(strokes) })]);
