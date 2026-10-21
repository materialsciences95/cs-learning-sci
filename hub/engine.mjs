// The document engine: the version installed here, and the releases its repository has. `npm outdated` does not look
// at an engine installed from git, so this is how to see that a newer one is out.
//
//   npm run engine           installed, locked, the newest release in package.json's range, and the newest of all
//   npm run engine:update    move to the newest release in the range (npm update marginalia-engine), then this
//
// `npm install` alone never moves to a newer release: the lockfile names the commit to install, so every machine gets
// the same files. `npm update marginalia-engine` moves within the range (^0.2.0 takes 0.2.x); a release outside it (in
// 0.x a new minor, 0.3.0 for ^0.2.0) is a change to package.json:
//   npm install github:klyle-11/annotation-engine#semver:^0.3.0
// Either way, commit hub/package.json and hub/package-lock.json; other machines pick it up on their next `npm start`.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const read = (f) => (existsSync(join(here, f)) ? JSON.parse(readFileSync(join(here, f), 'utf8')) : null);
const spec = read('package.json').dependencies['marginalia-engine'];
const locked = read('package-lock.json')?.packages?.['node_modules/marginalia-engine'];
const installed = read('node_modules/marginalia-engine/package.json')?.version;

// Where the releases are, from the spec: github:owner/name#semver:<range>, or any git URL#semver:<range>.
const [where, committish = ''] = spec.split('#');
const range = committish.startsWith('semver:') ? committish.slice(7) : null;
const gh = /^github:([\w.-]+\/[\w.-]+)$/.exec(where);
const remotes = gh ? [`https://github.com/${gh[1]}.git`, `git@github.com:${gh[1]}.git`] : [where.replace(/^git\+/, '')];

const parse = (v) => /^v?(\d+)\.(\d+)\.(\d+)$/.exec(v)?.slice(1).map(Number) ?? null;
const cmp = (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
// A caret range, as npm reads one: ^1.2.3 is >=1.2.3 <2.0.0, ^0.2.3 is >=0.2.3 <0.3.0, ^0.0.3 is 0.0.3 alone.
function inRange(v, r) {
  const low = parse(r?.replace(/^\^/, '') ?? '');
  if (!low) return false;
  if (!r.startsWith('^')) return cmp(v, low) === 0;
  const high = low[0] ? [low[0] + 1, 0, 0] : low[1] ? [0, low[1] + 1, 0] : [0, 0, low[2] + 1];
  return cmp(v, low) >= 0 && cmp(v, high) < 0;
}

let tags = null, from = null;
for (const url of remotes) {
  // As npm asks git: no password prompt (a git that cannot read the repository fails at once), new ssh hosts accepted.
  const r = spawnSync('git', ['ls-remote', '--tags', '--refs', url], {
    encoding: 'utf8', env: { ...process.env, GIT_ASKPASS: process.env.GIT_ASKPASS || 'echo', GIT_SSH_COMMAND: process.env.GIT_SSH_COMMAND || 'ssh -oStrictHostKeyChecking=accept-new' },
  });
  if (r.status === 0) { tags = r.stdout.split('\n').map((l) => l.split('refs/tags/')[1]).filter((t) => t && parse(t)); from = url; break; }
}

const show = (v) => (v ? v.join('.') : 'none');
console.log(`document engine (${spec})`);
console.log(`  installed here   ${installed ?? 'none (npm install)'}`);
const sha = /#([0-9a-f]{40})$/.exec(locked?.resolved ?? '')?.[1];
console.log(`  in the lockfile  ${locked?.version ?? 'none'}${sha ? ` (commit ${sha.slice(0, 12)})` : locked?.resolved ? ` (from ${locked.resolved})` : ''}`);
if (installed && locked?.version && installed !== locked.version) console.log('  → not what the lockfile says: npm install (or npm start) brings node_modules in line with it');
if (!tags) {
  console.log(`  releases         could not be read (${remotes.join(', or ')}): this machine's git cannot reach or read the repository`);
  process.exit(1);
}
if (!tags.length) {
  console.log(`  releases         none yet in ${from}`);
  process.exit(0);
}
const all = tags.map(parse).sort(cmp), newest = all.at(-1), best = all.filter((v) => inRange(v, range)).at(-1);
console.log(`  newest in range  ${show(best)}    (${range ?? 'no semver range in the spec'})`);
console.log(`  newest of all    ${show(newest)}    (${all.length} release${all.length === 1 ? "" : "s"}, from ${from})`);
const have = parse(locked?.version ?? installed ?? '');
if (best && (!have || cmp(best, have) > 0)) console.log('  → a newer release in range: npm run engine:update, then commit package-lock.json');
if (newest && best && cmp(newest, best) > 0) console.log(`  → ${show(newest)} is outside ${range}: npm install ${where}#semver:^${show(newest)} (read its TODO.md first), then commit package.json and package-lock.json`);
if (best && have && cmp(best, have) === 0 && (!newest || cmp(newest, best) === 0)) console.log('  up to date');
