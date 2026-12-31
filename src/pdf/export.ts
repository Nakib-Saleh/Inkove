// Turns a notebook into a PDF. Slides are copied from the original file, so their text can still
// be selected and searched, and ink is written as shapes, so it stays sharp at any zoom.
import { PDFDocument, PDFHexString, PDFName, type PDFImage, type PDFPage, type PDFRef } from '@cantoo/pdf-lib';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { database, pagesOf, strokesOf } from '../data/db';
import { storedFile } from '../data/files';
import { getItem } from '../data/library';
import { sheetOf, type PageRec, type Paper, type StrokeRec } from '../data/types';
import { EDGE, fillPath, gapOf, layered, ownBox, PAPER, rulesOf, shownColor, tintOf } from '../ink/draw';
import { Ink, isFill, linesOf } from '../ink/ink';
import { pictureBox } from '../ink/pictures';
import { isTape, traceTape } from '../ink/tape';
import { hits, simplify, trace, type Box, type Path } from '../ink/stroke';
import type { BoardPart, How } from './board';
import { cutsOf } from './cuts';
import { addGrain, pencilShape } from './pencil';
import { engine, expected, scaleOf, thumbId, withPdf } from './pdf';
import { linesOf as textLines, TypedPages, typedOn, type Placed } from './typed';

type Matrix = [number, number, number, number, number, number];
const POINT = 72 / 96;   // PDF points per page unit, on plain paper
const n = (v: number) => (Math.round(v * 100) / 100).toString();
const rgb = (color: string) => {
  const c = color.startsWith('#') ? [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16) / 255) : fromHsl(color);
  return `${c.map(v => (Math.round(v * 1000) / 1000).toString()).join(' ')} rg\n`;
};
function fromHsl(color: string) {
  const [h, s, l] = color.match(/[\d.]+/g)!.map(Number), a = s / 100 * Math.min(l / 100, 1 - l / 100);
  return [0, 8, 4].map(k => { const t = (k + h / 30) % 12; return l / 100 - a * Math.max(-1, Math.min(t - 3, 9 - t, 1)); });
}

/** Writes an outline in the language of PDF pages. */
class Shape implements Path {
  out: string[] = [];
  private open = false;
  moveTo(x: number, y: number) { this.out.push(`${n(x)} ${n(y)} m`); this.open = true; }
  lineTo(x: number, y: number) { this.out.push(`${n(x)} ${n(y)} l`); }
  arc(x: number, y: number, r: number, from: number, to: number) {
    const parts = Math.max(1, Math.ceil(Math.abs(to - from) / (Math.PI / 2) - 1e-6)), step = (to - from) / parts, k = 4 / 3 * Math.tan(step / 4) * r;
    const at = (a: number) => [Math.cos(a), Math.sin(a)];
    let [c, s] = at(from);
    if (this.open) this.lineTo(x + r * c, y + r * s); else this.moveTo(x + r * c, y + r * s);
    for (let i = 1; i <= parts; i++) {
      const [c2, s2] = at(from + step * i);
      this.out.push(`${n(x + r * c - k * s)} ${n(y + r * s + k * c)} ${n(x + r * c2 + k * s2)} ${n(y + r * s2 - k * c2)} ${n(x + r * c2)} ${n(y + r * s2)} c`);
      c = c2; s = s2;
    }
  }
  closePath() { this.out.push('h'); this.open = false; }
}

/** `wide` and `tall` are the size of a sheet, which some papers fit themselves to. A whiteboard is `endless`: its dots go on in all directions, and are further apart on a very big page. */
function paperShapes(paper: Paper, box: Box, wide = box.x1, tall = box.y1, endless = false) {
  let gap = gapOf(paper);
  if (endless && gap) while ((box.x1 - box.x0) * (box.y1 - box.y0) / gap ** 2 > 20_000) gap *= 2;
  const look = PAPER[paper.color], w = box.x1 - box.x0, h = box.y1 - box.y0, rules = rulesOf(paper, wide, tall);
  const area = `${n(box.x0)} ${n(box.y0)} ${n(w)} ${n(h)} re\n`, out = [`q\n${area}W n\n${rgb(look.page)}${area}f\n`];
  if (rules) {
    for (const strong of [false, true]) {
      const lines: string[] = [];
      for (let top = Math.floor(box.y0 / tall) * tall; top < box.y1 - 1; top += tall)
        for (const r of rules) if (!!r.strong === strong && top + r.y < box.y1 && top + r.y + (r.down ? r.long : 1) > box.y0) lines.push(`${n(r.x)} ${n(top + r.y)} ${r.down ? `0.9 ${n(r.long)}` : `${n(r.long)} 0.9`} re\n`);
      if (lines.length) out.push(rgb(strong ? look.strong : look.rule), ...lines, 'f\n');
    }
  } else if (gap) {
    out.push(rgb(look.rule));
    const first = (v: number) => Math.max(endless ? -Infinity : 1, Math.ceil(v / gap)) * gap;
    if (paper.pattern === 'dotted') {
      for (let y = first(box.y0); y < box.y1; y += gap) for (let x = first(box.x0); x < box.x1; x += gap) out.push(`${n(x - 0.8)} ${n(y - 0.8)} 1.6 1.6 re\n`);
    } else {
      for (let y = first(box.y0); y < box.y1; y += gap) out.push(`${n(box.x0)} ${n(y)} ${n(w)} 0.9 re\n`);
      if (paper.pattern === 'grid') for (let x = first(box.x0); x < box.x1; x += gap) out.push(`${n(x)} ${n(box.y0)} 0.9 ${n(h)} re\n`);
    }
    out.push('f\n');
  }
  return `${out.join('')}Q\n`;
}
/** The name of the look that makes a fill see-through. */
const tintName = (rec: StrokeRec, page: PageRec) => `InkoveTint${Math.round(tintOf(rec, page.paper.color) * 100)}`;
function inkShapes(inks: Ink[], page: PageRec, area: Box, grain: Set<number>) {
  const out = [`q\n${n(area.x0)} ${n(area.y0)} ${n(area.x1 - area.x0)} ${n(area.y1 - area.y0)} re\nW n\n`];
  let marker = false, color = '';
  for (const ink of layered(inks)) {
    const { rec } = ink;
    if (!hits(ink.box, area)) continue;
    if (rec.src) continue;   // pictures are added on their own
    if (isFill(rec)) {
      const shape = new Shape(), tint = rec.fill === 'tint';
      fillPath(rec, shape);
      out.push(`q ${tint ? `/${tintName(rec, page)} gs\n` : ''}${rgb(shownColor(tint ? rec.color : rec.fill!, page.paper.color))}${shape.out.join('\n')}\nf\nQ\n`);
      continue;
    }
    if (rec.pen === 'marker' && !marker) { out.push(`q /${page.paper.color === 'dark' ? 'InkoveSoft' : 'InkoveMarker'} gs\n`); marker = true; }
    if (rec.pen !== 'marker' && marker) { out.push('Q\n'); marker = false; color = ''; }
    if (rec.pen === 'pencil') { out.push(pencilShape(ink, rgb(shownColor(rec.color, page.paper.color)), () => new Shape(), s => s.out.join('\n'), grain)); continue; }
    if (rec.color !== color) out.push(rgb(shownColor(color = rec.color, page.paper.color)));
    const shape = new Shape();
    if (isTape(rec)) traceTape(rec, shape); else for (const line of linesOf(rec)) trace(simplify(line, 0.06), rec.shape && line.length === 2 ? 1e4 : 3, shape);
    out.push(shape.out.join('\n'), '\nf\n');
  }
  return `${out.join('')}${marker ? 'Q\n' : ''}Q\n`;
}

/** The contents of the PDF, which readers show beside it: the names of the places on a whiteboard. */
function addContents(out: PDFDocument, entries: { title: string; dest: (PDFRef | string | number)[] }[]) {
  if (!entries.length) return;
  const { context } = out, root = context.nextRef(), refs = entries.map(() => context.nextRef());
  entries.forEach(({ title, dest }, i) => context.assign(refs[i], context.obj({ Title: PDFHexString.fromText(title), Parent: root, Dest: dest, ...(i > 0 && { Prev: refs[i - 1] }), ...(i < refs.length - 1 && { Next: refs[i + 1] }) })));
  context.assign(root, context.obj({ Type: 'Outlines', First: refs[0], Last: refs[refs.length - 1], Count: refs.length }));
  out.catalog.set(PDFName.of('Outlines'), root);
}

/** `pictures` counts slides that could only be added as a picture, and `tape` strips of tape, also when they were left out. `sheets` are the pages in the PDF, and `stray` the stray marks of a whiteboard that are not in it. */
export interface Exported { file: Blob; pictures: number; tape: number; sheets: number; stray: number }
/** Makes the PDF, with the tape or with what is under it. A whiteboard gets a page for each place, or one big page. */
export async function exportPdf(notebook: string, progress: (done: number, all: number) => void, stop: AbortSignal, withTape = true, how: How = 'places'): Promise<Exported> {
  const board = getItem(notebook)?.board ? await (await import('./board')).boardParts(notebook, how) : null, pages = board ? [board.parts[0].page] : await pagesOf(notebook), { Util } = await engine();
  const out = await PDFDocument.create(), { context } = out;
  out.setTitle(getItem(notebook)?.title || 'Untitled'); out.setCreator('Inkove'); out.setProducer('Inkove');
  const looks: [string, PDFRef][] = [
    ['InkoveMarker', context.register(context.obj({ Type: 'ExtGState', BM: 'Multiply' }))],
    ['InkoveSoft', context.register(context.obj({ Type: 'ExtGState', ca: 0.35 }))],
    ...[16, 22, 45].map((n): [string, PDFRef] => [`InkoveTint${n}`, context.register(context.obj({ Type: 'ExtGState', ca: n / 100 }))]),
  ];

  // Copy all slides of one file together, so that fonts and pictures they share are added once.
  // A slide that is used twice is copied on its own, because the two copies get different ink.
  const copies = new Map<string, PDFPage>(), seen = new Set<string>();
  for (const file of new Set(pages.flatMap(p => p.slide?.file ?? []))) {
    const mine = pages.filter(p => p.slide?.file === file);
    const once = mine.filter(p => { const k = `${file}:${p.slide!.page}`, fresh = !seen.has(k); seen.add(k); return fresh; }), again = mine.filter(p => !once.includes(p));
    try {
      const stored = await storedFile(file);
      if (!stored) continue;
      // The empty password opens files that anyone may read but that forbid changes.
      const source = await PDFDocument.load(await stored.bytes(), { password: stored.password ?? '', updateMetadata: false });
      if (await withPdf(file, doc => doc.getPermissions())) await sameSteps(source, file, once.map(p => p.slide!.page));
      for (const group of [once, ...again.map(p => [p])]) (await out.copyPages(source, group.map(p => p.slide!.page - 1))).forEach((copy, i) => copies.set(group[i].id, copy));
    } catch (error) { console.warn('Adding slides as pictures instead:', error); }
  }

  // Pictures on the pages, each added to the file once. PDF files only hold PNG and JPEG.
  const embedded = new Map<string, PDFImage | null>();
  const imageFor = async (id: string) => {
    if (!embedded.has(id)) {
      let image: PDFImage | null = null;
      try {
        const f = await storedFile(id);
        if (f) image = f.type === 'image/jpeg' ? await out.embedJpg(await f.bytes()) : f.type === 'image/png' ? await out.embedPng(await f.bytes()) : await out.embedPng(await asPng(f.blob()));
      } catch (error) { console.warn('A picture could not be added:', error); }
      embedded.set(id, image);
    }
    return embedded.get(id)!;
  };

  // A long page becomes several pages of the usual size.
  const parts: (BoardPart | { page: PageRec; from: number; to: number; area?: undefined })[] = board?.parts ?? [];
  const typed = new Map<string, Placed[]>(), text = new TypedPages(out);
  for (const page of pages) typed.set(page.id, await typedOn(page));
  if (!board) for (const page of pages) for (const cut of page.sheet && !page.slide ? cutsOf(page, [...(await strokesOf(page.id)).map(r => new Ink(r).box), ...textLines(typed.get(page.id)!)]) : [{ from: 0, to: page.h }]) parts.push({ page, ...cut });

  let pictures = 0, tape = 0, read = { page: '', strokes: [] as StrokeRec[] };
  const contents: Parameters<typeof addContents>[1] = [];
  for (const [i, part] of parts.entries()) {
    const { page, from, to } = part, on = part.area ? part : null;
    stop.throwIfAborted();
    progress(i, parts.length);
    if (read.page !== page.id) read = { page: page.id, strokes: await strokesOf(page.id) };
    // Of a place there is what lies in it, and nothing of its neighbours.
    const near = on?.only, lies = (b: Box) => !near || hits(b, near), all = on ? read.strokes.filter(r => lies(new Ink(r).box)) : read.strokes, strips = all.filter(isTape).length, inks = all.filter(r => withTape || !isTape(r)).map(r => new Ink(r)), { slide, w, h } = page, tall = slide ? h : sheetOf(page);
    tape += strips;
    let sheet = copies.get(page.id), place: Matrix = on ? [on.k, 0, 0, -on.k, -on.area.x0 * on.k, to * on.k] : [POINT, 0, 0, -POINT, 0, (from + tall) * POINT];   // page units to PDF points
    let shapes = '';
    if (slide && sheet) {
      place = await withPdf(slide.file, async doc => {
        const p = await doc.getPage(slide.page);
        return Util.inverseTransform(p.getViewport({ scale: scaleOf(p, slide, 1) }).transform) as Matrix;
      });
      out.addPage(sheet);
      if (w > slide.w || h > slide.h) {   // make the page larger, whichever way up it is stored
        const at = (x: number, y: number) => [place[0] * x + place[2] * y + place[4], place[1] * x + place[3] * y + place[5]];
        const [ax, ay] = at(0, 0), [bx, by] = at(w, h), box = [Math.min(ax, bx), Math.min(ay, by), Math.abs(bx - ax), Math.abs(by - ay)] as const;
        sheet.setMediaBox(...box); sheet.setCropBox(...box);
      }
    } else if (on) {
      sheet = out.addPage([(on.area.x1 - on.area.x0) * on.k, (to - from) * on.k]);
      const at = (x: number, y: number) => [Math.round(place[0] * x + place[4]), Math.round(place[3] * y + place[5])];
      for (const { title, box: b } of on.links) contents.push({ title, dest: b ? [sheet.ref, 'FitR', ...at(b.x0 - 24, b.y1 + 24), ...at(b.x1 + 24, b.y0 - 24)] : [sheet.ref, 'Fit'] });
    } else {
      sheet = out.addPage([w * POINT, tall * POINT]);
      if (slide) {
        pictures++;
        const jpeg = await picture(page);
        if (jpeg) sheet.drawImage(await out.embedJpg(jpeg), { x: 0, y: (h - slide.h) * POINT, width: slide.w * POINT, height: slide.h * POINT });
      }
    }
    const own = !slide && page.paper.file ? await imageFor(page.paper.file) : null, area: Box = on?.area ?? { x0: 0, y0: from, x1: w, y1: to };
    if (on) shapes += paperShapes(page.paper, area, undefined, undefined, true);
    else if (!slide) shapes += paperShapes(page.paper, { x0: 0, y0: from, x1: w, y1: from + tall }, w, tall);
    else if (w > slide.w) shapes += `${paperShapes(page.paper, { x0: slide.w, y0: 0, x1: w, y1: h })}${rgb(EDGE)}${n(slide.w)} 0 1 ${n(h)} re f\n`;
    else if (h > slide.h) shapes += `${paperShapes(page.paper, { x0: 0, y0: slide.h, x1: w, y1: h })}${rgb(EDGE)}0 ${n(slide.h)} ${n(w)} 1 re f\n`;
    if (own) {
      const b = ownBox(own, w, tall);
      shapes += `q ${n(b.w)} 0 0 ${n(-b.h)} ${n(b.x)} ${n(from + b.y + b.h)} cm ${sheet.node.newXObject('InkovePaper', own.ref).toString()} Do Q\n`;
    }
    for (const { rec, box } of inks) if (rec.src && hits(box, area)) {
      const image = await imageFor(rec.src), b = pictureBox(rec);
      const mx = (b.x0 + b.x1) / 2, my = (b.y0 + b.y1) / 2, c = Math.cos(rec.turn ?? 0), s = Math.sin(rec.turn ?? 0);
      const turn = rec.turn ? `${[c, s, -s, c, mx - mx * c + my * s, my - mx * s - my * c].map(v => v.toFixed(5)).join(' ')} cm ` : '';
      if (image) shapes += `q ${n(area.x0)} ${n(area.y0)} ${n(area.x1 - area.x0)} ${n(area.y1 - area.y0)} re W n ${turn}${n(b.x1 - b.x0)} 0 0 ${n(b.y0 - b.y1)} ${n(b.x0)} ${n(b.y1)} cm ${sheet.node.newXObject('InkovePicture', image.ref).toString()} Do Q\n`;
    }
    const grain = new Set<number>();
    const words = await text.shapes(sheet, typed.get(page.id)!.filter(p => lies({ x0: p.x, y0: p.y, x1: p.x + p.d.w, y1: p.y + p.d.h })), area), over = words ? inks.filter(i => isTape(i.rec)) : [];   // tape hides typed text too
    if (inks.length) shapes += inkShapes(inks, page, area, grain);
    shapes += words;
    if (over.length) shapes += inkShapes(over, page, area, grain);
    if (shapes) {
      const { ExtGState } = sheet.node.normalizedEntries();
      for (const [name, look] of looks) ExtGState.set(PDFName.of(name), look);
      addGrain(context, sheet, place, grain);
      sheet.node.addContentStream(context.register(context.flateStream(`q\n${place.map(v => v.toFixed(6)).join(' ')} cm\n${shapes}Q\n`)));
    }
    if (i % 4 === 3) await new Promise(r => setTimeout(r));   // let the screen update
  }
  progress(parts.length, parts.length);
  text.finish(); addContents(out, contents);
  const bytes = await out.save({ objectsPerTick: 200 });
  return { file: new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'application/pdf' }), pictures, tape, sheets: parts.length, stray: board?.stray ?? 0 };
}

/** A slide as a picture, for files that can be shown but not copied from. */
function picture({ slide }: PageRec) {
  return withPdf(slide!.file, async doc => {
    const page = await doc.getPage(slide!.page), canvas = document.createElement('canvas');
    const res = Math.min(2.2, Math.sqrt(8e6 / (slide!.w * slide!.h)));
    canvas.width = Math.round(slide!.w * res); canvas.height = Math.round(slide!.h * res);
    await page.render({ canvas, viewport: page.getViewport({ scale: scaleOf(page, slide!, res) }) }).promise;
    const jpeg = await new Promise<Blob | null>(r => canvas.toBlob(r, 'image/jpeg', 0.88));
    canvas.width = canvas.height = 0;
    return jpeg?.arrayBuffer() ?? null;
  }).catch(async (error: unknown) => {
    if (!expected(error)) console.error(error);
    return (await (await database()).get('thumbs', thumbId(slide!)))?.data ?? null;   // better than an empty page
  });
}

/** Unlocking a few unusual files gives empty pages and no error, so the result is compared with the original. */
async function sameSteps(unlocked: PDFDocument, file: string, pages: number[]) {
  const { read } = await engine(), { doc: copy } = await read((await unlocked.save()).slice().buffer);
  const steps = async (doc: PDFDocumentProxy, page: number) => (await (await doc.getPage(page)).getOperatorList()).fnArray.length;
  try {
    for (const page of pages) if (await steps(copy, page) !== await withPdf(file, doc => steps(doc, page))) throw new Error(`Page ${page} was not unlocked correctly.`);
  } finally { void copy.loadingTask.destroy(); }
}

/** A picture in another format, as PNG. */
async function asPng(picture: Blob) {
  const bitmap = await createImageBitmap(picture), c = document.createElement('canvas');
  c.width = bitmap.width; c.height = bitmap.height;
  c.getContext('2d')!.drawImage(bitmap, 0, 0); bitmap.close();
  const png = await new Promise<Blob | null>(r => c.toBlob(r, 'image/png'));
  c.width = c.height = 0;
  if (!png) throw new Error('The picture could not be turned into a PNG');
  return new Uint8Array(await png.arrayBuffer());
}
