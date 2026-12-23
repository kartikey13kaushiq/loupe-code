import { esc, parseSections, renderMd } from './md.js';

const link = (x) => `<button class="link" data-file="${esc(x.file)}" data-at="${x.line}">${esc(x.name)}</button>`;

/** The "Whole project" page. `ask(onEvent)` starts the AI and returns a function that stops it. */
export function renderOverview(el, v, ask) {
  let text = '', note = '<p class="wait"><span class="dot"></span>Writing the overview</p>', who = '';
  const langs = Object.entries(v.langs).sort((a, b) => b[1] - a[1]).map(([k]) => k);
  el.innerHTML = `<h2>${esc(v.name)}</h2><p class="quiet">${v.lines.toLocaleString()} lines of ${esc(langs.slice(0, 3).join(', ') || 'text')} in ${v.parsed} files, with ${v.tests || 'no'} test${v.tests === 1 ? '' : 's'}.${v.truncated ? ' This is a very large project, so only the first 6,000 files were read.' : ''}</p>
  <div class="v-body ov-ai"></div>${v.diagram ? '<h3>Map of the folders</h3><p class="quiet">An arrow means code in one folder uses code in the other. The number is how many files do.</p><div class="slot ov-map"></div>' : ''}
  ${v.core.length ? `<h3>Code that everything leans on</h3><table><tr><th>Name</th><th>Used in</th><th>Tests</th></tr>${v.core.map((c) => `<tr><td>${link(c)}<br><span class="where">${esc(c.file)}</span></td><td>${c.callers} places</td><td>${c.tests || '<span class="none">none</span>'}</td></tr>`).join('')}</table>` : ''}
  ${v.entries.length ? `<h3>Ways in</h3><p class="quiet">Where work enters this project: requests, commands and program starts.</p><table>${v.entries.map((c) => `<tr><td>${link(c)}</td><td><code>${esc(c.how)}</code></td></tr>`).join('')}</table>` : ''}`;
  const box = el.querySelector('.ov-ai');
  const draw = () => { const s = parseSections(text); box.innerHTML = Object.entries(s).map(([t, b]) => `<section><h3>${esc(t[0].toUpperCase() + t.slice(1))}</h3>${renderMd(b)}</section>`).join('') + note; };
  draw();
  if (v.diagram) import('./draw.js').then(({ drawInto }) => drawInto(() => el.querySelector('.ov-map'), v.diagram, 'Map of the folders'));
  return ask((e) => {
    if (e.ai) who = e.ai;
    if (e.t) text += e.t;
    if (e.noAi) note = '<div class="note"><p>Connect an AI to get this project explained in words.</p><button class="link" data-act="ai">Choose an AI</button></div>';
    if (e.error) note = `<div class="note bad"><p>${esc(e.error)}</p><button class="link" data-act="ai">Choose another AI</button></div>`;
    if (e.done) note = `<p class="where">Written by ${esc(who)}. Check anything important.</p>`;
    draw();
  });
}
