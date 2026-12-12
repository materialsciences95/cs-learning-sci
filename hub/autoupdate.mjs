// The hub that keeps itself up to date (6 December 2026, asked; REVIEW.md 265): runs the hub as `npm run start:network`
// does and, every few minutes, looks at one branch of this repository's remote. A new commit there is pulled and built;
// the server is restarted only when the server itself changed (a change of the page alone is served from the files at
// once). A commit that does not build, or whose server does not come up, is put back: the last good commit is checked
// out, built and started again, and that commit is not tried again until the branch moves on.
//
//   node autoupdate.mjs run                   the hub and its updater, in front (what the Mac's launch agent runs)
//   node autoupdate.mjs install [--branch b]  macOS: a launch agent that runs it at login and keeps it running
//   node autoupdate.mjs uninstall             macOS: stop it and take the agent away (settings and logs stay)
//   node autoupdate.mjs branch [name]         which branch is followed; with a name, follow that one from now on
//   node autoupdate.mjs now                   look now, and try again a commit that was put back
//   node autoupdate.mjs status                the settings, where it stands, the last lines of its log
//
// Its folder, ~/.config/hub-update (HUB_UPDATE_HOME names another): config.json (below), state.json, update.log (what
// it did, a line each), server.log (what the hub printed), build.log (the last build). Never the hub's own state
// folder (~/.config/hub: the certificates), which this does not touch.
//
//   config.json   { "branch": "claude/new-system", "remote": "origin", "every": 300, "start": ["--network"], "port": 4321 }
//
// What it will not do: write over work in this checkout (changes to tracked files, or commits the remote has not, stop
// the updating until they are gone, and the log says so), force anything, or follow a commit it put back. The one file
// it does put back by itself is hub/package-lock.json, which npm rewrites and nobody edits by hand.
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, closeSync, existsSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { connect } from 'node:net';
import { homedir, userInfo } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const self = fileURLToPath(import.meta.url), here = dirname(self), top = resolve(here, '..');
const env = process.env, win = process.platform === 'win32';
const home = env.HUB_UPDATE_HOME ? resolve(env.HUB_UPDATE_HOME) : join(homedir(), '.config', 'hub-update');
const files = { config: join(home, 'config.json'), state: join(home, 'state.json'), log: join(home, 'update.log'), server: join(home, 'server.log'), build: join(home, 'build.log') };
const exe = join(top, 'server-cpp', win ? 'hubd.exe' : 'hubd');
export const LABEL = 'com.cs-learning.hub';
export const DEFAULTS = { branch: 'claude/new-system', remote: 'origin', every: 300, start: ['--network'], port: 4321 };

// ---- the settings and what is remembered

const readJson = (file, or) => { try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return or; } };
const writeJson = (file, v) => { mkdirSync(home, { recursive: true }); writeFileSync(file + '.new', JSON.stringify(v, null, 2) + '\n'); renameSync(file + '.new', file); };
// A branch's name as git allows one, and nothing git could take for an option.
export const branchOk = (b) => typeof b === 'string' && /^[A-Za-z0-9][A-Za-z0-9._/-]{0,200}$/.test(b) && !b.includes('..') && !b.endsWith('/') && !b.endsWith('.lock');
export function cleanConfig(c) {
  const o = { ...DEFAULTS };
  if (c && branchOk(c.branch)) o.branch = c.branch;
  if (c && typeof c.remote === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,60}$/.test(c.remote)) o.remote = c.remote;
  if (c && Number.isFinite(c.every)) o.every = Math.min(86400, Math.max(env.HUB_UPDATE_TEST ? 1 : 30, Math.round(c.every)));
  if (c && Array.isArray(c.start) && c.start.every((a) => typeof a === 'string')) o.start = c.start.slice(0, 40);
  if (c && Number.isInteger(c.port) && c.port > 0 && c.port < 65536) o.port = c.port;
  return o;
}
const config = () => cleanConfig(readJson(files.config, null));
const state = () => readJson(files.state, {}) || {};
const remember = (more) => writeJson(files.state, { ...state(), ...more });

const stamp = () => { const d = new Date(), p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`; };
function turnOver(file, most) { try { if (statSync(file).size > most) renameSync(file, file + '.1'); } catch { /* not there yet */ } }
function log(line) {
  const text = `${stamp()}  ${line}`;
  console.log(text);
  try { mkdirSync(home, { recursive: true }); turnOver(files.log, 1 << 20); appendFileSync(files.log, text + '\n'); } catch { /* a full disk must not stop the hub */ }
}
// The same thing every five minutes is said once, until it changes.
let lastSaid = '';
const sayOnce = (line) => { if (line !== lastSaid) { lastSaid = line; log(line); } };

// ---- git and the build

const short = (sha) => String(sha || '').slice(0, 7);
function git(args, { timeout = 60_000 } = {}) {
  const r = spawnSync('git', args, { cwd: top, encoding: 'utf8', timeout, env: { ...env, GIT_TERMINAL_PROMPT: '0', GIT_ASKPASS: env.GIT_ASKPASS || 'true' } });
  return { ok: r.status === 0, raw: r.stdout || '', out: (r.stdout || '').trim(), err: (r.stderr || String(r.error || '')).trim() };
}
const hashOf = (file) => { try { return createHash('sha256').update(readFileSync(file)).digest('hex'); } catch { return ''; } };
const tail = (file, n) => { try { return readFileSync(file, 'utf8').trimEnd().split('\n').slice(-n); } catch { return []; } };

// The page's libraries and the server, as start.mjs makes them; then make once more for a true answer, since start.mjs
// goes on with the server it has when a build fails. `setup` (the first time only) also builds mbedTLS 3 into
// server-cpp/build/mbedtls where the computer has none.
function build(what = 'build') {
  mkdirSync(home, { recursive: true });
  const out = openSync(files.build, 'w');
  try {
    const opts = { cwd: here, stdio: ['ignore', out, out], timeout: 30 * 60_000 };
    const first = spawnSync(process.execPath, [join(here, 'start.mjs'), what], opts).status;
    if (first !== 0) return false;
    return spawnSync('make', ['-s', '-C', join(top, 'server-cpp'), 'hubd'], { ...opts, shell: win }).status === 0 && existsSync(exe);
  } finally { closeSync(out); }
}

// ---- the hub's process

let child = null, stopping = false, wantUp = true, crashes = 0, upSince = 0;
const listening = (port) => new Promise((done) => {
  const s = connect({ host: '127.0.0.1', port });
  const end = (v) => { s.destroy(); done(v); };
  s.setTimeout(1500, () => end(false)); s.on('connect', () => end(true)); s.on('error', () => end(false));
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function startHub() {
  const cfg = config();
  turnOver(files.server, 5 << 20);
  const out = openSync(files.server, 'a');
  const c = spawn(process.execPath, [join(here, 'start.mjs'), ...cfg.start], { cwd: here, stdio: ['ignore', out, out], env: { ...env, PORT: String(cfg.port) } });
  closeSync(out);
  child = c; upSince = Date.now();
  c.on('exit', (code, sig) => {
    if (child === c) child = null;
    if (stopping || !wantUp || busy) return;   // while a look is on, the look itself sees to it
    crashes = Date.now() - upSince > 60_000 ? 1 : crashes + 1;
    const wait = Math.min(300, 5 * 2 ** (crashes - 1));
    log(`the hub stopped by itself (${sig || `exit ${code}`}); starting it again in ${wait} s. Its last lines are in ${files.server}`);
    setTimeout(() => { if (wantUp && !child && !busy) bringUp('after it stopped'); }, wait * 1000);
  });
  return c;
}
async function stopHub() {
  const c = child;
  if (!c) return;
  stopping = true;
  const gone = new Promise((r) => c.once('exit', r));
  c.kill('SIGTERM');
  if (await Promise.race([gone.then(() => true), sleep(15_000).then(() => false)]) === false) { c.kill('SIGKILL'); await gone; }
  child = null; stopping = false;
  // The port is let go a moment after the process: wait for it, so the next start is not refused.
  for (let i = 0; i < 40 && await listening(config().port); i++) await sleep(250);
}
// Started, and answering on its port within the time allowed while still running; and still there a moment later.
async function healthy(c, seconds = 120) {
  const port = config().port;
  for (const until = Date.now() + seconds * 1000; Date.now() < until; await sleep(500)) {
    if (c.exitCode !== null || c.signalCode !== null) return false;
    if (await listening(port)) { await sleep(env.HUB_UPDATE_TEST ? 300 : 3000); return c.exitCode === null && c.signalCode === null && await listening(port); }
  }
  return false;
}
// Start the hub when nothing of ours runs. A hub somebody started by hand has the port: say so and wait for it to go.
async function bringUp(why) {
  if (child) return true;
  const port = config().port;
  if (await listening(port)) { sayOnce(`something is already answering on port ${port} (a hub started by hand?). Stop it, and the hub is started from here within a minute.`); return false; }
  const c = startHub();
  if (await healthy(c)) { log(`the hub is up on port ${port} at ${short(git(['rev-parse', 'HEAD']).out)} (${why})`); return true; }
  log(`the hub did not come up (${why}). Its last lines:\n    ${tail(files.server, 8).join('\n    ')}`);
  return false;
}

// ---- one look at the branch

let busy = false;
async function look() {
  if (busy) return;
  busy = true;
  try { await update(); } catch (e) { log(`the look at the branch failed: ${e?.stack || e}`); } finally { busy = false; remember({ looked: new Date().toISOString() }); }
  if (wantUp && !child) await bringUp('it was not running');
}

async function update() {
  const cfg = config(), ref = `refs/remotes/${cfg.remote}/${cfg.branch}`;
  const fetched = git(['fetch', '-q', cfg.remote, `+refs/heads/${cfg.branch}:${ref}`], { timeout: 180_000 });
  if (!fetched.ok) return sayOnce(`could not fetch ${cfg.branch} from ${cfg.remote}: ${fetched.err.split('\n').slice(-2).join(' ') || 'no answer'} (the hub goes on as it is)`);
  const theirs = git(['rev-parse', ref]).out, head = git(['rev-parse', 'HEAD']).out;
  const cur = git(['symbolic-ref', '-q', '--short', 'HEAD']).out;   // empty: no branch checked out
  const st = state();
  if (!theirs || !head) return sayOnce('this folder is not a git checkout the updater can read');
  if (theirs === head && cur === cfg.branch) return sayOnce(`up to date: ${cfg.branch} at ${short(head)}`);
  if (st.bad === theirs) return sayOnce(`${cfg.branch} is still at ${short(theirs)}, which was put back (${st.badWhy}); waiting for a newer commit. "npm run autoupdate:now" tries it again.`);
  if (cur === cfg.branch && git(['merge-base', '--is-ancestor', theirs, 'HEAD']).ok) return sayOnce(`this checkout has commits ${cfg.remote}/${cfg.branch} has not: nothing to pull`);

  // Nothing of the user's is written over. npm's own rewrite of the lockfile is the one thing put back.
  let dirty = git(['status', '--porcelain', '--untracked-files=no']).raw.split('\n').filter(Boolean);
  if (dirty.length && dirty.every((l) => l.slice(3) === 'hub/package-lock.json')) { git(['checkout', '--', 'hub/package-lock.json']); dirty = []; }
  if (dirty.length) return sayOnce(`not updating: ${dirty.length} changed file${dirty.length > 1 ? 's' : ''} in this checkout (${dirty.slice(0, 4).map((l) => l.slice(3)).join(', ')}${dirty.length > 4 ? ', …' : ''}). Commit or discard them and the updating goes on.`);

  log(`${cfg.branch} moved: ${short(head)}${cur === cfg.branch ? '' : ` (on ${cur || 'no branch'})`} to ${short(theirs)}`);
  if (cur !== cfg.branch) {
    const has = git(['rev-parse', '-q', '--verify', `refs/heads/${cfg.branch}`]).ok;
    const out = has ? git(['checkout', '-q', cfg.branch]) : git(['checkout', '-q', '--no-track', '-b', cfg.branch, ref]);
    if (!out.ok) return log(`could not switch to ${cfg.branch}: ${out.err}`);
  }
  const back = () => (cur === cfg.branch ? git(['reset', '-q', '--hard', head]) : git(['checkout', '-q', cur || head]));
  const merged = git(['merge', '-q', '--ff-only', ref]);
  if (!merged.ok) {
    if (cur !== cfg.branch) back();
    return sayOnce(`not updating: the local ${cfg.branch} has commits of its own and cannot simply move to ${short(theirs)}`);
  }
  const changed = git(['diff', '--name-only', head, theirs]).out.split('\n').filter(Boolean);
  const before = hashOf(exe);
  // Put back: the checkout, then the server built from it again (a build that failed half-way may have left pieces).
  const putBack = async (why, restart) => {
    log(`PUT BACK to ${short(head)}: ${why}`);
    const undone = back();
    if (!undone.ok) log(`could not check ${short(head)} out again: ${undone.err}`);
    if (restart) await stopHub();
    if (!build()) log(`the build of ${short(head)} failed too; see ${files.build}`);
    remember({ bad: theirs, badWhy: why.split('\n')[0].replace(/:$/, ''), badAt: new Date().toISOString() });
    if (restart || !child) { const up = await bringUp(`back at ${short(head)}`); if (!up) log('THE HUB IS DOWN: neither the new commit nor the last good one starts. It is tried again at every look.'); }
  };

  // Windows will not replace a program that is running: there the hub is stopped for the build.
  if (win) await stopHub();
  if (!build()) return putBack(`${short(theirs)} does not build:\n    ${tail(files.build, 12).join('\n    ')}`, win);
  const selfChanged = changed.includes('hub/autoupdate.mjs');
  if (selfChanged && spawnSync(process.execPath, ['--check', self]).status !== 0) return putBack(`the updater in ${short(theirs)} is not a program Node can read`, win);
  const serverChanged = hashOf(exe) !== before || changed.some((f) => ['hub/start.mjs', 'hub/package.json', 'hub/package-lock.json'].includes(f));
  if (!serverChanged && !selfChanged && child) {
    remember({ good: theirs, bad: null, badWhy: null, updated: new Date().toISOString() });
    return log(`updated to ${short(theirs)}: ${changed.length} file${changed.length === 1 ? '' : 's'}, the server unchanged, so it was not restarted (the reader offers "a newer version is ready")`);
  }
  await stopHub();
  if (selfChanged && env.HUB_UPDATE_LAUNCHD === '1') {
    // The updater itself changed: end here and let launchd start the new one, which starts the hub and, if it does not
    // come up, puts this commit back (`pending`, below).
    remember({ pending: { from: head, fromBranch: cur, to: theirs, branch: cfg.branch } });
    log(`updated to ${short(theirs)}: the updater itself changed; ending so that launchd starts the new one`);
    process.exit(0);
  }
  const c = startHub();
  if (!(await healthy(c))) {
    const last = tail(files.server, 8).join('\n    ');
    await stopHub();
    return putBack(`the server of ${short(theirs)} did not come up:\n    ${last}`, true);
  }
  remember({ good: theirs, bad: null, badWhy: null, updated: new Date().toISOString() });
  log(`updated to ${short(theirs)}: the server was rebuilt and restarted, and answers on port ${cfg.port}${selfChanged ? ' (the updater itself changed too: that takes effect when it is next started)' : ''}`);
}

// ---- run: the hub, and a look every few minutes

async function run() {
  mkdirSync(home, { recursive: true });
  const st = state();
  if (st.pid && st.pid !== process.pid && alive(st.pid)) { console.error(`The updater is already running (process ${st.pid}). "npm run autoupdate:status" says how it stands.`); process.exit(1); }
  remember({ pid: process.pid, started: new Date().toISOString() });
  log(`started: following ${config().branch} of ${config().remote}, a look every ${config().every} s, in ${top}`);
  let timer = null, ending = false;
  const end = async (sig) => {
    if (ending) return; ending = true; wantUp = false; clearTimeout(timer);
    log(`stopping (${sig}): the hub is stopped with it`);
    await stopHub(); remember({ pid: null }); process.exit(0);
  };
  for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => end(sig));
  const again = () => { clearTimeout(timer); timer = setTimeout(async () => { await look(); if (!ending) again(); }, config().every * 1000); };
  if (!win) process.on('SIGUSR1', async () => { lastSaid = ''; log('asked to look now'); await look(); if (!ending) again(); });

  busy = true;
  try {
    if (!existsSync(exe)) { log('no server built yet: setting up (the page\'s libraries, mbedTLS where there is none, the server)'); if (!build('setup')) log(`the setup failed; see ${files.build}`); }
    const pending = state().pending;
    const up = await bringUp(pending ? `updated to ${short(pending.to)}` : 'at the start');
    if (pending) {
      remember({ pending: null });
      if (up) remember({ good: pending.to, bad: null, badWhy: null, updated: new Date().toISOString() });
      else if (!(await listening(config().port))) {
        log(`PUT BACK to ${short(pending.from)}: the server of ${short(pending.to)} did not come up after the updater changed`);
        await stopHub();
        const undone = pending.fromBranch === pending.branch ? git(['reset', '-q', '--hard', pending.from]) : git(['checkout', '-q', pending.fromBranch || pending.from]);
        if (!undone.ok) log(`could not check ${short(pending.from)} out again: ${undone.err}`);
        build();
        remember({ bad: pending.to, badWhy: 'its server did not come up', badAt: new Date().toISOString() });
        // The updater's own file is the old one again: end, and whatever started this starts that one.
        if (env.HUB_UPDATE_LAUNCHD === '1') { remember({ pid: null }); process.exit(0); }
        await bringUp(`back at ${short(pending.from)}`);
      }
    }
  } finally { busy = false; }
  await look();
  again();
}
function alive(pid) { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } }

// ---- the Mac's launch agent

const xml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
// launchd starts a program with almost nothing in its PATH: the agent carries the PATH of the Terminal that installed
// it, where node, npm, git, make and Homebrew's mbedTLS were found.
export function plist({ node, script, dir, path, logFile, vars = {} }) {
  const all = { PATH: path, HUB_UPDATE_LAUNCHD: '1', ...vars };
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${LABEL}</string>
  <key>ProgramArguments</key>
  <array><string>${xml(node)}</string><string>${xml(script)}</string><string>run</string></array>
  <key>WorkingDirectory</key><string>${xml(dir)}</string>
  <key>EnvironmentVariables</key>
  <dict>
${Object.entries(all).map(([k, v]) => `    <key>${xml(k)}</key><string>${xml(v)}</string>`).join('\n')}
  </dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>15</integer>
  <key>ProcessType</key><string>Interactive</string>
  <key>StandardOutPath</key><string>${xml(logFile)}</string>
  <key>StandardErrorPath</key><string>${xml(logFile)}</string>
</dict>
</plist>
`;
}
const agentFile = () => join(homedir(), 'Library', 'LaunchAgents', `${LABEL}.plist`);
const domain = () => `gui/${userInfo().uid}`;
const macOnly = () => { if (process.platform !== 'darwin') { console.error('The launch agent is for macOS. On any computer "npm run autoupdate" runs the hub and its updater in front; keep that running however this system keeps a program running.'); process.exit(1); } };

async function install(args) {
  macOnly();
  const at = args.indexOf('--branch'), cfg = { ...config() };
  if (at >= 0) { if (!branchOk(args[at + 1])) { console.error('--branch needs a branch\'s name.'); process.exit(1); } cfg.branch = args[at + 1]; }
  writeJson(files.config, cfg);
  console.log(`Following ${cfg.branch} of ${cfg.remote} (${files.config}).\n\nSetting up: the page's libraries, mbedTLS where there is none, the server…`);
  if (spawnSync(process.execPath, [join(here, 'start.mjs'), 'setup'], { cwd: here, stdio: 'inherit' }).status !== 0) { console.error('\nThe setup failed (above); nothing was installed.'); process.exit(1); }
  const can = git(['ls-remote', '--exit-code', cfg.remote, `refs/heads/${cfg.branch}`], { timeout: 60_000 });
  if (!can.ok) console.log(`\nMind: git could not read ${cfg.branch} from ${cfg.remote} without asking for a password (${can.err.split('\n').pop() || 'no such branch'}). The agent cannot answer a prompt: until "git fetch" works here by itself, the hub runs but does not update.`);
  if (/\/(Documents|Desktop|Downloads)(\/|$)/.test(top)) console.log(`\nMind: this checkout is under ${top.match(/\/(Documents|Desktop|Downloads)/)[1]}, which macOS keeps from programs started in the background. If the log says "Operation not permitted", give ${process.execPath} Full Disk Access (System Settings, Privacy & Security), or move the checkout.`);
  const file = agentFile();
  mkdirSync(dirname(file), { recursive: true });
  const vars = Object.fromEntries(Object.entries(env).filter(([k]) => /^HUB_(?!UPDATE_LAUNCHD)/.test(k)));
  writeFileSync(file, plist({ node: process.execPath, script: self, dir: here, path: env.PATH || '/usr/bin:/bin', logFile: join(home, 'launchd.log'), vars }));
  spawnSync('launchctl', ['bootout', `${domain()}/${LABEL}`], { stdio: 'ignore' });
  if (await listening(cfg.port)) console.log(`\nA hub is answering on port ${cfg.port} now. Stop it (Ctrl+C where it runs): the agent starts its own within a minute of the port being free.`);
  const r = spawnSync('launchctl', ['bootstrap', domain(), file], { encoding: 'utf8' });
  if (r.status !== 0) { console.error(`\nlaunchctl would not load ${file}: ${(r.stderr || '').trim()}`); process.exit(1); }
  console.log(`\nInstalled: ${file}\nThe hub now starts when you log in, is started again if it stops, and follows ${cfg.branch}.\n  npm run autoupdate:status          how it stands\n  npm run autoupdate:branch -- main  follow main instead\n  npm run autoupdate:uninstall       take it away\nIts log: ${files.log}`);
}
function uninstall() {
  macOnly();
  const r = spawnSync('launchctl', ['bootout', `${domain()}/${LABEL}`], { encoding: 'utf8' });
  const file = agentFile(), was = existsSync(file);
  rmSync(file, { force: true });
  console.log(was || r.status === 0 ? `Taken away: the agent is stopped (and the hub with it) and ${file} removed.\nThe settings and logs stay in ${home}; "npm run start:network" starts the hub by hand as before.` : 'Nothing was installed.');
}

function nudge() { const pid = state().pid; if (pid && alive(pid) && !win) { process.kill(pid, 'SIGUSR1'); return true; } return false; }
function status() {
  const cfg = config(), st = state();
  const running = st.pid && alive(st.pid);
  console.log(`follows     ${cfg.branch} of ${cfg.remote}, a look every ${cfg.every} s; the hub started with: ${cfg.start.join(' ') || '(nothing)'}, port ${cfg.port}`);
  console.log(`checkout    ${top}: ${git(['symbolic-ref', '-q', '--short', 'HEAD']).out || 'no branch'} at ${short(git(['rev-parse', 'HEAD']).out)}`);
  console.log(`updater     ${running ? `running (process ${st.pid}, since ${st.started})` : 'not running'}${st.looked ? `; last look ${st.looked}` : ''}`);
  if (st.updated) console.log(`last update ${st.updated}, to ${short(st.good)}`);
  if (st.bad) console.log(`put back    ${short(st.bad)} on ${st.badAt}: ${st.badWhy}`);
  if (process.platform === 'darwin') console.log(`agent       ${existsSync(agentFile()) ? agentFile() : 'not installed (npm run autoupdate:install)'}`);
  console.log(`\n${files.log}, its last lines:\n${tail(files.log, 15).map((l) => '  ' + l).join('\n') || '  (nothing yet)'}`);
}

const [what, ...args] = process.argv.slice(2);
if (process.argv[1] && resolve(process.argv[1]) === self) {
  if (what === 'run') await run();
  else if (what === 'install') await install(args);
  else if (what === 'uninstall') uninstall();
  else if (what === 'status') status();
  else if (what === 'now') { remember({ bad: null, badWhy: null }); console.log(nudge() ? 'Asked: it looks now (npm run autoupdate:status shows what it did).' : 'The updater is not running; it looks when it is next started.'); }
  else if (what === 'branch') {
    if (!args[0]) console.log(config().branch);
    else if (!branchOk(args[0])) { console.error(`Not a branch's name: ${args[0]}`); process.exit(1); }
    else { writeJson(files.config, { ...config(), branch: args[0] }); console.log(`Following ${args[0]} from now on${nudge() ? '; the updater is looking now.' : ' (the updater is not running: it does when it is next started).'}`); }
  } else { console.error('node autoupdate.mjs run | install [--branch <name>] | uninstall | branch [<name>] | now | status'); process.exit(what ? 1 : 0); }
}
