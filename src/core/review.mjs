// Turns a git diff into an ordered reading list: riskiest changed code first.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { langOf, isTestFile, isReadable } from './langs.mjs';

const run = promisify(execFile);
const git = async (root, args) => (await run('git', ['-c', 'core.quotepath=off', ...args], { cwd: root, maxBuffer: 64e6 })).stdout;

/** Changed line ranges per file. base: a branch or commit; default is everything not committed yet. */
export async function changedRanges(root, base) {
  if (base && !/^[\w./@~^-]+$/.test(base) || base?.startsWith('-')) throw new Error('That is not a valid branch or commit name.');
  try { await git(root, ['rev-parse', '--git-dir']); } catch { throw new Error('This folder is not a git repository, so there are no changes to review.'); }
  let ref = base ?? 'HEAD';
  if (base) { try { ref = (await git(root, ['merge-base', base, 'HEAD'])).trim(); } catch { throw new Error(`Git does not know "${base}".`); } }
  const files = new Map();
  let diff = '';
  try { diff = await git(root, ['diff', '--unified=0', '--no-color', '--no-ext-diff', '--relative', ref, '--']); } catch { /* no commits yet */ }
  let cur = null;
  for (const l of diff.split('\n')) {
    if (l.startsWith('+++ ')) { const f = l.slice(4).replace(/^b\//, '').replace(/\t$/, ''); cur = f === '/dev/null' ? null : f; if (cur) files.set(cur, []); }
    const m = /^@@ -\S+ \+(\d+)(?:,(\d+))? @@/.exec(l);
    if (m && cur) { const n = m[2] === undefined ? 1 : +m[2]; files.get(cur).push([+m[1], +m[1] + Math.max(n, 1) - 1, n === 0]); }
  }
  for (const f of (await git(root, ['ls-files', '-o', '--exclude-standard', '-z'])).split('\0')) if (f && isReadable(f)) files.set(f, 'new');
  return files;
}

export async function review(engine, base) {
  const { ws } = engine;
  const ranges = await changedRanges(ws.root, base);
  const items = [], other = [];
  for (const [file, hunks] of ranges) {
    if (!langOf(file) || !ws.files.has(file)) { other.push({ file, isNew: hunks === 'new' }); continue; }
    const hits = (s, e) => hunks === 'new' || hunks.some(([a, b]) => a <= e && b >= s);
    const pits = await engine.pitfalls(file);
    const covered = [];
    for (const s of ws.symbolsIn(file)) {
      if (s.kind === 'class' || s.isTest || !hits(s.start, s.end)) continue;
      if (covered.some((c) => c.start <= s.start && c.end >= s.end)) continue; // inner helper of a listed function
      covered.push(s);
      const callers = isTestFile(file) ? [] : ws.callersOf(s.id).filter((c) => !isTestFile(c.file));
      const tests = isTestFile(file) ? [] : ws.testsFor(s.id);
      const mine = pits.filter((p) => p.line >= s.start && p.line <= s.end);
      const outside = new Set(callers.filter((c) => c.file !== file).map((c) => c.file)).size;
      const reasons = [];
      let risk = Math.min(s.end - s.start, 120) / 30;
      for (const p of mine) risk += { high: 6, medium: 2.5, low: 0.5 }[p.severity];
      const hard = mine.filter((p) => p.severity !== 'low').length;
      if (hard) reasons.push(`${hard} pitfall${hard > 1 ? 's' : ''}`);
      if (callers.length) { risk += Math.min(callers.length, 12) / 2; reasons.push(`used in ${callers.length} place${callers.length > 1 ? 's' : ''}${outside ? `, ${outside} other file${outside > 1 ? 's' : ''}` : ''}`); }
      if (!isTestFile(file)) { if (tests.length) reasons.push(`${tests.length} test${tests.length > 1 ? 's' : ''}`); else { risk += callers.length ? 3 : 1; reasons.push('no tests found'); } }
      if (isTestFile(file)) risk = 0;
      items.push({ file, name: s.container ? `${s.container}.${s.name}` : s.name, start: s.start, end: s.end, risk: Math.round(risk * 10) / 10, level: risk >= 7 ? 'high' : risk >= 3 ? 'medium' : 'low', reasons, isNew: hunks === 'new', pitfalls: mine.length });
    }
    if (!covered.length) other.push({ file, isNew: hunks === 'new', lines: hunks === 'new' ? null : hunks[0]?.slice(0, 2) });
  }
  items.sort((a, b) => b.risk - a.risk || a.file.localeCompare(b.file));
  return { base: base ?? null, items, other };
}
