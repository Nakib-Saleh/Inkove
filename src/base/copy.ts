// Copies a database with its rows, their details, and everything written in them.
import { relink } from '../data/bases';
import { database, saved } from '../data/db';
import { textFor } from '../data/docs';
import { addPages, withContents } from '../data/library';
import { newId, type DocRec, type Item, type TextRec } from '../data/types';

export async function copyBase(source: Item) {
  await saved();
  const db = await database(), now = Date.now();
  // What is in the trash stays there, with everything inside it.
  const out = new Set<string>(), all = withContents(source.id).filter(i => { const skip = i !== source && (!!i.trashed || out.has(i.parent!) || (i.kind !== 'page' && i.kind !== 'base')); if (skip) out.add(i.id); return !skip; });
  const ids = new Map(all.map(i => [i.id, newId()])), plain: Item[] = [], made: { item: Item; doc: DocRec; text: TextRec }[] = [];
  for (const i of all) {
    const id = ids.get(i.id)!, item: Item = i === source ? { ...i, id, title: `${i.title || 'Untitled'} (copy)`, order: now, created: now, updated: now } : { ...i, id, parent: ids.get(i.parent!)!, created: now, updated: now };
    const rec = i.kind === 'page' ? await db.get('docs', i.id) : undefined;
    if (!rec) { plain.push(item); continue; }
    const doc = relink(rec.doc, ids);
    made.push({ item, doc: { ...rec, id, doc }, text: textFor(id, doc) });
  }
  await addPages(made, [], plain);
}
