// The chosen tool, pens and favourites. Remembered on the device.
import { useSyncExternalStore } from 'react';
import type { Pen } from '../data/types';

/** `text` selects words on a slide. */
export type Tool = Pen | 'eraser' | 'lasso' | 'text';
export interface PenLook { color: string; size: number }
export interface Favourite extends PenLook { pen: Pen }
export interface Tools {
  tool: Tool;
  pens: Record<Pen, PenLook>;
  eraser: { whole: boolean; size: number };
  favourites: Favourite[];
}

export const INK_COLORS = ['#1f1f1f', '#1f3a8a', '#2563eb', '#d92d20', '#15803d', '#ea580c', '#7c3aed', '#6b7280'];
export const MARKER_COLORS = ['#ffe66b', '#b9f2a1', '#a9dcff', '#ffc2dc', '#ffd0a1', '#d9c8ff'];
export const SIZES: Record<Pen | 'eraser', number[]> = {
  ball: [0.9, 1.3, 1.8, 2.7, 4.2],
  fountain: [1.1, 1.6, 2.2, 3.2, 5],
  marker: [8, 12, 17, 24, 34],
  eraser: [5, 9, 15, 26],
};

const START: Tools = {
  tool: 'ball',
  pens: { ball: { color: '#1f1f1f', size: 1.3 }, fountain: { color: '#1f3a8a', size: 1.6 }, marker: { color: '#ffe66b', size: 17 } },
  eraser: { whole: true, size: 9 },
  favourites: [{ pen: 'ball', color: '#1f3a8a', size: 1.3 }, { pen: 'ball', color: '#d92d20', size: 1.3 }, { pen: 'marker', color: '#ffe66b', size: 17 }],
};
function load(): Tools {
  try { return { ...START, ...JSON.parse(localStorage.getItem('tools') ?? '{}') as Partial<Tools> }; } catch { return START; }
}
let current = load();
const listeners = new Set<() => void>();
export const tools = () => current;
export function setTools(changes: Partial<Tools>) {
  current = { ...current, ...changes };
  localStorage.setItem('tools', JSON.stringify(current));
  listeners.forEach(f => f());
}
export const onTools = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; };
export const useTools = () => useSyncExternalStore(onTools, tools);

export const isPen = (t: Tool): t is Pen => t === 'ball' || t === 'fountain' || t === 'marker';
export const setPen = (pen: Pen, look: Partial<PenLook>) =>
  setTools({ tool: pen, pens: { ...current.pens, [pen]: { ...current.pens[pen], ...look } } });
export const sameLook = (a: Favourite, b: Favourite) => a.pen === b.pen && a.color === b.color && a.size === b.size;
