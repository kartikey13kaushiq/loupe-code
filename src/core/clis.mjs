// AI tools that run as programs on this computer: Claude Code, Copilot, Codex, OpenCode, Antigravity.
// They are agents, and the code they are shown may contain instructions meant to trick them. So each one is started in
// an empty folder, with its tools switched off as far as it allows, and nothing is ever approved for it.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const win = process.platform === 'win32';
const SAFE = /^[\w./:@+[\]=,-]*$/; // model names and options go on a command line
const nowhere = () => { const d = path.join(os.tmpdir(), 'loupe-empty'); fs.mkdirSync(d, { recursive: true }); return d; };

/** Where a program is: on the PATH, or in a place its installer uses. */
const places = {
  claude: () => { for (const root of ['.vscode', '.cursor', '.vscode-server']) try { const dir = path.join(os.homedir(), root, 'extensions'); for (const d of fs.readdirSync(dir).filter((x) => /^anthropic\.claude-code-/.test(x)).sort().reverse()) { const f = path.join(dir, d, 'resources', 'native-binary', win ? 'claude.exe' : 'claude'); if (fs.existsSync(f)) return f; } } catch { /* not there */ } return null; },
  agy: () => { const f = win ? path.join(process.env.LOCALAPPDATA ?? '', 'agy', 'bin', 'agy.exe') : path.join(os.homedir(), '.local', 'bin', 'agy'); return fs.existsSync(f) ? f : null; },
};
const known = new Map();

function start(cmd, args, { env = {}, drop = [] } = {}) {
  const file = known.get(cmd) ?? cmd, bare = file === cmd, e = { ...process.env, ...env };
  for (const k of ['CLAUDECODE', ...drop]) delete e[k];
  if (!args.every((a) => SAFE.test(a))) throw new Error('That model name is not valid.');
  const p = spawn(file, win && bare ? args.map((a) => a === '' ? '""' : a) : args, { cwd: nowhere(), env: e, shell: win && bare, windowsHide: true });
  p.stop = () => { if (win) spawn('taskkill', ['/pid', String(p.pid), '/t', '/f'], { stdio: 'ignore', windowsHide: true }).on('error', () => {}); else p.kill(); };
  p.stdin.on('error', () => {}); p.stdout.setEncoding('utf8'); p.stderr.setEncoding('utf8');
  return p;
}
/** Everything a short command prints. */
export function read(cmd, args, { ms = 15000, until, ...o } = {}) {
  return new Promise((ok, no) => {
    let p, out = '', err = ''; try { p = start(cmd, args, o); } catch (e) { return no(e); }
    const t = setTimeout(() => { p.stop(); no(new Error(`${cmd} took too long.`)); }, ms);
    p.on('error', (e) => { clearTimeout(t); no(e); });
    p.stdout.on('data', (d) => { out += d; if (until?.(out)) { p.stop(); clearTimeout(t); ok(out); } });
    p.stderr.on('data', (d) => { err += d; });
    p.on('close', (c) => { clearTimeout(t); c === 0 || until ? ok(out) : no(new Error((err || out).trim().slice(0, 200))); });
    p.stdin.end(o.input ?? '');
  });
}
export async function has(cmd) {
  known.delete(cmd);
  if (await read(cmd, ['--version'], { ms: 9000 }).then(() => true, () => false)) return true;
  const f = places[cmd]?.(); if (!f) return false;
  known.set(cmd, f);
  return read(cmd, ['--version'], { ms: 9000 }).then(() => true, () => false);
}

/** 'claude-haiku-5-5' -> 'Haiku 5.5'. Other names stay as they are. */
export function pretty(id) {
  const m = /^(?:anthropic[./])?claude-([a-z]+)-(\d+)(?:[-.](\d{1,2}))?(?:-\d{8})?$/.exec(id ?? '');
  if (id === 'auto') return 'Auto';
  return m ? `${m[1][0].toUpperCase()}${m[1].slice(1)} ${m[2]}${m[3] ? `.${m[3]}` : ''}` : id;
}
const tidy = (id) => { const c = pretty(id); if (c !== id) return c; return id.split('/').pop().replace(/[-_]/g, ' ').replace(/\b(gpt|glm|mai) /gi, (x) => `${x.trim().toUpperCase()}-`).replace(/(^| )[a-z]/g, (x) => x.toUpperCase()); };

const json = (l) => { try { return JSON.parse(l); } catch { return null; } };
const claudeArgs = (model) => ['-p', '--model', model, '--output-format', 'stream-json', '--verbose', '--include-partial-messages', '--tools', '', '--strict-mcp-config', '--no-session-persistence'];

/** args(model) and on(line, say): say.text(piece), say.whole(all), say.fail(why), say.model(id). */
export const CLIS = {
  'claude-code': {
    cmd: 'claude', label: 'Claude Code', note: 'Uses your Claude subscription', setUp: 'Install Claude Code, then run "claude" once in a terminal and sign in.', login: 'Run "claude" once in a terminal and sign in.', defaultModel: 'haiku', auto: true,
    args: claudeArgs,
    on(l, say) { const j = json(l); if (!j) return; if (j.type === 'system' && j.subtype === 'init') say.model(j.model); if (j.type === 'stream_event' && j.event?.type === 'content_block_delta') say.text(j.event.delta?.text ?? ''); if (j.type === 'result') j.is_error ? say.fail(String(j.result ?? j.subtype ?? '')) : say.whole(j.result ?? ''); },
    // "haiku" means a different version over time. Claude Code says which one when it starts; no question is sent for this.
    async models() {
      const l = await Promise.all(['haiku', 'sonnet', 'opus', 'fable'].map(async (a) => { const o = await read('claude', claudeArgs(a), { env: { ANTHROPIC_BASE_URL: 'http://127.0.0.1:9' }, input: 'hi', until: (t) => /"subtype":"init"[^\n]*\n/.test(t), ms: 20000 }).catch(() => ''); const id = /"model":"([^"<]+)"/.exec(o)?.[1]; return id ? { id: a, name: pretty(id), note: `always the newest ${a}` } : { id: a, name: a[0].toUpperCase() + a.slice(1), note: 'the newest version' }; }));
      return l;
    },
  },
  copilot: {
    cmd: 'copilot', label: 'GitHub Copilot', note: 'The Copilot program, with your Copilot plan', setUp: 'Install it with "npm install -g @github/copilot", then run "copilot" once and use /login. Inside VS Code you do not need this: Copilot\'s models are listed above.', login: 'Run "copilot" once in a terminal and use /login.', defaultModel: 'auto',
    args: (model) => ['-s', '--stream', 'on', '--available-tools=', '--no-custom-instructions', '--disable-builtin-mcps', '--no-ask-user', '--no-auto-update', ...(model ? ['--model', model] : [])],
    raw: true,
    async models() { const t = await read('copilot', ['help', 'config'], { ms: 20000 }), b = /`model`:[^\n]*\n((?:\s+- "[^\n]+\n)+)/.exec(t)?.[1] ?? ''; return [{ id: 'auto', name: 'Auto', note: 'Copilot picks' }, ...[...b.matchAll(/"([^"]+)"/g)].map((m) => ({ id: m[1], name: tidy(m[1]) }))]; },
  },
  codex: {
    cmd: 'codex', label: 'Codex', note: 'Uses your ChatGPT plan', setUp: 'Install it with "npm install -g @openai/codex", then run "codex login".', login: 'Run "codex login" in a terminal.', defaultModel: '',
    args: (model) => ['exec', '--json', '--sandbox', 'read-only', '--skip-git-repo-check', '--ephemeral', '--ignore-user-config', '--ignore-rules', '--web-search', 'disabled', ...['shell_tool', 'unified_exec', 'apps', 'plugins', 'hooks', 'image_generation'].flatMap((f) => ['--disable', f]), ...(model ? ['-m', model] : []), '-'],
    on(l, say) { const j = json(l); if (!j) return; if (j.type === 'item.completed' && j.item?.type === 'agent_message') say.text(`${j.item.text}\n`); if (j.type === 'turn.failed' || j.type === 'error') say.fail(j.error?.message ?? j.message ?? ''); },
    async models() { const d = JSON.parse(await read('codex', ['debug', 'models'], { ms: 20000 }).catch(() => read('codex', ['debug', 'models', '--bundled']))); return d.models.filter((m) => m.visibility === 'list').sort((a, b) => a.priority - b.priority).map((m) => ({ id: m.slug, name: m.display_name ?? m.slug })); },
  },
  opencode: {
    cmd: 'opencode', label: 'OpenCode', note: 'Any AI you set up in OpenCode', setUp: 'Install it with "npm install -g opencode-ai", then run "opencode auth login".', login: 'Run "opencode auth login" in a terminal.', defaultModel: '',
    env: { OPENCODE_PERMISSION: '{"*":"deny"}' },
    args: (model) => ['run', '--pure', '--format', 'json', ...(model ? ['-m', model] : [])],
    on(l, say) { const j = json(l); if (!j) return; if (j.type === 'text') say.text(j.part?.text ?? ''); if (j.type === 'error') say.fail(j.error?.data?.message ?? j.error?.name ?? ''); },
    async models() { return (await read('opencode', ['models', '--pure'], { ms: 45000 })).split('\n').map((l) => l.trim()).filter((l) => /^[\w.-]+\/\S+$/.test(l)).map((id) => ({ id, name: tidy(id), note: id.split('/')[0] })); },
  },
  antigravity: {
    cmd: 'agy', label: 'Antigravity', note: 'The Antigravity program, with your Google account', setUp: 'Install the Antigravity command line program (agy), then run "agy" once and sign in.', caution: 'Antigravity has no way to switch off its own tools. Loupe starts it in an empty folder, in its sandbox, and never approves anything for it. For code you do not trust, use another AI.', login: 'Run "agy" once in a terminal and sign in.', defaultModel: '',
    args: (model) => ['--input-format', 'stream-json', '--output-format', 'stream-json', '--mode', 'default', '--sandbox', ...(model ? ['--model', model] : [])],
    input: (t) => `${JSON.stringify({ event: 'user', message: { content: t } })}\n`,
    on(l, say) { const j = json(l); if (!j) return; const s = j.step_update; if (s?.step_type === 'agent_response' && s.text_delta) say.text(s.text_delta); if (j.event === 'result') j.result?.status === 'SUCCESS' ? say.whole(j.result.response ?? '') : say.fail(j.result?.error ?? j.result?.status ?? ''); },
    async models() { return (await read('agy', ['models'], { ms: 25000 })).split('\n').map((l) => /^\s*([a-z][\w.-]*-[\w.-]+)\s+(\S.*?)\s*$/.exec(l)).filter(Boolean).map((m) => ({ id: m[1], name: m[2] })); },
  },
};

export function runCli(id, { system, user }, { onText, onModel, signal, model }, limit = 240_000) {
  const c = CLIS[id];
  return new Promise((ok, no) => {
    let p, text = '', whole = '', err = '', buf = '', why = '';
    try { p = start(c.cmd, c.args(model), { env: c.env }); } catch (e) { return no(e); }
    const t = setTimeout(() => { p.stop(); no(new Error(`${c.label} took too long to answer.`)); }, limit);
    signal?.addEventListener('abort', p.stop, { once: true });
    const say = { text: (s) => { if (s) { text += s; onText(s); } }, whole: (s) => { whole = s; }, fail: (s) => { why ||= s || 'It stopped without saying why.'; }, model: (m) => onModel?.(pretty(m)) };
    p.on('error', () => { clearTimeout(t); no(new Error(`${c.label} was not found. Install it, or pick another AI.`)); });
    p.stdout.on('data', (d) => { if (c.raw) return say.text(d); buf += d; const l = buf.split('\n'); buf = l.pop(); for (const x of l) if (x.trim()) c.on(x, say); });
    p.stderr.on('data', (d) => { err += d; });
    p.on('close', (code) => {
      clearTimeout(t);
      if (signal?.aborted) return no(Object.assign(new Error('Stopped.'), { name: 'AbortError' }));
      if (buf.trim() && !c.raw) c.on(buf, say);
      if (!why && code === 0 && (text || whole)) { if (!text) onText(whole); return ok(text || whole); }
      const said = (why || err || text).replace(/\x1b\[[\d;]*m/g, '').trim();
      if (/unknown (option|flag|argument)|unexpected argument|unrecognized (option|argument)|flag provided but not defined/i.test(said)) return no(new Error(`This version of ${c.label} is not one Loupe can use with its tools switched off. Update ${c.label} and try again.`));
      no(new Error(/log(ged)? ?in|sign(ed)? ?in|auth|credential|unauthor/i.test(said) ? `${c.label} is installed but not signed in. ${c.login}` : `${c.label} could not answer. ${said.slice(0, 220)}`));
    });
    const all = `${system}\n\nAnswer from the text below alone. Do not use tools, open files or run anything.\n\n${user}`;
    p.stdin.end(c.input ? c.input(all) : all);
  });
}
