// Editing one typed page on two devices at the same time.
//
// While a page is open on both and they are connected, every change goes across as it is made, as
// steps. One device, the one with the smaller id, puts all the steps in order. The other sends it
// its own steps; when steps from the first arrive meanwhile, it moves its own steps to fit after
// them and sends them again. So both always end with the same page, nothing typed on either is lost
// or doubled, and undo still undoes only what was done on this device.
import type { EditorState, Transaction } from 'prosemirror-state';
import { Plugin, PluginKey } from 'prosemirror-state';
import { Step, type Transform } from 'prosemirror-transform';
import type { EditorView } from 'prosemirror-view';
import { docWithInk, jotsWithInk } from '../data/docs';
import type { Jot } from '../data/types';
import { live, type LivePage } from '../sync/live';
import { keyOf, mergePage, type PageVersion } from '../sync/merge';
import { BookStep } from './bookstep';
import './inkstep';
import { jotsOf } from './jots';
import { schema } from './schema';

/* ---------- steps not yet in order ---------- */
class Rebaseable { constructor(readonly step: Step, readonly inverted: Step) {} }
interface Co { on: boolean; version: number; unconfirmed: Rebaseable[] }
export const coKey = new PluginKey<Co>('co');
const coOf = (state: EditorState) => coKey.getState(state) ?? { on: false, version: 0, unconfirmed: [] };

/** Keeps the steps made here that the device putting them in order hasn't taken yet. */
export const coPlugin = () => new Plugin<Co>({
  key: coKey,
  state: {
    init: () => ({ on: false, version: 0, unconfirmed: [] }),
    apply(tr, co) {
      const set = tr.getMeta(coKey) as Co | undefined;
      if (set) return set;
      if (!co.on || !tr.docChanged) return co;
      return { ...co, unconfirmed: [...co.unconfirmed, ...tr.steps.map((s, i) => new Rebaseable(s, s.invert(tr.docs[i])))] };
    },
  },
});

/** Takes steps made here back, puts `over` in, and puts the steps made here in again after them. Null if `over` doesn't fit. */
function rebase(steps: Rebaseable[], over: Step[], tr: Transform): Rebaseable[] | null {
  for (let i = steps.length - 1; i >= 0; i--) tr.step(steps[i].inverted);
  for (const s of over) if (tr.maybeStep(s).failed) return null;
  const out: Rebaseable[] = [];
  for (let i = 0, from = steps.length; i < steps.length; i++) {
    const mapped = steps[i].step.map(tr.mapping.slice(from));
    from--;
    if (mapped && !tr.maybeStep(mapped).failed) {
      (tr.mapping as unknown as { setMirror(a: number, b: number): void }).setMirror(from, tr.steps.length - 1);
      out.push(new Rebaseable(mapped, mapped.invert(tr.docs[tr.docs.length - 1])));
    }
  }
  return out;
}

/** Steps in order, from `version` on. Those made here come first and are only marked as taken. Null if they don't fit this page. */
export function receive(state: EditorState, steps: Step[], origins: string[], me: string): Transaction | null {
  const co = coOf(state);
  let ours = 0, done = 0;
  while (ours < origins.length && origins[ours] === me) ours++;
  // What was written in windows is among the steps made here, because undo counts them, but it was never sent.
  for (let k = ours; done < co.unconfirmed.length && (k || !sent(co.unconfirmed[done])); done++) if (sent(co.unconfirmed[done])) k--;
  const version = co.version + steps.length, theirs = steps.slice(ours), tr = state.tr;
  let unconfirmed = co.unconfirmed.slice(done);
  if (!theirs.length) return tr.setMeta(coKey, { ...co, version, unconfirmed });
  const n = unconfirmed.length;
  if (n) { const r = rebase(unconfirmed, theirs, tr); if (!r) return null; unconfirmed = r; }
  else for (const s of theirs) if (tr.maybeStep(s).failed) return null;
  return tr.setMeta('rebased', n).setMeta('addToHistory', false).setMeta(coKey, { ...co, version, unconfirmed }).setMeta('live', true);
}
const sent = (r: Rebaseable) => !(r.step instanceof BookStep);
export const sendable = (state: EditorState) => { const co = coOf(state), out = co.on ? co.unconfirmed.filter(sent) : []; return out.length ? { version: co.version, steps: out.map(r => r.step) } : null; };
export const versionOf = (state: EditorState) => coOf(state).version;
/** The page without the steps made here that aren't in order yet: what the device putting them in order had too. */
export function confirmedDoc(state: EditorState) {
  const co = coOf(state);
  let doc = state.doc;
  for (let i = co.unconfirmed.length - 1; i >= 0; i--) { const r = co.unconfirmed[i].inverted.apply(doc); if (!r.doc) return null; doc = r.doc; }
  return doc;
}

/* ---------- one page shared with other devices ---------- */
export interface Host {
  readonly id: string;
  readonly view: EditorView;
  readonly me: string;
  /** True while the pen is writing: the page must not change under it. */
  busy(): boolean;
  /** The page as saved on this device, to merge with. */
  saved(): PageVersion;
  /** Shows this version of the page. `extra` adds to the change before it is made. */
  show(target: PageVersion, extra: (tr: Transaction) => void): void;
  /** Saves soon, even if nothing changed here. */
  saveSoon(): void;
}
type Msg = Record<string, unknown>;
const toWire = (steps: Step[]) => steps.map(s => s.toJSON() as unknown);
const fromWire = (list: unknown[]) => list.map(j => Step.fromJSON(schema, j as Record<string, unknown>));
const versionPage = (state: EditorState): PageVersion => ({ doc: state.doc.toJSON() as PageVersion['doc'], jots: jotsOf(state) });

export class Shared implements LivePage {
  /** When this device puts the steps in order: the devices it shares with, each with its session. */
  private followers = new Map<string, string>();
  private startedAt = new Map<string, number>();
  private starting = new Set<string>();
  private joining = false;
  private asking = 0;
  /** When another device does: which one, and this session. */
  private lead: { from: string; epoch: string } | null = null;
  /** The page as it last was in order with a device, to merge with if sharing starts again. */
  private last: { from: string; base: PageVersion } | null = null;
  private waitingFor: { version: number; at: number } | null = null;
  private queue: [string, Msg][] = [];
  private draining = 0;
  private retry = 0;
  private closed = false;
  private stop: () => void;

  constructor(private host: Host) { this.stop = live.add(this); }
  get id() { return this.host.id; }
  private get view() { return this.host.view; }
  private get state() { return this.host.view.state; }

  shared() {
    if (this.followers.size) return { with: [...this.followers.keys()], lead: this.host.me };
    if (this.lead?.epoch) return { with: [this.lead.from], lead: this.lead.from };
    return null;
  }

  others(devices: string[]) {
    if (this.closed) return;
    const me = this.host.me, first = [me, ...devices].sort()[0];
    if (!devices.length) { this.end(); return; }
    if (first === me) {
      if (this.lead) this.end();
      for (const d of [...this.followers.keys()]) if (!devices.includes(d)) this.followers.delete(d);
      for (const d of devices) if (!this.followers.has(d)) this.start(d);
      return;
    }
    if (this.followers.size) this.end();
    if (this.lead?.from !== first) {
      this.end();
      this.lead = { from: first, epoch: '' };
      // It starts by itself once it sees this page open here; asking as well covers a message that was missed.
      this.ask();
    }
  }

  /** Steps were made here. */
  changed() {
    if (this.closed) return;
    if (this.followers.size) queueMicrotask(() => this.flushOwn());
    else if (this.lead?.epoch) queueMicrotask(() => this.sendOwn());
  }

  hear(from: string, msg: Msg) {
    if (this.closed) return;
    if (this.host.busy() || this.queue.length || this.joining) { this.queue.push([from, msg]); this.drainSoon(); return; }
    try { this.handle(from, msg); } catch (e) { console.warn('Live editing:', e); this.restart(from); }
  }
  private drainSoon() {
    if (this.draining) return;
    this.draining = window.setTimeout(() => {
      this.draining = 0;
      if (this.closed) return;
      while (this.queue.length && !this.host.busy() && !this.joining && !this.closed) {
        const [from, msg] = this.queue.shift()!;
        try { this.handle(from, msg); } catch (e) { console.warn('Live editing:', e); this.restart(from); }
      }
      if (this.queue.length && this.host.busy()) this.drainSoon();
    }, 80);
  }
  private handle(from: string, msg: Msg) {
    switch (msg.t) {
      case 'co-join':
        // Both may ask at once: one start is enough.
        if (Date.now() - (this.startedAt.get(from) ?? 0) < 3000 && this.followers.has(from)) return;
        if (this.followers.has(from) || [this.host.me, from].sort()[0] === this.host.me) this.start(from);
        return;
      case 'co-start': this.join(from, msg); return;
      case 'co-steps':
        if (this.followers.has(from)) this.take(from, msg);
        else if (this.lead?.from === from) this.follow(msg);
        return;
    }
  }

  /* ---------- putting steps in order ---------- */
  private turnOn() {
    const co = coOf(this.state);
    if (!co.on) this.view.dispatch(this.state.tr.setMeta(coKey, { on: true, version: co.version, unconfirmed: [] }));
  }
  /** Starts sharing with another device: it gets the page as it is here, and the steps after it. */
  private async start(to: string) {
    if (this.starting.has(to)) return;
    this.starting.add(to);
    // The versions saved here, so it can tell which of its own changes this device doesn't have yet.
    const n = await live.versions(this.id).catch(() => ({}));
    this.starting.delete(to);
    if (this.closed) return;
    this.turnOn(); this.flushOwn();
    const epoch = crypto.randomUUID();
    this.followers.set(to, epoch); this.startedAt.set(to, Date.now());
    const page = versionPage(this.state);
    live.send(to, { t: 'co-start', page: this.id, epoch, v: versionOf(this.state), doc: page.doc, jots: page.jots, n });
  }
  private restart(from: string) {
    if (this.followers.has(from)) this.start(from);
    else if (this.lead?.from === from) { this.lead.epoch = ''; this.ask(); }
  }
  /** Asks the device that puts steps in order to start, until it does. */
  private ask() {
    clearTimeout(this.asking);
    if (this.closed || !this.lead || this.lead.epoch) return;
    live.send(this.lead.from, { t: 'co-join', page: this.id });
    this.asking = window.setTimeout(() => this.ask(), 3500);
  }
  /** Steps made here are in order at once. */
  private flushOwn() {
    if (!this.followers.size) return;
    const out = sendable(this.state);
    if (!out) return;
    this.view.dispatch(receive(this.state, out.steps, out.steps.map(() => this.host.me), this.host.me)!);
    this.tell(out.version, out.steps, out.steps.map(() => this.host.me));
  }
  private tell(version: number, steps: Step[], origins: string[]) {
    const wire = toWire(steps);
    for (const [to, epoch] of this.followers) live.send(to, { t: 'co-steps', page: this.id, epoch, v: version, steps: wire, origins });
  }
  /** Steps from a device that shares this page. They are taken only if they follow on from the latest. */
  private take(from: string, msg: Msg) {
    if (msg.epoch !== this.followers.get(from)) return;
    this.flushOwn();
    const version = versionOf(this.state);
    if (msg.v !== version) return;   // it missed some: it gets them, fits its steps after them and sends them again
    const steps = fromWire(msg.steps as unknown[]), origins = steps.map(() => from);
    const tr = receive(this.state, steps, origins, this.host.me);
    if (!tr) { this.start(from); return; }
    this.view.dispatch(tr);
    this.tell(version, steps, origins);
  }

  /* ---------- following another device's order ---------- */
  private join(from: string, msg: Msg) {
    if (this.lead?.from !== from) {
      const first = [this.host.me, from, ...this.followers.keys()].sort()[0];
      if (first !== from) return;
      this.end();
    }
    // What both had: the page as it is in order with that device now, or last was, or else the latest
    // version both saved. Anything here that isn't in it goes across.
    const now = this.lead?.from === from && this.lead.epoch ? confirmedDoc(this.state) : null;
    const base = now ? { doc: now.toJSON() as PageVersion['doc'], jots: jotsOf(this.state) } : this.last?.from === from ? this.last.base : undefined;
    if (base) { this.adopt(from, msg, base); return; }
    this.joining = true;
    const done = (b: PageVersion | null) => {
      this.joining = false;
      if (this.closed) return;
      try { this.adopt(from, msg, b); } catch (e) { console.warn('Live editing:', e); this.restart(from); }
      this.drainSoon();
    };
    live.sharedVersion(this.id, (msg.n ?? {}) as Record<string, number>).then(b => done(b as PageVersion | null), () => done(null));
  }
  private adopt(from: string, msg: Msg, base: PageVersion | null) {
    const theirs: PageVersion = { doc: docWithInk(msg.doc as PageVersion['doc']), jots: jotsWithInk((msg.jots ?? []) as Jot[]) };
    const mine = versionPage(this.state);
    const kept = keyOf(mine) === keyOf(theirs) || (base && keyOf(mine) === keyOf(base)) ? null : mergePage(base, mine, theirs);
    this.lead = { from, epoch: String(msg.epoch) };
    this.last = null;
    clearTimeout(this.asking);
    this.waitingFor = null;
    const v = Number(msg.v);
    this.host.show(theirs, tr => tr.setMeta(coKey, { on: true, version: v, unconfirmed: [] }).setMeta('addToHistory', false));
    // What was changed only here goes across as steps.
    if (kept && keyOf(kept) !== keyOf(theirs)) this.host.show(kept, tr => tr.setMeta('addToHistory', false));
    this.sendOwn();
  }
  private follow(msg: Msg) {
    if (!this.lead || msg.epoch !== this.lead.epoch) return;
    if (msg.v !== versionOf(this.state)) { this.restart(this.lead.from); return; }
    const tr = receive(this.state, fromWire(msg.steps as unknown[]), msg.origins as string[], this.host.me);
    if (!tr) { this.restart(this.lead.from); return; }
    this.view.dispatch(tr);
    this.waitingFor = null;
    this.sendOwn();
  }
  private sendOwn() {
    if (!this.lead?.epoch) return;
    const out = sendable(this.state);
    if (!out) return;
    const w = this.waitingFor;
    if (w && w.version === out.version && Date.now() - w.at < 2500) { this.later(); return; }
    this.waitingFor = { version: out.version, at: Date.now() };
    live.send(this.lead.from, { t: 'co-steps', page: this.id, epoch: this.lead.epoch, v: out.version, steps: toWire(out.steps) });
    this.later();
  }
  private later() { clearTimeout(this.retry); this.retry = window.setTimeout(() => this.sendOwn(), 2600); }

  /** Stops sharing. What is saved here goes across the usual way. */
  private end() {
    const was = this.followers.size || this.lead?.epoch;
    if (this.lead?.epoch) {
      const doc = confirmedDoc(this.state);
      if (sendable(this.state)) this.host.saveSoon();   // steps the other device may not have: they go across saved
      this.last = doc && { from: this.lead.from, base: { doc: doc.toJSON() as PageVersion['doc'], jots: jotsOf(this.state) } };
    }
    this.followers.clear();
    clearTimeout(this.asking);
    if (this.lead) this.lead.epoch = '';
    this.lead = null;
    this.waitingFor = null;
    clearTimeout(this.retry);
    const co = coOf(this.state);
    if (co.on && !this.view.isDestroyed) this.view.dispatch(this.state.tr.setMeta(coKey, { on: false, version: co.version, unconfirmed: [] }));
    if (was) live.ended(this.id);
  }
  close() {
    if (this.closed) return;
    this.end(); this.closed = true; this.stop();
    clearTimeout(this.draining); this.queue = [];
  }
}
