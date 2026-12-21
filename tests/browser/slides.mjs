// Speed on a long deck with heavy slides, with the processor slowed down four times.
import { checks, open, sleep } from './chrome.mjs';
import { heavyDeck } from './deck.mjs';
const c = await open(process.argv[2]), t = checks('slides');
const spread = list => { const s = [...list].sort((a, b) => a - b), at = q => s[Math.min(s.length - 1, Math.floor(s.length * q))] ?? 0; return { n: s.length, mid: at(0.5), slow: at(0.95), worst: at(1) }; };
const say = (what, s) => console.log(`${what}: ${s.n} frames, typical ${s.mid.toFixed(1)} ms, worst 5% ${s.slow.toFixed(1)} ms, worst ${s.worst.toFixed(1)} ms`);
await c.js(`window.frames = () => { const list = []; let prev = 0, on = true; requestAnimationFrame(function f(now) { if (prev) list.push(now - prev); prev = now; if (on) requestAnimationFrame(f); }); return () => { on = false; return list; }; }`);
const began = Date.now();
await c.pick('Add a PDF', [await heavyDeck('Heavy.pdf', 120)]);
await c.until('window.doc && surface.views[0].canvas', 'the deck', 25000);
console.log(`a deck of 120 slides opens in ${Date.now() - began} ms`);
t.ok('it has every slide', await c.js('doc.pages.length') === 120);
await sleep(600);
await c.draw(c.line(450, 300, 800, 330), 300); await c.draw(c.line(450, 340, 800, 370), 300); await sleep(300);   // a browser is slow the first time it does something
await c.send('Emulation.setCPUThrottlingRate', { rate: 4 });

await c.js(`window.pens = []; for (const e of ['pointerdown', 'pointerup', 'pointercancel']) addEventListener(e, x => pens.push([e, Math.round(x.timeStamp), Math.round(x.clientY), surface.motion]), true)`);
const state = () => c.js('JSON.stringify({ pens, live: !!surface.live, view: surface.view, S: surface.S, inks: doc.pages.map((p, i) => [i, doc.ink(p.id)?.length]).filter(x => x[1] !== undefined) })');
const scribble = u => [450 + 380 * u, 420 + 40 * Math.sin(u * 20)];

// Jump to a new place and write as soon as the slide is there. The slides next to it are still to be drawn.
// Other programs on the computer can only make it look slower, so the best of three counts.
const tries = [];
for (const page of [40, 60, 100]) {
  await c.js(`surface.goTo(${page})`);
  await c.until('!surface.motion && surface.shown().every(v => v.canvas)', 'the slide', 9000);
  const missing = await c.js('surface.shown(surface.H * 0.8).filter(v => !v.canvas).length');
  await c.js('window.stop = frames()');
  await c.draw(scribble, 1200);
  tries.push(spread(await c.js('stop()'))); say(`writing while ${missing} slides nearby are still to be drawn`, tries.at(-1));
  t.ok(`the stroke on page ${page + 1} is kept`, await c.js(`surface.shown().some(v => doc.ink(v.page.id)?.length === 1)`), await state());
}
let s = tries.sort((a, b) => a.slow - b.slow)[0];
t.ok('writing does not wait for slides nearby', s.slow < 20 && s.mid < 17.5, JSON.stringify(s));

// Write before the slide has even appeared.
await c.js('surface.goTo(80)'); await sleep(280);
await c.js('window.stop = frames()');
await c.draw(scribble, 1200);
s = spread(await c.js('stop()')); say('writing before the slide is there', s);
t.ok('writing hardly waits for the slide itself', s.mid < 17.5 && s.slow < 70, JSON.stringify(s));
t.ok('that stroke is kept too', await c.js(`surface.shown().some(v => doc.ink(v.page.id)?.length === 1)`), await state());

await c.until('surface.shown().every(v => v.canvas)', 'the slides', 9000); await sleep(400);
await c.js('window.stop = frames()');
for (let i = 0; i < 4; i++) { await c.fingers([u => [700, 640 - 420 * u]], 160); await sleep(420); }
s = spread(await c.js('stop()')); say('flicking through slides', s);
t.ok('scrolling stays smooth', s.mid < 17.5 && s.slow < 34, JSON.stringify(s));
const quiet = Date.now(); await c.until('!surface.motion && surface.shown().every(v => v.canvas && v.drawn === v.version)', 'the slides on the screen', 9000);
console.log(`slides on the screen are there ${Date.now() - quiet} ms after the last flick`);

await c.js('window.stop = frames()');
await c.fingers([u => [600 - 90 * u, 400], u => [760 + 200 * u, 400]], 500);
s = spread(await c.js('stop()')); say('zooming into a slide', s);
t.ok('zooming stays smooth', s.mid < 17.5 && s.slow < 34, JSON.stringify(s));
const zoomed = Date.now(); await c.until('surface.detail && !surface.detailDue && !surface.wants.length', 'the sharp slide', 9000);
console.log(`sharp ${Date.now() - zoomed} ms after zooming in`);
t.ok('memory stays limited', await c.js(`[...document.querySelectorAll('.surface canvas'), ...surface.slides.pictures.values()].reduce((n, x) => n + x.width * x.height, 0)`) < 70e6);
const failed = t.done(c.errors); await c.close(); process.exit(failed ? 1 : 0);
