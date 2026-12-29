// Turns a PDF file into a notebook, or into more pages of one.
import { addPdfNotebook, getItem, lastPaper } from '../data/library';
import { besideSlide, Notebook } from '../data/notebook';
import { pagesOf } from '../data/db';
import { idOf, saveWith } from '../data/files';
import { newId, type NewFile, type Item, type PageRec, type ThumbRec } from '../data/types';
import { keepOutline, readOutline, type Outline } from './outline';
import { engine, makeThumb } from './pdf';

// Every slide gets about the same width, whatever size the file says. Then pens feel the same on all of them.
const UPRIGHT = 794, WIDE = 960;

interface Read { file: NewFile; pages: Omit<PageRec, 'id' | 'notebook' | 'order'>[]; cover: ThumbRec | null; outline: Outline | null }
/** A page for each page of the PDF. Null when the person gave up on the password. */
async function readPdf(file: File, askPassword: (wrong: boolean) => Promise<string | null>): Promise<Read | null> {
  const { read, PasswordException } = await engine();
  let open, password: string | undefined;
  while (!open) {
    try { open = await read({ size: file.size, read: (from, to) => file.slice(from, to).arrayBuffer() }, password); } catch (error) {
      if (!(error instanceof PasswordException)) throw new Error(`"${file.name}" could not be read as a PDF.`, { cause: error });
      const answer = await askPassword(password !== undefined);
      if (answer === null) return null;
      password = answer;
    }
  }
  const { doc, during } = open;
  try { return await during((async () => {
    const id = await idOf(file);
    const paper = besideSlide(lastPaper());
    const pages: Read['pages'] = [];
    for (let i = 1; i <= doc.numPages; i++) {
      const size = (await doc.getPage(i)).getViewport({ scale: 1 }), w = size.width > size.height ? WIDE : UPRIGHT, h = Math.round(w * size.height / size.width * 100) / 100;
      pages.push({ w, h, paper, slide: { file: id, page: i, w, h } });
    }
    const cover = await makeThumb(doc, 1).catch(() => null);
    const outline = await readOutline(doc).catch((error: unknown) => { console.error(error); return null; });
    return { file: { id, name: file.name, data: file, ...(password !== undefined && { password }) }, pages, cover: cover && { id: `${id}:1`, data: cover }, outline };
  })()); } finally { void doc.loadingTask.destroy(); }
}

/** Makes a notebook with one page for each page of the PDF. `askPassword` gives null when the person gives up. */
export async function importPdf(file: File, parent: string | null, askPassword: (wrong: boolean) => Promise<string | null>): Promise<Item | null> {
  const got = await readPdf(file, askPassword);
  if (!got) return null;
  const item = await addPdfNotebook(file.name.replace(/\.pdf$/i, '').trim(), parent, got.file, got.pages, got.cover);
  if (item && got.outline) await keepOutline(got.file.id, got.outline);
  return item;
}

/** Adds a page for each page of the PDF at the end of a notebook. The pages added, or null. */
export async function appendPdf(file: File, notebook: string, askPassword: (wrong: boolean) => Promise<string | null>): Promise<PageRec[] | null> {
  const got = await readPdf(file, askPassword);
  if (!got || !getItem(notebook)) return null;
  const last = (await pagesOf(notebook)).at(-1)?.order ?? 0, made = got.pages.map((p, i): PageRec => ({ ...p, id: newId(), notebook, order: last + 1 + i }));
  const ok = await saveWith([got.file], ['pages', 'thumbs'], tx => {
    if (got.cover) void tx.objectStore('thumbs').put(got.cover);
    for (const p of made) void tx.objectStore('pages').put(p);
  });
  if (!ok) return null;
  if (got.outline) await keepOutline(got.file.id, got.outline);
  Notebook.wrote(made);
  return made;
}
