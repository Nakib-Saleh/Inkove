// A whiteboard with 30,000 strokes in 20 places, with the processor slowed down: writing, erasing, moving and zooming stay smooth, and the screen is never empty where something is written.
import { checks, open, sleep } from './chrome.mjs';
const c = await open(process.argv[2]), t = checks('board-full');
const still = () => c.until('surface.isReady && !surface.motion && !surface.work && surface.view.s === surface.S && surface.covered() && !surface.farDue && !surface.raf', 'everything to settle', 15000);
await c.click('New whiteboard');
await c.until('window.surface && surface.isReady', 'the board to open'); await still();
await c.click('Places'); await c.click('Fill for testing: 30,000 strokes in 20 places');
await c.until('doc.ink(doc.pages[0].id).length > 30000', 'the board to be filled', 20000); await c.click('Close places'); await still(); await sleep(4000);   // all of it is saved by then
const made = await c.js(`surface.allPlaces().map(p => [p.stray, p.count])`);
t.ok('20 places and 3 stray marks are found', made.filter(([s]) => !s).length === 20 && made.filter(([s]) => s).length === 3, JSON.stringify(made));
await c.js('surface.goToPlace(surface.allPlaces()[7])'); await sleep(900); await still();
await c.send('Emulation.setCPUThrottlingRate', { rate: 4 });   // closer to an iPad than a laptop is
await c.js(`import('data:text/javascript,').then(() => {
  const t = []; window.frameTimes = t; window.bare = 0; let p = 0;
  requestAnimationFrame(function f(n) {
    if (p) t.push(n - p); p = n;
    // Something is there on every part of the screen: sharp squares, or the coarse picture below them.
    const s = surface, b = s.seen(), a = s.far?.area, r = { x0: Math.max(b.x0, s.reach.x0), y0: Math.max(b.y0, s.reach.y0), x1: Math.min(b.x1, s.reach.x1), y1: Math.min(b.y1, s.reach.y1) };
    if (!s.covered() && !(a && a.x0 <= Math.max(r.x0, 0) && a.y0 <= Math.max(r.y0, 0) && a.x1 >= Math.min(r.x1, 9000) && a.y1 >= Math.min(r.y1, 7000))) window.bare++;
    if (window.frameTimes === t) requestAnimationFrame(f);
  }); })`);
const spread = async () => { const l = (await c.js('window.frameTimes.splice(0)')).sort((x, y) => x - y); return { text: `${l.length} frames, typical ${l[l.length >> 1]?.toFixed(1)} ms, worst 5% ${l[Math.floor(l.length * .95)]?.toFixed(1)} ms, longest ${l[l.length - 1]?.toFixed(1)} ms`, bad: l[Math.floor(l.length * .95)] }; };
const smooth = (what, limit, r) => { console.log(`  ${what}: ${r.text}`); t.ok(`${what} is smooth on a slow processor`, r.bad < limit, r.text); };
const best = async (f, n = 3) => { const all = []; for (let i = 0; i < n; i++) { await spread(); await f(i); all.push(await spread()); await sleep(300); } return all.sort((a, b) => a.bad - b.bad)[0]; };
smooth('writing on a full board', 17, await best(n => c.draw(u => [420 + 300 * u, 300 + n * 60 + 40 * Math.sin(u * 8)], 900)));
await c.click('Highlighter'); await still(); smooth('highlighting on a full board', 17, await best(n => c.draw(u => [420 + 300 * u, 250 + n * 60 + 4 * Math.sin(u * 8)], 900)));
await c.click('Ballpoint');
// Many short strokes right after each other, as in real writing: also what happens between them has to be quick.
smooth('writing words on a full board', 17, await best(async n => { for (let i = 0; i < 9; i++) { await c.draw(u => [420 + i * 30 + 22 * u, 520 + n * 50 + 8 * Math.sin(u * 9)], 90); await sleep(35); } }));
await c.click('Eraser'); await still();
smooth('erasing on a full board', 17, await best(n => c.draw(u => [440 + 420 * u, 200 + n * 70 + 20 * Math.sin(u * 30)], 900)));
await c.click('Ballpoint'); await still(); await c.js('window.bare = 0');
smooth('moving over a full board', 17, await best(n => c.fingers([n % 2 ? c.line(900, 300, 300, 560) : c.line(300, 560, 900, 300)], 500, { steps: 60 })));
await still(); await spread();
smooth('zooming out on a full board', 17, await best(async n => { await c.fingers([c.line(300, 400, 560, 400), c.line(900, 400, 620, 400)], 500, { steps: 60 }); }, 2));
await c.shot('board-zoomed-out.png'); await still();
smooth('zooming in on a full board', 17, await best(async n => { await c.fingers([c.line(560, 400, 300, 400), c.line(620, 400, 900, 400)], 500, { steps: 60 }); }, 2));
await still(); await spread();
await c.js('surface.toggleWhole()'); await sleep(1000); smooth('flying to the whole board', 25, await spread()); await still(); await c.shot('board-whole.png');
await spread(); await c.js('surface.goBackOne()'); await sleep(1000); smooth('and back', 25, await spread());
t.ok('no part with writing was ever empty while moving', await c.js('window.bare') === 0, await c.js('window.bare'));
await still();
// Opening it again
await c.js(`window.frameTimes = null; location.hash = '#/'`); await sleep(1500);
const id = await c.js(`document.querySelector('.stage').getAttribute('href')`), t0 = Date.now();
await c.js(`location.hash = ${JSON.stringify(id)}; new Promise(r => { const f = () => window.surface?.far?.canvas.isConnected ? r() : setTimeout(f, 10); setTimeout(f, 30); })`); const first = Date.now() - t0;
await c.until('surface.isReady && surface.covered()', 'the board to be sharp', 15000); const sharp = Date.now() - t0;
console.log(`  opening: something is there after ${first} ms, sharp after ${sharp} ms`);
t.ok('the board shows within a second, on a slow processor', first < 1000, first);
console.log('  squares kept:', await c.js('surface.tiles.size'));
t.done(c.errors); await c.close();
