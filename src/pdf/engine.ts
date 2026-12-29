// PDF.js, set up for this app. Loaded only when a PDF is used, because it is large.
// The "legacy" build is the one that also runs in older versions of Safari.
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { PDFDocumentLoadingTask, PDFDocumentProxy } from 'pdfjs-dist';
import renderer from 'pdfjs-dist/legacy/build/pdf.renderer.min.mjs?url';
import worker from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';

// Reading the file and drawing its pages each happen on their own thread, so the pen never waits.
pdfjs.GlobalWorkerOptions.workerSrc = new URL(worker, location.href).href;
pdfjs.GlobalWorkerOptions.rendererSrc = new URL(renderer, location.href).href;

// Fonts and image decoders that some PDFs need. The build copies them next to the app.
const parts = new URL(import.meta.env.DEV ? '/node_modules/pdfjs-dist/' : `./pdf/${__PDFJS__}/`, location.href.split('#')[0]).href;
const fixed = { verbosity: 0, cMapUrl: `${parts}cmaps/`, standardFontDataUrl: `${parts}standard_fonts/`, wasmUrl: `${parts}wasm/`, iccUrl: `${parts}iccs/` };

/** Where a PDF is read from, piece by piece. */
export interface Source { size: number; read: (from: number, to: number) => Promise<ArrayBuffer> }
/** A PDF up to this size, as most slides are, is read at once: that is a little quicker. */
const WHOLE = 32 << 20;
/** An open PDF. `during` has to be around everything that is done with it: PDF.js waits forever for a piece that can't be read, and `during` then fails. */
export interface Reading { doc: PDFDocumentProxy; during: <T>(work: Promise<T>) => Promise<T>; broken: Promise<never> }
/** Opens a PDF. Of a big one, only the pieces that are needed are read. An ArrayBuffer is empty afterwards. */
export async function read(from: Source | ArrayBuffer, password?: string): Promise<Reading> {
  const all = from instanceof ArrayBuffer ? from : from.size <= WHOLE ? await from.read(0, from.size) : null;
  let fail: (error: unknown) => void = () => {}, task: PDFDocumentLoadingTask;
  const broken = new Promise<never>((_, no) => { fail = no; }), during = <T>(work: Promise<T>) => Promise.race([work, broken]);
  broken.catch(() => {});
  if (all) task = pdfjs.getDocument({ data: new Uint8Array(all), password, ...fixed });
  else {
    const { size, read } = from as Source, way = new pdfjs.PDFDataRangeTransport(size, null);
    let over = false;
    way.abort = () => { over = true; };
    way.requestDataRange = (a, b) => void read(a, b).then(piece => { if (!over) way.onDataRange(a, new Uint8Array(piece)); }).catch((error: unknown) => { fail(error); void task.destroy(); });
    task = pdfjs.getDocument({ range: way, rangeChunkSize: 1 << 18, disableAutoFetch: true, disableStream: true, password, ...fixed });
  }
  return { doc: await during(task.promise), during, broken };
}
export const { PasswordException, Util } = pdfjs;
