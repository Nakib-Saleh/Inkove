// Saving a whiteboard: a PDF with a good page for each place and their names as its contents, one big page, and a picture.
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checks, open, sleep } from './chrome.mjs';
const c = await open(process.argv[2]), t = checks('board-export');
const still = () => c.until('surface.isReady && !surface.motion && !surface.work && surface.covered() && !surface.raf', 'everything to settle', 8000);
await c.js(`HTMLAnchorElement.prototype.click = function () { window.savedName = this.download; window.savedFile = fetch(this.href).then(r => r.arrayBuffer()); }; navigator.canShare = () => false;`);
const folder = mkdtempSync(join(tmpdir(), 'inkove-export-'));
const save = async name => {
  await c.until(`[...document.querySelectorAll('dialog button')].some(b => /^Save \\(/.test(b.textContent) && !b.disabled)`, 'the finished file', 30000);
  const says = await c.js(`document.querySelector('dialog [role=status]').textContent`);
  await c.js(`[...document.querySelectorAll('dialog button')].find(b => /^Save \\(/.test(b.textContent)).click()`); await sleep(200);
  const text = await c.js(`savedFile.then(b => { const u = new Uint8Array(b); let s = ''; for (let i = 0; i < u.length; i += 9000) s += String.fromCharCode(...u.subarray(i, i + 9000)); return btoa(s); })`), path = join(folder, name);
  writeFileSync(path, Buffer.from(text, 'base64'));
  return { path, says, size: text.length * 0.75 };
};
await c.click('New whiteboard'); await c.until('window.surface && surface.isReady', 'the board to open'); await still();
await c.click('Notebook name'); await c.type('Physics'); await c.key('Enter');
// Ten places in two rows, five of them with a name; a highlighter line, tape, an arrow between two places, and a stray mark far away
await c.js(`import('data:text/javascript,').then(() => {
  const page = doc.pages[0].id, out = []; let n = 0; const Ink = window.InkClass;
  window.recs = [];
  const put = (pts, more = {}) => window.recs.push({ id: crypto.randomUUID(), page, order: doc.nextOrder(), pen: 'ball', color: '#1f2937', size: 1.3, pts: Float32Array.from(pts), ...more });
  for (let p = 0; p < 10; p++) { const x = (p % 5) * 1400 - 3000, y = Math.floor(p / 5) * 1500 - 800, w = p === 3 ? 1000 : 420, rows = p === 8 ? 30 : 6;
    for (let r = 0; r < rows; r++) for (let i = 0; i * 30 < w; i++) { const pts = []; for (let k = 0; k <= 14; k++) pts.push(x + i * 30 + k * 1.7, y + r * 30 + 7 * Math.sin(k), 1.3); put(pts, { color: ['#1f2937', '#b91c1c', '#1f3a8a'][p % 3] }); }
    if (p === 1) put([x - 5, y, 15, x + 200, y, 15], { pen: 'marker', color: '#ffe066', size: 15 });
    if (p === 2) put([x - 5, y + 60, 24, x + 200, y + 60, 24], { pen: 'tape', color: '#f5c26b', size: 24 }); }
  put([-3000 + 440, -740, 2, -1610, -740, 2], { shape: 'arrow', size: 2 });
  put([30000, 30000, 1.3, 30010, 30004, 1.3]);
})`);
await c.draw(u => [500 + 100 * u, 300], 100); await sleep(150);
await c.js(`(() => { const mine = doc.ink(doc.pages[0].id), Ink = mine[0].constructor; doc.change(mine.slice(), recs.map(r => new Ink(r))); })()`); await sleep(200); await still();
const NAMES = ['Mechanics', 'Waves', 'Heat', 'Optics', 'Fields'];
await c.js(`(() => { const all = surface.allPlaces().filter(p => !p.stray).sort((a, b) => a.box.y0 - b.box.y0 || a.box.x0 - b.box.x0); window.top5 = all.slice(0, 5).sort((a, b) => a.box.x0 - b.box.x0).map(p => p.id); })()`);
for (let i = 0; i < 5; i++) { await c.click('Places').catch(() => {}); await sleep(250); await c.js(`(() => { const all = surface.allPlaces(), i = all.findIndex(p => p.id === top5[${i}]); document.querySelectorAll('.places li .icon')[i].scrollIntoView({ block: 'center' }); document.querySelectorAll('.places li .icon')[i].click(); })()`); await c.click('Name…'); await sleep(120); await c.type(NAMES[i]); await c.key('Enter'); await sleep(200); await c.click('Close places'); await sleep(80); }
t.ok('ten places, five with a name', await c.js(`surface.allPlaces().filter(p => !p.stray).length`) === 10 && await c.js(`surface.allPlaces().filter(p => p.name).length`) === 5, await c.js(`JSON.stringify(surface.allPlaces().map(p => [p.name, p.count, p.stray]))`));

await c.click('Places'); await c.click('Export the whiteboard'); const places = await save('Places.pdf');
t.ok('a PDF with a page for each place', places.says === 'A PDF with 10 pages is ready, one for each place. 1 stray mark is left out.', places.says);
t.ok('has the name of the board, and is small', await c.js('savedName') === 'Physics.pdf' && places.size < 700_000, places.size);
await c.click('Export the whiteboard'); await c.click('One big page').catch(() => {}); await c.js(`[...document.querySelectorAll('dialog input[type=radio]')][1].click()`); await sleep(100); const big = await save('Big.pdf');
t.ok('a PDF with one big page', big.says === 'A PDF with everything on one big page is ready. 1 stray mark is left out.', big.says);
await c.click('Export the whiteboard'); await c.js(`[...document.querySelectorAll('dialog input[type=radio]')][2].click()`); await sleep(100); await c.shot('board-export-dialog.png'); const png = await save('Board.png');
t.ok('a picture', /^A picture of the whole board is ready, \d+ × \d+ pixels\./.test(png.says) && await c.js('savedName') === 'Physics.png', png.says);
const px = await c.js(`savedFile.then(async b => { const i = await createImageBitmap(new Blob([b])), cv = document.createElement('canvas'); cv.width = i.width; cv.height = i.height; const x = cv.getContext('2d'); x.drawImage(i, 0, 0); const d = x.getImageData(0, 0, i.width, i.height).data; let n = 0; for (let k = 0; k < d.length; k += 4) if (d[k] < 120 || d[k + 2] < 120) n++; return [i.width, i.height, n]; })`);
t.ok('with everything on it, as big as an iPad can hold', px[0] > 6000 && px[0] <= 8000 && px[2] > 50_000, JSON.stringify(px));

// Back into the app: the pages, their names, and their text
await c.pick('Import', [places.path]); await c.until(`document.querySelector('.name')?.value === 'Places'`, 'the file', 15000);
t.ok('its pages are A4, upright or on their side', await c.js(`doc.pages.length === 10 && doc.pages.every(p => { const [a, b] = [Math.min(p.w, p.h), Math.max(p.w, p.h)]; return Math.abs(b / a - 1123 / 794) < 0.01; })`), await c.js('JSON.stringify(doc.pages.map(p => [p.w, p.h]))'));
await c.click('Pages'); await sleep(1800); await c.shot('board-export-pages.png'); await c.click('Contents'); await sleep(900); await c.shot('board-export-contents.png');
const names = await c.js(`[...document.querySelectorAll('.overview li button, .overview nav button')].map(b => b.textContent.trim())`);
{ const at = ['Mechanics', 'Heat', 'Fields', 'Waves', 'Optics'].map(n => names.findIndex(x => x.startsWith(n)));   // two groups, one after the other
  t.ok('their names are its contents, group by group and in reading order', at.every((n, i) => n >= 0 && (!i || n > at[i - 1])), JSON.stringify(names)); }
await c.click('Close pages'); await c.click('Find in the slides'); await c.type('Waves'); await c.until(`document.querySelector('.findbar [role=status]').textContent === '1 of 1'`, 'the typed name', 6000).catch(() => {});
t.ok('and can be searched', await c.js(`document.querySelector('.findbar [role=status]').textContent`) === '1 of 1'); await sleep(900); await c.shot('board-export-page.png');
await c.pick('Import', [big.path]); await c.until(`document.querySelector('.name')?.value === 'Big'`, 'the big page', 15000); await sleep(1800);
t.ok('the big page has one page', await c.js('doc.pages.length') === 1); await c.shot('board-export-big.png');
t.done(c.errors); await c.close();
