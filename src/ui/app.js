import hljs from 'highlight.js/lib/common';
import dos from 'highlight.js/lib/languages/dos';
import powershell from 'highlight.js/lib/languages/powershell';
import groovy from 'highlight.js/lib/languages/groovy';
import { createView } from './view.js';
import { renderOverview } from './overview.js';
import { esc, renderMd } from './md.js';
hljs.registerLanguage('dos', dos); hljs.registerLanguage('powershell', powershell); hljs.registerLanguage('groovy', groovy);

const $ = (q) => document.querySelector(q);
const hash = new URLSearchParams(location.hash.slice(1));
const store = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch { /* private window */ } } };
const KEY = hash.get('k') ?? '';

async function api(name, body = {}) {
  let r;
  try { r = await fetch(`/api/${name}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-loupe-key': KEY }, body: JSON.stringify(body) }); } catch { throw new Error('Loupe has stopped. Start it again from its window.'); }
  const j = await r.json();
  if (!r.ok) throw new Error(j.error);
  return j;
}
function stream(body, on) {
  const ac = new AbortController();
  (async () => {
    try {
      const r = await fetch('/api/explain', { method: 'POST', headers: { 'content-type': 'application/json', 'x-loupe-key': KEY }, body: JSON.stringify(body), signal: ac.signal });
      if (!r.ok) throw new Error((await r.json()).error);
      const rd = r.body.pipeThrough(new TextDecoderStream()).getReader();
      let buf = '';
      for (;;) { const { value, done } = await rd.read(); if (done) break; buf += value; const l = buf.split('\n'); buf = l.pop(); for (const x of l) if (x) on(JSON.parse(x)); }
    } catch (e) { if (!ac.signal.aborted) on({ error: e instanceof TypeError ? 'Loupe has stopped. Start it again from its window.' : e.message }); }
  })();
  return () => ac.abort();
}

const S = { root: null, files: [], cur: null, lines: [], html: [], a: 0, b: 0, open: new Set(), docked: store.get('docked') === '1' };
let reqId = 0;

/* ---------- card ---------- */
const card = $('#card');
const view = createView(card, {
  explain: stream, copy: copyText, chooseAi: () => openAi(),
  goto: (f, a, b) => go(f, a, b, false), onMode: (m) => store.set('mode', m),
});
async function copyText(t) {
  try { await navigator.clipboard.writeText(t); } catch {
    const x = document.createElement('textarea'); x.value = t; x.style.position = 'fixed'; document.body.append(x); x.select(); const ok = document.execCommand('copy'); x.remove(); if (!ok) throw new Error('copy');
  }
}
const tools = document.createElement('div');
tools.className = 'card-tools';
tools.innerHTML = '<button class="link" id="dock"></button><button class="link" id="shut">Close</button>';
function setDock(on) { S.docked = on; store.set('docked', on ? '1' : '0'); document.body.classList.toggle('docked', on && !card.hidden); $('#dock').textContent = on ? 'Float' : 'Dock'; if (!card.hidden) placeCard(); }
function closeCard() { card.hidden = true; view.close(); document.body.classList.remove('docked'); }
card.append(tools);
tools.querySelector('#dock').onclick = () => setDock(!S.docked);
tools.querySelector('#shut').onclick = () => { closeCard(); $('#code').focus({ preventScroll: true }); };

function placeCard() {
  if (S.docked) { card.style.cssText = ''; return; }
  const main = $('main').getBoundingClientRect(), row = lineEl(S.a)?.getBoundingClientRect();
  const w = card.offsetWidth, side = $('#stage').getBoundingClientRect().left - main.left;
  const left = Math.max(side + 90, main.width - w - 28);
  const top = Math.max(12, Math.min((row?.top ?? main.top) - main.top - 10, main.height - 690));
  card.style.left = `${left}px`; card.style.top = `${top}px`; card.style.maxHeight = `${main.height - top - 12}px`;
}
addEventListener('resize', () => { if (!card.hidden) placeCard(); });
card.addEventListener('pointerdown', (e) => {
  if (S.docked || !e.target.closest('.v-head') || innerWidth <= 860) return;
  const x = e.clientX - card.offsetLeft, y = e.clientY - card.offsetTop, main = $('main');
  const mv = (m) => { card.style.left = `${Math.min(Math.max(-card.offsetWidth + 120, m.clientX - x), main.clientWidth - 80)}px`; const t = Math.min(Math.max(0, m.clientY - y), main.clientHeight - 60); card.style.top = `${t}px`; };
  const up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); };
  addEventListener('pointermove', mv); addEventListener('pointerup', up); e.preventDefault();
});

async function explain() {
  if (!S.cur) return;
  const id = ++reqId;
  hideLens();
  try {
    const f = await api('facts', { file: S.cur, start: S.a, end: S.b });
    if (id !== reqId) return;
    const was = card.hidden;
    card.hidden = false;
    if (f.scope === 'whole') { paint(f.symbol.start, f.symbol.end); }
    view.show(f, view.facts ? undefined : store.get('mode') ?? 'simple');
    if (!card.contains(tools)) card.append(tools);
    document.body.classList.toggle('docked', S.docked);
    if (was) placeCard();
  } catch (e) { say(e.message); }
}

/* ---------- code ---------- */
const code = $('#code');
const lineEl = (n) => code.children[n - 1];

function splitHighlighted(html) {
  const open = [];
  return html.split('\n').map((l) => {
    const pre = open.join('');
    for (const m of l.matchAll(/<span[^>]*>|<\/span>/g)) if (m[0] === '</span>') open.pop(); else open.push(m[0]);
    return pre + l + '</span>'.repeat(open.length);
  });
}
async function openFile(file, keepPage) {
  const f = await api('file', { file });
  S.cur = f.file; S.stamp = f.stamp; S.text = f.text; S.lines = f.text.split('\n'); S.facts = new Map();
  let html;
  try { html = hljs.getLanguage(f.hljs) && f.text.length < 400000 ? hljs.highlight(f.text, { language: f.hljs, ignoreIllegals: true }).value : esc(f.text); } catch { html = esc(f.text); }
  S.html = splitHighlighted(html);
  const risk = new Map(), rank = { high: 3, medium: 2, low: 1 };
  for (const p of f.pitfalls) if ((rank[risk.get(p.line)?.severity] ?? 0) < rank[p.severity]) risk.set(p.line, p);
  code.innerHTML = S.html.map((h, i) => { const r = risk.get(i + 1); return `<div class="ln" data-n="${i + 1}"><span class="no"${r ? ` data-risk="${r.severity}" title="${esc(r.title)}"` : ''}>${i + 1}</span><span class="tx">${h || ' '}</span></div>`; }).join('');
  const hard = f.pitfalls.filter((p) => p.severity !== 'low').length;
  $('#where').innerHTML = `<b>${esc(f.file)}</b>, ${S.lines.length} lines${hard ? `, ${hard} thing${hard > 1 ? 's' : ''} to watch out for` : ''}`;
  if (!keepPage) showPage(null);
  S.a = S.b = 0;
  markTree();
}
function paint(a = S.a, b = S.b) { for (const e of code.querySelectorAll('.ln.on')) e.classList.remove('on'); for (let i = a; i && i <= b; i++) lineEl(i)?.classList.add('on'); }
function pick(a, b = a, run = true) { S.a = Math.max(1, Math.min(a, b)); S.b = Math.min(S.lines.length, Math.max(a, b)); paint(); clearTimeout(pick.t); if (run) pick.t = setTimeout(explain, 160); }
async function go(file, a, b = a, run = true) {
  try {
    if (file !== S.cur || !$('#page').hidden) await openFile(file);
    if (a) { pick(a, Math.min(b || a, 1e9), run); scrollTo(a); }
  } catch (e) { say(e.message); }
}
function scrollTo(n) { const top = (n - 1) * 21; if (top < code.scrollTop + 40 || top > code.scrollTop + code.clientHeight - 90) code.scrollTop = Math.max(0, top - code.clientHeight * 0.28); }

let anchor = 0;
code.addEventListener('mousedown', (e) => {
  if (e.button) return;
  const n = +e.target.closest('.ln')?.dataset.n;
  if (!n) return;
  if (e.shiftKey && S.a) { e.preventDefault(); anchor = 0; return pick(S.a, n); }
  anchor = n; document.body.classList.add('dragging');
});
addEventListener('mousemove', (e) => { if (anchor && document.body.classList.contains('dragging')) { hideLens(); if (e.target.closest?.('.no')) { const n = +e.target.closest('.ln').dataset.n; pick(anchor, n, false); } } });
addEventListener('mouseup', () => {
  if (!anchor) return;
  const from = anchor; anchor = 0;
  document.body.classList.remove('dragging');
  const s = getSelection();
  if (!s.isCollapsed && code.contains(s.anchorNode) && code.contains(s.focusNode)) {
    const r = s.getRangeAt(0), n = (x) => +(x.nodeType === 1 ? x : x.parentElement).closest('.ln')?.dataset.n;
    const a = n(r.startContainer); let b = n(r.endContainer);
    // A drag that ends at the very start of the next line does not include that line.
    if (a && b > a) { const t = document.createRange(); t.setStart(lineEl(b), 0); t.setEnd(r.endContainer, r.endOffset); if (!t.toString().replace(/^\d+/, '')) b--; }
    if (a && b) return pick(a, b);
  }
  if (S.a && S.b > S.a && from >= S.a && from <= S.b && (from === S.a || from === S.b) && code.querySelector('.no:hover')) return pick(S.a, S.b);
  pick(from);
});
code.addEventListener('keydown', (e) => {
  if (!S.cur) return;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    const d = e.key === 'ArrowDown' ? 1 : -1; e.preventDefault(); hideLens();
    if (e.shiftKey && S.a) { S.head = Math.min(S.lines.length, Math.max(1, (S.head ?? S.b) + d)); S.tail ??= S.a; pick(S.tail, S.head, false); } else { const n = Math.min(S.lines.length, Math.max(1, (S.a || 0) + d)); S.head = S.tail = n; pick(n, n, false); }
    scrollTo(S.head);
  }
  if (e.key === 'Enter') { e.preventDefault(); explain(); }
});
addEventListener('keydown', (e) => { if (e.key === 'Escape' && !card.hidden && !document.querySelector('dialog[open]') && !card.querySelector('figure.big')) closeCard(); });

/* ---------- lens ---------- */
const lens = $('#lens'), glass = $('#glass-in'), saying = $('#lens-say'), Z = 1.75;
let lensLine = 0, sayTimer;
function hideLens() { lens.hidden = true; lensLine = 0; clearTimeout(sayTimer); }
const lensOn = $('#lens-on');
lensOn.checked = store.get('lens') !== '0';
const syncLens = () => { document.body.classList.toggle('lens', lensOn.checked); store.set('lens', lensOn.checked ? '1' : '0'); if (!lensOn.checked) hideLens(); };
lensOn.onchange = syncLens; syncLens();
code.addEventListener('mousemove', (e) => {
  if (!lensOn.checked || e.buttons) return;
  const row = e.target.closest('.ln');
  if (!row || e.target.closest('.no')) return hideLens();
  const n = +row.dataset.n, tx = row.lastElementChild.getBoundingClientRect();
  lens.hidden = false;
  lens.style.transform = `translate(${e.clientX}px, ${e.clientY}px)`;
  lens.classList.toggle('flip', e.clientY > innerHeight - 190);
  if (n !== lensLine) {
    lensLine = n;
    const from = Math.max(1, n - 3);
    glass.dataset.from = from;
    glass.innerHTML = S.html.slice(from - 1, n + 3).map((h, i) => `<div class="${from + i === n ? 'mid' : ''}">${h || ' '}</div>`).join('');
    speak(n);
  }
  const x = e.clientX - tx.left, y = (n - glass.dataset.from) * 21 + (e.clientY - tx.top);
  glass.style.transform = `translate(${127 - x * Z}px, ${61 - y * Z}px) scale(${Z})`;
});
code.addEventListener('mouseleave', hideLens);
code.addEventListener('scroll', hideLens, { passive: true });
function speak(n) {
  clearTimeout(sayTimer);
  const put = (t) => { saying.innerHTML = t ? `<span>${renderMd(t, { inline: true })}</span>` : ''; };
  if (S.facts.has(n)) return put(S.facts.get(n));
  put('');
  if (!S.lines[n - 1]?.trim()) return;
  sayTimer = setTimeout(async () => {
    const file = S.cur, cache = S.facts;
    try {
      const f = await api('facts', { file, start: n, end: n });
      const p = f.pitfalls.find((x) => x.line === n && x.severity !== 'low');
      cache.set(n, (f.plain ?? '') + (p ? ` **Watch out: ${p.title.toLowerCase()}.**` : ''));
      if (lensLine === n && file === S.cur) put(cache.get(n));
    } catch { /* the lens stays silent */ }
  }, 90);
}

/* ---------- files ---------- */
function buildTree() {
  const root = {};
  for (const f of S.files) { let d = root; const p = f.split('/'); p.slice(0, -1).forEach((x) => { d = d[`/${x}`] ??= {}; }); d[p.at(-1)] = f; }
  const draw = (d, base) => Object.keys(d).sort((a, b) => (b[0] === '/') - (a[0] === '/') || a.localeCompare(b)).map((k) => {
    if (k[0] !== '/') return `<button role="treeitem" data-f="${esc(d[k])}" title="${esc(d[k])}">${esc(k)}</button>`;
    let name = k.slice(1), node = d[k], full = `${base}${name}`;
    for (let only = Object.keys(node); only.length === 1 && only[0][0] === '/'; only = Object.keys(node)) { name += only[0]; full += only[0]; node = node[only[0]]; }
    const o = S.open.has(full);
    return `<button role="treeitem" class="dir" data-d="${esc(full)}" aria-expanded="${o}" title="${esc(full)}">${esc(name)}</button>${o ? `<div class="kids" role="group">${draw(node, `${full}/`)}</div>` : ''}`;
  }).join('');
  const q = $('#search').value.trim().toLowerCase();
  if (q) { const hit = S.files.filter((f) => f.toLowerCase().includes(q)).slice(0, 80); $('#tree').innerHTML = hit.map((f) => `<button role="treeitem" data-f="${esc(f)}" title="${esc(f)}">${esc(f.split('/').slice(-2).join('/'))}</button>`).join('') || '<div class="msg">No file has that in its name.</div>'; } else $('#tree').innerHTML = draw(root, '');
  markTree();
}
function markTree() { for (const b of document.querySelectorAll('#tree [data-f]')) b.setAttribute('aria-current', b.dataset.f === S.cur); }
$('#tree').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.d) { S.open.has(b.dataset.d) ? S.open.delete(b.dataset.d) : S.open.add(b.dataset.d); buildTree(); } else { closeCard(); go(b.dataset.f); } };
$('#search').oninput = buildTree;

/* ---------- pages ---------- */
let pageStop;
function showPage(html) {
  pageStop?.(); pageStop = null;
  const on = html !== null;
  $('#page').hidden = !on; code.hidden = on; $('#where').hidden = on;
  if (on) { hideLens(); closeCard(); $('#page').innerHTML = `<div class="inner view">${html}</div>`; $('#page').scrollTop = 0; }
}
const say = (t) => showPage(`<h2>That did not work</h2><p>${esc(t)}</p>`);
$('#page').addEventListener('click', (e) => {
  const b = e.target.closest('[data-file],[data-act],[data-do=big]');
  if (!b) return;
  if (b.dataset.file) go(b.dataset.file, +b.dataset.at, +(b.dataset.to || b.dataset.at));
  else if (b.dataset.do) b.closest('figure').classList.toggle('big'); else ({ open: openFolder, paste: openPaste, ai: openAi })[b.dataset.act]();
});
function welcome() {
  showPage(`<h2>Point at code and read what it means</h2><ol class="how"><li>Open a project folder, or paste some code.</li><li>Move the magnifying glass over any line to see what it does.</li><li>Click a line, or drag over several, for the full explanation: how it fits, what could break, and what the tests miss.</li></ol><button class="open" data-act="open">Open a folder</button><button class="open" data-act="paste">Paste code</button>`);
}
function projectHome() {
  showPage(`<h2>${esc(S.name)}</h2><p>Pick a file on the left, then point at a line. Click a line or drag over several to have them explained.</p><p>New here? Start with <strong>Whole project</strong> above. Reviewing someone's work, or an AI's? Use <strong>What changed</strong>.</p>`);
}
$('#b-overview').onclick = async () => {
  if (!S.root) return welcome();
  showPage('<p class="wait"><span class="dot"></span>Reading the whole project</p>');
  let v; try { v = await api('overview'); } catch (e) { return say(e.message); }
  showPage('');
  pageStop = renderOverview($('#page .inner'), v, (on) => stream({ overview: true, mode: store.get('mode') === 'kid' ? 'kid' : 'simple' }, on));
};

/* ---------- review ---------- */
const paneMode = (r) => { $('#files-pane').hidden = r; $('#review-pane').hidden = !r; $('#b-review').setAttribute('aria-pressed', r); };
$('#b-review').onclick = () => { if (!S.root) return welcome(); if (!$('#review-pane').hidden) return paneMode(false); paneMode(true); loadReview(''); };
async function loadReview(base) {
  const p = $('#review-pane');
  p.innerHTML = `<form><input name="base" placeholder="Compare with a branch" aria-label="Compare with a branch" value="${esc(base)}"><button>Compare</button></form><div class="msg">Looking at the changes</div>`;
  p.querySelector('form').onsubmit = (e) => { e.preventDefault(); loadReview(e.target.base.value.trim()); };
  const out = p.lastElementChild;
  try {
    const r = await api('review', { base });
    const k = (i) => `done:${S.root}:${base}:${i.file}:${i.name}:${i.end - i.start}`;
    out.className = '';
    out.innerHTML = (r.items.length ? `<p class="msg">${base ? `Changed since ${esc(base)}` : 'Not committed yet'}. Riskiest first. Tick what you have read.</p>` : `<p class="msg">${r.other.length ? 'No functions changed.' : base ? 'Nothing is different from that branch.' : 'Everything is committed. Type a branch above, such as main, to compare.'}</p>`)
      + r.items.map((i, n) => `<div class="change ${store.get(k(i)) ? 'done' : ''}"><input type="checkbox" data-n="${n}" aria-label="Mark ${esc(i.name)} as read" ${store.get(k(i)) ? 'checked' : ''}><button data-n="${n}"><b>${esc(i.name)}</b><small>${i.level === 'low' ? '' : `<span class="lv ${i.level}">${i.level === 'high' ? 'High risk' : 'Medium risk'}</span>, `}${esc(i.reasons.join(', ') || 'small change')}</small><small>${esc(i.file)}</small></button></div>`).join('')
      + (r.other.length ? `<p class="msg">Other changed files</p>${r.other.map((o) => `<div class="change"><button data-o="${esc(o.file)}"><small>${esc(o.file)}</small></button></div>`).join('')}` : '');
    out.onclick = (e) => {
      const t = e.target.closest('[data-n],[data-o]'); if (!t) return;
      if (t.dataset.o) return go(t.dataset.o);
      const i = r.items[t.dataset.n];
      if (t.type === 'checkbox') { store.set(k(i), t.checked ? '1' : ''); t.closest('.change').classList.toggle('done', t.checked); } else go(i.file, i.start, i.end);
    };
  } catch (e) { out.className = 'msg'; out.textContent = e.message; }
}

/* ---------- dialogs ---------- */
function dialog(id, submit) {
  const d = $(id), err = d.querySelector('.err');
  err.textContent = '';
  d.querySelector('form').onsubmit = async (e) => { if (e.submitter?.value === 'cancel') return; e.preventDefault(); const b = d.querySelector('.solid'); b.disabled = true; try { await submit(); d.close(); } catch (x) { err.textContent = x.message; } b.disabled = false; };
  d.showModal();
}
async function openFolder() {
  const s = await api('state').catch(() => ({ recent: [] }));
  $('#recent').innerHTML = s.recent.length ? `<label>Opened before</label>${s.recent.map((r) => `<button type="button" data-p="${esc(r)}">${esc(r)}</button>`).join('')}` : '';
  $('#recent').onclick = (e) => { const p = e.target.dataset.p; if (p) { $('#path').value = p; $('#do-open').click(); } };
  dialog('#d-open', async () => { if (!$('#path').value.trim()) throw new Error('Paste a folder path first.'); await api('open', { path: $('#path').value }); await loadProject(); });
}
function openPaste() { dialog('#d-paste', async () => { const r = await api('paste', { text: $('#paste-text').value, language: $('#paste-lang').value }); if (!S.root) S.name = 'Pasted code'; S.cur = null; paneMode(false); await openFile(r.file); $('#where').innerHTML = `<b>Pasted code</b>, ${S.lines.length} lines`; pick(1, S.lines.length); }); }
$('#folder').onclick = openFolder; $('#b-paste').onclick = openPaste; $('#b-ai').onclick = () => openAi();
async function refreshAi(d) { d ??= await api('ai'); $('#b-ai').textContent = d.current ? `AI: ${d.current.label}` : 'Choose an AI'; return d; }
async function openAi() {
  let d; try { d = await refreshAi(await api('ai', { refresh: true })); } catch (e) { return say(e.message); }
  const row = (id, label, note, on) => `<label class="ai"><input type="radio" name="ai" value="${id}" ${d.choice === id ? 'checked' : ''}><span>${esc(label)}${on ? ' <em>ready</em>' : ''}</span><small>${esc(note)}</small></label>`;
  $('#ai-list').innerHTML = row('auto', 'Pick for me', d.current ? `Right now that is ${d.current.label}.` : 'Uses the first one below that is ready.') + d.list.map((p) => row(p.id, p.label, p.note, p.available)).join('') + row('none', 'No AI', 'Only what Loupe can work out by itself.');
  const more = () => {
    const p = d.list.find((x) => x.id === $('#ai-list input:checked')?.value);
    $('#ai-more').innerHTML = p ? `${p.hasUrl ? `<label for="ai-url">Address</label><input id="ai-url" value="${esc(d.openaiUrl)}" placeholder="https://api.openai.com/v1">` : ''}<label for="ai-model">Model</label><input id="ai-model" value="${esc(p.model)}" placeholder="${p.id === 'ollama' ? 'Best one installed' : 'Model name'}" spellcheck="false">${p.needsKey ? `<label for="ai-key">Key${p.hasKey ? ' (one is saved; leave empty to keep it)' : ''}</label><input id="ai-key" type="password" autocomplete="off"><p class="where">Saved in a settings file on this computer, and sent only to this AI.</p>` : ''}` : '';
  };
  $('#ai-list').onchange = more; more();
  dialog('#d-ai', async () => {
    const id = $('#ai-list input:checked')?.value ?? 'auto';
    const n = await api('saveAi', { provider: id, model: $('#ai-model')?.value.trim(), apiKey: $('#ai-key')?.value.trim() || undefined, url: $('#ai-url')?.value.trim() });
    const p = n.list.find((x) => x.id === id);
    if (p && !p.available) throw new Error(p.needsKey && !p.hasKey && !p.hasUrl ? 'Paste a key for it first.' : p.hasUrl ? 'Fill in the address and the model.' : `${p.label} was not found on this computer.`);
    refreshAi(n);
    if (!card.hidden && view.facts) view.show(view.facts);
  });
}

/* ---------- start ---------- */
async function loadProject() {
  closeCard(); paneMode(false);
  S.cur = null; S.open.clear(); $('#search').value = '';
  let s = await api('state');
  S.root = s.root; S.name = s.name;
  $('#folder').textContent = s.name ?? 'Open a folder'; $('#folder').title = s.root ?? '';
  document.title = s.name ? `${s.name} in Loupe` : 'Loupe';
  if (!s.root) return welcome();
  while (s.busy) { showPage(`<p class="wait"><span class="dot"></span>Reading ${esc(s.name)}${s.progress[1] ? `, ${s.progress[0]} of ${s.progress[1]} files` : ''}</p>`); await new Promise((r) => setTimeout(r, 200)); s = await api('state'); }
  S.files = (await api('files')).files;
  buildTree(); projectHome();
  if (!S.files.length) showPage(`<h2>No code found</h2><p>${esc(s.root)} has no files Loupe can read. Open the folder that holds the source code.</p><button class="open" data-act="open">Open another folder</button>`);
}
// Follow edits made in your editor.
setInterval(async () => {
  if (document.hidden || !S.cur || code.hidden || anchor) return;
  const file = S.cur;
  try { const { stamp } = await api('stamp', { file }); if (file === S.cur && stamp !== S.stamp) { const t = code.scrollTop, [a, b] = [S.a, S.b]; await openFile(file, true); code.scrollTop = t; if (a) pick(a, b, !card.hidden); } } catch { /* next time */ }
}, 1500);

(async () => {
  setDock(S.docked);
  try {
    await loadProject(); await refreshAi();
    const at = /^(.*?)(?::(\d+)(?:-(\d+))?)?$/.exec(hash.get('at') ?? '');
    if (at?.[1]) { let f = at[1]; if (!S.files.includes(f)) f = S.files.find((x) => f.endsWith(`/${x}`)) ?? f; go(f, +at[2] || 0, +at[3] || +at[2]); }
  } catch (e) { say(e.message); }
})();
