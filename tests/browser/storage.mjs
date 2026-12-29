// PDFs that come from another device through Drive: one must arrive whatever goes wrong on the way, and its notebook can be used meanwhile.
import { appendFileSync, copyFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { checks, open, serve, sleep, stored } from './chrome.mjs';
import { heavyDeck } from './deck.mjs';
const server = await serve(8472), t = checks('storage');
const [a, c, pdf] = await Promise.all([open(server.url), open(server.url), heavyDeck('Lecture.pdf', 24)]);
const stop = async code => { await Promise.all([a.close(), c.close()]); server.stop(); process.exit(code); };
const fail = async e => { console.log(e.stack); await c.shot('storage-stopped.png').catch(() => {}); t.done([...a.errors, ...c.errors]); await stop(1); };
process.on('uncaughtException', fail); process.on('unhandledRejection', fail);

const knobs = (set = {}) => a.js(`fetch('/fake-drive/knobs?clear&set=${encodeURIComponent(JSON.stringify(set))}').then(r => r.json())`);
const again = async (x, code = '0') => { await x.js(`${code}; location.reload()`); await sleep(300); await x.until('document.querySelector("#root > :not(.before-app)")', 'the app again', 15000); };
const syncNow = async x => { await x.click('Settings and backup'); await x.click('Sync now'); await sleep(200); await x.until(`/Synced|problem|went wrong|said/.test(document.querySelector('.sync-line')?.textContent ?? '')`, 'the round', 20000).catch(() => {}); await x.key('Escape'); await sleep(80); };
const home = async x => { await x.js(`location.hash = '#/'`); await sleep(250); };
const has = name => `[...document.querySelectorAll('.tree a')].some(x => x.textContent.includes('${name}'))`;
const go = async (x, name) => { await x.js(`[...document.querySelectorAll('.tree a')].find(x => x.textContent.includes('${name}')).click()`); await x.until(`window.surface && window.doc && document.querySelector('.name')?.value === '${name}'`, `the notebook ${name}`, 8000); await sleep(150); };
/** How many colours the first page on the screen has. The test slides have a photo on them. */
const colours = x => x.js(`(() => { const s = document.querySelector('.sheet canvas'); if (!s?.width) return 0; const o = document.createElement('canvas'); o.width = o.height = 24; const g = o.getContext('2d'); g.drawImage(s, 0, 0, 24, 24); const d = g.getImageData(0, 0, 24, 24).data, seen = new Set(); for (let i = 0; i < d.length; i += 4) seen.add((d[i] >> 4) * 256 + (d[i + 1] >> 4) * 16 + (d[i + 2] >> 4)); return seen.size; })()`);
const shows = async x => { let n = 0; for (let i = 0; i < 40 && (n = await colours(x)) <= 12; i++) await sleep(150); return n; };
const bar = x => x.js(`document.querySelector('.coming')?.textContent ?? ''`);
/** The same slides as another file. */
const another = name => { const to = join(dirname(pdf), `${name}.pdf`); copyFileSync(pdf, to); appendFileSync(to, `\n% ${name}\n`); return to; };
const add = async (x, file, name) => { await home(x); await x.pick('Import', [file]); await x.until(`document.querySelector('.name')?.value === '${name}'`, `the notebook ${name}`, 20000); await sleep(300); };
const here = async (x, size) => { const { all, own } = await stored(x); return all.some(f => f.size === size && f.at === 'own' && own[f.id] === size); };
const waitFor = async (what, ms = 20000) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(150)) if (await what()) return true; return false; };

const apart = `localStorage.setItem('sync-fast', 'off'); localStorage.setItem('cloud', 'trial')`;
await Promise.all([again(a, `localStorage.setItem('device-name', 'Laptop'); ${apart}`), again(c, `localStorage.setItem('device-name', 'iPad'); ${apart}`)]);
const size = statSync(pdf).size;

/* ---------- a PDF is a file of its own ---------- */
await knobs({ hold: 7000 });
await add(a, pdf, 'Lecture');
const mine = await stored(a), id = mine.all[0]?.id;
t.ok('an imported PDF is a file of its own, and the database only knows about it', mine.all.length === 1 && mine.all[0].at === 'own' && mine.all[0].size === size && !mine.inside.length && mine.own[id] === size, JSON.stringify(mine));
t.ok('and its slides show', await shows(a) > 12);

/* ---------- the other device looks while it is still going up ---------- */
void syncNow(a).catch(() => {});
for (let i = 0; i < 12 && !await c.js(has('Lecture')); i++) { await syncNow(c); await sleep(200); }
t.ok('the notebook is there before its PDF', await c.js(has('Lecture')) && !(await stored(c)).all.length);
await go(c, 'Lecture');
await c.until(`document.querySelector('.coming')`, 'what it says about the PDF', 8000);
t.ok('it says that Drive does not have it yet', /not in Google Drive yet/.test(await bar(c)), await bar(c));
await c.shot('storage-away.png');
await c.js('window.before = window.surface');
await c.draw(c.line(420, 330, 640, 380), 220); await sleep(250);
t.ok('and can be written in meanwhile', await c.js('doc.ink(doc.pages[0].id).length') === 1);
await knobs({ hold: 0, slow: 350 });
let said = '', n = 0;
const came = await waitFor(async () => { if (++n % 14 === 0) await syncNow(c); const b = await bar(c); if (/Getting/.test(b)) { if (!said) await c.shot('storage-coming.png'); said = b; } return here(c, size); });
t.ok('it comes by itself, whole', came, JSON.stringify(await stored(c)));
t.ok('and says how far it is', /Getting the PDF: \d.* of 13 MB/.test(said), said);
t.ok('then the slides show', await shows(c) > 12);
t.ok('without opening the notebook again, and with what was written', await c.js(`window.before === window.surface && doc.ink(doc.pages[0].id).length === 1 && !document.querySelector('.coming')`));
await c.shot('storage-here.png');

/* ---------- the download breaks off half way ---------- */
await home(c);
const second = another('Second'), secondSize = statSync(second).size;
await add(a, second, 'Second'); await syncNow(a);
await waitFor(async () => (await knobs()).files.some(f => +f.size === secondSize));
await knobs({ cut: 2, slow: 0 });
await syncNow(c); await c.until(has('Second'), 'the second notebook', 8000);
t.ok('a PDF whose download breaks off comes all the same', await waitFor(() => here(c, secondSize)), JSON.stringify(await stored(c)));

/* ---------- the app is closed half way ---------- */
const third = another('Third'), thirdSize = statSync(third).size;
await add(a, third, 'Third'); await syncNow(a);
await waitFor(async () => (await knobs()).files.some(f => +f.size === thirdSize));
await knobs({ slow: 900 });
await syncNow(c);
const partial = async () => { const { all, own } = await stored(c); return Object.entries(own).find(([k, s]) => s > 0 && !all.some(f => f.id === k)); };
let part; await waitFor(async () => part = await partial(), 8000);
t.ok('a part of it is on the device', part?.[1] > 0 && part[1] < thirdSize, JSON.stringify(part));
await again(c); await knobs({ slow: 0 });
t.ok('after opening the app again the rest comes', await waitFor(() => here(c, thirdSize)), JSON.stringify(await stored(c)));
const { log } = await knobs(), asked = log.filter(([, name, n]) => name.startsWith('file-') && !name.endsWith('.json') && n);
t.ok('from where it stopped', asked.length > 0 && asked.every(([, , , from]) => from >= part[1]), JSON.stringify([part, asked]));

/* ---------- without internet ---------- */
const fourth = another('Fourth'), fourthSize = statSync(fourth).size;
await add(a, fourth, 'Fourth'); await syncNow(a);
await waitFor(async () => (await knobs()).files.some(f => +f.size === fourthSize));
await knobs({ slow: 700 });
await syncNow(c); await c.until(has('Fourth'), 'the fourth notebook', 8000);
await knobs({ off: 1 }); await go(c, 'Fourth');
await c.until(`/did not come through|offline/.test(document.querySelector('.coming')?.textContent ?? '')`, 'that it did not come through', 12000);
t.ok('when Drive can not be reached, it says so', true);
await knobs({ off: 0, slow: 0 });
t.ok('and it comes once Drive is there again', await waitFor(() => here(c, fourthSize)) && await shows(c) > 12);

t.ok('nothing is left over but the four files', Object.keys((await stored(c)).own).length === 4);

const failed = t.done([...a.errors, ...c.errors].filter(e => !/503|Failed to load resource/.test(e)));
await stop(failed ? 1 : 0);
