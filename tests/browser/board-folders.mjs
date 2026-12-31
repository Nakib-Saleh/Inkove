// A whiteboard in a linked folder: a file with a part and a picture for each place, on which an AI tool writes and draws as it sees it there.
import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checks, open, sleep } from './chrome.mjs';
import { deck } from './deck.mjs';
const c = await open(process.argv[2]), t = checks('board-folders');
const fail = async e => { console.log(e.stack ?? e); await c.shot('board-folders-failed.png').catch(() => {}); t.done(c.errors); await c.close(); process.exit(1); };
process.on('uncaughtException', fail); process.on('unhandledRejection', fail);
const F = 'folderTest', DIR = 'physics', file = 'Physics.whiteboard.md';
const still = () => c.until('surface.isReady && !surface.motion && !surface.work && surface.view.s === surface.S && surface.covered() && !surface.raf', 'everything to settle', 9000);
const onBoard = (x, y) => c.js(`(() => { const r = surface.host.getBoundingClientRect(); return [r.left + surface.view.tx + ${x} * surface.S, r.top + surface.view.ty + ${y} * surface.S]; })()`);
const wave = async (x, y, w = 170) => { const [a, b] = await onBoard(x, y), [d] = await onBoard(x + w, y); await c.draw(u => [a + (d - a) * u, b + 8 * Math.sin(u * 40)], 130); await sleep(60); };
const jump = async (x, y) => { await c.js(`surface.jumpTo({ page: doc.pages[0].id, x: ${x}, y: ${y}, s: surface.home })`); await sleep(400); await still(); };
const read = path => c.js(`${F}.read('${DIR}', ${JSON.stringify(path)})`), files = () => c.js(`${F}.files('${DIR}')`), write = (path, text) => c.js(`${F}.write('${DIR}', ${JSON.stringify(path)}, ${JSON.stringify(text)})`);
const run = async () => { await sleep(1700); await c.js(`${F}.run('${folder}')`); await sleep(300); };
const inks = () => c.js(`doc.ink(doc.pages[0].id).map(i => [i.rec.id, i.rec.color, i.rec.shape ?? '', ...Object.values(i.box).map(Math.round)])`), typed = () => c.js(`doc.typed(doc.pages[0].id).map(i => ({ text: i.rec.typed.text, ...i.box }))`);
/** A picture from the folder: its size, and how many pixels of a kind are in a part of it. */
const look = (path, [x, y, w, h] = [0, 0, 1, 1], test = 'd[i] < 120 && d[i + 1] < 120 && d[i + 2] < 120') => c.js(`(async () => { const b = await createImageBitmap(new Blob([new Uint8Array(await ${F}.bytes('${DIR}', ${JSON.stringify(path)}, 1e9))])), k = new OffscreenCanvas(b.width, b.height).getContext('2d'); k.drawImage(b, 0, 0); const d = k.getImageData(Math.round(${x} * b.width), Math.round(${y} * b.height), Math.max(1, Math.round(${w} * b.width)), Math.max(1, Math.round(${h} * b.height))).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (${test}) n++; return { w: b.width, h: b.height, n }; })()`);
const save = async (path, name) => { const to = join(tmpdir(), 'inkove-shots', name); writeFileSync(to, Buffer.from(await c.js(`${F}.bytes('${DIR}', ${JSON.stringify(path)}, 1e9)`))); };
await c.js('loadFolders().then(() => 0)');

/* ---------- a board in a folder ---------- */
await c.click('New folder'); await c.type('Physics'); await c.key('Enter'); await sleep(150);
await c.js(`document.querySelector('.shelf-grid .is-folder a').click()`); await sleep(200);
const folder = await c.js(`location.hash.split('/')[2]`);
await c.pick('Import', [await deck('Lecture 3.pdf', 3)]); await c.until('window.doc && surface.views[0]?.canvas', 'the deck', 25000);
const lecture = await c.js('({ book: doc.id, page: doc.pages[0].id })');
await c.js(`window.surface = null; location.hash = '#/folder/${folder}'`); await sleep(400);
await c.click('New whiteboard'); await c.until('window.surface?.isReady', 'the board to open'); await still();
await c.click('Notebook name'); await c.type('Physics'); await c.key('Enter'); await sleep(100);
const board = await c.js('location.hash');
for (let i = 0; i < 4; i++) await wave(300, 500 + i * 36, 200);
await jump(1050, 560); for (let i = 0; i < 4; i++) await wave(960, 500 + i * 36, 170);
await sleep(400);
const mine = await inks();
t.ok('there are two places', await c.js(`surface.allPlaces().filter(p => !p.stray).length`) === 2);

const said = await c.js(`${F}.link('${folder}', '${DIR}')`); t.ok('the folder can be linked', said === '', said);
await c.until(`(s => s?.state === 'ready' && s.at > 0)(${F}.status('${folder}'))`, 'the first pass', 20000);
let text = await read(file), all = await files();
const ids = [...text.matchAll(/<!-- place id=(\w+) pixels=(\d+)x(\d+)/g)].map(m => ({ id: m[1], w: Number(m[2]), h: Number(m[3]) }));
t.ok('the board has a file with a part for each place', ids.length === 2 && /^# Physics\n/.test(text), text);
t.ok('and pictures: one of each place, and one of the whole board', ['board.png', ...ids.map(p => `place-${p.id}.png`)].every(f => all.includes(`Physics.whiteboard/${f}`)), all.join(', '));
const p1 = await look(`Physics.whiteboard/place-${ids[0].id}.png`), whole = await look('Physics.whiteboard/board.png');
t.ok('the picture of a place is as big as the file says, with the writing on it', p1.w === ids[0].w && p1.h === ids[0].h && p1.n > 1500, JSON.stringify([p1, ids[0]]));
t.ok('the picture of the whole board shows both', (await look('Physics.whiteboard/board.png', [0, 0, 0.4, 1])).n > 200 && (await look('Physics.whiteboard/board.png', [0.6, 0, 0.4, 1])).n > 200 && whole.w > whole.h);
t.ok('the guide says how whiteboards work', (await read('AGENTS.md')).includes('## Whiteboards (`.whiteboard.md`)'));

/* ---------- an AI tool works on it, while it is open ---------- */
// It rings the third line of the first place, as it sees it in the picture: its lines are 36 units apart, and a unit is 1.5 pixels.
const line3 = await c.js(`(() => { const b = doc.ink(doc.pages[0].id)[2].box, a = doc.ink(doc.pages[0].id).slice(0, 4).map(i => i.box), x0 = Math.floor(Math.min(...a.map(b => b.x0)) - 32), y0 = Math.floor(Math.min(...a.map(b => b.y0)) - 32); return { x: ((b.x0 + b.x1) / 2 - x0) * 1.5, y: ((b.y0 + b.y1) / 2 - y0) * 1.5, bx: (b.x0 + b.x1) / 2, by: (b.y0 + b.y1) / 2 }; })()`);
const [head, one, two] = text.split(/^(?=## Place)/m);
const ink = `\n<!-- ink -->\n\`\`\`svg\n<svg viewBox="0 0 ${ids[0].w} ${ids[0].h}">\n  <ellipse cx="${line3.x}" cy="${line3.y}" rx="170" ry="24"/>\n</svg>\n\`\`\`\n`;
await write(file, `${head}${one.trimEnd()}\n${ink}\n<!-- text -->\nCheck the **third** line.\n\n${two.trimEnd()}\n\n## Place: Summary\n<!-- place -->\n<!-- text -->\nHeat flows from hot to cold: $Q = mc\\Delta T$.\n`);
await run();
await c.until(`doc.ink(doc.pages[0].id).length === ${mine.length + 1}`, 'the ring on the open board', 8000);
const now = await inks(), ring = now.find(i => !mine.some(m => m[0] === i[0]));
t.ok('its drawing is on the board, around the line it means', ring[1] === '#c026d3' && ring[2] === 'ellipse' && Math.abs((ring[3] + ring[5]) / 2 - line3.bx) < 3 && Math.abs((ring[4] + ring[6]) / 2 - line3.by) < 3, JSON.stringify([ring, line3]));
t.ok('the handwriting is as it was', JSON.stringify(now.filter(i => i[0] !== ring[0])) === JSON.stringify(mine));
let words = await typed();
const note = words.find(w => w.text.startsWith('Check')), name = words.find(w => w.text === 'Summary'), sum = words.find(w => w.text.startsWith('Heat flows'));
t.ok('its text is under the writing in that place', note && note.y0 > mine[3][6] - 2 && note.y0 < mine[3][6] + 60 && note.x0 < 320, JSON.stringify(words));
t.ok('the new place lies apart from the others, with its name over it', name && sum && name.y0 < sum.y0 && await c.js(`surface.allPlaces().filter(p => !p.stray).length`) === 3 && await c.js(`surface.allPlaces().some(p => p.name === 'Summary')`), JSON.stringify(await c.js('surface.allPlaces()')));
await c.click('Places'); await sleep(700); await c.shot('board-folders-1-places.png'); await c.click('Close places'); await sleep(300);
await c.js(`surface.goToPlace(surface.allPlaces().find(p => p.first === ${parseInt(ids[0].id, 36)}))`); await sleep(500); await still(); await c.shot('board-folders-2-board.png');
await run(); text = await read(file);
t.ok('the drawing has left the file, and the new place is in it', !text.includes('<svg') && /^## Place \d: Summary$/m.test(text) && /<!-- text id=\w+[^\n]*-->\nCheck the \*\*third\*\* line\./.test(text), text);
const purple = await look(`Physics.whiteboard/place-${ids[0].id}.png`, [0, 0, 1, 1], 'd[i] > 150 && d[i + 1] < 100 && d[i + 2] > 150'); t.ok('and the picture of the place shows it', purple.n > 300, JSON.stringify(purple));
await save(`Physics.whiteboard/place-${ids[0].id}.png`, 'board-folders-3-place.png'); await save('Physics.whiteboard/board.png', 'board-folders-4-whole.png');

/* ---------- a slide on the board, and one that is hidden from AI ---------- */
await jump(1050, 900);
await c.click('Add to the board'); await c.click('Pages of a notebook or PDF…'); await c.until(`[...document.querySelectorAll('dialog button')].some(b => b.textContent.includes('Lecture 3'))`, 'the notebooks', 6000); await c.js(`[...document.querySelectorAll('dialog button')].find(b => b.textContent.includes('Lecture 3')).click()`);
await c.until(`document.querySelectorAll('.page-pick li').length === 3`, 'its pages', 9000); await c.click('Page 2'); await c.click('Add page'); await c.until('surface.boxes.length === 1', 'the slide', 20000); await still(); await sleep(800);
await c.js(`${F}.run('${folder}', true)`); await sleep(300); text = await read(file); all = await files();
const shows = /<!-- shows page 2 of "Lecture 3" \(Lecture%203\.notebook\.md\), x=([\d.]+)% y=([\d.]+)% w=([\d.]+)% h=([\d.]+)% -->/.exec(text), jpg = all.find(f => /place-\w+\.jpg$/.test(f));
t.ok('the file says which slide is on the board', !!shows, text); t.ok('its place is a JPEG now', !!jpg, all.join(', '));
await save(jpg, 'board-folders-5-slide.jpg');
const at = shows.slice(1).map(v => Number(v) / 100), slide = await look(jpg, at, 'd[i + 2] > 170 && d[i] < 80'); t.ok('with the slide where the file says', slide.n > 800, JSON.stringify([at, slide]));
const edge = await look(jpg, [0, 0.9995, 1, 0.0005]); t.ok('and the paper goes on to the last row', edge.n === 0, JSON.stringify(edge));
await c.js(`location.hash = '#/folder/${folder}'`); await sleep(400); await c.js(`[...document.querySelectorAll('.shelf-grid .caption')].find(b => b.textContent.includes('Lecture 3')).click()`); await c.click('Hide from AI'); await sleep(2800); await c.js(`${F}.run('${folder}', true)`); await sleep(300);
text = await read(file); all = await files(); const hid = await look(all.find(f => /place-\w+\.jpg$/.test(f)), at, 'd[i + 2] > 170 && d[i] < 80');
t.ok('hidden from AI, neither its name nor what is on it is in the folder', !text.includes('Lecture 3') && text.includes('something that the owner hides from AI') && hid.n === 0 && !all.some(f => f.startsWith('Lecture')), JSON.stringify([hid, all]));

/* ---------- a new board from a file, and Undo ---------- */
await write('Course.whiteboard.md', `# Course\n\n${[1, 2, 3].map(n => `## Place ${n}: Week ${n}\n<!-- place -->\n<!-- text -->\n- About week ${n}\n- And more of it\n`).join('\n')}`); await run();
await c.js(`window.surface = null; location.hash = '#/folder/${folder}'`); await sleep(400); await c.js(`[...document.querySelectorAll('.shelf-grid a')].find(a => a.textContent.includes('Course') || a.getAttribute('aria-label')?.includes('Course')).click()`); await c.until('window.surface?.isReady', 'the new board', 9000); await still();
t.ok('a new file makes a new whiteboard', await c.js(`surface.allPlaces().map(p => p.name).sort().join()`) === 'Week 1,Week 2,Week 3', await c.js(`JSON.stringify(surface.allPlaces().map(p => p.name))`));
if (await c.js(`!surface.isWhole`)) { await c.js(`document.querySelector('.board-bar button').click()`); await sleep(700); await still(); } await c.shot('board-folders-6-course.png');
await c.js(`window.surface = null; location.hash = '${board}'`); await c.until('window.surface?.isReady', 'the board', 9000); await still();
t.ok('and the first board is as it was', (await inks()).filter(i => mine.some(m => m[0] === i[0])).length === mine.length);
const failed = t.done(c.errors); await c.close(); process.exit(failed ? 1 : 0);
