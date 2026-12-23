// Handwriting on the text when the text changes: drawings beside the words and notes on the paper beside stay on the page,
// marks on words go with their words, and undo puts everything back where it was.
import { history, redo, undo } from 'prosemirror-history';
import { EditorState, type Transaction } from 'prosemirror-state';
import { describe, expect, it } from 'vitest';
import type { Jot, StrokeRec } from '../src/data/types';
import { JotStep, jotPlugin, jotsOf } from '../src/text/jots';
import { schema } from '../src/text/schema';

const n = schema.nodes;
const stroke = (id: string): StrokeRec => ({ id, page: '', order: 1, pen: 'ball', color: '#000', size: 2, pts: Float32Array.from([1, 2, 1, 3, 4, 1]) });
// One (at 0, its text from 1), Example: (at 5, from 6), Three (at 15, from 16)
const LINES = ['One', 'Example:', 'Three'];
const drawing: Jot = { id: 'drawing', pos: 6, to: 'line', side: false, strokes: [stroke('a')], w: 720 };
const note: Jot = { id: 'note', pos: 6, to: 'line', side: true, strokes: [stroke('b')] };
const mark: Jot = { id: 'mark', pos: 8, to: 'word', side: false, strokes: [stroke('c')] };
const before: Jot = { id: 'before', pos: 6, to: 'line', side: false, strokes: [stroke('d')] };   // a drawing from before drawings knew the width of the text
const start = (jots = [drawing, note, mark, before]) => EditorState.create({ doc: n.doc.create(null, LINES.map(t => n.paragraph.create(null, schema.text(t)))), plugins: [history(), jotPlugin(jots)] });
const run = (s: EditorState, f: (tr: Transaction) => Transaction) => s.apply(f(s.tr));
const press = (s: EditorState, command: typeof undo) => { let out = s; command(s, tr => { out = s.apply(tr); }); return out; };
const at = (s: EditorState) => Object.fromEntries(jotsOf(s).map(j => [j.id, `${j.pos}${j.to === 'line' ? '' : ` ${j.to}`}`]));
const lines = (s: EditorState) => { const out: string[] = []; s.doc.forEach(c => out.push(c.textContent)); return out; };

describe('handwriting when the text changes', () => {
  it('a drawing beside a deleted line stays, on the line that takes its place, and so does a note beside the text', () => {
    const s = run(start(), tr => tr.delete(5, 15));
    expect(lines(s)).toEqual(['One', 'Three']);
    expect(at(s)).toEqual({ drawing: '6', note: '6' });
    expect(jotsOf(s).find(j => j.id === 'drawing')).toMatchObject({ w: 720, side: false, strokes: drawing.strokes });
  });
  it('marks on words go with their words, and so does a drawing from before', () => {
    const s = run(start(), tr => tr.delete(5, 15));
    expect(jotsOf(s).map(j => j.id).sort()).toEqual(['drawing', 'note']);
  });
  it('one undo puts all of it back where it was, and redo moves it again', () => {
    const deleted = run(start(), tr => tr.delete(5, 15)), back = press(deleted, undo);
    expect(lines(back)).toEqual(LINES);
    expect(at(back)).toEqual({ drawing: '6', note: '6', mark: '8 word', before: '6' });
    const again = press(back, redo);
    expect(at(again)).toEqual({ drawing: '6', note: '6' });
    expect(at(press(again, undo))).toEqual({ drawing: '6', note: '6', mark: '8 word', before: '6' });
  });
  it('the line after the last one is the one before', () => {
    const s = run(start([{ ...drawing, pos: 16 }]), tr => tr.delete(15, 22));
    expect(lines(s)).toEqual(['One', 'Example:']);
    expect(at(s)).toEqual({ drawing: '6' });
  });
  it('a line joined to the one before keeps its drawing beside its text', () => {
    // Backspace at the start of "Example:"
    const s = run(start([drawing, mark]), tr => tr.join(5));
    expect(lines(s)).toEqual(['OneExample:', 'Three']);
    expect(at(s)).toEqual({ drawing: '4', mark: '6 word' });
    expect(at(press(s, undo))).toEqual({ drawing: '6', mark: '8 word' });
  });
  it('a line emptied and then taken away with Backspace leaves its drawing on the next line', () => {
    const emptied = run(start([drawing]), tr => tr.delete(6, 14));
    expect(at(emptied)).toEqual({ drawing: '6' });
    const s = run(emptied, tr => tr.join(5));
    expect(lines(s)).toEqual(['One', 'Three']);
    expect(at(s)).toEqual({ drawing: '6' });
  });
  it('a drawing does not jump to the same line somewhere else', () => {
    const s0 = EditorState.create({ doc: n.doc.create(null, ['Example:', 'Two', 'Example:'].map(t => n.paragraph.create(null, schema.text(t)))), plugins: [history(), jotPlugin([{ ...drawing, pos: 1 }])] });
    const s = run(s0, tr => tr.delete(0, 10));
    expect(at(s)).toEqual({ drawing: '1' });   // on "Two", which took its place, not on the other "Example:"
  });
  it('moving a line takes its drawing along', () => {
    // A move: "Example:" put in after "Three", then taken out where it was
    const s = run(start([drawing]), tr => { const line = tr.doc.child(1); return tr.insert(22, line).delete(5, 15); });
    expect(lines(s)).toEqual(['One', 'Three', 'Example:']);
    expect(at(s)).toEqual({ drawing: '13' });
  });
  it('what a step of the same change places itself is left to it', () => {
    // Another version of the page: its line replaced, and the drawing put where that version has it
    const s = run(start([drawing]), tr => tr.delete(5, 15).step(new JotStep([], [{ ...drawing, pos: 2, to: 'word' }])));
    expect(at(s)).toEqual({ drawing: '2 word' });
  });
  it('a drawing erased after its line was deleted does not come back, and undo of both brings it back where it was', () => {
    const deleted = run(start([drawing]), tr => tr.delete(5, 15)), moved = jotsOf(deleted)[0];
    const erased = run(deleted, tr => tr.step(new JotStep([moved], [])));
    expect(at(erased)).toEqual({});
    // The same line typed again, and an undo of something else
    const typed = press(run(run(erased, tr => tr.insert(tr.doc.content.size, n.paragraph.create(null, schema.text('Example:')))), tr => tr.insertText('x', 1)), undo);
    expect(lines(typed)).toEqual(['One', 'Three', 'Example:']);
    expect(at(typed)).toEqual({});
    const s = press(press(erased, undo), undo);
    expect(lines(s)).toEqual(LINES);
    expect(at(s)).toEqual({ drawing: '6' });
  });
});
