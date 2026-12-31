// Choosing what to put on a whiteboard: pages of notebooks and PDFs, whole or a part of one, or cards for anything in Inkove. Loaded when it is used first.
import './window-ui.css';
import { useEffect, useState } from 'react';
import { Check, ChevronLeft } from 'lucide-react';
import { getItem, inTrash, trail, useItems } from '../data/library';
import { Notebook } from '../data/notebook';
import type { Item, PageRec } from '../data/types';
import type { Choice } from '../ink/box-make';
import { count, Dialog } from './bits';
import { ItemIcon, nameOf } from './items';
import { PageThumb } from './Thumb';
import { PartDialog } from './WindowPick';

const flip = (id: string) => (some: string[]) => some.includes(id) ? some.filter(x => x !== id) : [...some, id];
/** `board` is the whiteboard they go on. */
export default function BoardPick({ what, board, onPick, onClose }: { what: 'pages' | 'cards'; board: string; onPick: (all: Choice[]) => void; onClose: () => void }) {
  const all = useItems(), [text, setText] = useState(''), [book, setBook] = useState<Item | null>(null), [some, setSome] = useState<string[]>([]), pages = what === 'pages';
  const words = text.toLowerCase().split(/\s+/).filter(Boolean), done = (list: Choice[]) => { onClose(); onPick(list); };
  if (book) return <PagesOf book={book} onPick={done} onBack={() => setBook(null)} onClose={onClose} />;
  const found = all.filter(i => (pages ? i.kind === 'notebook' && !i.board : i.kind !== 'folder' && i.id !== board) && !i.template && !inTrash(i) && words.every(w => nameOf(i).toLowerCase().includes(w))).sort((a, b) => b.updated - a.updated).slice(0, 60);
  const label = pages ? 'Search your notebooks and PDFs' : 'Search your notes';
  return (
    <Dialog title={pages ? 'Put pages on the board' : 'Put cards on the board'} onClose={onClose} className="small">
      <input type="search" autoCapitalize="off" autoCorrect="off" placeholder={label} aria-label={label} value={text} onChange={e => setText(e.target.value)} />
      <div className="picker">
        {found.map(i => { const on = some.includes(i.id); return <button key={i.id} aria-pressed={pages ? undefined : on} className={on ? 'on' : ''} onClick={() => pages ? setBook(getItem(i.id) ?? null) : setSome(flip(i.id))}>
          <ItemIcon item={i} /><span>{nameOf(i)}</span><em>{on ? <Check size={17} strokeWidth={2.2} /> : trail(i).map(nameOf).join(' / ')}</em></button>; })}
        {!found.length && <p className="quiet">{text ? 'Nothing has that name.' : pages ? 'There are no notebooks yet. Import a PDF or write in a notebook first.' : 'There are no notes yet.'}</p>}
      </div>
      <div className="row end"><button className="plain" onClick={onClose}>Cancel</button>{!pages && <button className="solid" disabled={!some.length} onClick={() => done(some.map(card => ({ card })))}>{some.length > 1 ? `Add ${count(some.length, 'card')}` : 'Add card'}</button>}</div>
    </Dialog>
  );
}

/** The pages of a notebook, to choose any of them. */
function PagesOf({ book, onPick, onBack, onClose }: { book: Item; onPick: (all: Choice[]) => void; onBack: () => void; onClose: () => void }) {
  const [doc, setDoc] = useState<Notebook | null>(null), [some, setSome] = useState<string[]>([]), [part, setPart] = useState<PageRec | null>(null);
  useEffect(() => { let gone = false; const opened = Notebook.open(book.id); opened.then(d => { if (!gone) setDoc(d); }, console.error); return () => { gone = true; void opened.then(d => d.close(), () => {}); }; }, [book.id]);
  const list = doc?.pages ?? [], chosen = list.filter(p => some.includes(p.id));
  if (part) return <PartDialog title="Show a part of this page" page={part} onBack={() => setPart(null)} onClose={onClose} onPick={area => onPick([{ page: part, ...(area && { area }) }])} />;
  return (
    <Dialog title={`Which pages of "${nameOf(book)}"?`} onClose={onClose}>
      <ol className="page-pick many">{doc && list.map((p, i) => { const on = some.includes(p.id); return (
        <li key={p.id}><button className="sheet-button" aria-pressed={on} aria-label={`Page ${i + 1}${p.mark ? `, ${p.mark}` : ''}`} onClick={() => setSome(flip(p.id))}><PageThumb doc={doc} page={p} />{on && <i><Check size={16} strokeWidth={2.6} /></i>}</button><span>{i + 1}{p.mark && ` · ${p.mark}`}</span></li>
      ); })}</ol>
      <div className="row end">
        <button className="plain" style={{ marginRight: 'auto' }} onClick={onBack}><ChevronLeft size={17} strokeWidth={1.75} />Back</button>
        {list.length > 1 && <button className="plain" onClick={() => setSome(chosen.length === list.length ? [] : list.map(p => p.id))}>{chosen.length === list.length ? 'Choose none' : 'Choose all'}</button>}
        {chosen.length === 1 && <button className="plain" onClick={() => setPart(chosen[0])}>Only a part…</button>}
        <button className="solid" disabled={!chosen.length} onClick={() => onPick(chosen.map(page => ({ page })))}>{chosen.length > 1 ? `Add ${count(chosen.length, 'page')}` : 'Add page'}</button>
      </div>
    </Dialog>
  );
}
