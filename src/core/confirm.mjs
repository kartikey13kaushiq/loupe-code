// Checks Loupe's links with the language tools of the editor (or any language server).
// They work the way a compiler does, so their answer wins. Where they have no answer, Loupe's own stays as it was.
//
// An editor is { name, definitions(file, row, col), references(file, row, col) }, both giving [{ path, row, col }].
// Rows and columns count from 0. Files are relative to the project; the answers have full paths.
import path from 'node:path';

const MANY = 80; // links checked for one explanation
const RETRY = [3000, 8000, 20000, 60000];
const LIBRARY = /(^|\/)(node_modules|site-packages|dist-packages|typeshed[^/]*|vendor)\//;

/** Returns how many links were checked. Waits at most `wait` ms; what comes later is told through engine.onConfirmed. */
export async function confirm(engine, facts, wait) {
  const { ws } = engine;
  if (engine.checkedAt !== ws.links) { engine.checkedAt = ws.links; engine.checked = new Map(); }
  const key = `${facts.file}:${facts.symbol?.id ?? ''}:${facts.scope === 'whole' ? '' : `${facts.start}-${facts.end}`}`;
  let job = engine.checked.get(key);
  if (!job) {
    const run = () => check(engine, facts).catch(() => ({ n: 0, again: true })), gen = ws.links;
    job = run().then((r) => { if (r.again) later(0); return r.n; });
    // Right after a project is opened, language tools answer little or nothing. Ask again a few times.
    const later = (i) => { if (engine.onConfirmed && i < RETRY.length) setTimeout(async () => {
      if (gen !== ws.links) return;
      const r = await run();
      if (r.n) { engine.checked.set(key, Promise.resolve(r.n)); engine.onConfirmed(facts.file, facts.start, facts.end); }
      if (r.again) later(i + 1);
    }, RETRY[i]).unref?.(); else if (!engine.onConfirmed) engine.checked.delete(key); };
    engine.checked.set(key, job);
  }
  let timer;
  const late = Symbol('late'), r = await Promise.race([job, new Promise((ok) => { timer = setTimeout(ok, wait, late); })]);
  clearTimeout(timer);
  if (r !== late) return r;
  job.then((n) => { if (n) engine.onConfirmed?.(facts.file, facts.start, facts.end); });
  return 0;
}

async function check(engine, facts) {
  const { ws, editor } = engine, gen = ws.links, id = facts.symbol?.id, sym = id && ws.byId.get(id), whole = facts.scope === 'whole';
  const linesOf = new Map(), lines = (file) => { let l = linesOf.get(file); if (!l) linesOf.set(file, l = ws.read(file).split('\n')); return l; };
  let n = 0, again = false;
  /** One question to the editor. A tool that is still starting may never answer the first one. */
  const ask = (q) => { let t; return Promise.race([Promise.resolve(q).catch(() => null), new Promise((ok) => { t = setTimeout(() => { again = true; ok(null); }, 8000); t.unref?.(); })]).finally(() => clearTimeout(t)); };

  /** The function or class whose name stands in this row. */
  const symbolIn = (file, row, name) => {
    const l = ws.symbolsIn(file).filter((s) => s.kind !== 'test' && (s.start === row + 1 || s.start <= row + 1 && s.end >= row + 1 && engine.headLine(s, lines(file)) === row + 1));
    return l.find((s) => s.name === name) ?? l.sort((a, b) => (a.end - a.start) - (b.end - b.start))[0] ?? null;
  };
  /** Ask where this call goes. Gives the functions of ours it reaches, [] for a library, null for "no answer". */
  const target = async (c) => {
    const defs = await ask(editor.definitions(c.file, ...c.pos));
    if (!defs?.length) return null;
    const ours = new Set(); let away = 0;
    for (const d of defs) {
      const rel = ws.rel(d.path);
      if (rel === c.file && d.row === c.pos[0] && Math.abs(d.col - c.pos[1]) < 2) return null; // it points at itself
      if (rel.startsWith('..') || path.isAbsolute(rel) || LIBRARY.test(rel)) { away++; continue; }
      if (!ws.files.has(rel)) return null; // a file Loupe does not read, such as built output
      if (rel === c.file && ws.files.get(rel).imports.some((i) => i.names.some((x) => x.alias === /^[\w$]*/.exec((lines(rel)[d.row] ?? '').slice(d.col))[0]) && Math.abs(i.line - d.row - 1) < 40 && /\b(import|require|from|use|using)\b/.test(lines(rel).slice(Math.max(0, i.line - 1), d.row + 1).join(' ')))) { again = true; return null; } // only as far as the import: it has not read the other file yet
      let s = symbolIn(rel, d.row, c.name);
      if (s?.kind === 'class' && !c.ref && !c.jsx) s = ws.built(s);
      if (s) ours.add((ws.same.get(s.id) ?? s).id);
    }
    if (ours.size > 1) { // a get and set pair, or one function written several times: one is enough
      const l = [...ours].map((x) => ws.byId.get(x));
      if (l.every((s) => s.file === l[0].file && s.name === l[0].name && s.container === l[0].container)) return [c.to?.find((x) => ours.has(x)) ?? l.at(-1).id];
    }
    if (ours.size) return [...ours];
    if (away === defs.length) return [];
    return c.sure || !defs.every((d) => ws.rel(d.path) === c.file) ? null : []; // a variable in this file, not a function
  };
  const settle = async (c) => { if (!c.pos || c.checked) return; const t = await target(c); if (t && gen === ws.links) { ws.relink(c, t); n++; } };

  // What it calls.
  const own = ws.files.get(facts.file).calls.filter((c) => !c.local && (whole ? c.line >= sym.start && c.line <= sym.end : c.line >= facts.start && c.line <= facts.end));
  await pool(own.slice(0, MANY), settle);

  // Who calls it.
  if (sym) {
    await pool([...ws.callersOf(id).map((c) => ws.files.get(c.file).calls.find((x) => x.line === c.line && x.name === c.name && x.from === c.from && x.pos?.[1] === c.pos?.[1])).filter(Boolean), ...ws.maybeCallers(id)].slice(0, MANY), settle);
    const row = engine.headLine(sym, lines(sym.file)) - 1, col = nameAt(lines(sym.file)[row] ?? '', sym.name);
    const refs = col < 0 ? [] : await ask(editor.references(sym.file, row, col)) ?? [];
    const mine = new Set([id, ...ws.above(id)]);
    await pool(refs.slice(0, MANY * 2), async (r) => {
      const file = ws.rel(r.path), f = ws.files.get(file);
      if (!f || file === sym.file && r.row === row) return;
      const known = f.calls.find((c) => c.pos && c.pos[0] === r.row && c.pos[1] === r.col);
      if (known) return settle(known);
      const text = lines(file)[r.row] ?? '', name = /^[\w$?!]+/.exec(text.slice(r.col))?.[0], from = ws.symbolAt(file, r.row + 1);
      const call = !!name && /^\s*(<[^()]*>)?(\.(call|apply))?\s*\(/.test(text.slice(r.col + name.length));
      if (!name || !call && (!from || from.kind === 'class') || /^\s*(import|from|export\s*[{*]|using|use|package|#include|\/\/|\*)/.test(text)) return;
      if (!call && f.calls.some((c) => c.ref && c.from === from.id && c.to?.includes(id))) return; // the first mention is enough
      const c = { file, name, recv: /[.>:]\s*$/.test(text.slice(0, r.col)) ? '?' : null, line: r.row + 1, endLine: r.row + 1, from: from?.id ?? null, args: '', argc: null, isNew: false, pos: [r.row, r.col], to: null, ...(call ? {} : { ref: true, how: 'value' }) };
      const t = await target(c);
      if (!t?.some((x) => mine.has(x)) || gen !== ws.links) return;
      f.calls.push(c); ws.relink(c, t); if (c.from) { const l = ws.callees.get(c.from); if (l) l.push(c); else ws.callees.set(c.from, [c]); }
      n++;
    });
  }
  return { n, again: again || !n };
}

const nameAt = (text, name) => { const m = new RegExp(`(?<![\\w$])${name.replace(/[^\w]/g, '\\$&')}(?![\\w$])`).exec(text); return m ? m.index : -1; };
async function pool(list, work, size = 8) { const q = [...list]; await Promise.all(Array.from({ length: size }, async () => { while (q.length) await work(q.shift()); })); }
