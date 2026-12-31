// Choosing a page of a notebook to show on a typed page, and drawing a rectangle around the part to show. Loaded when it is used first.
import './window-ui.css';
import { Suspense, useEffect, useRef, useState } from 'react';
import { ChevronLeft } from 'lucide-react';
import { getItem, inTrash, trail, useItems } from '../data/library';
import { ownBook } from '../data/own-notebook';
import { Notebook } from '../data/notebook';
import type { Item, PageRec } from '../data/types';
import type { Win } from '../data/window-id';
import { pictureOfPage } from '../ink/page-picture';
import type { Box } from '../ink/stroke';
import { Dialog, notify, part } from './bits';
import { ItemIcon, nameOf } from './items';
import { PagePick } from './LinkDialog';

const PlacePick = part(() => import('./PlacePick'));

/** First the notebook, then the page, then all of it or a part. On a whiteboard one of its places. `owner` is the typed page: its own notebook comes first. */
export default function WindowPick({ owner, onPick, onClose }: { owner: string; onPick: (win: Win) => void; onClose: () => void }) {
  const all = useItems(), [text, setText] = useState(''), [book, setBook] = useState<Item | null>(null), [page, setPage] = useState<PageRec | null>(null);
  const own = ownBook(owner)?.id, words = text.toLowerCase().split(/\s+/).filter(Boolean);
  const found = all.filter(i => i.kind === 'notebook' && !i.template && !inTrash(i) && words.every(w => nameOf(i).toLowerCase().includes(w))).sort((a, b) => +(b.id === own) - +(a.id === own) || b.updated - a.updated).slice(0, 60);
  if (book && page) return <PartDialog title="Show all of it, or a part" page={page} onBack={() => setPage(null)} onClose={onClose} onPick={area => { onClose(); onPick({ book: book.id, page: page.id, ...(area && { area }) }); }} />;
  if (book?.board) return <Suspense fallback={null}><PlacePick book={book} onBack={() => setBook(null)} onClose={onClose} onPick={win => { onClose(); onPick(win); }} /></Suspense>;
  if (book) return (
    <Dialog title={`Which page of "${nameOf(book)}"?`} onClose={onClose}>
      <PagePick book={book} onPick={id => { void Notebook.now(book.id)?.typedReady; setPage(Notebook.now(book.id)?.page(id) ?? null); }} />
      <div className="row end"><button className="plain" onClick={() => setBook(null)}><ChevronLeft size={17} strokeWidth={1.75} />Back</button></div>
    </Dialog>
  );
  return (
    <Dialog title="Show a page of a notebook, or a place on a whiteboard" onClose={onClose} className="small">
      <input type="search" autoCapitalize="off" autoCorrect="off" placeholder="Search your notebooks and whiteboards" aria-label="Search your notebooks and whiteboards" value={text} onChange={e => setText(e.target.value)} />
      <div className="picker">
        {found.map(i => <button key={i.id} onClick={() => setBook(getItem(i.id) ?? null)}><ItemIcon item={i} /><span>{nameOf(i)}</span><em>{i.id === own ? 'in this page' : trail(i).map(nameOf).join(' / ')}</em></button>)}
        {!found.length && <p className="quiet">{text ? 'No notebook has that name.' : 'There are no notebooks yet. Choose "Handwriting page" to start one here.'}</p>}
      </div>
      <div className="row end"><button className="plain" onClick={onClose}>Cancel</button></div>
    </Dialog>
  );
}

const LEAST = 24;   // units: anything smaller was a slip of the pen
const stylus = (e: TouchEvent) => [...e.changedTouches].some(t => (t as Touch & { touchType?: string }).touchType === 'stylus');
/** The page, with a rectangle that can be drawn on it. `onPick` gets nothing for all of the page. */
export function PartDialog({ title, page, area, onPick, onClose, onBack }: { title: string; page: PageRec; area?: Box; onPick: (area?: Box) => void; onClose: () => void; onBack?: () => void }) {
  const sheet = useRef<HTMLDivElement>(null), [box, setBox] = useState(area), from = useRef<{ x: number; y: number; id: number } | null>(null), [ready, setReady] = useState(false);
  const tall = page.h > page.w * 1.8;   // it scrolls: fingers do that, and the pen or the mouse draws
  useEffect(() => {
    let gone = false, canvas: HTMLCanvasElement | null = null;
    const el = sheet.current!, stop = (e: TouchEvent) => { if (!tall || stylus(e)) e.preventDefault(); };
    el.addEventListener('touchstart', stop, { passive: false });
    void pictureOfPage(page, undefined, Math.min(2, devicePixelRatio) * (el.clientWidth || 500) / page.w, true).then(c => {
      if (gone) { c.width = c.height = 0; return; }
      canvas = c; el.prepend(c); setReady(true);
    }, e => { console.error(e); notify('This page could not be shown.'); });
    return () => { gone = true; el.removeEventListener('touchstart', stop); if (canvas) { canvas.width = canvas.height = 0; canvas.remove(); } };
  }, [page, tall]);
  const at = (e: React.PointerEvent) => { const r = sheet.current!.getBoundingClientRect(), k = page.w / r.width; return { x: Math.max(0, Math.min(page.w, (e.clientX - r.left) * k)), y: Math.max(0, Math.min(page.h, (e.clientY - r.top) * k)) }; };
  const end = () => { from.current = null; setBox(b => b && b.x1 - b.x0 >= LEAST && b.y1 - b.y0 >= LEAST ? b : undefined); };
  const pc = (v: number, of: number) => `${v / of * 100}%`;
  return (
    <Dialog title={title} onClose={onClose} className="part-dialog">
      <p className="quiet">{tall ? 'Draw a rectangle with the pen or the mouse to show only that part. Scroll with a finger.' : 'Draw a rectangle to show only that part.'}</p>
      <div className="part-room">
        <div className={`part-sheet${tall ? ' tall' : ''}`} ref={sheet} role="img" aria-label="The page" style={{ aspectRatio: `${page.w} / ${page.h}`, ...(!tall && { maxWidth: `calc(min(56vh, 620px) * ${page.w / page.h})` }) }}
          onPointerDown={e => { if (e.button || (tall && e.pointerType === 'touch') || from.current) return; e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); const p = at(e); from.current = { ...p, id: e.pointerId }; setBox(undefined); }}
          onPointerMove={e => { const f = from.current; if (!f || f.id !== e.pointerId) return; const p = at(e); setBox({ x0: Math.min(f.x, p.x), y0: Math.min(f.y, p.y), x1: Math.max(f.x, p.x), y1: Math.max(f.y, p.y) }); }}
          onPointerUp={end} onPointerCancel={end}>
          {box && <i className="part" style={{ left: pc(box.x0, page.w), top: pc(box.y0, page.h), width: pc(box.x1 - box.x0, page.w), height: pc(box.y1 - box.y0, page.h) }} />}
        </div>
      </div>
      <div className="row end">
        {onBack && <button className="plain" style={{ marginRight: 'auto' }} onClick={onBack}><ChevronLeft size={17} strokeWidth={1.75} />Back</button>}
        {box && <button className="plain" onClick={() => onPick()}>Show the whole page</button>}
        <button className="solid" disabled={!ready} onClick={() => onPick(box)}>{box ? 'Show this part' : 'Show the whole page'}</button>
      </div>
    </Dialog>
  );
}
