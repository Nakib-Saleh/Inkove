import katex from 'katex';
import type { Node } from 'prosemirror-model';
import { describe, expect, it } from 'vitest';
import { hold } from '../src/text/math';
import { parseMarkdown, writeMarkdown } from '../src/text/markdown';
import { schema } from '../src/text/schema';

const formulas = (doc: Node) => { const out: [string, boolean][] = []; doc.descendants(n => { if (n.type.name === 'math') out.push([n.attrs.tex as string, n.attrs.display as boolean]); if (n.type.name === 'math_block') out.push([n.attrs.tex as string, true]); }); return out; };
const tex = (md: string) => formulas(parseMarkdown(md)).map(f => f[0]);
const shape = (md: string) => { const out: string[] = []; parseMarkdown(md).forEach(b => { out.push(b.type.name); }); return out.join(' '); };
/** Reads, writes and reads again, and expects the same page. */
const same = (md: string) => {
  const first = parseMarkdown(md), out = writeMarkdown(first), again = parseMarkdown(out);
  first.check();
  expect(again.toString(), out).toBe(first.toString());
  expect(again.toJSON()).toEqual(first.toJSON());
  expect(writeMarkdown(again)).toBe(out);
  return out;
};

describe('formulas', () => {
  it('reads every common style', () => {
    expect(tex('a $x_1^2$ b \\(y*z*w\\) c')).toEqual(['x_1^2', 'y*z*w']);
    expect(shape('$$a$$')).toBe('math_block'); expect(shape('\\[\na=1\n\\]')).toBe('math_block');
    expect(shape('Text\n$$\na\n$$\nmore')).toBe('paragraph math_block paragraph');
    expect(tex('$$P = \\begin{matrix}\n1 & 2 \\\\\n3 & 4\n\\end{matrix}$$')).toEqual(['P = \\begin{matrix}\n1 & 2 \\\\\n3 & 4\n\\end{matrix}']);
    expect(tex('```math\nx\n```\n\n$`y`$\n\n\\begin{align}\na &= b\n\\end{align}')).toEqual(['x', 'y', '\\begin{align}\na &= b\n\\end{align}']);
  });
  it('keeps a dollar sign that is inside a formula', () => {
    expect(tex('**$\\$0$** and **$\\$4$** are; $P(\\text{win } \\$4) = 1$')).toEqual(['\\$0', '\\$4', 'P(\\text{win } \\$4) = 1']);
    expect(same('Start with $\\$1, \\$2,$ or $\\$3$.')).toBe('Start with $\\$1, \\$2,$ or $\\$3$.\n');
  });
  it('knows prices are not formulas', () => {
    for (const s of ['It costs $5.', 'From $5 to $10, or $20 for two.', 'US$5 and US$10', 'It is $5-$10 now', '5$ or 10$ each', 'Pay \\$5 and \\$6']) expect(tex(s), s).toEqual([]);
    expect(tex('It costs $5 or $10. A formula $x^2$ costs $3.')).toEqual(['x^2']);
    expect(same('It costs $5.')).toBe('It costs $5.\n');
    expect(parseMarkdown(writeMarkdown(parseMarkdown('Between \\$5 and x\\$ now'))).textContent).toBe('Between $5 and x$ now');
  });
  it('leaves code alone', () => {
    expect(tex('`$a$` and ``b $c$`` \n\n```sh\necho $HOME $PATH$\n$$\n```\n\n    $indented$')).toEqual([]);
    expect(parseMarkdown('- x\n  ```\n  $a$\n  ```\n- $b$').textContent).toBe('x$a$b');
    expect(tex('`one tick $a$')).toEqual(['a']);
  });
  it('survives inside lists, quotes, tables, headings and bold text', () => {
    expect(tex('1. **A:**  \n   $$N = (I - Q)^{-1}$$\n2. B')).toEqual(['N = (I - Q)^{-1}']);
    expect(shape('1. **A:**  \n   $$N$$\n2. B')).toBe('ordered_list');
    expect(tex('> $$\n> a\n> b\n> $$\n> after')).toEqual(['a\nb']);
    expect(tex('| $|x|$ | $a \\mid b$ |\n|---|---|\n| $\\|v\\|$ | c |')).toEqual(['|x|', 'a \\mid b', '\\|v\\|']);
    expect(tex('# The $T_{ij}$ *and $a*b$*')).toEqual(['T_{ij}', 'a*b']);
    expect(shape('| a |\n|---|\n| b |\n$$x$$')).toBe('table math_block');
    expect(tex('text\n    $$x$$')).toEqual(['x']);
  });
  it('keeps bold text right next to a formula', () => {
    for (const s of ['**So:**$x$', 'word**$x$**word', '**$x$**এর', '*a*$x$*b*', '**a $x$**']) { expect(tex(s), s).toEqual(['x']); expect(parseMarkdown(s).textContent, s).not.toContain('*'); same(s); }
  });
  it('is not confused by a formula that never ends', () => {
    expect(shape('$$ never closed\n\n# Next\n\ntext')).toBe('paragraph heading paragraph');
    expect(shape('- costs $5\n- and 6$ more')).toBe('bullet_list');
    expect(tex('\\[not a formula\\] and \\[1\\] and \\(open')).toEqual([]);
  });
  it('writes formulas so that they read back the same', () => {
    const p = schema.nodes.paragraph, f = (t: string, display = false) => schema.nodes.math.create({ tex: t, display });
    for (const list of [[f('a'), f('b')], [f('a'), schema.text('5 apples')], [f('\\text{$x$}')], [schema.text('a\\'), f('x')], [f('a'), schema.text('$')], [schema.text('$5 '), f('a'), schema.text(' $')], [f('a', true), schema.text(' b')], [schema.text('b '), f('a', true), f('b')]]) {
      const doc = schema.nodes.doc.create(null, p.create(null, list));
      expect(parseMarkdown(writeMarkdown(doc)).toString(), writeMarkdown(doc)).toBe(doc.toString());
      expect(formulas(parseMarkdown(writeMarkdown(doc)))).toEqual(formulas(doc));
    }
  });
});

describe('Markdown', () => {
  it('keeps lists, checkboxes, tables, code, links and pictures', () => {
    same('- [x] done\n- [ ] open\n  - nested **bold *both***\n    1. deep\n\n       second paragraph\n    2. b\n- [ ]\n');
    same('3. three\n4. four\n\n| A | B |\n|---|:-:|\n| `x\\|y` | a<br>b |\n| ১ | বাংলা |\n');
    same('```js {1,2}\nconst a = "`";\n```\n\n[a *b*](https://x.com/a_b "t") ![alt *x*](a%20b.png "t") <https://y.com>\n\n---\n\n> q\n>\n> > r');
    same('Line one\\\nline two ~~gone~~ `co``de` <u>u *i*</u> H<sub>2</sub>O <mark>m</mark>');
  });
  it('keeps what it does not know, word for word', () => {
    const html = '<div align="center">\n  <video src="a.mp4"></video>\n</div>';
    expect(same(`Before\n\n${html}\n\nAfter`)).toContain(html);
    expect(same('A <kbd>Ctrl</kbd> key<!-- note -->')).toBe('A <kbd>Ctrl</kbd> key<!-- note -->\n');
    expect(same('---\ntitle: X\ntags: [a, b]\n---\n\n# X')).toContain('tags: [a, b]');
    expect(same('A note[^1].\n\n[^1]: The *text*.\n\n[//]: # (hidden)')).toContain('[//]: # (hidden)');
    expect(same('> [!note] Title\n> See [[Other page]] and ==this==')).toBe('> [!note] Title See [[Other page]] and ==this==\n');
    expect(same('A [link][1] here.\n\n[1]: https://a.com "T"')).toBe('A [link](https://a.com "T") here.\n');
  });
  it('keeps a formula in a quote in a list where it is', () => {
    same('- a\n  > $$\n  > x\n  > $$\n- b\n- > $$\n  > y\n  > $$\n  > c');
    expect(shape('- a\n  > $$\n  > x\n  > $$\n  > after\n- b')).toBe('bullet_list');
  });
  it('keeps toggle headings', () => {
    const level = (md: string) => parseMarkdown(md).firstChild!.firstChild!;
    expect(level('<details>\n<summary><h2>Part $x$</h2></summary>\n\na\n\n</details>').attrs.level).toBe(2);
    expect(level('<details>\n<summary>### Part</summary>\n\na\n\n</details>').textContent).toBe('Part');
    same('<details open>\n<summary><h3>Part **one** $x$</h3></summary>\n\n- a\n\n</details>');
  });
  it('reads toggles', () => {
    expect(shape('<details>\n<summary>More $x$</summary>\n\nHidden **text**\n\n<details><summary><b>In</b></summary>one</details>\n\n</details>\n\nAfter')).toBe('toggle paragraph');
    same('<details>\n<summary>More $x$</summary>\n\nHidden\n\n<details open><summary><b>In</b></summary>\n\n- a\n\n</details>\n\n</details>');
  });
  it('keeps empty lines between text', () => {
    const p = schema.nodes.paragraph, doc = schema.nodes.doc.create(null, [p.create(null, schema.text('a')), p.create(), p.create(), p.create(null, schema.text('b')), p.create()]);
    expect(parseMarkdown(writeMarkdown(doc)).toString()).toBe('doc(paragraph("a"), paragraph, paragraph, paragraph("b"))');
  });
  it('escapes text that looks like Markdown', () => {
    for (const s of ['# no', '- no', '1. no', '*a*', '_a_ __b__', '`a`', '<b>', '[a](b)', '| a | b |', '> q', '~~x~~', '&amp;', '\\(a\\)', '\\[a^2\\]', '$a$', '$$a$$', 'a\\', '---', '```', '+ x', '[ ] a', '[^1]', '\\begin{align} a \\end{align}', 'দাম ৳৫ এবং $৫$']) {
      const doc = schema.nodes.doc.create(null, schema.nodes.paragraph.create(null, schema.text(s)));
      expect(parseMarkdown(writeMarkdown(doc)).toString(), writeMarkdown(doc)).toBe(doc.toString());
    }
  });
  it('gives the same page back for a thousand made-up pages', () => {
    let seed = Number(import.meta.env.VITE_SEED ?? 7);
    const r = (k: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor(seed / 65536) % k; }, one = <T,>(a: T[]) => a[r(a.length)];
    const { nodes: N, marks: K } = schema, words = ['a', 'word', 'বাংলা', '$5', '$', '*', '_x_', 'a|b', '[x]', '<i>', '\\', '&', 'end.', '(b)', '#1', '1.', '-', '`', 'http://a.b', '~~', '!'], texs = ['x', 'a_b^2', '\\$5', 'a|b', '\\|v\\| + |w|', '\\text{$q$}', '\\begin{matrix} 1 & 2 \\\\ 3 & 4 \\end{matrix}', '*', '\\{a\\}'];
    const text = () => Array.from({ length: 1 + r(4) }, () => one(words)).join(' ');
    const marks = () => [K.strong, K.em, K.strike, K.highlight, K.underline].filter(() => !r(5)).map(m => m.create()).concat(r(8) ? [] : [K.link.create({ href: 'https://a.com/(b)_c' })]);
    const line = (): Node[] => {
      const out: Node[] = [schema.text(one(['a', 'Word', 'শব্দ', '(', '$3']))];
      for (let i = r(5); i > 0; i--) {
        const m = marks().reduce((s, x) => x.addToSet(s), [] as readonly ReturnType<typeof K.em.create>[]);
        const k = r(9);
        if (k === 0) out.push(N.math.create({ tex: one(texs) }, null, m)); else if (k === 1) out.push(schema.text('co`de $x$', [K.code.create()]));
        else if (k === 2 && i > 1) out.push(N.hard_break.create()); else out.push(schema.text(' '), schema.text(text(), m), schema.text(' '));
      }
      return out;
    };
    const p = () => N.paragraph.create(null, line());
    const block = (d: number): Node => {
      const some = (k: number) => Array.from({ length: 1 + r(k) }, () => block(d - 1)), k = r(d > 0 ? 11 : 6);
      return k < 2 ? p() : k === 2 ? N.heading.create({ level: 1 + r(4) }, line()) : k === 3 ? N.math_block.create({ tex: one(texs) + '\n+ 1' }) : k === 4 ? N.code_block.create({ lang: one(['', 'js']) }, schema.text('a $b$\n\n  ```\n$$')) : k === 5 ? N.divider.create()
        : k === 6 ? N.blockquote.create(null, some(3)) : k < 9 ? (k === 7 ? N.bullet_list : N.ordered_list).create(null, Array.from({ length: 1 + r(3) }, () => N.list_item.create({ checked: r(3) ? null : !r(2) }, [p(), ...r(2) ? [] : some(2)])))
        : k === 9 ? N.toggle.create({ open: !r(2) }, [N.toggle_title.create({ level: r(4) }, line().filter(x => x.type.name !== 'hard_break')), ...some(2)]) : N.table.create(null, [0, 1, 2].map(y => N.table_row.create(null, [0, 1].map(x => N[y ? 'table_cell' : 'table_header'].create({ align: x ? 'center' : null }, p())))));
    };
    for (let i = 0; i < 1000; i++) {
      const made = N.doc.create(null, Array.from({ length: 1 + r(4) }, () => block(2)));
      made.check();
      // Some spaces and marks mean nothing in Markdown, so compare from the first writing on.
      const md = writeMarkdown(made), first = parseMarkdown(md), again = parseMarkdown(writeMarkdown(first));
      const plain = (d: Node) => d.textBetween(0, d.content.size, '', x => x.type.name === 'math' ? `<${x.attrs.tex as string}>` : '').replace(/\s/g, '');
      expect(plain(first), `page ${i}:\n${md}`).toBe(plain(made));
      expect(formulas(first), `page ${i}:\n${md}`).toEqual(formulas(made));
      expect(again.toString(), `page ${i}:\n${md}`).toBe(first.toString());
    }
  }, 20_000);
});

// Real lecture notes that stay on this laptop.
const [md = ''] = Object.values(import.meta.glob<string>('../Lecture-*.md', { query: '?raw', import: 'default', eager: true }));
describe.skipIf(!md)('real lecture notes', () => {
  it('keeps every formula, exactly', () => {
    const body = md.replace(/```[\s\S]*?```/g, '').replace(/`[^`\n]*`/g, '').replaceAll('\\$', '§');
    const big = body.match(/\$\$[\s\S]*?\$\$/g)!, small = body.replace(/\$\$[\s\S]*?\$\$/g, '').match(/\$[^$\n]+?\$/g)!;
    const clean = (s: string) => s.replaceAll('§', '\\$').replace(/^\$+|\$+$/g, '').replace(/\s+/g, ' ').trim(), found = formulas(parseMarkdown(md));
    const ends = (s: string) => s.replace(/^\$\$?|\$\$?$/g, '');
    expect(found.filter(f => !f[1]).map(f => f[0].replace(/\s+/g, ' '))).toEqual(small.map(s => ends(s).replaceAll('§', '\\$').replace(/\s+/g, ' ').trim()));
    expect(found.filter(f => f[1]).map(f => f[0].replace(/\s+/g, ' '))).toEqual(big.map(s => clean(ends(s))));
    expect([small.length, big.length]).toEqual([352, 17]);
    for (const [t, display] of found) expect(() => katex.renderToString(t, { displayMode: display, strict: false }), t).not.toThrow();
  });
  it('gives the same page after saving and opening it again', () => { same(md); });
  it('reads quickly', () => { const t = performance.now(); hold(md); expect(performance.now() - t).toBeLessThan(200); });
});
