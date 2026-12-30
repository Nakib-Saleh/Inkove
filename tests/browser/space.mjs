// An iPad with a limit for pictures and PDFs, beside a laptop that keeps everything: what leaves, that it comes back, and what is kept.
import { sleep, stored } from './chrome.mjs';
import { both, NAMES, waitFor } from './two-devices.mjs';
const { a, c, t, stop, knobs, again, settings, syncNow, home, go, colours, shows, toast, menu, holds, age, begin } = await both('space', 8504);
const names = async () => (await knobs()).files.map(f => f.name), clouds = () => c.js(`document.querySelectorAll('.is-away').length`);

t.ok('without a limit the iPad gets everything', await begin(), await holds(c));
await home(c); t.ok('and nothing on the shelf has a cloud', await waitFor(async () => await c.js(`document.querySelectorAll('.shelf-grid .cover').length`) === 4 && !await clouds(), 5000));
await settings(c); await c.until(`/PDFs and pictures \\d/.test(document.querySelector('.space-parts')?.textContent ?? '')`, 'what takes the space');
const parts = await c.js(`document.querySelector('.space').textContent`);
t.ok('Settings shows where the space goes, on this iPad', /Space on this iPad/.test(parts) && /PDFs and pictures 50\.\d MB/.test(parts) && /What takes the most/.test(parts), parts);
await c.js(`document.querySelector('.space').scrollIntoView()`); await c.shot('space-settings.png'); await c.key('Escape');
t.ok('a small copy of each went to Drive with it', (await knobs()).files.filter(f => /^file-.*json$/.test(f.name) && +f.size > 1500).length === 4);
t.ok('both devices say in Drive that they keep everything', (await names()).filter(n => /^hold-.*-all$/.test(n)).length === 2, (await names()).join());

/* ---------- the limit ---------- */
await go(c, 'Two'); await shows(c); await home(c);
await age(c, { One: 40, Two: 3, Three: 90, Four: 20 }); await again(c, `localStorage.setItem('room', '30000000')`); await syncNow(c);
t.ok('over the limit, the decks that were not opened for the longest time leave', await waitFor(async () => await holds(c) === 'Two,Four'), await holds(c));
const now = await stored(c);
t.ok('their files are really gone from the device', Object.keys(now.own).length === 2 && !now.inside.length && now.all.filter(f => f.at === 'away').length === 2, JSON.stringify(now));
t.ok('the laptop still has all of them', await holds(a) === NAMES.join());
await home(c); await waitFor(async () => await clouds() === 2, 5000);
t.ok('the shelf marks them with a cloud', await c.js(`[...document.querySelectorAll('.shelf-grid li')].filter(l => l.querySelector('.is-away')).map(l => l.querySelector('strong').textContent).sort().join()`) === 'One,Three');
t.ok('and still shows their covers', await waitFor(() => c.js(`[...document.querySelectorAll('.shelf-grid .cover')].every(cv => { const o = document.createElement('canvas'); o.width = o.height = 16; const g = o.getContext('2d'); g.drawImage(cv, 0, 0, 16, 16); const d = g.getImageData(0, 0, 16, 16).data; let dark = 0; for (let i = 0; i < d.length; i += 4) if (d[i] < 200) dark++; return dark > 10; })`), 5000));
await c.shot('space-shelf.png');
t.ok('Drive knows that this device does not keep everything', await waitFor(async () => (await names()).filter(n => /^hold-.*-all$/.test(n)).length === 1, 5000));

/* ---------- opening one that is away ---------- */
await knobs({ slow: 900 }); await go(c, 'One');
t.ok('one that is away opens at once, with its small picture', await waitFor(async () => await colours(c) > 6, 3000), String(await colours(c)));
await c.draw(c.line(420, 330, 640, 380), 220); await sleep(200);
t.ok('and can be written in', await c.js('doc.ink(doc.pages[0].id).length') === 1);
await c.shot('space-opening.png');
t.ok('it says that the PDF is coming', await waitFor(() => c.js(`/Getting the PDF/.test(document.querySelector('.coming')?.textContent ?? '')`), 5000)); await knobs({ slow: 0 });
t.ok('then the PDF is there, and the deck that was opened least lately made room', await waitFor(async () => await holds(c) === 'One,Two'), await holds(c));
t.ok('the slide is sharp again', await waitFor(async () => await colours(c) > 12, 5000));

/* ---------- always keep, and remove ---------- */
await home(c); await waitFor(async () => await clouds() === 2, 5000); await menu(c, 'Three'); await c.shot('space-menu.png');
t.ok('the menu of a notebook that is away offers to keep it, and not to remove it', await c.js(`[...document.querySelectorAll('.popover.menu button')].filter(b => /this iPad/.test(b.textContent)).map(b => b.textContent).join()`) === 'Always keep on this iPad');
await age(c, { Two: 3, One: 1 }); await c.click('Always keep on this iPad'); await sleep(100); t.ok('it says that it is coming', /Getting "Three" \(12\.6 MB\)/.test(await toast(c)), await toast(c));
t.ok('one that is kept comes, also when it was never opened, and another makes room', await waitFor(async () => (await holds(c)).includes('Three') && (await holds(c)).split(',').length === 2), await holds(c));
await waitFor(() => c.js(`![...document.querySelectorAll('.shelf-grid li')].find(l => /Three/.test(l.textContent)).querySelector('.is-away')`), 5000);
await menu(c, 'Three'); t.ok('the menu shows that it is kept', await c.js(`document.querySelector('.popover.menu button[aria-pressed=true]')?.textContent`) === 'Always keep on this iPad');
await c.click('Remove from this iPad'); await sleep(150); t.ok('removing it says what is freed', /Freeing 12\.6 MB/.test(await toast(c)), await toast(c));
t.ok('and it leaves at once', await waitFor(async () => !(await holds(c)).includes('Three'), 8000), await holds(c));
await syncNow(c); await sleep(1500); t.ok('and does not come back by itself', !(await holds(c)).includes('Three'), await holds(c));
t.ok('its notebook stays', await c.js(`document.querySelectorAll('.shelf-grid li').length`) === 4);
await go(c, 'Three'); t.ok('opening it brings it back', await waitFor(async () => (await holds(c)).includes('Three')) && await shows(c) > 12, await holds(c));
await sleep(700); await c.click('Notebook actions'); await c.until(`document.querySelector('.popover.menu')`, 'the menu'); await c.click('Remove from this iPad'); await sleep(200);
t.ok('one that is open leaves when it is closed, and says so', /is open.*when you close it/.test(await toast(c)) && (await holds(c)).includes('Three'), await toast(c));
await home(c); await syncNow(c); t.ok('and then it does', await waitFor(async () => !(await holds(c)).includes('Three'), 8000), await holds(c));

/* ---------- a computer ---------- */
await menu(a, 'One');
t.ok('a computer that keeps everything has none of this in its menus', !await a.js(`/Remove from|Always keep/.test(document.querySelector('.popover.menu').textContent)`)); await a.key('Escape');
t.ok('the laptop has all of it still', await holds(a) === NAMES.join());
await stop();
