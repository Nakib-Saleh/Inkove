// Typing and handwriting on one page: the three ways to write, saving, covers, backup and export.
import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { unzipSync, strFromU8 } from 'fflate';
import { checks, open, sleep } from './chrome.mjs';
const url = process.argv[2], c = await open(url), t = checks('handwriting');
const NOTES = `## Conditional probability

The probability of an event can change once we know that something else has happened. We write this as $P(A \\mid B)$ and read it as "A given B".

$$P(A \\mid B) = \\frac{P(A \\cap B)}{P(B)}, \\qquad P(B) > 0$$

Two events are **independent** when knowing one tells us nothing about the other:

- $P(A \\mid B) = P(A)$
- $P(A \\cap B) = P(A)\\,P(B)$

### Bayes' theorem

It turns the question around. If we know how likely the evidence is for each cause, we can work out how likely each cause is given the evidence.

$$P(A \\mid B) = \\frac{P(B \\mid A)\\,P(A)}{P(B)}$$

A test is right 95% of the time, and 1 person in 100 is ill. If the test says you are ill, the chance that you really are is only about 16%.
`;
process.on('uncaughtException', e => { console.log(e.stack); t.done(c.errors); process.exit(1); });
const doc = () => c.js('page.view.state.doc.toString()');
const areas = () => c.js(`layer.areas.map(a => ({ key: a.key, kind: a.kind, n: a.strokes.length, h: a.h, k: a.k }))`);
/** Where ink of this kind is on the screen. */
const boxes = kind => c.js(`layer.areas.filter(a => a.kind === ${JSON.stringify(kind)}).map(a => layer.onScreen(a)).filter(Boolean)`);
const near = (a, b, by = 1.5) => Math.abs(a - b) <= by;
/** The place of some words on the screen. */
const words = text => c.js(`(() => { let r; page.view.state.doc.descendants((n, p) => { if (r || !n.isTextblock) return !r; const i = n.textBetween(0, n.content.size, '', '\\ufffc').indexOf(${JSON.stringify(text)}); if (i >= 0) { const a = page.view.coordsAtPos(p + 1 + i, 1), b = page.view.coordsAtPos(p + 1 + i + ${text.length}, -1); r = { x0: a.left, x1: b.right, y0: a.top, y1: a.bottom, pos: p + 1 + i }; } return false; }); return r; })()`);
const bring = async text => { await c.js(`(() => { const s = document.querySelector('.text-scroll'); let at; page.view.state.doc.descendants((n, p) => { if (at === undefined && n.isTextblock && n.textContent.includes(${JSON.stringify(text)})) at = p; return !n.isTextblock; }); s.scrollTop += page.view.nodeDOM(at).getBoundingClientRect().top - 300; })()`); await sleep(80); return words(text); };
const bottom = async () => { await c.js(`(() => { const s = document.querySelector('.text-scroll'); s.scrollTop += page.view.dom.getBoundingClientRect().bottom - 330; })()`); await sleep(80); return c.js(`page.view.dom.getBoundingClientRect().bottom`); };
const typeAt = async (pos, text) => { await c.js(`layer.allowTyping(); page.view.focus(); page.placeIn; (() => { const s = page.view.state, S = s.selection.constructor; page.view.dispatch(s.tr.setSelection(s.selection.constructor.near ? S.near(s.doc.resolve(${pos})) : s.selection)); })()`); for (const ch of text) await c.type(ch); await sleep(60); };
const undo = () => c.click('Undo');
const STYLE = { page: 'In the page', beside: 'Beside it', popup: 'Pop-up' };
/** Makes a page with this way of writing and puts the notes on it. */
const start = async mode => {
  await c.js('window.page = window.layer = null'); await c.click('New page'); await c.until('window.layer?.view && window.page', 'the page'); await sleep(100);
  await c.click(STYLE[mode]); await c.js(`document.querySelector('.text-title').focus()`); await c.type(`Notes ${mode}`); await sleep(60);
  await c.js(`(() => { page.focus(); const d = new DataTransfer(); d.setData('text/plain', ${JSON.stringify(NOTES)}); page.view.dom.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); document.activeElement.blur(); })()`); await sleep(200);
};

/* ---------- in the page ---------- */
await c.click('New page'); await c.until('window.layer?.view && window.page', 'a new page'); await sleep(150);
t.ok('a new page asks where handwriting goes', await c.js(`document.querySelectorAll('.ink-styles button').length === 3 && document.querySelector('.ink-styles [aria-pressed=true]').textContent`) === 'In the page');
await c.shot('hand-0-new.png');
await c.click('Beside it'); await sleep(120); t.ok('choosing the paper beside shows it', await c.js(`!!document.querySelector('.lane').offsetParent && layer.mode === 'beside'`)); await c.shot('hand-0-beside.png');
await c.js(`history.back()`); await sleep(300);
await start('page'); t.ok('the choice is gone once the page has something on it', await c.js(`!document.querySelector('.ink-styles') && layer.mode === 'page'`));
{
  let w = await bring('something else');
  await c.draw(c.line(w.x0, w.y1 - 1, w.x1, w.y1), 160); await sleep(60);
  let [u] = await boxes('jot');
  t.ok('an underline is kept where it was drawn', u && near(u.x0, w.x0, 3) && near(u.y1, w.y1, 4), JSON.stringify([u, w]));
  t.ok('the pens appear while writing', await c.js(`!!document.querySelector('.pen-bar') && page.view.dom.contentEditable === 'false'`));
  const gap = { x: u.x0 - w.x0, y: u.y0 - w.y0 };
  const p = await words('The probability');
  await typeAt(p.pos, 'Very often, as we will see in a moment, it is said that this is so. ');
  w = await words('something else'); [u] = await boxes('jot');
  t.ok('it moves along with its words, also to another line', near(u.x0 - w.x0, gap.x) && near(u.y0 - w.y0, gap.y), JSON.stringify([u, w, gap]));
  t.ok('typing puts the pens away', await c.js(`!document.querySelector('.pen-bar')`));
  // Enter in the middle: the mark goes to the new line with its words
  await c.js(`(() => { const s = page.view.state; page.view.dispatch(s.tr.setSelection(s.selection.constructor.near(s.doc.resolve(${w.pos})))); })()`); await c.key('Enter'); await sleep(60);
  w = await words('something else'); [u] = await boxes('jot');
  t.ok('it follows its words to a new line', near(u.x0 - w.x0, gap.x) && near(u.y0 - w.y0, gap.y), JSON.stringify([u, w]));
  await c.key('b', 2); await c.shot('hand-1-marks.png');
  // Deleting the line and undoing it brings the mark back
  await c.js(`(() => { const s = page.view.state, $p = s.doc.resolve(${w.pos}); page.view.dispatch(s.tr.delete($p.before(), $p.after())); })()`); await sleep(40);
  const without = (await areas()).filter(a => a.kind === 'jot').length;
  await undo(); w = await words('something else'); [u] = await boxes('jot');
  t.ok('deleting the words takes it away, and undo brings it back', without === 0 && u && near(u.x0 - w.x0, gap.x) && near(u.y0 - w.y0, gap.y), JSON.stringify([without, u]));
}
{
  const y = await bottom();
  await c.draw(c.line(300, y + 40, 420, y + 62), 120); await sleep(50);
  let [b] = await boxes('block'), a = (await areas()).filter(x => x.kind === 'block');
  t.ok('writing in the empty space makes a block, and the ink stays put', a.length === 1 && near(b.x0, 299, 3) && near(b.y0, y + 39, 3), JSON.stringify([b, y]));
  const h = a[0].h;
  for (let i = 1; i < 5; i++) { await c.draw(u => [300 + 200 * u, y + 40 + i * 48 + 9 * Math.sin(u * 30)], 120); await sleep(40); }
  a = (await areas()).filter(x => x.kind === 'block');
  t.ok('going on below makes the same block longer', a.length === 1 && a[0].n === 5 && a[0].h > h + 150, JSON.stringify(a));
  await undo(); a = (await areas()).filter(x => x.kind === 'block');
  t.ok('undo takes away one stroke', a[0]?.n === 4, JSON.stringify(a));
  for (let i = 0; i < 4; i++) await undo();
  t.ok('undo takes the block away with its first stroke', !(await areas()).some(x => x.kind === 'block'));
  for (let i = 0; i < 5; i++) await c.click('Redo');
  a = (await areas()).filter(x => x.kind === 'block');
  t.ok('redo brings it all back', a[0]?.n === 5, JSON.stringify(a));
  t.ok('undo does not open the keyboard', await c.js(`document.activeElement === document.body || document.activeElement.tagName === 'BUTTON'`), await c.js('document.activeElement.outerHTML.slice(0, 80)'));
  // Type below it with a finger tap
  await c.js(`document.querySelector('.text-scroll').scrollTop += 260`); await sleep(80);
  const end = await c.js(`page.view.dom.getBoundingClientRect().bottom`);
  await c.touchAt('touchStart', [400, end + 60]); await c.touchAt('touchEnd'); await sleep(120);
  t.ok('a finger tap below it is for typing', await c.js(`page.view.hasFocus() && page.view.dom.contentEditable === 'true'`));
  await c.type('Typed after the handwriting'); await sleep(60);
  t.ok('the typed line is under the block', /ink, paragraph\("Typed after the handwriting"\)\)$/.test(await doc()), (await doc()).slice(-90));
  const line = await words('Typed after'), before = (await boxes('block'))[0];
  // Writing on in the block pushes the typed line down
  await c.draw(c.line(300, line.y0 - 24, 500, line.y0 - 20), 100); await sleep(50);
  const after = await words('Typed after'), ink = (await boxes('block'))[0];
  t.ok('text below makes room for more handwriting', after.y0 > line.y0 + 15 && near(ink.y0, before.y0), JSON.stringify([line.y0, after.y0, before.y0, ink.y0]));
  await c.shot('hand-2-block.png');
}
{
  const w = await bring('Two events are'), had = await c.js('page.view.state.doc.childCount');
  await c.draw(c.line(300, w.y1 - 1, 340, w.y1), 80);   // brings the pens
  const strokes = () => c.js('layer.areas.reduce((n, a) => n + a.strokes.length, 0)'), drawn = await strokes();
  // Resting the pen between two paragraphs shows a line there. Moved sideways from there, it writes.
  await c.pen('mousePressed', 400, w.y0 - 4); await sleep(600);
  t.ok('held still between two paragraphs, the pen shows a line there', await c.js(`!!document.querySelector('.room-line')`));
  for (let i = 1; i <= 20; i++) { await c.pen('mouseMoved', 400 + i * 5, w.y0 - 4); await sleep(8); }
  await c.pen('mouseReleased', 500, w.y0 - 4); await sleep(80);
  t.ok('moved sideways, the line goes and the pen writes', !await c.js(`!!document.querySelector('.room-line')`) && await strokes() === drawn + 1 && await c.js('page.view.state.doc.childCount') === had);
  await undo();
  // Pulled down from there, it makes room.
  await c.pen('mousePressed', 400, w.y0 - 4); await sleep(600);
  for (let i = 1; i <= 26; i++) { await c.pen('mouseMoved', 400, w.y0 - 4 + i * 4); await sleep(8); }
  await c.pen('mouseReleased', 400, w.y0 + 100); await sleep(80);
  const now = await words('Two events are'), room = await c.js(`layer.areas.find(a => a.kind === 'block' && !a.strokes.length)?.h`);
  t.ok('pulled down, it makes room, and writes nothing', await c.js('page.view.state.doc.childCount') === had + 1 && await strokes() === drawn && !await c.js(`!!document.querySelector('.room-line')`));
  const top = await c.js(`(() => { let top; page.view.state.doc.forEach((n, p) => { if (n.textContent.startsWith('Two events are')) top = page.view.nodeDOM(p).getBoundingClientRect().top; }); return top; })()`);
  t.ok('the text moves down to where the pen let go', near(top, w.y0 + 100, 3) && near(now.y0 - w.y0, room, 2), JSON.stringify([top, w.y0 + 100, room, now.y0 - w.y0]));
  await c.draw(c.line(300, w.y0 + 40, 420, w.y0 + 70), 100); await sleep(40);
  t.ok('and the pen writes in that room', (await areas()).filter(a => a.kind === 'block').length === 2);
  // Erasing
  await c.click('Eraser');
  await c.draw(c.line(350, w.y0 + 20, 370, w.y0 + 90), 150); await sleep(60);
  t.ok('the eraser takes ink from a block', (await areas()).filter(a => a.kind === 'block' && a.n === 0).length === 1, JSON.stringify(await areas()));
  const m = await bring('something else'), marks = (await boxes('jot')).length;
  await c.draw(c.line((m.x0 + m.x1) / 2, m.y1 - 12, (m.x0 + m.x1) / 2, m.y1 + 6), 120); await sleep(60);
  t.ok('and from the text', (await boxes('jot')).length === marks - 1);
  const at = await c.js(`document.querySelector('.text-scroll').scrollTop`);
  await undo(); t.ok('undo brings erased ink back', (await boxes('jot')).length === marks);
  t.ok('without scrolling away', await c.js(`document.querySelector('.text-scroll').scrollTop`) === at);
  await c.click('Highlighter');
  await c.draw(c.line(m.x0, (m.y0 + m.y1) / 2, m.x1, (m.y0 + m.y1) / 2), 150); await sleep(60);
  const seen = (await c.send('Page.captureScreenshot', { clip: { x: m.x0, y: m.y0, width: m.x1 - m.x0, height: m.y1 - m.y0, scale: 1 } })).result.data;
  const mix = await c.js(`(async () => { const i = await createImageBitmap(await (await fetch('data:image/png;base64,${seen}')).blob()), k = new OffscreenCanvas(i.width, i.height).getContext('2d'); k.drawImage(i, 0, 0); const d = k.getImageData(0, 0, i.width, i.height).data; let dark = 0, yellow = 0; for (let p = 0; p < d.length; p += 4) { if (d[p] < 110 && p / 4 / i.width < i.height * .7) dark++; if (d[p] > 230 && d[p + 2] < 150) yellow++; } return [dark, yellow, d.length / 4]; })()`);
  t.ok('highlighter tints the words and leaves them readable', mix[0] > mix[2] * 0.03 && mix[1] > mix[2] * 0.3, JSON.stringify(mix));
  await c.shot('hand-3-highlight.png');
  await c.click('Ballpoint');
  // Saved and there again after closing
  const all = JSON.stringify((await areas()).map(a => [a.kind, a.n])), text = await doc();
  await sleep(700); await c.js('location.reload()'); await sleep(500); await c.until('window.layer?.view && window.page', 'the page again'); await sleep(250);
  t.ok('everything is there after opening it again', JSON.stringify((await areas()).map(a => [a.kind, a.n])) === all && await doc() === text, `${all} ${JSON.stringify((await areas()).map(a => [a.kind, a.n]))}`);
}

/* ---------- beside ---------- */
await start('beside');
{
  const w = await bring("Bayes' theorem"), lane = await c.js(`(() => { const r = document.querySelector('.lane').getBoundingClientRect(); return { x: r.left, w: r.width }; })()`);
  for (let i = 0; i < 4; i++) { await c.draw(u => [lane.x + 60 + 180 * u, w.y0 + 14 + i * 44 + 8 * Math.sin(u * 30)], 110); await sleep(30); }
  let a = (await areas()).filter(x => x.kind === 'side'), [b] = await boxes('side');
  t.ok('writing beside the text is one note', a.length === 1 && a[0].n === 4 && near(b.x0, lane.x + 59, 3), JSON.stringify([a, b]));
  const gap = b.y0 - w.y0, p = await words('Two events are');
  await typeAt(p.pos, 'More text that makes this paragraph longer than it was, so that it needs another line. '.repeat(2)); await sleep(60);
  const now = await words("Bayes' theorem"); [b] = await boxes('side');
  t.ok('it moves with the part it is next to', now.y0 > w.y0 + 20 && near(b.y0 - now.y0, gap), JSON.stringify([w.y0, now.y0, b.y0, gap]));
  await bring("Bayes' theorem"); await c.shot('hand-4-beside.png');
  const wide = (await boxes('side'))[0], share = (wide.x1 - wide.x0) / lane.w;
  await c.send('Emulation.setDeviceMetricsOverride', { width: 820, height: 1180, deviceScaleFactor: 2, mobile: false }); await sleep(350);
  const upright = (await boxes('side'))[0], lane2 = await c.js(`document.querySelector('.lane').getBoundingClientRect().width`);
  t.ok('upright, the paper and the note get smaller together', near((upright.x1 - upright.x0) / lane2, share, 0.01) && upright.x1 < 820, JSON.stringify([share, upright, lane2]));
  await bring("Bayes' theorem"); await c.shot('hand-5-beside-upright.png');
  await c.send('Emulation.setDeviceMetricsOverride', { width: 1180, height: 820, deviceScaleFactor: 2, mobile: false }); await sleep(300);
}

/* ---------- pop-up ---------- */
await start('popup');
{
  const y = await bottom();
  await c.draw(c.line(420, y + 60, 540, y + 90), 120); await sleep(80);
  t.ok('the pen on empty space opens a pad under it', await c.js(`!!document.querySelector('.pad')`));
  let [b] = await boxes('pad');
  t.ok('the first stroke stays where it was written', b && near(b.x0, 419, 3) && near(b.y0, y + 59, 3), JSON.stringify([b, y]));
  for (let i = 0; i < 3; i++) await c.draw(u => [430 + 260 * u, y + 110 + i * 40 + 14 * Math.sin(u * 20)], 120);
  await sleep(50);
  t.ok('more strokes go on the pad', (await areas()).find(a => a.kind === 'pad')?.n === 4, JSON.stringify(await areas()));
  await sleep(200); await c.shot('hand-6-pad.png');
  await c.click('Put away'); await sleep(400);
  const [s] = (await areas()).filter(a => a.kind === 'small');
  t.ok('putting it away leaves a small picture', !await c.js(`!!document.querySelector('.pad')`) && s?.n === 4 && s.k < 0.5, JSON.stringify(s));
  await c.shot('hand-7-small.png');
  const at = await c.center('.ink-block.small');
  await c.touchAt('touchStart', at); await c.touchAt('touchEnd'); await sleep(250);
  t.ok('tapping the picture opens it again', (await areas()).find(a => a.kind === 'pad')?.n === 4);
  await c.click('Full size in text'); await sleep(250);
  t.ok('it can be put in the text at full size', (await areas()).some(a => a.kind === 'block' && a.n === 4) && !(await areas()).some(a => a.kind === 'small'));
  await undo(); t.ok('and undone', (await areas()).some(a => a.kind === 'small'));
  await c.click('New sketch'); await sleep(200);
  const n = (await areas()).filter(a => a.kind === 'small').length, paper = await c.center('.pad-paper');
  t.ok('a new pad adds nothing until something is written', n === 1);
  await c.draw(c.line(paper[0] - 50, paper[1], paper[0] + 50, paper[1] + 20), 100); await sleep(80);
  t.ok('its first stroke puts it on the page', (await areas()).filter(a => a.kind === 'small').length === 2 && (await areas()).find(a => a.kind === 'pad')?.n === 1, JSON.stringify(await areas()));
  await c.click('Delete this sketch'); await sleep(100);
  t.ok('a sketch can be deleted', (await areas()).filter(a => a.kind === 'small').length === 1);
}

/* ---------- changing the way of writing ---------- */
const openPage = async name => { await c.js(`window.page = window.layer = null; [...document.querySelectorAll('.tree a')].find(a => a.textContent === ${JSON.stringify(name)}).click()`); await c.until('window.layer?.view && window.page', name); await sleep(250); };
const style = async name => { await c.click('Page actions'); await c.click('Handwriting style…'); await sleep(80); await c.click(name); await sleep(80); await c.click('Done'); await sleep(150); };
await openPage('Notes beside');
{
  const before = (await boxes('side'))[0], text = await doc();
  await style('In the page');
  const [now] = await boxes('side');
  t.ok('notes beside the text stay where they are after choosing another way', await c.js(`layer.mode === 'page' && !!document.querySelector('.lane').offsetParent`) && near(now.x0, before.x0) && near(now.y1 - now.y0, before.y1 - before.y0) && await doc() === text, JSON.stringify([before, now]));
  const y = await bottom(); await c.draw(c.line(300, y + 40, 420, y + 60), 120); await sleep(80);
  t.ok('and the new way works', (await areas()).some(a => a.kind === 'block'), JSON.stringify(await areas()));
  await openPage('Notes popup'); await style('Beside it');
  const lane = await c.js(`(() => { const r = document.querySelector('.lane').getBoundingClientRect(); return r.width ? r.left : 0; })()`);
  await c.draw(c.line(lane + 60, 300, lane + 160, 330), 120); await sleep(80);
  t.ok('the paper can be added to a page later', lane > 0 && (await areas()).some(a => a.kind === 'side') && (await areas()).some(a => a.kind === 'small'), JSON.stringify(await areas()));
  // A copied sketch is one of its own
  const at = await c.js(`(() => { let p; page.view.state.doc.descendants((n, q) => { if (n.type.name === 'ink') p = q; return !n.isTextblock; }); page.view.dispatch(page.view.state.tr.insert(p, page.view.state.doc.nodeAt(p))); const ids = []; page.view.state.doc.descendants(n => { if (n.type.name === 'ink') ids.push(n.attrs.id); return !n.isTextblock; }); return ids; })()`);
  t.ok('a copy of a sketch opens on its own', at.length === 2 && at[0] !== at[1], JSON.stringify(at));
  await undo(); t.ok('undo takes the copy away', (await areas()).filter(a => a.kind === 'small').length === 1);
}
/* ---------- the name, and typing after writing ---------- */
{
  await c.js(`document.querySelector('.text-scroll').scrollTop = 0`); await sleep(450);   // right after the pen, a touch is a resting hand
  const title = await c.center('.text-title');
  t.ok('the pen leaves the name alone', await c.js(`document.querySelector('.text-title').readOnly`));
  await c.touchAt('touchStart', title); await c.touchAt('touchEnd'); await sleep(120);
  t.ok('a finger can type in it', await c.js(`document.activeElement.className === 'text-title' && !document.activeElement.readOnly && !document.querySelector('.pen-bar')`));
  await c.click('Write by hand'); await sleep(80); t.ok('a button brings the pens without a pen', await c.js(`!!document.querySelector('.pen-bar') && layer.mouse`));
  const b = await words('The probability'); await c.draw(c.line(b.x0, b.y1, b.x1, b.y1), 120, { pointer: c.mouse }); await sleep(60);
  t.ok('the mouse writes then', (await areas()).some(a => a.kind === 'jot'), JSON.stringify(await areas()));
  await c.click('Write by hand'); await sleep(80); t.ok('and stops when they are put away', await c.js(`!document.querySelector('.pen-bar') && !layer.mouse`));
}
/* ---------- covers, export and backup ---------- */
{
  await openPage('Notes page'); const all = async () => JSON.stringify([(await areas()).map(a => [a.kind, a.n, a.h]), await doc()]), was = await all();
  await c.js(`HTMLAnchorElement.prototype.realClick = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () { if (!this.download) return this.realClick(); window.saved = this.href; window.savedName = this.download; }; 0`);
  await c.click('Page actions'); await c.click('Export as Markdown'); await c.until(`[...document.querySelectorAll('dialog button')].some(b => b.textContent.startsWith('Save (') && !b.disabled)`, 'the file');
  t.ok('export says what a .md file cannot hold', await c.js(`document.querySelector('dialog[open]').textContent.includes("can't hold them")`)); await c.shot('hand-8-export.png');
  await c.js(`[...document.querySelectorAll('dialog button')].find(b => b.textContent.startsWith('Save (')).click()`); await sleep(120);
  const zip = Buffer.from(await c.js(`(async () => { const b = new Uint8Array(await (await fetch(window.saved)).arrayBuffer()); let s = ''; for (const x of b) s += String.fromCharCode(x); return btoa(s); })()`), 'base64'), files = unzipSync(zip), names = Object.keys(files).sort();
  t.ok('handwriting is exported as pictures', names.join() === 'Notes page.md,images/Handwriting.png' && strFromU8(files['Notes page.md']).includes('![Handwriting](images/Handwriting.png)'), names.join());
  writeFileSync(join(process.env.SHOTS ?? tmpdir(), 'hand-export.png'), files['images/Handwriting.png']);
  await c.js(`document.querySelector('dialog[open]')?.close(); location.hash = '#/'`); await sleep(400);
  t.ok('covers show the handwriting', await c.js(`document.querySelectorAll('.text-cover canvas').length`) >= 2, await c.js(`document.querySelectorAll('.text-cover canvas').length`)); await c.shot('hand-9-covers.png');
  await c.click('Settings and backup'); await c.click('Make a backup'); await c.until(`[...document.querySelectorAll('button')].some(b => b.textContent.startsWith('Save the file'))`, 'the backup');
  await c.js(`[...document.querySelectorAll('button')].find(b => b.textContent.startsWith('Save the file')).click()`); await sleep(100); await c.click('Done');
  for (;;) { const label = await c.js(`document.querySelector('.tree > li .more')?.getAttribute('aria-label') ?? ''`); if (!label) break; await c.click(label); await c.click('Move to trash'); await sleep(60); }
  await c.click('Trash'); await c.click('Empty trash'); await sleep(80); await c.click('Delete forever'); await sleep(400);
  await c.click('Settings and backup'); await c.js(`(async () => { const b = await (await fetch(window.saved)).blob(), d = new DataTransfer(); d.items.add(new File([b], 'x.zip')); const i = document.querySelector('input[type=file]'); i.files = d.files; i.dispatchEvent(new Event('change', { bubbles: true })); })()`); await sleep(900);
  await c.click('Done').catch(() => {});
  await openPage('Notes page'); t.ok('a backup brings back everything written on a page', await all() === was, `${await all()} ${was}`);
}
const failed = t.done(c.errors); await c.close(); process.exit(failed ? 1 : 0);
