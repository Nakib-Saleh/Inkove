// Fills a whiteboard with very much writing, to try how it feels. Only in the trial version: the build that is published leaves this out.
import type { Notebook } from '../data/notebook';
import { newId, type DocJson } from '../data/types';
import { Ink } from './ink';
import { typedInk } from './typed';

const COLORS = ['#1f2937', '#1f2937', '#1f3a8a', '#b91c1c', '#166534'], NAMES = ['Mechanics', 'Waves', 'Heat', 'Optics', 'Electric fields', 'Magnetism', 'Quantum physics', 'Relativity', 'Questions for the exam', 'Lab notes'];

/** `strokes` in pages full of writing spread over the board, half of them with a name, and three stray marks far away. */
export function fillBoard(doc: Notebook, strokes = 30_000, places = 20) {
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, page = doc.pages[0].id, each = Math.ceil(strokes / places), wide = Math.ceil(Math.sqrt(places * 1.3)), out: Ink[] = [];
  const put = (pts: number[], color: string, more = {}) => out.push(new Ink({ id: newId(), page, order: doc.nextOrder(), pen: 'ball', color, size: 1.3, pts: Float32Array.from(pts), ...more }));
  for (let n = 0; n < places; n++) {
    const x0 = (n % wide) * 1500 + rnd() * 260, y0 = Math.floor(n / wide) * 1900 + rnd() * 320, across = 39, words = across - Math.floor(across / 7), rows = Math.ceil(each / words), high = Math.min(29, 1060 / rows);
    if (n % 2 === 0) {
      const text = NAMES[n / 2 % NAMES.length], body: DocJson = { type: 'doc', content: [{ type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text }] }] };
      out.push(typedInk({ id: newId(), page, order: doc.nextOrder(), x: x0, y: y0 - 60, w: 420, h: 42, doc: body, text }));
    }
    for (let i = 0; i < each; i++) {
      const row = Math.floor(i / words), nth = i % words, at = nth + Math.floor(nth / 6), ink = COLORS[Math.floor(n * 7 + row / 6) % COLORS.length], pts: number[] = [];
      const x = x0 + at * 18.9 + rnd() * 3, y = y0 + 24 + row * high + rnd() * 2, tall = 5 + rnd() * 5, loops = 1.4 + rnd() * 1.4, lean = rnd() * 6;
      for (let k = 0; k <= 44; k++) { const u = k / 44, a = u * loops * 6.28 + lean; pts.push(x + u * 17 + Math.cos(a) * 3.2, y + Math.sin(a) * tall * (0.6 + 0.4 * Math.sin(u * 3.1)), 1 + 0.5 * Math.abs(Math.sin(a))); }
      put(pts, ink);
    }
    if (n % 3 === 0) for (let i = 0; i < 4; i++) { const y = y0 + 80 + i * 230; put([x0 + 40, y, 15, x0 + 320, y + 1, 15], '#ffe066', { pen: 'marker', size: 15 }); }
  }
  for (const [x, y] of [[-6500, 200], [wide * 1500 + 5200, 5200], [2600, 13500]]) put([x, y, 1.2, x + 8, y + 3, 1.2, x + 20, y - 4, 1.2], '#1f2937');
  doc.change([], out);
}
