// The playable flowchart. You walk through the code: at every question you choose the answer, and the
// matching line lights up in the editor. It follows the chart; it never runs the code.
import { esc } from './md.js';
import { paint as colour } from './paint.js';

const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const NS = 'http://www.w3.org/2000/svg';
const icon = { play: 'M4 2.5v11l9-5.5z', pause: 'M4 3h3v10H4zM9 3h3v10H9z', back: 'M10 3 5 8l5 5', step: 'M6 3l5 5-5 5', again: 'M13 8a5 5 0 1 1-1.6-3.7M13 2v3.2H9.8' };
const pic = (k) => `<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><path d="${icon[k]}" ${/back|step|again/.test(k) ? 'fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"' : 'fill="currentColor"'}/></svg>`;

// How long people get: enough to read the box, at a calm pace. "Slow" and "Fast" stretch or shorten it.
const PACE = { slow: 1.7, normal: 1, fast: .5 };
const kept = { get: () => { try { const p = localStorage.getItem('loupe.pace'); return PACE[p] ? p : 'normal'; } catch { return 'normal'; } }, set: (p) => { try { localStorage.setItem('loupe.pace', p); } catch { /* not kept */ } } };
const wordsIn = (t) => (t.match(/[A-Z]?[a-z]+|[A-Z]+|\d+/g) ?? []).length;
/** One line of "How you got here". Both parts come from the code being read, so both are escaped. */
export const decided = (question, answer) => `${esc(question.replace(/\?$/, ''))}: <b>${esc(answer)}</b>`;
/** Milliseconds to read one box before moving on. */
export const dwell = (n, answers = 1) => { const t = 1500 + wordsIn(n.text) * 330; return answers > 1 ? Math.min(9500, Math.max(4200, t + 1400)) : answers ? Math.min(8000, Math.max(2300, t)) : Math.min(8000, Math.max(3600, t)); };

export function createWalk(flow, { ways, shape, at, ask, code }) {
  const nodes = new Map(flow.nodes.map((n) => [n.id, n])), outs = new Map(flow.nodes.map((n) => [n.id, []]));
  for (const e of flow.edges) outs.get(e.from)?.push(e);
  const first = flow.nodes.find((n) => n.kind === 'start') ?? flow.nodes[0];
  const reach = (id, seen = new Set()) => { if (!seen.has(id)) { seen.add(id); for (const e of outs.get(id)) reach(e.to, seen); } return seen; };
  const ends = flow.nodes.filter((n) => !outs.get(n.id).length && reach(first.id).has(n.id));
  const visits = new Map(), found = new Set();
  let trail = [{ id: first.id }], fig = null, token = null, playing = false, moving = false, pace = kept.get(), timer = 0, run = 0, waiting = null;
  const read = new Set(); // boxes already read while playing; the second time takes less
  const here = () => nodes.get(trail.at(-1).id), choices = () => outs.get(here().id);
  const say = (n) => n.text.replace(/\s*;\s*/g, '; ');
  const name = (e, all) => e.label || (all.length > 1 ? (nodes.get(e.from).kind === 'try' ? 'all goes well' : 'carry on') : 'next');

  const ui = document.createElement('div');
  ui.className = 'walk';
  const top = document.createElement('div');
  top.className = 'walk top';
  top.innerHTML = `<div class="walk-now" aria-live="polite"></div><div class="walk-left"></div><div class="walk-pick"></div>
    <div class="walk-bar"><button data-w="play" class="walk-play"></button><button data-w="back" title="One step back (left arrow)">${pic('back')}<span>Back</span></button><button data-w="step" title="One step on (right arrow)"><span>Step</span>${pic('step')}</button><button data-w="again" title="Start again">${pic('again')}<span>Restart</span></button><span class="walk-pace" role="group" aria-label="Speed of Play">${Object.keys(PACE).map((p) => `<button data-p="${p}">${p[0].toUpperCase()}${p.slice(1)}</button>`).join('')}</span></div>`;
  ui.innerHTML = `<div class="walk-ends"></div>${shape?.lines.length > 9 ? '<div class="walk-shape" title="The shape of the code. Click a bar to go there."></div>' : ''}
    <p class="where">Click a box for its code, or a yes or no to go that way. Drag to move, Ctrl and wheel to zoom. Loupe follows the chart and does not run your code.</p>`;
  const $ = (q) => top.querySelector(q) ?? ui.querySelector(q);
  for (const part of [top, ui]) part.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-w],[data-p],[data-r],[data-e],[data-end],[data-l]');
    if (!b) return;
    ev.stopPropagation();
    if (b.dataset.p) { pace = b.dataset.p; kept.set(pace); paint(); if (waiting) { clearTimeout(timer); tick(); } } else if (b.dataset.r !== undefined) { pause(); rewind(); } else if (b.dataset.e) { pause(); go(choices()[+b.dataset.e]); } else if (b.dataset.end) { pause(); reachNode(b.dataset.end); } else if (b.dataset.l) { pause(); toLine(+b.dataset.l); } else ({ play: () => playing ? pause() : play(), back, step: () => { pause(); next(); }, again: () => { pause(); reset(); }})[b.dataset.w]();
  });
  const keys = (ev) => {
    if (ev.target.closest('input,textarea') || ev.ctrlKey || ev.metaKey || ev.altKey) return;
    const k = { ArrowRight: () => { pause(); next(); }, ArrowLeft: back, ' ': () => playing ? pause() : play() }[ev.key] ?? (/^[1-9]$/.test(ev.key) && choices()[ev.key - 1] && choices().length > 1 ? () => { pause(); go(choices()[ev.key - 1]); } : null);
    if (k) { ev.preventDefault(); ev.stopPropagation(); k(); }
  };

  /* ---------- the picture ---------- */
  const box = (id) => fig?.querySelector(`g.node[data-n="${id}"]`);
  const lineOf = (e) => fig?.querySelector(`path[data-e="${e.from}-${e.to}-${outs.get(e.from).filter((x) => x.to === e.to).indexOf(e)}"]`) ?? fig?.querySelector(`path[data-e^="${e.from}-${e.to}-"]`);
  function attach(f) {
    fig = f;
    for (const g of f.querySelectorAll('g.node')) { const m = /(?:^|-)(N\d+)(?:-|$)/.exec(g.dataset.id ?? g.id); if (m) { g.dataset.n = m[1]; g.style.cursor = 'pointer'; touchable(g, m[1]); } }
    for (const e of f.querySelectorAll('.edgePaths > *')) { const m = /(N\d+)_(N\d+)_(\d+)$/.exec(e.dataset.id || e.id || ''), p = e.matches('path') ? e : e.querySelector('path'); if (m && p) p.dataset.e = `${m[1]}-${m[2]}-${m[3]}`; }
    answers(f);
    f.addEventListener('moved', () => { shut(); });
    const root = f.querySelector('.edgePaths')?.parentNode;
    if (root) {
      token = document.createElementNS(NS, 'g'); token.setAttribute('class', 'walk-lens');
      token.innerHTML = '<circle class="halo" r="17"/><path class="arm" d="M8 8 16 16"/><circle class="ring" r="9.5"/><circle class="core" r="3.2"/>';
      root.append(token);
    }
    f.append(ui);
    f.prepend(top);
    requestAnimationFrame(() => follow(here().id, false));
    f.addEventListener('keydown', keys);
    paint(true);
  }
  /* ---------- the mouse: point at a box to see what is around it, click it for its code ---------- */
  let card = null;
  const shut = () => { card?.remove(); card = null; for (const g of fig?.querySelectorAll('.node.open') ?? []) g.classList.remove('open'); };
  function touchable(g, id) {
    const n = nodes.get(id); if (!n) return;
    g.setAttribute('tabindex', '0'); g.setAttribute('role', 'button'); g.setAttribute('aria-label', `${say(n)}${n.line ? `, line ${n.line}` : ''}`);
    const near = (on) => { fig.classList.toggle('pointing', on); g.classList.toggle('near', on); for (const e of flow.edges) if (e.from === id || e.to === id) { lineOf(e)?.classList.toggle(e.from === id ? 'goes' : 'comes', on); box(e.from === id ? e.to : e.from)?.classList.toggle('near', on); } };
    g.addEventListener('mouseenter', () => near(true)); g.addEventListener('mouseleave', () => near(false));
    g.addEventListener('click', (e) => { e.stopPropagation(); pause(); g.classList.contains('open') ? shut() : show(g, n); });
    g.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); pause(); show(g, n); } });
  }
  const KIND = { start: 'Start', ask: 'Question', loop: 'Loop', end: 'Exit', fail: 'Exit with an error', try: 'Try', catch: 'It failed', step: 'Step' };
  function show(g, n) {
    shut(); g.classList.add('open');
    const l = outs.get(n.id), src = n.line ? code?.(n.line, n.kind === 'start' ? n.line : n.end ?? n.line) : '', plate = fig.querySelector('.plate');
    card = document.createElement('div'); card.className = 'box-card'; card.setAttribute('role', 'dialog'); card.setAttribute('aria-label', say(n));
    card.innerHTML = `<header><b>${KIND[n.kind] ?? 'Step'}${n.line ? `, line ${n.line}${n.end > n.line && n.kind !== 'start' ? ` to ${n.end}` : ''}` : ''}</b><button class="link" data-b="x">Close</button></header>${src ? `<pre><code>${colour(src)}</code></pre>` : `<p>${esc(say(n))}</p>`}${l.length > 1 ? `<p class="next">Then: ${l.map((e, i) => `<button class="link" data-b="to" data-i="${i}">${esc(name(e, l))}</button>`).join(' or ')}</p>` : ''}<footer><button class="solid" data-b="walk">Trace the path here</button>${ask && n.line ? '<button class="link" data-b="ask">Ask about it</button>' : ''}</footer>`;
    card.addEventListener('click', (e) => { const b = e.target.closest('[data-b]')?.dataset; if (!b) return; e.stopPropagation(); if (b.b === 'x') { shut(); g.focus?.({ preventScroll: true }); } if (b.b === 'walk') { shut(); reachNode(n.id); } if (b.b === 'ask') { shut(); ask(n.line); } if (b.b === 'to') { const t = l[+b.i].to; follow(t); show(box(t), nodes.get(t)); } });
    card.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); shut(); g.focus?.({ preventScroll: true }); } });
    plate.append(card);
    const r = g.getBoundingClientRect(), p = plate.getBoundingClientRect(), below = r.bottom - p.top + 8, room = p.height - below - 8;
    card.style.left = `${Math.max(8, Math.min(r.left - p.left + r.width / 2 - card.offsetWidth / 2, p.width - card.offsetWidth - 8))}px`;
    card.style.top = `${room >= card.offsetHeight || r.top - p.top < card.offsetHeight + 8 ? below : r.top - p.top - card.offsetHeight - 8}px`;
    if (n.line) at(n, true);
  }
  /** The words on the arrows ("yes", "no") can be clicked: that answer is taken. */
  function answers(f) {
    for (const t of f.querySelectorAll('.edgeLabels .edgeLabel')) {
      const m = /(N\d+)_(N\d+)_(\d+)$/.exec(t.querySelector('[data-id]')?.dataset.id ?? t.dataset.id ?? ''); if (!m || !t.textContent.trim()) continue;
      const e = outs.get(m[1])?.filter((x) => x.to === m[2])[+m[3]] ?? outs.get(m[1])?.find((x) => x.to === m[2]); if (!e) continue;
      t.classList.add('answer');
      t.addEventListener('click', async (ev) => { ev.stopPropagation(); pause(); shut(); if (here().id !== e.from) await reachNode(e.from); if (here().id === e.from) go(e); });
    }
    f.querySelector('.canvas')?.addEventListener('click', shut);
  }
  const put = (x, y) => token?.setAttribute('transform', `translate(${x} ${y})`);
  function rest(id) { // where the lens waits: on the top left corner of the box
    const g = box(id); if (!g) return;
    const b = g.getBBox(), m = /translate\(\s*([-\d.]+)[ ,]+([-\d.]+)/.exec(g.getAttribute('transform') ?? '') ?? [0, 0, 0];
    return [+m[1] + b.x - 9, +m[2] + b.y - 7];
  }
  function follow(id, soft = true) {
    const g = box(id), c = fig?.querySelector('.canvas'); if (!g || !c) return;
    const r = g.getBoundingClientRect(), v = c.getBoundingClientRect();
    c.scrollBy({ left: r.left + r.width / 2 - v.left - v.width / 2, top: r.top + r.height / 2 - v.top - v.height / 2, behavior: soft && !calm() ? 'smooth' : 'auto' });
  }
  function travel(e, ms, id) {
    const p = lineOf(e), end = rest(e.to);
    if (!token || !end || calm()) { if (end) put(...end); return Promise.resolve(); }
    const from = rest(e.from) ?? end, len = p?.getTotalLength?.() ?? 0, dur = ms ?? (playing ? Math.min(1600, Math.max(1000, len * 6)) * PACE[pace] : Math.min(900, Math.max(550, len * 4)));
    return new Promise((done) => {
      const t0 = performance.now(), a = p ? p.getPointAtLength(0) : null, z = p ? p.getPointAtLength(len) : null;
      const mix = (u, v, t) => [u[0] + (v[0] - u[0]) * t, u[1] + (v[1] - u[1]) * t], ease = (t) => t < .5 ? 2 * t * t : 1 - (2 - 2 * t) ** 2 / 2;
      const frame = (now) => {
        if (id !== run) return done();
        const t = Math.min(1, (now - t0) / dur);
        if (!p) put(...mix(from, end, ease(t))); else if (t < .15) put(...mix(from, [a.x, a.y], ease(t / .15))); else if (t < .85) { const q = p.getPointAtLength(len * ease((t - .15) / .7)); put(q.x, q.y); } else put(...mix([z.x, z.y], end, ease((t - .85) / .15)));
        if (t < 1) requestAnimationFrame(frame); else done();
      };
      requestAnimationFrame(frame);
    });
  }

  /* ---------- moving ---------- */
  async function go(e, ms) {
    if (!e || moving) return;
    const id = ++run; moving = true;
    visits.set(e, (visits.get(e) ?? 0) + 1);
    trail.push({ id: e.to, by: e });
    paint();
    follow(e.to);
    await travel(e, ms, id);
    if (id !== run) return;
    moving = false;
    if (!outs.get(e.to).length) found.add(e.to);
    paint(true);
  }
  function next() { if (choices().length === 1) go(choices()[0]); else if (choices().length > 1) nudge(); else reset(); }
  const nudge = () => { const p = $('.walk-pick'); p.classList.remove('nudge'); void p.offsetWidth; p.classList.add('nudge'); };
  function back() { pause(); if (trail.length < 2) return; run++; moving = false; trail.pop(); paint(true); const r = rest(here().id); if (r) put(...r); follow(here().id); }
  /** The last question on this path that still has an answer nobody tried. */
  const untried = () => { for (let i = trail.length - 2; i >= 0; i--) { const l = outs.get(trail[i].id); if (l.length > 1 && l.some((e) => !visits.get(e))) return i; } return -1; };
  function rewind() { const i = untried(); if (i < 0) return reset(); run++; moving = false; trail.length = i + 1; paint(true); follow(here().id); }
  function reset() { run++; moving = false; trail = [{ id: first.id }]; paint(true); const r = rest(first.id); if (r) put(...r); follow(first.id); }
  function route(goal) {
    const from = new Map([[first.id, null]]), q = [first.id];
    while (q.length && !from.has(goal)) { const u = q.shift(); for (const e of [...outs.get(u)].sort((a, b) => !!a.back - !!b.back)) if (!from.has(e.to)) { from.set(e.to, e); q.push(e.to); } }
    const l = []; for (let e = from.get(goal); e; e = from.get(e.from)) l.unshift(e);
    return from.has(goal) ? l : null;
  }
  /** Show how to get to one box. */
  async function reachNode(goal) {
    const l = route(goal); if (!l) return;
    run++; moving = false; trail = [{ id: first.id }]; paint();
    const r = rest(first.id); if (r) put(...r);
    const mine = l.length ? run : -1;
    for (const [i, e] of l.entries()) { if (run !== mine + i) return; await go(e, Math.max(240, Math.min(650, 3600 / l.length))); }
    if (!l.length) paint(true);
  }
  function toLine(l) { const n = flow.nodes.filter((x) => x.line && x.line <= l && (x.end ?? x.line) >= l).at(-1) ?? flow.nodes.filter((x) => x.line && x.line <= l).at(-1); if (n) reachNode(n.id); else at({ line: l, end: l }); }

  /* ---------- playing: take the answers nobody has tried yet, until every way out is found ---------- */
  const left = (e) => [...reach(e.to)].filter((x) => ends.some((n) => n.id === x) && !found.has(x)).length;
  /** Go back only as far as needed to reach a way out that is still missing. */
  function onward() { for (let i = trail.length - 2; i >= 0; i--) if (outs.get(trail[i].id).some((e) => e !== trail[i + 1].by && left(e))) { run++; moving = false; trail.length = i + 1; paint(true); follow(here().id); return; } reset(); }
  function best() {
    const l = choices(); if (l.length < 2) return l[0];
    return [...l].sort((a, b) => !left(a) - !left(b) || (visits.get(a) ?? 0) - (visits.get(b) ?? 0) || left(b) - left(a))[0];
  }
  function play() {
    if (ends.length && found.size === ends.length) { found.clear(); visits.clear(); read.clear(); }
    playing = true; if (!choices().length) reset(); paint(); tick();
  }
  function pause() { playing = false; waiting = null; clearTimeout(timer); paint(); }
  async function tick(n = 0) {
    shut();
    if (!playing || !ui.isConnected && fig?.isConnected === false) return;
    const l = choices(), id = here().id, ms = dwell(here(), l.length) * (read.has(id) ? .6 : 1) * PACE[pace];
    if (!l.length && (found.size >= ends.length || n > 400)) { pause(); fig?.classList.add('walk-done'); setTimeout(() => fig?.classList.remove('walk-done'), 2400); return; }
    const to = best();
    waiting = { ms, to }; paint();
    timer = setTimeout(async () => { if (!playing) return; waiting = null; read.add(id); if (to) await go(to); else onward(); tick(n + 1); }, ms);
  }

  /* ---------- what is shown ---------- */
  function paint(arrived) {
    const n = here(), l = choices(), end = !l.length;
    if (fig) {
      const been = new Set(trail.map((t) => t.id)), used = new Set(trail.map((t) => t.by).filter(Boolean).map((e) => lineOf(e)));
      for (const g of fig.querySelectorAll('g.node')) { g.classList.toggle('been', been.has(g.dataset.n)); g.classList.toggle('here', g.dataset.n === n.id && !moving); g.classList.toggle('seen', found.has(g.dataset.n)); }
      for (const p of fig.querySelectorAll('.edgePaths path')) p.classList.toggle('been', used.has(p));
      fig.classList.toggle('walking', trail.length > 1);
      if (arrived && !moving) { const r = rest(n.id); if (r) put(...r); }
    }
    const line = n.line ? `<button class="link" data-l="${n.line}">line ${n.line}</button>` : '';
    const asked = trail.filter((t) => t.by && outs.get(t.by.from).length > 1).map((t) => decided(say(nodes.get(t.by.from)), name(t.by, outs.get(t.by.from))));
    const kind = { start: 'Start', ask: 'Question', loop: 'Loop', end: 'Exit', fail: 'Exit with an error', try: 'Try', catch: 'It failed', step: 'Step' }[n.kind] ?? 'Step';
    $('.walk-now').innerHTML = `<div class="walk-kind ${end ? n.kind === 'fail' ? 'bad' : 'good' : n.kind}">${kind} ${line}</div><code>${colour(say(n))}</code>${end && asked.length ? `<details class="walk-how"${asked.length < 4 ? ' open' : ''}><summary>How you got here</summary><ol>${asked.slice(-12).map((x) => `<li>${x}</li>`).join('')}</ol></details>` : ''}`;
    $('.walk-pick').innerHTML = l.length > 1 && !moving ? l.map((e, i) => `<button data-e="${i}" class="${/^(no|if it fails|done)$/.test(e.label ?? '') ? 'no' : 'yes'}${waiting?.to === e ? ' next' : ''}"><kbd>${i + 1}</kbd>${esc(name(e, l))}${visits.get(e) ? '<small>tried</small>' : ''}</button>`).join('') : end && untried() >= 0 ? `<button data-r class="other">Try another way, from "${esc(say(nodes.get(trail[untried()].id)).slice(0, 34))}"</button>` : '';
    // While it plays, a bar shows how long is left, so nothing jumps without warning.
    $('.walk-left').innerHTML = waiting ? `<i style="animation-duration:${Math.round(waiting.ms)}ms"></i><span>${l.length > 1 ? `Next it tries "${esc(name(waiting.to, l))}". Or pick an answer yourself.` : end ? 'Then it goes back to try another way.' : 'Time to read. Then the next step.'}</span>` : '';
    for (const b of top.querySelectorAll('[data-p]')) b.setAttribute('aria-pressed', b.dataset.p === pace);
    $('[data-w=play]').innerHTML = playing ? `${pic('pause')}<span>Pause</span>` : `${pic('play')}<span>${found.size && found.size < ends.length ? 'Keep playing' : found.size ? 'Play again' : 'Play'}</span>`;
    $('[data-w=back]').disabled = trail.length < 2; $('[data-w=step]').disabled = l.length !== 1;
    $('.walk-ends').innerHTML = ends.length > 1 ? `<span>${found.size === ends.length ? 'Every exit found' : `${found.size} of ${ends.length} exits found`}</span>${ends.map((x) => `<button data-end="${x.id}" class="pip ${x.kind === 'fail' ? 'bad' : ''} ${found.has(x.id) ? 'on' : ''}" title="${esc(`${x.line ? `Line ${x.line}: ` : ''}${say(x)}`)}" aria-label="${esc(`Show the way to ${x.line ? `line ${x.line}` : 'the end'}`)}"></button>`).join('')}` : '';
    if (shape?.lines.length > 9) drawShape(n);
    if (arrived && fig) at(n.line ? n : { ...n, line: ways?.exits.find((x) => x.kind === 'end')?.line ?? null, end: null }, trail.length > 1);
  }
  function drawShape(n) {
    const box = $('.walk-shape'), l = shape.lines, k = shape.step ?? 1, wide = Math.max(...l.map(([a, b]) => a + b), 30);
    if (!box.firstChild) {
      const out = new Map((ways?.exits ?? []).map((x) => [x.line, x.kind]));
      box.innerHTML = `<svg viewBox="0 0 ${l.length * 4} 46" preserveAspectRatio="none">${l.map(([a, b], i) => { const at = shape.from + i * k, x = [...Array(k)].map((_, j) => out.get(at + j)).find(Boolean); return `<g data-l="${at}"><rect class="hit" x="${i * 4}" y="0" width="4" height="46"/>${b ? `<rect class="${x ? x === 'error' ? 'bad' : 'out' : ''}" x="${i * 4 + .6}" y="${(a / wide * 40).toFixed(1)}" width="2.8" height="${Math.max(1.5, b / wide * 40).toFixed(1)}"/>` : ''}</g>`; }).join('')}<rect class="now" y="0" width="4" height="46"/></svg>`;
    }
    const now = box.querySelector('.now'), row = n.line ? Math.floor((n.line - shape.from) / k) : l.length - 1, long = Math.max(1, Math.ceil(((n.kind === 'start' || !n.end ? n.line : n.end) - (n.line ?? 0) + 1) / k));
    now.setAttribute('width', Math.max(4, Math.min(long || 1, 12) * 4)); now.style.transform = `translateX(${Math.max(0, row) * 4}px)`;
  }
  return { attach, play, pause, get pace() { return pace; }, get ends() { return ends.length; }, stop() { pause(); at(null); } };
}
