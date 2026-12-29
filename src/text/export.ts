// Saves a typed page or a database as a .md file, or as a .zip when it has pictures or pages inside it.
import { strToU8, zipSync, type Zippable } from 'fflate';
import { tableOf, withDetails } from '../base/markdown';
import { database, saved } from '../data/db';
import { endingFor, filesOf } from '../data/docs';
import { storedFile } from '../data/files';
import { baseOf, childrenOf, allItems, getItem, withContents } from '../data/library';
import { changeLinks } from '../data/links';
import type { DocJson, DocRec, Item } from '../data/types';
import { inkPng, windowPng, withInk, withWindows } from './ink-export';
import { nameNow } from './links';
import { writeMarkdown } from './markdown';
import { schema } from './schema';

const n = schema.nodes;
export const fileName = (title: string) => (title || 'Untitled').replace(/[\\/:*?"<>|\n]/g, '-').replace(/^\.+|\.+$/g, '').trim().slice(0, 100) || 'Untitled';

export async function exportPage(item: Item): Promise<{ file: Blob; name: string; pages: number; marks: number }> {
  await saved();
  const db = await database(), pages: { item: Item; path: string }[] = [], taken = new Set<string>();
  const free = (path: string, ending: string) => { let name = `${path}${ending}`; for (let i = 2; taken.has(name.toLowerCase()); i++) name = `${path} ${i}${ending}`; taken.add(name.toLowerCase()); return name; };
  // Most pages in a database are only a name with details. Those are in its table, and only the others get a file.
  const blank = (rec: DocRec | undefined) => !rec || (!rec.jots?.length && rec.doc.content?.every(b => b.type === 'paragraph' && !b.content?.length));
  const full = new Set<string>();
  for (const i of withContents(item.id)) if (i.kind === 'page' && !i.trashed && baseOf(i) && !blank(await db.get('docs', i.id))) full.add(i.id);
  const walk = (i: Item, folder: string) => {
    const inside = childrenOf(allItems(), i.id).filter(c => c.kind === 'page' || c.kind === 'base');
    if (baseOf(i) && i !== item && !inside.length && !full.has(i.id)) return;
    const path = free(folder + fileName(i.title), '.md');
    pages.push({ item: i, path });
    for (const c of inside) walk(c, `${path.slice(0, -3)}/`);
  };
  walk(item, '');
  // The notebooks in these pages come along as PDFs.
  const books = pages.flatMap(p => childrenOf(allItems(), p.item.id).filter(c => c.kind === 'notebook').map(c => ({ item: c, path: free(`${p.path.slice(0, -3)}/${fileName(c.title)}`, '.pdf') })));
  let marks = 0;   // on typed words, where a .md file has no place for them
  const out: Zippable = {}, pictures = new Map<string, string>(), paths = new Map([...pages, ...books].map(p => [p.item.id, p.path]));
  if (books.length) {
    const { exportPdf } = await import('../pdf/export');
    for (const b of books) out[b.path] = [new Uint8Array(await (await exportPdf(b.item.id, () => {}, new AbortController().signal, false)).file.arrayBuffer()), { level: 0 }];
  }
  for (const { item: page, path } of pages) {
    if (page.kind === 'base') { out[path] = strToU8(`# ${page.title.trim() || 'Untitled'}\n\n${tableOf(page, childrenOf(allItems(), page.id), r => paths.has(r.id) ? encodeURI('../'.repeat(path.split('/').length - 1) + paths.get(r.id)!) : null)}`); continue; }
    const rec = await db.get('docs', page.id), up = '../'.repeat(path.split('/').length - 1);
    for (const id of rec ? filesOf(rec.doc) : []) if (!pictures.has(id)) {   // pictures placed like handwriting are in its pictures
      const f = await storedFile(id), small = f ? undefined : (await db.get('thumbs', id))?.data;   // a small copy is better than nothing
      if (!f && !small) continue;
      const at = free(`images/${fileName((f?.name ?? 'Picture').replace(/\.\w+$/, ''))}`, `.${f ? endingFor(f.type) : 'jpg'}`);
      pictures.set(id, at);
      out[at] = [new Uint8Array(f ? await f.bytes() : small!), { level: 0 }];
    }
    const link = (id: string) => { const to = paths.get(id); return to ? encodeURI(up + to) : null; };
    const page0 = rec ? schema.nodeFromJSON(rec.doc) : n.doc.create(null, n.paragraph.create());
    marks += rec?.jots?.filter(j => !j.side).length ?? 0;
    const save = (path: string, png: Uint8Array) => { const at = free(path, '.png'); out[at] = [png, { level: 0 }]; pictures.set(at, at); return `file:${at}`; };
    const inked = await withInk(page0, rec?.jots ?? [], async strokes => save('images/Handwriting', await inkPng(strokes)));
    const doc = await withWindows(inked, async win => { const png = await windowPng(win); return png && save('images/Handwriting page', png); });
    // Links show the names that things have now. To a page that is in this export they go to its file. Others keep
    // their address in Inkove, with the name as their title, so that they are links again when they come back.
    const named = schema.nodeFromJSON(changeLinks(doc.toJSON() as DocJson, r => {
      const to = getItem(r.target.id), text = to && nameNow(to), file = link(r.target.id);
      return file ? { text, href: file, title: '' } : text ? { text, href: r.href, title: r.times ? text : '' } : null;
    }));
    const text = writeMarkdown(withTitle(named, page.title), {
      page: id => { const to = getItem(id); return to ? { title: to.title || 'Untitled', href: link(id) ?? `#/${to.kind}/${id}` } : null; },
      image: id => pictures.has(id) ? encodeURI(up + pictures.get(id)!) : `file:${id}`,
    });
    const base = baseOf(page);
    out[path] = strToU8(base ? withDetails(text, page, base) : text);
  }
  const single = pages.length === 1 && !pictures.size && !books.length, name = fileName(item.title);
  return single ? { file: new Blob([out[pages[0].path] as Uint8Array<ArrayBuffer>], { type: 'text/markdown' }), name: `${name}.md`, pages: 1, marks }
    : { file: new Blob([zipSync(out, { level: 6 }) as Uint8Array<ArrayBuffer>], { type: 'application/zip' }), name: `${name}.zip`, pages: pages.length, marks };
}
/** The page's name goes on top as a heading, below the settings block if there is one. */
export function withTitle(doc: ReturnType<typeof n.doc.create>, title: string) {
  if (!title.trim()) return doc;
  const list = [...doc.content.content], at = list[0].type === n.raw && list[0].textContent.startsWith('---') ? 1 : 0;
  list.splice(at, 0, n.heading.create({ level: 1 }, schema.text(title.trim())));
  return n.doc.create(null, list);
}
