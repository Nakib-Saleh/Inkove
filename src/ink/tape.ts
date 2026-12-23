// Tape hides part of a page, for testing yourself: a tap peels it back, another tap covers it again.
// What is peeled is only kept in memory, so everything is covered again when the app is opened.
import { useSyncExternalStore } from 'react';
import type { StrokeRec } from '../data/types';
import type { Ink } from './ink';
import type { Path } from './stroke';

/** When `open` is set all tape is peeled, apart from `except`. Otherwise only `except` is. */
interface Look { open: boolean; except: Set<string> }
const COVERED: Look = { open: false, except: new Set() }, looks = new Map<string, Look>();
let place = '', now = COVERED;
const listeners = new Set<(ids: string[] | null) => void>();
const set = (next: Look, ids: string[] | null) => { looks.set(place, now = next); listeners.forEach(f => f(ids)); };

/** Says which notebook or typed page is open. Each has its own peeled tape. */
export function tapeIn(id: string) { place = id; now = looks.get(id) ?? COVERED; listeners.forEach(f => f([])); }
export const isPeeled = (id: string) => now.open !== now.except.has(id);
/** Peels one strip back, or covers it again. */
export function flipTape(id: string) {
  const except = new Set(now.except);
  if (!except.delete(id)) except.add(id);
  set({ ...now, except }, [id]);
}
export const showAll = (open: boolean) => set({ open, except: new Set() }, null);
/** New tape always covers, also after "Show all". */
export const freshTape = (id: string) => { if (isPeeled(id)) flipTape(id); };
/** `f` gets the strips that changed, or null for all of them. */
export const onTape = (f: (ids: string[] | null) => void) => { listeners.add(f); return () => { listeners.delete(f); }; };
export const useTape = () => useSyncExternalStore(onTape, () => now);
/** Draws with all tape in place, for small pictures: they must not give the answers away. */
export function allCovered(draw: () => void) { const was = now; now = COVERED; try { draw(); } finally { now = was; } }

export const isTape = (s: StrokeRec) => s.pen === 'tape' && !s.src;
const known = new WeakMap<Ink[], Ink[]>(), NONE: Ink[] = [];
/** The tape among these, remembered for as long as the list stays the same. */
export function tapesOf(inks: Ink[]) {
  let t = known.get(inks);
  if (!t) known.set(inks, t = inks.some(i => isTape(i.rec)) ? inks.filter(i => isTape(i.rec)) : NONE);
  return t;
}

/** The middle line of a strip, its length and direction. Only its two ends count. */
function strip({ pts }: StrokeRec) {
  const n = pts.length, ax = pts[0], ay = pts[1], bx = pts[n - 3], by = pts[n - 2], len = Math.hypot(bx - ax, by - ay) || 1;
  return { ax, ay, bx, by, len, half: pts[2] / 2, ux: (bx - ax) / len, uy: (by - ay) / len };
}
/** Whether a place on the page is on this strip. */
export function overTape(s: StrokeRec, x: number, y: number, more = 2) {
  const { ax, ay, len, half, ux, uy } = strip(s), dx = x - ax, dy = y - ay, along = dx * ux + dy * uy;
  return along > -more && along < len + more && Math.abs(dy * ux - dx * uy) < half + more;
}
/** The strip on top at a place on the page. */
export const tapeAt = (inks: Ink[], x: number, y: number) => tapesOf(inks).findLast(i => overTape(i.rec, x, y));

/** A strip with the small teeth of torn tape at both ends. */
export function traceTape(rec: StrokeRec, path: Pick<Path, 'moveTo' | 'lineTo' | 'closePath'>) {
  const { ax, ay, bx, by, half, ux, uy } = strip(rec), teeth = Math.max(3, Math.round(rec.pts[2] / 5)), deep = Math.min(half / 3, half * 2 / teeth * 0.6);
  const edge = (x: number, y: number, side: number, first: boolean) => {
    for (let i = first ? 0 : 1; i <= teeth * 2; i++) {
      const across = side * half * (1 - i / teeth), out = i % 2 ? side * deep : 0, px = x - uy * across + ux * out, py = y + ux * across + uy * out;
      if (first && !i) path.moveTo(px, py); else path.lineTo(px, py);
    }
  };
  edge(bx, by, 1, true);
  path.lineTo(ax + uy * half, ay - ux * half);
  edge(ax, ay, -1, false);
  path.closePath();
}
/** Covers what is under it. When it is peeled back, only a faint outline shows where it is. */
export function drawTape(ctx: CanvasRenderingContext2D, rec: StrokeRec, color: string, peeled = isPeeled(rec.id)) {
  const path = new Path2D();
  traceTape(rec, path);
  ctx.save();
  ctx.fillStyle = ctx.strokeStyle = color;
  if (peeled) { ctx.globalAlpha = 0.1; ctx.fill(path); ctx.globalAlpha = 0.85; ctx.setLineDash([5, 4]); ctx.lineWidth = 1.2; ctx.stroke(path); }
  else {
    ctx.fill(path);
    // A lighter band along the middle, so that it looks like tape and not like a highlight.
    const { ax, ay, bx, by, half } = strip(rec);
    ctx.globalAlpha = 0.16; ctx.strokeStyle = '#ffffff'; ctx.lineWidth = half * 0.9; ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
  }
  ctx.restore();
}
