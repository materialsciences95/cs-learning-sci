// The quick tests: what to run after a small or mid-size change, in about a second, instead of the whole suite.
// Every check that needs no server and no browser, run at once (side by side), plus a syntax check of every script the
// page loads. One line each; the output of a failing one shown in full. It changes nothing on disk.
//
//   npm run quicktest                     (npm run quicktest:win on Windows: the same)
//   node test/quick.mjs sheets copy       only those whose names start so
//
// Not in here, on purpose (they take minutes, need the server built or a Chromium, or both), so run them as well when a
// change reaches them: the server (`npm test`), the reader in a browser (`npm run test:browser`, or
// `node test/browser.mjs <names>` for a few of its checks), the server stopped (`test:offline`, `test:playback`,
// `test:versions`), the suite's certificates (`test:suite`) and page capture beside the hub (`test:capture`, ~30 s).
// CI runs all of them on a pull request.
import { spawn } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const hub = resolve(dirname(fileURLToPath(import.meta.url)), '..');

// The checks of hub/js's modules and of the page's stylesheet, each its own `npm run test:<name>` too. A new one that
// needs neither server nor browser belongs here as well as in package.json and CI.
// Skip names absent on this branch so the list can also include main's hypothesis test. Tint has its own script.
const UNITS = ['anchors', 'links', 'thumbs', 'memo', 'sheets', 'copy', 'stamps', 'pictures', 'hypothesis', 'aiff',
  'autokeep', 'affirm', 'collections', 'carry', 'scan', 'scale', 'find', 'formats', 'kept', 'keys', 'kinds', 'lines',
  'meta', 'moveover', 'names', 'organize', 'pagemd', 'rename', 'rules', 'service-worker', 'shell', 'sync', 'tags',
  'tagsuggest', 'uploads', 'writings', 'phonebar', 'margins', 'heic', 'outbox', 'wrsheet', 'playertab', 'musicapp', 'queue', 'wake', 'controls', 'held', 'looksync']
  .filter((name) => existsSync(join(hub, 'test', `${name}.mjs`)));

// The page's own scripts: a syntax error in one is a blank reader, and nothing above would see it.
const PAGE = ['app.js', 'local.js', 'sw.js', 'vault.js', 'trust.js', ...readdirSync(join(hub, 'js')).filter((f) => f.endsWith('.js')).map((f) => `js/${f}`)];

const jobs = [
  ...UNITS.map((name) => ({ name, args: ['--disable-warning=MODULE_TYPELESS_PACKAGE_JSON', `test/${name}.mjs`] })),
  ...PAGE.map((f) => ({ name: `syntax ${f}`, args: ['--check', f] })),
];
const only = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const chosen = only.length ? jobs.filter((j) => only.some((o) => j.name.startsWith(o))) : jobs;
if (!chosen.length) { console.error(`no quick test is named so: ${only.join(' ')}`); process.exit(2); }

function run({ name, args }) {
  return new Promise((done) => {
    const t0 = Date.now();
    const p = spawn(process.execPath, args, { cwd: hub, env: { ...process.env, NO_COLOR: '1' } });
    let out = '';
    p.stdout.on('data', (b) => { out += b; });
    p.stderr.on('data', (b) => { out += b; });
    const timer = setTimeout(() => { out += '\n(stopped after 60 s)'; p.kill(); }, 60_000);
    p.on('error', (e) => { out += String(e); });
    p.on('close', (code) => { clearTimeout(timer); done({ name, ok: code === 0, ms: Date.now() - t0, out: out.trim() }); });
  });
}

const t0 = Date.now();
const results = await Promise.all(chosen.map(run));
const failed = results.filter((r) => !r.ok);
for (const r of results.filter((x) => !x.name.startsWith('syntax '))) {
  const last = r.out.split('\n').filter(Boolean).pop() || '';
  console.log(`${r.ok ? 'ok  ' : 'FAIL'}  ${r.name.padEnd(12)} ${String(r.ms).padStart(5)} ms  ${r.ok ? last : ''}`);
}
const syntax = results.filter((x) => x.name.startsWith('syntax '));
if (syntax.length) {
  const bad = syntax.filter((r) => !r.ok);
  console.log(`${bad.length ? 'FAIL' : 'ok  '}  ${'syntax'.padEnd(12)} ${String(Math.max(...syntax.map((r) => r.ms))).padStart(5)} ms  ${bad.length ? bad.map((r) => r.name.slice(7)).join(', ') : `${syntax.length} page scripts parse`}`);
}
for (const r of failed) console.log(`\n---- ${r.name} ----\n${r.out}`);
console.log(`\n${failed.length ? `${failed.length} of ${results.length} failed` : `all ${results.length} passed`} in ${((Date.now() - t0) / 1000).toFixed(1)} s` +
  ' (no server, no browser: see the top of test/quick.mjs for what else a change may need)');
process.exit(failed.length ? 1 : 0);
