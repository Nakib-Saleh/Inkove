// Typed text on notebook pages, everywhere else it matters: moving it, with ink too, copies, zoom, dark and
// growing pages, small pictures of pages, the PDF, finding it, links, read mode, and opening it again.
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checks, open, sleep } from './chrome.mjs';
const c = await open(process.argv[2], { width: 820, height: 1180 }), t = checks('typing-shown');
process.on('uncaughtException', async e => { console.log(e.stack ?? e.message); await c.shot('typing-shown-error.png').catch(() => {}); t.done(c.errors); process.exit(1); });
const still = () => c.until('!surface.motion && !surface.job && !surface.loose && !surface.detailDue && surface.view.s === surface.S && surface.shown().every(v => v.strips.some(s => s.canvas))', 'everything to settle', 9000);
const at = (x, y, page = 0) => c.js(`(() => { const r = surface.views[${page}].el.getBoundingClientRect(), s = surface.view.s; return [r.left + ${x} * s, r.top + ${y} * s]; })()`);
const press = async (x, y, page) => { const p = await at(x, y, page); await c.mouse('mousePressed', ...p); await sleep(20); await c.mouse('mouseReleased', ...p); await sleep(80); };
const typing = () => c.js(`!!document.querySelector('.text-box.now')`);
const boxes = (page = 0) => c.js(`doc.typed(doc.pages[${page}].id).map(i => ({ text: i.rec.typed.text, x: i.rec.pts[0], y: i.rec.pts[1], w: i.rec.pts[3] - i.rec.pts[0], h: i.rec.pts[4] - i.rec.pts[1] }))`);
const keys = async text => { for (const ch of text) await c.send('Input.dispatchKeyEvent', { type: 'char', text: ch }); await sleep(40); };
const undo = async () => { await c.key('z', 2); await sleep(100); };
const near = (a, b, by = 1.5) => Math.abs(a - b) <= by;
const pull = async (from, dx, dy) => { const [x, y] = from; await c.mouse('mousePressed', x, y); for (let i = 1; i <= 8; i++) { await c.mouse('mouseMoved', x + dx * i / 8, y + dy * i / 8); await sleep(12); } await c.mouse('mouseReleased', x + dx, y + dy); await sleep(120); };
const loop = async (x, y, w, h) => { const [x0, y0] = await at(x, y), [x1, y1] = await at(x + w, y + h); await c.draw(u => [x0 + (x1 - x0) * (0.5 - 0.5 * Math.cos(u * 6.3)), y0 + (y1 - y0) * (0.5 + 0.5 * Math.sin(u * 6.3))], 300); await sleep(150); };
/** How many dark or light dots a canvas has. */
const marks = (sel, light = false) => c.js(`(() => { const cv = ${sel}; if (!cv?.width) return -1; const k = document.createElement('canvas'); k.width = cv.width; k.height = cv.height; const x = k.getContext('2d'); x.drawImage(cv, 0, 0); const d = x.getImageData(0, 0, k.width, k.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 100 && (${light} ? d[i] > 180 && d[i + 1] > 180 : d[i] < 110 && d[i + 1] < 110)) n++; return n; })()`);

await c.click('New page').catch(() => {}); await c.js(`location.hash = '#/'`); await sleep(300);
await c.click('New notebook');
await c.until('window.surface && doc.ink(doc.pages[0].id)', 'the notebook'); await still();
const book = await c.js('doc.id');
await c.js(`doc.setPaper([doc.pages[0].id], { pattern: 'blank', color: 'white' })`); await sleep(200);

/* ---------- moving, width, copies ---------- */
// The first click also loads the code: what is typed meanwhile must not be lost.
await press(100, 150); await keys('## '); await c.type('Entropy'); await c.key('Enter'); await c.type('The formula '); await keys('$S = k \\ln W$'); await c.type(' was on the stone of Boltzmann, and these are enough words to need more than one line on this page.');
// Waits for the last words, rather than a set time: with other tests running, the typing code can take a while to load.
await c.until(`doc.typed(doc.pages[0].id).some(i => i.rec.typed.text.includes('on this page.'))`, 'the typed text in the notebook', 8000); await sleep(200);
let [b] = await boxes(); const first = b;
await pull(await c.center('.grip'), 60, 90); [b] = await boxes(); const s = await c.js('surface.view.s');
t.ok('the handle moves the text', near(b.x, first.x + 60 / s) && near(b.y, first.y + 90 / s) && await typing(), JSON.stringify([first, b]));
await pull(await c.center('.box-edge'), -240, 0); const wide = b.w, [narrow] = await boxes();
t.ok('its edge changes the width, and the words go to the next line', near(narrow.w, b.w - 240 / s, 2) && narrow.h > b.h + 20, JSON.stringify([b, narrow]));
await c.shot('shown-1-narrow.png');
await undo(); [b] = await boxes(); t.ok('undo takes back the width first', near(b.w, wide, 2) && b.text.includes('Boltzmann'), JSON.stringify(b));
await undo(); [b] = await boxes(); t.ok('then the move', near(b.x, first.x) && near(b.y, first.y) && b.text.includes('Boltzmann'), JSON.stringify(b)); while (await c.js('doc.canUndo')) await undo();
t.ok('all of it can be undone', (await boxes()).length === 0); while (await c.js('doc.canRedo')) { await c.key('y', 2); await sleep(60); }
[b] = await boxes(); t.ok('and done again', near(b.w, narrow.w, 2) && near(b.x, narrow.x) && near(b.y, narrow.y), JSON.stringify([b, narrow]));
await press(b.x + 30, b.y + 12); await c.click('Duplicate'); await c.key('Escape'); let all = await boxes();
t.ok('a copy goes below it', all.length === 2 && all[1].y >= all[0].y + all[0].h && all[1].text === all[0].text, JSON.stringify(all));
await press(all[1].x + 30, all[1].y + 12); await c.click('Delete'); t.ok('and can be deleted', (await boxes()).length === 1 && !await typing());
await undo(); t.ok('which can be undone', (await boxes()).length === 2); await c.key('y', 2);

/* ---------- with ink ---------- */
const [ax, ay] = await at(b.x + 40, b.y + b.h + 30);
await c.draw(c.line(ax, ay, ax + 120, ay + 30), 160); await sleep(80);
await c.click('Select with lasso'); await loop(b.x - 40, b.y - 60, b.w + 90, b.h + 160);
t.ok('the lasso takes text and ink together', await c.js('surface.selected?.inks.length') === 2, await c.js('surface.selected?.inks.length'));
await c.shot('shown-2-lasso.png');
const ink0 = await c.js('[...doc.ink(doc.pages[0].id)[0].rec.pts.slice(0, 2)]');
const [gx, gy] = await at(b.x + 60, b.y + 20);
await c.draw(c.line(gx, gy, gx + 50, gy + 70), 200); await sleep(200);
const [m] = await boxes(), ink1 = await c.js('[...doc.ink(doc.pages[0].id)[0].rec.pts.slice(0, 2)]');
t.ok('and moves them as one', near(m.x - b.x, 50 / s, 2) && near(m.y - b.y, 70 / s, 2) && near(ink1[0] - ink0[0], m.x - b.x) && near(ink1[1] - ink0[1], m.y - b.y), JSON.stringify([b, m, ink0, ink1]));
await c.key('c', 2); await c.key('Escape');
await c.click('Undo'); [b] = await boxes(); t.ok('in one step to undo', near(b.y + 70 / s, m.y, 2) && near((await c.js('doc.ink(doc.pages[0].id)[0].rec.pts[1]')), ink0[1])); await c.click('Redo');
await c.js('doc.addPage(); surface.goTo(1)'); await sleep(700); await still();
await c.click('Paste'); await sleep(300);
t.ok('copies of both can be pasted on another page', (await boxes(1)).length === 1 && await c.js('doc.ink(doc.pages[1].id).length') === 1, JSON.stringify([await boxes(1), await c.js('doc.ink(doc.pages[1].id).length')]));
await c.key('Escape'); await c.click('Ballpoint');

/* ---------- a dark page, sharp when zoomed ---------- */
await c.js(`doc.setPaper([doc.pages[1].id], { pattern: 'grid', color: 'dark' })`); await sleep(300);
t.ok('on dark paper the text is light', await c.js(`(() => { const e = surface.views[1].el.querySelector('.text-box p, .text-box h2'); return e && getComputedStyle(e).color.match(/\\d+/g).map(Number)[0] > 200; })()`));
await c.shot('shown-3-dark.png');
await c.js('surface.goTo(0)'); await sleep(600); await still();
const [zx, zy] = await at(m.x + 60, m.y + 20);
const lines = () => c.js(`Math.round(surface.views[0].el.querySelector('.text-box').offsetHeight)`), tall = await lines();
await c.fingers([u => [zx - 40 - 60 * u, zy], u => [zx + 40 + 60 * u, zy]], 300); await sleep(700); await still();
t.ok('zooming scales the text with the page, with the same lines', await lines() === tall && await c.js(`(() => { const e = surface.views[0].el.querySelector('.text-box'); return Math.abs(e.getBoundingClientRect().width / e.offsetWidth - surface.view.s) < 0.02; })()`) && await c.js('surface.view.s') > s * 1.5, await c.js('surface.view.s'));
await c.shot('shown-4-zoomed.png');
await c.js('surface.fit()'); await sleep(500); await still();

/* ---------- small pictures of pages ---------- */
await c.click('Pages'); await sleep(900);
t.ok('the overview shows the text', await marks(`document.querySelectorAll('.sheet-button canvas')[0]`) > 20 && await marks(`document.querySelectorAll('.sheet-button canvas')[1]`, true) > 40, `${await marks(`document.querySelectorAll('.sheet-button canvas')[0]`)} ${await marks(`document.querySelectorAll('.sheet-button canvas')[1]`, true)}`);
await c.shot('shown-5-pages.png');

/* ---------- a page that grows ---------- */
await c.js(`document.querySelector('[aria-label="Close"], [aria-label="Close pages"]')?.click()`); await c.js(`if (document.querySelector('.overview')) document.querySelector('[aria-label="Pages"]').click()`); await sleep(200);
await c.js(`doc.setGrows ? doc.setGrows(doc.pages[0].id, true) : doc.setPages(doc.pages.map((p, i) => i ? p : { ...p, grows: true }))`); await sleep(200);
const h0 = await c.js('doc.pages[0].h');
await press(120, h0 - 160); await c.type('near the end'); for (let i = 0; i < 6; i++) { await c.key('Enter'); await c.type(`line ${i}`); } await sleep(700);
t.ok('text near its end makes a growing page longer', await c.js('doc.pages[0].h') > h0 && await typing(), `${h0} ${await c.js('doc.pages[0].h')}`);
await c.key('Escape'); await sleep(100); await undo(); t.ok('and undo makes it short again', await c.js('doc.pages[0].h') === h0 && (await boxes()).length === 1, await c.js('doc.pages[0].h')); await c.key('y', 2);

/* ---------- the PDF ---------- */
await c.js(`HTMLAnchorElement.prototype.click = function () { window.savedName = this.download; window.savedFile = fetch(this.href).then(r => r.arrayBuffer()); }; navigator.canShare = () => false;`);
await c.click('Pages'); await c.click('Export as PDF');
await c.until(`[...document.querySelectorAll('dialog button')].some(b => /^Save \\(/.test(b.textContent))`, 'the finished PDF', 20000);
await c.js(`[...document.querySelectorAll('dialog button')].find(b => /^Save \\(/.test(b.textContent)).click()`); await sleep(200);
const pdf = Buffer.from(await c.js(`savedFile.then(b => { const u = new Uint8Array(b); let s = ''; for (let i = 0; i < u.length; i += 9000) s += String.fromCharCode(...u.subarray(i, i + 9000)); return btoa(s); })`), 'base64'), path = join(mkdtempSync(join(tmpdir(), 'inkove-typed-')), 'Typed.pdf');
writeFileSync(path, pdf); console.log(`  the PDF is ${Math.round(pdf.length / 1024)} KB`);
await c.js(`document.querySelector('dialog[open] [aria-label="Close"]')?.click()`); await sleep(150);

/* ---------- finding it ---------- */
await c.js(`location.hash = '#/'`); await c.until(`!document.querySelector('.surface')`, 'the library'); await sleep(600);
t.ok('the cover shows the text', await marks(`document.querySelector('main canvas, .shelf canvas, .card canvas')`) > 20, await marks(`document.querySelector('main canvas, .shelf canvas, .card canvas')`));
await c.shot('shown-6-library.png');
await c.key('k', 2); await sleep(200);
if (!await c.js(`!!document.querySelector('dialog.search')`)) await c.click('Search');
await c.until(`document.querySelector('dialog.search input')`, 'the search'); await c.type('stone of boltz'); await sleep(500);
await c.shot('shown-7-search.png');
t.ok('the library finds a notebook by its typed text', await c.js(`document.querySelector('dialog.search')?.textContent.includes('of Boltzmann') ?? false`), await c.js(`document.querySelector('dialog.search')?.textContent`));
await c.key('Enter'); await c.until(`window.doc?.id === '${book}' && document.querySelector('.surface .text-box')`, 'the notebook again'); await sleep(900);
t.ok('and opens it with the words marked', await c.js(`!!document.querySelector('.findbar') && /of/.test(document.querySelector('.findbar [role=status]').textContent)`), await c.js(`document.querySelector('.findbar')?.textContent`));
await c.shot('shown-8-found.png');
await c.click('Close find');

/* ---------- a link in the text ---------- */
await c.js(`import.meta`).catch(() => {});
await press(100, 900); await c.type('see '); await keys('[['); await sleep(200); await c.shot('shown-9-picker.png');
t.ok('[[ opens the list of things to link to', await c.js(`!!document.querySelector('[aria-label="Link to"]')`));
await c.key('ArrowDown'); await c.key('ArrowUp'); await c.key('Enter'); await sleep(200); const linked = await c.js(`document.querySelector('.text-box.now .ref')?.textContent`);
t.ok('and puts a link in the text', !!linked, linked);
await c.key('Escape'); await sleep(700);
t.ok('which stays when nobody types there', await c.js(`document.querySelector('.surface .text-box .ref')?.textContent`) === linked);
await c.shot('shown-10-link.png');
const [lx, ly] = await c.center('.surface .text-box .ref'); await c.touchAt('touchStart', [lx, ly]); await sleep(40); await c.touchAt('touchEnd'); await sleep(900);
const to = await c.js('location.hash'); t.ok('a tap follows it', !to.includes(book), to);
await c.until(`document.querySelector('.linked')`, 'Linked from', 8000); await c.shot('shown-11-linked.png');
t.ok('the page there says where the link is', await c.js(`document.querySelector('.linked a').getAttribute('href')`) === `#/notebook/${book}/${await c.js('doc.pages[0].id')}`, await c.js(`document.querySelector('.linked')?.textContent`));
{ const [x, y] = await c.center('.linked a'); await c.mouse('mousePressed', x, y); await c.mouse('mouseReleased', x, y); } await c.until(`window.doc?.id === '${book}' && document.querySelector('.surface .text-box')`, 'the notebook from there'); await still(); await sleep(300);

/* ---------- read mode, and opening it again ---------- */
const was = JSON.stringify((await boxes()).map(x => [x.text, Math.round(x.x), Math.round(x.y), Math.round(x.w)]));
await c.js('surface.goTo(0)'); await sleep(400); await c.js(`document.querySelector('[aria-label^="Read"]').click()`); await sleep(200); const n = (await boxes()).length;
await press(400, 640); const p = await at(400, 660); await sleep(1000); for (let i = 0; i < 2; i++) { await c.touchAt('touchStart', p); await sleep(40); await c.touchAt('touchEnd'); await sleep(70); } await sleep(150);
t.ok('in read mode nothing is typed, not even with a double tap', !await typing() && (await boxes()).length === n);
await c.js('location.reload()'); await sleep(500); await c.until(`window.doc?.id === '${book}' && document.querySelector('.surface .text-box')`, 'the notebook after opening it again', 12000);
t.ok('it is all there after opening it again', JSON.stringify((await boxes()).map(x => [x.text, Math.round(x.x), Math.round(x.y), Math.round(x.w)])) === was, JSON.stringify([was, await boxes()]));

/* ---------- the PDF, read again ---------- */
await c.js(`location.hash = '#/'`); await sleep(400);
await c.pick('Import', [path]); await c.until(`document.querySelector('.name')?.value === 'Typed'`, 'the exported file', 15000); await still(); await sleep(500);
t.ok('the PDF shows the text', await marks('surface.views[0].canvas') > 3000, await marks('surface.views[0].canvas')); await c.shot('shown-12-pdf.png');
await c.key('f', 2); await sleep(200); await c.type('stone of Boltzmann'); await c.until(`/^1 of/.test(document.querySelector('.findbar [role=status]')?.textContent)`, 'the words in the PDF', 8000).then(() => t.ok('and its words can be searched for', true), async () => t.ok('and its words can be searched for', false, await c.js(`document.querySelector('.findbar')?.textContent`)));
await sleep(500); await c.shot('shown-13-pdf-found.png');
const bad = t.done(c.errors); await c.close(); process.exit(bad ? 1 : 0);
