// Helps the AI look in the right places, most of all a small one. The parser cannot tell whether these spots are wrong,
// only that this is where mistakes usually hide: loops, joined conditions, neighbours in a list, and state shared between methods.
import { isTestFile } from './langs.mjs';
import { oneLine } from './parser.mjs';

const COMMENT = /^\s*(\/\/|\/?\*|#(?!\w)|--\s|<!--|"""|''')/;
/** A line without its text in quotes and its trailing comment, so words in messages do not count as code. */
const codeOnly = (l) => COMMENT.test(l) ? '' : l.replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`/g, '""').replace(/\s(\/\/|#\s).*$/, '');
const LOOP = /^\s*(?:\w+:\s*)?(?:\}?\s*(?:async\s+)?for|foreach|while|until|loop|do)\b(?!\s*(?:end|:\s*$))/;

export function spots(lines, from, to) {
  const out = [], add = (l, t) => { if (!out.some((x) => x.line === l && x.text === t)) out.push({ line: l, text: t }); };
  const indent = (l) => /^\s*/.exec(l)[0].replace(/\t/g, '    ').length;
  const inSwitch = (k, top) => { let d = indent(lines[k - 1]); for (let j = k - 1; j > top; j--) { const x = lines[j - 1]; if (!x.trim() || indent(x) >= d) continue; d = indent(x); if (/^\s*(case\b|default\s*:|switch\b)/.test(x)) return true; } return false; };
  for (let n = from; n <= to; n++) {
    const raw = lines[n - 1] ?? '', l = codeOnly(raw); if (!l.trim()) continue;
    if (LOOP.test(l) && n > from) {
      const depth = indent(raw), leave = []; let end = n;
      for (let k = n + 1; k <= to; k++) { const x = lines[k - 1]; if (!x.trim()) continue; if (indent(x) < depth || indent(x) === depth && !/^\s*[{}]/.test(x)) break; end = k; if (/^\s*(?:if .*\)?\s*)?(return|break|throw|raise)\b/.test(codeOnly(x)) && !(/^\s*break\b/.test(x) && inSwitch(k, n))) leave.push(k); if (indent(x) === depth && /^\s*\}/.test(x)) break; }
      add(n, `loop, L${n}${end > n ? `-${end}` : ''}${leave.length ? `, can be left early at ${leave.slice(0, 5).map((x) => `L${x}`).join(', ')}` : ''}. Follow it with no items, with one, and with several: does every item get its turn, and is what it keeps from one round right for the next?`);
      const tail = /\bwhile\s*(\(.*\))/.exec(codeOnly(lines[end - 1] ?? '')); if (/^\s*do\b/.test(l) && tail) add(end, `the loop goes on only while ${oneLine(tail[1], 90)}. Go through every kind of value it can meet: which ones stop it, and should they?`);
    }
    const joined = (l.match(/&&|\|\||\band\b|\bor\b/g) ?? []).length, nots = (l.match(/!(?!=)|\bnot\b/g) ?? []).length;
    if (joined >= 2 || joined && nots) add(n, `joined conditions: ${oneLine(raw.trim(), 130)}. Say in words exactly which cases get through, then compare with the comment, name or message beside it.`);
    else if (nots && /^\s*\}?\s*(?:else\s+)?(?:if|elif|unless|guard)\b/.test(l) && COMMENT.test(lines[n] ?? '') ) add(n, `a "not" next to a comment: ${oneLine(raw.trim(), 110)}. Does the block run in the cases the comment names?`);
    if (/\[\s*\w+\s*[-+]\s*1\s*\]|\.charAt\(\s*\w+\s*[-+]\s*1|\bat\(-1\)/.test(l)) add(n, `looks at a neighbour in a list: ${oneLine(raw.trim(), 110)}. Check the first and last item, and a start that is not 0.`);
    if (/\.(split|partition|indexOf|index|find|rfind|rsplit|lastIndexOf)\(/.test(l) && /,\s*1\)|partition|ndexOf|\.r?(find|index)\(/.test(l)) add(n, `cuts or finds text at a mark: ${oneLine(raw.trim(), 110)}. What if the mark is there twice, or not at all?`);
    if (/(?<![=!<>])=(?![=>]).*(\.(slice|filter|subList|substring|drop|take|skip)\(|\[[^\]]*:[^\]]*\])|\.(splice|clear|removeIf|drain)\(/.test(l)) add(n, `a list or text is cut or emptied: ${oneLine(raw.trim(), 110)}. Is every position, count or copy that refers to the old one brought up to date too?`);
    if (/[<>]=?/.test(l.replace(/<[\w\s,<>?[\]]*>|=>|->|<<|>>/g, '')) && /(total|count|size|length|len|pages?|limit|max|min|index|offset)\w*\(?\)?/i.test(l) && /^\s*\}?\s*(?:else\s+)?(?:if|elif|while|return)\b/.test(l) && !joined) add(n, `a limit: ${oneLine(raw.trim(), 110)}. Try zero, exactly at the limit, and one past it.`);
  }
  // A list only helps when it is short. Loops and conditions first.
  return out.slice(0, 9).sort((a, b) => a.line - b.line);
}

const CHANGE = (n) => new RegExp(`(?:^|[^\\w$])${n}\\s*(?:=(?![=>])|\\+\\+|--|[-+*/%|&^]=|\\?\\?=|\\|\\|=|\\[[^\\]]*\\]\\s*=(?!=))|(?:\\+\\+|--)${n}\\b|(?:^|[^\\w$])${n}(?:\\.\\w+)?\\.(?:push|pop|shift|unshift|splice|append|extend|insert|add|put|remove|delete|clear|set|addAll|removeIf|sort|length\\s*=(?!=))\\b`);

/** Fields this method uses that other methods of the class change: a method is only right together with those. */
export function sharedState(ws, about) {
  const sym = about && (ws.byId.get(about.id) ?? ws.symbolsIn(about.file ?? '').find((s) => s.start === about.start && s.end === about.end));
  if (!sym?.container || isTestFile(sym.file)) return [];
  const lines = ws.read(sym.file).split('\n'), text = lines.slice(sym.start - 1, sym.end).map(codeOnly).join('\n');
  const all = ws.symbolsIn(sym.file).filter((s) => s.container === sym.container && s.kind !== 'class' && s.id !== sym.id && !s.isTest);
  const lang = ws.files.get(sym.file)?.lang, names = new Map();
  const self = lang === 'go' ? /^func\s*\(\s*(\w+)\s/.exec(lines[ws.symbolsIn(sym.file).find((s) => s.id === sym.id)?.start - 1] ?? '')?.[1] : null;
  for (const m of text.matchAll(/(?:\b(?:this|self)\.|this->|(?<![\w@])@)(#?\w+)(?!\s*\()/g)) names.set(m[1], (names.get(m[1]) ?? 0) + 1);
  if (self) for (const m of text.matchAll(new RegExp(`\\b${self}\\.(\\w+)(?!\\s*\\()`, 'g'))) names.set(m[1], 1);
  if (/^(java|csharp|kotlin|scala|cpp|dart)$/.test(lang)) { // fields are written without "this"
    const box = ws.symbolsIn(sym.file).find((s) => s.kind === 'class' && s.name === sym.container), inside = (k) => all.some((s) => s.start <= k && s.end >= k) || sym.start <= k && sym.end >= k;
    if (box) for (let k = box.start; k <= Math.min(box.end, lines.length); k++) { const m = !inside(k) && /^\s+(?:@\w+\s+)*(?:(?:private|protected|public|internal|static|final|readonly|volatile|transient|var|val|late)\s+)+(?:[\w<>[\],.? ]+\s)?(\w+)\s*(?::[^=;]+)?(?:[=;]|$)/.exec(codeOnly(lines[k - 1])); if (m && !/\bfinal\b|\breadonly\b|\bval\b/.test(lines[k - 1]) && new RegExp(`\\b${m[1]}\\b`).test(text)) names.set(m[1], 1); }
  }
  const out = [];
  for (const [n] of names) {
    const re = CHANGE(n.replace(/[$#]/g, '\\$&')), by = [];
    for (const s of all) { if (/^(constructor|__init__|init|initialize)$/.test(s.name) || s.name === s.container) continue; const at = []; for (let k = s.start; k <= s.end; k++) if (re.test(codeOnly(lines[k - 1] ?? ''))) at.push(k); if (at.length) by.push({ s, at }); }
    if (by.length) out.push({ name: n, by });
  }
  return out.slice(0, 5);
}

/** How many values a call passes, or null when that cannot be read off the page (spread, several lines too long). */
function passed(text, name) {
  const at = new RegExp(`(?<![\\w$])${name.replace(/[$#]/g, '\\$&')}\\s*(?:<[^()]*>)?\\(`).exec(text); if (!at) return null;
  let d = 0, n = 0, any = false;
  for (let i = at.index + at[0].length; i < text.length; i++) {
    const c = text[i];
    if ('([{'.includes(c)) { d++; any = true; } else if (')]}'.includes(c)) { if (d === 0) return any ? n + 1 : 0; d--; } else if (c === ',' && !d) { if (!/^\s*\)/.test(text.slice(i + 1))) n++; } else if (/\S/.test(c)) any = true;
    if (!d && text.startsWith('...', i) || !d && c === '*' && /[(,]\s*$/.test(text.slice(0, i))) return null;
  }
  return null;
}

/** Things that do not match each other. Each is a question with the two sides already found, because small models agree too easily. */
export function oddities(ws, f, from, to) {
  const all = ws.read(f.file).split('\n'), out = [], add = (l, t) => { if (!out.some((x) => x.line === l && x.text === t)) out.push({ line: l, text: t }); };
  const rows = []; for (let n = from; n <= to; n++) rows.push([n, codeOnly(all[n - 1] ?? ''), all[n - 1] ?? '']);
  const body = rows.map((r) => r[1]).join('\n'), show = (n) => oneLine((all[n - 1] ?? '').trim(), 90);

  for (const c of f.calls ?? []) { // a call that hands over less than the function can take
    const s = ws.byId.get(c.id), name = c.name.split(/[.#:]/).pop(); if (!s || s.kind === 'class' || !s.params?.length) continue;
    const ps = s.params.filter((p) => !/^(self|cls|this)$/.test(p.name));
    for (const [n, l] of rows) if (n > from && new RegExp(`(?<![\\w$])${name.replace(/[$#]/g, '\\$&')}\\s*\\(`).test(l)) { const k = passed([l, ...rows.filter((r) => r[0] > n && r[0] < n + 8).map((r) => r[1])].join('\n'), name); if (k !== null && k < ps.length) add(n, `${name} can also take ${ps.slice(k).map((p) => p.name.replace(/^\W+/, '')).slice(0, 3).join(', ')}, but this call does not pass ${ps.length - k > 1 ? 'them' : 'it'}. What is different for the user because of that, and is the value at hand here?`); }
  }
  const sets = new Map(); // the same thing set in two different ways
  for (const [n, l] of rows) { const m = /(?:^|[;{(\s])(?:(?:this|self|\w+)(?:\.|->))*#?(\w+)(?:["']{0,2}\])?\s*(\+=|-=|\*=|\|\|=|\?\?=|=(?![=>~]))/.exec(l); if (m && n > from) (sets.get(m[1]) ?? sets.set(m[1], []).get(m[1])).push([n, m[2]]); const q = /\[\s*["'](\w+)["']\s*\]\s*(\+=|-=|=(?!=))/.exec(all[n - 1] ?? ''); if (q) (sets.get(q[1]) ?? sets.set(q[1], []).get(q[1])).push([n, q[2]]); }
  for (const [k, l] of sets) { const a = l.find((x) => x[1] === '=' && !/=\s*(0|-1|null|nil|None|undefined|""|\[\]|\{\}|false|true)\s*[;,]?\s*$/.test(codeOnly(all[x[0] - 1])) && !new RegExp(`=.*(?<![\\w$])${k}(?![\\w$])`).test(codeOnly(all[x[0] - 1]))), b = l.find((x) => x[1] !== '='); if (a && b && !/^(const|let|var|int|long|double|float)$/.test(k) && !new RegExp(`\\b(?:const|let|var|int|long|double|float|:=)\\s+${k}\\b`).test(all[a[0] - 1]) && Math.abs(a[0] - b[0]) < 12) add(a[0], `${k} is replaced here (\`${show(a[0])}\`), but on L${b[0]} it is added to (\`${show(b[0])}\`). Which of the two is right for this name?`); }
  const its = f.symbol && ws.byId.get(f.symbol.id), self = its && (f.lang === 'go' ? /^func\s*\(\s*(\w+)\s/.exec(all[its.start - 1] ?? '')?.[1] : 'this|self');
  if (self && its.container) { // one counter is cleared, and its twin is not
    const RESET = (k) => new RegExp(`\\b(?:${self})\\.(${k})\\s*(?:=\\s*(?:0|null|nil|None|undefined|false|\\[\\]|\\{\\})\\s*;?\\s*$|\\.(?:Store|set|reset|clear)\\((?:0|false|nil)?\\))`), names = new Map();
    for (const x of ws.symbolsIn(f.file)) if (x.container === its.container && x.kind !== 'class' && x.id !== its.id) for (let k = x.start; k <= x.end; k++) for (const m of codeOnly(all[k - 1] ?? '').matchAll(/\b\w+\.(#?_?[a-z]\w*)\s*(?:\+\+|\+=|\.(?:Add|Store|incrementAndGet|increment)\()/g)) names.set(m[1], k);
    for (const [n, l] of rows) { const m = RESET('#?_?[a-z]\\w*').exec(l); if (m) for (const [y, at] of names) if (y !== m[1] && y.toLowerCase().includes(m[1].replace(/^[#_]+/, '').toLowerCase()) && !new RegExp(`\\b${y}\\b`).test(body)) add(n, `${m[1]} is cleared here, but the related ${y} (counted up on L${at}) is not. Should it be?`); }
  }
  const sym = f.symbol && ws.byId.get(f.symbol.id); // a flag that is asked about here and that nothing ever sets
  if (sym?.container && sym.kind !== 'class') {
    const go = f.lang === 'go', me = go ? /^func\s*\(\s*(\w+)\s/.exec(all[sym.start - 1] ?? '')?.[1] : 'this|self';
    const own = [...ws.byId.values()].filter((x) => x.container === sym.container && x.kind !== 'class' && x.file.split('/').slice(0, -1).join('/') === f.file.split('/').slice(0, -1).join('/')), foreign = ws.symbolsIn(f.file).filter((x) => x.kind !== 'class' && x.container && x.container !== sym.container);
    const near = me ? [...ws.byId.values()].filter((x) => x.kind !== 'class' && !x.isTest && x.container && x.container !== sym.container && x.file.split('/').slice(0, -1).join('/') === f.file.split('/').slice(0, -1).join('/')).slice(0, 400) : [];
    if (me) for (const [n, l] of rows) for (const m of l.matchAll(new RegExp(`(?:\\bif\\b|\\bwhile\\b|\\bunless\\b|\\bnot\\b|!|&&|\\|\\|).*?\\b(?:${me})\\.(#?_?[a-z]\\w*)(?![\\w(.\\[])`, 'g'))) {
      const k = m[1], set = new RegExp(`(?<![\\w$])${k.replace(/#/g, '\\#')}\\b["']?\\s*(?::[^=;,]+)?(?:=(?![=>])|:(?!:)|\\+\\+|\\?\\?=|\\|\\|=)`), hit = own.some((x) => { const t = x.file === f.file ? all : ws.read(x.file).split('\n'); return t.slice(x.start - 1, x.end).some((y) => set.test(codeOnly(y)) || new RegExp(`&\\w+\\.${k}\\b`).test(y)); });
      if (hit || all.some((y, i) => set.test(codeOnly(y)) && !foreign.some((x) => x.start <= i + 1 && x.end >= i + 1)) || own.some((x) => (x.params ?? []).some((q) => q.name.replace(/^\W+/, '') === k))) continue;
      const kin = near.find((x) => ws.read(x.file).split('\n').slice(x.start - 1, x.end).some((y) => new RegExp(`\\.${k.replace(/#/g, '\\#')}\\s*=(?!=)`).test(codeOnly(y)))); if (kin) add(n, `${k} is asked about here, but Loupe found no line in ${sym.container} that sets it, while ${kin.container} next door does set its own. When would it ever change?`);
    }
  }
  for (const [n, l] of rows) { // worked out, then never used
    const m = /^\s*(?:(?:final|const|let|var|val|auto|int|long|double|float|boolean|bool|String|char)\s+)+(?:[\w<>[\],.?]+\s+)?(\w+)\s*(?::[^=]+)?=(?!=)/.exec(l) ?? /^\s*(\w+)\s*:=/.exec(l) ?? (/^python$/.test(f.lang) ? /^\s+([a-z]\w*)\s*=(?!=)/.exec(l) : null);
    if (m && n > from && m[1] !== '_' && !/,\s*$/.test(l) && (body.match(new RegExp(`(?<![\\w$])${m[1]}(?![\\w$])`, 'g')) ?? []).length === 1 && !rows.some((r) => new RegExp(`[{$]\\{?${m[1]}\\b`).test(r[2]))) add(n, `${m[1]} is worked out here and then never used. Which line below was meant to use it?`);
    // a list taken over without a copy, and then changed
    const s = /(?:^|\s)(\w+)\s*:?=\s*((?:\w+\.)+#?\w+|\w+)\s*;?\s*$/.exec(l);
    if (s && !/^(true|false|null|nil|None|undefined|\d+)$/.test(s[2]) && rows.some(([k, x]) => k > n && new RegExp(`\\bappend\\(\\s*${s[1]}\\b|\\b${s[1]}\\.(push|append|add|put|splice|sort|extend|update|insert|remove|clear|addAll)\\(`).test(x) || k > n && new RegExp(`\\b${s[2].replace(/\./g, '\\.')}\\.(push|append|add|splice|extend)\\(`).test(x))) add(n, `${s[1]} and ${s[2]} are the same list or object from here on, not a copy, and it is changed further down. Who else sees that change?`);
    if (/\{\s*\.\.\.[^{}]*,\s*\.\.\./.test(l)) add(n, `two objects are merged here, and the later one wins, even with values that are undefined. Is that the right way round?`);
    const u = /\b(\w*(?:Seconds|Secs?|_s|Millis|Ms|_ms|Minutes|Bytes|Kb|Mb))\b/.exec(l), other = u && /[<>]=?|[-+]/.test(l) && /\b([a-z]\w+)\s*(?:[<>]=?|[-+])\s*\w*|\w+\s*(?:[<>]=?|[-+])\s*([a-z]\w+)\b/.exec(l)?.slice(1).find((x) => x && x !== u[1]);
    if (other) { const made = rows.find(([k, x]) => k < n && new RegExp(`\\b${other}\\s*(?::[^=]+)?=.*\\b(1000|1_000|1024|60|3600)\\b`).test(x)); if (made) add(n, `${other} was multiplied or divided on L${made[0]} (\`${show(made[0])}\`), and here it meets ${u[1]}. Are both in the same unit?`); }
  }
  return out.slice(0, 7).sort((a, b) => a.line - b.line);
}

/** The findings of the second look that the main answer does not already mention. */
export function findings(text, main, f) {
  const last = text.split(/^## Findings\s*$/im)[1] ?? '', watch = /^## Watch out\s*\n([^]*?)(?=^## |$(?![^]))/im.exec(main)?.[1] ?? '';
  const [a, b] = f.scope === 'whole' ? [f.symbol.start, f.symbol.end] : [f.start, f.end], told = new Set(f.pitfalls.map((p) => p.line));
  // The same line can have two different problems, so the words have to be alike too.
  const bag = (t) => new Set(t.toLowerCase().match(/[a-z_][\w.]{3,}/g) ?? []), risks = watch.split(/\n(?=\s*[-*])/).map((t) => ({ t: bag(t), at: [...t.matchAll(/\bL(\d+)(?:\s?[-–]\s?L?(\d+))?/g)].map((m) => [+m[1], +(m[2] ?? m[1])]) }));
  const same = (line, t) => { const w = bag(t); return risks.some((r) => { const like = [...w].filter((k) => r.t.has(k)).length / Math.max(1, Math.min(w.size, r.t.size)), away = Math.min(...r.at.map(([x, y]) => line < x ? x - line : line > y ? line - y : 0)); return away <= 1 && like >= .22 || away <= 25 && like >= .3; }); };
  const out = [];
  for (const l of last.split('\n')) {
    const m = /^\s*[-*]\s*\**\[?(high|medium|low)\]?\**:?\s*\**L(\d+)(?:\s?[-–]\s?L?\d+)?\**\s*(?:(?:and|,|with)\s*L\d+\s*)*\**:?\**\s*(.+)$/i.exec(l); if (!m) continue;
    const line = +m[2]; if (line < a || line > b || told.has(line) || same(line, m[3]) || out.length >= 3) continue;
    told.add(line); out.push({ severity: m[1].toLowerCase(), line, text: m[3].trim() });
  }
  return out;
}
