// npm run build  ->  dist/ holds everything needed to run. Nothing else has to be installed.
import { build } from 'esbuild';
import fs from 'node:fs';
import { LANGS } from './src/core/langs.mjs';

const { version } = JSON.parse(fs.readFileSync('package.json', 'utf8'));
fs.rmSync('dist', { recursive: true, force: true });
fs.mkdirSync('dist/wasm', { recursive: true });
// Grammars come from three packages. The first folder that has one wins, except where a later one parses real code better.
const vs = 'node_modules/@vscode/tree-sitter-wasm/wasm/', more = 'node_modules/tree-sitter-wasm/out';
fs.copyFileSync(`${vs}tree-sitter.wasm`, 'dist/wasm/tree-sitter.wasm');
for (const g of new Set(Object.values(LANGS).map((l) => l.grammar).filter(Boolean))) {
  const u = g.replace('-', '_');
  const from = g === 'swift' ? 'node_modules/@lumis-sh/wasm-swift/tree-sitter-swift.wasm' : g !== 'c-sharp' && fs.existsSync(`${vs}tree-sitter-${g}.wasm`) ? `${vs}tree-sitter-${g}.wasm` : `${more}/${u}/tree-sitter-${u}.wasm`;
  fs.copyFileSync(from, `dist/wasm/tree-sitter-${g}.wasm`);
}
const node = { bundle: true, platform: 'node', target: 'node20', format: 'cjs', define: { __VERSION__: JSON.stringify(version) }, legalComments: 'linked', logLevel: 'warning' };
await build({ ...node, entryPoints: ['src/cli.mjs'], outfile: 'dist/loupe.cjs', banner: { js: '#!/usr/bin/env node' } });
await build({ ...node, entryPoints: ['src/vscode/extension.mjs'], outfile: 'dist/extension.cjs', external: ['vscode'] });
await build({ entryPoints: ['src/ui/app.js', 'src/ui/panel.js', 'src/ui/chattab.js', 'src/ui/app.css', 'src/ui/panel.css'], outdir: 'dist/ui', bundle: true, format: 'esm', splitting: true, minify: true, target: 'es2022', loader: { '.woff2': 'file' }, legalComments: 'linked', logLevel: 'warning', chunkNames: 'chunks/[hash]' });
for (const f of ['index.html', 'icon.svg']) fs.copyFileSync(`src/ui/${f}`, `dist/ui/${f}`);
console.log(`Built Loupe ${version}`);
