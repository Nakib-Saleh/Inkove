// Typing and handwriting on one page, the parts made better after a review (Plan-Writing.md): handwriting fits any width, the sidebar folds while
// a notebook is beside the page, room between paragraphs, deleted text keeps the drawings beside it, no holes, and typing on after drawing.
import { checks, open, sleep } from './chrome.mjs';
const url = process.argv[2], c = await open(url), t = checks('page-ink');
const fail = async e => { console.log(e.stack); await c.shot('page-ink-failed.png'); t.done(c.errors); await c.close(); process.exit(1); };
process.on('uncaughtException', fail); process.on('unhandledRejection', fail);
const P1 = 'The probability of an event can change once we know that something else has happened. We write this as P(A | B) and read it as A given B.';
const P2 = 'Two events are independent when knowing one tells us nothing about the other.';
const P3 = 'Example:';
const P4 = 'A test is right 95% of the time, and 1 person in 100 is ill. If the test says you are ill, the chance that you really are is only about 16%.';
const near = (a, b, by = 1.5) => Math.abs(a - b) <= by;
const scroller = `(document.querySelector('.page-pane .text-scroll') ?? document.querySelector('.text-scroll'))`;
const paste = text => c.js(`(() => { page.focus(); const d = new DataTransfer(); d.setData('text/plain', ${JSON.stringify(text)}); page.view.dom.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); document.activeElement.blur(); })()`);
const newPage = async (title, text) => {
  await c.js('window.page = window.layer = null'); await c.click('New page'); await c.until('window.layer?.view && window.page', 'the page'); await sleep(150);
  await c.js(`document.querySelector('.text-title').focus()`); await c.type(title); await sleep(60);
  await paste(text); await sleep(250);
};
/** The box of a paragraph on the screen. */
const rectOf = start => c.js(`(() => { let r = null; page.view.state.doc.descendants((n, p) => { if (r || !n.isTextblock) return !r; if (n.textContent.startsWith(${JSON.stringify(start)})) { const b = page.view.nodeDOM(p).getBoundingClientRect(); r = { x0: b.left, y0: b.top, x1: b.right, y1: b.bottom, pos: p }; } return false; }); return r; })()`);
/** The boxes of the lines of a paragraph on the screen. */
const linesOf = start => c.js(`(() => { let out = null; page.view.state.doc.descendants((n, p) => { if (out || !n.isTextblock) return !out; if (n.textContent.startsWith(${JSON.stringify(start)})) { const g = document.createRange(); g.selectNodeContents(page.view.nodeDOM(p)); out = [...g.getClientRects()].filter(r => r.width > 1).map(r => ({ x0: r.left, x1: r.right, y0: r.top, y1: r.bottom })); } return false; }); return out; })()`);
const areas = () => c.js(`layer.areas.map(a => ({ key: a.key, kind: a.kind, n: a.strokes.length, h: a.h, k: a.k, pos: a.pos, to: a.jot?.to, w: a.jot?.w, box: layer.onScreen(a), dom: a.kind === 'block' ? page.view.nodeDOM(a.pos).getBoundingClientRect().height : 0 }))`);
const scrollTo = async start => { await c.js(`(() => { let at; page.view.state.doc.descendants((n, p) => { if (at === undefined && n.isTextblock && n.textContent.startsWith(${JSON.stringify(start)})) at = p; return !n.isTextblock; }); ${scroller}.scrollTop += page.view.nodeDOM(at).getBoundingClientRect().top - 260; })()`); await sleep(80); };
const toEnd = async () => { const y = await c.js(`(() => { ${scroller}.scrollTop += page.view.dom.getBoundingClientRect().bottom - 330; return page.view.dom.getBoundingClientRect().bottom; })()`); await sleep(80); return y; };
const column = () => c.js(`(() => { const r = page.view.dom.getBoundingClientRect(); return { x0: r.left, x1: r.right, w: page.view.dom.clientWidth }; })()`);
/** The settings of a block of handwriting. */
const block = id => c.js(`(() => { let a = null; page.view.state.doc.descendants(n => { if (n.type.name === 'ink' && n.attrs.id === ${JSON.stringify(id)}) a = { w: n.attrs.w, h: n.attrs.h }; }); return a; })()`);
const sideways = () => c.js(`${scroller}.scrollWidth - ${scroller}.clientWidth`);
/** Where the last stroke of a place is on the screen. */
const lastStroke = key => c.js(`(() => { const a = layer.areas.find(a => a.key === ${JSON.stringify(key)}); return a && layer.onScreen(a, a.strokes.slice(-1)); })()`);

/* ---------- handwriting fits any width ---------- */
await newPage('Fits', [P1, P2, P3, P4].join('\n\n'));
const col = await column();
await scrollTo(P3);
const p3 = await rectOf(P3);
// A drawing to the right of the short line "Example:", touching no words.
await c.draw(u => [p3.x0 + 220 + 330 * u, p3.y0 + 4 + 14 * Math.sin(u * 12)], 160); await sleep(80);
let all = await areas(), figure = all.find(a => a.kind === 'jot');
t.ok('a drawing beside the words holds on to its line, and knows how wide the text is', figure?.to === 'line' && figure.w === col.w && figure.k === 1, JSON.stringify(figure));
// An underline under the last words of the first line.
await scrollTo(P1.slice(0, 20));
const l1 = (await linesOf(P1.slice(0, 20)))[0];
await c.draw(c.line(l1.x1 - 170, l1.y1 - 1, l1.x1 - 2, l1.y1), 120); await sleep(80);
all = await areas();
const mark = all.find(a => a.kind === 'jot' && a.key !== figure.key);
t.ok('an underline still holds on to its words', mark?.to === 'word' && !mark.w && mark.k === 1, JSON.stringify(mark));
// A drawing as wide as the text, below everything: a block.
const end = await toEnd();
await c.draw(u => [col.x0 + 10 + (col.w - 20) * u, end + 50 + 10 * Math.sin(u * 20)], 220); await sleep(120);
all = await areas();
const wide = all.find(a => a.kind === 'block' && a.n);
t.ok('a new block knows how wide the text is', wide && (await block(wide.key))?.w === col.w, JSON.stringify([wide, await block(wide?.key), col.w]));
t.ok('at that width it is shown as written', wide?.k === 1 && near(wide.dom, wide.h, 1), JSON.stringify(wide));
// Handwriting from before blocks knew their width: the same, without it.
await c.js(`(() => { const s = page.view.state, b = s.doc.nodeAt(${wide.pos}); page.view.dispatch(s.tr.insert(s.doc.content.size, s.schema.nodes.ink.create({ id: 'from-before', strokes: b.attrs.strokes, h: b.attrs.h }))); })()`); await sleep(120);
all = await areas();
const old = all.find(a => a.key === 'from-before');
t.ok('handwriting from before is shown as it was where it fits', old?.k === 1 && (await block('from-before')).w === 0 && near(old.dom, old.h, 1), JSON.stringify(old));
t.ok('nothing makes the page scroll sideways', await sideways() === 0);
await c.shot('page-ink-1-wide.png');

/* ---------- the same page, narrower: its notebook beside it ---------- */
const sidebar = await c.js(`!!document.querySelector('.sidebar')`);
await c.click('Its notebook beside'); await c.until(`document.querySelector('.book-pane .surface canvas')`, 'the notebook beside', 8000); await sleep(900);
t.ok('the sidebar folds away while the notebook is beside the page', sidebar && !await c.js(`!!document.querySelector('.sidebar')`));
const pane = await c.js(`document.querySelector('.page-pane').getBoundingClientRect().width`);
t.ok('so the page has half of the whole width', pane > 1180 / 2 - 6, String(pane));
const col2 = await column(), k = col2.w / col.w;
t.ok('the text is narrower', col2.w < col.w - 100, `${col2.w} ${col.w}`);
await toEnd();
all = await areas();
const wide2 = all.find(a => a.key === wide.key), old2 = all.find(a => a.key === 'from-before');
t.ok('a block is shown smaller, by as much as the text is narrower', near(wide2.k, k, 0.01) && near(wide2.dom, wide.h * k, 1.5), JSON.stringify([wide2, k]));
t.ok('and nothing of it is cut off', wide2.box.x1 <= col2.x1 + 1, JSON.stringify([wide2.box, col2]));
t.ok('handwriting from before shrinks the same way when it would stick out', old2.k < 1 && old2.box.x1 <= col2.x1 + 1 && near(old2.dom, old2.h * old2.k, 1.5), JSON.stringify([old2, col2]));
await scrollTo(P3);
all = await areas();
const figure2 = all.find(a => a.key === figure.key), mark2 = all.find(a => a.key === mark.key);
t.ok('the drawing beside the words is smaller too, inside the text', near(figure2.k, k, 0.01) && figure2.box.x1 <= col2.x1 + 1, JSON.stringify([figure2, col2]));
t.ok('marks on words stay the size of the words', mark2?.k === 1, JSON.stringify(mark2));
t.ok('the page still does not scroll sideways', await sideways() === 0);
await c.shot('page-ink-1-narrow.png');
// Writing in a block that is shown smaller puts the ink under the pen.
await toEnd();
const b2 = (await areas()).find(a => a.key === wide.key).box, y = (b2.y0 + b2.y1) / 2 + 30;
await c.draw(c.line(b2.x0 + 40, y, b2.x0 + 160, y + 6), 120); await sleep(120);
const drawn = await lastStroke(wide.key);
t.ok('writing in a smaller block puts the ink under the pen', drawn && near(drawn.x0, b2.x0 + 40, 4) && near(drawn.x1, b2.x0 + 160, 4) && near(drawn.y0, y, 4), JSON.stringify([drawn, b2.x0 + 40, y]));
t.ok('and the block keeps its size', near((await areas()).find(a => a.key === wide.key).k, k, 0.01));
// Handwriting from before keeps the size it has on the screen once it is written on.
const before = (await areas()).find(a => a.key === 'from-before');
await c.draw(c.line(before.box.x0 + 40, before.box.y1 - 4, before.box.x0 + 140, before.box.y1), 120); await sleep(120);
const after = (await areas()).find(a => a.key === 'from-before'), frozen = await block('from-before');
t.ok('written on, it keeps the size it has, and knows its width from then on', near(after.k, before.k, 0.005) && frozen.w > col2.w, JSON.stringify([before.k, after.k, frozen, col2.w]));
// Room between two paragraphs, made with the pen alone: held still between them, then pulled down.
await scrollTo(P1.slice(0, 20));
const two = await rectOf(P2.slice(0, 20)), blocks = () => c.js(`layer.areas.filter(a => a.kind === 'block').length`), had = await blocks();
await c.pen('mousePressed', two.x0 + 80, two.y0); await sleep(600);
t.ok('held still between two paragraphs, a line shows there', await c.js(`!!document.querySelector('.room-line')`));
await c.shot('page-ink-2-room-line.png');
for (let i = 1; i <= 20; i++) { await c.pen('mouseMoved', two.x0 + 80, two.y0 + i * 4); await sleep(8); }
await c.pen('mouseReleased', two.x0 + 80, two.y0 + 80); await sleep(120);
const made = (await areas()).find(a => a.kind === 'block' && !a.n), moved = await rectOf(P2.slice(0, 20));
t.ok('pulled down, it makes room before the second one, as wide as the text here', await blocks() === had + 1 && made && (await block(made.key)).w === col2.w && near(moved.y0, two.y0 + 80, 3), JSON.stringify([made, moved.y0, two.y0]));
await c.draw(u => [two.x0 + 40 + 160 * u, two.y0 + 30 + 12 * Math.sin(u * 14)], 140); await sleep(100);
t.ok('and the pen writes in it', (await areas()).find(a => a.key === made.key)?.n === 1);
// The sidebar can be shown over both for a moment.
await c.click('Show sidebar'); await sleep(200);
const over = await c.js(`(() => { const s = document.querySelector('.sidebar'); return !!s && getComputedStyle(s).position === 'fixed' && document.querySelector('.page-pane').getBoundingClientRect().width; })()`);
t.ok('Show sidebar lays it over both, which keep their size', near(over, pane, 1), JSON.stringify([over, pane]));
await c.js(`document.querySelector('.peek > .shade').click()`); await sleep(150);
t.ok('a tap beside it folds it again', !await c.js(`!!document.querySelector('.sidebar')`));
await c.click('Close the notebook beside'); await c.until(`!document.querySelector('.book-pane')`, 'the notebook to close'); await sleep(500);
t.ok('without the notebook, the sidebar is back as it was', await c.js(`!!document.querySelector('.sidebar')`) === sidebar);
await toEnd();
all = await areas();
t.ok('and the handwriting is its own size again', all.find(a => a.key === wide.key)?.k === 1, JSON.stringify(all.find(a => a.key === wide.key)));

/* ---------- editing text never deletes a drawing ---------- */
await scrollTo(P3);
const was = (await areas()).find(a => a.key === figure.key).box;
/** The text of the line that something holds on to. */
const lineOf = pos => c.js(`page.view.state.doc.resolve(${pos}).parent.textContent`);
// "Example:" taken away with Backspace, the way you would.
await c.js(`(() => { layer.allowTyping(); page.view.focus(); let end; page.view.state.doc.descendants((n, p) => { if (end === undefined && n.isTextblock && n.textContent === 'Example:') end = p + 1 + n.content.size; return end === undefined && !n.isTextblock; }); const s = page.view.state; page.view.dispatch(s.tr.setSelection(s.selection.constructor.near(s.doc.resolve(end)))); })()`);
for (let i = 0; i < 9; i++) await c.key('Backspace');
await sleep(150);
const kept = (await areas()).find(a => a.key === figure.key), text = await c.js(`page.view.state.doc.textContent`);
t.ok('deleting the line beside a drawing leaves the drawing on the page', !text.includes('Example:') && !!kept, text.slice(0, 260));
t.ok('beside the line that took its place, where it was', kept && near(kept.box.y0, was.y0, 3) && near(kept.box.x0, was.x0, 2) && (await lineOf(kept.pos)).startsWith('A test is right'), JSON.stringify([kept?.box, was]));
await c.js('page.undo()'); await sleep(150);
const home = (await areas()).find(a => a.key === figure.key);
t.ok('one undo brings the line back, and the drawing beside it', (await c.js(`page.view.state.doc.textContent`)).includes('Example:') && home && await lineOf(home.pos) === 'Example:' && near(home.box.y0, was.y0, 2), JSON.stringify([home, was]));
// A mark on words goes with them.
const words1 = await c.js(`(() => { let at; page.view.state.doc.descendants((n, p) => { if (at === undefined && n.isTextblock && n.textContent.startsWith(${JSON.stringify(P1.slice(0, 20))})) at = [p, p + n.nodeSize]; return at === undefined && !n.isTextblock; }); return at; })()`);
await c.js(`page.view.dispatch(page.view.state.tr.delete(${words1[0]}, ${words1[1]}))`); await sleep(120);
t.ok('a mark on words goes with its words', !(await areas()).some(a => a.key === mark.key));
await c.js('page.undo()'); await sleep(120);
t.ok('and comes back with them', (await areas()).some(a => a.key === mark.key));

/* ---------- no holes ---------- */
/** Blocks of handwriting with nothing in them. */
const holes = () => c.js(`(() => { let k = 0; page.view.state.doc.descendants(n => { if (n.type.name === 'ink' && !n.attrs.small && !n.attrs.strokes.length) k++; }); return k; })()`);
/** Room made with the pen alone, before a paragraph. */
const pull = async (x, y, by) => { await c.pen('mousePressed', x, y); await sleep(600); for (let i = 1; i <= 15; i++) { await c.pen('mouseMoved', x, y + i * by / 15); await sleep(8); } await c.pen('mouseReleased', x, y + by); await sleep(120); };
/** Types at the end of a paragraph, from the keyboard. */
const typeAfter = async (start, text) => { await c.js(`(() => { layer.allowTyping(); page.view.focus(); let end; page.view.state.doc.descendants((n, p) => { if (end === undefined && n.isTextblock && n.textContent.startsWith(${JSON.stringify(start)})) end = p + 1 + n.content.size; return end === undefined && !n.isTextblock; }); const s = page.view.state; page.view.dispatch(s.tr.setSelection(s.selection.constructor.near(s.doc.resolve(end)))); })()`); await c.type(text); await sleep(150); };
await c.js(`document.activeElement.blur()`);
await scrollTo(P2.slice(0, 20));
const room = await holes(), p4 = await rectOf(P4.slice(0, 20));
await pull(p4.x0 + 80, p4.y0, 60);
t.ok('room made and not written in stays while nothing is typed', await holes() === room + 1);
const typedIn = await rectOf(P4.slice(0, 20));
await typeAfter(P4.slice(0, 20), ' Yes.');
const typedNow = await rectOf(P4.slice(0, 20));
t.ok('typing somewhere else closes it', await holes() === room && (await c.js('page.view.state.doc.textContent')).includes('16%. Yes.'));
t.ok('and the line typed in stays where it was on the screen', near(typedNow.y0, typedIn.y0, 2), JSON.stringify([typedNow.y0, typedIn.y0]));
await c.js('page.undo()'); await sleep(150);
t.ok('one undo brings the room back', await holes() === room + 1 && !(await c.js('page.view.state.doc.textContent')).includes('Yes.'));
await typeAfter(P4.slice(0, 20), ' Yes.');
// Erasing all of a drawing leaves its room while the pen is at it.
await c.js(`document.activeElement.blur()`);
await scrollTo(P2.slice(0, 20));
const p4c = await rectOf(P4.slice(0, 20)), known = new Set((await areas()).map(a => a.key));
await pull(p4c.x0 + 80, p4c.y0, 80);
const fresh = (await areas()).find(a => a.kind === 'block' && !known.has(a.key));
await c.draw(c.line(p4c.x0 + 40, p4c.y0 + 30, p4c.x0 + 240, p4c.y0 + 36), 120); await sleep(100);
t.ok('the pen writes in the room it made', !!fresh && (await areas()).find(a => a.key === fresh.key)?.n === 1, JSON.stringify(fresh));
await c.click('Eraser');
const inIt = (await areas()).find(a => a.key === fresh.key).box;
await c.draw(c.line(inIt.x0 + 100, inIt.y0 - 12, inIt.x0 + 100, inIt.y1 + 12), 120); await sleep(100);
t.ok('erasing all of a drawing leaves its room while the pen is at it', await holes() === room + 1, JSON.stringify([await holes(), room, (await areas()).find(a => a.key === fresh.key)]));
await c.click('Ballpoint');
await typeAfter(P4.slice(0, 20), ' Sure.');
t.ok('and typing closes it', await holes() === room);
// Room that is left when the page closes is not kept.
await c.js(`document.activeElement.blur()`);
await scrollTo(P2.slice(0, 20));
const p4b = await rectOf(P4.slice(0, 20));
await pull(p4b.x0 + 80, p4b.y0, 60);
t.ok('room made again', await holes() === room + 1);
const at = await c.js('location.hash');
await c.js('window.page = window.layer = null; history.back()'); await sleep(800);
await c.js(`location.hash = ${JSON.stringify(at)}`); await c.until('window.layer?.view && window.page', 'the page again'); await sleep(300);
t.ok('closing the page closes room with nothing in it', await holes() === room, String(await holes()));

/* ---------- typing goes on after drawing ---------- */
{
/** A key on the keyboard, pressed the way a person does. */
const press = async (key, modifiers = 0) => {
  const letter = key.length === 1, p = { key, code: letter ? `Key${key.toUpperCase()}` : key, modifiers, windowsVirtualKeyCode: letter ? key.toUpperCase().charCodeAt(0) : { Enter: 13, Backspace: 8 }[key] };
  await c.send('Input.dispatchKeyEvent', { type: letter && !modifiers ? 'keyDown' : key === 'Enter' ? 'keyDown' : 'rawKeyDown', ...p, ...(letter && !modifiers ? { text: key } : key === 'Enter' ? { text: '\r' } : {}) });
  await c.send('Input.dispatchKeyEvent', { type: 'keyUp', ...p }); await sleep(100);
};
const textNow = () => c.js('page.view.state.doc.textContent');
const pens = () => c.js(`!!document.querySelector('.pen-bar') && layer.writing`);
const strokes = async () => (await areas()).reduce((s, a) => s + a.n, 0);
/** The text of the line after the one that begins so, and whether the cursor is in it. */
const lineAfter = start => c.js(`(() => { let out = null, found = false; const { doc, selection } = page.view.state; doc.descendants((n, p) => { if (out || !n.isTextblock) return !out; if (found) { out = { text: n.textContent, cursor: selection.from > p && selection.from <= p + n.nodeSize }; return false; } found = n.textContent.startsWith(${JSON.stringify(start)}); return false; }); return out; })()`);
// The page was just opened again, so nothing was typed on it yet: a letter goes on after what was written last.
await scrollTo(P3);
const p3b = await rectOf(P3);
const scribble = () => c.draw(u => [p3b.x0 + 120 + 60 * u, p3b.y0 + 6 + 8 * Math.sin(u * 9)], 120).then(() => sleep(120));
await scribble();
t.ok('the pens are out after writing', await pens());
await press('w');
t.ok('after writing, a letter on the keyboard types on at the end of the line written beside', (await textNow()).includes('Example:w'), (await textNow()).slice(0, 320));
t.ok('and the pens go away', !await pens() && await c.js('document.activeElement === page.view.dom'));
await press('e');
t.ok('then typing goes on as usual', (await textNow()).includes('Example:we'));
// Once there is a cursor, keys go on where it is.
await scribble();
t.ok('writing again brings the pens back', await pens());
await press('Enter');
const split = await lineAfter('Example:we');
t.ok('Enter after writing makes a new line at the cursor', (await textNow()).includes('Example:weA test') && split?.text === '' && split.cursor, JSON.stringify(split));
await scribble();
await press('Backspace');
t.ok('Backspace after writing takes the new line away again', (await lineAfter('Example:we'))?.text.startsWith('A test is right'), JSON.stringify(await lineAfter('Example:we')));
await scribble();
await press('Backspace');
t.ok('and then takes away a letter, the way the browser does', (await textNow()).includes('Example:wA test') && !await pens(), (await textNow()).slice(0, 320));
// Undo and redo from the keyboard after writing; the pens stay out.
await sleep(600);
const count = await strokes();
await scribble();
const drawn = await strokes();
await press('z', 2);
const undone = await strokes();
t.ok('Ctrl+Z after writing takes the stroke away, and the pens stay', drawn === count + 1 && undone === count && await pens(), JSON.stringify([count, drawn, undone, await pens()]));
await press('y', 2);
t.ok('and Ctrl+Y brings it back', await strokes() === drawn);
// With the mouse, after Write by hand, from typing.
await c.js('page.focus()'); await sleep(80);
await c.click('Write by hand');
await c.draw(u => [p3b.x0 + 130 + 40 * u, p3b.y0 + 4 + 10 * u], 120, { pointer: (type, x, y) => c.mouse(type, Math.round(x), Math.round(y)) }); await sleep(120);
const focused = await c.js(`document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.tagName`);
t.ok('the mouse writes after Write by hand', await strokes() === drawn + 1 && await pens(), JSON.stringify([await strokes(), drawn, focused]));
await press('k');
t.ok('and a letter on the keyboard then types on at the cursor, and puts the pens away', (await textNow()).includes('Example:wkA test') && !await pens(), JSON.stringify([focused, (await textNow()).slice(0, 200)]));
// With the cursor out of sight, a letter after writing goes on below what was written, and the page does not jump away to the cursor.
const blockBox = () => c.js(`(() => { const a = layer.areas.find(a => a.key === 'from-before'), b = page.view.nodeDOM(a.pos).getBoundingClientRect(); return { x0: b.left, y0: b.top, n: a.strokes.length }; })()`);
const toBlock = async () => { await c.js(`(() => { const a = layer.areas.find(a => a.key === 'from-before'); ${scroller}.scrollTop += page.view.nodeDOM(a.pos).getBoundingClientRect().top - 200; })()`); await sleep(150); };
/** The text of the line right below the block 'from-before', and whether the cursor is at its end. */
const belowBlock = () => c.js(`(() => { const { doc, selection } = page.view.state; let pos; doc.descendants((n, p) => { if (n.type.name === 'ink' && n.attrs.id === 'from-before') pos = p; return pos === undefined; }); const after = pos + doc.nodeAt(pos).nodeSize, next = doc.nodeAt(after); return { text: next?.textContent, cursor: selection.from === after + 1 + (next?.content.size ?? 0) }; })()`);
await toBlock();
const away = await c.js(`(() => { const s = ${scroller}.getBoundingClientRect(), r = page.view.coordsAtPos(page.view.state.selection.head); return r.bottom < s.top || r.top > s.bottom; })()`);
const fbA = await blockBox();
await c.draw(c.line(fbA.x0 + 60, fbA.y0 + 30, fbA.x0 + 200, fbA.y0 + 34), 120); await sleep(120);
const scrolledWas = await c.js(`${scroller}.scrollTop`);
await press('m');
const belowA = await belowBlock(), scrolledNow = await c.js(`${scroller}.scrollTop`);
t.ok('with the cursor out of sight, a letter after writing goes on below what was written, and the page stays', away && belowA.text === 'm' && belowA.cursor && (await textNow()).includes('Example:wkA test') && Math.abs(scrolledNow - scrolledWas) < 120, JSON.stringify([away, belowA, scrolledWas, scrolledNow]));
// Opened again, with nothing typed yet: after writing in a block, a letter goes on a new line below it.
await c.js('window.page = window.layer = null; history.back()'); await sleep(800);
await c.js(`location.hash = ${JSON.stringify(at)}`); await c.until('window.layer?.view && window.page', 'the page again'); await sleep(300);
await toBlock();
const fb = await blockBox();
await c.draw(c.line(fb.x0 + 60, fb.y0 + 20, fb.x0 + 200, fb.y0 + 26), 120); await sleep(120);
const fbNow = await blockBox();
await press('b');
const below = await belowBlock();
t.ok('with nothing typed yet, a letter after writing in a block goes on a new line below it', fbNow.n === fb.n + 1 && below.text === 'b' && below.cursor && !await pens(), JSON.stringify([fb.n, fbNow.n, below]));
}

t.done(c.errors);
await c.close();
