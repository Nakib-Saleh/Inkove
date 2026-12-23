import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { beforeEach, describe, expect, it } from 'vitest';
import { makeBackup, restoreBackup } from '../src/data/backup';
import { database, saved } from '../src/data/db';
import { readDoc, saveDoc, textOf } from '../src/data/docs';
import { allItems, canMove, childrenOf, create, destroy, duplicate, getItem, loadLibrary, rename } from '../src/data/library';
import type { DocJson } from '../src/data/types';
import { exportPage } from '../src/text/export';
import { importFiles } from '../src/text/import';

const file = (name: string, data: string | Uint8Array) => new File([data as BlobPart], name);
const md = (name: string, text: string) => file(name, text), names = (parent: string | null) => childrenOf(allItems(), parent).map(i => `${i.kind}:${i.title}`);
const png = new Uint8Array([137, 80, 78, 71, 1, 2, 3]);
const text = (s: string): DocJson => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: s }] }] });
beforeEach(async () => { await saved(); const db = await database(); for (const s of ['items', 'pages', 'strokes', 'docs', 'texts', 'files'] as const) await db.clear(s); await loadLibrary(); });

describe('import', () => {
  it('names a page after its first big heading, or else after the file', async () => {
    await importFiles([md('a.md', '# The *Real* name\n\ntext'), md('b.md', '## Small\n\n# Late'), md('c.md', '# With $x$\n\nq'), md('d.txt', 'plain'), md('e.md', '---\na: 1\n---\n\n# Top')], null);
    expect(names(null)).toEqual(['page:The Real name', 'page:b', 'page:c', 'page:d', 'page:Top']);
    expect((await readDoc(allItems().find(i => i.title === 'c')!.id))!.content![0].type).toBe('heading');
  });
  it('keeps folders, pages inside pages, pictures and links from a .zip', async () => {
    const id = 'a'.repeat(32), zip = zipSync({
      [`Biology ${id}.md`]: strToU8(`# Biology\n\n[Cells](Biology/Cells%20${id}.md)\n\n![](Biology/pic%201.png)`), [`Biology/Cells ${id}.md`]: strToU8('# Cells\n\nBack to [Biology](../Biology%20' + id + '.md).'),
      'Biology/pic 1.png': png, 'Physics/Week 1.md': strToU8('w'), '__MACOSX/x.md': strToU8('no'),
    });
    const made = await importFiles([file('export.zip', zip)], null);
    expect(made).toHaveLength(2); expect(names(null).sort()).toEqual(['folder:Physics', 'page:Biology']);
    const biology = allItems().find(i => i.title === 'Biology')!, cells = allItems().find(i => i.title === 'Cells')!, doc = (await readDoc(biology.id))!;
    expect(cells.parent).toBe(biology.id);
    expect(doc.content![0]).toEqual({ type: 'page', attrs: { id: cells.id } });
    expect(doc.content![1].content![0].attrs!.src).toMatch(/^file:/);
    expect(JSON.stringify(await readDoc(cells.id))).toContain(`#/page/${biology.id}`);
    expect(await (await database()).count('files')).toBe(1);
  });
  it('says so when there is nothing to use, and adds nothing', async () => {
    await expect(importFiles([file('x.zip', zipSync({ 'a.png': png }))], null)).rejects.toThrow('no .md files');
    await expect(importFiles([file('x.zip', new Uint8Array([1, 2]))], null)).rejects.toThrow('could not be opened');
    expect(allItems()).toEqual([]);
  });
  it('gives the same pages back after exporting, with pages and pictures inside', async () => {
    const [top] = await importFiles([md('Top.md', '# Top: a/b\n\nText $x$ ![p](p.png)\n\n[Inner](Inner.md)'), file('p.png', png)], null), inner = create('page', top.id);
    rename(inner.id, 'Inner (1)'); await saveDoc(inner.id, { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', marks: [{ type: 'link', attrs: { href: `#/page/${top.id}`, title: '' } }], text: 'up' }, { type: 'text', text: ' there' }] }] });
    const doc = (await readDoc(top.id))!; doc.content!.push({ type: 'page', attrs: { id: inner.id } }); await saveDoc(top.id, doc);
    const out = await exportPage(getItem(top.id)!), files = unzipSync(new Uint8Array(await out.file.arrayBuffer()));
    expect(out.name).toBe('Top- a-b.zip'); expect(Object.keys(files).sort()).toEqual(['Top- a-b.md', 'Top- a-b/Inner (1).md', 'images/p.png']);
    expect(strFromU8(files['Top- a-b/Inner (1).md'])).toContain('[up](../Top-%20a-b.md)');
    const [again] = await importFiles([file(out.name, new Uint8Array(await out.file.arrayBuffer()))], null), sub = childrenOf(allItems(), again.id)[0];
    expect(again.title).toBe('Top: a/b'); expect(sub.title).toBe('Inner (1)');
    expect(JSON.stringify(await readDoc(again.id)).replaceAll(sub.id, inner.id)).toBe(JSON.stringify(doc));
    expect(JSON.stringify(await readDoc(sub.id))).toContain(`#/page/${again.id}`);
  });
  it('exports a plain page as one .md file', async () => {
    const [p] = await importFiles([md('a.md', '# Name\n\nHi $5')], null), out = await exportPage(p);
    expect(out.name).toBe('Name.md'); expect(await out.file.text()).toBe('# Name\n\nHi $5\n');
  });
});

describe('pages in the library', () => {
  it('lets pages hold pages and notebooks, but not folders', () => {
    const p = create('page', null), q = create('page', p.id), n = create('notebook', null), f = create('folder', null);
    expect([canMove(q.id, p.id), canMove(p.id, q.id), canMove(n.id, p.id), canMove(f.id, p.id), canMove(p.id, f.id)]).toEqual([true, false, true, false, true]);
  });
  it('copies and deletes what is on a page, and keeps pictures that are still used', async () => {
    const [p] = await importFiles([md('a.md', 'some words ![](p.png)'), file('p.png', png)], null);
    await duplicate(p.id);
    const copy = allItems().find(i => i.id !== p.id)!, db = await database();
    expect(await textOf(copy.id)).toBe('some words');
    await destroy([p.id]); expect([await db.count('docs'), await db.count('files')]).toEqual([1, 1]);
    await destroy([copy.id]); expect([await db.count('docs'), await db.count('texts'), await db.count('files')]).toEqual([0, 0, 0]);
  });
  it('backs pages up, and keeps both versions when one has changed', async () => {
    const [p] = await importFiles([md('a.md', 'old ![](p.png)'), file('p.png', png)], null), backup = await makeBackup();
    expect(await restoreBackup(backup)).toEqual({ added: 0, copies: 0, same: 1 });
    await saveDoc(p.id, text('new')); expect(await restoreBackup(backup)).toEqual({ added: 0, copies: 1, same: 0 });
    expect(names(null)).toEqual(['page:a', 'page:a (from backup)']);
    await destroy(allItems().map(i => i.id)); expect(await restoreBackup(backup)).toEqual({ added: 1, copies: 0, same: 0 });
    expect(await textOf(p.id)).toBe('old'); expect(await (await database()).count('files')).toBe(1);
  });
});
