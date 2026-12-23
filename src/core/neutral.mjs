// The common tree. Every language that has no hand-written profile is translated into these node types,
// so callers, flowcharts, plain words and checks work the same way everywhere.
//
//   function_definition {name, parameters, body, return_type}   class_definition {name, superclasses, body}
//   call {function, arguments}   if_statement {condition, consequence, alternative...}   foreach_statement {left, right, body}
//   while_statement {condition, body}   switch_statement {value, body > case_clause}   try_statement {body, catch_clause, finally_clause}
//   assignment {left, right}   return_statement   throw_statement   import_statement   comment   string   identifier

let nextId = 1;

export class VNode {
  constructor(type, src, start, end) { this.type = type; this.src = src; this.startIndex = start; this.endIndex = end; this.namedChildren = []; this.fields = null; this.parent = null; this.id = `v${nextId++}`; }
  get text() { return this.label ?? this.src.text.slice(this.startIndex, this.endIndex); }
  get startPosition() { return this.src.pos(this.startIndex); }
  get endPosition() { return this.src.pos(this.endIndex); }
  get s() { return this.startIndex; }
  get e() { return this.endIndex; }
  get kids() { return []; }
  get f() { return {}; }
  get childCount() { return this.namedChildren.length; }
  get namedChildCount() { return this.namedChildren.length; }
  childForFieldName(f) { return this.fields?.[f]?.[0] ?? null; }
  childrenForFieldName(f) { return this.fields?.[f] ?? []; }
  get previousNamedSibling() { const k = this.parent?.namedChildren; return k ? k[k.indexOf(this) - 1] ?? null : null; }
  add(child, fieldName) {
    if (!child) return this;
    child.parent = this;
    this.namedChildren.push(child);
    if (fieldName) ((this.fields ??= Object.create(null))[fieldName] ??= []).push(child);
    return this;
  }
  sort() { this.namedChildren.sort((a, b) => a.startIndex - b.startIndex || b.endIndex - a.endIndex); return this; }
  descendantForPosition(a, b = a) {
    let n = this;
    for (;;) {
      const k = n.namedChildren.find((c) => c.startPosition.row <= a.row && c.endPosition.row >= b.row && !(c.startPosition.row === a.row && c.startPosition.column > a.column && a.column > 0));
      if (!k) return n;
      n = k;
    }
  }
}

export class Source {
  constructor(text) { this.text = text; this.starts = [0]; for (let i = text.indexOf('\n'); i >= 0; i = text.indexOf('\n', i + 1)) this.starts.push(i + 1); }
  pos(i) { let lo = 0, hi = this.starts.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (this.starts[m] <= i) lo = m; else hi = m - 1; } return { row: lo, column: i - this.starts[lo] }; }
}

/** Build a call from the text in front of its brackets: `a.b.save` becomes receiver `a.b`, name `save`. */
export function calleeNode(src, start, end) {
  const raw = src.text.slice(start, end);
  const t = raw.replace(/\s+$/, '').replace(src.bang ? /(<[^<>()]*>)$/ : /(<[^<>()]*>|\[[\w, .]+\]|[!?]+)$/, ''); // in Julia, Ruby or Elixir, `push!` is the whole name
  let depth = 0, cut = -1, w = 0;
  for (let i = t.length - 1; i > 0; i--) {
    const c = t[i];
    if (')]}'.includes(c)) depth++; else if ('([{'.includes(c)) depth--;
    if (depth) continue;
    if (/[\w$'?!-]/.test(c) && !(c === '-' && t[i + 1] === '>')) continue;
    if (c === '.' || c === '\\' || (c === '/' && i > 0) || (c === ':' && t[i - 1] !== '(') || (c === '>' && t[i - 1] === '-') || (c === '#')) { cut = i; w = (c === ':' && t[i - 1] === ':') || c === '>' || (c === '.' && t[i - 1] === '?') ? 2 : 1; break; }
    break;
  }
  if (cut > 0 && /^[\w$'?!-]+$/.test(t.slice(cut + 1))) {
    const at = new VNode('attribute', src, start, start + t.length);
    at.add(new VNode('identifier', src, start, start + cut - w + 1), 'object');
    at.add(new VNode('identifier', src, start + cut + 1, start + t.length), 'attribute');
    return at;
  }
  return new VNode(/^[\w$@'?!.*-]+$/.test(t) ? 'identifier' : 'x_callee', src, start, start + t.length);
}

/** Same-named neighbours such as `f(0) -> ...; f(N) -> ...` are one function that picks a path by its input. */
export function mergeClauses(root) {
  const visit = (n) => {
    const out = [];
    for (const c of n.namedChildren) {
      const name = c.type === 'function_definition' && c.clause ? c.childForFieldName('name')?.text : null;
      const last = out.at(-1);
      if (name && last?.clause && last.childForFieldName('name')?.text === name && last.arity === c.arity) { (last.more ??= [last.clone ?? last]).push(c); continue; }
      out.push(c);
    }
    n.namedChildren = out.map((c) => {
      if (!c.more) return c;
      const f = new VNode('function_definition', c.src, c.startIndex, c.more.at(-1).endIndex);
      f.add(c.childForFieldName('name'), 'name');
      const longest = c.childForFieldName('parameters');
      if (longest) f.add(longest, 'parameters');
      const body = new VNode('block', c.src, c.startIndex, f.endIndex);
      const sw = new VNode('switch_statement', c.src, c.startIndex, f.endIndex);
      const v = new VNode('identifier', c.src, c.startIndex, c.startIndex); v.label = 'the input'; sw.add(v, 'value');
      const sb = new VNode('switch_body', c.src, c.startIndex, f.endIndex); sw.add(sb, 'body');
      c.more.forEach((k, i) => {
        const cl = new VNode('case_clause', c.src, k.startIndex, k.endIndex);
        const p = k.childForFieldName('parameters');
        if (p && i) cl.add(Object.assign(new VNode('case_pattern', c.src, p.startIndex, p.endIndex)), 'pattern');
        cl.head = k.head ?? p?.text;
        for (const b of k.childForFieldName('body')?.namedChildren ?? []) cl.add(b);
        sb.add(cl);
      });
      body.add(sw); f.add(body, 'body'); f.parent = n;
      return f;
    });
    for (const c of n.namedChildren) visit(c);
  };
  visit(root);
  return root;
}
