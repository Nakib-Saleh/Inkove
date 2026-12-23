// Typing on a page with many marks: a letter takes about as long as on a page without any (Plan-Writing.md, step 7).
import { checks, open, sleep } from './chrome.mjs';
const c = await open(process.argv[2]), t = checks('marks');
const fail = async e => { console.log(e.stack); await c.shot('marks-failed.png'); t.done(c.errors); await c.close(); process.exit(1); };
process.on('uncaughtException', fail); process.on('unhandledRejection', fail);
const LINES = 150, MARKS = 500;
const scroller = `document.querySelector('.text-scroll')`;
await c.click('New page'); await c.until('window.layer?.view && window.page', 'the page'); await sleep(150);
await c.js(`document.querySelector('.text-title').focus()`); await c.type('Many marks'); await sleep(60);
const text = Array.from({ length: LINES }, (_, i) => `Line ${i}: the chance of an event can change once we know that something else has happened, and we write it as P(A | B).`).join('\n\n');
await c.js(`(() => { page.focus(); const d = new DataTransfer(); d.setData('text/plain', ${JSON.stringify(text)}); page.view.dom.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); })()`); await sleep(400);
/** Puts the cursor at the end of line `i`, in the middle of the screen. */
const cursorAt = async i => { await c.js(`(() => { let at; page.view.state.doc.descendants((n, p) => { if (at === undefined && n.isTextblock && n.textContent.startsWith('Line ${i}:')) at = p + n.nodeSize - 1; return at === undefined && !n.isTextblock; }); const s = page.view.state; page.view.dispatch(s.tr.setSelection(s.selection.constructor.near(s.doc.resolve(at)))); ${scroller}.scrollTop += page.view.coordsAtPos(at).top - 300; })()`); await sleep(300); };
/** How long a typed letter takes, with the page laid out again after it: the middle of 41. */
const letter = () => c.js(`(() => { const v = page.view, times = []; for (let i = 0; i < 41; i++) { const t0 = performance.now(); v.dispatch(v.state.tr.insertText('a')); void document.body.offsetHeight; times.push(performance.now() - t0); } times.sort((a, b) => a - b); return times[20]; })()`);

await cursorAt(75); await letter();   // once to warm up
await cursorAt(80); const without = await letter();
// One underline drawn by hand, and copies of it all over the page.
await cursorAt(2);
const line = await c.js(`(() => { let r; page.view.state.doc.descendants((n, p) => { if (!r && n.isTextblock && n.textContent.startsWith('Line 3:')) { const b = page.view.nodeDOM(p).getBoundingClientRect(); r = { x: b.left, y: b.top }; } return !r && !n.isTextblock; }); return r; })()`);
await c.draw(c.line(line.x + 10, line.y + 21, line.x + 120, line.y + 22), 120); await sleep(150);
const made = await c.js(`(() => {
  const v = page.view, s = v.state, one = layer.areas.find(a => a.kind === 'jot')?.jot;
  if (!one) return 0;
  const Step = Object.getPrototypeOf(s.tr.insertText('x', 1).steps[0].constructor), starts = [];
  s.doc.descendants((n, p) => { if (n.isTextblock && n.textContent.startsWith('Line')) starts.push(p + 1); return !n.isTextblock; });
  const add = Array.from({ length: ${MARKS} }, (_, i) => ({ id: 'many' + i, pos: starts[i % starts.length] + 2 + Math.floor(i / starts.length) * 12, to: 'word', side: false, strokes: one.strokes.map((st, k) => ({ ...st, id: 'many' + i + '-' + k, pts: Array.from(st.pts) })) }));
  v.dispatch(s.tr.step(Step.fromJSON(s.schema, { stepType: 'jots', drop: [], add })));
  return v.state['jots$'].list.length;
})()`);
t.ok(`the page has ${MARKS} marks more`, made >= MARKS, String(made));
await cursorAt(75); await letter();
await cursorAt(85); const many = await letter();
console.log(`  a letter: ${without.toFixed(2)} ms without marks, ${many.toFixed(2)} ms with ${MARKS}`);
t.ok('with many marks, a letter takes about as long as without: less than a millisecond more', many < without + 1, `${without.toFixed(2)} ms, ${many.toFixed(2)} ms`);
t.ok('only the marks near the screen are measured', await c.js(`layer.areas.length`) < MARKS / 2, String(await c.js(`layer.areas.length`)));
/** How far the mark furthest from its word or line is from it, in pixels: each is measured afresh. */
const worstOff = () => c.js(`(() => { let m = 0; for (const a of layer.areas) if (a.jot && !a.jot.side) { const p = layer.lineRect(a.jot); if (!p) continue; const q = layer.toLayer(p.x, p.y); m = Math.max(m, Math.hypot(a.x - q.x, a.y - q.y)); } return m; })()`);
// Typing at the start of a line with marks on it moves them along with their words, at once.
await c.js(`(() => { let at; page.view.state.doc.descendants((n, p) => { if (at === undefined && n.isTextblock && n.textContent.startsWith('Line 86:')) at = p + 1; return at === undefined && !n.isTextblock; }); const v = page.view, s = v.state; v.dispatch(s.tr.setSelection(s.selection.constructor.near(s.doc.resolve(at)))); for (let i = 0; i < 6; i++) v.dispatch(v.state.tr.insertText('b')); })()`);
t.ok('typing before marks moves them with their words, and every other mark stays where its word is', await worstOff() < 0.5, String(await worstOff()));
// Text that moves without being changed, here by a style: the marks follow a moment later.
await c.js(`(() => { const st = document.createElement('style'); st.textContent = '.ProseMirror > p:nth-of-type(84) { letter-spacing: 1.5px }'; document.head.append(st); })()`); await sleep(700);
t.ok('when text moves without a change to it, its marks follow', await worstOff() < 0.5, String(await worstOff()));
// Those further down are measured and drawn once scrolled to.
const drawnOnScreen = () => c.js(`(() => { const s = ${scroller}.getBoundingClientRect(); return layer.areas.filter(a => a.kind === 'jot' && a.key.startsWith('many') && (b => b && b.y0 > s.top && b.y1 < s.bottom)(layer.onScreen(a)) && layer.pieces.get(a.key)?.el.querySelector('canvas')).length; })()`);
await c.js(`${scroller}.scrollTop += 4000`); await sleep(400);
t.ok('marks further down are drawn when scrolled to', await drawnOnScreen() > 5, String(await drawnOnScreen()));
await c.js(`${scroller}.scrollTop -= 2500`); await sleep(400);
t.ok('and so are those back up', await drawnOnScreen() > 5, String(await drawnOnScreen()));

t.done(c.errors);
await c.close();
