// `npm run start:network` starts page capture (klyle-11/ig-rb-ext's `npm run capture`) beside the hub and stops it with
// the hub: start.mjs is run in a disposable copy of the repository's layout, with a stand-in server (a shell script as
// server-cpp/hubd) and a stand-in page capture (../ig-rb-ext/scripts/capture.mjs), so nothing is built, installed,
// served or captured. POSIX only: the stand-in server is a shell script (on Windows this says so and stops).
//
//   node test/capture.mjs        npm run test:capture
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

if (process.platform === 'win32') { console.log('skipped: the stand-in server is a shell script (POSIX only)'); process.exit(0); }

const hub = join(dirname(fileURLToPath(import.meta.url)), '..');
const work = mkdtempSync(join(tmpdir(), 'hub-capture-test-'));
const cs = join(work, 'cs-learning'), copy = join(cs, 'hub'), capture = join(work, 'ig-rb-ext');
let checks = 0;
const ok = (what) => { checks++; console.log('ok   ' + what); };

// The hub's folder as start.mjs needs it to start the server without building: its libraries there, as installed.
mkdirSync(join(copy, 'node_modules', '@fontsource'), { recursive: true });
for (const f of ['start.mjs', 'package.json']) copyFileSync(join(hub, f), join(copy, f));
if (existsSync(join(hub, 'package-lock.json'))) copyFileSync(join(hub, 'package-lock.json'), join(copy, 'package-lock.json'));
for (const lib of ['marked', 'pdfjs-dist', 'marginalia-engine', '@fontsource/atkinson-hyperlegible', '@fontsource/opendyslexic']) mkdirSync(join(copy, 'node_modules', lib));
const wanted = createHash('sha256').update(readFileSync(join(copy, 'package.json')))
  .update(existsSync(join(copy, 'package-lock.json')) ? readFileSync(join(copy, 'package-lock.json')) : '').digest('hex');
writeFileSync(join(copy, 'node_modules', '.hub-installed'), wanted + '\n');
mkdirSync(join(cs, 'server-cpp'));
// The stand-in server: says it started, runs for HUBD_SECONDS (else until stopped), and says when it is stopped.
writeFileSync(join(cs, 'server-cpp', 'hubd'), `#!/bin/sh
trap 'echo "hubd: stopped"; exit 0' INT TERM
echo "hubd: started $*"
i=0; while [ "$i" -lt "\${HUBD_SECONDS:-600}" ]; do sleep 0.1; i=$((i + 1)); done
echo "hubd: done"
`);
chmodSync(join(cs, 'server-cpp', 'hubd'), 0o755);
// The stand-in page capture: its pid in a file, "stopped" in another when a signal ends it; CAPTURE_EXIT ends it at once.
mkdirSync(join(capture, 'scripts'), { recursive: true });
writeFileSync(join(capture, 'scripts', 'capture.mjs'), `import { writeFileSync } from 'node:fs';
writeFileSync('pid', String(process.pid));
console.log('capture: started in ' + process.cwd());
if (process.env.CAPTURE_EXIT) process.exit(Number(process.env.CAPTURE_EXIT));
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { writeFileSync('stopped', sig); process.exit(0); });
setInterval(() => {}, 1000);
`);

const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(test, what, ms = 8000) {
  for (const end = Date.now() + ms; Date.now() < end; await wait(50)) if (test()) return;
  throw new Error('timed out: ' + what);
}
// start.mjs with these flags and settings; its output, its exit and a way to signal it.
function start(flags, env = {}) {
  for (const f of ['pid', 'stopped']) rmSync(join(capture, f), { force: true });
  const settings = { ...process.env, HOME: work, HUB_STATE: join(work, 'state'), ...env };
  delete settings.HUB_CAPTURE; delete settings.PORT; delete settings.HOST;
  if (env.HUB_CAPTURE) settings.HUB_CAPTURE = env.HUB_CAPTURE;
  const child = spawn(process.execPath, ['start.mjs', ...flags], { cwd: copy, env: settings });
  const run = { child, out: '' };
  child.stdout.on('data', (d) => { run.out += d; });
  child.stderr.on('data', (d) => { run.out += d; });
  run.exited = new Promise((r) => child.on('exit', (code) => { run.code = code; r(code); }));
  return run;
}
const capturePid = () => (existsSync(join(capture, 'pid')) ? Number(readFileSync(join(capture, 'pid'), 'utf8')) : 0);

try {
  // --network: the hub, then page capture from ../ig-rb-ext, in its own folder; Ctrl+C stops both.
  let run = start(['--network']);
  await until(() => run.out.includes('capture: started'), 'page capture started');
  assert.match(run.out, /hubd: started .* --host 0\.0\.0\.0/);
  assert.match(run.out, new RegExp('capture: started in ' + capture.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  ok('start:network starts page capture from ../ig-rb-ext, in that folder');
  const pid = capturePid();
  run.child.kill('SIGINT');
  await run.exited;
  await until(() => !alive(pid), 'page capture gone');
  assert.equal(readFileSync(join(capture, 'stopped'), 'utf8'), 'SIGINT');
  ok('Ctrl+C on the hub stops page capture with it');

  // The server ends by itself: page capture is stopped too.
  run = start(['--network'], { HUBD_SECONDS: '40' });
  await run.exited;
  assert.match(run.out, /hubd: done/);
  await until(() => existsSync(join(capture, 'stopped')), 'page capture stopped');
  assert.equal(readFileSync(join(capture, 'stopped'), 'utf8'), 'SIGTERM');
  ok('the hub ending stops page capture');

  // Page capture ending does not end the hub, and is said.
  run = start(['--network'], { HUBD_SECONDS: '40', CAPTURE_EXIT: '3' });
  await run.exited;
  assert.match(run.out, /Page capture stopped \(3\); the hub goes on\./);
  assert.match(run.out, /hubd: done/);
  assert.equal(run.code, 0);
  ok('page capture ending leaves the hub running, and says so');

  // Not started: without --network, with --no-capture or --scratch, with HUB_CAPTURE=0 (the server stops before 2 s).
  for (const [flags, env, what] of [[[], {}, 'plain start'], [['--network', '--no-capture'], {}, '--no-capture'],
    [['--network', '--scratch'], {}, '--scratch'], [['--network'], { HUB_CAPTURE: '0' }, 'HUB_CAPTURE=0']]) {
    run = start(flags, { HUBD_SECONDS: '25', ...env });
    await run.exited;
    await wait(2300);
    assert.match(run.out, /hubd: done/, what);
    assert.doesNotMatch(run.out, /capture: started|Page capture/, what);
    assert.equal(capturePid(), 0, what);
    ok('not started: ' + what);
  }

  // Elsewhere: HUB_CAPTURE names it; missing, or too old for npm run capture, is said and the hub goes on.
  run = start(['--network'], { HUBD_SECONDS: '10', HUB_CAPTURE: join(work, 'nowhere') });
  await run.exited;
  assert.match(run.out, /Page capture: not found at .*nowhere \(HUB_CAPTURE=<folder> names it elsewhere\); not started\./);
  mkdirSync(join(work, 'old', 'mobile'), { recursive: true });
  writeFileSync(join(work, 'old', 'mobile', 'server.py'), '');
  run = start(['--network'], { HUBD_SECONDS: '10', HUB_CAPTURE: join(work, 'old') });
  await run.exited;
  assert.match(run.out, /has no npm run capture yet \(git pull there\); not started\./);
  ok('not found, or too old: said, and the hub runs');
  console.log(`\n${checks} checks passed`);
} finally {
  const pid = capturePid();
  if (pid && alive(pid)) process.kill(pid);
  rmSync(work, { recursive: true, force: true });
}
