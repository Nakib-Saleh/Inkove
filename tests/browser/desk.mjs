// "Open on iPad": what is on one device opens on the other at the same place, without getting in the way of someone who is
// writing or typing there. Also when it is asleep, has an older version, or has not got the page yet, and with more devices.
import { checks, open, serve, sleep } from './chrome.mjs';
const server = await serve(8488, { signal: true }), t = checks('desk');
const a = await open(server.url), b = await open(server.url, { width: 820, height: 1180 }), all = [a, b];
const end = async code => { await Promise.all(all.map(c => c.close())); server.stop(); process.exit(code); };
const fail = async e => { console.log(e.stack ?? e); await a.shot('desk-failed-a.png'); await b.shot('desk-failed-b.png'); t.done(all.flatMap(c => c.errors)); await end(1); };
process.on('uncaughtException', fail); process.on('unhandledRejection', fail);
const started = c => c.until('document.querySelector("#root > :not(.before-app)")', 'the app again', 15000);
const name = async (c, n) => { await c.js(`localStorage.setItem('device-name', ${JSON.stringify(n)}); location.reload()`); await started(c); };
const linked = (c, yes = true, ms = 20000) => c.until(`${yes ? '' : '!'}document.querySelector('.fast-dot, .fast-mark.live')`, yes ? 'connected' : 'not connected', ms);
const hash = c => c.js('location.hash'), says = (c, text, ms = 6000) => c.until(`document.querySelector('.toast span')?.textContent.includes(${JSON.stringify(text)})`, `"${text}"`, ms);
const bar = c => c.js(`document.querySelector('.desk-bar span')?.textContent ?? ''`), goes = (c, to, ms = 6000) => c.until(`location.hash === ${JSON.stringify(to)}`, `${to} on the other device`, ms);
const saved = () => sleep(700), calm = () => sleep(2800);   // longer than a touch counts
await name(a, 'Laptop'); await name(b, 'iPad'); await Promise.all([linked(a), linked(b)]);

/* ---------- a notebook, while the other device shows the library ---------- */
await a.click('New notebook'); await a.until('window.doc && doc.ink(doc.pages[0].id)', 'the notebook'); await a.click('Notebook name'); await a.type('Physics'); await a.key('Enter');
await a.js('for (let i = 0; i < 5; i++) doc.addPage(); 0'); const book = `#/notebook/${await a.js('doc.id')}`;
await b.until(`[...document.querySelectorAll('.shelf-grid .caption strong')].some(x => x.textContent === 'Physics')`, 'the notebook on the other device'); await saved();
await a.js('surface.jumpTo({ page: doc.pages[3].id, offset: -310 })'); await sleep(400);
t.ok('a quiet button names the other device', await a.js(`!!document.querySelector('.topbar .desk-button[aria-label="Open on iPad"]')`)); await a.shot('desk-1-button.png');
let began = Date.now(); await a.click('Open on iPad'); await goes(b, book); const took = Date.now() - began;
t.ok('it opens there at once', took < 1000, `${took} ms`); await b.until(`window.surface?.position()`, 'the pages');
const place = c => c.js('JSON.stringify([doc.pages.findIndex(p => p.id === surface.position().page), Math.round(surface.position().offset)])');
t.ok('at the same place', await place(b) === await place(a) && await place(a) === '[3,-310]', `${await place(a)} ${await place(b)}`);
await says(a, 'Opened on iPad'); await says(b, 'Opened from Laptop'); t.ok('both say so', true); await sleep(200); await b.shot('desk-2-opened.png');
await b.click('Back to "All notes"'); await goes(b, '#/'); t.ok('back returns to the library', await b.js(`!!document.querySelector('.page h1')`)); await calm();

/* ---------- a typed page ---------- */
await a.click('New page'); await a.until('window.layer?.view && window.page', 'the page'); await a.js(`document.querySelector('.text-title').focus()`); await a.type('Lecture 1');
await a.js(`(() => { const s = page.view.state, p = s.schema.nodes.paragraph; page.view.dispatch(s.tr.replaceWith(0, s.doc.content.size, Array.from({ length: 80 }, (_, i) => p.create(null, s.schema.text('Line ' + (i + 1) + '. ' + 'words that wrap '.repeat(3 + i % 9)))))); })()`); await sleep(1200);
const typed = `#/page/${await a.js('page.id')}`;
const cursorAt = (c, n) => c.js(`(() => { let at = 0; page.view.state.doc.forEach((x, pos, i) => { if (i === ${n - 1}) at = pos + 9; }); page.focus(); const s = page.view.state, S = s.selection.constructor; page.view.dispatch(s.tr.setSelection(S.near(s.doc.resolve(at))).scrollIntoView()); })()`);
const topOf = (c, n) => c.js(`Math.round(page.view.dom.children[${n - 1}].getBoundingClientRect().top - document.querySelector('.text-scroll').getBoundingClientRect().top)`);
await cursorAt(a, 40); await sleep(200); await a.js(`document.querySelector('.text-scroll').scrollTop += 200`); await sleep(100);
await a.click('Open on iPad'); await goes(b, typed); await b.until('window.page?.view.state.doc.childCount === 80', 'the text there'); await sleep(700);
const [ha, hb] = [await topOf(a, 40), await topOf(b, 40)];
t.ok('a page opens with the line with the cursor at the same height', Math.abs(ha - hb) <= 3 && ha > 0, `${ha} ${hb}`); await a.shot('desk-3-page.png'); await b.shot('desk-3-page-there.png');
await a.js(`document.querySelector('.text-scroll').scrollTop += 1500`); await sleep(200); const first = await a.js(`(() => { const top = document.querySelector('.text-scroll').getBoundingClientRect().top; return [...page.view.dom.children].findIndex(x => x.getBoundingClientRect().bottom > top + 12) + 1; })()`);
const was = await b.js(`document.querySelector('.text-scroll').scrollTop`);
await a.click('Open on iPad'); await sleep(900); const tops = [await topOf(b, first), await topOf(b, first + 1)];
t.ok('the page that is open already goes to what is at the top here', tops[0] <= 14 && tops[1] > -14, `line ${first}: ${tops}`);
await b.click('Back to "Lecture 1"'); await sleep(200); t.ok('and back goes to where it was in it', Math.abs(await b.js(`document.querySelector('.text-scroll').scrollTop`) - was) < 40, `${was} ${await b.js(`document.querySelector('.text-scroll').scrollTop`)}`); await calm();

/* ---------- a database ---------- */
await a.click('New database'); await a.until('document.querySelector(".base-table")', 'the table'); await sleep(250); await a.type('Tasks'); await a.key('Enter');
await a.click('Calendar'); await a.until(`document.querySelector('.base-tabs [aria-selected=true]')?.textContent === 'Calendar'`, 'the calendar'); await saved();
const base = await hash(a); await a.click('Open on iPad'); await goes(b, base);
t.ok('a database opens at the same view', await b.until(`document.querySelector('.base-tabs [aria-selected=true]')?.textContent === 'Calendar'`, 'the calendar there', 5000).then(() => true, () => false));
await a.click('Table'); await sleep(200); await a.click('Open on iPad'); t.ok('also when it is open there already', await b.until(`document.querySelector('.base-tabs [aria-selected=true]')?.textContent === 'Table'`, 'the table there', 5000).then(() => true, () => false));
await a.click('Actions for Physics'); await sleep(80); t.ok('it is in the menu of everything in the library', await a.js(`[...document.querySelectorAll('.menu button')].some(x => x.textContent === 'Open on iPad' && !x.disabled)`)); await a.shot('desk-4-menu.png');
await a.click('Open on iPad'); await goes(b, book); t.ok('and opens it from there', true); await b.until('window.surface?.position()', 'the pages');

/* ---------- while it is written on ---------- */
await b.js('surface.jumpTo({ page: doc.pages[1].id, offset: -200 })'); await sleep(500);
await b.draw(u => [300 + 200 * u, 500 + 20 * Math.sin(u * 9)], 250); const wrote = await place(b), pageThere = `Open "Tasks" from Laptop?`;
await a.click('Open on iPad'); await says(a, 'iPad is in use, so it asks there first.'); await b.until(`document.querySelector('.desk-bar')`, 'the bar');
t.ok('while it is written on, a small bar asks first', await bar(b) === pageThere && await hash(b) === book, await bar(b)); await sleep(150); await b.shot('desk-5-bar.png');
await b.draw(u => [300 + 200 * u, 700 + 20 * Math.sin(u * 9)], 250); t.ok('writing goes on under it', await b.js('doc.ink(doc.pages[1].id).length') === 2 && !!await bar(b));
// A hand rests on the page while a finger taps the button
const tap = async (c, label) => { const [x, y] = await c.center(c.byLabel(label)); await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 600, y: 1000, id: 1, radiusX: 50, radiusY: 50 }] }); await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 600, y: 1000, id: 1, radiusX: 50, radiusY: 50 }, { x, y, id: 2 }] }); await c.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [{ x: 600, y: 1000, id: 1, radiusX: 50, radiusY: 50 }] }); await sleep(60); await c.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); };
await tap(b, 'Not now'); await sleep(150); t.ok('"Not now" takes the bar away, and nothing moved', !await bar(b) && await hash(b) === book && await place(b) === wrote, `${wrote} ${await place(b)}`);
await a.click('Open on iPad'); await b.until(`document.querySelector('.desk-bar')`, 'the bar again'); await sleep(100); await tap(b, 'Open'); await goes(b, base);
t.ok('"Open" opens it', !await bar(b)); await b.click('Back to "Physics"'); await goes(b, book); await b.until('window.surface?.position()', 'the pages'); await sleep(300);
t.ok('back is where the pen was', await place(b) === wrote, `${wrote} ${await place(b)}`);

/* ---------- while it is typed on ---------- */
await b.js(`location.hash = '${typed}'`); await b.until(`window.page?.id === '${typed.slice(7)}'`, 'the page'); await sleep(300); await cursorAt(b, 5); await b.type('typed here ');
await a.click('Open on iPad'); await b.until(`document.querySelector('.desk-bar')`, 'the bar'); began = Date.now(); await b.type('and on ');
const [nx, ny] = await b.center(b.byLabel('Not now')); await b.mouse('mousePressed', nx, ny); await b.mouse('mouseReleased', nx, ny); await sleep(100); await b.type('and on.');
t.ok('typing goes on, also after "Not now"', (await b.js('page.view.state.doc.child(4).textContent')).includes('typed here and on and on.') && await hash(b) === typed && !await bar(b), await b.js('page.view.state.doc.child(4).textContent'));
await a.click('Open on iPad'); await b.until(`document.querySelector('.desk-bar')`, 'the bar'); began = Date.now();
await b.until(`!document.querySelector('.desk-bar')`, 'the bar to go away', 17000); const stood = Date.now() - began; t.ok('the bar goes away by itself', stood > 9000 && stood < 16000 && await hash(b) === typed, `${stood} ms`);
await b.js(`location.hash = '#/'`); await b.js('location.reload()'); await started(b); await Promise.all([linked(b), sleep(800)]); await linked(a);

/* ---------- what has not arrived there yet ---------- */
await a.js(`(() => { const P = syncTest.Link.prototype, send = P.send; window.held = []; window.letGo = () => { P.send = send; held.splice(0).forEach(f => f()); }; P.send = function (m, f) { return m.t === 'recs' ? new Promise(ok => held.push(() => ok(send.call(this, m, f)))) : send.call(this, m, f); }; })()`);
await a.click('New page'); await a.until(`window.page?.id !== '${typed.slice(7)}' && window.layer?.view`, 'a new page'); await sleep(150); await a.type('Just made'); await a.key('Enter'); await a.type('With text.'); await sleep(900);
const fresh = await hash(a); await a.click('Open on iPad'); await b.until(`document.querySelector('.desk-bar')`, 'the bar'); await says(a, 'Waiting until "Just made" is on iPad'); await sleep(400);
t.ok('it says that it waits, on both', await bar(b) === 'Waiting for a page from Laptop…' && await hash(b) === '#/', await bar(b)); await b.shot('desk-6-waiting.png');
await a.js('letGo()'); await goes(b, fresh); await b.until(`window.page?.view.state.doc.textContent === 'With text.'`, 'its text'); t.ok('and opens it when it has come, with its text', !await bar(b)); await says(a, 'Opened on iPad');
await b.click('Go back'); await goes(b, '#/'); t.ok('"Go back" in the message does that', true); await calm();
await a.js(`(() => { const P = syncTest.Link.prototype, send = P.send; window.letGo = () => { P.send = send; }; P.send = function (m, f) { return m.t === 'recs' ? Promise.resolve() : send.call(this, m, f); }; })()`);
await a.click('New notebook'); await a.until(`location.hash.startsWith('#/notebook/') && location.hash !== '${book}'`, 'another notebook'); await sleep(500); await a.click('Open on iPad'); await says(a, 'is not on iPad yet. Try again in a moment.', 13000); await says(b, 'The notebook from Laptop is not here yet.');
t.ok('when it does not come, both say so', await hash(b) === '#/' && !await bar(b)); await a.js('letGo()');

/* ---------- a device that is asleep ---------- */
await a.js(`location.hash = '${book}'`); await sleep(400);
await b.send('Debugger.enable'); await b.send('Debugger.pause'); await sleep(150);   // stands still, as Safari does with an app in the background
began = Date.now(); await a.click('Open on iPad'); await says(a, 'iPad didn\'t answer. Open Inkove on its screen, then try again.', 7000); const waited = Date.now() - began;
t.ok('a device that is asleep: it says within seconds that it did not answer', waited < 5000, `${waited} ms`); await a.shot('desk-7-silent.png');
await b.send('Debugger.resume'); await b.send('Debugger.disable'); await sleep(1500);
t.ok('and nothing opens there when it wakes up', await hash(b) === '#/' && !await bar(b), await hash(b));

/* ---------- an older version ---------- */
await Promise.all([linked(a), linked(b)]);
await b.js(`(() => { const P = syncTest.Link.prototype, send = P.send; window.newer = () => { P.send = send; }; P.send = function (m, f) { if (m.t === 'desk') return Promise.resolve(); const { desk, ...rest } = m; return send.call(this, rest, f); }; syncTest.drop(); })()`);
await linked(a, false, 8000).catch(() => {}); await linked(a); await sleep(500);
await a.click('Open on iPad'); await says(a, 'Update Inkove on iPad first'); t.ok('an older version there: it says to update it first', await hash(b) === '#/');
await b.js('newer(); syncTest.drop(); 0'); await linked(a, false, 8000).catch(() => {}); await Promise.all([linked(a), linked(b)]);

/* ---------- a second tab, which has no connection of its own ---------- */
await a.send('Runtime.evaluate', { expression: `window.tab = open(location.href.split('#')[0] + '${typed}'); 0`, userGesture: true });
await a.until(`tab.document.querySelector('.desk-button[aria-label="Open on iPad"]')`, 'the button in the second tab', 20000); await a.until('tab.page?.view', 'its page'); await sleep(300);
await a.js(`tab.document.querySelector('.desk-button').click()`); await goes(b, typed); await a.until(`tab.document.querySelector('.toast span')?.textContent === 'Opened on iPad'`, 'the answer in the second tab');
t.ok('it can ask too', !await a.js(`document.querySelector('.toast')?.textContent.includes('Opened on iPad')`)); await sleep(500);
const [front, back] = [await a.js('tab.document.visibilityState'), await a.js('document.visibilityState')];
await b.js(`location.hash = '${book}'`); await b.until('window.surface?.position()', 'the pages'); await sleep(2600); await b.click('Open on Laptop'); await says(b, 'Opened on Laptop');
if (front === 'visible' && back === 'hidden') { await a.until(`tab.location.hash === '${book}'`, 'the notebook in the second tab'); t.ok('and what comes from the other device opens in the tab that is on the screen', await hash(a) !== await a.js('tab.location.hash') || await hash(a) === book && !await a.js(`document.querySelector('.toast')?.textContent.includes('Opened from iPad')`)); }
else console.log(`  the tabs are ${back} and ${front}, so which one opens it was not tested`);
await a.js('tab.close(); 0'); await sleep(300); await b.js(`location.hash = '#/'`);

/* ---------- more devices ---------- */
const c = await open(server.url, { width: 390, height: 844, dark: true }); all.push(c); await name(c, 'Phone'); await linked(c);
await a.until(`document.querySelector('.desk-button')?.getAttribute('aria-label') === 'Open on another device'`, 'two devices', 20000);
await c.until(`[...document.querySelectorAll('.shelf-grid .caption strong')].some(x => x.textContent === 'Lecture 1')`, 'the notes on the third device', 10000); await sleep(500);
await a.click('Open on another device'); await sleep(80); t.ok('with more devices there is a small choice', await a.js(`[...document.querySelectorAll('.menu button')].map(x => x.textContent).sort().join()`) === 'Open on Phone,Open on iPad'); await a.shot('desk-8-choice.png'); await a.key('Escape');
await a.js(`location.hash = '${book}'`); await a.until('window.surface?.position()', 'the notebook'); await a.click('Open on another device'); await a.click('Open on Phone'); await goes(c, book); t.ok('and only that one opens it', await hash(b) === '#/'); await sleep(500); await c.shot('desk-9-phone.png');
await c.draw(c.line(100, 400, 240, 420), 150); await a.js(`location.hash = '${typed}'`); await a.until('document.querySelector(".text-scroll")', 'the page'); await sleep(300); await a.click('Open on another device'); await a.click('Open on Phone'); await c.until(`document.querySelector('.desk-bar')`, 'the bar'); await sleep(200); await c.shot('desk-10-phone-bar-dark.png');
const box = await c.js(`(() => { const r = document.querySelector('.desk-bar').getBoundingClientRect(), o = document.querySelector('.desk-bar .solid').getBoundingClientRect(), top = document.querySelector('.topbar').getBoundingClientRect(); return [r.left >= 0, r.right <= innerWidth, o.height >= 40, r.top >= top.bottom]; })()`); t.ok('the bar fits on a phone', box.every(Boolean), JSON.stringify(box));
await c.js(`localStorage.setItem('sync-fast', 'off'); location.reload()`); await b.js(`localStorage.setItem('sync-fast', 'off'); location.reload()`);

/* ---------- no other device ---------- */
await a.until(`!document.querySelector('.desk-button')`, 'the button gone', 15000); t.ok('without another device there is no button', true);
await a.click('Page actions'); await sleep(80); t.ok('only a quiet line in the menu, which says why', await a.js(`(() => { const x = [...document.querySelectorAll('.menu button')].find(x => x.textContent.startsWith('Open on another device')); return x?.disabled && x.textContent.includes('No other device is connected'); })()`)); await a.shot('desk-11-alone.png');
await end(t.done(all.flatMap(x => x.errors)) ? 1 : 0);
