// The library on the left, with a finger and with a mouse: a press lights up the whole row, folders grow open, and names have room.
import { checks, open, sleep } from './chrome.mjs';
const t = checks('sidebar'), url = process.argv[2];
const NAMES = [['iut', 'IUT-7th', null], ['toc', 'TOC', 'iut'], ['dm', 'DM', 'iut'], ['res', 'Research', null], ['c3', 'Chapter_3', 'dm', 'page'], ['pre', '03Preprocessing', 'dm', 'notebook'], ['c6', 'Chapter_6', 'dm', 'page'], ['fp', '06FPBasic', 'dm', 'notebook']];
async function start(options) {
  const c = await open(url, options);
  await c.js(`(async () => {
    const db = await new Promise(r => { const q = indexedDB.open('interleaf'); q.onsuccess = () => r(q.result); }), tx = db.transaction('items', 'readwrite'), now = Date.now();
    ${JSON.stringify(NAMES)}.forEach(([id, title, parent, kind], i) => tx.objectStore('items').put({ id, title, parent, kind: kind ?? 'folder', order: i + 1, created: now, updated: now }));
    await new Promise(r => { tx.oncomplete = r; }); db.close(); localStorage.setItem('open', '["iut"]'); localStorage.setItem('sidebar', 'shown'); location.hash = '#/folder/dm'; location.reload();
  })()`);
  await sleep(300); await c.until(`document.querySelectorAll('.tree-row').length === 4`, 'the folders'); await sleep(300);
  return c;
}
const row = n => `[...document.querySelectorAll('.tree-row')].find(r => r.querySelector('a').textContent === ${JSON.stringify(n)})`;
const look = (c, n, part = '') => c.js(`getComputedStyle(${row(n)}${part && `.querySelector('${part}')`}).backgroundColor`), NONE = 'rgba(0, 0, 0, 0)';
const middle = (c, n, part) => c.js(`(() => { const r = ${row(n)}.querySelector('${part}').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
const names = c => c.js(`[...document.querySelectorAll('.tree-row a')].map(a => a.textContent).join()`);

{ const c = await start({ dark: true });
  process.on('uncaughtException', async e => { console.log(e.stack); await c.shot('sidebar-failed.png'); t.done(c.errors); process.exit(1); });
  await c.shot('sidebar-1.png');
  const plain = await look(c, 'DM');
  for (const part of ['a', '.twist']) {
    // Chrome does not say that a made-up touch presses something, so the mouse does it here.
    const at = await middle(c, 'DM', part); await c.mouse('mousePressed', ...at); await sleep(120);
    t.ok(`a finger on ${part === 'a' ? 'the name' : 'the arrow'} lights up the row as a whole`, await look(c, 'DM', part) === NONE && await look(c, 'DM') !== plain, `${await look(c, 'DM', part)} in ${await look(c, 'DM')}, before ${plain}`);
    if (part === '.twist') await c.shot('sidebar-2-pressed.png');
    await c.mouse('mouseReleased', ...at); await sleep(40); if (part === '.twist') await c.shot('sidebar-3-opening.png'); await sleep(350);
  }
  t.ok('the arrow opens the folder', await names(c) === 'IUT-7th,TOC,DM,Chapter_3,03Preprocessing,Chapter_6,06FPBasic,Research', await names(c));
  t.ok('afterwards nothing moves any more', !await c.js(`document.querySelector('.unfolds, .folds')`) && await c.js(`[...document.querySelectorAll('.tree-row')].every(r => r.offsetHeight === 44)`), await c.js(`[...document.querySelectorAll('.tree-row')].map(r => r.offsetHeight).join()`));
  t.ok('every name can be read', await c.js(`[...document.querySelectorAll('.tree-row a > span:last-child')].every(s => s.scrollWidth <= s.clientWidth)`));
  t.ok('only the open row has buttons', await c.js(`[...document.querySelectorAll('.tree-row .more')].filter(b => b.checkVisibility()).map(b => b.closest('.tree-row').querySelector('a').textContent).join()`) === 'DM,DM');
  await c.shot('sidebar-4-open.png');
  // Holding a finger on another row opens its menu, and shows whose it is.
  await c.touchAt('touchStart', await middle(c, 'Chapter_6', 'a')); await sleep(650); await c.touchAt('touchEnd'); await sleep(250);
  t.ok('a long press on any row opens its menu, chooses nothing in it, and the row stays lit', await c.js(`!!document.querySelector('.popover.menu') && !document.querySelector('.pins') && ${row('Chapter_6')}.classList.contains('menu-open')`) && await look(c, 'Chapter_6') !== NONE && await c.js('location.hash') === '#/folder/dm', await c.js('location.hash'));
  await c.shot('sidebar-5-menu.png');
  t.ok('the menu does not cover the row', await c.js(`(() => { const m = document.querySelector('.popover.menu').getBoundingClientRect(), r = ${row('Chapter_6')}.getBoundingClientRect(); return m.left >= r.right || m.top >= r.bottom || m.bottom <= r.top; })()`));
  { const p = await c.js(`(() => { const r = [...document.querySelectorAll('.popover.menu button')].find(b => b.textContent.startsWith('Pin')).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`); await c.touchAt('touchStart', p); await sleep(60); await c.touchAt('touchEnd'); await sleep(300); }
  t.ok('the next tap in the menu counts', await c.js(`document.querySelector('.pins')?.textContent`) === 'Chapter_6');
  t.ok('what is pinned takes only the room it needs', await c.js(`document.querySelector('.pins').offsetHeight <= 46`), await c.js(`document.querySelector('.pins').offsetHeight`));
  await c.shot('sidebar-5-pinned.png');
  t.ok('closed again, it is not', await look(c, 'Chapter_6') === NONE);
  await c.touchAt('touchStart', await middle(c, 'DM', '.twist')); await sleep(60); await c.touchAt('touchEnd'); await sleep(400);
  t.ok('the arrow closes the folder', await names(c) === 'Chapter_6,IUT-7th,TOC,DM,Research', await names(c));
  await c.touchAt('touchStart', await middle(c, 'TOC', 'a')); await sleep(60); await c.touchAt('touchEnd'); await sleep(300);
  t.ok('a tap on a name goes there', await c.js('location.hash') === '#/folder/toc' && await look(c, 'TOC') !== NONE && await look(c, 'DM') === NONE);
  // Quick taps: it ends as the last one says.
  for (let i = 0; i < 3; i++) { await c.touchAt('touchStart', await middle(c, 'DM', '.twist')); await c.touchAt('touchEnd'); await sleep(50); } await sleep(400);
  t.ok('three quick taps on the arrow leave it open', (await names(c)).includes('Chapter_3') && !await c.js(`document.querySelector('.unfolds, .folds')`), await names(c));
  t.errors ??= []; t.errors.push(...c.errors); await c.close(); }
{ const c = await start({ touch: false });
  t.ok('with a mouse, rows are small and their buttons wait for the mouse', await c.js(`${row('Research')}.offsetHeight === 32 && getComputedStyle(${row('Research')}.querySelector('.more')).opacity === '0' && ${row('Research')}.querySelector('.more').checkVisibility()`));
  await c.mouse('mouseMoved', ...await middle(c, 'Research', 'a'), { buttons: 0 }); await sleep(100);
  t.ok('and show under it', await c.js(`getComputedStyle(${row('Research')}.querySelector('.more')).opacity`) === '1');
  await c.shot('sidebar-6-mouse.png');
  t.done([...t.errors ?? [], ...c.errors]); await c.close(); }
