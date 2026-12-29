// A laptop that keeps everything and an iPad, syncing through the test Drive, with four slide decks of 12.6 MB each.
import { appendFileSync, copyFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { checks, open, serve, sleep, stored } from './chrome.mjs';
import { heavyDeck } from './deck.mjs';

export const NAMES = ['One', 'Two', 'Three', 'Four'];
const IPAD = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15';
export const waitFor = async (what, ms = 20000) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) if (await what()) return true; return false; };

export async function both(name, port) {
  const server = await serve(port), t = checks(name), [a, c, pdf] = await Promise.all([open(server.url), open(server.url), heavyDeck('One.pdf', 24)]);
  const stop = async () => { const failed = t.done([...a.errors, ...c.errors].filter(e => !/503|Failed to load resource/.test(e))); await Promise.all([a.close(), c.close()]); server.stop(); process.exit(failed ? 1 : 0); };
  const fail = async e => { t.ok('it runs to the end', false, e.stack); await c.shot(`${name}-stopped.png`).catch(() => {}); await stop(); };
  process.on('uncaughtException', fail); process.on('unhandledRejection', fail);
  await c.send('Emulation.setUserAgentOverride', { userAgent: IPAD });

  const knobs = (set = {}) => a.js(`fetch('/fake-drive/knobs?clear&set=${encodeURIComponent(JSON.stringify(set))}').then(r => r.json())`);
  const again = async (x, code = '0') => { await x.js(`${code}; location.reload()`); await sleep(200); await x.until('document.querySelector("#root > :not(.before-app)")', 'the app again', 15000); };
  const settings = async x => { await x.click('Settings and backup'); await x.until(`document.querySelector('.space')`, 'the storage part'); };
  const syncNow = async x => { await settings(x); await x.click('Sync now'); await sleep(150); await x.until(`/Synced|problem|went wrong|said/.test(document.querySelector('.sync-line')?.textContent ?? '')`, 'the round', 20000).catch(() => {}); await x.key('Escape'); await sleep(50); };
  const home = async x => { await x.js(`location.hash = '#/'`); await x.until(`document.querySelector('.shelf-grid, .shelf-list, .start')`, 'the shelf'); await sleep(80); };
  const go = async (x, title) => { await x.js(`[...document.querySelectorAll('.tree a')].find(x => x.textContent.includes('${title}')).click()`); await x.until(`window.surface && window.doc && document.querySelector('.name')?.value === '${title}'`, `the notebook ${title}`, 8000); await sleep(100); };
  /** How many colours the first page on the screen has. The slides have a photo on them. */
  const colours = x => x.js(`(() => { const s = document.querySelector('.sheet canvas'); if (!s?.width) return 0; const o = document.createElement('canvas'); o.width = o.height = 24; const g = o.getContext('2d'); g.drawImage(s, 0, 0, 24, 24); const d = g.getImageData(0, 0, 24, 24).data, seen = new Set(); for (let i = 0; i < d.length; i += 4) seen.add((d[i] >> 4) * 256 + (d[i + 1] >> 4) * 16 + (d[i + 2] >> 4)); return seen.size; })()`);
  const shows = async x => { let n = 0; for (let i = 0; i < 40 && (n = await colours(x)) <= 12; i++) await sleep(150); return n; };
  const add = async (x, file, title) => { await home(x); await x.pick('Import', [file]); await x.until(`document.querySelector('.name')?.value === '${title}'`, `the notebook ${title}`, 20000); await sleep(200); };
  const toast = x => x.js(`document.querySelector('.toast')?.textContent ?? ''`);
  const menu = async (x, title) => { await home(x); await x.click(`Actions for ${title}`); await x.until(`document.querySelector('.popover.menu')`, 'the menu'); };

  const files = NAMES.map(title => { if (title === 'One') return pdf; const to = join(dirname(pdf), `${title}.pdf`); copyFileSync(pdf, to); appendFileSync(to, `\n% ${title}\n`); return to; });
  const sizes = Object.fromEntries(NAMES.map((n, i) => [n, statSync(files[i]).size])), titleOf = size => NAMES.find(n => sizes[n] === size);
  /** Which decks a device holds, as files that are really there and complete. */
  const holds = async x => { const { all, own, inside } = await stored(x); return all.filter(f => f.at !== 'away' && (own[f.id] === f.size || inside.includes(f.id))).map(f => titleOf(f.size)).filter(n => n).sort((p, q) => NAMES.indexOf(p) - NAMES.indexOf(q)).join(); };
  /** Makes it as if these were opened that many days ago, and came long before. */
  const age = (x, days) => x.js(`(async () => {
    const db = await new Promise(r => { const q = indexedDB.open('interleaf'); q.onsuccess = () => r(q.result); }), tx = db.transaction('stored', 'readwrite'), s = tx.objectStore('stored'), days = ${JSON.stringify(Object.fromEntries(Object.entries(days).map(([n, d]) => [sizes[n], d])))};
    s.getAll().onsuccess = e => { for (const r of e.target.result) if (r.size in days) s.put({ ...r, came: Date.now() - 200 * 864e5, shown: Date.now() - days[r.size] * 864e5 }); };
    await new Promise(r => { tx.oncomplete = r; }); db.close();
  })()`);
  const apart = `localStorage.setItem('sync-fast', 'off'); localStorage.setItem('cloud', 'trial')`;
  /** Puts the decks on the laptop, and lets the iPad get them. */
  const begin = async () => {
    await again(a, `localStorage.setItem('device-name', 'Laptop'); ${apart}`);
    for (const [i, title] of NAMES.entries()) await add(a, files[i], title);
    await home(a); await syncNow(a);
    await again(c, `localStorage.setItem('device-name', 'iPad'); ${apart}`);
    return waitFor(async () => await holds(c) === NAMES.join(), 40000);
  };
  return { a, c, t, stop, knobs, again, settings, syncNow, home, go, colours, shows, add, toast, menu, files, sizes, holds, age, begin };
}
