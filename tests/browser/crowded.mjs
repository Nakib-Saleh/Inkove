// Writing, scrolling and zooming on a page with 1,500 strokes, with the processor slowed down.
import { checks, open, sleep } from './chrome.mjs';
const c = await open(process.argv[2]), t = checks('crowded');
const still = () => c.until('!surface.motion && !surface.job && !surface.detailDue && surface.view.s === surface.S', 'everything to settle', 8000);
await c.click('Start a notebook');
await c.until('window.surface && doc.ink(doc.pages[0].id)', 'the notebook to open'); await still();

await c.draw(c.line(500, 300, 700, 340), 120); await still();
// A crowded page: 1,500 strokes
await c.js(`(async () => {
  const id = doc.pages[0].id, Ink = doc.ink(id)[0].constructor, add = [];
  for (let n = 0; n < 1500; n++) {
    let x = 20 + Math.random() * 740, y = 20 + Math.random() * 1070, a = Math.random() * 6; const pts = [];
    for (let i = 0; i < 45; i++) { a += (Math.random() - .4) * .7; x += Math.cos(a) * 1.1 + .25; y += Math.sin(a) * 1.1; pts.push(x, y, 1.2); }
    add.push(new Ink({ id: crypto.randomUUID(), page: id, order: doc.nextOrder(), pen: n % 40 ? 'ball' : 'marker', color: n % 40 ? '#1f3a8a' : '#ffe66b', size: 1.3, pts: Float32Array.from(pts) }));
  }
  doc.change([], add); })()`);
await still(); await c.js('surface.view.ty = 18; surface.apply()'); await still();
await c.send('Emulation.setCPUThrottlingRate', { rate: 4 });   // closer to an iPad than a laptop is
await c.js(`import('data:text/javascript,').then(() => { const t = []; window.frameTimes = t; let p = 0; requestAnimationFrame(function f(n) { if (p) t.push(n - p); p = n; if (window.frameTimes === t) requestAnimationFrame(f); }); })`);
const spread = async () => { const l = (await c.js('window.frameTimes.splice(0)')).sort((x, y) => x - y); return { text: `${l.length} frames, typical ${l[l.length >> 1]?.toFixed(1)} ms, worst 5% ${l[Math.floor(l.length * .95)]?.toFixed(1)} ms`, bad: l[Math.floor(l.length * .95)] }; };
const smooth = (what, limit, r) => { console.log(`  ${what}: ${r.text}`); t.ok(`${what} is smooth on a slow processor`, r.bad < limit, r.text); };
// Other programs on the computer can only make it look slower, so the best of three strokes counts.
const strokes = [];
for (let n = 0; n < 3; n++) { await spread(); await c.draw(u => [420 + 300 * u, 300 + n * 60 + 40 * Math.sin(u * 8)], 900); strokes.push(await spread()); await sleep(250); }
smooth('writing on a crowded page', 17, strokes.sort((a, b) => a.bad - b.bad)[0]); await spread();
// The brush and the pencil have more to work out. Shading makes the widest and longest lines.
const shading = (type, x, y) => c.mouse(type, Math.round(x), Math.round(y), { pointerType: 'pen', force: .12, tiltX: 65 });
for (const [name, f, pointer] of [['Brush pen', n => u => [420 + 300 * u, 300 + n * 60 + 40 * Math.sin(u * 8)]], ['Pencil', n => u => [420 + 300 * u, 300 + n * 60 + 40 * Math.sin(u * 8)]], ['Pencil', () => u => [480 + 200 * u, 480 + 70 * Math.sin(u * 60)], shading]]) {
  await c.click('More tools'); await c.click(name); await still();
  const times = [];
  for (let n = 0; n < 3; n++) { await spread(); await c.draw(f(n), pointer ? 1800 : 900, pointer ? { pointer } : {}); times.push(await spread()); await sleep(250); }
  smooth(pointer ? 'shading on a crowded page' : `writing with the ${name.toLowerCase()} on a crowded page`, 17, times.sort((a, b) => a.bad - b.bad)[0]); await spread();
}
// Erasing: the page changes and is drawn again once for each movement of the pen, however many samples it brings.
await c.js(`window.inkCalls = 0; doc.onInk.add(() => { inkCalls++; }); window.penMoves = 0; addEventListener('pointermove', e => { if (e.pointerType === 'pen') penMoves++; }, true)`);
for (const [kind, label, y0] of [['parts', 'Only what you touch', 200], ['whole strokes', 'Whole strokes', 450]]) {
  await c.js('Promise.resolve()'); await c.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  await c.click('Eraser'); if (!await c.js(`!!document.querySelector('.popover')`)) await c.click('Eraser'); await c.click(label); await c.key('Escape'); await still();
  await c.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  const times = [], counts = [];
  for (let n = 0; n < 3; n++) { await spread(); await c.js('inkCalls = 0; penMoves = 0'); await c.draw(u => [440 + 420 * u, y0 + n * 70 + 20 * Math.sin(u * 30)], 900); times.push(await spread()); counts.push(await c.js('[inkCalls, penMoves]')); await sleep(250); }
  console.log(`  erasing ${kind}: page drawn again, pen movements ${JSON.stringify(counts)}`);
  t.ok(`erasing ${kind} takes something`, counts.every(([i]) => i > 3), JSON.stringify(counts));
  t.ok(`erasing ${kind} draws the page once for each movement of the pen, not for every sample`, counts.every(([i, m]) => i <= m + 1), JSON.stringify(counts));
  smooth(`erasing ${kind} on a crowded page`, 17, times.sort((a, b) => a.bad - b.bad)[0]); await spread();
}
await c.fingers([c.line(600, 700, 600, 200)], 500, { steps: 60 }); smooth('scrolling a crowded page', 17, await spread());
await still(); await spread();
await c.fingers([c.line(500, 400, 380, 400), c.line(600, 400, 720, 400)], 400, { steps: 50 }); smooth('zooming a crowded page', 17, await spread());
const t0 = Date.now(); await still(); console.log('  sharp again after zooming in', Date.now() - t0, 'ms'); await c.shot('5-crowded.png');
await c.key('0', 2); await sleep(400); await still();

// A typed page with ten windows onto pages with 300 strokes each. Writing in one is as quick as writing on the page itself.
await c.js('Promise.resolve()'); await c.send('Emulation.setCPUThrottlingRate', { rate: 1 });
const ids = await c.js(`(async () => {
  const Ink = doc.ink(doc.pages[0].id)[0].constructor, out = [];
  for (let k = 0; k < 10; k++) {
    const page = doc.addPage(), add = [];
    for (let n = 0; n < 300; n++) {
      let x = 20 + Math.random() * 740, y = 20 + Math.random() * 1070, a = Math.random() * 6; const pts = [];
      for (let i = 0; i < 45; i++) { a += (Math.random() - .4) * .7; x += Math.cos(a) * 1.1 + .25; y += Math.sin(a) * 1.1; pts.push(x, y, 1.2); }
      add.push(new Ink({ id: crypto.randomUUID(), page: page.id, order: doc.nextOrder(), pen: 'ball', color: '#1f3a8a', size: 1.3, pts: Float32Array.from(pts) }));
    }
    doc.change([], add); out.push('window:' + doc.id + ':' + page.id + '::');
  }
  return out; })()`);
await sleep(600); await c.click('New page'); await c.until('window.page && window.layer?.view', 'a typed page'); await sleep(200); const typed = await c.js('page.id');
await c.js(`(() => { const s = page.view.state, n = s.schema.nodes; let tr = s.tr; tr.replaceWith(0, s.doc.content.size, [...Array.from({ length: 6 }, (_, i) => n.paragraph.create(null, s.schema.text('A line of text ' + i))), ...${JSON.stringify(ids)}.flatMap((id, i) => [n.page.create({ id }), n.paragraph.create(null, s.schema.text('Below window ' + i))])]); page.view.dispatch(tr); })()`);
await sleep(1200); await c.js(`location.hash = '#/'`); await sleep(500);
const near = `window.page?.id === '${typed}' && document.querySelectorAll('.window').length === 10 && layer.areas.some(a => a.win) && layer.areas.filter(a => a.win).every(a => a.win.tiles.every(t => !t.near || (t.canvas && !t.stale)))`;
await c.send('Emulation.setCPUThrottlingRate', { rate: 4 }); const t1 = Date.now(); await c.js(`location.hash = '#/page/${typed}'`); await c.until(near, 'the windows that are in sight', 15000).catch(async e => { await c.shot('5-ten-failed.png'); console.log(await c.js(`JSON.stringify([window.page?.id, '${typed}', document.querySelectorAll('.window').length, layer.areas.filter(a => a.win).map(a => a.win.tiles.map(t => [t.near, !!t.canvas, t.stale]))])`)); throw e; });
const took = Date.now() - t1, held = await c.js(`document.querySelectorAll('.window canvas').length`); console.log(`  a page with ten windows opened in ${took} ms, with ${held} tiles drawn`);
t.ok('a page with ten windows opens quickly, and draws only what is near', took < 2500 && held <= 10, `${took} ms, ${held} tiles`);
await c.js('layer.penIn()'); await sleep(300); await c.js('window.frameTimes = null'); await c.js(`(() => { const t = []; window.frameTimes = t; let p = 0; requestAnimationFrame(function f(n) { if (p) t.push(n - p); p = n; if (window.frameTimes === t) requestAnimationFrame(f); }); })()`);
if (await c.js(`${c.byLabel('Ballpoint')}?.getAttribute('aria-pressed') !== 'true'`)) await c.click('Ballpoint');
const top = await c.js(`document.querySelector('.window-paper').getBoundingClientRect().top`), left = await c.js(`document.querySelector('.window-paper').getBoundingClientRect().left`), had = await c.js(`layer.areas.find(a => a.win).win.strokes.length`);
const best = async y => { const l = []; for (let n = 0; n < 4; n++) { await sleep(300); await spread(); await c.draw(u => [left + 60 + 300 * u, y + n * 12 + 14 * Math.sin(u * 8)], 900); await sleep(60); l.push(await spread()); } return l.sort((a, b) => a.bad - b.bad)[0]; };
const onText = await best(top - 130), inWindow = await best(top + 120);
smooth('writing on a page with ten windows', 17, onText); smooth('writing in one of the ten windows', 17, inWindow);
t.ok('writing in a window is as quick as on the page', inWindow.bad < onText.bad + 5, `${inWindow.text} / ${onText.text}`);
t.ok('and all of it is in the notebook', await c.js(`layer.areas.find(a => a.win).win.strokes.length`) === had + 4, `${had} ${await c.js(`layer.areas.find(a => a.win).win.strokes.length`)}`);
await spread(); await c.fingers([c.line(left + 300, 700, left + 300, 150)], 500, { steps: 60 }); await sleep(200); smooth('scrolling a page with ten windows', 20, await spread());
await c.js(`document.querySelector('.text-scroll').scrollTop = 1e6`); await sleep(1200); const later = await c.js(`document.querySelectorAll('.window canvas').length`); t.ok('windows that are far away are let go', later <= 10, later); await c.shot('5-ten-windows.png');

const failed = t.done(c.errors); await c.close(); process.exit(failed ? 1 : 0);
