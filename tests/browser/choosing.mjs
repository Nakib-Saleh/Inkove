// Several blocks chosen together: by a drag beside the text, by Escape and by Shift on the handle. They move as one,
// also into toggles and under list items, and the handle's menu acts on all of them.
import { checks, open, sleep } from './chrome.mjs';
const c = await open(process.argv[2], { width: 1366, height: 900 }), t = checks('choosing');
process.on('uncaughtException', async e => { console.log(e.stack); await c.shot('choosing-failed.png'); t.done(c.errors); process.exit(1); });
const doc = () => c.js('page.view.state.doc.toString()');
const rect = sel => c.js(`(() => { const e = ${sel}; if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height, b: r.bottom }; })()`);
const line = text => `([...document.querySelectorAll('.typed p, .typed summary')].find(e => e.textContent === ${JSON.stringify(text)}))`;
const chosen = () => c.js(`[...document.querySelectorAll('.typed .chosen-block')].map(e => e.textContent)`);
const hover = (x, y) => c.mouse('mouseMoved', x, y, { button: 'none', buttons: 0 });
const handleBy = async text => { const r = await rect(line(text)); await hover(r.x + 30, r.y + r.h / 2); await sleep(150); return c.center('.handle'); };
const drag = async (text, x, y) => { const h = await handleBy(text); await c.draw(c.line(...h, x, y), 320, { pointer: c.mouse, hold: 80 }); await sleep(200); };
/** A drag with the mouse down the space left of the text, from one line to another. */
const band = async (from, to) => {
  const a = await rect(line(from)), b = await rect(line(to)), body = await rect(`document.querySelector('.text-body')`), x = body.x + 12;
  await hover(x, a.y - 30); await sleep(60);
  await c.draw(c.line(x, a.y + a.h / 2, x + 6, b.y + b.h / 2), 320, { pointer: c.mouse, hold: 80 }); await sleep(200);
};
const text = s => [{ type: 'text', text: s }], p = s => ({ type: 'paragraph', content: text(s) });
const start = () => c.js(`(() => { const v = page.view, s = v.state.schema; v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, s.nodeFromJSON({ type: 'doc', content: ${JSON.stringify([
  p('one'), p('two'), p('three'),
  { type: 'toggle', attrs: { open: true }, content: [{ type: 'toggle_title', attrs: { level: 0 }, content: text('Box') }, p('inside')] },
  { type: 'toggle', attrs: { open: false }, content: [{ type: 'toggle_title', attrs: { level: 0 }, content: text('Shut') }, p('hidden')] },
  { type: 'bullet_list', content: [{ type: 'list_item', content: [p('a')] }, { type: 'list_item', content: [p('b')] }] },
  p('last'),
])} }).content)); page.focus(); })()`);
const START = 'doc(paragraph("one"), paragraph("two"), paragraph("three"), toggle(toggle_title("Box"), paragraph("inside")), toggle(toggle_title("Shut"), paragraph("hidden")), bullet_list(list_item(paragraph("a")), list_item(paragraph("b"))), paragraph("last"))';
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

await c.click('New page'); await c.until('window.page', 'a page'); await sleep(200);
await start(); await sleep(200);
t.ok('the page to start with', await doc() === START, await doc());

// Escape chooses the blocks the cursor or the selected text is in, and again puts the cursor back
await c.js(`(() => { const v = page.view, $ = v.state.doc.resolve(7); v.dispatch(v.state.tr.setSelection(v.state.selection.constructor.near($))); })()`); await c.key('Escape'); await sleep(80);
t.ok('Escape chooses the block with the cursor', same(await chosen(), ['two']), JSON.stringify(await chosen()));
await c.key('Escape'); await sleep(80);
t.ok('and Escape again leaves it', same(await chosen(), []));
await c.js(`(() => { const v = page.view, S = v.state.selection.constructor; v.dispatch(v.state.tr.setSelection(S.between ? S.between(v.state.doc.resolve(2), v.state.doc.resolve(13)) : S.near(v.state.doc.resolve(2)))); })()`); await c.key('Escape'); await sleep(80);
t.ok('selected text over three lines chooses those three', same(await chosen(), ['one', 'two', 'three']), JSON.stringify(await chosen()));
await c.key('Escape');

// A drag down the space beside the text
await band('one', 'three');
t.ok('a drag beside the text chooses the blocks it passes', same(await chosen(), ['one', 'two', 'three']), JSON.stringify(await chosen()));
t.ok('without selecting text as well', await c.js('getSelection().toString().length === 0 || document.activeElement === page.view.dom'));
await c.key('Delete'); await sleep(100);
t.ok('Delete takes them all out', (await doc()).startsWith('doc(toggle(toggle_title("Box")'), await doc());
await c.key('z', 2); await sleep(150);
t.ok('and undo brings them back', await doc() === START, await doc());

// The handle of a chosen block moves them all
await band('one', 'three');
const last = await rect(line('last'));
await drag('two', last.x - 10, last.b + 4);
t.ok('the handle of one chosen block moves all of them', await doc() === 'doc(toggle(toggle_title("Box"), paragraph("inside")), toggle(toggle_title("Shut"), paragraph("hidden")), bullet_list(list_item(paragraph("a")), list_item(paragraph("b"))), paragraph("last"), paragraph("one"), paragraph("two"), paragraph("three"))', await doc());
t.ok('and they stay chosen there', same(await chosen(), ['one', 'two', 'three']), JSON.stringify(await chosen()));
await c.key('z', 2); await sleep(150);
t.ok('one undo puts them back', await doc() === START, await doc());

// Into a toggle, and under a list item: further right than where the blocks inside start
await band('one', 'two');
let inside = await rect(line('inside'));
await drag('one', inside.x + 40, inside.b + 2);
t.ok('into an open toggle, below what is in it', (await doc()).startsWith('doc(paragraph("three"), toggle(toggle_title("Box"), paragraph("inside"), paragraph("one"), paragraph("two")), '), await doc());
await c.key('z', 2); await sleep(150);
await band('one', 'two');
inside = await rect(line('inside'));
await drag('one', inside.x - 30, (await rect(`document.querySelectorAll('.typed .toggle')[0]`)).b + 2);
t.ok('below the toggle instead when the pointer stays left', (await doc()).startsWith('doc(paragraph("three"), toggle(toggle_title("Box"), paragraph("inside")), paragraph("one"), paragraph("two"), '), await doc());
await c.key('z', 2); await sleep(150);
const shut = await rect(line('Shut'));
await drag('three', shut.x + 40, shut.b);
t.ok('into a closed toggle, at its end', (await doc()).includes('toggle(toggle_title("Shut"), paragraph("hidden"), paragraph("three"))'), await doc());
await c.key('z', 2); await sleep(150);
const b = await rect(line('b'));
await drag('last', b.x + 40, b.b + 2);
t.ok('under a list item, as a block inside it, as in Notion', (await doc()).includes('list_item(paragraph("b"), paragraph("last")))'), await doc());
await c.key('z', 2); await sleep(150);
const b2 = await rect(line('b'));
await drag('a', b2.x + 40, b2.b + 2);
t.ok('a list item under another one goes inside it, as a list of its own', (await doc()).includes('bullet_list(list_item(paragraph("b"), bullet_list(list_item(paragraph("a")))))'), await doc());
await c.key('z', 2); await sleep(150);
t.ok('all of it undone', await doc() === START, await doc());

// Shift on the handle chooses from the cursor to there
await c.js(`(() => { const v = page.view; v.dispatch(v.state.tr.setSelection(v.state.selection.constructor.near(v.state.doc.resolve(2)))); page.focus(); })()`);
const h3 = await handleBy('three');
await c.mouse('mousePressed', h3[0], h3[1], { modifiers: 8 }); await c.mouse('mouseReleased', h3[0], h3[1], { modifiers: 8 }); await sleep(150);
t.ok('a click with Shift on a handle chooses from the cursor to that block', same(await chosen(), ['one', 'two', 'three']), JSON.stringify(await chosen()));

// The menu acts on all of them
const h2 = await handleBy('two');
await c.mouse('mousePressed', h2[0], h2[1]); await c.mouse('mouseReleased', h2[0], h2[1]); await sleep(150);
t.ok('the menu says how many it deletes', await c.js(`[...document.querySelectorAll('[role=menuitem], .menu button')].some(b => b.textContent.includes('Delete 3 blocks'))`));
await c.click('Duplicate'); await sleep(150);
t.ok('Duplicate copies all of them, and chooses the copies', (await doc()).startsWith('doc(paragraph("one"), paragraph("two"), paragraph("three"), paragraph("one"), paragraph("two"), paragraph("three"), toggle(') && (await chosen()).length === 3, `${await doc()} ${JSON.stringify(await chosen())}`);
await c.key('z', 2); await sleep(150);
await band('one', 'three');
const h1 = await handleBy('one');
await c.mouse('mousePressed', h1[0], h1[1]); await c.mouse('mouseReleased', h1[0], h1[1]); await sleep(150);
await c.click('Turn into…'); await sleep(120); await c.click('Bulleted list-').catch(() => c.js(`[...document.querySelectorAll('.blocks button, [role=menu] button')].find(b => b.textContent.startsWith('Bulleted list')).click()`)); await sleep(150);
t.ok('Turn into makes all of them one list', (await doc()).startsWith('doc(bullet_list(list_item(paragraph("one")), list_item(paragraph("two")), list_item(paragraph("three"))), toggle('), await doc());
await c.key('z', 2); await sleep(150);
await band('one', 'three');
const h4 = await handleBy('one');
await c.mouse('mousePressed', h4[0], h4[1]); await c.mouse('mouseReleased', h4[0], h4[1]); await sleep(150);
await c.click('Turn into…'); await sleep(120); await c.js(`[...document.querySelectorAll('.blocks button, [role=menu] button')].find(b => b.textContent.startsWith('Toggle') && !b.textContent.startsWith('Toggle heading')).click()`); await sleep(150);
t.ok('and a toggle of each', (await doc()).startsWith('doc(toggle(toggle_title("one"), paragraph), toggle(toggle_title("two"), paragraph), toggle(toggle_title("three"), paragraph), toggle(toggle_title("Box")'), await doc());
await c.key('z', 2); await sleep(150);
t.ok('back to the start', await doc() === START, await doc());

// With a finger: selected text over several blocks, and the handle beside it
await c.js(`(() => { const v = page.view, S = v.state.selection.constructor; v.dispatch(v.state.tr.setSelection(S.between(v.state.doc.resolve(2), v.state.doc.resolve(13)))); page.focus(); })()`);
await c.js(`document.querySelector('.text-scroll').dispatchEvent(new PointerEvent('pointerleave'))`); await sleep(150);
const hf = await c.center('.handle'), target = await rect(line('last'));
await c.fingers([c.line(...hf, hf[0] + 10, target.b + 4)], 320, { lift: false }); await sleep(100); await c.touchAt('touchEnd'); await sleep(200);
t.ok('with a finger, the handle moves all the blocks the selected text is in', (await doc()).endsWith('paragraph("last"), paragraph("one"), paragraph("two"), paragraph("three"))'), await doc());

// Typing, Enter, copying and cutting with blocks chosen
const four = () => c.js(`(() => { const v = page.view, s = v.state.schema; v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, s.nodeFromJSON({ type: 'doc', content: ${JSON.stringify([p('one'), p('two'), p('three'), p('last')])} }).content)); page.focus(); })()`);
const tasks = () => c.js(`(() => { const v = page.view, s = v.state.schema; v.dispatch(v.state.tr.replaceWith(0, v.state.doc.content.size, s.nodeFromJSON({ type: 'doc', content: [${JSON.stringify(p('top'))}, { type: 'bullet_list', content: ['a', 'b', 'c'].map(t => ({ type: 'list_item', attrs: { checked: false }, content: [{ type: 'paragraph', content: [{ type: 'text', text: t }] }] })) }] }).content)); page.focus(); })()`);
/** Escape after selecting text from one place to another. */
const pick = async (a, b) => { await c.js(`(() => { const v = page.view, S = v.state.selection.constructor; v.dispatch(v.state.tr.setSelection(S.between(v.state.doc.resolve(${a}), v.state.doc.resolve(${b})))); page.focus(); })()`); await c.key('Escape'); await sleep(60); };
const letter = async ch => { const code = `Key${ch.toUpperCase()}`; await c.send('Input.dispatchKeyEvent', { type: 'keyDown', key: ch, code, text: ch, windowsVirtualKeyCode: ch.toUpperCase().charCodeAt(0) }); await c.send('Input.dispatchKeyEvent', { type: 'keyUp', key: ch, code, windowsVirtualKeyCode: ch.toUpperCase().charCodeAt(0) }); await sleep(80); };
const ticks = () => c.js(`JSON.stringify(page.view.state.doc.child(1).toJSON().content.map(i => i.attrs.checked))`);
await four(); await pick(2, 7);
await letter('x');
t.ok('a key types in place of the chosen blocks', await doc() === 'doc(paragraph("x"), paragraph("three"), paragraph("last"))' && await c.js('page.view.state.selection.from') === 2, await doc());
await four(); await pick(2, 7);
await c.type('y'); await sleep(100);
t.ok('so does the keyboard on the screen', await doc() === 'doc(paragraph("y"), paragraph("three"), paragraph("last"))', await doc());
await four(); await pick(2, 7);
await c.send('Input.imeSetComposition', { text: 'ক', selectionStart: 1, selectionEnd: 1 }); await sleep(40);
await c.send('Input.imeSetComposition', { text: 'কা', selectionStart: 2, selectionEnd: 2 }); await sleep(40);
await c.send('Input.insertText', { text: 'কা' }); await sleep(120);
t.ok('and a keyboard that puts letters together, such as Bangla', await doc() === 'doc(paragraph("কা"), paragraph("three"), paragraph("last"))', await doc());
await tasks(); await pick(9, 14);
await c.send('Input.imeSetComposition', { text: 'ক', selectionStart: 1, selectionEnd: 1 }); await sleep(40);
await c.send('Input.insertText', { text: 'ক' }); await sleep(120);
t.ok('in a list it is an item, with a checkbox after ones with checkboxes', await doc() === 'doc(paragraph("top"), bullet_list(list_item(paragraph("ক")), list_item(paragraph("c"))))' && await ticks() === '[false,false]', `${await doc()} ${await ticks()}`);
await tasks(); await pick(9, 14);
await c.key('Enter'); await sleep(80);
t.ok('Enter goes on below them, as a new item in a list', await doc() === 'doc(paragraph("top"), bullet_list(list_item(paragraph("a")), list_item(paragraph("b")), list_item(paragraph), list_item(paragraph("c"))))' && await ticks() === '[false,false,false,false]', `${await doc()} ${await ticks()}`);
await four(); await pick(2, 7);
await c.key('Enter'); await sleep(80);
t.ok('and as a new line after paragraphs, with the cursor there', await doc() === 'doc(paragraph("one"), paragraph("two"), paragraph, paragraph("three"), paragraph("last"))' && await c.js('page.view.state.selection.$from.parent.content.size') === 0, await doc());
await four(); await pick(2, 7);
const copied = await c.js(`(() => { const d = new DataTransfer(); page.view.dom.dispatchEvent(new ClipboardEvent('copy', { clipboardData: d, bubbles: true, cancelable: true })); return { html: d.getData('text/html'), text: d.getData('text/plain') }; })()`);
t.ok('copying them copies both blocks', copied.text === 'one\n\ntwo' && copied.html.includes('>one</p><p>two</p>'), JSON.stringify(copied));
await c.js(`(() => { const v = page.view, S = v.state.selection.constructor; v.dispatch(v.state.tr.setSelection(S.atEnd(v.state.doc))); const d = new DataTransfer(), k = ${JSON.stringify(copied)}; d.setData('text/html', k.html); d.setData('text/plain', k.text); v.dom.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); })()`); await sleep(80);
t.ok('and pasted they come back as blocks', await doc() === 'doc(paragraph("one"), paragraph("two"), paragraph("three"), paragraph("last"), paragraph("one"), paragraph("two"))', await doc());
await four(); await pick(2, 7);
const cut = await c.js(`(() => { const d = new DataTransfer(); page.view.dom.dispatchEvent(new ClipboardEvent('cut', { clipboardData: d, bubbles: true, cancelable: true })); return d.getData('text/plain'); })()`); await sleep(80);
t.ok('cutting takes them out', cut === 'one\n\ntwo' && await doc() === 'doc(paragraph("three"), paragraph("last"))', `${JSON.stringify(cut)} ${await doc()}`);
const failed = t.done(c.errors); await c.close(); process.exit(failed ? 1 : 0);
