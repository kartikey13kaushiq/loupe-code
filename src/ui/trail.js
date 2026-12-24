// Where you have been: back and forward, one dot per stop, and a map that shows how each stop led to the next.
import { esc } from './md.js';

const MAX = 80;
const icon = { back: 'M10 3L5 8l5 5', fwd: 'M6 3l5 5-5 5' };
const svg = (d) => `<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><path d="${d}" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
/** How a step is told: "OwnerController.show, which calls it" reads backwards, so every kind gets its own words. */
const HOW = { 'called by': ['who calls it', 'up'], calls: ['what it calls', 'down'], inside: ['what is inside', 'down'], mentioned: ['named in the text', 'over'], alike: ['same label', 'over'], explored: ['next to it', 'over'] };
export const howWords = (h) => HOW[h]?.[0] ?? null;

/** Pure bookkeeping, so it can be tested without a page. */
export function createStops(saved) {
  let nodes = [], ways = [], path = [], pos = -1, next = 1;
  const load = (d) => { if (d?.nodes?.length && d.path?.length) ({ nodes, ways, path, pos, next } = structuredClone(d)); };
  load(saved);
  const cur = () => nodes.find((n) => n.id === path[pos]) ?? null;
  function trim() {
    while (nodes.length > MAX) { const old = nodes.find((n) => n.id !== path[pos]); nodes = nodes.filter((n) => n !== old); ways = ways.filter((w) => w.from !== old.id && w.to !== old.id); const here = path[pos]; path = path.filter((id) => id !== old.id); pos = path.lastIndexOf(here); }
    if (path.length > 200) { const cut = path.length - 200; path = path.slice(cut); pos = Math.max(0, pos - cut); }
  }
  return {
    get nodes() { return nodes; }, get ways() { return ways; }, get path() { return path; }, get pos() { return pos; }, get current() { return cur(); },
    /** stop: { key, name, file?, start?, end?, path?, kind }. how: 'called by', 'calls', ... or nothing when it was opened by hand. */
    visit(stop, how) {
      const from = cur();
      if (from?.key === stop.key) { Object.assign(from, stop); return from; }
      let n = nodes.find((x) => x.key === stop.key);
      if (n) Object.assign(n, stop); else { n = { ...stop, id: next++ }; nodes.push(n); }
      if (from && how && !ways.some((w) => w.from === from.id && w.to === n.id)) ways.push({ from: from.id, to: n.id, how });
      path = path.slice(0, pos + 1); path.push(n.id); pos = path.length - 1;
      trim();
      return n;
    },
    move(d) { const to = pos + d; if (to < 0 || to >= path.length) return null; pos = to; return cur(); },
    at(i) { return i >= 0 && i < path.length ? (pos = i, cur()) : null; },
    /** Jump on the map: it counts as a new step, so Back returns to where you were. */
    jump(id) { const n = nodes.find((x) => x.id === id); if (!n || n === cur()) return n ?? null; path = path.slice(0, pos + 1); path.push(id); pos = path.length - 1; return n; },
    clear() { const n = cur(); nodes = n ? [n] : []; ways = []; path = n ? [n.id] : []; pos = path.length - 1; },
    load, reset() { nodes = []; ways = []; path = []; pos = -1; }, save: () => ({ nodes, ways, path, pos, next }),
    /** Rows for the map: every stop under the one it was first reached from; other ways in are kept as extra lines. */
    rows() {
      const parent = new Map(), extra = [];
      const reaches = (a, b) => { for (let x = b; x !== undefined; x = parent.get(x)?.from) if (x === a) return true; return false; };
      for (const w of ways) if (!parent.has(w.to) && !reaches(w.to, w.from)) parent.set(w.to, w); else extra.push(w);
      const out = [], put = (n, depth) => { out.push({ n, depth, way: parent.get(n.id) ?? null }); for (const k of nodes) if (parent.get(k.id)?.from === n.id) put(k, depth + 1); };
      for (const n of nodes) if (!parent.has(n.id)) put(n, 0);
      return { rows: out, extra };
    },
  };
}

/** host: { go(stop), save(data) } */
export function createTrail(el, host, saved) {
  const stops = createStops(saved);
  let open = false;
  const label = (n) => n.kind === 'code' ? n.name : n.kind === 'overview' ? 'Whole project' : `${n.name}${n.dir ? '/' : ''}`;
  const where = (n) => n.kind === 'code' ? `${n.file}:${n.start}` : n.kind === 'overview' ? '' : n.path || 'the whole folder';
  const came = (i) => { const n = stops.path[i], p = stops.path[i - 1], a = stops.nodes.find((x) => x.id === p), w = stops.ways.find((x) => x.from === p && x.to === n); return !a ? 'Started here' : w ? `From ${label(a)}: ${howWords(w.how) ?? w.how}` : 'Opened by hand'; };

  function draw() {
    const { path, pos } = stops;
    el.hidden = path.length < 2 && stops.nodes.length < 2;
    if (el.hidden) { open = false; return; }
    const from = Math.max(0, Math.min(pos - 5, path.length - 11)), l = path.slice(from, from + 11);
    el.innerHTML = `<div class="trail-bar"><button data-go="-1" ${pos < 1 ? 'disabled' : ''} aria-label="Back" title="Back">${svg(icon.back)}</button><button data-go="1" ${pos >= path.length - 1 ? 'disabled' : ''} aria-label="Forward" title="Forward">${svg(icon.fwd)}</button>
      <ol>${from ? `<li class="cut">${from}</li>` : ''}${l.map((id, k) => { const i = from + k, n = stops.nodes.find((x) => x.id === id), w = stops.ways.find((x) => x.from === path[i - 1] && x.to === id); return `<li class="${w ? HOW[w.how]?.[1] ?? 'over' : i ? 'apart' : ''}"><button data-stop="${i}" class="stop ${n.kind}"${i === pos ? ' aria-current="step"' : ''} aria-label="${esc(`${label(n)}. ${came(i)}`)}"></button></li>`; }).join('')}${from + 11 < path.length ? `<li class="cut">${path.length - from - 11}</li>` : ''}</ol>
      <span class="trail-name">${esc(label(stops.current))}</span><button class="link" data-map aria-expanded="${open}">${open ? 'Close the map' : 'Map of my path'}</button></div>
      <div class="trail-tip" role="tooltip" hidden></div>${open ? `<div class="trail-map"></div>` : ''}`;
    if (open) map(el.querySelector('.trail-map'));
  }
  function map(box) {
    const { rows, extra } = stops.rows(), W = Math.max(300, Math.min(760, box.clientWidth - 24)), deep = Math.max(...rows.map((r) => r.depth)), step = deep ? Math.min(34, (W - 230) / deep) : 0, R = 46, H = rows.length * R + 6;
    const y = (i) => i * R + 24, x = (d) => 16 + d * step, at = new Map(rows.map((r, i) => [r.n.id, i]));
    const cut = (t, n) => t.length > n ? `${t.slice(0, Math.max(3, n - 1))}\u2026` : t;
    const lines = rows.map((r, i) => { if (!r.way) return ''; const p = at.get(r.way.from), px = x(rows[p].depth), cx = x(r.depth); return `<path class="way ${HOW[r.way.how]?.[1] ?? 'over'}" d="M${px} ${y(p) + 9}V${y(i) - 10}Q${px} ${y(i)} ${px + 10} ${y(i)}H${cx - 9}"/>`; }).join('');
    const extras = extra.map((w, k) => { const a = y(at.get(w.from)), b = y(at.get(w.to)), out = W - 6 - (k % 4) * 7; return `<path class="way extra" d="M${out - 22} ${a}Q${out} ${a} ${out} ${a + Math.sign(b - a) * 12}V${b - Math.sign(b - a) * 12}Q${out} ${b} ${out - 22} ${b}"><title>${esc(`${label(stops.nodes.find((n) => n.id === w.from))}, ${howWords(w.how) ?? w.how}: ${label(stops.nodes.find((n) => n.id === w.to))}`)}</title></path>`; }).join('');
    box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="group" aria-label="Every stop and how you got there">${lines}${extras}${rows.map((r, i) => { const X = x(r.depth) + 17, room = Math.floor((W - X - 34) / 7.3), how = r.way ? howWords(r.way.how) ?? r.way.how : 'opened by hand'; return `<g class="step${r.n === stops.current ? ' here' : ''}" data-id="${r.n.id}" tabindex="0" role="button" aria-label="${esc(`${label(r.n)}, ${how}`)}"><title>${esc(`${label(r.n)}\n${where(r.n)}`)}</title><rect x="${x(r.depth) - 12}" y="${y(i) - 20}" width="${W - x(r.depth) - 18}" height="40" rx="4"/><circle cx="${x(r.depth)}" cy="${y(i)}" r="7"/><text x="${X}" y="${y(i) - 1}">${esc(cut(label(r.n), room))}</text><text class="sub" x="${X}" y="${y(i) + 14}">${esc(cut([how, where(r.n).split('/').pop()].filter(Boolean).join(', '), Math.floor(room * 1.15)))}</text></g>`; }).join('')}</svg><p><button class="link" data-clear>Start a new path</button></p>`;
    box.querySelector('.here')?.scrollIntoView({ block: 'nearest' });
  }
  const tip = (i, b) => { const t = el.querySelector('.trail-tip'), n = stops.nodes.find((x) => x.id === stops.path[i]); if (!t || !n) return; t.innerHTML = `<b>${esc(label(n))}</b><span>${esc(where(n))}</span><span>${esc(came(i))}</span>`; t.hidden = false; const r = b.getBoundingClientRect(), o = el.getBoundingClientRect(); t.style.left = `${Math.max(8, Math.min(r.left - o.left - 20, o.width - t.offsetWidth - 8))}px`; };
  const hide = () => { const t = el.querySelector('.trail-tip'); if (t) t.hidden = true; };
  const arrive = (n) => { hide(); draw(); host.save?.(stops.save()); if (n) host.go(n); };
  for (const ev of ['mouseover', 'focusin']) el.addEventListener(ev, (e) => { const b = e.target.closest?.('[data-stop]'); if (b) tip(+b.dataset.stop, b); else hide(); });
  el.addEventListener('mouseleave', hide); el.addEventListener('focusout', hide);
  const act = (e) => {
    const g = e.target.closest('[data-id]'); if (g) return arrive(stops.jump(+g.dataset.id));
    const b = e.target.closest('button'); if (!b || b.disabled) return;
    if (b.dataset.go) arrive(stops.move(+b.dataset.go)); else if (b.dataset.stop) { if (+b.dataset.stop !== stops.pos) arrive(stops.at(+b.dataset.stop)); } else if (b.dataset.clear !== undefined) { stops.clear(); open = false; arrive(null); } else if (b.dataset.map !== undefined) { open = !open; draw(); }
  };
  el.addEventListener('click', act);
  el.addEventListener('keydown', (e) => { if (e.target.dataset?.id && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); act(e); } if (e.key === 'Escape' && open) { open = false; draw(); e.stopPropagation(); } });
  draw();
  return { visit(s, how) { stops.visit(s, how); draw(); host.save?.(stops.save()); }, back: () => arrive(stops.move(-1)), forward: () => arrive(stops.move(1)), shut() { if (open) { open = false; draw(); } }, load(d) { if (!stops.nodes.length) { stops.load(d); draw(); } }, redraw: draw, stops };
}

/** The stop for some facts, or for a folder page. */
export const stopOf = (f, root) => { const s = f.symbol, name = s ? s.container && s.container !== s.name ? `${s.container}.${s.name}` : s.name : f.file.split('/').pop(), whole = !s || f.scope === 'whole'; return { kind: 'code', key: `${root ?? ''}|${f.file}|${s ? name : ''}`, name, file: f.file, start: whole && s ? s.start : f.start, end: whole && s ? s.end : f.end, whole, root }; };
export const placeOf = (v, root) => ({ kind: 'place', key: `${root ?? ''}|${v.path}/`, name: v.name, path: v.path, dir: !!v.dir, root });
export const homeOf = (root) => ({ kind: 'overview', key: `${root ?? ''}|*`, name: 'Whole project', root });
