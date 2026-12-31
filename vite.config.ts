import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin, type Rollup } from 'vite';

const PDFJS = 'node_modules/pdfjs-dist', version = (JSON.parse(readFileSync(`${PDFJS}/package.json`, 'utf8')) as { version: string }).version;

const slashes = (file = '') => file.replaceAll('\\', '/');

/** What only drawing diagrams needs. Devices fetch it the first time a diagram is shown, and keep it then. */
function laterFiles(bundle: Rollup.OutputBundle): Set<string> {
  const chunks = new Map(Object.values(bundle).flatMap(c => c.type === 'chunk' ? [[c.fileName, c] as const] : []));
  const reach = (from: Rollup.OutputChunk[], skip?: Rollup.OutputChunk) => {
    const seen = new Set<string>();
    const go = (c: Rollup.OutputChunk) => {
      if (c === skip || seen.has(c.fileName)) return;
      seen.add(c.fileName);
      for (const css of c.viteMetadata?.importedCss ?? []) seen.add(css);
      for (const f of [...c.imports, ...c.dynamicImports]) { const next = chunks.get(f); if (next) go(next); }
    };
    from.forEach(go);
    return seen;
  };
  const diagrams = [...chunks.values()].find(c => slashes(c.facadeModuleId ?? '').endsWith('/src/text/diagram.ts'));
  if (!diagrams) return new Set();
  const app = reach([...chunks.values()].filter(c => c.isEntry), diagrams), needed = reach([diagrams]);
  const own = [...needed].flatMap(f => chunks.get(f)?.moduleIds ?? []).map(slashes).find(id => /\/src\//.test(id) && !/\/node_modules\/|\/src\/text\/diagram\.ts$/.test(id));
  if (own) throw new Error(`What draws diagrams needs ${own}, so its files would get new names with every update. See ownLoader in vite.config.ts.`);
  return new Set([...needed].filter(f => !app.has(f)));
}

/**
 * What draws diagrams has its own copy of the few lines that load files. With those in the app's main file, all its files
 * got new names with every update: a window that was still open did not find them any more, and offline they were gone.
 */
function ownLoader(): Plugin {
  const loader = '\0vite/preload-helper.js', own = '\0diagrams/preload-helper.js';
  return {
    name: 'own-loader', apply: 'build', enforce: 'pre',
    resolveId: (id, from) => id === loader && /\/node_modules\/(mermaid|@mermaid-js)\/|\/src\/text\/diagram\.ts$/.test(slashes(from)) ? own : undefined,
    async load(id) { return id === own ? { code: (await this.load({ id: loader })).code!, map: null } : undefined; },
  };
}

/**
 * Copies the fonts and image decoders that some PDFs need, and lists every file of the app for the
 * offline copy. A new list means a new version. The tables for Chinese, Japanese and Korean fonts
 * are copied too, but devices only fetch them when a PDF needs them, as with what draws diagrams.
 */
function offline(): Plugin {
  return {
    name: 'offline', apply: 'build', enforce: 'post',
    generateBundle(_, bundle) {
      const later = laterFiles(bundle), extra = readdirSync('public');
      const files = ['./', ...extra.map(f => `./${f}`), ...Object.keys(bundle).filter(f => f !== 'index.html' && !later.has(f)).map(f => `./${f}`)];
      for (const folder of ['standard_fonts', 'wasm', 'iccs', 'cmaps']) for (const f of readdirSync(`${PDFJS}/${folder}`)) {
        if (/quickjs|nowasm/i.test(f)) continue;   // for scripts inside PDFs and for old browsers
        const fileName = `pdf/${version}/${folder}/${f}`;
        this.emitFile({ type: 'asset', fileName, source: readFileSync(`${PDFJS}/${folder}/${f}`) });
        if (folder !== 'cmaps' && !f.startsWith('LICENSE')) files.push(`./${fileName}`);
      }
      const hash = createHash('sha256').update(files.join()).update([...later].join());
      for (const f of extra) hash.update(readFileSync(`public/${f}`));
      hash.update(readFileSync('index.html'));
      const source = readFileSync('scripts/sw.js', 'utf8').replaceAll('__VERSION__', hash.digest('hex').slice(0, 12)).replace('= __FILES__', () => `= ${JSON.stringify(files)}`)
        .replace('= __LATER__', () => `= ${JSON.stringify([...later].map(f => `./${f}`))}`);
      this.emitFile({ type: 'asset', fileName: 'sw.js', source });
    },
  };
}

/** KaTeX lists every font in three formats. All browsers this app works in read the smallest one. */
const smallFonts = (): Plugin => ({
  name: 'small-fonts', enforce: 'pre',
  transform(code, id) { return /katex(\.min)?\.css/.test(id) ? { code: code.replace(/,url\([^)]*\.(?:woff|ttf)\) format\("[^"]*"\)/g, ''), map: null } : undefined; },
});

export default defineConfig({
  base: './',   // relative addresses, so the app works from any folder on any host
  define: { __PDFJS__: JSON.stringify(version) },
  plugins: [react(), smallFonts(), ownLoader(), offline()],
  build: {
    target: 'safari17', chunkSizeWarningLimit: 700,
    // Some hosts do not know that .mjs files are scripts.
    rollupOptions: { output: { assetFileNames: a => a.names[0]?.endsWith('.mjs') ? `assets/${a.names[0].slice(0, -4)}-[hash].js` : 'assets/[name]-[hash][extname]' } },
  },
});
