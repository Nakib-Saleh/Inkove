// Gets the pictures and PDFs that notes here show and that are not on this device: from a connected device, or from Drive.
//
// One at a time, in pieces. What is here of a file stays when the connection breaks or the app is closed, and the next try
// goes on from there, wherever it then comes from: the same file is the same everywhere. One that can't be had is asked for
// again until it is here, so nothing is lost when a transfer goes wrong. It is only kept when its SHA-256 is right.
import type { Coming } from '../data/coming';
import type { About } from '../data/keeper';
import { penPause } from '../ink/pen';

/** Somewhere to get files from. */
export interface Place {
  /** What it knows about a file, or null when it doesn't have it. `now`: someone is waiting for it, so it is worth a second look. */
  about(id: string, now: boolean): Promise<About | null>;
  /** A part of its contents. It may give fewer bytes, or the whole file. */
  read(id: string, from: number, to: number): Promise<ArrayBuffer>;
}
type Outcome = 'here' | 'nowhere' | 'broken' | 'wrong' | 'full' | 'passed' | 'unwanted';

const KB = 1 << 10, SMALL = 256 * KB, LARGE = 8192 * KB;
/** How long to wait before trying a file again, by how often it went wrong. When all of it came and it was not right, or there was no room for it, the next try is much later: it may be big. */
const WAITS = [3000, 10_000, 30_000, 60_000, 180_000], LONG = 15 * 60_000;

export class Fetcher {
  /** `now`: someone waits for it, higher is more recent. `at`: not before this time. `later`: not even when something changed. */
  private wanted = new Map<string, { now: number; failed: number; at: number; later?: boolean }>();
  private running: string | null = null;
  private timer = 0;
  /** How much to ask for at once: more on a fast connection, so that each piece takes a few seconds at most. */
  private piece = 1024 * KB;
  private asks = 0;

  constructor(private places: () => Place[], private arrived: (id: string) => void, private tell: (id: string, is: Coming | null) => void) {}

  /** `now`: they come before all others. */
  want(ids: Iterable<string>, now = false) {
    for (const id of ids) {
      const w = this.wanted.get(id);
      if (!w) this.wanted.set(id, { now: now ? ++this.asks : 0, failed: 0, at: 0 }); else if (now) { w.now = ++this.asks; w.at = 0; }
    }
    this.go();
  }
  /** Besides what someone is waiting for, get these and no others, in this order. */
  only(ids: string[]) {
    const all = new Set(ids);
    this.drop([...this.wanted].flatMap(([id, w]) => w.now || all.has(id) ? [] : id));
    for (const id of all) { const w = this.wanted.get(id); if (!w?.now) { this.wanted.delete(id); this.wanted.set(id, w ?? { now: 0, failed: 0, at: 0 }); } }
    this.go();
  }
  /** No longer needed. What is here of one stays, in case it is wanted again. */
  drop(ids: Iterable<string>) { for (const id of ids) if (this.wanted.delete(id)) this.tell(id, null); }
  /** Something changed that may help: a device connected, the internet is back, or there was a new look at Drive. */
  again() { for (const w of this.wanted.values()) if (!w.later) { w.at = 0; w.failed = Math.min(w.failed, 1); } this.go(); }
  get left() { return this.wanted.size; }

  private next(): string | null {
    let best: string | null = null, first = -1;
    for (const [id, w] of this.wanted) if (w.at <= Date.now() && w.now > first) { best = id; first = w.now; }
    return best;
  }
  private go() {
    clearTimeout(this.timer);
    if (this.running) return;
    const id = this.next();
    if (!id) {
      const soonest = Math.min(...[...this.wanted.values()].map(w => w.at));
      if (soonest < Infinity) this.timer = setTimeout(() => this.go(), Math.max(200, soonest - Date.now())) as unknown as number;
      return;
    }
    this.running = id;
    void this.get(id).catch((error: unknown): Outcome => { console.warn('A file did not come:', error); return /Quota/.test(String(error)) ? 'full' : 'broken'; }).then(out => {
      this.running = null;
      const w = this.wanted.get(id);
      if (out === 'here') { this.wanted.delete(id); this.tell(id, null); this.arrived(id); }
      else if (w && out !== 'passed') { w.later = out === 'wrong' || out === 'full'; w.at = Date.now() + (w.later ? LONG : WAITS[Math.min(w.failed++, WAITS.length - 1)]); this.tell(id, { ...this.seen(id), state: out === 'nowhere' || out === 'full' ? out : 'later' }); }
      this.go();
    });
  }
  private last: { id: string; got: number; size: number } | null = null;
  private seen(id: string) { return this.last?.id === id ? { got: this.last.got, size: this.last.size } : { got: 0, size: 0 }; }

  private async get(id: string): Promise<Outcome> {
    const { arriving } = await import('../data/keeper'), into = await arriving(id);
    let wrong = false, broke: unknown = null;
    for (const place of this.places()) try {
      const about = await place.about(id, !!this.wanted.get(id)?.now);
      if (!about?.size) continue;
      if (into.got > about.size) await into.restart();
      while (into.got < about.size) {
        const now = this.wanted.get(id)?.now ?? 0;
        this.last = { id, got: into.got, size: about.size };
        this.tell(id, { state: 'coming', got: into.got, size: about.size });
        await penPause(250, now ? 1500 : 60_000);   // the pen comes first
        if (!this.wanted.has(id)) return 'unwanted';
        const first = this.next();
        if (first && this.wanted.get(first)!.now > now) return 'passed';   // something that was just opened goes first
        const from = into.got, to = Math.min(about.size, from + this.piece), began = Date.now();
        let data = await place.read(id, from, to);
        if (from && data.byteLength === about.size) data = data.slice(from);   // it gave all of it
        if (!data.byteLength || data.byteLength > about.size - from) throw new Error('Not the part that was asked for');
        await into.add(data);
        const took = Date.now() - began;
        if (took < 1500) this.piece = Math.min(LARGE, this.piece * 2); else if (took > 8000) this.piece = Math.max(SMALL, this.piece / 2);
      }
      if (await into.done(about)) return 'here';
      wrong = true;   // nothing of it is kept
    } catch (error) { broke = error; this.piece = Math.max(SMALL, this.piece / 2); }   // the next place goes on from where this one stopped
    if (broke) throw broke;
    return wrong ? 'wrong' : 'nowhere';
  }
}

/* ---------- from a connected device ---------- */
/** How much goes across at once: small enough for live writing to pass between two parts. */
const PART = 256 * KB;
type Send = (msg: object, file?: ArrayBuffer) => Promise<void>;
type Answer = { msg: Record<string, unknown>; file?: ArrayBuffer };
const text = (v: unknown) => typeof v === 'string' ? v : undefined;

/** A connected device, as a place to get files from. */
export class Near implements Place {
  private asked = 0;
  private waiting = new Map<number, { ok: (a: Answer) => void; fail: (e: Error) => void; timer: number }>();
  constructor(private send: Send) {}
  private ask(id: string, at: number, n: number): Promise<Answer> {
    const q = ++this.asked;
    return new Promise((ok, fail) => {
      const timer = setTimeout(() => { this.waiting.delete(q); fail(new Error('The other device did not answer')); }, 20_000) as unknown as number;
      this.waiting.set(q, { ok, fail, timer });
      this.send({ t: 'get', q, id, at, n }).catch((e: Error) => { clearTimeout(timer); this.waiting.delete(q); fail(e); });
    });
  }
  /** Its answer came. */
  heard(msg: Record<string, unknown>, file?: ArrayBuffer) {
    const w = this.waiting.get(Number(msg.q));
    if (!w) return;
    this.waiting.delete(Number(msg.q)); clearTimeout(w.timer); w.ok({ msg, file });
  }
  closed() { for (const w of this.waiting.values()) { clearTimeout(w.timer); w.fail(new Error('Not connected')); } this.waiting.clear(); }

  async about(id: string): Promise<About | null> {
    const { msg } = await this.ask(id, 0, 0);
    return msg.size ? { name: text(msg.name) ?? 'File', size: Number(msg.size), type: text(msg.type), password: text(msg.password) } : null;
  }
  async read(id: string, from: number, to: number): Promise<ArrayBuffer> {
    // A few parts are on their way at once, or the time that each question takes would add up.
    const parts = await Promise.all(Array.from({ length: Math.ceil(Math.min(to - from, 4 * PART) / PART) }, async (_, i) => {
      const at = from + i * PART, n = Math.min(PART, to - at), { file } = await this.ask(id, at, n);
      if (file?.byteLength !== n) throw new Error('The other device does not have it any more');
      return file;
    }));
    return parts.length === 1 ? parts[0] : new Blob(parts).arrayBuffer();
  }
}
