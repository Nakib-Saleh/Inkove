// A toggle that ends with a formula, handwriting or another block: more can still go inside it, and nothing lands below it by mistake.
import { checks, open, sleep } from './chrome.mjs';
const c = await open(process.argv[2]), t = checks('toggles');
process.on('uncaughtException', e => { console.log(e.stack); t.done(c.errors); process.exit(1); });
const doc = () => c.js('page.view.state.doc.toString()');
const write = async text => { for (const ch of text) await c.type(ch); await sleep(40); };
const is = async (what, want) => { const got = await doc(); t.ok(what, got === want, `\n      ${got}\n      ${want}`); };
/** Takes away the last line in the toggle, so that it ends with the block before it. */
const dropLast = () => c.js(`(() => { const v = page.view, end = v.state.doc.firstChild.nodeSize - 1, last = v.state.doc.firstChild.lastChild; v.dispatch(v.state.tr.delete(end - last.nodeSize, end)); v.dom.blur(); return last.type.name; })()`);
/** The room under the last block in the toggle, on the screen. */
const room = () => c.js(`(() => { const i = document.querySelector('.toggle.ends-block > .inside'), l = i?.lastElementChild; if (!i) return null; const r = i.getBoundingClientRect(), b = l.getBoundingClientRect(); return { x: r.left + 80, y: (b.bottom + r.bottom) / 2, h: r.bottom - b.bottom }; })()`);
const add = async label => { await c.click('Add to the page'); await sleep(80); await c.js(`[...document.querySelectorAll('.blocks button')].find(b => b.querySelector('span').textContent === ${JSON.stringify(label)}).click()`); await sleep(150); };
const OUT = 'paragraph("outside")';

await c.click('New page'); await c.until('window.page && window.layer?.view', 'the new page'); await sleep(150);
await c.key('Enter'); await write('/tog'); await c.key('Enter'); await write('T'); await c.key('Enter'); await write('a');
// Something below the toggle, where things used to land.
await c.js(`(() => { const v = page.view, n = v.state.schema.nodes; v.dispatch(v.state.tr.insert(v.state.doc.content.size, n.paragraph.create(null, v.state.schema.text('outside')))); })()`);
await c.key('Enter'); await write('$$ '); await sleep(120); await write('x^2'); await c.click('Done'); await sleep(80); await write('b');
await is('after a formula, writing goes on inside the toggle', `doc(toggle(toggle_title("T"), paragraph("a"), math_block, paragraph("b")), ${OUT})`);

await dropLast(); await sleep(80);
let r = await room();
t.ok('a toggle that ends with a formula has room under it', r && r.h > 16, JSON.stringify(r));
await c.touchAt('touchStart', [r.x, r.y]); await c.touchAt('touchEnd'); await sleep(150); await write('c');
await is('a tap in that room starts a line inside the toggle', `doc(toggle(toggle_title("T"), paragraph("a"), math_block, paragraph("c")), ${OUT})`);
t.ok('and the room is gone again', !(await room()));
await dropLast(); await sleep(80); r = await room();
await c.mouse('mousePressed', r.x, r.y); await c.mouse('mouseReleased', r.x, r.y); await sleep(150); await write('d');
await is('a click there does the same', `doc(toggle(toggle_title("T"), paragraph("a"), math_block, paragraph("d")), ${OUT})`);

// A chosen formula: what is added goes right under it, still in the toggle.
await dropLast();
await c.js(`(() => { const v = page.view, S = Object.getPrototypeOf(v.state.selection.constructor), at = v.state.doc.firstChild.nodeSize - 2; v.dispatch(v.state.tr.setSelection(S.fromJSON(v.state.doc, { type: 'node', anchor: at }))); v.focus(); })()`);
await add('Divider'); await write('e');
await is('a block added after a chosen formula stays in the toggle', `doc(toggle(toggle_title("T"), paragraph("a"), math_block, divider, paragraph("e")), ${OUT})`);

// Handwriting in the room under the last block goes into the toggle, and more writing makes it longer.
await dropLast(); await sleep(80); r = await room();
await c.draw(c.line(r.x, r.y - 2, r.x + 140, r.y + 4), 140); await sleep(300);
await is('handwriting under the last block goes inside the toggle', `doc(toggle(toggle_title("T"), paragraph("a"), math_block, divider, ink), ${OUT})`);
r = await room();
t.ok('a toggle that ends with handwriting has room under it too', r && r.h > 16, JSON.stringify(r));
await c.draw(c.line(r.x, r.y - 2, r.x + 140, r.y + 4), 140); await sleep(300);
const inks = await c.js(`({ blocks: page.view.state.doc.firstChild.content.content.filter(x => x.type.name === 'ink').length, strokes: layer.areas.filter(a => a.kind === 'block').map(a => a.strokes.length) })`);
t.ok('writing more there makes that handwriting longer', inks.blocks === 1 && inks.strokes.join() === '2', JSON.stringify(inks));
await c.shot('toggle-ends-with-ink.png');
r = await room();
await c.touchAt('touchStart', [r.x, r.y]); await c.touchAt('touchEnd'); await sleep(200); await write('f');
await is('after handwriting, a tap starts a line inside the toggle', `doc(toggle(toggle_title("T"), paragraph("a"), math_block, divider, ink, paragraph("f")), ${OUT})`);

// Tab puts the line below a toggle into it, and Shift+Tab takes the last line out again.
await c.js(`(() => { const v = page.view, s = v.state.schema, n = s.nodes, p = x => n.paragraph.create(null, x ? s.text(x) : null);
  const d = n.doc.create(null, [n.toggle.create({ open: true }, [n.toggle_title.create({ level: 2 }, s.text('H')), p('in')]), p('next'), p('last')]);
  v.updateState(v.state.constructor.create({ doc: d, plugins: v.state.plugins })); const at = d.firstChild.nodeSize + 3;
  v.dispatch(v.state.tr.setSelection(v.state.selection.constructor.create(v.state.doc, at))); v.focus(); })()`); await sleep(60);
await c.key('Tab'); await sleep(60); await write('!');
await is('Tab puts the line below a toggle into it, where the cursor was', 'doc(toggle(toggle_title("H"), paragraph("in"), paragraph("ne!xt")), paragraph("last"))');
await c.key('Tab', 8); await sleep(60);
await is('Shift+Tab takes the last line out again', 'doc(toggle(toggle_title("H"), paragraph("in")), paragraph("ne!xt"), paragraph("last"))');
await c.key('Tab'); await c.key('Tab'); await sleep(60);
await is('Tab again inside the toggle changes nothing more', 'doc(toggle(toggle_title("H"), paragraph("in"), paragraph("ne!xt")), paragraph("last"))');
await c.click('Open or close'); await sleep(60);
await c.js(`(() => { const v = page.view; v.dispatch(v.state.tr.setSelection(v.state.selection.constructor.atEnd(v.state.doc))); v.focus(); })()`);
await c.key('Tab'); await sleep(80);
await is('a closed toggle opens to take the line', 'doc(toggle(toggle_title("H"), paragraph("in"), paragraph("ne!xt"), paragraph("last")))');
t.ok('and it is open, with the cursor still in that line', await c.js(`page.view.state.doc.firstChild.attrs.open && page.view.state.selection.$from.parent.textContent === 'last'`));
await c.key('z', 2); await sleep(60);
await is('undo puts it back', 'doc(toggle(toggle_title("H"), paragraph("in"), paragraph("ne!xt")), paragraph("last"))');

const failed = t.done(c.errors); await c.close(); process.exit(failed ? 1 : 0);
