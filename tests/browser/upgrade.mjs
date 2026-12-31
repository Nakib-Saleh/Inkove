// People already have notes from before PDFs were added. They must all still be there after the update.
import { checks, kept, open, sleep, stored } from './chrome.mjs';
import { deck } from './deck.mjs';
const c = await open(process.argv[2]), t = checks('upgrade');
const db = body => c.js(`new Promise((ok, no) => { const q = indexedDB.open('interleaf'); q.onerror = () => no(q.error); q.onsuccess = () => { const d = q.result; ${body} }; })`);
// Leave the app, then make a library the way version 1 stored it.
await c.send('Page.navigate', { url: new URL('icon.svg', process.argv[2]).href }); await sleep(400);
await c.js(`new Promise((ok, no) => { const gone = indexedDB.deleteDatabase('interleaf'); gone.onerror = gone.onblocked = () => no(new Error('still open')); gone.onsuccess = () => {
  const q = indexedDB.open('interleaf', 1);
  q.onupgradeneeded = () => { const d = q.result; d.createObjectStore('items', { keyPath: 'id' }); d.createObjectStore('pages', { keyPath: 'id' }).createIndex('notebook', 'notebook'); d.createObjectStore('strokes', { keyPath: 'id' }).createIndex('page', 'page'); };
  q.onsuccess = () => { const x = q.result.transaction(['items', 'pages', 'strokes'], 'readwrite'), paper = { pattern: 'lined', color: 'white' };
    x.objectStore('items').put({ id: 'n1', kind: 'notebook', parent: null, title: 'Old notes', order: 1, created: 1, updated: 1, trashed: null, paper });
    x.objectStore('pages').put({ id: 'p1', notebook: 'n1', order: 1, w: 794, h: 1123, paper });
    for (let i = 0; i < 40; i++) x.objectStore('strokes').put({ id: 's' + i, page: 'p1', order: i, pen: 'ball', color: '#1f1f1f', size: 1.3, pts: new Float32Array([100, 100 + i * 9, 1.3, 300, 104 + i * 9, 1.3]) });
    x.oncomplete = () => { q.result.close(); ok(); }; }; }; })`);
await c.send('Page.navigate', { url: `${process.argv[2]}#/notebook/n1` }); await c.until('window.doc && doc.ink("p1")', 'the old notebook', 9000);
t.ok('old notes open after the update', await c.js(`doc.ink('p1').length === 40 && document.querySelector('.name').value === 'Old notes'`));
await c.draw(c.line(500, 300, 800, 330), 160); await sleep(200);
t.ok('old notes, and the stroke just added, are ready to sync', await db(`const r = d.transaction('meta').objectStore('meta').getAll(); r.onsuccess = () => { d.close(); ok(r.result.filter(m => m.p).length); };`) === 43);
t.ok('and can be added to', await db(`const r = d.transaction('strokes').objectStore('strokes').count(); r.onsuccess = () => { d.close(); ok(r.result); };`) === 41);
await c.pick('Import', [await deck('New.pdf', 2)]); await c.until('doc.pages[0].slide', 'the slides', 15000);
t.ok('PDFs work next to them', true);

// PDFs from before they were files of their own: what is in them is in the database. Made from the library that is here now.
const [pdf] = await kept(c), slides = (await c.js('location.hash')).slice(2), look = `(() => { const s = document.querySelector('.sheet canvas'), o = document.createElement('canvas'); if (!s?.width) return ''; o.width = o.height = 1; o.getContext('2d').drawImage(s, s.width * 0.86, s.height * 0.78, 1, 1, 0, 0, 1, 1); return [...o.getContext('2d').getImageData(0, 0, 1, 1).data.slice(0, 3)].join(); })()`;
await c.until(`${look} === '33,117,201'`, 'the first slide');
await c.send('Page.navigate', { url: new URL('icon.svg', process.argv[2]).href }); await sleep(400);
await c.js(`(async () => {
  const done = q => new Promise((ok, no) => { q.onsuccess = () => ok(q.result); q.onerror = q.onblocked = () => no(q.error ?? new Error('blocked')); }), now = await done(indexedDB.open('interleaf')), all = {}, dir = await navigator.storage.getDirectory();
  const stores = ['items', 'pages', 'strokes', 'docs', 'texts', 'meta', 'bases', 'boxes', 'stickers', 'thumbs'];
  for (const s of [...stores, 'stored']) all[s] = await done(now.transaction(s).objectStore(s).getAll());
  all.files = await Promise.all(all.stored.map(async ({ id, name }) => ({ id, name, data: await (await (await (await dir.getDirectoryHandle('files')).getFileHandle(id)).getFile()).arrayBuffer() })));
  now.close(); await done(indexedDB.deleteDatabase('interleaf')); await dir.removeEntry('files', { recursive: true });
  const q = indexedDB.open('interleaf', 6);
  q.onupgradeneeded = () => { for (const s of [...stores, 'files']) { const o = q.result.createObjectStore(s, { keyPath: s === 'meta' ? 'k' : 'id' }), index = { pages: 'notebook', strokes: 'page', boxes: 'page' }[s]; if (index) o.createIndex(index, index); if (s === 'meta') o.createIndex('pending', 'p'); } };
  const old = await done(q), x = old.transaction([...stores, 'files'], 'readwrite');
  for (const s of [...stores, 'files']) for (const r of all[s]) x.objectStore(s).put(r);
  await new Promise(r => { x.oncomplete = r; }); old.close();
})()`);
await c.send('Page.navigate', { url: `${process.argv[2]}#/${slides}` }); await c.until(`window.doc?.pages[0].slide && ${look} === '33,117,201'`, 'the slides of the old PDF', 15000);
const inside = await stored(c);
t.ok('an old PDF still shows, and stays where it is', inside.inside.length === 1 && !inside.all.length && JSON.stringify((await kept(c))[0]) === JSON.stringify(pdf), JSON.stringify([inside, pdf]));
await c.js(`location.hash = '#/'`); await sleep(300); await c.click('Actions for New'); await c.click('Move to trash'); await c.js(`location.hash = '#/trash'`); await sleep(200);
await c.click('Delete New forever'); await c.click('Delete forever'); await sleep(400);
t.ok('and goes with its notebook', !(await kept(c)).length, JSON.stringify(await kept(c)));
await c.js(`location.hash = '#/notebook/n1'`); await c.until('window.doc?.ink("p1")?.length === 41', 'the old notebook again');
// A later version in another tab must not hang or lose anything.
const newer = c.js(`new Promise((ok, no) => { const q = indexedDB.open('interleaf', 8); q.onsuccess = () => { q.result.close(); ok(true); }; q.onblocked = () => no(new Error('blocked')); q.onerror = () => no(q.error); })`);
t.ok('a newer tab is not kept waiting', await newer); await sleep(150);
t.ok('and this one asks to be reloaded', await c.js(`document.body.innerText.includes('updated in another tab')`));
// What it still reads in the background then fails with the same message, as it should.
const failed = t.done(c.errors.filter(e => !/updated in another tab/.test(e))); await c.close(); process.exit(failed ? 1 : 0);
