// The chosen tool, pens and favourites. Remembered on the device.
import { useSyncExternalStore } from 'react';
import type { Pen } from '../data/types';

/** `text` selects words on a slide, and `laser` points at something without writing. */
export type Tool = Pen | 'eraser' | 'lasso' | 'text' | 'laser';
/** With `shapes`, every line of this pen becomes a neat shape, also without holding it still. */
export interface PenLook { color: string; size: number; shapes?: boolean }
export interface Favourite extends PenLook { pen: Pen }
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

export const PEN_NAMES: Record<Pen, string> = { ball: 'Ballpoint', fountain: 'Fountain pen', brush: 'Brush pen', pencil: 'Pencil', marker: 'Highlighter', tape: 'Tape' };
const START: Tools = {
  tool: 'ball', lastPen: 'ball',
  pens: { ball: { color: '#1f1f1f', size: 1.3 }, fountain: { color: '#1f3a8a', size: 1.6 }, brush: { color: '#1f1f1f', size: 5 }, pencil: { color: '#6b7280', size: 1.6 }, marker: { color: '#ffe66b', size: 17 }, tape: { color: '#f2b8a0', size: 22 } },
  eraser: { whole: true, size: 9, only: 'all', back: false },
  lasso: { box: false, only: 'all' },
  writing: { hold: true, needHold: true, fill: 'tint', scribble: false, taps: true },
  favourites: [{ pen: 'ball', color: '#1f3a8a', size: 1.3 }, { pen: 'ball', color: '#d92d20', size: 1.3 }, { pen: 'marker', color: '#ffe66b', size: 17 }],
  more: 'tape',
};
function load(): Tools {
  try {
    const kept = JSON.parse(localStorage.getItem('tools') ?? '{}') as Partial<Tools>;
    // One level deeper, so that pens and settings that are new in this version are there too.
    return { ...START, ...kept, tool: !kept.tool || kept.tool === 'laser' ? START.tool : kept.tool, pens: { ...START.pens, ...kept.pens }, eraser: { ...START.eraser, ...kept.eraser }, lasso: { ...START.lasso, ...kept.lasso }, writing: { ...START.writing, ...kept.writing } };
  } catch { return START; }
}
let current = load();
const listeners = new Set<() => void>();
export const tools = () => current;
export function setTools(changes: Partial<Tools>) {
  current = { ...current, ...changes };
  if (isPen(current.tool)) current.lastPen = current.tool;
  localStorage.setItem('tools', JSON.stringify(current));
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
export const sameLook = (a: Favourite, b: Favourite) => a.pen === b.pen && a.color === b.color && a.size === b.size;
