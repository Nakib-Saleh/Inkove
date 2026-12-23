// Tape, links, bookmarks and moving pages: the parts without a screen.
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { boxesOf, database, pagesOf, save, saved, strokesOf } from '../src/data/db';
import { create, getItem, loadLibrary } from '../src/data/library';
import { Notebook } from '../src/data/notebook';
import { copyPages, movePages } from '../src/data/send-pages';
import { allStickers, dropSticker, keepSticker, putSticker } from '../src/data/stickers';
import type { StrokeRec } from '../src/data/types';
import { webAddress } from '../src/ink/address';
import { Ink } from '../src/ink/ink';
import { linkAt, linksOf } from '../src/ink/links';
import { allCovered, flipTape, freshTape, isPeeled, overTape, showAll, tapeAt } from '../src/ink/tape';
import { nothing } from '../src/sync/store';

const stroke = (id: string, pts: number[], more: Partial<StrokeRec> = {}): StrokeRec => ({ id, page: 'p', order: 1, pen: 'ball', color: '#000000', size: 2, pts: Float32Array.from(pts), ...more });
const notebook = async () => { const item = create('notebook', null); await saved(); return Notebook.open(item.id); };
const written = async (n: Notebook, page: string, id: string, more: Partial<StrokeRec> = {}) => { await n.load(page); const i = new Ink(stroke(id, [10, 10, 2, 50, 10, 2], { page, order: n.nextOrder(), ...more })); n.change([], [i]); await saved(); return i; };

describe('tape', () => {
  it('is where its strip is, also when it is slanted', () => {
    const level = stroke('a', [100, 100, 20, 200, 100, 20], { pen: 'tape' }), slanted = stroke('b', [0, 0, 20, 100, 100, 20], { pen: 'tape' });
    expect(overTape(level, 150, 108)).toBe(true); expect(overTape(level, 150, 115)).toBe(false); expect(overTape(level, 210, 100)).toBe(false);
    expect(overTape(slanted, 50, 52)).toBe(true); expect(overTape(slanted, 80, 40)).toBe(false);
    expect(tapeAt([new Ink(level), new Ink(stroke('c', [100, 100, 20, 200, 100, 20]))], 150, 100)?.rec.id).toBe('a');
  });
  it('peels one by one or all at once, separately for each notebook', () => {
    // Two notebooks and a typed page, all of them open at the same time.
    const a = { id: 'a', page: 'p1' }, b = { id: 'b', page: 'p2' }, fresh = { id: 'new', page: 'p1' }, other = { id: 'c', page: 'q' }, typed = stroke('d', [0, 0, 20, 9, 0, 20], { pen: 'tape', page: '' }), one = { pages: ['p1', 'p2'] };
    flipTape(a); expect([a, b, other, typed].map(isPeeled)).toEqual([true, false, false, false]);
    showAll(true, one); expect([a, b, other, typed].map(isPeeled)).toEqual([true, true, false, false]);
    flipTape(b); expect(isPeeled(b)).toBe(false);
    freshTape(fresh); expect(isPeeled(fresh)).toBe(false);
    allCovered(() => expect(isPeeled(a)).toBe(false)); expect(isPeeled(a)).toBe(true);
    flipTape(other); showAll(true, { strips: [typed] }); expect([a, b, other, typed].map(isPeeled)).toEqual([true, false, true, true]);
    showAll(false, one); expect([a, b, fresh, other, typed].map(isPeeled)).toEqual([false, false, false, true, true]);
    showAll(false, { strips: [typed] }); showAll(false, { pages: ['q'] }); expect([other, typed].map(isPeeled)).toEqual([false, false]);
  });
});

describe('links', () => {
  it('makes one link of strokes close together, and two of strokes far apart', () => {
    const list = [new Ink(stroke('a', [10, 10, 2, 30, 10, 2], { link: 'x' })), new Ink(stroke('b', [70, 10, 2, 90, 10, 2], { link: 'x' })), new Ink(stroke('c', [45, 10, 2, 55, 10, 2], { link: 'x' })), new Ink(stroke('d', [10, 400, 2, 30, 400, 2], { link: 'x' })), new Ink(stroke('e', [10, 14, 2, 30, 14, 2], { link: 'y' })), new Ink(stroke('f', [0, 0, 2, 900, 900, 2]))];
    const links = linksOf(list, i => i);
    expect(links.map(l => l.link).sort()).toEqual(['x', 'x', 'y']);
    expect(linkAt(links, 60, 10)).toBe('x'); expect(linkAt(links, 20, 400)).toBe('x'); expect(linkAt(links, 300, 200)).toBeUndefined();
    expect(linksOf(list, i => i)).toBe(links);
  });
  it('only takes websites and email addresses', () => {
    expect(webAddress('example.com')).toBe('https://example.com/'); expect(webAddress(' https://a.org/b?c=1#d ')).toBe('https://a.org/b?c=1#d');
    expect(webAddress('me@example.com')).toBe('mailto:me@example.com'); expect(webAddress('http://localhost:80/x')).toBe('http://localhost/x');
    for (const bad of ['javascript:alert(1)', 'data:text/html,x', 'file:///c:/x', 'physics', '', 'two words.com', 'JAVASCRIPT:alert(1)//a.com', 'https://', 'mailto:', 'blob:https://a.com/x', 'vbscript:x']) expect(webAddress(bad), bad).toBeNull();
  });
});

describe('pages', () => {
  beforeEach(loadLibrary);
  it('bookmarks a page, renames the bookmark and takes it away, with undo', async () => {
    const n = await notebook(), id = n.pages[0].id, stored = async () => { await saved(); return (await pagesOf(n.id))[0]; };
    n.setMark(id, 'Waves'); expect((await stored()).mark).toBe('Waves');
    n.setMark(id, 'Sound'); n.setMark(id, undefined); expect('mark' in await stored()).toBe(false);
    n.undo(); expect((await stored()).mark).toBe('Sound'); n.undo(); expect((await stored()).mark).toBe('Waves');
    n.undo(); expect('mark' in await stored()).toBe(false); n.redo(); expect((await stored()).mark).toBe('Waves');
    expect('mark' in (await n.duplicatePage(id))!).toBe(false);
  });
  it('moves pages with their ink and text, and back again', async () => {
    const a = await notebook(), b = await notebook(), first = a.pages[0].id, second = a.addPage().id, own = b.pages[0].id;
    await written(a, second, 's1'); await save(['boxes'], tx => { void tx.objectStore('boxes').put({ id: 'b1', page: second, order: 1, x: 0, y: 0, w: 100, h: 20, doc: { type: 'doc' }, text: 'hello' }); });
    const made = await movePages(a, [second], { id: b.id }); await saved();
    expect(made?.page).toBe(second);
    expect(a.pages.map(p => p.id)).toEqual([first]); expect((await pagesOf(b.id)).map(p => p.id)).toEqual([own, second]);
    expect((await strokesOf(second)).map(s => s.id)).toEqual(['s1']); expect((await boxesOf(second)).map(x => x.text)).toEqual(['hello']);
    // The other device has the same notebook open
    const other = await Notebook.read(a.id); other.pages = [...a.pages, { ...a.pages[0], id: second }];
    other.remote({ ...nothing(), pages: await pagesOf(b.id) }); expect(other.pages.map(p => p.id)).toEqual([first]);
    a.undo(); await saved();
    expect((await pagesOf(a.id)).map(p => p.id)).toEqual([first, second]); expect((await pagesOf(b.id)).map(p => p.id)).toEqual([own]);
    expect((await a.load(second)).map(i => i.rec.id)).toEqual(['s1']);
  });
  it('leaves an empty page when all pages are moved to a new notebook', async () => {
    const a = await notebook(), only = a.pages[0].id;
    await written(a, only, 's2');
    const made = (await movePages(a, [only], { title: 'Exam' }))!; await saved();
    expect(getItem(made.item.id)?.title).toBe('Exam'); expect((await pagesOf(made.item.id)).map(p => p.id)).toEqual([only]);
    expect(a.pages).toHaveLength(1); expect((await pagesOf(a.id)).map(p => p.id)).toEqual([a.pages[0].id]); expect(await a.load(a.pages[0].id)).toEqual([]);
    a.undo(); await saved(); expect((await pagesOf(a.id)).map(p => p.id)).toEqual([only]);
  });
  it('copies pages, with links between them leading to the copies', async () => {
    const a = await notebook(), first = a.pages[0].id, second = a.addPage().id;
    await written(a, first, 's3', { link: `#/notebook/${a.id}/${second}` }); await written(a, second, 's4', { link: 'https://a.org/' });
    const made = (await copyPages(a, [first, second], { title: 'Copy' }))!; await saved();
    const pages = await pagesOf(made.item.id);
    expect(pages).toHaveLength(2); expect(pages[0].id).toBe(made.page); expect((await pagesOf(a.id)).map(p => p.id)).toEqual([first, second]);
    expect((await strokesOf(pages[0].id))[0].link).toBe(`#/notebook/${made.item.id}/${pages[1].id}`); expect((await strokesOf(pages[1].id))[0].link).toBe('https://a.org/');
    expect((await strokesOf(first)).map(s => s.id)).toEqual(['s3']);
  });
  it('keeps stickers from the corner on, and they sync', async () => {
    const s = (await keepSticker([stroke('x', [100, 200, 2, 140, 260, 2])]))!;
    expect(s.w).toBeGreaterThan(40); expect(s.strokes[0].pts[0]).toBeLessThan(4); expect(s.strokes[0].id).not.toBe('x');
    expect((await allStickers()).map(x => x.id)).toEqual([s.id]);
    expect((await (await database()).get('meta', `k/${s.id}`))?.p).toBe(1);
    await dropSticker(s.id); expect(await allStickers()).toEqual([]); await putSticker(s); expect(await allStickers()).toHaveLength(1);
  });
});
