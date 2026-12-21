// A block of handwriting in a typed page.
import type { NodeSpec } from 'prosemirror-model';
import type { StrokeRec } from '../data/types';

const pack = (list: StrokeRec[]) => JSON.stringify(list.map(s => ({ ...s, pts: Array.from(s.pts, v => Math.round(v * 100) / 100) })));
const unpack = (text: string | null) => { try { return (JSON.parse(text ?? '[]') as (Omit<StrokeRec, 'pts'> & { pts: number[] })[]).map(s => ({ ...s, pts: Float32Array.from(s.pts) })); } catch { return []; } };

/** `h` is how much room it takes on the page. `small` shows it as a little picture that opens in the pop-up. */
export const inkNode: NodeSpec = {
  attrs: { id: { default: '' }, strokes: { default: [] }, h: { default: 90 }, small: { default: false } },
  group: 'block', atom: true, selectable: true,
  parseDOM: [{ tag: 'div[data-ink]', getAttrs: d => ({ id: crypto.randomUUID(), strokes: unpack(d.getAttribute('data-ink')), h: Number(d.getAttribute('data-h')) || 90, small: d.hasAttribute('data-small') }) }],
  toDOM: n => ['div', { 'data-ink': pack(n.attrs.strokes as StrokeRec[]), 'data-h': String(n.attrs.h), ...(n.attrs.small && { 'data-small': '' }) }],
};
