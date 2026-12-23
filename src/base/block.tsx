// A database inside a typed page. It is the same database as on its own screen, not a copy.
import './base.css';
import { createRoot } from 'react-dom/client';
import { Maximize2, Redo2, Undo2 } from 'lucide-react';
import { inTrash, useItem } from '../data/library';
import { follow } from '../route';
import { IconButton } from '../ui/bits';
import { useReading } from '../ui/reading';
import { Base } from './Base';
import { BaseName } from './BaseView';
import { redo, undo, useUndo } from './data';

function Block({ id, page, scroller }: { id: string; page: string; scroller: HTMLElement }) {
  const base = useItem(id), reading = useReading(page), { canUndo, canRedo } = useUndo(id);
  if (!base || inTrash(base)) return null;
  return <div className="base base-small">
    <div className="base-top">
      {reading ? <div className="base-name"><b>{base.title || 'Untitled'}</b></div> : <BaseName base={base} />}
      {!reading && (canUndo || canRedo) && <><IconButton icon={Undo2} size={18} label="Undo in this database" disabled={!canUndo} onClick={() => undo(id)} /><IconButton icon={Redo2} size={18} label="Redo in this database" disabled={!canRedo} onClick={() => redo(id)} /></>}
      <IconButton icon={Maximize2} size={18} label="Open the database" onClick={() => follow({ at: 'base', id }, page)} />
    </div>
    <Base base={base} small reading={reading} scroller={scroller} />
  </div>;
}
/** Shows a database in `dom`. Gives how to take it away. */
export function mount(dom: HTMLElement, id: string, page: string) {
  const root = createRoot(dom), scroller = dom.closest<HTMLElement>('.text-scroll') ?? document.documentElement;
  root.render(<Block id={id} page={page} scroller={scroller} />);
  // Not at once: this can be asked for while React is drawing the page around it.
  return () => queueMicrotask(() => root.unmount());
}
