// Draws a function as a flowchart. Shapes and arrows come from the syntax tree, so the picture cannot invent steps.
import { cfgOf } from './langs.mjs';
import { macroBlock } from './extract.mjs';
import { field, line, endLine, oneLine, bare } from './parser.mjs';
import { funcName } from './extract.mjs';

const MAX_NODES = 34;
const BLOCK = /^(block|statement_block|compound_statement|body_statement|switch_block|then|do|do_block|statement_list|constructor_body|block_body)$/;
const cond = (n) => oneLine(bare(n?.text ?? ''), 60);

// Where `break` inside a switch leaves the switch. Elsewhere (shell, Rust, Python, Kotlin, ...) it leaves the loop around it.
const SWITCH_BREAKS = /^(javascript|typescript|tsx|java|c|cpp|csharp|php|go|swift|dart|objc|solidity|glsl|groovy|zig|awk|powershell)$|^any:(d|hx|as|ino|hlsl|metal|wgsl|cs|m|mm|pawn|sp|gd|vala|jsp|aspx)$/;

// Calls that never come back.
const STOPS = {
  swift: /^(fatalError|preconditionFailure)\s*\(/, kotlin: /^(error|TODO|exitProcess)\s*\(/, rust: /^(?:\w+::)?(panic|bail|unreachable|unimplemented|todo)!|^(std::)?process::exit\s*\(/, go: /^(panic|os\.Exit|log\.(Fatal|Panic)\w*)\s*\(/,
  cpp: /^(std::)?(exit|abort|_exit|terminate)\s*\(/, python: /^(sys\.exit|os\._exit)\s*\(/, php: /^(exit|die)\b/, javascript: /^process\.exit\s*\(/, typescript: /^process\.exit\s*\(/, java: /^System\.exit\s*\(/, csharp: /^Environment\.(Exit|FailFast)\s*\(/, dart: /^exit\s*\(/, scala: /^sys\.(exit|error)\b/,
};
const balanced = (t) => { let d = 0; for (const c of t) { if ('([{'.includes(c)) d++; else if (')]}'.includes(c)) d--; } return d === 0; };

export function buildFlow(fnNode, langId, most = MAX_NODES) {
  const cfg = cfgOf(langId);
  const nodes = [], edges = [];
  const gotos = new Map();
  const loops = [], guards = []; // guards: enclosing try blocks that have a `finally`
  let truncated = false;

  const add = (kind, text, n) => {
    if (kind === 'ask') text = text.replace(/\?\?$/, '?'); // Ruby's nil? already asks
    const node = { id: `N${nodes.length}`, kind, text, line: n ? line(n) : null, end: n ? endLine(n) : null };
    nodes.push(node);
    return node;
  };
  const link = (from, to) => { for (const f of from) edges.push({ from: f.id, to: to.id, label: f.label ?? '' }); };
  const out = (n, label) => [{ id: n.id, label }];
  const kids = (n) => {
    if (!n) return [];
    if (n.type === 'else_clause' || n.type === 'finally_clause' || n.type === 'else' || n.type === 'ensure') { const b = field(n, 'body') ?? n.namedChildren.find((k) => BLOCK.test(k.type)); return b ? kids(b) : n.namedChildren.flatMap(kids); }
    if (!BLOCK.test(n.type)) return [n];
    if (langId === 'ruby' && n.type === 'body_statement' && n.namedChildren.some((k) => /^(rescue|ensure)$/.test(k.type))) return [{ type: 'begin', id: `${n.id}b`, text: n.text, namedChildren: n.namedChildren, startPosition: n.startPosition, endPosition: n.endPosition, startIndex: n.startIndex, childForFieldName: () => null, childrenForFieldName: () => [] }]; // def ... rescue ... end
    return n.namedChildren.filter((k) => k && !/comment/.test(k.type)).flatMap((k) => k.type === 'statement_list' ? kids(k) : [k]);
  };
  const header = (n) => oneLine(n.text.split('\n')[0].replace(/[{:]\s*$/, ''), 70);

  const seq = (stmts, into) => {
    let open = into, plain = null;
    for (let s of stmts) {
      const mark = /^labeled_statement$/.test(s.type) ? (field(s, 'label') ?? s.namedChildren[0])?.text : null;
      if (mark && gotos.has(mark)) { open = [...open, ...gotos.get(mark)]; gotos.delete(mark); plain = null; }
      if (!open.length) { if (/(?:^goto)|label/.test(s.type) || gotos.size) continue; return open; } // nothing after a return is reachable
      if (s.type === 'goto_statement') { const to = (field(s, 'label') ?? s.namedChildren[0])?.text; gotos.set(to, [...(gotos.get(to) ?? []), ...open.map((o) => ({ ...o, label: o.label || `go to ${to}` }))]); open = []; continue; }
      if (nodes.length >= most) { truncated ||= add('step', '… more steps', s); if (open.some((o) => o.id !== truncated.id)) { link(open.filter((o) => o.id !== truncated.id), truncated); open = out(truncated); } return open; }
      if (s.type === 'expression_statement' && /^(if|match|for|while|loop|return|break|continue|when|switch|try|throw)_expression$|^(break|next|yield|switch_statement|if_statement|try_statement)$/.test(s.namedChildren[0]?.type ?? '')) s = s.namedChildren[0];
      const t = s.type;
      let label = null;
      if (/^labeled_(statement|expression)$/.test(t)) { label = (field(s, 'label') ?? s.namedChildren[0])?.text; s = field(s, 'body') ?? s.namedChildren.at(-1); }
      const inner = controlInside(s);
      if (inner && !cfg.functions.has(t) && !cfg.classes.has(t)) {
        // x = match ... { }  and  return if ... : draw the choice, then what is done with its result.
        const after = step(inner, inner.type, open);
        if (after) {
          const cut = (inner.startIndex ?? 0) - (s.startIndex ?? 0), left = oneLine(s.text.slice(0, cut).replace(/\s+$/, ''), 40), ret = /^return\b/.test(left);
          const n = add(ret ? 'end' : 'step', `${left} that result`, s); n.end = n.line;
          if (after.length) { link(after, n); open = ret ? leave(n) : out(n); } else { nodes.pop(); open = []; }
          plain = null; continue;
        }
      }
      pending = label;
      if (langId === 'rust' && t === 'let_declaration' && field(s, 'alternative')) { // let Some(x) = y else { return };
        const q = add('ask', `${oneLine(field(s, 'value')?.text ?? '', 34)} fits ${oneLine(field(s, 'pattern')?.text ?? '', 24)}?`, s); q.end = q.line; link(open, q);
        open = [...out(q, 'yes'), ...seq(kids(field(s, 'alternative')), out(q, 'no'))]; plain = null; continue;
      }
      if (/^preproc_if(def)?$/.test(t)) { // code chosen when the program is built
        const name = field(s, 'name') ?? field(s, 'condition'), neg = /^\s*#\s*ifndef/.test(s.text), alt = field(s, 'alternative');
        const body = s.namedChildren.filter((k) => k.id !== name?.id && k.id !== alt?.id && !/comment/.test(k.type));
        const q = add('ask', `built ${neg ? 'without' : 'with'} ${oneLine(name?.text ?? '', 40)}?`, s); q.end = q.line; link(open, q);
        open = [...seq(body.flatMap(kids), out(q, 'yes')), ...(alt ? seq((alt.type === 'preproc_else' ? alt.namedChildren.filter((k) => !/comment/.test(k.type)).flatMap(kids) : [alt]), out(q, 'no')) : out(q, 'no'))]; plain = null; continue;
      }
      if (macroBlock(s, langId)) { // EACH(list, x) { ... }
        const head = oneLine(field(s, 'declarator').text, 60), body = kids(field(s, 'body'));
        if (/each|for|while|loop|iter/i.test(head.split('(')[0])) { const q = add('loop', head, s); link(open, q); const ctx = { q, breaks: [], isLoop: true }; loops.push(ctx); for (const o of seq(body, out(q, 'each time'))) edges.push({ from: o.id, to: q.id, label: o.label ?? '', back: true }); loops.pop(); open = [...out(q, 'done'), ...ctx.breaks]; }
        else { const n = add('step', head, s); n.end = n.line; link(open, n); open = seq(body, out(n)); }
        plain = null; continue;
      }
      const bail = /^(.*?\S)\s*(\?:|\?\?|\|\||\bor\b)\s*((?:return|continue|break|throw|raise|die|exit|next)\b[^\n]*)$/s.exec(s.text.replace(/;\s*$/, ''));
      if (bail && !/\n/.test(bail[3]) && !/^(if|while|for|when|unless|switch|case|try|return|throw)\b/.test(s.text) && !cfg.functions.has(t) && !cfg.classes.has(t) && !/[{]\s*$/.test(bail[1]) && balanced(bail[1])) {
        const q = add('ask', `${oneLine(bail[1].replace(/^(?:val|var|let|my|const)?\s*[\w$: ?<>]*\s=\s/, ''), 50)} gave something?`, s); link(open, q);
        const w = bail[3], no = out(q, 'no');
        if (/^(throw|raise|die|exit)/.test(w)) { const n = add('fail', oneLine(w, 60), s); link(no, n); leave(n); }
        else if (/^return/.test(w)) { const n = add('end', oneLine(w, 60), s); link(no, n); leave(n); }
        else { const l = [...loops].reverse().find((x) => x.isLoop); if (/^break/.test(w)) l?.breaks.push(...no); else if (l?.q) for (const o of no) edges.push({ from: o.id, to: l.q.id, label: 'no', back: true }); }
        open = out(q, 'yes'); plain = null; continue;
      }
      // Kotlin's synchronized(x) { ... return y }: a return in there leaves the whole function.
      if (langId === 'kotlin' && /^call/.test(t) && /\breturn\b(?!@)|\bthrow\b/.test(s.text)) {
        const lam = [...s.namedChildren].reverse().flatMap((x) => [x, ...x.namedChildren]).find((x) => x.type === 'lambda' || x.type === 'arrow_function' || cfg.lambdas.has(x.type));
        const b = lam && (field(lam, 'body') ?? lam);
        if (b && /(?:^(synchronized|run|let|also|apply|with|use|withLock|repeat|forEach)\b)|\.(let|run|also|apply|use|withLock)\s*\{/.test(s.text)) { const n = add('step', oneLine(s.text.split('{')[0], 60), s); n.end = n.line; link(open, n); open = seq(kids(b), out(n)); plain = null; continue; }
      }
      if (/^(kotlin|ruby)$/.test(langId)) { const r = runsBlock(s, open); if (r) { open = r; plain = null; continue; } }
      const special = step(s, s.type, open);
      if (special) { open = special; plain = null; continue; }
      if (cfg.functions.has(t) || cfg.classes.has(t)) continue;
      // Neighbouring simple statements share one box, three at most.
      const text = oneLine(s.text.replace(/;$/, ''), 64);
      if (plain && plain.count < 3) { plain.node.text += '\n' + text; plain.node.end = endLine(s); plain.count++; } else { const n = add('step', text, s); link(open, n); open = out(n); plain = { node: n, count: 1 }; }
    }
    return open;
  };

  /** buildString { ... }, items.each do |x| ... end: when the block holds choices or loops, draw them. */
  const runsBlock = (s, open) => {
    if (endLine(s) - line(s) < 2 || !/^(call|call_expression)$/.test(s.type) || !(/\b(if|while|for|when|unless|rescue|case|until|try|return|raise)\b/.test(s.text) || /^[^\n]*\.(each\w*|forEach\w*|times)\b[^\n]*(do\b|\{)/.test(s.text))) return null;
    let lam = field(s, 'block');
    if (!lam && langId === 'kotlin') lam = [...(field(s, 'arguments')?.namedChildren ?? [])].reverse().find((x) => x.type === 'lambda');
    if (!lam) return null;
    const b = field(lam, 'body') ?? lam.namedChildren.find((k) => BLOCK.test(k.type)) ?? lam, head = oneLine(s.text.slice(0, (lam.startIndex ?? 0) - (s.startIndex ?? 0)), 56) || oneLine(s.text.split('\n')[0], 56);
    const each = /(^|\.|\s)(each\w*|map\w*|flat_map|times|upto|downto|step|select|reject|filter\w*|forEach\w*|repeat|loop|find_each|sumOf|any|all|none|associate\w*|collect)\s*(\(.*\))?\s*$/.test(head);
    const q = add(each ? 'loop' : 'step', each ? head : `${head} runs this block`, s); q.end = q.line; link(open, q);
    if (!each) return seq(kids(b), out(q));
    const ctx = { q, breaks: [], isLoop: true }; loops.push(ctx);
    for (const o of seq(kids(b), out(q, 'each time'))) edges.push({ from: o.id, to: q.id, label: o.label ?? '', back: true });
    loops.pop();
    return [...(/(^|\s)loop\s*$/.test(head) ? [] : out(q, 'done')), ...ctx.breaks];
  };
  const tries = [];
  let pending = null;
  const VALUE = /^(if_expression|match_expression|when_expression|switch_expression|try_expression|if_statement|switch_statement|try_statement|case|if|unless|begin)$/;
  /** A choice or a try used as a value: let x = match y { ... } */
  const controlInside = (s) => {
    if (!/^(let_declaration|assignment|assignment_expression|expression_statement|lexical_declaration|local_variable_declaration|variable_declaration|return_statement|return_expression|val_definition|assignment_statement|short_var_declaration)$/.test(s.type)) return null;
    let v = field(s, 'value') ?? field(s, 'right');
    if (!v) { const d = s.namedChildren.find((k) => /declarator$|^assignment/.test(k.type)); v = d ? field(d, 'value') ?? field(d, 'right') : /^return|^expression_statement/.test(s.type) ? s.namedChildren[0] : null; }
    while (v && /^(try_expression|await_expression|parenthesized_expression|x_\w+)$/.test(v.type) && v.namedChildren.length === 1 && !VALUE.test(v.type === 'try_expression' && langId === 'rust' ? 'x' : v.type)) v = v.namedChildren[0];
    if (langId === 'rust' && v?.type === 'try_expression') { v = v.namedChildren[0]; if (!v || !VALUE.test(v.type)) return null; }
    return v && v !== s && VALUE.test(v.type) && line(v) !== endLine(v) ? v : null;
  };
  /** Leaving the function from inside try/finally runs the finally part first. */
  const leave = (n) => { if (guards.length) guards.at(-1).push({ id: n.id, label: 'on the way out' }); return []; };
  const loopFor = (s) => { const l = (field(s, 'label') ?? s.namedChildren.find((k) => /label/.test(k.type)))?.text; return (l && [...loops].reverse().find((x) => x.name === l)) || null; };

  const step = (s, t, open) => {
    const myLabel = pending; pending = null;
    if (/^(if_statement|if_expression|if|unless|elif_clause|elsif|if_modifier|unless_modifier)$/.test(t)) {
      const q = add('ask', (/^unless/.test(t) ? `not (${cond(field(s, 'condition'))})` : cond(field(s, 'condition'))) + '?', field(s, 'condition') ?? s);
      link(open, q);
      const yes = seq(kids(field(s, 'consequence') ?? field(s, 'body')), out(q, 'yes'));
      // Python lists elif/else as separate alternatives on the same node.
      const alts = s.childrenForFieldName ? s.childrenForFieldName('alternative') : [field(s, 'alternative')].filter(Boolean);
      let no = out(q, 'no'), ends = [];
      for (const a of alts.filter(Boolean)) {
        if (/^(elif_clause|elsif)$/.test(a.type)) {
          const q2 = add('ask', cond(field(a, 'condition')) + '?', field(a, 'condition'));
          link(no, q2);
          ends.push(...seq(kids(field(a, 'consequence')), out(q2, 'yes')));
          no = out(q2, 'no');
          if (a.type === 'elsif') { let z = field(a, 'alternative'); while (z?.type === 'elsif') { const q3 = add('ask', cond(field(z, 'condition')) + '?', field(z, 'condition')); link(no, q3); ends.push(...seq(kids(field(z, 'consequence')), out(q3, 'yes'))); no = out(q3, 'no'); z = field(z, 'alternative'); } if (z) no = seq(kids(z), no); }
        } else no = seq(kids(a), no);
      }
      return [...yes, ...ends, ...no];
    }
    if (/^(for_statement|for_in_statement|enhanced_for_statement|foreach_statement|for_range_loop|for_expression|while_statement|while_expression|loop_expression|while|until|for)$/.test(t)) {
      const q = add('loop', /while/.test(t) ? `while ${cond(field(s, 'condition'))}` : header(s), s);
      q.end = q.line;
      link(open, q);
      const ctx = { q, breaks: [], isLoop: true, name: myLabel ?? field(s, 'label')?.text ?? s.namedChildren.find((k) => k.type === 'label')?.text };
      loops.push(ctx);
      const back = seq(kids(field(s, 'body')), out(q, 'each time'));
      loops.pop();
      for (const b of back) edges.push({ from: b.id, to: q.id, label: b.label ?? '', back: true });
      const forever = t === 'loop_expression' || t === 'loop' || /^(true|1|True)$/.test(cond(field(s, 'condition'))) || (langId === 'go' && !s.namedChildren.some((k) => k.type !== 'block' && k.type !== 'comment'));
      const alt = /python/.test(langId) ? field(s, 'alternative') : null; // for ... else: runs when the loop was not broken off
      const done = forever ? [] : alt ? seq(kids(alt), out(q, 'done')) : out(q, 'done');
      return [...done, ...ctx.breaks];
    }
    if (t === 'do_statement') {
      const first = nodes.length;
      const ctx = { q: null, breaks: [], isLoop: true, name: myLabel };
      loops.push(ctx);
      const body = seq(kids(field(s, 'body')), open);
      loops.pop();
      const q = add('ask', cond(field(s, 'condition')) + '?', field(s, 'condition'));
      link([...body, ...(ctx.nexts ?? [])], q);
      if (nodes[first] && nodes[first] !== q) edges.push({ from: q.id, to: nodes[first].id, label: 'again', back: true });
      return [...out(q, 'done'), ...ctx.breaks];
    }
    if (/^(try_statement|try_with_resources_statement|begin)$/.test(t)) {
      const res = field(s, 'resources');
      const a = add('try', res ? `try ${oneLine(res.text, 60)}` : 'try', s);
      a.end = a.line;
      link(open, a);
      const fin0 = s.namedChildren.find((h) => /finally_clause|ensure/.test(h.type)), exits = [];
      if (fin0) guards.push(exits);
      const other = s.namedChildren.find((h) => /^(else_clause|else)$/.test(h.type)); // runs only when nothing failed
      const inside = langId === 'ruby' ? s.namedChildren.filter((h) => !/^(rescue|ensure|else|comment)$/.test(h.type)).flatMap(kids) : kids(field(s, 'body') ?? s.namedChildren.find((k) => BLOCK.test(k.type)));
      tries.push(a);
      const body = seq(inside, out(a));
      const ends = other ? seq(kids(other), body) : [...body];
      let fin = null;
      for (const h of s.namedChildren) {
        if (/^(catch_clause|except_clause|rescue)$/.test(h.type)) {
          const q = add('catch', header(h).replace(/^}\s*/, ''), h);
          q.end = q.line;
          edges.push({ from: a.id, to: q.id, label: 'if it fails', dashed: true });
          ends.push(...seq(kids(field(h, 'body') ?? h.namedChildren.find((k) => BLOCK.test(k.type))), out(q)));
        } else if (/finally_clause|ensure/.test(h.type)) fin = h;
      }
      if (fin0) guards.pop();
      tries.pop();
      if (!fin) return ends;
      const f = add('step', 'finally (always runs)', fin);
      f.end = f.line;
      link([...ends, ...exits], f);
      const after = seq(kids(fin), out(f));
      if (!exits.length) return ends.length ? after : [];
      if (after.length) { const g = add('end', 'leaves with the result from above', null); link(after.map((x) => ({ ...x, label: ends.length ? 'if it was leaving' : x.label })), g); leave(g); }
      return ends.length ? after.map((x) => ({ ...x, label: 'otherwise' })) : [];
    }
    if (/^(switch_statement|switch_expression|match_statement|match_expression|expression_switch_statement|type_switch_statement|select_statement|case|case_match|when_expression)$/.test(t)) {
      const subj = field(s, 'value') ?? field(s, 'condition') ?? field(s, 'subject') ?? (/^(expression_switch|type_switch|select)_/.test(t) || !s.namedChildren[0] || /case|when|body/.test(s.namedChildren[0].type) ? null : s.namedChildren[0]);
      const q = add('ask', t === 'select_statement' ? 'which is ready first?' : subj ? cond(subj) + ' is…' : 'which of these is true?', s);
      q.end = q.line;
      link(open, q);
      const ctx = { q: loops.at(-1)?.q, breaks: [], through: !SWITCH_BREAKS.test(langId) };
      loops.push(ctx);
      const body = field(s, 'body') ?? s;
      let fall = [], hasDefault = t === 'select_statement' || /^(gleam|elm|rescript|haskell|rust|swift|elixir|erlang|scala|ocaml|any:fs|any:ml)$/.test(langId); // these must cover every case
      const ends = [];
      for (const k of body.namedChildren) {
        if (!/case|default|switch_rule|switch_block_statement_group|switch_section|match_arm|^when$|^else$/.test(k.type)) continue;
        const head = k.head !== undefined ? oneLine(k.head, 28) : /^(case_statement|switch_case)$/.test(k.type) && field(k, 'value') ? oneLine(field(k, 'value').text, 28) : oneLine(k.text.replace(/^(\s*#\[[^\]]*\])+\s*/, '').split(k.type === 'match_arm' ? /=>/ : k.type === 'when' ? /\bthen\b|\n/ : /(?<!['"]):(?![:=])|(?<=\w['"]):|(?<=''):|->|=>|\n/)[0].replace(/^(case|when)\s+/, ''), 28);
        if (/^(default|_|anything else|else|otherwise|ELSE)$/.test(head) || /^else$|default/.test(k.type)) hasDefault = true;
        const pattern = [k.type === 'match_arm' ? null : field(k, 'value'), field(k, 'pattern')].filter(Boolean).map((x) => x.id);
        const stmts = k.namedChildren.filter((x) => !/switch_label|case_pattern|comment|_pattern$|attribute_item|^pattern$/.test(x.type) && !pattern.includes(x.id)).flatMap(kids);
        const o = seq(stmts, [...out(q, head), ...fall]);
        if ((/switch_rule|match_arm|case_clause|^when$|^else$|communication_case/.test(k.type) || (langId === 'go' && !/\bfallthrough\s*$/.test(k.text.trimEnd())))) { ends.push(...o); fall = []; } else fall = o;
      }
      loops.pop();
      return [...ends, ...fall, ...ctx.breaks, ...(hasDefault ? [] : out(q, 'none of these'))];
    }
    if (/^(return_statement|return_expression|return)$/.test(t)) { const n = add('end', oneLine(s.text.replace(/;$/, ''), 70), s); link(open, n); return leave(n); }
    if (STOPS[langId]?.test(s.text) && /^(call|call_expression|expression_statement|macro_invocation|exit_statement|identifier|x_\w+)$/.test(t) && balanced(s.text) && !/\n\s*\./.test(s.text)) { const n = add('fail', oneLine(s.text.replace(/;$/, ''), 70), s); link(open, n); return leave(n); }
    if (langId === 'ruby' && t === 'retry' && tries.length) { for (const o of open) edges.push({ from: o.id, to: tries.at(-1).id, label: o.label || 'try again', back: true }); return []; }
    if (/^(call|identifier)$/.test(t) && /^(ruby|elixir|julia|gdscript|r|any:cr|any:rb)$/.test(langId) && /^(raise|throw|error|stop|abort|exit|rethrow)\b/.test(s.text)) { const n = add('fail', oneLine(s.text, 70), s); link(open, n); return leave(n); }
    if (/^(throw_statement|raise_statement|throw_expression)$/.test(t)) { const n = add('fail', oneLine(s.text.replace(/;$/, ''), 70), s); link(open, n); return leave(n); }
    if (/^break(_statement|_expression)?$/.test(t) && loops.length) { (loopFor(s) ?? loops.findLast((l) => !l.through) ?? loops.at(-1)).breaks.push(...open); return []; }
    if (/^(continue_statement|continue_expression|continue|next)$/.test(t)) {
      const l = loopFor(s) ?? [...loops].reverse().find((x) => x.isLoop);
      if (l?.q) { for (const o of open) edges.push({ from: o.id, to: l.q.id, label: o.label ?? '', back: true }); return []; }
      if (l) { (l.nexts ??= []).push(...open); return []; }
    }
    if (/^(with_statement|using_statement|synchronized_statement)$/.test(t)) {
      const w = add('step', header(s), s);
      w.end = w.line;
      link(open, w);
      return seq(kids(field(s, 'body')), out(w));
    }
    if (BLOCK.test(t)) return seq(kids(s), open);
    return null;
  };

  const start = add('start', funcName(fnNode) ?? 'start', fnNode);
  start.end = start.line;
  const body = field(fnNode, 'body');
  if (!body) return null;
  if (langId === 'kotlin' && /^call/.test(body.type)) { const r = runsBlock(body, out(start)); if (r) { if (r.length) link(r, add('end', 'finished', null)); return { nodes, edges, truncated: !!truncated }; } }
  const open = BLOCK.test(body.type) ? seq(kids(body), out(start)) : (link(out(start), add('end', oneLine(body.text, 70), body)), []);
  if (open.length && nodes.length > 1) link(open, add('end', 'finished', null));
  return nodes.length > 1 ? { nodes, edges, truncated: !!truncated } : null;
}

/** Straight-line version for code with no function around it: selected lines, top-level scripts. */
export function buildFlowFromStatements(stmts, langId, title) {
  const fake = { type: 'x', childForFieldName: (f) => f === 'body' ? { type: 'block', namedChildren: stmts } : null, startPosition: stmts[0].startPosition, endPosition: stmts.at(-1).endPosition };
  const flow = buildFlow(fake, langId);
  if (flow) flow.nodes[0].text = title;
  return flow;
}

const esc = (s) => s.split('\n').map((l) => l.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/#(?!\w+;)/g, '&num;').replace(/[`\\]/g, (m) => `#${m.charCodeAt(0)};`)).join('<br/>');
const SHAPES = { start: ['([', '])'], end: ['([', '])'], fail: ['([', '])'], ask: ['{{', '}}'], loop: ['[[', ']]'], step: ['[', ']'], try: ['[', ']'], catch: ['[', ']'] };

export function flowToMermaid(flow, { labels = {}, sel = null, risky = new Set() } = {}) {
  const o = ['flowchart TD'];
  for (const n of flow.nodes) {
    const [a, b] = SHAPES[n.kind];
    o.push(`  ${n.id}${a}"${esc(labels[n.id] ?? n.text)}"${b}`);
  }
  for (const e of flow.edges) o.push(`  ${e.from} ${e.dashed ? '-.->' : '-->'}${e.label ? `|"${esc(e.label)}"|` : ''} ${e.to}`);
  const cls = (name, ids) => ids.length && o.push(`  class ${ids.join(',')} ${name}`);
  cls('ask', flow.nodes.filter((n) => n.kind === 'ask' || n.kind === 'loop').map((n) => n.id));
  cls('good', flow.nodes.filter((n) => n.kind === 'end' || n.kind === 'start').map((n) => n.id));
  cls('bad', flow.nodes.filter((n) => n.kind === 'fail' || n.kind === 'catch').map((n) => n.id));
  const within = (n, l) => n.line && l >= n.line && l <= n.end;
  cls('risk', flow.nodes.filter((n) => [...risky].some((l) => within(n, l))).map((n) => n.id));
  if (sel) cls('sel', flow.nodes.filter((n) => n.line && n.line <= sel[1] && n.end >= sel[0] && n.kind !== 'start').map((n) => n.id));
  return o.join('\n');
}

/** Who calls this, what it calls. */
export function fitToMermaid(me, callers, callees, tests) {
  const o = ['flowchart LR', `  ME["${esc(me)}"]`, '  class ME sel'];
  callers.slice(0, 6).forEach((c, i) => o.push(`  A${i}["${esc(c.name)}<br/>${esc(c.file)}"] --> ME`));
  if (callers.length > 6) o.push(`  AX["${callers.length - 6} more"] --> ME`);
  callees.slice(0, 8).forEach((c, i) => o.push(`  ME --> B${i}["${esc(c.name)}<br/>${esc(c.file)}"]`));
  if (callees.length > 8) o.push(`  ME --> BX["${callees.length - 8} more"]`);
  tests.slice(0, 3).forEach((t, i) => { o.push(`  T${i}(["test: ${esc(oneLine(t.name, 44))}"]) -.-> ME`); o.push(`  class T${i} good`); });
  return o.join('\n');
}
