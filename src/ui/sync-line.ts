// What syncing is doing, in a few words, for the sidebar. Apart from the settings for it, which load when they are opened.
import { syncStatus, useSyncStatus, type SyncStatus } from '../sync/status';
import { notify } from './bits';

export const engine = () => import('../sync/engine');
/** Connects to the devices nearby now, and syncs through the cloud. */
export function connectNow() {
  const live = liveNames();
  notify(live ? `Connected to ${live}. Syncing now.` : 'Connecting to your other devices…');
  void engine().then(e => e.connectNow());
}
const liveNames = () => syncStatus().peers.map(p => p.name).join(', ');
export const nearText = (s: SyncStatus) => s.near.join(', ');
export const ago = (t: number) => {
  const s = Math.round((Date.now() - t) / 1000);
  return s < 60 ? 'just now' : s < 3600 ? `${Math.round(s / 60)} min ago` : new Date(t).toLocaleString(undefined, { hour: 'numeric', minute: '2-digit', day: 'numeric', month: 'short' });
};

/** Fast sync, for a small mark: connected to another device, or on and waiting for one. Null when it is off. */
export function useFastSync() {
  const s = useSyncStatus(), live = s.peers.map(p => p.name).join(', ');
  if (live) return { live: true, label: `Fast sync: connected to ${live}. Tap to sync now.` };
  if (!s.looking) return null;
  return { live: false, label: s.near.length ? `Fast sync: found ${nearText(s)}, connecting. Tap to try again now.` : 'Fast sync is on, but no other device is connected. Tap to connect now.' };
}

/** What syncing is doing, in a few words, for the sidebar. Empty when syncing is not set up. */
export function useSyncLine() {
  const s = useSyncStatus(), live = s.peers.map(p => p.name).join(', '), fast = useFastSync();
  const line = (text: string, on: boolean) => ({ text, on, fast });
  if (live) return line(`Connected to ${live}`, true);
  if (s.cloud === 'busy') return line('Syncing…', true);
  if (s.cloud === 'signin') return line('Sign in to Google again', false);
  if (s.cloud === 'problem') return line('Sync is waiting', false);
  if (s.cloud === 'idle') return line(s.cloudAt ? `Synced ${ago(s.cloudAt)}` : 'Sync is on', true);
  return fast ? line('Fast sync is on', true) : null;
}
