// A database as Markdown: a table whose names link to the files of its pages, and the details on top of each of those files.
import { choiceOf, fieldsOf, nameField } from '../data/bases';
import type { Field, Item } from '../data/types';
import { valueOf } from './model';

/** Dates stay as 2026-12-23 here, so that other apps can read and sort them. */
function plain(row: Item, field: Field): string | string[] {
  const v = valueOf(row, field);
  if (v === null) return '';
  if (Array.isArray(v)) return v.map(id => choiceOf(field, id)?.name ?? '').filter(Boolean);
  return field.kind === 'choice' ? choiceOf(field, v)?.name ?? '' : v === true ? 'Yes' : String(v);
}
const cell = (text: string) => text.replace(/\s*\n\s*/g, ' ').replace(/([\\|*_`<[\]])/g, '\\$1').trim();
/** `href` gives the file of a page, or null when it has nothing in it that needs one. */
export function tableOf(base: Item, rows: Item[], href: (row: Item) => string | null): string {
  const fields = fieldsOf(base), line = (cells: string[]) => `| ${cells.join(' | ')} |`;
  return [line([nameField(base), ...fields].map(f => cell(f.name))), line(['---', ...fields.map(f => f.kind === 'number' ? '---:' : '---')]), ...rows.map(r => {
    const to = href(r), name = cell(r.title || 'Untitled');
    return line([to ? `[${name}](${to.replace(/[()]/g, '\\$&')})` : name, ...fields.map(f => { const v = plain(r, f); return f.kind === 'link' && typeof v === 'string' ? v.replace(/\|/g, '%7C').replace(/\s+/g, ' ') : cell(Array.isArray(v) ? v.join(', ') : v); })]);
  })].join('\n') + '\n';
}
const safe = (text: string) => /^[\s\-?:,[\]{}#&*!|>'"%@`]|:\s|\s#|[\n,[\]{}]|\s$|:$|^(true|false|null|yes|no|~)$/i.test(text) ? JSON.stringify(text) : text;
/** The details of a page as a settings block, the usual place for them in a .md file. Joins the one that is there already. */
export function withDetails(text: string, row: Item, base: Item): string {
  const lines = fieldsOf(base).flatMap(f => { const v = plain(row, f); return v.length ? [`${safe(f.name)}: ${Array.isArray(v) ? `[${v.map(safe).join(', ')}]` : f.kind === 'check' ? 'true' : f.kind === 'text' || f.kind === 'choice' ? /^[\d.-]+$/.test(v) ? `"${v}"` : safe(v) : v}`] : []; });
  if (!lines.length) return text;
  return /^---\r?\n/.test(text) ? `---\n${lines.join('\n')}\n${text.replace(/^---\r?\n/, '')}` : `---\n${lines.join('\n')}\n---\n\n${text}`;
}
