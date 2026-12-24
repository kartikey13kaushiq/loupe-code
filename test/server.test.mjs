import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import http from 'node:http';
import { execFileSync, spawn } from 'node:child_process';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

// These run the built files, the same ones that ship.
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'loupe-home-'));
const here = import.meta.dirname, root = path.join(here, 'sample'), bin = path.join(here, '../dist/loupe.cjs');
const cleanEnv = { PATH: '/nowhere', HOME: home, LOUPE_HOME: home };
const kids = [];
test.after(() => kids.forEach((k) => k.kill()));

async function app(env = {}) {
  const p = spawn(process.execPath, [bin, root, '--no-open'], { env: { ...cleanEnv, ...env } });
  kids.push(p);
  const url = await new Promise((ok) => { let s = ''; p.stdout.on('data', (d) => { s += d; const m = /http:\S+/.exec(s); if (m) ok(m[0]); }); });
  const [base, key] = url.split('/#k=');
  const call = (n, body, h = {}) => fetch(`${base}/api/${n}`, { method: 'POST', headers: { 'x-loupe-key': key, ...h }, body: JSON.stringify(body ?? {}) });
  return { base, key, call };
}
const events = async (r) => (await r.text()).trim().split('\n').map((l) => JSON.parse(l));

test('the app refuses strangers', async () => {
  const { base, call } = await app();
  assert.equal((await call('state', {}, { 'x-loupe-key': 'wrong' })).status, 403);
  assert.equal((await fetch(`${base}/api/state`)).status, 403);
  const { port } = new URL(base);
  const status = await new Promise((ok, no) => http.get({ host: '127.0.0.1', port, path: '/', agent: false, headers: { host: 'evil.example' } }, (r) => { r.resume(); r.on('end', () => ok(r.statusCode)); }).on('error', no));
  assert.equal(status, 403);
  for (const p of ['/../loupe.cjs', '/%2e%2e/loupe.cjs', '/..%2floupe.cjs', '/..%5cloupe.cjs']) assert.equal((await fetch(base + p)).status, 404, p);
  assert.equal((await call('file', { file: '../engine.test.mjs' })).status, 400);
  assert.equal((await call('constructor')).status, 404);
});

test('works with no AI at all', async () => {
  const { call } = await app();
  const f = await (await call('facts', { file: 'shop/pricing.py', start: 10 })).json();
  assert.equal(f.symbol.name, 'total');
  assert.ok((await events(await call('explain', { file: 'shop/pricing.py', start: 10, end: 10, mode: 'simple' }))).some((e) => e.noAi));
  const p = await (await call('paste', { text: 'public class A { int f(int a) { return 1 / a; } }' })).json();
  assert.equal(p.file, 'pasted-code.java');
  assert.ok((await (await call('facts', { file: p.file, start: 1 })).json()).symbol);
});

/* One pretend service for each kind of AI, speaking its real wire format. */
test('talks to each AI in its own language', async () => {
  const seen = [];
  const fake = http.createServer((q, r) => {
    let b = ''; q.on('data', (d) => { b += d; }); q.on('end', () => {
      seen.push({ url: q.url, auth: q.headers.authorization, body: b && JSON.parse(b) });
      if (q.url === '/api/tags') return r.end(JSON.stringify({ models: [{ name: 'nomic-embed-text' }, { name: 'llama3' }, { name: 'qwen2.5-coder:7b' }] }));
      if (q.url === '/api/chat') { r.write('{"message":{"content":"## In sh"}}\n{"mess'); setTimeout(() => r.end('age":{"content":"ort\\nIt works é."}}\n{"done":true}\n'), 30); return; }
      if (JSON.parse(b).model === 'broke') { r.statusCode = 429; return r.end('{"error":{"message":"slow down"}}'); }
      r.end('data: {"choices":[{"delta":{"content":"## In short\\n"}}]}\n\ndata: {"choices":[{"delta":{"content":"Fine."}}]}\n\ndata: [DONE]\n\n');
    });
  });
  await new Promise((ok) => fake.listen(0, '127.0.0.1', ok));
  const url = `http://127.0.0.1:${fake.address().port}`;
  fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({ ollamaUrl: url, provider: 'ollama' }));
  const { call } = await app();
  const ask = async (start) => events(await call('explain', { file: 'shop/pricing.py', start, end: start, mode: 'simple' }));
  let ev = await ask(7);
  assert.equal(ev.filter((e) => e.t).map((e) => e.t).join(''), '## In short\nIt works é.', JSON.stringify(ev));
  assert.equal(seen.find((s) => s.url === '/api/chat').body.model, 'qwen2.5-coder:7b');
  const s = await (await call('saveAi', { provider: 'openai', url: `${url}/v1`, model: 'm1', apiKey: 'k1' })).json();
  assert.equal(s.current.id, 'openai'); assert.ok(!JSON.stringify(s).includes('k1'), 'the key must not come back');
  ev = await ask(7);
  assert.match(ev.map((e) => e.t ?? '').join(''), /Fine/); assert.equal(seen.at(-1).auth, 'Bearer k1'); assert.equal(seen.at(-1).url, '/v1/chat/completions');
  await call('saveAi', { provider: 'openai', model: 'broke' });
  assert.match((await ask(7)).at(-1).error, /usage limit/);
  fake.close();
  assert.match((await ask(14)).at(-1).error, /Could not reach/);
});

test('uses the Claude Code command, code goes in through stdin', { skip: process.platform === 'win32' }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'loupe-bin-'));
  const log = path.join(dir, 'log');
  const mk = (body) => fs.writeFileSync(path.join(dir, 'claude'), `#!${process.execPath}\nconst a=process.argv.slice(2);if(a[0]==='--version')process.exit(0);let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{require('fs').appendFileSync(${JSON.stringify(log)},JSON.stringify({a,s})+'\\n');${body}});`, { mode: 0o755 });
  const ok = `console.log(JSON.stringify({type:'stream_event',event:{type:'content_block_delta',delta:{type:'text_delta',text:'## In short\\nHello.'}}}));console.log(JSON.stringify({type:'result',is_error:false,result:'## In short\\nHello.'}))`;
  mk(ok);
  fs.writeFileSync(path.join(home, 'config.json'), '{}');
  const { call } = await app({ PATH: dir });
  const ask = async (start) => events(await call('explain', { file: 'shop/pricing.py', start, end: start, mode: 'simple' }));
  let ev = await ask(8);
  assert.equal(ev[0].ai, 'Claude Code (haiku)'); assert.equal(ev.filter((e) => e.t).map((e) => e.t).join(''), '## In short\nHello.', JSON.stringify(ev)); assert.ok(ev.at(-1).done);
  const l = JSON.parse(fs.readFileSync(log, 'utf8').trim());
  assert.ok(l.a.includes('haiku') && !l.a.join(' ').includes('len(prices)') && l.s.includes('len(prices)'));
  mk(`if(a.includes('--tools')){console.error("error: unknown option '--strict-mcp-config'");process.exit(1)}`);
  assert.match((await ask(12)).at(-1).error, /Update Claude Code/); // never run with its tools on
  mk(`console.log(JSON.stringify({type:'result',is_error:true,result:'Invalid API key · Please run /login'}));process.exit(1)`);
  assert.match((await ask(15)).at(-1).error, /not signed in/);
});

test('MCP: tools answer with facts and a format, and errors are readable', async () => {
  const c = new Client({ name: 't', version: '1' });
  await c.connect(new StdioClientTransport({ command: process.execPath, args: [bin, 'mcp', root], env: cleanEnv }));
  const call = async (name, args) => { const r = await c.callTool({ name, arguments: args }); return { t: r.content[0].text, bad: r.isError }; };
  assert.deepEqual((await c.listTools()).tools.map((t) => t.name).sort(), ['call_chain', 'codebase_overview', 'explain_code', 'explain_snippet', 'explore_folder', 'review_changes', 'test_gaps', 'who_uses']);
  assert.match((await c.callTool({ name: 'explore_folder', arguments: { path: '' } })).content[0].text, /Inside:[^]*What is inside/);
  assert.equal((await c.listPrompts()).prompts.length, 4);
  try {
  let r = await call('explain_code', { file: 'shop/pricing.py', symbol: 'total', mode: 'all' });
  for (const s of ['checkout (shop/pricing.py', '```mermaid', 'shared between calls', 'test_total_discount', '## Imagine this']) assert.ok(r.t.includes(s), s);
  r = await call('explain_code', { file: path.join(root, 'shop/pricing.py'), start_line: 6 }); assert.ok(!r.bad && r.t.includes('average'), r.t.slice(0, 200));
  r = await call('explain_code', { file: 'shop/pricing.py', symbol: 'zzz' }); assert.ok(r.bad && /average, total/.test(r.t));
  r = await call('explain_code', { file: '../../package.json' }); assert.ok(r.bad && /outside/.test(r.t));
  r = await call('explain_snippet', { code: 'def f(a):\n    return a[0]\n' }); assert.match(r.t, /f, L1-2|The code to explain: L1-2/);
  r = await call('who_uses', { name: 'OrderServiceImpl.place' }); assert.match(r.t, /OrderController.create/);
  r = await call('call_chain', { name: 'OrderServiceImpl.place' }); assert.match(r.t, /<- OrderController\.create/);
  r = await call('who_uses', { name: 'Store.flush', workspace: path.join(import.meta.dirname, 'shapes') }); assert.match(r.t, /no certain caller/); assert.match(r.t, /Cannot tell: 1 more place calls .*unsure\.js:8/);
  r = await call('test_gaps', { file: 'shop/pricing.py' }); assert.match(r.t, /average .*NO TESTS FOUND/); assert.match(r.t, /total .*50/);
  r = await call('codebase_overview', {}); assert.match(r.t, /Corner Shop/);
  } finally { await c.close(); } // or a failed check would leave the run hanging
});

test('command line', () => {
  const run = (...a) => execFileSync(process.execPath, [bin, ...a], { cwd: root, env: { ...cleanEnv, LOUPE_HOME: fs.mkdtempSync(path.join(os.tmpdir(), 'loupe-cli-')) }, encoding: 'utf8' });
  assert.match(run('explain', 'shop/pricing.py:10'), /in total[^]*checkout[^]*shared between calls/);
  assert.match(run('explain', 'shop/pricing.py:10-20', '--mode', 'diagram', '--no-ai'), /flowchart TD/);
  assert.match(run('--help'), /loupe review/);
});
test('settings page: add an AI, pick its model, use it; keys stay inside and go to one address only', async () => {
  const { call } = await app(), page = async (op, body) => { const r = await call('aiPage', { op, body }); return [r.status, await r.json()]; }, saved = () => JSON.parse(fs.readFileSync(path.join(home, 'config.json'), 'utf8'));
  let [, v] = await page('save', { add: true, label: 'Mine', url: 'http://127.0.0.1:9/v1/', key: 'secret-1' });
  const id = v.list.find((x) => x.label === 'Mine').id;
  assert.equal(JSON.stringify(v).includes('secret-1'), false); assert.equal(v.list.find((x) => x.id === id).hasKey, true); assert.equal(v.list.find((x) => x.id === id).available, false);
  [, v] = await page('save', { id, model: 'm9' }); assert.equal(v.list.find((x) => x.id === id).available, true);
  [, v] = await page('save', { use: id }); assert.equal(v.current.model, 'm9');
  assert.equal((await page('test', {}))[0] >= 400, true);
  [, v] = await page('save', { id, url: 'http://other.example/v1' }); assert.equal(v.list.find((x) => x.id === id).hasKey, false); assert.equal(JSON.stringify(saved()).includes('secret-1'), false);
  assert.match((await page('save', { add: true, url: 'file:///etc/passwd' }))[1].error, /http/); assert.match((await page('save', { use: 'nope' }))[1].error, /not in the list/);
  [, v] = await page('save', { id, remove: true }); assert.equal(v.choice, 'auto'); assert.equal(v.list.some((x) => x.id === id), false);
  [, v] = await page('save', { notes: 'I know Java' }); assert.equal(v.notes, 'I know Java'); await page('save', { notes: '' });
});
