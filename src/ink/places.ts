// Finds the places on a whiteboard: patches of writing with empty board around them. Nothing about them is saved, so that every
// device finds the same places in the same writing.
//
// The board is divided into squares, about 3 cm wide. Squares with something in them belong together when there are fewer than
// two empty ones between them. A few strokes with nothing around them are a stray mark. A very big place is divided at its
// widest gaps, so that its picture can still be read. While you write, only the squares under the new stroke are looked at.
//
// Places near each other are a group. Its name is a title on the board, or else the biggest headings in it.
import type { DocJson } from '../data/types';
import { linesOf, type Ink } from './ink';
import { isShape } from './shapes';
import { hits, join, type Box } from './stroke';

export interface Place {
  /** The oldest stroke in it, so that a place stays the same one while you write on. */
  id: string;
  box: Box; count: number;
  /** The order of its oldest stroke, which stays the same when it is moved. */
  first: number;
  /** When something was written in it last, and where. */
  last: number; at: Box;
  /** The highest typed heading in it, and how big its letters are. */
  name?: string; size?: number;
  /** The typed text in it. */
  texts?: string[];
  /** The name of its group, which is written here, and the typed text that it is in. */
  title?: string; titled?: string;
  /** Only a few strokes, with nothing near them. */
  stray: boolean;
}

export const SQUARE = 113;
const REACH = 2, FEW = 3, MOST = 216;      // squares that still count as next to it, strokes in a stray mark, and squares in a place: about six screens
const HALF = 2 ** 14, SPAN = 2 ** 15;      // every square has one number
const LONG = 6;                            // squares: a line longer than this that goes from one place to another is no part of either
const at = (v: number) => Math.max(-HALF, Math.min(HALF - 1, Math.floor(v / SQUARE)));
const key = (cx: number, cy: number) => (cx + HALF) * SPAN + cy + HALF;
const xOf = (k: number) => Math.floor(k / SPAN) - HALF, yOf = (k: number) => k % SPAN - HALF;

const HEAD = [64, 29, 24, 20, 17];         // how big the letters of headings are, by level: see text.css. Level 0 is the name of a group
const levelOf = (d: DocJson) => Number(d.attrs?.level ?? 1), sizeOf = (d: DocJson) => HEAD[Math.min(HEAD.length - 1, levelOf(d))];
/** About how wide typed text is. Its box is often much wider. Worked out from the words alone, so that every device gets the same. */
function wideOf(d: DocJson, wide: number, size = 16.5): number {
  if (d.type === 'doc' || /_?(list|item)$/i.test(d.type ?? '')) return Math.max(0, ...(d.content ?? []).map(c => wideOf(c, wide, size))) + (d.type === 'doc' ? 0 : 14);
  if (d.type !== 'paragraph' && d.type !== 'heading') return wide;
  return Math.min(wide, lettersIn(d) * (d.type === 'heading' ? sizeOf(d) : size) * 0.56 + 10);
}
/** Where something is seen: typed text ends where its words do. */
export function seenBox({ rec, box: b }: Ink): Box { return rec.typed ? { ...b, x1: Math.min(b.x1, b.x0 + Math.max(30, wideOf(rec.typed.doc, b.x1 - b.x0))) } : b; }

/** The squares that something is in: along its line, or all of a picture or typed text. */
function squaresOf(ink: Ink): number[] {
  const { rec } = ink, out: number[] = [];
  if (rec.src || rec.typed) {
    const b = seenBox(ink);
    for (let cx = at(b.x0); cx <= at(b.x1); cx++) for (let cy = at(b.y0); cy <= at(b.y1); cy++) out.push(key(cx, cy));
    return out;
  }
  let last = -1;
  const add = (x: number, y: number) => { const k = key(at(x), at(y)); if (k !== last) out.push(last = k); };
  const along = (ax: number, ay: number, bx: number, by: number) => { for (let n = Math.ceil(Math.hypot(bx - ax, by - ay) / (SQUARE / 2)), i = 1; i <= n; i++) add(ax + (bx - ax) * i / n, ay + (by - ay) * i / n); };
  if (isShape(rec)) for (const line of linesOf(rec)) line.forEach((p, i) => { if (i) along(line[i - 1].x, line[i - 1].y, p.x, p.y); else add(p.x, p.y); });
  else for (let p = rec.pts, i = 0; i < p.length; i += 3) if (i && Math.abs(p[i] - p[i - 3]) + Math.abs(p[i + 1] - p[i - 2]) > SQUARE / 2) along(p[i - 3], p[i - 2], p[i], p[i + 1]); else add(p[i], p[i + 1]);
  return out.length > 1 ? [...new Set(out)] : out;
}
/** A long line or arrow, which can go from one place to another without making them one. */
function connects({ rec, box: b }: Ink) {
  const far = Math.hypot(b.x1 - b.x0, b.y1 - b.y0);
  if (far < LONG * SQUARE || rec.src || rec.typed) return false;
  if (rec.shape) return rec.shape === 'line' || rec.shape === 'arrow';
  let long = 0;
  for (let p = rec.pts, i = 3; i < p.length; i += 3) long += Math.hypot(p[i] - p[i - 3], p[i + 1] - p[i - 2]);
  return long < far * 1.5;
}

const wordsIn = (d: DocJson): string => d.text ?? (d.type === 'math' ? String(d.attrs?.tex ?? '') : (d.content ?? []).map(wordsIn).join(''));
/** How many letters wide a line is. A formula has fewer letters than its source, and they are wider. */
const lettersIn = (d: DocJson): number => d.text?.length ?? (d.type === 'math' ? wordsIn(d).replace(/\\([a-z]+|.)/gi, 'x').replace(/[{}^_&\s]/g, '').length * 1.4 : (d.content ?? []).reduce((n, c) => n + lettersIn(c), 0));
/** The first heading in typed text, and how big it is: 1 is the biggest. */
export function headingOf(ink: Ink): { text: string; level: number; size: number } | null {
  let best: { text: string; level: number; size: number } | null = null;
  for (const d of ink.rec.typed?.doc.content ?? []) if (d.type === 'heading') {
    const text = wordsIn(d).trim(), level = levelOf(d);
    if (text && (!best || level < best.level)) best = { text, level, size: sizeOf(d) };
  }
  return best;
}

/** Whether typed text is the name of a group. */
export const isTitle = (ink: Ink) => headingOf(ink)?.level === 0;

interface Patch { squares: number[]; divided: boolean }
export class Places {
  /** How many strokes are in every square. */
  private squares = new Map<number, number>();
  private links = new Set<Ink>();
  private known: Place[] | null = null;

  /** Something new was written. */
  add(ink: Ink) { this.count(ink, 1); }
  drop(ink: Ink) { this.count(ink, -1); }
  clear() { this.squares.clear(); this.links.clear(); this.known = null; }
  /** Typed text changed. */
  changed() { this.known = null; }
  private count(ink: Ink, by: 1 | -1) {
    this.known = null;
    if (connects(ink)) { if (by > 0) this.links.add(ink); else this.links.delete(ink); ink.square = -1; return; }
    const all = squaresOf(ink), { squares } = this;
    ink.square = all[0];
    for (const k of all) { const n = (squares.get(k) ?? 0) + by; if (n > 0) squares.set(k, n); else squares.delete(k); }
  }

  /** The places, the one that was written in last first, and stray marks at the end. `inks` is everything that was added, and `typed` the typed text. */
  find(inks: readonly Ink[], all: readonly Ink[] = []): Place[] {
    if (this.known) return this.known;
    const typed = all.filter(i => !isTitle(i)), titles = typed.length < all.length ? all.filter(isTitle) : [];
    const text = typed.map(i => { const all = squaresOf(i); i.square = all[0]; return all; }), whole = text.length ? new Set([...this.squares.keys(), ...text.flat()]) : this.squares;
    const label = new Map<number, number>(), patches: Patch[] = [];
    for (const k of whole.keys()) {
      if (label.has(k)) continue;
      const mine = [k], n = patches.length;
      label.set(k, n);
      for (let i = 0; i < mine.length; i++) {
        for (let dx = -REACH; dx <= REACH; dx++) for (let dy = -REACH; dy <= REACH; dy++) {
          const o = mine[i] + dx * SPAN + dy;
          if (whole.has(o) && !label.has(o)) { label.set(o, n); mine.push(o); }
        }
      }
      patches.push({ squares: mine, divided: false });
    }
    // What lies inside a frame, or in the bend of another place, belongs to it.
    const spans = patches.map(p => spanOf(p.squares)), into = patches.map((_, i) => i);
    const top = (i: number): number => into[i] === i ? i : top(into[i]);
    if (patches.length < 600) spans.forEach((a, i) => { const j = spans.findIndex((b, k) => k !== i && top(k) !== i && a.x0 >= b.x0 && a.x1 <= b.x1 && a.y0 >= b.y0 && a.y1 <= b.y1); if (j >= 0) into[i] = top(j); });
    patches.forEach((p, i) => { const t = top(i); if (t !== i) { for (const k of p.squares) { label.set(k, t); patches[t].squares.push(k); } p.squares = []; } });
    for (let i = 0; i < patches.length; i++) {
      const cut = divide(patches[i].squares);
      if (!cut) continue;
      for (const k of cut[1]) label.set(k, patches.length);
      patches[i] = { squares: cut[0], divided: true }; patches.push({ squares: cut[1], divided: true });
      i--;   // both halves can still be too big
    }
    const made: (Place & { level: number; top: number } | undefined)[] = [];
    const put = (ink: Ink, n: number, more = true) => {
      const { id, order } = ink.rec, p = made[n], box = seenBox(ink), much = ink.rec.src && !ink.rec.typed ? FEW + 1 : 1;   // a picture is never a stray mark
      if (!p) { made[n] = { id, first: order, box: { ...box }, count: much, last: order, at: ink.box, stray: false, level: 9, top: 0 }; return; }
      p.count += much;
      if (more) p.box = join(p.box, box);
      if (order < p.first) { p.first = order; p.id = id; }
      if (order >= p.last) { p.last = order; p.at = ink.box; }
    };
    for (const ink of inks) if (ink.square !== undefined && ink.square >= 0) put(ink, label.get(ink.square)!);
    for (const ink of typed) {
      const n = label.get(ink.square!)!, head = headingOf(ink);
      put(ink, n);
      const p = made[n]!;
      (p.texts ??= []).push(ink.rec.id);
      if (head && (head.level < p.level || (head.level === p.level && ink.box.y0 < p.top))) { p.name = head.text; p.size = head.size; p.level = head.level; p.top = ink.box.y0; }
    }
    let next = patches.length;
    for (const ink of this.links) {
      const all = squaresOf(ink), near = (k: number) => { for (const d of [0, 1, 2]) for (let dx = -d; dx <= d; dx++) for (let dy = -d; dy <= d; dy++) { const n = label.get(k + dx * SPAN + dy); if (n !== undefined) return n; } return undefined; };
      const a = near(all[0]), b = near(all[all.length - 1]), n = a ?? b;
      if (n === undefined) put(ink, next++); else put(ink, n, a === b || a === undefined || b === undefined);
    }
    // The name of a group is big and wide. It doesn't make places grow together, and goes with the one that it is written at.
    for (const ink of titles) {
      const b = seenBox(ink), { text } = headingOf(ink)!;
      let n = -1, least = NEAR;
      made.forEach((p, i) => { const far = p && (p.count > FEW || p.texts) ? apart(p.box, b) : Infinity; if (far < least) { least = far; n = i; } });
      if (n < 0) n = next++;
      put(ink, n);
      const p = made[n]!;
      p.title = p.title ? `${p.title}, ${text}` : text; p.titled ??= ink.rec.id;
      (p.texts ??= []).push(ink.rec.id);
    }
    const out = made.flatMap((p, n): Place[] => p ? [{ id: p.id, box: p.box, count: p.count, first: p.first, last: p.last, at: p.at, ...(p.name && { name: p.name, size: p.size }), ...(p.texts && { texts: p.texts }), ...(p.title && { title: p.title, titled: p.titled }), stray: p.count <= FEW && !p.name && !p.title && !patches[n]?.divided && !typed.some(i => i.square !== undefined && label.get(i.square) === n) }] : []);
    return this.known = out.sort((a, b) => +a.stray - +b.stray || b.last - a.last);
  }
}

function spanOf(squares: number[]): Box {
  const b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (const k of squares) { const x = xOf(k), y = yOf(k); if (x < b.x0) b.x0 = x; if (x > b.x1) b.x1 = x; if (y < b.y0) b.y0 = y; if (y > b.y1) b.y1 = y; }
  return b;
}
/** Cuts a place that is too big in two, across its longer side, where the least is written. */
function divide(squares: number[]): [number[], number[]] | null {
  if (squares.length < 8) return null;
  const b = spanOf(squares), w = b.x1 - b.x0 + 1, h = b.y1 - b.y0 + 1;
  if (w * h <= MOST) return null;
  const across = w >= h, n = across ? w : h, from = across ? b.x0 : b.y0, full = new Array<number>(n).fill(0), of = across ? xOf : yOf;
  for (const k of squares) full[of(k) - from]++;
  let best = -1, least = Infinity;
  for (let i = Math.max(1, Math.floor(n * 0.2)); i < Math.min(n - 1, Math.ceil(n * 0.8)); i++) {
    const cost = (full[i - 1] + full[i]) * (0.6 + Math.abs(i / n - 0.5));   // rather near the middle
    if (cost < least) { least = cost; best = i; }
  }
  if (best < 0) return null;
  const left: number[] = [], right: number[] = [];
  for (const k of squares) (of(k) - from < best ? left : right).push(k);
  return left.length && right.length ? [left, right] : null;
}

/** A place with room around it, as a window on a typed page shows it: above it for the name of the board, and below it to write on. */
export const roomAround = (b: Box): Box => ({ x0: b.x0 - 24, y0: b.y0 - 44, x1: b.x1 + 24, y1: b.y1 + 60 });
/** How much of a place lies in an area. */
const shared = (a: Box, b: Box) => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
/** The place that most of this area belongs to. */
export function placeIn(places: Place[], area: Box): Place | null {
  let best: Place | null = null, most = 0;
  for (const p of places) { const n = shared(p.box, area); if (n > most) { most = n; best = p; } }
  return best;
}
/** The place that a window means: the one with the stroke it was made for, also when it was moved or became a part of another place. Or else what lies where it was. */
export function placeFor(places: Place[], inks: readonly Ink[], { place, area }: { place?: number; area?: Box }): Place | null {
  const same = place ? places.find(p => p.first === place) : undefined, ink = place && !same ? inks.find(i => i.rec.order === place) : undefined;
  return same ?? (ink && placeIn(places, ink.box)) ?? (area ? placeIn(places, area) : null);
}

/** The places in ink that isn't open on the screen. */
export function placesIn(inks: Ink[], typed: Ink[]): Place[] { const p = new Places(); for (const i of inks) p.add(i); return p.find(inks, typed); }
/** Group by group, in the order in which you would read them. */
export const readingOrder = (places: Place[]): Place[] => byRows(groupsOf(places)).flatMap(g => byRows(g.places));
/** Row by row, and in a row from left to right. */
export function byRows<T extends { box: Box }>(all: T[]): T[] {
  const rest = [...all].sort((a, b) => a.box.y0 - b.box.y0 || a.box.x0 - b.box.x0), out: T[] = [];
  while (rest.length) {
    const { y0, y1 } = rest[0].box, row = rest.filter(p => (p.box.y0 + Math.min(p.box.y1, p.box.y0 + (y1 - y0))) / 2 < y1);   // it begins beside the first one, not below it
    out.push(...row.sort((a, b) => a.box.x0 - b.box.x0));
    for (const p of row) rest.splice(rest.indexOf(p), 1);
  }
  return out;
}

/* ---------- groups ---------- */
/** Places near each other. The newest place is the first. */
export interface Group {
  id: string; box: Box; places: Place[]; last: number; count: number;
  name?: string; size?: number;
  /** The typed text that its name is in, when it was given one. */
  titled?: string;
}
const NEAR = 1200;         // about a screen and a half, at the size you write at
const apart = (a: Box, b: Box) => Math.hypot(Math.max(0, a.x0 - b.x1, b.x0 - a.x1), Math.max(0, a.y0 - b.y1, b.y0 - a.y1));
/** The groups of these places, the one that was written in last first. Two that lie in each other are one. */
export function groupsOf(places: Place[]): Group[] {
  let sets = places.map(p => ({ box: p.box, places: [p] }));
  for (const near of [NEAR, 0]) for (let n = -1; n !== sets.length;) {
    n = sets.length;
    const next: typeof sets = [];
    for (let s of sets) {
      for (let i = next.length - 1; i >= 0; i--) {
        const o = next[i];
        if (near ? o.places.some(p => s.places.some(q => apart(p.box, q.box) <= near)) : hits(o.box, s.box)) { s = { box: join(o.box, s.box), places: o.places.concat(s.places) }; next.splice(i, 1); }
      }
      next.push(s);
    }
    sets = next;
  }
  return sets.map(({ box, places: mine }): Group => {
    const all = mine.sort((a, b) => b.last - a.last), oldest = all.reduce((a, b) => b.first < a.first ? b : a), rows = byRows(all), own = rows.filter(p => p.title), size = own.length ? HEAD[0] : Math.max(0, ...all.map(p => p.size ?? 0));
    const name = own.length ? own.map(p => p.title).join(', ') : [...new Set(rows.filter(p => p.name && p.size === size).map(p => p.name))].join(', ');
    return { id: oldest.id, box, places: all, last: all[0].last, count: all.reduce((n, p) => n + p.count, 0), ...(name && { name, size }), ...(own.length && { titled: own[0].titled }) };
  }).sort((a, b) => b.last - a.last);
}
/** The group that a view is in: the one that most of the screen shows, or whose places are around it. */
export function groupAt(groups: Group[], seen: Box): Group | null {
  const x = (seen.x0 + seen.x1) / 2, y = (seen.y0 + seen.y1) / 2, mid = { x0: x, y0: y, x1: x, y1: y };
  let best: Group | null = null, most = 0;
  for (const g of groups) { const n = shared(g.box, seen); if (n > most) { most = n; best = g; } }
  return best ?? groups.find(g => hits(g.box, mid)) ?? null;
}

export interface Arranged { at: { x: number; y: number }[]; w: number; h: number }
/**
 * Puts boxes close together, for a map: long empty stretches between them get short, and what is left of, right of, above or below
 * something stays so. `sizes` are how big they are on the map, and `ratio` how much wider than high the map should be.
 */
export function arrange(boxes: Box[], sizes: { w: number; h: number }[], gap: number, ratio: number): Arranged {
  let best: Arranged | null = null;
  for (const lean of [1, 0.5, 2, 0.2, 5]) {
    // Two boxes are kept apart in the direction in which they are further apart.
    const after = (axis: 'x' | 'y') => boxes.map((b, i) => boxes.flatMap((a, j) => {
      if (i === j) return [];
      const right = b.x0 - a.x1, left = a.x0 - b.x1, under = b.y0 - a.y1, over = a.y0 - b.y1, across = Math.max(right, left) * lean >= Math.max(under, over);
      return (across ? axis === 'x' && right > left : axis === 'y' && under > over) ? [j] : [];
    }));
    const along = (axis: 'x' | 'y') => {
      const size = (i: number) => axis === 'x' ? sizes[i].w : sizes[i].h, before = after(axis), next: number[][] = boxes.map(() => []), from: number[] = [], room: number[] = [];
      before.forEach((l, i) => l.forEach(j => next[j].push(i)));
      const first = (i: number): number => { if (from[i] === undefined) { from[i] = 0; from[i] = Math.max(0, ...before[i].map(j => first(j) + size(j) + gap)); } return from[i]; };
      const rest = (i: number): number => { if (room[i] === undefined) { room[i] = 0; room[i] = size(i) + Math.max(0, ...next[i].map(j => gap + rest(j))); } return room[i]; };
      const long = Math.max(...boxes.map((_, i) => first(i) + rest(i)));
      return { long, at: boxes.map((_, i) => (first(i) + long - rest(i)) / 2) };   // in the middle of where it can be
    };
    const x = along('x'), y = along('y'), made = { w: x.long, h: y.long, at: x.at.map((v, i) => ({ x: v, y: y.at[i] })) }, worth = (m: { w: number; h: number }) => Math.max(m.w / ratio, m.h);
    if (!best || worth(made) < worth(best) * 0.98) best = made;
  }
  return best!;
}

/** All places together, without stray marks when there is anything else. */
export function wholeOf(places: Place[]): Box | null {
  const real = places.filter(p => !p.stray), all = real.length ? real : places;
  return all.length ? all.map(p => p.box).reduce(join) : null;
}

/** Something to go to: a place, or a group of them. */
interface Goal { box: Box; name?: string }
export interface Arrow<T extends Goal> { to: T; x: number; y: number; turn: number; screens: number }
export const screensOf = (n: number) => n < 1 ? '' : `${n} screen${n === 1 ? '' : 's'}`;
/** About how wide the arrow to it is on the screen, with its name and how far it is: see `.way` in ui/board.css. */
const wayWide = (p: Goal, screens: number) => { const n = (p.name?.length ?? 0) * 8.5 + (screens ? screensOf(screens).length * 7.5 + 8 : 0); return n ? Math.min(240, 56 + n) : 44; };
/** Where to show arrows to what is off the screen, which way they point, and how many screens away it is. Only the nearest, never two in the same direction, and none over another. */
export function arrows<T extends Goal>(goals: T[], seen: Box, s: number, inset: { x: number; top: number; bottom: number }, most = 4): Arrow<T>[] {
  const mx = (seen.x0 + seen.x1) / 2, my = (seen.y0 + seen.y1) / 2, w = (seen.x1 - seen.x0) * s, h = (seen.y1 - seen.y0) * s;
  const all = goals.map(to => {
    const { box: b } = to, dx = Math.max(b.x0 - mx, 0, mx - b.x1), dy = Math.max(b.y0 - my, 0, my - b.y1), cx = (b.x0 + b.x1) / 2 - mx, cy = (b.y0 + b.y1) / 2 - my;
    const screens = Math.round(Math.hypot(Math.max(0, dx * s / w - 0.5), Math.max(0, dy * s / h - 0.5)));
    return { to, far: Math.hypot(dx, dy), turn: Math.atan2(cy, cx), screens };
  }).sort((a, b) => a.far - b.far), out: Arrow<T>[] = [];
  for (const { to, turn, screens } of all) {
    if (out.length === most) break;
    if (out.some(o => Math.abs(Math.atan2(Math.sin(o.turn - turn), Math.cos(o.turn - turn))) < 0.45)) continue;
    const c = Math.cos(turn), n = Math.sin(turn), kx = (w / 2 - inset.x) / Math.max(1e-6, Math.abs(c)), ky = (h / 2 - (n < 0 ? inset.top : inset.bottom)) / Math.max(1e-6, Math.abs(n)), k = Math.min(kx, ky);
    const wide = wayWide(to, screens), x = Math.max(10 + wide / 2, Math.min(w - 10 - wide / 2, w / 2 + c * k)), y = h / 2 + n * k;
    if (out.some(o => Math.abs(o.x - x) < (wayWide(o.to, o.screens) + wide) / 2 + 8 && Math.abs(o.y - y) < 52)) continue;
    out.push({ to, x, y, turn, screens });
  }
  return out;
}
