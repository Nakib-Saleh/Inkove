// Slides and cards on a whiteboard: they are live, what is written on a slide is in its notebook, and their names lead there and back.
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checks, open, sleep } from './chrome.mjs';
import { deck } from './deck.mjs';
const c = await open(process.argv[2]), t = checks('board-slides'), folder = mkdtempSync(join(tmpdir(), 'inkove-export-'));
const still = () => c.until('surface.isReady && !surface.motion && !surface.work && surface.view.s === surface.S && surface.covered() && !surface.raf', 'everything to settle', 9000);
const sharp = () => c.until('surface.guests && !surface.guests.loads.size && !surface.raf && !surface.work && surface.around(surface.view, 0).every(([i, j]) => { const t = surface.tiles.get(`${surface.S}:${i}:${j}`); return t && !t.soft && !t.stale; })', 'the slides to be sharp', 9000);
/** A place on box `i`, as parts of its width and height, on the screen. */
const on = (i, u, v) => c.js(`(() => { const b = surface.boxes[${i}].rec.pts, r = surface.host.getBoundingClientRect(); return [r.left + surface.view.tx + (b[0] + (b[3] - b[0]) * ${u}) * surface.S, r.top + surface.view.ty + (b[1] + (b[4] - b[1]) * ${v}) * surface.S]; })()`);
const stroke = async (i, u0, v0, u1, v1, ms = 200, j = i) => { const [a, b] = await on(i, u0, v0), [x, y] = await on(j, u1, v1); await c.draw(c.line(a, b, x, y), ms); await sleep(150); };
const book = (i = 0) => `surface.guests.on(surface.boxes[${i}]).doc`, inkOn = i => c.js(`(() => { const o = surface.guests.on(surface.boxes[${i}]); return o.doc.ink(o.page.id).length; })()`), onBoard = () => c.js('doc.ink(doc.pages[0].id).filter(i => !i.rec.show).length');
/** How many dark, or blue, pixels are on this part of the screen. */
const count = (x, y, w, h, test = 'd[i] < 110 && d[i + 2] < 130') => c.js(`(() => { let n = 0; for (const s of surface.tiles.values()) { const r = s.canvas.getBoundingClientRect(), k = s.canvas.width / r.width, x0 = Math.max(0, (${x} - r.left) * k), y0 = Math.max(0, (${y} - r.top) * k), x1 = Math.min(s.canvas.width, (${x + w} - r.left) * k), y1 = Math.min(s.canvas.height, (${y + h} - r.top) * k); if (x1 - x0 < 1 || y1 - y0 < 1) continue; const d = s.canvas.getContext('2d').getImageData(x0, y0, x1 - x0, y1 - y0).data; for (let i = 0; i < d.length; i += 4) if (${test}) n++; } return n; })()`);
const view = () => c.js('({ ...surface.position() })'), near = (a, b, more = 2) => Math.hypot(a.x - b.x, a.y - b.y) * b.s < more && Math.abs(a.s / b.s - 1) < 0.002;
const tap = async ([x, y]) => { await c.touchAt('touchStart', [x, y]); await sleep(40); await c.touchAt('touchEnd'); await sleep(350); };
const nameAt = i => c.js(`(() => { const r = surface.tagged.get(surface.boxes[${i}].rec.id).el.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);

await c.pick('Import', [await deck('Lecture 3.pdf', 6)]);
await c.until('window.doc && surface.views[0]?.canvas', 'the deck', 25000);
await c.click('New page'); await c.until(`document.querySelector('.title, [aria-label="Page name"], [placeholder="Untitled"]')`, 'a typed page').catch(() => {}); await sleep(300); await c.type('Energy'); await c.key('Enter'); await c.type('Energy is never lost'); await sleep(900);
await c.click('New whiteboard'); await c.until('window.surface?.isReady', 'the board to open'); await still();
await c.click('Notebook name'); await c.type('Physics'); await c.key('Enter');
if (await c.js(`!!document.querySelector('[aria-label="Hide sidebar"]')`)) { await c.click('Hide sidebar'); await sleep(400); await still(); }

// Three slides
await c.click('Add to the board'); await c.click('Pages of a notebook or PDF…'); await c.click('Lecture 3'); await c.until(`document.querySelectorAll('.page-pick li').length === 6`, 'its pages', 9000);
for (const n of [1, 3, 4]) await c.click(`Page ${n}`);
await c.shot('board-slides-pick.png'); await c.click('Add 3 pages'); await c.until('surface.boxes.length === 3', 'the slides', 20000); await still(); await sharp();
t.ok('three slides are on the board, chosen, with their names', await c.js(`JSON.stringify([...surface.tagged.values()].map(x => x.text))`) === '["Lecture 3 · 1","Lecture 3 · 3","Lecture 3 · 4"]' && await c.js('surface.selected?.inks.length') === 3);
t.ok('all of them on the screen', await c.js(`surface.boxes.every(b => { const s = surface.seen(); return b.box.x0 > s.x0 && b.box.x1 < s.x1 && b.box.y0 > s.y0 && b.box.y1 < s.y1; })`));
t.ok('their pictures are small enough to stay everywhere', await c.js(`(async () => { const db = await new Promise(r => { const q = indexedDB.open('interleaf'); q.onsuccess = () => r(q.result); }); const all = await new Promise(r => { db.transaction('stored').objectStore('stored').getAll().onsuccess = e => r(e.target.result); }); db.close(); const mine = all.filter(f => surface.boxes.some(b => b.rec.src === f.id)); return mine.length === 3 && mine.every(f => f.size > 2000 && f.size < 100000); })()`));
await c.shot('board-slides-1.png');

// Writing on a slide: it is in its notebook
await c.click('Ballpoint'); await sleep(150);
await stroke(0, 0.1, 0.75, 0.5, 0.75); await stroke(0, 0.1, 0.85, 0.5, 0.88);
t.ok('ink on a slide belongs to the slide', await inkOn(0) === 2 && await onBoard() === 0, `${await inkOn(0)} on the slide, ${await onBoard()} on the board`);
const [px, py] = await on(0, 0.1, 0.7), [qx, qy] = await on(0, 0.5, 0.92);
t.ok('and shows there', await count(px, py, qx - px, qy - py) > 300, await count(px, py, qx - px, qy - py));
await c.click('Undo'); await sleep(150); t.ok('undo on the board takes it from the slide', await inkOn(0) === 1); await c.click('Redo'); await sleep(150); t.ok('and redo brings it back', await inkOn(0) === 2);

// Between slides
await stroke(0, 0.8, 0.3, 0.1, 0.3, 300, 1);
t.ok('an arrow from one slide to another belongs to the board', await onBoard() === 1 && await inkOn(0) === 2 && await inkOn(1) === 0);
t.ok('ink on a slide is as thick as on the board', Math.abs(await c.js(`(() => { const o = surface.guests.on(surface.boxes[0]); return o.doc.ink(o.page.id)[0].rec.size * o.k / doc.ink(doc.pages[0].id).find(i => !i.rec.show).rec.size; })()`) - 1) < 0.02);
await stroke(1, 0.1, 0.8, 0.45, 0.8);
t.ok('each slide has its own ink', await inkOn(1) === 1);
await sleep(400); await c.shot('board-slides-2.png');

// The eraser takes ink from slides and from the board, and never the slide itself
await c.click('Eraser'); await stroke(1, 0.2, 0.7, 0.2, 0.95); t.ok('the eraser works on a slide', await c.js(`(() => { const o = surface.guests.on(surface.boxes[1]); return o.doc.ink(o.page.id).length !== 1; })()`) && await c.js('surface.boxes.length') === 3, await inkOn(1));
await c.click('Undo'); await sleep(150); t.ok('which can be undone', await inkOn(1) === 1);

// Moving a slide takes its ink along
await c.click('Select with lasso'); { const [x, y] = await on(1, 0.7, 0.35); await c.pen('mousePressed', x, y); await sleep(40); await c.pen('mouseReleased', x, y); await sleep(250); }
t.ok('a tap with the lasso chooses the slide', await c.js(`surface.selected?.inks.length === 1 && surface.selected.inks[0].rec.show === 'page'`));
const before = await c.js(`JSON.stringify([...surface.boxes[1].rec.pts].map(Math.round))`), ink1 = await c.js(`(() => { const o = surface.guests.on(surface.boxes[1]); return JSON.stringify([...o.doc.ink(o.page.id)[0].rec.pts]); })()`);
{ const [x, y] = await on(1, 0.7, 0.35); await c.draw(c.line(x, y, x + 10, y + 200), 300); await sleep(300); }
const after = await c.js(`JSON.stringify([...surface.selected.inks[0].rec.pts].map(Math.round))`);
t.ok('dragging it moves it', after !== before, `${before} ${after}`);
t.ok('and its ink stays where it was on the slide', await c.js(`(() => { const box = surface.selected.inks[0], o = surface.guests.on(box); return o && JSON.stringify([...o.doc.ink(o.page.id)[0].rec.pts]); })()`) === ink1);
await still(); await sharp(); await c.shot('board-slides-3.png');
await c.click('Undo'); await sleep(200);

// Choosing ink on a slide, and dragging it off
{ const at = [[0.05, 0.68], [0.55, 0.68], [0.55, 0.95], [0.05, 0.95], [0.05, 0.68]], pts = []; for (const [u, v] of at) pts.push(await on(0, u, v)); await c.draw(u => { const i = Math.min(3, Math.floor(u * 4)), f = u * 4 - i; return [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * f, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * f]; }, 400); await sleep(250); }
t.ok('a loop inside a slide chooses its ink', await c.js(`surface.selected?.inks.length === 2 && surface.selected.inks.every(i => i.rec.page !== doc.pages[0].id)`), await c.js('surface.selected?.inks.length ?? 0'));
await c.shot('board-slides-4.png');
{ const [x, y] = await on(0, 0.3, 0.8), [a, b] = await on(2, 0.3, 0.8); await c.draw(c.line(x, y, a, b), 300); await sleep(300); }
t.ok('dragged to another slide it belongs to that one', await onBoard() === 1 && await inkOn(0) === 0 && await inkOn(2) === 2, `${await onBoard()} ${await inkOn(0)} ${await inkOn(2)}`);
await c.click('Undo'); await sleep(200); t.ok('and back with one undo', await inkOn(0) === 2 && await inkOn(2) === 0); await c.js(`surface.select(null)`);
{ const at = [[0.05, 0.68], [0.55, 0.68], [0.55, 0.95], [0.05, 0.95], [0.05, 0.68]], pts = []; for (const [u, v] of at) pts.push(await on(0, u, v)); await c.draw(u => { const i = Math.min(3, Math.floor(u * 4)), f = u * 4 - i; return [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * f, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * f]; }, 400); await sleep(250); }
{ const [x, y] = await on(0, 0.3, 0.8), [a, b] = await on(0, 1.4, 1.6); await c.draw(c.line(x, y, a, b), 300); await sleep(300); }
t.ok('dragged off the slide it belongs to the board', await onBoard() === 3 && await inkOn(0) === 0 && await c.js('surface.selected?.inks.length') === 2, `${await onBoard()} ${await inkOn(0)}`);
await c.click('Undo'); await sleep(200); t.ok('and one undo puts it back', await onBoard() === 1 && await inkOn(0) === 2, `${await onBoard()} ${await inkOn(0)}`);

// Its name leads to its notebook, and Back to the same spot
await c.click('Ballpoint'); await c.fingers([c.line(600, 500, 560, 520)], 200); await still(); const spot = await view();
await tap(await nameAt(1)); await c.until(`document.querySelector('.name')?.value === 'Lecture 3' && surface.views.length === 6 && surface.views[2].canvas`, 'its notebook', 9000);
t.ok('a tap on the name of a slide opens its notebook there', await c.js('surface.position().page === doc.pages[2].id'));
t.ok('with what was written on the board', await c.js(`doc.load(doc.pages[2].id).then(i => i.length)`) === 1 && await c.js(`doc.load(doc.pages[0].id).then(i => i.length)`) === 2);
await c.shot('board-slides-5.png');
await c.draw(c.line(500, 500, 700, 520), 200); await sleep(200);
await c.js('history.back()'); await c.until(`document.querySelector('.name')?.value === 'Physics' && surface.isReady`, 'the board again', 9000); await still(); await sharp();
t.ok('Back returns to the same spot', near(await view(), spot), JSON.stringify([spot, await view()]));
t.ok('and what was written in the notebook shows on the board', await inkOn(1) === 2);
await c.shot('board-slides-6.png');

// A part of a page
await c.click('Add to the board'); await c.click('Pages of a notebook or PDF…'); await c.click('Lecture 3'); await c.until(`document.querySelectorAll('.page-pick li').length === 6`, 'its pages', 9000); await c.click('Page 2'); await c.click('Only a part…');
await c.until(`document.querySelector('.part-sheet canvas')`, 'the page', 9000);
{ const [x, y, w, h] = await c.js(`(() => { const r = document.querySelector('.part-sheet').getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; })()`); await c.draw(c.line(x + w * 0.05, y + h * 0.08, x + w * 0.6, y + h * 0.25), 250); }
await c.click('Show this part'); await c.until('surface.boxes.length === 4', 'the part', 9000); await still(); await sharp();
t.ok('a part of a page is on the board, below what was there', await c.js(`(() => { const b = surface.boxes[3], p = b.rec.show; return Array.isArray(p) && Math.abs(p[0] - 48) < 6 && b.box.y0 > Math.max(...surface.boxes.slice(0, 3).map(x => x.box.y1)); })()`), await c.js('JSON.stringify(surface.boxes.map(b => [b.rec.show, [...b.rec.pts].map(Math.round)]))'));
await c.click('Ballpoint'); await stroke(3, 0.3, 0.8, 0.7, 0.8);
t.ok('and can be written on', await inkOn(3) === 1 && await c.js(`(() => { const o = surface.guests.on(surface.boxes[3]), b = o.doc.ink(o.page.id)[0].box; return b.x0 > o.area.x0 && b.x1 < o.area.x1 && b.y1 < o.area.y1 && b.y0 > o.area.y0; })()`));

// Cards
await c.click('Add to the board'); await c.click('Cards for notes…');
await c.js(`[...document.querySelectorAll('dialog .picker button')].filter(b => ['Energy', 'Lecture 3'].includes(b.querySelector('span').textContent)).forEach(b => b.click())`); await sleep(150);
t.ok('the board itself can not be a card on it', await c.js(`![...document.querySelectorAll('dialog .picker span')].some(s => s.textContent === 'Physics')`));
await c.shot('board-slides-cards.png'); await c.click('Add 2 cards'); await c.until('surface.boxes.length === 6', 'the cards', 9000); await still(); await sharp(); await c.shot('board-slides-7.png');
await c.click('Ballpoint'); await sleep(150); const spot2 = await view(), energy = await c.js(`surface.boxes.findIndex(b => b.rec.link.startsWith('#/page/'))`);
await tap(await on(energy, 0.5, 0.5)); await c.until(`location.hash.startsWith('#/page/')`, 'the page of the card', 5000); await sleep(700);
t.ok('a tap on a card opens the note', await c.js(`document.body.innerText.includes('Energy is never lost')`));
t.ok('which says that the board links to it', await c.until(`document.querySelector('.linked')?.innerText.includes('Physics')`, 'linked from', 4000).then(() => true, () => false)); await c.shot('board-slides-8.png');
await c.js('history.back()'); await c.until(`document.querySelector('.name')?.value === 'Physics' && surface.isReady`, 'the board again', 9000); await still(); await sharp();
t.ok('and Back returns here too', near(await view(), spot2), JSON.stringify([spot2, await view()]));

// The whole board from far away, the places, a duplicate
await c.key('Home'); await sleep(1200); await still(); await c.shot('board-slides-9.png'); t.ok('far out the names of slides are hidden', await c.js('surface.out() ? surface.tags.hidden : !surface.tags.hidden')); await c.key('Home'); await sleep(1000); await still();
await c.click('Places'); await sleep(900); await c.shot('board-slides-10.png'); await c.click('Close places'); await c.key('Home'); await sleep(1000); await still();
await c.click('Select with lasso'); { const [x, y] = await on(0, 0.7, 0.3); await c.pen('mousePressed', x, y); await sleep(40); await c.pen('mouseReleased', x, y); await sleep(250); } await c.click('Duplicate'); await sleep(300); await sharp();
t.ok('the copy of a slide shows the same page', await c.js('surface.boxes.length') === 7 && await c.js(`(() => { const p = i => surface.guests.on(i)?.page.id, [a] = surface.selected.inks; return p(a) === p(surface.boxes[0]); })()`));
await c.click('Delete'); await sleep(200); t.ok('deleting a slide leaves its page alone', await c.js('surface.boxes.length') === 6 && await inkOn(0) === 2);

// Its notebook goes to the trash, and comes back
if (await c.js(`!document.querySelector('[aria-label="Hide sidebar"]')`)) await c.js(`document.querySelector('[aria-label^="Show sidebar"]').click()`); await sleep(400);
await c.js(`[...document.querySelectorAll('.tree-row')].find(r => r.textContent.includes('Lecture 3')).querySelector('button.icon, [aria-label^="Actions"]').click()`); await sleep(200); await c.click('Move to trash'); await c.until(`document.querySelector('dialog[open]')`, 'the question', 4000).catch(() => {});
t.ok('it says where the notebook is shown before it goes', await c.js(`document.querySelector('dialog[open]')?.innerText.includes('Physics')`)); await c.js(`[...document.querySelectorAll('dialog[open] button')].find(b => b.textContent === 'Move to trash')?.click()`);
const texts = () => c.js(`JSON.stringify([...surface.tagged.values()].map(x => x.text))`), trashed = async () => JSON.parse(await texts()).filter(x => x === 'Lecture 3 is in the trash').length;
await c.until(`[...surface.tagged.values()].filter(x => x.text === 'Lecture 3 is in the trash').length === 5`, 'the names to say so', 4000).catch(() => {}); await still();
t.ok('slides and cards of a notebook in the trash say so', await trashed() === 5, await texts()); await c.shot('board-slides-11.png');
await c.js(`[...document.querySelectorAll('button')].findLast(b => b.textContent.trim() === 'Undo').click()`); await c.until(`surface.tagged.size === 4 && surface.guests.on(surface.boxes[0])`, 'the slides again', 5000).catch(() => {});
t.ok('and are back when it is back', await c.js(`JSON.stringify([...surface.tagged.values()].map(x => x.text))`) === '["Lecture 3 · 1","Lecture 3 · 3","Lecture 3 · 4","Lecture 3 · 2"]' && await inkOn(0) === 2, await texts());
await c.click('Hide sidebar'); await sleep(400);

// A page of a notebook with typed text and tape
await c.click('New notebook'); await c.until(`window.doc?.pages.length === 1 && surface.views[0]?.canvas && document.querySelector('.name')?.value !== 'Physics'`, 'a notebook', 9000); await sleep(300);
await c.click('Notebook name'); await c.type('Proofs'); await c.key('Enter'); await c.click('Ballpoint');
for (let r = 0; r < 4; r++) { await c.draw(u => [420 + 500 * u, 260 + r * 60 + 14 * Math.sin(u * 30)], 200); await sleep(60); }
await c.js(`(() => { const p = doc.pages[0], Ink = doc.ink(p.id)[0].constructor, rec = doc.ink(p.id)[0].rec; doc.change([], [new Ink({ ...rec, id: crypto.randomUUID(), order: doc.nextOrder(), pen: 'tape', color: '#f5c26b', size: 40, pts: Float32Array.from([rec.pts[0], rec.pts[1] + 62, 40, rec.pts[0] + 200, rec.pts[1] + 62, 40]) })]); })()`); await sleep(500);
await c.js('history.back()'); await c.until(`document.querySelector('.name')?.value === 'Physics' && surface.isReady`, 'the board again', 9000); await still();
await c.click('Add to the board'); await c.click('Pages of a notebook or PDF…'); await c.click('Proofs'); await c.until(`document.querySelectorAll('.page-pick li').length === 1`, 'its page', 9000); await c.click('Page 1'); await c.click('Add page');
await c.until('surface.boxes.length === 7', 'the page', 9000); await still(); await sharp(); await c.shot('board-slides-12.png');
t.ok('a page of a notebook is there with its writing', await inkOn(6) === 5);
{ await c.click('Ballpoint'); const [x, y] = await c.js(`(() => { const o = surface.guests.on(surface.boxes[6]), b = o.doc.ink(o.page.id).find(i => i.rec.pen === 'tape').box, r = surface.host.getBoundingClientRect(); return [r.left + surface.view.tx + (o.x + (b.x0 + b.x1) / 2 * o.k) * surface.S, r.top + surface.view.ty + (o.y + (b.y0 + b.y1) / 2 * o.k) * surface.S]; })()`);
  const all = () => c.js(`(() => { let n = 0; for (const s of surface.tiles.values()) { const r = s.canvas.getBoundingClientRect(), k = s.canvas.width / r.width, X = Math.round((${x} - r.left) * k), Y = Math.round((${y} - r.top) * k); if (X >= 0 && Y >= 0 && X < s.canvas.width && Y < s.canvas.height) { const d = s.canvas.getContext('2d').getImageData(X, Y, 1, 1).data; n = [d[0], d[1], d[2]].join(); } } return n; })()`);
  const closed = await all(); await tap([x, y]); await sleep(300); const lifted = await all(); t.ok('tape on a page can be lifted on the board', closed !== lifted && await inkOn(6) === 5 && await c.js(`document.querySelector('.name').value`) === 'Physics', `${closed} ${lifted}`); await tap([x, y]); }

// Reading only, and a dark board
await c.click('Read mode: the pen only scrolls'); await sleep(400); await c.shot('board-slides-13.png'); const spot3 = await view();
await c.draw(c.line(500, 400, 700, 420), 200); await sleep(700); await c.draw(c.line(700, 420, 500, 400), 200); await sleep(1000); await still(); t.ok('nothing is written while reading', await inkOn(6) === 5 && await onBoard() === 1);
await tap(await nameAt(6)); await c.until(`document.querySelector('.name')?.value === 'Proofs'`, 'its notebook', 5000).then(() => t.ok('names lead there while reading too', true), () => t.ok('names lead there while reading too', false));
if (await c.js(`document.querySelector('.name')?.value === 'Proofs'`)) { await c.js('history.back()'); await c.until(`document.querySelector('.name')?.value === 'Physics' && surface.isReady`, 'the board again', 9000); await still(); }
await c.click('Stop reading, and write again'); await sleep(300);
await c.js(`doc.setPaper([doc.pages[0].id], { ...doc.pages[0].paper, color: 'dark' })`); await sleep(300); await c.key('Home'); await sleep(1000); await still(); await sharp(); await c.shot('board-slides-14.png');
{ const n = await c.js(`(() => { const line = doc.ink(doc.pages[0].id).find(i => !i.rec.show), a = surface.boxes[0].box, p = [...line.rec.pts]; let light = 0, dark = 0; const at = (x, y) => { for (const s of surface.tiles.values()) { if (x < s.area.x0 || x > s.area.x1 || y < s.area.y0 || y > s.area.y1) continue; const t = surface.targetFor(s.canvas, s.s, s.i, s.j), d = t.ctx.getImageData(Math.round(t.x + x * t.res) - 1, Math.round(t.y + y * t.res) - 1, 3, 3).data; const v = []; for (let i = 0; i < d.length; i += 4) v.push(d[i]); return v; } return []; };
  for (let i = 0; i < p.length; i += 3) { const v = at(p[i], p[i + 1]); if (p[i] < a.x1 - 6) { if (v.some(x => x < 140)) dark++; } else if (p[i] > a.x1 + 6 && p[i] < surface.boxes[1].box.x0 - 6 && v.some(x => x > 110)) light++; } return [dark, light]; })()`); t.ok('on a dark board a line is dark over a white slide, and light beside it', n[0] > 3 && n[1] > 0, JSON.stringify(n)); }
await c.click('Undo'); await sleep(300); await still();

// Saved as a PDF and as a picture
const save = async (how, name) => {
  await c.click('Places'); await sleep(200); await c.click('Export the whiteboard'); await c.until(`document.querySelectorAll('dialog input[type=radio]').length === 3`, 'the dialog', 6000); await c.js(`[...document.querySelectorAll('dialog input[type=radio]')][${how}].click()`); await sleep(100);
  await c.until(`[...document.querySelectorAll('dialog button')].some(b => /^Save \\(/.test(b.textContent) && !b.disabled)`, 'the finished file', 30000); const says = await c.js(`document.querySelector('dialog [role=status]').textContent`);
  await c.js(`[...document.querySelectorAll('dialog button')].find(b => /^Save \\(/.test(b.textContent)).click()`); await sleep(200);
  const text = await c.js(`savedFile.then(b => { const u = new Uint8Array(b); let s = ''; for (let i = 0; i < u.length; i += 9000) s += String.fromCharCode(...u.subarray(i, i + 9000)); return btoa(s); })`), path = join(folder, name);
  writeFileSync(path, Buffer.from(text, 'base64')); if (await c.js(`!!document.querySelector('[aria-label="Close places"]')`)) await c.click('Close places');
  return { path, says, size: text.length * 0.75 };
};
await c.js(`HTMLAnchorElement.prototype.click = function () { window.savedFile = fetch(this.href).then(r => r.arrayBuffer()); }; navigator.canShare = () => false;`);
const png = await save(2, 'Board.png'); t.ok('a picture of it with the slides', /^A picture of the whole board is ready/.test(png.says) && png.size > 150_000, `${png.says} ${png.size}`);
const pdf = await save(1, 'Board.pdf'); t.ok('and a small PDF', pdf.size < 200_000, pdf.size); if (process.env.KEEP) console.log(png.path);
await c.pick('Import', [pdf.path]); await c.until(`document.querySelector('.name')?.value === 'Board' && surface.views[0]?.canvas`, 'the PDF', 15000); await sleep(2500); await c.shot('board-slides-15.png');
await c.click('Find in the slides'); await c.type('Kinetic energy'); await c.until(`/of 4$/.test(document.querySelector('.findbar [role=status]').textContent)`, 'the words of the slides', 6000).catch(() => {});
// (also in the part of a slide: what lies beside it can't be seen, but it is in the file)
t.ok('the slides in the PDF are real ones, whose words can be found', /of 4$/.test(await c.js(`document.querySelector('.findbar [role=status]').textContent`)), await c.js(`document.querySelector('.findbar [role=status]').textContent`));
t.done(c.errors); await c.close();
