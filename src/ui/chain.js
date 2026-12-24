// Who calls this, who calls those, and so on up to where the work begins. Every row can be opened one level further.
import { esc } from './md.js';

const ico = (d) => `<svg viewBox="0 0 16 16" width="11" height="11" aria-hidden="true"><path d="${d}" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const ROWS = 160;

/** host: { callers(file, line) -> { list, caller, tests }, inspect(file, line, how), goto(file, line), why(caller) } */
export function drawChain(box, facts, host) {
  const sym = facts.symbol, root = { id: sym.id, name: sym.container && sym.container !== sym.name ? `${sym.container}.${sym.name}` : sym.name, file: facts.file, start: sym.start, depth: 0, up: 1 };
  let busy = false, alive = true, tests = false;
  const above = (n) => { const s = new Set(); for (let x = n; x; x = x.parent) s.add(x.id); return s; };

  async function open(n) {
    if (n.kids) { n.shut = !n.shut; return; }
    const r = await host.callers(n.file, n.start), seen = above(n);
    n.kids = (r?.list ?? []).map((c) => ({ ...c, parent: n, depth: n.depth + 1, loop: !!c.id && seen.has(c.id) }));
    n.top = r?.caller ?? null; n.maybe = r?.maybe ?? 0;
  }
  const flat = (n, out = []) => { if (n.kids && !n.shut) for (const k of n.kids) if (!k.isTest || tests || n.kids.every((x) => x.isTest)) { out.push(k); flat(k, out); } return out; };

  function row(c, i) {
    const more = c.id && !c.loop && !c.isTest && c.up > 0, at = c.at[0];
    const end = c.loop ? '<span class="tag">already in this chain, it goes round</span>' : c.isTest ? '<span class="tag">test</span>' : !c.id ? '<span class="tag">runs when the file is loaded</span>' : more ? '' : c.caller ? `<button class="tag top" data-why="${i}">${esc(c.caller.sure ? c.caller.by : `probably ${c.caller.by}`)} ${/s$/.test(c.caller.by) && /projects|templates/.test(c.caller.by) ? 'call' : 'calls'} it</button>` : '<span class="tag">nothing found above it</span>';
    return `<li class="hop${c.isTest ? ' test' : ''}" style="--d:${c.depth - 1}"><div>${more ? `<button class="fold-up" data-up="${i}" aria-expanded="${!!c.kids && !c.shut}" aria-label="Who calls ${esc(c.name)}" title="Who calls ${esc(c.name)}">${ico(c.kids && !c.shut ? 'M4 6l4 4 4-4' : 'M6 4l4 4-4 4')}</button>` : '<i class="stub"></i>'}<button class="link" data-in="${i}" title="Move Loupe to ${esc(c.name)}">${esc(c.name)}</button> ${more && !c.kids ? `<span class="where">${c.up} above</span>` : ''}${end}${c.sure ? '' : ' <span class="where">likely</span>'}</div>
      <p><button class="spot" data-at="${i}" title="Show this line">${esc(c.file.split('/').pop())}:${at.line}</button> <code>${esc(at.code)}</code>${c.at.length > 1 ? ` <span class="where">and ${c.at.length - 1} more ${c.at.length > 2 ? 'lines' : 'line'}: ${c.at.slice(1, 5).map((x, k) => `<button class="spot" data-at="${i}" data-k="${k + 1}">${x.line}</button>`).join(', ')}</span>` : ''}</p></li>`;
  }
  let rows = [];
  function draw() {
    if (!alive) return;
    rows = flat(root);
    const mine = root.kids ?? [], real = mine.filter((c) => !c.isTest).length, t = mine.length - real, canUp = rows.some((c) => c.id && !c.loop && !c.isTest && c.up && !c.kids);
    box.innerHTML = !root.kids ? '<p class="wait"><span class="dot"></span>Looking for callers</p>' : !mine.length ? '' : `<div class="chain-top"><b>${real ? `${real} ${real === 1 ? 'function calls' : 'functions call'} it` : 'Only tests call it'}</b>${canUp ? `<button class="link" data-all>${busy ? 'Expanding' : 'Expand to entry points'}</button>` : ''}${rows.some((c) => c.kids) ? '<button class="link" data-shut>Fold</button>' : ''}${t && real ? `<button class="link" data-tests>${tests ? 'Hide' : 'Show'} ${t} ${t === 1 ? 'test' : 'tests'}</button>` : ''}</div><ol class="chain">${rows.slice(0, ROWS).map(row).join('')}</ol>${rows.length > ROWS ? `<p class="quiet">${rows.length - ROWS} more rows. Fold a part to see them.</p>` : ''}`;
  }
  async function all() {
    if (busy) return; busy = true; draw();
    // Level by level, so the short ways to the top are complete first.
    for (let d = 0, n = 0; d < 7 && n < 60 && alive; d++) for (const c of flat(root).filter((x) => x.id && !x.loop && !x.isTest && x.up && !x.kids)) { if (++n > 60 || !alive) break; await open(c).catch(() => { c.up = 0; }); }
    busy = false; draw();
  }
  box.onclick = async (e) => {
    const b = e.target.closest('button'); if (!b) return; e.stopPropagation();
    const c = rows[+(b.dataset.up ?? b.dataset.in ?? b.dataset.at ?? b.dataset.why)];
    if (b.dataset.all !== undefined) return all();
    if (b.dataset.tests !== undefined) tests = !tests;
    else if (b.dataset.shut !== undefined) for (const k of root.kids) k.shut = !!k.kids;
    else if (b.dataset.up) { await open(c).catch(() => { c.up = 0; }); draw(); box.querySelector(`[data-up="${b.dataset.up}"]`)?.focus({ preventScroll: true }); return; } else if (b.dataset.in) return host.inspect(c.file, c.at[0].line, 'called by'); else if (b.dataset.at) return host.goto(c.file, c.at[+(b.dataset.k ?? 0)].line); else if (b.dataset.why) return host.why(c.caller, b);
    draw();
  };
  draw();
  open(root).then(draw, () => { box.replaceChildren(); });
  return () => { alive = false; };
}
