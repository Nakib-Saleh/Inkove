// Copies of pages and notebooks with everything inside them. Links between the copied pages point to the copies.
import { boxesOf, database, pagesOf, save, saved, strokesOf } from './db';
import { allItems, getItem, show } from './library';
import { linksOf, movedStrokes, relink } from './links';
import { newId, type Item } from './types';

/** An item and what is inside it, without what is in the trash. */
function tree(item: Item) {
  const out = [item], all = allItems();
  for (let i = 0; i < out.length; i++) out.push(...all.filter(x => x.parent === out[i].id && !x.trashed && !out.includes(x)));
  return out;
}

/** `changes` are for the item itself, not for what is inside it. Either all of the copy is saved, or nothing. */
export async function copyItem(id: string, changes: Partial<Item>): Promise<Item | null> {
  const source = getItem(id);
  if (!source) return null;
  await saved();
  const db = await database(), now = Date.now(), from = tree(source), ids = new Map(from.map(i => [i.id, newId()]));
  const pages = (await Promise.all(from.filter(i => i.kind === 'notebook').map(i => pagesOf(i.id)))).flat();
  for (const p of pages) ids.set(p.id, newId());
  const items = from.map((i): Item => ({ ...i, id: ids.get(i.id)!, parent: i === source ? i.parent : ids.get(i.parent!)!, created: now, updated: now, ...(i === source && { order: now, trashed: null, ...changes }) }));
  if (!items[0].template) delete items[0].template;
  delete items[0].pinned;   // a copy is not pinned
  for (const i of items) delete i.linked;   // nor linked to a folder on a computer: that folder has the notes copied from
  const strokes = (await Promise.all(pages.map(p => strokesOf(p.id)))).flat(), boxes = (await Promise.all(pages.map(p => boxesOf(p.id)))).flat();
  const docs = (await Promise.all(from.map(i => db.get('docs', i.id)))).filter(d => !!d), texts = (await Promise.all(docs.map(d => db.get('texts', d.id)))).filter(t => !!t);
  const ok = await save(['items', 'pages', 'strokes', 'docs', 'texts', 'boxes'], tx => {
    for (const i of items) void tx.objectStore('items').put(i);
    for (const p of pages) void tx.objectStore('pages').put({ ...p, id: ids.get(p.id)!, notebook: ids.get(p.notebook)! });
    for (const s of movedStrokes(strokes, ids)) void tx.objectStore('strokes').put({ ...s, id: newId(), page: ids.get(s.page)! });
    for (const b of boxes) void tx.objectStore('boxes').put({ ...b, id: newId(), page: ids.get(b.page)!, doc: relink(b.doc, ids) });
    for (const d of docs) {
      const doc = relink(d.doc, ids), text = texts.find(t => t.id === d.id);
      void tx.objectStore('docs').put({ ...d, id: ids.get(d.id)!, doc, ...(d.jots && { jots: d.jots.map(j => ({ ...j, strokes: movedStrokes(j.strokes, ids) })) }) });
      if (text) void tx.objectStore('texts').put({ ...text, id: ids.get(d.id)!, links: linksOf(doc) });
    }
  });
  if (!ok) return null;
  show(items);
  return items[0];
}
