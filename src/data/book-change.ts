// A change to a page of a notebook that was made somewhere else: in a window on a typed page, or on a whiteboard that shows the page.
// It goes by the ids of the strokes. So when the notebook was opened in between and the same thing was undone there, it finds
// nothing left to do.
import { database, queued } from './db';
import { getItem } from './library';
import { Notebook } from './notebook';
import { putPage, takePage, type Made } from './own-notebook';
import type { StrokeRec } from './types';

export interface BookChange { book: string; page: string; key: string; removed: StrokeRec[]; added: StrokeRec[]; made?: Made; back?: boolean }

let queue: Promise<unknown> = Promise.resolve();
const later = (f: () => Promise<unknown>) => { queue = queue.then(f).catch((error: unknown) => console.error(error)); };
/** Makes the change. False when there was nothing left to do. */
export function perform({ book, page, key, removed, added, made, back }: BookChange): boolean {
  if (made) { later(() => back ? takePage(made, added) : putPage(made, added)); return true; }
  const doc = Notebook.holding(page);
  if (doc) return doc.outside(page, removed, added, key, back);
  later(async () => {   // no window shows it any more, or its page moved to a notebook that isn't open
    await queued();
    const home = (await (await database()).get('pages', page))?.notebook ?? book;
    if (!getItem(home)) return;
    const there = await Notebook.open(home);
    await there.load(page); there.outside(page, removed, added, key, back);
    there.close();
  });
  return true;
}
