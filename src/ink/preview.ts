// A small sample of a pen, for its settings.
import { newId, type Pen } from '../data/types';
import { drawInk } from './draw';
import { Ink, pack } from './ink';
import { Stroke } from './stroke';
import type { PenLook } from './tools';

/** Draws a wavy line with the pen: slow at first and then faster. The pencil leans over halfway. */
export function drawPreview(canvas: HTMLCanvasElement, pen: Pen, look: PenLook) {
  const w = canvas.clientWidth, h = canvas.clientHeight, res = Math.min(3, devicePixelRatio || 1), ctx = canvas.getContext('2d')!;
  canvas.width = Math.round(w * res); canvas.height = Math.round(h * res);
  const size = Math.min(look.size, 20), stroke = new Stroke(size, pen, { ...look, steady: 1 }), edge = 12 + size / 2, tall = Math.max(0, h / 2 - 6 - size * 0.6);
  for (let i = 0; i <= 90; i++) { const u = i / 90; stroke.add(edge + (w - edge * 2) * u, h / 2 - tall * Math.sin(u * 12.5), 700 * Math.sqrt(u) + i, null, Math.max(0, Math.min(1, (u - 0.5) * 3))); }
  const ink = new Ink({ id: newId(), page: '', order: 0, pen, color: look.color, size, pts: pack(stroke.finish()) });
  ctx.setTransform(res, 0, 0, res, 0, 0);
  drawInk({ ctx, res, x: 0, y: 0 }, ink, document.documentElement.dataset.theme === 'dark' ? 'dark' : 'white');
}
