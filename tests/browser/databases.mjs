// Databases: the table with keys, mouse and fingers, kinds of columns, sorting and filtering, the board and the calendar, with 500 rows.
import { checks, open, sleep } from './chrome.mjs';
const c = await open(process.argv[2], { width: 1180, height: 820 }), t = checks('databases');
process.on('uncaughtException', async e => { console.log(e.stack); await c.shot('base-failed.png'); t.done(c.errors); process.exit(1); });
const at = async (sel, dx = 0) => { const p = await c.center(sel); if (!p) throw new Error(`Not there: ${sel}`); await c.mouse('mousePressed', p[0] + dx, p[1]); await c.mouse('mouseReleased', p[0] + dx, p[1]); await sleep(90); };
const tap = async sel => { const p = await c.center(sel); await c.touchAt('touchStart', p); await c.touchAt('touchEnd'); await sleep(120); };
/** The cell of a row in a column, by their names. */
const cell = (row, col) => `([...document.querySelectorAll('.base-rows .base-row')].find(r => r.querySelector('[data-col=name]').getAttribute('aria-label') === ${JSON.stringify(`Name: ${row}`)})?.querySelector('[aria-label^=${JSON.stringify(`${col}: `)}]'))`;
const says = async (row, col) => (await c.js(`${cell(row, col)}?.getAttribute('aria-label')`))?.slice(col.length + 2);
const names = () => c.js(`[...document.querySelectorAll('.base-rows .base-row')].sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top).map(r => r.querySelector('[data-col=name]').getAttribute('aria-label').slice(6))`);
const is = async (what, got, want) => { const g = await got; t.ok(what, JSON.stringify(g) === JSON.stringify(want), `got ${JSON.stringify(g)}, wanted ${JSON.stringify(want)}`); };
const day = n => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const drag = async ([x0, y0], [x1, y1], pointer = c.mouse) => { await pointer('mousePressed', x0, y0); for (let i = 1; i <= 12; i++) { await pointer('mouseMoved', x0 + (x1 - x0) * i / 12, y0 + (y1 - y0) * i / 12); await sleep(16); } await sleep(60); await pointer('mouseReleased', x1, y1); await sleep(400); };
/** A finger that rests first, and then moves. */
const carry = async ([x0, y0], [x1, y1], rest = 400) => { await c.touchAt('touchStart', [x0, y0]); await sleep(rest); for (let i = 1; i <= 12; i++) { await c.touchAt('touchMove', [x0 + (x1 - x0) * i / 12, y0 + (y1 - y0) * i / 12]); await sleep(16); } await sleep(60); await c.touchAt('touchEnd'); await sleep(400); };

/* ---------- a new one, and the keyboard ---------- */
await c.click('New database'); await c.until('document.querySelector(".base-table")', 'the table'); await sleep(250);
await c.type('Assignments'); await c.key('Enter');
const id = await c.js('location.hash.split("/")[2]');
await is('it starts with three views', c.js(`[...document.querySelectorAll('.base-tabs [role=tab]')].map(b => b.textContent)`), ['Table', 'Board', 'Calendar']);
await is('and with a name, a status and a date', c.js(`[...document.querySelectorAll('[role=columnheader]')].map(b => b.textContent)`), ['Name', 'Status', 'Date']);
await at('.base-new button');
for (const n of ['Essay on Hume', 'Lab report', 'Problem set']) { await c.type(n); await c.key('Enter'); await sleep(60); }
await is('Enter adds one page after another', names(), ['Essay on Hume', 'Lab report', 'Problem set']);
await c.key('Escape');
await at(cell('Lab report', 'Name'));
await c.type(' 3'); await c.key('Tab'); await is('typing in a name changes it', names(), ['Essay on Hume', 'Lab report 3', 'Problem set']);
await is('Tab goes to the next cell', c.js(`document.querySelector('.base-rows [aria-selected=true]')?.getAttribute('aria-label')`), 'Status: empty');
await c.key('Enter'); await sleep(80); await c.type('doi'); await sleep(60); await c.key('Enter'); await sleep(80);
await is('a choice can be found by typing', says('Lab report 3', 'Status'), 'Doing');
await c.key('ArrowDown'); await c.key('Enter'); await sleep(80); await c.type('Waiting'); await sleep(60); await c.key('Enter'); await sleep(80);
await is('a new choice is made by typing it', says('Problem set', 'Status'), 'Waiting');
await c.key('ArrowUp'); await c.key('ArrowUp'); await c.key('ArrowLeft'); await c.key('x'); await c.type('yz'); await c.key('Escape'); await sleep(60);
await is('Escape leaves a cell as it was', names(), ['Essay on Hume', 'Lab report 3', 'Problem set']);
await c.key('q'); await c.type('uiz'); await c.key('ArrowDown'); await sleep(60);
await is('a letter starts a new value', names(), ['quiz', 'Lab report 3', 'Problem set']);
await is('and the arrow goes on to the next row', c.js(`document.querySelector('.base-rows [aria-selected=true]')?.getAttribute('aria-label')`), 'Name: Lab report 3');
await c.key('z', 2); await sleep(80); await is('Ctrl+Z takes it back', names(), ['Essay on Hume', 'Lab report 3', 'Problem set']);
await c.key('y', 2); await sleep(80); await c.key('z', 2); await sleep(80); await is('also after doing it again', names(), ['Essay on Hume', 'Lab report 3', 'Problem set']);
await c.key('ArrowRight'); await c.key('Delete'); await sleep(60); await is('Delete empties a cell', says('Lab report 3', 'Status'), 'empty');
await c.key('z', 2); await sleep(80); await is('and that can be undone', says('Lab report 3', 'Status'), 'Doing');
await at(cell('Problem set', 'Date')); await sleep(80); await c.click('Tomorrow'); await sleep(80);
await is('a day is picked', c.js(`baseTest.rowsIn('${id}').find(r => r.title === 'Problem set')['p:' + baseTest.fieldsOf(baseTest.getItem('${id}')).find(f => f.kind === 'date').id]`), day(1));
// Safari's own calendar for the date box has no Enter: a day is set there, and then a tap goes elsewhere.
const dueNow = `baseTest.rowsIn('${id}').find(r => r.title === 'Problem set')['p:' + baseTest.fieldsOf(baseTest.getItem('${id}')).find(f => f.kind === 'date').id]`;
const setDay = d => c.js(`{ const i = document.querySelector('.day-pop input'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, '${d}'); i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })); }`);
await at(cell('Problem set', 'Date')); await sleep(80); await setDay(day(3)); await c.mouse('mousePressed', 900, 780); await c.mouse('mouseReleased', 900, 780); await sleep(80);
await is('a day set in the date box is kept when you tap elsewhere', c.js(dueNow), day(3));
await at(cell('Problem set', 'Date')); await sleep(80); await setDay(day(5)); await c.key('Escape'); await sleep(80);
await is('and Escape leaves the day as it was', c.js(dueNow), day(3));
await at(cell('Problem set', 'Date')); await sleep(80); await c.click('Tomorrow'); await sleep(80);
await c.shot('base-1-table.png');

/* ---------- columns ---------- */
await c.click('Add a column'); await c.click('Text'); await sleep(100);
await at(cell('Essay on Hume', 'Text')); await c.type('12.5'); await c.key('Enter'); await c.key('Enter'); await sleep(60); await c.type('about 20'); await c.key('Enter'); await sleep(80);
await c.click('Column Text'); await c.until(`document.querySelector('.popover input')`, 'the menu'); await at('.popover input'); await c.js(`document.querySelector('.popover input').select()`); await c.type('Weight'); await c.key('Enter'); await c.key('Escape'); await sleep(100);
await is('a column can be renamed', c.js(`[...document.querySelectorAll('[role=columnheader]')].map(b => b.textContent)`), ['Name', 'Status', 'Date', 'Weight']);
await c.click('Column Weight'); await c.js(`[...document.querySelectorAll('.popover .line')].find(b => b.textContent.startsWith('Kind')).click()`); await sleep(60); await c.click('Number'); await sleep(150);
await is('text becomes numbers', says('Essay on Hume', 'Weight'), '12.5');
await is('and what is no number is kept beside it', says('Lab report 3', 'Weight (before)'), 'about 20');
await c.shot('base-2-kind.png');
await c.click('Undo'); await sleep(120);
await is('changing a kind can be undone', says('Lab report 3', 'Weight'), 'about 20');
await c.click('Column Weight'); await c.click('Delete column'); await sleep(100);
await is('a column can be deleted', c.js(`document.querySelectorAll('[role=columnheader]').length`), 3);
await c.js(`[...document.querySelectorAll('.toast button')].find(b => b.textContent === 'Undo').click()`); await sleep(100);
await is('and comes back with its values', says('Lab report 3', 'Weight'), 'about 20');
const head = name => c.center(`([...document.querySelectorAll('[role=columnheader]')].find(h => h.textContent === ${JSON.stringify(name)}))`);
{ const a = await head('Weight'), b = await head('Status'); await drag(a, [b[0] - 60, b[1]]); }
await is('a column is dragged to another place', c.js(`[...document.querySelectorAll('[role=columnheader]')].map(b => b.textContent)`), ['Name', 'Weight', 'Status', 'Date']);
{ const [x, y] = await c.center('[data-head=name] .base-wider'); await drag([x, y], [x + 70, y]); }
await is('and made wider', c.js(`Math.round(document.querySelector('[data-head=name]').getBoundingClientRect().width)`), 34 + 280 + 70);
await sleep(700);   // saved
await c.js('location.reload()'); await c.until('document.querySelector(".base-rows .base-row")', 'the table again', 15000); await sleep(300);
await is('all of it is there after opening the app again', c.js(`[...document.querySelectorAll('[role=columnheader]')].map(b => b.textContent + ' ' + Math.round(b.getBoundingClientRect().width))`), ['Name 384', 'Weight 170', 'Status 170', 'Date 170']);
await is('with the values', says('Lab report 3', 'Weight'), 'about 20');

/* ---------- 500 rows ---------- */
await c.js(`(async () => { const b = baseTest.getItem('${id}'), f = baseTest.fieldsOf(b), s = f.find(x => x.kind === 'choice'), d = f.find(x => x.kind === 'date'), now = Date.now(), day = n => { const d = new Date(); d.setDate(d.getDate() + n); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  await baseTest.addPages([], [], Array.from({ length: 497 }, (_, i) => ({ id: crypto.randomUUID(), kind: 'page', parent: '${id}', title: 'Assignment ' + (i + 1), order: now + i, created: now, updated: now, trashed: null, ['p:' + s.id]: i % 7 ? s.choices[i % 3].id : null, ['p:' + d.id]: i % 11 ? day(i % 40 - 12) : null }))); })()`);
await c.send('Emulation.setCPUThrottlingRate', { rate: 4 });   // closer to an iPad than a laptop is
await c.js(`location.hash = '#/'`); await sleep(500);
const opened = await c.js(`(async () => { const t = performance.now(); location.hash = '#/base/${id}'; while (!document.querySelector('.base-rows .base-row')) await new Promise(r => requestAnimationFrame(r)); await new Promise(r => requestAnimationFrame(() => setTimeout(r))); return performance.now() - t; })()`);
await is('only the rows near the screen are drawn', c.js(`document.querySelectorAll('.base-rows .base-row').length < 60`), true);
const frames = await c.js(`(async () => { const s = document.querySelector('.base-scroll'), out = []; let last = performance.now(); for (let i = 0; i < 90; i++) { s.scrollTop += 90; await new Promise(r => requestAnimationFrame(r)); const n = performance.now(); out.push(n - last); last = n; } return out.sort((a, b) => a - b); })()`);
await sleep(100);
await is('what is on the screen after scrolling is drawn', c.js(`(() => { const s = document.querySelector('.base-scroll').getBoundingClientRect(); return [0.2, 0.5, 0.95].every(k => document.elementFromPoint(s.left + 200, s.top + s.height * k)?.closest('.base-row')); })()`), true);
// One change draws only its own row, and nothing in the sidebar.
const drawn = await c.js(`(async () => { const seen = new Set(), side = []; const o = new MutationObserver(l => l.forEach(m => { const e = m.target.nodeType === 1 ? m.target : m.target.parentElement; (e.closest('.sidebar') ? side : (e.closest('[data-row]') && seen.add(e.closest('[data-row]').dataset.row), [])).push(1); }));
  const row = document.querySelector('.base-rows .base-row').dataset.row, t = performance.now(); o.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true });
  baseTest.change('${id}', [[row, { title: 'Changed' }]]); await new Promise(r => requestAnimationFrame(() => setTimeout(r))); o.disconnect(); return { rows: seen.size, side: side.length, ms: performance.now() - t }; })()`);
t.ok('one change draws one row and no sidebar', drawn.rows === 1 && !drawn.side, JSON.stringify(drawn));
console.log(`  500 rows, processor slowed 4 times: opens in ${Math.round(opened)} ms; scrolling frames: half under ${frames[45].toFixed(1)} ms, 95% under ${frames[85].toFixed(1)} ms; one change ${drawn.ms.toFixed(1)} ms`);
await c.send('Emulation.setCPUThrottlingRate', { rate: 1 });
await c.click('Undo'); await sleep(100);
// Filtering and sorting all of them, and scrolling with a finger
await c.send('Emulation.setCPUThrottlingRate', { rate: 4 });
await c.click('Filter'); await c.click('Add a filter'); await sleep(300);
const timed = (label, value) => c.js(`(async () => { const s = [...document.querySelectorAll('.popover select')].${label}, o = [...s.options].find(o => o.textContent === ${JSON.stringify(value)}); const t = performance.now(); s.value = o.value; s.dispatchEvent(new Event('change', { bubbles: true })); await new Promise(r => requestAnimationFrame(() => setTimeout(r))); return performance.now() - t; })()`);
const filter = await timed(`find(s => s.getAttribute('aria-label') === 'Choice')`, 'Done');
const shown = await c.js(`[...document.querySelectorAll('.base-rows .base-row .k-choice')].map(x => x.textContent)`); t.ok('a filter over 500 rows shows only what fits', shown.length > 5 && shown.every(x => x === 'Done'), shown.join());
await c.click('Take this filter away'); await c.key('Escape'); await c.click('Sort'); await c.click('Add a sorting'); await sleep(300); const sort = await timed('at(1)', 'Down'); await c.click('Take this sorting away'); await c.key('Escape'); await sleep(200);
await c.js(`document.querySelector('.base-scroll').scrollTop = 0`); const flicks = []; await sleep(200);
await c.js(`(() => { window.flick = []; let last = performance.now(); const step = () => { const n = performance.now(); flick.push(n - last); last = n; if (!window.still) requestAnimationFrame(step); }; requestAnimationFrame(step); })()`);
for (let i = 0; i < 4; i++) await c.fingers([c.line(500, 700, 500, 150)], 180); flicks.push(...await c.js(`(() => { const f = flick.slice(1).sort((a, b) => a - b); window.still = true; return f; })()`));
console.log(`  a filter ${filter.toFixed(0)} ms, a sorting ${sort.toFixed(0)} ms; scrolling with a finger, ${flicks.length} frames: half under ${flicks[flicks.length >> 1].toFixed(1)} ms, 95% under ${flicks[Math.floor(flicks.length * 0.95)].toFixed(1)} ms, longest ${flicks.at(-1).toFixed(1)} ms`);
await c.send('Emulation.setCPUThrottlingRate', { rate: 1 });

/* ---------- fingers in the table ---------- */
await c.js(`document.querySelector('.base-scroll').scrollTop = 0`); await sleep(150);
{ const [x, y] = await c.center(cell('Assignment 5', 'Status')); await c.fingers([c.line(x, y, x + 4, y - 300)], 250, { lift: false }); await sleep(150); await c.touchAt('touchEnd'); await sleep(300); }
t.ok('a finger that moves scrolls, and opens nothing', await c.js(`document.querySelector('.base-scroll').scrollTop > 100 && !document.querySelector('.popover, .base-rows input')`));
// The finger stopped before it lifted, so the list doesn't glide on: a tap during that would only stop it, like everywhere else.
await c.js(`document.querySelector('.base-scroll').scrollTop = 0`); await sleep(150);
await tap(cell('Assignment 5', 'Name'));
t.ok('a tap starts typing', await c.js(`document.activeElement?.matches('.base-rows .type-box')`)); await c.type(' b'); 
await tap(cell('Assignment 6', 'Name')); await sleep(300);
await is('a tap on another cell keeps what was typed', c.js(`baseTest.rowsIn('${id}').some(r => r.title === 'Assignment 5 b')`), true);
t.ok('and goes on in that cell', await c.js(`document.activeElement?.getAttribute('aria-label') === 'Name' && document.activeElement.value === 'Assignment 6'`));
await c.key('Escape');

/* ---------- filter and sort ---------- */
await c.click('Filter'); await c.click('Add a filter'); await sleep(80);
await c.js(`(() => { const s = document.querySelector('.popover [aria-label=Choice]'); s.value = [...s.options].find(o => o.textContent === 'Waiting').value; s.dispatchEvent(new Event('change', { bubbles: true })); })()`); await sleep(100);
await is('a filter shows only what fits', names(), ['Problem set']); await c.key('Escape');
await at('.base-new button'); await c.type('Reading'); await c.key('Enter'); await c.key('Escape'); await sleep(100);
await is('a page added there gets what the filter asks for', says('Reading', 'Status'), 'Waiting');
await c.click('Sort'); await c.click('Add a sorting'); await sleep(80);
await c.js(`(() => { const [by, way] = document.querySelectorAll('.popover select'); by.value = 'name'; by.dispatchEvent(new Event('change', { bubbles: true })); })()`); await sleep(60);
await c.js(`(() => { const [, way] = document.querySelectorAll('.popover select'); way.value = 'down'; way.dispatchEvent(new Event('change', { bubbles: true })); })()`); await sleep(100); await c.shot('base-3-sorted.png'); await c.key('Escape');
await is('sorting puts them in order', names(), ['Reading', 'Problem set']);
// While a name is typed its row stays, and moves when it is left.
await at(cell('Reading', 'Name')); await c.js(`document.activeElement.select()`); await c.type('A first'); await is('a row keeps its place while it is typed in', c.js(`document.querySelectorAll('.base-rows .base-row input').length`), 1);
await c.key('Enter'); await sleep(500); await is('and finds its new one after', names(), ['Problem set', 'A first']);
await c.click('Filter (1)'); await c.click('Take this filter away'); await c.key('Escape'); await c.click('Sort (1)'); await c.click('Take this sorting away'); await c.key('Escape'); await sleep(100);

/* ---------- the board ---------- */
await c.click('Board'); await sleep(250);
const col = name => `document.querySelector('.base-group[aria-label=${JSON.stringify(name)}]')`, card = name => `([...document.querySelectorAll('.base-card')].find(e => e.getAttribute('aria-label') === ${JSON.stringify(name)}))`;
const inCol = name => c.js(`${card(name)}?.closest('.base-group').getAttribute('aria-label')`);
await is('a column for each choice, and one without', c.js(`[...document.querySelectorAll('.base-group')].map(g => g.getAttribute('aria-label'))`), ['To do', 'Doing', 'Done', 'Waiting', 'No status']);
await is('it draws only the cards near the screen', c.js(`document.querySelectorAll('.base-card').length < 260`), true);
const to = await c.center(`(${col('To do')}.querySelector('.base-card'))`);
await is('a card starts in its column', inCol('Lab report 3'), 'Doing');
await drag(await c.center(card('Lab report 3')), [to[0], to[1] + 40]); await is('a card is dragged with the mouse', inCol('Lab report 3'), 'To do');
await c.shot('base-4-board.png');
const done = await c.center(`(${col('Done')}.querySelector('.base-card'))`);
await carry(await c.center(card('Lab report 3')), [done[0], done[1] + 10]); await is('and with a finger that rests on it first', inCol('Lab report 3'), 'Done');
t.ok('dragging did not open the page', await c.js(`location.hash === '#/base/${id}'`));
{ const p = await c.center(card('Lab report 3')); await c.fingers([c.line(p[0], p[1] + 200, p[0], p[1] - 100)], 200); await sleep(500); } await is('a finger that moves at once only scrolls', inCol('Lab report 3'), 'Done');
await c.js(`document.querySelector('.base-scroll').scrollTop = 0`); await sleep(200);
await drag(await c.center(card('Lab report 3')), to, c.pen); await is('and with the pen', inCol('Lab report 3'), 'To do');
await c.key('z', 2); await sleep(150); await is('undo puts it back', inCol('Lab report 3'), 'Done');
await c.click('New in Done'); await sleep(60); await c.type('Poster'); await c.key('Enter'); await c.key('Escape'); await sleep(250);
await is('a new card gets the choice of its column', c.js(`(() => { const s = baseTest.fieldsOf(baseTest.getItem('${id}')).find(f => f.kind === 'choice'), r = baseTest.rowsIn('${id}').find(r => r.title === 'Poster'); return s.choices.find(c => c.id === r['p:' + s.id]).name; })()`), 'Done');

/* ---------- the calendar ---------- */
await c.js(`document.querySelector('.base-scroll').scrollTo(0, 0)`); await c.click('Calendar'); await sleep(250);
const box = d => `document.querySelector('[data-day="${d}"]')`, on = name => c.js(`(() => { const f = baseTest.fieldsOf(baseTest.getItem('${id}')).find(f => f.kind === 'date'); return baseTest.rowsIn('${id}').find(r => r.title === ${JSON.stringify(name)})?.['p:' + f.id] ?? null; })()`);
await c.click('Next month'); await c.click('Next month'); await c.click('Next month'); await sleep(100);
const month = await c.js(`[...document.querySelectorAll('.base-day:not(.out)')].map(d => d.dataset.day)`), [one, two] = [month[8], month[17]];
await tap(box(one).replace('document', '(document') + ')'); await c.until(`document.querySelector('.day-list input')`, 'the window of a day');
await c.type('Exam'); await c.key('Enter'); await sleep(100); await c.key('Escape'); await sleep(100);
await is('tapping a day adds a page on it', on('Exam'), one);
const chip = `([...document.querySelectorAll('.base-chip')].find(e => e.textContent === 'Exam'))`;
await drag(await c.center(chip), await c.center(`(${box(two)})`)); await is('it is dragged to another day', on('Exam'), two);
await carry(await c.center(chip), await c.center(`(${box(one)})`)); await is('also with a finger', on('Exam'), one);
await c.click('Undo'); await sleep(100); await is('and back with undo', on('Exam'), two);
await c.click('Today'); await sleep(100); await is('Today goes back to this month', c.js(`!!document.querySelector('.base-day.now')`), true);
await at(`.base-day[data-day="${day(0)}"] b`); await at('.day-list input'); await c.type('Typed and left'); await c.mouse('mousePressed', 1170, 60); await c.mouse('mouseReleased', 1170, 60); await sleep(150);
t.ok('a name typed on a day is kept when the window is left by clicking elsewhere', (await c.js(`baseTest.rowsIn('${id}').map(r => r.title)`)).includes('Typed and left')); await c.js(`(() => { const r = baseTest.rowsIn('${id}').find(r => r.title === 'Typed and left'); if (r) baseTest.change('${id}', [[r.id, { trashed: Date.now() }]]); })()`); await sleep(80);
await c.shot('base-5-calendar.png');
await at(chip.replace('Exam', 'Assignment 14').replace('=== ', '=== ')); await sleep(500);
await is('a tap on a page opens it', c.js(`document.querySelector('.text-title')?.value`), 'Assignment 14');
await c.click('Back to Assignments'); await sleep(300); await is('and back is the calendar again', c.js(`!!document.querySelector('.base-calendar')`), true);

/* ---------- views ---------- */
await c.click('Add a view'); await c.until(`document.querySelector('.popover')`, 'the kinds of views'); await c.click('Board'); await sleep(150);
await at('.base-tabs [aria-selected=true]'); await sleep(80); await at('.popover input'); await c.js(`document.querySelector('.popover input').select()`); await c.type('This week'); await c.key('Enter'); await c.key('Escape'); await sleep(100);
await is('a view can be added and renamed', c.js(`[...document.querySelectorAll('.base-tabs [role=tab]')].map(b => b.textContent)`), ['Table', 'Board', 'Calendar', 'This week']);
await at('.base-tabs [aria-selected=true]'); await c.click('Delete view'); await sleep(100);
await is('and deleted, with its pages kept', c.js(`[document.querySelectorAll('.base-tabs [role=tab]').length, baseTest.rowsIn('${id}').length]`), [3, 504]);
const failed = t.done(c.errors); await c.close(); process.exit(failed ? 1 : 0);
