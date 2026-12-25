// Syncing through the hidden Inkove folder in Google Drive, for when devices are not together.
//
// Each device only ever adds files of its own: a log file for each batch of changes, and now and
// then a summary of everything, after which its old logs go. So two devices never write the same
// file. Pictures and PDFs go up once each, named by their contents.
import { gunzip, gzip, strFromU8, strToU8 } from 'fflate';
import { device } from './clock';
import { coverFile, filesOfPage, filesOfStrokes } from '../data/db';
import type { BoxRec, PageRec, StickerRec } from '../data/types';
import { Drive, type DriveFile } from './drive';
import { wire } from './link';
import { allMeta, apply, collect, hasFile, keepFile, noteSent, nothing, pendingKeys, readFile, sent, usedFiles, type Applied, type Rec } from './store';
import { liveNow } from './live';

const zip = (data: Uint8Array) => new Promise<Uint8Array>((ok, fail) => gzip(data, { level: 6 }, (e, out) => e ? fail(e) : ok(out)));
const unzip = (data: Uint8Array) => new Promise<Uint8Array>((ok, fail) => gunzip(data, (e, out) => e ? fail(e) : ok(out)));
/** A time in file names that sorts in order. */
const stamp = () => Date.now().toString(36).padStart(9, '0');
const LOG = 'log-', SNAP = 'snap-', FILE = 'file-';
const MOST = 2_000_000;   // characters of changes in one file, before it is packed
/** Changes written at once from a file. A device nearby sends this many at a time too. */
const PART = 300;
const kept = (k: string): string[] => { try { return JSON.parse(localStorage.getItem(k) ?? '[]') as string[]; } catch { return []; } };
const keep = (k: string, v: string[]) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* read again next time */ } };

/** An older version of the app skipped kinds of notes it didn't know. After an update, everything in the cloud is read again. */
const KINDS = '6';
function known() {
  try { const same = localStorage.getItem('drive-kinds') === KINDS; if (!same) { localStorage.removeItem('drive-read'); localStorage.setItem('drive-kinds', KINDS); } return same; } catch { return true; }
}

interface Batch { device: string; recs: Rec[] }
/** Pictures and PDFs are stored in Drive under their id, with their name and type in a small file beside them. */
interface FileAbout { name: string; type?: string; password?: string }

export class CloudSync {
  private drive = new Drive();
  private read = new Set(known() ? kept('drive-read') : []);
  private allFilesChecked = false;
  /** Shows what came from the cloud. */
  onApplied: (a: Applied) => void = () => {};

  /** One round: what the other devices put there comes in, then what changed here goes up. */
  async round() {
    let files = await this.drive.list();
    files = await this.download(files);
    await this.upload(files);
  }
  async account() { return this.drive.account(); }

  private async download(files: DriveFile[]): Promise<DriveFile[]> {
    const names = new Map(files.map(f => [f.name, f]));
    // The newest summary from each device makes its older logs unnecessary.
    const newestSnap = new Map<string, string>();
    for (const f of files) if (f.name.startsWith(SNAP)) { const [, d, s] = f.name.split('-'); if (d !== device && s > (newestSnap.get(d) ?? '')) newestSnap.set(d, s); }
    const unread = files.filter(f => {
      const [kind, d, s] = f.name.split('-');
      if (d === device || this.read.has(f.id) || !(f.name.startsWith(LOG) || f.name.startsWith(SNAP))) return false;
      if (kind === 'log' && s < (newestSnap.get(d) ?? '') && !this.read.size) return false;   // a new device only needs the summary
      return true;
    }).sort((a, b) => a.name.split('-')[2].localeCompare(b.name.split('-')[2]));
    const missing = new Set<string>();
    for (const f of unread) {
      const batch = JSON.parse(strFromU8(await unzip(new Uint8Array(await this.drive.read(f.id))))) as Batch;
      // In parts, like changes from a device nearby: one long write would hold up opening pages and notebooks.
      for (let i = 0; i < batch.recs.length; i += PART) {
        const applied = await apply(batch.recs.slice(i, i + PART), true, liveNow);
        this.onApplied(applied);
        applied.missing.forEach(m => missing.add(m));
      }
      this.read.add(f.id);
      keep('drive-read', [...this.read]);
    }
    // Pictures and PDFs that pages here show but this device does not have yet.
    const arrived: string[] = [];
    for (const id of missing) {
      const f = names.get(`${FILE}${id}`), about = names.get(`${FILE}${id}.json`);
      if (!f || await hasFile(id)) continue;
      const info = about ? JSON.parse(new TextDecoder().decode(await this.drive.read(about.id))) as FileAbout : { name: 'File' };
      if (await keepFile({ id, ...info, data: await this.drive.read(f.id) })) arrived.push(id);
    }
    if (arrived.length) { const a = nothing(); a.files = arrived; this.onApplied(a); }
    // Forget files that other devices have since tidied away.
    const listed = new Set(files.map(f => f.id));
    if ([...this.read].some(id => !listed.has(id))) { this.read = new Set([...this.read].filter(id => listed.has(id))); keep('drive-read', [...this.read]); }
    return unread.length ? this.drive.list() : files;
  }

  private async upload(files: DriveFile[]) {
    const names = new Set(files.map(f => f.name)), keys = await pendingKeys(), used = new Set<string>();
    for (let i = 0; i < keys.length;) {
      // As many changes as fit in one file.
      let recs: Rec[] = [], size = 0;
      while (i < keys.length && size < MOST) {
        const more = await collect(keys.slice(i, i + 200));
        i += 200;
        recs = recs.concat(more);
        size += JSON.stringify(more, wire).length;
      }
      if (!recs.length) continue;
      for (const r of recs) referenced(r).forEach(f => used.add(f));
      await this.drive.create(`${LOG}${device}-${stamp()}`, await zip(strToU8(JSON.stringify({ device, recs } satisfies Batch, wire))), 'application/gzip');
      await sent(recs);
      void noteSent(recs);
    }
    // Pictures and PDFs: those of what just went up, and the first time everything here.
    if (!this.allFilesChecked) { (await usedFiles()).forEach(f => used.add(f)); this.allFilesChecked = true; }
    for (const id of used) {
      if (names.has(`${FILE}${id}`)) continue;
      const rec = await readFile(id);
      if (!rec) continue;
      const about: FileAbout = { name: rec.name, ...(rec.type && { type: rec.type }), ...(rec.password && { password: rec.password }) };
      await this.drive.create(`${FILE}${id}.json`, strToU8(JSON.stringify(about)), 'application/json');
      await this.drive.create(`${FILE}${id}`, rec.data, rec.type || 'application/octet-stream');
      names.add(`${FILE}${id}`);
    }
    // Many small logs: replace them with one summary of everything.
    const mine = files.filter(f => f.name.startsWith(`${LOG}${device}-`));
    if (mine.length > 40) await this.summarise(files);
  }

  private async summarise(files: DriveFile[]) {
    const at = stamp(), keys = (await allMeta()).map(m => m.k);
    let part = 0;
    for (let i = 0; i < keys.length;) {
      let recs: Rec[] = [], size = 0;
      while (i < keys.length && size < MOST) { const more = await collect(keys.slice(i, i + 200)); i += 200; recs = recs.concat(more); size += JSON.stringify(more, wire).length; }
      await this.drive.create(`${SNAP}${device}-${at}-${part++}`, await zip(strToU8(JSON.stringify({ device, recs } satisfies Batch, wire))), 'application/gzip');
    }
    // Only once the whole summary is there do the old ones go.
    for (const f of files) {
      const [kind, d, s] = f.name.split('-');
      if (d === device && (kind === 'log' || kind === 'snap') && s < at) await this.drive.remove(f.id);
    }
  }
}

/** The pictures and PDFs that a change shows. */
export function referenced(r: Rec): string[] {
  const v = r.v as { slide?: { file: string }; src?: string; doc?: unknown; jots?: unknown } | undefined;
  if (!v) return [];
  if (r.k.startsWith('p/')) return filesOfPage(r.v as PageRec);
  if (r.k.startsWith('i/')) return coverFile(r.v as { cover?: string | null });
  if (r.k.startsWith('b/')) return (r.v as BoxRec).files ?? [];
  if (r.k.startsWith('k/')) return filesOfStrokes((r.v as StickerRec).strokes);
  if (r.k.startsWith('s/')) return v.src ? [v.src] : [];
  if (r.k.startsWith('d/')) {
    const out = new Set<string>(), walk = (n: unknown) => {
      if (!n || typeof n !== 'object' || ArrayBuffer.isView(n) || (Array.isArray(n) && typeof n[0] === 'number')) return;
      const o = n as Record<string, unknown>;
      if (typeof o.src === 'string') out.add(o.src.startsWith('file:') ? o.src.slice(5) : o.src);
      for (const x of Object.values(o)) if (typeof x === 'object') walk(x);
    };
    walk(v.doc); walk(v.jots);
    return [...out];
  }
  return [];
}
