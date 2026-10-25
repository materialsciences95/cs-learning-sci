// The code sandbox's compiler for C and C++: Clang and LLD built for WebAssembly (YoWASP, `@yowasp/clang` in
// package.json), served by the hub under /vendor/clang/ and kept on this device only when asked (sandbox.js,
// "Download C and C++"). It turns the files it is given into one WebAssembly program, which sandbox-worker.js then
// runs; nothing typed runs here. It is a module worker, kept while the sandbox is open (its first compile reads and
// compiles the 105 MB of compiler, later ones reuse them) and ended when it closes, which lets go of all that memory.
//   in:  { id, lang: 'c' | 'cpp', files: { name: text }, main }
//   out: { id, ok, wasm?, diagnostics, ms }           (wasm a transferred ArrayBuffer)
//        { id, progress: { done, total } }            while the compiler is first read
// Served with `default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'`: it may load the
// compiler from the hub (through the service worker, so from the device once kept), and nothing else.
let clang = null;
const load = () => (clang ||= import('/vendor/clang/bundle.js').catch((e) => { clang = null; throw e; }));

// What the compiler is given, by language: no exceptions in C++ (the WebAssembly sysroot has no unwinder), and every
// warning worth seeing on a lesson's code.
const FLAGS = { c: ['-std=c17'], cpp: ['-std=c++20', '-fno-exceptions'] };

self.onmessage = async ({ data }) => {
  const { id, lang, files, main } = data;
  const started = performance.now();
  const text = [];
  const decoder = new TextDecoder();
  const sink = (bytes) => { if (bytes) text.push(decoder.decode(bytes, { stream: true })); };
  try {
    const { runClang, Exit } = await load();
    const sources = Object.keys(files).filter((f) => /\.(c|cc|cpp|cxx)$/i.test(f));
    if (main && !sources.includes(main)) sources.unshift(main);
    const args = [lang === 'cpp' ? 'clang++' : 'clang', ...FLAGS[lang === 'cpp' ? 'cpp' : 'c'], '-O1', '-Wall', '-fno-color-diagnostics', ...sources, '-o', 'program.wasm'];
    let out;
    try {
      out = await runClang(args, files, {
        stdout: sink, stderr: sink, decodeASCII: false,
        fetchProgress: ({ doneLength, totalLength }) => self.postMessage({ id, progress: { done: doneLength, total: totalLength } }),
      });
    } catch (e) {
      if (!(e instanceof Exit)) throw e;
      self.postMessage({ id, ok: false, diagnostics: text.join(''), ms: Math.round(performance.now() - started) });
      return;
    }
    const wasm = out['program.wasm'];
    const buffer = wasm.buffer.slice(wasm.byteOffset, wasm.byteOffset + wasm.byteLength);
    self.postMessage({ id, ok: true, wasm: buffer, diagnostics: text.join(''), ms: Math.round(performance.now() - started) }, [buffer]);
  } catch (e) {
    self.postMessage({ id, ok: false, failed: true, diagnostics: `The compiler could not run here: ${e?.name || 'Error'}: ${e?.message || e}`, ms: Math.round(performance.now() - started) });
  }
};
