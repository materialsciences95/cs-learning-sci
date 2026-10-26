// The code sandbox: a block of code from a document (or a whole source file) opened in an editor, run on this device,
// and checked against test cases, with what it printed and what it gave back shown under it. Nothing is sent to the
// server and nothing in the workspace is written: the code runs in a worker of its own (sandbox-worker.js), and what
// is typed is kept on this device only (`store`, under `sandbox:<key>`), so it works with the hub out of reach.
//
// Which blocks: JavaScript (```js, ```javascript, a .js/.mjs/.cjs file). A ```tests block straight after one holds
// its cases, one a line, `call => expected` (both JavaScript expressions; `#` starts a comment line), and is shown as
// the cases rather than as code.
//
// C and C++ (```c, ```cpp, a .c/.cpp file) are compiled on this device by Clang built for WebAssembly
// (clang-worker.js), once it is kept here (keepCompiler: 105 MB, asked for, never fetched on its own), and the program
// runs in the same kind of worker (sandbox-worker.js, runProgram), its stdin the "Input" box. A file of a folder is
// compiled with the files beside it (`files`): every header, and the other .c/.cpp files that have no main of their
// own, so `#include "dyn_array.h"` and the functions behind it are there. Python opens to edit, without running.
//
// TypeScript (```ts, a .ts file) runs as JavaScript once its types are stripped (js/typescript.js, Sucrase: not checked,
// and every line kept where it was, so errors point at the line typed). HTML and CSS (```html, with a ```css and a
// ```js block straight after it if any; a .html or .css file) open as a page's HTML, CSS and JS, drawn in a preview as
// they are typed (openWeb). Its scripts are off until switched on: then the page is drawn by the hub's
// /sandbox-preview.html, which may run them and is a stranger to the reader (an opaque origin).

const RUNS = new Set(['js', 'javascript', 'mjs', 'cjs', 'ts', 'typescript', 'mts', 'cts', 'c', 'cpp', 'c++', 'cc', 'cxx', 'html', 'htm', 'css']);
const COMPILED = new Set(['c', 'cpp']);
const WEB = new Set(['html', 'css']);
const EDITS = { js: 'js', javascript: 'js', mjs: 'js', cjs: 'js', ts: 'ts', typescript: 'ts', mts: 'ts', cts: 'ts', c: 'c', h: 'c', cpp: 'cpp', 'c++': 'cpp', cc: 'cpp', hpp: 'cpp', python: 'python', py: 'python', html: 'html', htm: 'html', css: 'css' };
export const web = (lang) => WEB.has(EDITS[String(lang || '').toLowerCase()]);
export const runnable = (lang) => RUNS.has(String(lang || '').toLowerCase());
export const compiled = (lang) => COMPILED.has(EDITS[String(lang || '').toLowerCase()]);
export const editable = (lang) => !!EDITS[String(lang || '').toLowerCase()];
const TIME = 5000;   // how long a run may take before its worker is ended

const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

// `a(1, 2) => 3` lines: the arrow that splits a case is the last ` => ` at the top level (not inside brackets or a
// string), so an expected value may itself hold an arrow function and a call may hold one too.
export function parseTests(text) {
  const out = [];
  String(text || '').split('\n').forEach((raw, i) => {
    const line = raw.trim();
    if (!line || line.startsWith('#') || line.startsWith('//')) return;
    let depth = 0, quote = null, cut = -1;
    for (let j = 0; j < line.length; j++) {
      const c = line[j];
      if (quote) { if (c === '\\') j++; else if (c === quote) quote = null; continue; }
      if (c === '"' || c === "'" || c === '`') quote = c;
      else if ('([{'.includes(c)) depth++;
      else if (')]}'.includes(c)) depth--;
      else if (depth === 0 && line.startsWith(' => ', j - 1) && c === '=') cut = j;
    }
    if (cut < 0) out.push({ expr: line, want: 'undefined', line: i + 1, bare: true });
    else out.push({ expr: line.slice(0, cut - 1).trim(), want: line.slice(cut + 2).trim(), line: i + 1 });
  });
  return out;
}

// Run `code` (with `tests`, if any) in a fresh worker; `log` is handed each console line as it comes. Resolves with
// the worker's last word, or { timeout: true } when it ran out of time.
export function run(code, tests, log) {
  return new Promise((resolve) => {
    let worker;
    try { worker = new Worker('/js/sandbox-worker.js'); }
    catch (e) { resolve({ error: { text: 'The sandbox could not start here: ' + (e?.message || e) } }); return; }
    const end = (answer) => { clearTimeout(timer); worker.terminate(); resolve(answer); };
    const timer = setTimeout(() => end({ timeout: true }), TIME);
    worker.onmessage = ({ data }) => {
      if (!data || typeof data !== 'object') return;
      if (data.type === 'ready') worker.postMessage({ code, tests });
      else if (data.type === 'log') log?.(data);
      else if (data.type === 'done') end(data);
    };
    worker.onerror = (e) => { e.preventDefault(); end({ error: { text: e.message || 'The sandbox stopped with an error', line: e.lineno || null } }); };
  });
}

// ---- the compiler for C and C++ ----
// Clang's files, as the hub serves them (/vendor/clang/, from @yowasp/clang in package.json), kept in a cache of their
// own named by the version, so a newer compiler is never mixed with an older one's files. sw.js answers for
// /vendor/clang/ from that cache when it holds the file, and from the hub otherwise; it never keeps them by itself.
export const CLANG_VERSION = '22.0.0-git20542-10';   // @yowasp/clang's, exactly (test/sandbox.mjs checks package.json)
export const CLANG_CACHE = 'hub-clang-' + CLANG_VERSION;
export const CLANG_FILES = ['bundle.js', 'llvm.core.wasm', 'llvm.core2.wasm', 'llvm.core3.wasm', 'llvm.core4.wasm', 'llvm-resources.tar'];
export const CLANG_SIZES = [253926, 75532134, 37626, 5458, 787, 29665280];   // their sizes in bytes, at that version (checked as for the version)
const MB = (n) => (n / 1048576).toFixed(n < 10485760 ? 1 : 0) + ' MB';

// Whether every file of the compiler is kept on this device. Read from the cache, not from a note of having kept it.
export async function compilerKept() {
  if (!('caches' in self)) return false;
  try {
    const cache = await caches.open(CLANG_CACHE);
    for (const f of CLANG_FILES) if (!(await cache.match('/vendor/clang/' + f))) return false;
    return true;
  } catch { return false; }
}
// What the browser says of this site's storage: { usage, quota, persisted }, or null where it says nothing.
export async function storageNow() {
  try { const e = await navigator.storage.estimate(); return { usage: e.usage || 0, quota: e.quota || 0, persisted: await navigator.storage.persisted?.() }; } catch { return null; }
}
// Keep the compiler on this device: each file fetched from the hub, put in the cache, then read back from the cache
// and counted, byte for byte, against what the hub said it sent. Only then is it kept; anything less is removed and
// said, with what the browser reports (a quota refusal by name). `progress(done, total)` as the bytes arrive.
export async function keepCompiler(progress) {
  if (!('caches' in self)) throw new Error('this browser keeps nothing for the reader here (the page is not served over HTTPS, or it is a private window)');
  const sizes = CLANG_SIZES;
  const total = sizes.reduce((a, b) => a + b, 0), room = await storageNow();
  if (room && room.quota && room.quota - room.usage < total * 1.05) {
    throw Object.assign(new Error(`no room: the compiler needs ${MB(total)}, and the browser reports ${MB(Math.max(0, room.quota - room.usage))} free for the reader (${MB(room.usage)} used of ${MB(room.quota)})`), { name: 'QuotaExceededError' });
  }
  for (const name of await caches.keys()) if (name.startsWith('hub-clang-') && name !== CLANG_CACHE) await caches.delete(name);   // an older compiler's
  await navigator.storage?.persist?.().catch(() => false);   // asked, so Safari's seven-day eviction spares it; the browser may say no
  const cache = await caches.open(CLANG_CACHE);
  let done = 0;
  try {
    for (let i = 0; i < CLANG_FILES.length; i++) {
      const key = '/vendor/clang/' + CLANG_FILES[i];
      const r = await fetch(key, { cache: 'no-store' }).catch(() => null);
      if (!r) throw new Error('the hub is out of reach: the compiler can only be downloaded from it');
      if (!r.ok) throw new Error(`the hub has no compiler to give (${CLANG_FILES[i]}: ${r.status}); it needs \`npm install\` in hub/ and a restart`);
      if (Number(r.headers.get('content-length') || sizes[i]) !== sizes[i]) throw new Error(`the hub has another version of the compiler than this reader expects (${CLANG_FILES[i]}): reload the reader, then try again`);
      const counted = new Response(r.body.pipeThrough(new TransformStream({ transform(chunk, c) { done += chunk.length; progress?.(done, total); c.enqueue(chunk); } })), { headers: r.headers });
      await cache.put(key, counted);
      // Read back from this device's storage, a piece at a time, and counted.
      const back = await cache.match(key);
      let n = 0;
      if (back) { const reader = back.body.getReader(); for (;;) { const { done: end, value } = await reader.read(); if (end) break; n += value.length; } }
      if (!back || n !== sizes[i]) throw new Error(`${CLANG_FILES[i]} did not read back whole from this device (${n} of ${sizes[i]} bytes)`);
    }
  } catch (e) {
    await caches.delete(CLANG_CACHE).catch(() => {});
    if (e?.name === 'QuotaExceededError') {
      const now = await storageNow();
      throw Object.assign(new Error(`no room left: the browser refused to keep the compiler (${MB(total)})${now ? `; it reports ${MB(now.usage)} used of ${MB(now.quota)}` : ''}`), { name: 'QuotaExceededError' });
    }
    throw e;
  }
  return total;
}
export const dropCompiler = () => caches.delete(CLANG_CACHE);

// One compiler worker while a sandbox is open; ended with it (it holds the compiler, several hundred MB, in memory).
let compiler = null, asked = 0;
const waiting = new Map();
function compile(lang, files, main, progress) {
  if (!compiler) {
    compiler = new Worker('/js/clang-worker.js', { type: 'module' });
    compiler.onmessage = ({ data }) => {
      const w = waiting.get(data.id);
      if (!w) return;
      if (data.progress) { w.progress?.(data.progress.done, data.progress.total); return; }
      waiting.delete(data.id); clearTimeout(w.timer); w.resolve(data);
    };
    compiler.onerror = (e) => { e.preventDefault(); for (const w of waiting.values()) { clearTimeout(w.timer); w.resolve({ ok: false, failed: true, diagnostics: 'The compiler stopped: ' + (e.message || 'an error') }); } waiting.clear(); endCompiler(); };
  }
  const id = ++asked;
  return new Promise((resolve) => {
    // The first compile reads and compiles Clang itself; on a phone that is the slow part.
    const timer = setTimeout(() => { waiting.delete(id); endCompiler(); resolve({ ok: false, failed: true, diagnostics: 'The compiler took more than two minutes and was stopped.' }); }, 120000);
    waiting.set(id, { resolve, progress, timer });
    compiler.postMessage({ id, lang, files, main });
  });
}
const endCompiler = () => { compiler?.terminate(); compiler = null; };

// Run a compiled program (the bytes of its WebAssembly) in a fresh worker, as run() does code.
export function runWasm(wasm, stdin, log) {
  return new Promise((resolve) => {
    let worker;
    try { worker = new Worker('/js/sandbox-worker.js'); }
    catch (e) { resolve({ error: { text: 'The sandbox could not start here: ' + (e?.message || e) } }); return; }
    const end = (answer) => { clearTimeout(timer); worker.terminate(); resolve(answer); };
    const timer = setTimeout(() => end({ timeout: true }), TIME);
    worker.onmessage = ({ data }) => {
      if (!data || typeof data !== 'object') return;
      if (data.type === 'ready') worker.postMessage({ wasm, stdin }, [wasm]);
      else if (data.type === 'log') log?.(data);
      else if (data.type === 'done') end(data);
    };
    worker.onerror = (e) => { e.preventDefault(); end({ error: { text: e.message || 'The program stopped with an error', line: null } }); };
  });
}
// Clang's messages, a line each; `file:line:col: error: …` lines carry where (`at`, in the file named `main` only).
export function diagnostics(text, main) {
  return String(text || '').split('\n').filter((l) => l.trim()).map((l) => {
    const m = l.match(/^([^:\s][^:]*):(\d+):(\d+): (fatal error|error|warning|note): /);
    return { text: l, level: m ? (m[4] === 'warning' ? 'warn' : m[4] === 'note' ? 'info' : 'error') : 'info', at: m && m[1] === main ? Number(m[2]) : null };
  });
}
// What is compiled with a file of a folder: the file, every header beside it, and the other sources that have no
// main of their own. `all` is { name: text } of what is beside it.
export function withNeighbours(main, text, all = {}) {
  const files = { [main]: text };
  for (const [name, body] of Object.entries(all)) {
    if (name === main) continue;
    if (/\.(h|hpp|hh|hxx|inc)$/i.test(name) || (/\.(c|cc|cpp|cxx)$/i.test(name) && !/\bmain\s*\(/.test(body))) files[name] = body;
  }
  return files;
}

let open = null;   // the one sandbox showing: { box, editor, close }

// On a touch screen. The sandbox is kept inside what is in sight above the keyboard: on an iPhone the keyboard does
// not make the page shorter, it covers its foot (the output, the Run of a lesson's cases), and the page is scrolled
// under it to the caret. And while code is typed, a row of the keys a phone's keyboard keeps a layer or two away
// (Tab, brackets, the arrows to move the caret by one) is over it. Nothing is focused as the sandbox opens, so the
// keyboard does not cover half of it at once. `view` gives the editor in use. Returns what undoes it.
const touch = () => matchMedia('(pointer: coarse)').matches;
const KEYS = [['⇥', '  ', 'Tab (two spaces)'], ['←', -1, 'Caret left'], ['→', 1, 'Caret right'], '{', '}', '(', ')', '[', ']', ';', '=', '"', "'", '<', '>', '/', '+', '-', '*', '!', '&', '|', ':', ',', '.'];
function forPhone(box, panel, view) {
  const keys = el('div', 'sbKeys');
  keys.setAttribute('role', 'toolbar');
  keys.setAttribute('aria-label', 'Keys for code');
  for (const k of KEYS) {
    const [label, put, title] = Array.isArray(k) ? k : [k, k, 'Type ' + k];
    const b = el('button', '', label);
    b.type = 'button';
    b.tabIndex = -1;
    b.title = title;
    b.addEventListener('pointerdown', (e) => e.preventDefault());   // the editor keeps the focus, and the keyboard stays up
    b.onclick = () => {
      const v = view();
      if (!v) return;
      if (typeof put === 'number') v.dispatch({ selection: { anchor: Math.max(0, Math.min(v.state.doc.length, v.state.selection.main.head + put)) }, scrollIntoView: true });
      else v.dispatch(v.state.replaceSelection(put), { scrollIntoView: true });
      v.focus();
    };
    keys.append(b);
  }
  panel.append(keys);
  const typing = () => requestAnimationFrame(() => box.classList.toggle('sbTyping', !!document.activeElement?.closest?.('.sbPanel .cm-editor')));
  panel.addEventListener('focusin', typing);
  panel.addEventListener('focusout', typing);
  const vv = window.visualViewport;
  const fit = () => {
    const up = innerHeight - vv.height > 120;   // the keyboard (a pinch's zoom is refused by the page's viewport)
    box.classList.toggle('sbKb', up);
    box.style.top = up ? vv.offsetTop + 'px' : '';
    box.style.height = up ? vv.height + 'px' : '';
  };
  vv?.addEventListener('resize', fit);
  vv?.addEventListener('scroll', fit);
  return () => { vv?.removeEventListener('resize', fit); vv?.removeEventListener('scroll', fit); };
}

// Open the sandbox over the reader. `key` names what is typed on this device (a document's path and the block's
// place in it); `source` says where the code came from, shown at the top.
// `file` is the name a whole file goes by (its compile errors are placed by it); `files`, for a file of a folder, an
// async function giving { name: text } of the files beside it.
export async function openSandbox({ code, lang = 'js', tests = '', title = 'Sandbox', key, source = '', store, file = '', files = null, parts = null }) {
  open?.close();
  if (web(lang)) return openWeb({ code, lang, title, key, source, store, files, parts });
  const { makeEditor } = await import('/js/codemirror.js');
  const ts = EDITS[String(lang).toLowerCase()] === 'ts';
  const kind = EDITS[String(lang).toLowerCase()] || 'js', runs = runnable(lang), native = COMPILED.has(kind);
  const main = file || (kind === 'cpp' ? 'main.cpp' : 'main.c');
  if (native) tests = '';   // C and C++ take input instead of cases
  const saved = (key && store?.get('sandbox:' + key)) || null;
  const box = el('div', 'sandbox'), panel = el('div', 'sbPanel');
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-modal', 'true');
  box.setAttribute('aria-label', 'Code sandbox: ' + title);
  const head = el('div', 'sbHead'), name = el('div', 'sbTitle', title);
  if (source) name.append(el('small', '', source));
  const runBtn = el('button', 'sbRun', tests ? 'Run tests' : 'Run'), plainBtn = el('button', 'sbPlain', 'Run'), reset = el('button', 'sbReset', 'Reset'), shut = el('button', 'sbClose', '×');
  for (const b of [runBtn, plainBtn, reset, shut]) b.type = 'button';
  runBtn.title = 'Run the code' + (tests ? ' against the test cases' : '') + ' (Ctrl+Enter or ⌘+Enter)';
  plainBtn.title = 'Run the code alone, without the test cases';
  reset.title = 'Put back the code as it is in the document (what you typed is let go)';
  shut.title = 'Close the sandbox (Escape)';
  shut.setAttribute('aria-label', 'Close the sandbox');
  head.append(name);
  if (runs) { head.append(runBtn); if (tests) head.append(plainBtn); }
  head.append(reset, shut);
  const edit = el('div', 'sbEdit');
  const testsLabel = el('div', 'sbLabel sbInLabel', 'Test cases'), testsBox = el('textarea', 'sbTests');
  testsBox.spellcheck = false;
  testsBox.setAttribute('autocapitalize', 'off');
  testsBox.setAttribute('autocorrect', 'off');
  testsBox.placeholder = native ? 'What the program reads from stdin (scanf, getchar, std::cin)' : 'One a line: call => expected   e.g.  twoSum([2, 7, 11, 15], 9) => [0, 1]';
  if (native) testsLabel.textContent = 'Input';
  testsBox.value = (native ? saved?.stdin : saved?.tests) ?? tests;
  testsBox.rows = Math.min(8, Math.max(2, testsBox.value.split('\n').length));
  const outLabel = el('div', 'sbLabel sbOutLabel', 'Output'), out = el('div', 'sbOut');
  out.setAttribute('role', 'log');
  out.setAttribute('aria-live', 'polite');
  out.append(el('div', 'sbHint', native ? 'Press Run. It is compiled here, then run: the compiler\'s errors and warnings, what the program prints, and its exit code show here.'
    : runs ? 'Press Run. console.log lines, the value the code ends with, errors and each test case show here.'
    : `${lang.toUpperCase()} opens here to read and edit; running it is not in the sandbox yet (JavaScript, C and C++ are).`));
  panel.append(head, edit);
  if (runs) panel.append(testsLabel, testsBox, outLabel, out);
  else panel.append(out);
  box.append(panel);
  document.body.append(box);

  const keep = () => { if (key && store) store.set('sandbox:' + key, { code: editor.text, [native ? 'stdin' : 'tests']: testsBox.value, ts: new Date().toISOString() }); };
  let typing = 0;
  const later = () => { clearTimeout(typing); typing = setTimeout(keep, 400); };
  const editor = makeEditor(edit, { doc: saved?.code ?? code, lang: kind, run: () => runs && (native ? goNative() : go(!!testsBox.value.trim())), change: later, hint: 'Write code here' });
  testsBox.oninput = later;
  const unfit = forPhone(box, panel, () => editor.view);

  const line = (cls, text, at) => {
    const row = el('div', 'sbLine ' + cls, text);
    if (at) { const n = el('button', 'sbAt', 'line ' + at); n.type = 'button'; n.title = 'Go to line ' + at; n.onclick = () => goTo(at); row.prepend(n); }
    out.append(row);
    return row;
  };
  const goTo = (n) => {
    const doc = editor.view.state.doc;
    if (n < 1 || n > doc.lines) return;
    const l = doc.line(n);
    editor.view.dispatch({ selection: { anchor: l.from, head: l.to }, scrollIntoView: true });
    editor.focus();
  };
  let busy = false;
  async function go(withTests) {
    if (busy) return;
    busy = true;
    runBtn.disabled = plainBtn.disabled = true;
    keep();
    const cases = withTests ? parseTests(testsBox.value) : [];
    out.replaceChildren();
    const started = performance.now();
    let source = editor.text;
    if (ts) {
      try { source = (await import('/js/typescript.js')).stripTypes(source); }
      catch (e) { const at = e?.loc?.line ?? (String(e?.message).match(/\((\d+):\d+\)/) || [])[1]; line('error', 'TypeScript: ' + String(e?.message || e).replace(/\s*\(\d+:\d+\)$/, ''), at ? Number(at) : null); busy = false; runBtn.disabled = plainBtn.disabled = false; return; }
    }
    const answer = await run(source, cases, (l) => line('log ' + l.level, l.text, l.line));
    const took = Math.round(performance.now() - started);
    if (answer.timeout) line('error', `Stopped after ${TIME / 1000} seconds: the code was still running (an endless loop, or a wait that never ends).`);
    if (answer.error) line('error', answer.error.text, answer.error.line);
    if (answer.value != null) line('value', answer.value).prepend(el('span', 'sbArrow', '← '));
    if (answer.tests?.length) {
      answer.tests.forEach((t, i) => { if (cases[i].bare) t.ok = !t.error; });   // a call with no expected value passes if it does not throw
      const passed = answer.tests.filter((t) => t.ok).length;
      const sum = line('sum ' + (passed === answer.tests.length ? 'pass' : 'fail'), `${passed} of ${answer.tests.length} test cases passed`);
      out.prepend(sum);
      answer.tests.forEach((t, i) => {
        const c = cases[i], row = el('div', 'sbCase ' + (t.ok ? 'pass' : 'fail'));
        row.append(el('div', 'sbCall', (t.ok ? '✓ ' : '✗ ') + c.expr));
        if (t.error) row.append(el('div', 'sbGot err', t.error));
        else if (c.bare) row.append(el('div', 'sbGot', '← ' + t.got));
        else {
          row.append(el('div', 'sbGot', 'got       ' + t.got));
          if (!t.ok) row.append(el('div', 'sbWant', 'expected  ' + t.want));
        }
        for (const l of t.logs) row.append(el('div', 'sbLine log ' + l.level, l.text));
        out.append(row);
      });
    }
    if (!out.childElementCount) line('hint', 'Done: nothing was printed, and the code ended with no value.');
    out.append(el('div', 'sbTook', `${took} ms`));
    busy = false;
    runBtn.disabled = plainBtn.disabled = false;
  }
  // C and C++: compile (the compiler kept first, when asked), then run what it made.
  const offerCompiler = async () => {
    const room = await storageNow(), row = el('div', 'sbKeep');
    row.append(el('p', '', 'C and C++ are compiled on this device, by Clang. It is kept here once downloaded from the hub: about 105 MB, then it works with the hub out of reach.'
      + (room?.quota ? ` The browser reports ${MB(Math.max(0, room.quota - room.usage))} free for the reader.` : '')));
    const get = el('button', 'sbGet', 'Download C and C++ to this device');
    get.type = 'button';
    const said = el('p', 'sbSaid');
    get.onclick = async () => {
      get.disabled = true;
      said.textContent = 'Asking the hub…';
      try {
        const total = await keepCompiler((d, t) => { said.textContent = `Downloading: ${MB(d)} of ${MB(t)}`; });
        said.textContent = `Kept on this device, and read back whole (${MB(total)}). Compiling…`;
        goNative();
      } catch (e) {
        said.textContent = 'Not kept: ' + (e?.message || e);
        said.classList.add('err');
        get.disabled = false;
      }
    };
    row.append(get, said);
    out.replaceChildren(row);
  };
  async function goNative() {
    if (busy) return;
    keep();
    if (!(await compilerKept())) { await offerCompiler(); return; }
    busy = true;
    runBtn.disabled = true;
    out.replaceChildren();
    const status = line('hint', 'Compiling…');
    let beside = {};
    try { beside = files ? await files() : {}; } catch { beside = {}; }
    const set = withNeighbours(main, editor.text, beside);
    const c = await compile(kind, set, main, (d, t) => { status.textContent = `Reading the compiler: ${Math.round(100 * d / t)}%`; });
    status.remove();
    const more = Object.keys(set).filter((n) => n !== main);
    if (more.length) line('hint', 'With ' + more.join(', '));
    for (const d of diagnostics(c.diagnostics, main)) line('log ' + d.level, d.text, d.at);
    if (c.ok) {
      line('hint', `Compiled in ${c.ms} ms. Running…`);
      const started = performance.now();
      const answer = await runWasm(c.wasm, testsBox.value, (l) => line('log ' + l.level, l.text));
      if (answer.timeout) line('error', `Stopped after ${TIME / 1000} seconds: the program was still running (an endless loop, or waiting for input that is not there).`);
      if (answer.error) line('error', answer.error.text);
      if (answer.exit != null) line(answer.exit === 0 ? 'value' : 'error', `exited with code ${answer.exit}`);
      out.append(el('div', 'sbTook', `${Math.round(performance.now() - started)} ms`));
    } else if (!c.diagnostics) line('error', 'The compiler failed and said nothing.');
    busy = false;
    runBtn.disabled = false;
  }
  runBtn.onclick = () => (native ? goNative() : go(!!testsBox.value.trim()));
  plainBtn.onclick = () => go(false);
  reset.onclick = () => { editor.text = code; testsBox.value = tests; if (key && store) store.set('sandbox:' + key, null); out.replaceChildren(); };
  const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); close(); } };
  document.addEventListener('keydown', onKey, true);
  function close() {
    keep();
    document.removeEventListener('keydown', onKey, true);
    unfit();
    editor.destroy();
    endCompiler();
    box.remove();
    open = null;
  }
  shut.onclick = close;
  box.addEventListener('click', (e) => { if (e.target === box) close(); });
  open = { box, editor, close };
  if (!touch()) editor.focus();
  return open;
}

// ---- HTML and CSS: a page and its preview ----
// What a page is made of in the sandbox: its HTML, its CSS and its script, each in an editor of its own (tabs), drawn
// together in a preview as they are typed. A file's own <link rel="stylesheet" href="x.css"> and <script src="x.js">
// that name a file beside it (`files`) are drawn with that file's text in their place; nothing is fetched by the page.
const SAMPLE = '<h1>A heading</h1>\n<p>A paragraph, with <a href="#">a link</a> and <em>emphasis</em>.</p>\n<ul>\n  <li>One</li>\n  <li>Two</li>\n</ul>\n<button>A button</button>\n';
// The console of a page with its scripts on, sent to the reader: put first in the page, before anything of its own.
const CATCH = '<script>(function () { var post = function (level, args) { try { parent.postMessage({ sbLog: { level: level, text: Array.prototype.map.call(args, function (a) { try { return typeof a === "string" ? a : JSON.stringify(a); } catch (e) { return String(a); } }).join(" ") } }, "*"); } catch (e) {} };'
  + ' ["log", "info", "warn", "error"].forEach(function (l) { var was = console[l]; console[l] = function () { post(l, arguments); was.apply(console, arguments); }; });'
  + ' addEventListener("error", function (e) { post("error", [e.message + (e.lineno ? " (line " + e.lineno + ")" : "")]); }); })();</script>';
const near = (files, name) => {
  if (!files || /^([a-z][a-z0-9+.-]*:|\/|#)/i.test(name)) return null;   // a site, the server's root or a place in the page: left alone
  const clean = name.split(/[?#]/)[0].replace(/^\.\//, '');
  return Object.prototype.hasOwnProperty.call(files, clean) ? files[clean] : null;
};
// The page drawn: `scripts` false leaves every script out (the frame forbids them anyway).
export function buildPage({ html = '', css = '', js = '' }, files = null, scripts = false) {
  let page = html.replace(/<link\b[^>]*\brel\s*=\s*["']?stylesheet["']?[^>]*>/gi, (tag) => {
    const href = (tag.match(/\bhref\s*=\s*["']([^"']+)["']/i) || [])[1], text = href && near(files, href);
    return text != null ? `<style>\n${text}\n</style>` : tag;
  });
  page = page.replace(/<script\b([^>]*)\bsrc\s*=\s*["']([^"']+)["']([^>]*)>\s*<\/script>/gi, (tag, a, src) => {
    const text = near(files, src);
    return text != null ? `<script${a.replace(/\btype\s*=\s*["']module["']/i, '')}>\n${text}\n</script>` : tag;
  });
  if (!scripts) page = page.replace(/<script\b[\s\S]*?<\/script>/gi, '');
  const style = css.trim() ? `<style>\n${css}\n</style>` : '';
  const script = scripts && js.trim() ? `<script>\n${js}\n</script>` : '';
  const head = (scripts ? CATCH : '') + style;
  if (/<head[^>]*>/i.test(page)) page = page.replace(/<head[^>]*>/i, (m) => m + head);
  else if (/<html[^>]*>/i.test(page)) page = page.replace(/<html[^>]*>/i, (m) => m + '<head>' + head + '</head>');
  else page = `<!doctype html><html><head><meta charset="utf-8">${head}</head><body>\n${page}\n</body></html>`;
  return /<\/body>/i.test(page) ? page.replace(/<\/body>(?![\s\S]*<\/body>)/i, script + '</body>') : page + script;
}

async function openWeb({ code, lang, title, key, source, store, files, parts }) {
  const { makeEditor } = await import('/js/codemirror.js');
  const kind = EDITS[String(lang).toLowerCase()];
  // What it starts from: the block or file opened, and the blocks that came with it (`parts`: { css, js }).
  const start = { html: kind === 'html' ? code : SAMPLE, css: kind === 'css' ? code : parts?.css || '', js: parts?.js || '' };
  const saved = (key && store?.get('sandbox:' + key)) || null;
  let beside = {};
  try { beside = files ? await files() : {}; } catch { beside = {}; }
  const box = el('div', 'sandbox'), panel = el('div', 'sbPanel sbWeb');
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-modal', 'true');
  box.setAttribute('aria-label', 'Code sandbox: ' + title);
  const head = el('div', 'sbHead'), name = el('div', 'sbTitle', title);
  if (source) name.append(el('small', '', source));
  const reset = el('button', 'sbReset', 'Reset'), shut = el('button', 'sbClose', '×');
  for (const b of [reset, shut]) b.type = 'button';
  reset.title = 'Put back the page as it is in the document (what you typed is let go)';
  shut.title = 'Close the sandbox (Escape)';
  shut.setAttribute('aria-label', 'Close the sandbox');
  head.append(name, reset, shut);
  const tabs = el('div', 'sbTabs');
  tabs.setAttribute('role', 'tablist');
  const edit = el('div', 'sbEdit');
  const bar = el('label', 'sbScripts'), toggle = el('input');
  toggle.type = 'checkbox';
  toggle.checked = !!saved?.scripts;
  bar.append(toggle, document.createTextNode(' run its scripts'));
  bar.title = 'Off, the page is drawn without any script. On, its scripts run, apart from the reader; on a phone, a script that never ends can still freeze the reader until it is closed.';
  const previewLabel = el('div', 'sbLabel', 'Preview'), frameBox = el('div', 'sbPreview'), logs = el('div', 'sbOut sbLogs');
  logs.setAttribute('role', 'log');
  logs.hidden = true;
  const row = el('div', 'sbPreviewHead');
  row.append(previewLabel, bar);
  panel.append(head, tabs, edit, row, frameBox, logs);
  box.append(panel);
  document.body.append(box);

  const editors = {};
  const keep = () => { if (key && store) store.set('sandbox:' + key, { html: editors.html.text, css: editors.css.text, js: editors.js.text, scripts: toggle.checked, ts: new Date().toISOString() }); };
  let typing = 0, drawing = 0;
  const later = () => { clearTimeout(typing); typing = setTimeout(keep, 400); clearTimeout(drawing); drawing = setTimeout(draw, 350); };
  for (const part of ['html', 'css', 'js']) {
    const pane = el('div', 'sbPart');
    pane.hidden = part !== kind;
    edit.append(pane);
    editors[part] = makeEditor(pane, { doc: saved?.[part] ?? start[part], lang: part, change: later, hint: part === 'js' ? 'A script for the page (it runs when its scripts are on)' : 'Write ' + part.toUpperCase() + ' here' });
    editors[part].pane = pane;
    const t = el('button', 'sbTab', part.toUpperCase());
    t.type = 'button';
    t.setAttribute('role', 'tab');
    t.setAttribute('aria-selected', String(part === kind));
    t.onclick = () => {
      for (const p of Object.keys(editors)) { editors[p].pane.hidden = p !== part; }
      for (const b of tabs.children) b.setAttribute('aria-selected', String(b === t));
      if (!touch()) editors[part].focus();
    };
    tabs.append(t);
  }

  // The preview. Scripts off: the page as the frame's own document, in a frame that may run nothing. Scripts on: the
  // hub's /sandbox-preview.html, sent with a policy that makes it a stranger to the reader and lets its inline scripts
  // run; it is handed the page once loaded. A fresh frame each time, so nothing of the last draw is left running.
  let frame = null;
  const onMessage = (e) => {
    if (!frame || e.source !== frame.contentWindow || !e.data || typeof e.data !== 'object' || !e.data.sbLog) return;
    const { level, text } = e.data.sbLog;
    logs.hidden = false;
    if (logs.childElementCount > 500) return;
    logs.append(el('div', 'sbLine log ' + (['log', 'info', 'warn', 'error'].includes(level) ? level : 'log'), String(text).slice(0, 4000)));
    logs.scrollTop = logs.scrollHeight;
  };
  addEventListener('message', onMessage);
  function draw() {
    const page = buildPage({ html: editors.html.text, css: editors.css.text, js: editors.js.text }, beside, toggle.checked);
    const next = el('iframe', 'sbFrame');
    next.title = 'Preview of the page';
    logs.replaceChildren();
    logs.hidden = true;
    if (toggle.checked) {
      // allow-same-origin on the frame lets the service worker hand it over with the hub out of reach; the page's own
      // policy (`sandbox allow-scripts allow-modals`, server-cpp/src/hub.cpp) is what keeps it a stranger.
      next.setAttribute('sandbox', 'allow-scripts allow-modals allow-same-origin');
      next.addEventListener('load', () => next.contentWindow?.postMessage({ html: page }, '*'), { once: true });
      next.src = '/sandbox-preview.html';
    } else {
      next.setAttribute('sandbox', '');
      next.srcdoc = page;
    }
    frame?.remove();
    frame = next;
    frameBox.append(next);
  }
  const unfit = forPhone(box, panel, () => Object.values(editors).find((e) => !e.pane.hidden)?.view);
  toggle.onchange = () => { keep(); draw(); };
  reset.onclick = () => { for (const p of Object.keys(editors)) editors[p].text = start[p]; if (key && store) store.set('sandbox:' + key, null); draw(); };
  const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); close(); } };
  document.addEventListener('keydown', onKey, true);
  function close() {
    keep();
    clearTimeout(drawing);
    removeEventListener('message', onMessage);
    unfit();
    document.removeEventListener('keydown', onKey, true);
    for (const e of Object.values(editors)) e.destroy();
    box.remove();
    open = null;
  }
  shut.onclick = close;
  box.addEventListener('click', (e) => { if (e.target === box) close(); });
  draw();
  open = { box, editor: editors[kind], editors, close, frame: () => frame };
  if (!touch()) editors[kind].focus();
  return open;
}
