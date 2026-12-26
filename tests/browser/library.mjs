// Folders, names, moving, pages, paper and search.
import { checks, open, sleep } from './chrome.mjs';
const c = await open(process.argv[2]), t = checks('library');
const seen = text => c.js(`document.querySelector('#root').innerText.includes(${JSON.stringify(text)})`);
t.ok('no Home Screen note outside Safari', !await seen('Add Inkove to your Home Screen'));
await c.shot('7-empty.png');
await c.click('New folder'); await c.until(`document.querySelector('dialog[open] input')`, 'the question'); await sleep(200);
// Every kind of box to type in has the app's own look: one that the styles leave out is small and grey, with the browser's ring.
const boxes = await c.js(`(() => { const form = document.querySelector('dialog form'), first = form.querySelector('input'), look = e => { const s = getComputedStyle(e); return [e.offsetWidth === form.clientWidth, s.height, s.borderRadius, s.backgroundColor, s.outlineStyle, s.appearance].join(); };
  return [look(first), ...['', 'text', 'password', 'search'].map(kind => { const e = document.createElement('input'); if (kind) e.type = kind; form.append(e); const l = look(e); e.remove(); return l; })]; })()`);
t.ok('the box in a question has the look of the app, for a password too', new Set(boxes).size === 1 && boxes[0].startsWith('true,42px,8px,') && boxes[0].endsWith('none,none'), boxes.join(' | '));
await c.shot('7-new-folder.png');
await c.type('Physics'); await c.key('Enter'); await sleep(150);
t.ok('a folder can be made', await seen('Physics'));
await c.js(`document.querySelector('.shelf-grid .is-folder a').click()`); await sleep(150);
t.ok('the folder opens', await c.js(`document.querySelector('h1').textContent`) === 'Physics');
await c.click('New folder'); await c.type('Lab'); await c.key('Enter'); await sleep(100);
await c.click('New notebook');
await c.until('window.doc', 'the new notebook'); await sleep(200);
await c.click('Notebook name'); await c.type('পদার্থবিজ্ঞান Week 1'); await c.key('Enter'); await sleep(150);
t.ok('naming works, in Bangla too', await c.js(`document.querySelector('.name').value`) === 'পদার্থবিজ্ঞান Week 1');
await c.until('doc.ink(doc.pages[0].id)'); await c.draw(u => [500 + 260 * u, 220 + 26 * Math.sin(u * 14)], 300); await sleep(100);

// Tool options open on a second tap and close on a third
await c.click('Ballpoint'); const opened = await c.js(`!!document.querySelector('.options')`); await c.click('Ballpoint');
t.ok('tapping the chosen pen again opens and closes its options', opened && !await c.js(`!!document.querySelector('.options')`));
await c.click('Ballpoint'); await c.click('Thickness 4 of 5'); await c.click('Colour #15803d'); await c.click('Add to favourites'); await c.key('Escape');
t.ok('a pen can be changed and saved as a favourite', await c.js(`(() => { const t = JSON.parse(localStorage.tools); return t.pens.ball.size === 2.7 && t.pens.ball.color === '#15803d' && t.favourites.length === 1; })()`), await c.js('localStorage.tools'));

// Pages and paper
await c.js(`document.querySelector('.add-page').click()`); await sleep(400);
t.ok('a page can be added', await c.js('doc.pages.length') === 2);
await c.js('surface.goTo(0)'); await sleep(350);
await c.click('Paper'); await c.click('Grid'); await c.click('Cream');
t.ok('paper changes on this page only', await c.js('JSON.stringify(doc.pages.map(p => p.paper.pattern + p.paper.color))') === '["gridcream","linedwhite"]', await c.js('JSON.stringify(doc.pages.map(p => p.paper))'));
await c.shot('8-paper.png'); await c.key('Escape');
await c.click('Pages'); await sleep(500); await c.shot('9-pages.png');
const ids = () => c.js('doc.pages.map(p => p.id).join()'), order = await ids();
const thumb = i => c.center(`(document.querySelectorAll('.overview .sheet-button')[${i}])`);
const [p, q] = [await thumb(0), await thumb(1)];
await c.draw(c.line(...p, q[0] + 20, q[1]), 260, { pointer: c.mouse }); await sleep(150);
t.ok('dragging reorders pages', await ids() === order.split(',').reverse().join(), await ids());
t.ok('the ink stays with its page', await c.js('doc.pages[1].paper.pattern') === 'grid');
await c.click('Actions for page 2'); await c.click('Duplicate'); await sleep(200);
t.ok('a page can be copied', await c.js('doc.pages.length') === 3);
await c.click('Actions for page 1'); await c.click('Delete page'); await sleep(200);
t.ok('a page can be deleted', await c.js('doc.pages.length') === 2);
await c.js(`document.querySelector('.toast button').click()`); await sleep(200);
t.ok('and brought back', await c.js('doc.pages.length') === 3);
await c.click('Close pages');

// Library again
await c.click('All notes'); await sleep(200);
await c.click('Actions for Physics'); await c.click('Rename'); await sleep(80); await c.type('Physics 2'); await c.key('Enter'); await sleep(120);
t.ok('a folder can be renamed', await seen('Physics 2'));
await c.click('New notebook'); await sleep(300); await c.click('All notes'); await sleep(200);
await c.click('Actions for Untitled'); await c.click('Move to…'); await sleep(80); await c.shot('10-move.png'); await c.click('Physics 2'); await sleep(200);
t.ok('a notebook can be moved into a folder', !await c.js(`!!document.querySelector('.shelf-grid li:not(.is-folder)')`));
await c.js(`document.querySelector('.shelf-grid .is-folder a').click()`); await sleep(500); await c.shot('11-folder.png');
t.ok('both notebooks are in the folder', await c.js(`document.querySelectorAll('.shelf-grid li:not(.is-folder)').length`) === 2);
await c.key('k', 2); await sleep(100); await c.type('week'); await sleep(100);
t.ok('search finds by name', await c.js(`document.querySelectorAll('dialog .picker button').length`) === 1); await c.shot('12-search.png');
await c.key('Enter'); await sleep(300);
t.ok('Enter opens the result', await c.js(`document.querySelector('.name')?.value`) === 'পদার্থবিজ্ঞান Week 1');

const failed = t.done(c.errors); await c.close(); process.exit(failed ? 1 : 0);
