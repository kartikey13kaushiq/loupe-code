// The Loupe panel inside VS Code.
import { createView } from './view.js';
import { renderOverview } from './overview.js';

const vscode = acquireVsCodeApi();
const card = document.getElementById('card'), page = document.getElementById('page');
const running = new Map();
let n = 0;
const ask = (body, on) => { const id = ++n; running.set(id, on); vscode.postMessage({ type: 'explain', id, body }); return () => { if (running.delete(id)) vscode.postMessage({ type: 'stop', id }); }; };
const view = createView(card, {
  explain: ask,
  copy: async (text) => vscode.postMessage({ type: 'copy', text }),
  goto: (file, start, end) => vscode.postMessage({ type: 'goto', file, start, end }),
  chooseAi: () => vscode.postMessage({ type: 'ai' }),
  onMode: (mode) => vscode.postMessage({ type: 'mode', mode }),
});
let stopPage;
const show = (which) => { stopPage?.(); stopPage = null; card.hidden = which !== card; page.hidden = which !== page; document.getElementById('hello').hidden = true; };
page.addEventListener('click', (e) => {
  const b = e.target.closest('[data-file],[data-act],[data-do=big]');
  if (!b) return;
  if (b.dataset.file) vscode.postMessage({ type: 'goto', file: b.dataset.file, start: +b.dataset.at, end: +(b.dataset.to || b.dataset.at) });
  else if (b.dataset.do) b.closest('figure').classList.toggle('big'); else vscode.postMessage({ type: 'ai' });
});
addEventListener('message', ({ data: m }) => {
  if (m.type === 'show') { show(card); view.show(m.facts, m.mode); }
  if (m.type === 'again' && view.facts) view.show(view.facts);
  if (m.type === 'overview') { view.close(); show(page); stopPage = renderOverview(page, m.overview, (on) => ask({ overview: true, mode: view.mode === 'kid' ? 'kid' : 'simple' }, on)); }
  if (m.type === 'event') { running.get(m.id)?.(m.event); if (m.event.done || m.event.error || m.event.noAi) running.delete(m.id); }
});
vscode.postMessage({ type: 'ready' });
