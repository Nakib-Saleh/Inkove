// A database on its own screen.
import './base.css';
import { useEffect, useLayoutEffect, useReducer, useState, type ReactNode } from 'react';
import { Ellipsis, Redo2, Undo2 } from 'lucide-react';
import { viewsOf } from '../data/bases';
import { keep } from '../data/keep';
import { getItem, inTrash, rename, useItem, useShelf } from '../data/library';
import type { Item } from '../data/types';
import { anchorOf, IconButton } from '../ui/bits';
import { DeskButton } from '../ui/Desk';
import { Missing, Trail } from '../ui/Folder';
import { opened } from '../ui/here';
import { nameOf, useItemMenu } from '../ui/items';
import { Base } from './Base';
import { redo, undo, useUndo } from './data';
import { TypeBox } from './Values';

export default function BaseView({ id, lead }: { id: string; lead: ReactNode }) {
  useShelf();   // the folders around it
  const base = useItem(id);
  return base?.kind === 'base' && !inTrash(base) ? <Open key={id} base={base} lead={lead} /> : <Missing />;
}

function Open({ base, lead }: { base: Item; lead: ReactNode }) {
  const [scroller, setScroller] = useState<HTMLDivElement | null>(null), menu = useItemMenu(base.id), { canUndo, canRedo } = useUndo(base.id), covered = useCovered(scroller), place = `place:${base.id}`, [round, again] = useReducer((n: number) => n + 1, 0);
  // The room there is without a scroll bar, for what stays in sight while the rest moves sideways.
  useLayoutEffect(() => {
    if (!scroller) return;
    const sized = new ResizeObserver(() => scroller.style.setProperty('--view', `${scroller.clientWidth}px`));
    sized.observe(scroller); if (scroller.firstElementChild) sized.observe(scroller.firstElementChild);
    return () => sized.disconnect();
  }, [scroller]);
  useEffect(() => {
    if (!scroller) return;
    // Coming back from a page, it is where it was left.
    try { const [x, y] = JSON.parse(sessionStorage.getItem(place) ?? '[0,0]') as number[]; scroller.scrollTo(x, y); } catch { /* at the top */ }
    const left = () => keep(place, JSON.stringify([Math.round(scroller.scrollLeft), Math.round(scroller.scrollTop)]), sessionStorage);
    const key = (e: KeyboardEvent) => {
      const on = document.activeElement, k = e.key.toLowerCase();
      if (e.defaultPrevented || !(e.ctrlKey || e.metaKey) || (k !== 'z' && k !== 'y') || (on instanceof HTMLElement && on.matches('input, textarea, select')) || document.querySelector('dialog[open]')) return;
      e.preventDefault(); (k === 'y' || e.shiftKey ? redo : undo)(base.id);
    };
    addEventListener('pagehide', left); addEventListener('keydown', key);
    return () => { left(); removeEventListener('pagehide', left); removeEventListener('keydown', key); };
  }, [scroller]);
  useEffect(() => {
    if (!scroller) return;
    const chosen = `view:${base.id}`;
    return opened({
      id: base.id, where: () => ({ view: localStorage.getItem(chosen) ?? viewsOf(getItem(base.id) ?? base)[0]?.id, top: Math.round(scroller.scrollTop) }),
      show: at => { if (at.view) { localStorage.setItem(chosen, at.view); again(); } setTimeout(() => scroller.scrollTo(0, at.top ?? 0)); },
    });
  }, [scroller]);
  return (
    <div className="notebook base-page" style={covered ? { height: `calc(100% - ${covered}px)` } : undefined}>
      <header className="topbar">
        {lead}
        <p className="crumbs"><Trail item={base} /><b>{nameOf(base)}</b></p>
        <DeskButton item={base} />
        <IconButton icon={Undo2} label="Undo" disabled={!canUndo} onClick={() => undo(base.id)} />
        <IconButton icon={Redo2} label="Redo" disabled={!canRedo} onClick={() => redo(base.id)} />
        <IconButton icon={Ellipsis} label="Database actions" onClick={e => menu.open(base, anchorOf(e.currentTarget))} />
      </header>
      <div className="base-scroll" ref={setScroller}>
        <div className="base base-full">
          <div className="base-top"><BaseName base={base} /></div>
          {scroller && <Base key={round} base={base} reading={false} scroller={scroller} />}
        </div>
      </div>
      {menu.element}
    </div>
  );
}
/** The name, which can be typed in. A database that was just made is waiting for one. */
export function BaseName({ base }: { base: Item }) {
  const [box, setBox] = useState<HTMLDivElement | null>(null);
  useEffect(() => { if (box && !base.title && Date.now() - base.created < 4000) box.querySelector('input')!.focus({ preventScroll: true }); }, [box]);
  return <div className="base-name" ref={setBox}><TypeBox value={base.title} label="Database name" placeholder="Untitled" onSave={title => rename(base.id, title)} /></div>;
}
/** How much of the screen the keyboard covers. What is typed in stays in sight above it. */
function useCovered(scroller: HTMLElement | null) {
  const [covered, setCovered] = useState(0);
  useEffect(() => {
    const seen = visualViewport;
    if (!seen) return;
    const look = () => { const now = seen.scale > 1.01 ? 0 : Math.round(innerHeight - seen.height); setCovered(now > 80 ? now : 0); };
    seen.addEventListener('resize', look);
    return () => seen.removeEventListener('resize', look);
  }, []);
  useEffect(() => { if (!covered) return; scrollTo(0, 0); const on = document.activeElement; if (scroller?.contains(on)) on!.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }, [covered, scroller]);
  return covered;
}
