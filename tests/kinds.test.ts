// Typed text on notebook pages, stickers and own paper: they are synced, backed up, copied and deleted with the rest.
import { describe, expect, it } from 'vitest';
import { makeBackup, restoreBackup } from '../src/data/backup';
import { boxesOf, database, pagesOf, save, saved } from '../src/data/db';
import { allItems, create, destroy, duplicate, loadLibrary } from '../src/data/library';
import { newId, type BoxRec, type StickerRec } from '../src/data/types';
import { usedFiles } from '../src/data/files';
import { apply, collect, type Rec } from '../src/sync/store';
import { referenced } from '../src/sync/cloud';

const box = (page: string): BoxRec => ({ id: newId(), page, order: 1, x: 40, y: 60, w: 300, h: 24, text: 'Heading', files: ['pic-box'], doc: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Heading' }] }] } });
const sticker = (): StickerRec => ({ id: newId(), order: 1, w: 30, h: 10, strokes: [{ id: newId(), page: '', order: 0, pen: 'ball', color: '#1f1f1f', size: 1.3, pts: Float32Array.from([0, 0, 1, 30, 10, 1]) }, { id: newId(), page: '', order: 1, pen: 'ball', color: '#000000', size: 0, src: 'pic-sticker', pts: Float32Array.from([0, 0, 0, 5, 5, 0]) }] });
async function made() {
  const item = create('notebook', null); await saved();
  const [page] = await pagesOf(item.id), b = box(page.id), s = sticker();
  await save(['boxes', 'stickers', 'pages', 'files'], tx => {
    void tx.objectStore('boxes').put(b); void tx.objectStore('stickers').put(s);
    void tx.objectStore('pages').put({ ...page, paper: { ...page.paper, file: 'pic-paper' } });
    for (const id of ['pic-box', 'pic-sticker', 'pic-paper']) void tx.objectStore('files').put({ id, name: id, type: 'image/png', data: new Uint8Array([1, 2, 3]).buffer });
  });
  return { item, page, b, s };
}
const wipe = async () => { const db = await database(); for (const s of ['items', 'pages', 'strokes', 'boxes', 'stickers', 'files', 'meta'] as const) await db.clear(s); await loadLibrary(); };

describe('typed text on notebook pages, stickers and own paper', () => {
  it('sync to another device and back out again', async () => {
    const { page, b, s } = await made(), keys = [`b/${b.id}`, `k/${s.id}`, `p/${page.id}`];
    const recs = JSON.parse(JSON.stringify(await collect(keys), (_, v: unknown) => ArrayBuffer.isView(v) ? Array.from(v as Float32Array) : v)) as Rec[];
    expect(recs).toHaveLength(3);
    expect(new Set(recs.flatMap(referenced))).toEqual(new Set(['pic-box', 'pic-sticker', 'pic-paper']));
    await wipe();
    const a = await apply(recs);
    expect(a.boxes.map(x => x.id)).toEqual([b.id]); expect(a.stickers[0].strokes[0].pts).toBeInstanceOf(Float32Array);
    expect(new Set(a.missing)).toEqual(new Set(['pic-box', 'pic-sticker', 'pic-paper']));
    expect(await boxesOf(page.id)).toHaveLength(1);
    const gone = await apply(recs.map(r => ({ k: r.k, c: `z${r.c}`, d: 1 as const })));
    expect(gone.boxesGone).toEqual([{ id: b.id, page: page.id }]); expect(gone.stickersGone).toEqual([s.id]);
    await wipe();
  });
  it('come back from a backup, and a second time nothing is added', async () => {
    const { page, b, s } = await made(), file = await makeBackup();
    await wipe();
    expect((await restoreBackup(file)).added).toBe(1);
    expect((await boxesOf(page.id))[0]).toEqual(b);
    const db = await database();
    expect((await db.get('stickers', s.id))!.strokes[0].pts).toBeInstanceOf(Float32Array);
    expect((await db.getAllKeys('files')).sort()).toEqual(['pic-box', 'pic-paper', 'pic-sticker']);
    expect(await restoreBackup(file)).toEqual({ added: 0, copies: 0, same: 1 });
    await wipe();
  });
  it('are copied with a notebook, and their pictures stay while something shows them', async () => {
    const { item } = await made();
    await duplicate(item.id);
    const copy = allItems().find(i => i.id !== item.id)!, db = await database();
    expect(await db.count('boxes')).toBe(2);
    await destroy([item.id]);
    expect(await db.count('boxes')).toBe(1); expect(await db.count('files')).toBe(3);
    await destroy([copy.id]);
    expect(await db.count('boxes')).toBe(0); expect(await db.getAllKeys('files')).toEqual(['pic-sticker']);
    expect(await usedFiles()).toEqual(new Set(['pic-sticker']));
    await wipe();
  });
});
