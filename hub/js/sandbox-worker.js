// The code sandbox's runner: one worker per run, ended by the page when it is done or out of time (sandbox.js), so an
// endless loop costs a worker and never the reader. It is told once what to run and answers with what happened:
//   in:  { code, tests: [{ expr, want, line }] }, or { wasm, stdin } for a compiled C or C++ program (runProgram)
//   out: { type: 'log', level, text, line }   one per console call, as they happen
//        { type: 'done', value, error, tests: [{ ok, got, want, error, logs }], exit }   (exit: a program's code)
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

// A C or C++ program, compiled to WebAssembly by clang-worker.js, run here under a small WASI of its own: what it
// writes to stdout and stderr comes back line by line as console lines (stderr as errors), stdin is the text given,
// and the exit code is its value. It sees no files, no clock but the time, and no network: every other call answers
// "not supported" (ENOSYS). A trap (an assert that failed, a bad pointer caught by WebAssembly's bounds) is its error.
function runProgram(bytes, input = '') {
  const module = new WebAssembly.Module(bytes);
  let memory = null, exitCode = 0;
  const view = () => new DataView(memory.buffer), mem = () => new Uint8Array(memory.buffer);
  const enc = new TextEncoder(), dec = [new TextDecoder(), new TextDecoder()], partial = ['', ''];
  const stdin = enc.encode(input);
  let readAt = 0;
  const emit = (fd, text, flush) => {
    const k = fd === 2 ? 1 : 0, lines = (partial[k] + text).split('\n');
    partial[k] = flush ? '' : lines.pop();
    for (const l of lines) console[k ? 'error' : 'log'](l);
  };
  class Exit { constructor(code) { this.code = code; } }
  const args = ['program'], argBytes = args.map((a) => enc.encode(a + '\0'));
  const wasi = {
    args_sizes_get: (argc, size) => { view().setUint32(argc, args.length, true); view().setUint32(size, argBytes.reduce((n, b) => n + b.length, 0), true); return 0; },
    args_get: (argv, buf) => { for (const b of argBytes) { view().setUint32(argv, buf, true); argv += 4; mem().set(b, buf); buf += b.length; } return 0; },
    environ_sizes_get: (count, size) => { view().setUint32(count, 0, true); view().setUint32(size, 0, true); return 0; },
    environ_get: () => 0,
    fd_write: (fd, iovs, n, written) => {
      if (fd !== 1 && fd !== 2) return 8;   // EBADF
      let total = 0;
      for (let i = 0; i < n; i++) {
        const ptr = view().getUint32(iovs + i * 8, true), len = view().getUint32(iovs + i * 8 + 4, true);
        emit(fd, dec[fd - 1].decode(mem().subarray(ptr, ptr + len), { stream: true }));
        total += len;
      }
      view().setUint32(written, total, true);
      return 0;
    },
    fd_read: (fd, iovs, n, read) => {
      if (fd !== 0) return 8;
      let total = 0;
      for (let i = 0; i < n && readAt < stdin.length; i++) {
        const ptr = view().getUint32(iovs + i * 8, true), len = view().getUint32(iovs + i * 8 + 4, true);
        const part = stdin.subarray(readAt, readAt + len);
        mem().set(part, ptr); readAt += part.length; total += part.length;
      }
      view().setUint32(read, total, true);
      return 0;
    },
    fd_fdstat_get: (fd, stat) => {
      if (fd > 2) return 8;
      const v = view();
      v.setUint8(stat, 2); v.setUint16(stat + 2, 0, true);   // a character device, no flags
      v.setBigUint64(stat + 8, 0xffffffffn, true); v.setBigUint64(stat + 16, 0xffffffffn, true);
      return 0;
    },
    fd_prestat_get: () => 8, fd_close: () => 0, fd_seek: () => 70,   // ESPIPE
    clock_time_get: (id, precision, out) => { view().setBigUint64(out, BigInt(Math.round((id === 0 ? Date.now() : performance.now()) * 1e6)), true); return 0; },
    clock_res_get: (id, out) => { view().setBigUint64(out, 1000n, true); return 0; },
    random_get: (ptr, len) => { crypto.getRandomValues(mem().subarray(ptr, ptr + len)); return 0; },
    sched_yield: () => 0,
    proc_exit: (code) => { throw new Exit(code); },
  };
  const imports = {};
  for (const { module: from, name, kind } of WebAssembly.Module.imports(module)) {
    if (kind !== 'function') continue;
    (imports[from] ||= {})[name] = (from === 'wasi_snapshot_preview1' && wasi[name]) || (() => 52);   // ENOSYS
  }
  const instance = new WebAssembly.Instance(module, imports);
  memory = instance.exports.memory;
  try { instance.exports._start(); }
  catch (e) { if (e instanceof Exit) exitCode = e.code; else { emit(1, '', true); emit(2, '', true); throw e; } }
  emit(1, '', true); emit(2, '', true);
  return exitCode;
}

self.onmessage = async ({ data }) => {
  self.onmessage = null;   // one run per worker
  if (data.wasm) {
    const done = { type: 'done', value: null, error: null, tests: [], exit: null };
    try { done.exit = runProgram(data.wasm, data.stdin || ''); }
    catch (e) { done.error = { text: clip(e instanceof WebAssembly.RuntimeError ? `The program stopped: ${e.message}` : `${e?.name || 'Error'}: ${e?.message || e}`), line: null }; }
    post(done);
    return;
  }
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
