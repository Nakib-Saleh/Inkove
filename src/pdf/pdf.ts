// Opens stored PDFs, and gives their pages as pictures.
import type { PDFDocumentProxy, PDFPageProxy, RenderTask } from 'pdfjs-dist';
import { needFiles } from '../data/coming';
import { database, Replaced } from '../data/db';
import { storedFile } from '../data/files';
import type { Slide } from '../data/types';
import { penIsDown, setPenDown, sinceLifted } from '../ink/pen';
import { onRemote } from '../sync/events';
import type { Reading } from './engine';

let loading: Promise<typeof import('./engine')> | undefined;
export const engine = () => loading ??= import('./engine').catch((error: unknown) => {
  loading = undefined;
  console.error(error);
  throw new Error('The PDF part of Inkove could not be loaded. Close the app, open it again and retry.');
});

/* ---------- open documents ---------- */
interface Open { reading: Promise<Reading>; users: number; timer: number }
const opened = new Map<string, Open>();
/** A PDF that is not on this device, for example because it is still coming from another device. */
export class MissingPdf extends Error {}
/** A failure the page explains already, so nothing is wrong with the app. */
export const expected = (error: unknown) => error instanceof MissingPdf || error instanceof Replaced;
async function openStored(file: string) {
  const [found, { read }] = await Promise.all([storedFile(file), engine()]);
  if (!found) throw new MissingPdf('The PDF is not on this device.');
  if (found.at === 'db') return read(await found.bytes(), found.password);
  let data = found.blob();
  const piece = (from: number, to: number) => data.slice(from, to).arrayBuffer();
  // After a while in the background, Safari may have let go of the file. It is still there, so it is opened once more.
  const again = async (from: number, to: number) => { data = (await storedFile(file))?.blob() ?? data; return piece(from, to); };
  return read({ size: found.size, read: (from, to) => piece(from, to).catch(() => again(from, to)) }, found.password);
}
/** Runs `work` with a stored PDF. It stays open for a moment afterwards, since it is often needed again. */
export async function withPdf<T>(file: string, work: (doc: PDFDocumentProxy) => Promise<T>): Promise<T> {
  let o = opened.get(file);
  if (!o) {
    const made: Open = o = { reading: openStored(file), users: 0, timer: 0 };
    opened.set(file, made);
    made.reading.then(r => r.broken).catch(() => { if (opened.get(file) === made) opened.delete(file); });   // try again next time
  }
  const mine = o;
  clearTimeout(mine.timer);
  mine.users++;
  try { const { doc, during } = await mine.reading; return await during(work(doc)); } finally {
    if (!--mine.users) mine.timer = window.setTimeout(() => {
      if (opened.get(file) === mine) opened.delete(file);
      void mine.reading.then(r => r.doc.loadingTask.destroy(), () => {});
    }, 8000);
  }
}
/** Canvas pixels per PDF point, when a slide is shown at `res` pixels per page unit. */
export const scaleOf = (page: PDFPageProxy, slide: Slide, res: number) => slide.w * res / page.getViewport({ scale: 1 }).width;

/* ---------- the pen comes first ---------- */
// Slides are drawn in the background, but still share the graphics chip with the pen. So drawing waits
// while the pen is down, and what is not on the screen also waits for a break in the writing.
const BREAK = 600;   // milliseconds
async function turn(later: () => boolean) {
  while (penIsDown() || (later() && sinceLifted() < BREAK)) await new Promise(r => setTimeout(r, 30));
}

/* ---------- pictures for the writing surface ---------- */
/** Part of a slide's picture, in its pixels. */
export interface Crop { x: number; y: number; w: number; h: number }
/** `later`: not on the screen yet, only close to it. */
export interface Want { slide: Slide; res: number; crop?: Crop; later?: boolean }
const keyOf = ({ slide, res, crop }: Want) => `${slide.file}:${slide.page}@${res.toFixed(5)}${crop ? `[${crop.x},${crop.y},${crop.w},${crop.h}]` : ''}`;
const free = (c: HTMLCanvasElement) => { c.width = c.height = 0; };

/** Asks for a PDF that a page on the screen shows, but not all the time. */
const askedFor = new Map<string, number>();
function askFor(file: string) { if (Date.now() - (askedFor.get(file) ?? 0) > 10_000) { askedFor.set(file, Date.now()); needFiles([file]); } }

/** Draws the slides that the surface asks for, one at a time, most wanted first. */
export class Slides {
  private pictures = new Map<string, HTMLCanvasElement>();
  private active: { key: string; stop: () => void } | null = null;
  private wants: Want[] = [];
  private used = new Map<string, PDFPageProxy>();
  private gone = false;
  /** Pages whose PDF is not on this device. They show their small picture meanwhile. Once the PDF is here they are drawn in a pause of the pen, and `came` hears of each. */
  private away = new Map<string, Want>();
  private redo: Want[] = [];
  private stop: () => void;

  constructor(private ready: () => void, private came: (want: Want) => void = () => {}) {
    this.stop = onRemote(a => {
      if (!a.files.length || !this.away.size) return;
      this.redo = [...this.away.values()].filter(w => a.files.includes(w.slide.file));
      this.next();
    });
  }
  get(want: Want) { return this.pictures.get(keyOf(want)); }

  /** Says what is needed now. Anything else that was still being drawn is dropped. */
  want(list: Want[]) {
    this.wants = list.filter(w => !this.pictures.has(keyOf(w)));
    if (this.active && ![...this.wants, ...this.redo].some(w => keyOf(w) === this.active!.key)) this.active.stop();
    this.next();
  }
  /** Frees every picture that is not in `list`. */
  keep(list: Want[]) {
    const keys = new Set(list.map(keyOf)), pages = new Set(list.map(w => `${w.slide.file}:${w.slide.page}`));
    for (const [key, canvas] of this.pictures) if (!keys.has(key)) { free(canvas); this.pictures.delete(key); this.away.delete(key); }
    this.redo = this.redo.filter(w => keys.has(keyOf(w)));
    for (const [key, page] of this.used) if (!pages.has(key) && !this.active?.key.startsWith(`${key}@`)) { page.cleanup(); this.used.delete(key); }
  }
  /** The pen went down or up. A slide that is not on the screen is stopped, and drawn again later. */
  pen(down: boolean) {
    setPenDown(down);
    if (down && this.active && this.later(this.active.key)) this.active.stop();
  }
  private later(key: string) { const want = this.wants.find(w => keyOf(w) === key); return want ? !!want.later : this.redo.some(w => keyOf(w) === key); }
  destroy() {
    this.gone = true; this.stop();
    setPenDown(false);
    this.wants = [];
    this.active?.stop();
    this.keep([]);
  }

  private next() {
    const want = this.wants[0] ?? this.redo[0];
    if (this.active || !want || this.gone) return;
    const key = keyOf(want), { slide, res, crop } = want;
    const canvas = document.createElement('canvas');
    canvas.width = crop?.w ?? Math.max(1, Math.round(slide.w * res));
    canvas.height = crop?.h ?? Math.max(1, Math.round(slide.h * res));
    let task: RenderTask | null = null, stopped = false;
    this.active = { key, stop: () => { stopped = true; task?.cancel(); } };
    const later = () => !stopped && this.later(key);
    let missing = false;
    void withPdf(slide.file, async doc => {
      await turn(later);
      if (stopped) return;
      const page = await doc.getPage(slide.page);
      if (stopped) return;
      this.used.set(`${slide.file}:${slide.page}`, page);
      const viewport = page.getViewport({ scale: scaleOf(page, slide, res), offsetX: -(crop?.x ?? 0), offsetY: -(crop?.y ?? 0) });
      task = page.render({ canvas, viewport });
      task.onContinue = (go: () => void) => { void turn(later).then(go); };
      await task.promise;
    }).catch(async (error: unknown) => {
      if (stopped) return;
      if (!expected(error)) console.error(error);   // show that something is wrong, but keep the page usable
      missing = error instanceof MissingPdf;
      if (missing) askFor(slide.file);
      if (!missing || !await small(canvas, want)) sorry(canvas, canvas.width / (crop ? slide.w : slide.w * res), error);
    }).then(() => {
      this.active = null;
      this.redo = this.redo.filter(w => keyOf(w) !== key);
      if (stopped || this.gone) { free(canvas); this.next(); return; }
      const old = this.pictures.get(key), waited = this.away.delete(key) && !missing;
      if (missing) this.away.set(key, want);
      this.pictures.set(key, canvas);
      if (old) free(old);
      this.wants = this.wants.filter(w => keyOf(w) !== key);
      if (waited) this.came(want);
      this.ready();
      this.next();
    });
  }
}
/** Draws the small picture of a page, as large as the page. False when there is none. */
async function small(canvas: HTMLCanvasElement, { slide, res, crop }: Want) {
  const data = (await (await database()).get('thumbs', thumbId(slide)))?.data, picture = data && await createImageBitmap(new Blob([data], { type: 'image/jpeg' })).catch(() => null);
  if (!picture) return false;
  const ctx = canvas.getContext('2d')!;
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(picture, -(crop?.x ?? 0), -(crop?.y ?? 0), slide.w * res, slide.h * res); picture.close();
  return true;
}
function sorry(canvas: HTMLCanvasElement, unit: number, error: unknown) {
  const ctx = canvas.getContext('2d')!, px = Math.max(14, 18 * unit * Math.min(2, devicePixelRatio || 1));
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#f3f1ec'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#6f6c66'; ctx.font = `${px}px sans-serif`; ctx.textAlign = 'center';
  ctx.fillText(expected(error) || (error instanceof Error && error.message.startsWith('The PDF')) ? (error as Error).message : 'This page of the PDF could not be shown.', canvas.width / 2, canvas.height / 2, canvas.width * 0.9);
}

/* ---------- small pictures ---------- */
const THUMB = 400;   // pixels wide
export const thumbId = (slide: Slide) => `${slide.file}:${slide.page}`;
/** Draws a small picture of a page as a JPEG. */
export async function makeThumb(doc: PDFDocumentProxy, number: number): Promise<ArrayBuffer | null> {
  const page = await doc.getPage(number), canvas = document.createElement('canvas');
  const unit = page.getViewport({ scale: 1 }), viewport = page.getViewport({ scale: THUMB / unit.width });
  canvas.width = THUMB; canvas.height = Math.max(1, Math.min(4 * THUMB, Math.round(viewport.height)));
  const task = page.render({ canvas, viewport });
  task.onContinue = (go: () => void) => { void turn(() => false).then(go); };
  await task.promise;
  const jpeg = await new Promise<Blob | null>(r => canvas.toBlob(r, 'image/jpeg', 0.85));
  free(canvas);
  return jpeg ? jpeg.arrayBuffer() : null;
}
let queue: Promise<unknown> = Promise.resolve();
/** The small picture of a slide. It is made once and then kept on the device. */
export async function thumbOf(slide: Slide, needed = () => true): Promise<ImageBitmap | null> {
  const db = await database(), id = thumbId(slide);
  let data = (await db.get('thumbs', id))?.data;
  if (!data) {
    const made = queue.then(() => turn(needed)).then(() => needed() ? withPdf(slide.file, doc => makeThumb(doc, slide.page)) : null);
    queue = made.catch(() => {});
    data = await made.catch((error: unknown) => { if (!expected(error)) console.error(error); return null; }) ?? undefined;
    if (!data) return null;
    await db.put('thumbs', { id, data }).catch(() => {});   // no room to keep it: it can be made again
  }
  return createImageBitmap(new Blob([data], { type: 'image/jpeg' }));
}
