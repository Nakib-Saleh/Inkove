// Drawings that an AI writes into a notebook file, as SVG, made into ink: neat shapes, pen strokes and typed text.
import { describe, expect, it } from 'vitest';
import { AI_INK, colorOf, drawSvg, frameOf, pathOf } from '../src/folders/drawing';

const page = { w: 794, h: 1123 };
/** A drawing over the whole page, as a notebook file without a place gives it. */
const whole = (svg: string) => { const f = frameOf(svg)!; return drawSvg(svg, { x: 0, y: 0, k: page.w / f.vw, vx: f.vx, vy: f.vy }, page); };
const xy = (pts: Float32Array) => { const out: number[][] = []; for (let i = 0; i + 2 < pts.length; i += 3) out.push([pts[i], pts[i + 1]]); return out; };

describe('drawings from a notebook file', () => {
  it('finds the part of its plane that a drawing shows', () => {
    expect(frameOf('<svg viewBox="0 0 1191 1685">')).toEqual({ vx: 0, vy: 0, vw: 1191, vh: 1685 });
    expect(frameOf("<svg width='200' height='100'>")).toEqual({ vx: 0, vy: 0, vw: 200, vh: 100 });
    expect(frameOf('<svg width="100%">')).toBeNull();
  });

  it('makes lines, boxes, polygons, circles and ovals neat shapes, in the units of the page', () => {
    const { strokes } = whole('<svg viewBox="0 0 1191 1685"><line x1="150" y1="300" x2="450" y2="300"/><rect x="150" y="450" width="300" height="150"/><circle cx="600" cy="600" r="75"/><polygon points="0,0 30,0 15,30" fill="#2563eb"/></svg>');
    expect(strokes.map(s => s.shape)).toEqual(['line', 'polygon', 'ellipse', 'polygon']);
    // 1191 across the picture is 794 across the page: two thirds.
    expect(xy(strokes[0].pts)).toEqual([[100, 200], [300, 200]]);
    expect(xy(strokes[2].pts)).toEqual([[350, 350], [450, 350], [450, 450], [350, 450]]);
    expect(strokes.every(s => s.pen === 'ball' && s.color === AI_INK && s.size === 1.8)).toBe(true);
    expect(strokes[1].fill).toBeUndefined();   // an outline, unless it has a fill
    expect(strokes[3].fill).toBe('#2563eb');
  });

  it('gives lines arrowheads, and makes paths and polylines pen strokes that keep their corners', () => {
    const { strokes } = whole(`<svg viewBox="0 0 794 1123">
      <line x1="10" y1="10" x2="100" y2="10" marker-end="url(#head)"/>
      <line x1="10" y1="40" x2="100" y2="40" marker-start="arrow"/>
      <path d="M 100 200 Q 200 100 300 200" marker-end="arrow"/>
      <polyline points="10,300 40,330 90,260" stroke="red" stroke-width="3"/>
    </svg>`);
    expect(strokes.map(s => s.shape ?? 'pen')).toEqual(['arrow', 'arrow', 'pen', 'arrow', 'pen']);
    expect(xy(strokes[1].pts)).toEqual([[100, 40], [10, 40]]);   // pointing at where it starts
    const curve = xy(strokes[2].pts);
    expect([curve[0], curve.at(-1)]).toEqual([[100, 200], [300, 200]]);
    expect(Math.min(...curve.map(p => p[1]))).toBeCloseTo(150, 1);   // the top of the curve
    expect(xy(strokes[3].pts)[1]).toEqual([300, 200]);   // its arrowhead is at its end
    const tick = strokes[4], points = xy(tick.pts);
    expect([tick.color, tick.size]).toEqual(['#d92d20', 3]);
    // Points close together, so that it is drawn straight between its corners, and the corner is one of them.
    expect(points.every((p, i) => !i || Math.hypot(p[0] - points[i - 1][0], p[1] - points[i - 1][1]) <= 3.01)).toBe(true);
    expect(points).toContainEqual([40, 330]);
  });

  it('reads every command of a path, also written short, and keeps what comes before a broken end', () => {
    const subs = pathOf('M10 10h20v20H10zm40 0l10 10a5 5 0 0 1 10 0c0 10 10 10 10 0s10-10 10 0t10 0');
    expect(subs).toHaveLength(2);
    expect(subs[0]).toMatchObject({ closed: true, straight: true });
    expect(subs[0].pts).toEqual([{ x: 10, y: 10 }, { x: 30, y: 10 }, { x: 30, y: 30 }, { x: 10, y: 30 }, { x: 10, y: 10 }]);
    const second = subs[1];
    expect(second.straight).toBe(false);
    expect(second.pts[0]).toEqual({ x: 50, y: 10 });   // after z, m goes on from where the shape began
    expect(second.pts.at(-1)).toEqual({ x: 100, y: 20 });
    expect(Math.min(...second.pts.filter(p => p.x > 60 && p.x < 70).map(p => p.y))).toBeCloseTo(15, 1);   // the arc goes over the top
    expect(pathOf('M0 0a5 5 0 0110 0')[0].pts.at(-1)).toEqual({ x: 10, y: 0 });   // its flags without spaces
    expect(pathOf('M0 0 L 10 10 Q')).toEqual([{ pts: [{ x: 0, y: 0 }, { x: 10, y: 10 }], closed: false, straight: true }]);
  });

  it('follows groups, their transforms, colours and widths', () => {
    const { strokes } = whole('<svg viewBox="0 0 794 1123"><g transform="translate(100 50) scale(2)" stroke="#15803d" stroke-width="2"><circle cx="10" cy="10" r="5"/><g transform="rotate(90)"><line x1="0" y1="0" x2="10" y2="0" stroke="blue"/></g></g></svg>');
    expect(xy(strokes[0].pts)).toEqual([[110, 60], [130, 60], [130, 80], [110, 80]]);
    expect([strokes[0].color, strokes[0].size]).toEqual(['#15803d', 4]);   // twice as wide, in a group twice as big
    expect(xy(strokes[1].pts)).toEqual([[100, 50], [100, 70]]);   // turned to point down
    expect(strokes[1].color).toBe('#2563eb');
  });

  it('draws with the highlighter when a line is see-through, and never in white', () => {
    const { strokes } = whole('<svg viewBox="0 0 794 1123"><path d="M10 10 L200 10" stroke-opacity="0.4" stroke-width="12"/><path d="M10 50 L200 60" stroke="#ffffff"/><path d="M10 90 L200 95" stroke="#d92d20" opacity=".3"/></svg>');
    expect(strokes.map(s => [s.pen, s.color, s.size])).toEqual([['marker', '#ffe66b', 12], ['ball', AI_INK, 1.8], ['marker', '#f2b6b1', 17]]);
  });

  it('makes text typed text where it stands, and leaves out everything that draws nothing', () => {
    const { strokes, labels } = whole('<?xml version="1.0"?><svg viewBox="0 0 794 1123" xmlns="http://www.w3.org/2000/svg"><defs><marker id="a"><path d="M0 0 L10 5 L0 10 z"/></marker></defs><title>Graph</title><text x="100" y="200" text-anchor="middle">p <tspan>&amp; q</tspan></text><image href="x.png" width="10" height="10"/><script>alert(1)</script><!-- <line x1="0" y1="0" x2="1" y2="1"/> --></svg>');
    expect(strokes).toEqual([]);
    expect(labels).toEqual([{ x: 100, y: 200, text: 'p & q', anchor: 'middle' }]);
  });

  it('keeps everything on the page, and stops where there is far too much', () => {
    const { strokes } = whole(`<svg viewBox="0 0 794 1123"><line x1="-50" y1="10" x2="900" y2="2000"/>${'<circle cx="10" cy="10" r="2"/>'.repeat(700)}</svg>`);
    expect(xy(strokes[0].pts)).toEqual([[0, 10], [794, 1123]]);
    expect(strokes).toHaveLength(600);
  });

  it('reads a broken drawing about as quickly as a good one', () => {
    // Tags that never close once took 11 seconds for this much, and would have stopped Inkove meanwhile.
    for (const broken of ['<a b="c" '.repeat(20000), '<!-- x '.repeat(30000), '<svg a="b" '.repeat(20000), `<path d="M0 0 ${'C 10 10 20 10 30 0 '.repeat(20000)}"/>`]) {
      const start = performance.now();
      whole(`<svg viewBox="0 0 794 1123">${broken}`);
      expect(performance.now() - start).toBeLessThan(1500);
    }
  });

  it('knows colours by name, in hex and as rgb', () => {
    expect([colorOf('Red'), colorOf('#abc'), colorOf('#AABBCCDD'), colorOf('rgb(255, 0, 0)'), colorOf('none'), colorOf('currentColor'), colorOf(undefined)])
      .toEqual(['#d92d20', '#aabbcc', '#aabbcc', '#ff0000', null, undefined, undefined]);
  });
});
