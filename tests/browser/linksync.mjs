// Links and templates on two devices: new names, "Linked from", and templates that arrive from the other one.
import { checks, open, serve, sleep } from './chrome.mjs';
const server = await serve(8484, { signal: true }), t = checks('linksync');
const a = await open(server.url), b = await open(server.url, { dark: true });
const fail = async e => { console.log(e.stack ?? e); await b.shot('linksync-failed.png'); t.done([...a.errors, ...b.errors]); await Promise.all([a.close(), b.close()]); server.stop(); process.exit(1); };
process.on('uncaughtException', fail); process.on('unhandledRejection', fail);
const name = async (c, n) => { await c.js(`localStorage.setItem('device-name', ${JSON.stringify(n)}); localStorage.setItem('sidebar', 'shown'); location.reload()`); await c.until('document.querySelector("#root > :not(.before-app)")', 'the app again', 15000); };
await name(a, 'Laptop'); await name(b, 'iPad');
const connected = (c, to) => c.until(`document.querySelector('.sync-state')?.textContent.includes(${JSON.stringify(`Connected to ${to}`)})`, `connected to ${to}`, 20000);
await Promise.all([connected(a, 'iPad'), connected(b, 'Laptop')]);
const ready = (c, what) => c.until('window.page && window.layer?.view && !page.view.isDestroyed', what, 10000);
const newPage = async (c, title) => { await c.js('window.page = null'); await c.click('New page'); await ready(c, title); await sleep(120); await c.js(`document.querySelector('.text-title').focus()`); await c.type(title); await c.key('Enter'); await sleep(500); return c.js('page.id'); };

const lecture = await newPage(a, 'Lecture 1'), sum = await newPage(a, 'Summary');
await a.type('Start with [[Lecture 1]]'); for (const ch of ' now [[Lecture 1]]') await a.type(ch); await sleep(200);
t.ok('a link is made', await a.js(`document.querySelectorAll('.typed .ref').length`) >= 1, await a.js('page.view.state.doc.toString()'));
await b.until(`[...document.querySelectorAll('.tree a')].some(x => x.textContent.includes('Summary'))`, 'the page on the other device', 8000);
await b.js(`location.hash = '#/page/${sum}'`); await ready(b, 'the summary on the other device'); await b.until(`document.querySelector('.typed .ref')?.textContent === 'Lecture 1'`, 'the link on the other device', 8000);
await b.shot('linksync-1-dark.png');
const both = [await a.js('page.view.state.doc.toString()'), await b.js('page.view.state.doc.toString()')]; await sleep(1500); both.push(await a.js('page.view.state.doc.toString()'), await b.js('page.view.state.doc.toString()'));
t.ok('the text is the same on both, once', both.every(x => x === both[0]) && both[0].split('Start with').length === 2, JSON.stringify(both, null, 1));
const saved = c => c.js(`new Promise(r => { const q = indexedDB.open('interleaf'); q.onsuccess = () => { q.result.transaction('docs').objectStore('docs').get('${sum}').onsuccess = e => { q.result.close(); r(JSON.stringify(e.target.result.doc)); }; }; })`);
await sleep(900); const was = await saved(b);
await a.click('Actions for Lecture 1'); await a.click('Rename'); await sleep(80); await a.type('Limits'); await a.key('Enter');
await b.until(`document.querySelector('.typed .ref')?.textContent === 'Limits'`, 'the new name on the other device', 8000);
await sleep(900); t.ok('a new name from the other device shows in the link, and the page did not change', await saved(b) === was);
await b.js(`window.page = null; location.hash = '#/page/${lecture}'`); await ready(b, 'the lecture on the other device'); await b.until(`document.querySelector('.linked strong')?.textContent === 'Summary'`, 'Linked from on the other device', 8000);
await b.shot('linksync-2-dark.png');
await a.js('page.view.dispatch(page.view.state.tr.delete(0, page.view.state.doc.content.size))');
await b.until(`!document.querySelector('.linked')`, 'Linked from to go away', 10000); t.ok('"Linked from" comes and goes with what the other device writes', true);

await a.js('page.focus(); page.start("Homework")'); await sleep(900); await a.click('Actions for Summary'); await a.click('Save as template'); await sleep(1500);
await b.click('New from template'); await b.until(`document.querySelector('dialog.templates .card[aria-label="Summary"]')`, 'the template on the other device', 8000); await sleep(200); await b.shot('linksync-3-dark.png');
t.ok('it is not among the pages there', await b.js(`[...document.querySelectorAll('.tree a')].filter(x => x.textContent.includes('Summary')).length`) === 1);
await b.js('window.page = null'); await b.click('Summary'); await ready(b, 'a page from it'); await sleep(200);
t.ok('and it starts a page', (await b.js('page.view.state.doc.textContent')).includes('Homework'), await b.js('page.view.state.doc.toString()'));
const failed = t.done([...a.errors, ...b.errors]); await Promise.all([a.close(), b.close()]); server.stop(); process.exit(failed ? 1 : 0);
