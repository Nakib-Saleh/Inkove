// Runs the browser tests side by side, each in its own Chrome. Needs a build: npm run test:browser
import { spawn } from 'node:child_process';
import { serve, tidy } from './chrome.mjs';
const server = await serve(8455), only = process.argv.slice(2);
const run = name => new Promise(done => {
  const began = Date.now(), p = spawn(process.execPath, [`tests/browser/${name}.mjs`, server.url], { timeout: pairs.includes(name) || busy.includes(name) ? 180_000 : 90_000 });
  let out = '';
  p.stdout.on('data', d => { out += d; }); p.stderr.on('data', d => { out += d; });
  p.on('close', code => { console.log(`${out.trim() || `${name}: no output`}\n  (${((Date.now() - began) / 1000).toFixed(1)} s)${code !== 0 && !/FAILED/.test(out) ? `\n${name}: FAILED, it stopped before the end` : ''}`); done(code !== 0); });
});
/** Runs these, at most `limit` at a time, starting the next as soon as one ends. With all at once, the Chromes start so slowly that waits run out. */
const pool = async (list, limit) => {
  let next = 0, failed = false;
  const worker = async () => { while (next < list.length) failed = await run(list[next++]) || failed; };
  await Promise.all(Array.from({ length: Math.min(limit, list.length) }, worker));
  return failed;
};
// The slow ones are first, so that they don't start last.
const all = ['databases', 'databases-pages', 'handwriting', 'text', 'figures', 'export', 'pdf', 'pictures', 'lasso', 'slidetext', 'writing', 'moving', 'library', 'sidebar', 'backup', 'offline', 'replaced', 'newcomer', 'upgrade', 'pages', 'reading', 'toggles', 'links', 'links-databases', 'templates', 'pens', 'pen-settings', 'papers', 'sideways', 'shapes', 'erasing', 'touching', 'study', 'finding', 'typing', 'typing-shown', 'typing-tape', 'windows', 'windows-made', 'windows-more', 'large', 'beside', 'page-ink', 'opening', 'outline', 'choosing', 'diagrams', 'diagrams-away', 'folders', 'board', 'board-zoom', 'board-groups', 'board-export', 'board-slides', 'board-window', 'board-folders', 'board-pictures'], timed = ['crowded', 'long', 'slides', 'marks', 'board-full'];
// Two devices each, with their own server: they also time how fast changes cross, so they run after the others.
const pairs = ['sync', 'cloud', 'databases-sync', 'linksync', 'study-sync', 'typing-sync', 'board-sync', 'desk', 'windows-sync', 'sending', 'storage', 'storage-near', 'space', 'space-safe', 'space-pictures'];
// Both devices editing one page at once, for a while: on its own, as it keeps both busy.
const busy = ['together'];
const names = only.length ? only : [...all, ...pairs, ...busy, ...timed];
// The ones that measure speed run after the others, so that they do not measure each other's work.
let failed = await pool(names.filter(n => !timed.includes(n) && !pairs.includes(n) && !busy.includes(n)), Number(process.env.AT_ONCE) || 8);
failed = await pool(names.filter(n => pairs.includes(n)), Number(process.env.AT_ONCE) || 6) || failed;
for (const name of names.filter(n => busy.includes(n))) failed = await run(name) || failed;
await new Promise(r => setTimeout(r, 3000));   // let the Chromes from before close
for (const name of names.filter(n => timed.includes(n))) failed = await run(name) || failed;
server.stop(); tidy(); process.exit(failed ? 1 : 0);
