// Prints the notes of one version from CHANGELOG.md. Stops when the tag, package.json and the changelog do not agree.
import fs from 'node:fs';

const v = (process.argv[2] ?? '').replace(/^v/, ''), pkg = JSON.parse(fs.readFileSync('package.json', 'utf8')).version;
if (v !== pkg) { console.error(`The tag says ${v}, package.json says ${pkg}.`); process.exit(1); }
const part = fs.readFileSync('CHANGELOG.md', 'utf8').split(/^## /m).find((x) => x.startsWith(`[${v}]`));
if (!part) { console.error(`CHANGELOG.md has nothing about ${v}.`); process.exit(1); }
console.log(`${part.split('\n').slice(1).join('\n').replace(/^\[[\d.]+\]: .*$/gm, '').trim()}

## Install

- **Windows, everything:** download \`loupe-${v}.zip\`, unpack it, and double-click \`Install.bat\`. It adds Loupe to VS Code and Cursor, and to Claude Code.
- **Any system, VS Code only:** download \`loupe.vsix\` and run \`code --install-extension loupe.vsix\`.

Then restart the editor.`);
