// The small part of linked folders that every screen needs. The rest (link.ts) loads only on a computer where a folder is
// linked, a moment after Inkove opens.
import { useSyncExternalStore } from 'react';

/** Folders on the computer can be linked only in Chrome and Edge on a computer. */
export const canLink = () => typeof window !== 'undefined' && typeof window.showDirectoryPicker === 'function';

/**
 * `asking`: the browser needs a tap to let Inkove use the folder again. `elsewhere`: another Inkove tab keeps it up to date.
 * `paused`: many notes disappeared from it at once, and Inkove waits for an answer. `lost`: the folder can't be found.
 */
export type LinkState = 'starting' | 'ready' | 'working' | 'paused' | 'lost' | 'denied' | 'big' | 'trashed' | 'failed' | 'asking' | 'elsewhere';
export interface LinkStatus { state: LinkState; at: number; note?: string }
const statuses = new Map<string, LinkStatus>(), listeners = new Set<() => void>();
export function setStatus(id: string, status: LinkStatus | null) {
  if (status) statuses.set(id, status); else statuses.delete(id);
  listeners.forEach(f => f());
}
/** How the link of a folder is doing on this computer, or undefined when it isn't linked here. */
export const useLinkStatus = (id: string) => useSyncExternalStore(f => { listeners.add(f); return () => { listeners.delete(f); }; }, () => statuses.get(id));

const FLAG = 'folders';
export const markLinked = () => { try { localStorage.setItem(FLAG, '1'); } catch { /* it starts when a folder is linked again */ } };
export const folders = () => import('./link');
// The tests load the rest themselves, as no folder was linked before.
if (import.meta.env.MODE !== 'production') Object.assign(window, { loadFolders: folders });
/** Starts keeping linked folders up to date, on a computer where one was linked. */
export function startFolders() {
  if (canLink() && localStorage.getItem(FLAG)) void folders().then(m => m.start()).catch(console.error);
}
