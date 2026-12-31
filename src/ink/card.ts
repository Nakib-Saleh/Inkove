// A card on a whiteboard: a page, a notebook, a database or another whiteboard, with its icon, its name and a small picture.
// Everything but the picture is drawn anew each time, so that its letters are sharp at every zoom.
import { boxesOf, pagesOf, strokesOf } from '../data/db';
import { startOf } from '../data/docs';
import { allItems, childrenOf, getItem, inTrash } from '../data/library';
import type { Item } from '../data/types';
import { thumbOf } from '../pdf/pdf';
import { savedPicture } from './board-picture';
import { drawThumb, PAPER } from './draw';
import { Ink } from './ink';
import { loadPicture, ready } from './pictures';
import type { Box } from './stroke';
import { typedInk } from './typed';

export const CARD = { w: 240, h: 188 };
const PICTURE = 134, SIDE = 12, BAND = 26, SHARP = 2;   // how tall the picture is, room at the sides, how tall a cover is, and pixels of the picture for each unit
const ICONS = {   // as in the sidebar
  page: 'M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2zM14 2v5a1 1 0 0 0 1 1h5M10 9H8M16 13H8M16 17H8',
  pdf: 'M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2zM14 2v5a1 1 0 0 0 1 1h5M11 18h2M12 12v6M9 13v-.5a.5.5 0 0 1 .5-.5h5a.5.5 0 0 1 .5.5v.5',
  notebook: 'M2 6h4M2 10h4M2 14h4M2 18h4M6 2h12a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2zM16 2v20',
  board: 'M2 3h20M21 3v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V3M7 21l5-5 5 5',
  base: 'M3 9h18M9 3v18M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z',
};
const isColor = (c: unknown): c is string => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c);

export class Card {
  private picture: HTMLCanvasElement | null = null;
  private lines: string[] = [];
  private look = ''; private seen = '';
  /** The item, once it was read. Undefined when it was deleted or is in the trash. */
  item: Item | undefined;
  /** It was read. */
  known = false;
  constructor(readonly id: string) {}
  free() { if (this.picture) { this.picture.width = this.picture.height = 0; this.picture = null; } }

  /** The item as it is now, unless it was deleted or is in the trash. */
  get now() { const i = getItem(this.id); return i && !inTrash(i) ? i : undefined; }
  /** Reads what it shows. True when that is different now. */
  async read(): Promise<boolean> {
    const item = this.now, look = item ? JSON.stringify([item.title, item.icon, item.color, item.cover, item.updated]) : 'gone', seen = item ? JSON.stringify([item.color, item.cover, item.updated, item.kind === 'base' && this.rows()]) : '';
    if (look === this.look && seen === this.seen) return false;
    this.look = look;
    if (item && seen !== this.seen) { this.seen = seen; await this.paint(item).catch((e: unknown) => { console.error(e); }); }
    this.item = item; this.known = true;
    return true;
  }
  private rows() { return childrenOf(allItems(), this.id).filter(r => !r.trashed).sort((a, b) => a.order - b.order).slice(0, 7).map(r => r.title || 'Untitled'); }
  private async paint(item: Item) {
    const c = document.createElement('canvas'), ctx = c.getContext('2d')!, w = c.width = CARD.w * SHARP, h = c.height = PICTURE * SHARP;
    const done = () => { this.free(); this.picture = c; };
    this.lines = [];
    ctx.imageSmoothingQuality = 'high';
    if (isColor(item.color)) { ctx.fillStyle = item.color; ctx.fillRect(0, 0, w, h); done(); return; }
    if (item.kind === 'base') { this.lines = this.rows(); this.free(); return; }
    if (item.kind === 'page') {
      const { cover } = item, file = cover?.startsWith('file:') ? await loadPicture(cover.slice(5)) : null;
      if (file) { const k = Math.max(w / file.naturalWidth, h / file.naturalHeight); ctx.drawImage(file, (w - file.naturalWidth * k) / 2, (h - file.naturalHeight * k) / 2, file.naturalWidth * k, file.naturalHeight * k); done(); return; }
      this.lines = (await startOf(item.id)).text.split('\n').filter(l => l.trim()); this.free();
      return;
    }
    const [page] = await pagesOf(item.id);
    if (!page) { this.free(); return; }
    ctx.fillStyle = PAPER[page.paper.color].page; ctx.fillRect(0, 0, w, h);
    if (item.board) {
      const p = await savedPicture(page.id);
      if (p) { const k = Math.min(w / p.canvas.width, h / p.canvas.height, SHARP * 0.6 / p.res); ctx.drawImage(p.canvas, (w - p.canvas.width * k) / 2, (h - p.canvas.height * k) / 2, p.canvas.width * k, p.canvas.height * k); p.canvas.width = p.canvas.height = 0; }
      done(); return;
    }
    const recs = await strokesOf(page.id), inks = recs.map(r => new Ink(r)), typed = (await boxesOf(page.id)).map(typedInk), slide = page.slide ? await thumbOf(page.slide) : null;
    await Promise.all([ready(recs), page.paper.file && loadPicture(page.paper.file)]);
    const text = typed.length ? await (await import('../text/box-paint')).pagePainter(page, typed) : null, all = document.createElement('canvas');
    drawThumb(all, page, inks, CARD.w, slide, text);
    slide?.close();
    ctx.drawImage(all, 0, 0, w, all.height * w / all.width);
    all.width = all.height = 0;
    done();
  }

  /** Draws it on a canvas that is set to the units of the board. */
  draw(ctx: CanvasRenderingContext2D, b: Box, dark: boolean) {
    const { item } = this, k = (b.x1 - b.x0) / CARD.w, { w, h } = CARD, text = dark ? '#ecebe8' : '#32302c', soft = dark ? '#a9a69f' : '#77736b', line = dark ? 'rgba(255,255,255,.2)' : 'rgba(50,48,44,.17)', font = getComputedStyle(document.body).fontFamily;
    if (!item) return;
    ctx.save();
    ctx.translate(b.x0, b.y0); ctx.scale(k, k);
    ctx.save();
    ctx.beginPath(); ctx.roundRect(0, 0, w, h, 10); ctx.fillStyle = dark ? '#2c2d31' : '#ffffff'; ctx.fill(); ctx.clip();
    if (this.picture) { ctx.imageSmoothingQuality = 'high'; ctx.drawImage(this.picture, 0, 0, w, PICTURE); }
    else {
      ctx.fillStyle = dark ? '#26272a' : '#faf9f7'; ctx.fillRect(0, 0, w, PICTURE);
      const rows = item.kind === 'base', cover = coverOf(ctx, item.cover, w, BAND), band = cover ? BAND : 0;
      if (cover) { ctx.fillStyle = cover; ctx.fillRect(0, 0, w, band); }
      ctx.font = `10.5px ${font}`; ctx.fillStyle = soft;
      let y = band + 20;
      for (const l of this.lines) for (const part of rows ? [short(ctx, l, w - 2 * SIDE)] : wrapped(ctx, l, w - 2 * SIDE)) {
        if (y > PICTURE - 6) break;
        ctx.fillText(part, SIDE, y);
        if (rows) { ctx.save(); ctx.fillStyle = line; ctx.fillRect(SIDE, y + 6, w - 2 * SIDE, 0.7); ctx.restore(); }
        y += rows ? 19 : 15;
      }
    }
    ctx.fillStyle = line; ctx.fillRect(0, PICTURE, w, 1);
    ctx.restore();
    ctx.strokeStyle = line; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.roundRect(0.6, 0.6, w - 1.2, h - 1.2, 9.5); ctx.stroke();
    // its icon and its name, in one or two lines
    ctx.font = `600 14px ${font}`;
    const room = w - 2 * SIDE - 25, names = wrapped(ctx, item.title || 'Untitled', room), shown = names.length > 2 ? [names[0], short(ctx, names.slice(1).join(' '), room)] : names, mid = (PICTURE + h) / 2;
    ctx.fillStyle = text; ctx.textBaseline = 'middle';
    shown.forEach((l, i) => ctx.fillText(l, SIDE + 25, mid + 1 + (i - (shown.length - 1) / 2) * 18));
    if (item.icon) { ctx.font = '15px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif'; ctx.fillText(item.icon, SIDE - 1, mid + 1); }
    else {
      ctx.translate(SIDE, mid - 9); ctx.scale(0.75, 0.75);
      ctx.strokeStyle = isColor(item.color) ? item.color : soft; ctx.lineWidth = 1.9; ctx.lineCap = ctx.lineJoin = 'round';
      ctx.stroke(new Path2D(ICONS[item.board ? 'board' : item.pdf ? 'pdf' : item.kind === 'page' ? 'page' : item.kind === 'base' ? 'base' : 'notebook']));
    }
    ctx.restore();
  }
}

/** The cover of a page, a colour or a gradient as it is in `ui/PageLook.tsx`, for a band at the top. It has the slant that CSS gives it. */
function coverOf(ctx: CanvasRenderingContext2D, cover: unknown, w: number, h: number) {
  if (isColor(cover)) return cover;
  const m = typeof cover === 'string' && /^linear-gradient\((\d+)deg((?:, #[0-9a-f]{6}){2,3})\)$/i.exec(cover);
  if (!m) return null;
  const a = Number(m[1]) * Math.PI / 180, x = Math.sin(a), y = -Math.cos(a), long = (Math.abs(w * x) + Math.abs(h * y)) / 2, colors = m[2].slice(2).split(', ');
  const g = ctx.createLinearGradient(w / 2 - x * long, h / 2 - y * long, w / 2 + x * long, h / 2 + y * long);
  colors.forEach((c, i) => g.addColorStop(i / (colors.length - 1), c));
  return g;
}
/** One line, cut off where there is no more room. */
function short(ctx: CanvasRenderingContext2D, text: string, room: number) {
  if (ctx.measureText(text).width <= room) return text;
  let n = text.length;
  while (n > 1 && ctx.measureText(`${text.slice(0, n).trimEnd()}…`).width > room) n--;
  return `${text.slice(0, n).trimEnd()}…`;
}
/** Text in lines that fit. A word that is too long for a line is cut off. */
function wrapped(ctx: CanvasRenderingContext2D, text: string, room: number) {
  const out: string[] = [];
  let line = '';
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const more = line ? `${line} ${word}` : word;
    if (!line || ctx.measureText(more).width <= room) line = more; else { out.push(line); line = word; }
  }
  if (line || !out.length) out.push(line);
  return out.map(l => short(ctx, l, room));
}
