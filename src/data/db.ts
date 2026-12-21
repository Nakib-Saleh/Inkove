// Everything is stored on the device, one record per folder, page and stroke. Saving a stroke
// writes only that stroke, so a full notebook saves as fast as an empty one.
import { openDB, type DBSchema, type IDBPDatabase, type IDBPTransaction } from 'idb';
import type { DocRec, FileRec, Item, PageRec, StrokeRec, TextRec, ThumbRec } from './types';

interface Schema extends DBSchema {
  items: { key: string; value: Item };
  pages: { key: string; value: PageRec; indexes: { notebook: string } };
  strokes: { key: string; value: StrokeRec; indexes: { page: string } };
  files: { key: string; value: FileRec };
  thumbs: { key: string; value: ThumbRec };
  docs: { key: string; value: DocRec };
  texts: { key: string; value: TextRec };
}
type Store = 'items' | 'pages' | 'strokes' | 'files' | 'thumbs' | 'docs' | 'texts';
export type Tx = IDBPTransaction<Schema, Store[], 'readwrite'>;

// The app's first name. Never change it: notes that are already saved would seem to disappear.
const NAME = 'interleaf';
let opened: Promise<IDBPDatabase<Schema>> | undefined;
/** What to do when another tab has a different version of the app open. */
export const otherTab = { mustClose: () => {}, isNewer: () => {} };
export const database = () => opened ??= openDB<Schema>(NAME, 4, {
  upgrade(db, old) {
    if (old < 1) {
      db.createObjectStore('items', { keyPath: 'id' });
      db.createObjectStore('pages', { keyPath: 'id' }).createIndex('notebook', 'notebook');
      db.createObjectStore('strokes', { keyPath: 'id' }).createIndex('page', 'page');
    }
    if (old < 2) {
      db.createObjectStore('files', { keyPath: 'id' });
      db.createObjectStore('thumbs', { keyPath: 'id' });
    }
    if (old < 3) {
      db.createObjectStore('docs', { keyPath: 'id' });
      db.createObjectStore('texts', { keyPath: 'id' });
    }
    // 4 only added handwriting to typed pages. The number keeps older versions of the app from opening them, since they would lose it.
  },
  blocked() { otherTab.mustClose(); },
  blocking(_, __, event) { (event.target as IDBDatabase).close(); otherTab.isNewer(); },
  // Safari can close the database while the app is in the background. Open it again when needed.
  terminated() { opened = undefined; },
});

type Problem = (error: unknown) => void;
let onProblem: Problem = error => console.error(error);
/** Called whenever something could not be saved, so the app can say so. */
export const onSaveProblem = (f: Problem) => { onProblem = f; };

let unsaved = 0;
const idle: (() => void)[] = [];
/** Runs all changes in `work` together: either every one is saved or none. */
export async function save(stores: Store[], work: (tx: Tx) => void): Promise<boolean> {
  unsaved++;
  try {
    for (let attempt = 0; ; attempt++) {
      try {
        const tx = (await database()).transaction(stores, 'readwrite') as Tx;
        // Single writes can reject on their own; `done` reports the same failure once.
        tx.done.catch(() => {});
        try { work(tx); } catch (error) { tx.abort(); throw error; }
        await tx.done;
        return true;
      } catch (error) {
        const closed = error instanceof DOMException && error.name === 'InvalidStateError';
        if (!closed || attempt) throw error;
        opened = undefined;   // the connection had gone away: try once more with a new one
      }
    }
  } catch (error) {
    onProblem(error);
    return false;
  } finally {
    if (!--unsaved) idle.splice(0).forEach(f => f());
  }
}
/** Typed pages save a moment after the last key. These write down what is still waiting. */
export const waiting = new Set<() => void>();
/** Resolves once everything that was waiting to be saved is saved. */
export const saved = () => { waiting.forEach(f => f()); return unsaved ? new Promise<void>(r => idle.push(r)) : Promise.resolve(); };

export const pagesOf = async (notebook: string) =>
  (await (await database()).getAllFromIndex('pages', 'notebook', notebook)).sort((a, b) => a.order - b.order);
export const strokesOf = async (page: string) =>
  (await (await database()).getAllFromIndex('strokes', 'page', page)).sort((a, b) => a.order - b.order);
