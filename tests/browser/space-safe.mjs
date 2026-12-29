// Giving space back must never lose anything: what Drive isn't sure to have stays, and exports and backups are complete.
import { statSync } from 'node:fs';
import { sleep } from './chrome.mjs';
import { both, NAMES, waitFor } from './two-devices.mjs';
const { a, c, t, stop, knobs, again, settings, syncNow, home, go, menu, files, sizes, holds, age, begin } = await both('space-safe', 8506);
t.ok('the iPad has everything', await begin(), await holds(c));
await age(c, { One: 40, Two: 3, Three: 90, Four: 20 });

/* ---------- nothing leaves that Drive is not sure to have ---------- */
await knobs({ nosum: 1 }); await syncNow(c); await home(c); await sleep(1500); await menu(c, 'Two'); await c.click('Remove from this iPad'); await sleep(2500);
t.ok('without its checksum from Drive a file stays', await holds(c) === NAMES.join(), await holds(c));
await settings(c); t.ok('and Settings says that it is about to leave', await waitFor(() => c.js(`/Two.*Leaving/.test([...document.querySelectorAll('.space-list li')].map(l => l.textContent).join('|'))`), 4000)); await c.js(`document.querySelector('.space').scrollIntoView()`); await c.shot('space-leaving.png'); await c.key('Escape');
await knobs({ nosum: 0 }); await syncNow(c); t.ok('it leaves once Drive is sure', await waitFor(async () => await holds(c) === 'One,Three,Four'), await holds(c));
const four = (await knobs()).files.find(f => +f.size === sizes.Four && !f.name.endsWith('.json')); await a.js(`fetch('/fake-drive/drive/v3/files/${four.id}', { method: 'DELETE' }).then(() => 0)`);
await menu(c, 'Four'); await c.click('Remove from this iPad'); await sleep(2000);
t.ok('nor does one that has gone from Drive since', (await holds(c)).includes('Four'), await holds(c));
await again(c); await syncNow(c); t.ok('this device puts it back there, and only then lets go', await waitFor(async () => (await knobs()).files.some(f => +f.size === sizes.Four) && await holds(c) === 'One,Three', 30000), await holds(c));

/* ---------- exports and backups are complete ---------- */
const taken = () => c.js(`(() => { const old = URL.createObjectURL; window.taken = []; URL.createObjectURL = b => { if (b.size > 1e6 && !/image/.test(b.type)) window.taken.push(b); return old.call(URL, b); }; HTMLAnchorElement.prototype.click = function () {}; navigator.canShare = undefined; })()`);
await taken(); await knobs({ slow: 400 }); await menu(c, 'Two'); await c.click('Export as PDF');
t.ok('an export says that it gets what is away', await waitFor(() => c.js(`/Getting what is not on this iPad: 1 of 1/.test(document.querySelector('dialog')?.textContent ?? '')`), 6000), await c.js(`document.querySelector('dialog')?.textContent`)); await c.shot('space-export.png'); await knobs({ slow: 0 });
await c.until(`/is ready/.test(document.querySelector('dialog')?.textContent ?? '')`, 'the PDF', 30000);
const text = await c.js(`document.querySelector('dialog').textContent`); t.ok('and then it is whole, with real slides', !/could only|could not/.test(text) && /\(1\d\.\d MB\)/.test(text), text); await c.key('Escape');
await settings(c); await c.click('Make a backup'); await c.until(`/Save the file/.test(document.querySelector('dialog')?.textContent ?? '')`, 'the backup', 60000);
const words = await c.js(`document.querySelector('dialog').textContent`); t.ok('a backup has what was away too', !/could not be had/.test(words)); await c.click(await c.js(`[...document.querySelectorAll('dialog button')].find(b => /Save the file/.test(b.textContent)).textContent.trim()`)); await sleep(300);
const inside = await c.js(`(async () => { const z = window.taken.at(-1), d = new DataView(await z.arrayBuffer()), out = []; let end = d.byteLength - 22; while (d.getUint32(end, true) !== 0x06054b50) end--; let at = d.getUint32(end + 16, true); while (d.getUint32(at, true) === 0x02014b50) { const n = d.getUint16(at + 28, true); out.push([new TextDecoder().decode(new Uint8Array(d.buffer, at + 46, n)), d.getUint32(at + 24, true)]); at += 46 + n + d.getUint16(at + 30, true) + d.getUint16(at + 32, true); } return out; })()`);
t.ok('all four PDFs, complete', NAMES.every(n => inside.some(([name, size]) => name.startsWith('pdf/') && size === sizes[n])), JSON.stringify(inside.filter(([n]) => n.startsWith('pdf/')))); await c.js(`document.querySelector('dialog')?.dispatchEvent(new Event('cancel', { cancelable: true }))`); await sleep(200);
await age(c, { One: 4, Two: 3, Three: 5, Four: 6 }); await syncNow(c); t.ok('and what was only borrowed leaves again', await waitFor(async () => await holds(c) === 'One,Three', 10000), await holds(c));
await knobs({ off: 1 }); await menu(c, 'Two'); await c.click('Export as PDF'); await c.until(`/Go on without it/.test(document.querySelector('dialog')?.textContent ?? '')`, 'a way to go on without it', 8000); await c.click('Go on without it');
await c.until(`/is ready/.test(document.querySelector('dialog')?.textContent ?? '')`, 'the PDF without it', 20000); t.ok('without internet an export says what is missing', /not on this iPad and could not be had now/.test(await c.js(`document.querySelector('dialog').textContent`))); await c.shot('space-without.png'); await c.key('Escape'); await knobs({ off: 0 });

/* ---------- disconnecting ---------- */
await menu(c, 'One'); await c.click('Remove from this iPad'); await waitFor(async () => !(await holds(c)).includes('One'));
await settings(c); await c.click('Disconnect'); await c.until(`[...document.querySelectorAll('dialog')].some(d => /Get your files first/.test(d.textContent))`, 'the question', 5000);
const ask = await c.js(`[...document.querySelectorAll('dialog')].at(-1).textContent`); t.ok('disconnecting Drive says what would be missing', /37\.8 MB of your PDFs and pictures are not on this iPad/.test(ask), ask); await sleep(250); await c.shot('space-disconnect.png');
await c.click('Get them first'); t.ok('and can get it first', await waitFor(async () => await holds(c) === NAMES.join()), await holds(c));
await c.key('Escape'); t.ok('the laptop has all of it still', await holds(a) === NAMES.join() && files.every(f => statSync(f).size > 0));
await stop();
