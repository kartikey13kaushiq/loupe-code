import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import Module, { createRequire } from 'node:module';
import path from 'node:path';

// A stand-in for VS Code: every part of it can be called, and nothing happens. Enough to notice an extension that cannot start.
function stub(name, extra = {}) { const f = function () { return stub(name); }; return new Proxy(f, { get: (_, k) => k in extra ? extra[k] : k === Symbol.toPrimitive ? () => 1 : k === Symbol.iterator ? function* () {} : k === 'then' ? undefined : (extra[k] = stub(`${name}.${String(k)}`)), set: (_, k, v) => { extra[k] = v; return true; }, construct: () => stub(name) }); }

test('The extension starts, and every command in the menus exists', () => {
  const root = path.join(import.meta.dirname, '..'), pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')), made = new Set();
  const parts = { commands: stub('commands', { registerCommand: (id) => { made.add(id); return { dispose() {} }; }, executeCommand: async () => {} }), workspace: stub('workspace', { workspaceFolders: [], getConfiguration: () => ({ get: (_, d) => d }) }), window: stub('window', { activeTextEditor: undefined, visibleTextEditors: [] }) };
  const used = new Set(fs.readFileSync(path.join(root, 'src', 'vscode', 'extension.mjs'), 'utf8').matchAll(/\bvscode\.(\w+)/g).map((m) => m[1])), vscode = Object.fromEntries([...used].map((k) => [k, parts[k] ?? stub(k)]));
  const load = Module._load; Module._load = function (id, ...a) { return id === 'vscode' ? vscode : load.call(this, id, ...a); };
  try {
    const store = { get: (_, d) => d, update: async () => {} };
    createRequire(import.meta.url)(path.join(root, 'dist', 'extension.cjs')).activate({ subscriptions: [], extensionPath: root, extensionUri: {}, globalState: store, workspaceState: store, extension: { packageJSON: pkg } });
  } finally { Module._load = load; }
  assert.deepEqual(pkg.contributes.commands.map((c) => c.command).filter((c) => !made.has(c)), []);
});
