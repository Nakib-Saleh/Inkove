// Turns Markdown into a page and back. Formulas are taken out first (see math.ts), and anything the
// app can't show is kept word for word.
import type { AlignType, BlockContent, Definition, DefinitionContent, Image, List, ListItem, Nodes, Parent, PhrasingContent, RootContent, Table } from 'mdast';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { gfmFromMarkdown, gfmToMarkdown } from 'mdast-util-gfm';
import { toMarkdown, type Handle, type Info, type State } from 'mdast-util-to-markdown';
import { gfm } from 'micromark-extension-gfm';
import { Fragment, type Mark, type Node } from 'prosemirror-model';
import { homeHref } from '../data/links';
import { HAS_COLUMNS, hold, parts, release, writeInline, type Held } from './math';
import { schema } from './schema';

const n = schema.nodes, m = schema.marks;

/* ---------- reading ---------- */

/** HTML tags inside a sentence that have a style of their own here. */
const TAGS: Record<string, Mark> = {
  u: m.underline.create(), ins: m.underline.create(), mark: m.highlight.create(), sub: m.sub.create(), sup: m.sup.create(), b: m.strong.create(), strong: m.strong.create(),
  i: m.em.create(), em: m.em.create(), s: m.strike.create(), del: m.strike.create(),
};
interface Reading { held: Held; links: Map<string, Definition>; used: Set<string> }

export function parseMarkdown(source: string): Node {
  source = source.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const front = /^---[ \t]*\n(?:[^\n]*\n)*?(?:---|\.\.\.)[ \t]*(?:\n|$)/.exec(source), out: Node[] = [];
  // The settings block that Obsidian and others put at the top.
  if (front && /^---[ \t]*\n[\w-]+[ \t]*:/.test(front[0])) { out.push(code('raw', front[0].trimEnd())); source = source.slice(front[0].length); }
  out.push(...read(source));
  return n.doc.create(null, out.length ? out : [n.paragraph.create()]);
}
function read(source: string): Node[] {
  const held = hold(source), tree = fromMarkdown(held.text, { extensions: [gfm({ singleTilde: false })], mdastExtensions: [gfmFromMarkdown()] });
  const r: Reading = { held, links: new Map(), used: new Set() };
  const look = (node: Nodes) => { if (node.type === 'definition' && !r.links.has(node.identifier)) r.links.set(node.identifier, node); if ('children' in node) (node as Parent).children.forEach(look); };
  look(tree);
  return blocks(tree.children, r);
}
const code = (type: 'raw' | 'code_block', text: string, lang = '') => n[type].create(type === 'raw' ? null : { lang }, text ? schema.text(text) : null);
const filled = (list: Node[]) => list.length ? list : [n.paragraph.create()];

function blocks(list: RootContent[], r: Reading): Node[] {
  const out: Node[] = [], later: Definition[] = [];
  for (let i = 0; i < list.length; i++) {
    const b = list[i];
    switch (b.type) {
      case 'paragraph': out.push(paragraph(inline(b.children, r))); break;
      case 'heading': out.push(n.heading.create({ level: b.depth }, trimmed(inline(b.children, r)))); break;
      case 'blockquote': out.push(n.blockquote.create(null, filled(blocks(b.children, r)))); break;
      case 'thematicBreak': out.push(n.divider.create()); break;
      case 'list': {
        const items = b.children.map(item => listItem(item, r));
        out.push(b.ordered ? n.ordered_list.create({ start: b.start ?? 1 }, items) : n.bullet_list.create(null, items));
        break;
      }
      case 'code': {
        const only = parts(b.value.trim(), r.held), lang = [b.lang, b.meta].filter(Boolean).join(' ');
        // A formula with a deep indent looks like code to Markdown, but it's still a formula.
        if (!lang && only.length === 1 && typeof only[0] !== 'string' && only[0].display && b.position && !/^[ \t>]*[`~]/.test(r.held.text.slice(b.position.start.offset))) out.push(n.math_block.create({ tex: only[0].tex }));
        else if (lang === 'math') out.push(n.math_block.create({ tex: release(b.value, r.held).trim() }));
        else out.push(code('code_block', release(b.value, r.held), release(lang, r.held)));
        break;
      }
      case 'table': {
        const align = b.align ?? [], width = Math.max(...b.children.map(row => row.children.length));
        out.push(n.table.create(null, b.children.map((row, y) => n.table_row.create(null, Array.from({ length: width }, (_, x) =>
          n[y ? 'table_cell' : 'table_header'].create({ align: align[x] ?? null }, n.paragraph.create(null, trimmed(inline(row.children[x]?.children ?? [], r)).map(withBars))))))));
        break;
      }
      case 'html': {
        const made = toggle(list, i, r);
        if (made) { out.push(made.node); i = made.end; break; }
        const html = release(b.value, r.held).trim();
        if (html === '<!---->') break;   // only there to keep two lists apart
        if (/^<br\s*\/?>$/i.test(html)) { out.push(n.paragraph.create()); break; }
        const picture = pictureOf(html);
        out.push(picture ? n.paragraph.create(null, picture) : code('raw', html));
        break;
      }
      case 'footnoteDefinition': out.push(n.footnote_def.create({ label: release(b.label ?? b.identifier, r.held) }, filled(blocks(b.children, r)))); break;
      case 'definition': later.push(b); break;
      default: { const at = (b as Nodes).position; if (at) out.push(code('raw', release(r.held.text.slice(at.start.offset, at.end.offset), r.held))); }
    }
  }
  // Addresses that no link uses are often comments, so they are kept too.
  for (const d of later) if (!used(d, r)) out.push(code('raw', release(r.held.text.slice(d.position!.start.offset, d.position!.end.offset), r.held)));
  return out;
}
const used = (d: Definition, r: Reading) => r.links.get(d.identifier) === d && new RegExp(`\\[${d.label?.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') ?? ''}\\](?!:)`, 'i').test(r.held.text);

/** Bars are written as \vert in tables (see math.ts). They look the same, so here they become bars again. */
const withBars = (c: Node) => {
  const tex = c.type === n.math ? c.attrs.tex as string : '';
  return /\\[vV]ert(?![a-zA-Z])/.test(tex) && !HAS_COLUMNS.test(tex) ? n.math.create({ ...c.attrs, tex: tex.replace(/\\\\|\\([vV])ert(?![a-zA-Z]) ?/g, (all, v?: string) => v === 'v' ? '|' : v ? '\\|' : all) }, null, c.marks) : c;
};
/** A paragraph that is only a big formula becomes a formula block. */
function paragraph(content: Node[]) {
  content = trimmed(content);
  const only = content.length === 1 ? content[0] : null;
  return only?.type === n.math && only.attrs.display && !only.marks.length ? n.math_block.create({ tex: only.attrs.tex as string }) : n.paragraph.create(null, content);
}
function listItem(item: ListItem, r: Reading) {
  let checked = item.checked ?? null, content = filled(blocks(item.children as RootContent[], r));
  const first = content[0];
  // Markdown has no way to write an empty checkbox, so "[ ]" alone is read as one.
  const empty = checked === null && first.type === n.paragraph ? /^\[([ xX])\]$/.exec(first.textContent) : null;
  if (empty) { checked = empty[1] !== ' '; content = [n.paragraph.create(), ...content.slice(1)]; }
  if (checked !== null && first.type === n.math_block) content = [n.paragraph.create(null, n.math.create({ tex: first.attrs.tex as string, display: true })), ...content.slice(1)];
  return n.list_item.create({ checked }, content);
}
/** Spaces and line breaks at the ends of a line mean nothing in Markdown. */
function trimmed(list: Node[]) {
  list = [...list];
  const end = (first: boolean) => {
    for (;;) {
      const at = first ? 0 : list.length - 1, node = list[at];
      if (!node) return;
      if (node.type === n.hard_break) { list.splice(at, 1); continue; }
      if (!node.isText || node.marks.some(x => x.type === m.code)) return;
      const text = first ? node.text!.replace(/^[ \t]+/, '') : node.text!.replace(/[ \t]+$/, '');
      if (text) { if (text !== node.text) list[at] = schema.text(text, node.marks); return; }
      list.splice(at, 1);
    }
  };
  end(true); end(false);
  return list;
}

const attribute = (tag: string, name: string) => { const x = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(tag); return x ? unescape(x[1] ?? x[2] ?? x[3]) : null; };
const unescape = (s: string) => s.replace(/&quot;/g, '"').replace(/&#39;/g, '\'').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
function pictureOf(html: string) {
  if (!/^<img\s[^>]*>$/i.test(html)) return null;
  const src = attribute(html, 'src');
  return src ? n.image.create({ src, alt: attribute(html, 'alt') ?? '', title: attribute(html, 'title') ?? '', html }) : null;
}

function inline(list: PhrasingContent[], r: Reading, marks: readonly Mark[] = []): Node[] {
  const out: Node[] = [], plus = (mark: Mark) => mark.addToSet(marks);
  const address = (url: string) => release(url, r.held).replace(/\\([()[\]])/g, '$1');
  const picture = (node: { alt?: string | null }, url: string, title?: string | null) => n.image.create({ src: address(url), alt: release(node.alt ?? '', r.held), title: release(title ?? '', r.held) }, null, marks);
  const linked = (children: PhrasingContent[], url: string, title?: string | null) => inline(children, r, plus(m.link.create({ href: homeHref(address(url)), title: release(title ?? '', r.held) })));
  for (let i = 0; i < list.length; i++) {
    const c = list[i];
    switch (c.type) {
      case 'text':
        for (const p of parts(c.value, r.held)) {
          if (typeof p !== 'string') out.push(n.math.create({ tex: p.tex, display: p.display }, null, marks));
          else out.push(schema.text(p.replace(/[ \t]*\n[ \t]*/g, ' '), marks));
        }
        break;
      case 'strong': out.push(...inline(c.children, r, plus(m.strong.create()))); break;
      case 'emphasis': out.push(...inline(c.children, r, plus(m.em.create()))); break;
      case 'delete': out.push(...inline(c.children, r, plus(m.strike.create()))); break;
      case 'inlineCode': out.push(schema.text(release(c.value, r.held).replace(/\n/g, ' '), plus(m.code.create()))); break;
      case 'break': out.push(n.hard_break.create(null, null, marks)); break;
      case 'link': out.push(...linked(c.children, c.url, c.title)); break;
      case 'image': out.push(picture(c, c.url, c.title)); break;
      case 'linkReference': { const d = r.links.get(c.identifier); out.push(...d ? linked(c.children, d.url, d.title) : inline(c.children, r, marks)); break; }
      case 'imageReference': { const d = r.links.get(c.identifier); if (d) out.push(picture(c, d.url, d.title)); break; }
      case 'footnoteReference': out.push(n.footnote.create({ label: release(c.label ?? c.identifier, r.held) }, null, marks)); break;
      case 'html': {
        const html = release(c.value, r.held), name = /^<([a-z]+)>$/i.exec(html)?.[1].toLowerCase();
        if (/^<br\s*\/?>$/i.test(html)) { out.push(n.hard_break.create(null, null, marks)); break; }
        const image = pictureOf(html);
        if (image) { out.push(image.mark(marks)); break; }
        if (name && TAGS[name]) {
          let deep = 1, end = i + 1;
          for (; end < list.length; end++) {
            const x = list[end];
            if (x.type !== 'html') continue;
            if (x.value.toLowerCase() === `<${name}>`) deep++; else if (x.value.toLowerCase() === `</${name}>` && !--deep) break;
          }
          if (end < list.length) { out.push(...inline(list.slice(i + 1, end), r, plus(TAGS[name]))); i = end; break; }
        }
        out.push(schema.text(html.replace(/\n/g, ' '), plus(m.html.create())));
        break;
      }
    }
  }
  return [...Fragment.fromArray(out).content];
}

/** `<details>` is how Markdown files write a toggle. */
function toggle(list: RootContent[], at: number, r: Reading): { node: Node; end: number } | null {
  const text = (i: number) => { const b = list[i]; return b.type === 'html' ? release(b.value, r.held).trim() : ''; };
  const start = /^<details(\s+open(?:="[^"]*")?)?\s*>\s*(?:<summary>([\s\S]*?)<\/summary>)?/i.exec(text(at));
  if (!start) return null;
  const tail = text(at).slice(start[0].length), deep = (s: string) => (s.match(/<details[\s>]/gi) ?? []).length - (s.match(/<\/details>/gi) ?? []).length;
  let end = at, open = deep(text(at)), inside: Node[];
  if (open === 0) {   // all of it is in one piece
    if (!/<\/details>$/i.test(tail)) return null;
    inside = read(tail.replace(/<\/details>$/i, '').trim());
  } else {
    while (open > 0 && ++end < list.length) open += deep(text(end));
    if (open !== 0 || !/^<\/details>$/i.test(text(end))) return null;
    inside = [...tail.trim() ? read(tail.trim()) : [], ...blocks(list.slice(at + 1, end), r)];
  }
  // A toggle heading is written as <summary><h2>...</h2></summary>, which other apps show as a heading too.
  const summary = (start[2] ?? '').replace(/\s*\n\s*/g, ' ').trim(), big = /^<h([1-6])(?:\s[^>]*)?>(.*)<\/h\1>$/i.exec(summary);
  const title = read((big ? big[2] : summary).trim())[0], level = big ? Number(big[1]) : title?.type === n.heading ? title.attrs.level as number : 0;
  const content = title?.type === n.paragraph || title?.type === n.heading ? title.content : title?.type === n.math_block ? Fragment.from(n.math.create({ tex: title.attrs.tex as string })) : title ? Fragment.from(title.textContent ? schema.text(title.textContent) : null) : Fragment.empty;
  return { node: n.toggle.create({ open: !!start[1] }, [n.toggle_title.create({ level }, content), ...inside]), end };
}

/* ---------- writing ---------- */

export interface Writing {
  /** Where a page inside this one can be found, or null if it's gone. */
  page?: (id: string) => { title: string; href: string } | null;
  /** The address for a stored picture. */
  image?: (id: string) => string;
}
/** Text that is already finished Markdown. */
interface Ready { type: 'inkove'; value: string; tex?: string; display?: boolean }
const ready = (value: string) => ({ type: 'inkove', value }) as unknown as PhrasingContent;

const asReady: Handle = (node: Ready, parent, _: State, info: Info) => {
  if (node.tex === undefined) return node.value;
  if (!node.display) return writeInline(node.tex, { before: info.before, after: info.after, table: parent?.type === 'tableCell' || _.stack.includes('tableCell') });
  return (info.before === '$' ? ' ' : '') + (node.tex.includes('$$') || /(^|[^\\])\$$/.test(node.tex) ? `\\[${node.tex}\\]` : `$$${node.tex}$$`);
};
(asReady as Handle & { peek: Handle }).peek = (node: Ready) => node.tex === undefined ? node.value.charAt(0) : '$';

const asText: Handle = (node: { value: string; data?: { dollars?: boolean } }, _, state: State, info: Info) => {
  let out = state.safe(node.value, info);
  // One $ alone can't be a formula. With more, each one says that it isn't.
  if (node.data?.dollars) out = out.replace(/\$/g, '\\$');
  // Obsidian's links and callouts, which would stop working there.
  out = out.replace(/\\\[\\\[([^\][\n]+?)\\?\]\\?\]/g, '[[$1]]').replace(/^\\\[!(\w+)\\?\]/, '[!$1]');
  out = out.replace(/^\\begin\{/, '\\\\begin{');
  if (/(^|[^\\])(\\\\)*\\$/.test(out)) out += '\\';
  return out;
};

export function writeMarkdown(doc: Node, ctx: Writing = {}): string {
  const out = toMarkdown({ type: 'root', children: toBlocks(doc, ctx) as RootContent[] }, {
    bullet: '-', bulletOther: '*', rule: '-', emphasis: '*', strong: '*', fences: true, listItemIndent: 'one', incrementListMarker: true, resourceLink: false,
    // Tables always get an empty line around them. Not every program sees them otherwise.
    join: [(a, b) => a.type === 'table' || b.type === 'table' ? 1 : undefined],
    extensions: [gfmToMarkdown({ tablePipeAlign: false })],
    handlers: { inkove: asReady, text: asText } as never,
  });
  return out.replace(/^\n+/, '');
}

function toBlocks(parent: Node, ctx: Writing): RootContent[] {
  const out: RootContent[] = [], html = (value: string) => { out.push({ type: 'html', value }); };
  let last = parent.childCount - 1;
  while (last > 0 && empty(parent.child(last))) last--;   // empty lines at the end mean nothing
  parent.forEach((b, _, i) => {
    if (b.type === n.toggle_title || i > last) return;
    switch (b.type.name) {
      case 'paragraph':
        if (empty(b)) { if (parent.type !== n.list_item && parent.type !== n.footnote_def && parent.childCount > 1) html('<br>'); else out.push({ type: 'paragraph', children: [] }); }
        else out.push({ type: 'paragraph', children: toInline(b, ctx) });
        break;
      case 'heading': out.push({ type: 'heading', depth: (b.attrs.level || 1) as 1, children: toInline(b, ctx) }); break;
      case 'blockquote': out.push({ type: 'blockquote', children: toBlocks(b, ctx) as BlockContent[] }); break;
      case 'code_block': { const [, lang, meta] = /^(\S*)\s*(.*)$/.exec(b.attrs.lang as string)!; out.push({ type: 'code', lang: lang || null, meta: meta || null, value: b.textContent }); break; }
      case 'raw': html(b.textContent); break;
      case 'divider': out.push({ type: 'thematicBreak' }); break;
      case 'math_block': { const tex = b.attrs.tex as string; out.push(ready(tex.includes('$$') ? `\\[\n${tex}\n\\]` : `$$\n${tex}\n$$`) as unknown as RootContent); break; }
      case 'bullet_list': case 'ordered_list': {
        const list: List = { type: 'list', ordered: b.type === n.ordered_list, start: b.type === n.ordered_list ? b.attrs.start as number : null, spread: false, children: [] };
        b.forEach(item => {
          const checked = item.attrs.checked as boolean | null, content = toBlocks(item, ctx) as (BlockContent | DefinitionContent)[], bare = checked !== null && empty(item.firstChild!);
          if (bare) content.splice(0, 1, { type: 'paragraph', children: [ready(checked ? '[x]' : '[ ]')] });
          // Two paragraphs need an empty line between them, or they would become one.
          list.children.push({ type: 'listItem', checked: bare ? null : checked, spread: content.some((c, j) => j > 0 && c.type === 'paragraph'), children: content });
        });
        out.push(list);
        break;
      }
      case 'table': {
        const align: AlignType[] = [];
        b.firstChild!.forEach(cell => { align.push(cell.attrs.align as AlignType); });
        const table: Table = { type: 'table', align, children: [] };
        b.forEach(row => { const cells: Table['children'][0]['children'] = []; row.forEach(cell => { cells.push({ type: 'tableCell', children: toInline(cell.firstChild!, ctx, true, row) }); }); table.children.push({ type: 'tableRow', children: cells }); });
        out.push(table);
        break;
      }
      case 'toggle': {
        const title = b.firstChild!, level = title.attrs.level as number, line = title.content.size ? toMarkdown({ type: 'paragraph', children: toInline(title, ctx, true) }, { extensions: [gfmToMarkdown()], emphasis: '*', handlers: { inkove: asReady, text: asText } as never }).trim() : '';
        html(`<details${b.attrs.open ? ' open' : ''}>\n<summary>${level ? `<h${level}>${line}</h${level}>` : line}</summary>`);
        out.push(...toBlocks(b, ctx));
        html('</details>');
        break;
      }
      case 'page': { const to = ctx.page?.(b.attrs.id as string); if (to) out.push({ type: 'paragraph', children: [{ type: 'link', url: to.href, children: [{ type: 'text', value: to.title }] }] }); break; }
      case 'footnote_def': out.push({ type: 'footnoteDefinition', identifier: b.attrs.label as string, label: b.attrs.label as string, children: toBlocks(b, ctx) as BlockContent[] }); break;
    }
  });
  return out;
}
const empty = (b: Node) => b.type === n.paragraph && trimmed([...b.content.content]).length === 0;

const HTML_FOR: Record<string, string> = { underline: 'u', highlight: 'mark', sub: 'sub', sup: 'sup' };
interface Piece { node: Node; marks: readonly Mark[] }
/** `line` is everything that ends up on the same line of the file. */
function toInline(block: Node, ctx: Writing, oneLine = false, line = block): PhrasingContent[] {
  let dollars = 0;
  line.descendants(c => { dollars += c.type === n.math ? 2 : c.isText ? c.text!.split('$').length - 1 : 0; });
  const data = dollars > 1 ? { dollars: true } : undefined;
  const leaf = ({ node, marks }: Piece): PhrasingContent => {
    if (node.type === n.math) return { type: 'inkove', value: '', tex: node.attrs.tex as string, display: node.attrs.display as boolean } as unknown as PhrasingContent;
    if (node.type === n.hard_break) return oneLine ? { type: 'html', value: '<br>' } : { type: 'break' };
    if (node.type === n.footnote) return { type: 'footnoteReference', identifier: node.attrs.label as string, label: node.attrs.label as string };
    if (node.type === n.image) {
      const { src, alt, title, html } = node.attrs as Record<string, string | null>, url = src!.startsWith('file:') ? ctx.image?.(src!.slice(5)) ?? src! : src!;
      if (html && !src!.startsWith('file:')) return { type: 'html', value: html };
      return { type: 'image', url, alt, title: title || null } as Image;
    }
    if (marks.some(x => x.type === m.html)) return { type: 'html', value: node.text! };
    if (marks.some(x => x.type === m.code)) return { type: 'inlineCode', value: node.text! };
    return { type: 'text', value: node.text!, data } as PhrasingContent;
  };
  const isLeafMark = (x: Mark) => x.type === m.code || x.type === m.html;
  // Marks that cover the longest stretch go on the outside.
  const build = (pieces: Piece[]): PhrasingContent[] => {
    const out: PhrasingContent[] = [];
    for (let i = 0; i < pieces.length;) {
      let best: Mark | null = null, end = i + 1;
      for (const x of pieces[i].marks) {
        if (isLeafMark(x)) continue;
        let j = i + 1;
        while (j < pieces.length && x.isInSet(pieces[j].marks)) j++;
        if (!best || j > end) { best = x; end = j; }
      }
      if (!best) { out.push(leaf(pieces[i++])); continue; }
      const mark = best, inside = build(pieces.slice(i, end).map(p => ({ node: p.node, marks: mark.removeFromSet(p.marks) }))), name = mark.type.name, tag = HTML_FOR[name];
      if (tag) out.push({ type: 'html', value: `<${tag}>` }, ...inside, { type: 'html', value: `</${tag}>` });
      else if (name === 'link') out.push({ type: 'link', url: mark.attrs.href as string, title: (mark.attrs.title as string) || null, children: inside } as PhrasingContent);
      else out.push({ type: ({ strong: 'strong', em: 'emphasis', strike: 'delete' } as const)[name as 'strong'], children: inside } as PhrasingContent);
      i = end;
    }
    return out;
  };
  return build(neat(trimmed(tidy(block))));
}
/** Moves spaces at the ends of bold words outside, because `** word **` isn't bold in Markdown. */
function neat(list: Node[]): Piece[] {
  const out: Piece[] = [];
  list.forEach((node, i) => {
    const marks = node.marks, keep = marks.filter(x => x.type === m.code || x.type === m.html || x.type === m.link);
    if (!node.isText || keep.some(x => x.type === m.code || x.type === m.html) || !marks.length) { out.push({ node, marks }); return; }
    const [, a, text, b] = /^(\s*)([\s\S]*?)(\s*)$/.exec(node.text!)!, shared = (other?: Node) => other ? marks.filter(x => x.isInSet(other.marks)) : [];
    if (!text) { const both = shared(list[i - 1]).filter(x => list[i + 1] && x.isInSet(list[i + 1].marks)); out.push({ node: schema.text(node.text!), marks: both }); return; }
    if (a) out.push({ node: schema.text(a), marks: shared(list[i - 1]) });
    out.push({ node: schema.text(text), marks });
    if (b) out.push({ node: schema.text(b), marks: shared(list[i + 1]) });
  });
  return out;
}
/** Line breaks that ended up inside the text itself become real ones. */
const tidy = (block: Node) => block.content.content.flatMap(c => c.isText && c.text!.includes('\n') && !c.marks.some(x => x.type === m.code) ? c.text!.split('\n').flatMap((t, i) => [...i ? [n.hard_break.create(null, null, c.marks)] : [], ...t ? [schema.text(t, c.marks)] : []]) : [c]);
