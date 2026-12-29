// Draws paper, slides and ink onto a canvas.
import { sheetOf, type PageRec, type Paper, type PaperColor, type Pattern, type Slide, type StrokeRec } from '../data/types';
import { isFill, type Ink } from './ink';
import { fill, type Grain } from './pencil';
import { pictureBox, pictureOf, quietly } from './pictures';
import { edgeOf, isClosed } from './shapes';
import { painter } from './typed';
import { hits, type Box, type Path } from './stroke';
import { allCovered, drawTape, isPeeled, isTape, tapesOf } from './tape';

/** `strong` is for lines that divide the page, and for music staves. */
export const PAPER: Record<PaperColor, { page: string; rule: string; strong: string }> = {
  white: { page: '#ffffff', rule: '#dde3ea', strong: '#aab6c5' },
  cream: { page: '#fbf6ea', rule: '#e5dcc6', strong: '#c5b48c' },
  dark: { page: '#202124', rule: '#3b3d42', strong: '#666a72' },
};
export const EDGE = '#c9ced6';
/** How far apart the lines are: narrow, medium and wide. */
const GAPS: Record<Pattern, [number, number, number]> = { lined: [23, 28, 34], grid: [15, 19, 28], dotted: [15, 19, 28], blank: [0, 0, 0], cornell: [23, 28, 34], music: [0, 0, 0] };
/** Paper from a newer version of the app has no lines here. */
export const gapOf = ({ pattern, gap, file }: Paper) => file ? 0 : GAPS[pattern]?.[gap === 'narrow' ? 0 : gap === 'wide' ? 2 : 1] ?? 0;

/** One line of Cornell or music paper. It goes across, or down when `down` is set. */
export interface Rule { x: number; y: number; long: number; down?: true; strong?: true }
/** The lines of one sheet of Cornell or music paper. They fit any size of page. Null for papers that simply repeat. */
export function rulesOf(paper: Paper, w: number, h: number): Rule[] | null {
  const out: Rule[] = [];
  if (paper.file) return null;
  if (paper.pattern === 'cornell') {   // questions on the left, notes beside them, and a summary at the bottom
    const gap = gapOf(paper), cue = Math.round(Math.min(w * 0.4, Math.max(110, Math.min(240, w * 0.28)))), sum = Math.max(gap, Math.round(h * 0.79 / gap) * gap);
    for (let y = gap; y < h - 2; y += gap) if (y !== sum) out.push(y < sum ? { x: cue, y, long: w - cue } : { x: 0, y, long: w });
    out.push({ x: cue, y: 0, long: sum, down: true, strong: true }, { x: 0, y: sum, long: w, strong: true });
    return out;
  }
  if (paper.pattern !== 'music') return null;
  const line = 8.5, stave = line * 4, pitch = 92, side = Math.min(48, w * 0.06), n = Math.max(1, Math.floor((h - 76 - stave) / pitch) + 1), top = (h - (n - 1) * pitch - stave) / 2;
  for (let i = 0; i < n; i++) for (let k = 0; k < 5; k++) out.push({ x: side, y: top + i * pitch + k * line, long: w - 2 * side, strong: true });
  return out;
}
/** Where your own paper goes on a sheet: as large as fits, in the middle. */
export function ownBox(img: { width: number; height: number }, w: number, h: number) {
  const k = Math.min(w / img.width, h / img.height);
  return { x: (w - img.width * k) / 2, y: (h - img.height * k) / 2, w: img.width * k, h: img.height * k };
}

/** Where a page sits on a canvas: `res` canvas pixels per page unit, starting at (x, y). */
export interface Target {
  ctx: CanvasRenderingContext2D; res: number; x: number; y: number;
  /** A picture of the slides alone, with exactly the same pixels as this canvas. */
  base?: HTMLCanvasElement | null;
  /** Where the grain of a pencil is, while a shape is made on the screen instead of on a page. */
  grain?: Grain;
}
export const targetOf = (canvas: HTMLCanvasElement, res: number, base?: HTMLCanvasElement | null): Target =>
  ({ ctx: canvas.getContext('2d')!, res, x: 0, y: 0, base });

/** Dark ink would vanish on dark paper, so it is shown lighter there. The saved colour stays. */
const lightened = new Map<string, string>();
export function shownColor(color: string, paper: PaperColor) {
  if (paper !== 'dark') return color;
  let c = lightened.get(color);
  if (!c) lightened.set(color, c = lighten(color));
  return c;
}
function lighten(hex: string) {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
  if (l >= 0.68) return hex;
  const s = d ? d / (1 - Math.abs(2 * l - 1)) : 0;
  const h = !d ? 0 : max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return `hsl(${Math.round(h * 60)} ${Math.round(s * 100)}% ${s < 0.08 ? 92 : 74}%)`;
}

/** `w` and `h` are the size of the sheet, which some papers fit themselves to. Longer pages repeat it. */
export function drawPaper(t: Target, paper: Paper, box: Box, w = box.x1, h = box.y1) {
  const { ctx, res } = t, look = PAPER[paper.color], gap = gapOf(paper);
  ctx.fillStyle = look.page;
  ctx.fillRect(box.x0, box.y0, box.x1 - box.x0, box.y1 - box.y0);
  // Lines start on a whole canvas pixel, so they stay thin and even at every zoom.
  const thick = Math.max(1, Math.round(res * 0.9)) / res, snap = (v: number) => Math.round(v * res) / res;
  const own = paper.file ? pictureOf(paper.file) : null, rules = rulesOf(paper, w, h);
  if (own || rules) {
    for (let top = Math.max(0, Math.floor(box.y0 / h)) * h; top < box.y1 - 1; top += h) {   // one less: a canvas can be a pixel longer than the page
      if (own) { const b = ownBox(own, w, h); ctx.imageSmoothingQuality = 'high'; ctx.drawImage(own, b.x, top + b.y, b.w, b.h); continue; }
      for (const strong of [false, true]) {   // the lines that divide go over the others
        if (!strong && gap * res < 4) continue;
        ctx.fillStyle = strong ? look.strong : look.rule;
        for (const r of rules!) {
          const y = top + r.y;
          if (!!r.strong !== strong || y > box.y1 || (r.down ? y + r.long : y + 1) < box.y0) continue;
          if (r.down) ctx.fillRect(snap(r.x), y, thick, r.long); else ctx.fillRect(r.x, snap(y), r.long, thick);
        }
      }
    }
    return;
  }
  if (!gap || gap * res < 4) return;   // too small to see: leave the paper plain
  ctx.fillStyle = look.rule;
  const first = (v: number) => Math.max(1, Math.floor(v / gap)) * gap;
  if (paper.pattern === 'dotted') {
    const d = Math.max(1.6, 2 / res);
    for (let y = first(box.y0); y < box.y1 + gap; y += gap)
      for (let x = first(box.x0); x < box.x1 + gap; x += gap) ctx.fillRect(snap(x - d / 2), snap(y - d / 2), d, d);
    return;
  }
  for (let y = first(box.y0); y < box.y1 + gap; y += gap) ctx.fillRect(box.x0, snap(y), box.x1 - box.x0, thick);
  if (paper.pattern === 'grid')
    for (let x = first(box.x0); x < box.x1 + gap; x += gap) ctx.fillRect(snap(x), box.y0, thick, box.y1 - box.y0);
}

/** Paper, and the slide on top of it. */
export function drawSheet(t: Target, page: PageRec, box: Box) {
  drawPaper(t, page.paper, box, page.w, sheetOf(page));
  if (!page.slide) return;
  if (t.base) drawSlide(t, t.base, page.slide, box);
  const { w, h } = page.slide, thin = Math.max(1, Math.round(t.res)) / t.res;   // a line where the slide ends and the room for notes begins
  t.ctx.fillStyle = EDGE;
  if (page.w > w) t.ctx.fillRect(Math.round(w * t.res) / t.res, 0, thin, page.h);
  else if (page.h > h) t.ctx.fillRect(0, Math.round(h * t.res) / t.res, page.w, thin);
}
function drawSlide({ ctx, res, x, y }: Target, base: HTMLCanvasElement, slide: Slide, box: Box) {
  const x0 = Math.max(0, Math.round(x + Math.max(0, box.x0) * res)), x1 = Math.min(base.width, Math.round(x + Math.min(slide.w, box.x1) * res));
  const y0 = Math.max(0, Math.round(y + Math.max(0, box.y0) * res)), y1 = Math.min(base.height, Math.round(y + Math.min(slide.h, box.y1) * res));
  if (x1 <= x0 || y1 <= y0) return;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);   // pixel for pixel, so text stays sharp
  ctx.drawImage(base, x0, y0, x1 - x0, y1 - y0, x0, y0, x1 - x0, y1 - y0);
  ctx.restore();
}

/** Pictures go under everything, then what shapes are filled with, and highlighter under the ink, so writing stays crisp, and tape over it all. Otherwise strokes keep their order. */
export function layered(inks: Ink[]) {
  const rank = ({ rec }: Ink) => rec.src ? 0 : isFill(rec) ? 1 : rec.pen === 'marker' ? 2 : isTape(rec) ? 4 : 3;
  const all = inks.some(i => i.rec.fill) ? inks.flatMap(i => i.rec.fill && i.rec.size && isClosed(i.rec) ? [i.fill, i] : [i]) : inks;
  return all.some(i => rank(i) !== 3) ? [0, 1, 2, 3, 4].flatMap(r => all.filter(i => rank(i) === r)) : all;
}
/** Whether new ink can simply be put on top of what is there. Everything else has something above it. */
export const goesOnTop = (rec: StrokeRec) => rec.pen !== 'marker' && !rec.src && !rec.fill;

export function drawInk(t: Target, ink: Ink, paper: PaperColor) {
  if (ink.rec.typed) { painter.draw?.(t.ctx, ink, paper === 'dark'); return; }
  if (ink.rec.src) { drawPicture(t.ctx, ink); return; }
  if (isTape(ink.rec)) { drawTape(t.ctx, ink.rec, shownColor(ink.rec.color, paper)); return; }
  if (isFill(ink.rec)) { drawFill(t.ctx, ink.rec, paper); return; }
  if (ink.rec.pen === 'pencil') { fill(t.ctx, ink.shades(t.res), shownColor(ink.rec.color, paper), t.res, t.grain); return; }
  const { ctx } = t, marker = ink.rec.pen === 'marker';   // a pen that a newer version has is plain ink
  if (marker) markerStyle(ctx, paper);
  ctx.fillStyle = shownColor(ink.rec.color, paper);
  ctx.fill(ink.path(t.res));
  if (marker) { ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; }
}
/** How see-through a tint is. Highlighter is pale already. */
export const tintOf = (rec: StrokeRec, paper: PaperColor) => rec.pen === 'marker' ? 0.45 : paper === 'dark' ? 0.22 : 0.16;
export function fillPath(rec: StrokeRec, path: Path) {
  edgeOf(rec).forEach((p, i) => i ? path.lineTo(p.x, p.y) : path.moveTo(p.x, p.y));
  path.closePath();
}
function drawFill(ctx: CanvasRenderingContext2D, rec: StrokeRec, paper: PaperColor) {
  const tint = rec.fill === 'tint';
  ctx.save();
  if (tint) ctx.globalAlpha = tintOf(rec, paper);
  ctx.fillStyle = shownColor(tint ? rec.color : rec.fill!, paper);
  ctx.beginPath(); fillPath(rec, ctx); ctx.fill();
  ctx.restore();
}
/** A picture, or a pale box while it is still loading. */
function drawPicture(ctx: CanvasRenderingContext2D, ink: Ink) {
  const img = pictureOf(ink.rec.src!), b = pictureBox(ink.rec), w = b.x1 - b.x0, h = b.y1 - b.y0;
  const { turn } = ink.rec, cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2;
  if (turn) { ctx.save(); ctx.translate(cx, cy); ctx.rotate(turn); ctx.translate(-cx, -cy); }
  if (img) { ctx.imageSmoothingQuality = 'high'; ctx.drawImage(img, b.x0, b.y0, w, h); }
  else { ctx.fillStyle = 'rgba(128,128,128,.12)'; ctx.fillRect(b.x0, b.y0, w, h); }
  if (turn) ctx.restore();
}
function markerStyle(ctx: CanvasRenderingContext2D, paper: PaperColor) {
  if (paper === 'dark') ctx.globalAlpha = 0.35; else ctx.globalCompositeOperation = 'multiply';
}

/** Limits drawing to part of a page, on whole canvas pixels so no seams show. */
export function clipTo(t: Target, page: PageRec, box: Box | null): Box | null {
  const { ctx, res, x, y } = t, c = ctx.canvas;
  const b = box ?? { x0: 0, y0: 0, x1: page.w, y1: page.h };
  const x0 = Math.max(0, Math.round(x), Math.floor(x + b.x0 * res) - 1), x1 = Math.min(c.width, Math.round(x + page.w * res), Math.ceil(x + b.x1 * res) + 1);
  const y0 = Math.max(0, Math.round(y), Math.floor(y + b.y0 * res) - 1), y1 = Math.min(c.height, Math.round(y + page.h * res), Math.ceil(y + b.y1 * res) + 1);
  if (x1 <= x0 || y1 <= y0) return null;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.beginPath(); ctx.rect(x0, y0, x1 - x0, y1 - y0); ctx.clip();
  ctx.setTransform(res, 0, 0, res, x, y);
  return { x0: (x0 - x) / res, y0: (y0 - y) / res, x1: (x1 - x) / res, y1: (y1 - y) / res };
}

/** Repaints part of a page, or all of it when `box` is null. */
export function paint(t: Target, page: PageRec, inks: Ink[], box: Box | null = null, skip?: Set<Ink>) {
  t.ctx.save();
  const area = clipTo(t, page, box);
  if (area) {
    drawSheet(t, page, area);
    for (const ink of layered(inks.filter(i => hits(i.box, area) && !skip?.has(i)))) drawInk(t, ink, page.paper.color);
  }
  t.ctx.restore();
}

/** How much of a page its small picture shows: the first sheet, and not all of a very tall one. */
export const thumbHeight = (page: PageRec) => Math.min(sheetOf(page), page.w * 2);
/** Tape once more, over typed text, which is drawn after the ink. The canvas is set to page units. */
export function drawTapes(ctx: CanvasRenderingContext2D, inks: Ink[], paper: PaperColor) { for (const i of tapesOf(inks)) if (!isPeeled(i.rec)) drawTape(ctx, i.rec, shownColor(i.rec.color, paper)); }
/** A small picture of a page, `width` CSS pixels wide. */
export function drawThumb(canvas: HTMLCanvasElement, page: PageRec, inks: Ink[], width: number, picture?: ImageBitmap | null, typed?: ((ctx: CanvasRenderingContext2D) => void) | null) {
  const dpr = Math.min(2, devicePixelRatio || 1), res = width * dpr / page.w;
  let base: HTMLCanvasElement | null = null;
  if (page.slide && picture) {
    base = document.createElement('canvas');
    base.width = Math.round(page.slide.w * res); base.height = Math.round(page.slide.h * res);
    const ctx = base.getContext('2d')!;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(picture, 0, 0, base.width, base.height);
  }
  canvas.width = Math.round(page.w * res); canvas.height = Math.round(thumbHeight(page) * res);
  const t = targetOf(canvas, res, base);
  quietly(() => allCovered(() => {
    paint(t, page, inks);
    if (!typed) return;
    t.ctx.setTransform(res, 0, 0, res, 0, 0); typed(t.ctx);
    drawTapes(t.ctx, inks, page.paper.color);
  }));
  if (base) base.width = base.height = 0;
}
