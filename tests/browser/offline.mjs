// Opening the app with no connection. Uses its own server, so that it can be switched off.
import { checks, open, serve, sleep } from './chrome.mjs';
import { deck } from './deck.mjs';
const server = await serve(8456), c = await open(server.url), t = checks('offline');
await c.until('navigator.serviceWorker.controller', 'the offline copy', 12000);
await c.click('Start a notebook'); await c.until('window.doc && doc.ink(doc.pages[0].id)');
await c.draw(c.line(500, 300, 800, 330), 160); await sleep(300);
const id = await c.js('doc.ink(doc.pages[0].id)[0].rec.id');
server.stop(); await sleep(300);
t.ok('there really is no connection', await c.js(`fetch('/missing.js', { cache: 'no-store' }).then(() => false, () => true)`));
// After an update, a window still on the version before can load the parts it hadn't used yet: they are kept until the next one.
await c.js(`caches.open('inkove-0-before').then(k => k.put('./assets/from-before.js', new Response('export default 7', { headers: { 'content-type': 'text/javascript' } })))`);
t.ok('a part of the version before still loads', await c.js(`import('./assets/from-before.js').then(m => m.default, e => String(e))`) === 7);
await c.js('delete window.doc; location.reload()'); await sleep(500);
await c.until('window.doc && doc.ink(doc.pages[0].id)', 'the app to open offline');
t.ok('the same notebook reopens offline', await c.js('doc.ink(doc.pages[0].id)[0].rec.id') === id);
await c.draw(c.line(500, 400, 800, 430), 160); await sleep(200);
t.ok('writing works offline', await c.js('doc.ink(doc.pages[0].id).length') === 2);
await c.pick('Import', [await deck('Offline.pdf', 2)]); await c.until('doc.pages[0].slide && surface.views[0].canvas', 'a PDF added offline', 12000);
const blue = await c.js(`(() => { const v = surface.views[0]; return [...v.canvas.getContext('2d').getImageData(830 * v.res, 420 * v.res, 1, 1).data].join(); })()`);
t.ok('PDFs can be added and shown offline', blue === '33,117,201,255', blue);
t.ok('nothing is loaded from other websites', await c.js(`performance.getEntriesByType('resource').every(r => r.name.startsWith(location.origin))`));
await c.js(`location.href = './privacy.html'`); await sleep(500);
await c.until(`document.title.startsWith('Privacy')`, 'the privacy page offline');
t.ok('the privacy page opens offline, and not the app', await c.js(`!!document.querySelector('h1') && document.querySelector('h1').textContent === 'Privacy'`));
for (const to of ['./index.html', './']) {
  await c.js(`location.href = '${to}'`); await sleep(500);
  await c.until('document.querySelector(".app")', `the app again, from ${to}`);
}
t.ok('the app itself still opens offline, from either address', true);
const failed = t.done(c.errors); await c.close(); process.exit(failed ? 1 : 0);
