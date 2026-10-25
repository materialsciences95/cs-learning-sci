// The code sandbox: a block of code from a document (or a whole source file) opened in an editor, run on this device,
// and checked against test cases, with what it printed and what it gave back shown under it. Nothing is sent to the
// server and nothing in the workspace is written: the code runs in a worker of its own (sandbox-worker.js), and what
// is typed is kept on this device only (`store`, under `sandbox:<key>`), so it works with the hub out of reach.
//
// Which blocks: JavaScript (```js, ```javascript, a .js/.mjs/.cjs file). A ```tests block straight after one holds
// its cases, one a line, `call => expected` (both JavaScript expressions; `#` starts a comment line), and is shown as
// the cases rather than as code. Other languages open in the editor but do not run yet (TODO.md, the code sandbox).

const RUNS = new Set(['js', 'javascript', 'mjs', 'cjs']);
const EDITS = { js: 'js', javascript: 'js', mjs: 'js', cjs: 'js', c: 'c', h: 'c', cpp: 'cpp', 'c++': 'cpp', cc: 'cpp', hpp: 'cpp', python: 'python', py: 'python' };
export const runnable = (lang) => RUNS.has(String(lang || '').toLowerCase());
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

let open = null;   // the one sandbox showing: { box, editor, close }

// Open the sandbox over the reader. `key` names what is typed on this device (a document's path and the block's
// place in it); `source` says where the code came from, shown at the top.
export async function openSandbox({ code, lang = 'js', tests = '', title = 'Sandbox', key, source = '', store }) {
  open?.close();
  const { makeEditor } = await import('/js/codemirror.js');
  const kind = EDITS[String(lang).toLowerCase()] || 'js', runs = runnable(lang);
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
  const testsLabel = el('div', 'sbLabel', 'Test cases'), testsBox = el('textarea', 'sbTests');
  testsBox.spellcheck = false;
  testsBox.setAttribute('autocapitalize', 'off');
  testsBox.setAttribute('autocorrect', 'off');
  testsBox.placeholder = 'One a line: call => expected   e.g.  twoSum([2, 7, 11, 15], 9) => [0, 1]';
  testsBox.value = saved?.tests ?? tests;
  testsBox.rows = Math.min(8, Math.max(2, testsBox.value.split('\n').length));
  const outLabel = el('div', 'sbLabel', 'Output'), out = el('div', 'sbOut');
  out.setAttribute('role', 'log');
  out.setAttribute('aria-live', 'polite');
  out.append(el('div', 'sbHint', runs ? 'Press Run. console.log lines, the value the code ends with, errors and each test case show here.'
    : `${lang.toUpperCase()} opens here to read and edit; running it is not in the sandbox yet (JavaScript is).`));
  panel.append(head, edit);
  if (runs) panel.append(testsLabel, testsBox, outLabel, out);
  else panel.append(out);
  box.append(panel);
  document.body.append(box);

  const keep = () => { if (key && store) store.set('sandbox:' + key, { code: editor.text, tests: testsBox.value, ts: new Date().toISOString() }); };
  let typing = 0;
  const later = () => { clearTimeout(typing); typing = setTimeout(keep, 400); };
  const editor = makeEditor(edit, { doc: saved?.code ?? code, lang: kind, run: () => runs && go(!!testsBox.value.trim()), change: later, hint: 'Write code here' });
  testsBox.oninput = later;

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
    const answer = await run(editor.text, cases, (l) => line('log ' + l.level, l.text, l.line));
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
  runBtn.onclick = () => go(!!testsBox.value.trim());
  plainBtn.onclick = () => go(false);
  reset.onclick = () => { editor.text = code; testsBox.value = tests; if (key && store) store.set('sandbox:' + key, null); out.replaceChildren(); };
  const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); close(); } };
  document.addEventListener('keydown', onKey, true);
  function close() {
    keep();
    document.removeEventListener('keydown', onKey, true);
    editor.destroy();
    box.remove();
    open = null;
  }
  shut.onclick = close;
  box.addEventListener('click', (e) => { if (e.target === box) close(); });
  open = { box, editor, close };
  editor.focus();
  return open;
}
