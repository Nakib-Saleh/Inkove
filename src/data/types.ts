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
}

/** One sheet of a notebook. Sizes are in page units: 96 to the inch, so A4 is 794 x 1123. */
export interface PageRec { id: string; notebook: string; order: number; w: number; h: number; paper: Paper }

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
