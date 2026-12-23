// The settings of a pen, the eraser or the lasso: tap the chosen tool again to open them.
import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, ChevronLeft, ChevronRight, Gauge, MoveDiagonal, Pipette, Plus, Slash, Star, type LucideIcon } from 'lucide-react';
import type { Pen } from '../data/types';
import { drawPreview } from '../ink/preview';
import { isPen, kindOf, MOST_COLORS, MOST_FAVOURITES, PEN_NAMES, RANGE, sameLook, setPen, setTools, SIZES, takeColor, useTools, type Favourite, type PenLook, type Steady } from '../ink/tools';
import { IconButton, Popover, type Anchor } from './bits';
import type { Taped } from '../ink/tape';
import { TapeButtons } from './TapeBar';
import { EraserMore, LassoMore, ShapeRow } from './ToolOptions';

/** Which settings each pen has, besides its thickness and colour. */
const HAS: Record<Pen, (keyof PenLook)[]> = {
  ball: ['steady', 'sharp', 'speed', 'tilt'], fountain: ['steady', 'sharp', 'speed', 'tilt'], brush: ['steady', 'sharp', 'speed', 'tilt'],
  pencil: ['steady', 'tilt'], marker: ['straight', 'steady'], tape: [],
};
const STEADY: [Steady, string][] = [[0, 'Off'], [1, 'Light'], [2, 'Medium'], [3, 'Strong']];

export default function ToolMenu({ anchor, tape, onClose }: { anchor: Anchor; tape: Taped; onClose: () => void }) {
  const { tool, eraser } = useTools();
  return (
    <Popover anchor={anchor} onClose={onClose} className="options" label="Tool options">
      {isPen(tool) && <PenOptions key={tool} pen={tool} tape={tape} onTake={() => { onClose(); takeColor(tool); }} />}
      {tool === 'eraser' && <>
        <h3>Eraser</h3>
        {([[true, 'Whole strokes'], [false, 'Only what you touch']] as const).map(([whole, label]) => (
          <button key={label} className="line" aria-pressed={eraser.whole === whole} onClick={() => setTools({ eraser: { ...eraser, whole } })}>
            <Check size={17} style={{ opacity: eraser.whole === whole ? 1 : 0 }} />{label}
          </button>
        ))}
        <Sizes of="eraser" value={eraser.size} onPick={size => setTools({ eraser: { ...eraser, size } })} />
        <EraserMore />
      </>}
      {tool === 'lasso' && <LassoMore />}
    </Popover>
  );
}

function PenOptions({ pen, tape, onTake }: { pen: Pen; tape: Taped; onTake: () => void }) {
  const t = useTools(), look = t.pens[pen], [more, setMore] = useState(false), has = (k: keyof PenLook) => HAS[pen].includes(k);
  const now: Favourite = { ...look, pen }, at = t.favourites.findIndex(f => sameLook(f, now)), full = t.favourites.length >= MOST_FAVOURITES;
  const set = (changes: Partial<PenLook>) => setPen(pen, changes);
  const star = () => setTools({ favourites: at < 0 ? [...t.favourites, now] : t.favourites.filter((_, i) => i !== at) });
  const shift = (by: number) => { const f = [...t.favourites]; f.splice(at + by, 0, ...f.splice(at, 1)); setTools({ favourites: f }); };
  const [low, high] = RANGE[pen], steps = Math.log(high / low);
  return <>
    <h3>{PEN_NAMES[pen]}</h3>
    {pen === 'tape' ? <p className="hint">Draw it over an answer. Tap the tape to look under it, and tap again to cover it.</p> : <Preview pen={pen} look={look} />}
    <Sizes of={pen} value={look.size} onPick={size => set({ size })} />
    <label className="slide">
      <input type="range" aria-label="Any thickness" min={0} max={100} step={1} value={Math.log(look.size / low) / steps * 100}
        onChange={e => { const size = low * Math.exp(Number(e.target.value) / 100 * steps); set({ size: Math.round(size * (size < 10 ? 10 : 1)) / (size < 10 ? 10 : 1) }); }} />
      <output>{look.size}</output>
    </label>
    <Colors pen={pen} value={look.color} onTake={onTake} more={more} />
    <div className="star">
      <button className="line" disabled={at < 0 && full} onClick={star}>
        <Star size={17} strokeWidth={1.75} fill={at < 0 ? 'none' : 'currentColor'} />{at >= 0 ? 'Remove favourite' : full ? `Favourites are full (${MOST_FAVOURITES})` : 'Add to favourites'}
      </button>
      {at >= 0 && t.favourites.length > 1 && <>
        <IconButton icon={ChevronLeft} size={18} label="Move this favourite left" disabled={at === 0} onClick={() => shift(-1)} />
        <IconButton icon={ChevronRight} size={18} label="Move this favourite right" disabled={at === t.favourites.length - 1} onClick={() => shift(1)} />
      </>}
    </div>
    {pen === 'tape' && <TapeButtons on={tape} />}
    <button className="line fold" aria-expanded={more} onClick={() => setMore(!more)}><ChevronDown size={17} strokeWidth={1.75} />{more ? 'Fewer settings' : 'More settings'}</button>
    {more && <div className="more">
      {has('straight') && <Switch icon={Slash} label="Always straight" on={look.straight} onChange={straight => set({ straight })} />}
      {has('speed') && <Switch icon={Gauge} label="Thinner when fast" on={look.speed} onChange={speed => set({ speed })} />}
      {has('tilt') && <Switch icon={MoveDiagonal} label={pen === 'pencil' ? 'Lean the pen to shade' : 'Wider when leaning'} on={look.tilt} onChange={tilt => set({ tilt })} />}
      {!look.straight && pen !== 'tape' && <ShapeRow pen={pen} />}
      {has('sharp') && <Choice label="Line ends" list={[[false, 'Round'], [true, 'Sharp']]} value={look.sharp} onPick={sharp => set({ sharp })} />}
      {has('steady') && !look.straight && <Choice label="Steadiness" list={STEADY} value={look.steady} onPick={steady => set({ steady })} />}
    </div>}
  </>;
}

function Sizes({ of, value, onPick }: { of: Pen | 'eraser'; value: number; onPick: (size: number) => void }) {
  const most = SIZES[of][SIZES[of].length - 1];
  return (
    <div className="sizes" role="group" aria-label="Thickness">
      {SIZES[of].map((s, i) => (
        <button key={s} aria-label={`Thickness ${i + 1} of ${SIZES[of].length}`} aria-pressed={s === value} onClick={() => onPick(s)}>
          <i style={{ width: 4 + 18 * s / most, height: 4 + 18 * s / most }} />
        </button>
      ))}
    </div>
  );
}

const Switch = ({ icon: Icon, label, on, onChange }: { icon: LucideIcon; label: string; on: boolean; onChange: (on: boolean) => void }) =>
  <button className="line" role="switch" aria-checked={on} onClick={() => onChange(!on)}><Icon size={17} strokeWidth={1.75} />{label}<i className="switch" /></button>;
function Choice<T extends string | number | boolean>({ label, list, value, onPick }: { label: string; list: [T, string][]; value: T; onPick: (v: T) => void }) {
  return <>
    <h4>{label}</h4>
    <div className="choice" role="group" aria-label={label}>{list.map(([v, name]) => <button key={name} aria-pressed={v === value} onClick={() => onPick(v)}>{name}</button>)}</div>
  </>;
}

function Preview({ pen, look }: { pen: Pen; look: PenLook }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => drawPreview(ref.current!, pen, look), [pen, look]);
  return <canvas className="preview" ref={ref} aria-hidden />;
}

function Colors({ pen, value, onTake, more }: { pen: Pen; value: string; onTake: () => void; more: boolean }) {
  const t = useTools(), kind = kindOf(pen), list = t.colors[kind], kept = list.includes(value), others = [...new Set([...(kept || t.recent[kind].includes(value) ? [] : [value]), ...t.recent[kind].filter(c => !list.includes(c))])].slice(0, 6);
  const keep = (colors: string[]) => setTools({ colors: { ...t.colors, [kind]: colors } }), use = (color: string) => setPen(pen, { color });
  /** The picker tells every colour on the way to the chosen one, so each of them starts again from how the list was: one is added at the end, or put in the place of the changed one. */
  const start = useRef({ list, at: -1 });
  const picked = (color: string) => {
    const { list, at } = start.current;
    use(color);
    if (at >= 0) keep([...new Set(list.with(at, color))]); else if (list.length < MOST_COLORS) keep(list.includes(color) ? list : [...list, color]);
  };
  const picker = (label: string, at: number) => <input type="color" aria-label={label} value={value} onClick={() => { start.current = { list, at }; }} onChange={e => picked(e.target.value)} />;
  const swatch = (c: string) => <button key={c} aria-label={`Colour ${c}`} aria-pressed={c === value} style={{ '--c': c } as React.CSSProperties} onClick={() => use(c)} />;
  return <>
    <div className="swatches">
      {list.map(swatch)}
      {list.length < MOST_COLORS && <label className="custom" title="Add a colour"><Plus size={16} />{picker('Any colour', -1)}</label>}
      <button className="take" aria-label="Take a colour from the page" title="Take a colour from the page" onClick={onTake}><Pipette size={17} strokeWidth={1.75} /></button>
    </div>
    {others.length > 0 && <><h4>Recent</h4><div className="swatches">{others.map(swatch)}</div></>}
    {more && <div className="row this-color">
      {kept ? <>
        <label className="plain">Change colour{picker('Change this colour', list.indexOf(value))}</label>
        <button className="plain" onClick={() => keep(list.filter(c => c !== value))}>Remove colour</button>
      </> : <button className="plain" disabled={list.length >= MOST_COLORS} onClick={() => keep([...list, value])}>Keep this colour</button>}
    </div>}
  </>;
}
