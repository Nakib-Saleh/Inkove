// A whiteboard has one page. An older version of Inkove takes it for a notebook, and can add pages to it. What is on those goes
// onto the board when it is opened here: below the rest, or where it was when nothing else is there.
import { boxesOf, database, queued, save, strokesOf } from '../data/db';
import { Notebook } from '../data/notebook';
import type { BoxRec, PageRec, StrokeRec } from '../data/types';
import { Ink, moved } from './ink';
import { typedInk } from './typed';
import { SQUARE } from './places';

const GAP = 4 * SQUARE;   // so that every page is a place of its own

/** Gives true when there was something to gather. Two devices that do this at the same time end up with the same board. */
export async function gather(doc: Notebook): Promise<boolean> {
  if (doc.pages.length < 2) return false;
  await queued();
  const db = await database(), full = await Promise.all(doc.pages.map(async page => ({ page, n: await db.countFromIndex('strokes', 'page', page.id) })));
  // The one with the most on it is the board, so that the least has to move.
  const { page: board } = full.reduce((a, b) => b.n > a.n ? b : a), extra = doc.pages.filter(p => p !== board);
  const ends = async (p: PageRec) => { const strokes = await strokesOf(p.id), boxes = await boxesOf(p.id), all = [...strokes.map(s => new Ink(s)), ...boxes.map(typedInk)].map(i => i.box); return { strokes, boxes, top: Math.min(...all.map(b => b.y0)), bottom: Math.max(...all.map(b => b.y1)) }; };
  let { bottom } = await ends(board);
  const strokes: StrokeRec[] = [], boxes: BoxRec[] = [];
  for (const p of extra) {
    const on = await ends(p);
    if (!Number.isFinite(on.top)) continue;
    const dy = Number.isFinite(bottom) ? bottom + GAP - on.top : 0;
    strokes.push(...on.strokes.map(s => ({ ...s, page: board.id, pts: moved(s.pts, 0, dy) }))); boxes.push(...on.boxes.map(b => ({ ...b, page: board.id, y: b.y + dy })));
    bottom = on.bottom + dy;
  }
  const done = await save(['pages', 'strokes', 'boxes'], tx => {
    for (const s of strokes) void tx.objectStore('strokes').put(s);
    for (const b of boxes) void tx.objectStore('boxes').put(b);
    for (const p of extra) void tx.objectStore('pages').delete(p.id);
  });
  if (done) doc.remote({ items: [], itemsGone: [], pages: [], pagesGone: extra, strokes, strokesGone: [], boxes, boxesGone: [], stickers: [], stickersGone: [], docs: [], docsGone: [], made: [], held: [], missing: [] });
  return done;
}
