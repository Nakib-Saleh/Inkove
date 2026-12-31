// What a typed page can contain. Saved pages use these names, so never rename or remove one.
import { Schema, type MarkSpec, type NodeSpec } from 'prosemirror-model';
import { tableNodes } from 'prosemirror-tables';
import { homeHref } from '../data/links';
import { inkNode } from './ink-node';

const tables = tableNodes({
  tableGroup: 'block', cellContent: 'paragraph',
  cellAttributes: { align: { default: null, getFromDOM: d => d.style.textAlign || d.getAttribute('align') || null, setDOMAttr: (v, a) => { if (v) a.style = `${(a.style as string | undefined) ?? ''}text-align:${v as string};`; } } },
});
/** The formula inside something copied from a web page, such as ChatGPT or Wikipedia. */
const texIn = (d: HTMLElement) => (d.querySelector('annotation[encoding="application/x-tex"]')?.textContent ?? d.getAttribute('data-tex') ?? '').trim();

const nodes: Record<string, NodeSpec> = {
  doc: { content: 'block+' },
  paragraph: { content: 'inline*', group: 'block', parseDOM: [{ tag: 'p' }], toDOM: () => ['p', 0] },
  heading: {
    attrs: { level: { default: 1 } }, content: 'inline*', group: 'block', defining: true,
    // Level 0 is the name of a group of places on a whiteboard, with very big letters.
    parseDOM: [{ tag: 'h1[data-title]', attrs: { level: 0 }, priority: 60 }, ...[1, 2, 3, 4, 5, 6].map(level => ({ tag: `h${level}`, attrs: { level } }))], toDOM: n => n.attrs.level ? [`h${n.attrs.level}`, 0] : ['h1', { 'data-title': '' }, 0],
  },
  blockquote: { content: 'block+', group: 'block', defining: true, parseDOM: [{ tag: 'blockquote' }], toDOM: () => ['blockquote', 0] },
  code_block: {
    attrs: { lang: { default: '' } }, content: 'text*', marks: '', group: 'block', code: true, defining: true,
    parseDOM: [{ tag: 'pre', preserveWhitespace: 'full', getAttrs: d => ({ lang: d.getAttribute('data-lang') ?? /language-(\S+)/.exec(d.querySelector('code')?.className ?? '')?.[1] ?? '' }) }],
    toDOM: n => ['pre', { 'data-lang': n.attrs.lang as string }, ['code', 0]],
  },
  /** Something from a .md file that the app has no way to show. Kept word for word. */
  raw: {
    content: 'text*', marks: '', group: 'block', code: true, defining: true,
    parseDOM: [{ tag: 'pre[data-raw]', preserveWhitespace: 'full', priority: 60 }], toDOM: () => ['pre', { 'data-raw': '' }, ['code', 0]],
  },
  divider: { group: 'block', parseDOM: [{ tag: 'hr' }], toDOM: () => ['hr'] },
  bullet_list: { content: 'list_item+', group: 'block list', parseDOM: [{ tag: 'ul' }], toDOM: () => ['ul', 0] },
  ordered_list: {
    attrs: { start: { default: 1 } }, content: 'list_item+', group: 'block list',
    parseDOM: [{ tag: 'ol', getAttrs: d => ({ start: Number(d.getAttribute('start') ?? 1) || 0 }) }],
    toDOM: n => ['ol', n.attrs.start === 1 ? {} : { start: n.attrs.start as number }, 0],
  },
  /** `checked` is null for a plain item, true or false for one with a checkbox. */
  list_item: {
    attrs: { checked: { default: null } }, content: 'block+', defining: true,
    parseDOM: [{ tag: 'li', getAttrs: d => {
      const box = d.querySelector<HTMLInputElement>(':scope > input[type=checkbox], :scope > p > input[type=checkbox], :scope > label > input[type=checkbox]'), own = d.getAttribute('data-checked');
      return { checked: own !== null ? own === 'true' : box ? box.checked : null };
    } }],
    toDOM: n => ['li', n.attrs.checked === null ? {} : { 'data-checked': String(n.attrs.checked) }, 0],
  },
  toggle: {
    attrs: { open: { default: true } }, content: 'toggle_title block*', group: 'block', defining: true, isolating: true,
    parseDOM: [{ tag: 'details', getAttrs: () => ({ open: true }) }], toDOM: n => ['details', n.attrs.open ? { open: '' } : {}, 0],
  },
  /** `level` makes it a heading. 0 is a plain toggle. */
  toggle_title: {
    attrs: { level: { default: 0 } }, content: 'inline*', defining: true,
    parseDOM: [{ tag: 'summary', getAttrs: e => ({ level: Number(e.dataset.level ?? e.querySelector('h1, h2, h3, h4, h5, h6')?.tagName[1] ?? 0) }) }],
    toDOM: n => ['summary', n.attrs.level ? { 'data-level': String(n.attrs.level) } : {}, 0],
  },
  math_block: {
    attrs: { tex: { default: '' } }, group: 'block', atom: true, defining: true,
    parseDOM: [{ tag: '.katex-display', priority: 70, getAttrs: d => { const tex = texIn(d); return tex ? { tex } : false; } }, { tag: 'div[data-tex]', getAttrs: d => ({ tex: d.getAttribute('data-tex') }) }],
    toDOM: n => ['div', { 'data-tex': n.attrs.tex as string }],
    leafText: n => ` ${n.attrs.tex as string} `,
  },
  page: { attrs: { id: {} }, group: 'block', atom: true, parseDOM: [{ tag: 'div[data-page]', getAttrs: d => ({ id: d.getAttribute('data-page') }) }], toDOM: n => ['div', { 'data-page': n.attrs.id as string }] },
  footnote_def: { attrs: { label: { default: '1' } }, content: 'block+', group: 'block', defining: true, parseDOM: [{ tag: 'aside[data-label]', getAttrs: d => ({ label: d.getAttribute('data-label') }) }], toDOM: n => ['aside', { 'data-label': n.attrs.label as string }, 0] },
  ...tables,
  ink: inkNode,

  text: { group: 'inline' },
  /** `display` is for a big formula in the middle of a sentence. */
  math: {
    attrs: { tex: { default: '' }, display: { default: false } }, inline: true, group: 'inline', atom: true,
    parseDOM: [
      { tag: 'span.katex', priority: 60, getAttrs: d => { const tex = texIn(d); return tex ? { tex, display: false } : false; } },
      { tag: 'math', getAttrs: d => { const tex = texIn(d); return tex ? { tex, display: false } : false; } },
      { tag: 'span[data-tex]', getAttrs: d => ({ tex: d.getAttribute('data-tex'), display: d.hasAttribute('data-display') }) },
    ],
    toDOM: n => ['span', { 'data-tex': n.attrs.tex as string, ...(n.attrs.display && { 'data-display': '' }) }],
    leafText: n => n.attrs.tex as string,
  },
  /** `src` is a web address, or `file:` and the id of a stored picture. `html` is the tag it came from, if it had more in it. */
  image: {
    attrs: { src: {}, alt: { default: '' }, title: { default: '' }, html: { default: null } }, inline: true, group: 'inline', draggable: true,
    parseDOM: [{ tag: 'img[src]', getAttrs: d => ({ src: d.getAttribute('data-src') ?? d.getAttribute('src'), alt: d.getAttribute('alt') ?? '', title: d.getAttribute('title') ?? '' }) }],
    toDOM: n => { const { src, alt, title } = n.attrs as Record<string, string>; return ['img', { ...(src.startsWith('file:') ? { src: '', 'data-src': src } : { src }), alt, ...(title && { title }) }]; },
  },
  footnote: { attrs: { label: { default: '1' } }, inline: true, group: 'inline', atom: true, parseDOM: [{ tag: 'sup[data-note]', getAttrs: d => ({ label: d.getAttribute('data-note') }) }], toDOM: n => ['sup', { 'data-note': n.attrs.label as string }, n.attrs.label as string] },
  hard_break: { inline: true, group: 'inline', selectable: false, linebreakReplacement: true, parseDOM: [{ tag: 'br' }], toDOM: () => ['br'], leafText: () => '\n' },
};

const simple = (tag: string, ...also: string[]): MarkSpec => ({ parseDOM: [tag, ...also].map(t => ({ tag: t })), toDOM: () => [tag, 0] });
const marks: Record<string, MarkSpec> = {
  link: {
    attrs: { href: {}, title: { default: '' } }, inclusive: false,
    parseDOM: [{ tag: 'a[href]', getAttrs: d => ({ href: homeHref(d.getAttribute('href')!), title: d.getAttribute('title') ?? '' }) }],
    toDOM: m => ['a', { href: m.attrs.href as string, ...(m.attrs.title && { title: m.attrs.title as string }), rel: 'noopener' }, 0],
  },
  strong: { parseDOM: [{ tag: 'strong' }, { tag: 'b', getAttrs: d => d.style.fontWeight !== 'normal' && null }, { style: 'font-weight', getAttrs: v => /^(bold(er)?|[6-9]\d\d)$/.test(v) && null }], toDOM: () => ['strong', 0] },
  em: { parseDOM: [{ tag: 'em' }, { tag: 'i' }, { style: 'font-style=italic' }], toDOM: () => ['em', 0] },
  strike: simple('s', 'del', 'strike'),
  underline: simple('u'),
  highlight: simple('mark'),
  sub: simple('sub'),
  sup: { ...simple('sup'), parseDOM: [{ tag: 'sup:not([data-note])' }] },
  /** HTML inside a sentence that the app can't show. */
  html: { inclusive: false, parseDOM: [{ tag: 'code[data-html]', priority: 60 }], toDOM: () => ['code', { 'data-html': '' }, 0] },
  code: { ...simple('code'), code: true, parseDOM: [{ tag: 'code' }] },
};

export const schema = new Schema({ nodes, marks });
