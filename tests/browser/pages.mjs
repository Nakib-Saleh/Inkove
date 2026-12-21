// Markdown files in and out, pictures, pages inside pages, search, moving blocks, pasting and backups of pages.
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checks, open, sleep } from './chrome.mjs';
const c = await open(process.argv[2]), t = checks('pages');
process.on('uncaughtException', e => { console.log(e.message); t.done(c.errors); process.exit(1); });
const doc = () => c.js('page.view.state.doc.toString()'), title = () => c.js(`document.querySelector('.text-title')?.value`);
const dir = mkdtempSync(join(tmpdir(), 'inkove-md-')), put = (name, data) => { const p = join(dir, name); writeFileSync(p, data); return p; };
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAFElEQVQI12P8z8Dwn4GBgYGJAQoAHhgCAh6X4CYAAAAASUVORK5CYII=', 'base64');
const WEEK = '# Week 1: পরিচিতি\n\nSee [the second](week%202.md) and ![A dot](dot%20one.png).\n\nPrice $5, formula $\\$1 + x_i^2$ and \\(a|b\\).\n\n$$P = \\begin{matrix}\n1 & 2 \\\\\n3 & 4\n\\end{matrix}$$\n\n- [x] done\n- [ ] open\n\n| A | $|x|$ |\n| --- | :-: |\n| 1 | two |\n\n<video src="a.mp4"></video>\n';
const files = [put('week 1.md', WEEK), put('week 2.md', 'Only words here, with eigenvalue in them.\n\n[Back](week%201.md#top)'), put('dot one.png', png)];

await c.pick('Import', files); await c.until(`document.querySelectorAll('.books li').length === 2`, 'two pages in the library'); await sleep(200); await c.shot('30-library.png');
const openPage = async name => { await c.js(`window.page = null; [...document.querySelectorAll('.tree a')].find(a => a.textContent === ${JSON.stringify(name)}).click()`); await c.until('window.page', name); await sleep(150); };
await openPage('Week 1: পরিচিতি');
t.ok('the heading becomes the name', await title() === 'Week 1: পরিচিতি');
t.ok('all of it is there', await doc() === 'doc(paragraph("See ", link("the second"), " and ", image, "."), paragraph("Price $5, formula ", math, " and ", math, "."), math_block, bullet_list(list_item(paragraph("done")), list_item(paragraph("open"))), table(table_row(table_header(paragraph("A")), table_header(paragraph(math))), table_row(table_cell(paragraph("1")), table_cell(paragraph("two")))), paragraph(html("<video src=\\"a.mp4\\"></video>")))', await doc());
await c.until(`document.querySelector('.picture img')?.naturalWidth === 2`, 'the picture'); t.ok('the picture shows', true); await c.shot('31-imported.png');
await c.js(`window.page = null; document.querySelector('.typed a').click()`); await sleep(50);
const at = await c.center('.typed a'); await c.mouse('mousePressed', ...at); await c.mouse('mouseReleased', ...at); await c.until(`document.querySelector('.text-title')?.value === 'week 2'`, 'the linked page'); await c.until('window.page');
t.ok('links between the files work', (await doc()).startsWith('doc(paragraph("Only words'));

// Out and in again
await openPage('Week 1: পরিচিতি'); const before = await c.js('JSON.stringify(page.view.state.doc.toJSON())');
await c.js(`HTMLAnchorElement.prototype.click = function () { window.saved = this.href; window.savedName = this.download; }; 0`);
await c.click('Page actions'); await c.click('Export as Markdown'); await c.until(`[...document.querySelectorAll('dialog button')].some(b => b.textContent.startsWith('Save (') && !b.disabled)`, 'the file');
await c.js(`[...document.querySelectorAll('dialog button')].find(b => b.textContent.startsWith('Save (')).click()`); await sleep(100);
t.ok('a page with a picture is a .zip', await c.js('window.savedName') === 'Week 1- পরিচিতি.zip', await c.js('window.savedName'));
writeFileSync(join(dir, 'back.zip'), Buffer.from(await c.js(`(async () => { const b = new Uint8Array(await (await fetch(window.saved)).arrayBuffer()); let s = ''; for (const x of b) s += String.fromCharCode(x); return btoa(s); })()`), 'base64'));
await c.js(`document.querySelector('dialog[open]')?.close(); window.page = null; location.hash = '#/'`); await sleep(200);
await c.pick('Import', [join(dir, 'back.zip')]); await c.until('window.page', 'the page from the .zip'); await sleep(150);
t.ok('bringing it back gives the same page', await c.js('JSON.stringify(page.view.state.doc.toJSON())') === before && await title() === 'Week 1: পরিচিতি', await c.js('JSON.stringify(page.view.state.doc.toJSON())'));

// Pages inside pages
await c.click('Add to the page'); await sleep(80); await c.js(`window.page = null; [...document.querySelectorAll('.blocks button')].find(b => b.querySelector('span').textContent === 'Page').click()`); await c.until('window.page'); await sleep(200);
t.ok('a page inside opens, ready for its name', await c.js(`document.activeElement.className`) === 'text-title'); await c.type('Inner'); await c.key('Enter'); await c.type('deep words'); await sleep(500);
t.ok('the path shows where it is', (await c.js(`document.querySelector('.crumbs').textContent`)).includes('Week 1: পরিচিতি'));
await c.js(`window.page = null; history.back()`); await c.until('window.page'); await sleep(150);
t.ok('its name shows on the outer page', await c.js(`document.querySelector('.page-link span')?.textContent`) === 'Inner');

// Search
await c.key('k', 2); await sleep(150); await c.type('eigenv'); await sleep(120); await c.shot('32-search.png');
t.ok('search looks inside pages', await c.js(`document.querySelector('dialog .picker button small b')?.textContent`) === 'eigenv');
await c.js('window.page = null'); await c.key('Enter'); await c.until(`document.querySelector('.typed .found')`, 'the found words'); t.ok('and goes to the words', await c.js(`document.querySelector('.typed .found').textContent`) === 'eigenv');

// Moving blocks, with the mouse and with a finger
const set = md => c.js(`(() => { const v = page.view; v.dispatch(v.state.tr.delete(0, v.state.doc.content.size)); v.focus(); const d = new DataTransfer(); d.setData('text/plain', ${JSON.stringify(md)}); v.dom.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); })()`);
await set('one\n\n- a\n- b\n\n$$x$$\n\nlast'); await sleep(100);
t.ok('pasted Markdown becomes a page', await doc() === 'doc(paragraph("one"), bullet_list(list_item(paragraph("a")), list_item(paragraph("b"))), math_block, paragraph("last"))', await doc());
const spot = i => c.center(`(document.querySelectorAll('.typed p')[${i}])`), drag = async (from, to, pointer) => { const h = await c.center('.handle'); await pointer(h, [h[0] + 30, to[1]]); await sleep(120); };
const last = await spot(3); await c.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: last[0], y: last[1] }); await sleep(120);
const one = await spot(0); let h = await c.center('.handle'); await c.draw(c.line(...h, h[0] + 20, one[1] - 12), 260, { pointer: c.mouse, hold: 60 }); await sleep(120);
t.ok('a block can be dragged', (await doc()).startsWith('doc(paragraph("last"), paragraph("one")'), await doc());
await c.js(`page.placeIn(page.view.state.doc.child(0).nodeSize)`); await c.js(`document.querySelector('.text-scroll').dispatchEvent(new PointerEvent('pointerleave')); page.placeIn(0); 0`); await sleep(120);
h = await c.center('.handle'); const b = await spot(3); await c.fingers([c.line(...h, h[0] + 10, b[1] + 12)], 300, { lift: false }); await c.shot('33-drag.png'); await sleep(80); await c.touchAt('touchEnd'); await sleep(120);
t.ok('with a finger too, and into a list', (await doc()).includes('list_item(paragraph("b")), list_item(paragraph("last"))'), await doc());
await c.click('Undo'); await sleep(60); t.ok('moving can be undone', (await doc()).startsWith('doc(paragraph("last"), paragraph("one")'));
await c.js('page.placeIn(0); 0'); await sleep(80); await c.click('Move or change this block'); await sleep(80); await c.shot('34-menu.png'); await c.click('Turn into…'); await sleep(80); await c.click('Heading 2##').catch(() => c.js(`[...document.querySelectorAll('.blocks button')].find(b => b.textContent.startsWith('Heading 2')).click()`)); await sleep(80);
t.ok('a line can be turned into something else', (await doc()).startsWith('doc(heading("last")'), await doc());

// A second tab, a big page, and a backup
await set('word '.repeat(12) + '\n\n' + Array.from({ length: 300 }, (_, i) => `## Part ${i}\n\nSome **bold** text and $x_{${i}}^2 = \\frac{${i}}{2}$ here.\n\n- item $y_${i}$\n- [ ] more`).join('\n\n')); await sleep(600);
const slow = await c.js(`(async () => { const v = page.view, out = []; for (let i = 0; i < 60; i++) { const s = performance.now(); v.dispatch(v.state.tr.insertText('a', 5)); void document.body.offsetHeight; out.push(performance.now() - s); await new Promise(requestAnimationFrame); } out.sort((a, b) => a - b); return out[30]; })()`);
t.ok('typing stays quick on a page with 600 formulas', slow < 12, `${slow.toFixed(1)} ms`);
await c.js(`location.hash = '#/'`); await sleep(300); await c.click('Settings and backup'); await c.click('Make a backup'); await c.until(`[...document.querySelectorAll('button')].some(b => b.textContent.startsWith('Save the file'))`, 'the backup');
await c.js(`[...document.querySelectorAll('button')].find(b => b.textContent.startsWith('Save the file')).click()`); await sleep(100); await c.click('Done');
const all = `new Promise(r => { const q = indexedDB.open('interleaf'); q.onsuccess = () => { const x = q.result.transaction(['items','docs','files']), o = []; for (const s of ['items','docs','files']) x.objectStore(s).getAll().onsuccess = e => o.push(e.target.result.map(i => s === 'files' ? [i.id, i.type, i.data.byteLength] : i)); x.oncomplete = () => { q.result.close(); r(JSON.stringify(o)); }; }; })`;
const kept = await c.js(all);
await c.js(`(async () => { for (const l of ['Actions for week 2']) document.querySelector('[aria-label="' + l + '"]'); })()`);
for (;;) { const label = await c.js(`document.querySelector('.tree > li .more')?.getAttribute('aria-label') ?? ''`); if (!label) break; await c.click(label); await c.click('Move to trash'); await sleep(60); }
await c.click('Trash'); await c.click('Empty trash'); await sleep(80); await c.click('Delete forever'); await sleep(400);
t.ok('deleting forever takes the pictures too', await c.js(all) === '[[],[],[]]', (await c.js(all)).slice(0, 300));
await c.click('Settings and backup'); await c.js(`(async () => { const b = await (await fetch(window.saved)).blob(), d = new DataTransfer(); d.items.add(new File([b], 'x.zip')); const i = document.querySelector('input[type=file]'); i.files = d.files; i.dispatchEvent(new Event('change', { bubbles: true })); })()`); await sleep(900);
t.ok('a backup brings back pages and pictures', await c.js(all) === kept);
const failed = t.done(c.errors); await c.close(); process.exit(failed ? 1 : 0);
