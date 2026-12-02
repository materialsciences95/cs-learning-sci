// The worker that decodes a HEIC (js/heic.js, `fromHeic`). Served at /vendor/heic/worker.mjs with a policy of its own
// that lets it compile WebAssembly (server-cpp/src/hub.cpp, /vendor/heic/); it loads libheif and gifenc from beside it
// and the conversion from /js/heic.js, and does nothing else: one message in for each file (its bytes and an id), one out.
import libheif from './libheif.mjs';
import * as gif from './gifenc.mjs';
import { convertHeic, jpegOf } from '/js/heic.js';

let lib = null;
self.onmessage = async ({ data }) => {
  try {
    if (!lib) { lib = libheif(); if (typeof lib?.then === 'function') lib = await lib; }
    const out = await convertHeic(new Uint8Array(data.bytes), { lib, gif });
    if (out.gif) { self.postMessage({ id: data.id, gif: out.gif, frames: out.frames }, [out.gif.buffer]); return; }
    // A still: the JPEG made here where the worker has a canvas, else its pixels handed to the page.
    if (typeof OffscreenCanvas !== 'undefined') { self.postMessage({ id: data.id, jpeg: await jpegOf(out.still, data.quality), frames: 1 }); return; }
    self.postMessage({ id: data.id, still: out.still, frames: 1 }, [out.still.data.buffer]);
  } catch (e) {
    self.postMessage({ id: data?.id, error: String(e?.message || e) });
  }
};
