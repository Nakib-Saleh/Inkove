// A typed page with windows, on two devices: one with this version of the app and one with the version from before windows (main at ae0f2a4).
// It needs that version built in lan mode in dist/old. Without it there is nothing to test, so it is not in the lists of run.mjs.
import { existsSync } from 'node:fs';
import { checks, open, serve, sleep } from './chrome.mjs';
if (!existsSync('dist/old/index.html')) { console.log('windows-old: skipped, there is no older version in dist/old'); process.exit(0); }
const server = await serve(8494, { signal: true }), t = checks('windows-old'), a = await open(server.url), b = await open(server.url);
const fail = async e => { console.log(e.stack); await a.shot('windows-old-a.png'); await b.shot('windows-old-b.png'); t.done([...a.errors, ...b.errors]); await Promise.all([a.close(), b.close()]); server.stop(); process.exit(1); };
process.on('uncaughtException', fail); process.on('unhandledRejection', fail);
const started = c => c.until('document.querySelector("#root > :not(.before-app)")', 'the app', 15000);
await b.js(`(async () => { for (const d of await indexedDB.databases()) indexedDB.deleteDatabase(d.name); localStorage.clear(); for (const r of await navigator.serviceWorker?.getRegistrations() ?? []) await r.unregister(); })()`);
await b.send('Page.addScriptToEvaluateOnNewDocument', { source: `{ const f = window.fetch; window.fetch = (u, o) => f(typeof u === 'string' && u.startsWith('./signal/') ? u.slice(1) : u, o); }` });
await b.send('Page.navigate', { url: `${server.url}old/index.html` }); await sleep(800); await started(b);
for (const [c, n] of [[a, 'New'], [b, 'Old']]) { await c.js(`localStorage.setItem('device-name', '${n}'); location.reload()`); await sleep(500); await started(c); }
const connected = (c, to) => c.until(`document.querySelector('.sync-state')?.textContent.includes(${JSON.stringify(`Connected to ${to}`)})`, `connected to ${to}`, 20000);
await Promise.all([connected(a, 'Old'), connected(b, 'New')]);
const stored = (c, store, id) => c.js(`(async () => { const db = await new Promise((ok, no) => { const r = indexedDB.open('interleaf'); r.onsuccess = () => ok(r.result); r.onerror = no; }); const v = await new Promise(ok => { const r = db.transaction('${store}').objectStore('${store}').get('${id}'); r.onsuccess = () => ok(r.result); }); db.close(); return v ?? null; })()`);
const blocks = async (c, id) => ((await stored(c, 'docs', id))?.doc.content ?? []).map(n => n.type === 'page' ? `[${n.attrs.id}]` : (n.content ?? []).map(x => x.text ?? '').join('')).filter(Boolean);
const WIN = `window.layer?.areas?.find(a => a.win)?.win`;

await a.click('New page'); await a.until('window.page && window.layer?.view', 'a page'); await sleep(150); await a.type('Term'); await a.key('Enter'); await a.type('First line'); await a.key('Enter'); await sleep(900);
const page = await a.js('page.id'); await b.js(`location.hash = '#/page/${page}'`); await b.until(`window.page?.id === '${page}'`, 'the page in the old version', 8000); await sleep(800);
await a.type('/'); await sleep(60); await a.type('handwriting page'); await sleep(80); await a.key('Enter'); await a.until(`${WIN}?.open`, 'the window', 8000);
const r = await a.js(`(() => { const r = document.querySelector('.window-paper').getBoundingClientRect(); return { x: r.left, y: r.top }; })()`); await a.draw(u => [r.x + 80 + 160 * u, r.y + 100 + 9 * Math.sin(u * 30)], 200); await sleep(200);
const id = await a.js(`(() => { let id; page.view.state.doc.descendants(n => { if (n.type.name === 'page') id = n.attrs.id; }); return id; })()`), book = await a.js(`${WIN}.doc.id`);
await b.until(`document.querySelector('.typed .page-link')`, 'the block in the old version', 8000); await sleep(400); await b.shot('windows-old-page.png');
console.log(`  the block there says: ${await b.js(`document.querySelector('.typed .page-link').textContent`)}`);
const hash = await b.js('location.hash'); await b.js(`document.querySelector('.typed .page-link').click()`); await sleep(400); t.ok('a tap on it goes nowhere', await b.js('location.hash') === hash);
await b.js(`page.focus()`); await b.type('Typed in the old one. '); await sleep(1500);
const want = s => s.includes(`[${id}]`) && s.join(' ').includes('Typed in the old one.') && s.join(' ').includes('First line');
t.ok('typing there keeps the window, in both', want(await blocks(b, page)) && want(await blocks(a, page)), JSON.stringify([await blocks(b, page), await blocks(a, page)]));
t.ok('and the window still shows here', await a.js(`${WIN}?.open && ${WIN}.strokes.length`) === 1);
await b.js('location.reload()'); await sleep(500); await started(b); await b.until(`window.page?.id === '${page}' && document.querySelector('.typed .page-link')`, 'the page after starting again', 15000); await sleep(200);
await b.js(`page.focus()`); await b.type('Again. '); await sleep(1200); t.ok('also after starting again', want(await blocks(b, page)) && (await blocks(b, page)).join(' ').includes('Again.'), JSON.stringify(await blocks(b, page)));
// Apart, and merged by either
await Promise.all([connected(a, 'Old'), connected(b, 'New')]);
const offline = async (c, on) => { await c.send('Network.enable'); await c.send('Network.emulateNetworkConditions', { offline: on, latency: 0, downloadThroughput: -1, uploadThroughput: -1 }); };
const start = c => c.js(`(() => { page.focus(); const v = page.view, S = Object.getPrototypeOf(v.state.selection.constructor); v.dispatch(v.state.tr.setSelection(S.fromJSON(v.state.doc, { type: 'text', anchor: 1, head: 1 }))); })()`);
await Promise.all([offline(a, true), offline(b, true)]); await a.js('syncTest.drop()'); await b.js('syncTest.drop()'); await sleep(300);
await a.js('layer.allowTyping()'); await start(a); await a.type('Apart new. '); await start(b); await b.type('Apart old. '); await sleep(1000);
await Promise.all([offline(a, false), offline(b, false)]); for (const c of [a, b]) await c.js(`dispatchEvent(new Event('online'))`);
const both = s => want(s) && s.join(' ').includes('Apart new.') && s.join(' ').includes('Apart old.');
for (const end = Date.now() + 40000; Date.now() < end && !(both(await blocks(a, page)) && both(await blocks(b, page))); await sleep(300));
t.ok('changed on both while apart, both texts and the window are there', both(await blocks(a, page)) && both(await blocks(b, page)), JSON.stringify([await blocks(a, page), await blocks(b, page)]));
// The notebook inside a page, and what the old version makes of it
await b.js(`document.querySelector('.tree button.twist[aria-expanded=false]')?.click()`); await sleep(150); console.log(`  the old sidebar: ${await b.js(`[...document.querySelectorAll('.tree a')].map(x => x.textContent).join(' / ')`)}`); await b.shot('windows-old-tree.png');
await b.js(`location.hash = '#/notebook/${book}'`); await b.until(`window.doc?.id === '${book}' && doc.ink(doc.pages[0].id)?.length === 1`, 'the notebook there', 8000); t.ok('the notebook opens there, with what was written in the window', true);
await b.js(`location.hash = '#/page/${page}'`); await b.until(`window.page?.id === '${page}'`); await sleep(300); await b.click('Page actions'); await b.click('Export as Markdown'); await b.until(`[...document.querySelectorAll('dialog button')].some(x => x.textContent.startsWith('Save (') && !x.disabled)`, 'the file there', 15000); t.ok('and it can be exported there', true);
const failed = t.done([...a.errors, ...b.errors]); await Promise.all([a.close(), b.close()]); server.stop(); process.exit(failed ? 1 : 0);
