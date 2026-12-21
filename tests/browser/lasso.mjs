// The lasso on typed pages: choose handwriting, move it, resize it, recolour, copy, delete and undo.
import { checks, open, sleep } from './chrome.mjs';
const url = process.argv[2], c = await open(url), t = checks('lasso');
process.on('uncaughtException', e => { console.log(e.stack); t.done(c.errors); process.exit(1); });
const NOTES = 'Some text at the start.\n\nThe last line of the first part.';
const areas = () => c.js(`layer.areas.map(a => ({ key: a.key, kind: a.kind, n: a.strokes.length, colors: [...new Set(a.strokes.map(s => s.color))] }))`);
const count = async kind => (await areas()).filter(a => a.kind === kind).reduce((n, a) => n + a.n, 0);
/** The chosen strokes as one box. x is from the page's left edge, which moves when the laptop shows a scrollbar. */
const chosen = () => c.js(`(() => { const b = layer.chosenBox(), l = document.querySelector('.text-body').getBoundingClientRect().left; return b && { ...b, x0: b.x0 - l, x1: b.x1 - l, left: l, n: layer.groups().reduce((n, g) => n + g.strokes.length, 0), kinds: layer.groups().map(g => g.a.kind) }; })()`);
const inkBlocks = () => c.js(`(() => { let n = 0; page.view.state.doc.descendants(x => { if (x.type.name === 'ink') n++; }); return n; })()`);
const words = text => c.js(`(() => { let r; page.view.state.doc.descendants((n, p) => { if (r || !n.isTextblock) return !r; const i = n.textContent.indexOf(${JSON.stringify(text)}); if (i >= 0) { const a = page.view.coordsAtPos(p + 1 + i, 1), b = page.view.coordsAtPos(p + 1 + i + ${text.length}, -1); r = { x0: a.left, x1: b.right, y0: a.top, y1: a.bottom, pos: p + 1 + i }; } return false; }); return r; })()`);
const bottom = async () => { await c.js(`(() => { const s = document.querySelector('.text-scroll'); s.scrollTop += page.view.dom.getBoundingClientRect().bottom - 330; })()`); await sleep(80); return c.js(`page.view.dom.getBoundingClientRect().bottom`); };
const near = (a, b, by = 3) => Math.abs(a - b) <= by;
const figure = async (x, y, w, h) => { for (const l of [[x, y, x + w, y], [x + w, y + 2, x + w, y + h], [x + w, y + h, x, y + h], [x, y + h, x, y], [x + 6, y + 6, x + w - 6, y + h - 6]]) { await c.draw(c.line(...l), 70); await sleep(60); } };
/** A loop around a box, drawn with the lasso. */
const around = async (b, m = 16) => { const x0 = b.x0 - m, y0 = b.y0 - m, x1 = b.x1 + m, y1 = b.y1 + m; await c.draw(u => { const q = u * 4, i = Math.floor(q), f = q - i; return [[x0 + (x1 - x0) * f, y0], [x1, y0 + (y1 - y0) * f], [x1 - (x1 - x0) * f, y1], [x0, y1 - (y1 - y0) * f], [x0, y0]][Math.min(i, 4)]; }, 200); await sleep(80); };
const drag = async (x, y, dx, dy) => { await c.draw(c.line(x, y, x + dx, y + dy), 160); await sleep(120); };
/** Picks a tool in the pen bar. When the bar is away, Write by hand brings it. */
const tool = async label => {
  if (!await c.js(`!!${c.byLabel(label)}`)) { await c.click('Write by hand'); await sleep(120); }
  await c.click(label); await sleep(60);
};
const STYLE = { page: 'In the page', beside: 'Beside it', popup: 'Pop-up' };
const start = async mode => {
  await c.js('window.page = window.layer = null'); await c.click('New page'); await c.until('window.layer?.view && window.page', 'the page'); await sleep(100);
  await c.click(STYLE[mode]); await c.js(`document.querySelector('.text-title').focus()`); await c.type(`Lasso ${mode}`); await sleep(60);
  await c.js(`(() => { page.focus(); const d = new DataTransfer(); d.setData('text/plain', ${JSON.stringify(NOTES)}); page.view.dom.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); document.activeElement.blur(); })()`); await sleep(200);
};

/* ---------- in the page ---------- */
await start('page');
await tool('Ballpoint');
let y = await bottom();
await figure(320, y + 24, 140, 110);
t.ok('a figure under the text is a block', await count('block') === 5 && await inkBlocks() === 1, JSON.stringify(await areas()));
await tool('Select with lasso');
// Safari drops a tap when its first move is stopped, and a pen always moves a little: only the page may stop it
const stopped = sel => c.js(`(() => { const el = ${sel}, r = el.getBoundingClientRect(), t = new Touch({ identifier: 7, target: el, clientX: r.left + 5, clientY: r.top + 5 }); Object.defineProperty(t, 'touchType', { value: 'stylus' }); const e = new TouchEvent('touchmove', { touches: [t], changedTouches: [t], bubbles: true, cancelable: true }); el.dispatchEvent(e); return [t.touchType, e.defaultPrevented]; })()`);
t.ok('a pen can tap the tools: its moves on a button are not stopped', JSON.stringify(await stopped(`document.querySelector('.pen-bar button')`)) === '["stylus",false]', JSON.stringify(await stopped(`document.querySelector('.pen-bar button')`)));
t.ok('on the page they still are', JSON.stringify(await stopped(`document.querySelector('.ProseMirror p')`)) === '["stylus",true]', JSON.stringify(await stopped(`document.querySelector('.ProseMirror p')`)));
await around({ x0: 320, y0: y + 24, x1: 460, y1: y + 134 });
let sel = await chosen();
t.ok('the lasso chooses the whole figure', sel?.n === 5, JSON.stringify(sel));
t.ok('the bar for chosen ink shows', await c.js(`!!document.querySelector('.selbar') && !!document.querySelector('.with-ink > .selbar')`));
t.ok('the ring is around it', await c.js(`(() => { const r = document.querySelector('.selection'); return !r.hidden && r.getBoundingClientRect().width > 140; })()`));
await c.shot('lasso-chosen.png');
// A small move keeps it in its block
const before = sel;
await drag(390, y + 80, 30, 20);
sel = await chosen();
t.ok('a small move moves it', sel && near(sel.x0, before.x0 + 30) && near(sel.y0, before.y0 + 20), JSON.stringify([before, sel]));
t.ok('a small move keeps it in its block, still chosen', await count('block') === 5 && sel.n === 5 && sel.kinds.join() === 'block', JSON.stringify(await areas()));
// Undo puts it back, in one step
await c.click('Undo'); await sleep(120);
sel = await chosen();
t.ok('undo moves it back, still chosen', sel && near(sel.x0, before.x0) && near(sel.y0, before.y0), JSON.stringify(sel));
// Moved beside the text, it goes with the text, and the space it left closes
const line = await words('Some text'), textBottom = await words('The last line');
await drag(390, y + 80, (line.x1 + 180) - before.left - before.x0, line.y0 - before.y0);
sel = await chosen();
t.ok('moved beside the text, it is a note there', (await count('jot')) === 5 && await count('block') === 0 && sel?.kinds.join() === 'jot', JSON.stringify(await areas()));
t.ok('the empty space closes', await inkBlocks() === 0, String(await inkBlocks()));
t.ok('it lands where it was dropped', sel && near(sel.left + sel.x0, line.x1 + 180, 4) && near(sel.y0, line.y0, 4), JSON.stringify([sel, line]));
t.ok('the text did not move', near((await words('The last line')).y0, textBottom.y0), JSON.stringify([textBottom, await words('The last line')]));
// It now moves with its line
await c.js(`layer.allowTyping(); page.view.focus(); (() => { const s = page.view.state, S = s.selection.constructor; page.view.dispatch(s.tr.setSelection(S.near(s.doc.resolve(1)))); })()`);
t.ok('typing ends the selection', !await chosen() && !await c.js(`!!document.querySelector('.selbar')`));
await c.key('Enter'); await sleep(120);
const moved = await c.js(`layer.onScreen(layer.areas.find(a => a.kind === 'jot'))`), line2 = await words('Some text');
t.ok('the note moves with its line', near(moved.y0 - line2.y0, 0, 4), JSON.stringify([moved, line2]));
await c.click('Undo'); await sleep(80); await c.click('Undo'); await sleep(120);
t.ok('undo brings the block back', await inkBlocks() === 1 && await count('block') === 5 && await count('jot') === 0, JSON.stringify(await areas()));

// Resize
await c.js(`document.activeElement.blur()`);
await tool('Select with lasso');
const fig = await c.js(`layer.onScreen(layer.areas.find(a => a.kind === 'block'))`);
await around(fig);
sel = await chosen();
const w0 = sel.x1 - sel.x0, x0 = sel.x0;
await drag(sel.left + sel.x1 + 6, sel.y1 + 6, 70, 55);
sel = await chosen();
t.ok('the corner makes it bigger', sel && sel.x1 - sel.x0 > w0 * 1.3 && near(sel.x0, x0, 4), JSON.stringify([w0, sel]));
t.ok('the block grows with it', await c.js(`document.querySelector('.ink-block').getBoundingClientRect().bottom`) > sel.y1, JSON.stringify(sel));

// Colour
await c.click('Colour'); await sleep(60);
await c.js(`document.querySelectorAll('.selbar .under button')[3].click()`); await sleep(100);
t.ok('recolouring changes all chosen strokes', JSON.stringify((await areas()).find(a => a.kind === 'block').colors) === '["#d92d20"]', JSON.stringify(await areas()));
// Duplicate, copy and paste
await c.click('Duplicate'); await sleep(100);
t.ok('duplicate adds a copy, and chooses it', await count('block') === 10 && (await chosen()).n === 5, JSON.stringify(await areas()));
await c.click('Copy'); await sleep(60);
await c.key('v', 2); await sleep(150);
t.ok('ctrl+V pastes a copy', (await count('block')) + (await count('jot')) === 15 && (await chosen())?.n === 5, JSON.stringify(await areas()));
// Delete
await c.key('Delete'); await sleep(120);
t.ok('delete takes the chosen strokes away', (await count('block')) + (await count('jot')) === 10 && !await chosen(), JSON.stringify(await areas()));
await c.click('Undo'); await sleep(120);
t.ok('undo brings them back', (await count('block')) + (await count('jot')) === 15, JSON.stringify(await areas()));
// Choosing another tool ends the selection
await around(await c.js(`layer.onScreen(layer.areas.find(a => a.kind === 'block'))`), 10);
t.ok('the lasso chooses again', (await chosen())?.n > 0);
await tool('Ballpoint');
t.ok('another tool ends the selection', !await chosen());

// The copy goes into a notebook too
await tool('Select with lasso');
await around(await c.js(`layer.onScreen(layer.areas.find(a => a.kind === 'block'))`), 10);
const copied = (await chosen()).n;
await c.click('Copy'); await sleep(60);
await c.js('window.surface = null'); await c.click('New notebook'); await c.until('window.surface', 'the notebook'); await sleep(200);
await tool('Select with lasso'); await c.click('Paste'); await sleep(200);
t.ok('ink copied from a page pastes into a notebook', await c.js(`(doc.ink(doc.pages[0].id) ?? []).length`) === copied, String(await c.js(`(doc.ink(doc.pages[0].id) ?? []).length`)));

/* ---------- beside ---------- */
await start('beside');
const lane = await c.js(`document.querySelector('.lane').getBoundingClientRect().left`), last = await words('The last line');
await tool('Ballpoint');
await figure(lane + 50, last.y0, 90, 50);
t.ok('beside: a note on the paper', await count('side') === 5, JSON.stringify(await areas()));
await tool('Select with lasso');
await around(await c.js(`layer.onScreen(layer.areas.find(a => a.kind === 'side'))`));
sel = await chosen();
await drag(sel.left + (sel.x0 + sel.x1) / 2, (sel.y0 + sel.y1) / 2, (last.x1 + 40) - sel.left - sel.x0, 0);
t.ok('beside: dragged next to the words, it is a mark there', await count('side') === 0 && await count('jot') === 5, JSON.stringify(await areas()));
sel = await chosen();
await drag(sel.left + (sel.x0 + sel.x1) / 2, (sel.y0 + sel.y1) / 2, (lane + 60) - sel.left - sel.x0, 0);
t.ok('beside: and back on the paper', await count('side') === 5 && await count('jot') === 0, JSON.stringify(await areas()));
await c.shot('lasso-beside.png');
const k = await c.js(`layer.areas.find(a => a.kind === 'side').k`);
sel = await chosen();
t.ok('beside: it keeps its size on the screen', near(sel.x1 - sel.x0, 90, 6), JSON.stringify([sel, k]));

/* ---------- pop-up ---------- */
await start('popup');
await tool('Ballpoint');
y = await bottom();
await c.draw(c.line(320, y + 40, 420, y + 42), 70); await sleep(120);
const pad = await c.js(`(() => { const r = document.querySelector('.pad-paper').getBoundingClientRect(); return { x: r.left, y: r.top }; })()`);
await figure(pad.x + 60, pad.y + 60, 100, 70);
await tool('Select with lasso');
await around({ x0: pad.x + 60, y0: pad.y + 60, x1: pad.x + 160, y1: pad.y + 130 });
sel = await chosen();
t.ok('pop-up: the lasso works in the pad', sel?.n === 5 && sel.kinds.join() === 'pad', JSON.stringify(sel));
t.ok('pop-up: the ring is in the pad', await c.js(`!!document.querySelector('.pad-paper .selection:not([hidden])')`));
await c.shot('lasso-pad.png');
await drag(pad.x + 110, pad.y + 95, 120, 40);
sel = await chosen();
t.ok('pop-up: moving keeps it in the pad', sel?.kinds.join() === 'pad' && near(sel.left + sel.x0, pad.x + 180, 6), JSON.stringify(sel));
await c.click('Put away'); await sleep(400);
t.ok('pop-up: putting it away ends the selection', !await chosen() && !await c.js(`!!document.querySelector('.selbar')`));

await c.shot('lasso.png');
const failed = t.done(c.errors); await c.close(); process.exit(failed ? 1 : 0);
