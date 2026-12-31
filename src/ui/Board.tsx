// What a whiteboard has on the screen besides the board itself: the zoom and the way back at the bottom, arrows to your places when
// the screen is empty, all groups of places at once, and the list of places with a small map. Loaded when a whiteboard is opened.
import { Fragment, Suspense, useEffect, useLayoutEffect, useReducer, useRef, useState } from 'react';
import { ArrowUp, CornerUpLeft, Ellipsis, FileDown, GalleryVerticalEnd, ImagePlus, Lock, LockOpen, Maximize2, Minimize2, PanelLeft, PenLine, Pencil, Presentation, Trash2, X } from 'lucide-react';
import type { Notebook } from '../data/notebook';
import { newId, type DocJson } from '../data/types';
import type { Board } from '../ink/board';
import type { Choice } from '../ink/box-make';
import { farTarget, type FarPicture } from '../ink/board-draw';
import { PAPER } from '../ink/draw';
import { arrange, byRows, groupsOf, headingOf, screensOf, type Group, type Place } from '../ink/places';
import { hits, type Box } from '../ink/stroke';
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
      {b.back && !b.whole && !b.all && <button aria-label="Back to where you were" title="Back to where you were" onClick={tap(s => s.goBackOne())}><CornerUpLeft size={17} strokeWidth={2} /></button>}
      <button aria-label={b.whole ? 'Back to where you were' : `${percent}%. ${b.group ? 'Show all groups' : 'Show the whole board'}`} title={b.whole ? 'Back to where you were' : b.group ? 'All groups' : 'Whole board'} onClick={tap(s => s.toggleWhole())}>{b.whole ? <Minimize2 size={16} strokeWidth={2} /> : <Maximize2 size={16} strokeWidth={2} />}{b.all ? 'Back' : `${percent < 1 ? '<1' : percent}%`}</button>
      {b.all ? null : b.off ? <button aria-label="Back to the size you write at" title="Back to the size you write at" onClick={tap(s => s.fit())}><PenLine size={17} strokeWidth={2} />Writing size</button>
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
  if (state.board?.all) return <AllGroups s={s()} />;
  if (!lost) return null;
  const tap = (f: () => void) => () => { if (!s().writing) f(); };
  return <div className="way-back">
    {lost.map(p => <button key={p.id} className="way" style={{ left: p.x, top: `min(${p.y}px, 100% - 144px - env(safe-area-inset-bottom, 0px))` }} aria-label={`Go to ${p.name ?? (p.group ? 'a group' : 'a place')}${p.screens ? `, ${screensOf(p.screens)} away` : ''}`} onClick={tap(() => p.group ? s().toGroup(p.id) : s().toPlace(p.id))}><ArrowUp size={17} strokeWidth={2.2} style={{ transform: `rotate(${p.turn + Math.PI / 2}rad)` }} />{p.name && <span>{p.name}</span>}{p.screens > 0 && <small>{screensOf(p.screens)}</small>}</button>)}
    <button className="solid to-writing" onClick={tap(() => s().toWriting())}>Back to my writing</button>
  </div>;
}

/** Draws a part of the board from the coarse picture that it is on. */
function drawPart(ctx: CanvasRenderingContext2D, fars: FarPicture[], b: Box, x: number, y: number, w: number, h: number) {
  const far = fars.find(f => hits(f.area, b));
  if (!far) return;
  const t = farTarget(far);
  ctx.drawImage(far.canvas, t.x + b.x0 * far.res, t.y + b.y0 * far.res, (b.x1 - b.x0) * far.res, (b.y1 - b.y0) * far.res, x, y, w, h);
}
const sub = (g: Group) => g.places.length > 1 ? `${count(g.places.length, 'place')}, ${ago(g.last)}` : `Written ${ago(g.last)}`;

/** The whole board, small. Long empty stretches between the groups are drawn shorter, so that every place can be seen. */
function PlaceMap({ s, doc, groups, look, onGo }: { s: Board; doc: Notebook; groups: Group[]; look: string; onGo: (p: Place) => void }) {
  const ref = useRef<HTMLCanvasElement>(null), W = 300, room = 190, sizes = groups.map(({ box: b }) => ({ w: b.x1 - b.x0, h: b.y1 - b.y0 }));
  const all = arrange(groups.map(g => g.box), sizes, Math.max(260, sizes.reduce((n, q) => n + Math.max(q.w, q.h), 0) / sizes.length * 0.15), W / room);
  const k = Math.min((W - 20) / all.w, (room - 20) / all.h), H = Math.max(56, Math.round(all.h * k + 20)), ox = (W - all.w * k) / 2, oy = (H - all.h * k) / 2;
  const rects = groups.flatMap((g, i) => g.places.map(p => ({ p, x: ox + (all.at[i].x + p.box.x0 - g.box.x0) * k, y: oy + (all.at[i].y + p.box.y0 - g.box.y0) * k, w: Math.max(5, (p.box.x1 - p.box.x0) * k), h: Math.max(5, (p.box.y1 - p.box.y0) * k) }))), seen = s.window;
  useEffect(() => {
    const c = ref.current!, dpr = Math.min(2, devicePixelRatio || 1), ctx = c.getContext('2d')!, { color } = doc.pages[0].paper;
    c.width = W * dpr; c.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = PAPER[color].page; ctx.fillRect(0, 0, W, H);
    ctx.imageSmoothingQuality = 'high';
    for (const { p, x, y, w, h } of rects) {
      ctx.fillStyle = color === 'dark' ? 'rgba(255,255,255,.07)' : 'rgba(50,48,44,.05)';
      ctx.beginPath(); ctx.roundRect(x - 2, y - 2, w + 4, h + 4, 3); ctx.fill();
      drawPart(ctx, s.pictures, p.box, x, y, w, h);
    }
    // where you are
    ctx.strokeStyle = '#2383e2'; ctx.lineWidth = 1.5;
    groups.forEach(({ box: b }, i) => {
      if (!hits(b, seen)) return;
      const at = (v: number, from: number, to: number, start: number) => start + (Math.max(from, Math.min(to, v)) - from) * k, x = ox + all.at[i].x * k, y = oy + all.at[i].y * k;
      const x0 = at(seen.x0, b.x0, b.x1, x) - 3, y0 = at(seen.y0, b.y0, b.y1, y) - 3, x1 = at(seen.x1, b.x0, b.x1, x) + 3, y1 = at(seen.y1, b.y0, b.y1, y) + 3;
      ctx.beginPath(); ctx.roundRect(x0, y0, Math.max(4, x1 - x0), Math.max(4, y1 - y0), 3); ctx.stroke();
    });
  }, [look, groups, s.pictures, Object.values(seen).map(Math.round).join(), H]);
  const go = (e: React.MouseEvent) => {
    const r = e.currentTarget.getBoundingClientRect(), px = (e.clientX - r.left) * W / r.width, py = (e.clientY - r.top) * H / r.height;
    const off = (t: typeof rects[0]) => Math.hypot(Math.max(t.x - px, 0, px - t.x - t.w), Math.max(t.y - py, 0, py - t.y - t.h));
    onGo(rects.reduce((a, b) => off(b) < off(a) ? b : a).p);
  };
  return <button className="place-map" aria-label="Map of the board. Tap a place to go there" onClick={go}><canvas ref={ref} aria-hidden="true" style={{ aspectRatio: `${W} / ${H}` }} /></button>;
}

/** A group as a picture: its ink from the coarse picture, and its typed text. */
function GroupPicture({ s, g, w, h }: { s: Board; g: Group; w: number; h: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let gone = false;
    const c = ref.current!, dpr = Math.min(2, devicePixelRatio || 1), ctx = c.getContext('2d')!, { box: b } = g, doc = s.book, [page] = doc.pages, typed = doc.typed(page.id).filter(i => hits(i.box, b)), k = w * dpr / (b.x1 - b.x0);
    c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
    ctx.imageSmoothingQuality = 'high';
    for (let i = k < 0.5 ? 2 : 1; i > 0; i--) drawPart(ctx, s.pictures, b, 0, 0, c.width, c.height);   // so small, thin lines would be very pale
    if (typed.length) void import('../text/box-paint').then(m => m.pagePainter(page, typed, true)).then(draw => { if (gone) return; ctx.setTransform(k, 0, 0, k, -b.x0 * k, -b.y0 * k); draw(ctx); }).catch(console.error);
    return () => { gone = true; };
  }, [g, w, h, s.pictures]);
  return <canvas ref={ref} aria-hidden="true" style={{ width: w, height: h }} />;
}
const LINES = 50, NARROW = 124;   // room for the name below a picture
/** Every group as a small picture with its name, however far apart they are: in the order they have on the board, with the empty space between them drawn shorter. */
function AllGroups({ s }: { s: Board }) {
  const ref = useRef<HTMLDivElement>(null), [room, setRoom] = useState<{ w: number; h: number } | null>(null), [groups] = useState(() => s.groups);
  useLayoutEffect(() => {
    const e = ref.current!, look = () => setRoom({ w: e.clientWidth, h: e.clientHeight }), size = new ResizeObserver(look);
    look(); size.observe(e);
    const key = (k: KeyboardEvent) => { if (k.key === 'Escape') { k.preventDefault(); k.stopImmediatePropagation(); s.toggleWhole(); } };
    addEventListener('keydown', key, true);
    return () => { size.disconnect(); removeEventListener('keydown', key, true); };
  }, [s]);
  const long = ({ box: b }: Group) => Math.max(b.x1 - b.x0, b.y1 - b.y0), most = Math.max(...groups.map(long));
  /** Pictures of this size: a group that is four times as big gets twice the size. */
  const made = (size: number) => {
    const pics = groups.map(g => { const k = Math.max(84, size * Math.sqrt(long(g) / most)) / long(g), h = Math.max(36, (g.box.y1 - g.box.y0) * k); return { w: Math.max(36, (g.box.x1 - g.box.x0) * k), h }; });
    return { pics, all: arrange(groups.map(g => g.box), pics.map(({ w, h }) => ({ w: Math.max(NARROW, w) + 20, h: h + LINES + 20 })), 16, room!.w / room!.h) };
  };
  let show: ReturnType<typeof made> | null = null, w = 0, h = 0;
  if (room) {
    w = room.w - 24 - s.panel; h = room.h - 100;
    let lo = 90, hi = 460;
    for (let i = 0; i < 8; i++) { const mid = (lo + hi) / 2, { all } = made(mid); if (all.w <= w && all.h <= h) lo = mid; else hi = mid; }
    show = made(lo);
  }
  const go = (g: Group) => () => { if (!s.writing) s.goToGroup(g); };
  return <div ref={ref} className="all-groups" role="region" aria-label="All groups" data-paper={s.book.pages[0].paper.color}>
    {show && <div style={{ width: Math.max(w, show.all.w), height: Math.max(h, show.all.h) }}>{groups.map((g, i) => {
      const { at, w: aw, h: ah } = show.all, pic = show.pics[i], left = at[i].x + Math.max(0, (w - aw) / 2), top = at[i].y + Math.max(0, (h - ah) / 2);
      return <button key={g.id} style={{ left, top, width: Math.max(NARROW, pic.w) + 20 }} aria-label={`Go to ${g.name ?? 'a group without a name'}`} onClick={go(g)}><GroupPicture s={s} g={g} {...pic} /><b className={g.name ? '' : 'unnamed'}>{g.name ?? 'No name yet'}</b><small>{sub(g)}</small></button>;
    })}</div>}
  </div>;
}

/** The trial version has a button that fills a board, to try how it feels when it is very full. */
const TRIAL = import.meta.env.MODE !== 'production';
const heading = (text: string, level = 1): DocJson => ({ type: 'doc', content: [{ type: 'heading', attrs: { level }, content: [{ type: 'text', text }] }] });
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
/** The name of a group is a title above its first place, with very big letters. */
async function askTitle(doc: Notebook, g: Group) {
  const page = doc.pages[0], old = doc.typed(page.id).find(i => i.rec.id === g.titled), was = old && headingOf(old)?.text;
  const said = await prompt(was ? 'Rename this group' : 'Name this group', was ?? '', was ? 'Rename' : 'Add name'), name = said?.trim(), w = Math.max(300, Math.min(1600, (name?.length ?? 0) * 38 + 30));
  if (!name || name === was) return;
  if (old) { const b = boxOf(old); doc.change([old], [typedInk({ ...b, w: Math.max(b.w, w), doc: heading(name, 0), text: name })]); return; }
  const { box: b } = byRows(g.places)[0];
  doc.change([], [typedInk({ id: newId(), page: page.id, order: doc.nextOrder(), x: Math.round(b.x0), y: Math.round(b.y0 - 112), w, h: 86, doc: heading(name, 0), text: name })]);
}
const words = (d: DocJson): string => (d.text ?? (d.content ?? []).map(words).join('')).trim();

/** Where a notebook has its pages: every place on the board, group by group, the one you wrote in last on top. */
export function PlaceList({ doc, s, reading, onExport, onClose }: { doc: Notebook; s: Board; reading: boolean; onExport: () => void; onClose: () => void }) {
  const [, look] = useReducer((n: number) => n + 1, 0), [menu, setMenu] = useState<{ place?: Place; group?: Group; anchor: Anchor } | null>(null);
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    const w = panel.current!.offsetWidth;
    s.watch = look; s.panel = innerWidth < 700 ? 0 : w; look();   // what you go to is in the middle of what is left of the screen
    return () => { s.watch = null; s.panel = 0; };
  }, [s]);
  const all = s.allPlaces(), some = all.some(p => !p.stray), real = all.filter(p => !p.stray || !some), groups = groupsOf(real), parted = groups.length > 1 || !!groups[0]?.titled, stray = all.filter(p => p.stray && some), { color } = doc.pages[0].paper;
  const go = (p: Place) => { s.goToPlace(p); if (innerWidth < 700) onClose(); };
  const goAll = (g: Group) => { s.goToGroup(g); if (innerWidth < 700) onClose(); };
  const clear = () => {
    const gone = stray.flatMap(p => s.inksOf(p));
    doc.change(gone, []);
    notify(stray.length === 1 ? 'Stray mark deleted' : `${stray.length} stray marks deleted`, { label: 'Undo', run: () => doc.undo() });
  };
  const open = (e: React.MouseEvent<HTMLButtonElement>, of: { place: Place } | { group: Group }) => { const anchor = anchorOf(e.currentTarget), id = 'place' in of ? of.place.id : of.group.id; setMenu(m => m && (m.place ?? m.group)!.id === id && !!m.place === 'place' in of ? null : { ...of, anchor }); };
  /** The place of a group that has only one has its name above it already. */
  const card = (p: Place, alone = false) => <li key={p.id}>
    <button className="sheet-button" aria-label={`Go to ${p.name ?? (p.stray && some ? 'a stray mark' : 'this place')}`} onClick={() => go(p)}><PlacePicture shows={() => s.contents} doc={doc} place={p} look={color} /></button>
    {!alone && <div><span className={p.name ? '' : 'unnamed'}>{p.name ?? `Written ${ago(p.last)}`}</span>{!reading && (!p.stray || !some) && <IconButton icon={Ellipsis} size={17} label={`Actions for ${p.name ?? 'this place'}`} onClick={e => open(e, { place: p })} />}</div>}
  </li>;
  return (
    <aside ref={panel} className="overview places" aria-label="Places">
      <header><h2>Places</h2><IconButton icon={FileDown} label="Export the whiteboard" onClick={onExport} /><IconButton icon={X} label="Close places" onClick={onClose} /></header>
      <div className="place-scroll">
        {!all.length && <p className="none">{s.isReady ? 'Your places show here once you write. Leave a gap as wide as a hand, and a new place begins.' : 'Opening…'}</p>}
        {real.length > 1 && <PlaceMap s={s} doc={doc} groups={groups} look={color} onGo={go} />}
        {groups.map(g => { const alone = parted && g.places.length < 2; return <Fragment key={g.id}>
          {parted && <div className="group-head"><button onClick={() => goAll(g)} aria-label={`Show all of ${g.name ?? 'this group'}`}><h3 className={g.name ? '' : 'unnamed'}>{g.name ?? 'No name yet'}</h3><small>{sub(g)}</small></button>{!reading && <IconButton icon={Ellipsis} size={17} label={alone && !g.titled ? `Actions for ${g.name ?? 'this place'}` : `Actions for ${g.name ? `the group ${g.name}` : 'this group'}`} onClick={e => open(e, alone && !g.titled ? { place: g.places[0] } : { group: g })} />}</div>}
          <ol>{g.places.map(p => card(p, alone))}</ol>
        </Fragment>; })}
        {stray.length > 0 && <>
          <div className="stray-head"><h3>{count(stray.length, 'stray mark')}</h3>{!reading && <button className="link" onClick={clear}><Trash2 size={15} strokeWidth={1.75} />{stray.length > 1 ? 'Delete all' : 'Delete'}</button>}</div>
          <ol>{stray.map(p => card(p))}</ol>
        </>}
        {TRIAL && !reading && <p className="trial"><button className="plain" onClick={() => void import('../ink/board-fill').then(m => { m.fillBoard(doc); s.toggleWhole(); })}>Fill for testing: 30,000 strokes in 20 places</button></p>}
      </div>
      {menu && <Menu anchor={menu.anchor} onClose={() => setMenu(null)} items={[
        { label: (menu.place ? menu.place.name : menu.group!.titled) ? 'Rename…' : 'Name…', icon: Pencil, run: () => void (menu.place ? askName(doc, menu.place) : askTitle(doc, menu.group!)) },
        ...(pair.put && menu.place ? [{ label: 'Show in the page beside', icon: PanelLeft, run: () => { const win = s.windowOn(menu.place!.box); if (win) { pair.put?.(win); notify('Put in the page, live: what changes here shows there too.'); } } }] : []),
      ]} />}
    </aside>
  );
}
