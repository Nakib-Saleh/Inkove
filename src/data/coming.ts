// Pictures and PDFs that are not on this device, for the screens that show them: asking for one, and how far it is. The
// tab that syncs gets them, and tells the others.
import { useSyncExternalStore } from 'react';

/** 'later': it could not be had now, for example without internet. 'nowhere': no connected device has it, and Drive neither. */
export interface Coming { state: 'coming' | 'later' | 'nowhere'; got: number; size: number }
type Say = { need: string[] } | { id: string; is: Coming | null };

const list = new Map<string, Coming>(), listeners = new Set<() => void>(), asked = new Set<string>();
const tabs = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('inkove-coming');
let get: ((ids: string[]) => void) | null = null, version = 0;
function hear(m: Say) {
  if ('need' in m) { if (get) get(m.need); else m.need.forEach(id => asked.add(id)); return; }
  if (m.is) list.set(m.id, m.is); else { list.delete(m.id); asked.delete(m.id); }
  version++; listeners.forEach(f => f());
}
tabs?.addEventListener('message', (e: MessageEvent<Say>) => hear(e.data));
const say = (m: Say) => { hear(m); try { tabs?.postMessage(m); } catch { /* another tab shows it later */ } };

/** Something on the screen shows these, and they are not here: they come before all others. */
export const needFiles = (ids: string[]) => { if (ids.length) say({ need: ids }); };
/** How far a file is, or null once it is here or no longer wanted. */
export const tellComing = (id: string, is: Coming | null) => { if (is || list.has(id)) say({ id, is }); };
/** Set by the tab that syncs. What was asked for before that is asked again. */
export function getFiles(f: (ids: string[]) => void) { get = f; if (asked.size) { f([...asked]); asked.clear(); } }

export const comingNow = (id: string) => list.get(id);
const subscribe = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; };
export const onComing = subscribe;
/** Draws again when anything about them changes. */
export const useComing = () => useSyncExternalStore(subscribe, () => version);
