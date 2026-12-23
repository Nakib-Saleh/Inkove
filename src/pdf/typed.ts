// Typed text of notebook pages in a PDF. What you see is a sharp picture, because the fonts every
// PDF reader has know no Bangla and no formulas, and adding fonts would make the file big. Over it
// lies the same text without a shape, so that it can be selected, copied and searched for.
import { PDFHexString, PDFName, type PDFDocument, type PDFPage, type PDFRef } from '@cantoo/pdf-lib';
import type { PageRec } from '../data/types';
import { boxesOf } from '../data/db';
import { boxOf, typedInk } from '../ink/typed';
import type { Box } from '../ink/stroke';
import type { Drawing } from '../text/box-paint';

export interface Placed { x: number; y: number; d: Drawing }
const RES = 3, EDGE = 6, n = (v: number) => (Math.round(v * 100) / 100).toString(), hex = (v: number, long: number) => v.toString(16).padStart(long, '0').toUpperCase();

/** Reads the typed text of a page, laid out as it is on the screen. */
export async function typedOn(page: PageRec): Promise<Placed[]> {
  const inks = (await boxesOf(page.id)).map(typedInk);
  if (!inks.length) return [];
  const all = await (await import('../text/box-paint')).drawingsOf(page, inks);
  return all.map((d, i) => { const { x, y } = boxOf(inks[i]); return { x, y, d }; });
}
/** Where its lines are, so that a long page is not cut through one. */
export const linesOf = (typed: Placed[]) => typed.flatMap(({ y, d }) => d.words.runs.map(r => ({ y0: y + r.box.y0, y1: y + r.box.y1 })));

/** Letters without a shape. A font of this kind is only a list of up to 255 letters, written into the file itself, so any letter can be in it. */
class Unseen {
  private codes = new Map<string, number>();
  private refs: PDFRef[] = [];
  constructor(private out: PDFDocument) {}
  code(letter: string) { let c = this.codes.get(letter); if (c === undefined) this.codes.set(letter, c = this.codes.size); return c; }
  font(i: number) { return this.refs[i] ??= this.out.context.nextRef(); }
  /** Writes the fonts, once all letters are known. */
  finish() {
    const { context } = this.out, letters = [...this.codes.keys()], blank = context.register(context.flateStream('1000 0 d0'));
    this.refs.forEach((ref, i) => {
      const mine = letters.slice(i * 255, i * 255 + 255), names = mine.map((_, k) => PDFName.of(`g${k + 1}`));
      const maps: string[] = [];
      for (let k = 0; k < mine.length; k += 100) { const part = mine.slice(k, k + 100); maps.push(`${part.length} beginbfchar\n${part.map((c, j) => `<${hex(k + j + 1, 2)}> <${[...Array(c.length).keys()].map(u => hex(c.charCodeAt(u), 4)).join('')}>`).join('\n')}\nendbfchar\n`); }
      const cmap = `/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CMapName /Inkove def\n/CMapType 2 def\n1 begincodespacerange\n<00> <FF>\nendcodespacerange\n${maps.join('')}endcmap\nCMapName currentdict /CMap defineresource pop\nend\nend`;
      const procs = context.obj({}); for (const name of names) procs.set(name, blank);
      context.assign(ref, context.obj({
        Type: 'Font', Subtype: 'Type3', FontBBox: [0, -250, 1000, 850], FontMatrix: [0.001, 0, 0, 0.001, 0, 0], FirstChar: 1, LastChar: mine.length, Widths: mine.map(() => 1000), Resources: {},
        Encoding: { Type: 'Encoding', Differences: [1, ...names] }, CharProcs: procs, ToUnicode: context.register(context.flateStream(cmap)),
      }));
    });
  }
}

export class TypedPages {
  private unseen: Unseen;
  constructor(private out: PDFDocument) { this.unseen = new Unseen(out); }
  /** What to write on a page of the PDF for the text in this part of a notebook page. */
  async shapes(sheet: PDFPage, typed: Placed[], area: Box) {
    const done: string[] = [];
    for (const { x, y, d } of typed) {
      const x0 = Math.max(area.x0, x - EDGE), x1 = Math.min(area.x1, x + d.w + EDGE), y0 = Math.max(area.y0, y - EDGE), y1 = Math.min(area.y1, y + d.h + EDGE), w = x1 - x0, h = y1 - y0;
      if (w <= 0 || h <= 0) continue;
      const png = await picture(d, x0 - x, y0 - y, w, h);
      if (png) done.push(`q ${n(w)} 0 0 ${n(-h)} ${n(x0)} ${n(y1)} cm ${sheet.node.newXObject('InkoveText', (await this.out.embedPng(png)).ref).toString()} Do Q\n`);
      const { text, runs } = d.words, used = new Map<number, string>(), said: string[] = [];
      for (const { from, to, box } of runs) {
        const middle = y + (box.y0 + box.y1) / 2, letters = [...text.slice(from, to).replace(/\s/g, ' ')], size = (box.y1 - box.y0) * 0.8;
        if (middle < y0 || middle > y1 || x + box.x0 > x1 || !letters.length) continue;
        // Every letter is as wide as the text is high; together they are made as wide as the line really is.
        said.push(`${n((box.x1 - box.x0) / (letters.length * size) * 100)} Tz 1 0 0 -1 ${n(x + box.x0)} ${n(y + box.y1 - size * 0.27)} Tm\n`);
        let now = -1, codes = '';
        const flush = () => { if (codes) said.push(`${used.get(now)!} ${n(size)} Tf ${PDFHexString.of(codes).toString()} Tj\n`); codes = ''; };
        for (const letter of letters) {
          const code = this.unseen.code(letter), font = Math.floor(code / 255);
          if (font !== now) { flush(); now = font; if (!used.has(font)) used.set(font, sheet.node.newFontDictionary('InkoveUnseen', this.unseen.font(font)).toString()); }
          codes += hex(code % 255 + 1, 2);
        }
        flush();
      }
      if (said.length) done.push(`BT 3 Tr\n${said.join('')}ET\n`);
    }
    return done.join('');
  }
  finish() { this.unseen.finish(); }
}
/** Part of a box as a picture that you can see through. */
async function picture(d: Drawing, x: number, y: number, w: number, h: number) {
  const c = document.createElement('canvas'), res = Math.min(RES, Math.sqrt(12e6 / (w * h)));
  c.width = Math.ceil(w * res); c.height = Math.ceil(h * res);
  const ctx = c.getContext('2d')!;
  ctx.setTransform(c.width / w, 0, 0, c.height / h, -x * c.width / w, -y * c.height / h);
  d.draw(ctx);
  const png = await new Promise<Blob | null>(r => c.toBlob(r, 'image/png'));
  c.width = c.height = 0;
  return png?.arrayBuffer() ?? null;
}
