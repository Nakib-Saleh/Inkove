// Erasing only some things, scribbling, taps with fingers, choosing and turning what is written, and shapes in the PDF.
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checks, open, sleep } from './chrome.mjs';
const url = process.argv[2], c = await open(url), t = checks('erasing');
process.on('uncaughtException', e => { console.log(e.stack); t.done(c.errors); process.exit(1); });
const near = (a, b, by = 1) => Math.abs(a - b) <= by;
const inks = () => c.js(`(doc.ink(doc.pages[0].id) ?? []).map(i => ({ pen: i.rec.pen, src: !!i.rec.src, shape: i.rec.shape, fill: i.rec.fill, turn: i.rec.turn, size: i.rec.size, pts: [...i.rec.pts], box: i.box }))`);
const count = async f => (await inks()).filter(f ?? (() => true)).length;
const settled = () => c.until('surface.views[0].canvas && surface.views[0].drawn === surface.views[0].version && !surface.job && !surface.motion', 'the page to be drawn');
const screen = (x, y) => c.js(`(() => { const v = surface.views[0], { tx, ty } = surface.view; return [tx + v.x + ${x} * surface.S + surface.left, ty + v.y + ${y} * surface.S + surface.topEdge]; })()`);
const wave = (x, y, w = 120, h = 9) => u => [x + w * u, y + h * Math.sin(u * 30)];
const zigzag = (x, y, w, h, n = 9) => u => { const q = u * n, i = Math.floor(q), f = q - i; return [x + (i % 2 ? w * (1 - f) : w * f), y + h * u]; };
const rough = (...p) => u => { const q = u * (p.length - 1), i = Math.min(p.length - 2, Math.floor(q)), f = q - i; return [p[i][0] + (p[i + 1][0] - p[i][0]) * f + 1.4 * Math.sin(u * 17), p[i][1] + (p[i + 1][1] - p[i][1]) * f]; };
const box = (x, y, w, h) => rough([x, y], [x + w, y + 2], [x + w - 2, y + h], [x + 1, y + h - 2], [x + 2, y - 4]);
const draw = async (f, ms = 220, more) => { await c.draw(f, ms, more); await sleep(70); };
const drag = (from, to) => draw(c.line(...from, ...to), 200);
const tool = async (label, ...choices) => { await c.click(label); if (!await c.js(`!!document.querySelector('.popover')`)) await c.click(label); for (const x of choices) await c.click(x); await c.key('Escape'); await sleep(50); };
/** The ballpoint. When it was chosen already its settings open, which would be in the way of what is drawn next. */
const ball = async () => { await c.click('Ballpoint'); await sleep(40); if (await c.js(`!!document.querySelector('.options')`)) await c.key('Escape'); };
const tap = async (...at) => { await c.touchAt('touchStart', ...at); await sleep(50); await c.touchAt('touchEnd'); await sleep(230); };
const toast = () => c.js(`document.querySelector('.toast')?.textContent ?? ''`);
const kept = () => c.js(`JSON.parse(localStorage.getItem('tools'))`);
const setting = async (...labels) => { await c.click('Settings and backup'); await sleep(150); for (const l of labels) await c.click(l); await c.key('Escape'); await sleep(150); };

await c.click('Start a notebook'); await c.until('window.surface && doc.ink(doc.pages[0].id)', 'the notebook'); await settled();
await c.js(`doc.setPaper([doc.pages[0].id], { pattern: 'blank', color: 'white' })`); await settled();

/* ---------- the eraser ---------- */
await ball(); for (let i = 0; i < 3; i++) await draw(wave(420, 180 + i * 50, 260));
await c.click('Highlighter'); for (let i = 0; i < 3; i++) await draw(c.line(415, 180 + i * 50, 690, 182 + i * 50));
await tool('Eraser', 'Whole strokes', 'Only highlighter'); await c.click('Eraser'); await c.shot('erasing-menu.png'); await c.key('Escape');
await draw(zigzag(450, 170, 180, 125, 7), 420);
t.ok('one sweep clears the highlights and leaves the writing', await count(i => i.pen === 'marker') === 0 && await count() === 3, JSON.stringify((await inks()).map(i => i.pen)));
await c.click('Undo'); t.ok('one undo brings them all back', await count(i => i.pen === 'marker') === 3);
await tool('Eraser', 'Only ink'); await draw(c.line(500, 150, 500, 210));
t.ok('only ink: the highlight stays', await count(i => i.pen === 'ball') === 2 && await count(i => i.pen === 'marker') === 3, JSON.stringify((await inks()).map(i => i.pen)));
await tool('Eraser', 'All', 'Back to the pen after erasing');
await c.click('Fountain pen'); await c.click('Eraser'); await draw(c.line(500, 210, 500, 250));
t.ok('the pen is back after erasing', (await kept()).tool === 'fountain', (await kept()).tool);
t.ok('and everything was erased', await count() === 3, await count());
await tool('Eraser', 'Back to the pen after erasing');
await c.click('Eraser').catch(() => {}); await c.key('Escape'); await draw(c.line(500, 265, 500, 300));
t.ok('without that the eraser stays', (await kept()).tool === 'eraser');
while (await count()) { const n = await count(); await c.click('Undo'); if (await count() === n && !await c.js(`!${c.byLabel('Undo')}.disabled`)) break; }
await sleep(100);

/* ---------- the eraser on a shape ---------- */
await c.js(`doc.change([...doc.ink(doc.pages[0].id)], [])`);
await ball(); await draw(box(420, 180, 200, 110), 420, { hold: 620 });
t.ok('there is a filled shape', (await inks())[0]?.fill === 'tint');
await tool('Eraser', 'Only what you touch'); await draw(c.line(520, 160, 520, 205));
let left = await inks();
t.ok('erasing a part leaves plain strokes with a gap', left.length > 0 && left.every(i => !i.shape && !i.fill), JSON.stringify(left.map(i => [i.shape, i.fill, i.pts.length])));
await c.shot('erasing-shape.png');
await c.click('Undo'); t.ok('undo makes it a shape again', (await inks())[0]?.shape === 'polygon' && await count() === 1);
await tool('Eraser', 'Whole strokes'); await draw(c.line(500, 230, 540, 240));
t.ok('the eraser inside a shape leaves it', await count() === 1);
await draw(c.line(520, 170, 520, 195)); t.ok('and on its line takes it', await count() === 0);

/* ---------- choosing ---------- */
await ball(); await draw(wave(430, 200, 100)); await draw(wave(430, 260, 100)); await draw(wave(800, 200, 100));
await c.js(`(async () => { const cv = document.createElement('canvas'); cv.width = 240; cv.height = 120; const x = cv.getContext('2d'); x.fillStyle = '#e00000'; x.fillRect(0, 0, 120, 120); x.fillStyle = '#0040e0'; x.fillRect(120, 0, 120, 120); const f = new File([await new Promise(r => cv.toBlob(r, 'image/png'))], 'shot.png', { type: 'image/png' }); const d = new DataTransfer(); d.items.add(f); document.body.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); })()`);
await c.until(`doc.ink(doc.pages[0].id).some(i => i.rec.src)`, 'the picture'); await sleep(300); await c.key('Escape');
const chosen = () => c.js(`surface.selected ? surface.selected.inks.map(i => i.rec.src ? 'picture' : i.rec.pen) : []`);
await tool('Select with lasso', 'Rectangle'); await c.click('Select with lasso'); await sleep(80); await c.shot('erasing-lasso.png'); await c.key('Escape');
await drag([410, 175], [560, 290]);
t.ok('a rectangle chooses what is in it', (await chosen()).length === 2, JSON.stringify(await chosen()));
const pic = (await inks()).find(i => i.src).box, p0 = await screen(pic.x0, pic.y0), p1 = await screen(pic.x1, pic.y1);
await ball(); await draw(wave(p0[0] + 40, p0[1] + 40, 60)); await c.click('Select with lasso');
const around = () => drag([p0[0] - 20, p0[1] - 20], [p1[0] + 20, p1[1] + 20]);
await around(); t.ok('a picture and writing together', (await chosen()).length === 2, JSON.stringify(await chosen()));
await tool('Select with lasso', 'Pictures'); await c.key('Escape'); await around(); t.ok('only pictures', JSON.stringify(await chosen()) === '["picture"]', JSON.stringify(await chosen()));

/* ---------- turning ---------- */
const handle = () => c.center('.selection b'), middle = () => c.js(`(() => { const b = surface.selected.box, v = surface.views[0], { tx, ty } = surface.view; return [tx + v.x + (b.x0 + b.x1) / 2 * surface.S + surface.left, ty + v.y + (b.y0 + b.y1) / 2 * surface.S + surface.topEdge]; })()`);
const turnBy = async degrees => { const h = await handle(), m = await middle(), a = degrees * Math.PI / 180; await draw(u => { const k = Math.cos(a * u), s = Math.sin(a * u), x = h[0] - m[0], y = h[1] - m[1]; return [m[0] + x * k - y * s, m[1] + x * s + y * k]; }, 300); };
await turnBy(30); let picture = (await inks()).find(i => i.src);
t.ok('a picture turns', near(picture.turn, Math.PI / 6, 0.06), picture.turn);
await settled(); await c.shot('erasing-turned.png');
await c.click('Undo'); t.ok('undo turns it back', !(await inks()).find(i => i.src).turn);
await around(); await turnBy(88); picture = (await inks()).find(i => i.src);
t.ok('nearly a right angle becomes exactly one', near(picture.turn, Math.PI / 2, 1e-6), picture.turn);
await tool('Select with lasso', 'Writing'); await around(); t.ok('only writing', JSON.stringify(await chosen()) === '["ball"]', JSON.stringify(await chosen()));
const flat = (await c.js(`surface.selected.box`)); await turnBy(-91); const up = await c.js(`surface.selected.box`);
t.ok('writing turns, and snaps upright', near(up.x1 - up.x0, flat.y1 - flat.y0, 1) && near(up.y1 - up.y0, flat.x1 - flat.x0, 1), JSON.stringify([flat, up]));

/* ---------- as a picture for other apps ---------- */
await c.send('Browser.grantPermissions', { permissions: ['clipboardReadWrite', 'clipboardSanitizedWrite'] });
await c.js(`window.copied = null; navigator.clipboard.write = async items => { const b = await items[0].getType('image/png'), m = await createImageBitmap(b); window.copied = [items[0].types, b.type, m.width, m.height, navigator.userActivation.isActive]; }`);
await c.click('More actions'); await c.click('Copy as picture'); await c.until('window.copied', 'the picture on the clipboard');
const copied = await c.js('copied'); t.ok('the selection is copied as a picture', copied[1] === 'image/png' && copied[3] > copied[2] && copied[2] > 10, JSON.stringify(copied));
await tool('Select with lasso', 'All', 'Free'); await c.key('Escape');

/* ---------- taps with fingers ---------- */
await sleep(700);
let n = await count(); await ball(); await draw(wave(430, 560, 90)); await draw(wave(430, 610, 90)); await sleep(750);
await tap([600, 400], [680, 410]); t.ok('two fingers undo', await count() === n + 1, `${n} to ${await count()}`);
await tap([600, 400], [680, 410]); t.ok('and again', await count() === n);
await tap([560, 400], [640, 390], [720, 410]); t.ok('three fingers redo', await count() === n + 1, `${n} to ${await count()}`);
await tap([560, 400], [640, 390], [720, 410]); n = await count();
await tap([600, 400]); t.ok('one finger does nothing', await count() === n);
await tap([500, 400], [580, 390], [660, 410], [740, 400]); t.ok('four fingers do nothing', await count() === n);
const view = () => c.js('surface.view');
let was = await view(); await c.fingers([c.line(500, 400, 440, 400), c.line(700, 400, 760, 400)], 120); await sleep(400);
t.ok('a quick pinch zooms and undoes nothing', await count() === n && (await view()).s > was.s, JSON.stringify([was, await view()]));
await c.fingers([c.line(500, 400, 500, 370), c.line(600, 400, 600, 370)], 100); await sleep(400); t.ok('neither does a quick scroll', await count() === n);
await c.touchAt('touchStart', [500, 400], [600, 400]); await sleep(450); await c.touchAt('touchEnd'); await sleep(200); t.ok('or two resting fingers', await count() === n);
await c.touchAt('touchStart', [500, 400]); await sleep(200); await c.touchAt('touchStart', [500, 400], [600, 400]); await sleep(40); await c.touchAt('touchEnd'); await sleep(200); t.ok('or a second finger that comes later', await count() === n);
await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 500, y: 500, id: 0, radiusX: 50, radiusY: 50 }, { x: 600, y: 520, id: 1, radiusX: 12, radiusY: 12 }] }); await sleep(50); await c.touchAt('touchEnd'); await sleep(200);
t.ok('or a hand', await count() === n);
await draw(wave(430, 660, 60)); await tap([600, 400], [680, 410]); t.ok('or fingers right after the pen', await count() === n + 1, `${n} to ${await count()}`);
await sleep(700); await c.touchAt('touchStart', [600, 400], [680, 410]); await sleep(30); await c.touchAt('touchEnd'); await draw(wave(520, 660, 60)); await sleep(200);
t.ok('or a hand that lands just before the pen', await count() === n + 2, `${n} to ${await count()}`);
// With pages side by side
await c.js('doc.addPage(0)'); await c.click('Paper'); await c.click('Swipe sideways'); await c.key('Escape'); await sleep(700);
await c.js('surface.goTo(1)'); await sleep(700); await draw(wave(560, 300, 90)); await sleep(750);
const place = () => c.js('JSON.parse(surface.state).page'), there = () => c.js('(doc.ink(doc.pages[1].id) ?? []).length');
t.ok('pages side by side: there is writing on the second page', await place() === 1 && await there() === 1, JSON.stringify([await place(), await there()]));
await tap([600, 400], [680, 410]); await sleep(300); t.ok('a tap undoes, and turns no page', await there() === 0 && await place() === 1, JSON.stringify([await there(), await place()]));
await tap([560, 400], [640, 390], [720, 410]); await sleep(300); t.ok('and redoes', await there() === 1 && await place() === 1);
await c.fingers([c.line(560, 400, 700, 402)], 90); await sleep(600); t.ok('a swipe turns the page and undoes nothing', await there() === 1 && await place() === 0, JSON.stringify([await there(), await place()]));
await c.click('Paper'); await c.click('Scroll down'); await c.key('Escape'); await sleep(500);
await sleep(700); for (let i = 0; i < 80 && await c.js(`!${c.byLabel('Undo')}.disabled`); i++) await c.click('Undo');
await sleep(300); n = await count(); await tap([600, 400], [680, 410]);
t.ok('nothing to undo is said', (await toast()).includes('Nothing to undo') && await count() === n, await toast());
for (let i = 0; i < 80 && await c.js(`!${c.byLabel('Redo')}.disabled`); i++) await c.click('Redo');
await c.js(`doc.change([...doc.ink(doc.pages[0].id)], []); surface.goTo(0)`); await sleep(400);

/* ---------- scribbling ---------- */
await ball(); await sleep(400);
await draw(wave(440, 200, 90)); n = await count();
await draw(zigzag(435, 188, 100, 24, 9), 420); t.ok('a scribble is only ink until it is turned on', await count() === n + 1);
await c.click('Undo');
await setting('Scribble to erase'); t.ok('it is turned on in the settings', (await kept()).writing.scribble === true);
await draw(zigzag(435, 188, 100, 24, 9), 420); t.ok('a scribble deletes what is under it', await count() === n - 1, `${n} to ${await count()}`);
await c.click('Undo'); t.ok('undo brings it back', await count() === n);
await draw(c.line(432, 205, 535, 197)); t.ok('crossing out is only a line', await count() === n + 1);
await draw(zigzag(700, 300, 100, 24, 9), 420); t.ok('on empty paper a zigzag is ink', await count() === n + 2);
await draw(u => [440 + 40 * u, 206 - 12 * Math.abs(Math.sin(u * 9.4))], 260); t.ok('an m on writing stays', await count() === n + 3);
await c.click('Highlighter'); await draw(zigzag(435, 188, 100, 24, 9), 420); t.ok('shading with the highlighter stays', await count() === n + 4);

/* ---------- the settings ---------- */
await c.click('Settings and backup'); await sleep(200); await c.js(`${c.byLabel('Draw and hold to make shapes')}.scrollIntoView({ block: 'center' })`); await sleep(100); await c.shot('erasing-settings.png');
await c.click('Solid'); await c.key('Escape'); await sleep(150); await ball();
await draw(box(500, 420, 120, 80), 400, { hold: 620 }); t.ok('new shapes get the fill that was chosen', (await inks()).at(-1).fill === '#1f1f1f', JSON.stringify((await inks()).at(-1)));
await setting('No fill', 'Only when I hold the pen still'); await draw(box(700, 420, 120, 80), 400);
let s = (await inks()).at(-1); t.ok('shapes without holding, and without a fill', s.shape === 'polygon' && !s.fill, JSON.stringify(s));
await draw(u => [520 + 14 * Math.cos(u * 6.5), 560 + 14 * Math.sin(u * 6.5)], 180); t.ok('small round letters stay ink then', !(await inks()).at(-1).shape);
await setting('Draw and hold to make shapes'); await draw(box(700, 540, 120, 80), 400, { hold: 620 }); t.ok('turned off: holding does nothing', !(await inks()).at(-1).shape);
await setting('Tap with fingers to undo'); await sleep(700); n = await count(); await tap([600, 400], [680, 410]); t.ok('finger taps can be turned off', await count() === n);
await sleep(300); const all = (await kept()).writing;
await c.js('window.surface = null; location.reload()'); await c.until('window.surface && doc.ink(doc.pages[0].id)', 'the notebook again', 15000); await settled(); await sleep(200);
t.ok('the settings are kept', JSON.stringify((await kept()).writing) === JSON.stringify(all) && all.hold === false && all.fill === 'none', JSON.stringify(all));
await setting('Draw and hold to make shapes', 'Only when I hold the pen still', 'See-through', 'Tap with fingers to undo');

/* ---------- in the PDF ---------- */
const look = () => c.js(`(() => { const { canvas } = surface.views[0], { width: w, height: h } = canvas, d = canvas.getContext('2d').getImageData(0, 0, w, h).data, W = 120, H = Math.round(W * h / w), sum = new Float64Array(W * H * 3), n = new Float64Array(W * H);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const o = Math.floor(y * H / h) * W + Math.floor(x * W / w), i = (y * w + x) * 4; n[o]++; for (let k = 0; k < 3; k++) sum[o * 3 + k] += d[i + k]; }
  return [...sum].map((v, i) => Math.round(v / n[Math.floor(i / 3)])); })()`);
await c.js(`HTMLAnchorElement.prototype.click = function () { window.savedFile = fetch(this.href).then(r => r.arrayBuffer()); }; navigator.canShare = () => false;`);
const folder = mkdtempSync(join(tmpdir(), 'inkove-erasing-'));
for (const color of ['white', 'dark']) {
  await c.js(`(() => { const p = doc.pages[0].id, I = doc.ink(p)[0]?.constructor ?? window.Kind; window.Kind = I; const base = { page: p, order: 0, color: '#d92d20', size: 2 }, pts = (...l) => Float32Array.from(l.flatMap(([x, y]) => [x, y, 2]));
    const add = [{ pen: 'ball', shape: 'polygon', fill: 'tint', pts: pts([60, 60], [220, 60], [220, 160], [60, 160]) }, { pen: 'ball', shape: 'ellipse', fill: '#2563eb', pts: pts([280, 60], [400, 100], [370, 190], [250, 150]) }, { pen: 'ball', shape: 'polygon', fill: 'tint', color: '#15803d', pts: pts([460, 60], [540, 180], [420, 190]) }, { pen: 'fountain', shape: 'arrow', color: '#1f1f1f', pts: pts([80, 260], [240, 300]) }, { pen: 'marker', shape: 'polygon', fill: 'tint', color: '#fde047', size: 14, pts: Float32Array.from([300, 250, 14, 420, 250, 14, 420, 330, 14, 300, 330, 14]) }, { pen: 'ball', shape: 'line', color: '#1f1f1f', pts: pts([80, 340], [240, 340]) }];
    doc.setPaper([p], { pattern: 'blank', color: '${color}' }); doc.change([...doc.ink(p)].filter(i => !i.rec.src), add.map(a => new I({ ...base, ...a, id: crypto.randomUUID() }))); })()`);
  const pasted = await c.js(`doc.ink(doc.pages[0].id).some(i => i.rec.src)`);
  if (!pasted) {
    await c.js(`(async () => { const cv = document.createElement('canvas'); cv.width = 200; cv.height = 100; const x = cv.getContext('2d'); x.fillStyle = '#e00000'; x.fillRect(0, 0, 100, 100); x.fillStyle = '#0040e0'; x.fillRect(100, 0, 100, 100); const f = new File([await new Promise(r => cv.toBlob(r, 'image/png'))], 'shot.png', { type: 'image/png' }); const d = new DataTransfer(); d.items.add(f); document.body.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); })()`);
    await c.until(`doc.ink(doc.pages[0].id).some(i => i.rec.src)`, 'the picture'); await sleep(300); await c.key('Escape');
    await c.js(`(() => { const i = doc.ink(doc.pages[0].id).find(i => i.rec.src); doc.change([i], [new Kind({ ...i.rec, turn: 0.5 })]); })()`);
  }
  await settled(); await sleep(400); await settled(); const before = await look(); await c.shot(`erasing-export-${color}.png`);
  const name = await c.js(`document.querySelector('.name')?.value`);
  await c.click('Pages'); await c.click('Export as PDF');
  await c.until(`[...document.querySelectorAll('dialog button')].some(b => /^Save \\(/.test(b.textContent))`, 'the finished PDF', 20000);
  await c.js(`[...document.querySelectorAll('dialog button')].find(b => /^Save \\(/.test(b.textContent)).click()`); await sleep(200);
  const file = join(folder, `Shapes ${color}.pdf`), mine = await c.js('location.hash');
  writeFileSync(file, Buffer.from(await c.js(`savedFile.then(b => { const u = new Uint8Array(b); let s = ''; for (let i = 0; i < u.length; i += 9000) s += String.fromCharCode(...u.subarray(i, i + 9000)); return btoa(s); })`), 'base64'));
  await c.pick('Import', [file]); await c.until(`document.querySelector('.name')?.value === 'Shapes ${color}'`, 'the exported file', 15000); await sleep(500); await settled(); await sleep(400); await settled();
  await c.shot(`erasing-pdf-${color}.png`);
  const after = await look(); let sum = 0, bad = 0; for (let i = 0; i < Math.min(before.length, after.length); i++) { const d = Math.abs(before[i] - after[i]); sum += d; if (d > 40) bad++; }
  t.ok(`the PDF looks the same on ${color} paper`, before.length === after.length && sum / before.length < 0.8 && bad / before.length < 0.002, JSON.stringify([name, before.length, after.length, sum / before.length, bad / before.length]));
  await c.js(`window.surface = null; location.hash = ${JSON.stringify(mine)}`); await c.until(`window.surface && document.querySelector('.name')?.value === ${JSON.stringify(name)} && doc.ink(doc.pages[0].id)`, 'the notebook', 8000); await settled();
}

/* ---------- on a typed page ---------- */
await c.click('New page'); await c.until('window.layer?.view && window.page', 'the page'); await sleep(100);
await c.click('In the page'); await c.js(`page.focus()`); await c.type('Some words.'); await sleep(80);
if (!await c.js(`!!${c.byLabel('Ballpoint')}`)) await c.click('Write by hand');
await ball();
const strokes = () => c.js(`layer.areas.flatMap(a => a.strokes.map(s => ({ pen: s.pen, shape: s.shape })))`), many = async () => (await strokes()).length;
const y = await c.js(`page.view.dom.getBoundingClientRect().bottom`) + 60;
await draw(wave(380, y, 100)); await draw(wave(380, y + 40, 100)); await c.click('Highlighter'); await draw(c.line(375, y, 490, y)); await draw(c.line(375, y + 40, 490, y + 40)); await sleep(100);
t.ok('typed page: writing and highlights', await many() === 4, JSON.stringify(await strokes()));
await tool('Eraser', 'Whole strokes', 'Only highlighter'); await draw(zigzag(400, y - 10, 60, 60, 5), 380); await sleep(100);
t.ok('typed page: only the highlights are erased', await many() === 2 && (await strokes()).every(s => s.pen === 'ball'), JSON.stringify(await strokes()));
await c.click('Undo'); await sleep(80); t.ok('typed page: undo', await many() === 4);
await c.click('Redo'); await sleep(80); await tool('Eraser', 'All'); await ball(); await sleep(750);
await tap([600, 650], [680, 660]); t.ok('typed page: two fingers undo', await many() === 4, await many());
await tap([560, 650], [640, 640], [720, 660]); t.ok('typed page: three fingers redo', await many() === 2, await many());
t.ok('typed page: the keyboard was not asked for', await c.js(`!page.view.hasFocus() || document.activeElement.inputMode === 'none' || !document.activeElement.isContentEditable`));
await c.touchAt('touchStart', [600, 650], [680, 660]); await sleep(420); await c.touchAt('touchEnd'); await sleep(200); t.ok('typed page: resting fingers do nothing', await many() === 2);
await draw(zigzag(375, y - 12, 112, 24, 9), 420); await sleep(80); t.ok('typed page: a scribble deletes what is under it', await many() === 1, JSON.stringify(await strokes()));
await c.click('Undo'); await sleep(80); t.ok('typed page: undo brings it back', await many() === 2);
await tool('Select with lasso', 'Rectangle'); await drag([360, y - 25], [510, y + 65]); await sleep(80);
t.ok('typed page: a rectangle chooses what is in it', await c.js(`layer.chosenStrokes().length`) === 2, await c.js(`layer.chosenStrokes().length`));
await c.shot('erasing-page.png');
const pts = () => c.js(`layer.areas.flatMap(a => a.strokes).map(s => { const x = [...s.pts].filter((_, i) => i % 3 === 0), y = [...s.pts].filter((_, i) => i % 3 === 1); return [Math.max(...x) - Math.min(...x), Math.max(...y) - Math.min(...y)]; })`);
const lying = await pts(), [hx, hy] = await handle(), r = await c.js(`(() => { const r = document.querySelector('.selection').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
await draw(u => { const a = -Math.PI / 2 * u * 0.98, k = Math.cos(a), v = Math.sin(a), x = hx - r[0], z = hy - r[1]; return [r[0] + x * k - z * v, r[1] + x * v + z * k]; }, 300); await sleep(100);
const stands = await pts(); t.ok('typed page: writing turns and snaps upright', stands.length === 2 && near(stands[0][1], lying[0][0], 1) && near(stands[0][0], lying[0][1], 1), JSON.stringify([lying, stands]));

const failed = t.done(c.errors); await c.close();
/* ---------- the menus on small screens ---------- */
for (const [width, height, dark] of [[820, 1180, false], [390, 844, true]]) {
  const m = await open(url, { width, height, dark }); await m.click('Start a notebook'); await m.until('window.surface && doc.ink(doc.pages[0].id)', 'the notebook'); await sleep(400);
  for (const [label, name] of [['Eraser', 'eraser'], ['Select with lasso', 'lasso'], ['Ballpoint', 'pen']]) {
    await m.click(label); if (!await m.js(`!!document.querySelector('.popover')`)) await m.click(label);
    await sleep(120); await m.shot(`erasing-${width}-${name}.png`); await m.key('Escape');
  }
  await m.click('Ballpoint').catch(() => {}); await m.key('Escape');
  const w = Math.min(200, width - 180); await m.draw(u => { const f = box(80, 330, w, 130); return f(u); }, 420, { hold: 620 }); await sleep(100);
  await m.click('Select with lasso'); await m.pen('mousePressed', 80 + w / 2, 400); await m.pen('mouseReleased', 80 + w / 2, 400); await sleep(150); await m.click('Fill'); await m.click('Solid'); await sleep(100); await m.shot(`erasing-${width}-chosen.png`);
  await m.close();
}
process.exit(failed ? 1 : 0);
