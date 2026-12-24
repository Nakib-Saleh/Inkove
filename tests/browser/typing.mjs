// Typed text on notebook pages: clicking and tapping to type, moving, undo, and what else shows it.
import { checks, open, sleep } from './chrome.mjs';
const c = await open(process.argv[2], { width: 820, height: 1180 }), t = checks('typing');
process.on('uncaughtException', async e => { console.log(e.stack ?? e.message); await c.shot('typing-error.png').catch(() => {}); t.done(c.errors); process.exit(1); });
const still = () => c.until('!surface.motion && !surface.job && !surface.loose && !surface.detailDue && surface.view.s === surface.S && surface.shown().every(v => v.strips.some(s => s.canvas))', 'everything to settle', 9000);
/** A place on a page, in page units, as a place in the window. */
const at = (x, y, page = 0) => c.js(`(() => { const r = surface.views[${page}].el.getBoundingClientRect(), s = surface.view.s; return [r.left + ${x} * s, r.top + ${y} * s]; })()`);
const clickAt = async (x, y) => { await c.mouse('mousePressed', x, y); await sleep(20); await c.mouse('mouseReleased', x, y); await sleep(60); };
const press = async (x, y, page) => clickAt(...await at(x, y, page));
const tap = async (x, y, page) => { const p = await at(x, y, page); await c.touchAt('touchStart', p); await sleep(50); await c.touchAt('touchEnd'); await sleep(80); };
/** A double tap with a finger: a finger types with that, and a single tap on empty paper does nothing. */
const twice = async (x, y, page) => { const p = await at(x, y, page); for (let i = 0; i < 2; i++) { await c.touchAt('touchStart', p); await sleep(40); await c.touchAt('touchEnd'); await sleep(70); } await sleep(40); };
const typing = () => c.js(`!!document.querySelector('.text-box.now')`), texts = (page = 0) => c.js(`doc.typed(doc.pages[${page}].id).map(i => i.rec.typed.text)`);
const stored = () => c.js(`new Promise(r => { const o = indexedDB.open('interleaf'); o.onsuccess = () => { const q = o.result.transaction('boxes').objectStore('boxes').getAll(); q.onsuccess = () => { o.result.close(); r(q.result.map(b => ({ text: b.text, x: b.x, y: b.y, w: b.w, h: b.h, page: b.page }))); }; }; })`);
const keys = async text => { for (const ch of text) { await c.send('Input.dispatchKeyEvent', { type: 'char', text: ch }); } await sleep(40); };
const undo = async () => { await c.key('z', 2); await sleep(80); };

await c.click('Start a notebook'); await c.until('window.surface && doc.ink(doc.pages[0].id)', 'the notebook'); await still();
/* ---------- a finger, before there is any text ---------- */
await sleep(1000); await tap(120, 100); await sleep(600); t.ok('without text yet, one tap with a finger does not type', !await typing());
await twice(120, 100); await c.until(`document.querySelector('.text-box.now')`, 'a box from a double tap', 6000).catch(() => {}); t.ok('a double tap starts the first box', await typing());
await c.key('Escape'); await sleep(150); t.ok('and when nothing is typed it goes away again', !await typing() && (await texts()).length === 0 && !await c.js('doc.canUndo'));
/* ---------- a click, typing, a click elsewhere, typing ---------- */
await press(120, 100); await c.until(`document.querySelector('.text-box.now')`, 'a box to type in');
t.ok('a click on empty paper starts a box, and nothing is drawn', await c.js('doc.ink(doc.pages[0].id).length') === 0);
await keys('# '); await c.type('Projectile motion'); await c.key('Enter');
await c.type('The range is '); await keys('$R = \\frac{v^2 \\sin 2\\theta}{g}$'); await c.type(' when it lands '); await keys('**level**'); await c.type('. '); await c.type('বাংলা লেখা');
await c.key('Enter'); await keys('- '); await c.type('first'); await c.key('Enter'); await c.type('second'); await c.key('Enter'); await c.key('Enter'); await keys('[] '); await c.type('practise');
await sleep(150); await c.shot('typing-1.png');
t.ok('headings, formulas, lists and tasks work as on typed pages', await c.js(`(() => { const b = document.querySelector('.text-box.now'); return [b.querySelectorAll('h1, .katex, .katex .frac-line, strong, ul > li, li.task .check').length, b.querySelector('h1')?.textContent]; })()`).then(([n, h]) => n >= 7 && h === 'Projectile motion'), JSON.stringify(await c.js(`document.querySelector('.text-box.now .typed').innerHTML.slice(0, 900)`)));
await press(420, 700);
t.ok('a click elsewhere goes on in a new box', await typing() && (await texts()).length === 1, JSON.stringify(await texts()));
await c.type('A second thought');
await press(200, 900);
t.ok('and the text before stays', (await texts()).length === 2 && (await texts())[1] === 'A second thought', JSON.stringify(await texts()));
await press(500, 950); t.ok('a click beside an empty box only takes it away', !await typing() && (await texts()).length === 2);
await sleep(500);
t.ok('empty boxes are never stored', (await stored()).length === 2, JSON.stringify(await stored()));
await c.shot('typing-2.png');

/* ---------- undo, in order with ink ---------- */
const [ax, ay] = await at(200, 800);
await c.draw(c.line(ax, ay, ax + 200, ay + 20), 160); await sleep(60);
t.ok('the pen writes', await c.js('doc.ink(doc.pages[0].id).length') === 1);
await press(440, 706); t.ok('a click on text goes on in it', await c.js(`document.querySelector('.text-box.now')?.textContent.includes('A second thought')`));
await c.key('End'); await c.type(' more'); await c.key('Escape'); await sleep(60);
t.ok('Escape leaves the box', !await typing() && (await texts())[1] === 'A second thought more', JSON.stringify(await texts()));
await undo(); t.ok('undo takes back what was typed last', (await texts())[1] === 'A second thought' && await c.js('doc.ink(doc.pages[0].id).length') === 1, JSON.stringify(await texts()));
await undo(); t.ok('then the ink before it', await c.js('doc.ink(doc.pages[0].id).length') === 0 && (await texts()).length === 2);
await undo(); t.ok('then the second box', (await texts()).length === 1);
await undo(); t.ok('then the first, as one step', (await texts()).length === 0 && !await c.js('doc.canUndo'));
await c.key('y', 2); await c.key('y', 2); await c.key('y', 2); await c.key('y', 2); await sleep(100);
t.ok('and redo brings all of it back', (await texts())[1] === 'A second thought more' && await c.js('doc.ink(doc.pages[0].id).length') === 1, JSON.stringify(await texts()));
await press(500, 706); await sleep(300); await c.key('Home'); await c.type('Now: '); t.ok('Home goes to the start of the line', await c.js(`document.querySelector('.text-box.now .typed').textContent`) === 'Now: A second thought more', await c.js(`document.querySelector('.text-box.now .typed').textContent`)); await undo();
await press(440, 706); await c.key('End'); await c.type(' x'); await undo();
t.ok('while typing, undo works on the text first', await typing() && await c.js(`!document.querySelector('.text-box.now').textContent.includes(' x')`) && await c.js('doc.ink(doc.pages[0].id).length') === 1);
await c.key('Escape'); const steps = await c.js('doc.past.length'); await press(440, 706); await c.key('Escape'); t.ok('looking into a box is no step', await c.js('doc.past.length') === steps);

/* ---------- fingers ---------- */
await sleep(1000);
await tap(300, 1000); await sleep(600); t.ok('one tap with a finger on empty paper does not type', !await typing());
await tap(300, 1000); await sleep(520); await tap(300, 1000); await sleep(600); t.ok('nor do two taps a moment apart', !await typing());
await tap(150, 1000); await tap(420, 1000); await sleep(600); t.ok('nor two quick taps far apart', !await typing());
await twice(300, 1000); t.ok('a double tap with a finger starts a box', await typing()); await c.type('By finger');
await tap(500, 860); t.ok('the next tap beside it only ends the typing', !await typing() && (await texts()).includes('By finger'), JSON.stringify(await texts()));
await twice(500, 600); t.ok('and a double tap starts a new one', await typing());
await tap(500, 500); t.ok('that goes away without a trace', !await typing() && (await texts()).length === 3);
await sleep(600); await tap(440, 706); await sleep(150); t.ok('one tap on text that is there types in it, with the cursor there', await c.js(`document.querySelector('.text-box.now')?.textContent.includes('A second thought') && document.querySelector('.text-box.now').contains(document.activeElement)`), await c.js(`document.activeElement?.className`));
await c.key('Escape'); await sleep(100); t.ok('Escape ends it', !await typing(), await c.js(`JSON.stringify([document.querySelector('.text-box.now')?.textContent, document.activeElement?.className])`));
const [sx, sy] = await at(400, 600);
await c.fingers([c.line(sx, sy, sx, sy - 80)], 160); await sleep(700); await still(); t.ok('scrolling does not type', !await typing(), await c.js(`JSON.stringify([document.querySelector('.text-box.now')?.textContent, document.activeElement?.className])`));
await c.js('surface.goTo(0)'); await sleep(400); await still();
await c.touchAt('touchStart', [sx, sy]); await sleep(650); await c.touchAt('touchEnd'); await sleep(80); t.ok('nor does a long press', !await typing());
const n0 = (await texts()).length;
await c.touchAt('touchStart', [sx, sy], [sx + 80, sy]); await sleep(50); await c.touchAt('touchEnd'); await sleep(250);
t.ok('two fingers undo, and do not type', !await typing() && (await texts()).length === n0 - 1, `${(await texts()).length} ${n0}`);
await c.key('y', 2); await sleep(60);
await c.draw(c.line(sx, sy, sx + 60, sy), 100); await sleep(420); await twice(500, 640); t.ok('soon after the pen a double tap may be the hand', !await typing()); await undo();
// A hand that stays on the page while the pen pauses, and a finger of it that moves. Not even half of a double tap counts.
const put = (type, ...list) => c.send('Input.dispatchTouchEvent', { type, touchPoints: list.map(([id, x, y, r]) => ({ id, x, y, radiusX: r, radiusY: r })) });
const counted = () => c.js('!!surface.lastTap');
await c.draw(c.line(sx, sy + 60, sx + 60, sy + 60), 100); const palm = [7, sx + 160, sy + 160, 30], finger = [1, sx + 60, sy + 140, 9];
await put('touchStart', palm); await sleep(1300); await c.js('surface.lastTap = null'); await put('touchStart', palm, finger); await sleep(50); await put('touchEnd', finger); await sleep(120);
t.ok('nor does anything while a hand rests on the page', !await typing() && !await counted()); await put('touchEnd'); await sleep(150); t.ok('or when it lifts', !await typing() && !await counted());
await sleep(1000); await put('touchStart', [7, sx + 160, sy + 160, 34]); await sleep(60); await put('touchEnd'); await sleep(120); t.ok('or taps', !await typing() && !await counted()); await undo();
await c.click('Paper'); await sleep(1000); await twice(500, 640); t.ok('a double tap that closes a menu does not type', !await typing() && !await c.js(`!!document.querySelector('.popover')`));
await c.click('Select with lasso');
const loop = async (x, y, w, h) => { const [x0, y0] = await at(x, y), [x1, y1] = await at(x + w, y + h); await c.draw(u => [x0 + (x1 - x0) * (0.5 - 0.5 * Math.cos(u * 6.3)), y0 + (y1 - y0) * (0.5 + 0.5 * Math.sin(u * 6.3))], 300); await sleep(120); };
await loop(130, 730, 340, 160); await sleep(100);
t.ok('ink is chosen', await c.js('!!surface.selected')); await sleep(950); await twice(500, 560);
t.ok('a double tap while ink is chosen only lets go of it', !await typing() && !await c.js('!!surface.selected'));
await c.js(`document.querySelector('[aria-label="Pen"]')?.click()`);

process.exit(await (async () => { const bad = t.done(c.errors); await c.close(); return bad ? 1 : 0; })());
