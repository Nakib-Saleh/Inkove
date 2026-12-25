// A change to a page of a notebook that was made on a typed page: written in a window, or a page that was made for one.
//
// It is a step in the typed page's own history, so that undo takes back typing, handwriting on the page and writing in windows
// in the order they were done. The step changes nothing in the text. The strokes are kept by the notebook, and saved by it: the
// editor calls `perform` for every such step that was made, undone or redone here. The step goes by the ids of the strokes. So
// when the notebook was opened in between and the same thing was undone there, it finds nothing left to do, and undo goes on
// with the thing before it. It never goes to another device: strokes and pages have their own way there.
import type { Node } from 'prosemirror-model';
import type { Transaction } from 'prosemirror-state';
import { Step, StepMap, StepResult } from 'prosemirror-transform';
import { database, queued } from '../data/db';
import { getItem } from '../data/library';
import { Notebook } from '../data/notebook';
import { putPage, takePage, type Made } from '../data/own-notebook';
import type { StrokeRec } from '../data/types';

export interface BookChange { book: string; page: string; key: string; removed: StrokeRec[]; added: StrokeRec[]; made?: Made; back?: boolean }
export class BookStep extends Step {
  constructor(readonly change: BookChange) { super(); }
  apply(doc: Node) { return StepResult.ok(doc); }
  getMap() { return StepMap.empty; }
  invert() { return new BookStep({ ...this.change, back: !this.change.back }); }
  map() { return this; }
  toJSON() { return { stepType: 'book' }; }
  static fromJSON() { return new BookStep({ book: '', page: '', key: '', removed: [], added: [] }); }
}
Step.jsonID('book', BookStep);

/** Set on a transaction whose changes to notebooks are made and saved already. */
export const DONE = 'book-done';
export const booksIn = (tr: Transaction) => tr.steps.filter(s => s instanceof BookStep);
/** Whether a transaction changes only notebooks, and nothing on the page. */
export const onlyBooks = (tr: Transaction) => tr.steps.length > 0 && tr.steps.every(s => s instanceof BookStep);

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
