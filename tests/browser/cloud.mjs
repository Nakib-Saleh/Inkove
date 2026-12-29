// Slow sync through Drive, for devices that are apart, and finding each other through Drive.
// The trial server stands in for Google Drive.
import { checks, kept, open, serve, sleep } from './chrome.mjs';
const server = await serve(8468, { signal: true }), t = checks('cloud');
const a = await open(server.url), c = await open(server.url);
const fail = async e => { console.log(e.stack); t.done([...a.errors, ...c.errors]); await Promise.all([a.close(), c.close()]); server.stop(); process.exit(1); };
process.on('uncaughtException', fail); process.on('unhandledRejection', fail);
// Apart: no direct connection. Devices only find each other through Drive.
const setUp = async (x, name, more = '') => { await x.js(`localStorage.setItem('device-name', '${name}'); localStorage.setItem('sync-fast', 'off'); localStorage.setItem('sync-find', 'drive'); ${more} location.reload()`); await x.until('document.querySelector("#root > :not(.before-app)")', 'the app again', 15000); };
await setUp(a, 'Laptop', `localStorage.setItem('cloud', 'trial');`); await setUp(c, 'iPad');
const syncNow = async x => { await x.click('Settings and backup'); await x.click('Sync now'); await x.until(`document.querySelector('.sync-line small')?.textContent.includes('Synced')`, 'the sync round', 15000); await x.click('Done'); };

/* ---------- what is on one device goes up ---------- */
await a.click('New notebook'); await a.until('window.doc && doc.ink(doc.pages[0].id)', 'the notebook');
await a.click('Notebook name'); await a.type('Chemistry'); await a.key('Enter');
await a.draw(u => [500 + 260 * u, 260 + 30 * Math.sin(u * 12)], 250); await sleep(200);
await a.js(`(async () => { const cv = document.createElement('canvas'); cv.width = 300; cv.height = 200; cv.getContext('2d').fillRect(0, 0, 300, 200); const f = new File([await new Promise(r => cv.toBlob(r, 'image/png'))], 'black.png', { type: 'image/png' }); const d = new DataTransfer(); d.items.add(f); dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); })()`);
await a.until(`doc.ink(doc.pages[0].id).length === 2`, 'the picture'); await sleep(300);
await a.click('New page'); await a.until('window.layer?.view && window.page', 'the page'); await sleep(100);
await a.js(`document.querySelector('.text-title').focus()`); await a.type('Reactions'); await sleep(60);
await a.js(`page.focus()`); await a.type('Acids and bases.'); await a.key('Enter'); await a.type('Salts.'); await sleep(800);
const pageId = await a.js('page.id');
await syncNow(a);
t.ok('the sidebar says it synced', await a.js(`document.querySelector('.sync-state')?.textContent.startsWith('Synced')`));

/* ---------- and comes down on a device that joins later ---------- */
await c.click('Settings and backup'); await c.click('Use the test Drive on this laptop');
await c.until(`document.querySelector('.sync-line small')?.textContent.includes('Synced')`, 'the first round on the new device', 15000);
await c.click('Done');
await c.until(`[...document.querySelectorAll('.tree a')].some(x => x.textContent.includes('Chemistry')) && [...document.querySelectorAll('.tree a')].some(x => x.textContent.includes('Reactions'))`, 'the library on the new device', 5000);
t.ok('a device that joins gets the whole library', true);
const book = await a.js(`[...document.querySelectorAll('.tree a')].find(x => x.textContent.includes('Chemistry')).getAttribute('href')`);
await c.js(`location.hash = ${JSON.stringify(book)}`); await c.until(`window.doc && doc.ink(doc.pages[0].id)?.length === 2`, 'the notebook with its ink', 5000);
const src = await c.js(`doc.ink(doc.pages[0].id).find(i => i.rec.src).rec.src`);
for (const end = Date.now() + 6000; Date.now() < end && !(await kept(c)).some(f => f[0] === src);) await sleep(60);   // it follows a moment after the notebook
t.ok('with its ink and the pasted picture', JSON.stringify(await kept(c)) === JSON.stringify(await kept(a)), JSON.stringify(await kept(c)));
await c.js(`location.hash = '#/page/${pageId}'`); await c.until(`window.page?.id === '${pageId}'`, 'the page');
t.ok('and its typed pages', await c.js('page.view.state.doc.textContent') === 'Acids and bases.Salts.');

/* ---------- both change the same page while apart ---------- */
await a.js(`location.hash = '#/page/${pageId}'`); await a.until(`window.page?.id === '${pageId}'`, 'the page');
const at = async (x, i) => x.js(`(() => { const s = page.view.state, S = s.selection.constructor; let pos = 0; s.doc.forEach((n, p, k) => { if (k === ${i}) pos = p + n.nodeSize - 1; }); page.view.dispatch(s.tr.setSelection(S.near(s.doc.resolve(pos)))); page.focus(); })()`);
await at(a, 0); await a.type(' Laptop edit.'); await at(c, 1); await c.type(' iPad edit.'); await sleep(900);
await syncNow(a); await syncNow(c); await syncNow(a);
await sleep(500);
const text = x => x.js('page.view.state.doc.textContent');
t.ok('changes to the same page on both devices are merged', await text(a) === 'Acids and bases. Laptop edit.Salts. iPad edit.' && await text(c) === await text(a), `${await text(a)} | ${await text(c)}`);

/* ---------- finding each other through Drive ---------- */
const fastOn = async x => { await x.click('Settings and backup'); await x.js(`document.querySelector('label.check input').click()`); await sleep(100); await x.click('Done'); };
const began = Date.now();
await Promise.all([fastOn(a), fastOn(c)]);
await Promise.all([a.until(`document.querySelector('.sync-state')?.textContent.includes('Connected to iPad')`, 'connected through Drive', 30000), c.until(`document.querySelector('.sync-state')?.textContent.includes('Connected to Laptop')`, 'connected through Drive', 30000)]);
const found = Date.now() - began;
t.ok('devices find each other through Drive, within about 15 seconds', found < 15000, `${found} ms`);
// A Wi-Fi hiccup drops the connection: they find each other again by themselves, quickly.
const both = (ms, what) => Promise.all([a.until(`document.querySelector('.sync-state')?.textContent.includes('Connected to iPad')`, what, ms), c.until(`document.querySelector('.sync-state')?.textContent.includes('Connected to Laptop')`, what, ms)]);
let dropped = Date.now();
await a.js('syncTest.drop()');
await a.until(`!document.querySelector('.sync-state')?.textContent.includes('Connected to')`, 'the connection gone', 5000);
await both(20000, 'connected again after a drop');
t.ok('after a drop they connect again by themselves, within about 15 seconds', Date.now() - dropped < 15000, `${Date.now() - dropped} ms`);
// The lightning mark connects at once, from either device.
for (const [x, y] of [[a, c], [c, a]]) {
  dropped = Date.now();
  await x.js('syncTest.drop()'); await y.js('syncTest.drop()');
  await x.until(`document.querySelector('.fast-mark') && !document.querySelector('.fast-mark.live')`, 'the grey mark', 5000);
  await x.js(`document.querySelector('.fast-mark').click()`);
  await both(15000, 'connected again with the button');
  t.ok(`the lightning mark on ${x === a ? 'the laptop' : 'the iPad'} connects again quickly`, Date.now() - dropped < 10000, `${Date.now() - dropped} ms`);
}
await at(a, 1); await a.type(' Live again.');
await c.until(`page.view.state.doc.textContent.includes('Live again.')`, 'live typing after finding each other', 5000);
t.ok('and then changes go straight across', true);

const failed = t.done([...a.errors, ...c.errors]);
await Promise.all([a.close(), c.close()]); server.stop();
process.exit(failed ? 1 : 0);
