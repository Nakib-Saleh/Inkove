// Turns a PDF file into a notebook.
import { addPdfNotebook, lastPaper } from '../data/library';
import { idFor, type Item, type PageRec } from '../data/types';
import { keepOutline, readOutline } from './outline';
import { engine, makeThumb } from './pdf';

// Every slide gets about the same width, whatever size the file says. Then pens feel the same on all of them.
const UPRIGHT = 794, WIDE = 960;

/** Makes a notebook with one page for each page of the PDF. `askPassword` gives null when the person gives up. */
export async function importPdf(file: File, parent: string | null, askPassword: (wrong: boolean) => Promise<string | null>): Promise<Item | null> {
  const [data, { read, PasswordException }] = await Promise.all([file.arrayBuffer(), engine()]);
  let doc, password: string | undefined;
  while (!doc) {
    // PDF.js takes the bytes it is given, so it gets a copy.
    try { doc = await read(data.slice(0), password).promise; } catch (error) {
      if (!(error instanceof PasswordException)) throw new Error(`"${file.name}" could not be read as a PDF.`, { cause: error });
      const answer = await askPassword(password !== undefined);
      if (answer === null) return null;
      password = answer;
    }
  }
  try {
    const id = await idFor(data);
    const last = lastPaper(), paper = last.color === 'dark' ? { ...last, color: 'white' as const } : last;
    const pages: Omit<PageRec, 'id' | 'notebook' | 'order'>[] = [];
    for (let i = 1; i <= doc.numPages; i++) {
      const size = (await doc.getPage(i)).getViewport({ scale: 1 }), w = size.width > size.height ? WIDE : UPRIGHT, h = Math.round(w * size.height / size.width * 100) / 100;
      pages.push({ w, h, paper, slide: { file: id, page: i, w, h } });
    }
    const cover = await makeThumb(doc, 1).catch(() => null);
    const outline = await readOutline(doc).catch((error: unknown) => { console.error(error); return null; });
    const item = await addPdfNotebook(file.name.replace(/\.pdf$/i, '').trim(), parent, { id, name: file.name, data, ...(password !== undefined && { password }) }, pages, cover && { id: `${id}:1`, data: cover });
    if (item && outline) await keepOutline(id, outline);
    return item;
  } finally { void doc.loadingTask.destroy(); }
}
