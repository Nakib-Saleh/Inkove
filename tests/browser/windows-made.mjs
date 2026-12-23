// Making and changing windows: a sketch that becomes a notebook page, choosing a page and a part, copies, and pages that are gone.
import { deck } from './deck.mjs';
import { checks, open, sleep } from './chrome.mjs';
const url = process.argv[2], c = await open(url), t = checks('windows-made');
const fail = async e => { console.log(e.stack); await c.shot('windows-made-failed.png'); t.done(c.errors); await c.close(); process.exit(1); };
process.on('uncaughtException', fail); process.on('unhandledRejection', fail);
const all = 'window.layer?.areas?.filter(a => a.win).map(a => a.win)', WIN = `${all}?.[0]`;
const wins = () => c.js(`document.querySelectorAll('.typed .window').length`);
const drawn = () => c.until(`(() => { const w = ${all}; return w?.length && w.every(w => w.open && w.tiles.every(t => !t.near || (t.canvas && !t.stale && !t.soft))); })()`, 'the windows to be drawn', 10000);
const wave = (x, y, w = 160) => u => [x + w * u, y + 9 * Math.sin(u * 30)];
const pen = async label => { if (await c.js(`${c.byLabel(label)}?.getAttribute('aria-pressed') !== 'true'`)) await c.click(label); };
const slash = async (words, before = '') => { await c.js(`(() => { layer.clearSelection(); layer.allowTyping(); page.end(); })()`); if (before) { await c.type(before); await c.key('Enter'); } await c.type('/'); await sleep(60); await c.type(words); await sleep(80); await c.key('Enter'); await sleep(80); };
const rect = sel => c.js(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; })()`);
/** Where dark ink is on the screen, from every canvas in the text. */
const inkBox = () => c.js(`(() => { let b = null; for (const v of document.querySelectorAll('.ink-layer canvas, .window canvas')) { const r = v.getBoundingClientRect(), z = v.width / r.width, d = v.getContext('2d').getImageData(0, 0, v.width, v.height).data; for (let y = 0; y < v.height; y += 2) for (let x = 0; x < v.width; x++) { const i = (y * v.width + x) * 4; if (d[i + 3] > 200 && d[i] + d[i + 1] + d[i + 2] < 200) { const X = r.left + x / z, Y = r.top + y / z; b = b ? [Math.min(b[0], X), Math.min(b[1], Y), Math.max(b[2], X), Math.max(b[3], Y)] : [X, Y, X, Y]; } } } return b && b.map(Math.round); })()`);
const close = (a, b, d = 2) => !!a && !!b && a.every((v, i) => Math.abs(v - b[i]) <= d);
const menu = async (n = 0) => { await c.js(`document.querySelectorAll('.window-more')[${n}].scrollIntoView({ block: 'center' })`); await sleep(80); const [x, y] = await c.center(`(document.querySelectorAll('.window-more')[${n}])`); await c.mouse('mousePressed', x, y); await c.mouse('mouseReleased', x, y); await c.until(`document.querySelector('.window-menu')`, 'the menu'); await sleep(60); };

/* ---------- a sketch becomes a notebook page ---------- */
await c.click('New page'); await c.until('window.page && window.layer?.view', 'a page'); await sleep(100);
await c.type('Waves'); await c.key('Enter'); await c.type('Before'); await c.key('Enter');
await slash('handwriting'); await sleep(150);
await c.js(`layer.penIn()`); let b = await rect('.ink-block'); const typed = await c.js('page.id');
await c.draw(wave(b.x + 80, b.y + 40), 200); await c.draw(wave(b.x + 200, b.y + 70, 220), 200); await sleep(300);
const was = await inkBox(); b = await rect('.ink-block'); const below = (await rect('.typed > p:last-child'))?.y;
await c.shot('windows-sketch.png');
await c.click('Select with lasso'); await c.draw(u => [b.x + 160 + 140 * Math.cos(u * 6.4), b.y + 45 + 40 * Math.sin(u * 6.4)], 220); await sleep(150);
await c.click('More actions'); await c.click('Move sketch to a notebook'); await c.until(WIN, 'a window in its place'); await drawn(); await sleep(100);
await c.shot('windows-sketch-moved.png');
t.ok('a sketch that becomes a notebook page stays where it was on the screen', close(await inkBox(), was), `${await inkBox()} / ${was}`);
t.ok('and what is below it too', Math.abs((await rect('.typed > p:last-child'))?.y - below) < 2, `${(await rect('.typed > p:last-child'))?.y} / ${below}`);
const book = await c.js(`${WIN}.doc.id`), first = await c.js(`${WIN}.page.id`);
t.ok('its strokes are in the notebook of the page', await c.js(`${WIN}.strokes.length`) === 2 && await c.js(`document.querySelectorAll('.ink-block').length`) === 0);
await c.click('Undo'); await c.until(`document.querySelector('.ink-block')`, 'the sketch back'); await sleep(400);
t.ok('one undo brings the sketch back, at the same place', await wins() === 0 && close(await inkBox(), was), `${await inkBox()} / ${was}`);
t.ok('and takes the page and its notebook away', !(await c.js(`document.querySelector('.tree').textContent.split('Waves').length > 2 || !!document.querySelector('.tree button.twist')`)));
await c.click('Redo'); await c.until(WIN, 'the window again'); await drawn(); t.ok('redo makes it a page again', await c.js(`${WIN}.strokes.length`) === 2 && close(await inkBox(), was), await inkBox());
await pen('Ballpoint'); const w0 = await rect('.window-paper'); await c.draw(wave(w0.x + 60, w0.y + w0.h - 20, 100), 160); await sleep(200);
t.ok('it can be written in further', await c.js(`${WIN}.strokes.length`) === 3);

/* ---------- a page of a PDF, and a part of it ---------- */
await c.js(`location.hash = '#/'`); await sleep(300);
await c.pick('Import', [await deck('Optics.pdf', 5)]); await c.until(`window.doc?.pages.length > 1 && location.hash.includes('notebook')`, 'the PDF', 15000);
const slides = await c.js('doc.pages.length'), pdf = await c.js('doc.id');
await c.js(`location.hash = '#/page/${typed}'`); await c.until(`window.page?.id === '${typed}' && ${WIN}`, 'the page'); await drawn();
await slash('from a notebook', 'After'); await c.until(`document.querySelector('dialog .picker button')`, 'the list of notebooks'); await sleep(100);
t.ok("the page's own notebook comes first", (await c.js(`document.querySelector('dialog .picker button').textContent`)).includes('in this page'), await c.js(`document.querySelector('dialog .picker').textContent`));
await c.shot('windows-pick-1.png');
await c.js(`[...document.querySelectorAll('dialog .picker button')].find(b => b.textContent.includes('Optics')).click()`); await c.until(`document.querySelectorAll('.page-pick li').length === ${slides}`, 'the pages'); await sleep(900); await c.shot('windows-pick-2.png');
await c.click('Page 2'); await c.until(`document.querySelector('.part-sheet canvas')`, 'the page', 10000); await sleep(100);
let s = await rect('.part-sheet');
await c.draw(c.line(s.x + s.w * .1, s.y + s.h * .1, s.x + s.w * .6, s.y + s.h * .5), 200); await sleep(80); await c.shot('windows-part.png');
await c.click('Show this part'); await c.until(`document.querySelectorAll('.typed .window').length === 2`, 'the second window'); await drawn();
const shown = await c.js(`(() => { const w = ${all}[1]; return { ...w.area, w: w.page.w, h: w.page.h, slide: !!w.page.slide, at: w.doc.pages.indexOf(w.page), book: w.doc.id }; })()`);
t.ok('a part of a PDF page is shown', shown.slide && shown.at === 1 && shown.book === pdf && Math.abs(shown.x0 / shown.w - .1) < .02 && Math.abs(shown.x1 / shown.w - .6) < .02 && Math.abs(shown.y1 / shown.h - .5) < .03, JSON.stringify(shown));
await c.js(`document.querySelectorAll('.window')[1].scrollIntoView({ block: 'center' })`); await sleep(300); await drawn(); await c.shot('windows-slide.png');
await c.js(`layer.penIn()`); await pen('Ballpoint'); let r = await c.js(`(() => { const r = document.querySelectorAll('.window-paper')[1].getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height, k: ${all}[1].k }; })()`);
await c.draw(wave(r.x + r.w / 2, r.y + r.h / 2, 100), 160); await sleep(200);
const place = await c.js(`(() => { const w = ${all}[1], s = w.strokes.at(-1).pts; return [s[0], s[1]]; })()`), want = [shown.x0 + r.w / 2 / r.k, shown.y0 + r.h / 2 / r.k];
t.ok('writing there lands at that place on the page', close(place, want, 3), `${place} / ${want}`);

/* ---------- the menu ---------- */
await menu(1); await c.shot('windows-menu.png'); await c.click('Medium'); await sleep(200); r = await c.js(`(() => { const r = document.querySelectorAll('.window-paper')[1].getBoundingClientRect(), p = document.querySelector('.typed').getBoundingClientRect(); return r.width / p.width; })()`);
t.ok('its size can be changed', Math.abs(r - .65) < .03, r); await c.key('Escape'); await sleep(60);
await menu(1); await c.click('Choose the part to show…'); await c.until(`document.querySelector('.part-sheet canvas') && document.querySelector('.part')`, 'the page with the part'); await c.click('Show the whole page'); await sleep(300);
t.ok('and the part', await c.js(`(() => { const w = ${all}[1]; return w.area.x0 === 0 && w.area.x1 === w.page.w && w.area.y1 === w.page.h && w.win.wide === 65; })()`));
await menu(1); await c.click('Make a copy of the page'); await c.until(`document.querySelectorAll('.typed .window').length === 3`, 'the copy'); await sleep(200);
t.ok('a copy is a page of its own, after the first', await c.js(`(() => { const [, a, b] = ${all}; return a.page.id !== b.page.id && a.doc === b.doc && a.doc.pages.indexOf(b.page) === 2 && a.strokes.length === b.strokes.length && a.doc.pages.length === ${slides} + 1; })()`));
await c.click('Undo'); await sleep(500); t.ok('undo takes the copy away again', await wins() === 2 && await c.js(`${all}[1].doc.pages.length`) === slides, `${await wins()} ${await c.js(`${all}[1].doc.pages.length`)}`);
await menu(1); await c.click('Remove from this page'); await sleep(200); t.ok('removing a window leaves the page in its notebook', await wins() === 1); await c.shot('windows-removed.png');
await c.click('Undo'); await c.until(`${all}?.length === 2`); await drawn();

/* ---------- copied from the overview of the pages ---------- */
await c.js(`location.hash = '#/notebook/${pdf}'`); await c.until(`window.doc?.id === '${pdf}' && document.querySelector('.desk')`, 'the notebook'); await sleep(300);
await c.click('Pages'); await sleep(200); await c.click('Actions for page 3'); await c.send('Browser.grantPermissions', { permissions: ['clipboardReadWrite', 'clipboardSanitizedWrite'] }); await c.click('Copy, to show in a page'); await sleep(200);
await c.click('Actions for page 2'); await c.click('Shown in…'); await c.until(`document.querySelector('dialog .linked a')`, 'where it is shown'); t.ok('"Shown in" lists the page with the window', (await c.js(`document.querySelector('dialog .linked').textContent`)).includes('Waves')); await c.shot('windows-shown-in.png'); await c.click('Done');
await c.click('Actions for page 2'); await c.click('Delete page'); await c.until(`document.querySelector('dialog[open]')`, 'the question'); t.ok('before it is deleted, it says where it is shown', (await c.js(`document.querySelector('dialog[open]').textContent`)).includes('"Waves"'), await c.js(`document.querySelector('dialog[open]').textContent`)); await c.click('Delete'); await sleep(300);
await c.js(`location.hash = '#/page/${typed}'`); await c.until(`window.page?.id === '${typed}' && document.querySelectorAll('.typed .window').length === 2`, 'the page'); await sleep(500);
t.ok('a window whose page is deleted says so', (await c.js(`document.querySelectorAll('.window')[1].textContent`)).includes('was deleted')); await c.js(`document.querySelectorAll('.window')[1].scrollIntoView({ block: 'center' })`); await c.shot('windows-gone.png');
await c.js(`location.hash = '#/notebook/${pdf}'`); await c.until(`window.doc?.id === '${pdf}' && document.querySelector('.desk')`); await sleep(200); await c.click('Undo'); await sleep(300);
await c.js(`location.hash = '#/page/${typed}'`); await c.until(`window.page?.id === '${typed}' && ${all}?.length === 2`, 'both windows again'); await drawn(); t.ok('and comes back when the page does', true);
await c.js(`(() => { layer.allowTyping(); page.end(); })()`); await c.js(`(() => { const d = new DataTransfer(); return navigator.clipboard.readText().then(x => { d.setData('text/plain', x); page.view.dom.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); }); })()`);
await c.until(`${all}?.length === 3`, 'the pasted page'); await drawn(); t.ok('a copied page is pasted as a window', await c.js(`(() => { const w = ${all}[2]; return w.doc.pages.indexOf(w.page); })()`) === 2);

/* ---------- the trash ---------- */
const more = async name => { await c.js(`[...document.querySelectorAll('.tree .more')].find(x => x.getAttribute('aria-label') === 'Actions for ${name}').click()`); await sleep(100); };
await more('Optics'); await c.click('Move to trash'); await c.until(`document.querySelector('dialog[open]')`, 'the question'); t.ok('moving a notebook to the trash says where it is shown', (await c.js(`document.querySelector('dialog[open]').textContent`)).includes('"Waves"')); await c.js(`[...document.querySelectorAll('dialog[open] button')].at(-1).click()`); await sleep(400);
t.ok('its windows say that it is in the trash', (await c.js(`document.querySelectorAll('.window')[1].textContent`)).includes('in the trash')); await c.shot('windows-trash.png');
await c.js(`[...document.querySelectorAll('.toast button')].find(b => b.textContent === 'Undo')?.click()`); await c.until(`${all}?.length === 3`, 'the windows after restoring', 5000); await drawn(); t.ok('and show it again when it is restored', true);

/* ---------- linked from, copies and files ---------- */
await sleep(1200); await more('Optics'); await c.click('Linked from…'); await c.until(`document.querySelector('dialog .linked a')`, 'the links', 5000); t.ok('windows count as links to the notebook', (await c.js(`document.querySelector('dialog .linked').textContent`)).includes('Shows page 2'), await c.js(`document.querySelector('dialog .linked').textContent`)); await c.click('Done');
await more('Waves'); await c.click('Duplicate'); await sleep(900);
const copy = await c.js(`(async () => { const db = await new Promise(ok => { const r = indexedDB.open('interleaf'); r.onsuccess = () => ok(r.result); }), get = s => new Promise(ok => { const r = db.transaction(s).objectStore(s).getAll(); r.onsuccess = () => ok(r.result); }); const items = await get('items'), pages = await get('pages'), docs = await get('docs'); db.close(); const two = items.filter(i => i.kind === 'page' && i.id !== '${typed}')[0], own = items.find(i => i.parent === two?.id && i.kind === 'notebook'), ids = []; const walk = n => { if (n.type === 'page') ids.push(n.attrs.id); n.content?.forEach(walk); }; walk(docs.find(d => d.id === two.id).doc); return { own: own?.id, ids, pages: pages.filter(p => p.notebook === own?.id).map(p => p.id) }; })()`);
t.ok('a copied page has a copy of its notebook, and its window shows that', copy.own && copy.own !== book && copy.pages.length === 1 && copy.ids[0].startsWith(`window:${copy.own}:${copy.pages[0]}:`) && copy.ids[1].startsWith(`window:${pdf}:`), JSON.stringify(copy));
await more('Waves'); await c.click('Export as Markdown'); await c.until(`[...document.querySelectorAll('dialog button')].some(b => b.textContent.startsWith('Save (') && !b.disabled)`, 'the file', 20000);
t.ok('it can be exported', (await c.js(`document.querySelector('dialog').textContent`)).includes('.zip')); await c.click('Cancel');

const failed = t.done(c.errors); await c.close(); process.exit(failed ? 1 : 0);
