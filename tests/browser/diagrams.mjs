// Mermaid diagrams in typed pages: drawn from their code, which shows only while it is written in.
// What draws them loads the first time one is needed, and only for pages far down when they come near.
import { checks, open, sleep } from './chrome.mjs';
const c = await open(process.argv[2]), t = checks('diagrams');
process.on('uncaughtException', async e => { console.log(e.stack); await c.shot('diagrams-failed.png'); t.done(c.errors); process.exit(1); });
await c.js('performance.setResourceTimingBufferSize(5000)');
const write = async text => { for (const ch of text) await (ch === '\n' ? c.key('Enter') : c.type(ch)); await sleep(40); };
const loaded = () => c.js(`performance.getEntriesByType('resource').some(r => /\\/assets\\/diagram-[^/]*\\.js/.test(r.name))`);
const picture = (i = 0) => `document.querySelectorAll('.typed .diagram-view')[${i}]`;
const drawn = (i = 0) => c.js(`${picture(i)}?.querySelector('svg')?.textContent ?? ''`);
const visible = sel => c.js(`(() => { const e = ${sel}; return !!e && e.getBoundingClientRect().height > 0; })()`);
const code = (i = 0) => visible(`document.querySelectorAll('.typed .code.diagram')[${i}]?.querySelector('pre')`);
const paste = md => c.js(`(() => { const v = page.view, d = new DataTransfer(); if (!v.hasFocus()) page.focus(); d.setData('text/plain', ${JSON.stringify(md)}); v.dom.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); })()`);
const end = () => c.js(`(() => { const v = page.view, S = v.state.selection.constructor; v.dispatch(v.state.tr.setSelection(S.atEnd(v.state.doc))); v.focus(); })()`);

await c.click('New page'); await c.until('window.page', 'a page'); await sleep(300);
t.ok('nothing that draws diagrams is loaded before one is needed', !await loaded());

// From the menu
await c.js('page.focus()'); await write('/diagram'); await sleep(100); await c.key('Enter');
await c.until(`${picture()}?.querySelector('svg')`, 'the diagram drawn', 20000); await sleep(100);
t.ok('the menu makes a diagram, drawn under its code', await c.js(`page.view.state.doc.firstChild.attrs.lang`) === 'mermaid' && (await drawn()).includes('Decide'), await drawn());
t.ok('its code shows while the cursor is in it', await code());
t.ok('what draws it loaded only now', await loaded());
await end(); await c.key('ArrowDown'); await write('After it'); await sleep(150);
t.ok('the code is put away when the cursor leaves it', !await code() && (await drawn()).includes('Decide'));
t.ok('the page goes on below the diagram', await c.js(`page.view.state.doc.lastChild.textContent`) === 'After it');
const p = await c.center(`(${picture()})`);
await c.mouse('mousePressed', p[0], p[1]); await c.mouse('mouseReleased', p[0], p[1]); await sleep(150);
t.ok('a click on the diagram shows its code, with the cursor at its end', await code() && await c.js(`(() => { const s = page.view.state.selection; return s.$from.parent.type.name === 'code_block' && s.$from.parentOffset === s.$from.parent.content.size; })()`));

// Writing in it
await write('\n  D --> E[Again]'); await sleep(900);
t.ok('the drawing follows the code once the writing pauses', (await drawn()).includes('Again'), await drawn());
await write('\n  E --> [[['); await sleep(900);
const said = await c.js(`${picture()}.textContent`);
t.ok('a mistake says what is wrong and where', await c.js(`!!document.querySelector('.typed .code.diagram.broken .diagram-error')`) && /Line \d+/.test(said), said);
await end(); await sleep(150);
t.ok('and the code stays in sight to fix it', await code());
await c.js(`(() => { const v = page.view, S = v.state.selection.constructor; v.dispatch(v.state.tr.setSelection(S.near(v.state.doc.resolve(v.state.doc.firstChild.nodeSize - 1)))); v.focus(); })()`);
for (let i = 0; i < '\n  E --> [[['.length; i++) await c.key('Backspace');
await sleep(900);
t.ok('fixed, it is drawn again', !await c.js(`!!document.querySelector('.typed .code.diagram.broken')`) && (await drawn()).includes('Again'), `${await drawn()} | ${await c.js('page.view.state.doc.firstChild.textContent')}`);

// Colours
const light = await c.js(`${picture()}.innerHTML`);
await c.js(`document.documentElement.dataset.theme = 'dark'`); await sleep(900);
t.ok('drawn again in the dark colours', await c.js(`${picture()}.innerHTML`) !== light && (await drawn()).includes('Again'));
await c.js(`document.documentElement.dataset.theme = 'light'`); await sleep(400);
t.ok('and back', await c.js(`${picture()}.innerHTML`) !== '' && (await drawn()).includes('Again'));

// From Markdown, and more than one kind
await end(); await paste('Some words.\n\n```mermaid\nsequenceDiagram\n  Alice->>Bob: Hello there\n  Bob-->>Alice: Hi\n```\n\nMore words.');
await c.until(`${picture(1)}?.querySelector('svg')`, 'the pasted diagram', 20000); await sleep(100);
t.ok('a mermaid block in pasted Markdown is drawn too', (await drawn(1)).includes('Hello there'), await drawn(1));
t.ok('other code is still just code', await c.js(`(() => { page.view.dispatch(page.view.state.tr.insert(page.view.state.doc.content.size, page.view.state.schema.nodes.code_block.create({ lang: 'js' }, page.view.state.schema.text('let a = 1')))); return document.querySelectorAll('.typed .code').length === 3 && document.querySelectorAll('.typed .code.diagram').length === 2; })()`));

// A diagram far down a long page is drawn only when it comes near
const id = await c.js('location.hash');
await c.js('window.first = window.page');
await c.click('New page'); await c.until(`window.page && window.page !== window.first && location.hash !== ${JSON.stringify(id)}`, 'a second page'); await sleep(300);
const long = Array.from({ length: 120 }, (_, i) => `Line ${i} of words that fill the page so that it scrolls a long way down.`).join('\n\n');
await paste(`${long}\n\n\`\`\`mermaid\nflowchart LR\n  Far --> Away\n\`\`\``); await sleep(300);
const far = await c.js('location.hash');
await c.send('Page.navigate', { url: `${process.argv[2]}${id}` }); await c.until(`window.page && document.querySelector('.typed .diagram-view svg')`, 'the first page again', 15000);
await c.send('Page.navigate', { url: `${process.argv[2]}${far}` }); await c.until(`window.page && document.querySelectorAll('.typed p').length > 100`, 'the long page', 15000);
// Opened afresh at its top, as after starting the app: nothing drawn yet, and nothing loaded to draw with.
// The page opens where it was last read, so it is left at its top.
await c.js(`document.querySelector('.text-scroll').scrollTo({ top: 0 })`); await sleep(300);
await c.send('Page.reload'); await sleep(800);
await c.until(`window.page && document.querySelectorAll('.typed p').length > 100`, 'the long page, opened afresh', 15000); await sleep(800);
t.ok('a diagram far below is not drawn while the page is at its top', await c.js(`document.querySelectorAll('.typed .diagram-view svg').length`) === 0);
t.ok('and what draws diagrams is not even loaded', !await loaded());
await c.js(`document.querySelector('.text-scroll').scrollTo({ top: 1e6 })`);
await c.until(`document.querySelector('.typed .diagram-view svg')`, 'the far diagram drawn', 15000);
t.ok('and is drawn when scrolled to', (await drawn()).includes('Away'));
const failed = t.done(c.errors); await c.close(); process.exit(failed ? 1 : 0);
