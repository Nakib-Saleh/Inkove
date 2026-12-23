// "Open on iPad": opens what is on this screen on another device that is connected. There is a quiet button in the bar at the
// top while one is, and a line in the menu of every page, notebook and database.
import { useState } from 'react';
import { MonitorSmartphone, Send } from 'lucide-react';
import type { Item } from '../data/types';
import type { Sending } from './open-on';
import { fastSyncOn, useSyncStatus, type PeerState } from '../sync/status';
import { anchorOf, IconButton, Menu, notify, type Anchor, type MenuItem } from './bits';

const openOn = (peer: PeerState, item: Item) => void import('./open-on').then(m => m.openOn(peer, item), (e: unknown) => { console.error(e); notify('This part could not be loaded. Reload Inkove and try again.'); });
/** The connected devices, always in the same order. When two have the same name, the second gets a number. */
function usePeers(): PeerState[] {
  const peers = [...useSyncStatus().peers].sort((a, b) => a.device < b.device ? -1 : 1), names = new Map<string, number>();
  return peers.map(p => { const n = (names.get(p.name) ?? 0) + 1; names.set(p.name, n); return n > 1 ? { ...p, name: `${p.name} ${n}` } : p; });
}

/** `not` says when a touch on it is a resting hand. */
export function DeskButton({ item, not }: { item: Item; not?: () => boolean }) {
  const peers = usePeers(), [pick, setPick] = useState<Anchor | null>(null), one = peers.length === 1 ? peers[0] : null;
  if (!peers.length) return null;
  return <>
    <IconButton icon={MonitorSmartphone} label={one ? `Open on ${one.name}` : 'Open on another device'} pressed={pick ? true : undefined} className="desk-button" onClick={e => { if (not?.()) return; if (one) openOn(one, item); else setPick(pick ? null : anchorOf(e.currentTarget)); }} />
    {pick && !one && <Menu anchor={pick} onClose={() => setPick(null)} items={peers.map(p => ({ label: `Open on ${p.name}`, icon: MonitorSmartphone, run: () => openOn(p, item) }))} />}
  </>;
}
/** "Send to iPad": a line for each device that is connected, to put what `make` gives at the cursor there. None without a device. */
export function useSendItems(make?: () => Sending | null): MenuItem[] {
  const peers = usePeers();
  return make ? peers.map(p => ({ label: `Send to ${p.name}`, icon: Send, run: () => void import('./open-on').then(m => m.sendTo(p, make()), (e: unknown) => { console.error(e); notify('This part could not be loaded. Reload Inkove and try again.'); }) })) : [];
}
/** For the menu of an item: a line for each device, or why there is none. */
export function useDeskItems(item: Item): MenuItem[] {
  const peers = usePeers();
  if (item.kind === 'folder') return [];
  if (!peers.length) return [{ label: 'Open on another device', icon: MonitorSmartphone, disabled: true, why: fastSyncOn() ? 'No other device is connected' : 'Fast sync is off in Settings', run: () => {} }];
  return peers.map(p => ({ label: `Open on ${p.name}`, icon: MonitorSmartphone, run: () => openOn(p, item) }));
}
