// The local app. Listens on this computer only, and every request needs the key from the launch address.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { Engine, MODES } from './core/engine.mjs';
import { getProvider, listProviders, loadConfig, saveConfig, aiView, aiSave, aiModels, aiTest } from './core/ai.mjs';
import { hljsOf, LANGS, extFor, languageList } from './core/langs.mjs';

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };

export async function startServer({ root, uiDir, port = 0, token = randomBytes(18).toString('base64url') }) {
  let engine = null, opening = null, progress = [0, 0];
  const recent = () => (loadConfig().recent ?? []).filter((p) => fs.existsSync(p));

  const open = async (dir) => {
    dir = path.resolve(String(dir).trim().replace(/^["']|["']$/g, ''));
    let st; try { st = fs.statSync(dir); } catch { throw new Error(`There is no folder at ${dir}.`); }
    if (st.isFile()) dir = path.dirname(dir);
    const next = new Engine(dir);
    progress = [0, 0];
    opening = next.open((a, b) => { progress = [a, b]; });
    engine = next;
    saveConfig({ recent: [dir, ...recent().filter((p) => p !== dir)].slice(0, 8) });
    opening.catch(() => {}).finally(() => { opening = null; });
  };
  if (root) await open(root);
  const need = async () => { if (!engine) throw new Error('Open a folder or paste some code first.'); if (opening) await opening; return engine; };

  const api = {
    state: async () => ({ root: engine?.ws.root ?? null, name: engine ? path.basename(engine.ws.root) : null, busy: !!opening, progress, recent: recent(), modes: MODES }),
    open: async ({ path: p }) => { await open(p); return { ok: true }; },
    files: async () => { const e = await need(); await e.ws.list(); return { files: e.ws.allFiles, truncated: e.ws.truncated }; },
    file: async ({ file }) => {
      const e = await need(), rel = e.ws.safeRel(file), text = e.ws.read(rel);
      const pit = await e.pitfalls(rel).catch(() => []);
      return { file: rel, text, hljs: hljsOf(rel), stamp: stamp(e, rel), pitfalls: pit, symbols: e.ws.symbolsIn(rel).map((s) => ({ name: s.container ? `${s.container}.${s.name}` : s.name, kind: s.kind, start: s.start, end: s.end })) };
    },
    stamp: async ({ file }) => { const e = await need(); return { stamp: stamp(e, e.ws.safeRel(file)) }; },
    facts: async ({ file, start, end }) => (await need()).facts(file, start, end),
    look: async ({ file, line }) => (await need()).look(file, line),
    callers: async ({ file, line }) => (await need()).callers(file, line),
    starters: async (b) => ({ list: await (await need()).starters(b) }),
    find: async ({ file, start, end, name }) => { const [a, b] = await (await need()).find(file, start, end, name); return { start: a, end: b }; },
    paste: async ({ text, language }) => {
      if (!text?.trim()) throw new Error('Paste some code first.');
      if (text.length > 400_000) throw new Error('That is a lot of code. Save it to a folder and open the folder instead.');
      if (!engine) { const dir = path.join(process.env.LOUPE_HOME ?? path.join((await import('node:os')).homedir(), '.loupe'), 'pasted'); fs.mkdirSync(dir, { recursive: true }); engine = new Engine(dir); await engine.open(); }
      const file = `pasted-code.${extFor(language || guess(text))}`;
      for (const f of [...engine.ws.virtual.keys()]) if (f.startsWith('pasted-code.')) engine.ws.clearText(f);
      await engine.ws.setText(file, text);
      return { file };
    },
    languages: async () => ({ list: languageList() }),
    overview: async () => (await need()).overview(),
    explore: async ({ path: p }) => (await need()).explore(p),
    review: async ({ base }) => (await need()).review(base || undefined),
    ai: async ({ refresh }) => { const c = loadConfig(); const list = await listProviders(c, refresh); const cur = await getProvider(c); return { list, choice: c.provider ?? 'auto', current: cur && { id: cur.id, label: cur.label, model: cur.model }, openaiUrl: c.openaiUrl ?? '' }; },
    aiPage: async ({ op, body = {} }) => op === 'save' ? aiSave(body) : op === 'models' ? { list: await aiModels(body.id) } : op === 'test' ? aiTest() : aiView(),
    saveAi: async ({ provider, model, apiKey, url }) => {
      const c = loadConfig(), known = { anthropic: 'anthropicKey', gemini: 'geminiKey', openai: 'openaiKey' };
      const patch = { provider };
      if (model !== undefined && !['auto', 'none'].includes(provider)) patch.models = { ...c.models, [provider]: model || undefined };
      if (apiKey && known[provider]) patch[known[provider]] = apiKey;
      if (url !== undefined && provider === 'openai') { if (url && !/^https?:\/\//.test(url)) throw new Error('The address must start with http:// or https://'); patch.openaiUrl = url; }
      saveConfig(patch);
      return api.ai({ refresh: true });
    },
  };

  const explain = async (body, res, signal) => {
    const send = (o) => { if (!res.writableEnded) res.write(JSON.stringify(o) + '\n'); };
    res.writeHead(200, { 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
    try {
      const e = await need(), provider = await getProvider();
      if (!provider) { send({ noAi: true }); return res.end(); }
      const named = (m) => `${provider.label}${m ? ` (${m})` : ''}`;
      send({ ai: named(provider.modelName) }); provider.onModel = (m) => send({ ai: named(m) });
      const args = { ...body, provider, signal, onText: (t) => send({ t }), onSecond: () => send({ second: 'busy' }) };
      const r = body.chat ? await e.chat(args) : body.explore !== undefined ? await e.explainExplore(args) : body.overview ? await e.explainOverview(args) : await e.explain(args);
      send({ done: true, cached: r.cached, check: r.check ?? null, found: r.found ?? [], second: r.second ?? null, ...(r.mended ? { text: r.text } : {}) });
    } catch (err) { if (!signal.aborted) send({ error: String(err.message ?? err) }); }
    res.end();
  };

  const server = http.createServer(async (req, res) => {
    const json = (code, o) => { res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }); res.end(JSON.stringify(o)); };
    try {
      const host = (req.headers.host ?? '').replace(/:\d+$/, '');
      if (host !== '127.0.0.1' && host !== 'localhost') return json(403, { error: 'Not allowed.' });
      const url = new URL(req.url, 'http://127.0.0.1');
      if (url.pathname.startsWith('/api/')) {
        if (!same(req.headers['x-loupe-key'], token)) return json(403, { error: 'This page is out of date. Start Loupe again and use the new address.' });
        if (req.method !== 'POST') return json(405, { error: 'Use POST.' });
        const name = url.pathname.slice(5);
        const body = await readBody(req);
        if (name === 'explain') { const ac = new AbortController(); res.on('close', () => ac.abort()); return await explain(body, res, ac.signal); }
        if (!Object.hasOwn(api, name)) return json(404, { error: 'Unknown request.' });
        return json(200, await api[name](body));
      }
      const file = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
      const full = path.join(uiDir, path.normalize(file));
      if (!full.startsWith(uiDir + path.sep) || !fs.existsSync(full) || !fs.statSync(full).isFile()) return json(404, { error: 'Not found.' });
      res.writeHead(200, { 'content-type': TYPES[path.extname(full)] ?? 'application/octet-stream', 'cache-control': 'no-cache', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', ...(file === 'index.html' ? { 'content-security-policy': "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'" } : {}) });
      fs.createReadStream(full).pipe(res);
    } catch (err) { if (!res.headersSent) json(400, { error: String(err.message ?? err) }); else res.end(); }
  });
  await new Promise((ok, fail) => { server.once('error', fail); server.listen(port, '127.0.0.1', ok); });
  // The key sits after # so it never reaches server logs or other sites.
  return { server, url: `http://127.0.0.1:${server.address().port}/#k=${token}`, token };
}

const stamp = (e, rel) => e.ws.virtual.has(rel) ? 0 : fs.statSync(e.ws.abs(rel)).mtimeMs;
const same = (a, b) => typeof a === 'string' && a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
function readBody(req) {
  return new Promise((ok, fail) => {
    let s = '', n = 0;
    req.setEncoding('utf8');
    req.on('data', (d) => { n += d.length; if (n > 2e6) { fail(new Error('Too much data.')); req.destroy(); } else s += d; });
    req.on('end', () => { try { ok(s ? JSON.parse(s) : {}); } catch { fail(new Error('Bad request.')); } });
    req.on('error', fail);
  });
}

export function guess(t) {
  const tests = [
    ['any:cob', /^\s*(IDENTIFICATION|PROCEDURE)\s+DIVISION/im], ['any:sql', /^\s*(create\s+(or\s+replace\s+)?(table|view|function|procedure)|select\s[^;]*\sfrom\s|insert\s+into)/im], ['bash', /^#!.*\b(ba|z)?sh\b/], ['kotlin', /\bfun\s+(\w+\.)?\w+\s*\(|\bval\s+\w+\s*(:|=)/], ['swift', /\bfunc\s+\w+\s*(<[^>]*>)?\([^)]*:\s*[^)]*\)\s*(throws\s*)?(->|\{)|\bguard\s+let\b/], ['scala', /\bdef\s+\w+(\[[^\]]*\])?\([^)]*\)\s*(:\s*[\w[\]]+)?\s*=|\bcase\s+class\b/], ['elixir', /\bdefmodule\s+[A-Z]/], ['haskell', /^\w+\s*::\s*.+->/m], ['clojure', /^\s*\((ns|defn|def)\s/m], ['commonlisp', /^\s*\((defun|defmacro|define)\b/m], ['lua', /\blocal\s+(function\s+)?\w+|(?:\bfunction\s+[\w.:]+\([^)]*\)[^{]*$)/m], ['any:pas', /^\s*(procedure|function)\s+\w+.*;\s*$/im], ['powershell', /^\s*function\s+\w+-\w+|\$\w+\s*=.*\|/m],
    ['java', /\b(public|private|protected)\s+(static\s+)?(final\s+)?(class|interface|enum|record|void|[A-Z]\w*(<[^>]*>)?)\s+\w+\s*[({<]|^\s*import\s+(java|org|com)\.|System\.out\./m],
    ['csharp', /^\s*using\s+[A-Z][\w.]*;|\bnamespace\s+[A-Z]|Console\.Write/m], ['php', /<\?php|\$\w+\s*->/],
    ['go', /^package\s+\w+$|\bfunc\s+(\(\w+\s+\*?\w+\)\s*)?\w+\(|:=/m], ['rust', /\bfn\s+\w+\s*(<[^>]*>)?\(|\blet\s+mut\b|\bimpl\b.*\{/],
    ['cpp', /#include\s*[<"]|\bstd::/], ['python', /^\s*(def|class)\s+\w+.*:\s*$|^\s*(from\s+[\w.]+\s+)?import\s+[\w., ]+$|^\s*(elif|except)\b.*:|^\s*(if|for|while)\s[^({]*:\s*$/m],
    ['ruby', /^\s*def\s+\w+[^:]*$[^]*^\s*end\s*$/m], ['tsx', /<\/?[A-Za-z][\w.]*(\s[^>]*)?>[^]*\breturn\b|\breturn\s*\(\s*</], ['typescript', /\b(interface|type)\s+\w+\s*[={]|:\s*(string|number|boolean|void|Promise<)/],
    ['javascript', /\b(const|let|var|function)\b|=>|console\./],
  ];
  return tests.find(([, re]) => re.test(t))?.[0] ?? 'code';
}
