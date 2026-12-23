// Handwriting as pictures, for files that can only hold text and pictures.
import type { Node } from 'prosemirror-model';
import { Transform } from 'prosemirror-transform';
import type { Jot, StrokeRec } from '../data/types';
import { pictureOfInk } from '../ink/picture-of';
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

/** Without tape, so that nothing is missing. */
export const inkPng = async (strokes: StrokeRec[]): Promise<Uint8Array> => new Uint8Array(await (await pictureOfInk(strokes, false)).arrayBuffer());
