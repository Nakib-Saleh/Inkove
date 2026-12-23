import { describe, expect, it } from 'vitest';
import { both, diff3, mergeById, mergePage, readable, type PageVersion } from '../src/sync/merge';
import type { DocJson, Jot, StrokeRec } from '../src/data/types';

const p = (text: string): DocJson => text ? { type: 'paragraph', content: [{ type: 'text', text }] } : { type: 'paragraph' };
const page = (...blocks: (string | DocJson)[]): PageVersion => ({ doc: { type: 'doc', content: blocks.map(b => typeof b === 'string' ? p(b) : b) }, jots: [] });
const texts = (v: PageVersion) => (v.doc.content ?? []).map(b => b.type === 'paragraph' ? (b.content ?? []).map(c => c.text).join('') : b.type);
const stroke = (id: string, order = 1): StrokeRec => ({ id, page: '', order, pen: 'ball', color: '#000', size: 2, pts: Float32Array.from([1, 2, 1, 3, 4, 1]) });
const ink = (id: string, ...list: StrokeRec[]): DocJson => ({ type: 'ink', attrs: { id, strokes: list, h: 90, small: false } });

describe('merging lists', () => {
  const k = (s: string) => s;
  it('takes what only one side changed', () => {
    expect(diff3([...'abc'], [...'abXc'], [...'abc'], k)).toEqual([{ same: ['a'] }, { same: ['b'] }, { same: ['X'] }, { same: ['c'] }]);
  });
  it('finds clashes', () => {
    const parts = diff3([...'abc'], [...'aXc'], [...'aYc'], k);
    expect(parts.some(p => 'clash' in p)).toBe(true);
  });
  it('merges sets by id, keeping what one side changed and the other removed', () => {
    const o = [{ id: 'a', v: 1 }, { id: 'b', v: 1 }, { id: 'c', v: 1 }];
    const a = [{ id: 'a', v: 2 }, { id: 'c', v: 1 }, { id: 'd', v: 1 }];
    const b = [{ id: 'a', v: 1 }, { id: 'b', v: 1 }, { id: 'e', v: 1 }];
    // a changed a, removed b, added d. b removed c, added e.
    expect(mergeById(o, a, b).map(x => `${x.id}${x.v}`).sort()).toEqual(['a2', 'd1', 'e1']);
  });
});

describe('merging typed pages', () => {
  it('keeps paragraphs added on both devices', () => {
    const base = page('One', 'Two'), a = page('One', 'From iPad', 'Two'), b = page('One', 'Two', 'From laptop');
    expect(texts(mergePage(base, a, b))).toEqual(['One', 'From iPad', 'Two', 'From laptop']);
  });
  it('merges words typed in the same paragraph on both devices', () => {
    const base = page('The cat sat'), a = page('The black cat sat'), b = page('The cat sat down');
    expect(texts(mergePage(base, a, b))).toEqual(['The black cat sat down']);
  });
  it('keeps both versions of a word changed on both devices, instead of losing one', () => {
    const merged = texts(mergePage(page('a cat'), page('a dog'), page('a bird')))[0];
    expect(merged).toContain('dog'); expect(merged).toContain('bird');
  });
  it('a paragraph removed on one device and edited on the other is kept', () => {
    expect(texts(mergePage(page('One', 'Two'), page('One'), page('One', 'Two more')))).toEqual(['One', 'Two more']);
  });
  it('a paragraph removed on one device and untouched on the other goes', () => {
    expect(texts(mergePage(page('One', 'Two', 'Three'), page('One', 'Three'), page('One', 'Two', 'Three', 'Four')))).toEqual(['One', 'Three', 'Four']);
  });
  it('merges handwriting written in the same block on both devices', () => {
    const base = page('Hi', ink('k', stroke('s1'))), a = page('Hi', ink('k', stroke('s1'), stroke('s2', 2))), b = page('Hi', ink('k', stroke('s1'), stroke('s3', 3)));
    const block = mergePage(base, a, b).doc.content![1];
    expect((block.attrs!.strokes as StrokeRec[]).map(s => s.id)).toEqual(['s1', 's2', 's3']);
  });
  it('merges inside lists', () => {
    const list = (...items: string[]): DocJson => ({ type: 'bullet_list', content: items.map(t => ({ type: 'list_item', content: [p(t)] })) });
    const merged = mergePage(page(list('a', 'b')), page(list('a', 'b', 'c')), page(list('A', 'b')));
    expect(JSON.stringify(merged.doc)).toContain('"A"'); expect(JSON.stringify(merged.doc)).toContain('"c"');
    expect(merged.doc.content).toHaveLength(1);
    expect(readable(merged.doc)).toBe(true);
  });
  it('without a shared version, what both have is kept once', () => {
    expect(texts(mergePage(null, page('One', 'A', 'Two'), page('One', 'Two', 'B')))).toEqual(['One', 'A', 'Two', 'B']);
    expect(texts(mergePage(null, page(''), page('One', 'Two')))).toEqual(['One', 'Two']);   // opened on one device before the text came
    expect(texts(mergePage(null, page('One'), page('')))).toEqual(['One']);
  });
  it('paragraphs added in the same place on both devices stay separate', () => {
    expect(texts(mergePage(page('One'), page('One', 'From iPad'), page('One', 'From laptop')))).toEqual(['One', 'From iPad', 'From laptop']);
  });
  it('notes on the text stay with their words', () => {
    const jot = (id: string, pos: number, to: Jot['to'] = 'word'): Jot => ({ id, pos, to, side: false, strokes: [stroke(`${id}s`)] });
    // "Two" starts at 6 in a: <p>One</p> is 5 long, then 1 into the next paragraph.
    const base = page('One', 'Two'), a = { ...page('One', 'Two'), jots: [jot('x', 7)] }, b = page('New first', 'One', 'Two');
    const merged = mergePage(base, a, b);
    expect(texts(merged)).toEqual(['New first', 'One', 'Two']);
    const at = merged.jots[0].pos, doc = merged.doc;
    // The note is now inside the third paragraph, one letter in, as before.
    const third = 11 + 5 + 1;
    expect(at).toBe(third + 1);
    expect(doc).toBeTruthy();
  });
  it('notes added on both devices are all kept', () => {
    const jot = (id: string, pos: number): Jot => ({ id, pos, to: 'line', side: true, strokes: [stroke(`${id}s`)] });
    const merged = mergePage(page('One', 'Two'), { ...page('One', 'Two'), jots: [jot('x', 1)] }, { ...page('One', 'Two'), jots: [jot('y', 6)] });
    expect(merged.jots.map(j => `${j.id}${j.pos}`).sort()).toEqual(['x1', 'y6']);
  });
});

describe('typing on both devices at once', () => {
  const k = (s: string) => s, m = (o: string, x: string, y: string) => both([...o], [...x], [...y], k).join('');
  it('text one side already had from the other is kept once', () => {
    // The laptop typed X, then got the iPad's Y. The iPad still has only its own Y.
    expect(m('', 'XY', 'Y')).toBe('XY');
    expect(m('', 'Y', 'XY')).toBe('XY');
  });
  it('a deletion on one side holds, while the other side adds next to it', () => {
    expect(m('ab', 'aXb', 'b')).toBe('Xb');
  });
  it('words added in the same place on both are both kept, whole', () => {
    expect(m('cat', 'dog', 'bird')).toBe('dogbird');
  });
  it('in a page, typing that one device already had is not doubled', () => {
    const base = page('The cat sat'), a = page('The black big cat sat'), b = page('The big cat sat');
    expect(texts(mergePage(base, a, b))).toEqual(['The black big cat sat']);
  });
  it('a word deleted on one device stays deleted when the other typed in the same line', () => {
    expect(texts(mergePage(page('one two three'), page('one three'), page('one two three four')))).toEqual(['one three four']);
  });
  it('a paragraph edited on both devices, with a new one on one side, is merged and not doubled', () => {
    const merged = texts(mergePage(page('Alpha beta', 'End'), page('Alpha beta gamma', 'New', 'End'), page('Big alpha beta', 'End')));
    expect(merged).toEqual(['Big alpha beta gamma', 'New', 'End']);
  });
  it('a paragraph deleted on one device and left alone on the other stays deleted, even next to other changes', () => {
    const merged = texts(mergePage(page('A', 'B', 'C'), page('A', 'C', 'D', 'E'), page('A x', 'B', 'C')));
    expect(merged).not.toContain('B');
    expect(merged).toContain('A x'); expect(merged).toContain('D'); expect(merged).toContain('E');
  });
});
