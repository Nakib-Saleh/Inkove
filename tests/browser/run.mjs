// Runs the browser tests at the same time, each in its own Chrome. Needs a build: npm run test:browser
import { spawn } from 'node:child_process';
import { serve } from './chrome.mjs';
const server = await serve(8455), only = process.argv.slice(2);
const run = name => new Promise(done => {
  const began = Date.now(), p = spawn(process.execPath, [`tests/browser/${name}.mjs`, server.url], { timeout: 60_000 });
  let out = '';
  p.stdout.on('data', d => { out += d; }); p.stderr.on('data', d => { out += d; });
  p.on('close', code => { console.log(`${out.trim() || `${name}: no output`}\n  (${((Date.now() - began) / 1000).toFixed(1)} s)`); done(code !== 0); });
});
const all = ['writing', 'moving', 'library', 'backup', 'offline', 'newcomer', 'pdf', 'slidetext', 'export', 'upgrade', 'text', 'pages', 'handwriting', 'figures', 'lasso', 'pictures'], timed = ['crowded', 'long', 'slides'];
const names = only.length ? only : [...all, ...timed];
// The ones that measure speed run after the others, so that they do not measure each other's work.
let failed = (await Promise.all(names.filter(n => !timed.includes(n)).map(run))).some(Boolean);
for (const name of names.filter(n => timed.includes(n))) failed = await run(name) || failed;
server.stop(); process.exit(failed ? 1 : 0);
