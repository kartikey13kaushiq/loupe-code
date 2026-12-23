// Which syntax-tree node types mean "function", "call", "loop"... in each language.
// Adding a language = one entry here plus its grammar in build.mjs.

const set = (s) => new Set(s.trim().split(/\s+/));

const JS = {
  functions: set('function_declaration generator_function_declaration method_definition method_signature abstract_method_signature'),
  lambdas: set('arrow_function function_expression generator_function function'),
  classes: set('class_declaration abstract_class_declaration interface_declaration enum_declaration class'),
  calls: { call_expression: 'function', new_expression: 'constructor' },
  imports: set('import_statement'),
};

export const LANGS = {
  javascript: { label: 'JavaScript', ext: ['js', 'mjs', 'cjs', 'jsx'], grammar: 'javascript', hljs: 'javascript', ...JS },
  typescript: { label: 'TypeScript', ext: ['ts', 'mts', 'cts'], grammar: 'typescript', hljs: 'typescript', ...JS },
  tsx: { label: 'TypeScript React', ext: ['tsx'], grammar: 'tsx', hljs: 'typescript', ...JS },
  java: {
    label: 'Java', ext: ['java'], grammar: 'java', hljs: 'java',
    functions: set('method_declaration constructor_declaration compact_constructor_declaration'),
    lambdas: set('lambda_expression'),
    classes: set('class_declaration interface_declaration enum_declaration record_declaration annotation_type_declaration'),
    calls: { method_invocation: 'name', object_creation_expression: 'type' },
    imports: set('import_declaration'),
  },
  python: {
    label: 'Python', ext: ['py', 'pyw'], grammar: 'python', hljs: 'python',
    functions: set('function_definition'), lambdas: set('lambda'), classes: set('class_definition'),
    calls: { call: 'function' }, imports: set('import_statement import_from_statement'),
  },
  go: {
    label: 'Go', ext: ['go'], grammar: 'go', hljs: 'go',
    functions: set('function_declaration method_declaration'), lambdas: set('func_literal'), classes: set('type_spec'),
    calls: { call_expression: 'function' }, imports: set('import_declaration'),
  },
  csharp: {
    label: 'C#', ext: ['cs'], grammar: 'c-sharp', hljs: 'csharp',
    functions: set('method_declaration constructor_declaration local_function_statement'), lambdas: set('lambda_expression'),
    classes: set('class_declaration interface_declaration struct_declaration record_declaration enum_declaration'),
    calls: { invocation_expression: 'function', object_creation_expression: 'type' }, imports: set('using_directive'),
  },
  php: {
    label: 'PHP', ext: ['php'], grammar: 'php', hljs: 'php',
    functions: set('function_definition method_declaration'), lambdas: set('anonymous_function arrow_function'),
    classes: set('class_declaration interface_declaration trait_declaration enum_declaration'),
    calls: { function_call_expression: 'function', member_call_expression: 'name', scoped_call_expression: 'name', object_creation_expression: null },
    imports: set('namespace_use_declaration'),
  },
  rust: {
    label: 'Rust', ext: ['rs'], grammar: 'rust', hljs: 'rust',
    functions: set('function_item function_signature_item'), lambdas: set('closure_expression'), classes: set('struct_item enum_item trait_item impl_item'),
    calls: { call_expression: 'function' }, imports: set('use_declaration'),
  },
  ruby: {
    label: 'Ruby', ext: ['rb', 'erb', 'rake', 'gemspec'], grammar: 'ruby', hljs: 'ruby',
    functions: set('method singleton_method'), lambdas: set('lambda'), classes: set('class module'),
    calls: { call: 'method' }, imports: set(''),
  },
  cpp: {
    label: 'C/C++', ext: ['cpp', 'cc', 'cxx', 'hpp', 'hh', 'h', 'c'], grammar: 'cpp', hljs: 'cpp',
    functions: set('function_definition'), lambdas: set('lambda_expression'), classes: set('class_specifier struct_specifier enum_specifier'),
    calls: { call_expression: 'function', new_expression: 'type' }, imports: set('preproc_include'),
  },
};

// Languages translated into the common tree (see neutral.mjs). One profile serves them all.
export const NEUTRAL = {
  neutral: true,
  functions: set('function_definition'), lambdas: set('lambda'), classes: set('class_definition'),
  calls: { call: 'function', new_expression: 'constructor' }, imports: set('import_statement'),
};
const more = {
  kotlin: ['Kotlin', 'kt kts'], swift: ['Swift', 'swift'], scala: ['Scala', 'scala sc sbt'], dart: ['Dart', 'dart'], lua: ['Lua', 'lua luau'], r: ['R', 'r'],
  julia: ['Julia', 'jl'], elixir: ['Elixir', 'ex exs'], erlang: ['Erlang', 'erl hrl'], haskell: ['Haskell', 'hs'], ocaml: ['OCaml', 'ml'], bash: ['Shell', 'sh bash zsh ksh bats'],
  powershell: ['PowerShell', 'ps1 psm1'], perl: ['Perl', 'pl pm t'], groovy: ['Groovy', 'groovy gradle gvy jenkinsfile'], zig: ['Zig', 'zig'], nim: ['Nim', 'nim nims'], d: ['D', 'd'],
  ada: ['Ada', 'adb ads ada'], objc: ['Objective-C', 'm mm'], matlab: ['MATLAB', 'matlab'], solidity: ['Solidity', 'sol'], gdscript: ['GDScript', 'gd'],
  gleam: ['Gleam', 'gleam'], elm: ['Elm', 'elm'], rescript: ['ReScript', 'res'], glsl: ['GLSL', 'glsl vert frag comp geom'], cuda: ['CUDA', 'cu'], arduino: ['Arduino', 'ino'],
};
for (const [id, [label, ext]] of Object.entries(more)) LANGS[id] = { label, ext: ext.split(' '), grammar: id, hljs: id, ...NEUTRAL };
for (const [id, label, ext] of [['clojure', 'Clojure', 'clj cljs cljc edn bb'], ['commonlisp', 'Common Lisp', 'lisp cl lsp asd'], ['scheme', 'Scheme', 'scm ss sld sls'], ['racket', 'Racket', 'rkt'], ['elisp', 'Emacs Lisp', 'el'], ['fennel', 'Fennel', 'fnl janet hy']]) LANGS[id] = { label, ext: ext.split(' '), reader: 'lisp', hljs: id === 'clojure' ? 'clojure' : id === 'scheme' || id === 'racket' ? 'scheme' : 'lisp', ...NEUTRAL };
// Pages with a script inside: the script is read as TypeScript, in place.
export const PAGES = set('vue svelte astro html htm');
LANGS.typescript.ext.push(...PAGES);

// Names for languages read by the universal reader. Any other extension works too, under its own name.
const NAMES = Object.fromEntries('f90:Fortran f95:Fortran f03:Fortran f08:Fortran vim:Vim script cob:COBOL cbl:COBOL cpy:COBOL pas:Pascal pp:Pascal dpr:Delphi lpr:Pascal vb:Visual Basic vbs:VBScript bas:BASIC fs:F# fsx:F# fsi:F# f:Fortran for:Fortran f77:Fortran sql:SQL pls:PL/SQL plsql:PL/SQL pkb:PL/SQL pks:PL/SQL tpb:PL/SQL tps:PL/SQL prc:PL/SQL fnc:PL/SQL trg:PL/SQL typ:PL/SQL vw:SQL ddl:SQL abap:ABAP asm:Assembly s:Assembly nasm:Assembly tcl:Tcl tm:Tcl awk:AWK bat:Batch cmd:Batch coffee:CoffeeScript cr:Crystal hx:Haxe v:Verilog/V sv:SystemVerilog vhd:VHDL vhdl:VHDL cls:Apex trigger:Apex purs:PureScript idr:Idris lean:Lean sml:Standard ML raku:Raku odin:Odin jai:Jai mojo:Mojo carbon:Carbon hack:Hack sas:SAS do:Stata tf:Terraform hcl:HCL proto:Protocol Buffers graphql:GraphQL gql:GraphQL prisma:Prisma mk:Makefile makefile:Makefile dockerfile:Dockerfile cmake:CMake nix:Nix fish:Fish wgsl:WGSL hlsl:HLSL metal:Metal ahk:AutoHotkey au3:AutoIt applescript:AppleScript st:Smalltalk fth:Forth pro:Prolog plg:Prolog feature:Gherkin robot:Robot Framework sed:sed ql:CodeQL bicep:Bicep cairo:Cairo move:Move vy:Vyper pony:Pony red:Red io:Io wat:WebAssembly fypp:Fortran ftn:Fortran jsp:JSP cfm:ColdFusion cfc:ColdFusion p:Progress i:Progress 4gl:4GL rpg:RPG rpgle:RPG pli:PL/I nut:Squirrel as:ActionScript mq4:MQL mq5:MQL gms:GAMS mod:Modula sc:SuperCollider code:Code'.split(/ (?=[a-z0-9]+:)/).map((x) => { const i = x.indexOf(':'); return [x.slice(0, i), x.slice(i + 1)]; }));

// Settings, data and prose: shown and explained, but there are no functions to find in them.
const TEXT = { xml: 'xml', xsd: 'xml', xsl: 'xml', svg: 'xml', css: 'css', scss: 'scss', sass: 'scss', less: 'less', json: 'json', jsonc: 'json', json5: 'json', yml: 'yaml', yaml: 'yaml', md: 'markdown', mdx: 'markdown', rst: 'plaintext', adoc: 'asciidoc', properties: 'properties', toml: 'ini', ini: 'ini', cfg: 'ini', conf: 'ini', env: 'ini', txt: 'plaintext', csv: 'plaintext', tsv: 'plaintext', tex: 'latex', ejs: 'xml', hbs: 'handlebars', editorconfig: 'ini', gitignore: 'plaintext', log: 'plaintext', diff: 'diff', patch: 'diff', asciidoc: 'asciidoc', markdown: 'markdown', pod: 'plaintext', org: 'plaintext', textile: 'plaintext', wiki: 'plaintext', rd: 'latex', bib: 'latex', api: 'plaintext', csproj: 'xml', vbproj: 'xml', props: 'xml', targets: 'xml', resx: 'xml', plist: 'xml', config: 'xml', manifest: 'xml', jsonl: 'json', webmanifest: 'json', cabal: 'ini', lfm: 'plaintext', dfm: 'plaintext' };
const BINARY = set(`png jpg jpeg gif webp bmp ico icns tif tiff psd ai pdf doc docx xls xlsx ppt pptx odt zip gz tgz bz2 xz 7z rar jar war ear class o obj a lib so dll dylib exe bin dat db sqlite sqlite3 mdb wasm pyc pyo pyd whl egg apk aab ipa dmg iso img mp3 mp4 mov avi mkv wav flac ogg webm ttf otf woff woff2 eot glb gltf blend fbx stl npy npz pkl pickle pt pth onnx h5 parquet arrow feather keystore jks p12 pfx der crt cer pem key lock map snap min sum nib xib storyboard pbxproj rds rdata mat tfstate`);

const byExt = {};
for (const [id, l] of Object.entries(LANGS)) for (const e of l.ext) byExt[e] ??= id;
// "any:cob" and friends: whatever has no profile above is read by the universal reader.
const target = LANGS;
const anyCache = {};
for (const id of Object.keys(NAMES)) anyCache[id] = null;
export const cfgOf = (id) => target[id] ?? (id?.startsWith('any:') ? (anyCache[id.slice(4)] ??= { label: NAMES[id.slice(4)] ?? (id.slice(4).toUpperCase() || 'Code'), ext: [id.slice(4)], hljs: HL[id.slice(4)] ?? id.slice(4), ...NEUTRAL }) : undefined);
const HL = { f90: 'fortran', f95: 'fortran', f03: 'fortran', f08: 'fortran', fypp: 'fortran', cob: 'cobol', cbl: 'cobol', pas: 'delphi', pp: 'delphi', dpr: 'delphi', vb: 'vbnet', bas: 'basic', fs: 'fsharp', fsx: 'fsharp', f: 'fortran', for: 'fortran', asm: 'x86asm', s: 'x86asm', nasm: 'x86asm', bat: 'dos', cmd: 'dos', coffee: 'coffeescript', cr: 'crystal', hx: 'haxe', v: 'verilog', sv: 'verilog', vhd: 'vhdl', cls: 'java', trigger: 'java', tf: 'ini', hcl: 'ini', proto: 'protobuf', mk: 'makefile', cmake: 'cmake', st: 'smalltalk', pro: 'prolog', feature: 'gherkin', do: 'stata', pls: 'sql', plsql: 'sql', pkb: 'sql', pks: 'sql', sml: 'sml', gql: 'graphql', hlsl: 'cpp', metal: 'cpp', wgsl: 'rust' };

// Files whose content, not name, says what they are (no extension, "#!/usr/bin/env python").
const known = new Map();
const SHEBANG = [[/\b(ba|z|k|da)?sh\b/, 'bash'], [/python/, 'python'], [/node|deno|bun/, 'javascript'], [/ruby/, 'ruby'], [/perl/, 'perl'], [/php/, 'php'], [/lua/, 'lua'], [/Rscript/, 'r'], [/awk/, 'any:awk'], [/tclsh|wish/, 'any:tcl'], [/fish/, 'any:fish'], [/elixir/, 'elixir'], [/groovy/, 'groovy'], [/pwsh/, 'powershell'], [/julia/, 'julia']];
/** Look inside a file we cannot place by name. Returns false if it is not text. */
export function learn(file, head) {
  if (head.includes('\0')) return false;
  const bang = /^#!.*/.exec(head)?.[0];
  if (bang) { const hit = SHEBANG.find(([re]) => re.test(bang)); if (hit) known.set(file, hit[1]); }
  return true;
}
export const needsLook = (file) => { const e = extOf(file); return !byExt[e] && !TEXT[e] && !NAMES[e]; };

export const extOf = (file) => { const b = file.split('/').pop().toLowerCase(); return /^(makefile|gnumakefile)/.test(b) ? 'makefile' : /^(docker|container)file/.test(b) ? 'dockerfile' : /^jenkinsfile/.test(b) ? 'jenkinsfile' : /^(rakefile|gemfile|podfile|fastfile|vagrantfile|brewfile)$/.test(b) ? 'rb' : b === 'cmakelists.txt' ? 'cmake' : b.startsWith('.') && !b.slice(1).includes('.') ? b.slice(1) : /\.([a-z0-9_]+)$/.exec(b)?.[1] ?? ''; };
export const isBinaryName = (file) => BINARY.has(extOf(file));
export const isData = (file) => !!TEXT[extOf(file)];
/** Some endings are shared by unrelated languages. The content settles it. */
export function settle(file, text) {
  const e = extOf(file);
  if (e === 'h' && /^\s*@(interface|protocol|class|end)\b/m.test(text)) known.set(file, 'objc');
  else if (e === 'm' && !/^\s*(@|#\s*(import|include)|\/\/|\/\*)/m.test(text) && /^\s*(function|classdef|%|end\b)/m.test(text)) known.set(file, 'matlab');
  else if (e === 'pl' && /^\s*:-\s|^[a-z]\w*\(.*\)\s*:-/m.test(text) && !/^\s*(use|my|sub)\s/m.test(text)) known.set(file, 'any:pro');
  else if (e === 'cls' && /^VERSION \d|^Attribute VB_/m.test(text)) known.set(file, 'any:vb');
  else if (/^(h|m|pl|cls)$/.test(e)) known.delete(file);
}
/** Is this an ending that is known to hold code? */
export const isKnownCode = (ext) => !!(byExt[ext] || NAMES[ext]);
export function langOf(file) {
  if (known.has(file)) return known.get(file);
  const e = extOf(file);
  if (byExt[e]) return byExt[e];
  return TEXT[e] || BINARY.has(e) || !e ? null : `any:${e}`;
}
export const isReadable = (file) => !BINARY.has(extOf(file));
export const isPage = (file) => PAGES.has(extOf(file));
export const hljsOf = (file) => isPage(file) ? 'xml' : cfgOf(langOf(file))?.hljs ?? TEXT[extOf(file)] ?? 'plaintext';
export const labelOf = (file) => isPage(file) ? { vue: 'Vue', svelte: 'Svelte', astro: 'Astro' }[extOf(file)] ?? 'HTML' : cfgOf(langOf(file))?.label ?? (extOf(file).toUpperCase() || 'Text');
export const FAMILY = [['javascript', 'typescript', 'tsx', 'any:coffee', 'rescript'], ['java', 'kotlin', 'scala', 'groovy', 'clojure'], ['cpp', 'objc', 'swift', 'cuda', 'arduino', 'any:metal'], ['elixir', 'erlang', 'gleam'], ['csharp', 'any:vb', 'any:fs']];
/** Languages where a method must be called through self/this. Elsewhere a bare name can be a method of the same class. */
export const EXPLICIT_SELF = new Set(['javascript', 'typescript', 'tsx', 'python', 'php', 'rust', 'go', 'lua', 'perl', 'gdscript']);

const tested = new Map();
export const isTestFile = (f) => { let r = tested.get(f); if (r === undefined) { if (tested.size > 50_000) tested.clear(); tested.set(f, r = looksLikeTest(f)); } return r; };
const looksLikeTest = (f) =>
  !/\.(tpb|tps|pks|pkb)$/i.test(f) ? looksLike(f) : /(^|\/)tests?\//i.test(f);
const looksLike = (f) =>
  /(^|\/)(tests?([-_][\w-]+)?|__tests__|specs?|e2e|testing|testsuite|t)\//i.test(f) || /(^|\/)src\/test\//.test(f) ||
  /(^|\/)(test_[^/]*|[^/]*_test|tests?|test-[^/]*|[^/]*_spec|spec_[^/]*)\.\w+$/i.test(f) || /\.(test|spec)\.\w+$/.test(f) || /(Test|Tests|TestCase|IT)\.(java|cs|php|kt|swift|scala|groovy|dart|hs|cls)$/.test(f);

/** Every language worth offering by name, as [id, label], in alphabetical order. */
export function languageList() {
  const seen = new Map(Object.entries(LANGS).map(([id, l]) => [l.label, id]));
  for (const [ext, label] of Object.entries(NAMES)) if (!seen.has(label)) seen.set(label, `any:${ext}`);
  return [...seen].map(([label, id]) => [id, label]).sort((a, b) => a[1].localeCompare(b[1]));
}
/** A file ending for a language id, name or ending. */
export function extFor(name) {
  const n = String(name || 'code').toLowerCase().trim().replace(/^any:/, '').replace(/^\./, '');
  if (n === 'text' || n === 'plaintext') return 'txt';
  const hit = LANGS[n] ?? Object.values(LANGS).find((l) => l.label.toLowerCase() === n || l.ext.includes(n));
  if (hit) return LANGS[n] || hit.label.toLowerCase() === n ? hit.ext[0] : n;
  return Object.entries(NAMES).find(([, l]) => l.toLowerCase() === n)?.[0] ?? (n.replace(/[^a-z0-9]/g, '') || 'code');
}
