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
import type { BookChange } from '../data/book-change';

export { perform } from '../data/book-change';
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
