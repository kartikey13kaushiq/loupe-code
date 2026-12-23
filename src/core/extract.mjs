// Turns one file's syntax tree into plain data: symbols, calls, imports, variable types, parent types.
import { NEUTRAL, cfgOf, isTestFile, isPage } from './langs.mjs';
import { walk, line, endLine, field, oneLine } from './parser.mjs';

const MEMBER = {
  member_expression: ['object', 'property'], attribute: ['object', 'attribute'], selector_expression: ['operand', 'field'],
  member_access_expression: ['expression', 'name'], field_expression: ['value', 'field'],
  scoped_identifier: ['path', 'name'], qualified_identifier: ['scope', 'name'], conditional_access_expression: ['condition', null],
};
const SUPER_NODES = new Set(['superclass', 'super_interfaces', 'extends_interfaces', 'class_heritage', 'extends_type_clause', 'base_list', 'base_clause', 'class_interface_clause', 'base_class_clause']);
const stripGenerics = (s) => /^[a-z_]\w*[?!]$/.test(s) ? s : s.replace(/<[^]*$/, '').replace(/^.*[.:\\]/, '').replace(/[?\[\]*&\s]/g, '');

/** Split `repo.save` into { name: 'save', recv: 'repo' }. */
export function callee(node, cfg) {
  const f = cfg.calls[node.type];
  let fn = f ? field(node, f) : null;
  if (!fn && node.type === 'object_creation_expression') fn = node.namedChildren.find((c) => /name|identifier/.test(c.type));
  if (!fn) return null;
  if (fn.type === 'variable_name' && fn.text === '$this') return { name: '__invoke', recv: '$this' }; // PHP: $this(...)
  const recvDirect = field(node, 'object') ?? field(node, 'receiver') ?? (node.type === 'scoped_call_expression' ? field(node, 'scope') : null);
  if (recvDirect) return { name: fn.text, recv: recvDirect.text };
  if (/^(type_instantiation_expression|index_expression|generic_function|instantiation_expression)$/.test(fn.type)) { const inner = field(fn, 'operand') ?? field(fn, 'function') ?? fn.namedChildren[0]; if (inner && (fn.type !== 'index_expression' || /^[\w.]+$/.test(inner.text))) fn = inner; }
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

/** C: EACH(list, x) { ... } looks like a function without a type. Inside another function it is a macro with a block. */
export const macroBlock = (n, lang) => lang === 'cpp' && n.type === 'function_definition' && !field(n, 'type') && n.parent?.type === 'compound_statement';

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
    if (!name && field(p, 'declarator')) { name = field(p, 'declarator'); while (field(name, 'declarator')) name = field(name, 'declarator'); if (/pointer|reference|array/.test(name.type)) name = name.namedChildren.find((c) => /identifier/.test(c.type)) ?? name; } // C and C++
    if (!name) name = /identifier$|pattern$/.test(p.type) ? p : p.namedChildren.find((c) => /identifier|variable_name/.test(c.type)) ?? p;
    if (name.type === 'typed_parameter') name = name.namedChildren[0];
    const type = field(p, 'type')?.text.replace(/^:\s*/, '') ?? null;
    if (/^(self|cls)$/.test(name.text)) continue;
    out.push({ name: oneLine(name.text, 40), type, optional: /optional|default/.test(p.type) || !!field(p, 'value') });
  }
  return out;
}

function docOf(node, langId) {
  if (node.doc) return clean(node.doc);
  if (langId === 'python') {
    const s = field(node, 'body')?.namedChildren[0];
    const str = s?.type === 'expression_statement' ? s.namedChildren[0] : s;
    if (str?.type === 'string') return clean(str.text);
  }
  let n = node;
  while (n.parent && /export_statement|decorated_definition|lexical_declaration|variable_declaration|type_declaration/.test(n.parent.type)) n = n.parent;
  const parts = [];
  let steps = 0;
  for (let p = n.previousNamedSibling, below = n; p && steps++ < 40 && /comment/.test(p.type) && line(below) - endLine(p) <= 1; below = p, p = p.previousNamedSibling) parts.unshift(p.text);
  const text = parts.join('\n');
  if (/<summary>/.test(text)) { // C#: the words in <summary>, without the marks
    const own = /<summary>([^]*?)<\/summary>/.exec(text.replace(/^\s*\/\/\/ ?/gm, ''))?.[1];
    if (own?.trim()) return clean(own.replace(/<(?:see|seealso|paramref|typeparamref)\b[^>]*?(?:cref|name|langword|href)="(?:[A-Z]:)?([^"]*)"\s*\/>/g, (_, n) => n.replace(/\{/g, '<').replace(/\}/g, '>')).replace(/<\/?[a-z]+\s*\/?>/g, ' ').replace(/[ \t]{2,}/g, ' '));
  }
  return clean(text);
}
const clean = (s) => s.replace(/^\s*(\/\*\*?|\*\/|\*|\/\/+|#+|"""|''')/gm, '').replace(/("""|'''|\*\/)\s*$/g, '').replace(/^r?["']+|["']+$/g, '').trim().slice(0, 600) || null;

export function signatureOf(node) {
  const body = field(node, 'body');
  const end = body ? body.startIndex - node.startIndex : node.text.indexOf('\n') >= 0 ? node.text.indexOf('\n') : node.text.length;
  // startIndex and text are both in UTF-16 units, so this slice is safe.
  return oneLine(node.text.slice(0, end).replace(/[{:]\s*$/, '').replace(/^(\s*@[\w.]+(\([^)]*\))?\s*)+/, ''), 200);
}

export function extract(root, file, langId, loose) {
  const cfg = loose ? NEUTRAL : cfgOf(langId);
  const inTests = isTestFile(file);
  const symbols = [], calls = [], imports = [], types = [], refs = new Map(), locals = new Map(), localLines = new Set();
  const stack = [];
  let inTestMod = 0;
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
      returns: (field(node, 'return_type') ?? (langId === 'go' ? field(node, 'result') : null))?.text.replace(/^:\s*/, '') ?? (kind === 'function' && /java|csharp|cpp/.test(langId) ? field(node, 'type')?.text : null) ?? null,
      tags: tagsOf(wrap), ...extra,
    };
    if (langId === 'rust') for (let p = wrap.previousNamedSibling, k = 0; p?.type === 'attribute_item' && k < 8; p = p.previousNamedSibling, k++) s.tags.push(oneLine(p.text, 80));
    if (node.receiver && !s.container) { s.container = node.receiver; s.kind = 'method'; }
    if (/(^|\s)(private|fileprivate)\s/.test(` ${wrap.text.slice(0, 600).replace(/@\w+(\([^()]*\))?|\/\/.*|\/\*[^]*?\*\//g, ' ').split(new RegExp(`\\b${s.name.replace(/[^\w]/g, '\\$&')}\\b`))[0].split(/[({=;]/)[0]} `)) s.hidden = true;
    if (inTestMod || s.tags.some((x) => /cfg\(test\)/.test(x))) s.inTest = true;
    s.isAsync = /^\s*(export\s+)?(default\s+)?(public|private|protected|static|\s)*async\b/.test(s.signature) || /=\s*async\b/.test(s.signature);
    if (/^Promise</.test(s.returns ?? '')) s.isAsync = true;
    s.isTest = kind === 'test' || (kind === 'function' && (s.tags.some((t) => /^#\[(\w+::)*test\b/.test(t) || /^@?(\w+\.)*(Test|ParameterizedTest|RepeatedTest|Fact|Theory|TestMethod)\b/.test(t)) || (inTests && /^(test_|test[A-Z]|Test[A-Z])/.test(name))));
    symbols.push(s);
    return s;
  };

  const goReceiver = (node) => { const r = langId === 'go' && field(node, 'receiver'); return r ? /\*?\s*([A-Za-z_]\w*)\s*(\[[^\]]*\])?\s*\)$/.exec(r.text)?.[1] ?? null : null; };
  /** A name used as a value: a callback, a decorator, a type. Joined to real symbols later, when all names are known. */
  const mention = (node) => {
    const p = node.parent, name = node.text;
    if (/^(bash|any:(sh|zsh|ksh|bash))$/.test(langId)) return; // a bare word is text there
    if (!p || name.length < 2 || !/^[$@A-Za-z_\u00C0-\uFFFF]/.test(name)) return;
    const own = owner()?.id ?? '';
    if (/definition|declaration|function_expression|generator_function|_item$|^method$|class|specifier|_signature$|type_spec/.test(p.type) && field(p, 'name')?.id === node.id && !/variable|parameter/.test(p.type)) return; // its own name
    if (declares(node, p)) { let set = locals.get(own); if (!set) locals.set(own, set = new Set()); set.add(name); localLines.add(`${name}@${line(node)}`); return; }
    for (let a = p, k = 0; a && k < 4; a = a.parent, k++) if (/^(import|export_clause|export_specifier|use_declaration|use_list|using_directive|package|namespace_use)/.test(a.type)) return;
    if (/import|package|label|namespace_declaration|use_declaration|using_directive|scoped_use|hash_key_symbol/.test(p.type)) return;
    if (langId === 'rust' && p.type === 'token_tree' && node.nextSibling?.type === 'token_tree' && node.nextSibling.text[0] === '(') { // a call inside a macro: tri!(self.peek())
      const args = node.nextSibling.text, before = /([\w.]+)(\.|::)$/.exec(p.text.slice(0, node.startIndex - p.startIndex).replace(/\s/g, ''));
      calls.push({ name, recv: before?.[1] ?? null, line: line(node), endLine: endLine(node), from: owner()?.id ?? null, args: oneLine(args, 120), argc: null, isNew: false }); return;
    }
    if (langId === 'java' && /^[a-z]/.test(name) && p.type !== 'method_reference') return; // a bare name is a field or a variable, never a method
    let recv = null;
    for (const [o, m] of [['object', 'property'], ['object', 'attribute'], ['operand', 'field'], ['expression', 'name'], ['value', 'field'], ['path', 'name'], ['scope', 'name'], ['object', 'field'], ['object', 'name'], ['package', 'name']]) if (field(p, m)?.id === node.id && field(p, o)) { recv = oneLine(field(p, o).text, 60); break; }
    if (p.type === 'method_reference' && p.namedChildren[0]?.id !== node.id) recv = p.namedChildren[0].text;
    // Without brackets this reads a property here; it does not use a method.
    if (recv && !(langId === 'dart' && /^(argument_list|keyword_argument)$/.test(p.parent?.type)) && /^(java|kotlin|swift|dart|csharp|groovy|solidity|cpp)$/.test(langId) && p.type !== 'method_reference' && !/callable_reference/.test(p.type)) return;
    if (!recv && /^(pair|keyword_argument|labeled_statement|field_declaration|enumerator|member_binding_expression|field_identifier)$/.test(p.type) && (field(p, 'key') ?? field(p, 'name'))?.id === node.id) return;
    const up = recv ? p : node, holder = up.parent;
    // `this.config.name` reads a field called config, and `x.save = ...` writes one. Neither uses a method of that name.
    if (recv && holder && (['object', 'operand', 'expression', 'argument', 'value'].some((f) => field(holder, f)?.id === up.id) && /member|attribute|selector|field_exp/.test(holder.type) || field(holder, 'left')?.id === up.id)) return;
    if (holder && (/call|invocation|new_expression|object_creation/.test(holder.type)) && ['function', 'constructor', 'name', 'type', 'method'].some((f) => field(holder, f)?.id === up.id)) return; // already counted as a call
    if (/call|invocation/.test(p.type) && ['function', 'name', 'method'].some((f) => field(p, f)?.id === node.id)) return;
    const k = `${own} ${recv ?? ''} ${name}`;
    if (!refs.has(k)) refs.set(k, { name, recv, line: line(node), endLine: line(node), from: own || null, args: '', ref: true, pos: [node.startPosition.row, node.startPosition.column] });
  };

  const visit = (node) => {
    const t = node.type;
    let pushed = null;

    if (macroBlock(node, langId)) calls.push({ name: funcName(node), recv: null, line: line(node), endLine: line(node), from: owner()?.id ?? null, args: '()', argc: null, isNew: false });
    else if (cfg.functions.has(t)) {
      let name = funcName(node);
      if (name && cfg.neutral) { const i = Math.max(name.lastIndexOf('::'), name.lastIndexOf('.'), name.lastIndexOf(':'), name.indexOf('#')); if (i > 0 && i < name.length - 1) { pushed = add(node, name.slice(i + 1), 'function'); pushed.container ??= name.slice(0, i).replace(/:$/, '').split(/[.:]/).pop(); pushed.kind = 'method'; } }
      if (name && !pushed) pushed = add(node, name, 'function');
      const home = goReceiver(node) ?? (langId === 'cpp' ? /(\w+)(?:<[^>]*>)?::~?\w+$/.exec(declaratorName(node) ?? '')?.[1] : null);
      if (pushed && home) { pushed.container = home; pushed.kind = 'method'; pushed.id = `${file}#${home}.${pushed.name}@${pushed.start}`; }
    } else if (cfg.classes.has(t)) {
      const name = field(node, 'name')?.text ?? field(node, 'type')?.text;
      if (name && (t !== 'type_spec' || /struct|interface/.test(field(node, 'type')?.type ?? ''))) {
        const supers = [];
        for (const c of node.namedChildren) if (SUPER_NODES.has(c.type)) walk(c, (x) => { if (/^(type_identifier|identifier|name)$/.test(x.type)) supers.push(x.text); if (x.type === 'type_arguments') return false; });
        const py = field(node, 'superclasses');
        if (py) for (const c of py.namedChildren) if (c.type !== 'keyword_argument') supers.push(stripGenerics(c.text));
        if (langId === 'go') walk(node, (x) => { if (x.type === 'field_declaration' && !field(x, 'name') && field(x, 'type')) supers.push(stripGenerics(field(x, 'type').text)); if (x.type === 'type_elem' || x.type === 'constraint_elem') supers.push(stripGenerics(x.text)); });
        pushed = add(node, stripGenerics(name), 'class', { supers, isInterface: node.isInterface || /interface|trait/.test(t) || field(node, 'type')?.type === 'interface_type' });
        pushed.kind = 'class';
      }
    } else if (cfg.lambdas.has(t)) {
      const p = node.parent;
      if (p?.type === 'variable_declarator' || p?.type === 'public_field_definition' || p?.type === 'field_definition') {
        const n = field(p, 'name') ?? field(p, 'property');
        if (n && /identifier/.test(n.type)) { pushed = add(node, n.text, 'function'); pushed.signature = oneLine(p.text.slice(0, node.startIndex - p.startIndex) + signatureOf(node).replace(/=>\s*$/, ''), 200); pushed.isAsync = /^async\b/.test(node.text); }
      } else if (p?.type === 'pair' && field(p, 'key')) { // { save() {...} } and { save: () => ... }
        const n = field(p, 'key').text.replace(/^['"`]|['"`]$/g, '');
        if (/^[\w$-]+$/.test(n)) { pushed = add(node, n, 'function'); pushed.signature = oneLine(`${n}: ${signatureOf(node)}`, 200); }
      } else if (p?.type === 'assignment_expression') {
        const n = field(p, 'left');
        const home = n && /^(.+)\.[\w$]+$/.exec(n.text)?.[1].replace(/\.prototype$/, '').split('.').pop();
        if (n) { pushed = add(node, n.text.replace(/^.*\./, ''), 'function'); pushed.signature = oneLine(p.text.slice(0, node.startIndex - p.startIndex) + signatureOf(node), 200); if (home && !/^(module|exports|window|global|globalThis|self|this)$/.test(home)) { pushed.container = home; pushed.kind = 'method'; } }
      } else if (field(node, 'name') && !cfg.neutral) { pushed = add(node, field(node, 'name').text, 'function'); // function onDone() {} used as a value
      }
    }

    if (t === 'test_block') { const n = field(node, 'name'); pushed = add(node, (n?.text ?? 'test').replace(/^['"`]+|['"`]+$/g, ''), 'test', { signature: oneLine(n?.text ?? 'test', 160) }); }
    // <SaveButton /> runs the SaveButton component.
    if (/^jsx_(opening|self_closing)_element$/.test(t)) { const n = field(node, 'name'); if (n && /^[A-Z]/.test(n.text)) { const i = n.text.lastIndexOf('.'); calls.push({ name: n.text.slice(i + 1), recv: i > 0 ? n.text.slice(0, i) : null, line: line(node), endLine: endLine(node), from: owner()?.id ?? null, args: '', jsx: true, pos: [n.startPosition.row, n.startPosition.column + (i > 0 ? i + 1 : 0)] }); } }
    if (/^(identifier|type_identifier|constant|property_identifier|field_identifier|name|variable_name|simple_identifier)$/.test(t)) mention(node);
    if (t in cfg.calls) {
      const c = callee(node, cfg);
      if (c?.name) {
        const args = field(node, 'arguments') ?? (langId === 'php' ? node.namedChildren.find((k) => k.type === 'arguments') : null);
        if (langId === 'php' && isNew(t) && /^(self|static)$/.test(c.name)) c.name = [...stack].reverse().find((s) => s.kind === 'class')?.name ?? c.name; // new self()
        const call = { name: c.name, recv: c.recv && oneLine(c.recv, 60), line: line(node), endLine: endLine(node), from: owner()?.id ?? null, args: args ? oneLine(args.text, 120) : '()', labels: args ? args.namedChildren.filter((a) => !/comment/.test(a.type)).map((a) => /^(keyword_argument|named_argument|labeled_argument)$/.test(a.type) ? (field(a, 'name') ?? field(a, 'label'))?.text ?? '_' : '_') : null, argc: args && args.count !== undefined ? args.count : args ? args.namedChildren.filter((a) => !/comment/.test(a.type)).length + (node.piped ? 1 : 0) : null, isNew: isNew(t), awaited: /await/.test(node.parent?.type ?? '') };
        if (args) call.argNames = args.namedChildren.filter((a) => !/comment/.test(a.type)).map((a) => { while (/^(argument|value_argument|parenthesized_expression)$/.test(a.type) && a.namedChildren.length === 1) a = a.namedChildren[0]; return /identifier$|variable_name/.test(a.type) ? a.text : isNew(a.type) ? `new ${callee(a, cfg)?.name ?? ''}` : null; });
        if (langId === 'csharp') call.generic = />$/.test((field(node, 'function') ?? node).text.trim());
        call.pos = spot(node, args, c.name);
        calls.push(call);
        if (/^(call|apply)$/.test(c.name) && /^[\w$.]+$/.test(c.recv ?? '') && /javascript|typescript|tsx/.test(langId)) { const i = c.recv.lastIndexOf('.'), name = c.recv.slice(i + 1), pos = spot(node, null, name); calls.push({ ...call, name, recv: i > 0 ? c.recv.slice(0, i) : null, argc: null, argNames: null, pos: pos && [node.startPosition.row, node.startPosition.column + node.text.search(new RegExp(`(?<![\\w$])${name.replace(/\$/g, '\\$&')}\\s*\\??\\.(call|apply)\\b`))] }); } // check.call(this, x) runs check
        if (langId === 'ruby' && /^(send|public_send|__send__)$/.test(c.name)) { const m = /^\(?\s*:(\w+[?!]?)/.exec(args?.text ?? ''); if (m) calls.push({ ...call, name: m[1], argc: Math.max(0, (call.argc ?? 1) - 1), argNames: null }); }
        if (c.name === 'require' && !c.recv && args) {
          // const send = require('send')  and  const { join } = require('path')
          let d = node.parent; const member = d?.type === 'member_expression' ? field(d, 'property')?.text : null; while (d && /member_expression|call_expression|await/.test(d.type)) d = d.parent;
          const l = d && (field(d, 'name') ?? field(d, 'left')), names = [];
          if (l && /^[\w$]+$/.test(l.text)) names.push({ name: member ?? 'default', alias: l.text, whole: !member });
          else if (l?.type === 'object_pattern') for (const m of l.text.matchAll(/([\w$]+)\s*(?::\s*([\w$]+))?\s*(?=[,}=])/g)) names.push({ name: m[1], alias: m[2] ?? m[1] });
          imports.push({ module: args.text.replace(/^\(\s*['"`]|['"`]\s*\)$/g, ''), names, line: line(node) });
        }
        // it('does x', () => {...}) blocks become test symbols so the calls inside belong to them.
        if (/^(it|test|test_that|testWidgets|specify)$/.test(c.name) && args && !c.recv) {
          const [title, fn] = args.namedChildren;
          if (title && /string/.test(title.type) && fn && cfg.lambdas.has(fn.type)) pushed = add(node, title.text.replace(/^['"`]|['"`]$/g, ''), 'test', { signature: oneLine(title.text, 160) });
        }
      }
    }

    if (t === 'preproc_function_def') { // #define TWICE(x) go(x, 2)
      const n = field(node, 'name')?.text, v = field(node, 'value')?.text ?? '';
      if (n) { pushed = add(node, n, 'function', { signature: oneLine(node.text.split('\n')[0].replace(/^\s*#\s*define\s+/, '').slice(0, n.length + 1 + (/\(([^)]*)\)/.exec(node.text)?.[1].length ?? 0) + 1), 200), macro: true });
        for (const m of v.matchAll(/(?<![\w.>])([A-Za-z_]\w*)\s*\(/g)) if (m[1] !== n && !/^(if|while|for|switch|sizeof|return|defined|do)$/.test(m[1])) calls.push({ name: m[1], recv: null, line: line(node) + v.slice(0, m.index).split('\n').length - 1, endLine: line(node), from: pushed.id, args: '', argc: null, isNew: false }); }
    }
    if (langId === 'ruby' && t === 'call' && /^(include|prepend|extend)$/.test(field(node, 'method')?.text ?? '') && !field(node, 'receiver')) { // methods of a module come along
      const k = [...stack].reverse().find((x) => x.kind === 'class');
      if (k) for (const a of field(node, 'arguments')?.namedChildren ?? []) if (/^[A-Z][\w:]*$/.test(a.text)) (k.supers ??= []).push(a.text.split('::').pop());
    }
    if (cfg.imports.has(t)) imports.push(...readImport(node, langId));
    if (t === 'export_statement' && field(node, 'source')) imports.push(...readImport(node, langId).map((i) => ({ ...i, again: true })));
    collectType(node, langId, types, owner());

    const testMod = langId === 'rust' && t === 'mod_item' && /^tests?$/.test(field(node, 'name')?.text ?? ''); if (testMod) inTestMod++;
    if (pushed) stack.push(pushed);
    for (const c of node.namedChildren) if (c) visit(c);
    if (pushed) stack.pop();
    if (testMod) inTestMod--;
  };
  visit(root);
  // A name also used for a local variable is that variable, not the function.
  // A bare name that is a parameter or a variable of the function around it is that variable, whatever else has the name.
  const byId = new Map(symbols.map((s) => [s.id, s]));
  const hidden = (id, name, at) => { if (at !== undefined && (langId === 'java' || localLines.has(`${name}@${at}`))) return false; for (const [o, set] of locals) { if (!o || !set.has(name) || !(o === id || encloses(symbols, o, id))) continue; const h = byId.get(o); if (!symbols.some((s) => s.name === name && s.kind !== 'method' && s !== h && s.start >= h.start && s.end <= h.end)) return true; } return false; };
  for (const c of calls) if (!c.recv && c.from && hidden(c.from, c.name, c.line)) c.local = true;
  if (langId === 'cpp') for (let i = calls.length - 1; i >= 0; i--) if (symbols.some((s) => s.kind === 'function' && !s.macro && s.start === calls[i].line && s.name !== calls[i].name && calls[i].from !== s.id && !encloses(symbols, s.id, calls[i].from))) calls.splice(i, 1); // PUB(int) go(int a) { : the mark in front of a function
  if (langId === 'cpp') { // int go(int a);  announces a function, it does not call one
    const L = root.text.split('\n'), announces = (c) => { if (c.from) return false; const at = L.slice(c.line - 1, c.line + 12).join('\n'), i = at.search(new RegExp(`\\b${c.name}\\s*\\(`)); if (i < 0) return false; return !/[={#]/.test(at.slice(0, i)) && /^\w+\s*\([^={]*?\)[^={;(]*;/.test(at.slice(i)); };
    calls.splice(0, calls.length, ...calls.filter((c) => !announces(c)));
    for (const [k, r] of refs) if (announces({ ...r, from: r.from })) refs.delete(k);
  }
  const kept = [...refs.values()].filter((r) => r.recv || !(r.from && hidden(r.from, r.name)));
  if (langId === 'perl') { // my ($self, $x) = @_;   my $self = shift;
    const lines = root.text.split('\n');
    for (const f of symbols) if (f.kind !== 'class' && !f.params.length) { const head = lines.slice(f.start - 1, Math.min(f.end, f.start + 8)).join('\n'), names = []; for (const m of head.matchAll(/\bmy\s*(?:\(([^)]*)\)|([$@%]\w+))\s*=\s*(@_|shift\b(?!\s*->)|\$_\[)/g)) names.push(...(m[1] ?? m[2]).split(',').map((x) => x.trim()).filter(Boolean)); f.params = names.filter((n) => !/^\$(self|class)$/.test(n)).map((name) => ({ name, type: null, optional: true })); }
  }
  return { symbols, calls: calls.concat(kept), imports, types, broken: root.hasError };
}

/** Where the name of the called function stands: [row, column], from 0. An editor needs the exact place. */
function spot(node, args, name) {
  const t = args && args.startIndex > node.startIndex ? node.text.slice(0, args.startIndex - node.startIndex) : node.text;
  let i = -1; for (const m of t.matchAll(new RegExp(`(?<![\\w$])${name.replace(/[^\w]/g, '\\$&')}(?![\\w$])`, 'g'))) i = m.index;
  if (i < 0) return null;
  const before = t.slice(0, i).split('\n');
  return [node.startPosition.row + before.length - 1, before.length > 1 ? before.at(-1).length : node.startPosition.column + i];
}

const encloses = (symbols, outer, inner) => { const a = symbols.find((s) => s.id === outer), b = symbols.find((s) => s.id === inner); return a && b && a.kind !== 'class' && a.start <= b.start && a.end >= b.end; };
const declaratorName = (node) => { let d = field(node, 'declarator'); while (d && field(d, 'declarator')) d = field(d, 'declarator'); return d?.text; };

/** Is this name being created here (a variable, a parameter, a function's own name) rather than used? */
export function declares(node, p) {
  const is = (...fs) => fs.some((f) => field(p, f)?.id === node.id);
  if (/declarator|^parameter$|_parameter$|enhanced_for|^resource$|let_declaration|^var_spec$|^const_spec$|definition$|_declaration$|^function_item$|_item$|^method$|^singleton_method$|^class$|^module$|specifier$|^type_spec$|import_specifier|catch_formal|^lambda$|_signature$/.test(p.type) && is('name', 'pattern', 'declarator', 'alias')) return true;
  if (/^(assignment|assignment_expression|augmented_assignment|for_statement|foreach_statement|for_in_statement|for_in_clause|named_expression|for_expression|short_var_declaration|operator_assignment)$/.test(p.type) && is('left', 'name', 'pattern')) return true;
  if (/^(parameters|formal_parameters|block_parameters|method_parameters|lambda_parameters|pattern_list|array_pattern|object_pattern|as_pattern_target|tuple_pattern|closure_parameters|left_assignment_list|rest_pattern|splat_parameter|parameter_list)$/.test(p.type)) return true;
  if (p.type === 'expression_list' && /short_var|range_clause|assignment_statement/.test(p.parent?.type ?? '') && field(p.parent, 'left')?.id === p.id) return true;
  return /^(shorthand_property_identifier_pattern|inferred_parameters)$/.test(p.type) || (/typed_parameter|default_parameter|variadic_parameter|list_splat_pattern|dictionary_splat_pattern/.test(p.type) && p.namedChildren[0]?.id === node.id) || (p.type === 'arrow_function' && is('parameter'));
}

function tagsOf(node) {
  if (node.tags) return node.tags;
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
      if (n.type === 'export_specifier') { const a = field(n, 'name'); if (a) names.push({ name: a.text, alias: (field(n, 'alias') ?? a).text }); return false; }
      if (n.type === 'import_specifier') { names.push({ name: field(n, 'name').text, alias: (field(n, 'alias') ?? field(n, 'name')).text }); return false; }
      if (n.type === 'namespace_import') { names.push({ name: '*', alias: n.namedChildren[0]?.text }); return false; }
      if (n.type === 'import_clause') for (const c of n.namedChildren) if (c.type === 'identifier') names.push({ name: 'default', alias: c.text });
    });
    if (node.type === 'export_statement' && !names.length) names.push({ name: '*', alias: '*' });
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
    case 'short_var_declaration': case 'let_declaration': case 'var_spec': { // Go, Rust
      const l = field(node, 'left') ?? field(node, 'pattern') ?? field(node, 'name'), r = field(node, 'right') ?? field(node, 'value'), ty = field(node, 'type');
      if (!l) return;
      const name = l.text.split(',')[0].replace(/^mut\s+/, '').trim();
      if (ty) return push(name, ty.text.replace(/^&?(mut\s+)?/, ''));
      if (!r) return;
      const made = /^&?((?:\w+(?:\.|::))*[A-Z]\w*)(?:::\w+)?\s*[({]/.exec(r.text)?.[1] ?? /^new\((\w+)\)/.exec(r.text)?.[1];
      const f1 = /^(?:(\w+)\.)?(\w+)\(/.exec(r.text) ?? (langId === 'rust' ? /^(?:.*\.)?()(\w+)\((?:[^()]|\([^()]*\))*\)\??$/s.exec(r.text) : null);
      if (f1 && (langId === 'go' || (langId === 'rust' && !made))) types.push({ name, via: f1[2], recv: f1[1] ?? null, start: owner?.start ?? 0, end: owner?.end ?? 1e9 }); else if (made) push(name, made);
      return;
    }
    case 'declaration': { const ty = field(node, 'type'); if (ty) for (const d of node.namedChildren) if (/declarator|identifier$/.test(d.type) && d.id !== ty.id) { let x = d; while (field(x, 'declarator')) x = field(x, 'declarator'); if (ty.text !== 'auto') push(x.text.replace(/^[*&\s]+/, ''), ty.text); } return; } // C++
    case 'field_declaration': case 'local_variable_declaration': case 'variable_declaration': {
      const ty = field(node, 'type');
      if (!ty) return;
      if (node.type === 'field_declaration' && !node.namedChildren.some((d) => d.type === 'variable_declarator')) { // Go, Rust, C++ fields
        for (const d of node.namedChildren) if (/^field_identifier$/.test(d.type) || (/declarator$/.test(d.type) && !/function/.test(d.type))) types.push({ name: d.text.replace(/^[*&\s]+/, ''), type: stripGenerics(ty.text.replace(/^&?(mut\s+)?/, '').replace(/^(Option|Box|Arc|Rc|RefCell|Mutex|unique_ptr|shared_ptr|std::unique_ptr|std::shared_ptr)<(.*)>$/, '$2')), start: 0, end: 1e9, of: owner?.name });
        return;
      }
      for (const d of node.namedChildren) if (d.type === 'variable_declarator') {
        const n = field(d, 'name') ?? d.namedChildren[0];
        const v = field(d, 'value') ?? d.namedChildren.at(-1);
        push(n?.text, ty.text === 'var' ? /new\s+(\w+)/.exec(v?.text ?? '')?.[1] : ty.text);
      }
      return;
    }
    case 'formal_parameter': case 'parameter': case 'parameter_declaration': case 'enhanced_for_statement': case 'resource':
      push((field(node, 'name') ?? field(node, 'pattern') ?? field(node, 'declarator'))?.text.replace(/^[*&\s]+/, ''), field(node, 'type')?.text.replace(/^&?(mut\s+)?/, '')); return;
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
      const made = /^(?:new\s+|&)?((?:\w+(?:\.|::))*[A-Z]\w*)(?:\.new|::new|\.create|::default)?\s*[({]/.exec(r.text)?.[1];
      if (langId !== 'php' && r.type !== 'new_expression' && made && /^(call|call_expression|x_value|composite_literal|struct_expression)$/.test(r.type)) push(name, made);
      else if (/^call(_expression)?$/.test(r.type) && field(r, 'function') && /^[\w.:]+$/.test(field(r, 'function').text)) { const w = field(r, 'function').text; types.push({ name, via: w.split(/[.:]+/).pop(), recv: w.includes('.') ? w.slice(0, w.lastIndexOf('.')) : null, start: owner?.kind === 'class' || !owner ? 0 : owner.start, end: owner?.kind === 'class' || !owner ? 1e9 : owner.end }); }
      else if (r.type === 'new_expression') push(name, field(r, 'constructor')?.text);
      else if (field(node, 'type')) push(name, field(node, 'type').text);
    }
  }
}
