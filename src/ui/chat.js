// Ask about one line, one remark or the whole function. A small icon follows the mouse over the explanation;
// the chat then takes the place of the explanation, and one click brings that back.
import { renderMd, esc } from './md.js';

const svg = (d, size = 16, w = 1.7) => `<svg viewBox="0 0 18 18" width="${size}" height="${size}" aria-hidden="true"><path d="${d}" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"/></svg>`;
const D = { bubble: 'M3 3.5h12v8.5H8.5L5 15v-3H3z', back: 'M11 4L6 9l5 5', send: 'M9 15V3.5M4 8.5l5-5 5 5', fresh: 'M9 4v10M4 9h10', out: 'M7 4H4v10h10v-3M10 4h4v4M14 4L8.5 9.5', copy: 'M6.5 6.5h8v8h-8zM11.5 6.5v-3h-8v8h3', win: 'M3 6h9v9H3zM7 6V3h8v8h-3', down: 'M5 7l4 4 4-4', again: 'M14 9a5 5 0 1 1-1.5-3.6M14 3v3h-3' };
const LENS = '<svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true"><circle cx="8.3" cy="8.3" r="5.3" fill="none" stroke="var(--brass)" stroke-width="2.4"/><path d="M12.4 12.4l5 5" stroke="var(--brass)" stroke-width="3.2" stroke-linecap="round"/></svg>';
export const talks = new Map(); // one conversation per function, for as long as the page is open

const WORDS = new Set('abstract and as async await bool boolean break case catch char class const continue def default del do double elif else enum except export extends false final finally float fn for from func function go if implements import in instanceof int interface is lambda let long match mut new nil none None not null or override package pass private protected public raise return self static string struct super switch this throw throws True False true try type typeof undefined val var void when while with yield'.split(' '));
/** Light colouring for short pieces of code in any language. */
export function paint(code) {
  return code.replace(/(\/\/[^\n]*|(?<![\w&])#(?!\w+\()[^\n]*|\/\*[^]*?\*\/)|("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`)|(@\w[\w.]*)|\b(\d[\w.]*)\b|([A-Za-z_]\w*)(\s*\()?|[&<>]/g, (m, c, s, at, num, w, call) => c ? `<i class="c">${esc(c)}</i>` : s ? `<i class="s">${esc(s)}</i>` : at ? `<i class="a">${esc(at)}</i>` : num ? `<i class="n">${esc(num)}</i>` : w ? `${WORDS.has(w) ? `<i class="k">${w}</i>` : call ? `<i class="f">${w}</i>` : /^[A-Z]/.test(w) ? `<i class="t">${w}</i>` : w}${call ?? ''}` : esc(m));
}

/** host: { chat(req, on) -> stop, starters(req), copy(text), handover?(text) }. facts() gives what is on the card now. */
export function createChat(el, host, facts) {
  let about = {}, talk = null, stop = null, live = null, who = '', place = 0, ai = null, models = null, menu = '';
  const box = document.createElement('section'); box.className = 'chat'; box.hidden = true; box.setAttribute('aria-label', 'Chat about this code');
  const dot = document.createElement('button'); dot.className = 'ask-dot'; dot.hidden = true; dot.innerHTML = svg(D.bubble, 15, 1.9); dot.title = 'Ask about this'; dot.setAttribute('aria-label', 'Ask about this');
  el.append(dot);
  let over = null;

  /* ---------- the icon: one place per remark, always at the end of its first line ---------- */
  el.addEventListener('mouseover', (e) => {
    if (dot.contains(e.target)) return;
    const b = el.querySelector('.v-body'), t = e.target.closest('.v-body :is(p, li)');
    if (!b?.contains(e.target)) return hide();
    if (!t || t.closest('.chain, .words, .note, .slot, figure, .wait, .under, .quiet, .outside-in ul') || !t.innerText.trim() || !facts()) return; // between two remarks the icon stays where it is
    const spot = t.closest('.risk') ?? t.closest('li') ?? t; if (spot === over && !dot.hidden) return;
    over = spot;
    const r = spot.getBoundingClientRect(), o = el.getBoundingClientRect(), v = b.getBoundingClientRect();
    dot.hidden = false; dot.style.top = `${Math.max(v.top, r.top) - o.top - 2}px`; dot.style.left = `${Math.min(r.right + 6, v.left + b.clientWidth - 33) - o.left}px`;
  });
  el.addEventListener('mouseleave', () => hide());
  el.addEventListener('scroll', () => hide(), true);
  function hide() { dot.hidden = true; over = null; }
  dot.addEventListener('click', (e) => { e.stopPropagation(); if (!over?.isConnected) return hide(); const n = over.querySelector('[data-line]'); open({ line: n ? +n.dataset.line : null, quote: over.innerText.replace(/\s+/g, ' ').trim().slice(0, 900) }); });

  /* ---------- the talk ---------- */
  const keyOf = (f) => `${f.file}|${f.symbol?.id ?? `${f.start}-${f.end}`}`;
  const key = () => keyOf(facts());
  const short = () => { const f = facts(); return (f.symbol?.name ?? f.file.split('/').pop()).split('.').pop(); };
  async function open(what = {}) {
    hide();
    const f = facts(); if (!f) return;
    if (host.popOut) return host.popOut(f, what); // VS Code: the chat has a tab of its own
    if (talk && talk !== talks.get(key())) halt();
    about = what; talk = talks.get(key()) ?? talks.set(key(), []).get(key());
    if (!box.isConnected) { if (host.tab) el.append(box); else el.querySelector('.v-foot').after(box); }
    if (box.hidden && !host.tab) place = el.querySelector('.v-body').scrollTop;
    box.hidden = false; el.classList.add('talking'); draw();
    box.querySelector('textarea').focus({ preventScroll: true });
    ideas(); if (!ai) refreshAi();
  }
  async function refreshAi() { if (!host.ai) return; try { ai = await host.ai('view', {}); who = ''; models = null; draw(true); } catch { /* the button stays plain */ } }
  const aiName = () => { const c = ai?.current; return c ? `${c.label}${c.modelName && c.label !== c.modelName ? `, ${c.modelName}` : ''}` : ai ? 'No AI chosen' : 'Choose the AI'; };
  /** Another AI from here on. The same choice is used for explanations. */
  async function use(body) { try { ai = await host.ai('save', body); who = ''; if (body.use) { models = null; loadModels(); } } catch (e) { ai = { ...ai, error: String(e.message ?? e) }; } draw(true); }
  async function loadModels() { const c = ai?.current; if (!c || c.id.startsWith('editor:')) return; const l = await host.ai('models', { id: c.id }).catch(() => []); if (ai?.current?.id === c.id) { models = l.map((m) => typeof m === 'string' ? { id: m, name: m } : m); draw(true); } }
  async function ideas() { const at = about, l = await host.starters({ ...req(), talk: undefined }).catch(() => []); if (at === about) { about.ideas = l; if (!live) draw(true); } }
  const req = () => { const f = facts(); return { file: f.file, start: f.start, end: f.end, line: about.line ?? undefined, quote: about.quote, word: about.word }; };
  function halt() { stop?.(); stop = null; if (live) { live.stopped = true; live.busy = false; live = null; } }
  function send(text) {
    text = text.trim(); if (!text || live) return;
    talk.push({ me: true, text, on: chip() });
    const mine = talk, a = { text: '', busy: true }; mine.push(a); live = a;
    let queued = false; const soon = () => { if (queued) return; queued = true; setTimeout(() => { queued = false; if (mine === talk) draw(true); }, 70); };
    stop = host.chat({ ...req(), chat: true, talk: mine.slice(0, -1).filter((m) => !m.failed && (m.me || m.text)).map(({ me, text: t }) => ({ me, text: t })) }, (e) => {
      if (live !== a) return;
      if (e.ai) who = a.who = e.ai;
      if (e.t) a.text += e.t;
      if (e.noAi) { a.failed = true; a.noAi = true; }
      if (e.error) { a.failed = true; a.error = e.error; }
      if (e.done) { if (e.text) a.text = e.text; a.wrong = e.check?.wrong ?? []; }
      if (e.done || e.error || e.noAi) { a.busy = false; live = null; stop = null; if (a.failed) mine.at(-2).failed = true; host.changed?.(); }
      soon();
    });
    draw(); host.changed?.();
  }
  /** What the question is about, in a few words: it goes along with every question. */
  const chip = () => about.word ? about.word : about.line ? `line ${about.line}` : about.quote ? 'a remark' : '';
  const detail = () => { const f = facts(), t = about.line && f.code ? f.code.split('\n')[about.line - f.start]?.trim() : ''; return t || about.quote || ''; };
  const button = (c, icon, text, title) => `<button data-c="${c}" title="${title}">${svg(D[icon])}<span>${text}</span></button>`;

  /** What goes to the AI with every question, so nobody has to guess. */
  function given() {
    const f = facts(), l = [`${f.symbol ? short() : f.file.split('/').pop()} <button class="link" data-line="${f.start}" data-to="${f.end}">${f.start === f.end ? `line ${f.start}` : `lines ${f.start} to ${f.end}`}</button>`];
    const n = (k, one, many) => k ? `${k} ${k === 1 ? one : many}` : '';
    const more = [n(f.calledByTotal, 'caller', 'callers'), n(f.calls?.length, 'function it calls', 'functions it calls'), n(f.testsTotal, 'test', 'tests'), n(f.pitfalls?.length, 'known risk', 'known risks'), f.framework?.caller ? `how ${esc(f.framework.caller.by)} calls it` : ''].filter(Boolean);
    return `<p class="given">${svg(D.copy, 13)}<span>${l.concat(more).join(', ')}</span></p>`;
  }
  function answer(m, i) {
    const body = m.text ? renderMd(m.text, { total: facts()?.total }).replace(/<pre>/g, '<pre><button class="copy-code" data-c="code" title="Copy this code">Copy</button>') : '';
    const more = m.noAi ? '<p>Chatting needs an AI. <button class="link" data-do="ai">Choose an AI</button></p>' : m.error ? `<p>${esc(m.error)}</p><p><button class="link" data-c="retry" data-i="${i}">Try again</button> <button class="link" data-do="ai">Choose another AI</button></p>` : m.stopped ? '<p class="where">Stopped.</p>' : '';
    const doubt = m.wrong?.length ? `<p class="doubt-line">Not found in this code: ${m.wrong.slice(0, 3).map((w) => `<code>${esc(w.what.replace(/`/g, ''))}</code>`).join(', ')}. Check that part yourself.</p>` : '';
    return `<article class="it${m.busy ? ' busy' : ''}"><div class="face">${LENS}</div><div class="said">${i === 1 ? given() : ''}${body}${m.busy && !m.text ? `<p class="thinking"><span class="dot"></span>${who ? `${esc(who)} is reading the code` : 'Reading the code'}</p>` : ''}${more}${doubt}${!m.busy && m.text ? `<div class="after"><button data-c="copy" data-i="${i}" title="Copy the answer">${svg(D.copy, 14)}Copy</button>${i === talk.length - 1 ? `<button data-c="retry" data-i="${i}" title="Ask the same again">${svg(D.again, 14)}Again</button>` : ''}${m.who ? `<span>${esc(m.who)}</span>` : ''}</div>` : ''}</div></article>`;
  }
  /** The first lines of the code, with the lens on the one that matters. */
  function preview() {
    const f = facts(), l = (f.code ?? '').split('\n'), cut = Math.min(...l.filter((x) => x.trim()).map((x) => /^\s*/.exec(x)[0].length), 40);
    let on = about.line ? about.line - f.start : l.findIndex((x) => new RegExp(`\\b${short().replace(/\W/g, '\\$&')}\\b\\s*[(:=<]`).test(x)); if (on < 0 || on >= l.length) on = 0;
    const from = Math.max(0, Math.min(on - 2, l.length - 6));
    return `<button class="peek-code" data-line="${f.start + on}" title="Show it in the editor">${l.slice(from, from + 6).map((x, k) => `<span class="${from + k === on ? 'on' : ''}"><em>${f.start + from + k}</em><code>${paint(x.slice(cut).slice(0, 160)) || ' '}</code></span>`).join('')}<svg class="big-lens" viewBox="0 0 60 60" aria-hidden="true"><circle cx="24" cy="24" r="18" fill="none" stroke="var(--brass)" stroke-width="5"/><path d="M38 38l16 16" stroke="var(--brass)" stroke-width="8" stroke-linecap="round"/></svg></button>`;
  }
  function aiMenu() {
    const c = ai?.current?.id, l = (ai?.list ?? []).filter((p) => p.available);
    return `<div class="menu ais">${ai?.error ? `<p>${esc(ai.error)}</p>` : ''}${!ai ? '<p>Looking for the AIs you have</p>' : ''}${l.map((p) => `<button data-c="use" data-k="${esc(p.id)}" class="${p.id === c ? 'on' : ''}"><b>${esc(p.label)}</b><small>${esc(p.modelName || p.note || '')}</small></button>${p.id === c && models?.length ? `<div class="sub">${models.slice(0, 14).map((m) => `<button data-c="model" data-k="${esc(m.id)}" class="${m.id === (p.model ?? '') ? 'on' : ''}">${esc(m.name)}</button>`).join('')}</div>` : ''}`).join('')}<button data-c="more"><b>More AIs and settings</b></button></div>`;
  }
  function draw(keep) {
    const f = facts(); if (!f || box.hidden) return;
    if (!box.firstChild) box.innerHTML = `<header></header><div class="talk" role="log" aria-live="polite"></div><form><div class="ctx"></div><textarea rows="1" aria-label="Your question"></textarea><div class="tray"><span class="which"></span><button class="send"></button></div></form><div class="peek" hidden></div>`;
    const list = box.querySelector('.talk'), down = list.scrollHeight - list.scrollTop - list.clientHeight < 70, l = (about.ideas ?? []).filter((t) => !talk.some((m) => m.me && m.text === t));
    const say = (h, to) => { const n = box.querySelector(to); if (n.innerHTML !== h) n.innerHTML = h; };
    const th = host.threads?.() ?? [], extra = `<div>${talk.length ? button('new', 'fresh', 'New', 'Start a new chat about this function') : ''}${host.handover ? button('hand', 'out', 'Hand over', 'Take this talk to the full Claude Code or Copilot chat, which can also read other files and change code') : ''}${host.window ? button('window', 'win', '', 'Move this chat into its own window') : ''}</div>`;
    say(host.tab ? `<button class="topic" data-c="topics" aria-expanded="${menu === 'topics'}" title="${esc(f.file)}">${LENS}<b>${esc(short())}</b>${th.length > 1 ? svg(D.down, 14) : ''}</button>${extra}${menu === 'topics' && th.length > 1 ? `<div class="menu topics">${[...th].reverse().map((t) => `<button data-c="thread" data-k="${esc(t.key)}" class="${t.on ? 'on' : ''}"><b>${esc(t.name)}</b><small>${esc(t.file.split('/').pop())}${t.n ? `, ${t.n} ${t.n === 1 ? 'question' : 'questions'}` : ''}</small></button>`).join('')}</div>` : ''}` : `${button('close', 'back', 'Explanation', 'Back to the explanation')}${extra}`, 'header');
    list.innerHTML = talk.length ? talk.map((m, i) => m.me ? `<div class="me">${m.on ? `<small>${esc(m.on)}</small>` : ''}<p>${esc(m.text)}</p></div>` : answer(m, i)).join('') + (!live && l.length ? `<div class="ideas">${l.slice(0, 3).map((t) => `<button data-c="idea">${esc(t)}</button>`).join('')}</div>` : '')
      : `<div class="blank">${preview()}<h3>What do you want to know?</h3>${given()}<div class="ideas tall">${l.map((t) => `<button data-c="idea">${esc(t)}</button>`).join('')}</div></div>`;
    say(chip() ? `<span class="tag-on"><b>${esc(chip())}</b>${detail() ? `<code>${esc(detail().slice(0, 120))}</code>` : ''}</span><button data-c="wide" title="Ask about the whole function instead" aria-label="Ask about the whole function instead">\u00d7</button>` : '', '.ctx');
    box.querySelector('.ctx').hidden = !chip();
    box.querySelector('textarea').placeholder = talk.length ? 'Ask a follow-up' : `Ask about ${chip() || short()}`;
    for (const c of list.querySelectorAll('.said pre > code')) c.innerHTML = paint(c.textContent);
    say(host.ai ? `<button data-c="ais" aria-expanded="${menu === 'ais'}" title="Which AI answers">${esc(aiName())}${svg(D.down, 13)}</button>${menu === 'ais' ? aiMenu() : ''}` : '', '.which');
    const go2 = box.querySelector('.send'); go2.title = live ? 'Stop' : 'Send'; go2.setAttribute('aria-label', go2.title); go2.classList.toggle('stop', !!live); say(live ? '<i></i>' : svg(D.send, 16, 2.2), '.send');
    if (!keep || down) list.scrollTop = list.scrollHeight;
  }
  function close() { if (host.tab) return; box.hidden = true; el.classList.remove('talking'); const b = el.querySelector('.v-body'); if (b) b.scrollTop = place; }
  function handOver() {
    const f = facts(), said = talk.filter((m) => !m.failed && m.text).slice(-4).map((m) => `${m.me ? 'I asked' : 'Loupe answered'}: ${m.text.slice(0, 700)}`).join('\n'), q = box.querySelector('textarea').value.trim();
    host.handover(`${f.file}:${about.line ?? f.start}${about.line ? '' : `-${f.end}`}${f.symbol ? ` (in ${f.symbol.name})` : ''}${about.word ? `, about ${about.word}` : ''}${about.quote ? `\nThe remark: "${about.quote.slice(0, 400)}"` : ''}${said ? `\n\nSo far:\n${said}` : ''}${q ? `\n\nMy question: ${q}` : ''}`);
  }
  const copied = (b, text) => Promise.resolve(host.copy(text)).then(() => { const h = b.innerHTML; b.textContent = 'Copied'; setTimeout(() => { b.innerHTML = h; }, 1200); }, () => {});
  box.addEventListener('click', (e) => {
    const b = e.target.closest('[data-c]'); if (!b) { if (menu && !e.target.closest('.menu')) { menu = ''; draw(true); } if (e.target.closest('form') && !e.target.closest('button')) box.querySelector('textarea').focus(); return; }
    e.stopPropagation(); e.preventDefault();
    const c = b.dataset.c;
    if (c === 'topics' || c === 'ais') { menu = menu === c ? '' : c; draw(true); if (menu === 'ais') (ai ? Promise.resolve() : refreshAi()).then(() => models ?? loadModels()); return; }
    if (['thread', 'use', 'model', 'more'].includes(c)) menu = '';
    if (c === 'thread') host.pick(b.dataset.k); if (c === 'use') use({ use: b.dataset.k }); if (c === 'model') use({ id: ai.current.id, model: b.dataset.k }); if (c === 'more') { draw(true); host.chooseAi(); }
    if (c === 'window') host.window();
    if (c === 'close') close(); if (c === 'idea') send(b.textContent); if (c === 'hand') handOver();
    if (c === 'new') { halt(); talk.length = 0; about = {}; host.changed?.(); draw(); ideas(); box.querySelector('textarea').focus(); }
    if (c === 'wide') { about = {}; draw(true); ideas(); box.querySelector('textarea').focus(); }
    if (c === 'copy') copied(b, talk[+b.dataset.i].text);
    if (c === 'code') copied(b, b.parentNode.querySelector('code')?.textContent ?? '');
    if (c === 'retry') { const i = +b.dataset.i, q = talk[i - 1]?.text; talk.splice(i - 1, 2); if (q) send(q); }
  });
  const go = () => { if (live) { halt(); return draw(true); } const t = box.querySelector('textarea'), v = t.value; if (v.trim()) { t.value = ''; t.style.height = ''; send(v); } };
  box.addEventListener('submit', (e) => { e.preventDefault(); go(); });
  box.addEventListener('keydown', (e) => { if (e.target.tagName === 'TEXTAREA' && e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); if (!live) go(); } if (e.key === 'Escape') { e.stopPropagation(); if (menu) { menu = ''; draw(true); } else if (!host.tab) close(); } });
  /* Rest on "line 67" to see that line without leaving the chat. */
  box.addEventListener('mouseover', (e) => {
    const p = box.querySelector('.peek'), b = e.target.closest('.said [data-line], .ctx'), f = facts(); if (!p) return;
    const a = b && (+b.dataset.line || about.line), z = b && Math.min(+(b.dataset.to || a), a + 7), l = a && f?.code ? f.code.split('\n').slice(a - f.start, z - f.start + 1) : [];
    if (!l.length || a < f.start) { p.hidden = true; return; }
    p.innerHTML = l.map((x, i) => `<span><em>${a + i}</em><code>${paint(x.replace(/\t/g, '  ').slice(0, 200)) || ' '}</code></span>`).join(''); p.hidden = false;
    const r = b.getBoundingClientRect(), o = box.getBoundingClientRect(), up = r.bottom - o.top + p.offsetHeight + 8 > o.height;
    p.style.left = `${Math.max(8, Math.min(r.left - o.left, o.width - p.offsetWidth - 8))}px`; p.style.top = `${up ? r.top - o.top - p.offsetHeight - 6 : r.bottom - o.top + 6}px`;
  });
  box.addEventListener('mouseleave', () => { const p = box.querySelector('.peek'); if (p) p.hidden = true; });
  box.addEventListener('input', (e) => { e.target.style.height = ''; e.target.style.height = `${Math.min(150, e.target.scrollHeight)}px`; });
  return {
    open, close, hide, keyOf, refreshAi,
    /** The tab moved on to another function; a running answer is stopped. */
    switched() { halt(); talk = null; about = {}; menu = ''; },
    /** Another function is on the card now. Its own conversation, if any, comes back when asked for. */
    moved() { hide(); halt(); if (!box.hidden) close(); talk = null; about = {}; },
    mount() { if (!dot.isConnected) el.append(dot); },
  };
}
