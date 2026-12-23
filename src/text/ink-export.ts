// Handwriting as pictures, for files that can only hold text and pictures.
import type { Node } from 'prosemirror-model';
import { Transform } from 'prosemirror-transform';
import type { Jot, StrokeRec } from '../data/types';
import { drawInk, layered } from '../ink/draw';
import { ready } from '../ink/pictures';
import { isTape } from '../ink/tape';
import { boxOf, inkOf } from './ink-piece';
import { schema } from './schema';

const n = schema.nodes;
/** The page with a picture wherever there is handwriting. Notes beside the text come after the part they are next to. */
export async function withInk(doc: Node, jots: Jot[], picture: (strokes: StrokeRec[]) => Promise<string>): Promise<Node> {
  const at: { from: number; to: number; strokes: StrokeRec[] }[] = [];
  doc.descendants((c, pos) => { if (c.type === n.ink) at.push({ from: pos, to: pos + 1, strokes: c.attrs.strokes as StrokeRec[] }); return !c.isTextblock; });
  for (const j of jots) if (j.side && j.pos <= doc.content.size) {
    const $pos = doc.resolve(j.pos), end = $pos.depth ? $pos.after(1) : j.pos + (doc.nodeAt(j.pos)?.nodeSize ?? 0);
    at.push({ from: end, to: end, strokes: j.strokes });
  }
  at.sort((a, b) => a.from - b.from || a.to - b.to);
  const made: Node[] = [];
  for (const { strokes } of at) made.push(n.paragraph.create(null, strokes.length ? n.image.create({ src: await picture(strokes), alt: strokes.every(s => s.src) ? 'Picture' : 'Handwriting' }) : null));
  const tr = new Transform(doc);
  for (let i = at.length - 1; i >= 0; i--) tr.replaceWith(at[i].from, at[i].to, made[i]);
  return tr.doc;
}

/** On white, so that it can be read in every program, and without tape, so that nothing is missing. */
export async function inkPng(strokes: StrokeRec[]): Promise<Uint8Array> {
  await ready(strokes);
  const EDGE = 12, b = boxOf(strokes)!, w = b.x1 - b.x0 + EDGE * 2, h = b.y1 - b.y0 + EDGE * 2;
  const res = Math.min(2, 8000 / Math.max(w, h), Math.sqrt(16e6 / (w * h))), c = document.createElement('canvas'), ctx = c.getContext('2d')!;   // what iPadOS can hold
  c.width = Math.ceil(w * res); c.height = Math.ceil(h * res);
  ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, c.width, c.height);
  ctx.setTransform(res, 0, 0, res, (EDGE - b.x0) * res, (EDGE - b.y0) * res);
  for (const ink of layered(strokes.filter(s => !isTape(s)).map(inkOf))) drawInk({ ctx, res, x: 0, y: 0 }, ink, 'white');
  const file = await new Promise<Blob | null>(r => c.toBlob(r, 'image/png'));
  c.width = c.height = 0;
  if (!file) throw new Error('A picture of the handwriting could not be made');
  return new Uint8Array(await file.arrayBuffer());
}
