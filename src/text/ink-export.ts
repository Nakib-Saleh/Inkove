// Handwriting as pictures, for files that can only hold text and pictures.
import type { Node } from 'prosemirror-model';
import { Transform } from 'prosemirror-transform';
import { database } from '../data/db';
import { getItem } from '../data/library';
import type { Jot, StrokeRec } from '../data/types';
import { windowOf, type Win } from '../data/window-id';
import { pngOfPage } from '../ink/page-picture';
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

/** The page with a picture in place of each window onto a notebook page. A window whose page is gone stays as it is. */
export async function withWindows(doc: Node, picture: (win: Win) => Promise<string | null>): Promise<Node> {
  const at: { pos: number; win: Win }[] = [];
  doc.descendants((c, pos) => { const win = c.type === n.page && windowOf(c.attrs.id); if (win) at.push({ pos, win }); return !c.isTextblock; });
  const tr = new Transform(doc), made: (string | null)[] = [];
  for (const { win } of at) made.push(await picture(win));
  for (let i = at.length - 1; i >= 0; i--) if (made[i]) tr.replaceWith(at[i].pos, at[i].pos + 1, n.paragraph.create(null, n.image.create({ src: made[i], alt: 'Handwriting' })));
  return tr.doc;
}
/** What a window shows, sharp and without tape. Null when its page is gone. */
export async function windowPng(win: Win): Promise<Uint8Array | null> {
  const page = await (await database()).get('pages', win.page), { area = undefined } = win;
  if (page && getItem(page.notebook)?.board) { const { pngOfPlace } = await import('../ink/board-picture'); return new Uint8Array(await (await pngOfPlace(page, win)).arrayBuffer()); }
  return page ? new Uint8Array(await (await pngOfPage(page, area && { ...area, x1: Math.min(area.x1, page.w), y1: Math.min(area.y1, page.h) }, false)).arrayBuffer()) : null;
}
/** Without tape, so that nothing is missing. */
export const inkPng = async (strokes: StrokeRec[]): Promise<Uint8Array> => new Uint8Array(await (await pictureOfInk(strokes, false)).arrayBuffer());
