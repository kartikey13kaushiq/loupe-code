// Reads code in a language Loupe has no grammar for. It relies on what almost all languages share:
// words like "function" and "if", brackets, "end" markers, and indentation.
import { VNode, Source, calleeNode } from './neutral.mjs';
import { isKnownCode } from './langs.mjs';

const W = (s) => s.trim().split(/\s+/).join('|');
// Comment marks by file type. For a type not listed, the text itself decides.
const COMMENTS = [
  [/^coffee$/, { line: ['#'], block: [['###', '###']] }], [/^(vim)$/, { first: '"' }], [/^(pas|pp|dpr|lpr|inc|dfm)$/, { line: ['//'], block: [['{', '}'], ['(*', '*)']] }], [/^(vb|vbs|bas|cls|frm)$/, { line: ["'", 'rem '] }],
  [/^(f|for|f77|f90|f95|f03|f08|fypp|ftn)$/, { line: ['!'] }], [/^(cob|cbl|cpy|cobol)$/, { line: ['*>'], col7: true }], [/^(abap)$/, { line: ['"'], first: '*' }],
  [/^(sql|pls|plsql|pkb|pks|prc|fnc|trg|ddl|dml|hql|tpb|tps|vw|typ)$/, { line: ['--'], block: [['/*', '*/']] }], [/^(hs|lhs|elm|purs|idr|agda|lean|dhall)$/, { line: ['--'], block: [['{-', '-}'], ['/-', '-/']] }],
  [/^(lua|vhd|vhdl|ada|adb|ads|e|occ|applescript|scpt)$/, { line: ['--'], block: [['(*', '*)']] }], [/^(m|erl|hrl|tex|sty|pro|prolog|plg|mat|oct|ps)$/, { line: ['%'], block: [['/*', '*/'], ['%{', '%}']] }],
  [/^(ml|mli|fs|fsi|fsx|sml|sig|v|thy|re)$/, { line: ['//'], block: [['(*', '*)'], ['/*', '*/']] }], [/^(asm|s|nasm|a51|inc)$/, { line: [';', '//', '@', '# '], block: [['/*', '*/']] }],
  [/^(lisp|scm|clj|ahk|ini|au3|nsi|reg)$/, { line: [';'], block: [['/*', '*/'], ['#cs', '#ce']] }], [/^(html?|xml|xaml|svg|xsl|xslt|jsp|aspx|cshtml|razor|vue|svelte|astro)$/, { block: [['<!--', '-->'], ['/*', '*/']], line: ['//'] }],
  [/^(bat|cmd)$/, { line: ['rem ', '::'] }], [/^(py|rb|sh|bash|zsh|fish|ksh|pl|pm|r|jl|nim|ex|exs|cr|yml|yaml|toml|tf|tcl|awk|mk|make|dockerfile|cmake|coffee|gd|raku|rakumod|p6|conf|properties|nix|bzl|star|robot|feature|gemspec|rake|ps1|psm1|elv|nu|sed)$/, { line: ['#'], block: [['<#', '#>']] }],
  [/^(apl|dyalog)$/, { line: ['⍝'] }], [/^(sas|do|ado|sps)$/, { line: ['//'], block: [['/*', '*/']], first: '*' }], [/^(st|factor|forth|fth|4th)$/, { line: ['\\ ', '! '], block: [['( ', ')'], ['"', '"']] }],
];
const C_LIKE = { line: ['//'], block: [['/*', '*/']] };

function commentStyle(ext, text) {
  const hit = COMMENTS.find(([re]) => re.test(ext));
  if (hit) return hit[1];
  const head = text.slice(0, 20000), n = (re) => (head.match(re) ?? []).length;
  const score = [[n(/^\s*\/\//gm) + n(/\/\*/g) * 2, C_LIKE], [n(/^\s*#(?!include|define|if|endif|pragma)/gm), { line: ['#'] }], [n(/^\s*--/gm), { line: ['--'], block: [['{-', '-}'], ['/*', '*/']] }], [n(/^\s*;/gm), { line: [';'] }], [n(/^\s*%/gm), { line: ['%'] }], [n(/^\s*'/gm), { line: ["'"] }]].sort((a, b) => b[0] - a[0])[0];
  return score[0] ? score[1] : C_LIKE;
}

/** Same length as the text, with the inside of strings and comments blanked, so brackets and words in them do not count. */
export function mask(text, ext) {
  const st = { ...commentStyle(ext, text), ...(/^(f|for|f77|ftn)$/.test(ext) ? { fixed: true } : {}) }, out = text.split(''), comments = [], strings = [];
  const blank = (a, b) => { for (let i = a; i < b; i++) if (out[i] !== '\n') out[i] = ' '; };
  const low = text.toLowerCase();
  const quotes = st.line?.includes("'") ? '"' : st.line?.includes('"') ? "'`" : '"\'`';
  // "text #{code} text": what sits inside the marker is code again, quotes and all.
  const hole = /^(rb|cr|coffee|ex|exs)$/.test(ext) ? ['#{', '}'] : /^(sh|bash|zsh|ksh|fish)$/.test(ext) ? ['$(', ')'] : /^(kt|kts|groovy|gradle|dart|scala|jl|hx)$/.test(ext) ? ['${', '}'] : ext === 'swift' ? ['\\(', ')'] : null;
  const longText = /^(sh|bash|zsh|ksh|fish|pl|pm|rb|cr|php|sql|pls|plsql|pkb|pks|ex|exs|clj|rs|tcl|jl|r|lisp|el|scm|awk|nix|vim_)$/.test(ext); // text may run over several lines
  const noEscape = /^(sql|pls|plsql|pkb|pks|tpb|tps|pas|pp|dpr|cob|cbl|cpy|vb|vbs|bas|abap|f|for|f77|f90|f95|f03|f08|fypp|sas|vim|bat|cmd)$/.test(ext);
  /** Walk code from i. Inside a hole, stop at its closing mark. */
  const scan = (i, close) => {
    let lineStart = i ? text.lastIndexOf('\n', i - 1) + 1 : 0, depth = 0;
    while (i < text.length) {
      const ch = text[i];
      if (ch === '\n') { i++; lineStart = i; continue; }
      if (close) { if (ch === (close === '}' ? '{' : '(')) depth++; else if (ch === close && depth-- === 0) return i; }
      if (ch === '\\' && /["'`]/.test(text[i + 1] ?? '') && !noEscape && !/^(hs|m|matlab|jl)$/.test(ext)) { i += 2; continue; }
      if (st.fixed && i === lineStart && /[cC*!]/.test(ch) || st.col7 && i === lineStart && /^.{6}[*/]/.test(text.slice(i, i + 7)) || st.first && ch === st.first && !text.slice(lineStart, i).trim()) { let e = text.indexOf('\n', i); if (e < 0) e = text.length; comments.push([i, e]); blank(i, e); i = e; continue; }
      const bl = st.block?.find(([a]) => text.startsWith(a, i));
      if (bl) { let e = text.indexOf(bl[1], i + bl[0].length); e = e < 0 ? text.length : e + bl[1].length; comments.push([i, e]); blank(i, e); i = e; continue; }
      const ln = st.line?.find((a) => low.startsWith(a, i) && (!/^rem|^@$|^# $|^! |^\\ /.test(a) || /^\s*$/.test(text.slice(lineStart, i)) || a === '\\ '));
      if (ln && !(ln === '//' && text[i - 1] === ':') && !(ln === '#' && /[$\w{\\]/.test(text[i - 1] ?? ' '))) { let e = text.indexOf('\n', i); if (e < 0) e = text.length; comments.push([i, e]); blank(i, e); i = e; continue; }
      if (quotes.includes(ch)) {
        const q = ch, triple = q === '"' ? !noEscape && !/^(tcl|st|sh|bash)$/.test(ext) : q === "'" && /^(coffee|nix|mojo|robot|toml|bzl|star|cr)$/.test(ext);
        const tri = triple && text.startsWith(q.repeat(3), i) ? q.repeat(3) : q;
        if (q === "'" && tri === q && !/^(sh|bash|zsh|ksh|fish|pl|pm|rb|php|sql|pls|pkb|pks|plsql|tps|tpb)$/.test(ext) && (/[\w)\]]/.test(text[i - 1] ?? '') && !noEscape || !/^'(\\.|[^'\\\n])*'/.test(text.slice(i, i + 4000)))) { i++; continue; } // f', 'a, x' and other uses that are not quotes
        let j = i + tri.length, from = i + 1;
        while (j < text.length && !text.startsWith(tri, j)) {
          if (hole && q !== "'" && text.startsWith(hole[0], j) && text.slice(j, j + 3) !== '$((') { blank(from, j); j = scan(j + hole[0].length, hole[1]) + 1; from = j; continue; }
          if (text[j] === '\\' && !noEscape && !(q === "'" && /^(sh|bash|zsh|ksh)$/.test(ext))) j++;
          if (text[j] === '\n' && tri === q && q !== '`' && !longText) break;
          j++;
        }
        const e = Math.min(text.length, j + (text.startsWith(tri, j) ? tri.length : 0));
        strings.push([i, e]); blank(from, Math.max(from, e - 1)); i = Math.max(e, i + 1); continue;
      }
      i++;
    }
    return i;
  };
  scan(0, null);
  strings.sort((x, y) => x[0] - y[0]);
  return { masked: out.join(''), comments, strings };
}

const MOD = W(`public private protected internal static final abstract virtual override async export exports default pub inline extern unsafe partial sealed open local global shared friend overrides overridable shadows function create replace or editionable noneditionable aggregate recursive pure elemental impure external const constexpr noinline suspend operator tailrec fileprivate mutating class threadsafe entry remote rpc view returns declare testmethod webservice without with sharing virtual member map order overriding instantiating not deterministic pipelined`);
const FN = W(`function func fun fn def defn defp sub proc procedure method subroutine routine macro task action defmacro constructor destructor ctor init lambda trigger event operation gen word defun fonction funktion funcion função let\\s+rec define\\s+function`);
const CLS = W(`class interface trait struct module protocol enum record namespace object mixin contract program unit package union actor service entity component instance typeclass architecture library category form resource message schema model type table view`);
const NOTNAME = new Set('if else elif elseif elsif for foreach while until do switch case when match select try catch except finally return throw raise with using lock synchronized unless loop repeat sizeof typeof new delete and or not in is as then end begin print echo assert defined await yield super this self var val let const dim set my our local import include require from where function func fun fn def sub proc procedure method class struct enum of to by into values insert update exec execute call perform goto'.split(' '));

export function readAny(text, ext) {
  const src = new Source(text), { masked, comments, strings } = mask(text, ext);
  const L = [];
  { let at = 0; for (const l of masked.split('\n')) { const ind = /^\s*/.exec(l)[0].replace(/\t/g, '    ').length; L.push({ s: at + (/^\s*/.exec(l)[0].length), e: at + l.trimEnd().length, t: l.trim(), ind, raw0: at }); at += l.length + 1; } }
  if (/^(pas|pp|dpr|lpr|sql|pls|plsql|pkb|pks|tpb|prc|fnc|trg|f|for|f77|f90|f95|f03|f08|fypp|vb|bas|vbs|adb|cob|cbl|fs|fsx|ml|sml|lua)$/.test(ext)) for (let r = 0; r < L.length; r++) {
    // A condition over several lines counts as one line, up to its THEN.
    if (/^(else\s*if|elsif|elseif|elif|if|while)\b/i.test(L[r].t.replace(/^end\s+/i, '')) && !/^(end\s*if|end\s*while)\b/i.test(L[r].t)) {
      const want = /^while/i.test(L[r].t) ? /\b(do|loop)\b/i : /\bthen\b/i;
      if (!want.test(L[r].t) && !/;\s*$/.test(L[r].t)) for (let k = r + 1; k < Math.min(L.length, r + 25); k++) { if (/;\s*$|^(if|for|return|begin|end)\b/i.test(L[k].t)) { if (!want.test(L[k].t)) break; } if (want.test(L[k].t)) { L[r].e = L[k].e; for (let i = r + 1; i <= k; i++) { L[r].t += ' ' + L[i].t; L[i].t = ''; } break; } }
    }
    if (/^(sql|pls|plsql|pkb|pks|tpb|prc|fnc|trg)$/.test(ext) && /^([\w.()%]+(?:\s+(?:constant\s+)?[\w.%()]+)?\s*:=|return\b|select\b|insert\b|update\b|delete\b|merge\b|with\b)/i.test(L[r].t) && !/;/.test(L[r].t)) for (let k = r + 1; k < Math.min(L.length, r + 200); k++) if (/;/.test(L[k].t)) { L[r].e = L[k].e; for (let i = r + 1; i <= k; i++) { L[r].t += ' ' + L[i].t; L[i].t = ''; } break; }
    const m = /^end\s+(?=else\b)/i.exec(L[r].t); if (m) { L[r].s += m[0].length; L[r].t = L[r].t.slice(m[0].length); } // end else begin
  }
  const cobol = /^(cob|cbl|cobol|cpy)$/.test(ext), asm = /^(asm|s|nasm|a51)$/.test(ext), sql = /^(sql|pls|plsql|pkb|pks|prc|fnc|trg|ddl|dml|hql|tpb|tps|vw|typ)$/.test(ext);
  const braces = (masked.match(/\{\s*$/gm) ?? []).length + (masked.match(/^\s*\{/gm) ?? []).length;
  const useBraces = !/^(cr|rb|jl|lua|ex|exs|vb|vbs|bas|pas|pp|dpr|lpr|sql|pls|plsql|pkb|pks|tpb|tps|cob|cbl|cpy|f|for|f77|f90|f95|f03|f08|fypp|vim|adb|ads|sas|abap)$/.test(ext) && braces >= 1 && braces * 40 > L.length / 4;

  const mk = (type, s, e) => new VNode(type, src, s, e);
  if (!isKnownCode(ext)) { // an ending we have never seen: make sure this is code and not prose or data
    const real = L.filter((l) => l.t), codey = real.filter((l) => /[;{}()=]\s*$|[:,]$|^\s*(end|else|return)\b|\w\(.*\)|[:<]?=|->|=>/.test(l.t)).length;
    if (codey < real.length * 0.4) return mk('program', 0, text.length);
  }
  const pair = new Map(); { const st = []; for (let k = 0; k < masked.length; k++) if (masked[k] === '{') st.push(k); else if (masked[k] === '}' && st.length) pair.set(st.pop(), k); }
  const matchBrace = (i) => pair.get(i) ?? masked.length - 1;
  const rowOf = (i) => src.pos(i).row;
  const closer = /^(end\b|end[a-z]+\b|done\b|fi\b|esac\b|\}|\)|\]|next\b|loop\b|wend\b|until\b|od\b|endif|endfor|endwhile|endfunction|end-\w+)/i;
  const middle = /^(else|elif|elsif|elseif|elsf|catch|except|exception|rescue|finally|ensure|begin|is\b|as\b|then|do\b|when|case|default|var\b|declare|\{|where|implementation|private|public|protected)\b|^[{(]|^\} *(else|catch|finally)/i;

  /** Where the block that starts on row `r` ends. */
  const blockEnd = (r) => {
    const first = L[r];
    if (shell && /^(if|while|until|for|select|case|elif|else)\b/.test(first.t)) { // counted by their closing words
      let d = 0; const up = /(?:^|[;&|(]\s*|\b(?:then|do|else)\s+)(if|case)\b|(?:^|[;&|]\s*|\s)(do)\b(?!\w)/g, down = /(?:^|[;&|]\s*|\s)(fi|esac|done)\b/g;
      const loopOnly = /^(while|until|for|select)\b/.test(first.t);
      for (let k = r; k < L.length; k++) { const x = L[k].t; if (!x) continue; if (k > r && d === (loopOnly ? 1 : 1) && /^(elif|else)\b/.test(x) && !loopOnly && !/^case/.test(first.t)) return k - 1; const a = (x.match(up) ?? []).length + (k === r && /^(elif|else)\b/.test(x) ? 1 : 0), b = (x.match(down) ?? []).length; d += a - b; if (d <= 0 && (k > r || b)) return k; }
    }
    if (useBraces) {
      // The opening bracket is on this line, or alone on one of the next few.
      if (tcl) { let z = 0; for (let i = first.e - 1; i >= first.s; i--) { if (masked[i] === '}') z++; else if (masked[i] === '{' && --z < 0) return rowOf(matchBrace(i)); } if (/\}\s*$/.test(first.t)) return r; }
      let k = r, d = 0;
      for (; k < Math.min(L.length, r + 25); k++) {
        for (let i = L[k].s; i < L[k].e; i++) { const c = masked[i]; if (c === '(' || c === '[') d++; else if (c === ')' || c === ']') d--; else if (c === '{' && d <= 0) return rowOf(matchBrace(i)); else if (c === ';' && d <= 0) return k; }
        if (k > r && d <= 0 && L[k].t && !/^[{,:)]|^(where|throws|extends|implements|with|returns?|->)/.test(L[k].t) && !/[,(:]$/.test(L[k - 1].t)) break;
      }
      if (k >= r + 25) return r;
    }
    let last = r;
    for (let k = r + 1; k < L.length; k++) {
      const l = L[k];
      if (!l.t) continue;
      if (l.ind > first.ind) { last = k; continue; }
      if (/^\)/.test(l.t) && l.ind === first.ind && /(\bis|\bas|[:={]|\bdo|\bthen|->)\s*$/i.test(l.t)) { last = k; continue; } // the end of a long list of inputs, not of the block
      if (l.ind === first.ind && closer.test(l.t)) { last = k; break; }
      if (l.ind === first.ind && k <= r + 2 && /^(begin|\{|is|as|var|declare|do|then)\b|^\{/i.test(l.t)) { last = k; continue; }
      if (l.ind === first.ind && last > r && /^(begin|exception|declare|var)\b/i.test(l.t)) { last = k; continue; }
      if (l.ind < first.ind || !/^(\)|->|=>|\|)/.test(l.t)) break;
      last = k;
    }
    return last;
  };

  const shell = /^(sh|bash|zsh|ksh)$/.test(ext);
  const tcl = /^(tcl|test|tm|itcl|exp)$/.test(ext) , words = tcl || /^(fish|nu|elv|bat|cmd)$/.test(ext);
  const memo = new Map();
  const declare = (l, r) => { const k = l.s; if (memo.has(k)) return memo.get(k); const d = declare0(l, r); memo.set(k, d); return d; };
  const declare0 = (l, r) => {
    const t = l.t;
    if (tcl) { const m = /^(?:proc|method|(?:::)?snit::(?:type)?method|typemethod|(?:::)?critcl::cproc)\s+([^\s{}]+)/.exec(t); if (m) return { kind: 'fn', name: m[1], at: m[0].length - m[1].length }; const k = /^(?:oo::class create|(?:::)?snit::type|itcl::class|class create)\s+([^\s{}]+)/.exec(t); if (k) return { kind: 'class', name: k[1], at: k[0].length - k[1].length }; if (/^test\s+\S+/.test(t)) return { kind: 'test', name: /^test\s+(\S+)/.exec(t)[1] }; return null; }
    if (/^(m|mm|h)$/.test(ext)) { // Objective-C
      const k = /^@(interface|implementation|protocol)\s+(\w+)(?!\s*;)/.exec(t); if (k) return { kind: 'class', name: k[2], until: /^@end\b/ };
      const m = /^[-+]\s*\((?:[^()]|\([^()]*\))*\)\s*(\w+)/.exec(t); if (m) return { kind: 'fn', name: m[1], at: m[0].length - m[1].length };
    }
    if (/^(f|for|f77|f90|f95|f03|f08|fypp|ftn)$/.test(ext)) {
      const m = /^(?!end\b)(?:(?:pure|elemental|impure|recursive|module|non_recursive)\s+)*(?:(?:integer|real|complex|logical|character|type|class|double\s+precision)\s*(?:\([^)]*\)|\*\d+)?\s+)?(?:(?:pure|elemental|recursive|module)\s+)*(?:function|subroutine|program)\s+(\w+)/i.exec(t); if (m) return { kind: 'fn', name: m[1], at: m[0].length - m[1].length };
      if (/^module\s+procedure\b/i.test(t)) { const k = /^module\s+procedure\s+(\w+)\s*$/i.exec(t); return k ? { kind: 'fn', name: k[1], at: k[0].length - k[1].length } : null; }
    }
    if (/^(tf|hcl)$/.test(ext)) { const m = /^(resource|data|module|variable|output|provider|locals|job|task|group|source|build)\b\s*(?:"([^"]*)")?\s*(?:"([^"]*)")?\s*\{/.exec(text.slice(l.s, l.e)); return m ? { kind: 'class', name: m[3] ?? m[2] ?? m[1] } : null; }
    { const m = /^(TEST(?:_F|_P|_CASE\w*)?|SCENARIO|TEMPLATE_TEST_CASE|BOOST_AUTO_TEST_CASE|DEFINE_TEST)\s*\(\s*(.+?)\s*\)?\s*\{?$/.exec(text.slice(l.s, l.e)); if (m && useBraces) return { kind: 'test', name: m[2].replace(/^"|"$/g, '').replace(/",\s*".*$/, '') }; if (/^[A-Z][A-Z0-9_]*\s*\(/.test(t) && useBraces) return null; } // MACROS("...") { are not functions
    if (cobol) {
      let m = /^([A-Z0-9][\w-]*)\s+SECTION\s*\.$/i.exec(t); if (m) return { kind: 'fn', name: m[1], para: true };
      m = /^([A-Z0-9][\w-]*)\s*\.$/i.exec(t); if (m && l.ind <= 8 && !/^(end|exit|goback|stop|procedure|data|environment|identification|working-storage|file|linkage|configuration|input-output|file-control|else|continue)\b|^end-/i.test(m[1]) && procStart >= 0 && r > procStart) return { kind: 'fn', name: m[1], para: true };
      m = /^PROGRAM-ID\s*\.\s*([\w-]+)/i.exec(t); if (m) return { kind: 'mod', name: m[1] };
      return null;
    }
    if (asm) { const m = /^([A-Za-z_.$][\w.$]*):(?!:)/.exec(t); return m && !/^\.?L\w*\d|^\./.test(m[1]) ? { kind: 'fn', name: m[1], para: true } : null; }
    let m = new RegExp(`^(?:(?:${MOD})\\s+)*(?:${FN})!?\\s+(?:body\\s+)?(?:if\\s+not\\s+exists\\s+)?(?:\\([^)]*\\)\\s*)?([A-Za-z_$À-ɏ][\\w$.:À-ɏ'?!#-]*)`, 'i').exec(t);
    if (m && !NOTNAME.has(m[1].toLowerCase()) && !/^(function|sub|proc\w*)\s+(is|as|end)\b/i.test(t) && !(/^let/i.test(t))) return { kind: /^(create\s+(or\s+replace\s+)?)?trigger/i.test(t) ? 'fn' : 'fn', name: m[1].replace(/[:.]+$/, ''), at: m[0].length - m[1].length };
    m = /^(?:test|it|describe|scenario|context)\s*[:( ]\s*(["'][^"']*["']|.+?)\s*[,{:]?\s*$/i.exec(text.slice(l.s, l.e)); if (m && /^(test|it|scenario)\b/i.test(t) && /["']|:$|^scenario/i.test(t)) return { kind: 'test', name: m[1].replace(/^["']|["']$/g, '') };
    m = new RegExp(`^(?:(?:${MOD})\\s+)*(${CLS})\\s+(?:body\\s+)?(?:if\\s+not\\s+exists\\s+)?["\`]?([A-Za-z_$][\\w$.:-]*)`, 'i').exec(t);
    if (m && !NOTNAME.has(m[2].toLowerCase()) && !/[=;]\s*$/.test(t.replace(/=\s*(class|record|struct|object|interface)\b.*$/i, '')) && !/^\s*\w+\s*[=(:]/.test(t)) return { kind: /^(module|namespace|program|unit|package|library)$/i.test(m[1]) ? 'mod' : 'class', name: m[2], at: m[0].length - m[2].length };
    m = /^(?:type\s+)?([A-Z]\w*)\s*=\s*(?:packed\s+)?(class|record|interface|object)\b/i.exec(t); if (m) return { kind: 'class', name: m[1] };
    m = /^(fs|fsx|fsi|sml|sig|ml|v|code|fun|lean|roc)$/.test(ext) && /^(?:let|val|and|def)\s+(?:rec\s+|inline\s+|private\s+|mutable\s+)*([a-z_]\w*'?)\s+(?![=:])[^=]*=/.exec(t); if (m) return { kind: 'fn', name: m[1] }; // F#, ML
    m = /^([A-Za-z_$][\w$]*)\s*(?::=|=|<-|:)\s*(?:async\s+)?(?:function|func|fn|proc|lambda|\\|\([^()]*\)\s*(?:=>|->))/.exec(t); if (m) return { kind: 'fn', name: m[1] };
    // Type name(args) {   and   name(args) {
    m = /^(?:[\w$<>[\],.*&:?@]+\s+)*[*&]?([A-Za-z_$~][\w$:~]*)\s*(?:<[^<>]*>)?\s*\(([^;]*)$/.exec(t);
    if (m && useBraces && !NOTNAME.has(m[1].toLowerCase()) && !/^(return|new|else|throw|await|yield|delete|case|var|let|const)\b/.test(t) && !/[=;]/.test(t.slice(0, t.indexOf('(')))) {
      const e = blockEnd(r); const seg = masked.slice(l.s, L[Math.min(e, r + 25)].e); const open = seg.indexOf('('); let d = 0, k = open; for (; k < seg.length; k++) { if (seg[k] === '(') d++; else if (seg[k] === ')' && --d === 0) break; }
      if (/^\s*[^;=]{0,160}?\{/.test(seg.slice(k + 1)) && !/^\s*[.,)]/.test(seg.slice(k + 1))) return { kind: 'fn', name: m[1].replace(/^.*::/, '') };
    }
    return null;
  };
  const procStart = cobol ? L.findIndex((l) => /^PROCEDURE\s+DIVISION/i.test(l.t)) : -1;

  const calls = (s, e, into) => {
    const seg = masked.slice(s, e), taken = [];
    const add = (a, b, as, ae) => { const c = mk('call', s + a, s + ae); c.add(calleeNode(src, s + a, s + b), 'function'); const g = mk('argument_list', s + as, s + ae); { const inside = masked.slice(s + as + 1, s + ae - 1); if (ae > as) { let d = 0, n = inside.trim() || /\S/.test(text.slice(s + as + 1, s + ae - 1)) ? 1 : 0; for (const x of inside) if ('([{'.includes(x)) d++; else if (')]}'.includes(x)) d--; else if (x === ',' && !d) n++; g.count = n; } else g.count = null; } c.add(g, 'arguments'); taken.push([a, b]); into.add(c); return c; };
    for (const m of seg.matchAll(/[A-Za-z_$@À-ɏ][\w$À-ɏ]*(?:(?:\.|::|->|:|\?\.|\\|#)[A-Za-z_$][\w$]*)*[?!']?\s*\(/g)) {
      const name = m[0].slice(0, -1).trimEnd(), last = name.split(/\.|::|->|:|\\|#/).pop();
      if (NOTNAME.has(last.toLowerCase()) && last === name) continue;
      let d = 0, k = m.index + m[0].length - 1; for (; k < seg.length; k++) { if (seg[k] === '(') d++; else if (seg[k] === ')' && --d === 0) break; }
      add(m.index, m.index + name.length, m.index + m[0].length - 1, Math.min(seg.length, k + 1));
    }
    if (shell) for (const m of seg.matchAll(/(?:^|[;&|(`\n]|\$\(|\b(?:then|do|else|if|while|until|elif)\s|!\s)\s*([A-Za-z_][\w:.-]*)(?=\s|$|[;)&|])(?!\s*=)/g)) { const a = m.index + m[0].length - m[1].length; if (NOTNAME.has(m[1].toLowerCase()) || /^(then|do|else|if|while|until|elif|fi|done|esac|in|local|export|unset|readonly|declare|typeset|shift|set|eval|command|builtin|return|exit|break|continue)$/.test(m[1]) || taken.some(([x, y]) => a >= x && a < y)) continue; add(a, a + m[1].length, a + m[1].length, a + m[1].length); }
    const kw = cobol ? /\b(?:PERFORM|CALL)\s+["']?([\w-]+)/gi : asm ? /\b(?:call|bl|blx|jsr|jal|bsr|callq)\s+([\w.$@]+)/gi : /\b(?:call|exec|execute|perform|gosub|do|run|invoke)\s+([A-Za-z_][\w.$-]*)/gi;
    for (const m of (cobol ? text.slice(s, e) : seg).matchAll(kw)) { const a = m.index + m[0].length - m[1].length; if (NOTNAME.has(m[1].toLowerCase()) || /^(varying|until|times|immediate|statistics|format)$/i.test(m[1]) || taken.some(([x, y]) => a >= x && a < y)) continue; add(a, a + m[1].length, a + m[1].length, a + m[1].length); }
    for (const m of seg.matchAll(/[A-Za-z_$][\w$'?!-]*/g)) if (!NOTNAME.has(m[0].toLowerCase()) && !taken.some(([x, y]) => m.index >= x && m.index < y)) into.add(mk('identifier', s + m.index, s + m.index + m[0].replace(/-+$/, '').length));
    let lo = 0, hi = strings.length; while (lo < hi) { const m = (lo + hi) >> 1; if (strings[m][0] < s) lo = m + 1; else hi = m; }
    for (; lo < strings.length && strings[lo][1] <= e; lo++) into.add(mk('string', ...strings[lo]));
    return into;
  };

  const strip = (s, e) => { while (e > s && /[\s{:]/.test(masked[e - 1])) e--; return [s, e]; };
  const condOf = (l, word) => { let [s, e] = strip(l.s + word, l.e); const t = masked.slice(s, e); const m = (/^(fs|fsx|ml|sml|pas|pp|dpr|vb|bas|lua|code|cob|cbl|f\w*|sql|pls|pkb|tpb)$/.test(ext) && /\s+then\b.*$/i.exec(t)) || /\s+(then|do|loop|is|begin|with|of)(\s+begin)?\s*$/i.exec(t); if (m) e -= m[0].length; while (s < e && /\s/.test(masked[s])) s++; const v = mk('x_cond', s, e); calls(s, e, v); return v; };

  /** Statements between two rows. */
  const body = (from, to, parent, one) => {
    if (one) to = L.length - 1;
    let r = from;
    const only = one;
    while (r <= to && !(only && parent.namedChildren.length)) {
      const l = L[r];
      if (!l.t || /^[\s{}()[\];,]*$/.test(l.t) || /^(begin|end|end\s*[;.]|then|do|fi|done|esac|end[-\s]?\w*\s*[;.]?|exit\.)$/i.test(l.t)) { r++; continue; }
      const t = l.t.replace(/^\}\s*/, ''), lead = l.t.length - t.length, low = t.toLowerCase();
      const at = { ...l, s: l.s + lead, t };
      const d = declare(at, r);
      if (d) {
        let e = blockEnd(r);
        if (d.kind === 'class' && /^(pas|pp|dpr|lpr)$/.test(ext) && !/;\s*$/.test(l.t)) { for (let k = r + 1; k <= to; k++) if (L[k].t && L[k].ind <= l.ind && /^end\b/i.test(L[k].t)) { e = k; break; } }
        else if (/^(f|for|f77|f90|f95|f03|f08|fypp|ftn)$/.test(ext) && d.kind === 'fn') { let depth = 1; for (let k = r + 1; k <= to; k++) { const x = L[k].t; if (!x) continue; if (/^end\s*(subroutine|function|program|procedure)\b|^end$/i.test(x)) { if (--depth === 0) { e = k; break; } } else if (declare(L[k], k)?.kind === 'fn') depth++; } }
        else if (d.until) { for (let k = r + 1; k <= to; k++) { e = k; if (d.until.test(L[k].t)) break; } }
        // Unbalanced brackets (macros, odd quoting) must not swallow the next function.
        else if (d.kind === 'fn' && !d.para) for (let k = r + 1; k <= Math.min(e, to); k++) if (L[k].t && L[k].ind <= l.ind && k > r + 1 && declare(L[k], k)?.kind === 'fn') { e = k - 1; break; }
        if (d.para) { e = r; for (let k = r + 1; k <= to; k++) { if (L[k].t && (declare(L[k], k)?.para)) break; if (L[k].t) e = k; } }
        e = Math.max(r, Math.min(e, to));
        const v = mk(d.kind === 'fn' ? 'function_definition' : d.kind === 'test' ? 'test_block' : 'class_definition', at.s, L[e].e);
        const ns = d.at !== undefined ? at.s + d.at : at.s + Math.max(0, text.slice(at.s, l.e).indexOf(d.name)), nn = mk(d.kind === 'test' ? 'string' : 'identifier', ns, ns + d.name.length);
        v.add(nn, 'name');
        if (d.kind === 'fn' && tcl) { const p = mk('parameters', nn.endIndex, nn.endIndex), m = /^\s*(\{((?:[^{}]|\{[^{}]*\})*)\}|\w+)/.exec(text.slice(nn.endIndex, nn.endIndex + 600)); if (m) for (const x of (m[2] ?? m[1]).matchAll(/\{\s*(\S+)[^{}]*\}|(\S+)/g)) { const nm = x[1] ?? x[2], q = nn.endIndex + m[0].indexOf(m[2] ?? m[1]) + x.index + x[0].indexOf(nm); const pr = mk('parameter', q, q + x[0].length); pr.add(mk('identifier', q, q + nm.length), 'name'); if (x[1]) pr.add(mk('string', q + nm.length, q + nm.length), 'value'); p.add(pr); } v.add(p, 'parameters'); }
        else if (d.kind === 'fn') { const p = mk('parameters', nn.endIndex, nn.endIndex); if (/^(fs|fsx|fsi|sml|ml|code)$/.test(ext) && /^(let|and|member|val)\b/.test(l.t)) { const hd = masked.slice(nn.endIndex, l.e).split(/=(?![=>])/)[0].split(/\)\s*:/)[0]; for (const x of hd.matchAll(/\(\s*([a-z_]\w*)[^)]*\)|([a-z_]\w*'?)/g)) { const nm = x[1] ?? x[2], q = nn.endIndex + x.index + x[0].indexOf(nm); p.add(mk('parameter', q, q + nm.length).add(mk('identifier', q, q + nm.length), 'name')); } } const rest = p.namedChildren.length ? '' : masked.slice(nn.endIndex, Math.min(L[e].e, nn.endIndex + 900)); const o = /^\s*(?:<[^<>]*>|\[[^\]]*\])?\s*\(/.exec(rest); if (o) { let dd = 0, k = o[0].length - 1; for (; k < rest.length; k++) { if ('(['.includes(rest[k])) dd++; else if (')]'.includes(rest[k]) && --dd === 0) break; } let q = o[0].length; for (const part of splitTop(rest.slice(q, k))) { const w = [...part.text.matchAll(/[A-Za-z_$@][\w$]*/g)].filter((x) => !/^(in|out|inout|ref|const|var|final|byval|byref|optional|as|mut|val|nocopy|params|self|this)$/i.test(x[0])); if (/^\s*\.\.\.\s*$/.test(part.text)) { const a = nn.endIndex + q + part.at + part.text.indexOf('...'); p.add(mk('parameter', a, a + 3).add(mk('identifier', a, a + 3), 'name')); } if (w.length) { const typeFirst = /^\s*[\w<>[\].*&]+\s+[*&]?\w+\s*(=|$)/.test(part.text) && !/:|\bas\b/i.test(part.text) && !sql && !/\b(in|out)\b/i.test(part.text) && useBraces; const nm = typeFirst ? w[1] ?? w[0] : w[0]; const ps = nn.endIndex + q + part.at; const pr = mk('parameter', ps, ps + part.text.length); pr.add(mk('identifier', ps + nm.index, ps + nm.index + nm[0].length), 'name'); const ty = typeFirst ? w[0] : w[1]; if (ty && ty !== nm) pr.add(mk('x_type', ps + ty.index, ps + ty.index + ty[0].length), 'type'); if (/[^:<>=!]=[^=>]|:=|\bdefault\b|^\s*optional\b/i.test(part.text)) pr.add(mk('string', ps, ps), 'value'); p.add(pr); } } } v.add(p, 'parameters'); }
        if (d.kind === 'class') { // class Install < Command, class A(Base), class A extends B, type T = class(TBase)
          const tail = masked.slice(nn.endIndex, l.e), m = /^[\w<>\[\], =]*?\s*(?:<(?!\w+[,>])|:(?!=)|\(|\b(?:extends|implements|inherits|inherit|isa|is\s+new|with|class\s*\()\b)\s*(.*)$/.exec(tail);
          if (m) { const sup = mk('x_supers', nn.endIndex, l.e), from = nn.endIndex + tail.length - m[1].length; for (const x of m[1].matchAll(/\b[A-Z][\w]*(?:(?:::|\.)\w+)*/g)) { const last = x[0].split(/::|\./).pop(), q = from + x.index + x[0].length - last.length; sup.add(mk('identifier', q, q + last.length)); } if (sup.namedChildren.length) v.add(sup, 'superclasses'); }
        }
        let r1 = r + 1; { const ps = v.namedChildren.find((x) => x.type === 'parameters')?.namedChildren.at(-1); if (ps && d.kind === 'fn') { const row = src.pos(ps.endIndex).row; if (row > r && row < e) { r1 = row + 1; if (/^\)/.test(L[r1]?.t ?? '') && r1 < e) r1++; } } }
        const b = mk('block', e > r ? L[Math.min(r1, e)].s : l.e, L[e].e);
        if (e > r) body(r1, e, b); else { const one = masked.slice(nn.endIndex, l.e), k = one.search(/=(?![=>])|=>|\{/); if (k >= 0) b.add(simple(nn.endIndex + k + (one[k + 1] === '>' ? 2 : 1), l.e)); }
        v.add(b, 'body'); parent.add(v); r = e + 1; continue;
      }
      const word = /^(else\s*if|elseif|elsif|elif|if|unless|for\s*each|foreach|for|while|until|repeat|loop|do|switch|select|case|match|when|try|catch|except|exception|rescue|finally|ensure|else|return|throw|raise|signal|break|exit\s+\w+|leave|continue|next|import|include|using|use|require|imports|uses|open|from|package|copy|begin|evaluate|perform\s+until|perform\s+varying|with)\b/i.exec(t);
      const w = word?.[0].toLowerCase().replace(/\s+/g, ' ');
      const single = blockEnd(r);
      { const m = /^([\w@.$\[\]]+\s*(?:\|\|)?(?::?=|<-)\s*|return\s+)(if|case|begin|match)\b/.exec(t); if (m && !useBraces && single >= r) { const k = L[r], at0 = k.ind, col = k.raw0 !== undefined ? at.s - k.raw0 + m[1].length : at0; const saved = { ...k }; k.t = t.slice(m[1].length); k.s = at.s + m[1].length; k.ind = Math.max(at0, 0); const next = L.slice(r + 1, r + 40).find((x) => x.t); if (next && next.ind > at0) { const lvl = L.slice(r + 1, r + 60).find((x) => /^(end|else|elsif|when|in)\b/.test(x.t)); if (lvl) k.ind = lvl.ind; } const hold = mk('assignment', at.s, l.e), inner = mk('block', k.s, l.e); memo.delete(k.s); const z = body(r, r, inner, true); void col; Object.assign(k, saved); const got = inner.namedChildren[0]; if (got && /_statement$|unless/.test(got.type) && got.type !== 'x_line') { hold.endIndex = got.endIndex; const lm = /[\w@$]+/.exec(m[1]); hold.type = /^return/.test(m[1]) ? 'return_statement' : 'assignment'; if (hold.type === 'assignment') hold.add(mk('identifier', at.s + lm.index, at.s + lm.index + lm[0].length), 'left'); hold.add(got, 'right'); parent.add(hold); r = Math.max(r + 1, src.pos(got.endIndex).row + 1); void z; continue; } } }
      if (cobol) { const m = /^PERFORM\s+([\w-]+)(?:\s+THRU\s+[\w-]+)?\s+(?:VARYING\b.*?)?UNTIL\s+(.+?)\.?$/i.exec(t); if (m && !/^(varying|until)$/i.test(m[1])) { const v = mk('while_statement', at.s, l.e), c = mk('x_cond', at.s + t.length - m[2].length, l.e); c.label = `not (${m[2]})`; v.add(c, 'condition'); const a = at.s + t.indexOf(m[1], 7), k = mk('call', a, a + m[1].length); k.add(mk('identifier', a, a + m[1].length), 'function'); v.add(mk('block', a, a + m[1].length).add(k), 'body'); parent.add(v); r++; continue; } }
      if (shell && w === 'case') {
        const e = Math.min(single, to), v = mk('switch_statement', at.s, L[e].e), m = /^case\s+(.*?)\s+in\b/.exec(t), c = mk('x_cond', at.s + 5, at.s + 5 + (m?.[1].length ?? 1)); v.add(c, 'value');
        const sb = mk('switch_body', at.s, L[e].e); let k = r + 1;
        while (k < e) {
          const x = L[k], a = /^\(?([^()]+)\)/.exec(x.t); if (!a) { k++; continue; }
          let z = k; while (z < e && !/;;\s*$|;&\s*$/.test(L[z].t)) z++; if (z >= e) z = e - 1;
          const cc = mk('case_clause', x.s, L[z].e); cc.head = text.slice(x.s, x.s + a[0].length - 1).replace(/^\(/, '').trim(); if (cc.head === '*') cc.head = 'default';
          const rest = x.t.slice(a[0].length).trim(); if (rest && !/^;;/.test(rest)) { const q = x.s + x.t.indexOf(rest, a[0].length); for (const bit of rest.replace(/;;\s*$/, '').matchAll(/[^;]+/g)) if (bit[0].trim()) cc.add(simple(q + bit.index, q + bit.index + bit[0].length)); }
          if (z > k) { const keep = L[z].t; if (/^;;/.test(keep)) L[z].t = ''; body(k + 1, z, cc); L[z].t = keep; }
          sb.add(cc); k = z + 1;
        }
        v.add(sb, 'body'); parent.add(v); r = e + 1; continue;
      }
      if (w && /^(if|unless)$/.test(w)) { r = ifChain(r, to, at, w, parent); continue; }
      if (w && /^(for|foreach|for each|while|until|loop|repeat|perform until|perform varying)$|^do$/.test(w) && (single > r || /^(for|foreach|while)/.test(w))) {
        const e = Math.min(single, to), inn = /^for(?:\s*each)?\s*\(?\s*(?:var|let|const|auto|val|my|dim)?\s*(?:[\w<>[\]]+\s+)?([\w$]+)\s+(?:in|of|as)\s+(.+?)\)?\s*(?:\{|do|:|loop)?\s*$/i.exec(t);
        const v = mk(inn ? 'foreach_statement' : /(?:^for)|varying/.test(w) ? 'for_statement' : /(?:^while)|until/.test(w) ? 'while_statement' : 'loop_expression', at.s, L[e].e);
        if (inn) { const a = at.s + t.indexOf(inn[1], word[0].length), b = at.s + t.indexOf(inn[2], inn[1].length + word[0].length); v.add(mk('identifier', a, a + inn[1].length), 'left'); const rg = mk('x_range', b, b + inn[2].length); calls(b, b + inn[2].length, rg); v.add(rg, 'right'); } else if (/(?:^while)|until/.test(w)) v.add(condOf(at, word[0].length), 'condition'); else calls(at.s + word[0].length, l.e, v);
        const b = mk('block', L[Math.min(r + 1, e)].s, L[e].e); if (e > r) body(r + 1, e, b); parent.add(v.add(b, 'body')); r = e + 1; continue;
      }
      if (w && /^(switch|select|case|match|evaluate)$/.test(w) && (single > r || /^(when|case|\|)/i.test(L[r + 1]?.t ?? ''))) {
        let e = Math.min(single, to); { // arms may sit level with the word that opens them
          const same = /^(when|case|default|else|otherwise|of|in|\|)\b|^\|/i; if (e === r || (same.test(L[e + 1]?.t ?? '') && L[e + 1].ind === l.ind)) for (let k = r + 1; k <= to; k++) { const x = L[k]; if (!x.t) continue; if (x.ind > l.ind || (x.ind === l.ind && same.test(x.t))) { e = k; continue; } if (x.ind === l.ind && closer.test(x.t)) e = k; break; } }
        const v = mk('switch_statement', at.s, L[e].e); v.add(condOf(at, word[0].length), 'value');
        const b = mk('switch_body', L[r + 1].s, L[e].e), arm = /^(case|when|default|otherwise|of|\||else|_\s*(=>|->)|.+?(=>|->)|[\w'"., -]+:)/i; let k = r + 1;
        const arm0 = cobol || /^(cr|rb|sql|pls|pkb|tpb|tps|pks)$/.test(ext) ? /^(when|else)\b/i : /^(pas|pp|dpr|lpr)$/.test(ext) ? /^(else\b|[#$\w'"., -]+:(?!=))/i : arm;
        const base = Math.min(...L.slice(r + 1, e + 1).filter((x) => x.t && !/^[{}]|^end/i.test(x.t)).map((x) => x.ind));
        while (k <= e) { const x = L[k]; if (arm0 !== arm && /^else\b/i.test(x.t) && x.ind <= base) { const c = mk('case_clause', x.s, L[e].e); c.head = 'anything else'; const rest = x.t.slice(4).trim(); if (rest && !/^(begin|\w+\s*:=?\s*$)/i.test(rest)) c.add(simple(x.s + 4, x.e)); body(k + 1, e - (/^end/i.test(L[e].t) ? 1 : 0), c); b.add(c); break; } if (!x.t || x.ind > base || !arm0.test(x.t)) { k++; continue; } let z = k; while (z + 1 <= e && (!L[z + 1].t || L[z + 1].ind > base || !arm0.test(L[z + 1].t) && !/^(\}|end)/i.test(L[z + 1].t))) z++; const c = mk('case_clause', x.s, Math.max(x.e, L[z].e)), sep = arm0 !== arm && !/^(pas|pp|dpr|lpr)$/.test(ext) ? /\bthen\b/i.exec(x.t) : /=>|->|:(?!:)|\bthen\b/i.exec(x.t), raw = text.slice(x.s, sep ? x.s + sep.index : x.e); c.head = raw.replace(/^(case|when|\||of)\s*/i, '').trim(); if (/^(default|otherwise|else|_|other|others)$/i.test(c.head) || !c.head) c.head = 'anything else'; if (sep && x.t.slice(sep.index + sep[0].length).replace(/[{\s]/g, '')) c.add(simple(x.s + sep.index + sep[0].length, x.e)); if (z > k) body(k + 1, z, c); b.add(c); k = z + 1; }
        if (b.namedChildren.length) { parent.add(v.add(b, 'body')); r = e + 1; continue; }
      }
      if (w === 'try' || (w === 'begin' && L.slice(r, single + 1).some((x) => x.ind === l.ind && /^(rescue|exception|except)/i.test(x.t)))) { r = tryChain(r, to, at, parent); continue; }
      if (w && /^exception$/.test(w)) { const e = Math.min(single, to); const c = mk('try_statement', at.s, L[e].e); const h = mk('catch_clause', at.s, L[e].e), b = mk('block', L[Math.min(r + 1, e)].s, L[e].e); if (e > r) body(r + 1, e, b); c.add(mk('block', at.s, at.s), 'body'); c.add(h.add(b, 'body')); parent.add(c); r = e + 1; continue; }
      let e = r; { let dd = 0; for (; e <= to; e++) { for (const c of masked.slice(L[e].s, L[e].e)) if ('(['.includes(c)) dd++; else if (')]'.includes(c)) dd--; if (dd <= 0 && (!/[,\\&+|]$|\b_$/.test(L[e].t) || L[e + 1] && declare(L[e + 1], e + 1))) break; } e = Math.min(e, to); }
      if (useBraces && /\{\s*$/.test(L[e].t)) { const z = Math.min(blockEnd(e), to), v = mk('x_block', at.s, L[z].e); v.add(simple(at.s, L[e].e)); if (z > e) body(e + 1, z, v); parent.add(v); r = z + 1; continue; }
      parent.add(simple(at.s, L[e].e, w)); r = e + 1;
    }
    return parent;
  };

  const simple = (s, e, w) => {
    while (e > s && /[;\s]/.test(text[e - 1]) ) e--;
    while (s < e && /\s/.test(text[s])) s++;
    const t = masked.slice(s, e);
    w ??= /^\s*(\w+)/.exec(t)?.[1].toLowerCase();
    if (/^(return)$/.test(w)) return calls(s + 6, e, mk('return_statement', s, e));
    if (/^(pas|pp|dpr|lpr)$/.test(ext) && /^\s*exit\b/i.test(t)) return calls(s + 4, e, mk('return_statement', s, e));
    if (/^(cob|cbl)$/.test(ext) && /^\s*(goback|stop\s+run|exit\s+program)/i.test(t)) return mk('return_statement', s, e);
    if (sql && /^\s*(exit|leave|continue)(\s+(?!when)\w+)?$/i.test(t)) return mk(/^\s*continue/i.test(t) ? 'continue_statement' : 'break_statement', s, e);
    { const m = /^\s*(?:exit|leave|continue)\s+when\s+(.+?);?\s*$/i.exec(t); if (m) { const v = mk('if_statement', s, e), at = s + t.indexOf(m[1]); v.add(calls(at, at + m[1].length, mk('x_cond', at, at + m[1].length)), 'condition'); return v.add(mk('block', s, s + 1).add(mk(/^\s*continue/i.test(t) ? 'continue_statement' : 'break_statement', s, s + 4)), 'consequence'); } }
    if (/^(throw|raise|signal)$/.test(w)) return calls(s + w.length, e, mk('throw_statement', s, e));
    if (/^(break|leave)$/.test(w) || /^exit (for|do|loop|while)/i.test(t)) return mk('break_statement', s, e);
    if (/^(continue|next)$/.test(w) && t.length < 24) return mk('continue_statement', s, e);
    if (/^(import|include|using|use|require|imports|uses|from|package|copy|open)$/.test(w) && !/[=({]/.test(t.slice(0, 60)) || /^#\s*include/.test(t)) return mk('import_statement', s, e);
    if (words && !/^(set|variable|namespace|package|global|upvar|array|string|list|expr|echo|rem|puts|end)$/.test(w)) { const m0 = /^\s*(?:call\s+:?)?([^\s{}"$[\];()=]+)/.exec(t); if (m0 && /^[A-Za-z_:]/.test(m0[1])) { const c = mk('call', s, e), a = s + m0[0].length - m0[1].length; c.add(calleeNode(src, a, a + m0[1].length), 'function'); calls(a + m0[1].length, e, c); if (tcl) for (const q of t.matchAll(/\[\s*([A-Za-z_:][\w:.-]*)/g)) { const b = s + q.index + q[0].length - q[1].length; const k = mk('call', b, b + q[1].length); k.add(calleeNode(src, b, b + q[1].length), 'function'); c.add(k); } return c; } }
    const m = /^((?:(?:var|val|let|const|dim|my|our|local|auto|final|static|mutable|set|def)\s+)*(?:[\w$<>[\]?.]+\s+)?[@$]?[A-Za-z_][\w$.@[\]]*)\s*(?::\s*[\w<>[\]?., ]+?)?\s*(:=|<-|(?:[-+*/.|&%^?]{1,2})?=(?![=>~]))\s*/i.exec(t);
    if (m) { const ids = [...m[1].matchAll(/[@$]?[A-Za-z_][\w$.]*/g)]; const id = ids.at(-1), v = mk(/^(:=|=|<-)$/.test(m[2]) ? 'assignment' : 'augmented_assignment', s, e); v.add(mk('identifier', s + id.index, s + id.index + id[0].length), 'left'); const rs = s + m[0].length; const rhs = calls(rs, e, mk('x_value', rs, e)); const only = rhs.namedChildren.find((c) => c.type === 'call' && c.startIndex === rs && c.endIndex >= e - 1); if (only) for (const x of rhs.namedChildren) if (x !== only && !only.namedChildren.includes(x)) only.add(x); return v.add(only ?? rhs, 'right'); }
    const v = calls(s, e, mk('x_line', s, e));
    const c = v.namedChildren.find((x) => x.type === 'call');
    if (c && (c.startIndex === s && c.endIndex >= e - 1 || /^(call|exec|execute|perform|bl|jsr)\s+[\w.-]+\s*$/i.test(t))) { for (const x of v.namedChildren) if (x !== c && x.type !== 'identifier') c.add(x); return c; }
    return v;
  };

  const ifChain = (r, to, at, w, parent) => {
    const v = mk(w === 'unless' ? 'unless' : 'if_statement', at.s, L[r].e); parent.add(v);
    let k = r, word = w.length, node = v, prev = at;
    for (;;) {
      const inl = /\bthen\b\s*(\S.*)$|\)\s*([^{\s].*)$/i.exec(masked.slice(prev.s, L[k].e));
      if (node.type !== 'else_clause') node.add(condOf(prev, word), 'condition');
      let e = Math.min(blockEndSoft(k), to);
      const b = mk('block', L[Math.min(k + 1, e)].s, L[e].e);
      if (e > k) body(k + 1, e, b); else if (inl?.[1]) b.add(simple(L[k].e - inl[1].length, L[k].e)); else if (inl && useBraces === false && /^if\s*\(/.test(prev.t) && inl[2]) b.add(simple(L[k].e - inl[2].length, L[k].e)); else if (inl?.[2] && useBraces && /;$/.test(inl[2])) b.add(simple(L[k].e - inl[2].length, L[k].e));
      node.add(b, node.type === 'else_clause' ? 'body' : 'consequence'); node.endIndex = L[e].e; v.endIndex = L[e].e;
      // Look for else on the closing line or right after it.
      let q = e, x = L[q], m = q > k && /^(\}\s*)?(else\s*if|elseif|elsif|elif|else)\b/i.exec(x.t);
      if (!m) { q = e + 1; while (q <= to && !L[q].t) q++; x = L[q]; m = q <= to && x.ind === L[r].ind && /^(\}\s*)?(else\s*if|elseif|elsif|elif|else)\b/i.exec(x.t); }
      if (!m) return Math.max(e, r) + 1;
      const el = /^else$/i.test(m[2]), s = x.s + (m[1]?.length ?? 0); node = mk(el ? 'else_clause' : 'elif_clause', s, x.e); v.add(node, 'alternative'); k = q; prev = { ...x, s, t: masked.slice(s, x.e) }; word = m[2].length;
      if (el && /^else\s+(for|while|with|case|repeat|try)\b/i.test(prev.t)) { const keep = { ...L[k] }, sh = /^else\s+/i.exec(prev.t)[0].length; L[k].s = s + sh; L[k].t = prev.t.slice(sh); memo.delete(L[k].s); const e2 = Math.min(blockEnd(k), to), b2 = mk('block', s + sh, L[e2].e); body(k, e2, b2); Object.assign(L[k], keep); node.add(b2, 'body'); v.endIndex = node.endIndex = L[e2].e; return e2 + 1; }
      if (el && !/\{\s*$|:\s*$|^else$/i.test(prev.t) && blockEndSoft(k) === k) { const b2 = mk('block', s + 4, x.e); b2.add(simple(s + 4, x.e)); node.add(b2, 'body'); v.endIndex = x.e; return k + 1; }
    }
  };
  /** Like blockEnd, but stops before an else/catch at the same level. */
  const kwEnd = /^(f|for|f77|f90|f95|f03|f08|fypp|ftn|vb|bas|vbs)$/.test(ext);
  const blockEndSoft = (r) => {
    if (kwEnd && L[r + 1]?.t && L[r + 1].ind <= L[r].ind) { // no indentation: count IF ... END IF
      let d = 1; for (let k = r + 1; k < Math.min(L.length, r + 3000); k++) { const x = L[k].t; if (/^(end\s*(if|do|select|while)|next\b|loop\b|wend)/i.test(x)) { if (--d === 0) return k; } else if (d === 1 && /^else/i.test(x)) return k - 1; else if (/^if\b.*\bthen\s*$|^do\b(?!.*\bcontinue)|^select\s+case|^(for|while)\b/i.test(x)) d++; }
    }
    if (useBraces && /\{/.test(masked.slice(L[r].s, L[r].e))) { let i = -1, d = 0; for (let k = L[r].e - 1; k >= L[r].s; k--) if (masked[k] === '{') { i = k; break; } void d; return rowOf(matchBrace(i)); }
    let last = r;
    for (let k = r + 1; k < L.length; k++) { const l = L[k]; if (!l.t) continue; if (l.ind > L[r].ind) { last = k; continue; } if (l.ind === L[r].ind && (/^(else|elif|elsif|elseif|catch|except|rescue|finally|ensure|exception)\b/i.test(l.t))) break; if (l.ind === L[r].ind && closer.test(l.t)) { last = k; break; } if (l.ind === L[r].ind && k <= r + 1 && /^(begin|\{)/i.test(l.t)) { last = k; continue; } break; }
    return last;
  };
  const tryChain = (r, to, at, parent) => {
    const v = mk('try_statement', at.s, L[r].e); parent.add(v); let k = r, node = v;
    for (;;) {
      const e = Math.min(blockEndSoft(k), to), b = mk('block', L[Math.min(k + 1, e)].s, L[e].e); if (e > k) body(k + 1, e, b); node.add(b, 'body'); node.endIndex = v.endIndex = L[e].e;
      let q = e, x = L[q], m = q > k && /^(\}\s*)?(catch|except|exception|rescue|finally|ensure)\b/i.exec(x.t);
      if (!m) { q = e + 1; while (q <= to && !L[q].t) q++; x = L[q]; m = q <= to && x.ind === L[r].ind && /^(\}\s*)?(catch|except|exception|rescue|finally|ensure)\b/i.exec(x.t); }
      if (!m) return e + 1;
      node = mk(/finally|ensure/i.test(m[2]) ? 'finally_clause' : 'catch_clause', x.s + (m[1]?.length ?? 0), x.e); v.add(node); k = q;
    }
  };

  const root = mk('program', 0, text.length);
  root.jumps = asm; // a straight-line picture of code full of jumps would be wrong
  body(0, L.length - 1, root);
  for (const [s, e] of comments) { let n = root; for (;;) { const k = n.namedChildren.find((c) => c.startIndex <= s && c.endIndex >= e && /block|definition|statement|clause|program/.test(c.type)); if (!k) break; n = k; } n.add(mk('comment', s, e)); }
  const sort = (n) => { n.sort(); for (const c of n.namedChildren) sort(c); }; sort(root);
  return root;
}

function splitTop(s) { const out = []; let d = 0, a = 0; for (let i = 0; i <= s.length; i++) { if (i === s.length || (/[,;]/.test(s[i]) && !d)) { if (s.slice(a, i).trim()) out.push({ text: s.slice(a, i), at: a }); a = i + 1; } else if ('([{<'.includes(s[i])) d++; else if (')]}>'.includes(s[i])) d--; } return out; }
