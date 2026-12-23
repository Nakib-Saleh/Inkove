// Following a link, in handwriting or in typed text.
import { getItem, inTrash } from '../data/library';
import { targetOf, type Target } from '../data/links';
import { webAddress } from '../ink/address';
import { follow, go, link } from '../route';
import { notify } from './bits';
import { nameOf } from './items';

/** Opens a page, notebook or database from `from`. `at` is the place in a notebook that Back returns to. */
export function openTarget(to: Target, from: string, at?: unknown, newTab = false) {
  const there = getItem(to.id);
  if (!there) notify('That was deleted.');
  else if (inTrash(there)) notify(`"${nameOf(there)}" is in the trash.`, { label: 'Open the trash', run: () => go({ at: 'trash' }) });
  else if (newTab) window.open(link(to), '_blank', 'noopener');
  else follow(to, from, at);
}
/** Opens where handwriting leads: something in Inkove, or a website. */
export function openLink(to: string, from: string, at?: unknown) {
  const target = targetOf(to), web = webAddress(to);
  if (target) { openTarget(target, from, at); return; }
  if (!web) { notify('This link can\'t be opened.'); return; }
  if (web.startsWith('mailto:')) { location.href = web; return; }
  const open = () => { const w = window.open(web, '_blank'); if (w) w.opener = null; return !!w; };
  if (!open()) notify(new URL(web).host, { label: 'Open', run: open });   // the browser wants a tap on a button
}
