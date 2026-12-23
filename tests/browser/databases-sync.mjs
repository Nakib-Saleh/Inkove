// One database on two devices: changes cross at once in every view, both sides of a change stay, and a cell that is typed in is left alone.
import { checks, open, serve, sleep } from './chrome.mjs';
const server = await serve(8474, { signal: true }), t = checks('databases-sync');
const a = await open(server.url), b = await open(server.url, { width: 820, height: 1180 });
const fail = async e => { console.log(e.stack); await a.shot('base-sync-a.png'); await b.shot('base-sync-b.png'); t.done([...a.errors, ...b.errors]); await Promise.all([a.close(), b.close()]); server.stop(); process.exit(1); };
process.on('uncaughtException', fail); process.on('unhandledRejection', fail);
const name = async (c, n) => { await c.js(`localStorage.setItem('device-name', ${JSON.stringify(n)}); location.reload()`); await c.until('document.querySelector("#root > :not(.before-app)")', 'the app again', 15000); };
await name(a, 'Laptop'); await name(b, 'iPad');
if (await b.js(`!document.querySelector('.sync-state')`)) await b.js(`document.querySelector('.lead button').click()`);
const connected = (c, to) => c.until(`document.querySelector('.sync-state')?.textContent.includes(${JSON.stringify(`Connected to ${to}`)})`, `connected to ${to}`, 20000);
await Promise.all([connected(a, 'iPad'), connected(b, 'Laptop')]);
const at = async (c, sel) => { const p = await c.center(sel); if (!p) throw new Error(`Not there: ${sel}`); await c.mouse('mousePressed', p[0], p[1]); await c.mouse('mouseReleased', p[0], p[1]); await sleep(90); };
const cell = (row, kind) => `([...document.querySelectorAll('.base-rows .base-row')].find(r => r.querySelector('[data-col=name]').getAttribute('aria-label') === ${JSON.stringify(`Name: ${row}`)})?.querySelector('.k-${kind}'))`;

await a.click('New database'); await a.until('document.querySelector(".base-table")', 'the table'); await sleep(250); await a.type('Assignments'); await a.key('Enter');
await at(a, '.base-new button'); for (const n of ['Essay', 'Lab', 'Quiz']) { await a.type(n); await a.key('Enter'); await sleep(50); } await a.key('Escape');
const id = await a.js('location.hash.split("/")[2]');
await b.until(`[...document.querySelectorAll('.tree a')].some(x => x.textContent === 'Assignments')`, 'the database on the other device', 6000);
await b.js(`document.querySelector('.shade')?.click()`); await b.js(`location.hash = '#/base/${id}'`); await b.until(`document.querySelectorAll('.base-rows .base-row').length === 3`, 'its rows', 6000);
t.ok('a new database appears on the other device with its rows', true);

// Typing on one while the other changes the same row and adds another
await at(b, `(${cell('Essay', 'text')})`); await b.type(' on Hume');
await b.js(`window.typing = document.activeElement`);
await at(a, `(${cell('Essay', 'choice')})`); await a.click('Doing');
const began = Date.now(); await b.until(`document.querySelector('.base-rows input')?.closest('.base-row').querySelector('.k-choice').textContent === 'Doing'`, 'the status on the other device', 5000); const took = Date.now() - began;
t.ok('a change shows on the other device in under a second', took < 1000, `${took} ms`);
await at(a, '.base-new button'); await a.type('Talk'); await a.key('Enter'); await a.key('Escape'); await b.until(`document.querySelectorAll('.base-rows .base-row').length === 4`, 'the new row', 5000);
t.ok('the cell that is typed in there is left alone', await b.js(`document.activeElement === window.typing && window.typing.isConnected && window.typing.value === 'Essay on Hume'`));
await b.key('Enter'); await a.until(`!!${cell('Essay on Hume', 'text')}`, 'the name on the first device', 5000);
t.ok('and what was typed goes to the first', await a.js(`${cell('Essay on Hume', 'choice')}.textContent === 'Doing'`));

// The same row changed on both while they are apart
const offline = async (c, on) => { await c.send('Network.enable'); await c.send('Network.emulateNetworkConditions', { offline: on, latency: 0, downloadThroughput: -1, uploadThroughput: -1 }); };
await Promise.all([offline(a, true), offline(b, true)]); await a.js('syncTest.drop()'); await b.js('syncTest.drop()'); await sleep(300);
await at(a, `(${cell('Lab', 'choice')})`); await a.click('Done'); await at(b, `(${cell('Lab', 'date')})`); await b.click('Tomorrow'); await sleep(300);
t.ok('apart, each has its own', await a.js(`${cell('Lab', 'date')}.textContent === ''`) && await b.js(`${cell('Lab', 'choice')}.textContent === ''`));
await Promise.all([offline(a, false), offline(b, false)]);
for (const c of [a, b]) await c.js(`dispatchEvent(new Event('online'))`);
const both = `${cell('Lab', 'choice')}?.textContent === 'Done' && ${cell('Lab', 'date')}.textContent === 'Tomorrow'`;
await a.until(both, 'both on the first device', 40000); await b.until(both, 'both on the second device', 40000);
t.ok('a status changed on one and a date on the other both stay, on both', true);

// The same moment, connected: a name on one, a status and a text on the other
await Promise.all([a.js(`(() => { const r = baseTest.rowsIn('${id}').find(r => r.title === 'Quiz'); baseTest.change('${id}', [[r.id, { title: 'Quiz 1' }]]); })()`),
  b.js(`(() => { const r = baseTest.rowsIn('${id}').find(r => r.title === 'Quiz'), s = baseTest.fieldsOf(baseTest.getItem('${id}')).find(f => f.kind === 'choice'); baseTest.change('${id}', [[r.id, { ['p:' + s.id]: s.choices[0].id }]]); })()`)]);
const quiz = `${cell('Quiz 1', 'choice')}?.textContent === 'To do'`; await a.until(quiz, 'both changes on the first device', 6000); await b.until(quiz, 'both changes on the second device', 6000); await sleep(600);
t.ok('two details of one page changed at the same moment both stay, on both', await a.js(quiz) && await b.js(quiz)); await a.js(`baseTest.change('${id}', [[baseTest.rowsIn('${id}').find(r => r.title === 'Quiz 1').id, { title: 'Quiz' }]])`); await b.until(cell('Quiz', 'choice'), 'the old name', 5000);

// The board and the calendar follow too
await a.click('Board'); await b.click('Calendar'); await sleep(200);
const [x0, y0] = await a.center(`(document.querySelector('.base-card[aria-label="Lab"]'))`), [x1, y1] = await a.center(`(document.querySelector('.base-group[aria-label="Doing"] .base-card'))`);
await a.mouse('mousePressed', x0, y0); for (let i = 1; i <= 10; i++) { await a.mouse('mouseMoved', x0 + (x1 - x0) * i / 10, y0 + (y1 - y0) * i / 10); await sleep(16); } await a.mouse('mouseReleased', x1, y1); await sleep(200);
await b.click('Board'); await b.until(`document.querySelector('.base-group[aria-label="Doing"] .base-card[aria-label="Lab"]')`, 'the moved card on the other device', 5000);
t.ok('a card moved on one is moved on the other', true); await b.shot('base-sync-board.png');
await b.click('Calendar'); await a.click('Table'); await at(a, `(${cell('Quiz', 'date')})`); await a.click('Today');
await b.until(`document.querySelector('.base-day.now')?.textContent.includes('Quiz')`, 'the day on the calendar of the other device', 5000); t.ok('and a new date is on the calendar of the other', true);

// The same database in a page that is open live on both
await a.js(`location.hash = '#/'`); await sleep(200); await a.click('New page'); await a.until('window.page && window.layer?.view', 'a page'); await sleep(150); await a.type('Term'); await a.key('Enter'); await a.type('Hi'); await a.key('Enter'); await sleep(900);
const page = await a.js('page.id'); await b.js(`location.hash = '#/page/${page}'`); await b.until(`window.page?.id === '${page}'`, 'the page on the other device', 8000); await sleep(500);
for (const ch of '/databa') await a.type(ch); await sleep(100); await a.key('Enter'); await a.until(`document.querySelector('.base-block .base-table')`, 'the block');
await b.until(`document.querySelector('.base-block .base-table')`, 'the block on the other device', 8000); t.ok('a database put in a page shows in it on the other device', true);
await a.key('Escape'); await at(a, '.base-new button'); await a.type('Shared'); await a.key('Enter'); await b.until(`document.querySelector('.base-block .base-rows')?.textContent.includes('Shared')`, 'its row', 6000); t.ok('with what is added to it', true);

// Deleted on one while a page of it is open on the other
await a.js(`location.hash = '#/base/${id}'`); await a.until(`document.querySelector('.base-full .base-table')`, 'the database'); await b.js(`location.hash = '#/base/${id}'`); await b.until(`document.querySelector('.base-full')`, 'the database there'); await b.click('Table'); await b.until(`document.querySelector('.base-full .base-table')`, 'its table'); await sleep(200);
await b.click('Open Lab'); await b.until(`window.page && document.querySelector('.text-title')?.value === 'Lab'`, 'a page of it'); await sleep(200); await b.js('page.focus()'); await b.type('Written on the iPad');
await a.click('Database actions'); await a.click('Move to trash'); await b.until(`document.querySelector('main').textContent.includes('no longer in your library')`, 'that it is in the trash', 6000);
await a.js(`[...document.querySelectorAll('.toast button')].find(b => b.textContent === 'Undo').click()`); await b.until(`window.page && document.querySelector('.text-title')?.value === 'Lab' && page.view.state.doc.textContent === 'Written on the iPad'`, 'the page again', 6000); t.ok('undo on one brings back the open page on the other, with its text', true);
// Deleted forever on one while a page of it is changed on the other
await Promise.all([offline(a, true), offline(b, true)]); await a.js('syncTest.drop()'); await b.js('syncTest.drop()'); await sleep(300);
await a.js(`location.hash = '#/base/${id}'`); await a.click('Database actions'); await a.click('Move to trash'); await sleep(100); await a.js(`location.hash = '#/trash'`); await sleep(200); await a.click('Delete Assignments forever'); await a.click('Delete forever'); await sleep(400);
await b.js('page.focus()'); await b.type('More, '); await sleep(1200);
await Promise.all([offline(a, false), offline(b, false)]); for (const c of [a, b]) await c.js(`dispatchEvent(new Event('online'))`);
for (const c of [a, b]) { await c.js(`document.querySelector('.sidebar') || document.querySelector('.lead button').click()`); await c.until(`[...document.querySelectorAll('.tree > li > .tree-row a')].some(x => x.textContent === 'Lab')`, 'the changed page in the library', 40000); }
t.ok('a page that was changed while its database was deleted forever is in the library, on both', await b.js(`page.view.state.doc.textContent.includes('More, ') && page.view.state.doc.textContent.includes('Written on the iPad')`));
await a.js(`[...document.querySelectorAll('.tree a')].find(x => x.textContent === 'Lab').click()`); await a.until(`window.page && page.view.state.doc.textContent.includes('More, ')`, 'its text on the first device', 8000); t.ok('with its text', await a.js(`page.view.state.doc.textContent.includes('Written on the iPad')`));
const failed = t.done([...a.errors, ...b.errors].filter(e => !/ERR_INTERNET_DISCONNECTED|Failed to fetch/.test(e)));
await Promise.all([a.close(), b.close()]); server.stop(); process.exit(failed ? 1 : 0);
