// Pages side by side: swiping, pinching, the pen, a resting hand, the wheel and the keyboard.
import { checks, open, sleep } from './chrome.mjs';
const c = await open(process.argv[2]), t = checks('sideways');
process.on('uncaughtException', e => { console.log(e.stack ?? e.message); t.done(c.errors); process.exit(1); });
const still = () => c.until('!surface.motion && !surface.job && !surface.loose && !surface.detailDue && surface.view.s === surface.S && surface.shown().every(v => v.strips.some(s => s.canvas))', 'everything to settle', 9000);
const now = () => c.js('JSON.parse(surface.state).page'), view = () => c.js('({ ...surface.view })');
const swipe = async (dx, ms = 160, more = {}) => { await c.fingers([c.line(600, 400, 600 + dx, 404)], ms, more); await sleep(20); };
const middle = i => c.js(`(() => { const r = surface.views[${i}].el.getBoundingClientRect(), h = surface.host.getBoundingClientRect(); return Math.round(r.left + r.width / 2 - h.left - h.width / 2); })()`);
const key = async (k, code) => { await c.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: k, code: k, windowsVirtualKeyCode: code }); await c.send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code: k, windowsVirtualKeyCode: code }); await sleep(30); await still(); };
const wheel = async (dx, dy) => { await c.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 600, y: 400, deltaX: dx, deltaY: dy }); await sleep(20); };

await c.click('Start a notebook'); await c.until('window.surface && doc.ink(doc.pages[0].id)', 'the notebook'); await still();
await c.js('for (let i = 0; i < 9; i++) doc.addPage(); surface.goTo(2)'); await sleep(400); await still();
await c.click('Paper'); await c.click('Swipe sideways'); await c.key('Escape'); await still();
t.ok('changing to sideways keeps the page', await now() === 2, await now());
t.ok('it is in the middle, and the next ones are just off the screen', await middle(2) === 0 && await c.js('surface.shown().length') === 1, `${await middle(2)}, ${await c.js('surface.shown().length')}`);
await c.shot('90-sideways.png');

// The page follows the finger
await c.fingers([c.line(700, 400, 500, 402)], 200, { lift: false }); await sleep(30);
const during = await middle(2); t.ok('the page follows the finger', during < -175 && during > -205, during); await c.shot('91-swiping.png');
await sleep(120); await c.touchAt('touchEnd'); await sleep(30); await still();
t.ok('a small slow swipe goes back', await now() === 2 && await middle(2) === 0);
await swipe(-160, 90); await still(); t.ok('a flick goes to the next page', await now() === 3 && await middle(3) === 0, await now());
await swipe(160, 90); await still(); t.ok('and back', await now() === 2);
await swipe(-900, 400); await still(); t.ok('a long swipe goes one page', await now() === 3, await now());
for (let i = 0; i < 3; i++) await swipe(-160, 80);
await still(); t.ok('quick swipes in a row each turn a page', await now() === 6, await now());
await c.js('surface.goTo(0)'); await still(); await swipe(400, 90); await still(); t.ok('there is nothing before the first page', await now() === 0 && await middle(0) === 0);
await c.js('surface.goTo(9)'); await still(); await swipe(-400, 90); await still(); t.ok('or after the last', await now() === 9 && await middle(9) === 0);
await c.js('surface.view.ty = -5000; surface.apply(); surface.rest()'); await still(); await c.shot('92-last-page.png');
await c.click('Add page'); await sleep(300); await still(); t.ok('the button after the last page adds one and goes there', await now() === 10 && await c.js('doc.pages.length') === 11);

// Up and down on the page, and what never turns it
await c.js('surface.goTo(4)'); await still();
await c.fingers([c.line(600, 700, 640, 300)], 200); await sleep(500); await still();
const down = await view(); t.ok('a page still scrolls down', await now() === 4 && down.ty < -200, down.ty);
await swipe(-160, 90); await still(); const next = await view(), top = await c.js('surface.views[5].el.getBoundingClientRect().top - surface.topEdge');
t.ok('the next page starts at its top', await now() === 5 && Math.abs(top - 18) < 1, `${top} ${JSON.stringify(next)}`);
await c.fingers([c.line(500, 400, 300, 400), c.line(700, 400, 640, 400)], 250); await sleep(300); await still();
t.ok('a pinch never turns the page', await now() === 5);
const zoomed = await view(); t.ok('it zooms', zoomed.s > next.s * 1.2, `${zoomed.s} ${next.s}`);
await c.js('surface.view.tx += 5000; surface.apply(); surface.view.tx -= 100; surface.apply()'); await swipe(-60, 200); await still(); t.ok('one finger moves around in a page that is zoomed in', await now() === 5);
await c.js('surface.view.tx -= 5000; surface.apply()'); await swipe(-160, 90); await still(); t.ok('and at its edge it goes on to the next', await now() === 6 && Math.abs((await view()).s - zoomed.s) < 0.01, `${await now()} ${JSON.stringify(await view())}`);
await c.key('0', 2); await sleep(400); await still();
await c.draw(c.line(700, 400, 350, 405), 120); await sleep(60); await still();
t.ok('the pen writes and never turns the page', await now() === 6 && await c.js('doc.ink(doc.pages[6].id).length') === 1);
await swipe(-120, 90); await still(); t.ok('a hand that moves right after writing does not either', await now() === 6, await now());
await sleep(950);
await c.fingers([c.line(700, 500, 600, 502)], 120, { lift: false }); await c.draw(c.line(500, 300, 640, 320), 100); await c.touchAt('touchEnd'); await sleep(60); await still();
t.ok('when the pen lands, the page is where it was', await now() === 6 && await middle(6) === 0 && await c.js('doc.ink(doc.pages[6].id).length') === 2, `${await now()} ${await middle(6)}`);
t.ok('and the line is where the pen was', await c.js(`(() => { const i = doc.ink(doc.pages[6].id).at(-1), v = surface.views[6]; return Math.abs(surface.view.tx + v.x + i.rec.pts[0] * surface.S + surface.left - 500) < 1; })()`));

// Undo goes to the page that it changes
await c.js('surface.goTo(1)'); await still(); await c.click('Undo'); await sleep(300); await still(); t.ok('undo shows the page it changed', await now() === 6, await now());

// Laptop
await key('ArrowRight', 39); t.ok('arrow keys turn pages', await now() === 7); await key('ArrowLeft', 37); t.ok('both ways', await now() === 6);
await key('PageDown', 34); t.ok('Page Down first goes down the page', await now() === 6 && (await view()).ty < 0);
// How many presses a page takes depends on how big it is drawn: with the sidebar tucked away, notebooks are drawn bigger.
{ let downs = 1; while (await now() === 6 && downs < 6) { await key('PageDown', 34); downs++; } t.ok('and then to the next', await now() === 7 && downs > 1, `${await now()} after ${downs}`); }
await key('PageUp', 33); t.ok('Page Up goes to the end of the page before', await now() === 6 && await c.js('surface.view.ty < surface.bounds(6, surface.view.s).y1 - 100'));
await key('Home', 36); t.ok('Home goes to the first page', await now() === 0);
await wheel(0, 300); await sleep(250); await still(); t.ok('the wheel scrolls the page', await now() === 0 && (await view()).ty < 0);
for (let i = 0; i < 6; i++) await wheel(0, 300); await sleep(300); await still(); t.ok('and stops at its end', await now() === 0);
await wheel(0, 120); await wheel(0, 120); await sleep(300); await still(); t.ok('turning it again there goes to the next page, once', await now() === 1, await now());
for (let i = 0; i < 12; i++) await wheel(30, 2); await sleep(350); await still(); t.ok('two fingers sideways on a touchpad turn one page', await now() === 2, await now());

// Only the pages next to this one
await c.js('surface.goTo(5)'); await still(); await sleep(200);
t.ok('only this page and its neighbours are drawn', await c.js('surface.views.map((v, i) => v.canvas ? i : -1).filter(i => i >= 0).join()') === '4,5,6', await c.js('surface.views.map((v, i) => v.canvas ? i : -1).filter(i => i >= 0).join()'));
await c.js('location.reload()'); await sleep(300); await c.until('window.surface && doc.ink(doc.pages[5].id)', 'the notebook'); await still();
t.ok('the choice and the page are remembered', await c.js('surface.across') && await now() === 5, await now());
await c.send('Emulation.setDeviceMetricsOverride', { width: 820, height: 1180, deviceScaleFactor: 2, mobile: false }); await sleep(500); await still();
t.ok('turning the iPad keeps the page', await now() === 5 && await middle(5) === 0); await c.shot('93-upright.png');
t.ok('and all of it fits', await c.js('(() => { const r = surface.views[5].el.getBoundingClientRect(); return r.top >= surface.topEdge && r.bottom <= innerHeight; })()'));

// Pages of different sizes, and a page with the shape of the screen
await c.js(`doc.setSize([doc.pages[6].id], { w: 1123, h: 794 })`); await sleep(100); await still(); await swipe(-160, 90); await still();
t.ok('a page of another size fits too', await now() === 6 && await middle(6) === 0 && await c.js('surface.fitting && surface.S === surface.view.s'), JSON.stringify(await view())); await c.shot('94-wide-page.png');
await swipe(160, 90); await still(); t.ok('and back again', await now() === 5 && await middle(5) === 0 && await c.js('surface.fitting'));
await c.click('Paper'); await c.click('Size'); await c.click('Screen'); await c.key('Escape'); await sleep(150); await still(); await c.shot('95-screen.png');
const box = await c.js('(() => { const r = surface.views[5].el.getBoundingClientRect(); return [r.left, innerWidth - r.right, r.top - surface.topEdge, innerHeight - r.bottom]; })()');
t.ok('a Screen page fills the screen', box.every(v => Math.abs(v) < 14), JSON.stringify(box));
await c.click('Paper'); await c.click('Scroll down'); await c.key('Escape'); await still(); await c.shot('96-down-again.png');
t.ok('back to scrolling down, on the same page', await now() === 5 && await c.js('surface.views[6].top > surface.views[5].top'), await now());
await c.draw(c.line(300, 500, 500, 520), 120); await sleep(60); t.ok('and writing works as before', await c.js('doc.ink(doc.pages[5].id).length') === 1);

// Smooth on a slow processor
await c.click('Paper'); await c.click('Swipe sideways'); await c.key('Escape'); await still();
await c.send('Emulation.setCPUThrottlingRate', { rate: 4 });
await c.js(`window.times = []; { let p = 0; requestAnimationFrame(function f(n) { if (p) times.push(n - p); p = n; requestAnimationFrame(f); }); }`);
for (const dx of [160, 160, -160, -160]) { await swipe(dx, 120); await sleep(320); }
const l = (await c.js('times')).sort((a, b) => a - b), slow = l[Math.floor(l.length * 0.95)];
console.log(`  turning pages: ${l.length} frames, typical ${l[l.length >> 1].toFixed(1)} ms, worst 5% ${slow.toFixed(1)} ms`);
t.ok('turning pages is smooth on a slow processor', slow < 34, slow);
const failed = t.done(c.errors); await c.close(); process.exit(failed ? 1 : 0);
