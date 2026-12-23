// Windows onto notebook pages with two devices: writing in a window, in the notebook and on the typed page, all live, while both edit the page.
import { checks, open, serve, sleep } from './chrome.mjs';
const server = await serve(8492, { signal: true }), t = checks('windows-sync'), a = await open(server.url), b = await open(server.url);
const fail = async e => { console.log(e.stack); await a.shot('windows-sync-a.png'); await b.shot('windows-sync-b.png'); t.done([...a.errors, ...b.errors]); await Promise.all([a.close(), b.close()]); server.stop(); process.exit(1); };
process.on('uncaughtException', fail); process.on('unhandledRejection', fail);
for (const [d, n] of [[a, 'Laptop'], [b, 'iPad']]) { await d.js(`localStorage.setItem('device-name', '${n}'); location.reload()`); await sleep(300); await d.until('document.querySelector("#root > :not(.before-app)")', 'the app again', 15000); }
const together = () => Promise.all([a.until(`document.querySelector('.sync-state')?.textContent.includes('Connected to iPad')`, 'connected', 20000), b.until(`document.querySelector('.sync-state')?.textContent.includes('Connected to Laptop')`, 'connected', 20000)]);
await together();
const all = 'window.layer?.areas?.filter(a => a.win).map(a => a.win)', WIN = `${all}?.[0]`;
const count = d => d.js(`${WIN}?.strokes.length ?? -1`), text = d => d.js('page.view.state.doc.textContent');
const wave = (x, y, w = 160) => u => [x + w * u, y + 9 * Math.sin(u * 30)];
const rect = d => d.js(`(() => { const r = document.querySelector('.window-paper').getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; })()`);

await a.click('New page'); await a.until('window.page && window.layer?.view', 'a page'); await sleep(100); await a.type('Physics'); await a.key('Enter'); await a.type('Force'); await a.key('Enter'); await sleep(700);
const id = await a.js('page.id'); await b.js(`location.hash = '#/page/${id}'`); await b.until(`window.page?.id === '${id}'`, 'the page there', 10000); await sleep(1200);
await a.type('/'); await sleep(60); await a.type('handwriting page'); await sleep(80); await a.key('Enter');
await a.until(`${WIN}?.open`, 'the window', 8000); await b.until(`${WIN}?.open`, 'the window on the other device', 10000);
t.ok('a new window shows on the other device', await a.js(`${WIN}.page.id`) === await b.js(`${WIN}.page.id`));
let ra = await rect(a), rb = await rect(b);
await a.draw(wave(ra.x + 80, ra.y + 100), 200); await b.until(`${WIN}.strokes.length === 1`, 'the stroke there', 5000); t.ok('writing in it shows in the window on the other device', true);
await b.js('layer.penIn()'); await sleep(100); rb = await rect(b); await b.draw(wave(rb.x + 80, rb.y + 160), 200); await a.until(`${WIN}.strokes.length === 2`, 'the stroke back', 5000); t.ok('and the other way', true);

// Both at work: undo here never takes back what the other device did, and typed text and ink don't get in each other's way
await a.draw(wave(ra.x + 300, ra.y + 100), 200); await b.js(`(() => { layer.allowTyping(); page.end(); })()`); await b.type('Typed there'); await a.until(`page.view.state.doc.textContent.includes('Typed there')`, 'the text', 5000);
await a.draw(wave(ra.x + 300, ra.y + 160), 200); await b.until(`${WIN}.strokes.length === 4`, 'all strokes', 5000);
await a.click('Undo'); await sleep(150); t.ok('undo takes back the last stroke made here', await count(a) === 3, await count(a));
await a.click('Undo'); await sleep(150); t.ok('and the one before the other typed', await count(a) === 2 && (await text(a)).includes('Typed there'), `${await count(a)} ${await text(a)}`);
await b.until(`${WIN}.strokes.length === 2`, 'undone there too', 5000); await a.click('Redo'); await a.click('Redo'); await b.until(`${WIN}.strokes.length === 4`, 'redone there too', 5000); t.ok('undo and redo go across', true);
for (let i = 0; i < 3; i++) { await a.draw(wave(ra.x + 80 + i * 60, ra.y + 260 + i * 30, 50), 80); await b.type(` ${i}`); }
await sleep(1500); t.ok('writing here while the other types keeps all of both', await count(a) === 7 && await count(b) === 7 && await text(a) === await text(b) && (await text(a)).endsWith('Typed there 0 1 2'), `${await count(a)} ${await count(b)} ${await text(a)} / ${await text(b)}`);

// The notebook there, the window here
await b.js(`location.hash = '#/notebook/' + ${WIN}.doc.id`); await b.until('window.doc && window.surface && doc.ink(doc.pages[0].id)?.length === 7', 'the notebook', 8000); await b.until('!surface.motion && !surface.job'); await sleep(200);
const v = await b.js(`(() => { const r = surface.views[0].canvas.getBoundingClientRect(); return [r.left, r.top]; })()`); await b.draw(wave(v[0] + 200, v[1] + 500), 200);
await a.until(`${WIN}.strokes.length === 8`, 'what was written in the notebook', 5000); t.ok('what is written in the notebook there shows in the window here', true);
await a.draw(wave(ra.x + 80, ra.y + 400), 200); await b.until('doc.ink(doc.pages[0].id).length === 9', 'in the notebook', 5000); t.ok('and what is written in the window shows in the notebook', true);
await b.js('doc.deletePage(doc.pages[0].id)'); await a.until(`document.querySelector('.window.gone')`, 'the window to say it', 5000); t.ok('a page that is deleted there is gone here', true);
await b.js('doc.undo()'); await a.until(`${WIN}?.open && ${WIN}.strokes.length === 9`, 'the page back', 6000); t.ok('and comes back', true);

// Apart, and together again
await b.js('history.back()'); await b.until(`${WIN}?.open`, 'the typed page', 8000);
const offline = async (c, on) => { await c.send('Network.enable'); await c.send('Network.emulateNetworkConditions', { offline: on, latency: 0, downloadThroughput: -1, uploadThroughput: -1 }); };
await Promise.all([offline(a, true), offline(b, true)]); await a.js('syncTest.drop()'); await b.js('syncTest.drop()'); await sleep(300);
await a.draw(wave(ra.x + 80, ra.y + 440), 200); await b.js(`layer.penIn(); document.querySelector('.text-scroll').scrollTop = 0`); await sleep(150); rb = await rect(b); await b.draw(wave(rb.x + 320, rb.y + 440), 200); await sleep(500);
await Promise.all([offline(a, false), offline(b, false)]); for (const c of [a, b]) await c.js(`dispatchEvent(new Event('online'))`);
await Promise.all([a, b].map(c => c.until(`${WIN}.strokes.length === 11`, 'both strokes', 40000))); t.ok('written on both while apart, both strokes are there', true);
await a.shot('windows-sync.png');
const failed = t.done([...a.errors, ...b.errors]); await Promise.all([a.close(), b.close()]); server.stop();
process.exit(failed ? 1 : 0);
