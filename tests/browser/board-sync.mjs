// A whiteboard on two devices at once: writing, erasing and names show on the other, also far from what it looks at, slides and what is written on them too, and "Open on iPad" goes to the same spot.
import { checks, open, serve, sleep } from './chrome.mjs';
import { deck } from './deck.mjs';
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

// Slides: the PDF, its pages on the board, and what either device writes on them
await a.pick('Import', [await deck('Lecture 3.pdf', 3)]); await a.until(`document.querySelector('.name')?.value === 'Lecture 3' && surface.views[0]?.canvas`, 'the deck', 25000);
await a.js('history.back()'); await a.until(`doc.id === '${book}' && window.surface?.isReady`, 'the board again', 9000);
if (await a.js(`!!document.querySelector('[aria-label="Hide sidebar"]')`)) { await a.click('Hide sidebar'); await sleep(400); }
await a.click('Add to the board'); await a.click('Pages of a notebook or PDF…'); await a.click('Lecture 3'); await a.until(`document.querySelectorAll('.page-pick li').length === 3`, 'its pages', 9000); await a.click('Page 1'); await a.click('Page 2'); await a.click('Add 2 pages');
await a.until('surface.boxes.length === 2 && surface.boxes.every(x => surface.guests.on(x))', 'the slides', 15000);
t.ok('slides on the board come to the other device, live', await b.until('surface.boxes.length === 2 && surface.boxes.every(x => surface.guests.on(x)) && surface.tagged.size === 2', 'the slides there', 15000).then(() => true, () => false), await b.js('JSON.stringify([surface.boxes.length, [...surface.tagged.values()].map(x => x.text)])'));
await b.key('Home'); await sleep(1200); await b.until('[...surface.guests.sheets.values()].every(s => s.thumb)', 'the pictures of the slides there', 15000).catch(() => {});
const onSlide = (c, i = 0) => c.js(`(() => { const o = surface.guests.on(surface.boxes[${i}]); return o?.doc.ink(o.page.id).length ?? -1; })()`), at = async (c, i, u, v) => c.js(`(() => { const p = surface.boxes[${i}].rec.pts, r = surface.host.getBoundingClientRect(); return [r.left + surface.view.tx + (p[0] + (p[3] - p[0]) * ${u}) * surface.S, r.top + surface.view.ty + (p[1] + (p[4] - p[1]) * ${v}) * surface.S]; })()`);
await a.click('Ballpoint'); { const [x, y] = await at(a, 0, 0.2, 0.7); await a.draw(wave(x, y, 120), 160); }
t.ok('writing on a slide is on its page', await onSlide(a) === 1 && await inks(a) === 11, `${await onSlide(a)} ${await inks(a)}`);
t.ok('and shows on the slide there', await b.until(`(() => { const o = surface.guests.on(surface.boxes[0]); return o?.doc.ink(o.page.id).length === 1; })()`, 'the stroke on the slide there', 6000).then(() => true, () => false)); await sleep(600);
await a.shot('board-sync-slides-a.png'); await b.shot('board-sync-slides-b.png');
// There the notebook itself is open: what is written in it shows on the board
await b.js(`location.hash = surface.guests.linkOf(surface.boxes[1])`); await b.until(`doc.pages.length === 3 && surface.views[1]?.canvas`, 'the notebook there', 15000); await sleep(700);
{ const [x, y] = await b.js(`(() => { const v = surface.views[1], r = surface.host.getBoundingClientRect(), { s, tx, ty } = surface.view; return [r.left + tx + (v.x + 200) * s, r.top + ty + (v.y + 380) * s]; })()`); await b.draw(wave(x, y, 120), 160); }
t.ok('what is written in the notebook there shows on the board here', await a.until(`(() => { const o = surface.guests.on(surface.boxes[1]); return o?.doc.ink(o.page.id).length === 1; })()`, 'the stroke from the notebook', 6000).then(() => true, () => false), await onSlide(a, 1)); await sleep(500); await a.shot('board-sync-slides-a2.png');
t.done([...a.errors, ...b.errors]); await Promise.all([a.close(), b.close()]); server.stop(); process.exit(0);
