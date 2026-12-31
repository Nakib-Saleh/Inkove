import { Suspense, useEffect, useReducer, useRef, useState } from 'react';
import { Copy, Ellipsis, FileText, Highlighter, ImagePlus, LayoutGrid, Redo2, Search, Undo2 } from 'lucide-react';
import { comingNow, useComing } from '../data/coming';
import { database } from '../data/db';
import { addPicture } from '../data/docs';
import { pasted } from '../ink/clipboard';
import { keep } from '../data/keep';
import { getItem, inTrash, rename, useItems } from '../data/library';
import { Notebook } from '../data/notebook';
import type { Item } from '../data/types';
import { setTools, tools, useTools } from '../ink/tools';
import { Surface, type Spot, type SurfaceState, type TapAt } from '../ink/surface';
import type { Board } from '../ink/board';
import { anchorOf, IconButton, notify, Opening, part, type Anchor } from './bits';
import { DeskButton } from './Desk';
import { FindBar } from './FindBar';
import { Missing, Trail } from './Folder';
import { opened } from './here';
import { ExportDialog, useItemMenu } from './items';
import { lastTab, Pages, type PagesTab } from './Pages';
import { nextTo, PasteButton, SelectionBar as Chosen } from './SelectionBar';
import { ReadButton, isReading, useReading } from './reading';
import { TapeButtons } from './TapeBar';
import { Toolbar } from './Toolbar';
import type { TextUndo } from './Typing';
import { cameFrom, instead, placeLeft, takeWords, useRoute, type Route } from '../route';
import { openLink } from './follow';
import { onPage, pair, usedHere } from './side';
import type { Win } from '../data/window-id';

/** What is chosen, as a window onto that part of its page, with a little room around it. */
function partOf(doc: Notebook, s: Surface): Win | null {
  const part = s.chosenPart(), EDGE = 16, p = part && doc.page(part.page);
  if (part && s.endless) return (s as Board).windowOn(p ? part.box : (s as Board).boxOf(part.page) ?? part.box);
  if (!part || !p) return null;
  const b = part.box;
  return { book: doc.id, page: p.id, area: { x0: Math.max(0, b.x0 - EDGE), y0: Math.max(0, b.y0 - EDGE), x1: Math.min(p.w, b.x1 + EDGE), y1: Math.min(p.h, b.y1 + EDGE) } };
}
/** Puts what is chosen into the typed page beside the notebook, at its cursor: a window onto that part of the page, live. */
function putInPage(doc: Notebook, s: Surface) {
  const win = partOf(doc, s);
  if (!win || !pair.put) return;
  pair.put(win);
  s.clearSelection();
  notify('Put in the page, live: what changes here shows there too.');
}

const Stickers = part(() => import('./Stickers'));

const PaperMenu = part(() => import('./PaperMenu'));
const ComingBar = part(() => import('./Coming'));
const Typing = part(() => import('./Typing'));
/** iPadOS only opens its keyboard within a tap. So while typing still has to be loaded, a hidden field keeps the keyboard open, and what is typed already. */
function holdKeyboard() {
  const field = Object.assign(document.createElement('textarea'), { ariaHidden: 'true' });
  field.style.cssText = 'position:fixed;left:0;top:30%;width:1px;height:1px;opacity:0;font-size:16px';
  document.body.append(field); field.focus({ preventScroll: true });
  field.onblur = () => field.remove();
  return () => field.value;
}
/** Pages side by side, one at a time. A choice for this device. */
const isAcross = () => localStorage.getItem('pages-across') === '1';

/** What only whiteboards need. Loaded when one is opened. */
type Kit = typeof import('./Board');
/** `beside`: open beside a typed page. */
export function NotebookView({ id, lead, beside = false }: { id: string; lead: React.ReactNode; beside?: boolean }) {
  useItems();
  const item = getItem(id), [doc, setDoc] = useState<Notebook | null>(null), [kit, setKit] = useState<Kit | null>(null), [failed, setFailed] = useState(false);
  useEffect(() => {
    let gone = false;
    setDoc(null); setFailed(false);
    const opened = Notebook.open(id);
    Promise.all([opened, getItem(id)?.board ? import('./Board') : null]).then(([d, k]) => { if (!gone) { setKit(k); setDoc(d); } }, error => { console.error(error); if (!gone) setFailed(true); });
    return () => { gone = true; void opened.then(d => d.close(), () => {}); };
  }, [id]);
  if (!item || inTrash(item)) return <Missing />;
  if (failed) return <div className="page"><div className="empty"><p>This notebook could not be opened. Your notes are still stored on this device.</p><button className="solid" onClick={() => location.reload()}>Try again</button></div></div>;
  return doc?.id === id ? <Open key={id} doc={doc} kit={kit} item={item} lead={lead} beside={beside} /> : <div className="desk"><Opening what="notebook" /></div>;
}

function readPlace(id: string): Spot | null {
  try { return JSON.parse(localStorage.getItem(`place:${id}`) ?? 'null'); } catch { return null; }
}

/** The address that was already followed. When the notebook is only drawn again, it stays where it is. */
let followed: Route | null = null;
/** Where the address leads: to where a link was followed from, or to a page. Null when it only names the notebook. */
function placeIn(doc: Notebook, route: Route): Spot | null {
  if (route === followed || route.at !== 'notebook' || route.id !== doc.id) return null;
  followed = route;
  const left = placeLeft(), { page } = route;
  if (left || !page) return left ?? null;
  if (doc.page(page)) return { page };
  void database().then(db => db.get('pages', page)).then(p => {
    if (p && getItem(p.notebook)) instead({ at: 'notebook', id: p.notebook, page });   // it was moved to another notebook
    else notify('That page was deleted, or is not on this device yet.');
  }, console.error);
  return null;
}

function Open({ doc, kit, item, lead, beside }: { doc: Notebook; kit: Kit | null; item: Item; lead: React.ReactNode; beside: boolean }) {
  const host = useRef<HTMLDivElement>(null), surface = useRef<Surface | null>(null);
  const [state, setState] = useState<SurfaceState | null>(null), [, refresh] = useReducer((n: number) => n + 1, 0);
  const [overview, setOverview] = useState<PagesTab | null>(null), [shelf, setShelf] = useState(false), route = useRoute(), { tool } = useTools(), [paper, setPaper] = useState<Anchor | null>(null);
  const [find, setFind] = useState(false), [exporting, setExporting] = useState(false), slides = doc.pages.some(p => p.slide);
  const [add] = useState(() => Object.assign(document.createElement('button'), { className: 'add-page' }));
  // Typed text. `typing` is set once there is some, or a tap asks for it, and `inText` while you type.
  const [typing, setTyping] = useState<{ first: { at: TapAt; typed: () => string } | null } | null>(null), [inText, setInText] = useState<{ canUndo: boolean; canRedo: boolean } | null>(null), text = useRef<TextUndo | null>(null);
  const [words] = useState(takeWords), findable = slides || doc.hasTyped;
  const undo = () => { if (!text.current?.undo()) surface.current?.reveal(doc.undo()); }, redo = () => { if (!text.current?.redo()) surface.current?.reveal(doc.redo()); };
  const reading = useReading(doc.id), [across, setAcross] = useState(isAcross);
  useComing();
  const away = [...new Set([...doc.pages.flatMap(p => p.slide?.file ?? p.paper.file ?? []), ...(kit && (surface.current as Board | null)?.files) || []])].filter(comingNow);
  useEffect(() => { if (surface.current) surface.current.reading = reading; }, [reading]);

  useEffect(() => {
    const to = placeIn(doc, route), here = readPlace(doc.id);
    const s = surface.current = kit ? new kit.Board(host.current!, doc, setState, to?.x === undefined && !to?.box ? here : { ...here, ...to }) : new Surface(host.current!, doc, setState, to ?? here, add, isAcross());
    s.openLink = to => openLink(to, doc.id, s.position());
    s.noText = () => notify('There is no text to select here. Scanned pages are pictures.');
    // Opened large from a window on a typed page: pinching closed, or Escape, goes back to the same place there.
    const fromPage = () => getItem(cameFrom() ?? null)?.kind === 'page';
    if (!kit) s.pinchedShut = () => { if (fromPage()) history.back(); };
    // Beside a typed page, ink chosen here can be dragged into the page: it shows there, live, and stays here.
    if (beside) {
      s.dragOver = (x, y) => document.querySelector('main.pair > .page-pane')?.classList.toggle('drop-here', onPage(x, y));
      s.dropOut = (x, y) => {
        const win = onPage(x, y) && partOf(doc, s);
        if (!win) return false;
        pair.put!(win, { x, y });
        notify('Put in the page, live: what changes here shows there too.');
        return true;
      };
    }
    s.tapped = fingers => {
      if (fingers === 2 ? text.current?.undo() : text.current?.redo()) return;
      const undo = fingers === 2, can = undo ? doc.canUndo : doc.canRedo, at = undo ? doc.undo() : doc.redo();
      if (at) s.reveal(at); else notify(can ? undo ? 'Undone' : 'Redone' : undo ? 'Nothing to undo' : 'Nothing to redo');
    };
    s.reading = isReading(doc.id);
    if (tools().tool === 'text' && !doc.pages.some(p => p.slide)) setTools({ tool: 'ball' });
    if (import.meta.env.MODE !== 'production') Object.assign(window, { surface: s, doc });
    add.textContent = 'Add page';
    add.onclick = () => { doc.addPage(); s.goTo(doc.pages.length - 1); };
    doc.onChange.add(refresh);
    const typed = () => { if (doc.hasTyped && surface.current === s) { setTyping(t => t ?? { first: null }); refresh(); } };
    s.onType = at => setTyping({ first: { at, typed: holdKeyboard() } });
    doc.onTyped.add(typed); void doc.typedReady.then(() => { typed(); if (words && doc.hasTyped && surface.current === s) setFind(true); });
    const closed = opened({ id: doc.id, where: () => s.position(), show: at => { if (doc.page(at.page!)) s.jumpTo({ ...at, page: at.page! }); } });
    const remember = () => { const at = s.position(); if (at) keep(`place:${doc.id}`, JSON.stringify(at)); };
    const key = (e: KeyboardEvent) => {
      if (!usedHere(host.current)) return;
      if (e.target instanceof HTMLElement && (e.target.isContentEditable || e.target.matches('input, textarea')) || document.querySelector('dialog[open]')) return;
      const k = e.key.toLowerCase(), command = e.ctrlKey || e.metaKey;
      if (s.reading) {   // only looking around
        if (command && k === 'f' && (doc.hasTyped || doc.pages.some(p => p.slide))) setFind(true);
        else if (command && k === 'g') setOverview('contents');
        else if (command && k === '0') s.fit();
        else if (command && (k === '=' || k === '+')) s.zoomBy(1.25);
        else if (command && k === '-') s.zoomBy(0.8);
        else if (k === 'escape' && fromPage() && !document.querySelector('.popover, .overview, .findbar')) history.back();
        else if (command || !s.key(k)) return;
        e.preventDefault(); return;
      }
      if (command && k === 'z') { if (e.shiftKey) redo(); else undo(); }
      else if (command && k === 'y') redo();
      else if (command && k === 'f' && (doc.hasTyped || doc.pages.some(p => p.slide))) setFind(true);
      else if (command && k === 'c') { const words = s.wordsText(); if (words) void copyText(words); else s.copy(); }
      else if (command && k === 'g') setOverview('contents');
      else if (command && k === 'd') s.duplicate();
      else if (command && k === '0') s.fit();
      else if (command && (k === '=' || k === '+')) s.zoomBy(1.25);
      else if (command && k === '-') s.zoomBy(0.8);
      else if (k === 'delete' || k === 'backspace') s.remove();
      else if (k === 'escape') { if (fromPage() && !document.querySelector('.selbar, .popover, .overview, .findbar')) history.back(); else s.clearSelection(); }
      else if (command || !s.key(k)) return;
      e.preventDefault();
    };
    // Pictures from other apps, or handwriting copied here
    const paste = (e: ClipboardEvent) => {
      if (!usedHere(host.current)) return;
      if (e.target instanceof HTMLElement && e.target.matches('input, textarea') || document.querySelector('dialog[open]') || s.reading) return;
      const { pictures, ink } = pasted(e.clipboardData);
      if (pictures.length) void addPictures(pictures, s);
      else if (ink) { setTools({ tool: 'lasso' }); s.paste(); }
      else return;
      e.preventDefault();
    };
    addEventListener('keydown', key); addEventListener('paste', paste);
    addEventListener('pagehide', remember); document.addEventListener('visibilitychange', remember);
    return () => {
      remember();
      removeEventListener('keydown', key); removeEventListener('paste', paste);
      removeEventListener('pagehide', remember); document.removeEventListener('visibilitychange', remember);
      doc.onChange.delete(refresh); doc.onTyped.delete(typed); closed();
      s.destroy(); surface.current = null;
    };
  }, [doc, add]);
  useEffect(() => { const at = placeIn(doc, route); if (at) surface.current?.jumpTo(at); }, [route, doc]);

  const s = () => surface.current!, board = () => surface.current as Board, pictures = () => pickPictures(files => void addPictures(files, s())), page = doc.pages[state?.page ?? 0] ?? doc.pages[0], tape = { pages: doc.pages.map(p => p.id) };
  const resting = useResting(`${state?.page}:${state?.pages}:${state?.fit}:${state && Math.round(state.scale * 100)}`);
  // The notebook's own menu, as on the shelf: with the sidebar tucked away, this is where renaming, moving and the rest are.
  const menu = useItemMenu(item.id);
  return (
    <div className={`notebook${reading ? ' reading' : ''}`}>
      <header className="topbar three">
        <div className="left">{lead}<p className="crumbs"><Trail item={item} /><Title key={item.id} item={item} readOnly={reading} /></p></div>
        {!reading && <div className="middle"><Toolbar slides={slides} tape={tape} onStickers={() => { setOverview(null); setShelf(!shelf); }} /></div>}
        <div className="right">
          {!reading && <>
            <IconButton icon={Undo2} label="Undo" disabled={!doc.canUndo && !inText?.canUndo} onClick={undo} />
            <IconButton icon={Redo2} label="Redo" disabled={!(inText ? inText.canRedo : doc.canRedo)} onClick={redo} />
            {kit ? <kit.AddButton id={doc.id} s={board} onPictures={pictures} /> : <IconButton icon={ImagePlus} label="Add a picture" onClick={pictures} />}
            <span className="bar" />
          </>}
          <DeskButton item={item} />
          <ReadButton id={doc.id} />
          {findable && <IconButton icon={Search} label={doc.hasTyped ? 'Find in this notebook' : 'Find in the slides'} pressed={find} onClick={() => setFind(!find)} />}
          {!reading && <IconButton icon={FileText} label="Paper" pressed={!!paper} onClick={e => setPaper(paper ? null : anchorOf(e.currentTarget))} />}
          <IconButton icon={LayoutGrid} label={kit ? 'Places' : 'Pages'} pressed={!!overview} onClick={() => { setShelf(false); setOverview(overview ? null : lastTab()); }} />
          <IconButton icon={Ellipsis} label={kit ? 'Whiteboard actions' : 'Notebook actions'} onClick={e => menu.open(item, anchorOf(e.currentTarget))} />
        </div>
      </header>
      {menu.element}
      <div className="desk">
        <div className="surface" ref={host} role="application" aria-label={kit ? 'Whiteboard' : 'Notebook page'} />
        {away.length > 0 && <Suspense fallback={null}><ComingBar files={away} what={slides ? 'PDF' : 'picture'} /></Suspense>}
        {/* On a narrow screen there is no room for it between the pens. */}
        {state && kit ? <><kit.WayBack state={state} s={board} /><kit.BoardBar state={state} s={board} resting={resting}><DeskButton item={item} not={() => s().writing} /></kit.BoardBar></> : state && <div className={`where${resting ? ' rest' : ''}`}><DeskButton item={item} not={() => s().writing} />
          <button aria-label={`Page ${state.page + 1} of ${state.pages}. Open the contents`} onClick={() => { if (!s().writing) { setShelf(false); setOverview(overview === 'contents' ? null : 'contents'); } }}>{state.page + 1} of {state.pages}</button>
          {!state.fit && <button aria-label="Fit page to screen" onClick={() => { if (!s().writing) s().fit(); }}>{Math.round(state.scale * 100)}%</button>}
        </div>}
        {state?.tape && (reading || tool === 'tape') && <TapeButtons on={tape} />}
        {typing && surface.current && <Suspense><Typing surface={surface.current} doc={doc} item={item} first={typing.first} text={text} onUndo={undo} onState={setInText} /></Suspense>}
        {state && !reading && <SelectionBar state={state} s={s} onPut={beside ? () => putInPage(doc, s()) : undefined} send={() => partOf(doc, s())} />}
        {state?.words && !reading && <WordsBar words={state.words} s={s} />}
        {find && findable && <FindBar start={words} doc={doc} s={() => surface.current} page={state?.page ?? 0} onClose={() => setFind(false)} />}
        {overview && kit ? <kit.PlaceList doc={doc} s={board()} reading={reading} onExport={() => setExporting(true)} onClose={() => setOverview(null)} /> : overview && <Pages doc={doc} current={state?.page ?? 0} onGo={i => s().goTo(i)} onExport={() => setExporting(true)} onClose={() => setOverview(null)} reading={reading} tab={overview} onTab={setOverview} place={() => s().position()} />}
        {shelf && !reading && <Suspense fallback={null}><Stickers onClose={() => setShelf(false)} onPick={inks => { setShelf(false); setTools({ tool: 'lasso' }); s().paste(inks); }} /></Suspense>}
      </div>
      {exporting && <Suspense fallback={null}><ExportDialog item={item} onClose={() => setExporting(false)} /></Suspense>}
      {paper && !reading && <Suspense><PaperMenu anchor={paper} doc={doc} page={page.id} bar={innerHeight - (host.current?.clientHeight ?? innerHeight)} across={across} endless={!!kit}
        onAcross={on => { keep('pages-across', on ? '1' : '0'); setAcross(on); s().across = on; }} onClose={() => setPaper(null)} /></Suspense>}
    </div>
  );
}

/** Opens the picker for pictures: on an iPad it offers the photo library, the camera and files. */
export function pickPictures(then: (files: File[]) => void) {
  const input = Object.assign(document.createElement('input'), { type: 'file', accept: 'image/*', multiple: true, hidden: true });
  input.onchange = () => { const files = [...input.files ?? []]; input.remove(); if (files.length) then(files); };
  input.oncancel = () => input.remove();
  document.body.append(input); input.click();
}
async function addPictures(files: File[], s: Surface) {
  const srcs = (await Promise.all(files.map(f => addPicture(f).catch(() => null)))).flatMap(src => src ? [src.slice(5)] : []);
  if (srcs.length < files.length) notify('Some pictures could not be added.');
  if (!srcs.length) return;
  setTools({ tool: 'lasso' });
  await s.addPictures(srcs);
}

/** True a moment after `now` last changed: the page counter then steps back, until the next page comes. */
function useResting(now: string) {
  const [resting, setResting] = useState(false);
  useEffect(() => { setResting(false); const t = setTimeout(() => setResting(true), 2200); return () => clearTimeout(t); }, [now]);
  return resting;
}

function Title({ item, readOnly }: { item: Item; readOnly: boolean }) {
  const [value, setValue] = useState(item.title);
  useEffect(() => setValue(item.title), [item.title]);
  const keep = () => { if (value.trim() !== item.title) rename(item.id, value); };
  return <input className="name" aria-label="Notebook name" placeholder="Untitled" value={value} readOnly={readOnly} size={Math.max(8, Math.min(28, value.length))}
    onChange={e => setValue(e.target.value)} onBlur={keep} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} />;
}

async function copyText(text: string) {
  try { await navigator.clipboard.writeText(text); notify('Text copied'); } catch (e) { console.error(e); notify('The text could not be copied.'); }
}
function WordsBar({ words, s }: { words: NonNullable<SurfaceState['words']>; s: () => Surface }) {
  const ref = useRef<HTMLDivElement>(null);
  return (
    <div ref={ref} className="selbar words" role="toolbar" aria-label="Selected text" style={nextTo(words.rect, ref.current?.parentElement)}>
      <button onClick={() => void copyText(words.text)}><Copy size={17} strokeWidth={1.75} />Copy</button>
      <button onClick={() => s().highlightWords()}><Highlighter size={17} strokeWidth={1.75} />Highlight</button>
    </div>
  );
}

function SelectionBar({ state, s, onPut, send }: { state: SurfaceState; s: () => Surface; onPut?: () => void; send: () => Win | null }) {
  const { tool } = useTools();
  if (!state.selection) return tool === 'lasso' && state.clipboard ? <PasteButton onPaste={() => s().paste()} /> : null;
  return <Chosen sel={state.selection} act={s} onPut={onPut} send={send} />;
}
