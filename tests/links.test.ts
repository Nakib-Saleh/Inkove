import { strFromU8, unzipSync } from 'fflate';
import { EditorState } from 'prosemirror-state';
import { beforeEach, describe, expect, it } from 'vitest';
import { linkedFrom, linesTo } from '../src/data/backlinks';
import { makeBackup, restoreBackup } from '../src/data/backup';
import { copyItem } from '../src/data/copy';
import { database, saved } from '../src/data/db';
import { readDoc, saveDoc } from '../src/data/docs';
import { addRow, makeBase } from '../src/base/data';
import { allItems, childrenOf, create, duplicate, getItem, inTemplate, loadLibrary, rename, rowsIn, trash, update } from '../src/data/library';
import { linksOf, relink, runsIn, targetOf } from '../src/data/links';
import type { DocJson, StrokeRec } from '../src/data/types';
import { apply } from '../src/sync/store';
import { exportPage } from '../src/text/export';
import { importFiles } from '../src/text/import';
import { byName, enliven, linkable, linkPlugin } from '../src/text/links';
import { BUILT_IN } from '../src/text/built-in';
import { parseMarkdown } from '../src/text/markdown';
import { schema } from '../src/text/schema';

const t = (text: string, href?: string, title = ''): DocJson => ({ type: 'text', ...(href && { marks: [{ type: 'link', attrs: { href, title } }] }), text });
const p = (...content: DocJson[]): DocJson => ({ type: 'paragraph', ...(content.length && { content }) }), doc = (...content: DocJson[]): DocJson => ({ type: 'doc', content });
/** A page with a name and a text. */
async function page(title: string, d: DocJson = doc(p()), parent: string | null = null) { const i = create('page', parent); rename(i.id, title); await saveDoc(i.id, d); return i.id; }
const to = (id: string, title: string) => t(title, `#/page/${id}`, title);
const md = (name: string, text: string) => new File([text], name), at = (title: string) => allItems().find(i => i.title === title)!;
beforeEach(async () => { await saved(); const db = await database(); for (const s of ['items', 'pages', 'strokes', 'docs', 'texts', 'files', 'boxes'] as const) await db.clear(s); await loadLibrary(); });

describe('links in the text', () => {
  it('reads addresses inside Inkove, and no others', () => {
    expect(targetOf('#/page/a-1')).toEqual({ at: 'page', id: 'a-1' });
    expect(targetOf('#/notebook/n/p')).toEqual({ at: 'notebook', id: 'n', page: 'p' });
    expect([targetOf('#/base/b')?.at, targetOf('#heading'), targetOf('https://a.com/#/page/x'), targetOf('#/trash'), targetOf(undefined)]).toEqual(['base', null, null, null, null]);
  });
  it('knows a link that shows a name from one with words of its own', () => {
    const runs = runsIn([t('See '), to('a', 'Week 1'), t(' and '), t('this', '#/page/b'), t('Week 1Week 1', '#/page/c', 'Week 1'), t('Week', '#/page/d', 'Week 1')]);
    expect(runs.map(r => [r.target.id, r.times])).toEqual([['a', 1], ['b', 0], ['c', 2], ['d', 0]]);
  });
  it('lists what a page links to and shows', () => {
    expect(linksOf(doc(p(to('a', 'A'), t('x', '#/notebook/n/q')), { type: 'page', attrs: { id: 'c' } }, { type: 'bullet_list', content: [{ type: 'list_item', attrs: { checked: null }, content: [p(to('a', 'A'))] }] }))).toEqual(['a', 'n', 'q', 'c']);
  });
  it('makes words that are a name follow it, also when they were pasted without one', async () => {
    const a = await page('Limits');
    expect(enliven(doc(p(t('Limits', `#/page/${a}`), t(' or '), t('these', `#/page/${a}`)))).content![0].content!.map(c => c.marks?.[0].attrs!.title)).toEqual(['Limits', undefined, '']);
  });
  it('offers everything but folders, templates and what is in the trash', async () => {
    const a = await page('A'), b = await page('B'), c = await page('C'); create('folder', null); create('notebook', null);
    await page('inside', doc(p()), c); trash(b); update(c, { template: true });
    expect(linkable().map(i => i.kind === 'notebook' ? 'n' : i.title).sort()).toEqual(['A', 'n']);
    expect([byName(' a ')?.id, byName('b'), byName('C')]).toEqual([a, undefined, undefined]);
  });
});

describe('linked from', () => {
  it('finds the pages that link to one, with the line, and follows changes', async () => {
    const lecture = await page('Lecture 1'), other = await page('Other');
    const sum = await page('Summary', doc(p(t('First')), p(t('Read '), to(lecture, 'Lecture 1'), t(' before the exam.'))));
    expect(await linkedFrom(lecture)).toEqual([sum]); expect(await linkedFrom(other)).toEqual([]);
    rename(lecture, 'Limits');
    expect(await linesTo(sum, lecture)).toEqual([{ before: 'Read ', name: 'Limits', after: ' before the exam.' }]);
    await saveDoc(sum, doc(p(to(other, 'Other'))));
    expect([await linkedFrom(lecture), await linkedFrom(other)]).toEqual([[], [sum]]);
  });
  it('leaves out the page that only has it inside', async () => {
    const top = await page('Top'), inner = await page('Inner', doc(p()), top), far = await page('Far');
    await saveDoc(top, doc({ type: 'page', attrs: { id: inner } }, { type: 'page', attrs: { id: far } }));
    expect(await linesTo(top, inner)).toEqual([]); expect(await linesTo(top, far)).toHaveLength(1);
  });
  it('notes links in changes from another device', async () => {
    const a = await page('A'), b = await page('B');
    await apply([{ k: `d/${b}`, c: '9999999999999-0-zz', n: { zz: 9 }, v: { doc: doc(p(to(a, 'A'))), jots: [] } }]);
    expect((await (await database()).get('texts', b))!.links).toEqual([a]);
  });
});

describe('copies', () => {
  it('copies the pages inside, with links between them going to the copies', async () => {
    const far = await page('Far'), top = await page('Top'), a = await page('A', doc(p()), top), gone = await page('Gone', doc(p()), top);
    await saveDoc(a, doc(p(to(top, 'Top'), t(' '), to(far, 'Far'))));
    await saveDoc(top, doc(p(to(a, 'A')), { type: 'page', attrs: { id: a } }));
    trash(gone); await saved(); await duplicate(top);
    const copy = at('Top (copy)'), [a2, ...more] = childrenOf(allItems(), copy.id);
    expect(more).toEqual([]); expect(a2.title).toBe('A');
    expect(linksOf((await readDoc(copy.id))!)).toEqual([a2.id]); expect(linksOf((await readDoc(a2.id))!)).toEqual([copy.id, far]);
    expect((await (await database()).get('texts', a2.id))!.links).toEqual([copy.id, far]);
    expect(linksOf((await readDoc(a))!)).toEqual([top, far]);
  });
  it('does the same for notes from a backup that changed here since', async () => {
    const top = await page('Top'), a = await page('A', doc(p(t('old '), to(top, 'Top'))), top), book = create('notebook', null); rename(book.id, 'Book');
    const db = await database(), sheet = (await db.getAll('pages'))[0].id;
    await db.put('strokes', { id: 's', page: sheet, order: 1, pen: 'ball', color: '#000000', size: 1, pts: Float32Array.from([0, 0, 1]), link: `#/page/${top}` } as StrokeRec);
    await saveDoc(top, doc(p(t('old '), to(a, 'A'), t('sheet', `#/notebook/${book.id}/${sheet}`)))); await saved();
    const backup = await makeBackup();
    await saveDoc(top, doc(p(t('new')))); await saveDoc(a, doc(p(t('new')))); await db.delete('strokes', 's');
    expect(await restoreBackup(backup)).toEqual({ added: 0, copies: 3, same: 0 });
    const [top2, a2, book2] = ['Top', 'A', 'Book'].map(x => at(`${x} (from backup)`));
    const sheet2 = (await db.getAllFromIndex('pages', 'notebook', book2.id))[0].id;
    expect(a2.parent).toBe(top2.id); expect(linksOf((await readDoc(a2.id))!)).toEqual([top2.id]);
    expect(linksOf((await readDoc(top2.id))!)).toEqual([a2.id, book2.id, sheet2]);
    expect((await db.getAll('strokes'))[0].link).toBe(`#/page/${top2.id}`);
  });
  it('gives a copied page a database of its own, and links to its rows', async () => {
    const top = await page('Plan'), base = makeBase(top, 'Tasks'), row = addRow(base.id, { title: 'Essay', 'p:x': 'late' }), old = addRow(base.id, { title: 'Old' });
    trash(old.id); await saveDoc(row.id, doc(p(to(top, 'Plan')))); await saveDoc(top, doc({ type: 'page', attrs: { id: base.id } }, p(to(row.id, 'Essay')))); await saved(); await duplicate(top);
    const copy = at('Plan (copy)'), base2 = childrenOf(allItems(), copy.id)[0], [row2, ...more] = rowsIn(base2.id);
    expect([base2.kind, base2.title, row2.title, row2['p:x'], more.length]).toEqual(['base', 'Tasks', 'Essay', 'late', 0]);
    expect(linksOf((await readDoc(copy.id))!)).toEqual([base2.id, row2.id]); expect(linksOf((await readDoc(row2.id))!)).toEqual([copy.id]);
    await duplicate(row.id); expect(at('Essay (copy)').parent).toBe(base.id); expect(rowsIn(base2.id)).toHaveLength(1);
  });
  it('links the copies from a backup to each other, also when a database is among them', async () => {
    const base = makeBase(null, 'Tasks'), row = addRow(base.id, { title: 'Essay' }), top = await page('Top', doc(p(to(row.id, 'Essay'), t(' '), t('Tasks', `#/base/${base.id}`, 'Tasks'))));
    await saveDoc(row.id, doc(p(to(top, 'Top')))); await saved(); const backup = await makeBackup();
    rename(row.id, 'Changed'); await saveDoc(top, doc(p(t('new')))); await saved();
    expect(await restoreBackup(backup)).toEqual({ added: 0, copies: 2, same: 0 });
    const top2 = at('Top (from backup)'), base2 = at('Tasks (from backup)'), [row2] = rowsIn(base2.id);
    expect(linksOf((await readDoc(top2.id))!)).toEqual([row2.id, base2.id]); expect(linksOf((await readDoc(row2.id))!)).toEqual([top2.id]);
  });
  it('changes only the links to what was copied', () => {
    const d = doc(p(to('a', 'A'), t('w', 'https://a.com'), to('b', 'B')));
    expect(linksOf(relink(d, new Map([['a', 'z']])))).toEqual(['z', 'b']); expect(linksOf(d)).toEqual(['a', 'b']);
  });
});

describe('templates', () => {
  it('waits outside the library, and starting from it makes an ordinary page', async () => {
    const top = await page('Lecture', doc(p(t('Main ideas')))); await page('Exercises', doc(p()), top); await saved();
    const made = (await copyItem(top, { parent: null, template: true }))!;
    expect(childrenOf(allItems(), null).map(i => i.id)).toEqual([top]); expect(childrenOf(allItems(), made.id)).toHaveLength(1);
    expect(inTemplate(childrenOf(allItems(), made.id)[0])).toBe(true); expect(linkable()).toHaveLength(2);
    const used = (await copyItem(made.id, { title: 'Lecture 5', parent: null, template: undefined }))!;
    expect('template' in getItem(used.id)!).toBe(false); expect(childrenOf(allItems(), used.id).map(i => i.title)).toEqual(['Exercises']);
    await saveDoc(made.id, doc(p(t('Changed')))); expect(JSON.stringify(await readDoc(used.id))).toContain('Main ideas');
  });
  it('comes with templates that Inkove can read in full', () => {
    for (const b of BUILT_IN) for (const day of [new Date(2026, 11, 23), new Date(2027, 0, 1)]) {
      const d = parseMarkdown(b.text(day)); d.check();
      let raw = 0; d.descendants(n => { if (n.type === schema.nodes.raw || n.marks.some(m => m.type === schema.marks.html)) raw++; });
      expect([b.id, raw, b.title(day).length > 3]).toEqual([b.id, 0, true]);
    }
  });
});

describe('Markdown files', () => {
  it('writes links as links to the files, and brings them back', async () => {
    const out = await page('Elsewhere'), top = await page('Summary'), a = await page('Old', doc(p(to(top, 'Summary'))), top);
    await saveDoc(top, doc(p(t('See '), to(a, 'Old'), t(', '), t('the first', `#/page/${a}`), t(', '), to(out, 'Elsewhere'))));
    rename(a, 'Lecture (1)'); rename(out, 'Away'); await saved();
    const made = await exportPage(getItem(top)!), files = unzipSync(new Uint8Array(await made.file.arrayBuffer()));
    expect(strFromU8(files['Summary.md'])).toBe(`# Summary\n\nSee [Lecture (1)](Summary/Lecture%20\\(1\\).md), [the first](Summary/Lecture%20\\(1\\).md), [Away](#/page/${out} "Away")\n`);
    const [again] = await importFiles([new File([await made.file.arrayBuffer()], made.name)], null), inner = childrenOf(allItems(), again.id)[0];
    expect(await readDoc(again.id)).toEqual(doc(p(t('See '), to(inner.id, 'Lecture (1)'), t(', '), t('the first', `#/page/${inner.id}`), t(', '), to(out, 'Away'))));
    expect(await readDoc(inner.id)).toEqual(doc(p(to(again.id, 'Summary'))));
  });
  it('makes links of [[Name]] when there is a page with that name', async () => {
    const here = await page('Already here');
    await importFiles([md('Index.md', 'To [[Week 1]], [[notes/week 2#Limits|the second]], [[Already here]] and [[Nowhere]].\n\n`[[Week 1]]`\n\n- [[Real name]]'), md('Week 1.md', '# Real name\n\nx'), md('Week 2.md', 'y')], null);
    const one = at('Real name').id, two = at('Week 2').id, d = (await readDoc(at('Index').id))!;
    expect(d.content![0].content).toEqual([t('To '), to(one, 'Real name'), t(', '), t('the second', `#/page/${two}`), t(', '), to(here, 'Already here'), t(' and [[Nowhere]].')]);
    expect(JSON.stringify(d.content![1])).toContain('[[Week 1]]'); expect(linksOf({ type: 'doc', content: [d.content![2]] })).toEqual([one]);
  });
});

describe('one piece', () => {
  const start = async () => { const a = await page('Limits'); const d = schema.nodeFromJSON(doc(p(t('ab '), to(a, 'Limits'), t(' cd')))); return EditorState.create({ doc: d, plugins: [linkPlugin(() => false)] }); };
  it('goes as a whole when a part of it is deleted', async () => {
    const s = await start(), next = s.applyTransaction(s.tr.delete(7, 10)).state;   // the way the keyboard deletes a word
    expect(next.doc.textContent).toBe('ab  cd');
  });
  it('keeps the cursor out of it, and takes all of it into a selection', async () => {
    const s = await start(), Sel = s.selection.constructor as unknown as { create(d: typeof s.doc, a: number, b?: number): typeof s.selection };
    expect(s.apply(s.tr.setSelection(Sel.create(s.doc, 6))).selection.head).toBe(10);
    const two = s.apply(s.tr.setSelection(Sel.create(s.doc, 2, 6))).selection; expect([two.anchor, two.head]).toEqual([2, 10]);
  });
  it('is not touched by a change from another device', async () => {
    const s = await start();
    expect(s.apply(s.tr.delete(7, 10).setMeta('addToHistory', false)).doc.textContent).toBe('ab Lim cd');
  });
});
