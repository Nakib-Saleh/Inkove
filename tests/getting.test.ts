// Getting a picture or PDF from another device or from Drive, when everything that can go wrong does.
import { beforeEach, describe, expect, it } from 'vitest';
import type { Coming } from '../src/data/coming';
import { database } from '../src/data/db';
import { filesHere, storedFile } from '../src/data/files';
import { idFor } from '../src/data/types';
import { Fetcher, Near, type Place } from '../src/sync/files';

const MB = 1 << 20;
const bytes = (n: number, seed: number) => { const out = new Uint8Array(n); let x = seed; for (let i = 0; i < n; i++) { x = Math.imul(x ^ (x >>> 15), 0x2c1b3c6d) + 0x9e3779b9 | 0; out[i] = x >>> 11; } return out.buffer as ArrayBuffer; };
/** Somewhere that has files. `fail` can break a question off. */
class Shelf implements Place {
  reads: [string, number, number][] = [];
  fail: (id: string, from: number) => void = () => {};
  give = (data: ArrayBuffer, from: number, to: number) => data.slice(from, to);
  constructor(public files: Map<string, ArrayBuffer>) {}
  async about(id: string) { const f = this.files.get(id); return f ? { name: 'Slides.pdf', size: f.byteLength } : null; }
  async read(id: string, from: number, to: number) { this.reads.push([id, from, to]); this.fail(id, from); return this.give(this.files.get(id)!, from, to); }
}
const until = async (what: () => boolean | Promise<boolean>) => { for (let i = 0; i < 400; i++) { if (await what()) return; await new Promise(r => setTimeout(r, 5)); } throw new Error('It did not happen'); };
function getting(places: Place[]) {
  const here: string[] = [], said: [string, Coming | null][] = [];
  return { here, said, get: new Fetcher(() => places, id => here.push(id), (id, is) => said.push([id, is])) };
}
const file = async (n: number, seed: number) => { const data = bytes(n, seed); return { id: await idFor(data), data }; };
const same = async (id: string, data: ArrayBuffer) => await idFor(await (await storedFile(id))!.bytes()) === await idFor(data);

beforeEach(async () => { const db = await database(); await db.clear('files'); await db.clear('stored'); });

describe('a picture or PDF that is not here', () => {
  it('comes in pieces, and is kept as it was', async () => {
    const a = await file(3 * MB + 77, 1), shelf = new Shelf(new Map([[a.id, a.data]])), g = getting([shelf]);
    g.get.want([a.id]); await until(() => g.here.length === 1);
    expect(await same(a.id, a.data)).toBe(true); expect((await storedFile(a.id))!.name).toBe('Slides.pdf');
    expect(shelf.reads.length).toBeGreaterThan(1); expect(g.said.some(([, is]) => is?.state === 'coming' && is.got > 0 && is.size === a.data.byteLength)).toBe(true); expect(g.said.at(-1)).toEqual([a.id, null]);
    expect(g.get.left).toBe(0);
  });
  it('goes on where it stopped when it broke off', async () => {
    const a = await file(4 * MB, 2), shelf = new Shelf(new Map([[a.id, a.data]])), g = getting([shelf]);
    let broken = false; shelf.fail = (_, from) => { if (from >= MB && !broken) { broken = true; throw new Error('The connection was lost'); } };
    g.get.want([a.id]); await until(() => g.said.some(([, is]) => is?.state === 'later'));
    expect(g.here).toEqual([]); expect(await filesHere()).toEqual(new Set()); expect(g.said.at(-1)![1]).toEqual({ state: 'later', got: MB, size: 4 * MB });
    const before = shelf.reads.length; g.get.again(); await until(() => g.here.length === 1);
    expect(shelf.reads[before][1]).toBe(MB);   // not from the beginning
    expect(await same(a.id, a.data)).toBe(true);
  });
  it('goes on from the next place when one stops giving it', async () => {
    const a = await file(3 * MB, 3), near = new Shelf(new Map([[a.id, a.data]])), drive = new Shelf(new Map([[a.id, a.data]])), g = getting([near, drive]);
    near.fail = (_, from) => { if (from >= MB) throw new Error('Not connected'); };
    g.get.want([a.id]); await until(() => g.here.length === 1);
    expect(near.reads[0][1]).toBe(0); expect(drive.reads[0][1]).toBe(MB); expect(await same(a.id, a.data)).toBe(true);
  });
  it('may come as a whole when a part was asked for', async () => {
    const a = await file(3 * MB, 4), shelf = new Shelf(new Map([[a.id, a.data]])), g = getting([shelf]);
    let n = 0; shelf.give = (d, from, to) => n++ ? d.slice(0) : d.slice(from, to);
    g.get.want([a.id]); await until(() => g.here.length === 1);
    expect(shelf.reads.length).toBe(2); expect(await same(a.id, a.data)).toBe(true);
  });
  it('is not kept when it is not what it should be, and is not asked for all the time', async () => {
    const a = await file(2 * MB, 5), b = await file(2 * MB, 6), shelf = new Shelf(new Map([[a.id, b.data]])), g = getting([shelf]);
    g.get.want([a.id]); await until(() => g.said.some(([, is]) => is?.state === 'later'));
    expect(await filesHere()).toEqual(new Set()); expect(g.here).toEqual([]);
    const n = shelf.reads.length; g.get.again(); await new Promise(r => setTimeout(r, 40)); expect(shelf.reads.length).toBe(n);
    shelf.files.set(a.id, a.data); g.get.want([a.id], true); await until(() => g.here.length === 1); expect(await same(a.id, a.data)).toBe(true);   // when it is opened, it is tried at once
  });
  it('comes later when no one has it yet', async () => {
    const a = await file(1000, 7), shelf = new Shelf(new Map()), g = getting([shelf]);
    g.get.want([a.id]); await until(() => g.said.some(([, is]) => is?.state === 'nowhere')); expect(g.get.left).toBe(1);
    shelf.files.set(a.id, a.data); g.get.again(); await until(() => g.here.length === 1); expect(await same(a.id, a.data)).toBe(true);
  });
  it('waits for one that was just opened, and then goes on', async () => {
    const a = await file(4 * MB, 8), b = await file(3000, 9), shelf = new Shelf(new Map([[a.id, a.data], [b.id, b.data]])), g = getting([shelf]);
    shelf.fail = (id, from) => { if (id === a.id && !from) g.get.want([b.id], true); };
    g.get.want([a.id]); await until(() => g.here.length === 2);
    expect(g.here).toEqual([b.id, a.id]); expect(shelf.reads.filter(([id, from]) => id === a.id && !from).length).toBe(1); expect(await same(a.id, a.data)).toBe(true);
  });
  it('is given up when nothing shows it any more', async () => {
    const a = await file(4 * MB, 10), shelf = new Shelf(new Map([[a.id, a.data]])), g = getting([shelf]);
    shelf.fail = (_, from) => { if (!from) g.get.drop([a.id]); };
    g.get.want([a.id]); await until(() => g.said.some(([, is]) => is === null)); await new Promise(r => setTimeout(r, 40));
    expect(g.here).toEqual([]); expect(shelf.reads.length).toBe(1);
  });
  it('comes only when this device should hold it, the most wanted first, or when someone waits for it', async () => {
    const [a, b, c, d] = await Promise.all([12, 13, 14, 15].map(n => file(3000, n))), shelf = new Shelf(new Map()), g = getting([shelf]), nowhere = () => new Set(g.said.flatMap(([id, is]) => is?.state === 'nowhere' ? id : [])).size;
    g.get.want([a.id, b.id]); g.get.want([d.id], true); await until(() => nowhere() === 3);
    g.get.only([c.id, b.id]); expect(g.said).toContainEqual([a.id, null]); expect(g.get.left).toBe(3); await until(() => nowhere() === 4);
    for (const f of [a, b, c, d]) shelf.files.set(f.id, f.data);
    g.get.again(); await until(() => !g.get.left); expect(g.here).toEqual([d.id, c.id, b.id]);
  });
  it('is not asked for all the time when there is no room for it', async () => {
    const a = await file(2 * MB, 16), shelf = new Shelf(new Map([[a.id, a.data]])), g = getting([shelf]);
    let full = true; shelf.fail = () => { if (full) throw new DOMException('There is no room left', 'QuotaExceededError'); };
    g.get.want([a.id]); await until(() => g.said.some(([, is]) => is?.state === 'full'));
    const n = shelf.reads.length; g.get.again(); await new Promise(r => setTimeout(r, 40)); expect(shelf.reads.length).toBe(n);
    full = false; g.get.want([a.id], true); await until(() => g.here.length === 1); expect(await same(a.id, a.data)).toBe(true);
  });
});

describe('a connected device', () => {
  it('gives a file in small parts, and says when it has none', async () => {
    const a = await file(2 * MB + 5, 11), asked: number[] = [];
    const near: Near = new Near(async msg => {
      const { q, id, at, n } = msg as { q: number; id: string; at: number; n: number }; asked.push(n);
      setTimeout(() => near.heard(id === a.id ? { t: 'bit', q, name: 'Book.pdf', size: a.data.byteLength } : { t: 'bit', q }, n ? a.data.slice(at, at + n) : undefined), Math.random() * 6);
    });
    expect(await near.about('other')).toBeNull(); expect(await near.about(a.id)).toMatchObject({ name: 'Book.pdf', size: a.data.byteLength });
    const g = getting([near]); g.get.want([a.id]); await until(() => g.here.length === 1);
    expect(await same(a.id, a.data)).toBe(true); expect(Math.max(...asked)).toBe(256 << 10);
  });
  it('that goes away does not leave anyone waiting', async () => {
    const near = new Near(async () => {}), about = near.about('x'); near.closed(); await expect(about).rejects.toThrow('Not connected');
  });
});
