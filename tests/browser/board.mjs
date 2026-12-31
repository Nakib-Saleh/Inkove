// A whiteboard: writing on it, getting lost and finding the way back, places with their names, and that it is where you left it.
import { checks, open, sleep } from './chrome.mjs';
const c = await open(process.argv[2]), t = checks('board');
const still = () => c.until('surface.isReady && !surface.motion && !surface.work && surface.view.s === surface.S && surface.covered() && !surface.farDue && !surface.raf', 'everything to settle', 8000);
const wave = (x, y, w = 200, a = 16, n = 9) => u => [x + w * u, y + a * Math.sin(u * n)];
const view = () => c.js('({ ...surface.position() })'), near = (a, b, more = 2) => Math.hypot(a.x - b.x, a.y - b.y) * b.s < more && Math.abs(a.s / b.s - 1) < 0.002;
const inks = () => c.js('doc.ink(doc.pages[0].id).length'), shown = label => c.js(`!!${c.byLabel(label)}`);
/** How many pixels on the screen are not paper, inside this part of it. */
const dark = (x, y, w, h) => c.js(`(async () => { let n = 0; for (const s of surface.tiles.values()) { const r = s.canvas.getBoundingClientRect(), k = s.canvas.width / r.width, x0 = Math.max(0, (${x} - r.left) * k), y0 = Math.max(0, (${y} - r.top) * k), x1 = Math.min(s.canvas.width, (${x + w} - r.left) * k), y1 = Math.min(s.canvas.height, (${y + h} - r.top) * k); if (x1 - x0 < 1 || y1 - y0 < 1) continue; const d = s.canvas.getContext('2d').getImageData(x0, y0, x1 - x0, y1 - y0).data; for (let i = 0; i < d.length; i += 4) if (d[i] < 110) n++; } return n; })()`);

await c.click('New whiteboard');
await c.until('window.surface && surface.isReady', 'the board to open'); await still();
t.ok('a new board is empty, with nothing in the way', !await shown('Back to my writing') && await c.js(`document.querySelector('.board-bar').textContent`) === '100%');
await sleep(1300); t.ok('and an empty board has no arrows', !await c.js(`!!document.querySelector('.way-back')`));

// Writing
await c.draw(wave(400, 300), 200); await c.draw(wave(400, 360), 200); await c.draw(wave(400, 420), 200); await c.draw(wave(640, 300, 120), 200); await c.draw(wave(640, 360, 120), 200);
await sleep(200);
t.ok('the pen writes', await inks() === 5 && await dark(380, 270, 400, 180) > 800, `${await inks()} strokes`);
// What is drawn while the pen is down lies exactly where the ink is afterwards: on the wet layer, and on the squares.
const rows = layer => c.js(`(() => { let from = 1e9, to = -1; const look = (k, test) => { const r = k.getBoundingClientRect(), s = k.width / r.width, x0 = Math.max(0, Math.round((600 - r.left) * s)), x1 = Math.min(k.width, Math.round((700 - r.left) * s)), y0 = Math.max(0, Math.round((560 - r.top) * s)), y1 = Math.min(k.height, Math.round((700 - r.top) * s)); if (x1 <= x0 || y1 <= y0) return; const d = k.getContext('2d').getImageData(x0, y0, x1 - x0, y1 - y0).data; for (let i = 0; i < d.length; i += 4) if (test(d, i)) { const y = r.top + (y0 + Math.floor(i / 4 / (x1 - x0))) / s; from = Math.min(from, y); to = Math.max(to, y); } };
  if (${JSON.stringify(layer)} === 'wet') look(surface.wet, (d, i) => d[i + 3] > 128); else for (const q of surface.tiles.values()) look(q.canvas, (d, i) => d[i] < 110); return [from, to]; })()`);
for (const zoom of [1, 1.13]) {
  await c.js(`surface.jumpTo({ page: doc.pages[0].id, x: 900.3, y: 700.7, s: surface.home * ${zoom} })`); await sleep(200); await still();
  await c.pen('mousePressed', 560, 620); for (let i = 1; i <= 30; i++) { await c.pen('mouseMoved', 560 + i * 6, 620); await sleep(6); } await sleep(80);
  const down = await rows('wet'); await c.pen('mouseReleased', 740, 620); await sleep(250); const up = await rows('squares');
  t.ok(`the ink stays where it was drawn when the pen lifts, at ${Math.round(zoom * 100)}%`, down[1] > down[0] && Math.abs(down[0] - up[0]) <= 0.5 && Math.abs(down[1] - up[1]) <= 0.5, JSON.stringify([down, up]));
  await c.click('Undo'); await sleep(200);
}
await c.js(`surface.jumpTo({ page: doc.pages[0].id, x: 397, y: 561, s: surface.home })`); await sleep(200); await still();
await c.click('Highlighter'); await c.draw(c.line(390, 300, 620, 302), 200); await c.click('Ballpoint'); await sleep(200);
const home = await view();
await c.shot('board-1-writing.png');

// Lost
const swipes = async (n, line) => { const all = [(await view())]; for (let i = 0; i < n; i++) { await c.fingers([line], 120); await sleep(250); all.push(await view()); } await c.until('!surface.motion', 'the board to stop'); await still(); all.push(await view()); return all; };
const way = await swipes(9, c.line(900, 500, 200, 440)), far = way[way.length - 1], steps = way.slice(1, -1).map((v, i) => v.x - way[i].x);
t.ok('a finger moves the board, and it never comes to an end', far.x > home.x + 5000 && steps.every(s => s > 400), JSON.stringify([home, far, steps.map(Math.round)]));
await c.until(`document.querySelector('.way-back')`, 'the arrows to come', 3000);
t.ok('an empty screen has an arrow that points to the writing', await c.js(`(() => { const w = document.querySelector('.way'), r = w.getBoundingClientRect(); return document.querySelectorAll('.way').length === 1 && r.left < 160; })()`));
await c.shot('board-2-lost.png');
await c.fingers([c.line(600, 300, 560, 640)], 200); await c.fingers([c.line(300, 400, 1000, 400)], 40); await sleep(200);
{ // the arrows and the button never cover each other, wherever the writing is
  const bad = []; for (const [dx, dy] of [[0, -4000], [300, -4000], [-900, -4000], [0, 4000], [4000, 0], [4000, -4000], [-4000, -2600]]) {
    await c.js(`surface.jumpTo({ page: doc.pages[0].id, x: ${home.x} + ${dx}, y: ${home.y} + ${dy}, s: surface.home })`); await c.until(`document.querySelector('.way-back .way')`, 'the arrows', 4000); await sleep(80);
    const over = await c.js(`(() => { const all = [...document.querySelectorAll('.way-back button'), document.querySelector('.board-bar')].map(b => b.getBoundingClientRect()); return all.some((a, i) => all.some((b, j) => j > i && a.left < b.right + 3 && b.left < a.right + 3 && a.top < b.bottom + 3 && b.top < a.bottom + 3)) || all.some(r => r.left < 0 || r.right > innerWidth || r.bottom > innerHeight); })()`); if (over) bad.push([dx, dy]);
    if (dx === 300) await c.shot('board-2-lost-above.png');
  }
  t.ok('the arrows and "Back to my writing" never cover each other', !bad.length, JSON.stringify(bad)); }
await c.js(`surface.jumpTo({ page: doc.pages[0].id, x: ${home.x} + 9000, y: ${home.y}, s: surface.home })`); await sleep(200); await still();
for (let i = 0; i < 7; i++) { await c.fingers([c.line(300, 400, 560, 400), c.line(900, 400, 620, 400)], 160); await sleep(120); } await sleep(300); await still();
t.ok('from far away you can zoom out until the writing is on the screen', await c.js(`(() => { const b = doc.ink(doc.pages[0].id)[0].box, s = surface.seen(); return b.x0 > s.x0 && b.x1 < s.x1 && b.y0 > s.y0 && b.y1 < s.y1; })()`), JSON.stringify(await view()));
await c.shot('board-2-zoomed.png');
await c.js(`surface.jumpTo({ page: doc.pages[0].id, x: ${home.x}, y: ${home.y}, s: surface.home })`); await sleep(200); await still();
for (let i = 0; i < 12; i++) { await c.fingers([c.line(300, 400, 560, 400), c.line(900, 400, 620, 400)], 160); await sleep(120); } await sleep(300); await still();
t.ok('also on your writing you can zoom out much further than it needs', await c.js('surface.view.s / surface.fitScale() < 0.052'), JSON.stringify(await view()));
t.ok('and you still see where it is', await c.js(`surface.names.some(n => n.el.checkVisibility()) || !!document.querySelector('.way-back .way')`));
await c.shot('board-2-furthest.png');
{ // Every pinch goes on evenly, with writing on the screen, beside it, and when you come from further out.
  const odd = [];
  for (const [dx, dy, s] of [[0, 0, 0.6], [500, 300, 0.6], [-900, 600, 0.35], [0, 0, 0.02], [4000, 0, 0.12]]) {
    await c.js(`surface.jumpTo({ page: doc.pages[0].id, x: ${home.x} + ${dx}, y: ${home.y} + ${dy}, s: ${s} })`); await sleep(150); await still();
    await c.js(`window.zooms = [surface.view.s]; if (!window.watched) { window.watched = surface.follow; surface.follow = function () { window.zooms.push(this.view.s); return window.watched.call(this); }; }`);
    await c.fingers([c.line(300, 420, 520, 400), c.line(880, 380, 680, 440)], 300); const zooms = await c.js('window.zooms'), least = Math.min(zooms[0], await c.js('surface.fitScale()') * 0.05), end = zooms.at(-1);
    if (zooms.length < 6 || zooms.some((z, i) => i && z > zooms[i - 1] * 1.001) || end > Math.max(least, s * 0.5) * 1.05) odd.push([dx, dy, s, zooms.length, end]);
  }
  await c.js('delete surface.follow');
  t.ok('zooming out never gets stuck or jumps back, wherever you are', !odd.length, JSON.stringify(odd)); }
await c.js(`surface.jumpTo({ page: doc.pages[0].id, x: ${far.x}, y: ${far.y}, s: ${far.s} })`); await sleep(200); await still(); await c.until(`document.querySelector('.way-back')`, 'the arrows', 3000);
await c.click('Back to my writing'); await sleep(900); await still();
t.ok('and a button back to it', await dark(100, 100, 980, 620) > 800 && !await c.js(`!!document.querySelector('.way-back')`) && Math.abs((await view()).s / home.s - 1) < 0.002, JSON.stringify(await view()));
await c.click('Back to where you were'); await sleep(900); await still();
t.ok('Back leads to where you were before', near(await view(), far), JSON.stringify([await view(), far]));
await c.js(`surface.jumpTo({ page: doc.pages[0].id, x: ${home.x} + 1500, y: ${home.y}, s: ${home.s} })`); await sleep(200); await still(); await c.until(`document.querySelector('.way-back')`, 'the arrows to come again', 3000);
await c.draw(wave(800, 300, 60), 120); await sleep(100);
t.ok('writing in the empty part makes the arrows go away', !await c.js(`!!document.querySelector('.way-back')`));
await c.draw(wave(800, 340, 60), 120); await c.draw(wave(800, 380, 60), 120); await c.draw(wave(880, 300, 60), 120); await sleep(150);

// Places
await c.click('Places'); await sleep(500);
t.ok('Places lists both, the one written in last on top, with a map', await c.js(`document.querySelectorAll('.places li').length`) === 2 && await shown('Map of the board. Tap a place to go there') && await c.js('surface.allPlaces().map(p => p.count).join()') === '4,6');
await c.shot('board-3-places.png');
await c.click('Actions for this place'); await c.click('Name…'); await sleep(150); await c.type('Waves'); await c.key('Enter'); await sleep(500);
t.ok('a place can get a name, which is a typed heading above it', await c.js(`surface.allPlaces()[0].name`) === 'Waves' && await c.js(`doc.typed(doc.pages[0].id)[0].rec.typed.doc.content[0].type`) === 'heading' && await shown('Go to Waves'));
await c.click('Actions for Waves'); await c.click('Rename…'); await sleep(150); await c.key('a', 2); await c.type('Heat'); await c.key('Enter'); await sleep(400);
t.ok('and another one', await c.js(`surface.allPlaces()[0].name`) === 'Heat' && await c.js(`doc.typed(doc.pages[0].id).length`) === 1);
await c.js(`document.querySelectorAll('.places .sheet-button')[1].click()`); await sleep(900); await still();
t.ok('a tap on a place goes there, beside the list', await c.js(`(() => { const p = surface.allPlaces()[1].box, s = surface.seen(), k = surface.view.s; return p.x0 > s.x0 && p.x1 < s.x1 - document.querySelector('.places').offsetWidth / k && p.y0 > s.y0 && p.y1 < s.y1; })()`));
await c.click('Close places');

// A stray mark
await c.js(`(() => { const old = doc.ink(doc.pages[0].id)[0].rec, i = doc.ink(doc.pages[0].id)[0].constructor; doc.change([], [new i({ ...old, id: 'stray-mark-1', order: doc.nextOrder(), pts: Float32Array.from([-9000, -7000, 1.2, -8990, -6996, 1.2]) })]); })()`);
await c.click('Places'); await sleep(400);
t.ok('a stray mark is listed apart', await c.js(`document.querySelector('.stray-head').textContent`) === '1 stray markDelete' && await c.js(`document.querySelectorAll('.group-head').length`) === 2);
await c.shot('board-4-stray.png');
await c.click('Delete'); await sleep(300);
t.ok('and deleted with a tap, which can be undone', !await c.js(`!!document.querySelector('.stray-head')`) && await inks() === 10);
await c.click('Undo'); await sleep(600); t.ok('undo brings it back', await inks() === 11);
await c.click('Undo'); await sleep(900); t.ok('and undo again takes the mark away', await inks() === 10);
await c.click('Close places'); await c.click('Places'); await c.js(`document.querySelectorAll('.places .sheet-button')[1].click()`); await sleep(900); await c.click('Close places'); await still();

// The whole board, and names from far away
const before = await view();
await c.js(`document.querySelector('.board-bar button[aria-label*="whole board"]').click()`); await sleep(900); await still();
t.ok('the zoom number shows both groups', await c.js(`document.querySelectorAll('.all-groups button').length`) === 2);
await c.shot('board-5-whole.png');
await c.click('Back to where you were'); await sleep(900); await still();
t.ok('and a second tap goes back', near(await view(), before), JSON.stringify([await view(), before]));
for (let i = 0; i < 2; i++) { await c.fingers([c.line(300, 400, 500, 400), c.line(900, 400, 680, 400)], 300); await sleep(400); } await still();
t.ok('names can be read from far away: the heading itself while its letters are big enough, and then a label', await c.js(`(() => { const b = document.querySelector('.place-name b'), label = getComputedStyle(b).visibility === 'visible' && b.offsetHeight >= 14, own = surface.view.s * 29 >= 13; return b.textContent === 'Heat' && label !== own && !document.querySelector('.place-names').hidden; })()`));
await c.shot('board-6-far.png');
t.ok('one tap brings back the size you write at', await shown('Back to the size you write at'));
await c.draw(wave(500, 640, 160, 14), 200); await sleep(200);
t.ok('far out the pen is thicker', await c.js(`doc.ink(doc.pages[0].id).at(-1).rec.size > doc.ink(doc.pages[0].id)[0].rec.size * 1.9`), await c.js(`doc.ink(doc.pages[0].id).at(-1).rec.size`));
await c.click('Undo'); await c.click('Back to the size you write at'); await sleep(500); await still();
t.ok('which is where it was', Math.abs((await view()).s / home.s - 1) < 0.002, JSON.stringify([await view(), home.s, await c.js('surface.sizes.map(v => Math.round(v * 1000) / 1000)')]));
for (let i = 0; i < 2; i++) { await c.fingers([c.line(300, 400, 500, 400), c.line(900, 400, 680, 400)], 300); await sleep(400); } await still();
const spot = await c.js(`(() => { const b = document.querySelector('.place-name b').getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2]; })()`);
await c.fingers([() => spot], 60, { steps: 1 }); await sleep(1000); await still();
t.ok('a tap on a name goes into the place, at the size you write at', Math.abs((await view()).s / home.s - 1) < 0.002 && await c.js(`(() => { const p = surface.allPlaces().find(p => p.name === 'Heat').box, s = surface.seen(); return p.x0 > s.x0 && p.y0 > s.y0 && p.y1 < s.y1; })()`));

// The lock
await c.click('Lock the zoom'); await c.fingers([c.line(300, 400, 500, 440), c.line(900, 400, 640, 440)], 300); await sleep(500); await still();
t.ok('with the lock, two fingers only move the board', Math.abs((await view()).s / home.s - 1) < 0.002);
await c.click('Unlock the zoom');

// Typed text, the lasso and the eraser
await c.mouse('mousePressed', 300, 620); await c.mouse('mouseReleased', 300, 620); await c.until(`document.querySelector('.text-box.now')`, 'a box to type in');
await c.type('Second law'); await sleep(200); await c.key('Escape'); await sleep(300);
t.ok('typed text can go anywhere', await c.js(`doc.typed(doc.pages[0].id).some(i => i.rec.typed.text === 'Second law')`));
await c.click('Select with lasso');
const at = await c.js(`(() => { const p = surface.allPlaces().find(p => p.name === 'Heat').box, v = surface.view; return [p.x0 * v.s + v.tx - 14, p.y0 * v.s + v.ty - 14 + document.querySelector('.surface').getBoundingClientRect().top, p.x1 * v.s + v.tx + 14, p.y1 * v.s + v.ty + 14 + document.querySelector('.surface').getBoundingClientRect().top]; })()`);
const loop = u => { const [a, b, x, y] = at, k = u * 4; return k < 1 ? [a + (x - a) * k, b] : k < 2 ? [x, b + (y - b) * (k - 1)] : k < 3 ? [x - (x - a) * (k - 2), y] : [a, y - (y - b) * (k - 3)]; };
await c.draw(loop, 500); await sleep(300);
t.ok('the lasso takes the writing and its name', await c.js('surface.selected?.inks?.length ?? surface.selected?.size ?? 0') >= 5 || await c.js(`!!document.querySelector('.selbar')`), await c.js(`JSON.stringify(Object.keys(surface.selected ?? {}))`));
await c.shot('board-7-lasso.png');
const was = await c.js(`surface.allPlaces().find(p => p.name === 'Heat').box`);
await c.draw(c.line((at[0] + at[2]) / 2, (at[1] + at[3]) / 2, (at[0] + at[2]) / 2 + 120, (at[1] + at[3]) / 2 + 60), 300); await sleep(300);
const now = await c.js(`surface.allPlaces().find(p => p.name === 'Heat').box`), k = home.s;
t.ok('and they move together', Math.abs((now.x0 - was.x0) * k - 120) < 5 && Math.abs((now.y0 - was.y0) * k - 60) < 5, JSON.stringify([was, now]));
await c.key('Escape'); await c.click('Eraser'); const n0 = await inks();
const mid = await c.js(`(() => { const b = doc.ink(doc.pages[0].id)[0].box, v = surface.view, top = document.querySelector('.surface').getBoundingClientRect().top; surface.jumpTo({ x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2, s: v.s, page: doc.pages[0].id }); return [surface.W / 2, surface.H / 2 + top]; })()`); await sleep(300); await still();
await c.draw(c.line(mid[0] - 140, mid[1], mid[0] + 140, mid[1]), 300); await sleep(200);
t.ok('the eraser erases', await inks() !== n0 || await c.js(`JSON.stringify(doc.ink(doc.pages[0].id).length)`) !== String(n0), await inks());
await c.click('Undo'); await sleep(200); await c.click('Ballpoint');

// Keys and the mouse
const v0 = await view();
await c.key('ArrowRight'); await sleep(400); t.ok('arrow keys move the board', (await view()).x > v0.x + 20);
await c.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 });
const v1 = await view(); await c.mouse('mousePressed', 600, 400); for (let i = 1; i <= 8; i++) await c.mouse('mouseMoved', 600 - i * 20, 400 - i * 5); await c.mouse('mouseReleased', 440, 360);
await c.send('Input.dispatchKeyEvent', { type: 'keyUp', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 }); await sleep(200);
t.ok('the space bar and the mouse drag it, without writing', Math.abs(((await view()).x - v1.x) * v1.s - 160) < 3 && await inks() === n0, JSON.stringify([v1, await view()]));

// It opens where you left it, and is on the shelf
await sleep(300); const left = await view(), address = await c.js('location.hash');
await c.js(`location.hash = '#/'`); await c.until(`document.querySelector('canvas.cover.board')`, 'the board on the shelf'); await sleep(900);
t.ok('its picture is on the shelf', await c.js(`(() => { const c = document.querySelector('canvas.cover.board'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] < 150) n++; return n; })()`) > 60 && await c.js(`document.querySelector('.about').textContent.includes('Whiteboard')`));
await c.shot('board-8-shelf.png');
await c.js(`location.hash = ${JSON.stringify(address)}`); await c.until('window.surface?.isReady', 'it to open again'); await still();
t.ok('it opens where you left it', near(await view(), left), JSON.stringify([await view(), left]));
t.done(c.errors); await c.close();
