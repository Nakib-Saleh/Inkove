// Finds formulas in Markdown before anything else reads it, and puts a mark in their place. Markdown
// gives backslashes, stars, underscores and bars a meaning of their own, which would break a formula.

// Whether stars next to a formula mean bold depends on what kind of character the formula looks like.
// Usually it's a sign, as in "**So:**$x$", but in "word**$x$**word" it has to be a letter.
const SIGN = ['\u2E28', '\u2E29'], LETTER = ['\uE000', '\uE001'], HELD = /[\u2E28\uE000]\uE002(\d+)\uE002[\u2E29\uE001]/g;
export interface Formula { tex: string; display: boolean; source: string }
export interface Held { text: string; found: Formula[] }

/** Everything that can come before the first word of a line: quotes, list signs and checkboxes. */
const LEAD = /^(?:[ \t]|>|[-*+](?=[ \t])|\d{1,9}[.)](?=[ \t])|\[[ xX]\](?=[ \t]))*$/;
const FENCE = /^(?:[ \t]|>|[-*+][ \t]|\d{1,9}[.)][ \t])*(`{3,}|~{3,})([^\n]*)$/;
/** A line that starts something new, so a formula inside a sentence can't go on there. */
const NEW_BLOCK = /^[ \t>]*(?:[-*+][ \t]|\d{1,9}[.)][ \t]|#{1,6}[ \t]|\||`{3}|~{3}|$)/;
const ENVIRONMENT = /^\\begin\{((?:equation|align|alignat|gather|multline|eqnarray|flalign|displaymath|math)\*?)\}/;

/** Removes the quote signs and shared indent that a formula's lines have because of where it is. */
function unindent(tex: string, quotes: number) {
  const [first, ...rest] = tex.split('\n');
  const lines = rest.map(l => { for (let i = 0; i < quotes; i++) l = l.replace(/^[ \t]*> ?/, ''); return l; });
  const full = lines.filter(l => l.trim()), indent = full.length ? Math.min(...full.map(l => /^[ \t]*/.exec(l)![0].length)) : 0;
  return [first, ...lines.map(l => l.slice(indent))].join('\n').trim();
}
/** Formulas inside a sentence are kept on one line, unless a comment would then swallow the rest. */
const oneLine = (tex: string) => /(^|[^\\])%/.test(tex) ? tex : tex.replace(/\s*\n\s*/g, ' ');

export function hold(source: string): Held {
  source = source.replace(/\r\n?/g, '\n');
  const found: Formula[] = [], known = new Map<string, number>();
  let out = '', kept = 0, i = 0, line = 0;
  /** Where `mark` ends the formula that starts at `from`. Skips anything after a backslash. */
  const endOf = (mark: string, from: number, blank: boolean) => {
    for (let p = from; p < source.length; p++) {
      if (source.startsWith(mark, p)) return p;
      if (source[p] === '\\') { p++; if (source[p] !== '\n') continue; }
      if (source[p] !== '\n') continue;
      const next = source.slice(p + 1, (source.indexOf('\n', p + 1) + 1 || source.length + 1) - 1);
      if (blank ? /^[ \t>]*(`{3}|~{3}|#{1,6}[ \t]+\S)/.test(next) : /^[ \t>]*$/.test(next)) return -1;
    }
    return -1;
  };
  const take = (to: number, tex: string, display: boolean) => {
    const lead = source.slice(line, i), quotes = (lead.match(/>/g) ?? []).length, rest = source.slice(to, (source.indexOf('\n', to) + 1 || source.length + 1) - 1);
    const alone = display && LEAD.test(lead) && !rest.trim();
    tex = display ? unindent(tex, quotes) : oneLine(unindent(tex, quotes));
    if (!tex) return false;
    const text = source.slice(i, to), key = `${display}${text}`, n = known.get(key) ?? found.push({ tex, display, source: text }) - 1;
    known.set(key, n);
    out += source.slice(kept, i);
    // An empty line around it still belongs to the same quote, which may be inside a list.
    const quote = lead.slice(0, lead.lastIndexOf('>') + 1).replace(/[^>\s]/g, ' ');
    // A big formula on its own line is its own block, also right after a sentence or a table.
    if (alone && /^[ \t>]*$/.test(lead) && line > 0) out = `${out.slice(0, out.length - lead.length)}${quote}\n${lead}`;
    const before = /[\p{L}\p{N}\p{M}](?:\*+|_+|~~)$/u.test(source.slice(Math.max(line, i - 8), i)), after = /^(?:\*+|_+|~~)[\p{L}\p{N}]/u.test(source.slice(to, to + 8));
    out += `${(before ? LETTER : SIGN)[0]}\uE002${n}\uE002${(after ? LETTER : SIGN)[1]}`;
    if (alone) out += `\n${quote}`;
    kept = i = to;
    line = source.lastIndexOf('\n', to - 1) + 1;
    return true;
  };

  while (i < source.length) {
    const c = source[i];
    if (c === '\n') { line = ++i; continue; }
    if (i === line) {   // code blocks are left alone
      const end = source.indexOf('\n', i), whole = source.slice(i, end < 0 ? undefined : end), fence = FENCE.exec(whole);
      if (fence && !(fence[1][0] === '`' && fence[2].includes('`'))) {
        const close = new RegExp(`^[ \\t>]*${fence[1][0]}{${fence[1].length},}[ \\t]*$`);
        do { const e = source.indexOf('\n', i); i = e < 0 ? source.length : e + 1; }
        while (i < source.length && !close.test(source.slice(i, (source.indexOf('\n', i) + 1 || source.length + 1) - 1)));
        const e = source.indexOf('\n', i); line = i = e < 0 ? source.length : e + 1;
        continue;
      }
    }
    if (c === '`') {   // and so is code inside a sentence
      const ticks = /^`+/.exec(source.slice(i))![0];
      let p = i + ticks.length, end = -1;
      while (p < source.length) {
        const next = source.indexOf('`', p);
        if (next < 0 || /\n[ \t>]*\n/.test(source.slice(p, next))) break;
        const run = /^`+/.exec(source.slice(next))![0].length;
        if (run === ticks.length) { end = next + run; break; }
        p = next + run;
      }
      i = end < 0 ? i + ticks.length : end;
      line = source.lastIndexOf('\n', i - 1) + 1;
      continue;
    }
    if (c === '\\') {
      const next = source[i + 1], starts = LEAD.test(source.slice(line, i));
      if (next === '(') {
        const end = endOf('\\)', i + 2, false);
        if (end > 0 && take(end + 2, source.slice(i + 2, end), false)) continue;
      } else if (next === '[') {
        const end = endOf('\\]', i + 2, starts), tex = source.slice(i + 2, end), here = starts || !tex.includes('\n') || /^[ \t]*\n/.test(tex);
        // Many programs also write a plain [ as \[, so what is inside has to look like a formula.
        if (end > 0 && here && !tex.includes('\\[') && (/\\[a-zA-Z]|\S\^|\S_\S/.test(tex) || (starts && /[=+<>]|\d\s*[-*/]/.test(tex))) && !/^\s*\^/.test(tex) && take(end + 2, tex, true)) continue;
      } else if (next === 'b' && starts) {
        const env = ENVIRONMENT.exec(source.slice(i, i + 40))?.[1], mark = `\\end{${env}}`, end = env ? source.indexOf(mark, i) : -1;
        if (end > 0 && !/\n[ \t>]*\n/.test(source.slice(i, end)) && take(end + mark.length, source.slice(i, end + mark.length), true)) continue;
      }
      i += next === '\n' || next === undefined ? 1 : 2;
      continue;
    }
    if (c === '$') {
      if (source[i + 1] === '$') {
        const end = endOf('$$', i + 2, LEAD.test(source.slice(line, i)));
        if (end > 0 && take(end + 2, source.slice(i + 2, end), true)) continue;
        i += 2;
        continue;
      }
      if (source[i + 1] === '`') {   // GitHub's $`x`$
        const end = source.indexOf('`$', i + 2);
        if (end > 0 && !source.slice(i, end).includes('\n') && take(end + 2, source.slice(i + 2, end), false)) continue;
      }
      let end = i + 1, bad = false;
      for (; end < source.length && source[end] !== '$'; end++) {
        if (source[end] === '\\') { end++; if (source[end] !== '\n') continue; }
        if (source[end] === '\n' && NEW_BLOCK.test(source.slice(end + 1, (source.indexOf('\n', end + 1) + 1 || source.length + 1) - 1))) { bad = true; break; }
      }
      const tex = source.slice(i + 1, end), tight = !/^\s|\s$/.test(tex);
      // "$5 or $10" is money: a formula has no space just inside its dollar signs and no number right after.
      // "$ x^2 $" is still taken, when it could not be anything else.
      const padded = /^\s.*\s$/.test(tex) && /[\\^_=]/.test(tex);
      if (!bad && end < source.length && tex && (tight || padded) && !/\d/.test(source[end + 1] ?? '') && take(end + 1, tex, false)) continue;
      i++;
      continue;
    }
    i++;
  }
  return { text: out + source.slice(kept), found };
}

/** Puts the original text back, for code, addresses and anything else that isn't a formula after all. */
export const release = (text: string, { found }: Held) => text.replace(HELD, (all, n: string) => found[Number(n)]?.source ?? all);
/** Splits text into plain parts and formulas. */
export function parts(text: string, { found }: Held): (string | Formula)[] {
  const out: (string | Formula)[] = [];
  let at = 0;
  for (const m of text.matchAll(HELD)) {
    const f = found[Number(m[1])];
    if (!f) continue;
    if (m.index > at) out.push(text.slice(at, m.index));
    out.push(f);
    at = m.index + m[0].length;
  }
  if (at < text.length) out.push(text.slice(at));
  return out;
}

/** Bars between columns, as in \begin{array}{c|c}, can't be written in another way. */
export const HAS_COLUMNS = /\\begin\{(array|tabular)/;
/** Writes a formula for a .md file, in the first style that reads back the same. */
export function writeInline(tex: string, { before = '', after = '', table = false } = {}) {
  tex = tex.trim();
  // Other apps split a table at every bar before they look for formulas.
  if (table && !HAS_COLUMNS.test(tex)) tex = tex.replace(/\\\\|\\\||\|/g, m => m === '|' ? '\\vert ' : m === '\\|' ? '\\Vert ' : m).trim();
  const bare = /(^|[^\\])(\\\\)*\$/.test(tex);
  if (!bare && !/\d/.test(after) && before !== '$' && after !== '$' && before !== '\\' && !/^`/.test(tex) && !/\\$/.test(tex.replace(/\\\\/g, ''))) return `$${tex}$`;
  return `\\(${tex}\\)`;
}
