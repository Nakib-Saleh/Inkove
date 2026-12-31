// What is open on this screen, and which part of it is in sight, so that the same can be opened at the same place on another
// device. Every view says where it is itself, because only it knows.

import type { ToPut } from '../sync/desk';

/**
 * A place in something. In a notebook: a page, and how far it is scrolled. On a whiteboard: what is in the middle (`x`, `y`), and the scale (`s`). In a typed page: a place in the text, and how far below
 * the top of the screen it is. In a database: the view. `top` is how far a list is scrolled.
 */
export interface Spot { page?: string; offset?: number; x?: number; y?: number; s?: number; pos?: number; down?: number; view?: string; top?: number }
/** `put`: a typed page puts what another device sent at its cursor, as one step. False when it can't, such as while it is read. */
export interface Open { readonly id: string; where(): Spot | null; show(at: Spot): void; put?(wish: ToPut): boolean }

const open = new Set<Open>();
let next: { id: string; at: Spot } | null = null;
export const isOpen = (id: string) => [...open].find(o => o.id === id);
/** The typed page that is open, to put things in. */
export const pageHere = () => [...open].find(o => o.put);
/** Something is open here. Returns how to say that it closed. */
export function opened(o: Open) {
  open.add(o);
  if (next?.id === o.id) { o.show(next.at); next = null; }
  return () => { open.delete(o); };
}
/** Goes to a place in something: now, or as soon as it is open. */
export function showAt(id: string, at: Spot | undefined) {
  const o = isOpen(id);
  next = at && !o ? { id, at } : null;
  if (at) o?.show(at);
}
