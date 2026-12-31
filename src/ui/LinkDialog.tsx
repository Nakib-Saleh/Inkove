// Choosing where handwriting goes when it is tapped: a page of a notebook, a typed page or a website. Loaded when it is used first.
import { useEffect, useState } from 'react';
import { ChevronLeft, Globe, Notebook as Book, Unlink } from 'lucide-react';
import { getItem, inTrash, trail, useItems } from '../data/library';
import { Notebook } from '../data/notebook';
import type { Item } from '../data/types';
import { webAddress } from '../ink/address';
import { link as addressOf, useRoute } from '../route';
import { Dialog, IconButton } from './bits';
import { ItemIcon, nameOf } from './items';
import { PageThumb } from './Thumb';

/** What a link leads to, in words. */
function wordsFor(link: string) {
  const [, at, id] = link.split('/'), item = at && link.startsWith('#') ? getItem(id) : undefined;
  return item ? nameOf(item) : link.startsWith('#') ? 'something that was deleted' : link.replace(/^(https?:\/\/|mailto:)/, '').replace(/\/$/, '');
}

export default function LinkDialog({ now, onPick, onClose }: { now?: string; onPick: (link: string | undefined) => void; onClose: () => void }) {
  const all = useItems(), route = useRoute(), [text, setText] = useState(''), [book, setBook] = useState<Item | null>(null);
  const mine = route.at === 'notebook' ? getItem(route.id) : undefined, web = webAddress(text), words = text.toLowerCase().split(/\s+/).filter(Boolean);
  const pick = (link: string | undefined) => { onPick(link); onClose(); };
  const found = all.filter(i => (i.kind === 'notebook' || i.kind === 'page' || i.kind === 'base') && !i.template && !(route.at !== 'trash' && i.id === route.id) && !inTrash(i) && words.every(w => nameOf(i).toLowerCase().includes(w))).sort((a, b) => b.updated - a.updated).slice(0, 40);
  if (book) return (
    <Dialog title={`Link to a page of "${nameOf(book)}"`} onClose={onClose}>
      <PagePick book={book} onPick={page => pick(addressOf({ at: 'notebook', id: book.id, page }))} />
      <div className="row end"><button className="plain" style={{ marginRight: 'auto' }} onClick={() => setBook(null)}><ChevronLeft size={17} strokeWidth={1.75} />Back</button>
        {book.id !== mine?.id && <button className="plain" onClick={() => pick(addressOf({ at: 'notebook', id: book.id }))}>The whole notebook</button>}</div>
    </Dialog>
  );
  return (
    <Dialog title="Link this writing to" onClose={onClose} className="small">
      {now && <p className="link-now"><span>Now: {wordsFor(now)}</span><IconButton icon={Unlink} label="Remove the link" onClick={() => pick(undefined)} /></p>}
      <form onSubmit={e => { e.preventDefault(); if (web) pick(web); }}>
        <input type="search" autoCapitalize="off" autoCorrect="off" placeholder="Search your notes, or paste an address" aria-label="Search your notes, or paste an address" value={text} onChange={e => setText(e.target.value)} />
      </form>
      <div className="picker">
        {web && <button onClick={() => pick(web)}><Globe size={17} strokeWidth={1.75} /><span>{wordsFor(web)}</span><em>website</em></button>}
        {mine && !mine.board && !text && <button onClick={() => setBook(mine)}><Book size={17} strokeWidth={1.75} /><span>A page of this notebook…</span></button>}
        {found.map(i => <button key={i.id} onClick={() => { if (i.kind === 'notebook' && !i.board) setBook(i); else pick(`#/${i.kind}/${i.id}`); }}><ItemIcon item={i} /><span>{nameOf(i)}</span><em>{trail(i).map(nameOf).join(' / ')}</em></button>)}
        {!found.length && !web && text && <p className="quiet">Nothing found. For a website, type its whole address, such as example.com.</p>}
      </div>
      <div className="row end"><button className="plain" onClick={onClose}>Cancel</button></div>
    </Dialog>
  );
}

/** The pages of a notebook as small pictures, to choose one. */
export function PagePick({ book, onPick }: { book: Item; onPick: (page: string) => void }) {
  const [doc, setDoc] = useState<Notebook | null>(null);
  useEffect(() => { let gone = false; const opened = Notebook.open(book.id); opened.then(d => { if (!gone) setDoc(d); }, console.error); return () => { gone = true; void opened.then(d => d.close(), () => {}); }; }, [book.id]);
  return <ol className="page-pick">{doc?.pages.map((p, i) => (
    <li key={p.id}><button className="sheet-button" aria-label={`Page ${i + 1}${p.mark ? `, ${p.mark}` : ''}`} onClick={() => onPick(p.id)}><PageThumb doc={doc} page={p} /></button><span>{i + 1}{p.mark && ` · ${p.mark}`}</span></li>
  ))}</ol>;
}
