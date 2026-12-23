import fs from 'node:fs';
import path from 'node:path';
import TS from '@vscode/tree-sitter-wasm/wasm/tree-sitter.js';
import { LANGS } from './langs.mjs';

let ready;
let wasmDir;
const languages = new Map();

/** Point the parser at the folder that holds the tree-sitter .wasm files. */
export function setWasmDir(dir) { wasmDir = dir; }

async function load(langId) {
  ready ??= TS.Parser.init({ wasmBinary: fs.readFileSync(path.join(wasmDir, 'tree-sitter.wasm')) });
  await ready;
  if (!languages.has(langId)) {
    const p = (async () => {
      const file = path.join(wasmDir, `tree-sitter-${LANGS[langId].grammar}.wasm`);
      const parser = new TS.Parser();
      parser.setLanguage(await TS.Language.load(new Uint8Array(fs.readFileSync(file))));
      return parser;
    })();
    languages.set(langId, p);
  }
  return languages.get(langId);
}

/** Parse text and hand the root node to `use`. The tree is freed afterwards, so return plain data only. */
export async function withTree(langId, text, use) {
  const parser = await load(langId);
  const tree = parser.parse(text);
  try { return use(tree.rootNode); } finally { tree.delete(); }
}

export const line = (n) => n.startPosition.row + 1;
export const endLine = (n) => n.endPosition.row + (n.endPosition.column === 0 && n.endPosition.row > n.startPosition.row ? 0 : 1);
export const field = (n, f) => n.childForFieldName(f);
export const oneLine = (s, max = 90) => {
  const t = s.replace(/\s+/g, ' ').trim();
  return t.length > max ? t.slice(0, max - 1) + '…' : t;
};

export function walk(node, visit) {
  if (visit(node) === false) return;
  for (const c of node.namedChildren) if (c) walk(c, visit);
}
