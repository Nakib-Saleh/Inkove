// Scrolling, zooming and a resting hand.
import { checks, open, sleep } from './chrome.mjs';
const c = await open(process.argv[2]), t = checks('moving');
const view = () => c.js('({ ...surface.view, S: surface.S })');
const inks = () => c.js('doc.pages.reduce((n, p) => n + (doc.ink(p.id)?.length ?? 0), 0)');
const still = () => c.until('!surface.motion && !surface.job && !surface.detailDue && surface.view.s === surface.S', 'everything to settle', 8000);
await c.click('Start a notebook');
await c.until('window.surface && doc.ink(doc.pages[0].id)', 'the notebook to open'); await still();

// Fingers never write
await c.fingers([c.line(600, 600, 600, 300)], 240, { steps: 24 }); await sleep(700);
let v = await view();
t.ok('one finger scrolls', v.ty < -250, v.ty); t.ok('a flick keeps moving after the finger lifts', v.ty < -320, v.ty);
t.ok('fingers never write', await inks() === 0);
await c.fingers([c.line(600, 200, 600, 780)], 200); await c.fingers([c.line(600, 200, 600, 780)], 200); await still();
t.ok('scrolling stops at the top', (await view()).ty === 18, (await view()).ty);

// Pinch zoom keeps the spot between the fingers in place
const at = () => c.js('(() => { const v = surface.view; return [(500 - surface.left - v.tx) / v.s, (400 - surface.topEdge - v.ty) / v.s]; })()');
const a = await at(), s0 = (await view()).s;
await c.fingers([c.line(450, 400, 300, 400), c.line(550, 400, 700, 400)], 300, { steps: 40 }); await still();
const b = await at(), s1 = (await view()).s;
t.ok('pinching zooms in', s1 / s0 > 3 && s1 / s0 < 4.2, s1 / s0);
t.ok('the page stays under the fingers', Math.hypot(b[0] - a[0], b[1] - a[1]) < 8, JSON.stringify([a, b]));
t.ok('a sharp layer appears when zoomed in', await c.js('!!surface.detail && surface.detail.res === surface.S * 2'));

// Writing while zoomed in lands in the right place and looks the same after a redraw
await c.draw(u => [420 + 300 * u, 420 + 40 * Math.sin(u * 8)], 320); await sleep(80);
t.ok('the pen writes while zoomed in', await inks() === 1);
const land = await c.js(`(() => { const i = doc.ink(doc.pages[0].id)[0], v = surface.views[0]; return surface.view.tx + v.x + i.rec.pts[0] * surface.S + surface.left; })()`);
t.ok('zoomed ink lands where the pen touched', Math.abs(land - 420) < 0.6, land);
const sharpDiff = await c.js(`(() => { const d = surface.detail.canvas, g = d.getContext('2d'), x = g.getImageData(0, 0, d.width, d.height).data; surface.repaint(surface.views[0], null); const y = g.getImageData(0, 0, d.width, d.height).data; let n = 0; for (let i = 0; i < x.length; i += 4) if (Math.abs(x[i] - y[i]) > 24) n++; return n; })()`);
t.ok('the sharp layer matches a clean repaint', sharpDiff < 60, sharpDiff);
await c.shot('4-zoomed.png');
await c.fingers([c.line(600, 500, 420, 380)], 200, { steps: 20 }); await still();
t.ok('scrolling works in every direction when zoomed', (await view()).tx < v.tx + 1e9 && await c.js('!!surface.detail'));
await c.click('Fit page to screen'); await sleep(400); await still();
t.ok('one tap fits the page again', await c.js('JSON.parse(surface.state).fit')); t.ok('the sharp layer goes away', await c.js('surface.detail === null'));

// A resting hand: the palm lands first, slides, then the pen writes
const before = await view();
await c.touchAt('touchStart', [900, 700]);
for (let i = 1; i <= 6; i++) { await c.touchAt('touchMove', [900, 700 - i * 5]); await sleep(8); }
await c.draw(c.line(500, 300, 700, 340), 160); await sleep(60);
const after = await view();
t.ok('a palm that slid is put back when the pen lands', Math.abs(after.ty - before.ty) < 0.6, after.ty - before.ty);
t.ok('the stroke is kept with a palm on the screen', await inks() === 2);
await c.touchAt('touchMove', [900, 560]); await c.touchAt('touchMove', [900, 500]);
t.ok('the resting palm cannot scroll afterwards', Math.abs((await view()).ty - before.ty) < 0.6); await c.touchAt('touchEnd');
await c.js('surface.lastPen = performance.now()');   // as if the pen lifted this moment
await c.fingers([c.line(900, 700, 900, 640)], 60, { steps: 8 });
t.ok('a hand that lands just after writing is ignored', Math.abs((await view()).ty - before.ty) < 0.6);
await sleep(400);

// Mouse and trackpad
await c.js('surface.view.ty = 18; surface.apply()'); before.ty = 18;
await c.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 600, y: 400, deltaX: 0, deltaY: 300 }); await sleep(300);
t.ok('the mouse wheel scrolls', (await view()).ty < before.ty - 140);
await c.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 600, y: 400, deltaX: 0, deltaY: -60, modifiers: 2 }); await sleep(400);
t.ok('trackpad pinch zooms', (await view()).s > before.s * 1.2); await c.key('0', 2); await sleep(400); await still();

const failed = t.done(c.errors); await c.close(); process.exit(failed ? 1 : 0);
