import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setWasmDir } from '../src/core/parser.mjs';
import { Engine } from '../src/core/engine.mjs';
import { langOf } from '../src/core/langs.mjs';

process.env.LOUPE_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'loupe-home-'));
setWasmDir(path.resolve('dist/wasm'));
const { checkAnswer, mendPlaces } = await import('../src/core/check.mjs');
const { spots, sharedState } = await import('../src/core/probe.mjs');
const project = async (files) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'loupe-c-')); for (const [f, t] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); fs.writeFileSync(path.join(d, f), t); } const e = await new Engine(d).open(); await e.ws.index(); return e; };
const titles = async (f, t) => (await (await project({ [f]: t })).pitfalls(f)).map((p) => p.title);

test('An answer is checked: made-up lines, files and names are found, right ones pass, a wrong folder is put right', async () => {
  const e = await project({ 'app/cart.py': 'def total_price(items):\n    s = 0\n    for i in items:\n        s += i.price\n    return s\n', 'app/shop.py': 'from app.cart import total_price\n\ndef pay(items):\n    return total_price(items)\n' });
  const { user, facts } = await e.prompt('app/cart.py', 1, 5, 'simple');
  const see = (t) => checkAnswer(t, { file: facts.file, prompt: user, ws: e.ws });
  const good = see('## In short\n`total_price` adds up (L2-5).\n## How it fits\nUsed at app/shop.py:4.');
  assert.deepEqual(good.wrong, []); assert.equal(good.lines + good.places + good.names, 3);
  assert.deepEqual(see('It logs on L40, calls `sendInvoice` and is used at app/billing.py:3 and app/shop.py:99.').wrong.map((w) => w.what).sort(), ['L40', '`sendInvoice`', 'app/billing.py:3', 'app/shop.py:99'].sort());
  assert.deepEqual(see('## Tests\n- Try `items = [None]`: it fails (L4)').wrong, []);
  assert.equal(mendPlaces('see src/app/shop.py:4', e.ws), 'see app/shop.py:4'); assert.equal(mendPlaces('see other.py:4', e.ws), 'see other.py:4');
  const r = await e.explain({ file: 'app/cart.py', start: 1, end: 5, provider: { id: 't', model: 'm', stream: async () => '## In short\nSee src/app/shop.py:4 and L77.' } });
  assert.match(r.text, /See app\/shop\.py:4/); assert.deepEqual(r.check.wrong.map((w) => w.what), ['L77']);
});
test('A loop that never reaches its second item is found, and normal loops are left alone', async () => {
  const T = 'The loop never gets past its first item';
  assert.ok((await titles('a.py', 'def f(ks, v):\n    for k in ks:\n        if ok(k, v):\n            return True\n        return False\n')).includes(T));
  assert.ok((await titles('A.java', 'class A { boolean f(java.util.List<String> l) { for (String s : l) { if (s.isEmpty()) { return true; } return false; } return false; } }')).includes(T));
  assert.ok((await titles('a.go', 'package a\nfunc f(l []int) bool {\n\tfor _, x := range l {\n\t\tif x > 3 {\n\t\t\treturn true\n\t\t}\n\t\treturn false\n\t}\n\treturn false\n}\n')).includes(T));
  for (const [f, t] of [['b.py', 'def f(ks):\n    for k in ks:\n        if ok(k):\n            return True\n    return False\n'], ['c.py', 'def f(ks):\n    for k in ks:\n        log(k)\n        return k\n'], ['d.py', 'def f():\n    for attempt in retry():\n        x = go()\n        return x\n'], ['e.js', 'function f(a) { for (const x of a) if (x) return true; return false }'], ['g.js', 'function f(a) { for (const x of a) { if (!x) continue; go(x); break; } }']]) assert.ok(!(await titles(f, t)).includes(T), f);
});
test('Java: boxed numbers compared with !=, plain ones left alone', async () => {
  const pet = (t) => `class Pet { private ${t} id; public ${t} getId() { return id; } }\nclass B { boolean same(Pet a, Pet b) { return a.getId() == b.getId(); } }`;
  assert.ok((await titles('B.java', pet('Integer'))).some((t) => /Two Integer objects/.test(t)));
  assert.ok(!(await titles('B.java', pet('int'))).some((t) => /objects compared/.test(t)));
});
test('Spots to check, and state shared between methods', async () => {
  const code = 'class Q {\n  #list = [];\n  #head = 0;\n  take() {\n    const x = this.#list[this.#head];\n    this.#head++;\n    return x;\n  }\n  all(n) {\n    const out = [];\n    for (let i = 0; i < this.#list.length; i++) {\n      if (this.#list[i] && !out.includes(n) || n) out.push(this.#list[i - 1]);\n    }\n    this.#head = 0;\n    return out;\n  }\n}\n';
  const e = await project({ 'q.js': code }), s = spots(code.split('\n'), 9, 16).map((x) => x.text).join('\n');
  assert.match(s, /loop, L11-13/); assert.match(s, /joined conditions/); assert.match(s, /neighbour/);
  const m = e.ws.symbolsIn('q.js').find((x) => x.name === 'all');
  assert.deepEqual(sharedState(e.ws, { ...m, file: 'q.js' }).map((x) => [x.name, x.by.map((b) => b.s.name)]), [['#head', ['take']]]);
  assert.ok(langOf('q.js'));
});
test('The second look: runs beside the answer for small models, adds only what is new, and can fail without harm', async () => {
  const { isSmall } = await import('../src/core/ai.mjs');
  for (const m of ['claude-haiku-5-5', 'gemini-flash-latest', 'gpt-6-luna', 'auto']) assert.ok(isSmall({ id: 'x', model: m }), m);
  for (const m of ['sonnet', 'claude-opus-5-6', 'gpt-6.3-astra', 'gemini-4-neon-high']) assert.ok(!isSmall({ id: 'x', model: m }), m);
  const code = 'def pay(items, limit):\n    total = 0\n    for i in items:\n        total = i.price\n    if total > limit:\n        raise ValueError()\n    return total\n';
  const e = await project({ 'pay.py': code }), seen = [];
  const main = '## In short\nAdds prices.\n## Watch out\n- [low] L5: a missing limit raises an unclear error when limit is None.\n## Tests\nNone.';
  const ai = (hunt) => ({ id: 't', model: 'haiku', stream: async (m) => { seen.push(m); if (!/only job is to find/.test(m.system)) return main; if (hunt instanceof Error) throw hunt; return hunt; } });
  const ask = (h, o) => e.explain({ file: 'pay.py', start: 1, end: 7, provider: ai(h), fresh: true, ...o });
  const r = await ask('## Suspects\nx\n## Findings\n- [high] L4: total is replaced, not added. [1, 2] gives 2. Use +=.\n- [low] L5: a missing limit raises an unclear error when limit is None\n- [high] L99: nonsense');
  assert.deepEqual(r.found.map((x) => [x.severity, x.line]), [['high', 4]]); assert.equal(r.second, 'done'); assert.equal(seen.length, 2);
  assert.equal(seen.filter((m) => m.user.includes('## Suspects')).length, 1);
  assert.equal((await ask(new Error('busy'))).second, 'failed'); assert.deepEqual((await ask('## Findings\nNone.')).found, []);
  seen.length = 0; await ask('x', { mode: 'kid' }); await e.explain({ file: 'pay.py', start: 1, end: 7, provider: { ...ai('x'), model: 'sonnet' }, fresh: true }); assert.equal(seen.length, 2);
});
test('Things that do not match are asked about, and ordinary code is left alone', async () => {
  const { oddities } = await import('../src/core/probe.mjs');
  const odd = async (files, f, name) => { const e = await project(files), s = e.ws.symbolsIn(f).find((x) => x.name === name); return oddities(e.ws, await e.facts(f, s.start, s.end), s.start, s.end).map((x) => `${x.line} ${x.text}`).join('\n'); };
  assert.match(await odd({ 'a.go': 'package a\nfunc reply(methods ...string) {}\nfunc run(ms []string) {\n\tx := len(ms)\n\t_ = x\n\treply()\n}\n' }, 'a.go', 'run'), /6 reply can also take methods/);
  assert.match(await odd({ 'b.py': 'class A:\n    def f(self, s):\n        x = 1\n        self.idle = s\n        self.stats["idle"] += s\n        return x\n' }, 'b.py', 'f'), /4 idle is replaced here.*L5 it is added to/);
  assert.match(await odd({ 'c.js': 'function f(v, limitSeconds) {\n  const delay = Number(v) * 1000;\n  if (delay >= limitSeconds) return 0;\n  return delay;\n}\n' }, 'c.js', 'f'), /3 delay was multiplied/);
  assert.match(await odd({ 'b.go': 'package b\ntype C struct{ fails, extFails int }\nfunc (c *C) hit() { c.extFails++ }\nfunc (c *C) close(a int, b int) {\n\tif a > b {\n\t\tc.fails = 0\n\t}\n}\n' }, 'b.go', 'close'), /6 fails is cleared here, but the related extFails/);
  assert.equal(await odd({ 'd.js': 'function f(a) {\n  let sum = 0;\n  for (const x of a) sum += x;\n  const avg = sum / a.length;\n  return avg;\n}\n' }, 'd.js', 'f'), '');
});
