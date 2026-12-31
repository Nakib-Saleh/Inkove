// Windows onto pages of notebooks: the parts without a screen.
import 'fake-indexeddb/auto';
import { history, undo } from 'prosemirror-history';
import { EditorState } from 'prosemirror-state';
import { beforeEach, describe, expect, it } from 'vitest';
import { linkedFrom, linesTo } from '../src/data/backlinks';
import { copyItem } from '../src/data/copy';
import { pagesOf, saved, strokesOf } from '../src/data/db';
import { readDoc, saveDoc } from '../src/data/docs';
import { canMove, create, getItem, loadLibrary, rename } from '../src/data/library';
import { linksOf, relink } from '../src/data/links';
import { Notebook } from '../src/data/notebook';
import { makePage, ownBook, putPage, takePage } from '../src/data/own-notebook';
import { movePages } from '../src/data/send-pages';
import { namesOf, shownIn } from '../src/data/shown';
import type { DocJson, StrokeRec } from '../src/data/types';
import { movedWindow, windowId, windowOf } from '../src/data/window-id';
import { Ink } from '../src/ink/ink';
import { BookStep, booksIn, onlyBooks, perform } from '../src/text/bookstep';
import { coKey, coPlugin, receive, sendable } from '../src/text/collab';
import { schema } from '../src/text/schema';

const stroke = (id: string, page = 'p', more: Partial<StrokeRec> = {}): StrokeRec => ({ id, page, order: 1, pen: 'ball', color: '#000000', size: 2, pts: Float32Array.from([10, 10, 2, 50, 10, 2]), ...more });
const notebook = async (parent: string | null = null) => { const item = create('notebook', parent); await saved(); return Notebook.open(item.id); };
const ids = (n: Notebook, page: string) => n.ink(page)!.map(i => i.rec.id).sort();
const stored = async (page: string) => { await saved(); return (await strokesOf(page)).map(s => s.id).sort(); };
const doc = (...blocks: DocJson[]): DocJson => ({ type: 'doc', content: [...blocks, { type: 'paragraph' }] });
const win = (book: string, page: string, more = {}) => ({ type: 'page', attrs: { id: windowId({ book, page, ...more }) } });

describe('the id of a window', () => {
  it('holds the notebook, the page, the part and the width', () => {
    const all = { book: 'b-1', page: 'p_2', area: { x0: 1.25, y0: 2, x1: 300, y1: 401 }, wide: 40 };
    expect(windowOf(windowId(all))).toEqual(all); expect(windowOf(windowId({ book: 'b', page: 'p' }))).toEqual({ book: 'b', page: 'p' });
    expect(windowId({ book: 'b', page: 'p', wide: 100 })).toBe('window:b:p::');
    expect(windowOf('window:b:p:0,0,9,9:50:from-a-newer-version')).toEqual({ book: 'b', page: 'p', area: { x0: 0, y0: 0, x1: 9, y1: 9 }, wide: 50 });
    const place = { book: 'b', page: 'p', area: { x0: -20.5, y0: -900, x1: 300, y1: 401 }, place: 1798700000123 };   // on a whiteboard
    expect(windowOf(windowId(place))).toEqual(place); expect(windowOf(windowId({ ...place, wide: 40 }))).toEqual({ ...place, wide: 40 });
    for (const bad of ['b', 'window:b', '3f6c0b3e-0000', '', null, 5]) expect(windowOf(bad)).toBeNull();
    expect(windowOf('window:b:p:9,9,1,1:x')).toEqual({ book: 'b', page: 'p' });
  });
  it('goes along when things are copied, and counts as a link', () => {
    const id = windowId({ book: 'b', page: 'p', wide: 40 }), to = new Map([['b', 'b2'], ['p', 'p2']]);
    expect(windowOf(movedWindow(id, to))).toEqual({ book: 'b2', page: 'p2', wide: 40 }); expect(movedWindow(id, new Map([['x', 'y']]))).toBe(id);
    expect(linksOf(relink(doc(win('b', 'p')), to))).toEqual(['b2', 'window:p2']);
  });
});

describe('one open notebook for everything that shows it', () => {
  beforeEach(loadLibrary);
  it('is the same one until the last place closes it', async () => {
    const a = await notebook(), b = await Notebook.open(a.id), { id: page } = a.pages[0];
    expect(b).toBe(a); expect(Notebook.holding(page)).toBe(a);
    const x = {}, y = {}; await a.load(page); a.keepOnly(new Set([page]), x); a.keepOnly(new Set([page]), y);
    a.close(x); expect(a.ink(page)).toBeDefined(); a.close(y); expect(a.ink(page)).toBeUndefined();
    expect(await Notebook.open(a.id)).toBe(a); expect(await Notebook.read(a.id)).not.toBe(a);
  });
  it('changes made in a window are followed by the list of the notebook, and never made twice', async () => {
    const n = await notebook(), { id: page } = n.pages[0]; await n.load(page);
    n.change([], [new Ink(stroke('here', page))]);
    expect(n.outside(page, [], [stroke('w', page)], 'k1')).toBe(true); expect(await stored(page)).toEqual(['here', 'w']);
    n.undo(); expect(await stored(page)).toEqual(['here']);   // undone in the notebook
    expect(n.outside(page, [], [stroke('w', page)], 'k1', true)).toBe(false);   // nothing is left for the typed page
    expect(n.outside(page, [], [stroke('w', page)], 'k1')).toBe(true); expect(ids(n, page)).toEqual(['here', 'w']);
    expect(n.outside(page, [], [stroke('w', page)], 'k1', true)).toBe(true); expect(ids(n, page)).toEqual(['here']);
    n.undo(); expect(await stored(page)).toEqual([]);   // the window's step isn't in the way
  });
  it('a stroke that was erased elsewhere since does not come back half', async () => {
    const n = await notebook(), { id: page } = n.pages[0]; await n.load(page);
    n.outside(page, [], [stroke('a', page)], 'k1'); n.outside(page, [stroke('a', page)], [stroke('b', page)], 'k2');   // moved: the same stroke under a new id
    expect(n.outside(page, [stroke('a', page)], [stroke('b', page)], 'k2', true)).toBe(true); expect(await stored(page)).toEqual(['a']);
  });
  it('changes a page that no window shows any more', async () => {
    const n = await notebook(), { id: page } = n.pages[0]; await saved();
    perform({ book: n.id, page, key: 'k', removed: [], added: [stroke('late', page)] }); await n.load(page); await saved();
    expect(await stored(page)).toEqual(['late']);
  });
});

describe('the notebook of a page', () => {
  beforeEach(loadLibrary);
  it('is made with its first page, inside the page, and follows its name until it gets one of its own', async () => {
    const p = create('page', null); rename(p.id, 'Physics');
    const first = (await makePage(p.id, [stroke('s')]))!, own = ownBook(p.id)!;
    expect([first.item?.id, own.parent, own.title]).toEqual([own.id, p.id, 'Physics']); expect(await stored(first.page.id)).toEqual(['s']);
    const second = (await makePage(p.id))!; expect(second.item).toBeUndefined(); expect((await pagesOf(own.id)).map(x => x.id)).toEqual([first.page.id, second.page.id]);
    rename(p.id, 'Mechanics'); expect(getItem(own.id)!.title).toBe('Mechanics');
    rename(own.id, 'Sketches'); rename(p.id, 'Waves'); expect(getItem(own.id)!.title).toBe('Sketches');
    const f = create('folder', null); expect([canMove(own.id, f.id), canMove(f.id, p.id), canMove(own.id, p.id)]).toEqual([true, false, true]);
  });
  it('goes away again with undo, but never with something else on it', async () => {
    const p = create('page', null), made = (await makePage(p.id, [stroke('s')]))!, mine = [stroke('s', made.page.id)];
    await takePage(made, mine); expect(ownBook(p.id)).toBeUndefined();
    await putPage(made, mine); expect(ownBook(p.id)!.id).toBe(made.item!.id); expect(await stored(made.page.id)).toEqual(['s']);
    const n = await Notebook.open(made.item!.id); await n.load(made.page.id); n.change([], [new Ink(stroke('later', made.page.id))]);
    await takePage(made, mine); expect(ownBook(p.id)).toBeDefined(); expect(await stored(made.page.id)).toEqual(['later']);
  });
  it('is copied with the page, and the windows show the copy', async () => {
    const p = create('page', null), made = (await makePage(p.id, [stroke('s')]))!, other = await notebook();
    await saveDoc(p.id, doc(win(made.page.notebook, made.page.id), win(other.id, other.pages[0].id)), []); await saved();
    const copy = (await copyItem(p.id, {}))!, own = ownBook(copy.id)!, [page] = await pagesOf(own.id);
    expect(own.id).not.toBe(made.page.notebook); expect(await stored(page.id)).toHaveLength(1);
    expect((await readDoc(copy.id))!.content!.slice(0, 2).map(n => windowOf(n.attrs!.id))).toEqual([{ book: own.id, page: page.id }, { book: other.id, page: other.pages[0].id }]);
  });
});

describe('where a page is shown', () => {
  beforeEach(loadLibrary);
  it('is found by the page itself, also after it moved to another notebook', async () => {
    const p = create('page', null); rename(p.id, 'Physics');
    const a = await notebook(), b = await notebook(), { id: page } = a.addPage(); await saved();
    await saveDoc(p.id, doc(win(a.id, page)), []); await saved();
    expect((await shownIn([page])).map(i => i.id)).toEqual([p.id]); expect(await linkedFrom(a.id)).toEqual([p.id]); expect(await linesTo(p.id, a.id)).toEqual([{ before: 'Shows page 2', name: '', after: '' }]);
    await movePages(a, [page], { id: b.id }); await saved();
    expect(await linkedFrom(b.id)).toEqual([p.id]); expect(await linesTo(p.id, b.id)).toHaveLength(1); expect(await linesTo(p.id, a.id)).toEqual([]);
    expect(Notebook.holding(page)?.id).toBe(b.id);
  });
  it('is said in few words', () => {
    const [a, b, c] = ['A', 'B', ''].map(title => ({ title }) as never);
    expect([namesOf([a]), namesOf([a, b]), namesOf([a, b, c]), namesOf([c])]).toEqual(['"A"', '"A" and "B"', '"A" and 2 more pages', '"Untitled"']);
  });
});

describe('writing in a window while the page is edited on two devices', () => {
  const n = schema.nodes, book = (key: string) => new BookStep({ book: 'b', page: 'p', key, removed: [], added: [stroke(key)] });
  const start = () => { const s = EditorState.create({ doc: n.doc.create(null, n.paragraph.create(null, schema.text('Hello'))), plugins: [history({ newGroupDelay: 0 }), coPlugin()] }); return s.apply(s.tr.setMeta(coKey, { on: true, version: 0, unconfirmed: [] })); };
  const keys = (s: EditorState) => { const out: string[] = []; for (;;) { let t: EditorState | null = null; if (!undo(s, tr => { out.push(onlyBooks(tr) ? (booksIn(tr)[0] as BookStep).change.key : 'text'); t = s.apply(tr); }) || !t) return out; s = t; } };
  it('never sends it, and undo keeps the order', () => {
    let me = start(), other = start();
    me = me.apply(me.tr.step(book('one'))); expect(sendable(me)).toBeNull();
    me = me.apply(me.tr.insertText('A', 1)); me = me.apply(me.tr.step(book('two'))); me = me.apply(me.tr.insertText('B', 2));
    const mine = sendable(me)!; expect(mine.steps).toHaveLength(2);
    // The other device typed meanwhile, and its steps came first
    other = other.apply(other.tr.insertText('!', 6)); const theirs = sendable(other)!;
    me = me.apply(receive(me, theirs.steps, ['O'], 'M')!); expect(me.doc.textContent).toBe('ABHello!');
    const again = sendable(me)!; expect([again.version, again.steps.length]).toEqual([1, 2]);
    me = me.apply(receive(me, again.steps, ['M', 'M'], 'M')!); expect(sendable(me)).toBeNull();
    me = me.apply(me.tr.step(book('three')));
    other = other.apply(receive(other, [...theirs.steps, ...again.steps], ['O', 'M', 'M'], 'O')!); expect(other.doc.textContent).toBe(me.doc.textContent);
    me = me.apply(receive(me, [], [], 'M')!);
    expect(keys(me)).toEqual(['three', 'text', 'two', 'text', 'one']);
  });
  it('one of several steps is taken first', () => {
    let me = start();
    for (const k of ['a', 'b']) { me = me.apply(me.tr.step(book(k))); me = me.apply(me.tr.insertText(k, 1)); }
    me = me.apply(receive(me, sendable(me)!.steps.slice(0, 1), ['M'], 'M')!); expect(sendable(me)!.steps).toHaveLength(1); expect(sendable(me)!.version).toBe(1);
    let other = start(); other = other.apply(other.tr.insertText('!', 6)); other = other.apply(other.tr.insertText('?', 7));   // placed as if they knew the first one
    me = me.apply(receive(me, sendable(other)!.steps, ['O', 'O'], 'M')!); expect(me.doc.textContent).toBe('baHell!?o');
    expect(keys(me)).toEqual(['text', 'b', 'text', 'a']);
  });
});
