// A typed page as a .md file in a linked folder, and back.
//
// Handwriting becomes pictures in the file, each in its place: drawings between the paragraphs, notes in the margin and
// marks on words after the paragraph they belong to, windows onto notebook pages where they are. When the file comes
// back changed, every block that was not changed is the block it was, with all it had, and each picture of handwriting is
// the handwriting again, wherever it was moved. Handwriting whose picture was deleted comes back too: it can't be deleted
// from a file. What came back is then merged with the page as it is now (sync/merge.ts), as if it came from another device.
import { Fragment, type Node } from 'prosemirror-model';
import { changeLinks } from '../data/links';
import { windowOf } from '../data/window-id';
import type { DocJson, StrokeRec } from '../data/types';
import { common, keyOf, type PageVersion } from '../sync/merge';
import { parseMarkdown, writeMarkdown, type Writing } from '../text/markdown';
import { schema } from '../text/schema';
import { relative } from './names';

const n = schema.nodes;

/** What a picture in a page's file shows. `path` finds a block in the page: its place in each level, from the top. */
export type Shown = { kind: 'drawing' | 'window'; path: number[] } | { kind: 'note'; jot: string } | { kind: 'file'; file: string };
/** A picture that belongs with the file: where it goes, what it shows, and `key`, which changes when it has to be made again. */
export interface Picture { path: string; shown: Shown; key: string; strokes?: StrokeRec[]; win?: string; file?: string }
/** What is kept about a written page, to read changes to its file. `blocks` pairs the blocks of the file with the page's. */
export interface Written { title: string; version: PageVersion; blocks: { key: string; at: number }[]; pictures: Record<string, Shown> }
/** A note in the linked folder, with its file. */
export interface NoteFile { id: string; kind: string; title: string; path: string }

export interface PageWriting {
  /** The folder of the .md file, empty or ending in /. */
  dir: string;
  /** The page's own folder, for its pictures. */
  own: string;
  /** The file of a note in this linked folder, or null when it isn't there. */
  noteFile: (id: string) => NoteFile | null;
  /** Where a stored picture goes. */
  storedPath: (file: string) => string;
}

const idPart = (id: unknown, or: string) => typeof id === 'string' && id ? id.replace(/-/g, '').slice(0, 6) : or;
export const hashOf = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return (h >>> 0).toString(36); };
export const strokesKey = (list: StrokeRec[]) => hashOf(list.map(s => `${s.id}:${s.pts.length}:${s.color}`).join(','));
const isWindow = (node: Node) => node.type === n.page && !!windowOf(node.attrs.id);
const STAND = '@';
/** Ends a block written alone, so that it is written as it is among others: an empty line is `<br>` only between blocks. */
const END = n.paragraph.create(null, schema.text('x'));
/** The name a page has in its file. A page without one gets one, so that a heading at its top is not taken for its name. */
export const fileTitle = (title: string) => title.trim() || 'Untitled';

/** Links to notes in the folder go to their files. */
function linksToFiles(doc: DocJson, ctx: PageWriting): DocJson {
  return changeLinks(doc, run => { const to = ctx.noteFile(run.target.id); return to ? { href: relative(ctx.dir, to.path), title: '' } : null; });
}

/** The file of a page, its pictures, and what to keep to read it back. */
export function pageToFile(title: string, version: PageVersion, ctx: PageWriting): { text: string; pictures: Picture[]; written: Written } {
  const doc = schema.nodeFromJSON(linksToFiles(version.doc, ctx)), pictures: Picture[] = [], shown: Record<string, Shown> = {}, used = new Set<string>();
  const place = (name: string, ending = 'png') => {
    let path = `${ctx.own}${name}.${ending}`;
    for (let i = 2; used.has(path.toLowerCase()); i++) path = `${ctx.own}${name}-${i}.${ending}`;
    used.add(path.toLowerCase());
    return path;
  };
  const image = (path: string, alt: string) => n.paragraph.create(null, n.image.create({ src: `file:${STAND}${path}`, alt }));
  // Handwriting and windows become pictures, at every level.
  const stand = (node: Node, path: number[]): Node => {
    if (node.type === n.ink) {
      const strokes = node.attrs.strokes as StrokeRec[], at = place(`drawing-${idPart(node.attrs.id, strokesKey(strokes).slice(0, 6))}`);
      pictures.push({ path: at, shown: { kind: 'drawing', path }, key: strokesKey(strokes), strokes });
      shown[at] = { kind: 'drawing', path };
      return image(at, strokes.length && strokes.every(s => s.src) ? 'Picture' : 'Handwriting');
    }
    if (isWindow(node)) {
      const id = node.attrs.id as string, at = place(`window-${hashOf(id).slice(0, 6)}`);
      pictures.push({ path: at, shown: { kind: 'window', path }, key: id, win: id });
      shown[at] = { kind: 'window', path };
      return image(at, 'Notebook page');
    }
    if (node.isLeaf || node.isTextblock) return node;
    let changed = false;
    const inner: Node[] = [];
    node.forEach((c, _, i) => { const s = stand(c, [...path, i]); if (s !== c) changed = true; inner.push(s); });
    return changed ? node.copy(Fragment.from(inner)) : node;
  };
  // Notes on the text go after the block they are in or beside.
  const notesAfter = new Map<number, Node[]>();
  for (const j of version.jots) {
    if (!j.strokes.length || !doc.childCount) continue;
    const at = Math.max(0, Math.min(doc.childCount - 1, doc.resolve(Math.max(0, Math.min(j.pos, doc.content.size))).index(0)));
    const path = place(`note-${idPart(j.id, String(at))}`);
    pictures.push({ path, shown: { kind: 'note', jot: j.id }, key: strokesKey(j.strokes), strokes: j.strokes });
    shown[path] = { kind: 'note', jot: j.id };
    notesAfter.set(at, [...notesAfter.get(at) ?? [], image(path, j.side ? 'Note beside the text above' : 'Marks on the text above')]);
  }
  const blocks: { node: Node; at: number }[] = [];
  doc.forEach((b, _, i) => {
    blocks.push({ node: stand(b, [i]), at: i });
    for (const note of notesAfter.get(i) ?? []) blocks.push({ node: note, at: -1 });
  });
  const writing: Writing = {
    page: id => { const to = ctx.noteFile(id); return to && { title: to.title || 'Untitled', href: relative(ctx.dir, to.path) }; },
    image: id => {
      if (id.startsWith(STAND)) return relative(ctx.dir, id.slice(1));
      const path = ctx.storedPath(id);
      if (!shown[path]) { pictures.push({ path, shown: { kind: 'file', file: id }, key: id, file: id }); shown[path] = { kind: 'file', file: id }; used.add(path.toLowerCase()); }
      return relative(ctx.dir, path);
    },
  };
  // The name goes on top, below a settings block if there is one.
  const list = blocks.map(b => b.node), front = list[0]?.type === n.raw && list[0].textContent.startsWith('---') ? 1 : 0;
  const all = [...list.slice(0, front), n.heading.create({ level: 1 }, schema.text(fileTitle(title))), ...list.slice(front)];
  const text = writeMarkdown(n.doc.create(null, all), writing);
  // Each block written alone and read back: that is how it looks in the file while nobody changes it.
  const keys: Written['blocks'] = [];
  for (const { node, at } of blocks) for (const b of alone(node, writing)) keys.push({ key: keyOf(b.toJSON() as object), at });
  return { text: text.endsWith('\n') ? text : `${text}\n`, pictures, written: { title: fileTitle(title), version, blocks: keys, pictures: shown } };
}
/** A block as it comes back from its file. Footnotes need what they say, or they would be read as plain text. */
function alone(node: Node, writing: Writing): Node[] {
  const labels = new Set<string>();
  node.descendants(c => { if (c.type === n.footnote) labels.add(String(c.attrs.label)); });
  const defs = node.type === n.footnote_def ? [] : [...labels].map(label => n.footnote_def.create({ label }, n.paragraph.create(null, schema.text('x'))));
  try {
    const back = [...parseMarkdown(writeMarkdown(n.doc.create(null, [node, ...defs, END]), writing)).content.content];
    return back.slice(0, Math.max(0, back.length - defs.length - 1));
  } catch { return []; }   // then it counts as changed
}

export interface PageReading {
  /** The folder of the .md file, empty or ending in /. */
  dir: string;
  /** The page whose file this is. */
  id: string;
  /** The note that has this file in the linked folder. */
  noteAt: (path: string) => { id: string; kind: string } | null;
  /** Whether a note is inside this page. */
  inside: (id: string) => boolean;
  /** Whether there is a file with this path in the linked folder. */
  exists: (path: string) => boolean;
  /** Where the file was before it was moved: its links may still start from there. */
  oldDir?: string;
}
/** A link or picture address in a file, as a path in the linked folder, or null for a web address or a part of a page. */
export function resolvePath(dir: string, address: string): string | null {
  if (/^[a-z][\w+.-]*:|^#|^\/\//i.test(address)) return null;
  let path = address.replace(/[?#].*$/, '');
  try { path = decodeURIComponent(path); } catch { /* as written */ }
  const out = path.startsWith('/') ? [] : dir.split('/').filter(Boolean);
  for (const part of path.split(/[\\/]/)) if (part === '..') out.pop(); else if (part && part !== '.') out.push(part);
  return out.join('/');
}
/** The ink, windows and pages shown in a page, by what they are. */
export function keptIn(doc: DocJson): Map<string, DocJson> {
  const out = new Map<string, DocJson>();
  const walk = (b: DocJson) => {
    if (b.type === 'ink') { const s = b.attrs?.strokes as StrokeRec[] | undefined; out.set(`ink:${String(b.attrs?.id ?? s?.[0]?.id ?? '')}`, b); }
    else if (b.type === 'page') out.set(`page:${String(b.attrs?.id)}`, b);
    else b.content?.forEach(walk);
  };
  doc.content?.forEach(walk);
  return out;
}
const valid = (block: DocJson) => { try { schema.nodeFromJSON(block).check(); return true; } catch { return false; } };

/**
 * The page that a changed file describes. `added` lists pictures in the folder that the page shows now and that are not
 * stored yet: their images say `folder:` and the path until they are. Without `written` (a new file) every block is new.
 * `title` is null when the file has no name on top.
 */
export function fileToPage(source: string, written: Written | null, ctx: PageReading): { title: string | null; doc: DocJson; added: string[] } {
  const parsed = parseMarkdown(source).toJSON() as DocJson, all = parsed.content ?? [];
  // The name: a big heading at the top, below a settings block if there is one.
  const front = all[0]?.type === 'raw' && String(all[0].content?.[0]?.text ?? '').startsWith('---') ? 1 : 0, first = all[front];
  let title: string | null = null, list = all;
  if (first?.type === 'heading' && first.attrs?.level === 1) {
    title = (first.content ?? []).map(c => c.type === 'math' ? `$${String(c.attrs?.tex ?? '')}$` : c.text ?? '').join('').replace(/\s+/g, ' ').trim();
    list = [...all.slice(0, front), ...all.slice(front + 1)];
  }
  const was = written?.version.doc.content ?? [], added = new Set<string>(), back = new Set<string>();
  const nodeAt = (path: number[]) => { let node: DocJson | undefined = written?.version.doc; for (const i of path) node = node?.content?.[i]; return node; };
  const at = (address: string) => [ctx.dir, ...ctx.oldDir === undefined ? [] : [ctx.oldDir]].map(d => resolvePath(d, address));
  const pictureOf = (src: string) => { const [path, old] = at(src); return { path, s: (path === null ? undefined : written?.pictures[path]) ?? (old ? written?.pictures[old] : undefined) }; };
  const noteFor = (href: string, md = false) => { for (const path of at(href)) { if (path === null || (md && !/\.md$/i.test(path))) continue; const to = ctx.noteAt(path); if (to) return to; } return null; };
  // Pictures of handwriting are the handwriting again; other pictures and links point into Inkove. `flat` leaves out handwriting, which then comes back at the top level.
  const restore = (node: DocJson, flat = false): DocJson[] => {
    if (node.type === 'paragraph' && node.content?.length === 1 && node.content[0].type === 'image') {
      const { s } = pictureOf(String(node.content[0].attrs?.src ?? ''));
      if (s?.kind === 'note') return [];
      if (s && s.kind !== 'file') {
        const key = s.path.join('.'), old = flat ? undefined : nodeAt(s.path);
        if (old && !back.has(key)) { back.add(key); return [old]; }
        return [];
      }
      // Alone on its line, a link to a page inside this one shows that page there.
    } else if (node.type === 'paragraph' && node.content?.length === 1) {
      const only = node.content[0], href = only.marks?.length === 1 && only.marks[0].type === 'link' ? String(only.marks[0].attrs?.href ?? '') : '';
      const to = href ? noteFor(href) : null;
      if (to && to.id !== ctx.id && ctx.inside(to.id)) return [{ type: 'page', attrs: { id: to.id } }];
    }
    if (node.type === 'image') {
      const src = String(node.attrs?.src ?? ''), { path, s } = pictureOf(src);
      if (s?.kind === 'file') return [{ ...node, attrs: { ...node.attrs, src: `file:${s.file}`, html: null } }];
      if (s) return [];   // handwriting inside a line: it comes back after its block
      if (path !== null && ctx.exists(path)) { added.add(path); return [{ ...node, attrs: { ...node.attrs, src: `folder:${path}`, html: null } }]; }
      return [node];
    }
    const marks = node.marks?.map(m => {
      if (m.type !== 'link') return m;
      const to = noteFor(String(m.attrs?.href ?? ''), true);
      return to ? { ...m, attrs: { ...m.attrs, href: `#/${to.kind}/${to.id}` } } : m;
    });
    return [{ ...node, ...(marks && { marks }), ...(node.content && { content: node.content.flatMap(c => restore(c, flat)) }) }];
  };
  /** A block from the file, made right where something was put where it can't stand, such as handwriting in a table. */
  const fresh = (block: DocJson) => {
    const mark = new Set(back), made = restore(block);
    if (made.every(valid)) return made;
    for (const k of back) if (!mark.has(k)) back.delete(k);   // what it brought back goes back to the top level instead
    return restore(block, true).filter(valid);
  };
  const out: DocJson[] = [], placed = new Map<number, number>();
  if (written) {
    const pairs = common(written.blocks.map(b => b.key), list.map(b => keyOf(b as object)), k => k), pairOf = new Map(pairs.map(([i, j]) => [j, i]));
    list.forEach((block, j) => {
      const i = pairOf.get(j);
      if (i === undefined) { out.push(...fresh(block)); return; }
      const at = written.blocks[i].at;
      if (at < 0 || placed.has(at) || !was[at]) return;   // a picture of a note, or the rest of a block already there
      placed.set(at, out.length); out.push(was[at]); markBack(was[at], [at], back);
    });
    // Handwriting, windows and pages that the file no longer has come back where they were: before the block that came
    // after them, or else after the one before them.
    was.forEach((b, i) => {
      if (placed.has(i) || (b.type !== 'ink' && b.type !== 'page') || back.has(String(i))) return;
      let next = i + 1; while (next < was.length && !placed.has(next)) next++;
      let k = i - 1; while (k >= 0 && !placed.has(k)) k--;
      const at = next < was.length ? placed.get(next)! : k >= 0 ? placed.get(k)! + 1 : out.length;
      out.splice(at, 0, b);
      for (const [key, v] of placed) if (v >= at) placed.set(key, v + 1);
      placed.set(i, at); back.add(String(i));
    });
    // Handwriting inside a block that was changed so much that its picture went: after that block.
    for (const s of Object.values(written.pictures)) {
      if (s.kind !== 'drawing' && s.kind !== 'window') continue;
      const key = s.path.join('.');
      if (back.has(key) || [...back].some(k => key.startsWith(`${k}.`))) continue;
      const old = nodeAt(s.path), top = placed.get(s.path[0]);
      if (!old) continue;
      const at = top === undefined ? out.length : top + 1;
      out.splice(at, 0, old); back.add(key);
      for (const [k, v] of placed) if (v >= at) placed.set(k, v + 1);
    }
  } else for (const block of list) out.push(...fresh(block));
  return { title, doc: { type: 'doc', content: out.length ? out : [{ type: 'paragraph' }] }, added: [...added] };
}
/** Notes which handwriting a block that came back whole brings with it. */
function markBack(node: DocJson, path: number[], back: Set<string>) {
  if (node.type === 'ink' || node.type === 'page') back.add(path.join('.'));
  node.content?.forEach((c, i) => markBack(c, [...path, i], back));
}
