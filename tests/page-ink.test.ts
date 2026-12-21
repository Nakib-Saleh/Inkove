import { beforeEach, describe, expect, it } from 'vitest';
import { makeBackup, restoreBackup } from '../src/data/backup';
import { database, saved } from '../src/data/db';
import { readPage, saveDoc, startOf } from '../src/data/docs';
import { allItems, create, destroy, duplicate, getItem, loadLibrary, setInk } from '../src/data/library';
import { newId, type DocJson, type Jot, type StrokeRec } from '../src/data/types';
import { withInk } from '../src/text/ink-export';
import { parseMarkdown, writeMarkdown } from '../src/text/markdown';
import { schema } from '../src/text/schema';

const stroke = (x = 10): StrokeRec => ({ id: newId(), page: '', order: 0, pen: 'ball', color: '#1f1f1f', size: 1.3, pts: Float32Array.from([x, 10.123456, 1.3, x + 40.77777, 14.5, 1.5]) });
const block = (strokes: StrokeRec[]): DocJson => ({ type: 'ink', attrs: { id: newId(), strokes, h: 120, small: false } });
const line = (text: string): DocJson => ({ type: 'paragraph', content: [{ type: 'text', text }] });
const jot = (pos: number, side: boolean): Jot => ({ id: newId(), pos, to: 'line', side, strokes: [stroke()] });
beforeEach(async () => { await saved(); const db = await database(); for (const s of ['items', 'pages', 'strokes', 'docs', 'texts', 'files'] as const) await db.clear(s); await loadLibrary(); });
async function page() {
  const p = create('page', null), doc = { type: 'doc', content: [line('one'), block([stroke(), stroke(99)]), line('two')] }, jots = [jot(1, false), jot(1, true)];
  setInk(p.id, 'beside'); await saveDoc(p.id, doc, jots); await saved();
  return { p, doc, jots };
}

describe('handwriting on typed pages', () => {
  it('comes back from a backup as it was, with its way of writing', async () => {
    const { p, jots } = await page(), backup = await makeBackup();
    expect(await restoreBackup(backup)).toEqual({ added: 0, copies: 0, same: 1 });
    await destroy([p.id]); expect(await restoreBackup(backup)).toEqual({ added: 1, copies: 0, same: 0 });
    const rec = (await readPage(p.id))!, strokes = rec.doc.content![1].attrs!.strokes as StrokeRec[];
    expect(getItem(p.id)!.ink).toBe('beside'); expect(strokes).toHaveLength(2);
    expect(ArrayBuffer.isView(strokes[0].pts)).toBe(true); expect(strokes[0].pts[1]).toBeCloseTo(10.12, 2);
    expect(rec.jots!.map(j => [j.id, j.pos, j.side])).toEqual(jots.map(j => [j.id, j.pos, j.side]));
    // The rounded ink still counts as the same page.
    expect(await restoreBackup(backup)).toEqual({ added: 0, copies: 0, same: 1 });
    expect(await restoreBackup(await makeBackup())).toEqual({ added: 0, copies: 0, same: 1 });
  });
  it('counts as a change when only a mark on the text is different', async () => {
    const { p, doc, jots } = await page(), backup = await makeBackup();
    await saveDoc(p.id, doc, jots.slice(1));
    expect(await restoreBackup(backup)).toEqual({ added: 0, copies: 1, same: 0 });
    const copy = allItems().find(i => i.id !== p.id)!;
    expect((await readPage(copy.id))!.jots).toHaveLength(2); expect((await readPage(p.id))!.jots).toHaveLength(1);
  });
  it('is copied with the page, and starts its cover', async () => {
    const { p } = await page(); await duplicate(p.id);
    const copy = allItems().find(i => i.id !== p.id)!, rec = (await readPage(copy.id))!;
    expect(rec.jots).toHaveLength(2); expect(copy.ink).toBe('beside');
    expect((await startOf(copy.id)).ink).toHaveLength(2); expect((await startOf(copy.id)).text).toBe('one\ntwo');
  });
  it('becomes pictures in a .md file, in the right places', async () => {
    let i = 0;
    const doc = schema.nodeFromJSON({ type: 'doc', content: [line('one'), block([stroke()]), { type: 'bullet_list', content: [{ type: 'list_item', attrs: { checked: null }, content: [line('two')] }] }, block([]), line('three')] });
    const at = (text: string) => { let p = 0; doc.descendants((n, pos) => { if (n.isText && n.text === text) p = pos; }); return p; };
    const out = await withInk(doc, [jot(at('two'), true), jot(at('one'), true), jot(at('three'), false)], () => Promise.resolve(`file:${++i}`));
    out.check();
    const md = writeMarkdown(out, { image: id => `${id}.png` });
    expect(md).toBe('one\n\n![Handwriting](1.png)\n\n![Handwriting](2.png)\n\n- two\n\n![Handwriting](3.png)\n\n<br>\n\nthree\n');
    expect(parseMarkdown(md).childCount).toBe(7);
  });
});
