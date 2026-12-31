// Writing with the pen on a typed page. The page scrolls and is typed on as usual, and the pen
// writes on top of it. When the pen lifts, the stroke is given to what it was written on:
//
//   on words          it stays with the first word it touches
//   beside the text   it stays with the line it is next to
//   on empty space    it becomes a block of handwriting, and the text below moves down.
//                     With "popup", a small pad opens under the pen, and closing it leaves a picture
//   in a window       it goes to the notebook page that the window shows, also when it ends outside
//   on the paper      with "beside", next to the text: it is held to the line it is next to
//
// The lasso selects handwriting anywhere on the page. Dropped somewhere else, it goes to what is there.
import { onGlass, setPenDown } from '../ink/pen';
import { closeHistory } from 'prosemirror-history';
import type { Node } from 'prosemirror-model';
import { NodeSelection, Plugin, TextSelection, type EditorState, type Transaction } from 'prosemirror-state';
import type { EditorView, NodeView } from 'prosemirror-view';
import { newId, type InkStyle, type Jot, type Pen, type StrokeRec } from '../data/types';
import { clip, setClip } from '../ink/clipboard';
import { drawInk, layered, shownColor } from '../ink/draw';
import { study } from '../ink/extras';
import { linkAt, linkOf, linksOf } from '../ink/links';
import { cut, Ink, moved, pack, partsOf, touches, turned, unpack, type Swipe } from '../ink/ink';
import { felt, LivePencil } from '../ink/pencil';
import { firstSize, loadPicture, onPictures, pictureStroke } from '../ink/pictures';
import { canErase, dragOf, handled, lookOf, Loop, makeFrame, partAt, pickedBy, recoloured, refilled, roomFor, showCorners, type Change, type Part } from '../ink/selecting';
import { reshape } from '../ink/shapes';
import { scribbled, Shaping } from '../ink/shaping';
import { grow, hits, join, newBox, outline, Stroke, type Box, type LinePoint } from '../ink/stroke';
import { keep, leanOf, padOf, pressureOf, timings, watchFrames, type Selection } from '../ink/surface';
import { colorAt, shownAt } from '../ink/take';
import { flipTape, freshTape, isPeeled, isTape, onTape, overTape } from '../ink/tape';
import { Taps } from '../ink/taps';
import { eraserLifted, isPen, onTools, setTools, takingColor, tookColor, tools, wrote } from '../ink/tools';
import { BookStep, DONE } from './bookstep';
import { coKey } from './collab';
import { afterBlock, insertBlock, lineInToggle } from './commands';
import { boxOf, inkOf, Piece } from './ink-piece';
import { InkStep, strokeChange } from './inkstep';
import { jotsOf, JotStep, lineAt } from './jots';
import { schema } from './schema';
import type { WindowView } from './window';
import { windowAt, Windows } from './window-node';

const n = schema.nodes;
const HOLD_MS = 450, HOLD_MOVE = 3.5, PALM_MS = 350;
const ROOM = 64;             // empty space kept under handwriting in a block, for the next line
const LANE = 420;            // the paper beside the text is this many units wide on every screen
const MIN_ROOM = 40;         // the least room the pen makes between two paragraphs
const FULL = 720;            // how wide the text is on a wide screen (text.css): what is put in is made for that, and shown smaller where the text is narrower
const MANY = 40;             // with more marks than this on a page, only those near the screen are measured after a change
const SMALL = 0.42, SMALL_TALL = 170, SMALL_PAD = 8;
const PAD_BAR = 44;

interface Point { x: number; y: number }
interface Spot { from: number; to: number }
/** A place that strokes belong to. x and y are where its zero point is, inside `on`. */
interface Area { key: string; kind: 'jot' | 'side' | 'block' | 'small' | 'pad' | 'window'; on: HTMLElement; x: number; y: number; k: number; strokes: StrokeRec[]; pos: number; h: number; jot?: Jot; win?: WindowView }
interface Action { move(events: PointerEvent[]): void; end(cancelled: boolean): void }
interface InkAttrs { id: string; strokes: StrokeRec[]; h: number; small: boolean; w: number }
export interface PadAt { x: number; y: number; w: number; h: number }
export interface InkOutside { pen: (on: boolean) => void; pad: (at: PadAt | null) => void; selected?: (s: Selection | null) => void; tapped?: (fingers: number) => void; follow?: (link: string) => void; /** A window's name was tapped, or its menu. */ openWindow?: (book: string, page: string, box?: Box) => void; windowMenu?: (view: WindowView, button: HTMLElement) => void }

/** How a small picture of handwriting is scaled to fit in the text. */
function smallShape(strokes: StrokeRec[]) {
  const box = boxOf(strokes) ?? { x0: 0, y0: 0, x1: 160, y1: 80 }, k = Math.min(SMALL, SMALL_TALL / (box.y1 - box.y0));
  return { k, box, w: Math.ceil((box.x1 - box.x0) * k) + SMALL_PAD * 2, h: Math.ceil((box.y1 - box.y0) * k) + SMALL_PAD * 2 };
}
/** Ink would be too thin to read in a small picture, so it is drawn heavier there. */
const heavy = new WeakMap<StrokeRec, StrokeRec>();
function bolder(s: StrokeRec) {
  let b = heavy.get(s);
  // Tape keeps its size, so that it covers the same as on the page.
  if (!b) heavy.set(s, b = s.pen === 'tape' ? s : { ...s, size: s.size * 1.7, pts: s.pts.map((v, i) => i % 3 === 2 && s.pen !== 'marker' ? v * 1.7 : v) });
  return b;
}
const attrs = (node: Node) => node.attrs as InkAttrs;
/** Changes made with the pen, and by this layer: not typing. */
const INK = 'ink', fromPen = (tr: Transaction) => tr.setMeta(INK, true);
/** A change typed in the text: not the pen's, nor one from another device or another version, nor an undo. */
const typedIn = (t: Transaction) => t.docChanged && !t.getMeta('appendedTransaction') && !t.getMeta(INK) && !t.getMeta(DONE) && !t.getMeta('history$') && t.getMeta('addToHistory') !== false && !t.getMeta('remote') && !t.getMeta('live');
/** How wide the text was where a block was written. For handwriting from before blocks knew it: as wide as the ink, so that it only shrinks when it would not fit. 0 when empty. */
const widthOf = ({ w, strokes }: InkAttrs) => w || Math.ceil(boxOf(strokes)?.x1 ?? 0);
/** What the pen can only tap, and not write on. The small bar in the corner of a window is on the paper: a stroke can begin there. */
const onControl = (t: EventTarget | null, pen = false) => t instanceof Element && !!t.closest('button, input, .handle, .formula, .tablebar, .pad-bar, .page-link, .inside-list a, .linked a, .base') && !(pen && t.closest('.window-bar'));
const isDark = () => document.documentElement.dataset.theme === 'dark';
const STAY: Change = { dx: 0, dy: 0, k: 1, a: 0 };
/** How far apart two boxes are. 0 when they touch. */
const apart = (a: Box, b: Box) => Math.hypot(Math.max(a.x0 - b.x1, b.x0 - a.x1, 0), Math.max(a.y0 - b.y1, b.y0 - a.y1, 0));
const around = (b: Box, x: number, up: number, down = up): Box => ({ x0: b.x0 - x, x1: b.x1 + x, y0: b.y0 - up, y1: b.y1 + down });

export class InkLayer {
  private view!: EditorView;
  private ink = document.createElement('div');
  private under = document.createElement('div');       // highlighter goes behind the words, so they stay readable
  private wet = document.createElement('canvas');
  private wetBox: Box | null = null;
  private left = 0; private top = 0; private dpr = 1;
  private areas: Area[] = [];
  /** Where the page was scrolled to when handwriting far from the screen was last left out, or null when all of it is measured. */
  private skipped: number | null = null;
  /**
   * On a page with many marks: where they are in the block of the page they are in, as they were last measured. Kept while the block stays the
   * same and as wide, so that typing in one block does not measure the marks in the others again. All are measured again when anything else may
   * have moved them, and a moment after kept places were used.
   */
  private spots = new WeakMap<Node, { w: number; at: Map<string, Point> }>();
  private kept = false;
  private settle = 0;
  private pieces = new Map<string, Piece>();
  private live: { id: number; action: Action; pen: boolean } | null = null;
  private lastPen = -1e9;
  private wrote = -1e9;   // when the pen last wrote something, and was not a tap
  private last: { key: string; box: Box; t: number } | null = null;
  private fingers = new Map<number, number>();
  /** On a tablet the page can only be typed in after a finger touched it, so that the first pen stroke is never read as typing. */
  private typable = !matchMedia('(pointer: coarse)').matches;
  private typed = false;
  private typedAt = -1e9;
  /** Counts how often the text was typed in, and when each piece was last written on. After typing, a new drawing only joins an older one that it touches. */
  private session = 0;
  private written = new Map<string, number>();
  private padEl: HTMLElement | null = null;
  private padId: string | null = null;
  private preview = new Map<string, StrokeRec[]>();   // what an eraser has left, while it is still down
  private stops: (() => void)[] = [];
  private frame = 0;
  /** Strokes chosen with the lasso: the ids of the chosen strokes of each place. */
  private chosen = new Map<string, Set<string>>();
  /** A stroke that changes in a notebook gets a new id. These are the new ones of the last change. */
  private renamed = new Map<string, string>();
  /** The windows onto notebook pages. */
  readonly windows: Windows;
  private lifted = false;
  private dragged = -1e9;   // when something was last dragged: the click that ends it is not a tap
  private ring = document.createElement('div');
  private told = 'null';
  /** Called when the page got another size, so that the bars around the text can follow. */
  moved = () => {};
  /** How wide the text is. Handwriting that was written where the text was wider is shown smaller. */
  private col = 0;
  /** The mouse writes too, for a laptop without a pen. */
  mouse = false;
  /** Read mode: the pen scrolls like a finger, and neither the text nor the handwriting can change. */
  private reads = false;
  get reading() { return this.reads; }
  set reading(on: boolean) {
    if (on === this.reads) return;
    this.reads = on;
    if (on) {
      if (this.live) { this.live.action.end(true); this.live = null; setPenDown(false); this.wet.style.pointerEvents = ''; }
      this.clearWet(); this.select(null); this.mouse = false;
      if (document.activeElement instanceof HTMLElement && this.root.contains(document.activeElement)) document.activeElement.blur();
      this.outside.pen(false);
    }
    this.titleFor(this.writing);
    this.view?.updateState(this.view.state);   // can it be typed in
  }

  /** `root` holds everything, `scroller` scrolls, `body` is the page inside it, and `paperBeside` is the paper next to the text, which may be hidden. */
  constructor(public mode: InkStyle, private root: HTMLElement, private scroller: HTMLElement, private body: HTMLElement, private paperBeside: HTMLElement, private outside: InkOutside) {
    this.windows = new Windows({
      scroller, open: (book, page, box) => outside.openWindow?.(book, page, box), menu: (view, button) => outside.windowMenu?.(view, button),
      ready: () => { if (!this.live) this.render(); }, changed: v => { if (!this.live && this.areas.some(a => a.win === v && this.chosen.has(a.key))) this.select(this.chosen); },
    });
    this.ink.className = 'ink-layer'; this.under.className = 'ink-layer under'; this.wet.className = 'wet over';
    makeFrame(this.ring);
    this.ink.append(this.ring);
    body.append(this.under, this.ink); root.append(this.wet);
    this.stops.push(onTools(() => { if (tools().tool !== 'lasso') this.select(null); }));
    const on = <K extends keyof HTMLElementEventMap>(type: K, f: (e: HTMLElementEventMap[K]) => void) => {
      root.addEventListener(type, f, { capture: true, passive: false }); this.stops.push(() => root.removeEventListener(type, f, { capture: true }));
    };
    on('pointerdown', this.down); on('pointermove', this.move);
    on('pointerup', e => this.up(e, false)); on('pointercancel', e => this.up(e, true));
    on('mousedown', e => { if (this.live) { e.preventDefault(); e.stopPropagation(); } });
    on('touchstart', this.touch);
    // Only on the page: a pen moves a little while tapping a button, and Safari drops the tap when that move is stopped.
    on('touchmove', e => { for (const t of e.changedTouches) this.taps.move(contact(t, e)); if (this.live || (!this.reads && stylus(e) && !onControl(e.target, true) && this.inside(e.target))) e.preventDefault(); });
    // A hand that landed before the pen must not count as a tap when it lifts.
    on('touchend', e => { for (const t of e.changedTouches) { if (this.taps.up(contact(t, e))) { e.preventDefault(); this.titleFor(true); this.typable = false; this.view.updateState(this.view.state); } const at = this.fingers.get(t.identifier); this.fingers.delete(t.identifier); if (at !== undefined && this.lastPen > at) e.preventDefault(); } });
    on('touchcancel', e => { for (const t of e.changedTouches) { this.fingers.delete(t.identifier); this.taps.up(contact(t, e), true); } });
    on('touchend', this.ended); on('touchcancel', this.ended);
    const hidden = () => { if (document.hidden) this.lose(); };
    document.addEventListener('visibilitychange', hidden); this.stops.push(() => document.removeEventListener('visibilitychange', hidden));
    on('focusin', e => { if (e.target instanceof Element && e.target.matches('.text-title')) outside.pen(false); });
    // Tapping tape or a link does not put the cursor there.
    const opens = (e: MouseEvent, then?: (on: On) => void) => {
      if (!this.view || this.live || onControl(e.target) || !this.inside(e.target)) return;
      const on = this.openable(at(e), true), mine = e.timeStamp - this.lastPen < 400;   // the click that follows the pen was handled already
      if (!on) return;
      e.preventDefault(); e.stopPropagation();
      if (!mine) then?.(on);
    };
    on('mousedown', e => opens(e)); on('click', e => opens(e, o => { if (performance.now() - this.dragged > 500) this.openUnder(o); }));
    this.stops.push(onTape(() => { this.pieces.forEach(p => p.refresh(isTape)); this.render(); }));
    root.addEventListener('click', this.tap); this.stops.push(() => root.removeEventListener('click', this.tap));
    const scrolled = () => this.soon();
    scroller.addEventListener('scroll', scrolled, { passive: true }); this.stops.push(() => scroller.removeEventListener('scroll', scrolled));
    this.sized.observe(root); this.sized.observe(body); this.stops.push(() => this.sized.disconnect());
    const title = body.querySelector('.text-title'), fonts = () => this.resized();
    if (title) this.sized.observe(title);
    document.fonts.addEventListener('loadingdone', fonts); this.stops.push(() => document.fonts.removeEventListener('loadingdone', fonts));
    const theme = new MutationObserver(() => this.render());
    theme.observe(document.documentElement, { attributeFilter: ['data-theme'] }); this.stops.push(() => theme.disconnect());
    this.stops.push(onPictures(() => { this.pieces.forEach(p => p.refresh()); this.render(); }));   // a picture that was loading is there
  }
  private resized() {
    if (!this.view) return;
    // Not under the pen: once it lifts.
    if (this.live) { this.late = true; return; }
    this.late = false; this.measure(); this.columns(); this.render(); this.moved();
  }
  /** The page got another size while the pen was down. */
  private late = false;
  /** Keeps the width of the text, which the heights of the blocks of handwriting follow. */
  private columns() { const col = this.view.dom.clientWidth; if (col && col !== this.col) { this.col = col; this.body.style.setProperty('--col', `${col}px`); } }
  /** How much smaller a block is shown than it was written. Handwriting from before blocks knew their width only shrinks when it would not fit. */
  private fit(node: Node) { const w = widthOf(attrs(node)); return this.col && w ? Math.min(1, this.col / w) : 1; }
  private sized = new ResizeObserver(() => this.resized());
  private get lane() { return this.paperBeside.offsetParent ? this.paperBeside : null; }
  /** True while the page is for the pen, and typing is off. */
  get writing() { return !this.typable; }
  get busy() { return !!this.live; }
  /** What the editor needs to work together with this. */
  plugin() {
    return new Plugin({
      props: {
        // iPadOS turns pen strokes on text that can be typed in into letters, so while the pen is used it can't be.
        editable: () => this.typable && !this.reads,
        nodeViews: { ink: (node, _, getPos) => this.block(node, getPos) },
        handleTextInput: (view, _from, _to, text) => {   // typing never replaces handwriting that is selected
          const sel = view.state.selection;
          if (!(sel instanceof NodeSelection) || sel.node.type !== n.ink) return false;
          const tr = view.state.tr.insert(sel.to, n.paragraph.create(null, schema.text(text)));
          view.dispatch(tr.setSelection(TextSelection.create(tr.doc, sel.to + 1 + text.length)).scrollIntoView());
          return true;
        },
        handleDOMEvents: { focus: () => { this.typed = true; this.typedAt = performance.now(); this.session++; this.select(null); this.outside.pen(false); return false; } },
      },
      appendTransaction: (trs, old, state) => {
        if (!trs.some(t => t.docChanged)) return null;
        // A copied block needs an id of its own, or opening the copy would open the first one.
        const seen = new Set<string>(), again: number[] = [];
        state.doc.descendants((c, pos) => { if (c.type === n.ink) { if (seen.has(c.attrs.id as string)) again.push(pos); seen.add(c.attrs.id as string); } return !c.isTextblock; });
        let tr = again.length ? again.reduce((t, pos) => t.setNodeAttribute(pos, 'id', newId()), state.tr) : null;
        // Room with nothing written in it closes once typing starts, somewhere else. Not while the page is edited live: it may be about to be written in there.
        if (!this.reads && !this.live && this.view?.hasFocus() && !coKey.getState(state)?.on && trs.some(typedIn)) {
          const holes = this.holes(state.doc);
          if (holes.length) { tr = this.close(tr ?? state.tr, holes); this.keepPlace(old, trs, tr); }
        }
        return tr;
      },
      view: view => {
        this.view = view;
        return {
          update: (_, old) => {
            // The line typed in stays where it was on the screen when room above it closed.
            if (this.steady) { const { pos, top } = this.steady; this.steady = null; if (pos <= view.state.doc.content.size) this.scroller.scrollTop += view.coordsAtPos(pos).top - top; }
            if (old.doc !== view.state.doc || jotsOf(old) !== jotsOf(view.state)) this.render(true);
          },
        };
      },
    });
  }
  start(view: EditorView) { this.view = view; this.sized.observe(view.dom); this.measure(); this.columns(); this.render(); }
  /** Blocks of handwriting with nothing in them: left by erasing, or room that was made and not written in. Small sketches are kept. */
  private holes(doc: Node) {
    const out: number[] = [];
    doc.descendants((c, pos) => { if (c.type === n.ink && !c.attrs.small && !(c.attrs.strokes as StrokeRec[]).length) out.push(pos); return !c.isTextblock && c.type !== n.ink; });
    return out;
  }
  private close(tr: Transaction, holes: number[]) {
    for (const pos of holes.reverse()) { const at = tr.mapping.map(pos); if (tr.doc.resolve(at).parent.childCount > 1) tr.delete(at, at + 1); }
    return tr;
  }
  /** Closes the room that has nothing written in it, as one step to undo. When the page closes. */
  closeHoles() {
    const { view } = this, holes = view && !view.isDestroyed ? this.holes(view.state.doc) : [];
    if (holes.length) view.dispatch(fromPen(this.close(view.state.tr, holes)));
  }
  /** Where the line that is typed in begins, in the page after the change, and where it was on the screen: it stays there while room above it closes. */
  private steady: { pos: number; top: number } | null = null;
  private keepPlace(old: EditorState, trs: readonly Transaction[], tr: Transaction) {
    const start = old.selection.$head.start();
    this.steady = { pos: tr.mapping.map(trs.reduce((p, t) => t.mapping.map(p), start)), top: this.view.coordsAtPos(start).top };
  }
  destroy() {
    this.live?.action.end(true); this.live = null; setPenDown(false);
    cancelAnimationFrame(this.frame); clearTimeout(this.settle); this.taps.stop();
    this.stops.forEach(f => f());
    this.pieces.forEach(p => p.remove()); this.windows.destroy();
    this.wet.width = this.wet.height = 0; this.wet.remove(); this.ink.remove(); this.under.remove();
  }

  /* ---------- what is where ---------- */
  private measure() {
    const r = this.root.getBoundingClientRect(), dpr = devicePixelRatio || 1, w = Math.round(r.width * dpr), h = Math.round(r.height * dpr);
    this.left = r.left; this.top = r.top; this.dpr = dpr;
    if (w === this.wet.width && h === this.wet.height) return;
    this.wet.width = w; this.wet.height = h; this.wetBox = null;
    this.wet.style.width = `${w / dpr}px`; this.wet.style.height = `${h / dpr}px`;
  }
  private snap(v: number) { return Math.round(v * devicePixelRatio) / devicePixelRatio; }
  /** A place on the screen as a place in the ink layer, on whole device pixels. */
  private toLayer(x: number, y: number): Point { const r = this.ink.getBoundingClientRect(); return { x: this.snap(x) - r.left, y: this.snap(y) - r.top }; }
  /** The place of an area's zero point on the screen. */
  private origin(a: Area): Point { const r = a.on.getBoundingClientRect(); return { x: r.left + a.x, y: r.top + a.y }; }
  private onScreen(a: Area, strokes = a.strokes): Box | null {
    const b = boxOf(strokes), o = this.origin(a);
    return b && { x0: o.x + b.x0 * a.k, y0: o.y + b.y0 * a.k, x1: o.x + b.x1 * a.k, y1: o.y + b.y1 * a.k };
  }
  private find(keep = false): Area[] {
    const out: Area[] = [], { view, ink } = this, { doc } = view.state, taken = new Map<string, number>();
    const unique = (key: string) => { const c = (taken.get(key) ?? 0) + 1; taken.set(key, c); return c > 1 ? `${key}#${c}` : key; };   // copies have the same id
    doc.descendants((node, pos) => {
      if (node.type === n.page) {
        const win = windowAt(view.nodeDOM(pos));
        win?.settle();
        if (win?.open) out.push({ key: unique(node.attrs.id as string), kind: 'window', on: win.paper, get x() { return -win.area.x0 * win.k; }, get y() { return -win.area.y0 * win.k; }, get k() { return win.k; }, get strokes() { return win.strokes; }, pos, h: 0, win });
        return false;
      }
      if (node.type !== n.ink) return !node.isTextblock;
      const dom = view.nodeDOM(pos) as HTMLElement | null, { id, strokes, h, small } = attrs(node);
      if (this.padId === id && this.padEl && !out.some(a => a.kind === 'pad')) out.push({ key: 'pad', kind: 'pad', on: this.padEl, x: 0, y: 0, k: 1, strokes, pos, h });
      if (!dom || dom.offsetParent === null) return false;
      const r = dom.getBoundingClientRect();
      if (!small) { out.push({ key: unique(id), kind: 'block', on: ink, ...this.toLayer(r.left, r.top), k: this.fit(node), strokes, pos, h }); return false; }
      // A small picture is made narrower when the text is.
      const { k, box, w } = smallShape(strokes), f = Math.min(1, r.width / w);
      out.push({ key: unique(id), kind: 'small', on: ink, ...this.toLayer(r.left + (SMALL_PAD - box.x0 * k) * f, r.top + (SMALL_PAD - box.y0 * k) * f), k: k * f, strokes: strokes.map(bolder), pos, h });
      return false;
    });
    const beside: { a: Area; b: Box }[] = [], lane = this.lane?.getBoundingClientRect(), jots = jotsOf(view.state), tops: number[] = [];
    doc.forEach((_, at) => tops.push(at));
    const many = jots.length > MANY, near = many ? this.nearby(tops) : null, boxes = new Map<number, DOMRect | null>();
    this.skipped = near && this.scroller.scrollTop; this.kept = false;
    const topBox = (i: number) => { let r = boxes.get(i); if (r === undefined) { const dom = view.nodeDOM(tops[i]); boxes.set(i, r = dom instanceof HTMLElement ? dom.getBoundingClientRect() : null); } return r; };
    // Where a mark's word or line is: as it was in its block, when the block stayed the same.
    const spot = (jot: Jot) => {
      let i = 0;
      for (let hi = tops.length - 1; i < hi;) { const mid = (i + hi + 1) >> 1; if (tops[mid] <= jot.pos) i = mid; else hi = mid - 1; }
      const r = i < tops.length ? topBox(i) : null;
      if (!r) return this.lineRect(jot);
      const node = doc.child(i), key = `${jot.id} ${jot.pos - tops[i]} ${jot.to}`;
      let known = this.spots.get(node);
      if (!known || known.w !== r.width) this.spots.set(node, known = { w: r.width, at: new Map() });
      const was = keep && known.at.get(key);
      if (was) { this.kept = true; return { x: r.left + was.x, y: r.top + was.y }; }
      const p = this.lineRect(jot);
      if (p) known.at.set(key, { x: p.x - r.left, y: p.y - r.top });
      return p;
    };
    const base = ink.getBoundingClientRect(), at = (x: number, y: number): Point => ({ x: this.snap(x) - base.left, y: this.snap(y) - base.top });   // as toLayer, measured once
    for (const jot of jots) {
      if (near && !jot.side && (jot.pos < near.from || jot.pos > near.to) && !this.chosen.has(jot.id)) continue;
      const line = many ? spot(jot) : this.lineRect(jot), b = boxOf(jot.strokes);
      if (!line || !b) continue;
      if (!jot.side) out.push({ key: jot.id, kind: 'jot', on: ink, ...at(line.x, line.y), k: jot.w && this.col ? Math.min(1, this.col / jot.w) : 1, strokes: jot.strokes, pos: jot.pos, h: 0, jot });
      else if (lane) beside.push({ b, a: { key: jot.id, kind: 'side', on: ink, ...at(lane.left, line.y), k: lane.width / LANE, strokes: jot.strokes, pos: jot.pos, h: 0, jot } });
    }
    // When the text gets shorter, notes beside it would land on each other. The lower one makes way.
    let low = -Infinity;
    beside.sort((p, q) => p.a.y + p.b.y0 * p.a.k - q.a.y - q.b.y0 * q.a.k);
    for (const { a, b } of beside) {
      a.y += this.snap(Math.max(0, low - a.y - b.y0 * a.k));
      low = Math.max(low, a.y + b.y1 * a.k);
      out.push(a);
    }
    this.body.style.minHeight = beside.length ? `${Math.ceil(low) + 260}px` : '';
    return out;
  }
  /**
   * On a page with many marks, only those near the screen are measured, so that a typed letter stays quick: the part of the text that is on the
   * screen or up to a screen away from it, as positions. Notes beside the text are always measured, as they make way for each other.
   */
  private nearby(starts: number[]): { from: number; to: number } | null {
    if (!starts.length) return null;
    const { view } = this, { doc } = view.state, s = this.scroller.getBoundingClientRect(), top = s.top - s.height, bottom = s.bottom + s.height;
    const rect = (i: number) => { const dom = view.nodeDOM(starts[i]); return dom instanceof HTMLElement ? dom.getBoundingClientRect() : null; };
    let lo = 0, hi = starts.length - 1;
    while (lo < hi) { const mid = (lo + hi) >> 1, r = rect(mid); if (r && r.bottom < top) lo = mid + 1; else hi = mid; }   // the first block that ends below `top`
    const first = lo;
    hi = starts.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1, r = rect(mid); if (r && r.top > bottom) hi = mid - 1; else lo = mid; }   // the last that starts above `bottom`
    return { from: starts[first], to: starts[lo] + doc.child(lo).nodeSize };
  }
  /** Where the word or line is that a piece of handwriting holds on to. Null when it is inside a closed toggle. */
  private lineRect(j: Jot): Point | null {
    const { view } = this, { doc } = view.state;
    if (j.pos > doc.content.size || !lineAt(doc, j)) return null;
    const $pos = doc.resolve(j.pos), dom = j.to === 'block' ? view.nodeDOM(j.pos) : $pos.depth ? view.nodeDOM($pos.before()) : null;
    if (!(dom instanceof HTMLElement) || dom.offsetParent === null) return null;
    // What holds on to a line, and not to the start of it, was beside a line that was joined to the one before: it stays beside where that text went.
    const inside = j.to === 'line' && j.pos !== $pos.start();
    if (j.side || j.to === 'block') { const r = dom.getBoundingClientRect(); return { x: r.left, y: inside ? view.coordsAtPos(j.pos, 1).top : r.top }; }
    const c = view.coordsAtPos(j.pos, 1);
    return { x: inside ? view.coordsAtPos($pos.start(), 1).left : c.left, y: c.top };
  }

  private soon() {
    this.frame ||= requestAnimationFrame(() => {
      this.frame = 0;
      if (!this.live) {
        // Scrolled half a screen from where handwriting far away was left out: what is near now is measured.
        if (this.skipped !== null && Math.abs(this.scroller.scrollTop - this.skipped) > this.scroller.clientHeight / 2) this.render(true); else this.fill();
        this.windows.wake();
      }
      if (this.chosen.size) this.report();
    });
  }
  /** Measures where all handwriting is and shows it. With `keep`, on a page with many marks, those in blocks that stayed the same are not measured again. */
  render(keep = false) {
    if (!this.view || this.view.isDestroyed) return;
    clearTimeout(this.settle);
    if (!keep) this.spots = new WeakMap();
    this.areas = this.find(keep);
    if (this.kept) this.settle = window.setTimeout(() => { if (!this.live) this.render(); }, 400);   // for what moves without a change to the text, like a formula that finished loading
    this.show();
    if (this.chosen.size) this.select(this.chosen);   // undo can take chosen strokes away, and the page can move
  }
  private show() {
    const dark = isDark(), stay = new Set<string>();
    const put = (key: string, on: HTMLElement, strokes: StrokeRec[], a: Area) => {
      let p = this.pieces.get(key);
      if (p && p.el.parentElement !== on) { p.remove(); p = undefined; }
      if (!p) this.pieces.set(key, p = new Piece(on));
      p.show(strokes, a.x, a.y, a.k, dark);
      stay.add(key);
    };
    for (const a of this.areas) {
      if (a.win) { a.win.preview(this.preview.get(a.key) ?? null); continue; }   // it draws itself
      let strokes = this.preview.get(a.key) ?? a.strokes;
      if (strokes.some(isTape)) {   // tape is over everything, also over handwriting that belongs to another place
        put(`${a.key}/tape`, a.on, strokes.filter(isTape), a);
        this.pieces.get(`${a.key}/tape`)!.el.classList.add('tape');
        strokes = strokes.filter(s => !isTape(s));
      }
      if (a.kind !== 'jot' || !strokes.some(isUnder)) { put(a.key, a.on, strokes, a); continue; }
      put(`${a.key}/under`, this.under, strokes.flatMap(s => isMarker(s) ? [s] : s.fill ? [partsOf(s)[0]] : []), a);
      put(a.key, a.on, strokes.flatMap(s => isMarker(s) ? [] : s.fill ? [partsOf(s)[1]] : [s]), a);
    }
    for (const [key, p] of this.pieces) if (!stay.has(key)) { p.remove(); this.pieces.delete(key); }
    this.fill();
  }
  private fill() {
    const s = this.scroller.getBoundingClientRect(), top = s.top - this.ink.getBoundingClientRect().top;
    for (const [key, p] of this.pieces) if (key === 'pad' || key === 'pad/tape') p.near(-1e6, 1e6); else p.near(top - s.height * 0.7, top + s.height * 1.7);
  }

  /* ---------- fingers ---------- */
  private penBefore = false;
  /** Two or three fingers only undo and redo while the page is for the pen. While typing, iPadOS has its own gestures for text. */
  private taps = new Taps(fingers => { if (!this.reads && tools().writing.taps) this.outside.tapped?.(fingers); });
  private touch = (e: TouchEvent) => {
    if (onGlass(e).pen === false && this.live?.pen) this.lose();
    if (!stylus(e)) {
      if (e.touches.length === e.changedTouches.length) this.penBefore = this.writing;
      if (this.live || !this.penBefore || this.reads || onControl(e.target) || !this.inside(e.target)) this.taps.no();
      for (const t of e.changedTouches) this.taps.down(contact(t, e));
    }
    if (this.live) { e.preventDefault(); e.stopPropagation(); return; }
    if (!this.view || this.reads || onControl(e.target, stylus(e)) || !this.inside(e.target)) return;
    // Without this iPadOS scrolls with the pen, or turns the strokes into typed letters. Soon after the pen it is a resting hand.
    if (stylus(e) || e.timeStamp - this.lastPen < PALM_MS) { e.preventDefault(); e.stopPropagation(); return; }
    if (takingColor()) { e.preventDefault(); e.stopPropagation(); const t = e.changedTouches[0]; this.takeColor({ x: t.clientX, y: t.clientY }); return; }
    for (const t of e.changedTouches) this.fingers.set(t.identifier, e.timeStamp);
    this.allowTyping();
  };
  /** A little later, as the end of the pen itself may still be on its way. */
  private ended = (e: TouchEvent) => { const { live } = this; if (live?.pen && onGlass(e).pen === false) setTimeout(() => { if (live === this.live) this.lose(); }, 60); };
  /** Right after writing, Safari can miss that the text can be typed in again. Then this puts the cursor where the tap was. */
  private tap = (e: MouseEvent) => {
    const { view } = this, t = e.target, on = document.activeElement;
    if (!this.typable || this.reads || this.live || performance.now() - this.dragged < 500 || view.hasFocus() || !(t instanceof Element) || !view.dom.contains(t) || t.closest('button, input, a, .ink-block, .math, .math-block, .base, .window') || on instanceof HTMLTextAreaElement || on instanceof HTMLInputElement) return;
    if (lineInToggle(view, t, e.clientY)) return;
    const hit = view.posAtCoords({ left: e.clientX, top: e.clientY });
    if (hit) view.dispatch(view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(hit.pos))));
    view.focus();
  };
  private inside(t: EventTarget | null) { return t instanceof globalThis.Node && (this.scroller.contains(t) || !!this.padEl?.contains(t)); }
  allowTyping() { this.titleFor(false); if (!this.typable) { this.typable = true; this.view.updateState(this.view.state); } }
  /**
   * What was written last, for typing to go on below it from a keyboard. Null when typing goes on at the cursor: once something was typed, while
   * the cursor is in sight or nothing was written since.
   */
  writtenLast(): { pos: number; line: boolean } | null {
    if (!this.last || this.typed && (this.last.t < this.typedAt || this.cursorInSight())) return null;
    const { key } = this.last, a = this.areas.find(x => x.key === key);
    if (a?.kind === 'pad') { const pos = this.blockOf(this.padId); return pos >= 0 ? { pos, line: false } : null; }
    const jot = a ? a.jot : jotsOf(this.view.state).find(j => j.id === key);   // far from the screen, it is not measured
    return jot ? { pos: jot.pos, line: jot.to !== 'block' } : a ? { pos: a.pos, line: false } : null;
  }
  private cursorInSight() {
    const { view } = this, s = this.scroller.getBoundingClientRect(), c = view.coordsAtPos(view.state.selection.head);
    return c.bottom > s.top && c.top < s.bottom;
  }
  private titleFor(pen: boolean) { const t = this.body.querySelector<HTMLTextAreaElement>('.text-title'); if (t) t.readOnly = pen || this.reads; }
  /** The pen is on the page: put the keyboard away and show the pens. */
  penIn() {
    this.titleFor(true);
    if (this.typable) { this.typable = false; this.view.updateState(this.view.state); }
    if (tools().tool === 'text') setTools({ tool: 'ball' });   // that is for slides
    if (document.activeElement instanceof HTMLElement && document.activeElement !== document.body) document.activeElement.blur();
    this.outside.pen(true);
  }

  /* ---------- the pen ---------- */
  private down = (e: PointerEvent) => {
    if (this.live?.pen && e.pointerType === 'pen') this.lose();   // there is only one pen, so its last stroke is over
    // The layer that is written on was still over the page then.
    const target = e.target === this.wet ? document.elementFromPoint(e.clientX, e.clientY) : e.target as Element | null;
    if (!this.view || this.reads || e.pointerType === 'touch' || onControl(target, e.pointerType === 'pen' || this.mouse) || !this.inside(target)) return;
    if (takingColor()) { e.preventDefault(); e.stopPropagation(); this.lastPen = e.timeStamp; this.takeColor(at(e)); return; }
    const usable = !this.live && (e.button <= 0 || e.button === 5);
    // What the lasso chose, or a picture just added, can be dragged with the pen or the mouse, also while typing.
    const part = usable && e.button !== 5 ? this.frameHit(at(e)) : null;
    if (e.pointerType !== 'pen' && !this.mouse && !part) { this.select(null); this.allowTyping(); return; }
    if (!usable) return;
    e.preventDefault(); e.stopPropagation();
    this.lastPen = e.timeStamp; this.taps.pen(e.timeStamp);
    if (e.pointerType === 'pen' || this.mouse) this.penIn();
    const sketch = target!.closest<HTMLElement>('.ink-block.small');
    if (sketch && !part) { this.open(sketch.dataset.id!); return; }
    this.root.setPointerCapture(e.pointerId);
    this.measure();
    // Written in the pop-up or in a window, a stroke belongs there, wherever it ends.
    const frame = this.padEl?.contains(target) ? null : target!.closest('.window'), win = frame && this.areas.find(a => a.win?.dom === frame), { tool } = tools(), p = at(e), bar = target!.closest<HTMLElement>('.window-bar button');
    const inPad = this.padEl?.contains(target) ? 'pad' : win?.key ?? '';
    this.within = win || null;
    let action: Action | null;
    if (part) action = this.drag(part, p);
    else if (frame && !win) { if (this.chosen.size) this.select(null); action = bar && this.tapOr(p, e, () => null, { press: bar }); }   // its page is gone, or still being read
    else {
      if (this.chosen.size) this.select(null);
      if (e.button === 5 || tool === 'eraser') action = this.erase(p, inPad, e.button !== 5);
      else action = this.tapOr(p, e, () => this.begin(e, p, inPad), bar ? { press: bar } : undefined);
    }
    if (!action) return;
    this.live = { id: e.pointerId, action, pen: e.pointerType === 'pen' };
    setPenDown(true);
    this.wet.style.pointerEvents = 'auto';   // so the browser doesn't look through the whole page for what is under the pen
  };
  /** The window that the pen is in, for as long as the stroke lasts. */
  private within: Area | null = null;
  private begin(e: PointerEvent, p: Point, inPad: string): Action | null {
    const { tool, pens } = tools(), { win } = this.areas.find(a => a.key === inPad) ?? {}, k = win?.k ?? 1;
    this.edge = null;
    if (tool === 'lasso') return this.lasso(p, inPad);
    if (tool === 'laser') return study()?.point(this.root, e) ?? null;
    if (tool !== 'tape') { const writing = this.write(e, isPen(tool) ? tool : 'ball', inPad); return inPad ? writing : this.roomOr(p, writing); }
    return study()?.tape(e, pens.tape, k, win?.page?.paper.color ?? (isDark() ? 'dark' : 'white'), { at, draw: (box, f) => this.drawWet(box, f, win), clear: () => { this.clearWet(); }, put: line => { this.give(line, 'tape', pens.tape.color, pens.tape.size * k, inPad); wrote('tape', pens.tape.color); } }) ?? null;
  }
  /** The tape or link that is under a place on the screen. */
  private openable(p: Point, links: boolean): On | null {
    let link: string | undefined;
    for (const a of this.areas) {
      if (a.kind === 'small' || (a.win && !over(a, p)) || !(a.strokes.some(isTape) || (links && a.strokes.some(s => s.link)))) continue;
      const o = this.origin(a), x = (p.x - o.x) / a.k, y = (p.y - o.y) / a.k, tape = a.strokes.findLast(s => isTape(s) && overTape(s, x, y));
      if (tape) return { tape };
      if (links) link ??= linkAt(linksOf(a.win?.onBoard ? a.strokes.filter(s => !s.show || s.show === 'card') : a.strokes, inkOf), x, y);   // a slide is written on, and is no link
    }
    return link ? { link } : null;
  }
  private openUnder(on: On | null) { if (on?.press) on.press.click(); else if (on?.tape) flipTape(on.tape); else if (on?.link) this.outside.follow?.(on.link); }
  /** The pen landed on tape, or the mouse on a link: a tap opens it. Once it moves, or right after writing, it is a stroke like any other. */
  private tapOr(p: Point, e: PointerEvent, begin: () => Action | null, on = this.openable(p, e.pointerType === 'mouse')): Action | null {
    const { tool } = tools();
    if (!on || (e.pointerType === 'pen' && isPen(tool) && tool !== 'tape' && on.tape && isPeeled(on.tape) && e.timeStamp - this.wrote < 900)) return begin();
    const held: PointerEvent[] = [];
    let inner: Action | null = null, started = false;
    return {
      move: events => {
        if (started) { inner?.move(events); return; }
        held.push(...events);
        const q = at(events[events.length - 1]);
        if (Math.hypot(q.x - p.x, q.y - p.y) >= 5) { started = true; inner = begin(); inner?.move(held); }
      },
      end: cancelled => { if (started) inner?.end(cancelled); else if (!cancelled) { this.wrote = -1e9; this.openUnder(on); } },
    };
  }
  /** Gives the pen the colour of the stroke at this place, or else of what is typed there. */
  private takeColor(p: Point) {
    for (const a of [...this.areas].reverse()) {
      if (a.win && !over(a, p)) continue;
      const o = this.origin(a), color = colorAt(a.strokes.map(inkOf), (p.x - o.x) / a.k, (p.y - o.y) / a.k, 5 / a.k);
      if (color || a.win) { tookColor(color ?? a.win!.colorAt((p.x - o.x) / a.k, (p.y - o.y) / a.k)); return; }
    }
    tookColor(shownAt(p.x, p.y));
  }
  private move = (e: PointerEvent) => {
    if (!this.live || e.pointerId !== this.live.id) return;
    e.preventDefault(); e.stopPropagation();
    const began = performance.now(), all = e.getCoalescedEvents?.() ?? [], events = all.length ? all : [e];
    this.lastPen = e.timeStamp;
    this.live.action.move(events);
    const now = performance.now();
    keep(timings.delay, now - events[events.length - 1].timeStamp); keep(timings.draw, now - began);
  };
  /** The browser never told that the pen lifted, which happens when a gesture of iPadOS begins. Without this, nothing else would be listened to. The stroke is kept. */
  private lose() {
    const { live } = this;
    if (!live) return;
    this.live = null; setPenDown(false); this.wet.style.pointerEvents = '';
    live.action.end(false); this.soon();
    if (this.late) this.resized();
  }
  private up(e: PointerEvent, cancelled: boolean) {
    if (!this.live || e.pointerId !== this.live.id) return;
    e.preventDefault(); e.stopPropagation();
    this.lastPen = e.timeStamp; this.taps.pen(e.timeStamp);
    const { action } = this.live;
    this.live = null;
    setPenDown(false);
    this.wet.style.pointerEvents = '';
    this.wrote = e.timeStamp;
    action.end(cancelled);
    this.soon();
    if (this.late) this.resized();
  }

  private clearWet() {
    const b = this.wetBox, ctx = this.wet.getContext('2d')!;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, -this.left * this.dpr, -this.top * this.dpr);
    if (b) ctx.clearRect(Math.floor(b.x0) - 2, Math.floor(b.y0) - 2, Math.ceil(b.x1 - b.x0) + 5, Math.ceil(b.y1 - b.y0) + 5);
    this.wetBox = null;
    return ctx;
  }
  /** `only` keeps it to the paper of a window. */
  private drawWet(box: Box, draw: (ctx: CanvasRenderingContext2D) => void, only?: WindowView) {
    const ctx = this.clearWet();
    this.wetBox = { ...box }; ctx.save();
    if (only) { const r = this.edge ??= only.paper.getBoundingClientRect(); ctx.beginPath(); ctx.rect(r.left, r.top, r.width, r.height); ctx.clip(); }
    draw(ctx); ctx.restore();
  }
  /** Where the window is that is being written in. Looked up once for each stroke. */
  private edge: DOMRect | null = null;

  private write(e: PointerEvent, pen: Pen, inPad: string): Action & { drop(): void } {
    // In a window everything is as big as the page is shown there, and has the colours of its paper.
    const { win } = this.areas.find(a => a.key === inPad) ?? {}, zoom = win?.k ?? 1, look = tools().pens[pen], size = look.size * zoom, dark = win ? win.page!.paper.color === 'dark' : isDark(), stroke = new Stroke(size, pen, look), pencil = pen === 'pencil' ? new LivePencil(stroke) : null, color = shownColor(look.color, dark ? 'dark' : 'white');
    const box = newBox(), pad = padOf(pen, size), marker = pen === 'marker', start = at(e), { frames, slowFrames } = timings;
    // Which handwriting it will belong to is known when it ends. It is most likely what is around it, or else the last that was written on,
    // so the grain is already right. Only the first stroke in a new place gets its grain moved a little when the pen lifts.
    const near = (a: Area) => { const b = a.kind !== 'pad' && a.kind !== 'window' && this.onScreen(a); return !!b && hits({ x0: start.x, y0: start.y, x1: start.x, y1: start.y }, around(b, 8, 8)); };
    const place = !pencil ? undefined : inPad ? this.areas.find(a => a.key === inPad) : this.areas.find(near) ?? this.areas.find(a => a.key === this.last?.key && !a.win), grain = { ...(place ? this.origin(place) : { x: 0, y: 0 }), k: place?.k ?? 1 };
    const shaping = new Shaping(stroke, pen, look, size), paper = dark ? 'dark' : 'white';
    let now = start, still = start, hold = 0, down = true;
    this.wet.classList.toggle('behind', marker && !inPad);
    if (marker && win && !dark) this.wet.style.mixBlendMode = 'multiply';
    const draw = () => shaping.neat ? this.drawWet(shaping.neat.box, ctx => shaping.draw(ctx, this.dpr, paper, grain), win) : this.drawWet(box, ctx => {
      if (marker && dark) ctx.globalAlpha = 0.35;
      ctx.fillStyle = color;
      if (pencil) pencil.draw(ctx, color, this.dpr * zoom, grain);
      else { const line = shaping.straight(start, now); ctx.fill(line ? outline(line) : stroke.livePath()); }
    }, win);
    const holding = () => { if (down && shaping.held(now)) draw(); };
    const add = (event: PointerEvent) => {
      const p = at(event);
      if (shaping.neat) { shaping.follow(p); return; }
      if (!stroke.add(p.x, p.y, event.timeStamp, pressureOf(event), leanOf(event))) { timings.repeats++; return; }
      grow(box, p.x, p.y, pad);
      now = p;
      if (Math.hypot(p.x - still.x, p.y - still.y) < HOLD_MOVE) return;
      still = p; clearTimeout(hold); hold = window.setTimeout(holding, HOLD_MS);
    };
    add(e); draw();
    timings.strokes++;
    watchFrames(() => down);
    return {
      move: events => { events.forEach(add); draw(); },
      end: cancelled => {
        down = false; clearTimeout(hold);
        if (pencil) felt(timings.frames - frames, timings.slowFrames - slowFrames);
        if (cancelled) timings.cancelled++; else shaping.lifted(now);
        const line = shaping.neat ? shaping.rough : shaping.straight(start, now) ?? stroke.finish();
        if (shaping.neat || cancelled || !this.scribble(line, pen, inPad)) { this.give(line, pen, look.color, size, inPad, shaping.neat?.rec); wrote(pen, look.color); }
        this.clearWet(); this.wet.classList.remove('behind'); this.wet.style.mixBlendMode = '';
      },
      /** It was not writing after all: nothing is kept. */
      drop: () => { down = false; clearTimeout(hold); timings.strokes--; this.clearWet(); this.wet.classList.remove('behind'); this.wet.style.mixBlendMode = ''; },
    };
  }
  /**
   * Held still for a moment in the space between two paragraphs, the pen shows a line there. Pulled down from it, it makes room:
   * the text below moves down. Moved any other way, it writes, so resting the pen there changes nothing.
   */
  private roomOr(p: Point, writing: Action & { drop(): void }): Action {
    const gap = this.gapNear(p);
    if (!gap || gap.pos >= this.view.state.doc.content.size || Math.abs(p.y - gap.y) > 10) return writing;
    let line: HTMLElement | null = null, room: Action | null = null;
    const timer = window.setTimeout(() => {
      line = document.createElement('div'); line.className = 'room-line';
      const label = document.createElement('span'), there = this.toLayer(gap.x0, gap.y);
      label.textContent = 'Pull down to make room';
      line.append(label); line.style.transform = `translate(${there.x}px, ${there.y}px)`; line.style.width = `${gap.x1 - gap.x0}px`;
      this.ink.append(line);
    }, HOLD_MS);
    const hide = () => { clearTimeout(timer); line?.remove(); line = null; };
    return {
      move: events => {
        if (room) { room.move(events); return; }
        const q = at(events[events.length - 1]), dx = q.x - p.x, dy = q.y - p.y, down = dy > 0 && Math.abs(dx) < dy;
        if (line && down && dy > 10) { hide(); writing.drop(); room = this.makeRoom(gap.pos); room.move(events); return; }
        if (Math.hypot(dx, dy) > HOLD_MOVE && !(line && down)) hide();
        writing.move(events);
      },
      end: cancelled => { hide(); if (room) room.end(cancelled); else writing.end(cancelled); },
    };
  }
  /** Takes away the handwriting that was scribbled over. */
  private scribble(line: LinePoint[], pen: Pen, inPad: string) {
    if (!tools().writing.scribble) return false;
    const changes = this.areas.flatMap(area => {
      if (apartFrom(area, inPad)) return [];
      const o = this.origin(area), gone = new Set(scribbled(pen, line, area.strokes.map(inkOf), p => ({ x: o.x + p.x * area.k, y: o.y + p.y * area.k })).map(i => i.rec));
      return gone.size ? [{ area, strokes: area.strokes.filter(s => !gone.has(s)) }] : [];
    });
    if (changes.length) this.commit(changes);
    return changes.length > 0;
  }

  /* ---------- what a stroke belongs to ---------- */
  private give(line: LinePoint[], pen: Pen, color: string, size: number, inPad: string, neat?: StrokeRec) {
    const box = newBox();
    for (const p of line) grow(box, p.x, p.y, p.w / 2);
    const { area, first } = this.areaFor(line[0], box, inPad), o = this.origin(area), { k } = area, push = !!first || this.pushes(area, box);
    const inUnits = (l: LinePoint[]) => pack(l.map(p => ({ x: (p.x - o.x) / k, y: (p.y - o.y) / k, w: p.w / k }))), rec: StrokeRec = { id: newId(), page: '', order: 0, pen, color, size: size / k, pts: inUnits(line) };
    if (pen === 'tape') freshTape(area.win ? { id: rec.id, page: area.win.win.page } : rec);
    this.commit([{ area, strokes: [...area.strokes, rec] }], first, push);
    // Two steps, so that undo brings back the line as it was drawn first.
    const there = neat && this.areas.find(a => a.key === area.key);
    if (there) this.commit([{ area: there, strokes: there.strokes.map(s => s.id === rec.id ? { ...rec, shape: neat.shape, ...(neat.fill && { fill: neat.fill }), pts: inUnits(unpack(neat.pts)) } : s) }], undefined, push);
    this.last = { key: area.key, box, t: performance.now() };
    this.written.set(area.key, this.session);
  }
  /** Written on since the last typing. */
  private going(a: Area) { return this.written.get(a.key) === this.session; }
  /** The text and formulas between two heights on the screen, as boxes. */
  private textIn(y0: number, y1: number): Box[] {
    const out: Box[] = [];
    this.view.state.doc.descendants((node, pos) => {
      if (node.type === n.ink || !(node.isTextblock || (node.isAtom && node.isBlock))) return true;
      const dom = this.view.nodeDOM(pos);
      if (!(dom instanceof HTMLElement) || dom.offsetParent === null) return false;
      const all = dom.getBoundingClientRect();
      if (all.bottom < y0 || all.top > y1 || (node.isTextblock && !node.content.size)) return false;
      const range = document.createRange();
      range.selectNodeContents(dom);
      for (const r of range.getClientRects()) if (r.width > 1 && r.height > 1 && r.bottom > y0 && r.top < y1) out.push({ x0: r.left, y0: r.top, x1: r.right, y1: r.bottom });
      return false;
    });
    return out;
  }
  /** The text right below a block of handwriting: where it begins, and how far to the right it goes. */
  private below(a: Area) {
    const edge = this.origin(a).y + a.h * a.k, text = this.textIn(edge + 1, edge + 110);
    return text.length ? { edge, top: Math.min(...text.map(r => r.y0)), right: Math.max(...text.map(r => r.x1)) } : null;
  }
  /** Whether a stroke in a block moves the text below it down. Something drawn beside that text never does. */
  private pushes(a: Area, box: Box) {
    const text = a.kind === 'block' ? this.below(a) : null;
    return !text || (box.x0 <= text.right && (box.y1 <= text.edge + 6 || this.going(a)));
  }
  /** Of these places, the nearest one that the stroke is close enough to. */
  private closest(list: Area[], box: Box, reach: (a: Area) => [number, number, number?]) {
    let best: Area | undefined, near = Infinity;
    for (const a of list) {
      const b = this.onScreen(a);
      if (!b || !hits(box, around(b, ...reach(a)))) continue;
      const d = apart(b, box);
      if (d < near) { near = d; best = a; }
    }
    return best;
  }
  private areaFor(start: Point, box: Box, inPad: string): { area: Area; first?: Transaction } {
    if (inPad && inPad !== 'pad') return { area: this.areas.find(a => a.key === inPad) ?? this.within! };   // a window that is just being taken away still has its notebook
    const c = { x: (box.x0 + box.x1) / 2, y: (box.y0 + box.y1) / 2 }, { last } = this, open = this.areas.find(a => a.kind === 'pad');
    if (inPad) return open ? { area: open } : this.newBlock(this.spotHere(), true);
    // Letters of the same word, and the dots and crosses on them, stay together.
    const recent = last && performance.now() - last.t < 1500 ? this.areas.find(a => a.key === last.key && a.kind !== 'pad' && a.kind !== 'window' && a.kind !== 'small' && this.going(a)) : undefined;
    if (recent && recent.kind !== 'block' && hits(box, recent.kind === 'jot' ? around(last!.box, 30, 8) : around(last!.box, 60, 34))) return { area: recent };

    const lane = this.lane?.getBoundingClientRect();
    if (lane && c.x > lane.left - 6) return { area: this.closest(this.areas.filter(a => a.kind === 'side'), box, a => this.going(a) ? [50, 30, 44] : [14, 12]) ?? this.newJot(c, box, true) };

    const block = this.areas.find(a => { if (a.kind !== 'block') return false; const { y } = this.origin(a); return start.y > y - 8 && start.y < y + a.h * a.k + 2; }), drawn = block && this.onScreen(block);
    if (block && (!drawn || hits({ x0: start.x, y0: start.y, x1: start.x, y1: start.y }, around(drawn, 8, 8)))) return { area: block };
    // A tall letter (b, d, h, k, l, t) begins above the handwriting it belongs to. It comes down beside it, so it goes with it,
    // and doesn't start a new block on the line above, which would push that handwriting down.
    const tall = this.areas.find(a => {
      if (a.kind !== 'block') return false;
      const d = this.onScreen(a), { y } = this.origin(a);
      return !!d && start.y <= y - 8 && start.y > y - 60 && box.y1 > d.y0 + 4 && hits(box, around(d, 60, 0));
    });
    if (tall) return { area: tall };
    // A figure beside the text is one thing, although it is next to several lines or reaches below them.
    const figure = this.free(box) ? this.closest(this.areas.filter(a => a.kind === 'jot' && this.free(this.onScreen(a))), box, a => this.going(a) ? [36, 30] : [12, 10]) : undefined;
    if (figure) return { area: figure };
    let onText = false;
    if (block) {
      // Under the ink in a block is room for more. A stroke that begins there can still be about the text below it.
      const text = this.below(block), beside = !!text && box.x0 > text.right + 2, beyond = !!text && box.y1 > text.edge + 6;
      onText = !!text && (c.y > text.edge || (beside && beyond) || (!this.going(block) && (beyond || (beside && text.top - box.y1 < box.y0 - drawn!.y1))));
      if (!onText) return { area: block };
    }
    const spot = onText ? null : this.emptyAt(start);
    if (spot instanceof Object) return this.newBlock(spot, this.mode === 'popup', box);
    const above = spot === null ? undefined : this.areas.find(a => a.kind === 'block' && a.pos === spot);
    if (above) return { area: above };
    const on = this.areas.find(a => { const b = a.kind === 'jot' && this.onScreen(a); return b && hits(b, box); });
    return { area: on ?? this.newJot(c, box, false) };
  }
  /** True when nothing typed is under this box on the screen. */
  private free(b: Box | null) { return !!b && !this.textIn(b.y0, b.y1).some(r => hits(r, b)); }
  /** True for a drawing beside the words rather than a mark on them: its middle is on no words, and it covers little text. A circle has its words in the middle. */
  private beside(b: Box) {
    const c = { x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2 };
    let on = 0;
    for (const r of this.textIn(b.y0, b.y1)) {
      if (c.x >= r.x0 && c.x <= r.x1 && c.y >= r.y0 && c.y <= r.y1) return false;
      on += Math.max(0, Math.min(r.x1, b.x1) - Math.max(r.x0, b.x0)) * Math.max(0, Math.min(r.y1, b.y1) - Math.max(r.y0, b.y0));
    }
    return on < (b.x1 - b.x0) * (b.y1 - b.y0) * 0.3;
  }
  /** The line, or block without text, that is nearest to a place on the screen. */
  private lineNear(p: Point) {
    let best: { pos: number; node: Node; rect: DOMRect } | null = null, near = Infinity;
    this.view.state.doc.descendants((node, pos) => {
      if (node.type === n.ink || !(node.isTextblock || (node.isAtom && node.isBlock))) return true;
      const dom = this.view.nodeDOM(pos);
      if (!(dom instanceof HTMLElement) || dom.offsetParent === null) return false;
      const rect = dom.getBoundingClientRect(), far = Math.max(rect.top - p.y, 0, p.y - rect.bottom) * 1000 + Math.max(rect.left - p.x, 0, p.x - rect.right);
      if (far < near) { near = far; best = { pos, node, rect }; }
      return false;
    });
    return best as { pos: number; node: Node; rect: DOMRect } | null;
  }
  private newJot(c: Point, box: Box, side: boolean): Area {
    // An underline belongs to the words above it, not to the next line.
    const { view } = this, flat = !side && box.y1 - box.y0 < 14 && box.x1 - box.x0 > 18, up = flat ? 9 : 0, line = this.lineNear({ x: c.x, y: c.y - up });
    // A drawing beside the words holds on to its line rather than to a word. It shrinks with the text where the text is narrower.
    const drawing = !side && !flat && this.beside(box);
    let pos = 1, to: Jot['to'] = 'line';
    if (line && !line.node.isTextblock) { pos = line.pos; to = 'block'; }
    else if (line) {
      pos = line.pos + 1;
      if (!side && !drawing && line.node.content.size) {
        const { rect, node } = line, within = (v: number, low: number, high: number) => Math.max(low, Math.min(high, v));
        const hit = view.posAtCoords({ left: within(box.x0 + Math.min(8, (box.x1 - box.x0) / 2), rect.left + 2, rect.right - 2), top: within(c.y - up, rect.top + 6, rect.bottom - 6) });
        const offset = hit ? within(hit.pos - pos, 0, node.content.size) : 0;
        pos += offset - /\S*$/.exec(node.textBetween(0, offset, '', '\ufffc'))![0].length;
        to = 'word';
      }
    }
    const jot: Jot = { id: newId(), pos, to, side, strokes: [], ...(drawing && this.col && { w: this.col }) }, there = this.lineRect(jot) ?? { x: box.x0, y: box.y0 }, lane = this.lane?.getBoundingClientRect();
    return { key: jot.id, kind: side ? 'side' : 'jot', on: this.ink, ...this.toLayer(side ? lane!.left : there.x, there.y), k: side ? lane!.width / LANE : 1, strokes: [], pos, h: 0, jot };
  }

  /** An empty line, or the space below everything. A number is a block of handwriting that is already there. */
  private emptyAt(p: Point): Spot | number | null {
    const { view } = this, { doc } = view.state, end = doc.content.size, last = doc.lastChild!, lastAt = end - last.nodeSize;
    const box = (view.nodeDOM(lastAt) as HTMLElement).getBoundingClientRect();
    if (last.type === n.ink && !last.attrs.small && p.y > box.top) return lastAt;
    if (last.type === n.paragraph && !last.content.size && p.y > box.top - 8) {
      const before = doc.childCount > 1 ? doc.child(doc.childCount - 2) : null;   // going on under handwriting makes it longer
      return before?.type === n.ink && !before.attrs.small ? lastAt - before.nodeSize : { from: lastAt, to: end };
    }
    if (p.y > box.bottom + 4) return { from: end, to: end };
    let found: Spot | number | null = null;
    doc.descendants((node, pos, parent) => {
      if (found !== null) return false;
      // The room under the last block of a toggle: handwriting there goes on inside the toggle.
      if (node.type === n.toggle && node.attrs.open && node.childCount > 1 && !node.lastChild!.isTextblock) {
        const inner = (view.nodeDOM(pos) as HTMLElement | null)?.querySelector(':scope > .inside'), r = inner?.getBoundingClientRect(), under = inner?.lastElementChild?.getBoundingClientRect();
        if (r && under && p.x > r.left && p.x < r.right && p.y > under.bottom && p.y < r.bottom) {
          const end = pos + node.nodeSize - 1, last = node.lastChild!;
          found = last.type === n.ink && !last.attrs.small ? end - last.nodeSize : { from: end, to: end };
          return false;
        }
      }
      if (node.type === n.paragraph && !node.content.size && (parent!.type === n.doc || parent!.type === n.toggle)) {
        const r = (view.nodeDOM(pos) as HTMLElement | null)?.getBoundingClientRect();
        if (r?.height && p.y > r.top - 2 && p.y < r.bottom + 2) found = { from: pos, to: pos + node.nodeSize };
      }
      return !node.isTextblock;
    });
    return found;
  }
  /** Where something new goes: after the line at `at` (a point on the screen) when it was dropped there, at the cursor, after a selected block, or on the screen when nothing was typed yet. Null is at the cursor. */
  private spotHere(at?: Point): Spot | null {
    const { selection, doc } = this.view.state, s = this.scroller.getBoundingClientRect();
    const dropped = at && this.lineNear(at);
    if (dropped) { const to = dropped.node.isTextblock ? afterBlock(doc.resolve(dropped.pos + 1)) : dropped.pos + dropped.node.nodeSize; return { from: to, to }; }
    if (selection instanceof NodeSelection) { const to = selection.node.isBlock ? selection.to : afterBlock(selection.$to); return { from: to, to }; }
    if (this.typed) return null;
    const line = this.lineNear({ x: s.left + s.width / 3, y: s.top + s.height / 2 });
    if (!line) return null;
    const to = line.node.isTextblock ? afterBlock(doc.resolve(line.pos + 1)) : line.pos + line.node.nodeSize;
    return { from: to, to };
  }
  /** Puts a block where the cursor is, or in the middle of the screen while the pen is used, or where it was dropped. `more` adds to the same step. */
  putBlock(node: Node, more: (tr: Transaction) => void = () => {}, at?: Point) {
    const { view } = this, spot = this.spotHere(at), put = (tr: Transaction) => { more(tr); view.dispatch(fromPen(closeHistory(tr)).scrollIntoView()); };
    if (spot) put(view.state.tr.replaceWith(spot.from, spot.to, node)); else insertBlock(node)(view.state, put);
    this.render();
  }
  /** Handwriting from another device, from (0, 0): a new block at the cursor, in one step. When it is wider than the text on a wide screen it is made smaller. */
  putInk(strokes: StrokeRec[], w: number, h: number) {
    if (this.reads || !strokes.length) return false;
    const EDGE = 6, k = Math.min(1, (Math.max(this.col, FULL) - 2 * EDGE) / w);
    const made = strokes.map((r, i) => ({ ...r, id: newId(), page: '', order: i, size: r.size * k, pts: moved(r.pts, EDGE, EDGE, k) }));
    this.putBlock(n.ink.create({ id: newId(), strokes: made, h: Math.ceil(h * k + 2 * EDGE), w: Math.max(this.col, Math.ceil(w * k + 2 * EDGE)) }));
    return true;
  }
  /** An empty block of handwriting, from the menu. */
  addBlock() { this.newBlock(this.spotHere(), false); }
  /** Puts stored pictures in a new block at the cursor, chosen, so they can be moved and resized right away. */
  async addPictures(srcs: string[]) {
    const wide = Math.min(Math.max(this.col, FULL), 640) * 0.9, made: StrokeRec[] = [];
    let y = 6;
    for (const src of srcs) {
      const img = await loadPicture(src);
      if (!img) continue;
      const { w, h } = firstSize(img, wide, 560);
      made.push(pictureStroke(newId(), src, 0, y, w, h)); y += h + 12;
    }
    const { view } = this;
    if (!made.length || view.isDestroyed) return;
    const id = newId(), node = n.ink.create({ id, strokes: made, h: Math.ceil(y + 4), w: Math.max(this.col, Math.ceil(wide + 8)) }), spot = this.spotHere();
    const dispatch = (tr: Transaction) => view.dispatch(fromPen(closeHistory(tr)).scrollIntoView());
    if (spot) dispatch(view.state.tr.replaceWith(spot.from, spot.to, node)); else insertBlock(node)(view.state, dispatch);
    this.render();
    this.select(new Map([[id, new Set(made.map(s => s.id))]]));
  }
  /** Makes a block of handwriting. The text below moves down, and nothing that was written moves. */
  private newBlock(spot: Spot | null, small: boolean, box?: Box): { area: Area; first: Transaction } {
    const { view } = this, id = newId(), node = n.ink.create({ id, small, w: small ? 0 : this.col });
    let first!: Transaction;
    const dispatch = (tr: Transaction) => { first = fromPen(closeHistory(tr)); view.dispatch(first); };
    if (spot) dispatch(view.state.tr.replaceWith(spot.from, spot.to, node)); else insertBlock(node)(view.state, dispatch);
    if (small) { if (!this.padEl) this.openPad(id, [], box); this.padId = id; this.render(); }
    return { area: this.areas.find(a => a.key === (small ? 'pad' : id))!, first };
  }

  /** Saves new strokes for these places, as one step to undo. Blocks at `gone` are taken out. */
  private commit(changes: { area: Area; strokes: StrokeRec[] }[], first?: Transaction, push = false, gone: number[] = []) {
    const { tr } = this.view.state, drop: Jot[] = [], add: Jot[] = [], now = new Map(jotsOf(this.view.state).map(j => [j.id, j]));
    this.renamed.clear();
    for (const { area, strokes } of changes) {
      if (area.win) { const step = this.bookStep(area.win, strokes); if (step) tr.step(step); continue; }
      if (area.jot) { const old = now.get(area.jot.id); if (old) drop.push(old); if (strokes.length) add.push({ ...(old ?? area.jot), strokes }); continue; }
      const bottom = boxOf(strokes)?.y1 ?? 0, node = tr.doc.nodeAt(area.pos);
      if (node?.type !== n.ink) { tr.setNodeAttribute(area.pos, 'strokes', strokes); continue; }
      // Only what changed, so that strokes written in the same block on another device at the same time stay too.
      const { before, after } = strokeChange(node.attrs.strokes as StrokeRec[], strokes), h = node.attrs.h as number;
      const tall = push && area.kind === 'block' && bottom + ROOM > area.h ? Math.ceil(bottom + ROOM) : h;
      if (before.length || after.length || tall !== h) tr.step(new InkStep(area.pos, before, after, tall !== h ? [h, tall] : null));
      // Handwriting from before blocks knew their width keeps the size it has on the screen now, so that it doesn't shrink under the pen.
      if (!node.attrs.w && area.kind === 'block' && this.col) tr.setNodeAttribute(area.pos, 'w', Math.round(this.col / area.k));
    }
    if (drop.length || add.length) tr.step(new JotStep(drop, add));
    for (const pos of [...gone].sort((a, b) => b - a)) {
      const $pos = tr.doc.resolve(pos);
      if ($pos.parent.childCount > 1) tr.delete(pos, pos + 1); else tr.replaceWith(pos, pos + 1, n.paragraph.create());
    }
    if (first) tr.setMeta('appendedTransaction', first); else closeHistory(tr);
    this.view.dispatch(fromPen(tr));
  }
  /** What changed on the notebook page in a window. Strokes there never change: one that is different is a new one. */
  private bookStep(win: WindowView, strokes: StrokeRec[]) {
    win.preview(null);
    const { doc, page } = win, { before, after } = strokeChange(win.strokes, strokes), old = new Map(before.map(s => [s.id, s]));
    if (!doc || !page || (!before.length && !after.length)) return null;
    const added = after.map(s => {
      const was = old.get(s.id), id = was ? newId() : s.id;
      if (was) this.renamed.set(s.id, id);
      return { ...s, id, page: page.id, order: was?.order ?? doc.nextOrder() };
    });
    return new BookStep({ book: doc.id, page: page.id, key: newId(), removed: before, added });
  }

  private erase(start: Point, inPad: string, back = false): Action {
    const { whole, size } = tools().eraser, win = this.areas.find(a => a.key === inPad)?.win, r = win ? size * Math.min(win.k, 1.6) : size * 1.2;
    const covers = this.areas.flatMap(a => apartFrom(a, inPad) ? [] : a.strokes.filter(s => isTape(s) && !isPeeled(s)).map(s => ({ a, s })));
    let last = start;
    /** True when it took something. Drawing waits for the end of the pen's movement, which can bring many samples. */
    const sweep = (p: Point) => {
      let any = false;
      // What is hidden under tape is not erased together with the tape: that would delete things unseen.
      const hidden = covers.some(({ a, s }) => { const o = this.origin(a); return [p, last].some(q => overTape(s, (q.x - o.x) / a.k, (q.y - o.y) / a.k, r / a.k)); });
      for (const a of this.areas) {
        if (apartFrom(a, inPad)) continue;
        const o = this.origin(a), s: Swipe = { ax: (last.x - o.x) / a.k, ay: (last.y - o.y) / a.k, bx: (p.x - o.x) / a.k, by: (p.y - o.y) / a.k, r: r / a.k };
        let changed = false;
        const left = (this.preview.get(a.key) ?? a.strokes).flatMap(rec => {
          if ((hidden && !isTape(rec)) || !canErase(rec)) return [rec];
          const rest = whole ? touches(inkOf(rec), s) ? [] : null : cut(inkOf(rec), s);
          if (!rest) return [rec];
          changed = true;
          return rest.map(i => i.rec);
        });
        if (changed) { this.preview.set(a.key, left); any = true; }
      }
      last = p;
      return any;
    };
    const cursor = () => this.drawWet({ x0: last.x - r - 2, y0: last.y - r - 2, x1: last.x + r + 2, y1: last.y + r + 2 }, ctx => {
      ctx.beginPath(); ctx.arc(last.x, last.y, r, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(128,128,128,.18)'; ctx.fill();
      ctx.strokeStyle = 'rgba(110,110,110,.7)'; ctx.lineWidth = 1; ctx.stroke();
    });
    if (sweep(start)) this.show();
    cursor();
    return {
      move: events => { let any = false; for (const e of events) any = sweep(at(e)) || any; if (any) this.show(); cursor(); },
      end: () => {
        this.clearWet();
        const changes = this.areas.filter(a => this.preview.has(a.key)).map(area => ({ area, strokes: this.preview.get(area.key)! }));
        this.preview.clear();
        if (changes.length) this.commit(changes);
        if (back) eraserLifted();
      },
    };
  }

  /** Drag down between two blocks to push the text apart. */
  /** Makes room before the block at `pos`, as far down as the pen goes. */
  private makeRoom(pos: number): Action {
    const { view } = this, page = view.dom.getBoundingClientRect(), top = (view.nodeDOM(pos) as HTMLElement).getBoundingClientRect().top;
    let to = top + MIN_ROOM;
    const draw = () => this.drawWet({ x0: page.left - 4, x1: page.right + 4, y0: top - 4, y1: to + 4 }, ctx => {
      ctx.fillStyle = 'rgba(35,131,226,.1)'; ctx.fillRect(page.left, top, page.width, to - top);
      ctx.fillStyle = '#2383e2'; ctx.fillRect(page.left, top - 1, page.width, 2);
    });
    draw();
    return {
      move: events => { to = Math.max(top + MIN_ROOM, at(events[events.length - 1]).y); draw(); },
      end: cancelled => {
        this.clearWet();
        if (cancelled || view.state.doc.content.size < pos) return;
        view.dispatch(fromPen(closeHistory(view.state.tr.insert(pos, n.ink.create({ id: newId(), h: Math.round(to - top), w: this.col })))));
      },
    };
  }

  /* ---------- the lasso ---------- */
  private lasso(start: Point, inPad: string): Action {
    const loop = new Loop(start);
    return {
      move: events => {
        for (const e of events) loop.add(at(e));
        this.drawWet(loop.box, ctx => loop.draw(ctx));
      },
      end: cancelled => {
        this.clearWet();
        if (!cancelled) this.select(this.pick(loop.points, loop.tap, inPad));
      },
    };
  }
  /** What a loop, or a tap, on the screen chooses. A shape around it is only chosen when there is nothing inside. */
  private pick(loop: Point[], tap: boolean, inPad: string) {
    const found: [string, Ink[]][] = [];
    for (const a of this.areas) {
      if (apartFrom(a, inPad)) continue;
      const o = this.origin(a), inks = pickedBy(a.strokes.map(inkOf), loop.map(p => ({ x: (p.x - o.x) / a.k, y: (p.y - o.y) / a.k })), tap, 9 / a.k);
      if (inks.length) found.push([a.key, inks]);
    }
    return new Map(found.slice(tap ? -1 : 0).map(([key, inks]) => [key, new Set(inks.map(i => i.rec.id))]));
  }
  private picked(a: Area) { const ids = this.chosen.get(a.key); return ids ? a.strokes.filter(s => ids.has(s.id)) : []; }
  private groups() { return this.areas.map(a => ({ a, strokes: this.picked(a) })).filter(g => g.strokes.length); }
  get hasSelection() { return this.chosen.size > 0; }
  private chosenBox(): Box | null {
    let box: Box | null = null;
    for (const { a, strokes } of this.groups()) { const b = this.onScreen(a, strokes)!; box = box ? join(box, b) : b; }
    return box;
  }
  /** Chooses these strokes, or none. Strokes that are gone are left out. */
  private select(picked: Map<string, Set<string>> | null) {
    const next = new Map<string, Set<string>>();
    for (const a of this.areas) {
      const named = picked?.get(a.key), ids = named && this.renamed.size ? new Set([...named].map(id => this.renamed.get(id) ?? id)) : named, there = ids && a.strokes.filter(s => ids.has(s.id)).map(s => s.id);
      if (there?.length) next.set(a.key, new Set(there));
    }
    this.chosen = next;
    this.placeRing();
    this.report();
  }
  clearSelection() { this.select(null); }
  /** The selection on the screen, with room around it. */
  private ringRect() {
    const b = this.chosenBox(), pad = roomFor(this.groups().flatMap(g => g.strokes));
    return b && { x: b.x0 - pad, y: b.y0 - pad, w: b.x1 - b.x0 + pad * 2, h: b.y1 - b.y0 + pad * 2 };
  }
  /** The corners of a chosen shape that can be dragged, on the screen. */
  private corners(): Point[] {
    const groups = this.groups(), one = handled(groups.flatMap(g => g.strokes));
    if (!one) return [];
    const { a } = groups[0], o = this.origin(a);
    return unpack(one.pts).map(p => ({ x: o.x + p.x * a.k, y: o.y + p.y * a.k }));
  }
  private placeRing({ dx, dy, k, a }: Change = { dx: 0, dy: 0, k: 1, a: 0 }) {
    const r = this.ringRect(), css = this.ring.style, parent = this.chosen.has('pad') && this.padEl ? this.padEl : this.ink;
    this.ring.hidden = !r;
    if (!r) return;
    if (this.ring.parentElement !== parent) parent.append(this.ring);
    const o = parent.getBoundingClientRect();
    css.transform = `translate(${r.x - o.left + dx}px, ${r.y - o.top + dy}px)${a ? ` rotate(${a}rad)` : ''}`; css.width = `${r.w * k}px`; css.height = `${r.h * k}px`;
    showCorners(this.ring, this.corners().map(p => ({ x: (p.x - r.x) * k, y: (p.y - r.y) * k })));
  }
  /** Tells the page what is chosen, with its place in `root`. */
  private report() {
    const all = this.groups().flatMap(g => g.strokes), r = this.lifted ? null : this.ringRect(), o = this.root.getBoundingClientRect();
    const next: Selection | null = r && {
      ...lookOf(all), link: linkOf(all),
      rect: { x: Math.round(r.x - o.left), y: Math.round(r.y - o.top), w: Math.round(r.w), h: Math.round(r.h) },
    };
    const key = JSON.stringify(next);
    if (key !== this.told) { this.told = key; this.outside.selected?.(next); }
  }
  private frameHit(p: Point): Part | null {
    const r = this.ringRect();
    return r && partAt(p, r, this.corners());
  }

  /** The chosen strokes as they would be on the screen after moving by (dx, dy), scaling by k around the corner of the selection, and turning by `a` around its middle. */
  private onScreenAfter(groups: { a: Area; strokes: StrokeRec[] }[], b: Box, { dx, dy, k, a: angle }: Change) {
    return groups.map(({ a, strokes }) => {
      const o = this.origin(a), s = a.k * k, tx = b.x0 + (o.x - b.x0) * k + dx, ty = b.y0 + (o.y - b.y0) * k + dy;
      return { a, strokes: strokes.map(r => ({ ...r, size: r.size * s, pts: moved(r.pts, tx, ty, s) })).map(r => angle ? { ...r, ...turned(r, angle, (b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2) } : r) };
    });
  }
  /** Strokes on the screen, in the units of a place. */
  private into(a: Area, strokes: StrokeRec[], fresh = false): StrokeRec[] {
    const o = this.origin(a);
    return strokes.map(r => ({ ...r, ...(fresh && { id: newId() }), size: r.size / a.k, pts: moved(r.pts, -o.x / a.k, -o.y / a.k, 1 / a.k) }));
  }
  private drag(part: Part, start: Point): Action {
    if (typeof part === 'number') return this.dragCorner(part, start);
    const groups = this.groups(), b = this.chosenBox()!, dark = darkIn(groups[0].a), change = dragOf(part, start, this.ringRect()!, groups.flatMap(g => g.strokes)), mx = (b.x0 + b.x1) / 2, my = (b.y0 + b.y1) / 2, half = Math.hypot(b.x1 - b.x0, b.y1 - b.y0) / 2 + 4;
    const shown = groups.map(g => ({ o: this.origin(g.a), k: g.a.k, inks: layered(g.strokes.map(inkOf)) }));
    const inPad = groups.find(g => g.a.kind === 'pad' || g.a.win)?.a.key ?? '';
    let to: Change = { dx: 0, dy: 0, k: 1, a: 0 }, started = false, now = start, still = start, hold = 0;
    // Held still over the space between two lines, it can settle there: the text below moves down to make room.
    let settle: { pos: number; y: number; x0: number; x1: number } | null = null;
    const draw = () => {
      const { dx, dy, k, a } = to, box = a ? { x0: mx - half, y0: my - half, x1: mx + half, y1: my + half } : { x0: b.x0 + dx - 4, y0: b.y0 + dy - 4, x1: b.x0 + dx + (b.x1 - b.x0) * k + 4, y1: b.y0 + dy + (b.y1 - b.y0) * k + 4 };
      this.drawWet(settle ? join(box, { x0: settle.x0 - 4, y0: settle.y - 16, x1: settle.x1 + 4, y1: settle.y + 16 }) : box, ctx => {
        if (settle) {
          ctx.fillStyle = '#2383e2';
          ctx.beginPath(); ctx.roundRect(settle.x0, settle.y - 1.5, settle.x1 - settle.x0, 3, 1.5); ctx.fill();
          ctx.font = '600 13px system-ui, -apple-system, sans-serif';
          const label = 'Fit here', w = ctx.measureText(label).width + 20;
          ctx.beginPath(); ctx.roundRect(settle.x1 - w, settle.y - 12, w, 24, 12); ctx.fill();   // at the end of the line, where text seldom is
          ctx.fillStyle = '#ffffff'; ctx.textBaseline = 'middle'; ctx.fillText(label, settle.x1 - w + 10, settle.y);
        }
        for (const g of shown) {
          const s = g.k * k, cx = (mx - g.o.x) / g.k, cy = (my - g.o.y) / g.k, res = s * this.dpr, tx = b.x0 + (g.o.x - b.x0) * k + dx, ty = b.y0 + (g.o.y - b.y0) * k + dy;
          ctx.setTransform(res, 0, 0, res, (tx - this.left) * this.dpr, (ty - this.top) * this.dpr);
          if (a) { ctx.translate(cx, cy); ctx.rotate(a); ctx.translate(-cx, -cy); }
          for (const ink of g.inks) drawInk({ ctx, res, x: 0, y: 0 }, ink, dark ? 'dark' : 'white');
        }
      });
      this.placeRing(to);
    };
    const held = () => { if (!this.lifted) return; settle = this.gapNear(now); if (settle) draw(); };
    return {
      move: events => {
        const p = at(events[events.length - 1]);
        if (!started) {
          if (Math.hypot(p.x - start.x, p.y - start.y) < 3) return;
          started = true; this.lifted = true;
          for (const g of groups) { const ids = this.chosen.get(g.a.key)!; this.preview.set(g.a.key, g.a.strokes.filter(s => !ids.has(s.id))); }
          this.show(); this.report();
        }
        to = change(p);
        now = p;
        if (part === 'move' && inPad !== 'pad' && Math.hypot(p.x - still.x, p.y - still.y) > 6) {
          still = p; clearTimeout(hold); hold = window.setTimeout(held, HOLD_MS);
          if (settle && this.gapNear(p)?.pos !== settle.pos) settle = null;   // moved away: free again
        }
        draw();
      },
      end: cancelled => {
        clearTimeout(hold);
        if (!started) {   // a tap inside the frame chooses the shape or picture under it
          const next = !cancelled && part === 'move' ? this.pick([start], true, inPad) : null;
          if (next?.size) this.select(next);
          return;
        }
        this.lifted = false; this.preview.clear(); this.clearWet(); this.dragged = performance.now();
        if (cancelled || (!to.dx && !to.dy && !to.a && to.k === 1)) { this.show(); this.select(this.chosen); return; }
        const screen = this.onScreenAfter(groups, b, to);
        if (settle) this.place(screen, false, groups, false, settle.pos);
        else this.place(screen, this.near(screen, groups), groups);
      },
    };
  }
  private dragCorner(corner: number, start: Point): Action {
    const [{ a, strokes: [old] }] = this.groups(), o = this.origin(a), c = this.corners()[corner], dark = darkIn(a);
    let next: StrokeRec | null = null;
    return {
      move: events => {
        const p = at(events[events.length - 1]);
        if (!next && Math.hypot(p.x - start.x, p.y - start.y) < 3) return;
        const first = !next;
        next = { ...old, pts: reshape(old, corner, { x: (c.x + p.x - start.x - o.x) / a.k, y: (c.y + p.y - start.y - o.y) / a.k }) };
        if (first) { this.lifted = true; this.preview.set(a.key, a.strokes.filter(s => s !== old)); this.show(); this.report(); }
        const ink = new Ink(next), res = a.k * this.dpr, b = ink.box;
        this.drawWet({ x0: o.x + b.x0 * a.k, y0: o.y + b.y0 * a.k, x1: o.x + b.x1 * a.k, y1: o.y + b.y1 * a.k }, ctx => {
          ctx.setTransform(res, 0, 0, res, (o.x - this.left) * this.dpr, (o.y - this.top) * this.dpr);
          for (const i of layered([ink])) drawInk({ ctx, res, x: 0, y: 0 }, i, dark ? 'dark' : 'white');
        });
        this.ring.hidden = true;
      },
      end: cancelled => {
        if (!next) return;
        this.lifted = false; this.preview.clear(); this.clearWet(); this.dragged = performance.now();
        if (cancelled) this.show(); else this.commit([{ area: a, strokes: a.strokes.map(s => s === old ? next! : s) }], undefined, true);
        this.select(this.chosen);
      },
    };
  }
  /**
   * Puts strokes that are on the screen into the page, in groups by the place they came from.
   * `stay` keeps each group in its place. Otherwise they go together to what is under them now,
   * and `from` is taken out of where it was.
   */
  private place(screen: { a: Area; strokes: StrokeRec[] }[], stay: boolean, from: { a: Area; strokes: StrokeRec[] }[] = [], fresh = false, settle?: number) {
    const all = screen.flatMap(g => g.strokes), box = boxOf(all);
    if (!box) return;
    const picked = new Map<string, Set<string>>(), next = new Map<string, StrokeRec[]>(), ids = new Set(from.flatMap(g => g.strokes.map(s => s.id)));
    let first: Transaction | undefined, target: Area | undefined;
    if (stay) {
      for (const g of screen) {
        const mine = this.into(g.a, g.strokes, fresh), byId = new Map(mine.map(s => [s.id, s]));
        next.set(g.a.key, fresh ? [...g.a.strokes, ...mine] : g.a.strokes.map(s => byId.get(s.id) ?? s));
        picked.set(g.a.key, new Set(mine.map(s => s.id)));
      }
    } else {
      let strokes = all;
      if (settle !== undefined) {
        // A block of its own between the lines, just big enough. It keeps its place across the page.
        const id = newId();
        this.view.dispatch(first = fromPen(closeHistory(this.view.state.tr.insert(settle, n.ink.create({ id, h: Math.ceil(box.y1 - box.y0 + 20), w: this.col })))));
        target = this.areas.find(a => a.key === id)!;
        const o = this.origin(target), sx = Math.max(0, o.x - box.x0), sy = o.y + 10 - box.y0;
        strokes = all.map(s => ({ ...s, pts: moved(s.pts, sx, sy) }));
      } else {
        const there = this.dropTarget(box);
        first = there.first; target = there.area;
      }
      // Making a block can move everything after it, so the places are looked up again.
      for (const g of from) { const a = this.areas.find(x => x.key === g.a.key); if (a) next.set(a.key, a.strokes.filter(s => !ids.has(s.id))); }
      const mine = this.into(target, strokes, fresh || !!target.win || from.some(g => g.a.win));
      next.set(target.key, [...(next.get(target.key) ?? target.strokes), ...mine]);
      picked.set(target.key, new Set(mine.map(s => s.id)));
    }
    const changes: { area: Area; strokes: StrokeRec[] }[] = [], gone: number[] = [];
    for (const [key, strokes] of next) {
      const area = key === target?.key ? target : this.areas.find(a => a.key === key);
      if (!area) continue;
      // A block that was emptied by moving its handwriting away closes up.
      if (area.kind === 'block' && !strokes.length && area !== target) gone.push(area.pos); else changes.push({ area, strokes });
    }
    this.commit(changes, first, settle === undefined, gone);
    this.select(picked);
  }
  /** The space between two blocks of the text that a place on the screen is close to, if any. Not beside the text. */
  private gapNear(p: Point) {
    const { view } = this, page = view.dom.getBoundingClientRect(), lane = this.lane?.getBoundingClientRect();
    if (p.x < page.left - 40 || p.x > page.right + 20 || (lane && p.x > lane.left)) return null;
    let best: { pos: number; y: number; x0: number; x1: number } | null = null, near = 16, above: number | null = null;
    const look = (pos: number, y: number) => { if (Math.abs(p.y - y) < near) { near = Math.abs(p.y - y); best = { pos, y, x0: page.left, x1: page.right }; } };
    view.state.doc.forEach((_, pos) => {
      const dom = view.nodeDOM(pos);
      if (!(dom instanceof HTMLElement)) return;
      const r = dom.getBoundingClientRect();
      look(pos, above === null ? r.top - 6 : (above + r.top) / 2);
      above = r.bottom;
    });
    if (above !== null) look(view.state.doc.content.size, above + 8);
    return best as { pos: number; y: number; x0: number; x1: number } | null;
  }
  /**
   * Moved only a little: every group is still in its block, by its middle, or still touches where it was.
   * Big pictures nearly always touch where they were, so for a block its middle counts. The pop-up has nowhere else to go.
   */
  private near(screen: { a: Area; strokes: StrokeRec[] }[], from: { a: Area; strokes: StrokeRec[] }[]) {
    return screen.every((g, i) => {
      const b = boxOf(g.strokes)!;
      if (g.a.kind === 'pad') return true;
      if (g.a.win) return over(g.a, { x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2 });
      if (g.a.kind === 'block') { const { y } = this.origin(g.a), middle = (b.y0 + b.y1) / 2; return middle > y && middle < y + g.a.h * g.a.k; }
      return hits(b, around(this.onScreen(from[i].a, from[i].strokes)!, 24, 24));
    });
  }
  /** Where something dropped on the screen belongs. */
  private dropTarget(box: Box): { area: Area; first?: Transaction } {
    const c = { x: (box.x0 + box.x1) / 2, y: (box.y0 + box.y1) / 2 }, lane = this.lane?.getBoundingClientRect(), win = this.areas.find(a => a.win && over(a, c));
    if (win) return { area: win };
    if (lane && c.x > lane.left - 6) return { area: this.closest(this.areas.filter(a => a.kind === 'side'), box, () => [14, 12]) ?? this.newJot(c, box, true) };
    const block = this.areas.find(a => { if (a.kind !== 'block') return false; const { y } = this.origin(a); return c.y > y && c.y < y + a.h * a.k; });
    if (block) return { area: block };
    const spot = this.emptyAt({ x: c.x, y: box.y0 });
    if (spot instanceof Object) return this.newBlock(spot, false);
    const above = spot === null ? undefined : this.areas.find(a => a.kind === 'block' && a.pos === spot);
    if (above) return { area: above };
    return { area: this.closest(this.areas.filter(a => a.kind === 'jot'), box, () => [12, 10]) ?? this.newJot(c, box, false) };
  }
  private restyle(change: (r: StrokeRec) => StrokeRec) {
    this.commit(this.groups().map(({ a }) => { const ids = this.chosen.get(a.key)!; return { area: a, strokes: a.strokes.map(s => ids.has(s.id) ? change(s) : s) }; }));
    this.select(this.chosen);
  }
  recolor(color: string) { this.restyle(r => recoloured(r, color)); }
  refill(fill: string) { this.restyle(r => refilled(r, fill)); }
  /** The chosen strokes at the size they have on the screen, for a picture of them. */
  chosenStrokes() { const groups = this.groups(), b = this.chosenBox(); return b ? this.onScreenAfter(groups, b, STAY).flatMap(g => g.strokes) : []; }
  /** Makes what is chosen a link, or takes the link away. */
  setLink(link: string | undefined) {
    this.commit(this.groups().map(({ a }) => { const ids = this.chosen.get(a.key)!; return { area: a, strokes: a.strokes.map(s => ids.has(s.id) ? { ...s, link } : s) }; }));
    this.select(this.chosen);
  }
  remove() {
    const changes: { area: Area; strokes: StrokeRec[] }[] = [], gone: number[] = [];
    for (const { a } of this.groups()) {
      const ids = this.chosen.get(a.key)!, left = a.strokes.filter(s => !ids.has(s.id));
      if (a.kind === 'block' && !left.length) gone.push(a.pos); else changes.push({ area: a, strokes: left });
    }
    this.chosen = new Map();
    this.commit(changes, undefined, false, gone);
    this.select(null);
  }
  duplicate() {
    const groups = this.groups(), b = this.chosenBox();
    if (b) this.place(this.onScreenAfter(groups, b, { ...STAY, dx: 14, dy: 14 }), true, [], true);
  }
  /** Copies the chosen strokes, at the size they have on the screen. */
  copy() {
    const groups = this.groups(), b = this.chosenBox(), one = groups.length === 1 && groups[0].a.win ? groups[0].strokes : null;
    // From a window it is as big as on its page, like a copy made in the notebook.
    if (one) { const o = boxOf(one)!; setClip(one.map(r => new Ink({ ...r, page: '', order: 0, pts: moved(r.pts, -o.x0, -o.y0) }))); return; }
    if (b) setClip(this.onScreenAfter(groups, b, { ...STAY, dx: -b.x0, dy: -b.y0 }).flatMap(g => g.strokes).map(r => new Ink(r)));
  }
  /** Pastes in the middle of the screen, ready to be dragged into place. */
  paste(all = clip()) {
    const inks = all.filter(i => !i.rec.typed), box = inks.length ? inks.map(i => i.box).reduce(join) : null;
    if (!box || !this.view) return;
    const s = this.scroller.getBoundingClientRect(), x = s.left + s.width / 2 - (box.x1 - box.x0) / 2 - box.x0, y = s.top + s.height / 2 - (box.y1 - box.y0) / 2 - box.y0;
    this.select(null);
    this.place([{ a: this.areas[0], strokes: inks.map(i => ({ ...i.rec, pts: moved(i.rec.pts, x, y) })) }], false, [], true);
  }

  /* ---------- blocks and the pop-up ---------- */
  private block(node: Node, getPos: () => number | undefined): NodeView {
    const dom = document.createElement('div');
    const show = () => {
      const { id, strokes, h, small } = attrs(node), s = small ? smallShape(strokes) : null, css = dom.style;
      dom.dataset.id = id; dom.className = small ? 'ink-block small' : 'ink-block';
      // Where the text is narrower than where it was written, it is shown smaller: by the width of the text in --col, which the layer keeps.
      if (s) { css.width = `min(${s.w}px, 100%)`; css.aspectRatio = `${s.w} / ${s.h}`; css.height = ''; }
      else { const wide = widthOf(attrs(node)); css.width = css.aspectRatio = ''; css.height = wide ? `min(${h}px, calc(var(--col, 100000px) * ${+(h / wide).toFixed(6)}))` : `${h}px`; }
      dom.setAttribute('role', 'img'); dom.setAttribute('aria-label', small ? 'Sketch. Tap to open it.' : 'Handwriting');
    };
    show();
    dom.addEventListener('click', () => { if (getPos() !== undefined && attrs(node).small) this.open(attrs(node).id); });
    return { dom, update: next => { if (next.type !== node.type) return false; node = next; show(); return true; }, ignoreMutation: () => true };
  }
  private blockOf(id: string | null) {
    let found = -1;
    if (id) this.view.state.doc.descendants((c, pos) => { if (found < 0 && c.type === n.ink && c.attrs.id === id) found = pos; return found < 0 && !c.isTextblock; });
    return found;
  }
  private strokesAt(pos: number) { return attrs(this.view.state.doc.nodeAt(pos)!).strokes; }
  /** Opens a sketch that is on the page. */
  open(id: string) { if (this.reads) return; const pos = this.blockOf(id); if (pos >= 0) this.openPad(id, this.strokesAt(pos)); }
  /** Opens an empty pad. It goes on the page with its first stroke. */
  openEmpty() { if (this.reads) return; this.openPad(null, []); this.penIn(); }
  private openPad(id: string | null, strokes: StrokeRec[], stroke?: Box) {
    const r = this.root.getBoundingClientRect(), s = this.scroller.getBoundingClientRect(), b = boxOf(strokes);
    const w = Math.min(s.width - 24, Math.max(580, (b?.x1 ?? 0) + 40)), h = Math.min(s.height - 24, Math.max(380, (b?.y1 ?? 0) + 60 + PAD_BAR));
    const within = (v: number, low: number, high: number) => Math.max(low, Math.min(high, v));
    const x = stroke ? within(stroke.x0 - 70, s.left + 12, s.right - w - 12) : s.left + (s.width - w) / 2;
    const y = stroke ? within(stroke.y0 - PAD_BAR - 40, s.top + 12, s.bottom - h - 12) : within(s.bottom - h - 90, s.top + 12, s.bottom);
    this.padId = id;
    this.outside.pad({ x: x - r.left, y: y - r.top, w, h });
    this.render();
  }
  /** The pop-up tells where its paper is, or that it is gone. */
  paper(el: HTMLElement | null) { this.padEl = el; if (!el) this.padId = null; this.render(); }
  /** The sketch that is open in the pad. */
  get sketch() { return this.padId; }
  /** The block of handwriting that all chosen strokes are in. */
  get chosenBlock() { const [g, ...more] = this.groups(); return g?.a.kind === 'block' && !more.length ? g.a.key : null; }
  /** Where the picture of the open sketch is on the page. */
  picture() { return this.padId ? this.scroller.querySelector<HTMLElement>(`.ink-block.small[data-id="${this.padId}"]`) : null; }
  get hasSketch() { return this.blockOf(this.padId) >= 0; }
  /** Puts the open sketch in the text at its full size. */
  spread() {
    const pos = this.blockOf(this.padId);
    if (pos < 0) return;
    const b = boxOf(this.strokesAt(pos));
    this.view.dispatch(fromPen(closeHistory(this.view.state.tr.setNodeAttribute(pos, 'small', false).setNodeAttribute(pos, 'h', Math.ceil((b?.y1 ?? 26) + ROOM)).setNodeAttribute(pos, 'w', Math.max(this.col, Math.ceil((b?.x1 ?? 0) + 8))))));
  }
  discard() {
    const pos = this.blockOf(this.padId);
    if (pos >= 0) this.view.dispatch(fromPen(closeHistory(this.view.state.tr.replaceWith(pos, pos + 1, n.paragraph.create()))));
  }
}

/** What a tap opens, instead of writing. */
interface On { tape?: StrokeRec; link?: string; press?: HTMLElement }
/** Whether a place on the screen is in this window. */
const over = (a: Area, p: Point) => { const r = a.on.getBoundingClientRect(); return p.x >= r.left && p.x <= r.right && p.y >= r.top && p.y <= r.bottom; };
/** The eraser and the lasso stay where they began: in the pop-up, in one window, or on the page, where they leave those alone. */
const apartFrom = (a: Area, inPad: string) => inPad ? a.key !== inPad : a.kind === 'pad' || a.kind === 'small' || a.kind === 'window';
const darkIn = (a: Area) => a.win?.page ? a.win.page.paper.color === 'dark' : isDark();
const isMarker = (s: StrokeRec) => s.pen === 'marker';
/** Behind the words: highlighter, and what shapes are filled with. */
const isUnder = (s: StrokeRec) => isMarker(s) || !!s.fill;
const contact = (t: Touch, e: TouchEvent) => ({ pointerId: t.identifier, clientX: t.clientX, clientY: t.clientY, width: (t.radiusX || 0) * 2, height: (t.radiusY || 0) * 2, timeStamp: e.timeStamp });
const at = (e: MouseEvent): Point => ({ x: e.clientX, y: e.clientY });
const stylus = (e: TouchEvent) => [...e.changedTouches].some(t => (t as Touch & { touchType?: string }).touchType === 'stylus');
