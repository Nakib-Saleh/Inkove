// Typing and handwriting on one page, the parts made better after a review (Plan-Writing.md):
// handwriting fits any width, and the sidebar folds while a notebook is beside the page.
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

t.done(c.errors);
await c.close();
