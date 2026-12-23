// Which syntax-tree node types mean "function", "call", "loop"... in each language.
// Adding a language = one entry here plus its grammar in build.mjs.

const set = (s) => new Set(s.trim().split(/\s+/));

const JS = {
  functions: set('function_declaration generator_function_declaration method_definition method_signature abstract_method_signature'),
  lambdas: set('arrow_function function_expression generator_function'),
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
    functions: set('function_item'), lambdas: set('closure_expression'), classes: set('struct_item enum_item trait_item impl_item'),
    calls: { call_expression: 'function' }, imports: set('use_declaration'),
  },
  ruby: {
    label: 'Ruby', ext: ['rb'], grammar: 'ruby', hljs: 'ruby',
    functions: set('method singleton_method'), lambdas: set('lambda'), classes: set('class module'),
    calls: { call: 'method' }, imports: set(''),
  },
  cpp: {
    label: 'C/C++', ext: ['cpp', 'cc', 'cxx', 'hpp', 'hh', 'h', 'c'], grammar: 'cpp', hljs: 'cpp',
    functions: set('function_definition'), lambdas: set('lambda_expression'), classes: set('class_specifier struct_specifier enum_specifier'),
    calls: { call_expression: 'function', new_expression: 'type' }, imports: set('preproc_include'),
  },
};

// Readable but not parsed: shown, highlighted and explained by the AI, without the call graph.
const TEXT = {
  html: 'xml', htm: 'xml', xml: 'xml', vue: 'xml', svelte: 'xml', css: 'css', scss: 'scss', json: 'json', yml: 'yaml', yaml: 'yaml',
  sql: 'sql', md: 'markdown', sh: 'bash', bash: 'bash', kt: 'kotlin', kts: 'kotlin', swift: 'swift', properties: 'ini', toml: 'ini',
  ini: 'ini', gradle: 'groovy', groovy: 'groovy', ps1: 'powershell', bat: 'dos', graphql: 'graphql', dart: 'dart', scala: 'scala', lua: 'lua', r: 'r', txt: 'plaintext',
};

const byExt = {};
for (const [id, l] of Object.entries(LANGS)) for (const e of l.ext) byExt[e] = id;

export const extOf = (file) => (/\.([a-z0-9]+)$/i.exec(file)?.[1] ?? '').toLowerCase();
export const langOf = (file) => byExt[extOf(file)] ?? null;
export const isReadable = (file) => !!(byExt[extOf(file)] || TEXT[extOf(file)]);
export const hljsOf = (file) => LANGS[langOf(file)]?.hljs ?? TEXT[extOf(file)] ?? 'plaintext';
export const labelOf = (file) => LANGS[langOf(file)]?.label ?? (extOf(file).toUpperCase() || 'Text');

export const isTestFile = (f) =>
  /(^|\/)(tests?|__tests__|spec|specs|e2e)\//i.test(f) || /(^|\/)src\/test\//.test(f) ||
  /(^|\/)(test_[^/]*|[^/]*_test)\.\w+$/.test(f) || /\.(test|spec)\.\w+$/.test(f) || /(Test|Tests|TestCase|IT)\.(java|cs|php|kt)$/.test(f);
