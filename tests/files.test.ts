import { describe, expect, it } from 'vitest';
import { Sha256 } from '../src/data/sha256';
import { idFor } from '../src/data/types';

const bytes = (n: number, seed: number) => { const out = new Uint8Array(n); let x = seed; for (let i = 0; i < n; i++) { x = Math.imul(x ^ (x >>> 15), 0x2c1b3c6d) + 0x9e3779b9 | 0; out[i] = x >>> 11; } return out; };
const real = async (d: Uint8Array) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', d as Uint8Array<ArrayBuffer>))].map(b => b.toString(16).padStart(2, '0')).join('');

describe('the SHA-256 of something that comes in pieces', () => {
  it('is the same as the one the browser makes, for every length around a block', async () => {
    for (const n of [0, 1, 3, 55, 56, 57, 63, 64, 65, 119, 120, 127, 128, 129, 1000, 4096, 100_003]) { const d = bytes(n, n + 1); expect(new Sha256().add(d).end(), `${n} bytes`).toBe(await real(d)); }
  });
  it('does not depend on how it is cut', async () => {
    const d = bytes(20_000, 7), want = await real(d);
    for (const size of [1, 7, 63, 64, 65, 100, 1024, 9999]) { const sum = new Sha256(); for (let i = 0; i < d.length; i += size) sum.add(d.subarray(i, i + size)); expect(sum.size).toBe(d.length); expect(sum.end(), `in pieces of ${size}`).toBe(want); }
    const sum = new Sha256(); let i = 0, n = 1; while (i < d.length) { sum.add(d.subarray(i, i + n)); i += n; n = n * 5 % 211; } expect(sum.end()).toBe(want);
  });
  it('starts like the id of the file', async () => { const d = bytes(5000, 3); expect(new Sha256().add(d).end().slice(0, 40)).toBe(await idFor(d.buffer as ArrayBuffer)); });
  it('is quick enough for a scanned book', () => {
    const d = bytes(1 << 20, 5), sum = new Sha256(); for (let i = 0; i < 8; i++) sum.add(d);
    const t = performance.now(); for (let i = 0; i < 40; i++) sum.add(d); const each = (performance.now() - t) / 40;
    expect(each).toBeLessThan(40); console.log(`${(1000 / each).toFixed(0)} MB a second`);
  });
});
