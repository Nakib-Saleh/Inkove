// Links between pages: making them while typing, opening them and coming back, new names, one piece, the trash, "Linked from".
import { checks, open, sleep } from './chrome.mjs';
const url = process.argv[2], c = await open(url), t = checks('links');
process.on('uncaughtException', async e => { console.log(e.stack); await c.shot('links-failed.png'); t.done(c.errors); process.exit(1); });
const CTRL = 2, SHIFT = 8;
const doc = () => c.js('page.view.state.doc.toString()'), text = () => c.js('page.view.state.doc.textContent'), title = () => c.js(`document.querySelector('.text-title')?.value`);
const write = async s => { for (const ch of s) await c.type(ch); await sleep(60); };
const ready = what => c.until('window.page && window.layer?.view && !page.view.isDestroyed', what);
const newPage = async name => { await c.js('window.page = null'); await c.click('New page'); await ready(name); await sleep(120); await c.js(`document.querySelector('.text-title').focus()`); await write(name); await c.key('Enter'); await sleep(60); return c.js('page.id'); };
const go = async (hash, what = hash) => { await c.js(`window.page = null; location.hash = ${JSON.stringify(hash)}`); await ready(what); await sleep(200); };
const menu = () => c.js(`[...document.querySelectorAll('.blocks[aria-label="Link to"] button span')].map(x => x.textContent)`), names = () => c.js(`[...document.querySelectorAll('.typed .ref')].map(x => x.textContent)`);
const tap = async ([x, y]) => { await c.touchAt('touchStart', [x, y]); await c.touchAt('touchEnd'); await sleep(200); };
const row = (store, id) => c.js(`new Promise(r => { const q = indexedDB.open('interleaf'); q.onsuccess = () => { q.result.transaction('${store}').objectStore('${store}').get('${id}').onsuccess = e => { q.result.close(); r(e.target.result); }; }; })`);
const caret = () => c.js(`(() => { const s = page.view.state.selection; return [s.anchor, s.head]; })()`);

/* ---------- making links ---------- */
const lectures = [];
for (const n of [1, 2, 3, 4, 5]) lectures.push(await newPage(`Lecture ${n}`));
await c.js(`localStorage.setItem('sidebar', 'shown')`);
await c.click('New notebook'); await c.until('window.doc', 'a notebook'); await c.click('Notebook name'); await c.type('Physics by hand'); await c.key('Enter'); await sleep(100);
const book = await c.js('doc.id'), sum = await newPage('Summary');
await write('Limits are in [['); await sleep(120);
t.ok('[[ opens the list, with the latest first', JSON.stringify((await menu()).slice(0, 3)) === JSON.stringify(['Physics by hand', 'Lecture 5', 'Lecture 4']), JSON.stringify(await menu()));
t.ok('the last choice is a new page', (await menu()).at(-1) === 'New page');
await write('lec'); await c.key('ArrowDown'); await c.key('ArrowDown'); await c.shot('links-1-picker.png'); await c.key('ArrowUp'); await c.key('Enter'); await sleep(100);
t.ok('typing filters, and the arrows and Enter pick', await doc() === 'doc(paragraph("Limits are in ", link("Lecture 4"), " "))', await doc());
await write('and @1'); t.ok('@ opens it too', (await menu())[0] === 'Lecture 1', JSON.stringify(await menu()));
await tap(await c.center(`(document.querySelector('.blocks[aria-label="Link to"] button'))`));
t.ok('a finger picks too, and typing goes on', await c.js('page.view.hasFocus()') && await text() === 'Limits are in Lecture 4 and Lecture 1 ', await text());
await write('. mail me@ab and @ home'); await sleep(80); t.ok('an @ in an address or before a space opens nothing', (await menu()).length === 0);
await c.key('Enter'); await write('@going home now'); await sleep(100); t.ok('and it goes away in a sentence', (await menu()).length === 0);
await c.key('Enter'); await write('[[Lecture 2]]'); await sleep(100);
t.ok('[[Name]] typed in full is a link', (await doc()).endsWith('paragraph(link("Lecture 2"), " "))'), await doc());
await write('[[Lecture 3]][[Lecture 5]][[Physics by hand]]'); await write('[[Chain rule'); await sleep(80); await c.key('Enter'); await sleep(250);
t.ok('a new page is made and linked, without leaving this one', await title() === 'Summary' && (await names()).at(-1) === 'Chain rule' && await c.js(`!!document.querySelector('.toast')?.textContent.includes('"Chain rule" was made')`), JSON.stringify(await names()));
await c.click('Add to the page'); await sleep(80); await c.js(`[...document.querySelectorAll('.blocks button')].find(b => b.textContent.startsWith('Link to a page')).click()`); await sleep(150);
t.ok('the plus button has it too', (await menu()).length > 3); await c.key('Escape'); await sleep(60); await c.key('Backspace'); await sleep(700);
await c.shot('links-2-page.png');

/* ---------- opening, and back ---------- */
await c.js(`(() => { const v = page.view, n = v.state.schema.nodes; v.dispatch(v.state.tr.insert(0, Array.from({ length: 40 }, (_, i) => n.paragraph.create(null, v.state.schema.text('Line ' + i))))); })()`); await sleep(700);
const refAt = i => c.center(`(document.querySelectorAll('.typed .ref')[${i}])`);
await c.js(`document.querySelectorAll('.typed .ref')[0].scrollIntoView({ block: 'center' })`); await sleep(100);
const scrolled = await c.js(`document.querySelector('.text-scroll').scrollTop`);
await c.js('window.page = null'); await tap(await refAt(0)); await ready('the lecture'); await sleep(250);
t.ok('a tap opens the page', await title() === 'Lecture 4', await title());
await c.js('window.page = null'); await c.js('history.back()'); await ready('the way back'); await sleep(300);
t.ok('Back returns to the same place', await title() === 'Summary' && Math.abs(await c.js(`document.querySelector('.text-scroll').scrollTop`) - scrolled) < 3, `${await c.js(`document.querySelector('.text-scroll').scrollTop`)} ${scrolled}`);
await c.js('window.doc = null'); { const [x, y] = await refAt(5); await c.mouse('mousePressed', x, y); await c.mouse('mouseReleased', x, y); } await c.until('window.doc', 'the notebook'); await sleep(200);
t.ok('a click opens a notebook', await c.js('doc.id') === book); await c.shot('links-3-notebook.png');
await c.js('window.page = null'); await c.click('Back to "Summary"'); await ready('the page again'); await sleep(250);
t.ok('the back button goes back too, and is gone then', await title() === 'Summary' && !await c.js(`!!document.querySelector('[aria-label^="Back to"]')`));
await c.js(`window.opened = []; window.open = (...a) => { window.opened.push(a); }; 0`);
{ const [x, y] = await refAt(0); await c.mouse('mousePressed', x, y, { modifiers: CTRL }); await c.mouse('mouseReleased', x, y, { modifiers: CTRL }); } await sleep(150);
t.ok('Ctrl and a click open a new tab', await title() === 'Summary' && await c.js(`opened.length === 1 && opened[0][0].endsWith('#/page/${lectures[3]}')`), await c.js('JSON.stringify(opened)'));

/* ---------- names ---------- */
const before = await row('docs', sum), was = (await row('items', sum)).updated;
await c.click('Actions for Lecture 4'); await c.click('Rename'); await sleep(80); await c.type('Limits and continuity'); await c.key('Enter'); await sleep(200);
t.ok('a link shows the new name', (await names())[0] === 'Limits and continuity', JSON.stringify(await names()));
await sleep(700); t.ok('without a change to the page that holds it', JSON.stringify(await row('docs', sum)) === JSON.stringify(before) && (await row('items', sum)).updated === was);
await c.shot('links-4-renamed.png');
await go(`#/page/${lectures[3]}`); await c.until(`document.querySelector('.linked')`, 'Linked from');
t.ok('"Linked from" shows the summary with the line around the link', await c.js(`document.querySelector('.linked a').innerText.replace(/\\s+/g, ' ').trim()`) === 'Summary Limits are in Limits and continuity and Lecture 1 . mail me@ab and @ home', await c.js(`document.querySelector('.linked a').innerText`));
await c.shot('links-5-linked-from.png');
for (const l of [0, 1, 2, 4]) { await go(`#/page/${lectures[l]}`); await c.until(`document.querySelector('.linked strong')?.textContent === 'Summary'`, `Linked from on lecture ${l + 1}`); }
t.ok('all five lectures show the summary', true);
await c.js('window.page = null'); await c.click('Summary'); await ready('the summary, from the list'); await sleep(200); t.ok('its rows open the page', await title() === 'Summary');

/* ---------- one piece ---------- */
await c.js(`(() => { const v = page.view, s = v.state.schema, n = s.nodes, link = (id, name) => s.text(name, [s.marks.link.create({ href: '#/page/' + id, title: name })]);
  v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, [n.paragraph.create(null, [s.text('ab '), link('${lectures[3]}', 'Lecture 4'), s.text(' cd')]), n.paragraph.create(null, [link('${lectures[0]}', 'Lecture 1')])])); })()`);
const put = pos => c.js(`(() => { const v = page.view; v.dispatch(v.state.tr.setSelection(v.state.selection.constructor.create(v.state.doc, ${pos}))); page.focus(); })()`);
await sleep(700); const step = async (...k) => { await c.key(...k); await sleep(60); };
await put(4); await sleep(60); await step('ArrowRight'); t.ok('the right arrow goes over a link in one step', (await caret())[1] === 13, JSON.stringify(await caret()));
await step('ArrowLeft'); t.ok('and the left arrow back', (await caret())[1] === 4, JSON.stringify(await caret()));
await step('ArrowLeft'); await step('ArrowRight'); await step('ArrowRight', SHIFT); t.ok('with Shift it is selected as a whole', JSON.stringify(await caret()) === '[4,13]', JSON.stringify(await caret()));
await put(13); await sleep(60); await write('X'); t.ok('typing right after it is not part of it', await doc() === 'doc(paragraph("ab ", link("Lecture 4"), "X cd"), paragraph(link("Lecture 1")))', await doc());
await sleep(700); await step('Backspace'); await step('Backspace'); t.ok('Backspace deletes all of it', await doc() === 'doc(paragraph("ab  cd"), paragraph(link("Lecture 1")))', await doc());
await c.key('z', CTRL); t.ok('and undo brings it back', (await doc()).startsWith('doc(paragraph("ab ", link("Lecture 4"), "X cd")'), await doc());
const end = await c.js('page.view.state.doc.content.size - 1'); await put(end); await sleep(60);
const at = await c.js(`(() => { const r = document.querySelectorAll('.typed .ref')[1].getBoundingClientRect(), k = page.view.coordsAtPos(${end}); return [k.left - r.right, k.bottom - k.top, k.top - r.top]; })()`);
t.ok('at the end of a line, the cursor stands right after it', Math.abs(at[0]) < 2 && at[1] > 14, JSON.stringify(at));
await write('!'); t.ok('and writes there', (await doc()).endsWith('paragraph(link("Lecture 1"), "!"))'), await doc()); await c.key('Backspace');
await put(end - 9); await write('>'); t.ok('at the start of a line too', (await doc()).endsWith('paragraph(">", link("Lecture 1")))'), await doc()); await c.key('Backspace');

// Bangla is written with composition: the letters change while they are typed.
await put(end); await c.send('Input.imeSetComposition', { text: 'ক', selectionStart: 1, selectionEnd: 1 }); await sleep(40); await c.send('Input.imeSetComposition', { text: 'কি', selectionStart: 2, selectionEnd: 2 }); await sleep(40); await c.type('কি'); await sleep(80);
t.ok('Bangla right after a link too', (await doc()).endsWith('paragraph(link("Lecture 1"), "কি"))'), await doc()); await c.key('z', CTRL); await sleep(80);
t.ok('and undo takes only that away', (await doc()).endsWith('paragraph(link("Lecture 1")))'), await doc());

/* ---------- copying ---------- */
const copied = await c.js(`(() => { const v = page.view; v.dispatch(v.state.tr.setSelection(v.state.selection.constructor.create(v.state.doc, 2, 14))); const d = new DataTransfer(); v.dom.dispatchEvent(new ClipboardEvent('copy', { clipboardData: d, bubbles: true, cancelable: true })); return { html: d.getData('text/html'), text: d.getData('text/plain') }; })()`);
t.ok('copied, it is a normal web link with the present name', copied.html.includes(`href="${url}#/page/${lectures[3]}"`) && copied.html.includes('>Limits and continuity</a>') && copied.text === 'b Limits and continuityX', JSON.stringify(copied));
await put(end); await c.js(`(() => { const d = new DataTransfer(), k = ${JSON.stringify(copied)}; d.setData('text/html', k.html); d.setData('text/plain', k.text); page.view.dom.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); })()`); await sleep(80);
t.ok('pasted in Inkove it is a link that follows the name', JSON.stringify(await names()) === '["Limits and continuity","Lecture 1","Limits and continuity"]' && await c.js(`page.view.state.doc.lastChild.child(2).marks[0].attrs.href`) === `#/page/${lectures[3]}`, await doc());
await c.js(`(() => { const d = new DataTransfer(); d.setData('text/plain', ${JSON.stringify(url)} + '#/notebook/${book}'); page.view.dom.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); })()`); await sleep(60);
t.ok('an address from the address bar becomes one too', (await names()).at(-1) === 'Physics by hand', JSON.stringify(await names()));

/* ---------- handwriting on a link stays on it ---------- */
const r = await c.js(`(() => { const r = document.querySelector('.typed .ref').getBoundingClientRect(); return { x: r.left, y: r.bottom, w: r.width }; })()`);
await c.draw(c.line(r.x + 24, r.y - 3, r.x + r.w - 6, r.y - 2), 200); await sleep(300);
const inkY = () => c.js(`(() => { const a = layer.areas[0], o = a && a.on.getBoundingClientRect(); return a ? Math.round(o.top + a.y + a.strokes[0].pts[1] - document.querySelector('.typed .ref').getBoundingClientRect().bottom) : null; })()`), y0 = await inkY();
t.ok('a line under a link belongs to it', await c.js(`layer.areas.length === 1 && layer.areas[0].kind === 'jot'`) && Math.abs(y0) < 8, `${y0}`);
await c.js(`page.focus()`); await sleep(500); await c.js('window.page = null; window.layer = null; location.reload()'); await ready('the page after reloading'); await sleep(400);
t.ok('links and what was drawn on them are saved', (await names()).length === 4 && Math.abs(await inkY() - y0) <= 1, `${await inkY()} ${y0} ${JSON.stringify(await names())}`);
await c.shot('links-6-ink.png');

/* ---------- read mode, and the trash ---------- */
await c.click('Read mode: the pen only scrolls'); await sleep(150); await c.js('window.page = null'); await tap(await refAt(0)); await ready('a link in read mode'); await sleep(200);
t.ok('links work in read mode', await title() === 'Limits and continuity', await title());
await c.click('Actions for Limits and continuity'); await c.click('Move to trash'); await sleep(150); await go(`#/page/${sum}`);
t.ok('a link to something in the trash says so', (await names())[0] === 'Limits and continuity (in the trash)' && await c.js(`document.querySelector('.ref').classList.contains('gone-ref')`), JSON.stringify(await names()));
await tap(await refAt(0)); t.ok('and a tap on it explains', await title() === 'Summary' && await c.js(`document.querySelector('.toast')?.textContent.includes('is in the trash')`)); await c.shot('links-7-trash.png');
await c.click('Trash'); await sleep(100); await c.js(`document.querySelector('.rows button[aria-label^="Delete"]').click()`); await c.click('Delete forever'); await sleep(300); await go(`#/page/${sum}`);
t.ok('a deleted one keeps the name it had', (await names())[0] === 'Lecture 4 (deleted)', JSON.stringify(await names()));
await c.click('Stop reading, and write again');

/* ---------- the menu of a notebook, and pages from before ---------- */
await c.click('Actions for Physics by hand'); await c.click('Linked from…'); await c.until(`document.querySelector('dialog .linked strong')?.textContent === 'Summary'`, 'the list of a notebook'); await c.shot('links-8-notebook.png'); await c.click('Done');
await c.js(`new Promise(r => { const q = indexedDB.open('interleaf'); q.onsuccess = () => { const x = q.result.transaction('texts', 'readwrite'), s = x.objectStore('texts'); s.getAll().onsuccess = e => { for (const t of e.target.result) { delete t.links; s.put(t); } }; x.oncomplete = () => { q.result.close(); r(); }; }; })`);
await c.js('window.page = null; location.reload()'); await ready('the page after an update'); await go(`#/page/${lectures[0]}`);
await c.until(`document.querySelector('.linked strong')?.textContent === 'Summary'`, 'links of pages saved before this version', 8000);
t.ok('links in older pages are found in the background', (await row('texts', sum)).links?.includes(lectures[0]));

/* ---------- a big library ---------- */
await c.js(`new Promise(r => { const q = indexedDB.open('interleaf'); q.onsuccess = () => { const x = q.result.transaction('items', 'readwrite'), now = Date.now(); for (let i = 0; i < 1000; i++) x.objectStore('items').put({ id: 'many-' + i, kind: 'page', parent: null, title: 'Topic ' + i + ' of the course', order: i, created: now, updated: now + i, trashed: null }); x.oncomplete = () => { q.result.close(); r(); }; }; })`);
await c.js('window.page = null; location.reload()'); await ready('the page in a big library'); await sleep(300);
await c.js('page.focus(); page.end()'); await c.key('Enter');
const times = await c.js(`(async () => { const out = []; for (const ch of ['[[', 't', 'o', 'p', 'i', 'c', ' ', '9', '9', '9']) { const a = performance.now(); document.execCommand('insertText', false, ch); await new Promise(r => requestAnimationFrame(() => setTimeout(r))); out.push(Math.round(performance.now() - a)); } return out; })()`);
t.ok('with 1000 pages, a letter takes less than two frames', times.slice(1).sort((x, y) => x - y)[4] < 33 && Math.max(...times) < 150 && (await menu())[0] === 'Topic 999 of the course', `${times} ${JSON.stringify((await menu()).slice(0, 2))}`);
console.log(`  picker with 1000 pages, ms for each key: ${times}`);

const failed = t.done(c.errors); await c.close(); process.exit(failed ? 1 : 0);
