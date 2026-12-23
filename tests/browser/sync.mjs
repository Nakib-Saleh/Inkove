// Fast sync: two devices on the same Wi-Fi find each other through the trial server and send every
// change straight across. Each Chrome has its own storage, like two devices.
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checks, open, serve, sleep } from './chrome.mjs';
const server = await serve(8466, { signal: true }), t = checks('sync');
const a = await open(server.url), b = await open(server.url);
const fail = async e => { console.log(e.stack); t.done([...a.errors, ...b.errors]); await Promise.all([a.close(), b.close()]); server.stop(); process.exit(1); };
process.on('uncaughtException', fail); process.on('unhandledRejection', fail);
const name = async (c, n) => { await c.js(`localStorage.setItem('device-name', ${JSON.stringify(n)}); location.reload()`); await c.until('document.querySelector("#root > :not(.before-app)")', 'the app again', 15000); };
await name(a, 'Laptop'); await name(b, 'iPad');
const connected = (c, to) => c.until(`document.querySelector('.sync-state')?.textContent.includes(${JSON.stringify(`Connected to ${to}`)})`, `connected to ${to}`, 20000);
await Promise.all([connected(a, 'iPad'), connected(b, 'Laptop')]);
t.ok('the two devices find each other and connect', true);
t.ok('a green mark in the sidebar shows fast sync is connected', await a.js(`document.querySelector('.sync-row .fast-mark.live')?.getAttribute('aria-label')`) === 'Fast sync: connected to iPad. Tap to sync now.');
await a.shot('fast-sync-mark.png');
await a.click('Hide sidebar'); await sleep(150);
t.ok('with the sidebar hidden, a green dot on its button shows it', await a.js(`(() => { const d = document.querySelector('.lead .fast-dot'); return !!d && d.getBoundingClientRect().width > 4 && getComputedStyle(d).backgroundColor !== 'rgba(0, 0, 0, 0)'; })()`));
await a.shot('fast-sync-dot.png');
await a.js(`document.querySelector('.lead button').click()`); await a.until(`document.querySelector('.sync-state')`, 'the sidebar again');

/* ---------- notebooks ---------- */
await a.click('New notebook'); await a.until('window.doc && doc.ink(doc.pages[0].id)', 'the notebook');
await a.click('Notebook name'); await a.type('Physics'); await a.key('Enter');
const book = await a.js('doc.id');
await b.until(`[...document.querySelectorAll('.tree a')].some(x => x.textContent.includes('Physics'))`, 'the notebook on the other device', 5000);
t.ok('a new notebook appears on the other device with its name', true);
await b.js(`location.hash = '#/notebook/${book}'`); await b.until(`window.doc?.id === '${book}' && doc.ink(doc.pages[0].id)`, 'the notebook open on the other device');
let began = Date.now();
await a.draw(u => [500 + 260 * u, 260 + 30 * Math.sin(u * 12)], 250);
const drawnAt = Date.now();
await b.until(`doc.ink(doc.pages[0].id).length === 1`, 'the stroke on the other device', 5000);
const took = Date.now() - drawnAt;
t.ok('a stroke shows on the other device in well under a second', took < 800, `${took} ms`);
t.ok('it is the same stroke', await b.js('doc.ink(doc.pages[0].id)[0].rec.id') === await a.js('doc.ink(doc.pages[0].id)[0].rec.id'));
await b.draw(u => [500 + 260 * u, 420 + 30 * Math.sin(u * 12)], 250);
await a.until(`doc.ink(doc.pages[0].id).length === 2`, 'the other way round', 5000);
t.ok('and the other way round', true);
// It is drawn, not only stored
await sleep(300);
const inkOn = c => c.js(`(() => { const cv = surface.views[0].canvas, x = cv.getContext('2d'), r = cv.getBoundingClientRect(), k = cv.width / r.width; let n = 0; const d = x.getImageData(0, 0, cv.width, cv.height).data; for (let i = 0; i < d.length; i += 16) if (d[i + 3] > 0 && d[i] < 120 && d[i + 1] < 120 && d[i + 2] < 120) n++; return n; })()`);
t.ok('the stroke from the other device is drawn', await inkOn(b) > 50 && Math.abs(await inkOn(a) - await inkOn(b)) < (await inkOn(a)) * 0.2, `${await inkOn(a)} ${await inkOn(b)}`);
await b.js('doc.addPage(); 0');
await a.until(`doc.pages.length === 2`, 'the new page', 5000);
t.ok('a new page appears too', true);
// Erasing
await a.js(`doc.change([doc.ink(doc.pages[0].id)[0]], []); 0`);
await b.until(`doc.ink(doc.pages[0].id).length === 1`, 'the erased stroke gone', 5000);
t.ok('erasing on one device erases on the other', true);
// A neat shape with its fill, changing it later, and undoing it
await a.draw(u => { const q = u * 4, i = Math.min(3, Math.floor(q)), f = q - i, p = [[520, 500], [700, 502], [698, 600], [521, 598], [522, 496]]; return [p[i][0] + (p[i + 1][0] - p[i][0]) * f, p[i][1] + (p[i + 1][1] - p[i][1]) * f]; }, 420, { hold: 620 });
const shapeOn = c => c.js(`(() => { const r = doc.ink(doc.pages[0].id).find(i => i.rec.shape)?.rec; return r ? { is: r.shape + ' ' + r.fill, pts: [...r.pts] } : null; })()`), shape = `doc.ink(doc.pages[0].id).find(i => i.rec.shape)?.rec`;
await b.until(`${shape}?.shape === 'polygon'`, 'the shape on the other device', 5000).catch(() => {});
const [sa, sb] = [await shapeOn(a), await shapeOn(b)];   // places are sent in thousandths
t.ok('a shape comes across with its corners and fill', sa?.is === 'polygon tint' && sb?.is === sa.is && sa.pts.length === 12 && sb.pts.length === 12 && sa.pts.every((v, i) => Math.abs(v - sb.pts[i]) <= 0.001), JSON.stringify([sa, sb]));
await b.js(`(() => { const i = doc.ink(doc.pages[0].id).find(i => i.rec.shape); doc.change([i], [new i.constructor({ ...i.rec, id: crypto.randomUUID(), fill: '#2563eb' })]); })()`);
t.ok('another fill comes across too', await a.until(`${shape}?.fill === '#2563eb'`, 'the new fill', 5000).then(() => true, () => false));
await b.js('doc.undo(); 0'); await a.until(`${shape}?.fill === 'tint'`, 'the first fill', 5000).catch(() => {});
await a.click('Undo'); t.ok('undo brings back the rough drawing on both', await b.until(`!${shape}`, 'no shape', 5000).then(() => true, () => false));

/* ---------- pictures ---------- */
await a.js(`(async () => { const cv = document.createElement('canvas'); cv.width = 300; cv.height = 200; const x = cv.getContext('2d'); x.fillStyle = '#e00000'; x.fillRect(0, 0, 300, 200); const f = new File([await new Promise(r => cv.toBlob(r, 'image/png'))], 'red.png', { type: 'image/png' }); const d = new DataTransfer(); d.items.add(f); dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); })()`);
await b.until(`doc.ink(doc.pages[0].id).some(i => i.rec.src)`, 'the picture on the other device', 6000);
const src = await b.js(`doc.ink(doc.pages[0].id).find(i => i.rec.src).rec.src`);
await b.until(`new Promise(r => { const q = indexedDB.open('interleaf'); q.onsuccess = () => { q.result.transaction('files').objectStore('files').getKey(${JSON.stringify(src)}).onsuccess = e => { q.result.close(); r(!!e.target.result); }; }; })`, 'the picture file', 6000);
t.ok('a pasted picture comes across with its file', true);

// Your own paper: plain until its picture has come
const planner = join(mkdtempSync(join(tmpdir(), 'inkove-sync-')), 'planner.png');
writeFileSync(planner, Buffer.from(await a.js(`(() => { const v = document.createElement('canvas'); v.width = 300; v.height = 400; const x = v.getContext('2d'); x.fillStyle = '#0a7a3c'; x.fillRect(0, 0, 300, 400); return v.toDataURL('image/png').split(',')[1]; })()`), 'base64'));
await a.js('surface.goTo(1)'); await b.js('surface.goTo(1)'); await sleep(500);
await a.click('Paper'); await a.pick('Use a PDF or a picture as paper', [planner]); await a.until('doc.pages[1].paper.file', 'the own paper', 8000);
const green = `(() => { const v = surface.views[1], d = v.canvas && v.drawn === v.version && v.canvas.getContext('2d').getImageData(v.canvas.width / 2, 200, 1, 1).data; return !!d && d[1] > 100 && d[0] < 40; })()`;
t.ok('your own paper shows on both devices', await a.until(green, 'the paper here').then(() => b.until(green, 'the paper on the other device', 8000)).then(() => true, e => { console.log(e.message); return false; }));

/* ---------- typed pages ---------- */
await a.click('New page'); await a.until('window.layer?.view && window.page', 'the page'); await sleep(100);
await a.js(`document.querySelector('.text-title').focus()`); await a.type('Lecture notes'); await sleep(60);
await a.js(`page.focus()`); await a.type('First line from the laptop.'); await sleep(700);
const pageId = await a.js('page.id');
await b.js(`location.hash = '#/page/${pageId}'`); await b.until(`window.page?.id === '${pageId}' && page.view.state.doc.textContent.includes('First line')`, 'the page on the other device', 6000);
t.ok('a typed page comes across with its title and text', await b.js(`document.querySelector('.text-title').textContent`) === 'Lecture notes');
// Typing on one shows on the other, while it is open
await a.key('Enter'); await a.type('Second line.'); began = Date.now();
await b.until(`page.view.state.doc.textContent.includes('Second line.')`, 'typing on the other device', 5000);
t.ok('typing shows on the other device within about a second', Date.now() - began < 1600, `${Date.now() - began} ms`);
// Both type at once: nothing is lost, and both end the same
await b.js(`(() => { const s = page.view.state, S = s.selection.constructor; page.view.dispatch(s.tr.setSelection(S.atStart(s.doc))); page.focus(); })()`);
await Promise.all([b.type('iPad wrote this. '), a.type(' Laptop wrote this.')]);
const text = c => c.js('page.view.state.doc.textContent');
await a.until(`page.view.state.doc.textContent.includes('iPad wrote this.')`, 'the iPad text on the laptop', 8000);
await b.until(`page.view.state.doc.textContent.includes('Laptop wrote this.')`, 'the laptop text on the iPad', 8000);
await sleep(1500);
t.ok('typing on both at once keeps both', (await text(a)).includes('iPad wrote this.') && (await text(a)).includes('Laptop wrote this.'), await text(a));
t.ok('and both show the same page', await text(a) === await text(b), `${await text(a)} | ${await text(b)}`);
const undone = await a.js(`(() => { const before = page.view.state.doc.textContent; page.undo(); const after = page.view.state.doc.textContent; page.redo(); return [before, after]; })()`);
t.ok('undo still undoes only what was typed here', undone[0].includes('iPad wrote this.') && undone[1].includes('iPad wrote this.') && !undone[1].includes('Laptop wrote this.'), JSON.stringify(undone));
await sleep(1200);

/* ---------- apart, then together again ---------- */
const toggleFast = async c => { await c.click('Settings and backup'); await c.until(`document.querySelector('label.check input')`, 'the fast sync switch').catch(async e => { await c.shot('sync-switch.png'); console.log(await c.js('document.body.innerText.slice(0, 600)')); throw e; }); await c.js(`document.querySelector('label.check input').click()`); await sleep(100); await c.click('Done'); };
await toggleFast(b);
await a.until(`document.querySelector('.sync-state span')?.textContent === 'Fast sync is on' && document.querySelector('.fast-mark') && !document.querySelector('.fast-mark.live')`, 'the devices apart', 6000).catch(async e => { console.log('row:', await a.js(`document.querySelector('.sync-state')?.outerHTML`)); throw e; });
t.ok('apart, the mark turns grey, and with fast sync off there is none', await b.js(`!document.querySelector('.fast-mark') && !document.querySelector('.fast-dot')`));
await a.click('Settings and backup'); await sleep(100);
await a.until(`document.querySelector('.sync p[role=status]')?.textContent.startsWith('Looking for your other devices')`, 'the iPad no longer found', 12000);
t.ok('Settings offers to connect now', await a.js(`[...document.querySelectorAll('.sync button')].some(x => x.textContent === 'Connect now')`));
await a.click('Connect now'); await sleep(150);
t.ok('which says it is connecting', await a.js(`document.body.innerText.includes('Connecting to your other devices…')`));
await a.click('Done');
await a.js(`(() => { const s = page.view.state, S = s.selection.constructor; page.view.dispatch(s.tr.setSelection(S.atEnd(s.doc))); page.focus(); })()`);
await a.key('Enter'); await a.type('Written on the laptop while apart.');
await b.js(`(() => { const s = page.view.state, S = s.selection.constructor; page.view.dispatch(s.tr.setSelection(S.atEnd(s.doc))); page.focus(); })()`);
await b.key('Enter'); await b.type('Written on the iPad while apart.');
await sleep(800);
await toggleFast(b);
await Promise.all([connected(a, 'iPad'), connected(b, 'Laptop')]);
await a.until(`page.view.state.doc.textContent.includes('Written on the iPad while apart.')`, 'the iPad text after meeting again', 8000);
await b.until(`page.view.state.doc.textContent.includes('Written on the laptop while apart.')`, 'the laptop text after meeting again', 8000);
await sleep(1500);
t.ok('changes made apart are merged when the devices meet again', await text(a) === await text(b) && (await text(a)).includes('laptop while apart') && (await text(a)).includes('iPad while apart'), `${await text(a)} | ${await text(b)}`);
t.ok('each new line stays its own paragraph', await a.js(`page.view.state.doc.childCount`) === 4, await a.js(`page.view.state.doc.toString()`));

/* ---------- handwriting on a typed page ---------- */
await a.click('In the page').catch(() => {});
const blocks = c => c.js(`(() => { let n = 0; page.view.state.doc.descendants(x => { if (x.type.name === 'ink') n += x.attrs.strokes.length; }); return n + layer.areas.filter(r => r.kind !== 'block').reduce((s, r) => s + r.strokes.length, 0); })()`);
const end = await a.js(`(() => { const r = document.querySelector('.text-body').getBoundingClientRect(), last = page.view.dom.lastElementChild.getBoundingClientRect(); return [r.left + 120, last.bottom + 60]; })()`);
await a.draw(a.line(end[0], end[1], end[0] + 30, end[1]), 80); await sleep(200);   // the first touch brings the pens
await a.click('Ballpoint'); await sleep(60);
await a.draw(u => [end[0] + 200 * u, end[1] + 20 * Math.sin(u * 9)], 250); await sleep(900);
await a.until(`layer.areas.some(r => r.strokes.length)`, 'handwriting on the typed page', 3000).catch(async e => { console.log(end, await a.js('innerHeight'), await a.js('JSON.stringify(layer.areas.map(r => [r.kind, r.strokes.length]))')); await a.shot('sync-ink.png'); throw e; });
await b.until(`layer.areas.some(r => r.strokes.length)`, 'handwriting on the typed page on the other device', 6000);
t.ok('handwriting on a typed page comes across', await blocks(b) === await blocks(a), `${await blocks(a)} ${await blocks(b)}`);

/* ---------- writing stays smooth while connected ---------- */
// A page with a lot of handwriting is sent whole after each change. The pen must not feel it.
await a.js(`(() => { const s = page.view.state, ink = s.schema.nodes.ink, strokes = []; for (let n = 0; n < 600; n++) { let x = 20 + Math.random() * 600, y = 10 + Math.random() * 380; const pts = []; for (let i = 0; i < 45; i++) { x += Math.random() * 2; y += Math.random() * 2 - 1; pts.push(x, y, 1.2); } strokes.push({ id: crypto.randomUUID(), page: '', order: n, pen: 'ball', color: '#1f3a8a', size: 1.3, pts: Float32Array.from(pts) }); } page.view.dispatch(s.tr.insert(s.doc.content.size, ink.create({ id: crypto.randomUUID(), strokes, h: 400 }))); })()`);
await b.until(`(() => { let n = 0; page.view.state.doc.descendants(x => { if (x.type.name === 'ink') n += x.attrs.strokes.length; }); return n > 600; })()`, 'the big drawing on the other device', 8000);
await a.send('Emulation.setCPUThrottlingRate', { rate: 4 });   // closer to an iPad than a laptop is
await a.js(`import('data:text/javascript,').then(() => { const t = []; window.frameTimes = t; let p = 0; requestAnimationFrame(function f(n) { if (p) t.push(n - p); p = n; if (window.frameTimes === t) requestAnimationFrame(f); }); })`);
const below = await a.js(`(() => { const r = document.querySelector('.text-body').getBoundingClientRect(), last = page.view.dom.lastElementChild.getBoundingClientRect(); return [r.left + 80, Math.min(innerHeight - 140, last.bottom + 50)]; })()`);
await a.js(`page.view.dom.lastElementChild.scrollIntoView({ block: 'center' })`); await sleep(300);
const spot = await a.js(`(() => { const r = page.view.dom.lastElementChild.getBoundingClientRect(); return [r.left + 60, r.top + 60]; })()`);
void below;
await a.js('window.frameTimes.splice(0)');
for (let n = 0; n < 8; n++) { await a.draw(u => [spot[0] + 30 * n + 25 * u, spot[1] + 20 * Math.sin(u * 7)], 220); await sleep(120); }
const frames = (await a.js('window.frameTimes.splice(0)')).sort((x, y) => x - y), worst = frames[Math.floor(frames.length * 0.95)];
console.log(`  writing a word on a page full of handwriting, while connected: ${frames.length} frames, typical ${frames[frames.length >> 1]?.toFixed(1)} ms, worst 5% ${worst?.toFixed(1)} ms`);
t.ok('writing stays smooth while connected, on a slow processor', worst < 20, `worst 5% ${worst?.toFixed(1)} ms`);
await a.send('Emulation.setCPUThrottlingRate', { rate: 1 });
await b.until(`(() => { let n = 0; page.view.state.doc.descendants(x => { if (x.type.name === 'ink') n += x.attrs.strokes.length; }); return n >= 608; })()`, 'the word on the other device', 9000);
t.ok('and the word arrives once the pen pauses', true);

/* ---------- renaming and the trash ---------- */
await b.js(`location.hash = '#/'`); await sleep(300);
await a.js(`location.hash = '#/'`); await sleep(300);
await a.click('Actions for Physics'); await a.click('Move to trash'); await sleep(200);
await b.until(`![...document.querySelectorAll('.tree a')].some(x => x.textContent.includes('Physics'))`, 'the trashed notebook gone on the other device', 5000);
t.ok('moving to the trash comes across', true);

const failed = t.done([...a.errors, ...b.errors]);
await Promise.all([a.close(), b.close()]); server.stop();
process.exit(failed ? 1 : 0);
