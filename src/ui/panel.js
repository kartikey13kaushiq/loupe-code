// The Loupe panel inside VS Code.
import { renderAi } from './aipage.js';
import { createView } from './view.js';
import { renderExplore, renderOverview } from './overview.js';
import { createTrail, homeOf, placeOf, stopOf } from './trail.js';

import { onTheme, useColors } from './paint.js';

const vscode = acquireVsCodeApi();
const card = document.getElementById('card'), page = document.getElementById('page');
const running = new Map(), asks = new Map();
let n = 0, root = null;
/** Ask the extension for something and wait for the answer. */
const get = (op, body) => new Promise((ok, no) => { const id = ++n; asks.set(id, [ok, no]); vscode.postMessage({ type: 'get', id, op, body }); });
const ask = (body, on) => { const id = ++n; running.set(id, on); vscode.postMessage({ type: 'explain', id, body }); return () => { if (running.delete(id)) vscode.postMessage({ type: 'stop', id }); }; };
const view = createView(card, {
  explain: ask,
  copy: async (text) => vscode.postMessage({ type: 'copy', text }),
  goto: (file, start, end) => vscode.postMessage({ type: 'goto', file, start, end }),
  inspect: (file, line, h) => inspect(file, line, h), callers: (file, line) => get('callers', { file, line }), starters: (body) => get('starters', body), docs: (file, line, name) => get('docs', { file, line, name }),
  chat: ask, popOut: (facts, about) => vscode.postMessage({ type: 'chat', facts, about, root }),
  walk: (w) => vscode.postMessage({ type: 'walk', at: w }),
  chooseAi: () => settings(),
  onMode: (mode) => vscode.postMessage({ type: 'mode', mode }),
});
/** Move Loupe to the function around a line. how: 'called by', 'calls', ... tells the path how you got there. */
function inspect(file, line, h, end) { vscode.postMessage({ type: 'inspect', file, line, end, root, how: h }); }
const trail = createTrail(document.getElementById('trail'), {
  save: (data) => vscode.postMessage({ type: 'trail', data }),
  go: (s) => vscode.postMessage(s.kind === 'code' ? { type: 'inspect', back: true, file: s.file, line: s.start, end: s.end, name: s.whole ? s.name : null, root: s.root } : s.kind === 'overview' ? { type: 'overview', back: true, root: s.root } : { type: 'explore', back: true, path: s.path, root: s.root }),
});
let stopPage;
const show = (which) => { stopPage?.(); stopPage = null; card.hidden = which !== card; page.hidden = which !== page; document.getElementById('hello').hidden = true; };
page.addEventListener('click', (e) => {
  if (e.target.closest('.ai-page')) return;
  const b = e.target.closest('[data-explore],[data-file],[data-act],[data-do=big]');
  if (!b) return;
  if (b.dataset.explore !== undefined) vscode.postMessage({ type: 'explore', path: b.dataset.explore, root, how: 'explored' });
  else if (b.dataset.file) b.dataset.just !== undefined ? vscode.postMessage({ type: 'goto', file: b.dataset.file, start: 1, end: 1 }) : inspect(b.dataset.file, +b.dataset.at, 'inside');
  else if (b.dataset.do) b.closest('figure').classList.toggle('big'); else if (b.dataset.act === 'ai') settings();
});
function settings() {
  const had = !card.hidden && view.facts;
  show(page); page.innerHTML = '<div class="ai-page"></div>'; scrollTo(0, 0);
  renderAi(page.firstChild, (op, body) => new Promise((ok, no) => { const id = ++n; asks.set(id, [ok, no]); vscode.postMessage({ type: 'aiPage', id, op, body }); }), { back: had ? () => { show(card); view.show(view.facts); } : null });
}
addEventListener('message', ({ data: m }) => {
  if (m.root) root = m.root;
  // A step back is already on the path; anything opened in the editor starts a new branch.
  const via = m.how ?? null;
  if (m.type === 'show') { show(card); view.show(m.facts, m.mode, { wait: m.moved ? 900 : 0 }); if (!m.back) trail.visit(stopOf(m.facts, root), via); }
  if (m.type === 'colors') useColors(m.colors);
  if (m.type === 'trail') trail.load(m.data);
  if (m.type === 'explore' && !m.back) trail.visit(placeOf(m.view, root), via);
  if (m.type === 'overview' && !m.back) trail.visit(homeOf(root), via);
  if (m.type === 'settings') settings();
  if (m.type === 'aiPage' || m.type === 'get') { const [ok, no] = asks.get(m.id) ?? []; asks.delete(m.id); if (m.error) no?.(new Error(m.error)); else ok?.(m.result); }
  if (m.type === 'update') view.update(m.facts);
  if (m.type === 'again' && view.facts) view.show(view.facts);
  if (m.type === 'overview') { view.close(); show(page); stopPage = renderOverview(page, m.overview, (on) => ask({ overview: true, mode: view.mode === 'kid' ? 'kid' : 'simple' }, on)); }
  if (m.type === 'explore') { view.close(); show(page); scrollTo(0, 0); stopPage = renderExplore(page, m.view, (on) => ask({ explore: m.view.path, mode: view.mode === 'kid' ? 'kid' : 'simple' }, on)); }
  if (m.type === 'event') { running.get(m.id)?.(m.event); if (m.event.done || m.event.error || m.event.noAi) running.delete(m.id); }
});
onTheme(() => view.recolor());
vscode.postMessage({ type: 'ready' });
