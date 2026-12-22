// The page overview: small pictures of every page, to jump, reorder, copy and delete.
import { useEffect, useRef, useState } from 'react';
import { Copy, Ellipsis, FileDown, FilePlus2, Trash2, X } from 'lucide-react';
import type { Notebook } from '../data/notebook';
import { anchorOf, IconButton, Menu, notify, type Anchor } from './bits';
import { PageThumb } from './Thumb';

/** In read mode (`reading`) the pages can only be looked at and exported. */
export function Pages({ doc, current, onGo, onExport, onClose, reading = false }: { doc: Notebook; current: number; onGo: (index: number) => void; onExport: () => void; onClose: () => void; reading?: boolean }) {
  const list = useRef<HTMLOListElement>(null), [menu, setMenu] = useState<{ id: string; anchor: Anchor } | null>(null);
  const [drag, setDrag] = useState<{ id: string; to: number } | null>(null);
  const held = useRef<{ id: string; pointer: number; x: number; y: number; timer: number; on: boolean } | null>(null);
  const pages = drag ? arrange(doc.pages.map(p => p.id), drag.id, drag.to).map(id => doc.page(id)!) : doc.pages;

  useEffect(() => { list.current?.children[current]?.scrollIntoView({ block: 'nearest' }); }, []);   // only when opened
  useEffect(() => {
    // Once a page is picked up, the finger moves the page instead of scrolling the list.
    const el = list.current!, stop = (e: TouchEvent) => { if (held.current?.on) e.preventDefault(); };
    el.addEventListener('touchmove', stop, { passive: false });
    return () => el.removeEventListener('touchmove', stop);
  }, []);

  const start = (h: NonNullable<typeof held.current>) => {
    h.on = true;
    list.current?.setPointerCapture(h.pointer);
    setDrag({ id: h.id, to: doc.pages.findIndex(p => p.id === h.id) });
  };
  const down = (e: React.PointerEvent, id: string) => {
    if (e.button || doc.pages.length < 2 || reading) return;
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
      <header><h2>Pages</h2>{!reading && <IconButton icon={FilePlus2} label="Add page at the end" onClick={() => { doc.addPage(); onGo(doc.pages.length - 1); }} />}<IconButton icon={FileDown} label="Export as PDF" onClick={onExport} /><IconButton icon={X} label="Close pages" onClick={onClose} /></header>
      <ol ref={list} onPointerMove={move} onPointerUp={() => up(false)} onPointerCancel={() => up(true)}>
        {pages.map((p, i) => (
          <li key={p.id} className={`${i === current && !drag ? 'on' : ''} ${drag?.id === p.id ? 'dragged' : ''}`}>
            <button className="sheet-button" aria-label={`Go to page ${i + 1}`} onPointerDown={e => down(e, p.id)} onClick={() => onGo(i)}><PageThumb doc={doc} page={p} /></button>
            <div><span>{i + 1}</span>{!reading && <IconButton icon={Ellipsis} size={17} label={`Actions for page ${i + 1}`} onClick={e => { const anchor = anchorOf(e.currentTarget); setMenu(m => m?.id === p.id ? null : { id: p.id, anchor }); }} />}</div>
          </li>
        ))}
      </ol>
      {doc.pages.length > 1 && !reading && <p className="hint">Hold and drag a page to move it.</p>}
      {menu && !reading && <Menu anchor={menu.anchor} onClose={() => setMenu(null)} items={[
        { label: 'Add blank page after', icon: FilePlus2, run: () => { doc.addPage(index); onGo(index + 1); } },
        { label: 'Duplicate', icon: Copy, run: () => void doc.duplicatePage(menu.id) },
        null,
        { label: 'Delete page', icon: Trash2, danger: true, run: () => void doc.deletePage(menu.id).then(() => notify('Page deleted', { label: 'Undo', run: () => doc.undo() })) },
      ]} />}
    </aside>
  );
}
function arrange(ids: string[], id: string, to: number) {
  const rest = ids.filter(x => x !== id);
  rest.splice(to, 0, id);
  return rest;
}
