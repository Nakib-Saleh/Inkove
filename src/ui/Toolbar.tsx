import { useEffect, useState } from 'react';
import { Brush, ChevronDown, Eraser, Highlighter, Lasso, Pencil, PenLine, PenTool, Plus, RectangleHorizontal, Sticker, Target, TextSelect, type LucideIcon } from 'lucide-react';
import type { Pen } from '../data/types';
import type { Taped } from '../ink/tape';
import { isPen, PEN_NAMES, sameLook, setPen, setTools, takeColor, useTakingColor, useTools, type Favourite, type Tool } from '../ink/tools';
import { anchorOf, notify, Popover, type Anchor } from './bits';

// Loaded on its own, right after the toolbar is there, so that the app starts as fast as without it. Not with `lazy`: React would show it a third of a second late.
let ToolMenu: typeof import('./PenOptions').default | null = null;
const loadMenu = async () => { ToolMenu = (await import('./PenOptions')).default; };

interface Entry { tool: Tool; label: string; icon: LucideIcon }
const TOOLS: Entry[] = [
  { tool: 'ball', label: 'Ballpoint', icon: PenLine }, { tool: 'fountain', label: 'Fountain pen', icon: PenTool },
  { tool: 'marker', label: 'Highlighter', icon: Highlighter }, { tool: 'eraser', label: 'Eraser', icon: Eraser }, { tool: 'lasso', label: 'Select with lasso', icon: Lasso },
  { tool: 'text', label: 'Select text on slides', icon: TextSelect },
];
/** Behind "More tools". The one chosen last stays in the bar, next to that button. */
const MORE: Entry[] = [
  { tool: 'brush', label: 'Brush pen', icon: Brush }, { tool: 'pencil', label: 'Pencil', icon: Pencil },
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

/** How big the dot of a favourite is. The thickest pens would not fit in the bar. */
const dot = (f: Favourite) => { const d = Math.min(24, 8 + 3 * f.size * (f.pen === 'brush' ? 0.4 : 1)); return { width: d, height: d }; };

export function Toolbar({ slides, lasso = true, tape = {}, onStickers }: { slides: boolean; lasso?: boolean; /** The tape that is open here. */ tape?: Taped; onStickers?: () => void }) {
  const t = useTools(), taking = useTakingColor(), [open, setOpen] = useState<Anchor | null>(null), [more, setMore] = useState<Anchor | null>(null);
  const pick = (tool: Tool, el: Element) => {
    setMore(null);
    if (tool !== t.tool || taking) { setTools({ tool }); setOpen(null); return; }
    setOpen(tool === 'text' || tool === 'laser' || open ? null : anchorOf(el));   // tap the chosen tool again to change it
  };
  const wanted = !!open, [, loaded] = useState(false);
  useEffect(() => {
    if (!ToolMenu) loadMenu().then(() => loaded(true), (error: unknown) => { console.error(error); if (wanted) notify('This part could not be loaded. Reload Inkove to change your pens.'); });
  }, [wanted]);
  useEffect(() => {
    if (!taking) return;
    notify('Tap anything on the page to take its colour');
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); takeColor(null); } };
    addEventListener('keydown', key, true);
    return () => { removeEventListener('keydown', key, true); notify(null); takeColor(null); };
  }, [taking]);
  const now: Favourite | null = isPen(t.tool) ? { ...t.pens[t.tool], pen: t.tool } : null;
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
      {t.favourites.length > 0 && <><span className="bar" /><div className="favs" role="group" aria-label="Favourites" style={{ '--n': t.favourites.length } as React.CSSProperties}>
        {t.favourites.map((f, i) => {
          const on = !!now && sameLook(f, now);
          return (
            <button key={i} className="fav" aria-label={`Favourite: ${labelOf(f.pen)}, ${f.color}`} title={labelOf(f.pen)} aria-pressed={on}
              onClick={e => { const { pen, ...look } = f; setMore(null); if (on && !taking) setOpen(open ? null : anchorOf(e.currentTarget)); else { setPen(pen, { shapes: false, ...look }); setOpen(null); } }}>
              <i className={f.pen} style={{ backgroundColor: f.color, ...(f.pen !== 'marker' && dot(f)) }} />
            </button>
          );
        })}
      </div></>}
      {more && <Popover anchor={more} onClose={() => setMore(null)} className="menu" label="More tools">
        {MORE.map(({ tool, label, icon: Icon }) => (
          <button key={tool} aria-pressed={tool === t.tool} onClick={() => { setTools({ tool, more: tool }); setMore(null); }}><Icon size={18} strokeWidth={1.75} />{label}</button>
        ))}
        {onStickers && <button onClick={() => { setMore(null); onStickers(); }}><Sticker size={18} strokeWidth={1.75} />Stickers</button>}
      </Popover>}
      {open && ToolMenu && <ToolMenu anchor={open} tape={tape} onClose={() => setOpen(null)} />}
    </div>
  );
}
