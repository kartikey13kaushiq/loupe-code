// Who uses this code and what it relies on, as threads through a lens. Click a name to move there.
import { esc } from './md.js';

const short = (t, n) => t.length > n ? `${t.slice(0, n - 1)}\u2026` : t;
const uniq = (l) => { const m = new Map(); for (const c of l) { const k = `${c.name} ${c.file}`; if (m.has(k)) m.get(k).times++; else m.set(k, { ...c, times: 1 }); } return [...m.values()]; };

/** The drawing is as wide as the panel, so the names stay readable in a narrow one. */
const room = (box) => { const W = Math.round(Math.max(380, Math.min(640, box.clientWidth || 640))), X = Math.min(196, Math.round(W / 2 - 78)); return { W, X, long: Math.floor((X - 10) / 7.4), small: Math.floor((X - 10) / 6.1) }; };

/** host: { look(file, line) -> facts about that function, goto(file, line) } */
export function drawMap(box, facts, host) {
  const been = [facts];
  const draw = (f, way = 0) => {
    const L = uniq(f.calledBy), R = uniq(f.calls), side = Math.max(1, Math.min(7, Math.max(L.length, R.length))), { W, X, long, small } = room(box), H = Math.max(150, side * 40 + 44), mid = H / 2, cx = W / 2;
    const col = (list, total, left) => {
      const l = list.slice(0, list.length > 7 ? 6 : 7), more = Math.max(0, total - l.reduce((a, c) => a + (left ? c.times : 1), 0)), rows = l.length + (more && list.length > 7 ? 1 : 0), gap = Math.min(44, (H - 30) / Math.max(1, rows)), y0 = mid - (rows - 1) * gap / 2;
      return { l, more: rows > l.length ? more : 0, y: (i) => y0 + i * gap };
    };
    const a = col(L, f.calledByTotal ?? L.length, true), b = col(R, R.length, false), name = (f.symbol?.name ?? f.file.split('/').pop());
    const thread = (y, left, c, i) => { const x1 = left ? X : cx + 47, x2 = left ? cx - 47 : W - X, y1 = left ? y : mid, y2 = left ? mid : y, m = (x1 + x2) / 2; return `<path class="thread${c && c.sure === false ? ' maybe' : ''}" pathLength="1" style="--i:${i};stroke-width:${1.6 + Math.min(4, (c?.times ?? 1) - 1) * .8}" d="M${x1} ${y1}C${m} ${y1} ${m} ${y2} ${x2} ${y2}"/>`; };
    const node = (c, y, left, i) => `<g class="end" tabindex="0" role="button" data-i="${left ? 'L' : 'R'}${i}" aria-label="${esc(`${c.name}, ${c.file} line ${c.line}`)}"><title>${esc(`${c.name}\n${c.file}:${c.line}${c.checked ? '\nchecked by your editor' : c.sure === false ? '\nlikely' : ''}`)}</title><rect x="${left ? 0 : W - X}" y="${y - 18}" width="${X}" height="36" rx="3"/><text x="${left ? X - 10 : W - X + 10}" y="${y - 2}" text-anchor="${left ? 'end' : 'start'}">${esc(short(c.name, long))}</text><text class="sub" x="${left ? X - 10 : W - X + 10}" y="${y + 13}" text-anchor="${left ? 'end' : 'start'}">${esc(short(`${c.file.split('/').pop()}:${c.line}${c.times > 1 ? `, ${c.times} times` : ''}`, 30))}</text></g>`;
    const rest = (n, y, left) => `<text class="sub" x="${left ? X - 10 : W - X + 10}" y="${y + 4}" text-anchor="${left ? 'end' : 'start'}">and ${n} more</text>`;
    const words = name.split(/(?<=[a-z0-9])(?=[A-Z])|(?<=[._])/), rows = words.reduce((o, w) => { if (o.length && (o.at(-1) + w).length <= 12) o[o.length - 1] += w; else o.push(w); return o; }, []).slice(0, 3);
    box.innerHTML = `${been.length > 1 ? `<div class="map-trail">${been.slice(-4).map((x, i, l) => `<button class="link" data-b="${been.length - l.length + i}"${i === l.length - 1 ? ' disabled' : ''}>${esc(x.symbol?.name ?? x.file)}</button>`).join(' <span>to</span> ')}</div>` : ''}
      <svg class="threads" style="--way:${way}" viewBox="0 0 ${W} ${H}" role="group" aria-label="What uses ${esc(name)} and what it relies on">
      <text class="head" x="${X - 10}" y="12" text-anchor="end">${f.calledByTotal ? `Used in ${f.calledByTotal} place${f.calledByTotal > 1 ? 's' : ''}` : f.testsTotal ? 'Only tests use it' : 'Nothing found that uses it'}</text><text class="head" x="${W - X + 10}" y="12">${R.length ? `Relies on ${R.length}` : 'Relies on nothing here'}</text>
      ${a.l.map((c, i) => thread(a.y(i), true, c, i)).join('')}${a.more ? thread(a.y(a.l.length), true, null, a.l.length) : ''}${b.l.map((c, i) => thread(b.y(i), false, c, i + 3)).join('')}
      <g class="glass"><path d="M${cx + 33} ${mid + 33} ${cx + 56} ${mid + 56}"/><circle cx="${cx}" cy="${mid}" r="46"/>${rows.map((r, i) => `<text x="${cx}" y="${mid + 4 + (i - (rows.length - 1) / 2) * 15}" text-anchor="middle">${esc(short(r, 13))}</text>`).join('')}</g>
      ${a.l.map((c, i) => node(c, a.y(i), true, i)).join('')}${a.more ? rest(a.more, a.y(a.l.length), true) : ''}${b.l.map((c, i) => node(c, b.y(i), false, i)).join('')}${R.length > b.l.length ? rest(R.length - b.l.length, b.y(b.l.length), false) : ''}</svg>`;
    const pick = async (key) => {
      const c = (key[0] === 'L' ? a.l : b.l)[+key.slice(1)], svg = box.querySelector('.threads');
      host.goto(c.file, c.line);
      svg.classList.add('leaving'); svg.style.setProperty('--way', key[0] === 'L' ? 1 : -1);
      try { const f2 = await host.look(c.file, c.line); if (f2?.symbol && f2.symbol.id !== f.symbol?.id) { been.push(f2); draw(f2, key[0] === 'L' ? -1 : 1); return; } } catch { /* stay here */ }
      svg.classList.remove('leaving');
    };
    for (const g of box.querySelectorAll('.end')) { g.onclick = () => pick(g.dataset.i); g.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(g.dataset.i); } }; }
    for (const x of box.querySelectorAll('[data-b]')) x.onclick = (e) => { e.stopPropagation(); been.length = +x.dataset.b + 1; const to = been.at(-1); draw(to); if (to.symbol) host.goto(to.file, to.symbol.start); };
  };
  draw(facts);
}

/** The same picture for a file or a folder: who uses it, and what it needs. open(path) goes there. */
export function drawPlace(box, v, open) {
  const fit = (l) => l.map((x) => ({ name: x.path.split('/').pop(), sub: x.path.includes('/') ? x.path.split('/').slice(0, -1).join('/') : '', path: x.path, times: x.files ?? 1 }));
  const L = fit(v.usedBy), R = fit(v.relies), side = Math.max(1, Math.min(7, Math.max(L.length, R.length))), { W, X, long, small } = room(box), H = Math.max(150, side * 40 + 44), mid = H / 2, cx = W / 2;
  const y = (list) => { const n = Math.min(list.length, 7), gap = Math.min(44, (H - 30) / Math.max(1, n)); return (i) => mid - (n - 1) * gap / 2 + i * gap; }, yl = y(L), yr = y(R), cut = (l) => l.length > 7 ? 6 : l.length;
  const thread = (at, left, c, i) => { const x1 = left ? X : cx + 47, x2 = left ? cx - 47 : W - X, y1 = left ? at : mid, y2 = left ? mid : at, m = (x1 + x2) / 2; return `<path class="thread" pathLength="1" style="--i:${i};stroke-width:${1.6 + Math.min(4, (c?.times ?? 1) - 1) * .8}" d="M${x1} ${y1}C${m} ${y1} ${m} ${y2} ${x2} ${y2}"/>`; };
  const at = (left) => `x="${left ? X - 10 : W - X + 10}" text-anchor="${left ? 'end' : 'start'}"`;
  const node = (c, h, left) => `<g class="end" tabindex="0" role="button" data-to="${esc(c.path)}" aria-label="${esc(`Explore ${c.path}`)}"><title>${esc(`${c.path}${c.times > 1 ? `\n${c.times} files` : ''}`)}</title><rect x="${left ? 0 : W - X}" y="${h - 18}" width="${X}" height="36" rx="3"/><text ${at(left)} y="${c.sub ? h - 2 : h + 4}">${esc(short(c.name, long))}</text>${c.sub ? `<text class="sub" ${at(left)} y="${h + 13}">${esc(short(c.sub, small))}</text>` : ''}</g>`;
  const half = (l, h, left) => l.slice(0, cut(l)).map((c, i) => node(c, h(i), left)).join('') + (l.length > cut(l) ? `<text class="sub" ${at(left)} y="${h(cut(l)) + 4}">and ${l.length - cut(l)} more, listed below</text>` : '');
  const rows = v.name.split(/(?<=[a-z0-9])(?=[A-Z])|(?<=[._-])/).reduce((o, w) => { if (o.length && (o.at(-1) + w).length <= 12) o[o.length - 1] += w; else o.push(w); return o; }, []).slice(0, 3);
  box.innerHTML = `<svg class="threads" style="--way:0" viewBox="0 0 ${W} ${H}" role="group" aria-label="What uses ${esc(v.name)} and what it needs">
    <text class="head" ${at(true)} y="12">${L.length ? 'Used by' : 'Nothing found that uses it'}</text><text class="head" ${at(false)} y="12">${R.length ? 'Needs' : 'Needs nothing else here'}</text>
    ${L.slice(0, 7).map((c, i) => thread(yl(i), true, c, i)).join('')}${R.slice(0, 7).map((c, i) => thread(yr(i), false, c, i + 3)).join('')}
    <g class="glass"><path d="M${cx + 33} ${mid + 33} ${cx + 56} ${mid + 56}"/><circle cx="${cx}" cy="${mid}" r="46"/>${rows.map((r, i) => `<text x="${cx}" y="${mid + 4 + (i - (rows.length - 1) / 2) * 15}" text-anchor="middle">${esc(short(r, 13))}</text>`).join('')}</g>${half(L, yl, true)}${half(R, yr, false)}</svg>`;
  for (const g of box.querySelectorAll('.end')) { const go = () => { const s = box.querySelector('.threads'); s.style.setProperty('--way', L.some((c) => c.path === g.dataset.to) ? 1 : -1); s.classList.add('leaving'); open(g.dataset.to); setTimeout(() => s.classList.remove('leaving'), 1500); }; g.onclick = (e) => { e.stopPropagation(); go(); }; g.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } }; }
}
