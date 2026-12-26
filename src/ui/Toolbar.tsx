import { useEffect, useState } from 'react';
import { Brush, ChevronDown, Eraser, Highlighter, Lasso, Pencil, PenLine, PenTool, Plus, RectangleHorizontal, Sticker, Target, TextSelect, type LucideIcon } from 'lucide-react';
import type { Pen } from '../data/types';
import type { Taped } from '../ink/tape';
import { INK_COLORS, isPen, kindOf, MARKER_COLORS, PEN_NAMES, sameLook, setPen, setTools, SIZES, takeColor, TAPE_COLORS, useTakingColor, useTools, type Favourite, type Tool } from '../ink/tools';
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

/** Three colours a tap away, the same ones every time: black, blue and red for ink. */
const QUICK = { ink: [INK_COLORS[0], INK_COLORS[2], INK_COLORS[3]], marker: MARKER_COLORS.slice(0, 3), tape: TAPE_COLORS.slice(0, 3) };
const THICK = ['Thin', 'Medium', 'Thick'];

/** The pens drawn as pens, standing in a tray: the tip shows the colour, and the chosen one stands up. Others keep their icon. */
const BODY = '#f3f1ed', EDGE = 'rgba(0,0,0,.16)';
function PenArt({ tool, color }: { tool: Tool; color: string }) {
  const body = (x: number, w: number, y = 21) => <rect x={x} y={y} width={w} height={60 - y + 4} rx="2.5" fill={BODY} stroke={EDGE} strokeWidth="1" />;
  return (
    <svg viewBox="0 0 26 60" aria-hidden="true">
      {tool === 'ball' ? <><path d="M8 22L13 6l5 16z" fill="#e4e1dc" stroke={EDGE} /><path d="M11.7 10.2L13 6l1.3 4.2z" fill={color} />{body(7, 12)}<rect x="7.5" y="27" width="11" height="5" fill={color} /></>
        : tool === 'fountain' ? <><path d="M13 3c3.4 5 5 10.5 5 19H8c0-8.5 1.6-14 5-19z" fill="#d9c9a3" stroke={EDGE} /><path d="M13 7v9" stroke="rgba(0,0,0,.35)" /><circle cx="13" cy="16.5" r="1.2" fill="rgba(0,0,0,.35)" />{body(7, 12)}<rect x="7.5" y="21.5" width="11" height="38" rx="2" fill={color} /></>
        : tool === 'marker' ? <><path d="M8 13l9-5h1v14H8z" fill={color} stroke={EDGE} />{body(6, 14)}<rect x="6.5" y="28" width="13" height="9" fill={color} /></>
        : tool === 'pencil' ? <><path d="M8 22L13 6l5 16z" fill="#efcf9f" stroke={EDGE} /><path d="M11.5 10.8L13 6l1.5 4.8z" fill={color} /><rect x="8" y="21" width="10" height="43" fill={color} stroke={EDGE} /><path d="M11.3 21v43M14.7 21v43" stroke="rgba(255,255,255,.28)" /></>
        : tool === 'brush' ? <><path d="M13 2c3.6 5.5 4.6 11 4 20H9c-.6-9 .4-14.5 4-20z" fill={color} stroke={EDGE} /><rect x="8.5" y="21" width="9" height="6" fill="#c9c5bd" />{body(8.5, 9, 27)}</>
        : <><rect x="6" y="13" width="14" height="51" rx="3" fill={BODY} stroke={EDGE} /><path d="M6 25v-9a3 3 0 0 1 3-3h8a3 3 0 0 1 3 3v9z" fill="#f0a39c" stroke={EDGE} /></>}
    </svg>
  );
}
const DRAWN = new Set<Tool>(['ball', 'fountain', 'marker', 'pencil', 'brush', 'eraser']);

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
const sameColor = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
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
  const button = ({ tool, label, icon: Icon }: Entry) => DRAWN.has(tool)
    ? <button key={tool} className="tool pen" aria-label={label} title={label} aria-pressed={tool === t.tool} onClick={e => pick(tool, e.currentTarget)}><PenArt tool={tool} color={isPen(tool) ? t.pens[tool].color : ''} /></button>
    : <button key={tool} className="icon tool" aria-label={label} title={label} aria-pressed={tool === t.tool} onClick={e => pick(tool, e.currentTarget)}>
      <Icon size={20} strokeWidth={1.75} />{isPen(tool) && <i style={{ background: t.pens[tool].color }} />}
    </button>;
  // Beside the pens: three colours and three thicknesses, a tap away. When another tool is chosen they stay, faded, so that
  // nothing in the bar moves, and a tap on one goes back to the last pen with it. The eraser shows its own sizes there.
  const pen = isPen(t.tool) ? t.tool : t.lastPen, onPen = isPen(t.tool), erasing = t.tool === 'eraser', look = t.pens[pen];
  const sizes = erasing ? SIZES.eraser.slice(1, 4) : SIZES[pen].slice(1, 4), size = erasing ? t.eraser.size : look.size;
  const dim = onPen ? '' : ' dim';
  const setSize = (z: number) => { setMore(null); setOpen(null); if (erasing) setTools({ eraser: { ...t.eraser, size: z } }); else setPen(pen, { size: z }); };
  const quick = <div className="quick" role="group" aria-label={erasing ? 'Eraser sizes' : 'Quick colours and sizes'}>
    <span className="set">{QUICK[kindOf(pen)].map(c => <button key={c} className={`dot${dim}`} aria-label={`Quick colour ${c}`} aria-pressed={sameColor(look.color, c)} style={{ '--c': c } as React.CSSProperties}
      onClick={() => { setMore(null); setOpen(null); setPen(pen, { color: c }); }} />)}</span>
    <span className="set"><span className={`bar${dim}`} />
    {sizes.map((z, i) => <button key={`${erasing}${z}`} className={`size${erasing ? '' : dim}`} aria-label={`${THICK[i]} ${erasing ? 'eraser' : 'line'}`} aria-pressed={size === z} onClick={() => setSize(z)}><i style={{ width: 4 + i * 4, height: 4 + i * 4 }} /></button>)}</span>
  </div>;
  return (
    <div className="tools" role="toolbar" aria-label="Pens and tools">
      {TOOLS.filter(({ tool }) => (slides || tool !== 'text') && (lasso || tool !== 'lasso')).map(button)}
      {button(MORE.find(m => m.tool === t.more) ?? MORE[0])}
      <button className="icon more-tools" aria-label="More tools" title="More tools" aria-expanded={!!more} onClick={e => { setOpen(null); setMore(more ? null : anchorOf(e.currentTarget)); }}><ChevronDown size={17} strokeWidth={1.75} /></button>
      <span className="bar" />{quick}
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
