// Opens what another device asks for, or puts what it sends at the cursor of the page that is open here. When this screen is being used, a small bar asks first, and goes away by itself. Otherwise
// it opens at once: whoever asked is at the other device, and one tap goes back to where this one was.
import { useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MonitorSmartphone, X } from 'lucide-react';
import { database, pagesOf } from '../data/db';
import { getItem, inTrash, onLibrary } from '../data/library';
import type { Item } from '../data/types';
import { penPause } from '../ink/pen';
import { follow, routeNow } from '../route';
import type { Said, ToOpen, ToPut, Wish } from '../sync/desk';
import { onRemote } from '../sync/events';
import { IconButton, notify } from './bits';
import { isOpen, pageHere, showAt, type Spot } from './here';
import { inUse } from './in-use';
import { nameOf, routeOf } from './items';

const KIND = { page: 'page', notebook: 'notebook', base: 'database' }, WAITS = 10_000, STAYS = 14_000, OLD = 3 * 60_000;
const scroller = () => document.querySelector('main > .scroll');

/* ---------- the small bar ---------- */
let root: Root | null = null;
const hide = () => { root?.unmount(); root = null; document.querySelector('.desk-bar-root')?.remove(); };
function show(bar: { text: string; open?: () => void; close: () => void; stays?: boolean }) {
  hide();
  const host = Object.assign(document.createElement('div'), { className: 'desk-bar-root' });
  // Nothing outside an open window can be tapped, so then it goes in there.
  (document.querySelector('dialog[open]') ?? document.body).append(host);
  root = createRoot(host); root.render(<Bar {...bar} />);
}
function Bar({ text, open, close, stays }: Parameters<typeof show>[0]) {
  useEffect(() => {
    if (stays) return;
    const made = Date.now();
    let timer = 0;
    // Only time that it can be seen counts. After minutes in the background nobody waits for it any more.
    const look = () => { clearTimeout(timer); if (document.visibilityState === 'visible') timer = window.setTimeout(close, Date.now() - made > OLD ? 0 : STAYS); };
    look(); document.addEventListener('visibilitychange', look);
    return () => { clearTimeout(timer); document.removeEventListener('visibilitychange', look); };
  }, []);
  const under = document.querySelector('.topbar')?.getBoundingClientRect().bottom ?? 0;
  return (
    <div className="desk-bar" role="status" style={{ top: Math.max(10, under + 10) }} onMouseDown={e => e.preventDefault()}>{/* The cursor stays in the text. */}
      <MonitorSmartphone size={18} strokeWidth={1.75} /><span>{text}</span>
      {open && <button className="solid" onClick={open}>Open</button>}
      <IconButton icon={X} size={18} label={open ? 'Not now' : 'Don\'t wait'} onClick={close} />
    </div>
  );
}

/* ---------- opening ---------- */
/** Whether everything is on this device that is needed to open it at its place. */
async function isHere({ id, kind, at, text }: ToOpen) {
  if (!getItem(id)) return false;
  const db = await database();
  return kind === 'notebook' && at?.page ? (await db.get('pages', at.page))?.notebook === id : kind === 'page' && text ? !!await db.getKey('docs', id) : true;
}
/** Resolves when it has come from the other device, or when it takes too long or nobody waits for it any more. */
const coming = (here: () => Promise<boolean>, over: () => boolean) => new Promise<boolean>(done => {
  const end = (yes: boolean) => { clearTimeout(timer); stops.forEach(f => f()); done(yes); };
  const look = () => { if (over()) end(false); else void here().then(yes => { if (yes) end(true); }); };
  const stops = [onRemote(look), onLibrary(look)], timer = setTimeout(() => end(false), WAITS);
  look();
});

let latest = 0;
export async function arrive(from: string, wish: Wish, say: (s: Said) => void) {
  if (wish.do === 'put') { await put(from, wish, say); return; }
  const mine = ++latest, over = () => mine !== latest, { id, kind } = wish, no = () => { if (!over()) latest++; hide(); };
  hide();   // only the last thing asked for counts
  let { at } = wish;
  if (!await isHere(wish)) {
    say('waiting');
    await penPause(300, 3000);
    if (over()) return;
    show({ text: `Waiting for a ${KIND[kind]} from ${from}…`, close: () => { no(); say('missing'); }, stays: true });
    const came = await coming(() => isHere(wish), over);
    if (over()) return;
    hide();
    // Its page was deleted here, but the notebook can still be opened.
    if (!came && kind === 'notebook' && getItem(id) && (await pagesOf(id)).length) at = undefined;
    else if (!came) { say('missing'); notify(`The ${KIND[kind]} from ${from} is not here yet. Try again in a moment.`); return; }
  }
  const item = getItem(id)!;
  if (item.kind !== kind) { say('cannot'); return; }
  if (inTrash(item)) { say('gone'); return; }
  if (inUse()) {
    say('asked');
    await penPause(300, 4000);   // the bar comes when the pen is up
    if (!over()) show({ text: isOpen(id) ? `Go to the same place as ${from}?` : `Open "${nameOf(item)}" from ${from}?`, close: no, open: () => { no(); open(item, at); } });
    return;
  }
  say(document.visibilityState === 'visible' ? 'opened' : 'behind');
  if (open(item, at)) { const here = location.hash; notify(`Opened from ${from}`, { label: 'Go back', run: () => { if (location.hash === here) history.back(); } }); }
}

/** Puts it at the cursor of the typed page that is open here. A part of a notebook page waits for that page to come, if it has not yet. */
async function put(from: string, wish: ToPut, say: (s: Said) => void) {
  const mine = ++latest, over = () => mine !== latest;
  hide();
  const nowhere = () => { say('nowhere'); notify(`${from} sent something, but no typed page is open here. Open one, put the cursor where it should go, and send it again.`); };
  if (!pageHere()) { nowhere(); return; }
  if (wish.window) {
    const { page } = wish.window, book = async () => { const p = await (await database()).get('pages', page); return p && getItem(p.notebook); };
    if (!await book()) {
      say('waiting');
      show({ text: `Waiting for a notebook page from ${from}…`, close: () => { if (!over()) latest++; hide(); say('missing'); }, stays: true });
      const came = await coming(async () => !!await book(), over);
      if (over()) return;
      hide();
      if (!came) { say('missing'); notify(`The notebook page from ${from} is not here yet. Try again in a moment.`); return; }
    }
    const item = await book();
    if (item && inTrash(item)) { say('gone'); return; }
  }
  await penPause(300, 3000);   // not under the pen
  if (over()) return;
  if (!pageHere()?.put!(wish)) { nowhere(); return; }
  say(document.visibilityState === 'visible' ? 'opened' : 'behind');
  notify(`Put here from ${from}`);
}

/** Opens it over what is on the screen, which Back returns to. False when it was open already and only moved. */
function open(item: Item, at: Spot | undefined) {
  // Windows close the way the Escape key does it, and on a narrow screen the sidebar goes too.
  document.querySelectorAll('dialog[open]').forEach(d => d.dispatchEvent(new Event('cancel', { cancelable: true })));
  document.querySelector<HTMLElement>(innerWidth < 1000 ? '.with-side > .shade' : '.peek > .shade')?.click();
  const now = routeNow(), to = routeOf(item), was = now.at === 'trash' ? 'trash' : now.id ?? 'all', view = isOpen(was);
  if (view?.id === item.id && !at) return false;
  follow(to, was, view ? view.where() : scroller() && { top: scroller()!.scrollTop });
  showAt(item.id, at);
  return true;
}
// Notebooks go back to their place by themselves. Pages do when they open, but not when they were open all along, and lists never do.
addEventListener('popstate', () => {
  const at = (history.state as { at?: Spot } | null)?.at, now = isOpen(location.hash.split('/')[2]);
  if (!at) return;
  if (now) now.show(at); else if (at.top) setTimeout(() => scroller()?.scrollTo(0, at.top!), 60);
});
