// PDF.js, set up for this app. Loaded only when a PDF is used, because it is large.
// The "legacy" build is the one that also runs in older versions of Safari.
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import renderer from 'pdfjs-dist/legacy/build/pdf.renderer.min.mjs?url';
import worker from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';

// Reading the file and drawing its pages each happen on their own thread, so the pen never waits.
pdfjs.GlobalWorkerOptions.workerSrc = new URL(worker, location.href).href;
pdfjs.GlobalWorkerOptions.rendererSrc = new URL(renderer, location.href).href;

// Fonts and image decoders that some PDFs need. The build copies them next to the app.
const parts = new URL(import.meta.env.DEV ? '/node_modules/pdfjs-dist/' : `./pdf/${__PDFJS__}/`, location.href.split('#')[0]).href;
export const read = (data: ArrayBuffer, password?: string) => pdfjs.getDocument({
  data: new Uint8Array(data), password, verbosity: 0,
  cMapUrl: `${parts}cmaps/`, standardFontDataUrl: `${parts}standard_fonts/`, wasmUrl: `${parts}wasm/`, iccUrl: `${parts}iccs/`,
});
export const { PasswordException, Util } = pdfjs;
