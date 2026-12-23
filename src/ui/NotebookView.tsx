import { lazy, Suspense, useEffect, useReducer, useRef, useState } from 'react';
import { onRemote } from '../sync/events';
import { Copy, FileText, Highlighter, ImagePlus, LayoutGrid, Plus, Redo2, Search, Undo2 } from 'lucide-react';
import { database } from '../data/db';
import { addPicture } from '../data/docs';
import { pasted } from '../ink/clipboard';
import { getItem, inTrash, rename, useItems } from '../data/library';
import { Notebook, spaceOf, type Space } from '../data/notebook';
import type { Item, Paper, PaperColor, Pattern } from '../data/types';
import { setTools, tools, useTools } from '../ink/tools';
import { Surface, type SurfaceState } from '../ink/surface';
import { anchorOf, IconButton, notify, Popover, type Anchor } from './bits';
import { FindBar } from './FindBar';
import { Missing, Trail } from './Folder';
import { lastTab, Pages, type PagesTab } from './Pages';
import { ExportDialog } from './pdf';
import { nextTo, PasteButton, SelectionBar as Chosen } from './SelectionBar';
import { ReadButton, isReading, useReading } from './reading';
import { TapeButtons } from './TapeBar';
import { Toolbar } from './Toolbar';
import { placeLeft, useRoute, type Route } from '../route';
import { openLink } from './follow';

const Stickers = lazy(() => import('./Stickers'));

export function NotebookView({ id, lead }: { id: string; lead: React.ReactNode }) {
  useItems();
  const item = getItem(id), [doc, setDoc] = useState<Notebook | null>(null), [failed, setFailed] = useState(false), [round, setRound] = useState(0);
  // A PDF that came from another device after the notebook was opened: draw its slides now.
  useEffect(() => onRemote(a => { if (a.files.some(f => doc?.pages.some(p => p.slide?.file === f))) setRound(r => r + 1); }), [doc]);
  useEffect(() => {
    let gone = false;
    setDoc(null); setFailed(false);
    Notebook.open(id).then(d => { if (!gone) setDoc(d); }, error => { console.error(error); if (!gone) setFailed(true); });
    return () => { gone = true; };
  }, [id]);
  if (!item || inTrash(item)) return <Missing />;
  if (failed) return <div className="page"><div className="empty"><p>This notebook could not be opened. Your notes are still stored on this device.</p><button className="solid" onClick={() => location.reload()}>Try again</button></div></div>;
  return doc?.id === id ? <Open key={`${id}:${round}`} doc={doc} item={item} lead={lead} /> : <div className="desk" />;
}

function readPlace(id: string): { page: string; offset: number } | null {
  try { return JSON.parse(localStorage.getItem(`place:${id}`) ?? 'null'); } catch { return null; }
}

/** The address that was already followed. When the notebook is only drawn again, it stays where it is. */
let followed: Route | null = null;
/** Where the address leads: to where a link was followed from, or to a page. Null when it only names the notebook. */
function placeIn(doc: Notebook, route: Route) {
  if (route === followed || route.at !== 'notebook' || route.id !== doc.id) return null;
  followed = route;
  const left = placeLeft(), { page } = route;
  if (left || !page) return left ?? null;
  if (doc.page(page)) return { page, offset: 18 };
  void database().then(db => db.get('pages', page)).then(p => {
    if (p && getItem(p.notebook)) location.replace(`#/notebook/${p.notebook}/${page}`);   // it was moved to another notebook
    else notify('That page was deleted, or is not on this device yet.');
  }, console.error);
  return null;
}

function Open({ doc, item, lead }: { doc: Notebook; item: Item; lead: React.ReactNode }) {
  const host = useRef<HTMLDivElement>(null), surface = useRef<Surface | null>(null);
  const [state, setState] = useState<SurfaceState | null>(null), [, refresh] = useReducer((n: number) => n + 1, 0);
  const [overview, setOverview] = useState<PagesTab | null>(null), [shelf, setShelf] = useState(false), route = useRoute(), { tool } = useTools(), [paper, setPaper] = useState<Anchor | null>(null);
  const [find, setFind] = useState(false), [exporting, setExporting] = useState(false), slides = doc.pages.some(p => p.slide);
  const [add] = useState(() => Object.assign(document.createElement('button'), { className: 'add-page' }));
  const reading = useReading(doc.id);
  useEffect(() => { if (surface.current) surface.current.reading = reading; }, [reading]);

  useEffect(() => {
    const s = surface.current = new Surface(host.current!, doc, setState, placeIn(doc, route) ?? readPlace(doc.id), add);
    s.openLink = to => openLink(to, s.position());
    s.noText = () => notify('There is no text to select here. Scanned pages are pictures.');
    s.reading = isReading(doc.id);
    if (tools().tool === 'text' && !doc.pages.some(p => p.slide)) setTools({ tool: 'ball' });
    if (import.meta.env.MODE !== 'production') Object.assign(window, { surface: s, doc });
    add.textContent = 'Add page';
    add.onclick = () => { doc.addPage(); s.goTo(doc.pages.length - 1); };
    doc.onChange.add(refresh);
    const stopRemote = onRemote(a => doc.remote(a));
    const remember = () => { const at = s.position(); if (at) localStorage.setItem(`place:${doc.id}`, JSON.stringify(at)); };
    const leave = () => { remember(); history.replaceState(null, '', `#/notebook/${doc.id}`); };   // loading the app again comes back here, and not to the page in the address
    const key = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || document.querySelector('dialog[open]')) return;
      const k = e.key.toLowerCase(), command = e.ctrlKey || e.metaKey;
      if (s.reading) {   // only looking around
        if (command && k === 'f' && doc.pages.some(p => p.slide)) setFind(true);
        else if (command && k === 'g') setOverview('contents');
        else if (command && k === '0') s.fit();
        else if (command && (k === '=' || k === '+')) s.zoomBy(1.25);
        else if (command && k === '-') s.zoomBy(0.8);
        else return;
        e.preventDefault(); return;
      }
      if (command && k === 'z') { if (e.shiftKey) s.reveal(doc.redo()); else s.reveal(doc.undo()); }
      else if (command && k === 'y') s.reveal(doc.redo());
      else if (command && k === 'f' && doc.pages.some(p => p.slide)) setFind(true);
      else if (command && k === 'c') { const words = s.wordsText(); if (words) void copyText(words); else s.copy(); }
      else if (command && k === 'g') setOverview('contents');
      else if (command && k === 'd') s.duplicate();
      else if (command && k === '0') s.fit();
      else if (command && (k === '=' || k === '+')) s.zoomBy(1.25);
      else if (command && k === '-') s.zoomBy(0.8);
      else if (k === 'delete' || k === 'backspace') s.remove();
      else if (k === 'escape') s.clearSelection();
      else return;
      e.preventDefault();
    };
    // Pictures from other apps, or handwriting copied here
    const paste = (e: ClipboardEvent) => {
      if (e.target instanceof HTMLInputElement || document.querySelector('dialog[open]') || s.reading) return;
      const { pictures, ink } = pasted(e.clipboardData);
      if (pictures.length) void addPictures(pictures, s);
      else if (ink) { setTools({ tool: 'lasso' }); s.paste(); }
      else return;
      e.preventDefault();
    };
    addEventListener('keydown', key); addEventListener('paste', paste);
    addEventListener('pagehide', leave); document.addEventListener('visibilitychange', remember);
    return () => {
      remember();
      removeEventListener('keydown', key); removeEventListener('paste', paste);
      removeEventListener('pagehide', leave); document.removeEventListener('visibilitychange', remember);
      doc.onChange.delete(refresh); stopRemote();
      s.destroy(); surface.current = null;
    };
  }, [doc, add]);
  useEffect(() => { const at = placeIn(doc, route); if (at) surface.current?.jumpTo(at); }, [route, doc]);

  const s = () => surface.current!, page = doc.pages[state?.page ?? 0] ?? doc.pages[0];
  return (
    <div className={`notebook${reading ? ' reading' : ''}`}>
      <header className="topbar">
        {lead}
        <p className="crumbs"><Trail item={item} /><Title key={item.id} item={item} readOnly={reading} /></p>
        {!reading && <>
          <Toolbar slides={slides} onStickers={() => { setOverview(null); setShelf(!shelf); }} />
          <span className="bar" />
          <IconButton icon={Undo2} label="Undo" disabled={!doc.canUndo} onClick={() => s().reveal(doc.undo())} />
          <IconButton icon={Redo2} label="Redo" disabled={!doc.canRedo} onClick={() => s().reveal(doc.redo())} />
          <IconButton icon={ImagePlus} label="Add a picture" onClick={() => pickPictures(files => void addPictures(files, s()))} />
        </>}
        <ReadButton id={doc.id} />
        {slides && <IconButton icon={Search} label="Find in the slides" pressed={find} onClick={() => setFind(!find)} />}
        {!reading && <IconButton icon={FileText} label="Paper" pressed={!!paper} onClick={e => setPaper(paper ? null : anchorOf(e.currentTarget))} />}
        <IconButton icon={LayoutGrid} label="Pages" pressed={!!overview} onClick={() => { setShelf(false); setOverview(overview ? null : lastTab()); }} />
      </header>
      <div className="desk">
        <div className="surface" ref={host} role="application" aria-label="Notebook page" />
        {state && <div className="where">
          <button aria-label={`Page ${state.page + 1} of ${state.pages}. Open the contents`} onClick={() => { if (!s().writing) { setShelf(false); setOverview(overview === 'contents' ? null : 'contents'); } }}>{state.page + 1} of {state.pages}</button>
          {!state.fit && <button aria-label="Fit page to screen" onClick={() => { if (!s().writing) s().fit(); }}>{Math.round(state.scale * 100)}%</button>}
        </div>}
        {state?.tape && (reading || tool === 'tape') && <TapeButtons />}
        {state && !reading && <SelectionBar state={state} s={s} />}
        {state?.words && !reading && <WordsBar words={state.words} s={s} />}
        {find && slides && <FindBar doc={doc} s={() => surface.current} page={state?.page ?? 0} onClose={() => setFind(false)} />}
        {overview && <Pages doc={doc} current={state?.page ?? 0} onGo={i => s().goTo(i)} onExport={() => setExporting(true)} onClose={() => setOverview(null)} reading={reading} tab={overview} onTab={setOverview} place={() => s().position()} />}
        {shelf && !reading && <Suspense fallback={null}><Stickers onClose={() => setShelf(false)} onPick={inks => { setShelf(false); setTools({ tool: 'lasso' }); s().paste(inks); }} /></Suspense>}
      </div>
      {exporting && <ExportDialog item={item} onClose={() => setExporting(false)} />}
      {paper && !reading && <PaperMenu anchor={paper} doc={doc} page={page.id} onClose={() => setPaper(null)} />}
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

function SelectionBar({ state, s }: { state: SurfaceState; s: () => Surface }) {
  const { tool } = useTools();
  if (!state.selection) return tool === 'lasso' && state.clipboard ? <PasteButton onPaste={() => s().paste()} /> : null;
  return <Chosen sel={state.selection} act={s} />;
}

const PATTERNS: [Pattern, string][] = [['blank', 'Blank'], ['lined', 'Lined'], ['grid', 'Grid'], ['dotted', 'Dotted']];
const COLORS: [PaperColor, string][] = [['white', 'White'], ['cream', 'Cream'], ['dark', 'Dark']];
const SPACES: [Space, string][] = [['none', 'None'], ['right', 'Beside'], ['below', 'Below']];
function PaperMenu({ anchor, doc, page, onClose }: { anchor: Anchor; doc: Notebook; page: string; onClose: () => void }) {
  const rec = doc.page(page), now = rec?.paper ?? doc.paper, space = rec?.slide ? spaceOf(rec) : null;
  const [every, setEvery] = useState(!!space);   // one wide slide would make all the others look small
  const setSpace = (to: Space, all = every) => {
    const ids = all ? doc.pages.filter(p => p.slide).map(p => p.id) : [page];
    doc.setSpace(ids, to);
    void doc.hidesInk(ids).then(hidden => { if (hidden) notify('What you wrote in that space is hidden, not deleted.', { label: 'Undo', run: () => doc.undo() }); });
  };
  const set = (changes: Partial<Paper>) => doc.setPaper(every ? doc.pages.map(p => p.id) : [page], { ...now, ...changes });
  return (
    <Popover anchor={anchor} onClose={onClose} className="options paper" label="Paper">
      {space && <>
        <h3>Room for notes</h3>
        <div className="patterns">{SPACES.map(([s, label]) => <button key={s} aria-pressed={space === s} onClick={() => setSpace(s)}><i className={`space ${s}`} />{label}</button>)}</div>
      </>}
      {space !== 'none' && <><h3>Paper</h3>
      <div className="patterns">{PATTERNS.map(([p, label]) => <button key={p} aria-pressed={now.pattern === p} onClick={() => set({ pattern: p })}><i className={`${p} on-${now.color}`} />{label}</button>)}</div>
      <div className="patterns">{COLORS.filter(([c]) => !space || c !== 'dark').map(([c, label]) => <button key={c} aria-pressed={now.color === c} onClick={() => set({ color: c })}><i className={`blank on-${c}`} />{label}</button>)}</div></>}
      <label className="line"><input type="checkbox" checked={every} onChange={e => { setEvery(e.target.checked); if (!e.target.checked) return; if (space) setSpace(space, true); else doc.setPaper(doc.pages.map(p => p.id), now); }} />Use for {space ? 'every slide' : 'the whole notebook'}</label>
      <button className="line" onClick={() => { doc.addPage(doc.pages.findIndex(p => p.id === page)); onClose(); }}><Plus size={17} strokeWidth={1.75} />Add a blank page after this one</button>
    </Popover>
  );
}
