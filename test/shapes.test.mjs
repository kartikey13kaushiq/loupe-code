// Shapes of code that once gave a wrong answer. Each check is something a person would read off the screen.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { setWasmDir } from '../src/core/parser.mjs';
import { Engine } from '../src/core/engine.mjs';
import { flowToMermaid } from '../src/core/flow.mjs';

process.env.LOUPE_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'loupe-home-'));
setWasmDir(path.join(import.meta.dirname, '../dist/wasm'));
const root = path.join(import.meta.dirname, 'shapes');
const e = await new Engine(root).open();
/** Facts for the line that holds this text. */
const on = (file, text) => e.facts(file, ...Array(2).fill(fs.readFileSync(path.join(root, file), 'utf8').split('\n').findIndex((l) => l.includes(text)) + 1));
/** The chart as readable arrows: "question? -yes-> step". */
const arrows = (f) => { const t = new Map(f.flow.nodes.map((n) => [n.id, n.text])); return f.flow.edges.map((x) => `${t.get(x.from)} -${x.label ?? ''}-> ${t.get(x.to)}`).join('\n'); };
const has = (f, ...res) => { const a = arrows(f); for (const r of res) assert.match(a, r, `${r}\n${a}`); };

test('C: both halves of an #ifdef, and goto', async () => has(await on('go.c', 'int f('), /a > 1\?? -yes-> puts/, /a\+\+ --> return a/));
test('Rust, Scala, F#, COBOL, Crystal: every arm of a choice', async () => {
  has(await on('r.rs', 'fn a('), /k is… -Kind::A-> 1/, /-Kind::B\(x\) if x > 2-> go\(x\)/);
  has(await on('s.scala', 'def f('), /-i: Int if i > 2-> "big"/, /-s: String-> go\(s\)/);
  has(await on('m.fs', 'let name'), /-1-> "one"/); has(await on('m.fs', 'let rec fact'), /n <= 1\? -yes-> 1/);
  has(await on('e.cbl', 'MAIN-PARA.'), /WS-X is… -1-> ONE-PARA/, /while not \(WS-X > 3\) -each time-> ONE-PARA/);
  has(await on('shape.cr', 'def area'), /-1-> "a"/, /x > 3\? -yes-> 1/);
});
test('a choice or a try used as a value', async () => has(await on('v.kt', 'fun a'), /try -if it fails-> catch/, /s\.toInt\(\) --> val x/));
test('Python: for ... else, and finally', async () => has(await on('p.py', 'def find'), /for x in xs -done-> return None/, /print\("hit"\) --> try/, /finally/));
test('Pascal, Visual Basic, Fortran 77: conditions over several lines, no indentation', async () => {
  has(await e.facts('a.pas', 8, 8), /or \(X < 0\)\? -yes-> DoIt/, /-no-> Other/);
  has(await on('v.vb', 'Function Go'), /x > 3\? -yes-> Return y/, /x = 1\? -yes-> Return 1/);
  has(await on('w.f', 'SUBROUTINE FOO'), /-yes-> A\(1\) = 2/, /-no-> A\(2\) = 3/);
  assert.deepEqual((await on('w.f', 'SUBROUTINE BAR')).calledBy.map((c) => c.name), ['FOO']);
  assert.ok((await on('v.vb', 'Function Inner')).calledBy.some((c) => c.line === 3));
});
test('shell: a break inside a case leaves the loop', async () => {
  const f = await on('run.sh', 'f() {'), a = arrows(f);
  assert.match(a, /while true -each time->/); assert.match(a, /two.*\n?/); assert.match(a, /x\?? -yes-> three/);
});
test('Dart, Tcl, Lisp: functions, their inputs and callers', async () => {
  const d = await on('client.dart', 'Future<int> send'); assert.equal(d.symbol.name, 'A.send'); assert.deepEqual(d.symbol.params.map((p) => p.name), ['request', 'n']);
  assert.ok(!d.pitfalls.some((p) => /swallowed/.test(p.title)), 'a catch that rethrows is not silent');
  const t = await on('csv.tcl', 'proc ::csv'); assert.equal(t.symbol.end, 7); assert.deepEqual(t.symbol.params.map((p) => p.name), ['alternate', 'line', 'delChar']);
  assert.equal(e.ws.files.get('serve.lisp').calls.filter((c) => c.name === 'process-request').length, 2);
});
test('Elixir pipes and specs, Julia names ending in !', async () => {
  assert.deepEqual((await on('pipe.ex', 'def clean')).calledBy.map((c) => c.line), [8]);
  assert.deepEqual((await on('bang.jl', 'function fix!')).calledBy.map((c) => c.name), ['go']);
});
test('says so when it cannot tell which one is called', async () => {
  const f = await e.facts('unsure.js', 2, 2);
  assert.equal(f.calledBy.length, 0); assert.equal(f.maybeTotal, 1); assert.equal(f.maybe[0].line, 8);
});
test('setup files: words and warnings', async () => {
  const t = async (file, n) => { const f = await e.facts(file, n, n); return [f.plain, f.pitfalls.map((p) => p.line).sort((a, b) => a - b)]; };
  assert.match((await t('setup/Dockerfile', 1))[0], /ready-made image `node`/); assert.ok((await t('setup/Dockerfile', 2))[1].includes(2));
  assert.match((await t('setup/Makefile', 1))[0], /needs `build` first/);
  assert.match((await t('setup/m.tf', 1))[0], /aws_security_group/);
  assert.deepEqual((await t('setup/a.php', 2))[1], [3, 4, 5]); assert.deepEqual((await t('setup/c.sh', 1))[1], [2, 3]);
});
test('review shows removed functions that are still called, and works before the first commit', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'loupe-gone-')), put = (f, s) => fs.writeFileSync(path.join(dir, f), s);
  const git = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd: dir });
  put('a.js', 'export function a(x) {\n  return x;\n}\nexport function b(y) {\n  return y;\n}\n'); put('c.js', 'import { a } from "./a.js";\nexport function c() {\n  return a(1);\n}\n');
  git('init', '-qb', 'main'); git('add', '.');
  assert.equal((await (await new Engine(dir).open()).review()).items.length, 3);
  git('commit', '-qm', 'x'); put('a.js', 'export function b(y) {\n  return y;\n}\n');
  const r = await (await new Engine(dir).open()).review();
  assert.equal(r.items[0].name, 'a (removed)'); assert.equal(r.items[0].level, 'high'); assert.deepEqual([r.items[0].file, r.items[0].start], ['c.js', 3]);
});
test('Ruby: names ending in ?, every elsif, raise', async () => {
  assert.deepEqual((await on('lock.rb', 'def locked?')).calledBy.map((c) => c.line), [5]);
  has(await on('lock.rb', 'def message'), /last\?.* -yes-> :last/, /last\?.* -no-> raise ArgumentError/);
});
test('Kotlin: ?: continue, a return inside synchronized, a local named like the function', async () => {
  has(await on('moshi.kt', 'fun find'), /m\.make\(\) gave something\? -no-> for/, /cacheKey > 1\?? -yes-> return 5/);
  assert.deepEqual((await on('moshi.kt', 'fun cacheKey')).calledBy.map((c) => c.line), [3]);
});
test('Lua self:x(), Rust macros and let-else, C# partial classes and extensions, PHP $this()', async () => {
  const by = async (f, t) => (await on(f, t)).calledBy.map((c) => [c.name, c.line]);
  assert.deepEqual(await by('picker.lua', 'Picker:refresh'), [['Picker.go', 3]]);
  assert.deepEqual((await on('read.rs', 'fn peek_or_eof')).calledBy.map((c) => [c.line, c.how ?? null]), [[4, null]]);
  has(await on('read.rs', 'fn go'), /fits Some\(x\)\? -no-> return false/);
  assert.deepEqual(await by('PartB.cs', 'int Info'), [['Sql.Go', 1]]); assert.deepEqual((await e.facts('PartA.cs', 3, 3)).calls.map((c) => c.name), ['Ext.Run']);
  assert.deepEqual((await on('Kind.java', 'Kind same')).calls, []);
  assert.deepEqual(await by('retry.php', '__invoke'), [['Retry.again', 4]]); has(await on('retry.php', '__invoke'), /-yes-> throw new E/);
});
test('Swift labels and Pascal types choose between functions of one name', async () => {
  assert.deepEqual((await on('labels.swift', 'func download')).calledBy.map((c) => c.line), [3]);
  assert.equal((await e.facts('c.pas', 19, 19)).calledBy.length, 2); assert.equal((await e.facts('c.pas', 32, 32)).calledBy.length, 0);
  has(await e.facts('c.pas', 19, 19), /-#13-> Result := 'r'/, /J\? -no-> for i/);
});
test('PL/SQL: a heading over several lines, and exit', async () => { const f = await e.facts('u.pkb', 2, 2); assert.equal(f.symbol.end, 16); has(f, /l > 3\? -yes-> return l/); });
test('C: a macro that loops', async () => has(await on('each.c', 'int f('), /jv_array_foreach.* -each time-> x\?/, /y\? -yes-> built with H\?/));
test('Elixir: a call inside the head of a for', async () => assert.ok(e.ws.files.get('y.ex').calls.some((c) => c.name === 'entry_pid')));
test('a long line full of backslashes does not hang', async () => assert.ok(e.ws.files.has('slow.neon')));
test('a file git ignores is still explained when someone opens it', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'loupe-ign-'));
  execFileSync('git', ['init', '-q'], { cwd: dir }); fs.mkdirSync(path.join(dir, 'old')); fs.writeFileSync(path.join(dir, '.gitignore'), 'old/\n');
  fs.writeFileSync(path.join(dir, 'old/a.html'), '<script>\nfunction words(n) {\n  return n;\n}\n</script>\n');
  const w = await new Engine(dir).open(); assert.equal(w.ws.files.has('old/a.html'), false);
  assert.equal((await w.facts('old/a.html', 2, 2)).symbol.name, 'words');
});
test('building an object reaches its constructor, also when the class has private fields', async () => {
  const by = async (f, t) => (await on(f, t)).calledBy.map((c) => c.name);
  assert.deepEqual(await by('Shop.java', 'Shop(int size)'), ['Street.open']); assert.deepEqual(await by('boot.php', '__construct'), ['Boot.make']);
  assert.deepEqual(await by('stop.swift', 'init(length'), ['Rope.cut']); assert.deepEqual(await by('mix.rb', 'def initialize'), ['Person.make']);
  assert.deepEqual(await by('Shop.java', 'int size()'), ['Street.count']);
});
test('calls that never come back end the path', async () => {
  has(await on('stop.swift', 'func cut'), /-(yes|no)-> fatalError/); has(await on('macro.c', 'twice(int a)'), /a < 0\? -yes-> exit\(1\)/);
});
test('Ruby: modules, send, rescue without begin, templates', async () => {
  assert.deepEqual((await on('mix.rb', 'def shout')).calledBy.map((c) => c.line), [15]);
  const w = await on('mix.rb', 'def wave'); assert.deepEqual(w.calledBy.map((c) => c.line), [16, 21]); assert.deepEqual(w.maybe.map((c) => [c.file, c.line]), [['view.html.erb', 1], ['view.html.erb', 3]]);
  has(await on('mix.rb', 'def greet'), /try -if it fails-> rescue ArgumentError/, /-no-> try/);
});
test('Kotlin: a block that builds something is drawn, inputs with a default value', async () => {
  const f = await on('build.kt', 'fun slug'); has(f, /c in skip\? -yes-> for/); assert.deepEqual(f.symbol.params.map((p) => p.name), ['text', 'gap', 'skip']);
});
test('C: announcements are not calls, macros are read', async () => {
  const f = await on('macro.c', 'twice(int a)'); assert.deepEqual([...new Set(f.calledBy.map((c) => c.name))], ['four', 'TWICE_SAFE']); assert.deepEqual(f.calls, []);
});
test('Python: try else, a property read on something unknown', async () => {
  has(await on('tried.py', 'def load'), /y = int\(x\) --> y \+= 1/); assert.deepEqual((await on('tried.py', 'def reason_text')).maybe.map((c) => c.line), [16]);
});
test('C#: Get and Get<T> are kept apart', async () => {
  assert.deepEqual((await on('Pipe.cs', 'public T Get')).calledBy.map((c) => c.name), ['Pipe.UseT']); assert.deepEqual((await on('Pipe.cs', 'public int Get')).calledBy.map((c) => c.name), ['Pipe.Use']);
});
test('super(...), a function that calls itself, Swift try await, C# #if in a class head', async () => {
  assert.deepEqual((await e.facts('base.ts', 2, 2)).calledBy.map((c) => c.name), ['Halt.constructor']); assert.deepEqual((await e.facts('base.ts', 7, 7)).calledBy.map((c) => c.name), ['stop']);
  assert.equal((await e.facts('base.ts', 12, 12)).selfCall, 12);
  assert.deepEqual((await on('wait.swift', 'func load')).calledBy.map((c) => c.line), [4]);
  assert.match((await on('Part.cs', 'int Skip')).symbol.id, /Feed\.Skip/); assert.match((await on('Part.cs', 'int Skip')).plain, /^Skips a Feed<T> item/);
});

test('flowchart labels keep backslashes and backticks, and ask with one question mark', () => {
  const flow = { nodes: [{ id: 0, kind: 'start', text: 'f' }, { id: 1, kind: 'ask', text: '\\is_int(`x`)?' }], edges: [] };
  const m = flowToMermaid(flow);
  assert.ok(m.includes('#92;is_int') && !m.includes('&#'), m);
});
