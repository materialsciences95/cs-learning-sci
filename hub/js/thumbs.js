// Thumbnails for files that are not pictures (12 November 2026): the artwork inside a sound file, and a page drawn
// small for a markdown document, an HTML page or a source file. Nothing of the reader is in here: app.js says where
// the bytes and the text come from (the server, or the copy kept on this device), and where the picture is shown
// (fileThumb in app.js). `node test/thumbs.mjs` checks the readers below on files made in the test.
//
// Only what is needed is read. A sound file's artwork is near its start (an MP3's ID3 tag, an Ogg file's comment
// header) or in one box of an MP4 (.m4a) whose place the boxes before it say: `read(start, end)` is asked for those
// pieces alone, a range request to the server or a slice of the copy here, never the whole file.

const MAX_TAG = 16 << 20;    // the most of an ID3 tag, an MP4's "moov" box or an Ogg comment that is read for a picture
const ascii = (b, at, n) => String.fromCharCode(...b.subarray(at, at + n));
const u32 = (b, at) => ((b[at] << 24) | (b[at + 1] << 16) | (b[at + 2] << 8) | b[at + 3]) >>> 0;
const u32le = (b, at) => (b[at] | (b[at + 1] << 8) | (b[at + 2] << 16) | (b[at + 3] << 24)) >>> 0;
const safe = (b, at) => ((b[at] & 0x7f) << 21) | ((b[at + 1] & 0x7f) << 14) | ((b[at + 2] & 0x7f) << 7) | (b[at + 3] & 0x7f);   // ID3's "synchsafe" numbers

// What a picture's bytes say it is, whatever its tag claims ("image/jpg", "JPG", or nothing).
export function pictureType(b) {
  if (b[0] === 0xff && b[1] === 0xd8) return 'image/jpeg';
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return 'image/gif';
  if (ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WEBP') return 'image/webp';
  if (ascii(b, 0, 2) === 'BM') return 'image/bmp';
  return '';
}
const picture = (bytes) => { const type = pictureType(bytes); return type && bytes.length > 16 ? { type, bytes } : null; };

// ID3 "unsynchronisation": FF 00 written for FF, so no stray byte looks like the start of an MPEG frame.
function unsync(b) {
  const out = new Uint8Array(b.length);
  let n = 0;
  for (let i = 0; i < b.length; i++) { out[n++] = b[i]; if (b[i] === 0xff && b[i + 1] === 0) i++; }
  return out.subarray(0, n);
}
// Where a frame's text field ends: one zero byte, or two on an even step in UTF-16 (encodings 1 and 2).
function textEnd(d, at, enc) {
  if (enc === 1 || enc === 2) { for (let i = at; i + 1 < d.length; i += 2) if (d[i] === 0 && d[i + 1] === 0) return i + 2; return d.length; }
  const i = d.indexOf(0, at);
  return i < 0 ? d.length : i + 1;
}
// The picture in a whole ID3v2 tag (`tag`: from "ID3" to the end of the tag): the front cover (picture type 3) if it
// has one, else the first picture. Null if none.
export function id3Picture(tag) {
  if (ascii(tag, 0, 3) !== 'ID3') return null;
  const major = tag[3], flags = tag[5], size = Math.min(safe(tag, 6), tag.length - 10);
  let body = tag.subarray(10, 10 + size);
  if (flags & 0x80 && major < 4) body = unsync(body);
  let at = 0;
  if (flags & 0x40) at = major === 4 ? safe(body, 0) : u32(body, 0) + 4;   // the extended header
  const idLen = major === 2 ? 3 : 4, headLen = major === 2 ? 6 : 10;
  let first = null;
  while (at + headLen <= body.length) {
    const id = ascii(body, at, idLen);
    if (!/^[A-Z0-9]+$/.test(id)) break;   // padding, or the end
    const n = major === 2 ? (body[at + 3] << 16) | (body[at + 4] << 8) | body[at + 5] : major === 4 ? safe(body, at + 4) : u32(body, at + 4);
    const fmt = major === 2 ? 0 : body[at + 9];
    let d = body.subarray(at + headLen, at + headLen + n);
    at += headLen + n;
    if (id !== 'APIC' && id !== 'PIC') continue;
    if (major === 4 && fmt & 0x01) d = d.subarray(4);   // a data length given before the frame's data
    if (major === 4 && fmt & 0x02) d = unsync(d);
    if (fmt & 0x0c) continue;   // compressed or encrypted: not read
    const enc = d[0];
    let i = id === 'PIC' ? 4 : d.indexOf(0, 1) + 1;   // after the format ("JPG") or the MIME type
    if (i <= 0) continue;
    const kind = d[i];
    i = textEnd(d, i + 1, enc);   // after the description
    const pic = picture(d.subarray(i));
    if (!pic) continue;
    if (kind === 3) return pic;
    first ||= pic;
  }
  return first;
}

// MP4 (.m4a, .mp4): the boxes at the top level are walked by their headers alone, to "moov"; in it, the iTunes list
// of tags (moov > udta > meta > ilst) holds the artwork as "covr" > "data".
const CONTAINERS = new Set(['moov', 'udta', 'meta', 'ilst', 'covr']);
function mp4Find(b, start, end, path) {
  for (let at = start; at + 8 <= end;) {
    let size = u32(b, at), head = 8;
    const type = ascii(b, at + 4, 4);
    if (size === 1) { size = u32(b, at + 8) * 2 ** 32 + u32(b, at + 12); head = 16; }
    else if (size === 0) size = end - at;
    if (size < head || at + size > end) return null;
    if (type === path[0]) {
      if (path.length === 1) return b.subarray(at + head, at + size);
      // "meta" is a full box (four bytes of version and flags before its boxes) in an MP4; QuickTime's is not.
      const inner = type === 'meta' && u32(b, at + head) === 0 ? at + head + 4 : at + head;
      const got = mp4Find(b, inner, at + size, path.slice(1));
      if (got) return got;
    }
    at += size;
  }
  return null;
}
export function mp4Picture(moov) {
  for (const path of [['moov', 'udta', 'meta', 'ilst', 'covr', 'data'], ['moov', 'meta', 'ilst', 'covr', 'data']]) {
    const data = mp4Find(moov, 0, moov.length, path);
    if (data && data.length > 8) { const pic = picture(data.subarray(8)); if (pic) return pic; }   // after its type and locale
  }
  return null;
}

// FLAC's picture block (as an Ogg file's METADATA_BLOCK_PICTURE comment holds it, in base64).
export function flacPicture(b) {
  let at = 4;
  at += 4 + u32(b, at);    // its MIME type
  at += 4 + u32(b, at);    // its description
  at += 16;                // width, height, depth, colours
  const n = u32(b, at);
  return picture(b.subarray(at + 4, at + 4 + n));
}
// An Ogg file's packets run across its pages: the pages' payloads, one after another, of the first stream.
function oggPayload(b) {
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
const fromBase64 = (s) => { try { const t = atob(s); const b = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) b[i] = t.charCodeAt(i); return b; } catch { return null; } };
// The artwork in the first `b` bytes of an Ogg file: a picture, null if it has none, or { more: n } when its comment
// goes on past what was read (read n bytes and ask again).
export function oggPicture(b, whole) {
  const p = oggPayload(b), key = 'metadata_block_picture=';
  for (let i = 0; i + key.length < p.length; i++) {
    if ((p[i] | 0x20) !== 0x6d) continue;   // "m" or "M"
    if (ascii(p, i, key.length).toLowerCase() !== key) continue;
    const n = u32le(p, i - 4), end = i + n;
    if (end > p.length) return whole ? null : { more: Math.ceil(b.length + (end - p.length) * 1.05) + 65536 };
    const block = fromBase64(text(p, i + key.length, n - key.length).replace(/\s/g, ''));
    return block ? flacPicture(block) : null;
  }
  return null;
}
// ascii() for a long run, without spreading it as arguments all at once.
function text(b, at, n) { let s = ''; for (let i = at; i < at + n; i += 8192) s += String.fromCharCode(...b.subarray(i, Math.min(at + n, i + 8192))); return s; }

// The artwork inside a sound file: { type, bytes } or null. `read(start, end)` gives the bytes from start up to end
// (fewer at the end of the file); `size` is the file's length, or null where it is not known yet.
export async function audioArt(read, size) {
  const head = await read(0, 65536);
  if (head.length < 12) return null;
  let first = null;
  const sig = ascii(head, 0, 4);
  if (sig.startsWith('ID3')) {
    const n = 10 + safe(head, 6) + (head[5] & 0x10 ? 10 : 0);
    if (n > MAX_TAG) return null;
    return id3Picture(n <= head.length ? head : await read(0, n));
  }
  if (ascii(head, 4, 4) === 'ftyp') {
    for (let at = 0; size == null || at + 8 <= size;) {
      const h = at + 16 <= head.length ? head.subarray(at, at + 16) : await read(at, at + 16);
      if (h.length < 8) return null;
      let n = u32(h, 0);
      if (n === 1) n = u32(h, 8) * 2 ** 32 + u32(h, 12);
      if (ascii(h, 4, 4) === 'moov') return n > MAX_TAG ? null : mp4Picture(await read(at, at + n));
      if (n < 8) return null;
      at += n;
    }
    return null;
  }
  if (sig === 'OggS') {
    let b = head, asked = 65536;
    for (;;) {
      const got = oggPicture(b, b.length < asked || (size != null && b.length >= size));
      if (!got || !got.more) return got;
      if (got.more > MAX_TAG || got.more <= b.length) return null;
      b = await read(0, (asked = got.more));
    }
  }
  if (sig === 'RIFF' && ascii(head, 8, 4) === 'WAVE') {   // an ID3 tag in a chunk of its own ("id3 ")
    for (let at = 12; size == null || at + 8 <= size;) {
      const h = at + 8 <= head.length ? head.subarray(at, at + 8) : await read(at, at + 8);
      if (h.length < 8) return null;
      const id = ascii(h, 0, 4).toLowerCase(), n = u32le(h, 4);
      if (id === 'id3 ') return n > MAX_TAG ? null : id3Picture(await read(at + 8, at + 8 + n));
      at += 8 + n + (n & 1);
    }
  }
  if (sig === 'FORM' && /^AIF[FC]$/.test(ascii(head, 8, 4))) {   // AIFF: the same, its chunk "ID3 " and its lengths the other way round
    for (let at = 12; size == null || at + 8 <= size;) {
      const h = at + 8 <= head.length ? head.subarray(at, at + 8) : await read(at, at + 8);
      if (h.length < 8) return null;
      const id = ascii(h, 0, 4).toLowerCase(), n = u32(h, 4);
      if (id === 'id3 ') return n > MAX_TAG ? null : id3Picture(await read(at + 8, at + 8 + n));
      at += 8 + n + (n & 1);
    }
  }
  if (sig === 'fLaC') {   // FLAC: blocks of metadata before the sound, each a byte of kind (its top bit: the last) and three of length
    for (let at = 4; size == null || at + 4 <= size;) {
      const h = at + 4 <= head.length ? head.subarray(at, at + 4) : await read(at, at + 4);
      if (h.length < 4) return null;
      const n = (h[1] << 16) | (h[2] << 8) | h[3];
      if ((h[0] & 0x7f) === 6) {   // a picture; one that is not the front cover is passed over if another follows
        if (n > MAX_TAG) return null;
        const b = at + 4 + n <= head.length ? head.subarray(at + 4, at + 4 + n) : await read(at + 4, at + 4 + n);
        const pic = b.length >= n ? flacPicture(b) : null;
        if (pic && (u32(b, 0) === 3 || h[0] & 0x80)) return pic;
        first ||= pic;
      }
      if (h[0] & 0x80) break;
      at += 4 + n;
    }
    return first;
  }
  return null;
}

// ---- a page drawn small --------------------------------------------------------------------------------------------
// What is drawn: the first blocks of a document, each { k, t } (k: 'h1', 'h2', 'h3', 'p', 'li', 'quote', 'code'), and
// at most one picture ({ k: 'img', src }: its path as written, for app.js to find). As much as fills a small page.
const ENOUGH = 2400;   // characters: more than a thumbnail shows
const tidy = (s) => s.replace(/\s+/g, ' ').trim();
// Markdown, as its lines say: headings, list items, quotes, fenced code, pictures, and paragraphs; front matter left out.
export function markdownPage(md) {
  const out = [], lines = md.replace(/^---\n[\s\S]*?\n---\n/, '').split('\n');
  let para = [], code = null, size = 0, pic = false;
  const push = (b) => { if (b.k === 'img' || b.t) { out.push(b); size += (b.t || '').length; } };
  const flush = () => { if (para.length) push({ k: 'p', t: inline(para.join(' ')) }); para = []; };
  for (const line of lines) {
    if (size > ENOUGH) break;
    if (code) { if (/^\s*(```|~~~)/.test(line)) { push({ k: 'code', t: code.join('\n') }); code = null; } else code.push(line); continue; }
    if (/^\s*(```|~~~)/.test(line)) { flush(); code = []; continue; }
    const h = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
    if (h) { flush(); push({ k: 'h' + Math.min(3, h[1].length), t: inline(h[2]) }); continue; }
    const img = /^\s*!\[[^\]]*\]\(\s*<?([^)\s>]+)/.exec(line);
    if (img) { flush(); if (!pic) { pic = true; push({ k: 'img', src: img[1] }); } continue; }
    const li = /^\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?(.*)$/.exec(line);
    if (li) { flush(); push({ k: 'li', t: inline(li[1]) }); continue; }
    const q = /^\s*>\s?(.*)$/.exec(line);
    if (q) { flush(); push({ k: 'quote', t: inline(q[1]) }); continue; }
    if (!line.trim() || /^\s*([-*_]\s*){3,}$/.test(line) || /^\s*\|?[-:| ]+\|?\s*$/.test(line)) { flush(); continue; }
    para.push(line.trim());
  }
  if (code) push({ k: 'code', t: code.join('\n') });
  flush();
  return out;
}
// The words of a line of markdown, without its marks: links as their words, code and emphasis bare.
function inline(s) {
  return tidy(s.replace(/!\[([^\]]*)\]\([^)]*\)/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/<[^>]+>/g, '').replace(/(\*\*|__|\*|_|`|~~)/g, ''));
}
// An HTML page (a Document, as DOMParser gives it: nothing in it loads or runs), by its elements, in order.
export function htmlPage(doc) {
  const out = [], body = doc.body;
  if (!body) return out;
  let size = 0, pic = false;
  const title = tidy(doc.title || '');
  const walk = (n) => {
    for (const e of n.children) {
      if (size > ENOUGH) return;
      const tag = e.localName;
      if (['script', 'style', 'noscript', 'template', 'nav', 'svg', 'iframe', 'form', 'button', 'select', 'head'].includes(tag) || e.hidden) continue;
      if (tag === 'img') {
        const src = e.getAttribute('src');
        if (!pic && src && !/^data:/.test(src)) { pic = true; out.push({ k: 'img', src }); }
        continue;
      }
      const k = /^h[1-6]$/.test(tag) ? 'h' + Math.min(3, Number(tag[1])) : tag === 'li' ? 'li' : tag === 'pre' ? 'code' : tag === 'blockquote' ? 'quote' : ['p', 'dt', 'dd', 'figcaption', 'td', 'th'].includes(tag) ? 'p' : '';
      if (k) {
        if (!pic) for (const i of e.querySelectorAll('img[src]')) { const src = i.getAttribute('src'); if (src && !/^data:/.test(src)) { pic = true; out.push({ k: 'img', src }); break; } }
        const t = k === 'code' ? e.textContent.replace(/^\n/, '') : tidy(e.textContent);
        if (t) { out.push({ k, t }); size += t.length; }
        continue;
      }
      walk(e);
    }
  };
  walk(body);
  if (!out.length) { const t = tidy(body.textContent || ''); if (t) out.push({ k: 'p', t: t.slice(0, ENOUGH) }); }
  if (title && !out.some((b) => b.k[0] === 'h' && b.t === title)) out.unshift({ k: 'h1', t: title });
  return out;
}
// A source file: its first lines, as they are.
export const codePage = (src) => [{ k: 'code', t: src.split('\n').slice(0, 60).join('\n'), whole: true }];

// The blocks drawn on a canvas as a small page: paper, ink, a heading larger, code on a shaded ground in a fixed-width
// face, and the picture where it came. `pic`: the picture as something drawImage takes (or null). The canvas is
// 360 × 450, about a page's shape; a square card shows its top.
export function drawPage(canvas, blocks, pic, label) {
  const W = 360, H = 450, M = 22, g = canvas.getContext('2d');
  canvas.width = W; canvas.height = H;
  g.fillStyle = '#fffdf8'; g.fillRect(0, 0, W, H);
  const ink = '#2a2622', muted = '#7a7268', SERIF = 'Georgia, "Times New Roman", serif', SANS = '-apple-system, "Segoe UI", Roboto, sans-serif', MONO = 'ui-monospace, Menlo, Consolas, monospace';
  let y = M;
  const lines = (t, font, size, lh, width, max) => {
    g.font = `${font.weight || ''} ${size}px ${font.face}`;
    const words = t.split(' '), out = [];
    let line = '';
    for (const w of words) {
      const next = line ? line + ' ' + w : w;
      if (g.measureText(next).width > width && line) { out.push(line); line = w; if (out.length >= max) break; }
      else line = next;
    }
    if (line && out.length < max) out.push(line);
    return out.map((l) => [l, lh]);
  };
  for (const b of blocks) {
    if (y > H - 20) break;
    if (b.k === 'img') {
      if (!pic) continue;
      const pw = pic.width || pic.naturalWidth, ph = pic.height || pic.naturalHeight;
      if (!pw || !ph) continue;
      const w = Math.min(W - 2 * M, pw), h = Math.min((ph * w) / pw, H * 0.45);
      const dw = (pw * h) / ph;
      g.drawImage(pic, (W - dw) / 2, y, dw, h);
      y += h + 12;
      continue;
    }
    if (b.k === 'code') {
      const rows = b.t.split('\n').slice(0, b.whole ? 40 : 8);
      const fs = b.whole ? 15 : 12, lh = fs + 4, h = rows.length * lh + 12;   // a source file alone on its page: larger
      if (!b.whole) { g.fillStyle = '#efe9df'; g.fillRect(M - 6, y - 2, W - 2 * M + 12, Math.min(h, H - y)); }
      g.fillStyle = ink; g.font = `${fs}px ${MONO}`; g.textBaseline = 'top';
      let ry = y + 4;
      for (const r of rows) { if (ry > H - lh) break; g.fillText(r.replace(/\t/g, '  '), b.whole ? M - 8 : M, ry); ry += lh; }
      y += h + 8;
      continue;
    }
    const style = { h1: [{ face: SERIF, weight: 700 }, 26, 31, 3], h2: [{ face: SERIF, weight: 700 }, 20, 25, 2], h3: [{ face: SANS, weight: 700 }, 15, 20, 2] }[b.k] || [{ face: SERIF }, 14, 20, 6];
    const indent = b.k === 'li' || b.k === 'quote' ? 16 : 0;
    const rows = lines(b.t, style[0], style[1], style[2], W - 2 * M - indent, style[3]);
    g.textBaseline = 'top';
    g.fillStyle = b.k === 'quote' ? muted : ink;
    if (b.k === 'li') g.fillText('•', M + 2, y);
    if (b.k === 'quote') { g.fillStyle = '#d8cfc2'; g.fillRect(M, y, 3, rows.length * style[2]); g.fillStyle = muted; }
    for (const [r, lh] of rows) { g.fillText(r, M + indent, y); y += lh; }
    y += b.k[0] === 'h' ? 6 : 8;
  }
  if (label) {   // the kind of file, small, at the foot: "MD", "HTML", "C"
    g.font = `600 11px ${SANS}`;
    const w = g.measureText(label).width + 12;
    g.fillStyle = 'rgba(255,253,248,.92)'; g.fillRect(W - w - 8, H - 26, w, 18);
    g.fillStyle = muted; g.textBaseline = 'middle'; g.fillText(label, W - w - 2, H - 17);
  }
  return canvas;
}

// ---- thumbnails hidden, the same on every device ------------------------------------------------------------------
// The hub keeps them in its settings (hub.json's "thumbsOff"; server-cpp/API.md): [{ target, ts, off }], where target
// is a file's or a book's path or a folder's ending in "/", ts when it was last changed, off whether it is hidden. A
// thumbnail brought back stays listed with off false, so that a device that hid it while out of reach and sends its list
// later does not hide it again: of two entries for one target, the later is kept.
export function validOff(list) {
  if (!Array.isArray(list)) return null;
  return list.filter((x) => x && typeof x.target === 'string' && x.target && x.target.length <= 1000 && !/[\u0000-\u001f\u007f]/.test(x.target) && typeof x.off === 'boolean')
    .map((x) => ({ target: x.target, ts: typeof x.ts === 'number' && x.ts >= 0 ? x.ts : 0, off: x.off }));
}
export function mergeOff(...lists) {
  const by = new Map();
  for (const list of lists) for (const x of validOff(list) || []) { const had = by.get(x.target); if (!had || x.ts >= had.ts) by.set(x.target, x); }
  return [...by.values()].slice(0, 5000);
}

// A folder's picture, chosen (12 November 2026, asked): hub.json's "folderPics", [{ folder, pick, ts }]. `folder` its
// path ending in "/"; `pick` "" (the picture the reader finds), "*" (a different one of its pictures each visit) or the
// path of a file in it; `ts` when it was last changed. Cleaned as the server cleans it (hub.cpp), and merged, a folder
// seen twice keeping the later, as the hidden thumbnails are.
const plainText = (s) => typeof s === 'string' && s.length <= 1000 && !/[\u0000-\u001f\u007f]/.test(s);
export function validPicks(list) {
  if (!Array.isArray(list)) return null;
  return list.filter((x) => x && plainText(x.folder) && x.folder.length > 1 && x.folder.endsWith('/') && plainText(x.pick)
    && (x.pick === '' || x.pick === '*' || (x.pick.startsWith(x.folder) && x.pick.length > x.folder.length && !x.pick.endsWith('/'))))
    .map((x) => ({ folder: x.folder, pick: x.pick, ts: typeof x.ts === 'number' && x.ts >= 0 ? x.ts : 0 }));
}
export function mergePicks(...lists) {
  const by = new Map();
  for (const list of lists) for (const x of validPicks(list) || []) { const had = by.get(x.folder); if (!had || x.ts >= had.ts) by.set(x.folder, x); }
  return [...by.values()].slice(0, 5000);
}
// One of `list` at random: `rand` a number in [0, 1) (Math.random, or a fixed one in a test).
export const pickOne = (list, rand = Math.random()) => (list.length ? list[Math.min(list.length - 1, Math.floor(rand * list.length))] : undefined);
// A copy of `list` in random order (Fisher–Yates): a collection's picture is the first of its documents, so shuffled (randomOrder),
// that has one (13 November 2026, asked). `rand` gives numbers in [0, 1): Math.random, or a fixed run in a test.
export function randomOrder(list, rand = Math.random) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) { const j = Math.min(i, Math.floor(rand() * (i + 1))); [out[i], out[j]] = [out[j], out[i]]; }
  return out;
}
