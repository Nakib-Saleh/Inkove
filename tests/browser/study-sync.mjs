// Bookmarks, stickers and pages moved to another notebook, on two devices that are both open.
import { checks, open, serve, sleep } from './chrome.mjs';
const server = await serve(8476, { signal: true }), t = checks('study-sync'), a = await open(server.url), b = await open(server.url);
const fail = async e => { console.log(e.stack); t.done([...a.errors, ...b.errors]); await Promise.all([a.close(), b.close()]); server.stop(); process.exit(1); };
process.on('uncaughtException', fail); process.on('unhandledRejection', fail);
for (const [d, n] of [[a, 'Laptop'], [b, 'iPad']]) { await d.js(`localStorage.setItem('device-name', '${n}'); location.reload()`); await d.until('document.querySelector("#root > :not(.before-app)")', 'the app again', 15000); }
await Promise.all([a.until(`document.querySelector('.sync-state')?.textContent.includes('Connected to iPad')`, 'connected', 20000), b.until(`document.querySelector('.sync-state')?.textContent.includes('Connected to Laptop')`, 'connected', 20000)]);
await a.click('New notebook'); await a.until('window.doc && doc.ink(doc.pages[0].id)'); const one = await a.js('doc.id'); await a.js('doc.addPage(); doc.addPage(); 0');
await b.until(`document.querySelectorAll('.tree a').length === 1`, 'the notebook there'); await b.js(`location.hash = '#/notebook/${one}'`); await b.until('window.doc?.pages.length === 3 && doc.ink(doc.pages[0].id)', 'it open there');
await a.draw(a.line(480, 300, 620, 360), 150); await b.until('doc.ink(doc.pages[0].id).length === 1');
await b.click('3 of 3').catch(() => b.click('1 of 3')).catch(() => {});
await a.js(`doc.setMark(doc.pages[1].id, 'Week 2')`); await b.until(`doc.pages[1].mark === 'Week 2'`, 'the bookmark there', 5000); await b.until(`[...document.querySelectorAll('.contents li span')].some(s => s.textContent === 'Week 2')`, 'it in the open list', 3000);
t.ok('a bookmark appears in the list that is open on the other device', true); await b.click('Close pages');
await b.click('More tools'); await b.click('Stickers'); await b.until(`document.querySelector('.shelf')`, 'the shelf');
await a.click('Select with lasso'); await a.draw(u => [550 + 110 * Math.cos(u * 6.3), 330 + 70 * Math.sin(u * 6.3)], 200); await sleep(150); await a.click('More actions'); await a.click('Save as sticker');
await b.until(`document.querySelectorAll('.shelf li').length === 1`, 'the sticker on the open shelf', 5000); t.ok('a new sticker appears on the open shelf', true); await b.click('Close stickers');
await a.click('Pages'); await a.js(`[...document.querySelectorAll('.overview .choice button')][0].click()`); await a.click('Select'); await a.click('Choose page 1'); await a.click('Move to…'); await a.click('New notebook…'); await sleep(150); await a.type('Other'); await a.click('Create');
await b.until('doc.pages.length === 2', 'the moved page gone there', 5000); t.ok('a page moved away leaves the open notebook on the other device', true);
await b.js(`document.querySelector('[aria-label^="Show sidebar"]')?.click()`);   // a notebook keeps it tucked away
await b.until(`document.querySelectorAll('.tree a').length === 2`, 'the new notebook there'); await b.js(`[...document.querySelectorAll('.tree a')].find(x => x.textContent.includes('Other')).click()`); await b.until(`window.doc?.id !== '${one}' && doc.pages.length === 1 && doc.ink(doc.pages[0].id)?.length === 1`, 'the page with its ink in the other notebook', 5000);
t.ok('and is in the other one, with its ink', true);
await a.click('Close pages'); await a.click('Undo'); await b.until('doc.pages.length === 0 || doc.pages.length === 1 && !doc.ink(doc.pages[0].id)?.length', 'the page back', 5000).then(() => t.ok('undoing the move arrives too', true), () => t.ok('undoing the move arrives too', false));
const failed = t.done([...a.errors, ...b.errors]); await Promise.all([a.close(), b.close()]); server.stop();
process.exit(failed ? 1 : 0);
