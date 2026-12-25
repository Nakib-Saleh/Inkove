// While a page or a notebook takes long to open, the screen says so: it is never just empty.
import { checks, open, sleep } from './chrome.mjs';
const c = await open(process.argv[2]), t = checks('opening');
process.on('uncaughtException', async e => { console.log(e.stack); await c.shot('opening-failed.png'); t.done(c.errors); process.exit(1); });
/** Keeps one part of the storage busy for a while, the way a long save of something else does. */
const hold = (store, ms) => c.js(`void new Promise(done => { const r = indexedDB.open('interleaf'); r.onsuccess = () => {
  const db = r.result, tx = db.transaction('${store}', 'readwrite'), s = tx.objectStore('${store}'), until = performance.now() + ${ms};
  const spin = () => { if (performance.now() < until) s.count().onsuccess = spin; };
  spin(); tx.oncomplete = tx.onabort = () => { db.close(); done(); };
}; }), 0`);
const says = () => c.js(`document.querySelector('.opening')?.textContent ?? ''`);

await c.click('New page'); await c.until('window.page', 'a page'); await c.js('page.focus()'); await c.type('A page to open again'); await sleep(1200);
const pageId = await c.js('page.id');
await c.js(`location.hash = '#/'`); await sleep(500);
await c.click('New notebook'); await c.until('window.surface && window.doc', 'a notebook'); await sleep(800);
const bookId = await c.js('doc.id');
await c.js(`location.hash = '#/'`); await sleep(300);
// Nothing kept in memory: both are read from the storage again
await c.js('location.reload()'); await sleep(500); await c.until(`document.querySelector('.app')`, 'the app again'); await sleep(1000);

await hold('pages', 9500);
await c.js(`delete window.doc; location.hash = '#/notebook/${bookId}'`);
await sleep(250);
t.ok('a quick opening shows nothing in between', await says() === '', await says());
await sleep(800);
t.ok('a notebook that takes long to open says so', await says() === 'Opening…', await says());
await sleep(7600);
t.ok('after a long while it offers to open Inkove again', /taking long to open/.test(await says()) && await c.js(`!!document.querySelector('.opening button')`), await says());
await c.until(`window.doc && doc.id === '${bookId}' && window.surface`, 'the notebook once the storage answers', 10000);
t.ok('the message goes once the notebook is open', await says() === '', await says());
await sleep(500);

await hold('docs', 1800);
await c.js(`window.page = null; location.hash = '#/page/${pageId}'`);
await sleep(1000);
t.ok('a page that takes long to open says so', await says() === 'Opening…', await says());
t.ok('the page is not open before the storage answers', !await c.js('window.page'));
await c.until('window.page', 'the page once the storage answers', 10000); await sleep(100);
t.ok('the message goes once the page is open', await says() === '', await says());
t.ok('the page has what was written on it', await c.js('page.view.state.doc.textContent') === 'A page to open again', await c.js('page.view.state.doc.textContent'));
const failed = t.done(c.errors); await c.close(); process.exit(failed ? 1 : 0);
