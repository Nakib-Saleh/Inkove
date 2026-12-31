// Linked folders on this computer: linking one, the browser's permission to use it, and keeping it up to date while Inkove
// is open. Only one Inkove tab does that at a time; the others tell it when something changed.
import { onLocalChange } from '../data/db';
import { pictureRec } from '../data/docs';
import { getItem, onLibrary, update } from '../data/library';
import { onRemote } from '../sync/events';
import { inkPng, windowPng } from '../text/ink-export';
import { HandleDisk } from './disk';
import { Mirror, undoChange, type Tools } from './mirror';
import { kindOf } from './names';
import { PICTURE_RES } from './notebook-file';
import { allLinks, changesOf, dropLink, getLink, newLink, type Change, type Link } from './state';
import { markLinked, setStatus } from './status';

const png = (data: Uint8Array) => new Blob([data as Uint8Array<ArrayBuffer>], { type: 'image/png' });
const tools: Tools = {
  ink: async strokes => png(await inkPng(strokes)),
  window: async win => { const data = await windowPng(win); return data && png(data); },
  page: async (page, jpeg) => {
    // A little smaller than for export: sharp enough to read handwriting, and lighter for AI tools to look at.
    const { pictureOfPage } = await import('../ink/page-picture'), canvas = await pictureOfPage(page, undefined, PICTURE_RES, false);
    const blob = await new Promise<Blob | null>(r => canvas.toBlob(r, jpeg ? 'image/jpeg' : 'image/png', 0.85));
    canvas.width = canvas.height = 0;
    if (!blob) throw new Error('A picture of the page could not be made');
    return blob;
  },
  board: async (page, hide) => (await import('../ink/board-picture')).picturesOf(page, new Set(hide)),
  picture: async (data, name) => {
    const rec = await pictureRec(data, name);
    if (!rec) return null;
    const bitmap = await createImageBitmap(new Blob([rec.data], { type: rec.type })).catch(() => null), size = bitmap ? { w: bitmap.width, h: bitmap.height } : { w: 400, h: 300 };
    bitmap?.close();
    return { rec, ...size };
  },
  pdf: async (file, parent, into) => {
    const m = await import('../pdf/import'), noPassword = async () => null;
    if (into) { const pages = await m.appendPdf(file, into, noPassword); return pages && { book: into, pages }; }
    const item = await m.importPdf(file, parent, noPassword);
    return item && { book: item.id, pages: null };
  },
};

const running = new Map<string, { mirror: Mirror; stop: () => void }>();
/** True in the tab that keeps the folders up to date. */
let leader = false, started = false;
const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('inkove-folders');

/** Changes in Inkove are written a moment after the last one, and at least every 15 seconds while they go on. */
let later = 0, first = 0;
function changed() {
  if (!leader || !running.size) return;
  const now = Date.now();
  first ||= now;
  clearTimeout(later);
  later = window.setTimeout(() => {
    first = 0;
    for (const [id, r] of running) if (getItem(id)?.linked) void r.mirror.run(true); else void forget(id);
  }, now - first > 15_000 ? 0 : 2500);
}
/** A folder unlinked on another device, or deleted for good: what this computer knew about its link goes too. The files stay. */
async function forget(id: string) {
  running.get(id)?.stop(); running.delete(id);
  await dropLink(id);
  setStatus(id, null);
}

export function start() {
  if (started) return;
  started = true;
  onLocalChange(() => { if (leader) changed(); else channel?.postMessage('changed'); });
  onRemote(() => changed());
  onLibrary(() => changed());
  channel?.addEventListener('message', (e: MessageEvent<string>) => { if (!leader) return; if (e.data === 'changed') changed(); else if (e.data === 'links') void boot(); });
  document.addEventListener('visibilitychange', () => { if (leader && document.visibilityState === 'visible') for (const r of running.values()) void r.mirror.run(); });
  const lead = () => { leader = true; void boot(); };
  // The lock is held for as long as this tab is open; then the next tab that asked gets it.
  if (navigator.locks) void navigator.locks.request('inkove-folders', () => new Promise<void>(() => lead())); else lead();
  void allLinks().then(list => { if (!leader) for (const l of list) setStatus(l.id, { state: 'elsewhere', at: Date.now() }); });
}

/** Starts the links that are not running, and stops those that were unlinked. */
async function boot() {
  const links = await allLinks(), ids = new Set(links.map(l => l.id));
  for (const [id, r] of running) if (!ids.has(id)) { r.stop(); running.delete(id); setStatus(id, null); }
  for (const link of links) await open(link).catch(error => { console.error(error); setStatus(link.id, { state: 'failed', at: Date.now(), note: String(error) }); });
}
async function open(link: Link) {
  if (running.has(link.id) || !link.handle) return;
  const item = getItem(link.id);
  if (!item?.linked) { await forget(link.id); return; }
  if (await link.handle.queryPermission({ mode: 'readwrite' }) !== 'granted') { setStatus(link.id, { state: 'asking', at: Date.now() }); return; }
  const mirror = await Mirror.open(link, new HandleDisk(link.handle), tools);
  mirror.onStatus.add(s => setStatus(link.id, s));
  // Changes in the folder: the browser tells where it can. Otherwise it is looked at every few seconds, less often while Inkove is out of sight.
  let observer: FileSystemObserver | null = null, soon = 0, last = Date.now();
  const look = () => { last = Date.now(); void mirror.run(); };
  if (typeof FileSystemObserver === 'function') {
    try { observer = new FileSystemObserver(() => { clearTimeout(soon); soon = window.setTimeout(look, 400); }); await observer.observe(link.handle, { recursive: true }); } catch { observer = null; }
  }
  const timer = setInterval(() => { if (Date.now() - last >= (observer ? 30_000 : document.visibilityState === 'visible' ? 3000 : 15_000)) look(); }, 1000);
  running.set(link.id, { mirror, stop: () => { observer?.disconnect(); clearInterval(timer); clearTimeout(soon); } });
  setStatus(link.id, { state: 'starting', at: Date.now() });
  await mirror.run(true);
}

/** Links an Inkove folder to a folder on this computer that the person chooses. '' when it is linked, null when they gave up, or else what went wrong. */
export async function linkFolder(folder: string, addWhatIsThere: (count: number, name: string) => Promise<boolean>): Promise<string | null> {
  let handle: FileSystemDirectoryHandle;
  try { handle = await window.showDirectoryPicker!({ id: 'inkove-folders', mode: 'readwrite' }); } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') return null;
    throw error;
  }
  return linkWith(folder, handle, addWhatIsThere);
}
async function linkWith(folder: string, handle: FileSystemDirectoryHandle, addWhatIsThere: (count: number, name: string) => Promise<boolean>): Promise<string> {
  for (const other of await allLinks()) {
    if (!other.handle || other.id === folder) continue;
    if (await other.handle.isSameEntry(handle) || await other.handle.resolve(handle) || await handle.resolve(other.handle))
      return `That folder, or one inside it, is already linked to "${getItem(other.id)?.title || other.name}".`;
  }
  if (await handle.requestPermission({ mode: 'readwrite' }) !== 'granted') return 'Inkove needs permission to change the files in that folder.';
  const listing = await new HandleDisk(handle).list();
  if (!listing) return `"${handle.name}" has too many files. Choose an empty folder, or one only for notes.`;
  const notes = listing.files.filter(f => ['page', 'notebook', 'board', 'pdf'].includes(kindOf(f.path)));
  const add = notes.length > 0 && await addWhatIsThere(notes.length, handle.name);
  running.get(folder)?.stop(); running.delete(folder);
  await newLink({ id: folder, handle, name: handle.name, made: Date.now() }, listing, !add);   // what an earlier link of this folder knew goes
  const link = (await getLink(folder))!;
  update(folder, { linked: handle.name });
  markLinked();
  start();
  if (leader) await open(link); else channel?.postMessage('links');
  return '';
}

/** The files stay on the computer, and no longer change with the notes. */
export async function unlinkFolder(folder: string) {
  running.get(folder)?.stop(); running.delete(folder);
  await dropLink(folder);
  update(folder, { linked: null });
  setStatus(folder, null);
  channel?.postMessage('links');
}
/** After the browser forgot the permission: asked again, with a tap. */
export async function reconnect(folder: string) {
  const link = await getLink(folder);
  if (!link?.handle || await link.handle.requestPermission({ mode: 'readwrite' }) !== 'granted') return false;
  if (leader) await open(link); else channel?.postMessage('links');
  return true;
}
export const answer = async (folder: string, trashThem: boolean) => { await running.get(folder)?.mirror.answer(trashThem); };
export const changes = (folder: string) => changesOf(folder);
export async function undo(folder: string, change: Change) {
  await undoChange(change);
  await running.get(folder)?.mirror.run(true);
}
export const isLeader = () => leader;

if (import.meta.env.MODE !== 'production') {
  /** A folder in the browser's own storage, as no folder on the computer can be chosen in the tests. */
  const dirOf = async (name: string, path = '') => { let d = await (await navigator.storage.getDirectory()).getDirectoryHandle(name, { create: true }); for (const p of path.split('/').filter(Boolean)) d = await d.getDirectoryHandle(p, { create: true }); return d; };
  const split = (path: string) => [path.slice(0, path.lastIndexOf('/') + 1), path.slice(path.lastIndexOf('/') + 1)] as const;
  Object.assign(window, {
    folderTest: {
      link: async (folder: string, name: string, add = false) => linkWith(folder, await dirOf(name), async () => add),
      run: async (folder: string) => { await running.get(folder)?.mirror.run(true); },
      status: (folder: string) => running.get(folder)?.mirror.status,
      /** Every file in the folder, with its size, and the first bytes of pictures. */
      files: async (name: string) => (await new HandleDisk(await dirOf(name)).list())?.files.map(f => f.path).sort() ?? null,
      read: async (name: string, path: string) => { const [d, f] = split(path); return (await (await (await dirOf(name, d)).getFileHandle(f)).getFile()).text(); },
      bytes: async (name: string, path: string, most = 8) => { const [d, f] = split(path); return [...new Uint8Array(await (await (await (await dirOf(name, d)).getFileHandle(f)).getFile()).arrayBuffer())].slice(0, most); },
      size: async (name: string, path: string) => { const [d, f] = split(path); return (await (await (await dirOf(name, d)).getFileHandle(f)).getFile()).size; },
      /** What an AI tool does: writes a file whole. */
      write: async (name: string, path: string, text: string) => { const [d, f] = split(path), w = await (await (await dirOf(name, d)).getFileHandle(f, { create: true })).createWritable(); await w.write(text); await w.close(); },
    },
  });
}
