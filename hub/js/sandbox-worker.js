// The code sandbox's runner: one worker per run, ended by the page when it is done or out of time (sandbox.js), so an
// endless loop costs a worker and never the reader. It is told once what to run and answers with what happened:
//   in:  { code, tests: [{ expr, want, line }] }
//   out: { type: 'log', level, text, line }   one per console call, as they happen
//        { type: 'done', value, error, tests: [{ ok, got, want, error, logs }] }
// Everything that crosses back is text made here (formatted by show), so the page never treats code's output as markup.
//
// The server sends this file with `default-src 'none'; script-src 'unsafe-eval'` (REVIEW.md, the code sandbox): eval
// runs the code, and nothing can be fetched, imported or connected to. What a content policy does not cover, the
// worker's own storage (IndexedDB and the Cache API are the reader's: the kept copies), is taken out of reach below,
// from the prototypes, before any code runs: once deleted there, nothing in this worker can find them again.
'use strict';
const post = self.postMessage.bind(self);
for (const proto of [self, Object.getPrototypeOf(self), WorkerGlobalScope.prototype]) {
  for (const name of ['indexedDB', 'caches', 'fetch', 'importScripts', 'Worker', 'SharedWorker', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'BroadcastChannel', 'cookieStore']) {
    try { delete proto[name]; } catch {}
  }
}
try { delete Object.getPrototypeOf(navigator).storage; } catch {}
try { delete WorkerNavigator.prototype.storage; } catch {}
try { delete WorkerNavigator.prototype.serviceWorker; } catch {}

const MAX_LOGS = 500, MAX_TEXT = 4000;

// A value as text, as a console would show it: strings quoted inside a structure and bare at the top, arrays and
// objects opened four levels deep, and a cycle named rather than followed.
function show(v, top = true, depth = 0, seen = new Set()) {
  if (typeof v === 'string') return top ? v : JSON.stringify(v);
  if (v === null || typeof v !== 'object' && typeof v !== 'function') return typeof v === 'bigint' ? v + 'n' : typeof v === 'symbol' ? v.toString() : String(v);
  if (typeof v === 'function') return `ƒ ${v.name || '(anonymous)'}()`;
  if (seen.has(v)) return '[Circular]';
  if (v instanceof Error) return `${v.name}: ${v.message}`;
  if (v instanceof Date) return isNaN(v) ? 'Invalid Date' : v.toISOString();
  if (v instanceof RegExp) return String(v);
  if (depth > 3) return Array.isArray(v) ? '[Array]' : '[Object]';
  seen.add(v);
  const inner = (x) => show(x, false, depth + 1, seen), cut = (list, n) => list.length > n ? [...list.slice(0, n), `… ${list.length - n} more`] : list;
  let out;
  if (Array.isArray(v) || ArrayBuffer.isView(v)) out = `[${cut(Array.from(v, inner), 100).join(', ')}]`;
  else if (v instanceof Map) out = `Map(${v.size}) {${cut([...v].map(([k, x]) => `${inner(k)} => ${inner(x)}`), 50).join(', ')}}`;
  else if (v instanceof Set) out = `Set(${v.size}) {${cut([...v].map(inner), 50).join(', ')}}`;
  else if (typeof v.then === 'function') out = 'Promise {…}';
  else {
    const name = v.constructor && v.constructor !== Object && v.constructor.name ? v.constructor.name + ' ' : '';
    const keys = Object.keys(v);
    out = keys.length ? `${name}{ ${cut(keys.map((k) => `${/^[A-Za-z_$][\w$]*$/.test(k) ? k : JSON.stringify(k)}: ${inner(v[k])}`), 50).join(', ')} }` : `${name}{}`;
  }
  seen.delete(v);
  return out;
}
const clip = (s) => s.length > MAX_TEXT ? s.slice(0, MAX_TEXT) + ` … (${s.length - MAX_TEXT} more characters)` : s;

// Equal as data: the same primitive (NaN equal to itself), or arrays, maps, sets and plain objects with equal parts.
function same(a, b) {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return a === b;
  if (Array.isArray(a) !== Array.isArray(b) || Object.getPrototypeOf(a) !== Object.getPrototypeOf(b)) return false;
  if (a instanceof Map) return a.size === b.size && [...a].every(([k, v]) => b.has(k) && same(v, b.get(k)));
  if (a instanceof Set) return a.size === b.size && [...a].every((v) => b.has(v) || [...b].some((w) => same(v, w)));
  if (a instanceof Date) return +a === +b;
  const ka = Object.keys(a), kb = Object.keys(b);
  return ka.length === kb.length && ka.every((k) => Object.prototype.hasOwnProperty.call(b, k) && same(a[k], b[k]));
}

// The line in the user's code an error or a console call came from: the code is evaluated under the name
// sandbox-code.js (its sourceURL), so a stack names it, with its line, in Chrome, Safari and Firefox alike.
const FILE = 'sandbox-code.js';
const lineIn = (stack, skip = 0) => {
  const hits = [...String(stack || '').matchAll(/sandbox-code\.js:(\d+)(?::\d+)?/g)];
  return hits.length > skip ? Number(hits[skip][1]) : null;
};
const errorOf = (e) => ({ text: clip(e instanceof Error ? `${e.name}: ${e.message}` : 'Uncaught ' + show(e, false)), line: e instanceof Error ? lineIn(e.stack) : null });

let logs = 0, sink = null;   // sink: a test's own list while one runs
for (const level of ['log', 'info', 'warn', 'error', 'debug']) {
  console[level] = (...args) => {
    if (++logs > MAX_LOGS) { if (logs === MAX_LOGS + 1) post({ type: 'log', level: 'warn', text: `(more than ${MAX_LOGS} lines: the rest are not shown)` }); return; }
    const entry = { type: 'log', level, text: clip(args.map((a) => show(a)).join(' ')), line: lineIn(new Error().stack) };
    if (sink) sink.push(entry); else post(entry);
  };
}
console.table = console.dir = console.log;

const settle = async (v) => (v && typeof v.then === 'function' ? await v : v);

self.onmessage = async ({ data }) => {
  self.onmessage = null;   // one run per worker
  const { code, tests = [] } = data;
  const done = { type: 'done', value: null, error: null, tests: [] };
  try {
    if (!tests.length) {
      // A plain run: the value of the code's last statement, as a console shows it. A `return` at the top (code
      // written as a function's body) is run as one, so its value is what is shown.
      let value;
      try { value = (0, eval)(code + `\n//# sourceURL=${FILE}`); }
      catch (e) {
        if (!(e instanceof SyntaxError) || !/return/i.test(e.message)) throw e;
        value = (0, eval)(`(function(){${code}\n})()\n//# sourceURL=${FILE}`);
      }
      value = await settle(value);
      if (value !== undefined) done.value = clip(show(value, false));
    } else {
      // Tests: the code and every case evaluated together, so a `const` or `class` at the top is in reach of the
      // cases. Each case is a pair of functions, run in turn: one error does not stop the rest.
      const cases = tests.map((t) => `[() => (${t.expr}\n), () => (${t.want}\n)]`).join(',\n');
      const pairs = (0, eval)(`${code}\n;[${cases}]\n//# sourceURL=${FILE}`);
      for (const [got, want] of pairs) {
        const row = { ok: false, got: null, want: null, error: null, logs: [] };
        sink = row.logs;
        try {
          const w = await settle(want());
          row.want = clip(show(w, false));
          const g = await settle(got());
          row.got = clip(show(g, false));
          row.ok = same(g, w);
        } catch (e) { row.error = errorOf(e).text; }
        sink = null;
        done.tests.push(row);
      }
    }
  } catch (e) { sink = null; done.error = errorOf(e); }
  post(done);
};
self.addEventListener('unhandledrejection', (e) => { e.preventDefault?.(); post({ type: 'log', level: 'error', text: 'Uncaught (in promise) ' + errorOf(e.reason).text, line: errorOf(e.reason).line }); });
post({ type: 'ready' });
