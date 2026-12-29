// Pictures and PDFs on this device. The contents of each are a file of its own in the browser's private folder: Safari's
// database never gives back the space of what is deleted from it, and a file of its own can be read in pieces. The database
// knows its name, type and size, and a file that the database doesn't know is not there yet, or not any more. Where private
// files don't work, and for files from before there were any, the contents are in the database.
import { coverFile, database, filesOfPage, filesOfStrokes, reading, save, type Store, type Tx } from './db';
import { idFor, type FileRec, type NewFile, type StoredRec } from './types';

let folder: Promise<FileSystemDirectoryHandle> | undefined;
/** The private folder. Fails where the browser has none, as in a private window. */
export const privateFolder = () => folder ??= (async () => (await navigator.storage.getDirectory()).getDirectoryHandle('files', { create: true }))();
/** The contents of a file of its own, read only when they are needed. Null when they can't be found. */
async function own(id: string): Promise<File | null> {
  for (let again = false; ; again = true) {
    try { return await (await (await privateFolder()).getFileHandle(id)).getFile(); } catch {
      folder = undefined;   // Safari can lose hold of it while the app is in the background, as it can of the database
      if (again) return null;
    }
  }
}

export interface Stored extends Omit<StoredRec, 'came'> { blob: () => Blob; bytes: () => Promise<ArrayBuffer> }
/** Files that the database knows, but whose contents could not be read. They count as missing, so that they come again from another device. */
const unreadable = new Set<string>();
/** A stored picture or PDF. Null when it is not on this device. */
export async function storedFile(id: string): Promise<Stored | null> {
  const [rec, old] = await reading(async db => {
    const tx = db.transaction(['stored', 'files']), rec = await tx.objectStore('stored').get(id);
    return [rec, rec?.at === 'own' ? undefined : await tx.objectStore('files').get(id)] as const;
  });
  if (old) {
    const { data, ...about } = old;
    return { ...about, size: data.byteLength, at: 'db', blob: () => new Blob([data], { type: old.type }), bytes: () => Promise.resolve(data) };
  }
  const f = rec && await own(id);
  if (!f || f.size !== rec.size) { if (rec) unreadable.add(id); return null; }
  unreadable.delete(id);
  return { ...rec, blob: () => f.slice(0, f.size, rec.type), bytes: () => f.arrayBuffer() };
}
/** The ids of all pictures and PDFs on this device. */
export const filesHere = () => reading(async db => {
  const tx = db.transaction(['stored', 'files']);
  return new Set((await Promise.all([tx.objectStore('stored').getAllKeys(), tx.objectStore('files').getAllKeys()])).flat().filter(id => !unreadable.has(id)));
});

/** The id for a file, made from its contents. A big one is never in memory as a whole. */
export const idOf = async (data: Blob) => data.size < 32 << 20 ? idFor(await data.arrayBuffer()) : import('./keeper').then(k => k.idOf(data)).catch(async () => idFor(await data.arrayBuffer()));

/** Contents are only taken away while nothing is being stored, or a file could go that was just asked to stay. */
const hold = <T>(mode: 'shared' | 'exclusive', work: () => Promise<T>): Promise<T> => navigator.locks ? navigator.locks.request('inkove-files', { mode }, work) as Promise<T> : work();
/** Saves what the database has to know about files whose contents are written. */
export const storing = (work: (tx: Tx) => void) => hold('shared', () => save(['stored', 'files'], work));
/** Saves pictures and PDFs together with the notes that show them, which `work` writes: either all of it, or nothing. */
export const saveWith = (files: NewFile[], stores: Store[] = [], work: (tx: Tx) => void = () => {}): Promise<boolean> => !files.length ? stores.length ? save(stores, work) : Promise.resolve(true) : hold('shared', async () => {
  const recs: [StoredRec, FileRec | null][] = [];
  for (const { data, ...about } of files) {
    const size = data instanceof Blob ? data.size : data.byteLength;
    const alone = await privateFolder().then(() => import('./keeper')).then(k => k.put(about.id, data)).catch(() => false);
    recs.push([{ ...about, size, at: alone ? 'own' : 'db', came: Date.now() }, alone ? null : { ...about, data: data instanceof Blob ? await data.arrayBuffer() : data }]);
  }
  return save([...new Set<Store>([...stores, 'stored', 'files'])], tx => { for (const [rec, contents] of recs) putFile(tx, rec, contents); work(tx); });
});
/** `contents` is set when they have to be in the database. */
export function putFile(tx: Tx, rec: StoredRec, contents: FileRec | null) {
  unreadable.delete(rec.id);
  void tx.objectStore('stored').put(rec);
  if (contents) void tx.objectStore('files').put(contents); else void tx.objectStore('files').delete(rec.id);
}
/** Forgets files, in the same step as what `tx` changes. Their contents go afterwards, with `cleared`. */
export function forgetFile(tx: Tx, id: string) { void tx.objectStore('stored').delete(id); void tx.objectStore('files').delete(id); }
/** Takes away the contents of these files, unless the database knows them again by now. */
export const cleared = (ids: string[]) => ids.length ? hold('exclusive', async () => {
  const d = await privateFolder().catch(() => null), known = new Set(await (await database()).getAllKeys('stored'));
  for (const id of ids) if (!known.has(id)) await d?.removeEntry(id).catch(() => {});   // it was in the database
}) : Promise.resolve();

/** Every picture and PDF that something here shows. */
export async function usedFiles(tx?: Tx): Promise<Set<string>> {
  const t = tx ?? (await database()).transaction(['pages', 'boxes', 'stickers', 'docs', 'items', 'strokes']) as unknown as Tx, out = new Set<string>();
  for (const p of await t.objectStore('pages').getAll()) filesOfPage(p).forEach(f => out.add(f));
  for (const s of await t.objectStore('stickers').getAll()) filesOfStrokes(s.strokes).forEach(f => out.add(f));
  for (const i of await t.objectStore('items').getAll()) coverFile(i).forEach(f => out.add(f));
  for (const index of [t.objectStore('strokes').index('src'), t.objectStore('boxes').index('files'), t.objectStore('docs').index('files')])
    for (let at = await index.openKeyCursor(null, 'nextunique'); at; at = await at.continue()) out.add(at.key);
  return out;
}
