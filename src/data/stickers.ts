// The sticker shelf: handwriting, shapes and pictures kept to be used again. Loaded when it is used first.
import { Ink, moved } from '../ink/ink';
import { join } from '../ink/stroke';
import { database, queued, save } from './db';
import { newId, type StickerRec, type StrokeRec } from './types';

/** The newest first. */
export async function allStickers(): Promise<StickerRec[]> { await queued(); return (await (await database()).getAll('stickers')).sort((a, b) => b.order - a.order); }
export async function keepSticker(strokes: StrokeRec[]): Promise<StickerRec | null> {
  if (!strokes.length) return null;
  const b = strokes.map(s => new Ink(s).box).reduce(join);
  const rec: StickerRec = { id: newId(), order: Date.now(), w: b.x1 - b.x0, h: b.y1 - b.y0, strokes: strokes.map((s, i) => ({ ...s, id: newId(), page: '', order: i, pts: moved(s.pts, -b.x0, -b.y0) })) };
  return await putSticker(rec) ? rec : null;
}
export const putSticker = (rec: StickerRec) => save(['stickers'], tx => { void tx.objectStore('stickers').put(rec); });
export const dropSticker = (id: string) => save(['stickers'], tx => { void tx.objectStore('stickers').delete(id); });
