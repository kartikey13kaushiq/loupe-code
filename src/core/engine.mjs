// One entry point for every surface (app, VS Code, MCP): facts first, AI words second.
import path from 'node:path';
import fs from 'node:fs';
import { Workspace } from './workspace.mjs';
import { langOf, labelOf, LANGS, isTestFile } from './langs.mjs';
import { withTree, walk, line, endLine, field, oneLine } from './parser.mjs';
import { describe, describeRange, statementAt } from './plain.mjs';
import { buildFlow, buildFlowFromStatements, flowToMermaid, fitToMermaid } from './flow.mjs';
import { findPitfalls, edgeCases } from './rules.mjs';
import { review } from './review.mjs';
import { buildPrompt, buildOverviewPrompt, MODES } from './prompt.mjs';
import { cacheKey, readCache, writeCache } from './cache.mjs';

export { MODES };

export class Engine {
  constructor(root) { this.ws = new Workspace(root); this.pits = new Map(); }

  async open(onProgress) { await this.ws.index(onProgress); return this; }

  async #fresh(p) {
    const rel = this.ws.safeRel(p);
    if (!this.ws.byName || (!this.ws.virtual.has(rel) && langOf(rel) && this.ws.files.get(rel)?.mtime !== fs.statSync(this.ws.abs(rel)).mtimeMs)) await this.ws.index();
    return rel;
  }

  async pitfalls(p) {
    const rel = await this.#fresh(p);
    const lang = langOf(rel);
    if (!lang) return [];
    const text = this.ws.read(rel);
    const hit = this.pits.get(rel);
    if (hit?.text === text && hit.links === this.ws.byId) return hit.list;
    const list = await withTree(lang, text, (root) => findPitfalls(root, text, lang, { ws: this.ws, file: rel, isTest: isTestFile(rel) }));
    this.pits.set(rel, { text, links: this.ws.byId, list });
    return list;
  }

  /** Everything we can say about some lines without AI. Always available, always the same answer. */
  async facts(p, start = 1, end = start) {
    const file = await this.#fresh(p);
    const { ws } = this;
    const text = ws.read(file);
    const lines = text.split('\n');
    start = Math.floor(Number(start)) || 1; end = Math.floor(Number(end)) || start;
    if (start > end) [start, end] = [end, start];
    start = Math.min(Math.max(1, start), lines.length); end = Math.min(Math.max(start, end), lines.length);
    // Selecting blank lines around code should not change what is explained.
    while (start < end && !lines[start - 1].trim()) start++;
    while (end > start && !lines[end - 1].trim()) end--;

    const lang = langOf(file);
    const base = { file, lang, language: labelOf(file), start, end, total: lines.length, code: lines.slice(start - 1, end).join('\n'), isTestFile: isTestFile(file) };
    const scope = start === end ? 'line' : 'block';
    const empty = { ...base, scope, symbol: null, plain: null, calledBy: [], calls: [], outside: [], needs: [], changes: [], tests: [], pitfalls: [], edgeCases: [], diagrams: {}, flow: null, parsed: false };
    if (!lang || ws.files.get(file)?.error) return empty;

    const inside = ws.symbolAt(file, start, end);
    const picked = ws.symbolsIn(file).filter((s) => s.start >= start && s.end <= end && s.kind !== 'test');
    // The whole function (or its first line) selected means "explain this function".
    const headOf = ws.symbolsIn(file).find((s) => start === end && s.end > s.start && s.kind !== 'test' && this.#headLine(s, lines) === start);
    const symbol = headOf ?? (picked.length === 1 && picked[0].start <= start + 2 ? picked[0] : null) ?? inside ?? null;
    const isWhole = !!symbol && (symbol === headOf || (symbol.start >= start && symbol.end <= end));
    const pitAll = await this.pitfalls(file);

    const tree = await withTree(lang, text, (root) => {
      const fn = symbol && symbol.kind !== 'class' ? findNode(root, symbol, lang) : null;
      const stmt = start === end ? statementAt(root, start - 1, lang) : null;
      let plain = lines[start - 1]?.trim() === '' && start === end ? 'An empty line. It only separates groups of code.' : /^[\s})\];,]+$/.test(base.code) ? 'Closes the block above.' : null;
      if (!plain && isWhole && symbol.doc) plain = oneLine(symbol.doc.split(/\n\s*\n|\n\s*@|\n\s*:param/)[0], 220);
      if (!plain && start === end) plain = describe(stmt, lang);
      if (!plain && stmt) {
        // A line in the middle of something longer: say what the longer thing is.
        for (let n = stmt.parent; n?.parent && !plain; n = n.parent) {
          if (LANGS[lang].functions.has(n.type) || LANGS[lang].classes.has(n.type)) break;
          const whole = line(n) < start ? describe(n, lang) : null;
          if (whole) plain = `Part of what starts on line ${line(n)}. ${whole}`;
        }
      }
      if (!plain) plain = describeRange(root, start, end, lang);
      if (!plain && symbol) plain = `Part of ${'`' + symbol.name + '`'}, which starts on line ${symbol.start}.`;
      if (!plain && symbol?.kind === 'class') plain = `Part of ${'`' + symbol.name + '`'}.`;
      let flow = fn ? buildFlow(fn, lang) : null;
      if (!flow && !symbol) { const st = topStatements(root, start, end); if (st.length) flow = buildFlowFromStatements(st, lang, 'start'); }
      const body = fn?.parent?.type === 'decorated_definition' ? fn.parent : fn;
      return { plain, flow, ...dataFlow(body ?? root, start, end, isWhole) };
    });

    const inSel = (l) => l >= start && l <= end;
    const ref = (id) => { const s = ws.byId.get(id); return s && { id, name: s.container && s.container !== s.name ? `${s.container}.${s.name}` : s.name, file: s.file, line: s.start, signature: s.signature }; };
    const f = ws.files.get(file);
    const selCalls = f.calls.filter((c) => isWhole ? c.line >= symbol.start && c.line <= symbol.end : inSel(c.line));
    const calls = new Map(), outside = new Set();
    for (const c of selCalls) {
      if (c.to) for (const id of c.to.slice(0, 1)) {
        const impl = ws.implementationsOf(id);
        for (const t of impl.length ? impl.slice(0, 3).map((s) => s.id) : [id]) if (t !== symbol?.id && !calls.has(t)) calls.set(t, { ...ref(t), at: c.line, sure: c.sure });
      } else outside.add(c.recv && /^[\w.]{1,30}$/.test(c.recv) ? `${c.recv}.${c.name}` : c.name);
    }
    const calledBy = symbol ? ws.callersOf(symbol.id).map((c) => { const from = c.from && ws.byId.get(c.from); return { name: from ? (from.container ? `${from.container}.${from.name}` : from.name) : 'top of the file', file: c.file, line: c.line, sure: c.sure, isTest: isTestFile(c.file), via: c.via ?? null }; }) : [];
    const tests = symbol && !base.isTestFile ? ws.testsFor(symbol.id) : [];
    const appCallers = calledBy.filter((c) => !c.isTest);
    const range = isWhole ? [symbol.start, symbol.end] : [start, end];
    const pits = pitAll.filter((x) => x.line >= range[0] && x.line <= range[1]);
    const risky = new Set(pitAll.filter((x) => x.severity !== 'low').map((x) => x.line));
    const symCode = symbol ? lines.slice(symbol.start - 1, symbol.end).join('\n') : base.code;
    const callees = [...calls.values()];
    const fitName = symbol ? (symbol.container && symbol.container !== symbol.name ? `${symbol.container}.${symbol.name}` : symbol.name) : path.posix.basename(file);

    return {
      ...base, parsed: true, scope: isWhole ? 'whole' : scope,
      symbol: symbol && { id: symbol.id, name: fitName, kind: symbol.kind, start: symbol.start, end: symbol.end, signature: symbol.signature, doc: symbol.doc, tags: symbol.tags, params: symbol.params, returns: symbol.returns, isTest: symbol.isTest },
      plain: tree.plain, needs: tree.needs, changes: tree.changes,
      calledBy: appCallers.slice(0, 25), calledByTotal: appCallers.length,
      calls: callees.slice(0, 25), outside: [...outside].slice(0, 15),
      tests: tests.slice(0, 20), testsTotal: tests.length,
      pitfalls: pits, edgeCases: symbol && symbol.kind !== 'class' && !symbol.isTest && !base.isTestFile ? edgeCases(symbol, symCode) : [],
      flow: tree.flow,
      diagrams: {
        flow: tree.flow && flowToMermaid(tree.flow, { sel: isWhole ? null : [start, end], risky }),
        fit: appCallers.length || callees.length || tests.length ? fitToMermaid(fitName, uniq(appCallers), callees, tests) : null,
      },
      risky: [...risky],
    };
  }

  #headLine(s, lines) {
    for (let l = s.start; l <= Math.min(s.end, s.start + 12); l++) { const t = lines[l - 1].trim(); if (t && !/^(@|\/\/|#(?!\w)|\*|\/\*|\[)/.test(t)) return l; }
    return s.start;
  }

  /** Lines around a symbol or line, numbered, for prompts and MCP. */
  snippet(file, start, end) {
    const lines = this.ws.read(file).split('\n');
    return lines.slice(Math.max(0, start - 1), end).map((l, i) => `${Math.max(1, start) + i}| ${l}`).join('\n');
  }

  async prompt(p, start, end, mode, facts) {
    facts ??= await this.facts(p, start, end);
    return { facts, ...buildPrompt(this, facts, mode) };
  }

  /** Ask the AI. Calls onText with each new piece; returns the full text. */
  async explain({ file, start, end, mode = 'simple', provider, onText, signal, fresh = false }) {
    if (!MODES[mode]) throw new Error(`Unknown mode "${mode}". Use one of: ${Object.keys(MODES).join(', ')}.`);
    const { facts, system, user } = await this.prompt(file, start, end, mode);
    return { facts, ...(await ask(provider, system, user, { onText, signal, fresh })) };
  }

  async overview() {
    const { ws } = this;
    await ws.index();
    const langs = {}, folders = new Map(), links = new Map();
    let symbols = 0, tests = 0, lines = 0;
    const dirOf = (f) => { const p = f.split('/').slice(0, -1); return p.length ? p.slice(0, folderDepth).join('/') : '(top level)'; };
    const dirs = [...ws.files.keys()].map((f) => f.split('/').length - 1);
    // Java-style deep trees: step into folders until they start to branch.
    let folderDepth = 1;
    for (; folderDepth < Math.max(1, ...dirs) && folderDepth < 12; folderDepth++) if (new Set([...ws.files.keys()].filter((f) => !isTestFile(f)).map(dirOf)).size >= 4) break;
    for (const [file, f] of ws.files) {
      langs[labelOf(file)] = (langs[labelOf(file)] ?? 0) + 1;
      lines += f.lines ?? 0;
      const d = dirOf(file), e = folders.get(d) ?? { name: d, files: 0, symbols: 0 };
      e.files++; e.symbols += f.symbols.length; folders.set(d, e);
      for (const s of f.symbols) { if (s.isTest) tests++; else symbols++; }
      const seen = new Set();
      for (const t of [...f.imports.map((i) => i.target), ...f.calls.flatMap((c) => c.to ?? []).map((id) => ws.byId.get(id)?.file)]) {
        if (!t || seen.has(t)) continue;
        seen.add(t);
        const td = dirOf(t);
        if (td !== d && !isTestFile(file)) links.set(`${d}\n${td}`, (links.get(`${d}\n${td}`) ?? 0) + 1);
      }
    }
    const all = [...ws.byId.values()].filter((s) => s.kind !== 'class' && !s.isTest && !isTestFile(s.file));
    const count = (s) => ws.callersOf(s.id).filter((c) => !isTestFile(c.file)).length;
    const view = (s) => ({ name: s.container && s.container !== s.name ? `${s.container}.${s.name}` : s.name, file: s.file, line: s.start });
    const ranked = all.map((s) => ({ s, n: count(s) }));
    const core = ranked.filter((x) => x.n > 1).sort((a, b) => b.n - a.n).slice(0, 10).map(({ s, n }) => ({ ...view(s), callers: n, tests: ws.testsFor(s.id).length }));
    const entries = all.filter((s) => /^main$|^app$|^handler$/i.test(s.name) || s.tags.some((t) => /@?(\w+\.)?(route|get|post|put|delete|patch|command|(Get|Post|Put|Delete|Patch|Request)Mapping|tool|Scheduled|KafkaListener)\b/.test(t))).slice(0, 40).map((s) => ({ ...view(s), how: s.tags.find((t) => /route|get|post|put|delete|patch|command|Mapping|tool|Scheduled|Listener/i.test(t)) ?? 'program start' }));
    const top = [...folders.values()].sort((a, b) => b.files - a.files).slice(0, 14);
    const ids = new Map(top.map((d, i) => [d.name, `F${i}`]));
    const m = ['flowchart LR'];
    for (const d of top) m.push(`  ${ids.get(d.name)}["${d.name.replace(/"/g, '')}<br/>${d.files} file${d.files === 1 ? '' : 's'}"]`);
    for (const [k, n] of [...links].sort((a, b) => b[1] - a[1]).slice(0, 28)) { const [a, b] = k.split('\n'); if (ids.has(a) && ids.has(b)) m.push(`  ${ids.get(a)} -->${n > 1 ? `|"${n}"|` : ''} ${ids.get(b)}`); }
    let readme = '';
    for (const r of ['README.md', 'readme.md', 'Readme.md']) try { readme = fs.readFileSync(ws.abs(r), 'utf8').slice(0, 3000); break; } catch { /* none */ }
    const weight = new Map(ranked.map(({ s, n }) => [s.id, n]));
    const outline = [...ws.files].filter(([f, x]) => !isTestFile(f) && x.symbols.length).map(([f, x]) => ({ f, w: x.symbols.reduce((a, s) => a + 1 + (weight.get(s.id) ?? 0) * 3, 0), s: x.symbols.filter((s) => s.kind === 'class' || !s.container) }))
      .sort((a, b) => b.w - a.w).slice(0, 60).map(({ f, s }) => `${f}: ${s.slice(0, 8).map((y) => `${y.name} :${y.start}`).join(', ')}`).join('\n');
    return { name: path.basename(ws.root), outline, files: ws.allFiles.length, parsed: ws.files.size, truncated: ws.truncated, lines, symbols, tests, langs, folders: top, core, entries, diagram: top.length > 1 ? m.join('\n') : null, readme };
  }

  async explainOverview({ provider, mode = 'simple', onText, signal, fresh = false }) {
    const overview = await this.overview();
    const { system, user } = buildOverviewPrompt(overview, mode);
    return { overview, ...(await ask(provider, system, user, { onText, signal, fresh })) };
  }

  async review(base) { await this.ws.index(); return review(this, base); }

  /** Untested or thinly tested functions in a file. */
  async testGaps(p) {
    const file = await this.#fresh(p);
    const lines = this.ws.read(file).split('\n');
    return this.ws.symbolsIn(file).filter((s) => s.kind !== 'class' && !s.isTest).map((s) => ({ name: s.name, start: s.start, end: s.end, tests: this.ws.testsFor(s.id), try: edgeCases(s, lines.slice(s.start - 1, s.end).join('\n')) }));
  }
}

async function ask(provider, system, user, { onText, signal, fresh }) {
  const key = cacheKey(provider.id, provider.model, system, user);
  if (!fresh) { const hit = readCache(key); if (hit) { onText?.(hit); return { text: hit, cached: true }; } }
  const text = await provider.stream({ system, user }, { onText: onText ?? (() => {}), signal });
  if (!text.trim()) throw new Error('The AI sent back an empty answer. Try again, or pick another AI.');
  if (!signal?.aborted) writeCache(key, text);
  return { text, cached: false };
}

const uniq = (list) => { const seen = new Set(); return list.filter((c) => { const k = c.name + c.file; return seen.has(k) ? false : seen.add(k); }); };

function findNode(root, sym, lang) {
  const cfg = LANGS[lang];
  let hit = null;
  const visit = (n) => {
    if (hit || endLine(n) < sym.start || line(n) > sym.end) return;
    if ((cfg.functions.has(n.type) || cfg.lambdas.has(n.type)) && line(n) >= sym.start && endLine(n) === sym.end) { hit = n; return; }
    for (const k of n.namedChildren) visit(k);
  };
  visit(root);
  return hit;
}

function topStatements(root, start, end) {
  let list = root.namedChildren.filter((n) => endLine(n) >= start && line(n) <= end && !/comment|import|package/.test(n.type));
  if (list.length === 1 && /export_statement/.test(list[0].type)) list = [];
  return list.slice(0, 40);
}

/** Which names the selection reads from above, and which of its results are used further down. */
function dataFlow(scope, start, end, isWhole) {
  if (isWhole) return { needs: [], changes: [] };
  const defs = new Map(), used = new Map(), later = new Map(), set = new Map();
  walk(scope, (n) => {
    if (!/^(identifier|shorthand_property_identifier|variable_name|simple_identifier)$/.test(n.type)) return;
    const p = n.parent, l = line(n), name = n.text;
    const isMember = /^(property|attribute|field)$/.test(['property', 'attribute', 'field'].find((f) => field(p, f)?.id === n.id) ?? '') || (/method_invocation/.test(p.type) && field(p, 'name')?.id === n.id) || /keyword_argument/.test(p.type) && field(p, 'name')?.id === n.id;
    if (isMember) return;
    const target = (/declarator|parameter|enhanced_for|resource|variable_declaration|let_declaration/.test(p.type) && (field(p, 'name') ?? field(p, 'pattern') ?? p.namedChildren[0])?.id === n.id) || (/^(assignment|assignment_expression|augmented_assignment|for_statement|for_in_statement|for_in_clause|named_expression)$/.test(p.type) && (field(p, 'left') ?? field(p, 'name'))?.id === n.id) || /^(parameters|formal_parameters|pattern_list|array_pattern|object_pattern|as_pattern_target|tuple_pattern)$/.test(p.type) || n.type === 'shorthand_property_identifier_pattern';
    if (l < start) { if (target) defs.set(name, l); } else if (l <= end) { if (target) set.set(name, l); if (!target || /augmented/.test(p.type)) { if (!used.has(name)) used.set(name, l); } } else if (!target && !later.has(name)) later.set(name, l);
  });
  return {
    needs: [...used.keys()].filter((n) => defs.has(n) && !(set.has(n) && set.get(n) < used.get(n))).slice(0, 10).map((n) => ({ name: n, line: defs.get(n) })),
    changes: [...set.keys()].filter((n) => later.has(n)).slice(0, 10).map((n) => ({ name: n, line: later.get(n) })),
  };
}
