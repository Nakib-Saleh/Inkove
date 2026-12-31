// Fast zooming on a whiteboard: all of it is drawn once in a frame and on one canvas as big as the screen, ink and typed text stay together, and nothing moves when it gets sharp.
import { checks, open, sleep } from './chrome.mjs';
const c = await open(process.argv[2]), t = checks('board-zoom');
process.on('uncaughtException', async e => { console.log(e.stack); t.done(c.errors); await c.shot('board-zoom-error.png'); process.exit(1); });
const still = () => c.until('surface.isReady && !surface.motion && !surface.work && surface.view.s === surface.S && surface.covered() && !surface.farDue && !surface.raf', 'everything to settle', 9000);
const scale = () => c.js('surface.view.s'), out = [c.line(200, 420, 540, 420), c.line(1000, 420, 660, 420)], into = [c.line(540, 420, 200, 420), c.line(660, 420, 1000, 420)];
const area = async (x, y, width, height) => (await c.send('Page.captureScreenshot', { clip: { x, y, width, height, scale: 1 } })).result.data;
/** The share of points that are clearly different in two pictures. */
const differ = (a, b) => c.js(`(async () => { const [x, y] = await Promise.all([${JSON.stringify(a)}, ${JSON.stringify(b)}].map(async s => { const i = await createImageBitmap(await (await fetch('data:image/png;base64,' + s)).blob()), k = new OffscreenCanvas(i.width, i.height).getContext('2d'); k.drawImage(i, 0, 0); return k.getImageData(0, 0, i.width, i.height).data; })); let far = 0; for (let i = 0; i < x.length; i += 4) if (Math.abs(x[i] - y[i]) + Math.abs(x[i + 1] - y[i + 1]) + Math.abs(x[i + 2] - y[i + 2]) > 90) far++; return Math.round(far / x.length * 4e5) / 1e5; })()`);

await c.click('New whiteboard'); await c.until('window.surface && surface.isReady', 'the board to open'); await still();
await c.key('t'); await c.mouse('mousePressed', 420, 250); await c.mouse('mouseReleased', 420, 250); await c.until(`document.querySelector('.text-box.now')`, 'a text box');
await c.type('Heat and work'); await sleep(500); await c.key('Escape'); await sleep(200);
for (let r = 0; r < 4; r++) for (let k = 0; k < 3; k++) await c.draw(u => [400 + k * 130 + 110 * u, 330 + r * 60 + 12 * Math.sin(u * 20 + r)], 60);
await sleep(900); await still();
t.ok('there is typed text and ink', await c.js('doc.typed(doc.pages[0].id).length') === 1 && await c.js('doc.ink(doc.pages[0].id).length') === 12, await c.js('[doc.typed(doc.pages[0].id).length, doc.ink(doc.pages[0].id).length]'));

// What happens in every frame is written down.
await c.js(`(() => {
  const log = window.log = { drawn: 0, frames: 0, told: 0, off: 0, wide: 0, loose: 0, worst: [], scales: [], bare: 0 }, { compose, tell } = surface, [box] = doc.typed(doc.pages[0].id), el = document.querySelector('.sheet .typing > *');
  const from = () => { const r = el.getBoundingClientRect(), d = surface.host.getBoundingClientRect(), { s, tx, ty } = surface.view; return [r.left - d.left - tx - box.box.x0 * s, r.top - d.top - ty - box.box.y0 * s, s]; };
  const [x, y, was] = from();   // the letters begin a bit inside of the box
  surface.compose = function (zooming) {
    compose.call(this, zooming); log.drawn++; log.scales.push(this.view.s);
    const [p, q, s] = from(); log.off = Math.max(log.off, Math.abs(p - x * s / was), Math.abs(q - y * s / was));
    const k = this.view.s / this.T; if (zooming && (k < 0.54 || k > 3.1)) log.loose++;
    const seen = [...this.host.querySelectorAll('canvas')].filter(e => e.checkVisibility({ visibilityProperty: true }));
    for (const e of seen) { const r = e.getBoundingClientRect(), most = Math.max(e.width / r.width, e.height / r.height), least = Math.min(e.width / r.width, e.height / r.height); if (zooming && (Math.abs(most - this.dpr) > .02 || Math.abs(least - this.dpr) > .02)) { log.wide++; log.worst = [e.className, e.width, r.width]; } }
  };
  surface.tell = function (s) { log.told++; tell.call(this, s); };
  requestAnimationFrame(function f() { log.frames++; requestAnimationFrame(f); });
})()`);
const fresh = () => c.js('Object.assign(log, { drawn: 0, frames: 0, told: 0, off: 0, wide: 0, loose: 0, worst: [], scales: [] }); 0'), read = () => c.js('({ ...log })');
for (const [what, way, test] of [['out', out, (a, b) => b < a * .6], ['in', into, (a, b) => b > a * 1.6]]) {
  const was = await scale(); await fresh(); const t0 = Date.now(); await c.fingers(way, 260, { steps: 40 }); const now = await scale(), l = await read(), ms = Date.now() - t0; await still();
  t.ok(`two fingers zoom ${what}`, test(was, now), `${was} to ${now}`);
  t.ok(`zooming ${what}, all is drawn at most once in a frame`, l.drawn >= 4 && l.drawn <= l.frames + 1, `${l.drawn} times in ${l.frames} frames`);
  t.ok(`zooming ${what}, no canvas on the screen is stretched`, l.wide === 0, l.worst.join(' '));
  t.ok(`zooming ${what}, typed text stays where it belongs`, l.off < 1, l.off); t.ok(`zooming ${what}, it is laid out at nearly the size it is shown at`, l.loose === 0, l.loose);
  t.ok(`zooming ${what}, the bars are drawn again a few times and not in every frame`, l.told <= ms / 110 + 3, `${l.told} times in ${ms} ms`);
  t.ok(`after zooming ${what}, the sharp squares are shown, and what lies behind them is hidden`, await c.js(`surface.T === surface.S && surface.stage.style.visibility === 'hidden' && surface.layer.style.visibility === '' && [...surface.tiles.values()].every(q => q.s === surface.S && q.canvas.isConnected)`));
}
// The same picture on the canvas for zooming and as sharp squares: nothing jumps at the end.
for (const s of [1, 1.137, 0.5]) {
  await c.js(`surface.jumpTo({ page: doc.pages[0].id, x: 560.3, y: 480.7, s: surface.home * ${s} })`); await sleep(150); await still(); await sleep(60);
  const sharp = await area(250, 150, 680, 520); await c.js(`surface.layer.style.visibility = 'hidden'; surface.stage.style.visibility = ''; surface.compose(true); 0`); await sleep(60);
  const quick = await area(250, 150, 680, 520); await c.js(`surface.staged = true; surface.uncover(); 0`); await sleep(60); const again = await area(250, 150, 680, 520);
  const d = await differ(sharp, quick), e = await differ(sharp, again); t.ok(`at ${s * 100}% nothing moves when the squares take over`, d < .0005 && e === 0, `${d}, ${e}`);
}
// Before the squares are there, ink and dots are on the canvas behind them.
await c.js(`surface.jumpTo({ page: doc.pages[0].id, x: 560, y: 480, s: surface.home })`); await sleep(150); await still();
{ const sharp = await area(250, 150, 680, 520); await c.js(`surface.pump = () => {}; for (const q of [...surface.tiles.values()]) surface.dropTile(q); surface.uncover(); 0`); await sleep(80);
  const bare = await area(250, 150, 680, 520), d = await differ(sharp, bare); await c.js(`delete surface.pump; surface.schedule(); 0`); await still();
  t.ok('without the squares, the paper and a coarse picture are there', d > 0 && d < .08, d); }
// The wheel of a mouse
await fresh(); { const was = await scale(); await c.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 560, y: 480, deltaX: 0, deltaY: 100, modifiers: 2 }); await sleep(120); const mid = await scale(); await sleep(300); await still(); const now = await scale(), l = await read();
  t.ok('the wheel of a mouse zooms smoothly, not in one jump', now < was * .72 && now > was * .55 && mid < was && mid > now && new Set(l.scales).size > 5, [was, mid, now, new Set(l.scales).size].join(' ')); }
await c.js('surface.fit()'); await sleep(400); await still(); await c.shot('board-zoom.png');
t.ok('and it is sharp at the end', await c.js(`surface.covered() && surface.T === surface.S`));
t.done(c.errors); await c.close();
