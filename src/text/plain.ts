// Formulas as short plain text, for the small previews in the library, where drawing them would be too slow.
const SIGNS: Record<string, string> = {
  alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', varepsilon: 'ε', zeta: 'ζ', eta: 'η', theta: 'θ', iota: 'ι', kappa: 'κ', lambda: 'λ', mu: 'μ', nu: 'ν', xi: 'ξ', pi: 'π', rho: 'ρ', sigma: 'σ', tau: 'τ',
  phi: 'φ', varphi: 'φ', chi: 'χ', psi: 'ψ', omega: 'ω', Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Lambda: 'Λ', Xi: 'Ξ', Pi: 'Π', Sigma: 'Σ', Phi: 'Φ', Psi: 'Ψ', Omega: 'Ω',
  le: '≤', leq: '≤', ge: '≥', geq: '≥', ne: '≠', neq: '≠', approx: '≈', equiv: '≡', sim: '~', times: '×', cdot: '·', div: '÷', pm: '±', infty: '∞', partial: '∂', nabla: '∇', sum: '∑', prod: '∏', int: '∫', sqrt: '√',
  to: '→', rightarrow: '→', leftarrow: '←', Rightarrow: '⇒', implies: '⇒', iff: '⇔', in: '∈', notin: '∉', subset: '⊂', cup: '∪', cap: '∩', forall: '∀', exists: '∃', mid: '|', vert: '|', ldots: '…', cdots: '…', dots: '…', quad: ' ', qquad: ' ',
};
const BETWEEN = new Set('le leq ge geq ne neq approx equiv sim times div pm to rightarrow leftarrow Rightarrow implies iff in notin subset cup cap mid'.split(' '));
const UP: Record<string, string> = Object.fromEntries([...'0123456789+-n'].map((c, i) => [c, [...'⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻ⁿ'][i]])), DOWN: Record<string, string> = Object.fromEntries([...'0123456789+-'].map((c, i) => [c, [...'₀₁₂₃₄₅₆₇₈₉₊₋'][i]]));

/** Gives '…' for formulas that make no sense on one line, such as matrices. */
export function plainMath(tex: string): string {
  if (/\\begin|\\\\/.test(tex)) return '…';
  let s = tex.replace(/\\(?:left|right|big|Big|bigg|Bigg|displaystyle|limits)(?![a-zA-Z])/g, '').replace(/\\(?:text|mathrm|mathbf|mathbb|mathcal|operatorname|textbf|boxed|tag)\*?\s*\{([^{}]*)\}/g, '$1');
  for (let i = 0; i < 4; i++) s = s.replace(/\\sqrt\s*\{([^{}]*)\}/g, (_, x: string) => x.length > 1 ? `√(${x})` : `√${x}`).replace(/\\[dt]?frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, (_, a: string, b: string) => { const f = (x: string) => /^[\w\\√]*$/.test(x.trim()) ? x.trim() : `(${x.trim()})`; return `${f(a)}/${f(b)}`; });
  s = s.replace(/([\^_])\s*(?:\{([^{}]*)\}|([\w+-]))/g, (_, sign: string, group: string | undefined, one: string | undefined) => {
    const x = (group ?? one ?? '').trim(), small = sign === '^' ? UP : DOWN;
    return x && [...x].every(c => small[c]) ? [...x].map(c => small[c]).join('') : sign === '^' && x.length > 1 ? `^(${x})` : `${sign}${x}`;
  });
  return s.replace(/\\([a-zA-Z]+)\s?/g, (_, name: string) => BETWEEN.has(name) ? ` ${SIGNS[name]} ` : SIGNS[name] ?? (/^(sin|cos|tan|log|ln|exp|lim|max|min|det|Pr|gcd)$/.test(name) ? `${name} ` : ''))
    .replace(/\\([{}])/g, (_, c: string) => c === '{' ? '\uE010' : '\uE011').replace(/[{}]/g, '').replace(/\uE010/g, '{').replace(/\uE011/g, '}').replace(/\\([,;:! ])/g, ' ').replace(/\\/g, '').replace(/\s+/g, ' ').trim();
}
