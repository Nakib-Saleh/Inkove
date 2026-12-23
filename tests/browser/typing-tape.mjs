// Typed text on notebook pages together with the study tools: tape hides it, on the page, in small pictures and in
// the PDF; a tap on tape or on a link in handwriting never types; and pages with text go to another notebook.
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checks, open, sleep } from './chrome.mjs';
const c = await open(process.argv[2], { width: 820, height: 1180 }), t = checks('typing-tape');
process.on('uncaughtException', async e => { console.log(e.stack ?? e.message); await c.shot('typing-tape-error.png').catch(() => {}); t.done(c.errors); process.exit(1); });
const still = () => c.until('!surface.motion && !surface.job && !surface.loose && !surface.detailDue && surface.view.s === surface.S && surface.shown().every(v => v.strips.some(s => s.canvas))', 'everything to settle', 9000);
const at = (x, y) => c.js(`(() => { const r = surface.views[0].el.getBoundingClientRect(), s = surface.view.s; return [r.left + ${x} * s, r.top + ${y} * s]; })()`);
const press = async (x, y) => { const p = await at(x, y); await c.mouse('mousePressed', ...p); await sleep(20); await c.mouse('mouseReleased', ...p); await sleep(100); };
const tap = async (x, y) => { await sleep(1000); const p = await at(x, y); await c.touchAt('touchStart', p); await sleep(40); await c.touchAt('touchEnd'); await sleep(150); };
const typing = () => c.js(`!!document.querySelector('.text-box.now')`), boxes = () => c.js('doc.typed(doc.pages[0].id).length');
/** How many dots far from the paper's own colour are really on the screen, in a part of the page: text and ink, whatever draws them. */
const seen = async (x0, y0, x1, y1, light = false) => {
  await sleep(120); const [a, b] = [await at(x0, y0), await at(x1, y1)], { data } = (await c.send('Page.captureScreenshot', { format: 'png' })).result;
  return c.js(`(async () => { const i = new Image(); i.src = 'data:image/png;base64,${data}'; await i.decode(); const k = i.width / innerWidth, v = document.createElement('canvas'); v.width = i.width; v.height = i.height; const x = v.getContext('2d'); x.drawImage(i, 0, 0);
    const d = x.getImageData(${a[0]} * k, ${a[1]} * k, ${b[0] - a[0]} * k, ${b[1] - a[1]} * k).data; let n = 0; for (let j = 0; j < d.length; j += 4) if (${light} ? d[j] > 225 && d[j + 1] > 225 && d[j + 2] > 215 : d[j] < 90 && d[j + 1] < 90 && d[j + 2] < 90) n++; return n; })()`);
};
const strip = async (x0, x1, y) => { const a = await at(x0, y), b = await at(x1, y); await c.draw(c.line(...a, ...b), 180); await sleep(200); };

await c.click('Start a notebook'); await c.until('window.surface && doc.ink(doc.pages[0].id)', 'the notebook'); await still();
const book = await c.js('doc.id');
await c.js(`doc.setPaper([doc.pages[0].id], { pattern: 'blank', color: 'white' })`); await sleep(200);
await press(100, 200); await c.until(`document.querySelector('.text-box.now')`, 'a box'); await c.type('Mitochondria'); await c.key('Escape'); await press(100, 300); await c.type('Shown always'); await c.key('Escape'); await sleep(300);
const box = await c.js(`(({ pts }) => ({ x: pts[0], y: pts[1], b: pts[4] }))(doc.typed(doc.pages[0].id)[0].rec)`), mid = (box.y + box.b) / 2, area = [box.x, box.y + 2, box.x + 130, box.b - 2];
const plain = await seen(...area); t.ok('there is typed text to hide', plain > 100, plain);

/* ---------- tape ---------- */
await c.click('More tools'); await c.click('Tape'); await sleep(300);
await strip(85, 260, mid);
t.ok('tape hides typed text', await c.js(`!!document.querySelector('.over-text')`) && await seen(...area) === 0, `${await seen(...area)}`);
await c.shot('tape-1-covered.png');
await tap(150, mid); t.ok('a tap with a finger peels it, and does not type', await seen(...area) > plain * 0.7 && !await typing(), `${await seen(...area)} ${await typing()}`);
await c.shot('tape-2-peeled.png');
await tap(150, mid); t.ok('and covers it again', await seen(...area) === 0 && !await typing());
await c.click('Ballpoint'); await press(150, mid); t.ok('a click does the same', await seen(...area) > plain * 0.7 && !await typing() && await boxes() === 2, `${await seen(...area)} ${await typing()}`);
await press(150, mid); t.ok('and back', await seen(...area) === 0 && !await typing());
await tap(140, 310); t.ok('text beside the tape is typed in as always', await typing()); await c.key('Escape'); await sleep(100);
await c.click('More tools').catch(() => {}); await c.click('Tape'); await c.click('Show all'); t.ok('Show all shows the text', await seen(...area) > plain * 0.7);
await c.click('Cover all'); t.ok('Cover all hides it', await seen(...area) === 0);
await c.click('Undo'); await sleep(120); t.ok('undo takes the tape off the text', await seen(...area) > plain * 0.9); await c.click('Redo'); await sleep(120); t.ok('redo puts it back', await seen(...area) === 0);
await c.js(`doc.setPaper([doc.pages[0].id], { pattern: 'blank', color: 'dark' })`); await sleep(300); await still();
t.ok('on dark paper too', await seen(...area, true) === 0 && await seen(100, 290, 260, 330, true) > 60, `${await seen(...area, true)} ${await seen(100, 290, 260, 330, true)}`); await c.shot('tape-3-dark.png');
await c.js(`doc.setPaper([doc.pages[0].id], { pattern: 'blank', color: 'white' })`); await sleep(300); await still();
await c.click('Eraser'); { const [x, y] = await at(230, mid - 30), [, y1] = await at(230, mid + 30); await c.draw(c.line(x, y, x, y1), 140); await sleep(200); }
t.ok('erasing the tape leaves the text', await c.js(`doc.ink(doc.pages[0].id).length`) === 0 && await boxes() === 2 && await seen(...area) > plain * 0.9); await c.click('Undo'); await sleep(120);

/* ---------- with the lasso: text and tape together ---------- */
await c.click('Select with lasso'); { const [x0, y0] = await at(60, box.y - 50), [x1, y1] = await at(380, box.b + 30); await c.draw(u => [x0 + (x1 - x0) * (0.5 - 0.5 * Math.cos(u * 6.3)), y0 + (y1 - y0) * (0.5 + 0.5 * Math.sin(u * 6.3))], 300); await sleep(200); }
t.ok('the lasso takes the text and its tape', await c.js('surface.selected?.inks.length') === 2, await c.js('surface.selected?.inks.length'));
{ const [x, y] = await at(150, mid); await c.draw(c.line(x, y, x + 40, y + 40), 200); await sleep(250); }
const s = await c.js('surface.view.s'), by = 40 / s; t.ok('which stays hidden after moving both', await seen(area[0] + by, area[1] + by, area[2] + by, area[3] + by) === 0, await seen(area[0] + by, area[1] + by, area[2] + by, area[3] + by));
await c.key('Escape'); await c.click('Undo'); await sleep(150);
{ const [x0, y0] = await at(60, 285), [x1, y1] = await at(380, 345); await c.draw(u => [x0 + (x1 - x0) * (0.5 - 0.5 * Math.cos(u * 6.3)), y0 + (y1 - y0) * (0.5 + 0.5 * Math.sin(u * 6.3))], 300); await sleep(200); }
await c.click('More actions'); await sleep(100); const menu = await c.js(`document.querySelector('.popover')?.textContent ?? document.body.textContent`);
t.ok('with only text chosen there is no sticker or link to make', await c.js('surface.selected?.inks.length') === 1 && !/sticker|Link to/i.test(menu), menu); await c.key('Escape'); await c.key('Escape'); await sleep(100);

/* ---------- small pictures and the PDF keep the secret ---------- */
await c.click('Ballpoint'); await c.click('Pages'); await sleep(900);
const small = (x0, y0, x1, y1) => c.js(`(() => { const v = document.querySelector('.sheet-button canvas'), k = v.width / doc.pages[0].w, d = v.getContext('2d').getImageData(${x0} * k, ${y0} * k, ${x1 - x0} * k, ${y1 - y0} * k).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] < 560) n++; return n; })()`);
t.ok('the overview hides it, and shows the other text', await small(...area) === 0 && await small(100, 290, 260, 330) > 4, `${await small(...area)} ${await small(100, 290, 260, 330)}`);
await c.js(`HTMLAnchorElement.prototype.click = function () { window.savedFile = fetch(this.href).then(r => r.arrayBuffer()); }; navigator.canShare = () => false; 0`);
await c.click('Export as PDF'); await c.until(`[...document.querySelectorAll('dialog button')].some(b => b.textContent.startsWith('Save (') && !b.disabled)`, 'the PDF', 20000);
await c.js(`[...document.querySelectorAll('dialog button')].find(b => b.textContent.startsWith('Save (')).click()`); await sleep(200);
const pdf = Buffer.from(await c.js(`savedFile.then(b => { const u = new Uint8Array(b); let s = ''; for (let i = 0; i < u.length; i += 9000) s += String.fromCharCode(...u.subarray(i, i + 9000)); return btoa(s); })`), 'base64'), path = join(mkdtempSync(join(tmpdir(), 'inkove-')), 'Taped.pdf');
writeFileSync(path, pdf); await c.click('Cancel').catch(() => c.js(`document.querySelector('dialog[open] [aria-label="Close"]')?.click()`)); await c.click('Close pages').catch(() => {}); await sleep(200);

/* ---------- a link in handwriting wins from typing ---------- */
await c.js(`(() => { const p = doc.pages[0].id, I = doc.ink(p)[0].constructor; doc.addPage(); doc.change([], [new I({ id: crypto.randomUUID(), page: p, order: 500, pen: 'ball', color: '#1f1f1f', size: 3, pts: new Float32Array([400, 500, 3, 460, 502, 3, 520, 500, 3]), link: '#/notebook/' + doc.id + '/' + doc.pages[1].id })]); })()`); await sleep(300); await still();
await tap(460, 500); await sleep(700);
t.ok('a tap on it follows the link, and does not type', !await typing() && await boxes() === 2 && await c.js('surface.position().page === doc.pages[1].id'), await c.js('JSON.stringify(surface.position())'));

/* ---------- its page goes to a new notebook ---------- */
const page = await c.js('doc.pages[0].id');
await c.click('Pages'); await sleep(200); await c.click('Actions for page 1'); await c.click('Copy or move to a notebook…'); await c.click('Move to…'); await c.until(`document.querySelector('dialog[open] .picker button')`);
await c.click('New notebook…'); await c.until(`[...document.querySelectorAll('dialog[open]')].at(-1).querySelector('input[type=text], input:not([type])')`, 'the name'); await c.type('Moved'); await c.click('Create');
await c.until(`document.querySelector('.toast')?.textContent.includes('moved to')`, 'the message'); await sleep(200);
const left = await c.js('doc.pages.length + ":" + doc.typed(doc.pages[0].id).length'); await c.click('Open'); await c.until(`doc.id !== '${book}' && document.querySelector('.surface .text-box')`, 'the text there', 6000); await still();
t.ok('a page takes its text along to another notebook', left === '1:0' && await c.js(`doc.pages[0].id === '${page}'`) && await boxes() === 2 && await seen(...area) === 0 && await seen(100, 290, 260, 330) > 60, `${left} ${await boxes()}`);
await c.shot('tape-4-moved.png');

/* ---------- the PDF, read again ---------- */
await c.js(`location.hash = '#/'`); await sleep(500);
await c.pick('Import', [path]); await c.until(`window.doc && doc.id !== '${book}' && doc.pages[0].slide && document.querySelector('.surface')`, 'the exported file', 15000); await still(); await sleep(500); await c.shot('tape-5-pdf.png');
const f = await c.js('doc.pages[0].w / 794');
t.ok('the PDF hides it too', await seen(...area.map(a => a * f)) === 0 && await seen(...[100, 290, 260, 330].map(a => a * f)) > 60, `${await seen(...area.map(a => a * f))} ${await seen(...[100, 290, 260, 330].map(a => a * f))} ${f}`);
const bad = t.done(c.errors); await c.close(); process.exit(bad ? 1 : 0);
