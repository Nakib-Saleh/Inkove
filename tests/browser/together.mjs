// Both devices change the same typed page at the same time, for a while, as when the laptop and the
// iPad are both open on one page. Every word typed on either must end up there exactly once, words
// that were deleted must stay deleted, and both must end with the same page.
import { checks, open, serve, sleep } from './chrome.mjs';
const server = await serve(8470, { signal: true }), t = checks('together');
const a = await open(server.url), b = await open(server.url);
const fail = async e => { console.log(e.stack); t.done([...a.errors, ...b.errors]); await Promise.all([a.close(), b.close()]); server.stop(); process.exit(1); };
process.on('uncaughtException', fail); process.on('unhandledRejection', fail);
const name = async (c, n) => { await c.js(`localStorage.setItem('device-name', ${JSON.stringify(n)}); location.reload()`); await c.until('document.querySelector("#root > :not(.before-app)")', 'the app again', 15000); };
await name(a, 'Laptop'); await name(b, 'iPad');
const connected = (c, to) => c.until(`document.querySelector('.sync-state')?.textContent.includes(${JSON.stringify(`Connected to ${to}`)})`, `connected to ${to}`, 20000);
await Promise.all([connected(a, 'iPad'), connected(b, 'Laptop')]);

await a.click('New page'); await a.until('window.layer?.view && window.page', 'the page'); await sleep(100);
await a.js(`page.focus()`); await a.type('Start.'); await a.key('Enter'); await a.type('Middle.'); await a.key('Enter'); await a.type('End.'); await sleep(900);
const pageId = await a.js('page.id');
await b.js(`location.hash = '#/page/${pageId}'`); await b.until(`window.page?.id === '${pageId}' && page.view.state.doc.textContent.includes('End.')`, 'the page on the other device', 6000);
await b.send('Emulation.setCPUThrottlingRate', { rate: 4 });   // closer to an iPad than a laptop is

// Types and deletes words in the page for a while. A word is «L12» or «I12», so it can be counted.
const work = (who, ms) => `(() => {
  const S = page.view.state.selection.constructor, made = [], gone = [], end = Date.now() + ${ms};
  window.stress = { made, gone, done: false };
  const safe = (text) => { const out = []; let open = 0; for (let i = 0; i <= text.length; i++) { if (!open && (i === 0 || ' ».'.includes(text[i - 1]))) out.push(i); if (text[i] === '«') open++; if (text[i] === '»') open--; } return out; };
  const lines = () => { const out = []; page.view.state.doc.descendants((n, pos) => { if (n.isTextblock) { out.push({ n, pos }); return false; } }); return out; };
  const pick = list => list[Math.floor(Math.random() * list.length)];
  const step = () => {
    if (Date.now() > end) { window.stress.done = true; return; }
    const view = page.view, s = view.state, all = lines(), r = Math.random();
    // Often the same line on both, the hardest case
    const line = Math.random() < 0.5 ? all[0] : pick(all), text = line.n.textContent, at = line.pos + 1 + pick(safe(text));
    if (r < 0.12 && made.length > gone.length) {
      const mine = made.filter(w => !gone.includes(w)), w = pick(mine);
      let from = -1; s.doc.descendants((n, pos) => { if (n.isText && from < 0) { const i = n.text.indexOf(w); if (i >= 0) from = pos + i; } });
      if (from >= 0) { view.dispatch(s.tr.delete(from, from + w.length)); gone.push(w); }
    } else if (r < 0.2) {
      const tr = s.tr.split(at); view.dispatch(tr.setSelection(S.near(tr.doc.resolve(at + 1))));
    } else {
      const w = '«${who}' + made.length + '»';
      const tr = s.tr.insertText(w + ' ', at);
      view.dispatch(tr.setSelection(S.near(tr.doc.resolve(at + w.length + 1))));
      made.push(w);
    }
    setTimeout(step, 60 + Math.random() * 300);
  };
  step();
})()`;
const SECONDS = Number(process.env.TOGETHER_SECONDS ?? 25);
await Promise.all([a.js(work('L', SECONDS * 1000)), b.js(work('I', SECONDS * 1000))]);
await Promise.all([a.until('stress.done', 'the laptop done', SECONDS * 1000 + 5000), b.until('stress.done', 'the iPad done', SECONDS * 1000 + 5000)]);
await b.send('Emulation.setCPUThrottlingRate', { rate: 1 });
const text = c => c.js('page.view.state.doc.textContent');
const same = async () => await text(a) === await text(b) && await a.js('JSON.stringify(page.view.state.doc.toJSON())') === await b.js('JSON.stringify(page.view.state.doc.toJSON())');
let ok = false;
for (const until = Date.now() + 20_000; Date.now() < until && !ok; await sleep(500)) ok = await same();
const [ta, tb] = [await text(a), await text(b)];
t.ok('both end with the same page', ok, `\n    laptop: ${ta.slice(0, 400)}\n    iPad:   ${tb.slice(0, 400)}`);
const madeA = await a.js('stress'), madeB = await b.js('stress');
const count = (s, w) => s.split(w).length - 1;
for (const [who, m, s] of [['laptop', madeA, ta], ['iPad', madeB, tb]]) {
  const kept = m.made.filter(w => !m.gone.includes(w));
  const lost = kept.filter(w => !count(ta, w) || !count(tb, w)), twice = kept.filter(w => count(ta, w) > 1 || count(tb, w) > 1), back = m.gone.filter(w => count(ta, w) || count(tb, w));
  t.ok(`every word typed on the ${who} is on both (${kept.length} words)`, !lost.length, lost.join(' '));
  t.ok(`and only once`, !twice.length, twice.join(' '));
  t.ok(`words deleted on the ${who} stay deleted (${m.gone.length})`, !back.length, back.join(' '));
  void s;
}
t.ok('the start, middle and end lines are still there', ['Start.', 'Middle.', 'End.'].every(w => count(ta, w) === 1), ta.slice(0, 200));
// It is saved too: opening the page again shows the same
await sleep(1500);
await a.js('location.reload()'); await a.until(`window.page?.id === '${pageId}'`, 'the page again', 15000); await sleep(500);
t.ok('and the same page is saved', await text(a) === ta, (await text(a)).slice(0, 200));

/* ---------- handwriting in the same block at once ---------- */
const strokesIn = c => c.js(`(() => { const out = []; page.view.state.doc.descendants(n => { if (n.type.name === 'ink') out.push(...n.attrs.strokes.map(s => s.id)); }); layer.areas.forEach(r => { if (r.kind === 'jot' || r.kind === 'side') out.push(...r.strokes.map(s => s.id)); }); return out.sort(); })()`);
const top = c => c.js(`(() => { page.view.dom.firstElementChild.scrollIntoView({ block: 'center' }); const r = page.view.dom.firstElementChild.getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; })()`);
await a.js(`(() => { const s = page.view.state, ink = s.schema.nodes.ink; page.view.dispatch(s.tr.insert(0, ink.create({ id: crypto.randomUUID(), strokes: [{ id: crypto.randomUUID(), page: '', order: 0, pen: 'ball', color: '#1f3a8a', size: 1.3, pts: Float32Array.from([10, 10, 1.2, 20, 12, 1.2, 30, 14, 1.2]) }], h: 320 }))); })()`);
// What each side has, when something doesn't arrive
const state = c => c.js(`JSON.stringify({ sync: document.querySelector('.sync-state')?.textContent, shared: page.shared.shared(), lead: page.shared.lead, followers: [...page.shared.followers.keys()], first: page.view.state.doc.firstChild.type.name, text: page.view.state.doc.textContent.length, dirty: page.dirty })`);
await b.until(`page.view.state.doc.firstChild.type.name === 'ink'`, 'the handwriting block on the iPad', 8000).catch(async e => { console.log('laptop', await state(a), '\niPad', await state(b)); await sleep(8000); console.log('8 s later: laptop', await state(a), '\niPad', await state(b)); throw e; });
for (const c of [a, b]) {
  await c.click('In the page').catch(() => {});
  const [x, y, w] = await top(c);
  await c.draw(c.line(x + w - 80, y + 40, x + w - 50, y + 40), 80); await sleep(250);   // the first touch brings the pens
  await c.click('Ballpoint').catch(() => {}); await sleep(100);
  if (await c.js(`!!document.querySelector('.options')`)) { await c.key('Escape'); await sleep(100); }   // a tap on the chosen pen opens its settings
}
await sleep(1500);
const before = await strokesIn(a);
const [ax, ay] = await top(a), [bx, by] = await top(b);
const write = (c, x, y, n) => (async () => { for (let i = 0; i < n; i++) { await c.draw(u => [x + 40 + i * 45 + 30 * u, y + 20 * Math.sin(u * 8)], 160); await sleep(120); } })();
await Promise.all([write(a, ax, ay + 110, 6), write(b, bx, by + 220, 6)]);
let inks = false;
for (const until = Date.now() + 15_000; Date.now() < until && !inks; await sleep(400)) inks = JSON.stringify(await strokesIn(a)) === JSON.stringify(await strokesIn(b)) && (await strokesIn(a)).length >= before.length + 12;
const [ia, ib] = [await strokesIn(a), await strokesIn(b)];
t.ok('strokes written in the same block on both at once are all kept, on both', inks, `before ${before.length}, laptop ${ia.length}, iPad ${ib.length}`);
t.ok('and none is doubled', new Set(ia).size === ia.length && ia.length === before.length + 12, `${ia.length} strokes, ${new Set(ia).size} different`);
await a.shot('together-ink.png'); await b.shot('together-ink-ipad.png');

/* ---------- typing on one while writing on the other ---------- */
const before2 = (await strokesIn(a)).length, words = await text(a);
await a.js(`(() => { const s = page.view.state, S = s.selection.constructor; page.view.dispatch(s.tr.setSelection(S.atEnd(s.doc))); })()`);
await Promise.all([a.js(work('T', 6000)), write(b, bx, by + 160, 6)]);
await a.until('stress.done', 'the laptop done', 12000);
let both2 = false;
for (const until = Date.now() + 15_000; Date.now() < until && !both2; await sleep(400)) both2 = await text(a) === await text(b) && JSON.stringify(await strokesIn(a)) === JSON.stringify(await strokesIn(b)) && (await strokesIn(a)).length === before2 + 6;
const tt = await text(b), m2 = await a.js('stress'), kept2 = m2.made.filter(w => !m2.gone.includes(w));
t.ok('typing on the laptop while writing on the iPad: both kept, on both', both2 && kept2.every(w => count(tt, w) === 1) && m2.gone.every(w => !count(tt, w)), `${(await strokesIn(a)).length} vs ${(await strokesIn(b)).length} strokes, wanted ${before2 + 6}; ${kept2.filter(w => count(tt, w) !== 1).join(' ')}`);
t.ok('and the words from before are all still there', [...words.matchAll(/«[LI]\d+»/g)].every(([w]) => count(tt, w) === 1));

const failed = t.done([...a.errors, ...b.errors]);
await Promise.all([a.close(), b.close()]); server.stop();
process.exit(failed ? 1 : 0);
