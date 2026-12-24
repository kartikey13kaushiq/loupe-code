import { drawPlace } from './map.js';
import { drawTiles } from './tiles.js';
import { esc, parseSections, renderMd } from './md.js';

const link = (x) => `<button class="link" data-file="${esc(x.file)}" data-at="${x.line}">${esc(x.name)}</button>`;

const door = (p, label = p) => `<button class="link" data-explore="${esc(p)}">${esc(label || '(top)')}</button>`;
const inner = (l) => `<table class="inside">${l.map((c) => `<tr${c.test || !c.code ? ' class="dim"' : ''}><td>${c.dir ? '<span class="fold" title="Folder"></span>' : ''}${door(c.path, c.name + (c.dir ? '/' : ''))}</td><td>${renderMd(c.says, { inline: true })}</td></tr>`).join('')}</table>`;
/** A click on something drawn does what a click on its link would do. */
const press = (el, data) => { const d = document.createElement('button'); Object.assign(d.dataset, data); d.hidden = true; el.append(d); d.click(); d.remove(); };
const above = (el, v) => { const b = el.querySelector('.above'); if (b) drawTiles(b, v.children, (p) => press(el, { explore: p }), { links: v.links ?? [] }); };
/** The functions of a file as tiles: a class is shown by its methods, and a function made inside another one stays part of it. */
const pieces = (v) => { const l = v.symbols, within = (a, b) => a !== b && b.line <= a.line && b.end >= a.end && b.end - b.line > a.end - a.line; const keep = l.filter((s) => s.kind === 'class' ? !l.some((x) => x.kind !== 'class' && within(x, s)) : !l.some((o) => o.kind !== 'class' && within(s, o))); return keep.map((s) => ({ path: String(l.indexOf(s)), name: s.name, says: s.says || (s.kind === 'class' ? 'A class.' : ''), lines: s.end - s.line + 1, users: s.uses, code: true, s })); };
const long = (l, draw, n = 24) => draw(l.slice(0, n)) + (l.length > n ? `<details><summary>${l.length - n} more</summary>${draw(l.slice(n))}</details>` : '');
const words = (v, el, ask, what) => {
  let text = '', note = `<p class="wait"><span class="dot"></span>Writing the story of this ${what}</p>`, who = '';
  const box = el.querySelector('.ov-ai'), draw = () => { box.innerHTML = Object.entries(parseSections(text)).map(([t, b]) => `<section><h3>${esc(t[0].toUpperCase() + t.slice(1))}</h3>${renderMd(b)}</section>`).join('') + note; };
  draw();
  return ask((e) => {
    if (e.ai) who = e.ai;
    if (e.t) text += e.t;
    if (e.noAi) note = `<div class="note"><p>Connect an AI to get this ${what} explained in words.</p><button class="link" data-act="ai">Choose an AI</button></div>`;
    if (e.error) note = `<div class="note bad"><p>${esc(e.error)}</p><button class="link" data-act="ai">Choose another AI</button></div>`;
    if (e.done) note = `<p class="where">Written by ${esc(who)}. Check anything important.</p>`;
    draw();
  });
};

/** "Explore with Loupe": one folder or one file. */
export function renderExplore(el, v, ask) {
  const what = v.dir ? 'folder' : 'file', up = v.path.split('/').slice(0, -1), langs = Object.keys(v.langs);
  const trail = v.path ? `<p class="trail">${[door('', v.project), ...up.map((n, i) => door(up.slice(0, i + 1).join('/'), n))].join(' / ')} / ${esc(v.name)}</p>` : '';
  const near = (l) => long(l, (x) => `<ul>${x.map((n) => `<li>${door(n.path)}${n.files > 1 ? ` <span class="where">${n.files} files</span>` : ''}</li>`).join('')}</ul>`, 8);
  const parts = v.dir ? [] : pieces(v), first = v.dir ? v.core[0] : [...parts].filter((p) => p.users).sort((a, b) => b.users - a.users)[0]?.s ?? parts[0]?.s;
  const facts = [v.dir && [v.files.toLocaleString(), v.files === 1 ? 'file' : 'files'], [v.lines.toLocaleString(), `lines${langs.length ? ` of ${langs.slice(0, 2).join(' and ')}` : ''}`], !v.dir && v.symbols.length && [parts.length, parts.length === 1 ? 'function or class' : 'functions and classes'], v.isTest ? ['', 'These are tests'] : langs.length > 0 && v.path && [v.testFiles || 'No', `test file${v.testFiles === 1 ? '' : 's'} touch${v.testFiles === 1 ? 'es' : ''} it`, !v.testFiles]].filter(Boolean);
  el.innerHTML = `${trail}<h2>${esc(v.name)}${v.dir ? '/' : ''}</h2><p class="lead">${renderMd(v.says, { inline: true })}</p>
  <p class="place-facts">${facts.map(([n, t, warn]) => `<span${warn ? ' class="warn"' : ''}>${n !== '' ? `<b>${esc(n)}</b> ` : ''}${esc(t)}</span>`).join('')}</p>
  <p class="place-do">${first ? `<button class="solid" data-file="${esc(first.file)}" data-at="${first.line}" data-to="${first.end ?? first.line}" data-open>Start with ${esc(first.name)}</button>` : ''}${v.dir ? '' : `<button class="link" data-file="${esc(v.path)}" data-at="1" data-just>Open the file</button>`}</p>
  ${v.usedBy.length || v.relies.length ? '<h3>Where it sits</h3><div class="place"></div>' : v.path && langs.length ? '<p class="quiet">It stands alone: as far as Loupe can tell, no other code here uses it and it uses none.</p>' : ''}
  ${v.children.some((c) => c.code) ? '<h3>What is inside</h3><div class="above"></div>' : parts.length ? '<h3>What is inside</h3><div class="above"></div>' : ''}
  <div class="v-body ov-ai"></div>
  ${v.children.length ? `<details class="as-list"${v.children.some((c) => c.code) ? '' : ' open'}><summary>Everything inside, as a list</summary>${long(v.children, inner)}</details>` : ''}
  ${v.symbols.length ? `<details class="as-list"><summary>Everything it defines, as a list</summary>${long(v.symbols, (l) => `<table class="inside">${l.map((s) => `<tr><td>${link(s)}</td><td>${renderMd(s.says, { inline: true })} <span class="where">${s.uses ? `used in ${s.uses} place${s.uses > 1 ? 's' : ''}` : ''}</span></td></tr>`).join('')}</table>`)}</details>` : ''}
  ${v.usedBy.length || v.relies.length ? `<details class="as-list"><summary>Everything it is tied to, as a list</summary><div class="two"><div><h3>Used by</h3>${v.usedBy.length ? near(v.usedBy) : '<p class="quiet">Nothing found.</p>'}</div><div><h3>Needs</h3>${v.relies.length ? near(v.relies) : '<p class="quiet">Nothing else in this project.</p>'}</div></div></details>` : ''}
  ${v.core.length ? `<details class="as-list"><summary>Code used the most</summary><table><tr><th>Name</th><th>Used in</th><th>Tests</th></tr>${v.core.map((c) => `<tr><td>${link(c)}<br><span class="where">${esc(c.file)}</span></td><td>${c.callers} places</td><td>${c.tests || '<span class="none">none</span>'}</td></tr>`).join('')}</table></details>` : ''}`;
  const place = el.querySelector('.place'); if (place) drawPlace(place, v, (p) => press(el, { explore: p }));
  if (parts.length && !v.children.length) drawTiles(el.querySelector('.above'), parts, (i) => { const s = v.symbols[+i]; press(el, { file: s.file, at: s.line, to: s.end, open: '' }); }, { kind: 'code', links: (v.links ?? []).map(([a, b]) => [String(a), String(b)]) }); else above(el, v);
  return words(v, el, ask, what);
}

/** The "Whole project" page. `ask(onEvent)` starts the AI and returns a function that stops it. */
export function renderOverview(el, v, ask) {
  let text = '', note = '<p class="wait"><span class="dot"></span>Writing the overview</p>', who = '';
  const langs = Object.entries(v.langs).sort((a, b) => b[1] - a[1]).map(([k]) => k).filter((k) => !/^[A-Z]{6,}$/.test(k));
  el.innerHTML = `<h2>${esc(v.name)}</h2><p class="quiet">${v.lines.toLocaleString()} lines of ${esc(langs.slice(0, 3).join(', ') || 'text')} in ${v.parsed} files, with ${v.tests || 'no'} test${v.tests === 1 ? '' : 's'}.${v.truncated ? ' This is a very large project, so only the first 6,000 files were read.' : ''}</p>
  <div class="v-body ov-ai"></div>${v.children?.length ? `<h3>Folder by folder</h3><div class="above"></div><p class="quiet">Click a name to explore it.</p>${long(v.children, inner)}` : ''}${v.diagram ? '<h3>Map of the folders</h3><p class="quiet">An arrow means code in one folder uses code in the other. The number is how many files do.</p><div class="slot ov-map"></div>' : ''}
  ${v.core.length ? `<h3>Code that everything leans on</h3><table><tr><th>Name</th><th>Used in</th><th>Tests</th></tr>${v.core.map((c) => `<tr><td>${link(c)}<br><span class="where">${esc(c.file)}</span></td><td>${c.callers} places</td><td>${c.tests || '<span class="none">none</span>'}</td></tr>`).join('')}</table>` : ''}
  ${v.entries.length ? `<h3>Ways in</h3><p class="quiet">Where work enters this project: requests, commands and program starts.</p><table>${v.entries.map((c) => `<tr><td>${link(c)}</td><td><code>${esc(c.how)}</code></td></tr>`).join('')}</table>` : ''}`;
  above(el, v);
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
