import path from 'node:path';
import v8 from 'node:v8';
import { spawn } from 'node:child_process';
import { setWasmDir } from './core/parser.mjs';
import { Engine, MODES } from './core/engine.mjs';
import { exploreText } from './core/explore.mjs';
import { startServer } from './server.mjs';
import { getProvider } from './core/ai.mjs';

const HELP = `Loupe: understand code you did not write.

  loupe [folder]                          open the app on a folder
  loupe [folder] --at src/app.py:10-20    open it on some lines
  loupe explain <file>[:10-20] [--mode summary|analogy|flow|full] [--no-ai | --json]
  loupe explore [folder or file]          what it is for, what is inside, who uses it
  loupe review [branch]                   list changed code, riskiest first
  loupe mcp [folder]                      run as an MCP server

  --port 4870     fixed port for the app      --no-open     do not open the browser`;

// Some grammars make V8 spend many seconds optimising one giant function. The plain build is faster overall.
v8.setFlagsFromString('--liftoff-only');
const here = __dirname;
setWasmDir(path.join(here, 'wasm'));
const argv = process.argv.slice(2);
const flag = (n) => { const i = argv.indexOf(n); if (i < 0) return undefined; const v = argv[i + 1]; argv.splice(i, 2); return v; };
const has = (n) => { const i = argv.indexOf(n); if (i < 0) return false; argv.splice(i, 1); return true; };
// Windows paths contain a colon too, so only trailing digits count as lines.
const target = (s) => { const m = /^(.*?)(?::(\d+)(?:-(\d+))?)?$/.exec(s); return { file: m[1], start: +(m[2] ?? 1), end: +(m[3] ?? m[2] ?? 1e9) }; };

async function main() {
  if (has('--help') || has('-h')) return console.log(HELP);
  if (has('--version')) return console.log(__VERSION__);
  const asked = flag('--mode') ?? 'summary', mode = { summary: 'simple', analogy: 'kid', flow: 'diagram', full: 'all' }[asked] ?? asked, at = flag('--at'), port = +(flag('--port') ?? 0), noOpen = has('--no-open'), noAi = has('--no-ai'), json = has('--json');
  const [cmd, arg] = argv;

  if (cmd === 'mcp') { const { startMcp } = await import('./mcp.mjs'); return startMcp(path.resolve(arg ?? process.cwd()), __VERSION__); }
  if (cmd === 'explain') {
    if (!arg) throw new Error('Which file? For example: loupe explain src/app.py:10-20');
    if (!MODES[mode]) throw new Error('Modes are: summary, analogy, flow, full.');
    const t = target(arg), e = await new Engine(process.cwd()).open();
    const f = await e.facts(t.file, t.start, t.end);
    if (json) { delete f.diagrams; return console.log(JSON.stringify(f, null, 1)); }
    console.log(`\n${f.file}:${f.start}${f.end > f.start ? `-${f.end}` : ''}${f.symbol ? `  in ${f.symbol.name}` : ''}\n${f.plain ?? ''}`);
    if (f.framework?.caller) { const c = f.framework.caller; console.log(`\nCalled from outside this codebase${c.sure ? '' : ' (probably)'}\n  ${c.by}, when ${c.when}. ${c.how}${c.doc ? `\n  ${c.doc.url}` : ''}`); }
    if (f.calledBy.length) console.log(`\nUsed by\n${f.calledBy.map((c) => `  ${c.name}  ${c.file}:${c.line}`).join('\n')}`);
    if (f.maybeTotal) console.log(`\nCannot tell: ${f.maybeTotal} more ${f.maybeTotal === 1 ? 'place calls' : 'places call'} something with this name\n${f.maybe.map((c) => `  ${c.name}  ${c.file}:${c.line}`).join('\n')}`);
    if (f.pitfalls.length) console.log(`\nPitfalls\n${f.pitfalls.map((p) => `  [${p.severity}] L${p.line} ${p.title}. ${p.fix}`).join('\n')}`);
    if (!f.isTestFile && f.symbol) console.log(`\nTests: ${f.tests.map((x) => `${x.name} (${x.file}:${x.line})`).join(', ') || 'none found'}`);
    if (mode === 'diagram' && f.diagrams.flow) console.log(`\n${f.diagrams.flow}`);
    const provider = noAi ? null : await getProvider();
    if (!provider) return console.log(noAi ? '' : '\nNo AI is set up, so this is what Loupe can tell on its own.');
    console.log(`\n--- ${provider.label} ---\n`);
    const done = await e.explain({ ...t, mode, provider, onText: (x) => process.stdout.write(x) });
    if (done.check?.wrong.length) process.stdout.write(`\n\nLoupe could not find these in the code: ${done.check.wrong.map((w) => `${w.what} (${w.why})`).join('; ')}`);
    return console.log();
  }
  if (cmd === 'explore') {
    const e = await new Engine(process.cwd()).open(), v = await e.explore(arg ?? '');
    if (json) return console.log(JSON.stringify(v, null, 1));
    console.log(`\n${exploreText(v)}`);
    const provider = noAi ? null : await getProvider();
    if (!provider) return;
    console.log(`\n--- ${provider.label} ---\n`);
    await e.explainExplore({ explore: arg ?? '', mode, provider, onText: (x) => process.stdout.write(x) });
    return console.log();
  }
  if (cmd === 'review') {
    const r = await (await new Engine(process.cwd()).open()).review(arg);
    if (!r.items.length && !r.other.length) return console.log('No changes found.');
    for (const i of r.items) console.log(`${i.level.padEnd(7)}${i.name}  ${i.file}:${i.start}  ${i.reasons.join(', ')}`);
    if (r.other.length) console.log(`\nOther changed files: ${r.other.map((o) => o.file).join(', ')}`);
    return;
  }

  const { url } = await startServer({ root: cmd, uiDir: path.join(here, 'ui'), port });
  const full = at ? `${url}&at=${encodeURIComponent(at.replace(/\\/g, '/'))}` : url;
  console.log(`\nLoupe is running. If your browser did not open, go to:\n\n  ${full}\n\nKeep this window open. Close it to stop Loupe.`);
  if (!noOpen) openBrowser(full);
}

function openBrowser(url) {
  const [c, a] = process.platform === 'win32' ? ['rundll32', ['url.dll,FileProtocolHandler', url]] : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
  spawn(c, a, { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
}

main().catch((e) => { console.error(e.message ?? e); process.exit(1); });
