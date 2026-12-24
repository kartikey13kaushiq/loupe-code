// Says what a statement does in plain English, straight from the syntax tree. No AI involved.
import { cfgOf } from './langs.mjs';
import { field, line, endLine, oneLine, walk, bare } from './parser.mjs';
import { callee, isNew, funcName, params } from './extract.mjs';

const c = (s, max = 48) => '`' + oneLine(s, max).replace(/`/g, "'") + '`';
const list = (a) => a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a.at(-1)}`;
const cond = (n) => n ? oneLine(bare(n.text), 60) : '';
const count = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

/** Statement to look at when the cursor is on a line: the outermost node that starts on it. */
export function statementAt(root, row, langId) {
  let best = null;
  const first = (n) => {
    for (const k of n.namedChildren) {
      if (!k || k.endPosition.row < row || k.startPosition.row > row) continue;
      if (k.startPosition.row === row && !/^(block|statement_block|class_body|switch_body|declaration_list|compound_statement|statement_list|body_statement)$/.test(k.type)) { best = k; return; }
      first(k);
      if (best) return;
    }
  };
  first(root);
  if (best) return best;
  // Middle of a multi-line statement: smallest statement-like node around the line.
  let n = root.descendantForPosition({ row, column: 0 }, { row, column: 1e4 });
  while (n?.parent && !/statement|declaration|definition|assignment|clause|(?:item$)/.test(n.type)) n = n.parent;
  return n && n.parent ? n : null;
}

export function describe(node, langId) {
  if (!node) return null;
  const cfg = cfgOf(langId);
  const t = node.type;
  const kid = (i) => node.namedChildren[i];

  if (/^x_/.test(t) && !/^x_(cond|range|type|supers|data)$/.test(t)) { const inner = node.namedChildren.filter((k) => !/comment|^identifier$/.test(k.type)); if (inner.length === 1 || /^x_|assignment|_statement$|^call$/.test(inner[0]?.type ?? '') && line(inner[0]) === line(node)) return describe(inner[0], langId); return null; }
  if (/comment/.test(t)) return 'A comment: a note for people, it does not run.';
  if (/^(export_statement|decorated_definition|await_expression|await|parenthesized_expression)$/.test(t)) {
    const inner = field(node, 'declaration') ?? field(node, 'definition') ?? node.namedChildren.find((k) => !/decorator|comment/.test(k.type));
    const d = inner && describe(inner, langId);
    if (!d) return `Makes ${c(node.text)} available to other files.`;
    if (t === 'export_statement') return d.replace(/\.$/, '') + ', and lets other files use it.';
    if (/await/.test(t)) return 'Waits for this to finish: ' + d[0].toLowerCase() + d.slice(1);
    return d;
  }
  if (t === 'expression_statement' || t === 'expression_statement_list') {
    if (/^string/.test(kid(0)?.type ?? '')) return 'A documentation string: describes the code around it.';
    return kid(0) ? describe(kid(0), langId) : null;
  }
  if (cfg.functions.has(t) || cfg.lambdas.has(t)) {
    const p = params(node).map((x) => c(x.name, 24));
    return `Defines ${/constructor/.test(t) ? 'the constructor' : 'a function'} ${c(funcName(node) ?? 'with no name')} that takes ${p.length ? list(p) : 'no inputs'}.`;
  }
  if (cfg.classes.has(t)) return `Defines the ${/interface|trait/.test(t) ? 'interface' : /enum/.test(t) ? 'fixed set of values' : /struct/.test(t) ? 'struct' : 'class'} ${c(field(node, 'name')?.text ?? field(node, 'type')?.text ?? '')}.`;
  if (cfg.imports.has(t)) return `Brings in code from elsewhere so this file can use it: ${c(node.text.replace(/^(import|from|using|use)\s+/, '').replace(/;$/, ''), 70)}.`;
  if (/^(package_declaration|namespace_declaration|package_clause)$/.test(t)) return 'Names the group of files this one belongs to.';
  if (/annotation|^decorator$|^attribute_list$/.test(t)) return `${c(node.text)} is a label that changes how the framework treats the code right below it.`;

  if (/^(if_statement|if_expression|if|unless)$/.test(t)) return `Checks whether ${c(cond(field(node, 'condition')), 60)}${field(node, 'alternative') ? ', and does one thing if so, another if not' : ', and only then runs the lines inside'}.`;
  if (/^elif_clause|^elsif/.test(t)) return `Otherwise, checks whether ${c(cond(field(node, 'condition')), 60)}.`;
  if (/^else_clause|^else$/.test(t)) return 'Runs when none of the checks above were true.';
  if (/^(for_in_statement|enhanced_for_statement|foreach_statement|for_expression|for_range_loop)$/.test(t) || (t === 'for_statement' && langId === 'python')) {
    const l = field(node, 'left') ?? field(node, 'name') ?? field(node, 'pattern') ?? field(node, 'declarator'), r = field(node, 'right') ?? field(node, 'value');
    return l && r ? `Goes through ${c(r.text)} one item at a time, calling each one ${c(l.text, 30)}.` : `Repeats for each item: ${c(node.text.split('\n')[0], 70)}.`;
  }
  if (/^for_statement$/.test(t)) return `Repeats the lines inside: ${c(node.text.split('\n')[0].replace(/\{\s*$/, ''), 70)}.`;
  if (/^(while_statement|while_expression|while|do_statement|until|loop_expression)$/.test(t)) return `Keeps repeating while ${c(cond(field(node, 'condition')) || 'true', 60)} holds.`;
  if (/^(try_statement|try_with_resources_statement|begin)$/.test(t)) return `Tries something that may fail, and has a plan for when it does${t.includes('resources') ? '. It also closes what it opened automatically' : ''}.`;
  if (/^(catch_clause|except_clause|rescue)$/.test(t)) { const what = node.text.split('\n')[0].replace(/^\s*(catch|except|rescue)\s*/, '').replace(/[{:]\s*$/, '').trim(); return `Runs only if the code above failed${what ? ` with ${c(what, 50)}` : ', whatever the reason'}.`; }
  if (/^finally_clause/.test(t)) return 'Always runs at the end, whether or not something failed.';
  if (/^(with_statement|using_statement)$/.test(t)) return `Opens ${c(node.text.split('\n')[0].replace(/^(async\s+)?with\s+/, '').replace(/:\s*$/, ''), 70)} and guarantees it is closed afterwards.`;
  if (/^(switch_statement|switch_expression|match_statement|match_expression|expression_switch_statement|case)$/.test(t)) return `Picks one path depending on the value of ${c(cond(field(node, 'value') ?? field(node, 'condition') ?? field(node, 'subject') ?? kid(0)))}.`;
  if (/switch_case|case_clause|switch_label|switch_block_statement_group/.test(t)) return node.head ? node.head === 'anything else' ? 'Handles everything the cases above did not.' : `Handles the case ${c(node.head)}.` : `Handles the case ${c(node.text.split('\n')[0].replace(/^case\s*/, '').replace(/:.*$/, ''))}.`;
  if (/^return_statement|^return_expression|^return$/.test(t)) {
    if (!kid(0)) return 'Stops here and gives nothing back.';
    const inner = kid(0).type in cfg.calls ? describe(kid(0), langId) : null;
    return inner ? `Gives back the result. ${inner}` : `Stops here and gives back ${c(kid(0).text, 70)}.`;
  }
  if (/^(throw_statement|raise_statement|throw_expression)$/.test(t)) return `Stops and reports a problem: ${c(kid(0)?.text ?? 'the same error again', 70)}.`;
  if (/^break_statement/.test(t)) return 'Leaves the loop (or switch) right away.';
  if (/^continue_statement/.test(t)) return 'Skips the rest of this round and moves to the next item.';
  if (t === 'pass_statement') return 'Does nothing. It is a placeholder.';
  if (t === 'assert_statement') return `Insists that ${c(node.text.replace(/^assert\s+/, ''), 70)} is true, and stops with an error if not.`;
  if (t === 'update_expression') return `Changes ${c(node.text)} by one.`;

  if (/^(lexical_declaration|variable_declaration|local_variable_declaration|local_declaration_statement|field_declaration|let_declaration|short_var_declaration|declaration|assignment|assignment_expression|augmented_assignment|compound_assignment_expr|assignment_statement|augmented_assignment_expression|variable_declarator|public_field_definition)$/.test(t)) {
    let d = node;
    for (let i = 0; i < 3; i++) d = d.namedChildren.find((k) => k.type === 'variable_declarator' || k.type === 'init_declarator' || (d.type === 'local_declaration_statement' && k.type === 'variable_declaration')) ?? d;
    const l = field(d, 'name') ?? field(d, 'left') ?? field(d, 'pattern') ?? field(d, 'declarator');
    let r = field(d, 'value') ?? field(d, 'right');
    if (!r && d.type === 'variable_declarator' && d.namedChildren.length > 1) r = d.namedChildren.at(-1); // C#
    if (r?.type === 'expression_list' && r.namedChildren.length === 1) r = r.namedChildren[0]; // Go
    if (!l) return null;
    if (!r) return `Sets aside a place called ${c(l.text)}${field(node, 'type') ? ` to hold a ${c(field(node, 'type').text)}` : ''}.`;
    if (cfg.lambdas.has(r.type)) return `Defines a function ${c(l.text)} that takes ${params(r).length ? list(params(r).map((x) => c(x.name, 24))) : 'no inputs'}.`;
    const src = unwrapCall(r, cfg);
    if (src) return `${src.awaited ? 'Waits for' : 'Calls'} ${callText(src.node, cfg)} and keeps the result as ${c(l.text)}.`;
    if (/augmented|compound/.test(t)) return `Updates ${c(l.text)}: ${c(node.text.replace(/;$/, ''), 70)}.`;
    if (/conditional_expression|ternary_expression/.test(r.type)) return `Sets ${c(l.text)} to one of two values, depending on a check: ${c(r.text, 70)}.`;
    return `Stores ${c(r.text)} as ${c(l.text)}.`;
  }
  if (/^jsx_(element|self_closing_element|opening_element)$/.test(t)) {
    const open = t === 'jsx_element' ? field(node, 'open_tag') ?? kid(0) : node;
    const name = field(open, 'name')?.text ?? 'a group';
    const attrs = open.namedChildren.filter((k) => k.type === 'jsx_attribute').map((k) => k.namedChildren[0]?.text);
    const text = t === 'jsx_element' ? oneLine(node.namedChildren.filter((k) => k.type === 'jsx_text').map((k) => k.text).join(' '), 40) : '';
    return `Puts ${/^[A-Z]/.test(name) ? 'the component' : 'a'} ${c(name, 30)} on the page${text ? ` with the text "${text.replace(/`/g, "'")}"` : ''}${attrs.length ? `, set up with ${list(attrs.slice(0, 4).map((a) => c(a, 24)))}${attrs.length > 4 ? ` and ${attrs.length - 4} more` : ''}` : ''}.`;
  }
  if (t === 'jsx_closing_element') return 'Closes the element opened above.';
  if (t === 'jsx_attribute') return `Gives the element above its ${c(kid(0)?.text ?? '')}${kid(1) ? `: ${c(kid(1).text, 60)}` : ''}.`;
  if (t === 'jsx_expression') return kid(0) ? /comment/.test(kid(0).type) ? 'A comment: a note for people, it does not run.' : `Works out what to show here: ${c(kid(0).text, 70)}.` : null;
  if (t === 'jsx_text') return `Shows the text "${oneLine(node.text, 60).replace(/`/g, "'")}".`;
  if (t === 'pair' || t === 'keyword_argument') { const k = field(node, 'key') ?? field(node, 'name'), v = field(node, 'value'); if (k && v) return `Sets ${c(k.text.replace(/^["']|["']$/g, ''), 30)} to ${c(v.text, 60)}.`; }
  if (t === 'explicit_constructor_invocation') return 'Runs the parent class\'s setup first.';
  if (t in cfg.calls) return isNew(t) ? `Creates a new ${c(callee(node, cfg)?.name ?? '')}.` : `Calls ${callText(node, cfg)}.`;
  return null;
}

function unwrapCall(n, cfg) {
  let awaited = false;
  if (/^await/.test(n.type)) { awaited = true; n = n.namedChildren[0]; }
  while (n && /^(x_|expression_list$)/.test(n.type) && n.namedChildren.length === 1) n = n.namedChildren[0];
  return n && n.type in cfg.calls && !isNew(n.type) ? { node: n, awaited } : null;
}
function callText(n, cfg) {
  const k = callee(n, cfg);
  if (!k) return c(n.text);
  const args = field(n, 'arguments')?.namedChildren.filter((a) => !/comment/.test(a.type)) ?? [];
  const recv = k.recv && !/^(this|self|super)$/.test(k.recv) && k.recv.length < 40 ? ` on ${c(k.recv, 40)}` : '';
  const short = args.length && args.every((a) => a.text.length < 26 && !a.text.includes('\n')) && args.length < 4;
  return `${c(k.name)}${recv}${args.length ? short ? ` with ${list(args.map((a) => c(a.text, 26)))}` : ` with ${count(args.length, 'value')}` : ''}`;
}

/** One line on what a whole block contains, when there is no single statement to describe. */
export function describeRange(root, start, end, langId) {
  const cfg = cfgOf(langId);
  const n = { check: 0, loop: 0, call: new Set(), ret: 0, fail: 0, handles: 0 };
  walk(root, (x) => {
    if (endLine(x) < start || line(x) > end) return false;
    if (line(x) < start) return;
    if (/^(if_statement|if_expression|if|elif_clause|conditional_expression|ternary_expression)$/.test(x.type)) n.check++;
    else if (/^(for_\w*(statement|expression|loop)|for|while\w*|foreach_statement|enhanced_for_statement|do_statement|loop_expression|until)$/.test(x.type)) n.loop++;
    else if (/^return(_statement|_expression)?$/.test(x.type) && x.namedChildCount) n.ret++;
    else if (/^(throw|raise)(_statement|_expression)?$/.test(x.type)) n.fail++;
    else if (/^(catch_clause|except_clause|rescue)$/.test(x.type)) n.handles++;
    if (x.type in cfg.calls) { const k = callee(x, cfg); if (k) n.call.add(k.name); }
  });
  const bits = [];
  if (n.check) bits.push(`makes ${count(n.check, 'decision')}`);
  if (n.loop) bits.push(`repeats work in ${count(n.loop, 'loop')}`);
  if (n.call.size) bits.push(`calls ${list([...n.call].slice(0, 5).map((x) => c(x, 30)))}${n.call.size > 5 ? ` and ${n.call.size - 5} more` : ''}`);
  if (n.handles) bits.push(`handles ${count(n.handles, 'kind')} of failure`);
  if (n.fail) bits.push(`can stop with an error in ${count(n.fail, 'place')}`);
  if (n.ret) bits.push(`gives back a result from ${count(n.ret, 'place')}`);
  return bits.length ? `This block ${list(bits)}.` : null;
}
