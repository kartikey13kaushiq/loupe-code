import * as vscode from 'vscode';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import { Engine, MODES } from '../core/engine.mjs';
import { setWasmDir } from '../core/parser.mjs';
import { getProvider, listProviders, loadConfig, saveConfig } from '../core/ai.mjs';
import { LANGS } from '../core/langs.mjs';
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
      e.opening = vscode.window.withProgress({ location: vscode.ProgressLocation.Window, title: 'Loupe is reading the project' }, () => e.open());
      e.opening.then(undefined, () => engines.delete(root));
      engines.set(root, e);
    }
    return engines.get(root);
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
    const rel = `unsaved.${LANGS[id]?.ext[0] ?? 'txt'}`;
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
  async function chooseAi() {
    const [models, others] = await Promise.all([editorModels(), listProviders(loadConfig(), true)]);
    const now = ctx.globalState.get('ai', 'auto');
    const sep = (label) => ({ label, kind: vscode.QuickPickItemKind.Separator });
    const item = (id, label, detail) => ({ id, label, detail, description: id === now ? 'in use' : '' });
    const got = await vscode.window.showQuickPick([
      item('auto', 'Pick for me', 'Uses your editor\'s AI if there is one, then Claude Code, then the rest'),
      ...(models.length ? [sep('From this editor'), ...models.map((m) => item(`editor:${m.id}`, m.name, m.vendor === 'copilot' ? 'Uses your Copilot plan' : `From ${m.vendor}`))] : []),
      sep('Others'), ...others.map((p) => item(p.id, p.label, p.available ? `Ready. ${p.note}` : p.note)),
      item('none', 'No AI', 'Only what Loupe can work out by itself'),
    ], { title: 'Which AI should write the explanations?', matchOnDetail: true });
    if (!got) return;
    const p = others.find((x) => x.id === got.id);
    if (p?.hasUrl) {
      const c = loadConfig();
      const url = await vscode.window.showInputBox({ title: 'Address of the service', value: c.openaiUrl ?? 'https://api.openai.com/v1', ignoreFocusOut: true });
      const model = url && await vscode.window.showInputBox({ title: 'Model name', value: p.model, ignoreFocusOut: true });
      if (!model) return;
      saveConfig({ openaiUrl: url, models: { ...c.models, openai: model } });
    }
    if (p?.needsKey && (!p.available || p.hasUrl) && !p.hasKey) {
      const k = await vscode.window.showInputBox({ title: `${p.label} key`, prompt: 'Saved in a settings file on this computer, and sent only to this AI.', password: true, ignoreFocusOut: true });
      if (!k && !p.hasUrl) return;
      if (k) saveConfig({ [{ anthropic: 'anthropicKey', gemini: 'geminiKey', openai: 'openaiKey' }[p.id]]: k.trim() });
    } else if (p && !p.available && !p.hasUrl) { vscode.window.showWarningMessage(`${p.label} was not found on this computer.`); return; }
    await listProviders(loadConfig(), true);
    await ctx.globalState.update('ai', got.id);
    panel?.webview.postMessage({ type: 'again' });
  }

  /* ---------- panel ---------- */
  function openPanel() {
    if (panel) { if (!panel.visible) panel.reveal(undefined, true); return panelReady; }
    const ui = vscode.Uri.joinPath(ctx.extensionUri, 'dist', 'ui');
    panel = vscode.window.createWebviewPanel('loupe', 'Loupe', { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true }, { enableScripts: true, retainContextWhenHidden: true, localResourceRoots: [ui] });
    panel.iconPath = vscode.Uri.joinPath(ui, 'icon.svg');
    const w = panel.webview, u = (f) => w.asWebviewUri(vscode.Uri.joinPath(ui, f));
    let ready; panelReady = new Promise((r) => { ready = r; });
    w.onDidReceiveMessage(async (m) => {
      if (m.type === 'ready') ready();
      if (m.type === 'copy') vscode.env.clipboard.writeText(m.text);
      if (m.type === 'ai') chooseAi();
      if (m.type === 'mode') { mode = m.mode; ctx.globalState.update('mode', mode); bar(); }
      if (m.type === 'stop') { stops.get(m.id)?.abort(); stops.delete(m.id); }
      if (m.type === 'goto' && current) goto(m.file, m.start, m.end);
      if (m.type === 'explain') {
        const ac = new AbortController(); stops.set(m.id, ac);
        const send = (event) => panel?.webview.postMessage({ type: 'event', id: m.id, event });
        const { e } = current;
        try {
          const p = await provider();
          if (!p) return send({ noAi: true });
          send({ ai: p.label });
          const args = { ...m.body, provider: p, signal: ac.signal, onText: (t) => send({ t }) };
          const r = m.body.overview ? await e.explainOverview(args) : await e.explain(args);
          send({ done: true, cached: r.cached });
          if (!m.body.overview) finished({ ...m.body, text: r.text, engine: e });
        } catch (err) { if (!ac.signal.aborted) send({ error: String(err.message ?? err) }); } finally { stops.delete(m.id); }
      }
    });
    panel.onDidDispose(() => { for (const s of stops.values()) s.abort(); stops.clear(); panel = null; });
    w.html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src ${w.cspSource}; style-src ${w.cspSource} 'unsafe-inline'; font-src ${w.cspSource}; img-src ${w.cspSource} data:"><link rel="stylesheet" href="${u('panel.css')}"></head><body><div id="hello">Select some code to see it explained here.</div><div id="card" class="view" hidden></div><div id="page" class="view" hidden></div><script type="module" src="${u('panel.js')}"></script></body></html>`;
    return panelReady;
  }

  async function goto(file, start, end) {
    let ed;
    if (current.doc) ed = await vscode.window.showTextDocument(current.doc, { viewColumn: current.column, preserveFocus: true });
    else {
      const uri = vscode.Uri.file(current.e.ws.abs(current.e.ws.safeRel(file)));
      const col = vscode.window.visibleTextEditors.find((x) => x.document.uri.fsPath === uri.fsPath)?.viewColumn ?? current.column ?? vscode.ViewColumn.One;
      ed = await vscode.window.showTextDocument(uri, { viewColumn: col, preserveFocus: true, preview: true });
    }
    const n = ed.document.lineCount, a = Math.min(Math.max(1, start), n) - 1, b = Math.min(Math.max(start, end || start), n) - 1;
    ed.revealRange(new vscode.Range(a, 0, b, 0), vscode.TextEditorRevealType.InCenterIfOutsideViewport);
    ed.setDecorations(flash, [new vscode.Range(a, 0, b, 0)]);
    setTimeout(() => ed.setDecorations(flash, []), 1800);
  }
  const flash = vscode.window.createTextEditorDecorationType({ isWholeLine: true, backgroundColor: new vscode.ThemeColor('editor.findMatchHighlightBackground') });

  /* ---------- explaining ---------- */
  async function explain(ed, sel = ed.selection, m = mode) {
    try {
      const { e, rel, doc } = await locate(ed.document);
      const [a, b] = span(sel);
      const facts = await e.facts(rel, a, b);
      mode = m;
      current = { e, doc, column: ed.viewColumn };
      await openPanel();
      panel?.webview.postMessage({ type: 'show', facts, mode });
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

  const magnifier = vscode.window.createTextEditorDecorationType({ cursor: 'zoom-in' });
  const status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 90);
  status.command = 'loupe.toggle';
  function bar() {
    status.text = lens ? `$(search) Loupe: ${MODES[mode]}` : '$(search) Loupe off';
    status.tooltip = lens ? 'Point at a line or select code to have it explained. Click to turn off.' : 'Click to turn on the magnifying glass';
    status.show();
  }
  function paint() { for (const ed of vscode.window.visibleTextEditors) ed.setDecorations(magnifier, lens && usable(ed) ? [new vscode.Range(0, 0, ed.document.lineCount, 0)] : []); }
  function setLens(on) { lens = on; vscode.commands.executeCommand('setContext', 'loupe.on', on); paint(); bar(); if (on && usable(vscode.window.activeTextEditor)) locate(vscode.window.activeTextEditor.document).catch(() => {}); }

  const code = (s) => '`' + String(s).replace(/`/g, "'") + '`';
  const cmd = (label, id, arg) => `[${label}](command:${id}${arg === undefined ? '' : `?${encodeURIComponent(JSON.stringify([arg]))}`})`;
  const plainText = (s) => s.split(/(`[^`\n]+`)/).map((p) => p[0] === '`' ? p : p.replace(/[\\<>[\]!]/g, '\\$&')).join('');

  const hover = {
    async provideHover(doc, pos, token) {
      if (!lens) return;
      const ed = vscode.window.visibleTextEditors.find((x) => x.document === doc);
      const sel = ed?.selection, inSel = sel && !sel.isEmpty && sel.contains(pos);
      if (!inSel && !doc.lineAt(pos).text.trim()) return;
      const { e, rel } = await locate(doc);
      const [a, b] = inSel ? span(sel) : [pos.line + 1, pos.line + 1];
      const f = await e.facts(rel, a, b);
      if (token.isCancellationRequested) return;
      const md = new vscode.MarkdownString('', true);
      md.isTrusted = { enabledCommands: ['loupe.explainAs', 'loupe.copyHover'] };
      const body = [], done = last && last.engine === e && last.file === rel && last.start === f.start && last.end === f.end;
      if (done) for (const [t, s] of Object.entries(parseSections(last.text))) { if (!['labels', 'picture'].includes(t)) body.push(`${t === 'in short' ? '' : `**${t[0].toUpperCase()}${t.slice(1)}**\n\n`}${plainText(s).replace(/\\\[(high|medium|low)\\\]/g, '**$1**')}`); } else {
        body.push(plainText(f.plain ?? 'Select this to have it explained.'));
        if (f.symbol && f.calledBy.length) body.push(`Used by ${f.calledBy.slice(0, 3).map((c) => code(c.name)).join(', ')}${f.calledByTotal > 3 ? ` and ${f.calledByTotal - 3} more` : ''}.`);
        for (const p of f.pitfalls.slice(0, 3)) body.push(`$(warning) **${plainText(p.title)}** (line ${p.line}). ${plainText(p.fix)}`);
        if (f.scope === 'whole' && f.symbol.kind !== 'class' && !f.isTestFile) body.push(f.tests.length ? `$(beaker) ${f.testsTotal} test${f.testsTotal > 1 ? 's reach' : ' reaches'} it.` : '$(beaker) No test reaches it.');
      }
      hover.text = `${rel}:${f.start}${f.end > f.start ? `-${f.end}` : ''}\n\n${done ? last.text : body.join('\n\n').replace(/\$\(\w+\) /g, '').replace(/\\([\\<>[\]!])/g, '$1')}`;
      hover.at = inSel ? sel : new vscode.Selection(pos, pos);
      md.appendMarkdown(`${body.join('\n\n')}\n\n---\n\n${Object.entries(MODES).map(([k, n]) => cmd(n, 'loupe.explainAs', k)).join('&nbsp;&nbsp;&nbsp;')}&nbsp;&nbsp;&nbsp;${cmd('$(copy) Copy', 'loupe.copyHover')}`);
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
  on('loupe.explainAs', async (m) => {
    const ed = needEditor(); if (!ed) return;
    m ??= (await vscode.window.showQuickPick(Object.entries(MODES).map(([id, label]) => ({ id, label })), { title: 'Explain it how?' }))?.id;
    if (m) explain(ed, hover.at && ed.selection.isEmpty ? hover.at : ed.selection, m);
  });
  on('loupe.explainFile', () => { const ed = needEditor(); if (ed) explain(ed, new vscode.Selection(0, 0, ed.document.lineCount - 1, 1)); });
  on('loupe.copyHover', () => { if (hover.text) { vscode.env.clipboard.writeText(hover.text); vscode.window.setStatusBarMessage('Explanation copied', 2000); } });
  on('loupe.overview', async () => { try { const e = engineFor(mainFolder()); await e.opening; const overview = await e.overview(); current = { e, column: vscode.ViewColumn.One }; await openPanel(); panel?.webview.postMessage({ type: 'overview', overview }); } catch (err) { vscode.window.showErrorMessage(`Loupe: ${err.message ?? err}`); } });
  on('loupe.reviewChanges', () => review(base));
  on('loupe.compare', async () => { const b = await vscode.window.showInputBox({ title: 'Compare with which branch or commit?', placeHolder: 'main', prompt: 'Leave empty for changes that are not committed yet.', value: base }); if (b !== undefined) review(b.trim() || undefined); });
  on('loupe.openChange', async (i) => { const ed = await vscode.window.showTextDocument(vscode.Uri.file(list.engine.ws.abs(i.file))); const s = new vscode.Selection(i.start - 1, 0, i.end - 1, ed.document.lineAt(Math.min(i.end, ed.document.lineCount) - 1).text.length); quiet = true; ed.selection = s; ed.revealRange(s, vscode.TextEditorRevealType.InCenterIfOutsideViewport); explain(ed, s); });
  on('loupe.chooseAi', chooseAi);

  let quiet = false;
  ctx.subscriptions.push(
    status, magnifier, flash, treeView, changed,
    vscode.languages.registerHoverProvider([{ scheme: 'file' }, { scheme: 'untitled' }], { provideHover: (...a) => hover.provideHover(...a).catch(() => undefined) }),
    vscode.window.onDidChangeVisibleTextEditors(paint),
    vscode.workspace.onDidChangeTextDocument((ev) => { if (lens && vscode.window.visibleTextEditors.some((x) => x.document === ev.document)) paint(); }),
    vscode.window.onDidChangeTextEditorSelection((ev) => {
      clearTimeout(timer);
      if (quiet) { quiet = false; return; }
      if (!lens || !usable(ev.textEditor) || !ev.kind || ev.kind === vscode.TextEditorSelectionChangeKind.Command) return;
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
