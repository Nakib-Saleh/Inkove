// Copying and moving pages to another notebook, with everything on them.
import { boxesOf, pagesOf, queued, save, strokesOf, type Tx } from './db';
import { addNotebook, getItem, update } from './library';
import { changeLinks, targetOf } from './links';
import { Notebook } from './notebook';
import { newId, type Item, type PageRec } from './types';

/** Puts copies of pages at the end of a notebook, or in a new one with the name `to.title`. Gives the notebook and the first copy. */
export async function copyPages(doc: Notebook, ids: string[], to: { id: string } | { title: string }): Promise<{ item: Item; page: string } | null> {
  await queued();   // the last strokes may still be on their way to the storage
  const pages = doc.pages.filter(p => ids.includes(p.id)), fresh = new Map(pages.map(p => [p.id, newId()]));
  if (!pages.length) return null;
  const strokes = (await Promise.all(pages.map(p => strokesOf(p.id)))).flat(), boxes = (await Promise.all(pages.map(p => boxesOf(p.id)))).flat();
  const last = 'id' in to ? (await pagesOf(to.id)).at(-1)?.order ?? 0 : 0;
  const fill = (tx: Tx, notebook: string) => {
    // Links between the copied pages lead to the copies.
    const link = (l: string) => { const page = fresh.get(targetOf(l)?.page ?? ''); return page ? `#/notebook/${notebook}/${page}` : l; };
    pages.forEach((p, i) => void tx.objectStore('pages').put({ ...p, id: fresh.get(p.id)!, notebook, order: last + 1 + i }));
    for (const s of strokes) void tx.objectStore('strokes').put({ ...s, id: newId(), page: fresh.get(s.page)!, ...(s.link && { link: link(s.link) }) });
    for (const b of boxes) void tx.objectStore('boxes').put({ ...b, id: newId(), page: fresh.get(b.page)!, doc: changeLinks(b.doc, r => ({ href: link(r.href), title: r.title })) });
  };
  const page = fresh.get(pages[0].id)!;
  if ('title' in to) { const item = await addNotebook(to.title, getItem(doc.id)?.parent ?? null, paperOf(pages, doc), fill); return item && { item, page }; }
  if (!await save(['pages', 'strokes', 'boxes'], tx => fill(tx, to.id))) return null;
  Notebook.wrote((await pagesOf(to.id)).filter(p => p.order > last));   // it may be open somewhere
  update(to.id, { updated: Date.now() });
  return { item: getItem(to.id)!, page };
}
/** Moves pages to the end of a notebook, or to a new one. */
export async function movePages(doc: Notebook, ids: string[], to: { id: string } | { title: string }): Promise<{ item: Item; page: string } | null> {
  const pages = doc.pages.filter(p => ids.includes(p.id));
  if (!pages.length) return null;
  await queued();
  const item = 'id' in to ? getItem(to.id) : await addNotebook(to.title, getItem(doc.id)?.parent ?? null, paperOf(pages, doc), () => {});
  if (!item || !await doc.giveAway(ids, item.id)) return null;
  update(item.id, { updated: Date.now() });
  return { item, page: pages[0].id };
}
const paperOf = (pages: PageRec[], doc: Notebook) => pages.find(p => !p.slide && !p.paper.file)?.paper ?? doc.paper;
