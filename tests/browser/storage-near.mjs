// PDFs that come straight from another device on the same Wi-Fi: in parts, so that live writing passes them, and from where it stopped when the connection breaks.
import { statSync } from 'node:fs';
import { checks, open, serve, sleep, stored } from './chrome.mjs';
import { heavier, heavyDeck } from './deck.mjs';
const server = await serve(8498, { signal: true }), t = checks('storage-near');
const [a, c, pdf] = await Promise.all([open(server.url), open(server.url), heavyDeck('Lecture.pdf', 24)]), big = await heavier(pdf, 'Book.pdf', 80);
const stop = async code => { await Promise.all([a.close(), c.close()]); server.stop(); process.exit(code); };
const fail = async e => { console.log(e.stack); await c.shot('storage-near-stopped.png').catch(() => {}); t.done([...a.errors, ...c.errors]); await stop(1); };
process.on('uncaughtException', fail); process.on('unhandledRejection', fail);
const name = async (x, n) => { await x.js(`localStorage.setItem('device-name', ${JSON.stringify(n)}); location.reload()`); await sleep(300); await x.until('document.querySelector("#root > :not(.before-app)")', 'the app again', 15000); };
await Promise.all([name(a, 'Laptop'), name(c, 'iPad')]);
const connected = (x, to) => x.until(`document.querySelector('.sync-state')?.textContent.includes('Connected to ${to}')`, `connected to ${to}`, 20000), both = () => Promise.all([connected(a, 'iPad'), connected(c, 'Laptop')]);
await both();
const go = async (x, title) => { await x.until(`[...document.querySelectorAll('.tree a')].some(e => e.textContent.includes('${title}'))`, title, 15000); await x.js(`[...document.querySelectorAll('.tree a')].find(e => e.textContent.includes('${title}')).click()`); await x.until(`window.surface && window.doc && document.querySelector('.name')?.value === '${title}'`, `the notebook ${title}`, 8000); };
const side = x => x.js(`document.querySelector('.sidebar') || document.querySelector('.lead button').click()`);
/** How much of the file is here, also while it is still coming. */
const size = async want => { const { all, own } = await stored(c); return { whole: all.some(f => f.size === want && f.at === 'own' && own[f.id] === want), part: Math.max(0, ...Object.entries(own).filter(([id]) => !all.some(f => f.id === id)).map(([, n]) => n)) }; };

/* ---------- the connection drops half way ---------- */
// The laptop gives its parts slowly, and notes which.
await a.js(`(() => { const P = syncTest.Link.prototype, send = P.send; window.wait = 200; window.given = []; P.send = async function (m, f) { if (m.t !== 'bit' || !f) return send.call(this, m, f); const n = f.byteLength; if (wait) await new Promise(r => setTimeout(r, wait)); await send.call(this, m, f); given.push(n); }; })()`);
const whole = statSync(pdf).size;
await a.js(`location.hash = '#/'`); await sleep(100); await a.pick('Import', [pdf]); await a.until(`document.querySelector('.name')?.value === 'Lecture'`, 'the notebook', 20000);
await Promise.all([side(a), side(c)]); await go(c, 'Lecture'); await side(c);
let now; for (let i = 0; i < 200 && !((now = await size(whole)).part > whole / 4); i++) await sleep(25);
await a.js('syncTest.drop(); wait = 0; given.length = 0; 0');
t.ok('a part of the PDF is there when the connection drops', now.part > whole / 4 && !now.whole, JSON.stringify(now));
await c.until(`!document.querySelector('.sync-state')?.textContent.includes('Connected to Laptop')`, 'that the connection is gone', 5000).catch(() => {});
await both();
let done = false; for (let i = 0; i < 150 && !(done = (await size(whole)).whole); i++) await sleep(100);
t.ok('once connected again, the rest comes', done, JSON.stringify(await size(whole)));
const rest = await a.js('given.reduce((n, x) => n + x, 0)');
t.ok('and only the rest', rest > 0 && rest <= whole - now.part, `${rest} of ${whole}, ${now.part} were there`);

/* ---------- writing passes a big PDF ---------- */
const large = statSync(big).size;
await a.js(`location.hash = '#/'`); await sleep(100); await a.pick('Import', [big]); await a.until(`document.querySelector('.name')?.value === 'Book'`, 'the big one', 30000);
await side(a); await go(a, 'Lecture');
const times = [];
for (let i = 0; i < 6; i++) {
  const { whole: over, part } = await size(large);
  if (over) break;
  const n = await c.js('doc.ink(doc.pages[0].id).length');
  await a.draw(a.line(420, 300 + i * 40, 640, 320 + i * 40), 120);
  const began = Date.now();
  await c.until(`doc.ink(doc.pages[0].id).length > ${n}`, 'the stroke on the other device', 9000);
  times.push([Date.now() - began, part]);
}
t.ok('writing shows on the other device at once while a big PDF comes', times.filter(([, part]) => part > 0).length > 0 && times.every(([ms]) => ms < 900), JSON.stringify(times));
for (let i = 0; i < 300 && !(done = (await size(large)).whole); i++) await sleep(100);
t.ok('and the big PDF arrives too', done, JSON.stringify(await size(large)));

/* ---------- both connect to Drive ---------- */
// An upload takes a while. Meanwhile the iPad has the PDFs too, and looks at Drive, where they are not yet.
const drive = set => a.js(`fetch('/fake-drive/knobs?set=${encodeURIComponent(JSON.stringify(set))}').then(r => r.json())`), pdfs = f => /^file-\w+$/.test(f);
await drive({ hold: 4000 });
await Promise.all([a, c].map(async x => { await x.js(`localStorage.setItem('cloud', 'trial'); location.reload()`); await sleep(300); await x.until('document.querySelector("#root > :not(.before-app)")', 'the app again', 15000); }));
let k; for (let i = 0; i < 300 && (k = await drive({})).files.filter(f => pdfs(f.name)).length < 2; i++) await sleep(100);
for (let i = 0; i < 4; i++) { await c.js('syncTest.round()'); await sleep(800); }
k = await drive({ hold: 0 });
t.ok('a PDF goes up only from the device where it was added', k.files.filter(f => pdfs(f.name)).map(f => Number(f.size)).sort((x, y) => x - y).join() === [whole, large].join() && k.log.filter(x => x[0] === 'up' && pdfs(x[1])).length === 2, JSON.stringify(k.log.filter(x => x[0] === 'up')));
const failed = t.done([...a.errors, ...c.errors]); await stop(failed ? 1 : 0);
