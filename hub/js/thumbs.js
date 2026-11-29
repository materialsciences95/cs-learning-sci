// Thumbnails for files that are not pictures (12 November 2026): the artwork inside a sound file, and a page drawn
// small for a markdown document, an HTML page or a source file. Nothing of the reader is in here: app.js says where
// the bytes and the text come from (the server, or the copy kept on this device), and where the picture is shown
// (fileThumb in app.js). `node test/thumbs.mjs` checks the readers below on files made in the test.
//
// Only what is needed is read. A sound file's artwork is near its start (an MP3's ID3 tag, an Ogg file's comment
// header) or in one box of an MP4 (.m4a) whose place the boxes before it say: `read(start, end)` is asked for those
// pieces alone, a range request to the server or a slice of the copy here, never the whole file.

import { MAX_TAG, ascii, u32, u32le, safe, textEnd, mp4Find, oggPayload, text, id3Frames } from './meta.js';   // the walking shared with the details (step 6)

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

// The picture in a whole ID3v2 tag (`tag`: from "ID3" to the end of the tag): the front cover (picture type 3) if it
// has one, else the first picture. Null if none.
export function id3Picture(tag) {
  let first = null;
  for (const { id, data: d, sealed } of id3Frames(tag)) {   // the frames walked as the details are (meta.js)
    if ((id !== 'APIC' && id !== 'PIC') || sealed || d.length < 2) continue;   // compressed or encrypted: not read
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
const fromBase64 = (s) => { try { const t = atob(s); const b = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) b[i] = t.charCodeAt(i); return b; } catch { return null; } };
// The artwork in the first `b` bytes of an Ogg file: a picture (the front cover, picture type 3, if there is one; else
// the first), null if it has none, or { more: n } when a comment goes on past what was read before any picture was
// found (read n bytes and ask again). Until 28 November 2026 the first picture was taken, whatever its type.
export function oggPicture(b, whole) {
  const p = oggPayload(b), key = 'metadata_block_picture=';
  let first = null;
  for (let i = 0; i + key.length < p.length; i++) {
    if ((p[i] | 0x20) !== 0x6d) continue;   // "m" or "M"
    if (ascii(p, i, key.length).toLowerCase() !== key) continue;
    const n = u32le(p, i - 4), end = i + n;
    if (end > p.length) return first || (whole ? null : { more: Math.ceil(b.length + (end - p.length) * 1.05) + 65536 });
    const block = fromBase64(text(p, i + key.length, n - key.length).replace(/\s/g, ''));
    const pic = block && block.length >= 4 ? flacPicture(block) : null;
    if (pic && u32(block, 0) === 3) return pic;
    first ||= pic;
    i = end - 1;
  }
  return first;
}
// The artwork inside a sound file: { type, bytes } or null. `read(start, end)` gives the bytes from start up to end
// (fewer at the end of the file); `size` is the file's length, or null where it is not known yet, or a function that
// says it as it is known (a reader learns it with its first answer: passed as a number, it stayed the null it began as
// and no walk below was bounded by it, 28 November 2026). The walks over boxes, chunks and blocks are bounded in steps
// too, as the details' are (meta.js), so a damaged file of many small chunks is not read a piece at a time to its end.
const ART_STEPS = 256;
export async function audioArt(read, size0) {
  const sz = typeof size0 === 'function' ? size0 : () => size0;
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
    for (let at = 0, steps = 0; (sz() == null || at + 8 <= sz()) && steps++ < ART_STEPS;) {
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
      const got = oggPicture(b, b.length < asked || (sz() != null && b.length >= sz()));
      if (!got || !got.more) return got;
      if (got.more > MAX_TAG || got.more <= b.length) return null;
      b = await read(0, (asked = got.more));
    }
  }
  if (sig === 'RIFF' && ascii(head, 8, 4) === 'WAVE') {   // an ID3 tag in a chunk of its own ("id3 ")
    for (let at = 12, steps = 0; (sz() == null || at + 8 <= sz()) && steps++ < ART_STEPS;) {
      const h = at + 8 <= head.length ? head.subarray(at, at + 8) : await read(at, at + 8);
      if (h.length < 8) return null;
      const id = ascii(h, 0, 4).toLowerCase(), n = u32le(h, 4);
      if (id === 'id3 ') return n > MAX_TAG ? null : id3Picture(await read(at + 8, at + 8 + n));
      at += 8 + n + (n & 1);
    }
  }
  if (sig === 'FORM' && /^AIF[FC]$/.test(ascii(head, 8, 4))) {   // AIFF: the same, its chunk "ID3 " and its lengths the other way round
    for (let at = 12, steps = 0; (sz() == null || at + 8 <= sz()) && steps++ < ART_STEPS;) {
      const h = at + 8 <= head.length ? head.subarray(at, at + 8) : await read(at, at + 8);
      if (h.length < 8) return null;
      const id = ascii(h, 0, 4).toLowerCase(), n = u32(h, 4);
      if (id === 'id3 ') return n > MAX_TAG ? null : id3Picture(await read(at + 8, at + 8 + n));
      at += 8 + n + (n & 1);
    }
  }
  if (sig === 'fLaC') {   // FLAC: blocks of metadata before the sound, each a byte of kind (its top bit: the last) and three of length
    for (let at = 4, steps = 0; (sz() == null || at + 4 <= sz()) && steps++ < ART_STEPS;) {
      const h = at + 4 <= head.length ? head.subarray(at, at + 4) : await read(at, at + 4);
      if (h.length < 4) return null;
      const n = (h[1] << 16) | (h[2] << 8) | h[3];
      if ((h[0] & 0x7f) === 6) {   // a picture; one that is not the front cover is passed over if another follows
        if (n > MAX_TAG) return null;
        const b = at + 4 + n <= head.length ? head.subarray(at + 4, at + 4 + n) : await read(at + 4, at + 4 + n);
        const pic = b.length >= n ? flacPicture(b) : null;
        if (pic && u32(b, 0) === 3) return pic;   // the front cover; any other only if none comes (the last block's was taken over an earlier one before)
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
