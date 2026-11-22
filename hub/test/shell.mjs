// Every module the reader's page loads is kept by the service worker (sw.js, SHELL), so the page starts with the hub out
// of reach. A module imported and not kept was fetched from the hub at every start, and with the hub away the whole page
// failed to load (found 22 November 2026: js/find.js, imported by app.js and organize.js, was not in SHELL; REVIEW.md 167).
//   node test/shell.mjs
import { readFileSync } from 'node:fs';
import { dirname, join, posix } from 'node:path';
import { fileURLToPath } from 'node:url';

const hub = join(dirname(fileURLToPath(import.meta.url)), '..');
const sw = readFileSync(join(hub, 'sw.js'), 'utf8');
const shell = new Set([...sw.slice(sw.indexOf('const SHELL'), sw.indexOf('];', sw.indexOf('const SHELL'))).matchAll(/'([^']+)'/g)].map((m) => m[1]));
const seen = new Set(), missing = [];
// The page's own modules, from app.js on: each `import … from './x.js'` and `import('./x.js')`, followed.
function walk(path) {
  if (seen.has(path)) return;
  seen.add(path);
  if (!shell.has(path)) missing.push(path);
  const text = readFileSync(join(hub, path), 'utf8');
  for (const m of text.matchAll(/(?:from\s+|import\s*\(\s*)'(\.{1,2}\/[^']+\.m?js)'/g)) walk(posix.join(posix.dirname(path), m[1]));
}
walk('/app.js');
const ok = !missing.length && seen.size > 10;
console.log(`${ok ? 'ok   ' : 'FAIL '} the ${seen.size} modules the page loads are kept by the service worker${missing.length ? `; not kept: ${missing.join(', ')}` : ''}`);
process.exit(ok ? 0 : 1);
