// Small, safe Markdown: everything is escaped first, and only a few marks are turned back into tags.
export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function parseSections(text) {
  const out = {};
  const parts = ('\n' + text).split(/\n##\s+/);
  for (const p of parts.slice(1)) {
    const i = p.indexOf('\n');
    if (i < 0) continue; // the heading is still being written
    const name = p.slice(0, i).replace(/[*:#]/g, '').trim().toLowerCase(), body = p.slice(i + 1).trim();
    if (body) out[name] = out[name] ? `${out[name]}\n${body}` : body;
  }
  if (!parts[0].trim() || Object.keys(out).length) return out;
  return text.trim() && !/^\s*#/.test(text) ? { 'in short': text.trim() } : out;
}

function inline(s, total) {
  return s.split(/(`[^`\n]+`)/).map((p) => {
    if (/^`[^`]+`$/.test(p)) {
      const inner = p.slice(1, -1);
      return /^L\d+([-–]L?\d+)?$/.test(inner) ? refs(esc(inner), total) : `<code>${esc(inner)}</code>`;
    }
    return refs(esc(p), total).replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').replace(/(^|[\s(])\*([^*\s][^*]*)\*(?=[\s).,;:]|$)/g, '$1<em>$2</em>');
  }).join('');
}
function refs(s, total) {
  return s
    // "Shop.java L9" or "Shop.java (L9-11)" means that file, not the one on screen.
    .replace(/([\w@./\\-]+\.[a-z]{1,5}),?\s+(\(?)L(\d+)(?:\s?[-–]\s?L?(\d+))?(?!\w)/gi, (m, f, p, a, b) => `${f}:${a}${b ? `-${b}` : ''}`+ (p ? '\u0000' : ''))
    .replace(/\u0000\)?/g, '')
    .replace(/([\w@./\\-]+\.[a-z]{1,5}):(\d+)(?:-(\d+))?/gi, (m, f, a, b) => `<button class="link" data-file="${f}" data-at="${a}" data-to="${b ?? a}" title="${m}">${m.split(/[\\/]/).pop()}</button>`)
    .replace(/(?<![\w"-])L(\d+)(?:\s?[-–]\s?L?(\d+))?(?![\w"])/g, (m, a, b) => total === undefined ? m : total && (+a > total || +(b ?? 0) > total || +a < 1) ? `<span class="badref" title="There is no such line in this file">${m}</span>` : `<button class="link" data-line="${a}" data-to="${b ?? a}">${b ? `lines ${a} to ${b}` : `line ${a}`}</button>`);
}

export function renderMd(text, { total, inline: only } = {}) {
  if (only) return inline(text, total);
  const out = [];
  let list = null, para = [], fence = null;
  const flushP = () => { if (para.length) out.push(`<p>${inline(para.join(' '), total)}</p>`); para = []; };
  const flushL = () => { if (list) out.push(`<${list.t}${list.start > 1 ? ` start="${list.start}"` : ''}>${list.i.map((x) => `<li>${inline(x, total)}</li>`).join('')}</${list.t}>`); list = null; };
  for (const l of text.split('\n')) {
    if (/^\s*```/.test(l)) { if (fence) { out.push(`<pre><code>${esc(fence.join('\n'))}</code></pre>`); fence = null; } else { flushP(); flushL(); fence = []; } continue; }
    if (fence) { fence.push(l); continue; }
    const m = /^\s*(?:([-*•])|(\d+)[.)])\s+(.*)$/.exec(l);
    if (m) { flushP(); const t = m[1] ? 'ul' : 'ol'; if (list && list.t !== t) flushL(); list ??= { t, i: [], start: +(m[2] ?? 1) }; list.i.push(m[3]); continue; }
    if (!l.trim()) { flushP(); continue; }
    const h = /^#{3,6}\s+(.*)$/.exec(l);
    if (h) { flushP(); flushL(); out.push(`<h4>${inline(h[1], total)}</h4>`); continue; }
    if (list && /^\s{2,}/.test(l)) { list.i[list.i.length - 1] += ' ' + l.trim(); continue; }
    flushL(); para.push(l.trim());
  }
  if (fence) out.push(`<pre><code>${esc(fence.join('\n'))}</code></pre>`);
  flushP(); flushL();
  return out.join('');
}
