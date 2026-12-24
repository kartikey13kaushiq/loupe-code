// The colours your theme gives to code, so that code inside Loupe looks like code in the editor.
// Panels are told every colour of the window by VS Code itself, but not these; they are read from the theme's own file.
import fs from 'node:fs';
import path from 'node:path';

const WANT = { k: ['keyword.control', 'keyword', 'storage.type', 'storage'], s: ['string'], c: ['comment'], n: ['constant.numeric', 'constant'], f: ['entity.name.function', 'support.function'], t: ['entity.name.type', 'entity.name.class', 'support.class', 'support.type'], a: ['meta.annotation', 'storage.type.annotation'] };

/** JSON with comments and trailing commas, as theme files are written. */
export function parseLoose(text) {
  let out = '';
  for (const m of text.replace(/^\uFEFF/, '').matchAll(/"(?:\\.|[^"\\])*"|\/\/[^\n]*|\/\*[^]*?\*\/|[^"/]+|\//g)) if (!/^\/[/*]/.test(m[0])) out += m[0];
  return JSON.parse(out.replace(/("(?:\\.|[^"\\])*")|,(?=\s*[}\]])/g, (_, s) => s ?? ''));
}
function load(file, seen = new Set()) {
  if (seen.has(file) || !/\.jsonc?$/i.test(file)) return [];
  seen.add(file);
  const j = parseLoose(fs.readFileSync(file, 'utf8')), near = (p) => path.join(path.dirname(file), p);
  return [...(j.include ? load(near(j.include), seen) : []), ...(typeof j.tokenColors === 'string' ? load(near(j.tokenColors), seen) : j.tokenColors ?? (Array.isArray(j) ? j : []))];
}
/** The rule that names a scope best wins, as in the editor: the longest match, and the later one when equal. */
export function pick(rules, scope) {
  let best = null, long = -1;
  for (const r of rules) for (const s of [r.scope].flat().flatMap((x) => String(x ?? '').split(',')).map((x) => x.trim())) if (r.settings?.foreground && !s.includes(' ') && s && (scope === s || scope.startsWith(`${s}.`)) && s.length >= long) { best = r.settings.foreground; long = s.length; }
  return best;
}
/** extensions: vscode.extensions.all. Null when the theme cannot be read; Loupe then uses its own colours. */
export function codeColors(extensions, name) {
  for (const x of extensions) for (const t of x.packageJSON?.contributes?.themes ?? []) if (t.id === name || t.label === name) {
    let rules; try { rules = load(path.join(x.extensionPath, t.path)); } catch { return null; }
    const out = {};
    for (const [k, l] of Object.entries(WANT)) { const c = l.map((s) => pick(rules, s)).find((v) => /^#[0-9a-f]{3,8}$/i.test(v ?? '')); if (c) out[k] = c; }
    return Object.keys(out).length > 2 ? out : null;
  }
  return null;
}
