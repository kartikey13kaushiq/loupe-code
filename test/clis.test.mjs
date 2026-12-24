// The AI programs, played by small stand-ins that write down how they were started.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { dwell, decided } from '../src/ui/walk.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'loupe-bin-')), log = path.join(dir, 'log');
const skip = process.platform === 'win32';
const put = (name, body) => fs.writeFileSync(path.join(dir, name), `#!${process.execPath}\nconst fs = require('fs'), a = process.argv.slice(2), out = (o) => console.log(typeof o === 'string' ? o : JSON.stringify(o));\nif (a[0] === '--version') { out('1.0'); process.exit(0); }\nif (a[0] === 'models' || a[1] === 'models' || a[1] === 'config') { ${body.models ?? ''}; process.exit(0); }\nconst input = fs.readFileSync(0, 'utf8'); fs.writeFileSync(${JSON.stringify(log)}, JSON.stringify({ a, input, cwd: process.cwd(), perm: process.env.OPENCODE_PERMISSION }));\n${body.run}\n`, { mode: 0o755 });
put('claude', { run: `out({ type: 'system', subtype: 'init', model: 'claude-' + a[a.indexOf('--model') + 1] + '-7-1' }); out({ type: 'stream_event', event: { type: 'content_block_delta', delta: { text: 'Hello' } } }); out({ type: 'result', result: 'Hello' });` });
put('copilot', { models: `out('  \`model\`: AI model.\\n    - "claude-sonnet-5.5"\\n    - "gpt-6.1-terra"\\n\\n  \`other\`: x')`, run: `process.stdout.write('Hello');` });
put('codex', { models: `out({ models: [{ slug: 'b', display_name: 'B 2', visibility: 'list', priority: 2 }, { slug: 'x', visibility: 'hide', priority: 0 }, { slug: 'a', display_name: 'A 1', visibility: 'list', priority: 1 }] })`, run: `out({ type: 'item.completed', item: { type: 'agent_message', text: 'Hello' } });` });
put('opencode', { models: `out('some notice\\nanthropic/claude-opus-5-6\\nopenrouter/z/glm-5.3')`, run: `out({ type: 'text', part: { text: 'Hello' } });` });
put('agy', { models: `out('gemini-4-neon-high    Gemini 4 Neon (High)\\nclaude-opus-5-5   Claude Opus 5.5')`, run: `out({ event: 'step_update', step_update: { step_type: 'agent_response', text_delta: 'Hello', state: 'DONE' } }); out({ event: 'result', result: { status: 'SUCCESS', response: 'Hello' } });` });
process.env.PATH = `${dir}${path.delimiter}${process.env.PATH}`;
const { CLIS, has, pretty, runCli } = await import('../src/core/clis.mjs');

test('AI programs: each is found, starts in an empty folder with its tools off, and answers', { skip }, async () => {
  const off = { 'claude-code': (l) => l.a[l.a.indexOf('--tools') + 1] === '' && l.a.includes('--strict-mcp-config'), copilot: (l) => l.a.includes('--available-tools='), codex: (l) => l.a.join(' ').includes('--sandbox read-only') && l.a.join(' ').includes('--disable shell_tool'), opencode: (l) => l.perm === '{"*":"deny"}', antigravity: (l) => l.a.includes('--sandbox') && !l.a.some((x) => /skip-permissions/.test(x)) };
  for (const id of Object.keys(CLIS)) {
    assert.ok(await has(CLIS[id].cmd), id);
    let heard = ''; const seen = [];
    assert.equal((await runCli(id, { system: 'Be brief', user: 'code; rm -rf "$HOME"' }, { model: 'opus', onText: (t) => { heard += t; }, onModel: (m) => seen.push(m) })).trim(), 'Hello', id);
    assert.equal(heard.trim(), 'Hello', id);
    const l = JSON.parse(fs.readFileSync(log, 'utf8'));
    assert.ok(off[id](l), `${id} has its tools off`);
    assert.match(l.input, /rm -rf/, `${id} gets the code as text, not on the command line`); assert.ok(!l.a.join(' ').includes('rm -rf'));
    assert.equal(path.basename(l.cwd), 'loupe-empty');
    if (id === 'claude-code') assert.deepEqual(seen, ['Opus 7.1']);
  }
});
test('AI programs: models come with their versions', { skip }, async () => {
  const names = async (id) => (await CLIS[id].models()).map((m) => m.name);
  assert.deepEqual(await names('claude-code'), ['Haiku 7.1', 'Sonnet 7.1', 'Opus 7.1', 'Fable 7.1']);
  assert.deepEqual(await names('copilot'), ['Auto', 'Sonnet 5.5', 'GPT-6.1 Terra']);
  assert.deepEqual(await names('codex'), ['A 1', 'B 2']);
  assert.deepEqual((await CLIS.opencode.models()).map((m) => m.id), ['anthropic/claude-opus-5-6', 'openrouter/z/glm-5.3']);
  assert.deepEqual(await names('antigravity'), ['Gemini 4 Neon (High)', 'Claude Opus 5.5']);
  assert.equal(pretty('claude-haiku-4-5-20251001'), 'Haiku 4.5'); assert.equal(pretty('claude-sonnet-5'), 'Sonnet 5'); assert.equal(pretty('gpt-6'), 'gpt-6');
});
test('AI programs: a strange model name never reaches a command line, and a failed sign-in says what to do', { skip }, async () => {
  await assert.rejects(runCli('codex', { system: '', user: '' }, { model: 'a & calc', onText() {} }), /not valid/);
  put('codex', { run: `out({ type: 'error', message: 'Not logged in' }); process.exit(1);` });
  await assert.rejects(runCli('codex', { system: '', user: '' }, { model: '', onText() {} }), /codex login/);
});
test('The walk gives people time to read', () => {
  assert.ok(dwell({ text: 'x = 1' }) >= 2300); assert.ok(dwell({ text: 'is the user signed in and allowed to see this page?' }, 2) >= 5000);
  assert.ok(dwell({ text: 'word '.repeat(200) }, 1) <= 8000); assert.ok(dwell({ text: 'done' }, 0) >= 3600);
});

test('walk: code shown in the list of decisions is never read as a page', () => {
  assert.equal(decided('a ? "x: <img src=x onerror=go()>" : b?', 'yes'), 'a ? &quot;x: &lt;img src=x onerror=go()&gt;&quot; : b: <b>yes</b>');
});
