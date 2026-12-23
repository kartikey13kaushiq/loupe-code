// A folder seen from above: the bigger the tile, the more code; the stronger the colour, the more the rest leans on it.
import { esc } from './md.js';

/** Squarified layout: tiles as close to squares as they can be. */
function layout(items, x, y, w, h) {
  const out = [], total = items.reduce((a, i) => a + i.v, 0); let list = items.map((i) => ({ ...i, a: i.v / total * w * h }));
  while (list.length) {
    const side = Math.min(w, h), worst = (r) => { const s = r.reduce((a, i) => a + i.a, 0); return Math.max(...r.map((i) => Math.max(side * side * i.a / (s * s), s * s / (side * side * i.a)))); };
    let n = 1; while (n < list.length && worst(list.slice(0, n + 1)) <= worst(list.slice(0, n))) n++;
    const row = list.splice(0, n), s = row.reduce((a, i) => a + i.a, 0), t = s / side; let o = 0;
    for (const i of row) { const l = i.a / t; out.push(w >= h ? { ...i, x, y: y + o, w: t, h: l } : { ...i, x: x + o, y, w: l, h: t }); o += l; }
    if (w >= h) { x += t; w -= t; } else { y += t; h -= t; }
  }
  return out;
}

/** kind 'files': what is in a folder. kind 'code': the functions of one file. links: [from, to] pairs of paths. */
export function drawTiles(box, children, open, { kind = 'files', links = [] } = {}) {
  const fn = kind === 'code', code = children.filter((c) => c.code && c.lines);
  if (!code.length || code.length < 2 && !fn) return box.remove();
  const big = Math.max(...code.map((c) => c.lines)), top = Math.max(1, ...code.map((c) => c.users ?? 0));
  const items = code.map((c) => ({ c, v: Math.max(c.lines, big / 60) ** .72 * (c.test ? .3 : 1) })).sort((a, b) => b.v - a.v).slice(0, 40), W = 100, H = 46;
  const placed = layout(items, 0, 0, W, H), mid = new Map(placed.map((t) => [t.c.path, [t.x + t.w / 2, t.y + t.h / 2]])), ties = links.filter(([a, b]) => a !== b && mid.has(a) && mid.has(b));
  box.innerHTML = `<div class="tiles${code.length < 4 ? ' few' : ''}">${placed.map(({ c, x, y, w, h }, i) => `<button class="tile${c.test ? ' test' : ''}${c.dir ? ' dir' : ''}${w < 9 || h < 8 ? ' small' : ''}" data-t="${esc(c.path)}" style="--i:${i};--heat:${c.test ? 0 : Math.round(Math.sqrt((c.users ?? 0) / top) * 100)};left:${x}%;top:${y / H * 100}%;width:${w}%;height:${h / H * 100}%" aria-label="${esc(`${c.name}. ${c.says}`)}"><b>${esc(c.name)}${c.dir ? '/' : ''}</b><span>${c.lines.toLocaleString()} line${c.lines > 1 ? 's' : ''}</span></button>`).join('')}<svg class="ties" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true"></svg></div><p class="tiles-say" aria-live="polite"></p>`;
  const hint = `<span class="where">Bigger means more code. Stronger colour means it is used more.${code.some((c) => c.test) ? ' Striped tiles are tests, drawn smaller.' : ''} Point at a tile to see${ties.length ? ' what it uses' : ' what it does'}, click to ${fn ? 'have it explained' : 'go in'}.</span>`;
  const say = box.querySelector('.tiles-say'), wrap = box.querySelector('.tiles'), svg = box.querySelector('.ties');
  const join = (l) => l.length > 4 ? `${l.slice(0, 4).join(', ')} and ${l.length - 4} more` : l.join(', ').replace(/, ([^,]*)$/, ' and $1');
  const tell = (p) => {
    const c = p && code.find((x) => x.path === p), out = c ? ties.filter(([a]) => a === p) : [], into = c ? ties.filter(([, b]) => b === p) : [];
    const called = (q) => esc(code.find((x) => x.path === q).name);
    say.innerHTML = c ? `<b>${esc(c.name)}${c.dir ? '/' : ''}</b> ${esc(c.says.replace(/`/g, ''))} <span class="where">${out.length ? `Uses ${join(out.map(([, b]) => called(b)))}. ` : ''}${into.length ? `Used here by ${join(into.map(([a]) => called(a)))}. ` : ''}${fn ? c.users ? `Used in ${c.users} place${c.users > 1 ? 's' : ''} in all.` : 'Nothing found that uses it.' : c.users ? `${c.users} file${c.users > 1 ? 's' : ''} lean${c.users > 1 ? '' : 's'} on it.` : c.test ? '' : 'No other file here leans on it.'}</span>` : hint;
    const near = new Set([p, ...out.map((x) => x[1]), ...into.map((x) => x[0])]);
    for (const t of wrap.querySelectorAll('.tile')) t.classList.toggle('far', !!c && near.size > 1 && !near.has(t.dataset.t));
    const line = ([a, b], cls) => { const [x1, y1] = mid.get(a), [x2, y2] = mid.get(b), bend = Math.min(6, Math.hypot(x2 - x1, y2 - y1) * .16), l = Math.hypot(x2 - x1, y2 - y1) || 1; return `<path class="${cls}" pathLength="1" vector-effect="non-scaling-stroke" d="M${x1} ${y1}Q${(x1 + x2) / 2 - (y2 - y1) / l * bend} ${(y1 + y2) / 2 + (x2 - x1) / l * bend} ${x2} ${y2}"/>`; };
    svg.innerHTML = out.map((t) => line(t, 'out')).join('') + into.map((t) => line(t, 'into')).join('');
  };
  tell();
  const at = (e) => e.target.closest('.tile')?.dataset.t;
  wrap.addEventListener('pointerover', (e) => tell(at(e))); wrap.addEventListener('pointerleave', () => tell()); wrap.addEventListener('focusin', (e) => tell(at(e)));
  wrap.addEventListener('click', (e) => {
    const t = e.target.closest('.tile'); if (!t) return;
    e.stopPropagation(); t.classList.add('into'); wrap.classList.add('zoom');
    setTimeout(() => { open(t.dataset.t); setTimeout(() => { t.classList.remove('into'); wrap.classList.remove('zoom'); }, 1500); }, matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 260);
  });
}
