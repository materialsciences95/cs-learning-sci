// Turns folders that were uploaded (copied) into the workspace into folders served where they are.
//
//   node serve-copies.mjs                                  list the copies in the workspace; change nothing
//   node serve-copies.mjs --search <folder> [--search …]   look for each copy's original under those folders and check it
//   node serve-copies.mjs <name> <original>                check one copy against the folder it came from
//   …add --apply to do it                                  (nothing is changed without it)
//   …add --deep to compare what is inside each file, not only its size
//   …add --folder <workspace> for a workspace other than ../data
//
// Run from hub/ as `npm run serve-copies -- …` (`:win` on Windows). On the hub's own computer only.
//
// The upload remembers nothing about where a folder came from, so the original has to be named (or found with
// --search). A copy is replaced only when EVERY file in it is in the original with the same size (and, with --deep,
// the same contents): a copy may be a codebase's code alone, so the original may hold more. Anything that does not
// match is reported and that copy is left as it is.
//
// What "replace" does, for each copy that matches:
//   1. the copy is moved, whole and not deleted, to <workspace>.replaced-copies/<name>/ beside the workspace;
//   2. the original is served under the copy's own name (the hub's --add-folder), so the paths do not change and
//      the notes, highlights, tags and keep marks on what is in it stay where they were;
//   3. if serving fails, the copy is moved back.
// Delete <workspace>.replaced-copies/ yourself once you have looked at the result.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, statSync, createReadStream } from 'node:fs';
import { basename, dirname, join, resolve, sep } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url)), top = resolve(here, '..');
const server = join(top, 'server-cpp');
const win = process.platform === 'win32' || process.argv.includes('--win');
const args = process.argv.slice(2).filter((a) => a !== '--win');
const take = (flag) => { const out = []; for (let i = 0; i < args.length;) { if (args[i] === flag && args[i + 1] != null) { out.push(args[i + 1]); args.splice(i, 2); } else i++; } return out; };
const has = (flag) => { const i = args.indexOf(flag); if (i < 0) return false; args.splice(i, 1); return true; };
const apply = has('--apply'), deep = has('--deep');
const searches = take('--search').map((s) => (s === '~' || s.startsWith('~/') ? homedir() + s.slice(1) : resolve(process.env.INIT_CWD || process.cwd(), s)));
const workspace = resolve(process.env.INIT_CWD || process.cwd(), take('--folder')[0] || join(top, 'data'));
const exe = process.env.HUBD || join(server, process.platform === 'win32' ? 'hubd.exe' : 'hubd');
const say = (...a) => console.log(...a);

if (!existsSync(workspace)) { console.error(`No workspace at ${workspace}. Name it with --folder <path>.`); process.exit(1); }

// ---- what is in the workspace -------------------------------------------------------------------
let starter = [];
try { starter = (JSON.parse(readFileSync(join(workspace, 'hub.json'), 'utf8')).starter || []).map((s) => s.replace(/\/$/, '')); } catch { /* none */ }
const NOT_COPIES = new Set(['notes', 'inbox', 'responses', 'docs', ...starter]);   // the hub's own and the starter material
const isLink = (p) => { try { return lstatSync(p).isSymbolicLink(); } catch { return false; } };
const copies = readdirSync(workspace, { withFileTypes: true })
  .filter((e) => e.isDirectory() && !e.name.startsWith('.') && !NOT_COPIES.has(e.name) && !isLink(join(workspace, e.name)))
  .map((e) => e.name).sort((a, b) => a.localeCompare(b));
const served = readdirSync(workspace, { withFileTypes: true }).filter((e) => isLink(join(workspace, e.name))).map((e) => e.name);

// Every file under `dir`, as a relative path with / → size. Hidden names and node_modules are not what the hub lists, but are kept here so
// that nothing in a copy goes unchecked.
function files(dir, rel = '', out = new Map()) {
  for (const e of readdirSync(join(dir, rel), { withFileTypes: true })) {
    const r = rel ? rel + '/' + e.name : e.name;
    if (e.isDirectory()) files(dir, r, out);
    else if (e.isFile()) out.set(r, statSync(join(dir, r)).size);
  }
  return out;
}
const hashOf = (p) => new Promise((ok, no) => { const h = createHash('sha256'); createReadStream(p).on('data', (d) => h.update(d)).on('end', () => ok(h.digest('hex'))).on('error', no); });

// How a copy stands against a folder claimed to be its original.
async function compare(name, original) {
  const mine = files(join(workspace, name)), theirs = files(original);
  const missing = [], differ = [];
  for (const [f, size] of mine) {
    if (!theirs.has(f)) missing.push(f);
    else if (theirs.get(f) !== size) differ.push(f);
    else if (deep && (await hashOf(join(workspace, name, f))) !== (await hashOf(join(original, f)))) differ.push(f);
  }
  return { files: mine.size, original: theirs.size, missing, differ, ok: !missing.length && !differ.length && mine.size > 0 };
}
const some = (list, n = 5) => list.slice(0, n).join(', ') + (list.length > n ? `, … (${list.length} in all)` : '');

// Folders with this name under the places to look: a few levels down, and not into what is never a project.
function findOriginals(name) {
  const found = [], skip = new Set(['node_modules', '.git', 'Library', 'AppData', '$RECYCLE.BIN']);
  // Not the workspace itself, nor this repository's own folders of material: a copy is never its own original.
  const own = [workspace, join(top, 'data'), join(top, 'data-test'), join(top, 'sample')].filter(existsSync).map((d) => realpathSync(d));
  const inside = (p) => own.some((o) => p === o || p.startsWith(o + sep));
  const walk = (dir, depth) => {
    let entries;
    try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (!e.isDirectory() || skip.has(e.name) || (e.name.startsWith('.') && e.name !== name)) continue;
      const p = join(dir, e.name);
      let real;
      try { real = realpathSync(p); } catch { continue; }
      if (inside(real)) continue;
      if (e.name === name) found.push(real);
      else if (depth < 5) walk(p, depth + 1);
    }
  };
  for (const root of searches) walk(root, 0);
  return [...new Set(found)];
}

// ---- doing it ---------------------------------------------------------------------------------
function replace(name, original) {
  const from = join(workspace, name), keep = workspace + '.replaced-copies', to = join(keep, name);
  if (existsSync(to)) return `${to} is there already: move it away first`;
  mkdirSync(keep, { recursive: true });
  try { renameSync(from, to); } catch (e) { return `could not move the copy aside (${e.code}): is something using it? On Windows a running hub may hold it`; }
  if (!existsSync(exe)) spawnSync('node', [join(here, 'start.mjs'), 'build'], { stdio: 'inherit' });
  const r = spawnSync(exe, [workspace, '--www', here, '--add-folder', original, '--name', name], { encoding: 'utf8' });
  if (r.status !== 0 || !isLink(from)) {
    // Served, but in another workspace than this one (the hub opens the one it had open last): take that back before the copy returns.
    if (r.status === 0) spawnSync(exe, [workspace, '--www', here, '--remove-folder', name], { encoding: 'utf8' });
    try { renameSync(to, from); } catch { return `NOT SERVED, and the copy could not be moved back: it is at ${to}`; }
    return 'not served: ' + ((r.stderr || r.stdout || '').trim() || 'the hub gave no reason') + ' (the copy is back where it was)';
  }
  return '';
}

// ---- the report -------------------------------------------------------------------------------
const pairs = [];
if (args.length >= 2) pairs.push([args[0], resolve(process.env.INIT_CWD || process.cwd(), args[1].startsWith('~') ? homedir() + args[1].slice(1) : args[1])]);
else if (args.length === 1) { console.error('A copy and its original: serve-copies <name> <original-folder>'); process.exit(1); }

say(`Workspace: ${workspace}`);
say(`Served where they are already: ${served.length ? served.join(', ') : 'none'}`);
say(copies.length ? `Folders copied in (${copies.length}): ${copies.join(', ')}` : 'No folders copied in.');
if (!pairs.length && !searches.length) {
  if (copies.length) say('\nName each copy\'s original: npm run serve-copies -- <name> <original-folder>\nor have them looked for: npm run serve-copies -- --search ~/dev [--search …]\n(either only checks, until --apply is added)');
  process.exit(0);
}

let todo = 0, done = 0, left = 0;
const plan = [];
if (pairs.length) {
  const [name, original] = pairs[0];
  if (!existsSync(join(workspace, name)) || isLink(join(workspace, name))) { console.error(`"${name}" is not a folder copied into the workspace.`); process.exit(1); }
  if (!existsSync(original)) { console.error(`There is no folder at ${original}.`); process.exit(1); }
  plan.push([name, [original]]);
} else for (const name of copies) plan.push([name, findOriginals(name)]);

for (const [name, candidates] of plan) {
  say(`\n${name}`);
  if (!candidates.length) { say('  no folder of that name found to check it against'); left++; continue; }
  const good = [];
  for (const c of candidates) {
    const r = await compare(name, c);
    const tail = r.ok ? '' : r.missing.length ? ` — not in it: ${some(r.missing)}` : r.differ.length ? ` — different: ${some(r.differ)}` : ' — the copy is empty';
    say(`  ${r.ok ? '✓' : '✗'} ${c}: ${r.files} files in the copy${r.ok ? ` all found${deep ? ' with the same contents' : ' with the same sizes'}` : ''}, ${r.original} in the original${tail}`);
    if (r.ok) good.push(c);
  }
  if (good.length !== 1) { say(good.length ? '  more than one original matches: name the right one with  <name> <original-folder>' : '  nothing matches: left as it is'); left++; continue; }
  todo++;
  if (!apply) { say('  would be replaced (add --apply)'); continue; }
  const why = replace(name, good[0]);
  if (why) { say('  ' + why); left++; } else { say(`  done: ${name} is now served from ${good[0]}; the copy is in ${workspace}.replaced-copies/${name}`); done++; }
}
say(`\n${apply ? `${done} replaced` : `${todo} could be replaced`}, ${left} left as they are.`);
if (!apply && todo) say('Nothing was changed. Run again with --apply to replace them.');
if (done) say(`The copies were moved, not deleted: ${workspace}.replaced-copies/ . Look at the result in the reader, then delete that folder.`);
