// Changes, undo and redo in random orders, with pages leaving the memory in between: what is shown and what is stored must always be the same.
import { beforeEach, describe, expect, it } from 'vitest';
import { boxesOf, database, pagesOf, saved, strokesOf } from '../src/data/db';
import { create, loadLibrary } from '../src/data/library';
import { Notebook } from '../src/data/notebook';
import { newId, type DocJson } from '../src/data/types';
import { Ink } from '../src/ink/ink';
import { typedInk } from '../src/ink/typed';

beforeEach(async () => { await saved(); const db = await database(); for (const s of ['items', 'pages', 'strokes', 'boxes'] as const) await db.clear(s); await loadLibrary(); });

/** Everything in a notebook as it is stored. */
async function stored(id: string) {
  await saved();
  return JSON.stringify(await Promise.all((await pagesOf(id)).map(async p => [Object.entries(p).filter(([, v]) => v !== undefined).sort(([a], [b]) => a < b ? -1 : 1),
    (await strokesOf(p.id)).map(s => [s.id, s.color, [...s.pts]]).sort((a, b) => a[0]! < b[0]! ? -1 : 1), (await boxesOf(p.id)).map(b => [b.id, b.x, b.y, b.doc]).sort((a, b) => (a[0] as string) < (b[0] as string) ? -1 : 1)])));
}
/** The same as it is shown. */
async function shown(n: Notebook) {
  const out = [];
  for (const p of n.pages) { await n.load(p.id); out.push([p.id, n.ink(p.id)!.map(i => i.rec.id).sort(), n.typed(p.id).map(i => i.rec.id).sort()]); }
  return JSON.stringify(out);
}
const shownFrom = async (id: string) => JSON.stringify(await Promise.all((await pagesOf(id)).map(async p => [p.id, (await strokesOf(p.id)).map(s => s.id).sort(), (await boxesOf(p.id)).map(b => b.id).sort()])));

describe('undo and redo in any order', () => {
  it.each(Array.from({ length: 10 }, (_, i) => i + 1))('always match what is stored, round %i', async seed => {
    let r = seed * 7919;
    const rnd = (n: number) => { r = (r * 1103515245 + 12345) % 2147483648; return Math.floor(r / 2147483648 * n); };
    const book = create('notebook', null), other = create('notebook', null); await saved();
    const n = await Notebook.open(book.id); await n.typedReady;
    if (seed % 2) { await n.setGrows([n.pages[0].id], true); }
    const states: string[] = [await stored(book.id)];
    let at = 0;
    const stroke = (page: string) => new Ink({ id: newId(), page, order: n.nextOrder(), pen: 'ball', color: '#111111', size: 1.3, pts: Float32Array.from([10, 100 + rnd(1000), 1, 40, 110 + rnd(1000), 1]) });
    const text = (page: string, words: string, x = 10) => typedInk({ id: newId(), page, order: n.nextOrder(), x, y: 10 + rnd(900), w: 200, h: 30, text: words, doc: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: words }] }] } as DocJson });
    for (let i = 0; i < 40; i++) {
      const page = n.pages[rnd(n.pages.length)].id, depth = (n as unknown as { past: unknown[] }).past.length;
      const inks = await n.load(page), typed = n.typed(page);
      switch (rnd(15)) {
        case 0: case 1: case 2: n.change([], [stroke(page)]); break;
        case 3: if (inks.length) n.change([inks[rnd(inks.length)]], [stroke(page), stroke(page)]); break;
        case 4: if (inks.length) n.change([inks[rnd(inks.length)]], []); break;
        case 5: { const t = text(page, `word ${i}`); n.change([], [t]); break; }
        case 6: if (typed.length) { const o = typed[0]; n.change([o], [typedInk({ ...text(n.pages[rnd(n.pages.length)].id, 'moved', 50).rec.typed!, id: o.rec.id, page: n.pages[rnd(n.pages.length)].id, order: o.rec.order, x: 50, y: 60, w: 200, h: 30 } as never)]); } break;
        case 7: if (inks.length && typed.length) n.change([...inks, ...typed], []); break;
        case 8: n.addPage(rnd(n.pages.length)); break;
        case 9: await n.duplicatePage(page); break;
        case 10: await n.deletePage(page); break;
        case 11: n.movePage(page, rnd(n.pages.length)); break;
        case 12: await n.giveAway([page], other.id); break;
        case 13: n.setMark(page, `mark ${i}`); break;
        case 14: await n.setSize([page], { w: 500 + rnd(300), h: 700 + rnd(300) }); break;
      }
      if ((n as unknown as { past: unknown[] }).past.length > depth) { states.length = at + 1; states.push(await stored(book.id)); at++; }
      if (!rnd(3)) { await saved(); n.keepOnly(new Set()); }
      for (let k = rnd(4); k; k--) {
        if (rnd(2)) { if (at) { n.undo(); at--; await n.typedReady; } } else if (at < states.length - 1) { n.redo(); await saved(); await new Promise(f => setTimeout(f, 0)); at++; }
        if (!rnd(3)) { await saved(); n.keepOnly(new Set()); }
      }
      expect(await stored(book.id), `step ${i}`).toBe(states[at]);
      expect(await shown(n), `screen at step ${i}`).toBe(await shownFrom(book.id));
    }
    while (at) { n.undo(); at--; await n.typedReady; expect(await stored(book.id)).toBe(states[at]); }
    expect(await pagesOf(other.id)).toHaveLength(1);
  });
});
