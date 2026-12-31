// A whiteboard as a file, `Name.whiteboard.md`: a picture of all of it, and a part for each place with its picture and the typed
// text in it. A place is written on like a page of a notebook, and what is in it is measured in its picture. `readNotebook` reads it.
import type { DocJson } from '../data/types';
import { SQUARE } from '../ink/places';
import type { Box } from '../ink/stroke';
import { pct, pixelsOf, textLine, tidy } from './notebook-file';

/** A place is known by the order of its oldest stroke: that stays the same when it grows or is moved. */
export const placeKey = (first: number) => first.toString(36);
export const firstOf = (key: string) => /^[0-9a-z]{1,11}$/.test(key) ? parseInt(key, 36) : 0;
/** What the picture of a place shows: room to write around it, and more of it below. */
export const around = (b: Box): Box => ({ x0: Math.floor(b.x0 - 32), y0: Math.floor(b.y0 - 32), x1: Math.ceil(b.x1 + 32), y1: Math.ceil(b.y1 + 112) });
export const shifted = (b: Box, dx: number, dy: number): Box => ({ x0: b.x0 + dx, y0: b.y0 + dy, x1: b.x1 + dx, y1: b.y1 + dy });

export interface PlaceOut {
  key: string; name?: string; area: Box; picture: string;
  /** Slides and cards in it: what they show, and its file when that is in the folder too. */
  shows: { what: string; file: string | null; box: Box }[];
  texts: { id: string; x: number; y: number; w: number; doc: DocJson }[];
}
/** In a line for the AI, which ends at the first `-->`. */
const plain = (s: string) => s.replace(/\s+/g, ' ').replace(/--+/g, '-').replace(/[<>]/g, '').trim();
/** The file, and each piece of typed text as written, by its id. */
export function writeBoard(title: string, whole: { picture: string; area: Box } | null, places: PlaceOut[]): { text: string; texts: Record<string, { line: string; md: string }> } {
  const out = [`# ${title.trim() || 'Untitled'}`, '', '<!-- An Inkove whiteboard. AGENTS.md says how to write on it. -->'], texts: Record<string, { line: string; md: string }> = {};
  if (whole) out.push(`![The whole board](${whole.picture})`);
  if (!places.length) out.push('<!-- Nothing is written on it yet. -->');
  places.forEach(({ key, name, area: a, picture, shows, texts: typed }, i) => {
    const w = a.x1 - a.x0, h = a.y1 - a.y0, n = i + 1, o = whole?.area;
    const at = o ? ` at=${[pct(a.x0 - o.x0, o.x1 - o.x0), pct(a.y0 - o.y0, o.y1 - o.y0), pct(w, o.x1 - o.x0), pct(h, o.y1 - o.y0)].join()}` : '';
    out.push('', `## Place ${n}${name ? `: ${name.replace(/\s+/g, ' ')}` : ''}`, `<!-- place id=${key} pixels=${pixelsOf(w, h)}${at} -->`, `![Place ${n}](${picture})`);
    for (const { what, file, box: b } of shows) out.push(`<!-- shows ${plain(what)}${file ? ` (${file.replace(/--/g, '-%2D')})` : ''}, x=${pct(b.x0 - a.x0, w)} y=${pct(b.y0 - a.y0, h)} w=${pct(b.x1 - b.x0, w)} h=${pct(b.y1 - b.y0, h)} -->`);
    for (const t of typed) { const { line, md } = textLine({ ...t, x: t.x - a.x0, y: t.y - a.y0 }, w, h); out.push('', line, md); texts[t.id] = { line, md: tidy(md) }; }
  });
  return { text: `${out.join('\n')}\n`, texts };
}

/* ---------- where new things go ---------- */
/** With this much empty board between them, two places stay two. */
const APART = SQUARE * 3.2;
const clear = (r: Box, all: Box[], gap: number) => !all.some(o => r.x0 < o.x1 + gap && r.x1 > o.x0 - gap && r.y0 < o.y1 + gap && r.y1 > o.y0 - gap);
/** Where a new place this big goes: beside or under `near`, as a place of its own, or else to the right of everything. */
export function spotFor(w: number, h: number, taken: Box[], near: Box | null, below = false): { x: number; y: number } {
  if (!taken.length) return { x: 100, y: 100 };
  const n = near ?? taken[0], right = { x: n.x1 + APART, y: n.y0 }, under = { x: n.x0, y: n.y1 + APART };
  for (const p of [...below ? [under, right] : [right, under], { x: n.x0 - APART - w, y: n.y0 }, { x: n.x0, y: n.y0 - APART - h }]) if (clear({ x0: p.x, y0: p.y, x1: p.x + w, y1: p.y + h }, taken, APART * 0.99)) return p;
  return { x: Math.max(...taken.map(b => b.x1)) + APART, y: n.y0 };
}
/** Where something new goes in a place when its file doesn't say: under what is there, or beside it when another place is in the way. */
export function roomIn(r: Box, place: Box, others: Box[]): Box {
  const w = r.x1 - r.x0, GAP = 24;
  for (const b of [r, shifted(r, place.x1 + GAP - r.x0, place.y0 - r.y0), shifted(r, place.x0 - GAP - w - r.x0, place.y0 - r.y0)]) if (clear(b, others, GAP)) return b;
  return r;
}
