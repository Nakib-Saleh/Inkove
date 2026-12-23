// What the pen and the fingers do, in Settings. Kept on this device.
import { setWriting, useTools, type NewFill, type Writing } from '../ink/tools';

const FILLS: [NewFill, string][] = [['tint', 'See-through'], ['solid', 'Solid'], ['none', 'No fill']];

export function WritingSettings() {
  const { writing: w } = useTools();
  const row = (name: 'hold' | 'needHold' | 'taps' | 'scribble', label: string, hint: string, disabled = false) => (
    <button className="line setting" role="switch" aria-label={label} aria-checked={w[name]} disabled={disabled} onClick={() => setWriting({ [name]: !w[name] } as Partial<Writing>)}><span>{label}<small>{hint}</small></span><i className="switch" /></button>
  );
  return (
    <section>
      <h3>Writing</h3>
      {row('hold', 'Draw and hold to make shapes', 'Draw a line, box, triangle, circle or arrow and keep the pen still at the end.')}
      {row('needHold', 'Only when I hold the pen still', 'Turn this off to make shapes of big drawings as soon as the pen lifts.', !w.hold)}
      <p className="label" id="new-fill">Fill of new shapes</p>
      <div className="choice" role="group" aria-labelledby="new-fill">{FILLS.map(([fill, label]) => <button key={fill} aria-pressed={w.fill === fill} onClick={() => setWriting({ fill })}>{label}</button>)}</div>
      {row('taps', 'Tap with fingers to undo', 'Two fingers undo, three fingers redo.')}
      {row('scribble', 'Scribble to erase', 'Scribble back and forth over handwriting to delete it.')}
    </section>
  );
}
