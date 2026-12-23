// Translates a tree-sitter tree, whatever its grammar calls things, into the common tree.
import { VNode, Source, calleeNode, mergeClauses } from './neutral.mjs';

// What each grammar calls the main ideas. Anything not listed is recognised by the general patterns below.
const ROLES = {
  kotlin: { function_declaration: 'function', secondary_constructor: 'function', anonymous_function: 'lambda', lambda_literal: 'lambda', class_declaration: 'class', object_declaration: 'class', companion_object: 'x', call_expression: 'call', jump_expression: 'jump', if_expression: 'if', when_expression: 'switch', when_entry: 'case', try_expression: 'try', catch_block: 'catch', finally_block: 'finally', property_declaration: 'assign', assignment: 'assign', import_header: 'import', control_structure_body: 'block', statements: 'block', function_body: 'block', class_body: 'block' },
  swift: { function_declaration: 'function', init_declaration: 'function', protocol_function_declaration: 'function', class_declaration: 'class', protocol_declaration: 'class', lambda_literal: 'lambda', call_expression: 'call', control_transfer_statement: 'jump', try_expression: 'x', await_expression: 'x', guard_statement: 'guard', switch_entry: 'case', do_statement: 'try', catch_block: 'catch', property_declaration: 'assign', statements: 'block', function_body: 'block', class_body: 'block', repeat_while_statement: 'until' },
  scala: { function_definition: 'function', function_declaration: 'function', class_definition: 'class', object_definition: 'class', trait_definition: 'class', enum_definition: 'class', call_expression: 'call', instance_expression: 'new', lambda_expression: 'lambda', if_expression: 'if', for_expression: 'foreach', while_expression: 'while', match_expression: 'switch', case_block: 'x', case_clause: 'case', try_expression: 'try', catch_clause: 'x', return_expression: 'return', throw_expression: 'throw', val_definition: 'assign', var_definition: 'assign', assignment_expression: 'assign', import_declaration: 'import', template_body: 'block' },
  dart: { class_definition: 'class', mixin_declaration: 'class', extension_declaration: 'class', enum_declaration: 'class', function_expression: 'lambda', library_import: 'import', initialized_variable_definition: 'assign', initialized_identifier: 'assign', static_final_declaration: 'assign', assignment_expression: 'assign', switch_statement_case: 'case', rethrow_expression: 'throw', throw_expression: 'throw' },
  lua: { function_declaration: 'function', function_definition: 'lambda', function_call: 'call', elseif_statement: 'elif', else_statement: 'else', repeat_statement: 'until', assignment_statement: 'assign' },
  r: { call: 'call', function_definition: 'lambda', braced_expression: 'block' },
  julia: { function_definition: 'function', macro_definition: 'function', struct_definition: 'class', abstract_definition: 'class', module_definition: 'module', call_expression: 'call', broadcast_call_expression: 'call', macrocall_expression: 'call', arrow_function_expression: 'lambda', do_clause: 'lambda', assignment: 'assign', compound_assignment_expression: 'assign', elseif_clause: 'elif', using_statement: 'import' },
  erlang: { call: 'call', case_expr: 'switch', cr_clause: 'case', if_expr: 'switch', if_clause: 'case', receive_expr: 'switch', try_expr: 'try', catch_clause: 'catch', match_expr: 'assign', fun_clause: 'lambda', record_decl: 'class', import_attribute: 'import', clause_body: 'block' },
  haskell: { apply: 'call', case: 'switch', alternative: 'case', lambda: 'lambda', import: 'import', data_type: 'class', newtype: 'class', class: 'class', instance: 'class', conditional: 'if' },
  ocaml: { application_expression: 'call', fun_expression: 'lambda', function_expression: 'switch', match_expression: 'switch', match_case: 'case', if_expression: 'if', open_module: 'import', module_definition: 'module', class_definition: 'class', type_definition: 'x', try_expression: 'try', for_expression: 'for', while_expression: 'while', method_definition: 'function' },
  bash: { command: 'call', variable_assignment: 'assign', case_statement: 'switch', case_item: 'case', c_style_for_statement: 'for', elif_clause: 'elif', do_group: 'block', compound_statement: 'block' },
  powershell: { function_statement: 'function', class_statement: 'class', class_method_definition: 'function', command: 'call', invokation_expression: 'call', flow_control_statement: 'jump', assignment_expression: 'assign', elseif_clause: 'elif', trap_statement: 'catch', script_block: 'block', statement_block: 'block' },
  perl: { subroutine_declaration_statement: 'function', method_declaration_statement: 'function', anonymous_subroutine_expression: 'lambda', package_statement: 'x', conditional_statement: 'if', elsif: 'elif', else: 'else', function_call_expression: 'call', ambiguous_function_call_expression: 'call', func1op_call_expression: 'call', func0op_call_expression: 'call', method_call_expression: 'call', loop_statement: 'while', cstyle_for_statement: 'for', postfix_conditional_expression: 'postif', postfix_loop_expression: 'postif', postfix_for_expression: 'postif', use_statement: 'import', require_expression: 'import', return_expression: 'return' },
  groovy: { function_definition: 'function', function_declaration: 'function', constructor_definition: 'function', class_definition: 'class', function_call: 'call', juxt_function_call: 'call', unary_op: 'x', for_in_loop: 'foreach', for_loop: 'for', while_loop: 'while', closure: 'closure', declaration: 'assign', assignment: 'assign', groovy_import: 'import', return: 'return' },
  zig: { function_declaration: 'function', call_expression: 'call', builtin_function: 'call', struct_declaration: 'x', variable_declaration: 'assign', assignment_expression: 'assign', if_expression: 'if', switch_expression: 'switch', switch_case: 'case', block_expression: 'block', return_expression: 'return', test_declaration: 'test', for_expression: 'foreach', while_expression: 'while' },
  nim: { proc_declaration: 'function', func_declaration: 'function', method_declaration: 'function', iterator_declaration: 'function', template_declaration: 'function', macro_declaration: 'function', converter_declaration: 'function', call: 'call', dot_expression: 'x', if: 'if', when: 'if', elif_branch: 'elif', else_branch: 'else', case: 'switch', of_branch: 'case', for: 'foreach', while: 'while', try: 'try', except_branch: 'catch', finally_branch: 'finally', variable_declaration: 'assign', assignment: 'assign', type_declaration: 'class', proc_expression: 'lambda', statement_list: 'block', import_from_statement: 'import' },
  d: { function_declaration: 'function', constructor: 'function', auto_declaration: 'assign', declarator: 'x', aggregate_foreach: 'foreach', foreach_statement: 'foreach', call_expression: 'call', new_expression: 'new', function_literal: 'lambda', scope_statement: 'x', throw_expression: 'throw', module_import: 'import', import_declaration: 'import', function_body: 'block', block_statement: 'block', unittest_declaration: 'test', class_declaration: 'class', struct_declaration: 'class', interface_declaration: 'class', assignment_expression: 'assign', assign_expression: 'assign', initializer: 'x' },
  ada: { subprogram_body: 'function', expression_function_declaration: 'function', package_body: 'class', package_declaration: 'class', task_body: 'function', procedure_call_statement: 'call', function_call: 'call', assignment_statement: 'assign', simple_return_statement: 'return', extended_return_statement: 'return', loop_statement: 'loop', elsif_statement_item: 'elif', exception_handler: 'catch', case_statement_alternative: 'case', with_clause: 'import', use_clause: 'import', full_type_declaration: 'x', handled_sequence_of_statements: 'block', sequence_of_statements: 'block' },
  fortran: { function: 'function', subroutine: 'function', program: 'function', module: 'module', submodule: 'module', derived_type_definition: 'class', subroutine_call: 'call', call_expression: 'call', do_loop: 'loop', do_loop_statement: 'loop', elseif_clause: 'elif', else_clause: 'else', keyword_statement: 'keyword', assignment_statement: 'assign', use_statement: 'import', select_case_statement: 'switch', case_statement: 'case', stop_statement: 'throw' },
  objc: { method_definition: 'function', function_definition: 'function', class_implementation: 'class', class_interface: 'class', protocol_declaration: 'class', category_implementation: 'class', message_expression: 'call', call_expression: 'call', block_literal: 'lambda', init_declarator: 'assign', assignment_expression: 'assign', preproc_include: 'import', module_import: 'import', try_statement: 'try', catch_clause: 'catch', throw_statement: 'throw', struct_specifier: 'class', implementation_definition: 'x' },
  matlab: { function_definition: 'function', class_definition: 'class', function_call: 'call', command: 'call', lambda: 'lambda', assignment: 'assign', elseif_clause: 'elif', case_clause: 'case', otherwise_clause: 'case', handle_operator: 'x' },
  solidity: { function_definition: 'function', constructor_definition: 'function', modifier_definition: 'function', fallback_receive_definition: 'function', contract_declaration: 'class', interface_declaration: 'class', library_declaration: 'class', struct_declaration: 'x', call_expression: 'call', emit_statement: 'call', modifier_invocation: 'call', revert_statement: 'throw', variable_declaration_statement: 'assign', assignment_expression: 'assign', augmented_assignment_expression: 'assign', import_directive: 'import' },
  gdscript: { function_definition: 'function', constructor_definition: 'function', class_definition: 'class', call: 'call', attribute_call: 'call', lambda: 'lambda', variable_statement: 'assign', const_statement: 'assign', assignment: 'assign', augmented_assignment: 'assign', elif_clause: 'elif', match_statement: 'switch', pattern_section: 'case' },
  gleam: { function: 'function', external_function: 'function', function_call: 'call', anonymous_function: 'lambda', case: 'switch', case_clause: 'case', let: 'assign', let_assert: 'assign', import: 'import', custom_type: 'class', type_definition: 'class', panic: 'throw' },
  elm: { function_call_expr: 'call', if_else_expr: 'if', case_of_expr: 'switch', case_of_branch: 'case', anonymous_function_expr: 'lambda', import_clause: 'import', type_declaration: 'class', type_alias_declaration: 'class' },
  rescript: { call_expression: 'call', function: 'lambda', if_expression: 'if', switch_expression: 'switch', switch_match: 'case', open_statement: 'import', module_declaration: 'module', try_expression: 'try', pipe_expression: 'x' },
  vim: { function_definition: 'function', call_expression: 'call', for_loop: 'foreach', while_loop: 'while', elseif_statement: 'elif', else_statement: 'else', let_statement: 'assign', lambda_expression: 'lambda', catch_statement: 'catch', finally_statement: 'finally', source_statement: 'import' },
  c: { function_definition: 'function', struct_specifier: 'class', enum_specifier: 'class', union_specifier: 'class', call_expression: 'call', init_declarator: 'assign', assignment_expression: 'assign', preproc_include: 'import', case_statement: 'case', preproc_function_def: 'function' },
};
ROLES.glsl = ROLES.cuda = ROLES.arduino = ROLES.c;

const GENERIC = [
  [/^(line_|block_|multiline_|doc_|documentation_)?comment(_\w+)?$|^haddock$/, 'comment'],
  [/^(function|method|procedure|subroutine|func|proc|constructor)_(definition|declaration|item|statement)$/, 'function'],
  [/^(class|struct|interface|trait|protocol|enum|record|union|contract|object)_(definition|declaration|item)$/, 'class'],
  [/^(call|function_call|method_call|call_expression|invocation_expression|method_invocation|function_call_expression)$/, 'call'],
  [/^(if|if_statement|if_expression|if_expr|conditional_statement)$/, 'if'], [/^unless(_statement)?$/, 'unless'],
  [/^(elif|elsif|elseif|else_if)(_clause|_statement|_branch)?$/, 'elif'], [/^else(_clause|_statement|_branch)?$/, 'else'],
  [/^(foreach_statement|for_in_statement|for_each_statement|enhanced_for_statement)$/, 'foreach'], [/^for(_statement|_loop|_expression)?$/, 'for'],
  [/^while(_statement|_loop|_expression)?$/, 'while'], [/^(do_statement|do_while_statement|until_statement|repeat_statement|repeat_until_statement)$/, 'until'], [/^loop(_statement|_expression)?$/, 'loop'],
  [/^(switch|match|case|select|when)(_statement|_expression|_expr)$/, 'switch'], [/^(case|when|match|switch)_(clause|arm|branch|entry|case|block|item)$|^default(_clause|_case)$/, 'case'],
  [/^(try|begin)(_statement|_expression|_block)?$/, 'try'], [/^(catch|except|rescue|handler)(_clause|_block|_statement|_branch)?$/, 'catch'], [/^finally(_clause|_block|_statement)?$/, 'finally'],
  [/^(return|return_statement|return_expression)$/, 'return'], [/^(throw|raise|throw_statement|raise_statement|throw_expression)$/, 'throw'],
  [/^break(_statement|_expression)?$/, 'break'], [/^(continue|next)(_statement|_expression)?$/, 'continue'],
  [/^(assignment|assignment_expression|assignment_statement|variable_assignment|local_variable_declaration)$/, 'assign'],
  [/^(import|import_statement|import_declaration|import_directive|include_statement|using_directive)$/, 'import'],
  [/^(lambda|lambda_expression|lambda_literal|closure_expression|anonymous_function|arrow_function)$/, 'lambda'],
  [/^(block|statement_block|compound_statement|block_statement|body|statement_list|statements|do_block|function_body|class_body|contract_body)$/, 'block'],
  [/(^|_)string(_literal|_lit)?$|^(line_string_literal|multi_line_string_literal|interpolated_string|interpolated_string_literal|raw_string_literal|dollar_quote_string|string_expression)$/, 'string'],
  [/(^|_)(identifier|variable_name|variable|var|sym_name|value_name|varname|bareword|atom|word|value_identifier|name|constant|module_name|const_name)$/, 'identifier'],
];
const cached = new Map();
function roleOf(lang, type) {
  const k = `${lang}:${type}`;
  let r = cached.get(k);
  if (r === undefined) { r = ROLES[lang]?.[type] ?? GENERIC.find(([re]) => re.test(type))?.[1] ?? null; cached.set(k, r); }
  return r;
}

const TYPE = { if: 'if_statement', unless: 'unless', elif: 'elif_clause', else: 'else_clause', foreach: 'foreach_statement', for: 'for_statement', while: 'while_statement', until: 'do_statement', loop: 'loop_expression', switch: 'switch_statement', case: 'case_clause', try: 'try_statement', catch: 'catch_clause', finally: 'finally_clause', return: 'return_statement', throw: 'throw_statement', break: 'break_statement', continue: 'continue_statement', import: 'import_statement', lambda: 'lambda', block: 'block', comment: 'comment', string: 'string', identifier: 'identifier' };
const NOISE = /^(modifiers?|visibility\w*|storage_class|annotation|attribute_list|keyword_\w+|end_\w+|comma|operator|relational_operator|binding_pattern_kind|value_binding_pattern|inferred_type|final_builtin|type_annotation|colon|eq|bang)$/;

export function adapt(raw, text, lang) {
  const src = new Source(text);
  src.bang = /^(julia|elixir|erlang|ocaml|haskell|nim|scala|gleam)$/.test(lang);
  // Read the raw tree once into plain objects: every hop into wasm is slow.
  const cur = raw.walk();
  const load = (parent) => {
    const o = { type: cur.nodeType, s: cur.startIndex, e: cur.endIndex, kids: [], f: Object.create(null), parent };
    if (cur.gotoFirstChild()) {
      do {
        if (!cur.nodeIsNamed) { if (cur.endIndex > cur.startIndex) (o.tokens ??= []).push(cur.nodeType); continue; }
        const fl = cur.currentFieldName, k = load(o);
        o.kids.push(k);
        if (fl) (o.f[fl] ??= []).push(k);
      } while (cur.gotoNextSibling());
      cur.gotoParent();
    }
    return o;
  };
  const top = load(null);
  cur.delete();
  const tx = (o) => text.slice(o.s, o.e);
  const get = (o, ...names) => { for (const n of names) if (o.f[n]?.length) return o.f[n][0]; return null; };
  const isId = (o) => roleOf(lang, o.type) === 'identifier';
  const deepId = (o) => { if (!o) return null; if (isId(o) && !o.kids.some((k) => k.e > k.s)) return o; for (const k of o.kids) { if (NOISE.test(k.type)) continue; const r = deepId(k); if (r) return r; } return isId(o) ? o : null; };
  const isBlock = (o) => ['block', 'closure'].includes(roleOf(lang, o.type));
  const mk = (type, o) => new VNode(type, src, o.s, o.e);
  const leaf = (o) => mk('identifier', o);

  const blockOf = (list, o) => { // several raw nodes seen as one block
    list = list.filter(Boolean);
    const b = list.length ? new VNode('block', src, list[0].s, list.at(-1).e) : new VNode('block', src, o.e, o.e);
    for (const k of list) for (const v of into(k)) b.add(v);
    return b;
  };
  /** Children of a block, with wrappers opened up. */
  const into = (o) => {
    if (isBlock(o) || /^(statements?|statement_list|do_group|body|x)$/.test(o.type)) { const v = []; for (const k of o.kids) v.push(...into(k)); return v; }
    const c = conv(o);
    return c ? c.type === 'block' ? c.namedChildren : [c] : [];
  };

  const params = (o) => {
    if (lang === 'kotlin') for (const l of o.kids.filter((k) => k.type === 'function_value_parameters')) for (let i = 1; i < l.kids.length; i++) if (l.kids[i].type !== 'parameter' && l.kids[i - 1].type === 'parameter' && !/modifiers/.test(l.kids[i].type)) { const d = l.kids[i], p = l.kids[i - 1]; p.f = { ...p.f, default_value: [d] }; p.kids = [...p.kids, d]; p.e = d.e; l.kids.splice(i, 1); i--; } // (a: Int = 1)
    let p = get(o, 'parameters', 'patterns', 'args', 'lambda_list');
    if (!p || p.type === 'parameter' || /type_param/.test(p.type)) p = o.kids.find((k) => !/type_param/.test(k.type) && /param\w*(s|_list|_part)$|^formal_part$|^function_arguments$|^parameter_list$|^formal_parameter_list$/.test(k.type));
    let list = p ? (lang === 'scala' ? o.kids.filter((k) => /^(class_)?parameters$/.test(k.type)).flatMap((k) => k.kids) : p.kids) : o.kids.filter((k) => /^(\w*_)?parameter$/.test(k.type));
    if (lang === 'vim' || lang === 'bash') list = p?.kids ?? [];
    const v = p ? mk('parameters', p) : list.length ? new VNode('parameters', src, list[0].s, list.at(-1).e) : new VNode('parameters', src, o.s, o.s);
    for (const k of list.flatMap((x) => /parameter_list|parameter_group|positional|optional_formal/.test(x.type) ? x.kids.filter((y) => !/optional_formal/.test(x.type) || /param/.test(y.type)) : [x])) {
      if (NOISE.test(k.type) || /comment|^comma$/.test(k.type) || k.type === 'unit') continue;
      const names = k.type === 'parameter_specification' || k.type === 'parameter_declaration' ? k.kids.filter(isId).slice(0, get(k, 'subtype_mark') ? -1 : undefined) : [];
      const typeNode = get(k, 'type', 'subtype_mark') ?? k.kids.find((x) => /type|^int$/.test(x.type)) ?? null;
      const nm = names[0] ?? (get(k, 'declarator') ? deepId(get(k, 'declarator')) : null) ?? (lang === 'swift' ? k.f.name?.[0] : get(k, 'name')) ?? (typeNode ? k.kids.find((x) => x !== typeNode && isId(x)) : null) ?? deepId(k);
      if (!nm || nm === typeNode) continue;
      const q = mk('parameter', k);
      q.add(leaf(nm.kids.length ? deepId(nm) ?? nm : nm), 'name');
      if (typeNode && typeNode !== nm) q.add(mk('x_type', typeNode), 'type');
      if (get(k, 'default_value', 'default')) q.add(conv(get(k, 'default_value', 'default')) ?? mk('string', get(k, 'default_value', 'default')), 'value');
      v.add(q);
    }
    return v;
  };

  const fnBody = (o) => {
    let list = o.f.body ?? o.f.block ?? null;
    if (!list) { const b = o.kids.filter(isBlock); list = b.length ? b.slice(-1) : null; }
    if (lang === 'fortran') list = o.kids.filter((k) => !/_statement$/.test(k.type) || /^(if|print|stop|keyword|assignment|select_case|write|read|open|close|where|use|do_loop|allocate|deallocate)_/.test(k.type)).filter((k) => k.type !== 'comment' || true);
    if (lang === 'ada') list = o.kids.filter((k) => /handled_sequence|declarative_part/.test(k.type));
    if (lang === 'vim') list = o.kids.filter((k) => k.type === 'body');
    return list ? blockOf(list, o) : null;
  };

  const func = (o, name, extra = {}) => {
    const f = mk('function_definition', o);
    if (name) f.add(leaf(name), 'name');
    const mods = o.kids.filter((k) => /^(modifiers|annotation|annotations|attribute|metadata)$/.test(k.type)); if (mods.length) f.tags = mods.flatMap((k) => tx(k).match(/@\w+(\([^)]*\))?/g) ?? []);
    if (lang === 'kotlin') { const rcv = o.kids.find((k) => k.s < (name?.s ?? 0) && /^(user_type|nullable_type|parenthesized_type)$/.test(k.type)); if (rcv) f.receiver = tx(rcv).replace(/<.*$|\?/gs, '').split('.').pop(); }
    f.add(extra.params ?? params(extra.sig ?? o), 'parameters');
    const rt = get(extra.sig ?? o, 'return_type', 'result', 'type');
    if (rt && /type|int|name/.test(rt.type) && rt.type !== 'function') f.add(mk('x_type', rt), 'return_type');
    const b = 'body' in extra ? extra.body : fnBody(o);
    if (b) f.add(b, 'body');
    return f;
  };

  const nameOfFunction = (o) => {
    if (o.type === 'init_declaration') { const i = text.indexOf('init', o.s); return { type: 'simple_identifier', s: i, e: i + 4, kids: [], f: {}, parent: o }; }
    if (lang === 'fortran') return deepId(o.kids.find((k) => /_statement$/.test(k.type)));
    if (lang === 'ada') return deepId(o.kids.find((k) => /_specification$/.test(k.type)) ?? o);
    if (lang === 'julia') { const sig = o.kids.find((k) => k.type === 'signature'); const c = sig && findFirst(sig, 'call_expression'); return c ? headId(c.kids[0]) : deepId(sig ?? o); }
    if (lang === 'vim') return deepId(o.kids.find((k) => k.type === 'function_declaration') ?? o);
    if (lang === 'objc' && o.type === 'method_definition') return o.kids.find(isId);
    let d = get(o, 'name', 'function', 'function_name', 'method_name') ?? null;
    if (!d && get(o, 'declarator')) { d = get(o, 'declarator'); while (get(d, 'declarator')) d = get(d, 'declarator'); }
    if (!d) d = o.kids.find((k) => /name|identifier/.test(k.type) && !/type/.test(k.type));
    if (!d && /init|constructor/.test(o.type)) return { s: o.s, e: o.s + (/^[\w]+/.exec(tx(o))?.[0].length ?? 0), kids: [], type: 'identifier' };
    if (d && lang === 'lua' && /index_expression/.test(d.type)) return d.kids.at(-1);
    return d;
  };
  const headId = (o) => /param|curly|braces/.test(o.type) && o.kids.length ? headId(o.kids[0]) : o.kids.length ? headId(o.kids.at(-1)) : o;
  const lastId = (o) => o.kids.length ? lastId(o.kids.at(-1)) : o;
  const findFirst = (o, t) => { if (o.type === t) return o; for (const k of o.kids) { const r = findFirst(k, t); if (r) return r; } return null; };

  const call = (o, s, e, argNodes, type = 'call') => {
    const c = mk(type, o);
    const f = calleeNode(src, s, e);
    c.add(f, type === 'new_expression' ? 'constructor' : 'function');
    // `load().save()` : the receiver is itself a call worth knowing about.
    if (f.type === 'attribute') for (const k of o.kids) if (k.s === s) for (const inner of callsIn(k)) c.add(inner);
    const list = argNodes.filter(Boolean);
    const a = list.length ? new VNode('argument_list', src, list[0].s, list.at(-1).e) : new VNode('argument_list', src, o.e, o.e);
    const put = (k, deep) => { if (k.type === 'value_argument' && k.f.name && k.f.value) { const v = mk('keyword_argument', k); v.add(leaf(k.f.name[0].kids[0] ?? k.f.name[0]), 'name'); const y = conv(k.f.value[0]); if (y) v.add(y, 'value'); a.add(v); return; } if (/arguments?$|argument_list$|argument_part|call_suffix|expr_args|parameter_part|value_arguments|command_elements/.test(k.type) && deep < 4) for (const x of k.kids) put(x, deep + 1); else { const v = conv(k); if (v) a.add(v); } };
    for (const k of list) put(k, 0);
    c.add(a, 'arguments');
    return c;
  };
  const callsIn = (o) => { const v = conv(o); if (!v) return []; if (v.type === 'call') return [v]; const out = []; const go = (n) => { for (const k of n.namedChildren) if (k.type === 'call') out.push(k); else go(k); }; go(v); return out; };

  const convCall = (o) => {
    if (lang === 'haskell' || lang === 'ocaml' || lang === 'elm') {
      const args = []; let h = o;
      if (lang === 'haskell') while (h.type === 'apply' && get(h, 'function')) { args.unshift(...(h.f.argument ?? [])); h = get(h, 'function'); }
      else { h = get(o, 'function', 'target'); args.push(...(o.f.argument ?? o.f.arg ?? [])); }
      return call(o, h.s, h.e, args);
    }
    if (o.type === 'message_expression') {
      const recv = get(o, 'receiver'), m = o.f.method?.[0];
      if (!m) return keep(o);
      const c = mk('call', o), at = new VNode('attribute', src, o.s, o.e);
      at.add(leaf(recv), 'object'); at.add(leaf(m), 'attribute'); c.add(at, 'function');
      for (const v of callsIn(recv)) c.add(v);
      const a = new VNode('argument_list', src, m.e, o.e - 1);
      for (const k of o.kids) if (k !== recv && !(o.f.method ?? []).includes(k)) { const v = conv(k); if (v) a.add(v); }
      return c.add(a, 'arguments');
    }
    if (lang === 'perl' && o.type === 'method_call_expression') { const inv = get(o, 'invocant'), m = get(o, 'method'); if (inv && m) return call(o, inv.s, m.e, o.f.arguments ?? []); }
    if (lang === 'powershell' && o.type === 'invokation_expression') { const a = o.kids.find((k) => /argument/.test(k.type)); return call(o, o.s, a ? a.s : o.e, a ? [a] : []); }
    if (lang === 'erlang') { const m = o.parent?.type === 'remote' ? o.parent : null, fn = get(o, 'expr'); return call(o, m ? m.s : fn.s, fn.e, o.f.args ?? []); }
    const args = o.kids.filter((k) => /arguments?$|argument_list$|argument_part|call_suffix|parameter_part|command_elements|call_argument/.test(k.type) || o.f.argument?.includes(k) || o.f.arguments?.includes(k) || o.f.args?.includes(k));
    if (lang === 'scala' || lang === 'groovy' || lang === 'kotlin') { // test("adds up") { ... }
      const m = /^(test|it|property|scenario|should|testSuite)\s*\(\s*("[^"]*")[^{]*\{/.exec(tx(o)); if (m) { const v = mk('test_block', o), a = o.s + m[0].indexOf(m[2]); v.add(new VNode('string', src, a, a + m[2].length), 'name'); return v.add(blockOf(o.kids.slice(1), o), 'body'); }
    }
    let fn = get(o, 'function', 'name', 'command_name', 'subroutine', 'macro') ?? o.kids.find((k) => !NOISE.test(k.type) && !args.includes(k));
    if (o.type === 'modifier_invocation') fn = o.kids[0];
    if (!fn) return keep(o);
    if (lang === 'bash' && (/^(return|exit|break|continue)$/.test(tx(fn)))) { const w = tx(fn); return Object.assign(mk(w === 'break' ? 'break_statement' : w === 'continue' ? 'continue_statement' : 'return_statement', o)); }
    if (lang === 'bash' && /^(source|\.)$/.test(tx(fn))) return mk('import_statement', o);
    if (lang === 'r') { const w = tx(fn); if (w === 'return') { const r = mk('return_statement', o); for (const a of args) for (const k of a.kids) r.add(conv(k)); return r; } if (w === 'stop') { const r = mk('throw_statement', o); for (const a of args) for (const k of a.kids) r.add(conv(k)); return r; } if (/^(library|require|source)$/.test(w)) return mk('import_statement', o); }
    if (lang === 'perl' && /^(die|croak|confess)$/.test(tx(fn))) { const r = mk('throw_statement', o); for (const k of o.kids) if (k !== fn) r.add(conv(k)); return r; }
    const rest = args.length ? args : o.kids.filter((k) => k !== fn && k.s >= fn.e && !NOISE.test(k.type));
    return call(o, fn.s < o.s ? o.s : fn.s, fn.e, rest);
  };

  /** Dart writes a call as two neighbours: `foo` `(1, 2)`. Join them, chain by chain. */
  const dartChain = (kids, o) => {
    const out = [];
    for (let i = 0; i < kids.length; i++) {
      if (kids[i + 1]?.type !== 'selector' || kids[i].type === 'selector') { const v = conv(kids[i]); if (v) out.push(v); continue; }
      const s = kids[i].s; let e = kids[i].e, last = null;
      while (kids[i + 1]?.type === 'selector' || kids[i + 1]?.type === 'cascade_section') {
        const k = kids[++i], part = k.kids[0];
        if (part?.type === 'argument_part') {
          const c = new VNode('call', src, s, k.e), f = calleeNode(src, s, e);
          c.add(f, 'function'); if (last) c.add(last);
          const a = new VNode('argument_list', src, part.s, part.e);
          const list = findFirst(part, 'arguments');
          for (const x of list?.kids ?? []) for (const v of dartChain(x.kids.length ? x.kids : [x], x)) a.add(v);
          c.add(a, 'arguments'); last = c;
        }
        e = k.e;
      }
      out.push(last ?? new VNode('x_selector', src, s, e));
    }
    return out;
  };

  const keep = (o) => {
    const live = lang === 'dart' ? dartChain(o.kids, o) : o.kids.map(conv).filter(Boolean);
    if (live.length === 1 && o.kids.length === 1 && tx(o).replace(/[;\s]+$/, '').length === o.kids[0].e - o.kids[0].s) return live[0]; // a wrapper around one thing
    if (live.length === 1 && lang === 'dart' && tx(o).replace(/;$/, '') === live[0].text) return live[0];
    const v = mk(/^(number|integer|float|decimal)/.test(o.type) ? 'number' : `x_${o.type}`, o);
    for (const k of live) v.add(k);
    return v;
  };

  const condition = (o, body) => get(o, 'condition', 'if') ?? o.f.exprList?.[0] ?? o.kids.find((k) => !isBlock(k) && !body.includes(k) && !NOISE.test(k.type) && !['else', 'elif', 'comment'].includes(roleOf(lang, k.type)) && !/^(if|while)$/.test(k.type)) ?? null;
  const bodyOf = (o) => {
    const f = o.f.consequence ?? o.f.then ?? o.f.body ?? o.f.block ?? o.f.statements;
    if (f) return f;
    const t = o.kids.filter((k) => k.type === 'then_clause' || isBlock(k));
    return t.slice(0, 1);
  };

  const withCond = (v, o, cond) => { if (cond) { const c = conv(cond); if (c) v.add(c, 'condition'); } return v; };
  const convIf = (o, role) => {
    const v = mk(TYPE[role], o);
    let body = bodyOf(o);
    let alt = [...(o.f.alternative ?? []), ...(o.f.else ?? [])], cond = condition(o, body);
    if (lang === 'elm') { body = [o.f.exprList[1]]; alt = [o.f.exprList[2]]; }
    if (lang === 'kotlin') { const b = o.kids.filter((k) => k.type === 'control_structure_body'); body = b.slice(0, 1); alt = b.slice(1); cond = o.kids[0]; }
    if (lang === 'swift') { const b = o.kids.filter((k) => k.type === 'statements'); body = b.slice(0, 1); alt = b.slice(1); const inner = o.kids.find((k) => k.type === 'if_statement'); if (inner) alt = [inner]; if (o.f.condition?.length > 1) { const all = o.f.condition, c = new VNode('x_cond', src, all[0].s, all.at(-1).e); for (const x of all) { const y = conv(x); if (y) c.add(y); } cond = c; } }
    if (lang === 'fortran') { body = o.kids.filter((k) => k !== cond && !/^(end_if|elseif_clause|else_clause|block_label)/.test(k.type)); }
    if (lang === 'solidity' && body.length > 1) { alt = body.slice(1); body = body.slice(0, 1); if (/^\s*(statement)$/.test(alt[0].type) && alt[0].kids[0]?.type === 'if_statement') alt = [alt[0].kids[0]]; }
    if (lang === 'bash') { const ks = o.kids.filter((k) => !/^(elif_clause|else_clause|comment)$/.test(k.type)); let i = 0; for (; i < ks.length; i++) if (/\bthen\b/.test(text.slice(i ? ks[i - 1].e : o.s, ks[i].s))) break; if (i > 0 && i <= ks.length) { body = ks.slice(i); cond = i === 1 ? ks[0] : (() => { const c = new VNode('x_cond', src, ks[0].s, ks[i - 1].e); for (const x of ks.slice(0, i)) { const y = conv(x); if (y) c.add(y); } return c; })(); } }
    if (cond instanceof VNode) v.add(cond, 'condition'); else withCond(v, o, cond);
    v.add(blockOf(body, o), 'consequence');
    if (!alt.length) alt = o.kids.filter((k) => ['else', 'elif'].includes(roleOf(lang, k.type)) || k.type === 'else_clause');
    if (!alt.length && role === 'if') { const b = o.kids.filter(isBlock); if (b.length > 1) alt = b.slice(1); }
    for (const a of alt) {
      const r = roleOf(lang, a.type);
      if (r === 'elif') v.add(convIf(a, 'elif'), 'alternative');
      else if (r === 'if') v.add(convIf(a, 'if'), 'alternative');
      else { const one = a.kids.length === 1 && roleOf(lang, a.kids[0].type) === 'if' ? a.kids[0] : null; if (one) v.add(convIf(one, 'if'), 'alternative'); else { const e = mk('else_clause', a); const inner = a.f.body ?? a.f.expression ?? a.f.block ?? (r === 'else' ? a.kids : [a]); e.add(blockOf(inner, a), 'body'); v.add(e, 'alternative'); } }
    }
    return v;
  };

  const convLoop = (o, role) => {
    let body = o.f.body ?? o.f.block ?? o.f.statements ?? o.kids.filter(isBlock).slice(-1);
    if (role === 'loop' && lang === 'fortran') body = o.kids.filter((k) => !/^(do_statement|end_do|while_statement)/.test(k.type));
    const head = { s: o.s, e: body[0]?.s ?? o.e };
    if (role === 'loop' && (o.kids.find((k) => /iteration_scheme|do_statement|while_statement/.test(k.type)))) {
      const h = o.kids.find((k) => /iteration_scheme|do_statement|while_statement/.test(k.type)); const w = /while\s*(.*)/is.exec(tx(h));
      role = w ? 'while' : tx(h).trim().toLowerCase() === 'do' ? 'loop' : 'for';
      if (role === 'while') { const v = mk('while_statement', o); v.add(new VNode('x_cond', src, h.s + w.index + w[0].length - w[1].length, h.e), 'condition'); return v.add(blockOf(body, o), 'body'); }
    }
    let L = get(o, 'left', 'variable', 'item', 'iterator'), R = get(o, 'right', 'value', 'collection', 'iter', 'list', 'sequence');
    if (role === 'for' || role === 'foreach') {
      if (!L || !R) {
        const inner = o.kids.filter((k) => !body.includes(k) && !NOISE.test(k.type) && k.type !== 'comment' && !/^(foreach|for)$/.test(k.type));
        const one = inner.length === 1 && inner[0].kids.length >= 2 && !/for_loop_parts|numeric_clause/.test(inner[0].type) ? inner[0].kids.filter((k) => !NOISE.test(k.type)) : inner;
        const deep = one.length === 1 && one[0].kids.length === 2 ? one[0].kids : one;
        if (deep.length >= 2 && !/;/.test(text.slice(head.s, head.e).replace(/;\s*0?\s*\.\./, '')) || lang === 'd') { L = deep[0]; R = { s: deep[1].s, e: deep.at(-1).e, type: 'x', kids: deep.slice(1), f: {} }; }
      }
      const isC = get(o, 'condition', 'initializer', 'initial') || o.kids.some((k) => /for_loop_parts|numeric_clause/.test(k.type));
      if (L && R && !isC) { const v = mk('foreach_statement', o); v.add(L.kids?.length ? conv(L) : leaf(L), 'left'); const r = R.type === 'x' ? new VNode('x_range', src, R.s, R.e) : conv(R); v.add(r, 'right'); return v.add(blockOf(body, o), 'body'); }
      const v = mk('for_statement', o);
      for (const k of o.kids) if (!body.includes(k)) { const c = conv(k); if (c) v.add(c); }
      return v.add(blockOf(body, o), 'body');
    }
    const v = mk(TYPE[role], o);
    if (role !== 'loop') withCond(v, o, condition(o, body));
    return v.add(blockOf(body, o), 'body');
  };

  const convSwitch = (o) => {
    const v = mk('switch_statement', o);
    const subject = get(o, 'value', 'condition', 'subject', 'subjects', 'expression', 'expr', 'scrutinee') ?? o.kids.find((k) => roleOf(lang, k.type) !== 'case' && !isBlock(k) && !NOISE.test(k.type) && k.type !== 'comment');
    if (subject && roleOf(lang, subject.type) !== 'case') v.add(conv(subject), 'value');
    const b = mk('switch_body', o);
    const cases = []; const go = (x) => { for (const k of x.kids) { const r = roleOf(lang, k.type); if (r === 'case' || r === 'else' && x !== subject) cases.push(k); else if (k !== subject && r !== 'switch' && r !== 'function' && r !== 'lambda') go(k); } }; go(o);
    for (const c of cases) {
      const k = mk('case_clause', c);
      let body = c.f.body ?? c.f.consequence ?? c.f.block ?? c.f.statements ?? c.f.expression ?? c.f.match ?? c.f.expr ?? (lang === 'gleam' ? c.f.value : null) ?? c.kids.filter(isBlock);
      if (lang === 'bash') body = (() => { let q = null, end = c.s; for (; end < c.e; end++) { const ch = text[end]; if (q) { if (ch === q) q = null; } else if (ch === '"' || ch === "'") q = ch; else if (ch === ')') break; } return c.kids.filter((x) => x.s > end); })();
      else if (!body.length) body = c.kids.slice(1);
      const shHead = lang === 'bash' && !body.length ? tx(c).replace(/\)\s*;;\s*$/, '') : null;
      if (roleOf(lang, c.type) === 'else') { k.head = 'anything else'; body = body.length ? body : c.kids; } else k.head = text.slice(c.s, body[0]?.s ?? c.e).replace(/\s*(->|=>|:|then|\)|do)\s*$/i, '').replace(/^\s*(case|when|\||of|is|default\s*$)\s*/i, (m) => /default/i.test(m) ? 'anything else' : '').trim() || 'anything else';
      if (/^(_|else|otherwise|\*)$/.test(k.head)) k.head = 'anything else';
      if (shHead) k.head = shHead;
      const pat = c.kids.find((x) => !body.includes(x) && x.s < (body[0]?.s ?? c.e)); if (pat) k.add(new VNode('case_pattern', src, pat.s, pat.e), 'pattern');
      for (const x of body) for (const s of into(x)) k.add(s);
      b.add(k);
    }
    return v.add(b, 'body');
  };

  const convTry = (o) => {
    const v = mk('try_statement', o);
    const hs = []; const find = (x) => { for (const k of x.kids) { const r = roleOf(lang, k.type); if (r === 'catch' || r === 'finally') hs.push(k); else if (lang === 'scala' && k.type === 'catch_clause') hs.push(k); else if (/handlers|cases|clauses/.test(k.type)) find(k); } }; find(o);
    v.add(blockOf(o.f.body ?? o.f.exprs ?? (o.kids.filter((k) => !hs.includes(k) && isBlock(k)).slice(0, 1).length ? o.kids.filter((k) => !hs.includes(k) && isBlock(k)).slice(0, 1) : o.kids.filter((k) => !hs.includes(k)).slice(0, 1)), o), 'body');
    for (const h of hs) { const fin = roleOf(lang, h.type) === 'finally', c = mk(fin ? 'finally_clause' : 'catch_clause', h); const b = h.f.body ?? h.kids.filter(isBlock).slice(-1); c.add(blockOf(b, h), 'body'); v.add(c); }
    return hs.length || lang !== 'swift' ? v : v.childForFieldName('body');
  };

  const convAssign = (o) => {
    let l = get(o, 'left', 'name', 'pattern', 'variable', 'lhs', 'declarator', 'variable_name', 'target'), r = get(o, 'right', 'value', 'rhs', 'result');
    const kids = o.kids.filter((k) => !NOISE.test(k.type) && k.type !== 'comment' && !(k.type === 'operator' || /assignement_operator/.test(k.type)));
    if (l && !r) r = kids.filter((k) => k.s >= l.e && !/^(type\w*|\w+_type|visibility|x_type)$/.test(k.type)).at(-1);
    if (!l) { if (kids.length < 2) return keep(o); l = kids[0]; r = kids.at(-1); }
    if (!r || r === l) { const v = mk('variable_declaration', o); const tn = o.kids.find((k) => /^(type_annotation|user_type|nullable_type|type|type_identifier)$/.test(k.type)) ?? l.kids?.find((k) => /type/.test(k.type)); if (tn) { const ti = mk('x_type', tn); ti.label = tx(tn).replace(/^:\s*/, '').replace(/[?!]$/, ''); v.add(ti, 'type'); } const d = mk('variable_declarator', l); d.add(leaf(deepId(l) ?? l), 'name'); return v.add(d); }
    if (l.type === 'variable_list' || l.type === 'expression_list') if (l.kids.length === 1) l = l.kids[0];
    const id = deepId(l);
    const v = mk(/augmented|compound/.test(o.type) || /^\s*(\+=|-=|\*=|\/=|\|\|=|~=|\.=)/.test(text.slice(l.e, r.s)) ? 'augmented_assignment' : 'assignment', o);
    v.add(id && (/pattern|declar|binding|variable/.test(l.type) || l === id) ? leaf(id) : keep(l), 'left');
    const ty = get(o, 'type') ?? l.kids.find((k) => /type/.test(k.type));
    if (ty && ty.s >= l.s && ty !== r) v.add(mk('x_type', ty), 'type');
    if (lang === 'dart' && o.f.value) { const c = dartChain(o.f.value, o); for (const x of c) v.add(x, 'right'); if (c.length) return v; }
    const body = conv(r);
    if (body) v.add(body, 'right');
    return v;
  };

  const lambdaNamed = (name, o, lam) => { // f = function(a) ... is a named function in every way that matters
    const f = mk('function_definition', o);
    f.add(leaf(name), 'name'); f.add(params(lam), 'parameters');
    const b = lam.f.body ?? lam.kids.filter(isBlock).slice(-1);
    return f.add(blockOf(b, lam), 'body');
  };
  const fnBinding = (o, nameNode, list, bodyList, head) => { // let f a b = ..., f a b = ...
    const f = mk('function_definition', o);
    f.add(leaf(nameNode), 'name');
    const p = list.length ? new VNode('parameters', src, list[0].s, list.at(-1).e) : new VNode('parameters', src, nameNode.e, nameNode.e);
    for (const k of list) { const id = deepId(k); const q = mk('parameter', k); q.add(id ? leaf(id) : mk('identifier', k), 'name'); p.add(q); }
    f.add(p, 'parameters'); f.add(blockOf(bodyList, o), 'body');
    f.arity = list.length; f.head = head;
    return f;
  };

  const special = (o) => {
    const t = o.type;
    if (lang === 'r' && t === 'binary_operator') {
      const op = o.tokens?.find((x) => /<-|=|->/.test(x)) ?? text.slice(get(o, 'lhs').e, get(o, 'rhs').s).trim();
      if (/^(<-|=|<<-)$/.test(op)) { const l = get(o, 'lhs'), r = get(o, 'rhs'); if (r.type === 'function_definition') return lambdaNamed(l, o, r); const v = mk('assignment', o); v.add(isId(l) ? leaf(l) : keep(l), 'left'); return v.add(conv(r), 'right'); }
    }
    if (lang === 'julia' && t === 'assignment' && /^(call_expression|where_expression|typed_expression)$/.test(o.kids[0]?.type) && findFirst(o.kids[0], 'call_expression')) { const c = findFirst(o.kids[0], 'call_expression'); return fnBinding(o, headId(c.kids[0]), c.kids.slice(1).flatMap((k) => k.kids), o.kids.slice(-1)); }
    if (lang === 'julia' && t === 'function_definition') { const c = findFirst(o.kids.find((k) => k.type === 'signature') ?? o, 'call_expression'); const f = func(o, nameOfFunction(o), { params: new VNode('parameters', src, o.s, o.s) }); if (c) for (const k of c.kids.slice(1).flatMap((x) => x.kids)) { const id = deepId(k); if (id) f.childForFieldName('parameters').add(mk('parameter', k).add(leaf(id), 'name')); } return f; }
    if (lang === 'elixir' && t === 'call' && /^defdelegate\b/.test(tx(o))) { // passes the work on to another module
      const args = o.kids.find((k) => k.type === 'arguments'), h = args?.kids[0], kw = /\bto:\s*([\w.]+)/.exec(tx(o))?.[1], as = /\bas:\s*:(\w+)/.exec(tx(o))?.[1];
      if (h?.type === 'call' && kw) { const n = h.kids[0], f = fnBinding(o, n, h.kids.find((k) => k.type === 'arguments')?.kids ?? [], [], ''), p = tx(o).indexOf(kw, tx(o).indexOf('to:')) + o.s, b = mk('block', o), c = new VNode('call', src, p, p + kw.length), at = new VNode('attribute', src, p, p + kw.length); at.add(new VNode('identifier', src, p, p + kw.length), 'object'); at.add(as ? new VNode('identifier', src, o.s + tx(o).lastIndexOf(as), o.s + tx(o).lastIndexOf(as) + as.length) : leaf(n), 'attribute'); c.add(at, 'function'); c.add(mk('argument_list', h), 'arguments'); b.add(c); f.namedChildren = f.namedChildren.filter((x) => x.type !== 'block'); return f.add(b, 'body'); }
    }
    if (lang === 'elixir' && t === 'call') return elixir(o);
    if (lang === 'elixir' && t === 'binary_operator') { const l = get(o, 'left'), r = get(o, 'right'); const op = text.slice(l.e, r.s).trim(); if (op === '=') { const v = mk('assignment', o); v.add(isId(l) ? leaf(l) : keep(l), 'left'); return v.add(conv(r), 'right'); } }
    if (lang === 'erlang' && t === 'remote') { const c = get(o, 'fun'); if (c) { const v = conv(c); if (v?.type === 'call') { v.startIndex = o.s; return v; } } }
    if (lang === 'erlang' && t === 'fun_decl') { const c = get(o, 'clause'); if (c) { const a = get(c, 'args')?.kids ?? []; const f = fnBinding(o, get(c, 'name') ?? deepId(c), a, c.f.body ?? [], text.slice(get(c, 'args')?.s ?? c.s, c.f.body?.[0].s ?? c.e).replace(/->\s*$/, '').trim()); f.clause = true; return f; } }
    if (lang === 'haskell' && (t === 'function' || t === 'bind') && get(o, 'name')) { const b = (o.f.match ?? []).flatMap((m) => m.f.expression ?? [m]); const p = get(o, 'patterns')?.kids ?? []; const top = /declarations|class_declarations|instance_declarations|local_binds/.test(o.parent?.type ?? ''); if (t === 'bind' && !/^(declarations|instance_declarations)$/.test(o.parent?.type ?? '')) { const v = mk('assignment', o); v.add(leaf(get(o, 'name')), 'left'); for (const x of b) v.add(conv(x), 'right'); return v; } if (t === 'bind' && !p.length && !new RegExp(`^${tx(get(o, 'name')).replace(/[^\w]/g, '\\$&')}\\s*::[^=]*(->|\\bIO\\b)`, 'm').test(text) && !/^[^=]*=\s*do\b/.test(tx(o))) { const v = mk('assignment', o); v.add(leaf(get(o, 'name')), 'left'); for (const x of b) v.add(conv(x), 'right'); return v; } if (top) { const f = fnBinding(o, get(o, 'name'), p, [...b, ...(o.f.binds ?? [])], text.slice(p[0]?.s ?? o.s, p.at(-1)?.e ?? o.s)); f.clause = true; return f; } }
    if (lang === 'haskell' && t === 'match') return keep(o);
    if (lang === 'haskell' && t === 'import') return mk('import_statement', o);
    if (lang === 'haskell' && /^(class|instance|data_type|newtype)$/.test(t)) return klass(o);
    if (lang === 'ocaml' && t === 'let_binding') {
      const n = get(o, 'pattern'), p = o.kids.filter((k) => k.type === 'parameter'), b = o.f.body ?? [];
      const lam = b[0] && /^(fun_expression|function_expression)$/.test(b[0].type);
      const local = o.parent?.parent?.type === 'let_expression';
      if (n && (p.length || lam || !local && b[0]?.type !== 'number')) return p.length || lam || !local ? fnBinding(o, deepId(n) ?? n, lam && b[0].type === 'fun_expression' ? [...p, ...b[0].kids.filter((k) => k.type === 'parameter')] : p, lam && b[0].type === 'fun_expression' ? b[0].f.body ?? b : b) : null;
      if (n && b.length) { const v = mk('assignment', o); v.add(leaf(deepId(n) ?? n), 'left'); return v.add(conv(b[0]), 'right'); }
    }
    if (lang === 'rescript' && t === 'let_binding') { const n = get(o, 'pattern'), b = get(o, 'body'); if (n && b?.type === 'function') return lambdaNamed(deepId(n) ?? n, o, b); if (n && b) { const v = mk('assignment', o); v.add(leaf(deepId(n) ?? n), 'left'); return v.add(conv(b), 'right'); } }
    if (lang === 'elm' && t === 'value_declaration') { const l = get(o, 'functionDeclarationLeft'); if (l) { const [n, ...p] = l.kids; const b = o.f.body ?? []; if (p.length || o.parent?.type === 'file') return fnBinding(o, n, p, b); const v = mk('assignment', o); v.add(leaf(n), 'left'); return v.add(conv(b[0]), 'right'); } }
    if (lang === 'dart' && /^(function_signature|method_signature)$/.test(t)) return null; // joined with its body below
    if (lang === 'lua' && t === 'assignment_statement') { const [l, r] = [o.kids[0], o.kids[1]]; const lam = r?.kids[0]; if (lam?.type === 'function_definition' && r.kids.length === 1) return lambdaNamed(lastId(l), o, lam); }
    if (lang === 'lua' && t === 'field') { const n = get(o, 'name'), v = get(o, 'value'); if (n && v?.type === 'function_definition') return lambdaNamed(n, o, v); }
    if (/^(export_attribute|spec|callback|type_alias|opaque|behaviour_attribute|exports|header|signature|type_signature|annotation_decl)$/.test(t) && /^(erlang|haskell)$/.test(lang)) return mk('x_announce', o);
    if (lang === 'elixir' && t === 'unary_operator' && text[o.s] === '@' && /^@(spec|type|typep|callback|impl|doc|moduledoc|opaque|macrocallback|behaviour)\b/.test(tx(o))) return mk('x_announce', o);
    if (get(o, 'name') && get(o, 'value') && /^(argument|named_argument|value_argument)$/.test(t)) { const v = mk('keyword_argument', o); v.add(leaf(get(o, 'name')), 'name'); return v.add(conv(get(o, 'value')), 'value'); }
    if (lang === 'elixir' && t === 'binary_operator' && get(o, 'right')?.type === 'call' && /\|>\s*$/.test(text.slice(get(o, 'left').e, get(o, 'right').s))) { const v = keep(o); for (const k of v.namedChildren) if (k.type === 'call' && k.startIndex >= get(o, 'right').s) k.piped = true; return v; }
    if (lang === 'solidity' && t === 'variable_declaration_statement') { const d = get(o, 'variable_declaration') ?? o.kids[0], v = mk('assignment', o); const n = get(d, 'name') ?? deepId(d); if (get(o, 'value')) { v.add(leaf(n), 'left'); if (get(d, 'type')) v.add(mk('x_type', get(d, 'type')), 'type'); return v.add(conv(get(o, 'value')), 'right'); } }
    if (lang === 'c' || lang === 'objc' || lang === 'glsl' || lang === 'cuda' || lang === 'arduino') if (t === 'declaration' && get(o, 'declarator')) { const d = get(o, 'declarator'); if (d.type === 'function_declarator') return mk('x_prototype', o); const ty = get(o, 'type'); if (d.type === 'init_declarator') { const v = mk('assignment', o); v.add(leaf(deepId(get(d, 'declarator')) ?? d), 'left'); if (ty) v.add(mk('x_type', ty), 'type'); return v.add(conv(get(d, 'value')), 'right'); } }
    if (lang === 'c' && /_specifier$/.test(t) && !get(o, 'body')) return mk('x_type', o);
    if (lang === 'powershell' && t === 'if_statement') return convIf(o, 'if');
    if (lang === 'scala' && t === 'infix_expression' && /^(in|should|must|when|can|-)$/.test(tx(get(o, 'operator') ?? o)) && /^(block|template_body)$/.test(get(o, 'right')?.type)) { const l = get(o, 'left'), v = mk(/^(in|-)$/.test(tx(get(o, 'operator'))) ? 'test_block' : 'x_group', o); if (v.type === 'test_block') v.add(mk('string', l), 'name'); return v.add(blockOf([get(o, 'right')], o), 'body'); }
    if (lang === 'groovy' && t === 'closure') return /function_definition|if_statement|for|while|class/.test(o.parent?.type ?? '') ? blockOf(o.kids, o) : convLambda(o);
    if (lang === 'zig' && t === 'variable_declaration') { const s = o.kids.find((k) => /^(struct|enum|union)_declaration$/.test(k.type)); if (s) { const c = mk('class_definition', o); c.add(leaf(deepId(o)), 'name'); return c.add(blockOf(s.kids, s), 'body'); } if (/@import/.test(tx(o))) return mk('import_statement', o); }
    return undefined;
  };

  const elixir = (o) => {
    const tn = get(o, 'target'), w = tn ? tx(tn) : '', args = o.kids.find((k) => k.type === 'arguments'), doB = o.kids.find((k) => k.type === 'do_block');
    const clauses = (b) => (b?.kids ?? []).filter((k) => k.type === 'stab_clause');
    const plain = (b) => (b?.kids ?? []).filter((k) => !/_block$|stab_clause/.test(k.type));
    const cased = (type, value) => { const v = mk(type, o); if (value) v.add(conv(value), 'value'); const b = mk('switch_body', doB ?? o); for (const c of clauses(doB)) { const k = mk('case_clause', c); const body = get(c, 'right') ?? c.kids.at(-1); k.head = text.slice(c.s, body.s).replace(/->\s*$/, '').trim(); if (k.head === '_' || k.head === 'true') k.head = 'anything else'; for (const x of body.type === 'body' ? body.kids : [body]) k.add(conv(x)); b.add(k); } return v.add(b, 'body'); };
    if (/^(def|defp|defmacro|defmacrop|defguard)$/.test(w) && args) {
      let h = args.kids[0]; if (h?.type === 'binary_operator') h = get(h, 'left');
      if (h) { const n = h.type === 'call' ? get(h, 'target') : h, p = h.type === 'call' ? h.kids.find((k) => k.type === 'arguments')?.kids ?? [] : []; const kw = args.kids.find((k) => k.type === 'keywords'); const body = doB ? plain(doB) : kw ? kw.kids.map((k) => get(k, 'value') ?? k.kids.at(-1)) : []; const f = fnBinding(o, n, p, body, text.slice(p[0]?.s ?? h.s, p.at(-1)?.e ?? h.e)); f.clause = true; return f; }
    }
    if (/^(defmodule|defprotocol|defimpl)$/.test(w) && args) { const c = mk('class_definition', o); c.add(leaf(args.kids[0]), 'name'); return c.add(blockOf(doB?.kids ?? [], o), 'body'); }
    if (/^(if|unless)$/.test(w) && doB) { const v = mk(w === 'if' ? 'if_statement' : 'unless', o); v.add(conv(args.kids[0]), 'condition'); v.add(blockOf(plain(doB), o), 'consequence'); const e = doB.kids.find((k) => k.type === 'else_block'); if (e) v.add(mk('else_clause', e).add(blockOf(e.kids, e), 'body'), 'alternative'); return v; }
    if (w === 'case' && doB) return cased('switch_statement', args?.kids[0]);
    if (/^(cond|receive)$/.test(w) && doB) return cased('switch_statement');
    if (w === 'for' && doB) { const g = args.kids[0], v = mk('foreach_statement', o); if (g?.type === 'binary_operator') { v.add(leaf(get(g, 'left')), 'left'); v.add(conv(get(g, 'right')), 'right'); } const b = blockOf(plain(doB), o); b.namedChildren.unshift(...args.kids.slice(1).map(conv).filter(Boolean)); for (const x of b.namedChildren) x.parent = b; return v.add(b, 'body'); }
    if (w === 'try' && doB) { const v = mk('try_statement', o); v.add(blockOf(plain(doB), o), 'body'); for (const k of doB.kids) if (/^(rescue|catch)_block$/.test(k.type)) v.add(mk('catch_clause', k).add(blockOf(k.kids.map((c) => get(c, 'right') ?? c), k), 'body')); else if (k.type === 'after_block') v.add(mk('finally_clause', k).add(blockOf(k.kids, k), 'body')); return v; }
    if (/^(import|alias|use|require)$/.test(w)) return mk('import_statement', o);
    if (w === 'raise' || w === 'throw') { const v = mk('throw_statement', o); for (const k of args?.kids ?? []) v.add(conv(k)); return v; }
    if (/^(test|describe)$/.test(w) && doB) { const f = mk(w === 'test' ? 'test_block' : 'x_group', o); if (args?.kids[0]) f.add(mk('string', args.kids[0]), 'name'); return f.add(blockOf(doB.kids, o), 'body'); }
    const c = tn ? call(o, tn.s, tn.e, [...(args ? [args] : [])]) : keep(o);
    if (doB) for (const k of doB.kids) { const v = conv(k); if (v) c.add(v); }
    return c;
  };

  const convLambda = (o) => { const v = mk('lambda', o); v.add(params(o), 'parameters'); const b = o.f.body ?? (o.kids.filter(isBlock).length ? o.kids.filter(isBlock).slice(-1) : o.kids.filter((k) => !/param/.test(k.type))); return v.add(blockOf(b, o), 'body'); };
  const klass = (o) => {
    const v = mk('class_definition', o);
    const h = o.type === 'type_declaration' && lang === 'nim' ? o : o;
    let n = get(h, 'name') ?? h.kids.find((k) => /name|identifier|symbol/.test(k.type) && !NOISE.test(k.type));
    if (n && !isId(n)) n = deepId(n) ?? n;
    if (lang === 'fortran') n = deepId(o.kids.find((k) => /statement/.test(k.type))) ?? n;
    n ??= deepId(o.kids.find((k) => /head|signature/.test(k.type)));
    if (!n || n.e - n.s > 200) return keep(o);
    v.add(leaf(n), 'name');
    const body = o.f.body ?? o.kids.filter(isBlock).slice(-1);
    const list = body.length ? body : o.kids.filter((k) => k !== n && k.s >= n.e);
    // Everything between the name and the body that looks like a type is a parent.
    const upto = body[0]?.s ?? n.e;
    if (upto > n.e) { const seg = text.slice(n.e, upto).replace(/\([^()]*\)/g, (m) => ' '.repeat(m.length)); if (/[:<]|extends|implements|with|is\s/.test(seg) && seg.length < 300) { const sup = new VNode('x_supers', src, n.e, upto); for (const m of seg.matchAll(/\b[A-Z]\w*\b/g)) sup.add(new VNode('identifier', src, n.e + m.index, n.e + m.index + m[0].length)); if (sup.namedChildren.length) v.add(sup, 'superclasses'); } }
    v.isInterface = /interface|trait|protocol/.test(o.type) || /^\s*(public |private |sealed |abstract )*(interface|protocol|trait)\b/.test(tx(o).slice(0, 60));
    const b = blockOf(list, o);
    return v.add(b, 'body');
  };

  /** Dart keeps a function's heading and body side by side; put them back together. */
  const joinDart = (o) => {
    const out = [];
    for (let i = 0; i < o.kids.length; i++) {
      const k = o.kids[i], n = o.kids[i + 1];
      const sig = /^(function_signature|method_signature)$/.test(k.type) || k.type === 'declaration' && findFirst(k, 'constructor_signature') ? findFirst(k, 'function_signature') ?? findFirst(k, 'constructor_signature') ?? findFirst(k, 'factory_constructor_signature') ?? findFirst(k, 'getter_signature') ?? findFirst(k, 'setter_signature') : null;
      if (sig) { const has = n?.type === 'function_body'; const all = { ...sig, s: k.s, e: has ? n.e : k.e }; const name = get(sig, 'name') ?? sig.kids.filter(isId).at(-1); if (name) { out.push(func(all, name, { sig, body: has ? blockOf([n], n) : null })); if (has) i++; continue; } }
      out.push(k);
    }
    return out;
  };

  function conv(o) {
    if (!o) return null;
    if (o instanceof VNode) return o;
    const sp = special(o);
    if (sp !== undefined) return sp;
    const role = roleOf(lang, o.type);
    switch (role) {
      case 'comment': case 'identifier': if (role === 'identifier' && o.kids.length) { const id = deepId(o); if (id && id !== o && id.e - id.s < o.e - o.s) return keep({ ...o, type: 'path' }); } return mk(role, o);
      case 'string': { const v = mk('string', o); for (const k of o.kids) if (/interpol|expansion|substitution|template|embedded/.test(k.type)) { const c = conv(k); if (c) v.add(c); } return v; }
      case 'function': { const n = nameOfFunction(o); if (!n) return convLambda(o); const sig = lang === 'fortran' ? o.kids[0] : lang === 'ada' ? o.kids.find((k) => /_specification$/.test(k.type)) : lang === 'vim' ? o.kids.find((k) => k.type === 'function_declaration') : lang === 'powershell' ? findFirst(o, 'parameter_list') : get(o, 'declarator')?.type === 'function_declarator' ? get(o, 'declarator') : lang === 'c' || lang === 'glsl' ? findFirst(get(o, 'declarator') ?? o, 'function_declarator') : null; if (lang === 'powershell' && sig) return func(o, n, { sig: { kids: sig.kids.filter((k) => k.type === 'script_parameter').map((k) => ({ ...k, type: 'parameter' })), f: {}, s: sig.s, e: sig.e, type: 'x' } }); const f = func(o, n, sig ? { sig } : {}); if (lang === 'lua') { const d = get(o, 'name'); if (d?.type === 'method_index_expression') f.receiver = tx(d.kids[0]).split('.').pop(); } return f; }
      case 'test': { const f = mk('test_block', o); const s = o.kids.find((k) => /string|identifier/.test(k.type)); if (s) f.add(mk('string', s), 'name'); const b = fnBody(o); return b ? f.add(b, 'body') : f; }
      case 'class': return klass(o);
      case 'module': return blockWrap(o);
      case 'lambda': return convLambda(o);
      case 'call': return convCall(o);
      case 'new': { const n = o.kids[0]; return n ? call(o, n.s, n.e, o.kids.slice(1), 'new_expression') : keep(o); }
      case 'if': case 'unless': return convIf(o, role);
      case 'guard': { const v = mk('if_statement', o); const b = o.kids.filter((k) => k.type === 'statements'); const cs = o.f.condition ?? []; const c = new VNode('x_cond', src, cs[0]?.s ?? o.s, cs.at(-1)?.e ?? o.e); c.label = `not (${c.text})`; v.add(c, 'condition'); for (const x of cs) for (const k of callsIn(x)) v.add(k); return v.add(blockOf(b, o), 'consequence'); }
      case 'postif': { const word = tx(o).match(/\b(if|unless|while|until|for|foreach)\b(?![^]*\b(if|unless|while|until|for|foreach)\b)/)?.[1] ?? 'if'; const c = get(o, 'condition', 'list'), b = o.kids.find((k) => k !== c); const v = mk(/if/.test(word) ? 'if_statement' : word === 'unless' ? 'unless' : /for/.test(word) ? 'for_statement' : 'while_statement', o); if (c) v.add(conv(c), 'condition'); const bl = blockOf([b], o); return v.add(bl, /if|unless/.test(word) ? 'consequence' : 'body'); }
      case 'foreach': case 'for': case 'while': case 'until': case 'loop': return convLoop(o, role);
      case 'switch': return convSwitch(o);
      case 'try': return convTry(o);
      case 'jump': { const w = /^\s*(\w+)/.exec(tx(o))?.[1]?.toLowerCase() ?? ''; const v = mk(/^return/.test(w) ? 'return_statement' : /^(throw|raise|exit)/.test(w) ? 'throw_statement' : /^break/.test(w) ? 'break_statement' : /^(continue|next)/.test(w) ? 'continue_statement' : 'return_statement', o); for (const k of o.kids) v.add(conv(k)); return v; }
      case 'keyword': { const w = tx(o).trim().toLowerCase(); return mk(w === 'return' ? 'return_statement' : w === 'exit' ? 'break_statement' : w === 'cycle' ? 'continue_statement' : /stop/.test(w) ? 'throw_statement' : 'x_keyword', o); }
      case 'return': case 'throw': case 'break': case 'continue': { const v = mk(TYPE[role], o); for (const k of o.kids) if (!/^(return|throw)$/.test(k.type)) v.add(conv(k)); return v; }
      case 'assign': return convAssign(o);
      case 'import': return mk('import_statement', o);
      case 'block': { const v = mk('block', o); for (const k of o.kids) for (const c of into(k)) v.add(c); return v; }
      default: return keep(o);
    }
  }
  const blockWrap = (o) => { const v = mk('x_module', o); for (const k of o.kids) { const c = conv(k); if (c) v.add(c); } return v; };

  if (lang === 'dart') { const fix = (o) => {
    for (const k of o.kids) fix(k);
    if (o.type === 'method_signature') return;
    if (o.type === 'try_statement') for (let i = 0; i + 1 < o.kids.length; i++) if (/^type_identifier$/.test(o.kids[i].type) && /^(block|catch_clause|type_arguments)$/.test(o.kids[i + 1].type)) { const ty = o.kids[i], nx = o.kids[i + 1]; const on = text.lastIndexOf('on', ty.s); if (nx.type === 'catch_clause') { nx.s = on; o.kids.splice(i, 1); i--; } else if (nx.type === 'block') { const c = { type: 'catch_clause', s: on, e: nx.e, kids: [nx], f: { body: [nx] }, parent: o }; nx.parent = c; o.kids.splice(i, 2, c); } } else if (o.kids[i].type === 'catch_clause' && o.kids[i + 1].type === 'block') { const c = o.kids[i], b = o.kids[i + 1]; c.kids = [...c.kids, b]; c.f = { ...c.f, body: [b] }; c.e = b.e; b.parent = c; o.kids.splice(i + 1, 1); }
    // `go(x).then(y)` arrives as a row of pieces; tie each row together.
    for (let i = 1; i < o.kids.length; i++) if (o.kids[i].type === 'selector' && (i > 1 || o.kids.length > 2 || /return|throw|function_body|argument$|await/.test(o.type)) && o.type !== 'dart_chain') { let j = i; while (o.kids[j + 1]?.type === 'selector') j++; const part = o.kids.slice(i - 1, j + 1); o.kids.splice(i - 1, part.length, { type: 'dart_chain', s: part[0].s, e: part.at(-1).e, kids: part, f: {}, parent: o }); }
    if (o.kids.some((k) => /^(function_signature|method_signature|declaration)$/.test(k.type))) o.kids = joinDart(o); }; fix(top); }
  const program = new VNode('program', src, 0, text.length);
  for (const k of top.kids) for (const v of into(k)) program.add(v);
  return mergeClauses(program);
}
