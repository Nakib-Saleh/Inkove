// Pencil lines in an exported PDF: a shape for each darkness, filled with a small repeating pattern of grain.
import { PDFDict, PDFName, type PDFContext, type PDFPage, type PDFRef } from '@cantoo/pdf-lib';
import type { Ink } from '../ink/ink';
import { linesOf } from '../ink/ink';
import { darkness, grain, grainSize, shades, type Shades } from '../ink/pencil';
import { simplify, type Path } from '../ink/stroke';

const { side, fine } = grainSize, WIDE = side / fine;   // page units
/** One bit for each point: is there pencil on it. Each level is added to a file once, when it is used. */
const masks = new WeakMap<PDFContext, Map<number, PDFRef>>();
function maskOf(context: PDFContext, level: number) {
  let all = masks.get(context), ref = all?.get(level);
  if (!all) masks.set(context, all = new Map());
  if (!ref) {
    const points = grain(level), half = darkness(level) / 2, bits = new Uint8Array(side * side / 8).fill(255);
    points.forEach((v, i) => { if (v > half) bits[i >> 3] &= ~(128 >> (i & 7)); });   // 0 is painted
    all.set(level, ref = context.register(context.flateStream(bits, { Type: 'XObject', Subtype: 'Image', Width: side, Height: side, ImageMask: true, BitsPerComponent: 1 })));
  }
  return ref;
}

/** Writes one stroke. `color` is the line that sets its colour, which ends in "rg". */
export function pencilShape<P extends Path>({ rec }: Ink, color: string, make: () => P, text: (shape: P) => string, used: Set<number>) {
  const all: Shades<P> = shades(linesOf(rec).map(l => simplify(l, 0.06)), rec.size, 3, make);
  return all.map((shape, level) => { if (!shape) return ''; used.add(level); return `q /InkoveLead${level} gs /InkoveGrain cs ${color.replace(/rg\s*$/, '')}/InkoveGrain${level} scn\n${text(shape)}\nf Q\n`; }).join('');
}

/** Gives a page the patterns that its pencil lines use. `place` turns page units into the units of the PDF page. */
export function addGrain(context: PDFContext, sheet: PDFPage, place: number[], used: Set<number>) {
  if (!used.size) return;
  const { Resources, ExtGState } = sheet.node.normalizedEntries();
  const part = (name: string) => { const key = PDFName.of(name), there = Resources.lookupMaybe(key, PDFDict); if (there) return there; const made = context.obj({}); Resources.set(key, made); return made; };
  part('ColorSpace').set(PDFName.of('InkoveGrain'), context.obj(['Pattern', 'DeviceRGB']));
  for (const level of used) {
    const pattern = context.flateStream(`${WIDE} 0 0 ${-WIDE} 0 ${WIDE} cm /Grain Do`, {
      Type: 'Pattern', PatternType: 1, PaintType: 2, TilingType: 1, BBox: [0, 0, WIDE, WIDE], XStep: WIDE, YStep: WIDE, Matrix: place, Resources: { XObject: { Grain: maskOf(context, level) } },
    });
    part('Pattern').set(PDFName.of(`InkoveGrain${level}`), context.register(pattern));
    ExtGState.set(PDFName.of(`InkoveLead${level}`), context.obj({ Type: 'ExtGState', ca: Math.round(darkness(level) * 100) / 100 }));
  }
}
