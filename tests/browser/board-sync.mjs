// A whiteboard on two devices at once: writing, erasing and names show on the other, also far from what it looks at, and "Open on iPad" goes to the same spot.
import { checks, open, serve, sleep } from './chrome.mjs';
const server = await serve(8512, { signal: true }), t = checks('board-sync');
const a = await open(server.url), b = await open(server.url, { width: 820, height: 1180 });
const fail = async e => { console.log(e.stack ?? e); await a.shot('board-sync-a.png'); await b.shot('board-sync-b.png'); t.done([...a.errors, ...b.errors]); await Promise.all([a.close(), b.close()]); server.stop(); process.exit(1); };
process.on('uncaughtException', fail); process.on('unhandledRejection', fail);
const name = async (c, n) => { await c.js(`localStorage.setItem('device-name', ${JSON.stringify(n)}); location.reload()`); await c.until('document.querySelector("#root > :not(.before-app)")', 'the app again', 15000); };
await name(a, 'Laptop'); await name(b, 'iPad');
await Promise.all([a, b].map(c => c.until(`document.querySelector('.fast-dot, .fast-mark.live')`, 'connected', 20000)));
const inks = c => c.js('doc.ink(doc.pages[0].id)?.length ?? -1'), wave = (x, y, w = 160) => u => [x + w * u, y + 14 * Math.sin(u * 9)];
const both = (n, ms = 6000) => b.until(`doc.ink(doc.pages[0].id)?.length === ${n}`, `${n} strokes on the other device`, ms).then(() => true, () => false);

await a.click('New whiteboard'); await a.until('window.surface?.isReady', 'the board'); const book = await a.js('doc.id');
await b.until(`document.querySelector('canvas.cover.board')`, 'the board on the shelf of the other device', 8000); await sleep(800);
for (let i = 0; i < 4; i++) await a.draw(wave(400, 300 + i * 50), 160);
await b.until(`document.querySelector('.about')?.textContent.includes('Whiteboard')`, 'its line on the shelf'); await sleep(1500);
await a.click('Open on iPad'); await b.until(`location.hash.includes('${book}') && window.surface?.isReady`, 'the board there');
t.ok('it opens there as a whiteboard, with everything on it', await both(4)); await sleep(700);
const spot = c => c.js('({ ...surface.position() })'), [p, q] = [await spot(a), await spot(b)];
t.ok('at the same spot and size', Math.hypot(p.x - q.x, p.y - q.y) < 3 && Math.abs(p.s / q.s - 1) < 0.01, JSON.stringify([p, q]));
const began = Date.now(); await a.draw(wave(400, 540), 160); t.ok('a stroke shows there at once', await both(5)); console.log(`  it took ${Date.now() - began} ms`);
await b.draw(wave(200, 800), 160); await a.until(`doc.ink(doc.pages[0].id).length === 6`, 'the stroke from there', 6000).catch(() => {}); t.ok('and the other way round', await inks(a) === 6);

// Far away from what the other one looks at
for (let i = 0; i < 3; i++) { await a.fingers([a.line(900, 400, 200, 420)], 120); await sleep(300); }
await a.until('!surface.motion', 'the board to stop'); const far = await spot(a), there = await spot(b);
for (let i = 0; i < 4; i++) await a.draw(wave(700, 300 + i * 50), 160);
t.ok('writing far away comes too', await both(10)); await sleep(600);
t.ok('and does not move what the other one looks at', Math.hypot((await spot(b)).x - there.x, (await spot(b)).y - there.y) < 0.01);
await a.click('Places'); await a.click('Actions for this place'); await a.click('Name…'); await sleep(150); await a.type('Waves'); await a.key('Enter');
await b.click('Places'); await b.until(`[...document.querySelectorAll('.places li span')].some(s => s.textContent === 'Waves')`, 'the name there', 6000).catch(() => {});
t.ok('the list of places there has the new place and its name', await b.js(`document.querySelectorAll('.places li').length`) === 2 && await b.js(`!!document.querySelector('[aria-label="Go to Waves"]')`));
await sleep(400); await b.shot('board-sync-places.png');
await b.click('Go to Waves'); await sleep(1000); await b.click('Close places');
t.ok('and a tap goes there', await b.js(`(() => { const p = surface.allPlaces().find(p => p.name === 'Waves').box, s = surface.seen(); return p.x0 > s.x0 && p.y0 > s.y0 && p.y1 < s.y1; })()`));
await a.click('Close places'); const same = async () => { const f = c => c.js(`JSON.stringify(surface.allPlaces().map(p => [p.id, p.name, p.count, Object.values(p.box).map(v => Math.round(v))]))`); return await f(a) === await f(b); };
t.ok('both find the same places', await same());
await a.click('Undo'); await a.click('Undo'); t.ok('undo shows there', await both(9)); await sleep(300); t.ok('and the places are the same again', await same());
t.done([...a.errors, ...b.errors]); await Promise.all([a.close(), b.close()]); server.stop(); process.exit(0);
