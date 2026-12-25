// The headings of a typed page at its right edge: they show when pointed at or tapped, and lead there.
import { checks, open, sleep } from './chrome.mjs';
const c = await open(process.argv[2], { width: 1366, height: 860 }), t = checks('outline');
process.on('uncaughtException', async e => { console.log(e.stack); await c.shot('outline-failed.png'); t.done(c.errors); process.exit(1); });
const set = md => c.js(`(() => { const v = page.view; v.dispatch(v.state.tr.delete(0, v.state.doc.content.size)); page.focus(); const d = new DataTransfer(); d.setData('text/plain', ${JSON.stringify(md)}); v.dom.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); })()`);
const words = 'Some words to read here, and then some more of them. '.repeat(14);
const part = h => `${h}\n\n${Array.from({ length: 6 }, () => words).join('\n\n')}`;
const hover = (x, y) => c.mouse('mouseMoved', x, y, { button: 'none', buttons: 0 });
const lines = () => c.js(`[...document.querySelectorAll('.outline-lines i')].map(i => i.className.replace(' here', ''))`);
const listed = () => c.js(`[...document.querySelectorAll('.outline-list button')].map(b => b.textContent)`);
const entry = name => `([...document.querySelectorAll('.outline-list button')].find(b => b.textContent === ${JSON.stringify(name)}))`;
/** How far below the top of the page on the screen a heading is. */
const from = (tag, name) => c.js(`(() => { const h = [...document.querySelectorAll('.typed ${tag}')].find(h => h.textContent === ${JSON.stringify(name)}), s = document.querySelector('.text-scroll'); return Math.round(h.getBoundingClientRect().top - s.getBoundingClientRect().top); })()`);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

await c.click('New page'); await c.until('window.page', 'a page'); await sleep(200);
await set(`${part('# Chapter one')}\n\n${part('## Key terms')}\n\n${part('### A detail')}\n\n${part('# Chapter two')}`); await sleep(400);
t.ok('a line for each heading at the right edge, shorter for smaller ones', same(await lines(), ['l1', 'l2', 'l3', 'l1']), JSON.stringify(await lines()));
const r = await c.js(`(() => { const o = document.querySelector('.outline-lines').getBoundingClientRect(), b = document.querySelector('.text-body').getBoundingClientRect(); return { left: o.left, body: b.right }; })()`);
t.ok('in the space beside the text, never over what the pen writes on', r.left >= r.body, JSON.stringify(r));

// With the mouse
const at = await c.center('.outline-lines');
await hover(at[0], at[1]); await sleep(150);
t.ok('pointing at it shows the headings', same(await listed(), ['Chapter one', 'Key terms', 'A detail', 'Chapter two']), JSON.stringify(await listed()));
const p = await c.center(entry('Chapter two'));
await hover(p[0], p[1]); await c.mouse('mousePressed', p[0], p[1]); await c.mouse('mouseReleased', p[0], p[1]); await sleep(900);
const top = await from('h1', 'Chapter two');
t.ok('a click goes to that heading', top >= 0 && top < 60, top);
t.ok('the heading the page is at stands out', await c.js(`document.querySelector('.outline-list .here')?.textContent`) === 'Chapter two');
await hover(300, 420); await sleep(400);
t.ok('it folds away when the pointer leaves', !await c.js(`!!document.querySelector('.outline-list')`) && await c.js(`!!document.querySelector('.outline-lines')`));
t.ok('and its line stands out', await c.js(`[...document.querySelectorAll('.outline-lines i')].findIndex(i => i.classList.contains('here'))`) === 3);
await c.js(`document.querySelector('.text-scroll').scrollTo({ top: 0 })`); await sleep(300);
t.ok('scrolling back changes which one stands out', await c.js(`[...document.querySelectorAll('.outline-lines i')].findIndex(i => i.classList.contains('here'))`) < 1);

// With a finger
const lp = await c.center('.outline-lines');
await c.touchAt('touchStart', lp); await c.touchAt('touchEnd'); await sleep(250);
t.ok('a tap shows the headings', await c.js(`!!document.querySelector('.outline-list')`));
const kp = await c.center(entry('Key terms'));
await c.touchAt('touchStart', kp); await c.touchAt('touchEnd'); await sleep(900);
const kt = await from('h2', 'Key terms');
t.ok('a tap on one goes there and folds them away', !await c.js(`!!document.querySelector('.outline-list')`) && kt >= 0 && kt < 60, kt);
await c.touchAt('touchStart', lp); await c.touchAt('touchEnd'); await sleep(250);
await c.touchAt('touchStart', [300, 420]); await c.touchAt('touchEnd'); await sleep(250);
t.ok('a tap somewhere else folds them away', !await c.js(`!!document.querySelector('.outline-list')`));

// What is inside a closed toggle can't be gone to
await c.js(`(() => { const v = page.view, s = v.state.schema, text = t => [{ type: 'text', text: t }];
  v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, s.nodeFromJSON({ type: 'doc', content: [
    { type: 'heading', attrs: { level: 1 }, content: text('Top') }, { type: 'paragraph', content: text('words') },
    { type: 'toggle', attrs: { open: false }, content: [{ type: 'toggle_title', attrs: { level: 2 }, content: text('Folded part') }, { type: 'heading', attrs: { level: 3 }, content: text('Inside it') }] },
  ] }).content)); })()`); await sleep(300);
await hover(at[0], at[1] - 40); await sleep(100); const ap = await c.center('.outline-lines'); await hover(ap[0], ap[1]); await sleep(150);
t.ok('a toggle heading is there, and not what its closed toggle hides', same(await listed(), ['Top', 'Folded part']), JSON.stringify(await listed()));
await c.js(`(() => { const v = page.view; let at = -1; v.state.doc.forEach((n, pos) => { if (n.type.name === 'toggle') at = pos; }); v.dispatch(v.state.tr.setNodeMarkup(at, null, { open: true })); })()`); await sleep(200);
t.ok('once it is open, what is inside it is there too', same(await listed(), ['Top', 'Folded part', 'Inside it']), JSON.stringify(await listed()));
await hover(300, 420); await sleep(400);

// Not for a page with one heading, nor where there is no room beside the text
await set('# Only one\n\nwords'); await sleep(300);
t.ok('not with only one heading', !await c.js(`!!document.querySelector('.outline')`));
await set(`${part('# One')}\n\n${part('# Two')}`); await sleep(300);
t.ok('back with two', await c.js(`!!document.querySelector('.outline-lines')`));
await c.send('Emulation.setDeviceMetricsOverride', { width: 820, height: 1180, deviceScaleFactor: 2, mobile: false }); await sleep(600);
t.ok('not where there is no room beside the text', !await c.js(`!!document.querySelector('.outline')`));
const failed = t.done(c.errors); await c.close(); process.exit(failed ? 1 : 0);
