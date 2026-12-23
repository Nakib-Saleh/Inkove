// Finding your way: bookmarks, the contents list of a PDF, going to a page by its number, links in handwriting, and
// copying or moving pages to another notebook.
import { readFileSync, writeFileSync } from 'node:fs';
import { PDFDocument, PDFHexString, PDFName } from '@cantoo/pdf-lib';
import { checks, open, sleep } from './chrome.mjs';
import { deck } from './deck.mjs';
const url = process.argv[2], c = await open(url), t = checks('finding');
process.on('uncaughtException', async e => { console.log(e.stack); await c.shot('finding-stuck.png').catch(() => {}); t.done(c.errors); process.exit(1); });
/** Puts a contents list into a PDF: [title, page or name, entries inside]. */
async function withContents(path, entries, names) {
  const doc = await PDFDocument.load(readFileSync(path)), x = doc.context, at = n => x.obj([doc.getPage(n - 1).ref, PDFName.of('Fit')]);
  const list = (parent, all) => {
    const refs = all.map(() => x.nextRef());
    all.forEach(([title, to, inside], i) => {
      const e = x.obj({ Title: PDFHexString.fromText(title), Parent: parent, ...(i && { Prev: refs[i - 1] }), ...(i < all.length - 1 && { Next: refs[i + 1] }) });
      if (to) e.set(PDFName.of('Dest'), typeof to === 'number' ? at(to) : PDFName.of(to));
      if (inside) { const kids = list(refs[i], inside); e.set(PDFName.of('First'), kids[0]); e.set(PDFName.of('Last'), kids.at(-1)); e.set(PDFName.of('Count'), x.obj(kids.length)); }
      x.assign(refs[i], e);
    });
    return refs;
  };
  const root = x.nextRef(), top = list(root, entries);
  x.assign(root, x.obj({ Type: 'Outlines', First: top[0], Last: top.at(-1), Count: top.length }));
  doc.catalog.set(PDFName.of('Outlines'), root);
  doc.catalog.set(PDFName.of('Dests'), x.obj(Object.fromEntries(Object.entries(names).map(([k, n]) => [k, at(n)]))));
  writeFileSync(path, await doc.save());
  return path;
}
const store = (name, code) => c.js(`new Promise((r, no) => { const q = indexedDB.open('interleaf'); q.onsuccess = () => { const x = q.result.transaction('${name}', 'readwrite'), s = x.objectStore('${name}'); let out; const give = v => { out = v; }; ${code}; x.oncomplete = () => { q.result.close(); r(out); }; x.onerror = () => no(x.error); }; })`);
const rows = () => c.js(`JSON.stringify([...document.querySelectorAll('.contents li')].map(l => [l.querySelector('span').textContent, +l.querySelector('em').textContent, (parseFloat(l.querySelector('button').style.paddingLeft) - 12) / 16]))`);
const pageNow = () => c.js(`Number.parseInt(document.querySelector('.where')?.textContent ?? '0', 10)`);
const pageIs = async (n, what) => { await c.until(`!surface.motion && Number.parseInt(document.querySelector('.where')?.textContent ?? '0', 10) === ${n}`, what ?? `page ${n}`); await sleep(60); };
const settled = () => c.until('!surface.motion && !surface.job && surface.shown().every(v => v.canvas && v.drawn === v.version)', 'the pages to be drawn', 12000);
const tapFinger = async (x, y) => { await sleep(400); await c.touchAt('touchStart', [x, y]); await sleep(40); await c.touchAt('touchEnd'); await sleep(120); };
const tapPen = async (x, y) => { await c.pen('mousePressed', x, y); await c.pen('mouseReleased', x, y); await sleep(120); };
const mouseAt = async (x, y) => { await c.mouse('mousePressed', x, y); await c.mouse('mouseReleased', x, y); await sleep(120); };
const around = async (x0, y0, x1, y1) => { await c.draw(u => { const q = u * 4, i = Math.floor(q), f = q - i; return [[x0 + (x1 - x0) * f, y0], [x1, y0 + (y1 - y0) * f], [x1 - (x1 - x0) * f, y1], [x0, y1 - (y1 - y0) * f], [x0, y0]][Math.min(i, 4)]; }, 200); await sleep(150); };
const wave = (x, y, w = 160) => u => [x + w * u, y + 9 * Math.sin(u * 40)];
/** Chooses a pen or tool. Clicking it once more would open its options. */
const tool = async label => { if (await c.js(`${c.byLabel(label)}?.getAttribute('aria-pressed') !== 'true'`)) await c.click(label); };
const toast = () => c.js(`document.querySelector('.toast')?.textContent ?? ''`);

/* ---------- the contents that a PDF brings along ---------- */
const file = await withContents(await deck('Mechanics.pdf', 100), [['Chapter 1: Motion', 1, [['1.1 Speed', 3, [['Units', 5]]], ['1.2 Velocity', 12]]], ['Chapter 2: Force', 'two'], ['Part II', 0, [['Chapter 3: Energy', 80]]], ['Nowhere', 0]], { two: 40 });
await c.pick('Import', [file]); await c.until('window.doc?.pages.length === 100', 'the notebook', 25000); await settled();
const book = await c.js('doc.id');
await c.click('1 of 100'); await c.until(`document.querySelectorAll('.contents li').length`, 'the contents'); await sleep(150);
const want = JSON.stringify([['Chapter 1: Motion', 1, 0], ['1.1 Speed', 3, 1], ['Units', 5, 2], ['1.2 Velocity', 12, 1], ['Chapter 2: Force', 40, 0], ['Part II', 80, 0], ['Chapter 3: Energy', 80, 1]]);
t.ok("the PDF's own contents show, with their levels", await rows() === want, await rows());
await c.shot('finding-contents.png');
await c.click('Chapter 3: Energy, page 80'); await pageIs(80); await settled();
t.ok('two taps lead to any topic of 100 pages, and the list closes', !(await c.js(`!!document.querySelector('.overview')`)) && (await c.js(`document.querySelector('.where').textContent`)).startsWith('80 of 100'));
// A PDF that was imported before this was possible
await store('thumbs', `s.delete(doc.pages[0].slide.file + ':contents')`);
await c.click('80 of 100'); await c.until(`document.querySelectorAll('.contents li').length`, 'the contents, read again'); await sleep(100);
t.ok('and for a PDF imported earlier', await rows() === want, await rows());
t.ok('the topic of this page is marked', await c.js(`document.querySelector('.contents li.on span')?.textContent`) === 'Chapter 3: Energy');
await store('thumbs', `s.get(doc.pages[0].slide.file + ':contents').onsuccess = e => give(!!e.target.result)`).then(kept => t.ok('it is kept for the next time', kept));

/* ---------- a page by its number ---------- */
await c.js(`document.querySelector('.contents input').focus()`); await c.type('57'); await c.key('Enter'); await pageIs(57);
t.ok('go to a page by its number', true);
await c.key('g', 2); await c.until(`document.querySelector('.contents input')`); await c.js(`document.querySelector('.contents input').focus()`); await c.type('4000'); await c.click('Go'); await pageIs(100);
t.ok('a number that is too high goes to the last page', true);

/* ---------- bookmarks ---------- */
const slot = () => c.js('doc.pages.map((p, i) => p.mark === undefined ? "" : `${i + 1}:${p.mark}`).filter(Boolean).join()');
await c.js('surface.goTo(20)'); await pageIs(21); await c.click('21 of 100'); await c.click('Bookmark page 21'); await c.until(`document.querySelector('dialog input')`); await c.type('Exam question'); await c.key('Enter'); await sleep(150);
t.ok('a page can be bookmarked with a name', await slot() === '21:Exam question' && (await rows()).includes('["Exam question",21,0]'), await rows());
await c.shot('finding-bookmark.png'); await c.click('Close pages'); await settled();
t.ok('the bookmark shows on the page', await c.js(`(() => { const e = surface.views[20].el, s = getComputedStyle(e, '::after'); return e.dataset.mark !== undefined && s.content !== 'none' && parseFloat(s.width) > 8; })()`));
await c.shot('finding-ribbon.png');
await c.click('Pages'); await c.click('Pages'); await sleep(80); if (await c.js(`!document.querySelector('.overview')`)) await c.click('Pages');
await c.js(`[...document.querySelectorAll('.overview .choice button')][0].click()`); await sleep(300); await c.shot('finding-pages.png');
t.ok('and in the overview', await c.js(`document.querySelector('.overview ol li:nth-child(21) div span').textContent`) === '21Exam question');
await c.js(`[...document.querySelectorAll('.overview .choice button')][1].click()`); await sleep(150);
await c.click('Actions for bookmark Exam question'); await c.click('Rename'); await c.until(`document.querySelector('dialog input')`); await c.js(`document.querySelector('dialog input').select()`); await c.type('Hard one'); await c.key('Enter'); await sleep(120);
t.ok('it can be renamed', await slot() === '21:Hard one', await slot());
await c.click('Actions for bookmark Hard one'); await c.click('Remove bookmark'); await sleep(100); t.ok('and removed', await slot() === '');
await c.click('Close pages'); await c.click('Undo'); await sleep(100); t.ok('undo brings it back', await slot() === '21:Hard one', await slot());

/* ---------- links ---------- */
await c.click('New notebook'); await c.until(`window.doc && doc.id !== '${book}' && doc.ink(doc.pages[0].id)`, 'another notebook'); await c.click('Notebook name'); await c.type('Summary'); await c.key('Enter');
const summary = await c.js('doc.id'); await c.js('for (let i = 0; i < 5; i++) doc.addPage(); 0'); await settled();
for (const y of [240, 340, 440, 540]) { await c.draw(wave(460, y), 160); await sleep(80); }
const lasso = async y => { await tool('Select with lasso'); await around(440, y - 30, 640, y + 30); };
const linkOf = i => c.js(`doc.ink(doc.pages[0].id)[${i}].rec.link ?? ''`), ink = () => c.js('doc.ink(doc.pages[0].id).length');
await lasso(240); await c.click('More actions'); await c.click('Link to…'); await c.until(`document.querySelector('dialog[open] .picker button')`, 'the link window'); await sleep(150); await c.shot('finding-link.png');
await c.js(`[...document.querySelectorAll('dialog .picker button')].find(b => b.textContent.startsWith('Mechanics')).click()`); await c.until(`document.querySelectorAll('.page-pick li').length === 100`, 'its pages'); await sleep(400); await c.shot('finding-link-page.png');
await c.click('Page 40'); await sleep(150);
t.ok('writing can lead to a page of another notebook', new RegExp(`^#/notebook/${book}/[\\w-]+$`).test(await linkOf(0)), await linkOf(0));
await lasso(340); await c.click('More actions'); await c.click('Link to…'); await c.click('A page of this notebook…'); await c.until(`document.querySelectorAll('.page-pick li').length === 6`); await c.click('Page 4'); await sleep(150);
t.ok('to a page of this notebook', await linkOf(1) === await c.js('`#/notebook/${doc.id}/${doc.pages[3].id}`'), await linkOf(1));
await lasso(440); await c.click('More actions'); await c.click('Link to…'); await c.until(`document.querySelector('dialog input[type=search]')`); await c.js(`document.querySelector('dialog input[type=search]').focus()`); await c.type('javascript:alert(1)'); await sleep(100);
t.ok('an address that is not a website is refused', !(await c.js(`document.querySelector('dialog .picker button em')?.textContent === 'website'`)));
await c.js(`(() => { const i = document.querySelector('dialog input[type=search]'); i.select(); })()`); await c.type('example.com/notes'); await sleep(100); await c.key('Enter'); await sleep(150);
t.ok('to a website', await linkOf(2) === 'https://example.com/notes', await linkOf(2));
await tool('Ballpoint'); await settled();
t.ok('a faint sign shows what can be tapped', await c.js(`surface.views[0].el.querySelectorAll('.links i').length`) === 3); await c.shot('finding-links.png');
// The pen writes, fingers and the mouse follow
const had = await ink(); await c.draw(wave(470, 252, 100), 120); await sleep(120); t.ok('the pen writes on a link', await ink() === had + 1 && await c.js('doc.id') === summary); await c.click('Undo');
await c.js(`window.opened = []; window.open = (...a) => { opened.push(a[0]); return {}; }; 0`);
await tapFinger(540, 440); t.ok('a tap opens the website', await c.js('opened.join()') === 'https://example.com/notes', await c.js('opened.join()'));
const steps = await c.js('history.length');
await c.js('surface.view.ty -= 60; surface.apply()'); await settled(); const left = await c.js('JSON.stringify(surface.position())');
await tapFinger(540, 280); await pageIs(4, 'the page that the link leads to');
t.ok('a tap goes to the page', await c.js('location.hash') === await c.js('`#/notebook/${doc.id}/${doc.pages[3].id}`'));
await c.js('history.back()'); await pageIs(1, 'the page of the link'); await sleep(100);
const near = async was => { const a = JSON.parse(was), b = JSON.parse(await c.js('JSON.stringify(surface.position())')); return a.page === b.page && Math.abs(a.offset - b.offset) < 2; };
t.ok('Back returns to the same spot', await near(left), `${left} ${await c.js('JSON.stringify(surface.position())')}`);
// Followed, scrolled away by hand, and followed again: the address is the same both times
await sleep(300); await tapFinger(540, 280); await pageIs(4); t.ok('the bar has a way back', await c.js(`!!document.querySelector('.topbar .lead [aria-label^="Back to"]')`));
await c.js('surface.jumpTo({ page: doc.pages[0].id, offset: 78 })'); await pageIs(1); await settled(); await sleep(300); const again = await c.js('JSON.stringify(surface.position())');
const [lx, ly] = await c.js(`(() => { const all = [...surface.views[0].el.querySelectorAll('.links i')].map(e => e.getBoundingClientRect()).sort((a, b) => a.top - b.top)[1]; return [all.left + all.width / 2, all.top + all.height / 2]; })()`);
await tapFinger(lx, ly); await pageIs(4, 'the page of the link once more'); await sleep(200); await c.js(`document.querySelector('.topbar .lead [aria-label^="Back to"]').click()`); await pageIs(1, 'the page of the link again'); await sleep(150);
t.ok('a link that is followed twice goes back to where it was tapped last', await near(again), `${again} ${await c.js('JSON.stringify(surface.position())')}`);
await c.js('history.back()'); await pageIs(1); await sleep(250); t.ok('and then to where it was tapped first', await near(left), `${left} ${await c.js('JSON.stringify(surface.position())')}`);
await sleep(400); await mouseAt(540, 180); await c.until(`doc.id === '${book}' && window.surface?.position()`, 'the other notebook', 9000); await pageIs(40); t.ok('the mouse follows to another notebook', true);
await c.js('history.back()'); await c.until(`doc.id === '${summary}' && window.surface?.position()`, 'the first notebook again', 9000); await sleep(200);
t.ok('and Back returns to the same spot there too', await near(left), `${left} ${await c.js('JSON.stringify(surface.position())')}`);
t.ok('scrolling and reading leave no steps behind', await c.js('history.length') <= steps + 2, `${steps} ${await c.js('history.length')}`);
await c.js('surface.jumpTo({ page: doc.pages[0].id, offset: 18 })'); await settled();
await lasso(440); await c.click('More actions'); await c.click('Change the link…'); await c.click('Remove the link'); await sleep(120); t.ok('a link can be taken off', await linkOf(2) === ''); await c.click('Undo'); await sleep(100); t.ok('and undo puts it back', await linkOf(2) !== ''); await c.key('Escape');
// The same with pages side by side
await c.js('surface.across = true; surface.goTo(0)'); await sleep(400); await settled();
const spotOf = async i => c.js(`(() => { const r = surface.views[0].el.querySelectorAll('.links i')[${i}].getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
const order = await c.js(`(() => { const all = [...surface.views[0].el.querySelectorAll('.links i')].map(e => e.getBoundingClientRect().top); return all.indexOf([...all].sort((a, b) => a - b)[1]); })()`);
await tapFinger(...await spotOf(order)); await pageIs(4, 'the linked page, sideways'); await sleep(300);
t.ok('side by side a link turns to its page', await c.js('Math.abs(surface.views[3].el.getBoundingClientRect().left + surface.views[3].el.getBoundingClientRect().width / 2 - surface.left - surface.W / 2)') < 2);
await c.js('history.back()'); await pageIs(1, 'the first page, sideways'); t.ok('and Back turns back', true);
await c.click('1 of 6'); await c.until(`document.querySelector('.contents input')`); await c.js(`document.querySelector('.contents input').focus()`); await c.type('5'); await c.key('Enter'); await pageIs(5); t.ok('a page number works there too', true);
await c.js('surface.across = false; surface.goTo(0)'); await pageIs(1); await settled();
// Loading the app again stays where you were, and an address with a page opens that page
await c.js('surface.goTo(4)'); await pageIs(5); await c.js('delete window.doc; delete window.surface; location.reload()'); await sleep(500); await c.until('window.doc && window.surface?.position()', 'the app again', 12000);
t.ok('opening the app again stays on the page you were on', await pageNow() === 5, await pageNow());
await c.js(`location.hash = '#/notebook/${summary}/' + doc.pages[1].id`); await pageIs(2); t.ok('an address with a page opens that page', true);
await c.js(`location.hash = '#/notebook/${summary}/gone'`); await c.until(`document.querySelector('.toast')`, 'a message'); t.ok('a page that is gone says so, and stays', (await toast()).includes('deleted') && await pageNow() === 2, await toast());

/* ---------- a link on a typed page ---------- */
await c.click('New page'); await c.until('window.layer?.view && window.page', 'the page'); await sleep(200); await c.js(`document.querySelector('.text-title').focus()`); await c.type('Formulas'); await c.js('document.activeElement.blur()');
const typed = await c.js('location.hash');
await c.click('Write by hand'); await sleep(300); await tool('Ballpoint'); await c.draw(wave(460, 330), 160); await sleep(200); await lasso(330); await c.click('More actions'); await c.click('Link to…'); await c.until(`document.querySelector('dialog[open] .picker button')`);
await c.js(`[...document.querySelectorAll('dialog .picker button')].find(b => b.textContent.startsWith('Summary')).click()`); await c.until(`document.querySelectorAll('.page-pick li').length === 6`); await c.click('Page 3'); await sleep(200);
await tool('Ballpoint'); await sleep(150); t.ok('handwriting on a typed page can be a link', await c.js(`document.querySelectorAll('.piece .links i').length`) === 1); await c.shot('finding-typed-link.png');
await tapFinger(540, 330); await c.until(`window.doc?.id === '${summary}' && location.hash.startsWith('#/notebook/')`, 'the notebook', 9000); await pageIs(3); t.ok('and a tap follows it', true);
await c.js('history.back()'); await c.until(`location.hash === ${JSON.stringify(typed)} && window.page`, 'the page again'); t.ok('and Back returns', true);

/* ---------- copying and moving pages ---------- */
await c.js(`location.hash = '#/notebook/${summary}'`); await c.until(`window.doc?.id === '${summary}' && window.surface?.position() && doc.ink(surface.position().page)`, 'the notebook'); await sleep(200);
const first = await c.js('doc.pages[0].id'), inkOf = id => store('strokes', `s.getAll().onsuccess = e => give(e.target.result.filter(i => i.page === '${id}').length)`);
await store('boxes', `s.put({ id: 'box1', page: '${first}', order: 1, x: 50, y: 600, w: 300, h: 40, text: 'typed', doc: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'typed' }] }] } })`);
await c.click('Pages'); await c.js(`[...document.querySelectorAll('.overview .choice button')][0].click()`); await sleep(150);
await c.click('Select'); await c.click('Choose page 1'); await c.click('Choose page 4'); await sleep(100); await c.shot('finding-choose.png');
t.ok('pages can be chosen', await c.js(`document.querySelector('.choosing span').textContent`) === '2 pages', await c.js(`document.querySelector('.choosing')?.textContent`));
await c.click('Copy to…'); await c.until(`document.querySelector('dialog[open] .picker button')`); await sleep(100); await c.shot('finding-send.png'); await c.click('New notebook…'); await c.until(`[...document.querySelectorAll('dialog[open]')].at(-1).querySelector('input[type=text], input:not([type])')`, 'the name'); await c.type('Revision'); await c.click('Create'); await c.until(`document.querySelector('.toast')?.textContent.includes('copied to')`, 'the message'); 
t.ok('it says where they went', (await toast()).startsWith('2 pages copied to "Revision"'), await toast()); await c.js(`document.querySelector('.toast button').click()`);
await c.until(`window.doc?.id !== '${summary}' && window.surface?.position() && doc.ink(surface.position().page)`, 'the new notebook'); await sleep(200); const copy = await c.js('doc.id');
t.ok('the copies are there with their ink', await c.js('doc.pages.length') === 2 && await ink() === 4, `${await c.js('doc.pages.length')} ${await ink()}`);
t.ok('and their typed text', await store('boxes', `s.getAll().onsuccess = e => give(e.target.result.filter(b => b.page === '${await c.js('doc.pages[0].id')}').length)`) === 1);
t.ok('links between copied pages lead to the copies', await linkOf(1) === await c.js('`#/notebook/${doc.id}/${doc.pages[1].id}`'), await linkOf(1));
// Moving
await c.js(`location.hash = '#/notebook/${summary}'`); await c.until(`window.doc?.id === '${summary}' && window.surface?.position() && doc.ink(surface.position().page)`, 'the notebook'); await sleep(250);
t.ok('the pages that were copied stayed', await c.js('doc.pages.length') === 6 && await inkOf(first) === 4);
await c.click('Pages'); await sleep(150); await c.click('Actions for page 1'); await c.click('Copy or move to a notebook…'); await c.click('Move to…'); await c.until(`document.querySelector('dialog[open] .picker button')`);
await c.js(`[...document.querySelectorAll('dialog .picker button')].find(b => b.textContent.startsWith('Mechanics')).click()`); await c.until(`document.querySelector('.toast')?.textContent.includes('moved to')`, 'the message');
const inBook = () => store('pages', `s.getAll().onsuccess = e => give(e.target.result.filter(p => p.notebook === '${book}').sort((a, b) => a.order - b.order).map(p => p.id).join())`).then(s => s.split(','));
t.ok('a moved page leaves this notebook and is the last of the other', await c.js('doc.pages.length') === 5 && (await inBook()).length === 101 && (await inBook()).at(-1) === first);
await c.click('Close pages'); await c.click('Undo'); await sleep(250);
t.ok('undo takes it back, with its ink', await c.js(`doc.pages.length === 6 && doc.pages[0].id === '${first}'`) && (await inBook()).length === 100 && await inkOf(first) === 4, `${await c.js('doc.pages.length')} ${(await inBook()).length} ${await inkOf(first)}`);
await c.click('Redo'); await sleep(250); t.ok('redo moves it again', await c.js('doc.pages.length') === 5 && (await inBook()).length === 101);
// A link to a page that was moved still finds it
await c.js(`location.hash = '#/notebook/${summary}/${first}'`); await c.until(`window.doc?.id === '${book}' && window.surface?.position() && doc.ink(surface.position().page)`, 'the notebook where it is now', 9000); await pageIs(101);
await sleep(200); t.ok('a link to a moved page still finds it, with its ink', await c.js(`doc.ink('${first}').length`) === 4, await c.js(`doc.ink('${first}').length`));
// Slides move with their PDF, also after the notebook they came from is deleted
await c.js('surface.goTo(0)'); await pageIs(1); await c.click('Pages'); await sleep(150); await c.click('Select'); await c.click('Choose page 2'); await c.click('Move to…'); await c.until(`document.querySelector('dialog[open] .picker button')`); await c.js(`[...document.querySelectorAll('dialog .picker button')].find(b => b.textContent.startsWith('Revision')).click()`); await c.until(`document.querySelector('.toast')?.textContent.includes('1 page moved to')`, 'the message'); await c.click('Close pages');
await c.js(`location.hash = '#/'`); await sleep(200); await c.click('Actions for Mechanics'); await c.click('Move to trash'); await sleep(100); await c.click('Trash'); await c.click('Empty trash'); await sleep(80); await c.click('Delete forever'); await sleep(500);
await c.js(`location.hash = '#/notebook/${copy}'`); await c.until(`window.doc?.id === '${copy}' && window.surface?.position() && doc.ink(surface.position().page)`, 'the notebook with the slide'); await c.js('surface.goTo(2)'); await pageIs(3); await settled();
t.ok('a moved slide still shows after its first notebook is deleted', await c.js(`(() => { const v = surface.views[2], d = v.canvas.getContext('2d').getImageData(Math.round(830 * v.res), Math.round(420 * v.res), 1, 1).data; return [d[0], d[1], d[2]].join(); })()`) === '33,117,201');

/* ---------- how it looks: dark, upright and on a phone ---------- */
await c.js(`doc.setMark(doc.pages[0].id, 'A bookmark with quite a long name that does not fit on one line'); surface.jumpTo({ page: doc.pages[0].id, offset: 18 }); 0`);
await c.js(`document.documentElement.dataset.theme = 'dark'`); await c.click('Pages'); await c.js(`[...document.querySelectorAll('.overview .choice button')][1].click()`); await sleep(300); await c.shot('finding-dark.png'); await c.js(`delete document.documentElement.dataset.theme`);
for (const [w, h] of [[820, 1180], [390, 780]]) {
  await c.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 2, mobile: false }); await sleep(400); await c.shot(`finding-${w}-contents.png`);
  t.ok(`nothing sticks out at ${w} px`, await c.js(`document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('.overview button, .overview input, .topbar button')].filter(e => e.offsetParent).every(e => { const r = e.getBoundingClientRect(); return r.left >= -1 && r.right <= innerWidth + 1; })`), await c.js(`[...document.querySelectorAll('.overview button, .overview input, .topbar button')].filter(e => e.offsetParent && (e.getBoundingClientRect().right > innerWidth + 1 || e.getBoundingClientRect().left < -1)).map(e => e.getAttribute('aria-label') ?? e.textContent).join()`));
  await c.js(`[...document.querySelectorAll('.overview .choice button')][0].click()`); await sleep(300); await c.shot(`finding-${w}-pages.png`); await c.js(`[...document.querySelectorAll('.overview .choice button')][1].click()`);
}
const failed = t.done(c.errors); await c.close(); process.exit(failed ? 1 : 0);
