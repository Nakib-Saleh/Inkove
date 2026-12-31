/** `tape` covers what is under it, until it is tapped. */
export type Pen = 'ball' | 'fountain' | 'brush' | 'pencil' | 'marker' | 'tape';
export type Pattern = 'blank' | 'lined' | 'grid' | 'dotted' | 'cornell' | 'music';
export type PaperColor = 'white' | 'cream' | 'dark';
/** `gap` is how far apart the lines are, medium when it is not set. `file` is a stored picture used as paper, for your own paper. */
export interface Paper { pattern: Pattern; color: PaperColor; gap?: 'narrow' | 'wide'; file?: string }

/** A folder, a handwritten notebook, a typed page or a database in the library. Pages and notebooks can also be inside pages. The rows of a database are the pages inside it. */
export interface Item {
  id: string;
  kind: 'folder' | 'notebook' | 'page' | 'base';
  parent: string | null;
  title: string;
  order: number;
  created: number;
  updated: number;
  /** When it was moved to the trash, or null. */
  trashed: number | null;
  /** Paper used for new pages. Notebooks only. */
  paper?: Paper;
  /** Size of new pages, when it isn't A4 upright. Notebooks only. */
  size?: { w: number; h: number };
  /** True for a notebook that was made from a PDF. */
  pdf?: boolean;
  /** A whiteboard: a notebook with one page that has no edges. An older version shows the middle of it as an ordinary page. */
  board?: true;
  /** Where the pen writes on a typed page. Pages without it write in the page. */
  ink?: InkStyle;
  /** A template: it is only copied, and shows under Templates instead of in its folder. */
  template?: true;
  /** An emoji shown in place of the usual icon. Null when it was taken away. */
  icon?: string | null;
  /** A band across the top of a typed page: a colour (#rrggbb) or a picture (pic:…). Null when it was taken away. */
  cover?: string | null;
  /** The colour of a notebook's cover on the shelf. Without it the shelf shows its first page. */
  color?: string | null;
  /** When it was pinned to the top of the sidebar, or null. */
  pinned?: number | null;
  /** A folder linked to a folder on a computer, so that AI tools there can work on its notes: the name of that folder. Null once unlinked. */
  linked?: string | null;
  /** Kept out of linked folders, so no AI sees it. Null when that was taken back. */
  noAi?: true | null;
  /**
   * Details of a database's row. The part after the colon is the id of a field. Each has a name of its own on the item, because
   * every name on an item is synced separately: a date changed on one device and a status on another both stay. Null when it was cleared.
   */
  [detail: `p:${string}`]: Detail | null | undefined;
  /** The fields and the views of a database, by id. Null when it was deleted. */
  [field: `f:${string}`]: Field | null | undefined;
  [view: `v:${string}`]: BaseView | null | undefined;
}
export type Detail = string | number | boolean | string[];
export type FieldKind = 'text' | 'number' | 'choice' | 'choices' | 'date' | 'check' | 'link';
export interface Choice { id: string; name: string; color: string }
/** A field of a database. Dates are kept as '2026-12-23', and choices by their id. */
export interface Field { id: string; name: string; kind: FieldKind; order: number; choices?: Choice[]; width?: number }
/** One way of looking at a database. `by` is the field that a board is grouped by, or the date that a calendar uses. */
export interface BaseView {
  id: string; name: string; kind: 'table' | 'board' | 'calendar'; order: number; by?: string;
  sort?: { field: string; down?: true }[]; filter?: { field: string; is: 'has' | 'is' | 'not' | 'empty' | 'full' | 'before' | 'after'; value?: Detail }[]; hidden?: string[];
}
/** In the empty space between the text, on paper beside it, or on a pad that pops up. */
export type InkStyle = 'page' | 'beside' | 'popup';

/** A PDF page shown on a sheet. It fills the sheet from the top left corner; any room left over is paper for notes. */
export interface Slide { file: string; page: number; w: number; h: number }

/** One sheet of a notebook. Sizes are in page units: 96 to the inch, so A4 is 794 x 1123. */
export interface PageRec {
  id: string; notebook: string; order: number; w: number; h: number; paper: Paper; slide?: Slide;
  /** The name of its bookmark. */
  mark?: string;
  /** The page gets longer as it is written on. */
  grows?: true;
  /** How tall one sheet of it is, when it is longer than that: it gets longer by whole sheets, and is exported as sheets. */
  sheet?: number;
}

/** An imported PDF or picture, exactly as it was. Its id is made from its contents, so the same file is stored only once. A PDF has no type. */
export interface FileRec { id: string; name: string; data: ArrayBuffer; password?: string; type?: string }
/** One that is about to be stored. A big one is only read where it is written. `got`: another device gave it. */
export type NewFile = Omit<FileRec, 'data'> & { data: ArrayBuffer | Blob; got?: true };
/** What this device knows about a picture or a PDF. Small, so that all of them can be read at once. Ones from before version 7 of the database don't have it yet. */
export interface StoredRec {
  id: string; name: string; type?: string; password?: string; size: number;
  /** Where its contents are: a file of its own, or the database. `away`: not on this device. */
  at: 'own' | 'db' | 'away';
  /** When it came to this device, or left it. */
  came: number;
  /** It came from another device or from Drive, and was not added here. */
  got?: true;
  /** When something that was open here last showed it. */
  shown?: number;
  /** Someone took it off this device. It comes back when something that shows it is opened. */
  off?: true;
}
/** A small JPEG of a slide, or of a picture: then w and h are how big the picture itself is. They are shown while the file is not on this device.
 *  Or a PNG of a whole whiteboard, without its paper: `area` is the part of it that is shown, in page units, and `stamp` when the board had last changed. */
export interface ThumbRec { id: string; data: ArrayBuffer; w?: number; h?: number; area?: { x0: number; y0: number; x1: number; y1: number }; stamp?: number;
  /** For a whiteboard: which part of it is where on the picture. Groups that are far apart lie close together there. */
  parts?: { area: { x0: number; y0: number; x1: number; y1: number }; x: number; y: number; w: number; h: number }[] }

/** What is on a typed page, in the shape that `src/text/schema.ts` describes. `files` lists the pictures in it, and `jots` the handwriting that is not in the text itself. */
export interface DocRec { id: string; doc: DocJson; files: string[]; jots?: Jot[] }
/**
 * Handwriting that belongs to a place in the text. `to` is what it holds on to: a word, the start of a line, or a block without text such as a formula.
 * `side` puts it on the paper beside the text. `w` is set on a drawing that touches no words: how wide the text was, so that it shrinks where the text is narrower.
 */
export interface Jot { id: string; pos: number; to: 'word' | 'line' | 'block'; side: boolean; strokes: StrokeRec[]; w?: number }
export interface DocJson { type: string; attrs?: Record<string, unknown>; content?: DocJson[]; text?: string; marks?: { type: string; attrs?: Record<string, unknown> }[] }
/** The words on a typed page, for searching, and how it starts, for its cover. `ink` is true when there is handwriting to show there. They can always be made again. */
/** `links` are the ids of the items that the page links to or shows, and of the notebook pages it shows. */
export interface TextRec { id: string; text: string; start: string; ink?: boolean; links?: string[] }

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
  /** How far a picture is turned around its middle, in radians. */
  turn?: number;
  /** A neat shape. Its `pts` are its corners: two for a line or an arrow, the four corners of the box around an oval, and all corners of the others. */
  shape?: Shape;
  /** What a closed shape is filled with: `tint` is its own colour, see-through; anything else is a colour. */
  fill?: string;
  /** Where a tap on it goes: `#/notebook/<id>/<page>`, `#/page/<id>` or a web address. */
  link?: string;
  /** On a whiteboard: this picture stands for what its link leads to, and that is drawn in its place, live: a page of a notebook, or the
   *  part [x0, y0, x1, y1] of one, or anything as a card. The picture shows where that can't be: in older versions, and once it was deleted. */
  show?: 'page' | 'card' | number[];
  /** Only in memory, never stored with the ink: typed text chosen together with it. See `ink/typed.ts`. */
  typed?: BoxRec;
}
export type Shape = 'line' | 'arrow' | 'ellipse' | 'polygon';

/** Typed text on a notebook page. x, y and w are in page units, and it is as tall as the text needs: `h` is how tall that was last. */
export interface BoxRec { id: string; page: string; order: number; x: number; y: number; w: number; h: number; doc: DocJson; text: string; files?: string[] }
/** Handwriting, shapes and pictures kept to be used again. The strokes start at (0, 0). */
export interface StickerRec { id: string; order: number; w: number; h: number; strokes: StrokeRec[] }

export const A4 = { w: 794, h: 1123 };
/** How far a whiteboard goes in every direction, in page units: about a thousand pages. Further out, lines would lose their sharpness. */
export const BOARD_END = 1_000_000;
/** How tall a page is, or one sheet of it when it is a long page. */
export const sheetOf = (p: { h: number; sheet?: number }) => p.sheet ?? p.h;
export const newId = () => crypto.randomUUID();
/** An id made from a file's contents. */
export const idFor = async (data: ArrayBuffer) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', data))].map(b => b.toString(16).padStart(2, '0')).join('').slice(0, 40);
