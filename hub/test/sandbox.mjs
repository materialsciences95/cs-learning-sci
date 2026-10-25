// The code sandbox (js/sandbox.js, js/sandbox-worker.js, js/codemirror.js), in a browser, without the hub's server: a
// small server here sends the page's modules with the policies hubd sends them with (the reader's for the page, and
// for the runner `default-src 'none'; script-src 'unsafe-eval'`, server-cpp/src/hub.cpp), so what is checked is what
// the browser does under those. hubd's own answer for the runner is checked by test/contract.sh.
//   node test/sandbox.mjs        (needs a Chrome, Edge or Chromium; HUB_TEST_BROWSER=<path> names one)
import { chromium } from 'playwright-core';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const HUB = fileURLToPath(new URL('..', import.meta.url));
const PAGE_CSP = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; worker-src 'self'; frame-ancestors 'none'; object-src 'none'";
const WORKER_CSP = "default-src 'none'; script-src 'unsafe-eval' 'wasm-unsafe-eval'";
const CLANG_CSP = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'";
const CLANG_TYPES = { 'bundle.js': 'text/javascript', 'llvm.core.wasm': 'application/wasm', 'llvm.core2.wasm': 'application/wasm', 'llvm.core3.wasm': 'application/wasm', 'llvm.core4.wasm': 'application/wasm', 'llvm-resources.tar': 'application/x-tar' };
const DATA_CSP = "default-src 'none'; sandbox; frame-ancestors 'none'";
const PAGE = `<!doctype html><html><head><meta charset="utf-8"><title>sandbox test</title><link rel="stylesheet" href="/test.css"></head>
<body data-theme><script type="module" src="/test-page.js"></script></body></html>`;
// The page's test module: the sandbox's parts, put where the test can reach them.
const PAGE_JS = `import * as sb from '/js/sandbox.js';
const kept = new Map();
window.sb = sb; window.store = { get: (k) => kept.get(k) ?? null, set: (k, v) => kept.set(k, v) };
window.ready = true;`;

const served = [];   // the compiler's files, as asked for
const server = createServer(async (req, res) => {
  const path = new URL(req.url, 'http://x').pathname;
  try {
    if (path === '/') { res.writeHead(200, { 'content-type': 'text/html', 'content-security-policy': PAGE_CSP }); return res.end(PAGE); }
    if (path === '/test-page.js') { res.writeHead(200, { 'content-type': 'text/javascript', 'content-security-policy': DATA_CSP }); return res.end(PAGE_JS); }
    if (path === '/test.css') {
      // The reader's own style sheet: the colour tokens and the sandbox's rules, out of index.html.
      const html = await readFile(HUB + 'index.html', 'utf8');
      res.writeHead(200, { 'content-type': 'text/css' });
      return res.end(html.slice(html.indexOf('<style>') + 7, html.indexOf('</style>')));
    }
    if (/^\/js\/[a-z0-9-]+\.js$/.test(path)) {
      const body = await readFile(HUB + path.slice(1));
      res.writeHead(200, { 'content-type': 'text/javascript', 'content-security-policy': path === '/js/sandbox-worker.js' ? WORKER_CSP : path === '/js/clang-worker.js' ? CLANG_CSP : DATA_CSP });
      return res.end(body);
    }
    // The compiler for C and C++, as hubd serves it (from node_modules, by these names only).
    const clang = path.match(/^\/vendor\/clang\/([\w.-]+)$/);
    if (clang && CLANG_TYPES[clang[1]]) {
      served.push(clang[1]);
      const body = await readFile(HUB + 'node_modules/@yowasp/clang/gen/' + clang[1]);
      res.writeHead(200, { 'content-type': CLANG_TYPES[clang[1]], 'content-length': body.length, 'content-security-policy': DATA_CSP });
      return res.end(body);
    }
    if (path === '/secret') { res.writeHead(200, { 'content-type': 'text/plain' }); return res.end('the hub answered'); }
  } catch {}
  res.writeHead(404); res.end();
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const base = `http://127.0.0.1:${server.address().port}`;

let browser;
for (const t of [...(process.env.HUB_TEST_BROWSER ? [{ executablePath: process.env.HUB_TEST_BROWSER }] : []), { channel: 'chrome' }, { channel: 'msedge' }, {}, { executablePath: '/opt/pw-browsers/chromium' }]) {
  try { browser = await chromium.launch({ headless: true, ...t }); break; } catch { /* the next */ }
}
if (!browser) { console.error('no browser found: install Chrome, or name one with HUB_TEST_BROWSER=<path>'); process.exit(1); }

let failed = 0, passed = 0;
const check = (name, ok, detail = '') => { if (ok) passed++; else failed++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok || !detail ? '' : ': ' + detail}`); };
const page = await browser.newPage({ viewport: { width: 390, height: 800 } });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
await page.goto(base + '/');
await page.waitForFunction(() => window.ready === true);
// Seed the page's own storage, which the runner must not be able to read.
await page.evaluate(() => new Promise((ok) => { const r = indexedDB.open('kept', 1); r.onupgradeneeded = () => r.result.createObjectStore('s'); r.onsuccess = () => { r.result.close(); ok(); }; }));
const run = (code, tests = []) => page.evaluate(async ([code, tests]) => {
  const logs = [];
  const answer = await window.sb.run(code, tests, (l) => logs.push(l));
  return { ...answer, logs };
}, [code, tests]);

// ---- running --------------------------------------------------------------------------------
let a = await run('1 + 2');
check('the value of the last statement is shown', a.value === '3', JSON.stringify(a));
a = await run('"text"');
check('a string value is shown quoted, as a console does', a.value === '"text"', a.value);
a = await run('const xs = [3, 1, 2];\nconsole.log("sorted", xs.slice().sort());\nxs.length');
check('console.log is caught, with its arguments formatted', a.logs[0]?.text === 'sorted [1, 2, 3]', JSON.stringify(a.logs));
check('a console line knows its line in the code', a.logs[0]?.line === 2, JSON.stringify(a.logs));
check('and the value after it', a.value === '3');
a = await run('const o = { a: 1, b: [1, { c: "x" }] };\no.self = o;\no');
check('objects are opened, strings quoted inside, a cycle named', a.value === '{ a: 1, b: [1, { c: "x" }], self: [Circular] }', a.value);
a = await run('let s = 0;\nfor (let i = 1; i <= 10; i++) s += i;\nreturn s * 2;');
check('a return at the top is run as a function body', a.value === '110', JSON.stringify(a));
a = await run('function f() {\n  return undefinedName + 1;\n}\nf();');
check('an error is shown with its line', a.error?.text === 'ReferenceError: undefinedName is not defined' && a.error?.line === 2, JSON.stringify(a.error));
a = await run('await Promise.resolve(0); 1');
check('a top-level await is a syntax error, said as one', /SyntaxError/.test(a.error?.text || ''), JSON.stringify(a));
a = await run('Promise.resolve(41).then((x) => x + 1)');
check('a promise is waited for', a.value === '42', JSON.stringify(a));
a = await run('console.warn("w"); console.error(new Error("bad"))');
check('warnings and errors keep their level', a.logs.map((l) => l.level + ':' + l.text).join('|') === 'warn:w|error:Error: bad', JSON.stringify(a.logs));
let t0 = Date.now();
a = await run('while (true) {}');
check('an endless loop is stopped, after the time allowed', a.timeout === true && Date.now() - t0 < 9000, JSON.stringify(a));
check('and the page is still answering', await page.evaluate(() => 1 + 1) === 2);
a = await run('for (let i = 0; i < 2000; i++) console.log(i)');
check('console output is capped', a.logs.length === 501 && /more than 500/.test(a.logs[500].text), String(a.logs.length));

// ---- what the runner cannot reach -------------------------------------------------------------
a = await run('[typeof indexedDB, typeof caches, typeof fetch, typeof importScripts, typeof XMLHttpRequest, typeof WebSocket, typeof Worker, typeof navigator.storage].join()');
check('storage, the network and other workers are out of reach', a.value === '"undefined,undefined,undefined,undefined,undefined,undefined,undefined,undefined"', a.value);
a = await run('[WorkerGlobalScope.prototype, Object.getPrototypeOf(self), self].map((p) => String(Object.getOwnPropertyDescriptor(p, "indexedDB"))).join()');
check('and cannot be found again on the prototypes', a.value === '"undefined,undefined,undefined"', a.value);
a = await run('import("/secret").then(() => "imported", (e) => "refused")');
check('nothing can be imported', a.value === '"refused"', JSON.stringify(a));

// ---- test cases ----------------------------------------------------------------------------------
const cases = await page.evaluate(() => window.sb.parseTests('# a comment\ntwoSum([2, 7, 11, 15], 9) => [0, 1]\ntwoSum([3, 2, 4], 6) => [1, 2]\n[1,2].map(x => x * 2) => [2, 4]\nsay("=> not an arrow")\n"a => b" => "a => b"'));
check('cases are read one a line, comments left out', cases.length === 5 && cases[0].expr === 'twoSum([2, 7, 11, 15], 9)' && cases[0].want === '[0, 1]', JSON.stringify(cases));
check('an arrow inside brackets or a string does not split a case', cases[2].expr === '[1,2].map(x => x * 2)' && cases[3].bare && cases[4].want === '"a => b"', JSON.stringify(cases.slice(2)));
const twoSum = 'const twoSum = (nums, target) => {\n  const seen = new Map();\n  for (let i = 0; i < nums.length; i++) {\n    if (seen.has(target - nums[i])) return [seen.get(target - nums[i]), i];\n    seen.set(nums[i], i);\n  }\n};\nconst say = (s) => { console.log(s); };';
a = await run(twoSum, cases);
check('a const at the top is in reach of the cases', a.tests?.length === 5 && a.tests[0].ok && a.tests[1].ok && a.tests[2].ok, JSON.stringify(a));
check('a case keeps its own console lines', a.tests?.[3].logs[0]?.text === '=> not an arrow', JSON.stringify(a.tests?.[3]));
a = await run('const add = (a, b) => a - b;', [{ expr: 'add(2, 2)', want: '4' }, { expr: 'nope()', want: '1' }, { expr: 'add(0, 0)', want: '0' }]);
check('a wrong answer says what it got and what was expected', a.tests[0].ok === false && a.tests[0].got === '0' && a.tests[0].want === '4', JSON.stringify(a.tests[0]));
check('a case that throws says so and the rest still run', /ReferenceError/.test(a.tests[1].error || '') && a.tests[2].ok === true, JSON.stringify(a.tests));
a = await run('const m = () => new Map([[1, [2]]]);', [{ expr: 'm()', want: 'new Map([[1, [2]]])' }, { expr: 'NaN', want: 'NaN' }, { expr: '({ a: 1, b: 2 })', want: '({ b: 2, a: 1 })' }]);
check('answers are compared as data', a.tests.every((t) => t.ok), JSON.stringify(a.tests));

// ---- the sandbox itself, in the page ---------------------------------------------------------------
await page.evaluate(() => window.sb.openSandbox({ code: 'const sq = (x) => x * x;\nconsole.log(sq(4));\nsq(5)', tests: 'sq(3) => 9\nsq(2) => 5', title: 'Squares', key: 'doc.md#0', source: 'doc.md, block 1', store: window.store }));
await page.waitForSelector('.sandbox .cm-editor .cm-content');
check('the editor opens with the code', (await page.textContent('.sandbox .cm-content')).includes('const sq = (x) => x * x;'));
const fits = await page.evaluate(() => { const r = document.querySelector('.sbPanel').getBoundingClientRect(); return r.width <= innerWidth && r.height <= innerHeight && document.documentElement.scrollWidth <= innerWidth; });
check('on a phone it fills the screen and no wider', fits);
await page.click('.sbHead .sbRun');
await page.waitForSelector('.sbOut .sbLine.sum');
check('Run tests: the summary', (await page.textContent('.sbOut .sbLine.sum')) === '1 of 2 test cases passed');
check('a failing case shows what was expected', (await page.textContent('.sbOut .sbCase.fail')).includes('expected  5'));
await page.click('.sbHead .sbPlain');
await page.waitForSelector('.sbOut .sbLine.value');
check('Run alone: the console line and the value', (await page.textContent('.sbOut')).includes('16') && (await page.textContent('.sbOut .sbLine.value')) === '← 25');
// An edit is kept on this device, and comes back when the block is opened again.
await page.click('.sandbox .cm-content');
await page.keyboard.press('Control+End');
await page.keyboard.type('\n// mine');
await page.waitForFunction(() => window.store.get('sandbox:doc.md#0')?.code.includes('// mine'));
await page.keyboard.press('Escape');
check('Escape closes it', await page.$('.sandbox') === null);
await page.evaluate(() => window.sb.openSandbox({ code: 'const sq = (x) => x * x;', tests: '', title: 'Squares', key: 'doc.md#0', store: window.store }));
await page.waitForSelector('.sandbox .cm-content');
check('what was typed comes back', (await page.textContent('.sandbox .cm-content')).includes('// mine'));
await page.click('.sbHead .sbReset');
check('Reset puts back the document\'s code', !(await page.textContent('.sandbox .cm-content')).includes('// mine'));
await page.click('.sbHead .sbClose');
await page.evaluate(() => window.sb.openSandbox({ code: 'print("hi")', lang: 'python', title: 'hi.py', store: window.store }));
await page.waitForSelector('.sandbox .cm-content');
check('Python opens to edit, with no Run', await page.$('.sbHead .sbRun') === null && (await page.textContent('.sbOut')).includes('not in the sandbox yet'));
await page.click('.sbHead .sbClose');

// ---- C and C++: the compiler kept when asked, then compiled and run on the device ----------------------------------
const pkg = JSON.parse(await readFile(HUB + 'node_modules/@yowasp/clang/package.json', 'utf8'));
const { statSync } = await import('node:fs');
const consts = await page.evaluate(() => ({ v: window.sb.CLANG_VERSION, files: window.sb.CLANG_FILES, sizes: window.sb.CLANG_SIZES }));
check('the reader expects the compiler that is installed (version and sizes)', consts.v === pkg.version && consts.files.every((f, i) => statSync(HUB + 'node_modules/@yowasp/clang/gen/' + f).size === consts.sizes[i]), JSON.stringify({ installed: pkg.version, ...consts }));
check('C and C++ run, a header does not', await page.evaluate(() => [window.sb.runnable('c'), window.sb.runnable('cpp'), window.sb.compiled('c'), window.sb.runnable('h'), window.sb.compiled('h')].join()) === 'true,true,true,false,true');
check('nothing of the compiler is fetched before it is asked for', served.length === 0, served.join());
const runC = async (opts, wait = '.sbOut .sbTook, .sbOut .sbLine.error', timeout = 180000) => {
  await page.evaluate((o) => window.sb.openSandbox({ store: window.store, title: 'c', ...o, files: o.files ? async () => o.files : null }), opts);
  await page.waitForSelector('.sandbox .cm-content');
  if (opts.stdin != null) await page.fill('.sbTests', opts.stdin);
  await page.click('.sbHead .sbRun');
  await page.waitForSelector(wait, { timeout });
  return page.textContent('.sbOut');
};
let said = await runC({ code: '#include <stdio.h>\nint main(void) { int s = 0; for (int i = 0; i < 10; i++) s += i; printf("%d\\n", s); return 0; }', lang: 'c', key: 'c#0' }, '.sbKeep');
check('Run on C, with no compiler kept, offers to keep it, saying its size and the room', /about 105 MB/.test(said) && /Download C and C\+\+/.test(said), said);
await page.click('.sbKeep .sbGet');
await page.waitForSelector('.sbOut .sbTook, .sbOut .sbLine.error, .sbSaid.err', { timeout: 240000 });
said = await page.textContent('.sbOut');
const lines = await page.$$eval('.sbOut .sbLine', (ls) => ls.map((l) => l.textContent));
check('the compiler is kept, read back, then the program compiled and run', await page.evaluate(() => window.sb.compilerKept()) && lines.includes('45') && lines.includes('exited with code 0'), JSON.stringify(lines));
// (Compiling fetched them again: there is no service worker here to answer from the kept copy. test:offline checks that.)
check('keeping fetched each of its files once', new Set(served.slice(0, 6)).size === 6, served.join());
await page.click('.sbHead .sbClose');
said = await runC({ code: '#include <stdio.h>\nint main(void) {\n  int x = 1\n  return x;\n}', lang: 'c' });
check('a compile error is shown with its line, which can be gone to', /error: expected ';'/.test(said) && (await page.textContent('.sbOut .sbAt')) === 'line 3', said.slice(0, 300));
await page.click('.sbHead .sbClose');
said = await runC({ code: '#include <stdio.h>\nint main(void) { int a, b; scanf("%d %d", &a, &b); printf("sum %d\\n", a + b); return a > b; }', lang: 'c', stdin: '7 5' });
check('stdin is the Input box, and a non-zero exit code is said', /sum 12/.test(said) && /exited with code 1/.test(said), said.slice(0, 300));
await page.click('.sbHead .sbClose');
said = await runC({ code: '#include <assert.h>\nint main(void) { assert(1 + 1 == 3); return 0; }', lang: 'c' });
check('a failed assert says so and stops the program', /Assertion failed/.test(said) && /The program stopped/.test(said), said.slice(0, 300));
await page.click('.sbHead .sbClose');
said = await runC({ code: 'int main(void) { volatile int i = 0; for (;;) i++; }', lang: 'c' });
check('an endless C program is stopped after the time allowed', /Stopped after 5 seconds/.test(said), said.slice(0, 300));
await page.click('.sbHead .sbClose');
said = await runC({ code: '#include <iostream>\n#include <vector>\n#include <algorithm>\n#include <map>\nint main() {\n  std::vector<int> v{5, 3, 9, 1};\n  std::sort(v.begin(), v.end());\n  std::map<std::string, int> m{{"a", 2}};\n  for (int x : v) std::cout << x << " ";\n  std::cout << m["a"] << std::endl;\n}', lang: 'cpp' });
check('C++ with the standard library compiles and runs', /1 3 5 9 2/.test(said), said.slice(0, 300));
await page.click('.sbHead .sbClose');
// A file of a folder, compiled with the files beside it: the repository's own C lesson project.
const proj = HUB + '../sample/c-lessons-project/';
const near = { 'dyn_array.c': await readFile(proj + 'dyn_array.c', 'utf8'), 'dyn_array.h': await readFile(proj + 'dyn_array.h', 'utf8'), 'other.c': 'int main(void) { return 9; }' };
said = await runC({ code: await readFile(proj + 'test.c', 'utf8'), lang: 'c', file: 'test.c', files: near });
check('a file is compiled with its headers and the sources beside it with no main (sample/c-lessons-project)', /With dyn_array\.c, dyn_array\.h/.test(said) && !/other\.c/.test(said) && /All tests passed\./.test(said) && /exited with code 0/.test(said), said.slice(-400));
await page.click('.sbHead .sbClose');
check('the page threw nothing', errors.length === 0, errors.join(' | '));

await browser.close();
server.close();
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
