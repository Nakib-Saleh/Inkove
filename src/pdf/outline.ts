// The contents list that is inside a PDF. Read once, then kept on the device next to the small pictures of
// its pages: it can always be read again, so it isn't synced or backed up.
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { database, save } from '../data/db';
import { MissingPdf, withPdf } from './pdf';

/** How deep it is, the page of the PDF counted from 1, and the title. */
export type Outline = [level: number, page: number, title: string][];
const MOST = 3000, DEEPEST = 6, idOf = (file: string) => `${file}:contents`;
type Entry = Awaited<ReturnType<PDFDocumentProxy['getOutline']>>[number];

export async function readOutline(doc: PDFDocumentProxy): Promise<Outline> {
  const out: Outline = [];
  const pageOf = async ({ dest }: Entry): Promise<number> => {
    try {
      const to: unknown = (typeof dest === 'string' ? await doc.getDestination(dest) : dest)?.[0];
      if (typeof to === 'number') return to + 1;
      const ref = to as Parameters<PDFDocumentProxy['getPageIndex']>[0] | undefined;
      return ref ? doc.cachedPageNumber(ref) ?? await doc.getPageIndex(ref) + 1 : 0;
    } catch { return 0; }   // it leads nowhere
  };
  const walk = async (entries: Entry[], level: number) => {
    for (const e of entries) {
      if (out.length >= MOST) return;
      const title = e.title.replace(/\s+/g, ' ').trim().slice(0, 200), at = out.length, page = await pageOf(e);
      out.push([level, page, title || 'Untitled']);
      if (level < DEEPEST) await walk(e.items as Entry[], level + 1);
      if (!page) { if (out[at + 1]?.[1]) out[at][1] = out[at + 1][1]; else out.splice(at, 1); }   // a heading that only holds others
    }
  };
  await walk(await doc.getOutline() ?? [], 0);
  return out;
}
export const keepOutline = (file: string, list: Outline) => save(['thumbs'], tx => { void tx.objectStore('thumbs').put({ id: idOf(file), data: new TextEncoder().encode(JSON.stringify(list)).buffer as ArrayBuffer }); });
/** The contents of a stored PDF. Empty when it has none. */
export async function outlineOf(file: string): Promise<Outline> {
  const kept = await (await database()).get('thumbs', idOf(file));
  if (kept) return JSON.parse(new TextDecoder().decode(kept.data)) as Outline;
  try {
    const list = await withPdf(file, readOutline);
    void keepOutline(file, list);
    return list;
  } catch (error) { if (!(error instanceof MissingPdf)) console.error(error); return []; }
}
