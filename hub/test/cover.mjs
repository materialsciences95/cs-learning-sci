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
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const hubDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dir = process.env.HUB_TEST_COVER || '';
let suite = '', label = '';
const seen = new Map();   // label -> Set of 'fn' (an app.js top-level function) or 'js/x.js'
const open = new Set();   // pages whose coverage is still running: { page, label }

// The check (or part) whose pages are opened from now on.
export function mark(name) { label = name; }

// app.js's top-level functions by where they start, as test/changed.mjs reads them: a line belongs to the function that
// starts last before it, so the statements between two functions (listeners, mostly) count with the one above them.
let starts = null;
function fnAtOffset(offset) {
  if (!starts) {
    starts = [];
    const src = readFileSync(join(hubDir, 'app.js'), 'utf8');
    let at = 0;
    for (const line of src.split('\n')) { const m = /^(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)/.exec(line); if (m) starts.push([at, m[1]]); at += line.length + 1; }
  }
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
    if (path === '/app.js') { for (const f of ran) { const name = fnAtOffset(f.ranges[0].startOffset); if (name) into.add(name); } }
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
