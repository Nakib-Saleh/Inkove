import { describe, expect, it } from 'vitest';
import { plainMath } from '../src/text/plain';

describe('formulas as plain text', () => {
  it.each([
    ['\\$1 + x_i^2', '$1 + x_i²'], ['P(X \\le 5) = \\frac{1}{2}', 'P(X ≤ 5) = 1/2'], ['\\frac{a+b}{\\sqrt{2}}', '(a+b)/√2'], ['q_{10} \\mid \\text{win}', 'q₁₀ | win'],
    ['\\{a, b\\}', '{a, b}'], ['\\begin{matrix} 1 & 2 \\end{matrix}', '…'], ['e^{-x}', 'e^(-x)'], ['\\sin\\theta', 'sin θ'],
  ])('%s', (tex, plain) => expect(plainMath(tex)).toBe(plain));
});
