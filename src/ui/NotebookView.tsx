import { useEffect, useReducer, useRef, useState } from 'react';
import { ClipboardPaste, Copy, CopyPlus, FileText, Highlighter, LayoutGrid, Plus, Redo2, Search, Trash2, Undo2 } from 'lucide-react';
import { getItem, inTrash, rename, useItems } from '../data/library';
import { Notebook, spaceOf, type Space } from '../data/notebook';
import type { Item, Paper, PaperColor, Pattern } from '../data/types';
import { INK_COLORS, setTools, tools, useTools } from '../ink/tools';
import { Surface, type SurfaceState } from '../ink/surface';
import { anchorOf, IconButton, notify, Popover, type Anchor } from './bits';
import { FindBar } from './FindBar';
import { Missing, Trail } from './Folder';
import { Pages } from './Pages';
import { ExportDialog } from './pdf';
import { Swatches, Toolbar } from './Toolbar';

export function NotebookView({ id, lead }: { id: string; lead: React.ReactNode }) {
  useItems();
  const item = getItem(id), [doc, setDoc] = useState<Notebook | null>(null), [failed, setFailed] = useState(false);
  useEffect(() => {
    let gone = false;
    setDoc(null); setFailed(false);
    Notebook.open(id).then(d => { if (!gone) setDoc(d); }, error => { console.error(error); if (!gone) setFailed(true); });
    return () => { gone = true; };
  }, [id]);
  if (!item || inTrash(item)) return <Missing />;
  if (failed) return <div className="page"><div className="empty"><p>This notebook could not be opened. Your notes are still stored on this device.</p><button className="solid" onClick={() => location.reload()}>Try again</button></div></div>;
  return doc?.id === id ? <Open key={id} doc={doc} item={item} lead={lead} /> : <div className="desk" />;
}

function readPlace(id: string): { page: string; offset: number } | null {
  try { return JSON.parse(localStorage.getItem(`place:${id}`) ?? 'null'); } catch { return null; }
}

function Open({ doc, item, lead }: { doc: Notebook; item: Item; lead: React.ReactNode }) {
  const host = useRef<HTMLDivElement>(null), surface = useRef<Surface | null>(null);
  const [state, setState] = useState<SurfaceState | null>(null), [, refresh] = useReducer((n: number) => n + 1, 0);
  const [overview, setOverview] = useState(false), [paper, setPaper] = useState<Anchor | null>(null);
  const [find, setFind] = useState(false), [exporting, setExporting] = useState(false), slides = doc.pages.some(p => p.slide);
  const [add] = useState(() => Object.assign(document.createElement('button'), { className: 'add-page' }));

  useEffect(() => {
    const s = surface.current = new Surface(host.current!, doc, setState, readPlace(doc.id), add);
    s.noText = () => notify('There is no text to select here. Scanned pages are pictures.');
    if (tools().tool === 'text' && !doc.pages.some(p => p.slide)) setTools({ tool: 'ball' });
    if (import.meta.env.MODE !== 'production') Object.assign(window, { surface: s, doc });
    add.textContent = 'Add page';
    add.onclick = () => { doc.addPage(); s.goTo(doc.pages.length - 1); };
    doc.onChange.add(refresh);
    const remember = () => { const at = s.position(); if (at) localStorage.setItem(`place:${doc.id}`, JSON.stringify(at)); };
    const key = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || document.querySelector('dialog[open]')) return;
      const k = e.key.toLowerCase(), command = e.ctrlKey || e.metaKey;
      if (command && k === 'z') { if (e.shiftKey) s.reveal(doc.redo()); else s.reveal(doc.undo()); }
      else if (command && k === 'y') s.reveal(doc.redo());
      else if (command && k === 'f' && doc.pages.some(p => p.slide)) setFind(true);
      else if (command && k === 'c') { const words = s.wordsText(); if (words) void copyText(words); else s.copy(); }
      else if (command && k === 'v') { setTools({ tool: 'lasso' }); s.paste(); }
      else if (command && k === 'd') s.duplicate();
      else if (command && k === '0') s.fit();
      else if (command && (k === '=' || k === '+')) s.zoomBy(1.25);
      else if (command && k === '-') s.zoomBy(0.8);
      else if (k === 'delete' || k === 'backspace') s.remove();
      else if (k === 'escape') s.clearSelection();
      else return;
      e.preventDefault();
    };
    addEventListener('keydown', key);
    addEventListener('pagehide', remember); document.addEventListener('visibilitychange', remember);
    return () => {
      remember();
      removeEventListener('keydown', key);
      removeEventListener('pagehide', remember); document.removeEventListener('visibilitychange', remember);
      doc.onChange.delete(refresh);
      s.destroy(); surface.current = null;
    };
  }, [doc, add]);

  const s = () => surface.current!, page = doc.pages[state?.page ?? 0] ?? doc.pages[0];
  return (
    <div className="notebook">
      <header className="topbar">
        {lead}
        <p className="crumbs"><Trail item={item} /><Title key={item.id} item={item} /></p>
        <Toolbar slides={slides} />
        <span className="bar" />
        <IconButton icon={Undo2} label="Undo" disabled={!doc.canUndo} onClick={() => s().reveal(doc.undo())} />
        <IconButton icon={Redo2} label="Redo" disabled={!doc.canRedo} onClick={() => s().reveal(doc.redo())} />
        {slides && <IconButton icon={Search} label="Find in the slides" pressed={find} onClick={() => setFind(!find)} />}
        <IconButton icon={FileText} label="Paper" pressed={!!paper} onClick={e => setPaper(paper ? null : anchorOf(e.currentTarget))} />
        <IconButton icon={LayoutGrid} label="Pages" pressed={overview} onClick={() => setOverview(!overview)} />
      </header>
      <div className="desk">
        <div className="surface" ref={host} role="application" aria-label="Notebook page" />
        {state && <button className="where" onClick={() => s().fit()} disabled={state.fit} aria-label={state.fit ? undefined : 'Fit page to screen'}>
          {state.page + 1} of {state.pages}{!state.fit && ` · ${Math.round(state.scale * 100)}%`}
        </button>}
        {state && <SelectionBar state={state} s={s} />}
        {state?.words && <WordsBar words={state.words} s={s} />}
        {find && slides && <FindBar doc={doc} s={() => surface.current} page={state?.page ?? 0} onClose={() => setFind(false)} />}
        {overview && <Pages doc={doc} current={state?.page ?? 0} onGo={i => s().goTo(i)} onExport={() => setExporting(true)} onClose={() => setOverview(false)} />}
      </div>
      {exporting && <ExportDialog item={item} onClose={() => setExporting(false)} />}
      {paper && <PaperMenu anchor={paper} doc={doc} page={page.id} onClose={() => setPaper(null)} />}
    </div>
  );
}

function Title({ item }: { item: Item }) {
  const [value, setValue] = useState(item.title);
  useEffect(() => setValue(item.title), [item.title]);
  const keep = () => { if (value.trim() !== item.title) rename(item.id, value); };
  return <input className="name" aria-label="Notebook name" placeholder="Untitled" value={value} size={Math.max(8, Math.min(28, value.length))}
    onChange={e => setValue(e.target.value)} onBlur={keep} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} />;
}

async function copyText(text: string) {
  try { await navigator.clipboard.writeText(text); notify('Text copied'); } catch (e) { console.error(e); notify('The text could not be copied.'); }
}
/** Keeps a small bar next to something on the page, and inside the desk. */
function nextTo({ x, y, w, h }: { x: number; y: number; w: number; h: number }, desk?: HTMLElement | null, half = 130) {
  const wide = desk?.clientWidth ?? 800, tall = desk?.clientHeight ?? 600, top = y > 62 ? y - 54 : y + h + 64 < tall ? y + h + 14 : 10;
  return { left: Math.max(half, Math.min(wide - half, x + w / 2)), top: Math.max(10, Math.min(tall - 60, top)) };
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
  const { tool } = useTools(), [colors, setColors] = useState(false), ref = useRef<HTMLDivElement>(null), sel = state.selection;
  useEffect(() => { if (!sel) setColors(false); }, [!sel]);
  if (!sel) return tool === 'lasso' && state.clipboard ? <button className="paste" onClick={() => s().paste()}><ClipboardPaste size={17} strokeWidth={1.75} />Paste</button> : null;
  return (
    <div ref={ref} className="selbar" role="toolbar" aria-label="Selected ink" style={nextTo(sel.rect, ref.current?.parentElement)}>
      <button className="icon" aria-label="Colour" title="Colour" aria-pressed={colors} onClick={() => setColors(!colors)}><i className="dot" style={{ background: sel.color ?? 'conic-gradient(#d92d20, #ea580c, #15803d, #2563eb, #7c3aed, #d92d20)' }} /></button>
      <IconButton icon={CopyPlus} label="Duplicate" onClick={() => s().duplicate()} />
      <IconButton icon={Copy} label="Copy" onClick={() => s().copy()} />
      <IconButton icon={Trash2} label="Delete" onClick={() => s().remove()} />
      {colors && <div className="under"><Swatches colors={INK_COLORS} value={sel.color} onPick={c => s().recolor(c)} /></div>}
    </div>
  );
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
