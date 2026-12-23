// The AI behind the words. Loupe works with whichever of these is available; none is required.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { homeDir } from './cache.mjs';
import { CLIS, has, pretty, runCli } from './clis.mjs';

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

async function get(url, headers) {
  const r = await fetch(url, { headers, signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error(`It answered ${r.status}.`);
  return r.json();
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
  ...Object.fromEntries(Object.entries(CLIS).map(([id, c]) => [id, { label: c.label, note: c.note, defaultModel: c.defaultModel, caution: c.caution, setUp: c.setUp, auto: !!c.auto, program: true, available: () => has(c.cmd), models: () => c.models(), stream: (msg, o) => runCli(id, msg, o) }])),
  ollama: {
    label: 'Ollama', note: 'Runs on this computer. Your code never leaves it', defaultModel: '', auto: true,
    available: async (cfg) => (await ollamaModels(cfg)).length > 0,
    models: async (cfg) => { const l = await ollamaTags(cfg); return l.map((m) => ({ id: m.name, name: m.name, note: [m.details?.parameter_size, m.details?.quantization_level].filter(Boolean).join(', ') })); },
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
    label: 'Claude API', note: 'Needs an Anthropic key, billed per use', auto: true, defaultModel: 'claude-haiku-5-5', keyName: 'anthropicKey',
    available: async (cfg) => !!key(cfg, 'anthropicKey', 'ANTHROPIC_API_KEY'),
    models: async (cfg) => (await get('https://api.anthropic.com/v1/models?limit=50', { 'x-api-key': key(cfg, 'anthropicKey', 'ANTHROPIC_API_KEY'), 'anthropic-version': '2023-06-01' })).data.map((m) => ({ id: m.id, name: m.display_name ?? pretty(m.id) })),
    async stream({ system, user }, { onText, signal, model, cfg }) {
      const res = await post('Claude', 'https://api.anthropic.com/v1/messages', { 'x-api-key': key(cfg, 'anthropicKey', 'ANTHROPIC_API_KEY'), 'anthropic-version': '2023-06-01' }, { model, max_tokens: 4096, stream: true, system, messages: [{ role: 'user', content: user }] }, signal);
      return sse(res, (j) => j.type === 'content_block_delta' ? j.delta?.text : '', onText);
    },
  },
  gemini: {
    label: 'Gemini', note: 'Needs a Google AI Studio key', auto: true, defaultModel: 'gemini-flash-latest', keyName: 'geminiKey',
    available: async (cfg) => !!key(cfg, 'geminiKey', 'GEMINI_API_KEY', 'GOOGLE_API_KEY'),
    models: async (cfg) => (await get('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200', { 'x-goog-api-key': key(cfg, 'geminiKey', 'GEMINI_API_KEY', 'GOOGLE_API_KEY') })).models.filter((m) => m.supportedGenerationMethods?.includes('generateContent') && /gemini/.test(m.name) && !/image|tts|audio|embed/.test(m.name)).map((m) => ({ id: m.name.replace('models/', ''), name: m.displayName ?? m.name })),
    async stream({ system, user }, { onText, signal, model, cfg }) {
      const res = await post('Gemini', `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`, { 'x-goog-api-key': key(cfg, 'geminiKey', 'GEMINI_API_KEY', 'GOOGLE_API_KEY') }, { systemInstruction: { parts: [{ text: system }] }, contents: [{ role: 'user', parts: [{ text: user }] }] }, signal);
      return sse(res, (j) => j.candidates?.[0]?.content?.parts?.filter((p) => !p.thought).map((p) => p.text ?? '').join(''), onText);
    },
  },
  openai: {
    label: 'OpenAI-compatible', note: 'OpenAI, OpenRouter, Groq, LM Studio and others. Set the address and model.', defaultModel: '', auto: true, keyName: 'openaiKey', hasUrl: true,
    available: async (cfg) => !!(cfg.openaiUrl && cfg.models?.openai),
    models: async (cfg) => { const k = cfg.own ? cfg.openaiKey : key(cfg, 'openaiKey', 'OPENAI_API_KEY'); return (await get(`${cfg.openaiUrl.replace(/\/+$/, '')}/models`, k ? { authorization: `Bearer ${k}` } : {})).data.filter((m) => !/embed|whisper|tts|dall-e|image|moderation|realtime|transcribe/.test(m.id)).map((m) => ({ id: m.id, name: m.name ?? pretty(m.id) })).sort((a, b) => a.id < b.id ? -1 : 1); },
    async stream({ system, user }, { onText, signal, model, cfg }) {
      if (!cfg.openaiUrl || !model) throw new Error('Set the address and the model name first.');
      const k = cfg.own ? cfg.openaiKey : key(cfg, 'openaiKey', 'OPENAI_API_KEY'); // an AI you added never gets a key meant for another
      const res = await post('The AI service', `${cfg.openaiUrl.replace(/\/+$/, '')}/chat/completions`, k ? { authorization: `Bearer ${k}` } : {}, { model, stream: true, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] }, signal);
      return sse(res, (j) => j.choices?.[0]?.delta?.content, onText);
    },
  },
};

const ollamaUrl = (cfg) => (cfg.ollamaUrl || 'http://127.0.0.1:11434').replace(/\/+$/, '');
async function ollamaTags(cfg) {
  try { const r = await fetch(`${ollamaUrl(cfg)}/api/tags`, { signal: AbortSignal.timeout(1500) }); return (await r.json()).models.filter((m) => !/embed|bge|minilm/.test(m.name)); } catch { return []; }
}
const ollamaModels = async (cfg) => (await ollamaTags(cfg)).map((m) => m.name);

const ORDER = ['claude-code', 'copilot', 'codex', 'opencode', 'antigravity', 'anthropic', 'gemini', 'openai', 'ollama'];
/** Fast, cheap models. "Auto" models and ones on this computer count too, since nobody knows how strong they are. */
export const isSmall = (p) => /(?:^|[^a-z])(?:haiku|flash|mini|lite|nano|luna|small|tiny|free|fast|auto|mai-code|\d{1,2}b)(?![a-z])/i.test(`${p?.model ?? ''} ${p?.modelName ?? ''} ${p?.id === 'editor' ? p.label : ''}`) || p?.id === 'ollama';
let found = null;
const names = new Map(); // what each model is called, learnt from the lists

/** The AIs a person added: { id: 'own-1', label, url, model, key }. */
const own = (cfg) => (cfg.own ?? []).filter((x) => /^own-\d+$/.test(x.id));
const asOpenAi = (o) => ({ own: true, openaiUrl: o.url, openaiKey: o.key });
const ownRow = (o) => ({ id: o.id, label: o.label, note: o.url.replace(/^https?:\/\//, ''), available: !!(o.url && o.model), model: o.model ?? '', needsKey: true, hasKey: !!o.key, hasUrl: true, url: o.url, custom: true });
const good = (url) => { let u; try { u = new URL(url); } catch { /* below */ } if (!u || !/^https?:$/.test(u.protocol)) throw new Error('The address must start with http:// or https://'); if (u.username || u.password) throw new Error('Put the key in the Key box, not in the address.'); return url.replace(/\/+$/, '').replace(/\/chat\/completions$/, ''); };

/** Everything the settings page shows. Keys never leave this file; the page only learns whether there is one. */
export async function aiView(refresh = true, cfg = loadConfig()) {
  const cur = await getProvider(cfg), list = (await listProviders(cfg, refresh)).filter((p) => p.id !== 'openai' || cfg.openaiUrl);
  return { list: list.map((p) => p.id === 'openai' ? { ...p, url: cfg.openaiUrl } : p), choice: cfg.provider ?? 'auto', notes: cfg.notes ?? '', secondLook: cfg.secondLook ?? 'auto', current: cur && { id: cur.id, label: cur.label, model: cur.model, modelName: cur.modelName } };
}
export async function aiSave(b) {
  const cfg = loadConfig(), patch = {}, keys = { anthropic: 'anthropicKey', gemini: 'geminiKey', openai: 'openaiKey' }, mine = own(cfg);
  if (b.secondLook) { if (!['auto', 'always', 'never'].includes(b.secondLook)) throw new Error('Pick one of the three.'); patch.secondLook = b.secondLook; }
  if (b.notes !== undefined) patch.notes = String(b.notes).trim().slice(0, 1000);
  if (b.use) { if (!['auto', 'none'].includes(b.use) && !(await listProviders(cfg)).some((p) => p.id === b.use)) throw new Error('That AI is not in the list.'); patch.provider = b.use; }
  if (b.add) {
    if (!b.url) throw new Error('Fill in the address first.');
    const url = good(b.url), id = `own-${Math.max(0, ...mine.map((x) => +x.id.slice(4))) + 1}`;
    patch.own = [...mine, { id, label: b.label || new URL(url).hostname, url, model: b.model || '', ...(b.key ? { key: b.key } : {}) }];
    if (b.model) patch.provider = id;
  } else if (b.id && mine.some((x) => x.id === b.id)) {
    patch.own = b.remove ? mine.filter((x) => x.id !== b.id) : mine.map((x) => x.id !== b.id ? x : { ...x, ...(b.label ? { label: b.label } : {}), ...(b.url ? { url: good(b.url) } : {}), ...(b.model !== undefined ? { model: b.model } : {}), ...(b.key !== undefined ? { key: b.key || undefined } : {}) });
    if (b.remove && cfg.provider === b.id) patch.provider = 'auto';
    // A key belongs to one address. A new address does not get the old key.
    const was = mine.find((x) => x.id === b.id), now = patch.own.find((x) => x.id === b.id);
    if (now && b.key === undefined && new URL(now.url).origin !== new URL(was.url).origin) delete now.key;
  } else if (b.id) {
    if (!PROVIDERS[b.id]) throw new Error('That AI is not in the list.');
    if (b.model !== undefined) { patch.models = { ...cfg.models, [b.id]: b.model || undefined }; const n = names.get(b.id)?.get(b.model); if (n && !CLIS[b.id]?.auto) patch.names = { ...cfg.names, [b.model]: n }; }
    if (b.key !== undefined && keys[b.id]) patch[keys[b.id]] = b.key;
    if (b.url && b.id === 'openai') { patch.openaiUrl = good(b.url); if (b.key === undefined && cfg.openaiUrl && new URL(patch.openaiUrl).origin !== new URL(cfg.openaiUrl).origin) patch.openaiKey = ''; }
  }
  return aiView(!b.use && !b.secondLook && b.notes === undefined, saveConfig(patch)); // only a change of settings can change what is ready
}
export async function aiModels(id, cfg = loadConfig()) {
  const o = own(cfg).find((x) => x.id === id);
  const l = o ? await PROVIDERS.openai.models(asOpenAi(o)) : await PROVIDERS[id]?.models?.(cfg) ?? [];
  names.set(id, new Map(l.map((m) => [m.id, m.name])));
  return l;
}
export async function aiTest(p) {
  p ??= await getProvider();
  if (!p) throw new Error('No AI is ready yet.');
  let text = ''; const ac = AbortSignal.timeout(60_000);
  text = await p.stream({ system: 'You are a connection test.', user: 'Reply with exactly one word: Ready' }, { onText: () => {}, signal: ac });
  if (!text?.trim()) throw new Error('It connected but sent nothing back. Try another model.');
  return { text, model: p.modelName ?? '' };
}

export async function listProviders(cfg = loadConfig(), refresh = false) {
  if (refresh || !found) found = null;
  const on = found ??= await Promise.all(ORDER.map((id) => PROVIDERS[id].available(cfg).catch(() => false)));
  return ORDER.map((id, i) => { const p = PROVIDERS[id]; return { id, label: p.label, note: p.note, available: on[i], model: cfg.models?.[id] ?? p.defaultModel, modelName: names.get(id)?.get(cfg.models?.[id] ?? p.defaultModel) ?? cfg.names?.[cfg.models?.[id] ?? p.defaultModel] ?? pretty(cfg.models?.[id] ?? p.defaultModel), auto: !!p.auto, program: !!p.program, caution: p.caution, setUp: p.setUp, needsKey: !!p.keyName, hasKey: !!(p.keyName && cfg[p.keyName]), hasUrl: !!p.hasUrl }; }).concat(own(cfg).map(ownRow));
}

/** The chosen AI, or the first one that works. Null means explain without AI. */
export async function getProvider(cfg = loadConfig()) {
  if (cfg.provider === 'none') return null;
  const list = await listProviders(cfg);
  const pick = cfg.provider && cfg.provider !== 'auto' ? list.find((p) => p.id === cfg.provider) : list.find((p) => p.available && (p.auto || p.custom)); // code is not sent to a tool nobody chose
  if (!pick) return null;
  const out = { id: pick.id, label: pick.label, model: pick.model, modelName: pick.modelName ?? pick.model, stream: (msg, o) => { const mine = own(cfg).find((x) => x.id === pick.id); return PROVIDERS[mine ? 'openai' : pick.id].stream(msg, { ...o, model: pick.model, cfg: mine ? asOpenAi(mine) : cfg, onModel: (m) => { out.modelName = m; out.onModel?.(m); } }); } };
  return out;
}
