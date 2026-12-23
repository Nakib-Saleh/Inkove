// Combines two versions of a typed page that were changed apart from each other, so that nothing
// written on either is lost.
//
// It is a three-way merge: `base` is the last version both devices had. What only one side changed
// is taken from that side. Where both changed the same paragraph, the letters are merged; where they
// still clash, both versions are kept, one after the other. Handwriting is merged stroke by stroke.
import type { Node } from 'prosemirror-model';
import type { DocJson, Jot, StrokeRec } from '../data/types';
import { schema } from '../text/schema';

export interface PageVersion { doc: DocJson; jots: Jot[] }

/* ---------- comparing ---------- */
const round = (_: string, v: unknown) => ArrayBuffer.isView(v) ? Array.from(v as Float32Array, n => Math.round(n * 100) / 100) : Array.isArray(v) && v.length > 2 && typeof v[0] === 'number' ? v.map(n => typeof n === 'number' ? Math.round(n * 100) / 100 : n) : v;
const keys = new WeakMap<object, string>();
/** The same text for the same content, however the numbers are held. */
export function keyOf(v: object): string {
  let k = keys.get(v);
  if (k === undefined) keys.set(v, k = JSON.stringify(v, round));
  return k;
}

/** Pairs of positions that are the same in both lists, in order: the longest such list. */
export function common<T>(a: T[], b: T[], key: (t: T) => string): [number, number][] {
  let start = 0, endA = a.length, endB = b.length;
  while (start < endA && start < endB && key(a[start]) === key(b[start])) start++;
  while (endA > start && endB > start && key(a[endA - 1]) === key(b[endB - 1])) { endA--; endB--; }
  const out: [number, number][] = [];
  for (let i = 0; i < start; i++) out.push([i, i]);
  const n = endA - start, m = endB - start;
  if (n && m) {
    if (n * m > 4_000_000) {   // far too different to compare closely: only the ends are the same
      // nothing in the middle is paired
    } else {
      const ka = a.slice(start, endA).map(key), kb = b.slice(start, endB).map(key);
      const table = new Uint32Array((n + 1) * (m + 1)), at = (i: number, j: number) => i * (m + 1) + j;
      for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--)
        table[at(i, j)] = ka[i] === kb[j] ? table[at(i + 1, j + 1)] + 1 : Math.max(table[at(i + 1, j)], table[at(i, j + 1)]);
      for (let i = 0, j = 0; i < n && j < m;) {
        if (ka[i] === kb[j]) { out.push([start + i, start + j]); i++; j++; }
        else if (table[at(i + 1, j)] >= table[at(i, j + 1)]) i++; else j++;
      }
    }
  }
  for (let i = 0; i < a.length - endA; i++) out.push([endA + i, endB + i]);
  return out;
}

export type Part<T> = { same: T[] } | { clash: { base: T[]; a: T[]; b: T[] } };
/** Splits three lists into the parts that agree and the parts that both sides changed. */
export function diff3<T>(base: T[], a: T[], b: T[], key: (t: T) => string): Part<T>[] {
  const toA = new Map(common(base, a, key)), toB = new Map(common(base, b, key)), out: Part<T>[] = [];
  const same = (x: T[], y: T[]) => x.length === y.length && x.every((t, i) => key(t) === key(y[i]));
  const push = (o: T[], x: T[], y: T[]) => {
    if (same(x, o)) { if (y.length) out.push({ same: y }); }
    else if (same(y, o) || same(x, y)) { if (x.length) out.push({ same: x }); }
    else out.push({ clash: { base: o, a: x, b: y } });
  };
  let o0 = 0, a0 = 0, b0 = 0;
  for (let o = 0; o < base.length; o++) {
    const ai = toA.get(o), bi = toB.get(o);
    if (ai === undefined || bi === undefined || ai < a0 || bi < b0) continue;
    push(base.slice(o0, o), a.slice(a0, ai), b.slice(b0, bi));
    out.push({ same: [a[ai]] });
    o0 = o + 1; a0 = ai + 1; b0 = bi + 1;
  }
  push(base.slice(o0), a.slice(a0), b.slice(b0));
  return out;
}

/* ---------- handwriting: a set of strokes ---------- */
type Plain = { id: string } & object;
/** Merges two changed sets of things with ids. What one side removed goes, unless the other side changed it. */
export function mergeById<T extends Plain>(base: T[], a: T[], b: T[], both: (o: T | undefined, x: T, y: T) => T = (_, x) => x): T[] {
  const o = new Map(base.map(t => [t.id, t])), y = new Map(b.map(t => [t.id, t])), out: T[] = [];
  for (const x of a) {
    const was = o.get(x.id), theirs = y.get(x.id);
    if (theirs) out.push(keyOf(x) === keyOf(theirs) ? x : was && keyOf(x) === keyOf(was) ? theirs : was && keyOf(theirs) === keyOf(was) ? x : both(was, x, theirs));
    else if (!was || keyOf(was) !== keyOf(x)) out.push(x);   // new here, or removed there but changed here
  }
  const mine = new Set(a.map(t => t.id));
  for (const t of b) if (!mine.has(t.id)) { const was = o.get(t.id); if (!was || keyOf(was) !== keyOf(t)) out.push(t); }
  return out;
}
const strokes = (n: DocJson | undefined) => (n?.attrs?.strokes ?? []) as StrokeRec[];
const byOrder = (list: StrokeRec[]) => [...list].sort((p, q) => p.order - q.order);

/* ---------- typed text ---------- */
type Token = { node: DocJson; ch?: string };
/** Text as single letters, each with its own marks, and anything else in a line as one piece. */
function tokens(n: DocJson): Token[] {
  const out: Token[] = [];
  for (const c of n.content ?? []) {
    if (c.type === 'text' && c.text) for (const ch of c.text) out.push({ node: c, ch });
    else out.push({ node: c });
  }
  return out;
}
const tokenKey = (t: Token) => t.ch !== undefined ? `${t.ch}\u0000${JSON.stringify(t.node.marks ?? [])}` : keyOf(t.node);
function fromTokens(list: Token[]): DocJson[] {
  const out: DocJson[] = [];
  for (const t of list) {
    const last = out[out.length - 1];
    if (t.ch === undefined) out.push(t.node);
    else if (last?.type === 'text' && JSON.stringify(last.marks ?? []) === JSON.stringify(t.node.marks ?? [])) last.text += t.ch;
    else out.push({ ...t.node, text: t.ch });
  }
  return out;
}
const isTextblock = (n: DocJson) => !!schema.nodes[n.type]?.isTextblock;
const attrsOf = (o: DocJson | undefined, a: DocJson, b: DocJson) => {
  const k = (n: DocJson | undefined) => JSON.stringify(n?.attrs ?? null);
  return k(a) === k(b) || k(b) === k(o) ? a.attrs : b.attrs;
};

/** Merges one changed block from each side into one, or gives null when they are too different. */
function mergeNode(o: DocJson | undefined, a: DocJson, b: DocJson): DocJson | null {
  if (a.type !== b.type || (o && o.type !== a.type)) return null;
  if (a.type === 'ink') {
    if (a.attrs?.id !== b.attrs?.id) return null;
    return { ...a, attrs: { ...a.attrs, h: Math.max(Number(a.attrs?.h) || 0, Number(b.attrs?.h) || 0), strokes: byOrder(mergeById(strokes(o), strokes(a), strokes(b))) } };
  }
  if (isTextblock(a)) {
    const parts = diff3(o ? tokens(o) : [], tokens(a), tokens(b), tokenKey);
    const merged = parts.flatMap(p => 'same' in p ? p.same : both(p.clash.base, p.clash.a, p.clash.b, tokenKey));
    const content = fromTokens(merged);
    return { ...a, attrs: attrsOf(o, a, b), ...(content.length ? { content } : { content: undefined }) };
  }
  if (a.content && b.content) return { ...a, attrs: attrsOf(o, a, b), content: mergeList(o?.content ?? [], a.content, b.content) };
  return null;
}
/**
 * The part of a line that both sides changed. What was there before stays only if both kept it,
 * so a deletion on either side holds. What each side added is kept, and added only once when
 * both added the same, as happens when one already had some of the other's typing.
 */
export function both<T>(o: T[], x: T[], y: T[], key: (t: T) => string): T[] {
  const inX = new Map(common(o, x, key).map(([i, j]) => [j, i])), inY = new Map(common(o, y, key).map(([i, j]) => [j, i]));
  const keptX = new Set(inX.values()), keptY = new Set(inY.values());
  // What each side added, by the place in the old text it was added at.
  const added = (list: T[], kept: Map<number, number>) => {
    const out = new Map<number, T[]>();
    let gap = 0;
    list.forEach((t, j) => { const i = kept.get(j); if (i !== undefined) gap = i + 1; else out.set(gap, [...out.get(gap) ?? [], t]); });
    return out;
  };
  const ax = added(x, inX), ay = added(y, inY), out: T[] = [];
  const join = (p: T[] = [], q: T[] = []) => {
    if (!p.length || !q.length) return [...p, ...q];
    const ps = p.map(key).join('\u0001'), qs = q.map(key).join('\u0001');
    if (ps === qs || ps.includes(qs)) return p;
    if (qs.includes(ps)) return q;
    return [...p, ...q];
  };
  for (let i = 0; i <= o.length; i++) {
    out.push(...join(ax.get(i), ay.get(i)));
    if (i < o.length && keptX.has(i) && keptY.has(i)) out.push(o[i]);
  }
  return out;
}

/** How alike two blocks are, from 0 to 1, by their words. */
function alike(p: DocJson, q: DocJson) {
  if (p.type !== q.type) return 0;
  const tp = textOf(p), tq = textOf(q);
  if (!tp && !tq) return keyOf(p) === keyOf(q) ? 1 : 0.5;
  if (tp.length * tq.length > 1_000_000) return tp.slice(0, 40) === tq.slice(0, 40) ? 0.8 : 0;
  return (2 * common([...tp], [...tq], c => c).length) / (tp.length + tq.length);
}
const textOf = (n: DocJson): string => n.text ?? (n.content ?? []).map(textOf).join(n.content?.[0]?.type === 'text' ? '' : '\n');

/** Merges lists of blocks. Clashing blocks are merged one to one when they can be, or else all kept. */
function mergeList(base: DocJson[], a: DocJson[], b: DocJson[]): DocJson[] {
  return diff3(base, a, b, keyOf).flatMap(p => {
    if ('same' in p) return p.same;
    const { base: o, a: x, b: y } = p.clash;
    // Blocks that were there before and changed on both sides are merged one by one. Blocks that
    // are new on both sides stay separate.
    if (x.length === y.length && o.length === x.length) {
      const one = x.map((n, i) => mergeNode(o[i], n, y[i]));
      if (one.every(n => n)) return one as DocJson[];
    }
    return clash(o, x, y);
  });
}
/**
 * Blocks that both sides changed, when they can't simply be paired up: each old block is found
 * again on both sides by what it says, so an edited paragraph is merged instead of kept twice, and
 * a block deleted on one side and left alone on the other stays deleted.
 */
function clash(o: DocJson[], x: DocJson[], y: DocJson[]): DocJson[] {
  const pair = (list: DocJson[]) => {
    const used = new Set<number>(), out = new Map<number, number>();
    o.forEach((ob, i) => {
      let best = -1, score = 0.5;
      list.forEach((n, j) => { if (used.has(j)) return; const s = keyOf(n) === keyOf(ob) ? 2 : alike(ob, n); if (s >= score) { score = s; best = j; } });
      if (best >= 0) { used.add(best); out.set(best, i); }
    });
    return out;
  };
  const px = pair(x), py = pair(y), yOf = new Map([...py].map(([j, i]) => [i, j])), xOf = new Map([...px].map(([j, i]) => [i, j]));
  const same = (p: DocJson, q: DocJson) => keyOf(p) === keyOf(q), out: DocJson[] = [], done = new Set<number>();
  // Blocks only y has: new there, or old ones that x deleted and y changed. They go next to the block before them.
  const own = (j: number) => { const i = py.get(j); return i === undefined ? !x.some(n => same(n, y[j])) : !xOf.has(i) && !same(y[j], o[i]); };
  const yNew = (from: number, to: number) => { const list: DocJson[] = []; for (let j = from; j < to; j++) if (!done.has(j) && own(j)) { list.push(y[j]); done.add(j); } return list; };
  let yAt = 0;
  x.forEach((n, j) => {
    const i = px.get(j);
    if (i === undefined) { out.push(n); return; }   // new on x
    const k = yOf.get(i);
    if (k !== undefined) { out.push(...yNew(yAt, k)); yAt = Math.max(yAt, k + 1); }
    if (k === undefined) { if (!same(n, o[i])) out.push(n); return; }   // gone on y: kept only if x changed it
    const m = same(n, y[k]) || same(y[k], o[i]) ? n : same(n, o[i]) ? y[k] : mergeNode(o[i], n, y[k]);
    if (m) out.push(m); else out.push(n, y[k]);
  });
  out.push(...yNew(yAt, y.length), ...yNew(0, y.length));
  return out;
}

/* ---------- where handwriting on the text belongs ---------- */
interface Anchor { key: string; nth: number; offset: number; index: number; of: number; text: string; type: string }
interface Spot { pos: number; node: Node; key: string; line: boolean }
const fromJson = (doc: DocJson) => schema.nodeFromJSON(doc);
const spotsOf = new WeakMap<Node, Spot[]>();
/** Every block in a page, with what it holds. */
function spots(doc: Node): Spot[] {
  let out = spotsOf.get(doc);
  if (!out) {
    const list: Spot[] = [];
    doc.descendants((node, pos) => { list.push({ pos, node, key: keyOf(node.toJSON() as DocJson), line: node.isTextblock || node.isAtom }); return !node.isTextblock; });
    spotsOf.set(doc, out = list);
  }
  return out;
}
const NOWHERE: Anchor = { key: '', nth: 0, offset: 0, index: 0, of: 1, text: '', type: 'paragraph' };
/** Remembers what a note on the text is attached to, so it can be found in another version of the page. */
function anchorOf(doc: Node, jot: Jot): Anchor {
  if (jot.pos < 0 || jot.pos > doc.content.size) return NOWHERE;
  let at = -1;
  if (jot.to === 'block') at = jot.pos;
  else { const $p = doc.resolve(jot.pos); if ($p.depth) at = $p.before(); }
  const all = spots(doc), me = all.find(s => s.pos === at);
  if (!me) return NOWHERE;
  const lines = all.filter(s => s.line);
  return {
    key: me.key, nth: all.filter(s => s.pos < at && s.key === me.key).length, offset: jot.to === 'block' ? 0 : jot.pos - at - 1,
    index: Math.max(0, lines.indexOf(me)), of: lines.length, text: me.node.textContent, type: me.node.type.name,
  };
}
/** Finds the same place in another version of the page. */
function placeOf(doc: Node, a: Anchor, to: Jot['to']): number {
  const all = spots(doc), same = all.filter(s => s.key === a.key);
  const fit = (s: Spot) => to === 'block' ? s.pos : s.pos + 1 + Math.min(a.offset, s.node.content.size);
  if (a.key && same.length) return fit(same[Math.min(a.nth, same.length - 1)]);
  // The line itself was changed: look for the one most like it near the same place.
  let fits = all.filter(s => to === 'block' ? s.node.type.name === a.type : s.node.isTextblock);
  if (!fits.length) { fits = all.filter(s => s.node.isTextblock); to = 'line'; }
  if (!fits.length) return 0;
  const want = a.of > 1 ? a.index / (a.of - 1) : 0, near = (i: number) => Math.abs((fits.length > 1 ? i / (fits.length - 1) : 0) - want);
  const like = (n: Node) => { const t = n.textContent; let k = 0; while (k < t.length && k < a.text.length && t[k] === a.text[k]) k++; return k; };
  let best = fits[0], score = -Infinity;
  fits.forEach((s, i) => { const v = like(s.node) * 4 - near(i) * 100; if (v > score) { score = v; best = s; } });
  return fit(best);
}

/* ---------- a whole page ---------- */
const blank = (v: PageVersion) => !v.jots.length && (v.doc.content ?? []).every(n => n.type === 'paragraph' && !n.content?.length);
/** True when a page with these contents can be opened. */
export function readable(doc: DocJson) { try { fromJson(doc).check(); return true; } catch { return false; } }

/**
 * Merges two versions of a page. Without a `base`, what both versions share counts as the base,
 * so that a page changed on two devices that never synced before still keeps everything once.
 */
export function mergePage(base: PageVersion | null, a: PageVersion, b: PageVersion): PageVersion {
  if (keyOf(a) === keyOf(b)) return a;
  // A page that was only opened here so far has nothing to keep.
  if (!base && blank(a)) return b;
  if (!base && blank(b)) return a;
  const aBlocks = a.doc.content ?? [], bBlocks = b.doc.content ?? [];
  const oBlocks = base?.doc.content ?? common(aBlocks, bBlocks, keyOf).map(([i]) => aBlocks[i]);
  let doc: DocJson = { ...a.doc, content: mergeList(oBlocks, aBlocks, bBlocks) };
  if (!doc.content!.length) doc.content = [{ type: 'paragraph' }];
  if (!readable(doc)) {
    // A version written by a newer Inkove can have blocks that this one doesn't know. They are kept as they are.
    if (!readable(a.doc) || !readable(b.doc)) return { doc, jots: mergeById(base?.jots ?? [], a.jots, b.jots) };
    // Should not happen. Keep this side, and add the other side's blocks that are not here.
    const here = new Set(aBlocks.map(keyOf));
    doc = { ...a.doc, content: [...aBlocks, ...bBlocks.filter(n => !here.has(keyOf(n)))] };
    if (!readable(doc)) doc = a.doc;
  }
  // Notes on the text: merged as a set, then each placed where its line is now.
  const oJots = base?.jots ?? a.jots.filter(j => b.jots.some(k => k.id === j.id && keyOf(k) === keyOf(j)));
  const merged = mergeById(oJots, a.jots, b.jots, (o, x, y) => ({ ...x, strokes: byOrder(mergeById(o?.strokes ?? [], x.strokes, y.strokes)) }));
  const fromA = new Set(a.jots.map(j => j.id));
  let pa: Node | null = null, pb: Node | null = null, pm: Node | null = null;
  const jots: Jot[] = [];
  for (const j of merged) {
    const source = fromA.has(j.id) ? (pa ??= fromJson(a.doc)) : (pb ??= fromJson(b.doc));
    const target = pm ??= fromJson(doc), anchor = anchorOf(source, j), pos = placeOf(target, anchor, j.to);
    // A note that had to move to another kind of block now holds on to its line.
    const block = j.to === 'block' && target.nodeAt(pos)?.type.name !== anchor.type;
    jots.push({ ...j, pos: block ? placeOf(target, { ...anchor, key: '' }, 'line') : pos, ...(block && { to: 'line' as const }) });
  }
  return { doc, jots };
}
