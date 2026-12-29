// Syncing through the hidden Inkove folder in Google Drive, for when devices are not together.
//
// Each device only ever adds files of its own: a log file for each batch of changes, and now and
// then a summary of everything, after which its old logs go. So two devices never write the same
// file. Pictures and PDFs go up once each, named by their contents.
import { gunzip, gzip, strFromU8, strToU8 } from 'fflate';
import { device } from './clock';
import { coverFile, filesOfPage, filesOfStrokes } from '../data/db';
import { storedFile, usedFiles } from '../data/files';
import type { About } from '../data/keeper';
import type { BoxRec, PageRec, StickerRec } from '../data/types';
import { Drive, type DriveFile } from './drive';
import type { Place } from './files';
import { wire } from './link';
import { allMeta, apply, collect, noteSent, pendingKeys, sent, type Applied, type Rec } from './store';
import { SignInAgain } from './google';
import { liveNow } from './live';

const zip = (data: Uint8Array) => new Promise<Uint8Array>((ok, fail) => gzip(data, { level: 6 }, (e, out) => e ? fail(e) : ok(out)));
const unzip = (data: Uint8Array) => new Promise<Uint8Array>((ok, fail) => gunzip(data, (e, out) => e ? fail(e) : ok(out)));
/** A time in file names that sorts in order. */
const stamp = () => Date.now().toString(36).padStart(9, '0');
const LOG = 'log-', SNAP = 'snap-', FILE = 'file-';
const MOST = 2_000_000;   // characters of changes in one file, before it is packed
/** Changes written at once from a file. A device nearby sends this many at a time too. */
const PART = 300;
/** Bigger files go up from where they are stored, without all of it in memory. */
const AT_ONCE = 32 << 20;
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

export class CloudSync implements Place {
  private drive = new Drive();
  private seen = new Set(known() ? kept('drive-read') : []);
  /** What is in Drive, by name, as of the last look. */
  private names = new Map<string, DriveFile>();
  /** Pictures and PDFs that Drive may not have yet. One leaves this list only once it is there. The first time, that is everything here. */
  private toSend: Set<string> | null = null;
  /** Shows what came from the cloud. */
  onApplied: (a: Applied) => void = () => {};

  /** One round: what the other devices put there comes in, then what changed here goes up. */
  async round() {
    let files = await this.look();
    files = await this.download(files);
    await this.upload(files);
  }
  private async look() {
    const files = await this.drive.list();
    this.names = new Map(files.map(f => [f.name, f]));
    return files;
  }
  /** A picture or PDF came from a connected device. Drive should have it too. */
  send(id: string) { this.toSend?.add(id); }

  /* ---------- getting pictures and PDFs ---------- */
  async about(id: string, now: boolean): Promise<About | null> {
    const name = `${FILE}${id}`;
    if (!this.names.has(name) && now) for (const f of await this.drive.list('', [name, `${name}.json`])) this.names.set(f.name, f);   // it may have come a moment ago
    const f = this.names.get(name), small = this.names.get(`${name}.json`);
    if (!f) return null;
    const info = small ? JSON.parse(new TextDecoder().decode(await this.drive.read(small.id))) as FileAbout : { name: 'File' };
    return { ...info, size: Number(f.size), sum: f.sha256Checksum };
  }
  async read(id: string, from: number, to: number) {
    const f = this.names.get(`${FILE}${id}`);
    if (!f) throw new Error('It is not in Drive any more');
    return this.drive.part(f.id, from, to);
  }
  async account() { return this.drive.account(); }

  private async download(files: DriveFile[]): Promise<DriveFile[]> {
    // The newest summary from each device makes its older logs unnecessary.
    const newestSnap = new Map<string, string>();
    for (const f of files) if (f.name.startsWith(SNAP)) { const [, d, s] = f.name.split('-'); if (d !== device && s > (newestSnap.get(d) ?? '')) newestSnap.set(d, s); }
    const unread = files.filter(f => {
      const [kind, d, s] = f.name.split('-');
      if (d === device || this.seen.has(f.id) || !(f.name.startsWith(LOG) || f.name.startsWith(SNAP))) return false;
      if (kind === 'log' && s < (newestSnap.get(d) ?? '') && !this.seen.size) return false;   // a new device only needs the summary
      return true;
    }).sort((a, b) => a.name.split('-')[2].localeCompare(b.name.split('-')[2]));
    for (const f of unread) {
      const batch = JSON.parse(strFromU8(await unzip(new Uint8Array(await this.drive.read(f.id))))) as Batch;
      // In parts, like changes from a device nearby: one long write would hold up opening pages and notebooks.
      for (let i = 0; i < batch.recs.length; i += PART) {
        this.onApplied(await apply(batch.recs.slice(i, i + PART), true, liveNow));
      }
      this.seen.add(f.id);
      keep('drive-read', [...this.seen]);
    }
    // Forget files that other devices have since tidied away.
    const listed = new Set(files.map(f => f.id));
    if ([...this.seen].some(id => !listed.has(id))) { this.seen = new Set([...this.seen].filter(id => listed.has(id))); keep('drive-read', [...this.seen]); }
    return unread.length ? this.look() : files;
  }

  private async upload(files: DriveFile[]) {
    const keys = await pendingKeys(), send = this.toSend ??= await usedFiles();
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
      for (const r of recs) referenced(r).forEach(f => send.add(f));
      await this.drive.create(`${LOG}${device}-${stamp()}`, await zip(strToU8(JSON.stringify({ device, recs } satisfies Batch, wire))), 'application/gzip');
      await sent(recs);
      void noteSent(recs);
    }
    // Pictures and PDFs. When one can't go up now, the others still do, and the next round tries it again.
    let failed: unknown = null;
    for (const id of send) try {
      const name = `${FILE}${id}`, f = this.names.has(name) ? null : await storedFile(id);
      if (f) {
        const about: FileAbout = { name: f.name, ...(f.type && { type: f.type }), ...(f.password && { password: f.password }) };
        if (!this.names.has(`${name}.json`)) await this.drive.create(`${name}.json`, strToU8(JSON.stringify(about)), 'application/json');
        const made = await this.drive.create(name, f.size > AT_ONCE ? f.blob() : await f.bytes(), f.type || 'application/octet-stream');
        this.names.set(name, made);
      }
      send.delete(id);
    } catch (error) { failed = error; if (error instanceof SignInAgain) break; }
    if (failed) throw failed;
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
