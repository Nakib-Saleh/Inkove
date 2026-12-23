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
// Loading the app again stays where you were in the notebook, instead of going to the page in the address once more.
else if ((performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined)?.type !== 'navigate') history.replaceState(null, '', location.hash.split('/').slice(0, 3).join('/'));
let current = parse(location.hash);
const listeners = new Set<() => void>();
const arrived = () => {
  current = parse(location.hash);
  localStorage.setItem('last', location.hash.split('/').slice(0, 3).join('/'));   // a notebook remembers its own place
  listeners.forEach(f => f());
};
addEventListener('hashchange', arrived);
/** Goes where a link leads, inside the app. Back returns to `at`, which is kept with the place that is left. */
export function follow(to: string, at?: unknown) {
  if (at) history.replaceState({ at }, '');
  if (location.hash !== to) { location.hash = to; return; }
  history.pushState(null, '', to); arrived();   // followed before, and scrolled away since
}
/** The place that was left through a link, when Back brought us here. */
export const placeLeft = () => (history.state as { at?: { page: string; offset: number } } | null)?.at;
export const useRoute = () => useSyncExternalStore(f => { listeners.add(f); return () => { listeners.delete(f); }; }, () => current);

/** Words that were searched for, so that the page that opens next can go to them. */
let words: string | undefined;
export const bringWords = (text: string) => { words = text; };
export const takeWords = () => { const w = words; words = undefined; return w; };
