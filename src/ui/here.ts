// What is open on this screen, and which part of it is in sight, so that the same can be opened at the same place on another
// device. Every view says where it is itself, because only it knows.

/**
 * A place in something. In a notebook: a page, and how far it is scrolled. In a typed page: a place in the text, and how far below
 * the top of the screen it is. In a database: the view. `top` is how far a list is scrolled.
 */
export interface Spot { page?: string; offset?: number; pos?: number; down?: number; view?: string; top?: number }
export interface Open { readonly id: string; where(): Spot | null; show(at: Spot): void }

const open = new Set<Open>();
let next: { id: string; at: Spot } | null = null;
export const isOpen = (id: string) => [...open].find(o => o.id === id);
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
