// Which notes show each stored picture and PDF. Read in parts, so that the pen and a finger never wait for it.
import { coverFile, filesOfPage, filesOfStrokes, reading } from './db';
import { allItems, getItem } from './library';
import { targetOf } from './links';
import type { Item, PageRec, StrokeRec } from './types';
import { shownMark } from './window-id';

export interface Shows {
  /** The notes that show each picture and PDF. */
  by: Map<string, Set<string>>;
  /** Those in stickers, which can be put anywhere. */
  stickers: Set<string>;
  /** The notebook of each page. */
  book: Map<string, string>;
  /** Pictures placed on notebook pages. */
  placed: StrokeRec[];
}
const PART = 1500;
export async function whoShows(): Promise<Shows> {
  const by = new Map<string, Set<string>>(), book = new Map<string, string>(), stickers = new Set<string>();
  const add = (file: string, note?: string) => { let s = by.get(file); if (!s) by.set(file, s = new Set()); if (note) s.add(note); };
  for (let from: IDBKeyRange | undefined; ;) {
    const part: PageRec[] = await reading(db => db.getAll('pages', from, PART));
    for (const p of part) { book.set(p.id, p.notebook); filesOfPage(p).forEach(f => add(f, p.notebook)); }
    if (part.length < PART) break;
    from = IDBKeyRange.lowerBound(part[part.length - 1].id, true);
    await new Promise(r => setTimeout(r));   // the screen comes first
  }
  const [placed, boxes, stuck] = await reading(db => Promise.all([db.getAllFromIndex('strokes', 'src'), db.getAllFromIndex('boxes', 'files'), db.getAll('stickers')]));
  for (const s of placed) add(s.src!, book.get(s.page));
  for (const b of boxes) b.files?.forEach(f => add(f, book.get(b.page)));
  for (const s of stuck) filesOfStrokes(s.strokes).forEach(f => { add(f); stickers.add(f); });
  for (const i of allItems()) coverFile(i).forEach(f => add(f, i.id));
  await reading(async db => { for (let at = await db.transaction('docs').store.index('files').openKeyCursor(); at; at = await at.continue()) add(at.key, at.primaryKey); });
  return { by, stickers, book, placed };
}
/** What the windows on these typed pages, and the slides on these whiteboards, show of notebooks. */
export async function inWindows(pages: string[], { book, placed }: Shows): Promise<Set<string>> {
  const out = new Set<string>();
  if (!pages.length) return out;
  const mine = new Set(pages), links = new Set<string>(await reading(async db => { const s = db.transaction('texts').store; return (await Promise.all(pages.map(p => s.get(p)))).flatMap(t => t?.links ?? []); }));
  for (const s of placed) if (s.show && mine.has(book.get(s.page) ?? '')) { const page = targetOf(s.link)?.page; if (page) links.add(shownMark(page)); }
  const seen = [...book.keys()].filter(id => links.has(shownMark(id)));
  if (!seen.length) return out;
  for (const p of await reading(async db => { const s = db.transaction('pages').store; return Promise.all(seen.map(id => s.get(id))); })) if (p) filesOfPage(p).forEach(f => out.add(f));
  for (const s of placed) if (links.has(shownMark(s.page))) out.add(s.src!);
  return out;
}
/** The notes that show one of these. */
export async function notesWith(files: string[]): Promise<Item[]> {
  const { by } = await whoShows(), ids = new Set(files.flatMap(f => [...by.get(f) ?? []]));
  return [...ids].flatMap(id => getItem(id) ?? []);
}
/** Everything that these notes show, also in windows. */
export async function filesOf(notes: string[]): Promise<Set<string>> {
  const all = await whoShows(), out = await inWindows(notes, all), set = new Set(notes);
  for (const [file, by] of all.by) for (const n of by) if (set.has(n)) { out.add(file); break; }
  return out;
}
