// The chosen tool, pens and favourites. Remembered on the device.
import { useSyncExternalStore } from 'react';
import { keep } from '../data/keep';
import type { Pen } from '../data/types';

/** `text` selects words on a slide, and `laser` points at something without writing. */
export type Tool = Pen | 'eraser' | 'lasso' | 'text' | 'laser';
/** 0 is off, 1 light (the usual), 2 medium and 3 strong. */
export type Steady = 0 | 1 | 2 | 3;
export interface PenLook {
  color: string; size: number;
  steady: Steady;
  /** Sharp line ends, instead of round ones. */
  sharp: boolean;
  /** Fast lines get thinner. */
  speed: boolean;
  /** Leaning the pen over makes the line wider. */
  tilt: boolean;
  /** Always a straight line. Highlighter only. */
  straight: boolean;
  /** Every line of this pen becomes a neat shape, also without holding it still. */
  shapes?: boolean;
}
/** Favourites from before pens had settings only have a colour and a thickness. */
export interface Favourite extends Partial<PenLook> { pen: Pen; color: string; size: number }
type Kind = 'ink' | 'marker' | 'tape';
/** How shapes are filled when they are made: with a see-through tint, with the colour of the pen, or not. */
export type NewFill = 'tint' | 'solid' | 'none';
/** What the pen and the fingers do, from Settings. `needHold` off makes shapes of big lines without holding the pen still. */
export interface Writing { hold: boolean; needHold: boolean; fill: NewFill; scribble: boolean; taps: boolean }
/** What an eraser takes, and what the lasso chooses. */
export type EraseOnly = 'all' | 'ink' | 'marker';
export type PickOnly = 'all' | 'ink' | 'pictures';
export interface Tools {
  tool: Tool;
  /** The pen that was used last, to go back to after erasing. */
  lastPen: Pen;
  pens: Record<Pen, PenLook>;
  eraser: { whole: boolean; size: number; only: EraseOnly; back: boolean };
  lasso: { box: boolean; only: PickOnly };
  writing: Writing;
  favourites: Favourite[];
  /** The one that was last chosen under "More tools". */
  more: Tool;
  /** The colours to choose from, and the last ones that were written with. */
  colors: Record<Kind, string[]>;
  recent: Record<Kind, string[]>;
}

export const INK_COLORS = ['#1f1f1f', '#1f3a8a', '#2563eb', '#d92d20', '#15803d', '#ea580c', '#7c3aed', '#6b7280'];
export const MARKER_COLORS = ['#ffe66b', '#b9f2a1', '#a9dcff', '#ffc2dc', '#ffd0a1', '#d9c8ff'];
export const TAPE_COLORS = ['#f2b8a0', '#f6d58a', '#b5d8a6', '#a5cbe8', '#cdb8e6', '#c9c5bd'];
export const SIZES: Record<Pen | 'eraser', number[]> = {
  ball: [0.9, 1.3, 1.8, 2.7, 4.2],
  fountain: [1.1, 1.6, 2.2, 3.2, 5],
  brush: [2, 3.2, 5, 8, 13],
  pencil: [1.1, 1.6, 2.4, 3.6, 6],
  marker: [8, 12, 17, 24, 34],
  tape: [16, 22, 30, 44, 64],
  eraser: [5, 9, 15, 26],
};

/** The thinnest and thickest that the slider goes. */
export const RANGE: Record<Pen, [number, number]> = { ball: [0.5, 9], fountain: [0.6, 12], brush: [1, 30], pencil: [0.6, 14], marker: [4, 60], tape: [8, 80] };
export const PEN_NAMES: Record<Pen, string> = { ball: 'Ballpoint', fountain: 'Fountain pen', brush: 'Brush pen', pencil: 'Pencil', marker: 'Highlighter', tape: 'Tape' };
export const MOST_FAVOURITES = 10, MOST_COLORS = 23;
export const kindOf = (pen: Pen): Kind => pen === 'marker' || pen === 'tape' ? pen : 'ink';

const look = (color: string, size: number, more: Partial<PenLook> = {}): PenLook => ({ color, size, steady: 1, sharp: false, speed: true, tilt: false, straight: false, ...more });
const START: Tools = {
  tool: 'ball', lastPen: 'ball',
  pens: {
    ball: look('#1f1f1f', 1.3), fountain: look('#1f3a8a', 1.6, { sharp: true }), brush: look('#1f1f1f', 5, { sharp: true, tilt: true }),
    pencil: look('#4b5563', 1.6, { tilt: true }), marker: look('#ffe66b', 17), tape: look('#f2b8a0', 22),
  },
  eraser: { whole: true, size: 9, only: 'all', back: false },
  lasso: { box: false, only: 'all' },
  writing: { hold: true, needHold: true, fill: 'tint', scribble: false, taps: true },
  favourites: [{ pen: 'ball', color: '#1f3a8a', size: 1.3 }, { pen: 'ball', color: '#d92d20', size: 1.3 }, { pen: 'marker', color: '#ffe66b', size: 17 }],
  more: 'brush',
  colors: { ink: INK_COLORS, marker: MARKER_COLORS, tape: TAPE_COLORS },
  recent: { ink: [], marker: [], tape: [] },
};
/** The tools that are not a pen. */
const OTHERS: Tool[] = ['eraser', 'lasso', 'text', 'laser'];
/** Old settings lack what is new, and settings from a newer version can hold what this one doesn't know: only what fits is used. */
export function mend(kept: Partial<Tools>): Tools {
  const known = (t: unknown): t is Pen => typeof t === 'string' && Object.hasOwn(PEN_NAMES, t), list = (v: unknown): unknown[] => Array.isArray(v) ? v : [];
  const usable = (t: Tool | undefined, or: Tool) => t && (known(t) || OTHERS.includes(t)) ? t : or;
  const colors = (v: unknown) => [...new Set(list(v))].filter((c): c is string => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c));
  const fits = (f: unknown): f is Favourite => { const { pen, color, size } = (f ?? {}) as Favourite; return known(pen) && colors([color]).length === 1 && size > 0; };
  const pens = { ...START.pens };
  for (const pen of Object.keys(pens) as Pen[]) { const p = { ...pens[pen], ...kept.pens?.[pen] }; if (fits({ ...p, pen })) pens[pen] = p; }
  const both = (of: 'colors' | 'recent'): Record<Kind, string[]> => { const v = kept[of]; return { ink: v?.ink ? colors(v.ink) : START[of].ink, marker: v?.marker ? colors(v.marker) : START[of].marker, tape: v?.tape ? colors(v.tape) : START[of].tape }; };
  return {
    ...START, ...kept, pens, eraser: { ...START.eraser, ...kept.eraser }, lasso: { ...START.lasso, ...kept.lasso }, writing: { ...START.writing, ...kept.writing },
    tool: usable(kept.tool, START.tool), more: usable(kept.more, START.more), lastPen: known(kept.lastPen) ? kept.lastPen : START.lastPen,
    favourites: kept.favourites ? list(kept.favourites).filter(fits).slice(0, MOST_FAVOURITES) : START.favourites, colors: both('colors'), recent: both('recent'),
  };
}
function load(): Tools {
  try { return mend(JSON.parse(localStorage.getItem('tools') ?? '{}') as Partial<Tools>); } catch { return START; }
}
let current = load();
const listeners = new Set<() => void>();
export const tools = () => current;
export function setTools(changes: Partial<Tools>) {
  current = { ...current, ...changes };
  if (changes.tool) taker = null;
  if (isPen(current.tool)) current.lastPen = current.tool;
  keep('tools', JSON.stringify(current));
  listeners.forEach(f => f());
}
export const onTools = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; };
export const useTools = () => useSyncExternalStore(onTools, tools);

export const setWriting = (changes: Partial<Writing>) => setTools({ writing: { ...current.writing, ...changes } });
/** The eraser was lifted: back to the pen, if that was chosen. */
export function eraserLifted() { if (current.eraser.back && current.tool === 'eraser') setTools({ tool: current.lastPen }); }
export const isPen = (t: Tool): t is Pen => t in PEN_NAMES;
export const setPen = (pen: Pen, look: Partial<PenLook>) =>
  setTools({ tool: pen, pens: { ...current.pens, [pen]: { ...current.pens[pen], ...look } } });
/** Settings that a favourite doesn't have, because it is older than they are, don't count. */
export const sameLook = (a: Favourite, b: Favourite) => a.pen === b.pen && a.color === b.color && a.size === b.size
  && (['steady', 'sharp', 'speed', 'tilt', 'straight'] as const).every(k => a[k] === undefined || b[k] === undefined || a[k] === b[k]) && !a.shapes === !b.shapes;

/** Remembers a colour that was written with. */
export function wrote(pen: Pen, color: string) {
  const kind = kindOf(pen), { recent } = current;
  if (recent[kind][0] !== color) setTools({ recent: { ...recent, [kind]: [color, ...recent[kind].filter(c => c !== color)].slice(0, 16) } });
}

// Taking a colour from the page: the next tap on it gives its colour to this pen.
let taker: Pen | null = null;
export const takingColor = () => taker !== null;
export const useTakingColor = () => useSyncExternalStore(onTools, takingColor);
export const takeColor = (pen: Pen | null) => { taker = pen; listeners.forEach(f => f()); };
/** Null when nothing with a colour was tapped. */
export function tookColor(color: string | null) { const pen = taker; if (pen) { if (color) setPen(pen, { color }); else takeColor(null); } }
