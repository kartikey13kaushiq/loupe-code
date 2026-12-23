// The codebase graph: every symbol, who calls whom, and which tests reach which code.
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { langOf, isReadable, isTestFile } from './langs.mjs';
import { withTree } from './parser.mjs';
import { extract } from './extract.mjs';

const run = promisify(execFile);
const SKIP = new Set('node_modules .git dist build target out bin obj .venv venv env site-packages __pycache__ .next .nuxt vendor .gradle .idea .vscode coverage .expo .cache .mypy_cache .pytest_cache bower_components Pods'.split(' '));
const MAX_BYTES = 600_000;
export const MAX_FILES = 6000;
// Names so common on built-in types that an unknown receiver must not be guessed.
const COMMON = new Set('get set add put push pop map filter find forEach reduce join split replace trim append extend update remove delete clear keys values items size length contains has equals toString hashCode format print println log info error warn debug warning exception open close read write send run start stop next then catch finally call apply bind test match exec execute save load copy sort index count includes indexOf slice concat some every encode decode strip lower upper startswith endswith json text status parse stringify resolve reject of from stream collect isEmpty isPresent orElse build builder'.split(' '));

export class Workspace {
  constructor(root) {
    this.root = path.resolve(root);
    this.files = new Map();     // rel path -> { mtime, lang, symbols, calls, imports, types }
    this.allFiles = [];
    this.virtual = new Map();   // pasted snippets and unsaved editor text
    this.truncated = false;
  }

  abs(rel) { return path.join(this.root, rel); }
  rel(p) { return path.relative(this.root, path.resolve(this.root, p)).split(path.sep).join('/'); }

  /** Refuse any path that leaves the workspace, including through links. */
  safeRel(p) {
    const rel = this.rel(p);
    if (this.virtual.has(rel)) return rel;
    if (rel === '' || rel.startsWith('..') || path.isAbsolute(rel)) throw new Error('That file is outside the opened folder.');
    let real, root;
    try { real = fs.realpathSync(this.abs(rel)); root = fs.realpathSync(this.root); } catch {
      // An AI often writes only the end of a path. Accept it when just one file fits.
      const fits = this.allFiles.filter((f) => f.endsWith(`/${rel}`));
      if (fits.length === 1) return this.safeRel(fits[0]);
      throw new Error(`File not found: ${rel}`);
    }
    const r = path.relative(root, real);
    if (r.startsWith('..') || path.isAbsolute(r)) throw new Error('That file is outside the opened folder.');
    return rel;
  }

  read(rel) {
    if (this.virtual.has(rel)) return this.virtual.get(rel);
    if (fs.statSync(this.abs(rel)).size > 2_000_000) throw new Error('This file is over 2 MB, too large to explain.');
    return fs.readFileSync(this.abs(rel), 'utf8').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  }

  async list() {
    let found = [];
    try {
      const { stdout } = await run('git', ['ls-files', '-co', '--exclude-standard', '-z'], { cwd: this.root, maxBuffer: 64e6 });
      found = [...new Set(stdout.split('\0').filter(Boolean))];
    } catch { /* not a git repo */ }
    if (!found.length) {
      const visit = (dir) => {
        let entries = [];
        try { entries = fs.readdirSync(this.abs(dir), { withFileTypes: true }); } catch { return; }
        for (const e of entries) {
          if (found.length > MAX_FILES * 3) return;
          const rel = dir ? `${dir}/${e.name}` : e.name;
          if (e.isDirectory()) { if (!SKIP.has(e.name)) visit(rel); } else if (e.isFile()) found.push(rel);
        }
      };
      visit('');
    }
    found = found.filter((f) => isReadable(f) && !f.split('/').slice(0, -1).some((d) => SKIP.has(d)) && !/\.min\.\w+$|(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml)$/.test(f)).sort();
    this.truncated = found.length > MAX_FILES;
    return (this.allFiles = found.slice(0, MAX_FILES));
  }

  async index(onProgress) {
    // Two overlapping calls share one run.
    return (this.indexing ??= this.#index(onProgress).finally(() => { this.indexing = null; }));
  }

  async #index(onProgress) {
    const list = await this.list();
    const seen = new Set(list);
    for (const f of this.files.keys()) if (!seen.has(f) && !this.virtual.has(f)) this.files.delete(f);
    let done = 0, last = Date.now(), changed = false;
    for (const f of list) {
      done++;
      if (!langOf(f) || this.virtual.has(f)) continue;
      let st;
      try { st = fs.statSync(this.abs(f)); } catch { continue; }
      if (st.size > MAX_BYTES || this.files.get(f)?.mtime === st.mtimeMs) continue;
      try { await this.#indexFile(f, this.read(f), st.mtimeMs); changed = true; } catch (e) { this.files.set(f, { mtime: st.mtimeMs, lang: langOf(f), symbols: [], calls: [], imports: [], types: [], error: String(e.message ?? e) }); }
      if (Date.now() - last > 40) { onProgress?.(done, list.length); await new Promise((r) => setImmediate(r)); last = Date.now(); }
    }
    if (changed || !this.byName) this.link();
    onProgress?.(list.length, list.length);
    return this;
  }

  async #indexFile(rel, text, mtime) {
    const lang = langOf(rel);
    const data = await withTree(lang, text, (root) => extract(root, rel, lang));
    this.files.set(rel, { mtime, lang, lines: text.split('\n').length, ...data });
  }

  /** Use this text for a file instead of what is on disk (unsaved edits, pasted code). */
  async setText(rel, text) {
    text = text.replace(/\r\n?/g, '\n');
    if (this.virtual.get(rel) === text) return;
    this.virtual.set(rel, text);
    if (langOf(rel)) { await this.#indexFile(rel, text, -1); this.link(); }
  }
  clearText(rel) { if (this.virtual.delete(rel)) this.files.delete(rel); }

  /** Join calls to the symbols they reach. */
  link() {
    this.byName = new Map(); this.byId = new Map(); this.classes = new Map();
    for (const f of this.files.values()) for (const s of f.symbols) {
      this.byId.set(s.id, s);
      if (s.kind === 'class') push(this.classes, s.name, s);
      if (s.kind !== 'test') push(this.byName, s.name, s);
    }
    this.children = new Map();
    for (const list of this.classes.values()) for (const c of list) for (const p of c.supers ?? []) push(this.children, p, c.name);
    this.callers = new Map(); this.callees = new Map();
    const fileSet = new Set(this.allFiles);
    for (const [file, f] of this.files) {
      for (const i of f.imports) i.target = this.#resolveImport(file, f.lang, i, fileSet);
      for (const c of f.calls) {
        c.file = file;
        const r = this.#resolve(file, f, c);
        c.to = r?.map((x) => x.s.id) ?? null;
        c.sure = r?.[0]?.sure ?? false;
        if (r) for (const { s } of r) if (s.id !== c.from) push(this.callers, s.id, c);
        if (c.from) push(this.callees, c.from, c);
      }
    }
  }

  #resolveImport(file, lang, imp, fileSet) {
    const dir = path.posix.dirname(file);
    const hit = (base) => {
      base = path.posix.normalize(base);
      const bare = base.replace(/\.(js|jsx|mjs)$/, '');
      for (const c of [base, ...['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.d.ts', '.json', '.vue'].map((e) => base + e), bare + '.ts', bare + '.tsx', ...['ts', 'tsx', 'js', 'jsx'].map((e) => `${base}/index.${e}`)]) if (fileSet.has(c)) return c;
      return null;
    };
    if (/javascript|typescript|tsx/.test(lang)) {
      if (imp.module.startsWith('.')) return hit(path.posix.join(dir, imp.module));
      const alias = /^[@~]\/(.+)$/.exec(imp.module)?.[1];
      if (alias) for (let d = dir; ; d = path.posix.dirname(d)) { const r = hit(path.posix.join(d, 'src', alias)) ?? hit(path.posix.join(d, alias)); if (r || d === '.') return r; }
      return null;
    }
    if (lang === 'python') {
      const dots = /^\.*/.exec(imp.module)[0].length;
      const parts = imp.module.slice(dots).replace(/\./g, '/');
      const bases = [];
      if (dots) { let d = dir; for (let i = 1; i < dots; i++) d = path.posix.dirname(d); bases.push(path.posix.join(d, parts)); }
      else for (let d = dir; ; d = path.posix.dirname(d)) { bases.push(path.posix.join(d, parts), path.posix.join(d, 'src', parts)); if (d === '.') break; }
      for (const b of bases) {
        for (const c of [`${b}.py`, `${b}/__init__.py`]) if (fileSet.has(c)) return c;
        if (imp.from) for (const n of imp.names) if (fileSet.has(`${b}/${n.name}.py`)) return `${b}/${n.name}.py`;
      }
      return null;
    }
    if (lang === 'java') return this.classes.get(imp.module.split('.').pop())?.find((c) => c.file.endsWith(`${imp.module.replace(/\./g, '/')}.java`))?.file ?? null;
    return null;
  }

  typeOf(f, name, at) {
    const hits = f.types.filter((t) => t.name === name && t.start <= at && at <= t.end);
    return hits.sort((a, b) => (a.end - a.start) - (b.end - b.start))[0]?.type ?? null;
  }

  /** Methods called `name` on class `cls`, its parents, or (for interfaces) its implementations. */
  #member(cls, name, depth = 0) {
    const own = (this.byName.get(name) ?? []).filter((s) => s.container === cls);
    if (own.length || depth > 4) return own;
    for (const c of this.classes.get(cls) ?? []) for (const p of c.supers ?? []) { const r = this.#member(p, name, depth + 1); if (r.length) return r; }
    return [];
  }

  #resolve(file, f, c) {
    const wrap = (list, sure) => list.length ? list.map((s) => ({ s, sure })) : null;
    if (c.isNew) {
      const cls = this.classes.get(c.name) ?? [];
      if (!cls.length) return null;
      const best = cls.filter((s) => s.file === file || f.imports.some((i) => i.target === s.file));
      const pick = best.length ? best.slice(0, 1) : cls.length === 1 ? cls : [];
      const ctor = (this.byName.get(c.name) ?? []).filter((s) => s.kind === 'method' && pick.some((k) => k.file === s.file));
      return wrap(ctor.length ? ctor.slice(0, 1) : pick, true);
    }
    const all = (this.byName.get(c.name) ?? []).filter((s) => sameFamily(this.files.get(s.file)?.lang, f.lang));
    if (!all.length) return null;
    const from = c.from && this.byId.get(c.from);
    const recv = c.recv?.replace(/^(this|self)\./, '').replace(/[?!]$/, '');

    if (!c.recv || /^(this|self|cls|super\(\)|super)$/.test(c.recv)) {
      if (from?.container) { const m = this.#member(from.container, c.name); if (m.length && (c.recv || f.lang === 'java' || f.lang === 'csharp' || f.lang === 'cpp')) return wrap(m, true); }
      if (c.recv) return null;
      const imp = f.imports.find((i) => i.names.some((n) => n.alias === c.name));
      if (imp) {
        const real = imp.names.find((n) => n.alias === c.name).name;
        if (!imp.target) return null; // comes from a library
        const list = (this.byName.get(real === 'default' ? c.name : real) ?? []).filter((s) => s.file === imp.target);
        if (list.length) return wrap(list.slice(0, 1), true);
        return wrap(all.length === 1 ? all : [], false);
      }
      const local = all.filter((s) => s.file === file && s.kind !== 'method');
      if (local.length) return wrap(local.slice(-1), true);
      const free = all.filter((s) => s.kind !== 'method');
      return free.length === 1 && !COMMON.has(c.name) ? wrap(free, false) : null;
    }
    if (/^[\w$]+$/.test(recv)) {
      const type = this.typeOf(f, recv, c.line) ?? (this.classes.has(recv) ? recv : null);
      if (type) { const m = this.#member(type, c.name); return m.length ? wrap(m, true) : null; }
      const imp = f.imports.find((i) => i.names.some((n) => n.alias === recv));
      if (imp) return imp.target ? wrap(all.filter((s) => s.file === imp.target).slice(0, 1), true) : null;
    }
    const chained = /^(?:new\s+)?([A-Z]\w*)\s*\(/.exec(recv)?.[1];
    if (chained && this.classes.has(chained)) return wrap(this.#member(chained, c.name), true);
    const methods = all.filter((s) => s.kind === 'method');
    return methods.length === 1 && !COMMON.has(c.name) ? wrap(methods, false) : null;
  }

  /** Direct callers, counting calls made through an interface or parent class this method implements. */
  callersOf(id) {
    const s = this.byId.get(id);
    if (!s) return [];
    const ids = new Set([id]);
    if (s.container) {
      const up = (cls, d = 0) => { if (d < 4) for (const c of this.classes.get(cls) ?? []) for (const p of c.supers ?? []) { for (const m of this.byName.get(s.name) ?? []) if (m.container === p) ids.add(m.id); up(p, d + 1); } };
      up(s.container);
    }
    if (s.kind === 'class') for (const m of this.byName.get(s.name) ?? []) if (m.container === s.name) ids.add(m.id);
    const seen = new Set();
    return [...ids].flatMap((i) => (this.callers.get(i) ?? []).map((c) => ({ ...c, via: i === id ? null : this.byId.get(i)?.container })))
      .filter((c) => { const k = `${c.file}:${c.line}:${c.from}`; return seen.has(k) ? false : seen.add(k); });
  }

  /** Implementations behind an interface method. */
  implementationsOf(id) {
    const s = this.byId.get(id);
    if (!s?.container) return [];
    const kids = [], visit = (n, d = 0) => { if (d < 4) for (const k of this.children.get(n) ?? []) { kids.push(k); visit(k, d + 1); } };
    visit(s.container);
    return (this.byName.get(s.name) ?? []).filter((m) => kids.includes(m.container));
  }

  /** Tests that reach a symbol: directly, or through up to two calls in between. */
  testsFor(id) {
    const s = this.byId.get(id);
    if (!s) return [];
    const out = new Map();
    const start = s.kind === 'class' ? [s, ...this.symbolsIn(s.file).filter((m) => m.container === s.name)].map((x) => x.id) : [id];
    let ring = start.map((i) => ({ id: i, via: [] }));
    const seen = new Set(start);
    for (let hop = 0; hop < 3 && ring.length; hop++) {
      const next = [];
      for (const { id: cur, via } of ring) for (const c of this.callersOf(cur)) {
        const from = c.from && this.byId.get(c.from);
        if (!from || seen.has(from.id)) { if (from?.isTest && out.has(from.id) && out.get(from.id).hop === hop) out.get(from.id).inputs.push(c.args); continue; }
        seen.add(from.id);
        if (from.isTest) out.set(from.id, { name: from.name, file: from.file, line: from.start, hop, via, inputs: hop === 0 ? [c.args] : [] });
        else if (!isTestFile(from.file) || hop === 0) next.push({ id: from.id, via: [...via, from.name] });
      }
      ring = next.slice(0, 200);
    }
    return [...out.values()].sort((a, b) => a.hop - b.hop);
  }

  symbolsIn(file) { return this.files.get(file)?.symbols ?? []; }
  /** Smallest symbol that encloses the lines. */
  symbolAt(file, start, end = start) {
    return this.symbolsIn(file).filter((s) => s.start <= start && s.end >= end).sort((a, b) => (a.end - a.start) - (b.end - b.start))[0] ?? null;
  }
  find(query) {
    const [c, n] = query.includes('.') ? query.split('.').slice(-2) : [null, query];
    return (this.byName?.get(n) ?? []).filter((s) => !c || s.container === c);
  }
}

const push = (m, k, v) => { const a = m.get(k); if (a) a.push(v); else m.set(k, [v]); };
const JSF = new Set(['javascript', 'typescript', 'tsx']);
const sameFamily = (a, b) => a === b || (JSF.has(a) && JSF.has(b));
