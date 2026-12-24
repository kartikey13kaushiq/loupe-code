import * as vscode from 'vscode';
import { codeColors } from './theme.mjs';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import { Engine, MODES } from '../core/engine.mjs';
import { setWasmDir } from '../core/parser.mjs';
import { getProvider, loadConfig, aiView, aiSave, aiModels, aiTest } from '../core/ai.mjs';
import { extFor } from '../core/langs.mjs';
import { parseSections } from '../ui/md.js';

const VS_LANG = { javascriptreact: 'javascript', typescriptreact: 'tsx', c: 'cpp' };

export function activate(ctx) {
  setWasmDir(path.join(ctx.extensionPath, 'dist', 'wasm'));
  const engines = new Map();
  let lens = false, panel = null, panelReady = null, last = null, timer = null, current = null;
  let mode = ctx.globalState.get('mode', 'simple');
  const stops = new Map();
  const cfg = () => vscode.workspace.getConfiguration('loupe');

  /* ---------- engine ---------- */
  function engineFor(root) {
    if (!engines.has(root)) {
      const e = new Engine(root);
      e.editor = editorLinks(root);
      e.onConfirmed = async (file, start, end) => { if (panel && current?.e === e) { const facts = await e.facts(file, start, end); panel.webview.postMessage({ type: 'update', facts }); if (marked?.facts.file === facts.file && marked.facts.start === facts.start && marked.facts.end === facts.end) { marked.facts = facts; mark(); } } };
      e.opening = vscode.window.withProgress({ location: vscode.ProgressLocation.Window, title: 'Loupe is reading the project' }, () => e.open());
      e.opening.then(undefined, () => engines.delete(root));
      engines.set(root, e);
    }
    return engines.get(root);
  }
  /** The language tools already in this editor: Java, Python, C#, TypeScript and so on. */
  function editorLinks(root) {
    const ask = async (command, file, row, col) => {
      const uri = vscode.Uri.file(path.join(root, file));
      const l = await vscode.commands.executeCommand(command, uri, new vscode.Position(row, col)).then((x) => x, () => null) ?? [];
      return l.map((d) => ({ u: d.targetUri ?? d.uri, r: d.targetSelectionRange ?? d.targetRange ?? d.range })).filter((d) => d.u && d.r)
        .map((d) => ({ path: d.u.scheme === 'file' ? d.u.fsPath : path.join(path.parse(root).root, 'elsewhere', 'library'), row: d.r.start.line, col: d.r.start.character })); // jdt:// and the like are libraries
    };
    return { name: 'your editor', definitions: (...a) => ask('vscode.executeDefinitionProvider', ...a), references: (...a) => ask('vscode.executeReferenceProvider', ...a) };
  }
  /** Engine and file name for a document, with unsaved edits included. */
  async function locate(doc) {
    const folder = doc.uri.scheme === 'file' && vscode.workspace.getWorkspaceFolder(doc.uri);
    if (folder) {
      const e = engineFor(folder.uri.fsPath);
      await e.opening;
      const rel = e.ws.rel(doc.uri.fsPath);
      if (doc.isDirty) await e.ws.setText(rel, doc.getText()); else e.ws.clearText(rel);
      return { e, rel };
    }
    if (doc.uri.scheme === 'file') { const e = engineFor(path.dirname(doc.uri.fsPath)); await e.opening; return { e, rel: path.basename(doc.uri.fsPath) }; }
    const id = VS_LANG[doc.languageId] ?? doc.languageId;
    const dir = path.join(os.homedir(), '.loupe', 'pasted');
    fs.mkdirSync(dir, { recursive: true });
    const e = engineFor(dir);
    await e.opening;
    const rel = `unsaved.${extFor(id)}`;
    await e.ws.setText(rel, doc.getText());
    return { e, rel, doc };
  }
  const span = (sel) => {
    // A selection that ends at the very start of a line does not include that line.
    const end = !sel.isEmpty && sel.end.character === 0 && sel.end.line > sel.start.line ? sel.end.line - 1 : sel.end.line;
    return [sel.start.line + 1, end + 1];
  };
  const usable = (ed) => ed && ['file', 'untitled'].includes(ed.document.uri.scheme);

  /* ---------- AI ---------- */
  async function editorModels() { try { return await vscode.lm.selectChatModels(); } catch { return []; } }
  const cheapFirst = (l) => [/haiku/i, /sonnet/i, /mini|flash|lite/i].map((re) => l.find((m) => re.test(`${m.family} ${m.name}`))).find(Boolean) ?? l[0];
  function fromModel(m) {
    return { id: 'editor', label: m.name, model: m.id, stream: async ({ system, user }, { onText, signal }) => {
      const stop = new vscode.CancellationTokenSource();
      signal?.addEventListener('abort', () => stop.cancel(), { once: true });
      try {
        const r = await m.sendRequest([vscode.LanguageModelChatMessage.User(`${system}\n\n${user}`)], { justification: 'Loupe explains the code you selected.' }, stop.token);
        let t = '';
        for await (const p of r.text) { t += p; onText(p); }
        return t;
      } catch (err) {
        if (err instanceof vscode.LanguageModelError && err.code === vscode.LanguageModelError.NoPermissions.name) throw new Error('Loupe needs your permission to use this model. Try again and choose Allow.');
        throw err;
      }
    } };
  }
  async function provider() {
    const pick = ctx.globalState.get('ai', 'auto');
    if (pick === 'none') return null;
    if (pick.startsWith('editor:')) { const m = (await editorModels()).find((x) => x.id === pick.slice(7)); if (m) return fromModel(m); }
    if (pick === 'auto') { const l = await editorModels(); const c = l.filter((m) => m.vendor === 'copilot'); if (l.length) return fromModel(cheapFirst(c.length ? c : l)); return getProvider(loadConfig()); }
    return getProvider({ ...loadConfig(), provider: pick });
  }
  /** The settings page: this editor's own models (Copilot) first, then everything Loupe can use by itself. */
  async function chooseAi() { await openPanel(); panel?.webview.postMessage({ type: 'settings' }); }
  async function aiPage(op, body) {
    if (op === 'models') return body.id.startsWith('editor:') ? [] : aiModels(body.id);
    if (op === 'test') { const p = await provider(); return aiTest(p ?? undefined); }
    if (op === 'save' && body.use) { if (body.use.startsWith('editor:') || ['auto', 'none'].includes(body.use)) { await ctx.globalState.update('ai', body.use); return aiPage('view'); } await ctx.globalState.update('ai', body.use); }
    const v = op === 'save' ? await aiSave(body.use ? { ...body, use: undefined } : body) : await aiView();
    if (op === 'save' && body.add) { const mine = v.list.filter((p) => p.custom).at(-1); if (mine?.available) await ctx.globalState.update('ai', mine.id); }
    if (op === 'save' && body.remove && ctx.globalState.get('ai') === body.id) await ctx.globalState.update('ai', 'auto');
    const models = await editorModels(), cur = await provider();
    return { ...v, choice: ctx.globalState.get('ai', 'auto'), current: cur && { id: cur.id === 'editor' ? `editor:${cur.model}` : cur.id, label: cur.label, model: cur.id === 'editor' ? '' : cur.model, modelName: cur.id === 'editor' ? '' : cur.modelName },
      list: [...models.map((m) => ({ id: `editor:${m.id}`, label: m.name, note: m.vendor === 'copilot' ? 'Uses your Copilot plan' : `From ${m.vendor}`, available: true, fixed: true })), ...v.list] };
  }

  /* ---------- the colours of the theme ---------- */
  function sendColors() {
    const w = vscode.workspace.getConfiguration('workbench'), k = vscode.window.activeColorTheme.kind, K = vscode.ColorThemeKind;
    const auto = vscode.workspace.getConfiguration('window').get('autoDetectColorScheme'), name = auto ? w.get({ [K.Dark]: 'preferredDarkColorTheme', [K.Light]: 'preferredLightColorTheme', [K.HighContrast]: 'preferredHighContrastColorTheme', [K.HighContrastLight]: 'preferredHighContrastLightColorTheme' }[k]) : w.get('colorTheme');
    const colors = codeColors(vscode.extensions.all, name);
    for (const t of [panel, chatTab]) t?.webview.postMessage({ type: 'colors', colors });
  }

  /* ---------- what every Loupe tab may ask for ---------- */
  async function serve(m, w, stops, engineOf) {
    const post = (x) => { try { w.postMessage(x); } catch { /* the tab was closed */ } };
    const reply = (work) => work.then((result) => ({ result }), (e) => ({ error: String(e.message ?? e) })).then((r) => post({ type: m.type, id: m.id, ...r }));
    if (m.type === 'get') reply(answer(m.op, m.body ?? {}, engineOf(m)));
    if (m.type === 'aiPage') { await reply(aiPage(m.op, m.body ?? {})); if (m.op === 'save') chatTab?.webview.postMessage({ type: 'ai' }); }
    if (m.type === 'copy') vscode.env.clipboard.writeText(m.text);
    if (m.type === 'handover') openAgent(null, `Explain this part of the code to me, and answer my question if there is one. ${m.text}`);
    if (m.type === 'stop') { stops.get(m.id)?.abort(); stops.delete(m.id); }
    if (m.type === 'goto') { const e = engineOf(m); if (e) { if (current?.e !== e) current = { e, column: vscode.ViewColumn.One }; await goto(m.file, m.start, m.end).catch(() => vscode.window.showWarningMessage(`Loupe: ${m.file} is not there any more.`)); } }
    if (m.type === 'explain') {
      const ac = new AbortController(); stops.set(m.id, ac);
      const send = (event) => post({ type: 'event', id: m.id, event });
      const e = engineOf(m);
      try {
        const p = await provider();
        if (!p) return send({ noAi: true });
        const named = (m) => `${p.label}${m && p.id !== 'editor' ? ` (${m})` : ''}`;
        send({ ai: named(p.modelName) }); p.onModel = (m) => send({ ai: named(m) });
        const args = { ...m.body, provider: p, signal: ac.signal, onText: (t) => send({ t }), onSecond: () => send({ second: 'busy' }) };
        const r = m.body.chat ? await e.chat(args) : m.body.explore !== undefined ? await e.explainExplore(args) : m.body.overview ? await e.explainOverview(args) : await e.explain(args);
        send({ done: true, cached: r.cached, check: r.check ?? null, found: r.found ?? [], second: r.second ?? null, ...(r.mended ? { text: r.text } : {}) });
        if (!m.body.chat && !m.body.overview && m.body.explore === undefined) finished({ ...m.body, text: r.text, engine: e });
      } catch (err) { if (!ac.signal.aborted) send({ error: String(err.message ?? err) }); } finally { stops.delete(m.id); }
    }
  }

  /* ---------- the chat: a tab of its own, to be dragged anywhere ---------- */
  let chatTab = null, chatReady = null;
  function setUpChat(tab) {
    const ui = vscode.Uri.joinPath(ctx.extensionUri, 'dist', 'ui'), stops = new Map(), w = tab.webview, u = (f) => w.asWebviewUri(vscode.Uri.joinPath(ui, f));
    let ready; chatReady = new Promise((r) => { ready = r; }); chatTab = tab;
    w.options = { enableScripts: true, localResourceRoots: [ui] }; tab.iconPath = vscode.Uri.joinPath(ui, 'icon.svg');
    w.onDidReceiveMessage(async (m) => {
      if (m.type === 'ready') { sendColors(); ready(); }
      if (m.type === 'title') tab.title = `Chat: ${m.text.split('.').pop()}`;
      if (m.type === 'settings') chooseAi();
      if (m.type === 'window') { tab.reveal(undefined, false); await vscode.commands.executeCommand('workbench.action.moveEditorToNewWindow').then(undefined, () => vscode.window.showInformationMessage('This editor cannot open a second window. You can still drag the tab.')); }
      serve(m, w, stops, (x) => owner(x.root));
    });
    tab.onDidDispose(() => { for (const s of stops.values()) s.abort(); if (chatTab === tab) chatTab = null; });
    w.html = page(w, u, 'chattab.js', '<div id="chat" class="view chat-tab"></div>');
  }
  async function openChat(facts, about, root) {
    // One line was selected: the chat still gets the function around it, with that line as the subject.
    const e = owner(root); if (facts.symbol && facts.start === facts.end) { const f = await e?.look(facts.file, facts.start).catch(() => null); if (f) { about = { line: facts.start, ...about, ...(about?.line ? {} : { line: facts.start }) }; facts = f; } }
    if (!chatTab) setUpChat(vscode.window.createWebviewPanel('loupe.chat', 'Loupe chat', { viewColumn: panel?.viewColumn ? Math.min(9, panel.viewColumn + 1) : vscode.ViewColumn.Beside }, { enableScripts: true, retainContextWhenHidden: true }));
    else chatTab.reveal(undefined, false);
    await chatReady; chatTab?.webview.postMessage({ type: 'open', facts, about, root: root ?? current?.e.ws.root });
  }
  ctx.subscriptions.push(vscode.window.registerWebviewPanelSerializer('loupe.chat', { deserializeWebviewPanel: async (tab) => setUpChat(tab) }));
  const page = (w, u, script, body) => `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src ${w.cspSource}; style-src ${w.cspSource} 'unsafe-inline'; font-src ${w.cspSource}; img-src ${w.cspSource} data:"><link rel="stylesheet" href="${u('panel.css')}"></head><body>${body}<script type="module" src="${u(script)}"></script></body></html>`;

  /* ---------- panel ---------- */
  function openPanel() {
    if (panel) { if (!panel.visible) panel.reveal(undefined, true); return panelReady; }
    const ui = vscode.Uri.joinPath(ctx.extensionUri, 'dist', 'ui');
    panel = vscode.window.createWebviewPanel('loupe', 'Loupe', { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true }, { enableScripts: true, retainContextWhenHidden: true, localResourceRoots: [ui] });
    panel.iconPath = vscode.Uri.joinPath(ui, 'icon.svg');
    const w = panel.webview, u = (f) => w.asWebviewUri(vscode.Uri.joinPath(ui, f));
    let ready; panelReady = new Promise((r) => { ready = r; });
    w.onDidReceiveMessage(async (m) => {
      if (m.type === 'ready') { sendColors(); w.postMessage({ type: 'trail', data: ctx.workspaceState.get('trail') }); ready(); }
      if (m.type === 'trail') ctx.workspaceState.update('trail', m.data);
      if (m.type === 'inspect') inspect(m);
      if (m.type === 'overview') overview(m.root, m.back);
      if (m.type === 'chat') openChat(m.facts, m.about, m.root);
      if (m.type === 'mode') { mode = m.mode; ctx.globalState.update('mode', mode); bar(); }
      if (m.type === 'walk') walkTo(m.at);
      if (m.type === 'explore') { const e = owner(m.root); if (e) exploreAt(e, m.path, m); }
      serve(m, w, stops, () => current?.e);
    });
    panel.onDidDispose(() => { for (const s of stops.values()) s.abort(); stops.clear(); panel = null; clearMarks(); walkTo(null); });
    w.html = page(w, u, 'panel.js', '<nav id="trail" class="trail" aria-label="Where you have been" hidden></nav><div id="hello">Select some code to see it explained here.</div><div id="card" class="view" hidden></div><div id="page" class="view" hidden></div>');
    return panelReady;
  }

  /** The engine of a project the panel has shown before. */
  const owner = (root) => root && (engines.has(root) || fs.existsSync(root)) ? engineFor(root) : current?.e;
  const isPage = (e) => e?.ws.root === path.join(os.homedir(), '.loupe', 'pasted');
  async function answer(op, b, e) {
    if (!e) return null;
    if (op === 'callers') return e.callers(b.file, b.line);
    if (op === 'starters') return e.starters(b);
    if (op === 'docs') return docsOf(b);
    throw new Error('Unknown request.');
  }
  /** What the editor's own language tools say about a name: Javadoc, docstrings, type definitions. */
  async function docsOf({ file, line, name }) {
    if (current.doc) return null;
    const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(current.e.ws.abs(current.e.ws.safeRel(file)))), leaf = String(name).split(/[.:]+/).pop();
    for (let n = line - 1; n < Math.min(doc.lineCount, line + 2); n++) {
      const at = new RegExp(`\\b${leaf.replace(/\W/g, '\\$&')}\\b`).exec(doc.lineAt(n).text); if (!at) continue;
      asking = true; let l; try { l = await vscode.commands.executeCommand('vscode.executeHoverProvider', doc.uri, new vscode.Position(n, at.index + 1)); } finally { asking = false; }
      const t = (l ?? []).flatMap((h) => h.contents).map((c) => typeof c === 'string' ? c : c.value ?? '').filter(Boolean).join('\n\n').replace(/\]\((command|jdt|file):[^)]*\)/g, ']').replace(/<[^>\n]+>/g, '');
      return t.length > 2500 ? `${t.slice(0, 2500)}\n\n(cut here)` : t;
    }
    return null;
  }
  let asking = false; // Loupe's own hover stays out of what it asks the others
  /** Move Loupe to the function around a line: open it, mark the line, show it in the panel. */
  async function inspect({ file, line, end, name, root, how, back }) {
    try {
      const e = owner(root); if (!e) return;
      await e.opening;
      const doc = current?.e === e ? current.doc : undefined;
      if (isPage(e) && !doc) throw new Error('That was in unsaved code that is no longer open.');
      let f;
      if (back && name) { const [a, b] = await e.find(file, line, end ?? line, name); f = await e.facts(file, a, b); } else f = back ? await e.facts(file, line, end ?? line) : await e.look(file, line);
      if (current?.e !== e) current = { e, column: current?.column ?? vscode.ViewColumn.One };
      const ed = await goto(f.file, back ? f.start : line, back ? f.start : line);
      // The cursor comes along, so "Ask about this line" and the arrow keys start from here.
      const at = new vscode.Position(Math.min(back ? f.start : line, ed.document.lineCount) - 1, 0); ed.selection = new vscode.Selection(at, at);
      current = { e, doc, column: ed.viewColumn };
      setMarks(ed.document, f);
      await openPanel();
      panel?.webview.postMessage({ type: 'show', facts: f, mode, moved: true, how, back, root: e.ws.root });
    } catch (err) { vscode.window.showWarningMessage(/ENOENT|no such file/i.test(err.message) ? `Loupe: ${file} is not there any more.` : `Loupe: ${err.message ?? err}`); }
  }

  async function goto(file, start, end) {
    let ed;
    if (current.doc) ed = await vscode.window.showTextDocument(current.doc, { viewColumn: current.column, preserveFocus: true });
    else {
      const uri = vscode.Uri.file(current.e.ws.abs(current.e.ws.safeRel(file)));
      const col = vscode.window.visibleTextEditors.find((x) => x.document.uri.fsPath === uri.fsPath)?.viewColumn ?? current.column ?? vscode.ViewColumn.One;
      ed = await vscode.window.showTextDocument(uri, { viewColumn: col, preserveFocus: true, preview: true });
    }
    // The code and Loupe side by side, never one on top of the other.
    if (panel && panel.viewColumn === ed.viewColumn) panel.reveal((ed.viewColumn ?? 1) + 1, true);
    const n = ed.document.lineCount, a = Math.min(Math.max(1, start), n) - 1, b = Math.min(Math.max(start, end || start), n) - 1;
    ed.revealRange(new vscode.Range(a, 0, b, 0), vscode.TextEditorRevealType.InCenterIfOutsideViewport);
    ed.setDecorations(flash, [new vscode.Range(a, 0, b, 0)]);
    setTimeout(() => ed.setDecorations(flash, []), 1800);
    return ed;
  }
  const flash = vscode.window.createTextEditorDecorationType({ isWholeLine: true, backgroundColor: new vscode.ThemeColor('editor.findMatchHighlightBackground') });

  /* ---------- marks in the code: what is explained, where it starts, where it can be left ---------- */
  const V = vscode.OverviewRulerLane, tint = (c) => new vscode.ThemeColor(c);
  const side = (color, word, lane = V.Right) => vscode.window.createTextEditorDecorationType({ isWholeLine: true, overviewRulerColor: tint(color), overviewRulerLane: lane, after: { color: tint(color), margin: '0 0 0 2.5em', fontStyle: 'italic' }, borderColor: tint(color), borderStyle: 'solid', borderWidth: '0 0 0 4px', gutterIconPath: vscode.Uri.joinPath(ctx.extensionUri, 'media', `${word}.svg`), gutterIconSize: 'contain' });
  const marks = {
    area: vscode.window.createTextEditorDecorationType({ isWholeLine: true, backgroundColor: tint('loupe.area'), borderColor: tint('loupe.entry'), borderStyle: 'solid', borderWidth: '0 0 0 2px', overviewRulerColor: tint('loupe.entry'), overviewRulerLane: V.Left }),
    entry: side('loupe.entry', 'entry'), exit: side('loupe.exit', 'exit'), error: side('loupe.error', 'error'),
  };
  const walkMark = vscode.window.createTextEditorDecorationType({ isWholeLine: true, backgroundColor: tint('loupe.walk'), borderColor: tint('loupe.entry'), borderStyle: 'solid', borderWidth: '0 0 0 6px', overviewRulerColor: tint('loupe.entry'), overviewRulerLane: V.Full });
  /** The walk through the chart is on these lines now. */
  async function walkTo(w) {
    for (const ed of vscode.window.visibleTextEditors) ed.setDecorations(walkMark, []);
    if (!w || !current) return;
    let ed;
    if (current.doc) ed = vscode.window.visibleTextEditors.find((x) => x.document === current.doc);
    else { const p = vscode.Uri.file(current.e.ws.abs(current.e.ws.safeRel(w.file))); ed = vscode.window.visibleTextEditors.find((x) => x.document.uri.fsPath === p.fsPath) ?? await vscode.window.showTextDocument(p, { viewColumn: current.column ?? vscode.ViewColumn.One, preserveFocus: true }); }
    if (!ed) return;
    const n = ed.document.lineCount, r = new vscode.Range(Math.min(w.start, n) - 1, 0, Math.min(w.end, n) - 1, 0);
    ed.setDecorations(walkMark, [r]); ed.revealRange(r, vscode.TextEditorRevealType.InCenterIfOutsideViewport);
  }
  let marked = null; // { uri, version, facts, stops }
  const short = (t, n = 60) => t.length > n ? `${t.slice(0, n - 1)}…` : t;
  function wipe() { for (const ed of vscode.window.visibleTextEditors) for (const m of Object.values(marks)) ed.setDecorations(m, []); }
  function clearMarks() { marked = null; wipe(); vscode.commands.executeCommand('setContext', 'loupe.marked', false); }
  function mark() {
    wipe();
    if (!marked || !cfg().get('marks', true)) return;
    const { facts: f } = marked, w = f.ways, a = f.scope === 'whole' ? f.symbol.start : f.start, b = f.scope === 'whole' ? f.symbol.end : f.end;
    for (const ed of vscode.window.visibleTextEditors) {
      if (ed.document.uri.toString() !== marked.uri) continue;
      const n = ed.document.lineCount, row = (l) => Math.min(Math.max(1, l), n) - 1, line = (l, contentText, hoverMessage) => ({ range: new vscode.Range(row(l), 0, row(l), 1e4), hoverMessage, renderOptions: { after: { contentText } } });
      ed.setDecorations(marks.area, [new vscode.Range(row(a), 0, row(b), 0)]);
      if (!w) continue;
      const from = f.calledBy.slice(0, 6), who = new vscode.MarkdownString(from.length ? `**Entered from**\n\n${from.map((c) => `- ${code(c.name)} ${plainText(c.file)}:${c.line}`).join('\n')}${f.calledByTotal > 6 ? `\n- and ${f.calledByTotal - 6} more` : ''}` : f.framework?.caller ? outsideWords(f.framework.caller).replace(/^\$\(plug\) /, '') : 'Loupe found nothing that calls it by name.');
      ed.setDecorations(marks.entry, [line(w.entry.line, `→ entry${f.scope === 'whole' && f.calledByTotal ? `, used in ${f.calledByTotal} place${f.calledByTotal > 1 ? 's' : ''}` : f.scope === 'whole' && f.framework?.caller ? `, ${f.framework.caller.sure ? '' : 'probably '}called by ${f.framework.caller.by}` : ''}`, f.scope === 'whole' ? who : undefined)]);
      const word = (x) => x.kind === 'error' ? '← exit: stops with an error' : x.kind === 'return' ? '← exit' : x.kind === 'end' ? '← exit: end of the function' : `↓ ${x.text}`;
      const one = (x, i, l) => line(x.line, `${word(x)}${l.length > 1 && x.kind !== 'on' ? ` (${i + 1} of ${l.length})` : ''}${x.when ? `, ${short(x.when)}` : ''}`);
      const out = w.exits.map(one);
      ed.setDecorations(marks.exit, out.filter((_, i) => w.exits[i].kind !== 'error')); ed.setDecorations(marks.error, out.filter((_, i) => w.exits[i].kind === 'error'));
    }
  }
  function setMarks(doc, facts) {
    marked = { uri: doc.uri.toString(), facts, stops: [...new Set([facts.ways?.entry.line ?? facts.start, ...(facts.ways?.exits ?? []).map((x) => x.line)])].sort((x, y) => x - y) };
    vscode.commands.executeCommand('setContext', 'loupe.marked', true);
    mark();
  }
  /** Walk from the entry to each exit and round again. */
  async function nextStop() {
    if (!marked) return vscode.window.showInformationMessage('Explain some code first. Loupe then marks where it starts and where it can be left.');
    const ed = vscode.window.visibleTextEditors.find((x) => x.document.uri.toString() === marked.uri) ?? await vscode.window.showTextDocument(vscode.Uri.parse(marked.uri));
    const l = marked.stops, now = ed.selection.active.line + 1, to = l.find((x) => x > now) ?? l[0], p = new vscode.Position(Math.min(to, ed.document.lineCount) - 1, ed.document.lineAt(Math.min(to, ed.document.lineCount) - 1).firstNonWhitespaceCharacterIndex);
    ed.selection = new vscode.Selection(p, p);
    ed.revealRange(new vscode.Range(p, p), vscode.TextEditorRevealType.InCenterIfOutsideViewport);
    vscode.window.showTextDocument(ed.document, { viewColumn: ed.viewColumn, preserveFocus: false });
  }

  /* ---------- explaining ---------- */
  async function explain(ed, sel = ed.selection, m = mode, ask = null) {
    try {
      const { e, rel, doc } = await locate(ed.document);
      const [a, b] = span(sel);
      if (ask) { const f = a === b ? await e.look(rel, a) : await e.facts(rel, a, b); return void await openChat(f, ask, e.ws.root); }
      let facts = await e.facts(rel, a, b);
      // Nothing selected: the function around the line says more than the line alone. Very long ones stay with the line.
      if (sel.isEmpty && facts.symbol && facts.symbol.kind !== 'class' && facts.symbol.end - facts.symbol.start < 300) facts = await e.facts(rel, facts.symbol.start, facts.symbol.end);
      mode = m;
      current = { e, doc, column: ed.viewColumn };
      setMarks(ed.document, facts);
      await openPanel();
      panel?.webview.postMessage({ type: 'show', facts, mode, root: e.ws.root });
      bar();
    } catch (err) { vscode.window.showErrorMessage(`Loupe: ${err.message ?? err}`); }
  }
  /** The answer is in: show it in a popup over the selection too. */
  function finished(r) {
    last = r;
    const ed = vscode.window.activeTextEditor;
    if (!lens || !ed || ed.selection.isEmpty || !cfg().get('popup', true)) return;
    const [a, b] = span(ed.selection);
    if (current?.e === r.engine && a <= r.start && b >= r.end) vscode.commands.executeCommand('editor.action.showHover', { focus: 'noAutoFocus' });
  }

  const status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 90);
  status.command = 'loupe.toggle';
  function bar() {
    status.text = lens ? `$(search) Loupe: ${MODES[mode]}` : '$(search) Loupe off';
    status.tooltip = lens ? 'Rest the mouse on a line for a short note, and click the note to open Loupe. Click here to turn the notes off.' : 'Click to turn on the notes that appear when the mouse rests on a line';
    status.show();
  }
  function setLens(on) { lens = on; vscode.commands.executeCommand('setContext', 'loupe.on', on); bar(); if (!on) clearMarks(); if (on && usable(vscode.window.activeTextEditor)) locate(vscode.window.activeTextEditor.document).catch(() => {}); }

  const code = (s) => '`' + String(s).replace(/`/g, "'") + '`';
  const cmd = (label, id, arg) => `[${label}](command:${id}${arg === undefined ? '' : `?${encodeURIComponent(JSON.stringify([arg]))}`})`;
  const plainText = (s) => s.split(/(`[^`\n]+`)/).map((p) => p[0] === '`' ? p : p.replace(/[\\<>[\]!]/g, '\\$&')).join('');

  const outsideWords = (c) => `$(plug) ${c.sure ? '' : 'Probably: '}${plainText(c.by)} ${c.by === 'other projects' ? 'call' : 'calls'} this when ${plainText(c.when)}.`;
  const hover = {
    async provideHover(doc, pos, token) {
      if (!lens || asking) return;
      const ed = vscode.window.visibleTextEditors.find((x) => x.document === doc);
      const sel = ed?.selection, inSel = sel && !sel.isEmpty && sel.contains(pos);
      if (!inSel && !doc.lineAt(pos).text.trim()) return;
      const { e, rel } = await locate(doc);
      const [a, b] = inSel ? span(sel) : [pos.line + 1, pos.line + 1];
      const f = await e.facts(rel, a, b, { quick: true });
      if (token.isCancellationRequested) return;
      const md = new vscode.MarkdownString('', true);
      md.isTrusted = { enabledCommands: ['loupe.open', 'loupe.explainAs', 'loupe.copyHover', 'loupe.ask'] };
      md.supportHtml = true;
      const body = [], done = last && last.engine === e && last.file === rel && last.start === f.start && last.end === f.end;
      if (done) for (const [t, s] of Object.entries(parseSections(last.text))) { if (!['labels', 'picture'].includes(t)) body.push(`${t === 'in short' ? '' : `**${t[0].toUpperCase()}${t.slice(1)}**\n\n`}${plainText(s).replace(/\\\[(high|medium|low)\\\]/g, '**$1**')}`); } else {
        body.push(plainText(f.plain ?? 'Select this to have it explained.'));
        if (f.symbol && f.calledBy.length) body.push(`Used by ${f.calledBy.slice(0, 3).map((c) => code(c.name)).join(', ')}${f.calledByTotal > 3 ? ` and ${f.calledByTotal - 3} more` : ''}.`);
        if (f.scope === 'whole' && f.framework?.caller) body.push(outsideWords(f.framework.caller));
        for (const p of f.pitfalls.slice(0, 3)) body.push(`$(warning) **${plainText(p.title)}** (line ${p.line}). ${plainText(p.fix)}`);
        if (f.scope === 'whole' && f.symbol.kind !== 'class' && !f.isTestFile) body.push(f.tests.length ? `$(beaker) ${f.testsTotal} test${f.testsTotal > 1 ? 's reach' : ' reaches'} it.` : '$(beaker) No test reaches it.');
      }
      hover.text = `${rel}:${f.start}${f.end > f.start ? `-${f.end}` : ''}\n\n${done ? last.text : body.join('\n\n').replace(/\$\(\w+\) /g, '').replace(/\\([\\<>[\]!])/g, '$1')}`;
      hover.at = inSel ? sel : new vscode.Selection(pos, pos); hover.doc = doc; hover.when = Date.now();
      // Every sentence is a way in: a click anywhere on the text opens the full window.
      const tap = (t) => t.split('\n').map((l) => !l.trim() || /^\s*([-*]|\d+\.)\s/.test(l) || /\]\(|[[\]]/.test(l) ? l : `[<span style="color:var(--vscode-editorHoverWidget-foreground);">${l}</span>](command:loupe.open "Open in Loupe")`).join('\n');
      md.appendMarkdown(`${body.map(tap).join('\n\n')}\n\n---\n\n${cmd('$(search) **Open in Loupe**', 'loupe.open')}&nbsp;&nbsp;&nbsp;${Object.entries(MODES).filter(([k]) => k !== mode).map(([k, n]) => cmd(n, 'loupe.explainAs', k)).join('&nbsp;&nbsp;&nbsp;')}&nbsp;&nbsp;&nbsp;${cmd('$(comment-discussion) Ask', 'loupe.ask')}&nbsp;&nbsp;&nbsp;${cmd('$(copy) Copy', 'loupe.copyHover')}`);
      return new vscode.Hover(md, inSel ? sel : doc.lineAt(pos).range);
    },
  };

  /* ---------- review list ---------- */
  const changed = new vscode.EventEmitter();
  let list = null, base;
  const tree = {
    onDidChangeTreeData: changed.event,
    getTreeItem: (x) => x,
    async getChildren(x) {
      if (x || !list) return [];
      return list.items.map((i) => {
        const t = new vscode.TreeItem(i.name);
        t.description = i.reasons.join(', ');
        t.tooltip = `${i.file}:${i.start}\n${{ high: 'High', medium: 'Medium', low: 'Low' }[i.level]} risk: ${i.reasons.join(', ') || 'small change'}`;
        t.iconPath = new vscode.ThemeIcon(i.level === 'high' ? 'error' : i.level === 'medium' ? 'warning' : 'circle-outline', i.level === 'high' ? new vscode.ThemeColor('list.errorForeground') : i.level === 'medium' ? new vscode.ThemeColor('list.warningForeground') : undefined);
        const k = `${i.file}:${i.name}:${i.end - i.start}`;
        t.id = `${k}:${i.start}`; t.key = k;
        t.checkboxState = read.has(k) ? vscode.TreeItemCheckboxState.Checked : vscode.TreeItemCheckboxState.Unchecked;
        t.command = { command: 'loupe.openChange', title: 'Explain', arguments: [i] };
        return t;
      });
    },
  };
  const read = new Set(ctx.workspaceState.get('read', []));
  const treeView = vscode.window.createTreeView('loupe.review', { treeDataProvider: tree });
  treeView.onDidChangeCheckboxState((ev) => { for (const [i, s] of ev.items) s === vscode.TreeItemCheckboxState.Checked ? read.add(i.key) : read.delete(i.key); ctx.workspaceState.update('read', [...read].slice(-2000)); });
  const mainFolder = () => { const ed = vscode.window.activeTextEditor; const f = (ed && vscode.workspace.getWorkspaceFolder(ed.document.uri)) ?? vscode.workspace.workspaceFolders?.[0]; if (!f) throw new Error('Open a folder first.'); return f.uri.fsPath; };
  async function review(b) {
    try {
      const e = engineFor(mainFolder());
      await e.opening;
      list = await e.review(b); base = b;
      treeView.message = list.items.length ? `${b ? `Changed since ${b}` : 'Not committed yet'}, riskiest first` : 'No changed functions. Use the compare button to pick a branch.';
      list.engine = e;
      changed.fire();
      vscode.commands.executeCommand('loupe.review.focus');
    } catch (err) { vscode.window.showErrorMessage(`Loupe: ${err.message ?? err}`); }
  }

  const on = (id, fn) => ctx.subscriptions.push(vscode.commands.registerCommand(id, fn));
  const needEditor = () => { const ed = vscode.window.activeTextEditor; if (!usable(ed)) vscode.window.showInformationMessage('Open a code file first.'); return usable(ed) ? ed : null; };
  on('loupe.toggle', () => setLens(!lens));
  on('loupe.explain', () => { const ed = needEditor(); if (ed) explain(ed); });
  /** A click on the note that appears over a line. */
  on('loupe.open', () => { const ed = vscode.window.visibleTextEditors.find((x) => x.document === hover.doc) ?? needEditor(); if (ed) explain(ed, hover.at ?? ed.selection, mode); });
  on('loupe.explainAs', async (m) => {
    const ed = needEditor(); if (!ed) return;
    m ??= (await vscode.window.showQuickPick(Object.entries(MODES).map(([id, label]) => ({ id, label })), { title: 'Explain it how?' }))?.id;
    if (m) explain(ed, hover.at && ed.selection.isEmpty ? hover.at : ed.selection, m);
  });
  /** Chat about the line under the mouse, the cursor or the selection. */
  on('loupe.ask', () => { const ed = needEditor(); if (!ed) return; const s = hover.at && ed.selection.isEmpty && hover.doc === ed.document && Date.now() - hover.when < 20000 ? hover.at : ed.selection, [a, b] = span(s); explain(ed, s, mode, { line: a === b ? a : null }); });
  on('loupe.explainFile', () => { const ed = needEditor(); if (ed) explain(ed, new vscode.Selection(0, 0, ed.document.lineCount - 1, 1)); });
  on('loupe.copyHover', () => { if (hover.text) { vscode.env.clipboard.writeText(hover.text); vscode.window.setStatusBarMessage('Explanation copied', 2000); } });
  async function overview(root, back) { try { const e = engineFor(root ?? mainFolder()); await e.opening; const view = await e.overview(); current = { e, column: vscode.ViewColumn.One }; await openPanel(); panel?.webview.postMessage({ type: 'overview', overview: view, back, root: e.ws.root }); } catch (err) { vscode.window.showErrorMessage(`Loupe: ${err.message ?? err}`); } }
  on('loupe.overview', () => overview());
  on('loupe.reviewChanges', () => review(base));
  on('loupe.compare', async () => { const b = await vscode.window.showInputBox({ title: 'Compare with which branch or commit?', placeHolder: 'main', prompt: 'Leave empty for changes that are not committed yet.', value: base }); if (b !== undefined) review(b.trim() || undefined); });
  on('loupe.openChange', async (i) => { const ed = await vscode.window.showTextDocument(vscode.Uri.file(list.engine.ws.abs(i.file))); const s = new vscode.Selection(i.start - 1, 0, i.end - 1, ed.document.lineAt(Math.min(i.end, ed.document.lineCount) - 1).text.length); quiet = true; ed.selection = s; ed.revealRange(s, vscode.TextEditorRevealType.InCenterIfOutsideViewport); explain(ed, s); });
  async function exploreAt(e, rel, { how, back } = {}) {
    try {
      const view = await vscode.window.withProgress({ location: vscode.ProgressLocation.Window, title: 'Loupe is looking at it' }, async () => { await e.opening; return e.explore(rel); });
      current = { e, column: vscode.ViewColumn.One }; clearMarks();
      await openPanel();
      panel?.webview.postMessage({ type: 'explore', view, how, back, root: e.ws.root });
    } catch (err) { vscode.window.showErrorMessage(`Loupe: ${err.message ?? err}`); }
  }
  on('loupe.explore', async (uri) => {
    uri ??= vscode.window.activeTextEditor?.document.uri;
    const f = uri?.scheme === 'file' ? vscode.workspace.getWorkspaceFolder(uri) : null;
    if (!f) return vscode.window.showInformationMessage('Open a project folder first, then right-click a file or folder in it.');
    const e = engineFor(f.uri.fsPath); exploreAt(e, e.ws.rel(uri.fsPath));
  });
  /** The agent: a guided walk in the chat the person already uses. It is only filled in; they press Enter. */
  async function openAgent(about, words) {
    const where = cfg().get('agentIn', 'auto'), claude = vscode.extensions.getExtension('anthropic.claude-code');
    const start = words ?? (about ? `Explain ${about} to me.` : 'Walk me through this project.'), full = words ? (g) => `${words}\n\nThe Loupe tools (explain_code, who_uses) give you callers, tests and risks for a line range, if you have them.` : (g) => `${start}\n\n${g}`;
    if (where === 'claude' || where === 'auto' && claude) {
      if (!claude) return vscode.window.showWarningMessage('Claude Code is not installed in this editor.');
      const guide = fs.readFileSync(path.join(ctx.extensionPath, 'agents', 'loupe.agent.md'), 'utf8').replace(/^---[^]*?---\s*/, '');
      const known = fs.existsSync(path.join(process.env.CLAUDE_CONFIG_DIR ?? path.join(os.homedir(), '.claude'), 'skills', 'loupe', 'SKILL.md'));
      const prompt = known && !words ? `/loupe ${start}` : full(guide);
      const [a, b, c] = String(claude.packageJSON.version).split('.').map(Number);
      try { if (a > 2 || a === 2 && (b > 1 || b === 1 && c >= 330)) { await claude.activate(); return await vscode.commands.executeCommand('claude-vscode.sidebar.open', { prompt }); } } catch { /* use the link below */ }
      return vscode.env.openExternal(vscode.Uri.parse(`${vscode.env.uriScheme}://anthropic.claude-code/open?prompt=${encodeURIComponent(prompt)}`));
    }
    try { await vscode.commands.executeCommand('workbench.action.chat.open', { mode: 'Loupe', query: `Use the Loupe tools. ${start}`, isPartialQuery: true }); } catch { vscode.window.showWarningMessage('This editor has no chat that Loupe can open. Install Copilot or Claude Code.'); }
  }
  on('loupe.agent', () => openAgent());
  on('loupe.agentHere', (uri) => { const f = uri && vscode.workspace.getWorkspaceFolder(uri), rel = f && path.relative(f.uri.fsPath, uri.fsPath).split(path.sep).join('/'); openAgent(rel ? `\`${rel}\`` : undefined); });

  /* The first thing in the Loupe side bar: everything it can do, one click each. */
  const home = [
    ['Open the Loupe agent', 'comment-discussion', 'loupe.agent', 'A guided walk through this project, in chat'],
    ['Project overview', 'project', 'loupe.overview', 'What it is for, folder by folder'],
    ['Explore this file', 'file-code', 'loupe.explore', 'What it is for, what is inside, who uses it'],
    ['Explain this code', 'search', 'loupe.explain', 'Marks where it starts and every way out'],
    ['Review changes by risk', 'git-compare', 'loupe.reviewChanges', 'Riskiest first'],
    ['AI settings', 'settings-gear', 'loupe.chooseAi', 'Pick who writes the explanations, set the model, add your own'],
  ];
  ctx.subscriptions.push(vscode.window.registerTreeDataProvider('loupe.home', { getTreeItem: (x) => x, getChildren: (x) => x ? [] : home.map(([label, icon, command, tooltip]) => { const t = new vscode.TreeItem(label); t.iconPath = new vscode.ThemeIcon(icon); t.command = { command, title: label }; t.tooltip = tooltip; return t; }) }));

  on('loupe.nextStop', nextStop);
  on('loupe.clearMarks', clearMarks);
  on('loupe.chooseAi', chooseAi);

  let quiet = false;
  ctx.subscriptions.push(
    status, flash, ...Object.values(marks), walkMark, treeView, changed,
    vscode.languages.registerHoverProvider([{ scheme: 'file' }, { scheme: 'untitled' }], { provideHover: (...a) => hover.provideHover(...a).catch(() => undefined) }),
    vscode.window.onDidChangeVisibleTextEditors(() => mark()),
    vscode.window.onDidChangeActiveColorTheme(() => setTimeout(sendColors, 100)),
    vscode.workspace.onDidChangeConfiguration((ev) => { if (ev.affectsConfiguration('workbench')) setTimeout(sendColors, 300); }),
    vscode.workspace.onDidChangeTextDocument((ev) => { if (marked && ev.contentChanges.length && ev.document.uri.toString() === marked.uri) clearMarks(); /* the lines have moved */ }),
    vscode.window.onDidChangeTextEditorSelection((ev) => {
      clearTimeout(timer);
      if (quiet) { quiet = false; return; }
      if (!lens || !cfg().get('onSelect', false) || !usable(ev.textEditor) || !ev.kind || ev.kind === vscode.TextEditorSelectionChangeKind.Command) return;
      const s = ev.selections[0];
      // A plain click only moves the cursor. Selecting is what asks for an explanation.
      if (s.isEmpty || !ev.textEditor.document.getText(s).trim() || (s.isSingleLine && s.end.character - s.start.character < 3)) return;
      timer = setTimeout(() => explain(ev.textEditor, s), cfg().get('delay', 600));
    }),
  );

  // Give Copilot and other AI agents in this editor the same facts, through MCP.
  if (vscode.lm?.registerMcpServerDefinitionProvider) ctx.subscriptions.push(vscode.lm.registerMcpServerDefinitionProvider('loupe', {
    provideMcpServerDefinitions: () => (vscode.workspace.workspaceFolders ?? []).slice(0, 1).map((f) => new vscode.McpStdioServerDefinition('Loupe', process.execPath, [path.join(ctx.extensionPath, 'dist', 'loupe.cjs'), 'mcp', f.uri.fsPath], { ELECTRON_RUN_AS_NODE: '1' }, ctx.extension.packageJSON.version)),
  }));

  setLens(cfg().get('startOn', true));
}
export function deactivate() {}
