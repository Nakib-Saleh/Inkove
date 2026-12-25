import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { beforeEach, describe, expect, it } from 'vitest';
import { makeBackup, restoreBackup } from '../src/data/backup';
import { database, pagesOf, queued, save, saved, strokesOf } from '../src/data/db';
import { allItems, canMove, childrenOf, create, destroy, duplicate, getItem, inTrash, loadLibrary, move, rename, restore, trash, update } from '../src/data/library';
import { Notebook } from '../src/data/notebook';
import { newId } from '../src/data/types';
import { readDoc, saveDoc, type Version } from '../src/data/docs';
import { Ink } from '../src/ink/ink';

const ink = (page: string, order = 1, x = 10) => new Ink({ id: newId(), page, order, pen: 'ball', color: '#1f1f1f', size: 1.3, pts: Float32Array.from([x, 10, 1.25, x + 30, 14.5, 1.5]) });
const ids = (list: { id: string }[]) => list.map(i => i.id);
async function clear() {
  await saved();
  const db = await database();
  for (const s of ['items', 'pages', 'strokes'] as const) await db.clear(s);
  await loadLibrary();
}
async function notebook() { const item = create('notebook', null); await saved(); return Notebook.open(item.id); }
const stored = async (n: Notebook) => (await Promise.all((await pagesOf(n.id)).map(p => strokesOf(p.id)))).map(l => l.map(s => s.id));
beforeEach(clear);

describe('library', () => {
  it('keeps folders and notebooks after a restart, folders first', async () => {
    const n = create('notebook', null), f = create('folder', null), inner = create('notebook', f.id);
    rename(inner.id, '  পদার্থবিজ্ঞান  ');
    await saved(); await loadLibrary();
    expect(ids(childrenOf(allItems(), null))).toEqual([f.id, n.id]);
    expect(getItem(inner.id)).toMatchObject({ title: 'পদার্থবিজ্ঞান', parent: f.id });
    expect(await pagesOf(n.id)).toHaveLength(1);
  });
  it('never lets a folder move into itself or its own contents', () => {
    const a = create('folder', null), b = create('folder', a.id), n = create('notebook', null);
    expect(canMove(a.id, b.id)).toBe(false); expect(canMove(a.id, a.id)).toBe(false); expect(canMove(a.id, n.id)).toBe(false);
    move(a.id, b.id); expect(getItem(a.id)!.parent).toBeNull();
    move(b.id, null); expect(getItem(b.id)!.parent).toBeNull();
  });
  it('restores from the trash, to the top when its folder is still there', () => {
    const f = create('folder', null), n = create('notebook', f.id);
    trash(f.id); expect(inTrash(getItem(n.id)!)).toBe(true);
    trash(n.id); restore(n.id);
    expect(getItem(n.id)).toMatchObject({ trashed: null, parent: null });
    restore(f.id); expect(inTrash(getItem(f.id)!)).toBe(false);
  });
  it('deletes forever only what was chosen', async () => {
    const f = create('folder', null), inside = create('notebook', f.id), other = await notebook();
    await saved();
    const a = await Notebook.open(inside.id);
    await a.load(a.pages[0].id); await other.load(other.pages[0].id);
    a.change([], [ink(a.pages[0].id)]); other.change([], [ink(other.pages[0].id)]);
    await saved(); await destroy([f.id]);
    const db = await database();
    expect([await db.count('items'), await db.count('pages'), await db.count('strokes')]).toEqual([1, 1, 1]);
    expect(allItems()).toHaveLength(1);
  });
  it('makes separate copies when duplicating', async () => {
    const n = await notebook(), page = n.pages[0].id;
    await n.load(page); n.change([], [ink(page), ink(page, 2)]); await saved();
    await duplicate(n.id);
    const copy = allItems().find(i => i.id !== n.id)!, pages = await pagesOf(copy.id);
    expect(await strokesOf(pages[0].id)).toHaveLength(2);
    await destroy([copy.id]);
    expect(await strokesOf(page)).toHaveLength(2);
  });
});

describe('storage', () => {
  it('opens the storage again when the connection was lost, for reading and for saving', async () => {
    const n = create('notebook', null);
    await saved();
    (await database()).close();   // what Safari does to an app that was in the background a while
    expect(await pagesOf(n.id)).toHaveLength(1);
    (await database()).close();
    rename(n.id, 'Physics'); await saved(); await loadLibrary();
    expect(getItem(n.id)?.title).toBe('Physics');
  });
  it('reads what was saved before, without waiting for a long save of something else', async () => {
    const n = create('notebook', null);
    let release = () => {};
    const held = new Promise<void>(r => { release = r; });
    // A long save of strokes, the way a big batch from another device is
    const long = save(['strokes'], tx => { const s = tx.objectStore('strokes'); let go = true; void held.then(() => { go = false; }); const spin = () => { if (go) void s.count().then(spin); }; spin(); });
    rename(n.id, 'Chemistry');
    let read = false;
    await Promise.race([queued().then(() => { read = true; }), new Promise(r => setTimeout(r, 1000))]);
    expect(read).toBe(true);
    release(); await long; await saved(); await loadLibrary();
    expect(getItem(n.id)?.title).toBe('Chemistry');
  });
  it('saves a page that opened before its stamp was read, and keeps what was saved elsewhere meanwhile', async () => {
    const p = create('page', null);
    const v = (text: string): Version => ({ doc: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] }, jots: [] });
    const said = async () => JSON.stringify(await readDoc(p.id)).match(/"text":"\w+"/g)?.join(' ');
    const both = (_: Version, mine: Version, theirs: Version): Version => ({ doc: { type: 'doc', content: [...mine.doc.content!, ...theirs.doc.content!] }, jots: [] });
    await saveDoc(p.id, v('one').doc);
    const opened = v('one');
    // Not saved anywhere else since it opened: written as it is
    expect((await saveDoc(p.id, v('two').doc, [], () => ({ w: null, was: opened, base: opened, merge: both })))?.found).toBeNull();
    expect(await said()).toBe('"text":"two"');
    // Saved elsewhere since: what was saved there stays
    expect((await saveDoc(p.id, v('three').doc, [], () => ({ w: null, was: opened, base: opened, merge: both })))?.found).toBeTruthy();
    expect(await said()).toBe('"text":"three" "text":"two"');
  });
  it('saves a page twice in a row without taking the first save for a change from elsewhere', async () => {
    const p = create('page', null);
    const v = (text: string): Version => ({ doc: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] }, jots: [] });
    const both = (_: Version, mine: Version, theirs: Version): Version => ({ doc: { type: 'doc', content: [...mine.doc.content!, ...theirs.doc.content!] }, jots: [] });
    let known = v('one'), knownW = '';
    const check = () => ({ w: knownW, base: known, merge: both });
    // The second is asked for while the first is still being written, as the editor does when saving is slow
    const first = saveDoc(p.id, v('two').doc, [], check).then(r => { known = r!; knownW = r!.w; return r; });
    const second = await saveDoc(p.id, v('three').doc, [], check);
    expect((await first)?.found).toBeNull();
    expect(second?.found).toBeNull();
    expect(JSON.stringify(await readDoc(p.id)).match(/"text":"\w+"/g)?.join(' ')).toBe('"text":"three"');
  });
});

describe('notebook', () => {
  it('saves each stroke, and undo and redo match what is stored', async () => {
    const n = await notebook(), page = n.pages[0].id;
    await n.load(page);
    const a = ink(page, 1), b = ink(page, 2), half = ink(page, 1);
    n.change([], [a]); n.change([], [b]); n.change([a], [half]);
    await saved(); expect((await stored(n))[0].sort()).toEqual([b, half].map(i => i.rec.id).sort());
    expect(n.ink(page)!.map(i => i.rec.id)).toEqual([half, b].map(i => i.rec.id));
    n.undo(); await saved(); expect((await stored(n))[0]).toEqual([a.rec.id, b.rec.id]);
    n.undo(); n.undo(); await saved(); expect((await stored(n))[0]).toEqual([]);
    expect(n.canUndo).toBe(false);
    n.redo(); n.redo(); n.redo(); await saved();
    expect((await stored(n))[0]).toEqual([half.rec.id, b.rec.id]);
    const again = await Notebook.read(n.id), read = (await again.load(page))[0].rec;
    expect(read.pts).toEqual(half.rec.pts);
  });
  it('applies an undo to a page that is no longer in memory, or still loading', async () => {
    const n = await notebook(), page = n.pages[0].id, a = ink(page);
    await n.load(page); n.change([], [a]); await saved();
    n.keepOnly(new Set()); n.undo(); await saved();
    expect(await n.load(page)).toHaveLength(0);
    n.keepOnly(new Set());
    const wait = n.load(page); n.redo(); await wait; await saved();
    expect(ids(n.ink(page)!.map(i => i.rec))).toEqual([a.rec.id]);
    expect(await stored(n)).toEqual([[a.rec.id]]);
  });
  it('undoes and redoes on the screen too after a page has left the memory and come back', async () => {
    const n = await notebook(), page = n.pages[0].id, a = ink(page, 1), half = ink(page, 1);
    const away = async () => { await saved(); n.keepOnly(new Set()); await n.load(page); }, shown = () => ids(n.ink(page)!.map(i => i.rec));
    await n.load(page); n.change([], [a]); n.change([a], [half]);
    await away(); n.undo(); expect(shown()).toEqual([a.rec.id]);
    await away(); n.undo(); expect(shown()).toEqual([]);
    await away(); n.redo(); expect(shown()).toEqual([a.rec.id]);
    await away(); n.redo(); expect(shown()).toEqual([half.rec.id]);
    n.keepOnly(new Set()); const wait = n.load(page); n.undo(); await wait; await saved();   // and while it is being read
    expect(shown()).toEqual([a.rec.id]);
    expect(await stored(n)).toEqual([[a.rec.id]]);
  });
  it('adds, moves, copies and deletes pages, with undo', async () => {
    const n = await notebook(), first = n.pages[0].id;
    await n.load(first); n.change([], [ink(first)]);
    const second = n.addPage().id, third = n.addPage().id, between = n.addPage(0).id;
    expect(ids(n.pages)).toEqual([first, between, second, third]);
    n.movePage(third, 0); expect(ids(n.pages)).toEqual([third, first, between, second]);
    n.movePage(third, 2); expect(ids(n.pages)).toEqual([first, between, third, second]);
    n.undo(); n.undo(); expect(ids(n.pages)).toEqual([first, between, second, third]);
    const copy = (await n.duplicatePage(first))!;
    expect(ids(n.pages)).toEqual([first, copy.id, between, second, third]);
    await n.deletePage(first); await saved();
    expect(await strokesOf(first)).toHaveLength(0); expect(await strokesOf(copy.id)).toHaveLength(1);
    n.undo(); await saved();
    expect(await strokesOf(first)).toHaveLength(1);
    expect(ids(await pagesOf(n.id))).toEqual([first, copy.id, between, second, third]);
  });
  it('always keeps one page to write on', async () => {
    const n = await notebook(), only = n.pages[0].id;
    await n.load(only); n.change([], [ink(only)]);
    n.setMark(only, 'Forces'); await n.deletePage(only);
    expect(n.pages[0].mark).toBeUndefined(); expect(n.pages).toHaveLength(1); expect(n.pages[0].id).not.toBe(only); expect(n.ink(n.pages[0].id)).toEqual([]);
    n.undo(); await saved();
    expect(ids(await pagesOf(n.id))).toEqual([only]); expect(await strokesOf(only)).toHaveLength(1);
  });
  it('changes paper and undoes it', async () => {
    const n = await notebook(), old = n.pages[0].paper;
    n.setPaper([n.pages[0].id], { pattern: 'grid', color: 'cream' }); await saved();
    expect((await pagesOf(n.id))[0].paper).toEqual({ pattern: 'grid', color: 'cream' });
    expect(n.addPage().paper.pattern).toBe('grid');
    n.undo(); n.undo(); expect(n.pages[0].paper).toEqual(old);
  });
});

describe('backup', () => {
  async function sample() {
    const f = create('folder', null), item = create('notebook', f.id);
    rename(f.id, 'Term 1'); rename(item.id, 'Maths'); await saved();
    const n = await Notebook.open(item.id), page = n.pages[0].id;
    await n.load(page); n.change([], [ink(page), ink(page, 2, 60)]); n.addPage(); await saved();
    return { f, n, page };
  }
  it('brings everything back on an empty device', async () => {
    const { f, n, page } = await sample(), before = await strokesOf(page), file = await makeBackup();
    await clear(); expect(allItems()).toHaveLength(0);
    expect(await restoreBackup(file)).toEqual({ added: 2, copies: 0, same: 0 });
    expect(getItem(n.id)).toMatchObject({ title: 'Maths', parent: f.id });
    expect(await pagesOf(n.id)).toHaveLength(2);
    expect(await strokesOf(page)).toEqual(before);
  });
  it('changes nothing when the notes are the same', async () => {
    await sample(); const file = await makeBackup();
    expect(await restoreBackup(file)).toEqual({ added: 0, copies: 0, same: 1 });
    expect(allItems()).toHaveLength(2);
  });
  it('keeps both versions when a notebook has changed since', async () => {
    const { n, page } = await sample(), file = await makeBackup();
    n.change([...n.ink(page)!], [ink(page, 9)]); update(n.id, { title: 'Maths 2' }); await saved();
    expect(await restoreBackup(file)).toEqual({ added: 0, copies: 1, same: 0 });
    const copy = allItems().find(i => i.title === 'Maths (from backup)')!;
    expect(await strokesOf(page)).toHaveLength(1);
    expect(await strokesOf((await pagesOf(copy.id))[0].id)).toHaveLength(2);
  });
  it('leaves a page where it is now when its old notebook was deleted', async () => {
    const { n, page } = await sample(), before = await strokesOf(page), file = await makeBackup(), other = await notebook();
    expect(await n.giveAway([page], other.id)).toBe(true); await saved();
    const now = (await pagesOf(other.id)).find(p => p.id === page)!, m = await Notebook.open(other.id), more = ink(page, 9);
    await m.load(page); m.change([], [more]); m.change([(await m.load(page))[0]], []); await saved();
    await destroy([n.id]);
    expect(await restoreBackup(file)).toMatchObject({ added: 1 });
    expect((await pagesOf(other.id)).find(p => p.id === page)).toEqual(now);
    expect(ids(await strokesOf(page))).toEqual([before[1].id, more.rec.id]);
    const back = await pagesOf(n.id);
    expect(back).toHaveLength(2); expect(back[0].id).not.toBe(page);
    expect((await strokesOf(back[0].id)).map(s => s.pts)).toEqual(before.map(s => s.pts));
  });
  it('opens backups made before the app was renamed', async () => {
    await sample();
    const files = unzipSync(new Uint8Array(await (await makeBackup()).arrayBuffer())), head = JSON.parse(strFromU8(files['library.json']));
    files['library.json'] = strToU8(JSON.stringify({ ...head, format: 'interleaf-backup' }));
    await clear();
    expect(await restoreBackup(new Blob([zipSync(files) as Uint8Array<ArrayBuffer>]))).toEqual({ added: 2, copies: 0, same: 0 });
  });
  it('explains files it cannot use, and leaves the notes alone', async () => {
    await sample();
    await expect(restoreBackup(new Blob(['hello']))).rejects.toThrow('not an Inkove backup');
    const files = unzipSync(new Uint8Array(await (await makeBackup()).arrayBuffer())), head = JSON.parse(strFromU8(files['library.json']));
    files['library.json'] = strToU8(JSON.stringify({ ...head, version: 99 }));
    await expect(restoreBackup(new Blob([zipSync(files) as Uint8Array<ArrayBuffer>]))).rejects.toThrow('newer version');
    expect(allItems()).toHaveLength(2);
  });
});

describe('pictures placed like handwriting', () => {
  const picture = (page: string, src: string) => new Ink({ id: newId(), page, order: 5, pen: 'ball', color: '#000000', size: 0, src, pts: Float32Array.from([20, 30, 0, 220, 130, 0]) });
  async function withPicture() {
    const db = await database(), src = `pic-${newId()}`;
    await db.put('files', { id: src, name: 'Screenshot', data: new Uint8Array([1, 2, 3]).buffer, type: 'image/png' });
    const n = await notebook(), page = n.pages[0].id;
    await n.load(page); n.change([], [picture(page, src), ink(page)]); await saved();
    return { db, src, n, page };
  }
  it('backs up the pictures on notebook pages, and brings them back', async () => {
    const { db, src, page } = await withPicture(), before = await strokesOf(page);
    const backup = await makeBackup(), files = unzipSync(new Uint8Array(await backup.arrayBuffer()));
    expect(Object.keys(files)).toContain(`pictures/${src}`);
    expect(JSON.parse(strFromU8(files['library.json'])).version).toBe(6);
    await clear(); await db.clear('files');
    expect(await restoreBackup(backup)).toEqual({ added: 1, copies: 0, same: 0 });
    expect(await strokesOf(page)).toEqual(before);
    expect((await strokesOf(page)).find(s => s.src)?.src).toBe(src);
    expect(new Uint8Array((await db.get('files', src))!.data)).toEqual(new Uint8Array([1, 2, 3]));
  });
  it('keeps a picture while a notebook shows it, and lets it go after', async () => {
    const { db, src, n } = await withPicture(), other = create('notebook', null);
    await saved(); await destroy([other.id]); await saved();
    expect(await db.getKey('files', src)).toBe(src);
    await destroy([n.id]); await saved();
    expect(await db.getKey('files', src)).toBeUndefined();
  });
  it('counts pictures in blocks and in notes on a typed page as its pictures', async () => {
    const { recordFor } = await import('../src/data/docs');
    const s = (src: string) => ({ ...picture('', src).rec });
    const doc = { type: 'doc', content: [{ type: 'ink', attrs: { id: 'b', strokes: [s('one')], h: 140, small: false } }, { type: 'paragraph', content: [{ type: 'image', attrs: { src: 'file:two' } }] }] };
    expect(recordFor('p', doc, [{ id: 'j', pos: 1, to: 'line', side: true, strokes: [s('three')] }]).files.sort()).toEqual(['one', 'three', 'two']);
  });
});
