// Runs syncing: direct connections to the other devices nearby, and the cloud for when they are apart.
//
// When two devices connect, they compare short summaries of everything they have and swap only what
// differs. After that, every change is sent the moment it is saved. Only one tab per device syncs;
// the others tell it what they changed.
import { checkSpace, comingNow, setWork, tellComing, tellMoved } from '../data/coming';
import { onLocalChange } from '../data/db';
import { noteUsed, saveWith, storedFile } from '../data/files';
import { getItem } from '../data/library';
import { keptHere, roomHere } from '../data/room';
import { penPause } from '../ink/pen';
import { device, deviceName } from './clock';
import { watchUse } from '../ui/in-use';
import { CloudSync } from './cloud';
import { DESK, fromPeer, leadDesk, startDesk } from './desk';
import { tellRemote } from './events';
import { Fetcher, Near } from './files';
import { DriveFinder, TrialFinder, type Finder, type Seen, type Signal } from './finder';
import { cloudKind, googleConfig, setGoogleConfig, signedIn, SignInAgain } from './google';
import { Link } from './link';
import { live, liveNow } from './live';
import { fastSyncOn, setSyncStatus, syncStatus } from './status';
import { allMeta, apply, breathe, bucketOf, collect, compare, digest, noteSent, sharedVersion, STEP, versionsOf, type Applied, type Rec } from './store';

/** Devices with a different number cannot sync with each other, and say so. */
const VERSION = 1;
const me = (): Seen => ({ device, name: deviceName() });
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

/** `near`: it can give files in parts. Older versions of the app only send whole ones. */
interface Peer { device: string; name: string; link: Link; live: boolean; desk: number; near: Near | null; offer?: string; since: number }
const peers = new Map<string, Peer>();
let finders: Finder[] = [];
let cloud: CloudSync | null = null;
let started = false;

/** Other devices seen lately, connected or not, and how many tries to connect to them failed in a row. */
const seen = new Map<string, { name: string; at: number; failed: number }>();
/** What each finder saw last time it looked. */
const lists = new Map<Finder, Set<string>>();
const isLive = (other: string) => !!peers.get(other)?.live;
function showPeers() {
  // There: in the latest list, and said so in the last minute and a half (a device in the background stops saying it).
  const listed = new Set([...lists.values()].flatMap(l => [...l]));
  const live = [...peers.values()].filter(p => p.live), near = [...seen].filter(([d, s]) => listed.has(d) && Date.now() - s.at < 90_000 && !isLive(d));
  const next = { peers: live.map(p => ({ device: p.device, name: p.name, live: true, desk: p.desk })), looking: finders.length > 0, near: near.map(([, s]) => s.name || 'your other device'), stuck: near.some(([, s]) => s.failed >= 3) };
  const now = syncStatus();
  if (JSON.stringify([now.peers, now.looking, now.near, now.stuck]) !== JSON.stringify([next.peers, next.looking, next.near, next.stuck])) setSyncStatus(next);
}
/** On a direct connection, the device with the smaller id merges pages changed on both, so they agree. */
const merges = (other: string) => device < other;

/* ---------- what came from elsewhere ---------- */
async function take(recs: Rec[], from: Peer | null): Promise<Applied> {
  const applied = await apply(recs, from ? merges(from.device) : true, liveNow);
  shown(applied);
  if (applied.made.length) void push(applied.made);
  if (from && !from.near && applied.missing.length && !roomHere()) void from.link.send({ t: 'want', f: applied.missing }).catch(() => {});
  return applied;
}
/** Pictures and PDFs that are not on this device: a connected device goes first, since it is quicker and works without internet. */
const files = new Fetcher(() => [...[...peers.values()].flatMap(p => p.live && p.near ? p.near : []), ...(cloud ? [cloud] : [])], id => { cloud?.send(id); tellMoved([id]); tidySoon(files.left ? 1200 : 200); }, tellComing);
/** Something that is open shows these, or a backup needs them for a moment. When one is here after all, whoever asked reads it again. */
async function needed(ids: string[], lend: boolean) {
  const away: string[] = [];
  for (const id of ids) if (await storedFile(id)) tellMoved([id]); else away.push(id);
  if (!away.length) return;
  for (const id of away) if (!comingNow(id)) tellComing(id, { state: 'coming', got: 0, size: 0 });   // at once: with a bad connection it takes a while to hear how big it is
  files.want(away, true);
  if (!lend) await noteUsed(away, true);
}
let space: typeof import('./space') | null = null, tidying = 0, since = 0;
/** Works out again which pictures and PDFs this device should hold, once it has been quiet for a moment. */
function tidySoon(ms = 1200) {
  since ||= Date.now(); clearTimeout(tidying);
  tidying = window.setTimeout(() => { since = 0; void (async () => { space ??= await import('./space'); await space.tidy(cloud, files); })().catch(console.error); }, Math.max(0, Math.min(ms, since + 10_000 - Date.now())));
}
function shown(a: Applied) {
  if (a.missing.length || (keptHere().size && a.items.some(i => getItem(i.id)?.parent !== i.parent))) tidySoon();   // files to get, or something went into a folder that keeps them
  const any = a.items.length + a.itemsGone.length + a.pages.length + a.pagesGone.length + a.strokes.length + a.strokesGone.length + a.docs.length + a.docsGone.length
    + a.boxes.length + a.boxesGone.length + a.stickers.length + a.stickersGone.length;
  if (any) tellRemote(a);
}

/* ---------- sending changes made here ---------- */
const waiting = new Set<string>();
let timer = 0;
function changedHere(keys: string[]) {
  keys.forEach(k => waiting.add(k));
  clearTimeout(timer);
  timer = window.setTimeout(() => void push([]), 120);
  cloudSoon();
}
async function push(keys: string[]) {
  keys.forEach(k => waiting.add(k));
  const on = [...peers.values()].filter(p => p.live);
  if (!waiting.size || !on.length) { if (!on.length) waiting.clear(); return; }
  // Typed pages are sent whole, which takes a moment: wait for a pause in the writing, so the pen never waits.
  if ([...waiting].some(k => k.startsWith('d/'))) await penPause(500, 4000);
  const all = [...waiting];
  waiting.clear();
  if (!all.length) return;
  for (let i = 0; i < all.length; i += 300) {
    const recs = await collect(all.slice(i, i + 300));
    if (!recs.length) continue;
    // A page edited live with a device that puts the steps in order already has everything from here.
    const forPeer = (p: Peer) => recs.filter(r => { const s = r.k.startsWith('d/') && liveNow(r.k.slice(2)); return !s || s.lead === device || s.lead !== p.device; });
    await Promise.all(on.map(p => { const list = forPeer(p); return list.length ? p.link.send({ t: 'recs', recs: list }).catch(() => {}) : null; }));
    void noteSent(recs);
  }
}

/* ---------- direct connections ---------- */
function connect(link: Link, who: Seen, offer?: string): Peer {
  peers.get(who.device)?.link.close();
  const peer: Peer = { device: who.device, name: who.name, link, live: false, desk: 0, near: null, offer, since: Date.now() };
  peers.set(who.device, peer);
  // When the connection drops in the middle of something, the next one starts with comparing again.
  const wrong = (e: unknown) => { if (link.open) console.error(e); };
  link.onOpen = () => void hello(peer).catch(wrong);
  link.onClose = () => {
    const s = seen.get(peer.device);
    if (s && !peer.live) s.failed++;   // never got through
    peer.near?.closed();
    if (peers.get(peer.device) === peer) { peers.delete(peer.device); opened.delete(peer.device); sharePages(); }
    showPeers();
    finders.forEach(f => f.hurry());
  };
  link.onMessage = (msg, file) => void heard(peer, msg, file).catch(wrong);
  setTimeout(() => { if (!link.open) link.close(); }, 30_000);
  return peer;
}
async function hello(peer: Peer) {
  await peer.link.send({ t: 'hello', v: VERSION, device, name: deviceName(), digest: await digest(await allMeta()), google: !!googleConfig(), desk: DESK, files: 1 });
}
async function heard(peer: Peer, msg: Record<string, unknown>, file?: ArrayBuffer) {
  switch (msg.t) {
    case 'hello': {
      if (msg.v !== VERSION) {
        setSyncStatus({ problem: `${String(msg.name)} has a different version of Inkove. Open Inkove on both devices again so they update.` });
        peer.link.close(); return;
      }
      peer.name = String(msg.name || peer.name); peer.desk = Number(msg.desk) || 0; peer.live = true; const s = seen.get(peer.device); if (s) s.failed = 0; showPeers();
      if (msg.files) peer.near = new Near((m, file) => peer.link.send(m, file));
      files.again();
      // Share the Google project with a device that does not have it yet, so it can sign in too.
      const config = googleConfig();
      if (config && !msg.google) void peer.link.send({ t: 'google', ...config }).catch(() => {});
      const metas = await allMeta(), mine = await digest(metas), theirs = msg.digest as number[], differ = new Set(mine.flatMap((h, b) => h === theirs[b] ? [] : [b])), m: unknown[] = [];
      if (differ.size) for (let i = 0; i < metas.length; i++) { const x = metas[i]; if (differ.has(bucketOf(x.k))) m.push([x.k, x.c, x.v ?? 0]); if (i % STEP === STEP - 1) await breathe(); }
      await peer.link.send({ t: 'list', b: [...differ], m });
      void peer.link.send({ t: 'open', pages: live.pages() }).catch(() => {});
      return;
    }
    case 'open': opened.set(peer.device, new Set(msg.pages as string[])); sharePages(); return;
    case 'list': {
      // Send what is newer here, or what the other device does not have.
      const theirs = new Map((msg.m as [string, string, Record<string, number> | 0][]).map(([k, c, v]) => [k, { c, v: v || undefined }]));
      const differ = new Set(msg.b as number[]), send: string[] = [], metas = differ.size ? await allMeta() : [];
      for (let i = 0; i < metas.length; i++) {
        const m = metas[i];
        if (i % STEP === STEP - 1) await breathe();
        if (!differ.has(bucketOf(m.k))) continue;
        const t = theirs.get(m.k);
        if (!t) { send.push(m.k); continue; }
        if (t.c === m.c) continue;
        if (m.k.startsWith('d/') && !m.d && m.v && t.v) { const how = compare(m.v, t.v); if (how === 'newer' || how === 'apart') send.push(m.k); }
        else if (m.c > t.c) send.push(m.k);
      }
      for (let i = 0; i < send.length; i += 300) { const recs = await collect(send.slice(i, i + 300)); await peer.link.send({ t: 'recs', recs }); void noteSent(recs); }
      return;
    }
    case 'recs': await take(msg.recs as Rec[], peer); return;
    case 'want':
      for (const id of msg.f as string[]) {
        const f = await storedFile(id);
        if (f) await peer.link.send({ t: 'file', id, name: f.name, type: f.type, password: f.password }, await f.bytes());
      }
      return;
    case 'file':
      if (file && !await storedFile(String(msg.id)) && await saveWith([{ id: String(msg.id), name: String(msg.name || 'File'), data: file, got: true, ...(msg.type ? { type: String(msg.type) } : {}), ...(msg.password ? { password: String(msg.password) } : {}) }])) {
        files.drop([String(msg.id)]); cloud?.send(String(msg.id));
      }
      return;
    case 'get': await give(peer, msg); return;
    case 'bit': peer.near?.heard(msg, file); return;
    case 'co-join': case 'co-start': case 'co-steps':
      if (peer.live) live.page(String(msg.page))?.hear(peer.device, msg);
      return;
    case 'desk': if (peer.live) await fromPeer({ device: peer.device, name: peer.name }, msg); return;
    case 'google':
      if (!googleConfig() && msg.id) { setGoogleConfig({ id: String(msg.id), secret: String(msg.secret ?? '') }); setSyncStatus({}); }
      return;
  }
}

/** The file that is being given to another device now, so that it isn't opened again for every part. */
let giving: { id: string; about: object; data: Blob; timer: number } | null = null;
/** Gives a part of a picture or PDF, or only says how big it is. Without a size, it is not here. When the connection breaks meanwhile, the other device asks again. */
async function give(peer: Peer, { q, id, at, n }: Record<string, unknown>) {
  const answer = (about: object, part?: ArrayBuffer) => peer.link.send({ t: 'bit', q, ...about }, part).catch(() => {});
  if (giving?.id !== id) {
    const f = await storedFile(String(id));
    clearTimeout(giving?.timer);
    giving = f && { id: f.id, about: { name: f.name, type: f.type, password: f.password, size: f.size }, data: f.blob(), timer: 0 };
  }
  const g = giving;
  if (!g) return answer({});
  clearTimeout(g.timer); g.timer = window.setTimeout(() => { if (giving === g) giving = null; }, 20_000);
  const from = Number(at) || 0, part = Number(n) ? await g.data.slice(from, from + Math.min(Number(n), 1 << 20)).arrayBuffer().catch(() => undefined) : undefined;
  if (Number(n) && !part) giving = null;
  await answer(g.about, part);
}

/* ---------- pages open on two devices at once ---------- */
/** The pages open on each connected device. */
const opened = new Map<string, Set<string>>();
/** Tells each page open here which connected devices have it open too. */
function sharePages() {
  for (const id of live.pages()) live.page(id)?.others([...peers.values()].filter(p => p.live && opened.get(p.device)?.has(id)).map(p => p.device));
}
function useLive() {
  live.connect({
    send: (to, msg) => { const p = peers.get(to); if (p?.live) void p.link.send(msg).catch(() => {}); },
    changed: () => { const pages = live.pages(); for (const p of peers.values()) if (p.live) void p.link.send({ t: 'open', pages }).catch(() => {}); sharePages(); },
    ended: id => changedHere([`d/${id}`]),
    versions: versionsOf,
    shared: (id, other) => sharedVersion(id, other) as never,
  });
}

/** A device is there: the one with the smaller id offers to connect. */
function present(list: Seen[], finder: Finder) {
  for (const p of list) {
    if (p.device === device) continue;
    const s = seen.get(p.device);
    seen.set(p.device, { name: p.name || s?.name || '', at: p.at ?? Date.now(), failed: s?.failed ?? 0 });
  }
  lists.set(finder, new Set(list.map(p => p.device)));
  showPeers();
  for (const p of list) {
    if (p.device === device || !merges(p.device)) continue;
    const there = peers.get(p.device);
    if (there && (there.live || Date.now() - there.since < 25_000)) continue;
    void offer(p, finder);
  }
}
async function offer(who: Seen, finder: Finder) {
  const link = new Link(), id = crypto.randomUUID(), peer = connect(link, who, id);
  try {
    const sdp = await link.offer();
    if (peers.get(who.device) === peer) await finder.send({ from: device, to: who.device, name: deviceName(), kind: 'offer', id, sdp });
  } catch (e) { console.warn('Could not offer a connection', e); link.close(); }
}
async function signal(s: Signal, finder: Finder) {
  if (s.to !== device) return;
  if (s.kind === 'knock') {   // the other device wants to try again now
    const there = peers.get(s.from);
    if (there?.live) return;
    there?.link.close();
    if (merges(s.from)) void offer({ device: s.from, name: s.name }, finder);
    return;
  }
  if (s.kind === 'offer') {
    const there = peers.get(s.from);
    if (there?.live && Date.now() - there.since < 5000) return;
    const link = new Link();
    connect(link, { device: s.from, name: s.name });
    try { await finder.send({ from: device, to: s.from, name: deviceName(), kind: 'answer', id: s.id, sdp: await link.answer(s.sdp) }); }
    catch (e) { console.warn('Could not answer', e); link.close(); }
  } else {
    const there = peers.get(s.from);
    if (there && there.offer === s.id && !there.live) await there.link.accept(s.sdp).catch(e => { console.warn(e); there.link.close(); });
  }
}

function useFinders() {
  finders.forEach(f => f.stop());
  finders = [];
  lists.clear();
  peers.forEach(p => p.link.close());
  if (fastSyncOn() && typeof RTCPeerConnection !== 'undefined') {
    const only = localStorage.getItem('sync-find');
    if (import.meta.env.MODE === 'lan' && only !== 'drive') finders.push(new TrialFinder(me));
    if (signedIn() && only !== 'trial') {
      const d = new DriveFinder(me);
      d.onProblem = cloudProblem;
      d.urgent = () => document.visibilityState === 'visible' && ![...peers.values()].some(p => p.live);
      finders.push(d);
    }
  }
  for (const f of finders) { f.onPeers = list => present(list, f); f.onSignal = s => void signal(s, f).catch(console.warn); f.start(); }
  showPeers();
}

/* ---------- the cloud ---------- */
let rounding: Promise<void> | null = null, again = false, lastRound = 0, soon = 0;
function cloudProblem(e: unknown) {
  if (e instanceof SignInAgain) setSyncStatus({ cloud: 'signin', problem: '' });
  else if (navigator.onLine === false) setSyncStatus({ cloud: 'idle', problem: '' });
  else { console.warn(e); setSyncStatus({ cloud: 'problem', problem: e instanceof Error ? e.message : String(e) }); }
}
/** Syncs with the cloud now, or right after the round that is running. */
export function cloudNow(asked = false): Promise<void> {
  if (!cloud) return Promise.resolve();
  if (asked) cloud.hurry();
  if (rounding) { again = true; return rounding; }
  return rounding = (async () => {
    do {
      again = false;
      setSyncStatus({ cloud: 'busy' });
      try {
        await cloud.round().finally(() => files.again());   // what was not in Drive before may be there now
        if (!space || space.unsettled) tidySoon(300);
        setSyncStatus({ cloud: cloud.more ? 'busy' : 'idle', cloudAt: Date.now(), problem: '', everything: cloud.allElsewhere });
        try { localStorage.setItem('cloud-at', String(Date.now())); } catch { /* shown until the app closes */ }
      } catch (e) { cloudProblem(e); break; }
      lastRound = Date.now();
    } while (cloud && (again || cloud.more));
  })().finally(() => { rounding = null; });
}
/** A few seconds after a change, but not more than every 20 seconds. */
function cloudSoon() {
  if (!cloud || soon) return;
  soon = window.setTimeout(() => { soon = 0; void cloudNow(); }, Math.max(6000, 20_000 - (Date.now() - lastRound)));
}
function useCloud() {
  cloud = signedIn() ? new CloudSync() : null;
  if (!cloud) { setSyncStatus({ cloud: 'off', account: '', everything: null }); return; }
  cloud.onApplied = shown;
  files.again();
  setSyncStatus({ cloud: 'idle', cloudAt: Number(localStorage.getItem('cloud-at')) || null, account: localStorage.getItem('drive-account') ?? (cloudKind() === 'trial' ? 'Test Drive on the laptop' : '') });
  void cloudNow();
  if (cloudKind() === 'google' && !localStorage.getItem('drive-account')) void cloud.account().then(a => { if (a) { localStorage.setItem('drive-account', a); setSyncStatus({ account: a }); } }).catch(() => {});
}

/* ---------- starting ---------- */
/** Starts syncing in this tab, once no other tab of this device does. */
export function startSync() {
  if (started) return;
  started = true;
  watchUse(); startDesk((from, wish, say) => void import('../ui/arrive').then(m => m.arrive(from, wish, say)).catch((e: unknown) => { console.error(e); say('cannot'); }));
  const begin = () => {
    // For tests: drops the direct connections, as a Wi-Fi hiccup would, and does a round with the cloud.
    if (import.meta.env.MODE !== 'production') Object.assign(window, { syncTest: { drop: () => [...peers.values()].forEach(p => p.link.close()), round: () => cloudNow(true), Link } });
    useCloud();
    useFinders();
    useLive();
    leadDesk((to, msg) => { const p = peers.get(to); if (p?.live) void p.link.send(msg).catch(() => {}); });
    onLocalChange(changedHere);
    setWork({ get: (ids, lend) => void needed(ids, lend).catch(console.error), drop: ids => files.drop(ids), space: () => tidySoon() });
    tidySoon();
    tabs?.addEventListener('message', (e: MessageEvent<string[]>) => changedHere(e.data));
    setInterval(() => { if (document.visibilityState === 'visible' && navigator.onLine !== false) void cloudNow(); }, 60_000);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'visible') { void cloudNow(); return; }
      finders.forEach(f => f.hurry()); files.again();
      if (Date.now() - lastRound > 15_000) void cloudNow();
    });
    addEventListener('online', () => { finders.forEach(f => f.hurry()); files.again(); void cloudNow(true); });
  };
  const tabs = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('inkove-sync-local');
  if (navigator.locks?.request) {
    // Other tabs pass on what they change, for the tab that syncs to send.
    onLocalChange(keys => { if (!leader) tabs?.postMessage(keys); });
    setTimeout(() => { if (!leader) checkSpace(); }, 3000);   // and hear from it what is not on this device
    void navigator.locks.request('inkove-sync', () => { leader = true; begin(); return new Promise(() => {}); });
  } else { leader = true; begin(); }
}
let leader = false;

/** Starts again after a setting changed: signed in or out, or fast sync turned on or off. */
export function restartSync() {
  if (!leader) return;
  useCloud();
  useFinders();
  tidySoon();
}
/**
 * Connect now, from a button: drops tries that are still waiting, asks the devices nearby to try again at once, looks very
 * often for half a minute, and syncs through the cloud too.
 */
export function connectNow() {
  for (const p of [...peers.values()]) if (!p.live) p.link.close();
  for (const [other, s] of seen) {
    s.failed = 0;
    if (isLive(other) || Date.now() - s.at > 5 * 60_000) continue;
    // The device with the smaller id offers. This one offers by itself on the next look; otherwise it knocks.
    if (!merges(other)) finders.forEach(f => void f.send({ from: device, to: other, name: deviceName(), kind: 'knock', id: crypto.randomUUID(), sdp: '' }).catch(() => {}));
  }
  finders.forEach(f => f.hurry(true));
  showPeers();
  void cloudNow(true);
}
/** For tests: waits until nothing is waiting to be sent. */
export async function settled() { for (let i = 0; i < 50 && (waiting.size || rounding); i++) await sleep(100); }
export { ask } from './desk';
export { syncStatus };
