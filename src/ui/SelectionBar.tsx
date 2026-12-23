// The bar next to handwriting chosen with the lasso, in notebooks and on typed pages.
import { lazy, Suspense, useRef, useState } from 'react';
import { ClipboardPaste, Copy, CopyPlus, Link, Sticker, Trash2 } from 'lucide-react';
import type { Selection } from '../ink/surface';
import { INK_COLORS } from '../ink/tools';
import type { StrokeRec } from '../data/types';
import { IconButton, notify } from './bits';
import { Swatches } from './Toolbar';

export interface Chosen { duplicate(): void; copy(): void; remove(): void; recolor(color: string): void; chosenStrokes(): StrokeRec[]; setLink(link: string | undefined): void }
const LinkDialog = lazy(() => import('./LinkDialog'));
async function keep(strokes: StrokeRec[]) {
  const { keepSticker } = await import('../data/stickers');
  if (await keepSticker(strokes)) notify('Saved to your stickers. You find them under "More tools".');
}

/** Keeps a small bar next to something on the page, and inside its parent, below `top`. */
export function nextTo({ x, y, w, h }: Selection['rect'], parent?: HTMLElement | null, half = 130, top = 0) {
  const wide = parent?.clientWidth ?? 800, tall = parent?.clientHeight ?? 600, above = y - 54 > top + 8 ? y - 54 : y + h + 64 < tall ? y + h + 14 : top + 10;
  return { left: Math.max(half, Math.min(wide - half, x + w / 2)), top: Math.max(top + 10, Math.min(tall - 60, above)) };
}

export function SelectionBar({ sel, act, top = 0 }: { sel: Selection; act: () => Chosen; top?: number }) {
  const [colors, setColors] = useState(false), [linking, setLinking] = useState(false), ref = useRef<HTMLDivElement>(null);
  return (
    <div ref={ref} className="selbar" role="toolbar" aria-label="Selected ink" style={nextTo(sel.rect, ref.current?.parentElement, 130, top)}>
      {sel.ink && <button className="icon" aria-label="Colour" title="Colour" aria-pressed={colors} onClick={() => setColors(!colors)}><i className="dot" style={{ background: sel.color ?? 'conic-gradient(#d92d20, #ea580c, #15803d, #2563eb, #7c3aed, #d92d20)' }} /></button>}
      <IconButton icon={CopyPlus} label="Duplicate" onClick={() => act().duplicate()} />
      <IconButton icon={Copy} label="Copy" onClick={() => act().copy()} />
      <IconButton icon={Sticker} label="Save as sticker" onClick={() => void keep(act().chosenStrokes()).catch(console.error)} />
      <IconButton icon={Link} label="Link" pressed={!!sel.link} onClick={() => setLinking(true)} />
      <IconButton icon={Trash2} label="Delete" onClick={() => act().remove()} />
      {colors && <div className="under"><Swatches colors={INK_COLORS} value={sel.color} onPick={c => act().recolor(c)} /></div>}
      {linking && <Suspense fallback={null}><LinkDialog now={sel.link} onPick={to => act().setLink(to)} onClose={() => setLinking(false)} /></Suspense>}
    </div>
  );
}

export const PasteButton = ({ onPaste, top = 12 }: { onPaste: () => void; top?: number }) =>
  <button className="paste" style={{ top }} onClick={onPaste}><ClipboardPaste size={17} strokeWidth={1.75} />Paste</button>;
