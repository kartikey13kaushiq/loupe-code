// Draws a function as a flowchart. Shapes and arrows come from the syntax tree, so the picture cannot invent steps.
import { LANGS } from './langs.mjs';
import { field, line, endLine, oneLine } from './parser.mjs';
import { funcName } from './extract.mjs';

const MAX_NODES = 34;
const BLOCK = /^(block|statement_block|compound_statement|body_statement|switch_block|then|do|do_block|statement_list|constructor_body)$/;
const cond = (n) => oneLine((n?.text ?? '').replace(/^\(([^]*)\)$/, '$1'), 60);

export function buildFlow(fnNode, langId) {
  const cfg = LANGS[langId];
  const nodes = [], edges = [];
  const loops = [];
  let truncated = false;

  const add = (kind, text, n) => {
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
    return n.namedChildren.filter((k) => k && !/comment/.test(k.type)).flatMap((k) => k.type === 'statement_list' ? kids(k) : [k]);
  };
  const header = (n) => oneLine(n.text.split('\n')[0].replace(/[{:]\s*$/, ''), 70);

  const seq = (stmts, into) => {
    let open = into, plain = null;
    for (let s of stmts) {
      if (!open.length) return open; // nothing after a return is reachable
      if (nodes.length >= MAX_NODES) { if (!truncated) { truncated = true; const m = add('step', '… more steps', s); link(open, m); open = out(m); } return open; }
      if (s.type === 'expression_statement' && /^(if|match|for|while|loop|return)_expression$/.test(s.namedChildren[0]?.type ?? '')) s = s.namedChildren[0];
      const t = s.type;
      const special = step(s, t, open);
      if (special) { open = special; plain = null; continue; }
      if (cfg.functions.has(t) || cfg.classes.has(t)) continue;
      // Neighbouring simple statements share one box, three at most.
      const text = oneLine(s.text.replace(/;$/, ''), 64);
      if (plain && plain.count < 3) { plain.node.text += '\n' + text; plain.node.end = endLine(s); plain.count++; } else { const n = add('step', text, s); link(open, n); open = out(n); plain = { node: n, count: 1 }; }
    }
    return open;
  };

  const step = (s, t, open) => {
    if (/^(if_statement|if_expression|if|unless|elif_clause|elsif)$/.test(t)) {
      const q = add('ask', cond(field(s, 'condition')) + '?', field(s, 'condition') ?? s);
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
        } else no = seq(kids(a), no);
      }
      return [...yes, ...ends, ...no];
    }
    if (/^(for_statement|for_in_statement|enhanced_for_statement|foreach_statement|for_range_loop|for_expression|while_statement|while_expression|loop_expression|while|until|for)$/.test(t)) {
      const q = add('loop', /while/.test(t) ? `while ${cond(field(s, 'condition'))}` : header(s), s);
      q.end = q.line;
      link(open, q);
      const ctx = { q, breaks: [] };
      loops.push(ctx);
      const back = seq(kids(field(s, 'body')), out(q, 'each time'));
      loops.pop();
      for (const b of back) edges.push({ from: b.id, to: q.id, label: b.label ?? '', back: true });
      return [...out(q, 'done'), ...ctx.breaks];
    }
    if (t === 'do_statement') {
      const first = nodes.length;
      const ctx = { q: null, breaks: [] };
      loops.push(ctx);
      const body = seq(kids(field(s, 'body')), open);
      loops.pop();
      const q = add('ask', cond(field(s, 'condition')) + '?', field(s, 'condition'));
      link(body, q);
      if (nodes[first] && nodes[first] !== q) edges.push({ from: q.id, to: nodes[first].id, label: 'again', back: true });
      return [...out(q, 'done'), ...ctx.breaks];
    }
    if (/^(try_statement|try_with_resources_statement|begin)$/.test(t)) {
      const res = field(s, 'resources');
      const a = add('try', res ? `try ${oneLine(res.text, 60)}` : 'try', s);
      a.end = a.line;
      link(open, a);
      const body = seq(kids(field(s, 'body')), out(a));
      const ends = [...body];
      let fin = null;
      for (const h of s.namedChildren) {
        if (/^(catch_clause|except_clause|rescue)$/.test(h.type)) {
          const q = add('catch', header(h).replace(/^}\s*/, ''), h);
          q.end = q.line;
          edges.push({ from: a.id, to: q.id, label: 'if it fails', dashed: true });
          ends.push(...seq(kids(field(h, 'body') ?? h.namedChildren.find((k) => BLOCK.test(k.type))), out(q)));
        } else if (/finally_clause|ensure/.test(h.type)) fin = h;
      }
      if (!fin) return ends;
      const f = add('step', 'finally (always runs)', fin);
      f.end = f.line;
      link(ends.length ? ends : out(a), f);
      const after = seq(kids(fin), out(f));
      return ends.length ? after : [];
    }
    if (/^(switch_statement|switch_expression|match_statement|match_expression|expression_switch_statement)$/.test(t)) {
      const q = add('ask', cond(field(s, 'value') ?? field(s, 'condition') ?? field(s, 'subject') ?? s.namedChildren[0]) + ' is…', s);
      q.end = q.line;
      link(open, q);
      const ctx = { q: loops.at(-1)?.q, breaks: [] };
      loops.push(ctx);
      const body = field(s, 'body') ?? s;
      let fall = [], hasDefault = false;
      const ends = [];
      for (const k of body.namedChildren) {
        if (!/case|default|switch_rule|switch_block_statement_group|switch_section|match_arm/.test(k.type)) continue;
        const head = oneLine(k.text.split(/:(?!:)|->|=>|\n/)[0].replace(/^case\s+/, ''), 28);
        if (/^(default|_)$/.test(head)) hasDefault = true;
        const pattern = [field(k, 'value'), field(k, 'pattern')].filter(Boolean).map((x) => x.id);
        const stmts = k.namedChildren.filter((x) => !/switch_label|case_pattern|comment|_pattern$/.test(x.type) && !pattern.includes(x.id)).flatMap(kids);
        const o = seq(stmts, [...out(q, head), ...fall]);
        if (/switch_rule|match_arm|case_clause/.test(k.type)) { ends.push(...o); fall = []; } else fall = o;
      }
      loops.pop();
      return [...ends, ...fall, ...ctx.breaks, ...(hasDefault ? [] : out(q, 'none of these'))];
    }
    if (/^(return_statement|return_expression|return)$/.test(t)) { link(open, add('end', oneLine(s.text.replace(/;$/, ''), 70), s)); return []; }
    if (/^(throw_statement|raise_statement)$/.test(t)) { link(open, add('fail', oneLine(s.text.replace(/;$/, ''), 70), s)); return []; }
    if (/^break_statement/.test(t) && loops.length) { loops.at(-1).breaks.push(...open); return []; }
    if (/^continue_statement/.test(t) && loops.at(-1)?.q) { for (const o of open) edges.push({ from: o.id, to: loops.at(-1).q.id, label: o.label ?? '', back: true }); return []; }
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
  const open = BLOCK.test(body.type) ? seq(kids(body), out(start)) : (link(out(start), add('end', oneLine(body.text, 70), body)), []);
  if (open.length && nodes.length > 1) link(open, add('end', 'finished', null));
  return nodes.length > 1 ? { nodes, edges, truncated } : null;
}

/** Straight-line version for code with no function around it: selected lines, top-level scripts. */
export function buildFlowFromStatements(stmts, langId, title) {
  const fake = { type: 'x', childForFieldName: (f) => f === 'body' ? { type: 'block', namedChildren: stmts } : null, startPosition: stmts[0].startPosition, endPosition: stmts.at(-1).endPosition };
  const flow = buildFlow(fake, langId);
  if (flow) flow.nodes[0].text = title;
  return flow;
}

const esc = (s) => s.split('\n').map((l) => l.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/#(?!\w+;)/g, '&num;').replace(/[`\\]/g, (m) => `&#${m.charCodeAt(0)};`)).join('<br/>');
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
