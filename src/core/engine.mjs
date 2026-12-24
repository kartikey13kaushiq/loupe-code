// One entry point for every surface (app, VS Code, MCP): facts first, AI words second.
import { isSmall, loadConfig } from './ai.mjs';
import { findings } from './probe.mjs';
import { checkAnswer, mendPlaces } from './check.mjs';
import { confirm } from './confirm.mjs';
import { explore } from './explore.mjs';
import { buildChat, starters } from './chat.mjs';
import { framework, webTests } from './framework.mjs';
import { ways } from './ways.mjs';
import path from 'node:path';
import fs from 'node:fs';
import { Workspace } from './workspace.mjs';
import { langOf, labelOf, extOf, isPage, cfgOf, isTestFile } from './langs.mjs';
import { declares } from './extract.mjs';
import { withTree, readLoose, walk, line, endLine, field, oneLine } from './parser.mjs';
import { describe, describeRange, statementAt } from './plain.mjs';
import { buildFlow, buildFlowFromStatements, flowToMermaid, fitToMermaid } from './flow.mjs';
import { findPitfalls, edgeCases } from './rules.mjs';
import { review } from './review.mjs';
import { buildHunt, buildPrompt, buildExplorePrompt, buildOverviewPrompt, MODES } from './prompt.mjs';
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
    const list = await withTree(lang, text, (root) => findPitfalls(root, text, lang, { ws: this.ws, file: rel, isTest: isTestFile(rel) }), rel);
    this.pits.set(rel, { text, links: this.ws.byId, list });
    return list;
  }

  /** Everything we can say about some lines without AI. Always available, always the same answer. */
  async facts(p, start = 1, end = start, { quick = false, wait = 2500 } = {}) {
    const f = await this.#look(p, start, end);
    if (!quick || f.symbol) this.#around(f);
    if (quick || !this.editor || !f.parsed) return f;
    const n = await confirm(this, f, wait);
    if (!n) return f;
    const g = { ...await this.#look(p, start, end), editor: this.editor.name };
    this.#around(g);
    return g;
  }

  /** Who calls it from outside the code, and the tests that come in the same way. */
  #around(f) {
    f.framework = framework(this.ws, f);
    if (!f.symbol || f.isTestFile || !f.tests) return;
    const more = webTests(this.ws, f.file, f.framework?.caller ?? f.framework).filter((t) => !f.tests.some((x) => x.file === t.file && x.line === t.line));
    f.tests = [...f.tests, ...more].slice(0, 20); f.testsTotal += more.length;
  }

  async #look(p, start = 1, end = start) {
    const file = await this.#fresh(p);
    const { ws } = this;
    if (langOf(file)) await ws.include(file);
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
    const empty = { ...base, scope, symbol: null, plain: null, calledBy: [], calls: [], maybe: [], maybeTotal: 0, unclear: [], selfCall: null, outside: [], needs: [], changes: [], tests: [], pitfalls: [], edgeCases: [], diagrams: {}, flow: null, parsed: false };
    if (!lang || !ws.files.has(file) || ws.files.get(file).error) return { ...empty, plain: start === end ? plainText(lines[start - 1], extOf(file)) : null };

    const inside = ws.symbolAt(file, start, end);
    const picked = ws.symbolsIn(file).filter((s) => s.start >= start && s.end <= end && s.kind !== 'test');
    // The whole function (or its first line) selected means "explain this function".
    const headOf = ws.symbolsIn(file).find((s) => start === end && s.end > s.start && s.kind !== 'test' && this.headLine(s, lines) === start);
    // From `def` to the end (without its decorator), or every overload of one function, also means that function.
    const nearly = start < end && ws.symbolsIn(file).filter((s) => s.kind !== 'test' && s.end <= end && s.end >= end - 1 && s.start < start && this.headLine(s, lines) === start)[0];
    const same = picked.length > 1 && picked.every((s) => s.name === picked[0].name) ? picked.at(-1) : null;
    const symbol = headOf ?? (nearly || null) ?? same ?? (picked.length === 1 && picked[0].start <= start + 2 ? picked[0] : null) ?? inside ?? null;
    const isWhole = !!symbol && (symbol === headOf || symbol === nearly || symbol === same || (symbol.start >= start && symbol.end <= end));
    const pitAll = await this.pitfalls(file);

    // In a file the grammar cannot read as a whole, it can usually still read this one function by itself.
    let alone = null;
    if ((symbol?.loose || lang === 'cpp' && symbol && lines.slice(symbol.start, symbol.end).some((l) => /^\s*#\s*(else|elif)\b/.test(l))) && symbol.end - symbol.start < 1500) { const cut = '\n'.repeat(symbol.start - 1) + lines.slice(symbol.start - 1, symbol.end).join('\n') + '\n'; if (await withTree(lang, cut, (root) => !root.hasError && !!findNode(root, symbol, lang), `${file}#${symbol.start}`)) alone = cut; }
    const looseView = alone ? (use) => withTree(lang, alone, use, `${file}#${symbol.start}`) : symbol?.loose ? (use) => use(readLoose(text, file)) : (use) => withTree(lang, text, use, file);
    const tree = await looseView((root) => {
      const fn = symbol && symbol.kind !== 'class' ? findNode(root, symbol, lang) : null;
      const stmt = start === end ? statementAt(root, start - 1, lang) : null;
      let plain = lines[start - 1]?.trim() === '' && start === end ? 'An empty line. It only separates groups of code.' : /^(\s*(end|fi|done|esac|od|end\s*if|end\s*while|end\s*for|endfunction|end-\w+)\b)?[\s})\];,.:|]*$/i.test(base.code) ? 'Closes the block above.' : null;
      if (!plain && start === end) { let n = root.descendantForPosition({ row: start - 1, column: lines[start - 1].search(/\S/) }); for (; n && !plain; n = n.parent) { if (/comment/.test(n.type)) plain = line(n) < start ? 'Part of a comment: a note for people, it does not run.' : 'A comment: a note for people, it does not run.'; else if (line(n) < start && /^(string|heredoc_body|heredoc_content|template_string|string_literal)$/.test(n.type)) plain = `Part of a longer text that starts on line ${line(n)}.`; else if (line(n) < start && n.namedChildCount > 1) break; } }
      if (!plain) plain = setupLine(lines[start - 1], `${lang}`, text);
      if (!plain && isWhole && symbol.doc) plain = oneLine(symbol.doc.split(/\n\s*\n|\n\s*@|\n\s*:param/)[0], 220);
      if (!plain && start === end) plain = describe(stmt, lang);
      if (!plain && stmt) {
        // A line in the middle of something longer: say what the longer thing is.
        for (let n = stmt.parent; n?.parent && !plain; n = n.parent) {
          if (cfgOf(lang).functions.has(n.type) || cfgOf(lang).classes.has(n.type)) break;
          const whole = line(n) < start ? describe(n, lang) : null;
          if (whole) plain = `Part of what starts on line ${line(n)}. ${whole}`;
        }
      }
      if (!plain) plain = describeRange(root, start, end, lang);
      if (!plain && start === end) plain = declared(lines[start - 1]) ?? (symbol ? null : plainText(lines[start - 1], extOf(file)));
      if (!plain && symbol) plain = `Part of ${'`' + symbol.name + '`'}, which starts on line ${symbol.start}.`;
      if (!plain && symbol?.kind === 'class') plain = `Part of ${'`' + symbol.name + '`'}.`;
      if (plain && isWhole && symbol?.params.length && /that takes no inputs/.test(plain)) plain = plain.replace('takes no inputs', `takes ${symbol.params.slice(0, 6).map((p) => '`' + p.name.replace(/^[$@%]/, '') + '`').join(', ').replace(/, ([^,]*)$/, ' and $1')}`);
      let flow = fn && !root.jumps ? buildFlow(fn, lang) : null;
      if (!flow && !symbol && !root.jumps) { const st = topStatements(root, start, end); if (st.length) flow = buildFlowFromStatements(st, lang, 'start'); }
      const full = flow?.truncated && fn ? buildFlow(fn, lang, 1500) : flow; // the drawing is kept short, the ways out are all listed
      const body = fn?.parent?.type === 'decorated_definition' ? fn.parent : fn;
      return { plain, flow, full, ...dataFlow(body ?? root, start, end, isWhole) };
    });
    if (isPage(file) && (!tree.plain || !symbol)) tree.plain = plainText(lines[start - 1], extOf(file)) ?? tree.plain;

    const inSel = (l) => l >= start && l <= end;
    const ref = (id) => { const s = ws.byId.get(id); return s && { id, name: s.container && s.container !== s.name ? `${s.container}.${s.name}` : s.name, file: s.file, line: s.start, signature: s.signature }; };
    const f = ws.files.get(file);
    const selCalls = f.calls.filter((c) => isWhole ? c.line >= symbol.start && c.line <= symbol.end : inSel(c.line));
    const calls = new Map(), outside = new Set(), outsideAt = new Map(), unclear = new Map();
    const notSure = (c, l) => { if (!unclear.has(c.name)) unclear.set(c.name, { name: c.name, at: c.line, total: l.length, could: l.slice(0, 4).map((s) => ({ name: s.container ? `${s.container}.${s.name}` : s.name, file: s.file, line: s.start })) }); };
    for (const c of selCalls) {
      let may;
      if (c.to?.length > 1 && !c.sure) notSure(c, c.to.map((id) => ws.byId.get(id))); // several of one name fit
      else if (c.to) for (const id of c.to.slice(0, 1)) {
        if (c.how === 'type') continue;
        const target = ws.byId.get(id), abstract = target && ((target.start === target.end && !/=>|\{|=\s*\S/.test((ws.read(target.file).split('\n')[target.start - 1] ?? '').replace(/^[^(]*\((?:[^()]|\([^()]*\))*\)/, ''))) || ws.classes.get(target.container)?.some((k) => k.isInterface));
        const impl = abstract ? ws.implementationsOf(id).filter((s) => base.isTestFile || !isTestFile(s.file)) : [];
        for (const t of impl.length ? impl.slice(0, 8).map((s) => s.id) : [id]) if (t !== symbol?.id && !calls.has(t)) calls.set(t, { ...ref(t), at: c.line, sure: c.sure && impl.length < 2, how: c.how ?? null, checked: !!c.checked && c.sure && impl.length < 2 });
        if (!abstract && !c.how && c.recv && !/^(this|self|super|super\(\)|base|cls|@?self)$/.test(c.recv)) { const over = ws.implementationsOf(id).filter((s) => base.isTestFile || !isTestFile(s.file)); if (over.length && over.length < 9 && !calls.get(id)?.over) { calls.get(id) && (calls.get(id).over = true); notSure(c, [target, ...over]); } }
      } else if (c.local) continue;
      else if ((may = ws.maybeTargets(c)).length) notSure(c, may);
      else { const n = c.recv && /^[\w.]{1,30}$/.test(c.recv) ? `${c.recv}.${c.name}` : c.name; outside.add(n); if (!outsideAt.has(n)) outsideAt.set(n, c.line); }
    }
    const calledBy = symbol ? ws.callersOf(symbol.id).map((c) => { const from = c.from && ws.byId.get(c.from); return { name: from ? (from.container ? `${from.container}.${from.name}` : from.name) : 'top of the file', file: c.file, line: c.line, sure: c.sure, isTest: isTestFile(c.file) || !!from?.isTest || !!from?.inTest, via: c.via ?? null, how: c.how ?? null, checked: !!c.checked && c.sure }; }) : [];
    const maybe = symbol && !base.isTestFile ? ws.maybeCallers(symbol.id).filter((c) => !isTestFile(c.file)).map((c) => ({ name: ws.byId.get(c.from)?.name ?? 'top of the file', file: c.file, line: c.line })) : [];
    const testsMaybe = symbol && !base.isTestFile ? ws.maybeCallers(symbol.id).filter((c) => isTestFile(c.file)).length : 0;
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
      calledBy: appCallers.slice(0, 25), calledByTotal: appCallers.length, testsMaybe, maybe: maybe.slice(0, 15), maybeTotal: maybe.length,
      calls: callees.slice(0, 25), outside: [...outside].slice(0, 15), outsideAt: [...outsideAt].slice(0, 24).map(([name, line]) => { const first = name.split('.')[0]; return { name, line, from: ws.files.get(file)?.imports.find((i) => i.names.some((n) => n.alias === first) || i.module.split(/[./]/).pop() === first)?.module ?? null }; }), unclear: [...unclear.values()].slice(0, 10), selfCall: symbol ? selCalls.find((c) => !c.ref && c.sure && c.to?.[0] === symbol.id)?.line ?? null : null,
      tests: tests.slice(0, 20), testsTotal: tests.length,
      pitfalls: pits, edgeCases: symbol && symbol.kind !== 'class' && !symbol.isTest && !base.isTestFile ? edgeCases(symbol, symCode) : [],
      flow: tree.flow, shape: symbol?.kind === 'class' ? null : shapeOf(lines, range),
      ways: symbol?.kind === 'class' ? null : ways(tree.full, { start: range[0], end: range[1], whole: isWhole, head: symbol ? this.headLine(symbol, lines) : start, last: symbol?.end ?? end }),
      diagrams: {
        flow: tree.flow && flowToMermaid(tree.flow, { sel: isWhole ? null : [start, end], risky }),
        fit: appCallers.length || callees.length || tests.length ? fitToMermaid(fitName, uniq(appCallers), callees, tests) : null,
      },
      risky: [...risky],
    };
  }

  /** The whole function around a line, for moving from one to the next in the map. */
  async look(p, at) {
    const f = await this.facts(p, at, at, { quick: true });
    return f.symbol && f.scope !== 'whole' ? this.facts(p, f.symbol.start, f.symbol.end) : f;
  }

  /** Everything that calls the function at this line, with the calling line itself, so a chain can be followed upwards. */
  async callers(p, at, { wait = 1500 } = {}) {
    let f = await this.look(p, at);
    if (!f.symbol || f.symbol.kind === 'test') return { self: null, list: [], total: 0, tests: 0, maybe: 0, caller: null };
    if (this.editor && wait) f = await this.facts(f.file, f.symbol.start, f.symbol.end, { wait });
    const { ws } = this, seen = new Map();
    for (const c of ws.callersOf(f.symbol.id)) {
      const from = c.from && ws.byId.get(c.from), test = isTestFile(c.file) || !!from?.isTest || !!from?.inTest, key = `${c.from ?? c.file}`;
      const hit = seen.get(key) ?? seen.set(key, { id: c.from ?? null, name: from ? from.container && from.container !== from.name ? `${from.container}.${from.name}` : from.name : 'top of the file', file: c.file, start: from?.start ?? c.line, end: from?.end ?? c.line, isTest: test, at: [], sure: false, checked: false }).get(key);
      if (!hit.at.some((x) => x.line === c.line)) hit.at.push({ line: c.line, code: oneLine((ws.read(c.file).split('\n')[c.line - 1] ?? '').trim(), 120), how: c.how ?? null });
      hit.sure ||= !!c.sure; hit.checked ||= !!c.checked && c.sure; hit.via ??= c.via ?? null;
    }
    const list = [...seen.values()].sort((a, b) => a.isTest - b.isTest || (b.sure - a.sure) || a.file.localeCompare(b.file) || a.start - b.start);
    // How many call each of these in turn, so a row can say whether there is more above it.
    for (const x of list) { x.up = x.id && !x.isTest ? new Set(ws.callersOf(x.id).filter((c) => !isTestFile(c.file) && c.from !== x.id).map((c) => c.from ?? c.file)).size : 0; if (x.id && !x.up && !x.isTest) { const s = ws.byId.get(x.id); x.caller = framework(ws, { symbol: { id: x.id }, file: s.file, lang: ws.files.get(s.file).lang, calledByTotal: 0 })?.caller ?? null; } }
    return { self: { id: f.symbol.id, name: f.symbol.name, file: f.file, start: f.symbol.start, end: f.symbol.end }, list, total: f.calledByTotal, tests: list.filter((x) => x.isTest).length, maybe: f.maybeTotal, caller: f.framework?.caller ?? null };
  }

  /** The same function again, even when it has moved since: by name, closest to where it was. */
  async find(p, start, end, name) {
    const rel = await this.#fresh(p), leaf = (n) => String(n ?? '').split('.').pop();
    const s = name && this.ws.symbolsIn(rel).filter((x) => x.kind !== 'test' && x.name === leaf(name)).sort((a, b) => Math.abs(a.start - start) - Math.abs(b.start - start))[0];
    return s ? [s.start, s.end] : [start, end];
  }

  /** Talk about a line or a remark. Answers are not saved to disk. */
  async chat({ file, start, end, line, quote, word, talk = [], provider, onText, signal }) {
    if (!talk.at(-1)?.me || !String(talk.at(-1).text).trim()) throw new Error('Type a question first.');
    const f = await this.facts(file, start, end), { system, user } = buildChat(this, f, { line, quote, word, talk });
    const raw = await provider.stream({ system, user }, { onText: onText ?? (() => {}), signal }), text = mendPlaces(raw, this.ws);
    let check = null; try { check = checkAnswer(text, { file: f.file, prompt: user, ws: this.ws }); } catch { /* still good to read */ }
    return { text, check, mended: text !== raw };
  }
  async starters({ file, start, end, line, quote, word }) { return starters(await this.facts(file, start, end, { quick: true }), { line, quote, word }); }

  headLine(s, lines) {
    // The line that has the name, past any labels above it: @Deprecated(...)
    const named = new RegExp(`(^|[^\\w@"'.])${s.name.replace(/[^\w]/g, '\\$&')}\\s*(<[^>]*>)?\\s*[(=:{<]`);
    if (/^\s*[@[]/.test(lines[s.start - 1])) for (let l = s.start; l <= Math.min(s.end, s.start + 20); l++) if (named.test(lines[l - 1]) && !/^\s*(@|\/\/|\*|\/\*|\[|"|')/.test(lines[l - 1])) return l;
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
  async explain({ file, start, end, mode = 'simple', provider, onText, onSecond, signal, fresh = false }) {
    if (!MODES[mode]) throw new Error(`Unknown mode "${mode}". Use one of: ${Object.keys(MODES).join(', ')}.`);
    const { facts, system, user } = await this.prompt(file, start, end, mode);
    const twice = this.looksTwice(facts, mode, provider), stop = new AbortController();
    signal?.addEventListener('abort', () => stop.abort(), { once: true });
    // Both run at the same time. If the second look fails, the answer is still complete without it.
    const second = twice ? (() => { const h = buildHunt(this, facts); return ask(provider, h.system, h.user, { signal: stop.signal, fresh }).then((x) => mendPlaces(x.text, this.ws), () => null); })() : null;
    let r; try { r = await ask(provider, system, user, { onText, signal, fresh }); } catch (e) { stop.abort(); throw e; }
    const text = mendPlaces(r.text, this.ws);
    if (second) onSecond?.();
    const more = second && await second, found = more ? findings(more, text, facts) : [];
    let check = null; try { check = checkAnswer(`${text}\n\n## Second look\n${found.map((x) => `L${x.line}: ${x.text}`).join('\n')}`, { file: facts.file, prompt: user, ws: this.ws }); } catch { /* the answer is still good to read */ }
    return { facts, ...r, text, check, mended: text !== r.text, found, second: second ? more === null ? 'failed' : 'done' : null };
  }

  /** Small models miss slips while they explain, and find them when that is their only job. Large ones gain little. */
  looksTwice(facts, mode, provider) {
    const want = loadConfig().secondLook ?? 'auto';
    if (want === 'never' || !/^(simple|all)$/.test(mode) || !facts.parsed || facts.isTestFile || facts.scope === 'line') return false;
    const [a, b] = facts.scope === 'whole' ? [facts.symbol.start, facts.symbol.end] : [facts.start, facts.end];
    return b - a >= 2 && b - a < 400 && facts.symbol?.kind !== 'class' && (want === 'always' || isSmall(provider));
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
    const { children } = await explore(this, '');
    return { name: path.basename(ws.root), children, outline, files: ws.allFiles.length, parsed: ws.files.size, truncated: ws.truncated, lines, symbols, tests, langs, folders: top, core, entries, diagram: top.length > 1 ? m.join('\n') : null, readme };
  }

  /** What a folder or a file is for. An empty path is the whole project. */
  explore(p) { return explore(this, p); }
  async explainExplore({ explore: p, provider, mode = 'simple', onText, signal, fresh = false }) {
    const view = await this.explore(p), { system, user } = buildExplorePrompt(view, mode);
    return { view, ...(await ask(provider, system, user, { onText, signal, fresh })) };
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
    const out = [];
    for (const s of this.ws.symbolsIn(file)) if (s.kind !== 'class' && !s.isTest) out.push({ name: s.name, start: s.start, end: s.end, tests: (await this.facts(file, s.start, s.end, { quick: true })).tests ?? [], try: edgeCases(s, lines.slice(s.start - 1, s.end).join('\n')) });
    return out;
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

/** Lines that only announce something, the same way in many languages. */
function declared(l) {
  const t = l.trim(), q = (s) => '`' + oneLine(s, 60).replace(/`/g, "'") + '`';
  let m;
  if ((m = /^(?:package|namespace|unit|mod|module|program|library)\s+([\w.:\\/-]+)/i.exec(t))) return `Names the group this code belongs to: ${q(m[1])}.`;
  if (/^(export|exports|-export|module\.exports)\b/.test(t)) return `Makes these available to other files: ${q(t.replace(/^-?\w+\s*/, ''))}.`;
  if ((m = /^(?:pub(?:\([^)]*\))?\s+|public\s+|internal\s+|export\s+)*(?:type|typealias|typedef|newtype)\s+([\w.]+)/.exec(t))) return `Gives a kind of data the name ${q(m[1])}.`;
  if ((m = /^#\s*define\s+(\w+)/.exec(t))) return `Defines ${q(m[1])}, a shorthand replaced before the code is built.`;
  if (/^#\s*(if|ifdef|ifndef|elif|else|endif|pragma|undef|region|endregion)\b/.test(t)) return 'An instruction for the build, not a step that runs.';
  if (/^<\?php\b/.test(t)) return 'Marks the start of PHP code.';
  if (/^(val|abstract|extern|declare)\s+[\w']+\s*[:(]/.test(t)) return `Announces ${q(t)} without giving its content here.`;
  if ((m = /^(?:\d+|0\d)\s+([\w:-]+)\s*(?:PIC|\.|OCCURS|REDEFINES|VALUE)/i.exec(t))) return `Describes a piece of stored data called ${q(m[1])}.`; // COBOL
  return null;
}

/** Build and setup files: each line is an instruction to a tool, so say what it asks the tool to do. */
function setupLine(l, lang, text) {
  const t = l.trim(), q = (s) => '`' + oneLine(s ?? '', 60).replace(/`/g, "'") + '`';
  let m;
  if (!t || /^#/.test(t)) return null;
  if (/dockerfile/.test(lang) && (m = /^([A-Z]+)\s+(.*)$/.exec(t))) {
    const [, w, r] = m;
    return { FROM: `Starts from the ready-made image ${q(r)}. Everything below is added on top of it.`, RUN: `Runs ${q(r)} while the image is being built.`, COPY: `Copies files into the image: ${q(r)}.`, ADD: `Copies files into the image: ${q(r)}.`, WORKDIR: `Works in the folder ${q(r)} from here on.`, ENV: `Sets ${q(r.split(/[= ]/)[0])} for the build and for every container started from the image.`, ARG: `Takes ${q(r.split('=')[0])} as an input when the image is built.`, EXPOSE: `Says the program listens on port ${q(r)}. It does not open the port by itself.`, CMD: `What runs when a container starts, unless something else is asked for: ${q(r)}.`, ENTRYPOINT: `What always runs when a container starts: ${q(r)}.`, USER: `Runs everything after this as the user ${q(r)}.`, VOLUME: `Keeps ${q(r)} outside the container so it is not lost.`, HEALTHCHECK: `How to check that the container still works: ${q(r)}.`, LABEL: `A note attached to the image: ${q(r)}.` }[w] ?? null;
  }
  if (/makefile/.test(lang)) {
    if (/^\t/.test(l)) return `Runs ${q(t.replace(/^[@-]+/, ''))}${/^@/.test(t) ? ' without printing the command' : ''}.`;
    if ((m = /^\.PHONY\s*:\s*(.*)/.exec(t))) return `These are names of jobs, not files: ${q(m[1])}.`;
    if ((m = /^([^:=#]+?)\s*::?(?!=)\s*(.*)$/.exec(t))) return m[2] ? `The job ${q(m[1])}. It needs ${q(m[2])} first.` : `The job ${q(m[1])}. The indented lines below are what it runs.`;
    if ((m = /^(\w+)\s*([:?+]?=)\s*(.*)$/.exec(t))) return m[2] === '?=' ? `Sets ${q(m[1])} to ${q(m[3])} if it has no value yet.` : m[2] === '+=' ? `Adds ${q(m[3])} to ${q(m[1])}.` : `Sets ${q(m[1])} to ${q(m[3])}.`;
  }
  if (/tf|hcl|terraform/.test(lang) && (m = /^(resource|data|module|variable|output|provider|locals|terraform)\b\s*(?:"([^"]*)")?\s*(?:"([^"]*)")?\s*\{/.exec(t))) return { resource: `Asks for a ${q(m[2])} to exist, called ${q(m[3])} in this code.`, data: `Looks up an existing ${q(m[2])}, called ${q(m[3])} in this code.`, module: `Uses a ready-made group of resources, called ${q(m[2])} here.`, variable: `An input called ${q(m[2])} that can be set from outside.`, output: `Shows ${q(m[2])} as a result afterwards.`, provider: `Settings for talking to ${q(m[2])}.`, locals: 'Names for values used in this folder.', terraform: 'Settings for Terraform itself.' }[m[1]];
  return null;
}

/** Settings, markup and data files: one plain sentence per line, from its shape. */
function plainText(l, ext) {
  const t = l.trim(), q = (s) => '`' + oneLine(s, 60).replace(/`/g, "'") + '`';
  if (!t) return 'An empty line. It only separates groups.';
  let m;
  if (/^(#(?!!|[\w-]+\s*[{,.:])|\/\/|\/\*|<!--|;)/.test(t) && !/^(md|mdx)$/.test(ext)) return 'A comment: a note for people, it does nothing.';
  if (/^(md|mdx|rst|adoc|txt)$/.test(ext)) return (m = /^(#+)\s+(.*)/.exec(t)) ? `A heading: "${oneLine(m[2], 60)}".` : /^[-*]\s/.test(t) ? 'A list item.' : 'A line of written text.';
  if (/^[\])},;]+$/.test(t)) return 'Closes the group above.';
  if ((m = /^<\/\s*([\w:.-]+)/.exec(t))) return `Closes the ${q('<' + m[1] + '>')} element.`;
  if ((m = /^<([\w:.-]+)((?:\s+[^>]*)?)/.exec(t))) { const a = [...m[2].matchAll(/([@:\w.-]+)\s*=/g)].map((x) => q(x[1])); const txt = />([^<>]+)</.exec(t)?.[1].trim(); return `Adds a ${q('<' + m[1] + '>')} element${a.length ? ` with ${a.slice(0, 4).join(', ')} set` : ''}${txt ? `, showing "${oneLine(txt, 50)}"` : ''}.`; }
  if (/^(css|scss|sass|less)$/.test(ext)) { if ((m = /^([^{]+)\{/.exec(t))) return m[1].trim().startsWith('@') ? `Applies the rules inside only in this case: ${q(m[1].trim())}.` : `Styles everything that matches ${q(m[1].trim())}.`; if ((m = /^([$@\w-]+)\s*:\s*(.+?);?$/.exec(t))) return `Sets ${q(m[1])} to ${q(m[2])}.`; }
  if ((m = /^\[+([^\]]+)\]+$/.exec(t))) return `Starts the section ${q(m[1])}.`;
  if ((m = /^-?\s*["']?([\w .$/@:*-]+?)["']?\s*[:=]\s*(.*?),?$/.exec(t))) return /^[[{]?$|^[|>]-?$/.test(m[2]) ? `Starts the group ${q(m[1])}.` : `Sets ${q(m[1])} to ${q(m[2])}.`;
  if (/^-\s/.test(t)) return `A list item: ${q(t.slice(2))}.`;
  return 'Text or a setting. There is nothing here that runs by itself, as far as Loupe can tell.';
}

function findNode(root, sym, lang) {
  const cfg = cfgOf(lang);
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
    if (!/^(identifier|shorthand_property_identifier|shorthand_property_identifier_pattern|variable_name|simple_identifier)$/.test(n.type)) return;
    const p = n.parent, l = line(n), name = n.text;
    const isMember = /^(property|attribute|field)$/.test(['property', 'attribute', 'field'].find((f) => field(p, f)?.id === n.id) ?? '') || (/method_invocation/.test(p.type) && field(p, 'name')?.id === n.id) || /keyword_argument/.test(p.type) && field(p, 'name')?.id === n.id;
    if (isMember) return;
    const target = declares(n, p) || n.type === 'shorthand_property_identifier_pattern';
    if (l < start) { if (target) defs.set(name, l); } else if (l <= end) { if (target) set.set(name, l); if (!target || /augmented/.test(p.type)) { if (!used.has(name)) used.set(name, l); } } else if (!target && !later.has(name)) later.set(name, l);
  });
  return {
    needs: [...used.keys()].filter((n) => defs.has(n) && !(set.has(n) && set.get(n) < used.get(n))).slice(0, 10).map((n) => ({ name: n, line: defs.get(n) })),
    changes: [...set.keys()].filter((n) => later.has(n)).slice(0, 10).map((n) => ({ name: n, line: later.get(n) })),
  };
}

/** Indent and length of every line, for the small picture of the code's shape. Long code is thinned out. */
function shapeOf(lines, [a, b]) {
  const step = Math.ceil((b - a + 1) / 240), out = [];
  if (b - a < 3) return null;
  for (let i = a; i <= b; i += step) { const l = lines.slice(i - 1, Math.min(b, i - 1 + step)).map((t) => t.replace(/\t/g, '  ')).sort((x, y) => y.trim().length - x.trim().length)[0] ?? ''; out.push([l.trim() ? l.search(/\S/) : 0, Math.min(110, l.trim().length)]); }
  return { from: a, step, lines: out };
}
