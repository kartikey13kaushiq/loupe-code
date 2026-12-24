// Ask about one line or one remark. A small icon follows the mouse over the explanation, and the talk opens below it.
import { renderMd, esc } from './md.js';

const BUBBLE = '<svg viewBox="0 0 18 18" width="15" height="15" aria-hidden="true"><path d="M3 3.5h12v8.5H8.5L5 15v-3H3z" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/></svg>';
const talks = new Map(); // one conversation per function, for as long as the page is open

/** host: { chat(req, on) -> stop, starters(req), handover?(text) }. facts() gives what is on the card now. */
export function createChat(el, host, facts) {
  let about = null, talk = null, stop = null, live = null, who = '';
  const box = document.createElement('section'); box.className = 'chat'; box.hidden = true; box.setAttribute('aria-label', 'Ask about this code');
  const dot = document.createElement('button'); dot.className = 'ask-dot'; dot.hidden = true; dot.innerHTML = BUBBLE; dot.title = 'Ask about this'; dot.setAttribute('aria-label', 'Ask about this');
  el.append(dot);
  let over = null;

  /* ---------- the icon ---------- */
  el.addEventListener('mouseover', (e) => {
    if (e.target === dot || dot.contains(e.target)) return;
    const t = e.target.closest('.v-body :is(p, li):not(.wait):not(.under):not(.quiet), .v-body .lead');
    if (!t || t.closest('.chat, .chain, .words, .note, .slot, figure') || !t.innerText.trim() || !facts()) { if (!e.target.closest('.v-body')) hide(); return; }
    const spot = t.closest('.risk') ?? t; over = spot;
    const r = spot.getBoundingClientRect(), o = el.getBoundingClientRect(), b = el.querySelector('.v-body').getBoundingClientRect();
    dot.hidden = false; dot.style.top = `${Math.max(b.top, r.top) - o.top - 2}px`; dot.style.left = `${Math.min(r.right - o.left + 5, b.right - o.left - 36)}px`;
  });
  el.addEventListener('mouseleave', () => hide());
  el.addEventListener('scroll', () => hide(), true);
  const hide = () => { dot.hidden = true; over = null; };
  dot.addEventListener('click', (e) => { e.stopPropagation(); if (!over) return; const n = over.querySelector('[data-line]'); open({ line: n ? +n.dataset.line : null, quote: over.innerText.replace(/\s+/g, ' ').trim().slice(0, 900) }); hide(); });

  /* ---------- the talk ---------- */
  const key = () => { const f = facts(); return `${f.file}|${f.symbol?.id ?? `${f.start}-${f.end}`}`; };
  async function open(what = {}) {
    hide();
    const f = facts(); if (!f) return;
    if (talk && talk !== talks.get(key())) halt();
    about = what; talk = talks.get(key()) ?? talks.set(key(), []).get(key());
    if (!box.isConnected) el.querySelector('.v-foot').before(box);
    box.hidden = false; el.classList.add('talking'); draw();
    box.querySelector('textarea')?.focus({ preventScroll: true });
    if (!about.ask) { const at = about; const l = await host.starters({ ...req(), talk: undefined }).catch(() => []); if (at === about && !live) { about.ideas = l; draw(true); } }
  }
  const req = () => { const f = facts(); return { file: f.file, start: f.start, end: f.end, line: about.line ?? undefined, quote: about.quote, word: about.word }; };
  function halt() { stop?.(); stop = null; if (live) { live.text += live.text ? '\n\n(stopped)' : 'Stopped.'; live.busy = false; live = null; } }
  function send(text) {
    text = text.trim(); if (!text || live) return;
    talk.push({ me: true, text, about: { line: about.line, word: about.word, quote: about.quote } });
    const mine = talk, a = { text: '', busy: true }; mine.push(a); live = a;
    let queued = false; const soon = () => { if (queued) return; queued = true; setTimeout(() => { queued = false; if (mine === talk) draw(true); }, 70); };
    stop = host.chat({ ...req(), chat: true, talk: mine.slice(0, -1).filter((m) => !m.failed).map(({ me, text: t }) => ({ me, text: t })) }, (e) => {
      if (live !== a) return;
      if (e.ai) who = e.ai;
      if (e.t) a.text += e.t;
      if (e.noAi) { a.failed = true; a.noAi = true; }
      if (e.error) { a.failed = true; a.error = e.error; }
      if (e.done) { if (e.text) a.text = e.text; a.wrong = e.check?.wrong ?? []; }
      if (e.done || e.error || e.noAi) { a.busy = false; live = null; stop = null; if (a.failed) mine.at(-2).failed = true; }
      soon();
    });
    draw(); const l = box.querySelector('.talk'); l.scrollTop = l.scrollHeight;
  }
  const subject = () => { const f = facts(); if (about.word) return `About <code>${esc(about.word)}</code>`; if (about.line && f.code) { const t = f.code.split('\n')[about.line - f.start]; return `About <button class="link" data-line="${about.line}">line ${about.line}</button>${t?.trim() ? ` <code>${esc(t.trim().slice(0, 90))}</code>` : ''}`; } if (about.quote) return `About \u201c${esc(about.quote.slice(0, 110))}${about.quote.length > 110 ? '\u2026' : ''}\u201d`; return `About <code>${esc(f.symbol?.name ?? f.file.split('/').pop())}</code>`; };
  const total = () => facts()?.total;
  function draw(keep) {
    const f = facts(); if (!f || box.hidden) return;
    if (!box.firstChild) box.innerHTML = '<header><p></p><span></span><button class="link" data-c="close">Close</button></header><div class="talk" role="log" aria-live="polite"></div><form><textarea rows="1" placeholder="Ask anything about this" aria-label="Your question"></textarea><button class="solid">Ask</button></form>';
    const list = box.querySelector('.talk'), down = list.scrollHeight - list.scrollTop - list.clientHeight < 60;
    box.querySelector('header p').innerHTML = subject();
    box.querySelector('header span').innerHTML = `${host.handover ? '<button class="link" data-c="hand" title="Open this question in the AI chat of your editor, which can also read other files">Continue in chat</button>' : ''}${talk.length && !live ? '<button class="link" data-c="new">Clear</button>' : ''}`;
    list.innerHTML = talk.map((m) => m.me ? `<div class="me"><p>${esc(m.text)}</p></div>` : `<div class="it">${m.text ? renderMd(m.text, { total: total() }) : ''}${m.busy && !m.text ? `<p class="wait"><span class="dot"></span>${who ? `${esc(who)} is reading` : 'Reading the code'}</p>` : ''}${m.noAi ? '<p>Chatting needs an AI. <button class="link" data-do="ai">Choose an AI</button></p>' : ''}${m.error ? `<p>${esc(m.error)} <button class="link" data-do="ai">Choose another AI</button></p>` : ''}${m.wrong?.length ? `<p class="where">Loupe cannot find ${m.wrong.slice(0, 3).map((w) => `<code>${esc(w.what.replace(/`/g, ''))}</code>`).join(', ')} in the code, so be careful with that part.</p>` : ''}</div>`).join('')
      + (!live && about.ideas?.length ? `<div class="ideas">${about.ideas.filter((t) => !talk.some((m) => m.me && m.text === t)).map((t) => `<button data-c="idea">${esc(t)}</button>`).join('')}</div>` : '');
    box.querySelector('form button').textContent = live ? 'Stop' : 'Ask';
    if (!keep || down) list.scrollTop = list.scrollHeight;
  }
  function close() { box.hidden = true; el.classList.remove('talking'); }
  box.addEventListener('click', (e) => {
    const b = e.target.closest('[data-c]'); if (!b) return; e.stopPropagation();
    const c = b.dataset.c;
    if (c === 'close') close(); if (c === 'idea') send(b.textContent); if (c === 'new') { talk.length = 0; draw(); }
    if (c === 'hand') { const f = facts(), said = talk.filter((m) => !m.failed).slice(-4).map((m) => `${m.me ? 'I asked' : 'Loupe answered'}: ${m.text.slice(0, 700)}`).join('\n'), q = box.querySelector('textarea').value.trim(); host.handover(`${f.file}:${about.line ?? f.start}${about.line ? '' : `-${f.end}`}${f.symbol ? ` (in ${f.symbol.name})` : ''}${about.word ? `, about ${about.word}` : ''}${about.quote ? `\nThe remark: "${about.quote.slice(0, 400)}"` : ''}${said ? `\n\nSo far:\n${said}` : ''}${q ? `\n\nMy question: ${q}` : ''}`); }
  });
  const go = () => { if (live) { halt(); return draw(); } const t = box.querySelector('textarea'), v = t.value; if (v.trim()) { t.value = ''; t.style.height = ''; send(v); } };
  box.addEventListener('submit', (e) => { e.preventDefault(); go(); });
  box.addEventListener('keydown', (e) => { if (e.target.tagName === 'TEXTAREA' && e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); if (!live) go(); } if (e.key === 'Escape') { e.stopPropagation(); close(); } });
  box.addEventListener('input', (e) => { e.target.style.height = ''; e.target.style.height = `${Math.min(120, e.target.scrollHeight + 2)}px`; });
  return {
    open, close, hide,
    /** Another function is on the card now. Its own conversation, if any, comes back when asked for. */
    moved() { hide(); halt(); if (!box.hidden) close(); talk = null; },
    mount() { if (!dot.isConnected) el.append(dot); },
  };
}
