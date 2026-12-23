// The Loupe panel inside VS Code.
import { renderAi } from './aipage.js';
import { createView } from './view.js';
import { renderExplore, renderOverview } from './overview.js';

const vscode = acquireVsCodeApi();
const card = document.getElementById('card'), page = document.getElementById('page');
const running = new Map(), looks = new Map();
let n = 0;
const ask = (body, on) => { const id = ++n; running.set(id, on); vscode.postMessage({ type: 'explain', id, body }); return () => { if (running.delete(id)) vscode.postMessage({ type: 'stop', id }); }; };
const view = createView(card, {
  explain: ask,
  copy: async (text) => vscode.postMessage({ type: 'copy', text }),
  goto: (file, start, end) => vscode.postMessage({ type: 'goto', file, start, end }),
  look: (file, line) => new Promise((ok) => { const id = ++n; looks.set(id, ok); vscode.postMessage({ type: 'look', id, file, line }); }),
  walk: (w) => vscode.postMessage({ type: 'walk', at: w }),
  chooseAi: () => settings(),
  onMode: (mode) => vscode.postMessage({ type: 'mode', mode }),
});
let stopPage;
const show = (which) => { stopPage?.(); stopPage = null; card.hidden = which !== card; page.hidden = which !== page; document.getElementById('hello').hidden = true; };
page.addEventListener('click', (e) => {
  if (e.target.closest('.ai-page')) return;
  const b = e.target.closest('[data-explore],[data-file],[data-act],[data-do=big]');
  if (!b) return;
  if (b.dataset.explore !== undefined) vscode.postMessage({ type: 'explore', path: b.dataset.explore });
  else if (b.dataset.file) vscode.postMessage({ type: b.dataset.open !== undefined ? 'open' : 'goto', file: b.dataset.file, start: +b.dataset.at, end: +(b.dataset.to || b.dataset.at) });
  else if (b.dataset.do) b.closest('figure').classList.toggle('big'); else if (b.dataset.act === 'ai') settings();
});
const asks = new Map();
function settings() {
  const had = !card.hidden && view.facts;
  show(page); page.innerHTML = '<div class="ai-page"></div>'; scrollTo(0, 0);
  renderAi(page.firstChild, (op, body) => new Promise((ok, no) => { const id = ++n; asks.set(id, [ok, no]); vscode.postMessage({ type: 'aiPage', id, op, body }); }), { back: had ? () => { show(card); view.show(view.facts); } : null });
}
addEventListener('message', ({ data: m }) => {
  if (m.type === 'show') { show(card); view.show(m.facts, m.mode); }
  if (m.type === 'settings') settings();
  if (m.type === 'aiPage') { const [ok, no] = asks.get(m.id) ?? []; asks.delete(m.id); if (m.error) no?.(new Error(m.error)); else ok?.(m.result); }
  if (m.type === 'look') { looks.get(m.id)?.(m.facts); looks.delete(m.id); }
  if (m.type === 'update') view.update(m.facts);
  if (m.type === 'again' && view.facts) view.show(view.facts);
  if (m.type === 'overview') { view.close(); show(page); stopPage = renderOverview(page, m.overview, (on) => ask({ overview: true, mode: view.mode === 'kid' ? 'kid' : 'simple' }, on)); }
  if (m.type === 'explore') { view.close(); show(page); scrollTo(0, 0); stopPage = renderExplore(page, m.view, (on) => ask({ explore: m.view.path, mode: view.mode === 'kid' ? 'kid' : 'simple' }, on)); }
  if (m.type === 'event') { running.get(m.id)?.(m.event); if (m.event.done || m.event.error || m.event.noAi) running.delete(m.id); }
});
vscode.postMessage({ type: 'ready' });
