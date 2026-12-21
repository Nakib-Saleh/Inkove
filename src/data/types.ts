export type Pen = 'ball' | 'fountain' | 'marker';
export type Pattern = 'blank' | 'lined' | 'grid' | 'dotted';
export type PaperColor = 'white' | 'cream' | 'dark';
export interface Paper { pattern: Pattern; color: PaperColor }

/** A folder, a handwritten notebook or a typed page in the library. Pages can also be inside pages. */
export interface Item {
  id: string;
  kind: 'folder' | 'notebook' | 'page';
  parent: string | null;
  title: string;
  order: number;
  created: number;
  updated: number;
  /** When it was moved to the trash, or null. */
  trashed: number | null;
  /** Paper used for new pages. Notebooks only. */
  paper?: Paper;
  /** True for a notebook that was made from a PDF. */
  pdf?: boolean;
  /** Where the pen writes on a typed page. Pages without it write in the page. */
  ink?: InkStyle;
}
/** In the empty space between the text, on paper beside it, or on a pad that pops up. */
export type InkStyle = 'page' | 'beside' | 'popup';

/** A PDF page shown on a sheet. It fills the sheet from the top left corner; any room left over is paper for notes. */
export interface Slide { file: string; page: number; w: number; h: number }

/** One sheet of a notebook. Sizes are in page units: 96 to the inch, so A4 is 794 x 1123. */
export interface PageRec { id: string; notebook: string; order: number; w: number; h: number; paper: Paper; slide?: Slide }

/** An imported PDF or picture, exactly as it was. Its id is made from its contents, so the same file is stored only once. */
export interface FileRec { id: string; name: string; data: ArrayBuffer; password?: string; type?: string }
/** A small JPEG of a slide. It can always be made again. */
export interface ThumbRec { id: string; data: ArrayBuffer }

/** What is on a typed page, in the shape that `src/text/schema.ts` describes. `files` lists the pictures in it, and `jots` the handwriting that is not in the text itself. */
export interface DocRec { id: string; doc: DocJson; files: string[]; jots?: Jot[] }
/** Handwriting that belongs to a place in the text. `to` is what it holds on to: a word, the start of a line, or a block without text such as a formula. `side` puts it on the paper beside the text. */
export interface Jot { id: string; pos: number; to: 'word' | 'line' | 'block'; side: boolean; strokes: StrokeRec[] }
export interface DocJson { type: string; attrs?: Record<string, unknown>; content?: DocJson[]; text?: string; marks?: { type: string; attrs?: Record<string, unknown> }[] }
/** The words on a typed page, for searching, and how it starts, for its cover. `ink` is true when there is handwriting to show there. They can always be made again. */
export interface TextRec { id: string; text: string; start: string; ink?: boolean }

/** One pen stroke. `pts` holds x, y and width for every point, in page units. */
export interface StrokeRec {
  id: string;
  page: string;
  order: number;
  pen: Pen;
  color: string;
  size: number;
  pts: Float32Array;
  /** Set for a picture instead of a stroke: the id of the stored file. Its `pts` are two corners. */
  src?: string;
}

export const A4 = { w: 794, h: 1123 };
export const newId = () => crypto.randomUUID();
/** An id made from a file's contents. */
export const idFor = async (data: ArrayBuffer) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', data))].map(b => b.toString(16).padStart(2, '0')).join('').slice(0, 40);
