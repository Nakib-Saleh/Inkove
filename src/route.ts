// Which screen is open. Kept in the address, so the back button works and the app reopens
// where you left off.
import { useSyncExternalStore } from 'react';

/** `page` is a page of a notebook to go to. */
export type Route = { at: 'folder'; id: string | null } | { at: 'notebook'; id: string; page?: string } | { at: 'page' | 'base'; id: string } | { at: 'trash' };
const parse = (hash: string): Route => {
  const [, at, id, page] = hash.split('/');
  return at === 'notebook' && id ? { at, id, ...(page && { page }) } : (at === 'page' || at === 'base') && id ? { at, id } : at === 'folder' && id ? { at, id } : at === 'trash' ? { at } : { at: 'folder', id: null };
};
export const link = (r: Route) => r.at === 'trash' ? '#/trash' : r.id ? `#/${r.at}/${r.id}${r.at === 'notebook' && r.page ? `/${r.page}` : ''}` : '#/';
export const go = (r: Route) => { location.hash = link(r); };
/** Opens something from a link on `from`, which is remembered for the way back. */
export function follow(r: Route, from: string) { if (link(r) === location.hash) return; history.pushState({ from }, '', link(r)); moved(); }
/** What this screen was opened from, by a link. */
export const cameFrom = () => (history.state as { from?: string } | null)?.from;

if (!location.hash) history.replaceState(null, '', localStorage.getItem('last') ?? '#/');
let current = parse(location.hash), here = location.hash, before = '';
const listeners = new Set<() => void>();
function moved() {
  current = parse(location.hash); before = here; here = location.hash;
  localStorage.setItem('last', location.hash);
  listeners.forEach(f => f());
}
addEventListener('hashchange', moved);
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
