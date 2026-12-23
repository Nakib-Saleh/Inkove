// People already have notes from before PDFs were added. They must all still be there after the update.
import { checks, open, sleep } from './chrome.mjs';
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
// A later version in another tab must not hang or lose anything.
const newer = c.js(`new Promise((ok, no) => { const q = indexedDB.open('interleaf', 7); q.onsuccess = () => { q.result.close(); ok(true); }; q.onblocked = () => no(new Error('blocked')); q.onerror = () => no(q.error); })`);
t.ok('a newer tab is not kept waiting', await newer); await sleep(150);
t.ok('and this one asks to be reloaded', await c.js(`document.body.innerText.includes('updated in another tab')`));
const failed = t.done(c.errors); await c.close(); process.exit(failed ? 1 : 0);
