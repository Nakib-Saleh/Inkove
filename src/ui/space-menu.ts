// What the menu of a note, a page or a folder offers about the space that its pictures and PDFs take on this device.
import { CloudOff, Download } from 'lucide-react';
import { heldBy } from '../data/coming';
import { trail, withContents } from '../data/library';
import { HERE, keepHere, keptHere, roomHere } from '../data/room';
import type { Item } from '../data/types';
import { driveOn } from '../sync/status';
import { notify, type MenuItem } from './bits';
import { size } from './files';
import { isOpen } from './here';

/** Only what makes sense now: without a limit all of it is here anyway, and a computer has room enough. */
export function spaceItems(item: Item): MenuItem[] {
  const inside = withContents(item.id), kept = keptHere(), own = kept.has(item.id), limit = roomHere();
  if (trail(item).some(f => kept.has(f.id))) return [];   // the folder decides
  let here = 0, away = 0;
  for (const i of inside) { const h = heldBy(i.id); if (h) { here += h[0]; away += h[1]; } }
  const name = `"${item.title || 'Untitled'}"`, out: MenuItem[] = [];
  if (own || (limit ? here || away || item.kind === 'folder' : away)) out.push({
    label: `Always keep on ${HERE}`, icon: Download, on: own, run: () => {
      keepHere([item.id], !own);
      notify(own ? `${name} may leave ${HERE} again when it runs out of room` : away > 1 ? `Getting ${name} (${size(away)}). Keep Inkove open until it is here.` : `${name} always stays on ${HERE}`);
    },
  });
  if (here && driveOn() && (limit || HERE !== 'this computer')) out.push({
    label: `Remove from ${HERE}`, icon: CloudOff, run: () => void remove(inside, name),
  });
  return out;
}
/** Takes the pictures and PDFs of these notes off this device. */
export async function remove(notes: Item[], name: string) {
  try {
    const freed = await (await import('../sync/space')).removeHere(notes.map(n => n.id)), open = notes.some(n => isOpen(n.id));
    notify(!freed ? `Its pictures and PDFs stay on ${HERE}, because another note always keeps them.` : open ? `${name} is open. Its pictures and PDFs leave ${HERE} when you close it.` : `Freeing ${size(freed)}. What you wrote stays, and the rest of ${name} comes back when you open it.`);
  } catch (error) { console.error(error); notify('That did not work. Nothing was removed.', undefined, 'problem'); }
}
