// Syncing through the hidden Inkove folder in Google Drive, for when devices are not together.
//
// Each device only ever adds files of its own, so two devices never write the same one. What changed goes up
// as a log. Logs are joined now and then: 40 small ones into one, and later 12 of those into one. So whatever
// is written goes up three times at most, however big the library is. A big typed page gets a log of its own,
// and its next version takes the place of that one. Older versions of the app made summaries of everything
// (`snap-`), which are still read. Pictures and PDFs go up once each, named by their contents.
import { gunzip, gzip, strFromU8, strToU8 } from 'fflate';
import { device } from './clock';
import { coverFile, database, filesOfPage, filesOfStrokes } from '../data/db';
import { storedFile, usedFiles, type Stored } from '../data/files';
import type { About } from '../data/keeper';
import { smallOf } from '../data/small';
import type { BoxRec, PageRec, StickerRec, ThumbRec } from '../data/types';
import { penPause } from '../ink/pen';
import { Drive, type DriveFile } from './drive';
import type { Place } from './files';
import { wire } from './link';
import { SignInAgain } from './google';
import { liveNow } from './live';
import { apply, collect, noteSent, pendingKeys, sent, unsent, type Applied, type Rec } from './store';

const zip = (data: Uint8Array) => new Promise<Uint8Array>((ok, fail) => gzip(data, { level: 6 }, (e, out) => e ? fail(e) : ok(out)));
const unzip = (data: Uint8Array) => new Promise<Uint8Array>((ok, fail) => gunzip(data, (e, out) => e ? fail(e) : ok(out)));
let stamped = 0;
/** A time in file names that sorts in order. Never the same twice. */
const stamp = () => (stamped = Math.max(Date.now(), stamped + 1)).toString(36).padStart(9, '0');
const LOG = 'log-', FILE = 'file-', HOLD = 'hold-', MINUTE = 60_000, HOUR = 60 * MINUTE, DAY = 24 * HOUR;
/** What the name of a file says. For a log: which device made it, when, and at the end how often it was joined ('', '1' or '2'), or which big page is in it. */
function partsOf(f: DriveFile) { const [kind, by, at, ...more] = f.name.split('-'); return { kind, by, at, end: more.join('-') }; }
const isLog = (f: DriveFile) => /^(log|snap)-/.test(f.name), older = (a: DriveFile, b: DriveFile) => partsOf(a).at < partsOf(b).at ? -1 : 1;

/** Characters of changes in one log, before it is packed. */
const MOST = 2_000_000;
/** A typed page with more characters than this gets a log of its own. */
const BIG_PAGE = 150_000;
/** Changes written at once from a log. A device nearby sends this many at a time too. */
const PART = 300;
/** Logs smaller than this many bytes are small or middling, and bigger ones are left alone. More than so many of a kind are joined. */
const SMALL = 100_000, MIDDLE = 500_000, MANY_SMALL = 40, MANY_MIDDLE = 12;
/** Reading or removing this many files at once is a lot quicker than one after the other. */
const TOGETHER = 6;
/** Pictures and PDFs go up for this long. Then the next round looks after the notes first, and goes on with them. */
const SLICE = 15_000;
/** Pictures and PDFs that no note shows any more leave Drive after this many days on which that was seen. A device that was offline all that time may still need one. */
const UNUSED_DAYS = 60;
/** Bigger files go up from where they are stored, without all of it in memory. */
const AT_ONCE = 32 << 20;
const get = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const put = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* worked out again next time */ } };
const parsed = <T>(k: string, without: T): T => { try { return JSON.parse(get(k) ?? 'null') as T ?? without; } catch { return without; } };

/** An older version of the app skipped kinds of notes it didn't know. After an update, everything in the cloud is read again. */
const KINDS = '6';
function known() {
  try { const same = localStorage.getItem('drive-kinds') === KINDS; if (!same) { localStorage.removeItem('drive-read'); localStorage.setItem('drive-kinds', KINDS); } return same; } catch { return true; }
}

interface Batch { device: string; recs: Rec[] }
/**
 * Pictures and PDFs are stored in Drive under their id, with their name and type in a small file beside them. `small` is a
 * small copy of a picture that is w by h itself, or of the first page of a PDF. It shows on devices that don't have the file.
 */
interface FileAbout { name: string; type?: string; password?: string; w?: number; h?: number; small?: string }
/** One with a small copy in it is bigger than this. */
const WITH_COPY = 1500;
const describe = async (f: Stored) => {
  const c = await smallOf(f.id).catch(() => null), about: FileAbout = { name: f.name, ...(f.type && { type: f.type }), ...(f.password && { password: f.password }), ...(c && { w: c.w, h: c.h, small: btoa(Array.from(new Uint8Array(c.data), b => String.fromCharCode(b)).join('')) }) };
  return strToU8(JSON.stringify(about));
};

export class CloudSync implements Place {
  private drive = new Drive();
  private seen = new Set(known() ? parsed<string[]>('drive-read', []) : []);
  /** What is in Drive, by name, as of the last look, and when all of it was listed. */
  private names = new Map<string, DriveFile>();
  private listed = 0;
  /** Pictures and PDFs that Drive may not have yet. One leaves this list only once it is there. The first time, that is everything here. */
  private toSend: Set<string> | null = null;
  /** There are more of them than went up in this round. */
  more = false;
  /** Those that could not go up. Each is tried again after a minute, and then later each time, so that a big one doesn't go out in vain all the time. */
  private failed = new Map<string, { error: unknown; wait: number; until: number }>();
  /** While everything here is compared with everything there: 'mark' until all that is here counts as not there, then 'read' until all that is there was read. */
  private again = (get('drive-again') ?? '') as '' | 'mark' | 'read';
  /** Whether there was nothing at all here when it began. */
  private empty: Promise<boolean> | false = database().then(async db => !(await db.getAllKeys('meta', undefined, 1)).length).catch(() => false);
  private joinFrom = 0;
  /** Shows what came from the cloud. */
  onApplied: (a: Applied) => void = () => {};

  /** One round: what the other devices put there comes in, then what changed here goes up. */
  async round() {
    const whole = await this.look(), gone = await this.empty;
    this.empty = false;
    if (gone || whole && this.strange() && await this.look(true) && this.strange()) this.startOver();
    else if (whole) this.forget();
    if (this.again === 'mark') { await unsent(); this.next('read'); }
    const all = await this.download();
    if (this.again) { if (!all) return; this.next(''); }
    if (all) await this.clean().catch(error => { console.warn('Drive is tidied up later:', error); });   // before anything goes up, as Drive may be full
    await this.upload();
    await this.join();
  }
  /** Someone asked for a round, or the internet is back: what could not go up is tried again now. */
  hurry() { for (const f of this.failed.values()) f.until = 0; }
  /**
   * Looks at what is there. The list gets long over the years, so it asks for all of it only at first and once an hour, and
   * otherwise for what is new. The newest file it knows has to be in the answer. If it is not, that was taken away meanwhile,
   * or Drive didn't take the question, and it asks for all of it after all. True when it did.
   */
  private async look(all = false): Promise<boolean> {
    let newest: DriveFile | null = null;
    for (const f of this.names.values()) if (!newest || f.modifiedTime > newest.modifiedTime) newest = f;
    if (newest && !all && Date.now() - this.listed < HOUR) {
      const { id, modifiedTime } = newest, some = await this.drive.list('', [], Date.parse(modifiedTime) - HOUR).catch(() => []);
      if (some.some(f => f.id === id)) { for (const f of some) this.names.set(f.name, f); return false; }
    }
    this.names = new Map((await this.drive.list()).map(f => [f.name, f]));
    this.listed = Date.now();
    return true;
  }
  /** Whether nothing that this device wrote or read is there any more: it is the first time, another account, or someone emptied the folder. */
  private strange() { return ![...this.names.values()].some(f => isLog(f) && (partsOf(f).by === device || this.seen.has(f.id))); }
  /** Compares everything here with everything there. What only one of them has goes to the other. */
  private startOver() { this.next('mark'); this.seen.clear(); put('drive-read', '[]'); this.toSend = null; }
  private next(again: '' | 'mark' | 'read') { this.again = again; put('drive-again', again); }
  /** Forgets logs that other devices have since tidied away. */
  private forget() {
    const ids = new Set([...this.names.values()].map(f => f.id)), left = [...this.seen].filter(id => ids.has(id));
    if (left.length < this.seen.size) { this.seen = new Set(left); put('drive-read', JSON.stringify(left)); }
  }
  private async remove(f: DriveFile) { await this.drive.remove(f.id); if (this.names.get(f.name)?.id === f.id) this.names.delete(f.name); }
  /** A picture or PDF came to this device. Drive should have it too. */
  send(id: string) { this.toSend?.add(id); }

  /* ---------- getting pictures and PDFs ---------- */
  async about(id: string, now: boolean): Promise<About | null> {
    const name = `${FILE}${id}`;
    if (!this.names.has(name) && now) for (const f of await this.drive.list('', [name, `${name}.json`])) this.names.set(f.name, f);   // it may have come a moment ago
    const f = this.names.get(name), small = this.names.get(`${name}.json`);
    if (!f) return null;
    const { name: title, type, password } = small ? await this.aboutIn(small) : { name: 'File' } as FileAbout;
    return { name: title, ...(type && { type }), ...(password && { password }), size: Number(f.size), sum: f.sha256Checksum };
  }
  private aboutIn = async (f: DriveFile) => JSON.parse(new TextDecoder().decode(await this.drive.read(f.id))) as FileAbout;
  async read(id: string, from: number, to: number) {
    const f = this.names.get(`${FILE}${id}`);
    if (!f) throw new Error('It is not in Drive any more');
    return this.drive.part(f.id, from, to);
  }
  async account() { return this.drive.account(); }

  /* ---------- what can leave a device ---------- */
  /** Whether it has been looked at. Before that, nothing counts as safe there. */
  get known() { return this.names.size > 0; }
  /** How big a file is that Drive had at the last look, or 0. */
  sizeOf(id: string) { return Number(this.names.get(`${FILE}${id}`)?.size) || 0; }
  /** Whether it had the same file, complete. Ids are the start of the SHA-256 of what is in a file, and Drive works that out from what it has. */
  safe(id: string, size: number) { const f = this.names.get(`${FILE}${id}`); return !!f && Number(f.size) === size && !!f.sha256Checksum?.startsWith(id); }
  /** Which of these it has now, the same and complete. */
  async holds(files: { id: string; size: number }[]): Promise<Set<string>> {
    for (let i = 0; i < files.length; i += 40) {
      const part = files.slice(i, i + 40), there = await this.drive.list('', part.map(f => `${FILE}${f.id}`));
      for (const f of part) this.names.delete(`${FILE}${f.id}`);
      for (const f of there) this.names.set(f.name, f);
    }
    return new Set(files.flatMap(f => this.safe(f.id, f.size) ? f.id : []));
  }
  /** Whether Drive has a small copy of a file. */
  hasCopy(id: string) { return Number(this.names.get(`${FILE}${id}.json`)?.size) > WITH_COPY; }
  /** The small copy that Drive has of a file, or null. */
  async copyOf(id: string): Promise<ThumbRec | null> {
    const f = this.names.get(`${FILE}${id}.json`), a = f && await this.aboutIn(f);
    return a?.small ? { id: a.type ? id : `${id}:1`, data: Uint8Array.from(atob(a.small), c => c.charCodeAt(0)).buffer, w: a.w, h: a.h } : null;
  }
  /** Adds a small copy where Drive has none. True when it did. */
  async addCopy(id: string): Promise<boolean> {
    const name = `${FILE}${id}.json`, f = this.names.get(name), here = f && !this.hasCopy(id) ? await storedFile(id) : null, about = here && await describe(here);
    if (!f || !about || about.length <= WITH_COPY) return false;
    this.names.set(name, await this.drive.write(f.id, about));
    return true;
  }
  /** Says how much of the pictures and PDFs this device keeps, by the name of a small file: 'all', or something else. Said again every week, because a device can be gone for good. */
  async sayRoom(room: string) {
    if (!this.known) return;
    const start = `${HOLD}${device}-`, name = `${start}${room}`, mine = [...this.names.values()].filter(f => f.name.startsWith(start));
    if (mine.length === 1 && mine[0].name === name && Date.now() - Date.parse(mine[0].modifiedTime) < 7 * DAY) return;
    this.names.set(name, await this.drive.create(name, strToU8('{}'), 'application/json'));
    for (const f of mine) { if (f.name !== name) this.names.delete(f.name); await this.drive.remove(f.id); }
  }
  /** Whether another device keeps all of them, and said so in the last two months. */
  get allElsewhere() {
    const says = new Map<string, DriveFile>();   // the latest of each device
    for (const f of this.names.values()) if (f.name.startsWith(HOLD) && f.modifiedTime > (says.get(partsOf(f).by)?.modifiedTime ?? '')) says.set(partsOf(f).by, f);
    return [...says].some(([by, f]) => by !== device && partsOf(f).at === 'all' && Date.now() - Date.parse(f.modifiedTime) < 60 * DAY);
  }

  /* ---------- logs ---------- */
  /** What is in these logs, one after the other, with the next few on their way. Null for one that was taken away: its device has just joined it with others. */
  private async *batches(files: DriveFile[]): AsyncGenerator<[DriveFile, Batch | null]> {
    const next = [...files], coming: Promise<ArrayBuffer | null>[] = [];
    for (const f of files) {
      while (next.length && coming.length < TOGETHER) {
        const data = this.drive.read(next.shift()!.id).catch((e: unknown) => { if (String(e).includes(' 404')) return null; throw e; });
        data.catch(() => {});   // when it fails, that is said once its turn comes
        coming.push(data);
      }
      const data = await coming.shift()!;
      yield [f, data && JSON.parse(strFromU8(await unzip(new Uint8Array(data)))) as Batch];
    }
  }
  /** Reads what is new from the other devices. False when some of it was taken away every time, so that it has to look again later. */
  private async download(): Promise<boolean> {
    for (let tries = 0; tries < 4; tries++) {
      const unread = [...this.names.values()].filter(f => isLog(f) && !this.seen.has(f.id) && (this.again || partsOf(f).by !== device)).sort(older);
      if (!unread.length) return true;
      let gone = false;
      for await (const [f, batch] of this.batches(unread)) {
        if (!batch) { gone = true; break; }
        // In parts, like changes from a device nearby: one long write would hold up opening pages and notebooks.
        for (let i = 0; i < batch.recs.length; i += PART) {
          const part = batch.recs.slice(i, i + PART);
          this.onApplied(await apply(part, true, liveNow));
          if (this.again) await sent(part);
        }
        this.seen.add(f.id);
        put('drive-read', JSON.stringify([...this.seen]));
      }
      await this.look(gone);
      if (!gone) return true;
    }
    return false;
  }
  /** Writes logs with what `read` gives for these keys, as much in each as fits. */
  private async write(keys: string[], read: (some: string[]) => Promise<Rec[]>, end = '', wrote: (recs: Rec[]) => Promise<void> = async () => {}) {
    const log = async (recs: Rec[], texts: string[], end: string) => {
      const name = `${LOG}${device}-${stamp()}${end && `-${end}`}`, made = await this.drive.create(name, await zip(strToU8(`{"device":"${device}","recs":[${texts.join()}]}`)), 'application/gzip');
      this.names.set(name, made);
      await wrote(recs);
      // What was in a log of its own before has a later version now.
      const pages = new Set(recs.flatMap(r => r.k.startsWith('d/') ? r.k.slice(2) : []));
      if (pages.size) for (const f of this.mine()) if (f.id !== made.id && pages.has(partsOf(f).end)) await this.remove(f);
    };
    let recs: Rec[] = [], texts: string[] = [], size = 0;
    for (let i = 0; i < keys.length; i += 200) for (const r of await read(keys.slice(i, i + 200))) {
      const text = JSON.stringify(r, wire);
      if (text.length > BIG_PAGE && r.k.startsWith('d/')) { await log([r], [text], r.k.slice(2)); continue; }
      recs.push(r); texts.push(text); size += text.length;
      if (size > MOST) { await log(recs, texts, end); recs = []; texts = []; size = 0; }
    }
    if (recs.length) await log(recs, texts, end);
  }
  private mine() { return [...this.names.values()].filter(f => f.name.startsWith(`${LOG}${device}-`)); }
  private async upload() {
    const send = this.toSend ??= await usedFiles();
    await this.write(await pendingKeys(), collect, '', async recs => {
      for (const r of recs) referenced(r).forEach(f => send.add(f));
      await sent(recs);
      void noteSent(recs);
    });
    // Pictures and PDFs. When one can't go up now, the others still do.
    const began = Date.now();
    let wrong: unknown = null;
    this.more = false;
    for (const id of send) {
      const was = this.failed.get(id);
      if (was && Date.now() < was.until) { wrong ??= was.error; continue; }
      if (this.more = Date.now() - began > SLICE) break;
      try {
        const name = `${FILE}${id}`, f = this.names.has(name) ? null : await storedFile(id);
        if (f?.got && Date.now() - f.got < DAY) continue;   // the device that it came from is probably sending it. If not, this one does so tomorrow
        if (f) {
          if (!this.names.has(`${name}.json`)) this.names.set(`${name}.json`, await this.drive.create(`${name}.json`, await describe(f), 'application/json'));
          this.names.set(name, await this.drive.create(name, f.size > AT_ONCE ? f.blob() : await f.bytes(), f.type || 'application/octet-stream'));
        }
        send.delete(id); this.failed.delete(id);
      } catch (error) {
        if (error instanceof SignInAgain) throw error;
        const wait = Math.min(HOUR, (was?.wait ?? MINUTE / 2) * 2);
        this.failed.set(id, { error, wait, until: Date.now() + wait });
        wrong = error;
      }
    }
    if (wrong) throw wrong;
  }

  /* ---------- keeping Drive tidy ---------- */
  /** Joins logs of this device, when there are many. Nothing waits for it, and nothing is lost when it breaks off. Then it is tried again an hour later. */
  private async join() {
    if (Date.now() < this.joinFrom) return;
    try {
      // What was joined gets a name that says so. So nothing is ever joined more than twice.
      const isSmall = (f: DriveFile) => !partsOf(f).end && Number(f.size) < SMALL, small = this.mine().filter(isSmall);
      if (small.length > MANY_SMALL) await this.joinThese(small.sort(older), '1');
      const middle = this.mine().filter(f => ['', '1'].includes(partsOf(f).end) && !isSmall(f) && Number(f.size) < MIDDLE);
      if (middle.length > MANY_MIDDLE) await this.joinThese(middle.sort(older), '2');
    } catch (error) { this.joinFrom = Date.now() + HOUR; console.warn('Logs in Drive are joined later:', error); }
  }
  /** Joins these into one, with the latest of everything that is in them. */
  private async joinThese(logs: DriveFile[], end: string) {
    const said = new Map<string, Rec>();
    for await (const [, batch] of this.batches(logs)) {
      await penPause(400, 10_000);
      for (const r of batch?.recs ?? []) if ((said.get(r.k)?.c ?? '') <= r.c) said.set(r.k, r);
    }
    await this.write([...said.keys()], async some => {
      await penPause(400, 10_000);
      // What is here is the same or later. Should something not be here, it stays as the logs have it.
      const here = new Map((await collect(some)).map(r => [r.k, r]));
      return some.map(k => { const r = said.get(k)!, mine = here.get(k); return mine && mine.c >= r.c ? mine : r; });
    }, end);
    // Only once all of it is there do the old ones go.
    for (let i = 0; i < logs.length; i += TOGETHER) await Promise.all(logs.slice(i, i + TOGETHER).map(f => this.remove(f)));
  }
  /** Once a day: pictures and PDFs that no note shows any more leave after a long wait. */
  private async clean() {
    const today = String(Math.floor(Date.now() / DAY));
    // An app that was left open for days may be an old version, which doesn't know everything that can show a file.
    if (get('drive-cleaned') === today || Date.now() - performance.timeOrigin > DAY) return;
    const used = await usedFiles(), before = parsed<Record<string, number>>('drive-unused', {}), now: typeof before = {};
    // If nothing is used at all, it may be the notes that are missing.
    if (used.size) for (const id of new Set([...this.names.keys()].flatMap(n => n.match(/^file-(\w+)/)?.[1] ?? []))) if (!used.has(id)) {
      const days = (before[id] ?? 0) + 1;   // counted, as a clock can be wrong
      if (days <= UNUSED_DAYS) now[id] = days;
      else for (const f of await this.drive.list('', [`${FILE}${id}`, `${FILE}${id}.json`])) await this.remove(f);
    }
    put('drive-unused', JSON.stringify(now)); put('drive-cleaned', today);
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
