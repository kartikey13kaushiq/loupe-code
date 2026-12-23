// The codebase graph: every symbol, who calls whom, and which tests reach which code.
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { langOf, isReadable, isTestFile, needsLook, learn, settle, cfgOf, FAMILY, EXPLICIT_SELF, isPage, extOf } from './langs.mjs';
import { withTree, readLoose } from './parser.mjs';
import { extract } from './extract.mjs';

const run = promisify(execFile);
const SKIP = new Set('node_modules .git dist build target out bin obj .venv venv env site-packages __pycache__ .next .nuxt vendor .gradle .idea .vscode coverage .expo .cache .mypy_cache .pytest_cache bower_components Pods'.split(' '));
const MAX_BYTES = 2_000_000;
export const MAX_FILES = 6000;
// Names so common on built-in types that an unknown receiver must not be guessed.
const COMMON = new Set('get set add put push pop map filter find forEach reduce join split replace trim append extend update remove delete clear keys clone fn cb callback logger as_ref to_string to_owned into iter unwrap borrow default new init reset main setup name type id value key code message data handler next done emit on off use listen values items size length contains has equals toString hashCode format print println log info error warn debug warning exception open close read write send run start stop next then catch finally call apply bind test match exec execute save load copy sort index count includes indexOf slice concat some every encode decode strip lower upper startswith endswith json text status parse stringify resolve reject of from stream collect isEmpty isPresent orElse build builder'.split(' '));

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
    const text = fs.readFileSync(this.abs(rel), 'utf8').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
    return text;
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
    // Names we do not recognise: look inside once. Anything that is text stays.
    this.looked ??= new Map();
    found = found.filter((f) => {
      if (!needsLook(f)) return true;
      if (this.looked.has(f)) return this.looked.get(f);
      let ok = false;
      try { const fd = fs.openSync(this.abs(f), 'r'), b = Buffer.alloc(1024); const n = fs.readSync(fd, b, 0, 1024, 0); fs.closeSync(fd); ok = learn(f, b.toString('utf8', 0, n)); } catch { /* unreadable */ }
      this.looked.set(f, ok);
      return ok;
    });
    this.truncated = found.length > MAX_FILES;
    this.allFiles = found.slice(0, MAX_FILES);
    for (const f of this.asked) if (!this.allFiles.includes(f)) this.allFiles.push(f);
    return this.allFiles;
  }
  /** Files git ignores are left out, until someone opens one and asks about it. */
  asked = new Set();
  async include(f) { if (this.files.has(f) || this.asked.has(f) || !isReadable(f)) return; try { if (fs.statSync(this.abs(f)).size > MAX_BYTES) return; } catch { return; } this.asked.add(f); await this.index(); }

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
    settle(rel, text);
    const lang = langOf(rel);
    const data = await withTree(lang, text, (root) => extract(root, rel, lang), rel);
    // Where the grammar tripped over new or unusual syntax, add the functions it lost.
    if (data.broken && !lang.startsWith('any:') && text.length < 300_000) {
      const more = extract(readLoose(text, rel), rel, lang, true), have = data.symbols.filter((s) => s.kind !== 'class');
      const groups = more.symbols.filter((s) => s.kind === 'class' && s.end > s.start && !data.symbols.some((h) => h.kind === 'class' && h.name === s.name));
      const lost = more.symbols.filter((s) => s.kind !== 'class' && s.end > s.start && !have.some((h) => h.name === s.name && Math.abs(h.start - s.start) < 4 || h.start <= s.start && h.end >= s.start));
      for (const s of lost) s.loose = true;
      const ids = new Set(lost.map((s) => s.id));
      for (const g of groups) { g.loose = true; for (const s of data.symbols) if (s.kind === 'function' && !s.container && s.start > g.start && s.end <= g.end) { s.container = g.name; s.kind = 'method'; } }
      data.symbols.push(...groups, ...lost); data.calls = data.calls.filter((c) => !(c.ref && lost.some((s) => s.name === c.name && c.line === s.start))); data.calls = data.calls.filter((c) => c.from || !lost.some((s) => c.line > s.start && c.line <= s.end)); data.calls.push(...more.calls.filter((c) => ids.has(c.from)));
    }
    if (isPage(rel)) data.calls.push(...templateCalls(text));
    this.files.set(rel, { mtime, lang, page: isPage(rel), lines: text.split('\n').length, ...data });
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
    this.links = (this.links ?? 0) + 1;
    this.byName = new Map(); this.lower = new Map(); this.byId = new Map(); this.classes = new Map();
    for (const f of this.files.values()) for (const s of f.symbols) {
      this.byId.set(s.id, s);
      if (s.kind === 'class') push(this.classes, s.name, s);
      if (s.kind !== 'test') { push(this.byName, s.name, s); if (CASELESS.has(f.lang)) push(this.lower, s.name.toLowerCase(), s); }
    }
    this.children = new Map();
    for (const list of this.classes.values()) for (const c of list) for (const p of c.supers ?? []) push(this.children, p, c.name);
    // One function written twice: announced in a class or header, and given its content elsewhere.
    this.same = new Map();
    for (const list of this.byName.values()) if (list.length > 1) for (const s of list) {
      const lang = this.files.get(s.file)?.lang;
      if (lang === 'python') { const full = s.tags.some((t) => /\boverload\b/.test(t)) && list.find((x) => x.file === s.file && x.container === s.container && x.start > s.start && !x.tags.some((t) => /\boverload\b/.test(t))); if (full) this.same.set(s.id, full); continue; } // @overload lines only announce it
      if (!/^(any:(pas|pp|dpr|lpr|sql|pls|plsql|pks|pkb|tps|tpb)|cpp|objc)$/.test(lang) || s.kind === 'class' || !s.container) continue;
      const shape = (x) => x.params.map((p) => (p.type ?? '').toLowerCase()).join();
      const full = list.filter((x) => x.container?.toLowerCase() === s.container.toLowerCase() && x.end - x.start > s.end - s.start && x.end > x.start + 1 && sameFamily(this.files.get(x.file)?.lang, lang) && shape(x) === shape(s)).sort((a, b) => (b.end - b.start) - (a.end - a.start))[0];
      if (full) this.same.set(s.id, full);
    }
    this.unsure = new Map(); this.members = new Map(); this.ups = new Map(); this.unsureRefs = new Map();
    this.callers = new Map(); this.callees = new Map();
    const fileSet = new Set(this.allFiles);
    this.dirs = new Map(); this.mods = new Set([...this.files].flatMap(([p, x]) => x.lang === 'rust' ? [path.posix.basename(p, '.rs'), path.posix.basename(path.posix.dirname(p))] : []));
    // Packages that live in this same repository, by the name other code imports them with.
    this.packages = new Map();
    for (const p of this.allFiles) if (/(^|\/)package\.json$/.test(p)) try { const j = JSON.parse(this.read(p)); if (j.name) this.packages.set(j.name, path.posix.dirname(p)); } catch { /* not valid */ }
    for (const [file, f] of this.files) {
      push(this.dirs, path.posix.dirname(file), file);
      // Mentions that matched nothing last time get another chance after an edit.
      if (f.unlinked) { f.calls.push(...f.unlinked); f.unlinked = null; }
      for (const t of f.types) if (t.via) t.type = undefined;
    }
    for (const [file, f] of this.files) {
      for (const i of f.imports) i.target = this.#resolveImport(file, f.lang, i, fileSet);
      for (const c of f.calls) {
        c.file = file; c.checked = false;
        const r = this.#overload(this.#resolve(file, f, c), c);
        if (r && this.same.size) for (const x of r) x.s = this.same.get(x.s.id) ?? x.s;
        c.to = r?.map((x) => x.s.id) ?? null;
        c.sure = r?.[0]?.sure ?? false;
        if (c.ref) c.how = r?.[0] && r[0].s.kind === 'class' ? 'type' : /^(ruby|any:cr)$/.test(f.lang) ? null : 'value'; // in Ruby a bare name runs the method
        if (!r && !c.ref && !c.local) push(this.unsure, c.name, c);
        if (!r && c.ref && c.recv && f.lang === 'python') push(this.unsureRefs, c.name, c);
        if (r) for (const { s } of r) if (s.id !== c.from || c.recv && !r[0].sure) push(this.callers, s.id, c);
        if (c.from) push(this.callees, c.from, c);
        if (c.ref && !r) (f.dead ??= new Set()).add(c);
      }
      if (f.dead) { f.calls = f.calls.filter((c) => !f.dead.has(c)); f.unlinked = [...(f.unlinked ?? []), ...f.dead]; f.dead = null; }
    }
  }

  /** Somebody who knows for certain (the editor) says where this call goes. `ids` is empty when it leaves this codebase. */
  relink(c, ids, sure = ids.length === 1) {
    for (const id of c.to ?? []) { const l = this.callers.get(id); if (l) this.callers.set(id, l.filter((x) => x !== c)); }
    for (const m of [this.unsure, this.unsureRefs]) { const l = m.get(c.name); if (l) m.set(c.name, l.filter((x) => x !== c)); }
    c.to = ids.length ? ids : null; c.sure = ids.length ? sure : false; c.checked = true;
    if (c.ref) c.how = ids.length && this.byId.get(ids[0])?.kind === 'class' ? 'type' : c.how ?? 'value';
    for (const id of ids) if (id !== c.from || c.recv) push(this.callers, id, c);
  }
  /** A class that is called or built means its constructor, when it has one. */
  built(s) { return this.#ctor([{ s, sure: true }])[0].s; }
  /** The same method in the parents and interfaces of this one's class. */
  above(id) { const s = this.byId.get(id), out = new Set(); if (s?.container) { const up = (k, d) => { if (d < 4) for (const c of this.classes.get(k) ?? []) for (const p of c.supers ?? []) { for (const m of this.byName.get(s.name) ?? []) if (m.container === p) out.add(m.id); up(p, d + 1); } }; up(s.container, 0); } return out; }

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
      if (this.packages.has(imp.module)) { imp.pkg = this.packages.get(imp.module); return null; }
      for (const [name, at] of this.packages) if (imp.module.startsWith(`${name}/`)) { const sub = imp.module.slice(name.length + 1); const r = hit(path.posix.join(at, 'src', sub)) ?? hit(path.posix.join(at, sub)); if (r) return r; }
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
    if (lang === 'go') { const seg = imp.module.replace(/^\w+\s+/, '').split('/').pop(); imp.dir = [...this.dirs.keys()].filter((d) => d === seg || d.endsWith(`/${seg}`)).sort((a, b) => overlap(imp.module, b) - overlap(imp.module, a))[0] ?? null; return null; }
    if (lang === 'java') return this.classes.get(imp.module.split('.').pop())?.find((c) => c.file.endsWith(`${imp.module.replace(/\./g, '/')}.java`))?.file ?? null;
    return null;
  }

  typeOf(f, name, at) {
    const hit = f.types.filter((t) => t.name === name && t.start <= at && at <= t.end).sort((a, b) => (a.end - a.start) - (b.end - b.start))[0];
    if (!hit) return null;
    if (hit.via && hit.type === undefined) { hit.type = null; hit.type = this.#returnType(hit.via, hit.file, f, hit.recv); }
    return hit.type;
  }
  /** x = makeRepo(): the type is whatever makeRepo says it returns. */
  #returnType(name, file, f, recv) {
    let makers = (this.byName.get(name) ?? []).filter((s) => s.returns && s.kind !== 'class' && sameFamily(this.files.get(s.file)?.lang, f.lang));
    if (makers.length > 1 && recv) { const dir = makers.filter((s) => path.posix.dirname(s.file).split('/').pop() === recv || s.container === recv); if (dir.length) makers = dir; }
    if (makers.length > 1 && !recv) { const home = f.imports.map((i) => i.target); const close = makers.filter((s) => this.symbolsIn(s.file) === f.symbols || home.includes(s.file)); if (close.length) makers = close; else { const mine = path.posix.dirname(f.symbols[0]?.file ?? ''); const same = makers.filter((s) => path.posix.dirname(s.file) === mine); if (same.length) makers = same; } }
    const names = new Set(makers.map((s) => s.returns.replace(/^\(?\s*[*&]*/, '').replace(/^(?:\w+(?:::|\.))*(Promise|Optional|Result|Task|Future|Option|Box|Arc|Rc|Awaitable|ActionResult|ResponseEntity)<\s*/, '').replace(/^["']|["']$/g, '').replace(/^.*?(\w+)\s*([,<)>[\]? ].*)?$/s, '$1')));
    return names.size === 1 ? [...names][0] : null;
  }

  /** Methods called `name` on class `cls`, its parents, or (for interfaces) its implementations. */
  #member(cls, name) {
    const all = this.byName.get(name);
    if (!all) return [];
    const key = `${cls}\n${name}`, had = this.members.get(key);
    if (had) return had;
    this.members.set(key, []); // a class that is, through a mistake, its own parent
    let own = all.filter((s) => s.container === cls);
    if (!own.length) for (const p of new Set((this.classes.get(cls) ?? []).flatMap((c) => c.supers ?? []))) { own = this.#member(p, name); if (own.length) break; }
    this.members.set(key, own);
    return own;
  }

  /** Of several things with one name, the one this file most likely means: same file, imported, same folder, then the only one there is. */
  #nearest(list, file, f) {
    if (!list.length) return null;
    // A declaration and its body, or a few overloads, in one file count once.
    if (list.length > 1) { const best = new Map(); for (const s of list) { const o = best.get(s.file); if (!o || (s.end - s.start) > (o.end - o.start) || o.start === o.end) best.set(s.file, s); } if (best.size < list.length) list = [...best.values()]; }
    const here = list.filter((s) => s.file === file);
    if (here.length) return [here.at(-1), true];
    // Real code does not call into tests.
    if (!isTestFile(file)) { list = list.filter((s) => !isTestFile(s.file) && !s.inTest); if (!list.length) return null; }
    const targets = new Set(f.imports.map((i) => i.target).filter(Boolean));
    const imported = list.filter((s) => targets.has(s.file));
    if (imported.length === 1) return [imported[0], true];
    const dir = path.posix.dirname(file), near = list.filter((s) => path.posix.dirname(s.file) === dir);
    if (near.length === 1) return [near[0], list.length === 1 || SAME_FOLDER.has(f.lang)];
    if (list.length > 40) return null; // a name this common says nothing
    const named = list.filter((s) => f.imports.some((i) => mentions(i.module, s)));
    if (named.length === 1) return [named[0], true];
    return list.length === 1 ? [list[0], false] : null;
  }

  /** Where `name` really lives when a file only passes it on: `export { x } from './y'`, `from .y import x`. */
  #follow(file, name, depth = 0) {
    const f = this.files.get(file);
    if (!f || depth > 5) return null;
    const own = f.symbols.find((s) => s.name === name && s.kind !== 'method' && s.kind !== 'test');
    if (own) return own;
    for (const i of f.imports) {
      const n = i.names.find((x) => x.alias === name) ?? (i.names.some((x) => x.alias === '*') ? { name } : null);
      if (!n) continue;
      const t = i.target ?? (i.pkg && this.#entry(i.pkg));
      const r = t && t !== file ? this.#follow(t, n.name === 'default' ? name : n.name, depth + 1) : null;
      if (r) return r;
    }
    return null;
  }
  #entry(dir) { return ['src/index.ts', 'src/index.tsx', 'src/index.js', 'src/index.mjs', 'index.ts', 'index.js', 'lib/index.js', 'src/main.ts'].map((x) => (dir === '.' ? x : `${dir}/${x}`)).find((x) => this.files.has(x)) ?? null; }

  /** Type of `a.b.c`, following fields from class to class. */
  #typeOfPath(f, pathText, at, home) {
    const parts = pathText.split(/\.|->/).map((x) => x.trim());
    let t = this.typeOf(f, parts[0], at) ?? (this.classes.has(parts[0]) ? parts[0] : null);
    const own = !t && home && this.classes.has(home) ? (t = home, parts) : parts.slice(1);
    for (const p of own) {
      if (!t) return null;
      let next = null;
      const seen = new Set(), look = (cls) => { if (next || seen.has(cls)) return; seen.add(cls); for (const c of this.classes.get(cls) ?? []) { const g = this.files.get(c.file); next ??= g?.types.find((x) => x.name === p && x.type && (x.of ? x.of === cls : x.start === 0 || (x.start >= c.start && x.end <= c.end)))?.type ?? null; for (const s of c.supers ?? []) look(s); } };
      look(t);
      t = next;
    }
    return t;
  }

  #related(list) { // are these methods one method and its overrides?
    const up = (c) => {
      let r = this.ups.get(c);
      if (r) return r;
      this.ups.set(c, r = new Set([c]));
      let ring = [c];
      for (let d = 0; d < 5 && ring.length; d++) { const next = []; for (const x of ring) for (const k of this.classes.get(x) ?? []) for (const s of k.supers ?? []) if (!r.has(s)) { r.add(s); next.push(s); } ring = next; }
      return r;
    };
    const sets = list.map((s) => up(s.container));
    return list.every((s, i) => i === 0 || [...sets[i]].some((c) => sets[0].has(c)));
  }

  #resolve(file, f, c) {
    if (c.name === 'new' && !c.ref && /^(ruby|any:cr)$/.test(f.lang)) { // Ruby: Thing.new, new inside a class
      const name = !c.recv || /^(self|self\.class)$/.test(c.recv) ? this.byId.get(c.from)?.container : c.recv.split('::').pop();
      const list = (this.classes.get(name) ?? []).filter((s) => sameFamily(this.files.get(s.file)?.lang, f.lang) && (isTestFile(file) || !isTestFile(s.file)));
      const r = list.length && this.#nearest(list, file, f);
      return r ? this.#ctor([{ s: r[0], sure: r[1] }]) : null;
    }
    if (c.name === 'super' && !c.recv && !c.ref) { // super(...) runs the constructor of the parent
      const mine = this.byId.get(c.from)?.container, up = (this.classes.get(mine) ?? []).find((k) => k.file === file)?.supers?.[0];
      const r = up && this.#nearest((this.classes.get(up) ?? []).filter((s) => sameFamily(this.files.get(s.file)?.lang, f.lang)), file, f), t = r && this.#ctor([{ s: r[0], sure: r[1] }]);
      return t && t[0].s.kind !== 'class' ? t : null;
    }
    if (c.ref && !c.recv && /^(swift|kotlin|csharp)$/.test(f.lang) && f.types.some((t) => t.name === c.name)) return null; // a field of that name
    const r = this.#lookup(file, f, c);
    if (r?.length === 1) { // several of one name in one file: a function made inside the caller, or the get half of a get/set pair
      const s = r[0].s, me = this.byId.get(c.from), set = (this.byName.get(s.name) ?? []).filter((x) => x.file === s.file && x.kind === s.kind && x.container === s.container);
      if (set.length > 1) {
        const inner = me && me.file === s.file && !c.recv ? set.filter((x) => x.start > me.start && x.end <= me.end) : [], get = c.ref ? set.filter((x) => /(^|\s)get\s/.test(x.signature)) : [];
        const t = inner.length === 1 ? inner[0] : get.length === 1 ? get[0] : null; if (t) r[0].s = t;
      }
    }
    return r && !c.ref && !c.jsx && r[0].s.kind === 'class' ? this.#ctor(r) : r;
  }
  #lookup(file, f, c) {
    if (c.local) return null;
    const wrap = (list, sure) => list.length ? list.map((s) => ({ s, sure })) : null;
    const near = (all) => { const main = all.filter((s) => !(s.kind === 'class' && EXTENSION.test(s.signature))), list = main.length ? main : all; const r = this.#nearest(list, file, f); return r ? wrap([r[0]], r[1]) : null; };
    const inTest = isTestFile(file) || (c.from && (this.byId.get(c.from)?.inTest || this.byId.get(c.from)?.isTest));
    const family = (s) => !(c.ref && s.kind !== 'class' && s.name === s.container) && sameFamily(this.files.get(s.file)?.lang, f.lang) && (!s.hidden || s.file === file || f.lang === 'cpp' || f.lang === 'csharp' && f.symbols.some((k) => k.kind === 'class' && k.name === s.container)) && (inTest || !isTestFile(s.file) && !s.inTest);
    const scripted = /javascript|typescript|tsx|python/.test(f.lang);
    const viaImport = (imp, real) => { const t = imp.target ?? (imp.pkg && this.#entry(imp.pkg)); const r = t && this.#follow(t, real); return r ? wrap([r], true) : null; };
    if (c.isNew || c.jsx) {
      const imp = scripted && f.imports.find((i) => i.names.some((n) => n.alias === c.name));
      if (imp) { const real = imp.names.find((n) => n.alias === c.name).name; const r = viaImport(imp, real === 'default' ? c.name : real); if (r) return this.#ctor(r); if (!imp.target && !imp.pkg) return null; }
    }
    if (c.isNew) {
      const pick = near((this.classes.get(c.name) ?? []).filter(family));
      return pick ? this.#ctor(pick) : null;
    }
    const byCase = CASELESS.has(f.lang) ? this.lower?.get(c.name.toLowerCase()) : null;
    const all = (this.byName.get(c.name) ?? byCase ?? this.byName.get(c.name.replace(/^[$@]/, '')) ?? []).filter(family).filter((s) => !(c.ref && s.kind !== 'class' && s.name === s.container)); // naming a type does not build one
    if (!all.length) return null;
    const ext = f.lang === 'csharp' && c.recv && !c.ref ? all.filter((s) => /\(\s*this\s/.test(s.signature)) : []; // C# extension methods
    const viaExt = () => ext.length && new Set(ext.map((s) => s.container)).size === 1 && c.argc != null ? wrap(ext.slice(0, 1), false) : null;
    const from = c.from && this.byId.get(c.from);
    const self = /^(\$?this|self|@?self|cls|Self|static|super\(\)|super|parent|Me|base)$/;
    const recv = c.recv?.replace(/^(\$?this|self|@)(\.|->|:|(?=\w))/, '').replace(/[?!]$/, '').replace(/^\$/, '').replace(/^\((.+)\)$/, '$1').replace(/^[*&]+/, '').replace(/\?\./g, '.');
    const odd = /[a-z0-9][A-Z]|\w_\w/.test(c.name) && c.name.length >= 8 && !isCommon(c.name); // a name unusual enough to stand on its own

    if (!c.recv || self.test(c.recv)) {
      // A function inside a method still belongs to that method's class.
      let home = from?.container ?? (from?.kind === 'class' ? from.name : null);
      if (home && /^(super(\(\))?|parent|base)$/.test(c.recv ?? '')) { const ups = [...new Set((this.classes.get(home) ?? []).flatMap((k) => k.supers ?? []))].flatMap((p) => this.#member(p, c.name)).filter(family); const r = near(ups); return r ? wrap([r[0].s], true) : null; }
      if (home) { const m = this.#member(home, c.name).filter(family); if (m.length && (c.recv || !EXPLICIT_SELF.has(f.lang))) { const same = m.filter((s) => s.file === file); return wrap(same.length ? same.slice(-1) : m.slice(0, 1), true); } }
      if (c.recv) { const mates = all.filter((s) => s.kind === 'method' && s.container === home); if (mates.length) return near(mates); const kids = home ? all.filter((s) => (this.children.get(home) ?? []).includes(s.container)) : []; return kids.length === 1 ? wrap(kids, false) : null; }
      const imp = f.imports.find((i) => i.names.some((n) => n.alias === c.name));
      if (imp && scripted) {
        const real = imp.names.find((n) => n.alias === c.name).name;
        if (!imp.target && !imp.pkg) return null; // comes from a library
        const r = viaImport(imp, real === 'default' ? c.name : real);
        if (r) return r;
        const t = imp.target ?? '', list = real === 'default' || real === '*' ? this.symbolsIn(t).filter((s) => s.kind === 'function') : [];
        if (list.length === 1) return wrap(list, true); // module.exports = function () {...}
        const only = all.filter((s) => s.kind !== 'method');
        return only.length === 1 ? wrap(only, false) : null;
      }
      const free = all.filter((s) => s.kind !== 'method' || (!EXPLICIT_SELF.has(f.lang) && s.container === home));
      const r = near(free);
      if (!r) return null;
      if (!r[0].sure && (isCommon(c.name) || c.ref)) return null;
      if (scripted && r[0].s.file !== file) {
        const star = f.imports.find((i) => i.names.some((n) => n.alias === '*') && i.target);
        if (star) { const s = this.#follow(star.target, c.name); if (s) return wrap([s], true); }
        return f.page && !c.ref ? wrap([r[0].s], false) : null; // these languages cannot see other files without an import
      }
      return r;
    }

    // Something on the left: work out what it is.
    const first = /^[\w$]+/.exec(recv)?.[0], imp = first && f.imports.find((i) => i.names.some((n) => n.alias === first || (i.module === first)));
    if (/^[\w$.]+$|^[\w$]+(->[\w$]+)+$/.test(recv)) {
      const type = this.#typeOfPath(f, recv, c.line, from?.container);
      if (type) {
        const m = this.#member(type, c.name).filter(family);
        if (m.length) { const r = near(m); return wrap([r ? r[0].s : m[0]], true); }
        // The type is known and it is not one of ours, so this is somebody else's method.
        const ours = this.classes.get(type);
        if (f.lang === 'go' && !c.ref && ours?.some((k) => /\binterface\b/.test(k.signature))) { const l = all.filter((s) => s.kind === 'method' && s.params.length === (c.argc ?? s.params.length)); return l.length && l.length < 7 ? wrap(l, false) : null; }
        if (!ours || !ours.some((k) => k.isInterface || k.supers?.length)) return viaExt();
      }
    }
    if (imp) {
      if (imp.dir) return near(all.filter((s) => path.posix.dirname(s.file) === imp.dir && s.kind !== 'method')) ;
      if (scripted) {
        let t = imp.target ?? (imp.pkg && this.#entry(imp.pkg));
        const rest = recv.split('.').slice(1);
        if (f.lang === 'python' && rest.length && t) { const base = path.posix.dirname(t), p = `${base}/${rest.join('/')}`; t = this.files.has(`${p}.py`) ? `${p}.py` : this.files.has(`${p}/__init__.py`) ? `${p}/__init__.py` : null; }
        const n = imp.names.find((x) => x.alias === first);
        if (t && (n?.name === '*' || n?.whole || n?.name === 'default' || f.lang === 'python')) {
          const viaName = n && n.name !== '*' && f.lang === 'python' && !rest.length ? [`${path.posix.dirname(t)}/${n.name}.py`, `${t.replace(/\.py$/, '')}/${n.name}.py`].find((x) => this.files.has(x)) : null;
          const s = this.#follow(viaName ?? t, c.name) ?? this.symbolsIn(t).find((x) => x.name === c.name);
          if (s) return wrap([s], true);
        }
        if (!t) return null; // a library
      } else if (f.lang === 'go') return null;
    }
    if (f.lang === 'rust' && /::/.test(recv) && /^[\w:]+$/.test(recv)) { const m = recv.split('::').pop(); if (!/^(self|super|crate|Self)$/.test(m) && !this.classes.has(m) && !this.mods.has(m)) return null; }
    const tail = recv.split(/::|\.|->|\//).filter(Boolean).pop() ?? recv;
    if (/^[\w$:./\\]+$/.test(recv)) {
      // module.function: a file, folder or object of that name holds it.
      const own = scripted && !imp ? all.filter((s) => s.container && s.container !== tail && s.container.toLowerCase() === tail.toLowerCase()) : []; // dateTime.x() and a class DateTime
      if (own.length === 1) return wrap(own, false);
      const mod = all.filter((s) => s.container === tail || (s.kind !== 'method' && (path.posix.basename(s.file).replace(/\.\w+$/, '').toLowerCase() === tail.toLowerCase() || path.posix.dirname(s.file).split('/').pop()?.toLowerCase() === tail.toLowerCase())));
      if (mod.length) { const r = near(mod); if (r) { if (r[0].s.file !== file && r[0].s.container === tail && !this.classes.has(tail)) r[0].sure = false; return r; } }
    }
    const chained = /^(?:new\s+|await\s+)?([A-Z]\w*)\s*[({]/.exec(recv)?.[1] ?? /(?:^|[.:])([A-Z]\w*)(?:<[^>]*>)?$/.exec(recv)?.[1];
    if (chained && this.classes.has(chained)) { const r = near(this.#member(chained, c.name).filter(family)); return r ? wrap([r[0].s], true) : null; }
    const made = /(?:^|[.:])(\w+)\([^()]*\)$/.exec(recv)?.[1]; // make().save()
    if (made) { const t = this.#returnType(made, file, f); if (t && this.classes.has(t)) { const r = near(this.#member(t, c.name).filter(family)); if (r) return wrap([r[0].s], true); } }
    if (c.ref) return null;
    { const x = viaExt(); if (x) return x; }
    const methods = all.filter((s) => s.kind === 'method');
    if (methods.length && !isCommon(c.name)) {
      // `orderRepo.save()` and a class called OrderRepo belong together.
      const like = methods.filter((s) => { const k = s.container?.toLowerCase() ?? '', r = tail.toLowerCase().replace(/_/g, ''); return r.length > 2 && (k === r || k.endsWith(r) || r.endsWith(k)); });
      if (like.length === 1) return wrap(like, false);
      if (odd && methods.length > 1 && methods.every((s) => s.container === methods[0].container && s.params.length === methods[0].params.length)) { const r = this.#nearest(methods, file, f); return wrap([r ? r[0] : methods[0]], false); }
      if (odd && (methods.length === 1 || (methods.length < 6 && this.#related(methods)))) return wrap(methods.slice(0, 1), false);
    }
    const free = all.filter((s) => s.kind === 'function');
    return odd && free.length === 1 && /^[a-z_][\w:]*$/.test(recv) && !scripted ? wrap(free, false) : null;
  }
  /** Several functions with one name: pick by how many values are passed, then by the kind of the first one. */
  #overload(r, c) {
    if (!r || c.ref || c.jsx || c.argc == null) return r;
    const s = r[0].s, set = (this.byName.get(s.name) ?? []).filter((x) => x.container === s.container && x.kind === s.kind && (x.file === s.file || (x.container && this.files.get(x.file)?.lang === this.files.get(s.file)?.lang)));
    const room = (x) => { const p = x.params.slice(/\(\s*this\s/.test(x.signature) && c.recv ? 1 : 0), rest = p.some((q) => /^(\.\.\.|\*)/.test(q.name) || /\.\.\.|vararg|^params\b|\*$/.test(q.type ?? '')) || /\.\.\.|\bvararg\b|\bparams\s/.test(x.signature); return [p.filter((q) => !q.optional).length, rest ? 99 : p.length]; };
    const f0 = this.files.get(s.file)?.lang;
    if (s.container && /^(swift|java|kotlin|csharp|dart|scala|any:pas)$/.test(f0)) { // overloads can also come from a parent
      const seen = new Set([s.container]), up = (cls, d) => { if (d < 5) for (const k of this.classes.get(cls) ?? []) for (const p of k.supers ?? []) if (!seen.has(p)) { seen.add(p); for (const m of this.byName.get(s.name) ?? []) if (m.container === p && m.kind === s.kind && !set.some((x) => sameShape(x, m))) set.push(m); up(p, d + 1); } };
      up(s.container, 0);
    }
    if (f0 === 'swift' && c.labels && set.length > 1) {
      const l = set.filter((x) => labelsFit(c.labels, x)); if (l.length) return [{ s: l.find((x) => x.id === s.id) ?? l[0], sure: r[0].sure && l.length === 1 }];
    }
    if (set.length < 2) {
      if (!r[0].sure && STRICT.has(this.files.get(s.file)?.lang)) { const [, hi] = room(s); if (c.argc > hi) return null; } // a guess that cannot even take these values
      return r;
    }
    let fit = set.filter((x) => { const [lo, hi] = room(x); return c.argc >= lo && c.argc <= hi; });
    const args = c.args.replace(/^\(|\)$/g, '').trim();
    if (fit.length > 1) { const labels = [...args.matchAll(/(?:^|,)\s*(\w+)\s*:/g)].map((m) => m[1]); if (labels.length) { const l = fit.filter((x) => labels.every((n) => new RegExp(`\\b${n}\\b`).test(x.signature))); if (l.length) fit = l; } }
    if (fit.length > 1 && args) { const kind = /^["'`]/.test(args) ? /string|str|char/i : /^-?\d+\s*(,|$)/.test(args) ? /int|long|number|short|byte/i : /^(true|false)\b/.test(args) ? /bool/i : null; if (kind) { const l = fit.filter((x) => kind.test(x.params[0]?.type ?? '')); if (l.length) fit = l; } }
    if (fit.length > 1 && f0 === 'csharp') { const gen = (x) => new RegExp(`\\b${x.name}\\s*<`).test(x.signature), l = fit.filter((x) => { if (c.generic) return gen(x); const own = new RegExp(`\\b${x.name}\\s*<([^>()]*)>`).exec(x.signature)?.[1].split(',').map((t) => t.trim()); return !own || x.params.some((p) => own.some((t) => new RegExp(`\\b${t}\\b`).test(p.type ?? ''))); }); if (l.length) fit = l; }
    if (fit.length > 1 && c.argNames?.some(Boolean)) { // an input passed on as it is has the same type on both sides
      const me = this.byId.get(c.from), flat = (t) => (t ?? '').replace(/[\s?]/g, ''), here = this.files.get(c.file), ty = c.argNames.map((n) => n && (n.startsWith('new ') ? n.slice(4) : flat(me?.params.find((p) => p.name === n)?.type) || this.typeOf(here, n, c.line)));
      if (ty.some(Boolean)) { const score = (x) => { const ps = x.params.slice(/\(\s*this\s/.test(x.signature) && c.recv ? 1 : 0); let n = 0; ty.forEach((t, i) => { if (t && ps[i]) n += this.#fits(t, flat(ps[i].type)) ? 1 : -1; }); return n; }; const best = Math.max(...fit.map(score)); fit = fit.filter((x) => score(x) === best); }
    }
    if (fit.length > 1) { const f = this.files.get(c.file), w = /^(\w+)\s*(,|$)/.exec(args)?.[1], t = w && this.typeOf(f, w, c.line); if (t) { const l = fit.filter((x) => (x.params[0]?.type ?? '').includes(t)); if (l.length) fit = l; } }
    if (!fit.length) return [{ s, sure: false }];
    // Still several: say "likely" for each of them, the first guess first.
    const first = fit.find((x) => x.id === s.id) ?? fit[0];
    return [first, ...fit.filter((x) => x !== first).slice(0, 5)].map((x) => ({ s: x, sure: r[0].sure && fit.length === 1 }));
  }
  /** May a value of type t be given where type p is asked for? */
  #fits(t, p) {
    if (t === p) return true;
    const bare = (x) => x.replace(/<.*$/, ''), a = bare(t), b = bare(p);
    if (a === b) return !/</.test(t) || !/</.test(p);
    const seen = new Set([a]); let ring = [a];
    for (let d = 0; d < 5 && ring.length; d++) { ring = ring.flatMap((x) => (this.classes.get(x) ?? []).flatMap((k) => k.supers ?? [])).filter((x) => !seen.has(x) && seen.add(x)); if (seen.has(b)) return true; }
    return false;
  }
  #ctor(pick) { const k = pick[0].s; if (k.kind !== 'class') return pick; const m = this.symbolsIn(k.file).filter((s) => s.kind === 'method' && s.start >= k.start && s.end <= k.end && s.container === k.name && (s.name === k.name || CTOR.test(s.name))); return m.length ? [{ s: m[0], sure: pick[0].sure }] : pick; }

  /** Direct callers, counting calls made through an interface or parent class this method implements. */
  callersOf(id) {
    id = this.same.get(id)?.id ?? id;
    const s = this.byId.get(id);
    if (!s) return [];
    const ids = new Set([id]);
    if (s.container && !(CTOR.test(s.name) || s.name === s.container)) {
      const up = (cls, d = 0) => { if (d < 4) for (const c of this.classes.get(cls) ?? []) for (const p of c.supers ?? []) { for (const m of this.byName.get(s.name) ?? []) if (m.container === p && sameShape(m, s)) ids.add(m.id); up(p, d + 1); } };
      up(s.container);
    }
    if (s.kind === 'class') for (const m of this.symbolsIn(s.file)) if (m.container === s.name && m.kind === 'method' && (m.name === s.name || CTOR.test(m.name))) ids.add(m.id);
    const seen = new Set();
    return [...ids].flatMap((i) => (this.callers.get(i) ?? []).map((c) => ({ ...c, via: i === id ? null : this.byId.get(i)?.container })))
      .map((c) => { if (!c.via) return c; const many = (this.children.get(c.via) ?? []).length > 1; return many ? { ...c, sure: false } : c; }) // goes to whichever version is in use
      .filter((c) => { const k = `${c.file}:${c.line}:${c.from}`; return seen.has(k) ? false : seen.add(k); });
  }

  /** Places that call something with this name, where it cannot be told which one is meant. Better to say so than to stay silent. */
  maybeCallers(id) {
    id = this.same.get(id)?.id ?? id;
    const s = this.byId.get(id);
    if (!s || s.kind === 'class' || s.isTest) return [];
    const lang = this.files.get(s.file)?.lang, room = s.params.length + (/\.\.\.|vararg|params |\*/.test(s.signature) ? 99 : 0);
    const reads = s.tags.some((t) => /property|getter/.test(t)) ? this.unsureRefs.get(s.name) ?? [] : [];
    const theirs = (c) => /^(ruby|python|java|kotlin|swift|php|dart|scala)$/.test(lang) && /^(::|\\)?[A-Z]\w*$/.test(c.recv ?? '') && !this.classes.has(c.recv.replace(/^\W+/, '')); // Time.at: a class that is not ours
    return [...(this.unsure.get(s.name) ?? []), ...reads].filter((c) => !theirs(c) && sameFamily(this.files.get(c.file)?.lang, lang) && (!s.hidden || c.file === s.file) && (c.recv || s.kind !== 'method' || !EXPLICIT_SELF.has(lang)) && !(c.recv && s.kind !== 'method' && !s.container && /javascript|typescript|tsx/.test(lang)) && !(STRICT.has(lang) && c.argc != null && c.argc > room));
  }

  /** The other way round: functions of ours that an unresolved call could mean. */
  maybeTargets(c) {
    if (c.local || c.ref || isCommon(c.name)) return [];
    const lang = this.files.get(c.file)?.lang, test = isTestFile(c.file);
    return (this.byName.get(c.name) ?? []).filter((s) => sameFamily(this.files.get(s.file)?.lang, lang) && (test || !isTestFile(s.file)) && (s.kind !== 'class') && this.maybeCallers(s.id).includes(c));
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
    id = this.same.get(id)?.id ?? id;
    const s = this.byId.get(id);
    if (!s) return [];
    const out = new Map(), helpers = new Map();
    const start = s.kind === 'class' ? [s, ...this.symbolsIn(s.file).filter((m) => m.container === s.name)].map((x) => x.id) : [id];
    let ring = start.map((i) => ({ id: i, via: [] }));
    const seen = new Set(start);
    for (let hop = 0, extra = 0; hop < 3 + extra && ring.length; hop++) {
      const next = [];
      for (const { id: cur, via: via0 } of ring) for (const c of this.callersOf(cur)) {
        if (c.how === 'type') continue;
        if (c.via && (this.children.get(c.via) ?? []).length > 6) continue; // one of many versions: says nothing about this one
        const via = c.via ? [...via0, `any ${c.via}`] : via0;
        const from = c.from && this.byId.get(c.from);
        if (!from && isTestFile(c.file)) { const k = `${c.file}#top`; if (!seen.has(k)) { seen.add(k); out.set(k, { name: path.posix.basename(c.file), file: c.file, line: c.line, hop, via, inputs: hop === 0 && !c.via && c.args ? [c.args] : [], checked: hop === 0 && !c.via && !!c.checked }); } continue; }
        if (!from || seen.has(from.id)) { if (from?.isTest && out.has(from.id) && out.get(from.id).hop === hop) if (c.args && !c.via) out.get(from.id).inputs.push(c.args); continue; }
        seen.add(from.id);
        const inside = !from.isTest && isTestFile(from.file) && c.how !== 'value'; // a helper: look for the tests that use it
        if (inside && !extra) extra = 1; // a helper in the tests does not use up a step
        if (inside) next.push({ id: from.id, via: [...via, from.name] });
        if (from.isTest || inside) (inside ? helpers : out).set(from.id, { name: from.name, file: from.file, line: from.start, hop, via, inputs: hop === 0 && !c.via && c.args ? [c.args] : [], checked: hop === 0 && !c.via && !!c.checked });
        else if (!isTestFile(from.file) || hop === 0 || from.inTest) next.push({ id: from.id, via: [...via, from.name] });
      }
      ring = next.slice(0, 200);
    }
    return [...(out.size ? out : helpers).values()].sort((a, b) => a.hop - b.hop);
  }

  symbolsIn(file) { return this.files.get(file)?.symbols ?? []; }
  /** Smallest symbol that encloses the lines. */
  symbolAt(file, start, end = start) {
    return this.symbolsIn(file).filter((s) => s.start <= start && s.end >= end).sort((a, b) => (a.end - a.start) - (b.end - b.start))[0] ?? null;
  }
  find(query) {
    const parts = query.split(/\.|::|#|->/).filter(Boolean), [c, n] = parts.length > 1 ? parts.slice(-2) : [null, query];
    return (this.byName?.get(n) ?? []).filter((s) => !c || s.container === c);
  }
}

// Folders act as one unit in these languages: files next to each other see each other's names.
const SAME_FOLDER = new Set(['go', 'java', 'kotlin', 'scala', 'groovy', 'swift', 'csharp', 'terraform', 'cpp', 'php', 'ruby']);
// Languages where passing too many values is an error.
const STRICT = new Set(['java', 'kotlin', 'swift', 'csharp', 'go', 'rust', 'dart', 'scala', 'cpp', 'typescript', 'tsx', 'python', 'haskell', 'zig']);
const CASELESS = new Set(['fortran', 'ada', 'powershell', 'nim', 'any:sql', 'any:pls', 'any:pkb', 'any:pks', 'any:plsql', 'any:pas', 'any:pp', 'any:dpr', 'any:cob', 'any:cbl', 'any:cpy', 'any:vb', 'any:bas', 'any:vbs', 'any:f', 'any:for', 'any:abap', 'any:cls']);
const cache = new Map();
const mentions = (mod, s) => { const k = `${mod}\n${s.file}\n${s.name}`; let r = cache.get(k); if (r === undefined) { if (cache.size > 200000) cache.clear(); cache.set(k, r = mentions0(mod, s)); } return r; };
const mentions0 = (mod, s) => { const m = mod.replace(/["';{}*]/g, '').replace(/(::|\\|->|\.)/g, '/').replace(/\/+$/, ''), f = s.file.replace(/\.\w+$/, ''); return m.length > 1 && (f === m || f.endsWith(`/${m}`) || f.endsWith(`/${m.split('/').slice(0, -1).join('/')}`) && m.endsWith(`/${s.name}`) || m.endsWith(`/${path.posix.basename(f)}`) || m === path.posix.basename(f)); };
const overlap = (a, b) => { const x = a.split('/').reverse(), y = b.split('/').reverse(); let i = 0; while (i < x.length && x[i] === y[i]) i++; return i; };
const isScriptPage = (f) => f.page;
/** Names used in the page itself: @click="save", on:click={save}, onclick="save()", {{ total() }}. */
function templateCalls(text) {
  const out = [];
  const page = text.replace(/<(script|style)\b[^>]*>[^]*?<\/\1>/gi, (m) => m.replace(/[^\n]/g, ' '));
  let seen = 0, row = 1; // matches come in order, so count lines as we go
  const at = (i) => { for (; seen < i; seen++) if (page[seen] === '\n') row++; return row; };
  for (const m of page.matchAll(/(?:@[\w.:-]+|v-[\w:.-]+|:[\w-]+|on[a-z:]+|bind:\w+|use:\w+)\s*=\s*(?:"([^"]*)"|'([^']*)'|\{([^}]*)\})|\{\{?([^{}]+)\}?\}/g)) for (const n of (m[1] ?? m[2] ?? m[3] ?? m[4]).matchAll(/(?<![.\w$])([A-Za-z_$][\w$]*)\s*(\()?/g)) out.push({ name: n[1], recv: null, line: at(m.index), endLine: at(m.index), from: null, args: n[2] ? '()' : '', ref: !n[2] });
  return out;
}

for (const w of 'startsWith endsWith substring charAt toLong toInt toString toDouble toFloat isBlank isNotEmpty lastIndexOf toLowerCase toUpperCase toList toArray toMap toSet getOrDefault getOrElse putIfAbsent computeIfAbsent invoke equalsIgnoreCase matches getClass getName getId getValue setValue getKey toFixed hasOwnProperty addEventListener removeEventListener querySelector getElementById preventDefault stopPropagation appendChild getAttribute setAttribute createElement setTimeout clone peek poll offer sum min max average first last any all single skip take select where orderBy groupBy distinct firstOrDefault singleOrDefault toDictionary'.split(' ')) COMMON.add(w);
const CTOR = /^(__init__|__construct|constructor|initialize|init)$/;
const EXTENSION = /^\s*(?:@\w+\s+)*(?:(?:public|private|internal|fileprivate|open)\s+)*extension\b/;
const isCommon = (n) => COMMON.has(n) || COMMON.has(n[0].toLowerCase() + n.slice(1));
const push = (m, k, v) => { const a = m.get(k); if (a) a.push(v); else m.set(k, [v]); };
const groupOf = new Map(FAMILY.flatMap((g, i) => g.map((l) => [l, i])));
const sameFamily = (a, b) => a === b || (groupOf.has(a) && groupOf.get(a) === groupOf.get(b)) || (a?.startsWith('any:') && b?.startsWith('any:') && cfgOf(a).label === cfgOf(b).label);

/** The names a Swift caller has to write: func add(_ image: Image, for request: URLRequest) -> _, for */
const labelsOf = (s) => {
  const t = s.signature, a = t.indexOf('('); let d = 0, from = a + 1; const out = [];
  for (let i = a; i < t.length && a >= 0; i++) { const c = t[i]; if ('([{<'.includes(c)) d++; else if (')]}'.includes(c) || (c === '>' && t[i - 1] !== '-')) { d--; if (!d) { out.push(t.slice(from, i)); break; } } else if (c === ',' && d === 1) { out.push(t.slice(from, i)); from = i + 1; } }
  return out.map((x) => x.trim()).filter(Boolean).map((x) => ({ label: /^(?:@\w+\s+)*(\w+)/.exec(x)?.[1] ?? '_', optional: /=[^=>]/.test(x) }));
};
const labelsFit = (labels, s) => { const ps = labelsOf(s); let i = 0; for (const p of ps) { if (i < labels.length && labels[i] === p.label) i++; else if (!p.optional) return i === labels.length && p === ps.at(-1); } return i === labels.length; };
/** Could these two be the same function, one replacing the other? */
const sameShape = (a, b) => /\.(py|pyi|js|jsx|mjs|cjs|ts|tsx|rb|php)$/.test(a.file) ||  a.params.length === b.params.length && (!/^func\b|\bfunc\s/.test(a.signature) || labelsOf(a).map((x) => x.label).join() === labelsOf(b).map((x) => x.label).join()) || a.params.length !== b.params.length && !(/^(public|private|internal|protected|override|open|fun|func)\b/.test(a.signature) || /\.(java|cs|kt|swift|pas|scala)$/.test(a.file));
