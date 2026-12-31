// Groups of places on a whiteboard: they make themselves, have a name, and are in the list, in the arrows, in the steps of the zoom button and in the overview.
import { checks, open, sleep } from './chrome.mjs';
const c = await open(process.argv[2]), t = checks('board-groups');
process.on('uncaughtException', async e => { console.log(e.stack); t.done(c.errors); await c.shot('board-groups-error.png'); process.exit(1); });
const still = () => c.until('surface.isReady && !surface.motion && !surface.work && surface.view.s === surface.S && surface.covered() && !surface.farDue && !surface.raf', 'everything to settle', 9000);
const go = async (x, y, s = 1) => { await c.js(`surface.jumpTo({ page: doc.pages[0].id, x: ${x}, y: ${y}, s: surface.home * ${s} })`); await sleep(120); await still(); };
const view = () => c.js('({ ...surface.position() })'), near = (a, b) => Math.hypot(a.x - b.x, a.y - b.y) * b.s < 3 && Math.abs(a.s / b.s - 1) < .003;
const groups = () => c.js('surface.allPlaces() && surface.groups.map(g => ({ id: g.id, name: g.name ?? null, n: g.places.length, box: g.box, titled: !!g.titled }))');
const label = () => c.js(`[...document.querySelectorAll('.board-bar button')].map(b => b.getAttribute('aria-label')).length && [...document.querySelectorAll('.board-bar button')].find(b => b.textContent.includes('%')).getAttribute('aria-label')`);
const zoomButton = async () => { await c.js(`[...document.querySelectorAll('.board-bar button')].find((b, i, all) => b === (all.find(q => /Show /.test(q.getAttribute('aria-label'))) ?? all.find(q => /^Back to where/.test(q.getAttribute('aria-label'))))).click()`); await sleep(1000); await still(); };
/** A few lines at the middle of this place. */
const write = async (x, y) => { await go(x, y); for (let r = 0; r < 3; r++) for (let k = 0; k < 2; k++) await c.draw(u => [450 + k * 130 + 110 * u, 370 + r * 45 + 10 * Math.sin(u * 20 + r)], 50); await sleep(120); };

await c.click('New whiteboard'); await c.until('window.surface && surface.isReady', 'the board to open'); await still();
for (const [x, y] of [[0, 0], [800, 0], [800, 600], [9000, 1500], [9700, 1500], [-3000, 14000]]) await write(x, y);
await sleep(500); await still();
let g = await groups();
t.ok('places near each other make a group', g.length === 3 && g.map(q => q.n).join() === '1,2,3', JSON.stringify(g.map(q => q.n)));

// The list
await c.click('Places'); await sleep(500);
const heads = () => c.js(`[...document.querySelectorAll('.group-head')].map(h => [h.querySelector('h3').textContent, h.querySelector('small').textContent])`);
t.ok('the list has a heading for every group', (await heads()).length === 3 && /^2 places, /.test((await heads())[1][1]), JSON.stringify(await heads()));
t.ok('a group with one place shows its name once', await c.js(`document.querySelectorAll('.places ol')[0].querySelectorAll('.unnamed').length`) === 0);
const name = async (nth, text) => { await c.js(`document.querySelectorAll('.group-head')[${nth}].querySelector('[aria-label^="Actions"]').click()`); await sleep(150); await c.js(`[...document.querySelectorAll('.popover button, [role=menuitem]')].find(b => /^(Name|Rename)…$/.test(b.textContent.trim())).click()`); await sleep(250); await c.js(`document.querySelector('dialog[open] input').select(); 0`); await c.type(text); await c.key('Enter'); await sleep(500); };
await name(2, 'Physics'); g = await groups();
t.ok('a group can get a name', g.some(q => q.name === 'Physics' && q.titled && q.n === 3), JSON.stringify(g.map(q => [q.name, q.n])));
t.ok('it is a title on the board, with big letters', await c.js(`(() => { const b = doc.typed(doc.pages[0].id)[0].rec.typed; return b.doc.content[0].attrs.level === 0 && b.text === 'Physics'; })()`));
const at = (await heads()).findIndex(h => h[0] === 'Physics'); await name(at, 'Physics 2'); g = await groups();
t.ok('and another one, without a second title', g.some(q => q.name === 'Physics 2') && await c.js('doc.typed(doc.pages[0].id).length') === 1);
await c.click('Undo'); await sleep(400); t.ok('which can be undone', (await groups()).some(q => q.name === 'Physics'));
await c.js(`[...document.querySelectorAll('.group-head > button:first-child')].find(b => b.textContent.startsWith('Physics')).click()`); await sleep(1100); await still();
const phys = (await groups()).find(q => q.name === 'Physics'), seen = () => c.js(`(() => { const b = surface.seen(); b.x1 -= surface.panel / surface.view.s; return b; })()`), holds = (a, b) => a.x0 <= b.x0 + 1 && a.y0 <= b.y0 + 1 && a.x1 >= b.x1 - 1 && a.y1 >= b.y1 - 1;
t.ok('a tap on its name shows all of it', holds(await seen(), phys.box), JSON.stringify([await seen(), phys.box])); await c.shot('board-groups-1-list.png');
t.ok('its letters are 64 high on the board', await c.js(`(() => { const h = document.querySelector('.sheet h1[data-title]'); return h && getComputedStyle(h).fontSize; })()`) === '64px');
await c.click('Close places'); await sleep(200);

// The arrows
await go(5000, 400); await c.until(`document.querySelector('.way')`, 'the arrows', 4000);
const ways = await c.js(`[...document.querySelectorAll('.way')].map(w => w.textContent)`); await c.shot('board-groups-2-arrows.png');
t.ok('an empty screen has an arrow for every group, with how far it is', ways.length === 3 && ways.some(w => /^Physics\d+ screens$/.test(w)), ways.join(' | '));
await c.js(`[...document.querySelectorAll('.way')].find(w => w.textContent.startsWith('Physics')).click()`); await sleep(1100); await still();
t.ok('a tap on one shows all of the group', holds(await seen(), phys.box));

// The button in steps
await go(800, 600); const from = await view(); t.ok('first the button shows the whole of what you are in', /Show the whole board/.test(await label()), await label());
await zoomButton(); t.ok('the first tap shows the group', holds(await seen(), phys.box) && !await c.js(`!!document.querySelector('.all-groups')`) && /Show all groups/.test(await label()), await label());
await zoomButton(); const cards = () => c.js(`[...document.querySelectorAll('.all-groups button')].map(b => { const r = b.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height, text: b.querySelector('b').textContent }; })`), all = await cards(); await c.shot('board-groups-3-all.png');
t.ok('the second one shows all groups, each big enough to read', all.length === 3 && all.every(q => q.w >= 120 && q.h >= 80 && q.x >= 0 && q.y >= 0 && q.x + q.w <= 1180 && q.y + q.h <= 760), JSON.stringify(all.map(q => Object.values(q).slice(0, 4).map(Math.round))));
const P = all.find(q => q.text === 'Physics'), [A, B] = all.filter(q => q !== P).sort((a, b) => a.y - b.y);
t.ok('they lie as they do on the board', A.x > P.x + P.w && B.y > P.y + P.h && all.every((a, i) => all.slice(i + 1).every(b => a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y)));
t.ok('with their ink', await c.js(`[...document.querySelectorAll('.all-groups canvas')].every(k => { const d = k.getContext('2d').getImageData(0, 0, k.width, k.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 90) n++; return n > 150; })`));
await zoomButton(); t.ok('the third one goes back to where you were', near(await view(), from) && !await c.js(`!!document.querySelector('.all-groups')`), JSON.stringify([await view(), from]));
await zoomButton(); await zoomButton(); await c.key('Escape'); await sleep(1000); await still(); t.ok('and so does Escape', near(await view(), from) && !await c.js(`!!document.querySelector('.all-groups')`));
await go(5000, 6000); await zoomButton(); t.ok('where no group is, the first tap shows all of them', await c.js(`!!document.querySelector('.all-groups')`));
await c.js(`[...document.querySelectorAll('.all-groups button')].find(b => b.textContent.startsWith('Physics')).click()`); await sleep(1100); await still();
t.ok('a tap on a picture goes there', holds(await seen(), phys.box) && !await c.js(`!!document.querySelector('.all-groups')`));

// Far out
await c.js(`surface.jumpTo({ page: doc.pages[0].id, x: 3500, y: 6500, s: 0.05 })`); await sleep(300); await still(); await c.shot('board-groups-4-far.png');
t.ok('far out a small group has one name, and its places none', await c.js(`surface.names.filter(n => n.el.checkVisibility() && n.group).length === 2 && surface.names.filter(n => n.el.checkVisibility() && !n.group).length === 1`));
t.ok('every group has a coarse picture of its own, that is sharp enough to read', await c.js(`surface.fars.length === 3 && surface.fars.every(f => f.res > .45)`), await c.js('surface.fars.map(f => f.res).join()'));
// Two that grow together
for (let i = 1; i < 8; i++) await write(800 + i * 1030, 600 + i * 110); await sleep(400); g = await groups();
t.ok('groups that grow together become one, and keep the name', g.length === 2 && g.some(q => q.name === 'Physics' && q.n === 12), JSON.stringify(g.map(q => [q.name, q.n])));
// The picture on the shelf, and opening it again
await still(); await sleep(400); await c.js(`location.hash = '#/'`); await sleep(1500);
const rec = await c.js(`new Promise(r => { const o = indexedDB.open('interleaf'); o.onsuccess = () => { const q = o.result.transaction('thumbs').objectStore('thumbs').getAll(); q.onsuccess = () => { o.result.close(); r(q.result.filter(x => x.id.startsWith('board:')).map(x => x.parts?.length)); }; }; })`);
t.ok('the picture for the shelf has every group', rec.join() === '2', rec); await c.shot('board-groups-5-shelf.png');
await c.js(`history.back()`); await c.until('window.surface?.isReady && surface.fars.length', 'the board again', 9000); await still(); t.ok('and the board opens with them', (await groups()).length === 2);
t.done(c.errors); await c.close();
