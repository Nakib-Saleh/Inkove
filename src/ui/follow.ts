// Following a link in handwriting.
import { webAddress } from '../ink/address';
import { follow } from '../route';
import { notify } from './bits';

/** `at` is where Back returns to. */
export function openLink(to: string, at?: unknown) {
  if (/^#\/(notebook|page|base)\/[\w-]+(\/[\w-]+)?$/.test(to)) { follow(to, at); return; }
  const web = webAddress(to);
  if (!web) { notify('This link can\'t be opened.'); return; }
  if (web.startsWith('mailto:')) { location.href = web; return; }
  const open = () => { const w = window.open(web, '_blank'); if (w) w.opener = null; return !!w; };
  if (!open()) notify(new URL(web).host, { label: 'Open', run: open });   // the browser wants a tap on a button
}
