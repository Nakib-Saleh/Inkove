// Your own paper: makes a picture of a page of a PDF, or of a photo, to write on.
import { save } from '../data/db';
import type { Size } from '../data/notebook';
import { A4, idFor } from '../data/types';
import { engine } from './pdf';

/** The longest side of the stored picture. About 190 dots per inch on A4: sharp enough to print, and small enough to sync. */
const MOST = 2200;
export interface OwnPaper { file: string; size: Size }
export type Sheets = Awaited<ReturnType<typeof readSheets>>;

async function keep(canvas: HTMLCanvasElement, name: string, size: Size): Promise<OwnPaper> {
  const as = (type: string) => new Promise<Blob | null>(r => canvas.toBlob(r, type, 0.86));
  // Printed lines and text are smaller and sharper as a PNG, photos are smaller as a JPEG.
  const [png, jpeg] = [await as('image/png'), await as('image/jpeg')], best = png && (!jpeg || png.size < Math.max(jpeg.size * 1.4, 250_000)) ? png : jpeg;
  canvas.width = canvas.height = 0;
  if (!best) throw new Error('The paper could not be made.');
  const data = await best.arrayBuffer(), id = await idFor(data);
  if (!await save(['files'], tx => { void tx.objectStore('files').put({ id, name, data, type: best.type }); })) throw new Error('The paper could not be saved.');
  return { file: id, size };
}
// Between about A6 and A3, whatever the file says, so that pens feel the same on it.
function fitting(w: number, h: number): Size {
  const long = Math.max(w, h), k = Math.max(560, Math.min(1590, long)) / long;
  return { w: Math.round(w * k), h: Math.round(h * k) };
}
function sheet(w: number, h: number) {
  const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d')!;
  canvas.width = Math.max(1, Math.round(w)); canvas.height = Math.max(1, Math.round(h));
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingQuality = 'high';
  return { canvas, ctx };
}

export async function fromPicture(file: File): Promise<OwnPaper> {
  const picture = await createImageBitmap(file).catch(() => null);
  if (!picture) throw new Error(`"${file.name}" could not be read as a picture.`);
  const { width, height } = picture, k = Math.min(1, MOST / Math.max(width, height)), { canvas, ctx } = sheet(width * k, height * k);
  ctx.drawImage(picture, 0, 0, canvas.width, canvas.height); picture.close();
  return keep(canvas, file.name, width > height ? { w: A4.h, h: Math.round(A4.h * height / width) } : { w: A4.w, h: Math.round(A4.w * height / width) });
}

/** Opens a PDF to pick a page from. `askPassword` gives null when the person gives up. */
export async function readSheets(file: File, askPassword: (wrong: boolean) => Promise<string | null>) {
  const [data, { read, PasswordException }] = await Promise.all([file.arrayBuffer(), engine()]);
  let password: string | undefined;
  for (;;) {
    try {
      const doc = await read(data.slice(0), password).promise;
      const draw = async (number: number, long: number) => {
        const page = await doc.getPage(number), unit = page.getViewport({ scale: 1 }), viewport = page.getViewport({ scale: long / Math.max(unit.width, unit.height) }), { canvas } = sheet(viewport.width, viewport.height);
        await page.render({ canvas, viewport }).promise;
        return { canvas, unit };
      };
      return {
        pages: doc.numPages,
        small: async (number: number) => (await draw(number, 360)).canvas,
        use: async (number: number) => { const { canvas, unit } = await draw(number, MOST); return keep(canvas, file.name, fitting(unit.width * 96 / 72, unit.height * 96 / 72)); },
        close: () => { void doc.loadingTask.destroy(); },
      };
    } catch (error) {
      if (!(error instanceof PasswordException)) throw new Error(`"${file.name}" could not be read as a PDF.`, { cause: error });
      const answer = await askPassword(password !== undefined);
      if (answer === null) return null;
      password = answer;
    }
  }
}
