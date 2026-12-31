// Saving as a PDF: the exported file is added back to the app and has to look the same.
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checks, open, sleep } from './chrome.mjs';
import { deck } from './deck.mjs';
const c = await open(process.argv[2]), t = checks('export');
const at = (page, x, y) => c.js(`(() => { const v = surface.views[${page}], { tx, ty } = surface.view; return [tx + v.x + ${x} * surface.S + surface.left, ty + v.y + ${y} * surface.S + surface.topEdge]; })()`);
const show = async page => { await c.js(`surface.goTo(${page})`); await sleep(330); await c.until(`(() => { const v = surface.views[${page}]; return !surface.motion && v.canvas && v.drawn === v.version && Math.abs(v.res - surface.targetRes(v)) < 1e-6; })()`, `page ${page + 1}`, 9000); };
const write = async (page, tool, x, y, wave = 30) => { await c.click(tool); const [px, py] = await at(page, x, y); await c.draw(u => [px + 200 * u, py + wave * Math.sin(u * 9)], 200); await sleep(80); };
// Letters get softer edges at small sizes, so pages are compared when they are equally large on the screen.
const compared = async (page, rows) => {
  await show(page);
  await c.js(`(() => { const v = surface.views[${page}]; surface.view = surface.zoomed(surface.view, 740 / v.page.w, 400, 200); surface.apply(); surface.settle(); })()`);
  await show(page);
  return look(page, rows);
};
// A small picture of a page. Every cell is the exact average of what is under it, so pages drawn at different sizes can be compared.
// The second picture gets as many rows as the first: a 16:9 page is right between two counts, and a canvas a pixel taller tips it.
const look = (page, rows) => c.js(`(() => { const { canvas } = surface.views[${page}], { width: w, height: h } = canvas, d = canvas.getContext('2d').getImageData(0, 0, w, h).data, W = 120, H = ${rows ?? 'Math.round(W * h / w)'}, sum = new Float64Array(W * H * 3), n = new Float64Array(W * H);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const o = Math.floor(y * H / h) * W + Math.floor(x * W / w), i = (y * w + x) * 4; n[o]++; for (let k = 0; k < 3; k++) sum[o * 3 + k] += d[i + k]; }
  return [...sum].map((v, i) => Math.round(v / n[Math.floor(i / 3)])); })()`);
const differ = (a, b) => { let sum = 0, bad = 0; const n = Math.min(a.length, b.length); for (let i = 0; i < n; i++) { const d = Math.abs(a[i] - b[i]); sum += d; if (d > 40) bad++; } return { mean: sum / n, bad: bad / n, sameSize: a.length === b.length, rows: [a.length / 360, b.length / 360] }; };
await c.js(`HTMLAnchorElement.prototype.click = function () { window.savedName = this.download; window.savedFile = fetch(this.href).then(r => r.arrayBuffer()); }; navigator.canShare = () => false;`);
const folder = mkdtempSync(join(tmpdir(), 'inkove-export-'));
const save = async name => {
  await c.until(`[...document.querySelectorAll('dialog button')].some(b => /^Save \\(/.test(b.textContent))`, 'the finished PDF', 20000);
  await c.js(`[...document.querySelectorAll('dialog button')].find(b => /^Save \\(/.test(b.textContent)).click()`); await sleep(200);
  const text = await c.js(`savedFile.then(b => { const u = new Uint8Array(b); let s = ''; for (let i = 0; i < u.length; i += 9000) s += String.fromCharCode(...u.subarray(i, i + 9000)); return btoa(s); })`), path = join(folder, name);
  writeFileSync(path, Buffer.from(text, 'base64'));
  return { path, size: text.length * 0.75 };
};

await c.pick('Import', [await deck('Odd.pdf', 1, { odd: true })]);
await c.until('window.doc', 'the slides', 15000); await show(0);
await c.js(`doc.addPage(3); doc.setPaper([doc.pages[4].id], { pattern: 'grid', color: 'cream' }); doc.addPage(4); doc.setPaper([doc.pages[5].id], { pattern: 'dotted', color: 'dark' }); doc.setSpace([doc.pages[1].id, doc.pages[2].id], 'right'); doc.setSpace([doc.pages[3].id], 'below')`);
await sleep(300);
for (let i = 0; i < 6; i++) { await show(i); await write(i, 'Ballpoint', 200, 60); await write(i, 'Highlighter', 60, 120, 4); await write(i, 'Fountain pen', 260, 140); }
await show(1); await write(1, 'Ballpoint', 1050, 120); await show(3); await write(3, 'Ballpoint', 120, 1200);
await c.js(`doc.duplicatePage(doc.pages[0].id).then(p => doc.change([], doc.ink(p.id).slice(0, 1).map(i => new i.constructor({ ...i.rec, id: crypto.randomUUID(), pts: i.rec.pts.map((v, k) => k % 3 === 1 ? v + 250 : v) }))))`); await sleep(200);
// A pasted picture, in the middle of the screen
await c.js(`(async () => { const cv = document.createElement('canvas'); cv.width = 300; cv.height = 180; const x = cv.getContext('2d'); x.fillStyle = '#e00000'; x.fillRect(0, 0, 150, 180); x.fillStyle = '#0040e0'; x.fillRect(150, 0, 150, 180); const f = new File([await new Promise(r => cv.toBlob(r, 'image/png'))], 'shot.png', { type: 'image/png' }); const d = new DataTransfer(); d.items.add(f); document.body.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); })()`);
await c.until(`doc.pages.some(p => (doc.ink(p.id) ?? []).some(i => i.rec.src))`, "the picture"); await sleep(300);
await c.click('Ballpoint');
const before = [];
for (let i = 0; i < 7; i++) before.push(await compared(i));
await c.click('Pages'); await c.click('Export as PDF');
const out = await save('Odd marked.pdf');
t.ok('the file has the notebook\'s name', await c.js('savedName') === 'Odd.pdf');
t.ok('and is small', out.size < 90_000, out.size);

await c.pick('Import', [out.path]); await c.until(`document.querySelector('.name')?.value === 'Odd marked'`, 'the exported file', 15000);
t.ok('it has every page', await c.js('doc.pages.length') === 7);
// Without the sidebar, so that the pages are drawn at the size they had before: fine lines look different at another one.
await c.js(`document.querySelector('[aria-label="Hide sidebar"]')?.click()`); await sleep(400);
const names = ['slide', 'slide used twice', 'turned page with room beside it', 'cropped page with room beside it', 'upright page with room below', 'blank page', 'dark page'];
for (let i = 0; i < 7; i++) {
  const d = differ(before[i], await compared(i, before[i].length / 360));
  t.ok(`looks the same: ${names[i]}`, d.sameSize && d.mean < 0.6 && d.bad < 0.001, JSON.stringify(d));
}
await c.click('Find in the slides'); await c.type('kinetic'); await c.until(`document.querySelector('.findbar [role=status]').textContent === '1 of 4'`, 'the text of the exported slides', 6000);
t.ok('its text can still be searched', true); await c.click('Close find');

// A file that opens without a password but forbids changes, and an ordinary notebook
await c.pick('Import', [await deck('Read only.pdf', 2, { password: '' })]); await c.until(`document.querySelector('.name')?.value === 'Read only'`, 'the protected file', 15000); await show(0); await write(0, 'Ballpoint', 200, 60);
const first = await compared(0); await c.click('Pages'); await c.click('Export as PDF');
const locked = await save('Unlocked.pdf'); await c.pick('Import', [locked.path]); await c.until(`document.querySelector('.name')?.value === 'Unlocked'`, 'the exported file', 15000); 
const d = differ(first, await compared(0)); t.ok('protected files export too', d.mean < 0.6 && d.bad < 0.001, JSON.stringify(d));
const failed = t.done(c.errors); await c.close(); process.exit(failed ? 1 : 0);
