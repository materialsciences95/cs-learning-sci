// HEIC made into a JPEG or a looping GIF (hub/js/heic.js) in Node, with the libraries the worker loads (libheif-js's
// WebAssembly build, gifenc): a file of one picture is a still at full size, its colours as written; a file of four
// (a burst) is a GIF of four frames that loops for ever, each frame's colours as written; frames past `most` are left
// out; a large picture is made smaller to `edge`; what is not a HEIC is refused. The two files in test/heic/ were made with
// pillow-heif (64 × 48: a red ground with a blue square, moved 8 px each frame).
//   node test/heic.mjs
import { readFileSync } from 'node:fs';
import libheif from '../node_modules/libheif-js/libheif-wasm/libheif-bundle.mjs';
import * as gif from '../node_modules/gifenc/dist/gifenc.esm.js';
import { convertHeic, shrink, shownName, isHeic, heicFiles } from '../js/heic.js';
let n = 0, bad = 0;
const check = (ok, what) => { n++; if (!ok) { bad++; console.log('FAIL  ' + what); } else console.log('ok    ' + what); };
const near = (a, b, by = 24) => Math.abs(a - b) <= by;
const STILL = readFileSync(new URL('./heic/still.heic', import.meta.url));
const BURST = readFileSync(new URL('./heic/burst.heic', import.meta.url));
let lib = libheif(); if (lib?.then) lib = await lib;

const one = await convertHeic(new Uint8Array(STILL), { lib, gif });
check(one.still && one.still.width === 64 && one.still.height === 48 && one.still.data.length === 64 * 48 * 4, `one picture: a still at full size (${one.still?.width} × ${one.still?.height})`);
const px = (d, w, x, y) => [...d.slice((y * w + x) * 4, (y * w + x) * 4 + 4)];
const ground = px(one.still.data, 64, 40, 40), square = px(one.still.data, 64, 10, 20);
check(near(ground[0], 200) && near(ground[1], 40) && near(ground[2], 30) && ground[3] === 255, `its colours as written: the ground red (${ground})`);
check(near(square[0], 20) && near(square[2], 200), `and the square blue (${square})`);

const many = await convertHeic(new Uint8Array(BURST), { lib, gif });
const g = many.gif ? Buffer.from(many.gif) : Buffer.alloc(0);
check(g.subarray(0, 6).toString() === 'GIF89a' && many.frames === 4 && many.width === 64 && many.height === 48, `four pictures: a GIF of four frames (${g.subarray(0, 6)}, ${many.frames}, ${many.width} × ${many.height})`);
check(g.includes(Buffer.from('NETSCAPE2.0')) && g[g.indexOf('NETSCAPE2.0') + 14] === 0 && g[g.indexOf('NETSCAPE2.0') + 15] === 0, 'it loops for ever (NETSCAPE2.0, count 0)');
const frames = [...g.toString('latin1').matchAll(/\x21\xF9\x04/g)].length;
check(frames === 4, `four frames in the file (${frames})`);
const at = g.indexOf(Buffer.from([0x21, 0xf9, 0x04]));
check(g.readUInt16LE(at + 4) === 10, `each shown a tenth of a second (${g.readUInt16LE(at + 4)} hundredths)`);

const two = await convertHeic(new Uint8Array(BURST), { lib, gif, most: 2 });
check(two.frames === 2, `past \`most\` the rest are left out (${two.frames})`);
const small = await convertHeic(new Uint8Array(BURST), { lib, gif, edge: 32 });
check(small.width === 32 && small.height === 24, `a frame larger than \`edge\` is made smaller (${small.width} × ${small.height})`);

const s = shrink(new Uint8ClampedArray([0, 0, 0, 255, 255, 255, 255, 255, 0, 0, 0, 255, 255, 255, 255, 255]), 2, 2, 1);
check(s.width === 1 && s.height === 1 && near(s.data[0], 127, 1), `shrink averages what it covers (${[...s.data]})`);
check(shrink(new Uint8ClampedArray(16), 2, 2, 8).width === 2, 'and leaves a picture within the edge as it is');

let refused = '';
try { await convertHeic(new Uint8Array(Buffer.from('not a picture at all')), { lib, gif }); } catch (e) { refused = e.message; }
check(/not a HEIC/.test(refused), `what is not a HEIC is refused (${refused})`);

check(shownName('IMG_0042.HEIC', 'jpeg') === 'IMG_0042.jpg' && shownName('burst.heif', 'gif') === 'burst.gif' && shownName('.heic', 'jpeg') === 'picture.jpg', 'the name keeps its own and takes the new ending');
check(isHeic({ name: 'a.HEIC' }) && isHeic({ type: 'image/heif-sequence', name: 'x' }) && !isHeic({ name: 'a.jpg', type: 'image/jpeg' }), 'a HEIC is told by its type or its ending');
check(heicFiles().join() === '/vendor/heic/worker.mjs,/vendor/heic/libheif.mjs,/vendor/heic/gifenc.mjs,/js/heic.js', 'the files the worker needs, as the hub serves them');

console.log(bad ? `FAIL: ${bad} of ${n} checks` : `PASS: ${n} checks`);
process.exit(bad ? 1 : 0);
