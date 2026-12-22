// Tells the open screens about changes that came from another device, once they are saved.
// Small on purpose: the library, notebooks and pages load it, while the rest of syncing loads later.
import type { Applied } from './store';

const listeners = new Set<(a: Applied) => void>();
const tabs = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('inkove-sync-applied');
tabs?.addEventListener('message', (e: MessageEvent<Applied>) => listeners.forEach(f => f(e.data)));

/** Runs `f` with every change from another device. */
export function onRemote(f: (a: Applied) => void) { listeners.add(f); return () => { listeners.delete(f); }; }
/** Shows saved changes from another device here and in this device's other tabs. */
export function tellRemote(a: Applied) {
  listeners.forEach(f => f(a));
  try { tabs?.postMessage(a); } catch { /* another tab will see it when it reopens the page */ }
}
