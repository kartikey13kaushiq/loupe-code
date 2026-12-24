// Checks what the AI wrote against the code: every line number, file and name it mentions. No AI is used for this.
const PLACE = /(?<![\w/.-])((?:[\w@.+-]+\/)*[\w@.+-]*\.[A-Za-z]\w{0,9}):(\d+)(?:-(\d+))?/g;
const LINE = /(?<![\w`/.:#])L(\d+)(?:\s?[-–]\s?L?(\d+))?(?![\w])/g;
const NAME = /`([^`\n]+)`/g;

/** The numbered lines of the explained file that the AI was shown. */
export function shown(prompt) {
  const s = new Set(), file = /^File: (.+?) \([^()]*\)$/m.exec(prompt)?.[1] ?? ''; let mine = true;
  for (const l of prompt.split('\n')) {
    const m = /^(\d+)\| ?/.exec(l);
    if (m) { if (mine) s.add(+m[1]); } else if (/^### /.test(l)) mine = true; else if (/^(Caller|Called:|May be called:|Changes the same state:|Test) .*, \S+$/.test(l)) mine = l.endsWith(`, ${file}`);
  }
  for (const m of prompt.matchAll(/([\w@.+/-]+):(\d+)/g)) if (m[1] === file) s.add(+m[2]);
  const moved = /where they change it: .*/.exec(prompt)?.[0] ?? '';
  for (const m of moved.matchAll(/\bL(\d+)/g)) s.add(+m[1]);
  return s;
}

/** A right file name with a wrong folder in front: put the real path back when only one file fits. */
export function mendPlaces(text, ws) {
  return text.replace(PLACE, (all, p, a, b) => {
    if (ws.allFiles.includes(p)) return all;
    for (let t = p; t.includes('/');) { t = t.slice(t.indexOf('/') + 1); const hit = ws.allFiles.filter((f) => f === t || f.endsWith(`/${t}`)); if (hit.length === 1) return `${hit[0]}:${a}${b ? `-${b}` : ''}`; if (hit.length) break; }
    return all;
  });
}

/**
 * file: the explained file. prompt: what the AI was given. ws: the workspace.
 * Gives { lines, places, names } counted as right, and `wrong`: what does not exist or was never shown to it.
 */
export function checkAnswer(text, { file, prompt, ws }) {
  const seen = shown(prompt), wrong = [], out = { lines: 0, places: 0, names: 0, wrong };
  const say = (what, why) => { if (!wrong.some((w) => w.what === what)) wrong.push({ what, why }); };
  const total = (f) => { try { return ws.read(f).split('\n').length; } catch { return 0; } };
  // The whole file counts for names: the AI may know the line above from the talk, or guess it right.
  let own = ''; try { own = ws.read(file); } catch { /* pasted code */ }
  const plain = text.replace(/```[^]*?```/g, '');
  for (const m of plain.matchAll(PLACE)) {
    const [what, p, a, b] = m, hit = ws.allFiles.filter((f) => f === p || f.endsWith(`/${p}`));
    if (!hit.length) { if (/\//.test(p) || /\.(js|ts|py|java|go|rs|rb|php|cs|c|cpp|kt|swift)$/.test(p)) say(what, 'there is no such file in this project'); continue; }
    if (!hit.some((f) => +(b ?? a) <= total(f) && +a > 0)) say(what, 'that file has no such line'); else out.places++;
  }
  // Places in other files carry their own path, so a bare L12 always means the explained file.
  for (const m of plain.replace(PLACE, '').matchAll(LINE)) {
    const a = +m[1], b = +(m[2] ?? m[1]);
    if (seen.size && (!seen.has(a) || b < a || !seen.has(b))) say(m[0], `not a line of ${file.split('/').pop()} the AI was shown`); else out.lines++;
  }
  // Only plain names are tested: a made-up input such as `null` or `-1` is not a claim about the code.
  // Names the AI proposes itself ("rename it to ...", "use ...") are not claims about the code either.
  const outside = plain.replace(/^## (tests|imagine this|labels|picture)[^]*?(?=^## |$(?![^]))/gim, '');
  for (const m of outside.matchAll(NAME)) {
    const n = m[1].replace(/\(.*\)$/, '').replace(/^[@#$]+/, ''), leaf = n.split(/\.|::|->|#/).filter(Boolean).pop() ?? '';
    if (!/^[A-Za-z_]\w*((\.|::|->|#|\.#)[A-Za-z_]\w*)*$/.test(n) || leaf.length < 4 || /\b(rename|call it|name it|use|with|add|like|such as|to|say|write)\s*$/i.test(outside.slice(Math.max(0, m.index - 24), m.index)) || !/[a-z][A-Z]|_|\(/.test(m[1])) continue;
    if (prompt.includes(leaf) || own.includes(leaf) || ws.byName?.get?.(leaf)) out.names++; else say(`\`${m[1]}\``, 'that name is not in this code');
  }
  return out;
}
