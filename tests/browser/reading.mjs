// Read mode: the pen only moves the pages, nothing can change, and it is remembered.
import { checks, open, sleep } from './chrome.mjs';
const url = process.argv[2], c = await open(url), t = checks('reading');
process.on('uncaughtException', e => { console.log(e.stack); t.done(c.errors); process.exit(1); });
const READ = 'Read mode: the pen only scrolls', WRITE = 'Stop reading, and write again';
const strokes = () => c.js('doc.pages.reduce((n, p) => n + (doc.ink(p.id)?.length ?? 0), 0)');
const button = label => c.js(`!!document.querySelector('[aria-label="${label}"]')`);

/* ---------- a notebook ---------- */
await c.click('New notebook'); await c.until('window.doc && window.surface && doc.ink(doc.pages[0].id)', 'a notebook');
await c.js('doc.addPage()'); await sleep(200);
await c.draw(c.line(500, 300, 800, 330), 160); await sleep(250);
t.ok('writing works before read mode', await strokes() === 1);
await c.click(READ); await sleep(150);
await c.shot('reading-notebook.png');
t.ok('read mode hides the pens, undo and pictures', !(await button('Ballpoint')) && !(await button('Undo')) && !(await button('Add a picture')) && await button(WRITE));
const before = await c.js('surface.view.ty');
await c.draw(c.line(600, 600, 620, 250), 200); await sleep(400);
const after = await c.js('surface.view.ty');
t.ok('the pen moves the pages instead of writing', await strokes() === 1 && after < before - 150, JSON.stringify({ before, after }));
await c.js('surface.fit()'); await sleep(300);
await c.key('z', 2); await c.key('Backspace'); await sleep(150);
t.ok('undo and delete keys change nothing', await strokes() === 1);
t.ok('the notebook name cannot be changed', await c.js(`document.querySelector('.name').readOnly`));
await c.click('Pages'); await sleep(200);
t.ok('the pages can be seen, but not moved or deleted', await button('Go to page 1') && !(await button('Add page at the end')) && !(await button('Actions for page 1')));
await c.click('Close pages'); await sleep(100);
const id = await c.js('doc.id');
await c.js('delete window.doc; delete window.surface; location.reload()'); await sleep(500);
await c.until('window.doc && window.surface && doc.ink(doc.pages[0].id)', 'the notebook after reloading');
t.ok('read mode is remembered for the notebook', await c.js(`doc.id === ${JSON.stringify(id)} && surface.reading`) && await button(WRITE));
await c.click(WRITE); await sleep(150);
await c.js('surface.fit()'); await sleep(300);
await c.draw(c.line(500, 380, 800, 400), 160); await sleep(250);
t.ok('after read mode, the pen writes again', await strokes() === 2 && await button('Ballpoint'));

/* ---------- a typed page ---------- */
await c.js('window.page = window.layer = null; location.hash = "#/"'); await sleep(300);
await c.click('New page'); await c.until('window.layer?.view && window.page', 'a page'); await sleep(150);
await c.click('In the page'); await c.js(`document.querySelector('.text-title').focus()`); await c.type('Reading'); await sleep(60);
await c.js(`(() => { page.focus(); const d = new DataTransfer(); d.setData('text/plain', 'One line to read.\\n\\n- [ ] a task\\n\\nAnother line.'); page.view.dom.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); document.activeElement.blur(); })()`); await sleep(250);
const text = () => c.js('page.view.state.doc.toString()'), was = await text();
t.ok('a tick box sits beside its words', await c.js(`(() => { const b = document.querySelector('.check').getBoundingClientRect(), p = document.querySelector('li.task p').getBoundingClientRect(); return Math.abs(b.top - p.top - 3) < 2 && b.right <= p.left + 1; })()`));
await c.click(READ); await sleep(200); await c.shot('reading-page.png');
t.ok('the text cannot be typed in, nor the name', await c.js(`page.view.dom.contentEditable === 'false' && document.querySelector('.text-title').readOnly`));
t.ok('the pens and the add button are gone', !(await button('Write by hand')) && !(await button('Add to the page')) && !(await button('Undo')));
const line = await c.js(`(() => { const r = page.view.dom.querySelector('p').getBoundingClientRect(); return { x: r.left, y: r.bottom }; })()`);
await c.draw(c.line(line.x, line.y - 2, line.x + 120, line.y), 160); await sleep(200);
t.ok('the pen leaves no ink on the text', await c.js('layer.areas.length') === 0 && !(await c.js(`!!document.querySelector('.pen-bar')`)));
await c.js(`document.querySelector('.check').click()`); await sleep(100);
t.ok('a task cannot be ticked', await text() === was);
await c.js(`document.querySelector('.text-scroll').dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 400, clientY: 790 }))`); await c.type('x'); await sleep(150);
t.ok('tapping and typing add nothing', await text() === was, await text());
await c.click(WRITE); await sleep(200);
await c.draw(c.line(line.x, line.y - 2, line.x + 120, line.y), 160); await sleep(250);
t.ok('after read mode, the pen writes on the page again', await c.js('layer.areas.length') === 1 && await c.js(`page.view.dom.contentEditable === 'false'`));

const failed = t.done(c.errors); await c.close(); process.exit(failed ? 1 : 0);
