// Handwriting that belongs to a place in the text: an underline, a circle, a note beside a paragraph.
//
// It is kept next to the text instead of inside it, so typing is never disturbed by it. Every piece
// has a position that moves along when the text before it changes. Changes to it are steps in the
// editor's own history, so one undo covers both typing and writing.
import type { Node } from 'prosemirror-model';
import { Plugin, PluginKey, type EditorState, type Transaction } from 'prosemirror-state';
import { Step, StepResult, type Mappable } from 'prosemirror-transform';
import type { Jot } from '../data/types';

interface Lost { jot: Jot; line: Node; offset: number }
interface Kept { list: Jot[]; lost: Lost[] }

const side = (j: Jot) => j.to === 'line' ? -1 : 1;

export class JotStep extends Step {
  constructor(readonly drop: Jot[], readonly add: Jot[]) { super(); }
  apply(doc: Node) { return StepResult.ok(doc); }
  invert() { return new JotStep(this.add, this.drop); }
  map(m: Mappable) { const move = (j: Jot) => ({ ...j, pos: m.map(j.pos, side(j)) }); return new JotStep(this.drop.map(move), this.add.map(move)); }
  toJSON(): never { throw new Error('Handwriting is saved on its own'); }
}

const key = new PluginKey<Kept>('jots');
export const jotsOf = (state: EditorState) => key.getState(state)?.list ?? [];

/** The line or block that a piece of handwriting is on. */
export const lineAt = (doc: Node, j: Jot) => j.to === 'block' ? doc.nodeAt(j.pos) : doc.resolve(j.pos).parent;

function next(tr: Transaction, was: Kept): Kept {
  if (!tr.docChanged || (!was.list.length && !was.lost.length && !tr.steps.some(s => s instanceof JotStep))) return was;
  let { list, lost } = was, gone = false;
  const back = !!tr.getMeta('history$');
  tr.steps.forEach((step, i) => {
    if (step instanceof JotStep) {
      const now = new Map(list.map(j => [j.id, j])), drop = new Set(step.drop.map(j => j.id));
      list = list.filter(j => !drop.has(j.id)).concat(step.add.map(j => { const old = now.get(j.id); return old ? { ...j, pos: old.pos, to: old.to } : j; }));
      return;
    }
    const map = tr.mapping.maps[i], before = tr.docs[i], after = tr.docs[i + 1] ?? tr.doc;
    list = list.flatMap(j => {
      const r = map.mapResult(j.pos, side(j));
      if (!r.deleted) return r.pos === j.pos ? [j] : [{ ...j, pos: r.pos }];
      const a = map.map(j.pos, -1), line = lineAt(before, j);
      // A word that is replaced, by autocorrect for example, keeps what was drawn on it.
      if (j.to !== 'block' && a !== map.map(j.pos, 1) && a > 0) return [{ ...j, pos: a }];
      gone = true;
      if (line) lost = [...lost, { jot: j, line, offset: j.to === 'block' ? 0 : j.pos - before.resolve(j.pos).start() }];
      return [];
    });
    if (!lost.length || !(gone || back)) return;
    // Moving a block adds it in one place and deletes it in another, and undo brings blocks back.
    // Handwriting goes wherever its line went.
    lost = lost.filter(l => {
      if (list.some(j => j.id === l.jot.id)) return false;
      let at = -1;
      after.descendants((n, pos) => { if (at < 0 && (n === l.line || (n.nodeSize === l.line.nodeSize && n.eq(l.line)))) at = pos; return at < 0 && !n.isTextblock; });
      if (at < 0) return true;
      list = [...list, { ...l.jot, pos: l.jot.to === 'block' ? at : at + 1 + l.offset }];
      return false;
    });
  });
  return { list, lost: lost.slice(-200) };
}

export const jotPlugin = (start: Jot[]) => new Plugin<Kept>({
  key,
  state: {
    init: (_, state) => ({ list: start.filter(j => j.pos <= state.doc.content.size), lost: [] }),
    apply: next,
  },
});
