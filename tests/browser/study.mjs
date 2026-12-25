// Study tools: tape that hides answers, the laser pointer and stickers. In notebooks and on typed pages.
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checks, open, sleep } from './chrome.mjs';
const url = process.argv[2], c = await open(url), t = checks('study');
process.on('uncaughtException', e => { console.log(e.stack); t.done(c.errors); process.exit(1); });
const settled = () => c.until('!surface.motion && !surface.job && surface.views[0].drawn === surface.views[0].version', 'the page to be drawn');
const color = (x, y) => c.js(`(() => { const v = surface.views[0], r = v.canvas.getBoundingClientRect(), k = v.canvas.width / r.width, d = v.canvas.getContext('2d').getImageData(Math.round((${x} - r.left) * k), Math.round((${y} - r.top) * k), 1, 1).data; return [d[0], d[1], d[2]].join(); })()`);
/** How many dark pixels show in a part of the page: writing that can be read. */
const dark = (x0, y0, x1, y1) => c.js(`(() => { const v = surface.views[0], r = v.canvas.getBoundingClientRect(), k = v.canvas.width / r.width, d = v.canvas.getContext('2d').getImageData((${x0} - r.left) * k, (${y0} - r.top) * k, ${x1 - x0} * k, ${y1 - y0} * k).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] < 90 && d[i + 1] < 90 && d[i + 2] < 90) n++; return n; })()`);
const count = pen => c.js(`doc.ink(doc.pages[0].id).filter(i => ${pen ? `i.rec.pen === '${pen}'` : 'true'}).length`);
/** A moment after the pen, since a touch right after it is a resting hand. */
const tapFinger = async (x, y) => { await sleep(380); await c.touchAt('touchStart', [x, y]); await sleep(40); await c.touchAt('touchEnd'); await sleep(120); };
/** Chooses a pen. Clicking it once more would open its options, over the page. */
const pen = async label => { if (await c.js(`${c.byLabel(label)}?.getAttribute('aria-pressed') !== 'true'`)) await c.click(label); };
const tapPen = async (x, y) => { await c.pen('mousePressed', x, y); await c.pen('mouseReleased', x, y); await sleep(120); };
const click = async (x, y) => { await c.mouse('mousePressed', x, y); await c.mouse('mouseReleased', x, y); await sleep(120); };
const wave = (x, y, w = 200) => u => [x + w * u, y + 9 * Math.sin(u * 40)];
const around = async (x0, y0, x1, y1) => { await c.draw(u => { const q = u * 4, i = Math.floor(q), f = q - i; return [[x0 + (x1 - x0) * f, y0], [x1, y0 + (y1 - y0) * f], [x1 - (x1 - x0) * f, y1], [x0, y1 - (y1 - y0) * f], [x0, y0]][Math.min(i, 4)]; }, 200); await sleep(120); };

/* ---------- tape ---------- */
await c.click('New notebook'); await c.until('window.doc && window.surface && doc.ink(doc.pages[0].id)', 'a notebook');
await pen('Ballpoint'); await c.draw(wave(500, 300), 200); await sleep(80); await c.draw(wave(500, 400), 200); await settled();
const shown = await dark(500, 285, 700, 315);
t.ok('there is an answer to hide', shown > 200, shown);
await c.click('More tools'); await c.click('Tape'); await c.until('!!performance.getEntriesByType("resource").find(r => /study-/.test(r.name))', 'the code of the tape'); await sleep(80);
await c.pen('mousePressed', 485, 298); for (let i = 1; i <= 20; i++) await c.pen('mouseMoved', 485 + i * 12, 298 + i * 0.7);
await sleep(60); await c.shot('study-tape-drawing.png'); await c.pen('mouseReleased', 725, 312); await sleep(200); await settled();
t.ok('tape hides the answer completely', await count('tape') === 1 && await dark(490, 280, 720, 316) === 0, await dark(490, 280, 720, 316));
t.ok('nearly level tape is level', await c.js(`(() => { const p = doc.ink(doc.pages[0].id).find(i => i.rec.pen === 'tape').rec.pts; return p.length === 6 && p[1] === p[4]; })()`));
await tapFinger(600, 300); await settled();
t.ok('a tap with a finger peels it back', await dark(500, 285, 700, 315) > shown * 0.8, await dark(500, 285, 700, 315));
await c.shot('study-peeled.png');
await tapFinger(600, 300); t.ok('and another tap covers it', await dark(490, 280, 720, 316) === 0);
await tapPen(600, 300); t.ok('the pen peels it too, while the tape is chosen', await dark(500, 285, 700, 315) > shown * 0.8 && await count('tape') === 1);
await tapPen(600, 300);
await pen('Ballpoint'); const n = await count();
await tapPen(600, 300); t.ok('and while a pen is chosen, without leaving a dot', await dark(500, 285, 700, 315) > shown * 0.8 && await count() === n, `${await count()} ${n}`);
await sleep(300); await click(600, 300); t.ok('and the mouse', await dark(490, 280, 720, 316) === 0 && await count() === n);
await tapFinger(600, 400); t.ok('a tap beside the tape does nothing', await dark(490, 280, 720, 316) === 0 && await count() === n);
// Two fingers or a scroll are not a tap
await c.fingers([c.line(600, 300, 600, 240)], 120); await sleep(200); await c.js('surface.stopMotion(); surface.view.ty = 18; surface.apply()'); await settled(); await sleep(100);
t.ok('scrolling over tape does not peel it', await dark(490, 280, 720, 316) === 0);
await c.touchAt('touchStart', [600, 300], [660, 300]); await sleep(40); await c.touchAt('touchEnd'); await sleep(250);
const undone = await count('tape') === 0; await c.click('Redo'); await sleep(120); await settled();
t.ok('two fingers undo, and do not peel it', undone && await count('tape') === 1 && await dark(490, 280, 720, 316) === 0, `${undone} ${await dark(490, 280, 720, 316)}`);
// What is written on tape goes under it
await c.draw(wave(520, 300, 150), 160); await sleep(150); await settled();
t.ok('new writing goes under the tape', await count() === n + 1 && await dark(490, 280, 720, 316) === 0, await dark(490, 280, 720, 316));
await c.click('Undo'); await sleep(100);
// Everything at once
await c.click('Tape'); await c.draw(c.line(490, 400, 720, 400), 160); await sleep(150);
t.ok('buttons for all tape show while the tape is chosen', await c.js(`!!document.querySelector('.desk > .tape-buttons')`));
await c.click('Show all'); await settled();
t.ok('show all peels every strip', await dark(500, 285, 700, 315) > 200 && await dark(500, 385, 700, 415) > 200);
await c.draw(c.line(490, 500, 720, 500), 160); await sleep(150);
t.ok('new tape covers, also after show all', await color(600, 506) !== '255,255,255');
await c.click('Undo'); await sleep(80);
await c.click('Cover all'); await settled(); t.ok('cover all covers them again', await dark(490, 280, 720, 420) === 0, await dark(490, 280, 720, 420));
await c.click('Tape'); await c.until(`document.querySelector('.options .sizes')`, 'the options of the tape'); await sleep(80); await c.shot('study-tape-options.png'); await c.click('More settings'); await sleep(80);
t.ok('tape has sizes, its own colours and the two buttons, and nothing that makes no sense for it', await c.js(`(() => { const o = document.querySelector('.options'), has = s => !!o.querySelector(s); return has('.sizes') && has('[aria-label="Colour #f2b8a0"]') && has('.tape-buttons') && !has('canvas') && !has('[role=switch]') && !/shapes|Steadiness|Line ends/i.test(o.textContent); })()`), await c.js(`document.querySelector('.options')?.textContent`));
await c.shot('study-tape-more.png'); await c.click('Fewer settings'); await c.key('Escape');
await c.click('Ballpoint'); await c.click('Ballpoint'); await c.click('Take a colour from the page'); await tapFinger(600, 300);
t.ok('taking a colour from tape takes that of the tape, and does not peel it', await c.js(`JSON.parse(localStorage.getItem('tools')).pens.ball.color === doc.ink(doc.pages[0].id).find(i => i.rec.pen === 'tape').rec.color`) && await dark(490, 280, 720, 316) === 0, await c.js(`localStorage.getItem('tools')`));
await c.click('Ballpoint'); await c.click('Colour #1f1f1f'); await c.key('Escape');
// In read mode, for revising
await c.click('Read mode: the pen only scrolls'); await sleep(100); await tapPen(600, 300); await settled();
t.ok('in read mode a tap with the pen peels it', await dark(500, 285, 700, 315) > 200);
await c.shot('study-reading.png');
await c.click('Stop reading, and write again'); await c.click('Tape'); await c.click('Cover all'); await sleep(80);
// Erasing takes the tape, and not what is hidden under it
await c.click('Eraser'); await c.draw(c.line(600, 270, 600, 330), 140); await sleep(150); await settled();
t.ok('erasing tape leaves what was under it', await count('tape') === 1 && await count('ball') === 2 && await dark(500, 285, 700, 315) > 200, `${await count('tape')} ${await count('ball')}`);
await c.click('Undo'); await sleep(100); t.ok('and undo puts it back', await count('tape') === 2 && await dark(490, 280, 720, 316) === 0);
// The PDF, with and without
const exported = async () => { await c.until(`[...document.querySelectorAll('dialog button')].some(b => b.textContent.startsWith('Save (') && !b.disabled)`, 'the PDF', 15000); return c.js(`document.querySelector('dialog button.solid').textContent`); };
await c.click('Pages'); await c.click('Export as PDF'); const withTape = await exported();
await c.shot('study-export.png');
await c.click('Cover the answers with your tape').catch(() => c.js(`document.querySelector('dialog .check input').click()`)); await sleep(200); await exported();
t.ok('the PDF can be made without the tape', !(await c.js(`document.querySelector('dialog .check input').checked`)), withTape);
await c.click('Cancel'); await c.click('Close pages');
// Saved, and covered after opening the app again
await c.click('Tape'); await c.click('Show all'); await c.js('delete window.doc; delete window.surface; location.reload()'); await sleep(500);
await c.until('window.doc && window.surface && doc.ink(doc.pages[0].id)', 'the notebook again'); await settled();
t.ok('after opening the app again the tape is there, and covers', await count('tape') === 2 && await dark(490, 280, 720, 316) === 0);

/* ---------- on a page that got longer, and with pages side by side ---------- */
await c.js('doc.addPage(); doc.setGrows([doc.pages[1].id], true)'); await sleep(200);
await c.js(`(() => { const p = doc.pages[1], I = doc.ink(doc.pages[0].id)[0].constructor, line = y => new I({ id: crypto.randomUUID(), page: p.id, order: y, pen: 'ball', color: '#1f1f1f', size: 3, pts: new Float32Array([200, y, 3, 400, y, 3]) }); return doc.load(p.id).then(() => { doc.change([], [line(1080), line(1500)]); }); })()`); await sleep(300);
const long = 'doc.pages[1]', shade = y => c.js(`(() => { const v = surface.views[1], s = v.strips.find(s => ${y} >= s.from && ${y} < s.to); if (!s?.canvas) return 'none'; const d = s.canvas.getContext('2d').getImageData(Math.round(300 * s.res), Math.round(${y} * s.res) - Math.round(s.from * s.res), 1, 1).data; return d[0] < 90 && d[2] < 90 ? 'ink' : d[0] > 200 && d[2] > 240 ? 'paper' : 'tape'; })()`);
const screenOf = y => c.js(`(() => { const v = surface.views[1], r = v.el.getBoundingClientRect(); return [r.left + 300 * surface.S, r.top + ${y} * surface.S]; })()`);
t.ok('there is a long page of two sheets', await c.js(`${long}.h > ${long}.sheet * 1.9`), await c.js(`JSON.stringify([${long}.h, ${long}.sheet])`));
await c.click('Tape'); await c.js(`surface.jumpTo({ page: ${long}.id, offset: -1200 })`); await sleep(500); await c.until('!surface.job && surface.views[1].strips[1]?.canvas', 'the second sheet');
// Wider than the line (200 to 400) however big the page is drawn
const [tx, ty] = await screenOf(1500), S = await c.js('surface.S'); await c.draw(c.line(tx - 135 * S, ty, tx + 135 * S, ty), 160); await sleep(200);
t.ok('tape hides on the second sheet of a long page', await shade(1500) === 'tape', await shade(1500));
await tapFinger(tx, ty); t.ok('and peels there', await shade(1500) === 'ink', await shade(1500)); await tapFinger(tx, ty);
await c.js('HTMLAnchorElement.prototype.click = function () { window.longPdf = fetch(this.href).then(r => r.arrayBuffer()); }; navigator.canShare = () => false; 0'); await c.click('Pages'); await c.click('Export as PDF'); await exported(); await c.js(`document.querySelector('dialog button.solid').click()`); await c.until('window.longPdf', 'the saved PDF'); const longPdf = Buffer.from(await c.js(`longPdf.then(b => { const u = new Uint8Array(b); let s = ''; for (let i = 0; i < u.length; i += 9000) s += String.fromCharCode(...u.subarray(i, i + 9000)); return btoa(s); })`), 'base64'); await c.js(`document.querySelector('dialog[open]')?.close()`); await sleep(100); await c.click('Close pages');
await c.js('surface.across = true'); await sleep(300); await c.js(`surface.jumpTo({ page: ${long}.id, offset: -1200 })`); await sleep(400); await c.until('!surface.job && surface.views[1].strips[1]?.canvas', 'the second sheet, side by side');
await tapFinger(...await screenOf(1500)); t.ok('side by side it peels too', await shade(1500) === 'ink', await shade(1500)); await tapFinger(...await screenOf(1500));
await c.js('surface.across = false; surface.goTo(0)'); await sleep(600); await settled(); await c.js(`doc.deletePage(${long}.id)`); await sleep(200);

/* ---------- laser pointer ---------- */
const before = await count();
await c.click('More tools'); await c.shot('study-more.png'); await c.click('Laser pointer'); await sleep(150);
t.ok('the laser has no canvas until it is used', !(await c.js(`!!document.querySelector('.laser')`)));
await c.pen('mousePressed', 480, 560); for (let i = 1; i <= 40; i++) { await c.pen('mouseMoved', 480 + i * 6, 560 + 40 * Math.sin(i / 5)); }
await sleep(50); await c.shot('study-laser.png');
const red = () => c.js(`(() => { const l = document.querySelector('.laser'); if (!l) return -1; const d = l.getContext('2d').getImageData(0, 0, l.width, l.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 200) n++; return n; })()`);
const lit = await red(); t.ok('it draws a glowing line', lit > 500, lit);
await c.pen('mouseReleased', 720, 560); await sleep(300); t.ok('that stays for a moment', await red() > 500, await red());
await sleep(1100); t.ok('then fades away, with its canvas', await red() === -1, await red());
t.ok('and is never saved', await count() === before);
t.ok('nothing keeps running', await c.js(`new Promise(r => { const f = requestAnimationFrame; let n = 0; window.requestAnimationFrame = g => { n++; return f(g); }; setTimeout(() => { window.requestAnimationFrame = f; r(n === 0); }, 300); })`));

await c.js('delete window.doc; delete window.surface; location.reload()'); await sleep(500); await c.until('window.doc && window.surface && doc.ink(doc.pages[0].id)', 'the notebook after the laser'); await settled();
t.ok('the laser is still chosen after opening the app again', await c.js(`${c.byLabel('Laser pointer')}?.getAttribute('aria-pressed') === 'true'`));
await sleep(300); await c.draw(c.line(480, 560, 700, 560), 160); await sleep(80); t.ok('and works at once', await red() > 200 && await count() === before, await red()); await sleep(1300);
// iPadOS can take the pen away without telling. What it was doing then ends as if it lifted.
await c.pen('mousePressed', 480, 560); for (let i = 1; i <= 10; i++) await c.pen('mouseMoved', 480 + i * 12, 560); await sleep(40); const lost = await red(); await c.js('surface.lose()'); await sleep(1400);
t.ok('a laser line whose pen got lost fades too', lost > 100 && await red() === -1 && await c.js('surface.live === null'), `${lost} ${await red()}`); await c.pen('mouseReleased', 600, 560);
await c.click('More tools'); await c.click('Tape'); const strips0 = await count('tape'); await c.pen('mousePressed', 480, 560); for (let i = 1; i <= 10; i++) await c.pen('mouseMoved', 480 + i * 12, 560); await c.js('surface.lose()'); await c.pen('mouseReleased', 600, 560); await sleep(120);
t.ok('and tape is kept, once', await count('tape') === strips0 + 1, `${strips0} ${await count('tape')}`); await c.click('Undo'); await sleep(80);

/* ---------- stickers ---------- */
await pen('Ballpoint'); await c.draw(c.line(480, 600, 580, 680), 120); await sleep(60); await c.draw(c.line(580, 600, 480, 680), 120); await sleep(100);
await c.click('Select with lasso'); await around(465, 585, 595, 695);
await c.shot('study-selection.png');
await c.click('More actions'); await c.click('Save as sticker'); await c.until(`document.querySelector('.toast')?.textContent.includes('Saved to your stickers')`, 'the message');
await c.click('More tools'); await c.click('Stickers'); await c.until(`document.querySelectorAll('.shelf li').length === 1`, 'the shelf'); await sleep(200); await c.shot('study-shelf.png');
const had = await count();
await c.click('Add sticker 1 to the page'); await sleep(250);
t.ok('a tap drops the sticker on the page, selected', await count() === had + 2 && await c.js('surface.selected?.inks.length') === 2, `${await count()} ${had}`);
const box = () => c.js('surface.selectionRect()'), r0 = await box();
t.ok('in the middle of what is on the screen', Math.abs(r0.x + r0.w / 2 - await c.js('surface.W / 2')) < 30 && Math.abs(r0.y + r0.h / 2 - await c.js('surface.H / 2')) < 60, JSON.stringify(r0));
const top = await c.js('surface.topEdge'), left = await c.js('surface.left'); await c.draw(c.line(left + r0.x + 30, top + r0.y + 30, left + r0.x + 90, top + r0.y + 60), 160); await sleep(150);
t.ok('and can be moved at once', Math.abs((await box()).x - r0.x - 60) < 4, JSON.stringify(await box()));
await c.click('Undo'); await c.click('Undo'); await sleep(80); t.ok('undo takes it off again', await count() === had);
await c.click('More tools'); await c.click('Stickers'); await c.until(`document.querySelectorAll('.shelf li').length === 1`); await c.click('Delete sticker 1'); await sleep(100);
t.ok('a sticker can be deleted', await c.js(`document.querySelectorAll('.shelf li').length`) === 0);
await c.js(`document.querySelector('.toast button')?.click()`); await sleep(200);   // the message's Undo, not the notebook's
t.ok('and brought back', await c.js(`document.querySelectorAll('.shelf li').length`) === 1, await c.js(`document.querySelector('.shelf')?.textContent`));
await c.click('Close stickers');
// Typed text of a notebook can't go on a typed page, so a sticker leaves it out, and says so.
await pen('Ballpoint'); if (await c.js('!!surface.selected')) await click(1000, 450);   // the first click only lets go of what is chosen
await click(490, 735); await c.until(`document.querySelector('.text-box.now')`, 'a box to type in'); await c.type('Label'); await c.key('Escape'); await sleep(200);
await c.click('Select with lasso'); await around(465, 585, 610, 765);
t.ok('ink and typed text are chosen', await c.js(`JSON.stringify(surface.selected?.inks.map(i => !!i.rec.typed).sort())`) === '[false,false,true]', await c.js(`JSON.stringify(surface.selected?.inks.map(i => [!!i.rec.typed, i.box]))`));
await c.click('More actions'); await c.click('Save as sticker'); await c.until(`document.querySelector('.toast')?.textContent.includes('Saved to your stickers')`, 'the message');
t.ok('a sticker says that it leaves out the typed text', await c.js(`document.querySelector('.toast').textContent.includes('without the typed text')`), await c.js(`document.querySelector('.toast').textContent`));
await c.click('More tools'); await c.click('Stickers'); await c.until(`document.querySelectorAll('.shelf li').length === 2`, 'the new sticker'); await c.click('Delete sticker 1'); await sleep(150); await c.click('Close stickers');

/* ---------- on a typed page ---------- */
await c.click('New page'); await c.until('window.layer?.view && window.page', 'the page'); await sleep(200);
await c.js(`document.querySelector('.text-title').focus()`); await c.type('Capitals'); await sleep(60);
await c.js(`(() => { page.focus(); const d = new DataTransfer(); d.setData('text/plain', 'The capital of France is Paris, they say.\\n\\nAnother line of text here.'); page.view.dom.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); document.activeElement.blur(); })()`); await sleep(200);
const w = await c.js(`(() => { const a = page.view.coordsAtPos(26, 1), b = page.view.coordsAtPos(31, -1); return { x0: a.left, x1: b.right, y: (a.top + a.bottom) / 2 }; })()`);
await c.click('Write by hand'); await sleep(200); await c.click('More tools'); await c.click('Tape'); await sleep(150); await c.draw(c.line(w.x0 - 3, w.y, w.x1 + 3, w.y), 160); await sleep(250);
const strips = () => c.js(`layer.areas.flatMap(a => a.strokes).filter(s => s.pen === 'tape').length`);
const cover = () => c.js(`(() => { const cv = [...document.querySelectorAll('.piece.tape canvas')].find(k => { const r = k.getBoundingClientRect(); return r.left < ${w.x0 + 10} && r.right > ${w.x0 + 10} && r.top < ${w.y} && r.bottom > ${w.y}; }); if (!cv) return -1; const r = cv.getBoundingClientRect(), k = cv.width / r.width; return cv.getContext('2d').getImageData((${w.x0 + 10} - r.left) * k, (${w.y + 6} - r.top) * k, 1, 1).data[3]; })()`);
t.ok('tape covers typed words', await strips() === 1 && await cover() === 255, `${await strips()} ${await cover()}`);
await c.shot('study-typed.png');
await tapPen((w.x0 + w.x1) / 2, w.y); t.ok('the pen peels it', await cover() < 60 && await strips() === 1, await cover());
await sleep(500); await tapPen((w.x0 + w.x1) / 2, w.y); t.ok('and covers it', await cover() === 255, await cover());
await sleep(500); await tapFinger((w.x0 + w.x1) / 2, w.y); await sleep(150);
t.ok('a finger too, without putting the cursor there', await cover() < 60 && !(await c.js('page.view.hasFocus()')), `${await cover()} ${await c.js('page.view.hasFocus()')}`);
await c.click('Read mode: the pen only scrolls'); await sleep(150); await c.click('Cover all'); await sleep(100); t.ok('cover all works on the page', await cover() === 255);
await sleep(500); await click((w.x0 + w.x1) / 2, w.y); t.ok('and the mouse peels it in read mode', await cover() < 60, await cover()); await c.shot('study-typed-reading.png');
await c.click('Stop reading, and write again'); await c.click('Write by hand').catch(() => {}); await sleep(100);
if (!await c.js(`!!${c.byLabel('More tools')}`)) await c.click('Write by hand');
await c.click('More tools'); await c.click('Stickers'); await c.until(`document.querySelectorAll('.shelf li').length === 1`, 'the shelf on a page'); await sleep(150); await c.shot('study-typed-shelf.png');
await c.click('Add sticker 1 to the page'); await sleep(250);
t.ok('stickers work on typed pages', await c.js('layer.hasSelection && layer.groups().reduce((n, g) => n + g.strokes.length, 0)') === 2);

/* ---------- the PDF of the long page, read back ---------- */
const pdf = join(mkdtempSync(join(tmpdir(), 'inkove-tape-')), 'Long.pdf');
writeFileSync(pdf, longPdf);
const typed = await c.js('location.hash'); await c.js('window.doc = null'); await c.pick('Import', [pdf]); await c.until('window.doc?.pages.length === 3', 'the PDF as a notebook', 15000);
const tapeOn = async i => { await c.js(`surface.goTo(${i})`); await sleep(400); await c.until(`!surface.motion && !surface.job && surface.views[${i}].canvas && surface.views[${i}].drawn === surface.views[${i}].version`, 'the page', 9000); return c.js(`(() => { const v = surface.views[${i}].canvas, d = v.getContext('2d').getImageData(0, 0, v.width, v.height).data; let tape = 0, ink = 0; for (let i = 0; i < d.length; i += 4) { if (d[i] > 225 && d[i + 2] < 200 && d[i + 2] > 130) tape++; if (d[i] < 90 && d[i + 2] < 90) ink++; } return [tape > 2000, ink > 200].join(); })()`); };
const first = await tapeOn(0), second = await tapeOn(1), third = await tapeOn(2);
t.ok('in the PDF tape covers the right sheet of a long page', first === 'true,false' && second === 'false,true' && third === 'true,false', `${first} ${second} ${third}`);
await c.js(`window.layer = null; location.hash = ${JSON.stringify(typed)}`); await c.until('window.layer?.view && window.page', 'the typed page again'); await sleep(200);

/* ---------- on dark paper, and narrow ---------- */
await c.js(`document.documentElement.dataset.theme = 'dark'`); await sleep(200); await c.shot('study-dark.png');
await c.js(`delete document.documentElement.dataset.theme; window.layer = null; document.querySelector('.tree a').click()`); await sleep(600);
if (!await c.js('!!window.doc && !!document.querySelector(".tools")')) await c.click('New notebook'); await c.until('document.querySelector(".tools") && window.doc && window.surface && doc.ink(doc.pages[0].id)', 'a notebook again');
const outside = sel => c.js(`[...document.querySelectorAll(${JSON.stringify(sel)})].filter(e => e.offsetParent).filter(e => { const r = e.getBoundingClientRect(); return r.left < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1 || r.width < 30 || r.height < 30; }).map(e => e.getAttribute('aria-label') ?? e.textContent).join()`);
for (const [width, height] of [[820, 1180], [390, 780]]) {
  await c.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: false }); await sleep(400);
  await c.click('More tools'); await sleep(80); await c.shot(`study-${width}-more.png`); let out = await outside('.menu button, .topbar button'); t.ok(`the menu of tools fits at ${width} px`, !out, out);
  await c.click('Tape'); await sleep(80); await c.click('Tape'); await c.until(`document.querySelector('.options .sizes')`); await sleep(80); await c.shot(`study-${width}-tape.png`); out = await outside('.options .line, .options .tape-buttons button, .desk > .tape-buttons button'); t.ok(`and the options of the tape at ${width} px`, !out, out); await c.key('Escape');
  await c.js(`doc.change([...doc.ink(doc.pages[0].id)], [])`); await pen('Ballpoint'); await c.draw(c.line(150, 420, 210, 460), 120); await sleep(80); await c.click('Select with lasso'); await around(130, 400, 230, 480);
  await c.click('More actions'); await sleep(80); await c.shot(`study-${width}-selection.png`); out = await outside('.selbar button, .menu button'); t.ok(`and the bar of what is chosen at ${width} px`, !out && await c.js(`!!document.querySelector('.selbar')`), out); await c.key('Escape'); await c.key('Escape');
}
const failed = t.done(c.errors); await c.close(); process.exit(failed ? 1 : 0);
