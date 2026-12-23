// Strokes that move like a hand does: quick on the straight parts, slow in the curves. For looking at pens.
/** Letters on a line 1 high, as points that a pen passes. x goes from 0; each has its width last. */
const LETTERS = {
  I: [[[.42, 0], [.36, .5], [.3, 1]], .55],
  n: [[[.06, .45], [.05, .72], [.02, 1], [.1, .66], [.26, .46], [.36, .56], [.33, .82], [.38, .99], [.52, .88]], .5],
  k: [[[.18, 0], [.1, .5], [.02, 1], [.08, .72], [.34, .47], [.22, .68], [.14, .72], [.28, .84], [.4, 1], [.52, .9]], .5],
  o: [[[.3, .47], [.12, .56], [.05, .8], [.18, 1], [.36, .86], [.38, .6], [.26, .47], [.38, .55], [.52, .5]], .5],
  v: [[[.02, .5], [.12, .5], [.16, .8], [.2, 1], [.34, .72], [.38, .48], [.5, .53]], .48],
  e: [[[.04, .8], [.26, .7], [.32, .54], [.2, .45], [.07, .66], [.1, .92], [.24, 1], [.44, .84]], .42],
  l: [[[.02, .85], [.26, .4], [.32, .06], [.22, .02], [.12, .4], [.1, .85], [.2, 1], [.36, .86]], .34],
  a: [[[.38, .5], [.2, .45], [.05, .7], [.1, .97], [.26, .9], [.4, .5], [.37, .8], [.42, .99], [.54, .88]], .52],
  g: [[[.38, .5], [.2, .45], [.05, .7], [.12, .95], [.28, .85], [.4, .5], [.35, 1.05], [.24, 1.42], [.08, 1.38], [.18, 1.15], [.52, .88]], .52],
  s: [[[.3, .5], [.16, .46], [.12, .62], [.28, .78], [.24, .97], [.06, .97]], .4],
  t: [[[.2, .15], [.13, .6], [.12, .92], [.22, 1], [.36, .88]], .34, [[.02, .46], [.3, .42]]],
  h: [[[.2, 0], [.1, .5], [.02, 1], [.1, .66], [.26, .46], [.36, .56], [.33, .82], [.38, .99], [.52, .88]], .5],
  y: [[[.06, .48], [.08, .8], [.2, .92], [.36, .75], [.42, .47], [.34, 1.05], [.22, 1.42], [.08, 1.36], [.2, 1.12], [.5, .88]], .5],
};
const spline = p => { const out = []; for (let i = 0; i < p.length - 1; i++) { const a = p[Math.max(0, i - 1)], b = p[i], c = p[i + 1], d = p[Math.min(p.length - 1, i + 2)]; for (let k = 0; k < 24; k++) { const t = k / 24; out.push([0, 1].map(j => .5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t * t + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t ** 3))); } } return [...out, p.at(-1)]; };
/** A path through these points as f(t), and how long a hand takes for it. `pace` is in pixels per ms. */
export function stroke(points, pace = 0.5) {
  const p = spline(points), at = [0];
  for (let i = 1; i < p.length; i++) {
    const a = p[Math.max(0, i - 3)], b = p[i], c = p[Math.min(p.length - 1, i + 3)], d = Math.hypot(b[0] - p[i - 1][0], b[1] - p[i - 1][1]);
    let turn = Math.abs(Math.atan2(c[1] - b[1], c[0] - b[0]) - Math.atan2(b[1] - a[1], b[0] - a[0])); if (turn > Math.PI) turn = 2 * Math.PI - turn;
    const bend = turn / Math.max(1, Math.hypot(c[0] - a[0], c[1] - a[1]) / 2), ends = Math.min(1, .35 + Math.min(i, p.length - i) / 14);
    at.push(at[i - 1] + d / (pace * Math.min(2.4, Math.max(.35, (bend * 18 + .06) ** (-1 / 3))) * ends));
  }
  const ms = at.at(-1);
  return { ms, f: t => { const want = t * ms; let i = at.findIndex(v => v >= want); if (i < 1) i = 1; const u = Math.min(1, (want - at[i - 1]) / (at[i] - at[i - 1] || 1)); return [0, 1].map(j => p[i - 1][j] + (p[i][j] - p[i - 1][j]) * u); } };
}
/** A word as strokes, joined up when `joined`. */
export function word(text, x, y, high, joined = true) {
  const out = []; let run = [], after = [];
  for (const ch of text) {
    const [main, wide, extra] = LETTERS[ch], put = l => l.map(([a, b]) => [x + a * high, y + b * high]);
    if (run.length && !joined) { out.push(run); run = []; }
    run.push(...(run.length ? put(main).slice(main[0][1] < .3 || 'aogs'.includes(ch) ? 0 : 1) : put(main))); if (extra) after.push(put(extra));
    x += wide * high; if (ch === 'I') { out.push(run); run = []; }
  }
  if (run.length) out.push(run);
  return [...out, ...after];
}
/** Writes these strokes with the pen. `lean` tilts it, in degrees from upright. */
export async function hand(c, strokes, { pace, lean = 20 } = {}) {
  const pen = (type, x, y) => c.mouse(type, Math.round(x), Math.round(y), { pointerType: 'pen', force: .12, tiltX: lean });
  for (const s of strokes) { const { f, ms } = stroke(s, pace); await c.draw(f, ms, { pointer: pen }); }
}
