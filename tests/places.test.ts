// Finding the places on a whiteboard, the small map, the arrows, and the way from one place to another.
import { describe, expect, it } from 'vitest';
import { newId, type DocJson } from '../src/data/types';
import { flight } from '../src/ink/board';
import { dotsAt } from '../src/ink/board-draw';
import { Ink } from '../src/ink/ink';
import { arrange, arrows, groupAt, groupsOf, headingOf, placeFor, placeIn, Places, placesIn, readingOrder, roomAround, screensOf, SQUARE, wholeOf, type Place } from '../src/ink/places';
import { hits } from '../src/ink/stroke';
import { typedInk } from '../src/ink/typed';

let order = 0;
const line = (...at: number[]) => { const pts: number[] = []; for (let i = 0; i < at.length; i += 2) pts.push(at[i], at[i + 1], 1.3); return new Ink({ id: newId(), page: 'p', order: ++order, pen: 'ball', color: '#111111', size: 1.3, pts: Float32Array.from(pts) }); };
/** A few lines of writing, `w` wide and `h` high. */
const writing = (x: number, y: number, w = 400, h = 200) => { const out: Ink[] = []; for (let r = 0; r <= h; r += 40) for (let c = 0; c < w; c += 25) out.push(line(x + c, y + r, x + c + 9, y + r + 12, x + c + 18, y + r)); return out; };
const heading = (text: string, x: number, y: number, level = 1) => { const doc: DocJson = { type: 'doc', content: [{ type: 'heading', attrs: { level }, content: [{ type: 'text', text }] }] }; return typedInk({ id: newId(), page: 'p', order: ++order, x, y, w: 300, h: 40, doc, text }); };
const note = (text: string, x: number, y: number) => typedInk({ id: newId(), page: 'p', order: ++order, x, y, w: 300, h: 30, doc: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] }, text });
const find = (inks: Ink[], typed: Ink[] = []) => { const p = new Places(); inks.forEach(i => p.add(i)); return p.find(inks, typed); };
const real = (all: Place[]) => all.filter(p => !p.stray);

describe('the places on a whiteboard', () => {
  it('begin where a gap as wide as a hand is, and not at a smaller one', () => {
    for (const [gap, n] of [[SQUARE * 0.9, 1], [SQUARE * 3.1, 2]] as const) {
      for (const [dx, dy] of [[1, 0], [0, 1]]) for (const from of [0, 37, 80, -5000, 90000]) {
        const all = find([...writing(from, from), ...writing(from + dx * (400 + gap), from + dy * (200 + gap))]);
        expect([gap, dx, from, all.length]).toEqual([gap, dx, from, n]);
      }
    }
  });
  it('are listed by when something was written in them last, and keep their id', () => {
    const a = writing(0, 0), b = writing(2000, 0), c = writing(0, 2000), more = line(50, 300, 80, 310), ids = [a, b, c].map(w => w[0].rec.id);
    expect(find([...a, ...b, ...c]).map(p => p.id)).toEqual([ids[2], ids[1], ids[0]]);
    const now = find([...a, ...b, ...c, more]);
    expect(now.map(p => p.id)).toEqual([ids[0], ids[2], ids[1]]);
    expect([now[0].last, now[0].at, now[0].count]).toEqual([more.rec.order, more.box, a.length + 1]);
  });
  it('are the same whichever way the writing came, so that every device finds the same', () => {
    const inks = [...writing(0, 0), ...writing(1200, 100), ...writing(300, 1500, 2600, 900), line(9000, 9000, 9010, 9010)], typed = [heading('Waves', 1200, 40)], back = [...inks].reverse();
    expect(find(back, typed)).toEqual(find(inks, typed));
  });
  it('grow together when the gap is filled, and come apart again when that is erased', () => {
    const a = writing(0, 0), b = writing(1000, 0), between = writing(480, 0), p = new Places(), all = [...a, ...b];
    all.forEach(i => p.add(i)); expect(p.find(all)).toHaveLength(2);
    between.forEach(i => p.add(i)); expect(p.find([...all, ...between])).toHaveLength(1);
    between.forEach(i => p.drop(i)); expect(p.find(all)).toHaveLength(2);
    all.forEach(i => p.drop(i)); expect(p.find([])).toEqual([]);
  });
  it('are not worked out again until something changes', () => {
    const inks = writing(0, 0), p = new Places();
    inks.forEach(i => p.add(i));
    const was = p.find(inks);
    expect(p.find(inks)).toBe(was);
    p.changed(); expect(p.find(inks)).not.toBe(was);
  });
  it('set stray marks apart, and put them last', () => {
    const inks = [...writing(0, 0), line(5000, 0, 5010, 3), line(5030, 0, 5040, 3), line(0, 7000, 4, 7003)], all = find(inks);
    expect(all.map(p => [p.stray, p.count])).toEqual([[false, writing(0, 0).length], [true, 1], [true, 2]]);
    expect(find([...inks, line(5050, 0, 5060, 3), line(5070, 0, 5080, 3)])[0].stray).toBe(false);   // four strokes are writing
    expect(find(writing(0, 0), [note('typed text is never stray', 6000, 0)]).every(p => !p.stray)).toBe(true);
    const whole = wholeOf(all)!;
    expect(whole.x1).toBeLessThan(500);
    expect(wholeOf(find([line(5000, 0, 5010, 3)]))!.x0).toBeGreaterThan(4900);   // the only thing there is
    expect(wholeOf([])).toBeNull();
  });
  it('are divided at their widest gaps when they are too big to be read in a small picture', () => {
    const rows = [0, 1, 2, 3, 4, 5].flatMap(r => writing(0, r * 640, 1500, 440)), all = real(find(rows));
    expect(all.length).toBeGreaterThan(1);
    for (const p of all) expect((p.box.x1 - p.box.x0) * (p.box.y1 - p.box.y0) / SQUARE ** 2).toBeLessThan(260);
    expect(all.reduce((n, p) => n + p.count, 0)).toBe(rows.length);
    // The cuts are in the gaps between the rows
    for (const p of all) expect([p.box.y0, p.box.y1].every(y => Math.abs((y + 100) % 640 - 100) < 70 || Math.abs(y % 640 - 440) < 70)).toBe(true);
  });
  it('are not joined by a long arrow or line between them', () => {
    const a = writing(0, 0), b = writing(3000, 0), arrow = new Ink({ id: newId(), page: 'p', order: ++order, pen: 'ball', color: '#111111', size: 2, shape: 'arrow', pts: Float32Array.from([450, 100, 1, 2950, 100, 1]) }), drawn = line(450, 150, 1200, 160, 2000, 140, 2950, 150);
    const all = find([...a, ...b, arrow, drawn]);
    expect(all).toHaveLength(2);
    expect(all.every(p => p.box.x1 - p.box.x0 < 600)).toBe(true);
    // An underline is part of what it is under
    expect(find([...a, line(0, 230, 1100, 232)])).toHaveLength(1);
  });
  it('have what is inside a frame in them', () => {
    const frame = line(0, 0, 1000, 0, 1000, 1000, 0, 1000, 0, 0), all = find([frame, ...writing(420, 420, 150, 100)]);
    expect(all).toHaveLength(1);
    expect(all[0].count).toBe(1 + writing(0, 0, 150, 100).length);
  });
  it('are called after their biggest heading, the highest one when there are more', () => {
    const inks = [...writing(0, 0), ...writing(3000, 0)];
    const all = find(inks, [heading('Small', 0, -60, 3), heading('Lower', 0, 260), heading('Heat', 0, 230), note('no name', 3000, 260)]);
    expect(all.find(p => p.box.x0 < 1000)!.name).toBe('Heat');
    expect(all.find(p => p.box.x0 > 1000)!.name).toBeUndefined();
    expect(headingOf(note('x', 0, 0))).toBeNull();
    expect(headingOf(heading('  Waves ', 0, 0, 2))).toEqual({ text: 'Waves', level: 2, size: 24 });
    expect(headingOf(heading('  ', 0, 0))).toBeNull();
  });
  it('end where the words of typed text do, not where its box does', () => {
    const [p] = find([], [heading('Heat', 0, 0)]);
    expect(p.box.x1).toBeGreaterThan(60); expect(p.box.x1).toBeLessThan(90);
    expect(p.size).toBe(29);
    const ends = (text: string) => find([], [note(text, 0, 0)])[0].box.x1;
    expect(ends('short')).toBeLessThan(80);
    expect(ends('a line that is long enough to fill all of its box, and more than that')).toBeGreaterThan(299);
  });
  it('count a formula as it looks, not as it is written down', () => {
    const line = (type: string, tex: string) => typedInk({ id: newId(), page: 'p', order: ++order, x: 0, y: 0, w: 600, h: 30, text: '', doc: { type: 'doc', content: [{ type, attrs: { level: 1 }, content: [{ type: 'math', attrs: { tex } }] }] } });
    const ends = (tex: string) => find([], [line('paragraph', tex)])[0].box.x1;
    expect(ends('Q = mc\\Delta T')).toBeGreaterThan(80); expect(ends('Q = mc\\Delta T')).toBeLessThan(110);   // it is 90 wide on the screen
    expect(ends('\\mathrm{\\alpha}_{\\beta}')).toBeLessThan(60);
    expect(headingOf(line('heading', 'E = mc^2'))?.text).toBe('E = mc^2');
  });
  it('are found on a very full board without delay', () => {
    const inks = Array.from({ length: 20 }, (_, n) => writing((n % 5) * 1500, Math.floor(n / 5) * 1500, 900, 1000)).flat();
    const p = new Places(); inks.forEach(i => p.add(i));
    const began = performance.now(), all = p.find(inks);
    expect(all).toHaveLength(20);
    expect(performance.now() - began).toBeLessThan(400);
  });
});

describe('the place that a window on a typed page shows', () => {
  const a = writing(0, 0), b = writing(2000, 0), of = (w: Ink[]) => find(w).find(p => p.first === w[0].rec.order)!;
  const win = { place: of(b).first, area: roomAround(of(b).box) }, move = (w: Ink[], dx: number, dy: number) => w.map(i => new Ink({ ...i.rec, id: newId(), pts: i.rec.pts.map((v, n) => v + [dx, dy, 0][n % 3]) }));
  it('is the one it was made for, also after more was written, and after it was moved', () => {
    const more = [...a, ...b, ...writing(2000, 240)], far = [...a, ...move(b, 5000, 900)];
    expect(placeFor(find(more), more, win)!.box.y1).toBeGreaterThan(400);
    expect(placeFor(find(far), far, win)!.box.x0).toBeGreaterThan(6900);
    const over = [...move(a, 2000, 0), ...move(b, 5000, 900)];   // something else lies where it was
    expect(placeFor(find(over), over, win)!.box.x0).toBeGreaterThan(6900);
  });
  it('is the bigger one, when it grew together with another place', () => {
    const all = [...a, ...writing(400, 0, 1600), ...b], p = placeFor(find(all), all, win)!;
    expect(find(all)).toHaveLength(1); expect(p.first).toBe(a[0].rec.order);
  });
  it('is what lies there when its first stroke was erased, and nothing when all of it was', () => {
    const rest = [...a, ...b.slice(1)];
    expect(placeFor(find(rest), rest, win)!.first).toBe(b[1].rec.order);
    expect(placeFor(find(a), a, win)).toBeNull();
    expect(placeFor([], [], win)).toBeNull();
    expect(placeFor(find(rest), rest, { area: { x0: -50, y0: -50, x1: 500, y1: 100 } })!.first).toBe(a[0].rec.order);   // made by an app that did not say which place
  });
  it('is the one that most of what is selected belongs to', () => {
    const all = find([...a, ...b]);
    expect(placeIn(all, { x0: 300, y0: 0, x1: 2050, y1: 200 })!.first).toBe(a[0].rec.order);
    expect(placeIn(all, { x0: 900, y0: 0, x1: 1000, y1: 200 })).toBeNull();
  });
});

describe('the pages of a PDF', () => {
  it('are in the order in which you would read the places', () => {
    const at: [string, number, number, number, number][] = [['c', 40, 2000, 900, 500], ['b', 1500, 60, 400, 200], ['a', 0, 0, 900, 700], ['d', 1700, 1900, 300, 200], ['e', 0, 3500, 400, 200]];
    const inks = at.flatMap(([, x, y, w, h]) => writing(x, y, w, h)), names = readingOrder(placesIn(inks, [])).map(p => at.find(([, x, y]) => Math.abs(p.box.x0 - x) < 20 && Math.abs(p.box.y0 - y) < 20)![0]);
    expect(names.join('')).toBe('abcde');
    expect(readingOrder([])).toEqual([]);
  });
});

describe('the groups of places', () => {
  const at = (x: number, y: number, w = 400, h = 200) => writing(x, y, w, h), groups = (inks: Ink[], typed: Ink[] = []) => groupsOf(real(find(inks, typed)));
  it('are places within a screen and a half of each other', () => {
    expect(groups([...at(0, 0), ...at(1400, 0), ...at(2800, 0)])).toHaveLength(1);   // each is near the next one
    const two = groups([...at(0, 0), ...at(900, 0), ...at(4000, 0)]);
    expect(two.map(g => g.places.length)).toEqual([1, 2]);                             // the newest first
    expect(two[1].places.map(p => p.box.x0 > 500)).toEqual([true, false]);
    expect(groupsOf([])).toEqual([]);
  });
  it('grow together when something is written between them, and one that lies in another is part of it', () => {
    const a = at(0, 0), b = at(3000, 0);
    expect(groups([...a, ...b])).toHaveLength(2);
    expect(groups([...a, ...b, ...at(1500, 0)])).toHaveLength(1);
    const ring = [[0, 0], [1500, 0], [3000, 0], [4500, 0], [0, 1200], [4500, 1200], [0, 2400], [4500, 2400], [0, 3600], [1500, 3600], [3000, 3600], [4500, 3600]].flatMap(([x, y]) => at(x, y));
    expect(groups([...ring, ...at(2300, 1800)])).toHaveLength(1);
  });
  it('are the same whichever way the writing came, and keep their id', () => {
    const inks = [...at(0, 0), ...at(900, 0), ...at(5000, 300), ...at(5000, 4000)], ids = groups(inks).map(g => g.id);
    expect(groups([...inks].reverse())).toEqual(groups(inks));
    expect(groups([...inks, line(60, 300, 90, 310)]).map(g => g.id).sort()).toEqual([...ids].sort());
  });
  it('are called after their biggest headings', () => {
    const inks = [...at(0, 0), ...at(900, 0), ...at(1800, 0)];
    expect(groups(inks)[0].name).toBeUndefined();
    expect(groups(inks, [heading('Heat', 900, -50), heading('Waves', 0, -50), heading('small', 1800, -50, 2)])[0].name).toBe('Waves, Heat');
  });
  it('can have a name of their own, which is no part of finding places', () => {
    const inks = [...at(0, 0), ...at(900, 0), ...at(5000, 0)], title = heading('Physics', 0, -120, 0), all = find(inks, [heading('Waves', 0, -50), title]), g = groupsOf(all);
    expect(all).toHaveLength(3);
    expect(g.map(q => [q.name, q.titled])).toEqual([['Physics', title.rec.id], [undefined, undefined]]);
    const first = all.find(p => p.title)!;
    expect([first.name, first.title, first.texts!.length, first.box.y0]).toEqual(['Waves', 'Physics', 2, title.box.y0]);
    // Two that grow together keep both, and a name that is left alone is still there.
    expect(groups([...inks, ...at(2300, 0), ...at(3700, 0)], [title, heading('Maths', 5000, -120, 0)])[0].name).toBe('Physics, Maths');
    expect(find([], [title]).map(p => [p.title, p.stray])).toEqual([['Physics', false]]);
  });
  it('are read one after the other', () => {
    const inks = [...at(0, 0), ...at(6000, 100), ...at(0, 900), ...at(6000, 1000)];
    expect(readingOrder(find(inks)).map(p => [Math.round(p.box.x0 / 1000) + 0, Math.round(p.box.y0 / 1000) + 0])).toEqual([[0, 0], [0, 1], [6, 0], [6, 1]]);
  });
  it('know which one a view is in', () => {
    const g = groups([...at(0, 0), ...at(1400, 0), ...at(9000, 0)]), box = (x: number, y: number) => ({ x0: x, y0: y, x1: x + 500, y1: y + 300 });
    expect(groupAt(g, box(9000, 0))).toBe(g[0]); expect(groupAt(g, box(300, 0))).toBe(g[1]); expect(groupAt(g, box(650, 50))).toBe(g[1]); expect(groupAt(g, box(5000, 5000))).toBeNull();
  });
});

describe('the map', () => {
  const box = (x: number, y: number, w = 100, h = 100) => ({ x0: x, y0: y, x1: x + w, y1: y + h }), size = (b: ReturnType<typeof box>) => ({ w: b.x1 - b.x0, h: b.y1 - b.y0 });
  const lay = (boxes: ReturnType<typeof box>[], ratio = 1.4) => arrange(boxes, boxes.map(size), 20, ratio);
  it('draws long empty stretches shorter, and keeps what is left, right, above and below', () => {
    const m = lay([box(0, 0), box(100_000, 0), box(0, 50_000), box(100_000, 50_000)]);
    expect([m.w, m.h]).toEqual([220, 220]);
    expect(m.at).toEqual([{ x: 0, y: 0 }, { x: 120, y: 0 }, { x: 0, y: 120 }, { x: 120, y: 120 }]);
  });
  it('never puts two over each other, whatever lies where', () => {
    let seed = 5; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    for (let n = 0; n < 60; n++) {
      const boxes: ReturnType<typeof box>[] = [];
      while (boxes.length < 12) { const b = box(rnd() * 9e4, rnd() * 5e4, 300 + rnd() * 6000, 300 + rnd() * 5000); if (!boxes.some(o => hits(o, b))) boxes.push(b); }
      const m = arrange(boxes, boxes.map(size), 200, 1.4), put = boxes.map((b, i) => box(m.at[i].x, m.at[i].y, b.x1 - b.x0, b.y1 - b.y0));
      put.forEach((a, i) => { expect(a.x0 >= 0 && a.y0 >= 0 && a.x1 <= m.w + 1e-6 && a.y1 <= m.h + 1e-6).toBe(true); put.slice(i + 1).forEach(b => expect(hits(a, b)).toBe(false)); });
      expect(m.w * m.h).toBeLessThan(9e4 * 5e4 * 1.3);
    }
  });
  it('works with one, and with boxes that lie over each other', () => {
    expect(lay([box(5, 5)])).toEqual({ at: [{ x: 0, y: 0 }], w: 100, h: 100 });
    expect(Number.isFinite(lay([box(0, 0), box(50, 50), box(20, 80), box(60, 10)]).w)).toBe(true);
  });
});

describe('the arrows to places', () => {
  const place = (x: number, y: number): Place => ({ id: `${x},${y}`, box: { x0: x - 50, y0: y - 50, x1: x + 50, y1: y + 50 }, count: 9, first: 1, last: 1, at: { x0: x, y0: y, x1: x, y1: y }, stray: false }), seen = { x0: 0, y0: 0, x1: 1000, y1: 700 }, inset = { x: 70, top: 46, bottom: 110 };
  it('are at the edge of the screen, and point to where a place is', () => {
    const [a] = arrows([place(9000, 350)], seen, 1, inset);
    expect([a.x, a.y, a.turn]).toEqual([924.25, 350, 0]);   // with room for how far it is
    const [b] = arrows([place(500, -4000)], seen, 1, inset);
    expect([Math.round(b.x), Math.round(b.y), b.turn]).toEqual([500, 46, -Math.PI / 2]);
    const [c] = arrows([place(500, 9000)], seen, 2, inset);
    expect([Math.round(c.x), Math.round(c.y)]).toEqual([1000, 1400 - 110]);
  });
  it('show the nearest places, never two in the same direction, and at most four', () => {
    const all = arrows([place(9000, 350), place(3000, 360), place(500, 5000), place(-3000, 350), place(500, -900), place(-4000, -4000), place(5000, 5000)], seen, 1, inset);
    expect(all).toHaveLength(4);
    expect(all.map(a => a.to.id)).toEqual(['500,-900', '3000,360', '-3000,350', '500,5000']);
  });
  it('say how many screens away it is', () => {
    expect(arrows([place(1500, 350), place(-3450, 350), place(500, 7500)], seen, 1, inset).map(a => a.screens)).toEqual([0, 3, 10]);
    expect([0, 1, 4].map(screensOf)).toEqual(['', '1 screen', '4 screens']);
  });
  it('with names stay on the screen, and lie beside each other', () => {
    const named = (x: number, y: number, name: string) => ({ ...place(x, y), name });
    const [a] = arrows([named(-9000, 350, 'The second law of thermodynamics')], seen, 1, inset); expect(a.x).toBe(130);
    const all = arrows([named(500, 3000, 'Heat and temperature'), named(1300, 3000, 'Work and energy'), named(3200, 3000, 'Waves')], seen, 1, inset);
    expect(all.map(o => o.to.name)).toEqual(['Heat and temperature', 'Waves']);   // the one in the middle would lie over the first
  });
});

describe('the way to another place', () => {
  it('begins and ends where it should, and goes far enough out on a long way to see where it leads', () => {
    for (const [a, b] of [[{ x: 0, y: 0, s: 1 }, { x: 20_000, y: -3000, s: 1 }], [{ x: 5, y: 5, s: 1 }, { x: 900, y: 700, s: 0.05 }], [{ x: 0, y: 0, s: 0.02 }, { x: 9000, y: 9000, s: 1.4 }], [{ x: 7, y: 7, s: 1 }, { x: 7, y: 7, s: 0.3 }], [{ x: 7, y: 7, s: 1 }, { x: 7.2, y: 7, s: 1 }]]) {
      const f = flight(a, b, 1100), near = (p: typeof a, q: typeof a) => Math.hypot(p.x - q.x, p.y - q.y) * q.s < 0.6 && Math.abs(p.s / q.s - 1) < 0.001;
      expect([near(f.at(0), a), near(f.at(1), b), f.long >= 0]).toEqual([true, true, true]);
      for (let t = 0; t <= 1; t += 0.1) { const p = f.at(t); expect([p.x, p.y, p.s].every(Number.isFinite) && p.s > 0).toBe(true); }
    }
    expect(flight({ x: 0, y: 0, s: 1 }, { x: 20_000, y: 0, s: 1 }, 1100).at(0.5).s).toBeLessThan(0.15);
    expect(flight({ x: 0, y: 0, s: 1 }, { x: 300, y: 0, s: 1 }, 1100).at(0.5).s).toBeGreaterThan(0.6);
  });
});

describe('the dots on the paper', () => {
  it('are never too close together or too few, at any zoom, and change without a jump', () => {
    let was = dotsAt(19, 4);
    for (let s = 4; s > 0.0005; s *= 0.995) {
      const now = dotsAt(19, s), apart = now.gap * s;
      expect(apart).toBeGreaterThanOrEqual(9);
      if (s < 0.4) expect(apart).toBeLessThan(36.5);
      if (now.gap === was.gap) expect(Math.abs(now.some - was.some)).toBeLessThan(0.08); else { expect(now.gap).toBe(was.gap * 4); expect(was.some).toBeLessThan(0.08); expect(now.some).toBe(1); }
      was = now;
    }
  });
});
