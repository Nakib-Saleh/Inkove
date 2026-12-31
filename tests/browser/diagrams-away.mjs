// Diagrams when what draws them can't be had: its files are gone from the server after an update, or there is no connection.
// The page says which, and the diagram is drawn by itself as soon as it can be. Uses its own server, to switch it off.
import { checks, open, serve, sleep } from './chrome.mjs';
let server = await serve(8459);
const c = await open(server.url), t = checks('diagrams-away');
process.on('uncaughtException', async e => { console.log(e.stack ?? e.message); await c.shot('diagrams-away-failed.png'); t.done(c.errors); server.stop(); await c.close(); process.exit(1); });
await c.until('navigator.serviceWorker.controller', 'the offline copy', 12000);

/** Every file for diagrams that this window didn't use yet is gone from the server, or there again. */
const gone = yes => c.js(`(async () => {
  const later = JSON.parse((await (await fetch('./sw.js')).text()).match(/LATER = (\\[[^\\]]*\\])/)[1]), cache = await caches.open((await caches.keys()).filter(k => k.startsWith('inkove-')).at(-1));
  await Promise.all(later.map(async f => { const has = await cache.match(f); if (${yes} && !has) await cache.put(f, new Response('', { status: 404 })); if (${!yes} && has?.status === 404) await cache.delete(f); }));
  return later.length;
})()`);
const paste = md => c.js(`(() => { const v = page.view, S = v.state.selection.constructor, d = new DataTransfer(); v.dispatch(v.state.tr.setSelection(S.atEnd(v.state.doc))); v.focus(); d.setData('text/plain', ${JSON.stringify(md)}); v.dom.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); })()`);
const code = text => `Words above.\n\n\`\`\`mermaid\n${text}\n\`\`\`\n\nWords below.`;
const view = i => `document.querySelectorAll('.typed .diagram-view')[${i}]`;
const says = i => c.js(`${view(i)}?.querySelector('.diagram-wait')?.firstChild.textContent ?? ''`);
const drawn = i => c.js(`${view(i)}?.querySelector('svg')?.textContent ?? ''`);
const online = () => c.js(`dispatchEvent(new Event('online'))`);   // what the browser says when the connection returns

await c.click('New page'); await c.until('window.page', 'a page'); await sleep(300); await c.js('page.focus()'); await sleep(100);
// Its files are gone
t.ok('the build knows which files only diagrams need', await gone(true) > 50);
await paste(code('flowchart LR\n    start(( )) --> q0(((q0)))\n    q0 -- 0 --> q0\n    q0 -- 1 --> q1((q1))\n    q1 -- 0 --> q1\n    q1 -- 1 --> q0'));
await c.until(`${view(0)}?.querySelector('.diagram-wait')`, 'a message instead of the diagram', 8000);
t.ok('with its files gone, it says that Inkove was updated, and offers to reload it', await says(0) === 'Inkove was updated. Reload it to draw this diagram.' && await c.js(`${view(0)}.querySelector('button')?.textContent`) === 'Reload', await c.js(`${view(0)}.textContent`));
t.ok('the code stays in sight, and nothing looks like a mistake in it', await c.js(`document.querySelector('.typed .code.diagram pre').getBoundingClientRect().height > 0 && !document.querySelector('.diagram-error')`));
await gone(false);
await c.until(`${view(0)}?.querySelector('svg')`, 'the diagram, drawn by itself', 12000);
t.ok('once the files are there, it is drawn by itself', /q0.*q1|q1.*q0/s.test(await drawn(0)) && !await says(0), await drawn(0));

// Only the part for another kind of diagram is gone
await gone(true);
await paste(code('sequenceDiagram\n  Ann->>Ben: Hello there'));
await c.until(`${view(1)}?.querySelector('.diagram-wait')`, 'a message for the second kind', 8000);
t.ok('a kind of diagram whose own part is gone says the same', (await says(1)).startsWith('Inkove was updated.') && !await c.js(`document.querySelector('.diagram-error')`), await c.js(`${view(1)}.textContent`));
const light = await c.js(`${view(0)}.innerHTML`);
await c.js(`document.documentElement.dataset.theme = 'dark'`); await sleep(700);
t.ok('a drawing that is there stays while the other colours are missing', (await drawn(0)).includes('q1'));
await gone(false); await online();
await c.until(`${view(1)}?.querySelector('svg')`, 'the second kind', 3500);
t.ok('back online, it is drawn at once', (await drawn(1)).includes('Hello there'), await drawn(1));
await c.until(`${view(0)}.innerHTML !== ${JSON.stringify(light)}`, 'the first one in the dark colours', 8000);
t.ok('and the first one gets its colours', (await drawn(0)).includes('q1'));
await c.js(`document.documentElement.dataset.theme = 'light'`); await sleep(300);

// No connection
server.stop(); await sleep(300);
await paste(code('stateDiagram-v2\n  [*] --> Asleep\n  Asleep --> Awake'));
await c.until(`${view(2)}?.querySelector('.diagram-wait')`, 'a message without a connection', 8000);
t.ok('without a connection it says so, and offers nothing that would not help', await says(2) === 'There is no connection. The diagram is drawn as soon as there is one.' && !await c.js(`${view(2)}.querySelector('button')`), await c.js(`${view(2)}.textContent`));
t.ok('what was drawn before is still there', (await drawn(1)).includes('Hello there'));
server = await serve(8459); await online();
await c.until(`${view(2)}?.querySelector('svg')`, 'the third diagram, back online', 12000);
t.ok('with the connection back, it is drawn by itself', (await drawn(2)).includes('Awake'), await drawn(2));

// Reload, right after typing
await gone(true);
await paste(code('pie\n  "Cats" : 3\n  "Dogs" : 5'));
await c.until(`${view(3)}?.querySelector('.diagram-wait button')`, 'the button to reload', 8000);
await gone(false);
await c.js(`(() => { const v = page.view, S = v.state.selection.constructor; v.dispatch(v.state.tr.setSelection(S.atEnd(v.state.doc))); v.focus(); window.old = true; })()`);
await c.type(' Typed just now.');
await c.js(`${view(3)}.scrollIntoView({ block: 'center' })`); await sleep(80);
const p = await c.center(`(${view(3)}?.querySelector('.diagram-wait button') ?? ${view(3)})`);
await c.mouse('mousePressed', p[0], p[1]); await c.mouse('mouseReleased', p[0], p[1]);
await c.until(`!window.old && window.page && document.querySelector('.typed')`, 'the page after reloading', 15000);
t.ok('Reload keeps what was typed just before', (await c.js(`document.querySelector('.typed').textContent`)).includes('Typed just now.'));
await c.js(`${view(3)}?.scrollIntoView({ block: 'center' })`);
await c.until(`${view(3)}?.querySelector('svg')`, 'the fourth diagram, after reloading', 12000);
t.ok('and draws the diagram', (await drawn(3)).includes('Dogs'), await drawn(3));
// The browser itself writes a line for each file that did not come.
const failed = t.done(c.errors.filter(e => !/dynamically imported module|preload/i.test(e))); server.stop(); await c.close(); process.exit(failed ? 1 : 0);
