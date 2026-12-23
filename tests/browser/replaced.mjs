// A part of the app whose file is gone, because a newer version replaced it: a message, and never an empty screen.
import { checks, open, serve, sleep } from './chrome.mjs';
const server = await serve(8463), c = await open(server.url), t = checks('replaced');
process.on('uncaughtException', async e => { console.log(e.stack ?? e.message); t.done(c.errors); server.stop(); await c.close(); process.exit(1); });
await c.until('navigator.serviceWorker.controller', 'the offline copy', 12000);
await c.click('Start a notebook'); await c.until('window.surface && doc.ink(doc.pages[0].id)', 'the notebook');
await c.draw(c.line(500, 300, 800, 330), 160); await sleep(1800);
// Only what is on the screen already stays, as after an update.
await c.js(`caches.keys().then(ks => Promise.all(ks.map(async k => { const cache = await caches.open(k); for (const r of await cache.keys()) if (/(PaperMenu|Stickers|Typing|LinkedFrom)[^/]*\\.js/.test(r.url)) await cache.delete(r); })))`);
server.stop(); await c.send('Network.enable'); await c.send('Network.clearBrowserCache'); await sleep(300);
const fine = async what => {
  await c.until('!document.querySelector(".notebook") || document.querySelector(".toast")', `an answer to ${what}`);
  t.ok(`${what}: the notebook stays, with a message`, await c.js(`!!document.querySelector('.notebook') && document.querySelector('.toast')?.textContent.includes('could not be loaded')`), await c.js('document.body.innerText.slice(0, 200)'));
  await c.click('Close'); t.ok(`${what}: the message closes`, await c.js('!document.querySelector(".toast")'));
};
await c.click('Paper'); await fine('Paper');
await c.click('Paper'); await fine('Paper again');
await c.click('More tools'); await c.click('Stickers'); await fine('Stickers');
for (const y of [600, 700]) {
  await c.mouse('mousePressed', 500, y); await sleep(20); await c.mouse('mouseReleased', 500, y); await fine(`A click to type at ${y}`);
  t.ok('no hidden field keeps the keyboard', await c.js('document.activeElement === document.body && !document.querySelector("body > textarea")'));
}
await c.draw(c.line(500, 400, 800, 430), 160); await sleep(200);
t.ok('writing goes on', await c.js('doc.ink(doc.pages[0].id).length') === 2);
const failed = t.done(c.errors.filter(e => !/dynamically imported module|preload/i.test(e))); await c.close(); process.exit(failed ? 1 : 0);
