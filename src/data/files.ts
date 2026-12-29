// Pictures and PDFs on this device. The contents of each are a file of its own in the browser's private folder: Safari's
// database never gives back the space of what is deleted from it, and a file of its own can be read in pieces. The database
// knows its name, type and size, and a file that the database doesn't know is not there yet, or not any more. Where private
// files don't work, and for files from before there were any, the contents are in the database.
import { penPause } from '../ink/pen';
import { checkSpace, tellMoved } from './coming';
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

export interface Stored { id: string; name: string; type?: string; password?: string; size: number; at: 'own' | 'db'; /** When it came here, if another device gave it. */ got?: number; blob: () => Blob; bytes: () => Promise<ArrayBuffer> }
/** Files that the database knows, but whose contents could not be read. They count as missing, so that they come again from another device. */
const unreadable = new Set<string>();
/** A stored picture or PDF. Null when it is not on this device. */
export async function storedFile(id: string): Promise<Stored | null> {
  const [rec, old] = await reading(async db => {
    const tx = db.transaction(['stored', 'files']), rec = await tx.objectStore('stored').get(id);
    return [rec, rec && rec.at !== 'db' ? undefined : await tx.objectStore('files').get(id)] as const;
  });
  if (old) {
    const { data, ...about } = old;
    return { ...about, size: data.byteLength, at: 'db', got: rec?.got && rec.came, blob: () => new Blob([data], { type: old.type }), bytes: () => Promise.resolve(data) };
  }
  if (!rec || rec.at === 'away') return null;
  const f = await own(id);
  if (f?.size !== rec.size) { unreadable.add(id); return null; }
  unreadable.delete(id);
  return { id, name: rec.name, type: rec.type, password: rec.password, size: rec.size, at: 'own', got: rec.got && rec.came, blob: () => f.slice(0, f.size, rec.type), bytes: () => f.arrayBuffer() };
}
/** What is known about pictures and PDFs: those on this device, and those that are away. */
export const knownFiles = () => reading(async db => {
  const tx = db.transaction(['stored', 'files']), [recs, old] = await Promise.all([tx.objectStore('stored').getAll(), tx.objectStore('files').getAllKeys()]);
  return { recs, here: new Set([...recs.flatMap(r => r.at === 'away' ? [] : r.id), ...old].filter(id => !unreadable.has(id))) };
});
/** The ids of all pictures and PDFs on this device. */
export const filesHere = async () => (await knownFiles()).here;

/** When files were last shown by something open in this tab. */
export const lately = new Map<string, number>();
const toNote = new Set<string>();
let noting = 0;
/** Something that is open shows this file. It is noted now and then, so that what was not opened for the longest time is known. Cheap: drawing calls it all the time. */
export function used(id: string) {
  const now = Date.now();
  if (now - (lately.get(id) ?? 0) < 60_000) return;
  lately.set(id, now); toNote.add(id);
  noting ||= setTimeout(() => void penPause(600).then(() => { const ids = [...toNote]; noting = 0; toNote.clear(); return noteUsed(ids); }), 4000) as unknown as number;
}
/** One that was taken off this device by hand stays marked while it is still here, also when it is shown: it leaves as soon as it can. `back`: it was opened after it left, so it may be here again. */
export const noteUsed = (ids: string[], back = false) => save(['stored'], tx => {
  const all = tx.objectStore('stored'), now = Date.now();
  for (const id of ids) void all.get(id).then(r => { if (r && (r.off ? back : now - (r.shown ?? 0) > 5 * 60_000)) { const { off: _, ...rest } = r; void all.put({ ...rest, shown: now }); } });
}, true);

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
  return save([...new Set<Store>([...stores, 'stored', 'files'])], tx => { for (const [rec, contents] of recs) putFile(tx, rec, contents, true); work(tx); });
}).then(ok => { if (ok) { tellMoved(files.map(f => f.id)); checkSpace(); } return ok; });
/** `contents` is set when they have to be in the database. `added`: someone put it here, so it is wanted here, also when it was taken off this device before. */
export function putFile(tx: Tx, rec: StoredRec, contents: FileRec | null, added = false) {
  const all = tx.objectStore('stored');
  unreadable.delete(rec.id);
  void all.get(rec.id).then(old => { void all.put({ ...rec, ...(old?.shown && { shown: old.shown }), ...(old?.off && !added && { off: true }) }); });
  if (contents) void tx.objectStore('files').put(contents); else void tx.objectStore('files').delete(rec.id);
}
/** Forgets files, in the same step as what `tx` changes. Their contents go afterwards, with `cleared`. */
export function forgetFile(tx: Tx, id: string) { void tx.objectStore('stored').delete(id); void tx.objectStore('files').delete(id); }
/** Takes away the contents of these files, unless the database knows them again by now. */
export const cleared = (ids: string[]) => ids.length ? hold('exclusive', async () => {
  const d = await privateFolder().catch(() => null), known = new Set((await (await database()).getAll('stored')).flatMap(r => r.at === 'own' ? r.id : []));
  for (const id of ids) if (!known.has(id)) await d?.removeEntry(id).catch(() => {});   // it was in the database
}) : Promise.resolve();
/**
 * Takes the contents of a file off this device. What is known about it stays, so that it can come back. Only `sync/space.ts`
 * may call it, once Drive has said that it has the same file. False when it was stored again or opened after `since`.
 */
export const leave = (id: string, since: number) => hold('exclusive', async () => {
  let ok = false;
  await save(['stored', 'files'], tx => {
    const all = tx.objectStore('stored');
    void all.get(id).then(r => {
      if (!r || r.at === 'away' || r.came > since || (r.shown ?? 0) > since || (lately.get(id) ?? 0) > since) return;
      ok = true;
      void all.put({ ...r, at: 'away', came: Date.now() }); void tx.objectStore('files').delete(id);
    });
  });
  if (ok) await privateFolder().then(d => d.removeEntry(id)).catch(() => {});   // it was in the database
  return ok;
});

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
