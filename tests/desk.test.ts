import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Carry, Said, Wish } from '../src/sync/desk';
import { read, SOON } from '../src/sync/desk';
import { pack, unpack } from '../src/sync/link';

describe('what may be in a message', () => {
  const open = { do: 'open', kind: 'notebook', id: 'n-1' };
  it('things in the library, by their id', () => {
    expect(read({ ...open, at: { page: 'p1', offset: -20.5 } })).toEqual({ ...open, at: { page: 'p1', offset: -20.5 } });
    expect(read({ do: 'open', kind: 'page', id: 'x', text: true, at: { pos: 4, down: 120 } })).toEqual({ do: 'open', kind: 'page', id: 'x', text: true, at: { pos: 4, down: 120 } });
  });
  it('never an address, or anything it does not know', () => {
    for (const id of ['https://example.com', '#/page/x', '../x', 'a b', '', 7, null, 'x'.repeat(65)]) expect(read({ ...open, id })).toBeNull();
    for (const kind of ['folder', 'web', undefined]) expect(read({ ...open, kind })).toBeNull();
    expect(read({ do: 'run', code: 'alert(1)' })).toBeNull();
    expect(read({})).toBeNull();
  });
  it('the rest is left out', () => {
    expect(read({ ...open, href: 'https://example.com', at: { page: 'a/b', offset: 'x', pos: NaN, href: 'https://example.com' } })).toEqual(open);
  });
  it('a window on a notebook page, or on a part of it', () => {
    const area = { x: 1, y: 2, w: 30, h: 40 }, w = { notebook: 'n', page: 'p' };
    expect(read({ do: 'put', window: { ...w, area, more: 1 } })).toEqual({ do: 'put', window: { ...w, area } });
    expect(read({ do: 'put', window: w })).toEqual({ do: 'put', window: w });
    expect(read({ do: 'put', window: { ...w, area, place: 1798700000123 } })).toEqual({ do: 'put', window: { ...w, area, place: 1798700000123 } });   // a place on a whiteboard
    expect(read({ do: 'put', window: { ...w, place: 'x' } })).toEqual({ do: 'put', window: w });
    expect(read({ do: 'put', window: { ...w, area: { ...area, w: 0 } } })).toBeNull();   // not the whole page instead
    expect(read({ do: 'put', window: { page: 'p' } })).toBeNull();
  });
  it('blocks of text', () => {
    const blocks = [{ type: 'paragraph', content: [{ type: 'text', text: 'Hi' }] }];
    expect(read({ do: 'put', blocks })).toEqual({ do: 'put', blocks });
    for (const bad of [[], ['x'], [{ text: 'x' }], 'x']) expect(read({ do: 'put', blocks: bad })).toBeNull();
  });
  it('handwriting, as it comes over the connection, with ids of its own', async () => {
    const stroke = { id: 's1', page: 'p', order: 3, pen: 'ball', color: '#000', size: 1.5, pts: Float32Array.from([0, 0, 1.25, 10, 5, 1.5]), link: 'javascript:alert(1)', run: 'x' };
    const { msg } = await unpack(await pack({ do: 'put', ink: { w: 20, h: 10, strokes: [stroke, { ...stroke, link: '#/page/abc' }, { ...stroke, pts: ['x'] }, 5] } }));
    const wish = read(msg);
    if (wish?.do !== 'put' || !wish.ink) throw new Error('not read');
    const [one, two, ...more] = wish.ink.strokes;
    expect(more).toHaveLength(0);
    expect(one.pts).toBeInstanceOf(Float32Array); expect([...one.pts]).toEqual([0, 0, 1.25, 10, 5, 1.5]);
    expect(one.id).not.toBe('s1'); expect(one).not.toHaveProperty('run'); expect(one).not.toHaveProperty('link');
    expect(two.link).toBe('#/page/abc');
    expect(read({ do: 'put', ink: { w: 20, h: 10, strokes: [] } })).toBeNull();
  });
});

describe('asking another device', () => {
  afterEach(() => { vi.useRealTimers(); });
  type Desk = typeof import('../src/sync/desk');
  /** Two devices with a connection between them. `held` keeps messages back, as when the iPad is asleep. */
  async function two(carry: Carry) {
    vi.useFakeTimers();
    vi.resetModules(); const a = await import('../src/sync/desk') as Desk;
    vi.resetModules(); const b = await import('../src/sync/desk') as Desk;
    const line = { held: false, late: [] as (() => void)[], said: [] as string[] };
    const over = (to: Desk, device: string) => (_: string, msg: object) => {
      const m = JSON.parse(JSON.stringify(msg)) as Record<string, unknown>, go = () => to.hear({ device, name: device }, m);
      line.said.push(String(m.is)); if (line.held) line.late.push(go); else go();
    };
    a.leadDesk(over(b, 'Laptop')); b.leadDesk(over(a, 'iPad')); a.startDesk(() => {}); b.startDesk(carry);
    return { a, b, line };
  }
  const wish: Wish = { do: 'open', kind: 'page', id: 'x' };
  it('it says that it is there, is told to go on, and says how it went', async () => {
    const got: unknown[] = [], heard: string[] = [], { a, line } = await two((from, w, say) => { got.push(from, w); say('opened'); });
    a.ask('iPad', wish, s => heard.push(s));
    expect(got).toEqual(['Laptop', wish]); expect(heard).toEqual(['opened']); expect(line.said).toEqual(['ask', 'here', 'go', 'said']);
    vi.advanceTimersByTime(60_000); expect(heard).toEqual(['opened']);
  });
  it('without an answer it says so within seconds, and nothing happens there later', async () => {
    const heard: string[] = [], carry = vi.fn(), { a, line } = await two(carry);
    line.held = true; a.ask('iPad', wish, s => heard.push(s));
    vi.advanceTimersByTime(SOON - 1); expect(heard).toEqual([]);
    vi.advanceTimersByTime(2); expect(heard).toEqual(['silent']);
    line.held = false; line.late.forEach(f => f());   // it wakes up
    expect(carry).not.toHaveBeenCalled(); expect(heard).toEqual(['silent']);
  });
  it('waiting for something to arrive takes longer, and can still end well', async () => {
    const heard: string[] = []; let say: (s: Said) => void = () => {};
    const { a } = await two((_, __, s) => { say = s; s('waiting'); });
    a.ask('iPad', wish, s => heard.push(s));
    vi.advanceTimersByTime(9000); say('opened'); expect(heard).toEqual(['waiting', 'opened']);
    a.ask('iPad', wish, s => heard.push(s)); vi.advanceTimersByTime(20_000); expect(heard).toEqual(['waiting', 'opened', 'waiting', 'silent']);
  });
  it('only the last thing asked for is done', async () => {
    const done: string[] = [], { a, b, line } = await two((_, w) => { done.push((w as { id: string }).id); });
    line.held = true; a.ask('iPad', wish, () => {}); a.ask('iPad', { ...wish, id: 'y' }, () => {});
    const flush = () => line.late.splice(0).forEach(f => f());
    flush(); flush(); flush(); expect(done).toEqual(['y']);
    b.hear({ device: 'Laptop', name: 'Laptop' }, { is: 'go', id: 'made-up' }); expect(done).toEqual(['y']);
  });
  it('an answer only counts from the device that was asked', async () => {
    const heard: string[] = [], { a, line } = await two(() => {});
    line.held = true; let id = ''; a.leadDesk((_, m) => { id = String((m as { id: string }).id); });
    a.ask('iPad', wish, s => heard.push(s));
    a.hear({ device: 'other', name: 'Other' }, { is: 'said', id, what: 'opened' }); a.hear({ device: 'iPad', name: 'iPad' }, { is: 'said', id, what: 'exploded' }); expect(heard).toEqual([]);
    a.hear({ device: 'iPad', name: 'iPad' }, { is: 'said', id, what: 'gone' }); expect(heard).toEqual(['gone']);
  });
  it('something it does not know is answered, not left', async () => {
    const heard: string[] = [], { a } = await two(() => {});
    a.ask('iPad', { do: 'dance' } as unknown as Wish, s => heard.push(s)); expect(heard).toEqual(['cannot']);
  });
});
