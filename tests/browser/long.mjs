// Notebooks with many pages, and turning the iPad.
import { checks, open, sleep } from './chrome.mjs';
const c = await open(process.argv[2]), t = checks('long');
const still = () => c.until('!surface.motion && !surface.job && !surface.detailDue && surface.view.s === surface.S', 'everything to settle', 8000);
await c.click('Start a notebook');
await c.until('window.surface && doc.ink(doc.pages[0].id)', 'the notebook to open'); await still();

// A long notebook must not fill the memory
await c.js('for (let i = 0; i < 80; i++) doc.addPage(); 0'); await still();
await c.js('surface.goTo(60)'); await sleep(500); await still();
t.ok('jumping to a page works', await c.js('JSON.parse(surface.state).page') === 60, await c.js('surface.state'));
let most = 0;
for (let i = 0; i < 4; i++) { await c.fingers([c.line(600, 750, 600, 100)], 90, { steps: 14 }); for (let k = 0; k < 5; k++) { most = Math.max(most, await c.js('surface.views.filter(v => v.canvas).length')); await sleep(60); } }
await still();
t.ok('only a few pages are drawn at a time', most <= 7, most);
t.ok('only nearby ink stays in memory', await c.js('doc.inks.size') <= 10, await c.js('doc.inks.size'));
t.ok('page drawings are freed after scrolling', await c.js('surface.views.filter(v => v.canvas).length') <= 4);
// Undo goes back to where the change was
await c.js('surface.goTo(3)'); await sleep(400); await still(); await c.draw(c.line(500, 300, 700, 300), 100);
await c.js('surface.goTo(70)'); await sleep(400); await c.click('Undo'); await sleep(500);
t.ok('undo shows the page it changed', Math.abs(await c.js('JSON.parse(surface.state).page') - 3) <= 1, await c.js('surface.state'));
// Turning the iPad keeps the same page
await c.js('surface.goTo(20)'); await sleep(400);
await c.send('Emulation.setDeviceMetricsOverride', { width: 820, height: 1180, deviceScaleFactor: 2, mobile: false }); await sleep(500); await still();
t.ok('turning the iPad upright uncovers the page', !await c.js(`!!document.querySelector('.sidebar')`));
t.ok('turning the iPad keeps your place', await c.js('JSON.parse(surface.state).page') === 20 && await c.js('JSON.parse(surface.state).fit'), await c.js('surface.state'));
await c.shot('6-portrait.png');
const failed = t.done(c.errors); await c.close(); process.exit(failed ? 1 : 0);
