// Asks for a template from any screen. The window with the templates is loaded when it is first opened.
import { useSyncExternalStore } from 'react';
import type { Item } from '../data/types';

/** `parent` is where the new page goes. `pages` leaves out notebooks. `made` gets what was made, for example to show it in the text. */
export interface Asking { parent: string | null; pages?: boolean; made?: (item: Item) => void }
let asking: Asking | null = null;
const listeners = new Set<() => void>();
export function openTemplates(what: Asking | null) { asking = what; listeners.forEach(f => f()); }
export const useAsking = () => useSyncExternalStore(f => { listeners.add(f); return () => { listeners.delete(f); }; }, () => asking);
