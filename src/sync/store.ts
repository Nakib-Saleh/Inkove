// Reading changes to send to other devices, and saving changes that came from them.
//
// Folders, notebook pages and strokes simply take the latest change. Typed pages count their versions
// on each device: a version that includes this one replaces it, and two versions made apart from
// each other are merged, so that what was written on both is kept.
import { coverFile, database, filesOfPage, filesOfStrokes, reading, save, SYNCED, type Base, type Fields, type Meta, type Store, type Synced, type Tx, type Versions } from '../data/db';
import { docWithInk, jotsWithInk, recordFor, textFor } from '../data/docs';
import type { BoxRec, DocJson, Item, Jot, PageRec, StickerRec, StrokeRec } from '../data/types';
import { device, see, tick } from './clock';
import { mergePage, type PageVersion } from './merge';

/** One change as it travels between devices. `d` marks a deletion; `n` is a typed page's versions. */
export interface Rec { k: string; c: string; d?: 1; v?: unknown; n?: Versions; f?: Fields }
const STORES: Record<string, Synced> = Object.fromEntries(Object.entries(SYNCED).map(([s, k]) => [k, s as Synced]));
const split = (k: string): [Synced, string] => [STORES[k[0]], k.slice(2)];
export const keyFor = (store: Synced, id: string) => `${SYNCED[store]}/${id}`;

/* ---------- versions of typed pages ---------- */
/** Whether version `a` includes `b` (newer), is included in it (older), equals it, or neither. */
export function compare(a: Versions = {}, b: Versions = {}): 'same' | 'newer' | 'older' | 'apart' {
  let more = false, less = false;
  for (const d of new Set([...Object.keys(a), ...Object.keys(b)])) { const x = a[d] ?? 0, y = b[d] ?? 0; if (x > y) more = true; if (x < y) less = true; }
  return more && less ? 'apart' : more ? 'newer' : less ? 'older' : 'same';
}
const joined = (a: Versions = {}, b: Versions = {}) => { const out = { ...a }; for (const [d, n] of Object.entries(b)) out[d] = Math.max(out[d] ?? 0, n); return out; };
const within = (inner: Versions, outer: Versions) => { const c = compare(outer, inner); return c === 'newer' || c === 'same'; };
const size = (v: Versions) => Object.values(v).reduce((a, b) => a + b, 0);

/* ---------- reading ---------- */
const STORE_LIST = ['meta', 'items', 'pages', 'strokes', 'docs', 'boxes', 'stickers'] as const;
/** The current state of these records, ready to send. */
export async function collect(keys: string[]): Promise<Rec[]> {
  const tx = (await database()).transaction(STORE_LIST), out: Rec[] = [];
  await Promise.all(keys.map(async k => {
    const m = await tx.objectStore('meta').get(k);
    if (!m) return;
    if (m.d) { out.push({ k, c: m.c, d: 1 }); return; }
    const [store, id] = split(k), v = await tx.objectStore(store).get(id);
    if (!v) return;
    out.push({ k, c: m.c, v: store === 'docs' ? { doc: (v as { doc: DocJson }).doc, jots: (v as { jots?: Jot[] }).jots ?? [] } : v, ...(m.v && { n: m.v }), ...(m.f && { f: m.f }) });
  }));
  return out;
}
/** Gives the browser a moment, for a finger or the pen, during work on every record. */
export const breathe = () => new Promise<void>(r => setTimeout(r, 0));
/** How many records are read or looked at between two moments for the browser. */
export const STEP = 4000;
/** Every record's time. Read in parts: with many strokes, reading all at once would keep the app from answering a touch. */
export async function allMeta(): Promise<Meta[]> {
  const out: Meta[] = [];
  for (let from: IDBKeyRange | undefined; ;) {
    const part = await reading(db => db.getAll('meta', from, STEP));
    for (const m of part) out.push(m);
    if (part.length < STEP) return out;
    from = IDBKeyRange.lowerBound(part[part.length - 1].k, true);
    await breathe();
  }
}
/** Changes made here that are not in the cloud yet. */
export async function pendingKeys(): Promise<string[]> { return (await database()).getAllKeysFromIndex('meta', 'pending'); }
/** Marks changes as being in the cloud, unless they changed again meanwhile. */
export async function sent(recs: Rec[]) {
  await save(['meta'], tx => {
    for (const r of recs) void tx.objectStore('meta').get(r.k).then(m => { if (m?.p && m.c === r.c) { delete m.p; void tx.objectStore('meta').put(m); } });
  }, true);
}

/** A short summary of everything here: devices compare it to find what differs. */
export const BUCKETS = 64;
const hash = (s: string) => { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); } return h >>> 0; };
export const bucketOf = (k: string) => hash(k) % BUCKETS;
export async function digest(metas: Meta[]): Promise<number[]> {
  const out = new Array<number>(BUCKETS).fill(0);
  for (let i = 0; i < metas.length; i++) {
    const { k, c } = metas[i], b = bucketOf(k);
    out[b] = (out[b] ^ hash(`${k}|${c}`)) >>> 0;
    if (i % STEP === STEP - 1) await breathe();
  }
  return out;
}

/* ---------- earlier versions of typed pages ---------- */
const lastNoted = new Map<string, number>();
/** Versions of pages that were just sent, kept in memory: the other device may be changing exactly one of them. */
const recent = new Map<string, Base['list']>();
/** Keeps a version of a page that another device now has, to merge against later. */
function addBase(tx: Tx, id: string, entry: Base['list'][number], old: Base | undefined) {
  const list = [entry, ...(old?.list ?? []).filter(e => compare(e.v, entry.v) !== 'same')].slice(0, 3);
  void tx.objectStore('bases').put({ id, list });
}
/** Notes pages that were just sent. They are stored at most every 15 seconds for each page. */
export async function noteSent(recs: Rec[]) {
  for (const r of recs) if (r.k.startsWith('d/') && r.v && r.n) {
    const id = r.k.slice(2), v = r.v as PageVersion;
    recent.set(id, [{ v: r.n, doc: v.doc, jots: v.jots }, ...(recent.get(id) ?? []).filter(e => compare(e.v, r.n) !== 'same')].slice(0, 16));
  }
  const docs = recs.filter(r => r.k.startsWith('d/') && r.v && r.n && Date.now() - (lastNoted.get(r.k) ?? 0) > 15_000);
  if (!docs.length) return;
  for (const r of docs) lastNoted.set(r.k, Date.now());
  await save(['bases'], tx => {
    for (const r of docs) { const id = r.k.slice(2), v = r.v as PageVersion; void tx.objectStore('bases').get(id).then(old => addBase(tx, id, { v: r.n!, doc: v.doc, jots: v.jots }, old)); }
  }, true);
}

/** A typed page's versions as saved here. */
export async function versionsOf(id: string): Promise<Versions> { return (await (await database()).get('meta', `d/${id}`))?.v ?? {}; }
/** The latest version of a page that both this device and one with versions `other` had, if one is kept. */
export async function sharedVersion(id: string, other: Versions): Promise<PageVersion | null> {
  const db = await database(), mine = (await db.get('meta', `d/${id}`))?.v ?? {}, kept = (await db.get('bases', id))?.list ?? [];
  const best = [...recent.get(id) ?? [], ...kept].filter(e => within(e.v, mine) && within(e.v, other)).sort((a, b) => size(b.v) - size(a.v))[0];
  return best ? { doc: docWithInk(best.doc), jots: jotsWithInk(best.jots ?? []) } : null;
}

/* ---------- saving what came from elsewhere ---------- */
export interface Applied {
  items: Item[]; itemsGone: string[];
  pages: PageRec[]; pagesGone: PageRec[];
  strokes: StrokeRec[]; strokesGone: { id: string; page: string }[];
  /** Typed text on notebook pages. */
  boxes: BoxRec[]; boxesGone: { id: string; page: string }[];
  stickers: StickerRec[]; stickersGone: string[];
  docs: { id: string; doc: DocJson; jots: Jot[]; w: string }[]; docsGone: string[];
  /** Merged versions made here, which the other devices need. */
  made: string[];
  /** Typed pages that this device must not merge itself: the other device will. */
  held: string[];
  /** Pictures and PDFs that pages here now show but that are not on this device yet. */
  missing: string[];
  /** Pictures and PDFs that have just come. */
  files: string[];
}
export const nothing = (): Applied => ({ items: [], itemsGone: [], pages: [], pagesGone: [], strokes: [], strokesGone: [], boxes: [], boxesGone: [], stickers: [], stickersGone: [], docs: [], docsGone: [], made: [], held: [], missing: [], files: [] });
const inked = (s: StrokeRec): StrokeRec => ({ ...s, pts: Float32Array.from(s.pts) });
const pageOf = (v: unknown): PageVersion => { const p = v as PageVersion; return { doc: docWithInk(p.doc), jots: jotsWithInk(p.jots ?? []) }; };

/** A typed page edited live with other devices: who with, and which device puts the changes in order. */
export type LiveNow = (id: string) => { with: string[]; lead: string } | null;

/**
 * Saves changes from another device. `merger` says whether this device merges typed pages that
 * were changed on both at once. On a direct connection only one side does, so they agree.
 * `live` tells which pages are edited live with other devices: their changes are already here.
 */
/** The stores that these changes write. Only those wait for them: a batch of strokes doesn't keep a typed page from opening. */
function scopeOf(recs: Rec[]): Store[] {
  const out = new Set<Store>(['meta']);
  for (const r of recs) {
    const [store] = split(r.k);
    if (!store) continue;
    out.add(store);
    if (store === 'docs') { out.add('texts'); out.add('bases'); }
    if (store === 'items') out.add('texts');   // a page that is deleted takes its text for searching along
  }
  return [...out];
}
export async function apply(recs: Rec[], merger = true, live: LiveNow = () => null): Promise<Applied> {
  const out = nothing();
  if (!recs.length) return out;
  let failed: unknown = null;
  const files = new Set<string>();
  const ok = await save(scopeOf(recs), tx => {
    const run = async () => {
      const meta = tx.objectStore('meta');
      for (const r of recs) {
        see(r.c);
        const [store, id] = split(r.k);
        if (!store) continue;
        const m = await meta.get(r.k);
        if (store === 'items' && !r.d && !m?.d && m?.f && r.f && m.c !== r.c) {
          // Both changed details of the same folder or notebook: each detail takes its latest change.
          const mine = await tx.objectStore('items').get(id), theirs = r.v as Item;
          if (mine) {
            const f: Fields = { ...m.f }, merged = { ...mine } as Record<string, unknown>;
            for (const [field, c] of Object.entries(r.f)) if (c > (f[field] ?? '')) { f[field] = c; merged[field] = (theirs as unknown as Record<string, unknown>)[field]; }
            // When a detail changed here is newer, the result is a new change that the other devices need.
            const v = merged as unknown as Item, mineWon = Object.entries(m.f).some(([field, c]) => c > (r.f![field] ?? '')), c = mineWon ? tick() : r.c;
            void tx.objectStore('items').put(v);
            void meta.put({ k: r.k, c, f, s: merged, ...(mineWon && { p: 1 as const }) });
            if (mineWon) out.made.push(r.k);
            out.items.push(v);
            continue;
          }
        }
        if (store !== 'docs' || r.d || m?.d) {
          if (m && m.c >= r.c) continue;   // already have this or something later
          if (r.d) {
            const old = await tx.objectStore(store).get(id) as unknown;
            void tx.objectStore(store).delete(id);
            void meta.put({ k: r.k, c: r.c, d: 1 });
            if (store === 'items') { out.itemsGone.push(id); void tx.objectStore('texts').delete(id); }
            else if (store === 'pages' && old) out.pagesGone.push(old as PageRec);
            else if (store === 'strokes' && old) out.strokesGone.push({ id, page: (old as StrokeRec).page });
            else if (store === 'boxes' && old) out.boxesGone.push({ id, page: (old as BoxRec).page });
            else if (store === 'stickers') out.stickersGone.push(id);
            else if (store === 'docs') { out.docsGone.push(id); void tx.objectStore('texts').delete(id); }
            continue;
          }
          void meta.put({ k: r.k, c: r.c, ...(r.n && { v: r.n }), ...(r.f && { f: r.f, s: r.v as Record<string, unknown> }) });
          if (store === 'items') { const v = r.v as Item; void tx.objectStore('items').put(v); out.items.push(v); }
          else if (store === 'pages') { const v = r.v as PageRec; void tx.objectStore('pages').put(v); out.pages.push(v); filesOfPage(v).forEach(f => files.add(f)); }
          else if (store === 'strokes') { const v = inked(r.v as StrokeRec); void tx.objectStore('strokes').put(v); out.strokes.push(v); if (v.src) files.add(v.src); }
          else if (store === 'boxes') { const v = r.v as BoxRec; void tx.objectStore('boxes').put(v); out.boxes.push(v); v.files?.forEach(f => files.add(f)); }
          else if (store === 'stickers') { const s = r.v as StickerRec, v = { ...s, strokes: s.strokes.map(inked) }; void tx.objectStore('stickers').put(v); out.stickers.push(v); filesOfStrokes(v.strokes).forEach(f => files.add(f)); }
          else if (store === 'docs') { const v = pageOf(r.v); void meta.put({ k: r.k, c: r.c, w: r.c, ...(r.n && { v: r.n }) }); putDoc(tx, id, v, r.c, out, files); addBase(tx, id, { v: r.n ?? {}, ...v }, await tx.objectStore('bases').get(id)); }
          continue;
        }
        // A typed page
        const how = m ? compare(r.n, m.v) : 'newer';
        if (how === 'same' || how === 'older') continue;
        const shared = live(id), news = Object.keys(r.n ?? {}).filter(d => (r.n![d] ?? 0) > (m?.v?.[d] ?? 0));
        if (m && shared && news.every(d => shared.with.includes(d))) {
          // Edited live with the devices this came from: what it says is already on the page here, as steps.
          // When it comes from the device that puts the steps in order, this page has all of it.
          if (news.every(d => d === shared.lead)) {
            void meta.put({ ...m, v: joined(m.v, r.n) });
            addBase(tx, id, { v: r.n ?? {}, ...pageOf(r.v) }, await tx.objectStore('bases').get(id));
          }
          continue;
        }
        const theirs = pageOf(r.v), bases = await tx.objectStore('bases').get(id);
        if (how === 'newer') {
          void meta.put({ k: r.k, c: r.c, v: r.n ?? {}, w: r.c });
          putDoc(tx, id, theirs, r.c, out, files);
          addBase(tx, id, { v: r.n ?? {}, ...theirs }, bases);
          continue;
        }
        if (!merger) { out.held.push(r.k); continue; }
        const rec = await tx.objectStore('docs').get(id), mine: PageVersion = { doc: rec?.doc ?? { type: 'doc', content: [{ type: 'paragraph' }] }, jots: rec?.jots ?? [] };
        // The latest version that both sides already had.
        const base = [...recent.get(id) ?? [], ...bases?.list ?? []].filter(e => within(e.v, m!.v ?? {}) && within(e.v, r.n ?? {})).sort((a, b) => size(b.v) - size(a.v))[0];
        const merged = mergePage(base ? { doc: base.doc, jots: base.jots ?? [] } : null, mine, theirs);
        const all = joined(m!.v, r.n), v = { ...all, [device]: (all[device] ?? 0) + 1 }, c = tick();
        void meta.put({ k: r.k, c, p: 1, v, w: c });
        putDoc(tx, id, merged, c, out, files);
        addBase(tx, id, { v, ...merged }, bases);
        out.made.push(r.k);
      }
    };
    run().catch(error => { failed = error; try { tx.abort(); } catch { /* already over */ } });
  }, true);
  if (!ok || failed) throw failed ?? new Error('Changes from another device could not be saved');
  for (const i of out.items) coverFile(i).forEach(f => files.add(f));
  // Pictures and PDFs that these show and this device doesn't have yet. Only read, so nothing waits for it.
  if (files.size) await reading(async db => { const tx = db.transaction('files'); await Promise.all([...files].map(async f => { if (!await tx.store.getKey(f)) out.missing.push(f); })); });
  return out;
}

function putDoc(tx: Tx, id: string, v: PageVersion, w: string, out: Applied, files: Set<string>) {
  const rec = recordFor(id, v.doc, v.jots);
  void tx.objectStore('docs').put(rec);
  void tx.objectStore('texts').put(textFor(id, v.doc));
  for (const f of rec.files) files.add(f);
  out.docs = out.docs.filter(d => d.id !== id).concat({ id, doc: v.doc, jots: v.jots, w });
}

/* ---------- pictures and PDFs ---------- */
export async function hasFile(id: string) { return !!await (await database()).getKey('files', id); }
export async function readFile(id: string) { return (await database()).get('files', id); }
export async function keepFile(rec: { id: string; name: string; data: ArrayBuffer; type?: string; password?: string }) {
  return save(['files'], tx => { void tx.objectStore('files').put(rec); }, true);
}
/** Every picture and PDF that something here shows. */
export async function usedFiles(): Promise<Set<string>> {
  const db = await database(), out = new Set<string>();
  for (const p of await db.getAll('pages')) filesOfPage(p).forEach(f => out.add(f));
  for (const b of await db.getAll('boxes')) b.files?.forEach(f => out.add(f));
  for (const s of await db.getAll('stickers')) filesOfStrokes(s.strokes).forEach(f => out.add(f));
  for (const d of await db.getAll('docs')) for (const f of d.files) out.add(f);
  for (const i of await db.getAll('items')) coverFile(i).forEach(f => out.add(f));
  const tx = db.transaction('strokes');
  for (let at = await tx.store.openCursor(); at; at = await at.continue()) if (at.value.src) out.add(at.value.src);
  return out;
}
