// Slides: adding them, writing on them, room for notes, blank pages between them and passwords.
import { checks, kept, open, sleep } from './chrome.mjs';
import { deck } from './deck.mjs';
const c = await open(process.argv[2]), t = checks('pdf');
const seen = text => c.js(`document.body.innerText.includes(${JSON.stringify(text)})`);
const ready = () => c.until(`(() => { const on = surface.shown(); return on.length && on.every(v => v.canvas && v.drawn === v.version && Math.abs(v.res - surface.targetRes(v)) < 1e-6); })()`, 'the slides to be drawn', 12000);
// The colour of a page, in page units, as it is on the page's canvas.
const color = (page, x, y) => c.js(`(() => { const v = surface.views[${page}], d = v.canvas.getContext('2d').getImageData(Math.round(${x} * v.res), Math.round(${y} * v.res), 1, 1).data; return [d[0], d[1], d[2]].join(); })()`);
const count = store => c.js(`new Promise(r => { const q = indexedDB.open('interleaf'); q.onsuccess = () => { const x = q.result.transaction('${store}').objectStore('${store}').count(); x.onsuccess = () => { q.result.close(); r(x.result); }; }; })`);
const at = (page, x, y) => c.js(`(() => { const v = surface.views[${page}], { tx, ty } = surface.view; return [tx + v.x + ${x} * surface.S + surface.left, ty + v.y + ${y} * surface.S + surface.topEdge]; })()`);

const file = await deck('Work and energy.pdf', 3, { odd: true });
await c.pick('Import', [file]);
await c.until('window.doc', 'the new notebook', 15000); await ready();
t.ok('a PDF becomes a notebook with its name', await c.js(`document.querySelector('.name').value`) === 'Work and energy');
t.ok('it has every page', await c.js('doc.pages.length') === 6);
t.ok('turned and cropped pages have the right shape', await c.js(`JSON.stringify(doc.pages.slice(3).map(p => Math.round(p.w / p.h * 100)))`) === '[178,178,71]', await c.js(`JSON.stringify(doc.pages.slice(3).map(p => p.w / p.h))`));
t.ok('the slide is shown', await color(0, 830, 420) === '33,117,201', await color(0, 830, 420));

// Ink on top of the slide, and the slide unharmed after erasing it
const [x0, y0] = await at(0, 780, 400), [x1, y1] = await at(0, 880, 400);
await c.click('Ballpoint'); await c.draw(c.line(x0, y0, x1, y1), 160); await c.until('doc.ink(doc.pages[0].id).length === 1 && surface.views[0].drawn === surface.views[0].version', 'the stroke'); await sleep(120);
// Read in the middle of the line: at its edge, the colour depends on how fast it was written.
t.ok('ink goes on top of the slide', await color(0, 830, 399.5) !== '33,117,201', await color(0, 830, 399.5));
await c.click('Eraser'); await c.draw(c.line(x0 + 30, y0 - 20, x0 + 30, y0 + 20), 120); await sleep(120);
t.ok('erasing brings the slide back', await color(0, 830, 400) === '33,117,201' && await c.js('doc.ink(doc.pages[0].id).length') === 0, await color(0, 830, 400));
await c.click('Undo'); await sleep(80); t.ok('undo brings the ink back', await c.js('doc.ink(doc.pages[0].id).length') === 1);
// From just above the title's foot (it stands on y = 90) down through the highlight: right at the foot, whether a row of letter
// pixels is in or out depends on how big the page is drawn.
const darkness = () => c.js(`(() => { const v = surface.views[0], r = v.res, d = v.canvas.getContext('2d').getImageData(60 * r, 84 * r, 200 * r, 40 * r).data; let dark = 0; for (let i = 0; i < d.length; i += 4) if (d[i] < 60 && d[i + 2] < 60) dark++; return { dark, r, S: surface.S, w: v.page.w, h: v.page.h }; })()`), darkBefore = await darkness();
await c.click('Highlighter'); const [hx, hy] = await at(0, 70, 116); await c.draw(c.line(hx, hy, hx + 200, hy), 160); await sleep(120);
{ const seen = await c.js(`(() => { const v = surface.views[0], r = v.res, d = v.canvas.getContext('2d').getImageData(60 * r, 84 * r, 200 * r, 40 * r).data; let dark = 0, yellow = 0; for (let i = 0; i < d.length; i += 4) { if (d[i] < 60 && d[i + 2] < 60) dark++; if (d[i] > 240 && d[i + 2] < 130) yellow++; } return { dark, yellow }; })()`);
  t.ok('highlighting keeps the text readable', seen.dark > 200 && seen.dark >= darkBefore.dark * 0.9 && seen.yellow > 200, JSON.stringify({ ...seen, before: darkBefore })); }

// Zoomed in, the slide is drawn again and not just enlarged
const [zx, zy] = await at(0, 90, 200);
await c.js(`surface.view = surface.zoomed(surface.view, surface.view.s * 4, ${zx} - surface.left, ${zy} - surface.topEdge); surface.apply(); surface.rest()`);
await c.until('surface.detail && !surface.detailDue', 'the sharp picture', 9000);
t.ok('text is sharp when zoomed in', await c.js(`(() => { const { canvas } = surface.detail, w = canvas.width, d = canvas.getContext('2d').getImageData(0, 0, w, canvas.height).data; let dark = 0, between = 0; for (let i = 0; i < d.length; i += 4) { if (d[i] < 40) dark++; else if (d[i] < 215 && Math.abs(d[i] - d[i + 1]) < 12 && Math.abs(d[i] - d[i + 2]) < 12) between++; } return dark > 3000 && between < dark * 0.35; })()`));
await c.click('Eraser'); await c.draw(c.line(600, 300, 640, 320), 100); await sleep(100); await ready();
await c.js('surface.fit()'); await sleep(500); await ready();

// Room for notes
await c.click('Paper'); await c.click('Beside'); await sleep(200);
t.ok('every slide gets room beside it', await c.js(`doc.pages.every(p => Math.abs(p.w - p.slide.w * 1.5) < 1 && p.h === p.slide.h)`)); await ready();
t.ok('the slide stays where it was', await color(0, 830, 420) === '33,117,201' && await color(0, 1300, 430) === '255,255,255', `${await color(0, 830, 420)} ${await color(0, 1300, 430)}`);
await c.key('Escape');
await c.click('Ballpoint'); const [nx, ny] = await at(0, 1100, 200); await c.draw(c.line(nx, ny, nx + 90, ny + 10), 160); await sleep(100);
await c.click('Paper'); await c.click('None'); await sleep(250);
t.ok('taking the room away says that notes there are kept', await seen('is hidden, not deleted'));
await c.key('Escape'); await c.click('Undo'); await sleep(250); await ready();
t.ok('and undo brings the room and the notes back', await c.js(`doc.pages[0].w === 1440 && doc.ink(doc.pages[0].id).length === 3`), await c.js('doc.pages[0].w + " " + doc.ink(doc.pages[0].id).length'));

// Blank pages, and slides used twice
await c.click('Paper'); await c.click('Add a blank page after this one'); await sleep(400); await ready();
t.ok('a blank page can go between slides', await c.js(`doc.pages.length === 7 && !doc.pages[1].slide && doc.pages[1].w === doc.pages[0].w && doc.pages[2].slide.page === 2`));
await c.js('doc.duplicatePage(doc.pages[0].id)'); await sleep(300);
t.ok('a slide can be duplicated with its ink', await c.js('doc.pages[1].slide.page === 1 && doc.ink(doc.pages[1].id).length === 3'));

// The same file again, a locked one, and something that is no PDF
await c.pick('Import', [file]); await c.until('doc.pages.length === 6', 'the second copy', 9000);
t.ok('the same PDF is stored only once', (await kept(c)).length === 1 && await count('items') === 2, JSON.stringify(await kept(c)));
await c.pick('Import', [await deck('Locked.pdf', 2, { password: 'open sesame' })]);
await c.until(`document.querySelector('dialog input[type=password]')`, 'the password question', 9000);
await c.type('wrong'); await c.click('Open'); await c.until(`document.body.innerText.includes('That password did not work')`, 'a second try', 9000);
await c.type('open sesame'); await c.click('Open'); await c.until(`document.querySelector('.name')?.value === 'Locked'`, 'the locked PDF', 9000); await ready();
t.ok('a PDF with a password opens', await color(0, 830, 420) === '33,117,201');
await c.pick('Import', [new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1')]); await sleep(300);
t.ok('other files are refused with a reason', await seen('You can add PDFs, .md files'));

// Deleting for good
const keep = (await kept(c)).length;
await c.js(`location.hash = '#/'`); await c.until(`document.querySelector('.shelf-grid li:not(.is-folder)')`); await sleep(700); await c.shot('36-library.png');
for (let i = 0; i < 2; i++) { await c.click('Actions for Work and energy'); await c.click('Move to trash'); await sleep(150); }
await c.js(`location.hash = '#/trash'`); await sleep(200);
await c.click('Delete Work and energy forever'); await c.click('Delete forever'); await sleep(400);
t.ok('a PDF stays while another notebook uses it', keep === 2 && (await kept(c)).length === 2, JSON.stringify(await kept(c)));
await c.click('Delete Work and energy forever'); await c.click('Delete forever'); await sleep(400);
t.ok('and goes when the last one is deleted, with its contents', (await kept(c)).length === 1, JSON.stringify(await kept(c)));
const failed = t.done(c.errors); await c.close(); process.exit(failed ? 1 : 0);
