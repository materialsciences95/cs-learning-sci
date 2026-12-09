// The hub that keeps itself up to date (hub/autoupdate.mjs; REVIEW.md 265), run for real on a small stand-in for this
// repository: a remote, a checkout of it with the real autoupdate.mjs in it, and a stand-in start.mjs, Makefile and
// server (a few lines of Node that answer on a port), so it needs no mbedTLS, no npm and no network, and runs anywhere
// git, make and Node are. The updater's own process is started, the remote's branch moved, and what it does looked at:
// the server's answers, its process, the checkout, the log. About twenty seconds.
//
//   node test/autoupdate.mjs            (npm run test:autoupdate)
import { spawn, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { branchOk, cleanConfig, DEFAULTS, LABEL, plist } from '../autoupdate.mjs';

const hub = resolve(dirname(fileURLToPath(import.meta.url)), '..');
let failed = 0, passed = 0;
const ok = (cond, what, more = '') => { if (cond) passed++; else { failed++; console.log(`FAIL  ${what}${more ? `\n      ${more}` : ''}`); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- what needs no process

ok(DEFAULTS.branch === 'claude/new-system', 'the branch followed to begin with is claude/new-system');
ok(branchOk('main') && branchOk('claude/new-system') && !branchOk('--upload-pack=x') && !branchOk('a..b') && !branchOk('') && !branchOk('a b') && !branchOk('x.lock'), 'a branch\'s name: main and claude/new-system, never an option, a range or a space');
ok(cleanConfig({ branch: '-x', every: 1, start: 'no', port: 99999 }).branch === DEFAULTS.branch && cleanConfig({ every: 1 }).every === 30 && cleanConfig({ port: 99999 }).port === 4321 && cleanConfig({ start: 'no' }).start[0] === '--network', 'settings that make no sense fall back: the branch, 30 s at the least, the port, the start');
ok(cleanConfig({ branch: 'main', every: 600, start: [], port: 4400 }).branch === 'main' && cleanConfig({ start: [] }).start.length === 0 && cleanConfig({ port: 4400 }).port === 4400, 'settings that do are kept');
const p = plist({ node: '/opt/homebrew/bin/node', script: '/Users/a b/cs-learning/hub/autoupdate.mjs', dir: '/Users/a b/cs-learning/hub', path: '/opt/homebrew/bin:/usr/bin', logFile: '/Users/a b/.config/hub-update/launchd.log', vars: { HUB_QUOTA_MB: '<5&6>' } });
ok(p.includes(`<string>${LABEL}</string>`) && p.includes('<string>run</string>') && p.includes('<key>KeepAlive</key><true/>') && p.includes('<key>RunAtLoad</key><true/>') && p.includes('<key>HUB_UPDATE_LAUNCHD</key><string>1</string>') && p.includes('<key>PATH</key><string>/opt/homebrew/bin:/usr/bin</string>'), 'the launch agent: run at login, kept running, with the installing Terminal\'s PATH');
ok(p.includes('&lt;5&amp;6&gt;') && !p.includes('<5&6>'), 'the launch agent: values written escaped');

// ---- the stand-in repository

if (process.platform === 'win32') { console.log(`${passed} passed; the rest needs signals and is not run on Windows`); process.exit(failed ? 1 : 0); }
const work = mkdtempSync(join(tmpdir(), 'hub-autoupdate-'));
const origin = join(work, 'origin.git'), dev = join(work, 'dev'), mac = join(work, 'mac'), home = join(work, 'home');
const gitEnv = { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.invalid', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.invalid', GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null' };
const git = (cwd, ...args) => { const r = spawnSync('git', args, { cwd, encoding: 'utf8', env: gitEnv }); if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`); return r.stdout.trim(); };
const port = await new Promise((done) => { const s = createServer(); s.listen(0, '127.0.0.1', () => { const n = s.address().port; s.close(() => done(n)); }); });

const START = `import { spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const here = dirname(fileURLToPath(import.meta.url));
if (['build', 'setup'].includes(process.argv[2])) process.exit(0);
const c = spawn(process.execPath, [join(here, '..', 'server-cpp', 'hubd')], { stdio: 'inherit' });
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => c.kill(s));
c.on('exit', (code) => process.exit(code ?? 0));
`;
const server = (v, extra = '') => `import { createServer } from 'node:http';
${extra}
createServer((q, r) => r.end('${v} ' + process.pid)).listen(Number(process.env.PORT), '127.0.0.1');
`;
const MAKEFILE = 'hubd: src/hubd.mjs\n\tnode --check src/hubd.mjs\n\tcp src/hubd.mjs hubd\n';

mkdirSync(join(dev, 'hub'), { recursive: true }); mkdirSync(join(dev, 'server-cpp', 'src'), { recursive: true });
git(work, 'init', '-q', '--bare', '-b', 'claude/new-system', origin);
git(dev, 'init', '-q', '-b', 'claude/new-system');
cpSync(join(hub, 'autoupdate.mjs'), join(dev, 'hub', 'autoupdate.mjs'));
writeFileSync(join(dev, 'hub', 'start.mjs'), START);
writeFileSync(join(dev, 'hub', 'page.txt'), 'one\n');
writeFileSync(join(dev, 'hub', 'package-lock.json'), '{}\n');
writeFileSync(join(dev, 'server-cpp', 'Makefile'), MAKEFILE);
writeFileSync(join(dev, 'server-cpp', 'src', 'hubd.mjs'), server('v1'));
writeFileSync(join(dev, '.gitignore'), 'server-cpp/hubd\n');
git(dev, 'add', '-A'); git(dev, 'commit', '-q', '-m', 'v1'); git(dev, 'remote', 'add', 'origin', origin); git(dev, 'push', '-q', 'origin', 'claude/new-system');
git(work, 'clone', '-q', origin, mac);
const push = (msg, write, branch = 'claude/new-system') => { write(); git(dev, 'add', '-A'); git(dev, 'commit', '-q', '-m', msg); git(dev, 'push', '-q', 'origin', `HEAD:${branch}`); return git(dev, 'rev-parse', 'HEAD'); };
const serverFile = join(dev, 'server-cpp', 'src', 'hubd.mjs');

// ---- the updater's own process

const env = { ...gitEnv, HUB_UPDATE_HOME: home, HUB_UPDATE_TEST: '1' };
mkdirSync(home, { recursive: true });
writeFileSync(join(home, 'config.json'), JSON.stringify({ every: 1, start: [], port }));
const tool = (...args) => spawnSync(process.execPath, [join(mac, 'hub', 'autoupdate.mjs'), ...args], { encoding: 'utf8', env });
const logText = () => { try { return readFileSync(join(home, 'update.log'), 'utf8'); } catch { return ''; } };
const answer = async () => { try { return await (await fetch(`http://127.0.0.1:${port}/`, { signal: AbortSignal.timeout(1000) })).text(); } catch { return ''; } };
const until = async (fn, seconds = 30) => { for (const end = Date.now() + seconds * 1000; Date.now() < end; await sleep(150)) { const v = await fn(); if (v) return v; } return null; };
const logged = (re, from = 0) => until(() => re.test(logText().slice(from)));
const head = () => git(mac, 'rev-parse', 'HEAD');

let out = '';
const updater = spawn(process.execPath, [join(mac, 'hub', 'autoupdate.mjs'), 'run'], { env, stdio: ['ignore', 'pipe', 'pipe'] });
updater.stdout.on('data', (b) => { out += b; }); updater.stderr.on('data', (b) => { out += b; });
try {
  // 1. A fresh checkout: built, started, answering.
  const a1 = await until(async () => { const a = await answer(); return a.startsWith('v1 ') && a; });
  ok(a1, 'a fresh checkout is set up and the hub answers', out);
  ok(await logged(/up to date: claude\/new-system at/), 'the log says it is up to date');
  const pid1 = a1?.split(' ')[1];

  // 2. The page alone changes: pulled, the server left running.
  let at = logText().length;
  const c2 = push('page', () => writeFileSync(join(dev, 'hub', 'page.txt'), 'two\n'));
  ok(await logged(/updated to .*the server unchanged, so it was not restarted/, at), 'a change of the page alone is pulled without a restart', logText().slice(at));
  ok(head() === c2 && readFileSync(join(mac, 'hub', 'page.txt'), 'utf8') === 'two\n' && (await answer()) === `v1 ${pid1}`, 'the checkout is at the new commit and the same server process answers');

  // 3. The server changes: rebuilt and restarted.
  at = logText().length;
  const c3 = push('v2', () => writeFileSync(serverFile, server('v2')));
  ok(await logged(/updated to .*rebuilt and restarted/, at), 'a change of the server is built and the hub restarted', logText().slice(at));
  const a3 = await answer();
  ok(a3.startsWith('v2 ') && a3 !== `v2 ${pid1}` && head() === c3, 'the new server answers, in a new process');

  // 4. A commit that does not build: put back, the running server never stopped.
  at = logText().length;
  const c4 = push('broken build', () => writeFileSync(serverFile, 'this is not ( a program\n'));
  ok(await logged(/PUT BACK to .*does not build/, at), 'a commit that does not build is put back', logText().slice(at));
  ok(await until(() => head() === c3) && (await answer()) === a3, 'the checkout is the last good commit and the server was never stopped');
  ok(JSON.parse(readFileSync(join(home, 'state.json'), 'utf8')).bad === c4 && await logged(/which was put back .*waiting for a newer commit/, at), 'it is remembered and not tried again while the branch stays there');
  ok(git(mac, 'status', '--porcelain', '--untracked-files=no') === '', 'nothing is left changed in the checkout');

  // 5. A commit that builds, but whose server ends as it starts: put back, the old server started again.
  at = logText().length;
  const c5 = push('dies', () => writeFileSync(serverFile, server('v3', 'process.exit(3);')));
  ok(await logged(/PUT BACK to .*did not come up/, at), 'a server that does not come up is put back', logText().slice(at));
  const a5 = await until(async () => { const a = await answer(); return a.startsWith('v2 ') && a; });
  ok(a5 && a5 !== a3 && head() === c3, 'the last good server is built and answering again, in a new process');
  ok(JSON.parse(readFileSync(join(home, 'state.json'), 'utf8')).bad === c5, 'that commit is remembered too');

  // 6. Work in the checkout is never written over.
  at = logText().length;
  writeFileSync(join(mac, 'hub', 'page.txt'), 'mine\n');
  const c6 = push('v4', () => writeFileSync(serverFile, server('v4')));
  ok(await logged(/not updating: 1 changed file in this checkout \(hub\/page\.txt\)/, at), 'changed files in the checkout stop the updating, and are named', logText().slice(at));
  ok(head() === c3 && readFileSync(join(mac, 'hub', 'page.txt'), 'utf8') === 'mine\n', 'the change is left as it is');
  git(mac, 'checkout', '--', 'hub/page.txt');
  // npm's rewrite of the lockfile is the one thing put back.
  writeFileSync(join(mac, 'hub', 'package-lock.json'), '{ "npm": "rewrote this" }\n');
  ok(await logged(/updated to .*rebuilt and restarted/, at), 'with them gone it goes on (a lockfile npm rewrote is put back by itself), past the commits it put back', logText().slice(at));
  ok((await answer()).startsWith('v4 ') && head() === c6, 'the newest server answers');

  // 7. Another branch: one command.
  at = logText().length;
  git(dev, 'checkout', '-q', '-b', 'main');
  const c7 = push('v5 on main', () => writeFileSync(serverFile, server('v5')), 'main');
  const said = tool('branch', 'main');
  ok(said.status === 0 && /Following main from now on; the updater is looking now/.test(said.stdout), '"branch main" changes the branch followed and has the updater look at once', said.stdout + said.stderr);
  ok(await logged(/claude\/new-system\) to .*\n.*updated to .*rebuilt and restarted/, at), 'it moves to main', logText().slice(at));
  ok((await answer()).startsWith('v5 ') && head() === c7 && git(mac, 'symbolic-ref', '--short', 'HEAD') === 'main', 'main is checked out and its server answers');
  ok(tool('branch').stdout.trim() === 'main' && tool('branch', '--force').status === 1, '"branch" alone says which; a name git could take for an option is refused');

  // 8. The hub ending by itself is started again.
  at = logText().length;
  const a8 = await answer();
  process.kill(Number(a8.split(' ')[1]), 'SIGKILL');
  ok(await logged(/the hub stopped by itself/, at), 'the hub ending by itself is seen');
  const a8b = await until(async () => { const a = await answer(); return a.startsWith('v5 ') && a !== a8 && a; });
  ok(a8b, 'and it is started again');

  // 9. status; a second updater refuses; stopping the updater stops the hub.
  const st = tool('status');
  ok(/follows\s+main of origin/.test(st.stdout) && /updater\s+running/.test(st.stdout) && !/^put back/m.test(st.stdout), '"status" says what is followed and that it runs', st.stdout);
  ok(tool('run').status === 1, 'a second updater on the same folder does not start');
  const gone = new Promise((r) => updater.once('exit', r));
  updater.kill('SIGTERM');
  await gone;
  ok(!(await answer()), 'stopping the updater stops the hub with it');
} finally {
  if (updater.exitCode === null) updater.kill('SIGKILL');
  if (failed) console.log(`\n--- update.log\n${logText()}\n--- the updater's own output\n${out.slice(-2000)}`);
  rmSync(work, { recursive: true, force: true });
}
console.log(`${failed ? 'FAILED' : 'ok'}: ${passed} passed${failed ? `, ${failed} failed` : ''} (the hub that keeps itself up to date, on a stand-in repository)`);
process.exit(failed ? 1 : 0);
