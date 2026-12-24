import fs from 'node:fs';
import path from 'node:path';
import TS from '@vscode/tree-sitter-wasm/wasm/tree-sitter.js';
import { cfgOf, extOf, isPage } from './langs.mjs';
import { adapt } from './adapt.mjs';
import { readLisp } from './lisp.mjs';
import { readAny } from './universal.mjs';

let ready;
let wasmDir;
const languages = new Map();

/** Point the parser at the folder that holds the tree-sitter .wasm files. */
export function setWasmDir(dir) { wasmDir = dir; }

async function load(grammar) {
  
  ready ??= TS.Parser.init({ wasmBinary: fs.readFileSync(path.join(wasmDir, 'tree-sitter.wasm')) });
  await ready;
  if (!languages.has(grammar)) {
    const p = (async () => {
      const file = path.join(wasmDir, `tree-sitter-${grammar}.wasm`);
      const parser = new TS.Parser();
      parser.setLanguage(await TS.Language.load(new Uint8Array(fs.readFileSync(file))));
      return parser;
    })();
    languages.set(grammar, p);
  }
  return languages.get(grammar);
}

/** Parse text and hand the root node to `use`. The tree is freed afterwards, so return plain data only. */
// Common trees are plain objects, so the last few can be kept: moving the lens over a big file must feel instant.
const recent = new Map();
function kept(kind, file, text, make) {
  const k = `${kind}\n${file}`, hit = recent.get(k);
  recent.delete(k);
  const root = hit?.text === text ? hit.root : make();
  recent.set(k, { text, root });
  if (recent.size > 4) recent.delete(recent.keys().next().value);
  return root;
}

export async function withTree(langId, text, use, file = '') {
  const cfg = cfgOf(langId);
  if (cfg.reader === 'lisp') return use(kept('lisp', file, text, () => readLisp(text)));
  if (!cfg.grammar) return use(kept('any', file, text, () => readAny(text, extOf(file) || langId.slice(4))));
  if (cfg.neutral && recent.get(`${langId}\n${file}`)?.text === text) return use(recent.get(`${langId}\n${file}`).root);
  const parser = await load(cfgOf(langId).grammar);
  let tree = parser.parse(isPage(file) ? onlyScripts(text) : /\.erb$/.test(file ?? '') ? onlyTags(text) : /\.cs$/.test(file ?? '') && /\n#if/.test(text) ? text.replace(/(\b(?:class|struct|interface)\s+\w+[^{};#]*\n)([ \t]*#if[^\n]*)(\n[^{}#;]*\n)([ \t]*#endif[^\n]*)(?=\s*\{)/g, (_, a, b, c, d) => a + b.replace(/[^\r]/g, ' ') + c + d.replace(/[^\r]/g, ' ')) : text);
  // #ifdef A ... { #else ... { #endif : both halves open a block that is closed once. Read only the first half.
  if (tree.rootNode.hasError && /^(c|cpp|objc|csharp)$/.test(langId) && /^\s*#\s*(else|elif)\b/m.test(text)) {
    const again = parser.parse(firstHalves(text));
    if (!again.rootNode.hasError || countErrors(again.rootNode) < countErrors(tree.rootNode)) { tree.delete(); tree = again; } else again.delete();
  }
  try {
    if (!cfg.neutral) return use(tree.rootNode);
    const root = adapt(tree.rootNode, text, langId);
    root.hasError = tree.rootNode.hasError;
    kept(langId, file, text, () => root);
    return use(root);
  } finally { tree.delete(); }
}
function countErrors(root) { let n = 0; const go = (x) => { if (!x.hasError) return; if (x.type === 'ERROR' || x.isMissing) n++; for (let i = 0; i < x.childCount; i++) go(x.child(i)); }; go(root); return n; }
/** Blank the #else halves, and the # lines themselves, keeping every position. */
function firstHalves(text) {
  const stack = []; // one entry per open #if: is this half shown, has any half been shown
  return text.split('\n').map((l) => {
    const m = /^\s*#\s*(ifdef|ifndef|if|elif|else|endif)\b/.exec(l), blank = ' '.repeat(l.length);
    if (m) {
      const top = stack.at(-1);
      if (/^if/.test(m[1])) { const on = !/#\s*if\s+0\b/.test(l); stack.push({ on, done: on }); }
      else if (m[1] === 'endif') stack.pop();
      else if (top) { top.on = !top.done; top.done = true; }
      return blank;
    }
    return stack.every((x) => x.on) ? l : blank;
  }).join('\n');
}
/** The universal reader's view of a file that does have a grammar: used to fill holes where the grammar gave up. */
export const readLoose = (text, file) => kept('loose', file, text, () => readAny(isPage(file) ? onlyScripts(text) : text, extOf(file)));

/** Blank everything outside <script> (and Astro's --- block), so line numbers stay the same. */
/** <p><%= name %></p>: keep the code between the marks, in place. */
const onlyTags = (text) => { let out = '', at = 0; for (const m of text.matchAll(/<%(?!%)([-=#]?)([^]*?)-?%>/g)) { out += text.slice(at, m.index).replace(/[^\n]/g, ' ') + (m[1] === '#' ? m[0].replace(/[^\n]/g, ' ') : ' '.repeat(2 + m[1].length) + m[2] + m[0].slice(2 + m[1].length + m[2].length).replace('%>', ' ;').replace('-', ' ')); at = m.index + m[0].length; } return out + text.slice(at).replace(/[^\n]/g, ' '); };
function onlyScripts(text) {
  const out = []; let at = 0;
  const blank = (s) => s.replace(/[^\n]/g, ' ');
  for (const m of text.matchAll(/<script\b(?![^>]*\bsrc=)(?![^>]*type=["'](?!module|text\/javascript|text\/babel|ts)[^"']*["'])[^>]*>([^]*?)<\/script>|^---\n([^]*?)\n---/gi)) { const body = m[1] ?? m[2] ?? '', s = m.index + m[0].indexOf(body, m[1] !== undefined ? m[0].indexOf('>') : 0); out.push(blank(text.slice(at, s)), body); at = s + body.length; }
  if (!at) return ''; // a page with no script of its own
  return out.join('');
}

export const line = (n) => n.startPosition.row + 1;
export const endLine = (n) => n.endPosition.row + (n.endPosition.column === 0 && n.endPosition.row > n.startPosition.row ? 0 : 1);
export const field = (n, f) => n.childForFieldName(f);
/** A name as it is, safe to put inside a pattern. */
export const literal = (s) => s.replace(/[\\^$.*+?()[\]{}|#]/g, '\\$&');
export const oneLine = (s, max = 90) => {
  const t = s.replace(/\s+/g, ' ').trim();
  return t.length > max ? t.slice(0, max - 1) + '…' : t;
};

export function walk(node, visit) {
  if (visit(node) === false) return;
  for (const c of node.namedChildren) if (c) walk(c, visit);
}

/** `(a > 1)` without its outer brackets. `(a) or (b)` keeps them: they are not a pair. */
export function bare(t) {
  t = t.trim();
  if (t[0] !== '(' || t.at(-1) !== ')') return t;
  let d = 0;
  for (let i = 0; i < t.length; i++) { if (t[i] === '(') d++; else if (t[i] === ')' && --d === 0 && i < t.length - 1) return t; }
  return t.slice(1, -1).trim();
}
