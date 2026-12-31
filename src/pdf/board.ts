// The pages that a whiteboard gets in a PDF: one for each place, or one for everything.
import { boxesOf, strokesOf } from '../data/db';
import { Notebook } from '../data/notebook';
import type { PageRec } from '../data/types';
import { gather } from '../ink/board-gather';
import { worthSeeing } from '../ink/board-picture';
import { Ink } from '../ink/ink';
import { placesIn, readingOrder } from '../ink/places';
import type { Box } from '../ink/stroke';
import { typedInk } from '../ink/typed';

export type How = 'places' | 'whole';
/** A part of the board on a page of its own. `k` is how many PDF points a unit gets, `only` the place that is shown, and `links` where in it the names of the contents lead. */
export interface BoardPart { page: PageRec; from: number; to: number; area: Box; k: number; only?: Box; links: { title: string; box?: Box }[] }

const POINT = 72 / 96, SHORT = 794, LONG = 1123;   // A4 in page units
const PAD = 48, LONGEST = 14_400;                  // room around it, and the longest side that PDF files can have
const EMPTY = { x0: 0, y0: 0, x1: SHORT, y1: LONG };

/** An A4 page with this on it, at its own size, or smaller when it doesn't fit. */
function sheetFor(b: Box): { area: Box; k: number } {
  const w = b.x1 - b.x0 + 2 * PAD, h = b.y1 - b.y0 + 2 * PAD, flat = w > h, W = flat ? LONG : SHORT, H = flat ? SHORT : LONG, small = Math.max(1, w / W, h / H), x0 = (b.x0 + b.x1 - W * small) / 2, y0 = b.y0 - PAD;
  return { area: { x0, y0, x1: x0 + W * small, y1: y0 + H * small }, k: POINT / small };
}
/** Older versions can have added pages: what is on them goes onto the board first. */
export async function boardPage(book: string): Promise<PageRec> {
  const doc = await Notebook.open(book);
  try { await gather(doc); return doc.pages[0]; } finally { doc.close(); }
}
/** `stray` is how many stray marks are left out. */
export async function boardParts(book: string, how: How): Promise<{ parts: BoardPart[]; stray: number }> {
  const page = await boardPage(book), inks = (await strokesOf(page.id)).map(r => new Ink(r)), typed = (await boxesOf(page.id)).map(typedInk);
  const all = placesIn(inks, typed), some = all.some(p => !p.stray), real = readingOrder(all.filter(p => !p.stray || !some)), stray = all.length - real.length;
  const part = (at: { area: Box; k: number }, more: Partial<BoardPart> = {}): BoardPart => ({ page, from: at.area.y0, to: at.area.y1, ...at, links: [], ...more });
  if (!real.length) return { parts: [part({ area: EMPTY, k: POINT })], stray };
  if (how === 'places') return { parts: real.map((p, i) => part(sheetFor(p.box), { only: p.box, links: [{ title: p.name ?? `Page ${i + 1}` }] })), stray };
  const b = worthSeeing(inks.concat(typed), all)!, area = { x0: b.x0 - PAD, y0: b.y0 - PAD, x1: b.x1 + PAD, y1: b.y1 + PAD };
  const out = all.filter(p => p.box.x1 < area.x0 || p.box.y1 < area.y0 || p.box.x0 > area.x1 || p.box.y0 > area.y1).length;
  return { parts: [part({ area, k: Math.min(POINT, LONGEST / Math.max(area.x1 - area.x0, area.y1 - area.y0)) }, { links: real.flatMap(p => p.name ? [{ title: p.name, box: p.box }] : []) })], stray: out };
}
