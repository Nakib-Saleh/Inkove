// Typing on a page: Markdown while you type, menus, formulas, lists, tables, toggles, undo and saving.
import { checks, open, sleep } from './chrome.mjs';
const c = await open(process.argv[2]), t = checks('text');
process.on('uncaughtException', e => { console.log(e.message); t.done(c.errors); process.exit(1); });
const doc = () => c.js('page.view.state.doc.toString()'), html = sel => c.js(`document.querySelector(${JSON.stringify(sel)})?.outerHTML`);
/** Types like a person: one letter at a time, since some things happen while typing. */
const write = async text => { for (const part of text.split('\n')) { if (part !== text.split('\n')[0] || text.startsWith('\n')) await c.key('Enter'); for (const ch of part) await c.type(ch); } await sleep(40); };
const fresh = async () => { await c.js(`page.view.dispatch(page.view.state.tr.delete(0, page.view.state.doc.content.size)); page.view.focus(); 0`); await sleep(60); };
const is = async (what, want) => { const got = await doc(); t.ok(what, got === want, `\n      ${got}\n      ${want}`); };

await c.click('New page'); await c.until('window.page', 'the new page'); await sleep(150);
t.ok('a new page starts at its name', await c.js(`document.activeElement.className`) === 'text-title');
await write('পরিসংখ্যান notes'); await c.key('Enter'); await write('First line');
t.ok('Enter in the name goes on in the text', await c.js(`document.querySelector('.text-title').value`) === 'পরিসংখ্যান notes' && await doc() === 'doc(paragraph("First line"))', await doc());

await fresh(); await write('# Big'); await c.key('Enter'); await write('**bold** and *it* `co` ~~no~~ x');
await is('Markdown works while typing', 'doc(heading("Big"), paragraph(strong("bold"), " and ", em("it"), " ", code("co"), " ", strike("no"), " x"))');
await fresh(); await write('- one'); await c.key('Enter'); await write('two'); await c.key('Tab'); await c.key('Enter'); await write('three'); await c.key('Enter'); await c.key('Enter'); await write('four');
await is('lists go deeper with Tab and end with Enter', 'doc(bullet_list(list_item(paragraph("one"), bullet_list(list_item(paragraph("two")), list_item(paragraph("three")))), list_item(paragraph("four"))))');
await fresh(); await write('[] task'); await c.key('Enter'); await write('next');
await is('checkboxes', 'doc(bullet_list(list_item(paragraph("task")), list_item(paragraph("next"))))');
const box = await c.center('.check'); await c.mouse('mousePressed', ...box); await c.mouse('mouseReleased', ...box); await sleep(60);
t.ok('a checkbox can be ticked', await c.js(`JSON.stringify(page.view.state.doc.firstChild.toJSON().content.map(i => i.attrs.checked))`) === '[true,false]');
await fresh(); await write('3. a'); await c.key('Enter'); await write('b');
t.ok('numbered lists keep their first number', (await html('.typed ol'))?.includes('start="3"') && await c.js(`document.querySelectorAll('.typed ol li').length`) === 2);
await fresh(); await write('---'); await write('after'); await is('a divider', 'doc(divider, paragraph("after"))');

// Formulas
await fresh(); await write('So $x^2$ costs $5 and $6 now');
await is('a typed formula, and prices stay prices', 'doc(paragraph("So ", math, " costs $5 and $6 now"))');
t.ok('it is drawn', (await html('.typed .math'))?.includes('katex'));
t.ok('words inside a formula stay in one piece', await c.js(`(() => {
  const v = page.view, at = v.state.doc.content.size, n = v.state.schema.nodes;
  v.dispatch(v.state.tr.insert(at, n.paragraph.create(null, [v.state.schema.text('A line that is long enough to push the formula to the far end of it, so that it has to move: '), n.math.create({ tex: 'B_{ij} = P(\\\\text{absorbed in } j \\\\mid X_0 = i)' })])));
  const words = [...document.querySelectorAll('.typed .katex .text')].at(-1), line = parseFloat(getComputedStyle(words).fontSize), ok = words.getBoundingClientRect().height < line * 1.8 && line === parseFloat(getComputedStyle(words.parentElement).fontSize);
  v.dispatch(v.state.tr.delete(at, v.state.doc.content.size)); return ok;
})()`));
await fresh(); await write('$$ '); await sleep(120);
t.ok('$$ opens a formula to write', await c.js(`document.activeElement.getAttribute('aria-label')`) === 'Formula in LaTeX');
await c.type('\\frac{a}{b'); await sleep(60); t.ok('half a formula is no problem', (await html('.typed .math-block'))?.includes('katex-error'));
await c.type('}'); await sleep(60); await c.shot('20-formula.png'); await c.click('Done');
t.ok('and it is shown while writing', !(await html('.typed .math-block')).includes('katex-error')); await write('Then');
await is('typing goes on after the formula', 'doc(math_block, paragraph("Then"))');
const f = await c.center('.math-block'); await c.mouse('mousePressed', ...f); await c.mouse('mouseReleased', ...f); await sleep(120);
t.ok('a tap opens it again', await c.js(`document.querySelector('.formula textarea')?.value`) === '\\frac{a}{b}');
await c.js(`document.querySelector('.formula textarea').select()`); await c.type(' '); await c.key('Escape'); await sleep(60);
await is('an empty formula goes away', 'doc(paragraph, paragraph("Then"))');

// The / menu
await fresh(); await write('/'); await sleep(80); await c.shot('21-slash.png');
const entries = await c.js(`[...document.querySelectorAll('.blocks button')].map(b => b.textContent)`);
t.ok('/ opens the menu', entries.length === 27 && ['Handwriting page', 'From a notebook', 'Diagram'].every(w => entries.some(e => e.startsWith(w))), entries.join(', '));
await write('tab'); t.ok('typing narrows it down', await c.js(`document.querySelector('.blocks .on span').textContent`) === 'Table');
await c.key('Enter'); await sleep(80); await write('Name'); await c.key('Tab'); await write('$y$'); await sleep(60); await c.shot('22-table.png');
t.ok('a table is added and Tab moves on', (await doc()).startsWith('doc(table(table_row(table_header(paragraph("Name")), table_header(paragraph(math))'), await doc());
await c.click('Add a row below'); await c.click('Add a column to the right'); await c.click('Line up center');
t.ok('rows, columns and alignment', await c.js(`[document.querySelectorAll('.typed tr').length, document.querySelectorAll('.typed th').length, document.querySelectorAll('.typed td[style*=center]').length].join()`) === '4,4,3', await c.js(`[document.querySelectorAll('.typed tr').length, document.querySelectorAll('.typed th').length, document.querySelectorAll('.typed td[style*=center]').length].join()`));
await c.click('Delete row'); t.ok('a new top row is the heading', await c.js(`document.querySelectorAll('.typed tr:first-child th').length`) === 4 && await c.js(`document.querySelectorAll('.typed tr').length`) === 3);
await c.click('Undo'); t.ok('undo works for it too', await c.js(`document.querySelectorAll('.typed tr').length`) === 4);
await fresh(); await write('a / b and 1/2'); await c.key('Enter');
await is('a / in a sentence is only a /', 'doc(paragraph("a / b and 1/2"), paragraph)');
await fresh(); await write('/tog'); await c.key('Enter'); await write('Title'); await c.key('Enter'); await write('inside'); await is('a toggle', 'doc(toggle(toggle_title("Title"), paragraph("inside")))');
await c.click('Open or close'); t.ok('it closes', await c.js(`document.querySelector('.toggle p').offsetParent === null`)); await c.click('Open or close');
await fresh(); await write('```js'); await c.key('Enter'); await write('let a = "$x$ **b**"'); await c.key('Enter'); await write('b');
await is('code stays as typed', 'doc(code_block("let a = \\"$x$ **b**\\"\\nb"))');

// Ways out of a block, as with a keyboard on the screen: Enter, Backspace and taps
const down = async () => { for (const type of ['rawKeyDown', 'keyUp']) await c.send('Input.dispatchKeyEvent', { type, key: 'ArrowDown', code: 'ArrowDown', windowsVirtualKeyCode: 40 }); await sleep(60); };
const tapBelow = async () => { const [x, y] = await c.js(`(() => { const r = page.view.dom.getBoundingClientRect(); return [r.left + 200, r.bottom + 120]; })()`); await c.touchAt('touchStart', [x, y]); await c.touchAt('touchEnd'); await sleep(120); };
await c.key('Enter'); await c.key('Enter'); await c.key('Enter'); await write('out'); await is('Enter three times leaves code', 'doc(code_block("let a = \\"$x$ **b**\\"\\nb"), paragraph("out"))');
await fresh(); await write('/code'); await c.key('Enter'); await sleep(60); await c.shot('24-code-hint.png'); await c.key('Enter'); await write('out'); await is('Enter leaves empty code', 'doc(paragraph("out"))');
await fresh(); await write('```js'); await c.key('Enter'); await write('a'); await c.key('Enter'); await c.key('Enter'); await write('b'); await is('an empty line in code is fine', 'doc(code_block("a\\n\\nb"))');
await down(); await write('out'); await is('the down arrow leaves code', 'doc(code_block("a\\n\\nb"), paragraph("out"))');
await fresh(); await write('```js'); await c.key('Enter'); await write('a'); await tapBelow(); await write('out'); await is('a tap below leaves code', 'doc(code_block("a"), paragraph("out"))');
await tapBelow(); await write('!'); await is('a tap below text goes to its end', 'doc(code_block("a"), paragraph("out!"))');
await fresh(); await write('/tog'); await c.key('Enter'); await write('T'); await c.key('Enter'); await write('in'); await c.key('Enter'); await sleep(60); await c.shot('25-toggle-hint.png'); await c.key('Enter'); await write('out');
await is('Enter on an empty line leaves a toggle', 'doc(toggle(toggle_title("T"), paragraph("in")), paragraph("out"))');
await fresh(); await write('/tog'); await c.key('Enter'); await c.key('Enter'); await write('out'); await is('Enter on an empty toggle takes it away', 'doc(paragraph("out"))');
await fresh(); await write('/tog'); await c.key('Enter'); await c.key('Backspace'); await write('out'); t.ok('and so does Backspace', (await doc()).startsWith('doc(paragraph("out")'), await doc());
await fresh(); await write('/tog'); await c.key('Enter'); await write('T'); await tapBelow(); await write('out'); t.ok('a tap below leaves a toggle', (await doc()).endsWith('paragraph("out"))') && !(await doc()).includes('paragraph("out")))'), await doc());
await c.js('page.placeIn(0); 0'); await sleep(80); await c.click('Move or change this block'); await sleep(60); await c.click('Add a line below'); await write('mid'); t.ok('the menu adds a line below', (await doc()).includes(', paragraph("mid"), paragraph("out"))'), await doc());

// Toggle headings
const level = () => c.js(`page.view.state.doc.firstChild.firstChild.attrs.level`);
await fresh(); await write('/toggle heading 2'); await c.key('Enter'); await write('Part one'); t.ok('a toggle heading', await level() === 2 && await c.js(`getComputedStyle(document.querySelector('.typed summary')).fontSize`) === '24px', await doc());
await c.key('Enter'); await write('in'); await c.key('Enter'); await c.key('Enter'); await write('/togg'); await c.key('Enter'); await write('# Plain'); await sleep(60); await c.shot('26-toggle-heading.png');
t.ok('# makes the title of a toggle a heading', await c.js(`page.view.state.doc.child(1).firstChild.attrs.level`) === 1 && (await doc()).includes('toggle_title("Plain")'), await doc());
await fresh(); await write('## Big'); await c.click('Move or change this block'); await sleep(60); await c.click('Turn into…'); await sleep(60); await c.js(`[...document.querySelectorAll('.blocks button')].find(b => b.textContent === 'Toggle').click()`); await sleep(60);
t.ok('a heading becomes a toggle heading', await level() === 2 && (await doc()).startsWith('doc(toggle(toggle_title("Big")'), await doc());
await c.click('Move or change this block'); await sleep(60); await c.click('Turn into…'); await sleep(60); await c.js(`[...document.querySelectorAll('.blocks button')].find(b => b.textContent === 'Text').click()`); await sleep(60);
t.ok('and a plain toggle again', await level() === 0, await doc());

// Formatting selected text
await fresh(); await write('make this bold'); await c.js(`(() => { const v = page.view, S = v.state.selection.constructor; v.dispatch(v.state.tr.setSelection(S.create(v.state.doc, 6, 10))); })()`); await sleep(100);
await c.shot('23-format.png'); await c.click('Bold'); await c.click('Highlight');
await is('the bar for selected text', 'doc(paragraph("make ", strong(highlight("this")), " bold"))');
await c.click('Link'); await sleep(60); await c.type('example.com'); await c.key('Enter'); await sleep(60);
t.ok('a link can be added', await c.js(`document.querySelector('.typed a')?.getAttribute('href')`) === 'https://example.com');
await c.js(`(() => { const v = page.view, S = v.state.selection.constructor; v.dispatch(v.state.tr.setSelection(S.create(v.state.doc, 1, 5))); })()`); await sleep(100); await c.click('Make it a formula'); await sleep(80); await c.click('Done');
t.ok('words can become a formula', (await doc()).startsWith('doc(paragraph(math, " "'), await doc());

// Undo, saving and coming back
await fresh(); await write('kept'); await c.key('z', 2); t.ok('undo with the keyboard', await doc() !== 'doc(paragraph("kept"))'); await c.key('y', 2);
await is('redo', 'doc(paragraph("kept"))');
const at = await c.js('location.hash'); await c.js(`location.hash = '#/'`); await sleep(300); await c.shot('24-folder.png');
t.ok('the page is in the library with its text', await c.js(`document.querySelector('.text-cover')?.textContent`) === 'পরিসংখ্যান noteskept', await c.js(`document.querySelector('.text-cover')?.textContent`));
await c.send('Page.navigate', { url: 'about:blank' }); await c.send('Page.navigate', { url: `${process.argv[2]}${at}` }); await c.until('window.page', 'the page after a restart', 9000); await sleep(100);
await is('the text is there after a restart', 'doc(paragraph("kept"))');
// Code editors put coloured HTML next to the text they copy. The text is what counts.
await c.js(`window.page = null`); await c.click('New page'); await c.until('window.page', 'another page'); await sleep(150);
await c.js(`(() => { page.focus(); const d = new DataTransfer(); d.setData('text/plain', '# Big\\n\\nSome **bold** and $x^2$'); d.setData('text/html', '<div style="color:#fff"><div># Big</div><br><div>Some **bold** and $x^2$</div></div>'); page.view.dom.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); })()`); await sleep(80);
t.ok('Markdown copied from a code editor keeps its format', await c.js('page.view.state.doc.toString()') === 'doc(heading("Big"), paragraph("Some ", strong("bold"), " and ", math))', await c.js('page.view.state.doc.toString()'));
const failed = t.done(c.errors); await c.close(); process.exit(failed ? 1 : 0);
