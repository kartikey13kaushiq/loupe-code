import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Engine } from '../src/core/engine.mjs';
import { setWasmDir } from '../src/core/parser.mjs';
import { buildPrompt } from '../src/core/prompt.mjs';
import { createStops, stopOf } from '../src/ui/trail.js';

setWasmDir(path.join(import.meta.dirname, '..', 'dist', 'wasm'));
async function project(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'loupe-fw-'));
  for (const [f, t] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), t); }
  const e = await new Engine(dir).open();
  const by = async (name) => { const s = e.ws.find(name)[0]; assert.ok(s, `${name} is found`); return e.facts(s.file, s.start, s.end); };
  return { e, by, done: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

test('Spring: who really calls a function, with its address, what connects it and where to read more', async () => {
  const p = await project({
    'src/main/java/a/OrderController.java': `package a;
import org.springframework.web.bind.annotation.*;
@RestController
@RequestMapping("/orders")
public class OrderController {
  private final Store store;
  public OrderController(Store store) { this.store = store; }
  @GetMapping("/{id}")
  public String show(@PathVariable int id) { return load(id); }
  @GetMapping("/")
  public String all() { return ""; }
  private String load(int id) { return store.find(id); }
  private String dead(int id) { return "" + id; }
}
`,
    'src/main/java/a/Store.java': 'package a;\npublic class Store {\n  public String find(int id) { return "x" + id; }\n}\n',
    'src/main/java/a/App.java': 'package a;\npublic class App {\n  public static void main(String[] args) { System.out.println(args.length); }\n}\n',
  });
  const f = await p.by('OrderController.show'), c = f.framework.caller;
  assert.equal(c.by, 'Spring'); assert.equal(c.sure, true); assert.match(c.when, /GET request for \/orders\/\{id\}/); assert.match(c.doc.url, /^https:\/\/docs\.spring\.io\//); assert.equal(c.line, 8);
  assert.equal((await p.by('OrderController.all')).framework.caller.line, 10, 'not the same label on the function above');
  assert.ok(f.framework.words.some((w) => w.key === 'PathVariable' && w.text));
  assert.match(buildPrompt(p.e, f, 'simple').user, /Called from outside this codebase: Spring calls it when a GET request/);
  assert.equal((await p.by('OrderController.load')).framework?.caller ?? null, null, 'a private helper is called by our own code');
  assert.equal((await p.by('OrderController.dead')).framework?.caller ?? null, null, 'nothing is made up for code nobody calls');
  assert.equal((await p.by('App.main')).framework.caller.by, 'the operating system');
  p.done();
});

test('Python, Go and a settings file: routes, commands, hooks of the language, and a class named in XML', async () => {
  const p = await project({
    'web.py': 'from flask import Flask\napp = Flask(__name__)\n\n@app.route("/hi", methods=["POST"])\ndef hi():\n    return "x"\n\nclass Box:\n    def __len__(self):\n        return 3\n\n    def size(self):\n        return 3\n',
    'cli.py': 'import click\n\n@click.command()\ndef clean():\n    print("x")\n',
    'mine.py': 'def route(p):\n    return lambda f: f\n\n@route("/x")\ndef own():\n    return 1\n',
    'srv/h.go': 'package srv\n\nimport "net/http"\n\ntype H struct{}\n\nfunc (h H) ServeHTTP(w http.ResponseWriter, r *http.Request) {\n\tw.WriteHeader(200)\n}\n',
    'src/b/Exit.java': 'package b;\npublic class Exit {\n  public int run(String in) { return in.length(); }\n}\nclass Main { public static void main(String[] a) {} }\n',
    'conf/exits.xml': '<exits>\n  <exit class="b.Exit" method="run"/>\n</exits>\n',
  });
  let c = (await p.by('hi')).framework.caller; assert.equal(c.by, 'Flask'); assert.match(c.when, /POST request for \/hi/);
  assert.equal((await p.by('clean')).framework.caller.by, 'Click');
  assert.equal((await p.by('Box.__len__')).framework.caller.by, 'Python');
  assert.equal((await p.by('Box.size')).framework?.caller ?? null, null);
  assert.equal((await p.by('own')).framework?.caller ?? null, null, 'a label made in this codebase is not a framework');
  assert.match((await p.by('H.ServeHTTP')).framework.caller.by, /web server/);
  c = (await p.by('Exit.run')).framework.caller; assert.equal(c.sure, false); assert.equal(c.config.file, 'conf/exits.xml'); assert.equal(c.config.line, 2);
  p.done();
});

test('Quiet when it cannot know: labels that call nothing, two parents, private helpers of a configured class', async () => {
  const p = await project({
    'src/a/B.java': `package a;
import com.google.errorprone.annotations.CanIgnoreReturnValue;
import org.junit.Before;
class B extends Mine implements Cloneable {
  @CanIgnoreReturnValue
  B keep() { return this; }
  @Override
  int read() { return 1; }
  private int help() { return 2; }
  @Before
  public void ready() { }
  public static void main(String[] a) { }
}
class Mine { }
`,
    'conf/x.xml': '<x class="a.B"/>\n',
    'lib/test.rb': 'class TestController\n  def one\n    1\n  end\nend\n',
  });
  const by = async (n) => (await p.by(n)).framework?.caller ?? null;
  assert.ok(!/errorprone/.test(JSON.stringify(await by('B.keep')))); assert.ok(!/Cloneable/.test(JSON.stringify(await by('B.read'))));
  assert.equal(await by('B.help'), null); assert.match((await by('B.ready')).when, /a test of this class is about to start/);
  assert.equal(await by('TestController.one'), null, 'a class called Controller is not Rails by itself');
  p.done();
});

test('A method in an unnamed class belongs to that class, not to the one around it', async () => {
  const p = await project({ 'src/a/Main.java': `package a;
import android.app.Activity;
import android.webkit.WebView;
import android.webkit.WebViewClient;
public class Main extends Activity {
  @Override
  protected void onCreate(Bundle b) {
    web.setWebViewClient(new WebViewClient() {
      @Override
      public boolean first(WebView v) { return "}{".isEmpty(); }
      @Override
      public boolean shouldOverrideUrlLoading(WebView view, String url) {
        return handle(url);
      }
    });
    run(new Task() {
      @Override
      public void go() { }
    });
  }
  private boolean handle(String u) { return false; }
}
interface Task { void go(); }
` });
  const by = async (n) => (await p.by(n)).framework?.caller ?? null;
  const c = await by('shouldOverrideUrlLoading'); assert.match(c.when, /WebViewClient\.shouldOverrideUrlLoading/); assert.equal(c.line, 8); assert.doesNotMatch(c.how, /Activity/);
  assert.match((await by('onCreate')).because, /Activity/);
  assert.ok(!/Activity/.test(JSON.stringify(await by('go'))), 'a type of our own is not a framework');
  p.done();
});

test('Callers can be followed upwards: all of them, with the calling line, loops and the top', async () => {
  const many = Array.from({ length: 40 }, (_, i) => `def user${i}():\n    return leaf(${i})\n`).join('\n');
  const p = await project({
    'a.py': `def leaf(n):\n    return n\n\n${many}\ndef mid():\n    return user0()\n\ndef ping(n):\n    return pong(n)\n\ndef pong(n):\n    return ping(n)\n`,
    'test_a.py': 'from a import leaf\n\ndef test_leaf():\n    assert leaf(1) == 1\n',
  });
  const at = (n) => p.e.ws.find(n)[0], r = await p.e.callers('a.py', at('leaf').start);
  assert.equal(r.list.filter((c) => !c.isTest).length, 40, 'no cut at 25'); assert.equal(r.tests, 1); assert.equal(r.list.at(-1).isTest, true);
  const u = r.list.find((c) => c.name === 'user0'); assert.equal(u.at[0].code, 'return leaf(0)'); assert.equal(u.up, 1);
  assert.equal((await p.e.callers('a.py', at('user0').start)).list[0].name, 'mid');
  assert.equal((await p.e.callers('a.py', at('mid').start)).list.length, 0);
  assert.equal((await p.e.callers('a.py', at('ping').start)).list[0].up, 1);
  assert.deepEqual(await p.e.find('a.py', 1, 2, 'pong'), [at('pong').start, at('pong').end], 'found again after it moved');
  p.done();
});

test('Chat: the facts, the line and the talk so far go along, secrets do not, and made-up names are noticed', async () => {
  const p = await project({ 'a.py': 'def pay(x):\n    key = "sk-' + 'ant-api03-not-a-real-key-000000"\n    if x is None:\n        return 0\n    return x\n' });
  let sent; const provider = { stream: async (m, { onText }) => { sent = m; onText('Because `ghostHelperThing` needs it (L3).'); return 'Because `ghostHelperThing` needs it (L3).'; } };
  const r = await p.e.chat({ file: 'a.py', start: 1, end: 5, line: 3, talk: [{ me: true, text: 'Why?' }, { text: 'It guards.' }, { me: true, text: 'Against what?' }], provider });
  assert.match(sent.user, /pointing at L3/); assert.match(sent.user, /You: It guards\./); assert.ok(sent.user.trimEnd().endsWith('Against what?')); assert.doesNotMatch(sent.user, /sk-ant-api03/); assert.doesNotMatch(sent.user, /### Your task/);
  assert.ok(r.check.wrong.some((w) => /ghostHelperThing/.test(w.what)));
  await assert.rejects(p.e.chat({ file: 'a.py', start: 1, end: 5, talk: [], provider }), /question/);
  assert.ok((await p.e.starters({ file: 'a.py', start: 1, end: 5, line: 3 })).length > 1);
  p.done();
});

test('The path: back, forward, a new branch after going back, and a map without loops', () => {
  const s = createStops(), v = (k, how) => s.visit({ key: k, name: k, kind: 'code' }, how);
  v('a'); v('b', 'called by'); v('c', 'called by');
  assert.equal(s.move(-1).key, 'b'); assert.equal(s.move(-1).key, 'a'); assert.equal(s.move(-1), null); assert.equal(s.move(1).key, 'b');
  v('d', 'calls'); assert.equal(s.move(1), null); assert.equal(s.nodes.length, 4, 'c stays on the map');
  v('a', 'calls'); // round in a circle
  const m = s.rows(); assert.deepEqual(m.rows.map((r) => `${r.depth}${r.n.key}`), ['0a', '1b', '2c', '2d']); assert.equal(m.extra.length, 1);
  v('a', 'calls'); assert.equal(s.current.key, 'a'); assert.equal(s.path.length, 4, 'the same place twice is one stop');
  assert.equal(s.jump(m.rows[2].n.id).key, 'c'); assert.equal(s.move(-1).key, 'a');
  const t = createStops(JSON.parse(JSON.stringify(s.save()))); assert.equal(t.current.key, 'a');
  for (let i = 0; i < 300; i++) t.visit({ key: `n${i}`, name: 'n', kind: 'code' }, 'calls');
  assert.ok(t.nodes.length <= 80); assert.equal(t.current.key, 'n299'); assert.ok(t.path.every((id) => t.nodes.some((n) => n.id === id))); assert.equal(t.rows().rows.length, t.nodes.length);
  assert.equal(stopOf({ file: 'x/a.py', symbol: { name: 'f', container: 'C', start: 3, end: 9 }, scope: 'line', start: 4, end: 4 }).name, 'C.f');
});

test('Code colours come from the theme file: comments, includes, the most exact rule', async () => {
  const { codeColors, parseLoose } = await import('../src/vscode/theme.mjs');
  assert.deepEqual(parseLoose('{ // a\n "u": "http://x/*y*/,}", /* b */ "l": [1, 2,], }'), { u: 'http://x/*y*/,}', l: [1, 2] });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'loupe-th-'));
  fs.writeFileSync(path.join(dir, 'base.json'), '{"tokenColors":[{"scope":"comment, string","settings":{"foreground":"#111111"}},{"scope":["keyword"],"settings":{"foreground":"#222222"}},{"scope":"entity.name.function","settings":{"foreground":"#333333"}}]}');
  fs.writeFileSync(path.join(dir, 'dark.json'), '{ "include": "./base.json", "tokenColors": [ { "scope": "string", "settings": { "foreground": "#444444" } }, ] }');
  const ext = [{ extensionPath: dir, packageJSON: { contributes: { themes: [{ label: 'Mine', path: './dark.json' }] } } }];
  assert.deepEqual(codeColors(ext, 'Mine'), { k: '#222222', s: '#444444', c: '#111111', f: '#333333' });
  assert.equal(codeColors(ext, 'Other'), null);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('Tests that ask for a web address count as tests of the function behind it', async () => {
  const p = await project({
    'src/main/java/a/OwnerController.java': `package a;
import org.springframework.web.bind.annotation.*;
@Controller
class OwnerController {
    @GetMapping("/owners")
    String list() { return "x"; }
    @GetMapping("/owners/new")
    String fresh() { return "y"; }
    @GetMapping("/owners/{id}")
    String show(@PathVariable int id) { return "z"; }
    @PostMapping("/owners")
    String save() { return "w"; }
}
`,
    'src/test/java/a/OwnerControllerTests.java': `package a;
import org.junit.jupiter.api.Test;
class OwnerControllerTests {
    @Test
    void lists() throws Exception { mockMvc.perform(get("/owners?page=1")); }
    @Test
    void opensForm() throws Exception { mockMvc.perform(get("/owners/new")); }
    @Test
    void shows() throws Exception { mockMvc.perform(get("/owners/{ownerId}", 7)); mockMvc.perform(get("/owners/7")); }
}
`,
    'app.py': 'from fastapi import FastAPI\napp = FastAPI()\n\n@app.get("/items/{item_id}")\ndef read_item(item_id):\n    return item_id\n',
    'test_app.py': 'def test_read():\n    r = client.get("/items/5")\n    assert r.status_code == 200\n',
  });
  const names = async (n) => { const f = await p.by(n); assert.equal(f.testsTotal, f.tests.length); return f.tests.map((t) => `${t.name}: ${t.inputs.join(', ')}`); };
  assert.deepEqual(await names('list'), ['lists: GET /owners?page=1']);
  assert.deepEqual(await names('fresh'), ['opensForm: GET /owners/new']);
  assert.deepEqual(await names('show'), ['shows: GET /owners/{ownerId}, GET /owners/7']);
  assert.deepEqual(await names('save'), []);
  assert.deepEqual(await names('read_item'), ['test_read: GET /items/5']);
  p.done();
});
