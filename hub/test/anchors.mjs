// The text anchors the reader uses, as installed: the document engine's (marginalia-engine/anchor, loaded by app.js
// from /vendor/marginalia/<version>/) against the engine's own cases (its anchor-vectors.json). Anchors are stored in
// notes files and never rewritten, so a newer engine must still fold, hash and place them as these cases say; this is
// what to run after moving the hub to a new version. The engine's C++ header the server includes (marginalia-anchor.hpp) is checked against
// the same cases by server-cpp's `make units`. And the reader keeps no anchor code of its own.
//   node test/anchors.mjs [path/to/marginalia-engine/dist]
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const dist = process.argv[2] ?? path.join(here, '../node_modules/marginalia-engine/dist');
if (!existsSync(path.join(dist, 'anchor-vectors.json'))) {
  console.log(`anchors: no ${path.relative(process.cwd(), dist)}/anchor-vectors.json: run npm install in hub/ first`);
  process.exit(1);
}
const V = JSON.parse(readFileSync(path.join(dist, 'anchor-vectors.json'), 'utf8'));
const A = await import(pathToFileURL(path.join(dist, 'anchor.js')).href);

let fail = 0, n = 0;
const check = (what, ok, detail = '') => { n++; if (!ok) { fail++; console.log(`FAIL ${what} ${detail}`); } };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
for (const v of V.fold) {
  check(`fold ${JSON.stringify(v.text)}`, A.fold(v.text) === v.folded);
  check(`hash ${JSON.stringify(v.text)}`, A.hash64(v.folded) === v.hash);
}
for (const [kind, blocksOf] of [['html', A.htmlBlocks], ['markdown', A.markdownBlocks]]) for (const v of V[kind]) {
  check(`${kind} ${v.name}: blocks from the source`, same(blocksOf(v.src), v.blocks), JSON.stringify(blocksOf(v.src)));
  const hashes = A.blocksOf(A.mapOf(v.blocks)).map((b) => b.hash);
  check(`${kind} ${v.name}: block hashes`, same(hashes, v.hashes.filter((h, i) => /\S/.test(v.blocks[i]))), JSON.stringify(hashes));
}
for (const v of V.place) {
  if (v.made) {
    const map = A.mapOf(v.made), at = A.place(map, v.quote, v.anchor);
    const made = at >= 0 ? A.anchorAt(map, at, A.squeeze(v.quote).length) : null;
    if (made && v.old) { delete made.prev; delete made.next; }
    if (v.anchor) check(`${v.name}: the same anchor made`, same(made, v.anchor), JSON.stringify(made));
  }
  const got = A.place(A.mapOf(v.found), v.quote, v.anchor, v.from ?? 0);
  check(`${v.name}: found`, got === v.at, `at ${got}, want ${v.at}`);
}

// The reader uses the engine's, from the version its manifest names, and keeps none of its own.
const app = readFileSync(path.join(here, '../app.js'), 'utf8');
check('app.js loads the engine from its version', /fetch\('\/vendor\/marginalia\/manifest\.json'\)/.test(app) && app.includes("await import(MG + 'html.js')"));
for (const own of ['function fold(', 'function hash64(', 'function textMap(', 'function blocksOf(', 'function anchorAt(', 'function placeOf(', 'function mark(article', 'const BLOCK_TAGS', 'function annotationsOf(', 'function firstWords(', "el('div', 'fl-bar')"])
  check(`app.js has no ${own}…`, !app.includes(own));
check('no engine worker of the reader\'s own', !existsSync(path.join(here, '../js/engine-worker.js')));

const { version } = JSON.parse(readFileSync(path.join(dist, 'manifest.json'), 'utf8'));
console.log(fail ? `${fail} of ${n} anchor checks FAILED` : `anchors: ${n} checks ok (marginalia-engine ${version}, against its cases; the reader keeps no copy)`);
process.exit(fail ? 1 : 0);
