// Typed text on the pages of an open notebook: shows it, and lets you type, move and change it.
//
// The text of a page is real HTML above the page's canvas, laid out once in page units and scaled
// with the page, so its lines break at the same words at every zoom. Only the box that is being
// typed in has an editor; the others are plain elements. The pen never notices them: it writes on
// the page as if they were printed there.
//
// While you type, the text is saved a moment after every pause. All of it together becomes one step
// to undo once you leave the box, so that undo takes back text and ink in the order they were made.
import { waiting } from '../data/db';
import { wordsOf } from '../data/docs';
import { onLibrary } from '../data/library';
import { targetOf, type Target } from '../data/links';
import type { Notebook } from '../data/notebook';
import { penIsDown, penPause } from '../ink/pen';
import { newId, type BoxRec, type DocJson, type PageRec } from '../data/types';
import { setClip } from '../ink/clipboard';
import { shownColor } from '../ink/draw';
import type { Ink } from '../ink/ink';
import type { Surface, TapAt, TextLayer } from '../ink/surface';
import { isPeeled, tapesOf, traceTape } from '../ink/tape';
import { boxOf, setTall, typedInk } from '../ink/typed';
import { keyOf, mergePage } from '../sync/merge';
import { boxEl, look, onLine, placeBox, readBox, renderBox } from './box-dom';
import { BoxEditor, isBlank } from './box-editor';
import './box-paint';
import type { EditorNow, Rect } from './editor';

/** What the bars around the text need to know. `rect` is where the box is, inside the notebook. */
export interface TypingNow { editor: BoxEditor; now: EditorNow; rect: Rect; moves: number }
export interface BoxesOutside { tell: (now: TypingNow | null) => void; note: (text: string) => void; undo: () => void; openLink: (to: Target, newTab: boolean) => void }

interface Sheet { el: HTMLDivElement; page: PageRec; stale: boolean; tape?: { el: SVGSVGElement; key: string }; shown: Map<string, { ink: Ink; el: HTMLElement }> }
/** The box that is being typed in. `began` is how it was when the current step began: null for a new one. `ink` is how it is saved now. */
interface Session { id: string; page: PageRec; order: number; x: number; y: number; w: number; el: HTMLElement; editor: BoxEditor; began: Ink | null; ink: Ink | null; dirty: boolean; tall: number; size: ResizeObserver;
  /** How the text was, from both devices: one of these is what a change from the other device was made to. */
  past: DocJson[];
}

const NARROW = 240, SIDE = 12;
/** On a whiteboard: how wide new text is, and how wide it can get. */
const WIDE = 420, WIDEST = 1600;

export class Boxes implements TextLayer {
  private sheets = new Map<string, Sheet>();
  private on: Session | null = null;
  private left = { at: -1e9, blank: false };
  private lifted = new Set<string>();
  private timer = 0;
  private frame = 0;
  private moves = 0;
  private stops: (() => void)[] = [];

  constructor(private surface: Surface, private desk: HTMLElement, private doc: Notebook, private outside: BoxesOutside) {
    const flush = () => this.flush(), hidden = () => { if (document.visibilityState === 'hidden') this.flush(); };
    // Letters that arrive later change how tall the text is.
    const fonts = () => { for (const s of this.sheets.values()) this.measure(s); };
    // Anything else in the app that is pressed ends the typing, apart from undo, and what belongs to the text.
    const press = (e: PointerEvent) => { if (this.on && e.target instanceof Element && !desk.querySelector('.surface')?.contains(e.target) && !e.target.closest('.typing-ui, .popover, .selbar, dialog, .toast, [aria-label="Undo"], [aria-label="Redo"]')) this.leave(); };
    doc.onTyped.add(this.heard); doc.onChange.add(this.pages); doc.mergeTyped = merged;
    waiting.add(flush); addEventListener('pagehide', flush); document.addEventListener('visibilitychange', hidden); document.fonts.addEventListener('loadingdone', fonts); addEventListener('pointerdown', press, true);
    this.stops.push(onLibrary(this.renamed), () => {
      doc.onTyped.delete(this.heard); doc.onChange.delete(this.pages);
      waiting.delete(flush); removeEventListener('pagehide', flush); document.removeEventListener('visibilitychange', hidden); document.fonts.removeEventListener('loadingdone', fonts); removeEventListener('pointerdown', press, true);
    });
    surface.typed = this;
    surface.wake();
  }
  destroy() {
    this.leave();
    cancelAnimationFrame(this.frame);
    this.stops.forEach(f => f());
    for (const s of this.sheets.values()) s.el.remove();
    this.surface.typed = null;
  }
  get typing() { return !!this.on; }

  /* ---------- showing ---------- */
  show(near: { page: PageRec; el: HTMLElement }[]) {
    const began = performance.now(), close = new Set<string>();
    for (const { page, el } of near) {
      close.add(page.id);
      let s = this.sheets.get(page.id);
      if (!s) {
        if (!this.doc.typed(page.id).length) continue;
        s = this.sheet(page);
      }
      if (s.page !== page) { look(s.el, page); if (this.on?.page.id === page.id) { this.on.page = page; s.el.classList.add('open'); } if (s.page.paper !== page.paper) s.stale = true; s.page = page; }
      if (s.el.parentElement !== el) el.append(s.el);
      this.cover(s);
      if (!s.stale) continue;
      if (performance.now() - began > 5) return true;   // the rest in the next frame, so that scrolling stays smooth
      if (this.fill(s, this.surface.endless ? began + 6 : undefined)) return true;
    }
    for (const [id, s] of this.sheets) if (!close.has(id) && this.on?.page.id !== id) s.el.remove();
    return false;
  }
  private sheet(page: PageRec) {
    const s: Sheet = { el: document.createElement('div'), page, stale: true, shown: new Map() };
    look(s.el, page);
    this.sheets.set(page.id, s);
    return s;
  }
  /** Tape is drawn with the ink, and the text lies above that. So the strips that are not peeled are shown once more, above the text. */
  private cover(s: Sheet) {
    const all = tapesOf(this.doc.ink(s.page.id) ?? []), tapes = all.length ? all.filter(i => !isPeeled(i.rec) && !this.lifted.has(i.rec.id)) : all, { color } = s.page.paper;
    const key = tapes.length ? `${color} ${tapes.map(i => i.rec.id).join()}` : '';
    if (key === (s.tape?.key ?? '')) return;
    s.tape?.el.remove(); s.tape = undefined;
    if (!key) return;
    const make = (name: string, attrs: Record<string, string>) => { const e = document.createElementNS('http://www.w3.org/2000/svg', name); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); return e; };
    const el = make('svg', { class: 'over-text', width: `${s.page.w}`, height: `${s.page.h}` }) as SVGSVGElement;
    for (const { rec } of tapes) {
      let d = '';
      traceTape(rec, { moveTo: (x, y) => { d += `M${x} ${y}`; }, lineTo: (x, y) => { d += `L${x} ${y}`; }, closePath: () => { d += 'Z'; } });
      const { pts } = rec, n = pts.length;
      el.append(make('path', { d, fill: shownColor(rec.color, color) }), make('path', { d: `M${pts[0]} ${pts[1]}L${pts[n - 3]} ${pts[n - 2]}`, stroke: '#ffffff', 'stroke-opacity': '.16', 'stroke-width': `${pts[2] * 0.45}` }));
    }
    s.el.append(el);
    s.tape = { el, key };
  }
  /** On a whiteboard there can be very much text: then some in every frame. True when there is more. */
  private fill(s: Sheet, until = Infinity) {
    const inks = this.doc.typed(s.page.id), ids = new Set(inks.map(i => i.rec.id));
    s.stale = false;
    for (const [id, had] of s.shown) if (!ids.has(id) || id === this.on?.id) { had.el.remove(); s.shown.delete(id); }
    for (const ink of inks) {
      const { id } = ink.rec, had = s.shown.get(id), { x, y, w } = boxOf(ink);
      if (id === this.on?.id || had?.ink === ink) continue;
      if (performance.now() > until) { s.stale = true; break; }
      const el = had && had.ink.rec.typed!.doc === ink.rec.typed!.doc ? had.el : boxEl(x, y, w);
      if (el !== had?.el) { el.append(renderBox(ink.rec.typed!)); if (had) had.el.replaceWith(el); else s.el.append(el); }
      placeBox(el, x, y, w);
      el.classList.toggle('lifted', this.lifted.has(id));
      s.shown.set(id, { ink, el });
    }
    this.measure(s);
    return s.stale;
  }
  private measure(s: Sheet) {
    if (!s.el.isConnected) return;
    let any = false;
    for (const { ink, el } of s.shown.values()) { const h = el.offsetHeight; if (h && Math.abs(h - boxOf(ink).h) > 0.6) { setTall(ink, h); any = true; } }
    if (any) this.surface.reframe();
  }
  private pages = () => { if (this.on && !this.doc.page(this.on.page.id)) this.close(); for (const [id, s] of this.sheets) if (!this.doc.page(id)) { s.el.remove(); this.sheets.delete(id); } };
  private heard = (pages: Set<string>) => {
    for (const id of pages) { const s = this.sheets.get(id); if (s) s.stale = true; }
    this.meet();
    this.surface.reframe();
    this.surface.wake();
  };
  /** Links show the name that things have now. Only what looks different is changed, and never while the pen writes. */
  private renamed = () => {
    if (penIsDown()) { void penPause(300).then(() => { if (this.surface.typed === this) this.renamed(); }); return; }
    for (const s of this.sheets.values()) for (const { ink, el } of s.shown.values()) if (el.querySelector('.ref, .gone-ref')) {
      const next = renderBox(ink.rec.typed!), old = el.firstElementChild;
      if (old?.outerHTML !== next.outerHTML) { if (old) old.replaceWith(next); else el.append(next); }
    }
  };
  /** A box is mostly wider than the words in it, and a loop is drawn around the words. */
  widths(page: string) {
    const s = this.sheets.get(page), r = document.createRange();
    if (s?.el.isConnected) for (const { ink, el } of s.shown.values()) {
      const b = el.getBoundingClientRect(), walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      let right = 0;
      while (walk.nextNode()) if (!walk.currentNode.parentElement?.closest('.katex-mathml')) { r.selectNodeContents(walk.currentNode); right = Math.max(right, r.getBoundingClientRect().right); }
      if (right > b.left && b.width) ink.wide = (right - b.left) * el.offsetWidth / b.width;
    }
  }
  lift(inks: Ink[]) {
    this.lifted = new Set(inks.map(i => i.rec.id));
    for (const s of this.sheets.values()) if (s.el.isConnected) this.cover(s);
    for (const s of this.sheets.values()) for (const [id, { el }] of s.shown) el.classList.toggle('lifted', this.lifted.has(id));
  }

  /* ---------- taps ---------- */
  holds(target: EventTarget | null) { return !!this.on && target instanceof Node && this.on.el.contains(target); }
  private at({ page, x, y }: TapAt) { return this.doc.typed(page.id).findLast(i => { const b = boxOf(i); return x > b.x - 5 && x < b.x + b.w + 5 && y > b.y - 3 && y < b.y + b.h + 3; }); }
  tap(at: TapAt) {
    const ink = this.at(at), just = at.mouse && performance.now() - this.left.at < 1000;
    if (ink && this.press(ink, at)) return;
    if (this.surface.reading) return;
    if (this.on) {   // with a finger, a tap beside the text only ends the typing
      this.leave();
      if (!ink) return;
    }
    if (ink) { this.open(ink, at); return; }
    // On empty paper a finger types with a double tap. A click beside an empty box takes it away. Beside a written one, it goes on there.
    if ((at.mouse || at.again) && !(just && this.left.blank)) this.begin(at);
  }
  /** Links, ticks and arrows work without typing. */
  private press(ink: Ink, { cx, cy, page }: TapAt) {
    const el = this.sheets.get(page.id)?.shown.get(ink.rec.id)?.el, { reading } = this.surface;
    const hit = (e: Element, more: number) => [...e.getClientRects()].some(r => cx > r.left - more && cx < r.right + more && cy > r.top - more && cy < r.bottom + more);
    const link = el && [...el.querySelectorAll('a')].find(a => hit(a, 2));
    if (link) { this.follow(link.getAttribute('href') ?? ''); return true; }
    const change = (sel: string, is: (d: DocJson) => boolean, attr: string) => {
      const all = el ? [...el.querySelectorAll(sel)] : [], i = all.findIndex(e => hit(e, 5));
      if (i < 0) return false;
      if (reading) { if (attr === 'open') all[i].parentElement!.classList.toggle('open'); return true; }
      let k = -1;
      const walk = (d: DocJson): DocJson => { const mine = is(d) && ++k === i, content = d.content?.map(walk); return { ...d, ...(content && { content }), ...(mine && { attrs: { ...d.attrs, [attr]: !d.attrs?.[attr] } }) }; };
      const doc = walk(ink.rec.typed!.doc);
      this.leave();
      this.doc.change([ink], [typedInk({ ...boxOf(ink), doc })]);
      return true;
    };
    return change('.check', d => d.type === 'list_item' && typeof d.attrs?.checked === 'boolean', 'checked') || change('.arrow', d => d.type === 'toggle', 'open');
  }
  private follow(href: string, newTab = false) {
    const to = targetOf(href);
    if (to) { if (!newTab) this.leave(); this.outside.openLink(to, newTab); }
    else if (/^(https?|mailto|tel):/i.test(href)) window.open(href, '_blank', 'noopener');
    else this.outside.note(`This link points to a place outside Inkove: ${href}`);
  }

  /* ---------- typing ---------- */
  private begin({ page, x, y }: TapAt) {
    if (this.surface.endless) { this.start({ id: newId(), page, order: this.doc.nextOrder(), x: x - 2, y: y - 17, w: WIDE }, null); this.on?.editor.focus(); return; }
    // In line with other text that starts nearly here.
    const same = this.doc.typed(page.id).map(i => boxOf(i).x).find(v => Math.abs(v - x) < 16), least = Math.min(NARROW, page.w - 2 * SIDE);
    const at = Math.max(SIDE, Math.min(same ?? x - 2, page.w - SIDE - least)), w = Math.max(least, page.w - at - Math.min(40, page.w * 0.05));
    const line = Math.min(onLine(page, y - 17), Math.max(0, page.h - 34));
    this.start({ id: newId(), page, order: this.doc.nextOrder(), x: at, y: line, w }, null);
    this.on?.editor.focus();
  }
  /** What was typed while the code for typing was still being loaded. */
  catchUp(text: string) { if (text) this.on?.editor.enter(text); }
  private open(ink: Ink, at?: { cx: number; cy: number }) {
    const b = boxOf(ink), page = this.doc.page(b.page), sheet = this.sheets.get(b.page);
    if (!page) return;
    if (!readBox(b.doc)) { this.outside.note('This text was made with a newer version of Inkove. Reload the app to change it.'); return; }
    sheet?.shown.get(b.id)?.el.remove(); sheet?.shown.delete(b.id);
    this.start({ id: b.id, page, order: b.order, x: b.x, y: b.y, w: b.w }, ink);
    if (at) this.on?.editor.cursorAt(at.cx, at.cy);
    this.on?.editor.focus();
  }
  private start(s: Pick<Session, 'id' | 'page' | 'order' | 'x' | 'y' | 'w'>, ink: Ink | null) {
    this.leave();
    this.surface.clearSelection();
    const sheet = this.sheets.get(s.page.id) ?? this.sheet(s.page), el = boxEl(s.x, s.y, s.w), edge = document.createElement('button');
    el.classList.add('now'); sheet.el.classList.add('open'); sheet.el.append(el);
    const page = this.surface.sheetOf(s.page.id);
    if (page && sheet.el.parentElement !== page) page.append(sheet.el);
    const editor = new BoxEditor(el, ink && readBox(ink.rec.typed!.doc), {
      // Escape, undo or pasted ink end the typing without a click, so the next click is not the one that took an empty box away.
      tell: () => this.tell(), typed: () => this.later(), leave: () => { this.leave(); this.left.at = -1e9; }, note: this.outside.note, follow: (href, newTab) => this.follow(href, newTab), look: () => this.look(),
      undo: () => { this.leave(); this.left.at = -1e9; this.outside.undo(); },
    });
    Object.assign(edge, { className: 'box-edge', type: 'button', tabIndex: -1, title: 'Width' }); edge.setAttribute('aria-label', 'Width'); edge.contentEditable = 'false';
    edge.addEventListener('pointerdown', e => this.widen(e));
    el.append(edge);
    const size = new ResizeObserver(() => { this.grow(); this.tell(); });
    size.observe(el);
    this.on = { ...s, el, editor, began: ink, ink, dirty: false, tall: s.page.h, size, past: ink ? [ink.rec.typed!.doc] : [] };
    this.tell();
  }
  /** Text near the end of a page that grows makes it longer while you type. */
  private grow() {
    const s = this.on;
    if (s?.page.grows && s.dirty && s.y + s.el.offsetHeight > s.page.h * 0.6) this.flush();
  }
  /** What the bars show. Once a frame is enough, apart from formulas, whose keyboard has to open within the tap. */
  private tell() {
    const say = () => { this.frame = 0; this.moves++; this.outside.tell(this.state()); };
    if (this.on?.editor.now().math) { cancelAnimationFrame(this.frame); say(); return; }
    this.frame ||= requestAnimationFrame(say);
  }
  private state(): TypingNow | null {
    if (!this.on) return null;
    const { editor, el } = this.on, r = el.getBoundingClientRect(), d = this.desk.getBoundingClientRect();
    return { editor, now: editor.now(), rect: { x: r.left - d.left, y: r.top - d.top, w: r.width, h: r.height }, moves: this.moves };
  }
  moved() { if (this.on) this.tell(); }
  /** Keeps the cursor on the screen, above the on-screen keyboard. */
  look() {
    if (!this.on) return;
    const c = this.on.editor.cursor(), d = this.desk.getBoundingClientRect(), seen = visualViewport, floor = Math.min(d.bottom, seen && seen.scale < 1.01 ? seen.height + seen.offsetTop : Infinity) - 76, top = d.top + 64;
    const dy = c.bottom > floor ? floor - c.bottom : c.top < top ? top - c.top : 0, dx = c.left < d.left + 24 ? d.left + 24 - c.left : c.left > d.right - 24 ? d.right - 24 - c.left : 0;
    if (dx || dy) this.surface.nudge(dx, dy);
  }
  private later() {
    const s = this.on;
    if (!s) return;
    s.dirty = true;
    clearTimeout(this.timer); this.timer = window.setTimeout(() => this.flush(), 400);
  }
  flush() {
    const s = this.on;
    if (!s?.dirty) return;
    clearTimeout(this.timer);
    s.dirty = false;
    const { doc } = s.editor.view.state, had = s.ink;
    if (isBlank(doc)) s.ink = null;
    else {
      const json = doc.toJSON() as DocJson, at = had && boxOf(had);
      s.ink = typedInk({ ...at, id: s.id, page: s.page.id, order: s.order, x: s.x, y: s.y, w: s.w, h: s.el.offsetHeight || at?.h || 34, doc: json, text: wordsOf(json) });
      this.note(json);
    }
    if (s.ink || had) this.doc.type(s.id, s.ink);
    this.surface.wake();
  }
  private note(doc: DocJson) { const { past } = this.on!; past.push(doc); if (past.length > 30) past.shift(); }
  /** What was typed so far becomes a step to undo. */
  private step() {
    const s = this.on;
    if (!s) return;
    this.flush();
    if (!s.ink && !s.began) return;
    const a = s.began && boxOf(s.began), b = s.ink && boxOf(s.ink), same = a && b && a.x === b.x && a.y === b.y && a.w === b.w && a.page === b.page && keyOf(a.doc) === keyOf(b.doc);
    if (!same) this.doc.step(s.began ? [s.began] : [], s.ink ? [s.ink] : [], s.tall);
    s.began = s.ink; s.tall = s.page.h;
  }
  /** Ends typing. A box with nothing in it goes away without a trace. */
  leave() {
    const s = this.on;
    if (!s) return;
    s.editor.closeMath(false);
    this.left = { at: performance.now(), blank: isBlank(s.editor.view.state.doc) };
    this.step();
    this.close();
  }
  private close() {
    const s = this.on;
    if (!s) return;
    clearTimeout(this.timer);
    this.on = null;
    s.size.disconnect(); s.editor.destroy(); s.el.remove();
    const sheet = this.sheets.get(s.page.id);
    if (sheet) { sheet.el.classList.remove('open'); if (sheet.el.isConnected) this.fill(sheet); else sheet.stale = true; }
    cancelAnimationFrame(this.frame); this.frame = 0;
    this.outside.tell(null);
    this.surface.wake();
  }
  undo() { if (!this.on) return false; if (this.on.editor.undo()) return true; this.leave(); return false; }
  redo() { if (!this.on) return false; if (this.on.editor.redo()) return true; this.leave(); return false; }

  /** The box that is being typed in was changed on another device: both changes stay. */
  private meet() {
    const s = this.on;
    if (!s) return;
    const theirs = this.doc.box(s.id) ?? null;
    if (theirs === s.ink) return;
    if (!theirs) {   // deleted there. What was typed here since stays
      if (!s.dirty) { this.close(); return; }
      s.ink = s.began = null; this.later();
      return;
    }
    // Both can save at the same moment. Then theirs was not made to what was saved here last, but to something before that.
    const b = boxOf(theirs), was = s.page.id, base = closest(s.past, b.doc);
    const mine = s.editor.view.state.doc.toJSON() as DocJson, merge = (a: DocJson) => base ? mergePage({ doc: base, jots: [] }, { doc: a, jots: [] }, { doc: b.doc, jots: [] }).doc : b.doc;
    const next = merge(mine);
    this.note(b.doc);
    s.dirty = keyOf(next) !== keyOf(b.doc);
    // Undo only takes back what was typed here. In a new box, that is from now on: before, it takes back the box.
    if (s.began) s.began = typedInk({ ...b, doc: merge(s.began.rec.typed!.doc) });
    else if (s.ink) { this.doc.step([], [s.ink], s.tall); s.began = theirs; s.tall = s.page.h; }
    s.ink = theirs; s.x = b.x; s.y = b.y; s.w = b.w;
    const page = this.doc.page(b.page);
    if (page && b.page !== was) this.carry(page);
    placeBox(s.el, s.x, s.y, s.w);
    s.editor.show(next);
    if (s.dirty) this.later();
  }

  /* ---------- moving and changing a box ---------- */
  /** Puts the box that is being typed in on another page. */
  private carry(page: PageRec) {
    const s = this.on!, from = this.sheets.get(s.page.id), to = this.sheets.get(page.id) ?? this.sheet(page), host = this.surface.sheetOf(page.id);
    from?.el.classList.remove('open');
    if (host && to.el.parentElement !== host) host.append(to.el);
    to.el.classList.add('open'); to.el.append(s.el);
    s.page = page;
  }
  /** Follows a pointer until it lets go. */
  private drag(e: PointerEvent, move: (dx: number, dy: number) => void, end: () => void) {
    const on = e.currentTarget as HTMLElement, { pointerId } = e, k = this.surface.scale;
    e.preventDefault(); e.stopPropagation();
    on.setPointerCapture(pointerId);
    const go = (m: PointerEvent) => { if (m.pointerId === pointerId) { move((m.clientX - e.clientX) / k, (m.clientY - e.clientY) / k); this.tell(); } };
    const stop = (m: PointerEvent) => {
      if (m.pointerId !== pointerId) return;
      on.removeEventListener('pointermove', go); on.removeEventListener('pointerup', stop); on.removeEventListener('pointercancel', stop);
      end();
    };
    on.addEventListener('pointermove', go); on.addEventListener('pointerup', stop); on.addEventListener('pointercancel', stop);
  }
  /** Saves a new place or width, as a step of its own. */
  private put(changes: { page?: PageRec; x?: number; y?: number; w?: number }) {
    const s = this.on;
    if (!s) return;
    this.step();
    const old = s.ink;
    if (changes.page && changes.page.id !== s.page.id) { this.carry(changes.page); s.order = this.doc.nextOrder(); }
    Object.assign(s, { x: changes.x ?? s.x, y: changes.y ?? s.y, w: changes.w ?? s.w });
    placeBox(s.el, s.x, s.y, s.w);
    if (old) {
      s.ink = s.began = typedInk({ ...boxOf(old), page: s.page.id, order: s.order, x: s.x, y: s.y, w: s.w, h: s.el.offsetHeight });
      this.doc.change([old], [s.ink]);
      s.tall = this.doc.page(s.page.id)?.h ?? s.tall;
      s.editor.settle();
    }
    if (!s.editor.view.hasFocus()) s.editor.focus();
    this.tell();
  }
  /** Moves the box by its handle, also to another page. */
  move(e: PointerEvent) {
    const s = this.on;
    if (!s) return;
    let x = s.x, y = s.y;
    this.drag(e, (dx, dy) => { x = s.x + dx; y = s.y + dy; placeBox(s.el, x, y, s.w); }, () => {
      if (this.on !== s || (x === s.x && y === s.y)) return;
      const r = s.el.getBoundingClientRect(), to = this.surface.placeAt(r.left + 4, r.top + 4), page = to?.page ?? s.page;
      if (to && page.id !== s.page.id) { x = to.x - 4 / this.surface.scale; y = to.y - 4 / this.surface.scale; }
      if (this.surface.endless) { this.put({ x, y }); return; }
      x = Math.max(0, Math.min(page.w - 60, x));
      // Words that would be beside the paper go to the next line instead.
      const over = x + s.w > page.w + 1;
      this.put({ page, x, ...(over && { w: Math.max(60, page.w - x - SIDE) }), y: Math.min(onLine(page, y), Math.max(0, page.h - 30)) });
    });
  }
  private widen(e: PointerEvent) {
    const s = this.on;
    if (!s) return;
    let { w } = s;
    this.drag(e, dx => { w = Math.max(60, Math.min(this.surface.endless ? WIDEST : s.page.w - s.x, s.w + dx)); placeBox(s.el, s.x, s.y, w); }, () => { if (this.on === s && w !== s.w) this.put({ w }); });
  }
  remove() {
    const s = this.on;
    if (!s) return;
    this.step();
    const { ink } = s;
    this.close();
    if (ink) this.doc.change([ink], []);
  }
  copy() {
    this.step();
    const ink = this.on?.ink;
    if (!ink) return;
    setClip([ink]); this.outside.note('Copied. Choose the lasso to paste it on a page.');
  }
  /** Puts a copy below the box, and goes on in the copy. */
  duplicate() {
    this.step();
    const s = this.on, ink = s?.ink;
    if (!s || !ink) return;
    const b = boxOf(ink), { endless } = this.surface, below = b.y + b.h + 8, y = below + b.h < s.page.h || s.page.grows || endless ? below : b.y + 14;
    const copy: BoxRec = { ...b, id: newId(), order: this.doc.nextOrder(), x: y === below ? b.x : Math.min(b.x + 14, s.page.w - 60), y: endless ? y : Math.min(onLine(s.page, y), s.page.h - 30) }, next = typedInk(copy);
    this.leave();
    this.doc.change([], [next]);
    this.open(next);
  }
}

/** Which of these a text was most likely made from: the one that differs least from it, and the latest of those. */
function closest(past: DocJson[], to: DocJson): DocJson | undefined {
  const want = wordsOf(to);
  let best: DocJson | undefined, least = Infinity;
  for (const doc of past) {
    const text = wordsOf(doc), most = Math.min(text.length, want.length);
    let a = 0, b = 0;
    while (a < most && text[a] === want[a]) a++;
    while (b < most - a && text[text.length - 1 - b] === want[want.length - 1 - b]) b++;
    const by = text.length + want.length - 2 * (a + b);
    if (by <= least) { least = by; best = doc; }
  }
  return best;
}
/** The change from `base` to `mine`, on top of what another device made of it. */
function merged(base: Ink, mine: Ink, theirs: Ink) {
  const b = boxOf(base), m = boxOf(mine), t = boxOf(theirs), of = (v: BoxRec) => ({ doc: v.doc, jots: [] });
  const moved = b.page !== m.page || b.x !== m.x || b.y !== m.y ? m : t, { doc } = mergePage(of(b), of(m), of(t));
  return typedInk({ ...t, page: moved.page, x: moved.x, y: moved.y, w: b.w !== m.w ? m.w : t.w, doc, text: wordsOf(doc) });
}
