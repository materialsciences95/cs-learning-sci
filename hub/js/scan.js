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

// A photo drawn upright on a canvas no larger than `maxSide` on its long side. An <img> applies the photo's EXIF
// orientation (every current browser does, and drawImage of it keeps that), where createImageBitmap does not
// everywhere. Throws when the browser cannot read the file as a picture (HEIC outside Safari, a broken file).
export async function pagePicture(file, { maxSide = 2000, clean = true } = {}) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    try { await img.decode(); } catch { throw new Error(`“${file.name || 'picture'}” could not be read as a picture by this browser`); }
    const w0 = img.naturalWidth, h0 = img.naturalHeight;
    if (!w0 || !h0) throw new Error(`“${file.name || 'picture'}” has no size`);
    const k = Math.min(1, maxSide / Math.max(w0, h0));
    const w = Math.max(1, Math.round(w0 * k)), h = Math.max(1, Math.round(h0 * k));
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    const g = canvas.getContext('2d', { willReadFrequently: clean });
    g.fillStyle = '#fff';
    g.fillRect(0, 0, w, h);   // a transparent PNG on white, not black (JPEG has no transparency)
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, 0, 0, w, h);
    if (clean) cleanUp(g, w, h);
    return canvas;
  } finally { URL.revokeObjectURL(url); }
}

// As a scan: greyscale, and the levels stretched so the darkest 1% is black and the paper (what is at or above the
// 88th percentile of brightness: on a page of text, most of it is paper) is white. Shadows and a yellowish light go;
// ink stays. Done in place, on the canvas's own pixels.
export function cleanUp(g, w, h) {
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
  for (let i = 0; i < px.length; i += 4) { const y = map[px[i]]; px[i] = px[i + 1] = px[i + 2] = y; }
  g.putImageData(img, 0, 0);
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
// `title` is the document's title (its Info dictionary).
export function makePdf(pages, { title = 'Scan', producer = 'cs-learning hub' } = {}) {
  const enc = new TextEncoder(), parts = [], offsets = [];
  let at = 0;
  const put = (x) => { const p = typeof x === 'string' ? enc.encode(x) : x; parts.push(p); at += p.size ?? p.length; };
  const obj = (n, body) => { offsets[n] = at; put(`${n} 0 obj\n`); for (const b of [].concat(body)) put(b); put('\nendobj\n'); };
  const stream = (n, dict, data) => obj(n, [`<< ${dict} /Length ${data.size ?? data.length} >>\nstream\n`, data, '\nendstream']);

  // 1 catalog, 2 pages, 3 the hidden text's typeface, 4 info; then per page: the page, its picture, its contents.
  const first = 5, kids = pages.map((_, i) => `${first + i * 3} 0 R`);
  put('%PDF-1.4\n');
  put(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));   // the comment that says the file holds binary data
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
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

  const xref = at;
  put(`xref\n0 ${first + pages.length * 3}\n0000000000 65535 f \n`);
  for (let n = 1; n < first + pages.length * 3; n++) put(String(offsets[n]).padStart(10, '0') + ' 00000 n \n');
  put(`trailer\n<< /Size ${first + pages.length * 3} /Root 1 0 R /Info 4 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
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

// ---- all of it -------------------------------------------------------------------------------------------------

// Photos (Files, in page order) to one PDF Blob. `ocr` true runs text recognition on each page; `status(text)` is
// told what is happening. Gives { pdf, pages, words, confidence (mean over pages with words, or null), ocr (whether
// recognition ran), ocrError (why it did not, if asked for and not had) }. Pages are made one at a time and their
// canvases let go, so a phone holds one decoded photo at once.
export async function scanToPdf(files, { title, ocr = false, clean = true, maxSide = 2000, quality = 0.8, base = '/vendor/ocr/', status = () => {} } = {}) {
  let reader = null, ocrError = '', current = 0;
  if (ocr) {
    status('Starting text recognition…');
    try { reader = await startOcr({ base, progress: (f) => status(`Reading the words on page ${current}… ${Math.round(f * 100)}%`) }); }
    catch (e) { ocrError = e?.message || String(e); }
  }
  const pages = [], confs = [];
  let count = 0;
  try {
    for (const file of files) {
      current = pages.length + 1;
      status(`Page ${current} of ${files.length}: preparing the picture…`);
      // Recognised as photographed, cleaned up after: Tesseract makes its own black and white of a page, and on one
      // already pushed to black and white it loses thin strokes (light serif type lost whole words and lines in CI).
      const canvas = await pagePicture(file, { maxSide, clean: false });
      const page = { width: canvas.width, height: canvas.height, words: [] };
      if (reader) {
        status(`Page ${current} of ${files.length}: reading the words…`);
        try {
          const r = await reader.recognize(canvas);
          page.words = r.words;
          count += r.words.length;
          if (r.words.length && r.confidence != null) confs.push(r.confidence);
        } catch (e) { ocrError = e?.message || String(e); reader.end(); reader = null; }
      }
      if (clean) cleanUp(canvas.getContext('2d', { willReadFrequently: true }), canvas.width, canvas.height);
      page.jpeg = await jpegOf(canvas, quality);
      canvas.width = canvas.height = 0;   // let the pixels go now (Safari holds a canvas's memory until then)
      pages.push(page);
    }
  } finally { reader?.end(); }
  status('Putting the PDF together…');
  const pdf = makePdf(pages, { title });
  return { pdf, pages: pages.length, words: count, confidence: confs.length ? Math.round(confs.reduce((a, b) => a + b, 0) / confs.length) : null, ocr: ocr && !ocrError, ocrError };
}
