// The reader's anchors (hub/app.js, "anchors") against the document engine's cases (marginalia-engine's
// anchor-vectors.json): the same folding, hashing and placing, so a highlight made here is found by the engine's
// marginalia-engine/anchor and the other way round. The functions are taken from app.js as they are and run here
// without a page. The blocks of HTML and Markdown read from a source are the server's (anchor.hpp), checked by the
// engine against its C++ when the cases were made.
//   node test/anchors.mjs [path/to/anchor-vectors.json]
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const here = path.dirname(fileURLToPath(import.meta.url));
const vectors = process.argv[2] ?? path.join(here, '../node_modules/marginalia-engine/dist/anchor-vectors.json');
if (!existsSync(vectors)) {
  console.log(`anchors: skipped (no ${path.relative(process.cwd(), vectors)}: this engine package has no cases yet)`);
  process.exit(0);
}
const V = JSON.parse(readFileSync(vectors, 'utf8'));

const app = readFileSync(path.join(here, '../app.js'), 'utf8');
const from = app.indexOf('// ---- anchors: where in a document a highlight belongs');
const to = app.indexOf('\nfunction highlightAll(');
if (from < 0 || to < 0) throw new Error('app.js: the anchors section moved; update test/anchors.mjs');
const ctx = { TextEncoder, NodeFilter: { FILTER_REJECT: 2, FILTER_ACCEPT: 1 } };
vm.createContext(ctx);
vm.runInContext(app.slice(from, to) + '\n;globalThis.A = { fold, hash64, blocksOf, anchorAt, placeOf };', ctx);
const A = ctx.A;

// The map of a document given as the text of each block: as textMap makes from a page.
const mapOf = (texts) => {
  let flat = '';
  const starts = [];
  for (const t of texts) {
    let begun = false;
    for (const ch of t) for (let i = 0; i < ch.length; i++) {
      if (/\s/.test(ch[i])) continue;
      if (!begun) { starts.push(flat.length); begun = true; }
      flat += ch[i];
    }
  }
  return { flat, starts, at: [], blocks: null };
};

let fail = 0, n = 0;
const check = (what, ok, detail = '') => { n++; if (!ok) { fail++; console.log(`FAIL ${what} ${detail}`); } };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
for (const v of V.fold) {
  check(`fold ${JSON.stringify(v.text)}`, A.fold(v.text) === v.folded);
  check(`hash ${JSON.stringify(v.text)}`, A.hash64(v.folded) === v.hash);
}
for (const kind of ['html', 'markdown']) for (const v of V[kind]) {
  const hashes = A.blocksOf(mapOf(v.blocks)).map((b) => b.hash);
  check(`${kind} ${v.name}: block hashes`, same(hashes, v.hashes.filter((h, i) => /\S/.test(v.blocks[i]))), JSON.stringify(hashes));
}
for (const v of V.place) {
  if (!v.anchor) continue;   // with no anchor the reader starts from the note's heading, not from an offset
  if (v.made) {
    const map = mapOf(v.made), needle = v.quote.replace(/\s+/g, '');
    const at = A.placeOf(map, { quote: v.quote, anchor: v.anchor });
    const made = at >= 0 ? A.anchorAt(map, at, needle.length) : null;
    if (made && v.old) { delete made.prev; delete made.next; }
    check(`${v.name}: the same anchor made`, same(made, v.anchor), JSON.stringify(made));
  }
  const got = A.placeOf(mapOf(v.found), { quote: v.quote, anchor: v.anchor });
  check(`${v.name}: found`, got === v.at, `at ${got}, want ${v.at}`);
}
console.log(fail ? `${fail} of ${n} anchor checks FAILED` : `anchors: ${n} checks ok (the reader's, against the engine's cases)`);
process.exit(fail ? 1 : 0);
