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

if (!location.hash) history.replaceState(null, '', localStorage.getItem('last') ?? '#/');
let current = parse(location.hash);
const listeners = new Set<() => void>();
addEventListener('hashchange', () => {
  current = parse(location.hash);
  localStorage.setItem('last', location.hash);
  listeners.forEach(f => f());
});
export const useRoute = () => useSyncExternalStore(f => { listeners.add(f); return () => { listeners.delete(f); }; }, () => current);

/** Words that were searched for, so that the page that opens next can go to them. */
let words: string | undefined;
export const bringWords = (text: string) => { words = text; };
export const takeWords = () => { const w = words; words = undefined; return w; };
