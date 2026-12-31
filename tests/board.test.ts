// What a whiteboard does with its data: pages that an older version added, and copies.
import { beforeEach, describe, expect, it } from 'vitest';
import { boxesOf, database, pagesOf, saved, strokesOf } from '../src/data/db';
import { copyItem } from '../src/data/copy';
import { create, getItem, loadLibrary } from '../src/data/library';
import { Notebook } from '../src/data/notebook';
import { newId } from '../src/data/types';
import { gather } from '../src/ink/board-gather';
import { Ink } from '../src/ink/ink';
import { typedInk } from '../src/ink/typed';

const stroke = (page: string, order: number, x: number, y: number) => new Ink({ id: newId(), page, order, pen: 'ball', color: '#1f1f1f', size: 1.3, pts: Float32Array.from([x, y, 1.25, x + 30, y + 4, 1.5]) });
const box = (page: string, y: number) => typedInk({ id: newId(), page, order: 5, x: 100, y, w: 300, h: 40, doc: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'hello' }] }] }, text: 'hello' });
const board = async () => { const item = create('notebook', null, { board: true }); await saved(); const n = await Notebook.open(item.id); await n.load(n.pages[0].id); await n.typedReady; return n; };
beforeEach(async () => { await saved(); const db = await database(); for (const s of ['items', 'pages', 'strokes', 'boxes'] as const) await db.clear(s); await loadLibrary(); });

describe('a whiteboard', () => {
  it('has one page, and paper with dots', async () => {
    const n = await board();
    expect([n.pages.length, n.pages[0].paper.pattern, getItem(n.id)!.board, getItem(n.id)!.kind]).toEqual([1, 'dotted', true, 'notebook']);
    expect(await gather(n)).toBe(false);
  });
  it('gathers what an older version wrote on other pages, below the rest', async () => {
    const n = await board(), [first] = n.pages, before = n.addPage(-1), after = n.addPage(1), empty = n.addPage(2);
    n.change([], [stroke(first.id, 1, -500, -300), stroke(first.id, 2, 40, 900), stroke(first.id, 3, 60, 900)]);
    await n.load(before.id); await n.load(after.id); await n.load(empty.id);
    n.change([], [stroke(before.id, 4, 10, 200)]);
    n.change([], [stroke(after.id, 5, 700, 50)]); n.change([], [box(after.id, 90)]);
    await saved();
    expect(await gather(n)).toBe(true);
    await saved();
    expect(n.pages.map(p => p.id)).toEqual([first.id]);
    expect((await pagesOf(n.id)).map(p => p.id)).toEqual([first.id]);
    const on = (await strokesOf(first.id)).sort((a, b) => a.order - b.order), ys = on.map(s => Math.round(s.pts[1]));
    expect(on.map(s => Math.round(s.pts[0]))).toEqual([-500, 40, 60, 10, 700]);   // to the side nothing moves
    expect(ys.slice(0, 3)).toEqual([-300, 900, 900]);
    expect(ys[3]).toBeGreaterThan(1300); expect(ys[4]).toBeGreaterThan(ys[3] + 400);
    const [text] = await boxesOf(first.id);
    expect(Math.round(text.y - ys[4])).toBe(40);
    expect(n.ink(first.id)!.length).toBe(5);
    expect(n.typed(first.id).length).toBe(1);
    expect(await gather(n)).toBe(false);
  });
  it('stays where it was when only another page was written on', async () => {
    const n = await board(), second = n.addPage();
    await n.load(second.id); n.change([], [stroke(second.id, 1, 33, 44)]); await saved();
    await gather(n);
    expect(n.pages.map(p => p.id)).toEqual([second.id]);
    expect([...(await strokesOf(second.id))[0].pts].slice(0, 2)).toEqual([33, 44]);
  });
  it('stays a whiteboard when it is copied', async () => {
    const n = await board();
    n.change([], [stroke(n.pages[0].id, 1, -9000, 5)]); await saved();
    const copy = (await copyItem(n.id, { title: 'Copy' }))!, [page] = await pagesOf(copy.id);
    expect([copy.board, copy.kind, (await strokesOf(page.id)).length]).toEqual([true, 'notebook', 1]);
  });
});
