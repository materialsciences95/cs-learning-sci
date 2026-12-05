// Only the checks a change touches (24 November 2026, asked: "can these tests with server off, full end to end tests be
// shortened or sectioned based on the change itself?"). The end-to-end suites take about an hour together; most changes
// touch a few functions of app.js. This reads what this branch changed since it left its base (committed, staged,
// unstaged and new files alike), works out which checks reach that code, and runs only those:
//
//   the quick checks   every test/*.mjs run in Node that names a changed file (app.js, sw.js, index.html, js/x.js…);
//   the browser suite  the checks of test/browser.mjs (by name) that reach the changed code;
//   the server off     the parts of test/offline.mjs (HUB_TEST_ONLY) that reach it;
//   playback, video, versions, clips run whole when they reach it (they have no parts).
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
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { lineHash, readMap } from './map.mjs';

const here = dirname(fileURLToPath(import.meta.url)), hubDir = resolve(here, '..'), repo = resolve(hubDir, '..');
const args = process.argv.slice(2);
const flag = (f) => args.includes(f);
const valueOf = (f) => { const i = args.indexOf(f); if (i >= 0) return args[i + 1]; const eq = args.find((a) => a.startsWith(f + '=')); return eq ? eq.slice(f.length + 1) : null; };
const LIST = flag('--list') || flag('--dry'), ALL = flag('--all'), QUICK = flag('--quick'), WHY = flag('--why'), VERBOSE = flag('--verbose'), NO_MAP = flag('--no-map');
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
if (base && !fork && !ALL) say(`test:changed: no common commit with ${base} (a shallow clone? \`git fetch --unshallow\`). Running everything.`);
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
// Where a function ends: its closing brace in column 0 (else the line before the next one). The lines after it and before
// the next are top level (a table, a listener): no function's, and not measured by the map (V8 counts them as the
// script's own), so they are matched by names (28 November 2026, from the review: a change to HUB_APPS was answered by
// the checks that ran the function above it).
const endOf = (lines, from, to) => { for (let i = from; i <= to; i++) if (/^\}/.test(lines[i - 1])) return i; return to; };
fns.forEach((f, i) => { f.to = i + 1 < fns.length ? fns[i + 1].from - 1 : appLines.length; f.end = endOf(appLines, f.from, f.to); f.body = appLines.slice(f.from - 1, f.end).join('\n'); });
const fnNames = new Set(fns.map((f) => f.name));
const fnAt = (line) => { let lo = 0, hi = fns.length - 1, at = null; while (lo <= hi) { const mid = (lo + hi) >> 1; if (fns[mid].from <= line) { at = fns[mid]; lo = mid + 1; } else hi = mid - 1; } return at && line <= at.end ? at : null; };

// A check: { suite, name, text, from, to } — text is its source with the comment above it.
const checks = [];
// test/offline.mjs: parts named in `if (runs('part')) await fn(`; a part's text is its functions with their comments.
const offSrc = read('hub/test/offline.mjs'), offLines = offSrc.split('\n');
const offParts = new Map();   // part -> function names
const offRunner = new Map();   // line number of an `if (runs('part'))` -> part
offLines.forEach((l, i) => {
  const m = /if \(runs\('([\w-]+)'\)\)/.exec(l);
  if (!m) return;
  offRunner.set(i + 1, m[1]);
  if (!offParts.has(m[1])) offParts.set(m[1], new Set());
  for (const a of l.slice(m.index).matchAll(/await (\w+)\(/g)) offParts.get(m[1]).add(a[1]);   // `{ await a(); await b(); }` too
});
const offFns = [];   // { name, from, to } top-level functions with their comment block
offLines.forEach((l, i) => { const m = /^(?:async\s+)?function\s+(\w+)/.exec(l); if (m) { let from = i + 1; while (from > 1 && offLines[from - 2].startsWith('//')) from--; offFns.push({ name: m[1], from, head: i + 1 }); } });
const offEnd = offLines.findIndex((l) => /^const only = /.test(l)) + 1 || offLines.length;
offFns.forEach((f, i) => { f.to = endOf(offLines, f.head, i + 1 < offFns.length ? offFns[i + 1].from - 1 : offEnd - 1); });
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
const brFns = [];   // the helpers above `const checks = [`: { name, from, to }
brLines.forEach((l, i) => { if (i + 1 >= brStart) return; const m = /^(?:async\s+)?function\s+(\w+)/.exec(l); if (m) brFns.push({ name: m[1], from: i + 1 }); });
brFns.forEach((f, i) => { f.to = endOf(brLines, f.from, i + 1 < brFns.length ? brFns[i + 1].from - 1 : brStart - 1); });
for (const e of brEntries) {
  let from = e.from; while (from > brStart + 1 && brLines[from - 2].trim().startsWith('//')) from--;
  checks.push({ suite: 'browser', name: e.name, spans: [[e.from, e.to]], text: brLines.slice(from - 1, e.to).join('\n') });
}
// More end-to-end files with no parts: each is one check (apps was run as a quick check until 28 November 2026,
// whenever app.js or index.html changed: it starts the hub and a browser, twice).
const WHOLE = ['playback', 'video', 'versions', 'clips', 'apps', 'ownsync'];
for (const name of WHOLE) { const t = read(`hub/test/${name}.mjs`); checks.push({ suite: name, name, spans: [[1, t.split('\n').length]], text: t }); }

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

// A function's words: its own name and the words in its strings. Where it is matched from a change, only the words
// near what changed count first (28 November 2026: the whole body of a long function, or of every caller, picked half
// the suite for a one-line change; `npm run test:changed -- --why` says which word picked each check).
const NEAR = 2;          // lines either side of a changed line (or of a call) whose words count
const SMALL = 60;        // a function this short counts whole when what changed in it matches nothing
const MANY_CALLERS = 40; // past this many callers, a function is everywhere: following them says nothing
const wordsOf = (text) => { const s = stringWords(text); for (const w of allWords(text)) if (fnNames.has(w)) s.add(w); return s; };
// The text of a function's lines within NEAR of the given line numbers (of app.js as it is now).
function nearText(f, lines) {
  const keep = new Set();
  for (const n of lines) for (let i = Math.max(f.from, n - NEAR); i <= Math.min(f.end, n + NEAR); i++) keep.add(i);
  return [...keep].sort((a, b) => a - b).map((i) => appLines[i - 1]).join('\n');
}
const callers = (name) => { const re = new RegExp(`\\b${name.replace(/\$/g, '\\$')}\\b`); return fns.filter((g) => g.name !== name && re.test(g.body)); };
// The lines of g that name `name`, as line numbers of app.js.
const callLines = (g, name) => { const re = new RegExp(`\\b${name.replace(/\$/g, '\\$')}\\b`), out = []; for (let i = g.from; i <= g.end; i++) if (re.test(appLines[i - 1])) out.push(i); return out; };
function hitsOf(words, label) {
  const hit = new Map();
  for (const w of words) if (rare(w)) for (const c of checksWith(w)) if (!hit.has(c)) hit.set(c, `${label}"${w}"`);
  return hit;
}
function matchFn(f, lines) {
  // 1. Its name, and the words near what changed in it.
  let hit = hitsOf(new Set([f.name, ...(lines.length ? wordsOf(nearText(f, lines)) : [])]), '');
  if (hit.size) return hit;
  // 2. A short function: all of it.
  if (f.end - f.from < SMALL) { hit = hitsOf(wordsOf(f.body), '(its body) '); if (hit.size) return hit; }
  // 3. Its callers, one step then two: each caller's name and the words near where it calls.
  let level = [f], seen = new Set([f.name]);
  for (let step = 0; step < 2; step++) {
    const next = [];
    for (const g of level) {
      const cs = callers(g.name);
      if (cs.length > MANY_CALLERS) continue;
      for (const h of cs) if (!seen.has(h.name)) { seen.add(h.name); next.push({ h, from: g }); }
    }
    if (!next.length) break;
    hit = new Map();
    for (const { h, from } of next) for (const [c, why] of hitsOf(new Set([h.name, ...wordsOf(nearText(h, callLines(h, from.name)))]), `${h.name} (calls ${from.name}) `)) if (!hit.has(c)) hit.set(c, why);
    if (hit.size) return hit;
    level = next.map((x) => x.h);
  }
  return new Map();
}

// ---- from changed files to checks --------------------------------------------------------------------------------
const plan = { quick: new Map(), checks: new Map(), allOf: new Map(), notes: [], unmatched: [] };
const want = (c, why) => { if (!plan.checks.has(c)) plan.checks.set(c, why); };
const wantAll = (suite, why) => { if (!plan.allOf.has(suite)) plan.allOf.set(suite, why); };
const E2E = ['browser', 'offline', ...WHOLE];
const everything = (why) => { for (const s of E2E) wantAll(s, why); };

// The quick checks: every test/*.mjs run in Node with nothing started (not the end-to-end ones, not helpers).
const NOT_QUICK = new Set(['browser', 'offline', ...WHOLE, 'size', 'evaluate', 'phone-bars', 'changed', 'cover', 'map']);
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

const moduleMap = flag('--no-map') ? null : readMap();
const topLines = [];
const touched = new Map();   // app.js function -> { why, lines: the changed (or using) lines in it }
// `others`: touched for another reason than its own lines (it uses or loads a changed module), so not narrowed by lines.
const markFns = (list, why, linesOf = () => [], own = false) => { for (const f of list) { if (!touched.has(f)) touched.set(f, { why, lines: [], others: false }); const t = touched.get(f); t.lines.push(...linesOf(f)); if (!own) t.others = true; } };

const EVERYTHING = [/^hub\/sw\.js$/, /^hub\/local\.js$/, /^hub\/vault\.js$/, /^hub\/package-lock\.json$/, /^hub\/test\/phone-bars\.mjs$/, /^hub\/test\/cover\.mjs$/, /^hub\/engine\.mjs$/, /^server-cpp\/(src|Makefile)/, /^start\.sh$/, /^sample\//];
const NOTHING = [/\.md$/i, /\.(png|jpe?g|pdf|txt)$/i, /^SUITE\.html$/, /^\.github\//, /^\.gitignore$/, /(^|\/)LICENSE/];

for (const file of changedFiles) {
  if (NOTHING.some((r) => r.test(file))) continue;
  if (file.startsWith('server-cpp/')) { plan.notes.push(`${file}: the server; also run \`make test\` in server-cpp/ (this does not build it)`); }
  if (EVERYTHING.some((r) => r.test(file))) { everything(`${file} is under everything`); for (const n of quickFor(file)) wantQuick(n, `names ${file}`); continue; }
  if (file === 'hub/test/map.mjs') plan.notes.push('test/map.mjs changed: test:changed reads the map through it; check `npm run test:changed -- --list` and `npm run test:map -- --say`');
  if (file === 'hub/package.json') { plan.notes.push('hub/package.json changed: scripts only run nothing; if a dependency changed, use --all'); }
  if (!file.startsWith('hub/')) continue;
  for (const n of quickFor(file)) wantQuick(n, `names ${file}`);
  const rel = file.slice(4);
  if (rel === 'app.js') {
    for (const line of changedLines(file)) {
      const f = fnAt(line);
      if (f) markFns([f], `line ${line} changed`, () => [line], true);
      else topLines.push(line);
    }
    // Top-level lines: by the names on and near them; matching nothing, said.
    for (const line of topLines) {
      const near = appLines.slice(Math.max(0, line - 1 - NEAR), line + NEAR).join('\n');
      const hit = hitsOf(wordsOf(near), `app.js line ${line} (top level): `);
      if (!hit.size) { if ((appLines[line - 1] || '').trim() && !/^\s*\/\//.test(appLines[line - 1])) plan.unmatched.push(`app.js line ${line}, outside any function`); continue; }
      for (const [c, w] of hit) want(c, w);
    }
  } else if (/^js\/[\w-]+\.js$/.test(rel)) {
    const mod = rel.slice(3, -3), mods = new Set([mod]);
    // The map measures functions run, not tables read: a change outside the module's functions is matched by names.
    const modLines = read(file).split('\n'), modFns = [];
    modLines.forEach((l, i) => { if (/^(?:export\s+)?(?:default\s+)?(?:async\s+)?function\b/.test(l)) modFns.push(i + 1); });
    const inFns = changedLines(file).every((n) => { const st = modFns.filter((a) => a <= n).pop(); return st && n <= endOf(modLines, st, modLines.length) && n > st; });
    const before = plan.checks.size;
    for (let grew = true; grew;) { grew = false; for (const m of [...mods]) for (const i of jsImporters(m)) if (!mods.has(i)) { mods.add(i); grew = true; } }
    for (const m of mods) {
      // Measured: the checks that ran anything of the module, when they are few.
      const unit = `js/${m}.js`, ranIt = moduleMap?.knows(unit) ? checks.filter((c) => moduleMap.ran(`${c.suite}/${c.name}`, unit)) : null;
      if (inFns && ranIt && ranIt.length && ranIt.length <= moduleMap.size * 0.2) { for (const c of ranIt) want(c, `ran ${unit} (measured)`); for (const c of checks) if (!moduleMap.has(`${c.suite}/${c.name}`) && c.text.includes(`${m}.js`)) want(c, `names ${unit}`); continue; }
      const names = imports.get(m) || [];
      const res = names.map((n) => new RegExp(`\\b${n.replace(/\$/g, '\\$')}\\b`));
      markFns(fns.filter((f) => res.some((r) => r.test(f.body))), `uses js/${m}.js${m === mod ? '' : ` (which uses js/${mod}.js)`}`, (f) => { const out = []; for (let i = f.from; i <= f.end; i++) if (res.some((r) => r.test(appLines[i - 1]))) out.push(i); return out; });
      for (const c of checks) if (c.text.includes(`${m}.js`)) want(c, `names js/${m}.js`);
      // Loaded when first needed (`import('/js/memo.js')`): the functions that load it.
      const dyn = new RegExp(`import\\(\\s*['"\`](?:\\.|)/js/${m}\\.js`);
      markFns(fns.filter((f) => dyn.test(f.body)), `loads js/${m}.js`, (f) => { const out = []; for (let i = f.from; i <= f.end; i++) if (dyn.test(appLines[i - 1])) out.push(i); return out; });
    }
    if (plan.checks.size === before && ![...touched.values()].some((t) => t.why.includes(`js/${mod}.js`))) plan.unmatched.push(`${rel}: no check reaches it`);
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
    // A line of a check is that check; a line of a helper is the checks that name the helper (all of the suite when
    // most do, or none does); the line that runs a part of test:offline is that part; a comment or a blank line is
    // nothing; anything else (the scratch workspace, the start of the hub) is the whole suite.
    const src = suite === 'offline' ? offLines : brLines, helpers = suite === 'offline' ? offFns : brFns, mine = checks.filter((x) => x.suite === suite);
    for (const n of changedLines(file)) {
      const c = mine.find((x) => x.spans.some(([a, b]) => n >= a && n <= b));
      if (c) { want(c, `its own line ${n} changed`); continue; }
      if (suite === 'offline' && offRunner.has(n)) { const part = mine.find((x) => x.name === offRunner.get(n)); if (part) { want(part, `line ${n} runs it`); continue; } }
      const text = (src[n - 1] || '').trim();
      if (!text || text.startsWith('//') || /^import\b/.test(text)) continue;   // an import alone runs nothing: what uses it changed too
      const h = helpers.find((f) => n >= f.from && n <= f.to);
      const users = h ? mine.filter((x) => new RegExp(`\\b${h.name}\\b`).test(x.text)) : [];
      if (h && users.length && users.length <= mine.length / 2) for (const u of users) want(u, `uses ${h.name}(), changed at line ${n}`);
      else wantAll(suite, h ? `${rel} line ${n}: ${h.name}() is used by ${users.length || 'no named'} of ${mine.length}` : `${rel} line ${n}, outside any one check`);
    }
  } else if (WHOLE.some((w) => rel === `test/${w}.mjs`)) {
    wantAll(rel.slice(5, -4), `${rel} changed`);
  } else if (/^test\//.test(rel)) {
    // a quick check (already named above) or a helper of its own
  } else if (/\.(js|mjs|html|css|json|webmanifest)$/.test(rel)) {
    plan.unmatched.push(rel);
  }
}
// What was measured comes first (test/coverage-map.json, made by `npm run test:map`: the functions each check ran).
// A function few checks run: exactly those checks. One that many run (HOT: opening a document, drawing the list) would
// pick most of the suite, so among the checks that run it only those its changed lines' names point at. A function or a
// check the map does not know (newer than it) is matched by names alone, as everything was before the map.
const HOT = 0.2;
const map = NO_MAP ? null : readMap(), idOf = (c) => `${c.suite}/${c.name}`;
const mapSays = { known: 0, unknown: 0, hot: 0, lines: 0 };
// The map's lines are those of the app.js it was made on, so the changed lines are taken as the base had them (the
// diff's old side; an insertion counts the lines on either side of it), each as a place in its function; where the
// function has changed since the map, found again by the text of the lines around it (`linesRan` in test/map.mjs).
const oldPlaces = new Map();   // function name -> { sig, rels: Set of lines counted from its first }
if (map?.lines && fork && changedFiles.includes('hub/app.js')) {
  const oldSrc = git('show', `${fork}:hub/app.js`);
  if (oldSrc) {
    const ol = oldSrc.split('\n'), of = [];
    ol.forEach((l, i) => { const m = /^(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)/.exec(l); if (m) of.push({ name: m[1], from: i + 1 }); });
    of.forEach((f, i) => { f.end = endOf(ol, f.from, i + 1 < of.length ? of[i + 1].from - 1 : ol.length); });
    const at = (line) => { let lo = 0, hi = of.length - 1, x = null; while (lo <= hi) { const mid = (lo + hi) >> 1; if (of[mid].from <= line) { x = of[mid]; lo = mid + 1; } else hi = mid - 1; } return x && line <= x.end ? x : null; };
    const place = (line) => { const f = at(line); if (!f) return; if (!oldPlaces.has(f.name)) { const body = ol.slice(f.from - 1, f.end); oldPlaces.set(f.name, { sig: createHash('sha1').update(body.join('\n')).digest('hex'), hashes: body.map(lineHash), rels: new Set() }); } oldPlaces.get(f.name).rels.add(line - f.from); };
    for (const m of (git('diff', '-U0', fork, '--', 'hub/app.js') || '').matchAll(/^@@ -(\d+)(?:,(\d+))? /gm)) {
      const a = Number(m[1]), n = m[2] === undefined ? 1 : Number(m[2]);
      if (n === 0) { place(a); place(a + 1); } else for (let i = 0; i < n; i++) place(a + i);
    }
  }
}
for (const [f, { why, lines, others }] of touched) {
  const byName = matchFn(f, lines);
  if (map && map.knows(f.name)) {
    mapSays.known++;
    let ran = checks.filter((c) => map.ran(idOf(c), f.name));
    const isNew = (c) => !map.has(idOf(c));
    // Measured by lines: only the checks that ran the lines changed, and those whose lines were not measured.
    const op = others ? null : oldPlaces.get(f.name), byLine = op ? map.linesRan(f.name, op, [...op.rels]) : null;
    let lineWhy = '';
    if (byLine) {
      mapSays.lines++;
      const atLines = ran.filter((c) => byLine.has(idOf(c))), unmeasured = ran.filter((c) => !map.byLines.has(idOf(c)));
      if (!atLines.length && !unmeasured.length) {
        for (const [c, w] of byName) if (isNew(c)) want(c, `${f.name}(): ${w} (a check newer than the map)`);
        if (![...byName.keys()].some(isNew)) plan.unmatched.push(`${f.name}() in app.js (${why}; no check ran the lines changed when the map was made)`);
        continue;
      }
      ran = [...atLines, ...unmeasured]; lineWhy = ' (its lines changed)';
    }
    if (ran.length <= map.size * HOT) {
      for (const c of ran) want(c, `ran ${f.name}()${lineWhy} (measured${map.byLines.has(idOf(c)) || !byLine ? '' : '; its lines not'})`);
      for (const [c, w] of byName) if (isNew(c)) want(c, `${f.name}(): ${w} (a check newer than the map)`);
      if (!ran.length && ![...byName.keys()].some(isNew)) plan.unmatched.push(`${f.name}() in app.js (${why}; no check ran it when the map was made)`);
      continue;
    }
    mapSays.hot++;
    const narrowed = [...byName].filter(([c]) => isNew(c) || ran.includes(c));
    if (!narrowed.length) { plan.unmatched.push(`${f.name}() in app.js (${why}; ${ran.length} checks run it and no name near the change says which)`); continue; }
    for (const [c, w] of narrowed) want(c, `${f.name}(): ${w}, and it ran it${lineWhy}`);
    continue;
  }
  if (map) mapSays.unknown++;
  if (!byName.size) { plan.unmatched.push(`${f.name}() in app.js (${why})`); continue; }
  for (const [c, w] of byName) want(c, `${f.name}(): ${w}`);
}
// What matched nothing runs the general parts, and is said.
const GENERAL = [['offline', 'kept'], ['browser', 'starts'], ['browser', 'file list']];
if (plan.unmatched.length) for (const [s, n] of GENERAL) { const c = checks.find((x) => x.suite === s && x.name === n); if (c) want(c, 'general part, for what matched nothing'); }
if (ALL || !fork) { everything('--all'); for (const n of quickTests) wantQuick(n, '--all'); }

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
if (!ALL && touched.size) say(map ? `  the map (${map.made}, ${map.commit}): ${mapSays.known} of ${touched.size} changed functions measured${mapSays.lines ? `, ${mapSays.lines} by their lines` : ''}${mapSays.hot ? `, ${mapSays.hot} run by many checks and narrowed by names` : ''}${mapSays.unknown ? `, ${mapSays.unknown} newer than it and matched by names` : ''}` : '  no map (test/coverage-map.json): matched by names alone; `npm run test:map` measures it');
if (plan.unmatched.length) say(`  matched by nothing, so the general parts too (--all to be sure): ${[...new Set(plan.unmatched)].slice(0, 12).join('; ')}${plan.unmatched.length > 12 ? ` … ${plan.unmatched.length - 12} more` : ''}`);
for (const n of plan.notes) say('  note: ' + n);
if (LIST) process.exit(0);

// ---- running: quiet, logged, remembered ---------------------------------------------------------------------------
// Each suite's whole output goes to a file under server-cpp/build/test-logs/ (ignored by git); here only its FAIL lines
// and one line of counts are printed (28 November 2026: a full browser run prints about 130 KB of "ok" lines, which a
// thread reads in full each time). --verbose prints everything as before.
const logDir = join(repo, 'server-cpp', 'build', 'test-logs'), stampFile = join(logDir, 'last.json');
const hubdPath = process.env.HUBD || join(repo, 'server-cpp', process.platform === 'win32' ? 'hubd.exe' : 'hubd');
mkdirSync(logDir, { recursive: true });
// What is known to fail before any change (test/known-failures.json): named in the summary and not counted against
// the change, so a thread does not look into it again. A failure not listed there is this change's until shown otherwise.
const known = (() => { try { return JSON.parse(read('hub/test/known-failures.json')).known || []; } catch { return []; } })();
const knownFor = (suite, name) => known.find((k) => k.suite === suite && (k.check === name || k.check === '*'));
// The state this run is of: where the branch left its base, and every change since (new files by their bytes).
const stateKey = () => {
  const h = createHash('sha256');
  h.update(fork + '\n' + (git('diff', fork || 'HEAD') || ''));
  for (const f of (git('ls-files', '--others', '--exclude-standard') || '').split('\n').filter(Boolean)) { h.update(f + '\n'); try { h.update(readFileSync(join(repo, f))); } catch { /* gone meanwhile */ } }
  h.update(`HUBD=${process.env.HUBD || ''} HUB_TEST_BROWSER=${process.env.HUB_TEST_BROWSER || ''}\n`);
  try { const st = statSync(hubdPath); h.update(`${hubdPath} ${st.size} ${st.mtimeMs}`); } catch { /* not built */ }
  return h.digest('hex');
};
const last = (() => { try { return JSON.parse(readFileSync(stampFile, 'utf8')); } catch { return null; } })();
const key = stateKey();
const steps = [];   // { id, label, argv, env, suite, names }
for (const n of plan.quick.keys()) steps.push({ id: `quick:${n}`, label: `quick: ${n}`, argv: ['--disable-warning=MODULE_TYPELESS_PACKAGE_JSON', `test/${n}.mjs`], suite: 'quick', names: [n] });
if (!QUICK) {
  if (plan.allOf.has('browser')) steps.push({ id: 'browser:all', label: 'browser: all', argv: ['test/browser.mjs'], suite: 'browser' });
  else { const names = bySuite('browser').map(([c]) => c.name); if (names.length) steps.push({ id: 'browser:' + names.join('|'), label: `browser: ${names.length} check(s)`, argv: ['test/browser.mjs', ...names], suite: 'browser', names }); }
  if (plan.allOf.has('offline')) steps.push({ id: 'offline:all', label: 'server off: all', argv: ['test/offline.mjs'], suite: 'offline' });
  else { const parts = bySuite('offline').map(([c]) => c.name); if (parts.length) steps.push({ id: 'offline:' + parts.join(','), label: `server off: ${parts.join(',')}`, argv: ['test/offline.mjs'], env: { HUB_TEST_ONLY: parts.join(',') }, suite: 'offline', names: parts }); }
  for (const s of WHOLE) if (plan.allOf.has(s) || bySuite(s).length) steps.push({ id: s, label: s, argv: [`test/${s}.mjs`], suite: s, names: [s] });
}
// Nothing changed since a run of the same checks: say what it found rather than run it again (--again runs anyway).
const sameRun = last && last.key === key && !flag('--again');
// --failed: only what failed in the last run, as it was run then (the browser suite by the names of the checks that
// failed), whatever the plan is now; what is not run again stays remembered as failed.
if (flag('--failed')) {
  if (!last) { say('test:changed --failed: no run remembered here; run without it first.'); process.exit(1); }
  steps.length = 0;
  for (const r of last.results.filter((x) => !x.ok)) {
    if (!r.argv) continue;
    const browserNames = r.suite === 'browser' && r.failed?.length && r.complete ? r.failed : null;
    steps.push({ id: r.id, label: browserNames ? `browser: the ${browserNames.length} that failed` : r.label, argv: browserNames ? ['test/browser.mjs', ...browserNames] : r.argv, env: r.env, suite: r.suite, names: browserNames || r.names });
  }
  if (!steps.length) { say('test:changed --failed: nothing failed in the last run.'); process.exit(0); }
}
// The end-to-end suites start the server: say so once when it is not built, or older than its source (a pass on an old
// server would be remembered as this tree's), rather than run them.
if (steps.some((st) => st.suite !== 'quick')) {
  const built = (() => { try { return statSync(hubdPath).mtimeMs; } catch { return 0; } })();
  const newest = (dir) => { let t = 0; try { for (const f of readdirSync(join(repo, dir))) { try { t = Math.max(t, statSync(join(repo, dir, f)).mtimeMs); } catch { /* gone */ } } } catch { /* none */ } return t; };
  const source = process.env.HUBD ? 0 : Math.max(newest('server-cpp/src'), (() => { try { return statSync(join(repo, 'server-cpp', 'Makefile')).mtimeMs; } catch { return 0; } })());
  if (!built) { say('\ntest:changed: the server is not built (server-cpp/hubd), and the end-to-end checks need it. Run `npm run setup` once (libraries, mbedTLS where missing, the server), then this again; --quick runs the Node checks alone.'); process.exit(2); }
  if (source > built) { say('\ntest:changed: server-cpp/hubd is older than its source: `npm run build`, then this again (the user\'s own hub on Windows: `npm run test:own:win`, and HUBD=server-cpp/build/hubd-own).'); process.exit(2); }
}
const node = process.execPath, results = [];
const runStep = (st) => {
  const before = sameRun && last.results.find((r) => r.id === st.id && r.ok);
  if (before && !flag('--failed')) { results.push({ ...before, again: false }); say(`same  ${st.label}: passed ${before.at}, nothing changed since (--again runs it anyway)`); return; }
  const log = join(logDir, st.id.replace(/[^\w.-]+/g, '_').slice(0, 80) + '.log');
  const t = Date.now(), r = spawnSync(node, st.argv, { cwd: hubDir, env: { ...process.env, ...(st.env || {}) }, encoding: 'utf8', maxBuffer: 1 << 28, stdio: VERBOSE ? 'inherit' : 'pipe' });
  const out = VERBOSE ? '' : (r.stdout || '') + (r.stderr || '');
  if (!VERBOSE) writeFileSync(log, out);
  const lines = out.split('\n');
  // The browser suite names each check ("FAIL  name (1.2 s)"); the others say FAIL on the line of what failed.
  const failedChecks = st.suite === 'browser' ? lines.map((l) => /^FAIL {2}(.*) \(\d+(?:\.\d+)? s\)$/.exec(l)?.[1]).filter(Boolean) : [];
  const failLines = lines.filter((l) => /^\s*FAIL\b/.test(l) || /^(page error|could not run)/.test(l));
  // Counted as only known failures when the suite ended as a failure ends (exit 1, not a crash or a signal), said it ran
  // all it was asked to (the browser suite's last line, "FAIL: k of N checks", with k the failures it named), and every
  // one that failed is listed. A suite with no parts is known only when the whole of it is listed; the server-off parts
  // only when every part run is.
  const summary = lines.map((l) => /^FAIL: (\d+) of (\d+) checks/.exec(l)).find(Boolean);
  const complete = st.suite === 'browser' && r.status === 1 && !!summary && Number(summary[1]) === failedChecks.length && !lines.some((l) => /^could not run/.test(l));
  const mine = st.suite === 'browser' ? failedChecks.filter((n) => !knownFor('browser', n)) : null;
  const wholeKnown = st.suite !== 'browser' && st.suite !== 'quick' && r.status === 1 && !!st.names?.length && st.names.every((n) => knownFor(st.suite, n));
  const ok = r.status === 0 || (complete && failedChecks.length > 0 && mine.length === 0) || wholeKnown;
  const res = { id: st.id, suite: st.suite, label: st.label, argv: st.argv, env: st.env, names: st.names, complete, ok, secs: Math.round((Date.now() - t) / 1000), failed: failedChecks, knownOnly: ok && r.status !== 0, at: new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC', log: VERBOSE ? '' : relative(repo, log) };
  results.push(res);
  say(`${ok ? (res.knownOnly ? 'known' : 'pass ') : 'FAIL '} ${st.label} (${res.secs} s)${res.knownOnly ? ': only what test/known-failures.json lists failed' : ''}`);
  if (!VERBOSE && r.status !== 0) {
    for (const l of failLines.slice(0, 40)) say('      ' + l.trim().slice(0, 400));
    if (failLines.length > 40) say(`      … ${failLines.length - 40} more`);
    if (!failLines.length) for (const l of lines.filter(Boolean).slice(-15)) say('      ' + l.slice(0, 400));
    say(`      the whole output: ${res.log}`);
  }
};
say('');
for (const st of steps) runStep(st);
const failed = results.filter((r) => !r.ok).length, knownOnly = results.filter((r) => r.knownOnly);
say('\n== test:changed');
say(results.length ? (failed ? `${failed} of ${results.length} failed` : `all ${results.length} passed${knownOnly.length ? ` (${knownOnly.length} with only known failures: ${knownOnly.map((r) => r.failed.length ? r.failed.join(', ') : r.label).join('; ')})` : ''}`) : 'nothing ran');
if (failed) say('  next: fix, then `npm run test:changed -- --failed` runs only what failed.');
// Remembered for --failed and for "nothing changed since": passes of this state are kept across runs of it.
const kept = !last ? [] : last.results.filter((r) => !results.some((x) => x.id === r.id) && (last.key === key || (flag('--failed') && !r.ok)));   // a failure not run again stays one
writeFileSync(stampFile, JSON.stringify({ key, results: [...kept, ...results] }, null, 1));
process.exitCode = failed ? 1 : 0;
