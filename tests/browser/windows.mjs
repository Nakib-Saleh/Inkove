// Windows on typed pages: pages of a notebook that are shown live in the text, written in there, and stay the same page.
import { checks, open, sleep } from './chrome.mjs';
const url = process.argv[2], c = await open(url), t = checks('windows');
const fail = async e => { console.log(e.stack); await c.shot('windows-failed.png'); t.done(c.errors); await c.close(); process.exit(1); };
process.on('uncaughtException', fail); process.on('unhandledRejection', fail);
const WIN = `(() => { const a = layer.areas.find(a => a.win); return a && a.win; })()`;
const wins = () => c.js(`layer.areas.filter(a => a.win).length`);
/** How many strokes are on the page in the first window, and how many are stored. */
const inks = () => c.js(`${WIN}?.strokes.length ?? -1`);
const stored = page => c.js(`new Promise(r => { const o = indexedDB.open('interleaf'); o.onsuccess = () => { const q = o.result.transaction('strokes').objectStore('strokes').getAll(); q.onsuccess = () => { r(q.result.filter(s => s.page === '${page}').length); o.result.close(); }; }; })`);
const paper = (n = 0) => c.js(`(() => { const r = document.querySelectorAll('.window-paper')[${n}].getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; })()`);
/** Dark pixels in a part of a window, in CSS pixels from its corner. */
const dark = (x0, y0, x1, y1, n = 0) => c.js(`(() => { let k = 0; for (const v of document.querySelectorAll('.window-paper')[${n}].querySelectorAll('canvas')) { const p = v.closest('.window-paper').getBoundingClientRect(), r = v.getBoundingClientRect(), z = v.width / r.width, a = Math.max(${x0}, r.left - p.left), b = Math.max(${y0}, r.top - p.top), e = Math.min(${x1}, r.right - p.left), f = Math.min(${y1}, r.bottom - p.top); if (e <= a || f <= b) continue; const d = v.getContext('2d').getImageData((a - r.left + p.left) * z, (b - r.top + p.top) * z, (e - a) * z, (f - b) * z).data; for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] < 330) k++; } return k; })()`);
const drawn = () => c.until(`(() => { const w = ${WIN}; return w && w.open && w.tiles.every(t => !t.near || (t.canvas && !t.stale)); })()`, 'the window to be drawn');
const wave = (x, y, w = 160) => u => [x + w * u, y + 9 * Math.sin(u * 30)];
const pen = async label => { if (await c.js(`${c.byLabel(label)}?.getAttribute('aria-pressed') !== 'true'`)) await c.click(label); };
const slash = async words => { await c.type('/'); await sleep(60); await c.type(words); await sleep(60); await c.key('Enter'); };

/* ---------- a new handwriting page ---------- */
await c.click('New page'); await c.until('window.page && window.layer && document.querySelector(".typed")', 'a page');
const typed = await c.js('location.hash'); await c.type('Physics'); await c.key('Enter'); await c.type('Force and motion'); await c.key('Enter');
await slash('handwriting page'); await c.until(WIN, 'a window', 8000); await drawn();
t.ok('"Handwriting page" shows a new page, ready to write', await wins() === 1 && await c.js(`!!document.querySelector('.pen-bar')`));
await c.shot('windows-new.png');
const made = await c.js(`({ page: ${WIN}.page.id, book: ${WIN}.doc.id, name: document.querySelector('.window-name').textContent })`);
t.ok('the page has a notebook of its own now, with its name', made.name === 'Physics · 1', made.name);
t.ok('which is inside the page in the sidebar', await c.js(`document.querySelector('.tree').textContent.split('Physics').length`) >= 2, await c.js(`document.querySelector('.tree').textContent`));
let p = await paper();
const at = (x, y) => [p.x + x, p.y + y];
await c.draw(wave(...at(100, 100)), 200); await sleep(150);
t.ok('writing in it goes to the notebook page', await inks() === 1 && await c.js(`page.view.state.doc.textContent`) === 'Force and motion', await inks());
t.ok('and shows', await dark(95, 85, 265, 115) > 150, await dark(95, 85, 265, 115));
await sleep(300); t.ok('and is saved', await stored(made.page) === 1, await stored(made.page));
t.ok('nothing of it is in the text', !(await c.js(`JSON.stringify(page.view.state.doc.toJSON())`)).includes('pts'));
// Ends outside: it still belongs to the window
await c.draw(c.line(p.x + 300, p.y + 200, p.x + 300, p.y - 30), 200); await sleep(200);
t.ok('a stroke that ends outside belongs to the window it began in', await inks() === 2 && await c.js(`!layer.areas.some(a => !a.win && a.strokes.length)`));
await c.shot('windows-written.png');
/* ---------- undo in order ---------- */
await c.draw(wave(p.x + 200, p.y - 45, 120), 160); await sleep(200);
const other = () => c.js(`layer.areas.filter(a => !a.win).reduce((n, a) => n + a.strokes.length, 0)`);
t.ok('writing beside it goes to the page', await inks() === 2 && await other() === 1, `${await inks()} ${await other()}`);
await c.click('Undo'); await sleep(80); const u1 = [await inks(), await other()]; await c.click('Undo'); await sleep(80); const u2 = [await inks(), await other()]; await c.click('Undo'); await sleep(80); const u3 = [await inks(), await other()];
t.ok('undo goes back in the order things were done', u1.join() === '2,0' && u2.join() === '1,0' && u3.join() === '0,0', [u1, u2, u3].join(' | '));
await c.click('Redo'); await c.click('Redo'); await c.click('Redo'); await sleep(150);
t.ok('and redo forward', await inks() === 2 && await other() === 1, `${await inks()} ${await other()}`);
await sleep(400); t.ok('what is stored follows', await stored(made.page) === 2, await stored(made.page));

const failed = t.done(c.errors); await c.close(); process.exit(failed ? 1 : 0);
