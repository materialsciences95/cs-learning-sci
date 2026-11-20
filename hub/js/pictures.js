// Pictures written into a markdown document as `data:` addresses (20 November 2026, asked: transcripts saved by page
// capture, ig-rb-ext's "Save slides (.md)", froze the reader on a phone and it had to be closed). Such a file is its
// words and a hundred or more of the video's frames, 15 MB of text and upward, the frames as base64 at its end
// (`[frame-3]: data:image/jpeg;base64,…`). Drawn as it is, the whole of it goes through the markdown renderer and the
// cleaner, every frame is in the page three times over as text, and every frame is decoded at once: several hundred MB,
// more than a phone gives a page. Nothing of the reader is here, so it can be tested in Node (`node test/pictures.mjs`);
// app.js (drawDoc, heldPictures) draws with it.
//
// What is done instead: the pictures are lifted out of the text before it is drawn (`liftPictures`), each leaving a
// short address in its place (`#hub-picture-<n>`), so the renderer is given the words alone. A picture is kept as where
// its base64 is in the file's text (no copy of it), its size read from its first bytes (`pictureSize`) so the page can
// leave its room, and its bytes made (`pictureBytes`) only while it is near what is on the screen.

// The address left where a picture was: `PLACE + n`, n its place in `pics`.
export const PLACE = '#hub-picture-';
const PLACED = /^#hub-picture-(\d+)$/;
// Which picture an address left by liftPictures is: its place in `pics`, or -1 for any other address.
export const placeOf = (src) => { const m = PLACED.exec(src || ''); return m ? Number(m[1]) : -1; };

// A picture written into the text: the kinds a browser draws from bytes alone (an SVG is a document of its own, and
// stays as it is written).
const WRITTEN = /data:image\/(png|jpe?g|gif|webp|avif|bmp);base64,([A-Za-z0-9+/]+={0,2})/g;
// One shorter than this stays in the text: an icon costs nothing to draw as it is.
const LEAST = 4096;

// The text without the pictures written into it, and the pictures: { text, pics: [{ type, at, end }] }, `at` and `end`
// where the picture's base64 is in `md` (which is kept by whoever draws them: see pictureBytes). A text with none is
// given back as it is.
export function liftPictures(md, least = LEAST) {
  if (!md.includes(';base64,')) return { text: md, pics: [] };
  const pics = [], parts = [];
  let from = 0;
  for (const m of md.matchAll(WRITTEN)) {
    if (m[2].length < least) continue;
    const at = m.index + m[0].length - m[2].length;
    parts.push(md.slice(from, m.index), PLACE + pics.length);
    pics.push({ type: 'image/' + (m[1] === 'jpg' ? 'jpeg' : m[1]), at, end: at + m[2].length });
    from = at + m[2].length;
  }
  if (!pics.length) return { text: md, pics };
  parts.push(md.slice(from));
  return { text: parts.join(''), pics };
}

// A picture's bytes, from the text it was lifted out of; `most`: only about so many of its first bytes (for its size).
export function pictureBytes(md, pic, most = Infinity) {
  const chars = Math.min(pic.end - pic.at, Math.ceil(most / 3) * 4);
  const bin = atob(md.slice(pic.at, pic.at + chars));   // a whole number of fours, or all of it
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

// How wide and high a picture is, read from the start of its bytes: { w, h }, or null where they do not say (a kind
// not read here, or a JPEG whose size comes after more than was given). PNG, GIF, BMP and JPEG.
export function pictureSize(b) {
  const be16 = (i) => (b[i] << 8) | b[i + 1], le16 = (i) => b[i] | (b[i + 1] << 8);
  const size = (w, h) => (w > 0 && h > 0 ? { w, h } : null);
  if (b.length >= 24 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return size(be16(16) * 65536 + be16(18), be16(20) * 65536 + be16(22));
  if (b.length >= 10 && b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return size(le16(6), le16(8));
  if (b.length >= 26 && b[0] === 0x42 && b[1] === 0x4d) return size(le16(18) + le16(20) * 65536, Math.abs((le16(22) + le16(24) * 65536) | 0));
  if (b.length >= 4 && b[0] === 0xff && b[1] === 0xd8) {
    // Its parts, each a mark and a length, up to the one that says the size (a start of frame: C0 to CF but C4, C8, CC).
    for (let i = 2; i + 9 <= b.length;) {
      if (b[i] !== 0xff) return null;
      const mark = b[i + 1];
      if (mark === 0xff) { i++; continue; }   // padding
      if (mark >= 0xc0 && mark <= 0xcf && mark !== 0xc4 && mark !== 0xc8 && mark !== 0xcc) return size(be16(i + 7), be16(i + 5));
      if (mark === 0xd8 || mark === 0x01 || (mark >= 0xd0 && mark <= 0xd7)) { i += 2; continue; }   // marks with no length
      if (mark === 0xda || mark === 0xd9) return null;   // the picture itself, or its end: no size was said
      i += 2 + be16(i + 2);
    }
  }
  return null;
}

// The size of a picture lifted out of `md`, from as little of it as says: its first 2 KB (a frame drawn by a browser
// says it in its first few hundred bytes), then 64 KB (a camera's JPEG, after what it writes in front). null where
// neither says, or the text there is not base64 after all.
export function sizeOf(md, pic) {
  try { return pictureSize(pictureBytes(md, pic, 2048)) || (pic.end - pic.at > 2732 ? pictureSize(pictureBytes(md, pic, 65536)) : null); }
  catch { return null; }
}
