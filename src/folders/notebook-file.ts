// A notebook as a file, `Name.notebook.md`: a line for each page, the picture of how it looks, and the typed text on it,
// each piece after a line that says where it is. AGENTS.md (guide.ts) shows an AI how to write on it.
import type { DocJson, Pattern } from '../data/types';
import { pictureScale } from '../ink/picture-scale';
import { parseMarkdown, writeMarkdown } from '../text/markdown';
import { schema } from '../text/schema';

/** A place or width: in page units, or in per cent of the page's width or height. */
export interface Pos { v: number; pct: boolean }
/** Typed text as the file has it. Without `id` it is new. `line` is the line before it, as written, to see whether it was moved. */
export interface TextPart { id?: string; x?: Pos; y?: Pos; w?: Pos; md: string; line: string }
export interface PicturePart { x?: Pos; y?: Pos; w?: Pos; src: string; alt: string }
/** A drawing in SVG, made into ink on the page (drawing.ts). Once drawn, it is not in the file any more. */
export interface InkPart { x?: Pos; y?: Pos; w?: Pos; svg: string }
/** A page as the file has it. Without `id` it is new. */
export interface PagePart { id?: string; /** On a whiteboard: the name a place has in its heading. */ name?: string; paper?: Pattern; size?: { w: number; h: number }; texts: TextPart[]; pictures: PicturePart[]; drawings?: InkPart[] }
/** `title` is null when the file has no `# Name` line. `before` is what came before the first page line. */
export interface NotebookText { title: string | null; pages: PagePart[]; before: PagePart }

const SIZES: [string, number, number][] = [['A4', 794, 1123], ['A5', 559, 794], ['Letter', 816, 1056]];
/** A4, A5 or Letter, with `-wide` when it lies on its side, or else its width and height. */
export function sizeName(w: number, h: number) {
  for (const [name, a, b] of SIZES) { if (Math.abs(w - a) < 2 && Math.abs(h - b) < 2) return name; if (Math.abs(w - b) < 2 && Math.abs(h - a) < 2) return `${name}-wide`; }
  return `${Math.round(w)}x${Math.round(h)}`;
}
export function sizeOf(name: string | undefined): { w: number; h: number } | undefined {
  if (!name) return undefined;
  const wide = /-wide$/i.test(name), found = SIZES.find(([s]) => s.toLowerCase() === name.replace(/-wide$/i, '').toLowerCase());
  if (found) return wide ? { w: found[2], h: found[1] } : { w: found[1], h: found[2] };
  const x = /^(\d{2,5})\s*[x×*]\s*(\d{2,5})$/i.exec(name);
  return x ? { w: Math.min(4000, Math.max(100, Number(x[1]))), h: Math.min(12000, Math.max(100, Number(x[2]))) } : undefined;
}
const PATTERNS: Pattern[] = ['blank', 'lined', 'grid', 'dotted', 'cornell', 'music'];
const patternOf = (v: string | undefined) => { const p = v?.toLowerCase().replace(/^dots$/, 'dotted').replace(/^plain$/, 'blank').replace(/^lines$/, 'lined') as Pattern | undefined; return p && PATTERNS.includes(p) ? p : undefined; };

/** How many pixels the pictures of the pages get for each unit of a page: enough to read handwriting, and light for AI tools. */
export const PICTURE_RES = 1.5;
/** How big the picture of a page is, in pixels: the page line says it, so that an AI can draw over what it sees there. */
export function pixelsOf(w: number, h: number) { const k = pictureScale(w, h, PICTURE_RES); return `${Math.max(1, Math.round(w * k))}x${Math.max(1, Math.round(h * k))}`; }

/** The short form of an id used in the file. */
export const short = (id: string) => id.replace(/-/g, '').slice(0, 8);
export const pct = (v: number, of: number) => `${Math.round(v / of * 1000) / 10}%`;
/** Spaces at line ends and empty lines around don't count as a change. */
export const tidy = (s: string) => s.replace(/[ \t]+$/gm, '').trim();

/** Typed text as the file has it: the line that says where it is, and the text. */
export function textLine(t: { id: string; x: number; y: number; w: number; doc: DocJson }, w: number, h: number) {
  let md = '';
  try { md = writeMarkdown(schema.nodeFromJSON(t.doc)).trimEnd(); } catch { md = ''; }
  return { line: `<!-- text id=${short(t.id)} x=${pct(t.x, w)} y=${pct(t.y, h)} w=${pct(t.w, w)} -->`, md };
}

export interface PageOut { id: string; n: number; w: number; h: number; paper: Pattern; slide: boolean; picture: string | null; texts: { id: string; x: number; y: number; w: number; doc: DocJson }[] }
/** The file, and each piece of typed text as written, by its id. */
export function writeNotebook(title: string, pages: PageOut[]): { text: string; texts: Record<string, { line: string; md: string }> } {
  const out = [`# ${title.trim() || 'Untitled'}`, '', '<!-- An Inkove notebook. AGENTS.md says how to write on it. -->'], texts: Record<string, { line: string; md: string }> = {};
  for (const p of pages) {
    out.push('', `## Page ${p.n}`, `<!-- page id=${short(p.id)} size=${sizeName(p.w, p.h)} paper=${p.paper}${p.slide ? ' pdf' : ''} pixels=${pixelsOf(p.w, p.h)} -->`);
    if (p.picture) out.push(`![Page ${p.n}](${p.picture})`);
    for (const t of p.texts) {
      const { line, md } = textLine(t, p.w, p.h);
      out.push('', line, md);
      texts[t.id] = { line, md: tidy(md) };
    }
  }
  return { text: `${out.join('\n')}\n`, texts };
}

const MARK = /^\s*<!--\s*(page|place|text|picture|ink)\b(.*?)-->\s*$/i;
const FENCE = /^\s*(```|~~~)/, SVG_START = /<svg\b/i, SVG_END = /<\/svg\s*>/i;
function attrs(s: string) {
  const out: Record<string, string> = {};
  for (const x of s.matchAll(/([a-z]+)\s*=\s*("[^"]*"|'[^']*'|[^\s]+)|([a-z]+)/gi)) {
    if (x[1]) out[x[1].toLowerCase()] = x[2].replace(/^["']|["']$/g, ''); else out[x[3].toLowerCase()] = '';
  }
  return out;
}
const posOf = (v: string | undefined): Pos | undefined => { const x = v === undefined ? null : /^(-?\d+(?:\.\d+)?)\s*(%)?$/.exec(v.trim()); return x ? { v: Number(x[1]), pct: !!x[2] } : undefined; };
const IMAGE = /^\s*!\[([^\]]*)\]\(\s*<?([^)>\s]+)>?(?:\s+"[^"]*")?\s*\)\s*$/;

const PAGE = /^##\s+Page\s+\d+\s*$/i, PLACE = /^##\s+Place(?:\s+\d+)?\s*(?::\s*(.*?))?\s*$/i;
/** What the file of a notebook says, or of a `board`, where every place counts as a page. */
export function readNotebook(source: string, board = false): NotebookText {
  const HEADING = board ? PLACE : PAGE;
  const lines = source.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n'), pages: PagePart[] = [], before: PagePart = { texts: [], pictures: [] };
  let title: string | null = null, page = before, heading = false, name = '';
  let open: { part: TextPart; lines: string[]; line: string } | null = null, picture: Omit<PicturePart, 'src' | 'alt'> | null = null;
  // A drawing: its place, and its lines once `<svg` was there. `fence`: the line that ends the code block around it comes next.
  let ink: { at: Omit<InkPart, 'svg'>; lines: string[] | null } | null = null, fence = false;
  const drawn = (lines: string[]) => { (page.drawings ??= []).push({ ...ink!.at, svg: lines.join('\n') }); ink = null; fence = true; };
  const close = () => {
    if (!open) return;
    const md = tidy(open.lines.join('\n'));
    if (md || open.part.id) { open.part.md = md; open.part.line = open.line; page.texts.push(open.part); }
    open = null;
  };
  // A page heading without a page line after it starts a new page all the same.
  const newPage = (part: PagePart = { texts: [], pictures: [] }) => { heading = false; page = part; if (name) part.name = name; name = ''; pages.push(part); };
  for (const line of lines) {
    if (ink) {
      const got = ink.lines;
      // A drawing that never ends stops at the next page or mark, and is left out.
      if (got && !MARK.test(line) && !HEADING.test(line)) { got.push(line); if (SVG_END.test(line)) drawn(got); continue; }
      if (!got && (FENCE.test(line) || !line.trim())) continue;
      if (!got && SVG_START.test(line)) { const first = [line.slice(line.search(SVG_START))]; ink.lines = first; if (SVG_END.test(line)) drawn(first); continue; }
      ink = null;   // no drawing after all: the line is read as usual
    }
    if (fence) { if (/^\s*(```|~~~)\s*$/.test(line)) { fence = false; continue; } if (line.trim()) fence = false; }
    const m = MARK.exec(line);
    if (m) {
      close(); picture = null;
      const a = attrs(m[2]), kind = m[1].toLowerCase();
      if (kind === 'page' || kind === 'place') { newPage({ ...(a.id && { id: a.id }), ...(patternOf(a.paper) && { paper: patternOf(a.paper) }), ...(sizeOf(a.size) && { size: sizeOf(a.size) }), texts: [], pictures: [] }); continue; }
      if (heading) newPage();
      const place = { ...(posOf(a.x) && { x: posOf(a.x) }), ...(posOf(a.y) && { y: posOf(a.y) }), ...(posOf(a.w ?? a.width) && { w: posOf(a.w ?? a.width) }) };
      if (kind === 'text') open = { part: { ...(a.id && { id: a.id }), ...place, md: '', line: '' }, lines: [], line: line.trim() };
      else if (kind === 'ink') ink = { at: place, lines: null };
      else picture = place;
      continue;
    }
    const head = HEADING.exec(line);
    if (head) { close(); picture = null; heading = true; name = head[1] ?? ''; continue; }
    if (heading && line.trim()) newPage();
    if (picture) {
      const img = IMAGE.exec(line);
      if (img) { let src = img[2]; try { src = decodeURI(src); } catch { /* as written */ } page.pictures.push({ ...picture, src, alt: img[1] }); picture = null; continue; }
      if (!line.trim()) continue;
      picture = null;
    }
    if (open) { open.lines.push(line); continue; }
    // Outside typed text: the name, the pictures of pages and notes. Anything else is new text.
    if (title === null && !pages.length && /^#\s+\S/.test(line)) { title = line.replace(/^#\s+/, '').replace(/\s+#*\s*$/, '').trim(); continue; }
    if (!line.trim() || /^\s*<!--.*-->\s*$/.test(line)) continue;
    const img = IMAGE.exec(line);
    if (img && /\.(notebook|whiteboard)\//i.test(img[2])) continue;
    open = { part: { md: '', line: '' }, lines: [line], line: '' };
  }
  close();
  if (heading) newPage();
  return { title, pages, before };
}

/** Typed text from Markdown, as it is kept on a notebook page. */
export function textDoc(md: string): DocJson {
  try { return parseMarkdown(md).toJSON() as DocJson; } catch { return { type: 'doc', content: [{ type: 'paragraph', ...(md && { content: [{ type: 'text', text: md }] }) }] }; }
}
