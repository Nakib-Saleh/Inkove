import { useState } from 'react';
import { Check, ChevronDown, Eraser, Highlighter, Lasso, PenLine, PenTool, Plus, RectangleHorizontal, Star, Sticker, Target, TextSelect, type LucideIcon } from 'lucide-react';
import type { Pen } from '../data/types';
import { INK_COLORS, isPen, MARKER_COLORS, PEN_NAMES, sameLook, setPen, setTools, SIZES, TAPE_COLORS, useTools, type Favourite, type Tool } from '../ink/tools';
import { TapeButtons } from './TapeBar';
import { anchorOf, Popover, type Anchor } from './bits';
import { EraserMore, LassoMore, ShapeRow } from './ToolOptions';

interface Entry { tool: Tool; label: string; icon: LucideIcon }
const TOOLS: Entry[] = [
  { tool: 'ball', label: 'Ballpoint', icon: PenLine }, { tool: 'fountain', label: 'Fountain pen', icon: PenTool },
  { tool: 'marker', label: 'Highlighter', icon: Highlighter }, { tool: 'eraser', label: 'Eraser', icon: Eraser }, { tool: 'lasso', label: 'Select with lasso', icon: Lasso },
  { tool: 'text', label: 'Select text on slides', icon: TextSelect },
];
/** Behind "More tools". The one chosen last stays in the bar, next to that button. */
const MORE: Entry[] = [
  { tool: 'tape', label: 'Tape', icon: RectangleHorizontal }, { tool: 'laser', label: 'Laser pointer', icon: Target },
];
const labelOf = (pen: Pen) => PEN_NAMES[pen];

export function Swatches({ colors, value, onPick }: { colors: string[]; value: string | null; onPick: (color: string) => void }) {
  const custom = value !== null && !colors.includes(value);
  return (
    <div className="swatches">
      {colors.map(c => <button key={c} aria-label={`Colour ${c}`} aria-pressed={c === value} style={{ '--c': c } as React.CSSProperties} onClick={() => onPick(c)} />)}
      <label className={custom ? 'custom on' : 'custom'} style={custom ? { '--c': value } as React.CSSProperties : undefined} title="Any colour">
        {!custom && <Plus size={16} />}<input type="color" aria-label="Any colour" value={value ?? '#1f1f1f'} onChange={e => onPick(e.target.value)} />
      </label>
    </div>
  );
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

export function Toolbar({ slides, lasso = true, onStickers }: { slides: boolean; lasso?: boolean; onStickers?: () => void }) {
  const t = useTools(), [open, setOpen] = useState<Anchor | null>(null), [more, setMore] = useState<Anchor | null>(null);
  const pick = (tool: Tool, el: Element) => {
    setMore(null);
    if (tool !== t.tool) { setTools({ tool }); setOpen(null); return; }
    setOpen(tool === 'text' || tool === 'laser' || open ? null : anchorOf(el));   // tap the chosen tool again to change it
  };
  const now: Favourite | null = isPen(t.tool) ? { pen: t.tool, ...t.pens[t.tool] } : null;
  const starred = !!now && t.favourites.some(f => sameLook(f, now));
  const button = ({ tool, label, icon: Icon }: Entry) => (
    <button key={tool} className="icon tool" aria-label={label} title={label} aria-pressed={tool === t.tool} onClick={e => pick(tool, e.currentTarget)}>
      <Icon size={20} strokeWidth={1.75} />{isPen(tool) && <i style={{ background: t.pens[tool].color }} />}
    </button>
  );
  return (
    <div className="tools" role="toolbar" aria-label="Pens and tools">
      {TOOLS.filter(({ tool }) => (slides || tool !== 'text') && (lasso || tool !== 'lasso')).map(button)}
      {button(MORE.find(m => m.tool === t.more) ?? MORE[0])}
      <button className="icon more-tools" aria-label="More tools" title="More tools" aria-expanded={!!more} onClick={e => { setOpen(null); setMore(more ? null : anchorOf(e.currentTarget)); }}><ChevronDown size={17} strokeWidth={1.75} /></button>
      {t.favourites.length > 0 && <span className="bar" />}
      {t.favourites.map(f => (
        <button key={`${f.pen}${f.color}${f.size}`} className="fav" aria-label={`Favourite: ${labelOf(f.pen)}, ${f.color}`} title={labelOf(f.pen)}
          aria-pressed={!!now && sameLook(f, now)} onClick={() => setPen(f.pen, f)}>
          <i className={f.pen} style={{ background: f.color, ...(f.pen !== 'marker' && { width: 8 + 3 * f.size, height: 8 + 3 * f.size }) }} />
        </button>
      ))}
      {more && <Popover anchor={more} onClose={() => setMore(null)} className="menu" label="More tools">
        {MORE.map(({ tool, label, icon: Icon }) => (
          <button key={tool} aria-pressed={tool === t.tool} onClick={() => { setTools({ tool, more: tool }); setMore(null); }}><Icon size={18} strokeWidth={1.75} />{label}</button>
        ))}
        {onStickers && <button onClick={() => { setMore(null); onStickers(); }}><Sticker size={18} strokeWidth={1.75} />Stickers</button>}
      </Popover>}
      {open && <Popover anchor={open} onClose={() => setOpen(null)} className="options" label="Tool options">
        {now && <>
          <h3>{labelOf(now.pen)}</h3>
          <Sizes of={now.pen} value={now.size} onPick={size => setPen(now.pen, { size })} />
          <Swatches colors={now.pen === 'marker' ? MARKER_COLORS : now.pen === 'tape' ? TAPE_COLORS : INK_COLORS} value={now.color} onPick={color => setPen(now.pen, { color })} />
          {now.pen === 'tape' ? <><p className="hint">Draw it over an answer. Tap the tape to look under it, and tap again to cover it.</p><TapeButtons /></> : <><ShapeRow pen={now.pen} />
          <button className="line" disabled={!starred && t.favourites.length >= 6}
            onClick={() => setTools({ favourites: starred ? t.favourites.filter(f => !sameLook(f, now)) : [...t.favourites, now] })}>
            <Star size={17} strokeWidth={1.75} fill={starred ? 'currentColor' : 'none'} />{starred ? 'Remove from favourites' : t.favourites.length >= 6 ? 'Favourites are full (6)' : 'Add to favourites'}
          </button></>}
        </>}
        {t.tool === 'eraser' && <>
          <h3>Eraser</h3>
          {([[true, 'Whole strokes'], [false, 'Only what you touch']] as const).map(([whole, label]) => (
            <button key={label} className="line" aria-pressed={t.eraser.whole === whole} onClick={() => setTools({ eraser: { ...t.eraser, whole } })}>
              <Check size={17} style={{ opacity: t.eraser.whole === whole ? 1 : 0 }} />{label}
            </button>
          ))}
          <Sizes of="eraser" value={t.eraser.size} onPick={size => setTools({ eraser: { ...t.eraser, size } })} />
          <EraserMore />
        </>}
        {t.tool === 'lasso' && <LassoMore />}
      </Popover>}
    </div>
  );
}
