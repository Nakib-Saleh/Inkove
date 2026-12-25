// Databases together with the rest of the app: a row as a page, a database inside a page, the sidebar, search, the trash, copies, and small and dark screens.
import { checks, open, sleep } from './chrome.mjs';
const c = await open(process.argv[2]), t = checks('databases-pages');
process.on('uncaughtException', async e => { console.log(e.stack); await c.shot('base-pages-failed.png'); t.done(c.errors); process.exit(1); });
const at = async sel => { const p = await c.center(sel); if (!p) throw new Error(`Not there: ${sel}`); await c.mouse('mousePressed', p[0], p[1]); await c.mouse('mouseReleased', p[0], p[1]); await sleep(90); };
const is = async (what, got, want) => { const g = await got; t.ok(what, JSON.stringify(g) === JSON.stringify(want), `got ${JSON.stringify(g)}, wanted ${JSON.stringify(want)}`); };
const value = (row, kind) => c.js(`(() => { const r = [...document.querySelectorAll('.base-rows .base-row')].find(r => r.textContent.includes(${JSON.stringify(row)})); return r?.querySelector('.k-${kind}')?.getAttribute('aria-label').replace(/^[^:]*: /, ''); })()`);
const tree = () => c.js(`[...document.querySelectorAll('.tree a')].map(a => a.textContent)`), hash = () => c.js('location.hash');
const doc = () => c.js('page.view.state.doc.toString()');

/* ---------- a database inside a page ---------- */
await c.click('New page'); await c.until('window.page && window.layer?.view', 'the new page'); await sleep(150);
await c.type('Autumn term'); await c.key('Enter'); await c.type('Everything for this term'); await c.key('Enter');
const page = await c.js('page.id');
for (const ch of '/databa') await c.type(ch); await sleep(80); await c.key('Enter');
await c.until(`document.querySelector('.base-block .base-table')`, 'the database in the page'); await sleep(250);
await c.type('Assignments'); await c.key('Enter'); await sleep(80);
await is('/database puts a database in the page', doc(), 'doc(paragraph("Everything for this term"), page, paragraph)');
await at('.base-new button');
for (const n of ['Essay', 'Lab report', 'Quiz']) { await c.type(n); await c.key('Enter'); await sleep(50); } await c.key('Escape');
await is('typing in it does not type in the page', doc(), 'doc(paragraph("Everything for this term"), page, paragraph)');
const cell = (row, kind, block = 0) => `([...document.querySelectorAll('.base-table')[${block}].querySelectorAll('.base-rows .base-row')].find(r => r.textContent.includes(${JSON.stringify(row)})).querySelector('.k-${kind}'))`;
await at(cell('Essay', 'choice')); await c.click('Doing'); await sleep(100);
await is('its cells can be changed right there', value('Essay', 'choice'), 'Doing');
await c.shot('base-6-in-page.png');
const base = await c.js(`(() => { let id; page.view.state.doc.descendants(n => { if (n.type.name === 'page') id = n.attrs.id; }); return id; })()`);
await c.js(`document.querySelector('.tree .twist[aria-expanded=false]')?.click()`); await sleep(80);
await is('in the sidebar it is under the page, without its rows', tree(), ['Autumn term', 'Assignments']);
await sleep(700); await c.js('location.reload()'); await c.until(`document.querySelectorAll('.base-block .base-rows .base-row').length === 3`, 'the page again with its database', 15000); await sleep(200);
await is('it is still there after opening the app again', value('Essay', 'choice'), 'Doing');
await c.click('Board'); await sleep(200); await c.shot('base-7-board-in-page.png'); await c.click('Calendar'); await sleep(200); await c.shot('base-8-calendar-in-page.png'); await c.click('Table'); await sleep(100);

/* ---------- a row as a page ---------- */
await c.click('Open Essay'); await c.until(`document.querySelector('.text-title')?.value === 'Essay' && document.querySelector('.detail-row')`, 'the page of the row'); await sleep(250);
await is('a row opens as a page with its details', c.js(`[...document.querySelectorAll('.detail-row')].map(r => r.textContent)`), ['StatusDoing', 'DateEmpty']);
await at(`([...document.querySelectorAll('.detail-value')][1])`); await c.click('Today'); await sleep(100);
await is('they can be changed there', c.js(`document.querySelectorAll('.detail-value')[1].textContent`), 'Today');
await c.click('Add a detail'); await c.click('Text'); await sleep(100); await at(`([...document.querySelectorAll('.detail-value')][2])`); await c.type('Room 4'); await c.key('Enter'); await sleep(100);
await c.js(`page.focus()`); await c.type('Draft of the essay'); await sleep(100);
{ const [x, y] = await c.js(`(() => { const r = document.querySelector('.typed').getBoundingClientRect(); return [r.left + 40, r.bottom + 90]; })()`); await c.draw(u => [x + 160 * u, y + 14 * Math.sin(u * 9)], 200); await sleep(400); }
await is('and it is written in like any page', doc(), 'doc(paragraph("Draft of the essay"), ink)');
await c.shot('base-9-row.png');
await c.click('Back to Assignments'); await c.until(`document.querySelector('.text-title')?.value === 'Autumn term'`, 'the page it came from'); await c.until(`document.querySelector('.base-block .base-row [aria-label="Text: Room 4"]')`, 'the detail in the table');
t.ok('back goes to where it was opened, and the table has the new detail', true);
await sleep(900);

/* ---------- full size, deleting the block, undo ---------- */
await c.click('Open the database'); await c.until(`document.querySelector('.base-full .base-table')`, 'its own screen'); await sleep(200); await is('it opens in full size', hash(), `#/base/${base}`);
await c.js(`history.back()`); await c.until(`document.querySelector('.base-block .base-table')`, 'the page'); await sleep(300);
await c.js(`page.focus()`); await sleep(60);
await c.js(`(() => { const v = page.view, S = Object.getPrototypeOf(v.state.selection.constructor); let p; v.state.doc.descendants((n, pos) => { if (n.type.name === 'page') p = pos; }); v.dispatch(v.state.tr.setSelection(S.fromJSON(v.state.doc, { type: 'node', anchor: p }))); v.focus(); })()`);
await c.key('Backspace'); await sleep(200);
await is('deleting the block takes it out of the page', doc(), 'doc(paragraph("Everything for this term"), paragraph)');
await is('and keeps the database under the page', tree(), ['Autumn term', 'Assignments']);
t.ok('also in the list of what is inside', await c.js(`[...document.querySelectorAll('.inside-list a')].some(a => a.textContent === 'Assignments' && a.getAttribute('href') === '#/base/${base}')`));
await c.click('Undo'); await c.until(`document.querySelectorAll('.base-block .base-row').length > 3`, 'the block back with undo'); t.ok('undo brings the block back', true);

/* ---------- a copy of the block, and read mode ---------- */
await c.js(`(() => { const v = page.view, n = v.state.schema.nodes.page.create({ id: '${base}' }); v.dispatch(v.state.tr.insert(v.state.doc.content.size, n)); })()`); await c.until(`document.querySelectorAll('.base-block .base-table').length === 2`, 'the second block');
await at(cell('Lab report', 'choice')); await c.click('Done'); await sleep(150);
await is('two blocks show the same database', c.js(`[${cell('Lab report', 'choice')}.textContent, ${cell('Lab report', 'choice', 1)}.textContent]`), ['Done', 'Done']);
await c.js(`(() => { const v = page.view, d = v.state.doc; v.dispatch(v.state.tr.delete(d.content.size - 1, d.content.size)); })()`); await sleep(100);
await c.click('Read mode: the pen only scrolls'); await sleep(200);
t.ok('in read mode nothing in it can be changed', await c.js(`!document.querySelector('.base-block .base-new, .base-block .base-tools, .base-block .base-grip, .base-block input')`)); await c.click('Stop reading, and write again'); await sleep(200);

/* ---------- search, copies, moving, the trash ---------- */
await c.click('Search'); await is('without words, search does not list the rows', c.js(`[...document.querySelectorAll('.search .picker button')].some(b => b.textContent.includes('Quiz'))`), false);
await c.type('quiz'); await c.until(`[...document.querySelectorAll('.search .picker button')].some(b => b.textContent.includes('Quiz') && b.textContent.includes('Assignments'))`, 'the row, with its database'); t.ok('search finds a row and says where it is', true);
await c.js(`(() => { const i = document.querySelector('.search input'); i.select(); })()`); await c.type('room 4'); await c.until(`[...document.querySelectorAll('.search .picker button')].some(b => b.textContent.includes('Essay'))`, 'a row by its details'); t.ok('and by its details', true); await c.shot('base-10-search.png'); await c.key('Escape'); await c.key('Escape'); await c.until(`!document.querySelector('dialog[open]')`, 'search to close');
await c.js(`location.hash = '#/base/${base}'`); await c.until(`document.querySelector('.base-full .base-table')`, 'the database');
await c.click('Database actions'); await c.click('Duplicate'); await c.until(`[...document.querySelectorAll('.tree a')].some(a => a.textContent === 'Assignments (copy)')`, 'the copy'); 
const copy = await c.js(`[...document.querySelectorAll('.tree a')].find(a => a.textContent === 'Assignments (copy)').getAttribute('href')`);
await c.js(`location.hash = '${copy}'`); await c.until(`document.querySelectorAll('.base-rows .base-row').length === 3`, 'the rows of the copy'); await is('a copy has the rows and their details', value('Lab report', 'choice'), 'Done');
await c.click('Database actions'); await c.click('Move to trash'); await sleep(300); await is('a database goes to the trash', tree(), ['Autumn term', 'Assignments']);
await c.js(`location.hash = '#/base/${base}'`); await c.until(`document.querySelectorAll('.base-rows .base-row').length === 3`, 'the first one');
await c.click('Actions for Quiz'); await c.click('Move to trash'); await sleep(150); await is('a row goes to the trash', c.js(`document.querySelectorAll('.base-rows .base-row').length`), 2);
await c.js(`location.hash = '#/trash'`); await sleep(250); await c.shot('base-11-trash.png');
t.ok('the trash shows both, and where the row was', await c.js(`(() => { const l = [...document.querySelectorAll('.rows li')].map(x => x.textContent); return l.some(x => x.includes('Assignments (copy)')) && l.some(x => x.includes('Quiz') && x.includes('Assignments')); })()`), await c.js(`[...document.querySelectorAll('.rows li')].map(x => x.textContent).join(' / ')`));
await c.js(`[...document.querySelectorAll('.rows li')].find(x => x.textContent.includes('Quiz')).querySelector('button').click()`); await sleep(150);
await c.js(`location.hash = '#/base/${base}'`); await c.until(`document.querySelectorAll('.base-rows .base-row').length === 3`, 'the row back in the database'); t.ok('a row comes back from the trash', true);
await c.click('Database actions'); await c.click('Export as Markdown'); await c.until(`document.querySelector('dialog [role=status]')?.textContent.includes('ready')`, 'the file'); t.ok('it can be exported', await c.js(`document.querySelector('dialog [role=status]').textContent.includes('.zip')`)); await c.click('Cancel');
await c.js(`location.hash = '#/'`); await sleep(300); await c.click('New database'); await c.until(`document.querySelector('.base-full .base-table')`, 'a new one'); await sleep(150); await c.type('Books'); await c.key('Enter'); await sleep(100); await c.js(`location.hash = '#/'`); await sleep(300); await c.shot('base-12-library.png');
await is('the library shows databases and pages, not rows', c.js(`[...document.querySelectorAll('.shelf-grid li:not(.is-folder)')].map(l => l.querySelector('.caption strong').textContent)`), ['Autumn term', 'Books']);

/* ---------- the database is deleted while a page of it is open ---------- */
const actions = name => c.js(`[...document.querySelectorAll('.tree .more')].find(b => b.getAttribute('aria-label') === 'Actions for ${name}').click()`);
await c.js(`location.hash = '#/base/${base}'`); await c.until(`document.querySelector('.base-full .base-table')`, 'the database'); await c.click('Open Essay'); await c.until(`window.page && document.querySelector('.text-title')?.value === 'Essay' && document.querySelector('.detail-row')`, 'the page of the row'); await sleep(200);
const row = await c.js('page.id'); await c.js('page.focus()'); await c.type('A last line. ');
await actions('Assignments'); await c.click('Move to trash'); await c.until(`document.querySelector('.text-title')?.value === 'Autumn term' && document.querySelector('.typed .page-link')`, 'the page around it');
await is('the page around a deleted database says where it is', c.js(`document.querySelector('.typed .page-link').textContent`), 'Assignments (in the trash)');
await c.js(`page.focus()`); await c.type('Still works. '); await sleep(700); t.ok('and can be used as before', (await doc()).includes('Still works. ') && /, page|\(page/.test(await doc()), await doc());
await c.js(`[...document.querySelectorAll('.toast button')].find(b => b.textContent === 'Undo').click()`); await c.until(`document.querySelectorAll('.base-block .base-rows .base-row').length === 3`, 'the database back in the page');
await c.js(`location.hash = '#/page/${row}'`); await c.until(`window.page?.id === '${row}' && document.querySelector('.detail-row')`, 'the page of the row again'); await sleep(200);
t.ok('undo brings both back, with what was just typed and the details', (await c.js('page.view.state.doc.textContent')).includes('A last line. ') && await c.js(`document.querySelector('.detail-row').textContent`) === 'StatusDoing', await doc());
// One page can be taken out of the trash while its database stays there.
await c.click('Page actions'); await c.click('Move to trash'); await c.until(`location.hash === '#/base/${base}' && document.querySelectorAll('.base-rows .base-row').length === 2`, 'the database, without the page'); t.ok('deleting a page from inside it goes back to its database', true);
await c.click('Database actions'); await c.click('Move to trash'); await sleep(200); await c.js(`location.hash = '#/trash'`); await sleep(250);
const back = n => c.js(`[...document.querySelectorAll('.rows li')].find(x => x.querySelector('span').firstChild.textContent === '${n}').querySelector('button').click()`);
await back('Essay'); await sleep(150); await c.js(`location.hash = '#/page/${row}'`); await c.until(`window.page?.id === '${row}'`, 'the page without its database'); await sleep(200);
await c.js('page.focus()'); await c.type('On its own. '); await sleep(100); t.ok('a page works without its database', (await c.js('page.view.state.doc.textContent')).includes('On its own. A last line. ') || (await c.js('page.view.state.doc.textContent')).includes('On its own. '), await doc());
await is('it is in the library then', c.js(`[...document.querySelectorAll('.tree > li > .tree-row a')].map(a => a.textContent).includes('Essay')`), true);
await c.js(`location.hash = '#/trash'`); await sleep(250); await back('Assignments'); await sleep(150);
await actions('Essay'); await c.click('Move to…'); await c.until(`document.querySelector('dialog[open] .picker')`, 'the places'); await c.js(`[...document.querySelectorAll('dialog[open] .picker button')].find(b => b.textContent === 'Assignments').click()`); await sleep(200);
await c.js(`location.hash = '#/base/${base}'`); await c.until(`document.querySelectorAll('.base-rows .base-row').length === 3`, 'the page back in its database'); await is('back in the database it has its details again', value('Essay', 'choice'), 'Doing');

/* ---------- a change of the line above the block comes from another device ---------- */
await c.js(`location.hash = '#/page/${page}'`); await c.until(`window.page?.id === '${page}' && document.querySelector('.base-block .base-table')`, 'the page'); await sleep(200);
await c.js(`(() => { page.focus(); const v = page.view, S = Object.getPrototypeOf(v.state.selection.constructor); v.dispatch(v.state.tr.setSelection(S.fromJSON(v.state.doc, { type: 'text', anchor: 4, head: 4 }))); const d = v.state.doc.toJSON(); d.content[0].content = [{ type: 'text', text: 'Not from here' }]; page.remote({ doc: d, jots: [] }, 'line.other'); })()`);
await c.type('X'); await is('then the cursor stays in its line, and typing does not replace the block', c.js(`page.view.state.doc.firstChild.textContent + ' ' + page.view.state.doc.child(1).type.name`), 'NotX from here page');

/* ---------- a version from a newer Inkove ---------- */
await c.js(`location.hash = '#/page/${page}'`); await c.until(`window.page?.id === '${page}' && document.querySelector('.base-block .base-table')`, 'the page'); await sleep(200);
await c.js(`page.focus()`); await c.type('typed just now'); await c.js(`window.before = page; page.remote({ doc: { type: 'doc', content: [{ type: 'from_the_future' }] }, jots: [] }, 'later.other')`);
await c.until(`window.page !== window.before && window.page.id === '${page}'`, 'the page opened again'); await sleep(200);
t.ok('blocks it does not know are never saved over, and what was typed stays', (await c.js('page.view.state.doc.textContent')).includes('typed just now'), await doc());

/* ---------- small and dark ---------- */
const size = async (width, height) => { await c.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: false }); await sleep(300); };
const wide = () => c.js(`document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('.base-bar, .base-top, .topbar')].every(e => e.getBoundingClientRect().right <= innerWidth + 1)`);
await c.js(`document.documentElement.dataset.theme = 'dark'`);
for (const [w, h] of [[820, 1180], [390, 780]]) {
  await size(w, h); if (await c.js(`!!document.querySelector('.shade')`)) { await c.js(`document.querySelector('.shade').click()`); await sleep(200); }
  await c.js(`location.hash = '#/base/${base}'`); await c.until(`document.querySelector('.base-full .base-table')`, 'the database'); await sleep(200); t.ok(`the table fits at ${w}`, await wide()); await c.shot(`base-${w}-table.png`);
  await c.click('Board'); await sleep(200); t.ok(`the board fits at ${w}`, await wide()); await c.shot(`base-${w}-board.png`);
  await c.click('Calendar'); await sleep(200); t.ok(`the calendar fits at ${w}`, await wide()); await c.shot(`base-${w}-calendar.png`); await c.click('Table');
  await c.js(`location.hash = '#/page/${page}'`); await c.until(`document.querySelector('.base-block .base-table')`, 'the page'); await sleep(300); await c.shot(`base-${w}-page.png`);
}
const failed = t.done(c.errors); await c.close(); process.exit(failed ? 1 : 0);
