// A page with a database in it, on two devices: one with this version of the app and one with the version from before databases (main at ae0f2a4).
// It needs that version built in lan mode in dist/old. Without it there is nothing to test, so it is not in the lists of run.mjs.
import { existsSync } from 'node:fs';
import { checks, open, serve, sleep } from './chrome.mjs';
if (!existsSync('dist/old/index.html')) { console.log('databases-old: skipped, there is no older version in dist/old'); process.exit(0); }
const server = await serve(8480, { signal: true }), t = checks('databases-old');
const a = await open(server.url), b = await open(server.url, { width: 1180, height: 820 });
const fail = async e => { console.log(e.stack); await a.shot('old-a.png'); await b.shot('old-b.png'); t.done([...a.errors, ...b.errors]); await Promise.all([a.close(), b.close()]); server.stop(); process.exit(1); };
process.on('uncaughtException', fail); process.on('unhandledRejection', fail);
const started = c => c.until('document.querySelector("#root > :not(.before-app)")', 'the app', 15000);
// The second browser gets the old version, in a store of its own. Both meet through the same server.
await b.js(`(async () => { for (const d of await indexedDB.databases()) indexedDB.deleteDatabase(d.name); localStorage.clear(); for (const r of await navigator.serviceWorker?.getRegistrations() ?? []) await r.unregister(); })()`);
await b.send('Page.addScriptToEvaluateOnNewDocument', { source: `{ const f = window.fetch; window.fetch = (u, o) => f(typeof u === 'string' && u.startsWith('./signal/') ? u.slice(1) : u, o); }` });
await b.send('Page.navigate', { url: `${server.url}old/index.html` }); await sleep(800); await started(b);
for (const [c, n] of [[a, 'New'], [b, 'Old']]) { await c.js(`localStorage.setItem('device-name', '${n}'); location.reload()`); await sleep(500); await started(c); }
t.ok('the second one really is the old version', await b.js(`location.pathname.startsWith('/old/') && !window.baseTest && ![...document.querySelectorAll('.side')].some(x => x.textContent === 'New database')`));
const version = c => c.js(`(async () => (await indexedDB.databases()).map(d => d.name + d.version).join())()`);
console.log(`  stores: new ${await version(a)}, old ${await version(b)}`);
const connected = (c, to) => c.until(`document.querySelector('.sync-state')?.textContent.includes(${JSON.stringify(`Connected to ${to}`)})`, `connected to ${to}`, 20000);
await Promise.all([connected(a, 'Old'), connected(b, 'New')]);
const stored = (c, store, id) => c.js(`(async () => { const db = await new Promise((ok, no) => { const r = indexedDB.open('interleaf'); r.onsuccess = () => ok(r.result); r.onerror = no; }); const v = await new Promise(ok => { const r = db.transaction('${store}').objectStore('${store}').get('${id}'); r.onsuccess = () => ok(r.result); }); db.close(); return v ?? null; })()`);
const blocks = async (c, id) => ((await stored(c, 'docs', id))?.doc.content ?? []).map(n => n.type === 'page' ? `[${n.attrs.id}]` : (n.content ?? []).map(x => x.text ?? '').join('')).filter(Boolean);
const at = async (c, sel) => { const p = await c.center(sel); await c.mouse('mousePressed', p[0], p[1]); await c.mouse('mouseReleased', p[0], p[1]); await sleep(90); };

// Made on the new one while the page is open on both
await a.click('New page'); await a.until('window.page && window.layer?.view', 'a page'); await sleep(150); await a.type('Term'); await a.key('Enter'); await a.type('First line'); await a.key('Enter'); await sleep(900);
const page = await a.js('page.id'); await b.js(`location.hash = '#/page/${page}'`); await b.until(`window.page?.id === '${page}'`, 'the page in the old version', 8000); await sleep(600);
for (const ch of '/databa') await a.type(ch); await sleep(100); await a.key('Enter'); await a.until(`document.querySelector('.base-block .base-table')`, 'the block'); await sleep(200); await a.type('Assignments'); await a.key('Enter');
await at(a, '.base-new button'); for (const n of ['Essay', 'Lab']) { await a.type(n); await a.key('Enter'); await sleep(50); } await a.key('Escape');
const base = await a.js(`(() => { let id; page.view.state.doc.descendants(n => { if (n.type.name === 'page') id = n.attrs.id; }); return id; })()`);
await b.until(`document.querySelector('.typed .page-link')?.textContent === 'Assignments'`, 'the block in the old version', 8000); await sleep(300); await b.shot('old-page.png');
t.ok('the old version shows the block as a link with the name of the database', true);
await b.js(`page.focus()`); await b.type('Typed in the old one. '); await sleep(1500);
const want = s => s.includes(`[${base}]`) && s.join(' ').includes('Typed in the old one.') && s.join(' ').includes('First line');
t.ok('typing there keeps the block, in both', want(await blocks(b, page)) && want(await blocks(a, page)), JSON.stringify([await blocks(b, page), await blocks(a, page)]));

// Started again, opened again and saved again
await b.js('location.reload()'); await sleep(500); await started(b); await b.until(`window.page?.id === '${page}' && document.querySelector('.typed .page-link')`, 'the page after starting again', 15000); await sleep(200);
await b.js(`page.focus()`); await b.type('Again. '); await sleep(1200); t.ok('also after starting again', want(await blocks(b, page)) && (await blocks(b, page)).join(' ').includes('Again.'), JSON.stringify(await blocks(b, page)));

// Changed on both while apart, and merged by either of them
const start = c => c.js(`(() => { page.focus(); const v = page.view, S = Object.getPrototypeOf(v.state.selection.constructor); v.dispatch(v.state.tr.setSelection(S.fromJSON(v.state.doc, { type: 'text', anchor: 1, head: 1 }))); })()`);   // as with a tap
const offline = async (c, on) => { await c.send('Network.enable'); await c.send('Network.emulateNetworkConditions', { offline: on, latency: 0, downloadThroughput: -1, uploadThroughput: -1 }); };
await Promise.all([connected(a, 'Old'), connected(b, 'New')]); await Promise.all([offline(a, true), offline(b, true)]); await a.js('syncTest.drop()'); await b.js('syncTest.drop()'); await sleep(300);
await start(a); await a.type('Apart new. '); await start(b); await b.type('Apart old. '); await sleep(1000);
await a.js(`baseTest.change('${base}', [[baseTest.rowsIn('${base}').find(r => r.title === 'Lab').id, { title: 'Lab report' }]])`); await sleep(200);
await Promise.all([offline(a, false), offline(b, false)]); for (const c of [a, b]) await c.js(`dispatchEvent(new Event('online'))`);
const all = s => want(s) && s.join(' ').includes('Apart new.') && s.join(' ').includes('Apart old.');
for (const end = Date.now() + 40000; Date.now() < end && !(all(await blocks(a, page)) && all(await blocks(b, page))); await sleep(300));
t.ok('changed on both while apart, both texts and the block are there, in both', all(await blocks(a, page)) && all(await blocks(b, page)), JSON.stringify([await blocks(a, page), await blocks(b, page)]));

// The database itself, handled by a version that does not know what it is
await b.js(`document.querySelector('.tree .twist[aria-expanded=false]')?.click()`); await sleep(100); await b.shot('old-tree.png');
console.log(`  the old sidebar: ${await b.js(`[...document.querySelectorAll('.tree a')].map(x => x.textContent).join(' / ')`)}`);
await b.js(`document.querySelector('.typed .page-link').click()`); await sleep(500); await b.shot('old-open.png');
console.log(`  a tap on the block there: ${await b.js(`location.hash.replace('${base}', '<id>') + ' ' + document.querySelector('main').textContent.slice(0, 120)`)}`);
await b.js(`location.hash = '#/base/${base}'`); await sleep(400); console.log(`  its address there: ${await b.js(`(document.querySelector('main h1') ?? document.querySelector('main')).textContent.slice(0, 80)`)}`);
await b.js(`location.hash = '#/'`); await sleep(300); await b.js(`[...document.querySelectorAll('.tree .more')].find(x => x.getAttribute('aria-label') === 'Actions for Assignments')?.click()`); await sleep(100); await b.click('Rename'); await sleep(150); await b.js(`document.querySelector('dialog input').select()`); await b.type('Homework'); await b.key('Enter'); await sleep(500);
await a.until(`baseTest.getItem('${base}').title === 'Homework'`, 'the new name', 8000);
t.ok('a new name given there keeps the columns, the views and the pages', await a.js(`(() => { const b = baseTest.getItem('${base}'); return baseTest.fieldsOf(b).length === 2 && baseTest.viewsOf(b).length === 3 && baseTest.rowsIn('${base}').length === 2; })()`));
const row = await a.js(`baseTest.rowsIn('${base}').find(r => r.title === 'Essay').id`); await b.js(`location.hash = '#/page/${row}'`); await b.until(`window.page?.id === '${row}'`, 'a page of the database in the old version', 6000); await b.js('page.focus()'); await b.type('Draft'); await sleep(900);
await a.js(`location.hash = '#/page/${row}'`); await a.until(`window.page?.id === '${row}' && page.view.state.doc.textContent === 'Draft' && document.querySelectorAll('.detail-row').length === 2`, 'what was written in it', 8000); t.ok('a page of the database opens and can be written in there', true);
await a.js(`location.hash = '#/page/${page}'`); await a.until(`document.querySelectorAll('.base-block .base-rows .base-row').length === 2`, 'the database in its page', 6000); t.ok('and in the new version the database is as it was', true);
// Known in the old version, and mended in this one: when a change of the line above comes in, the cursor in that line jumps onto the block, and the next letter takes its place
await b.js(`location.hash = '#/page/${page}'`); await b.until(`window.page?.id === '${page}'`, 'the page'); await sleep(300);
const above = c => c.js(`(async () => { const v = page.view, S = Object.getPrototypeOf(v.state.selection.constructor); page.focus(); v.dispatch(v.state.tr.setSelection(S.fromJSON(v.state.doc, { type: 'text', anchor: 4, head: 4 }))); const d = v.state.doc.toJSON(), was = v.state; d.content[0].content = [{ type: 'text', text: 'Another line' }]; const f = page.shared?.shared; if (page.shared) page.shared.shared = () => null; const later = page.later; page.later = () => {}; page.known = { doc: was.doc.toJSON(), jots: [] }; page.dirty = false;
  page.showVersion({ doc: d, jots: [] }); const on = v.state.selection.toJSON().type; v.updateState(was); if (page.shared) page.shared.shared = f; page.later = later; page.dirty = false; return on; })()`);
console.log(`  the cursor in the line above, after that line changed elsewhere, is a selection of: old ${await above(b)}, new ${await above(a)}`);
const failed = t.done([...a.errors, ...b.errors].filter(e => !/ERR_INTERNET_DISCONNECTED|Failed to fetch/.test(e)));
await Promise.all([a.close(), b.close()]); server.stop(); process.exit(failed ? 1 : 0);
