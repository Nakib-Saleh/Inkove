// Links and templates together with databases: rows in the list of links, "Linked from", and copies that have a database of their own.
import { checks, open, sleep } from './chrome.mjs';
const c = await open(process.argv[2]), t = checks('links-databases');
const fail = async e => { console.log(e.stack ?? e); await c.shot('links-databases-failed.png'); t.done(c.errors); process.exit(1); };
process.on('uncaughtException', fail); process.on('unhandledRejection', fail);
const is = async (what, got, want) => { const g = await got; t.ok(what, JSON.stringify(g) === JSON.stringify(want), `got ${JSON.stringify(g)}, wanted ${JSON.stringify(want)}`); };
const at = async sel => { const p = await c.center(sel); if (!p) throw new Error(`Not there: ${sel}`); await c.mouse('mousePressed', p[0], p[1]); await c.mouse('mouseReleased', p[0], p[1]); await sleep(90); };
const write = async s => { for (const ch of s) await c.type(ch); await sleep(60); };
const title = () => c.js(`document.querySelector('.text-title')?.value`), hash = () => c.js('location.hash');
const page = what => c.until('window.page && window.layer?.view && !page.view.isDestroyed', what), fresh = () => c.js('window.page = null; window.layer = null');
const go = async (to, what = to) => { await fresh(); await c.js(`location.hash = ${JSON.stringify(to)}`); await page(what); await sleep(250); };
const newPage = async name => { await fresh(); await c.click('New page'); await page(name); await sleep(120); await c.js(`document.querySelector('.text-title').focus()`); await write(name); await c.key('Enter'); await sleep(60); return c.js('page.id'); };
const menu = () => c.js(`[...document.querySelectorAll('.blocks[aria-label="Link to"] button')].map(x => x.innerText.replace(/\\s+/g, ' ').trim())`), names = () => c.js(`[...document.querySelectorAll('.typed .ref')].map(x => x.textContent)`);
const stored = store => c.js(`new Promise(r => { const q = indexedDB.open('interleaf'); q.onsuccess = () => { q.result.transaction('${store}').objectStore('${store}').getAll().onsuccess = e => { q.result.close(); r(e.target.result); }; }; })`);
const cards = () => c.js(`[...document.querySelectorAll('dialog.templates .card')].map(x => x.getAttribute('aria-label'))`), tree = () => c.js(`[...document.querySelectorAll('.tree a')].map(x => x.textContent.trim())`);
const shownIn = async id => { const d = (await stored('docs')).find(d => d.id === id), out = []; const walk = n => { if (n.type === 'page') out.push(n.attrs.id); for (const m of n.marks ?? []) if (m.type === 'link') out.push(m.attrs.href); n.content?.forEach(walk); }; walk(d.doc); return out; };
const value = name => c.js(`[...document.querySelectorAll('.base-rows .base-row')].find(r => r.textContent.includes(${JSON.stringify(name)}))?.querySelector('.k-choice')?.textContent`);
const card = name => at(`(document.querySelector('dialog.templates .card[aria-label="${name}"]'))`);
const day = await c.js(`new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'short' })`);
await c.js(`localStorage.setItem('sidebar', 'shown')`);

/* ---------- a page with a database in it, and a page that links to a row ---------- */
const plan = await newPage('Term plan');
await write('/databa'); await sleep(80); await c.key('Enter'); await c.until(`document.querySelector('.base-block .base-table')`, 'the database in the page'); await sleep(250);
await c.type('Assignments'); await c.key('Enter'); await sleep(80); await at('.base-new button');
for (const n of ['Essay', 'Lab report']) { await c.type(n); await c.key('Enter'); await sleep(50); } await c.key('Escape'); await sleep(100);
await at(`([...document.querySelectorAll('.base-rows .base-row')].find(r => r.textContent.includes('Essay')).querySelector('.k-choice'))`); await c.click('Doing'); await sleep(700);
const items = await stored('items'), base = items.find(i => i.kind === 'base').id, essay = items.find(i => i.title === 'Essay').id;
const sum = await newPage('Summary');
await write('See [['); await sleep(100); { const m = await menu(); t.ok('the list has databases but not their rows', m.some(x => x.startsWith('Assignments')) && !m.some(x => /Essay|Lab report/.test(x)), JSON.stringify(m)); }
await write('ess'); await sleep(80); await is('a row shows when it is looked for, with its database', menu(), ['Essay Term plan / Assignments', 'New page “ess”']); await c.shot('links-db-1-row.png');
await c.key('Enter'); await sleep(80); await write('in [[assi'); await c.key('Enter'); await sleep(700);
await is('rows and databases are links like others', shownIn(sum), [`#/page/${essay}`, `#/base/${base}`]); await is('with their names', names(), ['Essay', 'Assignments']);

/* ---------- opening them, one way back, and "Linked from" ---------- */
const backs = () => c.js(`[...document.querySelectorAll('.topbar [aria-label^="Back to"]')].map(b => b.getAttribute('aria-label'))`);
await fresh(); await at(`(document.querySelectorAll('.typed .ref')[0])`); await page('the row'); await c.until(`document.querySelector('.detail-row')`, 'its details'); await sleep(250);
await is('a link opens the row as a page', title(), 'Essay'); await is('with one way back', backs(), ['Back to "Summary"']);
await c.until(`document.querySelector('.linked strong')`, 'Linked from'); await is('the row shows what links to it', c.js(`document.querySelector('.linked a').innerText.replace(/\\s+/g, ' ').trim()`), 'Summary See Essay in Assignments'); await c.shot('links-db-2-row-page.png');
await c.js('page.focus()'); await write('Part of [[term'); await c.key('Enter'); await sleep(900);
await fresh(); await c.click('Back to "Summary"'); await page('the summary again'); await sleep(250); await is('and it goes back', title(), 'Summary');
await at(`(document.querySelectorAll('.typed .ref')[1])`); await c.until(`document.querySelector('.base-full .base-table')`, 'the database'); await sleep(200); await is('a link opens a database', hash(), `#/base/${base}`);
await c.click('Database actions'); await c.click('Linked from…'); await c.until(`document.querySelector('dialog .linked strong')`, 'the list'); await is('its menu has what links to it, without the page it is in', c.js(`[...document.querySelectorAll('dialog .linked strong')].map(x => x.textContent)`), ['Summary']); await c.click('Done'); await sleep(100);
await c.click('Open Essay'); await c.until(`document.querySelector('.detail-row')`, 'the row from its database'); await sleep(250); await is('from its database, the way back is to the database', backs(), ['Back to Assignments']);
await c.click('Back to Assignments'); await c.until(`document.querySelector('.base-full .base-table')`, 'the database again'); await is('there is still a way back from there', backs(), ['Back to "Summary"']);
await go(`#/page/${plan}`); await c.until(`document.querySelector('.linked em')`, 'Linked from'); await is('a row that links somewhere says which database it is in', c.js(`[document.querySelector('.linked strong').textContent, document.querySelector('.linked em').textContent]`), ['Essay', 'Assignments']);

/* ---------- a template of a page with a database ---------- */
await c.js(`page.focus(); page.end()`); await write('First [[ess'); await c.key('Enter'); await sleep(700);
await c.click('Page actions'); await c.click('Save as template'); await c.until(`document.querySelector('.toast')?.textContent.includes('is now under Templates')`, 'the message'); await sleep(200);
const now = await stored('items'), kept = now.find(i => i.template), itsBase = now.find(i => i.kind === 'base' && i.parent === kept.id), itsRows = now.filter(i => i.parent === itsBase?.id);
t.ok('the template has a database of its own, with the rows', !!itsBase && itsBase.id !== base && itsRows.length === 2, JSON.stringify(itsRows.map(r => r.title)));
await is('it shows that one, and its link goes to that row', shownIn(kept.id), [itsBase.id, `#/page/${itsRows.find(r => r.title === 'Essay').id}`]); await is('the page still shows the first one', shownIn(plan), [base, `#/page/${essay}`]);
await c.click('Search'); await sleep(150); await c.type('essay'); await sleep(500); const found = await c.js(`[...document.querySelectorAll('dialog.search .picker button')].map(x => x.textContent)`); t.ok('search does not find the rows of a template', found.filter(x => x.startsWith('Essay')).length === 1, JSON.stringify(found)); await c.key('Escape'); await c.key('Escape'); await sleep(100);
await go(`#/page/${sum}`); await c.js('page.focus(); page.end()'); await write(' [[essay'); await sleep(100); t.ok('nor does the list of links', (await menu()).filter(x => x.startsWith('Essay')).length === 1, JSON.stringify(await menu())); await c.key('Escape'); for (let i = 0; i < 8; i++) await c.key('Backspace');
await c.click('New from template'); await c.until(`document.querySelector('dialog.templates .card')`, 'the templates'); await sleep(200); await fresh(); await card('Term plan'); await page('the new page'); await c.until(`document.querySelectorAll('.base-block .base-rows .base-row').length === 2`, 'its database'); await sleep(300); await c.shot('links-db-3-from-template.png');
await is('a new page from it has the database, with its details', value('Essay'), 'Doing'); await is('and the date in its name', title(), `Term plan, ${day}`);
await at(`([...document.querySelectorAll('.base-rows .base-row')].find(r => r.textContent.includes('Essay')).querySelector('.k-choice'))`); await c.click('Done'); await sleep(500);
{ const all = await stored('items'), status = Object.values(all.find(i => i.id === base)).find(f => f?.name === 'Status').id, essays = all.filter(i => i.title.startsWith('Essay')).map(i => i[`p:${status}`]); t.ok('a change in it stays there', essays.length === 3 && new Set(essays).size === 2 && essays.filter(x => x === all.find(i => i.id === essay)[`p:${status}`]).length === 2, JSON.stringify(essays)); }

/* ---------- a database as a template, and copies ---------- */
await c.js(`location.hash = '#/base/${base}'`); await c.until(`document.querySelector('.base-full .base-table')`, 'the database'); await sleep(200);
await c.click('Actions for Lab report'); await c.click('Duplicate'); await c.until(`document.querySelectorAll('.base-rows .base-row').length === 3`, 'the copy of the row'); t.ok('a copy of a row stays in its database', (await stored('items')).find(i => i.title === 'Lab report (copy)')?.parent === base);
await c.click('Database actions'); await c.click('Save as template'); await sleep(400); await c.click('New from template'); await c.until(`document.querySelector('dialog.templates .card')`, 'the templates'); await sleep(200); await is('a database can be a template', cards().then(x => x.slice(0, 2)), ['Assignments', 'Term plan']); await c.shot('links-db-4-gallery.png');
await card('Assignments'); await c.until(`document.querySelector('.base-full .base-table') && location.hash !== '#/base/${base}'`, 'the new database'); await sleep(250);
t.ok('starting from it makes a database with the rows', (await tree()).includes(`Assignments, ${day}`) && await c.js(`document.querySelectorAll('.base-rows .base-row').length`) === 3, JSON.stringify(await tree()));
await go(`#/page/${sum}`); await c.js('page.focus(); page.end()'); await c.key('Enter'); await write('/template'); await sleep(120); await c.key('Enter'); await c.until(`document.querySelector('dialog.templates .card')`, 'the templates in a page'); await card('Assignments'); await c.until(`document.querySelectorAll('.base-block .base-rows .base-row').length === 3`, 'the database in the page'); await sleep(700);
await is('from the / menu it lands in the page, and the page stays open', title(), 'Summary'); await c.shot('links-db-5-in-page.png');
{ const last = (await shownIn(sum)).at(-1), its = (await stored('items')).find(i => i.id === last); t.ok('inside this page', its?.kind === 'base' && its.parent === sum && !its.template, JSON.stringify(its)); }
const failed = t.done(c.errors); await c.close(); process.exit(failed ? 1 : 0);
