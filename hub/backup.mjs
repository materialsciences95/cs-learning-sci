// A backup made in the reader (Organize → Changes → "Download a backup…"; MIGRATION-READINESS.md, G4) written out again
// as the hub's own files, to put back by hand with the hub stopped:
//
//   npm run backup:files -- <hub-backup-….json> <a folder that is empty or not there yet>
//
// It writes hub.json, .hub.tags.json and .hub-meta.jsonl (those the backup holds) into that folder and nothing anywhere
// else: never into a workspace, which is the user's to copy them into. `node backup.mjs --check <file>` only says what
// a backup holds. The same on Windows (backup:files:win).
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const NAMES = ['hub.json', '.hub.tags.json', '.hub-meta.jsonl'];

// What a backup holds, checked: { root, at, files: { name: text } }, or an Error saying what is wrong with it.
export function readBackup(text) {
  let b;
  try { b = JSON.parse(text); } catch { throw new Error('not a backup: the file is not JSON'); }
  if (!b || typeof b !== 'object' || b.v !== 1 || !b.files || typeof b.files !== 'object') throw new Error('not a backup made by the hub (no "v": 1 with "files")');
  const settings = b.files['hub.json'];
  if (!settings || typeof settings !== 'object' || Array.isArray(settings)) throw new Error('the backup has no settings (hub.json)');
  const files = { 'hub.json': JSON.stringify(settings, null, 2) + '\n' };
  for (const n of NAMES.slice(1)) {
    const t = b.files[n];
    if (t == null) continue;
    if (typeof t !== 'string') throw new Error(`the backup's ${n} is not text`);
    // As the hub keeps them: the tags one JSON list (a tag a line), the details a line an entry. A file the hub could
    // not read would be left as it is by it, and said to be damaged: so it is said here first.
    if (n === '.hub.tags.json') { let l; try { l = JSON.parse(t); } catch { l = null; } if (!Array.isArray(l)) throw new Error(`the backup's ${n} is damaged (not a list of tags)`); }
    else for (const [i, line] of t.split('\n').entries()) { if (!line.trim()) continue; let o; try { o = JSON.parse(line); } catch { o = null; } if (!o || typeof o !== 'object') throw new Error(`the backup's ${n} is damaged at line ${i + 1}`); }
    files[n] = t;
  }
  return { root: typeof b.root === 'string' ? b.root : '', at: typeof b.at === 'string' ? b.at : '', files };
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const args = process.argv.slice(2).filter((a) => a !== '--win'), check = args[0] === '--check';
  const [file, into] = check ? [args[1]] : args;
  if (!file || (!check && !into)) { console.error('usage: npm run backup:files -- <hub-backup-….json> <an empty folder>\n       node backup.mjs --check <hub-backup-….json>'); process.exit(2); }
  let b;
  try { b = readBackup(readFileSync(file, 'utf8')); } catch (e) { console.error(String(e.message || e)); process.exit(1); }
  const lines = (t) => t.split('\n').filter((l) => l.trim()).length;
  console.log(`A backup of ${b.root || 'a workspace'} as it was ${b.at || 'at a time not said'}:`);
  for (const [n, t] of Object.entries(b.files)) console.log(`  ${n}  ${t.length} characters${n === 'hub.json' ? '' : `, ${lines(t)} lines`}`);
  if (check) process.exit(0);
  const dir = resolve(into);
  if (existsSync(dir) && readdirSync(dir).length) { console.error(`${dir} is not empty: name a new folder (nothing is ever written over)`); process.exit(1); }
  mkdirSync(dir, { recursive: true });
  for (const [n, t] of Object.entries(b.files)) writeFileSync(join(dir, n), t, { flag: 'wx' });
  console.log(`Written into ${dir}. With the hub stopped, copy them over the ones at the top of the workspace (keep the present ones aside first), then start the hub.`);
}
