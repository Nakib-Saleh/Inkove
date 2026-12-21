// Opening the app with no connection. Uses its own server, so that it can be switched off.
import { checks, open, serve, sleep } from './chrome.mjs';
const server = await serve(8456), c = await open(server.url), t = checks('offline');
await c.until('navigator.serviceWorker.controller', 'the offline copy', 12000);
await c.click('Start a notebook'); await c.until('window.doc && doc.ink(doc.pages[0].id)');
await c.draw(c.line(500, 300, 800, 330), 160); await sleep(300);
const id = await c.js('doc.ink(doc.pages[0].id)[0].rec.id');
server.stop(); await sleep(300);
t.ok('there really is no connection', await c.js(`fetch('/missing.js', { cache: 'no-store' }).then(() => false, () => true)`));
await c.js('delete window.doc; location.reload()'); await sleep(500);
await c.until('window.doc && doc.ink(doc.pages[0].id)', 'the app to open offline');
t.ok('the same notebook reopens offline', await c.js('doc.ink(doc.pages[0].id)[0].rec.id') === id);
await c.draw(c.line(500, 400, 800, 430), 160); await sleep(200);
t.ok('writing works offline', await c.js('doc.ink(doc.pages[0].id).length') === 2);
t.ok('nothing is loaded from other websites', await c.js(`performance.getEntriesByType('resource').every(r => r.name.startsWith(location.origin))`));
const failed = t.done(c.errors); await c.close(); process.exit(failed ? 1 : 0);
