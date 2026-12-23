// Page sizes, papers, pages that grow, and where long pages are cut for a PDF.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { makeBackup, restoreBackup } from '../src/data/backup';
import { database, pagesOf, saved } from '../src/data/db';
import { create, getItem, loadLibrary, rememberPaper, rememberSize } from '../src/data/library';
import { besideSlide, Notebook } from '../src/data/notebook';
import { newId, sheetOf, type PageRec } from '../src/data/types';
import { gapOf, ownBox, rulesOf } from '../src/ink/draw';
import { Ink, pack } from '../src/ink/ink';
import { mm, nameOf, units } from '../src/ink/sizes';
import { cutsOf } from '../src/pdf/cuts';

vi.stubGlobal('matchMedia', () => ({ matches: false }));
const A5 = { w: 794, h: 559 };
const ink = (page: string, y: number) => new Ink({ id: newId(), page, order: y, pen: 'ball', color: '#1f1f1f', size: 1.3, pts: pack([{ x: 40, y, w: 1 }, { x: 90, y, w: 1 }]) });
async function notebook() { const item = create('notebook', null); await saved(); const n = await Notebook.open(item.id); await n.load(n.pages[0].id); return n; }
beforeEach(async () => { const db = await database(); for (const s of ['items', 'pages', 'strokes'] as const) await db.clear(s); await loadLibrary(); rememberSize(null); rememberPaper({ pattern: 'lined', color: 'white' }); });

describe('page sizes', () => {
  it('are used for new pages and new notebooks, and can be undone', async () => {
    const n = await notebook(), id = n.pages[0].id;
    await n.setSize([id], A5);
    expect(n.pages[0]).toMatchObject(A5); expect(n.addPage()).toMatchObject(A5); expect(getItem(n.id)!.size).toEqual(A5);
    expect((await notebook()).pages[0]).toMatchObject(A5);
    n.undo(); n.undo(); expect(n.pages[0]).toMatchObject({ w: 794, h: 1123 }); n.redo(); await saved();
    expect((await pagesOf(n.id))[0]).toMatchObject(A5);
    await n.setSize([id], { w: 794, h: 1123 }); expect(getItem(n.id)!.size).toBeUndefined(); expect((await notebook()).pages[0].h).toBe(1123);
  });
  it('keep the writing outside a smaller page', async () => {
    const n = await notebook(), id = n.pages[0].id;
    n.change([], [ink(id, 100), ink(id, 900)]);
    await n.setSize([id], A5); expect(await n.hidesInk([id])).toBe(true); expect(n.ink(id)).toHaveLength(2);
    await n.setSize([id], { w: 794, h: 1000 }); expect(await n.hidesInk([id])).toBe(false);
  });
  it('have names, on both devices', () => {
    expect(nameOf({ w: 794, h: 1123 }, 50)).toBe('A4'); expect(nameOf(A5, 50)).toBe('A5'); expect(nameOf({ w: 300, h: 300 }, 50)).toBe('Custom');
    expect(nameOf({ w: 794, h: 1064 }, 50)).toBe('Screen');   // from an iPad with a slightly different bar
    expect(mm(units(123))).toBe(123); expect(mm(units(5))).toBe(50); expect(mm(units(9999))).toBe(1200);
  });
});

describe('a page that grows', () => {
  it('gets a sheet more when the writing comes near its end, as one step with that stroke', async () => {
    const n = await notebook(), id = n.pages[0].id;
    await n.setGrows([id], true); expect(n.pages[0].h).toBe(1123);
    n.change([], [ink(id, 300)]); expect(n.pages[0].h).toBe(1123);
    n.change([], [ink(id, 1000)]); expect(n.pages[0]).toMatchObject({ h: 2246, sheet: 1123, grows: true });
    n.undo(); expect(n.pages[0].h).toBe(1123); expect(n.ink(id)).toHaveLength(1);
    n.redo(); expect(n.pages[0].h).toBe(2246); expect(n.ink(id)).toHaveLength(2);
    expect(n.addPage(0)).toMatchObject({ h: 1123, grows: true }); await saved();
    expect((await pagesOf(n.id))[0].h).toBe(2246);
  });
  it('does not get shorter while there is writing from another device', async () => {
    const n = await notebook(), id = n.pages[0].id;
    await n.setGrows([id], true); n.change([], [ink(id, 1000)]);
    n.swap([], [ink(id, 1500)]); n.undo(); expect(n.pages[0].h).toBe(2246);
  });
  it('stops at a length that still works well', async () => {
    const n = await notebook(), id = n.pages[0].id;
    await n.setGrows([id], true); n.change([], [ink(id, 1e6)]); expect(n.pages[0].h).toBe(1123 * 30);
  });
  it('keeps its sheets in a new size, and as many as it needs when it stops growing', async () => {
    const n = await notebook(), id = n.pages[0].id;
    await n.setGrows([id], true); n.change([], [ink(id, 1000)]);
    await n.setSize([id], A5); expect(n.pages[0]).toMatchObject({ w: 794, h: 559 * 3, sheet: 559 });
    await n.setGrows([id], false); expect(n.pages[0].grows).toBeUndefined(); expect(n.pages[0].h).toBe(559 * 2);
    n.undo(); n.undo(); expect(n.pages[0]).toMatchObject({ h: 2246, grows: true });
    n.undo(); await n.setGrows([id], false); expect(n.pages[0].h).toBe(1123); expect(n.pages[0].sheet).toBeUndefined();
  });
  it('comes back from a backup, and a longer page is a change', async () => {
    const n = await notebook(), id = n.pages[0].id;
    await n.setGrows([id], true); await saved(); const file = await makeBackup();
    expect(await restoreBackup(file)).toMatchObject({ same: 1 });
    n.change([], [ink(id, 1000)]); await saved(); expect(await restoreBackup(file)).toMatchObject({ copies: 1 });
  });
});

describe('cutting a long page', () => {
  const page = (h: number, paper: PageRec['paper'] = { pattern: 'lined', color: 'white' }): PageRec => ({ id: 'p', notebook: 'n', order: 1, w: 794, h, sheet: 1000, paper });
  const lines = (to: number, gap = 50, tall = 30) => Array.from({ length: Math.floor(to / gap) }, (_, i) => ({ y0: i * gap + 10, y1: i * gap + 10 + tall }));
  it('goes between the lines of writing, with no sheet too tall and nothing left out', () => {
    const ink = lines(3900), cuts = cutsOf(page(5000), ink);
    expect(cuts[0].from).toBe(0); expect(cuts[cuts.length - 1].to).toBeGreaterThanOrEqual(3890);
    cuts.forEach((c, i) => { expect(c.to - c.from).toBeLessThanOrEqual(1000); if (i) expect(c.from).toBe(cuts[i - 1].to); });
    for (const { to } of cuts.slice(0, -1)) expect(ink.some(b => b.y0 < to && b.y1 > to)).toBe(false);
  });
  it('cuts at the end of the sheet when there is no free place', () => {
    expect(cutsOf(page(3000), [{ y0: 100, y1: 2500 }]).map(c => c.to)).toEqual([1000, 2000, 3000]);
  });
  it('leaves out empty sheets, and keeps one', () => {
    expect(cutsOf(page(3000), [{ y0: 100, y1: 200 }])).toEqual([{ from: 0, to: 1000 }]); expect(cutsOf(page(3000), [])).toHaveLength(1);
  });
  it('keeps the sheets of papers that have an end', () => {
    expect(cutsOf(page(3000, { pattern: 'cornell', color: 'white' }), lines(1800)).map(c => c.to)).toEqual([1000, 2000]);
  });
  it('leaves ordinary pages alone', () => { expect(cutsOf({ ...page(1123), sheet: undefined }, lines(5000))).toEqual([{ from: 0, to: 1123 }]); });
});

describe('papers', () => {
  it('fit every page size', () => {
    for (const [w, h] of [[794, 1123], [794, 559], [189, 189], [4535, 300]]) {
      for (const pattern of ['cornell', 'music'] as const) for (const r of rulesOf({ pattern, color: 'white' }, w, h)!) { expect(r.x).toBeGreaterThanOrEqual(0); expect(r.x + (r.down ? 0 : r.long)).toBeLessThanOrEqual(w); expect(r.y).toBeGreaterThanOrEqual(0); expect(r.y + (r.down ? r.long : 0)).toBeLessThanOrEqual(h); }
    }
    expect(ownBox({ width: 100, height: 200 }, 400, 400)).toEqual({ x: 100, y: 0, w: 200, h: 400 });
  });
  it('have three gaps, and older papers keep theirs', () => {
    expect([gapOf({ pattern: 'lined', color: 'white' }), gapOf({ pattern: 'grid', color: 'white' }), gapOf({ pattern: 'dotted', color: 'white' })]).toEqual([28, 19, 19]);
    expect(gapOf({ pattern: 'lined', color: 'white', gap: 'narrow' })).toBeLessThan(28); expect(gapOf({ pattern: 'lined', color: 'white', gap: 'wide' })).toBeGreaterThan(28);
    expect(gapOf({ pattern: 'hexagons' as never, color: 'white' })).toBe(0);   // from a newer version
  });
  it('for whole pages are not put beside slides', () => {
    expect(besideSlide({ pattern: 'cornell', color: 'dark' })).toEqual({ pattern: 'lined', color: 'white' });
    expect(besideSlide({ pattern: 'blank', color: 'cream', file: 'x' })).toEqual({ pattern: 'blank', color: 'cream' });
  });
  it('of your own stay with their pages', async () => {
    const n = await notebook(), id = n.pages[0].id;
    await n.setOwnPaper([id], 'planner', { w: 794, h: 1000 });
    expect(n.pages[0]).toMatchObject({ h: 1000, paper: { file: 'planner' } }); expect(n.addPage().paper.file).toBe('planner'); expect(sheetOf(n.pages[1])).toBe(1000);
    expect((await notebook()).pages[0].paper.file).toBeUndefined();
    n.setPaper([id], { pattern: 'grid', color: 'white', file: undefined }); expect(n.pages[0].paper.file).toBeUndefined();
  });
});
