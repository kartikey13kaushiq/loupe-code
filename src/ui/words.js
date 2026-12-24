// The framework side of a function: who really calls it, and a small popup for every label and library word on it.
import { renderMd, esc } from './md.js';

const verb = (by) => /^(other projects)$/.test(by) ? 'call' : 'calls';
const link = (p) => `<button class="link" data-in-file="${esc(p.file)}" data-at="${p.line}" data-how="alike">${esc(p.name)}</button>`;
const docLink = (d) => d ? `<a class="doc" href="${esc(d.url)}" target="_blank" rel="noreferrer">${esc(d.title)}</a>` : '';
const cap = (s) => s[0].toUpperCase() + s.slice(1);

/** "Spring calls this when a GET request for /owners arrives", as a small chain. */
export function callerHtml(f) {
  const c = f.framework?.caller; if (!c) return '';
  const name = f.symbol.name.split('.').pop();
  return `<div class="outside-in"><div class="relay">${c.from ? `<span>${esc(c.from)}</span><i></i>` : ''}<span class="by">${esc(cap(c.by))}</span><i></i><span class="me">${esc(name)}</span></div>
    <p><strong>${c.sure ? '' : 'Probably: '}${esc(c.sure ? cap(c.by) : c.by)} ${verb(c.by)} this when ${esc(c.when)}.</strong> ${renderMd(c.how, { inline: true })}</p>${connects(c)}</div>`;
}
function connects(c) {
  const l = [];
  if (c.config) l.push(`<li>Connected in <button class="link" data-file="${esc(c.config.file)}" data-at="${c.config.line}">${esc(c.config.file)}:${c.config.line}</button> <code>${esc(c.config.text)}</code></li>`);
  if (c.line && !(c.config && c.because.startsWith(c.config.file))) l.push(`<li>How Loupe knows: ${renderMd(c.because, { inline: true })} (<button class="link" data-line="${c.line}">line ${c.line}</button>)</li>`);
  if (c.alike?.n) l.push(`<li>${c.alike.n} other ${c.alike.n === 1 ? 'function has' : 'functions have'} <code>${esc(c.alike.label)}</code>: ${c.alike.some.map(link).join(', ')}${c.alike.n > c.alike.some.length ? ' and more' : ''}.</li>`);
  if (c.doc) l.push(`<li>Read more: ${docLink(c.doc)}</li>`);
  return l.length ? `<ul>${l.join('')}</ul>` : '';
}
/** The labels and library calls of the function, each one a button. */
export function wordsHtml(f) {
  const w = f.framework?.words ?? [], o = (f.outsideAt ?? []).filter((x) => !w.some((y) => y.name === x.name)).slice(0, 14), b = (x, i, k) => `<button class="word" data-word="${k}${i}">${esc(x.name.length > 34 ? `${x.name.slice(0, 33)}\u2026` : x.name)}</button>`;
  return [w.length ? `<p class="words"><span>Labels and types from outside</span> ${w.map((x, i) => b(x, i, 'w')).join('')}</p>` : '', o.length ? `<p class="words"><span>Calls to libraries</span> ${o.map((x, i) => b(x, i, 'o')).join('')}</p>` : ''].join('');
}

/** host: { docs?(file, line, name) -> markdown, ask(word) } */
export function createPopup(el, host, facts) {
  const box = document.createElement('div'); box.className = 'pop'; box.hidden = true; box.setAttribute('role', 'dialog'); box.tabIndex = -1;
  let from = null, turn = 0, since = 0;
  const close = (back) => { if (box.hidden) return; box.hidden = true; if (back) from?.focus?.(); };
  function place() {
    if (!from?.isConnected) return;
    const r = from.getBoundingClientRect(), o = el.getBoundingClientRect(), up = o.bottom - r.bottom < box.offsetHeight + 16 && r.top - o.top > box.offsetHeight + 16;
    box.style.left = `${Math.max(10, Math.min(r.left - o.left - 8, o.width - box.offsetWidth - 10))}px`;
    box.style.top = `${up ? r.top - o.top - box.offsetHeight - 8 : Math.max(8, Math.min(r.bottom - o.top + 8, o.height - box.offsetHeight - 10))}px`;
  }
  function show(at, title, body, ask, docsFor) {
    const id = ++turn; from = at;
    box.innerHTML = `<header><b>${esc(title)}</b><button class="link" data-p="x">Close</button></header><div class="pop-in">${body}<div class="pop-docs"></div></div>${ask ? '<footer><button class="solid" data-p="ask">Ask the AI about it</button></footer>' : ''}`;
    box.dataset.ask = ask ?? ''; box.setAttribute('aria-label', title);
    if (!box.isConnected) el.append(box);
    box.hidden = false; since = Date.now(); place(); box.focus({ preventScroll: true });
    if (docsFor && host.docs) host.docs(facts().file, docsFor.line, docsFor.name).then((t) => { if (id !== turn || box.hidden || !t?.trim()) return; box.querySelector('.pop-docs').innerHTML = `<h4>From your editor's own documentation</h4>${renderMd(t)}`; place(); }, () => {});
  }
  function word(at, k) {
    const f = facts(), i = +k.slice(1);
    if (k[0] === 'o') { const o = f.outsideAt.filter((x) => !(f.framework?.words ?? []).some((y) => y.name === x.name))[i]; return show(at, o.name, `<p>${o.from ? `Comes from <code>${esc(o.from)}</code>, which is not part of this codebase.` : 'The code for this is not in this codebase. It belongs to the language or a library.'}</p><p>Used here on <button class="link" data-line="${o.line}">line ${o.line}</button>.</p>`, o.name, o); }
    const w = f.framework.words[i];
    show(at, w.name, `<p>${w.text ? renderMd(w.text, { inline: true }) : 'Loupe has no note about this one yet. The documentation or the AI can tell you more.'}</p>
      <ul><li>${cap(w.on)}: ${w.used ? `<code>${esc(w.used)}</code> ` : ''}on <button class="link" data-line="${w.line}">line ${w.line}</button></li>${w.here ? `<li>Made here: ${link(w.here)} <span class="where">${esc(w.here.file)}:${w.here.line}</span></li>` : w.from ? `<li>Comes from ${w.by ? `${esc(w.by)}, ` : ''}<code>${esc(w.from)}</code></li>` : ''}${w.alike ? `<li>${w.alike} other ${w.alike === 1 ? 'place has' : 'places have'} it${w.some?.length ? `: ${w.some.map(link).join(', ')}${w.alike > w.some.length ? ' and more' : ''}` : ''}</li>` : ''}${w.doc ? `<li>${docLink(w.doc)}</li>` : ''}</ul>`, w.name, { line: w.line, name: w.key });
  }
  /** Why a function at the top of a chain is called at all. */
  const why = (c, at) => show(at, `${cap(c.by)} ${verb(c.by)} it`, `<p>${c.sure ? 'When' : 'Probably when'} ${esc(c.when)}. ${renderMd(c.how, { inline: true })}</p><p class="where">How Loupe knows: ${renderMd(c.because, { inline: true })}</p>${c.doc ? `<p>${docLink(c.doc)}</p>` : ''}`, null, null);
  box.addEventListener('click', (e) => { const b = e.target.closest('[data-p]'); if (b?.dataset.p === 'x') { e.stopPropagation(); close(true); } if (b?.dataset.p === 'ask') { e.stopPropagation(); close(); host.ask(box.dataset.ask); } });
  box.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(true); } });
  document.addEventListener('pointerdown', (e) => { if (!box.hidden && !box.contains(e.target) && !from?.contains?.(e.target)) close(); });
  el.addEventListener('scroll', (e) => { if (!box.contains(e.target) && Date.now() - since > 300) close(); }, true);
  return { word, why, close };
}
