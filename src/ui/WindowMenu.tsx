// The small menu of a window onto a notebook page, and choosing which part of the page it shows. Loaded when it is used first.
import './window-ui.css';
import { useState } from 'react';
import { Copy, Crop, Maximize2, Send, X } from 'lucide-react';
import type { PageEditor } from '../text/editor';
import type { WindowView } from '../text/window';
import { bookName, copyWindow, removeWindow, setWindow } from '../text/window-make';
import { notify, Popover, type Anchor } from './bits';
import { useSendItems } from './Desk';
import { PartDialog } from './WindowPick';

export interface WindowAt { view: WindowView; anchor: Anchor }
const SIZES: [string, number | undefined][] = [['Small', 40], ['Medium', 65], ['Full width', undefined]];

export default function WindowMenu({ at, editor, reading, onOpen, onClose }: { at: WindowAt; editor: PageEditor; reading: boolean; onOpen: (book: string, page: string) => void; onClose: () => void }) {
  const { view, anchor } = at, { page, doc, dom } = view, [part, setPart] = useState(false), [wide, setWide] = useState(view.win.wide);
  const act = (f: () => void) => () => { onClose(); f(); }, sending = useSendItems(page ? () => view.win : undefined);
  if (part && page && doc) return <PartDialog title="Choose the part to show" page={page} area={view.win.area} onClose={onClose} onPick={area => { onClose(); setWindow(editor, dom, { area }); }} />;
  return (
    <Popover anchor={anchor} onClose={onClose} className="menu window-menu" label="Window actions">
      {page && doc && <button onClick={act(() => onOpen(doc.id, page.id))}><Maximize2 size={17} strokeWidth={1.75} />Open large</button>}
      {sending.map(s => <button key={s.label} onClick={act(s.run)}><Send size={17} strokeWidth={1.75} />{s.label}</button>)}
      {!reading && <>
        {page && doc && <>
          <button onClick={() => setPart(true)}><Crop size={17} strokeWidth={1.75} />Choose the part to show…</button>
          <button onClick={act(() => void copyWindow(editor, dom).catch(e => { console.error(e); notify('The page could not be copied.'); }))}><Copy size={17} strokeWidth={1.75} />Make a copy of the page</button>
          <hr />
          <div className="choice" role="group" aria-label="Size">{SIZES.map(([label, w]) => <button key={label} aria-pressed={w === wide || (w === undefined && !wide)} onClick={() => { setWide(w); setWindow(editor, dom, { wide: w }); }}>{label}</button>)}</div>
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
