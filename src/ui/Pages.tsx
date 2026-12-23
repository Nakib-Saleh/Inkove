// The page overview: small pictures of every page, to jump, reorder, copy and delete.
import { Suspense, useEffect, useRef, useState } from 'react';
import { AppWindow, ArrowLeftToLine, Bookmark, BookmarkPlus, BookmarkX, Check, ClipboardCopy, Copy, Ellipsis, FileDown, FilePlus2, SquareCheck, Trash2, X } from 'lucide-react';
import type { Notebook } from '../data/notebook';
import { awayHref } from '../data/links';
import { copySheet } from '../ink/clipboard';
import { link } from '../route';
import { anchorOf, confirm, count, IconButton, Menu, notify, part, type Anchor } from './bits';
import { useSendItems } from './Desk';
import { pair } from './side';
import { PageThumb } from './Thumb';

const loadContents = () => import('./Contents'), Contents = part(loadContents), SendPages = part(() => import('./SendPages')), ShownDialog = part(() => import('./LinkedFrom').then(m => ({ default: m.ShownDialog })));
/** A page that is shown on typed pages is not deleted before that was said. */
async function askDelete(doc: Notebook, id: string) {
  const { namesOf, shownIn } = await import('../data/shown'), where = await shownIn([id]);
  if (where.length && !await confirm('Delete this page?', `It is shown in ${namesOf(where)}. There it will say that the page was deleted.`, 'Delete')) return;
  await doc.deletePage(id); notify('Page deleted', { label: 'Undo', run: () => doc.undo() });
}
export type PagesTab = 'pages' | 'contents';
/** The part that was open last. */
export const lastTab = (): PagesTab => localStorage.getItem('pages-tab') === 'contents' ? 'contents' : 'pages';

/** In read mode (`reading`) the pages can only be looked at and exported. */
export function Pages({ doc, current, onGo, onExport, onClose, reading = false, tab, onTab, place }: { doc: Notebook; current: number; tab: PagesTab; onTab: (tab: PagesTab) => void; place: () => unknown; onGo: (index: number) => void; onExport: () => void; onClose: () => void; reading?: boolean }) {
  const list = useRef<HTMLOListElement>(null), [menu, setMenu] = useState<{ id: string; anchor: Anchor } | null>(null);
  const sending = useSendItems(() => menu && { book: doc.id, page: menu.id });
  const [drag, setDrag] = useState<{ id: string; to: number } | null>(null);
  // Pages that are chosen to be copied or moved, or null when nothing is being chosen.
  const [chosen, setChosen] = useState<Set<string> | null>(null), [send, setSend] = useState<{ move: boolean } | null>(null), [shown, setShown] = useState<{ id: string; number: number } | null>(null);
  const picked = chosen ? doc.pages.filter(p => chosen.has(p.id)).map(p => p.id) : [];
  const pick = (id: string) => setChosen(c => { const next = new Set(c); if (!next.delete(id)) next.add(id); return next; });
  const choose = (to: PagesTab) => { localStorage.setItem('pages-tab', to); setChosen(null); setMenu(null); onTab(to); };
  const held = useRef<{ id: string; pointer: number; x: number; y: number; timer: number; on: boolean } | null>(null);
  const pages = drag ? arrange(doc.pages.map(p => p.id), drag.id, drag.to).flatMap(id => doc.page(id) ?? []) : doc.pages;

  useEffect(() => { list.current?.children[current]?.scrollIntoView({ block: 'nearest' }); }, [tab]);   // only when opened
  useEffect(() => {
    // Once a page is picked up, the finger moves the page instead of scrolling the list.
    const el = list.current;
    if (!el) return;
    const stop = (e: TouchEvent) => { if (held.current?.on) e.preventDefault(); };
    el.addEventListener('touchmove', stop, { passive: false });
    return () => el.removeEventListener('touchmove', stop);
  }, [tab]);

  const start = (h: NonNullable<typeof held.current>) => {
    h.on = true;
    list.current?.setPointerCapture(h.pointer);
    setDrag({ id: h.id, to: doc.pages.findIndex(p => p.id === h.id) });
  };
  const down = (e: React.PointerEvent, id: string) => {
    if (e.button || doc.pages.length < 2 || reading || chosen) return;
    const h = { id, pointer: e.pointerId, x: e.clientX, y: e.clientY, timer: 0, on: false };
    held.current = h;
    if (e.pointerType === 'touch') h.timer = window.setTimeout(() => { if (held.current === h) start(h); }, 280);
  };
  const move = (e: React.PointerEvent) => {
    const h = held.current;
    if (!h || e.pointerId !== h.pointer) return;
    if (!h.on) {
      if (Math.hypot(e.clientX - h.x, e.clientY - h.y) < 7) return;
      if (e.pointerType === 'touch') { clearTimeout(h.timer); held.current = null; return; }   // that was a scroll
      start(h);
    }
    // The place is the picture closest to the pointer.
    let to = 0, best = Infinity;
    [...list.current!.children].forEach((el, i) => {
      const r = el.getBoundingClientRect(), d = Math.hypot(e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2);
      if (d < best) { best = d; to = i; }
    });
    setDrag(d => d && d.to !== to ? { ...d, to } : d);
  };
  const up = (cancelled: boolean) => {
    const h = held.current;
    if (h) clearTimeout(h.timer);
    held.current = null;
    if (drag && !cancelled) doc.movePage(drag.id, drag.to);
    setDrag(null);
    // The click that follows a drag must not open the page.
    if (h?.on) addEventListener('click', e => { e.stopPropagation(); e.preventDefault(); }, { capture: true, once: true, signal: AbortSignal.timeout(80) });
  };
  const index = menu ? doc.pages.findIndex(p => p.id === menu.id) : -1;
  return (
    <aside className="overview" aria-label="Pages">
      <header><div className="choice" role="group" aria-label="What to show"><button aria-pressed={tab === 'pages'} onClick={() => choose('pages')}>Pages</button><button aria-pressed={tab === 'contents'} onClick={() => choose('contents')}>Contents</button></div>{!reading && <IconButton icon={FilePlus2} label="Add page at the end" onClick={() => { doc.addPage(); onGo(doc.pages.length - 1); }} />}<IconButton icon={FileDown} label="Export as PDF" onClick={onExport} /><IconButton icon={X} label="Close pages" onClick={onClose} /></header>
      {tab === 'contents' ? <Suspense fallback={null}><Contents doc={doc} current={current} reading={reading} onGo={i => { onGo(i); onClose(); }} /></Suspense> : <><ol ref={list} onPointerMove={move} onPointerUp={() => up(false)} onPointerCancel={() => up(true)}>
        {pages.map((p, i) => (
          <li key={p.id} className={`${i === current && !drag && !chosen ? 'on' : ''} ${drag?.id === p.id ? 'dragged' : ''} ${chosen?.has(p.id) ? 'chosen' : ''}`}>
            <button className="sheet-button" aria-label={chosen ? `Choose page ${i + 1}` : `Go to page ${i + 1}`} aria-pressed={chosen ? chosen.has(p.id) : undefined} onPointerDown={e => down(e, p.id)} onClick={() => chosen ? pick(p.id) : onGo(i)}><PageThumb doc={doc} page={p} />{chosen && <i className="tick"><Check size={15} strokeWidth={3} /></i>}</button>
            <div><span>{i + 1}{p.mark !== undefined && <><Bookmark size={12} fill="currentColor" />{p.mark}</>}</span>{!reading && !chosen && <IconButton icon={Ellipsis} size={17} label={`Actions for page ${i + 1}`} onClick={e => { const anchor = anchorOf(e.currentTarget); setMenu(m => m?.id === p.id ? null : { id: p.id, anchor }); }} />}</div>
          </li>
        ))}
      </ol>
      {chosen ? <div className="choosing">
        <p><span>{picked.length ? count(picked.length, 'page') : 'Tap the pages you want'}</span><button className="link" onClick={() => setChosen(new Set(picked.length < doc.pages.length ? doc.pages.map(p => p.id) : []))}>{picked.length < doc.pages.length ? 'All' : 'None'}</button><button className="link" onClick={() => setChosen(null)}>Cancel</button></p>
        <div><button className="plain" disabled={!picked.length} onClick={() => setSend({ move: false })}>Copy to…</button><button className="plain" disabled={!picked.length} onClick={() => setSend({ move: true })}>Move to…</button></div>
      </div> : !reading && <p className="hint"><span>{doc.pages.length > 1 && 'Hold and drag a page to move it.'}</span><button className="link" onClick={() => setChosen(new Set())}>Select</button></p>}</>}
      {send && <Suspense fallback={null}><SendPages doc={doc} ids={picked} move={send.move} place={place} onClose={() => setSend(null)} onDone={() => { setSend(null); setChosen(null); }} /></Suspense>}
      {shown && <Suspense fallback={null}><ShownDialog page={shown.id} number={shown.number} book={doc.id} onClose={() => setShown(null)} /></Suspense>}
      {menu && !reading && <Menu anchor={menu.anchor} onClose={() => setMenu(null)} items={[
        { label: 'Add blank page after', icon: FilePlus2, run: () => { doc.addPage(index); onGo(index + 1); } },
        { label: 'Duplicate', icon: Copy, run: () => void doc.duplicatePage(menu.id) },
        { label: 'Copy, to show in a page', icon: ClipboardCopy, run: () => void copySheet(doc.id, menu.id, awayHref(link({ at: 'notebook', id: doc.id, page: menu.id }))).then(() => notify('Copied. Paste it in a typed page to show it there.'), () => notify('The page could not be copied.')) },
        ...(pair.put ? [{ label: 'Show in the page beside', icon: ArrowLeftToLine, run: () => pair.put?.({ book: doc.id, page: menu.id }) }] : []),
        ...sending,
        { label: 'Shown in…', icon: AppWindow, run: () => setShown({ id: menu.id, number: index + 1 }) },
        { label: 'Copy or move to a notebook…', icon: SquareCheck, run: () => setChosen(new Set([menu.id])) },
        { label: doc.page(menu.id)?.mark === undefined ? 'Bookmark…' : 'Rename bookmark…', icon: BookmarkPlus, run: () => void loadContents().then(m => m.askMark(doc, menu.id)) },
        ...(doc.page(menu.id)?.mark !== undefined ? [{ label: 'Remove bookmark', icon: BookmarkX, run: () => doc.setMark(menu.id, undefined) }] : []),
        null,
        { label: 'Delete page', icon: Trash2, danger: true, run: () => void askDelete(doc, menu.id) },
      ]} />}
    </aside>
  );
}
function arrange(ids: string[], id: string, to: number) {
  const rest = ids.filter(x => x !== id);
  rest.splice(to, 0, id);
  return rest;
}
