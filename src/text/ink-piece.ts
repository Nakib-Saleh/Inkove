// One piece of handwriting shown on a page. It is cut into tiles that are drawn only near the
// screen, and a new stroke is only put on top, so a page full of ink stays quick.
import type { StrokeRec } from '../data/types';
import { drawInk, goesOnTop, layered } from '../ink/draw';
import { Ink } from '../ink/ink';
import { linksOf, signLinks } from '../ink/links';
import { hits, join, type Box } from '../ink/stroke';

const known = new WeakMap<StrokeRec, Ink>();
export const inkOf = (s: StrokeRec) => { let i = known.get(s); if (!i) known.set(s, i = new Ink(s)); return i; };
/** The strokes of ink that was made already, for as long as the list stays the same. */
const lists = new WeakMap<Ink[], StrokeRec[]>();
export function recsOf(inks: Ink[]) { let l = lists.get(inks); if (!l) { lists.set(inks, l = inks.map(i => i.rec)); for (const i of inks) known.set(i.rec, i); } return l; }
export const boxOf = (strokes: StrokeRec[]): Box | null => strokes.length ? strokes.map(s => inkOf(s).box).reduce(join) : null;

const STEP = 64, TALL = 640;
interface Tile { box: Box; canvas: HTMLCanvasElement | null; top: number; bottom: number }

export class Piece {
  readonly el = document.createElement('div');
  private strokes: StrokeRec[] = [];
  private tiles: Tile[] = [];
  private shape = '';
  private x = 0; private y = 0; private k = 1; private dark = false; private dpr = 1;

  constructor(parent: HTMLElement) { this.el.className = 'piece'; parent.append(this.el); }
  remove() { this.tiles.forEach(drop); this.el.remove(); }
  /** Draws it all again at the next `show`: a picture in it has loaded, or its tape was peeled. */
  refresh(what = (s: StrokeRec) => !!s.src) { if (this.strokes.some(what)) this.shape = ''; }

  /** Shows these strokes with their zero point at (x, y) in the parent, k pixels per unit. */
  show(strokes: StrokeRec[], x: number, y: number, k: number, dark: boolean) {
    if (this.shape && strokes === this.strokes && x === this.x && y === this.y && k === this.k && dark === this.dark && devicePixelRatio === this.dpr) return;   // as it was
    this.x = x; this.y = y; this.dpr = devicePixelRatio;
    this.el.style.left = `${x}px`; this.el.style.top = `${y}px`;
    const box = boxOf(strokes), old = this.strokes;
    this.strokes = strokes;
    if (!box) { this.tiles.forEach(drop); this.tiles = []; this.shape = ''; signLinks(this.el, [], () => { throw new Error(); }); return; }
    signLinks(this.el, linksOf(strokes, inkOf), b => ({ left: `${b.x0 * k}px`, top: `${b.y0 * k}px`, width: `${(b.x1 - b.x0) * k}px`, height: `${(b.y1 - b.y0) * k}px` }));
    const low = (v: number) => Math.floor(v / STEP) * STEP, high = (v: number) => Math.ceil(v / STEP) * STEP, whole = { x0: low(box.x0), y0: low(box.y0), x1: high(box.x1), y1: high(box.y1) };
    const shape = [k, dark, devicePixelRatio, whole.x0, whole.y0, whole.x1, whole.y1].join();
    this.k = k; this.dark = dark;
    if (shape !== this.shape) { this.shape = shape; this.cut(whole); return; }
    if (old === strokes) return;
    // The same tiles still fit: draw only what is different.
    const had = new Set(old), has = new Set(strokes), added = strokes.filter(s => !had.has(s)), removed = old.filter(s => !has.has(s));
    const area = boxOf([...added, ...removed]);
    if (!area) return;
    const onTop = !removed.length && added.every(goesOnTop) && strokes.slice(-added.length).every((s, i) => s === added[i]);
    for (const t of this.tiles) if (t.canvas && hits(t.box, area)) this.draw(t, onTop ? added : null, area);
  }
  private cut(b: Box) {
    this.tiles.forEach(drop); this.tiles = [];
    for (let y = b.y0; y < b.y1; y += TALL) {
      const box = { x0: b.x0, x1: b.x1, y0: y, y1: Math.min(b.y1, y + TALL) };
      this.tiles.push({ box, canvas: null, top: box.y0 * this.k, bottom: box.y1 * this.k });
    }
  }
  /** Draws the tiles between these heights in the parent, and lets go of the others. */
  near(from: number, to: number) {
    for (const t of this.tiles) {
      if (this.y + t.bottom < from || this.y + t.top > to) { drop(t); continue; }
      if (t.canvas) continue;
      const c = t.canvas = document.createElement('canvas'), res = this.k * devicePixelRatio;
      c.width = Math.ceil((t.box.x1 - t.box.x0) * res); c.height = Math.ceil((t.box.y1 - t.box.y0) * res);
      Object.assign(c.style, { left: `${t.box.x0 * this.k}px`, top: `${t.top}px`, width: `${c.width / devicePixelRatio}px`, height: `${c.height / devicePixelRatio}px` });
      this.el.append(c);
      this.draw(t, null, null);
    }
  }
  /** Draws only new strokes, or everything in `area` again. */
  private draw(t: Tile, added: StrokeRec[] | null, area: Box | null) {
    const ctx = t.canvas!.getContext('2d')!, res = this.k * devicePixelRatio, seen = area ?? t.box;
    ctx.save();
    ctx.setTransform(res, 0, 0, res, -t.box.x0 * res, -t.box.y0 * res);
    if (area && !added) {
      const x = Math.floor(area.x0) - 1, y = Math.floor(area.y0) - 1, w = Math.ceil(area.x1) + 1 - x, h = Math.ceil(area.y1) + 1 - y;
      ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip(); ctx.clearRect(x, y, w, h);
    }
    const near = { x0: seen.x0 - 2, y0: seen.y0 - 2, x1: seen.x1 + 2, y1: seen.y1 + 2 };
    for (const ink of layered((added ?? this.strokes).map(inkOf).filter(i => hits(i.box, near) && hits(i.box, t.box)))) drawInk({ ctx, res, x: 0, y: 0 }, ink, this.dark ? 'dark' : 'white');
    ctx.restore();
  }
}
// Safari frees canvas memory late unless the canvas is shrunk first.
function drop(t: Tile) { if (t.canvas) { t.canvas.width = t.canvas.height = 0; t.canvas.remove(); t.canvas = null; } }
