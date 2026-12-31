// Which screen is open. Kept in the address, so the back button works and the app reopens
// where you left off.
import { useSyncExternalStore } from 'react';
import { keep } from './data/keep';

/** `page` is a page of a notebook to go to. `book` is a notebook that is open beside a typed page. */
export type Route = { at: 'folder'; id: string | null } | { at: 'notebook'; id: string; page?: string } | { at: 'page'; id: string; book?: string } | { at: 'base'; id: string } | { at: 'trash' };
const parse = (hash: string): Route => {
  const [, at, id, page, book] = hash.split('/');
  return at === 'notebook' && id ? { at, id, ...(page && { page }) } : at === 'page' && id ? { at, id, ...(page === 'with' && book && { book }) } : at === 'base' && id ? { at, id } : at === 'folder' && id ? { at, id } : at === 'trash' ? { at } : { at: 'folder', id: null };
};
export const link = (r: Route) => r.at === 'trash' ? '#/trash' : r.id ? `#/${r.at}/${r.id}${r.at === 'notebook' && r.page ? `/${r.page}` : r.at === 'page' && r.book ? `/with/${r.book}` : ''}` : '#/';
export const go = (r: Route) => { location.hash = link(r); };
/** Opens something from a link on `from`, which is remembered for the way back. `at` is the place in a notebook that Back returns to, and `to` the one to go to. */
export function follow(r: Route, from: string, at?: unknown, to?: unknown) {
  if (link(r) === location.hash && !at) return;   // with a place, it can have been scrolled away since
  if (at) history.replaceState({ ...history.state as object, at }, '');
  history.pushState({ from, ...(to ? { at: to } : null) }, '', link(r)); moved();
}
/** The screens that something can be opened from and that are not an item themselves. */
export const SCREENS: Record<string, string> = { all: 'All notes', trash: 'Trash' };
/** What this screen was opened from, by a link: an item, or one of SCREENS. */
export const cameFrom = () => (history.state as { from?: string } | null)?.from;

if (!location.hash) history.replaceState(null, '', localStorage.getItem('last') ?? '#/');
// Loading the app again stays where you were in the notebook, instead of going to the page in the address once more.
else if (location.hash.startsWith('#/notebook/') && (performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined)?.type !== 'navigate') history.replaceState({ ...history.state as object, at: undefined }, '', location.hash.split('/').slice(0, 3).join('/'));
let current = parse(location.hash), here = location.hash, before = '';
const listeners = new Set<() => void>();
function moved() {
  current = parse(location.hash); before = here; here = location.hash;
  keep('last', location.hash.split('/').slice(0, 3).join('/'));   // a notebook remembers its own place
  listeners.forEach(f => f());
}
addEventListener('hashchange', moved);
// Going back between two visits to the same page of a notebook: the address stays the same then.
addEventListener('popstate', () => { if (location.hash === here) moved(); });
/** The place that was left through a link, when Back brought us here. */
export const placeLeft = () => (history.state as { at?: { page: string; offset: number; x?: number; y?: number; s?: number } } | null)?.at;
/** Shows something else in place of what the address says. The way back stays the same. */
export function instead(r: Route) { history.replaceState(history.state, '', link(r)); moved(); }
export const routeNow = () => current;
/** Opens a notebook beside a typed page. Back closes it again, and the way back from the page stays as it was. */
export function beside(page: string, book: string) { history.pushState({ ...history.state as object, beside: true }, '', link({ at: 'page', id: page, book })); moved(); }
export function closeBeside(page: string) { if ((history.state as { beside?: boolean } | null)?.beside) history.back(); else instead({ at: 'page', id: page }); }
export const useRoute = () => useSyncExternalStore(f => { listeners.add(f); return () => { listeners.delete(f); }; }, () => current);

/** Where a row of a database was opened: in the database itself, or in a page that shows it. */
const openedIn = new Map<string, string>();
export function openRow(id: string) { openedIn.set(id, location.hash); go({ at: 'page', id }); }
export function leaveRow(id: string, base: string) {
  const to = openedIn.get(id) ?? link({ at: 'base', id: base });
  if (before === to) history.back(); else location.hash = to;
}

/** Words that were searched for, so that the page that opens next can go to them. */
let words: string | undefined;
export const bringWords = (text: string) => { words = text; };
export const takeWords = () => { const w = words; words = undefined; return w; };
/** A page that was just made and has a name already: it opens with the cursor in its name. */
let naming: string | undefined;
export const bringTitle = (id: string) => { naming = id; };
export const takeTitle = (id: string) => { const yes = naming === id; naming = undefined; return yes; };
