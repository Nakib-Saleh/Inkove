export type Pen = 'ball' | 'fountain' | 'marker';
export type Pattern = 'blank' | 'lined' | 'grid' | 'dotted';
export type PaperColor = 'white' | 'cream' | 'dark';
export interface Paper { pattern: Pattern; color: PaperColor }

/** A folder or a notebook in the library. */
export interface Item {
  id: string;
  kind: 'folder' | 'notebook';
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
}

/** A PDF page shown on a sheet. It fills the sheet from the top left corner; any room left over is paper for notes. */
export interface Slide { file: string; page: number; w: number; h: number }

/** One sheet of a notebook. Sizes are in page units: 96 to the inch, so A4 is 794 x 1123. */
export interface PageRec { id: string; notebook: string; order: number; w: number; h: number; paper: Paper; slide?: Slide }

/** An imported PDF, exactly as it was. Its id is made from its contents, so the same file is stored only once. */
export interface FileRec { id: string; name: string; data: ArrayBuffer; password?: string }
/** A small JPEG of a slide. It can always be made again. */
export interface ThumbRec { id: string; data: ArrayBuffer }

/** One pen stroke. `pts` holds x, y and width for every point, in page units. */
export interface StrokeRec {
  id: string;
  page: string;
  order: number;
  pen: Pen;
  color: string;
  size: number;
  pts: Float32Array;
}

export const A4 = { w: 794, h: 1123 };
export const newId = () => crypto.randomUUID();
