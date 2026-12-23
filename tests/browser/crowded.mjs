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
await c.fingers([c.line(600, 700, 600, 200)], 500, { steps: 60 }); smooth('scrolling a crowded page', 17, await spread());
await still(); await spread();
await c.fingers([c.line(500, 400, 380, 400), c.line(600, 400, 720, 400)], 400, { steps: 50 }); smooth('zooming a crowded page', 17, await spread());
const t0 = Date.now(); await still(); console.log('  sharp again after zooming in', Date.now() - t0, 'ms'); await c.shot('5-crowded.png');
await c.key('0', 2); await sleep(400); await still();

const failed = t.done(c.errors); await c.close(); process.exit(failed ? 1 : 0);
