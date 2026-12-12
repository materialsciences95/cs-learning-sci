// The service worker: it keeps a copy of the page itself (the HTML, its
// scripts, the icons) so the reader opens at once, and opens when the server
// is out of reach. Documents, notes and media are not its business; app.js
// keeps those.
//
// A file it holds is handed over immediately. Behind that, the server is
// asked whether the file has changed; if it has, the new one is kept for the
// next load and the open page is told, so it can offer "reload". So every
// start is instant, with the server near, far or absent, and a change to the
// page shows one load later than it used to.
// rev: 2026-12-11-inbox-ext-badges
const CACHE = 'hub-shell-v1';
const SHELL = ['/', '/app.js', '/local.js', '/vault.js', '/js/marks.js', '/js/collections.js', '/js/sheets.js', '/js/alike.js', '/js/keptby.js', '/js/carry.js', '/js/links.js', '/js/gauntlet.js', '/js/scan.js', '/js/thumbs.js', '/js/memo.js', '/js/copy.js', '/js/stamps.js', '/js/playertab.js', '/js/musicapp.js', '/js/queue.js', '/js/aiff.js', '/js/autokeep.js', '/js/affirm.js', '/js/kinds.js', '/js/tags.js', '/js/tagsuggest.js', '/js/rules.js', '/js/uploads.js', '/js/moveover.js', '/js/organize.js', '/js/rename.js', '/js/formats.js', '/js/find.js', '/js/names.js', '/js/pictures.js', '/js/outbox.js', '/js/wake.js', '/js/meta.js', '/js/weave.js', '/js/lines.js', '/js/pagemd.js', '/js/sync.js', '/js/keys.js', '/js/tint.js', '/js/looksync.js', '/js/heic.js', '/js/wrsheet.js', '/js/terms.js', '/vendor/marked.js', '/vendor/highlight.js', '/vendor/purify.js',
  '/manifest.webmanifest', '/icon-192.png', '/icon-512.png', '/apple-touch-icon.png'];
// The document engine is kept by version: its manifest (/vendor/marginalia/manifest.json) names the version installed,
// and its files are fetched from /vendor/marginalia/<version>/, so one version's worker is never paired with another's
// WebAssembly. Its text anchors and HTML highlighting (anchor.js, html.js), its flyout (flyout.js, flyout.css), the note box's markdown keys (markdown.js) and what links between annotations need (notes.js, picker.js, picker.css) are needed for every document, so they are
// kept with the page itself; the rest (the engine, its workers, the selection on a PDF's pages) when first used.
const MANIFEST = '/vendor/marginalia/manifest.json';
const ENGINE = '/vendor/marginalia/';
const AT_START = ['anchor.js', 'html.js', 'flyout.js', 'flyout.css', 'markdown.js', 'notes.js', 'picker.js', 'picker.css', 'record.js'];   // notes.js, picker.*: links between annotations (0.8.0)
// What a PDF is drawn with: kept as well, so a PDF kept on the device opens without the server. The reader installs
// without them if they cannot be had (a server from before it had them); they are then kept the first time one is drawn.
const LATER = ['/vendor/pdf.mjs', '/vendor/pdf.worker.mjs'];
// Devbox (the console, in the Code section: showConsole in app.js), kept by version as the engine is. All of its files
// (about 280 KB) are kept at install when the hub has it, so the console opens and runs with the hub out of reach; a
// hub without it installs without them. A newer version's are kept as they are first asked for, and the older let go.
const DEVBOX_MANIFEST = '/vendor/devbox/manifest.json';
const DEVBOX = '/vendor/devbox/';
// Text recognition, for scanning photos of pages into a PDF (js/scan.js): Tesseract's module, worker and WebAssembly
// (the one build this device uses) and its English model, about 7 MB. Kept the first time a scan asks for them (the
// reader's keepOcr fetches them through here and checks they were), not at install; after that a scan recognises words
// with the hub out of reach. Brought up to date behind, as the rest of the page is.
const OCR = '/vendor/ocr/';
// The HEIC decoder (js/heic.js: its worker, libheif with its WebAssembly, gifenc; about 1.5 MB), kept the same way the
// first time a HEIC is added, so one is made a JPEG or a GIF with the hub out of reach after that.
const HEIC = '/vendor/heic/';
const versionOf = async (response) => { try { return response ? (await response.json()).version || null : null; } catch { return null; } };
const WAIT = 8000;   // how long the check behind a served file may wait for the hub to answer (not for the file to arrive)

// One transfer at a time, so installing does not crowd out the page's own requests.
// PDF/engine files are cached when used, rather than all at install.
self.addEventListener('install', (e) => e.waitUntil((async () => {
  const cache = await caches.open(CACHE);
  for (const key of SHELL) {
    const response = await refresh(cache, key, null);
    if (!response.ok) throw new Error(`Shell file unavailable: ${key}`);
  }
  // The engine's version, then the modules the page cannot start without.
  const manifest = await refresh(cache, MANIFEST, null);
  const version = manifest.ok ? await versionOf(manifest.clone()) : null;
  if (!version) throw new Error(`Shell file unavailable: ${MANIFEST}`);
  for (const name of AT_START) {
    const response = await refresh(cache, ENGINE + version + '/' + name, null);
    if (!response.ok) throw new Error(`Shell file unavailable: ${ENGINE + version}/${name}`);
  }
  try {
    const listed = await refresh(cache, DEVBOX_MANIFEST, null);
    const m = listed.ok ? await listed.clone().json() : null;
    if (m?.version) for (const name of m.files || []) await refresh(cache, DEVBOX + m.version + '/' + name, null).catch(() => {});
  } catch { /* no Devbox on this hub: the console says so when opened */ }
  await self.skipWaiting();
})()));
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
  // What a reader from before versioned engine paths kept: the engine's files by name alone, and its own engine worker.
  // (Versions are let go only when a newer one comes: see keepEngines.)
  const cache = await caches.open(CACHE);
  for (const request of await cache.keys()) {
    const path = new URL(request.url).pathname;
    if (path === '/js/engine-worker.js' || (path.startsWith(ENGINE) && path !== MANIFEST && !/^\d+\.\d+\.\d+[-+.\w]*\//.test(path.slice(ENGINE.length)))) await cache.delete(request);
  }
  await self.clients.claim();
})()));

// The page come back in front after a while ('check', from wakeUp in app.js): a page woken from the background is not
// loaded again, so nothing here looked at its files; each one kept is looked at now (only a changed file is sent again),
// and the page is told "page-updated" if one changed, as on a load. Bounded: the shell's own files, one at a time.
self.addEventListener('message', (e) => {
  if (e.data?.type !== 'check') return;
  e.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    for (const path of SHELL) {
      const held = await cache.match(path);
      if (held) await refresh(cache, path, held).catch(() => {});
    }
  })());
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  // PDF.js's character maps and standard typefaces: many small files, of which a PDF needs one or two. Each is kept the
  // first time it is fetched, so a PDF kept on the device that needs it is drawn right without the server. The two
  // reading typefaces likewise (/vendor/fonts/): the one chosen is kept once it has been used.
  if (e.request.method === 'GET' && url.origin === location.origin && (url.pathname.startsWith('/vendor/pdfjs/') || url.pathname.startsWith('/vendor/fonts/'))) {
    e.respondWith(caches.open(CACHE).then(async (cache) => (await cache.match(url.pathname)) || fetch(url.pathname).then((r) => { if (r.ok) cache.put(url.pathname, r.clone()); return r; })));
    return;
  }
  // A file of saved links's gallery (/cards/<file>): the hub draws it, and its pictures and media come from the sites
  // they are on. Kept here once the reader has kept the file (it asks with ?keep=1), so it opens with the hub out of
  // reach while the device still has the internet. See cards().
  if (e.request.method === 'GET' && url.origin === location.origin && url.pathname.startsWith('/cards/')) { e.respondWith(cards(url)); return; }
  // A page that runs its own scripts apart from the reader (/raw/<page>?app=1: runsItself in app.js), likewise kept once
  // the reader has kept the file, so it opens and runs with the hub out of reach. See page().
  if (e.request.method === 'GET' && url.origin === location.origin && url.pathname.startsWith('/raw/') && url.searchParams.get('app') === '1') { e.respondWith(page(url)); return; }
  // An app of the hub's own (/apps/<name>.html: showHubApp in app.js): kept the first time it is opened, as such a page
  // is, so it opens with the hub out of reach.
  if (e.request.method === 'GET' && url.origin === location.origin && /^\/apps\/[a-z0-9-]+\.html$/.test(url.pathname)) { url.searchParams.set('keep', '1'); e.respondWith(page(url, url.pathname)); return; }
  if (e.request.method !== 'GET' || url.origin !== location.origin || !(SHELL.includes(url.pathname) || LATER.includes(url.pathname) || url.pathname.startsWith(ENGINE) || url.pathname.startsWith(DEVBOX) || url.pathname.startsWith(OCR) || url.pathname.startsWith(HEIC))) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE), held = await cache.match(url.pathname);
    // Nothing kept yet: wait for the server. Each request gets a copy of its own: two asking at once (the engine's
    // WebAssembly, for a PDF and a book opened together) share one fetch, and an answer can be read only once.
    if (!held) return refresh(cache, url.pathname, null).then((r) => r.clone());
    e.waitUntil(refresh(cache, url.pathname, held).catch(() => {}));
    return held;
  })());
});

// A refresh can finish while the reader is still loading its modules. Replay the
// notice to that client once it can listen. Only keep ids from the last broadcast.
let updatesWaiting = new Set();
self.addEventListener('message', (e) => {
  if (e.data?.type === 'reader-ready' && updatesWaiting.delete(e.source?.id)) {
    e.source.postMessage({ type: 'page-updated' });
  }
});

// Fetch a file from the server and keep it. If it differs from the copy that
// was just served, tell the open pages.
let refreshTail = Promise.resolve();
const refreshing = new Map();
function refresh(cache, key, held) {
  if (refreshing.has(key)) return refreshing.get(key);
  const previous = held && held.clone(); // the browser may consume held while this waits
  const pending = refreshTail.then(() => refreshOne(cache, key, previous));
  refreshTail = pending.then(() => {}, () => {});   // not the answer itself: its unread body would be held until the next
  refreshing.set(key, pending);
  pending.then(() => refreshing.delete(key), () => refreshing.delete(key));
  return pending;
}
async function refreshOne(cache, key, held) {
  // Only the check behind a copy already handed over is cut short. With nothing kept, the page is waiting on this very
  // answer, and the largest (the engine's WebAssembly, 2.6 MB, the first time a PDF or a book is opened after the engine
  // changed) takes longer than WAIT on a slow link to the hub: cut off, it was never kept, so it was cut off again at
  // every load and the engine never started on that device (a PDF's words could not be selected, and its theme fell
  // back to turning the page inside out).
  const ctl = new AbortController(), timer = held ? setTimeout(() => ctl.abort(), WAIT) : 0;
  try {
    // 'no-cache': the browser asks the server whether its copy is still current, and only a changed file is sent again.
    const r = await fetch(key, { signal: ctl.signal, cache: 'no-cache' });
    // The hub answered: the cut is for a hub that does not, never for a changed file still arriving. Cut part way, the
    // page's 2 MB script was never kept on a phone with a slow link, so the phone stayed on the old page for good.
    clearTimeout(timer);
    if (!r.ok) return r;
    // A device with no room left to keep it is still given the file.
    if (!(await cache.put(key, r.clone()).then(() => true, () => false))) return r;
    if (key === MANIFEST && held) await keepEngines(cache, [await versionOf(held.clone()), await versionOf(r.clone())]);
    if (key === DEVBOX_MANIFEST && held) await keepEngines(cache, [await versionOf(held.clone()), await versionOf(r.clone())], DEVBOX, DEVBOX_MANIFEST);
    const was = held && held.headers.get('etag'), now = r.headers.get('etag');
    // A tag changes with a file's time even when its bytes do not: compare the
    // bytes before claiming a page update.
    if (held && was && now && was !== now) {
      const before = new Uint8Array(await held.arrayBuffer()), after = new Uint8Array(await r.clone().arrayBuffer());
      if (held.headers.get('content-security-policy') !== r.headers.get('content-security-policy') ||
          before.length !== after.length || before.some((b, i) => b !== after[i])) {
        const readers = await self.clients.matchAll();
        updatesWaiting = new Set(readers.map((c) => c.id));
        for (const c of readers) c.postMessage({ type: 'page-updated', path: key });
      }
    }
    return r;
  } finally { clearTimeout(timer); }
}

// A newer engine was installed on the server: the files of every version but it and the one before are let go. The one
// before stays, for a page that is open with it still (it is told "page-updated", and changes over when reloaded).
// Devbox's versions are let go the same way (its own folder and manifest).
async function keepEngines(cache, versions, folder = ENGINE, manifest = MANIFEST) {
  for (const request of await cache.keys()) {
    const path = new URL(request.url).pathname;
    if (!path.startsWith(folder) || path === manifest) continue;
    if (!versions.includes(path.slice(folder.length).split('/')[0])) await cache.delete(request);
  }
}

// The gallery of a file of links, from the hub when it answers, else the copy kept here (under its path alone: the
// look asked for, colours and card size, is the copy's own then). A copy is kept when the reader asks (keep=1) and
// brought up to date whenever the gallery is opened with one kept. Its frame lets this worker answer for it (the
// reader's frame allows same-origin), so the page's own policy is what keeps it apart from the reader: an answer is
// kept, and handed over, only with the hub's `sandbox` and no `allow-same-origin` in it.
const CARDS_WAIT = 4000;
const sandboxed = (r) => { const csp = r?.headers.get('content-security-policy') || ''; return /(^|;)\s*sandbox\b/.test(csp) && !/allow-same-origin/.test(csp); };
async function cards(url) {
  const cache = await caches.open(CACHE), key = url.pathname, held = await cache.match(key), keep = url.searchParams.get('keep') === '1';
  const ctl = new AbortController(), timer = held ? setTimeout(() => ctl.abort(), CARDS_WAIT) : 0;
  try {
    // (A navigation's own request cannot be given a signal: the same address, asked for afresh.)
    const r = await fetch(url.href, { signal: ctl.signal, credentials: 'same-origin' });
    if (!sandboxed(r)) return r.ok ? new Response('This gallery came without its policy, and is not shown.', { status: 502 }) : r;
    if (r.ok && (keep || held)) await cache.put(key, r.clone()).catch(() => {});
    return r;
  } catch (e) {
    if (held && sandboxed(held)) return held;
    throw e;
  } finally { clearTimeout(timer); }
}

// A page that runs its own scripts (the player of a song exported from Chordbook, or one named under "scripts" in
// hub.json), as the gallery above: from the hub when it answers, else the copy kept here under its path and ?app=1. Its
// frame lets this worker answer for it, so it is the page's policy that keeps it a stranger to the reader: a copy is
// kept and handed over only with the hub's `sandbox` and no `allow-same-origin` in it. An answer of the hub's that has
// another policy (the page no longer runs) is passed on as it is, and any copy let go; one with none is not shown.
async function page(url, under = url.pathname + '?app=1') {
  const cache = await caches.open(CACHE), key = under, held = await cache.match(key), keep = url.searchParams.get('keep') === '1';
  const ctl = new AbortController(), timer = held ? setTimeout(() => ctl.abort(), CARDS_WAIT) : 0;
  try {
    const r = await fetch(url.pathname, { signal: ctl.signal, credentials: 'same-origin' });
    if (!r.ok) return r;
    if (!sandboxed(r)) {
      if (held) await cache.delete(key).catch(() => {});
      return /(^|;)\s*sandbox\b/.test(r.headers.get('content-security-policy') || '') ? r : new Response('This page came without its policy, and is not shown.', { status: 502 });
    }
    if (keep || held) await cache.put(key, r.clone()).catch(() => {});
    return r;
  } catch (e) {
    if (held && sandboxed(held)) return held;
    throw e;
  } finally { clearTimeout(timer); }
}
