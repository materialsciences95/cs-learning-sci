// AIFF played where the browser cannot decode it (15 November 2026; REVIEW.md 143). WebKit plays AIFF itself (a Mac's
// Safari, every browser on an iPhone); Chrome, Brave, Edge and Firefox on a computer do not. An AIFF file is plain
// PCM, as a WAV file is: the same samples under another header, most significant byte first. So for those browsers
// the file is rewrapped as WAV on the device: a new header, and each sample's bytes turned round. Not one sample is
// changed, rounded or resampled (`node test/aiff.mjs` reads the WAV back and compares every sample), and the file on
// the hub and the copy kept on a device stay the AIFF they were: the WAV lives only while it plays.
//
// Nothing of the reader is in here: app.js says where the file comes from and what the WAV is given to. The file is
// read in pieces (`PIECE`), never held whole by this code.
//
// What is rewrapped: AIFF, and AIFF-C whose "compression" is none at all: NONE and twos (big-endian), sowt
// (little-endian already), fl32 and fl64 (floating point), in 8 to 32 bits (64 for fl64). Anything else (µ-law, A-law,
// IMA ADPCM…) is refused with its name, and the reader says so.

const PIECE = 4 << 20;
const ascii = (b, at, n) => String.fromCharCode(...b.subarray(at, at + n));
const u16 = (b, at) => (b[at] << 8) | b[at + 1];
const u32 = (b, at) => ((b[at] << 24) | (b[at + 1] << 16) | (b[at + 2] << 8) | b[at + 3]) >>> 0;

// The sample rate, an 80-bit "extended" number: a sign and exponent in two bytes, then 64 bits of mantissa.
export function extended(b, at) {
  const exp = ((b[at] & 0x7f) << 8) | b[at + 1], hi = u32(b, at + 2), lo = u32(b, at + 6);
  if (!exp && !hi && !lo) return 0;
  const v = (hi * 2 ** 32 + lo) * 2 ** (exp - 16383 - 63);
  return b[at] & 0x80 ? -v : v;
}

export const isAiff = (path) => /\.aiff?$/i.test(path);

// What the file is, from its chunks: { channels, frames, bits, rate, kind ('NONE', 'sowt', 'fl32'…), float, little,
// bytes (per sample), at (where the samples start), size (their length in bytes) }. Throws an Error, its `code`
// 'not-aiff', 'compressed' (with `kind`) or 'malformed', when it is not something to rewrap. `blob` is a Blob (or
// anything with `size` and `slice(start, end).arrayBuffer()`).
export async function aiffInfo(blob) {
  const fail = (code, message, more) => Object.assign(new Error(message), { code }, more);
  const read = async (s, e) => new Uint8Array(await blob.slice(s, Math.min(e, blob.size)).arrayBuffer());
  const head = await read(0, 12);
  const form = head.length === 12 ? ascii(head, 8, 4) : '';
  if (head.length < 12 || ascii(head, 0, 4) !== 'FORM' || (form !== 'AIFF' && form !== 'AIFC')) throw fail('not-aiff', 'this is not an AIFF file');
  let comm = null, at = 0, size = 0, found = false;
  for (let p = 12; p + 8 <= blob.size;) {
    const h = await read(p, p + 16);
    if (h.length < 8) break;
    const id = ascii(h, 0, 4), n = u32(h, 4);
    if (id === 'COMM') comm = await read(p + 8, p + 8 + Math.min(n, 64));
    else if (id === 'SSND' && h.length >= 16) { const skip = u32(h, 8); at = p + 16 + skip; size = Math.max(0, Math.min(n - 8 - skip, blob.size - at)); found = true; }
    if (comm && found) break;
    p += 8 + n + (n & 1);
  }
  if (!comm || comm.length < 18) throw fail('malformed', 'its description (the COMM chunk) is missing');
  const channels = u16(comm, 0), bits = u16(comm, 6), rate = extended(comm, 8);
  const kind = form === 'AIFC' && comm.length >= 22 ? ascii(comm, 18, 4) : 'NONE';
  const k = kind.toLowerCase();
  if (!['none', 'twos', 'sowt', 'fl32', 'fl64'].includes(k)) throw fail('compressed', `its sound is compressed (“${kind.trim()}”)`, { kind });
  const float = k === 'fl32' || k === 'fl64';
  const bytes = k === 'fl32' ? 4 : k === 'fl64' ? 8 : Math.ceil(bits / 8);
  if (!channels || !bytes || bytes > 8 || (!float && bytes > 4) || !(rate >= 1 && rate <= 0xffffffff)) throw fail('malformed', `its description is not one of sound (${channels} channels, ${bits} bits, ${rate} Hz)`);
  if (!found) throw fail('malformed', 'it has no sound in it (no SSND chunk)');
  const frame = channels * bytes;
  size -= size % frame;
  return { channels, frames: size / frame, bits: float ? bytes * 8 : bits, rate, kind, float, little: k === 'sowt', bytes, at, size };
}

// The WAV header for those samples. More than two channels or more than 16 bits is written the long way
// (WAVE_FORMAT_EXTENSIBLE), which is what such a file should carry; a fractional sample rate is rounded in the header
// alone (a WAV header holds whole numbers; 44100 and its kin are whole).
export function wavHeader(info) {
  const { channels, bytes, float, size } = info, rate = Math.round(info.rate), bits = bytes * 8, tag = float ? 3 : 1;
  const long = channels > 2 || (!float && bits > 16), fmt = long ? 40 : float ? 18 : 16, fact = float ? 12 : 0;
  const b = new Uint8Array(12 + 8 + fmt + fact + 8), v = new DataView(b.buffer);
  const str = (at, s) => { for (let i = 0; i < s.length; i++) b[at + i] = s.charCodeAt(i); };
  str(0, 'RIFF'); v.setUint32(4, b.length - 8 + size + (size & 1), true); str(8, 'WAVE');
  str(12, 'fmt '); v.setUint32(16, fmt, true);
  v.setUint16(20, long ? 0xfffe : tag, true); v.setUint16(22, channels, true); v.setUint32(24, rate, true);
  v.setUint32(28, rate * channels * bytes, true); v.setUint16(32, channels * bytes, true); v.setUint16(34, bits, true);
  let at = 36;
  if (long) {
    v.setUint16(36, 22, true); v.setUint16(38, float ? bits : Math.min(bits, info.bits || bits), true);   // the bits that count, of those stored
    v.setUint32(40, 0, true);   // no speaker places said
    v.setUint16(44, tag, true); b.set([0x00, 0x00, 0x00, 0x00, 0x10, 0x00, 0x80, 0x00, 0x00, 0xaa, 0x00, 0x38, 0x9b, 0x71], 46);   // the rest of the format's id
    at = 60;
  } else if (float) { v.setUint16(36, 0, true); at = 38; }
  if (float) { str(at, 'fact'); v.setUint32(at + 4, 4, true); v.setUint32(at + 8, info.frames, true); at += 12; }
  str(at, 'data'); v.setUint32(at + 4, size, true);
  return b;
}

// One piece of samples, as WAV has them: each sample's bytes turned round (unless they are little-endian already);
// 8-bit samples, signed in AIFF and unsigned in WAV, moved by 128. The piece is changed in place and returned.
export function turn(b, info) {
  const n = info.bytes;
  if (n === 1) { if (!info.float) for (let i = 0; i < b.length; i++) b[i] ^= 0x80; return b; }
  if (info.little) return b;
  if (n === 2) for (let i = 0; i + 1 < b.length; i += 2) { const t = b[i]; b[i] = b[i + 1]; b[i + 1] = t; }
  else if (n === 3) for (let i = 0; i + 2 < b.length; i += 3) { const t = b[i]; b[i] = b[i + 2]; b[i + 2] = t; }
  else for (let i = 0; i + n <= b.length; i += n) for (let a = i, z = i + n - 1; a < z; a++, z--) { const t = b[a]; b[a] = b[z]; b[z] = t; }
  return b;
}

// The largest WAV there can be: its lengths are 32-bit numbers.
export const WAV_MAX = 0xffffffff - 128;

// The file as a WAV: a Blob of type audio/wav holding the same samples. Throws as aiffInfo does, and with the code
// 'too-long' for sound past what a WAV header can count (4 GB).
export async function aiffToWav(blob) {
  const info = await aiffInfo(blob);
  if (info.size > WAV_MAX) throw Object.assign(new Error('it is longer than a WAV file can be (4 GB of sound)'), { code: 'too-long' });
  const parts = [wavHeader(info)], frame = info.channels * info.bytes, step = Math.max(frame, PIECE - (PIECE % frame));
  for (let p = 0; p < info.size; p += step) {
    const piece = new Uint8Array(await blob.slice(info.at + p, info.at + Math.min(info.size, p + step)).arrayBuffer());
    // Each piece becomes a Blob of its own as it is made, so the browser may put it away (to disk, when large)
    // and this holds one piece at a time.
    parts.push(new Blob([turn(piece, info)]));
  }
  if (info.size & 1) parts.push(new Uint8Array(1));
  return new Blob(parts, { type: 'audio/wav' });
}
