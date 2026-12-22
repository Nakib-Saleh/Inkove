// Pasted pictures sit on the page like handwriting: they can be moved, resized and taken away, on typed pages and in notebooks.
import { checks, open, sleep } from './chrome.mjs';
const url = process.argv[2], c = await open(url), t = checks('pictures');
process.on('uncaughtException', e => { console.log(e.stack); t.done(c.errors); process.exit(1); });
const near = (a, b, by = 3) => Math.abs(a - b) <= by;
// A picture: red on the left half, blue on the right
const makePicture = () => c.js(`(async () => { const cv = document.createElement('canvas'); cv.width = 400; cv.height = 240; const x = cv.getContext('2d'); x.fillStyle = '#e00000'; x.fillRect(0, 0, 200, 240); x.fillStyle = '#0040e0'; x.fillRect(200, 0, 200, 240); window.__png = new File([await new Promise(r => cv.toBlob(r, 'image/png'))], 'shot.png', { type: 'image/png' }); })()`);
await makePicture();
const paste = (target, text = '') => c.js(`(() => { const d = new DataTransfer(); ${text ? `d.setData('text/plain', ${JSON.stringify(text)})` : 'd.items.add(__png)'}; const e = new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true }); (${target}).dispatchEvent(e); return e.defaultPrevented; })()`);
/** The colour of what is drawn at a place on the screen, from the canvases under it. */
const colorAt = (x, y) => c.js(`((x, y) => { for (const cv of [...document.querySelectorAll('canvas')].reverse()) { if (cv.classList.contains('wet')) continue; const r = cv.getBoundingClientRect(); if (x < r.left || x >= r.right || y < r.top || y >= r.bottom || !r.width) continue; const d = cv.getContext('2d').getImageData(Math.floor((x - r.left) * cv.width / r.width), Math.floor((y - r.top) * cv.height / r.height), 1, 1).data; if (d[3] > 200) return d[0] > 180 && d[2] < 80 ? 'red' : d[2] > 180 && d[0] < 80 ? 'blue' : [...d].join(); } return 'nothing'; })(${x}, ${y})`);
const mouseDrag = async (x, y, dx, dy) => { await c.draw(c.line(x, y, x + dx, y + dy), 160, { pointer: c.mouse }); await sleep(150); };
const penDrag = async (x, y, dx, dy) => { await c.draw(c.line(x, y, x + dx, y + dy), 160); await sleep(150); };
const tool = async label => { if (!await c.js(`!!${c.byLabel(label)}`)) { await c.click('Write by hand'); await sleep(120); } await c.click(label); await sleep(60); };

/* ---------- a typed page ---------- */
await c.click('New page'); await c.until('window.layer?.view && window.page', 'the page'); await sleep(100);
await c.click('In the page'); await c.js(`document.querySelector('.text-title').focus()`); await c.type('Pictures'); await sleep(60);
await c.js(`page.focus()`); await c.type('Some text at the start.'); await c.key('Enter'); await c.type('The line under the picture.'); await c.key('Enter'); await c.type('A third line.'); await sleep(60);
await c.js(`(() => { const s = page.view.state, S = s.selection.constructor; page.view.dispatch(s.tr.setSelection(S.near(s.doc.resolve(s.doc.firstChild.nodeSize - 1)))); })()`);
t.ok('pasting a picture while typing is taken', await paste('page.view.dom'));
await c.until(`layer.areas.some(a => a.strokes.some(s => s.src))`, 'the picture on the page');
await sleep(300);
const pic = () => c.js(`(() => { const a = layer.areas.find(a => a.strokes.some(s => s.src)); const b = a && layer.onScreen(a, a.strokes.filter(s => s.src)); return b && { ...b, kind: a.kind, w: b.x1 - b.x0, h: b.y1 - b.y0, left: document.querySelector('.text-body').getBoundingClientRect().left }; })()`);
const blocks = () => c.js(`(() => { let n = 0; page.view.state.doc.descendants(x => { if (x.type.name === 'ink') n++; }); return n; })()`);
const words = text => c.js(`(() => { let r; page.view.state.doc.descendants((n, p) => { if (r || !n.isTextblock) return !r; const i = n.textContent.indexOf(${JSON.stringify(text)}); if (i >= 0) { const a = page.view.coordsAtPos(p + 1 + i, 1), b = page.view.coordsAtPos(p + 1 + i + ${text.length}, -1); r = { x0: a.left, x1: b.right, y0: a.top, y1: a.bottom }; } return false; }); return r; })()`);
let p = await pic();
t.ok('it gets its own space after the line, between the two lines', p.kind === 'block' && await blocks() === 1 && (await words('Some text')).y1 < p.y0 && (await words('The line under')).y0 > p.y1, JSON.stringify([p, await words('Some text'), await words('The line under')]));
t.ok('it keeps its shape', near(p.w / p.h, 400 / 240, 0.05), JSON.stringify(p));
t.ok('it is chosen, ready to move', await c.js(`!!document.querySelector('.selbar') && !document.querySelector('.selection').hidden`));
t.ok('it is drawn', await colorAt(p.x0 + p.w * 0.25, p.y0 + p.h / 2) === 'red' && await colorAt(p.x0 + p.w * 0.75, p.y0 + p.h / 2) === 'blue', JSON.stringify([await colorAt(p.x0 + p.w * 0.25, p.y0 + p.h / 2), await colorAt(p.x0 + p.w * 0.75, p.y0 + p.h / 2)]));
await c.shot('picture-page.png');
// The mouse moves it while still typing
await mouseDrag(p.x0 + p.w / 2, p.y0 + p.h / 2, 40, 20);
let q = await pic();
t.ok('the mouse drags it', near(q.x0 - q.left, p.x0 - p.left + 40) && near(q.y0, p.y0 + 20), JSON.stringify([p, q]));
t.ok('dragging does not end the selection', await c.js(`!!document.querySelector('.selbar')`));
// and resizes it
await mouseDrag(q.x1 + 6, q.y1 + 6, 100, 60);
p = await pic();
t.ok('the corner resizes it, keeping its shape', p.w > q.w * 1.3 && near(p.w / p.h, 400 / 240, 0.05), JSON.stringify([q, p]));
// The eraser leaves it
await tool('Eraser');
await c.draw(c.line(p.x0 + 10, p.y0 + p.h / 2, p.x1 - 10, p.y0 + p.h / 2), 200); await sleep(150);
t.ok('the eraser leaves pictures alone', !!await pic());
// Moved beside the text, it goes with the text and its space closes
await tool('Select with lasso');
await c.draw(u => [(p.x0 + p.x1) / 2 + (p.w / 2 + 20) * Math.cos(u * 6.5), (p.y0 + p.y1) / 2 + (p.h / 2 + 20) * Math.sin(u * 6.5)], 200); await sleep(100);
const line = await words('Some text');
p = await pic();
await penDrag((p.x0 + p.x1) / 2, (p.y0 + p.y1) / 2, line.x1 + 60 - p.x0, (line.y0 + line.y1) / 2 - (p.y0 + p.y1) / 2);   // its middle beside the line
q = await pic();
t.ok('moved beside the text, it is with the text, and its space closes', q?.kind === 'jot' && await blocks() === 0, JSON.stringify([q, await blocks()]));
await c.click('Undo'); await sleep(150);
t.ok('undo puts it back', (await pic())?.kind === 'block' && await blocks() === 1);
// Held still over the space between two lines, it settles there and the text below makes room
const order = () => c.js(`page.view.state.doc.content.content.map(n => n.type.name === 'ink' ? 'picture' : n.textContent.split(' ')[0])`);
const choose = async () => { const b = await pic(); await c.draw(u => [(b.x0 + b.x1) / 2 + (b.w / 2 + 20) * Math.cos(u * 6.5), (b.y0 + b.y1) / 2 + (b.h / 2 + 20) * Math.sin(u * 6.5)], 200); await sleep(100); return b; };
p = await choose();
let under = await words('The line under'), third = await words('A third');
const gap = (under.y1 + third.y0) / 2, cx = (p.x0 + p.x1) / 2, cy = (p.y0 + p.y1) / 2;
const holding = c.draw(c.line(cx, cy, cx + 30, gap), 300, { hold: 700 });
await sleep(850); await c.shot('picture-fit.png'); await holding; await sleep(200);
q = await pic(); third = await words('A third');
t.ok('held over a gap, it fits between those lines', JSON.stringify(await order()) === '["Some","The","picture","A"]' && q.kind === 'block' && await blocks() === 1, JSON.stringify(await order()));
t.ok('the text below moves down to make room', third.y0 > q.y1 && q.y0 > (await words('The line under')).y1, JSON.stringify([q, third]));
t.ok('it keeps its place across the page', near(q.x0 - q.left, p.x0 - p.left + 30, 4), JSON.stringify([p, q]));
// Dropped without holding, it stays free
under = await words('The line under'); const first = await words('Some text');
await penDrag((q.x0 + q.x1) / 2, (q.y0 + q.y1) / 2, 0, (first.y1 + under.y0) / 2 - (q.y0 + q.y1) / 2);
t.ok('dropped without holding, it roams free, and the space it left closes', (await pic()).kind === 'jot' && await blocks() === 0, JSON.stringify([await pic(), await order()]));
// Handwriting copied here pastes as handwriting, not as a picture
p = await pic();
await c.draw(u => [(p.x0 + p.x1) / 2 + (p.w / 2 + 20) * Math.cos(u * 6.5), (p.y0 + p.y1) / 2 + (p.h / 2 + 20) * Math.sin(u * 6.5)], 200); await sleep(100);
await c.click('Copy'); await sleep(60);
const before = await c.js(`layer.areas.reduce((n, a) => n + a.strokes.length, 0)`);
await paste('document.body', 'Handwriting from Inkove'); await sleep(200);
t.ok('pasting after copying pastes the copy', await c.js(`layer.areas.reduce((n, a) => n + a.strokes.length, 0)`) === before + 1);
// Kept after opening the page again
await sleep(300); await c.js('window.layer = null; location.reload()'); await c.until('window.layer?.view && window.page', 'the page again', 15000); await sleep(600);
p = await pic();
t.ok('it is still there after opening the page again, and drawn', !!p && await colorAt(p.x0 + p.w * 0.25, p.y0 + p.h / 2) === 'red', JSON.stringify(p));

/* ---------- a notebook ---------- */
await makePicture();
await c.js('window.surface = null'); await c.click('New notebook'); await c.until('window.surface', 'the notebook'); await sleep(300);
t.ok('pasting a picture in a notebook is taken', await paste('document.body'));
await c.until(`(doc.ink(doc.pages[0].id) ?? []).some(i => i.rec.src)`, 'the picture in the notebook'); await sleep(400);
const frame = () => c.js(`(() => { const r = document.querySelector('.selection'); if (r.hidden) return null; const b = r.getBoundingClientRect(); return { x0: b.left + 6, y0: b.top + 6, x1: b.right - 6, y1: b.bottom - 6 }; })()`);
let f = await frame();
t.ok('it is chosen, with the lasso ready', !!f && await c.js(`!!document.querySelector('[aria-label="Select with lasso"][aria-pressed="true"]')`));
t.ok('it is drawn on the page', await colorAt(f.x0 + (f.x1 - f.x0) * 0.25, (f.y0 + f.y1) / 2) === 'red' && await colorAt(f.x0 + (f.x1 - f.x0) * 0.75, (f.y0 + f.y1) / 2) === 'blue', JSON.stringify([f, await colorAt(f.x0 + (f.x1 - f.x0) * 0.25, (f.y0 + f.y1) / 2)]));
await penDrag((f.x0 + f.x1) / 2, (f.y0 + f.y1) / 2, -60, 80);
const g = await frame();
t.ok('it moves', near(g.x0, f.x0 - 60, 4) && near(g.y0, f.y0 + 80, 4), JSON.stringify([f, g]));
await c.click('Eraser');
await c.draw(c.line(g.x0 + 10, (g.y0 + g.y1) / 2, g.x1 - 10, (g.y0 + g.y1) / 2), 200); await sleep(200);
t.ok('the eraser leaves it in the notebook too', await c.js(`(doc.ink(doc.pages[0].id) ?? []).filter(i => i.rec.src).length`) === 1);
t.ok('the picture button is there', await c.js(`!!${c.byLabel('Add a picture')}`));
await c.shot('picture-notebook.png');

const failed = t.done(c.errors); await c.close(); process.exit(failed ? 1 : 0);
