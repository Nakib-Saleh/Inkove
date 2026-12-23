// What a database is made of: its fields, its views, and the details of its rows. Small on purpose, because lists and
// search use it. Everything else about databases is in src/base and is loaded when one is opened.
import type { BaseView, Choice, Detail, DocJson, Field, Item } from './types';

/** The name of a page is the first field of every database. It is kept as `f:name` only when it was renamed or made wider. */
export const NAME = 'name';
export const nameField = (base: Item): Field => ({ id: NAME, name: 'Name', kind: 'text', ...base[`f:${NAME}`], order: -Infinity });
const list = <T extends { id: string; order: number }>(item: Item, start: string) =>
  Object.entries(item).filter(([k, v]) => k.startsWith(start) && v).map(([, v]) => v as T).sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : 1));
/** The fields of a database in order, without the name. */
export const fieldsOf = (base: Item) => list<Field>(base, 'f:').filter(f => f.id !== NAME);
export const viewsOf = (base: Item) => list<BaseView>(base, 'v:');

/**
 * The choice with this id. The id has the first name of the choice in it: when two devices add a choice to the same
 * field at the same time, only one list of choices stays, and the rows with the other choice still show what it was.
 */
export function choiceOf(field: Field, id: Detail | null | undefined): Choice | undefined {
  if (typeof id !== 'string') return undefined;
  const at = id.indexOf(':');
  return field.choices?.find(c => c.id === id) ?? (at > 0 ? { id, name: id.slice(at + 1), color: 'grey' } : undefined);
}
/** A date as people write it. The year only shows when it isn't this one. */
export function dateText(day: string, weekday = false) {
  const [y, m, d] = day.split('-').map(Number), date = new Date(y, m - 1, d);
  return isNaN(+date) ? day : date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', ...(weekday && { weekday: 'long' }), ...(y !== new Date().getFullYear() && { year: 'numeric' }) });
}
/** A detail in plain words. Empty when there is nothing. */
export function detailText(row: Item, field: Field): string {
  const v = field.id === NAME ? row.title : row[`p:${field.id}`];
  if (v === null || v === undefined || v === '') return '';
  switch (field.kind) {
    case 'choice': return choiceOf(field, v)?.name ?? '';
    case 'choices': return (Array.isArray(v) ? v : [v]).map(c => choiceOf(field, c as string)?.name).filter(Boolean).join(', ');
    case 'date': return dateText(String(v));
    case 'check': return v === true ? 'Yes' : '';
    default: return String(v);
  }
}
/** The same page with other ids for the pages it shows. */
export function relink(doc: DocJson, ids: Map<string, string>): DocJson {
  const walk = (n: DocJson): DocJson => {
    const to = n.type === 'page' ? ids.get(n.attrs?.id as string) : undefined, content = n.content?.map(walk);
    const marks = n.marks?.map(m => { const at = m.type === 'link' ? /^#\/(page|base)\/(.+)$/.exec(String(m.attrs?.href)) : null, id = at && ids.get(at[2]); return id ? { ...m, attrs: { ...m.attrs, href: `#/${at[1]}/${id}` } } : m; });
    return { ...n, ...(to && { attrs: { ...n.attrs, id: to } }), ...(content && { content }), ...(marks && { marks }) };
  };
  return walk(doc);
}
