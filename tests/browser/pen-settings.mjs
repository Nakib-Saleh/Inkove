// The settings of the pens, steadiness, colours and favourites.
import { checks, open, sleep } from './chrome.mjs';
import { hand } from './hand.mjs';
const c = await open(process.argv[2], { width: 980, height: 820 }), t = checks('pen-settings');
process.on('uncaughtException', async e => { console.log(e.stack); t.done(c.errors); await c.shot('pen-settings-error.png'); process.exit(1); });
const kept = () => c.js('JSON.parse(localStorage.tools)'), last = () => c.js('(({ pen, color, size, pts }) => ({ pen, color, size, pts: [...pts] }))(doc.ink(doc.pages[0].id).at(-1).rec)'), inks = () => c.js('doc.ink(doc.pages[0].id).length');
const settled = async () => { await c.until('surface.views[0].canvas && surface.views[0].drawn === surface.views[0].version && !surface.job && !surface.detailDue', 'the page to be drawn'); await sleep(60); };
const widths = s => s.pts.filter((_, i) => i % 3 === 2);
const options = () => c.js(`!!document.querySelector('.options')`), close = async () => { if (await options()) await c.key('Escape'); };
/** The settings of a pen, opened the way a person does. */
const settings = async (label, more = false) => { await close(); await c.click(label); await sleep(90); if (!await options()) { await c.click(label); await c.until(`document.querySelector('.options')`, 'the settings'); } if (more) await c.click('More settings'); };
const tick = async label => { await c.js(`[...document.querySelectorAll('.options .line')].find(l => l.textContent === ${JSON.stringify(label)}).click()`); await sleep(40); };
const picker = (label, colors) => c.js(`(() => { const i = document.querySelector('.options input[aria-label=${JSON.stringify(label)}]'); i.addEventListener('click', e => e.preventDefault(), { once: true }); i.click(); for (const v of ${JSON.stringify(colors)}) { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, v); i.dispatchEvent(new Event('input', { bubbles: true })); } })()`);
const compare = () => c.js(`(() => { const v = surface.views[0], a = v.canvas, x = a.getContext('2d').getImageData(0, 0, a.width, a.height).data; surface.repaint(v, null); const y = a.getContext('2d').getImageData(0, 0, a.width, a.height).data; let off = 0; for (let i = 0; i < x.length; i += 4) if (Math.abs(x[i] - y[i]) + Math.abs(x[i+1] - y[i+1]) + Math.abs(x[i+2] - y[i+2]) > 24) off++; return off; })()`);

// Settings from an older version, with a pen and a tool that this version doesn't know
await c.js(`localStorage.tools = JSON.stringify({ tool: 'hologram', pens: { ball: { color: '#15803d', size: 2.7, pen: 'ball' }, marker: { color: '#ffe66b', size: 17 } }, eraser: { whole: false, size: 9 }, favourites: [{ pen: 'ball', color: '#1f3a8a', size: 1.3 }, { pen: 'neon', color: '#1f3a8a', size: 1.3 }] })`);
await c.js('location.reload()'); await sleep(400); await c.click('Start a notebook'); await c.until('window.surface && doc.ink(doc.pages[0].id)', 'the notebook'); await settled();
await c.click('Ballpoint'); await close(); await c.draw(c.line(200, 130, 400, 150), 160); await sleep(60);
{ const s = await last(), k = await kept(); t.ok('old settings still work, and what is unknown is left out', s.pen === 'ball' && s.color === '#15803d' && s.size === 2.7 && k.eraser.whole === false && k.favourites.length === 1 && k.colors.ink.length === 8, JSON.stringify(k)); }

// Any thickness, and it is remembered
await c.click('More tools'); await c.click('Pencil'); await settings('Pencil', true); await c.shot('pen-settings-1-pencil.png');
t.ok('only what a pencil can do is shown', await c.js(`document.querySelector('.options').innerText`).then(s => /Lean the pen to shade/.test(s) && /Steadiness/.test(s) && !/Line ends|Always straight/.test(s)));
const slide = await c.js(`(() => { const r = document.querySelector('.options input[type=range]').getBoundingClientRect(); return [r.left, r.top + r.height / 2, r.width]; })()`);
await c.mouse('mousePressed', slide[0] + slide[2] * .8, slide[1]); await c.mouse('mouseReleased', slide[0] + slide[2] * .8, slide[1]); await sleep(60);
{ const { size } = (await kept()).pens.pencil; t.ok('the slider gives any thickness', size > 5 && size < 9 && ![1.1, 1.6, 2.4, 3.6, 6].includes(size), size); }
await tick('Lean the pen to shade'); await close();
await hand(c, [[[540, 400], [600, 450], [700, 420]]], { lean: 65 });
{ const s = await last(); t.ok('shading can be turned off', Math.max(...widths(s)) < s.size * 1.2, Math.max(...widths(s)) / s.size); }
await settings('Pencil', true); await tick('Lean the pen to shade'); await c.click('Thickness 2 of 5'); await close();

// Line ends and steadiness
const shaky = (x, y, r) => u => { const a = u * 6.1, k = r + 3 * Math.sin(u * 190) + 2 * Math.sin(u * 257); return [x + k * Math.cos(a), y + k * Math.sin(a)]; };
const rough = s => { const p = s.pts, at = i => [p[i * 3], p[i * 3 + 1]], m = p.length / 3; let turn = 0; for (let i = 8; i < m - 12; i += 4) { const [a, b, e] = [at(i - 4), at(i), at(i + 4)]; let q = Math.abs(Math.atan2(e[1] - b[1], e[0] - b[0]) - Math.atan2(b[1] - a[1], b[0] - a[0])); if (q > Math.PI) q = 2 * Math.PI - q; turn += q; } return turn / 6.1; };
await c.click('Ballpoint'); await close(); await c.draw(shaky(620, 620, 80), 3000); await sleep(60); const light = rough(await last());
await settings('Ballpoint', true); await c.click('Strong'); await c.shot('pen-settings-2-ball.png'); await close();
await c.draw(shaky(820, 620, 80), 3000); await sleep(60);
{ const s = await last(), end = shaky(820, 620, 80)(1), S = await c.js('surface.S'), at = await c.js(`(() => { const v = surface.views[0]; return [surface.view.tx + v.x + surface.left, surface.view.ty + v.y + surface.topEdge]; })()`);
  t.ok('a slow, shaky circle is smooth at Strong', light > 2 && rough(s) < 1.25, JSON.stringify([light, rough(s)]));
  t.ok('and ends where the pen stopped', Math.hypot(at[0] + s.pts.at(-3) * S - end[0], at[1] + s.pts.at(-2) * S - end[1]) < 2.5, JSON.stringify([s.pts.slice(-3), end])); }
await settings('Ballpoint', true); await c.click('Light'); await c.click('Sharp'); await close();
await c.draw(c.line(560, 500, 760, 510), 200); await sleep(50);
{ const w = widths(await last()); t.ok('sharp ends come to a point', w[0] < w[w.length >> 1] * .6 && w.at(-1) < w[w.length >> 1] * .4, JSON.stringify([w[0], w[w.length >> 1], w.at(-1)])); }
await settings('Ballpoint', true); await c.click('Round'); await close();

// A highlighter that is always straight
await settings('Highlighter', true); await tick('Always straight'); await c.shot('pen-settings-3-highlighter.png'); await close();
await c.draw(u => [560 + 300 * u, 200 + 12 * u + 9 * Math.sin(u * 12)], 300); await sleep(50);
{ const s = await last(); t.ok('the straight highlighter is straight, and level when nearly level', s.pen === 'marker' && s.pts.length === 6 && s.pts[1] === s.pts[4], JSON.stringify(s.pts)); }
await c.draw(c.line(560, 240, 800, 340), 200); await sleep(50);
{ const s = await last(); t.ok('otherwise it goes where the pen goes', s.pts.length === 6 && s.pts[4] - s.pts[1] > 50); }
await c.draw(() => [900, 240], 40); await sleep(50); t.ok('a tap still makes a dot', (await last()).pts.length === 3, (await last()).pts.length);
await settings('Highlighter', true); await tick('Always straight'); await close();

// Colours
await settings('Ballpoint', true); await picker('Any colour', ['#111111', '#222222', '#0d9488']); await sleep(60);
{ const k = await kept(); t.ok('an added colour is used and kept once', k.pens.ball.color === '#0d9488' && k.colors.ink.length === 9 && k.colors.ink.at(-1) === '#0d9488', JSON.stringify(k.colors.ink)); }
await picker('Change this colour', ['#333333', '#be185d']); await sleep(60);
{ const k = await kept(); t.ok('a colour can be changed', k.colors.ink.length === 9 && k.colors.ink.at(-1) === '#be185d' && k.pens.ball.color === '#be185d', JSON.stringify(k.colors.ink)); }
await close(); await c.draw(c.line(200, 520, 300, 530), 120);
await settings('Ballpoint', true); await c.click('Remove colour'); await sleep(40);
t.ok('a colour can be removed, and shows as recent', (await kept()).colors.ink.length === 8 && await c.js(`[...document.querySelectorAll('.options h4')].some(h => h.textContent === 'Recent') && !!document.querySelector('.options [aria-label="Colour #be185d"]')`));
await c.shot('pen-settings-4-recent.png');
await c.click('Take a colour from the page'); let n = await inks(); await sleep(60);
{ const [x, y] = await c.js(`(() => { const s = doc.ink(doc.pages[0].id).find(i => i.rec.color === '#15803d').rec.pts, v = surface.views[0]; return [surface.left + surface.view.tx + v.x + s[30] * surface.S, surface.topEdge + surface.view.ty + v.y + s[31] * surface.S]; })()`);
  await c.draw(() => [x + 2, y + 1], 30); await sleep(60); }
t.ok('a colour can be taken from a stroke, without writing', (await kept()).pens.ball.color === '#15803d' && await inks() === n, JSON.stringify([(await kept()).pens.ball.color, n, await inks()]));
await settings('Ballpoint'); await c.click('Take a colour from the page'); await sleep(400);   // sooner after the pen it would be a resting hand
await c.touchAt('touchStart', [450, 700]); await c.touchAt('touchEnd'); await sleep(80);
t.ok('and with a finger, from the paper', ['#ffffff', '#dde3ea'].includes((await kept()).pens.ball.color), (await kept()).pens.ball.color);
await settings('Ballpoint'); await c.click('Take a colour from the page'); await c.key('Escape'); await c.click('Ballpoint'); await close(); await c.draw(c.line(200, 545, 300, 550), 100); await sleep(40);
t.ok('Escape calls it off', await inks() === n + 1);
await settings('Ballpoint'); await c.click('Colour #1f1f1f'); await close();

// Favourites
const before = await inks();
await c.js(`(() => { const k = JSON.parse(localStorage.tools); k.favourites = [...Array(9)].map((_, i) => ({ pen: ['ball', 'fountain', 'brush', 'pencil', 'marker'][i % 5], color: ['#1f3a8a', '#d92d20', '#15803d', '#4b5563', '#ffe66b'][i % 5], size: [1.3, 3, 8, 2.4, 17][i % 5] + (i > 4 ? 1 : 0) })); localStorage.tools = JSON.stringify(k); location.reload(); })()`); await sleep(500); await c.until('window.surface && doc.ink(doc.pages[0].id)', 'the notebook again'); await settled();
const saved = await inks(); t.ok('everything is there after opening it again', saved === before && await compare() < 60, `${before} ${saved}`);
await settings('Fountain pen'); await c.click('Add to favourites'); await c.click('Move this favourite left'); await c.click('Move this favourite left');
{ const k = (await kept()).favourites; t.ok('ten favourites, in any order', k.length === 10 && k[7].pen === 'fountain' && k[7].size === 1.6 && k[7].sharp === true, JSON.stringify(k.map(f => f.pen))); }
await close(); await settings('Ballpoint'); t.ok('then they are full', await c.js(`document.querySelector('.options .star button').disabled`)); await close();
await c.send('Emulation.setDeviceMetricsOverride', { width: 820, height: 1180, deviceScaleFactor: 2, mobile: false }); await sleep(400); await settled();
t.ok('the bar fits an iPad held upright', await c.js(`(() => { const b = document.querySelector('.topbar'); return b.scrollWidth <= b.clientWidth && document.querySelector('[aria-label=Pages]').getBoundingClientRect().right <= innerWidth && b.offsetHeight < 60; })()`));
await c.shot('pen-settings-5-upright.png');
await c.js(`document.querySelector('.favs').scrollLeft = 999`); await c.js(`[...document.querySelectorAll('.fav')].at(-1).click()`); await sleep(40);
{ const k = await kept(); t.ok('a favourite brings its pen back', k.tool === k.favourites.at(-1).pen && k.pens[k.tool].size === k.favourites.at(-1).size); }
await c.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 800, deviceScaleFactor: 2, mobile: false }); await sleep(300); await settings('Ballpoint', true); await sleep(80);
t.ok('the settings fit a phone', await c.js(`(() => { const r = document.querySelector('.options').getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth; })()`)); await c.shot('pen-settings-6-phone.png'); await close();
await c.send('Emulation.setDeviceMetricsOverride', { width: 980, height: 820, deviceScaleFactor: 2, mobile: false }); await sleep(400); await settled();
const failed = t.done(c.errors); await c.close(); process.exit(failed ? 1 : 0);
