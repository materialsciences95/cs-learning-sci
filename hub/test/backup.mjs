// A backup made in the reader, read back (backup.mjs; MIGRATION-READINESS.md, G4): what is and is not one, and that the
// files come out as they went in. In Node, with nothing running.   npm run test:backup
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readBackup } from '../backup.mjs';

const here = dirname(fileURLToPath(import.meta.url)), script = resolve(here, '..', 'backup.mjs');
let failed = 0, n = 0;
const check = (ok, what) => { n++; if (!ok) failed++; console.log((ok ? 'ok    ' : 'FAIL  ') + what); };
const throws = (fn, re) => { try { fn(); return false; } catch (e) { return re.test(String(e.message)); } };

const tags = '[\n{"tag":"course","items":[{"target":"a.md"}]},\n{"tag":"course:week-1","items":[]}\n]\n';
const meta = '{"path":"a.md","mine":{"name":"A new name.md"},"at":{"name":"0001-0000-dev"},"rev":1}\n';
const good = { what: 'x', v: 1, root: '/ws', copy: '.hub.kept.20261122T000000-abcd.json', at: '2026-11-22T00:00:00Z', files: { 'hub.json': { rev: 4, collections: [] }, '.hub.tags.json': tags, '.hub-meta.jsonl': meta } };
const b = readBackup(JSON.stringify(good));
check(b.files['.hub.tags.json'] === tags && b.files['.hub-meta.jsonl'] === meta && JSON.parse(b.files['hub.json']).rev === 4 && b.root === '/ws', 'a backup read: the tags and the details byte for byte, the settings as JSON');
check(Object.keys(readBackup(JSON.stringify({ ...good, files: { 'hub.json': {}, '.hub.tags.json': null, '.hub-meta.jsonl': null } })).files).join() === 'hub.json', 'a hub with no tags and no details yet: the settings alone');
check(throws(() => readBackup('nope'), /not JSON/) && throws(() => readBackup('{"files":{}}'), /not a backup/) && throws(() => readBackup(JSON.stringify({ v: 1, files: { 'hub.json': [] } })), /no settings/), 'what is not a backup is said not to be');
check(throws(() => readBackup(JSON.stringify({ ...good, files: { ...good.files, '.hub.tags.json': tags.slice(0, -3) } })), /not a list of tags/) && throws(() => readBackup(JSON.stringify({ ...good, files: { ...good.files, '.hub-meta.jsonl': meta + '{"path":"torn' } })), /damaged at line 2/), 'torn tags are found, and a torn line of the details, and where');

const dir = mkdtempSync(join(tmpdir(), 'hub-backup-')), file = join(dir, 'backup.json'), out = join(dir, 'out');
writeFileSync(file, JSON.stringify(good));
const run = (...a) => spawnSync(process.execPath, [script, ...a], { encoding: 'utf8' });
let r = run(file, out);
check(r.status === 0 && readFileSync(join(out, '.hub.tags.json'), 'utf8') === tags && readFileSync(join(out, '.hub-meta.jsonl'), 'utf8') === meta && JSON.parse(readFileSync(join(out, 'hub.json'), 'utf8')).rev === 4, 'written out into a new folder: the three files');
r = run(file, out);
check(r.status === 1 && /not empty/.test(r.stderr), 'a folder with something in it is refused: nothing is written over');
r = run('--check', file);
check(r.status === 0 && /1 lines/.test(r.stdout) && !existsSync(join(dir, 'hub.json')), '--check only says what it holds');
rmSync(dir, { recursive: true, force: true });
console.log(failed ? `FAIL: ${failed} of ${n}` : `PASS: ${n} checks`);
process.exit(failed ? 1 : 0);
