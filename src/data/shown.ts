// Which typed pages show a page of a notebook in a window, and which whiteboards show it, to say so before it is deleted.
import { linkedFrom } from './backlinks';
import { pagesOf } from './db';
import { getItem, inTemplate, inTrash } from './library';
import type { Item } from './types';
import { shownMark } from './window-id';

/** The typed pages with a window onto one of these pages of notebooks, and the whiteboards with one of them. */
export async function shownIn(pages: string[]): Promise<Item[]> {
  const ids = new Set<string>();
  for (const p of pages) for (const id of await linkedFrom(shownMark(p))) ids.add(id);
  return [...ids].flatMap(id => { const i = getItem(id); return i && !inTrash(i) && !inTemplate(i) ? [i] : []; });
}
/** The same for everything in these notebooks. */
export const shownFrom = async (books: string[]) => shownIn((await Promise.all(books.map(pagesOf))).flat().map(p => p.id));
/** "Physics", "Physics" and "Maths", or "Physics" and 3 more pages. */
export function namesOf(items: Item[]) {
  const name = (i: Item) => `"${i.title || 'Untitled'}"`, [a, b, ...more] = items;
  return !b ? name(a) : !more.length ? `${name(a)} and ${name(b)}` : `${name(a)} and ${more.length + 1} more pages`;
}
