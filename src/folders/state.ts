// What linked folders remember on this computer, apart from the notes: which folder on the computer each one is linked to,
// what Inkove knows about every file there, and the list of changes made there, to undo them. It stays on this device.
import { openDB, type DBSchema } from 'idb';
import type { BoxRec, DocJson, PageRec, StrokeRec } from '../data/types';
import type { Box } from '../ink/stroke';
import type { PageVersion } from '../sync/merge';
import type { Listing } from './disk';
import { kindOf, type Kind } from './names';
import type { Written } from './page-file';

export interface Link {
  /** The id of the Inkove folder. */
  id: string;
  /** The folder on the computer. Null in the tests. */
  handle: FileSystemDirectoryHandle | null;
  name: string;
  made: number;
  /** Folders that were on the computer before it was linked, and were left as they are, in small letters: they stay, also when empty. */
  dirs: string[];
  /** Notes whose files disappeared, many at once: they wait until the owner says whether they go to the Trash. */
  paused?: string[] | null;
  /** Where each note was written last, with its name, by its id. */
  plan?: Record<string, string>;
  /** Notes to write again, also when nothing seems to have changed in Inkove. */
  redo?: string[];
}

/** What a written notebook was, to read changes to its file. */
export interface BookWritten {
  title: string;
  /** Its pages in order, with the short id used in the file. */
  pages: { id: string; short: string }[];
  /** Of a whiteboard, whose `pages` are its places: what the picture of each one showed, and where its oldest stroke was. */
  places?: Record<string, { area: Box; at: [number, number] }>;
  /** The typed text on its pages as written: the line before it and the Markdown. */
  boxes: Record<string, { short: string; page: string; line: string; md: string; doc: DocJson }>;
}

export interface Known {
  /** The link and the path, together, as the key. */
  k: string; link: string; path: string;
  /**
   * `guide` is AGENTS.md or CLAUDE.md, `note` a file of a note, `picture` a picture that Inkove wrote for a note, `taken`
   * a PDF or picture that became part of a note, and `left` a file that Inkove leaves alone.
   */
  role: 'guide' | 'note' | 'picture' | 'taken' | 'left';
  size: number; time: number;
  /** Text files: what the text was when it was written or read last. */
  hash?: string; text?: string;
  /** A note's item, or the note a picture belongs to. */
  item?: string; kind?: Kind;
  /** How the note was when it was written, to see whether it changed in Inkove since. */
  stamp?: string;
  page?: Written | null;
  book?: BookWritten | null;
  /** A page's links to other notes, to write it again when their files get other names. */
  links?: string[];
  /** The notebook pages that a page shows in windows, or a whiteboard as slides. */
  windows?: string[];
  /** A picture: what was drawn, so that it is drawn again only when that changes. */
  key?: string;
}

export type Undo =
  | { kind: 'page'; item: string; before: PageVersion; after: PageVersion }
  /** Typed text on notebook pages: `before` as it was, for what was changed or removed; `after` as the change left it, for what was changed or added. */
  | { kind: 'boxes'; book: string; before: BoxRec[]; after: BoxRec[] }
  | { kind: 'pages'; book: string; pages: PageRec[]; strokes: StrokeRec[] }
  | { kind: 'made'; items: string[] }
  | { kind: 'renamed'; item: string; from: string; to: string }
  | { kind: 'moved'; item: string; from: string | null; to: string | null }
  | { kind: 'trashed'; items: string[] };
export interface Change { id?: number; link: string; at: number; title: string; parts: Undo[]; undone?: true }

interface Schema extends DBSchema {
  links: { key: string; value: Link };
  files: { key: string; value: Known; indexes: { link: string } };
  changes: { key: number; value: Change; indexes: { link: string } };
}
let opened: ReturnType<typeof open> | null = null;
const open = () => openDB<Schema>('inkove-folders', 1, {
  upgrade(db) {
    db.createObjectStore('links', { keyPath: 'id' });
    db.createObjectStore('files', { keyPath: 'k' }).createIndex('link', 'link');
    db.createObjectStore('changes', { keyPath: 'id', autoIncrement: true }).createIndex('link', 'link');
  },
});
const db = () => opened ??= open();

export const keyFor = (link: string, path: string) => `${link}\n${path.toLowerCase()}`;
export const allLinks = async () => (await db()).getAll('links');
export const getLink = async (id: string) => (await db()).get('links', id);
export const putLink = async (link: Link) => { await (await db()).put('links', link); };
export const knownFiles = async (link: string) => (await db()).getAllFromIndex('files', 'link', link);
export async function putFiles(put: Known[], gone: string[]) {
  if (!put.length && !gone.length) return;
  const tx = (await db()).transaction('files', 'readwrite');
  for (const k of gone) void tx.store.delete(k);
  for (const k of put) void tx.store.put(k);
  await tx.done;
}
/** Forgets a link and all it knew. */
export async function dropLink(id: string) {
  const d = await db(), tx = d.transaction(['links', 'files', 'changes'], 'readwrite');
  void tx.objectStore('links').delete(id);
  for (const k of await tx.objectStore('files').index('link').getAllKeys(id)) void tx.objectStore('files').delete(k);
  for (const k of await tx.objectStore('changes').index('link').getAllKeys(id)) void tx.objectStore('changes').delete(k);
  await tx.done;
}
/**
 * Starts a link again from nothing. When the files already in the folder are left as they are, Inkove never takes them, also
 * when they change later: only files added after it was linked become notes. AGENTS.md and CLAUDE.md get Inkove's part, with
 * what is in them kept. The folders that were there stay, also when they are empty.
 */
export async function newLink(link: Omit<Link, 'dirs'>, listing: Listing, leave: boolean) {
  await dropLink(link.id);
  await putLink({ ...link, dirs: listing.dirs.map(d => d.toLowerCase()) });
  if (leave) await putFiles(listing.files.filter(f => kindOf(f.path) !== 'guide').map(f => ({ k: keyFor(link.id, f.path), link: link.id, path: f.path, role: 'left', size: f.size, time: f.time })), []);
}

/** How many changes are kept for each linked folder. */
const KEPT = 60;
export async function addChange(change: Change) {
  const d = await db(), tx = d.transaction('changes', 'readwrite');
  const id = await tx.store.add(change), all = await tx.store.index('link').getAllKeys(change.link);
  for (const k of all.sort((a, b) => a - b).slice(0, Math.max(0, all.length - KEPT))) void tx.store.delete(k);
  await tx.done;
  return id;
}
export const changesOf = async (link: string) => (await (await db()).getAllFromIndex('changes', 'link', link)).sort((a, b) => b.at - a.at);
export async function markUndone(id: number) {
  const d = await db(), c = await d.get('changes', id);
  if (c) await d.put('changes', { ...c, undone: true });
}
