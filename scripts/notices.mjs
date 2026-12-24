// Writes THIRD_PARTY_NOTICES.md: every package that ends up inside dist/, with its licence. Run it after changing dependencies.
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';

const base = { bundle: true, write: false, metafile: true, logLevel: 'error', define: { __VERSION__: '""' } }, used = new Set(['node_modules/@vscode/tree-sitter-wasm', 'node_modules/tree-sitter-wasm', 'node_modules/@lumis-sh/wasm-swift']);
for (const r of [
  await build({ ...base, platform: 'node', format: 'cjs', external: ['vscode'], outdir: 'x', entryPoints: ['src/cli.mjs', 'src/vscode/extension.mjs'] }),
  await build({ ...base, format: 'esm', splitting: true, outdir: 'x', loader: { '.woff2': 'file' }, entryPoints: ['src/ui/app.js', 'src/ui/panel.js', 'src/ui/chattab.js', 'src/ui/app.css', 'src/ui/panel.css'] }),
]) for (const f of Object.keys(r.metafile.inputs)) { const m = /^(.*node_modules\/(?:@[^/]+\/)?[^/]+)\//.exec(f); if (m) used.add(m[1]); }
const groups = new Map();
for (const d of [...used].sort()) {
  const p = JSON.parse(fs.readFileSync(path.join(d, 'package.json'), 'utf8')), f = fs.readdirSync(d).find((x) => /^(licen[cs]e|copying)(\.|-|$)/i.test(x)), text = f ? fs.readFileSync(path.join(d, f), 'utf8').replace(/\r/g, '').trim() : `Licence: ${p.license ?? 'not stated'} (the package has no licence file)`;
  if (!groups.has(text)) groups.set(text, []); groups.get(text).push(`${p.name} ${p.version} (${typeof p.license === 'string' ? p.license : p.license?.type ?? 'see below'})`);
}
fs.writeFileSync('THIRD_PARTY_NOTICES.md', `# Third-party notices

Loupe is under the MIT licence (see \`LICENSE\`). The built version also contains the packages below, each under its own licence. This file is made by \`scripts/notices.mjs\`.

The language grammars come ready-made from the packages \`@vscode/tree-sitter-wasm\`, \`tree-sitter-wasm\` and \`@lumis-sh/wasm-swift\`. Each grammar was written by its own authors, whose projects can be found through those packages.

${[...groups].map(([t, l]) => `## ${l.map((x) => x).join('\n## ')}\n\n\`\`\`text\n${t.replace(/```/g, "'''")}\n\`\`\``).join('\n\n')}
`);
console.log(`${used.size} packages, ${groups.size} licence texts`);
for (const [t, l] of groups) if (/no licence file/.test(t)) console.log('No licence file:', l.join(', '));
