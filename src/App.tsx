import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { ArrowLeft, FileUp, PanelLeft } from 'lucide-react';
import { keep } from './data/keep';
import { folderOf, getItem } from './data/library';
import { cameFrom, SCREENS, useRoute, type Route } from './route';
import { IconButton, Opening, Overlays, part } from './ui/bits';
import { Folder, Trash } from './ui/Folder';
import { nameOf } from './ui/items';
import { NotebookView } from './ui/NotebookView';
import { Beside } from './ui/Beside';
import { addFiles } from './ui/pdf';
import { SearchBox } from './ui/SearchBox';
import { Sidebar } from './ui/Sidebar';
import { useFastSync } from './ui/SyncSettings';
import { openTemplates, useAsking } from './ui/ask-template';

const narrow = () => innerWidth < 1000;
// The text editor is loaded on its own, a moment after the start, so that notebooks open as fast as before.
const loadPage = () => import('./ui/PageView'), PageView = lazy(() => loadPage().catch((error: unknown) => { console.error(error); return { default: Updated }; }));
// Databases are loaded when the first one is opened.
const BaseView = lazy(() => import('./base/BaseView').catch((error: unknown) => { console.error(error); return { default: Updated }; }));
/** Shown when a part of the app is gone because a newer version has replaced it. */
const Updated = () => <div className="page"><div className="empty"><p>Inkove was updated. Reload it to open your pages.</p><button className="solid" onClick={() => location.reload()}>Reload</button></div></div>;

const Templates = part(() => import('./ui/TemplateBox'));
// Settings and backups are opened now and then, so they load then, with what makes backups.
const Settings = part(() => import('./ui/Settings').then(m => ({ default: m.Settings })));

/** Lets PDFs and Markdown files be dropped anywhere in the window. */
function DropZone({ route }: { route: Route }) {
  const [over, setOver] = useState(false);
  useEffect(() => {
    const files = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files');
    const drag = (e: DragEvent) => { if (files(e)) { e.preventDefault(); setOver(true); } };
    const leave = (e: DragEvent) => { if (!e.relatedTarget) setOver(false); };
    const drop = (e: DragEvent) => {
      if (!files(e)) return;
      setOver(false);
      if (e.defaultPrevented) return;   // a picture that was dropped into a page
      e.preventDefault();
      void addFiles([...e.dataTransfer!.files], route.at === 'trash' ? null : folderOf(getItem(route.id)));
    };
    addEventListener('dragover', drag); addEventListener('dragleave', leave); addEventListener('drop', drop);
    return () => { removeEventListener('dragover', drag); removeEventListener('dragleave', leave); removeEventListener('drop', drop); };
  }, [route]);
  return over ? <div className="drop"><p><FileUp size={22} strokeWidth={1.75} />Drop PDFs or Markdown files to add them</p></div> : null;
}

/**
 * A finger that slides in from the left edge brings the sidebar back. Only in the app on the Home Screen: in a Safari tab that
 * movement goes back a page. Only listened to, never stopped, so the page under it scrolls as always.
 */
function edgeSwipe(open: () => void) {
  if (!matchMedia('(display-mode: standalone)').matches && !(navigator as { standalone?: boolean }).standalone) return () => {};
  let from: { id: number; x: number; y: number } | null = null;
  const down = (e: PointerEvent) => { from = e.pointerType === 'touch' && e.clientX < 18 && !document.querySelector('dialog[open]') ? { id: e.pointerId, x: e.clientX, y: e.clientY } : null; };
  const move = (e: PointerEvent) => {
    if (!from || e.pointerId !== from.id) return;
    const dx = e.clientX - from.x, dy = Math.abs(e.clientY - from.y);
    if (dy > 30) from = null; else if (dx > 50 && dx > dy * 2) { from = null; open(); }
  };
  const up = () => { from = null; };
  addEventListener('pointerdown', down, { capture: true, passive: true }); addEventListener('pointermove', move, { capture: true, passive: true }); addEventListener('pointerup', up, true); addEventListener('pointercancel', up, true);
  return () => { removeEventListener('pointerdown', down, true); removeEventListener('pointermove', move, true); removeEventListener('pointerup', up, true); removeEventListener('pointercancel', up, true); };
}

export function App() {
  const route = useRoute(), [side, setSide] = useState(() => !narrow() && localStorage.getItem('sidebar') !== 'hidden');
  // A notebook opens with the sidebar tucked away, as in GoodNotes, so the page has the whole screen. Showing it there is remembered too.
  const book = route.at === 'notebook', [bookSide, setBookSide] = useState(() => !narrow() && localStorage.getItem('sidebar-notebooks') === 'shown');
  const [search, setSearch] = useState(false), [settings, setSettings] = useState(false);
  // With a notebook beside a page the sidebar is folded away, so that both have room. Show sidebar lays it over them for a moment.
  const paired = route.at === 'page' && !!route.book, [peek, setPeek] = useState(false), shown = paired ? peek : book ? bookSide : side;
  useEffect(() => setPeek(false), [paired]);
  const show = (to: boolean) => {
    if (paired) { setPeek(to); return; }
    if (book) { setBookSide(to); if (!narrow()) keep('sidebar-notebooks', to ? 'shown' : 'tucked'); return; }
    setSide(to); if (!narrow()) keep('sidebar', to ? 'shown' : 'hidden');
  };
  const picked = () => { setPeek(false); if (narrow()) { setSide(false); setBookSide(false); } };   // on small screens it covers the page
  const showing = useRef(show);
  showing.current = show;
  useEffect(() => edgeSwipe(() => showing.current(true)), []);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || (e.key.toLowerCase() !== 'k' && e.key.toLowerCase() !== 'p')) return;
      e.preventDefault(); setSearch(true);
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, []);
  useEffect(() => {
    // Turning the iPad upright hides the sidebar, since it would cover the page. Turning back restores it.
    const query = matchMedia('(max-width: 999px)'), turned = () => { setSide(!query.matches && localStorage.getItem('sidebar') !== 'hidden'); setBookSide(!query.matches && localStorage.getItem('sidebar-notebooks') === 'shown'); };
    query.addEventListener('change', turned);
    return () => query.removeEventListener('change', turned);
  }, []);
  useEffect(() => { const t = setTimeout(() => void loadPage().catch(() => {}), 2500); return () => clearTimeout(t); }, []);
  const asking = useAsking(), came = cameFrom(), left = getItem(came ?? null), from = left ? nameOf(left) : came && SCREENS[came];
  const fast = useFastSync(), lead = (!shown || from) && <span className="lead">
    {!shown && <IconButton icon={PanelLeft} label={fast?.live ? `Show sidebar. ${fast.label}` : 'Show sidebar'} onClick={() => show(true)} />}
    {!shown && fast?.live && <i className="fast-dot" aria-hidden />}
    {from && <IconButton icon={ArrowLeft} label={`Back to "${from}"`} onClick={() => history.back()} />}
  </span>;
  return (
    <div className={`app${shown ? ' with-side' : ''}${paired && shown ? ' peek' : ''}`}>
      {shown && <><Sidebar onClose={() => show(false)} onSearch={() => setSearch(true)} onSettings={() => setSettings(true)} onPick={picked} /><div className="shade" onClick={() => paired ? setPeek(false) : book ? setBookSide(false) : setSide(false)} /></>}
      <main className={paired ? 'pair' : undefined}>
        {route.at === 'notebook' ? <NotebookView id={route.id} lead={lead} />
          : route.at === 'page' ? <>
            <div className="pane page-pane"><Suspense fallback={<div className="page"><Opening what="page" /></div>}><PageView id={route.id} lead={lead} /></Suspense></div>
            {route.book && <Beside page={route.id} book={route.book} />}
          </>
          : route.at === 'base' ? <Suspense fallback={<div className="page"><Opening what="database" /></div>}><BaseView id={route.id} lead={lead} /></Suspense>
          : <div className="scroll">{lead && <div className="corner">{lead}</div>}{route.at === 'trash' ? <Trash /> : <Folder key={route.id} id={route.id} />}</div>}
      </main>
      {search && <SearchBox onClose={() => setSearch(false)} />}
      {asking && <Suspense fallback={null}><Templates asking={asking} onClose={() => openTemplates(null)} /></Suspense>}
      {settings && <Suspense fallback={null}><Settings onClose={() => setSettings(false)} /></Suspense>}
      <DropZone route={route} />
      <Overlays />
    </div>
  );
}
