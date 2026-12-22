// A change to the handwriting in one block of a typed page, as strokes added, changed and taken out.
//
// Saying only what changed, instead of the whole new list, lets two devices write in the same block
// at once: each one's strokes are added to whatever the block has by then, so none are lost.
import { Fragment, Slice, type Node, type Schema } from 'prosemirror-model';
import { Step, StepMap, StepResult, type Mappable } from 'prosemirror-transform';
import type { StrokeRec } from '../data/types';

/** The strokes after a change: `before` are the strokes as they were, `after` as they are now. */
export function changeStrokes(now: StrokeRec[], before: StrokeRec[], after: StrokeRec[]): StrokeRec[] {
  const next = new Map(after.map(s => [s.id, s])), gone = new Set(before.filter(s => !next.has(s.id)).map(s => s.id));
  const have = new Set(now.map(s => s.id));
  return [...now.flatMap(s => next.has(s.id) ? [next.get(s.id)!] : gone.has(s.id) ? [] : [s]), ...after.filter(s => !have.has(s.id))];
}
/** The strokes that differ between two lists, as `before` and `after` for an InkStep. */
export function strokeChange(was: StrokeRec[], now: StrokeRec[]): { before: StrokeRec[]; after: StrokeRec[] } {
  const old = new Map(was.map(s => [s.id, s])), fresh = new Map(now.map(s => [s.id, s]));
  return { before: was.filter(s => fresh.get(s.id) !== s), after: now.filter(s => old.get(s.id) !== s) };
}
const inked = (s: StrokeRec): StrokeRec => ArrayBuffer.isView(s.pts) ? s : { ...s, pts: Float32Array.from(s.pts as ArrayLike<number>) };

export class InkStep extends Step {
  /** `h` is the block's height before and after, when it changed. */
  constructor(readonly pos: number, readonly before: StrokeRec[], readonly after: StrokeRec[], readonly h: [number, number] | null = null) { super(); }
  apply(doc: Node) {
    const node = doc.nodeAt(this.pos);
    if (!node || node.type.name !== 'ink') return StepResult.fail('No handwriting block there');
    const strokes = changeStrokes(node.attrs.strokes as StrokeRec[], this.before, this.after);
    // A block only grows by itself, so writing near its bottom on both devices keeps all of it.
    const h = !this.h ? node.attrs.h as number : this.h[1] > this.h[0] ? Math.max(node.attrs.h as number, this.h[1]) : this.h[1];
    const next = node.type.create({ ...node.attrs, strokes, h }, null, node.marks);
    return StepResult.fromReplace(doc, this.pos, this.pos + 1, new Slice(Fragment.from(next), 0, 0));
  }
  getMap() { return StepMap.empty; }
  invert() { return new InkStep(this.pos, this.after, this.before, this.h && [this.h[1], this.h[0]]); }
  map(mapping: Mappable) {
    const r = mapping.mapResult(this.pos, 1);
    return r.deletedAfter ? null : new InkStep(r.pos, this.before, this.after, this.h);
  }
  toJSON() { return { stepType: 'ink', pos: this.pos, before: this.before, after: this.after, ...(this.h && { h: this.h }) }; }
  static fromJSON(_: Schema, json: { pos: number; before: StrokeRec[]; after: StrokeRec[]; h?: [number, number] }) {
    return new InkStep(json.pos, json.before.map(inked), json.after.map(inked), json.h ?? null);
  }
}
Step.jsonID('ink', InkStep);
