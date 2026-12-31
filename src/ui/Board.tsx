// What a whiteboard has on the screen besides the board itself: the zoom and the way back at the bottom, arrows to your places when
// the screen is empty, and the list of places with a small map. Loaded when a whiteboard is opened.
import { Suspense, useEffect, useReducer, useRef, useState } from 'react';
import { ArrowUp, CornerUpLeft, Ellipsis, FileDown, GalleryVerticalEnd, ImagePlus, Lock, LockOpen, Maximize2, Minimize2, PanelLeft, PenLine, Pencil, Presentation, Trash2, X } from 'lucide-react';
import type { Notebook } from '../data/notebook';
import { newId, type DocJson } from '../data/types';
import type { Board } from '../ink/board';
import type { Choice } from '../ink/box-make';
import { farTarget } from '../ink/board-draw';
import { PAPER } from '../ink/draw';
import { headingOf, squeeze, type Place } from '../ink/places';
import { hits } from '../ink/stroke';
import type { SurfaceState } from '../ink/surface';
import { setTools } from '../ink/tools';
import { boxOf, typedInk } from '../ink/typed';
import { ago, anchorOf, count, IconButton, Menu, notify, part, prompt, type Anchor } from './bits';
import { PlacePicture } from './PlacePicture';
import { pair } from './side';
import './board.css';

export { Board } from '../ink/board';

/** The pill at the bottom. A resting hand on it does nothing. */
export function BoardBar({ state, s, resting, children }: { state: SurfaceState; s: () => Board; resting: boolean; children?: React.ReactNode }) {
  const b = state.board!, tap = (f: (s: Board) => void) => () => { if (!s().writing) f(s()); }, percent = Math.round(state.scale * 100);
  return (
    <div className={`where board-bar${resting ? ' rest' : ''}`}>{children}
      {b.back && !b.whole && <button aria-label="Back to where you were" title="Back to where you were" onClick={tap(s => s.goBackOne())}><CornerUpLeft size={17} strokeWidth={2} /></button>}
      <button aria-label={b.whole ? 'Back to where you were' : `${percent}%. Show the whole board`} title={b.whole ? 'Back to where you were' : 'Whole board'} onClick={tap(s => s.toggleWhole())}>{b.whole ? <Minimize2 size={16} strokeWidth={2} /> : <Maximize2 size={16} strokeWidth={2} />}{percent < 1 ? '<1' : percent}%</button>
      {b.off ? <button aria-label="Back to the size you write at" title="Back to the size you write at" onClick={tap(s => s.fit())}><PenLine size={17} strokeWidth={2} />Writing size</button>
        : <button aria-label={b.locked ? 'Unlock the zoom' : 'Lock the zoom'} title={b.locked ? 'The zoom is locked: two fingers only move the board' : 'Lock the zoom'} aria-pressed={b.locked} onClick={tap(s => { s.locked = !b.locked; })}>{b.locked ? <Lock size={16} strokeWidth={2} /> : <LockOpen size={16} strokeWidth={2} />}</button>}
    </div>
  );
}

const BoardPick = part(() => import('./BoardPick'));
/** What can be put on a board besides ink and typed text. */
export function AddButton({ id, s, onPictures }: { id: string; s: () => Board; onPictures: () => void }) {
  const [menu, setMenu] = useState<Anchor | null>(null), [pick, setPick] = useState<'pages' | 'cards' | null>(null);
  const add = async (list: Choice[]) => {
    let told = false;
    const { makeBoxes } = await import('../ink/box-make'), slow = setTimeout(() => { told = true; notify('Adding them to the board…', undefined, 'busy'); }, 900);
    try {
      const made = await makeBoxes(list);
      if (made.length < list.length) notify(made.length ? 'Some of them could not be added.' : 'They could not be added.'); else if (told) notify(null);
      if (!made.length) return;
      setTools({ tool: 'lasso' });   // chosen, so that they can be moved right away
      s().addBoxes(made);
    } catch (e) { console.error(e); notify('They could not be added.'); } finally { clearTimeout(slow); }
  };
  return <>
    <IconButton icon={ImagePlus} label="Add to the board" pressed={!!menu} onClick={e => setMenu(menu ? null : anchorOf(e.currentTarget))} />
    {menu && <Menu anchor={menu} onClose={() => setMenu(null)} items={[
      { label: 'Picture…', icon: ImagePlus, run: onPictures },
      { label: 'Pages of a notebook or PDF…', icon: Presentation, run: () => setPick('pages') },
      { label: 'Cards for notes…', icon: GalleryVerticalEnd, run: () => setPick('cards') },
    ]} />}
    {pick && <Suspense fallback={null}><BoardPick what={pick} board={id} onPick={list => void add(list)} onClose={() => setPick(null)} /></Suspense>}
  </>;
}

/** Nothing is on the screen: where your writing is. */
export function WayBack({ state, s }: { state: SurfaceState; s: () => Board }) {
  const lost = state.board?.lost;
  if (!lost) return null;
  const tap = (f: () => void) => () => { if (!s().writing) f(); };
  return <div className="way-back">
    {lost.map(p => <button key={p.id} className="way" style={{ left: p.x, top: `min(${p.y}px, 100% - 144px - env(safe-area-inset-bottom, 0px))` }} aria-label={p.name ? `Go to ${p.name}` : 'Go to a place'} onClick={tap(() => s().toPlace(p.id))}><ArrowUp size={17} strokeWidth={2.2} style={{ transform: `rotate(${p.turn + Math.PI / 2}rad)` }} />{p.name && <span>{p.name}</span>}</button>)}
    <button className="solid to-writing" onClick={tap(() => s().toWriting())}>Back to my writing</button>
  </div>;
}

/** The whole board, small. Long empty stretches are drawn shorter, so that every place can be seen. */
function PlaceMap({ s, doc, places, look, onGo }: { s: Board; doc: Notebook; places: Place[]; look: string; onGo: (p: Place) => void }) {
  const ref = useRef<HTMLCanvasElement>(null), W = 300, room = 190, spans = (a: 'x0' | 'y0', z: 'x1' | 'y1') => places.map((p): [number, number] => [p.box[a], p.box[z]]);
  const long = (all: [number, number][]) => Math.max(260, all.reduce((n, [a, z]) => n + z - a, 0) / Math.max(1, all.length) * 0.35), sx = spans('x0', 'x1'), sy = spans('y0', 'y1'), x = squeeze(sx, long(sx)), y = squeeze(sy, long(sy));
  const k = Math.min((W - 20) / x.long, (room - 20) / y.long), H = Math.max(56, Math.round(y.long * k + 20)), ox = (W - x.long * k) / 2, oy = (H - y.long * k) / 2;
  const rects = places.map(p => ({ p, x: ox + x.at(p.box.x0) * k, y: oy + y.at(p.box.y0) * k, w: Math.max(5, (p.box.x1 - p.box.x0) * k), h: Math.max(5, (p.box.y1 - p.box.y0) * k) })), seen = s.window;
  useEffect(() => {
    const c = ref.current!, dpr = Math.min(2, devicePixelRatio || 1), ctx = c.getContext('2d')!, far = s.picture, { color } = doc.pages[0].paper;
    c.width = W * dpr; c.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = PAPER[color].page; ctx.fillRect(0, 0, W, H);
    ctx.imageSmoothingQuality = 'high';
    for (const { p: { box: b }, ...r } of rects) {
      ctx.fillStyle = color === 'dark' ? 'rgba(255,255,255,.07)' : 'rgba(50,48,44,.05)';
      ctx.beginPath(); ctx.roundRect(r.x - 2, r.y - 2, r.w + 4, r.h + 4, 3); ctx.fill();
      if (!far) continue;
      const t = farTarget(far);
      ctx.drawImage(far.canvas, t.x + b.x0 * far.res, t.y + b.y0 * far.res, (b.x1 - b.x0) * far.res, (b.y1 - b.y0) * far.res, r.x, r.y, r.w, r.h);
    }
    // where you are
    const x0 = Math.max(1, ox + x.at(seen.x0) * k), y0 = Math.max(1, oy + y.at(seen.y0) * k), x1 = Math.min(W - 1, ox + x.at(seen.x1) * k), y1 = Math.min(H - 1, oy + y.at(seen.y1) * k);
    ctx.strokeStyle = '#2383e2'; ctx.lineWidth = 1.5;
    if (x1 > x0 && y1 > y0) { ctx.beginPath(); ctx.roundRect(x0, y0, Math.max(4, x1 - x0), Math.max(4, y1 - y0), 3); ctx.stroke(); }
  }, [look, places, s.picture, Object.values(seen).map(Math.round).join(), H]);
  const go = (e: React.MouseEvent) => {
    const r = e.currentTarget.getBoundingClientRect(), px = (e.clientX - r.left) * W / r.width, py = (e.clientY - r.top) * H / r.height;
    const off = (t: typeof rects[0]) => Math.hypot(Math.max(t.x - px, 0, px - t.x - t.w), Math.max(t.y - py, 0, py - t.y - t.h));
    onGo(rects.reduce((a, b) => off(b) < off(a) ? b : a).p);
  };
  return <button className="place-map" aria-label="Map of the board. Tap a place to go there" onClick={go}><canvas ref={ref} aria-hidden="true" style={{ aspectRatio: `${W} / ${H}` }} /></button>;
}

/** The trial version has a button that fills a board, to try how it feels when it is very full. */
const TRIAL = import.meta.env.MODE !== 'production';
const heading = (text: string): DocJson => ({ type: 'doc', content: [{ type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text }] }] });
/** A name is a typed heading on the board: a new one goes above the writing, and one that is there gets another text. */
async function askName(doc: Notebook, place: Place) {
  const said = await prompt(place.name ? 'Rename this place' : 'Name this place', place.name ?? '', place.name ? 'Rename' : 'Add name'), name = said?.trim(), page = doc.pages[0];
  if (!name || name === place.name) return;
  const old = place.name ? doc.typed(page.id).filter(i => hits(i.box, place.box)).find(i => headingOf(i)?.text === place.name) : undefined;
  if (old) {
    let done = false;
    const b = boxOf(old), change = (d: DocJson): DocJson => { if (!done && d.type === 'heading' && words(d) === place.name) { done = true; return { ...d, content: [{ type: 'text', text: name }] }; } return d.content ? { ...d, content: d.content.map(change) } : d; }, next = change(b.doc);
    doc.change([old], [typedInk({ ...b, doc: next, text: b.text.replace(place.name!, name) })]);
    return;
  }
  doc.change([], [typedInk({ id: newId(), page: page.id, order: doc.nextOrder(), x: Math.round(place.box.x0), y: Math.round(place.box.y0 - 58), w: Math.max(260, Math.min(640, name.length * 19 + 20)), h: 42, doc: heading(name), text: name })]);
}
const words = (d: DocJson): string => (d.text ?? (d.content ?? []).map(words).join('')).trim();

/** Where a notebook has its pages: every place on the board, the one you wrote in last on top. */
export function PlaceList({ doc, s, reading, onExport, onClose }: { doc: Notebook; s: Board; reading: boolean; onExport: () => void; onClose: () => void }) {
  const [, look] = useReducer((n: number) => n + 1, 0), [menu, setMenu] = useState<{ place: Place; anchor: Anchor } | null>(null);
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    const w = panel.current!.offsetWidth;
    s.watch = look; s.panel = innerWidth < 700 ? 0 : w; look();   // what you go to is in the middle of what is left of the screen
    return () => { s.watch = null; s.panel = 0; };
  }, [s]);
  const all = s.allPlaces(), some = all.some(p => !p.stray), real = all.filter(p => !p.stray || !some), stray = all.filter(p => p.stray && some), { color } = doc.pages[0].paper;
  const go = (p: Place) => { s.goToPlace(p); if (innerWidth < 700) onClose(); };
  const clear = () => {
    const gone = stray.flatMap(p => s.inksOf(p));
    doc.change(gone, []);
    notify(stray.length === 1 ? 'Stray mark deleted' : `${stray.length} stray marks deleted`, { label: 'Undo', run: () => doc.undo() });
  };
  const card = (p: Place) => <li key={p.id}>
    <button className="sheet-button" aria-label={`Go to ${p.name ?? (p.stray && some ? 'a stray mark' : 'this place')}`} onClick={() => go(p)}><PlacePicture shows={() => s.contents} doc={doc} place={p} look={color} /></button>
    <div><span className={p.name ? '' : 'unnamed'}>{p.name ?? `Written ${ago(p.last)}`}</span>{!reading && (!p.stray || !some) && <IconButton icon={Ellipsis} size={17} label={`Actions for ${p.name ?? 'this place'}`} onClick={e => { const anchor = anchorOf(e.currentTarget); setMenu(m => m?.place.id === p.id ? null : { place: p, anchor }); }} />}</div>
  </li>;
  return (
    <aside ref={panel} className="overview places" aria-label="Places">
      <header><h2>Places</h2><IconButton icon={FileDown} label="Export the whiteboard" onClick={onExport} /><IconButton icon={X} label="Close places" onClick={onClose} /></header>
      <div className="place-scroll">
        {!all.length && <p className="none">{s.isReady ? 'Your places show here once you write. Leave a gap as wide as a hand, and a new place begins.' : 'Opening…'}</p>}
        {real.length > 1 && <PlaceMap s={s} doc={doc} places={real} look={color} onGo={go} />}
        {real.length > 0 && <ol>{real.map(card)}</ol>}
        {stray.length > 0 && <>
          <div className="stray-head"><h3>{count(stray.length, 'stray mark')}</h3>{!reading && <button className="link" onClick={clear}><Trash2 size={15} strokeWidth={1.75} />{stray.length > 1 ? 'Delete all' : 'Delete'}</button>}</div>
          <ol>{stray.map(card)}</ol>
        </>}
        {TRIAL && !reading && <p className="trial"><button className="plain" onClick={() => void import('../ink/board-fill').then(m => { m.fillBoard(doc); s.toggleWhole(); })}>Fill for testing: 30,000 strokes in 20 places</button></p>}
      </div>
      {menu && <Menu anchor={menu.anchor} onClose={() => setMenu(null)} items={[
        { label: menu.place.name ? 'Rename…' : 'Name…', icon: Pencil, run: () => void askName(doc, menu.place) },
        ...(pair.put ? [{ label: 'Show in the page beside', icon: PanelLeft, run: () => { const win = s.windowOn(menu.place.box); if (win) { pair.put?.(win); notify('Put in the page, live: what changes here shows there too.'); } } }] : []),
      ]} />}
    </aside>
  );
}
