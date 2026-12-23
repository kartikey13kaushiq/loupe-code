// The settings page inside Loupe: which AI writes the explanations, its model, and adding more.
import { esc } from './md.js';

const PRESETS = [['OpenAI', 'https://api.openai.com/v1'], ['OpenRouter', 'https://openrouter.ai/api/v1'], ['Groq', 'https://api.groq.com/openai/v1'], ['Mistral', 'https://api.mistral.ai/v1'], ['DeepSeek', 'https://api.deepseek.com/v1'], ['LM Studio, on this computer', 'http://localhost:1234/v1'], ['Something else', '']];

/** ask(op, body): 'view' | 'save' | 'models' | 'test'. 'view' and 'save' give the whole page's data back. */
export async function renderAi(el, ask, { back, changed } = {}) {
  let v = null, open = null, adding = false, note = '', tried = null;
  const models = new Map();
  el.innerHTML = '<p class="wait"><span class="dot"></span>Looking for the AIs you have</p>';
  const err = (e) => { note = `<div class="note bad" role="alert"><p>${esc(e.message ?? e)}</p></div>`; draw(); };
  const save = async (body, after) => { try { v = await ask('save', body); note = ''; tried = null; after?.(); changed?.(v); draw(); return true; } catch (e) { err(e); return false; } };
  const fill = (id) => { const b = el.querySelector(`[data-models="${CSS.escape(id)}"]`); if (b) b.innerHTML = options(id); };
  const fetchModels = async (id) => { if (models.has(id)) return; models.set(id, null); let l; try { l = await ask('models', { id }); } catch { l = []; } models.set(id, l.map((m) => typeof m === 'string' ? { id: m, name: m } : m)); fill(id); label(); };
  const nameOf = (p) => models.get(p.id)?.find((m) => m.id === p.model)?.name ?? (p.modelName || p.model || '');
  /** Put versions on the page once they are known, without redrawing a form someone is typing in. */
  const label = () => { for (const s of el.querySelectorAll('[data-sub]')) { const p = v.list.find((x) => x.id === s.dataset.sub); if (p) s.textContent = sub(p); } const n = el.querySelector('.ai-now-model'), c = v.current; if (n && c) n.textContent = nameOf(c); };
  const sub = (p) => [nameOf(p) || (p.program && p.available ? 'Its own default model' : ''), p.note].filter(Boolean).join('. ');
  let find = '';
  const options = (id) => {
    const l = models.get(id), p = v.list.find((x) => x.id === id), fallback = p.program && id !== 'claude-code' && id !== 'copilot';
    if (l === null) return '<p class="where"><span class="dot"></span>Asking it which models it has</p>';
    if (!l?.length) return `<p class="where">${p.program && !p.available ? '' : 'It gave no list. Type the model name as it writes it.'}</p>`;
    const hit = l.filter((m) => `${m.id} ${m.name}`.toLowerCase().includes(find.toLowerCase())), show = find ? hit.slice(0, 60) : hit.slice(0, 40);
    const b = (m) => `<button type="button" class="model${m.id === (p.model ?? '') ? ' on' : ''}" data-m="${esc(m.id)}"><b>${esc(m.name)}</b><small>${esc(m.note ?? (m.name === m.id ? '' : m.id))}</small></button>`;
    return `${l.length > 12 ? `<input class="find" type="search" placeholder="Find among ${l.length} models" aria-label="Find a model" value="${esc(find)}">` : ''}<div class="models">${fallback && !find ? b({ id: '', name: 'Its own default', note: 'The program picks' }) : ''}${show.map(b).join('')}</div>${hit.length > show.length ? `<p class="where">${hit.length - show.length} more. Type part of a name to find them.</p>` : hit.length ? '' : '<p class="where">No model has that in its name.</p>'}`;
  };

  function row(p) {
    const on = v.choice === p.id, now = v.current?.id === p.id, o = open === p.id;
    const state = p.available ? 'Ready' : p.needsKey && !p.hasKey ? 'Needs a key' : p.hasUrl && (!p.url || !p.model) ? 'Not finished' : 'Not found';
    return `<li class="ai-row${on ? ' on' : ''}${p.available ? '' : ' off'}">
      <div class="ai-top"><button class="ai-pick" data-a="use" data-id="${esc(p.id)}" aria-pressed="${on}" ${p.available ? '' : 'disabled'}><i></i><span><b>${esc(p.label)}</b><small data-sub="${esc(p.id)}">${esc(sub(p))}</small></span></button><span class="ai-state ${p.available ? 'ok' : ''}">${now ? 'In use' : state}</span>${p.fixed ? '' : `<button class="link" data-a="open" data-id="${esc(p.id)}" aria-expanded="${o}">${o ? 'Close' : p.available ? 'Settings' : 'Set up'}</button>`}</div>
      ${o ? `<form class="ai-form" data-id="${esc(p.id)}">${p.caution ? `<p class="ai-care">${esc(p.caution)}</p>` : ''}${p.program && !p.available ? `<p>${esc(p.setUp ?? '')}</p><button class="link" type="button" data-a="look">Look for it again</button>` : ''}${p.hasUrl ? `${p.custom ? `<label>Name<input name="label" value="${esc(p.label)}"></label>` : ''}<label>Address<input name="url" value="${esc(p.url ?? '')}" placeholder="https://api.openai.com/v1" spellcheck="false"></label>` : ''}
        ${p.needsKey ? `<label>Key<input name="key" type="password" autocomplete="off" placeholder="${p.hasKey ? 'Saved. Type a new one to replace it' : p.custom ? 'Leave empty if it needs none' : 'Paste it here'}"></label>` : ''}
        ${p.program && !p.available ? '' : `<div class="ai-models" data-models="${esc(p.id)}">${options(p.id)}</div><label>Model<input name="model" value="${esc(p.model ?? '')}" placeholder="${p.id === 'ollama' ? 'The best one installed' : p.program ? 'Its own default' : 'Model name'}" spellcheck="false"></label>${p.id === 'claude-code' ? '<p class="where">To stay on one version, type its full name, such as claude-opus-5-5.</p>' : ''}`}
        <div class="ai-do">${p.program && !p.available ? '' : `<button class="solid" type="submit">${p.available ? 'Save and use' : 'Save'}</button>`}${p.hasKey ? '<button class="link" type="button" data-a="unkey">Remove the key</button>' : ''}${p.custom ? '<button class="link" type="button" data-a="remove">Remove this AI</button>' : ''}</div></form>` : ''}</li>`;
  }
  function draw() {
    const keep = document.activeElement?.closest?.('.ai-form') && el.contains(document.activeElement) ? [...el.querySelectorAll('.ai-form input, .ai-form textarea')].map((i) => [i.closest('form').dataset.id, i.name, i.value]) : [];
    const cur = v.current, groups = [['From this editor', v.list.filter((p) => p.fixed)], ['Connections', v.list.filter((p) => !p.fixed)]].filter((g) => g[1].length);
    el.innerHTML = `${back ? '<button class="link" data-a="back">Back</button>' : ''}<h2>AI and models</h2>
      <p class="ai-now">${cur ? `<b>${esc(cur.label)}</b>${nameOf(cur) ? ` with <b class="ai-now-model">${esc(nameOf(cur))}</b>` : ''} writes your explanations. <button class="link" data-a="test">Try it</button>` : v.choice === 'none' ? 'No AI is in use. Loupe shows only what it works out itself.' : 'No AI is ready yet. Set one up below. Maps, walks, ways out and tests work without one.'}</p>
      ${tried ? `<div class="note${tried.bad ? ' bad' : ''}" role="status"><p>${esc(tried.text)}</p></div>` : ''}${note}
      <ul class="ai-list"><li class="ai-row${v.choice === 'auto' ? ' on' : ''}"><div class="ai-top"><button class="ai-pick" data-a="use" data-id="auto" aria-pressed="${v.choice === 'auto'}"><i></i><span><b>Pick for me</b><small>Uses the first one that is ready</small></span></button></div></li></ul>
      ${groups.map(([t, l]) => `${groups.length > 1 ? `<h3>${t}</h3>` : ''}<ul class="ai-list">${l.map(row).join('')}</ul>`).join('')}
      ${adding ? `<form class="ai-form add" data-id=""><h3>Add another AI</h3><p class="where">Any service that speaks the OpenAI format.</p><div class="ai-models">${PRESETS.map(([n, u]) => `<button class="chip" type="button" data-u="${esc(u)}" data-n="${esc(n.split(',')[0])}">${esc(n)}</button>`).join('')}</div>
        <label>Name<input name="label" placeholder="What to call it"></label><label>Address<input name="url" placeholder="https://" spellcheck="false"></label><label>Key<input name="key" type="password" autocomplete="off" placeholder="Leave empty if it needs none"></label><label>Model<input name="model" placeholder="You can pick this after saving" spellcheck="false"></label>
        <div class="ai-do"><button class="solid" type="submit">Add it</button><button class="link" type="button" data-a="noadd">Cancel</button></div></form>` : '<button class="ai-add" data-a="add">Add another AI</button>'}
      <ul class="ai-list"><li class="ai-row${v.choice === 'none' ? ' on' : ''}"><div class="ai-top"><button class="ai-pick" data-a="use" data-id="none" aria-pressed="${v.choice === 'none'}"><i></i><span><b>No AI</b><small>Only what Loupe works out itself</small></span></button></div></li></ul>
      <section class="ai-second"><h3>Second look for mistakes</h3><p class="where">The AI reads the code once more, with one job: find what is wrong. Small models such as Haiku catch a few more mistakes this way. It costs one more question each time.</p><div class="ai-three" role="group" aria-label="Second look">${[['auto', 'For small models'], ['always', 'Always'], ['never', 'Never']].map(([k, t]) => `<button type="button" data-a="second" data-id="${k}" aria-pressed="${(v.secondLook ?? 'auto') === k}">${t}</button>`).join('')}</div></section>
      <form class="ai-form notes" data-id="notes"><h3>Tell it about you</h3><p class="where">Added to every explanation. For example: "I know Java well but am new to Python. Compare with Java."</p><textarea name="notes" rows="3" maxlength="1000">${esc(v.notes ?? '')}</textarea><div class="ai-do"><button class="solid" type="submit">Save</button></div></form>
      <p class="where">The code you select, and the code closely tied to it, is sent to the AI in use. Keys are kept as plain text in the .loupe folder of your home folder, and go only to their own service.</p>`;
    for (const [id, n, val] of keep) { const i = el.querySelector(`.ai-form[data-id="${CSS.escape(id)}"] [name=${n}]`); if (i) i.value = val; }
    if (open) { const p = v.list.find((x) => x.id === open); if (!p?.program || p.available) fetchModels(open); }
    const c = v.list.find((p) => p.id === v.current?.id); if (c?.program) fetchModels(c.id); // so its version shows
  }
  el.onclick = async (ev) => {
    const b = ev.target.closest('button'); if (!b || !v) return;
    const f = b.closest('form'), id = b.dataset.id ?? f?.dataset.id;
    if (b.dataset.m !== undefined) { f.elements.model.value = b.dataset.m; for (const c of f.querySelectorAll('.model')) c.classList.toggle('on', c === b); return; }
    if (b.dataset.u !== undefined) { f.elements.url.value = b.dataset.u; f.elements.label.value = b.dataset.u ? b.dataset.n : ''; for (const c of f.querySelectorAll('.chip')) c.classList.toggle('on', c === b); (b.dataset.u ? f.elements.key : f.elements.label).focus(); return; }
    const a = b.dataset.a; if (!a) return;
    ev.stopPropagation();
    if (a === 'back') back();
    if (a === 'second') save({ secondLook: id });
    if (a === 'use') save({ use: id });
    if (a === 'open') { open = open === id ? null : id; find = ''; adding = false; note = ''; draw(); }
    if (a === 'look') { try { v = await ask('view', { refresh: true }); note = v.list.find((p) => p.id === id)?.available ? '' : '<div class="note"><p>Still not found. If you just installed it, close this program fully and open it again.</p></div>'; draw(); } catch (e) { err(e); } }
    if (a === 'add') { adding = true; open = null; draw(); el.querySelector('.add input')?.focus(); }
    if (a === 'noadd') { adding = false; draw(); }
    if (a === 'unkey') save({ id, key: '' });
    if (a === 'remove') save({ id, remove: true }, () => { open = null; });
    if (a === 'test') { tried = { text: 'Asking it for one word' }; draw(); const t = Date.now(); try { const r = await ask('test', {}); tried = { text: `It answered "${r.text.trim().slice(0, 60)}" in ${((Date.now() - t) / 1000).toFixed(1)} seconds${r.model ? `, using ${r.model}` : ''}.` }; } catch (e) { tried = { bad: true, text: e.message ?? String(e) }; } draw(); }
  };
  el.oninput = (ev) => { if (!ev.target.matches('.find')) return; find = ev.target.value; const id = ev.target.closest('form').dataset.id; fill(id); const i = el.querySelector('.find'); i?.focus(); i?.setSelectionRange(find.length, find.length); };
  el.onsubmit = async (ev) => {
    ev.preventDefault(); const f = ev.target, d = Object.fromEntries(new FormData(f)), id = f.dataset.id;
    if (id === 'notes') { if (await save({ notes: d.notes })) { tried = { text: 'Saved. New explanations will use it.' }; draw(); } return; }
    for (const k in d) d[k] = d[k].trim();
    if (!d.key) delete d.key;
    if (d.key || d.url) models.delete(id);
    if (!id) { const was = new Set(v.list.map((x) => x.id)); await save({ ...d, add: true }, () => { adding = false; const n = v.list.find((x) => !was.has(x.id)); open = n && !n.model ? n.id : null; }); } else if (await save({ ...d, id }, () => { const p = v.list.find((x) => x.id === id); open = p?.available ? null : id; }) && !open && v.choice !== id) await save({ use: id });
  };
  try { v = await ask('view', {}); draw(); } catch (e) { el.innerHTML = `<h2>AI and models</h2><div class="note bad"><p>${esc(e.message ?? e)}</p></div>`; }
}
