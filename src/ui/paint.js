import { esc } from './md.js';

const WORDS = new Set('abstract and as async await bool boolean break case catch char class const continue def default del do double elif else enum except export extends false final finally float fn for from func function go if implements import in instanceof int interface is lambda let long match mut new nil none None not null or override package pass private protected public raise return self static string struct super switch this throw throws True False true try type typeof undefined val var void when while with yield'.split(' '));
/** Light colouring for short pieces of code in any language. */
export function paint(code) {
  return code.replace(/(\/\/[^\n]*|(?<![\w&])#(?!\w+\()[^\n]*|\/\*[^]*?\*\/)|("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`)|(@\w[\w.]*)|\b(\d[\w.]*)\b|([A-Za-z_]\w*)(\s*\()?|[&<>]/g, (m, c, s, at, num, w, call) => c ? `<i class="c">${esc(c)}</i>` : s ? `<i class="s">${esc(s)}</i>` : at ? `<i class="a">${esc(at)}</i>` : num ? `<i class="n">${esc(num)}</i>` : w ? `${WORDS.has(w) ? `<i class="k">${w}</i>` : call ? `<i class="f">${w}</i>` : /^[A-Z]/.test(w) ? `<i class="t">${w}</i>` : w}${call ?? ''}` : esc(m));
}

/** The theme's own code colours, sent by the extension. Null goes back to Loupe's. */
export function useColors(c) { for (const k of 'kscnfta') c?.[k] ? document.documentElement.style.setProperty(`--tk-${k}`, c[k]) : document.documentElement.style.removeProperty(`--tk-${k}`); }
/** Calls back when the theme changes. */
export function onTheme(fn) { let t; new MutationObserver(() => { clearTimeout(t); t = setTimeout(fn, 200); }).observe(document.body, { attributes: true, attributeFilter: ['class', 'data-vscode-theme-id'] }); }
