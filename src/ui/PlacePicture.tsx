// A place on a whiteboard as a small picture: in the list of places, and to choose one for a typed page.
import { useEffect, useRef } from 'react';
import type { Notebook } from '../data/notebook';
import { drawGround, inkSteps, type Shows } from '../ink/board-draw';
import type { Place } from '../ink/places';
import { hits } from '../ink/stroke';
import { whenSeen } from './Thumb';

/** Draws a place as large as fits on the canvas, with its paper around it. */
async function drawPlace(canvas: HTMLCanvasElement, shows: Shows | undefined, doc: Notebook, { box: b }: Place, w: number, h: number) {
  const dpr = Math.min(2, devicePixelRatio || 1), page = doc.pages[0], pad = 8, res = Math.min(1.1, (w - 2 * pad) / (b.x1 - b.x0), (h - 2 * pad) / (b.y1 - b.y0)) * dpr;
  const typed = doc.typed(page.id).filter(i => hits(i.box, b)), text = typed.length ? await (await import('../text/box-paint')).pagePainter(page, typed, true) : null;
  canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
  const ctx = canvas.getContext('2d')!, t = { ctx, res, x: Math.round(canvas.width / 2 - (b.x0 + b.x1) / 2 * res), y: Math.round(canvas.height / 2 - (b.y0 + b.y1) / 2 * res) };
  const area = { x0: -t.x / res, y0: -t.y / res, x1: (canvas.width - t.x) / res, y1: (canvas.height - t.y) / res };
  ctx.setTransform(res, 0, 0, res, t.x, t.y);
  drawGround(t, { ...page.paper, pattern: 'blank' }, area, 1);
  for (const step of inkSteps(t, (doc.ink(page.id) ?? []).filter(i => hits(i.box, area)), page.paper.color, shows, area)) step();
  text?.(ctx);
}
/** `shows` draws the slides and cards. */
export function PlacePicture({ shows, doc, place, look }: { shows: () => Shows | undefined; doc: Notebook; place: Place; look: string }) {
  const ref = useRef<HTMLCanvasElement>(null), { box: b } = place, W = 142, H = Math.round(Math.max(72, Math.min(170, W * (b.y1 - b.y0) / (b.x1 - b.x0))));
  useEffect(() => whenSeen(ref.current!, () => { if (ref.current) void drawPlace(ref.current, shows(), doc, place, W, H).catch(console.error); }), [doc, `${look} ${place.count} ${place.last} ${Object.values(b).map(Math.round).join()}`]);
  return <canvas ref={ref} aria-hidden="true" style={{ aspectRatio: `${W} / ${H}` }} />;
}
