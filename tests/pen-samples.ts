// The same movements of a pen every time, in whole pixels like the pen this app is made for.
export type Hand = { x: number; y: number; t: number; p: number | null }[];
export function drawnBy(kind: 'word' | 'fast' | 'pressed'): Hand {
  const n = kind === 'fast' ? 40 : 260, out: Hand = [];
  for (let i = 0; i < n; i++) {
    const u = i / n, x = 100 + 220 * u + 14 * Math.cos(u * 40), y = 200 + 22 * Math.sin(u * 40) + 9 * Math.sin(u * 13);
    out.push({ x: Math.round(x), y: Math.round(y), t: i * 4.2, p: kind === 'pressed' ? 0.3 + 0.25 * Math.sin(u * 17) : null });
  }
  return out;
}
