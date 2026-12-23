import { beforeEach, describe, expect, it } from 'vitest';
import { linkedFrom, linesTo } from '../src/data/backlinks';
import { boxesOf, database, saved } from '../src/data/db';
import { typedTexts } from '../src/data/docs';
import { create, loadLibrary, rename } from '../src/data/library';
import { Notebook } from '../src/data/notebook';
import { movePages } from '../src/data/send-pages';
import { newId, type BoxRec, type DocJson } from '../src/data/types';
import { Ink, moved } from '../src/ink/ink';
import { boxOf, isTyped, typedInk } from '../src/ink/typed';
import { nothing } from '../src/sync/store';

const words = (text: string): DocJson => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] });
const box = (page: string, text = 'hello', more: Partial<BoxRec> = {}): BoxRec => ({ id: newId(), page, order: 5, x: 100, y: 100, w: 300, h: 40, doc: words(text), text, ...more });
const stroke = (page: string, order = 1, y = 10) => new Ink({ id: newId(), page, order, pen: 'ball', color: '#1f1f1f', size: 1.3, pts: Float32Array.from([10, y, 1.25, 40, y + 4, 1.5]) });
const notebook = async () => { const item = create('notebook', null); await saved(); const n = await Notebook.open(item.id); await n.load(n.pages[0].id); await n.typedReady; return n; };
const texts = (n: Notebook, page = n.pages[0].id) => n.typed(page).map(i => boxOf(i).text);
beforeEach(async () => { await saved(); const db = await database(); for (const s of ['items', 'pages', 'strokes', 'boxes', 'docs', 'texts'] as const) await db.clear(s); await loadLibrary(); });

describe('typed text on notebook pages', () => {
  it('is kept as a box, and undone in order with ink', async () => {
    const n = await notebook(), page = n.pages[0].id, b = typedInk(box(page));
    n.type(b.rec.id, b); expect(n.canUndo).toBe(false);   // still being typed
    n.step([], [b]);
    n.change([], [stroke(page)]);
    await saved(); expect((await boxesOf(page)).map(x => x.text)).toEqual(['hello']);
    n.undo(); expect([n.ink(page)!.length, texts(n).length]).toEqual([0, 1]);
    n.undo(); await saved(); expect([texts(n).length, (await boxesOf(page)).length]).toEqual([0, 0]);
    n.redo(); n.redo(); await saved(); expect([n.ink(page)!.length, texts(n), (await boxesOf(page))[0].id]).toEqual([1, ['hello'], b.rec.id]);
    expect((await (await database()).getAll('strokes')).some(isTyped)).toBe(false);
  });
  it('is moved together with ink as one step, and stays the same box', async () => {
    const n = await notebook(), page = n.pages[0].id, b = typedInk(box(page)), s = stroke(page);
    n.change([], [b, s]);
    const go = (i: Ink) => new Ink({ ...i.rec, id: newId(), pts: moved(i.rec.pts, 20, 30) });
    n.change([b, s], [go(b), go(s)]);
    expect(boxOf(n.typed(page)[0])).toMatchObject({ id: b.rec.id, x: 120, y: 130, w: 300, h: 40 });
    n.undo(); expect(boxOf(n.typed(page)[0])).toMatchObject({ x: 100, y: 100 }); expect(n.ink(page)![0].rec.pts[1]).toBe(10);
  });
  it('goes along when a page is copied or deleted', async () => {
    const n = await notebook(), page = n.pages[0].id, b = typedInk(box(page));
    n.change([], [b]);
    const copy = await n.duplicatePage(page) as { id: string }; await saved();
    expect(texts(n, copy.id)).toEqual(['hello']); expect(n.typed(copy.id)[0].rec.id).not.toBe(b.rec.id);
    await n.deletePage(page); await saved(); expect(await boxesOf(page)).toEqual([]);
    n.undo(); await saved(); expect(texts(n, page)).toEqual(['hello']); expect(await boxesOf(page)).toHaveLength(1);
  });
  it('makes a growing page longer, also when it is the only thing there', async () => {
    const n = await notebook(), page = n.pages[0].id, { h } = n.pages[0];
    await n.setGrows([page], true); const b = typedInk(box(page, 'low', { y: h - 60, h: 50 }));
    n.change([], [b]); expect(n.pages[0].h).toBeGreaterThan(h);
    n.undo(); expect(n.pages[0].h).toBe(h);
  });
  it('shows what another device changed, and undo does not lose it', async () => {
    const n = await notebook(), page = n.pages[0].id, b = typedInk(box(page)), theirs = box(page, 'from there', { id: b.rec.id });
    n.change([], [b]);
    n.remote({ ...nothing(), boxes: [theirs, box(page, 'another', { order: 9 })] });
    expect(texts(n)).toEqual(['from there', 'another']);
    n.undo(); expect(texts(n)).toEqual(['another']);
    n.redo(); expect(texts(n)).toEqual(['from there', 'another']);
    n.remote({ ...nothing(), boxesGone: [{ id: b.rec.id, page }] }); expect(texts(n)).toEqual(['another']);
  });
  it('is found by its words, with the page it is on', async () => {
    const n = await notebook(), page = n.pages[0].id;
    n.change([], [typedInk(box(page, 'Entropy grows'))]); await saved();
    expect((await typedTexts()).get(n.id)).toMatchObject([{ page, text: 'Entropy grows' }]);
  });
  it('counts for "Linked from", also when it changes', async () => {
    const n = await notebook(), page = n.pages[0].id, target = create('page', null); rename(target.id, 'Limits');
    const doc: DocJson = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'see ' }, { type: 'text', text: 'Limits', marks: [{ type: 'link', attrs: { href: `#/page/${target.id}`, title: 'Limits' } }] }] }] };
    const b = typedInk({ ...box(page), doc });
    n.change([], [b]); await saved();
    expect(await linkedFrom(target.id)).toEqual([n.id]);
    expect(await linesTo(n.id, target.id)).toEqual([{ before: 'see ', name: 'Limits', after: '', page }]);
    n.undo(); await saved(); expect(await linkedFrom(target.id)).toEqual([]);
  });
  it('goes along when its page is moved to another notebook, and comes back', async () => {
    const a = await notebook(), b = await notebook(), first = a.pages[0].id, { id: page } = a.addPage();
    await a.load(page); a.change([], [typedInk(box(page, 'moves')), stroke(page)]); await saved();
    const other = await Notebook.open(b.id); await other.load(other.pages[0].id); await other.typedReady;   // the other notebook, open elsewhere
    await movePages(a, [page], { id: b.id }); await saved();
    expect([a.pages.map(p => p.id), texts(a, page)]).toEqual([[first], []]); expect((await boxesOf(page)).map(x => x.text)).toEqual(['moves']);
    other.remote({ ...nothing(), pages: (await Notebook.open(b.id)).pages }); await other.typedReady; await other.load(page);
    expect(texts(other, page)).toEqual(['moves']);
    expect((await typedTexts()).get(b.id)).toMatchObject([{ page, text: 'moves' }]); expect((await typedTexts()).get(a.id) ?? []).toEqual([]);
    a.undo(); await saved(); await a.typedReady; await a.load(page);
    expect([a.pages.map(p => p.id), texts(a, page)]).toEqual([[first, page], ['moves']]);
  });
});
