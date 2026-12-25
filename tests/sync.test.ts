import { describe, expect, it } from 'vitest';
import { database, saved } from '../src/data/db';
import { saveDoc } from '../src/data/docs';
import { create, getItem, update } from '../src/data/library';
import { newId, type DocJson, type StrokeRec } from '../src/data/types';
import { apply, collect, compare, digest, keyFor, pendingKeys, sent, type Rec } from '../src/sync/store';

const later = (clock: string, by = 1000) => `${(parseInt(clock.slice(0, 9), 36) + by).toString(36).padStart(9, '0')}${clock.slice(9, 13)}.other`;
const earlier = (clock: string) => later(clock, -100000);
const meta = async (k: string) => (await database()).get('meta', k);
const doc = (...lines: string[]): DocJson => ({ type: 'doc', content: lines.map(text => ({ type: 'paragraph', content: [{ type: 'text', text }] })) });
const text = async (id: string) => ((await (await database()).get('docs', id))?.doc.content ?? []).map(p => p.content?.[0]?.text);

describe('versions of typed pages', () => {
  it('tells newer, older, equal and apart', () => {
    expect(compare({ a: 2 }, { a: 1 })).toBe('newer');
    expect(compare({ a: 1 }, { a: 1, b: 1 })).toBe('older');
    expect(compare({ a: 1, b: 1 }, { b: 1, a: 1 })).toBe('same');
    expect(compare({ a: 2 }, { a: 1, b: 1 })).toBe('apart');
  });
});

describe('changes made here', () => {
  it('get a time and wait to go to the cloud', async () => {
    const item = create('folder', null); await saved();
    const m = await meta(keyFor('items', item.id));
    expect(m?.p).toBe(1);
    expect(await pendingKeys()).toContain(keyFor('items', item.id));
    const [rec] = await collect([keyFor('items', item.id)]);
    await sent([rec]);
    expect((await meta(keyFor('items', item.id)))?.p).toBeUndefined();
  });
  it('typed pages count their versions', async () => {
    const item = create('page', null); await saved();
    await saveDoc(item.id, doc('One')); await saveDoc(item.id, doc('Two'));
    const v = (await meta(keyFor('docs', item.id)))?.v ?? {};
    expect(Object.values(v)).toEqual([2]);
  });
  it('the summary changes with every change', async () => {
    const before = await digest(await (await database()).getAll('meta'));
    create('folder', null); await saved();
    expect(await digest(await (await database()).getAll('meta'))).not.toEqual(before);
  });
});

describe('changes from another device', () => {
  it('a later change wins, an earlier one is ignored', async () => {
    const item = create('folder', null); await saved();
    const k = keyFor('items', item.id), mine = (await meta(k))!.c;
    await apply([{ k, c: earlier(mine), v: { ...item, title: 'Old name' } }]);
    expect((await (await database()).get('items', item.id))?.title).toBe('');
    const a = await apply([{ k, c: later(mine), v: { ...item, title: 'New name' } }]);
    expect(a.items[0].title).toBe('New name');
    expect((await meta(k))?.p).toBeUndefined();   // it came from the cloud, so it does not go back up
  });
  it('a new name on one device and a change on the other both stay', async () => {
    const item = create('notebook', null); await saved();
    const k = keyFor('items', item.id), [shared] = await collect([k]);
    // The other device renames it, from the version both had.
    const other: Rec = { ...shared, c: later(shared.c), v: { ...item, title: 'Renamed on the iPad' }, f: { ...shared.f, title: later(shared.c) } };
    // Meanwhile, writing here marks it as edited.
    update(item.id, { updated: 12345 }); await saved();
    const a = await apply([other]);
    const now = await (await database()).get('items', item.id);
    expect(now).toMatchObject({ title: 'Renamed on the iPad', updated: 12345 });
    expect(a.made).toEqual([k]);   // the result goes back, so the other device gets the edit time too
  });
  it('strokes come and go, and say which page they are on', async () => {
    const id = newId(), k = keyFor('strokes', id), c = later('000000000000000.x');
    const s: StrokeRec = { id, page: 'pg', order: 1, pen: 'ball', color: '#000', size: 1, pts: [1, 2, 3, 4, 5, 6] as unknown as Float32Array };
    const a = await apply([{ k, c, v: s }]);
    expect(a.strokes[0].pts).toBeInstanceOf(Float32Array);
    const b = await apply([{ k, c: later(c), d: 1 }]);
    expect(b.strokes).toHaveLength(0); expect(b.strokesGone).toEqual([{ id, page: 'pg' }]);
    expect(await (await database()).get('strokes', id)).toBeUndefined();
  });
  it('a newer version of a page replaces it, and an older one does not', async () => {
    const item = create('page', null); await saved();
    await saveDoc(item.id, doc('Mine'));
    const k = keyFor('docs', item.id), m = (await meta(k))!;
    await apply([{ k, c: later(m.c), n: { ...m.v, other: 1 }, v: { doc: doc('Theirs'), jots: [] } }]);
    expect(await text(item.id)).toEqual(['Theirs']);
    await apply([{ k, c: later(m.c, 5000), n: m.v, v: { doc: doc('Old'), jots: [] } }]);
    expect(await text(item.id)).toEqual(['Theirs']);
  });
  it('pages changed on both are merged by one side, and held by the other', async () => {
    const item = create('page', null); await saved();
    await saveDoc(item.id, doc('One', 'Two'));
    const k = keyFor('docs', item.id), base = (await meta(k))!;
    const theirs: Rec = { k, c: later(base.c), n: { ...base.v, other: 1 }, v: { doc: doc('One', 'Two', 'Three'), jots: [] } };
    await apply([{ ...theirs, n: base.v, c: later(base.c, 1), v: { doc: doc('One', 'Two'), jots: [] } }]);   // nothing new: already here
    // Both change it: the base is what they shared.
    const [shared] = await collect([k]);
    const { noteSent } = await import('../src/sync/store'); await noteSent([shared]);
    await saveDoc(item.id, doc('Zero', 'One', 'Two'));
    const held = await apply([theirs], false);
    expect(held.held).toEqual([k]);
    expect(await text(item.id)).toEqual(['Zero', 'One', 'Two']);
    const merged = await apply([theirs], true);
    expect(merged.made).toEqual([k]);
    expect(await text(item.id)).toEqual(['Zero', 'One', 'Two', 'Three']);
    expect((await meta(k))?.p).toBe(1);   // the merged version goes to the other devices
    expect(compare((await meta(k))!.v, theirs.n)).toBe('newer');
  });
  it('lists pictures that are not here yet', async () => {
    const id = newId(), page = { id, notebook: 'nb', order: 1, w: 10, h: 10, paper: { pattern: 'blank', color: 'white' }, slide: { file: 'not-here', page: 1, w: 10, h: 10 } };
    const a = await apply([{ k: keyFor('pages', id), c: later('000000000000000.x'), v: page }]);
    expect(a.missing).toEqual(['not-here']);
  });
  it('the library shows folders from another device', async () => {
    const id = newId();
    const { tellRemote } = await import('../src/sync/events');
    tellRemote(await apply([{ k: keyFor('items', id), c: later('000000000000000.x'), v: { id, kind: 'folder', parent: null, title: 'From the iPad', order: 1, created: 1, updated: 1, trashed: null } }]));
    expect(getItem(id)?.title).toBe('From the iPad');
  });
});
