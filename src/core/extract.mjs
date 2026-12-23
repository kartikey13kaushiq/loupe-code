// Turns one file's syntax tree into plain data: symbols, calls, imports, variable types, parent types.
import { LANGS, isTestFile } from './langs.mjs';
import { walk, line, endLine, field, oneLine } from './parser.mjs';

const MEMBER = {
  member_expression: ['object', 'property'], attribute: ['object', 'attribute'], selector_expression: ['operand', 'field'],
  member_access_expression: ['expression', 'name'], field_expression: ['value', 'field'],
  scoped_identifier: ['path', 'name'], qualified_identifier: ['scope', 'name'], conditional_access_expression: ['condition', null],
};
const SUPER_NODES = new Set(['superclass', 'super_interfaces', 'extends_interfaces', 'class_heritage', 'extends_type_clause', 'base_list', 'base_clause', 'class_interface_clause', 'base_class_clause']);
const stripGenerics = (s) => s.replace(/<[^]*$/, '').replace(/^.*[.:\\]/, '').replace(/[?\[\]*&\s]/g, '');

/** Split `repo.save` into { name: 'save', recv: 'repo' }. */
export function callee(node, cfg) {
  const f = cfg.calls[node.type];
  let fn = f ? field(node, f) : null;
  if (!fn && node.type === 'object_creation_expression') fn = node.namedChildren.find((c) => /name|identifier/.test(c.type));
  if (!fn) return null;
  const recvDirect = field(node, 'object') ?? field(node, 'receiver') ?? (node.type === 'scoped_call_expression' ? field(node, 'scope') : null);
  if (recvDirect) return { name: fn.text, recv: recvDirect.text };
  if (fn.type === 'generic_name' || fn.type === 'generic_type') fn = field(fn, 'name') ?? fn.namedChildren[0] ?? fn;
  const m = MEMBER[fn.type];
  if (m) {
    const obj = field(fn, m[0]) ?? field(fn, 'argument');
    const name = m[1] ? field(fn, m[1]) : fn.namedChildren.at(-1);
    if (name) return { name: stripGenerics(name.text), recv: obj?.text ?? null };
  }
  if (/identifier|^name$|^super$|qualified_name/.test(fn.type)) return { name: stripGenerics(fn.text), recv: null };
  return null;
}

export const isNew = (t) => t === 'object_creation_expression' || t === 'new_expression';

export function funcName(node) {
  const n = field(node, 'name');
  if (n) return n.text;
  let d = field(node, 'declarator'); // C/C++
  while (d && field(d, 'declarator')) d = field(d, 'declarator');
  return d ? d.text.replace(/^.*::/, '') : null;
}

export function params(node) {
  let list = field(node, 'parameters');
  if (!list) { let d = field(node, 'declarator'); while (d && !list) { list = field(d, 'parameters'); d = field(d, 'declarator'); } }
  if (!list) { const p = field(node, 'parameter'); return p ? [{ name: p.text, type: null }] : []; }
  if (list.type === 'identifier') return [{ name: list.text, type: null }];
  const out = [];
  for (const p of list.namedChildren) {
    if (/comment|separator|receiver_parameter|self_parameter/.test(p.type)) continue;
    let name = field(p, 'name') ?? field(p, 'pattern') ?? field(p, 'left');
    if (!name) name = /identifier$|pattern$/.test(p.type) ? p : p.namedChildren.find((c) => /identifier|variable_name/.test(c.type)) ?? p;
    if (name.type === 'typed_parameter') name = name.namedChildren[0];
    const type = field(p, 'type')?.text.replace(/^:\s*/, '') ?? null;
    if (/^(self|cls)$/.test(name.text)) continue;
    out.push({ name: oneLine(name.text, 40), type, optional: /optional|default/.test(p.type) || !!field(p, 'value') });
  }
  return out;
}

function docOf(node, langId) {
  if (langId === 'python') {
    const s = field(node, 'body')?.namedChildren[0];
    const str = s?.type === 'expression_statement' ? s.namedChildren[0] : s;
    if (str?.type === 'string') return clean(str.text);
  }
  let n = node;
  while (n.parent && /export_statement|decorated_definition|lexical_declaration|variable_declaration|type_declaration/.test(n.parent.type)) n = n.parent;
  const parts = [];
  for (let p = n.previousNamedSibling, below = n; p && /comment/.test(p.type) && line(below) - endLine(p) <= 1; below = p, p = p.previousNamedSibling) parts.unshift(p.text);
  return clean(parts.join('\n'));
}
const clean = (s) => s.replace(/^\s*(\/\*\*?|\*\/|\*|\/\/+|#+|"""|''')/gm, '').replace(/("""|'''|\*\/)\s*$/g, '').replace(/^r?["']+|["']+$/g, '').trim().slice(0, 600) || null;

export function signatureOf(node) {
  const body = field(node, 'body');
  const end = body ? body.startIndex - node.startIndex : node.text.indexOf('\n') >= 0 ? node.text.indexOf('\n') : node.text.length;
  // startIndex and text are both in UTF-16 units, so this slice is safe.
  return oneLine(node.text.slice(0, end).replace(/[{:]\s*$/, '').replace(/^(\s*@[\w.]+(\([^)]*\))?\s*)+/, ''), 200);
}

export function extract(root, file, langId) {
  const cfg = LANGS[langId];
  const inTests = isTestFile(file);
  const symbols = [], calls = [], imports = [], types = [];
  const stack = [];
  const container = () => [...stack].reverse().find((s) => s.kind === 'class');
  const owner = () => stack.at(-1);

  const add = (node, name, kind, extra = {}) => {
    const wrap = node.parent?.type === 'decorated_definition' ? node.parent : node;
    const c = container();
    const isMethod = kind === 'function' && c && owner() === c;
    const s = {
      id: `${file}#${c ? c.name + '.' : ''}${name}@${line(wrap)}`, name, file,
      kind: isMethod ? 'method' : kind, container: c?.name ?? null,
      start: line(wrap), end: endLine(wrap), signature: signatureOf(node), doc: docOf(node, langId),
      params: kind === 'function' ? params(node) : [],
      returns: field(node, 'return_type')?.text.replace(/^:\s*/, '') ?? (kind === 'function' && /java|csharp|cpp/.test(langId) ? field(node, 'type')?.text : null) ?? null,
      tags: tagsOf(wrap), ...extra,
    };
    s.isAsync = /^\s*(export\s+)?(default\s+)?(public|private|protected|static|\s)*async\b/.test(s.signature) || /=\s*async\b/.test(s.signature);
    if (/^Promise</.test(s.returns ?? '')) s.isAsync = true;
    s.isTest = kind === 'test' || (kind === 'function' && (s.tags.some((t) => /^@?(\w+\.)*(Test|ParameterizedTest|RepeatedTest|Fact|Theory|TestMethod)\b/.test(t)) || (inTests && /^(test_|test[A-Z]|Test[A-Z])/.test(name))));
    symbols.push(s);
    return s;
  };

  const visit = (node) => {
    const t = node.type;
    let pushed = null;

    if (cfg.functions.has(t)) {
      const name = funcName(node);
      if (name) pushed = add(node, name, 'function');
    } else if (cfg.classes.has(t)) {
      const name = field(node, 'name')?.text ?? field(node, 'type')?.text;
      if (name && (t !== 'type_spec' || /struct|interface/.test(field(node, 'type')?.type ?? ''))) {
        const supers = [];
        for (const c of node.namedChildren) if (SUPER_NODES.has(c.type)) walk(c, (x) => { if (/^(type_identifier|identifier|name)$/.test(x.type)) supers.push(x.text); if (x.type === 'type_arguments') return false; });
        const py = field(node, 'superclasses');
        if (py) for (const c of py.namedChildren) if (c.type !== 'keyword_argument') supers.push(stripGenerics(c.text));
        pushed = add(node, stripGenerics(name), 'class', { supers, isInterface: /interface|trait/.test(t) || field(node, 'type')?.type === 'interface_type' });
        pushed.kind = 'class';
      }
    } else if (cfg.lambdas.has(t)) {
      const p = node.parent;
      if (p?.type === 'variable_declarator' || p?.type === 'public_field_definition' || p?.type === 'field_definition') {
        const n = field(p, 'name') ?? field(p, 'property');
        if (n && /identifier/.test(n.type)) { pushed = add(node, n.text, 'function'); pushed.signature = oneLine(p.text.slice(0, node.startIndex - p.startIndex) + signatureOf(node).replace(/=>\s*$/, ''), 200); pushed.isAsync = /^async\b/.test(node.text); }
      } else if (p?.type === 'assignment_expression') {
        const n = field(p, 'left');
        if (n) { pushed = add(node, n.text.replace(/^.*\./, ''), 'function'); pushed.signature = oneLine(p.text.slice(0, node.startIndex - p.startIndex) + signatureOf(node), 200); }
      }
    }

    if (t in cfg.calls) {
      const c = callee(node, cfg);
      if (c?.name) {
        const args = field(node, 'arguments');
        const call = { name: c.name, recv: c.recv && oneLine(c.recv, 60), line: line(node), endLine: endLine(node), from: owner()?.id ?? null, args: args ? oneLine(args.text, 120) : '()', isNew: isNew(t), awaited: /await/.test(node.parent?.type ?? '') };
        calls.push(call);
        if (c.name === 'require' && !c.recv && args) imports.push({ module: args.text.replace(/^\(\s*['"`]|['"`]\s*\)$/g, ''), names: [], line: line(node) });
        // it('does x', () => {...}) blocks become test symbols so the calls inside belong to them.
        if (/^(it|test)$/.test(c.name) && args && !c.recv) {
          const [title, fn] = args.namedChildren;
          if (title && /string/.test(title.type) && fn && cfg.lambdas.has(fn.type)) pushed = add(node, title.text.replace(/^['"`]|['"`]$/g, ''), 'test', { signature: oneLine(title.text, 160) });
        }
      }
    }

    if (cfg.imports.has(t)) imports.push(...readImport(node, langId));
    collectType(node, langId, types, owner());

    if (pushed) stack.push(pushed);
    for (const c of node.namedChildren) if (c) visit(c);
    if (pushed) stack.pop();
  };
  visit(root);
  return { symbols, calls, imports, types };
}

function tagsOf(node) {
  const out = [];
  for (const c of node.namedChildren) {
    if (c.type === 'decorator' || /annotation/.test(c.type)) out.push(oneLine(c.text, 80));
    if (c.type === 'modifiers' || c.type === 'attribute_list') for (const a of c.namedChildren) if (/annotation|attribute/.test(a.type)) out.push(oneLine(a.text, 80));
  }
  return out;
}

function readImport(node, langId) {
  const at = line(node);
  if (/javascript|typescript|tsx/.test(langId)) {
    const src = field(node, 'source');
    if (!src) return [];
    const names = [];
    walk(node, (n) => {
      if (n.type === 'import_specifier') { names.push({ name: field(n, 'name').text, alias: (field(n, 'alias') ?? field(n, 'name')).text }); return false; }
      if (n.type === 'namespace_import') { names.push({ name: '*', alias: n.namedChildren[0]?.text }); return false; }
      if (n.type === 'import_clause') for (const c of n.namedChildren) if (c.type === 'identifier') names.push({ name: 'default', alias: c.text });
    });
    return [{ module: src.text.slice(1, -1), names, line: at, typeOnly: /^import\s+type\b/.test(node.text) }];
  }
  if (langId === 'python') {
    const pair = (n) => n.type === 'aliased_import' ? { name: field(n, 'name').text, alias: field(n, 'alias').text } : { name: n.text, alias: n.text };
    if (node.type === 'import_from_statement') {
      const mod = field(node, 'module_name');
      return [{ module: mod.text, names: node.namedChildren.filter((c) => c.startIndex > mod.endIndex).map(pair), line: at, from: true }];
    }
    return node.namedChildren.map((c) => ({ module: pair(c).name, names: [{ name: '*', alias: pair(c).alias }], line: at }));
  }
  const m = node.text.replace(/^\s*(import|using|use|#\s*include)\s+(static\s+)?/, '').replace(/[;"<>()]/g, '').trim();
  return [{ module: m, names: [{ name: m.split(/[.\\:/]+/).pop(), alias: m.split(/[.\\:/]+/).pop() }], line: at }];
}

function collectType(node, langId, types, owner) {
  const push = (name, type) => { const ty = type && stripGenerics(type); if (name && ty) types.push({ name, type: ty, start: owner?.kind === 'class' || !owner ? 0 : owner.start, end: owner?.kind === 'class' || !owner ? 1e9 : owner.end }); };
  switch (node.type) {
    case 'field_declaration': case 'local_variable_declaration': case 'variable_declaration': {
      const ty = field(node, 'type');
      if (!ty) return;
      for (const d of node.namedChildren) if (d.type === 'variable_declarator') {
        const n = field(d, 'name') ?? d.namedChildren[0];
        const v = field(d, 'value') ?? d.namedChildren.at(-1);
        push(n?.text, ty.text === 'var' ? /new\s+(\w+)/.exec(v?.text ?? '')?.[1] : ty.text);
      }
      return;
    }
    case 'formal_parameter': case 'parameter': case 'parameter_declaration': case 'enhanced_for_statement': case 'resource':
      push((field(node, 'name') ?? field(node, 'pattern'))?.text, field(node, 'type')?.text); return;
    case 'required_parameter': case 'optional_parameter':
      if (node.namedChildren[0]?.type === 'accessibility_modifier') { const ty = field(node, 'type'); if (ty) types.push({ name: field(node, 'pattern').text, type: stripGenerics(ty.text.replace(/^:\s*/, '')), start: 0, end: 1e9 }); return; }
      push(field(node, 'pattern')?.text, field(node, 'type')?.text.replace(/^:\s*/, '')); return;
    case 'public_field_definition': push(field(node, 'name')?.text, field(node, 'type')?.text.replace(/^:\s*/, '')); return;
    case 'typed_parameter': push(node.namedChildren[0]?.text, field(node, 'type')?.text); return;
    case 'typed_default_parameter': push(field(node, 'name')?.text, field(node, 'type')?.text); return;
    case 'variable_declarator': {
      const v = field(node, 'value');
      if (v?.type === 'new_expression') push(field(node, 'name')?.text, field(v, 'constructor')?.text);
      else if (field(node, 'type')) push(field(node, 'name')?.text, field(node, 'type').text.replace(/^:\s*/, ''));
      return;
    }
    case 'assignment': case 'assignment_expression': {
      const l = field(node, 'left'), r = field(node, 'right');
      if (!l || !r) return;
      const name = l.text.replace(/^(self|this)\./, '');
      if (name !== l.text) { // self.x = ... belongs to the whole class, so the type holds in its other methods too
        const known = r.type === 'identifier' ? types.findLast((t) => t.name === r.text && t.start === owner?.start)?.type : /^(call|new_expression)$/.test(r.type) ? /^(?:new\s+)?(?:\w+\.)*([A-Z]\w*)\s*[(<]/.exec(r.text)?.[1] : null;
        if (known) types.push({ name, type: known, start: 0, end: 1e9 });
        return;
      }
      if (langId === 'python' && r.type === 'call' && /^[\w.]*\b[A-Z]\w*$/.test(field(r, 'function').text)) push(name, field(r, 'function').text);
      else if (r.type === 'new_expression') push(name, field(r, 'constructor')?.text);
      else if (langId === 'python' && field(node, 'type')) push(name, field(node, 'type').text);
    }
  }
}
