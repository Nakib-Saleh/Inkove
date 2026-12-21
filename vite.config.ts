import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

/** Lists every file of the app for the offline copy. A new list means a new version. */
function offline(): Plugin {
  return {
    name: 'offline', apply: 'build',
    generateBundle(_, bundle) {
      const extra = readdirSync('public'), files = ['./', ...extra.map(f => `./${f}`), ...Object.keys(bundle).filter(f => f !== 'index.html').map(f => `./${f}`)];
      const hash = createHash('sha256').update(files.join());
      for (const f of extra) hash.update(readFileSync(`public/${f}`));
      hash.update(readFileSync('index.html'));
      const source = readFileSync('scripts/sw.js', 'utf8').replaceAll('__VERSION__', hash.digest('hex').slice(0, 12)).replace('= __FILES__', () => `= ${JSON.stringify(files)}`);
      this.emitFile({ type: 'asset', fileName: 'sw.js', source });
    },
  };
}

// Relative addresses, so the app works from any folder on any host.
export default defineConfig({ base: './', plugins: [react(), offline()], build: { target: 'safari17' } });
