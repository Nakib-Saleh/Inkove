// How two devices find each other before they connect directly. A web page cannot look around the
// Wi-Fi by itself, so each device leaves a short note somewhere both can read: a file in the same
// Google Drive, or on the trial laptop. Only devices signed in to the same Drive see each other.
import { Drive, type DriveFile } from './drive';

/** A knock asks the other device to offer a connection again now. */
export interface Signal { from: string; to: string; name: string; kind: 'offer' | 'answer' | 'knock'; id: string; sdp: string }
/** `at`: when the device last said it was there, if known. */
export interface Seen { device: string; name: string; at?: number }
export interface Finder {
  start(): void;
  stop(): void;
  send(s: Signal): Promise<void>;
  /** Looks more often for a while, for example when the app comes back on screen. Eager: very often, for half a minute. */
  hurry(eager?: boolean): void;
  onPeers: (peers: Seen[]) => void;
  onSignal: (s: Signal) => void;
}

/** Through the trial server on the laptop. Only in the trial version of the app. */
export class TrialFinder implements Finder {
  onPeers: (peers: Seen[]) => void = () => {};
  onSignal: (s: Signal) => void = () => {};
  private timer = 0;
  private on = false;
  constructor(private me: () => Seen) {}
  start() { if (this.on) return; this.on = true; void this.poll(); }
  stop() { this.on = false; clearTimeout(this.timer); }
  hurry() { if (this.on) { clearTimeout(this.timer); void this.poll(); } }
  private async poll() {
    clearTimeout(this.timer);
    try {
      const r = await fetch('./signal/poll', { method: 'POST', body: JSON.stringify(this.me()) });
      if (r.status === 404) { this.on = false; return; }   // not the trial server
      const data = await r.json() as { peers: Seen[]; msgs: Signal[] };
      this.onPeers(data.peers);
      data.msgs.forEach(m => this.onSignal(m));
    } catch { /* tried again soon */ }
    if (this.on) this.timer = window.setTimeout(() => void this.poll(), 1200);
  }
  async send(s: Signal) { await fetch('./signal/send', { method: 'POST', body: JSON.stringify(s) }); }
}

interface Note { device: string; name: string; at: number; msgs: (Omit<Signal, 'from' | 'name'> & { at: number })[] }
const FRESH = 3 * 60_000;

/** Through a small file per device in the hidden Inkove folder in Google Drive. */
export class DriveFinder implements Finder {
  onPeers: (peers: Seen[]) => void = () => {};
  onSignal: (s: Signal) => void = () => {};
  private drive = new Drive();
  private mine: DriveFile | null = null;
  private note: Note;
  private read = new Map<string, string>();
  private heard = new Set<string>();
  private names = new Map<string, string>();
  private timer = 0;
  private on = false;
  private quickUntil = 0;
  /** While waiting for an answer, look even more often. */
  private eagerUntil = 0;
  /** Whether to keep looking every few seconds: on screen, and not connected to anyone. */
  urgent: () => boolean = () => false;
  private wrote = 0;
  private writing: Promise<unknown> = Promise.resolve();
  onProblem: (e: unknown) => void = () => {};

  constructor(private me: () => Seen) { const { device, name } = me(); this.note = { device, name, at: 0, msgs: [] }; }
  start() { if (this.on) return; this.on = true; this.quickUntil = Date.now() + FRESH; void this.poll(); }
  stop() { this.on = false; clearTimeout(this.timer); }
  hurry(eager = false) { if (!this.on) return; this.quickUntil = Date.now() + FRESH; if (eager) this.eagerUntil = Date.now() + 30_000; clearTimeout(this.timer); void this.poll(); }

  private save() {
    return this.writing = this.writing.then(async () => {
      this.note = { ...this.note, ...this.me(), at: Date.now(), msgs: this.note.msgs.filter(m => Date.now() - m.at < 2 * 60_000) };
      const body = JSON.stringify(this.note);
      this.mine = this.mine ? await this.drive.write(this.mine.id, body) : await this.drive.create(`peer-${this.note.device}`, new TextEncoder().encode(body), 'application/json');
      this.wrote = Date.now();
    }).catch(e => this.onProblem(e));
  }
  private async poll() {
    clearTimeout(this.timer);
    try {
      const files = (await this.drive.list('peer-')).filter(f => f.name.startsWith('peer-'));
      const own = files.filter(f => f.name === `peer-${this.note.device}`);
      if (!this.mine && own.length) { this.mine = own[0]; for (const extra of own.slice(1)) void this.drive.remove(extra.id); }
      // Say that this device is here, now and then.
      if (Date.now() - this.wrote > 60_000) await this.save();
      const peers: Seen[] = [];
      for (const f of files) {
        if (f.name === `peer-${this.note.device}` || Date.now() - Date.parse(f.modifiedTime) > 24 * 3600_000) continue;
        let note: Note | null = null;
        if (this.read.get(f.id) !== f.modifiedTime) {
          note = JSON.parse(new TextDecoder().decode(await this.drive.read(f.id))) as Note;
          this.read.set(f.id, f.modifiedTime);
          for (const m of note.msgs) {
            const key = `${note.device}:${m.kind}:${m.id}`;
            if (m.to !== this.note.device || this.heard.has(key) || Date.now() - m.at > 2 * 60_000) continue;
            this.heard.add(key);
            this.onSignal({ ...m, from: note.device, name: note.name });
          }
        }
        if (note) this.names.set(note.device, note.name);
        if (Date.now() - Date.parse(f.modifiedTime) < FRESH) peers.push({ device: f.name.slice(5), name: this.names.get(f.name.slice(5)) ?? '', at: Date.parse(f.modifiedTime) });
      }
      this.onPeers(peers);
    } catch (e) { this.onProblem(e); }
    // A device that is not connected keeps looking every few seconds while it is on screen: an offer from the other device
    // must be answered before it is given up, and that takes under half a minute.
    if (this.on) this.timer = window.setTimeout(() => void this.poll(), Date.now() < this.eagerUntil ? 1200 : Date.now() < this.quickUntil ? 2500 : this.urgent() ? 5000 : 30_000);
  }
  async send(s: Signal) {
    const { from: _, name: __, ...m } = s;
    this.note.msgs = [...this.note.msgs.filter(x => !(x.to === m.to && x.kind === m.kind)), { ...m, at: Date.now() }];
    this.eagerUntil = Date.now() + 30_000;
    await this.save();
    this.hurry();
  }
}
