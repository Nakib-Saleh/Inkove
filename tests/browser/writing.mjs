// Writing, erasing, undo, lasso and straight lines.
import { checks, open, sleep } from './chrome.mjs';
const c = await open(process.argv[2]), t = checks('writing');
const inks = () => c.js('doc.ink(doc.pages[0].id).length');
// Counts canvas pixels that are not paper, and compares the canvas with a clean repaint of the page.
const compare = () => c.js(`(() => {
  const v = surface.views[0], a = v.canvas, x = a.getContext('2d').getImageData(0, 0, a.width, a.height).data;
  surface.repaint(v, null); const y = a.getContext('2d').getImageData(0, 0, a.width, a.height).data;
  let off = 0; for (let i = 0; i < x.length; i += 4) if (Math.abs(x[i] - y[i]) + Math.abs(x[i+1] - y[i+1]) + Math.abs(x[i+2] - y[i+2]) > 24) off++;
  return off; })()`);
const wetPixels = () => c.js(`(() => { const w = surface.wet, d = w.getContext('2d').getImageData(0, 0, w.width, w.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i]) n++; return n; })()`);
const settled = () => c.until('surface.views[0].canvas && surface.views[0].drawn === surface.views[0].version && !surface.job', 'the page to be drawn');

await c.click('Start a notebook');
await c.until('window.surface && doc.ink(doc.pages[0].id)', 'the notebook to open');
await settled();
const wave = (x, y, w = 200, a = 18, n = 9) => u => [x + w * u, y + a * Math.sin(u * n)];

await c.draw(wave(400, 200), 300); await c.draw(wave(400, 260), 300);
await c.click('Fountain pen'); await c.draw(wave(650, 200, 220), 340);
await c.click('Highlighter'); await c.draw(c.line(390, 260, 620, 262), 200);
await sleep(100);
t.ok('four strokes are on the page', await inks() === 4, await inks());
t.ok('the layer being written on is empty afterwards', await wetPixels() === 0, await wetPixels());
t.ok('ink drawn live matches a clean repaint', await compare() < 40, await compare());
t.ok('all points of a stroke are kept', await c.js('Math.min(...doc.ink(doc.pages[0].id).map(i => i.rec.pts.length / 3)) > 20'));
const where = await c.js(`(() => { const i = doc.ink(doc.pages[0].id)[0], v = surface.views[0]; return surface.view.tx + v.x + i.rec.pts[0] * surface.S + surface.left; })()`);
t.ok('ink lands exactly where the pen touched', Math.abs(where - 400) < 0.6, where);
await c.shot('1-writing.png');

await c.click('Undo'); t.ok('undo removes the last stroke', await inks() === 3);
await c.click('Redo'); t.ok('redo brings it back', await inks() === 4);
await c.key('z', 2); t.ok('Ctrl+Z works', await inks() === 3); await c.key('y', 2);
t.ok('undo and redo leave a clean page', await compare() < 40);

// A line held at the end becomes straight; a curve does not.
await c.click('Ballpoint');
await c.draw(u => [420 + 300 * u, 400 + 5 * Math.sin(u * 6) + 3 * u], 300, { hold: 600 });
t.ok('holding straightens a line', await c.js('doc.ink(doc.pages[0].id).at(-1).rec.pts.length') === 6);
await c.draw(u => [560 + 60 * Math.cos(u * 5), 500 + 60 * Math.sin(u * 5)], 400, { hold: 600 });
t.ok('holding leaves a curve alone', await c.js('doc.ink(doc.pages[0].id).at(-1).rec.pts.length') > 60);

// Whole-stroke eraser
let before = await inks();
await c.click('Eraser'); await c.draw(c.line(500, 165, 500, 205), 120);
t.ok('the eraser removes a whole stroke', await inks() === before - 1, `${before} to ${await inks()}`);
await c.key('z', 2); t.ok('erasing can be undone', await inks() === before);
// Partial eraser
await c.click('Eraser'); await c.click('Only what you touch'); await c.key('Escape');
await c.draw(c.line(500, 165, 500, 205), 120);
t.ok('the partial eraser splits a stroke in two', await inks() === before + 1, `${before} to ${await inks()}`);
t.ok('erasing leaves a clean page', await compare() < 40, await compare());
await c.key('z', 2); t.ok('partial erasing can be undone', await inks() === before);

// Lasso: select the first wave, move it, recolour it, copy it, delete it
await c.click('Select with lasso');
const first = await c.js('doc.ink(doc.pages[0].id)[0].box');
const loop = u => [500 + 125 * Math.cos(u * 6.28), 200 + 34 * Math.sin(u * 6.28)];
await c.draw(loop, 300);
t.ok('the lasso selects one stroke', await c.js('surface.selected?.inks.length') === 1, await c.js('surface.selected?.inks.length'));
await c.shot('2-lasso.png');
await c.draw(c.line(500, 200, 540, 330), 160); await sleep(60);
const second = await c.js('surface.selected.inks[0].box'), S = await c.js('surface.S');
t.ok('dragging moves it with the pen', Math.abs((second.x0 - first.x0) * S - 40) < 1 && Math.abs((second.y0 - first.y0) * S - 130) < 1, JSON.stringify([(second.x0 - first.x0) * S, (second.y0 - first.y0) * S]));
t.ok('moving leaves a clean page', await compare() < 40, await compare());
const grip = await c.js('(() => { const r = surface.selectionRect(); return [r.x + r.w + surface.left, r.y + r.h + surface.topEdge]; })()');
await c.draw(c.line(grip[0], grip[1], grip[0] + 100, grip[1] + 40), 160); await sleep(60);
t.ok('the corner resizes it', await c.js(`surface.selected.inks[0].box.x1 - surface.selected.inks[0].box.x0 > ${(second.x1 - second.x0) * 1.2}`));
await c.click('Colour'); await c.click('Colour #d92d20');
t.ok('recolouring works', await c.js('surface.selected.inks[0].rec.color') === '#d92d20');
before = await inks();
await c.click('Duplicate'); t.ok('duplicating adds a copy', await inks() === before + 1);
await c.click('Copy'); await c.click('Delete'); t.ok('deleting removes it', await inks() === before);
await c.click('Paste'); t.ok('pasting brings it back, selected', await inks() === before + 1 && await c.js('surface.selected.inks.length') === 1);
await c.click('Undo'); t.ok('undoing a paste clears the selection', await c.js('surface.selected') === null);
t.ok('the page is clean at the end', await compare() < 40, await compare());

// Everything must still be there after a restart.
const saved = await c.js('doc.ink(doc.pages[0].id).map(i => i.rec.id).join()');
await c.js('location.reload()'); await sleep(300);
await c.until('window.surface && doc.ink(doc.pages[0].id)', 'the notebook to reopen');
t.ok('everything is there after reopening', await c.js('doc.ink(doc.pages[0].id).map(i => i.rec.id).join()') === saved);
await settled(); await c.shot('3-reopened.png');
const failed = t.done(c.errors); await c.close(); process.exit(failed ? 1 : 0);
