// Pitfall checks that need no AI. Each one is a well-known mistake with a clear reason.
// Rule of thumb: skip a check rather than cry wolf.
import fs from 'node:fs';
import path from 'node:path';
import { builtinModules } from 'node:module';
import { cfgOf } from './langs.mjs';
import { walk, line, endLine, field, oneLine } from './parser.mjs';
import { callee, isNew } from './extract.mjs';

const isJs = (l) => /javascript|typescript|tsx/.test(l);
const builtins = new Set(builtinModules);

export function findPitfalls(root, text, langId, { ws, file, isTest } = {}) {
  const found = [];
  const add = (n, severity, title, why, fix) => found.push({ line: typeof n === 'number' ? n : line(n), severity, title, why, fix, source: 'check' });
  const cfg = cfgOf(langId);
  const lines = text.split('\n');
  const loopDepth = [];

  const visit = (n) => {
    const t = n.type;
    const isLoop = /^(for|while|do_statement|enhanced_for|foreach)/.test(t) && /statement|expression|loop/.test(t);
    if (isLoop) loopDepth.push(n);
    if (cfg.functions.has(t) || cfg.lambdas.has(t)) loopDepth.push(null);

    // A loop over many things whose last step always leaves it: only the first thing is ever looked at.
    if (isLoop && !isTest && !/^(while|do)/.test(t) && !/^for\s*(\(\s*;\s*;\s*\)\s*)?\{/.test(n.text)) {
      let b = field(n, 'body') ?? n.namedChildren.at(-1); while (b?.namedChildren.length === 1 && /statement_list|^block$/.test(b.namedChildren[0].type)) b = b.namedChildren[0];
      const steps = b?.namedChildren.filter((k) => !/comment/.test(k.type)) ?? [], end = steps.at(-1), head = n.text.slice(0, Math.max(0, (b?.startIndex ?? n.startIndex) - n.startIndex));
      const item = (/(?:for|foreach)\s*(?:await\s*)?\(?\s*(?:(?:const|let|var|final|auto|val)\s+)?\(?([\w$, ]+?)\)?\s+(?:in|of)\b/.exec(head) ?? /([\w$, ]+?)\s*(?::=|:|=)/.exec(head.replace(/^\s*(?:for|foreach)\s*\(?/, '')))?.[1].split(/[\s,]+/).filter((x) => /^\w+$/.test(x) && x !== '_') ?? [];
      const leaves = end && (/^(return|break)/.test(end.type) || end.type === 'expression_statement' && /^return\b/.test(end.text));
      const early = steps.slice(0, -1).some((k) => /\b(return|break|throw|raise)\b/.test(k.text)), one = /==\s*1\b/.test(n.parent?.parent?.text.slice(0, 80) ?? '') || /==\s*1\b/.test(n.parent?.text.slice(0, 80) ?? '') || /==\s*1\b/.test(n.parent?.parent?.parent?.text.slice(0, 80) ?? ''); // without an exit further up it is "take the first one", which is fine
      if (leaves && early && !one && steps.length > 1 && /block|body|compound|statement_list/.test(b.type) && !/retry|retries|attempt|tries/i.test(head) && !/\bcontinue\b/.test(b.text) && !item.some((x) => new RegExp(`\\b${x}\\b`).test(end.text))) add(end, 'high', 'The loop never gets past its first item', `\`${oneLine(end.text, 40)}\` runs at the end of the first round, whatever happened, so the loop on line ${line(n)} never reaches the second item.`, 'Move it after the loop, or put it behind a condition.');
    }

    if (/^(catch_clause|except_clause)$/.test(t)) {
      const body = field(n, 'body') ?? n.namedChildren.find((k) => /block/.test(k.type));
      const stmts = body?.namedChildren.filter((k) => !/comment/.test(k.type)) ?? [];
      const bare = (cfg.neutral ? n.text.replace(/^[^\n{]*(\{|\n|$)/, '') : body?.text ?? '').replace(/\/\/.*|#.*|--.*|\/\*[^]*?\*\//g, '').replace(/[{}():;\s]|\bend\b|\bpass\b|\bdo\b|\bbegin\b/g, '');
      const silent = body && !bare && (stmts.length === 0 || (stmts.length === 1 && stmts[0].type === 'pass_statement'));
      const tidy = /^\{?\s*(await\s+)?[\w?.!()\s]*?(close|dispose|cancel|stop|kill|unlink|destroy|abort|shutdown|flush)\w*\s*\([^;]*\);?\s*\}?$/i.test(field(n.parent, 'body')?.text ?? ''); // tidying up: nothing useful can be done if it fails
      if (silent && !isTest) add(n, tidy ? 'low' : langId === 'python' && /^except\s*\(?\s*\w/.test(n.text) && !/^except\s*\(?\s*(Base)?Exception\b/.test(n.text) ? 'low' : /\/\/|\/\*|#/.test(n.text) ? 'medium' : 'high', 'Errors are swallowed silently', 'If the code above fails, nothing is logged and nobody finds out. The program carries on with missing or wrong data.', 'Log the error at least, or let it go up to a caller that can deal with it.');
      else if (langId === 'python' && /^except\s*:/.test(n.text) && !/\braise\b/.test(body?.text ?? '')) add(n, 'medium', 'Catches everything, even Ctrl+C', 'A bare `except:` also traps exit and interrupt signals, and hides typos such as a wrong variable name.', 'Catch the specific error you expect, or `except Exception` at the outer edge.');
      if (langId === 'java' && /\.printStackTrace\(\)/.test(body?.text ?? '') && stmts.length === 1) add(n, 'medium', 'Error is printed, then ignored', 'printStackTrace goes to the console, not your logs, and the method continues as if nothing had failed.', 'Use the logger and rethrow, or return a clear failure.');
    }

    if (t in cfg.calls) {
      const c = callee(n, cfg);
      const args = field(n, 'arguments');
      const a = args?.namedChildren ?? [];
      if (c) callChecks(n, c, args, a);
    }

    if (langId === 'python') {
      if (/^(default_parameter|typed_default_parameter)$/.test(t) && /^(list|dictionary|set)$/.test(field(n, 'value')?.type ?? '')) {
        const name = field(n, 'name')?.text, body = enclosing(n, cfg)?.text ?? '';
        const grows = new RegExp(`\\b${name}\\s*(\\.(append|extend|add|update|insert|pop|remove|clear|setdefault|sort)\\(|\\[[^\\]]*\\]\\s*=(?!=)|\\+=)`).test(body);
        if (grows || !isTest) add(n, grows ? 'high' : 'low', 'Default value is shared between calls', grows ? `\`${oneLine(n.text, 40)}\` is created once, not on every call. Items added in one call are still there in the next.` : `\`${oneLine(n.text, 40)}\` is created once and shared by every call. Nothing here changes it, so it is harmless today, but the first person to add to it will cause a strange bug.`, 'Use `None` as the default and create the list or dict inside the function.');
      }
      if (t === 'comparison_operator' && /\bis\s+(not\s+)?(["'\d])/.test(n.text)) add(n, 'medium', '`is` used to compare values', '`is` asks whether two things are the same object in memory, not whether they are equal.', 'Use `==`.');
    }

    if (langId === 'java') {
      if (t === 'binary_expression' && /string_literal/.test((field(n, 'left')?.type ?? '') + (field(n, 'right')?.type ?? '')) && /^(==|!=)$/.test(field(n, 'operator')?.text ?? '')) add(n, 'high', 'Text compared with ==', 'In Java, `==` on Strings checks if they are the same object. Two equal texts can come out as different.', 'Use `.equals(...)`.');
      if (t === 'local_variable_declaration' && /new\s+(FileInputStream|FileOutputStream|FileReader|FileWriter|BufferedReader|BufferedWriter|Scanner|PrintWriter)\s*\(/.test(n.text) && !/System\.in/.test(n.text)) {
        const name = /(\w+)\s*=/.exec(n.text)?.[1];
        const body = enclosing(n, cfg)?.text ?? '';
        if (!new RegExp(`\\b${name}\\s*\\.\\s*close\\s*\\(|return\\s+${name}\\b`).test(body)) add(n, 'medium', 'Opened but never closed here', `\`${name}\` holds a file or stream open. If it is not closed, the program can run out of handles.`, 'Open it inside `try (...) { }` so Java closes it for you.');
      }
      // a.getId() != b.getId(), where getId gives an Integer and not an int.
      if (t === 'binary_expression' && ws && /^(==|!=)$/.test(field(n, 'operator')?.text ?? '')) {
        const kind = (x) => { if (x?.type !== 'method_invocation' || field(x, 'arguments')?.namedChildren.length) return null; const l = (ws.byName?.get(field(x, 'name')?.text) ?? []).filter((s) => s.kind !== 'class' && ws.files.get(s.file)?.lang === 'java'); const k = l.map((s) => /^(?:@\w+\s+)*(Integer|Long|Short|Double|Float|String|BigDecimal|UUID)$/.exec((s.returns ?? '').trim())?.[1]); return k.length && k.every((y) => y && y === k[0]) ? k[0] : null; };
        const a = kind(field(n, 'left')), b = a && kind(field(n, 'right'));
        if (a && b) add(n, 'high', `Two ${a} objects compared with ${field(n, 'operator').text}`, `This asks whether they are the same object, not the same value.${/Integer|Long|Short/.test(a) ? ' It seems to work for small numbers, because Java reuses those from -128 to 127, and then fails for larger ones.' : ''}`, 'Use `Objects.equals(a, b)`.');
      }
      if (t === 'field_declaration' && /@Autowired/.test(n.text)) add(n, 'low', 'Dependency injected straight into a field', 'It works, but the class cannot be built in a plain unit test, and missing dependencies only show up at run time.', 'Take it through the constructor instead.');
    }

    if (isJs(langId)) {
      if (t === 'binary_expression' && /^(==|!=)$/.test(field(n, 'operator')?.text ?? '') && !/null|undefined/.test(n.text)) add(n, 'low', 'Loose comparison', '`==` converts types before comparing, so `0 == ""` is true.', 'Use `===`.');
      if (t === 'assignment_expression' && /\.(innerHTML|outerHTML)$/.test(field(n, 'left')?.text ?? '') && !/^(string|number)$/.test(field(n, 'right')?.type ?? '') && /\$\{|\+|^[\w.]+$/.test(field(n, 'right')?.text ?? '')) add(n, 'medium', 'Text is inserted as HTML', 'If any part of it comes from a user, they can run their own script on the page.', 'Use `textContent`, or clean the values first.');
      if (t === 'jsx_attribute' && /^dangerouslySetInnerHTML/.test(n.text)) add(n, 'medium', 'Raw HTML is put on the page', 'If any part of it comes from a user, they can run their own script on the page.', 'Clean it with a sanitizer first.');
      if (/^await/.test(t) && loopDepth.at(-1) && !/for await/.test(loopDepth.at(-1).text.slice(0, 12))) { const l = loopDepth.at(-1); if (!l.__w && !/sleep|delay|setTimeout|retry/i.test(l.text)) { l.__w = 1; add(n, 'low', 'Waits one at a time in a loop', 'Each item has to finish before the next begins, so 100 items take 100 times as long.', 'If the items do not depend on each other, run them together with `Promise.all`.'); } }
    }

    if (/^(string|template_string|string_literal|interpreted_string_literal|binary_expression|binary_operator|concatenated_string|encapsed_string|interpolated_string_expression)$/.test(t) && !/^(string|template_string|string_literal|binary_expression|binary_operator|concatenated_string)$/.test(n.parent?.type ?? '')) {
      const s = n.text;
      if (/["'`]\s*(SELECT\s[^"'`]*\sFROM|INSERT\s+INTO|UPDATE\s+\S+\s+SET|DELETE\s+FROM|SELECT\s)/i.test(s.replace(/^[fFrRbB$@]+/, ''))) {
        const bits = pasted(s, t, langId);
        if (bits.some((b) => b.value)) add(n, 'high', 'Values are pasted into an SQL command', `\`${oneLine(bits.find((b) => b.value).expr, 40)}\` becomes part of the query text. If it comes from outside, someone can change what the query does (SQL injection). A quote in normal data also breaks it.`, 'Pass values as query parameters (`?`, `%s` or `:name`) instead of joining text.');
        else if (bits.some((b) => !b.fixed)) add(n, 'low', 'Table or column name is built from a value', `\`${oneLine(bits.find((b) => !b.fixed).expr, 40)}\` is placed in the query as a name. That is fine if it comes from a fixed list in the code, and unsafe if a user can choose it.`, 'Check where it comes from, and allow only known names.');
      }
    }

    if (cfg.neutral && t === 'string' && /^\W*(SELECT\s[^]*\sFROM|INSERT\s+INTO|UPDATE\s+\S+\s+SET|DELETE\s+FROM)\b/i.test(n.text)) {
      const after = text.slice(n.endIndex, n.endIndex + 80), joined = /^\s*(\+\+|\+|\.\.|&|\|\||<>|~|\.)\s*([A-Za-z_$][\w.$]*)/.exec(after);
      const inner = [...n.text.matchAll(/\$\{([^}]+)\}|\$(\w+)|\\\(([^)]+)\)|#\{([^}]+)\}/g)].filter((m) => !/^\d+$/.test(m[2] ?? '')).map((m) => ({ before: n.text.slice(0, m.index), expr: m[1] ?? m[2] ?? m[3] ?? m[4] }));
      if (joined && !/^(sql|pls|plsql|pkb)$/.test(langId.slice(4))) inner.push({ before: n.text.replace(/["'`]+$/, ''), expr: joined[2] });
      const bad = inner.find((x) => /(=|<|>|\bLIKE|\bIN\s*\(|\bVALUES\s*\([^()]*|['"%])\s*$/i.test(x.before));
      if (bad) add(n, 'high', 'Values are pasted into an SQL command', `\`${oneLine(bad.expr, 40)}\` becomes part of the query text. If it comes from outside, someone can change what the query does (SQL injection). A quote in normal data also breaks it.`, 'Pass values as query parameters instead of joining text.');
    }
    if (/^(string|string_literal)$/.test(t) && n.text.length < 200 && !isTest) {
      const p = n.parent;
      const key = p && (field(p, 'name') ?? field(p, 'left') ?? field(p, 'key') ?? field(p, 'property'))?.text;
      const v = n.text.replace(/^[a-zA-Z]*["'`]+|["'`]+$/g, '');
      if (key && field(p, 'key')?.id !== n.id && /(passw(or)?d|secret|api_?key|access_?key|private_?key|auth_?token|access_?token)$/i.test(key.replace(/["'\]]/g, '')) && v.length >= 8 && !/\s|^\$\{|^<|your|example|change|xxx|placeholder|dummy|^process\.env|^[A-Z_]+$|^[a-z_.\-/]+$/i.test(v)) add(n, 'high', 'Secret written in the code', 'Anyone who can see this file or its history can use it.', 'Move it to an environment variable or secret store, and replace this one since it has been exposed.');
      if (/^(AKIA[0-9A-Z]{16}|AIza[\w-]{35}|sk-[\w-]{20,}|ghp_\w{36}|xox[bp]-[\w-]{20,})/.test(v)) add(n, 'high', 'A real-looking access key is in the code', 'Anyone who can see this file or its history can use it.', 'Revoke this key, make a new one, and load it from the environment.');
    }

    for (const c of n.namedChildren) if (c) visit(c);
    if (isLoop) loopDepth.pop();
    if (cfg.functions.has(t) || cfg.lambdas.has(t)) loopDepth.pop();
  };

  // Checks that read one line at a time, for languages and setup files where that is enough.
  const kind = langId.replace(/^any:/, '');
  const LINES = [
    [/^(php)$/, /\b(system|exec|shell_exec|passthru|popen|proc_open)\s*\([^)]*\$_(GET|POST|REQUEST|COOKIE)/, 'high', 'Outside input is run as a command', 'Whatever a visitor types becomes part of a command on the server.', 'Do not build commands from input. If you must, use `escapeshellarg` and a list of allowed values.'],
    [/^(php)$/, /\b(echo|print)\b[^;]*\$_(GET|POST|REQUEST|COOKIE)(?![^;]*(htmlspecialchars|htmlentities|intval))/, 'high', 'Outside input is shown on the page as it is', 'A visitor can put a script in it that then runs for other people (XSS).', 'Wrap it in `htmlspecialchars(...)`.'],
    [/^(c|cpp|objc|ino)$/, /(?<![\w.>:])gets\s*\(/, 'high', '`gets` cannot be used safely', 'It has no idea how big the buffer is, so a long line overwrites other memory.', 'Use `fgets` with the buffer size.'],
    [/^(c|cpp|objc|ino)$/, /(?<![\w.>:])(strcpy|strcat|sprintf|vsprintf)\s*\(\s*[^,]+,\s*(?!\s*"(?:[^"%\\]|\\.)*"\s*\))/, 'medium', 'Copies text without checking its size', 'If the text is longer than the space for it, it overwrites other memory. That is a classic way in for attackers.', 'Use `snprintf` or another call that takes the size of the buffer.'],
    [/^(dockerfile|containerfile)$/, /^\s*(ENV|ARG)\s+\w*(PASSWORD|PASSWD|SECRET|API_?KEY|TOKEN|PRIVATE_KEY)\w*\s*[= ]\s*["']?[^\s"'$]{4,}/i, 'high', 'Secret baked into the image', 'Anyone who can download the image can read it, even if a later line removes it.', 'Pass it when the container starts, or use build secrets.'],
    [/^(dockerfile|containerfile)$/, /^\s*FROM\s+(?!scratch)[^\s:@]+(:latest)?(\s+as\b.*)?\s*$/i, 'low', 'The base image has no fixed version', 'The same file can give a different result next month.', 'Name a version, for example `node:22-slim`.'],
    [/^(sh|bash|zsh|dockerfile)$/, /\b(curl|wget)\b[^|]*\|\s*(sudo\s+)?(ba|z)?sh\b/, 'medium', 'Runs a script straight from the internet', 'If that site is changed or broken into, its code runs here without anyone reading it.', 'Download it, check it (for example its checksum), then run it.'],
    [/^(sh|bash|zsh)$/, /\brm\s+-\w*r\w*\s+(-\w+\s+)*"?\$\{?\w+\}?"?\/"?(\*|\s|$)/, 'high', 'Can delete everything if the variable is empty', 'With an empty variable this becomes `rm -rf /`.', 'Use `"${NAME:?}/"`, which stops when the value is empty.'],
    [/^(tf|hcl)$/, /cidr_(blocks|ipv4)\s*=\s*\[?\s*"0\.0\.0\.0\/0"/, 'medium', 'Open to the whole internet', '`0.0.0.0/0` means any address. That is right for a public web server or outgoing traffic, and wrong for a database or SSH.', 'Check that this is meant, or list only the addresses that need it.'],
  ];
  const rules = LINES.filter(([l]) => l.test(kind));
  if (rules.length) lines.forEach((l, k) => { if (l.length > 2000 || /^\s*(#(?!\s*\w+\s*\()|\/\/|\*)/.test(l)) return; for (const [, re, sev, title, why, fix] of rules) if (re.test(l)) { add(k + 1, sev, title, why, fix); break; } });

  const callChecks = (n, c, args, a) => {
    const full = c.recv ? `${c.recv}.${c.name}` : c.name;
    if (langId === 'python') {
      if (/^(eval|exec)$/.test(full) && a[0]?.type !== 'string') add(n, 'high', `\`${c.name}\` runs any text as code`, 'If the text can come from a user, a file or an AI model, it can do anything on this computer.', 'Use `ast.literal_eval` for data, or a list of allowed actions.');
      if (/^(requests|httpx)\.(get|post|put|patch|delete|request)$/.test(full) && c.recv === 'requests' && !/timeout|\*\*/.test(args?.text ?? '')) add(n, 'medium', 'Web request with no time limit', '`requests` waits forever by default. One stuck server freezes this code.', 'Add `timeout=10` or similar.');
      if (/^subprocess\.|^os\.system$/.test(full) && (full === 'os.system' || /shell\s*=\s*True/.test(args?.text ?? '')) && a[0]?.type !== 'string' | /^f/.test(a[0]?.text ?? '')) add(n, 'high', 'Builds a shell command from values', 'A value containing `;` or `&&` can run extra commands.', 'Pass a list of arguments and drop `shell=True`.');
      if (full === 'open' && n.parent?.type === 'assignment' ) { const v = field(n.parent, 'left')?.text; const body = enclosing(n, cfg)?.text ?? text; if (v && /^\w+$/.test(v) && !new RegExp(`\\b${v}\\.close\\(|return\\s+${v}\\b`).test(body)) add(n, 'medium', 'File opened but never closed here', 'Data may not be fully written, and open files pile up.', 'Use `with open(...) as f:`.'); }
      if (/^(pickle|cPickle)\.loads?$/.test(full)) add(n, 'medium', 'pickle can run code while loading', 'A pickle file from someone else can run commands when opened.', 'Only load files you created, or use JSON.');
      if (full === 'time.sleep' && asyncOwner(n)) add(n, 'high', 'Freezes the whole async program', '`time.sleep` in an async function blocks every other task too.', 'Use `await asyncio.sleep(...)`.');
    }
    if (isJs(langId)) {
      if ((full === 'eval' || (c.name === 'Function' && isNew(n.type))) && a[0]?.type !== 'string') add(n, 'high', 'Runs text as code', 'If the text can come from a user, they can run anything they like.', 'Find a way that does not need `eval`.');
      if (c.name === 'forEach' && /^async\b/.test(a[0]?.text ?? '')) add(n, 'high', '`forEach` does not wait for async work', 'The code after it runs before the items are done, and errors inside are lost.', 'Use `for...of` with `await`, or `await Promise.all(items.map(...))`.');
      if (full === 'JSON.parse' && !insideTry(n) && !isTest && /localStorage|sessionStorage|\.body|data|text|raw|input|res/i.test(args?.text ?? '')) add(n, 'medium', 'Broken JSON will crash this', '`JSON.parse` throws on bad or empty text, and nothing here catches it.', 'Wrap it in try/catch and choose a fallback.');
      if (/^(parseInt)$/.test(full) && a.length === 1) add(n, 'low', 'parseInt can return NaN', 'Text that is not a number gives `NaN`, which then spreads through every calculation.', 'Check `Number.isNaN(...)` afterwards.');
    }
    if (langId === 'java') {
      if (c.name === 'get' && a.length === 0 && c.recv && (/\.findBy\w*\([^)]*\)$|\.findById\([^)]*\)$|\.findFirst\(\)$|\.findAny\(\)$/.test(c.recv) || (/^\w+$/.test(c.recv) && new RegExp(`Optional<[^=;]*>\\s+${c.recv}\\b`).test(text) && !new RegExp(`${c.recv}\\s*\\.\\s*(isPresent|isEmpty)\\(`).test(enclosing(n, cfg)?.text ?? '')))) add(n, 'high', 'Crashes when nothing is found', '`.get()` on an empty Optional throws NoSuchElementException.', 'Use `.orElseThrow(() -> ...)` with a clear message, or `.orElse(...)`.');
      if (/^(Integer\.parseInt|Long\.parseLong|Double\.parseDouble)$/.test(full) && !insideTry(n) && !isTest) add(n, 'medium', 'Text that is not a number will crash this', `\`${c.name}\` throws NumberFormatException on empty or non-number text.`, 'Check the text first or catch the exception.');
    }
    // A forgotten await, checked against the real function in this codebase.
    if (ws && !isTest && (isJs(langId) || langId === 'python') && n.parent?.type === 'expression_statement') {
      const call = ws.files.get(file)?.calls.find((k) => k.line === line(n) && k.name === c.name);
      const target = call?.sure && call.to?.length === 1 && ws.byId.get(call.to[0]);
      // In JavaScript, starting work without waiting is normal when that work deals with its own errors.
      const own = target && langId !== 'python' ? handlesErrors(ws, target) : false;
      if (target?.isAsync && !own) add(n, langId === 'python' ? 'high' : 'medium', `Nobody waits for \`${c.name}\``, langId === 'python' ? `\`${c.name}\` is async (${target.file}:${target.start}). Without \`await\` it never runs at all.` : `\`${c.name}\` is async (${target.file}:${target.start}). The code moves on before it finishes, and its errors can be lost.`, 'Add `await`, or handle the promise on purpose.');
    }
  };
  visit(root);

  if (!isTest) lines.forEach((l, i) => {
    const m = /(?:\/\/|#|\*|<!--)\s*(?:TODO|FIXME|HACK|XXX)\b[:\s]*(.{0,80})/.exec(l);
    if (m) add(i + 1, 'low', 'Unfinished work marked here', oneLine(m[1] || 'The author left a TODO note.', 100), 'Finish it, or track it somewhere people will see.');
    if (/(?:\/\/|#)\s*(\.\.\.\s*)?(rest of (the )?(code|implementation)|existing code|implementation here|your code here|add your .* here)/i.test(l)) add(i + 1, 'high', 'Leftover AI placeholder', 'This comment usually stands where real code should be. Something may be missing.', 'Check whether the code it refers to exists.');
    if (/raise NotImplementedError|throw new (UnsupportedOperationException|NotImplementedException|Error\(["']not implemented)/i.test(l) && !/abstract/i.test(lines.slice(Math.max(0, i - 6), i).join('\n'))) add(i + 1, 'medium', 'Not built yet', 'Calling this always fails.', 'Write it, or make sure nothing calls it.');
  });

  if (ws && ws.files.has(file)) importChecks(ws, file, langId, add);
  const seen = new Set();
  const rank = { high: 0, medium: 1, low: 2 };
  return found.filter((p) => { const k = p.line + p.title; return seen.has(k) ? false : seen.add(k); }).sort((a, b) => rank[a.severity] - rank[b.severity] || a.line - b.line);
}

/** Expressions joined into a query: is each one a value, or a table/column name, and is that name fixed in the code? */
function pasted(s, type, langId) {
  const out = [];
  const judge = (before, expr, after = '') => {
    if (/^\s*['"]?\s+AS\s/i.test(after)) return; // a label in the result, not a condition
    if (/^\s*[\w.]*(col|column|table|field|ident)\w*\s*\(/i.test(expr)) return; // a helper that returns a name
    if (/=>\s*["'`](\?|:\w*|\$\d*|%s)["'`]|^["'`]?\s*[,\s]*["'`]\.join\(\s*["'`]?(\?|%s|:)|placeholder|^\s*(binds?|params?)\s*$/i.test(expr) || /["'](\?|%s)["']\s*\]?\s*\*/.test(expr)) return; // "?, ?, ?"
    const value = /(=|<|>|\bLIKE|\bIN\s*\(|\bVALUES\s*\([^()]*|\bLIMIT|\bOFFSET|\bBETWEEN|%|['"])\s*$/i.test(before) && !/\bSET\s*$/i.test(before);
    const fixed = /^\s*(self\._|this\.#|[A-Z][A-Z0-9_]*\b(?!\())|\b(quote\w*|escape_?id\w*|ident\w*|sql\.Identifier)\s*\(/i.test(expr) && !/^\s*[a-z]\w*\s*$/.test(expr);
    out.push({ expr: expr.trim(), value, fixed });
  };
  const re = type === 'template_string' ? /\$\{([^{}]*(?:\{[^{}]*\}[^{}]*)*)\}/g : langId === 'python' && /(^|\s|\()[rR]?[fF][rR]?["']/.test(s) ? /(?<!\{)\{([^{}]+)\}/g : langId === 'php' && s[0] === '"' ? /\{?\$(\w+(?:(?:->|\[)[\w'\]>-]+)*)\}?/g : langId === 'csharp' && s[0] === '$' ? /(?<!\{)\{([^{}]+)\}/g : null;
  if (re) for (const m of s.matchAll(re)) judge(s.slice(0, m.index), m[1], s.slice(m.index + m[0].length));
  else if (type.startsWith('binary_')) for (const m of s.matchAll(/(["'])\s*\+\s*(?=[^\s"'+])([^+]+?)\s*(?=\+|$)/g)) judge(s.slice(0, m.index), m[2]);
  return out;
}

function enclosing(n, cfg) { let p = n.parent; while (p && !cfg.functions.has(p.type) && !cfg.lambdas.has(p.type)) p = p.parent; return p; }
function insideTry(n) { for (let p = n.parent, below = n; p; below = p, p = p.parent) { if (/^try/.test(p.type) && field(p, 'body')?.id === below.id) return true; if (/function|method|arrow|program/.test(p.type)) return false; } return false; }
function asyncOwner(n) { for (let p = n.parent; p; p = p.parent) { if (p.type === 'lambda') return false; if (p.type === 'function_definition') return /^async/.test(p.text); } return false; }

function handlesErrors(ws, sym) {
  try { return /\btry\s*\{|\.catch\(/.test(ws.read(sym.file).split('\n').slice(sym.start - 1, sym.end).join('\n')) || !!ws.implementationsOf(sym.id).length && ws.implementationsOf(sym.id).every((s) => handlesErrors(ws, s)); } catch { return false; }
}

const manifests = new Map();
/** Packages listed in every package.json from this file's folder up to the workspace root. */
function jsPackages(ws, file) {
  const names = new Set();
  let any = false;
  for (let d = path.posix.dirname(file); ; d = path.posix.dirname(d)) {
    const p = path.join(ws.root, d, 'package.json');
    try {
      const m = fs.statSync(p).mtimeMs;
      let hit = manifests.get(p);
      if (hit?.m !== m) { const j = JSON.parse(fs.readFileSync(p, 'utf8')); hit = { m, names: [j.name, ...['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'].flatMap((k) => Object.keys(j[k] ?? {}))], workspaces: !!j.workspaces }; manifests.set(p, hit); }
      any = true;
      hit.names.forEach((n) => n && names.add(n));
      if (hit.workspaces) return null; // packages may live next door
    } catch { /* none here */ }
    if (d === '.' || d === '/') break;
  }
  return any ? names : null;
}

function importChecks(ws, file, langId, add) {
  const f = ws.files.get(file);
  if (ws.virtual.has(file) && !fs.existsSync(ws.abs(file))) return; // pasted code has no neighbours
  if (isJs(langId)) {
    const pk = jsPackages(ws, file);
    for (const i of f.imports) {
      if (i.typeOnly) continue;
      const m = i.module;
      if (m.startsWith('.')) { if (!i.target && !/\.(css|scss|sass|less|svg|png|jpe?g|gif|webp|wasm|txt|md|node|html|mp\d|woff2?)(\?|$)/.test(m) && !/\?/.test(m) && !fs.existsSync(path.join(ws.root, path.dirname(file), m))) add(i.line, 'high', 'Imports a file that does not exist', `\`${m}\` was not found next to this file.`, 'Fix the path or create the file.'); continue; }
      if (!pk || !/^(@[\w.-]+\/)?[\w.-]+(\/|$)/.test(m) || /^(node|bun|cloudflare|virtual|astro):/.test(m)) continue;
      const name = m.split('/').slice(0, m.startsWith('@') ? 2 : 1).join('/');
      if (!builtins.has(name) && !pk.has(name) && !pk.has(`@types/${name}`) && !i.target) add(i.line, 'medium', 'Package is not in package.json', `\`${name}\` is used here but never listed. It will be missing on a fresh install, or it may be a name an AI made up.`, 'Check that the package is real, then add it.');
    }
  }
  if (langId === 'python') for (const i of f.imports) {
    if (/^\.+\w/.test(i.module) && !i.target) { add(i.line, 'high', 'Imports a file that does not exist', `\`${i.module}\` was not found in this package.`, 'Fix the name or create the file.'); continue; }
    if (i.from && i.target && !i.target.endsWith('__init__.py')) for (const n of i.names) {
      const t = ws.files.get(i.target);
      if (!t || t.error || n.name === '*' || i.target.endsWith(`/${n.name}.py`) || i.target === `${n.name}.py`) continue;
      const side = path.join(ws.root, path.dirname(i.target), n.name);
      if (path.posix.basename(i.target, '.py') !== i.module.split('.').pop() && (fs.existsSync(`${side}.py`) || fs.existsSync(side))) continue; // a neighbouring file, not a name inside this one
      if (!t.symbols.some((s) => s.name === n.name) && !t.imports.some((k) => k.names.some((x) => x.alias === n.name || x.alias === '*'))) {
        let src = ''; try { src = ws.read(i.target); } catch { continue; }
        if (!new RegExp(`\\b${n.name}\\b`).test(src)) add(i.line, 'high', 'Imports a name that does not exist', `\`${n.name}\` is not in ${i.target}. This line fails as soon as the file loads.`, 'Check the spelling, or whether it was renamed or invented.');
      }
    }
  }
}

/** What to try that could break this code, from its inputs and what the body does with them. */
export function edgeCases(sym, code) {
  const out = [];
  const add = (input, tryThis, why) => out.push({ input, try: tryThis, why });
  for (const p of (sym?.params ?? []).slice(0, 8)) {
    const n = p.name.replace(/^[*&$.{[\s]+/, '').replace(/[^\w].*$/, '');
    if (!n) continue;
    const used = (re) => new RegExp(re.replace(/@/g, `\\b${n}`)).test(code);
    const ty = (p.type ?? '').toLowerCase();
    if (/request|response|context|event|^ctx|model$/.test(ty)) continue;
    const other = /^[A-Z]\w+$/.test((p.type ?? '').replace(/[?!]$/, '')) && !/^(String|Integer|Long|Double|Float|Number|Int|List|Array|Set|Map|Char|Collection|Decimal|BigDecimal|Str|Sequence|Iterable|Any)/.test(p.type);
    const isList = !other && (/list|array|\[\]|iterable|collection|set<|sequence/.test(ty) || used('for\\s*\\(?.*(in|of|:)\\s+@\\b') || used('@\\.(map|filter|forEach|stream|reduce)\\b') || used('\\b(sum|len|max|min|sorted|any|all|count)\\(\\s*@\\s*\\)'));
    const perItem = used('/\\s*(len\\(\\s*@\\s*\\)|count\\(\\s*@\\s*\\)|@\\.(length|size\\(\\)|Count|len\\(\\)))');
    const isText = !other && (/str|text|char/.test(ty) || used('@\\.(strip|trim|split|lower|toLowerCase|toUpperCase|startswith|startsWith|replace|matches)\\b'));
    const isNum = !other && (/int|long|float|double|number|decimal/.test(ty) || used('@\\s*[-*/%<>]\\s*[\\w.]') || used('[-*/%<>]\\s*@\\b'));
    if (used('/\\s*@\\b(?!\\s*[/*])') || used('(?<!%)%\\s*@\\b')) add(n, '0', 'the code divides by it');
    if (isList) { add(n, 'an empty list', perItem ? 'the code divides by how many there are, which would be zero' : used('@\\s*\\[\\s*(0|-1)\\s*\\]|@\\.get\\(0\\)|@\\.(first|at)\\b') ? 'the code takes an item from it by position' : 'loops do nothing and totals may be undefined'); add(n, 'one item, and duplicates', 'comparisons and first/last logic often slip here'); } else if (isText) add(n, 'empty text, spaces only, and emoji or accents', 'text checks often forget these');
    else if (isNum) add(n, '0, a negative number, and a very large one', 'limits are where number logic breaks');
    if (!/^(int|long|double|float|boolean|bool|char|byte|short)$/.test(ty) && !p.optional && !new RegExp(`\\b${n}\\b\\s*(===?|!==?|is)\\s*(not\\s+)?(null|undefined|None|nil)|!\\s*${n}\\b|not\\s+${n}\\b|if\\s*\\(?\\s*${n}\\s*[):]|\\b${n}\\s*\\?|@NonNull|@NotNull|@Valid|requireNonNull`).test(code) && used('@\\s*[.\\[]')) add(n, 'nothing at all (null / None)', 'it is used right away, with no check that it exists');
  }
  return out.slice(0, 8);
}
