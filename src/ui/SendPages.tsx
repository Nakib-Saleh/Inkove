// The window for copying or moving pages to another notebook. Loaded when it is used first.
import { useState } from 'react';
import { NotebookPen } from 'lucide-react';
import { inTrash, trail, useItems } from '../data/library';
import type { Notebook } from '../data/notebook';
import { copyPages, movePages } from '../data/send-pages';
import { follow } from '../route';
import { count, Dialog, notify, prompt } from './bits';
import { ItemIcon, nameOf } from './items';

export default function SendPages({ doc, ids, move, place, onClose, onDone }: { doc: Notebook; ids: string[]; move: boolean; place: () => unknown; onClose: () => void; onDone: () => void }) {
  const all = useItems(), [text, setText] = useState(''), [busy, setBusy] = useState(false), what = count(ids.length, 'page');
  const books = all.filter(i => i.kind === 'notebook' && !i.board && i.id !== doc.id && !inTrash(i) && nameOf(i).toLowerCase().includes(text.trim().toLowerCase())).sort((a, b) => b.updated - a.updated);
  const send = async (to: { id: string } | null) => {
    let target: { id: string } | { title: string } | null = to;
    if (!to) { const title = await prompt('New notebook', '', 'Create'); target = title === null ? null : { title: title.trim() }; }
    if (!target) return;
    setBusy(true);
    const made = await (move ? movePages : copyPages)(doc, ids, target).catch((e: unknown) => { console.error(e); return null; });
    setBusy(false);
    if (!made) { notify(`The pages could not be ${move ? 'moved' : 'copied'}. Nothing was changed.`, undefined, 'problem'); return; }
    onDone();
    notify(`${what} ${move ? 'moved' : 'copied'} to "${nameOf(made.item)}"`, { label: 'Open', run: () => follow({ at: 'notebook', id: made.item.id, page: made.page }, doc.id, place()) });
  };
  return (
    <Dialog title={`${move ? 'Move' : 'Copy'} ${what} to`} onClose={onClose} className="small">
      {(books.length > 7 || text) && <input type="search" placeholder="Find a notebook" aria-label="Find a notebook" value={text} onChange={e => setText(e.target.value)} />}
      <div className="picker">
        {!text && <button disabled={busy} onClick={() => void send(null)}><NotebookPen size={17} strokeWidth={1.75} /><span>New notebook…</span></button>}
        {books.map(b => <button key={b.id} disabled={busy} onClick={() => void send(b)}><ItemIcon item={b} /><span>{nameOf(b)}</span><em>{trail(b).map(nameOf).join(' / ')}</em></button>)}
        {!books.length && text && <p className="quiet">No notebook with that name.</p>}
      </div>
      <div className="row end"><button className="plain" onClick={onClose}>Cancel</button></div>
    </Dialog>
  );
}
