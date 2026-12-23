// Handwriting that goes somewhere when it is tapped: which strokes belong together, and the faint sign under them.
import type { StrokeRec } from '../data/types';
import type { Ink } from './ink';
import { hits, join, type Box } from './stroke';

export interface Linked { link: string; box: Box }
const known = new WeakMap<object, Linked[]>(), NEAR = 26, NONE: Linked[] = [];
/** Where these strokes go, when it is the same for all of them. */
export const linkOf = (recs: StrokeRec[]) => recs.every(r => r.link === recs[0].link) ? recs[0]?.link : undefined;
/** Strokes with the same link that are close together are one link. Remembered for as long as the list stays the same. */
export function linksOf<T>(list: T[], ink: (one: T) => Ink): Linked[] {
  let out = known.get(list);
  if (out) return out;
  out = NONE;
  for (const one of list) {
    const { rec, box } = ink(one);
    if (!rec.link) continue;
    if (out === NONE) out = [];
    let mine: Linked = { link: rec.link, box };
    const near = (b: Box): Box => ({ x0: b.x0 - NEAR, y0: b.y0 - NEAR / 2, x1: b.x1 + NEAR, y1: b.y1 + NEAR / 2 });
    out = out.filter(l => { if (l.link !== mine.link || !hits(near(l.box), mine.box)) return true; mine = { link: l.link, box: join(l.box, mine.box) }; return false; });
    out.push(mine);
  }
  known.set(list, out);
  return out;
}
export const linkAt = (links: Linked[], x: number, y: number) => links.find(({ box: b }) => x > b.x0 - 3 && x < b.x1 + 3 && y > b.y0 - 3 && y < b.y1 + 5)?.link;

/** Shows the signs inside `on`. `place` gives a box as CSS lengths. */
export function signLinks(on: HTMLElement, links: Linked[], place: (b: Box) => { left: string; top: string; width: string; height: string }) {
  const old = on.querySelector<HTMLElement>(':scope > .links');
  if (!links.length) { old?.remove(); return; }
  const box = old ?? document.createElement('div');
  box.className = 'links';
  box.replaceChildren(...links.map(l => { const i = document.createElement('i'); Object.assign(i.style, place(l.box)); return i; }));
  if (!old) on.append(box);
}
