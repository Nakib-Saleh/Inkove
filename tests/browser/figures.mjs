// Text, a figure, more text, and then a figure beside the new text: each stays with its own part.
import { checks, open, sleep } from './chrome.mjs';
const url = process.argv[2], c = await open(url), t = checks('figures');
process.on('uncaughtException', e => { console.log(e.stack); t.done(c.errors); process.exit(1); });
const NOTES = 'Some text at the start.\n\nThe last line of the first part.';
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


const total = async kind => (await areas()).filter(a => a.kind === kind).reduce((n, a) => n + a.n, 0);
/** A box with a cross in it, in five strokes. */
const figure = async (x, y, w, h) => { for (const l of [[x, y, x + w, y], [x + w, y + 2, x + w, y + h], [x + w, y + h, x, y + h], [x, y + h, x, y], [x + 6, y + 6, x + w - 6, y + h - 6]]) { await c.draw(c.line(...l), 70); await sleep(60); } };
const tap = async (x, y) => { await sleep(420); await c.touchAt('touchStart', [x, y]); await c.touchAt('touchEnd'); await sleep(150); };
const boxOf = async (kind, below) => { const l = (await boxes(kind)).filter(b => b.y1 > below); return l.length ? { x0: Math.min(...l.map(b => b.x0)), y0: Math.min(...l.map(b => b.y0)), x1: Math.max(...l.map(b => b.x1)), y1: Math.max(...l.map(b => b.y1)) } : null; };

for (const mode of ['page', 'beside', 'popup']) {
  await start(mode);
  const lane = await c.js(`(() => { const r = document.querySelector('.lane').getBoundingClientRect(); return r.width ? r.left : 0; })()`);
  // The first figure, under the text
  let y = await bottom();
  if (mode === 'popup') { await c.draw(c.line(320, y + 40, 420, y + 42), 70); await sleep(80); await figure(330, y + 70, 120, 80); await c.click('Full size in text'); await sleep(200); }
  else await figure(320, y + 24, 140, 110);
  t.ok(`${mode}: a figure under the text gets its own space`, (await areas()).some(a => a.kind === 'block' && a.n >= 5), JSON.stringify(await areas()));
  const old = await total('block');
  // Text after it
  const end = await c.js('page.view.dom.getBoundingClientRect().bottom'); await tap(400, end + 30);
  await c.type('New words after it'); await sleep(80);
  let w = await words('New words'); const first = await boxOf('block', 0);
  t.ok(`${mode}: the new text is under the figure`, w.y0 > first.y1, JSON.stringify([w, first]));
  await sleep(200);
  // A figure beside the new text, that starts above the line and ends under it
  const x = w.x1 + 170;
  await figure(x, w.y0 - 26, 110, 84);
  let now = await words('New words'); const second = await boxOf('jot', w.y0 - 30);
  t.ok(`${mode}: the new text does not jump`, near(now.y0, w.y0), `${w.y0} ${now.y0}`);
  t.ok(`${mode}: the new figure is not part of the old one`, await total('block') === old, `${old} ${JSON.stringify(await areas())}`);
  t.ok(`${mode}: all of it stays where it was drawn, as one figure`, second && near(second.x0, x, 3) && near(second.y0, w.y0 - 26, 3) && near(second.y1, w.y0 + 58, 3) && (await areas()).filter(a => a.kind === 'jot').length === 1, JSON.stringify([second, await areas()]));
  // Only strokes in the strip above the line, still beside the text
  await sleep(1600); await c.draw(c.line(x + 150, w.y0 - 22, x + 220, w.y0 - 12), 80); await sleep(60);
  now = await words('New words'); t.ok(`${mode}: a short stroke just above the line does not move it either`, near(now.y0, w.y0) && await total('block') === old, `${w.y0} ${now.y0}`);
  await c.shot(`fig-${mode}.png`);
  // Circling the new words from above
  await sleep(1600); await c.draw(u => [(w.x0 + 60) + 70 * Math.sin(u * 6.6), (w.y0 + w.y1) / 2 - 26 * Math.cos(u * 6.6)], 160); await sleep(60);
  now = await words('New words'); t.ok(`${mode}: neither does a circle around the words`, near(now.y0, w.y0) && await total('block') === old, `${w.y0} ${now.y0} ${JSON.stringify(await areas())}`);
  // More text above moves everything in the new part together
  await typeAt((await words('Some text')).pos, 'Longer. '.repeat(24)); await sleep(80);
  now = await words('New words'); const moved = await boxOf('jot', now.y0 - 40);
  t.ok(`${mode}: the new figure moves with the new text`, now.y0 > w.y0 + 10 && near(moved.y0 - now.y0, -26, 3), JSON.stringify([w.y0, now.y0, moved]));
  // The old figure can still be continued, and makes room
  const block = (await c.js(`(() => { const r = document.querySelector('.ink-block').getBoundingClientRect(); return { x: r.left, y: r.top, b: r.bottom }; })()`)), before = await words('New words');
  await sleep(1600); for (let i = 0; i < 2; i++) { await c.draw(u => [block.x + 6 + 200 * u, block.b - 36 + i * 40 + 5 * Math.sin(u * 30)], 100); await sleep(60); }
  now = await words('New words'); t.ok(`${mode}: writing on under the old figure makes room`, await total('block') === old + 2 && now.y0 > before.y0 + 30, JSON.stringify([before.y0, now.y0, await areas()]));
  if (lane) {
    // Beside: a new note right under an older one belongs to the new line
    const a = await words('The last line'); await sleep(200); await figure(lane + 60, a.y0, 90, 60);
    await typeAt((await words('New words')).pos, 'A'); const b = await words('ANew words'), upper = (await boxes('side'))[0]; await sleep(420);
    await figure(lane + 60, upper.y1 + 26, 90, 60); await sleep(60);
    t.ok('beside: a note under an older one is a new note', (await areas()).filter(k => k.kind === 'side').length === 2, JSON.stringify([await areas(), b.y0]));
  }
}
const failed = t.done(c.errors); await c.close(); process.exit(failed ? 1 : 0);
