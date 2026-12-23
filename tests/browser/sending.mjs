// "Send to Laptop": what is chosen on one device goes to the cursor of the typed page that is open on the other. A part of a
// notebook page arrives as a live window, handwriting from a typed page as handwriting. One undo there takes it away, and when no
// typed page is open there, both say so.
import { checks, open, serve, sleep } from './chrome.mjs';
const server = await serve(8489, { signal: true }), t = checks('sending');
const a = await open(server.url), b = await open(server.url, { width: 820, height: 1180 }), all = [a, b];
const end = async code => { await Promise.all(all.map(c => c.close())); server.stop(); process.exit(code); };
const fail = async e => { console.log(e.stack ?? e); await a.shot('sending-failed-a.png'); await b.shot('sending-failed-b.png'); t.done(all.flatMap(c => c.errors)); await end(1); };
process.on('uncaughtException', fail); process.on('unhandledRejection', fail);
const started = c => c.until('document.querySelector("#root > :not(.before-app)")', 'the app again', 15000);
const name = async (c, n) => { await c.js(`localStorage.setItem('device-name', ${JSON.stringify(n)}); location.reload()`); await started(c); };
const linked = c => c.until(`document.querySelector('.fast-dot, .fast-mark.live')`, 'connected', 20000);
const says = (c, text, ms = 8000) => c.until(`[...document.querySelectorAll('.toast span')].some(s => s.textContent.includes(${JSON.stringify(text)}))`, `"${text}"`, ms);
const rect = (c, sel) => c.js(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; })()`);
const wave = (x, y, w = 140) => u => [x + w * u, y + 9 * Math.sin(u * 30)];
/** The kinds of the blocks of the page on the laptop, in order. */
const blocks = () => a.js(`(() => { const out = []; page.view.state.doc.forEach(n => out.push(n.type.name === 'paragraph' ? n.textContent : n.type.name === 'page' ? 'window' : n.type.name)); return out.join('|'); })()`);
const calm = () => sleep(2800);   // longer than a touch counts as using the screen
await name(a, 'Laptop'); await name(b, 'iPad'); await Promise.all([linked(a), linked(b)]);

/* ---------- the laptop has a typed page open, with the cursor after the second line ---------- */
await a.click('New page'); await a.until('window.page && window.layer?.view', 'a page'); await sleep(100);
await a.type('Optics'); await a.key('Enter'); for (const l of ['First', 'Second', 'Third']) { await a.type(l); await a.key('Enter'); }
await a.js(`(() => { let at = 0; page.view.state.doc.forEach((n, pos) => { if (n.textContent === 'Second') at = pos + 7; }); page.focus(); const s = page.view.state, S = s.selection.constructor; page.view.dispatch(s.tr.setSelection(S.near(s.doc.resolve(at)))); })()`);
await calm();

/* ---------- part of a notebook page, from the iPad ---------- */
await b.click('New notebook'); await b.until('window.doc && doc.ink(doc.pages[0].id)', 'the notebook');
const s = await rect(b, '.surface'); await b.draw(wave(s.x + 120, s.y + 260), 200); await sleep(200); await b.draw(wave(s.x + 120, s.y + 300), 200); await sleep(300);
await b.click('Select with lasso'); await b.draw(u => [s.x + 190 + 120 * Math.cos(u * 6.4), s.y + 280 + 50 * Math.sin(u * 6.4)], 220); await sleep(200);
await b.click('More actions');
t.ok('the lasso menu has "Send to Laptop"', await b.js(`[...document.querySelectorAll('.popover button')].some(x => x.textContent.trim() === 'Send to Laptop')`));
await b.shot('sending-menu.png');
await b.click('Send to Laptop');
await a.until(`layer.areas.some(x => x.win)`, 'a window on the laptop', 15000); await sleep(400);
t.ok('it arrives at the cursor there, as a window', await blocks() === 'First|Second|window|Third|', await blocks());
t.ok('onto that part of the page', await a.js(`(() => { const w = layer.areas.find(x => x.win).win.win; return w.page === ${JSON.stringify(await b.js('doc.pages[0].id'))} && w.area && w.area.x1 - w.area.x0 < 400; })()`), await a.js(`JSON.stringify(layer.areas.find(x => x.win).win.win)`));
await says(b, 'Put on Laptop, at the cursor'); await says(a, 'Put here from iPad'); t.ok('both say so', true);
await a.shot('sending-window.png');
await a.js(`document.querySelector('[aria-label="Undo"]').click()`); await sleep(300);
t.ok('one undo there takes it away', await blocks() === 'First|Second|Third|', await blocks());
await calm();

/* ---------- handwriting from a typed page ---------- */
await b.js(`document.querySelector('.topbar button[aria-label^="Show sidebar"]').click()`); await sleep(200);
await b.click('New page'); await b.until('window.page && window.layer?.view', 'a page on the iPad'); await sleep(100);
await b.type('Sketches'); await b.key('Enter');
await b.js(`(() => { layer.clearSelection(); layer.allowTyping(); page.end(); })()`); await b.type('/'); await sleep(60); await b.type('handwriting'); await sleep(80); await b.key('Enter'); await sleep(150);
await b.js(`layer.penIn()`); await sleep(100); await b.click('Ballpoint'); const k = await rect(b, '.ink-block');
await b.draw(wave(k.x + 60, k.y + 40, 300), 200); await sleep(150); await b.draw(wave(k.x + 60, k.y + 80, 300), 200); await sleep(300);
await b.click('Select with lasso'); await b.draw(u => [k.x + 210 + 200 * Math.cos(u * 6.4), k.y + 60 + 50 * Math.sin(u * 6.4)], 220); await sleep(200);
await b.click('More actions'); await b.click('Send to Laptop');
await a.until(`page.view.state.doc.childCount === 5`, 'handwriting on the laptop', 10000); await sleep(300);
t.ok('handwriting arrives as handwriting at the cursor', await blocks() === 'First|Second|ink|Third|', await blocks());
const got = await a.js(`(() => { let r; page.view.state.doc.forEach(n => { if (n.type.name === 'ink') r = n.attrs; }); return { n: r.strokes.length, h: r.h, ids: r.strokes.map(s => s.id) }; })()`);
t.ok('all of it', got.n === 2, JSON.stringify(got));
t.ok('with strokes of its own', !(await b.js(`JSON.stringify(layer.chosenStrokes().map(s => s.id))`)).includes(got.ids[0]));
await says(b, 'Put on Laptop, at the cursor'); await a.shot('sending-ink.png');
await calm();

/* ---------- a whole page, from the overview ---------- */
await b.js('history.back()'); await b.until('window.surface && location.hash.startsWith("#/notebook/")', 'the notebook again'); await sleep(400);
await b.click('Pages'); await sleep(200); await b.click('Actions for page 1'); await b.click('Send to Laptop');
await a.until(`layer.areas.some(x => x.win)`, 'the page on the laptop', 10000); await sleep(300);
t.ok('a page from the overview arrives whole', await a.js(`!layer.areas.find(x => x.win).win.win.area`));
await b.key('Escape'); await calm();

/* ---------- no typed page open there ---------- */
await a.click('All notes'); await a.until(`location.hash === '#/'`, 'the library on the laptop'); await calm();
await b.click('Select with lasso'); await b.draw(u => [s.x + 190 + 120 * Math.cos(u * 6.4), s.y + 280 + 50 * Math.sin(u * 6.4)], 220); await sleep(200);
await b.click('More actions'); await b.click('Send to Laptop');
await says(b, 'No typed page is open on Laptop'); await says(a, 'no typed page is open here');
t.ok('with no page open there, both say so', true);

t.done(all.flatMap(c => c.errors)); await end(0);
