// The list of folders and notebooks. Kept in memory, with every change saved straight away.
import { useSyncExternalStore } from 'react';
import { boxesOf, database, filesOfPage, filesOfStrokes, pagesOf, save, saved, SYNCED, type Tx } from './db';
import { onRemote } from '../sync/events';
import { A4, newId, type DocRec, type FileRec, type InkStyle, type Item, type PageRec, type Paper, type TextRec, type ThumbRec } from './types';

let items = new Map<string, Item>();
let list: Item[] = [];
// The rows of databases are kept apart: a database can have hundreds, and the sidebar and the library don't show them.
// Each of these lists stays the same one until something in it changes, so only the screens that show it are drawn again.
let shelf: Item[] = [], rows = new Map<string, Item[]>();
const NONE: Item[] = [], listeners = new Set<() => void>();
const same = (a: Item[] | undefined, b: Item[]) => a?.length === b.length && b.every((x, i) => x === a[i]);
function changed() {
  list = [...items.values()];
  const rest: Item[] = [], sets = new Map<string, Item[]>();
  for (const i of list) {
    if (!i.parent || items.get(i.parent)?.kind !== 'base') { rest.push(i); continue; }
    const set = sets.get(i.parent);
    if (set) set.push(i); else sets.set(i.parent, [i]);
  }
  if (!same(shelf, rest)) shelf = rest;
  for (const [id, set] of sets) { const old = rows.get(id); if (old && same(old, set)) sets.set(id, old); }
  rows = sets;
  listeners.forEach(f => f());
}
const subscribe = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; };
export const useItems = () => useSyncExternalStore(subscribe, () => list);
/** Everything except the rows of databases. */
export const useShelf = () => useSyncExternalStore(subscribe, () => shelf);
export const useItem = (id: string | null) => useSyncExternalStore(subscribe, () => getItem(id));
/** What is in a database, in the trash or not. */
export const rowsIn = (base: string) => rows.get(base) ?? NONE;
export const useRowsIn = (base: string) => useSyncExternalStore(subscribe, () => rowsIn(base));
/** The database that this page is a row of. */
export const baseOf = (item: Item | undefined) => { const p = getItem(item?.parent ?? null); return p?.kind === 'base' ? p : undefined; };

// Folders, notebooks and pages changed on another device.
onRemote(a => {
  if (!a.items.length && !a.itemsGone.length) return;
  // What was changed here a moment ago is still being saved, after these.
  for (const i of a.items) items.set(i.id, Object.assign({ ...i }, ...(unsaved.get(i.id) ?? [])) as Item);
  for (const id of a.itemsGone) items.delete(id);
  if (a.itemsGone.length) findLost(new Set(a.itemsGone));
  changed();
  // What was changed there may have been in something that was deleted forever here.
  const unknown = new Set(a.items.flatMap(i => i.parent && !items.has(i.parent) ? i.parent : []));
  if (unknown.size) void database().then(async db => {
    const gone = new Set<string>();
    for (const id of unknown) if ((await db.get('meta', `${SYNCED.items}/${id}`))?.d) gone.add(id);
    if (gone.size) { findLost(gone); shelf = NONE; changed(); }   // a new list, or nothing would be drawn again
  }).catch(() => {});   // they show after the next start
});
/**
 * Things whose folder, page or database was deleted forever on one device while they were added or changed on another.
 * They show in All notes, or nobody would find them again. Not everything without a parent is one: while a first sync runs, the parent may still be on its way.
 */
const lost = new Set<string>();
const findLost = (gone?: Set<string>) => { for (const i of items.values()) if (i.parent && !items.has(i.parent) && (!gone || gone.has(i.parent))) lost.add(i.id); };

export async function loadLibrary() {
  items = new Map((await (await database()).getAll('items')).map(i => [i.id, i]));
  findLost(); changed();
}
/** Runs `f` whenever a name or place in the library changes. */
export const onLibrary = subscribe;
export const allItems = () => list;
export const getItem = (id: string | null) => id ? items.get(id) : undefined;

/** Folders first, then notebooks and pages, each in the order they were added. */
export const childrenOf = (all: Item[], parent: string | null) => all
  .filter(i => (i.parent === parent || (parent === null && lost.has(i.id) && !items.has(i.parent!))) && !i.trashed)
  .sort((a, b) => (a.kind === 'folder') === (b.kind === 'folder') ? a.order - b.order : a.kind === 'folder' ? -1 : 1);

/** The folders and pages an item is inside, outermost first. */
export function trail(item: Item): Item[] {
  const out: Item[] = [];
  for (let p = getItem(item.parent); p && !out.includes(p); p = getItem(p.parent)) out.unshift(p);
  return out;
}
/** True when the item, or a folder it is inside, is in the trash. */
export const inTrash = (item: Item) => !!item.trashed || trail(item).some(f => f.trashed);

export const DEFAULT_PAPER: Paper = { pattern: 'lined', color: 'white' };
export const lastPaper = (): Paper => {
  try { return JSON.parse(localStorage.getItem('paper') ?? '') as Paper; } catch { return DEFAULT_PAPER; }
};
export const rememberPaper = (paper: Paper) => localStorage.setItem('paper', JSON.stringify(paper));
/** The page size chosen last, or null for A4 upright. New notebooks start with it. */
export function lastSize(): { w: number; h: number } | null {
  try { const s = JSON.parse(localStorage.getItem('page-size') ?? 'null') as { w: number; h: number } | null; return s && s.w > 0 && s.h > 0 ? { w: s.w, h: s.h } : null; } catch { return null; }
}
export const rememberSize = (size: { w: number; h: number } | null) => size ? localStorage.setItem('page-size', JSON.stringify(size)) : localStorage.removeItem('page-size');

/** The way of writing on typed pages that was chosen last. New pages start with it. */
export function lastInk(): InkStyle {
  try { const s = localStorage.getItem('ink-style'); return s === 'beside' || s === 'popup' ? s : 'page'; } catch { return 'page'; }
}
export function setInk(id: string, ink: InkStyle) { localStorage.setItem('ink-style', ink); update(id, { ink }); }

export function create(kind: Item['kind'], parent: string | null, more: Partial<Item> = {}): Item {
  const now = Date.now(), size = kind === 'notebook' ? lastSize() : null;
  const item: Item = {
    id: newId(), kind, parent, title: '', order: now, created: now, updated: now, trashed: null,
    ...(kind === 'notebook' && { paper: lastPaper() }), ...(size && { size }), ...(kind === 'page' && { ink: lastInk() }), ...more,
  };
  items.set(item.id, item);
  changed();
  const first: PageRec | null = item.paper ? { id: newId(), notebook: item.id, order: 1, ...(item.size ?? A4), paper: item.paper } : null;
  void save(['items', 'pages'], tx => {
    void tx.objectStore('items').put(item);
    if (first) void tx.objectStore('pages').put(first);
  });
  return item;
}

/** Adds a notebook made from a PDF. Either all of it is saved, or nothing. */
export async function addPdfNotebook(title: string, parent: string | null, file: FileRec, pages: Omit<PageRec, 'id' | 'notebook' | 'order'>[], cover: ThumbRec | null) {
  const now = Date.now();
  const item: Item = { id: newId(), kind: 'notebook', parent, title, order: now, created: now, updated: now, trashed: null, paper: lastPaper(), pdf: true };
  const ok = await save(['items', 'pages', 'files', 'thumbs'], tx => {
    void tx.objectStore('files').put(file);
    if (cover) void tx.objectStore('thumbs').put(cover);
    void tx.objectStore('items').put(item);
    pages.forEach((p, i) => void tx.objectStore('pages').put({ ...p, id: newId(), notebook: item.id, order: i + 1 }));
  });
  if (!ok) return null;
  items.set(item.id, item);
  changed();
  return item;
}

/** Adds a notebook and saves what `fill` writes together with it: either all of it, or nothing. */
export async function addNotebook(title: string, parent: string | null, paper: Paper, fill: (tx: Tx, id: string) => void) {
  const now = Date.now(), item: Item = { id: newId(), kind: 'notebook', parent, title, order: now, created: now, updated: now, trashed: null, paper };
  if (!await save(['items', 'pages', 'strokes', 'boxes'], tx => { void tx.objectStore('items').put(item); fill(tx, item.id); })) return null;
  items.set(item.id, item);
  changed();
  return item;
}
/** Adds imported pages with their pictures. Either all of them are saved, or nothing. */
export async function addPages(made: { item: Item; doc: DocRec; text: TextRec }[], files: FileRec[], folders: Item[] = []) {
  const ok = await save(['items', 'docs', 'texts', 'files'], tx => {
    for (const f of files) void tx.objectStore('files').put(f);
    for (const f of folders) void tx.objectStore('items').put(f);
    for (const { item, doc, text } of made) { void tx.objectStore('items').put(item); void tx.objectStore('docs').put(doc); void tx.objectStore('texts').put(text); }
  });
  if (!ok) return false;
  for (const item of [...folders, ...made.map(m => m.item)]) items.set(item.id, item);
  changed();
  return true;
}

/** Changes made here that are not saved yet. */
const unsaved = new Map<string, Partial<Item>[]>();
export const update = (id: string, changes: Partial<Item>) => updateAll([[id, changes]]);
/** Changes many items at once: one save, and the screen is drawn once. */
export function updateAll(all: [string, Partial<Item>][]) {
  const here = all.filter(([id]) => items.has(id));
  if (!here.length) return;
  for (const [id, changes] of here) { items.set(id, { ...items.get(id)!, ...changes }); unsaved.set(id, [...unsaved.get(id) ?? [], changes]); }
  changed();
  const full = new Map(here.map(([id]) => [id, items.get(id)!]));
  // Only these details are written. Others may just have come from another device, and those must stay.
  void save(['items'], tx => {
    const store = tx.objectStore('items');
    for (const [id, changes] of here) void store.get(id).then(now => { void store.put(now ? { ...now, ...changes } : full.get(id)!); }).catch(() => {});   // `save` reports it
  }).then(() => { for (const [id, changes] of here) { const left = unsaved.get(id)!.filter(c => c !== changes); if (left.length) unsaved.set(id, left); else unsaved.delete(id); } });
}
export const rename = (id: string, title: string) => update(id, { title: title.trim(), updated: Date.now() });
export const trash = (id: string) => update(id, { trashed: Date.now() });
export function restore(id: string) {
  const parent = getItem(getItem(id)?.parent ?? null);
  // If its folder is gone or also in the trash, bring it back at the top level.
  update(id, { trashed: null, parent: parent && !inTrash(parent) ? parent.id : null });
}
/** What can be inside what: folders hold everything, pages hold pages and databases, and databases hold pages. */
export const fits = (kind: Item['kind'], into: Item['kind']) => into === 'folder' || (into === 'page' && (kind === 'page' || kind === 'base')) || (into === 'base' && kind === 'page');
/** Whether `id` may be moved into `folder` (not into itself or something inside it). */
export function canMove(id: string, folder: string | null) {
  const target = getItem(folder), item = getItem(id);
  return !target || (!!item && fits(item.kind, target.kind) && target.id !== id && !trail(target).some(f => f.id === id));
}
/** The folder something new goes into when `item` is on screen. */
export function folderOf(item: Item | undefined): string | null {
  while (item && item.kind !== 'folder') item = getItem(item.parent);
  return item?.id ?? null;
}
export const move = (id: string, parent: string | null) => { if (canMove(id, parent)) update(id, { parent, order: Date.now() }); };

/** An item and everything inside it. */
export function withContents(id: string): Item[] {
  const out = [getItem(id)].filter(i => !!i);
  for (let i = 0; i < out.length; i++) out.push(...list.filter(x => x.parent === out[i].id && !out.includes(x)));
  return out;
}

/** Permanently removes items with all their pages and strokes. */
export async function destroy(ids: string[]) {
  const gone = [...new Set(ids.flatMap(id => withContents(id)))].map(i => i.id);
  const db = await database();
  const pages = (await Promise.all(gone.map(pagesOf))).flat();
  const [strokes, boxes] = await Promise.all((['strokes', 'boxes'] as const).map(async s => (await Promise.all(pages.map(p => db.getAllKeysFromIndex(s, 'page', p.id)))).flat()));
  const ok = await save(['items', 'pages', 'strokes', 'files', 'thumbs', 'docs', 'texts', 'boxes', 'stickers'], tx => {
    for (const id of gone) { void tx.objectStore('items').delete(id); void tx.objectStore('docs').delete(id); void tx.objectStore('texts').delete(id); }
    for (const p of pages) void tx.objectStore('pages').delete(p.id);
    for (const s of strokes) void tx.objectStore('strokes').delete(s);
    for (const b of boxes) void tx.objectStore('boxes').delete(b);
    // PDFs and pictures go too, once nothing shows them.
    void tx.objectStore('pages').getAll().then(async left => {
      const used = new Set(left.flatMap(filesOfPage));
      for (const b of await tx.objectStore('boxes').getAll()) for (const f of b.files ?? []) used.add(f);
      for (const s of await tx.objectStore('stickers').getAll()) for (const f of filesOfStrokes(s.strokes)) used.add(f);
      for (const d of await tx.objectStore('docs').getAll()) for (const f of d.files) used.add(f);
      for (let at = await tx.objectStore('strokes').openCursor(); at; at = await at.continue()) if (at.value.src) used.add(at.value.src);   // pictures on notebook pages
      for (const id of await tx.objectStore('files').getAllKeys()) if (!used.has(id)) {
        void tx.objectStore('files').delete(id);
        void tx.objectStore('thumbs').delete(IDBKeyRange.bound(`${id}:`, `${id};`));
      }
    }).catch(() => {});   // `save` reports it
  });
  if (!ok) return;
  for (const id of gone) items.delete(id);
  changed();
}

/** Copies a notebook with all its pages, a typed page, or a database with its rows. */
export async function duplicate(id: string) {
  const source = getItem(id);
  if (!source) return;
  if (source.kind === 'base') { await (await import('../base/copy')).copyBase(source); return; }
  await saved();
  const db = await database(), now = Date.now(), pages = await pagesOf(id);
  const copy: Item = { ...source, id: newId(), title: `${source.title || 'Untitled'} (copy)`, order: now, created: now, updated: now };
  const ids = new Map(pages.map(p => [p.id, newId()]));
  const strokes = (await Promise.all(pages.map(p => db.getAllFromIndex('strokes', 'page', p.id)))).flat();
  const [doc, text] = await Promise.all([db.get('docs', id), db.get('texts', id)]), boxes = (await Promise.all(pages.map(p => boxesOf(p.id)))).flat();
  const ok = await save(['items', 'pages', 'strokes', 'docs', 'texts', 'boxes'], tx => {
    void tx.objectStore('items').put(copy);
    if (doc) void tx.objectStore('docs').put({ ...doc, id: copy.id });
    if (text) void tx.objectStore('texts').put({ ...text, id: copy.id });
    for (const p of pages) void tx.objectStore('pages').put({ ...p, id: ids.get(p.id)!, notebook: copy.id });
    for (const s of strokes) void tx.objectStore('strokes').put({ ...s, id: newId(), page: ids.get(s.page)! });
    for (const b of boxes) void tx.objectStore('boxes').put({ ...b, id: newId(), page: ids.get(b.page)! });
  });
  if (!ok) return;
  items.set(copy.id, copy);
  changed();
}
