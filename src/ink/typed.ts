// Typed text on a notebook page, as something that can be chosen, moved, copied and undone together
// with ink. To that code a box of text looks like a picture: its `pts` are two corners.
import type { BoxRec, PageRec, StrokeRec } from '../data/types';
import { Ink } from './ink';

export const typedInk = (b: BoxRec) => new Ink({
  id: b.id, page: b.page, order: b.order, pen: 'ball', color: '#000000', size: 0, src: 'typed', typed: b,
  pts: Float32Array.from([b.x, b.y, 0, b.x + b.w, b.y + b.h, 0]),
});
const n = (v: number) => Math.round(v * 100) / 100;
/** The box to store. Where it is comes from `pts`, because that is what moving changes. */
export const boxOf = ({ rec: { typed, id, page, order, pts } }: Ink): BoxRec => ({ ...typed!, id, page, order, x: n(pts[0]), y: n(pts[1]), w: n(pts[3] - pts[0]), h: n(pts[4] - pts[1]) });
export const isTyped = (s: StrokeRec) => !!s.typed;
/** Typed text that turned out taller or lower here than where it was written. Only in memory: every device has its own letters. */
export function setTall({ rec: { pts }, box }: Ink, h: number) { pts[4] = pts[1] + h; box.y1 = pts[4] + 0.5; }

/** How a box is drawn on a canvas. Set by `text/box-paint.ts` once there is typed text to draw. */
export const painter: { draw?: (ctx: CanvasRenderingContext2D, ink: Ink, dark: boolean) => void; pageOf?: (ink: Ink) => PageRec | undefined } = {};
