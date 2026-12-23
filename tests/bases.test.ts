import { strFromU8, unzipSync } from 'fflate';
import { beforeEach, describe, expect, it } from 'vitest';
import { addField, addRow, change, makeBase, redo, removeChoice, removeField, removeRow, setField, setKind, setValue, undo } from '../src/base/data';
import { address, convert, filtered, madeFor, monthDays, newChoice, readDate, readNumber, sorted, TODAY, today, valueOf } from '../src/base/model';
import { choiceOf, detailText, fieldsOf, viewsOf } from '../src/data/bases';
import { makeBackup, restoreBackup } from '../src/data/backup';
import { database, saved } from '../src/data/db';
import { readDoc, saveDoc } from '../src/data/docs';
import { allItems, canMove, childrenOf, create, destroy, duplicate, getItem, loadLibrary, rename, restore, rowsIn, trash, update } from '../src/data/library';
import type { DocJson, Field, Item } from '../src/data/types';
import { tellRemote } from '../src/sync/events';
import { apply, collect, keyFor } from '../src/sync/store';
import { mergePage } from '../src/sync/merge';
import { exportPage } from '../src/text/export';

Object.assign(globalThis, { window: globalThis });   // for the messages with Undo
const later = (clock: string, by = 1000) => `${(parseInt(clock.slice(0, 9), 36) + by).toString(36).padStart(9, '0')}${clock.slice(9, 13)}.other`;
const doc = (...lines: string[]): DocJson => ({ type: 'doc', content: lines.map(text => ({ type: 'paragraph', content: [{ type: 'text', text }] })) });
const stored = async (id: string) => { await saved(); return (await database()).get('items', id); };
const now = (i: Item) => getItem(i.id)!;
const names = (list: Item[]) => list.map(i => i.title);
/** A database with a few pages in it. */
function sample() {
  const base = makeBase(null, 'Assignments'), [status, date] = fieldsOf(base), [todo, doing, done] = status.choices!;
  const row = (title: string, s?: string, d?: string) => addRow(base.id, { title, ...(s && { [`p:${status.id}`]: s }), ...(d && { [`p:${date.id}`]: d }) });
  return { base, status, date, todo, doing, done, essay: row('Essay', todo.id, '2026-12-30'), lab: row('Lab 10', done.id, '2026-12-28'), lab2: row('Lab 9', doing.id), quiz: row('Quiz') };
}
beforeEach(async () => { await saved(); const db = await database(); for (const s of ['items', 'docs', 'texts'] as const) await db.clear(s); await loadLibrary(); });

describe('a new database', () => {
  it('starts with a status, a date and three views', () => {
    const base = makeBase(null);
    expect(fieldsOf(base).map(f => [f.name, f.kind])).toEqual([['Status', 'choice'], ['Date', 'date']]);
    expect(fieldsOf(base)[0].choices!.map(c => c.name)).toEqual(['To do', 'Doing', 'Done']);
    expect(viewsOf(base).map(v => v.kind)).toEqual(['table', 'board', 'calendar']);
  });
  it('holds pages, and can be in a folder or a page', () => {
    const { base, quiz } = sample(), folder = create('folder', null), page = create('page', null), book = create('notebook', null);
    expect([canMove(base.id, folder.id), canMove(base.id, page.id), canMove(page.id, base.id)]).toEqual([true, true, true]);
    expect([canMove(book.id, base.id), canMove(folder.id, base.id), canMove(base.id, quiz.id)]).toEqual([false, false, false]);
  });
});

describe('sorting and filtering', () => {
  it('sorts by words, choices and dates, with empty ones last', () => {
    const { base, status, date } = sample(), rows = rowsIn(base.id), fields = [{ id: 'name', name: 'Name', kind: 'text', order: 0 } as Field, ...fieldsOf(base)];
    expect(names(sorted(rows, fields))).toEqual(['Essay', 'Lab 10', 'Lab 9', 'Quiz']);
    expect(names(sorted(rows, fields, [{ field: 'name' }]))).toEqual(['Essay', 'Lab 9', 'Lab 10', 'Quiz']);
    expect(names(sorted(rows, fields, [{ field: status.id, down: true }]))).toEqual(['Lab 10', 'Lab 9', 'Essay', 'Quiz']);
    expect(names(sorted(rows, fields, [{ field: date.id }]))).toEqual(['Lab 10', 'Essay', 'Lab 9', 'Quiz']);
  });
  it('filters, and gives new pages what the filter asks for', () => {
    const { base, status, date, done } = sample(), fields = fieldsOf(base), rows = rowsIn(base.id);
    expect(names(filtered(rows, fields, [{ field: status.id, is: 'not', value: done.id }]))).toEqual(['Essay', 'Lab 9', 'Quiz']);
    expect(names(filtered(rows, fields, [{ field: date.id, is: 'before', value: '2026-12-30' }]))).toEqual(['Lab 10']);
    expect(filtered(rows, fields, [{ field: status.id, is: 'is' }])).toHaveLength(4);   // not finished yet
    expect(madeFor(fields, [{ field: status.id, is: 'is', value: done.id }, { field: date.id, is: 'is', value: TODAY }])).toEqual({ [`p:${status.id}`]: done.id, [`p:${date.id}`]: today() });
  });
});

describe('values', () => {
  it('reads numbers and dates as they are typed', () => {
    expect(['12', '1,250.5', '-3', '12 kg', ''].map(readNumber)).toEqual([12, 1250.5, -3, null, null]);
    expect(['2026-3-4', '4 March 2026', 'March 4, 2026', '3/4/2026', '2026-02-31', 'soon'].map(readDate)).toEqual(['2026-03-04', '2026-03-04', '2026-03-04', null, null, null]);
  });
  it('gives whole weeks for a month', () => {
    const d = monthDays('2026-12-15', 1);
    expect([d[0], d[d.length - 1], d.length]).toEqual(['2026-11-30', '2027-01-03', 35]);
    expect(monthDays('2026-03-29', 0)).toHaveLength(35);   // the clock changes in this month
  });
  it('only opens addresses that are safe', () => {
    expect(['example.com/a', 'https://a.b', 'me@example.com', 'javascript:alert(1)', 'data:text/html,x', 'two words'].map(address)).toEqual(['https://example.com/a', 'https://a.b', 'mailto:me@example.com', null, null, null]);
  });
  it('still shows a choice that another device made', () => {
    const { status, quiz } = sample(), c = newChoice('Waiting');
    expect(choiceOf(status, c.id)).toMatchObject({ name: 'Waiting', color: 'grey' });
    expect(detailText({ ...quiz, [`p:${status.id}`]: c.id }, status)).toBe('Waiting');
  });
});

describe('columns', () => {
  it('change kind without losing anything', () => {
    const { base, essay, lab, quiz } = sample(), f = addField(now(base), 'text', 'Weight');
    setValue(base.id, essay, f, '12.5'); setValue(base.id, lab, f, 'about 20');
    setKind(now(base), f, 'number');
    const [, , weight, before] = fieldsOf(now(base));
    expect([weight.kind, before.name, before.kind]).toEqual(['number', 'Weight (before)', 'text']);
    expect([valueOf(now(essay), weight), valueOf(now(lab), weight), valueOf(now(lab), before), valueOf(now(quiz), before)]).toEqual([12.5, null, 'about 20', null]);
    undo(base.id);
    expect(fieldsOf(now(base)).map(x => x.name)).toEqual(['Status', 'Date', 'Weight']);
    expect(valueOf(now(lab), fieldsOf(now(base))[2])).toBe('about 20');
  });
  it('turn text into choices and back', () => {
    const { base, essay, lab } = sample(), f = addField(now(base), 'text', 'Course');
    setValue(base.id, essay, f, 'Maths'); setValue(base.id, lab, f, 'maths');
    const made = convert(f, 'choice', rowsIn(base.id));
    expect(made.field.choices!.map(c => c.name)).toEqual(['Maths']); expect(made.left.size).toBe(0);
    setKind(now(base), f, 'choice'); setKind(now(base), fieldsOf(now(base))[2], 'text');
    expect(valueOf(now(essay), fieldsOf(now(base))[2])).toBe('Maths');
  });
  it('come back with their values after deleting', () => {
    const { base, essay, status, todo } = sample();
    removeField(base.id, status); expect(fieldsOf(now(base)).map(x => x.name)).toEqual(['Date']);
    undo(base.id); expect(detailText(now(essay), fieldsOf(now(base))[0])).toBe('To do');
    removeChoice(base.id, status, todo.id); expect(valueOf(now(essay), status)).toBeNull();
    undo(base.id); expect(valueOf(now(essay), status)).toBe(todo.id);
  });
  it('keep a name that was given while another window had the old one', () => {
    const { base, status } = sample();
    setField(base.id, status, { name: 'State' }); setField(base.id, status, { width: 200 });
    expect(fieldsOf(now(base))[0]).toMatchObject({ name: 'State', width: 200 });
  });
});

describe('undo', () => {
  it('goes back and forth, also over new and deleted pages', () => {
    const { base, essay, status, done } = sample();
    setValue(base.id, essay, status, done.id); removeRow(base.id, now(essay));
    expect(now(essay).trashed).not.toBeNull();
    undo(base.id); expect(now(essay).trashed).toBeNull();
    undo(base.id); expect(detailText(now(essay), status)).toBe('To do');
    redo(base.id); expect(detailText(now(essay), status)).toBe('Done');
    const made = addRow(base.id, { title: 'New' }); undo(base.id); expect(now(made).trashed).not.toBeNull(); redo(base.id); expect(now(made).trashed).toBeNull();
  });
  it('leaves alone what was changed since', () => {
    const { base, essay, status, doing, done } = sample();
    change(base.id, [[essay.id, { title: 'Essay 2', [`p:${status.id}`]: done.id }]]);
    update(essay.id, { [`p:${status.id}`]: doing.id } as unknown as Partial<Item>);   // as if from the other device
    undo(base.id);
    expect(now(essay).title).toBe('Essay'); expect(detailText(now(essay), status)).toBe('Doing');
  });
});

describe('two devices', () => {
  it('a date on one and a status on the other both stay', async () => {
    const { base, essay, status, date, done } = sample(); await saved();
    const k = keyFor('items', essay.id), [shared] = await collect([k]), at = later(shared.c);
    setValue(base.id, essay, status, done.id); await saved();
    tellRemote(await apply([{ ...shared, c: at, v: { ...(shared.v as Item), [`p:${date.id}`]: '2027-01-05' }, f: { ...shared.f, [`p:${date.id}`]: at } }]));
    const row = (await stored(essay.id))!;
    expect([row[`p:${status.id}`], row[`p:${date.id}`]]).toEqual([done.id, '2027-01-05']);
    expect([detailText(now(essay), status), now(essay)[`p:${date.id}`]]).toEqual(['Done', '2027-01-05']);
  });
  it('a change made here while one is coming in does not overwrite it', async () => {
    const { base, essay, status, date, done } = sample(); await saved();
    const k = keyFor('items', essay.id), [shared] = await collect([k]), at = later(shared.c);
    const coming = apply([{ ...shared, c: at, v: { ...(shared.v as Item), [`p:${date.id}`]: '2027-01-05' }, f: { ...shared.f, [`p:${date.id}`]: at } }]);
    setValue(base.id, essay, status, done.id);
    tellRemote(await coming); const row = (await stored(essay.id))!;
    expect([row[`p:${status.id}`], row[`p:${date.id}`]]).toEqual([done.id, '2027-01-05']);
    expect([now(essay)[`p:${status.id}`], now(essay)[`p:${date.id}`]]).toEqual([done.id, '2027-01-05']);
  });
  it('a page changed here while its database was deleted forever there is still in the library', async () => {
    const { base, essay, lab, done } = sample(); await saved();
    const [b, l] = await collect([keyFor('items', base.id), keyFor('items', lab.id)]), gone = (r: typeof b) => ({ k: r.k, c: later(r.c), d: 1 as const });
    tellRemote(await apply([gone(b), gone(l)]));
    expect(childrenOf(allItems(), null).map(i => i.title).sort()).toEqual(['Essay', 'Lab 9', 'Quiz']);
    await loadLibrary(); expect(names(childrenOf(allItems(), null))).toContain('Essay');
    expect(Object.values(now(essay))).toContain('2026-12-30'); expect(done.name).toBe('Done');   // its details stay with it
  });
  it('and so is one that was changed there while the database was deleted forever here', async () => {
    const { base, essay } = sample(); await saved();
    const [r] = await collect([keyFor('items', essay.id)]);
    await destroy([base.id]); await saved(); expect(childrenOf(allItems(), null)).toEqual([]);
    const c = later(r.c, 60_000);
    tellRemote(await apply([{ ...r, c, v: { ...(r.v as Item), title: 'Essay 2' }, f: { ...r.f, title: c } }]));
    await expect.poll(() => names(childrenOf(allItems(), null))).toEqual(['Essay 2']);
  });
  it('two columns added at the same time are both there', async () => {
    const { base } = sample(); await saved();
    const k = keyFor('items', base.id), [shared] = await collect([k]), at = later(shared.c);
    addField(now(base), 'number', 'Marks'); await saved();
    await apply([{ ...shared, c: at, v: { ...(shared.v as Item), 'f:theirs': { id: 'theirs', name: 'Room', kind: 'text', order: 9 } }, f: { ...shared.f, 'f:theirs': at } }]);
    expect(fieldsOf((await stored(base.id))!).map(f => f.name)).toEqual(['Status', 'Date', 'Marks', 'Room']);
  });
  it('a page with blocks from a newer version keeps both sides', () => {
    const odd: DocJson = { type: 'from_the_future', attrs: { id: 'x' } }, base = { doc: doc('One'), jots: [] };
    const out = mergePage(base, { doc: doc('One', 'Mine'), jots: [] }, { doc: { type: 'doc', content: [odd, ...doc('One').content!] }, jots: [] });
    expect(out.doc.content!.map(n => n.content?.[0].text ?? n.type)).toEqual(['from_the_future', 'One', 'Mine']);
  });
});

describe('the library', () => {
  it('trashes, restores and deletes a database with its pages', async () => {
    const { base, essay } = sample(); await saveDoc(essay.id, doc('Draft'));
    trash(base.id); restore(base.id); expect(now(base).trashed).toBeNull(); expect(rowsIn(base.id)).toHaveLength(4);
    await destroy([base.id]); expect(allItems()).toHaveLength(0); expect(await readDoc(essay.id)).toBeNull();
  });
  it('duplicates a database with its pages, their details and what is in them', async () => {
    const { base, essay, quiz, status } = sample(), inner = create('page', essay.id); rename(inner.id, 'Sources');
    await saveDoc(essay.id, { type: 'doc', content: [...doc('Draft').content!, { type: 'page', attrs: { id: inner.id } }] });
    trash(quiz.id); await duplicate(base.id);
    const copy = allItems().find(i => i.title === 'Assignments (copy)')!, rows = rowsIn(copy.id), twin = rows.find(r => r.title === 'Essay')!;
    expect(names(rows).sort()).toEqual(['Essay', 'Lab 10', 'Lab 9']); expect(detailText(twin, status)).toBe('To do');
    const text = (await readDoc(twin.id))!, link = text.content![1].attrs!.id as string;
    expect(text.content![0].content![0].text).toBe('Draft'); expect(link).not.toBe(inner.id); expect(getItem(link)).toMatchObject({ title: 'Sources', parent: twin.id });
    expect(rowsIn(base.id)).toHaveLength(4);
  });
  it('does not show the rows to the sidebar as changes', async () => {
    const { base, essay, status, done } = sample(), rows = rowsIn(base.id), folder = create('folder', null);
    expect(rowsIn(base.id)).toBe(rows);
    setValue(base.id, essay, status, done.id); expect(rowsIn(base.id)).not.toBe(rows); expect(rowsIn(folder.id)).toHaveLength(0);
  });
});

describe('backup', () => {
  it('brings a database back with everything', async () => {
    const { base, essay, status } = sample(); await saveDoc(essay.id, doc('Draft')); const file = await makeBackup();
    await destroy([base.id]); await restoreBackup(file);
    expect(rowsIn(base.id)).toHaveLength(4); expect(detailText(now(essay), status)).toBe('To do'); expect((await readDoc(essay.id))!.content).toHaveLength(1);
  });
  it('adds nothing when it is the same, and only what is missing when something was deleted', async () => {
    const { quiz } = sample(); await saved(); const file = await makeBackup();
    expect(await restoreBackup(file)).toMatchObject({ added: 0, copies: 0 });
    await destroy([quiz.id]); expect(await restoreBackup(file)).toMatchObject({ added: 1, copies: 0 });
    expect(allItems()).toHaveLength(5);
  });
  it('keeps both when it was changed, as one whole copy', async () => {
    const { base, essay, status, done } = sample(); await saveDoc(essay.id, doc('Draft')); const file = await makeBackup();
    setValue(base.id, essay, status, done.id); await saved();
    expect(await restoreBackup(file)).toMatchObject({ added: 0, copies: 1 });
    const copy = allItems().find(i => i.title === 'Assignments (from backup)')!, twin = rowsIn(copy.id).find(r => r.title === 'Essay')!;
    expect(rowsIn(copy.id)).toHaveLength(4); expect([detailText(now(essay), status), detailText(twin, status)]).toEqual(['Done', 'To do']);
    expect((await readDoc(twin.id))!.content![0].content![0].text).toBe('Draft');
  });
});

describe('export', () => {
  it('a small database is one table', async () => {
    const { base } = sample(), out = await exportPage(now(base));
    expect(out.name).toBe('Assignments.md');
    expect(await out.file.text()).toBe('# Assignments\n\n| Name | Status | Date |\n| --- | --- | --- |\n| Essay | To do | 2026-12-30 |\n| Lab 10 | Done | 2026-12-28 |\n| Lab 9 | Doing |  |\n| Quiz |  |  |\n');
  });
  it('pages with something in them get a file, with their details on top', async () => {
    const page = create('page', null), base = makeBase(page.id, 'Plan'), row = addRow(base.id, { title: 'A (first) | one', [`p:${fieldsOf(base)[0].id}`]: fieldsOf(base)[0].choices![0].id });
    rename(page.id, 'Term'); await saveDoc(page.id, { type: 'doc', content: [...doc('Hello').content!, { type: 'page', attrs: { id: base.id } }] }); await saveDoc(row.id, doc('Draft'));
    const out = await exportPage(now(page)), files = unzipSync(new Uint8Array(await out.file.arrayBuffer())), text = (n: string) => strFromU8(files[n]);
    expect(Object.keys(files).sort()).toEqual(['Term.md', 'Term/Plan.md', 'Term/Plan/A (first) - one.md']);
    expect(text('Term.md')).toContain('(Term/Plan.md)');
    expect(text('Term/Plan.md')).toContain('| [A (first) \\| one](../Term/Plan/A%20\\(first\\)%20-%20one.md) | To do |  |');
    expect(text('Term/Plan/A (first) - one.md')).toBe('---\nStatus: To do\n---\n\n# A (first) | one\n\nDraft\n');
  });
});
