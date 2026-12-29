// Backup files. A backup is a normal .zip with readable JSON inside, so the notes are never
// locked into this app.
import { inflateSync, strFromU8, strToU8, Zip, ZipDeflate, ZipPassThrough } from 'fflate';
import { borrow, type Borrowing } from './borrow';
import { boxesOf, coverFile, database, filesOfStrokes, pagesOf, save, saved, strokesOf } from './db';
import { docFrom, jotsFrom, recordFor, textFor, toJson } from './docs';
import { allItems, loadLibrary } from './library';
import { movedStrokes, relink } from './links';
import { saveWith, storedFile, usedFiles } from './files';
import { newId, type BoxRec, type DocRec, type FileRec, type Item, type PageRec, type StickerRec, type StrokeRec } from './types';

// Backups made before the app was renamed say Interleaf. They still open.
const FORMAT = 'inkove-backup', OLD_FORMAT = 'interleaf-backup', VERSION = 6;   // 2 added PDFs, 3 typed pages and pictures, 4 handwriting on typed pages, 5 pictures placed like handwriting, 6 typed text on notebook pages, stickers, own paper and databases
type PlainStroke = Omit<StrokeRec, 'pts' | 'page'> & { pts: number[] };
interface Contents { format: string; version: number; made: string; items: Item[]; pages: PageRec[]; files?: Omit<FileRec, 'data'>[]; boxes?: BoxRec[]; stickers?: PlainSticker[] }
type PlainSticker = Omit<StickerRec, 'strokes'> & { strokes: PlainStroke[] }

const plain = ({ page: _, pts, ...rest }: StrokeRec): PlainStroke => ({ ...rest, pts: Array.from(pts, v => Math.round(v * 1000) / 1000) });

/** How much of a big file is in memory at once. */
const PIECE = 4 << 20;
const placeOf = (id: string, picture: boolean) => picture ? `pictures/${id}` : `pdf/${id}.pdf`;

/** A backup of everything, also of the pictures and PDFs that are not on this device: they come first. `without` are those that could not be had now. */
export async function wholeBackup(tell?: (b: Borrowing | null) => void): Promise<{ file: Blob; without: string[] }> {
  await saved();
  return borrow(await usedFiles(), async without => ({ file: await makeBackup(), without: [...without] }), tell);
}
/** A backup of everything that is on this device. */
export async function makeBackup(): Promise<Blob> {
  await saved();
  const items = allItems(), pages = (await Promise.all(items.filter(i => i.kind === 'notebook').map(i => pagesOf(i.id)))).flat();
  const db = await database(), files: Omit<FileRec, 'data'>[] = [];
  // Finished parts are handed to the browser as blobs, so a library full of PDFs never has to fit in memory at once.
  let parts: Uint8Array<ArrayBuffer>[] = [], problem: Error | null = null;
  const blobs: Blob[] = [], seal = () => { if (parts.length) blobs.push(new Blob(parts)); parts = []; };
  const zip = new Zip((error, part) => { if (error) problem = error; else parts.push(part as Uint8Array<ArrayBuffer>); });
  const add = (name: string, data: Uint8Array) => { const entry = new ZipDeflate(name, { level: 6 }); zip.add(entry); entry.push(data, true); };
  const pictures = new Set<string>(), boxes: BoxRec[] = [], stickers = await db.getAll('stickers');
  for (const s of stickers) filesOfStrokes(s.strokes).forEach(f => pictures.add(f));
  for (const i of items) coverFile(i).forEach(f => pictures.add(f));
  for (const i of items) if (i.kind === 'page') {
    const rec = await db.get('docs', i.id);
    if (!rec) continue;
    add(`text/${i.id}.json`, strToU8(toJson(rec.doc)));
    if (rec.jots?.length) add(`marks/${i.id}.json`, strToU8(toJson(rec.jots)));
    for (const f of rec.files) pictures.add(f);
  }
  // Notebook pages first, to know which pictures are on them.
  for (const [i, p] of pages.entries()) {
    const strokes = await strokesOf(p.id);
    for (const s of strokes) if (s.src) pictures.add(s.src);
    if (p.paper.file) pictures.add(p.paper.file);
    for (const b of await boxesOf(p.id)) { boxes.push(b); b.files?.forEach(f => pictures.add(f)); }
    if (strokes.length) add(`ink/${p.id}.json`, strToU8(JSON.stringify(strokes.map(plain))));
    if (i % 20 === 19) { seal(); await new Promise(r => setTimeout(r)); }   // let the screen update
  }
  for (const id of new Set([...pages.flatMap(p => p.slide?.file ?? []), ...pictures])) {
    const f = await storedFile(id);
    if (!f) continue;
    files.push({ id, name: f.name, ...(f.type && { type: f.type }), ...(f.password !== undefined && { password: f.password }) });
    const entry = new ZipPassThrough(placeOf(id, pictures.has(id))), data = f.blob();
    zip.add(entry);
    for (let at = 0; at < f.size; at += PIECE) { entry.push(new Uint8Array(await data.slice(at, at + PIECE).arrayBuffer()), at + PIECE >= f.size); seal(); }
  }
  const head: Contents = { format: FORMAT, version: VERSION, made: new Date().toISOString(), items, pages, files, boxes, stickers: stickers.map(s => ({ ...s, strokes: s.strokes.map(plain) })) };
  add('library.json', strToU8(JSON.stringify(head, null, 1)));
  zip.end(); seal();
  if (problem) throw problem as Error;
  return new Blob(blobs, { type: 'application/zip' });
}

/** Lists the files in a .zip. Each is read only when asked for, so large backups do not fill the memory. */
async function readZip(zip: Blob) {
  const view = async (from: number, to: number) => new DataView(await zip.slice(from, to).arrayBuffer());
  const start = Math.max(0, zip.size - 65_557), tail = await view(start, zip.size), out = new Map<string, { (): Promise<Uint8Array>; blob: () => Promise<Blob> }>();
  let end = tail.byteLength - 22;
  while (end >= 0 && tail.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error('No list of files');
  const size = tail.getUint32(end + 12, true), at = tail.getUint32(end + 16, true), list = await view(at, at + size);
  for (let i = 0; i + 46 <= list.byteLength && list.getUint32(i, true) === 0x02014b50; ) {
    const method = list.getUint16(i + 10, true), packed = list.getUint32(i + 20, true), full = list.getUint32(i + 24, true), name = list.getUint16(i + 28, true), offset = list.getUint32(i + 42, true);
    const raw = async () => { const local = await view(offset, offset + 30), from = offset + 30 + local.getUint16(26, true) + local.getUint16(28, true); return zip.slice(from, from + packed); };
    const read = async () => { const data = new Uint8Array(await (await raw()).arrayBuffer()); return method ? inflateSync(data, { out: new Uint8Array(full) }) : data; };
    // PDFs and pictures are in the .zip as they are, so a big one never has to be in memory as a whole.
    out.set(strFromU8(new Uint8Array(list.buffer, i + 46, name)), Object.assign(read, { blob: async () => method ? new Blob([await read() as Uint8Array<ArrayBuffer>]) : raw() }));
    i += 46 + name + list.getUint16(i + 30, true) + list.getUint16(i + 32, true);
  }
  return out;
}

export interface Restored { added: number; copies: number; same: number }

/**
 * Brings a backup in without ever replacing or removing what is already here. A notebook that
 * exists on this device but differs from the backup is added as a separate copy, right after it.
 * A database is copied as a whole, with its pages, so that the copy can be used like the first.
 */
export async function restoreBackup(file: Blob): Promise<Restored> {
  const files = await readZip(file).catch(() => { throw new Error('This file is not an Inkove backup.'); });
  const list = files.get('library.json');
  if (!list) throw new Error('This file is not an Inkove backup.');
  const head = JSON.parse(strFromU8(await list())) as Contents;
  if (head.format !== FORMAT && head.format !== OLD_FORMAT) throw new Error('This file is not an Inkove backup.');
  if (head.version > VERSION) throw new Error('This backup comes from a newer version of Inkove. Update the app first.');

  await saved();
  const db = await database(), here = new Map((await db.getAll('items')).map(i => [i.id, i]));
  const result: Restored = { added: 0, copies: 0, same: 0 };
  let items: Item[] = [], strokes: StrokeRec[] = [], records: DocRec[] = [], boxes: BoxRec[] = [];
  const pages: PageRec[] = [];
  /** The copies made of notes that are here in another version, and of the pages in them. */
  const copies = new Map<string, string>(), copied = new Set<string>();
  const known = new Set([...here.keys(), ...head.items.map(i => i.id)]);
  const inBackup = new Map(head.items.map(i => [i.id, i])), whole = new Map<string, string>();
  /** The outermost database that something is in, or that it is itself. */
  const baseAround = (item: Item) => { let found: Item | null = null; const seen = new Set<string>(); for (let i: Item | undefined = item; i && !seen.has(i.id); i = i.parent ? inBackup.get(i.parent) : undefined) { seen.add(i.id); if (i.kind === 'base') found = i; } return found; };
  const inTrash = (item: Item) => { const seen = new Set<string>(); for (let i: Item | undefined = item; i && !seen.has(i.id); i = i.parent ? inBackup.get(i.parent) : undefined) { seen.add(i.id); if (i.trashed) return true; } return false; };
  const sets = new Map<Item, Item[]>();
  for (const i of head.items) if (i.kind === 'page' || i.kind === 'base') { const b = baseAround(i); if (b && here.has(b.id)) sets.set(b, [...sets.get(b) ?? [], i]); }
  // What makes a database different is a name, a detail, a column or a view, or what is written on one of its pages.
  const facts = (i: Item) => JSON.stringify(Object.entries(i).filter(([k, v]) => v !== null && (k === 'title' || /^[pfv]:/.test(k))).sort(([a], [b]) => a < b ? -1 : 1));
  const written = async (id: string) => { const read = async (name: string) => { const f = files.get(`${name}/${id}.json`); return f ? strFromU8(await f()) : null; }; return { text: await read('text'), marks: await read('marks') ?? '[]' }; };
  for (const [base, all] of sets) {
    let other = false;
    for (const i of all) {
      const mine = here.get(i.id);
      if (!mine || inTrash(i)) continue;
      if (facts(mine) !== facts(i)) { other = true; break; }
      const { text, marks } = await written(i.id), doc = text === null ? undefined : await db.get('docs', i.id);
      if (text !== null && doc && (toJson(doc.doc) !== text || toJson(doc.jots ?? []) !== marks)) { other = true; break; }
    }
    if (other) for (const i of all) if (i === base || !inTrash(i)) whole.set(i.id, newId());
  }
  for (const [id, twin] of whole) { copies.set(id, twin); copied.add(twin); }
  for (const item of head.items) {
    const twin = whole.get(item.id);
    if (twin) {
      const top = !item.parent || !whole.has(item.parent), { text, marks } = await written(item.id);
      items.push({ ...item, id: twin, trashed: null, parent: top ? item.parent && known.has(item.parent) ? item.parent : null : whole.get(item.parent!)!, ...(top && { order: item.order + 0.5, title: `${item.title || 'Untitled'} (from backup)` }) });
      if (text !== null) records.push(recordFor(twin, docFrom(text), jotsFrom(marks)));
      if (top) result.copies++;
      continue;
    }
    const existing = here.get(item.id), parent = item.parent && known.has(item.parent) ? item.parent : null;
    if (item.kind === 'folder' || item.kind === 'base') {
      if (existing && item.kind === 'base') result.same++;
      if (!existing) { items.push({ ...item, parent }); result.added++; }
      continue;
    }
    if (item.kind === 'page') {
      const read = async (name: string) => { const f = files.get(`${name}/${item.id}.json`); return f ? strFromU8(await f()) : null; };
      const text = await read('text'), marks = await read('marks') ?? '[]', mine = existing && await db.get('docs', item.id);
      if (existing && (text === null || (mine && toJson(mine.doc) === text && toJson(mine.jots ?? []) === marks))) { result.same++; continue; }
      const id = existing ? newId() : item.id;
      if (existing) { copies.set(item.id, id); copied.add(id); }
      items.push(existing ? { ...item, id, parent, trashed: null, order: item.order + 0.5, title: `${item.title || 'Untitled'} (from backup)` } : { ...item, parent });
      if (text !== null) records.push(recordFor(id, docFrom(text), jotsFrom(marks)));
      if (existing) result.copies++; else result.added++;
      continue;
    }
    const itsPages = head.pages.filter(p => p.notebook === item.id), itsBoxes = (head.boxes ?? []).filter(b => itsPages.some(p => p.id === b.page));
    const ink = new Map<string, PlainStroke[]>();
    for (const p of itsPages) {
      const f = files.get(`ink/${p.id}.json`);
      ink.set(p.id, f ? JSON.parse(strFromU8(await f())) as PlainStroke[] : []);
    }
    if (existing && await sameInk(item.id, itsPages, ink, itsBoxes)) { result.same++; continue; }
    if (!existing) {
      items.push({ ...item, parent });
      for (const p of itsPages) {
        // A page that is in another notebook by now stays there as it is, and this notebook gets a copy of what it was.
        const now = await db.get('pages', p.id), moved = !!now && now.notebook !== item.id, id = moved ? newId() : p.id;
        if (moved) { copies.set(p.id, id); copied.add(id); }
        pages.push({ ...p, id });
        for (const s of ink.get(p.id)!) strokes.push({ ...s, id: moved ? newId() : s.id, page: id, pts: Float32Array.from(s.pts) });
        for (const b of itsBoxes) if (b.page === p.id) { const at = await db.get('boxes', b.id); boxes.push({ ...b, id: moved || (at && at.page !== id) ? newId() : b.id, page: id }); }
      }
      result.added++;
    } else {
      const id = newId();
      copies.set(item.id, id); copied.add(id);
      items.push({ ...item, id, parent, trashed: null, order: item.order + 0.5, title: `${item.title || 'Untitled'} (from backup)` });
      for (const p of itsPages) {
        const page = { ...p, id: newId(), notebook: id };
        pages.push(page); copies.set(p.id, page.id); copied.add(page.id);
        for (const s of ink.get(p.id)!) strokes.push({ ...s, id: newId(), page: page.id, pts: Float32Array.from(s.pts) });
        for (const b of itsBoxes) if (b.page === p.id) boxes.push({ ...b, id: newId(), page: page.id });
      }
      result.copies++;
    }
  }
  if (copies.size) {
    // Copies that belong together stay together: a page inside a copied page goes into the copy, and links between them point to the copies.
    items = items.map(i => copied.has(i.id) && i.parent && copies.has(i.parent) ? { ...i, parent: copies.get(i.parent)! } : i);
    records = records.map(d => copied.has(d.id) ? { ...d, doc: relink(d.doc, copies), ...(d.jots && { jots: d.jots.map(j => ({ ...j, strokes: movedStrokes(j.strokes, copies) })) }) } : d);
    strokes = strokes.map(s => copied.has(s.page) ? movedStrokes([s], copies)[0] : s);
    boxes = boxes.map(b => copied.has(b.page) ? { ...b, doc: relink(b.doc, copies) } : b);
  }
  const stickers: StickerRec[] = [];
  for (const s of head.stickers ?? []) if (!await db.getKey('stickers', s.id)) stickers.push({ ...s, strokes: s.strokes.map(x => ({ ...x, page: '', pts: Float32Array.from(x.pts) })) });
  const pictures = new Set([...records.flatMap(d => d.files), ...filesOfStrokes(strokes), ...stickers.flatMap(s => filesOfStrokes(s.strokes)), ...boxes.flatMap(b => b.files ?? []), ...pages.flatMap(p => p.paper.file ?? []), ...items.flatMap(coverFile)]);
  // PDFs and pictures first, one by one. If something fails later, they are only extra files that no page shows.
  const about = new Map(head.files?.map(f => [f.id, f]));
  for (const id of new Set([...pages.flatMap(p => p.slide?.file ?? []), ...pictures])) {
    const f = files.get(placeOf(id, pictures.has(id)));
    if (!f || await storedFile(id)) continue;
    if (!await saveWith([{ name: 'PDF', ...about.get(id), id, data: await f.blob() }])) throw new Error('The backup could not be saved on this device. Nothing was changed.');
  }
  const ok = await save(['items', 'pages', 'strokes', 'docs', 'texts', 'boxes', 'stickers'], tx => {
    for (const b of boxes) void tx.objectStore('boxes').put(b);
    for (const s of stickers) void tx.objectStore('stickers').put(s);
    for (const d of records) { void tx.objectStore('docs').put(d); void tx.objectStore('texts').put(textFor(d.id, d.doc)); }
    for (const i of items) void tx.objectStore('items').put(i);
    for (const p of pages) void tx.objectStore('pages').put(p);
    for (const s of strokes) void tx.objectStore('strokes').put(s);
  });
  if (!ok) throw new Error('The backup could not be saved on this device. Nothing was changed.');
  await loadLibrary();
  return result;
}

// Strokes never change once written, so the same ids in the same places mean the same notebook.
async function sameInk(notebook: string, pages: PageRec[], ink: Map<string, PlainStroke[]>, boxes: BoxRec[]) {
  const mine = await pagesOf(notebook);
  const key = (list: PageRec[]) => [...list].sort((a, b) => a.order - b.order).map(p => [p.id, p.paper.pattern, p.paper.color, p.paper.gap, p.paper.file, p.mark, p.w, p.h, p.grows, p.sheet, p.slide?.file, p.slide?.page].join(':')).join();
  if (key(mine) !== key(pages)) return false;
  for (const p of mine) {
    const ids = new Set((await strokesOf(p.id)).map(s => s.id)), theirs = ink.get(p.id)!;
    if (ids.size !== theirs.length || theirs.some(s => !ids.has(s.id))) return false;
    const typed = (list: BoxRec[]) => JSON.stringify([...list].sort((a, b) => a.order - b.order).map(b => [b.id, b.x, b.y, b.w, b.doc]));
    if (typed(await boxesOf(p.id)) !== typed(boxes.filter(b => b.page === p.id))) return false;
  }
  return true;
}
