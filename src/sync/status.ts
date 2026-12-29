// What syncing is doing, for Settings and the sidebar. Small, so the screens can use it before the
// rest of syncing has loaded.
import { useSyncExternalStore } from 'react';

/** `desk` is which messages for using two devices together it knows (see desk.ts): 0 for an older version of the app. */
export interface PeerState { device: string; name: string; live: boolean; desk: number }
export interface SyncStatus {
  /** 'off': no cloud. 'signin': Google wants a new sign-in. 'busy': syncing now. */
  cloud: 'off' | 'idle' | 'busy' | 'signin' | 'problem';
  account: string;
  /** When the last round with the cloud finished. */
  cloudAt: number | null;
  problem: string;
  /** Other devices connected directly. */
  peers: PeerState[];
  /** Whether this device is looking for others to connect to. */
  looking: boolean;
  /** The names of other devices that are there, but not connected yet. */
  near: string[];
  /** Connecting to them failed a few times in a row. */
  stuck: boolean;
  /** Whether another device keeps every picture and PDF. Null when that is not known. */
  everything: boolean | null;
}
let status: SyncStatus = { cloud: 'off', account: '', cloudAt: null, problem: '', peers: [], looking: false, near: [], stuck: false, everything: null };
const listeners = new Set<() => void>();
export const syncStatus = () => status;
export function setSyncStatus(change: Partial<SyncStatus>) { status = { ...status, ...change }; listeners.forEach(f => f()); }
export const onSyncStatus = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; };
export const useSyncStatus = () => useSyncExternalStore(onSyncStatus, syncStatus);

/** Whether this device is connected to Google Drive, or to the one for tests on the laptop. */
export const driveOn = () => { try { const kind = localStorage.getItem('cloud'); return kind === 'trial' || (kind === 'google' && !!localStorage.getItem('google-refresh')); } catch { return false; } };
/** Whether to connect directly to other devices. On unless turned off. */
export const fastSyncOn = () => { try { return localStorage.getItem('sync-fast') !== 'off'; } catch { return true; } };
