// The bar next to handwriting chosen with the lasso, in notebooks and on typed pages.
import { Suspense, useRef, useState } from 'react';
import { ArrowLeftToLine, ClipboardPaste, Copy, CopyPlus, Ellipsis, Image, Link, NotebookPen, PaintBucket, Sticker, Trash2 } from 'lucide-react';
import { useSendItems } from './Desk';
import type { Sending } from './open-on';
import type { StrokeRec } from '../data/types';
import { copyAsPicture } from '../ink/picture-of';
import type { Selection } from '../ink/surface';
import { INK_COLORS, useTools } from '../ink/tools';
import { anchorOf, IconButton, Menu, notify, part, type Anchor } from './bits';
import { Swatches } from './Toolbar';

export interface Chosen { duplicate(): void; copy(): void; remove(): void; recolor(color: string): void; refill(fill: string): void; chosenStrokes(): StrokeRec[]; setLink(link: string | undefined): void }
const LinkDialog = part(() => import('./LinkDialog'));
async function keep(all: StrokeRec[]) {
  const strokes = all.filter(s => !s.typed);   // stickers are made of ink and pictures: typed text in a notebook can't go on a typed page
  const { keepSticker } = await import('../data/stickers');
  if (await keepSticker(strokes)) notify(`Saved to your stickers${strokes.length < all.length ? ', without the typed text' : ''}. You find them under "More tools".`);
}

/** Keeps a small bar next to something on the page, and inside its parent, below `top`. */
export function nextTo({ x, y, w, h }: Selection['rect'], parent?: HTMLElement | null, half = 130, top = 0) {
  const wide = parent?.clientWidth ?? 800, tall = parent?.clientHeight ?? 600, above = y - 54 > top + 8 ? y - 54 : y + h + 64 < tall ? y + h + 14 : top + 10;
  return { left: Math.max(half, Math.min(wide - half, x + w / 2)), top: Math.max(top + 10, Math.min(tall - 60, above)) };
}

export function SelectionBar({ sel, act, top = 0, onKeep, onPut, send }: { sel: Selection; act: () => Chosen; top?: number; /** Moves the sketch that the chosen ink is in to a notebook. */ onKeep?: () => void; /** Puts it into the typed page beside. */ onPut?: () => void; /** What goes to another device with "Send to". */ send?: () => Sending | null }) {
  const palette = useTools().colors.ink, sending = useSendItems(send);
  const [open, setOpen] = useState<'colour' | 'fill' | null>(null), [more, setMore] = useState<Anchor | null>(null), [linking, setLinking] = useState(false), ref = useRef<HTMLDivElement>(null);
  const at = nextTo(sel.rect, ref.current?.parentElement, 130, top), up = at.top < sel.rect.y && at.top - top > 190;   // the choices open away from the shape, to see what they do
  return (
    <div ref={ref} className={up ? 'selbar up' : 'selbar'} role="toolbar" aria-label="Selected ink" style={at}>
      {sel.ink && <button className="icon" aria-label="Colour" title="Colour" aria-pressed={open === 'colour'} onClick={() => setOpen(open === 'colour' ? null : 'colour')}><i className="dot" style={{ background: sel.color ?? 'conic-gradient(#d92d20, #ea580c, #15803d, #2563eb, #7c3aed, #d92d20)' }} /></button>}
      {sel.fill !== undefined && <IconButton icon={PaintBucket} label="Fill" pressed={open === 'fill'} onClick={() => setOpen(open === 'fill' ? null : 'fill')} />}
      {onPut && <IconButton icon={ArrowLeftToLine} label="Put in the page" onClick={onPut} />}
      <IconButton icon={CopyPlus} label="Duplicate" onClick={() => act().duplicate()} />
      <IconButton icon={Copy} label="Copy" onClick={() => act().copy()} />
      <IconButton icon={Ellipsis} label="More actions" pressed={!!more} onClick={e => setMore(more ? null : anchorOf(e.currentTarget))} />
      <IconButton icon={Trash2} label="Delete" onClick={() => act().remove()} />
      {open === 'fill' && sel.fill !== undefined && <div className="under">
        <div className="choice" role="group" aria-label="Fill">{([['', 'No fill'], ['tint', 'See-through'], ['solid', 'Solid']] as const).map(([fill, label]) =>
          <button key={label} aria-pressed={fill === (sel.fill && sel.fill !== 'tint' ? 'solid' : sel.fill)} onClick={() => act().refill(fill === 'solid' ? sel.color ?? INK_COLORS[0] : fill)}>{label}</button>)}</div>
        {!!sel.fill && sel.fill !== 'tint' && <Swatches colors={palette} value={sel.fill} onPick={c => act().refill(c)} />}
      </div>}
      {sel.ink && open === 'colour' && <div className="under"><Swatches colors={palette} value={sel.color} onPick={c => act().recolor(c)} /></div>}
      {more && <Menu anchor={more} onClose={() => setMore(null)} items={[
        ...(sel.text ? [] : [{ label: 'Save as sticker', icon: Sticker, run: () => void keep(act().chosenStrokes()).catch(console.error) },
        { label: sel.link ? 'Change the link…' : 'Link to…', icon: Link, run: () => setLinking(true) }]),
        ...(onKeep ? [{ label: 'Move sketch to a notebook', icon: NotebookPen, run: onKeep }] : []),
        ...sending,
        { label: 'Copy as picture', icon: Image, run: () => void copyAsPicture(act().chosenStrokes()).then(() => notify('Copied as a picture'), e => { console.warn(e); notify('The picture could not be copied.'); }) },
      ]} />}
      {linking && <Suspense fallback={null}><LinkDialog now={sel.link} onPick={to => act().setLink(to)} onClose={() => setLinking(false)} /></Suspense>}
    </div>
  );
}

/** At the bottom, where the menus of the toolbar don't cover it. On a typed page the toolbar is there, and it goes to the top. */
export const PasteButton = ({ onPaste, top }: { onPaste: () => void; top?: number }) =>
  <button className="paste" style={top === undefined ? undefined : { top, bottom: 'auto' }} onClick={onPaste}><ClipboardPaste size={17} strokeWidth={1.75} />Paste</button>;
