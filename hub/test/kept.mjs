// One kept copy for each set of the same bytes (step 8b; REVIEW.md 164): hub/app.js keeps the copies it holds in
// `records` (each under its own path) and says what opens here through `kept`, a view that also counts a path held by
// another with the same bytes. A copy read straight from the store by its own key would miss the held ones, and a
// record taken out by hand would break the path that relies on it. So this reads app.js and fails on:
//   - a copy read from `docs` by its own key (`idb.get('docs', keyOf(…` or `idb.get(isPending(…`) outside the few
//     functions that mean the record itself (everything else goes through readKept or keptKey);
//   - a copy removed from `docs` by its own key outside the functions that let a record go;
//   - a copy measured or read back by its own key (`idb.size('docs', keyOf(…`, `idb.readable('docs', keyOf(…`,
//     `unreadable(keyOf(…`) outside the functions that mean the record itself (keptKey's key, else);
//   - `kept` used as a set (add, delete, size, a loop over it): it is a view with `has` alone;
//   - `records` used outside the functions that are about the records themselves.
// It reads the file and nothing else (and has Node parse it as a module first): no server, no browser.
//
//   npm run test:kept
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'app.js'), 'utf8');
// First, that it parses as the module it is (`node --check app.js` does not: it took a name declared twice at the top
// for a script's and passed it, 22 November 2026).
const parsed = spawnSync(process.execPath, ['--input-type=module', '--check'], { input: src, encoding: 'utf8' });
if (parsed.status !== 0) { console.log(parsed.stderr.split('\n').slice(0, 5).join('\n')); console.log('FAIL: app.js does not parse as a module'); process.exit(1); }

// Two copies of the source, the same length: `bare` with the comments blanked, `code` with the strings blanked too
// (a template's ${…} stays code). Regular expressions are found by what comes before a slash.
function strip(s) {
  const bare = s.split(''), code = s.split('');
  const blank = (arr, a, b) => { for (let i = a; i < b; i++) if (arr[i] !== '\n') arr[i] = ' '; };
  const stack = [];   // open template literals: the depth of braces inside each ${…}
  let i = 0, prev = '', word = '';   // the last character of code that is not a space, and the name it ended, if any
  const KEYWORD = /^(return|typeof|case|do|else|in|of|void|yield|await|delete|new|throw|instanceof)$/;
  const regexHere = () => !prev || (/[\w$)\]]/.test(prev) ? KEYWORD.test(word) : true);
  const template = (start) => {   // from just after a backtick (or the } closing a ${…}) to the next ${ or backtick
    let j = start;
    while (j < s.length) {
      if (s[j] === '\\') { j += 2; continue; }
      if (s[j] === '`') { blank(code, start, j); return { end: j + 1, open: false }; }
      if (s[j] === '$' && s[j + 1] === '{') { blank(code, start, j); return { end: j + 2, open: true }; }
      j++;
    }
    blank(code, start, j);
    return { end: j, open: false };
  };
  const value = (end) => { i = end; prev = 'v'; word = ''; };   // a string, a template or a regex: a value
  while (i < s.length) {
    const c = s[i];
    if (c === '/' && s[i + 1] === '/') { const e = s.indexOf('\n', i); const end = e < 0 ? s.length : e; blank(bare, i, end); blank(code, i, end); i = end; continue; }
    if (c === '/' && s[i + 1] === '*') { const e = s.indexOf('*/', i + 2); const end = e < 0 ? s.length : e + 2; blank(bare, i, end); blank(code, i, end); i = end; continue; }
    if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < s.length && s[j] !== c && s[j] !== '\n') j += s[j] === '\\' ? 2 : 1;
      blank(code, i + 1, j); value(j + 1); continue;
    }
    if (c === '`') { const t = template(i + 1); if (t.open) { stack.push(0); i = t.end; prev = '{'; word = ''; } else value(t.end); continue; }
    if (c === '/' && regexHere()) {
      let j = i + 1, cls = false;
      while (j < s.length && s[j] !== '\n') { if (s[j] === '\\') { j += 2; continue; } if (s[j] === '[') cls = true; else if (s[j] === ']') cls = false; else if (s[j] === '/' && !cls) break; j++; }
      blank(code, i + 1, j); j++; while (/[a-z]/.test(s[j] || '')) j++; value(j); continue;
    }
    if (stack.length && c === '{') stack[stack.length - 1]++;
    else if (stack.length && c === '}') {
      if (stack[stack.length - 1] === 0) { stack.pop(); const t = template(i + 1); if (t.open) { stack.push(0); i = t.end; prev = '{'; word = ''; } else value(t.end); continue; }
      stack[stack.length - 1]--;
    }
    if (/[\w$]/.test(c)) word = /[\w$]/.test(s[i - 1] || '') ? word + c : c;
    else if (!/\s/.test(c)) word = '';
    if (!/\s/.test(c)) prev = c;
    i++;
  }
  return { bare: bare.join(''), code: code.join('') };
}
const { bare, code } = strip(src);

// The top-level function or constant each offset is in: the last line at column 0 that declares one.
const tops = [];
for (const m of code.matchAll(/^(?:export )?\(?(?:async )?(?:function\*? |const |let |var )([\w$]+)/gm)) tops.push([m.index, m[1]]);
const topAt = (i) => { let lo = 0, hi = tops.length - 1, at = ''; while (lo <= hi) { const mid = (lo + hi) >> 1; if (tops[mid][0] <= i) { at = tops[mid][1]; lo = mid + 1; } else hi = mid - 1; } return at; };
const lineOf = (i) => src.slice(0, i).split('\n').length;

const off = [];
const rule = (text, re, allowed, what) => {
  for (const m of text.matchAll(re)) {
    const fn = topAt(m.index);
    if (!allowed.has(fn)) off.push(`app.js:${lineOf(m.index)} (in ${fn || 'the top level'}): ${what}: ${src.slice(m.index, m.index + 60).split('\n')[0]}`);
  }
};

// Read by its own key: the record itself is meant (it is written, checked, or gone over as one of `records`).
const READS = new Set(['readKept', 'keptKey', 'holdIfSame', 'pinFront', 'catchUpParts', 'sameOnDevice', 'showKept', 'keepParts', 'bookPagesAt']);
rule(bare, /idb\.get\(\s*'docs',\s*keyOf\(|idb\.get\(\s*isPending\(/g, READS, 'a copy read by its own key (use readKept)');
// Measured or read back by its own key: the record itself is meant (just written, compared, or listed as one).
const SIZES = new Set(['rememberDoc', 'keepParts', 'dropCopy', 'sameOnDevice', 'showKept', 'bookPagesAt']);
rule(bare, /idb\.size\(\s*'docs',\s*keyOf\(|idb\.readable\(\s*'docs',\s*keyOf\(|unreadable\(\s*keyOf\(/g, SIZES, 'a copy measured or read back by its own key (use keptKey)');
// Removed by its own key: a record let go of, or one just written and taken back.
const DELS = new Set(['rememberDoc', 'keepCopy', 'keepParts', 'dropCopy', 'releaseRecord', 'keepSent', 'showKept', 'dropQuiet']);
rule(bare, /idb\.del\(\s*'docs',\s*keyOf\(/g, DELS, 'a copy removed by its own key');
// `kept` is a view: has() and nothing else.
rule(code, /\bkept\s*\.\s*(?!has\b)[\w$]+|\.\.\.\s*kept\b|\bof\s+kept\b|\bkept\s*=(?!=)/g, new Set(['kept']), '`kept` used as a set (it is a view: records are `records`)');
// `records`: only where the records themselves are meant.
const RECORDS = new Set([
  'records', 'holdsNow', 'keptKey',                                  // the view
  'rememberDoc', 'keepCopy', 'keepParts', 'catchUpParts', 'keepSent', 'dropCopy', 'releaseRecord', 'dropQuiet',
  'holdIfSame', 'matesOf', 'loadHeld', 'letGoHold', 'endHolds', 'heldOf',   // holds
  'showKept', 'dropFolder', 'dropTag', 'dropPaths', 'bookRow', 'tabKeepBtn', 'itemActions',   // what removes copies, all at once
  'catchUpArt', 'keptUnder', 'moveNow', 'init', 'secondsHere', 'shownPicker', 'heldGood', 'embeddedArt', 'mateHere', 'bookPagesAt',
]);
rule(code, /\brecords\s*[.[]|\.\.\.\s*records\b|\bof\s+records\b/g, RECORDS, '`records` used where what opens here is meant (use kept.has, readKept)');

if (off.length) { console.log(off.join('\n')); console.log(`FAIL: ${off.length} places read or change the kept copies around the view (hub/test/kept.mjs, at its top)`); process.exit(1); }
console.log('ok    every kept copy is read through readKept or keptKey, and `kept` is only asked');
