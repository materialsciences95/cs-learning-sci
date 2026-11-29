// A thing's details (ORGANIZATION.md, step 6; decision 6: "Metadata starts from the file, your edits win, the file is
// never changed"). Nothing of the reader is in here: app.js says where the bytes come from (the server by ranges, or the
// copy kept on this device) and where the details are kept and shown. `node test/meta.mjs` checks it on files made in
// the test.
//
// What a sound file says of itself is read from its tags, by ranges, never the whole file and never its artwork:
// ID3v2 (MP3, and the "ID3 " chunk of a WAV or an AIFF), ID3v1 at an MP3's end, MP4's iTunes list (.m4a), Vorbis
// comments (Ogg Vorbis, Opus, FLAC). A file's tags are untrusted text from anywhere a song came from: every length is
// checked against the bytes in hand, none is trusted to allocate past MAX_TAG, and every value is cut to FIELD_MOST
// bytes of text without control characters. They are shown as text only, never as HTML, and never made a path.
//
// The low-level walking (ID3's numbers, MP4's boxes, Ogg's pages) is shared with thumbs.js, which finds the artwork.

export const MAX_TAG = 16 << 20;   // the most of a tag that is read
export const FIELD_MOST = 300;     // bytes of one value
export const FIELDS = ['title', 'artist', 'albumArtist', 'album', 'track', 'disc', 'year', 'genre'];
export const NUMBER_FIELDS = new Set(['track', 'disc', 'year', 'seconds']);
// The name the hub shows for a file (22 November 2026: Organize's names by pattern, js/rename.js), kept and stamped as
// the details are but not one of them: never read from a file, and not among a details dialog's fields.
export const NAME_FIELD = 'name';
// A track's length in whole seconds (29 November 2026): read from the file's header (audioLength), never edited, never
// among a details dialog's fields; kept on the hub as a number like the track's.
export const LENGTH_FIELD = 'seconds';
// What an MP4's sound is coded as (29 November 2026, asked: "and ALAC, large lossless"): "alac" (Apple Lossless) or
// "aac", from the first sample entry of its stsd box; set for MP4 files alone, since an .m4a may be either. Read from
// the file, never edited; text on the hub like the title.
export const CODEC_FIELD = 'codec';
export const EDITABLE = [...FIELDS, NAME_FIELD];
export const EDITS_AT_ONCE = 500;  // the most items in one PUT /api/meta

export const ascii = (b, at, n) => String.fromCharCode(...b.subarray(at, at + n));
export const u32 = (b, at) => ((b[at] << 24) | (b[at + 1] << 16) | (b[at + 2] << 8) | b[at + 3]) >>> 0;
export const u32le = (b, at) => (b[at] | (b[at + 1] << 8) | (b[at + 2] << 16) | (b[at + 3] << 24)) >>> 0;
export const safe = (b, at) => ((b[at] & 0x7f) << 21) | ((b[at + 1] & 0x7f) << 14) | ((b[at + 2] & 0x7f) << 7) | (b[at + 3] & 0x7f);   // ID3's "synchsafe" numbers

// ID3 "unsynchronisation": FF 00 written for FF, so no stray byte looks like the start of an MPEG frame.
export function unsync(b) {
  const out = new Uint8Array(b.length);
  let n = 0;
  for (let i = 0; i < b.length; i++) { out[n++] = b[i]; if (b[i] === 0xff && b[i + 1] === 0) i++; }
  return out.subarray(0, n);
}
// Where a frame's text field ends: one zero byte, or two on an even step in UTF-16 (encodings 1 and 2).
export function textEnd(d, at, enc) {
  if (enc === 1 || enc === 2) { for (let i = at; i + 1 < d.length; i += 2) if (d[i] === 0 && d[i + 1] === 0) return i + 2; return d.length; }
  const i = d.indexOf(0, at);
  return i < 0 ? d.length : i + 1;
}
// The frames of a whole ID3v2 tag (`tag`: from "ID3" to its end), each { id, data, sealed }, in order, at most
// ID3_FRAMES_MOST of them; their headers are checked against the bytes in hand, and a frame that runs past them ends
// the walk. `data` is the frame's own bytes, unsynchronised and past what its flags put before them; `sealed`: the
// frame is compressed or encrypted, and not read. The flags sit in different bits by version: in v2.3 compression is
// 0x80, encryption 0x40 and a group's byte 0x20; in v2.4 a group's byte is 0x40, compression 0x08, encryption 0x04,
// unsynchronisation 0x02 and a data length 0x01 (the bytes they add come in that order). In v2.4 the tag's own
// unsynchronisation flag means every frame is unsynchronised; before it, the whole tag was.
export const ID3_FRAMES_MOST = 4096;
export function id3Frames(tag) {
  if (tag.length < 10 || ascii(tag, 0, 3) !== 'ID3') return [];
  const major = tag[3], flags = tag[5], size = Math.min(safe(tag, 6), tag.length - 10);
  let body = tag.subarray(10, 10 + size);
  if (flags & 0x80 && major < 4) body = unsync(body);
  let at = 0;
  if (flags & 0x40) at = major === 4 ? safe(body, 0) : u32(body, 0) + 4;   // the extended header
  const idLen = major === 2 ? 3 : 4, headLen = major === 2 ? 6 : 10, out = [];
  while (at + headLen <= body.length && out.length < ID3_FRAMES_MOST) {
    const id = ascii(body, at, idLen);
    if (!/^[A-Z0-9]+$/.test(id)) break;   // padding, or the end
    const n = major === 2 ? (body[at + 3] << 16) | (body[at + 4] << 8) | body[at + 5] : major === 4 ? safe(body, at + 4) : u32(body, at + 4);
    if (at + headLen + n > body.length) break;   // runs past the tag: not believed
    const fmt = major === 2 ? 0 : body[at + 9];
    let d = body.subarray(at + headLen, at + headLen + n);
    at += headLen + n;
    let sealed = false;
    if (major === 3) {
      sealed = !!(fmt & 0xc0);
      if (!sealed && fmt & 0x20) d = d.subarray(1);   // its group's byte
    } else if (major === 4) {
      sealed = !!(fmt & 0x0c);
      if (fmt & 0x40) d = d.subarray(1);   // its group's byte
      if (fmt & 0x04) d = d.subarray(1);   // its method of encryption (sealed: not read)
      if (fmt & 0x01) d = d.subarray(4);   // a data length given before the frame's data
      if (!sealed && (fmt & 0x02 || flags & 0x80)) d = unsync(d);
    }
    out.push({ id, data: d, sealed });
  }
  return out;
}
// MP4 (.m4a, .mp4): the boxes walked by their headers alone along `path`; "meta" is a full box (four bytes of version
// and flags before its boxes) in an MP4, and not in QuickTime. `depth` bounds the nesting.
export function mp4Find(b, start, end, path, depth = 0) {
  if (depth > 8) return null;
  for (let at = start; at + 8 <= end;) {
    let size = u32(b, at), head = 8;
    const type = ascii(b, at + 4, 4);
    if (size === 1) { if (at + 16 > end) return null; size = u32(b, at + 8) * 2 ** 32 + u32(b, at + 12); head = 16; }
    else if (size === 0) size = end - at;
    if (size < head || at + size > end) return null;
    if (type === path[0]) {
      if (path.length === 1) return b.subarray(at + head, at + size);
      const inner = type === 'meta' && at + head + 4 <= end && u32(b, at + head) === 0 ? at + head + 4 : at + head;
      const got = mp4Find(b, inner, at + size, path.slice(1), depth + 1);
      if (got) return got;
    }
    at += size;
  }
  return null;
}
// The boxes directly inside one, each { type, body }.
export function mp4Boxes(b) {
  const out = [];
  for (let at = 0; at + 8 <= b.length;) {
    const size = u32(b, at), type = ascii(b, at + 4, 4);
    if (size < 8 || at + size > b.length) break;
    out.push({ type, body: b.subarray(at + 8, at + size) });
    at += size;
  }
  return out;
}
// An Ogg file's packets run across its pages: the pages' payloads, one after another, of the first stream.
export function oggPayload(b) {
  const parts = [];
  let at = 0, serial = null, len = 0;
  while (at + 27 <= b.length && ascii(b, at, 4) === 'OggS') {
    const segs = b[at + 26], s = u32le(b, at + 14);
    if (at + 27 + segs > b.length) break;
    let n = 0;
    for (let i = 0; i < segs; i++) n += b[at + 27 + i];
    const start = at + 27 + segs;
    if (serial === null) serial = s;
    if (s === serial) { const p = b.subarray(start, Math.min(b.length, start + n)); parts.push(p); len += p.length; }
    at = start + n;
  }
  const out = new Uint8Array(len);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
// ascii() for a long run, without spreading it as arguments all at once.
export function text(b, at, n) { let s = ''; for (let i = at; i < at + n; i += 8192) s += String.fromCharCode(...b.subarray(i, Math.min(at + n, i + 8192))); return s; }

// ---- what a value may be -------------------------------------------------------------------------------------------
const utf8 = new TextDecoder('utf-8'), latin1 = new TextDecoder('latin1');
const enc8 = new TextEncoder();
// Text as kept: no control characters, spaces run together, trimmed, at most FIELD_MOST bytes (cut on a character).
// Cut once, at the last character boundary within FIELD_MOST bytes of its UTF-8 (time in step with its length, however
// long a hostile tag makes it).
export function cleanText(s) {
  const t = String(s ?? '').replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ').replace(/\s+/g, ' ').trim();
  const b = enc8.encode(t);
  if (b.length <= FIELD_MOST) return t;
  let n = FIELD_MOST;
  while (n > 0 && (b[n] & 0xc0) === 0x80) n--;   // b[n] goes on a character begun before it: cut before that one
  return utf8.decode(b.subarray(0, n)).trim();
}
// A number field: the first whole number in it ("3/12" → 3; "2019-05-01" → 2019 for a year), or '' for none.
export function cleanNumber(field, v) {
  if (typeof v === 'number') return Number.isInteger(v) && v > 0 && v < 1e6 ? (field === 'year' && (v < 1000 || v > 9999) ? '' : v) : '';
  const m = String(v ?? '').match(field === 'year' ? /\b(\d{4})\b/ : /\d+/);
  if (!m) return '';
  const n = Number(m[1] ?? m[0]);
  return n > 0 && n < 1e6 ? n : '';
}
export const cleanField = (field, v) => (NUMBER_FIELDS.has(field) ? cleanNumber(field, v) : cleanText(v));
// Only the fields there are, cleaned; empty values left out (what a file says of itself: nothing is not a value).
function tidy(got) {
  const out = {};
  for (const f of FIELDS) { const v = cleanField(f, got[f]); if (v !== '' && v != null) out[f] = v; }
  return out;
}

// ---- ID3 ----------------------------------------------------------------------------------------------------------
const ID3_FIELDS = { TIT2: 'title', TT2: 'title', TPE1: 'artist', TP1: 'artist', TPE2: 'albumArtist', TP2: 'albumArtist', TALB: 'album', TAL: 'album', TRCK: 'track', TRK: 'track', TPOS: 'disc', TPA: 'disc', TYER: 'year', TYE: 'year', TDRC: 'year', TCON: 'genre', TCO: 'genre' };
function id3Text(d) {
  if (!d.length) return '';
  const enc = d[0];
  let b = d.subarray(1), s;
  if (enc === 1) {   // UTF-16 with a byte-order mark
    const be = b[0] === 0xfe && b[1] === 0xff;
    if ((b[0] === 0xff && b[1] === 0xfe) || be) b = b.subarray(2);
    s = new TextDecoder(be ? 'utf-16be' : 'utf-16le').decode(b.subarray(0, b.length & ~1));
  } else if (enc === 2) s = new TextDecoder('utf-16be').decode(b.subarray(0, b.length & ~1));
  else s = (enc === 3 ? utf8 : latin1).decode(b);
  return s.split('\u0000').find((x) => x.trim()) || '';   // ID3v2.4 may hold several values: the first
}
// ID3v1 genres are numbers; "(13)" or "13" in TCON means one of them, and "(13)Britpop" says it in words after. The
// first 80 are named; a number past them names nothing that can be shown, and is left out (words after it are kept).
const GENRES = ['Blues', 'Classic Rock', 'Country', 'Dance', 'Disco', 'Funk', 'Grunge', 'Hip-Hop', 'Jazz', 'Metal', 'New Age', 'Oldies', 'Other', 'Pop', 'R&B', 'Rap', 'Reggae', 'Rock', 'Techno', 'Industrial', 'Alternative', 'Ska', 'Death Metal', 'Pranks', 'Soundtrack', 'Euro-Techno', 'Ambient', 'Trip-Hop', 'Vocal', 'Jazz+Funk', 'Fusion', 'Trance', 'Classical', 'Instrumental', 'Acid', 'House', 'Game', 'Sound Clip', 'Gospel', 'Noise', 'Alternative Rock', 'Bass', 'Soul', 'Punk', 'Space', 'Meditative', 'Instrumental Pop', 'Instrumental Rock', 'Ethnic', 'Gothic', 'Darkwave', 'Techno-Industrial', 'Electronic', 'Pop-Folk', 'Eurodance', 'Dream', 'Southern Rock', 'Comedy', 'Cult', 'Gangsta', 'Top 40', 'Christian Rap', 'Pop/Funk', 'Jungle', 'Native American', 'Cabaret', 'New Wave', 'Psychedelic', 'Rave', 'Showtunes', 'Trailer', 'Lo-Fi', 'Tribal', 'Acid Punk', 'Acid Jazz', 'Polka', 'Retro', 'Musical', 'Rock & Roll', 'Hard Rock'];
const genreOf = (s) => {
  const m = String(s).match(/^\((\d{1,3})\)(.*)$/s) || String(s).match(/^(\d{1,3})()$/);
  return m ? m[2].trim() || GENRES[Number(m[1])] || '' : s;
};
export function id3Meta(tag) {
  const got = {};
  for (const { id, data, sealed } of id3Frames(tag)) {
    const field = ID3_FIELDS[id];
    if (!field || got[field] || sealed) continue;   // compressed or encrypted: not read
    got[field] = field === 'genre' ? genreOf(id3Text(data)) : id3Text(data);
  }
  return tidy(got);
}
// ID3v1: the last 128 bytes of an MP3, "TAG" and fixed fields of Latin-1.
export function id3v1Meta(b) {
  if (b.length < 128 || ascii(b, 0, 3) !== 'TAG') return {};
  const f = (at, n) => latin1.decode(b.subarray(at, at + n)).split('\u0000')[0];
  return tidy({ title: f(3, 30), artist: f(33, 30), album: f(63, 30), year: f(93, 4), track: b[125] === 0 && b[126] ? b[126] : '', genre: GENRES[b[127]] || '' });
}

// ---- MP4 ----------------------------------------------------------------------------------------------------------
const MP4_FIELDS = { '©nam': 'title', '©ART': 'artist', aART: 'albumArtist', '©alb': 'album', trkn: 'track', disk: 'disc', '©day': 'year', '©gen': 'genre' };
// The codec of an MP4's first track with a sample entry: its four letters, after stsd's version, flags, count and the
// entry's size. "mp4a" is AAC (the only lossy sound in an .m4a the browsers play).
export function mp4Codec(moov) {
  const stsd = mp4Find(moov, 0, moov.length, ['moov', 'trak', 'mdia', 'minf', 'stbl', 'stsd']);
  if (!stsd || stsd.length < 16) return '';
  const t = ascii(stsd, 12, 4);
  return t === 'alac' ? 'alac' : t === 'mp4a' ? 'aac' : '';
}
export function mp4Meta(moov) {
  const codec = mp4Codec(moov), with_ = (got) => (codec ? { ...got, [CODEC_FIELD]: codec } : got);
  let ilst = null;
  for (const path of [['moov', 'udta', 'meta', 'ilst'], ['moov', 'meta', 'ilst']]) if ((ilst = mp4Find(moov, 0, moov.length, path))) break;
  if (!ilst) return with_({});
  const got = {};
  for (const { type, body } of mp4Boxes(ilst)) {
    const field = MP4_FIELDS[type];
    if (!field || got[field]) continue;
    const data = mp4Boxes(body).find((x) => x.type === 'data')?.body;
    if (!data || data.length < 8) continue;
    const v = data.subarray(8);   // after its type and locale
    if (type === 'trkn' || type === 'disk') { if (v.length >= 4) got[field] = (v[2] << 8) | v[3]; }
    else got[field] = utf8.decode(v);
  }
  return with_(tidy(got));
}

// ---- Vorbis comments (Ogg Vorbis, Opus, FLAC) ---------------------------------------------------------------------
const VORBIS_FIELDS = { TITLE: 'title', ARTIST: 'artist', ALBUMARTIST: 'albumArtist', 'ALBUM ARTIST': 'albumArtist', ALBUM: 'album', TRACKNUMBER: 'track', DISCNUMBER: 'disc', DATE: 'year', YEAR: 'year', GENRE: 'genre' };
// A comment block from its vendor string on: { vendor length, vendor, count, then each a length and "KEY=value" }. What
// runs past the bytes in hand is left (a picture last in a long block, read only in part, costs nothing).
// vorbisWalk says too whether the block was all in hand (`whole`), so an Ogg file can be read further when not.
export function vorbisWalk(b, at = 0) {
  const got = {};
  if (at + 4 > b.length) return { got, whole: false };
  at += 4 + u32le(b, at);
  if (at + 4 > b.length) return { got, whole: false };
  const count = Math.min(u32le(b, at), 10000);
  at += 4;
  let i = 0;
  for (; i < count && at + 4 <= b.length; i++) {
    const n = u32le(b, at);
    at += 4;
    if (at + n > b.length) break;
    if (n < 512 * 1024) {
      const eq = b.subarray(at, at + Math.min(n, 64)).indexOf(0x3d);   // "=" within the key's first bytes
      if (eq > 0) {
        const field = VORBIS_FIELDS[ascii(b, at, eq).toUpperCase()];
        if (field && !got[field]) got[field] = utf8.decode(b.subarray(at + eq + 1, at + n));
      }
    }
    at += n;
  }
  return { got: tidy(got), whole: i === count };
}
export const vorbisMeta = (b, at = 0) => vorbisWalk(b, at).got;
// An Ogg file's comments from its first bytes: { meta, whole }; `whole` is false when the comment packet goes on past
// them (a picture before the words, as METADATA_BLOCK_PICTURE puts one), so more is read (audioMeta).
export function oggComments(head) {
  const p = oggPayload(head);
  for (const [sig, skip] of [['\u0003vorbis', 7], ['OpusTags', 8]]) {
    for (let i = 0; i + sig.length <= p.length && i < 4096; i++) if (p[i] === sig.charCodeAt(0) && ascii(p, i, sig.length) === sig) { const r = vorbisWalk(p, i + skip); return { meta: r.got, whole: r.whole }; }
  }
  return { meta: {}, whole: true };
}
export const oggMeta = (head) => oggComments(head).meta;

// ---- a sound file -------------------------------------------------------------------------------------------------
// What a sound file says of itself: { title, artist, albumArtist, album, track, disc, year, genre }, each there only if
// it says it. `read(start, end)` gives the bytes from start up to end (fewer at the end of the file); `size` is the
// file's length, or null where it is not known yet, or a function that says it (a reader that learns the length from
// its first answer). Never reads past MAX_TAG, never the sound, never the artwork whole where it can be passed (an
// MP3's tag is read whole: its artwork is inside it; so is an Ogg file's comment packet when a picture comes before
// its words).
async function tagsOf(read, sizeOf) {
  const head = await read(0, 65536);
  const size = typeof sizeOf === 'function' ? sizeOf() : sizeOf;
  if (head.length < 12) return {};
  const sig = ascii(head, 0, 4);
  if (sig.startsWith('ID3')) {
    const n = 10 + safe(head, 6) + (head[5] & 0x10 ? 10 : 0);
    if (n > MAX_TAG) return {};
    return id3Meta(n <= head.length ? head : await read(0, n));
  }
  if (ascii(head, 4, 4) === 'ftyp') {
    for (let at = 0, steps = 0; (size == null || at + 8 <= size) && steps < 64; steps++) {
      const h = at + 16 <= head.length ? head.subarray(at, at + 16) : await read(at, at + 16);
      if (h.length < 8) return {};
      let n = u32(h, 0);
      if (n === 1) n = u32(h, 8) * 2 ** 32 + u32(h, 12);
      if (ascii(h, 4, 4) === 'moov') return n > MAX_TAG ? {} : mp4Meta(await read(at, at + n));
      if (n < 8) return {};
      at += n;   // past "mdat" and the rest by their lengths alone
    }
    return {};
  }
  if (sig === 'OggS') {   // the comment packet runs across pages: read further, four times as much each time, to MAX_TAG
    let b = head;
    for (let n = 65536; ; n *= 4) {
      const r = oggComments(b);
      if (r.whole || b.length < n || n >= MAX_TAG) return r.meta;   // all of it, the file's end, or as much as is read
      b = await read(0, Math.min(MAX_TAG, n * 4));
    }
  }
  if ((sig === 'RIFF' && ascii(head, 8, 4) === 'WAVE') || (sig === 'FORM' && /^AIF[FC]$/.test(ascii(head, 8, 4)))) {   // an ID3 tag in a chunk of its own
    const le = sig === 'RIFF';
    for (let at = 12, steps = 0; (size == null || at + 8 <= size) && steps < 256; steps++) {
      const h = at + 8 <= head.length ? head.subarray(at, at + 8) : await read(at, at + 8);
      if (h.length < 8) return {};
      const id = ascii(h, 0, 4).toLowerCase(), n = le ? u32le(h, 4) : u32(h, 4);
      if (id === 'id3 ') return n > MAX_TAG ? {} : id3Meta(await read(at + 8, at + 8 + n));
      at += 8 + n + (n & 1);
    }
    return {};
  }
  if (sig === 'fLaC') {   // blocks of metadata before the sound: a byte of kind (its top bit: the last) and three of length
    for (let at = 4, steps = 0; (size == null || at + 4 <= size) && steps < 128; steps++) {
      const h = at + 4 <= head.length ? head.subarray(at, at + 4) : await read(at, at + 4);
      if (h.length < 4) return {};
      const n = (h[1] << 16) | (h[2] << 8) | h[3];
      if ((h[0] & 0x7f) === 4) { if (n > MAX_TAG) return {}; return vorbisMeta(at + 4 + n <= head.length ? head.subarray(at + 4, at + 4 + n) : await read(at + 4, at + 4 + n)); }
      if (h[0] & 0x80) break;
      at += 4 + n;   // past a picture by its length
    }
    return {};
  }
  // An MP3 with no ID3v2 tag: ID3v1 in its last 128 bytes, if its length is known.
  if (size != null && size >= 128 && head[0] === 0xff && (head[1] & 0xe0) === 0xe0) return id3v1Meta(await read(size - 128, size));
  return {};
}

// What a sound file says of itself, with its length in whole seconds (`seconds`, where it can be worked out from the
// file's header: audioLength) beside its tags. The first 64 KB are read once for both.
export async function audioMeta(read, sizeOf) {
  let head = null;
  const once = (start, end) => (start === 0 && end === 65536 ? (head ||= read(0, 65536)) : read(start, end));
  const got = await tagsOf(once, sizeOf);
  const secs = await audioLength(once, sizeOf).catch(() => null);
  const n = secs == null ? '' : cleanNumber(LENGTH_FIELD, Math.round(secs));
  return n === '' ? got : { ...got, [LENGTH_FIELD]: n };
}

// ---- a sound file's length (29 November 2026: songs in two formats are one only when their lengths agree) -----------
// In seconds, from the file's header, never the sound: FLAC's stream info, a WAV's byte rate and data chunk, an AIFF's
// frames and rate, MP4's movie header, an MP3's Xing, Info or VBRI frame count (else its size over its bit rate), and
// an Ogg file's last granule over its rate (its last 64 KB read). Null where it cannot be told. `read` and `sizeOf` as
// audioMeta's.
const MP3_RATES = { 1: [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320], 2: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160] };
const MP3_HZ = { 3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000] };
// An 80-bit IEEE extended number (AIFF's sample rate).
function extended(b, at) {
  const exp = ((b[at] & 0x7f) << 8) | b[at + 1], hi = u32(b, at + 2), lo = u32(b, at + 6);
  if (!exp && !hi && !lo) return 0;
  return (hi * 2 ** 32 + lo) * 2 ** (exp - 16383 - 63);
}
const fine = (x) => (Number.isFinite(x) && x > 0 && x < 1e6 ? x : null);
export async function audioLength(read, sizeOf) {
  const head = await read(0, 65536);
  const size = typeof sizeOf === 'function' ? sizeOf() : sizeOf;
  if (head.length < 12) return null;
  const sig = ascii(head, 0, 4);
  if (sig === 'fLaC') {   // STREAMINFO is the first block: the rate in 20 bits, the samples in 36
    if (head.length < 26 || (head[4] & 0x7f) !== 0) return null;
    const d = 8, rate = (head[d + 10] << 12) | (head[d + 11] << 4) | (head[d + 12] >> 4), total = (head[d + 13] & 0x0f) * 2 ** 32 + u32(head, d + 14);
    return rate ? fine(total / rate) : null;
  }
  if ((sig === 'RIFF' && ascii(head, 8, 4) === 'WAVE') || (sig === 'FORM' && /^AIF[FC]$/.test(ascii(head, 8, 4)))) {
    const le = sig === 'RIFF';
    let byteRate = 0;
    for (let at = 12, steps = 0; (size == null || at + 8 <= size) && steps < 256; steps++) {
      const h = at + 26 <= head.length ? head.subarray(at, at + 26) : await read(at, at + 26);
      if (h.length < 8) return null;
      const id = ascii(h, 0, 4), n = le ? u32le(h, 4) : u32(h, 4);
      if (le && id === 'fmt ' && h.length >= 20) byteRate = u32le(h, 16);
      if (le && id === 'data') return byteRate ? fine(n / byteRate) : null;
      if (!le && id === 'COMM' && h.length >= 26) { const frames = u32(h, 10), rate = extended(h, 16); return rate ? fine(frames / rate) : null; }
      at += 8 + n + (n & 1);
    }
    return null;
  }
  if (ascii(head, 4, 4) === 'ftyp') {
    for (let at = 0, steps = 0; (size == null || at + 8 <= size) && steps < 64; steps++) {
      const h = at + 16 <= head.length ? head.subarray(at, at + 16) : await read(at, at + 16);
      if (h.length < 8) return null;
      let n = u32(h, 0);
      if (n === 1) n = u32(h, 8) * 2 ** 32 + u32(h, 12);
      if (ascii(h, 4, 4) === 'moov') {
        if (n > MAX_TAG) return null;
        const moov = await read(at, at + n), mvhd = mp4Find(moov, 0, moov.length, ['moov', 'mvhd']);
        if (!mvhd || mvhd.length < 32) return null;
        const v1 = mvhd[0] === 1, scale = u32(mvhd, v1 ? 20 : 12), dur = v1 ? u32(mvhd, 24) * 2 ** 32 + u32(mvhd, 28) : u32(mvhd, 16);
        return scale ? fine(dur / scale) : null;
      }
      if (n < 8) return null;
      at += n;
    }
    return null;
  }
  if (sig === 'OggS') {   // the last page's granule position over the rate (Opus is always 48 kHz)
    if (size == null) return null;
    let rate = 0;
    const p = oggPayload(head);
    for (let i = 0; i + 16 <= p.length && i < 512; i++) {
      if (p[i] === 1 && ascii(p, i + 1, 6) === 'vorbis') { rate = u32le(p, i + 12); break; }
      if (ascii(p, i, 8) === 'OpusHead') { rate = 48000; break; }
    }
    if (!rate) return null;
    const tail = await read(Math.max(0, size - 65536), size);
    for (let i = tail.length - 27; i >= 0; i--) {
      if (tail[i] === 0x4f && ascii(tail, i, 4) === 'OggS') {
        const g = u32le(tail, i + 6) + u32le(tail, i + 10) * 2 ** 32;
        return fine(g / rate);
      }
    }
    return null;
  }
  // MP3: past an ID3v2 tag to the first frame.
  let at = 0, b = head;
  if (sig.startsWith('ID3')) {
    at = 10 + safe(head, 6) + (head[5] & 0x10 ? 10 : 0);
    if (size != null && at + 4 > size) return null;
    b = at + 200 <= head.length ? head : await read(at, at + 4096);
    if (b !== head) at = 0;
  }
  for (let k = 0; k < 4096 && at + 4 <= b.length; k++, at++) {   // the first frame's sync, a little way in at most
    if (b[at] !== 0xff || (b[at + 1] & 0xe0) !== 0xe0) continue;
    const ver = (b[at + 1] >> 3) & 3, layer = (b[at + 1] >> 1) & 3, rateI = b[at + 2] >> 4, hzI = (b[at + 2] >> 2) & 3;
    if (ver === 1 || layer !== 1 || rateI === 0 || rateI === 15 || hzI === 3) continue;   // layer III only
    const hz = MP3_HZ[ver][hzI], kbps = MP3_RATES[ver === 3 ? 1 : 2][rateI], perFrame = ver === 3 ? 1152 : 576;
    const mono = (b[at + 3] >> 6) === 3, side = ver === 3 ? (mono ? 17 : 32) : (mono ? 9 : 17);
    const x = at + 4 + side;
    if (x + 12 <= b.length && /^(Xing|Info)$/.test(ascii(b, x, 4)) && (b[x + 7] & 1)) return fine((u32(b, x + 8) * perFrame) / hz);
    if (at + 36 + 18 <= b.length && ascii(b, at + 36, 4) === 'VBRI') return fine((u32(b, at + 36 + 14) * perFrame) / hz);
    if (size == null) return null;
    const start = (b === head ? at : 10 + safe(head, 6) + (head[5] & 0x10 ? 10 : 0) + at);
    return fine(((size - start) * 8) / (kbps * 1000));   // a constant bit rate: what follows the tag over it (an ID3v1 tag's 128 bytes are within a second)
  }
  return null;
}

// ---- the details kept: what was read, and what the user said, field by field ----------------------------------------
// An entry: { path, size, changed, read: { field: value }, mine: { field: value }, at: { field: stamp } }. `mine`
// wins over `read` field by field; a field the user emptied is kept as '' (it means "none", and must outvote an older
// value). Stamps are the notes' hybrid clock ("0001760000000000-0002-k3x9a1"), compared as text.
export const STAMP = /^\d{16}-\d{4}-[a-z0-9]{1,16}$/;
export function valueOf(entry, field) {
  if (!entry) return '';
  if (entry.mine && Object.prototype.hasOwnProperty.call(entry.mine, field)) return entry.mine[field];
  return entry.read?.[field] ?? '';
}
export const detailsOf = (entry) => Object.fromEntries([...FIELDS, LENGTH_FIELD, CODEC_FIELD].map((f) => [f, valueOf(entry, f)]).filter(([, v]) => v !== ''));
// An edit applied to an entry (a new one if none): each field changed only if `at` is later than the stamp it has.
// Returns the new entry; the one given is left as it is.
// An entry made by an edit alone has no `read`: nothing was read from its file yet (an empty `read` means it was read
// and says nothing), so the file is still read when it is played or asked about.
export function applyEdit(entry, fields, at) {
  const out = { ...(entry || {}), mine: { ...(entry?.mine || {}) }, at: { ...(entry?.at || {}) } };
  if (!STAMP.test(at)) return out;
  for (const [f, v] of Object.entries(fields || {})) {
    if (!EDITABLE.includes(f)) continue;
    if (out.at[f] && out.at[f] >= at) continue;
    out.mine[f] = cleanField(f, v);
    out.at[f] = at;
  }
  return out;
}
// Two copies of one entry brought together (this device's and the hub's): the later stamp wins field by field; what
// was read is the hub's when it has read the file (an empty `read` included: read, and it says nothing), else this
// device's; neither, none.
export function mergeEntry(a, b) {
  if (!a) return b; if (!b) return a;
  const read = b.read && typeof b.read === 'object' ? b.read : a.read && typeof a.read === 'object' ? a.read : null;
  const out = { ...a, ...b, mine: { ...(a.mine || {}) }, at: { ...(a.at || {}) } };
  if (read) out.read = read; else delete out.read;
  for (const [f, st] of Object.entries(b.at || {})) if (!out.at[f] || st > out.at[f]) { out.at[f] = st; out.mine[f] = b.mine?.[f] ?? ''; }
  return out;
}
// What a selection of entries shares, for a dialog that edits them at once: { field: value } where they all agree,
// { field: SEVERAL } where they differ.
export const SEVERAL = Symbol('several');
export function shared(entries) {
  const out = {};
  for (const f of FIELDS) {
    const vals = new Set(entries.map((e) => String(valueOf(e, f))));
    out[f] = vals.size === 1 ? valueOf(entries[0], f) : SEVERAL;
  }
  return out;
}

// ---- albums, and their order ---------------------------------------------------------------------------------------
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
const fold = (s) => String(s).normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
// A track's number where its tags say none: a number at the start of its name ("03 - Song.mp3").
export const leadingNumber = (name) => { const m = String(name).split('/').pop().match(/^\s*(\d{1,3})(?!\d)/); return m ? Number(m[1]) : null; };
// Tracks in album order: disc, then track (its tag, else the number its name starts with), then the name.
export function trackOrder(items, { detailsFor = () => ({}), nameOf = (it) => it.path } = {}) {
  const key = (it) => { const d = detailsFor(it) || {}; return { disc: Number(d.disc) || 1, track: Number(d.track) || leadingNumber(nameOf(it)) || 1e6 }; };
  return [...items].sort((a, b) => { const x = key(a), y = key(b); return x.disc - y.disc || x.track - y.track || collator.compare(nameOf(a), nameOf(b)); });
}
// Albums: the tracks that share an album and its album artist (else its artist), grouped; a compilation ("Various
// Artists") is one album because its album artist is read first. Tracks with no album are left out (`loose`).
// → { albums: [{ key, album, artist, tracks (in order), latest }], artists: [{ artist, albums: [keys], tracks }], loose }.
export function albumsOf(items, { detailsFor = () => ({}), nameOf = (it) => it.path, latest = () => 0 } = {}) {
  const by = new Map(), loose = [];
  for (const it of items) {
    const d = detailsFor(it) || {}, album = d.album, artist = d.albumArtist || d.artist || '';
    if (!album) { loose.push(it); continue; }
    const key = fold(artist) + '\u0000' + fold(album);
    if (!by.has(key)) by.set(key, { key, album, artist, tracks: [], latest: 0 });
    const a = by.get(key);
    a.tracks.push(it);
    a.latest = Math.max(a.latest, latest(it) || 0);
  }
  const albums = [...by.values()].map((a) => ({ ...a, tracks: trackOrder(a.tracks, { detailsFor, nameOf }) }))
    .sort((a, b) => collator.compare(a.artist, b.artist) || collator.compare(a.album, b.album));
  const byArtist = new Map();
  for (const it of items) {
    const d = detailsFor(it) || {}, artist = d.albumArtist || d.artist;
    if (!artist) continue;
    const k = fold(artist);
    if (!byArtist.has(k)) byArtist.set(k, { artist, albums: new Set(), tracks: [] });
    byArtist.get(k).tracks.push(it);
  }
  for (const a of albums) byArtist.get(fold(a.artist))?.albums.add(a.key);
  const artists = [...byArtist.values()].map((x) => ({ ...x, albums: [...x.albums] })).sort((a, b) => collator.compare(a.artist, b.artist));
  return { albums, artists, loose };
}

// ---- the Studio (decided, A): four fixed rules over Kinds and tags, nothing kept of its own -------------------------
// Each panel: { id, name, one (what one thing in it is called), kinds, tag?, says }. A thing is in a panel when its Kind is one of `kinds` (any Kind, where
// `kinds` is null) and, if `tag`, it carries that tag (or one under it). The tags are ordinary tags: nothing is trusted because of them.
// Songs are Chordbook's (decided 21 November: a song exported from it is a page whose own title is "Chordbook"; the
// caller says which with `song`), and anything tagged #song.
export const STUDIO = [
  { id: 'songs', name: 'Songs', one: 'song', kinds: null, tag: 'song', song: true, says: 'from Chordbook, or tagged #song' },
  { id: 'ideas', name: 'Ideas', one: 'idea', kinds: ['recording', 'clip'], tag: 'idea', says: 'voice memos and clips under #idea' },
  { id: 'mine', name: 'My tracks', one: 'track', kinds: ['music'], tag: 'mine', says: 'music under #mine' },
  { id: 'studying', name: 'Studying', one: 'track', kinds: ['music'], tag: 'studying', says: 'music under #studying, with its timestamps' },
];
// Which of the Studio's panels a thing is in. `kind`: its Kind's id; `tags`: its tags (lower case); `song`: it is a
// song exported from Chordbook.
export function studioPanels(kind, tags, { song = false } = {}) {
  const has = (t) => [...tags].some((x) => x === t || x.startsWith(t + ':'));
  return STUDIO.filter((p) => (!p.kinds || p.kinds.includes(kind)) && ((p.song && song) || !p.tag || has(p.tag))).map((p) => p.id);
}
