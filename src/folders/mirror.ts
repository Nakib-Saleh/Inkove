// Keeps an Inkove folder and a folder on the computer the same, both ways, so that AI tools there can work on the notes.
//
// Each pass first reads what changed in the folder since the last one, and puts it into Inkove: changed files, new files,
// files that were moved or renamed, and files that were deleted. Then it writes every note that changed in Inkove. What
// was written last is remembered for each file (state.ts), so that a change to a file is merged with what changed in
// Inkove meanwhile, as a change from another device is. Handwriting is never lost: it can't be changed from a file.
import { boxesOn, pagesOf, queued, reading, save, strokesOf } from '../data/db';
import { readPage, recordFor, saveDoc, textFor, wordsOf, endingFor, filesOf } from '../data/docs';
import { saveWith, storedFile, type Stored } from '../data/files';
import { addNotebook, addPages, allItems, canMove, childrenOf, create, getItem, inTrash, lastInk, lastPaper, rename, restore, trail, trash, update } from '../data/library';
import { ownBook } from '../data/own-notebook';
import { cardOf, pageOf } from '../ink/box-link';
import { Ink } from '../ink/ink';
import { pictureScale } from '../ink/picture-scale';
import { placeFor, placesIn, readingOrder, wholeOf } from '../ink/places';
import { hits, join, type Box } from '../ink/stroke';
import { typedInk } from '../ink/typed';
import { A4, newId, sheetOf, type BoxRec, type DocJson, type FileRec, type Item, type PageRec, type Paper, type StrokeRec } from '../data/types';
import { windowOf, type Win } from '../data/window-id';
import { tableOf } from '../base/markdown';
import { tellRemote } from '../sync/events';
import { keyOf, mergePage, type PageVersion } from '../sync/merge';
import type { Applied } from '../sync/store';
import { around, firstOf, placeKey, roomIn, shifted, spotFor, writeBoard, type PlaceOut } from './board-file';
import type { Disk, Entry, Listing } from './disk';
import { drawSvg, frameOf } from './drawing';
import { GUIDE_VERSION, withGuide } from './guide';
import { dirOf, GUIDES, kindOf, plan, relative, safeName, stemOf, type Kind, type Planned } from './names';
import { PICTURE_RES, readNotebook, short, textDoc, tidy, writeNotebook, type InkPart, type PagePart, type PicturePart, type Pos, type TextPart } from './notebook-file';
import { fileTitle, fileToPage, hashOf, keptIn, pageToFile, resolvePath } from './page-file';
import { addChange, keyFor, knownFiles, markUndone, putFiles, putLink, type BookWritten, type Change, type Known, type Link, type Undo } from './state';

/** What has to be made in the browser: pictures, and notebooks from PDFs. The tests give their own. */
export interface Tools {
  ink(strokes: StrokeRec[]): Promise<Blob>;
  /** What a window shows, or null when its page is gone. */
  window(win: Win): Promise<Blob | null>;
  /** A page of a notebook as it looks: a JPEG for a page with a PDF page or a picture as paper, or else a PNG. */
  page(page: PageRec, jpeg: boolean): Promise<Blob>;
  /** Draws parts of a whiteboard as it looks now, `res` pixels for each unit. `hide`: slides and cards that AI may not see. */
  board(page: PageRec, hide: string[]): Promise<(area: Box, res: number, jpeg: boolean) => Promise<Blob>>;
  /** A picture made ready to keep, with its size, or null when it isn't one. */
  picture(data: Blob, name: string): Promise<{ rec: FileRec; w: number; h: number } | null>;
  /** A PDF made into a notebook in `parent`, or added at the end of the notebook `into`. */
  pdf(file: File, parent: string, into: string | null): Promise<{ book: string; pages: PageRec[] | null } | null>;
}

export type State = 'ready' | 'working' | 'paused' | 'lost' | 'denied' | 'big' | 'trashed' | 'failed';
export interface Status { state: State; at: number; note?: string }

/** A file that changed this recently may still be being written. */
const SETTLE = 1500;
/** When this many notes disappear at once, the owner is asked first. */
const ASK_AT = 3, ASK_SHARE = 0.25, ASK_ALWAYS = 10;
/** Pictures of notebook pages made in one pass at most; the rest follow in the next. */
const RENDERS = 6;
const EMPTY: DocJson = { type: 'doc', content: [{ type: 'paragraph' }] };
const low = (s: string) => s.toLowerCase();
const nameOf = (path: string) => path.slice(path.lastIndexOf('/') + 1);
const depth = (path: string) => path.split('/').length;
const none = (): Applied => ({ items: [], itemsGone: [], pages: [], pagesGone: [], strokes: [], strokesGone: [], boxes: [], boxesGone: [], stickers: [], stickersGone: [], docs: [], docsGone: [], made: [], held: [], missing: [] });
/** Lets the screen be drawn between pictures. */
const breathe = () => new Promise(r => setTimeout(r, 0));

/** How alike two texts are, by the lines they share: 1 when the same, 0 when nothing is shared. */
const pageIds = (text: string) => new Set([...text.matchAll(/<!--\s*(?:page|place)\b[^>]*?\bid=(\w+)/gi)].map(m => m[1].toLowerCase()));
function similarity(a: string, b: string) {
  const lines = (s: string) => new Set(s.split('\n').map(l => l.trim()).filter(l => l.length > 3 && !l.startsWith('<!--')));
  const x = lines(a), y = lines(b);
  if (!x.size || !y.size) return 0;
  let same = 0;
  for (const l of x) if (y.has(l)) same++;
  return same / (x.size + y.size - same);
}
/** "Week 3 2" is still the name "Week 3": the number only keeps two files apart. */
const numbered = (stem: string, title: string) => new RegExp(`^${safeName(title).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}( \\d+)?$`, 'i').test(stem);
/** Everything on a page that keeps a picture of it from being the same: its size and paper, its ink and its typed text. */
async function prints(ids: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!ids.length) return out;
  await reading(async db => {
    const tx = db.transaction(['pages', 'strokes', 'boxes']), strokes = tx.objectStore('strokes').index('page'), boxes = tx.objectStore('boxes').index('page'), pages = tx.objectStore('pages');
    await Promise.all(ids.map(async id => {
      const [page, keys, typed] = await Promise.all([pages.get(id), strokes.getAllKeys(id), boxes.getAll(id)]);
      if (page) out.set(id, hashOf(JSON.stringify([page.w, page.h, page.paper, page.slide ?? null, keys.sort(), typed.map(b => `${b.id}:${b.x}:${b.y}:${b.w}:${hashOf(keyOf(b.doc))}`).sort()])));
    }));
  });
  return out;
}
/** The stamps of typed pages: they change whenever what a page says does. */
async function docStamps(ids: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!ids.length) return out;
  await queued();
  await reading(async db => { const tx = db.transaction('meta'); await Promise.all(ids.map(async id => { const m = await tx.store.get(`d/${id}`); out.set(id, m ? m.w ?? m.c : ''); })); });
  return out;
}

/* ---------- placing typed text on notebook pages ---------- */
/** How far apart the lines of lined paper are: as in box-dom.ts, where typed text is shown on them. */
const lineGap = (paper: Paper) => paper.file || (paper.pattern !== 'lined' && paper.pattern !== 'cornell') ? 0 : [23, 28, 34][paper.gap === 'narrow' ? 0 : paper.gap === 'wide' ? 2 : 1];
function onLine(page: PageRec, y: number) {
  const gap = lineGap(page.paper);
  if (!gap) return Math.max(0, y);
  const top = page.paper.pattern === 'cornell' ? Math.floor(Math.max(0, y) / sheetOf(page)) * sheetOf(page) : 0, off = gap / 2 - 10;
  return top + Math.max(0, Math.round((y - top - off) / gap)) * gap + off;
}
/** About how tall typed text is. It is measured when the page is shown. */
function tallness(md: string, w: number, paper: Paper) {
  const line = lineGap(paper) || 24, per = Math.max(10, Math.floor(w / 8.5));
  let lines = 0;
  for (const l of md.split('\n')) lines += Math.max(1, Math.ceil(l.length / per));
  return Math.round(Math.max(line, lines * line));
}
const units = (p: Pos | undefined, of: number) => p === undefined ? undefined : p.pct ? p.v / 100 * of : p.v;
const plainPaper = (p: Paper, pattern = p.pattern): Paper => ({ pattern, color: p.color, ...(p.gap && { gap: p.gap }) });
/** How far down a page something is written already. */
async function bottomOf(page: PageRec, boxes: BoxRec[]) {
  let bottom = 0;
  for (const s of await strokesOf(page.id)) for (let i = 1; i < s.pts.length; i += 3) bottom = Math.max(bottom, s.pts[i] + (s.src ? 0 : s.size));
  for (const b of boxes) if (b.page === page.id) bottom = Math.max(bottom, b.y + b.h);
  return bottom;
}

const hiddenFromAi = (i: Item) => !!i.noAi || trail(i).some(f => f.noAi);

/* ---------- things on whiteboards ---------- */
const tenth = (v: number) => Math.round(v * 10) / 10;
const moved = (s: StrokeRec, dx: number, dy: number): StrokeRec => dx || dy ? { ...s, pts: s.pts.map((v, i) => i % 3 === 0 ? v + dx : i % 3 === 1 ? v + dy : v) } : s;
const hasMore = (part: PagePart) => !!(part.texts.length || part.pictures.length || part.drawings?.length);
/** What ink and typed text cover together. */
function spanOf(strokes: StrokeRec[], boxes: BoxRec[]): Box | null {
  const all = [...strokes.map(s => new Ink(s).box), ...boxes.map(b => ({ x0: b.x, y0: b.y, x1: b.x + b.w, y1: b.y + b.h }))];
  return all.length ? all.reduce(join) : null;
}

interface Pass {
  /** The files and folders there now, by their paths in small letters. */
  files: Map<string, Entry>; dirs: Set<string>;
  texts: Map<string, string>;
  /** What changed in Inkove because of the folder, to undo. */
  parts: Undo[]; titles: string[];
  /** Some files are still being written. */
  later: boolean;
}
interface Edit { k: Known; f: Entry; text: string; oldDir?: string }
interface Plan { list: Planned[]; byItem: Map<string, Planned>; byFile: Map<string, Planned>; byDir: Map<string, Planned> }

/** The name of a group of places looks like any big heading in a file. Changed there, it stays the name of the group. */
const asTitle = (doc: DocJson, was: DocJson): DocJson => {
  const [a, ...rest] = doc.content ?? [], b = was.content?.[0];
  return b?.type === 'heading' && b.attrs?.level === 0 && a?.type === 'heading' && a.attrs?.level === 1 ? { ...doc, content: [{ ...a, attrs: { ...a.attrs, level: 0 } }, ...rest] } : doc;
};
export class Mirror {
  status: Status = { state: 'ready', at: 0 };
  readonly onStatus = new Set<(s: Status) => void>();
  private files = new Map<string, Known>();
  private changed = new Set<string>();
  private dropped = new Set<string>();
  /** Notes to write again, also when nothing seems to have changed in Inkove. */
  private redo = new Set<string>();
  /** Where each note was written in the last pass, with its name: what links to it is written again when that changes. */
  private lastPlan = new Map<string, string>();
  private running: Promise<void> | null = null;
  /**
   * The drawings each notebook got from its file lately, by what they say. A file saved again before Inkove wrote it
   * back still has them: they are not drawn a second time.
   */
  private drew = new Map<string, string[]>();
  private again = false;
  private full = true;
  private cached: { items: Item[]; version: number; p: Pass | null; plan: Plan } | null = null;
  private version = 0;
  /** The pass going on now. */
  private p: Pass | null = null;

  private constructor(public link: Link, readonly disk: Disk, readonly tools: Tools, readonly now: () => number) {}
  static async open(link: Link, disk: Disk, tools: Tools, now = () => Date.now()) {
    const m = new Mirror(link, disk, tools, now);
    for (const k of await knownFiles(link.id)) m.files.set(k.k, k);
    m.lastPlan = new Map(Object.entries(link.plan ?? {}));
    m.redo = new Set(link.redo ?? []);
    return m;
  }

  /** Brings both sides up to date. `full` looks at every note in Inkove, not only at those known to have changed. */
  run(full = false): Promise<void> {
    this.full ||= full;
    if (this.running) { this.again = true; return this.running; }
    const go = async () => {
      try {
        do {
          this.again = false;
          const all = this.full;
          this.full = false;
          try { await this.pass(all); } catch (error) { this.failed(error); break; }
        } while (this.again);
      } finally { this.running = null; }
    };
    return this.running = go();
  }
  private set(state: State, note?: string) {
    this.status = { state, at: this.now(), ...(note && { note }) };
    this.onStatus.forEach(f => f(this.status));
  }
  private failed(error: unknown) {
    const name = error instanceof DOMException ? error.name : '';
    if (name === 'NotFoundError') this.set('lost');
    else if (name === 'NotAllowedError' || name === 'SecurityError') this.set('denied');
    else { console.error(error); this.set('failed', error instanceof Error ? error.message : String(error)); }
  }

  /* ---------- what is known about the files ---------- */
  private get(path: string) { return this.files.get(keyFor(this.link.id, path)); }
  private keep(k: Omit<Known, 'k' | 'link'>) {
    const full: Known = { ...k, k: keyFor(this.link.id, k.path), link: this.link.id };
    this.files.set(full.k, full); this.changed.add(full.k); this.dropped.delete(full.k); this.version++;
    return full;
  }
  private forget(k: Known) { this.files.delete(k.k); this.dropped.add(k.k); this.changed.delete(k.k); this.version++; }
  private touch(k: Known, f: Entry, text?: string) { this.keep({ ...k, size: f.size, time: f.time, ...(text !== undefined && { text, hash: hashOf(text) }) }); }
  private async text(p: Pass, path: string) {
    let t = p.texts.get(low(path));
    if (t === undefined) p.texts.set(low(path), t = (await (await this.disk.read(path)).text()).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n'));
    return t;
  }
  private notes() { const out = new Map<string, Known>(); for (const k of this.files.values()) if (k.role === 'note' && k.item) out.set(k.item, k); return out; }
  private async saveKnown() {
    const put = [...this.changed].flatMap(k => this.files.get(k) ?? []), gone = [...this.dropped];
    this.changed.clear(); this.dropped.clear();
    await putFiles(put, gone);
    const plan = Object.fromEntries(this.lastPlan), redo = [...this.redo];
    if (JSON.stringify(plan) !== JSON.stringify(this.link.plan ?? {}) || JSON.stringify(redo) !== JSON.stringify(this.link.redo ?? [])) { this.link = { ...this.link, plan, redo }; await putLink(this.link); }
  }

  /** Where every note goes now. */
  private plan(): Plan {
    const items = allItems(), p = this.p;
    if (this.cached && this.cached.items === items && this.cached.version === this.version && this.cached.p === p) return this.cached.plan;
    const root = getItem(this.link.id)!, notes = this.notes();
    const taken = (dir: string) => {
      const out = new Set<string>();
      if (p) for (const f of p.files.values()) if (low(dirOf(f.path)) === low(dir)) { const k = this.get(f.path); if (!k || (k.role !== 'note' && k.role !== 'picture' && k.role !== 'guide')) out.add(low(nameOf(f.path))); }
      return out;
    };
    const list = plan(root, id => childrenOf(items, id), id => { const k = notes.get(id); return k && stemOf(k.path); }, taken);
    const made: Plan = { list, byItem: new Map(list.map(x => [x.item.id, x])), byFile: new Map(list.flatMap(x => x.file ? [[low(x.file), x] as const] : [])), byDir: new Map(list.map(x => [low(x.dir), x])) };
    this.cached = { items, version: this.version, p, plan: made };
    return made;
  }
  /** The note that has this file, also one made in this pass whose file has not got its own name yet. */
  private noteAt(path: string) {
    const k = this.get(path);
    if (k?.role === 'note' && k.item && getItem(k.item)) return { id: k.item, kind: getItem(k.item)!.kind };
    const x = this.plan().byFile.get(low(path));
    return x ? { id: x.item.id, kind: x.item.kind } : null;
  }

  /* ---------- one pass ---------- */
  private async pass(full: boolean) {
    const root = getItem(this.link.id);
    if (!root || inTrash(root) || !root.linked) { this.set('trashed'); return; }
    if (this.link.paused?.length) { this.set('paused'); return; }
    await queued();
    const listing = await this.disk.list();
    if (!listing) { this.set('big'); return; }
    if (this.status.state !== 'working') this.set('working');
    const p: Pass = this.p = { files: new Map(listing.files.map(f => [low(f.path), f])), dirs: new Set(listing.dirs.map(low)), texts: new Map(), parts: [], titles: [], later: false };
    try {
      const asked = await this.readFolder(p, listing);
      if (p.parts.length) await addChange({ link: this.link.id, at: this.now(), title: summary(p.titles), parts: p.parts });
      if (asked) { await this.saveKnown(); this.set('paused'); return; }
      await this.writeNotes(p, full);
      await this.saveKnown();
    } finally { this.p = null; }
    if (p.later) setTimeout(() => void this.run(), SETTLE + 100);
    this.set('ready');
  }

  /** Puts what changed in the folder into Inkove. True when the owner has to be asked first. */
  private async readFolder(p: Pass, listing: Listing): Promise<boolean> {
    const fresh: Entry[] = [], changed: [Known, Entry][] = [], t = this.now();
    for (const f of listing.files) {
      const k = this.get(f.path);
      if (k && k.size === f.size && k.time === f.time) continue;
      if (t - f.time < SETTLE) { p.later = true; continue; }
      if (k) changed.push([k, f]); else fresh.push(f);
    }
    const edits: Edit[] = [], gone: Known[] = [];
    for (const [k, f] of changed) {
      if (k.role === 'note') {
        const text = await this.text(p, f.path);
        if (hashOf(text) === k.hash) this.touch(k, f); else edits.push({ k, f, text });
      } else if (k.role === 'picture') { this.forget(k); if (k.item) this.redo.add(k.item); }   // Inkove's own: made again
      else if (k.role !== 'guide') this.touch(k, f);   // a guide is looked at when guides are written
    }
    for (const k of this.files.values()) if (!p.files.has(low(k.path))) {
      if (k.role === 'note') gone.push(k);
      else if (k.role !== 'guide') { this.forget(k); if (k.role === 'picture' && k.item) this.redo.add(k.item); }
    }
    // While something is still being written, nothing counts as new or gone yet: it may be a file being moved.
    const notes = p.later ? [] : fresh.filter(f => { const kind = kindOf(f.path); return kind === 'page' || kind === 'notebook' || kind === 'board'; }).sort((a, b) => depth(a.path) - depth(b.path));
    const open = p.later ? [] : [...gone], moves: Edit[] = [], made: { f: Entry; text: string }[] = [];
    for (const f of notes) {
      const text = await this.text(p, f.path), hash = hashOf(text), kind = kindOf(f.path) as Kind;
      const same = open.filter(k => k.kind === kind);
      let match = same.find(k => k.hash === hash && low(stemOf(k.path)) === low(stemOf(f.path))) ?? same.find(k => k.hash === hash);
      // A notebook is known by the ids of its pages, and a whiteboard by its places, which its file keeps whatever else changes in it.
      if (!match && kind !== 'page') { const ids = pageIds(text); match = same.find(k => k.book?.pages.some(pg => ids.has(pg.short.toLowerCase()))); }
      if (!match) { let best = 0.6; for (const k of same) { const s = similarity(k.text ?? '', text); if (s >= best) { best = s; match = k; } } }
      if (match) { open.splice(open.indexOf(match), 1); moves.push({ k: match, f, text }); } else made.push({ f, text });
    }
    for (const m of moves) {
      const item = m.k.item ? getItem(m.k.item) : undefined;
      if (!item || inTrash(item)) { this.forget(m.k); made.push({ f: m.f, text: m.text }); continue; }
      const to = await this.parentFor(p, dirOf(m.f.path)), from = item.parent;
      if (to !== null && to !== from && canMove(item.id, to)) {
        update(item.id, { parent: to, order: Date.now() });
        p.parts.push({ kind: 'moved', item: item.id, from, to }); p.titles.push(`Moved "${item.title || 'Untitled'}"`);
      }
      const stem = stemOf(m.f.path);
      if (low(stem) !== low(stemOf(m.k.path)) && !numbered(stem, item.title)) {
        rename(item.id, stem);
        p.parts.push({ kind: 'renamed', item: item.id, from: item.title, to: stem }); p.titles.push(`Renamed "${item.title || 'Untitled'}"`);
      }
      this.forget(m.k);
      const moved = this.keep({ ...m.k, path: m.f.path });
      if (hashOf(m.text) !== m.k.hash) edits.push({ k: moved, f: m.f, text: m.text, oldDir: dirOf(m.k.path) }); else this.touch(moved, m.f);
      this.redo.add(item.id);
    }
    for (const e of edits) {
      const item = e.k.item ? getItem(e.k.item) : undefined;
      // A note that is hidden from AI or gone: its file goes, below.
      if (!item || inTrash(item) || !this.plan().byItem.has(item.id)) continue;
      try {
        if (e.k.kind === 'page') await this.editPage(p, item, e);
        else if (e.k.kind === 'notebook') await this.editBook(p, item, e);
        else if (e.k.kind === 'board') await this.editBoard(p, item, e);
      } catch (error) { console.error(error); }   // the file is written again as the note is
      this.touch(e.k, e.f, e.text);
      this.redo.add(item.id);
    }
    for (const m of made) {
      try { const kind = kindOf(m.f.path); await (kind === 'page' ? this.newPage(p, m.f, m.text) : kind === 'board' ? this.newBoard(p, m.f, m.text) : this.newBook(p, m.f, m.text)); } catch (error) { console.error(error); this.keep({ role: 'left', path: m.f.path, size: m.f.size, time: m.f.time }); }
    }
    if (!p.later) for (const f of fresh) {
      if (this.get(f.path)) continue;
      const kind = kindOf(f.path);
      if (kind === 'pdf') { try { await this.takePdf(p, f); } catch (error) { console.error(error); } }
      // Pictures stay unknown until a page or notebook uses them, and so do pictures where Inkove puts its own.
      else if (kind !== 'guide' && kind !== 'picture' && kind !== 'shown' && kind !== 'page' && kind !== 'notebook' && kind !== 'board') this.keep({ role: 'left', path: f.path, size: f.size, time: f.time });
    }
    // Notes whose files were deleted go to the Trash: only the outermost, so that bringing it back brings back what is in it.
    if (p.later || !open.length) return false;
    const lost = open.filter(k => { const i = k.item ? getItem(k.item) : undefined; return i && !inTrash(i) && this.plan().byItem.has(i.id); });
    for (const k of open) if (!lost.includes(k)) this.forget(k);
    if (!lost.length) return false;
    const all = this.plan().list.filter(x => x.kind !== 'folder').length;
    if (lost.length >= ASK_ALWAYS || (lost.length >= ASK_AT && lost.length >= all * ASK_SHARE)) {
      this.link = { ...this.link, paused: lost.map(k => k.item!) };
      await putLink(this.link);
      return true;
    }
    const ids = new Set(lost.map(k => k.item!)), outer = [...ids].filter(id => { for (let i = getItem(getItem(id)?.parent ?? null); i; i = getItem(i.parent)) if (ids.has(i.id)) return false; return true; });
    for (const id of outer) trash(id);
    for (const k of lost) this.forget(k);
    p.parts.push({ kind: 'trashed', items: outer }); p.titles.push(outer.length === 1 ? `Moved "${getItem(outer[0])?.title || 'Untitled'}" to the Trash` : `Moved ${outer.length} notes to the Trash`);
    return false;
  }

  /** The Inkove folder or page for a folder on the computer, made when it is new. Null where no note can go. */
  private async parentFor(p: Pass, dir: string): Promise<string | null> {
    if (!dir) return this.link.id;
    const x = this.plan().byDir.get(low(dir));
    if (x) return x.kind === 'folder' || x.kind === 'page' ? x.item.id : null;
    const name = nameOf(dir.slice(0, -1));
    if (/\.(notebook|whiteboard)$/i.test(name)) return null;
    // The folder of a page whose file was just added, before it has its own place.
    const page = this.get(`${dir.slice(0, -1)}.md`);
    if (page?.role === 'note' && page.kind === 'page' && page.item && getItem(page.item)) return page.item;
    const above = await this.parentFor(p, dirOf(dir.slice(0, -1)));
    if (above === null) return null;
    const host = getItem(above), made = create(host?.kind === 'page' ? 'page' : 'folder', above, { title: name });
    p.parts.push({ kind: 'made', items: [made.id] }); p.titles.push(`Added "${name}"`);
    this.version++;
    return made.id;
  }

  /* ---------- changes from the folder ---------- */
  private reading(p: Pass, id: string, dir: string, oldDir?: string) {
    return {
      dir, id, noteAt: (path: string) => this.noteAt(path), inside: (other: string) => getItem(other)?.parent === id,
      exists: (path: string) => p.files.has(low(path)), ...(oldDir !== undefined && oldDir !== dir && { oldDir }),
    };
  }
  /** Pictures that a page shows from the folder, kept in Inkove. */
  private async stored(p: Pass, doc: DocJson, added: string[], owner: string): Promise<DocJson> {
    if (!added.length) return doc;
    const made = new Map<string, string>(), recs: FileRec[] = [];
    for (const path of added) {
      const f = p.files.get(low(path));
      if (!f) continue;
      const got = await this.tools.picture(await this.disk.read(f.path), nameOf(f.path)).catch(() => null);
      if (!got) continue;
      recs.push(got.rec); made.set(low(path), got.rec.id);
      // A picture that was there before the folder was linked stays the owner's: the page gets a copy of its own.
      if (this.get(f.path)?.role !== 'left') this.keep({ role: 'taken', path: f.path, size: f.size, time: f.time, item: owner, key: got.rec.id });
    }
    await saveWith(recs);
    const walk = (n: DocJson): DocJson[] => {
      const src = n.type === 'image' ? String(n.attrs?.src ?? '') : '';
      if (src.startsWith('folder:')) { const id = made.get(low(src.slice(7))); return id ? [{ ...n, attrs: { ...n.attrs, src: `file:${id}` } }] : []; }
      return [n.content ? { ...n, content: n.content.flatMap(walk) } : n];
    };
    return walk(doc)[0];
  }

  private async editPage(p: Pass, item: Item, e: Edit) {
    const written = e.k.page ?? null, read = fileToPage(e.text, written, this.reading(p, item.id, dirOf(e.f.path), e.oldDir));
    const theirs = await this.stored(p, read.doc, read.added, item.id);
    // The stamp first: a save that comes between is then found when this is saved, and merged.
    const w = await pageStamp(item.id), rec = await readPage(item.id), mine: PageVersion = { doc: rec?.doc ?? EMPTY, jots: rec?.jots ?? [] };
    const next = keepAll(mergePage(written?.version ?? null, mine, { doc: theirs, jots: written?.version.jots ?? mine.jots }), mine);
    if (keyOf(next) !== keyOf(mine)) {
      const saved = await saveDoc(item.id, next.doc, next.jots, () => ({ w, base: mine, merge: mergePage }));
      if (saved) {
        tellRemote({ ...none(), docs: [{ id: item.id, doc: saved.doc, jots: saved.jots, w: saved.w }] });
        p.parts.push({ kind: 'page', item: item.id, before: mine, after: { doc: saved.doc, jots: saved.jots } }); p.titles.push(`Changed "${item.title || 'Untitled'}"`);
      }
    }
    if (read.title && read.title !== (written?.title ?? fileTitle(item.title)) && read.title !== fileTitle(item.title)) {
      rename(item.id, read.title);
      p.parts.push({ kind: 'renamed', item: item.id, from: item.title, to: read.title }); p.titles.push(`Renamed "${item.title || 'Untitled'}"`);
    }
  }

  private async newPage(p: Pass, f: Entry, text: string) {
    const parent = await this.parentFor(p, dirOf(f.path));
    if (parent === null) { this.keep({ role: 'left', path: f.path, size: f.size, time: f.time }); return; }
    const id = newId(), read = fileToPage(text, null, this.reading(p, id, dirOf(f.path))), doc = await this.stored(p, read.doc, read.added, id);
    const now = Date.now(), item: Item = { id, kind: 'page', parent, title: read.title ?? stemOf(f.path), order: now, created: now, updated: now, trashed: null, ink: lastInk() };
    if (!await addPages([{ item, doc: recordFor(id, doc), text: textFor(id, doc) }], [])) return;
    this.keep({ role: 'note', path: f.path, size: f.size, time: f.time, hash: hashOf(text), text, item: id, kind: 'page', page: null });
    p.parts.push({ kind: 'made', items: [id] }); p.titles.push(`Added "${item.title}"`);
    this.redo.add(id);
  }

  /** Typed text on a page, where the file says, or under what is there. */
  private async place(page: PageRec, t: { x?: Pos; y?: Pos; w?: Pos; md: string }, below: () => Promise<number>) {
    const x = Math.max(0, Math.min(page.w - 60, units(t.x, page.w) ?? page.w * 0.08));
    const w = Math.max(60, Math.min(page.w - x, units(t.w, page.w) ?? page.w * 0.92 - x));
    const h = tallness(t.md, w, page.paper), at = units(t.y, page.h);
    const y = at !== undefined ? Math.max(0, Math.min(page.h - 20, at)) : onLine(page, Math.max(24, (await below()) + (lineGap(page.paper) || 16)));
    return { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10, w: Math.round(w * 10) / 10, h };
  }
  /** A picture from the folder put on a notebook page. */
  private async placed(p: Pass, from: string, page: PageRec, pic: PicturePart, order: number, below: () => Promise<number>): Promise<{ stroke: StrokeRec; rec: FileRec } | null> {
    const path = resolvePath(dirOf(from), pic.src), f = path === null ? undefined : p.files.get(low(path));
    if (!f) return null;
    const got = await this.tools.picture(await this.disk.read(f.path), nameOf(f.path)).catch(() => null);
    if (!got) return null;
    this.keep({ role: 'taken', path: f.path, size: f.size, time: f.time, key: got.rec.id });
    const x = Math.max(0, Math.min(page.w - 20, units(pic.x, page.w) ?? page.w * 0.08)), w = Math.max(20, Math.min(page.w - x, units(pic.w, page.w) ?? Math.min(got.w, page.w * 0.6)));
    const h = w * got.h / Math.max(1, got.w), at = units(pic.y, page.h), y = at !== undefined ? at : (await below()) + 16;
    return { rec: got.rec, stroke: { id: newId(), page: page.id, order, pen: 'ball', color: '#000000', size: 0, src: got.rec.id, pts: Float32Array.from([x, y, 0, x + w, y + h, 0]) } };
  }
  /**
   * A drawing from the file made into ink on a notebook page, and its text into typed text. Without a place it covers
   * the whole page; with one, it goes there, as wide as `w`, and under what is written when it has no `y`.
   * Null when this notebook got the same drawing lately. `key` is noted with `made` once it is saved.
   */
  private async drawn(book: string, page: PageRec, d: InkPart, order: () => number, below: () => Promise<number>, spot = page.id) {
    const key = hashOf(`${spot}|${d.x?.v}${d.x?.pct}|${d.y?.v}${d.y?.pct}|${d.w?.v}${d.w?.pct}|${tidy(d.svg)}`);
    if (this.drew.get(book)?.includes(key)) return null;
    const frame = frameOf(d.svg), placed = !!(d.x || d.y || d.w);
    const x = placed ? Math.max(0, Math.min(page.w - 20, units(d.x, page.w) ?? page.w * 0.08)) : 0;
    const w = placed ? Math.max(20, Math.min(page.w - x, units(d.w, page.w) ?? page.w * 0.92 - x)) : page.w;
    const at = units(d.y, page.h), y = !placed ? 0 : at !== undefined ? Math.max(0, Math.min(page.h - 20, at)) : (await below()) + 16;
    const got = drawSvg(d.svg, { x, y, k: frame ? w / frame.vw : 1, vx: frame?.vx ?? 0, vy: frame?.vy ?? 0 }, page);
    const strokes: StrokeRec[] = got.strokes.map(s => ({ id: newId(), page: page.id, order: order(), ...s }));
    const boxes: BoxRec[] = got.labels.map(l => {
      // The line of text starts where the drawing says, or ends or is centred there, with its baseline on the place.
      const wide = l.text.length * 8.6, from = l.anchor === 'middle' ? l.x - wide / 2 : l.anchor === 'end' ? l.x - wide : l.x;
      const bx = Math.max(0, Math.min(page.w - 40, from - 2)), bw = Math.max(40, Math.min(page.w - bx, wide + 14)), by = Math.max(0, Math.min(page.h - 20, l.y - 18));
      // A label that looks like the start of a list or a heading stays plain text.
      const doc = /^\s*([-*+>#]|\d+[.)])\s/.test(l.text) ? { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: l.text }] }] } : textDoc(l.text);
      return { id: newId(), page: page.id, order: order(), x: Math.round(bx * 10) / 10, y: Math.round(by * 10) / 10, w: Math.round(bw * 10) / 10, h: tallness(l.text, bw, page.paper), doc, text: wordsOf(doc) };
    });
    let bottom = 0;
    for (const s of strokes) for (let i = 1; i < s.pts.length; i += 3) bottom = Math.max(bottom, s.pts[i] + s.size);
    for (const b of boxes) bottom = Math.max(bottom, b.y + b.h);
    return { strokes, boxes, bottom, key };
  }
  /** Notes drawings as made in a notebook, so that the same ones are not drawn there again. */
  private made(book: string, keys: string[]) { if (keys.length) this.drew.set(book, [...this.drew.get(book) ?? [], ...keys].slice(-40)); }

  private async newBook(p: Pass, f: Entry, text: string) {
    const parent = await this.parentFor(p, dirOf(f.path));
    if (parent === null) { this.keep({ role: 'left', path: f.path, size: f.size, time: f.time }); return; }
    const parsed = readNotebook(text), paper = plainPaper(lastPaper()), parts: PagePart[] = parsed.pages.length ? [...parsed.pages] : [{ texts: [], pictures: [] }];
    parts[0] = { ...parts[0], texts: [...parsed.before.texts, ...parts[0].texts], pictures: [...parsed.before.pictures, ...parts[0].pictures], drawings: [...parsed.before.drawings ?? [], ...parts[0].drawings ?? []] };
    const pages: PageRec[] = [], boxes: BoxRec[] = [], strokes: StrokeRec[] = [], recs: FileRec[] = [], bookId = newId(), keys: string[] = [];
    let order = Date.now();
    for (const part of parts) {
      const prev = pages.at(-1), size = part.size ?? (prev ? { w: prev.w, h: prev.h } : A4);
      let page: PageRec = { id: newId(), notebook: '', order: pages.length + 1, w: size.w, h: size.h, paper: plainPaper(paper, part.paper ?? prev?.paper.pattern ?? paper.pattern) };
      pages.push(page);
      let bottom = 0;
      for (const t of part.texts) {
        let at = await this.place(page, t, async () => bottom);
        // No room left on the page: the text goes on a new one after it.
        if (!t.y && at.y + at.h > page.h - 24 && bottom > 0) { page = { ...page, id: newId(), order: pages.length + 1 }; pages.push(page); bottom = 0; at = await this.place(page, t, async () => 0); }
        const doc = textDoc(t.md);
        boxes.push({ id: newId(), page: page.id, order: order++, ...at, doc, text: wordsOf(doc) });
        bottom = at.y + at.h;
      }
      for (const pic of part.pictures) {
        const got = await this.placed(p, f.path, page, pic, order++, async () => bottom);
        if (got) { strokes.push(got.stroke); recs.push(got.rec); bottom = Math.max(bottom, got.stroke.pts[4]); }
      }
      for (const d of part.drawings ?? []) {
        const got = await this.drawn(bookId, page, d, () => order++, async () => bottom);
        if (got) { strokes.push(...got.strokes); boxes.push(...got.boxes); keys.push(got.key); bottom = Math.max(bottom, got.bottom); }
      }
    }
    await saveWith(recs);
    const title = parsed.title || stemOf(f.path), item = await addNotebook(title, parent, paper, (tx, book) => {
      for (const pg of pages) void tx.objectStore('pages').put({ ...pg, notebook: book });
      for (const b of boxes) void tx.objectStore('boxes').put(b);
      for (const s of strokes) void tx.objectStore('strokes').put(s);
    }, bookId);
    if (!item) return;
    this.made(item.id, keys);
    this.keep({ role: 'note', path: f.path, size: f.size, time: f.time, hash: hashOf(text), text, item: item.id, kind: 'notebook', book: null });
    p.parts.push({ kind: 'made', items: [item.id] }); p.titles.push(`Added the notebook "${title}"`);
    this.redo.add(item.id);
  }

  private async editBook(p: Pass, item: Item, e: Edit) {
    const written: BookWritten | null = e.k.book ?? null, parsed = readNotebook(e.text);
    const list = await pagesOf(item.id), boxes = await boxesOn(list.map(x => x.id));
    const pageBy = new Map(list.map(x => [short(x.id), x])), boxBy = new Map(boxes.map(b => [short(b.id), b]));
    const putPages: PageRec[] = [], putBoxes: BoxRec[] = [], goneBoxes: BoxRec[] = [], strokes: StrokeRec[] = [], recs: FileRec[] = [], before: BoxRec[] = [];
    const seen = new Set<string>(), sections = new Set<string>(), keys: string[] = [];
    let order = Date.now(), drew = 0;
    // A page after `prev` in the notebook, made now.
    const pageAfter = (prev: PageRec | null, part?: PagePart) => {
      const at = prev ? list.indexOf(prev) : -1, a = list[at]?.order, b = list[at + 1]?.order;
      const size = part?.size ?? (prev ? { w: prev.w, h: sheetOf(prev) } : item.size ?? A4), paper = prev && !prev.slide ? prev.paper : item.paper ?? lastPaper();
      const page: PageRec = { id: newId(), notebook: item.id, order: a === undefined ? (b ?? 1) - 1 : b === undefined ? a + 1 : (a + b) / 2, w: size.w, h: size.h, paper: part?.paper ? plainPaper(paper, part.paper) : plainPaper(paper) };
      list.splice(at + 1, 0, page); putPages.push(page);
      return page;
    };
    const parts = [...parsed.pages];
    if (parsed.before.texts.length || parsed.before.pictures.length || parsed.before.drawings?.length) parts.unshift({ ...(parts[0]?.id ? { id: parts[0].id } : list[0] && { id: short(list[0].id) }), texts: parsed.before.texts, pictures: parsed.before.pictures, drawings: parsed.before.drawings });
    const resolved: { page: PageRec; part: PagePart }[] = [];
    let prev: PageRec | null = null;
    for (const part of parts) {
      const page: PageRec = (part.id && pageBy.get(low(part.id))) || pageAfter(prev, part);
      sections.add(page.id); resolved.push({ page, part }); prev = page;
    }
    // How far down each page is written, for text without a place, counting what is put there now.
    const bottoms = new Map<string, number>();
    const below = (page: PageRec) => async () => { let b = bottoms.get(page.id); if (b === undefined) bottoms.set(page.id, b = await bottomOf(page, boxes)); return b; };
    for (const r of resolved) {
      let page = r.page;
      for (const t of r.part.texts) {
        const now = t.id ? boxBy.get(low(t.id)) : undefined, was = now && written?.boxes[now.id];
        if (now && was && !seen.has(now.id)) {
          seen.add(now.id);
          const moved = t.line !== was.line || page.id !== now.page, edited = tidy(t.md) !== was.md;
          if (!moved && !edited) continue;
          let doc = now.doc;
          if (edited) { const theirs = textDoc(t.md); doc = keyOf(now.doc) === keyOf(was.doc) ? theirs : mergePage({ doc: was.doc, jots: [] }, { doc: now.doc, jots: [] }, { doc: theirs, jots: [] }).doc; }
          const at = moved ? await this.place(page, t, below(page)) : { x: now.x, y: now.y, w: now.w, h: now.h };
          before.push(now); putBoxes.push({ ...now, page: page.id, ...at, ...(edited && { h: tallness(t.md, at.w, page.paper) }), doc, text: wordsOf(doc) });
          continue;
        }
        let at = await this.place(page, t, below(page));
        if (!t.y && at.y + at.h > page.h - 24 && !page.grows) { page = pageAfter(page); sections.add(page.id); bottoms.set(page.id, 0); at = await this.place(page, t, below(page)); }
        const doc = textDoc(t.md);
        putBoxes.push({ id: newId(), page: page.id, order: order++, ...at, doc, text: wordsOf(doc) });
        bottoms.set(page.id, at.y + at.h);
      }
      for (const pic of r.part.pictures) {
        const got = await this.placed(p, e.f.path, page, pic, order++, below(page));
        if (got) { strokes.push(got.stroke); recs.push(got.rec); bottoms.set(page.id, Math.max(bottoms.get(page.id) ?? 0, got.stroke.pts[4])); }
      }
      for (const d of r.part.drawings ?? []) {
        const got = await this.drawn(item.id, page, d, () => order++, below(page));
        if (!got) continue;
        strokes.push(...got.strokes); putBoxes.push(...got.boxes); keys.push(got.key); drew += got.strokes.length + got.boxes.length;
        bottoms.set(page.id, Math.max(await below(page)(), got.bottom));
      }
    }
    // Text that the file no longer has, on a page that it still has, was removed. Not when it was changed in Inkove since.
    for (const [id, was] of Object.entries(written?.boxes ?? {})) {
      const now = boxes.find(b => b.id === id);
      if (seen.has(id) || !now || !sections.has(now.page) || keyOf(now.doc) !== keyOf(was.doc)) continue;
      before.push(now); goneBoxes.push(now);
    }
    await this.saveBook(p, item, { putPages, putBoxes, goneBoxes, before, strokes, recs, keys, drew });
    this.retitle(p, item, parsed.title, written);
  }

  /** Saves what a file changed in a notebook or on a whiteboard, and notes it, to undo. `drew`: how much of it came from drawings. */
  private async saveBook(p: Pass, item: Item, { putPages = [], putBoxes, goneBoxes, before, strokes, recs, keys, drew }: { putPages?: PageRec[]; putBoxes: BoxRec[]; goneBoxes: BoxRec[]; before: BoxRec[]; strokes: StrokeRec[]; recs: FileRec[]; keys: string[]; drew: number }) {
    if (!putPages.length && !putBoxes.length && !goneBoxes.length && !strokes.length) return;
    const ok = await saveWith(recs, ['pages', 'boxes', 'strokes'], tx => {
      for (const pg of putPages) void tx.objectStore('pages').put(pg);
      for (const b of putBoxes) void tx.objectStore('boxes').put(b);
      for (const b of goneBoxes) void tx.objectStore('boxes').delete(b.id);
      for (const s of strokes) void tx.objectStore('strokes').put(s);
    });
    if (ok) {
      tellRemote({ ...none(), pages: putPages, boxes: putBoxes, boxesGone: goneBoxes.map(b => ({ id: b.id, page: b.page })), strokes });
      if (putBoxes.length || goneBoxes.length) p.parts.push({ kind: 'boxes', book: item.id, before, after: putBoxes });
      if (putPages.length || strokes.length) p.parts.push({ kind: 'pages', book: item.id, pages: putPages, strokes });
      this.made(item.id, keys);
      // Only drew: nothing else of what was saved came from text, pictures or pages.
      const wrote = putPages.length + putBoxes.length + goneBoxes.length + strokes.length - drew > 0;
      p.titles.push(`${wrote ? 'Wrote in' : 'Drew in'} "${item.title || 'Untitled'}"`);
    }
  }
  private retitle(p: Pass, item: Item, title: string | null, written: BookWritten | null) {
    if (!title || title === (written?.title ?? item.title) || title === item.title) return;
    rename(item.id, title);
    p.parts.push({ kind: 'renamed', item: item.id, from: item.title, to: title }); p.titles.push(`Renamed "${item.title || 'Untitled'}"`);
  }

  /* ---------- whiteboards ---------- */
  /** What is on a whiteboard now, and its places. */
  private async onBoard(page: PageRec) {
    const boxes = await boxesOn([page.id]), inks = (await strokesOf(page.id)).map(r => new Ink(r)), typed = boxes.map(typedInk);
    return { boxes, inks, typed, all: typed.length ? inks.concat(typed) : inks, places: placesIn(inks, typed) };
  }
  /**
   * What a file has that is new for a place on a whiteboard, made into typed text, pictures and ink. `sheet` is the place as if it were a
   * page, by which everything is measured. `there` is what is written on it now, and `others` are the places around it. `had`: text that comes from another place.
   */
  private async putIn(p: Pass, from: string, book: string, sheet: PageRec, part: PagePart, spot: string, there: Box | null, others: Box[], order: () => number, had: Map<TextPart, BoxRec>) {
    const boxes: BoxRec[] = [], strokes: StrokeRec[] = [], recs: FileRec[] = [], keys: string[] = [];
    let drew = 0, bottom = there?.y1 ?? 0;
    const below = async () => bottom;
    /** How far something moves to where there is room, when its file doesn't say where it goes. */
    const settle = (r: Box, free: boolean) => {
      const to = free && there ? roomIn(r, there, others) : r;
      if (to === r) bottom = Math.max(bottom, r.y1); else { there = to; bottom = to.y1; }   // beside the place: what comes next goes under this
      return [to.x0 - r.x0, to.y0 - r.y0] as const;
    };
    for (const t of part.texts) {
      const at = this.textAt(t, sheet, { x: there?.x0 ?? sheet.w * 0.08, y: bottom + 24, w: there ? Math.max(320, Math.min(640, there.x1 - there.x0)) : null }), was = had.get(t), doc = was?.doc ?? textDoc(t.md);
      const [dx, dy] = settle({ x0: at.x, y0: at.y, x1: at.x + at.w, y1: at.y + at.h }, !t.y);
      boxes.push({ ...was ?? { id: newId(), page: sheet.id, order: order() }, ...at, x: at.x + dx, y: at.y + dy, doc, text: wordsOf(doc) });
    }
    for (const pic of part.pictures) {
      const got = await this.placed(p, from, sheet, pic, order(), below);
      if (got) { recs.push(got.rec); strokes.push(moved(got.stroke, ...settle(spanOf([got.stroke], [])!, !pic.y))); }
    }
    for (const d of part.drawings ?? []) {
      const got = await this.drawn(book, sheet, d, order, below, spot), span = got && spanOf(got.strokes, got.boxes);
      if (!span) continue;
      const [dx, dy] = settle(span, !d.y && !!(d.x || d.w));
      strokes.push(...got.strokes.map(s => moved(s, dx, dy))); boxes.push(...got.boxes.map(b => ({ ...b, x: b.x + dx, y: b.y + dy })));
      keys.push(got.key); drew += got.strokes.length + got.boxes.length;
    }
    return { boxes, strokes, recs, keys, drew };
  }
  /** Where typed text goes on a whiteboard, as its file says or else as `or` does. It may lie outside the picture of its place, but not far. */
  private textAt(t: { x?: Pos; y?: Pos; w?: Pos; md: string }, sheet: PageRec, or: { x: number; y: number; w: number | null }) {
    const near = (v: number, of: number) => Math.max(-of, Math.min(2 * of, v)), x = near(units(t.x, sheet.w) ?? or.x, sheet.w), y = near(units(t.y, sheet.h) ?? or.y, sheet.h);
    const w = Math.max(60, Math.min(4000, units(t.w, sheet.w) ?? or.w ?? sheet.w * 0.92 - x));
    return { x: tenth(x), y: tenth(y), w: tenth(w), h: tallness(t.md, w, sheet.paper) + 18 * (t.md.match(/^#{1,3}\s/gm)?.length ?? 0) };
  }
  /** A new place, made where there is room for it. `texts` were on the board already, and come here. */
  private async newPlace(p: Pass, from: string, book: string, page: PageRec, part: PagePart, texts: BoxRec[], spot: string, taken: Box[], near: Box | null, below: boolean, order: () => number, had = new Map<TextPart, BoxRec>()) {
    const made = await this.putIn(p, from, book, { ...page, ...(part.size ?? A4) }, part, spot, null, [], order, had), all = [...texts, ...made.boxes];
    let span = spanOf(made.strokes, all);
    if (part.name && !part.texts.some(t => /^#{1,6}\s/.test(t.md))) {
      // The name of a place is a heading on the board: see `askName` in ui/Board.tsx.
      const doc: DocJson = { type: 'doc', content: [{ type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: part.name }] }] }, w = Math.max(260, Math.min(640, part.name.length * 19 + 20));
      all.push({ id: newId(), page: page.id, order: order(), x: span?.x0 ?? 0, y: (span?.y0 ?? 58) - 58, w, h: 42, doc, text: part.name });
      span = spanOf(made.strokes, all);
    }
    if (!span) return null;
    const to = spotFor(span.x1 - span.x0, span.y1 - span.y0, taken, near, below), dx = Math.round(to.x - span.x0), dy = Math.round(to.y - span.y0);
    return { ...made, strokes: made.strokes.map(s => moved(s, dx, dy)), boxes: all.map(b => ({ ...b, x: tenth(b.x + dx), y: tenth(b.y + dy) })), box: shifted(span, dx, dy) };
  }

  private async newBoard(p: Pass, f: Entry, text: string) {
    const parent = await this.parentFor(p, dirOf(f.path));
    if (parent === null) { this.keep({ role: 'left', path: f.path, size: f.size, time: f.time }); return; }
    const parsed = readNotebook(text, true), paper = plainPaper(lastPaper(true)), parts = hasMore(parsed.before) ? [parsed.before, ...parsed.pages] : parsed.pages;
    const id = newId(), page: PageRec = { id: newId(), notebook: id, order: 1, ...A4, paper }, boxes: BoxRec[] = [], strokes: StrokeRec[] = [], recs: FileRec[] = [], keys: string[] = [], taken: Box[] = [];
    // The places lie in rows, about as many beside as below each other.
    const row = Math.max(2, Math.ceil(Math.sqrt(parts.length)));
    let time = Date.now(), near: Box | null = null, n = 0;
    for (const part of parts) {
      const starts = n % row === 0 && taken.length > 0, all: Box | null = starts ? taken.reduce(join) : null;
      const got = await this.newPlace(p, f.path, id, page, part, [], `new ${n}`, taken, all ? { ...all, x1: all.x0 } : near, starts, () => time++);
      if (!got) continue;
      boxes.push(...got.boxes); strokes.push(...got.strokes); recs.push(...got.recs); keys.push(...got.keys); taken.push(near = got.box); n++;
    }
    await saveWith(recs);
    const title = parsed.title || stemOf(f.path), item = await addNotebook(title, parent, paper, tx => {
      void tx.objectStore('pages').put(page);
      for (const b of boxes) void tx.objectStore('boxes').put(b);
      for (const s of strokes) void tx.objectStore('strokes').put(s);
    }, id, { board: true });
    if (!item) return;
    this.made(id, keys);
    this.keep({ role: 'note', path: f.path, size: f.size, time: f.time, hash: hashOf(text), text, item: id, kind: 'board', book: null });
    p.parts.push({ kind: 'made', items: [id] }); p.titles.push(`Added the whiteboard "${title}"`);
    this.redo.add(id);
  }

  private async editBoard(p: Pass, item: Item, e: Edit) {
    const written: BookWritten | null = e.k.book ?? null, parsed = readNotebook(e.text, true), [page] = await pagesOf(item.id);
    if (!page) return;
    const on = await this.onBoard(page), boxBy = new Map(on.boxes.map(b => [short(b.id), b])), taken = on.places.map(q => q.box);
    const putBoxes: BoxRec[] = [], goneBoxes: BoxRec[] = [], before: BoxRec[] = [], strokes: StrokeRec[] = [], recs: FileRec[] = [], keys: string[] = [], seen = new Set<string>(), sections = new Set<string>();
    let time = Math.max(Date.now(), ...on.places.map(q => q.last + 1)), near: Box | null = null, drew = 0;
    const order = () => time++;
    /** Typed text that the file had before: null when it is new. Changed or moved, it is saved as the file has it now. */
    const known = (t: TextPart, key: string | null, sheet: PageRec, dx: number, dy: number): BoxRec | null | 'same' => {
      const now = t.id ? boxBy.get(low(t.id)) : undefined, was = now && written?.boxes[now.id];
      if (!now || !was || seen.has(now.id)) return null;
      seen.add(now.id);
      const elsewhere = t.line !== was.line || key !== was.page, edited = tidy(t.md) !== was.md;
      if (!elsewhere && !edited) return 'same';
      let doc = now.doc;
      if (edited) { const theirs = asTitle(textDoc(t.md), was.doc); doc = keyOf(now.doc) === keyOf(was.doc) ? theirs : mergePage({ doc: was.doc, jots: [] }, { doc: now.doc, jots: [] }, { doc: theirs, jots: [] }).doc; }
      const at = this.textAt(t, sheet, { x: now.x - dx, y: now.y - dy, w: now.w });
      before.push(now);
      return { ...now, ...(elsewhere ? { x: at.x + dx, y: at.y + dy, w: at.w } : null), ...((elsewhere || edited) && { h: at.h }), doc, text: wordsOf(doc) };
    };
    const parts = hasMore(parsed.before) ? [...parsed.pages, parsed.before] : parsed.pages;
    for (const [i, part] of parts.entries()) {
      const key = part.id ? low(part.id) : null, first = key ? firstOf(key) : 0, was = key ? written?.places?.[key] : undefined, ink = first ? on.all.find(q => q.rec.order === first) : undefined;
      // The place may have been moved or have grown since its picture was made: where things go is measured by where it was then.
      const mx = was && ink ? ink.box.x0 - was.at[0] : 0, my = was && ink ? ink.box.y0 - was.at[1] : 0, then = was && shifted(was.area, mx, my);
      const place = first ? placeFor(on.places, on.all, { place: first, area: then }) : null, area = then ?? (place && around(place.box));
      const news: TextPart[] = [], olds: BoxRec[] = [], sheet: PageRec = { ...page, ...(area ? { w: area.x1 - area.x0, h: area.y1 - area.y0 } : part.size ?? A4) }, dx = area?.x0 ?? 0, dy = area?.y0 ?? 0;
      const had = new Map<TextPart, BoxRec>();
      for (const t of part.texts) {
        const b = known(t, key, sheet, dx, dy);
        if (b === 'same') continue;
        if (b && (t.x || t.y || written?.boxes[b.id]?.page === key)) { olds.push(b); continue; }
        if (b) had.set(t, b);   // put into another place, where it goes like new text does
        news.push(t);
      }
      if (area) {
        sections.add(key!);
        const got = await this.putIn(p, e.f.path, item.id, sheet, { ...part, texts: news }, key!, place && shifted(place.box, -dx, -dy), taken.filter(b => b !== place?.box).map(b => shifted(b, -dx, -dy)), order, had);
        putBoxes.push(...olds, ...got.boxes.map(b => ({ ...b, x: tenth(b.x + dx), y: tenth(b.y + dy) }))); strokes.push(...got.strokes.map(s => moved(s, dx, dy)));
        recs.push(...got.recs); keys.push(...got.keys); drew += got.drew;
        near = place?.box ?? area;
      } else {
        const got = await this.newPlace(p, e.f.path, item.id, page, { ...part, texts: news }, olds, `new ${i}`, taken, near, false, order, had);
        if (!got) continue;
        putBoxes.push(...got.boxes); strokes.push(...got.strokes); recs.push(...got.recs); keys.push(...got.keys); drew += got.drew;
        taken.push(near = got.box);
      }
    }
    // Text that the file no longer has, in a place that it still has, was removed. Not when it was changed in Inkove since.
    for (const [id, was] of Object.entries(written?.boxes ?? {})) {
      const now = on.boxes.find(b => b.id === id);
      if (seen.has(id) || !now || !sections.has(was.page) || keyOf(now.doc) !== keyOf(was.doc)) continue;
      before.push(now); goneBoxes.push(now);
    }
    await this.saveBook(p, item, { putBoxes, goneBoxes, before, strokes, recs, keys, drew });
    this.retitle(p, item, parsed.title, written);
  }

  /** A PDF put in the folder: a new notebook, or more pages for the notebook beside the page whose folder it is in. */
  private async takePdf(p: Pass, f: Entry) {
    // Whatever happens, it is read only once.
    this.keep({ role: 'taken', path: f.path, size: f.size, time: f.time });
    const parent = await this.parentFor(p, dirOf(f.path));
    if (parent === null) return;
    const into = getItem(parent)?.kind === 'page' ? ownBook(parent)?.id ?? null : null;
    const got = await this.tools.pdf(new File([await this.disk.read(f.path)], nameOf(f.path), { type: 'application/pdf' }), parent, into);
    if (!got) return;
    if (into && got.pages) { p.parts.push({ kind: 'pages', book: into, pages: got.pages, strokes: [] }); p.titles.push(`Added ${nameOf(f.path)} to "${getItem(into)?.title || 'Untitled'}"`); }
    else { p.parts.push({ kind: 'made', items: [got.book] }); p.titles.push(`Added the notebook "${getItem(got.book)?.title || nameOf(f.path)}"`); }
    this.redo.add(got.book);
  }

  /* ---------- writing notes ---------- */
  private async writeNotes(p: Pass, full: boolean) {
    const plan = this.plan(), root = getItem(this.link.id)!, notes = this.notes(), prune = new Set<string>();
    const now = new Map(plan.list.map(x => [x.item.id, `${x.file ?? x.dir}|${x.item.title}`])), moved = new Set<string>();
    for (const [id, v] of now) if (this.lastPlan.get(id) !== v) moved.add(id);
    for (const id of this.lastPlan.keys()) if (!now.has(id)) moved.add(id);
    // What changed in Inkove: looked at for every note now and then, and otherwise only for those known to have changed.
    const pages = plan.list.filter(x => x.kind === 'page'), books = plan.list.filter(x => x.kind === 'notebook' || x.kind === 'board');
    const stamps = full ? await docStamps(pages.map(x => x.item.id)) : new Map<string, string>();
    const bookPages = new Map<string, PageRec[]>();
    if (full) for (const b of books) bookPages.set(b.item.id, await pagesOf(b.item.id));
    const windows = full ? [...new Set([...pages, ...books].flatMap(x => notes.get(x.item.id)?.windows ?? []))] : [];
    const fps = await prints([...[...bookPages.values()].flat().map(pg => pg.id), ...windows]);
    const winKey = (k: Known | undefined) => (k?.windows ?? []).map(id => fps.get(id) ?? '').join();
    const stampOf = (x: Planned, k?: Known) => x.kind === 'page' ? `${stamps.get(x.item.id)}|${x.item.title}|${winKey(k)}`
      : x.kind === 'notebook' ? bookStamp(x.item.title, (bookPages.get(x.item.id) ?? []).map(pg => `${pg.id}:${fps.get(pg.id)}`))
      : x.kind === 'board' ? boardStamp(x.item.title, bookPages.get(x.item.id)?.[0]?.id ?? '', k?.windows ?? [], k?.links ?? [], fps)
        : hashOf(JSON.stringify([x.item, childrenOf(allItems(), x.item.id)]));
    for (const x of plan.list) {
      if (x.kind === 'folder') { if (!p.dirs.has(low(x.dir))) { await this.disk.folder(x.dir); p.dirs.add(low(x.dir)); } continue; }
      const k = notes.get(x.item.id), file = x.file!;
      const need = !k || low(k.path) !== low(file) || !p.files.has(low(file)) || this.redo.has(x.item.id) || moved.has(x.item.id) || (k.links ?? []).some(id => moved.has(id))
        || (full || x.kind === 'base' ? k.stamp !== stampOf(x, k) : false);
      if (!need) continue;
      try {
        const done = x.kind === 'page' ? await this.writePage(p, x, k, plan, prune) : x.kind === 'notebook' ? await this.writeBook(p, x, k, prune) : x.kind === 'board' ? await this.writeBoard(p, x, k, plan, prune) : await this.writeBase(p, x, k, stampOf(x));
        if (done) this.redo.delete(x.item.id);
      } catch (error) { console.error(error); }
    }
    // Notes that are no longer in the folder, because they were hidden from AI, moved out or deleted: their files go.
    for (const k of [...this.files.values()]) {
      if ((k.role !== 'note' && k.role !== 'picture') || (k.item && plan.byItem.has(k.item))) continue;
      await this.disk.remove(k.path); this.forget(k); prune.add(dirOf(k.path));
    }
    // Folders that notes had before they went or got another name: they go when nothing else is in them.
    for (const [id, v] of this.lastPlan) {
      const path = v.slice(0, v.lastIndexOf('|')), x = plan.byItem.get(id);
      if (x && low(x.file ?? x.dir) === low(path)) continue;
      prune.add(path.endsWith('/') ? path : dirOf(path));
      if (!path.endsWith('/') && !/\.database\.md$/i.test(path)) prune.add(`${path.slice(0, -3)}/`);   // its pictures' folder
    }
    const ancestors = new Set<string>();
    for (const d of prune) for (let at = d; at; at = dirOf(at.slice(0, -1))) ancestors.add(at);
    // Not the folders of folders: those stay, empty or not, so that the AI sees them. Nor those that were there before.
    const before = new Set(this.link.dirs);
    await this.disk.prune([...ancestors].filter(d => plan.byDir.get(low(d))?.kind !== 'folder' && !before.has(low(d))));
    await this.writeGuides(p, root);
    this.lastPlan = now;
  }

  /** Before writing over a file: false when it changed since it was read, and has to be read first. */
  private async unchanged(k: Known) { const s = await this.disk.stat(k.path); return !s || (s.size === k.size && s.time === k.time); }
  /** Writes a note's file, and removes the one it had before when it got another name. */
  private async writeFile(p: Pass, path: string, text: string, k: Known | undefined, prune: Set<string>): Promise<Entry | null> {
    const stale = k && k.path !== path ? k : null;
    if (k && !await this.unchanged(k)) { this.again = true; return null; }
    // Another name only in small and capital letters is the same file on Windows: the old one goes first, or it keeps its name.
    const caseOnly = !!stale && low(stale.path) === low(path);
    if (caseOnly) { await this.disk.remove(stale.path); p.files.delete(low(path)); }
    const there = p.files.get(low(path)), same = !stale && k && k.hash === hashOf(text) && there;
    const e = same ? there : await this.disk.write(path, text);
    p.files.set(low(path), e);
    if (stale) { if (!caseOnly) await this.disk.remove(stale.path); this.forget(stale); prune.add(dirOf(stale.path)); }
    return e;
  }
  private async writePage(p: Pass, x: Planned, k: Known | undefined, plan: Plan, prune: Set<string>) {
    const id = x.item.id, w = (await docStamps([id])).get(id) ?? '', rec = await readPage(id), version: PageVersion = { doc: rec?.doc ?? EMPTY, jots: rec?.jots ?? [] };
    // Stored pictures: where each one is in the folder already, or else where it goes.
    const paths = new Map<string, string>(), stored = new Map<string, Stored>();
    for (const file of filesOf(version.doc)) {
      const there = [...this.files.values()].find(f => (f.role === 'taken' || f.role === 'picture') && f.key === file && p.files.has(low(f.path)) && (!f.item || f.item === id));
      if (there) { paths.set(file, there.path); continue; }
      const got = await storedFile(file);
      if (got) { stored.set(file, got); paths.set(file, `${x.dir}picture-${file.slice(0, 8)}.${endingFor(got.type)}`); }
    }
    const links = new Set<string>();
    const out = pageToFile(x.item.title, version, {
      dir: dirOf(x.file!), own: x.dir, storedPath: file => paths.get(file) ?? `${x.dir}picture-${file.slice(0, 8)}.png`,
      noteFile: other => { links.add(other); const t = plan.byItem.get(other); return t?.file ? { id: other, kind: t.item.kind, title: t.item.title, path: t.file } : null; },
    });
    const wins = [...new Set(out.pictures.flatMap(pic => pic.win ? [windowOf(pic.win)!.page] : []))], fps = await prints(wins), want = new Set<string>();
    for (const pic of out.pictures) {
      const key = pic.win ? `${pic.win}:${fps.get(windowOf(pic.win)!.page) ?? ''}` : pic.key, known = this.get(pic.path);
      want.add(low(pic.path));
      if (known && known.key === key && p.files.has(low(pic.path)) && (known.role === 'picture' || known.role === 'taken')) {
        if (known.role === 'taken') this.keep({ ...known, role: 'picture', item: id });   // a picture from the folder that the page shows: Inkove's now
        continue;
      }
      if (known && (known.role === 'left' || known.role === 'note' || known.role === 'guide')) continue;   // a file that is not Inkove's has that name
      const blob = pic.strokes ? await this.tools.ink(pic.strokes) : pic.win ? await this.tools.window(windowOf(pic.win)!) : pic.file ? (stored.get(pic.file) ?? await storedFile(pic.file))?.blob() : null;
      if (!blob) continue;
      const e = await this.disk.write(pic.path, blob);
      p.files.set(low(pic.path), e);
      this.keep({ role: 'picture', path: e.path, size: e.size, time: e.time, item: id, key });
    }
    for (const f of [...this.files.values()]) if (f.role === 'picture' && f.item === id && !want.has(low(f.path))) { await this.disk.remove(f.path); this.forget(f); prune.add(dirOf(f.path)); }
    const e = await this.writeFile(p, x.file!, out.text, k, prune);
    if (!e) return false;
    this.keep({ role: 'note', path: e.path, size: e.size, time: e.time, hash: hashOf(out.text), text: out.text, item: id, kind: 'page', page: out.written, links: [...links], windows: wins, stamp: `${w}|${x.item.title}|${wins.map(pg => fps.get(pg) ?? '').join()}` });
    return true;
  }

  /** The pictures of a notebook or a whiteboard, made where they changed. One that only moved, after pages were added before it, is copied from where it was. True when there are more to make. */
  private async writePictures(p: Pass, id: string, list: { path: string; key: string; make: () => Promise<Blob> }[], prune: Set<string>): Promise<boolean> {
    let renders = 0, more = false;
    const want = new Set<string>();
    for (const { path, key, make } of list) {
      const known = this.get(path);
      want.add(low(path));
      if (known?.role === 'picture' && known.key === key && p.files.has(low(path))) continue;
      if (known && known.role !== 'picture') continue;
      const from = [...this.files.values()].find(f => f.role === 'picture' && f.item === id && f.key === key && low(f.path) !== low(path) && p.files.has(low(f.path)));
      let blob = from ? await this.disk.read(from.path).catch(() => null) : null;
      if (!blob) {
        if (renders >= RENDERS) { more = true; continue; }
        renders++;
        blob = await make();
        await breathe();
      }
      const e = await this.disk.write(path, blob);
      p.files.set(low(path), e);
      this.keep({ role: 'picture', path: e.path, size: e.size, time: e.time, item: id, key });
    }
    if (!more) for (const f of [...this.files.values()]) if (f.role === 'picture' && f.item === id && !want.has(low(f.path))) { await this.disk.remove(f.path); this.forget(f); prune.add(dirOf(f.path)); }
    return more;
  }

  /** What the slides and cards on a whiteboard show, by their strokes. Those of notes that are hidden from AI are not shown to it here either. */
  private async shownOn(inks: Ink[], plan: Plan, dir: string) {
    const out = new Map<string, { item: string; page?: string; hidden: boolean; what: string; file: string | null }>(), lists = new Map<string, PageRec[]>();
    for (const { rec } of inks) {
      const to = pageOf(rec), pg = to && await reading(db => db.get('pages', to.page)), id = to ? pg?.notebook ?? to.book : cardOf(rec), item = getItem(id ?? null);
      if (!id || !item) continue;
      const hidden = hiddenFromAi(item), name = `"${item.title || 'Untitled'}"`, file = plan.byItem.get(id)?.file;
      if (pg && !lists.has(id)) lists.set(id, await pagesOf(id));
      out.set(rec.id, {
        item: id, ...(pg && { page: pg.id }), hidden, file: !hidden && file ? relative(dir, file) : null,
        what: hidden ? 'something that the owner hides from AI' : to ? pg ? `page ${lists.get(id)!.findIndex(q => q.id === pg.id) + 1} of ${name}` : `a deleted page of ${name}` : `a card for the ${item.board ? 'whiteboard' : item.kind === 'base' ? 'database' : item.kind} ${name}`,
      });
    }
    return out;
  }
  private async writeBoard(p: Pass, x: Planned, k: Known | undefined, plan: Plan, prune: Set<string>) {
    const id = x.item.id, [page] = await pagesOf(id), dir = dirOf(x.file!);
    if (!page) return true;
    const on = await this.onBoard(page), shows = await this.shownOn(on.inks, plan, dir), all = [...shows.values()];
    const windows = [...new Set(all.flatMap(s => s.page && !s.hidden ? [s.page] : []))], links = [...new Set(all.map(s => s.item))], fps = await prints([page.id, ...windows]);
    const list = readingOrder(on.places.filter(q => !q.stray)), whole = list.length > 1 ? wholeOf(list) : null, over = whole && around(whole);
    /** A picture of a part of the board, which is made again when something in it changes. */
    let draw: ReturnType<Tools['board']> | null = null;
    const picture = (name: string, area: Box, res: number) => {
      const near = on.inks.filter(i => hits(i.box, area)), jpeg = near.some(i => i.rec.src), path = `${x.dir}${name}.${jpeg ? 'jpg' : 'png'}`;
      const key = hashOf(JSON.stringify([page.paper, area, near.map(i => i.rec.id).sort(), on.typed.filter(i => hits(i.box, area)).map(({ rec: { typed: b } }) => `${b!.id}:${b!.x}:${b!.y}:${b!.w}:${hashOf(keyOf(b!.doc))}`).sort(),
        near.flatMap(i => { const s = shows.get(i.rec.id); return s ? [`${s.what}:${s.hidden || (s.page && fps.get(s.page))}`] : []; })]));
      return { path, key, make: async () => (await (draw ??= this.tools.board(page, [...shows].flatMap(([stroke, s]) => s.hidden ? [stroke] : []))))(area, res, jpeg) };
    };
    const pictures = over ? [picture('board', over, Math.min(PICTURE_RES, 2000 / Math.max(over.x1 - over.x0, over.y1 - over.y0)))] : [], places: NonNullable<BookWritten['places']> = {}, home = new Map<string, string>();
    const out = writeBoard(x.item.title, over && { picture: relative(dir, pictures[0].path), area: over }, list.map((q): PlaceOut => {
      const key = placeKey(q.first), area = around(q.box), oldest = on.all.find(i => i.rec.order === q.first)!, mine = new Set(q.texts), pic = picture(`place-${key}`, area, pictureScale(area.x1 - area.x0, area.y1 - area.y0, PICTURE_RES));
      places[key] = { area, at: [oldest.box.x0, oldest.box.y0] };
      pictures.push(pic);
      q.texts?.forEach(t => home.set(t, key));
      return {
        key, ...(q.name && { name: q.name }), area, picture: relative(dir, pic.path),
        shows: on.inks.flatMap(i => { const s = shows.get(i.rec.id), { x0, y0, x1, y1 } = i.box; return s && (x0 + x1) / 2 > q.box.x0 && (x0 + x1) / 2 < q.box.x1 && (y0 + y1) / 2 > q.box.y0 && (y0 + y1) / 2 < q.box.y1 ? [{ what: s.what, file: s.file, box: i.box }] : []; }),
        texts: on.boxes.filter(b => mine.has(b.id)).sort((a, b) => a.y - b.y || a.x - b.x),
      };
    }));
    const more = await this.writePictures(p, id, pictures, prune), e = await this.writeFile(p, x.file!, out.text, k, prune);
    if (!e) return false;
    const book: BookWritten = { title: x.item.title, pages: list.map(q => ({ id: placeKey(q.first), short: placeKey(q.first) })), places, boxes: {} };
    for (const b of on.boxes) { const t = out.texts[b.id]; if (t) book.boxes[b.id] = { short: short(b.id), page: home.get(b.id)!, line: t.line, md: t.md, doc: b.doc }; }
    this.keep({ role: 'note', path: e.path, size: e.size, time: e.time, hash: hashOf(out.text), text: out.text, item: id, kind: 'board', book, windows, links, stamp: more ? '' : boardStamp(x.item.title, page.id, windows, links, fps) });
    if (more) { this.again = true; return false; }
    return true;
  }

  private async writeBook(p: Pass, x: Planned, k: Known | undefined, prune: Set<string>) {
    const id = x.item.id, list = await pagesOf(id), boxes = await boxesOn(list.map(pg => pg.id)), fps = await prints(list.map(pg => pg.id)), fileDir = dirOf(x.file!);
    const jpeg = (pg: PageRec) => !!pg.slide || !!pg.paper.file, pathOf = (pg: PageRec, i: number) => `${x.dir}page-${i + 1}.${jpeg(pg) ? 'jpg' : 'png'}`;
    const out = writeNotebook(x.item.title, list.map((pg, i) => ({
      id: pg.id, n: i + 1, w: pg.w, h: pg.h, paper: pg.paper.pattern, slide: !!pg.slide, picture: relative(fileDir, pathOf(pg, i)),
      texts: boxes.filter(b => b.page === pg.id).sort((a, b) => a.y - b.y || a.x - b.x).map(b => ({ id: b.id, x: b.x, y: b.y, w: b.w, doc: b.doc })),
    })));
    const more = await this.writePictures(p, id, list.map((pg, i) => ({ path: pathOf(pg, i), key: `${pg.id}:${fps.get(pg.id) ?? ''}`, make: () => this.tools.page(pg, jpeg(pg)) })), prune);
    const e = await this.writeFile(p, x.file!, out.text, k, prune);
    if (!e) return false;
    const book: BookWritten = { title: x.item.title, pages: list.map(pg => ({ id: pg.id, short: short(pg.id) })), boxes: {} };
    for (const b of boxes) { const t = out.texts[b.id]; if (t) book.boxes[b.id] = { short: short(b.id), page: b.page, line: t.line, md: t.md, doc: b.doc }; }
    this.keep({ role: 'note', path: e.path, size: e.size, time: e.time, hash: hashOf(out.text), text: out.text, item: id, kind: 'notebook', book, stamp: more ? '' : bookStamp(x.item.title, list.map(pg => `${pg.id}:${fps.get(pg.id)}`)) });
    if (more) { this.again = true; return false; }
    return true;
  }

  private async writeBase(p: Pass, x: Planned, k: Known | undefined, stamp: string) {
    const text = `# ${fileTitle(x.item.title)}\n\n<!-- An Inkove database, here only to read. -->\n\n${tableOf(x.item, childrenOf(allItems(), x.item.id), () => null)}`;
    const e = await this.writeFile(p, x.file!, text, k, new Set());
    if (!e) return false;
    this.keep({ role: 'note', path: e.path, size: e.size, time: e.time, hash: hashOf(text), text, item: x.item.id, kind: 'base', stamp });
    return true;
  }

  /** AGENTS.md and CLAUDE.md, with what the owner wrote in them kept. */
  private async writeGuides(p: Pass, root: Item) {
    const name = root.title || this.link.name, stamp = `${GUIDE_VERSION}|${name}`;
    for (const g of GUIDES) {
      const k = this.get(g), on = p.files.get(low(g));
      if (k && on && k.size === on.size && k.time === on.time && k.stamp === stamp) continue;
      if (on && !k && this.now() - on.time < SETTLE) continue;
      const before = on ? await this.text(p, on.path) : null, text = withGuide(before, name);
      const e = text === before && on ? on : await this.disk.write(on?.path ?? g, text);
      this.keep({ role: 'guide', path: e.path, size: e.size, time: e.time, hash: hashOf(text), stamp });
    }
  }

  /* ---------- many notes gone at once ---------- */
  /** The owner's answer: to the Trash, or written back. */
  async answer(trashThem: boolean) {
    const ids = this.link.paused ?? [];
    this.link = { ...this.link, paused: null };
    await putLink(this.link);
    const notes = this.notes(), parts: Undo[] = [];
    for (const id of ids) { const k = notes.get(id); if (k) this.forget(k); }
    if (trashThem) {
      const set = new Set(ids), outer = ids.filter(id => { for (let i = getItem(getItem(id)?.parent ?? null); i; i = getItem(i.parent)) if (set.has(i.id)) return false; return true; });
      for (const id of outer) trash(id);
      parts.push({ kind: 'trashed', items: outer });
      await addChange({ link: this.link.id, at: this.now(), title: `Moved ${outer.length} notes to the Trash`, parts });
    }
    await this.saveKnown();
    await this.run(true);
  }
}

/** The handwriting and windows of `mine` that a merge left out, put back at the end. It never happens, but if it did, nothing is lost. */
function keepAll(next: PageVersion, mine: PageVersion): PageVersion {
  const have = keptIn(next.doc), lost = [...keptIn(mine.doc)].filter(([key]) => !have.has(key)).map(([, b]) => b);
  return lost.length ? { ...next, doc: { ...next.doc, content: [...next.doc.content ?? [], ...lost] } } : next;
}
/** What a notebook's file is written from: when it changes, the file is written again. The number goes up when the way notebook files are written changes (2: page lines say how big their pictures are). */
const bookStamp = (title: string, pages: string[]) => hashOf(JSON.stringify([2, title, pages]));
/** The same for a whiteboard, and for what its slides and cards show. */
const boardStamp = (title: string, page: string, windows: string[], links: string[], fps: Map<string, string>) =>
  hashOf(JSON.stringify([1, title, [page, ...windows].map(id => fps.get(id) ?? ''), links.map(id => { const i = getItem(id); return i ? [i.title, hiddenFromAi(i)] : null; })]));
async function pageStamp(id: string) { return (await docStamps([id])).get(id) ?? ''; }
function summary(titles: string[]) {
  // Each part starts with what was done ("Changed", "Added"): after the first, in small letters.
  const all = [...new Set(titles)].map((t, i) => i ? t[0].toLowerCase() + t.slice(1) : t);
  return all.length <= 2 ? all.join(', ') : `${all.slice(0, 2).join(', ')} and ${all.length - 2} more`;
}

/** Takes back a change made in the folder, as far as nothing was done since that it would undo too. */
export async function undoChange(c: Change) {
  for (const part of [...c.parts].reverse()) {
    switch (part.kind) {
      case 'page': {
        if (!getItem(part.item)) break;
        const w = await pageStamp(part.item), rec = await readPage(part.item), now: PageVersion = { doc: rec?.doc ?? EMPTY, jots: rec?.jots ?? [] };
        const back = keepAll(mergePage(part.after, now, part.before), now);
        if (keyOf(back) === keyOf(now)) break;
        const saved = await saveDoc(part.item, back.doc, back.jots, () => ({ w, base: now, merge: mergePage }));
        if (saved) tellRemote({ ...none(), docs: [{ id: part.item, doc: saved.doc, jots: saved.jots, w: saved.w }] });
        break;
      }
      case 'boxes': {
        const ids = [...new Set([...part.before, ...part.after].map(b => b.id))], had = new Map(part.before.map(b => [b.id, b])), left = new Map(part.after.map(b => [b.id, b]));
        const now = new Map((await reading(db => Promise.all(ids.map(id => db.get('boxes', id))))).flatMap(b => b ? [[b.id, b] as const] : []));
        const put: BoxRec[] = [], gone: BoxRec[] = [];
        for (const id of ids) {
          const was = had.get(id), after = left.get(id), here = now.get(id);
          if (after && here && keyOf(here.doc) !== keyOf(after.doc)) continue;   // changed since: it stays
          if (was) { if (!here || keyOf(here) !== keyOf(was)) put.push(was); } else if (here) gone.push(here);
        }
        if ((put.length || gone.length) && await save(['boxes'], tx => { for (const b of put) void tx.objectStore('boxes').put(b); for (const b of gone) void tx.objectStore('boxes').delete(b.id); }))
          tellRemote({ ...none(), boxes: put, boxesGone: gone.map(b => ({ id: b.id, page: b.page })) });
        break;
      }
      case 'pages': {
        // Pages that were added go again, unless something else was written on them since. Pictures that were added go.
        const added = new Set(part.strokes.map(s => s.id)), drop: PageRec[] = [];
        for (const pg of part.pages) {
          const [ink, typed] = await Promise.all([strokesOf(pg.id), reading(db => db.getAllKeysFromIndex('boxes', 'page', pg.id))]);
          if (!typed.length && ink.every(s => added.has(s.id))) drop.push(pg);
        }
        const strokes = part.strokes;
        if ((drop.length || strokes.length) && await save(['pages', 'strokes'], tx => { for (const s of strokes) void tx.objectStore('strokes').delete(s.id); for (const pg of drop) void tx.objectStore('pages').delete(pg.id); }))
          tellRemote({ ...none(), pagesGone: drop, strokesGone: strokes.map(s => ({ id: s.id, page: s.page })) });
        break;
      }
      case 'made': for (const id of part.items) if (getItem(id) && !getItem(id)!.trashed) trash(id); break;
      case 'renamed': if (getItem(part.item)?.title === part.to) rename(part.item, part.from); break;
      case 'moved': if (getItem(part.item)?.parent === part.to && canMove(part.item, part.from)) update(part.item, { parent: part.from, order: Date.now() }); break;
      case 'trashed': for (const id of part.items) if (getItem(id)?.trashed) restore(id); break;
    }
  }
  if (c.id !== undefined) await markUndone(c.id);
}

