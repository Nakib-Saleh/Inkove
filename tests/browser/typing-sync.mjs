// Typed text on a notebook page, open on two devices: it shows at once, both can type in the same text,
// and moving or deleting it on one while the other types loses nothing.
import { checks, open, serve, sleep } from './chrome.mjs';
const server = await serve(8502, { signal: true }), t = checks('typing-sync');
const a = await open(server.url), b = await open(server.url, { dark: true });
const fail = async e => { console.log(e.stack ?? e); await a.shot('typing-sync-a.png'); await b.shot('typing-sync-b.png'); t.done([...a.errors, ...b.errors]); await Promise.all([a.close(), b.close()]); server.stop(); process.exit(1); };
process.on('uncaughtException', fail); process.on('unhandledRejection', fail);
const name = async (c, n) => { await c.js(`localStorage.setItem('device-name', ${JSON.stringify(n)}); localStorage.setItem('sidebar', 'shown'); location.reload()`); await c.until('document.querySelector("#root > :not(.before-app)")', 'the app again', 15000); };
await name(a, 'Laptop'); await name(b, 'iPad');
const connected = (c, to) => c.until(`document.querySelector('.sync-state')?.textContent.includes(${JSON.stringify(`Connected to ${to}`)})`, `connected to ${to}`, 20000);
await Promise.all([connected(a, 'iPad'), connected(b, 'Laptop')]);
const at = (c, x, y) => c.js(`(() => { const r = surface.views[0].el.getBoundingClientRect(), s = surface.view.s; return [r.left + ${x} * s, r.top + ${y} * s]; })()`);
const press = async (c, x, y) => { const p = await at(c, x, y); await c.mouse('mousePressed', ...p); await sleep(20); await c.mouse('mouseReleased', ...p); await sleep(100); };
const seen = c => c.js(`[...document.querySelectorAll('.surface .text-box .typed')].map(e => e.textContent)`), has = (c, text, ms = 6000) => c.until(`[...document.querySelectorAll('.surface .text-box .typed')].some(e => e.textContent.includes(${JSON.stringify(text)}))`, `"${text}" to show`, ms).then(() => true, () => false);

await a.click('New notebook'); await a.until('window.doc && doc.ink(doc.pages[0].id)', 'the notebook'); const book = await a.js('doc.id');
await b.until(`document.querySelector('.tree a[href*="${book}"]')`, 'the notebook on the other device', 8000);
await b.js(`location.hash = '#/notebook/${book}'`); await b.until(`window.doc?.id === '${book}' && doc.ink(doc.pages[0].id)`, 'the notebook open there');
for (const c of [a, b]) { await c.js(`document.querySelector('[aria-label="Hide sidebar"]')?.click()`); await sleep(400); }

await press(a, 80, 200); await a.type('Newton wrote'); const began = Date.now();
t.ok('typing shows on the other device', await has(b, 'Newton wrote'), JSON.stringify(await seen(b))); console.log(`  it took ${Date.now() - began} ms`);
await b.shot('typing-sync-1.png');
await press(b, 130, 190); await b.until(`document.querySelector('.text-box.now')`, 'typing in it there too'); await sleep(300); await b.key('Home'); await b.type('Sir ');
t.ok('the other device can type in the same text', await has(a, 'Sir Newton wrote'), JSON.stringify(await seen(a)));
t.ok('and the first one goes on typing', await a.js(`!!document.querySelector('.text-box.now')`));
await a.type(' the Principia'); await sleep(60); await b.type('Isaac ');
t.ok('at the same time nothing is lost', await has(b, 'Sir Isaac Newton wrote the Principia') && await has(a, 'Sir Isaac Newton wrote the Principia'), JSON.stringify([await seen(a), await seen(b)]));
await sleep(1500); t.ok('and both stay the same', JSON.stringify(await seen(a)) === JSON.stringify(await seen(b)), JSON.stringify([await seen(a), await seen(b)]));

await b.key('Escape'); await sleep(200);
await b.js(`(() => { const i = doc.typed(doc.pages[0].id)[0], C = i.constructor, pts = i.rec.pts.slice(); pts[1] += 200; pts[4] += 200; doc.change([i], [new C({ ...i.rec, id: crypto.randomUUID(), pts })]); })()`);
await a.type(' in 1687'); await sleep(1500);
const y = c => c.js(`doc.typed(doc.pages[0].id)[0]?.rec.pts[1]`);
t.ok('moved there while it is typed in here', Math.abs(await y(a) - await y(b)) < 1 && await has(b, 'in 1687') && await a.js(`!!document.querySelector('.text-box.now')`), JSON.stringify([await y(a), await y(b), await seen(b)]));
await a.key('Escape'); await sleep(600);
await a.key('z', 2); await sleep(900); t.ok('undo here takes back only what was typed here', (await seen(b))[0]?.includes('Sir Isaac') && !(await seen(b))[0].includes('1687'), JSON.stringify([await seen(a), await seen(b)]));
await a.key('y', 2); await sleep(900);

await b.js(`doc.change(doc.typed(doc.pages[0].id), []); 0`);
t.ok('deleting it there takes it away here', await a.until(`!document.querySelector('.surface .text-box')`, 'no text', 6000).then(() => true, () => false));
await b.js('doc.undo(); 0'); t.ok('and undo brings it back on both', await has(a, 'Principia') && await has(b, 'Principia'), JSON.stringify([await seen(a), await seen(b)]));
await b.shot('typing-sync-2.png');
const failed = t.done([...a.errors, ...b.errors]); await Promise.all([a.close(), b.close()]); server.stop(); process.exit(failed ? 1 : 0);
