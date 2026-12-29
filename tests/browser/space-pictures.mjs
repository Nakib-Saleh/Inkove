// Pictures that are away on typed pages and in notebooks, and an app that is closed at any moment while files come and go.
import { statSync } from 'node:fs';
import { kept, sleep, stored } from './chrome.mjs';
import { file, photo } from './deck.mjs';
import { both, NAMES, waitFor } from './two-devices.mjs';
const { a, c, t, stop, knobs, again, syncNow, home, holds, age, begin } = await both('space-pictures', 8508);
t.ok('the iPad has everything', await begin(), await holds(c));

/* ---------- pictures on a typed page, and on a notebook page ---------- */
const field = photo('field.png', 1100, 700), fieldSize = statSync(field).size;
await home(c); await c.pick('Import', [file('Fields.md', '# Fields\n\nBefore the picture.\n\n![A field](field.png)\n\nAfter the picture.\n'), field]);
await c.until(`document.querySelector('.typed .picture img')?.naturalWidth > 1000`, 'the picture', 8000); await sleep(300);
const box = () => c.js(`(() => { const r = document.querySelector('.typed .picture img').getBoundingClientRect(), last = [...document.querySelectorAll('.typed p')].find(p => /After/.test(p.textContent)).getBoundingClientRect(); return [r.width, r.height, last.top].map(Math.round).join(); })()`), was = await box(), page = await c.js('location.hash');
await home(c); await c.click('New notebook'); await c.until('window.doc && doc.ink(doc.pages[0].id)', 'a notebook'); const book = await c.js('location.hash');
await c.js(`(async () => { const cv = document.createElement('canvas'); cv.width = 1000; cv.height = 800; const g = cv.getContext('2d'), d = g.createImageData(1000, 800); for (let i = 0; i < d.data.length; i += 4) { d.data[i] = 220 + Math.random() * 30; d.data[i + 1] = Math.random() * 40; d.data[i + 2] = Math.random() * 40; d.data[i + 3] = 255; } g.putImageData(d, 0, 0); const f = new File([await new Promise(r => cv.toBlob(r, 'image/png'))], 'red.png', { type: 'image/png' }), t = new DataTransfer(); t.items.add(f); dispatchEvent(new ClipboardEvent('paste', { clipboardData: t, bubbles: true, cancelable: true })); })()`);
await c.until('doc.ink(doc.pages[0].id).length === 1', 'the red picture'); await sleep(400);
const red = () => c.js(`(() => { let most = 0; for (const s of document.querySelectorAll('.sheet canvas')) { if (!s.width) continue; const o = document.createElement('canvas'); o.width = o.height = 40; const g = o.getContext('2d'); g.drawImage(s, 0, 0, 40, 40); const d = g.getImageData(0, 0, 40, 40).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] > 180 && d[i + 1] < 90 && d[i + 3] > 200) n++; most = Math.max(most, n); } return most; })()`), before = await red();
await syncNow(c); await sleep(300); const pics = (await stored(c)).all.filter(f => f.type); t.ok('both pictures are files of their own', pics.length === 2 && pics.some(f => f.size === fieldSize) && before > 50, JSON.stringify([pics, before]));
/** Takes these off the iPad, as Remove does. */
const off = ids => c.js(`(async () => { const db = await new Promise(r => { const q = indexedDB.open('interleaf'); q.onsuccess = () => r(q.result); }), tx = db.transaction('stored', 'readwrite'), s = tx.objectStore('stored'); for (const id of ${JSON.stringify(ids)}) s.get(id).onsuccess = e => s.put({ ...e.target.result, came: 1, shown: 0, off: true }); await new Promise(r => { tx.oncomplete = r; }); db.close(); })()`);
await home(c); await off(pics.map(f => f.id)); await again(c); await syncNow(c);
t.ok('they leave', await waitFor(async () => { const { own } = await stored(c); return !pics.some(f => f.id in own); }, 10000), JSON.stringify(await stored(c)));
await knobs({ off: 1 }); await c.js(`location.hash = ${JSON.stringify(page)}`); await c.until(`document.querySelector('.typed .picture.away img')?.naturalWidth > 0`, 'the small copy', 8000); await sleep(200);
const small = await box(); t.ok('on a typed page its small copy takes the same room, so that the text does not move', small === was, `${was} then ${small}`); await c.shot('space-picture.png');
await c.js(`location.hash = ${JSON.stringify(book)}`); await c.until('window.doc && doc.ink(doc.pages[0].id)?.length === 1', 'the notebook'); t.ok('on a notebook page the small copy is in its place', await waitFor(async () => Math.abs(await red() - before) < before * 0.1, 4000), `${before} then ${await red()}`); await c.shot('space-placed.png');
await knobs({ off: 0 }); await syncNow(c); t.ok('that one comes back', await waitFor(async () => { const { own } = await stored(c); return pics.filter(f => f.size !== fieldSize).every(f => own[f.id] === f.size); }));
await c.js(`location.hash = ${JSON.stringify(page)}`); t.ok('and so does the other, in the same place', await waitFor(() => c.js(`!document.querySelector('.typed .picture.away') && document.querySelector('.typed .picture img')?.naturalWidth > 1000`)) && await box() === was, await box().catch(() => ''));

/* ---------- the app is closed at any moment ---------- */
let torn = '';
for (let i = 0; i < 6 && !torn; i++) {
  await home(c); await age(c, { One: 40, Two: 3, Three: 90, Four: 20 }); await again(c, `localStorage.setItem('room', '${i % 2 ? 60_000_000 : 13_000_000}')`); await sleep(500 + 450 * i);
  await again(c); const all = await kept(c), there = await stored(c);
  for (const f of there.all) if (f.at === 'own') { const k = all.find(([id]) => id === f.id); if (!k?.[4].startsWith(f.id) || k[3] !== f.size) torn = `round ${i}: ${JSON.stringify([f, k])}`; }
}
t.ok('whatever moment the app is closed at, each file is whole or away', !torn, torn);
await again(c, `localStorage.removeItem('room')`); await c.js(`(async () => { const db = await new Promise(r => { const q = indexedDB.open('interleaf'); q.onsuccess = () => r(q.result); }), tx = db.transaction('stored', 'readwrite'), s = tx.objectStore('stored'); s.getAll().onsuccess = e => { for (const { off, ...r } of e.target.result) s.put(r); }; await new Promise(r => { tx.oncomplete = r; }); db.close(); })()`); await again(c);
t.ok('and all of them come back', await waitFor(async () => await holds(c) === NAMES.join(), 30000), await holds(c));
t.ok('the same as they were', (await kept(c)).filter(f => f[0] !== 'loose').every(([id, , , size, sum]) => size < 0 || sum.startsWith(id)));

t.ok('the laptop has all of it still', await holds(a) === NAMES.join());
await stop();
