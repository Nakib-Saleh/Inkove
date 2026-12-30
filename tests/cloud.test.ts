// Syncing through Drive: how much goes up, and that nothing is lost when something there or here is gone.
import { gunzipSync, gzipSync, strFromU8, strToU8 } from 'fflate';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { database, save, saved } from '../src/data/db';
import { saveDoc } from '../src/data/docs';
import { saveWith, storedFile } from '../src/data/files';
import { create, destroy } from '../src/data/library';
import { idFor, newId, type DocJson, type PageRec, type StrokeRec } from '../src/data/types';
import { CloudSync } from '../src/sync/cloud';
import { device } from '../src/sync/clock';
import { collect, pendingKeys, type Rec } from '../src/sync/store';

/* ---------- a stand-in for Drive ---------- */
interface There { id: string; name: string; data: Uint8Array; modifiedTime: string }
let drive = new Map<string, There>(), up: [string, number][] = [], down: string[] = [], lists: string[] = [];
/** What goes wrong. `before` runs before each answer. */
let before: (method: string, path: string) => Response | void = () => {};
const DAY = 864e5, uploads = new Map<string, string>();
let tick = 0;
const put = (name: string, data: Uint8Array) => { const id = `d${++tick}`, f = { id, name, data, modifiedTime: new Date(Date.now() + tick % 1000).toISOString() }; drive.set(id, f); return f; };
const about = (f: There) => ({ id: f.id, name: f.name, modifiedTime: f.modifiedTime, size: String(f.data.length) });
const json = (v: unknown) => new Response(JSON.stringify(v));
vi.stubGlobal('location', { origin: 'https://drive.test', pathname: '/' });
vi.stubGlobal('fetch', async (address: string, init: RequestInit = {}) => {
  const url = new URL(address), path = url.pathname.replace('/fake-drive', ''), method = init.method ?? 'GET', id = path.match(/\/files\/(\w+)$/)?.[1], f = id ? drive.get(id) : undefined, wrong = before(method, path);
  if (wrong) return wrong;
  if (path === '/drive/v3/files') {
    const q = url.searchParams.get('q') ?? '', names = [...q.matchAll(/name = '([^']*)'/g)].map(m => m[1]), after = q.match(/modifiedTime > '([^']*)'/)?.[1];
    lists.push(names.length ? 'names' : after ? 'new' : 'all');
    return json({ files: [...drive.values()].filter(x => names.length ? names.includes(x.name) : !after || x.modifiedTime > after).map(about) });
  }
  if (path === '/upload/drive/v3/files') { const at = `s${++tick}`; uploads.set(at, (JSON.parse(init.body as string) as { name: string }).name); return new Response('', { headers: { Location: `https://drive.test/fake-drive/session/${at}` } }); }
  if (path.startsWith('/session/')) { const data = new Uint8Array(await new Response(init.body).arrayBuffer()), name = uploads.get(path.slice(9))!; up.push([name, data.length]); return json(about(put(name, data))); }
  if (!f) return new Response('gone', { status: 404 });
  if (method === 'DELETE') { drive.delete(f.id); return new Response(null, { status: 204 }); }
  down.push(f.name);
  return new Response(f.data as BodyInit);
});
const packed = (by: string, recs: Rec[]) => gzipSync(strToU8(JSON.stringify({ device: by, recs })));
const recsIn = (f: There) => (JSON.parse(strFromU8(gunzipSync(f.data))) as { recs: Rec[] }).recs;
const logs = (by = device) => [...drive.values()].filter(f => f.name.startsWith(`log-${by}-`)).sort((a, b) => a.name < b.name ? -1 : 1);
const endOf = (f: There) => f.name.split('-').slice(3).join('-');
/** The latest that Drive has of every record. */
const latest = () => { const out = new Map<string, Rec>(); for (const f of drive.values()) if (/^(log|snap)-/.test(f.name)) for (const r of recsIn(f)) if ((out.get(r.k)?.c ?? '') <= r.c) out.set(r.k, r); return out; };
/** Drive has everything that is here, as it is here. */
const complete = async () => {
  const there = latest();
  for (const m of await (await database()).getAll('meta')) expect(there.get(m.k)?.c, m.k).toBe(m.c);
};

/* ---------- notes ---------- */
const stroke = (page: string, n: number, points = 40): StrokeRec => ({ id: newId(), page, tool: 'pen', color: '#111', size: 2, order: n, bbox: [0, 0, 10, 10], pts: Float32Array.from({ length: points * 3 }, () => Math.random() * 800) }) as unknown as StrokeRec;
const write = async (...list: StrokeRec[]) => { await save(['strokes'], tx => { for (const s of list) void tx.objectStore('strokes').put(s); }); };
const text = (...lines: string[]): DocJson => ({ type: 'doc', content: lines.map(line => ({ type: 'paragraph', content: [{ type: 'text', text: line }] })) });
const other = (n: number) => `${(Date.now() + n).toString(36).padStart(9, '0')}0000.other`;
const stamp = (n: number) => (Date.now() + n).toString(36).padStart(9, '0');
const theirs = (n: number, page = 'p'): Rec => ({ k: `s/other${n}`, c: other(n), v: { ...stroke(page, n, 3), id: `other${n}`, pts: [1, 2, 3] } });

const STORES = ['items', 'pages', 'strokes', 'docs', 'texts', 'meta', 'bases', 'boxes', 'stickers', 'files', 'stored', 'thumbs'] as const;
const forgetNotes = async () => { await saved(); const db = await database(); for (const s of STORES) await db.clear(s); };
const CLOUD = ['drive-read', 'drive-again', 'drive-unused', 'drive-cleaned'];
let cloud: CloudSync;
/** The app is opened. */
const opened = () => { Object.defineProperty(performance, 'timeOrigin', { get: () => openedAt, configurable: true }); openedAt = Date.now(); return cloud = new CloudSync(); };
let openedAt = 0, year = 2027;   // a year for each test, as the clock for changes never goes back
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(`${year++}-01-10T10:00:00Z`) });
  await forgetNotes();
  drive = new Map(); up = []; down = []; lists = []; before = () => {};
  localStorage.setItem('cloud', 'trial'); for (const k of CLOUD) localStorage.removeItem(k);
  opened();
});
const later = (ms: number) => vi.setSystemTime(Date.now() + ms);
const rounds = async (n: number, change: (i: number) => Promise<unknown>) => { for (let i = 0; i < n; i++) { await change(i); later(20_000); await cloud.round(); } };
const sent = (from = 0) => up.slice(from).reduce((n, [, size]) => n + size, 0);

describe('what goes up', () => {
  it('is what changed, and never everything again', async () => {
    const page = newId(), old = Array.from({ length: 1000 }, (_, i) => stroke(page, i));
    await write(...old); await cloud.round();
    const library = sent(), from = up.length;
    expect(library).toBeGreaterThan(300_000);
    await rounds(90, i => write(stroke(page, 2000 + i)));
    expect(sent(from)).toBeLessThan(library * .25);   // 90 strokes, each twice
    const keys = new Set(old.map(s => `s/${s.id}`)), again = [...drive.values()].filter(f => f.name.startsWith('log-')).flatMap(recsIn).filter(r => keys.has(r.k));
    expect(again.length).toBe(1000);   // those are there once
    expect(logs().length).toBeLessThan(45); expect(await pendingKeys()).toEqual([]);
    await complete();
  }, 60_000);
  it('small logs are joined into one with the latest of each record', async () => {
    const a = stroke('p', 1, 4), b = stroke('p', 2, 4);
    await write(a, b); await cloud.round();
    await rounds(39, i => write({ ...a, order: i }));
    expect(logs().length).toBe(40);
    await rounds(1, () => write({ ...a, order: 39 }));
    expect(logs().map(endOf)).toEqual(['1']);
    const recs = recsIn(logs()[0]); expect(recs.length).toBe(2); expect(recs.map(r => (r.v as StrokeRec).order).sort()).toEqual([2, 39]);
    await complete();
  }, 60_000);
  it('joined logs are joined once more, and then stay', async () => {
    await write(stroke('p', 1, 4)); await cloud.round();
    for (let i = 0; i < 12; i++) put(`log-${device}-${stamp(i)}-1`, packed(device, [{ k: `s/gone${i}`, c: `${stamp(i)}0000.${device}`, d: 1 }]));
    later(20_000); await cloud.round(); expect(logs().length).toBe(13);
    put(`log-${device}-${stamp(12)}-1`, packed(device, [{ k: 's/gone12', c: `${stamp(12)}0000.${device}`, d: 1 }]));
    later(20_000); await cloud.round(); expect(logs().map(endOf).sort()).toEqual(['', '2']);
    expect(recsIn(logs().find(f => endOf(f) === '2')!).length).toBe(13);
    for (let i = 0; i < 50; i++) put(`log-${device}-${stamp(100 + i)}-2`, packed(device, []));
    later(20_000); await cloud.round(); later(3 * 36e5); await cloud.round();
    expect(logs().filter(f => endOf(f) === '2').length).toBe(51);
  });
  it('big logs are left alone', async () => {
    await write(stroke('p', 1, 4)); await cloud.round();
    const big = new Uint8Array(600_000).map(() => Math.random() * 256);
    for (let i = 0; i < 45; i++) put(`log-${device}-${stamp(100 + i)}`, big);
    down = []; later(20_000); await cloud.round();
    expect(down).toEqual([]); expect(logs().length).toBe(46);
  });
  it('middling ones are joined with each other, and not with small ones', async () => {
    await write(stroke('p', 1, 4)); await cloud.round(); up = [];
    const s = stroke('p', 1, 4), many = Array.from({ length: 300 }, (_, i): Rec => ({ k: `s/many${i}`, c: `${stamp(1)}0000.${device}`, v: { ...s, id: `many${i}`, pts: Array.from({ length: 150 }, () => Math.round(Math.random() * 1e6) / 1000) } }));
    for (let i = 0; i < 11; i++) put(`log-${device}-${stamp(100 + i)}`, packed(device, many));   // and later one that was joined from small ones
    expect(logs()[1].data.length).toBeGreaterThan(100_000); expect(logs()[1].data.length).toBeLessThan(500_000);
    await rounds(45, i => write(stroke('p', i, 4))); expect(sent()).toBeLessThan(60_000);
    expect(logs().filter(f => endOf(f) === '2').length).toBe(0);
    put(`log-${device}-${stamp(20)}`, packed(device, many)); later(20_000); await cloud.round();
    expect(logs().filter(f => f.data.length > 100_000).map(endOf)).toEqual(['2']);
  }, 60_000);
  it('what is not here any more stays as the logs have it', async () => {
    await write(stroke('p', 1, 4)); await cloud.round();
    // The storage of this device lost its last minutes: Drive has something that is not here, and something later than what is here.
    const kept = stroke('p', 2, 4); await write(kept); await cloud.round();
    const lost: Rec = { k: 's/lost', c: `${stamp(5)}0000.${device}`, v: { ...stroke('p', 9, 1), id: 'lost', pts: [1, 2, 3] } }, newer: Rec = { k: `s/${kept.id}`, c: `${stamp(9)}0000.${device}`, v: { ...kept, order: 77, pts: [1, 2, 3] } };
    for (let i = 0; i < 45; i++) put(`log-${device}-${stamp(100 + i)}`, packed(device, i === 7 ? [lost] : i === 9 ? [newer] : []));
    later(20_000); await cloud.round();
    expect(logs().length).toBe(1);
    expect(latest().get('s/lost')).toEqual(lost); expect((latest().get(newer.k)!.v as StrokeRec).order).toBe(77);
  });
  it('when joining breaks off, nothing is lost, and it is done another time', async () => {
    const a = stroke('p', 1, 4); await write(a); await cloud.round();
    await rounds(39, i => write(stroke('p', i, 4))); await write(stroke('p', 40, 4));
    let sends = 0; before = (method, path) => method === 'PUT' && path.startsWith('/session/') && ++sends > 1 ? new Response('no', { status: 400 }) : undefined;
    later(20_000); const quiet = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await cloud.round(); expect(logs().length).toBe(41); expect(quiet).toHaveBeenCalledOnce(); await complete();
    down = []; later(20_000); await cloud.round(); expect(down).toEqual([]);   // not again at once
    before = () => {}; later(2 * 36e5);
    // This time it breaks off while the old ones are being removed.
    let n = 0; before = method => method === 'DELETE' && ++n > 10 ? new Response('no', { status: 400 }) : undefined;
    await cloud.round(); expect(logs().length).toBeGreaterThan(10); await complete();
    before = () => {}; later(2 * 36e5); await cloud.round(); await complete(); quiet.mockRestore();
  }, 60_000);
  it('a big typed page has a log of its own, and its next version takes the place of that', async () => {
    const page = create('page', null); await saved();
    await saveDoc(page.id, text('Short')); await cloud.round(); expect(logs().map(endOf)).toEqual(['']);
    const long = 'A long line of a very long page. '.repeat(40);
    for (let i = 0; i < 5; i++) { await saveDoc(page.id, text(...Array<string>(400).fill(long), `Version ${i}`)); later(20_000); await cloud.round(); }
    const own = logs().filter(f => endOf(f)); expect(own.map(endOf)).toEqual([page.id]); expect(JSON.stringify(recsIn(own[0]))).toContain('Version 4');
    await complete();
    await saveDoc(page.id, text('Short again')); later(20_000); await cloud.round();
    expect(logs().filter(f => endOf(f))).toEqual([]); await complete();
  }, 60_000);
});

describe('what comes down', () => {
  const read = async (id: string) => (await database()).get('strokes', id);
  it('a log that was joined with others meanwhile is looked for again', async () => {
    await cloud.round(); const old = [0, 1, 2].map(i => put(`log-other-${stamp(i)}`, packed('other', [theirs(i)])));
    // While it reads the second, the other device joins all three.
    before = (method, path) => { if (method === 'GET' && path.endsWith(old[1].id) && drive.has(old[1].id)) { for (const f of old) drive.delete(f.id); put(`log-other-${stamp(9)}-1`, packed('other', [0, 1, 2].map(i => theirs(i)))); } };
    later(20_000); await cloud.round();
    for (const i of [0, 1, 2]) expect(await read(`other${i}`), `stroke ${i}`).toBeTruthy();
    expect(down.filter(n => n.endsWith('-1')).length).toBe(1);
    before = () => {}; down = []; later(20_000); await cloud.round(); expect(down).toEqual([]);   // each only once
  });
  it('is read in order, a few logs at once, and goes on after a break', async () => {
    await write(stroke('p', 1, 3)); await cloud.round();
    for (let i = 0; i < 20; i++) put(`log-other-${stamp(i)}`, packed('other', [{ ...theirs(0), c: other(i), v: { ...theirs(0).v as object, order: i } }, theirs(i + 1)]));
    let now = 0, most = 0, n = 0;
    const was = globalThis.fetch; vi.stubGlobal('fetch', async (a: string, i?: RequestInit) => { const media = a.includes('alt=media'); if (media) { most = Math.max(most, ++now); await new Promise(r => setTimeout(r, Math.random() * 8)); } try { return await was(a, i); } finally { if (media) now--; } });
    before = (method, path) => method === 'GET' && /files\/\w+$/.test(path) && ++n > 12 ? new Response('broken', { status: 400 }) : undefined;
    later(20_000); await expect(cloud.round()).rejects.toThrow('400');
    expect(most).toBeGreaterThan(2); expect(most).toBeLessThanOrEqual(6);
    before = () => {}; down = []; later(20_000); await cloud.round(); vi.stubGlobal('fetch', was);
    expect(down.length).toBeLessThan(12);
    expect((await read('other0'))!.order).toBe(19); for (let i = 1; i <= 20; i++) expect(await read(`other${i}`)).toBeTruthy();
  });
  it('asks only for what is new, and for everything once an hour', async () => {
    await write(stroke('p', 1, 3)); await cloud.round(); lists = [];
    later(20_000); await cloud.round(); expect(lists).toEqual(['new']);
    put(`log-other-${stamp(0)}`, packed('other', [theirs(1)])); later(20_000); lists = []; await cloud.round();
    expect(await read('other1')).toBeTruthy(); expect(lists).toEqual(['new', 'new']);
    later(36e5); lists = []; await cloud.round(); expect(lists).toEqual(['all']);
  });
  it('asks for everything when Drive does not answer that, or when the newest file is gone', async () => {
    await write(stroke('p', 1, 3)); await cloud.round();
    const newest = put(`log-other-${stamp(5)}`, packed('other', [theirs(1)])); later(20_000); await cloud.round();
    drive.delete(newest.id); put(`log-other-${stamp(6)}-1`, packed('other', [theirs(1), theirs(2)])); lists = []; later(20_000); await cloud.round();
    expect(lists.slice(0, 2)).toEqual(['new', 'all']); expect(await read('other2')).toBeTruthy();
    before = (method, path) => method === 'GET' && path === '/drive/v3/files' && lists.at(-1) !== 'none' && (lists.push('none'), true) ? json({ files: [] }) : undefined;
    put(`log-other-${stamp(7)}`, packed('other', [theirs(3)])); later(20_000); await cloud.round(); expect(await read('other3')).toBeTruthy();
    // Or when it refuses the question.
    const was = globalThis.fetch; vi.stubGlobal('fetch', async (a: string, i?: RequestInit) => a.includes('modifiedTime+%3E') ? new Response('Invalid Value', { status: 400 }) : was(a, i));
    before = () => {}; put(`log-other-${stamp(8)}`, packed('other', [theirs(4)])); lists = []; later(20_000); await cloud.round(); vi.stubGlobal('fetch', was);
    expect(await read('other4')).toBeTruthy(); expect(lists).toEqual(['all', 'all']);
  });
  it('summaries from older versions of the app are read, and what is older than them too', async () => {
    put(`log-other-${stamp(-9)}`, packed('other', [theirs(1)])); put(`snap-other-${stamp(0)}-0`, packed('other', [theirs(2)])); put(`log-other-${stamp(3)}`, packed('other', [theirs(3)]));
    await cloud.round(); for (const i of [1, 2, 3]) expect(await read(`other${i}`), `stroke ${i}`).toBeTruthy();
  });
});

describe('when everything is gone somewhere', () => {
  it('here: it all comes back, also what this device wrote itself', async () => {
    const page = create('page', null), a = stroke('p', 1, 3); await write(a); await saveDoc(page.id, text('Mine')); await cloud.round();
    put(`log-other-${stamp(1)}`, packed('other', [theirs(1)])); later(20_000); await cloud.round();
    await forgetNotes(); opened(); await cloud.round();
    const db = await database(); expect(await db.get('strokes', a.id)).toBeTruthy(); expect(await db.get('strokes', 'other1')).toBeTruthy(); expect((await db.get('docs', page.id))?.doc).toEqual(text('Mine'));
    expect(await pendingKeys()).toEqual([]); const n = up.length; down = [];
    opened(); await cloud.round(); expect(up.length).toBe(n); expect(down).toEqual([]);   // that is it
  });
  it('in Drive: everything goes up again, also what came from other devices, and the PDFs', async () => {
    const data = new Uint8Array(5000).map((_, i) => i * 7).buffer, id = await idFor(data), shot = { ...stroke('p', 1, 1), src: id };
    await saveWith([{ id, name: 'Slide.png', type: 'image/png', data }]); await write(shot); put(`log-other-${stamp(1)}`, packed('other', [theirs(1)]));
    await cloud.round(); expect([...drive.values()].some(f => f.name === `file-${id}`)).toBe(true);
    drive.clear(); later(20_000); await cloud.round();
    await complete(); expect(latest().has('s/other1')).toBe(true); expect([...drive.values()].some(f => f.name === `file-${id}`)).toBe(true);
  });
  it('another account gets what it does not have, and nothing twice', async () => {
    const a = stroke('p', 1, 3); await write(a); put(`log-other-${stamp(1)}`, packed('other', [theirs(1), theirs(2)])); await cloud.round(); await complete();
    // The other account has one of these, a later version of another, and something else.
    drive.clear(); put(`log-other-${stamp(1)}`, packed('other', [theirs(1), { ...theirs(2), c: other(50) }, theirs(3)])); up = [];
    opened(); later(20_000); await cloud.round();
    expect(logs().flatMap(recsIn).map(r => r.k)).toEqual([`s/${a.id}`]); await complete(); expect(await (await database()).get('strokes', 'other3')).toBeTruthy();
  });
  it('comparing goes on after a break, without sending what is there', async () => {
    await write(stroke('p', 1, 3)); await cloud.round(); drive.clear();
    for (let i = 0; i < 9; i++) put(`log-other-${stamp(i)}`, packed('other', [theirs(i)]));
    let n = 0; before = (method, path) => method === 'GET' && /files\/\w+$/.test(path) && ++n > 4 ? new Response('broken', { status: 400 }) : undefined;
    up = []; opened(); await expect(cloud.round()).rejects.toThrow('400'); expect(up).toEqual([]);
    before = () => {}; down = []; opened(); await cloud.round(); expect(down.length).toBeLessThan(9); expect(logs().flatMap(recsIn).length).toBe(1); await complete();
  });
});

describe('pictures and PDFs that nothing shows any more', () => {
  const shown = async (n: number) => { const data = new Uint8Array(3000).map((_, i) => i * n).buffer, id = await idFor(data); await saveWith([{ id, name: `${n}.png`, type: 'image/png', data }]); return id; };
  const has = (id: string) => [...drive.values()].filter(f => f.name.startsWith(`file-${id}`)).map(f => f.name).sort();
  const day = async () => { later(DAY); opened(); await cloud.round(); };
  it('leave Drive after sixty days, and the others stay', async () => {
    const [a, b] = [await shown(3), await shown(5)], one = { ...stroke('p', 1, 1), src: a }, two = { ...stroke('p', 2, 1), src: b };
    await write(one, two); await cloud.round(); expect(has(a)).toEqual([`file-${a}`, `file-${a}.json`]);
    put(`file-${a}`, new Uint8Array(3000));   // two devices sent it at the same moment
    await save(['strokes'], tx => void tx.objectStore('strokes').delete(one.id));
    for (let i = 0; i < 60; i++) await day();
    expect(has(a).length).toBe(3); await day(); expect(has(a)).toEqual([]); expect(has(b).length).toBe(2); expect(await storedFile(b)).toBeTruthy();
  }, 60_000);
  it('stay when a note shows them again, and then the count starts from the beginning', async () => {
    const a = await shown(7), one = { ...stroke('p', 1, 1), src: a }, page: PageRec = { id: newId(), notebook: 'n', order: 1, w: 10, h: 10, paper: { pattern: 'plain', color: 'white', file: await shown(9) } } as unknown as PageRec;
    await write(one); await save(['pages'], tx => void tx.objectStore('pages').put(page)); await cloud.round();
    await save(['strokes'], tx => void tx.objectStore('strokes').delete(one.id)); for (let i = 0; i < 50; i++) await day();
    await write(one); await day(); await save(['strokes'], tx => void tx.objectStore('strokes').delete(one.id)); for (let i = 0; i < 59; i++) await day();
    expect(has(a).length).toBe(2);
  }, 60_000);
  it('are not judged by an app that was left open, nor when there are no notes at all', async () => {
    const a = await shown(11), one = { ...stroke('p', 1, 1), src: a }, b = await shown(13), two = { ...stroke('p', 1, 1), src: b }; await write(one, two); await cloud.round();
    await save(['strokes'], tx => void tx.objectStore('strokes').delete(one.id));
    for (let i = 0; i < 70; i++) { later(DAY); await cloud.round(); }
    expect(has(a).length).toBe(2);
    await save(['strokes'], tx => void tx.objectStore('strokes').delete(two.id)); for (let i = 0; i < 70; i++) await day();
    expect(has(a).length + has(b).length).toBe(4);
  }, 60_000);
});

describe('pictures and PDFs going up', () => {
  const add = async (n: number, bytes = 4000) => { const data = new Uint8Array(bytes).map((_, i) => i * n).buffer, id = await idFor(data); await saveWith([{ id, name: `${n}.png`, type: 'image/png', data }]); await write({ ...stroke('p', n, 1), src: id }); cloud.send(id); return id; };
  const there = (id: string) => [...drive.values()].some(f => f.name === `file-${id}`);
  it('make way for the notes', async () => {
    await cloud.round(); for (let i = 1; i <= 5; i++) await add(i);
    before = (method, path) => { if (method === 'PUT' && /^file-\w+$/.test(uploads.get(path.slice(9)) ?? '')) later(9000); };   // each takes nine seconds
    await cloud.round(); expect(up.filter(([n]) => /^file-\w+$/.test(n)).length).toBe(2); expect(cloud.more).toBe(true);
    put(`log-other-${stamp(0)}`, packed('other', [theirs(1)])); await write(stroke('p', 9, 1)); await cloud.round();
    expect(await (await database()).get('strokes', 'other1')).toBeTruthy(); expect(await pendingKeys()).toEqual([]); expect(cloud.more).toBe(true);
    await cloud.round(); expect(cloud.more).toBe(false); expect(up.filter(([n]) => /^file-\w+$/.test(n)).length).toBe(5);
  });
  it('one that can not go up is tried less and less often, and the others go', async () => {
    await cloud.round(); const bad = await add(1, 9000), good = await add(2);
    let tries = 0; before = (method, path) => method === 'PUT' && uploads.get(path.slice(9)) === `file-${bad}` && ++tries ? new Response('broken', { status: 400 }) : undefined;
    await expect(cloud.round()).rejects.toThrow('400'); expect(there(good)).toBe(true);
    for (let i = 0; i < 180; i++) { later(20_000); await cloud.round().catch(() => {}); }
    expect(tries).toBeGreaterThan(4); expect(tries).toBeLessThan(8);   // in an hour, after 1, 2, 4, 8, 16 and 32 minutes
    const next = await add(3); later(20_000); await expect(cloud.round()).rejects.toThrow('400'); expect(there(next)).toBe(true); expect(await pendingKeys()).toEqual([]);
    before = () => {}; const n = tries; cloud.hurry(); await cloud.round(); expect(there(bad)).toBe(true); expect(tries).toBe(n);
  });
  it('what came from another device goes up from there, or from here if it is still missing a day later', async () => {
    await cloud.round(); const data = new Uint8Array(4000).map((_, i) => i * 17).buffer, id = await idFor(data);
    await saveWith([{ id, name: 'Slides.pdf', data, got: true }]); await write({ ...stroke('p', 1, 1), src: id }); cloud.send(id);
    for (let i = 0; i < 5; i++) { later(20_000); await cloud.round(); } expect(there(id)).toBe(false); expect(cloud.more).toBe(false);
    opened(); await cloud.round(); expect(there(id)).toBe(false);   // not when the app starts again either
    later(DAY); await cloud.round(); expect(there(id)).toBe(true);
    // One that is added here goes up at once, also when it had come before.
    drive.clear(); later(20_000); await cloud.round(); expect(there(id)).toBe(true); drive.clear();
    await saveWith([{ id, name: 'Slides.pdf', data, got: true }]); await saveWith([{ id, name: 'Slides.pdf', data }]); opened(); later(20_000); await cloud.round(); expect(there(id)).toBe(true);
  });
  it('when Drive is full, it says so and does not try four times', async () => {
    await cloud.round(); await add(1); let asked = 0;
    before = (method, path) => method === 'POST' && path === '/upload/drive/v3/files' && ++asked ? new Response(JSON.stringify({ error: { errors: [{ reason: 'storageQuotaExceeded' }], code: 403 } }), { status: 403 }) : undefined;
    later(20_000); await expect(cloud.round()).rejects.toThrow('Google Drive is full'); expect(asked).toBe(1); expect((await pendingKeys()).length).toBe(1);
    before = () => {}; later(60_000); await cloud.round(); expect(await pendingKeys()).toEqual([]); await complete();
  });
});

it('a notebook deleted here is deleted on a device that joins later', async () => {
  const book = create('notebook', null); await saved(); await cloud.round();
  await destroy([book.id]); await saved(); later(20_000); await cloud.round();
  expect(latest().get(`i/${book.id}`)?.d).toBe(1); expect((await collect([`i/${book.id}`]))[0].d).toBe(1);
});
