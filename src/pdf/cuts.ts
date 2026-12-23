// Where a long page is cut into sheets for a PDF: between the lines of writing when that is possible.
import { sheetOf, type PageRec } from '../data/types';

/** Up to this much of a sheet may stay empty to keep from cutting something in two. */
const SLACK = 0.35;
/** Parts of the page from top to bottom, none taller than a sheet. `ink` is where everything on the page is. Empty sheets at the end are left out. */
export function cutsOf(page: PageRec, ink: { y0: number; y1: number }[]): { from: number; to: number }[] {
  const tall = sheetOf(page), out: { from: number; to: number }[] = [];
  if (page.h < tall + 1) return [{ from: 0, to: page.h }];
  const end = Math.min(page.h, Math.max(0, ...ink.filter(b => b.y0 < page.h).map(b => b.y1)));
  // These papers have an end on every sheet, so people write around it.
  const fixed = !!page.paper.file || page.paper.pattern === 'cornell' || page.paper.pattern === 'music';
  const sorted = [...ink].sort((a, b) => a.y0 - b.y0), taken: { y0: number; y1: number }[] = [];
  for (const { y0, y1 } of sorted) { const last = taken[taken.length - 1]; if (last && y0 <= last.y1) last.y1 = Math.max(last.y1, y1); else taken.push({ y0, y1 }); }
  for (let from = 0; ;) {
    let to = from + tall;
    if (to >= end - 0.5) { out.push({ from, to: Math.min(to, page.h) }); return out; }
    if (!fixed) {
      // The lowest free place on this sheet, and in the middle of it.
      const low = from + tall * (1 - SLACK);
      for (let i = taken.length; i >= 0; i--) {
        const y0 = Math.max(low, taken[i - 1]?.y1 ?? 0), y1 = Math.min(to, taken[i]?.y0 ?? Infinity);
        if (y1 - y0 >= 2) { to = (y0 + y1) / 2; break; }
      }
    }
    out.push({ from, to });
    from = to;
  }
}
