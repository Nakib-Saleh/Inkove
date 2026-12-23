// Changing databases. Every change is a few details of a few items, so it can be undone detail by detail, and what
// another device changed meanwhile stays as it is.
import { useSyncExternalStore } from 'react';
import { fieldsOf, NAME, nameField, viewsOf } from '../data/bases';
import { addPages, create, getItem, rowsIn, updateAll } from '../data/library';
import { newId, type BaseView, type Field, type FieldKind, type Item } from '../data/types';
import { notify } from '../ui/bits';
import { convert, newChoice, setting, type Value } from './model';

type Part = Record<string, unknown>;
/** One step: what each item was and what it became, only for the details that changed. */
type Step = { id: string; was: Part; now: Part }[];
interface Past { done: Step[]; undone: Step[] }
const past = new Map<string, Past>(), listeners = new Set<() => void>();
const pastOf = (base: string) => { let p = past.get(base); if (!p) past.set(base, p = { done: [], undone: [] }); return p; };
const subscribe = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; };
export const useUndo = (base: string) => {
  const s = useSyncExternalStore(subscribe, () => { const p = past.get(base); return (p?.done.length ? 1 : 0) + (p?.undone.length ? 2 : 0); });
  return { canUndo: !!(s & 1), canRedo: !!(s & 2) };
};
const equal = (a: unknown, b: unknown) => a === b || JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** Changes items of a database, as one step that can be undone. Gives how to undo exactly this step. */
export function change(base: string, parts: [string, Part][]): () => void {
  const step: Step = [];
  for (const [id, now] of parts) {
    const item = getItem(id) as Part | undefined, keys = Object.keys(now).filter(k => !equal(item?.[k], now[k]));
    if (item && keys.length) step.push({ id, was: Object.fromEntries(keys.map(k => [k, item[k] ?? null])), now: Object.fromEntries(keys.map(k => [k, now[k]])) });
  }
  if (!step.length) return () => {};
  const p = pastOf(base), time = Date.now();
  p.done.push(step); p.undone = [];
  if (p.done.length > 200) p.done.shift();
  updateAll(step.map(s => [s.id, { ...s.now, updated: time }]));
  listeners.forEach(f => f());
  return () => { const at = p.done.indexOf(step); if (at < 0) return; p.done.splice(at, 1); put(step, 'was'); p.undone.push(step); listeners.forEach(f => f()); };
}
/** Puts the old or the new details of a step back, except where something else was changed since. */
function put(step: Step, to: 'was' | 'now') {
  const from = to === 'was' ? 'now' : 'was', time = Date.now();
  updateAll(step.flatMap(s => {
    const item = getItem(s.id) as Part | undefined, keys = item ? Object.keys(s[to]).filter(k => equal(item[k], s[from][k])) : [];
    return keys.length ? [[s.id, { ...Object.fromEntries(keys.map(k => [k, s[to][k]])), updated: time }] as [string, Partial<Item>]] : [];
  }));
}
export function undo(base: string) { const p = pastOf(base), s = p.done.pop(); if (!s) return; put(s, 'was'); p.undone.push(s); listeners.forEach(f => f()); }
export function redo(base: string) { const p = pastOf(base), s = p.undone.pop(); if (!s) return; put(s, 'now'); p.done.push(s); listeners.forEach(f => f()); }

/* ---------- a new database ---------- */
export const STATUS = 'Status', DATE = 'Date';
/** A new database can be used at once: a status, a date, and the three ways to look at them. */
export function makeBase(parent: string | null, title = ''): Item {
  const status = newId(), date = newId(), view = (kind: BaseView['kind'], name: string, order: number, more: Partial<BaseView> = {}) => { const id = newId(); return { [`v:${id}`]: { id, name, kind, order, ...more } }; };
  const names: [string, string][] = [['To do', 'grey'], ['Doing', 'blue'], ['Done', 'green']];
  return create('base', parent, {
    title,
    [`f:${status}`]: { id: status, name: STATUS, kind: 'choice', order: 1, choices: names.map(([n, color]) => newChoice(n, [], color)) } satisfies Field,
    [`f:${date}`]: { id: date, name: DATE, kind: 'date', order: 2 } satisfies Field,
    ...view('table', 'Table', 1), ...view('board', 'Board', 2, { by: status }), ...view('calendar', 'Calendar', 3, { by: date }),
  } as Partial<Item>);
}

/* ---------- rows ---------- */
/** Adds a page to a database. Taking it back puts it in the trash, as it may have been written in by then. */
export function addRow(base: string, details: Part = {}): Item {
  const last = rowsIn(base).reduce((n, r) => Math.max(n, r.order), 0);   // always at the end, whatever the clock of the other device says
  const row = create('page', base, { ...details, order: Math.max(Date.now(), last + 1) } as Partial<Item>), p = pastOf(base);
  p.done.push([{ id: row.id, was: { trashed: row.created }, now: { trashed: null } }]); p.undone = [];
  listeners.forEach(f => f());
  return row;
}
export const setValue = (base: string, row: Item, field: Field, value: Value) => change(base, [[row.id, setting(field, value) as Part]]);
export function removeRow(base: string, row: Item) {
  const back = change(base, [[row.id, { trashed: Date.now() }]]);
  notify(`"${row.title || 'Untitled'}" moved to trash`, { label: 'Undo', run: back });
}

/* ---------- fields ---------- */
const lastOrder = (list: { order: number }[]) => Math.max(0, ...list.map(x => x.order).filter(Number.isFinite));
/** A name that no other field has yet. */
function freeName(base: Item, name: string) {
  const taken = new Set([nameField(base), ...fieldsOf(base)].map(f => f.name.toLowerCase()));
  for (let i = 1; ; i++) { const n = i > 1 ? `${name} ${i}` : name; if (!taken.has(n.toLowerCase())) return n; }
}
export function addField(base: Item, kind: FieldKind, name: string): Field {
  const field: Field = { id: newId(), name: freeName(base, name), kind, order: lastOrder(fieldsOf(base)) + 1, ...((kind === 'choice' || kind === 'choices') && { choices: [] }) };
  change(base.id, [[base.id, { [`f:${field.id}`]: field }]]);
  return field;
}
/** Changes some of a field, and leaves the rest as it is now, not as it was when the window for it opened. */
export const setField = (base: string, field: Field, now: Partial<Field>) => setFields(base, [[field, now]]);
export const setFields = (base: string, list: [Field, Partial<Field>][]) => change(base, [[base, Object.fromEntries(list.map(([f, now]) => {
  const { order, ...rest } = { ...f, ...getItem(base)?.[`f:${f.id}`], ...now };
  return [`f:${f.id}`, { ...rest, order: f.id === NAME ? 0 : order }];
}))]]);
/** The values stay on the rows, so that taking it back brings all of them back. */
export function removeField(base: string, field: Field) {
  const back = change(base, [[base, { [`f:${field.id}`]: null }]]);
  notify(`"${field.name}" deleted`, { label: 'Undo', run: back });
}
/** Changes what a field holds. Values that don't fit move to a text field beside it, so nothing disappears. */
export function setKind(base: Item, field: Field, kind: FieldKind) {
  if (kind === field.kind) return;
  const rows = rowsIn(base.id), made = convert(field, kind, rows), parts: [string, Part][] = [], fields = fieldsOf(base);
  const id = newId(), next = fields[fields.findIndex(f => f.id === field.id) + 1], keep: Field | null = made.left.size ? { id, name: freeName(base, `${field.name} (before)`), kind: 'text', order: next ? (field.order + next.order) / 2 : field.order + 1 } : null;
  parts.push([base.id, { [`f:${field.id}`]: made.field, ...(keep && { [`f:${id}`]: keep }) }]);
  for (const [row, value] of made.values) parts.push([row, { [`p:${field.id}`]: value, ...(made.left.has(row) && { [`p:${id}`]: made.left.get(row) }) }]);
  const back = change(base.id, parts), n = made.left.size;
  if (keep) notify(`${n === 1 ? '1 value' : `${n} values`} didn't fit and ${n === 1 ? 'is' : 'are'} kept in "${keep.name}"`, { label: 'Undo', run: back });
}
/** Takes a choice away, also from the rows that have it. */
export function removeChoice(base: string, field: Field, id: string) {
  const key = `p:${field.id}` as const, name = field.choices?.find(c => c.id === id)?.name ?? '';
  const parts: [string, Part][] = [[base, { [`f:${field.id}`]: { ...field, ...getItem(base)?.[`f:${field.id}`], choices: field.choices?.filter(c => c.id !== id) } }]];
  for (const r of rowsIn(base)) { const v = r[key]; if (v === id) parts.push([r.id, { [key]: null }]); else if (Array.isArray(v) && v.includes(id)) parts.push([r.id, { [key]: v.filter(x => x !== id) }]); }
  const back = change(base, parts);
  notify(`"${name}" deleted${parts.length > 1 ? `, also from ${parts.length - 1 === 1 ? '1 page' : `${parts.length - 1} pages`}` : ''}`, { label: 'Undo', run: back });
}

/* ---------- views ---------- */
export function addView(base: Item, kind: BaseView['kind'], more: Partial<BaseView> = {}): BaseView {
  const names = { table: 'Table', board: 'Board', calendar: 'Calendar' }, taken = new Set(viewsOf(base).map(v => v.name));
  let name = more.name ?? names[kind];
  for (let i = 2; taken.has(name); i++) name = `${more.name ?? names[kind]} ${i}`;
  const view: BaseView = { ...more, id: newId(), name, kind, order: lastOrder(viewsOf(base)) + 1 };
  change(base.id, [[base.id, { [`v:${view.id}`]: view }]]);
  return view;
}
export const setViews = (base: string, list: [BaseView, Partial<BaseView>][]) => change(base, [[base, Object.fromEntries(list.map(([v, now]) => [`v:${v.id}`, { ...v, ...getItem(base)?.[`v:${v.id}`], ...now }]))]]);
export const setView = (base: string, view: BaseView, now: Partial<BaseView>) => setViews(base, [[view, now]]);
export function removeView(base: string, view: BaseView) {
  const back = change(base, [[base, { [`v:${view.id}`]: null }]]);
  notify(`"${view.name}" deleted. Its pages are still here.`, { label: 'Undo', run: back });
}

if (import.meta.env.MODE === 'lan') Object.assign(window, { baseTest: { addPages, change, fieldsOf, getItem, makeBase, rowsIn, viewsOf } });
