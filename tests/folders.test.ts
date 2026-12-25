// Linked folders: Inkove notes as files that AI tools can read and change, and their changes back in Inkove.
import { beforeEach, describe, expect, it } from 'vitest';
import { addRow, makeBase } from '../src/base/data';
import { boxesOf, database, pagesOf, save, saved, strokesOf } from '../src/data/db';
import { readPage, saveDoc } from '../src/data/docs';
import { addNotebook, allItems, childrenOf, create, DEFAULT_PAPER, getItem, loadLibrary, rename, update } from '../src/data/library';
import { ownBook } from '../src/data/own-notebook';
import { newId, type BoxRec, type DocJson, type Jot, type PageRec, type StrokeRec } from '../src/data/types';
import { MemoryDisk } from '../src/folders/disk';
import { AI_INK } from '../src/folders/drawing';
import { guide, withGuide } from '../src/folders/guide';
import { Mirror, undoChange, type Tools } from '../src/folders/mirror';
import { kindOf, plan, relative, safeName } from '../src/folders/names';
import { readNotebook, writeNotebook } from '../src/folders/notebook-file';
import { fileToPage, pageToFile } from '../src/folders/page-file';
import { changesOf, getLink, newLink } from '../src/folders/state';

let clock = 1_000_000;
const tools: Tools = {
  ink: async s => new Blob([`ink ${s.map(x => x.id).join()}`]),
  window: async w => new Blob([`window ${w.page}`]),
  page: async (p, jpeg) => new Blob([`page ${p.id} ${jpeg}`]),
  picture: async (data, name) => ({ rec: { id: `pic${data.size}${name.replace(/\W/g, '')}`, name, data: await data.arrayBuffer(), type: 'image/png' }, w: 200, h: 100 }),
  pdf: async (file, parent, into) => {
    const page = (notebook: string, order: number): PageRec => ({ id: newId(), notebook, order, w: 794, h: 1123, paper: DEFAULT_PAPER });
    if (into) { const pages = [page(into, 50), page(into, 51)]; await save(['pages'], tx => { for (const p of pages) void tx.objectStore('pages').put(p); }); return { book: into, pages }; }
    const item = await addNotebook(file.name.replace(/\.pdf$/i, ''), parent, DEFAULT_PAPER, (tx, id) => { void tx.objectStore('pages').put(page(id, 1)); });
    return item && { book: item.id, pages: null };
  },
};
const stroke = (x = 10): StrokeRec => ({ id: newId(), page: '', order: 0, pen: 'ball', color: '#1f1f1f', size: 1.3, pts: Float32Array.from([x, 10, 1.3, x + 40, 14.5, 1.5]) });
const inkBlock = (id = newId()): DocJson => ({ type: 'ink', attrs: { id, strokes: [stroke(), stroke(60)], h: 120, small: false, w: 0 } });
const line = (text: string): DocJson => ({ type: 'paragraph', content: [{ type: 'text', text }] });
const jot = (pos: number): Jot => ({ id: newId(), pos, to: 'line', side: true, strokes: [stroke(5)] });
const textOf = (doc: DocJson): string[] => (doc.content ?? []).map(b => b.type === 'ink' ? '[ink]' : b.type === 'page' ? `[page ${String(b.attrs?.id).slice(0, 6)}]` : (b.content ?? []).map(c => c.text ?? (c.content ?? []).map(d => d.text ?? '').join('')).join(''));

beforeEach(async () => {
  await saved();
  const db = await database();
  for (const s of ['items', 'pages', 'strokes', 'docs', 'texts', 'files', 'boxes'] as const) await db.clear(s);
  await loadLibrary();
});

/** A linked folder. `before`: files and folders (ending in /) in it before it was linked, left as they are, or added when `add`. */
async function linked(before: Record<string, string> = {}, add = false) {
  const folder = create('folder', null, { title: 'Probability' });
  update(folder.id, { linked: 'Probability' });
  const disk = new MemoryDisk(() => clock++);
  for (const [path, text] of Object.entries(before)) if (path.endsWith('/')) await disk.folder(path); else await disk.write(path, text);
  clock += 5000;
  await newLink({ id: folder.id, handle: null, name: 'Probability', made: clock }, (await disk.list())!, !add);
  const mirror = await Mirror.open((await getLink(folder.id))!, disk, tools, () => clock);
  const run = async (full = true) => { await saved(); await mirror.run(full); await saved(); };
  /** An AI tool writes a file, and a moment passes. */
  const ai = async (path: string, text: string) => { await disk.write(path, text); clock += 5000; };
  const gone = async (path: string) => { await disk.remove(path); clock += 5000; };
  const names = async () => (await disk.list()).files.map(f => f.path).sort();
  return { folder, disk, mirror, run, ai, gone, names };
}
/** A page with text, a drawing between its lines and a note beside them. */
async function week(parent: string, title = 'Week 3') {
  const page = create('page', parent, { title });
  const doc: DocJson = { type: 'doc', content: [line('Gambler starts with i coins.'), inkBlock(), line('Each round: win with p.')] };
  await saveDoc(page.id, doc, [jot(2)]);
  await saved();
  return page;
}

describe('names', () => {
  it('makes names that every computer takes', () => {
    expect(safeName('Week 3: Ruin?')).toBe('Week 3- Ruin-');
    expect(safeName('con')).toBe('con note');
    expect(safeName('Lab.notebook')).toBe('Lab notebook');
    expect(safeName('  ')).toBe('Untitled');
  });
  it('knows each file by its name', () => {
    expect(['AGENTS.md', 'A.md', 'A.notebook.md', 'A.database.md', 'A.pdf', 'A/x.png', 'A.notebook/page-1.png', 'A/notes.txt'].map(kindOf))
      .toEqual(['guide', 'page', 'notebook', 'base', 'pdf', 'picture', 'shown', 'other']);
  });
  it('links from one folder to another', () => {
    expect(relative('Week 3/', 'Week 3/drawing-a.png')).toBe('drawing-a.png');
    expect(relative('A/B/', 'C/D #1.md')).toBe('../../C/D%20%231.md');
  });
  it('gives two notes with one name two files, and keeps names from one pass to the next', () => {
    const root = create('folder', null), a = create('page', root.id, { title: 'Notes' }), b = create('page', root.id, { title: 'Notes' }), c = create('notebook', root.id, { title: 'Notes' });
    const kids = (id: string) => childrenOf(allItems(), id), first = plan(root, kids, () => undefined);
    expect(first.map(x => x.file)).toEqual(['Notes.md', 'Notes 2.md', 'Notes 3.notebook.md']);
    // The first one was deleted: the others keep their names.
    const before = new Map(first.map(x => [x.item.id, x.file!.replace(/(\.notebook)?\.md$/, '')]));
    update(a.id, { trashed: Date.now() });
    expect(plan(root, kids, id => before.get(id)).map(x => [x.item.id, x.file])).toEqual([[b.id, 'Notes 2.md'], [c.id, 'Notes 3.notebook.md']]);
  });
});

describe('the guide', () => {
  it('keeps what the owner wrote around it', () => {
    const mine = '# My rules\n\nAlways answer in Bangla.\n';
    const once = withGuide(mine, 'Probability'), twice = withGuide(once.replace('Probability', 'Old name'), 'Probability');
    expect(once.startsWith(mine.trimEnd())).toBe(true);
    expect(twice).toBe(once);
    expect(guide('Probability')).toContain('Name.notebook.md');
    expect(guide('Probability')).toContain('<!-- ink -->');
  });
});

describe('notebook files', () => {
  it('reads what it wrote, and text an AI added', () => {
    const doc = { type: 'doc', content: [line('Problem 1')] };
    const { text, texts } = writeNotebook('Practice', [{ id: 'aaaaaaaa-1111', n: 1, w: 794, h: 1123, paper: 'lined', slide: false, picture: 'Practice.notebook/page-1.png', texts: [{ id: 'bbbbbbbb-2222', x: 79.4, y: 112.3, w: 600, doc }] }]);
    const back = readNotebook(`${text}\n<!-- text x=10% y=50% w=80% -->\nMy **answer**.\n\n## Page 2\nFree text on a new page.\n`);
    expect(back.title).toBe('Practice');
    expect(back.pages.map(p => [p.id, p.texts.map(t => [t.id, t.md])])).toEqual([['aaaaaaaa', [['bbbbbbbb', 'Problem 1'], [undefined, 'My **answer**.']]], [undefined, [[undefined, 'Free text on a new page.']]]]);
    expect(back.pages[0].texts[0].line).toBe(texts['bbbbbbbb-2222'].line);
    expect(back.pages[0].texts[1]).toMatchObject({ x: { v: 10, pct: true }, y: { v: 50, pct: true } });
  });

  it('reads drawings, with or without a code block around them, and leaves out one that never ends', () => {
    const back = readNotebook('# Lab\n\n## Page 1\n<!-- page id=aaaaaaaa -->\n\n<!-- ink x=10% w=50% -->\n```svg\n<svg viewBox="0 0 10 10">\n  <line x1="0" y1="0" x2="10" y2="10"/>\n</svg>\n```\n\nText after it.\n\n<!-- ink -->\n<svg viewBox="0 0 5 5"><circle cx="2" cy="2" r="1"/></svg>\n\n## Page 2\n<!-- ink -->\n<svg viewBox="0 0 5 5">\n<!-- text -->\nNot a drawing.\n');
    expect(back.pages[0].drawings).toEqual([
      { x: { v: 10, pct: true }, w: { v: 50, pct: true }, svg: '<svg viewBox="0 0 10 10">\n  <line x1="0" y1="0" x2="10" y2="10"/>\n</svg>' },
      { svg: '<svg viewBox="0 0 5 5"><circle cx="2" cy="2" r="1"/></svg>' },
    ]);
    expect(back.pages[0].texts.map(t => t.md)).toEqual(['Text after it.']);
    expect(back.pages[1].drawings).toBeUndefined();
    expect(back.pages[1].texts.map(t => t.md)).toEqual(['Not a drawing.']);
  });
});

describe('page files', () => {
  const ctx = { dir: '', own: 'Week 3/', noteFile: () => null, storedPath: (f: string) => `Week 3/${f}.png` };
  it('gives back every block as it was when nothing changed, and handwriting whose picture went', () => {
    const version = { doc: { type: 'doc', content: [line('One'), inkBlock(), line('Two'), { type: 'footnote_def', attrs: { label: '1' }, content: [line('Note')] }] }, jots: [jot(2)] };
    version.doc.content[2] = { type: 'paragraph', content: [{ type: 'text', text: 'Two' }, { type: 'footnote', attrs: { label: '1' } }] };
    const out = pageToFile('Week 3', version, ctx), reading = { dir: '', id: 'x', noteAt: () => null, inside: () => false, exists: () => false };
    const same = fileToPage(out.text, out.written, reading);
    expect(same.title).toBe('Week 3');
    expect(JSON.stringify(same.doc)).toBe(JSON.stringify(version.doc));
    // The drawing's line deleted, a line changed: the drawing is still there, after the line before it.
    const changed = fileToPage(out.text.replace(/!\[Handwriting\]\([^)]*drawing[^)]*\)\n/, '').replace('One', 'One, changed'), out.written, reading);
    expect(textOf(changed.doc)).toEqual(['One, changed', '[ink]', 'Two', 'Note']);
  });
});

describe('a linked folder', () => {
  it('has a file for each note, with pictures of the handwriting, and the guides', async () => {
    const { folder, run, names, disk } = await linked();
    const page = await week(folder.id), inner = create('page', page.id, { title: 'Inner' });
    const book = create('notebook', folder.id, { title: 'Practice' }), hidden = create('page', folder.id, { title: 'Diary' });
    update(hidden.id, { noAi: true });
    await saved();
    const doc = await Notebook(book.id);
    await save(['boxes'], tx => { void tx.objectStore('boxes').put(box(doc[0].id, 'Problem 1', 80, 100)); });
    await run();
    const files = await names();
    expect(files.filter(f => !/drawing|note-/.test(f))).toEqual(['AGENTS.md', 'CLAUDE.md', 'Practice.notebook.md', 'Practice.notebook/page-1.png', 'Week 3.md', 'Week 3/Inner.md']);
    expect(files.filter(f => /drawing|note-/.test(f))).toHaveLength(2);
    const text = await disk.text('Week 3.md');
    expect(text).toMatch(/^# Week 3\n/);
    expect(text).toContain('![Handwriting](Week%203/drawing-');
    expect(text).toContain('Week%203/note-');
    expect(await disk.text('Practice.notebook.md')).toMatch(/<!-- page id=\w+ size=A4 paper=lined pixels=1191x1685 -->\n!\[Page 1\]\(Practice\.notebook\/page-1\.png\)\n\n<!-- text id=\w+ x=10\.1% y=8\.9% w=75\.6% -->\nProblem 1/);
    expect(await disk.text('AGENTS.md')).toBe(await disk.text('CLAUDE.md'));
    expect(inner.title).toBe('Inner');
  });

  it('takes typing on a page, and keeps the handwriting and what was typed in Inkove meanwhile', async () => {
    const { folder, run, ai, disk, mirror } = await linked();
    const page = await week(folder.id);
    await run();
    let file = await disk.text('Week 3.md');
    // The AI changes the first line, moves the drawing to the end and adds a section.
    const drawing = /!\[Handwriting\]\([^)]*\)\n\n/.exec(file)![0];
    await ai('Week 3.md', `${file.replace(drawing, '').replace('Gambler starts with i coins.', 'A gambler starts with $i$ coins.')}\n${drawing}## Feedback\n\nGood start.\n`);
    await run(false);
    let now = (await readPage(page.id))!;
    expect(textOf(now.doc)).toEqual(['A gambler starts with  coins.', 'Each round: win with p.', '[ink]', 'Feedback', 'Good start.']);
    expect(now.jots).toHaveLength(1);
    // The owner changes a line in Inkove while the AI changes another in the file: both stay.
    file = await disk.text('Week 3.md');
    await saveDoc(page.id, { ...now.doc, content: [now.doc.content![0], line('Each round: win with p, lose with q.'), ...now.doc.content!.slice(2)] }, now.jots);
    await ai('Week 3.md', file.replace('Good start.', 'Good start. Now find the chance of ruin.'));
    await run(false);
    now = (await readPage(page.id))!;
    expect(textOf(now.doc)).toEqual(['A gambler starts with  coins.', 'Each round: win with p, lose with q.', '[ink]', 'Feedback', 'Good start. Now find the chance of ruin.']);
    expect(now.doc.content!.filter(b => b.type === 'ink')).toHaveLength(1);
    // The file is written again the way Inkove writes it, with both changes.
    expect(await disk.text('Week 3.md')).toContain('lose with q.');
    const changes = await changesOf(folder.id);
    expect(changes.map(c => c.title)).toEqual(['Changed "Week 3"', 'Changed "Week 3"']);
    // The last one undone: the AI's part goes, the owner's stays.
    await undoChange(changes[0]); await saved(); await mirror.run(); await saved();
    expect(textOf((await readPage(page.id))!.doc)).toEqual(['A gambler starts with  coins.', 'Each round: win with p, lose with q.', '[ink]', 'Feedback', 'Good start.']);
  });

  it('renames a page by its first line, and moves its folder along', async () => {
    const { folder, run, ai, disk, names } = await linked();
    const page = await week(folder.id);
    await run();
    await ai('Week 3.md', (await disk.text('Week 3.md')).replace('# Week 3', '# Week three'));
    await run(false); await run(false);
    expect(getItem(page.id)!.title).toBe('Week three');
    const files = await names();
    expect(files.some(f => f.startsWith('Week 3'))).toBe(false);
    expect(files).toContain('Week three.md');
    expect(await disk.text('Week three.md')).toContain('Week%20three/drawing-');
  });

  it('changes only small and capital letters without losing the file', async () => {
    const { folder, run, names } = await linked();
    const page = create('page', folder.id, { title: 'week 3' });
    await run();
    rename(page.id, 'Week 3'); await run();
    expect((await names()).filter(f => f.endsWith('.md') && !/AGENTS|CLAUDE/.test(f))).toEqual(['Week 3.md']);
  });

  it('makes pages and notebooks from new files, with pictures from the folder', async () => {
    const { folder, run, ai, disk } = await linked();
    await run();
    await ai('Week 4/graph.png', 'PNG');
    await ai('Week 4.md', '# Week 4\n\nThe walk.\n\n![The graph](Week%204/graph.png)\n');
    await ai('Lab.notebook.md', '# Lab\n\n## Page 1\n<!-- page paper=grid -->\n<!-- text x=10% y=20% w=50% -->\nMeasure $g$.\n\n## Page 2\n<!-- page -->\nSecond page.\n');
    await run(false);
    const page = childrenOf(allItems(), folder.id).find(i => i.title === 'Week 4')!, book = childrenOf(allItems(), folder.id).find(i => i.title === 'Lab')!;
    const doc = (await readPage(page.id))!.doc;
    expect(textOf(doc)[0]).toBe('The walk.');
    expect(JSON.stringify(doc)).toMatch(/"src":"file:pic3graphpng"/);
    const pages = await pagesOf(book.id);
    expect(pages.map(p => p.paper.pattern)).toEqual(['grid', 'grid']);
    const first = await boxesOf(pages[0].id);
    expect(first.map(b => [b.text, Math.round(b.y)])).toEqual([['Measure g.', Math.round(1123 * 0.2)]]);
    expect((await boxesOf(pages[1].id)).map(b => b.text)).toEqual(['Second page.']);
    // Both are written back the way Inkove writes them; the picture stays where it was.
    expect(await disk.text('Week 4.md')).toContain('](Week%204/graph.png)');
    expect(await disk.text('Lab.notebook.md')).toMatch(/<!-- page id=\w+ size=A4 paper=grid pixels=1191x1685 -->/);
  });

  it('writes on notebook pages: new text under what is there, changed text, removed text, and a new page', async () => {
    const { folder, run, ai, disk } = await linked();
    const book = create('notebook', folder.id, { title: 'Practice' }), [first] = await Notebook(book.id);
    await save(['boxes', 'strokes'], tx => {
      void tx.objectStore('boxes').put(box(first.id, 'Problem 1', 80, 100));
      void tx.objectStore('strokes').put({ ...stroke(), page: first.id, pts: Float32Array.from([50, 300, 2, 300, 420, 2]) });
    });
    await run();
    let file = await disk.text('Practice.notebook.md');
    await ai('Practice.notebook.md', `${file.replace('Problem 1', 'Problem 1 (from the book)')}\n<!-- text -->\nThe answer is $1/2$.\n\n## Page 2\n<!-- page paper=blank -->\nWork for problem 2.\n`);
    await run(false);
    const pages = await pagesOf(book.id), boxes = await boxesOf(first.id);
    expect(pages).toHaveLength(2);
    expect(pages[1].paper.pattern).toBe('blank');
    expect(boxes.map(b => b.text).sort()).toEqual(['Problem 1 (from the book)', 'The answer is 1/2.']);
    expect(boxes.find(b => b.text.startsWith('The answer'))!.y).toBeGreaterThan(420);   // under the handwriting
    // Removed again.
    file = await disk.text('Practice.notebook.md');
    await ai('Practice.notebook.md', file.replace(/<!-- text id=\w+[^\n]*\nThe answer is \$1\/2\$\.\n/, ''));
    await run(false);
    expect((await boxesOf(first.id)).map(b => b.text)).toEqual(['Problem 1 (from the book)']);
  });

  it('draws what an AI draws on a notebook page, leaves the owner\'s ink as it is, draws it once, and takes it back with Undo', async () => {
    const { folder, run, ai, disk } = await linked();
    const book = create('notebook', folder.id, { title: 'Practice' }), [first] = await Notebook(book.id);
    const mine: StrokeRec = { ...stroke(), page: first.id, pts: Float32Array.from([50, 300, 2, 300, 420, 2]) };
    await save(['strokes'], tx => { void tx.objectStore('strokes').put(mine); });
    await run();
    const file = await disk.text('Practice.notebook.md');
    const drawing = '<!-- ink -->\n```svg\n<svg viewBox="0 0 1191 1685">\n  <ellipse cx="300" cy="540" rx="120" ry="60"/>\n  <path d="M 75 660 L 465 660" stroke="red"/>\n  <text x="600" y="555">Check this step</text>\n</svg>\n```\n';
    await ai('Practice.notebook.md', `${file}\n${drawing}`);
    await run(false);
    const ink = await strokesOf(first.id), theirs = ink.filter(s => s.id !== mine.id).sort((a, b) => a.order - b.order);
    expect(ink.find(s => s.id === mine.id)).toEqual(mine);
    expect(theirs.map(s => [s.shape, s.color, s.pen])).toEqual([['ellipse', AI_INK, 'ball'], ['line', '#d92d20', 'ball']]);
    expect(Array.from(theirs[0].pts.slice(0, 2))).toEqual([120, 320]);   // two thirds of where it is in the page's picture
    expect((await boxesOf(first.id)).map(b => [b.text, b.x, b.y])).toEqual([['Check this step', 398, 352]]);
    // The drawing is gone from the file, and its text is typed text there now.
    const after = await disk.text('Practice.notebook.md');
    expect(after).not.toContain('<svg');
    expect(after).toMatch(/<!-- text id=\w+ [^\n]*-->\nCheck this step/);
    const changes = await changesOf(folder.id);
    expect(changes[0].title).toBe('Drew in "Practice"');
    // Saved again with the drawing still in it, as before Inkove wrote the file back: it is not drawn a second time.
    await ai('Practice.notebook.md', `${file}\n${drawing}`);
    await run(false);
    expect(await strokesOf(first.id)).toHaveLength(3);
    // Undo takes the drawing back, and the owner's stroke stays.
    await undoChange(changes[0]); await saved();
    expect((await strokesOf(first.id)).map(s => s.id)).toEqual([mine.id]);
  });

  it('makes a new notebook with a drawing in empty space, under what is written there', async () => {
    const { folder, run, ai } = await linked();
    await run();
    await ai('Sketch.notebook.md', '# Sketch\n\n<!-- page paper=blank -->\n<!-- text x=10% y=5% w=80% -->\nThe walk:\n\n<!-- ink x=10% w=50% -->\n<svg viewBox="0 0 100 50"><path d="M0 50 C 30 0 70 0 100 50" stroke-width="2"/><circle cx="50" cy="25" r="5" fill="#2563eb" stroke="none"/></svg>\n');
    await run(false);
    const book = childrenOf(allItems(), folder.id).find(i => i.title === 'Sketch')!, [page] = await pagesOf(book.id);
    const ink = (await strokesOf(page.id)).sort((a, b) => a.order - b.order), [text] = await boxesOf(page.id);
    // 50% of the page is 397 units for the drawing's 100: its lines get that much wider too.
    expect(ink.map(s => [s.shape ?? 'pen', s.fill ?? '', s.size])).toEqual([['pen', '', 7.94], ['ellipse', '#2563eb', 0.5]]);
    expect(Math.min(...ink.flatMap(s => Array.from(s.pts).filter((_, i) => i % 3 === 0)))).toBeCloseTo(79.4, 1);
    expect(Math.min(...ink.flatMap(s => Array.from(s.pts).filter((_, i) => i % 3 === 1)))).toBeGreaterThan(text.y + text.h);
  });

  it('makes the notebook beside a page from a file or a PDF in its folder', async () => {
    const { folder, run, ai } = await linked();
    const page = await week(folder.id);
    await run();
    await ai('Week 3/Week 3.notebook.md', '# Week 3\n\n<!-- page -->\n<!-- text x=5% y=5% -->\nHints for the owner.\n');
    await run(false);
    const own = ownBook(page.id)!;
    expect(own.title).toBe('Week 3');
    expect((await boxesOf((await pagesOf(own.id))[0].id)).map(b => b.text)).toEqual(['Hints for the owner.']);
    // A PDF in the same folder goes at the end of that notebook.
    await ai('Week 3/slides.pdf', '%PDF');
    await run(false);
    expect(await pagesOf(own.id)).toHaveLength(3);
    expect(childrenOf(allItems(), page.id).filter(i => i.kind === 'notebook')).toHaveLength(1);
  });

  it('moves a note with its file, into a folder that is made for it', async () => {
    const { folder, run, disk, ai, gone } = await linked();
    const page = await week(folder.id);
    await run();
    for (const f of (await disk.list()).files.filter(f => f.path.startsWith('Week 3'))) { await ai(`Archive/${f.path}`, await disk.text(f.path)); await gone(f.path); }
    await run(false);
    const archive = childrenOf(allItems(), folder.id).find(i => i.title === 'Archive')!;
    expect(archive.kind).toBe('folder');
    expect(getItem(page.id)).toMatchObject({ parent: archive.id, trashed: null });
    expect((await readPage(page.id))!.doc.content!.filter(b => b.type === 'ink')).toHaveLength(1);
    // Only its file moved back: what belongs to it follows.
    await ai('Week 3.md', await disk.text('Archive/Week 3.md')); await gone('Archive/Week 3.md');
    await run(false); await run(false);
    expect(getItem(page.id)).toMatchObject({ parent: folder.id, trashed: null });
    const doc = (await readPage(page.id))!;
    expect(doc.doc.content!.filter(b => b.type === 'ink')).toHaveLength(1);
    expect(doc.jots).toHaveLength(1);
    const files = (await disk.list())!.files.map(f => f.path);
    expect(files.filter(f => f.startsWith('Archive/'))).toEqual([]);
    expect(files.filter(f => f.startsWith('Week 3/'))).toHaveLength(2);
    expect(await disk.text('Week 3.md')).toContain('](Week%203/drawing-');
  });

  it('sends a deleted file\'s note to the Trash, and asks first when many go at once', async () => {
    const { folder, run, gone, mirror, names } = await linked();
    const a = await week(folder.id, 'A'), b = create('page', folder.id, { title: 'B' }), c = create('page', folder.id, { title: 'C' }), d = create('page', folder.id, { title: 'D' });
    await run();
    await gone('A.md'); await run(false);
    expect(getItem(a.id)!.trashed).not.toBeNull();
    for (const x of ['B.md', 'C.md', 'D.md']) await gone(x);
    await run(false);
    expect(mirror.status.state).toBe('paused');
    expect([b, c, d].map(x => getItem(x.id)!.trashed)).toEqual([null, null, null]);
    await mirror.answer(false); await saved();
    expect(await names()).toEqual(expect.arrayContaining(['B.md', 'C.md', 'D.md']));
  });

  it('leaves what was in the folder before it as it is, and keeps the owner\'s own words in AGENTS.md', async () => {
    const { folder, run, ai, disk, names } = await linked({ 'AGENTS.md': '# My rules\n\nAnswer in Bangla.\n', 'Old notes.md': '# Old notes\n\nFrom last year.\n', 'Figures/plot.png': 'PNG', 'New/': '' });
    await run();
    expect(childrenOf(allItems(), folder.id)).toEqual([]);
    const agents = await disk.text('AGENTS.md');
    expect(agents).toMatch(/^# My rules\n\nAnswer in Bangla\.\n/);
    expect(agents).toContain('<!-- inkove:start');
    expect(await disk.text('CLAUDE.md')).toBe(guide('Probability'));
    // Changed later, still left. A new file becomes a note, and a picture that was there stays the owner's.
    await ai('Old notes.md', '# Old notes\n\nFrom last year, and more.\n');
    await ai('New.md', '# New\n\n![Plot](Figures/plot.png)\n');
    await run(false);
    expect(childrenOf(allItems(), folder.id).map(i => i.title)).toEqual(['New']);
    expect((await names()).filter(f => f.startsWith('New/'))).toEqual([expect.stringMatching(/^New\/picture-\w+\.png$/)]);
    // Hidden, its files go, and the folder that was there before stays, empty.
    update(childrenOf(allItems(), folder.id)[0].id, { noAi: true }); await run();
    expect(await names()).toEqual(['AGENTS.md', 'CLAUDE.md', 'Figures/plot.png', 'Old notes.md']);
    expect((await disk.list())!.dirs).toContain('New/');
  });

  it('adds what was in the folder before it, when asked to', async () => {
    const { folder, run, disk } = await linked({ 'Old notes.md': 'From last year.\n', 'Slides.pdf': '%PDF' }, true);
    await run();
    expect(childrenOf(allItems(), folder.id).map(i => [i.kind, i.title]).sort()).toEqual([['notebook', 'Slides'], ['page', 'Old notes']]);
    expect(await disk.text('Old notes.md')).toBe('# Old notes\n\nFrom last year.\n');
    expect(await disk.text('Slides.notebook.md')).toMatch(/^# Slides\n/);
    expect(await disk.text('Slides.pdf')).toBe('%PDF');   // a file that Inkove did not write stays
  });

  it('renames a notebook whose file got another name, and keeps a database\'s table as Inkove has it', async () => {
    const { folder, run, ai, gone, disk, names } = await linked();
    const book = create('notebook', folder.id, { title: 'Practice' });
    await Notebook(book.id);
    await run();
    await ai('Drill.notebook.md', (await disk.text('Practice.notebook.md')).replace('# Practice', '# Drill'));
    await gone('Practice.notebook.md');
    await run(false); await run(false);
    expect(getItem(book.id)).toMatchObject({ title: 'Drill', trashed: null });
    expect((await names()).filter(f => !/AGENTS|CLAUDE/.test(f))).toEqual(['Drill.notebook.md', 'Drill.notebook/page-1.png']);
    // A database is a table to read: what is written in its file goes, and the table comes back.
    const base = makeBase(folder.id, 'Assignments');
    addRow(base.id, { title: 'Ruin problem' });
    await run();
    const table = await disk.text('Assignments.database.md');
    expect(table).toMatch(/^# Assignments\n[^]*Ruin problem/);
    await ai('Assignments.database.md', table.replace('Ruin problem', 'Changed by an AI'));
    await run(false);
    expect(await disk.text('Assignments.database.md')).toBe(table);
    expect(childrenOf(allItems(), base.id).map(i => i.title)).toEqual(['Ruin problem']);
  });

  it('takes a note out of the folder when it is hidden from AI', async () => {
    const { folder, run, names } = await linked();
    const page = await week(folder.id);
    await run();
    update(page.id, { noAi: true }); await run();
    expect((await names()).filter(f => f.startsWith('Week 3'))).toEqual([]);
    update(page.id, { noAi: null }); await run();
    expect(await names()).toContain('Week 3.md');
  });
});

/** The pages of a new notebook. */
async function Notebook(id: string) { await saved(); return pagesOf(id); }
const box = (page: string, text: string, x: number, y: number): BoxRec => ({ id: newId(), page, order: 1, x, y, w: 600, h: 28, doc: { type: 'doc', content: [line(text)] }, text });
void strokesOf;
