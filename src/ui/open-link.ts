// Opening a link to something in Inkove, from typed text.
import { getItem, inTrash } from '../data/library';
import type { Target } from '../data/links';
import { follow, go, link } from '../route';
import { notify } from './bits';
import { nameOf } from './items';

/** `from` is what the link stands in, so that Back leads there. */
export function openTarget(to: Target, newTab: boolean, from: string) {
  const there = getItem(to.id);
  if (!there) notify('That was deleted.');
  else if (inTrash(there)) notify(`"${nameOf(there)}" is in the trash.`, { label: 'Open the trash', run: () => go({ at: 'trash' }) });
  else if (newTab) window.open(link(to), '_blank', 'noopener');
  else follow(to, from);
}
