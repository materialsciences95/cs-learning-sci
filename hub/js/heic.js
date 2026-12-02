// HEIC pictures made into what every browser shows, on this device, as they are added (2 December 2026, asked:
// "make all HEICs import as GIF", then, on the question, "GIF for moving, JPEG for still"; REVIEW.md 249).
//
// A HEIC (an iPhone's own format) is drawn by Apple's browsers alone: Chrome, Firefox and Windows have no decoder for
// it, and before this the hub kept one as it was and did not list it. Now it is decoded by libheif (libheif-js,
// LGPL-3.0, its WebAssembly build) in a worker of its own, and written again as
//   - a JPEG when the file holds one picture (a photo: full size, the colours as they are), or
//   - a looping GIF when it holds several (a burst or a sequence saved as one file), each picture a frame, made
//     smaller (GIF_EDGE on the long side) and given its own 256 colours by gifenc (MIT).
// A Live Photo's movement is a .mov beside the HEIC, not in it: its HEIC alone is one picture, and so a JPEG.
//
// Nothing of the reader in it: the reader's addFiles and notePhoto call `fromHeic`; the worker (js/heic-worker.mjs,
// served at /vendor/heic/worker.mjs with a policy that lets it compile WebAssembly, which the page's does not) calls
// `convertHeic`; `npm run test:heic` calls it in Node with the same libraries. The files the worker needs (about
// 1.5 MB) come from the hub under /vendor/heic/ and are kept by the service worker the first time they are fetched.

export const HEIC_BASE = '/vendor/heic/';
export const GIF_EDGE = 640, MOST_FRAMES = 60, FRAME_MS = 100, JPEG_QUALITY = 0.9;

export const isHeic = (f) => /^image\/hei[cf](-sequence)?$/i.test(f?.type || '') || /\.hei[cf]$/i.test(f?.name || '');
// What the worker loads, as the hub serves them: the worker, the decoder (its WebAssembly inside), the GIF encoder,
// and this file, which the worker imports.
export const heicFiles = (base = HEIC_BASE) => [base + 'worker.mjs', base + 'libheif.mjs', base + 'gifenc.mjs', '/js/heic.js'];
// The name it is added under: its own, with the ending of what it became ("IMG_0042.HEIC" → "IMG_0042.jpg").
export const shownName = (name, kind) => (String(name || '').replace(/\.hei[cf]$/i, '') || 'picture') + (kind === 'gif' ? '.gif' : '.jpg');

// RGBA made smaller to at most `edge` on its long side, each new pixel the average of those it covers.
export function shrink(data, width, height, edge) {
  const k = Math.min(1, edge / Math.max(width, height));
  if (k >= 1) return { data, width, height };
  const w = Math.max(1, Math.round(width * k)), h = Math.max(1, Math.round(height * k)), out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    const y0 = Math.floor(y * height / h), y1 = Math.max(y0 + 1, Math.floor((y + 1) * height / h));
    for (let x = 0; x < w; x++) {
      const x0 = Math.floor(x * width / w), x1 = Math.max(x0 + 1, Math.floor((x + 1) * width / w));
      let r = 0, g = 0, b = 0, a = 0, n = 0;
      for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) {
        const i = (yy * width + xx) * 4;
        r += data[i]; g += data[i + 1]; b += data[i + 2]; a += data[i + 3]; n++;
      }
      const o = (y * w + x) * 4;
      out[o] = r / n; out[o + 1] = g / n; out[o + 2] = b / n; out[o + 3] = a / n;
    }
  }
  return { data: out, width: w, height: h };
}

// One picture of the file decoded to RGBA, its handle let go after.
const pixels = (image) => new Promise((resolve, reject) => {
  const width = image.get_width(), height = image.get_height();
  image.display({ data: new Uint8ClampedArray(width * height * 4), width, height }, (shown) => {
    if (!shown) reject(new Error('the picture in it could not be decoded'));
    else resolve({ data: shown.data, width, height });
  });
});
const letGo = (image) => { try { image.free?.(); } catch { /* already let go */ } };

// The file's bytes made into { still: { data, width, height } } (one picture: RGBA at full size, for a JPEG) or
// { gif: Uint8Array, frames, width, height } (several: a GIF that loops for ever). `lib` is libheif's module, `gif`
// gifenc's. A file with no picture libheif can read throws. Frames are decoded one at a time and made smaller at
// once, so a burst of 12-megapixel photos is never held whole; past MOST_FRAMES the rest are left out.
export async function convertHeic(bytes, { lib, gif, edge = GIF_EDGE, most = MOST_FRAMES, delay = FRAME_MS } = {}) {
  let images;
  try { images = new lib.HeifDecoder().decode(bytes); } catch (e) { throw new Error('not a HEIC this decoder can read' + (e?.message ? ': ' + e.message : '')); }
  if (!images?.length) throw new Error('not a HEIC this decoder can read');
  try {
    if (images.length === 1) return { still: await pixels(images[0]) };
    const enc = gif.GIFEncoder(), take = images.slice(0, most);
    let width = 0, height = 0;
    for (const image of take) {
      const big = await pixels(image), small = shrink(big.data, big.width, big.height, edge);
      letGo(image);
      if (!width) [width, height] = [small.width, small.height];
      // Every frame the size of the first (a sequence's pictures are one size; one that is not is drawn into it).
      const frame = small.width === width && small.height === height ? small.data : fit(small, width, height);
      const palette = gif.quantize(frame, 256), index = gif.applyPalette(frame, palette);
      enc.writeFrame(index, width, height, { palette, delay, repeat: 0 });
    }
    enc.finish();
    return { gif: enc.bytes(), frames: take.length, width, height };
  } finally { images.forEach(letGo); }
}
// A frame of another size placed at the top left of one width × height, the rest left clear.
function fit(small, width, height) {
  const out = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < Math.min(height, small.height); y++) out.set(small.data.subarray(y * small.width * 4, (y * small.width + Math.min(width, small.width)) * 4), y * width * 4);
  return out;
}

// RGBA to a JPEG blob: an OffscreenCanvas where there is one (the worker), else a canvas of the page.
export async function jpegOf({ data, width, height }, quality = JPEG_QUALITY) {
  const pic = new ImageData(data instanceof Uint8ClampedArray ? data : new Uint8ClampedArray(data), width, height);
  if (typeof OffscreenCanvas !== 'undefined') {
    const c = new OffscreenCanvas(width, height);
    c.getContext('2d').putImageData(pic, 0, 0);
    return await c.convertToBlob({ type: 'image/jpeg', quality });
  }
  const c = document.createElement('canvas');
  c.width = width; c.height = height;
  c.getContext('2d').putImageData(pic, 0, 0);
  return await new Promise((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error('the JPEG could not be made'))), 'image/jpeg', quality));
}

// A HEIC file made into a JPEG or a looping GIF: { file, kind: 'jpeg' | 'gif', frames }. One worker does a batch, a
// file at a time, and is ended once nothing has been asked of it for IDLE_MS (the decoder holds a few MB while it
// lives). Throws with what went wrong (the decoder could not be had from the hub or this device, the file could not
// be read, it took past `timeout`); the caller then keeps the HEIC as it is and says so.
const IDLE_MS = 30000;
let worker = null, workerBase = '', idle = 0, seq = 0;
const waiting = new Map();
function stop(err) {
  for (const w of waiting.values()) { clearTimeout(w.t); w.reject(err); }
  waiting.clear();
  try { worker?.terminate(); } catch { /* gone */ }
  worker = null;
}
function workerFor(base) {
  clearTimeout(idle);
  if (worker && workerBase === base) return worker;
  if (worker) stop(new Error('the HEIC decoder was started again'));
  try { worker = new Worker(base + 'worker.mjs', { type: 'module' }); } catch (e) { throw new Error('the HEIC decoder could not be started here' + (e?.message ? ': ' + e.message : '')); }
  workerBase = base;
  worker.onmessage = ({ data }) => {
    const w = waiting.get(data?.id);
    if (!w) return;
    waiting.delete(data.id);
    clearTimeout(w.t);
    data.error ? w.reject(new Error(data.error)) : w.resolve(data);
    if (!waiting.size) idle = setTimeout(() => stop(new Error('ended')), IDLE_MS);
  };
  worker.onerror = (e) => { e.preventDefault?.(); stop(new Error('the HEIC decoder could not be had (from the hub, or kept on this device)')); };
  return worker;
}
export async function fromHeic(file, { base = HEIC_BASE, quality = JPEG_QUALITY, timeout = 120000 } = {}) {
  const bytes = await file.arrayBuffer(), w = workerFor(base), id = ++seq;
  const got = await new Promise((resolve, reject) => {
    const t = setTimeout(() => stop(new Error('the HEIC decoder took too long')), timeout);
    waiting.set(id, { resolve, reject, t });
    w.postMessage({ id, bytes, quality }, [bytes]);
  });
  const kind = got.gif ? 'gif' : 'jpeg';
  const blob = got.gif ? new Blob([got.gif], { type: 'image/gif' }) : got.jpeg || await jpegOf(got.still, quality);
  return { file: new File([blob], shownName(file.name, kind), { type: kind === 'gif' ? 'image/gif' : 'image/jpeg', lastModified: file.lastModified || Date.now() }), kind, frames: got.frames || 1 };
}
