// Brush and pencil: what they write, how they look, and in a PDF.
import { checks, open, sleep } from './chrome.mjs';
import { hand, stroke, word } from './hand.mjs';
const c = await open(process.argv[2], { width: 980, height: 820 }), t = checks('pens');
process.on('uncaughtException', async e => { console.log(e.stack); t.done(c.errors); await c.shot('pens-error.png'); process.exit(1); });
const kept = () => c.js('JSON.parse(localStorage.tools)'), last = () => c.js('(({ pen, color, size, pts }) => ({ pen, color, size, pts: [...pts] }))(doc.ink(doc.pages[0].id).at(-1).rec)'), inks = () => c.js('doc.ink(doc.pages[0].id).length');
const settled = async () => { await c.until('surface.views[0].canvas && surface.views[0].drawn === surface.views[0].version && !surface.job && !surface.detailDue', 'the page to be drawn'); await sleep(60); };
const widths = s => s.pts.filter((_, i) => i % 3 === 2), mid = l => l.slice(Math.floor(l.length * .3), Math.ceil(l.length * .7)).reduce((a, b) => a + b, 0) / (Math.ceil(l.length * .7) - Math.floor(l.length * .3));
const options = () => c.js(`!!document.querySelector('.options')`), close = async () => { if (await options()) await c.key('Escape'); };
/** The settings of a pen, opened the way a person does. */
const settings = async (label, more = false) => { await close(); await c.click(label); await sleep(90); if (!await options()) { await c.click(label); await c.until(`document.querySelector('.options')`, 'the settings'); } if (more) await c.click('More settings'); };
const area = async (x, y, width, height) => (await c.send('Page.captureScreenshot', { clip: { x, y, width, height, scale: 1 } })).result.data;
/** How much two pictures of the screen differ: the average, and the share of points that are clearly different. */
const differ = (a, b) => c.js(`(async () => { const [x, y] = await Promise.all([${JSON.stringify(a)}, ${JSON.stringify(b)}].map(async s => { const i = await createImageBitmap(await (await fetch('data:image/png;base64,' + s)).blob()), k = new OffscreenCanvas(i.width, i.height).getContext('2d'); k.drawImage(i, 0, 0); return k.getImageData(0, 0, i.width, i.height).data; })); let sum = 0, far = 0; for (let i = 0; i < x.length; i += 4) { const d = Math.abs(x[i] - y[i]); sum += d; if (d > 60) far++; } return { mean: sum / x.length * 4, far: far / x.length * 4 }; })()`);
const compare = () => c.js(`(() => { const v = surface.views[0], a = v.canvas, x = a.getContext('2d').getImageData(0, 0, a.width, a.height).data; surface.repaint(v, null); const y = a.getContext('2d').getImageData(0, 0, a.width, a.height).data; let off = 0; for (let i = 0; i < x.length; i += 4) if (Math.abs(x[i] - y[i]) + Math.abs(x[i+1] - y[i+1]) + Math.abs(x[i+2] - y[i+2]) > 24) off++; return off; })()`);
/** Writes a stroke and compares how it looked just before the pen lifted with how it looks from storage. */
const same = async (points, box, lean = 20) => {
  const { f, ms } = stroke(points, .5), pen = (type, x, y) => c.mouse(type, Math.round(x), Math.round(y), { pointerType: 'pen', force: .12, tiltX: lean });
  await pen('mousePressed', ...f(0)); const from = performance.now();
  for (let s = 0; s < ms;) { s = Math.min(ms, s + 4); void pen('mouseMoved', ...f(s / ms)); const early = from + s - performance.now(); if (early > 1) await sleep(early); }
  await sleep(60); const wet = await area(...box); await pen('mouseReleased', ...f(1)); await sleep(80); await settled();
  return differ(wet, await area(...box));
};

await c.click('Start a notebook'); await c.until('window.surface && doc.ink(doc.pages[0].id)', 'the notebook'); await settled();
// The tools behind one button
await c.click('More tools'); await c.click('Pencil');
t.ok('a tool from the list stays in the bar', await c.js(`document.querySelector('.tools [aria-label=Pencil]')?.getAttribute('aria-pressed')`) === 'true');
await c.click('Fountain pen'); await c.click('Pencil'); t.ok('switching back takes one tap', (await kept()).tool === 'pencil' && !await options());

// Under the pen and from storage it looks the same
await c.click('More tools'); await c.click('Brush pen');
let d = await same([[200, 190], [260, 260], [330, 180], [420, 250], [500, 200]], [180, 160, 350, 120]);
t.ok('the brush looks the same after the pen lifts', d.mean < 1 && d.far < .004, JSON.stringify(d));
{ const w = widths(await last()); t.ok('the brush is thick and thin without pressure, with fine ends', Math.max(...w) > Math.min(...w.slice(10, -10)) * 1.8 && w.at(-1) < Math.max(...w) * .3, JSON.stringify([Math.min(...w), Math.max(...w), w.at(-1)])); }
await c.click('More tools'); await c.click('Pencil');
d = await same([[200, 310], [260, 350], [330, 300], [420, 350], [500, 320]], [180, 285, 350, 90]);
t.ok('the pencil looks the same after the pen lifts', d.mean < 1 && d.far < .004, JSON.stringify(d));
const thin = await last();
d = await same([[200, 400], [230, 460], [260, 400], [290, 460], [320, 400], [350, 460], [380, 400], [420, 460], [500, 420]], [160, 370, 390, 120], 65);
t.ok('shading looks the same after the pen lifts', d.mean < 1.5 && d.far < .006, JSON.stringify(d));
const wide = await last();
t.ok('leaning the pencil over makes a wide line', mid(widths(wide)) > mid(widths(thin)) * 5, JSON.stringify([mid(widths(thin)), mid(widths(wide))]));
{ const off = await compare(); t.ok('drawn live and drawn again are the same', off < 60, off); }
await compare();   // after reading from it twice, Chrome draws on a canvas without the graphics card, a little differently
const n = await inks(); await c.click('Undo'); t.ok('undo takes the last one away', await inks() === n - 1); await c.click('Redo');
{ const off = await compare(); t.ok('and leaves a clean page', await inks() === n && off < 60, off); }
// Erasing a part of a pencil line leaves the rest as it was
await c.click('Eraser'); await c.click('Eraser'); await c.click('Only what you touch'); await close(); let off = 0; const [ex, ey] = [330, 304]; await c.draw(c.line(ex, ey - 30, ex, ey + 30), 120); await sleep(60);
const darkest = i => c.js(`(() => { const v = surface.views[0], r = doc.ink(doc.pages[0].id).at(${i}).rec, k = v.canvas.getContext('2d'); let sum = 0, n = 0; for (let j = 60; j < r.pts.length - 60; j += 3) { sum += k.getImageData(Math.round(r.pts[j] * v.res), Math.round(r.pts[j + 1] * v.res), 1, 1).data[0]; n++; } return sum / n; })()`);
{ const a = await darkest(-2), b = await darkest(-1); t.ok('and a lighter one', b > a + 20, JSON.stringify([a, b])); }
t.ok('a part of a pencil line can be erased', await inks() === n + 1 && await compare() < 60, `${n} ${await inks()} ${await compare()}`); await c.key('z', 2);

// A shape made by holding the pencil still has grain too, at the same places before and after it lifts
await c.click('Pencil');
{ const corners = [[600, 520], [760, 521], [759, 620], [600, 619], [601, 517]], f = u => { const q = u * 4, i = Math.min(3, Math.floor(q)); return [0, 1].map(k => Math.round(corners[i][k] + (corners[i + 1][k] - corners[i][k]) * (q - i))); }, pen = (type, p) => c.mouse(type, ...p, { pointerType: 'pen', force: .12 }), at = [580, 500, 200, 140];
  await pen('mousePressed', f(0)); for (let i = 1; i <= 70; i++) { void pen('mouseMoved', f(i / 70)); await sleep(7); } await sleep(700); const wet = await area(...at); await pen('mouseReleased', f(1)); await sleep(150); await settled(); d = differ(wet, await area(...at)); d = await d;
  const s = await c.js(`(({ rec }) => ({ pen: rec.pen, shape: rec.shape, levels: doc.ink(doc.pages[0].id).at(-1).shades(2).filter(Boolean).length }))(doc.ink(doc.pages[0].id).at(-1))`);
  t.ok('a shape made with the pencil', s.pen === 'pencil' && s.shape === 'polygon' && s.levels === 1, JSON.stringify(s)); t.ok('it looks the same after the pen lifts', d.mean < 1 && d.far < .006, JSON.stringify(d)); await c.shot('pens-6-shape.png'); await c.key('z', 2); await c.key('z', 2); }

// Every pen on a fresh page, in light and dark, near by, small, and as a PDF
await c.js(`doc.addPage(); surface.goTo(1)`); await sleep(400); await c.until('surface.views[1].canvas && doc.ink(doc.pages[1].id)', 'the second page'); await sleep(200);
let y = 170;
for (const [pen, high] of [['Ballpoint', 34], ['Fountain pen', 38], ['Pencil', 36], ['Brush pen', 60]]) {
  if (pen === 'Pencil' || pen === 'Brush pen') { await c.click('More tools'); await c.click(pen); } else await c.click(pen); await settings(pen); await c.click('Thickness 2 of 5'); if (pen === 'Brush pen') await c.click('Thickness 3 of 5'); await close();
  await hand(c, word('Inkove', 120, y, high)); await hand(c, word('takes', 120 + high * 3.7, y, high)); await hand(c, word('notes', 120 + high * 6.7, y, high, false), { pace: .7 }); y += high * 1.7 + 12;
}
await c.click('More tools'); await c.click('Pencil');
await hand(c, [Array.from({ length: 24 }, (_, i) => [640 + (i % 2 ? 60 : 0) + i * 4, 330 + (i % 2 ? 0 : 90)]), Array.from({ length: 16 }, (_, i) => [690 + (i % 2 ? -40 : 0) + i * 4, 330 + (i % 2 ? 0 : 60)])], { lean: 62, pace: 1 });
await c.click('Highlighter'); await close(); await c.draw(c.line(130, 260, 300, 262), 150);
await sleep(300); await c.shot('pens-7-light.png');
await c.js(`doc.setPaper([doc.pages[1].id], { pattern: 'lined', color: 'dark' })`); await sleep(500); await c.shot('pens-8-dark.png');
await c.js('surface.zoomBy(3)'); await sleep(900); await c.shot('pens-9-near.png'); await c.js('surface.fit()'); await sleep(500);
await c.js(`doc.setPaper([doc.pages[1].id], { pattern: 'lined', color: 'white' })`); await sleep(300);
await c.click('Pages'); await sleep(500); await c.shot('pens-10-small.png');
await c.js(`HTMLAnchorElement.prototype.click = function () { window.savedFile = fetch(this.href).then(r => r.arrayBuffer()); }; navigator.canShare = () => false;`);
await c.click('Export as PDF'); await c.until(`[...document.querySelectorAll('dialog button')].some(b => /^Save \\(/.test(b.textContent))`, 'the PDF', 20000);
await c.js(`[...document.querySelectorAll('dialog button')].find(b => /^Save \\(/.test(b.textContent)).click()`); await sleep(200);
{ const { mkdtempSync, writeFileSync } = await import('node:fs'), { join } = await import('node:path'), { tmpdir } = await import('node:os'), path = join(mkdtempSync(join(tmpdir(), 'inkove-pens-')), 'Pens.pdf');
  writeFileSync(path, Buffer.from(await c.js(`savedFile.then(b => { const u = new Uint8Array(b); let s = ''; for (let i = 0; i < u.length; i += 9000) s += String.fromCharCode(...u.subarray(i, i + 9000)); return btoa(s); })`), 'base64'));
  const { size } = await import('node:fs').then(f => f.statSync(path)); console.log(`  PDF with pencil: ${Math.round(size / 1024)} KB`); t.ok('the PDF is small', size < 130_000, size);
  const look = i => c.js(`(() => { const { canvas } = surface.views[${i}], { width: w, height: h } = canvas, k = canvas.getContext('2d').getImageData(0, 0, w, h).data, W = 60, H = 80, sum = new Float64Array(W * H), n = new Float64Array(W * H); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const o = Math.floor(y * H / h) * W + Math.floor(x * W / w); n[o]++; sum[o] += k[(y * w + x) * 4 + 1]; } return [...sum].map((v, i) => v / n[i]); })()`);
  await c.key('Escape'); await sleep(100); await c.js(`document.querySelector('[aria-label=Pages]').click(); surface.goTo(1)`); await sleep(700); const a = await look(1);
  await c.click('Show sidebar'); await c.pick('Import', [path]); await c.until(`document.querySelector('.name')?.value === 'Pens'`, 'the exported file', 15000);
  await c.js('surface.goTo(1)'); await sleep(900); await c.until('surface.views[1].canvas && surface.views[1].drawn === surface.views[1].version && !surface.job', 'the exported page'); const b = await look(1);
  const off = a.map((v, i) => Math.abs(v - b[i])), mean = off.reduce((p, q) => p + q, 0) / off.length; t.ok('the PDF looks the same', mean < 0.8 && Math.max(...off) < 30, JSON.stringify([mean, Math.max(...off)])); await c.shot('pens-11-pdf.png');
}

// The same pens on a typed page
await c.click('Show sidebar'); await c.click('New page'); await c.until('window.layer?.view && window.page', 'a page'); await sleep(200);
await c.js(`(() => { page.focus(); const d = new DataTransfer(); d.setData('text/plain', 'Typed words to write on'); page.view.dom.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); document.activeElement.blur(); })()`); await sleep(150);
await hand(c, [[[200, 420], [260, 470], [330, 420]]]); await sleep(100);
await c.click('More tools'); await c.click('Pencil'); await sleep(80); await c.shot('pens-12-typed.png');
const onPage = async (points, box, lean) => { const { f, ms } = stroke(points, .5), pen = (type, x, y) => c.mouse(type, Math.round(x), Math.round(y), { pointerType: 'pen', force: .12, tiltX: lean }); await pen('mousePressed', ...f(0)); for (let k = 1; k <= 60; k++) { void pen('mouseMoved', ...f(k / 60)); await sleep(ms / 60); } await sleep(60); const wet = await area(...box); await pen('mouseReleased', ...f(1)); await sleep(150);
  // With a pretended screen of two pixels per point, Chrome puts finished ink on whole points, whichever pen wrote it. A real screen doesn't, so that is left out here.
  const [x, y] = await c.js(`(() => { const o = layer.origin(layer.areas[0]); return [Math.round(o.x) - o.x, Math.round(o.y) - o.y]; })()`); return differ(wet, await area(box[0] + x, box[1] + y, box[2], box[3])); };
const strokes = () => c.js(`layer.areas.flatMap(a => a.strokes.map(s => ({ pen: s.pen, size: s.size, w: Math.max(...s.pts.filter((_, i) => i % 3 === 2)) })))`);
d = await onPage([[360, 420], [420, 470], [480, 420], [540, 470]], [340, 400, 220, 90], 20); t.ok('on a typed page the pencil looks the same after the pen lifts', d.mean < 1 && d.far < .006, JSON.stringify(d));
d = await onPage([[380, 440], [400, 465], [420, 440], [440, 465], [460, 440], [500, 465]], [340, 400, 220, 100], 65); t.ok('shading too', d.mean < 1.5 && d.far < .01, JSON.stringify(d));
{ const s = (await strokes()).at(-1); t.ok('leaning makes it wide there too', s.pen === 'pencil' && s.w > s.size * 6, JSON.stringify(s)); }
await c.click('More tools'); await c.click('Brush pen'); await hand(c, word('hello', 380, 500, 60)); await sleep(80);
t.ok('the brush writes there too', (await strokes()).at(-1).pen === 'brush' && (await strokes()).length === 4, JSON.stringify(await strokes()));
await c.click('Undo'); t.ok('and is undone', (await strokes()).length === 3); await c.click('Redo'); await c.shot('pens-13-typed.png');
await c.js(`document.documentElement.dataset.theme = 'dark'`); await sleep(200); await settings('Brush pen', true); await sleep(80); await c.shot('pens-14-typed-dark.png');
await c.click('Take a colour from the page');
{ const [x, y] = await c.js(`(() => { const a = layer.areas.find(a => a.strokes.some(s => s.pen === 'pencil')), o = layer.origin(a), p = a.strokes.find(s => s.pen === 'pencil').pts; return [o.x + p[60], o.y + p[61]]; })()`); await c.draw(() => [x, y], 30); await sleep(60); }
t.ok('a colour can be taken from a stroke on a typed page', (await kept()).pens.brush.color === '#4b5563' && (await strokes()).length === 4, (await kept()).pens.brush.color);
await sleep(700); await c.js('location.reload()'); await sleep(500); await c.until('window.layer?.view && window.page', 'the page again'); await sleep(250);
t.ok('it is all there after opening it again', (await strokes()).map(s => s.pen).sort().join() === 'brush,marker,pencil,pencil', JSON.stringify(await strokes()));
const failed = t.done(c.errors); await c.close(); process.exit(failed ? 1 : 0);
