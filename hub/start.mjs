// Starts the hub: the server (../server-cpp/hubd) on the live workspace, ../data.
// Written in Node so the same commands work on macOS, Linux and Windows.
//
//   node start.mjs [folder] [--network] [--insecure] [--https-local] [--pair-local] [--scratch] [--no-capture] [hubd options]
//   node start.mjs cert | new-authority | build | setup | test | test-own
//   node start.mjs add-folder <path> [--name <name>] | remove-folder <name> | folders
//     a folder of this computer shown in the workspace where it is, not copied in (read-only; see server-cpp/API.md)
//
// The first run makes data/ as a copy of sample/, fetches the page's libraries
// and builds the server. Settings, all optional (environment variables):
//   HOST=0.0.0.0     listen on the network (what --network sets)      PORT=4400
//   HUB_STATE=<dir>  certificates and paired devices                  HUB_QUOTA_MB=<n>
//   HUB_HOSTS=a,b    further names the server may be reached by       HUB_PAIR_LOCAL=1  HUB_TLS=1  HUB_INSECURE_HTTP=1
//   HUB_CAPTURE=<dir>  where page capture (klyle-11/ig-rb-ext) is, if not beside cs-learning; 0: never start it
import { spawnSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url)), top = resolve(here, '..');
const server = join(top, 'server-cpp'), exe = join(server, process.platform === 'win32' ? 'hubd.exe' : 'hubd');
const env = process.env, args = process.argv.slice(2);
const run = (cmd, argv, opts = {}) => spawnSync(cmd, argv, { stdio: 'inherit', ...opts }).status ?? 1;
// npm itself: the one running this script when it was started with `npm start` (npm_execpath), run by this same Node,
// else the `npm` on the PATH. Not `npm.cmd` started directly: since 2024 Node will not start a .cmd without a shell, so
// on Windows that would always fail.
const npm = (argv, opts = {}) => (/npm-cli\.c?js$/.test(env.npm_execpath || '')
  ? run(process.execPath, [env.npm_execpath, ...argv], opts)
  : run('npm', argv, { ...opts, shell: process.platform === 'win32' }));

// Windows: the compiler, make and bash come from MSYS2, which does not put
// itself on the PATH. `--win` (what the ":win" scripts pass, and what happens
// anyway when this runs on Windows) adds its folders for this run only.
// MSYS2 somewhere other than C:\msys64: set MSYS2_ROOT.
const win = process.platform === 'win32' || args.includes('--win');
if (args.includes('--win')) args.splice(args.indexOf('--win'), 1);
if (win) {
  const root = env.MSYS2_ROOT || 'C:\\msys64';
  if (process.platform !== 'win32') { console.error('The ":win" scripts are for Windows. On macOS, Linux and Raspberry Pi OS use the same script without ":win".'); process.exit(1); }
  if (!existsSync(root)) { console.error(`MSYS2 was not found at ${root}. See WINDOWS.md, or set MSYS2_ROOT.`); process.exit(1); }
  env.PATH = [join(root, 'ucrt64', 'bin'), join(root, 'usr', 'bin'), env.PATH].join(';');
}

// The page's libraries (markdown, code colouring, the HTML sanitiser, PDF.js, two reading typefaces) come from npm; the document engine from
// its own repository, at a release tag (package.json: github:klyle-11/annotation-engine#semver:^…), which npm fetches with git: this
// machine's git must be able to read that private repository (docs: the engine's INTEGRATION.md, "Access"). npm runs again whenever
// package.json or the lockfile is not what it last installed here (a pull that moved the engine to another version), not only when a
// library is missing; what it installed is remembered in node_modules/.hub-installed.
// The server is built from them as well (the engine's C++ text anchors), so this comes before every build.
function install() {
  const installed = join(here, 'node_modules', '.hub-installed');
  const wanted = () => createHash('sha256').update(readFileSync(join(here, 'package.json'))).update(existsSync(join(here, 'package-lock.json')) ? readFileSync(join(here, 'package-lock.json')) : '').digest('hex');
  const libsThere = ['marked', 'pdfjs-dist', 'marginalia-engine', '@fontsource/atkinson-hyperlegible', '@fontsource/opendyslexic'].every((lib) => existsSync(join(here, 'node_modules', lib)));
  if (!libsThere || !existsSync(installed) || readFileSync(installed, 'utf8').trim() !== wanted()) {
    if (npm(['install'], { cwd: here }) === 0) writeFileSync(installed, wanted() + '\n');
    else if (!existsSync(join(here, 'node_modules', 'marginalia-engine'))) {
      console.error('\nThe page\'s libraries could not be installed. The document engine comes from the private repository klyle-11/annotation-engine:\n  this machine\'s git must be able to read it (try: git ls-remote https://github.com/klyle-11/annotation-engine).\n');
      process.exit(1);
    }
  }
}

function build() {
  install();
  const made = run('make', ['-s', '-C', server, 'hubd']);
  if (made !== 0 && !existsSync(exe)) {
    console.error('\nThe server could not be built. It needs a C++ compiler, make and mbedTLS 3.\n  macOS:            brew install mbedtls\n  Windows:          see WINDOWS.md\n  Raspberry Pi OS:  see WINDOWS.md, "Raspberry Pi and other Linux"\n');
    process.exit(1);
  }
}

const what = args[0];
const SERVE = { 'add-folder': '--add-folder', 'remove-folder': '--remove-folder', folders: '--folders' }, serve = SERVE[what];
if (serve) args.shift();
if (what === 'build') { build(); process.exit(0); }
// Everything a fresh checkout needs before the checks can run, in one go (28 November 2026: each thread in a new
// container worked this out again): the page's libraries, mbedTLS 3 built into server-cpp/build/mbedtls where the system
// has none (`make mbedtls`: Linux and macOS; it fetches mbedTLS's source from GitHub, so it is only done here, when
// asked, never by `build`), then the server. Safe to run again: each step is skipped when it is done.
if (what === 'setup') {
  install();
  if (run('make', ['-s', '-C', server, 'hubd']) !== 0) {
    if (win || existsSync(join(server, 'build', 'mbedtls'))) { console.error('\nThe server could not be built (see above). Windows: WINDOWS.md.'); process.exit(1); }
    console.log('\nNo mbedTLS 3 here: building 3.6.2 from its source into server-cpp/build/mbedtls (once).');
    if (run('make', ['-s', '-C', server, 'mbedtls']) !== 0 || run('make', ['-s', '-C', server, 'hubd']) !== 0) { console.error('\nThe server could not be built. It needs a C++ compiler, make, cmake, git and the network (for mbedTLS).'); process.exit(1); }
  }
  console.log('\nReady: the page\'s libraries are installed and server-cpp/hubd is built. `npm run test:changed` runs what your change reaches.');
  process.exit(0);
}
if (what === 'test') { build(); process.exit(run('bash', ['test/contract.sh'], { cwd: server })); }
// The same tests on a copy of the server built apart (server-cpp/build/hubd-own), so the hub can stay running meanwhile.
if (what === 'test-own') { install(); process.exit(run('make', ['-s', '-C', server, 'test-own'])); }
if (what === 'cert' || what === 'new-authority') { build(); process.exit(run(exe, [what === 'cert' ? '--make-cert' : '--new-authority', ...args.slice(1)])); }

// Options of this script; anything else is handed to the server as it is.
const flags = new Set(), rest = [];
for (const a of args) (['--network', '--insecure', '--https-local', '--pair-local', '--scratch', '--no-capture'].includes(a) ? flags.add(a) : rest.push(a));
let folder = env.HUB_ROOT || join(top, 'data');
if (!serve && rest.length && !rest[0].startsWith('-')) folder = resolve(rest.shift());
if (flags.has('--scratch')) {
  // The scratch workspace, on its own port, with state of its own: for trying things without touching data/ or the real pairings.
  folder = join(top, 'data-test');
  env.PORT ||= '4396';
  env.HUB_STATE ||= join(server, 'build', 'scratch-state');
  rest.push('--workspaces', join(server, 'build', 'scratch-workspaces'));
  mkdirSync(join(server, 'build'), { recursive: true });
}
if (folder === join(top, 'data') && !existsSync(folder)) {
  if (existsSync(join(top, 'sample'))) cpSync(join(top, 'sample'), folder, { recursive: true }); else mkdirSync(folder, { recursive: true });
  console.log('made data/ from sample/');
}
// A folder of this computer served where it is: the server changes its list and stops; a hub that is running shows it
// within seconds. A path is taken from where the command was typed (npm runs this from hub/, and says where in INIT_CWD).
if (serve) {
  if (!existsSync(exe)) build();
  const target = serve === '--folders' ? null : rest.shift();
  if (serve !== '--folders' && (!target || target.startsWith('-'))) {
    console.error(serve === '--add-folder' ? 'Which folder? npm run add-folder -- <path> [--name <name>]' : 'Which one? npm run remove-folder -- <name>  (npm run folders lists them)');
    process.exit(1);
  }
  const at = serve === '--add-folder' && !target.startsWith('~') ? resolve(env.INIT_CWD || process.cwd(), target) : target;
  process.exit(run(exe, [folder, '--www', here, ...rest, serve, ...(at ? [at] : [])]));
}
build();

const argv = [folder, '--www', here, ...rest];
const host = flags.has('--network') ? '0.0.0.0' : env.HOST;
if (env.PORT) argv.push('--port', env.PORT);
if (host) argv.push('--host', host);
if (env.HUB_QUOTA_MB) argv.push('--quota-mb', env.HUB_QUOTA_MB);
if (flags.has('--pair-local') || env.HUB_PAIR_LOCAL === '1') argv.push('--pair-local');
if (flags.has('--https-local') || env.HUB_TLS === '1') argv.push('--tls');
if (flags.has('--insecure') || env.HUB_INSECURE_HTTP === '1') argv.push('--insecure-http');
for (const name of (env.HUB_HOSTS || '').split(',').map((s) => s.trim()).filter(Boolean)) argv.push('--allow-host', name);

const child = spawn(exe, argv, { stdio: 'inherit' });
const capture = startCapture();
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { child.kill(sig); capture?.kill(sig); });
child.on('exit', (code) => { capture?.kill('SIGTERM'); process.exit(code ?? 0); });

// Page capture (klyle-11/ig-rb-ext, `npm run capture` there; SUITE.html's port 8765), started with the hub on the network
// so a phone has both, and stopped with it. Looked for beside cs-learning (../ig-rb-ext), or where HUB_CAPTURE says;
// not with --scratch or --no-capture, or HUB_CAPTURE=0. It reads the hub's certificate when it starts, so it starts a
// moment after the hub, which makes or renews that certificate first. Its exit does not stop the hub.
function startCapture() {
  if (!flags.has('--network') || flags.has('--scratch') || flags.has('--no-capture') || env.HUB_CAPTURE === '0') return null;
  const repo = env.HUB_CAPTURE ? resolve(env.HUB_CAPTURE) : resolve(top, '..', 'ig-rb-ext');
  const script = join(repo, 'scripts', 'capture.mjs');
  if (!existsSync(script)) {
    console.log(existsSync(join(repo, 'mobile', 'server.py'))
      ? `Page capture: ${repo} has no npm run capture yet (git pull there); not started.`
      : `Page capture: not found at ${repo} (HUB_CAPTURE=<folder> names it elsewhere); not started.`);
    return null;
  }
  let started = null, stopped = false;
  const timer = setTimeout(() => {
    started = spawn(process.execPath, [script], { stdio: 'inherit', cwd: repo });
    started.on('exit', (code) => { if (!stopped) console.log(`Page capture stopped (${code ?? 'signal'}); the hub goes on.`); });
  }, 2000);
  return {
    kill(sig) {
      stopped = true; clearTimeout(timer);
      if (!started || started.exitCode !== null || started.signalCode !== null) return;
      // Windows has no signals to pass on: its Python under it is ended with it.
      if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(started.pid), '/t', '/f'], { stdio: 'ignore' });
      else started.kill(sig);
    },
  };
}
