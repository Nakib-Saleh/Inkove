// Buttons and pages that answer the first tap: with a hand resting on the page, with a finger or pen that slips, and after the browser lost track of the pen.
import { checks, open, sleep } from './chrome.mjs';
const c = await open(process.argv[2]), t = checks('touching');
/** What is on the glass, by number: the hand is 7 and a finger 1. */
const on = new Map();
const points = ids => ids.map(id => { const [x, y, r = 8] = on.get(id); return { id, x, y, radiusX: r, radiusY: r }; });
const glass = (type, ids = [...on.keys()]) => c.send('Input.dispatchTouchEvent', { type, touchPoints: points(ids) });
const land = async (id, x, y, r) => { on.set(id, [x, y, r]); await glass('touchStart'); };
const slide = async (id, x, y) => { on.set(id, [x, y, on.get(id)[2]]); await glass('touchMove'); };
/** An end names the ones that lift. The last one ends everything. */
const lift = async id => { await (on.size > 1 ? glass('touchEnd', [id]) : glass('touchEnd', [])); on.delete(id); };
const tap = async (label, slip = 0, down = 0) => { const at = await c.center(c.byLabel(label)); if (!at) return; const [x, y] = at; await land(1, x, y); await sleep(30); if (slip || down) { await slide(1, x + slip / 2, y + down / 2); await slide(1, x + slip, y + down); } await sleep(20); await lift(1); await sleep(60); };
const tool = () => c.js(`JSON.parse(localStorage.getItem('tools') ?? '{}').tool ?? 'ball'`), inks = () => c.js('doc.ink(doc.pages[0].id).length'), top = () => c.js('surface.view.ty'), menu = () => c.js(`!!document.querySelector('.popover.options')`);

await c.click('Start a notebook');
await c.until('window.surface && doc.ink(doc.pages[0].id)', 'the notebook to open'); await sleep(300);

/* ---------- a hand on the page ---------- */
await c.draw(c.line(400, 300, 560, 320), 200); await sleep(30);
await land(7, 700, 620, 34); await sleep(500);
await tap('Highlighter'); t.ok('one tap picks a pen while the hand rests on the page', await tool() === 'marker', await tool());
await tap('Eraser'); t.ok('and another one', await tool() === 'eraser', await tool());
await tap('Eraser'); await sleep(200); t.ok('a tap on the chosen tool opens its settings', await menu());
await tap('Only what you touch'); t.ok('and a tap in there works too', await c.js(`JSON.parse(localStorage.getItem('tools')).eraser.whole === false`)); await tap('Whole strokes');
await tap('Eraser'); await sleep(60); t.ok('and closes them', !await menu());
await tap('Ballpoint'); await tap('Undo'); t.ok('undo works once for one tap', await inks() === 0, await inks());
await tap('Redo'); t.ok('and redo', await inks() === 1, await inks());
await lift(7); await sleep(100);

/* ---------- a tap that slips ---------- */
await tap('Highlighter', 9, 14); t.ok('a tap that slips a little counts', await tool() === 'marker', await tool());
await tap('Ballpoint'); t.ok('a tap without a hand works once', await tool() === 'ball', await tool());
await tap('Highlighter', 0, 90); t.ok('sliding off a button does nothing', await tool() === 'ball', await tool());
await tap('Undo'); t.ok('one tap is one undo', await inks() === 0, await inks()); await tap('Redo');
await tap('Undo'); await tap('Redo'); await tap('Undo'); await tap('Redo'); t.ok('quick taps all count', await inks() === 1, await inks());
// The buttons keep working for a mouse.
await c.click('Lasso').catch(() => c.click('Select with lasso')); t.ok('the mouse still clicks once', await tool() === 'lasso', await tool()); await c.click('Ballpoint');

/* ---------- the browser loses the pen ---------- */
const lose = type => c.js(`addEventListener(${JSON.stringify(type)}, e => { e.stopImmediatePropagation(); }, { capture: true, once: true })`);
let had = await inks();
await lose('pointerup'); await c.draw(c.line(400, 380, 560, 400), 160); await sleep(80);
await c.draw(c.line(400, 430, 560, 450), 160); await sleep(80);
t.ok('the next stroke is written, and the lost one is kept', await inks() === had + 2, await inks() - had);
await sleep(500);
let y = await top(); await c.fingers([c.line(600, 600, 600, 480)], 200); await sleep(200);
t.ok('and a finger scrolls', await top() < y - 60, await top() - y);

/* ---------- a finger that the browser lost ---------- */
await sleep(300); await lose('pointerup'); await c.fingers([c.line(600, 500, 600, 505)], 60); await sleep(300);
let s = await c.js('surface.view.s'); y = await top();
await c.fingers([c.line(600, 480, 600, 600)], 200); await sleep(300);
t.ok('one finger scrolls and does not zoom', await c.js('surface.view.s') === s && await top() > y + 60, `${await c.js('surface.view.s') / s} ${await top() - y}`);

/* ---------- right after writing ---------- */
await sleep(500); await c.draw(c.line(400, 380, 520, 390), 140);
y = await top(); await sleep(170); await c.fingers([c.line(600, 600, 600, 440)], 180); await sleep(250);
t.ok('a finger scrolls right after the pen', await top() < y - 60, await top() - y);
// But the hand that comes down after the pen must not move the page.
await sleep(500); await c.draw(c.line(400, 380, 520, 390), 140);
y = await top(); await sleep(170); await land(7, 640, 600, 34); for (let i = 1; i < 12; i++) { await slide(7, 640 + i * 3, 600 + i * 2); await sleep(12); } await lift(7); await sleep(200);
t.ok('a hand that lands after the pen leaves the page alone', Math.abs(await top() - y) < 1, await top() - y);

/* ---------- the same on a typed page ---------- */
await c.click('New page'); await c.until('window.layer?.view && window.page', 'a new page'); await sleep(300);
const written = () => c.js('layer.areas.reduce((n, a) => n + a.strokes.length, 0)');
await c.draw(c.line(420, 420, 560, 440), 160); await sleep(100); had = await written();
await lose('pointerup'); await c.draw(c.line(420, 480, 560, 500), 160); await sleep(80);
await c.draw(c.line(420, 530, 560, 550), 160); await sleep(150);
t.ok('on a typed page the next stroke is written too, and the lost one is kept', await written() === had + 2, await written() - had);
t.ok('and the page listens again', await c.js('!layer.busy'));
await sleep(400); await land(7, 700, 640, 34); await sleep(400);
await tap('Highlighter'); t.ok('one tap picks a pen there with a hand on the page', await tool() === 'marker', await tool()); await tap('Ballpoint');
await tap('Undo'); await sleep(80); t.ok('and one tap is one undo', await written() === had + 1, await written() - had); await lift(7);

await c.close();
process.exit(t.done(c.errors) ? 1 : 0);
