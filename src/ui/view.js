// The explanation card. The app's popup and the VS Code panel both use this file.
import { parseSections, renderMd, esc } from './md.js';
import { createWalk } from './walk.js';
import { drawMap } from './map.js';
import { drawChain } from './chain.js';
import { createChat } from './chat.js';
import { callerHtml, createPopup, wordsHtml } from './words.js';

export const MODE_NAMES = { simple: 'Summary', kid: 'Analogy', diagram: 'Flow', all: 'Full report' };
const LEVEL = { high: 'High risk', medium: 'Medium risk', low: 'Low risk' };

/** host: { explain(req, onEvent) -> stop, goto(file, start, end), inspect(file, line, how), callers(file, line), chat(req, on), starters(req), docs?(file, line, name), copy(text), chooseAi() } */
export function createView(el, host) {
  let facts = null, mode = 'simple', stop = null, state = fresh(), labelsPlain = true, drawn = '', run = 0, walk = null, walkSoon = false, mapped = null, way = 0, chained = null, chainOff = null, later = null;
  const kept = new Map(); // finished answers, so going back costs nothing
  const keptKey = () => `${mode}|${facts.file}|${facts.start}|${facts.end}|${facts.code}`;
  function fresh() { return { text: '', ai: null, busy: false, error: null, noAi: false, cached: false, check: null, found: [], second: null, idle: false }; }
  const chat = createChat(el, { chat: host.chat, starters: host.starters, handover: host.handover, copy: host.copy, popOut: host.popOut, ai: host.ai, chooseAi: () => host.chooseAi() }, () => facts);
  const pop = createPopup(el, { docs: host.docs, ask: (w) => chat.open({ word: w }) }, () => facts);
  const inspect = (file, line, how) => { way = how === 'called by' ? -1 : how === 'calls' ? 1 : 0; pop.close(); host.inspect(file, line, how); };

  el.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-do],[data-line],[data-file],[data-in-file],[data-word]');
    if (!b) return;
    if (b.dataset.word) return pop.word(b, b.dataset.word);
    if (b.dataset.inFile) return inspect(b.dataset.inFile, +b.dataset.at, b.dataset.how);
    if (b.dataset.file) return host.goto(b.dataset.file, +b.dataset.at, +(b.dataset.to || b.dataset.at));
    if (b.dataset.line) return host.goto(facts?.file, +b.dataset.line, +(b.dataset.to || b.dataset.line));
    const act = b.dataset.do;
    if (act === 'mode') { mode = b.dataset.mode; host.onMode?.(mode); start(); }
    if (act === 'walk') { walkSoon = true; mode = 'diagram'; host.onMode?.(mode); start(); }
    if (act === 'again') start(true);
    if (act === 'now') start();
    if (act === 'ask') chat.open();
    if (act === 'ai') host.chooseAi();
    if (act === 'stop') { stop?.(); state.busy = false; render(); }
    if (act === 'labels') { labelsPlain = !labelsPlain; drawn = ''; render(); }
    if (act === 'copy') Promise.resolve(host.copy(asText())).then(() => { b.textContent = 'Copied'; setTimeout(() => { b.textContent = 'Copy'; }, 1400); }, () => { b.textContent = 'Could not copy'; });
    if (act === 'big') b.closest('figure').classList.toggle('big');
  });
  el.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') { const f = el.querySelector('figure.big'); if (f) { f.classList.remove('big'); ev.stopPropagation(); } } });

  function start(again = false, wait = 0) {
    stop?.(); stop = null; clearTimeout(later);
    walk?.stop(); walk = null; mapped = null;
    const id = ++run, old = !again && kept.get(keptKey());
    state = old ? { ...old } : { ...fresh(), busy: wait !== null, idle: wait === null };
    drawn = '';
    el.querySelectorAll('.slot').forEach((f) => f.replaceChildren());
    render();
    if (old || wait === null) return;
    // Moving quickly through a chain should not start an AI answer at every stop.
    const key = keptKey(), begin = () => { stop = host.explain({ file: facts.file, start: facts.start, end: facts.end, mode, fresh: again }, (e) => {
      if (id !== run) return;
      if (e.ai) state.ai = e.ai;
      if (e.t) state.text += e.t;
      if (e.second) state.second = e.second;
      if (e.noAi) { state.noAi = true; state.busy = false; }
      if (e.error) { state.error = e.error; state.busy = false; }
      if (e.done) { state.busy = false; state.cached = e.cached; state.check = e.check ?? null; state.found = e.found ?? []; if (e.text) state.text = e.text; kept.set(key, { ...state, cached: true }); if (kept.size > 80) kept.delete(kept.keys().next().value); }
      schedule();
    }); };
    if (wait) later = setTimeout(begin, wait); else begin();
  }
  let queued = false;
  function schedule() { if (queued) return; queued = true; setTimeout(() => { queued = false; render(); }, 60); }

  const md = (t) => renderMd(t, { total: facts.total });
  const place = (c, way2 = 'calls') => `<li><button class="link" data-in-file="${esc(c.file)}" data-at="${c.line}" data-how="${way2}">${esc(c.name)}</button> <span class="where">${esc(c.file)}:${c.line}${c.how === 'value' ? ', passes it along' : c.how === 'type' ? ', names it' : ''}${c.checked ? ', <b class="sure" title="Checked by the language tools of your editor">checked</b>' : c.sure === false ? ', likely' : ''}${c.via ? `, through ${esc(c.via)}` : ''}</span></li>`;
  const few = (list, n, title, total = list.length, way2 = 'calls') => list.length ? `<div class="fact"><h4>${title}</h4><ul>${list.slice(0, n).map((c) => place(c, way2)).join('')}</ul>${list.length > n ? `<details><summary>${total - n} more</summary><ul>${list.slice(n).map((c) => place(c, way2)).join('')}</ul></details>` : ''}</div>` : '';

  /** Every place the code can be left. The same lines are marked in the editor. */
  function waysHtml() {
    const w = facts.ways; if (!w?.exits.length) return '';
    const at = (n) => `<button class="link" data-line="${n}">line ${n}</button>`;
    const row = (x) => `<li class="way ${x.kind}">${at(x.line)} ${x.kind === 'error' ? `stops with an error: <code>${esc(x.text)}</code>` : x.kind === 'return' ? `<code>${esc(x.text)}</code>` : esc(x.text)}${x.when ? ` <span class="where">${esc(x.when)}</span>` : ''}</li>`;
    return `<ul class="ways"><li class="way in">${at(w.entry.line)} starts here</li>${w.exits.slice(0, 8).map(row).join('')}</ul>${w.exits.length > 8 ? `<details><summary>${w.exits.length - 8} more</summary><ul class="ways">${w.exits.slice(8).map(row).join('')}</ul></details>` : ''}${w.cut ? '<p class="quiet">This function is long, so later ways out may be missing.</p>' : ''}`;
  }

  function sections() {
    const s = parseSections(state.text), f = facts, out = [];
    const add = (id, title, html) => html && out.push(`<section data-id="${id}"><h3>${title}</h3>${html}</section>`);
    const lead = s['in short'] ? md(s['in short']) : f.plain ? md(f.plain) : f.parsed ? '' : `<p>${esc(f.language)} has no functions to trace, so this explanation relies on the AI.</p>`;
    const simple = mode === 'simple' || mode === 'all';
    if (mode !== 'kid' && lead) out.push(`<div class="lead">${lead}</div>`);
    if (mode === 'kid' && !state.text && f.plain) out.push(`<div class="lead">${md(f.plain)}</div>`);

    if (simple && f.flow && f.flow.nodes.length > 3) out.push(`<div class="go-walk"><button data-do="walk"><svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M4 2v12l10-6z" fill="currentColor"/></svg>Step through it</button><span class="where">${f.ways?.exits.length > 1 ? `${f.ways.exits.length} exits to find` : 'Follow it line by line in your code'}</span></div>`);
    if (mode === 'diagram') pictures(s);
    if (simple) {
      add('does', 'What it does', s['what it does'] && md(s['what it does']));
      const names = (l) => l.map((n) => `<button class="link" data-line="${n.line}"><code>${esc(n.name)}</code></button> <span class="where">line ${n.line}</span>`).join(', ');
      const flow = [f.needs.length ? `<p class="flowline">Uses ${names(f.needs)} from above.</p>` : '', f.changes.length ? `<p class="flowline">Sets ${names(f.changes)}, used further down.</p>` : ''].join('');
      const nobody = f.parsed && f.symbol && !f.calledBy.length && !f.maybeTotal && !f.symbol.isTest && f.symbol.kind !== 'class' && !f.framework?.caller ? `<p class="quiet">${f.tests.length ? 'Only tests call this.' : 'Nothing in this codebase calls it by name.'}${f.symbol.tags.length ? ' Its label suggests a framework does.' : ' It may be an entry point, or unused.'}</p>` : '';
      const seen = [...f.calledBy, ...f.calls], sure = seen.filter((c) => c.checked).length;
      const by = sure ? `<p class="quiet">${sure === seen.length ? 'Every link here was' : `${sure} of ${seen.length} links here were`} checked by your editor.${sure < seen.length ? ' Loupe worked out the rest by reading the code.' : ''}</p>` : '';
      const map = f.symbol && (f.calledBy.length || f.calls.length || f.framework?.caller) ? '<div class="slot" data-slot="map"></div>' : '';
      add('fits', 'Role in the codebase', [callerHtml(f), s['how it fits'] && md(s['how it fits']), flow, map, by, f.symbol ? '' : few(f.calledBy, 4, 'Used by', f.calledByTotal, 'called by'), nobody, f.maybeTotal ? `<details class="maybe"><summary>${f.maybeTotal} ${f.calledBy.length ? 'more ' : ''}${f.maybeTotal === 1 ? 'place calls' : 'places call'} something named <code>${esc(f.symbol.name.split('.').pop())}</code>. Loupe cannot tell if it is this one.</summary><ul>${f.maybe.map((c) => place(c, 'called by')).join('')}</ul></details>` : '', f.selfCall ? `<p>It calls itself on <button class="link" data-line="${f.selfCall}">line ${f.selfCall}</button>.</p>` : '', map && f.calls.length ? `<details><summary>What it relies on, as a list</summary>${few(f.calls, 25, 'Relies on')}</details>` : few(f.calls, 4, 'Relies on'), f.unclear?.length ? `<details class="maybe"><summary>${f.unclear.length} ${f.unclear.length === 1 ? 'call here' : 'calls here'} Loupe cannot follow for certain.</summary><ul>${f.unclear.map((u) => `<li><code>${esc(u.name)}</code> on <button class="link" data-line="${u.at}">line ${u.at}</button> <span class="where">may be ${u.could.map((x) => `${esc(x.name)} (${esc(x.file)}:${x.line})`).join(' or ')}${u.total > u.could.length ? ` or ${u.total - u.could.length} more` : ''}</span></li>`).join('')}</ul></details>` : '', wordsHtml(f)].filter(Boolean).join(''));
      if (f.symbol && (f.calledByTotal || f.testsTotal)) add('chain', 'Call chain', '<div class="slot" data-slot="chain"></div>');
      add('ways', 'Entry and exits', waysHtml());
      add('idea', 'Design intent', s['the idea behind it'] && md(s['the idea behind it']));
      add('risks', 'Risks', risks(s['watch out']));
      add('tests', 'Tests', tests(s.tests));
    }
    if (mode === 'all' && (s['imagine this'] || s['what happens'])) out.push('<h2 class="part">Analogy</h2>');
    if (mode === 'kid' || mode === 'all') {
      add('imagine', 'The comparison', s['imagine this'] && md(s['imagine this']));
      add('happens', 'Step by step', s['what happens'] && md(s['what happens']));
      add('wrong', 'What could go wrong', s['what could go wrong'] && md(s['what could go wrong']));
    }
    if (mode === 'all') { out.push('<h2 class="part">Flow</h2>'); pictures(s); }

    function pictures(sec) {
      const flow = f.diagrams.flow, own = /```mermaid\s*([^]*?)```/.exec(sec.picture ?? '')?.[1];
      if (flow || own) out.push(`<section data-id="flow"><h3>Control flow</h3><div class="slot" data-slot="flow"></div>${flow ? `<p class="under">${flow && sec.labels ? `<button class="link" data-do="labels">${labelsPlain ? 'Show the code in the boxes' : 'Show plain words in the boxes'}</button>` : ''}<span class="where">Drawn from the code itself.${f.flow?.truncated ? ' Long function: the last steps are left out.' : ''}</span></p>` : '<p class="under"><span class="where">Drawn by the AI.</span></p>'}</section>`);
      add('reading', 'Reading the flow', sec['reading the picture'] && md(sec['reading the picture']));
      if (mode === 'diagram' && (f.calledBy.length || f.calls.length || f.framework?.caller)) out.push('<section data-id="fit"><h3>Dependencies</h3><div class="slot" data-slot="map"></div></section>');
      if (!flow && !own && !f.diagrams.fit && !state.busy) out.push('<p class="quiet">There is nothing to draw for this selection. Select a whole function.</p>');
    }
    return out.join('');
  }

  function risks(ai) {
    const notes = new Map();
    const item = (p) => `<li class="risk ${p.severity}"><div><b>${LEVEL[p.severity]}</b> <button class="link" data-line="${p.line}">line ${p.line}</button> <span class="proof">verified by Loupe</span></div><p><strong>${md1(p.title)}.</strong> ${md1(p.why)}</p><p class="fix">${md1(p.fix)}</p>${notes.has(p) ? `<p class="note-ai"><span class="where">In this code, says the AI:</span> ${md1(notes.get(p))}</p>` : ''}</li>`;
    let extra = '', other = '';
    if (ai) {
      const rest = [];
      for (const l of ai.split('\n')) {
        const m = /^\s*[-*]\s*\**\[?(high|medium|low)\]?\**:?\s*(.+)$/i.exec(l);
        // A remark about something the checks already found goes with that finding, not beside it.
        const at = m && /^\W*L(\d+)(?:\s?[-–]\s?L?(\d+))?\W*/.exec(m[2]);
        const same = at && facts.pitfalls.find((p) => p.line >= +at[1] && p.line <= +(at[2] ?? at[1]) && !notes.has(p));
        if (same) notes.set(same, m[2].slice(at[0].length));
        else if (m) extra += `<li class="risk ${m[1].toLowerCase()}"><div><b>${LEVEL[m[1].toLowerCase()]}</b> <span class="proof">AI finding</span></div><p>${md1(m[2])}</p></li>`; else rest.push(l);
      }
      if (!((facts.pitfalls.length || extra) && /^\s*nothing stands out/i.test(rest.join('\n')))) other = md(rest.join('\n').trim());
    }
    const own = facts.pitfalls.map(item);
    for (const x of state.found) extra += `<li class="risk ${x.severity}"><div><b>${LEVEL[x.severity]}</b> <button class="link" data-line="${x.line}">line ${x.line}</button> <span class="proof">AI finding from the second pass</span></div><p>${md1(x.text)}</p></li>`;
    if (state.found.length && /^\s*(<p>)?\s*nothing( else)? stands out[^<]*(<\/p>)?\s*$/i.test(other)) other = '';
    if (state.second === 'busy' && state.busy) other += '<p class="wait"><span class="dot"></span>Taking a second look for mistakes</p>';
    if (!own.length && !extra && !other) return state.busy ? '' : facts.parsed ? '<p class="quiet">The automatic checks found nothing here.</p>' : '';
    return `${own.length || extra ? `<ul class="risks">${own.join('')}${extra}</ul>` : ''}${other}`;
  }
  const md1 = (t) => renderMd(t, { total: facts.total, inline: true });

  function tests(ai) {
    const f = facts;
    if (!f.symbol || f.symbol.kind === 'class' && !f.tests.length || f.isTestFile) return ai ? md(ai) : '';
    const list = f.tests.map((t) => `<li><button class="link" data-file="${esc(t.file)}" data-at="${t.line}">${esc(t.name)}</button> <span class="where">${t.inputs.length ? `tries <code>${esc(t.inputs[0])}</code>${t.inputs.length > 1 ? ` and ${t.inputs.length - 1} more` : ''}` : `may reach it through ${esc(t.via.join(', '))}`}</span></li>`);
    const have = list.length ? `<ul>${list.slice(0, 5).join('')}</ul>${f.testsTotal > 5 ? `<details><summary>${f.testsTotal - 5} more</summary><ul>${list.slice(5).join('')}</ul></details>` : ''}` : f.testsMaybe ? `<p class="none">No test could be tied to this code. Test files have ${f.testsMaybe} ${f.testsMaybe === 1 ? 'call' : 'calls'} to something with this name, so it may still be tested.</p>` : '<p class="none">No test in this codebase reaches this code.</p>';
    const tryIt = !ai && f.edgeCases.length ? `<h4>Try to break it with</h4><ul>${f.edgeCases.map((e) => `<li><code>${esc(e.input)}</code>: ${esc(e.try)}. <span class="where">${esc(e.why)}</span></li>`).join('')}</ul>` : '';
    return have + (ai ? md(ai) : '') + tryIt;
  }

  function status() {
    if (state.error) return `<div class="note bad"><p>${esc(state.error)}</p><button class="link" data-do="again">Try again</button> <button class="link" data-do="ai">Choose another AI</button></div>`;
    if (state.noAi) return `<div class="note"><p>${mode === 'kid' ? 'The analogy needs an AI.' : 'This is what Loupe can tell on its own. Connect an AI for the full story.'}</p><button class="link" data-do="ai">Choose an AI</button></div>`;
    if (state.idle) return '<div class="note"><p>The AI has not explained this one yet.</p><button class="link" data-do="now">Explain it</button></div>';
    if (state.busy && !state.text) return `<div class="note wait" role="status"><span class="dot"></span>${state.ai ? `${esc(state.ai)} is reading the code` : 'Reading the code'}</div>`;
    if (state.second === 'failed') return '<p class="where">The second look for mistakes did not work this time. The rest of the answer is complete.</p>';
    const c = state.text && !state.busy && state.check, n = c ? c.lines + c.places + c.names : 0;
    if (c?.wrong?.length) return `<div class="note doubt"><p><b>Not found in the code.</b> The AI mentions ${c.wrong.length > 1 ? 'things' : 'something'} Loupe cannot find, so be careful with ${c.wrong.length > 1 ? 'those parts' : 'that part'}:</p><ul>${c.wrong.slice(0, 6).map((w) => `<li><code>${esc(w.what.replace(/`/g, ''))}</code>: ${esc(w.why)}</li>`).join('')}</ul></div>`;
    if (n) return `<p class="where checked">Loupe looked up the ${n} line number${n > 1 ? 's' : ''} and names in this answer. All of them exist. Whether the story is right is still yours to judge.</p>`;
    return '';
  }

  function render() {
    if (!facts) return;
    const f = facts;
    const where = f.scope === 'whole' ? `lines ${f.symbol.start} to ${f.symbol.end}` : f.start === f.end ? `line ${f.start}` : `lines ${f.start} to ${f.end}`;
    const title = f.symbol ? esc(f.symbol.name) : esc(f.file.split('/').pop());
    if (!el.querySelector('.v-body')) el.innerHTML = '<header class="v-head"><h2></h2><p></p></header><div class="v-modes" role="group" aria-label="How to explain it"></div><div class="v-body" tabindex="-1"></div><footer class="v-foot"></footer>';
    set('.v-head h2', title);
    set('.v-head p', f.scope === 'whole' ? where : f.symbol ? `${where}, inside it` : where);
    set('.v-modes', Object.entries(MODE_NAMES).map(([k, n]) => `<button data-do="mode" data-mode="${k}" aria-pressed="${k === mode}">${n}</button>`).join(''));
    // Keep drawn pictures alive while text streams in around them.
    const keep = {};
    el.querySelectorAll('.slot').forEach((s) => { if (s.firstChild) keep[s.dataset.slot] = s.firstChild; });
    const body = el.querySelector('.v-body'), top = body.scrollTop;
    body.innerHTML = sections() + status();
    el.querySelectorAll('.slot').forEach((s) => { if (keep[s.dataset.slot]) s.append(keep[s.dataset.slot]); });
    body.scrollTop = top;
    set('.v-foot', `<button class="solid" data-do="copy">Copy</button><button class="link" data-do="ask">Ask about this</button>${state.busy ? '<button class="link" data-do="stop">Stop</button>' : state.text ? '<button class="link" data-do="again">Regenerate</button>' : ''}<span class="where">${state.text && state.ai ? `Written by ${esc(state.ai)}${state.cached ? ', saved from before' : ''}. Check anything important.` : ''}</span>`);
    if (mode === 'diagram' || mode === 'all') draw();
    const spot = el.querySelector('[data-slot=map]');
    if (spot && mapped !== facts) { mapped = facts; spot.replaceChildren(document.createElement('div')); drawMap(spot.firstChild, facts, { way, inspect, why: pop.why, chain: () => el.querySelector('[data-slot=chain]')?.scrollIntoView({ block: 'center', behavior: 'smooth' }) }); way = 0; }
    const ch = el.querySelector('[data-slot=chain]');
    if (ch && (chained !== keptKey() || !ch.firstChild)) { chained = keptKey(); chainOff?.(); const d = document.createElement('div'); ch.replaceChildren(d); chainOff = drawChain(d, facts, { callers: host.callers, inspect, goto: (file, line) => host.goto(file, line, line), why: pop.why }); }
    chat.mount();
  }
  function set(q, html) { const n = el.querySelector(q); if (n.__h !== html) { n.innerHTML = html; n.__h = html; } }

  function labels() {
    const s = parseSections(state.text).labels, map = {};
    if (s && !state.busy) for (const m of s.matchAll(/^\W*(N\d+)\W*[:.]\s*(.+)$/gm)) map[m[1]] = m[2].replace(/[*`"]/g, '').trim();
    return map;
  }

  async function draw() {
    const f = facts, id = run, map = labelsPlain ? labels() : {};
    const own = !state.busy && /```mermaid\s*([^]*?)```/.exec(parseSections(state.text).picture ?? '')?.[1];
    const want = JSON.stringify([f.file, f.start, f.end, map, own]);
    if (want === drawn) return;
    drawn = want;
    const { drawInto } = await import('./draw.js');
    if (id !== run) return;
    const flow = f.diagrams.flow ? relabel(f.diagrams.flow, map) : own;
    const slot = (n) => () => el.querySelector(`[data-slot="${n}"]`);
    if (f.diagrams.flow && f.flow) walk ??= createWalk(f.flow, { ways: f.ways, shape: f.shape, ask: (line) => chat.open({ line }), code: (a, b) => (f.code ?? '').split('\n').slice(Math.max(0, a - f.start), Math.min(b, a + 11) - f.start + 1).join('\n').replace(/^\n+/, ''), at: (n, moved) => { if (!n) host.walk?.(null); else if (n.line && moved) host.walk?.({ file: f.file, start: n.line, end: n.kind === 'start' ? n.line : Math.min(n.end ?? n.line, n.line + 30), kind: n.kind, text: n.text }); } });
    if (flow) await drawInto(slot('flow'), flow, 'How this code runs, step by step', f.diagrams.flow ? walk : null);
    if (walkSoon && walk && id === run) { walkSoon = false; el.querySelector('[data-slot=flow]')?.scrollIntoView({ block: 'start' }); walk.play(); }
  }

  function asText() {
    const f = facts, s = parseSections(state.text), o = [];
    const where = f.scope === 'whole' ? `${f.symbol.start}-${f.symbol.end}` : f.start === f.end ? f.start : `${f.start}-${f.end}`;
    o.push(`# ${f.symbol?.name ?? f.file.split('/').pop()}`, `${f.file}:${where}`);
    if (!s['in short'] && f.plain) o.push(f.plain);
    for (const [t, b] of Object.entries(s)) if (!['labels', 'picture'].includes(t)) o.push(`## ${t[0].toUpperCase()}${t.slice(1)}\n${b}`);
    if (mode !== 'kid') {
      if (f.pitfalls.length) o.push(`## Confirmed by checks\n${f.pitfalls.map((p) => `- [${p.severity}] line ${p.line}: ${p.title}. ${p.why} ${p.fix}`).join('\n')}`);
      if (f.calledBy.length) o.push(`## Used by\n${f.calledBy.map((c) => `- ${c.name} (${c.file}:${c.line})`).join('\n')}`);
      if (f.symbol && !f.isTestFile) o.push(`## Tests found\n${f.tests.map((t) => `- ${t.name} (${t.file}:${t.line})`).join('\n') || 'None.'}`);
      if (!s.tests && f.edgeCases.length) o.push(`## Try to break it with\n${f.edgeCases.map((e) => `- ${e.input}: ${e.try} (${e.why})`).join('\n')}`);
    }
    if ((mode === 'diagram' || mode === 'all') && f.diagrams.flow) o.push(`## Picture\n\`\`\`mermaid\n${relabel(f.diagrams.flow, labelsPlain ? labels() : {})}\n\`\`\``);
    return o.join('\n\n');
  }

  return {
    update(f) { if (!facts || f.file !== facts.file || f.start !== facts.start || f.end !== facts.end) return; facts = f; schedule(); }, // better facts came in; the words stay
    /** wait: how long to hold the AI back, null for not at all until asked. */
    show(f, m, { wait = 0 } = {}) { const same = facts && f.file === facts.file && f.symbol?.id === facts.symbol?.id; facts = f; if (!same) chat.moved(); pop.close(); if (m) mode = m; el.querySelector('.v-body')?.scrollTo(0, 0); start(false, wait); },
    /** The theme changed: pictures carry their colours, so they are drawn again. */
    recolor() { if (facts) { drawn = ''; render(); } },
    ask(what) { render(); chat.open(what); },
    close() { stop?.(); clearTimeout(later); chat.moved(); pop.close(); chainOff?.(); chained = null; walk?.stop(); walk = null; run++; facts = null; },
    get facts() { return facts; }, get mode() { return mode; }, asText,
  };
}

/** Swap the text inside the boxes for plain words. The shape and arrows stay as they are in the code. */
export function relabel(src, map) {
  return src.replace(/^( {2}(N\d+)(?:\(\[|\{\{|\[\[|\[)")([^]*?)("(?:\]\)|\}\}|\]\]|\]))$/gm, (all, a, id, old, z) => map[id] ? a + map[id].replace(/&/g, '&amp;').replace(/#/g, '&num;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;') + z : all);
}
