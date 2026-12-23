// Turns .md files, or a .zip full of them, into typed pages. Files that belong together stay together:
// pictures, links between pages, and pages inside pages.
import { unzipSync } from 'fflate';
import { pictureRec, pictureType, recordFor, textFor } from '../data/docs';
import { addPages, getItem, lastInk } from '../data/library';
import { newId, type DocJson, type DocRec, type FileRec, type Item, type TextRec } from '../data/types';
import { byName as inLibrary, enliven, hrefOf, nameNow } from './links';
import { parseMarkdown } from './markdown';
import { schema } from './schema';

export const isMarkdown = (name: string) => /\.(md|markdown|mdown|mkd|txt)$/i.test(name);
export const isZip = (name: string) => /\.zip$/i.test(name);
const words = (data: Uint8Array) => new TextDecoder(data[0] === 0xff && data[1] === 0xfe ? 'utf-16le' : data[0] === 0xfe && data[1] === 0xff ? 'utf-16be' : 'utf-8').decode(data);
const folderOf = (path: string) => path.slice(0, path.lastIndexOf('/') + 1), nameIn = (path: string) => path.slice(path.lastIndexOf('/') + 1);
/** Without the ending, and without the long code that Notion puts after every name. */
const plain = (path: string) => path.replace(/\.\w+$/, '').replace(/ [0-9a-f]{32}(?=\/|$)/g, '').trim(), plainName = (path: string) => plain(nameIn(path));

function unpack(data: Uint8Array, at: string, out: Map<string, Uint8Array>, deep = 0) {
  for (const [path, bytes] of Object.entries(unzipSync(data, { filter: f => !f.name.endsWith('/') && !/(^|\/)(__MACOSX|\.)/.test(f.name) }))) {
    if (isZip(path) && deep < 2) unpack(bytes, at + folderOf(path), out, deep + 1); else out.set(at + path, bytes);
  }
}
/** Follows an address like ../images/a%20b.png from the file it is in. */
function resolve(from: string, address: string) {
  let path = address.replace(/[?#].*$/, '');
  try { path = decodeURIComponent(path); } catch { /* used as it is */ }
  const out = path.startsWith('/') ? [] : folderOf(from).split('/').filter(Boolean);
  for (const part of path.split(/[\\/]/)) if (part === '..') out.pop(); else if (part && part !== '.') out.push(part);
  return out.join('/');
}

/** The name of the page: its first line if that's a big heading, or else the name of the file. */
export function titled(doc: DocJson, file: string): { title: string; doc: DocJson } {
  const list = doc.content ?? [], at = list[0]?.type === 'raw' && list[0].content?.[0]?.text?.startsWith('---') ? 1 : 0, first = list[at];
  if (first?.type !== 'heading' || first.attrs?.level !== 1 || !first.content?.length || first.content.some(c => c.type !== 'text')) return { title: file, doc };
  const rest = [...list.slice(0, at), ...list.slice(at + 1)];
  return { title: first.content.map(c => c.text).join(''), doc: { ...doc, content: rest.length ? rest : [{ type: 'paragraph' }] } };
}

/** Links as Obsidian writes them: [[Name]], [[folder/Name#Heading]] and [[Name|other words]]. */
const WIKI = /(?<!!)\[\[([^[\]|#\n]+)(?:#[^[\]|\n]*)?(?:\|([^[\]\n]+))?\]\]/g;
/** Makes links of [[Name]] in one piece of text, when `find` knows the name. Others stay as they are written. */
function wiki(node: DocJson, find: (name: string) => { href: string; name: string } | null): DocJson[] {
  const text = node.text!, out: DocJson[] = [];
  let at = 0;
  for (const x of text.matchAll(WIKI)) {
    const to = find(x[1].trim());
    if (!to) continue;
    if (x.index > at) out.push({ ...node, text: text.slice(at, x.index) });
    const words = x[2]?.trim();
    out.push({ ...node, text: words || to.name, marks: [{ type: 'link', attrs: { href: to.href, title: words && words !== to.name ? '' : to.name } }, ...node.marks ?? []] });
    at = x.index + x[0].length;
  }
  return at ? at < text.length ? [...out, { ...node, text: text.slice(at) }] : out : [node];
}

/** Adds the files as pages. Gives what was made, topmost first. Throws when nothing in them can be used. */
export async function importFiles(files: File[], parent: string | null, progress: (done: number, all: number) => void = () => {}): Promise<Item[]> {
  const all = new Map<string, Uint8Array>();
  for (const f of files) {
    const data = new Uint8Array(await f.arrayBuffer()), path = f.webkitRelativePath || f.name;
    if (!isZip(f.name)) { all.set(path, data); continue; }
    let inside: Map<string, Uint8Array>;
    try { inside = new Map(); unpack(data, '', inside); } catch (cause) { throw new Error(`"${f.name}" could not be opened.`, { cause }); }
    if (inside.has('library.json')) throw new Error(`"${f.name}" is an Inkove backup. Add it from Settings and backup.`);
    inside.forEach((d, p) => all.set(p, d));
  }
  const pages = [...all.keys()].filter(isMarkdown).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  if (!pages.length) throw new Error('There are no .md files in there.');
  const now = Date.now(), ids = new Map(pages.map(p => [p, newId()])), byName = new Map([...all.keys()].map(p => [nameIn(p).toLowerCase(), p]));
  const items = new Map<string, Item>(), pictures = new Map<string, FileRec>(), stored = new Map<string, string | null>();
  // "Biology.md" next to a folder "Biology" holds what is in that folder. Other folders become folders.
  const owner = (folder: string): string | null => {
    const path = folder.replace(/\/$/, '');
    if (!path) return parent;
    const page = pages.find(p => p.replace(/\.\w+$/, '') === path || plain(p) === plain(path));
    if (page) return ids.get(page)!;
    let made = items.get(path);
    if (!made) { made = { id: newId(), kind: 'folder', parent: null, title: plainName(path), order: now + items.size, created: now, updated: now, trashed: null }; items.set(path, made); made.parent = insidePage(folderOf(path)); }
    return made.id;
  };
  // A folder can't be inside a page, so it goes to the nearest place that can hold it.
  const insidePage = (folder: string): string | null => { const id = owner(folder); return id && ([...ids.values()] as string[]).includes(id) ? insidePage(folderOf(folder.replace(/\/$/, ''))) : id; };

  /** The page that a page of this import goes into. */
  const inside = (id: string) => { const path = pages.find(p => ids.get(p) === id); return path === undefined ? null : owner(folderOf(path)); };
  const picture = async (from: string, src: string) => {
    if (/^data:image\//i.test(src)) { try { const blob = await (await fetch(src)).blob(), rec = await pictureRec(blob, 'Picture'); if (rec) { pictures.set(rec.id, rec); return `file:${rec.id}`; } } catch { /* kept as it is */ } return src; }
    if (/^[a-z][\w+.-]*:|^\/\//i.test(src)) return src;
    const path = resolve(from, src), found = all.has(path) ? path : byName.get(nameIn(path).toLowerCase());
    if (!found || !pictureType(found)) return src;
    if (!stored.has(found)) { const rec = await pictureRec(new Blob([all.get(found)!.slice()]), nameIn(found)); if (rec) pictures.set(rec.id, rec); stored.set(found, rec && `file:${rec.id}`); }
    return stored.get(found) ?? src;
  };
  const pageAt = (from: string, href: string) => {
    if (/^[a-z][\w+.-]*:|^#|^\/\//i.test(href) || !isMarkdown(href.replace(/[?#].*$/, ''))) return null;
    const path = resolve(from, href), found = ids.has(path) ? path : byName.get(nameIn(path).toLowerCase());
    return found ? ids.get(found) ?? null : null;
  };
  // All names first, because a link shows the name of the page it goes to.
  const read = new Map<string, { title: string; doc: DocJson }>(), named = new Map<string, string>(), titles = new Map<string, string>();
  for (const [i, path] of pages.entries()) {
    progress(Math.floor(i / 2), pages.length);
    if (i % 5 === 4) await new Promise(r => setTimeout(r));   // let the screen update
    const { title, doc } = titled(parseMarkdown(words(all.get(path)!)).toJSON() as DocJson, plainName(path)), id = ids.get(path)!;
    read.set(path, { title: title.trim(), doc }); titles.set(id, title.trim() || 'Untitled');
    if (!named.has(title.trim().toLowerCase())) named.set(title.trim().toLowerCase(), id);
  }
  for (const path of [...pages].reverse()) named.set(plainName(path).toLowerCase(), ids.get(path)!);   // the name of the file goes before the name inside it
  const byTitle = (name: string) => {
    const id = named.get(nameIn(name).replace(/\.md$/i, '').toLowerCase()) ?? named.get(name.toLowerCase()), here = id ? undefined : inLibrary(name);
    return id ? { href: `#/page/${id}`, name: titles.get(id)! } : here ? { href: hrefOf(here), name: nameNow(here) } : null;
  };
  const nameOf = (id: string) => titles.get(id) ?? getItem(id)?.title;
  const made: { item: Item; doc: DocRec; text: TextRec }[] = [];
  for (const [i, path] of pages.entries()) {
    progress(Math.floor((pages.length + i) / 2), pages.length);
    if (i % 5 === 4) await new Promise(r => setTimeout(r));
    const { title, doc } = read.get(path)!, id = ids.get(path)!, at = owner(folderOf(path));
    const connect = async (node: DocJson): Promise<DocJson> => {
      if (node.type === 'code_block' || node.type === 'raw') return node;
      if (node.type === 'image') { const src = await picture(path, node.attrs!.src as string); return src === node.attrs!.src ? node : { ...node, attrs: { ...node.attrs, src, html: null } }; }
      const only = node.type === 'paragraph' && node.content?.length === 1 ? node.content[0] : null, target = only?.marks?.length === 1 && only.marks[0].type === 'link' ? pageAt(path, only.marks[0].attrs!.href as string) : null;
      // Alone on its line, a link to a page inside this one is that page, shown here. Other links stay links.
      if (target && inside(target) === id) return { type: 'page', attrs: { id: target } };
      return {
        ...node,
        ...(node.marks && { marks: node.marks.map(m => { const to = m.type === 'link' ? pageAt(path, m.attrs!.href as string) : null; return to ? { ...m, attrs: { ...m.attrs, href: `#/page/${to}` } } : m; }) }),
        ...(node.content && { content: (await Promise.all(node.content.map(connect))).flatMap(c => c.type === 'text' && c.text!.includes('[[') && !c.marks?.some(m => m.type === 'link' || m.type === 'code' || m.type === 'html') ? wiki(c, byTitle) : [c]) }),
      };
    };
    const done = enliven(await connect(doc), t => nameOf(t.id));
    // Page links can't stand everywhere, for example in a table.
    let safe = done;
    try { schema.nodeFromJSON(done).check(); } catch { safe = doc; }
    const item: Item = { id, kind: 'page', parent: at, title, order: now + 1000 + i, created: now, updated: now, trashed: null, ink: lastInk() };
    made.push({ item, doc: recordFor(id, safe), text: textFor(id, safe) });
  }
  progress(pages.length, pages.length);
  const folders = [...items.values()];
  if (!await addPages(made, [...pictures.values()], folders)) throw new Error('The files could not be saved on this device.');
  return [...folders, ...made.map(m => m.item)].filter(i => i.parent === parent);
}
