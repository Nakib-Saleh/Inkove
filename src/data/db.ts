// Everything is stored on the device, one record per folder, page and stroke. Saving a stroke
// writes only that stroke, so a full notebook saves as fast as an empty one.
import { openDB, type DBSchema, type IDBPDatabase, type IDBPTransaction } from 'idb';
import type { BoxRec, DocRec, FileRec, Item, PageRec, StickerRec, StoredRec, StrokeRec, TextRec, ThumbRec } from './types';
import { device, tick } from '../sync/clock';

/**
 * When each record was last changed, for syncing. `c` is the change's time, `d` marks a deleted
 * record and `p` one that still has to go to the cloud. Typed pages also count their versions on
 * each device in `v`, which tells whether one version already includes another.
 */
/**
 * What is known about a synced record. `c` is its latest change, and `w` (typed pages only) the
 * latest change to what the page says, so an editor can tell whether the saved page changed under it.
 */
export interface Meta { k: string; c: string; d?: 1; p?: 1; v?: Versions; f?: Fields; s?: Record<string, unknown>; w?: string }
/** For folders, notebooks and pages in the library: when each detail last changed, and what they were then (`s`). */
export type Fields = Record<string, string>;
export type Versions = Record<string, number>;
/** Earlier versions of a typed page that other devices also have, to merge changes made on two devices. */
export interface Base { id: string; list: { v: Versions; doc: DocRec['doc']; jots: DocRec['jots'] }[] }

interface Schema extends DBSchema {
  items: { key: string; value: Item };
  pages: { key: string; value: PageRec; indexes: { notebook: string } };
  strokes: { key: string; value: StrokeRec; indexes: { page: string; src: string } };
  /** Pictures and PDFs whose contents are in the database. `files.ts` tells where the others are. */
  files: { key: string; value: FileRec };
  stored: { key: string; value: StoredRec };
  thumbs: { key: string; value: ThumbRec };
  docs: { key: string; value: DocRec; indexes: { files: string } };
  texts: { key: string; value: TextRec };
  meta: { key: string; value: Meta; indexes: { pending: number } };
  bases: { key: string; value: Base };
  boxes: { key: string; value: BoxRec; indexes: { page: string; files: string } };
  stickers: { key: string; value: StickerRec };
}
export type Store = 'items' | 'pages' | 'strokes' | 'files' | 'stored' | 'thumbs' | 'docs' | 'texts' | 'meta' | 'bases' | 'boxes' | 'stickers';
export type Tx = IDBPTransaction<Schema, Store[], 'readwrite'>;
/** The kinds of records that are synced, and the short names used for them. */
export const SYNCED = { items: 'i', pages: 'p', strokes: 's', docs: 'd', boxes: 'b', stickers: 'k' } as const;
export type Synced = keyof typeof SYNCED;
export const isSynced = (store: string): store is Synced => store in SYNCED;

// The app's first name. Never change it: notes that are already saved would seem to disappear.
const NAME = 'interleaf';
let opened: Promise<IDBPDatabase<Schema>> | undefined;
/** What to do when another tab has a different version of the app open. */
export const otherTab = { mustClose: () => {}, isNewer: () => {} };
/** A newer version of the app in another tab has the notes now. This tab can neither read nor save until it is reloaded. */
export class Replaced extends Error {}
let replaced: Replaced | undefined;
export const database = () => replaced ? Promise.reject(replaced) : opened ??= openDB<Schema>(NAME, 7, {
  async upgrade(db, old, _, tx) {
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
    if (old < 6) {   // typed text on notebook pages, and stickers. Made before the next step, which looks at every store
      db.createObjectStore('boxes', { keyPath: 'id' }).createIndex('page', 'page');
      db.createObjectStore('stickers', { keyPath: 'id' });
    }
    if (old < 7) {   // big files outside of the database. The indexes find what shows a file, without looking at every stroke
      db.createObjectStore('stored', { keyPath: 'id' });
      tx.objectStore('strokes').createIndex('src', 'src');
      tx.objectStore('docs').createIndex('files', 'files', { multiEntry: true });
      tx.objectStore('boxes').createIndex('files', 'files', { multiEntry: true });
    }
    if (old < 5) {
      db.createObjectStore('meta', { keyPath: 'k' }).createIndex('pending', 'p');
      db.createObjectStore('bases', { keyPath: 'id' });
      // Everything already here is new to the other devices.
      if (old) for (const [store, short] of Object.entries(SYNCED) as [Synced, string][]) {
        const meta = tx.objectStore('meta');
        for (const key of await tx.objectStore(store).getAllKeys()) void meta.put({ k: `${short}/${key}`, c: tick(), p: 1, ...(store === 'docs' && { v: { [device]: 1 } }) });
      }
    }
  },
  blocked() { otherTab.mustClose(); },
  blocking(_, __, event) {
    (event.target as IDBDatabase).close();
    replaced = new Replaced('Inkove was updated in another tab. Reload this one to continue.');
    opened = undefined;
    otherTab.isNewer();
  },
  // Safari can close the database while the app is in the background. Open it again when needed.
  terminated() { opened = undefined; },
});

type Problem = (error: unknown) => void;
let onProblem: Problem = error => console.error(error);
/** Called whenever something could not be saved, so the app can say so. */
export const onSaveProblem = (f: Problem) => { onProblem = f; };

let unsaved = 0;
const idle: (() => void)[] = [];
/** Saves that have not made their transaction yet. */
const starting = new Set<Promise<void>>();
/** Safari loses the connection to its storage when the app was in the background a while. A new one works. */
const lost = (error: unknown) => error instanceof DOMException && (error.name === 'InvalidStateError' || error.name === 'UnknownError');
/** Reads with the connection, and once more with a new one when the old one was lost. */
export async function reading<T>(f: (db: IDBPDatabase<Schema>) => Promise<T>): Promise<T> {
  try { return await f(await database()); } catch (error) {
    if (!lost(error)) throw error;
    opened = undefined;
    return f(await database());
  }
}
const local = new Set<(keys: string[]) => void>();
/** The time just given to each record changed here, for a save that needs to know it. */
export const stamps = new Map<string, string>();
/** Runs `f` with the records changed on this device, once they are saved. */
export const onLocalChange = (f: (keys: string[]) => void) => { local.add(f); return () => { local.delete(f); }; };

/**
 * Notes the time of every change to a synced record, in the same transaction, so that the time
 * and the change are always saved together.
 */
function tracked(tx: Tx, changed: string[]): Tx {
  const meta = tx.objectStore('meta'), wrap = new Map<string, unknown>();
  const note = (store: Synced, key: string, gone: boolean, value?: Record<string, unknown>) => {
    const k = `${SYNCED[store]}/${key}`, c = tick();
    changed.push(k); stamps.set(k, c);
    if (store === 'items' && !gone && value) {
      // Each detail gets its own time, so a new name on one device and a change on another both stay.
      void meta.get(k).then(old => {
        const f: Fields = { ...old?.f }, was = old?.s ?? {};
        for (const [field, v] of Object.entries(value)) if (JSON.stringify(v) !== JSON.stringify(was[field])) f[field] = c;
        void meta.put({ k, c, p: 1, f, s: value });
      });
      return;
    }
    if (store !== 'docs') { void meta.put({ k, c, p: 1, ...(gone && { d: 1 as const }) }); return; }
    void meta.get(k).then(old => meta.put({ k, c, p: 1, ...(gone ? { d: 1 as const } : { v: { ...old?.v, [device]: (old?.v?.[device] ?? 0) + 1 }, w: c }) }));
  };
  return new Proxy(tx, {
    get(target, prop) {
      if (prop !== 'objectStore') { const v = Reflect.get(target, prop, target) as unknown; return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(target) : v; }
      return (name: Store) => {
        const store = target.objectStore(name);
        if (!isSynced(name)) return store;
        let w = wrap.get(name);
        if (!w) wrap.set(name, w = new Proxy(store, {
          get(s, p) {
            if (p === 'put') return (value: { id: string }) => { note(name, value.id, false, value); return s.put(value as never); };
            if (p === 'delete') return (key: string) => { note(name, key, true); return s.delete(key); };
            const v = Reflect.get(s, p, s) as unknown;
            return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(s) : v;
          },
        }));
        return w;
      };
    },
  });
}

/**
 * Runs all changes in `work` together: either every one is saved or none. `raw` is for changes
 * that came from another device, which keep their own times.
 */
export async function save(stores: Store[], work: (tx: Tx) => void, raw = false): Promise<boolean> {
  unsaved++;
  let begin = () => {};
  const begun: Promise<void> = new Promise(r => { begin = () => { starting.delete(begun); r(); }; });
  starting.add(begun);
  const track = !raw && stores.some(isSynced), changed: string[] = [];
  try {
    for (let attempt = 0; ; attempt++) {
      try {
        const tx = (await database()).transaction(track ? [...new Set([...stores, 'meta' as const])] : stores, 'readwrite') as Tx;
        begin();
        // Single writes can reject on their own; `done` reports the same failure once.
        tx.done.catch(() => {});
        changed.length = 0;
        try { work(track ? tracked(tx, changed) : tx); } catch (error) { tx.abort(); throw error; }
        await tx.done;
        if (changed.length) { const keys = [...new Set(changed)]; local.forEach(f => f(keys)); }
        return true;
      } catch (error) {
        if (!lost(error) || attempt) throw error;
        opened = undefined;   // the connection had gone away: try once more with a new one
      }
    }
  } catch (error) {
    onProblem(error);
    return false;
  } finally {
    begin();
    if (!--unsaved) idle.splice(0).forEach(f => f());
  }
}
/** Typed pages save a moment after the last key. These write down what is still waiting. */
export const waiting = new Set<() => void>();
/** Resolves once everything that was waiting to be saved is saved. For a backup, or before leaving for another site. */
export const saved = () => { waiting.forEach(f => f()); return unsaved ? new Promise<void>(r => idle.push(r)) : Promise.resolve(); };
/**
 * Resolves once every save asked for so far has begun. Storage keeps changes in the order they were begun, so what is
 * read after this includes them. It does not wait for them to end: a long one, such as changes from another device,
 * holds up only what it changes, and opening a page never waits for it.
 */
export const queued = () => { waiting.forEach(f => f()); return starting.size ? Promise.all([...starting]).then(() => {}) : Promise.resolve(); };

export const pagesOf = (notebook: string) => reading(async db => (await db.getAllFromIndex('pages', 'notebook', notebook)).sort((a, b) => a.order - b.order));
export const strokesOf = (page: string) => reading(async db => (await db.getAllFromIndex('strokes', 'page', page)).sort((a, b) => a.order - b.order));
/** The typed text on a notebook page. */
export const boxesOf = (page: string) => reading(async db => (await db.getAllFromIndex('boxes', 'page', page)).sort((a, b) => a.order - b.order));
/** The typed text on all these pages. */
export const boxesOn = (pages: string[]) => reading(async db => { const index = db.transaction('boxes').store.index('page'); return (await Promise.all(pages.map(p => index.getAll(p)))).flat(); });

/** The stored files that a record shows, so that they are kept, synced and backed up with it. */
export const filesOfPage = (p: PageRec) => [p.slide?.file, p.paper.file].filter(f => !!f) as string[];
/** The picture on top of a typed page, when it has one of its own. */
export const coverFile = (i: { cover?: string | null }) => typeof i.cover === 'string' && i.cover.startsWith('file:') ? [i.cover.slice(5)] : [];
export const filesOfStrokes = (list: StrokeRec[]) => list.flatMap(s => s.src ? [s.src] : []);
