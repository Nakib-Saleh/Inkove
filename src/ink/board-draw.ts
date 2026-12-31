// Draws a whiteboard: its paper, whose dots adapt to the zoom, and very much ink from far away.
import type { Paper, PaperColor } from '../data/types';
import { drawInk, gapOf, layered, PAPER, shownColor, type Target } from './draw';
import { isFill, linesOf, type Ink } from './ink';
import { pictureBox } from './pictures';
import { isShape } from './shapes';
import { hits, type Box } from './stroke';
import { isTape } from './tape';

const TIGHT = 9, LOOSE = 14;        // dots closer than this many points on the screen are gone, and this far apart they are there as a whole
const THIN = 1.4, LEAST = 0.75;     // canvas pixels: a line thinner than this is drawn without its shape, but never thinner than that
const AT_ONCE = 24, POINTS = 2600;  // strokes in one step, and points of thin ones

/** How far apart the dots are at this zoom, in page units, and how much of the finest ones is left. Four times as far apart, they are always there as a whole. */
export function dotsAt(gap: number, s: number) {
  let wide = gap;
  while (wide * s < TIGHT) wide *= 4;
  return { gap: wide, some: Math.min(1, (wide * s - TIGHT) / (LOOSE - TIGHT)) };
}

/** Paper without edges. `s` is the zoom that the dots adapt to. The canvas is set to page units. */
export function drawGround({ ctx, res }: Target, paper: Paper, box: Box, s: number) {
  const look = PAPER[paper.color], gap = gapOf(paper), { pattern } = paper;
  ctx.fillStyle = look.page;
  ctx.fillRect(box.x0, box.y0, box.x1 - box.x0, box.y1 - box.y0);
  if (!gap || (pattern !== 'dotted' && pattern !== 'grid')) return;
  const fine = dotsAt(gap, s), snap = (v: number) => Math.round(v * res) / res, thick = Math.max(1, Math.round(res * 0.9)) / res;
  ctx.fillStyle = look.rule;
  for (const [wide, some] of [[fine.gap, fine.some], [fine.gap * 4, 1]]) {
    if (some <= 0 || (wide > fine.gap && fine.some === 1)) continue;   // the wide ones are among the fine ones
    ctx.globalAlpha = some;
    const nx = Math.floor(box.x0 / wide), ny = Math.floor(box.y0 / wide), mx = Math.ceil(box.x1 / wide), my = Math.ceil(box.y1 / wide);
    if (pattern === 'dotted') {
      const d = Math.max(1.6, 2 / res);
      dots(ctx, look.rule, Array.from({ length: mx - nx + 1 }, (_, i) => snap((nx + i) * wide - d / 2)), Array.from({ length: my - ny + 1 }, (_, i) => snap((ny + i) * wide - d / 2)), d);
    } else {
      for (let y = ny; y <= my; y++) ctx.fillRect(box.x0, snap(y * wide), box.x1 - box.x0, thick);
      for (let x = nx; x <= mx; x++) ctx.fillRect(snap(x * wide), box.y0, thick, box.y1 - box.y0);
    }
  }
  ctx.globalAlpha = 1;
}

let strip: HTMLCanvasElement | null = null;
/** Dots in rows and columns. One row is drawn, and then copied: a screen full of small dots is thousands of them, and while you zoom they change in every frame. */
function dots(ctx: CanvasRenderingContext2D, color: string, xs: number[], ys: number[], d: number) {
  if (xs.length * ys.length < 200) { for (const y of ys) for (const x of xs) ctx.fillRect(x, y, d, d); return; }
  const at = ctx.getTransform(), w = ctx.canvas.width, h = Math.ceil(d * at.a) + 1;
  strip ??= document.createElement('canvas');
  if (strip.width < w || strip.height < h) { strip.width = Math.max(w, strip.width); strip.height = Math.max(h, 8, strip.height); }
  const row = strip.getContext('2d')!;
  row.setTransform(1, 0, 0, 1, 0, 0); row.clearRect(0, 0, strip.width, strip.height);
  row.fillStyle = color;
  for (const x of xs) row.fillRect(Math.round(x * at.a + at.e), 0, d * at.a, d * at.a);
  ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0);
  for (const y of ys) ctx.drawImage(strip, 0, 0, w, h, 0, Math.round(y * at.a + at.f), w, h);
  ctx.restore();
}

/** Whether so little of this line is seen that a thin line without its shape is enough. */
const isThin = ({ rec }: Ink, res: number) => !rec.src && rec.pen !== 'tape' && rec.size > 0 && rec.size * res < THIN;
/** Draws thin lines, all of one colour and thickness together, and leaves out points that would be in the same pixel. */
function drawThin({ ctx, res }: Target, inks: Ink[], paper: PaperColor) {
  const looks = new Map<string, Ink[]>(), near = (0.8 / res) ** 2;
  for (const i of inks) {
    const key = `${i.rec.pen === 'marker'} ${i.rec.color} ${Math.round(i.rec.size * 2)}`, same = looks.get(key);
    if (same) same.push(i); else looks.set(key, [i]);
  }
  ctx.save();
  ctx.lineCap = ctx.lineJoin = 'round';
  for (const same of looks.values()) {
    const { rec } = same[0], marker = rec.pen === 'marker';
    ctx.beginPath();
    for (const ink of same) {
      if (isShape(ink.rec)) { for (const line of linesOf(ink.rec)) line.forEach((p, i) => { if (i) ctx.lineTo(p.x, p.y); else ctx.moveTo(p.x, p.y); }); continue; }
      const { pts } = ink.rec, end = pts.length - 3;
      let x = pts[0], y = pts[1];
      ctx.moveTo(x, y);
      for (let i = 3; i <= end; i += 3) {
        const dx = pts[i] - x, dy = pts[i + 1] - y;
        if (dx * dx + dy * dy < near && i < end) continue;
        x = pts[i]; y = pts[i + 1];
        ctx.lineTo(x, y);
      }
      if (!end) ctx.lineTo(x + 0.01 / res, y);   // a dot
    }
    ctx.globalAlpha = marker && paper === 'dark' ? 0.35 : 1;
    ctx.globalCompositeOperation = marker && paper !== 'dark' ? 'multiply' : 'source-over';
    ctx.strokeStyle = shownColor(rec.color, paper);
    ctx.lineWidth = Math.max(rec.size, LEAST / res);
    ctx.stroke();
  }
  ctx.restore();
}

/** The steps that draw what a slide or a card on the board shows, inside `area` of the board, and the colour of the paper of a slide. Null for one that isn't known here: then its picture is drawn. */
export type Shows = (t: Target, ink: Ink, area?: Box) => { steps: (() => void)[]; paper?: PaperColor } | null;
/** Whether ink has other colours on this paper, as it would be hard to see otherwise. */
export const isOther = (a: PaperColor, b: PaperColor) => (a === 'dark') !== (b === 'dark');
/** Drawing these strokes, in small steps. The canvas has to be set to page units for each of them. */
export function inkSteps(t: Target, inks: Ink[], paper: PaperColor, shows?: Shows, area?: Box): (() => void)[] {
  const out: (() => void)[] = [], others: [Box, PaperColor][] = [], whole = (list: Ink[]) => {
    let some: Ink[] = [];
    const add = () => { const mine = some; some = []; if (mine.length) out.push(() => { for (const ink of mine) drawInk(t, ink, paper); }); };
    for (const ink of list) {
      const own = ink.rec.show && shows?.(t, ink, area);
      if (own) { add(); out.push(...own.steps); if (own.paper && isOther(own.paper, paper)) others.push([pictureBox(ink.rec), own.paper]); } else if (some.push(ink) === AT_ONCE) add();
    }
    add();
  };
  const all = layered(inks), tape = all.filter(i => isTape(i.rec));
  /** What lies over a slide has the colours for its paper there: a dark board has light ink, which can't be seen on a white slide. */
  const again = () => {
    for (const [box, color] of others) {
      const some = all.filter(i => !i.rec.src && i.rec.pen !== 'marker' && !isTape(i.rec) && !isFill(i.rec) && hits(i.box, box)), pale = some.filter(i => isThin(i, t.res)), rest = some.filter(i => !isThin(i, t.res));
      const within = (draw: () => void) => out.push(() => { t.ctx.save(); t.ctx.beginPath(); t.ctx.rect(box.x0, box.y0, box.x1 - box.x0, box.y1 - box.y0); t.ctx.clip(); draw(); t.ctx.restore(); });
      if (pale.length) within(() => drawThin(t, pale, color));
      for (let i = 0; i < rest.length; i += AT_ONCE) within(() => { for (const ink of rest.slice(i, i + AT_ONCE)) drawInk(t, ink, color); });
    }
  };
  if (!all.some(i => isThin(i, t.res))) { whole(tape.length ? all.filter(i => !isTape(i.rec)) : all); again(); whole(tape); return out; }
  const thin = (list: Ink[]) => {
    for (let i = 0; i < list.length;) {
      const from = i;
      for (let n = 0; i < list.length && n < POINTS; i++) n += Math.min(400, list[i].rec.pts.length / 3) + 8;
      const to = i;
      out.push(() => drawThin(t, list.slice(from, to), paper));
    }
  };
  // The same order as close by: what lies under the ink, thin lines, thicker ones, and tape over it all.
  const under: Ink[] = [], pale: Ink[] = [], lines: Ink[] = [], over: Ink[] = [];
  for (const i of all) if (!isTape(i.rec)) (isThin(i, t.res) ? i.rec.pen === 'marker' ? pale : lines : i.rec.src || i.rec.pen === 'marker' || !i.rec.size ? under : over).push(i);
  whole(under); thin(pale); thin(lines); whole(over); again(); whole(tape);
  return out;
}

/** Limits drawing to part of a board, on whole canvas pixels so that no seams show, and sets the canvas to page units. */
export function clipBoard({ ctx, res, x, y }: Target, b: Box): Box | null {
  const x0 = Math.max(0, Math.floor(x + b.x0 * res) - 1), x1 = Math.min(ctx.canvas.width, Math.ceil(x + b.x1 * res) + 1), y0 = Math.max(0, Math.floor(y + b.y0 * res) - 1), y1 = Math.min(ctx.canvas.height, Math.ceil(y + b.y1 * res) + 1);
  if (x1 <= x0 || y1 <= y0) return null;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.beginPath(); ctx.rect(x0, y0, x1 - x0, y1 - y0); ctx.clip();
  ctx.setTransform(res, 0, 0, res, x, y);
  return { x0: (x0 - x) / res, y0: (y0 - y) / res, x1: (x1 - x) / res, y1: (y1 - y) / res };
}
/** Draws a part of a board again at once, from what lies there. Without `ground` the paper stays see-through. */
export function paintBoard(t: Target, box: Box, near: Ink[], paper: Paper, ground: number | null, shows?: Shows) {
  const { ctx } = t;
  ctx.save();
  const area = clipBoard(t, box);
  if (area) {
    if (ground === null) ctx.clearRect(area.x0, area.y0, area.x1 - area.x0, area.y1 - area.y0); else drawGround(t, paper, area, ground);
    for (const step of inkSteps(t, near.filter(i => hits(i.box, area)), paper.color, shows, area)) step();
  }
  ctx.restore();
}

/** A picture of a whole board, coarse and without its paper. */
export interface FarPicture { canvas: HTMLCanvasElement; area: Box; res: number }
/** An empty picture with room for all of this, and some more around it. */
export function farPicture(content: Box, most = 2.6e6, longest = 2800, around = 0.2): FarPicture {
  const pad = Math.max(around ? 300 : 12, Math.min(500, Math.max(content.x1 - content.x0, content.y1 - content.y0) * around)), area = { x0: content.x0 - pad, y0: content.y0 - pad, x1: content.x1 + pad, y1: content.y1 + pad };
  const w = area.x1 - area.x0, h = area.y1 - area.y0, res = Math.min(1, Math.sqrt(most / (w * h)), longest / Math.max(w, h)), canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.ceil(w * res)); canvas.height = Math.max(1, Math.ceil(h * res));
  return { canvas, area, res };
}
/** One for each of these parts of a board, together not much bigger than one. So groups that are very far apart are still sharp. */
export function farPictures(parts: Box[], most = 2.6e6): FarPicture[] {
  const size = (b: Box) => (b.x1 - b.x0 + 600) * (b.y1 - b.y0 + 600), all = parts.reduce((n, b) => n + size(b), 0);
  return parts.map(b => farPicture(b, Math.max(parts.length < 9 ? 2e5 : 0, most * size(b) / all)));
}
export const farTarget = ({ canvas, area, res }: FarPicture): Target => ({ ctx: canvas.getContext('2d')!, res, x: -area.x0 * res, y: -area.y0 * res });
