// Backup, trash and the dark theme.
import { checks, open, sleep } from './chrome.mjs';
import { deck } from './deck.mjs';
const c = await open(process.argv[2]), t = checks('backup');
const seen = text => c.js(`document.querySelector('#root').innerText.includes(${JSON.stringify(text)})`);
await c.click('New folder'); await c.type('Physics 2'); await c.key('Enter'); await sleep(120);
await c.js(`document.querySelector('.shelf-grid .is-folder a').click()`); await sleep(120);
await c.click('Start a notebook'); await c.until('window.doc && doc.ink(doc.pages[0].id)', 'the notebook');
await c.click('Notebook name'); await c.type('পদার্থবিজ্ঞান Week 1'); await c.key('Enter');
await c.draw(u => [500 + 260 * u, 220 + 26 * Math.sin(u * 14)], 300); await sleep(100);
const ink = await c.js('doc.ink(doc.pages[0].id)[0].rec.id'); await c.js('doc.addPage(); 0');
await c.js('history.back()'); await sleep(300);
await c.pick('Import', [await deck('Lecture 3.pdf', 4)]); await c.until('window.doc?.pages[0].slide && surface.views[0].canvas', 'the slides', 15000); await sleep(300);
await c.draw(u => [500 + 260 * u, 220 + 26 * Math.sin(u * 14)], 300); await c.js(`doc.setSpace([doc.pages[1].id], 'right')`); await sleep(400);
const pdf = `new Promise(r => { const q = indexedDB.open('interleaf'); q.onsuccess = () => { q.result.transaction('files').objectStore('files').getAll().onsuccess = async e => { q.result.close(); r(await Promise.all(e.target.result.map(async f => [f.id, f.name, f.data.byteLength, [...new Uint8Array(await crypto.subtle.digest('SHA-256', f.data))].join()].join('|')))); }; }; })`;
const pdfBefore = JSON.stringify(await c.js(pdf));

// Backup, trash, restore from the file
await c.click('Settings and backup'); await sleep(150); await c.shot('13-settings.png');
await c.js(`window.realClick = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () { window.saved = this.href; window.savedName = this.download; }; 0`);
await c.click('Make a backup'); await c.until(`[...document.querySelectorAll('button')].some(b => b.textContent.startsWith('Save the file'))`, 'the backup');
await c.js(`[...document.querySelectorAll('button')].find(b => b.textContent.startsWith('Save the file')).click()`); await sleep(100);
t.ok('the backup is handed over as a file', /^Inkove \d{4}-\d\d-\d\d\.zip$/.test(await c.js('window.savedName')), await c.js('window.savedName'));
await c.js('HTMLAnchorElement.prototype.click = window.realClick; 0');
await c.click('Done');
await c.js(`location.hash = '#/'`); await sleep(200);
await c.click('Actions for Physics 2'); await c.click('Move to trash'); await sleep(150);
t.ok('a folder goes to the trash', !await seen('Physics 2') || await c.js(`document.querySelectorAll('.shelf-grid .is-folder').length`) === 0);
await c.click('Trash'); await sleep(150); await c.shot('14-trash.png');
await c.click('Empty trash'); await sleep(100); await c.shot('15-confirm.png'); await c.click('Delete forever'); await sleep(400);
const left = await c.js(`new Promise(r => { const q = indexedDB.open('interleaf'); q.onsuccess = () => { const all = ['items','pages','strokes','files','thumbs','docs','texts'], x = q.result.transaction(all), o = []; for (const s of all) x.objectStore(s).count().onsuccess = e => o.push(e.target.result); x.oncomplete = () => { q.result.close(); r(o.join()); }; }; })`);
t.ok('emptying the trash removes everything', left === '0,0,0,0,0,0,0', left);
await c.click('Settings and backup');
await c.js(`(async () => { const b = await (await fetch(window.saved)).blob(), d = new DataTransfer(); d.items.add(new File([b], 'x.zip')); const i = document.querySelector('input[type=file]'); i.files = d.files; i.dispatchEvent(new Event('change', { bubbles: true })); })()`); await sleep(900); await c.shot('18-restored.png');
await c.click('All notes'); await sleep(200);
t.ok('the backup brings the notes back', await seen('Physics 2'));
await c.js(`document.querySelector('.shelf-grid .is-folder a').click()`); await sleep(500);
t.ok('with their names', await seen('পদার্থবিজ্ঞান Week 1'));
t.ok('the PDF is back, byte for byte', pdfBefore.length > 50 && JSON.stringify(await c.js(pdf)) === pdfBefore);
await c.until(`document.querySelectorAll('.shelf-grid li:not(.is-folder) a').length === 2`, 'both notebooks in the folder'); await c.js(`[...document.querySelectorAll('.shelf-grid li:not(.is-folder) a')].find(a => a.getAttribute('aria-label') === 'Lecture 3').click()`); await c.until(`document.querySelector('.surface') && window.doc?.pages[0].slide && surface.views[0].canvas`, 'the restored slides', 9000); await sleep(300);
t.ok('its slides are drawn, with ink and room for notes', await c.js(`doc.pages.length === 4 && doc.ink(doc.pages[0].id).length === 1 && doc.pages[1].w === 1440 && !!surface.slides.get({ slide: doc.pages[0].slide, res: surface.views[0].res })`)); await c.shot('18-restored-slides.png');
await c.js('history.back()'); await sleep(400);
await c.js(`[...document.querySelectorAll('.shelf-grid li:not(.is-folder) a')].find(a => a.getAttribute('aria-label').includes('Week 1')).click()`); await c.until(`document.querySelector('.surface') && window.doc && !doc.pages[0].slide && surface.views[0].canvas`);
t.ok('and with their ink', await c.js('doc.ink(doc.pages[0].id)[0]?.rec.id') === ink && await c.js('doc.pages.length') === 2);
await c.js('history.back()'); await sleep(300);

// Dark theme
await c.click('Settings and backup'); await c.click('Dark'); await c.click('Done'); await sleep(200); await c.shot('16-dark.png');
t.ok('the folder looks the same in dark mode', await c.js(`document.querySelectorAll('.shelf-grid li:not(.is-folder)').length`) === 2);
await c.js(`[...document.querySelectorAll('.shelf-grid li:not(.is-folder) a')].find(a => a.getAttribute('aria-label').includes('Week 1')).click()`); await sleep(500);
await c.js(`doc.setPaper(doc.pages.map(p => p.id), { pattern: 'dotted', color: 'dark' })`); await sleep(500);
await c.click('Ballpoint'); await sleep(80); await c.shot('17-dark-notebook.png');
const failed = t.done(c.errors); await c.close(); process.exit(failed ? 1 : 0);
