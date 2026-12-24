// Page sizes, papers, pages that grow, your own paper, and a PDF with pages of the right size.
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PDFDocument } from '@cantoo/pdf-lib';
import { checks, open, sleep } from './chrome.mjs';
import { deck } from './deck.mjs';
const c = await open(process.argv[2]), t = checks('papers');
process.on('uncaughtException', e => { console.log(e.stack ?? e.message); t.done(c.errors); process.exit(1); });
const still = () => c.until('!surface.motion && !surface.job && !surface.detailDue && surface.view.s === surface.S && surface.shown().every(v => v.strips.some(s => s.canvas))', 'everything to settle', 9000);
const page = (i = 0) => c.js(`(() => { const { w, h, sheet, grows, paper } = doc.pages[${i}]; return { w, h, sheet, grows, paper }; })()`);
const inks = (i = 0) => c.js(`doc.ink(doc.pages[${i}].id).length`);
const opened = async () => { await c.until('window.doc && doc.ink(doc.pages[0].id)', 'the notebook'); await still(); };
// Colours at a place on a page, from whatever is on the screen there.
const pixel = (i, x, y) => c.js(`(() => { const v = surface.views[${i}], s = v.strips.find(s => ${y} >= s.from && ${y} < s.to); if (!s?.canvas) return null; return [...s.canvas.getContext('2d').getImageData(Math.round(${x} * s.res), Math.round(${y} * s.res) - Math.round(s.from * s.res), 1, 1).data].slice(0, 3); })()`);
const at = (i, x, y) => c.js(`(() => { const v = surface.views[${i}], { tx, ty } = surface.view; return [tx + v.x + ${x} * surface.S + surface.left, ty + v.y + ${y} * surface.S + surface.topEdge]; })()`);
const bring = async y => { await c.js(`surface.view.ty = ${400} - ${y} * surface.S; surface.apply(); surface.rest()`); await still(); };
const whole = async () => { await c.js(`[...document.querySelectorAll('.popover label')].find(l => l.textContent.startsWith('Use for')).click()`); await sleep(200); };
const write = async (i, x, y, w = 200) => { const [px, py] = await at(i, x, y); await c.draw(u => [px + w * u, py + 14 * Math.sin(u * 12)], 200); await sleep(60); };
const closeMenu = async () => { await c.key('Escape'); await sleep(40); };
const folder = mkdtempSync(join(tmpdir(), 'inkove-papers-'));
await c.js(`HTMLAnchorElement.prototype.click = function () { window.savedName = this.download; window.savedFile = fetch(this.href).then(r => r.arrayBuffer()); }; navigator.canShare = () => false;`);
const exported = async name => {
  await c.click('Pages'); await c.click('Export as PDF');
  await c.until(`[...document.querySelectorAll('dialog button')].some(b => /^Save \\(/.test(b.textContent))`, 'the finished PDF', 20000);
  await c.js(`[...document.querySelectorAll('dialog button')].find(b => /^Save \\(/.test(b.textContent)).click()`); await sleep(200);
  const text = await c.js(`savedFile.then(b => { const u = new Uint8Array(b); let s = ''; for (let i = 0; i < u.length; i += 9000) s += String.fromCharCode(...u.subarray(i, i + 9000)); return btoa(s); })`), path = join(folder, name);
  writeFileSync(path, Buffer.from(text, 'base64'));
  await c.click('Close pages');
  const pdf = await PDFDocument.load(readFileSync(path));
  return { path, bytes: text.length * 0.75, sizes: pdf.getPages().map(p => [p.getWidth(), p.getHeight()]) };
};
const near = (a, b, off = 0.6) => a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) < off);

/* An A5 landscape notebook with Cornell paper */
await c.click('Start a notebook'); await opened();
t.ok('a new notebook is A4 upright', near([794, 1123], [(await page()).w, (await page()).h]));
await c.click('Paper'); await c.until('document.querySelector(".popover.paper canvas")'); await sleep(150); await c.shot('70-paper-style.png');
await c.click('Cornell'); await sleep(100); await c.shot('71-paper-cornell.png');
await c.click('Size'); await c.click('A5'); await sleep(100); await c.click('Landscape'); await sleep(150); await c.shot('72-paper-size.png'); await closeMenu(); await still();
t.ok('the page is A5 landscape with Cornell paper', near([794, 559], [(await page()).w, (await page()).h]) && (await page()).paper.pattern === 'cornell', JSON.stringify(await page()));
await write(0, 300, 100); await write(0, 40, 480);
t.ok('writing lands on it', await inks() === 2);
await c.shot('73-a5-cornell.png');
const cue = await pixel(0, 222.5, 130), sum = await pixel(0, 100, 448.4), blank = await pixel(0, 100, 130);
t.ok('the column and the summary are divided off', cue?.join() === '170,182,197' && sum?.join() === '170,182,197' && blank?.join() === '255,255,255', JSON.stringify([cue, sum, blank]));
await c.js(`document.querySelector('.add-page').click()`); await sleep(400);
t.ok('a new page is the same', near([794, 559], [(await page(1)).w, (await page(1)).h]) && (await page(1)).paper.pattern === 'cornell');
let pdf = await exported('A5.pdf');
t.ok('the PDF has A5 landscape pages', pdf.sizes.length === 2 && pdf.sizes.every(s => near(s, [595.28, 419.53])), JSON.stringify(pdf.sizes));
t.ok('and is small, as its lines are not pictures', pdf.bytes < 20_000, pdf.bytes);
await c.pick('Import', [pdf.path]); await c.until(`doc.pages[0].slide`, 'the exported file', 15000); await still(); await c.shot('74-exported.png');
await c.click('New notebook'); await c.until('doc.pages.length === 1 && !doc.pages[0].slide'); await opened();
t.ok('the next notebook starts with the same paper and size', near([794, 559], [(await page()).w, (await page()).h]) && (await page()).paper.pattern === 'cornell', JSON.stringify(await page()));

/* Smaller, larger and undo */
await c.click('Paper'); await c.click('Lined'); await c.click('Wide'); await c.click('Size'); await c.click('Letter'); await c.click('Portrait'); await sleep(100); await closeMenu(); await still();
t.ok('US Letter, with wide lines', near([816, 1056], [(await page()).w, (await page()).h]) && (await page()).paper.gap === 'wide', JSON.stringify(await page()));
await write(0, 100, 200); await bring(900); await write(0, 100, 900);
await c.click('Paper'); await c.click('Size'); await c.click('A5'); await sleep(200);
t.ok('it says that writing is hidden', await c.js(`document.querySelector('.toast')?.textContent.includes('hidden, not deleted')`));
t.ok('and keeps it', await inks() === 2); await closeMenu(); await still();
await c.js('location.reload()'); await sleep(300); await opened();
t.ok('the size and the hidden writing are saved', (await page()).w === 559 && await inks() === 2);
await c.click('Paper'); await c.click('Size'); await c.click('Custom'); await sleep(80); await c.shot('75-custom.png');
await c.js(`(() => { const i = document.querySelector('[aria-label="Width in millimetres"]'); i.focus(); i.select(); })()`); await c.type('300');
await c.js(`(() => { const i = document.querySelector('[aria-label="Height in millimetres"]'); i.focus(); i.select(); })()`); await c.type('300'); await c.click('Set'); await sleep(120);
t.ok('a custom size in millimetres', near([1134, 1134], [(await page()).w, (await page()).h]), JSON.stringify(await page())); await closeMenu(); await still();
t.ok('the hidden writing shows again when the page grows', await c.js(`(() => { const v = surface.views[0], r = v.res, d = v.canvas.getContext('2d').getImageData(90 * r, 880 * r, 200 * r, 40 * r).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] < 90) n++; return n > 100; })()`));
await c.key('z', 2); await sleep(60); t.ok('undo brings the size before back', (await page()).w === 559); await c.key('y', 2); await sleep(60); t.ok('and redo', (await page()).w === 1134);
await still();

/* A page that grows */
await c.click('New notebook'); await c.until('doc.pages[0].w !== 559'); await opened();
await c.click('Paper'); await c.click('Lined'); await c.click('Medium'); await c.click('Size'); await c.click('A4'); await c.click('Portrait'); await c.js(`document.querySelectorAll('.popover .line input')[0].click()`); await sleep(120); await closeMenu(); await still();
t.ok('a page can grow', (await page()).grows === true && (await page()).h === 1123, JSON.stringify(await page()));
await c.js('surface.view.ty = -500; surface.apply(); surface.rest()'); await still();
await c.js('window.first = surface.views[0].canvas; window.before = { ...surface.view }'); await write(0, 100, 500); t.ok('it stays short while there is room', (await page()).h === 1123);
await write(0, 100, 900); await sleep(60);
t.ok('it gets longer near the end', (await page()).h === 2246, (await page()).h);
t.ok('without moving or drawing again what is there', await c.js('surface.views[0].canvas === first && surface.view.ty === before.ty && surface.view.s === before.s'), await c.js('JSON.stringify([surface.view, before])'));
await c.key('z', 2); await sleep(60); t.ok('undo takes the stroke and the room together', (await page()).h === 1123 && await inks() === 1, `${(await page()).h}, ${await inks()}`);
await c.key('y', 2); await sleep(60); t.ok('and redo brings both back', (await page()).h === 2246 && await inks() === 2);
for (let i = 2; i < 9; i++) { const y = 1123 * i - 200; await c.js(`surface.view.ty = ${-y + 300} * surface.S; surface.apply(); surface.rest()`); await still(); await write(0, 100, y); await write(0, 100, y + 110); await write(0, 100, y + 190); }
t.ok('page after page', (await page()).h === 1123 * 9, (await page()).h / 1123);
await still(); await c.shot('76-long.png');
const memory = await c.js(`[...document.querySelectorAll('.surface canvas')].reduce((n, x) => n + x.width * x.height, 0)`), sharp = await c.js('surface.views[0].strips.filter(s => s.canvas).every(s => Math.abs(s.res - surface.S * surface.dpr) < 1e-6)');
t.ok('it stays sharp, and only what is near uses memory', sharp && memory < 45e6, `${sharp} ${memory}`);
t.ok('strips fit together without a seam', await c.js(`(() => { const v = surface.views[0], s = v.strips.filter(s => s.canvas); return s.length > 1 && s.every(p => { const r = p.canvas.getBoundingClientRect(); return Math.abs(r.height * 2 - p.canvas.height) < 0.01 && s.every(q => q === p || q.from !== p.to || Math.abs(q.canvas.getBoundingClientRect().top - r.bottom) < 0.01); }); })()`));
await c.js('location.reload()'); await sleep(300); await opened();
t.ok('the long page is saved', (await page()).h === 1123 * 9 && await inks() === 23, `${(await page()).h / 1123} ${await inks()}`);
await c.js(`HTMLAnchorElement.prototype.click = function () { window.savedName = this.download; window.savedFile = fetch(this.href).then(r => r.arrayBuffer()); }; navigator.canShare = () => false;`);
pdf = await exported('Long.pdf');
t.ok('it is exported as A4 pages', (pdf.sizes.length === 8 || pdf.sizes.length === 9) && pdf.sizes.every(s => near(s, [595.28, 841.89])), JSON.stringify(pdf.sizes));
await c.pick('Import', [pdf.path]); await c.until(`doc.pages[0].slide`, 'the exported file', 15000); await still(); await c.js('surface.goTo(1)'); await sleep(400); await still(); await c.shot('77-long-exported.png');

/* Your own paper: a picture, and a page of a PDF */
await c.click('New notebook'); await c.until('!doc.pages[0].slide'); await opened(); await c.js('doc.addPage(); doc.addPage(); 0');
const picture = join(folder, 'planner.png');
writeFileSync(picture, Buffer.from(await c.js(`(() => { const v = document.createElement('canvas'); v.width = 600; v.height = 800; const x = v.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, 600, 800); x.fillStyle = '#0a7a3c'; x.fillRect(0, 0, 600, 100); x.strokeStyle = '#0a7a3c'; for (let i = 0; i < 6; i++) x.strokeRect(20, 130 + i * 105, 560, 95); return v.toDataURL('image/png').split(',')[1]; })()`), 'base64'));
await c.js('surface.goTo(0)'); await sleep(350); await still();
await c.click('Paper'); await c.pick('Use a PDF or a picture as paper', [picture]); await c.until('doc.pages[0].paper.file', 'the own paper'); await still(); await sleep(200); await still();
t.ok('a picture is the paper of this page only', near([794, 1059], [(await page()).w, (await page()).h]) && !(await page(1)).paper.file, JSON.stringify(await page()));
t.ok('and shows', near(await pixel(0, 400, 60), [10, 122, 60], 6), JSON.stringify(await pixel(0, 400, 60)));
await write(0, 200, 300); await c.shot('78-own-paper.png');
await c.click('Paper'); await sleep(150); await c.shot('79-own-in-menu.png'); await whole(); await closeMenu();
await c.until(`document.querySelector('.toast')?.textContent.includes('Every page has this paper now')`, 'the message that every page changed').catch(() => {});
t.ok('ticking it says that every page changed, with a way back', await c.js(`document.querySelector('.toast')?.textContent.includes('Every page has this paper now') && document.querySelector('.toast button')?.textContent === 'Undo'`), await c.js(`document.querySelector('.toast')?.textContent`));
t.ok('every page can use it, stored once', await c.js('new Set(doc.pages.map(p => p.paper.file)).size') === 1 && await c.js(`new Promise(r => { const q = indexedDB.open('interleaf'); q.onsuccess = () => { const g = q.result.transaction('pages').objectStore('pages').getAll(); g.onsuccess = () => { q.result.close(); r(g.result.filter(p => p.paper.file).length); }; }; })`) === 3);
await c.click('Pages'); await sleep(700); await c.shot('80-own-overview.png'); await c.click('Close pages');
pdf = await exported('Own.pdf'); t.ok('it is in the PDF once, not three times', pdf.sizes.length === 3 && pdf.bytes < 40_000, `${pdf.bytes}`);
await c.click('Undo'); t.ok('undo takes it off the other pages', !(await page(1)).paper.file && !!(await page()).paper.file); await still();
await c.js('surface.goTo(1)'); await sleep(350); await still();
await c.click('Paper'); await c.pick('Use a PDF or a picture as paper', [await deck('Planner.pdf', 3)]); await c.until(`document.querySelectorAll('.sheet-picker canvas').length === 3`, 'the pages of the PDF', 15000); await c.shot('81-which-page.png');
await c.click('Use page 2'); await c.until('doc.pages[1].paper.file', 'the paper from the PDF', 9000); await sleep(200); await still();
t.ok('a page of a PDF as paper, in its own shape', near([1280, 720], [(await page(1)).w, (await page(1)).h]), JSON.stringify(await page(1))); await c.shot('82-pdf-paper.png');
await c.js('location.reload()'); await sleep(300); await opened(); await c.js('surface.goTo(0)'); await sleep(400); await still(); await sleep(200); await still();
t.ok('own paper is there after a restart', near(await pixel(0, 400, 60), [10, 122, 60], 6), JSON.stringify(await pixel(0, 400, 60)));
await c.click('New notebook'); await c.until('doc.pages.length === 1'); await opened();
t.ok('a new notebook does not get a worksheet as its paper', !(await page()).paper.file && (await page()).w === 794);

/* Music, dark, and small screens */
await c.click('Paper'); await c.click('Music'); await c.click('Dark'); await closeMenu(); await still(); await c.shot('83-music-dark.png');
await c.js(`document.documentElement.dataset.theme = 'dark'`);
for (const [width, height, name] of [[820, 1180, 'upright'], [390, 844, 'phone']]) {
  await c.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: false }); await sleep(400); await still();
  await c.click('Paper'); await sleep(200); await c.shot(`84-${name}-style.png`);
  const fits = () => c.js(`(() => { const r = document.querySelector('.popover.paper').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight; })()`);
  const one = await fits(); await c.click('Size'); await c.click('Custom'); await sleep(100); await c.shot(`85-${name}-size.png`);
  t.ok(`the menu fits on the ${name} screen`, one && await fits()); await closeMenu();
}
const failed = t.done(c.errors); await c.close(); process.exit(failed ? 1 : 0);
