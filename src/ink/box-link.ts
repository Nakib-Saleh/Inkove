// What a slide or a card on a whiteboard shows: `show` and the link of its stroke say it.
import { targetOf } from '../data/links';
import type { StrokeRec } from '../data/types';

/** The page of a notebook that a box on a board shows. */
export function pageOf({ link, show }: StrokeRec) {
  const to = show && show !== 'card' ? targetOf(link) : null;
  return to?.page ? { book: to.id, page: to.page } : null;
}
export const cardOf = ({ link, show }: StrokeRec) => show === 'card' ? targetOf(link)?.id : undefined;
