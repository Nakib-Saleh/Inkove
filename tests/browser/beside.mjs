// Side by side: a typed page with its own notebook beside it. On a wide screen they share it, with a line that can be moved;
// narrower, the notebook slides over. What the lasso chooses in the notebook goes into the page, live. Keys go to the side used last.
import { checks, open, sleep } from './chrome.mjs';
const url = process.argv[2], c = await open(url), t = checks('beside');
const fail = async e => { console.log(e.stack); await c.shot('beside-failed.png'); t.done(c.errors); await c.close(); process.exit(1); };
process.on('uncaughtException', fail); process.on('unhandledRejection', fail);
const rect = sel => c.js(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height, cx: r.left + r.width / 2, cy: r.top + r.height / 2 }; })()`);
const wave = (x, y, w = 140) => u => [x + w * u, y + 9 * Math.sin(u * 30)];
const press = async (x, y) => { await c.mouse('mousePressed', x, y); await c.mouse('mouseReleased', x, y); await sleep(80); };
const wins = () => c.js(`layer.areas.filter(a => a.win).length`);

/* ---------- a page, and its notebook beside it ---------- */
await c.click('New page'); await c.until('window.page && window.layer?.view', 'a page'); await sleep(100);
await c.type('Waves'); await c.key('Enter');
for (let i = 0; i < 6; i++) { await c.type(`Line ${i}`); await c.key('Enter'); }
const typed = await c.js('location.hash'), id = typed.split('/')[2], editor = await c.js(`window.first = page, 1`);
await c.click('Its notebook beside');
await c.until(`location.hash.includes('/with/') && window.surface && document.querySelector('.book-pane .surface canvas')`, 'the notebook beside', 8000); await sleep(500);
const book = await c.js(`location.hash.split('/')[4]`);
t.ok('the page gets a notebook of its own, beside it', !!book && editor === 1 && await c.js(`doc.id`) === book, await c.js('location.hash'));
t.ok('it has the name of the page, and is inside it', (await c.js(`document.querySelector('.book-pane .crumbs').textContent`)).includes('Waves'), await c.js(`document.querySelector('.book-pane .crumbs').textContent`));
t.ok('the page is the same, not opened again', await c.js(`window.first === page`));
const p = await rect('.page-pane'), n = await rect('.book-pane'), m = await rect('main');
t.ok('on a wide screen they share it, half each', Math.abs(p.w - n.w) < 4 && Math.abs(p.w + n.w - m.w) < 2, `${p.w} ${n.w} ${m.w}`);
t.ok('both have their bars', await c.js(`!!document.querySelector('.page-pane .topbar') && !!document.querySelector('.book-pane .topbar')`));
t.ok('the button on the page shows it is open', await c.js(`document.querySelector('[aria-label="Close the notebook beside"]')?.getAttribute('aria-pressed') === 'true'`));
t.ok('nothing sticks out', await c.js(`document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('.topbar button')].filter(e => e.offsetParent).every(e => { const r = e.getBoundingClientRect(); return r.right <= innerWidth + 1; })`));
await c.shot('beside-wide.png');

/* ---------- writing in the notebook, and putting it into the page ---------- */
await c.js(`(() => { page.focus(); page.end(); })()`); await sleep(60);
const s = await rect('.book-pane .surface');
await c.draw(wave(s.x + 80, s.y + 140), 200); await sleep(200);
await c.draw(wave(s.x + 80, s.y + 175), 200); await sleep(300);
t.ok('the pen writes in the notebook', await c.js(`doc.ink(doc.pages[0].id)?.length`) === 2);
await c.click('Select with lasso');
await c.draw(u => [s.x + 150 + 120 * Math.cos(u * 6.4), s.y + 160 + 50 * Math.sin(u * 6.4)], 220); await sleep(200);
t.ok('the lasso chooses it', await c.js(`!!document.querySelector('.book-pane .selbar')`));
t.ok('with "Put in the page" in its bar', await c.js(`!!document.querySelector('.book-pane .selbar [aria-label="Put in the page"]')`));
// Keys go to the side used last: Escape after a tap on the page does not let go of the notebook's choice.
const q = await rect('.page-pane .ProseMirror'); await press(q.x + 40, q.y + q.h - 8);
await c.key('Escape'); await sleep(100);
t.ok('keys after a tap on the page are not for the notebook', await c.js(`!!document.querySelector('.book-pane .selbar')`));
// On an empty part of the bar, near its right end: the faded quick colours and sizes are buttons too, and take back the pen.
{ const [x, y] = await c.js(`(() => { const bar = document.querySelector('.book-pane .topbar'), r = bar.getBoundingClientRect();
  for (let y = r.top + 8; y < r.bottom; y += 10) for (let x = r.right - 6; x > r.left; x -= 10) { const e = document.elementFromPoint(x, y); if (e && bar.contains(e) && !e.closest('button, a, input')) return [x, y]; } })()`);
  await press(x, y); } await c.key('Escape'); await sleep(100);
t.ok('after a tap on its own bar they are', await c.js(`!document.querySelector('.book-pane .selbar')`));
await c.draw(u => [s.x + 150 + 120 * Math.cos(u * 6.4), s.y + 160 + 50 * Math.sin(u * 6.4)], 220); await sleep(200);
await press(q.x + 40, q.y + q.h - 8);
const before = await wins();
await c.click('Put in the page'); await c.until(`layer.areas.some(a => a.win)`, 'a window in the page', 5000); await sleep(400);
t.ok('it goes into the page as a window', await wins() === before + 1);
t.ok('onto that part of the notebook page', await c.js(`(() => { const w = layer.areas.find(a => a.win).win; return w.doc.id === ${JSON.stringify(book)} && w.win.area.x1 - w.win.area.x0 < 400; })()`), await c.js(`JSON.stringify(layer.areas.find(a => a.win).win.win)`));
t.ok('and the notebook lets go of it', await c.js(`!document.querySelector('.book-pane .selbar')`));
await c.shot('beside-put.png');
await c.js(`document.querySelector('.page-pane [aria-label="Undo"]').click()`); await sleep(300);
t.ok('one undo in the page takes the window away, and only it', await wins() === before && (await c.js(`page.view.state.doc.textContent`)).includes('Line 5'), await c.js(`page.view.state.doc.textContent`));
// Dragging across: ink chosen in the notebook and let go over the page goes in where it was let go, and stays in the notebook.
// The lasso is still the tool: pressing it again would open its choices.
if (!await c.js(`document.querySelector('.book-pane [aria-label="Select with lasso"]')?.getAttribute('aria-pressed') === 'true'`)) await c.click('Select with lasso');
await c.draw(u => [s.x + 150 + 120 * Math.cos(u * 6.4), s.y + 160 + 50 * Math.sin(u * 6.4)], 220); await sleep(200);
const kept = await c.js(`JSON.stringify(doc.ink(doc.pages[0].id).map(i => Array.from(i.rec.pts.slice(0, 4))))`);
const to = await c.js(`(() => { const r = [...page.view.dom.children].find(e => e.textContent === 'Line 2').getBoundingClientRect(); return { x: r.left + 60, y: r.top + r.height / 2 }; })()`);
await c.draw(u => [s.x + 150 + (to.x - s.x - 150) * u, s.y + 158 + (to.y - s.y - 158) * u], 400, { hold: 0 }); await sleep(100);
await c.until(`layer.areas.some(a => a.win)`, 'a window from the drag', 5000); await sleep(400);
const order = await c.js(`(() => { const out = []; page.view.state.doc.forEach(n => out.push(n.type.name === 'page' ? 'window' : n.textContent)); return out.join('|'); })()`);
t.ok('dragging it across puts it in the page where it is let go', order.startsWith('Line 0|Line 1|Line 2|window|Line 3'), order);
t.ok('and it stays in the notebook as it was', await c.js(`JSON.stringify(doc.ink(doc.pages[0].id).map(i => Array.from(i.rec.pts.slice(0, 4))))`) === kept);
t.ok('the page is not outlined any more', await c.js(`!document.querySelector('.drop-here')`));
await c.js(`document.querySelector('.page-pane [aria-label="Undo"]').click()`); await sleep(300);

/* ---------- the line between them ---------- */
const d = await rect('.divider');
await c.mouse('mousePressed', d.cx, d.cy + 100); for (let i = 1; i <= 4; i++) { await c.mouse('mouseMoved', d.cx - 20 * i, d.cy + 100); await sleep(20); }
t.ok('while it is dragged only the line moves', Math.abs((await rect('.page-pane')).w - p.w) < 2 && await c.js(`!!document.querySelector('.divider > i')`));
await c.mouse('mouseReleased', d.cx - 80, d.cy + 100); await sleep(400);
const p2 = await rect('.page-pane');
t.ok('letting go moves it', Math.abs(p.w - p2.w - 80) < 6, `${p.w} ${p2.w}`);
t.ok('and it is kept', Math.abs(Number(await c.js(`localStorage.getItem('split')`)) - p2.w / m.w) < 0.02);
const d2 = await rect('.divider'); await press(d2.cx, d2.cy + 100); await press(d2.cx, d2.cy + 100); await sleep(300);
t.ok('without choosing any text', await c.js(`getSelection().isCollapsed || !getSelection().toString()`));
t.ok('a double tap puts it in the middle', Math.abs((await rect('.page-pane')).w - m.w / 2) < 3, `${(await rect('.page-pane')).w}`);
const d3 = await rect('.divider');
await c.mouse('mousePressed', d3.cx, d3.cy + 100); for (let i = 1; i <= 20; i++) { await c.mouse('mouseMoved', d3.cx + 30 * i, d3.cy + 100); await sleep(10); }
await c.mouse('mouseReleased', d3.cx + 600, d3.cy + 100); await sleep(400);
t.ok('neither side gets too narrow', (await rect('.book-pane')).w >= 300, `${(await rect('.book-pane')).w}`);
t.ok('and dragging it chooses no text', await c.js(`getSelection().type !== 'Range'`));

/* ---------- back ---------- */
await c.js('history.back()'); await c.until(`location.hash === ${JSON.stringify(typed)}`, 'the page alone'); await sleep(300);
t.ok('Back closes the notebook', await c.js(`!document.querySelector('.book-pane, .divider')`));
t.ok('the page stays as it was', await c.js(`window.first === page && !!page.view && (document.querySelector('.page-pane').getBoundingClientRect().width === document.querySelector('main').getBoundingClientRect().width)`));
await c.click('Its notebook beside'); await c.until(`location.hash.includes('/with/')`, 'beside again'); await sleep(400);
t.ok('the same notebook opens again', await c.js(`location.hash.split('/')[4]`) === book);
await c.click('Close the notebook'); await c.until(`location.hash === ${JSON.stringify(typed)}`, 'closed'); await sleep(200);
t.ok('its own button closes it too', true);
// Any notebook can be opened beside the page from its menu in the sidebar.
await c.js(`document.querySelector('.sidebar [aria-label="Open Waves"]')?.click()`); await sleep(200);
await c.js(`[...document.querySelectorAll('.sidebar [aria-label="Actions for Waves"]')].at(-1).click()`); await sleep(150);
await c.click('Open beside this page'); await c.until(`location.hash.includes('/with/')`, 'beside from the sidebar'); await sleep(400);
t.ok('a notebook\'s menu in the sidebar opens it beside the page', await c.js(`location.hash`) === `${typed}/with/${book}`, await c.js('location.hash'));
await c.click('Close the notebook'); await c.until(`location.hash === ${JSON.stringify(typed)}`, 'closed again'); await sleep(200);

/* ---------- an upright iPad: the notebook slides over ---------- */
await c.send('Emulation.setDeviceMetricsOverride', { width: 820, height: 1180, deviceScaleFactor: 2, mobile: false }); await sleep(900);
await c.click('Its notebook beside'); await c.until(`document.querySelector('.book-pane .surface canvas')`, 'the notebook over the page'); await sleep(500);
const nn = await rect('.book-pane');
t.ok('narrower, it slides over part of the page', nn.w >= 0.6 * 820 && nn.w < 820 && Math.abs(nn.x + nn.w - 820) < 2, JSON.stringify(nn));
t.ok('with no line to move', await c.js(`!document.querySelector('.divider') && !!document.querySelector('.pane-shade')`));
t.ok('nothing sticks out', await c.js(`document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('.book-pane .topbar button')].filter(e => e.offsetParent).every(e => e.getBoundingClientRect().right <= innerWidth + 1)`));
await c.shot('beside-over.png');
await press(60, 600); await c.until(`location.hash === ${JSON.stringify(typed)}`, 'closed by a tap on the page');
t.ok('a tap on the page puts it away', true);
await c.click('Its notebook beside'); await c.until(`document.querySelector('.book-pane .topbar')`, 'over again'); await sleep(400);
const bar = await rect('.book-pane .topbar .crumbs');
await c.fingers([u => [bar.x + 10 + 200 * u, bar.cy]], 220);
await sleep(200);
await c.until(`location.hash === ${JSON.stringify(typed)}`, 'closed by a swipe', 3000);
t.ok('a swipe to the right on its bar puts it away', true);

/* ---------- a phone: it covers the page ---------- */
await c.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 780, deviceScaleFactor: 2, mobile: false }); await sleep(400);
await c.click('Its notebook beside'); await c.until(`document.querySelector('.book-pane .topbar')`, 'on a phone'); await sleep(400);
t.ok('on a phone it covers the page', Math.abs((await rect('.book-pane')).w - 390) < 2);
t.ok('nothing sticks out', await c.js(`document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('.book-pane .topbar button')].filter(e => e.offsetParent).every(e => e.getBoundingClientRect().right <= innerWidth + 1)`), await c.js(`[...document.querySelectorAll('.book-pane .topbar button')].filter(e => e.offsetParent && e.getBoundingClientRect().right > innerWidth + 1).map(e => e.getAttribute('aria-label')).join()`));
await c.shot('beside-phone.png');

/* ---------- opened again from the address ---------- */
await c.send('Emulation.setDeviceMetricsOverride', { width: 1180, height: 820, deviceScaleFactor: 2, mobile: false });
await c.js('location.reload()'); await sleep(1500);
await c.until(`document.querySelector('.book-pane .surface canvas') && window.page?.view`, 'both after a reload', 10000);
t.ok('after a reload both are there', await c.js(`location.hash.split('/')[4]`) === book);

/* ---------- the bars at every width ---------- */
// Each side has its own width, so its bar has to fold by that and not by the width of the window.
/** Buttons in a bar that cover each other or the name, or stick out of their side. What scrolls away inside the favourites doesn't count. */
const crowded = () => c.js(`[...document.querySelectorAll('.pane')].flatMap(pane => {
  const side = pane.getBoundingClientRect(), bar = pane.querySelector('.topbar'), all = [...bar.querySelectorAll('button:not(.fav), .favs, .crumbs')].filter(e => { const q = e.closest('.quick'); return !q || e.getBoundingClientRect().top < q.getBoundingClientRect().bottom - 2; }).filter(e => e.offsetParent).map(e => ({ n: e.getAttribute('aria-label') ?? e.className, r: e.getBoundingClientRect() }));
  return all.flatMap((a, i) => [...(a.r.left < side.left - 1 || a.r.right > side.right + 1 ? [a.n + ' sticks out'] : []),
    ...all.slice(i + 1).filter(b => Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left) > 8 && Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top) > 4).map(b => a.n + ' over ' + b.n)]);
})`);
for (const full of [false, true]) {
  if (full) {
    await c.js(`(() => { const k = JSON.parse(localStorage.getItem('tools') ?? '{}'); k.favourites = ['#1f1f1f', '#2563eb', '#d92d20', '#15803d'].map(color => ({ pen: 'ball', color, size: 1.8 })); localStorage.setItem('tools', JSON.stringify(k)); location.reload(); })()`);
    await sleep(1200); await c.until(`document.querySelector('.book-pane .surface canvas') && document.querySelector('.book-pane .favs')`, 'the favourites in the bar', 10000);
  }
  for (const touch of [true, false]) {
    await c.send('Emulation.setTouchEmulationEnabled', { enabled: touch, maxTouchPoints: touch ? 5 : 1 }); const bad = [];
    for (const share of [50, 66, 40]) for (let width = 1000; width <= 1760; width += 40) {
      await c.js(`document.querySelector('main').style.setProperty('--split', '${share}%')`);
      await c.send('Emulation.setDeviceMetricsOverride', { width, height: 820, deviceScaleFactor: 1, mobile: false }); await sleep(45);
      const found = await crowded(); if (found.length) bad.push(`${width} at ${share}%: ${found.join(', ')}`);
      if (share === 50 && [1160, 1440, 1760].includes(width)) await c.shot(`beside-bar-${width}-${touch ? 'touch' : 'mouse'}${full ? '-full' : ''}.png`);
    }
    t.ok(`no buttons cover each other at any width, ${touch ? 'touch' : 'mouse'}${full ? ', with favourites' : ''}`, !bad.length, bad.join(' | '));
  }
}

t.done(c.errors); await c.close();
