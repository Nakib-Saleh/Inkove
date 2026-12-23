// Drawing tape, and the laser pointer. Loaded when one of them is chosen first.
import { newId, type PaperColor, type StrokeRec } from '../data/types';
import { shownColor } from './draw';
import { grow, newBox, type Box, type LinePoint } from './stroke';
import { pack } from './ink';
import { drawTape } from './tape';
import type { PenLook } from './tools';

interface Point { x: number; y: number }
export interface Action { move(events: PointerEvent[]): void; end(cancelled: boolean): void }
/** What a strip is drawn on. Places are in screen pixels. */
export interface Board { at(e: PointerEvent): Point; draw(box: Box, f: (ctx: CanvasRenderingContext2D) => void): void; clear(): void; put(line: LinePoint[]): void }

const SHORT = 8;   // a tap on empty paper leaves no tape
/** A straight strip from where the pen landed to where it is. Level or upright when it is nearly so. */
export function tape(e: PointerEvent, look: PenLook, scale: number, paper: PaperColor, board: Board): Action {
  const start = board.at(e), w = look.size * scale, color = shownColor(look.color, paper);
  let to = start;
  const line = () => {
    const dx = Math.abs(to.x - start.x), dy = Math.abs(to.y - start.y);
    return [{ ...start, w }, { x: dx < dy * 0.14 ? start.x : to.x, y: dy < dx * 0.14 ? start.y : to.y, w }];
  };
  const long = () => Math.hypot(to.x - start.x, to.y - start.y) >= SHORT;
  return {
    move: events => {
      to = board.at(events[events.length - 1]);
      if (!long()) { board.clear(); return; }
      const ends = line(), box = newBox(), rec: StrokeRec = { id: newId(), page: '', order: 0, pen: 'tape', color, size: w, pts: pack(ends) };
      for (const p of ends) grow(box, p.x, p.y, w * 0.75 + 2);
      board.draw(box, ctx => drawTape(ctx, rec, color, false));
    },
    end: () => { if (long()) board.put(line()); board.clear(); },
  };
}

/* ---------- laser pointer ---------- */
const STAY = 600, FADE = 500;   // milliseconds after the pen lifts
interface Ray { path: Path2D; x: number; y: number; mx: number; my: number; box: Box; lifted: number }
/** Glowing lines over everything. The canvas is only there while something glows, and nothing runs once the last line has faded. */
class Laser {
  private canvas = document.createElement('canvas');
  private ctx = this.canvas.getContext('2d')!;
  private rays: Ray[] = [];
  private frame = 0;
  private left: number; private top: number; private dpr = devicePixelRatio || 1;
  constructor(readonly host: HTMLElement) {
    const r = host.getBoundingClientRect(), { canvas, dpr } = this;
    this.left = r.left; this.top = r.top;
    canvas.className = 'laser'; canvas.width = Math.round(r.width * dpr); canvas.height = Math.round(r.height * dpr);
    canvas.style.width = `${canvas.width / dpr}px`; canvas.style.height = `${canvas.height / dpr}px`;
    host.append(canvas);
  }
  begin(e: PointerEvent): Action {
    const x = e.clientX - this.left, y = e.clientY - this.top, ray: Ray = { path: new Path2D(), x, y, mx: x, my: y, box: newBox(), lifted: 0 };
    ray.path.moveTo(x, y); ray.path.lineTo(x + 0.1, y);
    grow(ray.box, x, y, 12);
    this.rays.push(ray);
    this.soon();
    return {
      move: events => {
        for (const m of events) {
          const px = m.clientX - this.left, py = m.clientY - this.top;
          if (Math.hypot(px - ray.x, py - ray.y) < 1.5) continue;
          // Through the middles between the points, so that whole-pixel positions don't show as steps.
          const mx = (px + ray.x) / 2, my = (py + ray.y) / 2;
          ray.path.quadraticCurveTo(ray.x, ray.y, mx, my);
          ray.x = px; ray.y = py;
          grow(ray.box, px, py, 12);
        }
        this.soon();
      },
      end: () => {
        ray.path.lineTo(ray.x, ray.y);
        ray.lifted = performance.now();
        this.soon();
        setTimeout(() => { if (this.on) this.soon(); }, STAY);
      },
    };
  }
  private soon() { this.frame ||= requestAnimationFrame(this.draw); }
  private draw = () => {
    this.frame = 0;
    const { ctx, dpr } = this, now = performance.now();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    for (const { box: b } of this.rays) ctx.clearRect(b.x0 - 2, b.y0 - 2, b.x1 - b.x0 + 4, b.y1 - b.y0 + 4);
    this.rays = this.rays.filter(r => !r.lifted || now - r.lifted < STAY + FADE);
    if (!this.rays.length) { if (laser === this) laser = null; this.remove(); return; }
    ctx.lineCap = ctx.lineJoin = 'round';
    let fading = false;
    for (const r of this.rays) {
      const gone = r.lifted ? Math.max(0, (now - r.lifted - STAY) / FADE) : 0;
      if (gone > 0) fading = true;
      for (const [width, color, alpha] of [[17, '#ff2d3f', 0.14], [9.5, '#ff2d3f', 0.32], [4.6, '#ff2d3f', 1], [1.8, '#ffe9ea', 1]] as const) {
        ctx.globalAlpha = alpha * (1 - gone); ctx.strokeStyle = color; ctx.lineWidth = width; ctx.stroke(r.path);
      }
    }
    if (fading) this.soon();   // nothing changes before the fading starts, and then a timer wakes it up
    else if (this.rays.some(r => r.lifted && now - r.lifted >= STAY - 20)) this.soon();
  };
  get on() { return this.canvas.isConnected; }
  remove() { cancelAnimationFrame(this.frame); this.canvas.width = this.canvas.height = 0; this.canvas.remove(); }
}
let laser: Laser | null = null;
export function point(host: HTMLElement, e: PointerEvent): Action {
  if (laser && (laser.host !== host || !laser.on)) { laser.remove(); laser = null; }
  return (laser ??= new Laser(host)).begin(e);
}
