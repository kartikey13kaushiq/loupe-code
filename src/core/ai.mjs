// The AI behind the words. Loupe works with whichever of these is available; none is required.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { homeDir } from './cache.mjs';

const configPath = () => path.join(homeDir(), 'config.json');
export function loadConfig() { try { return JSON.parse(fs.readFileSync(configPath(), 'utf8')); } catch { return {}; } }
export function saveConfig(patch) {
  const next = { ...loadConfig(), ...patch };
  for (const k of Object.keys(next)) if (next[k] === '' || next[k] == null) delete next[k];
  fs.mkdirSync(homeDir(), { recursive: true, mode: 0o700 });
  fs.writeFileSync(configPath(), JSON.stringify(next, null, 2), { mode: 0o600 });
  return next;
}

const key = (cfg, name, ...env) => cfg[name] || env.map((e) => process.env[e]).find(Boolean);
const TIMEOUT = 180_000;

async function* chunks(res) {
  const dec = new TextDecoder();
  let buf = '';
  for await (const part of res.body) {
    buf += dec.decode(part, { stream: true });
    const lines = buf.split('\n');
    buf = lines.pop();
    for (const l of lines) if (l.trim()) yield l.trim();
  }
  if (buf.trim()) yield buf.trim();
}

async function post(name, url, headers, body, signal) {
  let res;
  const all = AbortSignal.any([AbortSignal.timeout(TIMEOUT), ...(signal ? [signal] : [])]);
  try { res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body), signal: all }); } catch (e) {
    if (signal?.aborted) throw e;
    throw new Error(`Could not reach ${name}. ${e.name === 'TimeoutError' ? 'It took too long to answer.' : 'Check that it is running and that you are online.'}`);
  }
  if (!res.ok) {
    let msg = '';
    try { const t = await res.text(); try { const j = JSON.parse(t); msg = (Array.isArray(j) ? j[0] : j).error?.message ?? j.error ?? t; } catch { msg = t; } } catch { /* no body */ }
    const why = res.status === 401 || res.status === 403 ? 'The key was refused.' : res.status === 429 ? 'You have hit its usage limit. Wait a little, or pick another AI.' : res.status === 404 ? 'That model was not found.' : '';
    throw new Error(`${name} said no (${res.status}). ${why} ${String(msg).slice(0, 200)}`.trim());
  }
  return res;
}

async function sse(res, pick, onText) {
  let text = '';
  for await (const l of chunks(res)) {
    if (!l.startsWith('data:')) continue;
    const d = l.slice(5).trim();
    if (d === '[DONE]') break;
    let j; try { j = JSON.parse(d); } catch { continue; }
    if (j.error) throw new Error(`The AI stopped partway: ${j.error.message ?? 'unknown error'}`);
    const t = pick(j);
    if (t) { text += t; onText(t); }
  }
  return text;
}

const PROVIDERS = {
  'claude-code': {
    label: 'Claude Code', note: 'Uses your Claude subscription. No key needed.', defaultModel: 'haiku',
    available: () => new Promise((ok) => {
      const p = spawn('claude', ['--version'], { shell: process.platform === 'win32', stdio: 'ignore', windowsHide: true });
      const t = setTimeout(() => { p.kill(); ok(false); }, 8000);
      p.on('error', () => { clearTimeout(t); ok(false); });
      p.on('exit', (c) => { clearTimeout(t); ok(c === 0); });
    }),
    stream: ({ system, user }, { onText, signal, model }) => claudeCli(system, user, model, onText, signal),
  },
  ollama: {
    label: 'Ollama', note: 'Runs on this computer. Your code never leaves it.', defaultModel: '',
    available: async (cfg) => (await ollamaModels(cfg)).length > 0,
    models: (cfg) => ollamaModels(cfg),
    async stream({ system, user }, { onText, signal, model, cfg }) {
      const names = await ollamaModels(cfg);
      const use = model || names.find((n) => /coder/.test(n)) || names.find((n) => /qwen|llama|gemma|mistral|phi|deepseek|gpt-oss/.test(n)) || names[0];
      if (!use) throw new Error('Ollama has no models yet. Run "ollama pull qwen2.5-coder" first.');
      const res = await post('Ollama', `${ollamaUrl(cfg)}/api/chat`, {}, { model: use, stream: true, options: { num_ctx: 12288, temperature: 0.2 }, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] }, signal);
      let text = '';
      for await (const l of chunks(res)) { const j = JSON.parse(l); if (j.error) throw new Error(`Ollama: ${j.error}`); const t = j.message?.content; if (t) { text += t; onText(t); } }
      return text.replace(/^\s*<think>[^]*?<\/think>\s*/, '');
    },
  },
  anthropic: {
    label: 'Claude API', note: 'Needs an Anthropic API key. Billed per use.', defaultModel: 'claude-haiku-5-5', keyName: 'anthropicKey',
    available: async (cfg) => !!key(cfg, 'anthropicKey', 'ANTHROPIC_API_KEY'),
    async stream({ system, user }, { onText, signal, model, cfg }) {
      const res = await post('Claude', 'https://api.anthropic.com/v1/messages', { 'x-api-key': key(cfg, 'anthropicKey', 'ANTHROPIC_API_KEY'), 'anthropic-version': '2023-06-01' }, { model, max_tokens: 4096, stream: true, system, messages: [{ role: 'user', content: user }] }, signal);
      return sse(res, (j) => j.type === 'content_block_delta' ? j.delta?.text : '', onText);
    },
  },
  gemini: {
    label: 'Gemini', note: 'Needs a Google AI Studio key.', defaultModel: 'gemini-flash-latest', keyName: 'geminiKey',
    available: async (cfg) => !!key(cfg, 'geminiKey', 'GEMINI_API_KEY', 'GOOGLE_API_KEY'),
    async stream({ system, user }, { onText, signal, model, cfg }) {
      const res = await post('Gemini', `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`, { 'x-goog-api-key': key(cfg, 'geminiKey', 'GEMINI_API_KEY', 'GOOGLE_API_KEY') }, { systemInstruction: { parts: [{ text: system }] }, contents: [{ role: 'user', parts: [{ text: user }] }] }, signal);
      return sse(res, (j) => j.candidates?.[0]?.content?.parts?.filter((p) => !p.thought).map((p) => p.text ?? '').join(''), onText);
    },
  },
  openai: {
    label: 'OpenAI-compatible', note: 'OpenAI, OpenRouter, Groq, LM Studio and others. Set the address and model.', defaultModel: '', keyName: 'openaiKey', hasUrl: true,
    available: async (cfg) => !!(cfg.openaiUrl && cfg.models?.openai),
    async stream({ system, user }, { onText, signal, model, cfg }) {
      if (!cfg.openaiUrl || !model) throw new Error('Set the address and the model name first.');
      const k = key(cfg, 'openaiKey', 'OPENAI_API_KEY');
      const res = await post('The AI service', `${cfg.openaiUrl.replace(/\/+$/, '')}/chat/completions`, k ? { authorization: `Bearer ${k}` } : {}, { model, stream: true, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] }, signal);
      return sse(res, (j) => j.choices?.[0]?.delta?.content, onText);
    },
  },
};

const ollamaUrl = (cfg) => (cfg.ollamaUrl || 'http://127.0.0.1:11434').replace(/\/+$/, '');
async function ollamaModels(cfg) {
  try { const r = await fetch(`${ollamaUrl(cfg)}/api/tags`, { signal: AbortSignal.timeout(1500) }); return (await r.json()).models.map((m) => m.name).filter((n) => !/embed|bge|minilm/.test(n)); } catch { return []; }
}

function claudeCli(system, user, model, onText, signal, plain = false) {
  return new Promise((ok, fail) => {
    const win = process.platform === 'win32';
    const q = (s) => win ? `"${s}"` : s; // fixed words only; the code itself always goes through stdin
    if (!/^[\w.[\]-]+$/.test(model)) return fail(new Error('That model name is not valid.'));
    const args = ['-p', '--model', model, ...(plain ? [] : ['--output-format', 'stream-json', '--verbose', '--include-partial-messages', '--tools', q(''), '--strict-mcp-config', '--no-session-persistence', '--system-prompt', q('You explain code to human reviewers. Follow the rules in the message.')])];
    const env = { ...process.env };
    delete env.CLAUDECODE;
    const p = spawn('claude', args, { cwd: os.tmpdir(), env, shell: win, windowsHide: true });
    let text = '', final = '', err = '', buf = '', raw = '';
    const stop = () => { if (win) spawn('taskkill', ['/pid', String(p.pid), '/t', '/f'], { stdio: 'ignore', windowsHide: true }).on('error', () => {}); else p.kill(); };
    const timer = setTimeout(() => { stop(); fail(new Error('Claude Code took too long to answer.')); }, TIMEOUT);
    signal?.addEventListener('abort', stop, { once: true });
    p.on('error', () => { clearTimeout(timer); fail(new Error('Claude Code was not found. Install it, or pick another AI.')); });
    p.stdout.setEncoding('utf8'); p.stderr.setEncoding('utf8');
    p.stdout.on('data', (d) => {
      raw += d;
      if (plain) { text += d; onText(d); return; }
      buf += d;
      const lines = buf.split('\n');
      buf = lines.pop();
      for (const l of lines) {
        let j; try { j = JSON.parse(l); } catch { continue; }
        const t = j.type === 'stream_event' && j.event?.type === 'content_block_delta' ? j.event.delta?.text : '';
        if (t) { text += t; onText(t); }
        if (j.type === 'result') { if (j.is_error) err ||= String(j.result ?? j.subtype ?? ''); else final = j.result ?? ''; }
      }
    });
    p.stderr.on('data', (d) => { err += d; });
    p.on('close', (code) => {
      clearTimeout(timer);
      if (signal?.aborted) return fail(Object.assign(new Error('Stopped.'), { name: 'AbortError' }));
      if (code === 0 && (text || final) ) { if (!text) onText(final); return ok(text || final); }
      if (!plain && /unknown option|unrecognized/i.test(err + raw)) return claudeCli(system, user, model, onText, signal, true).then(ok, fail);
      const why = (err || raw).trim();
      fail(new Error(/log ?in|auth|sign/i.test(why) ? 'Claude Code is installed but not signed in. Run "claude" once in a terminal and sign in.' : `Claude Code could not answer. ${why.slice(0, 200)}`));
    });
    p.stdin.on('error', () => {});
    p.stdin.end(`${system}\n\n${user}`);
  });
}

const ORDER = ['claude-code', 'anthropic', 'gemini', 'openai', 'ollama'];
let found = null;

export async function listProviders(cfg = loadConfig(), refresh = false) {
  if (refresh || !found) found = null;
  const on = found ??= await Promise.all(ORDER.map((id) => PROVIDERS[id].available(cfg).catch(() => false)));
  return ORDER.map((id, i) => { const p = PROVIDERS[id]; return { id, label: p.label, note: p.note, available: on[i], model: cfg.models?.[id] ?? p.defaultModel, needsKey: !!p.keyName, hasKey: !!(p.keyName && cfg[p.keyName]), hasUrl: !!p.hasUrl }; });
}

/** The chosen AI, or the first one that works. Null means explain without AI. */
export async function getProvider(cfg = loadConfig()) {
  if (cfg.provider === 'none') return null;
  const list = await listProviders(cfg);
  const pick = cfg.provider && cfg.provider !== 'auto' ? list.find((p) => p.id === cfg.provider) : list.find((p) => p.available);
  if (!pick) return null;
  return { id: pick.id, label: pick.label, model: pick.model, stream: (msg, o) => PROVIDERS[pick.id].stream(msg, { ...o, model: pick.model, cfg }) };
}
