import { EditorState } from 'prosemirror-state';
import { Step } from 'prosemirror-transform';
import { describe, expect, it } from 'vitest';
import type { StrokeRec } from '../src/data/types';
import { coKey, coPlugin, receive, sendable } from '../src/text/collab';
import { InkStep, strokeChange } from '../src/text/inkstep';
import { schema } from '../src/text/schema';

const n = schema.nodes;
const stroke = (id: string): StrokeRec => ({ id, page: '', order: 1, pen: 'ball', color: '#000', size: 2, pts: Float32Array.from([1, 2, 1, 3, 4, 1]) });
const start = () => {
  const doc = n.doc.create(null, [n.paragraph.create(null, schema.text('Hello world')), n.ink.create({ id: 'k', strokes: [stroke('s0')], h: 90 })]);
  const state = EditorState.create({ doc, plugins: [coPlugin()] });
  return state.apply(state.tr.setMeta(coKey, { on: true, version: 0, unconfirmed: [] }));
};
/** Steps as they travel: to JSON and back. */
const wire = (steps: Step[]) => steps.map(s => Step.fromJSON(schema, JSON.parse(JSON.stringify(s.toJSON(), (_, v: unknown) => ArrayBuffer.isView(v) ? Array.from(v as Float32Array) : v)) as Record<string, unknown>));
const inkIds = (s: EditorState) => (s.doc.lastChild!.attrs.strokes as StrokeRec[]).map(x => x.id);
const addStroke = (s: EditorState, id: string) => { const old = s.doc.lastChild!.attrs.strokes as StrokeRec[], c = strokeChange(old, [...old, stroke(id)]); return s.apply(s.tr.step(new InkStep(s.doc.content.size - 1, c.before, c.after))); };

describe('editing one page on two devices at once', () => {
  it('both end the same, with what each typed and wrote', () => {
    let lead = start(), other = start();
    // At the same time: the lead types at the start and writes a stroke; the other types at the end and writes one too.
    lead = lead.apply(lead.tr.insertText('Lead ', 1));
    lead = addStroke(lead, 'a');
    other = other.apply(other.tr.insertText('!', 12));
    other = addStroke(other, 'b');
    // The lead's own steps are in order at once
    const own = sendable(lead)!;
    lead = lead.apply(receive(lead, own.steps, own.steps.map(() => 'L'), 'L')!);
    // The other device's steps were made before it saw the lead's, so they don't fit yet: it gets the lead's first
    const sent = sendable(other)!;
    expect(sent.version).toBe(0);
    other = other.apply(receive(other, wire(own.steps), own.steps.map(() => 'L'), 'O')!);
    // Then sends its steps again, fitted after them, and the lead takes them
    const again = sendable(other)!;
    expect(again.version).toBe(own.steps.length);
    lead = lead.apply(receive(lead, wire(again.steps), again.steps.map(() => 'O'), 'L')!);
    other = other.apply(receive(other, again.steps, again.steps.map(() => 'O'), 'O')!);
    expect(sendable(other)).toBeNull();
    expect(lead.doc.textContent).toBe('Lead Hello world!');
    expect(other.doc.textContent).toBe(lead.doc.textContent);
    expect(inkIds(lead).sort()).toEqual(['a', 'b', 's0']);
    expect(inkIds(other).sort()).toEqual(inkIds(lead).sort());
  });
  it('a stroke taken out on one device and another added on the other: both changes hold', () => {
    let lead = start(), other = start();
    const old = lead.doc.lastChild!.attrs.strokes as StrokeRec[], c = strokeChange(old, []);
    lead = lead.apply(lead.tr.step(new InkStep(lead.doc.content.size - 1, c.before, c.after)));
    other = addStroke(other, 'b');
    const own = sendable(lead)!;
    lead = lead.apply(receive(lead, own.steps, own.steps.map(() => 'L'), 'L')!);
    other = other.apply(receive(other, wire(own.steps), own.steps.map(() => 'L'), 'O')!);
    const again = sendable(other)!;
    lead = lead.apply(receive(lead, wire(again.steps), again.steps.map(() => 'O'), 'L')!);
    expect(inkIds(lead)).toEqual(['b']);
    expect(inkIds(other)).toEqual(['b']);
  });
});
