// One small reader for the whole Lisp family: Clojure, Common Lisp, Scheme, Racket, Emacs Lisp, Fennel, Janet, Hy.
import { VNode, Source, calleeNode } from './neutral.mjs';

export function readLisp(text) {
  const src = new Source(text);
  src.bang = true;
  let i = 0;
  const n = text.length, comments = [];
  const skip = () => {
    for (;;) {
      while (i < n && /[\s,]/.test(text[i])) i++;
      if (text[i] === ';') { const s = i; while (i < n && text[i] !== '\n') i++; comments.push(new VNode('comment', src, s, i)); continue; }
      if (text.startsWith('#|', i)) { const s = i, e = text.indexOf('|#', i); i = e < 0 ? n : e + 2; comments.push(new VNode('comment', src, s, i)); continue; }
      if (text.startsWith('#_', i) || text.startsWith('#;', i)) { const s = i; i += 2; form(); comments.push(new VNode('comment', src, s, i)); continue; }
      return;
    }
  };
  const form = () => {
    skip();
    if (i >= n) return null;
    const s = i, c = text[i];
    if (c === '"' || text.startsWith('#"', i)) { i += c === '"' ? 1 : 2; while (i < n && text[i] !== '"') i += text[i] === '\\' ? 2 : 1; i++; return { t: 'str', s, e: Math.min(i, n) }; }
    if (/['`~@^]/.test(c) || (c === '#' && /['^?@`]/.test(text[i + 1] ?? ''))) { i += c === '#' ? 2 : 1; if (text[i] === '@') i++; const quoted = c === "'" || c === '`'; if (c === '^') { form(); return form(); } const f = form(); return f && { ...f, s, quoted }; }
    if (c === '#' && text[i + 1] === '\\' || c === '\\') { i += c === '#' ? 3 : 2; while (i < n && /[\w]/.test(text[i])) i++; return { t: 'atom', s, e: i }; }
    if (c === '#' && /[({[]/.test(text[i + 1] ?? '')) { i++; const f = form(); return f && { ...f, s, short: true }; }
    if ('([{'.includes(c)) {
      i++; const k = [];
      for (;;) { skip(); if (i >= n || ')]}'.includes(text[i])) { i++; break; } const f = form(); if (!f) break; k.push(f); }
      return { t: c === '(' ? 'list' : 'vec', s, e: Math.min(i, n), k };
    }
    if (')]}'.includes(c)) { i++; return form(); }
    while (i < n && !/[\s,()[\]{}";]/.test(text[i])) i++;
    if (i === s) i++;
    return { t: 'atom', s, e: i };
  };
  const tx = (f) => text.slice(f.s, f.e);
  const mk = (type, f) => new VNode(type, src, f.s, f.e);
  const id = (f) => mk('identifier', f);
  const block = (list, f) => { const b = list.length ? new VNode('block', src, list[0].s, list.at(-1).e) : new VNode('block', src, f.e, f.e); for (const x of list) b.add(conv(x)); return b; };
  const params = (f) => { const p = f ? mk('parameters', f) : null; for (const x of f?.k ?? []) { if (x.t === 'atom' && /^[&:#]/.test(tx(x))) continue; const a = x.t === 'atom' ? x : x.k?.find((y) => y.t === 'atom'); if (a) p.add(mk('parameter', x).add(id(a), 'name')); } return p; };

  const fn = (f, name, p, body) => { const v = mk('function_definition', f); v.add(id(name), 'name'); const ps = params(p); if (ps) v.add(ps, 'parameters'); if (body[0]?.t === 'str' && body.length > 1) { v.doc = tx(body[0]).slice(1, -1); body = body.slice(1); } return v.add(block(body, f), 'body'); };
  const assign = (f, l, r) => { const v = mk('assignment', f); v.add(l.t === 'atom' ? id(l) : conv(l), 'left'); if (r) v.add(conv(r), 'right'); return v; };
  const iff = (f, c, a, b, kind = 'if_statement') => { const v = mk(kind, f); v.add(conv(c), 'condition'); v.add(block(a, f), 'consequence'); if (b?.length) v.add(new VNode('else_clause', src, b[0].s, b.at(-1).e).add(block(b, f), 'body'), 'alternative'); return v; };

  function conv(f) {
    if (f.t === 'str') return mk('string', f);
    if (f.t === 'atom') return mk(/^[-+]?\.?\d/.test(tx(f)) ? 'number' : /^:/.test(tx(f)) ? 'x_keyword' : 'identifier', f);
    if (f.t === 'vec' || f.quoted || !f.k.length) { const v = mk('x_data', f); for (const x of f.k ?? []) v.add(conv(x)); return v; }
    const [h, ...r] = f.k;
    if (h.t !== 'atom') { const v = mk('x_form', f); for (const x of f.k) v.add(conv(x)); return v; }
    const w = tx(h).replace(/^.*\/(?=.)/, '').toLowerCase();
    if (/^(defn-?|defun\*?|defmacro\*?|cl-defun|cl-defmethod|defmethod|defgeneric|defsubst|define-inline|defn-spec|fn|lambda|λ|define-command)$/.test(w) && !/^(fn|lambda|λ)$/.test(w) && r[0]) {
      const name = r[0].t === 'list' ? r[0].k[0] : r[0];
      let rest = r.slice(1), doc = null;
      if (rest[0]?.t === 'str') { doc = tx(rest[0]).slice(1, -1); rest = rest.slice(1); }
      while (rest[0]?.t === 'vec' && text[rest[0].s] === '{' || rest[0]?.t === 'atom') rest = rest.slice(1);
      const multi = rest.length && rest.every((x) => x.t === 'list' && x.k[0]?.t === 'vec'); // (defn f ([a] ..) ([a b] ..))
      if (multi && rest.length > 1) { // one body per number of inputs
        const v = fn(f, name, [...rest].sort((a, b) => b.k[0].k.length - a.k[0].k.length)[0].k[0], []), b = mk('block', f), sw = mk('switch_statement', f), sb = mk('switch_body', f), subj = mk('identifier', { s: f.s, e: f.s });
        subj.label = 'the inputs given'; sw.add(subj, 'value');
        for (const x of rest) { const c = mk('case_clause', x); c.head = tx(x.k[0]); for (const y of x.k.slice(1)) c.add(conv(y)); sb.add(c); }
        v.namedChildren = v.namedChildren.filter((x) => x.type !== 'block'); v.fields.body = undefined; b.add(sw.add(sb, 'body')); v.add(b, 'body'); if (doc) v.doc = doc; return v;
      }
      const v = multi ? fn(f, name, rest.at(-1).k[0], rest.flatMap((x) => x.k.slice(1))) : fn(f, name, rest[0], rest.slice(1));
      if (doc) v.doc = doc;
      return v;
    }
    if (/^(define|define\*|define-public|define-syntax-rule|define\/public|define\/contract)$/.test(w) && r[0]) {
      if (r[0].t === 'list') { let hd = r[0]; while (hd.k[0]?.t === 'list') hd = hd.k[0]; return fn(f, hd.k[0], { ...r[0], k: r[0].k.slice(1) }, r.slice(1)); }
      if (r[1]?.t === 'list' && /^(lambda|λ|case-lambda)$/.test(r[1].k[0] ? tx(r[1].k[0]) : '')) return fn(f, r[0], r[1].k[1], r[1].k.slice(2));
      return assign(f, r[0], r[1]);
    }
    if (/^(def|defonce|defvar|defparameter|defconstant|defconst|defcustom|setq|setf|set!|setv|local|var|global|defmulti)$/.test(w) && r[0]) { if (r[1]?.t === 'list' && /^(fn|lambda|λ)$/.test(r[1].k[0] ? tx(r[1].k[0]) : '')) return fn(f, r[0], r[1].k[1], r[1].k.slice(2)); return assign(f, r[0], r[1]); }
    if (/^(defclass|defstruct|defrecord|deftype|defprotocol|definterface|struct|define-struct|define-record-type|cl-defstruct)$/.test(w) && r[0]) { const nm = r[0].t === 'atom' ? r[0] : r[0].k?.[0]; if (nm) { const v = mk('class_definition', f); v.add(id(nm), 'name'); const b = mk('block', f); for (const x of r.slice(1)) b.add(conv(x)); return v.add(b, 'body'); } }
    if (/^(deftest|define-test|ert-deftest|test-case|testing|is-testing)$/.test(w) && r[0] && w !== 'testing') { const v = mk('test_block', f); v.add(mk('string', r[0]), 'name'); return v.add(block(r.slice(1), f), 'body'); }
    if (/^(fn\*?|lambda|λ)$/.test(w)) { const v = mk('lambda', f); let q = r; if (q[0]?.t === 'atom') q = q.slice(1); const ps = params(q[0]); if (ps) v.add(ps, 'parameters'); return v.add(block(q.slice(1), f), 'body'); }
    if (/^(if|if-not|if-let|if-some)$/.test(w) && r.length > 1) return iff(f, r[0], [r[1]], r.slice(2), w === 'if-not' ? 'unless' : 'if_statement');
    if (/^(when|when-let|when-some|when-first)$/.test(w) && r.length) return iff(f, r[0], r.slice(1));
    if (/^(unless|when-not)$/.test(w) && r.length) return iff(f, r[0], r.slice(1), null, 'unless');
    if (/^(cond|condp|case|cl-case|ecase|typecase|match|pcase|cond-expand)$/.test(w)) {
      const v = mk('switch_statement', f); let q = r;
      if (w !== 'cond' && w !== 'cond-expand') { const sub = w === 'condp' ? r[1] : r[0]; if (sub) v.add(conv(sub), 'value'); q = r.slice(w === 'condp' ? 2 : 1); }
      const b = mk('switch_body', f), pairs = q.length && q.every((x) => x.t === 'list' || x.t === 'vec') && w !== 'condp' ? q.map((x) => [x.k[0], x.k.slice(1), x]) : Array.from({ length: Math.ceil(q.length / 2) }, (_, j) => q[2 * j + 1] ? [q[2 * j], [q[2 * j + 1]], { s: q[2 * j].s, e: q[2 * j + 1].e }] : [null, [q[2 * j]], q[2 * j]]);
      for (const [c, body, span] of pairs) { if (!span) continue; const k = mk('case_clause', span); const hd = c ? tx(c).replace(/\s+/g, ' ') : ''; k.head = !c || /^(:else|else|t|true|otherwise|_|\[?:else)$/.test(hd) ? 'anything else' : hd; if (c && c.t === 'list') k.add(conv(c)); for (const x of body) k.add(conv(x)); b.add(k); }
      return v.add(b, 'body');
    }
    if (w === 'loop' && r[0] && !/\(let\*? loop\b/.test(text) && !/^\[/.test(tx(r[0]))) { // Common Lisp's loop
      const v = mk('while_statement', f), c = mk('x_cond', { s: f.s, e: f.s }), words = []; for (const x of r) { if (x.t === 'atom' && /^(do|doing|collect|append|sum|finally)$/i.test(tx(x))) break; words.push(x); }
      const ext2 = r[0].t === 'atom'; c.label = ext2 && words.length ? text.slice(words[0].s, words.at(-1).e).replace(/\s+/g, ' ') : 'true'; v.add(c, 'condition'); const b = mk('block', f); for (const x of r) if (x.k) b.add(conv(x)); return v.add(b, 'body');
    }
    if (/^(let\*?|letrec\*?|let-values|binding|with-open|loop|when-let\*|let\/ec|with-redefs|flet|labels|cl-flet|cl-labels|cl-letf|letfn)$/.test(w) && r.length) {
      let q = r; if (q[0].t === 'atom') q = q.slice(1); // named let
      const v = mk('block', f), bs = q[0]?.k ?? [];
      if (/let(fn|s)?$|labels/.test(w) && /flet|labels|letfn/.test(w)) for (const x of bs) if (x.k?.length > 1) v.add(fn(x, x.k[0], x.k[1], x.k.slice(2)));
      if (!/flet|labels|letfn/.test(w)) { if (q[0]?.t === 'vec' && !bs.every((x) => x.t !== 'atom' && x.k?.length === 2)) for (let j = 0; j + 1 < bs.length; j += 2) v.add(assign({ s: bs[j].s, e: bs[j + 1].e }, bs[j], bs[j + 1])); else for (const x of bs) if (x.k?.length) v.add(assign(x, x.k[0], x.k[1])); }
      for (const x of q.slice(1)) { const c = conv(x); if (c.type === 'block') for (const y of [...c.namedChildren]) v.add(y); else v.add(c); }
      return v;
    }
    if (/^(do|progn|begin|prog1|implicit-do|cl-block|block)$/.test(w)) { const v = mk('block', f); for (const x of r) v.add(conv(x)); return v; }
    if (/^(doseq|dolist|dotimes|for|for\/list|for\/fold|for\*|for\/vector|for\/hash|cl-loop|cl-dolist|cl-dotimes)$/.test(w) && r[0]?.k) { const v = mk('foreach_statement', f), g = r[0].k[0]?.k ?? r[0].k; if (g[0]) v.add(g[0].t === 'atom' ? id(g[0]) : conv(g[0]), 'left'); if (g[1]) v.add(conv(g[1]), 'right'); return v.add(block(r.slice(1), f), 'body'); }
    if (w === 'while' && r.length) return mk('while_statement', f).add(conv(r[0]), 'condition').add(block(r.slice(1), f), 'body');
    if (/^(try|handler-case|condition-case|with-handlers|unwind-protect|ignore-errors|guard)$/.test(w)) {
      const v = mk('try_statement', f), isH = (x) => x.t === 'list' && x.k[0] && /^(catch|finally|error|type-error|t|except)$/.test(tx(x.k[0]).toLowerCase());
      const hs = w === 'try' ? r.filter(isH) : w === 'condition-case' ? r.slice(2) : w === 'handler-case' ? r.slice(1) : w === 'unwind-protect' ? r.slice(1) : [];
      const main = w === 'condition-case' ? r.slice(1, 2) : r.filter((x) => !hs.includes(x));
      v.add(block(main, f), 'body');
      for (const x of hs) { const fin = w === 'unwind-protect' || x.k?.[0] && tx(x.k[0]) === 'finally'; const c = mk(fin ? 'finally_clause' : 'catch_clause', x); c.add(block(fin && w === 'unwind-protect' ? [x] : (x.k ?? []).slice(w === 'try' && !fin ? 3 : 1), x), 'body'); v.add(c); }
      return v;
    }
    if (/^(throw|error|raise|signal)$/.test(w)) { const v = mk('throw_statement', f); for (const x of r) v.add(conv(x)); return v; }
    if (/^(ns|require|use|import|in-package|provide|module|defpackage|declare|load|#lang)$/.test(w)) return mk('import_statement', f);
    if (/^(comment|quote|declaim)$/.test(w)) return mk('x_quote', f);
    const v = mk('call', f), cal = calleeNode(src, h.s, h.e);
    v.add(cal, 'function');
    const a = r.length ? new VNode('argument_list', src, r[0].s, r.at(-1).e) : new VNode('argument_list', src, f.e, f.e);
    for (const x of r) a.add(conv(x));
    return v.add(a, 'arguments');
  }
  const root = new VNode('program', src, 0, n);
  while (i < n) { const f = form(); if (f) root.add(conv(f)); }
  for (const c of comments) root.add(c);
  return root.sort();
}
