// Which of the reader's code each end-to-end check runs, measured (28 November 2026, asked: "I only want to run the
// necessary tests"). test:changed guessed from names which checks reach a changed function; on the commits that changed
// code and a check together, the guess found about two in three of the checks those commits touched, and picked thirty
// others. This records it instead: with HUB_TEST_COVER=<folder> set, every page a suite opens has Chromium's own
// coverage on, and when the page goes, the top-level functions of app.js it ran, and the js/ modules it ran anything of,
// are added to <folder>/<suite>.json under the check that opened the page. `npm run test:map` runs every suite so and
// writes test/coverage-map.json from them, which test/changed.mjs reads.
//
// Without HUB_TEST_COVER this does nothing but remember the name of the check running. Chromium only: another browser
// has no page.coverage, and the pages are left alone.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const hubDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dir = process.env.HUB_TEST_COVER || '';
let suite = '', label = '';
const seen = new Map();   // label -> Set of 'fn' (an app.js top-level function) or 'js/x.js'
const lineSeen = new Map();   // label -> Uint8Array, a byte a line of app.js: 1 where the line ran
const open = new Set();   // pages whose coverage is still running: { page, label }

// The check (or part) whose pages are opened from now on.
export function mark(name) { label = name; }

// app.js's top-level functions by where they start, as test/changed.mjs reads them: a line belongs to the function that
// starts last before it, so the statements between two functions (listeners, mostly) count with the one above them.
let starts = null, src = '', lineAt = null, lineEnd = null;   // each line's first letter and its end
function readApp() {
  starts = [];
  src = readFileSync(join(hubDir, 'app.js'), 'utf8');
  const lines = src.split('\n');
  lineAt = new Int32Array(lines.length); lineEnd = new Int32Array(lines.length);
  let at = 0;
  lines.forEach((line, i) => {
    const m = /^(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)/.exec(line); if (m) starts.push([at, m[1]]);
    const lead = line.search(/\S/); lineAt[i] = at + (lead < 0 ? 0 : lead); lineEnd[i] = Math.max(lineAt[i] + 1, at + line.length); at += line.length + 1;
  });
}
// Which lines of app.js ran, from V8's ranges (Playwright asks for them block by block): a range lies inside the ones
// that hold it, so painting the larger first leaves each place with the count of the innermost (28 November 2026: a
// function nearly every check runs, drawFound, said nothing of which checks reached the lines changed in it).
function paintLines(script, into) {
  const ranges = [];
  for (const f of script.functions || []) for (const r of f.ranges || []) ranges.push(r);
  ranges.sort((a, b) => (b.endOffset - b.startOffset) - (a.endOffset - a.startOffset));
  const ran = new Uint8Array(src.length + 1);
  for (const r of ranges) ran.fill(r.count > 0 ? 1 : 0, Math.max(0, r.startOffset), Math.min(src.length, r.endOffset));
  // A line ran where anything on it ran: `} else if (x) {` begins in the block before it, which may not have.
  for (let i = 0; i < lineAt.length; i++) if (!into[i]) for (let o = lineAt[i]; o < lineEnd[i]; o++) if (ran[o]) { into[i] = 1; break; }
}
function fnAtOffset(offset) {
  if (!starts) readApp();
  let lo = 0, hi = starts.length - 1, name = null;
  while (lo <= hi) { const mid = (lo + hi) >> 1; if (starts[mid][0] <= offset) { name = starts[mid][1]; lo = mid + 1; } else hi = mid - 1; }
  return name;
}

async function take(entry) {
  if (!open.delete(entry)) return;
  let list = [];
  try { list = await entry.page.coverage.stopJSCoverage(); } catch { return; }   // the page or the browser went first
  const into = seen.get(entry.label) || seen.set(entry.label, new Set()).get(entry.label);
  for (const script of list) {
    let path = ''; try { path = new URL(script.url).pathname; } catch { continue; }
    const ran = (script.functions || []).filter((f) => f.ranges?.[0]?.count > 0);
    if (path === '/app.js') {
      for (const f of ran) { const name = fnAtOffset(f.ranges[0].startOffset); if (name) into.add(name); }
      if (script.source === undefined || script.source === src) paintLines(script, lineSeen.get(entry.label) || lineSeen.set(entry.label, new Uint8Array(lineAt.length)).get(entry.label));
    }
    // A module counts when anything in it but its own top level ran (every page loads them all).
    else if (/^\/(js\/[\w-]+\.js|local\.js|vault\.js)$/.test(path)) { if (ran.some((f) => f.ranges[0].startOffset > 0 || f.functionName)) into.add(path.slice(1)); }
  }
}

function save() {
  if (!dir || !suite) return;
  mkdirSync(dir, { recursive: true });
  const file = join(dir, suite + '.json'), had = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
  for (const [name, set] of seen) had[name] = [...new Set([...(had[name] || []), ...set])].sort();
  writeFileSync(file, JSON.stringify(had));
  // The lines, beside: <suite>.lines.json, { app: app.js's SHA-1 when measured, checks: { label: base64 bits } }; only
  // lines of the same app.js are joined (test/map.mjs reads them).
  if (!lineSeen.size) return;
  if (!starts) readApp();
  const app = createHash('sha1').update(src).digest('hex'), lf = join(dir, suite + '.lines.json');
  let old = { app, checks: {} }; try { const o = JSON.parse(readFileSync(lf, 'utf8')); if (o.app === app) old = o; } catch { /* none yet */ }
  for (const [name, bytes] of lineSeen) {
    const bits = Buffer.alloc((bytes.length + 7) >> 3), was = old.checks[name] ? Buffer.from(old.checks[name], 'base64') : null;
    if (was && was.length === bits.length) was.copy(bits);
    bytes.forEach((b, i) => { if (b) bits[i >> 3] |= 1 << (i & 7); });
    old.checks[name] = bits.toString('base64');
  }
  writeFileSync(lf, JSON.stringify(old));
}

// Wrap a browser so its pages are measured. `as` is the suite ('browser', 'offline', 'playback', …); a suite with no
// parts is one check under its own name.
export function covered(browser, as) {
  suite = as; if (!label) label = as;
  if (!dir || browser.__covered) return browser;
  browser.__covered = true;
  const watch = async (page) => {
    if (!page.coverage) return page;
    const entry = { page, label };
    try { await page.coverage.startJSCoverage({ resetOnNavigation: false }); open.add(entry); } catch { return page; }
    const close = page.close.bind(page);
    page.close = async (...a) => { await take(entry); return close(...a); };
    return page;
  };
  const wrap = (ctx) => {
    const newPage = ctx.newPage.bind(ctx), close = ctx.close.bind(ctx);
    ctx.newPage = async (...a) => watch(await newPage(...a));
    ctx.close = async (...a) => { for (const e of [...open]) if (e.page.context() === ctx) await take(e); save(); return close(...a); };
    return ctx;
  };
  const newContext = browser.newContext.bind(browser), newPage = browser.newPage.bind(browser), close = browser.close.bind(browser);
  browser.newContext = async (...a) => wrap(await newContext(...a));
  browser.newPage = async (...a) => { const p = await newPage(...a); wrap(p.context()); return watch(p); };
  browser.close = async (...a) => { for (const e of [...open]) await take(e); save(); return close(...a); };
  return browser;
}
