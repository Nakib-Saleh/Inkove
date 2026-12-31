// Draws the typed text of a notebook page on a canvas: for small pictures of pages, the PDF, and
// anything else that shows a page without its real text.
//
// The text is laid out once out of sight, exactly as it is on the page. What is there (lines of
// letters, bullets, ticks, lines, parts of formulas) is noted in page units, so that it can then
// be drawn at any size, sharply and without laying it out again.
import { boxesOf, database } from '../data/db';
import { getItem } from '../data/library';
import { linksOf } from '../data/links';
import type { DocJson, PageRec } from '../data/types';
import type { Ink } from '../ink/ink';
import { boxOf, painter, typedInk } from '../ink/typed';
import type { PageText } from '../pdf/text';
import { boxEl, look, renderBox } from './box-dom';

type Draw = (ctx: CanvasRenderingContext2D) => void;
export interface Drawing {
  w: number; h: number;
  /** Draws the text with the corner of its box at (0, 0), in the units the canvas is set to. */
  draw: Draw;
  /** Its words and where they are, measured from the corner of the box: for finding them, and for selecting them in a PDF. */
  words: PageText;
}

const known = new WeakMap<DocJson, { key: string; drawing: Drawing }>();
const host = () => { const el = document.createElement('div'); el.className = 'typing-out'; el.ariaHidden = 'true'; document.body.append(el); return el; };
const links = new WeakMap<DocJson, string[]>();
/** The names that its links show now. */
function names(doc: DocJson) {
  let ids = links.get(doc);
  if (!ids) links.set(doc, ids = linksOf(doc));
  return ids.map(id => { const i = getItem(id); return i ? `${i.title}${i.trashed ? '-' : ''}` : ''; }).join('|');
}
const keyFor = (ink: Ink, { paper }: PageRec) => `${Math.round(boxOf(ink).w * 10)} ${paper.color} ${paper.pattern} ${paper.gap ?? ''} ${names(ink.rec.typed!.doc)}`;
const has = (ink: Ink, page: PageRec) => { const k = known.get(ink.rec.typed!.doc); return k?.key === keyFor(ink, page) ? k.drawing : null; };

/** What to draw for these boxes of a page. They are laid out together, which is quick for a whole page. */
export async function drawingsOf(page: PageRec, inks: Ink[]): Promise<Drawing[]> {
  const ready = inks.map(i => has(i, page));
  if (ready.every(d => !!d)) return ready;
  const out = host();
  try {
    const els = lay(out, page, inks);
    void out.offsetHeight;   // the letters of formulas are only loaded once something uses them
    await document.fonts.ready;
    return inks.map((ink, i) => note(ink, page, els[i]));
  } finally { out.remove(); }
}
function lay(out: HTMLElement, page: PageRec, inks: Ink[]) {
  const sheet = document.createElement('div');
  look(sheet, page);
  out.append(sheet);
  return inks.map(ink => { const el = boxEl(0, 0, boxOf(ink).w); el.append(renderBox(ink.rec.typed!)); sheet.append(el); return el; });
}
function note(ink: Ink, page: PageRec, el: HTMLElement) {
  const drawing = has(ink, page) ?? read(el);
  known.set(ink.rec.typed!.doc, { key: keyFor(ink, page), drawing });
  return drawing;
}
/** The same, right away. Only for text that is on the screen already, so that its letters are there. */
export function drawingNow(page: PageRec, ink: Ink): Drawing {
  const ready = has(ink, page);
  if (ready) return ready;
  const out = host();
  try { return note(ink, page, lay(out, page, [ink])[0]); } finally { out.remove(); }
}
/** Something that draws all the typed text of a page, on a canvas that is set to page units. It goes over the ink, and `drawTapes` in ink/draw.ts over that. A whiteboard is `endless`: nothing on it is outside the page. */
export async function pagePainter(page: PageRec, inks: Ink[], endless = false): Promise<Draw> {
  const all = await drawingsOf(page, inks);
  return ctx => {
    ctx.save();
    if (!endless) { ctx.beginPath(); ctx.rect(0, 0, page.w, page.h); ctx.clip(); }
    all.forEach((d, i) => { const { x, y } = boxOf(inks[i]); ctx.save(); ctx.translate(x, y); d.draw(ctx); ctx.restore(); });
    ctx.restore();
  };
}
/** The typed text of a page that isn't open, from what is saved: draws it on a canvas that is set to page units. Null when there is none. */
export async function savedText(id: string): Promise<{ page: PageRec; draw: Draw } | null> {
  const page = await (await database()).get('pages', id), boxes = page ? await boxesOf(id) : [];
  return page && boxes.length ? { page, draw: await pagePainter(page, boxes.map(typedInk)) } : null;
}
const PLAIN: PageRec = { id: '', notebook: '', order: 0, w: 794, h: 1123, paper: { pattern: 'blank', color: 'white' } };
// For text that is being dragged with the lasso.
painter.draw = (ctx, ink, dark) => {
  const { x, y } = boxOf(ink), page = painter.pageOf?.(ink) ?? PLAIN, color = dark ? 'dark' : page.paper.color === 'dark' ? 'white' : page.paper.color;
  ctx.save(); ctx.translate(x, y); drawingNow({ ...page, paper: { ...page.paper, color } }, ink).draw(ctx); ctx.restore();
};

/* ---------- noting what is there ---------- */
const clear = /^(transparent|rgba\(\d+, \d+, \d+, 0\))$/, px = (v: string) => parseFloat(v) || 0;
const spaced = 'letterSpacing' in CanvasRenderingContext2D.prototype;
let ruler: CanvasRenderingContext2D | null = null;
const rises = new Map<string, number>();
/** How far the letters of a font reach above the line they stand on. */
function rise(font: string) {
  let r = rises.get(font);
  if (r === undefined) { ruler ??= document.createElement('canvas').getContext('2d')!; ruler.font = font; rises.set(font, r = ruler.measureText('x').fontBoundingBoxAscent); }
  return r;
}
interface Stripe { color: string; through: boolean }
interface Rim { left: number; right: number; top: number; bottom: number }

function read(root: HTMLElement): Drawing {
  const o = root.getBoundingClientRect(), ops: Draw[] = [], runs: PageText['runs'] = [], bases: number[] = [];
  let text = '';
  const fill = (color: string, x: number, y: number, w: number, h: number, r = 0) => ops.push(c => {
    c.fillStyle = color;
    if (r) { c.beginPath(); c.roundRect(x, y, w, h, Math.min(r, w / 2, h / 2)); c.fill(); } else c.fillRect(x, y, w, h);
  });
  const edge = (color: string, x: number, y: number, w: number, h: number, r: number, wide: number) => ops.push(c => { c.strokeStyle = color; c.lineWidth = wide; c.beginPath(); c.roundRect(x + wide / 2, y + wide / 2, w - wide, h - wide, r); c.stroke(); });

  const letters = (node: Text, cs: CSSStyleDeclaration, stripes: Stripe[]) => {
    const all = node.data, range = document.createRange();
    if (!/\S/.test(all)) { if (all && text && !/\s$/.test(text)) text += ' '; return; }
    range.selectNodeContents(node);
    const parts = [...range.getClientRects()].filter(r => r.width > 0);
    if (!parts.length) return;
    const font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`, up = rise(font), size = px(cs.fontSize), { color, letterSpacing } = cs;
    const add = (from: number, to: number, r: Rim, ends: number[]) => {
      const said = all.slice(from, to), x = r.left - o.left, y = r.top - o.top + up, w = r.right - r.left;
      if (!said.trim()) return;
      if (!clear.test(color)) {
        const shown = said.replace(/\s/g, ' ');
        ops.push(c => {
          c.font = font; c.fillStyle = color;
          if (spaced) c.letterSpacing = letterSpacing === 'normal' ? '0px' : letterSpacing;
          c.fillText(shown, x, y, w + 0.5);
          for (const s of stripes) { c.fillStyle = s.color; c.fillRect(x, s.through ? y - size * 0.29 : y + size * 0.16, w, Math.max(0.8, size / 17)); }
        });
      }
      bases.push(y);
      runs.push({ from: text.length, to: text.length + said.length, box: { x0: x, y0: r.top - o.top, x1: x + w, y1: r.bottom - o.top }, ends });
      text += said;
    };
    // Letter by letter, to know where every line begins, and where a word is that is searched for.
    let from = 0, line: Rim | null = null, ends: number[] = [];
    for (let i = 0; i < all.length; i++) {
      range.setStart(node, i); range.setEnd(node, i + 1);
      const r = range.getClientRects()[0];
      if (r?.width) {
        if (line && r.top - line.top > 1) { add(from, i, line, ends); from = i; line = null; ends = []; }
        if (line) { line.left = Math.min(line.left, r.left); line.right = Math.max(line.right, r.right); } else line = { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
      }
      ends.push((line?.right ?? parts[0].left) - o.left);
    }
    if (line) add(from, all.length, line, ends);
  };

  const picture = (el: SVGSVGElement, cs: CSSStyleDeclaration) => {   // roots, wide brackets and arrows of formulas, and the tick
    const r = el.getBoundingClientRect(), box = el.viewBox.baseVal, how = el.getAttribute('preserveAspectRatio') ?? 'xMidYMid', clip = el.parentElement!.getBoundingClientRect();
    if (cs.visibility === 'hidden' || !r.width || !r.height) return;
    const vw = box?.width || r.width, vh = box?.height || r.height;
    let kx = r.width / vw, ky = r.height / vh;
    if (how !== 'none') kx = ky = how.includes('slice') ? Math.max(kx, ky) : Math.min(kx, ky);
    const room = (axis: RegExp, all: number, used: number) => { const at = axis.exec(how)?.[1]; return at === 'Mid' ? (all - used) / 2 : at === 'Max' ? all - used : 0; };
    const x = r.left - o.left + room(/x(M\w\w)/, r.width, vw * kx), y = r.top - o.top + room(/Y(M\w\w)/, r.height, vh * ky);
    const shapes = [...el.querySelectorAll('path, line')].map(p => {
      const s = getComputedStyle(p), line = !(p instanceof SVGPathElement), path = new Path2D(line ? undefined : p.getAttribute('d') ?? '');
      const at = (name: string, all: number) => { const v = p.getAttribute(name) ?? '0'; return v.endsWith('%') ? px(v) / 100 * all : px(v); };
      if (line) { path.moveTo(at('x1', vw), at('y1', vh)); path.lineTo(at('x2', vw), at('y2', vh)); }
      return { path, fill: line || s.fill === 'none' ? '' : s.fill, stroke: s.stroke === 'none' ? '' : s.stroke, wide: px(s.strokeWidth), cap: s.strokeLinecap as CanvasLineCap, join: s.strokeLinejoin as CanvasLineJoin };
    });
    ops.push(c => {
      c.save(); c.beginPath(); c.rect(clip.left - o.left, clip.top - o.top - 0.5, clip.width, clip.height + 1); c.clip();
      c.translate(x, y); c.scale(kx, ky); c.translate(-(box?.x ?? 0), -(box?.y ?? 0));
      for (const s of shapes) {
        if (s.fill) { c.fillStyle = s.fill; c.fill(s.path); }
        if (s.stroke) { c.strokeStyle = s.stroke; c.lineWidth = s.wide; c.lineCap = s.cap; c.lineJoin = s.join; c.stroke(s.path); }
      }
      c.restore();
    });
  };

  /** The dot or the number in front of a line of a list. The browser makes it, so it can't be read and is drawn anew. */
  const marker = (li: HTMLElement, cs: CSSStyleDeclaration, y: number) => {
    const list = li.parentElement!, x = li.getBoundingClientRect().left - o.left, size = px(cs.fontSize), color = cs.getPropertyValue('--soft') || cs.color, kind = cs.listStyleType;
    if (list instanceof HTMLOListElement) {
      const said = `${list.start + [...list.children].indexOf(li)}.`, font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      ops.push(c => { c.font = font; c.fillStyle = color; if (spaced) c.letterSpacing = '0px'; c.textAlign = 'right'; c.fillText(said, x - size * 0.28, y); c.textAlign = 'left'; });
      return;
    }
    const r = size * 0.19, cx = x - size * 0.48 - r, cy = y - size * 0.33;
    ops.push(c => {
      c.beginPath(); c.fillStyle = c.strokeStyle = color; c.lineWidth = 1;
      if (kind === 'square') { c.fillRect(cx - r, cy - r, r * 2, r * 2); return; }
      c.arc(cx, cy, kind === 'circle' ? r - 0.5 : r, 0, Math.PI * 2);
      if (kind === 'circle') c.stroke(); else c.fill();
    });
  };

  /** The sign in front of a link inside Inkove, which the style sheet draws. */
  const icon = (el: HTMLElement) => {
    const cs = getComputedStyle(el, '::before'), r = el.getClientRects()[0], w = px(cs.width), svg = /^url\("data:image\/svg\+xml,(.*)"\)$/.exec(cs.getPropertyValue('--sign').trim())?.[1];
    if (!r || !w || !svg) return;
    const x = r.left - o.left + px(cs.marginLeft), y = r.top - o.top + (r.height - w) / 2, color = cs.backgroundColor, path = new Path2D();
    for (const p of new DOMParser().parseFromString(decodeURIComponent(svg.replaceAll('\\"', '"')), 'image/svg+xml').querySelectorAll('path, rect')) {
      const at = (name: string) => px(p.getAttribute(name) ?? '0');
      if (p.localName === 'path') path.addPath(new Path2D(p.getAttribute('d') ?? '')); else path.roundRect(at('x'), at('y'), at('width'), at('height'), at('rx'));
    }
    ops.push(c => { c.save(); c.translate(x, y); c.scale(w / 24, w / 24); c.strokeStyle = color; c.lineWidth = 1.9; c.lineCap = c.lineJoin = 'round'; c.stroke(path); c.restore(); });
  };

  const walk = (el: Element, stripes: Stripe[]) => {
    const cs = getComputedStyle(el);
    if (cs.display === 'none') return;
    if (el instanceof SVGSVGElement) { picture(el, cs); return; }
    if (!(el instanceof HTMLElement)) return;
    const seen = cs.visibility !== 'hidden', x0 = (r: DOMRect) => r.left - o.left, y0 = (r: DOMRect) => r.top - o.top;
    if (el.classList.contains('check')) {   // the style sheet draws the box
      const r = el.getBoundingClientRect(), x = x0(r) + 1, y = y0(r) + (r.height - 17) / 2, box = getComputedStyle(el, '::before');
      if (el.ariaChecked === 'true') fill(box.backgroundColor, x, y, 17, 17, 4); else edge(box.borderTopColor, x, y, 17, 17, 3.4, 1.5);
    } else if (seen) {
      const back = clear.test(cs.backgroundColor) ? '' : cs.backgroundColor, line = cs.textDecorationLine, sides = (['Top', 'Right', 'Bottom', 'Left'] as const).filter(s => px(cs[`border${s}Width`]) && cs[`border${s}Style`] !== 'none' && !clear.test(cs[`border${s}Color`]));
      if (line && line !== 'none') stripes = [...stripes, { color: cs.textDecorationColor, through: line.includes('through') }];
      if (back || sides.length) for (const r of el.getClientRects()) {
        const x = x0(r), y = y0(r), { width: w, height: h } = r;
        if (back && el.tagName === 'HR') fill(back, x, y + (h - 1) / 2, w, 1); else if (back) fill(back, x, y, w, h, px(cs.borderTopLeftRadius));
        for (const s of sides) {
          const thick = px(cs[`border${s}Width`]), color = cs[`border${s}Color`], along = s === 'Top' || s === 'Bottom';
          fill(color, s === 'Right' ? x + w - thick : x, s === 'Bottom' ? y + h - thick : y, along ? w : thick, along ? thick : h);
        }
      }
      if (el.matches('.code, .raw')) { const r = el.getBoundingClientRect(); edge(cs.getPropertyValue('--line'), x0(r), y0(r), r.width, r.height, 9.5, 1); }
    }
    if (el.classList.contains('ref-text')) return;   // the old name of a link, which nobody sees
    if (el.classList.contains('ref')) icon(el);
    const before = bases.length;
    for (const n of el.childNodes) if (n instanceof Element) walk(n, stripes); else if (n instanceof Text && seen) letters(n, cs, stripes);
    if (el.tagName === 'LI' && cs.listStyleType !== 'none') marker(el, cs, bases[before] ?? y0(el.getBoundingClientRect()) + 21);
    if (/^(block|list-item|flex|table)/.test(cs.display) && text && !text.endsWith('\n')) text += '\n';
  };
  walk(root, []);
  return { w: o.width, h: o.height, words: { text, runs }, draw: ctx => { ctx.save(); ctx.textBaseline = 'alphabetic'; for (const op of ops) op(ctx); ctx.restore(); } };
}
