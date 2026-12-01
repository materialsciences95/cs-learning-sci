// Writes test/coverage-map.json: which top-level functions of app.js, and which js/ modules, each end-to-end check
// runs (measured by test/cover.mjs with Chromium's coverage). test/changed.mjs reads it to pick the checks a change
// reaches. It runs every end-to-end suite once (about half an hour), so it is not for every change:
//
//   npm run test:map                    every suite, then the map written
//   npm run test:map -- browser clips   only those suites run again; the rest of the map is kept as it was
//   npm run test:map -- --say           nothing run: what the map holds, and how old it is
//
// When: once for a joint pull request (by whoever puts it together), or after a change that adds checks or moves much
// code. A map that is behind is safe: a function or a check it does not know is matched by names as before, and
// test:changed says how many of the changed functions the map knew.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url)), hubDir = resolve(here, '..'), repo = resolve(hubDir, '..');
const SUITES = ['browser', 'offline', 'playback', 'video', 'versions', 'clips', 'apps'];
const args = process.argv.slice(2), only = args.filter((a) => !a.startsWith('--'));
const mapFile = join(here, 'coverage-map.json'), dir = join(repo, 'server-cpp', 'build', 'cover');
const git = (...a) => { const r = spawnSync('git', a, { cwd: repo, encoding: 'utf8' }); return r.status === 0 ? r.stdout.trim() : ''; };

export function readMap(file = mapFile) {
  try {
    const m = JSON.parse(readFileSync(file, 'utf8')), at = new Map(m.units.map((u, i) => [u, i]));
    const checks = new Map(Object.entries(m.checks).map(([k, b64]) => [k, Buffer.from(b64, 'base64')]));
    const ran = (check, unit) => { const i = at.get(unit), bits = checks.get(check); return i !== undefined && !!bits && !!(bits[i >> 3] & (1 << (i & 7))); };
    // The lines (where measured): which checks ran the lines rel..rel+n of a function, as the map's app.js had it; null
    // when that function was not measured by lines or its text has changed since (sig: its text's SHA-1).
    const order = [...checks.keys()], fnLines = m.lines?.fns || {};
    // `base`: the function as the base has it ({ sig, hashes: lineHash of each line }); `rels`, its changed lines. When
    // its text is the map's, a line is the same line; otherwise each is found by the nearest lines above and below it
    // whose text is in each version once, and stands for the map's lines between them.
    const linesRan = (fn, base, rels) => {
      const f = fnLines[fn]; if (!f) return null;
      let at = rels;
      if (f.sig !== base.sig) {
        if (!f.h) return null;
        const mine = f.h.match(/.{4}/g) || [], theirs = base.hashes, count = (list) => list.reduce((m, h) => m.set(h, (m.get(h) || 0) + 1), new Map());
        const cm = count(mine), cb = count(theirs), pos = new Map(mine.map((h, i) => [h, i]));
        const anchor = (k) => (k >= 0 && k < theirs.length && cm.get(theirs[k]) === 1 && cb.get(theirs[k]) === 1 ? pos.get(theirs[k]) : undefined);
        at = [];
        for (const k of rels) {
          const own = anchor(k); if (own !== undefined) { at.push(own); continue; }
          let up, down; for (let i = k - 1; i >= 0 && up === undefined; i--) up = anchor(i); for (let i = k + 1; i < theirs.length && down === undefined; i++) down = anchor(i);
          if (up === undefined && down === undefined) continue;
          // One side only (the lines below are a function's usual ends, `}` and `return;`, never once): to that edge.
          const lo = up === undefined ? 0 : up, hi = down === undefined ? mine.length - 1 : down;
          for (let i = Math.min(lo, hi); i <= Math.max(lo, hi); i++) at.push(i);
        }
        if (!at.length) return null;
      }
      const out = new Set();
      for (const [a, b, b64] of f.blocks) if (at.some((k) => k >= a && k <= b)) { const bits = Buffer.from(b64, 'base64'); order.forEach((c, i) => { if (bits[i >> 3] & (1 << (i & 7))) out.add(c); }); }
      return out;
    };
    return { ...m, knows: (unit) => at.has(unit), has: (check) => checks.has(check), ran, checksOf: (unit) => [...checks.keys()].filter((c) => ran(c, unit)), size: checks.size, linesRan, byLines: new Set(m.lines?.checks || []) };
  } catch { return null; }
}

// Four hex digits of a line's text without its indent: enough to find a line again in a function changed since the map.
export const lineHash = (l) => createHash('sha1').update(l.trim()).digest('hex').slice(0, 4);

// The lines each check ran (server-cpp/build/cover/<suite>.lines.json, written by test/cover.mjs), for the app.js as it
// is now: for each top-level function whose lines are not all run by the same checks, its lines in runs of the same
// checks ([first, last, bits over the map's checks], counted from the function's first line; no check at all is a run
// too). A check whose lines were measured on another app.js has none here, and test:changed matches it by names.
function linesOfFns(order) {
  const src = readFileSync(join(hubDir, 'app.js'), 'utf8'), app = createHash('sha1').update(src).digest('hex'), lines = src.split('\n');
  const per = new Map();   // check -> Buffer of line bits
  for (const s of SUITES) {
    let o; try { o = JSON.parse(readFileSync(join(dir, s + '.lines.json'), 'utf8')); } catch { continue; }
    if (o.app !== app) { console.log(`test:map: ${s}'s lines were measured on another app.js: not used`); continue; }
    for (const [name, b64] of Object.entries(o.checks)) per.set(`${s}/${name}`, Buffer.from(b64, 'base64'));
  }
  const known = order.filter((c) => per.has(c)), fns = {};
  if (!known.length) return { checks: [], fns };
  const width = (order.length + 7) >> 3, keyOf = (i) => { const b = Buffer.alloc(width); order.forEach((c, j) => { const l = per.get(c); if (l && l[i >> 3] & (1 << (i & 7))) b[j >> 3] |= 1 << (j & 7); }); return b.toString('base64'); };
  const starts = []; lines.forEach((l, i) => { const m = /^(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)/.exec(l); if (m) starts.push([i, m[1]]); });
  starts.forEach(([from, name], n) => {
    const to = n + 1 < starts.length ? starts[n + 1][0] - 1 : lines.length - 1;
    let end = to; for (let i = from; i <= to; i++) if (/^\}/.test(lines[i])) { end = i; break; }   // as test/changed.mjs's endOf
    const blocks = [];
    for (let i = from; i <= end; i++) { const k = keyOf(i), last = blocks[blocks.length - 1]; if (last && last[2] === k) last[1] = i - from; else blocks.push([i - from, i - from, k]); }
    if (blocks.length > 1 && !fns[name]) fns[name] = { sig: createHash('sha1').update(lines.slice(from, end + 1).join('\n')).digest('hex'), h: lines.slice(from, end + 1).map(lineHash).join(''), blocks };
  });
  return { checks: known, fns };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (args.includes('--say')) {
    const m = readMap();
    if (!m) { console.log('test:map: no map yet (test/coverage-map.json). `npm run test:map` makes it.'); process.exit(1); }
    const counts = m.units.map((u) => m.checksOf(u).length).sort((a, b) => a - b);
    console.log(`test:map: made ${m.made} at ${m.commit}; ${m.size} checks, ${m.units.length} functions and modules; a function is run by ${counts[counts.length >> 1]} checks at the middle, ${counts.filter((c) => c > m.size * 0.3).length} are run by more than three in ten`);
    process.exit(0);
  }
  const run = only.length ? SUITES.filter((s) => only.includes(s)) : SUITES;
  const failed = [];
  for (const s of run) {
    rmSync(join(dir, s + '.json'), { force: true }); rmSync(join(dir, s + '.lines.json'), { force: true });
    console.log(`test:map: ${s}…`);
    // The suite's output goes straight to its log (HUB_TEST_LIVE: test:offline prints each check as it is made), so a
    // long run can be followed with `tail` and nothing of it is held here.
    mkdirSync(dir, { recursive: true });
    const fd = openSync(join(dir, s + '.log'), 'w');
    const t = Date.now(), r = spawnSync(process.execPath, [`test/${s}.mjs`], { cwd: hubDir, env: { ...process.env, HUB_TEST_COVER: dir, HUB_TEST_LIVE: '1' }, stdio: ['ignore', fd, fd] });
    closeSync(fd);
    console.log(`          ${r.status === 0 ? 'passed' : 'FAILED (its checks are in the map as far as they ran; see server-cpp/build/cover/' + s + '.log)'} in ${Math.round((Date.now() - t) / 1000)} s`);
    if (r.status !== 0) failed.push(s);
  }
  // Put together: what the map held, then each check the suites just run left, over it. A check that left nothing this
  // time (its suite failed to start, or it was not run) keeps what the map knew of it.
  const old = readMap(), per = new Map();
  if (old) for (const c of Object.keys(old.checks)) per.set(c, old.units.filter((u) => old.ran(c, u)));
  let fresh = 0;
  // A suite not run now whose output is newer than the map (a run cut off before the map was written) is taken too.
  const mapAt = existsSync(mapFile) ? statSync(mapFile).mtimeMs : 0;
  for (const s of SUITES) if (!run.includes(s) && existsSync(join(dir, s + '.json')) && statSync(join(dir, s + '.json')).mtimeMs > mapAt) {
    for (const [name, list] of Object.entries(JSON.parse(readFileSync(join(dir, s + '.json'), 'utf8')))) { per.set(`${s}/${name}`, list); fresh++; }
    console.log(`test:map: ${s} not run now; its output from ${new Date(statSync(join(dir, s + '.json')).mtimeMs).toISOString().slice(0, 16)} is newer than the map and taken`);
  }
  for (const s of run) {
    const f = join(dir, s + '.json');
    if (!existsSync(f)) { console.log(`test:map: ${s} left nothing (not Chromium, or it did not start): what the map had of it is kept`); continue; }
    for (const [name, list] of Object.entries(JSON.parse(readFileSync(f, 'utf8')))) { per.set(`${s}/${name}`, list); fresh++; }
  }
  if (!fresh) { console.log('test:map: no suite left anything; the map is left as it was'); process.exit(1); }
  const units = [...new Set([...per.values()].flat())].sort(), at = new Map(units.map((u, i) => [u, i]));
  const checks = {};
  for (const [c, list] of [...per].sort(([a], [b]) => (a < b ? -1 : 1))) { const bits = Buffer.alloc((units.length + 7) >> 3); for (const u of list) { const i = at.get(u); bits[i >> 3] |= 1 << (i & 7); } checks[c] = bits.toString('base64'); }
  const lines = linesOfFns(Object.keys(checks));
  writeFileSync(mapFile, JSON.stringify({ made: new Date().toISOString().slice(0, 10), commit: git('rev-parse', '--short', 'HEAD'), units, checks, lines }, null, 0).replace(/","/g, '",\n"').replace(/\],\[/g, '],\n[') + '\n');
  console.log(`test:map: ${Object.keys(checks).length} checks, ${units.length} functions and modules written to hub/test/coverage-map.json; ${lines.checks.length} checks measured by lines, ${Object.keys(lines.fns).length} functions told apart by them${failed.length ? `; ${failed.join(', ')} had failures` : ''}`);
  process.exit(0);
}
