// The logic of databases: sorting, filtering, grouping and turning one kind of value into another. No screen in here.
import { choiceOf, dateText, detailText, NAME } from '../data/bases';
import type { BaseView, Choice, Detail, Field, FieldKind, Item } from '../data/types';

export type Value = Detail | null;
export const valueOf = (row: Item, field: Field): Value => {
  const v = field.id === NAME ? row.title : row[`p:${field.id}`];
  if (v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length)) return null;
  // The kind of a field can change on another device a moment before the values do.
  switch (field.kind) {
    case 'number': return typeof v === 'number' ? v : null;
    case 'check': return v === true ? true : null;
    case 'choices': return Array.isArray(v) ? v : typeof v === 'string' && choiceOf(field, v) ? [v] : null;
    case 'choice': return typeof v === 'string' && choiceOf(field, v) ? v : null;
    case 'date': return typeof v === 'string' && /^\d{4}-\d\d-\d\d$/.test(v) ? v : null;
    default: return typeof v === 'string' ? v : typeof v === 'number' ? String(v) : null;
  }
};
/** What to change on a row to give it a value. */
export const setting = (field: Field, value: Value): Partial<Item> => field.id === NAME ? { title: String(value ?? '').trim() } : { [`p:${field.id}`]: value } as Partial<Item>;

/* ---------- choices ---------- */
export const COLORS = ['grey', 'brown', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink', 'red'];
/** The next colour nobody uses yet. */
const nextColor = (choices: Choice[]) => { const start = [5, 4, 2, 6, 7, 3, 8, 1, 0]; return COLORS[start.find(i => !choices.some(c => c.color === COLORS[i])) ?? start[choices.length % start.length]]; };
export const newChoice = (name: string, choices: Choice[] = [], color = nextColor(choices)): Choice => ({ id: `${Math.random().toString(36).slice(2, 8).padEnd(6, '0')}:${name}`, name, color });
/** All choices of a field, also the ones that only rows still know. */
export function choicesIn(field: Field, rows: Item[]): Choice[] {
  const out = [...field.choices ?? []], known = new Set(out.map(c => c.id));
  for (const r of rows) {
    const v = valueOf(r, field);
    for (const id of Array.isArray(v) ? v : typeof v === 'string' ? [v] : []) if (!known.has(id)) { known.add(id); const c = choiceOf(field, id); if (c) out.push(c); }
  }
  return out;
}

/* ---------- days ---------- */
const two = (n: number) => String(n).padStart(2, '0');
export const dayOf = (d: Date) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
export const today = () => dayOf(new Date());
export const dateOf = (day: string) => { const [y, m, d] = day.split('-').map(Number); return new Date(y, m - 1, d); };
export const addDays = (day: string, n: number) => { const d = dateOf(day); d.setDate(d.getDate() + n); return dayOf(d); };
/** The day a week starts with here, from 0 for Sunday. */
export function firstDay(): number {
  try {
    const l = new Intl.Locale(navigator.language) as Intl.Locale & { getWeekInfo?: () => { firstDay: number }; weekInfo?: { firstDay: number } };
    return ((l.getWeekInfo?.() ?? l.weekInfo)?.firstDay ?? 1) % 7;
  } catch { return 1; }
}
/** The days of the weeks that a month touches. `month` is any day in it. */
export function monthDays(month: string, first = firstDay()): string[] {
  const start = `${month.slice(0, 7)}-01`, d = dateOf(start), before = (d.getDay() - first + 7) % 7, last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  return Array.from({ length: Math.ceil((before + last) / 7) * 7 }, (_, i) => addDays(start, i - before));
}
export const addMonths = (month: string, n: number) => { const d = dateOf(`${month.slice(0, 7)}-01`); d.setMonth(d.getMonth() + n); return dayOf(d); };
/** Today, Tomorrow and Yesterday by name, and other days as a date. */
export function dayText(day: string) {
  const now = today();
  return day === now ? 'Today' : day === addDays(now, 1) ? 'Tomorrow' : day === addDays(now, -1) ? 'Yesterday' : dateText(day);
}

/* ---------- sorting ---------- */
const words = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
function compareBy(field: Field): (a: Item, b: Item) => number {
  const place = new Map(field.choices?.map((c, i) => [c.id, i])), at = (v: Value) => place.get((Array.isArray(v) ? v[0] : v) as string) ?? 1e6;
  switch (field.kind) {
    case 'number': return (a, b) => (valueOf(a, field) as number) - (valueOf(b, field) as number);
    case 'date': return (a, b) => { const x = valueOf(a, field)!, y = valueOf(b, field)!; return x < y ? -1 : x > y ? 1 : 0; };
    case 'choice': case 'choices': return (a, b) => at(valueOf(a, field)) - at(valueOf(b, field));
    case 'check': return () => 0;   // only full and empty, which is handled below
    default: return (a, b) => words.compare(String(valueOf(a, field)), String(valueOf(b, field)));
  }
}
/** Rows in the order of a view. What is empty comes last, whichever way it is sorted. Rows that are equal stay in their own order. */
export function sorted(rows: Item[], fields: Field[], sort: BaseView['sort'] = []): Item[] {
  const by = sort.flatMap(s => { const field = fields.find(f => f.id === s.field); return field ? [{ field, down: !!s.down, compare: compareBy(field) }] : []; });
  return [...rows].sort((a, b) => {
    for (const { field, down, compare } of by) {
      const x = valueOf(a, field) === null, y = valueOf(b, field) === null;
      if (field.kind === 'check') { if (x !== y) return x === down ? 1 : -1; continue; }
      if (x || y) { if (x !== y) return x ? 1 : -1; continue; }
      const c = compare(a, b);
      if (c) return down ? -c : c;
    }
    return a.order - b.order || (a.id < b.id ? -1 : 1);
  });
}

/* ---------- filtering ---------- */
export type Filter = NonNullable<BaseView['filter']>[number];
type Is = Filter['is'];
/** What a filter can ask of each kind of field, with how it is said. */
export const ASKS: Record<FieldKind, [Is, string][]> = {
  text: [['has', 'contains'], ['is', 'is'], ['not', 'is not'], ['empty', 'is empty'], ['full', 'is not empty']],
  link: [['has', 'contains'], ['empty', 'is empty'], ['full', 'is not empty']],
  number: [['is', 'is'], ['not', 'is not'], ['before', 'is less than'], ['after', 'is more than'], ['empty', 'is empty'], ['full', 'is not empty']],
  choice: [['is', 'is'], ['not', 'is not'], ['empty', 'is empty'], ['full', 'is not empty']],
  choices: [['has', 'contains'], ['not', 'does not contain'], ['empty', 'is empty'], ['full', 'is not empty']],
  date: [['is', 'is'], ['before', 'is before'], ['after', 'is after'], ['empty', 'is empty'], ['full', 'is not empty']],
  check: [['full', 'is ticked'], ['empty', 'is not ticked']],
};
export const needsValue = (f: Filter) => f.is !== 'empty' && f.is !== 'full';
/** A date filter can say "today", which is another day tomorrow. */
export const TODAY = 'today';
/** A filter that is not finished yet hides nothing. */
export const works = (f: Filter, field: Field | undefined): field is Field => !!field && ASKS[field.kind].some(([is]) => is === f.is) && (!needsValue(f) || (f.value !== undefined && f.value !== ''));
export function passes(row: Item, field: Field, f: Filter): boolean {
  const v = valueOf(row, field);
  if (f.is === 'empty') return v === null;
  if (f.is === 'full') return v !== null;
  const want = field.kind === 'date' && f.value === TODAY ? today() : f.value!;
  if (v === null) return f.is === 'not';
  if (f.is === 'before') return v < want;
  if (f.is === 'after') return v > want;
  const low = (x: Value) => String(x).toLowerCase().trim();
  const hit = Array.isArray(v) ? v.includes(String(want)) : field.kind === 'text' || field.kind === 'link' ? f.is === 'has' ? low(v).includes(low(want)) : low(v) === low(want) : v === want;
  return hit === (f.is !== 'not');
}
export function filtered(rows: Item[], fields: Field[], filter: BaseView['filter'] = []): Item[] {
  const by = filter.flatMap(f => { const field = fields.find(x => x.id === f.field); return works(f, field) ? [{ f, field }] : []; });
  return by.length ? rows.filter(r => by.every(({ f, field }) => passes(r, field, f))) : rows;
}
/** The details a new row needs to show up in a filtered view. */
export function madeFor(fields: Field[], filter: BaseView['filter'] = []): Partial<Item> {
  const out: Partial<Item> = {};
  for (const f of filter) {
    const field = fields.find(x => x.id === f.field);
    if (!works(f, field) || field.id === NAME) continue;
    if (field.kind === 'check') { if (f.is === 'full') Object.assign(out, setting(field, true)); continue; }
    if (f.is === 'is' && field.kind !== 'text') Object.assign(out, setting(field, field.kind === 'date' && f.value === TODAY ? today() : f.value!));
    if (f.is === 'has' && field.kind === 'choices') Object.assign(out, setting(field, [String(f.value)]));
  }
  return out;
}

/* ---------- turning a field into another kind ---------- */
export const readNumber = (s: string) => { const t = s.trim().replace(/[\s,](?=\d{3}(\D|$))/g, '').replace(/^\+/, ''); return /^-?(\d+\.?\d*|\.\d+)$/.test(t) ? Number(t) : null; };
/** A date typed in words or numbers. Dates like 3/4 mean different days in different places, so those are not guessed. */
export function readDate(s: string): string | null {
  const t = s.trim(), iso = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(t);
  if (iso) { const d = new Date(+iso[1], +iso[2] - 1, +iso[3]); return d.getMonth() === +iso[2] - 1 ? dayOf(d) : null; }
  if (!/[a-z]{3}/i.test(t) || !/\d/.test(t) || t.length > 30) return null;
  const d = new Date(/\d{4}/.test(t) ? t : `${t} ${new Date().getFullYear()}`);
  return isNaN(+d) ? null : dayOf(d);
}
/** Turns text into a value of a kind. `make` gives the id of the choice with a name. Undefined when it doesn't fit. */
export function fromText(s: string, kind: FieldKind, make: (name: string) => string | undefined): Value | undefined {
  const t = s.trim();
  if (!t) return null;
  switch (kind) {
    case 'number': return readNumber(t) ?? undefined;
    case 'date': return readDate(t) ?? undefined;
    case 'check': return /^(yes|true|x|done|1|✓)$/i.test(t) ? true : /^(no|false|0)$/i.test(t) ? null : undefined;
    case 'choice': return make(t);
    case 'choices': { const ids = t.split(',').map(x => x.trim()).filter(Boolean).map(make); return ids.every(i => i !== undefined) ? [...new Set(ids as string[])] : undefined; }
    default: return t;
  }
}
/**
 * Changes what kind of values a field holds. Gives the field as it becomes, the rows with a new value, and the text of
 * values that have no place in the new kind, so that these can be kept somewhere else.
 */
export function convert(field: Field, kind: FieldKind, rows: Item[]): { field: Field; values: Map<string, Value>; left: Map<string, string> } {
  const choices = [...field.choices ?? []], values = new Map<string, Value>(), left = new Map<string, string>();
  const make = (name: string) => { let c = choices.find(x => x.name.toLowerCase() === name.toLowerCase()); if (!c) choices.push(c = newChoice(name.slice(0, 80), choices)); return c.id; };
  for (const r of rows) {
    const raw = r[`p:${field.id}`], v = valueOf(r, field);
    if (raw === undefined || raw === null || raw === false || raw === '' || (Array.isArray(raw) && !raw.length)) continue;
    if (v === null) { values.set(r.id, null); left.set(r.id, String(raw)); continue; }   // from before an earlier change
    if (kind === 'choices' && field.kind === 'choice') { values.set(r.id, [v as string]); continue; }
    if (kind === 'choice' && field.kind === 'choices') { const ids = v as string[]; values.set(r.id, ids[0]); if (ids.length > 1) left.set(r.id, detailText(r, field)); continue; }
    const text = field.kind === 'date' ? String(v) : detailText(r, field), next = fromText(text, kind, make);
    values.set(r.id, next ?? null);
    if (next === undefined) left.set(r.id, text);
  }
  const { choices: _, ...rest } = field;
  return { field: { ...rest, kind, ...((choices.length || kind === 'choice' || kind === 'choices') && { choices }) }, values, left };
}

/* ---------- links ---------- */
/** The address behind what was typed, when it is one that is safe to open. */
export function address(s: string): string | null {
  const t = s.trim();
  if (/^#\/\w/.test(t) || /^(https?:\/\/|mailto:|tel:)\S+$/i.test(t)) return t;
  if (/^[\w.+-]+@[\w-]+\.[\w.-]+$/.test(t)) return `mailto:${t}`;
  return /^[\w-]+(\.[\w-]+)+([/?#:]\S*)?$/.test(t) ? `https://${t}` : null;
}
export const shortLink = (s: string) => s.replace(/^(https?:\/\/)?(www\.)?/i, '').replace(/^mailto:/i, '').replace(/\/$/, '');
