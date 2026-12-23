// Where a piece of code is entered and every place it can be left, taken from the same chart that is drawn.
import { oneLine } from './parser.mjs';

const tidy = (t) => oneLine(t.replace(/\?$/, ''), 60);

export function ways(flow, { start, end, whole, head, last }) {
  if (!flow) return null;
  const by = new Map(flow.nodes.map((n) => [n.id, n])), into = new Map();
  for (const x of flow.edges) if (!x.back) (into.get(x.to) ?? into.set(x.to, []).get(x.to)).push(x);
  /** The question that decided it, looking back over plain steps. */
  const why = (n) => {
    for (let id = n.id, i = 0; i < 6; i++) {
      const l = into.get(id) ?? [];
      if (l.length !== 1) return null;
      const from = by.get(l[0].from), label = l[0].label;
      if (from.kind === 'ask') return label === 'yes' ? `when ${tidy(from.text)}` : label === 'no' ? `when not: ${tidy(from.text)}` : label ? `when ${tidy(from.text)} ${tidy(label)}` : null;
      if (from.kind === 'catch') return `after ${tidy(from.text)}`;
      if (from.kind === 'loop') return label === 'done' ? 'after the loop' : `inside ${tidy(from.text)}`;
      id = from.id;
    }
    return null;
  };
  const inside = (n) => n.line !== null && n.line >= start && n.line <= end, exits = [], seen = new Set();
  const put = (line, kind, text, when, to) => { const k = `${line} ${kind} ${to ?? ''}`; if (line && !seen.has(k)) { seen.add(k); exits.push({ line, kind, text, when, ...(to ? { to } : {}) }); } };
  for (const n of flow.nodes) if (inside(n) && (n.kind === 'end' || n.kind === 'fail')) put(n.line, n.kind === 'fail' ? 'error' : 'return', n.text, why(n));
  for (const x of flow.edges) {
    const a = by.get(x.from), b = by.get(x.to);
    if (b.kind === 'end' && b.line === null && (whole || inside(a))) put(whole ? last : Math.min(end, a.end ?? end), 'end', 'reaches the end', null);
    else if (!whole && !x.back && inside(a) && b.line !== null && !inside(b) && b.line > end) put(end, 'on', `goes on to line ${b.line}`, null, b.line);
  }
  return { entry: { line: whole ? head : start }, exits: exits.sort((a, b) => a.line - b.line).slice(0, 40), cut: !!flow.truncated };
}
