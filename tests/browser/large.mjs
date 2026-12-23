// Opening large: a pinch or a button gives a window or handwriting the whole screen, and pinching closed, Escape or Back returns
// to the same place in the text.
import { checks, open, sleep } from './chrome.mjs';
const url = process.argv[2], c = await open(url), t = checks('large');
const fail = async e => { console.log(e.stack); await c.shot('large-failed.png'); t.done(c.errors); await c.close(); process.exit(1); };
process.on('uncaughtException', fail); process.on('unhandledRejection', fail);
const WIN = `window.layer?.areas?.find(a => a.win)?.win`;
const slash = async words => { await c.js(`(() => { layer.clearSelection(); layer.allowTyping(); page.end(); })()`); await c.type('/'); await sleep(60); await c.type(words); await sleep(80); await c.key('Enter'); await sleep(120); };
const rect = sel => c.js(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height, cx: r.left + r.width / 2, cy: r.top + r.height / 2 }; })()`);
/** Two fingers side by side that move from `from` to `to` pixels away from the middle. */
const pinch = ({ cx, cy }, from, to, ms = 300) => c.fingers([u => [cx - from - (to - from) * u, cy], u => [cx + from + (to - from) * u, cy]], ms);
const top = () => c.js(`Math.round(layer.scroller.scrollTop)`);
const wave = (x, y, w = 160) => u => [x + w * u, y + 9 * Math.sin(u * 30)];
const atPage = async hash => { await c.until(`location.hash === ${JSON.stringify(hash)} && window.layer?.view`, 'the page again'); await sleep(500); };
const toWindow = async () => { await c.js(`document.querySelector('.window').scrollIntoView({ block: 'center' })`); await sleep(300); };

/* ---------- a page with handwriting and a window ---------- */
await c.click('New page'); await c.until('window.page && window.layer?.view', 'a page'); await sleep(100);
await c.type('Optics'); await c.key('Enter'); await c.type('Lenses'); await c.key('Enter');
await slash('handwriting'); await c.js(`layer.penIn()`); const b = await rect('.ink-block');
await c.draw(wave(b.x + 80, b.y + 40), 200); await sleep(300);
await c.js(`(() => { layer.allowTyping(); page.end(); })()`);
for (let i = 0; i < 14; i++) { await c.type(`Line ${i}`); await c.key('Enter'); }
await slash('handwriting page'); await c.until(`${WIN}?.open`, 'a window', 8000); await sleep(400);
const typed = await c.js('location.hash'), book = await c.js(`${WIN}.doc.id`), sheet = await c.js(`${WIN}.page.id`);

/* ---------- a window ---------- */
await toWindow(); const was = await top();
await pinch(await rect('.window-paper'), 30, 140);
await c.until(`location.hash.startsWith('#/notebook/')`, 'the notebook', 5000);
t.ok('pinching open on a window opens its notebook at that page', await c.js('location.hash') === `#/notebook/${book}/${sheet}`, await c.js('location.hash'));
await c.until(`document.querySelector('.surface canvas')`, 'the notebook to show'); await sleep(500);
t.ok('with a way back to the page', await c.js(`[...document.querySelectorAll('button[aria-label]')].some(b => b.getAttribute('aria-label') === 'Back to "Optics"')`));
await c.shot('large-window.png');
await pinch(await rect('.surface'), 230, 40);
await atPage(typed);
t.ok('pinching closed goes back to the page', true);
t.ok('at the same place in the text', Math.abs(await top() - was) < 30, `${await top()} ${was}`);

// Two fingers that scroll over a window only scroll.
await toWindow(); const w = await rect('.window-paper');
await c.fingers([u => [w.cx - 60, w.cy + 120 - 240 * u], u => [w.cx + 60, w.cy + 120 - 240 * u]], 300); await sleep(300);
t.ok('two fingers that scroll over a window do not open it', await c.js('location.hash') === typed);

// The button, and Escape
await c.js(`document.querySelector('.window-more').scrollIntoView({ block: 'center' })`); await sleep(300);
const [mx, my] = await c.center('.window-more'); await c.mouse('mousePressed', mx, my); await c.mouse('mouseReleased', mx, my);
await c.until(`document.querySelector('.window-menu')`, 'the menu'); await sleep(60);
await c.click('Open large'); await c.until(`location.hash.startsWith('#/notebook/')`, 'the notebook'); await sleep(500);
t.ok('"Open large" in its menu does the same', await c.js('location.hash') === `#/notebook/${book}/${sheet}`);
await c.key('Escape'); await atPage(typed);
t.ok('Escape goes back', true);

// On the laptop a pinch on the touchpad comes as a wheel with the control key.
await toWindow(); const v = await rect('.window-paper');
for (let i = 0; i < 4; i++) { await c.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: v.cx, y: v.cy, deltaX: 0, deltaY: -30, modifiers: 2 }); await sleep(20); }
await c.until(`location.hash.startsWith('#/notebook/')`, 'the notebook', 4000);
t.ok('a touchpad pinch opens it too', true);
await c.js('history.back()'); await atPage(typed);
t.ok('and Back returns', Math.abs(await top() - was) < 60, `${await top()} ${was}`);

/* ---------- handwriting in the page ---------- */
await c.js(`document.querySelector('.ink-block').scrollIntoView({ block: 'center' })`); await sleep(300);
await pinch(await rect('.ink-block'), 25, 130);
await c.until(`document.querySelector('.pad')`, 'the pad', 3000); await sleep(300);
const pad = await rect('.pad'), room = await rect('.notebook.with-ink');
t.ok('pinching open on handwriting opens it on the whole screen', pad.w > room.w - 40 && pad.h > room.h - 120, JSON.stringify([pad, room]));
t.ok('with what was written in it', await c.js(`layer.areas.find(a => a.kind === 'pad')?.strokes.length`) === 1);
await c.shot('large-pad.png');
await pinch(await rect('.pad-paper'), 230, 40); await sleep(500);
t.ok('pinching closed puts it away', await c.js(`!document.querySelector('.pad')`));
t.ok('nothing is lost', await c.js(`layer.areas.filter(a => !a.win).reduce((n, a) => n + a.strokes.length, 0)`) === 1);
t.ok('and the page did not change its place', await c.js('location.hash') === typed);
t.ok('nothing else was zoomed', await c.js('visualViewport.scale') === 1, await c.js('visualViewport.scale'));

t.done(c.errors);
await c.close();
