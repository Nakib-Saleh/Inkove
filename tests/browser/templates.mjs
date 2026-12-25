// Templates: saving a page or a notebook as one, starting from one in two taps, and the ones that come with the app.
import { checks, open, sleep } from './chrome.mjs';
const url = process.argv[2], t = checks('templates');
let c = await open(url);
const fail = async e => { console.log(e.stack ?? e); await c.shot('templates-failed.png'); t.done(c.errors); process.exit(1); };
process.on('uncaughtException', fail); process.on('unhandledRejection', fail);
const doc = () => c.js('page.view.state.doc.toString()'), title = () => c.js(`document.querySelector('.text-title')?.value`);
const write = async s => { for (const ch of s) await c.type(ch); await sleep(60); };
const ready = what => c.until('window.page && window.layer?.view && !page.view.isDestroyed', what), fresh = () => c.js('window.page = null; window.layer = null');
const tap = async label => { await c.until(c.byLabel(label), `"${label}" on screen`); await c.js(`${c.byLabel(label)}.scrollIntoView({ block: 'nearest' })`); const at = await c.center(c.byLabel(label)); await c.touchAt('touchStart', at); await c.touchAt('touchEnd'); await sleep(120); };
const cards = () => c.js(`[...document.querySelectorAll('dialog.templates .card')].map(x => x.getAttribute('aria-label'))`), tree = () => c.js(`[...document.querySelectorAll('.tree a')].map(x => x.textContent.trim())`);
const day = await c.js(`new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'short' })`), stored = store => c.js(`new Promise(r => { const q = indexedDB.open('interleaf'); q.onsuccess = () => { q.result.transaction('${store}').objectStore('${store}').getAll().onsuccess = e => { q.result.close(); r(e.target.result); }; }; })`);
const inTitle = () => c.js(`document.activeElement === document.querySelector('.text-title') && document.activeElement.selectionStart === document.activeElement.value.length`);
await c.js(`localStorage.setItem('sidebar', 'shown')`);

/* ---------- a page with your own headings ---------- */
await c.click('New page'); await ready('a page'); await sleep(120); await c.js(`document.querySelector('.text-title').focus()`); await write('Calculus lecture'); await c.key('Enter');
await write('## Theorems'); await c.key('Enter'); await write('Proof idea here'); await c.key('Enter'); await write('## Exam hints'); await sleep(100);
const from = await c.js('page.id');
const p = await c.js(`(() => { const r = document.querySelectorAll('.typed p')[0].getBoundingClientRect(); return [r.left, r.bottom]; })()`);
await c.draw(c.line(p[0], p[1] - 4, p[0] + 90, p[1] - 3), 160); await sleep(700);
await c.click('Page actions'); await c.click('Save as template'); await c.until(`document.querySelector('.toast')?.textContent.includes('is now under Templates')`, 'the message');
t.ok('a template is not among the pages', JSON.stringify(await tree()) === '["Calculus lecture"]', JSON.stringify(await tree()));
const made = (await stored('items')).find(i => i.template);
t.ok('it is a copy with everything in it', !!made && made.id !== from && (await stored('docs')).find(d => d.id === made.id)?.jots?.length === 1, JSON.stringify(made));

/* ---------- two taps ---------- */
await c.click('All notes'); await sleep(150); await fresh();
await tap('New'); await tap('New from template'); await c.until(`document.querySelector('dialog.templates .card')`, 'the templates'); await sleep(200);
t.ok('your own come first, then five to start from', JSON.stringify(await cards()) === JSON.stringify(['Calculus lecture', 'Lecture notes', 'Weekly plan', 'Assignment', 'Lab report', 'Reading notes']), JSON.stringify(await cards()));
await c.shot('templates-1-gallery.png');
await tap('Calculus lecture'); await ready('the new page'); await sleep(250);
t.ok('two taps make a page with your own headings', await doc() === 'doc(heading("Theorems"), paragraph("Proof idea here"), heading("Exam hints"))', await doc());
t.ok('it has the name and the date, with the cursor in the title', await title() === `Calculus lecture, ${day}` && await inTitle(), await title());
t.ok('the handwriting comes along', await c.js('layer.areas.length === 1 && layer.areas[0].strokes.length === 1'));
await c.shot('templates-2-page.png');
const copy = await c.js('page.id'); t.ok('it is an ordinary page', !(await stored('items')).find(i => i.id === copy).template && (await tree()).length === 2, JSON.stringify(await tree()));
await write(' 7'); await c.key('Enter'); await write('New text '); await sleep(700);

/* ---------- not where pages are ---------- */
await c.click('Search'); await sleep(200); await c.type('Theorems'); await sleep(500);
const found = await c.js(`[...document.querySelectorAll('dialog.search .picker button')].map(x => x.textContent)`);
t.ok('search does not show templates', found.length > 0 && found.filter(x => x.includes('Calculus lecture')).length === 2, JSON.stringify(found)); await c.key('Escape'); await c.key('Escape'); await sleep(100);
await c.js('page.focus(); page.end()'); await write(' [[calc'); await sleep(120);
const offered = (await c.js(`[...document.querySelectorAll('.blocks[aria-label="Link to"] button span')].map(x => x.textContent)`)).filter(x => x.startsWith('Calculus')); t.ok('nor does the list of links', offered.length === 1 && offered[0] === 'Calculus lecture', JSON.stringify(offered));
await c.key('Escape'); for (let i = 0; i < 7; i++) await c.key('Backspace');

/* ---------- changing one ---------- */
await c.click('New from template'); await c.click('Change Calculus lecture'); await sleep(80); await c.shot('templates-3-change.png'); await fresh(); await c.click('Open to change it'); await ready('the template'); await sleep(200);
t.ok('a template opens like a page, under Templates', await c.js('page.id') === made.id && (await c.js(`document.querySelector('.crumbs').textContent`)) === 'Templates/Calculus lecture', await c.js(`document.querySelector('.crumbs').textContent`));
await c.js('page.focus(); page.end()'); await c.key('Enter'); await write('Homework'); await sleep(800); await c.shot('templates-4-edit.png');
await c.click('Templates'); await c.click('Change Calculus lecture'); await c.click('Rename'); await c.until(`document.querySelector('dialog.small input, dialog form input')`, 'the name'); await c.type('My lecture'); await c.key('Enter'); await sleep(250);
t.ok('it can be renamed', (await cards())[0] === 'My lecture', JSON.stringify(await cards()));
await fresh(); await c.click('My lecture'); await ready('a page from the changed one'); await sleep(200);
t.ok('new pages have the change, the earlier one does not', (await doc()).includes('Homework') && await title() === `My lecture, ${day}` && !JSON.stringify((await stored('docs')).find(d => d.id === copy)).includes('Homework'), await doc());

/* ---------- inside a page, from the / menu ---------- */
const host = await c.js('page.id'); await c.js('page.focus(); page.end()'); await c.key('Enter'); await write('/template'); await sleep(120); await fresh(); await c.key('Enter');
await c.until(`document.querySelector('dialog.templates')`, 'the templates from the menu'); await c.click('Assignment'); await ready('the page inside'); await sleep(300);
t.ok('/ makes a page from a template inside this one', await title() === 'Assignment' && (await stored('items')).find(i => i.title === 'Assignment').parent === host, await title());
await c.js(`window.page = null; location.hash = '#/page/${host}'`); await ready('the page around it'); await sleep(700);
t.ok('and shows it in the text', (await doc()).includes('page') && await c.js(`document.querySelector('.typed').textContent.includes('Assignment')`), await doc());

/* ---------- a notebook ---------- */
await c.js(`localStorage.setItem('sidebar', 'shown')`); await c.click('New notebook'); await c.until('window.doc && doc.ink(doc.pages[0].id)', 'a notebook'); await c.click('Notebook name'); await c.type('Graph pad'); await c.key('Enter');
await c.draw(u => [560 + 200 * u, 300 + 20 * Math.sin(u * 9)], 200); await sleep(500); const book = await c.js('doc.id');
await c.click('Notebook actions'); await c.click('Save as template'); await sleep(300); await c.click('New from template'); await sleep(200);
t.ok('a notebook can be a template too', (await cards()).slice(0, 2).join() === 'Graph pad,My lecture', JSON.stringify(await cards()));
await c.js('window.doc = null'); await c.click('Graph pad'); await c.until('window.doc && doc.ink(doc.pages[0].id)', 'the new notebook'); await sleep(200);
t.ok('and starts a notebook with the same page', await c.js(`doc.id !== '${book}' && doc.ink(doc.pages[0].id).length === 1`) && (await tree()).includes(`Graph pad, ${day}`), JSON.stringify(await tree()));

/* ---------- deleting, and what is saved ---------- */
await c.click('New from template'); await c.click('Change My lecture'); await c.click('Delete'); await sleep(200); await c.js(`document.querySelector('.toast button').click()`); await sleep(200);
await c.click('New from template'); await sleep(150); t.ok('deleting one can be undone', (await cards())[1] === 'My lecture', JSON.stringify(await cards()));
await c.click('Change My lecture'); await c.click('Delete'); await sleep(200); await c.js('location.reload()'); await c.until(`document.querySelector('.tree')`, 'the app again', 15000); await sleep(300);
await c.click('New from template'); await sleep(250); t.ok('after a reload the others are still there', (await cards()).slice(0, 2).join() === 'Graph pad,Lecture notes', JSON.stringify(await cards()));
t.ok('nothing of it changed among the pages', !(await tree()).some(x => x === 'My lecture' || x === 'Graph pad' && (x.template)), JSON.stringify(await tree()));

/* ---------- the ones that come with the app ---------- */
for (const [i, n] of ['Lecture notes', 'Weekly plan', 'Assignment', 'Lab report', 'Reading notes'].entries()) {
  if (i) { await c.click('New from template'); await sleep(150); }
  await fresh(); await c.click(n); await ready(n); await sleep(350); await c.shot(`templates-5-${i}.png`);
  const d = await doc();
  t.ok(`"${n}" is a full page, ready to name`, d.includes('table(') && d.split('heading(').length > 3 && await inTitle() && !await c.js(`!!document.querySelector('.typed .code, .typed code[data-html]')`), d.slice(0, 200));
}
await c.close();

/* ---------- other sizes, and dark ---------- */
const errors = [...c.errors];
for (const [w, h] of [[820, 1180], [390, 780]]) {
  c = await open(url, { width: w, height: h, dark: w === 820 }); await c.js(`localStorage.setItem('sidebar', 'hidden')`); await sleep(200);
  await c.shot(`templates-6-${w}-empty.png`); await c.click('New from template'); await c.until(`document.querySelector('dialog.templates .card')`, 'the templates'); await sleep(250); await c.shot(`templates-6-${w}.png`);
  t.ok(`the window fits ${w} px`, await c.js(`(() => { const d = document.querySelector('dialog.templates'), r = d.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && d.scrollWidth <= d.clientWidth + 1 && [...d.querySelectorAll('.card, .icon')].every(b => { const k = b.getBoundingClientRect(); return k.width >= 40 && k.height >= 40; }); })()`));
  await fresh(); await c.click('Weekly plan'); await ready('a page'); await sleep(300); await c.js(`page.focus(); page.end()`); await write(' @'); await sleep(150); await c.shot(`templates-7-${w}-page.png`);
  t.ok(`the list of links fits ${w} px`, await c.js(`(() => { const r = document.querySelector('.blocks')?.getBoundingClientRect(); return !!r && r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight; })()`));
  errors.push(...c.errors); if (w === 820) await c.close();
}
const failed = t.done(errors); await c.close(); process.exit(failed ? 1 : 0);
