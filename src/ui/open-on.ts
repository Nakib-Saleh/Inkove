// Asks another device to open something, and says here what came of it.
import { database } from '../data/db';
import type { Item } from '../data/types';
import type { PeerState } from '../sync/status';
import { notify } from './bits';
import { isOpen } from './here';
import { nameOf } from './items';

let latest = 0;
export async function openOn({ device, name, desk }: PeerState, item: Item) {
  const { id, kind } = item, what = `"${nameOf(item)}"`, at = isOpen(id)?.where(), mine = ++latest;   // where it is now, before anything moves
  if (kind === 'folder') return;
  if (!desk) { notify(`Update Inkove on ${name} first: close it there and open it again.`); return; }
  const [{ ask }, text] = await Promise.all([import('../sync/engine'), kind === 'page' && database().then(db => db.getKey('docs', id))]);
  // It mostly answers at once. Only when it doesn't, say what is going on.
  const slow = setTimeout(() => notify(`Opening on ${name}…`, undefined, 'busy'), 400);
  ask(device, { do: 'open', kind, id, ...(text && { text: true as const }), ...(at && { at }) }, said => {
    clearTimeout(slow);
    if (mine !== latest) return;   // something else was asked for since
    if (said === 'waiting') { notify(`Waiting until ${what} is on ${name}…`, undefined, 'busy'); return; }
    notify({
      opened: `Opened on ${name}`, behind: `Opened on ${name}. Inkove is behind another window or tab there.`, asked: `${name} is in use, so it asks there first.`,
      missing: `${what} is not on ${name} yet. Try again in a moment.`, gone: `${what} is in the trash on ${name}.`,
      cannot: `Update Inkove on ${name} first: close it there and open it again.`, silent: `${name} didn't answer. Open Inkove on its screen, then try again.`,
    }[said]);
  });
}
