// A typed page: its name, the text, and the bars that appear around it when they are needed.
import 'katex/dist/katex.min.css';
import 'prosemirror-gapcursor/style/gapcursor.css';
import 'prosemirror-view/style/prosemirror.css';
import '../text/text.css';
import '../text/ink.css';
import { lazy, Suspense, useEffect, useLayoutEffect, useReducer, useRef, useState, type ReactNode, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import { AppWindow, ArrowLeft, Columns2, Ellipsis, Image as ImageIcon, Link2, LayoutTemplate, NotebookPen, PenLine, Plus, Redo2, Signature, Smile, Table2, Undo2 } from 'lucide-react';
import { waiting } from '../data/db';
import { pasted, pastedSheet, useClip } from '../ink/clipboard';
import type { Selection } from '../ink/surface';
import { isTape } from '../ink/tape';
import { setTools, useTools } from '../ink/tools';
import { fieldsOf } from '../data/bases';
import { keep } from '../data/keep';
import { baseOf, childrenOf, create, getItem, inTrash, rename, useItem, useShelf } from '../data/library';
import { Notebook } from '../data/notebook';
import type { Item, StrokeRec } from '../data/types';
import type { Box } from '../ink/stroke';
import { windowOf, type Win } from '../data/window-id';
import { beside as openBeside, cameFrom, closeBeside, follow, go, leaveRow, link, SCREENS, takeTitle, takeWords, useRoute } from '../route';
import { makePage, ownBook } from '../data/own-notebook';
import { pair, usedHere } from './side';
import { insertBlock } from '../text/commands';
import { PageEditor, type EditorNow } from '../text/editor';
import { InkLayer, type PadAt } from '../text/ink-layer';
import { jotsOf } from '../text/jots';
import { watchPinch } from '../text/large';
import { windowAt } from '../text/window-node';
import { goToPlace, placeIn } from '../text/place';
import { schema } from '../text/schema';
import { ago, anchorOf, IconButton, notify, Opening, part, type Anchor } from './bits';
import { Outline } from './Outline';
import { BlockMenu, ButtonMenu, choices, matching, type Choice } from './BlockMenu';
import { Missing, Trail } from './Folder';
import { DeskButton } from './Desk';
import { opened } from './here';
import { InkStyles } from './InkStyles';
import { LinkedFrom } from './LinkedFrom';
import { LinkPicker } from './LinkPicker';
import { ItemIcon, nameOf, routeOf, useItemMenu } from './items';
import { coverStyle, usePictureUrl } from './Thumb';
import { Pad } from './Pad';
import { PasteButton, SelectionBar } from './SelectionBar';
import { FormatBar, FormulaBox, Handle, TableBar } from './PageBars';
import { openTemplates } from './ask-template';
import { isReading, ReadButton, useReading } from './reading';
import { TapeButtons } from './TapeBar';
import { Toolbar } from './Toolbar';
import { openLink, openTarget } from './follow';
import type { WindowAt } from './WindowMenu';

const Stickers = part(() => import('./Stickers')), WindowMenu = part(() => import('./WindowMenu')), WindowPick = part(() => import('./WindowPick'));
const IconPicker = part(() => import('./PageLook').then(m => ({ default: m.IconPicker }))), CoverPicker = part(() => import('./PageLook').then(m => ({ default: m.CoverPicker })));
const making = () => import('../text/window-make'), failing = (what: string) => (e: unknown) => { console.error(e); notify(what); };

const NOTHING: EditorNow = { canUndo: false, canRedo: false, slash: null, link: null, chosen: null, math: null, table: null };

/** What a row of a database shows on top of its page. */
const Details = lazy(() => import('../base/Details').catch((e: unknown) => { console.error(e); return { default: (() => null) as never }; }));

/** After writing, whether a key goes on to the text. Not while a menu is open, and a button that has the focus keeps the keys it uses itself. */
function typesOn(e: KeyboardEvent, on: Element | null) {
  if ((e.ctrlKey || e.metaKey || e.altKey) && !e.getModifierState('AltGraph') || document.querySelector('.popover')) return false;
  const control = !!on?.closest('button, a[href], select, summary, [role="slider"]');
  if (e.isComposing || e.key === 'Process' || e.key === 'Dead' || e.key === 'Backspace' || e.key === 'Delete') return true;
  if (e.key.length === 1) return !control || e.key !== ' ';
  return !control && (e.key === 'Enter' || e.key === 'Home' || e.key === 'End' || e.key.startsWith('Arrow'));
}

export default function PageView({ id, lead }: { id: string; lead: ReactNode }) {
  useShelf();   // the pages around it and inside it
  const item = useItem(id), [version, again] = useReducer((v: number) => v + 1, 0);
  if (!item || item.kind !== 'page' || inTrash(item)) return <Missing />;
  return <Open key={`${id}:${version}`} item={item} lead={lead} onStale={again} />;
}

/** Keeps the whole page above the on-screen keyboard, so the toolbar and the cursor stay in view. */
function useKeyboard(editor: RefObject<PageEditor | null>) {
  const [covered, setCovered] = useState(0);
  useEffect(() => {
    const seen = visualViewport;
    if (!seen) return;
    const look = () => { const now = seen.scale > 1.01 ? 0 : Math.round(innerHeight - seen.height); setCovered(now > 80 ? now : 0); };
    seen.addEventListener('resize', look);
    return () => seen.removeEventListener('resize', look);
  }, []);
  useEffect(() => {
    if (!covered) return;
    scrollTo(0, 0);
    const v = editor.current?.view;
    if (v?.hasFocus()) v.dispatch(v.state.tr.scrollIntoView());
  }, [covered, editor]);
  return covered;
}

function Open({ item, lead, onStale }: { item: Item; lead: ReactNode; onStale: () => void }) {
  const all = useShelf(), base = baseOf(item), scroller = useRef<HTMLDivElement>(null), body = useRef<HTMLDivElement>(null), host = useRef<HTMLDivElement>(null), title = useRef<HTMLTextAreaElement>(null), editor = useRef<PageEditor | null>(null);
  const [now, setNow] = useState(NOTHING), [ready, setReady] = useState<PageEditor | null>(null), [failed, setFailed] = useState(false), [plus, setPlus] = useState<Anchor | null>(null);
  // While an address is typed the text loses the focus, so what was selected is kept here.
  const [address, setAddress] = useState<string | null>(null), chosen = useRef<EditorNow['chosen']>(null);
  if (now.chosen) chosen.current = now.chosen;
  const menu = useItemMenu(item.id), covered = useKeyboard(editor), id = item.id, style = item.ink ?? 'page';
  const root = useRef<HTMLDivElement>(null), lane = useRef<HTMLDivElement>(null), ink = useRef<InkLayer | null>(null);
  // `pen` is on after the pen touched the page, until you type again. `mouse` is for writing without a pen.
  const [pen, setPen] = useState(false), [mouse, setMouse] = useState(false), [pad, setPad] = useState<PadAt | null>(null);
  const [sel, setSel] = useState<Selection | null>(null), [shelf, setShelf] = useState(false), { tool } = useTools(), held = useClip().length > 0;
  const reading = useReading(item.id), [frame, setFrame] = useState<WindowAt | null>(null), [picking, setPicking] = useState(false);
  const openBook = (book: string, page: string, box?: Box) => follow({ at: 'notebook', id: book, page }, id, undefined, box && { page, box });
  // Opening large: a window opens its notebook at that page, and handwriting in the page opens in the pad on the whole screen.
  const [large, setLarge] = useState(false), larger = useRef((_el: Element) => {});
  larger.current = el => {
    const layer = ink.current;
    if (!layer) return;
    if (el.matches('.window')) { const v = windowAt(el); if (v?.page && v.doc) openBook(v.doc.id, v.page.id, v.onBoard); return; }
    const sketch = (el as HTMLElement).dataset.id;
    if (sketch && !reading) { setLarge(true); layer.open(sketch); }
  };
  useEffect(() => watchPinch(root.current!, t => t instanceof Element ? t.closest<HTMLElement>('.window, .ink-block') : null, true, el => larger.current(el)), []);
  useEffect(() => {
    if (!ready || !ink.current) return;
    ink.current.reading = reading;
    if (reading) { setPad(null); setPen(false); setMouse(false); setPlus(null); setAddress(null); }
  }, [reading, ready]);

  useEffect(() => {
    let gone = false, closed = () => {};
    const words = takeWords(), place = `place:${id}`, scroll = scroller.current!;
    let top = 0;   // kept while scrolling: when this page closes it is already off the screen, and has no place any more
    const scrolled = () => { top = scroll.scrollTop; };
    scroll.addEventListener('scroll', scrolled, { passive: true });
    const layer = ink.current = new InkLayer(style, root.current!, scroll, body.current!, lane.current!, {
      pen: on => { setPen(on); if (!on) { layer.mouse = false; setMouse(false); } }, pad: at => flushSync(() => { setPad(at); if (!at) setLarge(false); }), selected: setSel, follow: to => openLink(to, id), openWindow: openBook, windowMenu: (view, button) => setFrame(f => f?.view === view ? null : { view, anchor: anchorOf(button) }),
      tapped: fingers => { const e = editor.current, said = e?.step(fingers === 2); if (said) notify(said); },
    });
    // Keys while nothing is being typed: for handwriting chosen with the lasso, undo, and after writing, typing on.
    const key = (e: KeyboardEvent) => {
      const on = document.activeElement;
      if (!usedHere(root.current)) return;
      if (e.defaultPrevented || layer.reading || (on instanceof HTMLElement && (on.isContentEditable || on.matches('input, textarea'))) || document.querySelector('dialog[open]')) return;
      const k = e.key.toLowerCase(), command = e.ctrlKey || e.metaKey, chosen = layer.hasSelection;
      if (chosen && (k === 'delete' || k === 'backspace')) layer.remove();
      else if (chosen && k === 'escape') layer.clearSelection();
      else if (chosen && command && k === 'c') layer.copy();
      else if (chosen && command && k === 'd') layer.duplicate();
      else if (command && !e.altKey && (k === 'z' || k === 'y')) { if (k === 'y' || e.shiftKey) editor.current?.redo(); else editor.current?.undo(); }
      else if (layer.writing && !chosen && typesOn(e, on)) { if (!editor.current?.typeOn(e, layer.writtenLast())) return; }
      else return;
      e.preventDefault();
    };
    // While typing, the text takes what is pasted. Otherwise pictures and handwriting land on the page.
    const paste = (e: ClipboardEvent) => {
      const on = document.activeElement;
      if (!usedHere(root.current)) return;
      if ((on instanceof HTMLElement && (on.isContentEditable || on.matches('input, textarea'))) || document.querySelector('dialog[open]') || layer.reading) return;
      const { pictures, ink } = pasted(e.clipboardData), sheet = pastedSheet(e.clipboardData);
      if (sheet) showSheet(sheet);
      else if (pictures.length) void editor.current?.addPictures(pictures);
      else if (ink) { setTools({ tool: 'lasso' }); layer.paste(); }
      else return;
      e.preventDefault();
    };
    addEventListener('keydown', key); addEventListener('paste', paste);
    void PageEditor.open(host.current!, id, {
      ink: layer,
      openPage: to => { const there = getItem(to); if (there) follow(routeOf(there), id); },
      openLink: (to, newTab) => openTarget(to, id, undefined, newTab), stale: onStale, note: text => notify(text), toTitle: () => { const t = title.current!; t.focus(); t.setSelectionRange(t.value.length, t.value.length); },
      // Writing a formula opens the keyboard, and iPadOS only allows that while the tap is still being handled.
      changed: next => { if (gone) return; if (next.math) flushSync(() => setNow(next)); else setNow(next); },
    }).then(e => {
      if (gone) { e.destroy(); return; }
      editor.current = e;
      layer.start(e.view); layer.moved = () => e.tell(); layer.reading = isReading(id);
      if (import.meta.env.MODE !== 'production') Object.assign(window, { page: e, layer });
      setReady(e);
      if (words) e.find(words); else scroll.scrollTop = top = Number(localStorage.getItem(place)) || 0;
      closed = opened({ id, where: () => placeIn(e.view, scroll), show: at => goToPlace(e.view, scroll, at), put: wish => {
        if (layer.reading) return false;
        if (wish.ink) return layer.putInk(wish.ink.strokes, wish.ink.w, wish.ink.h);
        const { notebook: book, page, area: a, place } = wish.window ?? {};
        if (!book || !page) return false;
        showSheet({ book, page, ...(a && { area: { x0: a.x, y0: a.y, x1: a.x + a.w, y1: a.y + a.h } }), ...(place && { place }) });
        return true;
      } });
      const { doc } = e.view.state;
      if (takeTitle(id)) { const t = title.current!; t.focus({ preventScroll: true }); t.setSelectionRange(t.value.length, t.value.length); }
      else if (!layer.reading && !item.title && doc.childCount === 1 && !doc.firstChild!.content.size) title.current?.focus({ preventScroll: true });
    }, (error: unknown) => { console.error(error); if (!gone) setFailed(true); });
    const remember = () => { if (editor.current) keep(place, String(Math.round(top))); };
    addEventListener('pagehide', remember);
    return () => { gone = true; closed(); remember(); scroll.removeEventListener('scroll', scrolled); removeEventListener('pagehide', remember); removeEventListener('keydown', key); removeEventListener('paste', paste); editor.current?.destroy(); editor.current = null; layer.destroy(); ink.current = null; };
  }, [id]);

  const route = useRoute(), paired = route.at === 'page' && route.id === id && !!route.book;
  useEffect(() => { if (!paired) return; pair.put = showSheet; return () => { pair.put = null; }; }, [paired, id]);
  /** Its own notebook beside the page. A page without one gets one, with an empty first page. */
  const pairUp = () => {
    if (paired) return closeBeside(id);
    const own = ownBook(id);
    if (own) openBeside(id, own.id);
    else void makePage(id).then(made => { if (made) openBeside(id, made.page.notebook); }).catch(failing('The notebook could not be made.'));
  };
  const showSheet = (win: Win, at?: { x: number; y: number }) => void making().then(m => { if (ink.current) m.showPage(ink.current, win, undefined, at); }).catch(failing('The page could not be shown.'));
  const keepSketch = (sketch: string) => void making().then(m => editor.current && m.toNotebook(editor.current, id, sketch)).then(said => { if (said) notify(said); }).catch(failing('The sketch could not be moved.'));
  const newSheet = () => void making().then(m => ink.current && m.newWindow(ink.current, id)).then(said => { if (said) notify(said); }).catch(failing('The page could not be made.'));
  const showPage = (page: Item) => { const e = editor.current!; insertBlock(schema.nodes.page.create({ id: page.id }))(e.view.state, e.view.dispatch); };
  const addPage = () => { const page = create('page', id); showPage(page); go({ at: 'page', id: page.id }); };
  const addBase = () => void import('../base/data').then(m => { if (editor.current) showPage(m.makeBase(id)); });
  const addPicture = () => {
    const input = Object.assign(document.createElement('input'), { type: 'file', accept: 'image/*', multiple: true, hidden: true });
    input.onchange = () => { const files = [...input.files ?? []]; input.remove(); if (files.length) void editor.current?.addPictures(files); };
    input.oncancel = () => input.remove();
    document.body.append(input); input.click();
  };
  const byHand: Choice[] = [
    { label: 'Handwriting', hint: '', words: 'draw pen ink write', icon: Signature, run: () => ink.current?.addBlock() },
    { label: 'Sketch', hint: '', words: 'draw pen ink write pop-up pad', icon: PenLine, run: () => ink.current?.openEmpty() },
    { label: 'Handwriting page', hint: '', words: 'notebook paper sheet draw pen window', icon: NotebookPen, run: newSheet },
    { label: 'From a notebook…', hint: '', words: 'show page slide pdf window handwriting whiteboard place embed', icon: AppWindow, run: () => setPicking(true) },
  ];
  const linked: Choice[] = [
    { label: 'Link to a page', hint: '[[', words: 'mention notebook database reference @', icon: Link2, run: e => e.askLink() },
    { label: 'Page from a template', hint: '', words: 'new subpage template', icon: LayoutTemplate, run: () => openTemplates({ parent: id, pages: true, made: showPage }) },
  ];
  const database: Choice = { label: 'Database', hint: '', words: 'board calendar table kanban rows tasks assignments', icon: Table2, run: addBase };
  const list = choices(addPage, addPicture).flatMap(c => c.label === 'Picture' ? [c, ...byHand] : c.label === 'Page' ? [c, database, ...linked] : [c]);
  const state = ready?.view.state, jots = state ? jotsOf(state) : [];
  // Notes beside the text stay in sight, also after choosing another way of writing.
  const beside = style === 'beside' || jots.some(j => j.side), blank = !!state && !jots.length && state.doc.childCount === 1 && state.doc.firstChild!.type === schema.nodes.paragraph && !state.doc.firstChild!.content.size;
  useLayoutEffect(() => { if (ink.current) { ink.current.mode = style; ink.current.render(); } }, [style, beside, ready]);
  const penOn = pen || mouse, penBar = () => {
    const layer = ink.current;
    if (!layer || !ready) return;
    layer.mouse = !penOn; setMouse(!penOn);
    if (penOn) { setPen(false); layer.clearSelection(); if (!matchMedia('(pointer: coarse)').matches) layer.allowTyping(); } else layer.penIn();
  };
  const bar = () => root.current?.querySelector('.topbar')?.clientHeight ?? 52;
  // Pages inside this one that its text does not mention are listed at the end, so nothing is out of sight.
  const mentioned = new Set<string>();
  const strips = jots.flatMap(j => j.strokes.filter(isTape)), shown: string[] = [];
  ready?.view.state.doc.descendants(n => {
    const w = n.type === schema.nodes.page && windowOf(n.attrs.id);
    if (w) { mentioned.add(w.book); shown.push(w.page); }
    else if (n.type === schema.nodes.page) mentioned.add(n.attrs.id as string);
    else if (n.type === schema.nodes.ink) strips.push(...(n.attrs.strokes as StrokeRec[]).filter(isTape));
    return !n.isTextblock;
  });
  const taped = strips.length > 0 || shown.some(p => Notebook.holding(p)?.ink(p)?.some(i => isTape(i.rec))), tapes = { strips, pages: shown };
  const inside = ready ? childrenOf(all, id).filter(c => !mentioned.has(c.id)) : [];
  if (failed) return <div className="page"><div className="empty"><p>This page could not be opened. It is still stored on this device.</p><button className="solid" onClick={() => location.reload()}>Try again</button></div></div>;
  return (
    <div className={`notebook with-ink${beside ? ' in-beside' : ''}${reading ? ' reading' : ''}`} ref={root} style={covered ? { height: `calc(100% - ${covered}px)` } : undefined}>
      <header className="topbar">
        {lead}
        {base && !getItem(cameFrom() ?? null) && !SCREENS[cameFrom() ?? ''] && <IconButton icon={ArrowLeft} label={`Back to ${nameOf(base)}`} onClick={() => leaveRow(id, base.id)} />}
        <p className="crumbs"><Trail item={item} /><b>{item.icon && `${item.icon} `}{nameOf(item)}</b></p>
        <Edited at={item.updated} />
        <DeskButton item={item} />
        <IconButton icon={Columns2} label={paired ? 'Close the notebook beside' : 'Its notebook beside'} pressed={paired} onClick={pairUp} />
        {!reading && <>
          {style === 'popup' && <IconButton icon={Signature} label="New sketch" pressed={!!pad} disabled={!ready} onClick={() => ink.current?.openEmpty()} />}
          <IconButton icon={PenLine} label="Write by hand" pressed={penOn} disabled={!ready} onClick={penBar} />
          <IconButton icon={Plus} label="Add to the page" pressed={!!plus} disabled={!ready} onClick={e => setPlus(plus ? null : anchorOf(e.currentTarget))} />
          <span className="bar" />
          <IconButton icon={Undo2} label="Undo" disabled={!now.canUndo} onClick={() => ready?.undo()} />
          <IconButton icon={Redo2} label="Redo" disabled={!now.canRedo} onClick={() => ready?.redo()} />
        </>}
        <ReadButton id={item.id} disabled={!ready} />
        <IconButton icon={Ellipsis} label="Page actions" onClick={e => menu.open(item, anchorOf(e.currentTarget))} />
      </header>
      <div className="text-scroll" ref={scroller} onClick={e => {
        const on = e.target as Node, text = host.current;
        if (ready && text && !reading && (on === e.currentTarget || on === body.current) && e.clientY > text.getBoundingClientRect().bottom) ready.end();
      }}>
        {item.cover && <Band item={item} reading={reading} />}
        <div className={`text-body${item.cover ? ' has-cover' : ''}`} ref={body}>
          <PageHead item={item} reading={reading} />
          <Title ref={title} item={item} onEnter={rest => editor.current?.start(rest)} />
          {base && <Suspense fallback={<div style={{ height: fieldsOf(base).length * 40 + 60 }} />}><Details row={item} base={base} reading={reading} /></Suspense>}
          <div ref={host} />
          {!ready && <Opening what="page" />}
          {blank && !reading && <InkStyles item={item} />}
          <div className="lane" ref={lane} hidden={!beside} />
          {inside.length > 0 && <ul className="inside-list" aria-label="Pages inside this one">{inside.map(c => <li key={c.id}><a href={link(routeOf(c))}><ItemIcon item={c} size={18} />{nameOf(c)}</a></li>)}</ul>}
          {ready && <LinkedFrom id={id} />}
          {ready && !reading && <Handle editor={ready} body={body} scroller={scroller} now={now} list={list.filter(c => c.turns)} onKeep={keepSketch} onLarge={sketch => { const el = root.current?.querySelector(`.ink-block[data-id="${CSS.escape(sketch)}"]`); if (el) larger.current(el); }} />}
          {ready && !reading && now.table && <TableBar table={now.table} body={body} editor={ready} />}
          {ready && !reading && now.math && <FormulaBox key={`${now.math.block}`} math={now.math} body={body} editor={ready} />}
        </div>
      </div>
      {ready && state && !beside && <Outline view={ready.view} doc={state.doc} scroller={scroller} body={body} />}
      {!reading && (penOn || pad) && <div className={`pen-bar${pad ? ' above' : ''}`}>
        <Toolbar slides={false} tape={tapes} onStickers={() => setShelf(!shelf)} />
      </div>}
      {taped && (reading || (penOn && tool === 'tape')) && <TapeButtons on={tapes} />}
      {!reading && shelf && <Suspense fallback={null}><Stickers onClose={() => setShelf(false)} onPick={inks => { setShelf(false); setTools({ tool: 'lasso' }); ink.current?.paste(inks); }} /></Suspense>}
      {!reading && sel && ink.current && <SelectionBar sel={sel} act={() => ink.current!} top={bar()} send={() => ink.current?.chosenStrokes() ?? null} onKeep={ink.current.chosenBlock ? () => { const sketch = ink.current?.chosenBlock; if (sketch) keepSketch(sketch); } : undefined} />}
      {!reading && !sel && (penOn || pad) && tool === 'lasso' && held && <PasteButton top={bar() + 12} onPaste={() => ink.current?.paste()} />}
      {!reading && pad && ink.current && <Pad at={pad} large={large} layer={ink.current} root={root} onKeep={keepSketch} onClose={() => { setPad(null); setLarge(false); }} />}
      {ready && !reading && !now.math && (now.chosen || address !== null) && chosen.current && <FormatBar chosen={chosen.current} link={address} onLink={setAddress} editor={ready} />}
      {ready && !reading && now.slash && <BlockMenu rich grouped={!now.slash.text.trim()} rect={now.slash.rect} list={matching(list, now.slash.text)} keys={f => { ready.slashKey = f; }} onPick={c => ready.pickSlash(() => c.run(ready))} onClose={() => ready.closeSlash()} />}
      {ready && !reading && now.link && <LinkPicker link={now.link} item={item} editor={ready} />}
      {ready && !reading && plus && <ButtonMenu rich anchor={plus} list={list} onClose={() => setPlus(null)} onPick={c => { setPlus(null); c.run(ready); }} />}
      {ready && frame && <Suspense fallback={null}><WindowMenu key={frame.view.win.page} at={frame} editor={ready} reading={reading} onOpen={openBook} onClose={() => setFrame(null)} /></Suspense>}
      {ready && picking && <Suspense fallback={null}><WindowPick owner={id} onPick={showSheet} onClose={() => setPicking(false)} /></Suspense>}
      {menu.element}
    </div>
  );
}

/** "Edited 5 min ago", kept up to date while the page is open. */
function Edited({ at }: { at: number }) {
  const [, tick] = useReducer((n: number) => n + 1, 0);
  useEffect(() => { const t = setInterval(tick, 30_000); return () => clearInterval(t); }, []);
  return <span className="edited">Edited {ago(at)}</span>;
}

/** The big emoji above the name, and the buttons that add an emoji or a cover. */
function PageHead({ item, reading }: { item: Item; reading: boolean }) {
  const [picking, setPicking] = useState<{ what: 'icon' | 'cover'; at: Anchor } | null>(null);
  const pick = (what: 'icon' | 'cover') => (e: React.MouseEvent) => setPicking(picking?.what === what ? null : { what, at: anchorOf(e.currentTarget) });
  // Always there, empty or not, so that the text does not move when reading mode turns on or off.
  return <div className="page-head">
    {item.icon && <button className="page-icon" aria-label="Change the icon" disabled={reading} onClick={pick('icon')}>{item.icon}</button>}
    {!reading && (!item.icon || !item.cover) && <div className="head-buttons">
      {!item.icon && <button onClick={pick('icon')}><Smile size={16} strokeWidth={1.75} />Add icon</button>}
      {!item.cover && <button onClick={pick('cover')}><ImageIcon size={16} strokeWidth={1.75} />Add cover</button>}
    </div>}
    {picking && <Suspense fallback={null}>{picking.what === 'icon'
      ? <IconPicker item={item} anchor={picking.at} onClose={() => setPicking(null)} />
      : <CoverPicker item={item} anchor={picking.at} onClose={() => setPicking(null)} />}</Suspense>}
  </div>;
}

/** The cover across the top of the page. */
function Band({ item, reading }: { item: Item; reading: boolean }) {
  const url = usePictureUrl(item.cover, true), [picking, setPicking] = useState<Anchor | null>(null);
  return <div className="page-cover" style={coverStyle(item.cover, url)}>
    {!reading && <button className="plain" onClick={e => setPicking(picking ? null : anchorOf(e.currentTarget))}>Change cover</button>}
    {picking && <Suspense fallback={null}><CoverPicker item={item} anchor={picking} onClose={() => setPicking(null)} /></Suspense>}
  </div>;
}

function Title({ item, onEnter, ref }: { item: Item; onEnter: (rest: string) => void; ref: RefObject<HTMLTextAreaElement | null> }) {
  const [value, setValue] = useState(item.title), last = useRef(item.title), timer = useRef(0), keep = useRef(() => {});
  keep.current = () => { clearTimeout(timer.current); const now = getItem(item.id); if (now && last.current.trim() !== now.title) rename(item.id, last.current); };
  useEffect(() => { if (document.activeElement !== ref.current) { setValue(item.title); last.current = item.title; } }, [item.title, ref]);
  useEffect(() => { const f = () => keep.current(); waiting.add(f); addEventListener('pagehide', f); return () => { waiting.delete(f); removeEventListener('pagehide', f); f(); }; }, []);
  useLayoutEffect(() => {
    const t = ref.current!, fit = () => { t.style.height = '0'; t.style.height = `${t.scrollHeight}px`; };
    let width = t.clientWidth;
    fit();
    const sized = new ResizeObserver(() => { if (t.clientWidth !== width) { width = t.clientWidth; fit(); } });
    sized.observe(t);
    return () => sized.disconnect();
  }, [value, ref]);
  const set = (text: string) => { const v = text.replace(/\n/g, ' '); last.current = v; setValue(v); clearTimeout(timer.current); timer.current = window.setTimeout(() => keep.current(), 400); };
  return <textarea ref={ref} className="text-title" rows={1} aria-label="Page name" placeholder="Untitled" value={value} onChange={e => set(e.target.value)} onBlur={() => keep.current()}
    onKeyDown={e => {
      const t = e.currentTarget;
      if (e.nativeEvent.isComposing || t.readOnly) return;
      if (e.key === 'Enter') { e.preventDefault(); const rest = t.value.slice(t.selectionEnd); if (rest) set(t.value.slice(0, t.selectionStart)); keep.current(); onEnter(rest); }
      else if ((e.key === 'ArrowDown' || (e.key === 'Tab' && !e.shiftKey)) && t.selectionStart === t.value.length) { e.preventDefault(); onEnter(''); }
    }} />;
}
