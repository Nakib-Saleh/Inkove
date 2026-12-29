// Pictures and PDFs that are not on this device, for the screens that show them: asking for one, how far it is, and which
// notes miss some. The tab that syncs gets them and works out what this device holds (sync/space.ts), and tells the others.
import { useSyncExternalStore } from 'react';

/** 'coming': `size` is 0 until it is known. 'later': it could not be had now, for example without internet. 'nowhere': no connected device has it, and Drive neither. 'full': there is no room for it here. */
export interface Coming { state: 'coming' | 'later' | 'nowhere' | 'full'; got: number; size: number }
/** Of a note's pictures and PDFs: how many bytes are on this device, and how many are not. */
export type Held = readonly [here: number, away: number];
type Say = { need: string[]; lend: boolean } | { drop: string[] } | { space: true } | { moved: string[] } | { held: Map<string, Held> } | { id: string; is: Coming | null };

const list = new Map<string, Coming>(), listeners = new Set<() => void>(), moving = new Set<(ids: string[]) => void>(), asked = new Map<string, boolean>(), lately = new Map<string, number>();
const tabs = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('inkove-coming');
let work: { get(ids: string[], lend: boolean): void; drop(ids: string[]): void; space(): void } | null = null, held = new Map<string, Held>(), version = 0;
function hear(m: Say) {
  if ('need' in m) { if (work) work.get(m.need, m.lend); else m.need.forEach(id => asked.set(id, m.lend)); return; }
  if ('drop' in m) { work?.drop(m.drop); m.drop.forEach(id => { asked.delete(id); lately.delete(id); }); return; }
  if ('space' in m) { work?.space(); return; }
  if ('moved' in m) { moving.forEach(f => f(m.moved)); return; }
  if ('held' in m) held = new Map([...m.held].map(([id, h]) => { const old = held.get(id); return [id, old?.join() === h.join() ? old : h]; }));   // the same one, or everything would be drawn again
  else if (m.is) list.set(m.id, m.is); else { list.delete(m.id); asked.delete(m.id); }
  version++; listeners.forEach(f => f());
}
tabs?.addEventListener('message', (e: MessageEvent<Say>) => hear(e.data));
const say = (m: Say) => { hear(m); try { tabs?.postMessage(m); } catch { /* another tab shows it later */ } };

/** Something that is open shows these, and they are not here: they come before all others. `lend`: only a backup or an export needs them for a moment, so that doesn't count as opening them. */
export function needFiles(ids: string[], lend = false) {
  const now = Date.now(), need = ids.filter(id => lend || now - (lately.get(id) ?? 0) > 10_000);   // drawing asks many times
  if (!lend) need.forEach(id => lately.set(id, now));
  if (need.length) say({ need, lend });
}
/** They don't have to come any more. */
export const dropFiles = (ids: string[]) => { if (ids.length) say({ drop: ids }); };
/** Something was stored or deleted, or this device should hold something else from now on. */
export const checkSpace = () => say({ space: true });
/** How far a file is, or null once it is here or no longer wanted. */
export const tellComing = (id: string, is: Coming | null) => { if (is || list.has(id)) say({ id, is }); };
export const tellHeld = (all: Map<string, Held>) => say({ held: all });
/** These came to this device, or left it, or a small copy of them came: whoever shows them reads them again. */
export const tellMoved = (ids: string[]) => say({ moved: ids });
export function onMoved(f: (ids: string[]) => void) { moving.add(f); return () => { moving.delete(f); }; }
/** Set by the tab that syncs. What was asked for before that is asked again. */
export function setWork(w: NonNullable<typeof work>) {
  work = w;
  for (const lend of [false, true]) { const ids = [...asked].flatMap(([id, l]) => l === lend ? id : []); if (ids.length) w.get(ids, lend); }
  asked.clear();
}

export const comingNow = (id: string) => list.get(id);
const subscribe = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; };
export const onComing = subscribe;
/** Draws again when anything about them changes. */
export const useComing = () => useSyncExternalStore(subscribe, () => version);
export const heldBy = (note: string) => held.get(note);
export const useHeld = (note: string) => useSyncExternalStore(subscribe, () => held.get(note));
