// A window: a block on a typed page that shows a page of a notebook, or a part of one.
//
// It is kept as the block for a page inside a page, which only holds an id. Here that id names the notebook, the page, the part
// and the width. Versions of the app from before windows look for an item with that id, find none, and show a quiet link that
// goes nowhere. They keep the block as it is, so nothing is lost there.
import type { Box } from '../ink/stroke';

export interface Win {
  /** The notebook it was in when the window was made. The page is found by its own id, also after it moved to another notebook. */
  book: string; page: string;
  /** The part that is shown, in page units. All of the page without it. */
  area?: Box;
  /** On a whiteboard: the order of the oldest stroke of the place that is shown, all of it. It stays the same when the place is moved. `area` is where it was. */
  place?: number;
  /** How wide it is, in per cent of the text. As wide as the text without it. */
  wide?: number;
}
const n = (v: number) => String(Math.round(v * 100) / 100);
export const windowId = ({ book, page, area, wide, place }: Win) => `window:${book}:${page}:${area ? [area.x0, area.y0, area.x1, area.y1].map(n).join() : ''}:${wide && wide < 100 ? n(wide) : ''}${place ? `:${n(place)}` : ''}`;
export function windowOf(id: unknown): Win | null {
  const x = typeof id === 'string' ? /^window:([\w-]+):([\w-]+):([^:]*):([^:]*)(?::([^:]*))?/.exec(id) : null;   // what a newer version adds at the end is not looked at
  if (!x) return null;
  const [x0, y0, x1, y1] = x[3].split(',').map(Number), wide = Number(x[4]), place = Number(x[5]);
  return { book: x[1], page: x[2], ...(x1 - x0 > 0 && y1 - y0 > 0 && { area: { x0, y0, x1, y1 } }), ...(wide >= 10 && wide < 100 && { wide }), ...(place > 0 && { place }) };
}
/** The mark in the list of what a page links to, for a window onto this page of a notebook. */
export const shownMark = (page: string) => `window:${page}`;
/** The same window onto the copies, after things were copied. */
export function movedWindow(id: string, ids: Map<string, string>) {
  const w = windowOf(id);
  return w && (ids.has(w.page) || ids.has(w.book)) ? windowId({ ...w, book: ids.get(w.book) ?? w.book, page: ids.get(w.page) ?? w.page }) : id;
}
