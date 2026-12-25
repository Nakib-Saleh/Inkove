// A drawing that an AI writes into a notebook file, as SVG, made into ink on the page. Lines, boxes, polygons, circles and
// ovals become neat shapes that the owner can reshape, paths and polylines become pen strokes, and text becomes typed text.
// Only what draws is read: nothing is fetched, run or linked. AGENTS.md (guide.ts) shows the AI how to write it.
import type { Pen, Shape } from '../data/types';

/** The ink an AI draws with unless it says otherwise: a colour that none of the owner's pens start with, so its marks stand out. */
export const AI_INK = '#c026d3';
const PEN_SIZE = 1.8, MARKER_SIZE = 17, MARKER = '#ffe66b';
const PEN_RANGE: [number, number] = [0.5, 9], MARKER_RANGE: [number, number] = [4, 60];
/** More than an AI needs for any sketch: past this, the rest is left out, so that a broken file can't slow the page down. */
const MOST_STROKES = 600, MOST_POINTS = 60_000, MOST_LABELS = 120, MOST_TEXT = 2_000_000;
/** The longest piece of a pen stroke between two points, in page units: the line is drawn as a smooth curve through them. */
const STEP = 3;

export interface Point { x: number; y: number }
/** One stroke in page units, before it gets an id, a page and an order. */
export interface Drawn { pen: Pen; color: string; size: number; pts: Float32Array; shape?: Shape; fill?: string }
/** Typed text: where its line starts, at the height of its baseline, and which way it runs from there. */
export interface Label { x: number; y: number; text: string; anchor: 'start' | 'middle' | 'end' }
/** Where the drawing goes: its point (`vx`, `vy`) at (`x`, `y`) on the page, and `k` page units for each of its units. */
export interface Place { x: number; y: number; k: number; vx: number; vy: number }

/* ---------- reading SVG ---------- */
const NUMBER = /[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi;
const numbers = (s: string | undefined) => [...(s ?? '').matchAll(NUMBER)].map(m => Number(m[0]));
const num = (s: string | undefined, or = NaN) => { const v = s === undefined ? NaN : parseFloat(s); return Number.isFinite(v) ? v : or; };
function attrsOf(s: string) {
  const out: Record<string, string> = {};
  for (const m of s.matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) out[m[1].toLowerCase()] = m[2] ?? m[3];
  for (const part of (out.style ?? '').split(';')) { const at = part.indexOf(':'); if (at > 0) out[part.slice(0, at).trim().toLowerCase()] = part.slice(at + 1).trim(); }
  return out;
}
const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const decode = (s: string) => s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (all, e: string) => {
  if (e[0] !== '#') return ENTITIES[e.toLowerCase()] ?? all;
  const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1));
  return code > 0 && code < 0x110000 ? String.fromCodePoint(code) : all;
});

/** The part of the drawing's own plane that it shows: its viewBox, or else its width and height. */
export function frameOf(svg: string): { vx: number; vy: number; vw: number; vh: number } | null {
  const tag = /<svg\b((?:[^<>"']|"[^"<]*"|'[^'<]*')*)>/i.exec(svg);
  if (!tag) return null;
  const a = attrsOf(tag[1]), box = numbers(a.viewbox);
  if (box.length === 4 && box[2] > 0 && box[3] > 0) return { vx: box[0], vy: box[1], vw: box[2], vh: box[3] };
  const size = (v: string | undefined) => v && !v.trim().endsWith('%') ? num(v) : NaN, w = size(a.width), h = size(a.height);
  return w > 0 && h > 0 ? { vx: 0, vy: 0, vw: w, vh: h } : null;
}

/* ---------- colours ---------- */
// Names an AI may use, as the colours of Inkove's own pens where it has one.
const NAMED: Record<string, string> = {
  black: '#1f1f1f', gray: '#6b7280', grey: '#6b7280', red: '#d92d20', darkred: '#991b1b', crimson: '#be123c', orange: '#ea580c',
  gold: '#ca8a04', yellow: '#ffe66b', green: '#15803d', darkgreen: '#166534', lime: '#65a30d', teal: '#0f766e', cyan: '#0891b2',
  blue: '#2563eb', darkblue: '#1f3a8a', navy: '#1f3a8a', purple: '#7c3aed', violet: '#7c3aed', magenta: AI_INK, fuchsia: AI_INK,
  pink: '#db2777', brown: '#92400e', white: '#ffffff',
};
const hex2 = (n: number) => Math.round(Math.max(0, Math.min(255, n))).toString(16).padStart(2, '0');
/** A colour as `#rrggbb`; null for none, and undefined when it is not one this knows. */
export function colorOf(v: string | undefined): string | null | undefined {
  const s = v?.trim().toLowerCase();
  if (!s) return undefined;
  if (s === 'none' || s === 'transparent') return null;
  if (NAMED[s]) return NAMED[s];
  const h = /^#([0-9a-f]{3,8})$/.exec(s)?.[1];
  if (h && (h.length === 3 || h.length === 4)) return `#${h[0]}${h[0]}${h[1]}${h[1]}${h[2]}${h[2]}`;
  if (h && (h.length === 6 || h.length === 8)) return `#${h.slice(0, 6)}`;
  const rgb = /^rgba?\(([^)]*)\)$/.exec(s);
  if (rgb) {
    const parts = rgb[1].split(/[\s,/]+/).filter(Boolean).slice(0, 3).map(p => p.endsWith('%') ? parseFloat(p) * 2.55 : parseFloat(p));
    if (parts.length === 3 && parts.every(Number.isFinite)) return `#${parts.map(hex2).join('')}`;
  }
  return undefined;
}
const channels = (c: string) => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));
/** Nearly white: it would only cover what is under it. */
const pale = (c: string) => channels(c).every(v => v > 0xe0);
/** Highlighter is pale, and multiplied with the paper: a dark colour is made light first. */
function markerColor(c: string | undefined) {
  if (!c) return MARKER;
  const ch = channels(c), light = ch[0] * 0.3 + ch[1] * 0.59 + ch[2] * 0.11;
  return light >= 170 ? c : `#${ch.map(v => hex2(v + (255 - v) * 0.65)).join('')}`;
}

/* ---------- where things go ---------- */
type M = [number, number, number, number, number, number];
const mul = (m: M, n: M): M => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
const at = (m: M, x: number, y: number): Point => ({ x: m[0] * x + m[2] * y + m[4], y: m[1] * x + m[3] * y + m[5] });
/** How much longer lines get. */
const scaleOf = (m: M) => Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) || 1;
function transformOf(s: string): M {
  let m: M = [1, 0, 0, 1, 0, 0];
  for (const t of s.matchAll(/(matrix|translate|scale|rotate|skewx|skewy)\s*\(([^)]*)\)/gi)) {
    const v = numbers(t[2]), rad = (v[0] ?? 0) * Math.PI / 180;
    let n: M | null = null;
    switch (t[1].toLowerCase()) {
      case 'matrix': if (v.length >= 6) n = [v[0], v[1], v[2], v[3], v[4], v[5]]; break;
      case 'translate': n = [1, 0, 0, 1, v[0] ?? 0, v[1] ?? 0]; break;
      case 'scale': n = [v[0] ?? 1, 0, 0, v[1] ?? v[0] ?? 1, 0, 0]; break;
      case 'rotate': {
        const c = Math.cos(rad), s = Math.sin(rad), x = v[1] ?? 0, y = v[2] ?? 0;
        n = mul(mul([1, 0, 0, 1, x, y], [c, s, -s, c, 0, 0]), [1, 0, 0, 1, -x, -y]);
        break;
      }
      case 'skewx': n = [1, 0, Math.tan(rad), 1, 0, 0]; break;
      case 'skewy': n = [1, Math.tan(rad), 0, 1, 0, 0]; break;
    }
    if (n && n.every(Number.isFinite)) m = mul(m, n);
  }
  return m;
}

/* ---------- paths ---------- */
interface Sub { pts: Point[]; closed: boolean; straight: boolean }
const far = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y);
/** How many pieces a curve of about this length is drawn with, `k` page units to one of its units. */
const piecesFor = (length: number, k: number, most = 64) => Math.max(4, Math.min(most, Math.ceil(length * k / STEP)));

function arc(from: Point, rx: number, ry: number, turn: number, large: boolean, sweep: boolean, to: Point, k: number): Point[] {
  // As SVG says to: from the two ends to the centre and angles of the oval (SVG 1.1, F.6.5).
  if (from.x === to.x && from.y === to.y) return [];
  rx = Math.abs(rx); ry = Math.abs(ry);
  if (!rx || !ry) return [to];
  const cos = Math.cos(turn * Math.PI / 180), sin = Math.sin(turn * Math.PI / 180), dx = (from.x - to.x) / 2, dy = (from.y - to.y) / 2;
  const x1 = cos * dx + sin * dy, y1 = -sin * dx + cos * dy, grow = x1 * x1 / (rx * rx) + y1 * y1 / (ry * ry);
  if (grow > 1) { rx *= Math.sqrt(grow); ry *= Math.sqrt(grow); }
  const top = rx * rx * ry * ry - rx * rx * y1 * y1 - ry * ry * x1 * x1, bottom = rx * rx * y1 * y1 + ry * ry * x1 * x1;
  const c = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, top / (bottom || 1))), cx1 = c * rx * y1 / ry, cy1 = -c * ry * x1 / rx;
  const cx = cos * cx1 - sin * cy1 + (from.x + to.x) / 2, cy = sin * cx1 + cos * cy1 + (from.y + to.y) / 2;
  const angle = (ux: number, uy: number, vx: number, vy: number) => Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
  const start = angle(1, 0, (x1 - cx1) / rx, (y1 - cy1) / ry);
  let sweepAngle = angle((x1 - cx1) / rx, (y1 - cy1) / ry, (-x1 - cx1) / rx, (-y1 - cy1) / ry);
  if (!sweep && sweepAngle > 0) sweepAngle -= Math.PI * 2; else if (sweep && sweepAngle < 0) sweepAngle += Math.PI * 2;
  const n = piecesFor(Math.abs(sweepAngle) * Math.max(rx, ry), k, 96), out: Point[] = [];
  for (let i = 1; i <= n; i++) {
    const t = start + sweepAngle * i / n, x = rx * Math.cos(t), y = ry * Math.sin(t);
    out.push({ x: cos * x - sin * y + cx, y: sin * x + cos * y + cy });
  }
  out[out.length - 1] = to;
  return out;
}

/** The lines of a path's `d`, with its curves as points close together. `k`: page units to one unit of the path. */
export function pathOf(d: string, k = 1): Sub[] {
  const subs: Sub[] = [], NUM = /[\s,]*([-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?)/y, FLAG = /[\s,]*([01])/y;
  let i = 0, command = '', cur: Sub | null = null, p: Point = { x: 0, y: 0 }, start = p, control: Point | null = null, quad: Point | null = null, total = 0;
  const read = (): number | null => { NUM.lastIndex = i; const m = NUM.exec(d); if (!m) return null; i = NUM.lastIndex; return Number(m[1]); };
  const flag = (): boolean | null => { FLAG.lastIndex = i; const m = FLAG.exec(d); if (!m) return null; i = FLAG.lastIndex; return m[1] === '1'; };
  const many = (n: number) => { const out: number[] = []; for (let j = 0; j < n; j++) { const v = read(); if (v === null) return null; out.push(v); } return out; };
  const go = (pts: Point[], straight: boolean) => {
    if (!cur) { cur = { pts: [p], closed: false, straight: true }; subs.push(cur); }
    cur.pts.push(...pts); if (!straight) cur.straight = false;
    p = pts[pts.length - 1] ?? p; total += pts.length;
  };
  const curve = (c1: Point, c2: Point, to: Point) => {
    const n = piecesFor(far(p, c1) + far(c1, c2) + far(c2, to), k), from = p, out: Point[] = [];
    for (let j = 1; j <= n; j++) {
      const t = j / n, u = 1 - t, a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, e = t * t * t;
      out.push({ x: a * from.x + b * c1.x + c * c2.x + e * to.x, y: a * from.y + b * c1.y + c * c2.y + e * to.y });
    }
    go(out, false);
  };
  const bend = (c: Point, to: Point) => {
    const n = piecesFor(far(p, c) + far(c, to), k), from = p, out: Point[] = [];
    for (let j = 1; j <= n; j++) { const t = j / n, u = 1 - t; out.push({ x: u * u * from.x + 2 * u * t * c.x + t * t * to.x, y: u * u * from.y + 2 * u * t * c.y + t * t * to.y }); }
    go(out, false);
  };
  while (i < d.length && total <= MOST_POINTS) {   // past that, it couldn't be drawn anyway
    while (i < d.length && /[\s,]/.test(d[i])) i++;
    if (i >= d.length) break;
    const c = d[i];
    if (/[a-z]/i.test(c)) { command = c; i++; }
    else if (!command || command === 'Z' || command === 'z') break;   // numbers without a command: the rest is broken
    else if (command === 'M') command = 'L'; else if (command === 'm') command = 'l';   // more pairs after a move are lines
    const rel = command === command.toLowerCase() && command !== 'z', ox = rel ? p.x : 0, oy = rel ? p.y : 0;
    const upper = command.toUpperCase();
    let keep = false;   // whether this command leaves a control point for the next
    if (upper === 'Z') {
      if (cur) { if (far(p, start) > 1e-9) go([start], true); (cur as Sub).closed = true; }
      p = start; cur = null;
    } else if (upper === 'M') {
      const v = many(2); if (!v) break;
      p = start = { x: ox + v[0], y: oy + v[1] }; cur = null;
    } else if (upper === 'L') { const v = many(2); if (!v) break; go([{ x: ox + v[0], y: oy + v[1] }], true); }
    else if (upper === 'H') { const v = many(1); if (!v) break; go([{ x: ox + v[0], y: p.y }], true); }
    else if (upper === 'V') { const v = many(1); if (!v) break; go([{ x: p.x, y: oy + v[0] }], true); }
    else if (upper === 'C' || upper === 'S') {
      const v = many(upper === 'C' ? 6 : 4); if (!v) break;
      const c1: Point = upper === 'C' ? { x: ox + v[0], y: oy + v[1] } : control ? { x: 2 * p.x - control.x, y: 2 * p.y - control.y } : p;
      const rest = upper === 'C' ? v.slice(2) : v, c2: Point = { x: ox + rest[0], y: oy + rest[1] }, to: Point = { x: ox + rest[2], y: oy + rest[3] };
      curve(c1, c2, to); control = c2; keep = true;
    } else if (upper === 'Q' || upper === 'T') {
      const v = many(upper === 'Q' ? 4 : 2); if (!v) break;
      const c: Point = upper === 'Q' ? { x: ox + v[0], y: oy + v[1] } : quad ? { x: 2 * p.x - quad.x, y: 2 * p.y - quad.y } : p;
      const to: Point = upper === 'Q' ? { x: ox + v[2], y: oy + v[3] } : { x: ox + v[0], y: oy + v[1] };
      bend(c, to); quad = c; keep = true;
    } else if (upper === 'A') {
      const r = many(3), large = r && flag(), sweep = large !== null && r ? flag() : null, end = sweep !== null ? many(2) : null;
      if (!r || large === null || sweep === null || !end) break;
      const to = { x: ox + end[0], y: oy + end[1] }, pts = arc(p, r[0], r[1], r[2], large, sweep, to, k);
      if (pts.length) go(pts, false);
    } else break;   // a command SVG doesn't have
    if (!keep) { control = null; quad = null; }
    else if (upper === 'C' || upper === 'S') quad = null; else control = null;
  }
  return subs.filter(s => s.pts.length > 1);
}

/* ---------- the drawing ---------- */
interface Look { stroke?: string | null; width?: number; fill?: string | null; tint?: boolean; see?: boolean; anchor?: Label['anchor']; m: M }
/** What holds no ink: its insides are left out. */
const UNSEEN = new Set(['defs', 'marker', 'clippath', 'mask', 'pattern', 'symbol', 'style', 'script', 'title', 'desc', 'metadata', 'foreignobject', 'lineargradient', 'radialgradient', 'filter', 'image', 'use']);
// A tag never reaches past the next `<`, and a comment that never ends takes the rest: a broken drawing is read as quickly as a good one.
const TOKEN = /<!--[\s\S]*?(?:-->|$)|<!\[CDATA\[([\s\S]*?)(?:\]\]>|$)|<([/?!]?)([a-zA-Z][\w:.-]*)((?:[^<>"']|"[^"<]*"|'[^'<]*')*?)(\/?)>|([^<]+)/g;

/** The ink and typed text of a drawing, on a page this big. Everything stays on the page. */
export function drawSvg(svg: string, place: Place, page: { w: number; h: number }): { strokes: Drawn[]; labels: Label[] } {
  const strokes: Drawn[] = [], labels: Label[] = [];
  if (svg.length > MOST_TEXT) return { strokes, labels };
  let points = 0, hidden = 0, text: { look: Look; from: Point; words: string[]; depth: number } | null = null;
  const stack: Look[] = [{ m: [place.k, 0, 0, place.k, place.x - place.vx * place.k, place.y - place.vy * place.k] }];
  const onPage = (q: Point): Point => ({ x: Math.max(0, Math.min(page.w, q.x)), y: Math.max(0, Math.min(page.h, q.y)) });

  const lookOf = (a: Record<string, string>, up: Look): Look => {
    const out: Look = { ...up, m: a.transform ? mul(up.m, transformOf(a.transform)) : up.m };
    if (a.stroke !== undefined) out.stroke = colorOf(a.stroke);
    const width = num(a['stroke-width']);
    if (width >= 0) out.width = width;
    if (a.fill !== undefined) out.fill = colorOf(a.fill);
    if (Math.min(num(a['stroke-opacity'], 1), num(a.opacity, 1)) < 0.99) out.see = true;
    if (num(a['fill-opacity'], 1) < 0.99) out.tint = true;
    const anchor = a['text-anchor']?.trim().toLowerCase();
    if (anchor === 'start' || anchor === 'middle' || anchor === 'end') out.anchor = anchor;
    return out;
  };
  /** The pen, colour and width a look draws with, or null when it draws no line. */
  const penOf = (look: Look) => {
    if (look.stroke === null) return null;
    const see = !!look.see, [least, most] = see ? MARKER_RANGE : PEN_RANGE;
    const size = look.width === undefined ? (see ? MARKER_SIZE : PEN_SIZE) : Math.max(least, Math.min(most, look.width * scaleOf(look.m)));
    const color = see ? markerColor(look.stroke) : look.stroke && !pale(look.stroke) ? look.stroke : AI_INK;
    return { pen: (see ? 'marker' : 'ball') as Pen, color, size: Math.round(size * 100) / 100 };
  };
  const room = (n: number) => strokes.length < MOST_STROKES && points + n <= MOST_POINTS;
  const add = (s: Drawn) => { if (!room(s.pts.length / 3)) return; strokes.push(s); points += s.pts.length / 3; };
  const pack = (pts: Point[], w: number) => Float32Array.from(pts.flatMap(q => [Math.round(q.x * 100) / 100, Math.round(q.y * 100) / 100, w]));
  const neat = (look: Look, shape: Shape, corners: Point[], closed: boolean) => {
    let pen = penOf(look);
    const fill = closed && look.fill ? look.fill : null;
    if (!pen && !fill) return;
    // Filled with no line around: the line is drawn in the colour it is filled with, as thin as a pen goes.
    if (!pen) pen = { pen: 'ball', color: pale(fill!) ? AI_INK : fill!, size: PEN_RANGE[0] };
    add({ ...pen, shape, pts: pack(corners.map(q => onPage(at(look.m, q.x, q.y))), pen.size), ...(fill && { fill: look.tint || pale(fill) ? 'tint' : fill }) });
  };
  const line = (look: Look, a: Point, b: Point, ends: { start: boolean; end: boolean }) => {
    if (far(a, b) < 1e-9) return;
    if (ends.end || !ends.start) neat(look, ends.end ? 'arrow' : 'line', [a, b], false);
    if (ends.start) neat(look, 'arrow', [b, a], false);
  };
  /** A pen stroke along points of the drawing, with an arrowhead at either end if asked for. */
  const freehand = (look: Look, raw: Point[], ends: { start: boolean; end: boolean }) => {
    const pen = penOf(look);
    if (!pen) return;
    const pts: Point[] = [];
    for (const q of raw.map(r => onPage(at(look.m, r.x, r.y)))) {
      const last = pts[pts.length - 1];
      if (last && far(last, q) < 0.05) continue;
      if (last) { const n = Math.ceil(far(last, q) / STEP); for (let j = 1; j < n; j++) pts.push({ x: last.x + (q.x - last.x) * j / n, y: last.y + (q.y - last.y) * j / n }); }
      pts.push(q);
    }
    if (pts.length < 2) return;
    add({ ...pen, pts: pack(pts, pen.size) });
    // An arrowhead: a short arrow along the stroke's last stretch, as long as the head of one drawn in Inkove.
    const head = (tip: Point, back: Point[]) => {
      const from = back.find(q => far(q, tip) >= 9 + pen.size * 3) ?? back[back.length - 1];
      if (from && far(from, tip) > 0.5) add({ ...pen, shape: 'arrow', pts: pack([from, tip], pen.size) });
    };
    if (ends.end) head(pts[pts.length - 1], pts.slice(0, -1).reverse());
    if (ends.start) head(pts[0], pts.slice(1));
  };
  const pointsOf = (s: string | undefined): Point[] => { const v = numbers(s), out: Point[] = []; for (let j = 0; j + 1 < v.length; j += 2) out.push({ x: v[j], y: v[j + 1] }); return out; };

  const draw = (name: string, a: Record<string, string>, look: Look) => {
    const ends = { start: !!a['marker-start'] && a['marker-start'] !== 'none', end: !!a['marker-end'] && a['marker-end'] !== 'none' };
    const n = (key: string) => num(a[key], 0);
    switch (name) {
      case 'line': line(look, { x: n('x1'), y: n('y1') }, { x: n('x2'), y: n('y2') }, ends); break;
      case 'polyline': case 'polygon': {
        const pts = pointsOf(a.points);
        if (name === 'polygon' && pts.length >= 3) neat(look, 'polygon', pts, true);
        else if (pts.length === 2) line(look, pts[0], pts[1], ends);
        else if (pts.length > 2) freehand(look, pts, ends);
        break;
      }
      case 'rect': {
        const x = n('x'), y = n('y'), w = n('width'), h = n('height');
        if (w > 0 && h > 0) neat(look, 'polygon', [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }], true);
        break;
      }
      case 'circle': case 'ellipse': {
        const cx = n('cx'), cy = n('cy'), rx = name === 'circle' ? n('r') : n('rx'), ry = name === 'circle' ? n('r') : n('ry');
        if (rx > 0 && ry > 0) neat(look, 'ellipse', [{ x: cx - rx, y: cy - ry }, { x: cx + rx, y: cy - ry }, { x: cx + rx, y: cy + ry }, { x: cx - rx, y: cy + ry }], true);
        break;
      }
      case 'path': {
        const subs = pathOf(a.d ?? '', scaleOf(look.m));
        subs.forEach((s, j) => {
          const mine = { start: ends.start && j === 0, end: ends.end && j === subs.length - 1 };
          const corners = s.closed ? s.pts.slice(0, -1) : s.pts;
          if (s.straight && s.closed && corners.length >= 3) neat(look, 'polygon', corners, true);
          else if (s.straight && corners.length === 2) line(look, corners[0], corners[1], mine);
          // A filled shape with curved sides: a polygon with many corners, so that it can be filled.
          else if (s.closed && look.fill && corners.length >= 3) neat(look, 'polygon', corners, true);
          else freehand(look, s.pts, mine);
        });
        break;
      }
    }
  };

  for (const t of svg.matchAll(TOKEN)) {
    if (strokes.length >= MOST_STROKES || points >= MOST_POINTS) break;   // the rest is left out
    const [, cdata, mark, rawName, rawAttrs, selfClosing, chars] = t;
    if (chars !== undefined || cdata !== undefined) { if (text && !hidden) text.words.push(cdata ?? decode(chars!)); continue; }
    if (!rawName || mark === '?' || mark === '!') continue;   // a comment, or a line about the file itself
    const name = rawName.toLowerCase().replace(/^svg:/, '');
    if (mark === '/') {
      if (hidden) { hidden--; continue; }
      if (text && stack.length - 1 === text.depth) {
        const words = text.words.join('').replace(/\s+/g, ' ').trim();
        if (words && labels.length < MOST_LABELS) { const q = onPage(text.from); labels.push({ x: q.x, y: q.y, text: words.slice(0, 500), anchor: text.look.anchor ?? 'start' }); }
        text = null;
      }
      if (stack.length > 1) stack.pop();
      continue;
    }
    if (hidden || UNSEEN.has(name)) { if (!selfClosing) hidden++; continue; }
    const a = attrsOf(rawAttrs), look = lookOf(a, stack[stack.length - 1]);
    if (name === 'text' && !text) {
      const from = at(look.m, numbers(a.x)[0] ?? 0, numbers(a.y)[0] ?? 0);
      if (!selfClosing) text = { look, from, words: [], depth: stack.length };
    } else if (!text) draw(name, a, look);
    if (!selfClosing) stack.push(look);
  }
  return { strokes, labels };
}
