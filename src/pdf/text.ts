// The text inside a PDF page, with the place of every letter, for finding and copying.
import type { Slide } from '../data/types';
import type { Box } from '../ink/stroke';
import { join } from '../ink/stroke';
import { engine, scaleOf, withPdf } from './pdf';

/** A piece of text on one line. `ends` is where each letter ends, or null when only the whole piece can be placed. */
interface Run { from: number; to: number; box: Box; ends: number[] | null }
export interface PageText { text: string; runs: Run[] }

let ruler: CanvasRenderingContext2D | null = null;
const kept = new Map<string, Promise<PageText>>();
/** Reads a slide's text. Kept in memory, since finding and copying ask for it again and again. */
export function textOf(slide: Slide): Promise<PageText> {
  const key = `${slide.file}:${slide.page}:${slide.w}`;
  let text = kept.get(key);
  if (!text) {
    kept.set(key, text = readText(slide));
    text.catch(() => kept.delete(key));
    if (kept.size > 600) kept.delete(kept.keys().next().value!);
  }
  return text;
}
async function readText(slide: Slide): Promise<PageText> {
  const { Util } = await engine();
  return withPdf(slide.file, async doc => {
    const page = await doc.getPage(slide.page), scale = scaleOf(page, slide, 1), view = page.getViewport({ scale });
    const { items, styles } = await page.getTextContent(), runs: Run[] = [];
    let text = '';
    ruler ??= document.createElement('canvas').getContext('2d')!;
    ruler.font = '20px sans-serif';
    for (const item of items) {
      if (!('str' in item)) continue;
      if (item.str.trim()) {
        const m = Util.transform(view.transform, item.transform) as number[], tall = Math.hypot(m[2], m[3]), wide = item.width * scale, style = styles[item.fontName];
        // Along the writing direction (ax, ay), and up from the line (ux, uy).
        const along = Math.hypot(m[0], m[1]) || 1, ax = m[0] / along, ay = m[1] / along, ux = m[2] / (tall || 1), uy = m[3] / (tall || 1);
        const up = tall * (style?.ascent || 0.85), down = tall * (style?.descent || -0.2);
        const xs = [0, wide].flatMap(a => [up, down].map(u => m[4] + ax * a + ux * u)), ys = [0, wide].flatMap(a => [up, down].map(u => m[5] + ay * a + uy * u));
        const box: Box = { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
        let ends: number[] | null = null;
        if (Math.abs(ay) < 0.02 && ax > 0 && item.dir !== 'rtl') {
          // The PDF gives only the width of the whole piece, so letters are placed by their usual widths.
          const all = ruler.measureText(item.str).width || 1;
          ends = [...item.str].flatMap((c, i, letters) => { const e = m[4] + ruler!.measureText(letters.slice(0, i + 1).join('')).width / all * wide; return Array<number>(c.length).fill(e); });
        }
        runs.push({ from: text.length, to: text.length + item.str.length, box, ends });
      }
      text += item.str;
      if (item.hasEOL) text += '\n';
    }
    return { text, runs };
  });
}

/** The boxes around part of the text, one for each line. */
export function boxesOf({ runs }: PageText, from: number, to: number): Box[] {
  const out: Box[] = [];
  for (const r of runs) {
    if (r.to <= from || r.from >= to) continue;
    const a = Math.max(0, from - r.from), b = Math.min(r.to, to) - r.from, box = { ...r.box };
    if (r.ends) { if (a) box.x0 = r.ends[a - 1]; box.x1 = r.ends[b - 1]; }
    const last = out[out.length - 1], tall = box.y1 - box.y0;
    // Pieces that follow each other on a line become one box.
    if (last && Math.min(last.y1, box.y1) - Math.max(last.y0, box.y0) > tall * 0.6 && box.x0 >= last.x0 && box.x0 - last.x1 < tall * 1.2) out[out.length - 1] = join(last, box);
    else out.push(box);
  }
  return out;
}

/** The place in the text closest to a point, as the letter before which a cursor would stand. */
export function placeAt({ runs }: PageText, x: number, y: number, near = Infinity): number | null {
  let best: Run | null = null, least = near;
  for (const r of runs) {
    const dx = Math.max(r.box.x0 - x, 0, x - r.box.x1), dy = Math.max(r.box.y0 - y, 0, y - r.box.y1), d = dx + dy * 3;   // prefer the same line
    if (d < least) { least = d; best = r; }
  }
  if (!best) return null;
  if (!best.ends) return x > (best.box.x0 + best.box.x1) / 2 ? best.to : best.from;
  let start = best.box.x0;
  for (let i = 0; i < best.ends.length; i++) {
    if (x < (start + best.ends[i]) / 2) return best.from + i;
    start = best.ends[i];
  }
  return best.to;
}
/** The word around a place in the text. */
export function wordAt({ text }: PageText, at: number): [number, number] {
  const part = (i: number) => /[\p{L}\p{M}\p{N}_'’-]/u.test(text[i] ?? '');
  let from = at, to = at;
  if (!part(at) && part(at - 1)) from = to = at - 1;
  while (from > 0 && part(from - 1)) from--;
  while (part(to)) to++;
  return [from, to];
}

/** Small differences that should not matter when searching: capitals, joined letters, line ends and double spaces. */
export function plain(text: string) {
  let flat = '';
  const at: number[] = [];
  [...text].reduce((i, c) => {
    const p = /\s/.test(c) ? (flat.endsWith(' ') || !flat ? '' : ' ') : c.normalize('NFKC').toLowerCase();
    for (let k = 0; k < p.length; k++) at.push(i);
    flat += p;
    return i + c.length;
  }, 0);
  at.push(text.length);
  return { flat, at };
}
/** Every place where the words appear, as [from, to] in the text. */
export function search(page: PageText, query: string): [number, number][] {
  const words = plain(query.trim()).flat, { flat, at } = plain(page.text), out: [number, number][] = [];
  if (!words) return out;
  for (let i = flat.indexOf(words); i >= 0; i = flat.indexOf(words, i + words.length)) out.push([at[i], at[i + words.length - 1] + 1]);
  return out;
}
