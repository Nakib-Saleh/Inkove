// Which pictures and PDFs a device holds: what decides it, and that nothing leaves that Drive doesn't have.
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { borrow } from '../src/data/borrow';
import { onMoved, setWork, tellComing } from '../src/data/coming';
import { database, save, saved } from '../src/data/db';
import { saveDoc } from '../src/data/docs';
import { filesHere, noteUsed, storedFile, used } from '../src/data/files';
import { allItems, create, destroy, move, trash } from '../src/data/library';
import { keepHere, setRoom } from '../src/data/room';
import { filesOf } from '../src/data/shows';
import { idFor, newId, type FileRec, type Item, type PageRec, type StoredRec, type StrokeRec } from '../src/data/types';
import { windowId } from '../src/data/window-id';
import type { CloudSync } from '../src/sync/cloud';
import type { Fetcher } from '../src/sync/files';
import { adopt, decide, removeHere, survey, tidy, unsettled, type Candidate } from '../src/sync/space';
import { opened } from '../src/ui/here';

const MB = 1e6, DAY = 864e5, HOUR = 36e5, now = Date.now();
const file = (id: string, more: Partial<Candidate> = {}): Candidate => ({ id, size: 10 * MB, here: true, shown: 0, changed: 0, stays: false, off: false, safe: true, ...more });

describe('what a device gets and gives up', () => {
  it('without a limit it gets everything, and nothing leaves', () => {
    expect(decide([file('a'), file('b', { here: false }), file('c', { here: false, size: 0 })], null)).toEqual({ get: ['c', 'b'], leave: [] });
  });
  it('below the limit nothing changes', () => { expect(decide([file('a'), file('b')], 20 * MB)).toEqual({ get: [], leave: [] }); });
  it('over the limit, what was not opened for the longest time leaves, and only as much as has to', () => {
    const all = [file('a', { shown: now - 9 * DAY }), file('b', { shown: now - DAY }), file('c', { shown: now - 30 * DAY }), file('d', { shown: now - 20 * DAY })];
    expect(decide(all, 25 * MB).leave).toEqual(['c', 'd']); expect(decide(all, 35 * MB).leave).toEqual(['c']); expect(decide(all, 5 * MB).leave).toEqual(['c', 'd', 'a', 'b']);
  });
  it('what Drive does not have stays, whatever the limit is', () => {
    expect(decide([file('a', { safe: false }), file('b', { safe: false, off: true }), file('c')], 5 * MB)).toEqual({ get: [], leave: ['c'] });
  });
  it('what is kept, open or small stays', () => { expect(decide([file('a', { stays: true }), file('b', { shown: now })], 5 * MB).leave).toEqual(['b']); });
  it('what is kept comes, also over the limit', () => { expect(decide([file('a', { here: false, stays: true }), file('b', { here: false, stays: true })], 5 * MB).get).toEqual(['a', 'b']); });
  it('gets what was used last, as much as there is room for', () => {
    const away = (id: string, days: number, size = 10 * MB) => file(id, { here: false, shown: now - days * DAY, size });
    expect(decide([away('old', 40), away('new', 1), away('mid', 5), away('small', 60, MB)], 21 * MB).get).toEqual(['new', 'mid', 'small']);
  });
  it('something new from another device goes before what was not opened for longer, but not before what is being worked with', () => {
    const fresh = file('fresh', { here: false, changed: now - HOUR }), working = file('working', { shown: now - 2 * DAY }), old = file('old', { shown: now - 20 * DAY });
    expect(decide([fresh, working, old], 20 * MB)).toEqual({ get: ['fresh'], leave: [] });   // `old` leaves once `fresh` is here
    expect(decide([{ ...fresh, here: true }, working, old], 20 * MB)).toEqual({ get: [], leave: ['old'] });
    expect(decide([fresh, working], 10 * MB)).toEqual({ get: [], leave: [] });
  });
  it('what someone took off leaves at once and does not come back by itself', () => {
    expect(decide([file('a', { off: true, shown: now }), file('b', { off: true, here: false })], null)).toEqual({ get: [], leave: ['a'] });
    expect(decide([file('a', { off: true }), file('b')], 100 * MB)).toEqual({ get: [], leave: ['a'] });
    expect(decide([file('a', { off: true, stays: true }), file('b', { off: true, stays: true, here: false })], 5 * MB)).toEqual({ get: ['b'], leave: [] });   // a note that is open or kept shows it
  });
  it('with a limit, one whose size is not known waits until Drive knows it', () => { expect(decide([file('a', { here: false, size: 0 })], 50 * MB).get).toEqual([]); });
  it('says the same whatever order they are in, and never goes far over or gives up too much', () => {
    let seed = 7; const random = () => (seed = Math.imul(seed ^ (seed >>> 15), 0x2c1b3c6d) + 0x9e3779b9 | 0, (seed >>> 0) / 2 ** 32);
    for (let round = 0; round < 200; round++) {
      const all = Array.from({ length: 30 }, (_, i) => file(`f${i}`, { size: Math.ceil(random() * 50) * MB, here: random() < 0.6, shown: random() < 0.5 ? now - random() * 90 * DAY : 0, changed: now - random() * 300 * DAY, stays: random() < 0.1, off: random() < 0.1, safe: random() < 0.8 })), room = Math.ceil(random() * 500) * MB;
      const { get, leave } = decide(all, room), sizes = (ids: string[]) => all.reduce((n, f) => n + (ids.includes(f.id) ? f.size : 0), 0), mixed = [...all].sort(() => random() - 0.5), again = decide(mixed, room);
      expect(again).toEqual({ get, leave });
      const by = new Map(all.map(f => [f.id, f]));
      for (const id of leave) { const f = by.get(id)!; expect(f.here && f.safe && !f.stays).toBe(true); }
      for (const id of get) { const f = by.get(id)!; expect(!f.here && (!f.off || f.stays)).toBe(true); }
      // After all of it is done: over the limit only because of what has to stay.
      const then = all.map(f => leave.includes(f.id) ? { ...f, here: false } : get.includes(f.id) ? { ...f, here: true } : f), next = decide(then, room), last = then.map(f => next.leave.includes(f.id) ? { ...f, here: false } : f);
      const here = last.reduce((n, f) => n + (f.here ? f.size : 0), 0), must = last.reduce((n, f) => n + (f.here && (f.stays || !f.safe) ? f.size : 0), 0), leaving = last.reduce((n, f) => n + (f.here && f.off && !f.stays && !f.safe ? f.size : 0), 0);
      expect(here).toBeLessThanOrEqual(Math.max(room, must) + leaving);
      expect(decide(last, room)).toEqual({ get: [], leave: [] });   // and then it is quiet
      expect(sizes(get)).toBeGreaterThanOrEqual(0);
    }
  });
});

/* ---------- with a library ---------- */
const bytes = (n: number, seed: number) => { const out = new Uint8Array(n); let x = seed; for (let i = 0; i < n; i++) { x = Math.imul(x ^ (x >>> 15), 0x2c1b3c6d) + 0x9e3779b9 | 0; out[i] = x >>> 11; } return out.buffer as ArrayBuffer; };
let seed = 100;
/** A stored picture. */
async function picture(size = 200_000, more: Partial<StoredRec> = {}) {
  const data = bytes(size, ++seed), rec: FileRec = { id: await idFor(data), name: `${seed}.jpg`, type: 'image/jpeg', data };
  await save(['files', 'stored'], tx => { void tx.objectStore('files').put(rec); void tx.objectStore('stored').put({ id: rec.id, name: rec.name, type: rec.type, size, at: 'db', came: now - 60 * DAY, ...more }); });
  return rec.id;
}
/** A notebook with these files as the paper of its pages. */
async function book(files: string[], parent: string | null = null, updated = now - 90 * DAY): Promise<Item> {
  const item = create('notebook', parent, { updated }); await saved();
  await save(['pages'], tx => { files.forEach((f, i) => void tx.objectStore('pages').put({ id: newId(), notebook: item.id, order: i + 2, w: 700, h: 1000, paper: { pattern: 'blank', color: 'white', file: f } } as PageRec)); });
  return item;
}
/** Drive, with what it has and what was asked. */
class Cloud {
  known = true;
  has = new Map<string, number>(); asked: string[][] = []; room: string[] = []; broken = false;
  sizeOf(id: string) { return this.has.get(id) ?? 0; }
  safe(id: string, size: number) { return this.has.get(id) === size; }
  async holds(list: { id: string; size: number }[]) { this.asked.push(list.map(f => f.id)); if (this.broken) throw new Error('Offline'); return new Set(list.flatMap(f => this.gone.has(f.id) ? [] : this.safe(f.id, f.size) || this.since.get(f.id) === f.size ? f.id : [])); }
  /** What came to Drive after the last look. */
  since = new Map<string, number>();
  /** What Drive turns out not to have when it is asked. */
  gone = new Set<string>();
  hasCopy() { return false; } async copyOf() { return null; } async addCopy() { return false; }
  async sayRoom(room: string) { this.room.push(room); }
}
class Wants { wanted: string[] = []; only(ids: string[]) { this.wanted = ids; } }
const run = (cloud: Cloud | null, wants = new Wants()) => tidy(cloud as unknown as CloudSync | null, wants as unknown as Fetcher).then(() => wants);
const here = async (id: string) => !!await storedFile(id);
const rec = async (id: string) => (await database()).get('stored', id);
const upload = async (cloud: Cloud, ids: string[]) => { for (const id of ids) cloud.has.set(id, (await rec(id))!.size); };

beforeEach(async () => {
  const db = await database(); await destroy(allItems().map(i => i.id));
  for (const s of ['files', 'stored', 'pages', 'strokes', 'boxes', 'docs', 'texts', 'stickers', 'thumbs'] as const) await db.clear(s);
  setRoom(null); localStorage.removeItem('kept-here');
});
afterAll(() => { setRoom(null); localStorage.removeItem('kept-here'); });

describe('what shows a picture or PDF', () => {
  it('is found in notebooks, typed pages, covers, typed text and stickers', async () => {
    const [paper, slide, placed, text, box, cover, sticker] = await Promise.all(Array.from({ length: 7 }, () => picture())), b = await book([paper]), p = create('page', null, { cover: `file:${cover}` }); await saved();
    const page: PageRec = { id: newId(), notebook: b.id, order: 9, w: 700, h: 500, paper: { pattern: 'blank', color: 'white' }, slide: { file: slide, page: 1, w: 700, h: 500 } };
    const stroke: StrokeRec = { id: newId(), page: page.id, order: 1, pen: 'ball', color: '#000000', size: 0, src: placed, pts: Float32Array.of(0, 0, 0, 9, 9, 0) };
    await save(['pages', 'strokes', 'boxes', 'stickers'], tx => {
      void tx.objectStore('pages').put(page); void tx.objectStore('strokes').put(stroke);
      void tx.objectStore('boxes').put({ id: newId(), page: page.id, order: 1, x: 0, y: 0, w: 100, h: 20, doc: { type: 'doc' }, text: '', files: [box] } as never);
      void tx.objectStore('stickers').put({ id: newId(), order: 1, strokes: [{ ...stroke, id: newId(), page: '', src: sticker }] } as never);
    });
    await saveDoc(p.id, { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'image', attrs: { src: `file:${text}`, alt: '' } }] }] });
    const all = new Map((await survey()).map(f => [f.id, f]));
    for (const id of [paper, slide, placed, box]) expect(all.get(id)?.notes, id).toEqual([b.id]);
    for (const id of [text, cover]) expect(all.get(id)?.notes).toEqual([p.id]);
    expect(all.get(sticker)).toMatchObject({ notes: [], kept: true, stays: true }); expect(all.size).toBe(7);
    // A page with a window onto that notebook shows its pictures too.
    const w = create('page', null); await saved();
    await saveDoc(w.id, { type: 'doc', content: [{ type: 'page', attrs: { id: windowId({ book: b.id, page: page.id }) } }] });
    expect(await filesOf([w.id])).toEqual(new Set([slide, placed])); expect(await filesOf([b.id])).toEqual(new Set([paper, slide, placed, box]));
    keepHere([w.id], true); const kept = (await survey()).filter(f => f.kept).map(f => f.id); expect(new Set(kept)).toEqual(new Set([slide, placed, sticker]));
  });
});

describe('giving space back', () => {
  it('counts what Drive does not have yet, because it takes room and can not leave', async () => {
    const [fresh, old, older] = [await picture(300_000, { shown: now - DAY }), await picture(300_000, { shown: now - 2 * DAY }), await picture(300_000, { shown: now - 3 * DAY })], cloud = new Cloud(); await book([fresh, old, older]); await upload(cloud, [fresh, old]);
    setRoom(650_000); await run(cloud); expect(await Promise.all([fresh, old, older].map(here))).toEqual([true, false, true]);
  });
  it('lets go of what was not opened for the longest time, once Drive says that it has it', async () => {
    const ids = [await picture(300_000, { shown: now - 40 * DAY }), await picture(300_000, { shown: now - 2 * DAY }), await picture(300_000, { shown: now - 80 * DAY })], cloud = new Cloud();
    await book(ids); await upload(cloud, ids); await run(cloud);
    expect(await filesHere()).toEqual(new Set(ids)); expect(cloud.asked).toEqual([]); expect(cloud.room.at(-1)).toBe('all'); expect(unsettled).toBe(false);
    const moved: string[] = [], stop = onMoved(m => moved.push(...m)); setRoom(650_000); await run(cloud); stop();
    expect(await Promise.all(ids.map(here))).toEqual([true, true, false]); expect(cloud.asked).toEqual([[ids[2]]]); expect(moved).toEqual([ids[2]]); expect(cloud.room.at(-1)).toBe('650000');
    expect(await rec(ids[2])).toMatchObject({ at: 'away', name: expect.stringMatching(/jpg/), size: 300_000, shown: now - 80 * DAY }); expect(await (await database()).get('files', ids[2])).toBeUndefined();
    // With more room it comes back.
    setRoom(2 * MB); expect((await run(cloud)).wanted).toEqual([ids[2]]);
  });
  it('keeps what Drive does not have, has in another size, or turns out not to have', async () => {
    const ids = await Promise.all([picture(), picture(), picture(), picture()]), cloud = new Cloud(); await book(ids);
    cloud.has.set(ids[1], 199_999); await upload(cloud, [ids[2], ids[3]]); cloud.gone.add(ids[2]);
    setRoom(1); await run(cloud);
    expect(await Promise.all(ids.map(here))).toEqual([true, true, true, false]); expect(unsettled).toBe(true);   // it is looked at again
  });
  it('keeps everything while there is no internet or no Drive', async () => {
    const id = await picture(), cloud = new Cloud(); await book([id]); await upload(cloud, [id]); cloud.broken = true; setRoom(1);
    await run(cloud); expect(await here(id)).toBe(true); expect(unsettled).toBe(true);
    await run(null); expect(await here(id)).toBe(true);
  });
  it('keeps what is open, was just shown, just came, or belongs to something that is kept', async () => {
    const [open, shown, came, kept, inside, other] = [await picture(), await picture(), await picture(200_000, { came: Date.now() }), await picture(), await picture(), await picture()], cloud = new Cloud();
    await upload(cloud, [open, shown, came, kept, inside, other]); setRoom(1);
    const folder = create('folder', null), a = await book([open]), k = await book([kept]); await book([shown]); await book([came]); await book([inside], folder.id); await book([other]);
    keepHere([k.id, folder.id], true); used(shown); const close = opened({ id: a.id, where: () => null, show: () => {} });
    await run(cloud); expect(await Promise.all([open, shown, came, kept, inside, other].map(here))).toEqual([true, true, true, true, true, false]);
    close(); await run(cloud); expect(await here(open)).toBe(false);
  });
  it('a folder that is kept also gets what is put in it later', async () => {
    const id = await picture(200_000, { at: 'away' }), folder = create('folder', null), cloud = new Cloud(); await (await database()).delete('files', id);
    const b = await book([id]); cloud.has.set(id, 200_000); keepHere([folder.id], true); setRoom(1);
    expect((await run(cloud)).wanted).toEqual([]); move(b.id, folder.id); expect((await run(cloud)).wanted).toEqual([id]);
  });
  it('what only notes in the trash show goes first', async () => {
    const [a, b] = [await picture(200_000, { shown: now - HOUR }), await picture(200_000, { shown: now - 50 * DAY })], cloud = new Cloud(); await upload(cloud, [a, b]);
    const gone = await book([a], null, now); await book([b]); trash(gone.id); setRoom(250_000); await run(cloud);
    expect(await Promise.all([a, b].map(here))).toEqual([false, true]);
  });
  it('small pictures always stay', async () => { const id = await picture(50_000), cloud = new Cloud(); await book([id]); await upload(cloud, [id]); setRoom(1); await run(cloud); expect(await here(id)).toBe(true); expect(await removeHere([(await survey())[0].notes[0]])).toBe(0); });
  it('files from before their sizes were noted can leave too', async () => {
    const id = await picture(), cloud = new Cloud(); await book([id]); await upload(cloud, [id]); const db = await database(); await db.delete('stored', id); await db.put('files', { ...(await db.get('files', id))!, small: 'x'.repeat(9000) } as FileRec);
    await adopt(); expect(await rec(id)).toEqual({ id, name: expect.any(String), type: 'image/jpeg', at: 'db', size: 200_000, came: 0 }); setRoom(1); await run(cloud); expect(await here(id)).toBe(false);
  });
  it('nothing leaves while a backup or an export needs it', async () => {
    const id = await picture(), cloud = new Cloud(); await book([id]); await upload(cloud, [id]); setRoom(1);
    if (navigator.locks) { await borrow([id], async () => { await run(cloud); expect(await here(id)).toBe(true); }); await run(cloud); expect(await here(id)).toBe(false); }
  });
});

describe('taking notes off this device', () => {
  it('goes at once, stays away, and comes back when it is opened', async () => {
    const [a, shared, k] = [await picture(200_000, { shown: now }), await picture(), await picture()], cloud = new Cloud(); await upload(cloud, [a, shared, k]);
    const b = await book([a, shared, k]), kept = await book([k]); await book([shared]); keepHere([kept.id, b.id], true); await run(cloud);
    expect(await removeHere([b.id])).toBe(400_000); expect(JSON.parse(localStorage.getItem('kept-here')!)).toEqual([kept.id]);
    const w = await run(cloud); expect(await Promise.all([a, shared, k].map(here))).toEqual([false, false, true]); expect(w.wanted).toEqual([]); expect(cloud.room.at(-1)).toBe('most');
    await noteUsed([a]); expect((await rec(a))!.off).toBe(true);
    await noteUsed([a], true); expect((await rec(a))!.off).toBeUndefined(); expect((await run(cloud)).wanted).toEqual([a]);
    keepHere([b.id], true); expect(new Set((await run(cloud)).wanted)).toEqual(new Set([a, shared])); expect((await rec(shared))!.off).toBeUndefined();
  });
  it('waits until the note is closed and Drive has it', async () => {
    const id = await picture(), cloud = new Cloud(), b = await book([id]), close = opened({ id: b.id, where: () => null, show: () => {} }); await removeHere([b.id]);
    await run(cloud); expect(await here(id)).toBe(true); close(); await run(cloud); expect(await here(id)).toBe(true); expect(unsettled).toBe(true);
    used(id); await noteUsed([id]); expect((await rec(id))!.off).toBe(true);   // looking at it once more doesn't change that
    await upload(cloud, [id]); await run(cloud); expect(await here(id)).toBe(false); expect(unsettled).toBe(false);
  });
  it('goes at once too when Drive got it after the last look', async () => {
    const [id, other, part] = [await picture(), await picture(), await picture()], cloud = new Cloud(), b = await book([id, other, part]); cloud.since.set(id, 200_000); cloud.since.set(part, 100_000);
    await removeHere([b.id]); cloud.known = false; await run(cloud); expect(cloud.asked).toEqual([]);   // it has not been looked at yet
    cloud.known = true; await run(cloud); expect(await Promise.all([id, other, part].map(here))).toEqual([false, true, true]); expect(unsettled).toBe(true);
    await upload(cloud, [other, part]); await run(cloud); expect(await Promise.all([other, part].map(here))).toEqual([false, false]); expect(unsettled).toBe(false);
  });
  it('one that is on its way does not have to come any more', async () => {
    const id = await idFor(bytes(10, 1)), b = await book([id]), dropped: string[] = []; setWork({ get: () => {}, drop: ids => dropped.push(...ids), space: () => {} });
    await removeHere([b.id]); expect(dropped).toEqual([id]); const cloud = new Cloud(); cloud.has.set(id, 5 * MB); expect((await run(cloud)).wanted).toEqual([]);
  });
});

describe('files that nothing shows', () => {
  it('go with the last note that shows them', async () => {
    const [a, b] = [await picture(), await picture()], one = await book([a, b]), two = await book([b]);
    await destroy([one.id]); expect(await Promise.all([a, b].map(here))).toEqual([false, true]); await destroy([two.id]); expect(await rec(b)).toBeUndefined();
  });
});

describe('borrowing files for a backup', () => {
  const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
  it('gets what is not here, says how far it is, and says what could not be had', async () => {
    const [here0, comes, never] = [await picture(), await picture(), await idFor(bytes(9, 9))], db = await database(), data = (await db.get('files', comes))!; await db.delete('files', comes); await db.put('stored', { ...(await rec(comes))!, at: 'away', off: true });
    const got: [string[], boolean][] = [], left: number[] = [], dropped: string[] = [];
    setWork({ get: (ids, lend) => { got.push([ids, lend]); void (async () => { tellComing(comes, { state: 'coming', got: 5, size: 10 }); await wait(400); await db.put('files', data); await db.put('stored', { ...(await rec(comes))!, at: 'db' }); tellComing(comes, null); const { tellMoved } = await import('../src/data/coming'); tellMoved([comes]); tellComing(never, { state: 'nowhere', got: 0, size: 0 }); })(); }, drop: ids => dropped.push(...ids), space: () => {} });
    const without = await borrow([here0, comes, never], async w => [...w], b => { if (b) { left.push(b.left); if (b.left === 1 && left.length > 6) b.skip(); } });
    expect(without).toEqual([never]); expect(got).toEqual([[[comes, never], true]]); expect(left[0]).toBe(2); expect(left.at(-1)).toBe(1); expect((await rec(comes))!.off).toBe(true); expect(dropped).toEqual([never]);   // it doesn't come later for nothing
  });
  it('asks for nothing when all are here', async () => { const id = await picture(); let asked = false; setWork({ get: () => { asked = true; }, drop: () => {}, space: () => {} }); expect(await borrow([id], async w => w.size)).toBe(0); expect(asked).toBe(false); });
});
