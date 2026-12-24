// The chat in a tab of its own in VS Code. It can be dragged next to anything, or out into its own window.
import { createChat, talks } from './chat.js';
import { useColors } from './paint.js';

const vscode = acquireVsCodeApi(), el = document.getElementById('chat');
const running = new Map(), asks = new Map();
let n = 0, now = null;
// Every function that was talked about: { key, facts, root }. Kept when the tab is dragged to another window, which reloads it.
let threads = [];
const post = (m) => vscode.postMessage({ ...m, root: now?.root });
const call = (type, op, body) => new Promise((ok, no) => { const id = ++n; asks.set(id, [ok, no]); post({ type, id, op, body }); });
const keep = () => vscode.setState({ threads: threads.slice(-12), at: now?.key, talks: threads.slice(-12).map((t) => [t.key, (talks.get(t.key) ?? []).slice(-40)]) });
const chat = createChat(el, {
  tab: true,
  chat: (body, on) => { const id = ++n; running.set(id, on); post({ type: 'explain', id, body }); return () => { if (running.delete(id)) post({ type: 'stop', id }); }; },
  starters: (body) => call('get', 'starters', body),
  ai: (op, body) => call('aiPage', op, body),
  copy: async (text) => post({ type: 'copy', text }),
  handover: (text) => post({ type: 'handover', text }),
  chooseAi: () => post({ type: 'settings' }), window: () => post({ type: 'window' }),
  threads: () => threads.map((t) => ({ key: t.key, name: t.facts.symbol?.name ?? t.facts.file.split('/').pop(), file: t.facts.file, on: t === now, n: (talks.get(t.key) ?? []).filter((m) => m.me).length })),
  pick: (key) => { const t = threads.find((x) => x.key === key); if (t) open(t, {}); },
  changed: keep,
}, () => now?.facts);

function open(t, about) { now = t; threads = [...threads.filter((x) => x.key !== t.key), t]; chat.switched(); chat.open(about); post({ type: 'title', text: t.facts.symbol?.name ?? t.facts.file.split('/').pop() }); keep(); }
el.addEventListener('click', (e) => {
  const b = e.target.closest('[data-line],[data-file],[data-do=ai]'); if (!b) return;
  if (b.dataset.do) post({ type: 'settings' }); else if (b.dataset.file) post({ type: 'goto', file: b.dataset.file, start: +b.dataset.at, end: +(b.dataset.to || b.dataset.at) }); else post({ type: 'goto', file: now.facts.file, start: +b.dataset.line, end: +(b.dataset.to || b.dataset.line) });
});
addEventListener('message', ({ data: m }) => {
  if (m.type === 'open') open({ key: chat.keyOf(m.facts), facts: m.facts, root: m.root }, m.about ?? {});
  if (m.type === 'colors') useColors(m.colors);
  if (m.type === 'ai') chat.refreshAi();
  if (m.type === 'aiPage' || m.type === 'get') { const [ok, no] = asks.get(m.id) ?? []; asks.delete(m.id); if (m.error) no?.(new Error(m.error)); else ok?.(m.result); }
  if (m.type === 'event') { running.get(m.id)?.(m.event); if (m.event.done || m.event.error || m.event.noAi) running.delete(m.id); }
});
const old = vscode.getState();
if (old?.threads?.length) {
  for (const [k, t] of old.talks ?? []) talks.set(k, t.map((m) => m.busy ? { ...m, busy: false, stopped: true } : m));
  threads = old.threads; open(threads.find((t) => t.key === old.at) ?? threads.at(-1), {});
}
vscode.postMessage({ type: 'ready' });
