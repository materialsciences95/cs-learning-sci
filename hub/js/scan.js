// Scanning: photographs of pages (printed or handwritten) made into one PDF, on this device, with the server or
// without it. Each photo becomes a page: turned upright as the camera recorded it, made smaller (a 12-megapixel photo
// to about 2000 pixels on its long side), optionally cleaned up as a scan (greyscale, paper pushed to white), and
// stored as a JPEG, which a PDF holds as it is. With text recognition, the words found on each page are written into
// the PDF as invisible text over where they are in the picture, as a scanner's "searchable PDF" (or OCRmyPDF) has
// them: the PDF then has a text layer like any other, so PDF.js, the document engine, find, highlights and notes take
// it as they take a typed PDF, with no change to any of them.
//
// Text recognition is Tesseract (tesseract.js, Apache-2.0), run in a worker on this device: its files (about 7 MB:
// the WebAssembly, its worker, and the English model) come from the hub under /vendor/ocr/ and are kept by the
// service worker the first time they are used, so it works offline after that. Printed text is read well; handwriting
// poorly (neat print-like writing partly, cursive mostly not): each page's mean confidence is given so the reader can
// say so.
//
// Nothing here knows about the reader: it takes Files (or Blobs) and gives a Blob. So it can move into the document
// engine (marginalia-engine/scan) as it is, for OSL too (TODO.md, "Scanning").

// ---- the pages ----------------------------------------------------------------------------------------------------

// How a page is cleaned up: "none" (as photographed, in colour, only made smaller), "scan" (greyscale, the paper made
// white) or "bw" (as "scan", then each pixel black or white: the smallest file, but pencil and pale ink can lose
// strokes). The older true and false are "scan" and "none". Ordered from least to most: a page already cleaned can be
// cleaned more without its photo as taken, never less.
export const CLEAN = ['none', 'scan', 'bw'];
export const cleanMode = (c) => (c === true ? 'scan' : !c ? 'none' : CLEAN.includes(c) ? c : 'scan');
const turnOf = (t) => ((Math.round((+t || 0) / 90) * 90) % 360 + 360) % 360;

// A photo drawn upright on a canvas no larger than `maxSide` on its long side, then turned `rotate` degrees clockwise
// (0, 90, 180 or 270) and cleaned up as `clean` says. An <img> applies the photo's EXIF orientation (every current
// browser does, and drawImage of it keeps that), where createImageBitmap does not everywhere; the turn is on top of
// it. Throws when the browser cannot read the file as a picture (HEIC outside Safari, a broken file).
export async function pagePicture(file, { maxSide = 2000, clean = true, rotate = 0 } = {}) {
  const url = URL.createObjectURL(file), mode = cleanMode(clean), turn = turnOf(rotate);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    try { await img.decode(); } catch { throw new Error(`“${file.name || 'picture'}” could not be read as a picture by this browser`); }
    const w0 = img.naturalWidth, h0 = img.naturalHeight;
    if (!w0 || !h0) throw new Error(`“${file.name || 'picture'}” has no size`);
    const k = Math.min(1, maxSide / Math.max(w0, h0));
    const w = Math.max(1, Math.round(w0 * k)), h = Math.max(1, Math.round(h0 * k));
    const side = turn % 180 ? [h, w] : [w, h];
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = side;
    const g = canvas.getContext('2d', { willReadFrequently: mode !== 'none' });
    g.fillStyle = '#fff';
    g.fillRect(0, 0, canvas.width, canvas.height);   // a transparent PNG on white, not black (JPEG has no transparency)
    g.imageSmoothingQuality = 'high';
    if (turn) { g.translate(canvas.width / 2, canvas.height / 2); g.rotate((turn * Math.PI) / 180); g.drawImage(img, -w / 2, -h / 2, w, h); g.setTransform(1, 0, 0, 1, 0, 0); }
    else g.drawImage(img, 0, 0, w, h);
    img.src = '';   // the decoded photo let go now, not when the collector comes (WebKit keeps it until then)
    if (mode !== 'none') cleanUp(g, canvas.width, canvas.height, mode);
    return canvas;
  } finally { URL.revokeObjectURL(url); }
}
// A canvas turned `rotate` degrees clockwise onto a new one, the old one's pixels let go: so a photo decoded once can
// be kept as taken and turned without being decoded again. The same canvas back when there is no turn.
export function turnCanvas(src, rotate) {
  const turn = turnOf(rotate);
  if (!turn) return src;
  const c = document.createElement('canvas'), w = src.width, h = src.height;
  [c.width, c.height] = turn % 180 ? [h, w] : [w, h];
  const g = c.getContext('2d');
  g.translate(c.width / 2, c.height / 2);
  g.rotate((turn * Math.PI) / 180);
  g.drawImage(src, -w / 2, -h / 2);
  src.width = src.height = 0;
  return c;
}

// As a scan: greyscale, and the levels stretched so the darkest 1% is black and the paper (what is at or above the
// 88th percentile of brightness: on a page of text, most of it is paper) is white. Shadows and a yellowish light go;
// ink stays. With `mode` "bw", each pixel then goes to black or white at the split between ink and paper that Otsu's
// method finds on the stretched levels. Done in place, on the canvas's own pixels; "none" leaves them.
export function cleanUp(g, w, h, mode = 'scan') {
  mode = cleanMode(mode);
  if (mode === 'none') return;
  const img = g.getImageData(0, 0, w, h), px = img.data, n = w * h, hist = new Uint32Array(256);
  for (let i = 0; i < px.length; i += 4) {
    const y = (px[i] * 77 + px[i + 1] * 150 + px[i + 2] * 29) >> 8;
    px[i] = y;
    hist[y]++;
  }
  const at = (q) => { let s = 0; for (let v = 0; v < 256; v++) { s += hist[v]; if (s >= q * n) return v; } return 255; };
  const lo = at(0.01), hi = Math.max(lo + 16, at(0.88));
  const map = new Uint8ClampedArray(256);
  for (let v = 0; v < 256; v++) map[v] = ((v - lo) * 255) / (hi - lo);
  if (mode === 'bw') {
    const after = new Float64Array(256);
    for (let v = 0; v < 256; v++) after[map[v]] += hist[v];
    const t = otsu(after, n);
    for (let v = 0; v < 256; v++) map[v] = map[v] > t ? 255 : 0;
  }
  for (let i = 0; i < px.length; i += 4) { const y = map[px[i]]; px[i] = px[i + 1] = px[i + 2] = y; }
  g.putImageData(img, 0, 0);
}
// A page as photographed, sharpened a little where it is drawn (the reader does this on the canvas PDF.js drew, so a
// scan already made is sharpened too, and nothing in the file changes): each pixel pushed away from the mean of its four
// neighbours by `amount` (an unsharp mask of radius one), in colour, edges left as they are. Flat paper is unchanged;
// the edges of letters, softened by the camera and by making the photo smaller, come back crisper. In place.
export function sharpen(g, w, h, amount = 0.5) {
  if (!(amount > 0) || w < 3 || h < 3) return;
  const img = g.getImageData(0, 0, w, h), px = img.data, src = new Uint8ClampedArray(px), row = w * 4, k = 1 + 4 * amount;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1, i = y * row + 4; x < w - 1; x++, i += 4) {
      for (let c = 0; c < 3; c++) {
        const j = i + c;
        px[j] = src[j] * k - amount * (src[j - 4] + src[j + 4] + src[j - row] + src[j + row]);
      }
    }
  }
  g.putImageData(img, 0, 0);
}
// The level that best splits a histogram of `n` pixels in two (Otsu, 1979: the most variance between the two halves).
// Values above it are paper.
export function otsu(hist, n) {
  let sum = 0;
  for (let v = 0; v < 256; v++) sum += v * hist[v];
  let below = 0, sumBelow = 0, best = -1, t = 127;
  for (let v = 0; v < 256; v++) {
    below += hist[v];
    if (!below) continue;
    const above = n - below;
    if (!above) break;
    sumBelow += v * hist[v];
    const d = sumBelow / below - (sum - sumBelow) / above, between = below * above * d * d;
    if (between > best) { best = between; t = v; }
  }
  return t;
}

// The canvas as a JPEG Blob.
export function jpegOf(canvas, quality = 0.8) {
  return new Promise((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error('the page could not be made into a JPEG'))), 'image/jpeg', quality));
}

// ---- text recognition --------------------------------------------------------------------------------------------

// Whether this browser runs WebAssembly SIMD (every current browser; Safari since 16.4): the faster of Tesseract's
// two builds is used where it does. The module tested is the smallest that uses a SIMD instruction.
const simd = () => {
  try { return WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11])); } catch { return false; }
};

// The files text recognition needs, as the hub serves them (server-cpp/src/hub.cpp, /vendor/ocr/): the ones this
// device would use. Fetched ahead (keepOcr) so it is known before starting whether recognition will work offline.
export const ocrFiles = (base = '/vendor/ocr/') => [base + 'tesseract.esm.min.js', base + 'worker.min.js', base + (simd() ? 'tesseract-core-simd-lstm.wasm.js' : 'tesseract-core-lstm.wasm.js'), base + 'eng.traineddata.gz'];

// A Tesseract worker for English, started from the hub's copy of its files. `progress(fraction, what)` is told how
// the current page is going. recognize(canvas) gives the words, each with its box in the canvas's pixels and the
// line it is on, and the page's mean confidence (0–100). end() lets the worker (and its memory, 100 MB or more) go.
export async function startOcr({ base = '/vendor/ocr/', progress = () => {} } = {}) {
  const files = ocrFiles(base);
  const mod = await import(files[0]), createWorker = mod.createWorker || mod.default?.createWorker;   // its ESM build exports one default
  const worker = await createWorker('eng', 1, {   // 1: the LSTM engine alone, which the "-lstm" builds are made for
    workerPath: files[1], corePath: files[2], langPath: base.replace(/\/$/, ''),
    workerBlobURL: false,   // the reader's policy runs workers from this server only, never from a blob: URL
    cacheMethod: 'none',    // the service worker keeps the model; not a second copy in IndexedDB
    gzip: true,
    logger: (m) => { if (m.status === 'recognizing text') progress(m.progress || 0, m.status); },
  });
  return {
    async recognize(canvas) {
      const { data } = await worker.recognize(canvas, {}, { text: false, tsv: true });
      return { ...wordsOfTsv(data.tsv || ''), confidence: data.confidence ?? null };
    },
    end: () => worker.terminate().catch(() => {}),
  };
}

// Tesseract's TSV (one row per page, block, paragraph, line and word: level, page, block, paragraph, line, word,
// left, top, width, height, confidence, text) as words with boxes, each with the box of the line it is on.
export function wordsOfTsv(tsv) {
  const lines = new Map(), words = [];
  for (const row of tsv.split('\n')) {
    const c = row.split('\t');
    if (c.length < 12 || !/^\d+$/.test(c[0])) continue;
    const level = +c[0], key = c.slice(1, 5).join('.'), box = { x: +c[6], y: +c[7], w: +c[8], h: +c[9] };
    if (level === 4) lines.set(key, box);
    else if (level === 5) {
      const text = c.slice(11).join('\t').trim(), conf = +c[10];
      if (text && conf >= 0) words.push({ text, conf, ...box, line: key });
    }
  }
  for (const w of words) w.lineBox = lines.get(w.line) || { x: w.x, y: w.y, w: w.w, h: w.h };
  return { words };
}

// ---- the PDF ------------------------------------------------------------------------------------------------------

// The words in WinAnsiEncoding, the encoding of the standard typefaces, which every PDF reader knows: ASCII and
// Latin-1 as they are, the typographic quotes, dashes, bullet, ellipsis and euro sign at their places, anything else
// as "?" (scripts other than Latin are not recognised by the English model anyway).
const WIN = { 0x20ac: 0x80, 0x201a: 0x82, 0x192: 0x83, 0x201e: 0x84, 0x2026: 0x85, 0x2020: 0x86, 0x2021: 0x87, 0x2c6: 0x88, 0x2030: 0x89, 0x160: 0x8a, 0x2039: 0x8b, 0x152: 0x8c, 0x17d: 0x8e,
  0x2018: 0x91, 0x2019: 0x92, 0x201c: 0x93, 0x201d: 0x94, 0x2022: 0x95, 0x2013: 0x96, 0x2014: 0x97, 0x2dc: 0x98, 0x2122: 0x99, 0x161: 0x9a, 0x203a: 0x9b, 0x153: 0x9c, 0x17e: 0x9e, 0x178: 0x9f };
export function winAnsi(s) {
  const out = [];
  for (const ch of s.normalize('NFC')) {
    const u = ch.codePointAt(0);
    out.push((u >= 0x20 && u < 0x7f) || (u >= 0xa0 && u <= 0xff) ? u : WIN[u] || 0x3f);
  }
  return out;
}
const hex = (bytes) => '<' + bytes.map((b) => b.toString(16).padStart(2, '0')).join('') + '>';
const num = (x) => (Math.round(x * 100) / 100).toString();

// Every character of the hidden text is given the same width (half its size), so the width of a word as set is known
// here exactly, and each word is stretched (Tz) to the width of its box in the picture: a selection or a highlight
// then covers the word as it is seen. The PDF readers take these widths (/Widths) for a typeface not embedded.
const ADVANCE = 0.5;

// A PDF of the pages, each { jpeg: Blob, width, height (pixels), words? (from recognize) }. Each page is as wide as a
// US Letter page (8.5 inches) on its shorter side, the picture filling it. The JPEGs are put in as they are
// (DCTDecode): the PDF is a Blob of their Blobs and a few small strings, so no page is copied or held twice.
// `title` is the document's title (its Info dictionary). `files`, [{ name, blob, type }], are put in as embedded files
// (the catalogue's /Names /EmbeddedFiles): the scan's recipe and the photos as taken, which readScan reads back; other
// readers show them at most as attachments, and PDF.js and the document engine draw and read the pages as before.
export const RECIPE = 'cs-learning-scan.json';
export function makePdf(pages, { title = 'Scan', producer = 'cs-learning hub', files = [] } = {}) {
  const enc = new TextEncoder(), parts = [], offsets = [];
  let at = 0;
  const put = (x) => { const p = typeof x === 'string' ? enc.encode(x) : x; parts.push(p); at += p.size ?? p.length; };
  const obj = (n, body) => { offsets[n] = at; put(`${n} 0 obj\n`); for (const b of [].concat(body)) put(b); put('\nendobj\n'); };
  const stream = (n, dict, data) => obj(n, [`<< ${dict} /Length ${data.size ?? data.length} >>\nstream\n`, data, '\nendstream']);

  // 1 catalog, 2 pages, 3 the hidden text's typeface, 4 info; then per page: the page, its picture, its contents; then
  // per embedded file: its file specification and its stream. A name tree's names are in order (PDF 32000, 7.9.6).
  const first = 5, kids = pages.map((_, i) => `${first + i * 3} 0 R`), attached = first + pages.length * 3;
  const named = [...files].sort((x, y) => (x.name < y.name ? -1 : x.name > y.name ? 1 : 0));
  const size = attached + named.length * 2;
  put('%PDF-1.4\n');
  put(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));   // the comment that says the file holds binary data
  const names = named.length ? ` /Names << /EmbeddedFiles << /Names [${named.map((f, i) => `${hex(winAnsi(f.name))} ${attached + i * 2} 0 R`).join(' ')}] >> >>` : '';
  obj(1, `<< /Type /Catalog /Pages 2 0 R${names} >>`);
  obj(2, `<< /Type /Pages /Count ${pages.length} /Kids [${kids.join(' ')}] >>`);
  obj(3, `<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding /FirstChar 32 /LastChar 255 /Widths [${Array(224).fill(ADVANCE * 1000).join(' ')}] >>`);
  const date = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
  obj(4, `<< /Title ${hex(winAnsi(title))} /Producer ${hex(winAnsi(producer))} /CreationDate (D:${date}Z) >>`);

  pages.forEach((p, i) => {
    const n = first + i * 3, k = 612 / Math.min(p.width, p.height), W = p.width * k, H = p.height * k;
    obj(n, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${num(W)} ${num(H)}] /Resources << /XObject << /Im0 ${n + 1} 0 R >> /Font << /F1 3 0 R >> >> /Contents ${n + 2} 0 R >>`);
    stream(n + 1, `/Type /XObject /Subtype /Image /Width ${p.width} /Height ${p.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode`, p.jpeg);
    stream(n + 2, '', enc.encode(contents(p.words || [], k, W, H)));
  });
  named.forEach((f, i) => {
    const n = attached + i * 2, data = typeof f.blob === 'string' ? enc.encode(f.blob) : f.blob, len = data.size ?? data.length;
    obj(n, `<< /Type /Filespec /F ${hex(winAnsi(f.name))} /UF ${hex(winAnsi(f.name))} /EF << /F ${n + 1} 0 R >> >>`);
    stream(n + 1, `/Type /EmbeddedFile /Subtype /${(f.type || 'application/octet-stream').replace('/', '#2F')} /Params << /Size ${len} >>`, data);
  });

  const xref = at;
  put(`xref\n0 ${size}\n0000000000 65535 f \n`);
  for (let n = 1; n < size; n++) put(String(offsets[n]).padStart(10, '0') + ' 00000 n \n');
  put(`trailer\n<< /Size ${size} /Root 1 0 R /Info 4 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(parts, { type: 'application/pdf' });
}

// A page's contents: the picture over the whole page, then each word, invisible (3 Tr), set on its line's baseline at
// the line's height, from the left of its box, stretched to its width. `k` is points per pixel.
function contents(words, k, W, H) {
  const out = [`q ${num(W)} 0 0 ${num(H)} 0 0 cm /Im0 Do Q`];
  if (words.length) {
    out.push('BT 3 Tr');
    for (const w of words) {
      const codes = winAnsi(w.text);
      if (!codes.length) continue;
      const lb = w.lineBox, size = Math.max(1, lb.h * k * 0.9);
      const base = H - (lb.y + lb.h) * k + lb.h * k * 0.18;   // the line's foot, raised by about its descenders
      const tz = (100 * w.w * k) / (codes.length * ADVANCE * size);
      out.push(`/F1 ${num(size)} Tf ${num(tz)} Tz 1 0 0 1 ${num(w.x * k)} ${num(base)} Tm ${hex(codes)} Tj`);
    }
    out.push('ET');
  }
  return out.join('\n');
}

// ---- a scan made here, read back ----------------------------------------------------------------------------------

// The words written by `contents`, read back into words in the picture's pixels (as recognised, to a hundredth of a
// point): the inverse of contents. Lines that are not of that shape are passed over.
const UNWIN = Object.fromEntries(Object.entries(WIN).map(([u, b]) => [b, +u]));
export function wordsOfContents(text, width, height) {
  const k = 612 / Math.min(width, height), H = height * k, words = [];
  const re = /\/F1 ([\d.]+) Tf ([\d.]+) Tz 1 0 0 1 (-?[\d.]+) (-?[\d.]+) Tm <([0-9a-f]*)> Tj/g;
  for (let m; (m = re.exec(text));) {
    const size = +m[1], tz = +m[2], x = +m[3], base = +m[4], codes = m[5].match(/../g) || [];
    if (!codes.length) continue;
    const s = codes.map((c) => { const b = parseInt(c, 16); return String.fromCodePoint(UNWIN[b] ?? b); }).join('');
    const lh = size / (0.9 * k), ly = (H - base + lh * k * 0.18) / k - lh;
    const wx = x / k, ww = (tz * codes.length * ADVANCE * size) / (100 * k);
    words.push({ text: s, conf: null, x: wx, y: ly, w: ww, h: lh, lineBox: { x: wx, y: ly, w: ww, h: lh } });
  }
  return words;
}

// A PDF laid out as makePdf lays it out, opened for reading object by object: `text(a, b)` gives the bytes from a to b
// as latin1 text (a Blob's slice, or a request for that range). Its cross-reference table and the head of each object
// read are all that is read. `null` when the file is not so laid out.
async function scanObjects(size, text) {
  if (!size || size < 64) return null;
  if (!(await text(0, 9)).startsWith('%PDF-1.')) return null;
  const tail = await text(Math.max(0, size - 1024), size);
  const sx = /startxref\s+(\d+)\s+%%EOF\s*$/.exec(tail);
  if (!sx) return null;
  const xref = +sx[1];
  const head = await text(xref, Math.min(size, xref + 32));
  const xh = /^xref\n0 (\d+)\n/.exec(head);
  if (!xh) return null;
  const count = +xh[1];
  if (count < 5 || count > 100000) return null;
  const table = await text(xref + xh[0].length, xref + xh[0].length + count * 20);
  const off = [];
  for (let n = 0; n < count; n++) { const e = table.slice(n * 20, n * 20 + 20); if (!/^\d{10} \d{5} [nf] \n$/.test(e)) return null; off[n] = +e.slice(0, 10); }
  const ends = [...off.slice(1), xref].sort((x, y) => x - y);
  const endOf = (n) => ends.find((e) => e > off[n]) ?? xref;
  // An object: its dictionary's text and, for a stream, where its data is (not read).
  const object = async (n) => {
    if (!(n > 0 && n < count)) throw new Error('no object ' + n);
    const at = off[n], end = endOf(n), first = await text(at, Math.min(end, at + 4096));
    if (!first.startsWith(`${n} 0 obj\n`)) throw new Error('object ' + n + ' is not where the table says');
    const s = first.indexOf('>>\nstream\n');
    if (s < 0) return { dict: end - at <= 4096 ? first : await text(at, end) };
    const len = /\/Length (\d+) >>\nstream\n/.exec(first.slice(0, s + 10));
    if (!len) throw new Error('object ' + n + ' has no length');
    const data = at + s + 10;
    return { dict: first.slice(0, s + 2), data: [data, data + +len[1]] };
  };
  const ref = (dict, key) => { const m = new RegExp(`/${key} (\\d+) 0 R`).exec(dict); return m ? +m[1] : null; };
  const hexText = (h) => (h.match(/../g) || []).map((c) => { const b = parseInt(c, 16); return String.fromCodePoint(UNWIN[b] ?? b); }).join('');
  return { count, object, ref, hexText };
}

// How each page of a scan this hub made was cleaned up ("none", "scan" or "bw", as `cleanMode` gives), in page
// order, read from its recipe alone: the info, the catalogue, the page tree and the recipe's own stream, a few small
// reads wherever the file is (`text(a, b)` as for scanObjects), never a page's picture or words. `null` for any other
// PDF. A scan made before recipes was cleaned up as a scan on every page. The reader draws a page as photographed
// ("none") as it is, never in the theme's colours, and sharpened a little (`sharpen`).
export async function scanLooks(size, text) {
  try {
    const pdf = await scanObjects(size, text);
    if (!pdf) return null;
    const { object, hexText } = pdf;
    const producer = /\/Producer <([0-9a-f]*)>/.exec((await object(4)).dict);
    if (!producer || hexText(producer[1]) !== 'cs-learning hub') return null;
    const kids = (/\/Kids \[([^\]]*)\]/.exec((await object(2)).dict)?.[1] || '').match(/\d+ 0 R/g)?.length || 0;
    if (!kids) return null;
    let recipe = null;
    const list = /\/EmbeddedFiles << \/Names \[([^\]]*)\]/.exec((await object(1)).dict)?.[1] || '';
    for (const m of list.matchAll(/<([0-9a-f]*)> (\d+) 0 R/g)) {
      if (hexText(m[1]) !== RECIPE) continue;
      const ef = /\/EF << \/F (\d+) 0 R >>/.exec((await object(+m[2])).dict), st = ef && await object(+ef[1]);
      if (st?.data && st.data[1] - st.data[0] < 1 << 20) { try { recipe = JSON.parse(await text(...st.data)); } catch { recipe = null; } }
      break;
    }
    if (recipe?.v !== 1 || !Array.isArray(recipe.pages)) recipe = null;
    return Array.from({ length: kids }, (_, i) => (recipe ? cleanMode(recipe.pages[i]?.clean) : 'scan'));
  } catch { return null; }
}

// A scan this hub made, read back from its PDF (a Blob): `null` if it is not one. Gives { title, recipe (its version,
// or null for a scan made before scans carried one: PR 35), pages: [{ jpeg (a Blob: that page's JPEG, cut out of the
// file, not copied or decoded), index (from 0), width, height, words, confidence, turn, clean, ocr, original (a Blob of the photo as
// taken, or null) }] }. Reads the file's cross-reference table and each object's head; only the small objects and
// the pages' text are read whole. Works on a PDF laid out as makePdf lays it out, and nothing else, which is the point:
// a PDF from anywhere else is not offered to be edited as a scan.
export async function readScan(blob) {
  if (!blob?.size) return null;
  const dec = new TextDecoder('latin1'), text = async (a, b) => dec.decode(await blob.slice(a, b).arrayBuffer());
  const pdf = await scanObjects(blob.size, text);
  if (!pdf) return null;
  const { count, object, ref, hexText } = pdf;
  try {
    const info = (await object(4)).dict, producer = /\/Producer <([0-9a-f]*)>/.exec(info);
    if (!producer || hexText(producer[1]) !== 'cs-learning hub') return null;
    const title = hexText(/\/Title <([0-9a-f]*)>/.exec(info)?.[1] || '');
    const catalog = (await object(1)).dict, tree = (await object(2)).dict;
    const kids = [...(/\/Kids \[([^\]]*)\]/.exec(tree)?.[1] || '').matchAll(/(\d+) 0 R/g)].map((m) => +m[1]);
    if (!kids.length) return null;
    // The embedded files, by name.
    const files = new Map();
    const list = /\/EmbeddedFiles << \/Names \[([^\]]*)\]/.exec(catalog)?.[1] || '';
    for (const m of list.matchAll(/<([0-9a-f]*)> (\d+) 0 R/g)) {
      const spec = (await object(+m[2])).dict, ef = /\/EF << \/F (\d+) 0 R >>/.exec(spec);
      if (!ef) continue;
      const st = await object(+ef[1]);
      if (st.data) files.set(hexText(m[1]), blob.slice(...st.data));
    }
    let recipe = null;
    if (files.has(RECIPE)) {
      try { recipe = JSON.parse(await files.get(RECIPE).text()); } catch { recipe = null; }
      if (recipe?.v !== 1 || !Array.isArray(recipe.pages)) recipe = null;
    }
    const pages = [];
    for (const [i, n] of kids.entries()) {
      const page = (await object(n)).dict, im = ref(page, 'Im0'), cn = ref(page, 'Contents');
      if (im == null || cn == null) return null;
      const image = await object(im);
      if (!image.data || !/\/Filter \/DCTDecode/.test(image.dict)) return null;
      const width = +(/\/Width (\d+)/.exec(image.dict)?.[1] || 0), height = +(/\/Height (\d+)/.exec(image.dict)?.[1] || 0);
      if (!width || !height) return null;
      const body = await object(cn);
      if (!body.data || body.data[1] - body.data[0] > 4 << 20) return null;
      const words = wordsOfContents(await text(...body.data), width, height);
      const r = recipe?.pages[i] || {}, jpeg = blob.slice(...image.data, 'image/jpeg');
      const original = r.original === 'page' ? jpeg : typeof r.original === 'string' && files.has(r.original) ? files.get(r.original).slice(0, undefined, 'image/jpeg') : null;
      pages.push({ index: i, jpeg, width, height, words, confidence: typeof r.confidence === 'number' ? r.confidence : null, turn: turnOf(r.turn), clean: recipe ? cleanMode(r.clean) : 'scan', ocr: recipe ? r.ocr !== false : words.length > 0, original });
    }
    return { title, recipe, pages };
  } catch { return null; }
}

// ---- all of it -------------------------------------------------------------------------------------------------

// Pages to one PDF Blob. Each page is a photo (a File or a Blob, made with the defaults below) or { photo, turn,
// clean, ocr }, or a page of a scan already made, as readScan gives it, with what is wanted of it now ({ ...page,
// turn, clean, ocr, was: { turn, clean, ocr } as it was made }). A page made already and not changed is copied as it
// is (its JPEG and its words: nothing decoded or read again). One turned, or to be read when it was not, is drawn again
// from its photo as taken if the scan kept it, else from its own JPEG, and read again; one cleaned up differently is
// drawn again from its photo as taken (its words kept), or, without that, cleaned up more but never less (`weaker`
// lists such pages, from 1). `ocr` and `clean` are the defaults for photos; `keep` true puts each photo as taken into
// the PDF beside its page (about twice the size), so a later edit can change its clean-up. `status(text)` is told what
// is happening. Gives { pdf, pages, words, confidence (mean over pages with words, or null), ocr (whether recognition
// ran where asked), ocrError (why not), from (for each page made, the index of the page given), weaker }. Pages are made
// one at a time and their canvases let go, so a phone holds one decoded photo at once.
export async function scanToPdf(items, { title, ocr = false, clean = true, keep = false, maxSide = 2000, quality = 0.8, base = '/vendor/ocr/', status = () => {}, recognizer = null } = {}) {
  const want = items.map((it) => {
    const x = it instanceof Blob ? { photo: it } : { ...it };
    x.turn = turnOf(x.turn);
    x.clean = cleanMode(x.clean ?? clean);
    x.ocr = x.ocr ?? ocr;
    if (x.was) x.was = { turn: turnOf(x.was.turn), clean: cleanMode(x.was.clean), ocr: !!x.was.ocr };
    // Without its photo as taken, a page cannot be cleaned up less than it was: it stays as it is.
    if (x.was && !x.photo && !x.original && CLEAN.indexOf(x.clean) < CLEAN.indexOf(x.was.clean)) { x.clean = x.was.clean; x.weaker = true; }
    return x;
  });
  const unchanged = (x) => x.was && !x.photo && x.turn === x.was.turn && x.clean === x.was.clean && x.ocr === x.was.ocr;
  const toRead = (x) => x.ocr && (x.photo || !x.was || x.turn !== x.was.turn || !x.was.ocr);
  let reader = recognizer, ocrError = '', current = 0;
  if (!reader && want.some(toRead)) {
    status('Starting text recognition…');
    try { reader = await startOcr({ base, progress: (f) => status(`Reading the words on page ${current}… ${Math.round(f * 100)}%`) }); }
    catch (e) { ocrError = e?.message || String(e); }
  }
  const pages = [], confs = [], files = [], recipe = [], weaker = [];
  let count = 0, read = false;
  try {
    for (const x of want) {
      current = pages.length + 1;
      const page = { width: 0, height: 0, words: [], jpeg: null }, r = { turn: x.turn, clean: x.clean, ocr: !!x.ocr, confidence: null, original: null };
      let original = keep ? (x.photo ? null : x.original || null) : null, conf = null;
      if (x.weaker) weaker.push(current);
      if (unchanged(x)) {
        Object.assign(page, { width: x.width, height: x.height, words: x.words || [], jpeg: x.jpeg });
        conf = x.confidence ?? null;
      } else {
        status(`Page ${current} of ${want.length}: preparing the picture…`);
        const source = x.photo || x.original || null;
        let canvas, cleanNow = x.clean;
        if (source) {
          // Recognised as photographed, cleaned up after: Tesseract makes its own black and white of a page, and on one
          // already pushed to black and white it loses thin strokes (light serif type lost whole words and lines in CI).
          // The photo is decoded once: kept as taken (upright, not turned or cleaned up) if asked, then turned.
          if (x.photo && keep) {
            const upright = await pagePicture(x.photo, { maxSide, clean: false });
            if (x.turn || x.clean !== 'none') original = await jpegOf(upright, 0.85);
            canvas = turnCanvas(upright, x.turn);
          } else canvas = await pagePicture(source, { maxSide, clean: false, rotate: x.turn });
        } else {
          // No photo as taken: the page's own JPEG, turned from where it was, and cleaned up more if asked (never less:
          // see `weaker` above). One cleaned up as much already is not cleaned again.
          canvas = await pagePicture(x.jpeg, { maxSide: Infinity, clean: false, rotate: x.turn - x.was.turn });
          if (cleanNow === x.was.clean) cleanNow = 'none';
        }
        page.width = canvas.width; page.height = canvas.height;
        if (toRead(x) && reader) {
          status(`Page ${current} of ${want.length}: reading the words…`);
          try {
            const got = await reader.recognize(canvas);
            page.words = got.words;
            conf = got.words.length ? got.confidence ?? null : null;
            read = true;
          } catch (e) { ocrError = e?.message || String(e); if (reader !== recognizer) reader.end(); reader = null; }
        } else if (x.ocr && x.was && x.turn === x.was.turn && x.was.ocr) { page.words = x.words || []; conf = x.confidence ?? null; }
        if (cleanNow !== 'none') cleanUp(canvas.getContext('2d', { willReadFrequently: true }), canvas.width, canvas.height, cleanNow);
        page.jpeg = await jpegOf(canvas, keep && !original && x.photo ? 0.85 : quality);
        canvas.width = canvas.height = 0;   // let the pixels go now (Safari holds a canvas's memory until then)
      }
      count += page.words.length;
      if (page.words.length && conf != null) confs.push(conf);
      r.confidence = conf;
      // The photo as taken: its own file, or the page itself when the page is that photo (not turned, not cleaned up).
      if (keep && x.photo && !original) r.original = 'page';
      else if (keep && x.was && !x.photo && x.original && x.original === x.jpeg && unchanged(x)) r.original = 'page';
      else if (original) { const name = `original-${String(current).padStart(4, '0')}.jpg`; files.push({ name, blob: original, type: 'image/jpeg' }); r.original = name; }
      pages.push(page);
      recipe.push(r);
    }
  } finally { if (reader && reader !== recognizer) reader.end(); }
  status('Putting the PDF together…');
  files.push({ name: RECIPE, type: 'application/json', blob: JSON.stringify({ v: 1, made: new Date().toISOString(), keep: !!keep, pages: recipe }) });
  const pdf = makePdf(pages, { title, files });
  const asked = want.some(toRead);
  return { pdf, pages: pages.length, words: count, confidence: confs.length ? Math.round(confs.reduce((a, b) => a + b, 0) / confs.length) : null, ocr: !ocrError && (asked ? read : count > 0), ocrError, from: want.map((x) => (x.was ? x.index ?? null : null)), weaker };
}
