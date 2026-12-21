// Backup files. A backup is a normal .zip with readable JSON inside, so the notes are never
// locked into this app.
import { strFromU8, strToU8, unzip, zip, type AsyncZippable } from 'fflate';
import { database, pagesOf, save, saved, strokesOf } from './db';
import { allItems, loadLibrary } from './library';
import { newId, type Item, type PageRec, type StrokeRec } from './types';

// Backups made before the app was renamed say Interleaf. They still open.
const FORMAT = 'inkove-backup', OLD_FORMAT = 'interleaf-backup', VERSION = 1;
type PlainStroke = Omit<StrokeRec, 'pts' | 'page'> & { pts: number[] };
interface Contents { format: string; version: number; made: string; items: Item[]; pages: PageRec[] }

const plain = ({ page: _, pts, ...rest }: StrokeRec): PlainStroke => ({ ...rest, pts: Array.from(pts, v => Math.round(v * 1000) / 1000) });

export async function makeBackup(): Promise<Blob> {
  await saved();
  const items = allItems(), pages = (await Promise.all(items.filter(i => i.kind === 'notebook').map(i => pagesOf(i.id)))).flat();
  const head: Contents = { format: FORMAT, version: VERSION, made: new Date().toISOString(), items, pages };
  const files: AsyncZippable = { 'library.json': strToU8(JSON.stringify(head, null, 1)) };
  for (const p of pages) {
    const strokes = await strokesOf(p.id);
    if (strokes.length) files[`ink/${p.id}.json`] = strToU8(JSON.stringify(strokes.map(plain)));
  }
  const data = await new Promise<Uint8Array>((ok, fail) => zip(files, { level: 6 }, (e, d) => e ? fail(e) : ok(d)));
  return new Blob([data as Uint8Array<ArrayBuffer>], { type: 'application/zip' });
}

export interface Restored { added: number; copies: number; same: number }

/**
 * Brings a backup in without ever replacing or removing what is already here. A notebook that
 * exists on this device but differs from the backup is added as a separate copy.
 */
export async function restoreBackup(file: Blob): Promise<Restored> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const files = await new Promise<Record<string, Uint8Array>>((ok, fail) => unzip(bytes, (e, d) => e ? fail(e) : ok(d)))
    .catch(() => { throw new Error('This file is not an Inkove backup.'); });
  if (!files['library.json']) throw new Error('This file is not an Inkove backup.');
  const head = JSON.parse(strFromU8(files['library.json'])) as Contents;
  if (head.format !== FORMAT && head.format !== OLD_FORMAT) throw new Error('This file is not an Inkove backup.');
  if (head.version > VERSION) throw new Error('This backup comes from a newer version of Inkove. Update the app first.');

  await saved();
  const db = await database(), here = new Map((await db.getAll('items')).map(i => [i.id, i]));
  const result: Restored = { added: 0, copies: 0, same: 0 };
  const items: Item[] = [], pages: PageRec[] = [], strokes: StrokeRec[] = [];
  const known = new Set([...here.keys(), ...head.items.map(i => i.id)]);
  for (const item of head.items) {
    const existing = here.get(item.id), parent = item.parent && known.has(item.parent) ? item.parent : null;
    if (item.kind === 'folder') {
      if (!existing) { items.push({ ...item, parent }); result.added++; }
      continue;
    }
    const itsPages = head.pages.filter(p => p.notebook === item.id);
    const ink = new Map(itsPages.map(p => {
      const f = files[`ink/${p.id}.json`];
      return [p.id, f ? JSON.parse(strFromU8(f)) as PlainStroke[] : []];
    }));
    if (existing && await sameInk(item.id, itsPages, ink)) { result.same++; continue; }
    if (!existing) {
      items.push({ ...item, parent });
      pages.push(...itsPages);
      for (const p of itsPages) for (const s of ink.get(p.id)!) strokes.push({ ...s, page: p.id, pts: Float32Array.from(s.pts) });
      result.added++;
    } else {
      const id = newId();
      items.push({ ...item, id, parent, trashed: null, title: `${item.title || 'Untitled'} (from backup)` });
      for (const p of itsPages) {
        const page = { ...p, id: newId(), notebook: id };
        pages.push(page);
        for (const s of ink.get(p.id)!) strokes.push({ ...s, id: newId(), page: page.id, pts: Float32Array.from(s.pts) });
      }
      result.copies++;
    }
  }
  const ok = await save(['items', 'pages', 'strokes'], tx => {
    for (const i of items) void tx.objectStore('items').put(i);
    for (const p of pages) void tx.objectStore('pages').put(p);
    for (const s of strokes) void tx.objectStore('strokes').put(s);
  });
  if (!ok) throw new Error('The backup could not be saved on this device. Nothing was changed.');
  await loadLibrary();
  return result;
}

// Strokes never change once written, so the same ids in the same places mean the same notebook.
async function sameInk(notebook: string, pages: PageRec[], ink: Map<string, PlainStroke[]>) {
  const mine = await pagesOf(notebook);
  const key = (list: PageRec[]) => [...list].sort((a, b) => a.order - b.order).map(p => p.id + p.paper.pattern + p.paper.color).join();
  if (key(mine) !== key(pages)) return false;
  for (const p of mine) {
    const ids = new Set((await strokesOf(p.id)).map(s => s.id)), theirs = ink.get(p.id)!;
    if (ids.size !== theirs.length || theirs.some(s => !ids.has(s.id))) return false;
  }
  return true;
}
