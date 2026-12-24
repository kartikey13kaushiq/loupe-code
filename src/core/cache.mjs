// Answers are kept on this computer so the same code is never paid for twice.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';

export const homeDir = () => process.env.LOUPE_HOME ?? path.join(os.homedir(), '.loupe');
const dir = () => path.join(homeDir(), 'cache');
const VERSION = 1;
const DAYS = 30;

export const cacheKey = (...parts) => createHash('sha256').update(JSON.stringify([VERSION, ...parts])).digest('hex');
export function readCache(key) { let f; try { f = fs.openSync(path.join(dir(), key), 'r'); return Date.now() - fs.fstatSync(f).mtimeMs > DAYS * 864e5 ? null : fs.readFileSync(f, 'utf8'); } catch { return null; } finally { if (f !== undefined) fs.closeSync(f); } }
let swept = false;
export function writeCache(key, text) {
  try {
    fs.mkdirSync(dir(), { recursive: true, mode: 0o700 });
    fs.writeFileSync(path.join(dir(), key), text, { mode: 0o600 });
    if (swept) return;
    swept = true;
    for (const f of fs.readdirSync(dir())) { const p = path.join(dir(), f); if (Date.now() - fs.statSync(p).mtimeMs > DAYS * 864e5) fs.unlinkSync(p); }
  } catch { /* the cache is a convenience */ }
}
