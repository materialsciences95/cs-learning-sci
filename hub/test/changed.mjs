// Only the checks a change touches (24 November 2026, asked: "can these tests with server off, full end to end tests be
// shortened or sectioned based on the change itself?"). The end-to-end suites take about an hour together; most changes
// touch a few functions of app.js. This reads what this branch changed since it left its base (committed, staged,
// unstaged and new files alike), works out which checks reach that code, and runs only those:
//
//   the quick checks   every test/*.mjs run in Node that names a changed file (app.js, sw.js, index.html, js/x.js…);
//   the browser suite  the checks of test/browser.mjs (by name) that reach the changed code;
//   the server off     the parts of test/offline.mjs (HUB_TEST_ONLY) that reach it;
//   playback, versions, clips run whole when they reach it (they have no parts).
//
//   npm run test:changed                  work it out and run it
//   npm run test:changed -- --list        only say what would run, and why
//   npm run test:changed -- --all         everything (the same as CI), whatever changed
//   npm run test:changed -- --quick       the quick checks only
//   npm run test:changed -- --base main   compare with another branch (default: claude/new-system, else main)
//
// How a change is matched to a check, with nothing to keep up by hand: for each top-level function of app.js that a
// changed line falls in, the words it holds in its strings (ids, classes, the text it shows) and its own name are
// matched against the words of each check (its strings, and any app.js function its source or its comment names). Only
// words found in few checks count, so "button" or "click" never decides. A function that matches nothing is followed up
// to its callers, two steps. A changed js/x.js counts as every app.js function using what it exports. Lines of
// index.html match by their ids and classes. What still matches nothing runs the general parts (the server off: "kept";
// the browser: "starts", "file list") and is said, so a run is never silently empty. What everything depends on (the
// service worker, local.js, the server, the sample, the libraries) runs everything.
//
// This is for a thread's own runs before a pull request. CI still runs every suite on the pull request.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url)), hubDir = resolve(here, '..'), repo = resolve(hubDir, '..');
const args = process.argv.slice(2);
const flag = (f) => args.includes(f);
const valueOf = (f) => { const i = args.indexOf(f); if (i >= 0) return args[i + 1]; const eq = args.find((a) => a.startsWith(f + '=')); return eq ? eq.slice(f.length + 1) : null; };
const LIST = flag('--list') || flag('--dry'), ALL = flag('--all'), QUICK = flag('--quick'), WHY = flag('--why') || LIST;
const RARE = 0.05;   // a word counts when it is in at most this share of the checks

const git = (...a) => { const r = spawnSync('git', a, { cwd: repo, encoding: 'utf8', maxBuffer: 1 << 28 }); return r.status === 0 ? r.stdout : null; };
const read = (p) => readFileSync(join(repo, p), 'utf8');
const say = (s) => console.log(s);

// ---- what changed ------------------------------------------------------------------------------------------------
function baseRef() {
  const asked = valueOf('--base');
  const tries = asked ? [asked, 'origin/' + asked] : ['origin/claude/new-system', 'claude/new-system', 'origin/main', 'main'];
  for (const t of tries) if (git('rev-parse', '--verify', '--quiet', t + '^{commit}')) return t;
  return null;
}
const base = baseRef();
if (!base && !ALL) { say('test:changed: no base branch found (tried claude/new-system and main; --base <ref> names one). Running everything.'); }
const fork = base ? (git('merge-base', base, 'HEAD') || '').trim() : '';
// The working tree against where this branch left its base: commits, staged and unstaged at once; and new files.
const changedFiles = ALL || !fork ? [] : [...new Set([
  ...(git('diff', '--name-only', fork) || '').split('\n'),
  ...(git('ls-files', '--others', '--exclude-standard') || '').split('\n'),
].filter(Boolean))];
// Lines changed in a file, as line numbers of the file as it is now (a deletion counts at the line after it).
function changedLines(file) {
  const tracked = git('ls-files', '--error-unmatch', file) !== null && git('cat-file', '-e', `${fork}:${file}`) !== null;
  if (!tracked) { const n = existsSync(join(repo, file)) ? read(file).split('\n').length : 0; return Array.from({ length: n }, (_, i) => i + 1); }
  const out = git('diff', '-U0', fork, '--', file) || '', lines = [];
  for (const m of out.matchAll(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/gm)) {
    const start = Number(m[1]), n = m[2] === undefined ? 1 : Number(m[2]);
    if (n === 0) lines.push(Math.max(1, start)); else for (let i = 0; i < n; i++) lines.push(start + i);
  }
  return lines;
}

// ---- the checks, and their words ---------------------------------------------------------------------------------
const WORD = /[A-Za-z_$][\w$-]{2,}/g;
// The words inside a piece of code's strings, its comments left out (a small scanner: quotes, template text, // and /* */).
function stringWords(code) {
  const out = new Set(); let i = 0;
  const add = (t) => { for (const w of t.match(WORD) || []) out.add(w); };
  while (i < code.length) {
    const c = code[i], d = code[i + 1];
    if (c === '/' && d === '/') { const e = code.indexOf('\n', i); i = e < 0 ? code.length : e; continue; }
    if (c === '/' && d === '*') { const e = code.indexOf('*/', i + 2); i = e < 0 ? code.length : e + 2; continue; }
    if (c === "'" || c === '"' || c === '`') {
      let j = i + 1, t = '';
      while (j < code.length && code[j] !== c && !(c !== '`' && code[j] === '\n')) { if (code[j] === '\\') { t += code[j + 1] || ''; j += 2; } else t += code[j++]; }
      add(c === '`' ? t.replace(/\$\{[^}]*\}/g, ' ') : t); i = j + 1; continue;
    }
    i++;
  }
  return out;
}
const allWords = (text) => new Set(text.match(WORD) || []);
// The ids and classes a line of index.html names: in a rule's selector, or an element's id= and class=.
function pageWords(line) {
  const out = new Set(), sel = line.includes('{') ? line.slice(0, line.indexOf('{')) : /^\s*[.#:\w][^;]*,\s*$/.test(line) ? line : '';
  for (const m of sel.matchAll(/[.#]([A-Za-z_][\w-]*)/g)) out.add(m[1]);
  for (const m of line.matchAll(/\b(?:id|class|for|data-key)="([^"]+)"/g)) for (const w of m[1].split(/\s+/)) if (w) out.add(w);
  return out;
}

const appSrc = read('hub/app.js'), appLines = appSrc.split('\n');
// The top-level functions of app.js: name, first and last line (up to the next one).
const fns = [];
appLines.forEach((l, i) => { const m = /^(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)/.exec(l); if (m) fns.push({ name: m[1], from: i + 1 }); });
fns.forEach((f, i) => { f.to = i + 1 < fns.length ? fns[i + 1].from - 1 : appLines.length; f.body = appLines.slice(f.from - 1, f.to).join('\n'); });
const fnNames = new Set(fns.map((f) => f.name));
const fnAt = (line) => { let lo = 0, hi = fns.length - 1, at = null; while (lo <= hi) { const mid = (lo + hi) >> 1; if (fns[mid].from <= line) { at = fns[mid]; lo = mid + 1; } else hi = mid - 1; } return at; };

// A check: { suite, name, text, from, to } — text is its source with the comment above it.
const checks = [];
// test/offline.mjs: parts named in `if (runs('part')) await fn(`; a part's text is its functions with their comments.
const offSrc = read('hub/test/offline.mjs'), offLines = offSrc.split('\n');
const offParts = new Map();   // part -> function names
for (const m of offSrc.matchAll(/if \(runs\('([\w-]+)'\)\) await (\w+)\(/g)) { if (!offParts.has(m[1])) offParts.set(m[1], new Set()); offParts.get(m[1]).add(m[2]); }
const offFns = [];   // { name, from, to } top-level functions with their comment block
offLines.forEach((l, i) => { const m = /^(?:async\s+)?function\s+(\w+)/.exec(l); if (m) { let from = i + 1; while (from > 1 && offLines[from - 2].startsWith('//')) from--; offFns.push({ name: m[1], from, head: i + 1 }); } });
const offEnd = offLines.findIndex((l) => /^const only = /.test(l)) + 1 || offLines.length;
offFns.forEach((f, i) => { f.to = i + 1 < offFns.length ? offFns[i + 1].from - 1 : offEnd - 1; });
for (const [part, names] of offParts) {
  const parts = offFns.filter((f) => names.has(f.name));
  checks.push({ suite: 'offline', name: part, spans: parts.map((f) => [f.from, f.to]), text: parts.map((f) => offLines.slice(f.from - 1, f.to).join('\n')).join('\n') });
}
// test/browser.mjs: the entries of `const checks = [ ['name', async (t) => { … }], … ];`.
const brSrc = read('hub/test/browser.mjs'), brLines = brSrc.split('\n');
const brStart = brLines.findIndex((l) => /^const checks = \[/.test(l)) + 1, brEnd = brLines.findIndex((l, i) => i >= brStart && /^\];/.test(l)) + 1;
const brEntries = [];
for (let i = brStart; i < brEnd - 1; i++) { const m = /^  \['((?:\\.|[^'\\])*)',/.exec(brLines[i]); if (m) brEntries.push({ name: m[1].replace(/\\(.)/g, '$1'), from: i + 1 }); }
brEntries.forEach((e, i) => { e.to = i + 1 < brEntries.length ? brEntries[i + 1].from - 1 : brEnd - 1; });
for (const e of brEntries) {
  let from = e.from; while (from > brStart + 1 && brLines[from - 2].trim().startsWith('//')) from--;
  checks.push({ suite: 'browser', name: e.name, spans: [[e.from, e.to]], text: brLines.slice(from - 1, e.to).join('\n') });
}
// Two more end-to-end files with no parts: each is one check.
for (const name of ['playback', 'versions', 'clips']) { const t = read(`hub/test/${name}.mjs`); checks.push({ suite: name, name, spans: [[1, t.split('\n').length]], text: t }); }

// A check's words: those in its strings, and every app.js function it names (in code or in a comment).
for (const c of checks) {
  c.words = stringWords(c.text);
  for (const w of allWords(c.text)) if (fnNames.has(w)) c.words.add(w);
}
const df = new Map();
for (const c of checks) for (const w of c.words) df.set(w, (df.get(w) || 0) + 1);
const rareMost = Math.max(2, Math.floor(checks.length * RARE));
// Only words that look like names count: camelCase, with a hyphen, underscore or digit, or an app.js function. Plain
// English ("latest", "keep", "November") is in strings everywhere and says nothing about which check reaches the code.
const codey = (w) => fnNames.has(w) || (!/^(aria|data)-/.test(w) && /[a-z][A-Z]|[-_\d]/.test(w));
const rare = (w) => codey(w) && (df.get(w) || 0) > 0 && df.get(w) <= rareMost;
const checksWith = (w) => checks.filter((c) => c.words.has(w));

// A function's words: its own name and the words in its strings.
const fnWords = (f) => { const s = stringWords(f.body); s.add(f.name); return s; };
const callers = (name) => { const re = new RegExp(`\\b${name.replace(/\$/g, '\\$')}\\b`); return fns.filter((g) => g.name !== name && re.test(g.body)); };
function matchFn(f) {
  // Its own words first; then its callers', one step then two, until something matches.
  let level = [f], seen = new Set([f.name]);
  for (let step = 0; step < 3; step++) {
    const hit = new Map();
    for (const g of level) for (const w of fnWords(g)) if (rare(w)) for (const c of checksWith(w)) { if (!hit.has(c)) hit.set(c, `${g === f ? '' : g.name + ' (calls it) '}"${w}"`); }
    if (hit.size) return hit;
    const next = [];
    for (const g of level) for (const h of callers(g.name)) if (!seen.has(h.name)) { seen.add(h.name); next.push(h); }
    if (!next.length || next.length > 40) break;
    level = next;
  }
  return new Map();
}

// ---- from changed files to checks --------------------------------------------------------------------------------
const plan = { quick: new Map(), checks: new Map(), allOf: new Map(), notes: [], unmatched: [] };
const want = (c, why) => { if (!plan.checks.has(c)) plan.checks.set(c, why); };
const wantAll = (suite, why) => { if (!plan.allOf.has(suite)) plan.allOf.set(suite, why); };
const E2E = ['browser', 'offline', 'playback', 'versions', 'clips'];
const everything = (why) => { for (const s of E2E) wantAll(s, why); };

// The quick checks: every test/*.mjs run in Node with nothing started (not the end-to-end ones, not helpers).
const NOT_QUICK = new Set(['browser', 'offline', 'playback', 'versions', 'clips', 'size', 'evaluate', 'phone-bars', 'changed']);
const quickTests = readdirSync(join(hubDir, 'test')).filter((f) => f.endsWith('.mjs')).map((f) => f.slice(0, -4)).filter((n) => !NOT_QUICK.has(n)).sort();
const quickText = new Map(quickTests.map((n) => [n, read(`hub/test/${n}.mjs`)]));
// Which quick checks name a file: by its path from hub/ (or its base name for js/ and apps/).
function quickFor(file) {
  const rel = file.startsWith('hub/') ? file.slice(4) : file, baseName = rel.split('/').pop();
  const names = new Set([rel, '../' + rel, baseName]);
  if (rel.startsWith('test/')) return quickTests.filter((n) => `test/${n}.mjs` === rel);
  return quickTests.filter((n) => { const t = quickText.get(n); return [...names].some((s) => t.includes(`'${s}'`) || t.includes(`/${s}'`) || t.includes(`'./${s}'`) || t.includes(`, '${s}'`) || t.includes(s === baseName && rel.includes('/') ? `/${s}` : `'${s}`)); });
}
const wantQuick = (n, why) => { if (!plan.quick.has(n)) plan.quick.set(n, why); };

// What app.js imports from each js/ module, and which js/ modules import which (so a change follows its importers).
const imports = new Map();   // module base name -> names bound in app.js
for (const m of appSrc.matchAll(/^import\s+(?:(\w+)|\{([^}]*)\}|\*\s+as\s+(\w+))\s+from\s+'\.\/js\/([\w-]+)\.js'/gm)) {
  const names = m[1] ? [m[1]] : m[3] ? [m[3]] : m[2].split(',').map((s) => s.trim().split(/\s+as\s+/).pop()).filter(Boolean);
  imports.set(m[4], [...(imports.get(m[4]) || []), ...names]);
}
const jsImporters = (mod) => readdirSync(join(hubDir, 'js')).filter((f) => f.endsWith('.js') && read(`hub/js/${f}`).includes(`from './${mod}.js'`)).map((f) => f.slice(0, -3));

const touched = new Map();   // app.js function -> why
const markFns = (list, why) => { for (const f of list) if (!touched.has(f)) touched.set(f, why); };

const EVERYTHING = [/^hub\/sw\.js$/, /^hub\/local\.js$/, /^hub\/vault\.js$/, /^hub\/package-lock\.json$/, /^hub\/test\/phone-bars\.mjs$/, /^hub\/engine\.mjs$/, /^server-cpp\/(src|Makefile)/, /^start\.sh$/, /^sample\//];
const NOTHING = [/\.md$/i, /\.(png|jpe?g|pdf|txt)$/i, /^SUITE\.html$/, /^\.github\//, /^\.gitignore$/, /(^|\/)LICENSE/];

for (const file of changedFiles) {
  if (NOTHING.some((r) => r.test(file))) continue;
  if (file.startsWith('server-cpp/')) { plan.notes.push(`${file}: the server; also run \`make test\` in server-cpp/ (this does not build it)`); }
  if (EVERYTHING.some((r) => r.test(file))) { everything(`${file} is under everything`); for (const n of quickFor(file)) wantQuick(n, `names ${file}`); continue; }
  if (file === 'hub/package.json') { plan.notes.push('hub/package.json changed: scripts only run nothing; if a dependency changed, use --all'); }
  if (!file.startsWith('hub/')) continue;
  for (const n of quickFor(file)) wantQuick(n, `names ${file}`);
  const rel = file.slice(4);
  if (rel === 'app.js') {
    for (const line of changedLines(file)) {
      const f = fnAt(line);
      if (f) markFns([f], `line ${line} changed`);
      else plan.unmatched.push(`app.js line ${line}, outside any function`);
    }
  } else if (/^js\/[\w-]+\.js$/.test(rel)) {
    const mod = rel.slice(3, -3), mods = new Set([mod]);
    for (let grew = true; grew;) { grew = false; for (const m of [...mods]) for (const i of jsImporters(m)) if (!mods.has(i)) { mods.add(i); grew = true; } }
    for (const m of mods) {
      const names = imports.get(m) || [];
      const res = names.map((n) => new RegExp(`\\b${n.replace(/\$/g, '\\$')}\\b`));
      markFns(fns.filter((f) => res.some((r) => r.test(f.body))), `uses js/${m}.js${m === mod ? '' : ` (which uses js/${mod}.js)`}`);
      for (const c of checks) if (c.text.includes(`${m}.js`)) want(c, `names js/${m}.js`);
    }
  } else if (/^apps\//.test(rel)) {
    const stem = rel.split('/').pop().replace(/\.\w+$/, ''), loose = stem.toLowerCase().replace(/[-_]/g, '');
    let any = false;
    for (const c of checks) if (c.text.includes(rel) || c.text.includes(`${stem}.html`) || c.name.toLowerCase().replace(/[\s-_]/g, '').includes(loose)) { want(c, `names ${rel}`); any = true; }
    if (!any) plan.unmatched.push(rel);
  } else if (rel === 'index.html') {
    const lines = read(file).split('\n');
    for (const n of changedLines(file)) {
      const hit = [...pageWords(lines[n - 1] || '')].filter(rare);
      if (!hit.length) { if ((lines[n - 1] || '').trim()) plan.unmatched.push(`index.html line ${n}`); continue; }
      for (const w of hit) for (const c of checksWith(w)) want(c, `index.html line ${n}: "${w}"`);
    }
  } else if (rel === 'test/offline.mjs' || rel === 'test/browser.mjs') {
    const suite = rel === 'test/offline.mjs' ? 'offline' : 'browser';
    for (const n of changedLines(file)) {
      const c = checks.find((x) => x.suite === suite && x.spans.some(([a, b]) => n >= a && n <= b));
      if (c) want(c, `its own line ${n} changed`); else wantAll(suite, `${rel} line ${n}, outside any one check`);
    }
  } else if (rel === 'test/playback.mjs' || rel === 'test/versions.mjs' || rel === 'test/clips.mjs') {
    wantAll(rel.slice(5, -4), `${rel} changed`);
  } else if (/^test\//.test(rel)) {
    // a quick check (already named above) or a helper of its own
  } else if (/\.(js|mjs|html|css|json|webmanifest)$/.test(rel)) {
    plan.unmatched.push(rel);
  }
}
for (const [f, why] of touched) {
  const hit = matchFn(f);
  if (!hit.size) { plan.unmatched.push(`${f.name}() in app.js (${why})`); continue; }
  for (const [c, w] of hit) want(c, `${f.name}(): ${w}`);
}
// What matched nothing runs the general parts, and is said.
const GENERAL = [['offline', 'kept'], ['browser', 'starts'], ['browser', 'file list']];
if (plan.unmatched.length) for (const [s, n] of GENERAL) { const c = checks.find((x) => x.suite === s && x.name === n); if (c) want(c, 'general part, for what matched nothing'); }
if (ALL || (!fork && base === null)) { everything('--all'); for (const n of quickTests) wantQuick(n, '--all'); }

// ---- say it, then run it -----------------------------------------------------------------------------------------
const bySuite = (s) => [...plan.checks].filter(([c]) => c.suite === s && !plan.allOf.has(s));
say(`test:changed: ${ALL ? 'everything (--all)' : `${changedFiles.length} file(s) changed since ${base} (${fork.slice(0, 7)})`}`);
if (!ALL && !changedFiles.length) say('  nothing changed: nothing to run.');
say(`  quick checks: ${plan.quick.size ? [...plan.quick.keys()].join(', ') : 'none'}`);
if (WHY) for (const [n, why] of plan.quick) say(`      ${n}: ${why}`);
for (const s of E2E) {
  if (plan.allOf.has(s)) { say(`  ${s}: all (${plan.allOf.get(s)})`); continue; }
  const list = bySuite(s);
  if (!list.length) continue;
  say(`  ${s}: ${list.map(([c]) => c.name).join(', ')}`);
  if (WHY) for (const [c, why] of list) say(`      ${c.name}: ${why}`);
}
if (plan.unmatched.length) say(`  matched by nothing, so the general parts too (--all to be sure): ${[...new Set(plan.unmatched)].slice(0, 12).join('; ')}${plan.unmatched.length > 12 ? ` … ${plan.unmatched.length - 12} more` : ''}`);
for (const n of plan.notes) say('  note: ' + n);
if (LIST) process.exit(0);

const node = process.execPath, results = [];
const runStep = (label, argv, env = {}) => {
  say(`\n== ${label}`);
  const t = Date.now(), r = spawnSync(node, argv, { cwd: hubDir, stdio: 'inherit', env: { ...process.env, ...env } });
  results.push([label, r.status === 0, ((Date.now() - t) / 1000).toFixed(0)]);
};
for (const n of plan.quick.keys()) runStep(`quick: ${n}`, ['--disable-warning=MODULE_TYPELESS_PACKAGE_JSON', `test/${n}.mjs`]);
if (!QUICK) {
  if (plan.allOf.has('browser')) runStep('browser: all', ['test/browser.mjs']);
  else { const names = bySuite('browser').map(([c]) => c.name); if (names.length) runStep(`browser: ${names.length} check(s)`, ['test/browser.mjs', ...names]); }
  if (plan.allOf.has('offline')) runStep('server off: all', ['test/offline.mjs']);
  else { const parts = bySuite('offline').map(([c]) => c.name); if (parts.length) runStep(`server off: ${parts.join(',')}`, ['test/offline.mjs'], { HUB_TEST_ONLY: parts.join(',') }); }
  for (const s of ['playback', 'versions', 'clips']) if (plan.allOf.has(s) || bySuite(s).length) runStep(s, [`test/${s}.mjs`]);
}
say('\n== test:changed');
for (const [label, ok, s] of results) say(`${ok ? 'pass' : 'FAIL'}  ${label} (${s} s)`);
const failed = results.filter(([, ok]) => !ok).length;
say(results.length ? (failed ? `${failed} failed` : 'all passed') : 'nothing ran');
process.exitCode = failed ? 1 : 0;
