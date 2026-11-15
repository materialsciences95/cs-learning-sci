// AIFF rewrapped as WAV (hub/js/aiff.js) in Node: files made here in every shape it takes (8, 16, 24 and 32 bits, one
// to six channels, AIFF-C's "sowt", "fl32" and "fl64"), rewrapped, then the WAV read back sample by sample and compared
// with what was written: not one may differ. And what is refused: compressed AIFF-C, and files that are not AIFF.
//   node test/aiff.mjs
import { aiffInfo, aiffToWav, wavHeader, extended, isAiff } from '../js/aiff.js';
let n = 0, bad = 0;
const check = (ok, what) => { n++; if (!ok) { bad++; console.log('FAIL  ' + what); } };
const enc = (s) => new TextEncoder().encode(s);
const cat = (...parts) => { const len = parts.reduce((a, p) => a + p.length, 0), out = new Uint8Array(len); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out; };
const be = (v, bytes = 4) => { const b = new Uint8Array(bytes); for (let i = 0; i < bytes; i++) b[bytes - 1 - i] = (v / 2 ** (8 * i)) & 255; return b; };

// A sample rate as AIFF writes it (80 bits).
function ext80(v) {
  const b = new Uint8Array(10);
  let e = Math.floor(Math.log2(v)), m = v / 2 ** e;   // 1 <= m < 2
  const dv = new DataView(b.buffer);
  dv.setUint16(0, e + 16383);
  const hi = Math.floor(m * 2 ** 31), lo = Math.round((m * 2 ** 31 - hi) * 2 ** 32);
  dv.setUint32(2, hi); dv.setUint32(6, lo);
  return b;
}
for (const rate of [8000, 22050, 44100, 48000, 88200, 96000, 176400, 192000, 44100.5]) check(extended(ext80(rate), 0) === rate, `the sample rate ${rate} read from its 80 bits (${extended(ext80(rate), 0)})`);

// Samples that are not round: a different number in every one, the extremes among them.
let seed = 12345;
const rnd = () => (seed = (seed * 1103515245 + 12345) >>> 0) / 2 ** 32;
function ints(count, bits) {
  const lo = -(2 ** (bits - 1)), hi = 2 ** (bits - 1) - 1, out = [lo, hi, 0, -1, 1];
  while (out.length < count) out.push(Math.floor(lo + rnd() * (hi - lo + 1)));
  return out.slice(0, count);
}
// The samples as bytes: `bytes` each, big- or little-endian, two's complement.
function pack(vals, bytes, little) {
  const b = new Uint8Array(vals.length * bytes);
  vals.forEach((v, i) => { let u = v < 0 ? v + 2 ** (8 * bytes) : v; for (let k = 0; k < bytes; k++) { b[i * bytes + (little ? k : bytes - 1 - k)] = u % 256; u = Math.floor(u / 256); } });
  return b;
}
function aiff({ channels, bits, rate, data, kind, skip = 0, frames, extra = [] }) {
  const comm = cat(be(channels, 2), be(frames ?? 0), be(bits, 2), ext80(rate), kind ? cat(enc(kind), new Uint8Array([0, 0])) : new Uint8Array(0));
  const chunk = (id, body) => cat(enc(id), be(body.length), body, new Uint8Array(body.length & 1));
  const body = cat(enc(kind ? 'AIFC' : 'AIFF'), ...(kind ? [chunk('FVER', be(0xa2805140))] : []), chunk('COMM', comm), ...extra, chunk('SSND', cat(be(skip), be(0), new Uint8Array(skip), data)), chunk('NAME', enc('odd')));
  return new Blob([cat(enc('FORM'), be(body.length), body)]);
}
// A WAV read back: its format and its samples as numbers.
function readWav(b) {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), str = (at) => String.fromCharCode(...b.subarray(at, at + 4));
  if (str(0) !== 'RIFF' || str(8) !== 'WAVE') return null;
  const out = { riff: v.getUint32(4, true), total: b.length };
  for (let at = 12; at + 8 <= b.length;) {
    const id = str(at), len = v.getUint32(at + 4, true);
    if (id === 'fmt ') Object.assign(out, { tag: v.getUint16(at + 8, true), channels: v.getUint16(at + 10, true), rate: v.getUint32(at + 12, true), byteRate: v.getUint32(at + 16, true), align: v.getUint16(at + 20, true), bits: v.getUint16(at + 22, true), valid: len >= 40 ? v.getUint16(at + 26, true) : null, sub: len >= 40 ? v.getUint16(at + 32, true) : null });
    if (id === 'fact') out.fact = v.getUint32(at + 8, true);
    if (id === 'data') out.data = b.subarray(at + 8, at + 8 + len);
    at += 8 + len + (len & 1);
  }
  return out;
}
function unpackLE(b, bytes, unsigned8) {
  const out = [];
  for (let i = 0; i + bytes <= b.length; i += bytes) {
    let u = 0;
    for (let k = bytes - 1; k >= 0; k--) u = u * 256 + b[i + k];
    out.push(bytes === 1 && unsigned8 ? u - 128 : u >= 2 ** (8 * bytes - 1) ? u - 2 ** (8 * bytes) : u);
  }
  return out;
}
const eq = (a, b) => a.length === b.length && a.every((x, i) => Object.is(x, b[i]));

// Whole numbers: every width, several channel counts, both byte orders, a gap before the samples (SSND's offset).
for (const [bits, channels, rate, kind, skip] of [[8, 1, 22050], [16, 2, 44100], [16, 1, 48000, 'NONE'], [24, 2, 96000], [24, 2, 44100, 'twos'], [32, 2, 192000], [16, 2, 44100, 'sowt'], [24, 6, 48000], [16, 2, 44100, null, 7], [12, 2, 44100], [20, 1, 88200]]) {
  const bytes = Math.ceil(bits / 8), frames = 5001, vals = ints(frames * channels, bytes * 8), little = kind === 'sowt';
  const file = aiff({ channels, bits, rate, kind, skip, frames, data: pack(vals, bytes, little) });
  const what = `${bits}-bit, ${channels} ch, ${rate} Hz${kind ? ', ' + kind : ''}${skip ? ', offset ' + skip : ''}`;
  let wav = null, info = null;
  try { info = await aiffInfo(file); wav = readWav(new Uint8Array(await (await aiffToWav(file)).arrayBuffer())); } catch (e) { check(false, `${what}: ${e.message}`); continue; }
  check(info.frames === frames && info.channels === channels && info.rate === rate && info.bytes === bytes, `${what}: read as it is (${info.frames} frames)`);
  const long = channels > 2 || bytes > 2;
  check(wav && wav.channels === channels && wav.rate === rate && wav.bits === bytes * 8 && wav.align === channels * bytes && wav.byteRate === rate * channels * bytes
    && (long ? wav.tag === 0xfffe && wav.sub === 1 && wav.valid === bits : wav.tag === 1) && wav.riff === wav.total - 8 && wav.total % 2 === 0, `${what}: the WAV says the same of it`);
  check(wav && eq(unpackLE(wav.data, bytes, true), vals), `${what}: every sample the same (${vals.length})`);
}

// Floating point: the bits of each number carried over, NaN and the infinities among them.
for (const [kind, bytes] of [['fl32', 4], ['FL32', 4], ['fl64', 8]]) {
  const vals = [0, -0, 1, -1, 0.1, Math.PI, -1e-30, Infinity, NaN, ...Array.from({ length: 3001 }, () => rnd() * 2 - 1)].map((x) => (bytes === 4 ? Math.fround(x) : x));
  const data = new Uint8Array(vals.length * bytes), dv = new DataView(data.buffer);
  vals.forEach((x, i) => (bytes === 4 ? dv.setFloat32(i * 4, x) : dv.setFloat64(i * 8, x)));
  const file = aiff({ channels: 2, bits: bytes * 8, rate: 48000, kind, frames: vals.length / 2, data });
  let wav = null;
  try { wav = readWav(new Uint8Array(await (await aiffToWav(file)).arrayBuffer())); } catch (e) { check(false, `${kind}: ${e.message}`); continue; }
  const back = new DataView(wav.data.buffer, wav.data.byteOffset, wav.data.byteLength), got = vals.map((_, i) => (bytes === 4 ? back.getFloat32(i * 4, true) : back.getFloat64(i * 8, true)));
  check(wav.tag === 3 && wav.bits === bytes * 8 && wav.fact === vals.length / 2 && eq(got, vals), `${kind}: floating point, every number the same (${vals.length})`);
}

// A file larger than one piece (4 MB), of a frame size that does not divide it: nothing lost or doubled where pieces meet.
{
  const frames = 1500001, vals = new Uint8Array(frames * 3);
  for (let i = 0; i < vals.length; i++) vals[i] = (i * 31 + (i >> 8)) & 255;
  const wav = new Uint8Array(await (await aiffToWav(aiff({ channels: 1, bits: 24, rate: 44100, frames, data: vals }))).arrayBuffer()), back = readWav(wav);
  let same = back.data.length === vals.length;
  for (let i = 0; same && i < vals.length; i += 3) same = back.data[i] === vals[i + 2] && back.data[i + 1] === vals[i + 1] && back.data[i + 2] === vals[i];
  check(same && wav.length % 2 === 0, `4.5 MB of 24-bit sound, read in pieces: every byte in its place (${back.data.length} bytes, odd, so padded)`);
}

// A header that claims more sound than the file holds (cut short): what is there is played, in whole frames.
{
  const data = pack(ints(999, 16), 2, false), whole = new Uint8Array(await aiff({ channels: 2, bits: 16, rate: 44100, data: cat(data, new Uint8Array(5000)) }).arrayBuffer());
  const cut = new Blob([whole.subarray(0, 12 + 26 + 16 + data.length - 3)]);   // FORM's 12, COMM (8 + 18), SSND's header (16), then the samples but for three bytes
  const info = await aiffInfo(cut).catch((e) => e);
  check(info.size === 1992 && info.frames === 498, `a file cut short: the whole frames that are there (${info.size} bytes)`);
}

// Refused, each with its reason.
const why = async (blob) => { try { await aiffToWav(blob); return 'made'; } catch (e) { return e.code; } };
check((await why(aiff({ channels: 1, bits: 16, rate: 8000, kind: 'ulaw', data: new Uint8Array(100) }))) === 'compressed', 'AIFF-C in µ-law: refused as compressed');
check((await why(aiff({ channels: 2, bits: 16, rate: 44100, kind: 'ima4', data: new Uint8Array(100) }))) === 'compressed', 'AIFF-C in IMA ADPCM: refused as compressed');
check((await why(new Blob([enc('RIFF....WAVEfmt ')]))) === 'not-aiff' && (await why(new Blob([]))) === 'not-aiff' && (await why(new Blob([enc('FORM\0\0\0\x04AIFF')]))) === 'malformed', 'a WAV, an empty file, an AIFF with nothing in it: refused');
check((await why(aiff({ channels: 0, bits: 16, rate: 44100, data: new Uint8Array(8) }))) === 'malformed' && (await why(aiff({ channels: 2, bits: 40, rate: 44100, data: new Uint8Array(8) }))) === 'malformed', 'no channels, or 40 bits: refused');
check(wavHeader({ channels: 2, bytes: 2, bits: 16, rate: 44100, float: false, size: 4, frames: 1 }).length === 44, 'a 16-bit stereo header is the plain 44 bytes');
check(isAiff('a/B.AIFF') && isAiff('x.aif') && !isAiff('x.aiffx') && !isAiff('aiff'), 'which files are AIFF, by name');

console.log(`${n - bad} of ${n} checks passed`);
process.exit(bad ? 1 : 0);
