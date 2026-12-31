// Which pictures and PDFs this device holds.
//
// Notes, handwriting and small copies of pictures are on every device. The files themselves can take more room than a device
// has to spare. So it can have a limit: then those that were of no use here for the longest time stay in Google Drive, and come
// back when something that shows them is opened. Some notes can always keep theirs, and others can give theirs up at once.
//
// Nothing leaves unless Drive has just said that it has the same file, complete. Without Drive nothing leaves.
import { checkSpace, dropFiles, tellHeld, tellMoved, type Held } from '../data/coming';
import { BORROWING } from '../data/borrow';
import { database, save } from '../data/db';
import { cleared, forgetFile, knownFiles, lately, leave, privateFolder, storing, usedFiles } from '../data/files';
import { allItems, getItem, inTrash, trail } from '../data/library';
import { keepHere, keptHere, roomHere, setRoom } from '../data/room';
import { inWindows, whoShows } from '../data/shows';
import { SMALL, smallOf } from '../data/small';
import { allLinks } from '../folders/state';
import { penPause } from '../ink/pen';
import { isOpen } from '../ui/here';
import type { CloudSync } from './cloud';
import type { Fetcher } from './files';

const DAY = 864e5, WEEK = 7 * DAY;
/** What was shown this short a time ago is still being used. */
const IN_USE = 10 * 60_000;

/** What decides whether a picture or PDF stays on this device. */
export interface Candidate {
  id: string; here: boolean;
  /** 0 when it is not known: it was never here, and Drive doesn't have it yet. */
  size: number;
  /** When something that was open here showed it last, and when a note that shows it was last changed on any device. Both 0 when only notes in the trash show it. */
  shown: number; changed: number;
  /** It stays whatever the limit is: a note that shows it always keeps it or is open now, it was just used, or it is too small to matter. */
  stays: boolean;
  /** Someone took it off this device. It comes back when it is opened. */
  off: boolean;
  /** Drive has it too, as far as is known. */
  safe: boolean;
}
/** Something new from another device counts as opened a week ago: it goes before what was not opened for longer, but not before what is being worked with. */
const worth = (f: Candidate) => Math.max(f.shown, f.changed - WEEK);
/** It can't leave now, so its room is taken. */
const firm = (f: Candidate) => f.stays || (f.here && !f.safe && !f.off);

/** What to get, the most wanted first, and what leaves, for a device where pictures and PDFs may take `room` bytes. Null: as much as they need. */
export function decide(files: readonly Candidate[], room: number | null): { get: string[]; leave: string[] } {
  const order = [...files].sort((a, b) => Number(firm(b)) - Number(firm(a)) || worth(b) - worth(a) || a.size - b.size || (a.id < b.id ? -1 : 1)), get: string[] = [], gone: string[] = [], spare: Candidate[] = [];
  let planned = 0, here = 0;
  for (const f of order) {
    if (f.here) here += f.size;
    else if (!f.size && room !== null) continue;   // it could be huge, and can't leave again before Drive has it. It comes when it is opened, or once Drive knows it
    if (f.off && !f.stays) { if (f.here && f.safe) { gone.push(f.id); here -= f.size; } }
    else if (firm(f) || room === null || planned + f.size <= room) { planned += f.size; if (!f.here) get.push(f.id); }
    else if (f.here) spare.push(f);
  }
  // Only as much leaves as has to, and first what was of no use for the longest time.
  for (let f; room !== null && here > room && (f = spare.pop());) { gone.push(f.id); here -= f.size; }
  return { get, leave: gone };
}

/* ---------- looking ---------- */
export interface Entry extends Candidate { name: string; /** The notes that show it. */ notes: string[]; /** A note that shows it always keeps it here. */ kept: boolean }
type Drive = Pick<CloudSync, 'sizeOf' | 'safe'>;

/** Whether a note always keeps its pictures and PDFs here: it was chosen for that, or something it is inside, or it is in a folder that is linked to one on this computer. */
async function keeping() {
  const all = keptHere(), known = new Map<string, boolean>();
  if (localStorage.getItem('folders')) for (const l of await allLinks().catch(() => [])) all.add(l.id);
  return (note: string) => {
    let is = known.get(note);
    if (is === undefined) { const i = all.size ? getItem(note) : undefined; known.set(note, is = !!i && [i, ...trail(i)].some(x => all.has(x.id))); }
    return is;
  };
}

/** Every picture and PDF that something here shows. `drive` knows the size of those that were never here. */
export async function survey(drive: Drive | null = null): Promise<Entry[]> {
  const [shows, keeps] = await Promise.all([whoShows(), keeping()]);
  // A page that always keeps its pictures also keeps what its windows onto notebooks show.
  const windows = await inWindows(allItems().flatMap(i => (i.kind === 'page' || i.board) && keeps(i.id) ? i.id : []), shows), { recs, here } = await knownFiles(), known = new Map(recs.map(r => [r.id, r])), now = Date.now();
  return [...shows.by].map(([id, set]) => {
    const r = known.get(id), notes = [...set], live = notes.flatMap(n => { const i = getItem(n); return i && !inTrash(i) ? [i] : []; }), size = r?.size || drive?.sizeOf(id) || 0;
    const shown = r?.off || !live.length ? 0 : Math.max(r?.shown ?? 0, lately.get(id) ?? 0), kept = shows.stickers.has(id) || windows.has(id) || notes.some(keeps), is = here.has(id), came = is && !r?.off ? r?.came ?? 0 : 0;
    return {
      id, name: r?.name ?? '', notes, size, here: is, shown, changed: Math.max(0, ...live.map(i => i.updated)), kept,
      stays: kept || (size > 0 && size < SMALL) || now - Math.max(shown, came) < IN_USE || notes.some(n => isOpen(n)), off: !!r?.off, safe: !!drive?.safe(id, size),
    };
  });
}
/** Files from before there were notes about them. Each has to be read once to know its size. */
export async function adopt(most = Infinity) {
  const db = await database(), known = new Set(await db.getAllKeys('stored'));
  for (const id of (await db.getAllKeys('files')).filter(k => !known.has(k)).slice(0, most)) {
    await penPause(500, 20_000);
    const f = await db.get('files', id);
    // Only what is known here: older versions of the app also kept what newer ones say about a file in Drive.
    if (f) await storing(tx => { const all = tx.objectStore('stored'), { name, type, password, data } = f; void all.get(id).then(r => { if (!r) void all.put({ id, name, ...(type && { type }), ...(password && { password }), size: data.byteLength, at: 'db', came: 0 }); }); });   // it came long ago
  }
}
/** Small ones are left out, as they are always here. */
function heldByNotes(all: Entry[]) {
  const out = new Map<string, [number, number]>();
  for (const f of all) if (!f.size || f.size >= SMALL) for (const n of f.notes) { let h = out.get(n); if (!h) out.set(n, h = [0, 0]); h[f.here ? 0 : 1] += Math.max(1, f.size); }
  return out as Map<string, Held>;
}

/* ---------- doing ---------- */
/** Something should leave but could not yet, or there is more to do after the next look at Drive. */
export let unsettled = true;
let busy: Promise<void> | null = null, more = false, swept = false;
/** Gets what this device should hold, and lets go of what it should not. */
export function tidy(cloud: CloudSync | null, files: Fetcher): Promise<void> {
  if (busy) { more = true; return busy; }
  return busy = (async () => { do { more = false; await once(cloud, files); } while (more); })().finally(() => { busy = null; });
}
async function once(cloud: CloudSync | null, files: Fetcher) {
  await penPause(400, 10_000);
  const room = roomHere();
  await adopt(room === null ? 3 : Infinity);
  const all = await survey(cloud), byId = new Map(all.map(f => [f.id, f])), { get, leave } = decide(all, room);
  files.only(get);
  tellHeld(heldByNotes(all));
  unsettled = true;   // until all of this is done
  await note(all);
  if (!swept) { swept = true; await sweep(new Set(byId.keys())); }
  if (cloud) try {
    // Someone who takes notes off this device waits for it. Drive may have got them since the last look, so it is asked about those too.
    const going = [...leave.map(id => byId.get(id)!), ...all.filter(f => cloud.known && f.off && f.here && !f.stays && !f.safe)];
    if (going.length && !await borrowed()) { await letGo(going, cloud); tellHeld(heldByNotes(all)); }
    await smallCopies(all, cloud);
    await cloud.sayRoom(room === null && all.every(f => f.here || !f.off) ? 'all' : String(room ?? 'most'));
  } catch (error) { console.warn('The space on this device is looked at again after the next sync:', error); return; }   // without internet, for example
  const here = all.reduce((n, f) => n + (f.here ? f.size : 0), 0);
  unsettled = copiesLeft || !!cloud && !cloud.known || all.some(f => f.here && !f.kept && (f.off || (room !== null && here > room && f.size >= SMALL)));
}
/** Notes what is known about files that were never here, also for when there is no internet. What was taken off this device is wanted again once a note always keeps it. */
async function note(all: Entry[]) {
  const known = new Set(await (await database()).getAllKeys('stored')), fresh = all.filter(f => !f.here && f.size && !known.has(f.id)), back = all.filter(f => f.off && f.kept);
  if (fresh.length || back.length) await save(['stored'], tx => {
    const s = tx.objectStore('stored');
    for (const f of fresh) void s.put({ id: f.id, name: 'File', size: f.size, at: 'away', came: Date.now() });
    for (const f of back) void s.get(f.id).then(r => { if (r) { const { off: _, ...rest } = r; void s.put(rest); } });
  }, true);
}
async function letGo(list: Entry[], cloud: CloudSync) {
  const since = Date.now(), safe = await cloud.holds(list);
  let gone: string[] = [];
  const tell = () => { if (gone.length) tellMoved(gone); gone = []; };
  for (const f of list) if (safe.has(f.id)) {
    await penPause(400, 20_000);
    await smallOf(f.id).catch(() => null);   // it shows until the file is back
    if (await leave(f.id, since)) { f.here = false; gone.push(f.id); }
    if (gone.length > 9) tell();
  }
  tell();
}
/** While a backup or an export needs files, nothing leaves. */
const borrowed = async () => !!(await navigator.locks?.query().catch(() => null))?.held?.some(l => l.name === BORROWING);

/** Small copies: this device gets those of what is not here, and gives Drive those that it doesn't have, as from before there were any. */
const looked = new Set<string>();
let copiesLeft = false;
async function smallCopies(all: Entry[], cloud: CloudSync) {
  const db = await database(), came: string[] = [];
  let given = 0;
  copiesLeft = false;
  for (const f of all) if (f.size >= SMALL && !looked.has(f.id)) try {
    if (f.here) {
      if (!f.safe) continue;   // it goes up together with the file
      if (given === 5) { copiesLeft = true; break; }
      looked.add(f.id);
      if (await cloud.addCopy(f.id)) given++;
    } else if (cloud.hasCopy(f.id)) {
      looked.add(f.id);
      if (await db.getKey('thumbs', f.id) || await db.getKey('thumbs', `${f.id}:1`)) continue;
      const copy = await cloud.copyOf(f.id);
      if (copy) { await db.put('thumbs', copy); came.push(f.id); }
    }
  } catch (error) { console.warn('A small copy did not come across:', error); break; }
  if (came.length) tellMoved(came);
}

/** Once each time the app is open: files that no note shows any more, since notes can be deleted on another device, and what was left when the app was closed while it stored a file. */
async function sweep(shown: Set<string>) {
  const old = (t: number) => Date.now() - t > DAY, recs = await (await database()).getAll('stored'), stale = recs.flatMap(r => !shown.has(r.id) && old(r.came) ? r.id : []), gone: string[] = [];
  if (stale.length) await save(['pages', 'boxes', 'stickers', 'docs', 'items', 'strokes', 'files', 'stored', 'thumbs'], tx => {
    void usedFiles(tx).then(now => { for (const id of stale) if (!now.has(id)) { forgetFile(tx, id); void tx.objectStore('thumbs').delete(IDBKeyRange.bound(id, `${id};`)); gone.push(id); } }).catch(() => {});
  }, true);
  const own = new Set(recs.flatMap(r => r.at === 'own' ? r.id : [])), dir = await privateFolder().catch(() => null);
  if (dir) for await (const [name, handle] of (dir as unknown as { entries(): AsyncIterable<[string, FileSystemFileHandle]> }).entries())
    if (!own.has(name) && await handle.getFile().then(f => old(f.lastModified), () => false)) gone.push(name);
  await cleared(gone);
}

/* ---------- asked for by someone ---------- */
/** How many bytes are not on this device, and how many files. */
export async function awayNow(): Promise<{ bytes: number; files: number }> {
  const away = (await survey()).filter(f => !f.here);
  return { bytes: away.reduce((n, f) => n + f.size, 0), files: away.length };
}
/** Everything should be on this device again, also what was taken off it. */
export async function bringAll() {
  await save(['stored'], tx => { const s = tx.objectStore('stored'); void s.getAll().then(all => { for (const { off, ...r } of all) if (off) void s.put(r); }); }, true);
  setRoom(null);
}
/**
 * Takes the pictures and PDFs of these notes off this device, each as soon as Drive is sure to have it. Those on their way here
 * don't have to come any more. Ones that another note always keeps stay. Gives how many bytes that frees.
 */
export async function removeHere(notes: string[]): Promise<number> {
  const set = new Set(notes);
  await adopt();
  keepHere(notes, false);
  const list = (await survey()).filter(f => !f.kept && (!f.size || f.size >= SMALL) && f.notes.some(n => set.has(n)));
  await save(['stored'], tx => {
    const s = tx.objectStore('stored');
    for (const f of list) void s.get(f.id).then(r => { void s.put({ ...r ?? { id: f.id, name: 'File', size: f.size, at: 'away', came: Date.now() }, off: true, shown: 0 }); });
  }, true);
  dropFiles(list.flatMap(f => f.here ? [] : f.id)); checkSpace();
  return list.reduce((n, f) => n + (f.here ? f.size : 0), 0);
}
