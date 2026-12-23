// Draw and hold: rough drawings become neat shapes, with a fill, in notebooks and on typed pages. And changing them later.
import { checks, open, sleep } from './chrome.mjs';
const url = process.argv[2], c = await open(url), t = checks('shapes');
process.on('uncaughtException', e => { console.log(e.stack); t.done(c.errors); process.exit(1); });
const near = (a, b, by = 4) => Math.abs(a - b) <= by;
/** Along the corners of a shape, swaying a little, as a hand does. */
const rough = (...p) => u => { const q = u * (p.length - 1), i = Math.min(p.length - 2, Math.floor(q)), f = q - i; return [p[i][0] + (p[i + 1][0] - p[i][0]) * f + 1.6 * Math.sin(u * 17), p[i][1] + (p[i + 1][1] - p[i][1]) * f + 1.6 * Math.cos(u * 13)]; };
const HOLD = { hold: 620 };
const box = (x, y, w, h) => rough([x, y], [x + w, y + 2], [x + w - 2, y + h], [x + 1, y + h - 3], [x + 2, y - 5]);
const round = (x, y, a, b) => u => [x + a * Math.cos(0.4 + u * 6.5) + 1.5 * Math.sin(u * 15), y + b * Math.sin(0.4 + u * 6.5)];
const arrow = (x, y, w) => rough([x, y], [x + w / 2, y], [x + w, y + 1], [x + w - 24, y - 17], [x + w, y + 1], [x + w - 25, y + 16]);
const inks = () => c.js(`(doc.ink(doc.pages[0].id) ?? []).map(i => ({ shape: i.rec.shape, fill: i.rec.fill, color: i.rec.color, n: i.rec.pts.length / 3, pts: [...i.rec.pts], box: i.box }))`);
const last = async () => (await inks()).at(-1);
/** The colour on the page at a place on the screen, from the canvas under it. */
const at = (x, y) => c.js(`((x, y) => { const v = surface.views[0], r = v.canvas.getBoundingClientRect(), d = v.canvas.getContext('2d').getImageData(Math.round((x - r.left) * v.canvas.width / r.width), Math.round((y - r.top) * v.canvas.height / r.height), 1, 1).data; return [...d].slice(0, 3); })(${x}, ${y})`);
const settled = () => c.until('surface.views[0].canvas && surface.views[0].drawn === surface.views[0].version && !surface.job && !surface.motion', 'the page to be drawn');
/** Where a place on the page is on the screen. */
const screen = (x, y) => c.js(`(() => { const v = surface.views[0], { tx, ty } = surface.view; return [tx + v.x + ${x} * surface.S + surface.left, ty + v.y + ${y} * surface.S + surface.topEdge]; })()`);
const drag = async (from, to, more) => { await c.draw(c.line(...from, ...to), 180, more); await sleep(120); };

await c.click('Start a notebook'); await c.until('window.surface && doc.ink(doc.pages[0].id)', 'the notebook'); await settled();
await c.js(`doc.setPaper([doc.pages[0].id], { pattern: 'blank', color: 'white' })`); await settled();

/* ---------- making shapes ---------- */
await c.draw(u => [430 + 120 * u, 200 + 8 * Math.sin(u * 30)], 300);   // writing that is there first
await c.draw(box(400, 160, 190, 90), 420, HOLD);
let s = await last();
t.ok('a rectangle, level, with a see-through fill', s.shape === 'polygon' && s.n === 4 && s.fill === 'tint' && s.pts[1] === s.pts[4] && s.pts[0] === s.pts[9], JSON.stringify(s));
const tint = await at(560, 235), ink = await c.js(`(() => { const v = surface.views[0], { rec } = doc.ink(doc.pages[0].id)[0]; return [surface.view.tx + v.x + rec.pts[60] * surface.S + surface.left, surface.view.ty + v.y + rec.pts[61] * surface.S + surface.topEdge]; })()`);
t.ok('the fill is there, and light', tint[0] < 250 && tint[0] > 190, JSON.stringify(tint));
t.ok('writing that was there is not hidden', (await at(...ink))[0] < 110, JSON.stringify(await at(...ink)));
await c.draw(round(720, 210, 52, 50), 420, HOLD);
s = await last(); t.ok('a circle, exactly round', s.shape === 'ellipse' && near(s.box.x1 - s.box.x0, s.box.y1 - s.box.y0, 0.1), JSON.stringify(s));
await c.draw(rough([850, 260], [960, 261], [906, 160], [848, 262]), 420, HOLD);
s = await last(); t.ok('a triangle, with a level side', s.shape === 'polygon' && s.n === 3, JSON.stringify(s));
await c.draw(arrow(420, 330, 170), 460, HOLD);
s = await last(); t.ok('an arrow, level, without a fill', s.shape === 'arrow' && s.n === 2 && s.pts[1] === s.pts[4] && s.fill === undefined, JSON.stringify(s));
await c.click('Highlighter'); await c.draw(box(640, 300, 120, 60), 420, HOLD); await c.click('Ballpoint');
await c.draw(round(880, 330, 70, 36), 420, HOLD);
s = await last(); t.ok('an oval', s.shape === 'ellipse' && s.box.x1 - s.box.x0 > (s.box.y1 - s.box.y0) * 1.5, JSON.stringify(s));
await c.shot('shapes-1.png');
let n = (await inks()).length;
for (const f of [box(400, 420, 150, 80), round(640, 460, 45, 45), arrow(720, 460, 150)]) { await c.draw(f, 300); await sleep(60); }
t.ok('nothing becomes a shape without holding still', (await inks()).slice(n).length === 3 && (await inks()).slice(n).every(i => !i.shape && i.n > 20));
t.ok('no neat shape stays behind on the layer being written on', await c.js(`(() => { const w = surface.wet, d = w.getContext('2d').getImageData(0, 0, w.width, w.height).data; for (let i = 3; i < d.length; i += 4) if (d[i]) return false; return true; })()`));

/* ---------- undo, and going on with the pen down ---------- */
for (let i = 0; i < 3; i++) await c.key('z', 2);
n = (await inks()).length;
await c.draw(box(420, 440, 160, 90), 420, HOLD);
await c.click('Undo'); s = await last();
t.ok('undo brings back the rough drawing', (await inks()).length === n + 1 && !s.shape && s.n > 40, JSON.stringify([s.shape, s.n]));
await c.click('Undo'); t.ok('a second undo takes it away', (await inks()).length === n);
await c.click('Redo'); await c.click('Redo'); t.ok('redo makes the shape again', (await last()).shape === 'polygon');
const size = b => b.x1 - b.x0;
await c.key('z', 2); await c.key('z', 2);
const f = box(420, 440, 160, 90); await c.pen('mousePressed', ...f(0));
for (let i = 1; i <= 60; i++) { void c.pen('mouseMoved', ...f(i / 60)); await sleep(6); }
await sleep(650); await c.shot('shapes-held.png');
t.ok('the shape shows while the pen is still down', await c.js(`(() => { const w = surface.wet, d = w.getContext('2d').getImageData(0, 0, w.width, w.height).data; for (let i = 3; i < d.length; i += 4) if (d[i]) return true; return false; })()`));
const [ex, ey] = f(1); for (let i = 1; i <= 30; i++) { await c.pen('mouseMoved', ex - i * 1.6, ey - i); await sleep(5); }
await c.pen('mouseReleased', ex - 48, ey - 30); await sleep(100);
s = await last(); const scale = await c.js('surface.S');
t.ok('moving on makes it bigger, still a rectangle', s.shape === 'polygon' && size(s.box) * scale > 210 && s.pts[1] === s.pts[4], JSON.stringify([s, scale]));

/* ---------- changing a shape ---------- */
await c.click('Select with lasso');
const mid = b => screen((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2), tapAt = async p => { await c.pen('mousePressed', ...p); await c.pen('mouseReleased', ...p); await sleep(100); };
const chosen = () => c.js(`surface.selected && { n: surface.selected.inks.length, shape: surface.selected.inks[0].rec.shape, fill: surface.selected.inks[0].rec.fill, color: surface.selected.inks[0].rec.color, box: surface.selected.box }`);
await tapAt(await mid(s.box));
let sel = await chosen();
t.ok('a tap inside a filled shape chooses it', sel?.n === 1 && sel.shape === 'polygon', JSON.stringify(sel));
t.ok('its corners can be dragged', await c.js(`document.querySelectorAll('.selection u').length`) === 4);
await c.click('Fill'); await c.shot('shapes-fill.png');
await c.click('Solid'); await sleep(100); t.ok('a solid fill', (await chosen()).fill === '#1f1f1f', JSON.stringify(await chosen()));
await c.js(`document.querySelectorAll('.selbar .under .swatches button')[2].click()`); await sleep(100);
t.ok('a fill of another colour', (await chosen()).fill === '#2563eb' && (await chosen()).color === '#1f1f1f', JSON.stringify(await chosen()));
await c.click('No fill'); await sleep(80); t.ok('no fill', (await chosen()).fill === undefined);
await c.click('See-through'); await sleep(80); t.ok('see-through again', (await chosen()).fill === 'tint');
await c.click('Colour'); await c.js(`document.querySelectorAll('.selbar .under .swatches button')[3].click()`); await sleep(100);
t.ok('another line colour', (await chosen()).color === '#d92d20');
sel = await chosen();
const corner = await c.js(`(() => { const r = [...document.querySelectorAll('.selection u')].map(u => u.getBoundingClientRect()).sort((a, b) => b.left + b.top - a.left - a.top)[0]; return [r.left + 6, r.top + 6]; })()`);
await drag(corner, [corner[0] + 60, corner[1] + 40]);
let now = await chosen();
t.ok('dragging a corner: the other side stays, and it is still a rectangle', near(now.box.x0, sel.box.x0, 1) && near(now.box.y0, sel.box.y0, 1) && near((now.box.x1 - sel.box.x1) * scale, 60, 6) && near((now.box.y1 - sel.box.y1) * scale, 40, 6) && now.shape === 'polygon', JSON.stringify([sel, now]));
await c.click('Undo'); await sleep(80); now = await inks();
t.ok('undo puts the corner back', near(now.at(-1).box.x1, sel.box.x1, 0.5) || now.some(i => near(i.box.x1, sel.box.x1, 0.5) && near(i.box.y1, sel.box.y1, 0.5)));
// The writing in a filled shape can still be chosen on its own
await c.draw(u => [490 + 85 * Math.cos(u * 6.5), 200 + 22 * Math.sin(u * 6.5)], 260); await sleep(100);
sel = await chosen(); t.ok('a loop inside a filled shape chooses the writing in it', sel?.n === 1 && !sel.shape, JSON.stringify(sel));

/* ---------- it is saved, and drawn the same after opening again ---------- */
await c.key('Escape'); await sleep(150);
const look = () => c.js(`(() => { const v = surface.views[0], { width: w, height: h } = v.canvas, d = v.canvas.getContext('2d').getImageData(0, 0, w, h).data; let s = 0; for (let i = 0; i < d.length; i += 4) s += 255 - d[i]; return Math.round(s / 1000); })()`);
await settled(); const before = await look(), saved = await inks(); await sleep(300);
await c.js('window.surface = null; location.reload()'); await c.until('window.surface && doc.ink(doc.pages[0].id)', 'the notebook again', 15000); await settled();
t.ok('after opening it again the shapes are still there', JSON.stringify(await inks()) === JSON.stringify(saved));
t.ok('and look the same', near(await look() / before, 1, 0.01), JSON.stringify([before, await look()]));
await c.js(`doc.setPaper([doc.pages[0].id], { pattern: 'blank', color: 'dark' })`); await settled(); await c.shot('shapes-dark-paper.png');
t.ok('on dark paper a fill is light and see-through', (await at(560, 235))[0] > 45 && (await at(560, 235))[0] < 130, JSON.stringify(await at(560, 235)));

/* ---------- the shape pen ---------- */
await c.click('Ballpoint'); await sleep(90); if (!await c.js(`!!document.querySelector('.options')`)) await c.click('Ballpoint');
await c.click('More settings');
await c.shot('shapes-pen.png');
await c.click('Always make shapes'); await c.key('Escape');
await c.draw(box(420, 620, 150, 80), 300); await sleep(80);
t.ok('the shape pen needs no holding', (await last()).shape === 'polygon' && (await last()).n === 4, JSON.stringify(await last()));
await c.draw(u => [650 + 80 * u, 640 + 12 * Math.sin(u * 25)], 300); await sleep(60);
t.ok('what is not a shape stays as it was drawn', !(await last()).shape);
await c.click('Ballpoint'); await c.click('More settings'); await c.click('Always make shapes'); await c.key('Escape');

/* ---------- on a typed page ---------- */
await c.click('New page'); await c.until('window.layer?.view && window.page', 'the page'); await sleep(100);
await c.click('In the page'); await c.js(`page.focus()`); await c.type('Some words to draw a box around.'); await c.key('Enter'); await c.type('The last line.'); await sleep(80);
if (!await c.js(`!!${c.byLabel('Ballpoint')}`)) await c.click('Write by hand');
await c.click('Ballpoint');
const areas = () => c.js(`layer.areas.map(a => ({ kind: a.kind, strokes: a.strokes.map(s => ({ shape: s.shape, fill: s.fill, n: s.pts.length / 3 })), box: layer.onScreen(a) }))`);
const bottom = await c.js(`page.view.dom.getBoundingClientRect().bottom`);
await c.draw(box(330, bottom + 30, 170, 80), 420, HOLD); await sleep(120);
let a = await areas();
t.ok('typed page: a rectangle under the text is a block', a.length === 1 && a[0].kind === 'block' && a[0].strokes[0].shape === 'polygon' && a[0].strokes[0].fill === 'tint', JSON.stringify(a));
await c.click('Undo'); await sleep(80); a = await areas();
t.ok('typed page: undo brings back the rough drawing', a.length === 1 && a[0].strokes.length === 1 && !a[0].strokes[0].shape, JSON.stringify(a));
await c.click('Undo'); await sleep(80); t.ok('typed page: a second undo takes it away', (await areas()).length === 0, JSON.stringify(await areas()));
await c.click('Redo'); await c.click('Redo'); await sleep(80); t.ok('typed page: redo', (await areas())[0]?.strokes[0].shape === 'polygon');
const word = await c.js(`(() => { const a = page.view.coordsAtPos(6), b = page.view.coordsAtPos(11); return { x0: a.left, x1: b.left, y0: a.top, y1: a.bottom }; })()`);
await c.draw(box(word.x0 - 6, word.y0 - 5, word.x1 - word.x0 + 12, word.y1 - word.y0 + 10), 420, HOLD); await sleep(150);
a = await areas();
t.ok('typed page: a box around a word stays with the word', a.some(x => x.kind === 'jot' && x.strokes[0].shape === 'polygon'), JSON.stringify(a));
t.ok('typed page: its fill is behind the words', await c.js(`document.querySelectorAll('.ink-layer.under .piece').length`) === 1);
await c.shot('shapes-page.png');
await c.click('Select with lasso');
const block = (await areas()).find(x => x.kind === 'block').box; await tapAt([(block.x0 + block.x1) / 2, (block.y0 + block.y1) / 2]);
t.ok('typed page: a tap inside it chooses it', await c.js(`layer.groups().length === 1 && document.querySelectorAll('.selection u').length === 4`));
const dot = await c.js(`(() => { const r = [...document.querySelectorAll('.selection u')].map(u => u.getBoundingClientRect()).sort((a, b) => b.left + b.top - a.left - a.top)[0]; return [r.left + 6, r.top + 6]; })()`);
await drag(dot, [dot[0] + 50, dot[1] + 30]);
const grown = (await areas()).find(x => x.kind === 'block').box;
t.ok('typed page: a corner can be dragged', near(grown.x1 - block.x1, 50) && near(grown.y1 - block.y1, 30) && near(grown.x0, block.x0, 1), JSON.stringify([block, grown]));
await c.click('Fill'); await c.click('Solid'); await sleep(100);
t.ok('typed page: another fill', (await areas()).find(x => x.kind === 'block').strokes[0].fill === '#1f1f1f', JSON.stringify(await areas()));
await c.shot('shapes-page-solid.png');
await c.js(`document.documentElement.dataset.theme = 'dark'`); await sleep(150); await c.shot('shapes-page-dark.png');

const failed = t.done(c.errors); await c.close(); process.exit(failed ? 1 : 0);
