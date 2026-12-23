// The options for shapes, the eraser and the lasso, in the menu of the toolbar.
import { Image, Lasso, Pencil, Shapes, SquareDashed } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { Pen } from '../data/types';
import { setPen, setTools, useTools, type EraseOnly, type PickOnly } from '../ink/tools';

/** Makes a pen that turns every line into a shape. */
export function ShapeRow({ pen }: { pen: Pen }) {
  const { pens } = useTools(), on = !!pens[pen].shapes;
  return <button className="line" role="switch" aria-checked={on} onClick={() => setPen(pen, { shapes: !on })}><Shapes size={17} strokeWidth={1.75} />Every line becomes a shape<i className="switch" /></button>;
}

const ERASE: [EraseOnly, string][] = [['all', 'All'], ['ink', 'Only ink'], ['marker', 'Only highlighter']];
export function EraserMore() {
  const { eraser } = useTools();
  return <>
    <div className="choice" role="group" aria-label="What to erase">{ERASE.map(([only, label]) => <button key={only} aria-pressed={eraser.only === only} onClick={() => setTools({ eraser: { ...eraser, only } })}>{label}</button>)}</div>
    <button className="line" role="switch" aria-checked={eraser.back} onClick={() => setTools({ eraser: { ...eraser, back: !eraser.back } })}>Back to the pen after erasing<i className="switch" /></button>
  </>;
}

const PICK: [PickOnly, string, LucideIcon | null][] = [['all', 'All', null], ['ink', 'Writing', Pencil], ['pictures', 'Pictures', Image]];
export function LassoMore() {
  const { lasso } = useTools(), set = (changes: Partial<typeof lasso>) => setTools({ lasso: { ...lasso, ...changes } });
  return <>
    <h3>Select</h3>
    <div className="choice" role="group" aria-label="How to select">
      <button aria-pressed={!lasso.box} onClick={() => set({ box: false })}><Lasso size={16} strokeWidth={1.75} />Free</button>
      <button aria-pressed={lasso.box} onClick={() => set({ box: true })}><SquareDashed size={16} strokeWidth={1.75} />Rectangle</button>
    </div>
    <div className="choice" role="group" aria-label="What to select">{PICK.map(([only, label, Icon]) => <button key={only} aria-pressed={lasso.only === only} onClick={() => set({ only })}>{Icon && <Icon size={16} strokeWidth={1.75} />}{label}</button>)}</div>
  </>;
}
