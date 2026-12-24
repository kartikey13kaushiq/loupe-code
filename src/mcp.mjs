// Loupe inside Claude Code, Copilot, Cursor and any other MCP client.
// Here the AI you are already talking to writes the explanation. Loupe hands it the facts and the format, so no key is needed.
import { oddities } from './core/probe.mjs';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import path from 'node:path';
import fs from 'node:fs';
import { Engine, MODES } from './core/engine.mjs';
import { extFor } from './core/langs.mjs';
import { buildExplorePrompt, buildOverviewPrompt } from './core/prompt.mjs';
import { guess } from './server.mjs';

export async function startMcp(defaultRoot, version) {
  const engines = new Map();
  const get = async (ws) => {
    let root = path.resolve(ws || defaultRoot);
    if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) throw new Error(`There is no folder at ${root}.`);
    root = fs.realpathSync(root);
    if (!engines.has(root)) engines.set(root, new Engine(root));
    const e = engines.get(root);
    await e.open();
    return e;
  };
  const s = new McpServer({ name: 'loupe', version }, { instructions: 'Loupe helps a person understand and review code. When the user asks what code does, why it is there, whether it is safe, how it is tested, or to explain or review changes, call the matching tool and then answer in the format the tool returns. Show mermaid blocks as they are.' });
  const text = (t) => ({ content: [{ type: 'text', text: t }] });
  const safe = (fn) => async (a) => { try { return text(await fn(a)); } catch (e) { return { ...text(String(e.message ?? e)), isError: true }; } };
  const mode = z.enum(Object.keys(MODES)).default('simple').describe('simple = plain English, kid = for a 10-year-old, diagram = flowchart, all = everything');
  const workspace = z.string().optional().describe('Absolute path of the project folder. Leave out to use the current project.');
  const ro = { readOnlyHint: true, openWorldHint: false };

  const pack = ({ facts: f, system, user }, m, e) => {
    const o = ['Write the explanation for the user now, using the rules, facts and headings below.', '', system, '', user];
    if (m === 'diagram' || m === 'all') {
      if (f.diagrams.flow) o.push('', 'Then show this flowchart exactly as it is, except replace each box text with your plain-word label for that id. Do not add, drop or reconnect boxes.', '```mermaid', f.diagrams.flow, '```');
      if (f.diagrams.fit) o.push('', 'Also show where it sits in the codebase:', '```mermaid', f.diagrams.fit, '```');
    }
    if (f.pitfalls.length) o.push('', 'Under "Watch out", include every one of these confirmed checks (say so if one is harmless here):', ...f.pitfalls.map((p) => `- [${p.severity}] L${p.line}: ${p.title}. ${p.why} Fix: ${p.fix}`));
    if (f.edgeCases.length && m !== 'kid') o.push('', 'Edge cases suggested from the inputs. Use the ones that matter under "Tests":', ...f.edgeCases.map((e) => `- ${e.input}: ${e.try} (${e.why})`));
    const odd = f.parsed && !f.isTestFile && f.scope !== 'line' && m !== 'kid' ? oddities(e.ws, f, f.scope === 'whole' ? f.symbol.start : f.start, Math.min(f.scope === 'whole' ? f.symbol.end : f.end, f.start + 400)) : [];
    if (odd.length) o.push('', 'The parser noticed these. It cannot tell whether they are mistakes. Look into each one before you write "Watch out", and report only real problems:', ...odd.map((x) => `- L${x.line}: ${x.text}`));
    return o.join('\n');
  };

  s.registerTool('explain_code', {
    title: 'Explain code', annotations: ro,
    description: 'Explain a line, a block or a whole file: what it does, how it fits in the codebase, why it is written that way, pitfalls, tests and missing edge cases. Returns verified facts (real callers, real tests) and the format to answer in.',
    inputSchema: { file: z.string().describe('File path, inside the project'), start_line: z.number().int().positive().optional(), end_line: z.number().int().positive().optional(), symbol: z.string().optional().describe('Function, method or class name to explain instead of line numbers, for example "UserService.save"'), mode, workspace },
  }, safe(async (a) => {
    const e = await get(a.workspace);
    let { start_line: b, end_line: c } = a;
    if (a.symbol && !b) {
      const rel = e.ws.safeRel(a.file);
      const hit = e.ws.find(a.symbol).find((x) => x.file === rel);
      if (!hit) throw new Error(`No "${a.symbol}" in ${rel}. It has: ${e.ws.symbolsIn(rel).map((x) => x.name).slice(0, 40).join(', ') || 'nothing Loupe can name'}.`);
      b = hit.start; c = hit.end;
    }
    b ??= 1; c ??= a.start_line ? b : 1e9;
    return pack(await e.prompt(a.file, b, c, a.mode), a.mode, e);
  }));

  s.registerTool('explain_snippet', {
    title: 'Explain pasted code', annotations: ro,
    description: 'Explain code that is not saved in a file, such as something just generated or pasted in chat.',
    inputSchema: { code: z.string().max(200000), language: z.string().max(30).optional().describe('Language name or file ending, for example "kotlin" or "cob". Any language works.'), mode },
  }, safe(async (a) => {
    const e = new Engine(path.join(defaultRoot, '.loupe-snippet'));
    const file = `snippet.${extFor(a.language ?? guess(a.code))}`;
    e.ws.link();
    await e.ws.setText(file, a.code);
    return pack(await e.prompt(file, 1, 1e9, a.mode), a.mode, e);
  }));

  s.registerTool('codebase_overview', {
    title: 'Explain the whole project', annotations: ro,
    description: 'What this project is for, how its folders connect, its entry points, and the most-used code. Use first when someone is new to a codebase.',
    inputSchema: { mode: z.enum(['simple', 'kid']).default('simple'), workspace },
  }, safe(async (a) => {
    const v = await (await get(a.workspace)).overview();
    const p = buildOverviewPrompt(v, a.mode);
    return `Write the overview for the user now, using the rules and headings below.\n\n${p.system}\n\n${p.user}${v.diagram ? `\n\nThen show this map of the folders:\n\`\`\`mermaid\n${v.diagram}\n\`\`\`` : ''}`;
  }));

  s.registerTool('explore_folder', {
    title: 'Explain a folder or a file', annotations: ro,
    description: 'What a folder or a whole file is for: what is inside with one line each, what uses it, what it relies on, and where to start. Use it to walk through a codebase folder by folder. Leave path empty for the top of the project.',
    inputSchema: { path: z.string().default('').describe('Folder or file, relative to the project'), mode, workspace },
  }, safe(async (a) => {
    const v = await (await get(a.workspace)).explore(a.path), p = buildExplorePrompt(v, a.mode);
    return `Write the explanation for the user now, using the rules and headings below. Then offer to go into one of the parts inside.\n\n${p.system}\n\n${p.user}`;
  }));

  s.registerTool('review_changes', {
    title: 'What to review first', annotations: ro,
    description: 'Lists the functions changed in git, riskiest first, with reasons: pitfalls, how many places use them, and whether tests reach them. Use when someone asks to review changes, a branch or AI-written code.',
    inputSchema: { base: z.string().optional().describe('Branch or commit to compare with, for example "main". Leave out for work not committed yet.'), workspace },
  }, safe(async (a) => {
    const e = await get(a.workspace);
    const r = await e.review(a.base);
    if (!r.items.length && !r.other.length) return 'No changes found.';
    const o = [`Changed code${r.base ? ` compared with ${r.base}` : ' not committed yet'}, riskiest first. Walk the user through it in this order. Call explain_code for the high ones before commenting on them.`];
    for (const i of r.items.slice(0, 40)) {
      o.push(`\n[${i.level}] ${i.name} (${i.file}:${i.start}-${i.end})${i.isNew ? ', new file' : ''}: ${i.reasons.join(', ')}`);
      if (i.level !== 'low') for (const p of (await e.pitfalls(i.file)).filter((p) => p.line >= i.start && p.line <= i.end && p.severity !== 'low')) o.push(`  - [${p.severity}] L${p.line}: ${p.title}. ${p.fix}`);
    }
    if (r.other.length) o.push(`\nOther changed files: ${r.other.map((x) => x.file).slice(0, 40).join(', ')}`);
    return o.join('\n');
  }));

  s.registerTool('who_uses', {
    title: 'Who uses this code', annotations: ro,
    description: 'Finds a function, method or class by name and lists what calls it, what it calls, and the tests that reach it. Use before changing or deleting code.',
    inputSchema: { name: z.string().describe('For example "save" or "UserService.save"'), workspace },
  }, safe(async (a) => {
    const e = await get(a.workspace), hits = e.ws.find(a.name);
    if (!hits.length) return `Nothing named "${a.name}" was found.`;
    const o = [];
    for (const h of hits.slice(0, 6)) {
      const f = await e.facts(h.file, h.start, h.end);
      o.push(`${f.symbol?.name ?? h.name} (${h.file}:${h.start}-${h.end})\n  ${h.signature}`);
      o.push(`  Used by (${f.calledByTotal}): ${f.calledBy.map((c) => `${c.name} ${c.file}:${c.line}${c.sure ? '' : ' (likely)'}`).join('; ') || (f.maybeTotal ? 'no certain caller' : 'nothing found in this codebase')}`);
      if (f.framework?.caller) { const c = f.framework.caller; o.push(`  Called from outside this codebase${c.sure ? '' : ' (probably)'}: ${c.by}, when ${c.when}. Known from: ${c.because}.${c.doc ? ` ${c.doc.url}` : ''}`); }
      if (f.maybeTotal) o.push(`  Cannot tell: ${f.maybeTotal} more ${f.maybeTotal === 1 ? 'place calls' : 'places call'} something with this name on a value of unknown type. Check these before saying who uses it: ${f.maybe.map((c) => `${c.name} ${c.file}:${c.line}`).join('; ')}${f.maybeTotal > f.maybe.length ? '; …' : ''}`);
      o.push(`  Calls: ${f.calls.map((c) => `${c.name} ${c.file}:${c.line}`).join('; ') || 'nothing else in this codebase'}`);
      if (f.selfCall) o.push(`  Calls itself on line ${f.selfCall}`);
      if (f.unclear.length) o.push(`  Cannot tell where these calls go, only what they may mean: ${f.unclear.map((u) => `${u.name} (${u.could.map((x) => `${x.name} ${x.file}:${x.line}`).join(' or ')})`).join('; ')}`);
      o.push(`  Tests: ${f.tests.map((t) => `"${t.name}" ${t.file}:${t.line}`).join('; ') || (f.testsMaybe ? `none tied to it for certain, but test files have ${f.testsMaybe} ${f.testsMaybe === 1 ? 'call' : 'calls'} to something with this name` : 'none found')}`);
    }
    if (hits.length > 6) o.push(`…and ${hits.length - 6} more with this name.`);
    return o.join('\n');
  }));

  s.registerTool('call_chain', {
    title: 'Who calls it, all the way up', annotations: ro,
    description: 'Follows the callers of a function upwards, level by level, to where the work starts: a web request, a command, a program start or a test. Use to see what a change can reach.',
    inputSchema: { name: z.string().describe('For example "save" or "UserService.save"'), levels: z.number().int().min(1).max(8).optional().describe('How many levels up. 5 when left out.'), workspace },
  }, safe(async (a) => {
    const e = await get(a.workspace), hits = e.ws.find(a.name).filter((h) => h.kind !== 'class');
    if (!hits.length) return `No function named "${a.name}" was found.`;
    const o = [];
    for (const h of hits.slice(0, 3)) {
      let left = 120; o.push(`${h.container && h.container !== h.name ? `${h.container}.` : ''}${h.name} (${h.file}:${h.start})`);
      const up = async (file, line, d, above) => {
        const r = await e.callers(file, line, { wait: 0 });
        if (r.caller && d === 1) o.push(`  called from outside: ${r.caller.sure ? '' : 'probably '}${r.caller.by}, when ${r.caller.when}`);
        if (!r.list.length && d === 1 && !r.caller) o.push(r.maybe ? `  no certain caller, ${r.maybe} places call something with this name` : '  nothing found that calls it');
        const tests = r.list.filter((c) => c.isTest).length;
        for (const c of r.list.filter((x) => !x.isTest)) {
          if (left-- <= 0) { if (left === -1) o.push('  … cut here, there are more'); return; }
          const loop = above.includes(c.id);
          o.push(`${'  '.repeat(d)}<- ${c.name} ${c.file}:${c.at.map((x) => x.line).join(',')}${c.sure ? '' : ' (likely)'}  ${c.at[0].code}${loop ? '  [goes round]' : c.caller ? `  [${c.caller.sure ? '' : 'probably '}called by ${c.caller.by}, when ${c.caller.when}]` : ''}`);
          if (c.id && c.up && !loop && d < (a.levels ?? 5)) await up(c.file, c.start, d + 1, [...above, c.id]);
        }
        if (tests) o.push(`${'  '.repeat(d)}<- and ${tests} ${tests === 1 ? 'test' : 'tests'}`);
      };
      await up(h.file, h.start, 1, [h.id]);
    }
    if (hits.length > 3) o.push(`…and ${hits.length - 3} more with this name.`);
    return o.join('\n');
  }));

  s.registerTool('test_gaps', {
    title: 'What is not tested', annotations: ro,
    description: 'For one file: which functions have no tests, what inputs existing tests use, and which edge cases to try.',
    inputSchema: { file: z.string(), workspace },
  }, safe(async (a) => {
    const g = await (await get(a.workspace)).testGaps(a.file);
    if (!g.length) return 'No functions found in this file.';
    return `Suggest test cases for the user from this. Check the code before stating what should happen.\n${g.map((x) => `\n${x.name} (L${x.start}-${x.end}): ${x.tests.length ? x.tests.map((t) => `"${t.name}"${t.inputs.length ? ` with ${t.inputs.join(' and ')}` : ' (indirect)'}`).join('; ') : 'NO TESTS FOUND'}${x.try.map((t) => `\n  - try ${t.input} = ${t.try}: ${t.why}`).join('')}`).join('')}`;
  }));

  // These show up as slash commands, for example /mcp__loupe__explain in Claude Code.
  const cmd = (name, title, description, m) => s.registerPrompt(name, { title, description, argsSchema: { target: z.string().describe('File, file:line, file:10-20, or a function name') } }, ({ target }) => ({ messages: [{ role: 'user', content: { type: 'text', text: `Use the loupe explain_code tool on ${target} with mode "${m}". If that is a function name without a file, find it with who_uses first. Then write the explanation in the format the tool gives you.` } }] }));
  cmd('explain', 'Explain code', 'Explain code in plain English', 'simple');
  cmd('explain-like-10', 'Explain to a 10-year-old', 'Explain code with an everyday comparison', 'kid');
  cmd('diagram', 'Draw the code', 'Show code as a flowchart', 'diagram');
  s.registerPrompt('review', { title: 'Review changes', description: 'Go through changed code, riskiest first' }, () => ({ messages: [{ role: 'user', content: { type: 'text', text: 'Use the loupe review_changes tool, then walk me through the riskiest changes one at a time in plain English.' } }] }));

  await s.connect(new StdioServerTransport());
}
