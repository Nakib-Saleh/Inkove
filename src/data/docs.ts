// What is on typed pages: saving it, its pictures, and searching the words.
import { needFiles, onMoved } from './coming';
import { database, queued, reading, save, stamps } from './db';
import { saveWith, storedFile, used } from './files';
import { getItem, update } from './library';
import { linksOf } from './links';
import { idFor, type DocJson, type DocRec, type FileRec, type Jot, type StrokeRec, type TextRec } from './types';
import { plainMath } from '../text/plain';

/** Everything on a page as plain words. Formulas count too, so "sigma" finds \sigma. */
export function wordsOf(doc: DocJson, math = (tex: string) => tex): string {
  const out: string[] = [], blocks = new Set(['paragraph', 'heading', 'toggle_title', 'code_block', 'raw', 'math_block', 'divider']);
  const walk = (n: DocJson) => {
    if (n.text) out.push(n.text);
    else if (n.type === 'math' || n.type === 'math_block') out.push(math(String(n.attrs?.tex ?? '')));
    else if (n.type === 'hard_break') out.push(' ');
    n.content?.forEach(walk);
    if (blocks.has(n.type)) out.push('\n');
  };
  walk(doc);
  return out.join('').replace(/\n{2,}/g, '\n').trim();
}
export function filesOf(doc: DocJson): string[] {
  const out = new Set<string>(), walk = (n: DocJson) => { const src = n.attrs?.src; if (n.type === 'image' && typeof src === 'string' && src.startsWith('file:')) out.add(src.slice(5)); n.content?.forEach(walk); };
  walk(doc);
  return [...out];
}
/** The first handwriting near the top of a page. */
const inkIn = (doc: DocJson) => doc.content?.slice(0, 20).map(n => n.type === 'ink' ? n.attrs!.strokes as StrokeRec[] : []).find(s => s.length);
export const textFor = (id: string, doc: DocJson): TextRec => ({ id, text: wordsOf(doc), start: wordsOf({ ...doc, content: doc.content?.slice(0, 20) }, plainMath).slice(0, 420), ...(inkIn(doc) && { ink: true }), links: linksOf(doc) });
/** Pictures placed like handwriting, in blocks and in notes on the text. */
export function placedFiles(doc: DocJson, jots: Jot[] = []): string[] {
  const out = new Set<string>(), add = (strokes: StrokeRec[] | undefined) => strokes?.forEach(s => { if (s.src) out.add(s.src); });
  const walk = (n: DocJson) => { if (n.type === 'ink') add(n.attrs?.strokes as StrokeRec[]); n.content?.forEach(walk); };
  walk(doc); jots.forEach(j => add(j.strokes));
  return [...out];
}
/** `files` are all the pictures the page shows, so they are kept and backed up with it. */
export const recordFor = (id: string, doc: DocJson, jots: Jot[] = []): DocRec => ({ id, doc, files: [...new Set([...filesOf(doc), ...placedFiles(doc, jots)])], ...(jots.length && { jots }) });

export async function readPage(id: string): Promise<DocRec | undefined> { await queued(); return reading(db => db.get('docs', id)); }
export const readDoc = async (id: string): Promise<DocJson | null> => (await readPage(id))?.doc ?? null;

/** A page or its handwriting as JSON, with the ink as plain numbers. */
export const toJson = (what: DocJson | Jot[]) => JSON.stringify(what, (_, v: unknown) => ArrayBuffer.isView(v) ? Array.from(v as Float32Array, n => Math.round(n * 100) / 100) : v);
const inked = (s: StrokeRec): StrokeRec => ({ ...s, pts: Float32Array.from(s.pts) });
/** Handwriting read from JSON, with its points as numbers again. */
export const jotsWithInk = (jots: Jot[]) => jots.map(j => ({ ...j, strokes: j.strokes.map(inked) }));
export function docWithInk(doc: DocJson): DocJson {
  const walk = (n: DocJson): DocJson => n.type === 'ink' ? { ...n, attrs: { ...n.attrs, strokes: (n.attrs!.strokes as StrokeRec[]).map(inked) } } : n.content ? { ...n, content: n.content.map(walk) } : n;
  return walk(doc);
}
export const jotsFrom = (json: string) => jotsWithInk(JSON.parse(json) as Jot[]);
export const docFrom = (json: string) => docWithInk(JSON.parse(json) as DocJson);

// Another tab may have the same page open. It is told, so that it doesn't write an older version over this one.
const other = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('inkove-pages');
export function onOtherTab(f: (id: string) => void) {
  const hear = (e: MessageEvent<string>) => f(e.data);
  other?.addEventListener('message', hear);
  return () => other?.removeEventListener('message', hear);
}
export interface Version { doc: DocJson; jots: Jot[] }
/**
 * For a save that must not write over a version it hasn't seen: the stamp it last saw, that version, and how to merge.
 * `w` is null while the stamp of the version the page was opened at is still being read: then `was`, that version as it
 * was saved, tells whether the page was saved elsewhere since.
 */
export interface Check { w: string | null; was?: Version | null; base: Version; merge: (base: Version, mine: Version, theirs: Version) => Version }
/** What was saved, with its stamp. `found` is the stamp of a version that was there instead of the expected one, and merged in. */
export interface Saved extends Version { w: string; found: string | null }
/** The stamp of a page as saved now. It changes whenever what the page says does. */
export async function pageStamp(id: string) { await queued(); const m = await reading(db => db.get('meta', `d/${id}`)); return m ? m.w ?? m.c : ''; }

/**
 * `check` is asked for when the save is written, not when it is asked for: a save that was still being written then has
 * told by that time what it wrote, and that is no change from somewhere else.
 */
export async function saveDoc(id: string, doc: DocJson, jots: Jot[] = [], checking?: () => Check): Promise<Saved | null> {
  if (!getItem(id)) return null;
  let out: Saved = { doc, jots, w: '', found: null };
  const ok = await save(['docs', 'texts'], tx => {
    const put = () => {
      void tx.objectStore('docs').put(recordFor(id, out.doc, out.jots));
      void tx.objectStore('texts').put(textFor(id, out.doc));
      out.w = stamps.get(`d/${id}`) ?? '';
    };
    if (!checking) { put(); return; }
    void tx.objectStore('meta').get(`d/${id}`).then(async m => {
      const w = m ? m.w ?? m.c : '', check = checking();
      if (m && !m.d && w !== check.w) {
        // Another device or tab saved this page since: what was saved there stays.
        const rec = await tx.objectStore('docs').get(id), was = check.w === null ? check.was : null;
        const since = !was || !rec || JSON.stringify(rec.doc) !== JSON.stringify(was.doc) || JSON.stringify(rec.jots ?? []) !== JSON.stringify(was.jots);
        if (rec && since) out = { ...check.merge(check.base, { doc, jots }, { doc: rec.doc, jots: rec.jots ?? [] }), w: '', found: w };
      }
      put();
    });
  });
  if (!ok) return null;
  update(id, { updated: Date.now() }); other?.postMessage(id);
  return out;
}

export async function textOf(id: string) { return (await (await database()).get('texts', id))?.text ?? ''; }
/** How a page starts, for its cover. */
export async function startOf(id: string): Promise<{ text: string; ink: StrokeRec[] }> {
  const db = await database(), rec = await db.get('texts', id), doc = rec?.ink && await db.get('docs', id);
  return { text: rec?.start ?? '', ink: doc ? inkIn(doc.doc) ?? [] : [] };
}
export async function allTexts() { return new Map((await (await database()).getAll('texts')).map(t => [t.id, t.text])); }

/** Typed text on a page of a notebook. */
export interface Written { page: string; text: string }
/** The typed text in every notebook, by the notebook's id, in the order of its pages. */
export async function typedTexts(): Promise<Map<string, Written[]>> {
  const db = await database(), boxes = await db.getAll('boxes'), out = new Map<string, Written[]>();
  if (!boxes.length) return out;
  const tx = db.transaction('pages'), pages = new Map((await Promise.all([...new Set(boxes.map(b => b.page))].map(id => tx.store.get(id)))).flatMap(p => p ? [[p.id, p] as const] : []));
  const at = (page: string) => pages.get(page)?.order ?? 0;
  for (const b of boxes.sort((x, y) => at(x.page) - at(y.page) || x.y - y.y)) { const p = pages.get(b.page); if (p) out.set(p.notebook, [...out.get(p.notebook) ?? [], { page: b.page, text: b.text }]); }
  return out;
}

/* ---------- pictures ---------- */
const TYPES: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', avif: 'image/avif', bmp: 'image/bmp' };
export const pictureType = (name: string) => TYPES[/\.(\w+)$/.exec(name)?.[1].toLowerCase() ?? ''];
export const endingFor = (type = '') => Object.entries(TYPES).find(([k, t]) => t === type && k !== 'jpeg')?.[0] ?? 'png';

/** Photos from a camera are far bigger than a screen needs, so big ones are made smaller. */
async function fitted(file: Blob): Promise<Blob> {
  const MOST = 2400;
  if (/svg|gif/.test(file.type)) return file;
  try {
    const picture = await createImageBitmap(file), { width, height } = picture, scale = MOST / Math.max(width, height);
    if (scale >= 1 && file.size < 3e6) { picture.close(); return file; }
    const c = document.createElement('canvas');
    c.width = Math.round(width * Math.min(1, scale)); c.height = Math.round(height * Math.min(1, scale));
    c.getContext('2d')!.drawImage(picture, 0, 0, c.width, c.height);
    picture.close();
    // PNGs may have see-through parts, which JPEG can't hold.
    const small = await new Promise<Blob | null>(r => c.toBlob(r, file.type === 'image/png' ? 'image/png' : 'image/jpeg', 0.88));
    return small && small.size < file.size ? small : file;
  } catch { return file; }
}
/** Gets a picture ready to be stored. Gives null if it isn't a picture. */
export async function pictureRec(file: Blob, name: string): Promise<FileRec | null> {
  const type = file.type.startsWith('image/') ? file.type : pictureType(name);
  if (!type) return null;
  const small = await fitted(file.type === type ? file : new Blob([file], { type })), data = await small.arrayBuffer();
  return { id: await idFor(data), name: name || 'Picture', data, type: small.type || type };
}
/** Stores a picture and gives the address to use on a page, or null if it isn't a picture. */
export async function addPicture(file: File): Promise<string | null> {
  const rec = await pictureRec(file, file.name);
  return rec && await saveWith([rec]) ? `file:${rec.id}` : null;
}
/** An address that the browser can show. `small`: only a small copy of the picture is on this device, and the picture itself is this big. */
export interface Address { url: string; small?: { w: number; h: number } }
const shown = new Map<string, Promise<Address | null>>();
/** Where a stored picture can be read. Null when neither the picture nor a small copy of it is on this device. */
export function pictureUrl(id: string): Promise<Address | null> {
  let at = shown.get(id);
  if (!at) shown.set(id, at = read(id).then(a => { if (!a) shown.delete(id); return a; }, () => { shown.delete(id); return null; }));
  return at;
}
async function read(id: string): Promise<Address | null> {
  const f = await storedFile(id);
  if (f) return { url: URL.createObjectURL(f.blob()) };
  const s = await (await database()).get('thumbs', id);
  return s ? { url: URL.createObjectURL(new Blob([s.data], { type: 'image/jpeg' })), small: { w: s.w ?? 0, h: s.h ?? 0 } } : null;
}
/** Something that is open shows this picture: it is noted, and asked for when it is not here. */
export const showing = (id: string, here: boolean) => { if (here) used(id); else needFiles([id]); };
onMoved(ids => ids.forEach(id => shown.delete(id)));
