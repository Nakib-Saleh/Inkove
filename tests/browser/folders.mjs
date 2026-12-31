// Linked folders: the notes of a folder as files that AI tools work on, and their changes back in Inkove. A real folder on
// the computer can't be chosen in a test, so the folder is one in the browser's own storage, which works the same way.
import { checks, open, sleep } from './chrome.mjs';
const c = await open(process.argv[2]), t = checks('folders');
process.on('uncaughtException', e => { console.log(e.message); t.done(c.errors); process.exit(1); });
const F = 'folderTest', DIR = 'probability';
const write = async text => { for (const ch of text) await c.type(ch); await sleep(40); };
await c.js('loadFolders().then(() => 0)');

// A folder with a page that has handwriting between its lines, and a notebook written on with the pen.
await c.click('New folder'); await c.type('Probability'); await c.key('Enter'); await sleep(150);
await c.js(`document.querySelector('.shelf-grid .is-folder a').click()`); await sleep(200);
const folder = await c.js(`location.hash.split('/')[2]`);
await c.click('New page'); await c.until('window.page', 'the new page'); await sleep(150);
await write('Week 3'); await c.key('Enter'); await write('Gambler starts with i coins.'); await c.key('Enter'); await write('Each round: win with p.');
await c.js(`(() => { const v = page.view, s = v.state, pts = Float32Array.from([10, 10, 1.5, 120, 40, 1.5]), stroke = { id: crypto.randomUUID(), page: '', order: 0, pen: 'ball', color: '#1f1f1f', size: 1.5, pts };
  v.dispatch(s.tr.insert(s.doc.child(0).nodeSize, s.schema.nodes.ink.create({ id: crypto.randomUUID(), strokes: [stroke], h: 80 }))); })()`);
const pageId = await c.js(`location.hash.split('/')[2]`);
await sleep(1200);   // saved
await c.js(`location.hash = '#/folder/${folder}'`); await sleep(300);
await c.click('New notebook'); await c.until('window.doc', 'the new notebook'); await sleep(200);
await c.click('Notebook name'); await c.type('Practice'); await c.key('Enter'); await sleep(150);
await c.until('doc.ink(doc.pages[0].id)'); await c.draw(u => [420 + 240 * u, 260 + 30 * Math.sin(u * 12)], 300); await sleep(400);
const book = await c.js('doc.id'), firstPage = await c.js('doc.pages[0].id');

// Linked: every note gets its file, with pictures of the handwriting, and the guides for AI tools.
const said = await c.js(`${F}.link('${folder}', '${DIR}')`);
t.ok('the folder can be linked', said === '', said);
// With the time 0 its first pass has not begun: it is still reading the folder.
await c.until(`(s => s?.state === 'ready' && s.at > 0)(${F}.status('${folder}'))`, 'the first pass', 20000);
let files = await c.js(`${F}.files('${DIR}')`);
t.ok('each note has a file, and the guides are there', ['AGENTS.md', 'CLAUDE.md', 'Week 3.md', 'Practice.notebook.md', 'Practice.notebook/page-1.png'].every(f => files.includes(f)), files.join(', '));
t.ok('the handwriting on the page is a picture beside it', files.some(f => /^Week 3\/drawing-\w+\.png$/.test(f)), files.join(', '));
const png = await c.js(`${F}.bytes('${DIR}', 'Practice.notebook/page-1.png')`), size = await c.js(`${F}.size('${DIR}', 'Practice.notebook/page-1.png')`);
t.ok('the notebook page is a real picture, with the ink on it', png.slice(1, 4).map(b => String.fromCharCode(b)).join('') === 'PNG' && size > 5000, `${png} ${size}`);
let md = await c.js(`${F}.read('${DIR}', 'Week 3.md')`);
t.ok('the page is Markdown, with its name on top and the drawing in its place', /^# Week 3\n\nGambler starts with i coins\.\n\n!\[Handwriting\]\(Week%203\/drawing-\w+\.png\)\n\nEach round: win with p\.\n$/.test(md), JSON.stringify(md));
t.ok('the guide says how notebooks work', (await c.js(`${F}.read('${DIR}', 'CLAUDE.md')`)).includes('<!-- text x=10% y=40% w=80% -->'));
await c.js(`location.hash = '#/folder/${folder}'`); await sleep(300);
await c.shot('60-linked-folder.png');
t.ok('the folder shows that it is linked', await c.js(`document.querySelector('.link-chip')?.textContent`) === `Linked to ${DIR}`, await c.js(`document.querySelector('.link-chip')?.textContent`));

// An AI tool changes the page, and adds feedback at the end. The handwriting stays.
await c.js(`${F}.write('${DIR}', 'Week 3.md', ${JSON.stringify(md.replace('Gambler starts with i coins.', 'A gambler starts with $i$ coins.') + '\n## Feedback\n\nGood start.\n')})`);
await sleep(1700); await c.js(`${F}.run('${folder}')`);
await c.js(`window.page = null; location.hash = '#/page/${pageId}'`); await c.until('window.page', 'the page'); await sleep(300);
const doc = await c.js('page.view.state.doc.toString()');
t.ok('the change is in the page, with the handwriting where it was', doc === 'doc(paragraph("A gambler starts with ", math, " coins."), ink, paragraph("Each round: win with p."), heading("Feedback"), paragraph("Good start."))', doc);

// An AI tool writes on the notebook page, under the handwriting, and makes a new notebook beside the page.
let notebook = await c.js(`${F}.read('${DIR}', 'Practice.notebook.md')`);
await c.js(`${F}.write('${DIR}', 'Practice.notebook.md', ${JSON.stringify(`${notebook}\n<!-- text -->\nNice curve. Label the axes.\n`)})`);
await c.js(`${F}.write('${DIR}', 'Week 3/Week 3.notebook.md', '# Week 3\\n\\n<!-- page paper=grid -->\\n<!-- text x=10% y=10% w=80% -->\\nTry $i = 2$ first.\\n')`);
await sleep(1700); await c.js(`${F}.run('${folder}')`);
await c.js(`window.doc = null; location.hash = '#/notebook/${book}'`); await c.until('window.doc && window.boxes', 'the notebook', 8000); await sleep(400);
await c.until(`doc.typed('${firstPage}').some(i => i.rec.typed.text === 'Nice curve. Label the axes.')`, 'the typed text on the notebook page', 8000);
t.ok('typed text from the AI is on the notebook page, under the ink', await c.js(`(() => { const box = doc.typed('${firstPage}')[0].rec.typed, ink = doc.ink('${firstPage}'); return box.y > Math.max(...ink.flatMap(i => [...i.rec.pts].filter((_, k) => k % 3 === 1))); })()`));
files = await c.js(`${F}.files('${DIR}')`);
t.ok('the notebook beside the page has its picture too', files.includes('Week 3/Week 3.notebook/page-1.png'), files.join(', '));
notebook = await c.js(`${F}.read('${DIR}', 'Practice.notebook.md')`);
t.ok('the notebook file is written again with an id for the new text', /<!-- text id=\w+ x=[\d.]+% y=[\d.]+% w=[\d.]+% -->\nNice curve\. Label the axes\./.test(notebook), notebook);

// The changes, each of which can be undone.
await c.js(`location.hash = '#/folder/${folder}'`); await sleep(300);
await c.click(`Linked to ${DIR}`); await c.until(`document.querySelectorAll('.ai-changes li').length >= 2`, 'the list of changes');
await c.shot('61-folder-link.png');
const listed = await c.js(`[...document.querySelectorAll('.ai-changes li span')].map(s => s.textContent)`);
t.ok('the panel lists what AI tools changed', listed.includes('Changed "Week 3"') && listed.some(l => l.includes('Practice')), JSON.stringify(listed));
await c.js(`[...document.querySelectorAll('.ai-changes li')].find(li => li.textContent.includes('Practice')).querySelector('button').click()`);
await c.until(`[...document.querySelectorAll('.ai-changes li')].find(li => li.textContent.includes('Practice'))?.textContent.includes('Undone')`, 'the change to be undone', 8000);
await c.js(`window.doc = null; location.hash = '#/notebook/${book}'`); await c.until('window.doc', 'the notebook'); await sleep(600);
t.ok('undone, the typed text is gone again', await c.js(`doc.typed('${firstPage}').length`) === 0);

// An AI tool draws on the notebook page as if it looked at its picture: a ring around the curve, an arrow to it and a label.
notebook = await c.js(`${F}.read('${DIR}', 'Practice.notebook.md')`);
t.ok('the page line says how big the picture of the page is', /<!-- page id=\w+ size=A4 paper=\w+ pixels=1191x1685 -->/.test(notebook), notebook);
const curve = await c.js(`(() => { const p = doc.ink('${firstPage}').flatMap(i => [...i.rec.pts]), xs = p.filter((_, k) => k % 3 === 0), ys = p.filter((_, k) => k % 3 === 1); return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]; })()`);
const [x0, y0, x1, y1] = curve.map(v => v * 1.5), cx = Math.round((x0 + x1) / 2), cy = Math.round((y0 + y1) / 2), rx = Math.round((x1 - x0) / 2 + 30), ry = Math.round((y1 - y0) / 2 + 30);
const drawing = `<!-- ink -->\n\`\`\`svg\n<svg viewBox="0 0 1191 1685">\n  <ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}"/>\n  <line x1="${cx}" y1="${cy + ry + 140}" x2="${cx}" y2="${cy + ry + 12}" marker-end="arrow"/>\n  <text x="${cx}" y="${cy + ry + 185}" text-anchor="middle">Label the axes</text>\n</svg>\n\`\`\`\n`;
await c.js(`${F}.write('${DIR}', 'Practice.notebook.md', ${JSON.stringify(`${notebook}\n${drawing}`)})`);
await sleep(1700); await c.js(`${F}.run('${folder}')`);
await c.js(`window.doc = null; location.hash = '#/folder/${folder}'`); await sleep(300);
await c.js(`location.hash = '#/notebook/${book}'`); await c.until('window.doc', 'the notebook');
await c.until(`doc.ink('${firstPage}')?.length === 3`, 'the drawing on the notebook page', 8000); await sleep(600);
const drawn = await c.js(`doc.ink('${firstPage}').filter(i => i.rec.color === '#c026d3' && i.rec.pen === 'ball').map(i => i.rec.shape).sort()`);
t.ok('the drawing is ink on the page in the AI\'s own colour, next to the owner\'s', JSON.stringify(drawn) === '["arrow","ellipse"]', JSON.stringify(drawn));
t.ok('the text of the drawing is typed text, under the arrow', await c.js(`doc.typed('${firstPage}').some(i => i.rec.typed.text === 'Label the axes' && i.rec.typed.y > ${(cy + ry + 140) / 1.5})`));
const magenta = await c.js(`(() => { const v = surface.views[0], d = v.canvas.getContext('2d').getImageData(0, 0, v.canvas.width, v.canvas.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] > 150 && d[i + 1] < 100 && d[i + 2] > 150) n++; return n; })()`);
t.ok('the drawing shows on the page', magenta > 200, magenta);
await c.shot('62-ai-drawing.png');
notebook = await c.js(`${F}.read('${DIR}', 'Practice.notebook.md')`);
t.ok('the drawing has left the file, and its label is typed text there', !notebook.includes('<svg') && /<!-- text id=\w+[^\n]*-->\nLabel the axes/.test(notebook), notebook);

// Hidden from AI: its files leave the folder.
await c.js(`location.hash = '#/folder/${folder}'`); await sleep(300);
await c.js(`[...document.querySelectorAll('.shelf-grid .caption')].find(b => b.textContent.includes('Practice')).click()`); await c.click('Hide from AI');
await sleep(2800); await c.js(`${F}.run('${folder}')`);
files = await c.js(`${F}.files('${DIR}')`);
t.ok('a note hidden from AI leaves the folder', !files.some(f => f.startsWith('Practice')), files.join(', '));

// Unlinked: the files stay, and the folder no longer says it is linked.
await c.click(`Linked to ${DIR}`); await c.click('Unlink'); await c.until(`[...document.querySelectorAll('dialog[open] button')].some(b => b.textContent === 'Unlink' && b.classList.contains('solid'))`, 'the question');
await c.js(`[...document.querySelectorAll('dialog[open] button')].find(b => b.textContent === 'Unlink' && b.classList.contains('solid')).click()`);
await c.until(`!document.querySelector('.link-chip')`, 'the folder to be unlinked');
t.ok('the files stay on the computer', (await c.js(`${F}.files('${DIR}')`)).includes('Week 3.md'));

const failed = t.done(c.errors); await c.close(); process.exit(failed ? 1 : 0);
