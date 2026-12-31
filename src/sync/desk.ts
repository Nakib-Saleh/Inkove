// Two devices used together: "open this there" and "put this where I was there". Small messages over
// the direct connection that syncing already has.
//
// The other device first answers that it is there, and only does something when it is then told to go
// on. A question that was held up, because the iPad was asleep, comes too late for that, so nothing
// opens there minutes later. A message can only name things that are in the library: it never holds an
// address to open, and everything else in it is left out here.
//
// An older version of the app leaves these messages alone. Each device says in its first message which
// of them it knows, so the one that asks can tell.
import { targetOf } from '../data/links';
import { newId, type DocJson, type StrokeRec } from '../data/types';
import { webAddress } from '../ink/address';
import type { Spot } from '../ui/here';
import { onSyncStatus, setSyncStatus, syncStatus, type PeerState } from './status';

/** Which of these messages this version knows. 1: opening things. 2: putting things at the cursor. */
export const DESK = 2;

/** `text` is true for a typed page that has something on it, so that the other device waits until that is there too. */
export interface ToOpen { do: 'open'; kind: 'page' | 'notebook' | 'base'; id: string; text?: true; at?: Spot }
/** Exactly one of these: a notebook page or a part of it, shown live; blocks of a typed page; or handwriting, from (0, 0). */
export interface ToPut { do: 'put'; window?: { notebook: string; page: string; area?: { x: number; y: number; w: number; h: number }; /** On a whiteboard: see `Win`. */ place?: number }; blocks?: DocJson[]; ink?: { w: number; h: number; strokes: StrokeRec[] } }
export type Wish = ToOpen | ToPut;
/**
 * What came of it. 'asked': the other device is in use, and asks there first. 'behind': done, but Inkove is not on its screen.
 * 'waiting': not there yet, and still coming. 'missing': it did not come. 'gone': it is in the trash there. 'cannot': it doesn't know how.
 * 'nowhere': no typed page is open there to put it in.
 */
export type Said = 'opened' | 'behind' | 'asked' | 'waiting' | 'missing' | 'gone' | 'cannot' | 'nowhere';
const SAID: Said[] = ['opened', 'behind', 'asked', 'waiting', 'missing', 'gone', 'cannot', 'nowhere'];
/** How long the other device gets to answer, and to say more when it is waiting for something. */
export const SOON = 4000, LONGER = 14_000;

type Msg = Record<string, unknown>;
export interface Who { device: string; name: string }
/** Does what another device asks for, and says how it went. `from` is the name of that device. */
export type Carry = (from: string, wish: Wish, say: (s: Said) => void) => void;

/* ---------- what may be in a message ---------- */
const isId = (v: unknown): v is string => typeof v === 'string' && /^[\w-]{1,64}$/.test(v);
const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isObject = (v: unknown): v is Msg => typeof v === 'object' && v !== null && !Array.isArray(v);
function spot(v: unknown): Spot | undefined {
  if (!isObject(v)) return undefined;
  const out: Record<string, unknown> = {};
  for (const k of ['page', 'view']) if (isId(v[k])) out[k] = v[k];
  for (const k of ['offset', 'pos', 'down', 'top', 'x', 'y', 's']) if (isNumber(v[k])) out[k] = v[k];
  return Object.keys(out).length ? out as Spot : undefined;
}
/** A stroke, with a new id: the one it had belongs to the handwriting that stays on the other device. A link on it is only followed when it is tapped, and is checked again then. */
function stroke(s: unknown, order: number): StrokeRec[] {
  if (!isObject(s) || !Array.isArray(s.pts) || s.pts.length < 3 || !s.pts.every(isNumber) || typeof s.pen !== 'string' || typeof s.color !== 'string' || !isNumber(s.size)) return [];
  const { pen, color, size, src, turn, shape, fill, link } = s;
  return [{
    id: newId(), page: '', order, pen, color, size, pts: Float32Array.from(s.pts), ...(isId(src) && { src }), ...(isNumber(turn) && { turn }),
    ...(typeof shape === 'string' && { shape }), ...(typeof fill === 'string' && { fill }), ...(typeof link === 'string' && (targetOf(link) || webAddress(link)) && { link }),
  } as StrokeRec];
}
/** The wish in a message, with only what belongs in it. Null when it is not one that this version knows. */
export function read(m: unknown): Wish | null {
  if (!isObject(m)) return null;
  if (m.do === 'open') {
    const { kind, id } = m, at = spot(m.at);
    return isId(id) && (kind === 'page' || kind === 'notebook' || kind === 'base') ? { do: 'open', kind, id, ...(m.text === true && { text: true }), ...(at && { at }) } : null;
  }
  if (m.do !== 'put') return null;
  const { window: w, blocks, ink } = m;
  if (isObject(w)) {
    const { notebook, page, area: a, place } = w, area = isObject(a) && [a.x, a.y, a.w, a.h].every(isNumber) && (a.w as number) > 0 && (a.h as number) > 0 ? { x: a.x as number, y: a.y as number, w: a.w as number, h: a.h as number } : undefined;
    // A part that can't be read must not become the whole page.
    return isId(notebook) && isId(page) && (a === undefined || area) ? { do: 'put', window: { notebook, page, ...(area && { area }), ...(isNumber(place) && place > 0 && { place }) } } : null;
  }
  // The editor checks blocks against what a page can hold when it puts them in.
  if (Array.isArray(blocks)) return blocks.length && blocks.every(b => isObject(b) && typeof b.type === 'string') ? { do: 'put', blocks: blocks as DocJson[] } : null;
  if (isObject(ink) && isNumber(ink.w) && isNumber(ink.h) && Array.isArray(ink.strokes)) {
    const strokes = ink.strokes.flatMap(stroke);
    return strokes.length ? { do: 'put', ink: { w: ink.w, h: ink.h, strokes } } : null;
  }
  return null;
}

/* ---------- asking and answering ---------- */
let send: (to: string, msg: Msg) => void = () => {}, carry: Carry = (_, __, say) => say('cannot');
/** What was asked from here and has no last answer yet. */
const out = new Map<string, { to: string; tell: (s: Said | 'silent') => void; timer: ReturnType<typeof setTimeout> }>();
/** The latest thing each device asked for here, until it says to go on. */
const asked = new Map<string, { id: string; wish: Wish }>();

/** Asks another device to do something. `tell` hears what came of it: 'waiting' can be followed by more, anything else is the last. */
export function ask(to: string, wish: Wish, tell: (s: Said | 'silent') => void) {
  const id = newId();
  out.set(id, { to, tell, timer: 0 as never }); expect(id, SOON);
  send(to, { t: 'desk', is: 'ask', id, wish });
}
function expect(id: string, ms: number) {
  const o = out.get(id)!;
  clearTimeout(o.timer);
  o.timer = setTimeout(() => { out.delete(id); o.tell('silent'); }, ms);
}
/** A message from another device. */
export function hear(from: Who, m: Msg) {
  const { id } = m, answer = (more: object) => send(from.device, { t: 'desk', id, ...more });
  if (!isId(id)) return;
  if (m.is === 'ask') {
    const wish = read(m.wish);
    if (!wish) { answer({ is: 'said', what: 'cannot' }); return; }
    asked.set(from.device, { id, wish }); answer({ is: 'here' });
  } else if (m.is === 'go') {
    const a = asked.get(from.device);
    if (a?.id !== id) return;
    asked.delete(from.device);
    carry(from.name, a.wish, what => answer({ is: 'said', what }));
  } else {
    const o = out.get(id), said = m.what as Said;
    if (!o || o.to !== from.device) return;   // too late, or not for this device
    if (m.is === 'here') { expect(id, SOON); answer({ is: 'go' }); }
    else if (m.is === 'said' && SAID.includes(said)) {
      if (said === 'waiting') expect(id, LONGER); else { clearTimeout(o.timer); out.delete(id); }
      o.tell(said);
    }
  }
}

/* ---------- the tabs of this device ---------- */
// Only one tab has the connections. The others ask and answer through it, and what another device wants happens in the tab that is on the screen.
interface Note { hello?: 1; peers?: PeerState[]; to?: string; from?: Who; msg?: Msg; anyone?: boolean }
const tabs = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('inkove-desk');
const inSight = () => document.visibilityState === 'visible';
let leads = false, taken: unknown;

/** Runs in every tab. */
export function startDesk(does: Carry) {
  carry = does;
  if (leads || !tabs) return;
  send = (to, msg) => tabs.postMessage({ to, msg } satisfies Note);
  tabs.addEventListener('message', (e: MessageEvent<Note>) => {
    const { peers, to, from, msg, hello, anyone } = e.data;
    if (leads) {
      if (hello) tabs.postMessage({ peers: syncStatus().peers } satisfies Note);
      if (to && msg) { if (msg.is === 'here') taken = msg.id; send(to, msg); }
    } else if (peers) setSyncStatus({ peers });
    else if (from && msg && (msg.is !== 'ask' || (anyone && inSight()))) hear(from, msg);
  });
  tabs.postMessage({ hello: 1 } satisfies Note);
}
/** This is the tab with the connections from now on. */
export function leadDesk(to: typeof send) {
  leads = true; send = to;
  let last = '';
  const share = () => { const { peers } = syncStatus(), now = JSON.stringify(peers); if (now !== last) { last = now; tabs?.postMessage({ peers } satisfies Note); } };
  onSyncStatus(share); share();
}
/** A message that came over a connection. */
export async function fromPeer(from: Who, msg: Msg) {
  const anyone = msg.is === 'ask' && !inSight();
  tabs?.postMessage({ from, msg, anyone } satisfies Note);
  if (anyone && tabs) { await new Promise(r => setTimeout(r, 90)); if (taken === msg.id) return; }   // a tab that is on the screen took it
  hear(from, msg);
}
