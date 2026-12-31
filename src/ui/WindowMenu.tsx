// The small menu of a window onto a notebook page, and choosing which part of the page it shows. Loaded when it is used first.
import './window-ui.css';
import { Suspense, useState } from 'react';
import { Copy, Crop, Maximize2, Send, X } from 'lucide-react';
import type { PageEditor } from '../text/editor';
import type { WindowView } from '../text/window';
import type { Box } from '../ink/stroke';
import { bookName, copyWindow, removeWindow, setWindow } from '../text/window-make';
import { getItem } from '../data/library';
import { notify, part as lazy, Popover, type Anchor } from './bits';
import { useSendItems } from './Desk';
import { PartDialog } from './WindowPick';

const PlacePick = lazy(() => import('./PlacePick'));

export interface WindowAt { view: WindowView; anchor: Anchor }
const SIZES: [string, number | undefined][] = [['Small', 40], ['Medium', 65], ['Full width', undefined]], ON_BOARD: typeof SIZES = [['Small', 40], ['Medium', 65], ['As written', undefined]];

export default function WindowMenu({ at, editor, reading, onOpen, onClose }: { at: WindowAt; editor: PageEditor; reading: boolean; onOpen: (book: string, page: string, box?: Box) => void; onClose: () => void }) {
  const { view, anchor } = at, { page, doc, dom } = view, [part, setPart] = useState(false), [wide, setWide] = useState(view.win.wide);
  const act = (f: () => void) => () => { onClose(); f(); }, sending = useSendItems(page ? () => view.win : undefined);
  const board = view.onBoard ? getItem(doc?.id ?? null) : undefined;
  if (part && board) return <Suspense fallback={null}><PlacePick book={board} onClose={onClose} onPick={({ area, place }) => { onClose(); setWindow(editor, dom, { area, place }); }} /></Suspense>;
  if (part && page && doc) return <PartDialog title="Choose the part to show" page={page} area={view.win.area} onClose={onClose} onPick={area => { onClose(); setWindow(editor, dom, { area }); }} />;
  return (
    <Popover anchor={anchor} onClose={onClose} className="menu window-menu" label="Window actions">
      {page && doc && <button onClick={act(() => onOpen(doc.id, page.id, view.onBoard))}><Maximize2 size={17} strokeWidth={1.75} />{board ? 'Open the whiteboard' : 'Open large'}</button>}
      {sending.map(s => <button key={s.label} onClick={act(s.run)}><Send size={17} strokeWidth={1.75} />{s.label}</button>)}
      {!reading && <>
        {page && doc && <>
          <button onClick={() => setPart(true)}><Crop size={17} strokeWidth={1.75} />{board ? 'Choose another place…' : 'Choose the part to show…'}</button>
          {!board && <button onClick={act(() => void copyWindow(editor, dom).catch(e => { console.error(e); notify('The page could not be copied.'); }))}><Copy size={17} strokeWidth={1.75} />Make a copy of the page</button>}
          <hr />
          <div className="choice" role="group" aria-label="Size">{(board ? ON_BOARD : SIZES).map(([label, w]) => <button key={label} aria-pressed={w === wide || (w === undefined && !wide)} onClick={() => { setWide(w); setWindow(editor, dom, { wide: w }); }}>{label}</button>)}</div>
          <hr />
        </>}
        <button onClick={act(() => {
          const name = page ? bookName(view.win) : '';
          removeWindow(editor, dom);
          notify(name ? `Taken off this page. It is still in "${name}".` : 'Taken off this page', { label: 'Undo', run: () => editor.undo() });
        })}><X size={17} strokeWidth={1.75} />Remove from this page</button>
      </>}
    </Popover>
  );
}
