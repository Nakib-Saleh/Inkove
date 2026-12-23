// Draws paper, slides and ink onto a canvas.
import type { PageRec, Paper, PaperColor, Pattern, Slide, StrokeRec } from '../data/types';
import { isFill, type Ink } from './ink';
import { pictureBox, pictureOf } from './pictures';
import { edgeOf, isClosed } from './shapes';
import { hits, type Box, type Path } from './stroke';

export const PAPER: Record<PaperColor, { page: string; rule: string }> = {
  white: { page: '#ffffff', rule: '#dde3ea' },
  cream: { page: '#fbf6ea', rule: '#e5dcc6' },
  dark: { page: '#202124', rule: '#3b3d42' },
};
export const EDGE = '#c9ced6';
export const RULE_GAP: Record<Pattern, number> = { lined: 28, grid: 19, dotted: 19, blank: 0, cornell: 28, music: 0 };

/** Where a page sits on a canvas: `res` canvas pixels per page unit, starting at (x, y). */
export interface Target {
  ctx: CanvasRenderingContext2D; res: number; x: number; y: number;
  /** A picture of the slides alone, with exactly the same pixels as this canvas. */
  base?: HTMLCanvasElement | null;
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

export function drawPaper(t: Target, paper: Paper, box: Box) {
  const { ctx, res } = t, look = PAPER[paper.color], gap = RULE_GAP[paper.pattern];
  ctx.fillStyle = look.page;
  ctx.fillRect(box.x0, box.y0, box.x1 - box.x0, box.y1 - box.y0);
  if (!gap || gap * res < 4) return;   // too small to see: leave the paper plain
  ctx.fillStyle = look.rule;
  // Lines start on a whole canvas pixel, so they stay thin and even at every zoom.
  const thick = Math.max(1, Math.round(res * 0.9)) / res, snap = (v: number) => Math.round(v * res) / res;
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
  drawPaper(t, page.paper, box);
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

/** Pictures go under everything, then what shapes are filled with, and highlighter under the ink, so writing stays crisp. Otherwise strokes keep their order. */
export function layered(inks: Ink[]) {
  const rank = ({ rec }: Ink) => rec.src ? 0 : isFill(rec) ? 1 : rec.pen === 'marker' ? 2 : 3;
  const all = inks.some(i => i.rec.fill) ? inks.flatMap(i => i.rec.fill && i.rec.size && isClosed(i.rec) ? [i.fill, i] : [i]) : inks;
  return all.some(i => rank(i) < 3) ? [0, 1, 2, 3].flatMap(r => all.filter(i => rank(i) === r)) : all;
}
/** Whether new ink can simply be put on top of what is there. Everything else has something above it. */
export const goesOnTop = (rec: StrokeRec) => rec.pen !== 'marker' && !rec.src && !rec.fill;

export function drawInk(t: Target, ink: Ink, paper: PaperColor) {
  if (ink.rec.src) { drawPicture(t.ctx, ink); return; }
  if (isFill(ink.rec)) { drawFill(t.ctx, ink.rec, paper); return; }
  const { ctx } = t, marker = ink.rec.pen === 'marker';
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

/** A small picture of a page, `width` CSS pixels wide. */
export function drawThumb(canvas: HTMLCanvasElement, page: PageRec, inks: Ink[], width: number, picture?: ImageBitmap | null) {
  const dpr = Math.min(2, devicePixelRatio || 1), res = width * dpr / page.w;
  let base: HTMLCanvasElement | null = null;
  if (page.slide && picture) {
    base = document.createElement('canvas');
    base.width = Math.round(page.slide.w * res); base.height = Math.round(page.slide.h * res);
    const ctx = base.getContext('2d')!;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(picture, 0, 0, base.width, base.height);
  }
  canvas.width = Math.round(page.w * res); canvas.height = Math.round(page.h * res);
  paint(targetOf(canvas, res, base), page, inks);
  if (base) base.width = base.height = 0;
}
