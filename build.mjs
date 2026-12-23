// npm run build  ->  dist/ holds everything needed to run. Nothing else has to be installed.
import { build } from 'esbuild';
import fs from 'node:fs';
import { LANGS } from './src/core/langs.mjs';

const { version } = JSON.parse(fs.readFileSync('package.json', 'utf8'));
fs.rmSync('dist', { recursive: true, force: true });
fs.mkdirSync('dist/wasm', { recursive: true });
const wasm = 'node_modules/@vscode/tree-sitter-wasm/wasm/';
for (const g of ['tree-sitter.wasm', ...new Set(Object.values(LANGS).map((l) => `tree-sitter-${l.grammar}.wasm`))]) fs.copyFileSync(wasm + g, `dist/wasm/${g}`);
const node = { bundle: true, platform: 'node', target: 'node20', format: 'cjs', define: { __VERSION__: JSON.stringify(version) }, legalComments: 'linked', logLevel: 'warning' };
await build({ ...node, entryPoints: ['src/cli.mjs'], outfile: 'dist/loupe.cjs', banner: { js: '#!/usr/bin/env node' } });
await build({ ...node, entryPoints: ['src/vscode/extension.mjs'], outfile: 'dist/extension.cjs', external: ['vscode'] });
await build({ entryPoints: ['src/ui/app.js', 'src/ui/panel.js', 'src/ui/app.css', 'src/ui/panel.css'], outdir: 'dist/ui', bundle: true, format: 'esm', splitting: true, minify: true, target: 'es2022', loader: { '.woff2': 'file' }, legalComments: 'linked', logLevel: 'warning', chunkNames: 'chunks/[hash]' });
for (const f of ['index.html', 'icon.svg']) fs.copyFileSync(`src/ui/${f}`, `dist/ui/${f}`);
console.log(`Built Loupe ${version}`);
