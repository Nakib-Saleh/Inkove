// A place on a whiteboard in a typed page: all of it, live both ways. It grows with what is written, and follows when the place is moved.
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checks, open, sleep } from './chrome.mjs';
import { deck } from './deck.mjs';
const c = await open(process.argv[2]), t = checks('board-window'), folder = mkdtempSync(join(tmpdir(), 'inkove-export-'));
const fail = async e => { console.log(e.stack); console.log(await c.js(`JSON.stringify(window.surface && { ready: surface.isReady, motion: !!surface.motion, work: surface.work, s: surface.view?.s, S: surface.S, covered: surface.covered?.(), raf: surface.raf, at: location.hash })`).catch(String)); await c.shot('board-window-failed.png'); t.done(c.errors); await c.close(); process.exit(1); };
process.on('uncaughtException', fail); process.on('unhandledRejection', fail);
const still = () => c.until('surface.isReady && !surface.motion && !surface.work && surface.view.s === surface.S && surface.covered() && !surface.raf', 'everything to settle', 9000);
const WIN = `(() => { const a = window.layer?.areas?.find(a => a.win); return a && a.win; })()`;
const drawn = () => c.until(`(() => { const w = ${WIN}; return w && w.open && w.k && w.tiles.some(t => t.near) && w.tiles.every(t => !t.near || (t.canvas && !t.stale && !t.job)); })()`, 'the window to be drawn', 9000);
const area = () => c.js(`({ ...${WIN}.area })`), size = a => [Math.round(a.x1 - a.x0), Math.round(a.y1 - a.y0)];
const paper = () => c.js(`(() => { const r = document.querySelector('.window-paper').getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; })()`);
const name = () => c.js(`document.querySelector('.window-name').textContent`), strokes = () => c.js(`${WIN}.strokes.length`), all = () => c.js(`${WIN}.doc.ink(${WIN}.page.id).length`);
/** Dark pixels in a window, in units of the board. */
const dark = (x0, y0, x1, y1, test = 'd[i] < 110 && d[i + 2] < 130') => c.js(`(() => { const w = ${WIN}; let n = 0; for (const t of w.tiles) { if (!t.canvas) continue; const k = t.canvas, res = k.width / (w.area.x1 - w.area.x0), top = w.box(t).y0, X = Math.max(0, Math.round((${x0} - w.area.x0) * res)), Y = Math.max(0, Math.round((${y0} - top) * res)), X2 = Math.min(k.width, Math.round((${x1} - w.area.x0) * res)), Y2 = Math.min(k.height, Math.round((${y1} - top) * res)); if (X2 <= X || Y2 <= Y) continue; const d = k.getContext('2d').getImageData(X, Y, X2 - X, Y2 - Y).data; for (let i = 0; i < d.length; i += 4) if (${test}) n++; } return n; })()`);
/** Where a point of the board is on the screen, on the board itself and in the window. */
const onBoard = (x, y) => c.js(`(() => { const r = surface.host.getBoundingClientRect(); return [r.left + surface.view.tx + ${x} * surface.S, r.top + surface.view.ty + ${y} * surface.S]; })()`);
const inWin = async (x, y) => { const p = await paper(), a = await area(), k = p.w / (a.x1 - a.x0); return [p.x + (x - a.x0) * k, p.y + (y - a.y0) * k]; };
const line = async (where, x0, y0, x1, y1, ms = 160) => { const [a, b] = await where(x0, y0), [x, y] = await where(x1, y1); await c.draw(c.line(a, b, x, y), ms); await sleep(120); };
const menu = async () => { await c.js(`document.querySelector('.window-more').click()`); await c.until(`document.querySelector('.window-menu')`, 'the menu'); await sleep(200); };
const go = async hash => { await c.js(`location.hash = ${JSON.stringify(hash)}`); };
const newBoard = async (title) => { await c.click('New whiteboard'); await c.until('window.surface?.isReady', 'the board to open'); await still(); await c.click('Notebook name'); await c.type(title); await c.key('Enter'); await sleep(100); };

/* ---------- a board with two places ---------- */
await c.pick('Import', [await deck('Lecture 3.pdf', 3)]);
await c.until('window.doc && surface.views[0]?.canvas', 'the deck', 25000);
await newBoard('Physics');
const board = await c.js('location.hash');
const rows = async (x, y, n = 3) => { for (let r = 0; r < n; r++) for (let i = 0; i < 2; i++) await line(onBoard, x + i * 90, y + r * 34, x + i * 90 + 70, y + r * 34 + 8, 90); };
await rows(300, 480); await sleep(300);
const first = await c.js(`surface.allPlaces()[0].first`);
await c.js(`surface.jumpTo({ page: doc.pages[0].id, x: 1000, y: 600, s: surface.home })`); await sleep(300); await still();
await rows(950, 540, 2); await sleep(300);
t.ok('the board has two places', await c.js(`surface.allPlaces().filter(p => !p.stray).length`) === 2, await c.js(`JSON.stringify(surface.allPlaces())`));

/* ---------- into a typed page ---------- */
await c.click('New page'); await c.until('window.page && window.layer?.view && document.querySelector(".typed")', 'a page');
const typed = await c.js('location.hash'); await c.type('Homework'); await c.key('Enter'); await c.type('From the board'); await c.key('Enter');
await c.type('/'); await sleep(60); await c.type('whiteboard'); await sleep(80); await c.shot('board-window-0-menu.png'); await c.key('Enter');
await c.until(`document.querySelector('.picker')`, 'the notebooks');
t.ok('whiteboards are among the notebooks to choose from', (await c.js(`document.querySelector('.picker').textContent`)).includes('Physics'));
await c.js(`[...document.querySelectorAll('.picker button')].find(b => b.textContent.includes('Physics')).click()`);
await c.until(`document.querySelectorAll('.place-pick li canvas').length === 2`, 'the places', 9000); await sleep(500);
await c.shot('board-window-1-places.png');
t.ok('its places are shown as pictures', await c.js(`[...document.querySelectorAll('.place-pick canvas')].every(v => { const d = v.getContext('2d').getImageData(0, 0, v.width, v.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] < 120) n++; return n > 40; })`));
await c.js(`document.querySelector('.place-pick button').click()`);
await c.until(WIN, 'the window'); await drawn(); await sleep(200);
let a = await area();
t.ok('the place is in the page, and only that', a.x0 < 300 && a.x1 > 440 && a.x1 < 700 && await strokes() === 6 && await all() === 10, JSON.stringify([a, await strokes(), await all()]));
t.ok('it is drawn', await dark(295, 470, 470, 580) > 150, await dark(295, 470, 470, 580));
t.ok('about as big as it was written', await c.js(`${WIN}.k`) > 0.7 && await c.js(`${WIN}.k`) < 1.4, await c.js(`${WIN}.k`));
t.ok('with the name of the board', await name() === 'Physics', await name());
t.ok('and the page knows which place it is', await c.js(`${WIN}.win.place`) === first, await c.js(`JSON.stringify(${WIN}.win)`));
await c.shot('board-window-2-page.png');

/* ---------- writing in it ---------- */
await line(inWin, 310, 582, 440, 590); await sleep(500);
t.ok('writing in the window goes to the board', await all() === 11 && await strokes() === 7, `${await all()} ${await strokes()}`);
const s0 = size(a);
await c.until(`${WIN}.area.y1 > ${a.y1 + 10}`, 'the window to grow', 4000); await sleep(200); await drawn();
a = await area();
t.ok('and there is room for the next line again', a.y1 >= 590 + 40, JSON.stringify([s0, size(a), a.y1]));
t.ok('what was there stays where it is', a.x0 <= 300 && await dark(295, 470, 470, 600) > 200);
await c.shot('board-window-3-grown.png');
for (let i = 1; i < 5; i++) { await line(inWin, 310, 582 + i * 34, 440, 590 + i * 34); await sleep(1300); }
t.ok('line after line', await all() === 15 && (await area()).y1 > 590 + 4 * 34 + 35, JSON.stringify([await all(), await area()]));
await c.click('Undo'); await sleep(300);
t.ok('undo on the page takes the last line away', await all() === 14, await all());
await c.click('Redo'); await sleep(300);
t.ok('redo brings it back', await all() === 15, await all());

/* ---------- its name opens the board there ---------- */
await c.js(`document.querySelector('.window-name').click()`); await c.until('window.surface?.isReady && doc.pages.length', 'the board', 9000); await still();
a = await c.js(`surface.allPlaces().find(p => p.first === ${first})?.box`);
const v = await c.js('surface.position()');
t.ok('the name opens the board, at that place', await c.js('location.hash').then(h => h.startsWith(board)) && Math.abs(v.x - (a.x0 + a.x1) / 2) < 60, JSON.stringify([v, a, await c.js('location.hash')]));
await c.shot('board-window-4-board.png');
await line(onBoard, 480, 500, 560, 500); await sleep(400);
await c.js('history.back()'); await c.until(WIN, 'the page again', 9000); await drawn(); await sleep(200);
t.ok('Back goes to the page', await c.js('location.hash') === typed);
t.ok('which shows what was written on the board', await dark(490, 494, 550, 506) > 60, await dark(490, 494, 550, 506));
a = await area();
t.ok('all of it', a.x1 >= 560 + 8, JSON.stringify(a));

/* ---------- the place is moved, on the board ---------- */
await go(board); await c.until('window.surface?.isReady', 'the board'); await still();
await c.js(`surface.goToPlace(surface.allPlaces().find(p => p.first === ${first}))`); await sleep(600); await still();
await c.click('Select with lasso');
{ const [x0, y0] = await onBoard(280, 450), [x1, y1] = await onBoard(590, 750); await c.draw(u => { const p = u * 4, q = p % 1; return p < 1 ? [x0 + (x1 - x0) * q, y0] : p < 2 ? [x1, y0 + (y1 - y0) * q] : p < 3 ? [x1 - (x1 - x0) * q, y1] : [x0, y1 - (y1 - y0) * Math.min(1, q || (u === 1 ? 1 : 0))]; }, 400); }
await sleep(300);
t.ok('the lasso takes the place', await c.js(`!!document.querySelector('.selbar')`)); await c.shot('board-window-5-lasso.png');
await line(onBoard, 340, 485, 340, 985, 500); await sleep(500);
const moved = await c.js(`surface.allPlaces().find(p => p.first === ${first})?.box`);
t.ok('and moves it', moved && moved.y0 > 900, JSON.stringify(moved));
await go(typed); await c.until(WIN, 'the page', 9000); await drawn(); await sleep(300);
a = await area();
t.ok('the page still shows it', a.y0 < moved.y0 && a.y0 > moved.y0 - 200 && a.y1 > moved.y1, JSON.stringify([a, moved]));
t.ok('and it is drawn there', await dark(295, moved.y0 - 5, 600, moved.y1 + 5) > 300, await dark(295, moved.y0 - 5, 600, moved.y1 + 5));
await c.shot('board-window-6-moved.png');

/* ---------- its menu ---------- */
await menu(); await c.shot('board-window-7-menu.png');
t.ok('its menu fits a board', (await c.js(`document.querySelector('.window-menu').textContent`)).includes('Choose another place') && !(await c.js(`document.querySelector('.window-menu').textContent`)).includes('copy of the page'));
await c.click('Small'); await c.key('Escape'); await sleep(400); await drawn();
{ const p = await paper(), w = await c.js(`document.querySelector('.ProseMirror').clientWidth`); t.ok('it can be made small', Math.abs(p.w / w - 0.4) < 0.03, `${p.w} ${w}`); }
await menu(); await c.click('As written'); await c.click('Choose another place…');
await c.until(`document.querySelectorAll('.place-pick li canvas').length === 2`, 'the places again', 9000); await sleep(300);
await c.js(`document.querySelector('.place-pick button').click()`); await sleep(400); await drawn();
const other = await area();
t.ok('another place can be chosen', (other.x0 > 800) !== (a.x0 > 800), JSON.stringify([a, other]));
await c.click('Undo'); await sleep(400); await drawn();
t.ok('and undone', Math.abs((await area()).x0 - a.x0) < 2, JSON.stringify(await area()));

/* ---------- reading, and a new start ---------- */
await sleep(500);
const before = await area(); await c.js('location.reload()'); await sleep(800);
await c.until(WIN, 'the page after a new start', 12000);
const early = await c.js(`document.querySelector('.window-paper').getBoundingClientRect().height`); await drawn(); await sleep(1300);
const late = await c.js(`document.querySelector('.window-paper').getBoundingClientRect().height`);
t.ok('nothing jumps when the page is opened', Math.abs(early - late) < 2, `${early} ${late}`);
t.ok('and it shows the same', size(await area()).every((v, i) => Math.abs(v - size(before)[i]) < 2), JSON.stringify([before, await area()]));

/* ---------- in read mode ---------- */
await c.click('Read mode: the pen only scrolls'); await sleep(300); const had = await all(); a = await area();
await line(inWin, a.x0 + 40, a.y0 + 60, a.x0 + 160, a.y0 + 70); await sleep(200);
t.ok('in read mode it shows, and can not be written in', await all() === had && await dark(a.x0, a.y0, a.x1, a.y1) > 300, `${had} ${await all()}`);
await c.click('Stop reading, and write again'); await sleep(200);

/* ---------- beside the page ---------- */
const row = async (text, item) => { await c.js(`[...document.querySelectorAll('.tree-row')].find(r => r.textContent.includes(${JSON.stringify(text)})).querySelector('button.icon, [aria-label^="Actions"]').click()`); await sleep(250); if (item) await c.click(item); };
const wins = () => c.js(`layer.areas.filter(a => a.win).length`);
await row('Physics', 'Open beside this page'); await c.until(`location.hash.includes('/with/') && window.surface?.isReady`, 'the board beside', 9000); await still();
await c.js(`surface.goToPlace(surface.allPlaces().find(p => p.first !== ${first}))`); await sleep(500); await still();
await c.shot('board-window-8-beside.png');
await c.click('Places'); await c.until(`document.querySelector('.places li')`, 'the places', 5000); await sleep(300);
await c.js(`[...document.querySelectorAll('.places li')].at(0).querySelector('[aria-label*="ctions"], button.icon').click()`); await sleep(250); await c.shot('board-window-9-put.png');
await c.click('Show in the page beside'); await c.until(`layer.areas.filter(a => a.win).length === 2`, 'a second window', 5000).catch(() => {});
t.ok('a place can be put in the page beside, from the list of places', await wins() === 2, await wins());
await c.js(`document.querySelector('.page-pane [aria-label="Undo"]').click()`); await sleep(300);
t.ok('one undo takes it away', await wins() === 1, await wins());
if (await c.js(`!!document.querySelector('[aria-label="Close places"]')`)) await c.click('Close places'); await sleep(300); await still();
// Dragging it across
if (!await c.js(`document.querySelector('.book-pane [aria-label="Select with lasso"]')?.getAttribute('aria-pressed') === 'true'`)) await c.click('Select with lasso');
const b2 = await c.js(`({ ...surface.allPlaces().find(p => p.first !== ${first}).box })`), kept = await c.js(`JSON.stringify(doc.ink(doc.pages[0].id).map(i => [i.rec.id, i.rec.pts[0]]))`);
{ const [x0, y0] = await onBoard(b2.x0 - 14, b2.y0 - 14), [x1, y1] = await onBoard(b2.x0 + 100, b2.y1 + 14); await c.draw(u => [(x0 + x1) / 2 + (x1 - x0) * 0.62 * Math.cos(u * 6.4), (y0 + y1) / 2 + (y1 - y0) * 0.72 * Math.sin(u * 6.4)], 260); await sleep(300); }
const chosen = await c.js('surface.selected?.inks.length'), from = await onBoard(b2.x0 + 35, b2.y0 + 20), to = await c.js(`(() => { const r = [...page.view.dom.children].find(e => e.textContent === 'From the board').getBoundingClientRect(); return [r.left + 60, r.top + r.height / 2]; })()`);
await c.draw(u => [from[0] + (to[0] - from[0]) * u, from[1] + (to[1] - from[1]) * u], 500, { hold: 0 }); await c.until(`layer.areas.filter(a => a.win).length === 2`, 'a window from the drag', 5000).catch(() => {}); await sleep(500);
t.ok('a part of a place dragged into the page shows the whole place', chosen > 0 && await wins() === 2 && await c.js(`(() => { const w = layer.areas.find(a => a.win && a.win.win.place !== ${first}); return !!w && w.win.strokes.length === 4; })()`), `${chosen} ${await wins()} ${await c.js(`JSON.stringify(layer.areas.filter(a => a.win).map(a => [a.win.win, a.win.strokes.length]))`)}`);
t.ok('and it stays on the board as it was', await c.js(`JSON.stringify(doc.ink(doc.pages[0].id).map(i => [i.rec.id, i.rec.pts[0]]))`) === kept);
await c.shot('board-window-10-dragged.png');
// Both are the same board: a line written on one side is on the other at once
if (await c.js(`${c.byLabel('Ballpoint')}?.getAttribute('aria-pressed') !== 'true'`)) await c.click('Ballpoint');
const n0 = await c.js(`layer.areas.find(a => a.win && a.win.win.place !== ${first}).win.strokes.length`); await line(onBoard, b2.x0 + 10, b2.y1 + 20, b2.x0 + 150, b2.y1 + 24); await sleep(400);
t.ok('what is written on the board shows in the page beside it at once', await c.js(`layer.areas.find(a => a.win && a.win.win.place !== ${first}).win.strokes.length`) === n0 + 1);

/* ---------- a slide in the place ---------- */
await c.js(`surface.jumpTo({ page: doc.pages[0].id, x: ${b2.x0 + 80}, y: ${b2.y1 + 160}, s: surface.home })`); await sleep(400); await still();
await c.click('Add to the board'); await c.click('Pages of a notebook or PDF…'); await c.until(`[...document.querySelectorAll('dialog button')].some(b => b.textContent.includes('Lecture 3'))`, 'the notebooks', 6000); await c.js(`[...document.querySelectorAll('dialog button')].find(b => b.textContent.includes('Lecture 3')).click()`); await c.until(`document.querySelectorAll('.page-pick li').length === 3`, 'its pages', 9000);
await c.click('Page 1'); await c.click('Add page'); await c.until('surface.boxes.length === 1', 'the slide', 20000); await still(); await sleep(1500);
const slide = await c.js(`({ ...surface.boxes[0].box })`), place = await c.js(`(() => { const b = surface.boxes[0].box, p = surface.allPlaces().find(p => b.x0 >= p.box.x0 - 1 && b.x1 <= p.box.x1 + 1 && b.y0 >= p.box.y0 - 1 && b.y1 <= p.box.y1 + 1); return p.first; })()`);
await c.shot('board-window-11-slide.png');
console.log('the slide is in the place of', place, 'and the window shows', await c.js(`layer.areas.filter(a => a.win).map(a => a.win.win.place).join()`));

/* ---------- export, deleting and the trash ---------- */
await go(typed); await c.until(`!location.hash.includes('/with/') && ${WIN}`, 'only the page', 6000); await sleep(1200); await drawn(); await c.shot('board-window-12-page.png');
await c.js(`HTMLAnchorElement.prototype.click = function () { window.saved = this.href; window.savedName = this.download; }; navigator.canShare = () => false; 0`);
await c.click('Page actions'); await c.click('Export as Markdown'); await c.until(`[...document.querySelectorAll('dialog button')].some(b => b.textContent.startsWith('Save (') && !b.disabled)`, 'the file', 20000);
await c.js(`[...document.querySelectorAll('dialog button')].find(b => b.textContent.startsWith('Save (')).click()`); await sleep(200);
const zip = join(folder, 'Homework.zip'); writeFileSync(zip, Buffer.from(await c.js(`(async () => { const b = new Uint8Array(await (await fetch(window.saved)).arrayBuffer()); let s = ''; for (let i = 0; i < b.length; i += 9000) s += String.fromCharCode(...b.subarray(i, i + 9000)); return btoa(s); })()`), 'base64'));
console.log(zip);
await c.js(`document.querySelector('dialog[open]')?.close()`); await sleep(200);
t.ok('exported as a file with pictures', await c.js('window.savedName') === 'Homework.zip', await c.js('window.savedName'));
await row('Physics', 'Move to trash'); await c.until(`document.querySelector('dialog[open]')`, 'the question', 4000).catch(() => {});
const asks = await c.js(`document.querySelector('dialog[open]')?.innerText ?? ''`); t.ok('it says where the board is shown before it goes', asks.includes('Homework') && asks.includes('A part of'), asks);
await c.js(`[...document.querySelectorAll('dialog[open] button')].find(b => b.textContent === 'Move to trash')?.click()`); await c.until(`document.querySelector('.window-note')?.textContent.includes('in the trash')`, 'the page to say so', 4000).catch(() => {});
t.ok('the page says that it is in the trash', (await c.js(`document.querySelector('.window-note').textContent`)).includes('"Physics" is in the trash')); await c.shot('board-window-13-trash.png');
await c.js(`[...document.querySelectorAll('button')].findLast(b => b.textContent.trim() === 'Undo').click()`); await sleep(500); await drawn();
t.ok('and shows it again when it is back', await dark(...await area().then(a => [a.x0, a.y0, a.x1, a.y1])) > 300);
t.done(c.errors); await c.close();
