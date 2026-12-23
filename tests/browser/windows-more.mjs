// Windows on typed pages in the dark, on an upright iPad and on a phone: fingers and pen on the small bar, tape, typed text, moving ink in and out, a page that grows, the pop-up pad.
import { checks, open, sleep } from './chrome.mjs';
const url = process.argv[2], c = await open(url, { width: 820, height: 1180, dark: true }), t = checks('windows-more');
const fail = async e => { console.log(e.stack); await c.shot('windows-more-failed.png'); t.done(c.errors); await c.close(); process.exit(1); };
process.on('uncaughtException', fail); process.on('unhandledRejection', fail);
const all = 'window.layer?.areas?.filter(a => a.win).map(a => a.win)', WIN = `${all}?.[0]`, inks = () => c.js(`${WIN}?.strokes.length ?? -1`);
const drawn = () => c.until(`(() => { const w = ${all}; return w?.length && w.every(w => w.open && w.tiles.every(t => !t.near || (t.canvas && !t.stale && !t.job))); })()`, 'the windows to be drawn', 10000);
const wave = (x, y, w = 160) => u => [x + w * u, y + 9 * Math.sin(u * 30)];
const pen = async label => { if (await c.js(`${c.byLabel(label)}?.getAttribute('aria-pressed') !== 'true'`)) await c.click(label); };
const paper = (n = 0) => c.js(`(() => { const r = document.querySelectorAll('.window-paper')[${n}].getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; })()`);
const finger = async (x, y) => { await sleep(450); await c.touchAt('touchStart', [x, y]); await sleep(40); await c.touchAt('touchEnd'); await sleep(150); };
const tapPen = async (x, y) => { await c.pen('mousePressed', x, y); await c.pen('mouseReleased', x, y); await sleep(150); };
/** Pixels that differ from the paper in a part of the window, and the middle colour. */
const marks = (x0, y0, x1, y1) => c.js(`(() => { let k = 0; const p = document.querySelector('.window-paper').getBoundingClientRect(); for (const v of document.querySelectorAll('.window-paper canvas')) { const r = v.getBoundingClientRect(), z = v.width / r.width, g = v.getContext('2d'); if (r.left > p.right || r.top - p.top > ${y1} || r.bottom - p.top < ${y0} || v.closest('.window-paper').getBoundingClientRect().top !== p.top) continue; const d = g.getImageData((${x0}) * z, (${y0} - r.top + p.top) * z, ${x1 - x0} * z, ${y1 - y0} * z).data; for (let i = 0; i < d.length; i += 4) if (d[i + 3] && d[i] + d[i + 1] + d[i + 2] > 560) k++; } return k; })()`);
const slash = async words => { await c.js(`(() => { layer.clearSelection(); layer.allowTyping(); page.end(); })()`); await c.type('/'); await sleep(60); await c.type(words); await sleep(80); await c.key('Enter'); await sleep(80); };

await c.js(`localStorage.setItem('paper', JSON.stringify({ pattern: 'lined', color: 'dark' }))`);
await c.click('New page').catch(async () => { await c.click('Open sidebar'); await c.click('New page'); }); await c.until('window.page && window.layer?.view', 'a page'); await sleep(150);
await c.type('Physics'); await c.key('Enter'); await c.type('Notes'); await c.key('Enter'); const typed = await c.js('page.id');
await slash('handwriting page'); await c.until(`${WIN}?.open`, 'the window', 8000); await drawn(); let p = await paper(); const at = (x, y) => [p.x + x, p.y + y];
await c.js(`${WIN}.doc.setPaper([${WIN}.page.id], { pattern: 'lined', color: 'dark' })`); await sleep(200); await drawn();
await pen('Ballpoint'); await c.draw(wave(...at(80, 120)), 200); await sleep(200); t.ok('ink is light on dark paper', await marks(75, 105, 245, 135) > 150, await marks(75, 105, 245, 135));
await c.shot('windows-dark.png');
/* ---------- the small bar ---------- */
const name = await c.center('.window-name'), more = await c.center('.window-more');
await finger(...more); t.ok('a finger opens the menu', await c.until(`document.querySelector('.window-menu')`, 'the menu', 3000).then(() => true, () => false)); await sleep(100); await c.shot('windows-dark-menu.png'); await c.key('Escape'); await sleep(100);
await tapPen(...more); t.ok('the pen too, without leaving a dot', await c.js(`!!document.querySelector('.window-menu')`) && await inks() === 1, await inks()); await c.key('Escape'); await sleep(100);
await c.draw(c.line(name[0], name[1], name[0] - 160, name[1] + 90), 200); await sleep(200); t.ok('a stroke can begin on the bar', await inks() === 2 && await c.js('location.hash').then(h => h.includes('page')), await inks());
t.ok('the buttons are big enough for a finger', await c.js(`[...document.querySelectorAll('.window-bar button')].every(b => b.offsetHeight >= 40 && b.offsetWidth >= 40)`));
/* ---------- tape ---------- */
await c.click('More tools'); await c.click('Tape'); await sleep(300); await c.draw(c.line(...at(70, 120), ...at(260, 120)), 200); await sleep(250);
const covered = await marks(75, 105, 245, 135); t.ok('tape covers in a window', await inks() === 3 && await c.js(`!!document.querySelector('.tape-buttons')`), covered);
const look = () => c.js(`(() => { const v = document.querySelector('.window-paper canvas'), z = v.width / v.getBoundingClientRect().width; return [...v.getContext('2d').getImageData(100 * z, 112 * z, 1, 1).data].slice(0, 3).join(); })()`), shut = await look();
await finger(...at(160, 120)); const bare = await look(); t.ok('and a finger peels it', bare !== shut && await inks() === 3, `${shut} ${bare}`);
await c.click('Cover all'); await sleep(150); t.ok('"Cover all" covers it again', await look() === shut); await c.shot('windows-dark-tape.png');
/* ---------- ink moves in and out ---------- */
await pen('Ballpoint'); await c.js(`document.querySelector('.text-scroll').scrollTop = 1e6`); await sleep(200); const low = await c.js(`document.querySelector('.window-paper').getBoundingClientRect().bottom`);
await c.draw(wave(200, low + 60, 120), 180); await sleep(250); const outside = () => c.js(`layer.areas.filter(a => !a.win).reduce((n, a) => n + a.strokes.length, 0)`);
t.ok('below the window the pen writes on the page', await outside() === 1 && await inks() === 3, `${await outside()} ${await inks()}`);
await pen('Select with lasso'); await c.draw(u => [260 + 90 * Math.cos(u * 6.4), low + 60 + 28 * Math.sin(u * 6.4)], 220); await sleep(150); await c.draw(c.line(260, low + 60, 300, low - 140), 250); await sleep(300);
t.ok('ink that is dragged into a window goes to the notebook', await outside() === 0 && await inks() === 4, `${await outside()} ${await inks()}`);
await c.shot('windows-dragged.png');
const now = await c.js(`document.querySelector('.window-paper').getBoundingClientRect().bottom`), held = await c.js(`(() => { const r = layer.chosenBox(); return [(r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2]; })()`);
await c.draw(c.line(...held, 260, now + 60), 250); await sleep(300); t.ok('and dragged out again, back to the page', await outside() === 1 && await inks() === 3, `${await outside()} ${await inks()}`);
await c.click('Undo'); await sleep(150); t.ok('each is one step to undo', await outside() === 0 && await inks() === 4, `${await outside()} ${await inks()}`); await c.click('Undo'); await sleep(150); t.ok('in both places', await outside() === 1 && await inks() === 3, `${await outside()} ${await inks()}`);
await c.js('layer.clearSelection()');
/* ---------- undone in the notebook ---------- */
await c.js(`document.querySelector('.text-scroll').scrollTop = 0`); await sleep(200); p = await paper(); await pen('Ballpoint'); await c.draw(wave(...at(80, 300)), 200); await c.draw(wave(...at(80, 360)), 200); await sleep(200);
const n = await inks(), book = await c.js(`${WIN}.doc.id`); await c.js(`location.hash = '#/notebook/${book}'`); await c.until(`window.doc?.id === '${book}' && doc.ink(doc.pages[0].id)?.length === ${n}`, 'the notebook'); await sleep(200);
await c.click('Undo'); await sleep(150); t.ok('undo in the notebook takes back what was written in the window', await c.js('doc.ink(doc.pages[0].id).length') === n - 1);
await c.js('history.back()'); await c.until(`${WIN}?.open`, 'the page'); await drawn(); await c.click('Undo'); await sleep(200); t.ok('then undo on the page goes on with the one before', await inks() === n - 2, `${await inks()} of ${n}`);
/* ---------- a page that grows ---------- */
await c.js(`${WIN}.doc.setGrows([${WIN}.page.id], true)`); await sleep(200); const tall = (await paper()).h; await c.js(`document.querySelector('.text-scroll').scrollTop = 500`); await sleep(300); p = await paper();
const y = p.y + tall - 40, low2 = Math.min(y, 1000); await c.js(`document.querySelector('.text-scroll').scrollTop += ${Math.round(y - low2)}`); await sleep(200); p = await paper(); await c.draw(wave(p.x + 80, p.y + tall - 60), 200); await sleep(400); await drawn();
t.ok('a page that grows gets longer in its window as well', (await paper()).h > tall * 1.5, `${tall} ${(await paper()).h}`); await c.shot('windows-long.png');
await c.click('Undo'); await sleep(300); t.ok('and shorter again with undo', Math.abs((await paper()).h - tall) < 3, `${tall} ${(await paper()).h}`);
/* ---------- the pop-up pad ---------- */
await c.js(`layer.mode = 'popup'; layer.openEmpty()`); await c.until(`document.querySelector('.pad-paper')`, 'the pad'); await sleep(250); const pad = await c.js(`(() => { const r = document.querySelector('.pad-paper').getBoundingClientRect(); return { x: r.left, y: r.top }; })()`);
await c.draw(wave(pad.x + 60, pad.y + 60), 200); await c.draw(wave(pad.x + 60, pad.y + 120), 200); await sleep(200); await c.shot('windows-pad.png'); await c.click('Move to a notebook'); await c.until(`document.querySelectorAll('.typed .window').length === 2 && !document.querySelector('.ink-block.small')`, 'a window for the sketch', 6000); await sleep(300);
t.ok('a sketch from the pad becomes a page too, shown as small as its picture was', (await paper(1)).w < 260 && await c.js(`${all}.find(w => w.win.wide)?.strokes.length`) === 2, `${JSON.stringify(await paper(1))} ${await c.js(`${all}.map(w => w.strokes.length + ' ' + w.win.wide).join()`)}`);
await c.js(`document.querySelectorAll('.window')[1].scrollIntoView({ block: 'center' })`); await sleep(300); await c.shot('windows-small.png');
/* ---------- a phone ---------- */
await c.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 3, mobile: false }); await sleep(500); await c.js(`document.querySelector('.text-scroll').scrollTop = 0`); await drawn(); await sleep(200); await c.shot('windows-phone.png');
p = await paper(); t.ok('it fits on a phone, sharp', p.x >= 0 && p.x + p.w <= 390 && await c.js(`(() => { const v = document.querySelector('.window-paper canvas'); return Math.abs(v.width / v.getBoundingClientRect().width - 3) < .02; })()`), JSON.stringify(p));
const before = await inks(); await c.draw(wave(p.x + 40, p.y + 200, 120), 180); await sleep(200); t.ok('and can be written in there', await inks() === before + 1);
await finger(...await c.center('.window-more')); await sleep(100); await c.shot('windows-phone-menu.png'); await c.click('Choose the part to show…'); await c.until(`document.querySelector('.part-sheet canvas')`, 'the page'); await sleep(150); await c.shot('windows-phone-part.png'); await c.key('Escape');

const failed = t.done(c.errors); await c.close(); process.exit(failed ? 1 : 0);
