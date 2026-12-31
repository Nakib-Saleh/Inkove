// Chosen handwriting: the frame around it with its handles, and what dragging them does. Used on notebook pages and typed pages.
import type { StrokeRec } from '../data/types';
import { inside, pickAt, type Ink } from './ink';
import { isBox, isClosed, isShape, tiltOf, type Point } from './shapes';
import { hits, type Box } from './stroke';
import { tools } from './tools';

export interface Rect { x: number; y: number; w: number; h: number }
/** A number is a corner of a shape. */
export type Part = 'move' | 'resize' | 'turn' | number;
/** Moved, made bigger by `k` and turned by `a`. */
export interface Change { dx: number; dy: number; k: number; a: number }

/** Around a single shape there is more room, so that its corners and the handles of the frame are apart. */
export const roomFor = (recs: StrokeRec[]) => handled(recs) ? 22 : 6;
/** The shape whose corners can be dragged: when it is the only thing chosen. */
export const handled = (recs: StrokeRec[]) => recs.length === 1 && isShape(recs[0]) ? recs[0] : null;

export function makeFrame(el: HTMLElement) {
  el.className = 'selection'; el.hidden = true;
  const turn = document.createElement('b');
  el.append(document.createElement('i'), turn);
}
/** Puts a dot on every corner. The places are measured from the corner of the frame. */
export function showCorners(el: HTMLElement, at: Point[]) {
  const dots = [...el.querySelectorAll('u')];
  while (dots.length > at.length) dots.pop()!.remove();
  while (dots.length < at.length) { const dot = document.createElement('u'); el.append(dot); dots.push(dot); }
  at.forEach((p, i) => { dots[i].style.transform = `translate(${p.x}px, ${p.y}px)`; });
}
/** What a touch at `p` takes hold of. The nearest handle wins, and a small frame keeps a middle to move it by. */
export function partAt(p: Point, r: Rect, corners: Point[]): Part | null {
  const within = p.x > r.x && p.x < r.x + r.w && p.y > r.y && p.y < r.y + r.h, reach = within ? Math.min(24, Math.min(r.w, r.h) * 0.4) : 24;
  let best: Part | null = null, near = Infinity;
  const look = (part: Part, x: number, y: number, most: number) => { const d = Math.hypot(p.x - x, p.y - y); if (d < most && d < near) { near = d; best = part; } };
  look('resize', r.x + r.w, r.y + r.h, reach); look('turn', r.x, r.y + r.h, reach);
  corners.forEach((c, i) => look(i, c.x, c.y, corners.length === 2 ? 24 : Math.max(11, Math.min(22, Math.min(r.w, r.h) * 0.3))));
  return best ?? (p.x > r.x - 8 && p.x < r.x + r.w + 8 && p.y > r.y - 8 && p.y < r.y + r.h + 8 ? 'move' : null);
}
/** What dragging a part of the frame from `start` does. `recs` are the strokes in it. */
export function dragOf(part: Part, start: Point, r: Rect, recs: StrokeRec[]): (p: Point) => Change {
  const cx = r.x + r.w / 2, cy = r.y + r.h / 2, from = Math.atan2(start.y - cy, start.x - cx), one = recs.length === 1 ? recs[0] : null;
  const tilt = !one ? 0 : one.src ? one.turn ?? 0 : isShape(one) && (one.pts.length === 6 || isBox(one)) ? tiltOf(one) : 0, right = Math.PI / 2;
  return p => {
    const mx = p.x - start.x, my = p.y - start.y;
    if (part === 'move') return { dx: mx, dy: my, k: 1, a: 0 };
    if (part === 'resize') return { dx: 0, dy: 0, k: Math.max(0.1, Math.min(12, ((r.w + mx) * r.w + (r.h + my) * r.h) / (r.w * r.w + r.h * r.h))), a: 0 };
    let a = Math.atan2(p.y - cy, p.x - cx) - from;
    a = Math.atan2(Math.sin(a), Math.cos(a));
    // Level again, or a right angle to how it was.
    for (const base of [tilt, 0]) { const near = Math.round((a + base) / right) * right - base; if (Math.abs(a - near) < 0.075) { a = near; break; } }
    return { dx: 0, dy: 0, k: 1, a };
  };
}

/** What the bar next to the chosen strokes shows. `fill` is only there with a closed shape: '' is no fill, and null is several different ones. */
export function lookOf(recs: StrokeRec[]): { count: number; color: string | null; ink: boolean; fill?: string | null } {
  const colors = new Set<string>(), fills = new Set<string>();
  for (const r of recs) { if (!r.src) colors.add(r.color); if (isClosed(r)) fills.add(r.fill ?? ''); }
  return { count: recs.length, color: colors.size === 1 ? [...colors][0] : null, ink: colors.size > 0, ...(fills.size && { fill: fills.size === 1 ? [...fills][0] : null }) };
}
/** Another colour. A shape that was filled with its own colour keeps matching. */
export const recoloured = (r: StrokeRec, color: string): StrokeRec => r.src ? r : { ...r, color, ...(r.fill && r.fill === r.color && { fill: color }) };
/** Another fill: `tint`, a colour, or '' for none. */
export const refilled = (r: StrokeRec, fill: string): StrokeRec => isClosed(r) ? { ...r, fill: fill || undefined } : r;

/** Whether the lasso chooses this kind of thing now, and whether the eraser takes it. */
export const canPick = (r: StrokeRec) => { const { only } = tools().lasso; return only === 'all' || (only === 'pictures') === !!r.src; };
export const canErase = (r: StrokeRec) => { const { only } = tools().eraser; return only === 'all' || (only === 'marker' ? r.pen === 'marker' : r.pen !== 'marker' && r.pen !== 'tape'); };

/** What a loop chooses. A tap chooses the shape or picture under it, and so does a loop that is drawn inside a filled shape without anything else in it. */
export function pickedBy(inks: Ink[], loop: Point[], tap: boolean, reach: number): Ink[] {
  // Only what the loop goes around at all is looked at closely: a whiteboard can have very much on it.
  const xs = loop.map(p => p.x), ys = loop.map(p => p.y), area: Box = { x0: Math.min(...xs) - reach, y0: Math.min(...ys) - reach, x1: Math.max(...xs) + reach, y1: Math.max(...ys) + reach };
  const can = inks.filter(i => hits(i.box, area) && canPick(i.rec)), found = tap ? [] : can.filter(i => inside(i, loop));
  if (found.length) return found;
  const mid = loop.reduce((m, p) => ({ x: m.x + p.x / loop.length, y: m.y + p.y / loop.length }), { x: 0, y: 0 });
  const one = tap ? pickAt(can, loop[0].x, loop[0].y, reach) : pickAt(can.filter(i => i.rec.fill), mid.x, mid.y, 0);
  return one ? [one] : [];
}

/** The path of the lasso, free or as a rectangle. */
export class Loop {
  private line: Point[];
  constructor(start: Point) { this.line = [start]; }
  add(p: Point) {
    const { line } = this, a = line[0], last = line[line.length - 1];
    if (tools().lasso.box) this.line = [a, { x: p.x, y: a.y }, p, { x: a.x, y: p.y }];
    else if (Math.hypot(p.x - last.x, p.y - last.y) >= 2) line.push(p);
  }
  get points() { return this.line; }
  /** The pen only touched the page, to choose the shape or picture under it. */
  get tap() { const a = this.line[0]; return this.line.every(p => Math.hypot(p.x - a.x, p.y - a.y) < 6); }
  get box() { const xs = this.line.map(p => p.x), ys = this.line.map(p => p.y); return { x0: Math.min(...xs) - 3, y0: Math.min(...ys) - 3, x1: Math.max(...xs) + 3, y1: Math.max(...ys) + 3 }; }
  draw(ctx: CanvasRenderingContext2D) {
    ctx.beginPath(); this.line.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)); ctx.closePath();
    ctx.fillStyle = 'rgba(35,131,226,.08)'; ctx.fill();
    ctx.strokeStyle = '#2383e2'; ctx.lineWidth = 1.5; ctx.setLineDash([5, 4]); ctx.stroke();
  }
}
