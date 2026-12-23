// Handwriting that belongs to a place in the text: an underline, a circle, a note beside a paragraph.
//
// It is kept next to the text instead of inside it, so typing is never disturbed by it. Every piece
// has a position that moves along when the text before it changes. Changes to it are steps in the
// editor's own history, so one undo covers both typing and writing.
import type { Node, Schema } from 'prosemirror-model';
import { Plugin, PluginKey, type EditorState, type Transaction } from 'prosemirror-state';
import { Step, StepResult, type Mappable } from 'prosemirror-transform';
import type { Jot, StrokeRec } from '../data/types';
import { changeStrokes } from './inkstep';

/** Handwriting whose line was deleted. `kept`: it stays on the page, on another line, and goes back when an undo brings its line back. */
interface Lost { jot: Jot; line: Node; offset: number; kept?: boolean }
interface Kept { list: Jot[]; lost: Lost[] }

const side = (j: Jot) => j.to === 'line' ? -1 : 1;
/** What stays on the page when its line is deleted: a drawing beside the words, and a note on the paper beside the text. Marks on words go with their words. */
const stays = (j: Jot) => j.side || !!j.w;

const inked = (j: Jot): Jot => ({ ...j, strokes: j.strokes.map((s: StrokeRec) => ArrayBuffer.isView(s.pts) ? s : { ...s, pts: Float32Array.from(s.pts as ArrayLike<number>) }) });

/**
 * Takes out the notes in `drop` and puts in those in `add`. A note in both is changed: only the
 * strokes that differ between the two are added or taken out, so strokes that another device added
 * to the same note meanwhile stay.
 */
export class JotStep extends Step {
  constructor(readonly drop: Jot[], readonly add: Jot[]) { super(); }
  apply(doc: Node) { return StepResult.ok(doc); }
  invert() { return new JotStep(this.add, this.drop); }
  map(m: Mappable) { const move = (j: Jot) => ({ ...j, pos: m.map(j.pos, side(j)) }); return new JotStep(this.drop.map(move), this.add.map(move)); }
  toJSON() { return { stepType: 'jots', drop: this.drop, add: this.add }; }
  static fromJSON(_: Schema, json: { drop: Jot[]; add: Jot[] }) { return new JotStep(json.drop.map(inked), json.add.map(inked)); }
}
Step.jsonID('jots', JotStep);

/** The notes after a JotStep. */
function changeJots(list: Jot[], step: JotStep): Jot[] {
  const now = new Map(list.map(j => [j.id, j])), was = new Map(step.drop.map(j => [j.id, j])), next = new Map(step.add.map(j => [j.id, j]));
  const out: Jot[] = [];
  for (const j of list) {
    if (!was.has(j.id) && !next.has(j.id)) { out.push(j); continue; }
    const strokes = changeStrokes(j.strokes, was.get(j.id)?.strokes ?? [], next.get(j.id)?.strokes ?? []);
    const add = next.get(j.id);
    if (add) out.push({ ...add, pos: j.pos, to: j.to, strokes });
    else if (strokes.length) out.push({ ...j, strokes });
  }
  for (const j of step.add) if (!now.has(j.id)) out.push(j);
  return out;
}

const key = new PluginKey<Kept>('jots');
export const jotsOf = (state: EditorState) => key.getState(state)?.list ?? [];

/** The line or block that a piece of handwriting is on. */
export const lineAt = (doc: Node, j: Jot) => j.to === 'block' ? doc.nodeAt(j.pos) : doc.resolve(j.pos).parent;
/**
 * The line that takes the place of a deleted one: where its text went when it was joined to the line before,
 * or else the next line, or else the last one. -1 when there is no text.
 */
function lineFor(doc: Node, at: number) {
  const $at = doc.resolve(at);
  if ($at.parent.isTextblock && at < $at.end()) return at;
  // An empty line joined to the one before, by Backspace, is a deleted line too.
  const from = $at.parent.isTextblock ? $at.after() : at;
  let found = -1, last = -1;
  doc.descendants((n, pos) => {
    if (found >= 0) return false;
    if (!n.isTextblock) return true;
    if (pos >= from) found = pos + 1; else last = pos + 1;
    return false;
  });
  return found >= 0 ? found : last;
}

function next(tr: Transaction, was: Kept): Kept {
  if (!tr.docChanged || (!was.list.length && !was.lost.length && !tr.steps.some(s => s instanceof JotStep))) return was;
  let { list, lost } = was, gone = false;
  // `moving`: what stays on the page although its line was deleted, with where that was. `told`: what a step of this change places itself.
  const back = !!tr.getMeta('history$'), moving = new Map<string, number>(), told = new Set<string>();
  let added: [number, number][] = [];   // what this change put in so far
  tr.steps.forEach((step, i) => {
    if (step instanceof JotStep) { list = changeJots(list, step); for (const j of [...step.drop, ...step.add]) told.add(j.id); return; }
    const map = tr.mapping.maps[i], before = tr.docs[i], after = tr.docs[i + 1] ?? tr.doc;
    for (const [id, at] of moving) moving.set(id, map.map(at, -1));
    added = added.map(([a, b]): [number, number] => [map.map(a, 1), map.map(b, -1)]).filter(([a, b]) => b > a);
    map.forEach((_a, _b, from, to) => { if (to > from) added.push([from, to]); });
    list = list.flatMap(j => {
      const r = map.mapResult(j.pos, side(j));
      if (!r.deleted) return r.pos === j.pos ? [j] : [{ ...j, pos: r.pos }];
      const a = map.map(j.pos, -1), line = lineAt(before, j);
      // A word that is replaced, by autocorrect for example, keeps what was drawn on it.
      if (j.to !== 'block' && a !== map.map(j.pos, 1) && a > 0) return [{ ...j, pos: a }];
      gone = true;
      if (line) lost = [...lost, { jot: j, line, offset: j.to === 'block' ? 0 : j.pos - before.resolve(j.pos).start() }];
      if (stays(j)) moving.set(j.id, a);
      return [];
    });
    if (!lost.length || !(gone || back)) return;
    // Moving a block adds it in one place and deletes it in another, and undo brings blocks back.
    // Handwriting goes wherever its line went. What stays on the page only follows a line that this change put in, not one that is the same elsewhere,
    // and what was kept on another line goes back only when an undo brings its own line back.
    lost = lost.filter(l => {
      const here = list.findIndex(j => j.id === l.jot.id), stay = stays(l.jot);
      if (here >= 0 && !l.kept) return false;
      if (l.kept && (here < 0 || !back)) return here >= 0;   // a kept drawing that was erased since is gone for good
      let at = -1;
      after.descendants((n, pos) => {
        if (at < 0 && (n === l.line || (n.nodeSize === l.line.nodeSize && n.eq(l.line))) && (!stay || added.some(([a, b]) => pos < b && pos + n.nodeSize > a))) at = pos;
        return at < 0 && !n.isTextblock;
      });
      if (at < 0) return true;
      const put = { ...l.jot, pos: l.jot.to === 'block' ? at : at + 1 + l.offset };
      list = here >= 0 ? list.map((j, k) => k === here ? { ...j, pos: put.pos, to: put.to } : j) : [...list, put];
      moving.delete(l.jot.id);
      return false;
    });
  });
  // What stays goes to the line that took the place of its own.
  for (const [id, at] of moving) {
    const l = lost.findLast(x => x.jot.id === id), pos = lineFor(tr.doc, at);
    if (told.has(id) || !l || pos < 0 || list.some(j => j.id === id)) continue;
    list = [...list, { ...l.jot, pos, to: 'line' }];
    lost = lost.map(x => x === l ? { ...x, kept: true } : x);
  }
  return { list, lost: lost.slice(-200) };
}

export const jotPlugin = (start: Jot[]) => new Plugin<Kept>({
  key,
  state: {
    init: (_, state) => ({ list: start.filter(j => j.pos <= state.doc.content.size), lost: [] }),
    apply: next,
  },
});
