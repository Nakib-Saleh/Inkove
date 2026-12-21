import { beforeEach, describe, expect, it } from 'vitest';
import { makeBackup, restoreBackup } from '../src/data/backup';
import { database, pagesOf, saved } from '../src/data/db';
import { addPdfNotebook, allItems, destroy, duplicate, loadLibrary } from '../src/data/library';
import { Notebook, spaceOf } from '../src/data/notebook';
import { newId, type PageRec } from '../src/data/types';
import { Ink, pack } from '../src/ink/ink';
import { simplify } from '../src/ink/stroke';
import { boxesOf, placeAt, search, wordAt, type PageText } from '../src/pdf/text';

const bytes = (n: number, seed: number) => Uint8Array.from({ length: n }, (_, i) => (i * 31 + seed * 17) & 255).buffer;
const stores = ['items', 'pages', 'strokes', 'files', 'thumbs'] as const;
beforeEach(async () => { const db = await database(); for (const s of stores) await db.clear(s); await loadLibrary(); });
async function slides(file = 'f1', seed = 1) {
  const page = (i: number): Omit<PageRec, 'id' | 'notebook' | 'order'> => ({ w: 960, h: 540, paper: { pattern: 'lined', color: 'white' }, slide: { file, page: i, w: 960, h: 540 } });
  const item = await addPdfNotebook('Slides', null, { id: file, name: 'Slides.pdf', data: bytes(5000, seed), ...(seed === 1 && { password: 'secret' }) }, [page(1), page(2), page(3)], { id: `${file}:1`, data: bytes(50, 2) });
  return Notebook.open(item!.id);
}
const ink = (page: string, x: number, y: number) => new Ink({ id: newId(), page, order: x, pen: 'ball', color: '#1f1f1f', size: 1.3, pts: pack([{ x, y, w: 1 }, { x: x + 30, y, w: 1 }]) });

describe('slides in a notebook', () => {
  it('adds room for notes and takes it away, with undo', async () => {
    const n = await slides(), [a, b] = n.pages;
    n.setSpace([a.id], 'right');
    expect(n.pages[0]).toMatchObject({ w: 1440, h: 540 }); expect(spaceOf(n.pages[0])).toBe('right'); expect(n.pages[1]).toEqual(b);
    n.setSpace([a.id, b.id], 'below');
    expect(n.pages[0]).toMatchObject({ w: 960, h: 1020 }); expect(spaceOf(n.pages[1])).toBe('below');
    n.undo(); expect(spaceOf(n.pages[0])).toBe('right'); expect(spaceOf(n.pages[1])).toBe('none');
    n.undo(); expect(spaceOf(n.pages[0])).toBe('none');
    n.redo(); await saved(); expect((await pagesOf(n.id))[0].w).toBe(1440);
  });
  it('knows when taking the room away would hide ink', async () => {
    const n = await slides(), id = n.pages[0].id;
    await n.load(id); n.setSpace([id], 'right'); n.change([], [ink(id, 1000, 50)]);
    expect(await n.hidesInk([id])).toBe(false);
    n.setSpace([id], 'none'); expect(await n.hidesInk([id])).toBe(true);
  });
  it('adds plain pages between slides, never a second slide', async () => {
    const n = await slides(), page = n.addPage(0);
    expect(n.pages[1]).toBe(page); expect(page.slide).toBeUndefined(); expect(page).toMatchObject({ w: 960, h: 540 });
  });
  it('never puts dark paper around a slide', async () => {
    const n = await slides(); n.addPage(0);
    n.setPaper(n.pages.map(p => p.id), { pattern: 'grid', color: 'dark' });
    expect(n.pages.map(p => p.paper.color)).toEqual(['white', 'dark', 'white', 'white']);
  });
  it('leaves an empty page when the last slide is deleted', async () => {
    const n = await slides();
    for (const p of [...n.pages]) await n.deletePage(p.id);
    expect(n.pages).toHaveLength(1); expect(n.pages[0].slide).toBeUndefined();
    n.undo(); expect(n.pages[0].slide?.page).toBe(3);
  });
  it('deletes a PDF only when nothing uses it any more', async () => {
    const n = await slides(), other = await slides('f2', 5), db = await database();
    await duplicate(n.id);
    await destroy([n.id]); expect(await db.getAllKeys('files')).toEqual(['f1', 'f2']);
    await destroy([allItems().find(i => i.title === 'Slides (copy)')!.id]);
    expect(await db.getAllKeys('files')).toEqual(['f2']); expect(await db.getAllKeys('thumbs')).toEqual(['f2:1']);
    await destroy([other.id]); expect(await db.count('files')).toBe(0);
  });
});

describe('backup with PDFs', () => {
  it('brings back the PDF exactly as it was, with slides and room for notes', async () => {
    const n = await slides(), id = n.pages[1].id, db = await database();
    await n.load(id); n.setSpace([id], 'right'); n.change([], [ink(id, 1000, 50)]); await saved();
    const before = await pagesOf(n.id), file = await makeBackup();
    for (const s of stores) await db.clear(s);
    await loadLibrary();
    expect(await restoreBackup(file)).toEqual({ added: 1, copies: 0, same: 0 });
    expect(new Uint8Array((await db.get('files', 'f1'))!.data)).toEqual(new Uint8Array(bytes(5000, 1)));
    expect(await db.get('files', 'f1')).toMatchObject({ name: 'Slides.pdf', password: 'secret' });
    expect(await pagesOf(n.id)).toEqual(before); expect(await db.count('strokes')).toBe(1);
  });
  it('sees added room as a change, and keeps both versions', async () => {
    const n = await slides(), file = await makeBackup();
    expect(await restoreBackup(file)).toMatchObject({ same: 1 });
    n.setSpace([n.pages[0].id], 'below'); await saved();
    expect(await restoreBackup(file)).toMatchObject({ copies: 1 });
    expect(await (await database()).count('files')).toBe(1);
  });
});

// Two lines: "Kinetic energy" in two pieces, then "ﬁnal power".
const page: PageText = { text: 'Kinetic energy\nﬁnal  power', runs: [
  { from: 0, to: 8, box: { x0: 0, y0: 0, x1: 80, y1: 20 }, ends: [10, 20, 30, 40, 50, 60, 70, 80] },
  { from: 8, to: 14, box: { x0: 80, y0: 0, x1: 140, y1: 20 }, ends: [90, 100, 110, 120, 130, 140] },
  { from: 15, to: 26, box: { x0: 0, y0: 30, x1: 110, y1: 50 }, ends: Array.from({ length: 11 }, (_, i) => 10 * (i + 1)) },
] };
describe('text on slides', () => {
  it('finds words across pieces, lines, capitals and joined letters', () => {
    expect(search(page, 'IC ENERGY')).toEqual([[5, 14]]);
    expect(search(page, 'energy final power')).toEqual([[8, 26]]);
    expect(search(page, 'e')).toHaveLength(4);
    expect(search(page, '   ')).toEqual([]); expect(search(page, 'force')).toEqual([]);
  });
  it('puts one box around each line', () => {
    expect(boxesOf(page, 5, 26)).toEqual([{ x0: 50, y0: 0, x1: 140, y1: 20 }, { x0: 0, y0: 30, x1: 110, y1: 50 }]);
    expect(boxesOf(page, 14, 15)).toEqual([]);
  });
  it('finds the letter and the word at a point', () => {
    expect(placeAt(page, 34, 10)).toBe(3); expect(placeAt(page, 500, 10)).toBe(14); expect(placeAt(page, 12, 300, 14)).toBeNull();
    expect(wordAt(page, 3)).toEqual([0, 7]); expect(wordAt(page, 14)).toEqual([8, 14]); expect(wordAt(page, 26)).toEqual([21, 26]);
  });
  it('works for Bangla', () => {
    const text = 'গতিশক্তি ও কাজ';
    expect(search({ text, runs: [] }, 'কাজ')).toEqual([[11, 14]]); expect(wordAt({ text, runs: [] }, 2)).toEqual([0, 8]);
  });
});

it('leaves out points nobody would miss', () => {
  const line = Array.from({ length: 200 }, (_, i) => ({ x: i, y: 30 * Math.sin(i / 25), w: 1.3 })), less = simplify(line, 0.06);
  expect(less.length).toBeLessThan(80);
  for (const p of line) {   // every point is still on the line
    const off = Math.min(...less.slice(1).map((b, i) => { const a = less[i], dx = b.x - a.x, dy = b.y - a.y, t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy))); return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy); }));
    expect(off).toBeLessThan(0.061);
  }
});
