// The notebook that belongs to a typed page. It is an ordinary notebook that is inside the page, made with its first page.
// It has the name of the page, and follows it for as long as nobody gives it another one (see `rename` in library.ts).
import { queued } from './db';
import { addNotebook, allItems, childrenOf, destroy, getItem, lastPaper, lastSize } from './library';
import { Notebook } from './notebook';
import { A4, newId, type Item, type PageRec, type StrokeRec } from './types';

/** The first notebook in a page is its own. */
export const ownBook = (page: string) => childrenOf(allItems(), page).find(i => i.kind === 'notebook');

/** A page that was made for a window. `item` is there when its notebook was made with it. */
export interface Made { page: PageRec; item?: Item }

/** Adds a page at the end of the page's own notebook, and makes that notebook when there is none. */
export async function makePage(owner: string, strokes: StrokeRec[] = [], shape: Partial<PageRec> = {}): Promise<Made | null> {
  await queued();
  const own = ownBook(owner), id = newId();
  if (!own) {
    const paper = lastPaper(), size = lastSize() ?? A4, page: PageRec = { id, notebook: '', order: 1, w: size.w, h: size.h, paper, ...shape };
    const item = await addNotebook(getItem(owner)?.title ?? '', owner, paper, (tx, book) => {
      page.notebook = book;
      void tx.objectStore('pages').put(page);
      for (const s of strokes) void tx.objectStore('strokes').put({ ...s, page: id });
    });
    return item && { page, item };
  }
  const doc = await Notebook.open(own.id), size = own.size ?? A4, page: PageRec = { id, notebook: own.id, order: doc.end, w: size.w, h: size.h, paper: doc.paper, ...shape };
  doc.add(page, strokes.map(s => ({ ...s, page: id })));
  doc.close();
  return { page };
}
/** Puts such a page back after it was taken away by undo. */
export async function putPage({ page, item }: Made, strokes: StrokeRec[]) {
  await queued();
  if (item && !getItem(item.id)) await addNotebook(item.title, item.parent, item.paper!, tx => { void tx.objectStore('pages').put(page); for (const s of strokes) void tx.objectStore('strokes').put(s); }, item.id);
  if (!getItem(page.notebook)) return;
  const doc = await Notebook.open(page.notebook);
  doc.add(page, strokes);
  doc.close();
}
/** Takes such a page away. What was written on it since then stays, on its page. A notebook that was made for it and has nothing else goes too. */
export async function takePage({ page, item }: Made, strokes: StrokeRec[]) {
  await queued();
  if (!getItem(page.notebook)) return;
  const doc = await Notebook.open(page.notebook);
  await doc.take(page.id, strokes);
  const bare = item && doc.pages.length === 1 && doc.pages[0].id === page.id && !(await doc.load(page.id)).length && !doc.typed(page.id).length;
  doc.close();
  await queued();
  if (bare && getItem(item.id)?.title === item.title) await destroy([item.id]);
}
