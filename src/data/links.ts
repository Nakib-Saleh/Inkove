// Links between pages, notebooks and databases, as they are kept in the text of a page.
//
// A link is an ordinary link mark with an address like #/page/<id>, so every version of the app can
// read it. When its title is the same as its text, the text is the name that the item had when the
// link was made: then the page shows the item's present name instead (see text/links.ts). A link
// with words of its own, such as [the second](week2.md), keeps them.
import type { DocJson, StrokeRec } from './types';
import { movedWindow, shownMark, windowOf } from './window-id';

export interface Target { at: 'page' | 'notebook' | 'base'; id: string; /** A page of the notebook. */ page?: string }
export function targetOf(href: unknown): Target | null {
  const x = typeof href === 'string' ? /^#\/(page|notebook|base)\/([\w-]+)(?:\/([\w-]+))?\/?$/.exec(href) : null;
  return x && { at: x[1] as Target['at'], id: x[2], ...(x[3] && x[1] === 'notebook' && { page: x[3] }) };
}
/** Where this copy of the app is on the web, without what is open in it. */
const home = () => typeof location === 'undefined' ? '' : location.origin + location.pathname.replace(/index\.html$/, '');
/** An address of this app as it is kept in a page, also when it was copied from the address bar. Other addresses stay as they are. */
export const homeHref = (href: string) => { const h = home(); return h && href.startsWith(`${h}#/`) && targetOf(href.slice(h.length)) ? href.slice(h.length) : href; };
/** The same, for use outside the app. */
export const awayHref = (href: string) => targetOf(href) ? home() + href : href;

type Mark = NonNullable<DocJson['marks']>[number];
const linkOf = (n: DocJson) => n.marks?.find(m => m.type === 'link');
/** A link in a line: `from` and `to` count its pieces of text. `times` is how often the name is in it, and 0 for a link with words of its own. */
export interface Run { from: number; to: number; href: string; title: string; target: Target; times: number }
/** The links inside Inkove in one line of text. */
export function runsIn(line: DocJson[]): Run[] {
  const out: Run[] = [];
  for (let i = 0; i < line.length;) {
    const { href, title = '' } = (linkOf(line[i])?.attrs ?? {}) as { href?: string; title?: string }, target = targetOf(href), from = i++;
    if (!target) continue;
    while (i < line.length && linkOf(line[i])?.attrs?.href === href && (linkOf(line[i])!.attrs!.title ?? '') === title) i++;
    const run = line.slice(from, i), text = run.map(n => n.text ?? '\ufffc').join(''), times = title ? text.length / title.length : 0;
    out.push({ from, to: i, href: href!, title, target, times: Number.isInteger(times) && title.repeat(times) === text ? times : 0 });
  }
  return out;
}

const walk = (n: DocJson, f: (n: DocJson) => void) => { f(n); n.content?.forEach(c => walk(c, f)); };
/** The ids of everything a page links to or shows. */
export function linksOf(doc: DocJson): string[] {
  const out = new Set<string>();
  walk(doc, n => {
    if (n.type === 'page' && typeof n.attrs?.id === 'string') { const w = windowOf(n.attrs.id); if (w) { out.add(w.book); out.add(shownMark(w.page)); } else out.add(n.attrs.id); }
    const t = targetOf(linkOf(n)?.attrs?.href);
    if (t) { out.add(t.id); if (t.page) out.add(t.page); }
  });
  return [...out];
}

/** Changes the links in a page. `to` gives the new name (for links that show one), address and title, or null to leave a link as it is. */
export function changeLinks(doc: DocJson, to: (run: Run) => { text?: string; href: string; title: string } | null): DocJson {
  if (!doc.content) return doc;
  if (!doc.content.some(c => c.marks)) return { ...doc, content: doc.content.map(c => changeLinks(c, to)) };
  const out: DocJson[] = [], line = doc.content;
  let at = 0;
  for (const run of runsIn(line)) {
    const next = to(run);
    if (!next) continue;
    const marks = (n: DocJson) => n.marks!.map((m): Mark => m.type === 'link' ? { ...m, attrs: { ...m.attrs, href: next.href, title: next.title } } : m);
    out.push(...line.slice(at, run.from), ...run.times && next.text ? [{ type: 'text', text: next.text.repeat(run.times), marks: marks(line[run.from]) }] : line.slice(run.from, run.to).map(n => ({ ...n, marks: marks(n) })));
    at = run.to;
  }
  return at ? { ...doc, content: [...out, ...line.slice(at)] } : doc;
}
/** The address after things were copied: `ids` gives the copy of each item and notebook page. */
export function movedHref(href: string, ids: Map<string, string>) {
  const t = targetOf(href);
  return t && (ids.has(t.id) || (t.page && ids.has(t.page))) ? `#/${t.at}/${ids.get(t.id) ?? t.id}${t.page ? `/${ids.get(t.page) ?? t.page}` : ''}` : href;
}
export const movedStrokes = <T extends Pick<StrokeRec, 'link'>>(list: T[], ids: Map<string, string>) => list.map(s => s.link ? { ...s, link: movedHref(s.link, ids) } : s);
/** Makes the links in a copied page point to the other copies. */
export function relink(doc: DocJson, ids: Map<string, string>): DocJson {
  const pages = (n: DocJson): DocJson => n.type === 'page' ? { ...n, attrs: { ...n.attrs, id: ids.get(n.attrs!.id as string) ?? movedWindow(n.attrs!.id as string, ids) } }
    : n.type === 'ink' ? { ...n, attrs: { ...n.attrs, strokes: movedStrokes(n.attrs!.strokes as StrokeRec[], ids) } } : n.content ? { ...n, content: n.content.map(pages) } : n;
  return changeLinks(pages(doc), r => ({ href: movedHref(r.href, ids), title: r.title }));
}
