import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { setWasmDir } from '../src/core/parser.mjs';
import { Engine } from '../src/core/engine.mjs';
import { redact } from '../src/core/prompt.mjs';
import { langOf, LANGS } from '../src/core/langs.mjs';

process.env.LOUPE_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'loupe-home-'));
const here = import.meta.dirname;
setWasmDir(path.join(here, '../dist/wasm'));
const root = path.join(here, 'sample');
const J = 'java/src/main/java/com/acme/';
const e = await new Engine(root).open();
const at = (file, text) => fs.readFileSync(path.join(root, file), 'utf8').split('\n').findIndex((l) => l.includes(text)) + 1;
const facts = (file, a, b = a) => e.facts(file, typeof a === 'number' ? a : at(file, a), typeof b === 'number' ? b : at(file, b));
const titles = (f) => f.pitfalls.map((p) => p.title);

test('a line gets a plain sentence, its inputs and what depends on it', async () => {
  const f = await facts('shop/pricing.py', 'amount += item');
  assert.match(f.plain, /Updates `amount`/);
  assert.deepEqual(f.needs.map((n) => n.name).sort(), ['amount', 'item']);
  assert.equal(f.symbol.name, 'total');
  const g = await facts('shop/pricing.py', 'amount = total(basket)');
  assert.match(g.plain, /Calls `total` with `basket` and keeps the result as `amount`/);
  assert.deepEqual(g.changes.map((n) => n.name), ['amount']);
  assert.equal(g.calls[0].file, 'shop/pricing.py');
  assert.match((await facts('shop/pricing.py', 'amount = 0', 'return amount')).plain, /3 decisions, repeats work in 1 loop,/);
});

test('selecting a function finds callers, tests and the inputs tests use', async () => {
  const f = await facts('shop/pricing.py', 'def total');
  assert.equal(f.scope, 'whole');
  assert.deepEqual(f.calledBy.map((c) => c.name), ['checkout']);
  assert.deepEqual(f.tests.map((t) => t.name), ['test_total_adds_items', 'test_total_discount']);
  assert.match(f.tests[1].inputs[0], /50/);
  assert.match(f.plain, /Add up a basket/);
});

test('calls through a Java interface reach the class behind it', async () => {
  const f = await facts(`${J}OrderServiceImpl.java`, 'public Order place');
  assert.equal(f.scope, 'whole');
  assert.deepEqual(f.calledBy.map((c) => [c.name, c.via]), [['OrderController.create', 'OrderService']]);
  assert.deepEqual(f.tests.map((t) => t.name), ['capsQuantity']);
  const c = await facts(`${J}OrderController.java`, 'orders.place');
  assert.deepEqual(c.calls.map((x) => x.name), ['OrderServiceImpl.place']);
});

test('typescript: interface calls, arrow functions and test blocks', async () => {
  const f = await facts('web/api.ts', 'async save(id: string): Promise<void> {');
  assert.ok(f.calledBy.some((c) => c.name === 'Service.store'), JSON.stringify(f.calledBy));
  const l = await facts('web/api.ts', 'export const load');
  assert.deepEqual(l.tests.map((t) => t.name), ['loads a']);
});

test('planted mistakes are found', async () => {
  const py = await e.pitfalls('shop/pricing.py');
  const has = (list, re, line) => assert.ok(list.some((p) => re.test(p.title) && (!line || p.line === line)), `${re} missing in ${JSON.stringify(list.map((p) => [p.line, p.title]))}`);
  has(py, /shared between calls/); has(py, /swallowed/); has(py, /no time limit/); has(py, /Nobody waits for `save_order`/); has(py, /name that does not exist/);
  const st = await e.pitfalls('shop/store.py');
  has(st, /SQL/); has(st, /Freezes/);
  const ts = await e.pitfalls('web/api.ts');
  has(ts, /not in package.json/); has(ts, /file that does not exist/); has(ts, /forEach/); has(ts, /Loose/); has(ts, /Nobody waits for `save`/); has(ts, /Broken JSON/);
  const ja = await e.pitfalls(`${J}OrderServiceImpl.java`);
  has(ja, /==/); has(ja, /nothing is found/); has(ja, /swallowed/);
});

test('good code is left alone', async () => {
  assert.deepEqual(titles(await facts('shop/pricing.py', 'def safe')), []);
  assert.deepEqual(titles(await facts('shop/store.py', 'def find')), []);
  assert.deepEqual(titles(await facts('shop/store.py', 'async def run')), []);
  assert.deepEqual(titles(await facts('web/api.ts', 'async save(id: string): Promise<void> {')), []);
  assert.deepEqual(await e.pitfalls(`${J}OrderController.java`), []);
});

test('patterns that look risky but are fine stay quiet', async () => {
  const w = await new Engine(fs.mkdtempSync(path.join(os.tmpdir(), 'loupe-ok-'))).open();
  const run = async (file, text) => { await w.ws.setText(file, text); return (await w.pitfalls(file)).filter((p) => p.severity !== 'low').map((p) => p.title); };
  // names fixed in the code, values passed as parameters
  assert.deepEqual(await run('a.py', 'class S:\n    def f(self, cur, v):\n        cur.execute(f"INSERT INTO {self._jobs} (a) VALUES (:1)", [v])\n        cur.execute(f"SELECT a FROM {self._t} WHERE x = :p "\n                    f"AND y = 1", v)\n'), []);
  assert.deepEqual(await run('b.ts', "db.prepare(`INSERT INTO ${ent.table} (a) VALUES (${all.map(() => '?').join(', ')})`).bind(x);\n"), []);
  assert.deepEqual(await run('c.py', 'def f(cur, ids):\n    cur.execute(f"SELECT a FROM t WHERE id IN ({\',\'.join([\'?\'] * len(ids))})", ids)\n'), []);
  assert.deepEqual(await run('K.java', 'interface K { @Query("SELECT b FROM Book b WHERE b.name LIKE %?1%" + " OR b.isbn LIKE %?1%") List<B> f(String k); }\n'), []);
  assert.deepEqual(await run('l.ts', "db.prepare(`SELECT '${kind}' AS k, id FROM ${ent.table} WHERE id = ?`);\n"), []);
  assert.deepEqual(await run('m.py', 'def f(self, v):\n    return (f"SELECT a FROM {v} v "\n            f"JOIN x ON v.id = {fcol(1)} WHERE id IN ({binds})")\n'), []);
  // the usual React pattern: started without waiting, handles its own errors
  assert.deepEqual(await run('d.jsx', 'export function P() {\n  const load = async () => { try { await get(); } catch (e) { setError(e); } };\n  useEffect(() => { load(); }, []);\n  return <p>hi</p>;\n}\n'), []);
  // the same shapes, but wrong
  for (const [f, t, re] of [
    ['e.py', 'def f(cur, name):\n    cur.execute(f"SELECT a FROM t WHERE x = {name}")\n', /SQL/], ['f.py', 'def f(cur, name):\n    cur.execute("SELECT a FROM t WHERE x = \'" + name + "\'")\n', /SQL/],
    ['g.ts', 'db.query(`SELECT a FROM t WHERE x = ${req.query.x}`);\n', /SQL/], ['H.java', 'class H { void f(String n) { q("DELETE FROM t WHERE x=" + n); } }\n', /SQL/],
    ['i.py', 'def f(x, seen=[]):\n    seen.append(x)\n    return seen\n', /shared/], ['j.jsx', 'async function save() { await put(); }\nfunction P() {\n  save();\n  done();\n}\n', /Nobody waits/],
  ]) assert.ok((await run(f, t)).some((x) => re.test(x)), `${f} should be caught`);
});

test('JSX, settings and the middle of long statements get words too', async () => {
  const w = await new Engine(fs.mkdtempSync(path.join(os.tmpdir(), 'loupe-jsx-'))).open();
  await w.ws.setText('a.jsx', 'export const A = () => {\n  return (\n    <Main title="x">\n      <p>Hello there</p>\n      {items.map((i) => <Row key={i} />)}\n    </Main>\n  );\n};\nconst s = {\n  box: {\n    fontSize: 80,\n  },\n};\nhttp.a()\n  .permitAll()\n  .b();\n');
  const says = async (l) => (await w.facts('a.jsx', l)).plain;
  assert.match(await says(3), /component `Main`.*`title`/); assert.match(await says(4), /a `p` on the page with the text "Hello there"/); assert.match(await says(5), /Works out what to show/); assert.match(await says(11), /Sets `fontSize` to `80`/); assert.match(await says(15), /Part of what starts on line 14/);
});

test('edge cases come from what the code does with its inputs', async () => {
  const f = await facts('shop/pricing.py', 'def average');
  assert.ok(f.edgeCases.some((x) => x.input === 'prices' && /empty/.test(x.try)));
  assert.equal(f.tests.length, 0);
});

test('flowchart follows the code', async () => {
  const f = await facts(`${J}OrderServiceImpl.java`, 'public Order place');
  const n = (re) => f.flow.nodes.find((x) => re.test(x.text));
  const go = (a, b, label) => assert.ok(f.flow.edges.some((x) => x.from === a.id && x.to === b.id && (label === undefined || x.label === label)), `${a.text} -> ${b.text}`);
  go(n(/admin/), n(/^throw/), 'yes'); go(n(/admin/), n(/qty > 10/), 'no'); go(n(/^for/), n(/order.add/), 'each time'); go(n(/^try/), n(/^catch/), 'if it fails'); go(n(/^catch/), n(/^return order/));
  assert.equal(n(/^throw/).kind, 'fail');
  assert.ok(!f.flow.edges.some((x) => x.from === n(/^throw/).id), 'nothing follows a throw');
  const p = await facts('shop/pricing.py', 'def total');
  const loop = p.flow.nodes.find((x) => x.kind === 'loop');
  assert.ok(p.flow.edges.filter((x) => x.to === loop.id && x.back).length === 2, 'continue and end of body both go back');
  const sw = await facts('web/api.ts', 'export const load');
  assert.equal(sw.flow.nodes.filter((x) => x.kind === 'end').length, 2, JSON.stringify(sw.flow));
});

test('prompt has the evidence and hides secrets', async () => {
  const p = await e.prompt('shop/pricing.py', at('shop/pricing.py', 'def total'), at('shop/pricing.py', 'def total'), 'all');
  assert.match(p.user, /Used by: checkout \(shop\/pricing.py:/); assert.match(p.user, /test_total_discount/); assert.match(p.user, /N1 \[/); assert.match(p.user, /Corner Shop/);
  const r = redact('password = "hunter22"\n12| API_KEY=abcd1234efgh\nconst t = "sk-abcdefghijklmnopqrstu"\npostgres://bob:pw123456@db/x\npassword = get_password()\nif token == other_token:');
  for (const s of ['hunter22', 'abcd1234efgh', 'sk-abc', 'pw123456']) assert.ok(!r.includes(s), `${s} leaked: ${r}`);
  assert.match(r, /get_password\(\)/); assert.match(r, /token == other_token/);
});

test('files outside the folder are refused', async () => {
  for (const p of ['../../package.json', '/etc/passwd', '..\\x']) await assert.rejects(e.facts(p, 1), /outside|not found/);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'loupe-link-'));
  fs.symlinkSync('/etc/hosts', path.join(dir, 'a.py'));
  await assert.rejects((await new Engine(dir).open()).facts('a.py', 1), /outside/);
});

test('odd input does not crash', async () => {
  for (const [a, b] of [[0, 0], [-5, 3], [9999, 9999], [5, 2], ['x', null]]) assert.ok((await e.facts('shop/pricing.py', a, b)).file);
  await e.ws.setText('broken.py', 'def f(:\n  if x\n   return ((\n'); assert.ok(await e.facts('broken.py', 1, 3));
  await e.ws.setText('empty.ts', ''); assert.ok(await e.facts('empty.ts', 1, 1));
  await e.ws.setText('crlf.py', 'def a(x):\r\n    return x\r\n'); assert.equal((await e.facts('crlf.py', 1)).scope, 'whole');
  for (const f of ['broken.py', 'empty.ts', 'crlf.py']) e.ws.clearText(f);
});

test('every language: functions, calls, plain words and a flowchart', async () => {
  const src = {
    'a.go': 'package main\n\nfunc add(a int, b int) int {\n\tif a > b {\n\t\treturn a\n\t}\n\tfor i := 0; i < b; i++ {\n\t\ta += i\n\t}\n\treturn a / b\n}\n\nfunc main() {\n\tx := add(1, 2)\n\tprintln(x)\n}\n',
    'a.cs': 'class A {\n  int Add(int a, int b) {\n    if (a > b) { return a; }\n    foreach (var i in Get()) { a += i; }\n    return a / b;\n  }\n  void Main() {\n    var x = Add(1, 2);\n  }\n}\n',
    'a.php': '<?php\nfunction add($a, $b) {\n  if ($a > $b) { return $a; }\n  foreach ($b as $i) { $a += $i; }\n  return $a / $b;\n}\nfunction main() {\n  $x = add(1, 2);\n}\n',
    'a.rs': 'fn add(a: i32, b: i32) -> i32 {\n  if a > b { return a; }\n  for i in 0..b { go(i); }\n  a / b\n}\nfn main() {\n  let x = add(1, 2);\n}\n',
    'a.rb': 'def add(a, b)\n  if a > b\n    return a\n  end\n  while a < b\n    a += 1\n  end\n  a / b\nend\ndef main\n  x = add(1, 2)\nend\n',
    'a.cpp': 'int add(int a, int b) {\n  if (a > b) { return a; }\n  for (int i = 0; i < b; i++) { a += i; }\n  return a / b;\n}\nint main() {\n  int x = add(1, 2);\n}\n',
    'a.jsx': 'export function Add({ a, b }) {\n  if (a > b) { return null; }\n  for (const i of b) { go(i); }\n  return <p>{a / b}</p>;\n}\nfunction Main() {\n  const x = Add(1, 2);\n}\n',
  };
  const w = new Engine(fs.mkdtempSync(path.join(os.tmpdir(), 'loupe-langs-')));
  await w.open();
  for (const [f, t] of Object.entries(src)) {
    await w.ws.setText(f, t);
    const l = t.split('\n').findIndex((x) => /[Aa]dd\(/.test(x)) + 1;
    const a = await w.facts(f, l);
    assert.equal(a.scope, 'whole', f);
    assert.ok(a.calledBy.some((c) => /[Mm]ain/.test(c.name)), `${f}: ${JSON.stringify(a.calledBy)}`);
    assert.ok(a.flow?.nodes.some((n) => n.kind === 'ask') && a.flow.nodes.some((n) => n.kind === 'loop'), `${f}: ${JSON.stringify(a.flow?.nodes.map((n) => [n.kind, n.text]))}`);
    const cl = t.split('\n').findIndex((x) => /[Aa]dd\(1/.test(x)) + 1;
    assert.match((await w.facts(f, cl)).plain ?? '', /Calls `[Aa]dd`.*keeps the result as/, f);
    assert.ok(!a.edgeCases.length || a.edgeCases.every((x) => x.try), f);
  }
  for (const id of Object.keys(LANGS)) assert.ok(langOf(`x.${LANGS[id].ext[0]}`), id);
});

test('one program, 34 languages: same answers', async () => {
  const w = await new Engine(path.join(here, 'langs')).open();
  const functional = /\.(ex|erl|hs|ml|clj|lisp|scm|el|gleam|elm|res)$/;
  assert.ok(w.ws.allFiles.length >= 34);
  for (const f of w.ws.allFiles) {
    const s = w.ws.symbolsIn(f), add = s.find((x) => /^add([-_]num)?$/i.test(x.name));
    assert.ok(add, `${f}: add not found among ${s.map((x) => x.name)}`);
    const a = await w.facts(f, add.start, add.end), kinds = new Set(a.flow?.nodes.map((n) => n.kind));
    if (!/\.(sh|pl)$/.test(f)) assert.match(add.params.map((x) => x.name).join(), /^\W?a,\W?b$/i, f);
    assert.ok(kinds.has('ask'), `${f}: no decision`); if (!functional.test(f)) assert.ok(kinds.has('loop'), `${f}: no loop`);
    assert.ok([...a.outside, ...a.calls.map((c) => c.name)].some((x) => /step/i.test(x)), `${f}: step() not seen`);
    if (f.endsWith('.sql')) continue;
    assert.ok(a.calledBy.some((c) => /main$/i.test(c.name)), `${f}: caller not found`);
    const row = w.ws.read(f).split('\n').findIndex((l) => /\bx\b.*add/i.test(l)) + 1;
    if (row) assert.match((await w.facts(f, row, row)).plain ?? '', /Calls .*add.*keeps the result as .*x/i, f);
  }
});

test('review lists changed functions, riskiest first', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'loupe-git-'));
  fs.cpSync(root, dir, { recursive: true });
  const git = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd: dir });
  git('init', '-qb', 'main'); git('add', '.'); git('commit', '-qm', 'x');
  const w = await new Engine(dir).open();
  assert.equal((await w.review()).items.length, 0);
  const p = path.join(dir, 'shop/pricing.py');
  fs.writeFileSync(p, fs.readFileSync(p, 'utf8').replace('amount = 0', 'amount = 1').replace('f.read()', 'f.read().strip()'));
  fs.writeFileSync(path.join(dir, 'fresh.py'), 'def brand_new():\n    return 1\n');
  const r = await w.review();
  assert.deepEqual(new Set(r.items.map((i) => i.name)), new Set(['total', 'safe', 'brand_new']));
  assert.equal(r.items[0].name, 'total');
  await assert.rejects(w.review('--output=x'), /not a valid/); await assert.rejects(w.review('nope'), /does not know/);
  git('checkout', '-qb', 'feat'); git('add', '.'); git('commit', '-qm', 'y');
  assert.equal((await w.review('main')).items.length, 3);
});

test('project overview', async () => {
  const v = await e.overview();
  assert.equal(v.tests, 4); assert.ok(v.entries.some((x) => x.name === 'OrderController.create'), JSON.stringify(v.entries)); assert.ok(v.diagram);
});

test('answers are kept, and asked for again only when wanted', async () => {
  let n = 0;
  const provider = { id: 'fake', model: 'm', stream: async (_, { onText }) => { n++; onText('## In short\nhi'); return '## In short\nhi'; } };
  const a = { file: 'shop/pricing.py', start: 7, end: 7, provider };
  assert.equal((await e.explain(a)).cached, false); assert.equal((await e.explain(a)).cached, true); assert.equal(n, 1);
  await e.explain({ ...a, fresh: true }); assert.equal(n, 2);
  await assert.rejects(e.explain({ ...a, mode: 'nope' }), /Unknown mode/);
});
