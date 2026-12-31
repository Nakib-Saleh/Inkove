// An ordinary picture on a whiteboard, next to a card for a page with a cover: they stay sharp, can be written on and moved, and make a place.
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checks, open, sleep } from './chrome.mjs';
const c = await open(process.argv[2]), t = checks('board-pictures');
const fail = async e => { console.log(e.stack ?? e); await c.shot('board-pictures-failed.png').catch(() => {}); t.done(c.errors); await c.close(); process.exit(1); };
process.on('uncaughtException', fail); process.on('unhandledRejection', fail);
const still = () => c.until('surface.isReady && !surface.motion && !surface.work && surface.view.s === surface.S && surface.covered() && !surface.raf', 'everything to settle', 9000);
/** What is at parts of the width and height of a picture or a card, on the screen: red, green and blue. */
const color = (i, u, v) => c.js(`(() => { const p = doc.ink(doc.pages[0].id).filter(k => k.rec.src)[${i}].rec.pts, r = surface.host.getBoundingClientRect(), x = r.left + surface.view.tx + (p[0] + (p[3] - p[0]) * ${u}) * surface.S, y = r.top + surface.view.ty + (p[1] + (p[4] - p[1]) * ${v}) * surface.S;
  for (const s of surface.tiles.values()) { const b = s.canvas.getBoundingClientRect(), k = s.canvas.width / b.width; if (x >= b.left && x < b.right && y >= b.top && y < b.bottom && b.width) { const d = s.canvas.getContext('2d').getImageData(Math.floor((x - b.left) * k), Math.floor((y - b.top) * k), 1, 1).data; if (d[3]) return [...d].slice(0, 3); } } return null; })()`);
const near = (a, b, more = 14) => !!a && a.every((v, i) => Math.abs(v - b[i]) < more);

// A page with a gradient as its cover. A picture of it is what is put on the board.
await c.click('New page'); await c.until('window.page', 'a page'); await sleep(300); await c.type('Energy'); await c.key('Enter'); await c.type('Energy is never lost'); await sleep(700);
const page = await c.js(`location.hash.split('/')[2]`);
await c.click('Add cover'); await c.click('Cover 1'); await sleep(1200); await c.key('Escape'); await sleep(200);
await c.shot('board-pictures-source.png');
const file = join(tmpdir(), 'inkove-shots', 'board-pictures-source.png');

await c.click('New whiteboard'); await c.until('window.surface?.isReady', 'the board to open'); await still();
if (await c.js(`!!document.querySelector('[aria-label="Hide sidebar"]')`)) { await c.click('Hide sidebar'); await sleep(400); await still(); }
const board = await c.js('location.hash');
await c.click('Add to the board'); await c.pick('Picture…', [file]);
await c.until('doc.ink(doc.pages[0].id).length === 1', 'the picture', 9000); await still(); await sleep(300);
const at = await c.js('[...doc.ink(doc.pages[0].id)[0].rec.pts].map(Math.round)');
t.ok('a picture is on the board, as big as fits the screen, in its own shape', Math.abs((at[3] - at[0]) / (at[4] - at[1]) - 2360 / 1640) < 0.02 && at[3] - at[0] > 150 && at[3] - at[0] < 1000, at);
t.ok('it can be seen, with its own colours', await c.js(`(() => { const p = doc.ink(doc.pages[0].id)[0].rec.pts, r = surface.host.getBoundingClientRect(), x = r.left + surface.view.tx + p[0] * surface.S, y = r.top + surface.view.ty + p[1] * surface.S; return x >= 0 && y >= r.top && x + (p[3] - p[0]) * surface.S <= innerWidth && y + (p[4] - p[1]) * surface.S <= innerHeight; })()`));
await c.shot('board-pictures-1.png');
await c.click('Ballpoint'); await sleep(150);
const [cx, cy] = await c.js(`(() => { const p = doc.ink(doc.pages[0].id)[0].rec.pts, r = surface.host.getBoundingClientRect(); return [r.left + surface.view.tx + (p[0] + p[3]) / 2 * surface.S, r.top + surface.view.ty + (p[1] + p[4]) / 2 * surface.S]; })()`);
await c.draw(c.line(cx - 100, cy + 90, cx + 100, cy + 90), 200); await sleep(300);
t.ok('it can be written on', await c.js('doc.ink(doc.pages[0].id).length') === 2);
t.ok('one picture is a place, not a stray mark', await c.js('surface.allPlaces().length === 1 && !surface.allPlaces()[0].stray'));

// A card for the page
await c.click('Add to the board'); await c.click('Cards for notes…'); await c.until(`[...document.querySelectorAll('dialog .picker span')].some(s => s.textContent === 'Energy')`, 'the notes', 6000);
await c.js(`[...document.querySelectorAll('dialog .picker button')].find(b => b.querySelector('span').textContent === 'Energy').click()`); await sleep(150); await c.click('Add card');
await c.until('surface.boxes.length === 1', 'the card', 9000); await still(); await c.until('surface.guests && !surface.guests.loads.size', 'what the card shows', 9000); await still(); await sleep(400);
await c.shot('board-pictures-2.png');
const left = await color(1, 0.04, 0.03), right = await color(1, 0.96, 0.11), below = await color(1, 0.96, 0.5);
t.ok('the cover of the page is on its card, from one colour to the other', near(left, [0xa1, 0xc4, 0xfd]) && near(right, [0xc2, 0xe9, 0xfb]) && !near(below, [0xc2, 0xe9, 0xfb]), JSON.stringify([left, right, below]));

// Moved with the lasso, undone, and still there when Inkove is opened again
await c.click('Select with lasso'); { const [x, y] = await c.js(`(() => { const p = doc.ink(doc.pages[0].id).find(i => i.rec.src && !i.rec.show).rec.pts, r = surface.host.getBoundingClientRect(); return [r.left + surface.view.tx + (p[0] + 14) * surface.S, r.top + surface.view.ty + (p[4] - 14) * surface.S]; })()`); await c.pen('mousePressed', x, y); await sleep(40); await c.pen('mouseReleased', x, y); await sleep(300);
  t.ok('a tap with the lasso picks the picture', await c.js('surface.selected?.inks.length') === 1 && await c.js('!!surface.selected.inks[0].rec.src && !surface.selected.inks[0].rec.show'));
  await c.draw(c.line(x, y, x + 60, y + 40), 200); await sleep(400); }
const pts = () => c.js(`[...doc.ink(doc.pages[0].id).find(i => i.rec.src && !i.rec.show).rec.pts].map(Math.round)`), moved = await pts();
t.ok('and it can be moved', moved[0] - at[0] > 20 && moved[1] - at[1] > 10, JSON.stringify([at, moved]));
await c.click('Undo'); await sleep(300); t.ok('Undo puts it back', JSON.stringify(await pts()) === JSON.stringify(at), JSON.stringify([at, await pts()]));
await sleep(600); await c.js('window.surface = null; location.reload()'); await sleep(800); await c.until(`location.hash === '${board}' && window.surface?.isReady`, 'the board again', 12000); await still(); await sleep(500);
t.ok('everything is there when Inkove is opened again', await c.js('doc.ink(doc.pages[0].id).length') === 3); await c.shot('board-pictures-3.png');
const failed = t.done(c.errors); await c.close(); process.exit(failed ? 1 : 0);
