// The list of folders and notebooks. Kept in memory, with every change saved straight away.
import { useSyncExternalStore } from 'react';
import { database, pagesOf, save } from './db';
import { A4, newId, type Item, type PageRec, type Paper } from './types';

let items = new Map<string, Item>();
let list: Item[] = [];
const listeners = new Set<() => void>();
function changed() {
  list = [...items.values()];
  listeners.forEach(f => f());
}
const subscribe = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; };
export const useItems = () => useSyncExternalStore(subscribe, () => list);

export async function loadLibrary() {
  items = new Map((await (await database()).getAll('items')).map(i => [i.id, i]));
  changed();
}
export const allItems = () => list;
export const getItem = (id: string | null) => id ? items.get(id) : undefined;

/** Folders first, then notebooks, each in the order they were added. */
export const childrenOf = (all: Item[], parent: string | null) => all
  .filter(i => i.parent === parent && !i.trashed)
  .sort((a, b) => a.kind === b.kind ? a.order - b.order : a.kind === 'folder' ? -1 : 1);

/** The folders an item is inside, outermost first. */
export function trail(item: Item): Item[] {
  const out: Item[] = [];
  for (let p = getItem(item.parent); p && !out.includes(p); p = getItem(p.parent)) out.unshift(p);
  return out;
}
/** True when the item, or a folder it is inside, is in the trash. */
export const inTrash = (item: Item) => !!item.trashed || trail(item).some(f => f.trashed);

export const DEFAULT_PAPER: Paper = { pattern: 'lined', color: 'white' };
const lastPaper = (): Paper => {
  try { return JSON.parse(localStorage.getItem('paper') ?? '') as Paper; } catch { return DEFAULT_PAPER; }
};
export const rememberPaper = (paper: Paper) => localStorage.setItem('paper', JSON.stringify(paper));

export function create(kind: Item['kind'], parent: string | null): Item {
  const now = Date.now();
  const item: Item = {
    id: newId(), kind, parent, title: '', order: now, created: now, updated: now, trashed: null,
    ...(kind === 'notebook' && { paper: lastPaper() }),
  };
  items.set(item.id, item);
  changed();
  const first: PageRec | null = item.paper ? { id: newId(), notebook: item.id, order: 1, ...A4, paper: item.paper } : null;
  void save(['items', 'pages'], tx => {
    void tx.objectStore('items').put(item);
    if (first) void tx.objectStore('pages').put(first);
  });
  return item;
}

export function update(id: string, changes: Partial<Item>) {
  const old = items.get(id);
  if (!old) return;
  const item = { ...old, ...changes };
  items.set(id, item);
  changed();
  void save(['items'], tx => { void tx.objectStore('items').put(item); });
}
export const rename = (id: string, title: string) => update(id, { title: title.trim(), updated: Date.now() });
export const trash = (id: string) => update(id, { trashed: Date.now() });
export function restore(id: string) {
  const parent = getItem(getItem(id)?.parent ?? null);
  // If its folder is gone or also in the trash, bring it back at the top level.
  update(id, { trashed: null, parent: parent && !inTrash(parent) ? parent.id : null });
}
/** Whether `id` may be moved into `folder` (not into itself or something inside it). */
export function canMove(id: string, folder: string | null) {
  const target = getItem(folder);
  return !target || (target.kind === 'folder' && target.id !== id && !trail(target).some(f => f.id === id));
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
  const strokes = (await Promise.all(pages.map(p => db.getAllKeysFromIndex('strokes', 'page', p.id)))).flat();
  const ok = await save(['items', 'pages', 'strokes'], tx => {
    for (const id of gone) void tx.objectStore('items').delete(id);
    for (const p of pages) void tx.objectStore('pages').delete(p.id);
    for (const s of strokes) void tx.objectStore('strokes').delete(s);
  });
  if (!ok) return;
  for (const id of gone) items.delete(id);
  changed();
}

/** Copies a notebook with all its pages. */
export async function duplicate(id: string) {
  const source = getItem(id);
  if (!source) return;
  const db = await database(), now = Date.now(), pages = await pagesOf(id);
  const copy: Item = { ...source, id: newId(), title: `${source.title || 'Untitled'} (copy)`, order: now, created: now, updated: now };
  const ids = new Map(pages.map(p => [p.id, newId()]));
  const strokes = (await Promise.all(pages.map(p => db.getAllFromIndex('strokes', 'page', p.id)))).flat();
  const ok = await save(['items', 'pages', 'strokes'], tx => {
    void tx.objectStore('items').put(copy);
    for (const p of pages) void tx.objectStore('pages').put({ ...p, id: ids.get(p.id)!, notebook: copy.id });
    for (const s of strokes) void tx.objectStore('strokes').put({ ...s, id: newId(), page: ids.get(s.page)! });
  });
  if (!ok) return;
  items.set(copy.id, copy);
  changed();
}
