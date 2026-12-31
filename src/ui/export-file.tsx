// What the windows for saving something as a file have in common.
import type { Borrowing } from '../data/borrow';
import { withContents } from '../data/library';
import { HERE } from '../data/room';
import type { Item } from '../data/types';
import { nameOf } from './items';

export const fileNameOf = (item: Item, type: string) => `${nameOf(item).replace(/[\\/:*?"<>|]/g, '-')}.${type}`;
/** Makes a file of an item with everything in it, once the pictures and PDFs that are not on this device have come. `left` is how many could not be had. */
export async function whole<T>(item: Item, make: () => Promise<T>, tell: (b: Borrowing | null) => void, stop: AbortSignal): Promise<T & { left: number }> {
  const [{ borrow }, { filesOf }] = await Promise.all([import('../data/borrow'), import('../data/shows')]);
  return borrow(await filesOf(withContents(item.id).flatMap(i => i.trashed ? [] : i.id)), async without => ({ ...await make(), left: without.size }), b => { if (!stop.aborted) tell(b); }, stop);
}
export const Without = ({ n, what }: { n: number; what: string }) => <p>{n === 1 ? `One ${what} is` : `${n} ${what} are`} not on {HERE} and could not be had now. In the file {n === 1 ? 'it is' : 'they are'} only a small copy, or missing. Export it again when you are online.</p>;
