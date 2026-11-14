// The reader. Loaded as a module so that the page needs no inline script: the
// server's content policy only lets scripts from this server run.
import { store, idb, local } from './local.js';
import { timeline, clock, ms, atLabel, timed } from './js/marks.js';
import { alikeSets } from './js/alike.js';
import { planCarry } from './js/carry.js';
import { annId, annLink, linkLabel, forMarkdown, putLink, addLink, annotationRows, WayBack } from './js/links.js';
import { copySet, copyMarkdown, writeRich } from './js/copy.js';
import { audioArt, markdownPage, htmlPage, codePage, drawPage, validOff, mergeOff, validPicks, mergePicks, pickOne, randomOrder } from './js/thumbs.js';
import { validCollections, newId as newCollectionId, merge as mergeCollections, tree as collectionTree, chain as collectionChain, below as collectionsBelow, membersOf, filedTops, targetKind, targetPath as targetPathAsGiven, collPath, isCollPath, collIdOf } from './js/collections.js';
import { validSheets, validRule, newId as newSheetId, merge as mergeSheets, matching as sheetMatching, grouped as sheetGrouped, ruleLine as sheetRuleLine, sheetPath, isSheetPath, sheetIdOf } from './js/sheets.js';

// The document engine (marginalia-engine), from the path of the version installed: its manifest names the version
// (sw.js keeps both), so this page never pairs one version's files with another's. Its text anchors and its highlights
// on HTML are what every document's highlights are placed and drawn with ("anchors", below), so they come before
// anything else; the engine itself (WebAssembly, for PDFs and books) the first time one is opened (marginalia()).
const MG = await fetch('/vendor/marginalia/manifest.json')
  .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`the server answered ${r.status}`))))
  .then((m) => `/vendor/marginalia/${m.version}/`)
  .catch((e) => {
    document.getElementById('panes')?.replaceChildren(`The reader could not load the document engine (${e.message}). On the computer running the hub, run npm install in hub/ and start the hub again.`);
    throw e;
  });
const { clear, clearFound, domMap, highlight, locate, pageRange, pageText, pointAnchor, showFound: paintFound, themeCss } = await import(MG + 'html.js');
// Its flyout too, the panel over a selection or a highlight (showFlyout, below), with its style sheet.
const { Flyout, threadOn, endRect } = await import(MG + 'flyout.js');
// And its keys for writing markdown in the note box (links, lists, indents), on the reader's own textarea.
const { markdownKeys } = await import(MG + 'markdown.js');
const { mapOf, blocksOf, place, anchorAt, squeeze, markdownBlocks, htmlBlocks, textBlocks } = await import(MG + 'anchor.js');   // for notes carried between versions (carry.js)
document.head.append(Object.assign(document.createElement('link'), { rel: 'stylesheet', href: MG + 'flyout.css' }));
// Links between annotations (0.8.0): which notes link to which, by id (the grammar's `backlinks`), and the picker laid
// over the note box where a link is chosen, with its style sheet ("links between annotations", below).
const { backlinks: backlinksOf } = await import(MG + 'notes.js');
const { Picker } = await import(MG + 'picker.js');
document.head.append(Object.assign(document.createElement('link'), { rel: 'stylesheet', href: MG + 'picker.css' }));
// And its voice memo recorder (0.10.0): the microphone, held only while a memo is made, within limits; its button is the
// reader's own, in the note box, and the flyout's microphone starts the same one ("a voice memo in a note", below).
// Fail-soft: a page whose recorder could not be had (a copy kept on the device before record.js was, opened with the hub
// out of reach) still opens and reads; it only has no microphone (memoCannot, below, says 'unsupported').
const recordLib = await import(MG + 'record.js').catch(() => null);

const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const panesEl = $('panes'), treeEl = $('tree'), tocEl = $('toc'), notesEl = $('notes'), input = $('input'), titleEl = $('hubTitle');

let docs = [], config = { title: '' }, notes = [], pendingQuote = '', pendingHead = null, activeHl = null, editing = false;
let pendingAt = null;   // where the selection behind pendingQuote begins: { article, node, offset }
let askWords = false;   // a note was refused for having nothing to go on (see the note box's submit): renderContext says so
let pendingMg = null;   // the same for words selected on a PDF's page: { of, fields(), clear() } (see drawPdf)
let pendingTime = null; // the same for a moment of a sound or video file, or a stretch of it: { path, t, end } (see marksRail)
// Layout: one or two panes, each with its open tabs. Saved per folder.
// Pane 0 is the main reader; pane 1, when present, sits in the right column above or below the notes.
let state = { panes: [{ tabs: [], active: null }], active: 0, notesOpen: true, sideOpen: true, notesW: 300, notesH: 40, notesTop: false, opened: [] };
const views = [];            // DOM for each pane: { root, tabsEl, body, scroller, article, frame, surface, heads, cur }
                             // surface: the element highlights are drawn in (the article, or a framed page's body)
const scrollMem = new Map(); // "pane:path" -> scrollTop

// Every request goes through call(), which is how the page knows whether the
// server is in reach. A failed request throws an error marked `offline`.
// A server that has gone quiet (a laptop asleep, a phone off its Wi-Fi) does
// not refuse the connection, it just never answers; so a request that gets no
// answer in a few seconds counts as failed. The wait is only for the answer
// to start: a long download is not cut short, and an upload is given time
// for its size.
// ---- hubs ------------------------------------------------------------------------------
// The reader is loaded from one hub ("this hub") and can be pointed at another:
// a hub on a different machine that this device has paired with as well. Every
// request then goes to that hub, with the token it gave this device. The list
// of other hubs is kept by this hub, so all its devices see the same list.
// What this device keeps from a hub is stored under that hub's address, so
// copies from all of them sit side by side (see showKept).
const HOME = { name: 'This hub', url: '' };
let hubs = [], hub = HOME;
const hubToken = (url) => (store.get('hub:tokens') || {})[url] || '';
// Settings as a hub sent them, marked with the hub they came from: `root` is
// what everything kept on this device is filed under.
const ours = (c) => { if (hub.url) c.root = hub.url + ' ' + c.root; return homeOf(c); };
// A workspace with no FRONTPAGE.md of its own (files put straight on a card, say) still has a front page: one made
// here, with the workspace's name and everything in it under that (see applyLocks, fetchDoc). Editing it saves a real one.
const HOME_PAGE = 'FRONTPAGE.md';
function homeOf(c) { if (!c.front) { c.front = HOME_PAGE; c.frontMade = true; } return c; }
const configSlot = () => 'hub:config' + (hub.url ? ':' + hub.url : '');
function switchHub(url, doc) {
  store.set('hub:at', url);
  Promise.resolve(local.whenSaved()).then(() => { location.href = doc ? '/?doc=' + encodeURIComponent(doc) : '/'; });
}

const unreachable = (opts) => Object.assign(new Error('The server is not reachable.'), { offline: true, method: opts.method || 'GET' });
async function call(url, opts = {}) {
  // Known to be out of reach: nothing waits on it. Only the regular look for
  // the server (`probe`) goes out, and everything resumes when that succeeds.
  if (!net.online && !opts.probe) throw unreachable(opts);
  // Another hub answers only to the token it gave this device when they paired.
  if (hub.url && !hubToken(hub.url)) {
    if (!opts.quiet) askToPair();
    return new Response('{"error":"pairing required"}', { status: 401, headers: { 'Content-Type': 'application/json' } });
  }
  const ctl = new AbortController();
  const wait = opts.wait || (opts.body instanceof Blob ? 30000 + opts.body.size / 20 : net.online ? 8000 : 4000);
  const timer = setTimeout(() => ctl.abort(), wait);
  try {
    // Each request names the workspace this page shows: the hub refuses one from a page left showing a workspace that is
    // no longer open (412), so nothing here is read from, or written into, the one that is (see workspaceMoved).
    const headers = { ...opts.headers, ...(config.workspace ? { 'X-Hub-Workspace': config.workspace } : {}), ...(hub.url ? { Authorization: 'Bearer ' + hubToken(hub.url) } : {}) };
    const r = await fetch(hub.url + url, { ...(url === '/api/docs' ? { cache: 'no-cache' } : {}), ...opts, headers, signal: ctl.signal });
    clearTimeout(timer);
    setOnline(true);
    sawServer();
    if (opts.method && opts.method !== 'GET' && opts.method !== 'HEAD') invalidateStorage();
    if (r.status === 412 && r.headers.get('X-Hub-Workspace')) workspaceMoved();
    // 401: this device is not (or no longer) paired with the server.
    if (r.status === 401 && !opts.quiet) askToPair();
    return r;
  } catch {
    clearTimeout(timer);
    setOnline(false);
    throw unreachable(opts);
  }
}
// A request to the hub this page was loaded from, whichever hub is being
// viewed. It says nothing about whether the viewed hub is in reach.
async function homeCall(url, opts = {}) {
  if (!hub.url) return call(url, opts);
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 4000);
  try { return await fetch(url, { ...opts, signal: ctl.signal }); }
  catch { throw unreachable(opts); }
  finally { clearTimeout(timer); }
}
// Answers that are not a success become errors that say why, in the server's words.
const api = async (url, method = 'GET', body) => {
  const r = await call(url, { method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
  const data = (r.headers.get('content-type') || '').includes('json') ? await r.json() : await r.text();
  if (!r.ok) throw Object.assign(new Error(data?.error || 'The server answered ' + r.status), { status: r.status, refused: true });
  return data;
};

// Markdown may contain raw HTML, so what the renderer produces is cleaned
// before it goes into the page: no scripts, no event handlers, no forms, no
// styles. (The server's content policy would stop a script anyway; this keeps
// the page from being rearranged or made to phone home.)
const CLEAN = { FORBID_TAGS: ['style', 'form', 'input', 'button', 'textarea', 'select', 'option', 'iframe', 'frame', 'object', 'embed', 'link', 'meta', 'base'], FORBID_ATTR: ['style', 'srcset', 'ping', 'formaction', 'action'] };
// A markdown file's front matter: a first line of "---", up to a line of "---" or "..." starting in its first 64 KB. It
// is YAML for programs (a clip exported from Focus Aid carries its id and tags so), and is not shown; the server reads
// its tags and title by the same rule (read_front in server-cpp/src/hub.cpp). Only what is drawn goes without it: the
// front page's editor is given the whole file, so saving keeps it.
function withoutFront(md) {
  if (!/^[ \t]*---[ \t]*\r?\n/.test(md)) return md;
  for (let at = md.indexOf('\n') + 1; at > 0 && at < md.length && at < 65536;) {
    let end = md.indexOf('\n', at);
    if (end < 0) end = md.length;
    const line = md.slice(at, end).trim();
    if (line === '---' || line === '...') return md.slice(end + 1);
    at = end + 1;
  }
  return md;   // never closed: a rule, then the document
}
function safeHtml(markdown) {
  const box = document.createElement('template');
  box.innerHTML = DOMPurify.sanitize(marked.parse(markdown), CLEAN);
  // Pictures and media on other sites are not fetched: loading them would tell
  // that site what you are reading. A link is left in their place.
  for (const m of box.content.querySelectorAll('img, video, audio, source, track')) {
    const src = m.getAttribute('src') || '';
    if (!/^(https?:)?\/\//i.test(src)) continue;
    const a = el('a', '', `[${m.tagName === 'IMG' ? 'picture' : 'media'} on ${src.replace(/^(https?:)?\/\//i, '').split('/')[0]}, not loaded${m.alt ? ': ' + m.alt : ''}]`);
    a.href = src.startsWith('//') ? 'https:' + src : src;
    (m.tagName === 'SOURCE' || m.tagName === 'TRACK' ? m.parentNode : m).replaceWith(a);
  }
  return box.content;
}
const save = () => store.set('layout:' + config.root, state);
let docMap = new Map();   // the list by path, rebuilt with it (applyLocks), so a lookup is not a search
const docOf = (path) => docMap.get(path);
// A folder path for a list row: its last two folders, with "…" standing for
// anything before them. `where` is "a / b / c" or "a/b/c"; the whole path goes in the tooltip.
function shortPath(where) {
  const sep = where.includes(' / ') ? ' / ' : '/', parts = where.split(sep);
  return parts.length > 2 ? '…' + sep + parts.slice(-2).join(sep) : where;
}
const pathLabel = (where) => { const e = el('small', '', shortPath(where)); if (shortPath(where) !== where) e.title = where; return e; };
// Run at most once per frame, however often it is asked for (scrolling asks constantly).
const perFrame = (fn) => { let waiting = false; return () => { if (waiting) return; waiting = true; requestAnimationFrame(() => { waiting = false; fn(); }); }; };
const isHtml = (path) => /\.x?html?$/.test(path);   // .xhtml: a page of a book
// A page (and a book's page) is shown in a frame sandboxed without scripts, so that its own never run. WebKit (every
// browser on an iPhone or iPad) then also skips the listeners the reader adds to that frame from outside: it calls a
// listener on a frame's document only if that frame may run scripts (its JSEventListener::handleEvent). Selecting,
// the flyout, the note box following the selection, pressing a highlight, links and following the scroll all went
// deaf there. So the first frame is asked (hears: an event sent in it, listened for from here); where nothing is
// heard, frames from then on may run scripts as far as the sandbox goes, and a page's own scripts are kept from
// running by its policy instead: a file from the server forbids every script (CSP_RAW in server-cpp/src/hub.cpp),
// and a page made here is given `script-src 'none'` before anything else in it (scriptless). Chrome and Firefox hear,
// and keep the sandbox without scripts as well. `window.__hubFramesHear` (false) makes the reader take the WebKit
// way, for the browser suite.
let framesHear = typeof window.__hubFramesHear === 'boolean' ? window.__hubFramesHear : null;   // null: not asked yet
const frameSandbox = () => (framesHear === false ? 'allow-same-origin allow-scripts' : 'allow-same-origin');
const scriptless = (html) => html.replace(/^\s*(<!doctype[^>]*>)?/i, (m) => m + `<meta http-equiv="Content-Security-Policy" content="script-src 'none'">`);
function hears(d) {
  let heard = false;
  const h = () => { heard = true; };
  d.addEventListener('hub-hear', h);
  d.dispatchEvent(new Event('hub-hear'));
  d.removeEventListener('hub-hear', h);
  return heard;
}
const isImage = (path) => /\.(png|jpe?g|gif|webp|svg)$/i.test(path);
const isVideo = (path) => /\.(mp4|m4v|mov|webm|ogv)$/i.test(path);
const isAudio = (path) => /\.(mp3|m4a|wav|ogg|weba)$/i.test(path);
const isMedia = (path) => isImage(path) || isVideo(path) || isAudio(path);
const isPdf = (path) => /\.pdf$/i.test(path);
const isBinary = (path) => isMedia(path) || isPdf(path);   // kept on the device as the file itself, not as text
// Source code, by the file's name: what the server lists as code (CODE_EXT in hub.cpp), and the build files it lists too.
const SOURCE = /\.(c|h|cpp|hpp|cc|cxx|hh|py|pyi|js|mjs|cjs|jsx|ts|tsx|rs|go|java|kt|kts|swift|m|mm|rb|php|cs|fs|scala|lua|sh|bash|zsh|fish|ps1|bat|sql|r|pl|hs|ml|mli|ex|exs|erl|clj|cljs|dart|zig|nim|jl|vue|svelte|astro|css|scss|sass|less|yaml|yml|toml|ini|cfg|cmake|gradle|proto|graphql|tf|nix|dockerfile|asm|s|v|sv|vhd|glsl|wgsl|cu)$|(^|\/)(Makefile|Dockerfile|CMakeLists\.txt)$/;
const isSource = (path) => SOURCE.test(path);
// A front page: the workspace's own, or one inside a folder.
const isFront = (path) => !!path && (path === 'FRONTPAGE.md' || path.endsWith('/FRONTPAGE.md'));
const folderOf = (path) => path.split('/').slice(0, -1).join('/');
const musicOf = (folder) => folder + '/:music';   // the path of a folder's music page: no file is named so
const rawUrl = (path) => '/raw/' + path.split('/').map(encodeURIComponent).join('/');
const activeDoc = () => state.panes[state.active]?.active || null;
const types = () => config.highlights || [];
const typeOf = (id) => types().find((t) => t.id === id) || types()[0];
const curType = () => typeOf(store.get('hlType'));   // the colour in use until changed
const hlNote = () => notes.find((n) => n.id === activeHl) || null;
const resolve = (base, rel) => decodeURIComponent(new URL(rel, 'http://x/' + base).pathname.slice(1));

// ---- the look, kept on the server as well ----------------------------------
// The theme, the typeface and the reading settings are this device's own, kept in the browser. They are also sent
// to the server whenever one of them is changed, and a device that has made no choice of its own (a browser that
// was cleared or forgets when it is closed, the reader opened at another address, a new device) starts from what
// the server has. So the look outlasts a browser that forgets it. `fresh` notes, before anything is written,
// which of them this device has not chosen; what it has chosen is never overruled by the server.
const fresh = { theme: store.get('theme') == null, font: store.get('font') == null, view: store.get('view') == null, contrast: store.get('contrast') == null,
  panes: store.get('themeOne') == null && store.get('themeSide') == null && store.get('themeMiddle') == null && store.get('themeRight') == null };
let lookReady = false, lookTimer = 0;   // nothing is sent while the reader is starting: nothing has been chosen yet
function pushLook() {
  if (!lookReady) return;
  clearTimeout(lookTimer);
  lookTimer = setTimeout(() => {
    if (!net.online || hub.url) return;
    const look = { theme: document.documentElement.dataset.theme, font: document.documentElement.dataset.font, themeOne: oneTheme,
      themeSide: $('themeSide').value, themeMiddle: $('themeMiddle').value, themeRight: $('themeRight').value, fs: view.fs, roomy: view.roomy, focus: view.focus, scrollTurn: view.scrollTurn, soft: view.soft, contrast };
    api('/api/config', 'PUT', { look }).catch(() => {});
  }, 1200);
}
// Once the server's settings are in (see the start): take its look for whatever this device has not chosen.
function adoptLook() {
  const look = hub.url ? null : config.look;
  if (look) {
    if (fresh.contrast && typeof look.contrast === 'boolean') setContrast(look.contrast);
    if (fresh.theme && (look.theme === HC_FROM || [...$('theme').options].some((o) => o.value === look.theme))) setTheme(look.theme);
    if (fresh.font && FONTS.includes(look.font)) setFont(look.font);
    if (fresh.panes) {
      for (const [id] of paneThemes) if (look[id] === HC_FROM) { $(id).value = 'plain'; store.set(id, 'plain'); setContrast(true); } else if (typeof look[id] === 'string' && [...$(id).options].some((o) => o.value === look[id])) { $(id).value = look[id]; store.set(id, look[id]); }
      if (typeof look.themeOne === 'boolean') { oneTheme = look.themeOne; store.set('themeOne', oneTheme); }
      applyPaneThemes();
    }
    if (fresh.view) {
      if (look.fs >= 14 && look.fs <= 28) view.fs = Math.round(look.fs);
      for (const k of ['roomy', 'focus', 'scrollTurn', 'soft']) if (typeof look[k] === 'boolean') view[k] = look[k];
      applyView();
    }
  }
  lookReady = true;
  if (!look && !hub.url && !fresh.theme) pushLook();   // the server has none yet: it is given this device's
}

// ---- font switcher, notes panel toggle ------------------------------------
// The typefaces: the reader's serif and sans (the device's own), and two made for reading, served by the hub
// (/vendor/fonts/, from @fontsource): Atkinson Hyperlegible and OpenDyslexic. Their faces are declared here, once, for
// the page and for the frame a book's page is in; a browser fetches a file only when its typeface is used.
const FONTS = ['serif', 'sans', 'legible', 'dyslexic'];
const FACES = [['Atkinson Hyperlegible', 'atkinson-hyperlegible', true], ['OpenDyslexic', 'opendyslexic', false]].flatMap(([family, file, ext]) =>
  ['400-normal', '400-italic', '700-normal', '700-italic'].flatMap((cut) => [['latin', 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD'],
    ...(ext ? [['latin-ext', 'U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF']] : [])]
    .map(([set, range]) => `@font-face { font-family: "${family}"; font-weight: ${cut.slice(0, 3)}; font-style: ${cut.slice(4)}; font-display: swap; src: url(/vendor/fonts/${file}-${set}-${cut}.woff2) format("woff2"); unicode-range: ${range}; }`))).join('\n');
// The panel themes' faces (25 October 2026): seven for the controls and headings (the "UI" menu) and Ballet, the script
// of those themes' titles; regular only, Latin and Latin Extended, each scaled as the panel scales it (size-adjust), so
// a face set small or large by its maker reads at the size of the rest.
const PANEL_FACES = [['DotGothic16', 'dotgothic16', 100], ['Jersey 10', 'jersey-10', 135], ['Handjet', 'handjet', 115], ['Space Grotesk', 'space-grotesk', 100], ['DM Mono', 'dm-mono', 95], ['Space Mono', 'space-mono', 95], ['Syne Mono', 'syne-mono', 100], ['Ballet', 'ballet', 100]]
  .flatMap(([family, file, size]) => [['latin', 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD'], ['latin-ext', 'U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF']]
    .map(([set, range]) => `@font-face { font-family: "${family}"; font-weight: 400; font-style: normal; font-display: swap; size-adjust: ${size}%; src: url(/vendor/fonts/${file}-${set}-400-normal.woff2) format("woff2"); unicode-range: ${range}; }`)).join('\n');
document.head.append(Object.assign(document.createElement('style'), { textContent: FACES + '\n' + PANEL_FACES }));
const UI_FONTS = ['', 'dotgothic16', 'jersey-10', 'handjet', 'space-grotesk', 'dm-mono', 'space-mono', 'syne-mono'];
function setUiFont(f) {
  if (!UI_FONTS.includes(f)) f = '';
  if (f) document.documentElement.dataset.uiFont = f; else delete document.documentElement.dataset.uiFont;
  $('uiFont').value = f;
  store.set('uiFont', f);
}
$('uiFont').onchange = () => setUiFont($('uiFont').value);
setUiFont(store.get('uiFont') || '');
// `keep` false: a default being shown, not a choice to remember.
function setFont(f, keep = true) {
  if (!FONTS.includes(f)) f = 'serif';
  document.documentElement.dataset.font = f;
  $('fontToggle').value = f;
  if (keep) { store.set('font', f); pushLook(); }
  for (const v of views) dressBook(v);   // a book's page has the typeface written into it (see dressBook)
}
$('fontToggle').onchange = () => setFont($('fontToggle').value);
setFont(store.get('font') || 'serif', !fresh.font);

// A page of a book (an .epub) reads as the reader's own documents do: the
// colours of the pane it is in, the reader's typeface and text size, its
// column, "roomy" and "focus". A book is text to be poured into whatever is
// reading it, and the same controls work on it as on everything else.
// The page is in a frame, where the reader's own styles do not reach, so all
// of it is worked out here and written into a style element in the page.
// Other HTML pages are left looking as their author made them, unless "pages
// in theme" is on (view.pages): they then take the reader's colours and
// typeface too, but keep their own layout and sizes (the document engine's
// style sheet for it: themeCss in marginalia-engine/html). Pictures and highlights keep theirs.
const isBookPage = (path) => /\.epub\//i.test(path);
// A page of a book, named anywhere but among the book's own pages, says whose it is after its name: "Contents" alone
// could be any book's. The book goes by its title, else by its file's name.
const bookOf = (path) => path.slice(0, path.search(/\.epub\//i) + 5);
const bookName = (path) => docOf(path)?.bookTitle || givenName(bookOf(path)).replace(/\.epub$/i, '');
const withBook = (path, name) => (isBookPage(path) && !name.endsWith(' - ' + bookName(path)) ? name + ' - ' + bookName(path) : name);
const titleOf = (d) => withBook(d.path, pageTitle(d));
// The same for what a group (#fav and the rest) holds: it was saved under the page's name alone, or a note's words.
const shownLabel = (item) => {
  try {
    const path = decodeURIComponent(item.target.split('#')[0]), d = docOf(path);
    return withBook(path, d && !item.target.includes('#') && item.label === d.title ? pageTitle(d) : item.label);   // saved under its file's name, before the page was known for a title page or the contents
  } catch { return item.label; }
};
function dressBook(v) {
  if (!v?.dress || !v.body) return;
  if (v.dress.dataset.page && !view.pages && v.gauntlet?.look !== 'reader') { v.dress.textContent = ''; v.dress.ownerDocument.documentElement.style.removeProperty('color-scheme'); return; }
  const probe = el('span'), c = {};
  v.body.append(probe);
  for (const name of ['paper', 'ink', 'accent']) { probe.style.color = `var(--${name})`; c[name] = getComputedStyle(probe).color; }
  const face = {};
  for (const name of ['body', 'head']) { probe.style.fontFamily = `var(--${name})`; face[name] = getComputedStyle(probe).fontFamily; }
  probe.remove();
  // A dark pane gets the browser's dark scrollbar too.
  const [r, g, b] = c.paper.match(/[\d.]+/g).map(Number), dark = r * 0.299 + g * 0.587 + b * 0.114 < 128;
  if (v.dress.dataset.page) {
    v.dress.ownerDocument.documentElement.style.setProperty('color-scheme', dark ? 'dark' : 'light');
    v.dress.textContent = FACES + themeCss({ paper: c.paper, ink: c.ink, accent: c.accent, font: face.body, headings: face.head });
    return;
  }
  v.dress.textContent = FACES +
    `html { font-size: ${view.fs}px !important; background: ${c.paper} !important; color-scheme: ${dark ? 'dark' : 'light'}; }` +
    ` body { font-size: 1rem !important; background: ${c.paper} !important; color: ${c.ink} !important; font-family: ${face.body} !important;` +
    ` line-height: ${view.roomy ? 1.95 : 1.65} !important; letter-spacing: ${view.roomy ? '.015em' : 'normal'} !important; word-spacing: ${view.roomy ? '.08em' : 'normal'} !important;` +
    ' max-width: 40em !important; margin: 0 auto !important; padding: 16px 16px 120px !important; }' +
    ' body *:not(mark) { color: inherit !important; background-color: transparent !important; }' +
    ` body a:any-link, body a:any-link *, body [data-mg-href], body [data-mg-href] *, body [data-mg-external], body [data-mg-external] * { color: ${c.accent} !important; }` +
    // The reader's typeface for the text and for the headings; what is set as code keeps its own.
    ' body :not(pre, code, kbd, samp, tt, pre *, code *) { font-family: inherit !important; }' +
    ` body :is(h1, h2, h3, h4, h5, h6), body :is(h1, h2, h3, h4, h5, h6) * { font-family: ${face.head} !important; }` +
    // The reader's text size all the way down: a book that sets its paragraphs (or what they sit in) in points or
    // pixels would otherwise stay as it was while A− and A+ only moved its margins. Headings take the reader's steps.
    ' body :not(h1, h2, h3, h4, h5, h6, small, sub, sup, pre, code, kbd, samp, tt) { font-size: inherit !important; }' +
    ' body h1 { font-size: 1.7em !important; } body h2 { font-size: 1.25em !important; } body h3 { font-size: 1.1em !important; } body :is(h4, h5, h6) { font-size: 1em !important; }' +
    ' body :is(small, sub, sup) { font-size: .8em !important; } body :is(pre, code, kbd, samp, tt) { font-size: .9em !important; } body pre code { font-size: 1em !important; }' +
    ' body :is(p, li) { line-height: inherit !important; }' +
    (view.roomy ? ' body :is(p, li) { margin-bottom: 1.3em !important; }' : '') +
    // How many notes are on a paragraph, in the margin (see marginCounts).
    ` body [data-notes] { position: relative !important; } body [data-notes]::after { content: attr(data-notes); position: absolute; top: .15em; right: -2.4em; min-width: 1.5em; padding: 0 .35em; border-radius: .75em; background: color-mix(in srgb, ${c.accent} 14%, ${c.paper}); color: ${c.accent}; font: 600 12px/1.6 ${face.head}; text-align: center; cursor: pointer; }` +
    // Focus: every block faint but the one being read (frameHere marks it). A block inside another is not made fainter still.
    (view.focus ? ` body :is(${FOCUS_BLOCKS}) { opacity: .3; } body :is(${FOCUS_BLOCKS}) :is(${FOCUS_BLOCKS}) { opacity: 1; } body .hub-here { opacity: 1 !important; box-shadow: -12px 0 0 0 ${c.paper}, -16px 0 0 0 ${c.accent}; }` : '');
}
// The block being read in a book's page: the outermost block around `node`.
const FOCUS_BLOCKS = 'p, li, h1, h2, h3, h4, h5, h6, pre, table, figure, dt, dd';
function frameHere(v, node) {
  if (!view.focus || !v.dress || v.dress.dataset.page) return;   // a book's page only
  let top = null;
  for (let n = node; n && n.nodeType === 1 && n !== v.surface; n = n.parentElement) if (n.matches(FOCUS_BLOCKS)) top = n;
  if (!top || top === v.bookHere) return;
  v.bookHere?.classList.remove('hub-here');
  v.bookHere = top;
  top.classList.add('hub-here');
}
const dressBooks = () => { views.forEach((v) => { dressBook(v); dressGauntlet(v); }); for (const f of document.querySelectorAll('.viewer .pdf')) f.paint?.(); };   // a PDF's pages follow the theme too

// Gauntlet pages (3 November 2026): the modules of the Gauntlet workbook (klyle-11/gauntlet-html-reader), either as
// its site writes them (`assets/app.css`, `assets/dots.css` and a script beside them) or as its "Export HTML" saves
// one (a single file, its styles inside, no script). Either way the look is two things the page's own styles read: a
// skin, `data-skin` on <html> ("dots" or "classic"), and light or dark: `data-theme` on <html> for a page of the
// site, and a checkbox (#theme-switch, ticked by its ◐) for an exported one. The page's own buttons for them need its
// script, which the hub never runs, and its ◐ was forgotten on every reload; so the reader sets both itself, from a
// small bar over the page, kept on this device (`state.gauntletLook`, `state.gauntletDark`) and so applied the same
// with the server out of reach, to the copy kept here. Light or dark follows the reader's own theme (the pane's
// paper) until ◐ is pressed, as a PDF's pages do. A third look, "the reader's theme", gives it the reader's colours
// and typeface as "pages in theme" does, for this kind of page alone. A page of the site uploaded on its own, without
// its `assets/` folder, has none of its styles: it is given the workbook's, kept with the reader (`js/gauntlet.js`),
// so the same three looks work on it, online or not. Only if even those cannot be had is the reader's theme all it has.
const isGauntlet = (d) => d.documentElement.hasAttribute('data-skin') &&
  !!(d.querySelector('input#theme-switch[type="checkbox"]') || d.querySelector('[data-action="skin"], [data-action="theme"]') || d.querySelector('main[data-module]'));
const paneDark = (v) => {
  const probe = el('span');
  v.body.append(probe);
  probe.style.color = 'var(--paper)';
  const [r, g, b] = getComputedStyle(probe).color.match(/[\d.]+/g).map(Number);
  probe.remove();
  return r * 0.299 + g * 0.587 + b * 0.114 < 128;
};
// The Gauntlet page in pane `v` drawn in the look chosen. `v.gauntlet`: { d, skin (as the page came), styled (its own
// styles loaded), bar, look, dark }.
function dressGauntlet(v) {
  const g = v?.gauntlet;
  if (!g || !g.d.documentElement?.isConnected) return;
  const root = g.d.documentElement, sw = g.d.getElementById('theme-switch');
  g.look = !g.styled ? 'reader' : state.gauntletLook === 'reader' || state.gauntletLook === 'classic' || state.gauntletLook === 'dots' ? state.gauntletLook : g.skin;
  g.dark = typeof state.gauntletDark === 'boolean' ? state.gauntletDark : paneDark(v);
  root.dataset.skin = g.look === 'reader' ? g.skin : g.look;
  if (sw) { sw.checked = g.dark; root.dataset.theme = 'light'; }   // an exported page: its styles read the box (and only with data-theme there)
  else root.dataset.theme = g.dark ? 'dark' : 'light';
  g.pick.value = g.look;
  g.night.setAttribute('aria-pressed', g.dark);
  g.night.disabled = g.look === 'reader';
  dressBook(v);   // the reader's theme, on or off for this page
}
// The workbook's styles kept with the reader (js/gauntlet.js), for a page that came without its own; null if they
// cannot be had (a copy of the reader from before they were kept, opened with the server out of reach).
let gauntletCss = null;
const gauntletStyles = () => (gauntletCss ||= import('./js/gauntlet.js').then((m) => m.GAUNTLET_CSS, () => { gauntletCss = null; return null; }));
// The bar over a Gauntlet page, once it has loaded in `frame`.
async function gauntletBar(v, frame, d) {
  v.body.querySelector(':scope > .pageLook')?.remove();
  v.gauntlet = null;
  // Its own styles: what they set on <html>. Without them (a page of the site uploaded without its assets folder) it
  // is given the workbook's, as kept with the reader, under anything of its own (they go first in its <head>).
  let styled = !!getComputedStyle(d.documentElement).getPropertyValue('--bg').trim();
  if (!styled) {
    const css = await gauntletStyles();
    if (v.frame !== frame || frame.contentDocument !== d) return;   // another page meanwhile
    if (css) {
      const own = d.createElement('style');
      own.dataset.hub = 'gauntlet';
      own.textContent = css;
      d.head.prepend(own);
      styled = !!getComputedStyle(d.documentElement).getPropertyValue('--bg').trim();
    }
  }
  // The page's own ◐ and skin buttons are hidden: the bar's are the ones that are kept (a page of the site's need its
  // script, so did nothing here; an exported page's ◐ works, but is forgotten on every reload).
  const quiet = d.createElement('style');
  quiet.textContent = '.theme-switch-label, [data-action="skin"], [data-action="theme"] { display: none !important; }';
  d.head.append(quiet);
  const bar = el('div', 'pageLook'), pick = el('select'), night = el('button', '', '◐ dark');
  for (const [value, label] of [['dots', 'Dots'], ['classic', 'Classic'], ['reader', 'Reader’s theme']]) {
    const o = el('option', '', label);
    o.value = value;
    o.disabled = !styled && value !== 'reader';
    pick.append(o);
  }
  pick.title = styled ? 'How this Gauntlet page looks: its Dots or Classic skin, or the reader’s own theme. Kept on this device, for every Gauntlet page'
    : 'This page came without its styles (assets/app.css and dots.css), and the copy the reader keeps of them could not be had here, so it is shown in the reader’s theme. Opened once with the hub in reach, Dots and Classic will be there';
  pick.setAttribute('aria-label', 'Look of Gauntlet pages');
  night.title = 'Light or dark. Until pressed, it follows the reader’s theme. Kept on this device, for every Gauntlet page';
  night.setAttribute('aria-label', 'Dark');
  pick.onchange = () => { state.gauntletLook = pick.value; save(); views.forEach(dressGauntlet); };
  night.onclick = () => { state.gauntletDark = night.getAttribute('aria-pressed') !== 'true'; save(); views.forEach(dressGauntlet); };
  bar.append(pick, night);
  if (!styled) bar.append(el('span', 'pageLookWhy', 'no styles of its own'));
  v.body.prepend(bar);
  v.gauntlet = { d, skin: d.documentElement.dataset.skin === 'classic' ? 'classic' : 'dots', styled, bar, pick, night };
  dressGauntlet(v);
}

// High contrast (1 November 2026): a switch in the settings that works over any theme, as "soft edges" does, rather
// than a theme of its own. It keeps the theme's hues and pushes them apart: the paper half-way to white (a light
// theme) or black (a dark one), and each colour drawn on it darkened or lightened, a step at a time, until it meets
// a bar against every opaque ground it is drawn on (paper, shade, field, reply): text 18:1, quoted text and titles
// 12:1, secondary text, links, code and the states 7:1, a field's edge 4.5:1, rules and the yellow dot 3:1, and a
// pressed button's text 7:1 on it. Then what does not hang on colour: links underlined, the focus ring doubled, field
// edges in ink (index.html, `[data-contrast="high"]`). It is worked out from what the theme gives, on the element that
// carries it (the reader, and a pane with a theme of its own), and written there as inline values; so it follows a
// theme added later with no more work. A paper that is animated (Sun Sound) is left to move; the colours on it are
// measured against it as it is when the switch is turned on. The "High contrast" theme of 29 October 2026 is now
// Plain with this switch on (`HC_FROM`).
const HC_TOKENS = { ink: 18, quote: 12, 'title-ink': 12, muted: 7, accent: 7, press: 7, 'c-kw': 7, 'c-str': 7, 'c-com': 7, 'c-num': 7, 'c-fn': 7, 'c-type': 7,
  ok: 7, wait: 7, bad: 7, accent2: 4.5, 'field-edge': 4.5, rule: 3, warn: 3 };
const HC_GROUNDS = ['paper', 'shade', 'field', 'reply'];
const HC_SET = ['paper', ...Object.keys(HC_TOKENS), 'press-ink'];
const HC_FROM = 'contrast';   // the theme this switch replaced: whoever had it gets Plain and the switch
let contrast = store.get('contrast') === true;
const hcLum = ([r, g, b]) => { const f = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
const hcRatio = (a, b) => { const x = hcLum(a), y = hcLum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const hcMix = (a, b, t) => a.map((x, i) => i < 3 ? x + (b[i] - x) * t : 1);
const hcCss = ([r, g, b]) => '#' + [r, g, b].map((x) => Math.round(Math.min(255, Math.max(0, x))).toString(16).padStart(2, '0')).join('');
// A colour as the browser computes it: rgb(), rgba() or color(srgb …) (what color-mix() gives), to [r, g, b, alpha].
function hcRgb(s) {
  const n = (s.match(/-?[\d.]+(e-?\d+)?/g) || []).map(Number);
  if (/^color\(srgb/.test(s)) return [n[0] * 255, n[1] * 255, n[2] * 255, n.length > 3 ? n[3] : 1];
  return n.length >= 3 ? [n[0], n[1], n[2], n.length > 3 ? n[3] : 1] : null;
}
// From a theme's colours (name to [r, g, b, alpha]), the high-contrast ones (name to #rrggbb). Pure: the browser check
// runs it on every theme.
function hcTokens(c, { animated = false } = {}) {
  const out = {}, got = {}, paper = c.paper, light = hcLum(paper) > 0.18, ext = light ? [0, 0, 0, 1] : [255, 255, 255, 1], far = light ? [255, 255, 255, 1] : [0, 0, 0, 1];
  const ground = { ...c };
  if (!animated && paper[3] === 1) { ground.paper = hcMix(paper, far, 0.5); out.paper = hcCss(ground.paper); }
  const grounds = HC_GROUNDS.map((k) => ground[k]).filter((g) => g && g[3] === 1);
  const meets = (x, bar, on = grounds) => on.every((g) => hcRatio(x, g) >= bar);
  for (const [k, bar] of Object.entries(HC_TOKENS)) {
    if (!c[k] || c[k][3] < 1) continue;   // a see-through colour (Sun Sound's rule) is left as the theme has it
    let x = c[k];
    for (let t = 0.1; !meets(x, bar) && t <= 1.0001; t += 0.1) x = hcMix(c[k], ext, t);
    got[k] = x;
    out[k] = hcCss(x);
  }
  // A pressed button: its ground is --press (pushed above), its text --press-ink, at 7:1 on it.
  if (c['press-ink'] && got.press) {
    const press = got.press, away = hcLum(press) > 0.18 ? [0, 0, 0, 1] : [255, 255, 255, 1];
    let x = c['press-ink'];
    for (let t = 0.1; hcRatio(x, press) < 7 && t <= 1.0001; t += 0.1) x = hcMix(c['press-ink'], away, t);
    out['press-ink'] = hcCss(x);
  }
  return out;
}
// Read what the theme gives on `e` (with what this wrote there taken off first), and write the high-contrast values on it.
function hcDress(e) {
  for (const k of HC_SET) e.style.removeProperty('--' + k);
  if (!contrast) return;
  const probe = el('span');
  (e === document.documentElement ? document.body : e).append(probe);
  const c = {};
  for (const k of new Set([...HC_GROUNDS, ...HC_SET])) { probe.style.color = ''; probe.style.color = `var(--${k})`; const v = hcRgb(getComputedStyle(probe).color); if (v) c[k] = v; }
  probe.remove();
  if (!c.paper) return;
  const out = hcTokens(c, { animated: getComputedStyle(e).animationName !== 'none' });
  for (const [k, v] of Object.entries(out)) e.style.setProperty('--' + k, v);
}
// The reader, then each pane with a theme of its own (a pane without one takes the reader's, already done).
function applyContrast() {
  document.documentElement.dataset.contrast = contrast ? 'high' : 'normal';
  $('contrastToggle').setAttribute('aria-pressed', contrast);
  hcDress(document.documentElement);
  for (const id of ['side', 'work', 'right']) { const e = $(id); if (e) hcDress(e); }
}
function setContrast(on, keep = true) {
  contrast = on;
  if (keep) { store.set('contrast', on); pushLook(); }
  applyContrast();
  dressBooks();
}
$('contrastToggle').onclick = () => setContrast(!contrast);

function setTheme(t, keep = true) {
  if (t === HC_FROM) { t = 'plain'; keep = true; if (!contrast) setContrast(true); }   // the old High contrast theme: Plain with the switch on
  document.documentElement.dataset.theme = t;
  $('theme').value = t;
  if (keep) { store.set('theme', t); pushLook(); }
  applyContrast();
  dressBooks();
}
$('theme').onchange = () => setTheme($('theme').value);
setTheme({ focus: 'sun-sound' }[store.get('theme')] || store.get('theme') || 'plain', !fresh.theme);   // "Focus Aid" was renamed
// The left pane (files and outline), the middle (the document being read, its tabs, the note box and the search)
// and the right pane (the side document and notes) can each have a theme of their own; '' means the same as the
// reader. "one theme" switches that off: while it is pressed the whole reader has the one theme and the three pane
// menus are out of use. What they were set to is kept, and comes back when it is released.
const paneThemes = [['themeSide', 'side', 'Left'], ['themeMiddle', 'work', 'Middle'], ['themeRight', 'right', 'Right']];
let oneTheme = store.get('themeOne') ?? !paneThemes.some(([id]) => store.get(id));   // on, unless a pane already had a theme of its own
function applyPaneThemes() {
  $('themeOne').setAttribute('aria-pressed', oneTheme);
  for (const [id, target] of paneThemes) {
    const sel = $(id), t = oneTheme ? '' : sel.value;
    sel.disabled = oneTheme;
    if (t) $(target).dataset.theme = t; else delete $(target).dataset.theme;
  }
  applyContrast();
  dressBooks();
  pushLook();
}
for (const [id, , name] of paneThemes) {
  const sel = $(id);
  sel.append(new Option(name + ': same', ''), ...[...$('theme').options].map((o) => new Option(name + ': ' + o.text, o.value)));
  sel.value = store.get(id) === HC_FROM ? (store.set(id, 'plain'), setContrast(true), 'plain') : store.get(id) || '';   // the old High contrast theme, as for the reader's
  if (sel.selectedIndex < 0) sel.value = '';
  sel.onchange = () => { store.set(id, sel.value); applyPaneThemes(); };
}
$('themeOne').onclick = () => { oneTheme = !oneTheme; store.set('themeOne', oneTheme); applyPaneThemes(); };
applyPaneThemes();

// Reading aids: text size, roomier spacing, and a focus mode that fades
// everything except the block being read. And the reader's edges: square, or soft (rounded, and shaded where parts
// meet instead of lined), with any theme.
const view = { fs: 18, roomy: false, focus: false, scrollTurn: true, soft: false, pages: false, ...(store.get('view') || {}) };
function applyView() {
  document.documentElement.style.setProperty('--fs', view.fs + 'px');
  document.documentElement.dataset.edges = view.soft ? 'soft' : 'square';
  $('softToggle').setAttribute('aria-pressed', view.soft);
  document.body.classList.toggle('roomy', view.roomy);
  document.body.classList.toggle('focus', view.focus);
  $('roomyToggle').setAttribute('aria-pressed', view.roomy);
  $('pagesToggle').setAttribute('aria-pressed', view.pages);
  $('focusToggle').setAttribute('aria-pressed', view.focus);
  $('turnToggle').setAttribute('aria-pressed', view.scrollTurn);
  store.set('view', view);
  dressBooks();
  if (!view.scrollTurn) for (const v of views) if (v.frame?.hint) v.frame.hint.hidden = true;   // nothing to scroll on to
  for (const v of views) v.body?.querySelector('.bookwrap')?.fitCover?.();   // the text column is as wide as the text is large
  views.forEach((_, i) => track(i));   // apply focus at the reading line as soon as it is switched on
  pushLook();
}
$('roomyToggle').onclick = () => { view.roomy = !view.roomy; applyView(); };
$('pagesToggle').onclick = () => { view.pages = !view.pages; applyView(); };
$('softToggle').onclick = () => { view.soft = !view.soft; applyView(); };
$('focusToggle').onclick = () => { view.focus = !view.focus; applyView(); };
$('turnToggle').onclick = () => { view.scrollTurn = !view.scrollTurn; applyView(); };
$('smaller').onclick = () => { view.fs = Math.max(14, view.fs - 1); applyView(); };
$('bigger').onclick = () => { view.fs = Math.min(28, view.fs + 1); applyView(); };
applyView();

// The note box keeps its height. The handle above it resizes it: drag, or
// press to switch between small and about a quarter of the screen.
function setInputH(px) {
  const h = Math.round(Math.max(46, Math.min(px, innerHeight * 0.6)));
  input.style.height = h + 'px';
  view.inputH = h;
  store.set('view', view);
}
if (view.inputH) input.style.height = view.inputH + 'px';
// The note box floats over the foot of the page. How tall it is, with the gap under it, is kept where the styles can
// use it (--note-room), so what scrolls behind it can be scrolled clear of it; and when it opens out, the words written
// on stay above it (passageInSight).
new ResizeObserver(() => { const c = $('composer'), h = c.offsetHeight; $('work').style.setProperty('--note-room', (h ? h + parseFloat(getComputedStyle(c).bottom || 0) + 8 : 0) + 'px'); requestAnimationFrame(() => passageInSight()); }).observe($('composer'));
// A phone's keyboard covers the foot of the page without making the page shorter (iOS): the note box is lifted by as much.
if (window.visualViewport) {
  const lift = () => { const kb = Math.max(0, innerHeight - visualViewport.height - visualViewport.offsetTop) + 'px'; $('composer').style.setProperty('--kb', kb); document.documentElement.style.setProperty('--kb', kb); requestAnimationFrame(passageInSight); };   // the note box, and the sheets that rise from the foot of a phone's screen
  visualViewport.addEventListener('resize', lift);
  visualViewport.addEventListener('scroll', lift);
}
const toggleInputH = () => setInputH(input.offsetHeight > 110 ? 46 : innerHeight * 0.25);
$('grip').addEventListener('pointerdown', (e) => {
  e.preventDefault();
  const grip = $('grip'), y0 = e.clientY, h0 = input.offsetHeight;
  let moved = false;
  grip.setPointerCapture(e.pointerId);
  const move = (ev) => { if (Math.abs(ev.clientY - y0) > 4) moved = true; if (moved) setInputH(h0 + y0 - ev.clientY); };
  const up = () => { grip.removeEventListener('pointermove', move); grip.removeEventListener('pointerup', up); if (!moved) toggleInputH(); };
  grip.addEventListener('pointermove', move);
  grip.addEventListener('pointerup', up);
});
$('grip').addEventListener('click', (e) => { if (e.detail === 0) toggleInputH(); }); // keyboard

// The block being read: under the pointer, or at the reading line after a scroll.
function setHere(pane, node) {
  const v = views[pane];
  while (node && node.parentElement !== v.article) node = node.parentElement;
  if (!node || node === v.here || node.classList.contains('editFront')) return;
  v.here?.classList.remove('here');
  v.here = node;
  node.classList.add('here');
}

// Sidebar: open, or tucked away and shown while the left edge is hovered.
function setSideOpen(open) {
  state.sideOpen = open;
  document.body.classList.toggle('side-closed', !open);
  document.body.classList.remove('side-peek');
  if (!open) document.activeElement?.blur();
  $('sideToggle').title = open ? 'Tuck the sidebar away; it returns when you hover the left edge' : 'Keep the sidebar open';
  $('sideToggle').setAttribute('aria-label', open ? 'Hide sidebar' : 'Keep sidebar open');
}
$('sideToggle').onclick = () => { setSideOpen(!state.sideOpen); save(); if (state.sideOpen) focusTree(); };
// Settings (text, connection, this device) stay folded away until asked for.
function setSettingsOpen(open) {
  $('settings').hidden = !open;
  // In the search (getting around by search) the settings are a view of their own: what is found is put away while
  // they are open, and comes back as soon as the search is used again (backToSearch).
  document.getElementById('seek')?.classList.toggle('settingsOn', open);
  $('settingsBtn').setAttribute('aria-expanded', open);
  $('seekGear')?.setAttribute('aria-expanded', open);   // the search's own, when getting around by search
  if (open) { storageAt = 0; renderPrivacy(); }
}
$('settingsBtn').onclick = () => setSettingsOpen($('settings').hidden);
$('netBrief').onclick = () => setSettingsOpen(true);
$('sideEdge').onclick = () => { setSideOpen(true); save(); focusTree(); };
$('sideEdge').addEventListener('mouseenter', () => { if (!document.body.classList.contains('side-peek')) focusTree(); document.body.classList.add('side-peek'); });
$('side').addEventListener('mouseleave', () => document.body.classList.remove('side-peek'));

// Lets a touch screen show the pressed look (iOS only does with a touch listener present).
document.addEventListener('touchstart', () => {}, { passive: true });
// Rows and tabs act as buttons from the keyboard too.
document.addEventListener('keydown', (e) => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches?.('[role="button"]')) { e.preventDefault(); e.target.click(); }
});

function setNotesOpen(open) {
  state.notesOpen = open;
  $('notesToggle').title = open ? 'Hide notes' : 'Show notes';
  $('notesToggle').setAttribute('aria-label', $('notesToggle').title);
  applyLayout();
}
// Size and arrange the right column from the saved layout.
// The bars over the page (the tabs, and a phone's top bar) put away while reading, so the text has the room. The
// button is at the start of the line over the note box, which stays, so it is always there to bring them back.
// On a phone on its side the bars took a quarter of the height (REVIEW.md 73): there they are away unless brought back
// (state.bareSide, kept apart from the choice made upright, state.bare), and a press on the strip along the page's top
// edge (#bareEdge), or the gear, brings them back.
const sidewaysNow = () => matchMedia('(pointer: coarse) and (max-height: 500px) and (orientation: landscape)').matches;
const bareOn = () => (sidewaysNow() ? state.bareSide ?? true : !!state.bare);
function setBare(on) { if (sidewaysNow()) state.bareSide = on; else state.bare = on; save(); paintBare(); }
function paintBare() {
  const on = bareOn(), b = $('bare');
  document.body.classList.toggle('bare', on);
  b.setAttribute('aria-pressed', on);
  b.title = on ? 'Show the tabs and the top bar again' : 'Put the tabs and the top bar away, for more room to read';
  b.setAttribute('aria-label', b.title);
  if (on) paintBareWhere();
}
$('bare').onclick = () => setBare(!bareOn());
// The skip buttons, first in the order Tab goes in: to what the pane in use shows (a document's text, a book's or a page's
// frame, a viewer), or to the note box. A part that cannot take focus is given it for the moment (tabindex -1).
$('skipText').onclick = () => {
  const v = views[state.active], to = v?.scroller || v?.frame || v?.body;
  if (!to) return;
  if (!to.matches('iframe, [tabindex]')) to.tabIndex = -1;
  to.focus({ preventScroll: true });
};
$('skipNote').onclick = () => input.focus();
// With nothing focused and nothing pressed yet, Tab starts at them: the browser's own starting point can be left in the file
// list by its first drawing (it was 52 presses from there to the note box). After a press, Tab goes on from it, as usual.
let pressedYet = false;
document.addEventListener('pointerdown', () => { pressedYet = true; }, { once: true, capture: true });
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Tab' || e.shiftKey || pressedYet || document.activeElement !== document.body) return;
  e.preventDefault();
  $('skipText').focus();
});
matchMedia('(pointer: coarse) and (max-height: 500px) and (orientation: landscape)').addEventListener('change', () => paintBare());
const bareEdge = el('button');
bareEdge.id = 'bareEdge';
bareEdge.type = 'button';
bareEdge.title = 'Bring the bar back';
bareEdge.setAttribute('aria-label', bareEdge.title);
bareEdge.onclick = () => setBare(false);
$('work').append(bareEdge);
// While they are away, two small muted things lie over the page's top left corner: a gear, which brings the bars back
// and opens the sidebar at its settings; and, for a PDF, the page being read ("page 7 of 120"), which the tab said.
const bareBar = el('div'), bareGear = el('button', 'ic'), bareTools = el('button', 'ic'), bareWhere = el('small'), bareLess = el('button', '', '−'), bareMore = el('button', '', '+');
bareBar.id = 'bareBar';
bareGear.id = 'bareGear';
bareWhere.id = 'bareWhere';
bareGear.type = 'button';
bareGear.title = 'Settings and the sidebar: brings the tabs and the top bar back';
bareGear.setAttribute('aria-label', bareGear.title);
bareGear.append($('settingsBtn').querySelector('svg').cloneNode(true));
// On a phone, a PDF's own bar (its name, smaller and larger, night, reader, keep) comes out with the sliders button in
// the top bar; with that bar away, the same button is here (see togglePdfTools).
bareTools.id = 'bareTools';
bareTools.type = 'button';
bareTools.title = $('mTools').title;
bareTools.setAttribute('aria-label', bareTools.title);
bareTools.append($('mTools').querySelector('svg').cloneNode(true));
bareTools.onclick = () => togglePdfTools();
// A PDF's smaller and larger, too: on a phone its own bar, which has them, is put away.
for (const [b, id, title, times] of [[bareLess, 'bareLess', 'Smaller pages', 1 / 1.25], [bareMore, 'bareMore', 'Larger pages', 1.25]]) {
  b.id = id;
  b.type = 'button';
  b.title = title;
  b.setAttribute('aria-label', title);
  b.onclick = () => { const z = views[state.active]?.zoom; if (z?.path === state.panes[state.active]?.active) z.by(times); };
}
// Find in what is open (Ctrl/Cmd+F): with the bars away, here; on a phone, in its top bar too (mFind). A PDF has its own
// (drawPdf); a page of a book, markdown, a text or code file and an HTML page have the one below (openFind).
const bareFind = el('button', '', 'find');
bareFind.id = 'bareFind';
bareFind.type = 'button';
bareFind.title = 'Find words in this document (Ctrl/Cmd+F)';
bareFind.setAttribute('aria-label', bareFind.title);
const openPdfFind = () => {
  const f = views[state.active]?.pdfFind, here = !!f && f.path === state.panes[state.active]?.active;
  if (here) f.open();
  return here;   // false: no PDF of the reader's own is in front
};
bareFind.onclick = () => openFind();
bareWhere.title = 'Go to a page';
bareWhere.onclick = () => pageBox(bareWhere, state.active);
$('mFind').onclick = () => openFind();
bareBar.append(bareGear, bareTools, bareFind, bareLess, bareMore, bareWhere);
$('work').append(bareBar);
bareGear.onclick = () => {
  if (sidewaysNow()) state.bareSide = false; else state.bare = false;
  paintBare();
  if (seekOn()) { save(); openSeek(); setSettingsOpen(true); return; }
  setSideOpen(true);
  save();
  if (phone.matches && !document.body.classList.contains('m-side')) drawer('side');   // on a phone the sidebar is a drawer
  setSettingsOpen(true);
};
// A viewer's own bar (a PDF's, a picture's) stays where it is while the tabs are away: the two go under it, not over it,
// and the page is not said twice where that bar is saying it.
function paintBareWhere() {
  const v = views[state.active], w = v?.where, bar = v?.body?.querySelector('.viewbar'), shown = !!bar?.offsetHeight;
  bareBar.style.top = (shown ? bar.getBoundingClientRect().bottom - $('work').getBoundingClientRect().top : 0) + 6 + 'px';
  const open = state.panes[state.active]?.active, said = shown && !!bar.querySelector('.pdfwhere')?.offsetHeight;   // `said`: the PDF's own bar is showing, page, − and + and all
  bareWhere.textContent = w && w.path === open && !said ? w.text : '';
  bareLess.hidden = bareMore.hidden = !(v?.zoom?.path === open && isPdf(open || '')) || said;
  bareTools.hidden = !isPdf(open || '');
  bareFind.hidden = !(isPdf(open || '') ? v?.pdfFind?.path === open : findable(open));
  bareTools.setAttribute('aria-pressed', !!state.pdfTools);
}
addEventListener('resize', paintBareWhere);
function applyLayout() {
  paintBare();
  const split = state.panes.length > 1, r = $('right');
  document.body.classList.toggle('no-right', !split && !state.notesOpen);
  r.classList.toggle('no-doc', !split);
  r.classList.toggle('no-notes', !state.notesOpen);
  r.classList.toggle('notes-top', state.notesTop);
  // The list's width (a computer: dragged at its edge, from 250 to 360 px; see sideGrip).
  document.documentElement.style.setProperty('--side-w', Math.max(250, Math.min(360, state.sideW || 250)) + 'px');
  // One width for the column, whether or not it holds a document.
  const w = Math.max(240, Math.min(state.notesW, innerWidth * 0.6));
  r.style.setProperty('--right-w', Math.round(w) + 'px');
  r.style.setProperty('--notes-h', state.notesH + '%');
}
window.addEventListener('resize', applyLayout);
function dragGrip(grip, onMove) {
  grip.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    grip.setPointerCapture(e.pointerId);
    document.body.classList.add('dragging');
    const move = (ev) => { onMove(ev); applyLayout(); };
    const up = () => {
      document.body.classList.remove('dragging');
      grip.removeEventListener('pointermove', move);
      grip.removeEventListener('pointerup', up);
      save();
    };
    grip.addEventListener('pointermove', move);
    grip.addEventListener('pointerup', up);
  });
}
dragGrip($('rightGrip'), (ev) => {
  state.notesW = Math.round(Math.max(240, Math.min(innerWidth - ev.clientX, innerWidth * 0.6)));
});
// The list's edge, on a computer: dragged, it is a little wider (not narrower than it was made, nor more than 360 px).
dragGrip($('sideGrip'), (ev) => { state.sideW = Math.round(Math.max(250, Math.min(360, ev.clientX))); });
$('sideGrip').ondblclick = () => { state.sideW = 250; applyLayout(); save(); };
dragGrip($('hGrip'), (ev) => {
  const b = $('right').getBoundingClientRect();
  const f = state.notesTop ? (ev.clientY - b.top) / b.height : (b.bottom - ev.clientY) / b.height;
  state.notesH = Math.round(Math.max(15, Math.min(85, f * 100)));
});
$('notesToggle').onclick = () => { setNotesOpen(!state.notesOpen); save(); };

// ---- title (FRONTPAGE.md heading, or hub.json) -----------------------------
function setTabTitle() {
  const d = docOf(activeDoc());
  document.title = (d && !d.front ? d.title + ' · ' : '') + config.title;
}
async function loadConfig() {
  // Without the server, fall back to the settings seen last time.
  try { config = ours(await api('/api/config')); store.set(configSlot(), config); }
  catch (e) { const last = store.get(configSlot()); if (!last) throw e; config = homeOf(last); }
  titleEl.textContent = config.title;
  $('flourish').dataset.text = config.title;   // behind the middle pane, in the panel themes
  setTabTitle();
}
// The name is not changed here (that is done on the front page, whose heading it is): with the house beside it, it is the way home.
$('hubHome').onclick = (e) => { if (config.front) openDoc(config.front, { side: e.metaKey || e.ctrlKey || e.altKey }); };

// ---- workspaces and folder upload ---------------------------------------------
// More than one workspace on a hub is set aside in the reader (23 October 2026): its menu and an upload's "open as its
// own workspace" are not offered, as the user does not use them and they may suit OSL better. Everything else of it
// stands (the server's workspaces, its checks, a page told that another was opened elsewhere); true brings them back.
const WORKSPACES = false;
// Open another workspace on the hub. From then on this page names that one (see call), until it loads again.
async function openWorkspace(root) {
  const list = await api('/api/workspace', 'POST', { root });
  config.workspace = list.find((w) => w.current)?.workspace || config.workspace;
}
// Another workspace was opened on the hub (from another device, another tab, or this one): this page still shows the
// one before, and the hub refuses what it asks. What waits to be sent is kept for when that one is open again.
function workspaceMoved() {
  const b = $('moved');
  if (!b.hidden) return;
  b.textContent = `Another workspace was opened on the hub. This page still shows “${config.title}”; nothing done here goes into the other one, and what waits to be sent is kept for when “${config.title}” is open again. Show the open one`;
  b.hidden = false;
}
async function loadWorkspaces() {
  let list;
  try { list = await api('/api/workspaces'); } catch { return; }
  const sel = $('workspace');
  sel.innerHTML = '';
  for (const w of list) sel.append(new Option((w.home ? '' : '↳ ') + w.name, w.root, w.current, w.current));
  sel.hidden = !WORKSPACES || list.length < 2;
  sel.onchange = async () => { await openWorkspace(sel.value); location.href = '/'; };
}
// ---- a folder on this device, and its copy in the workspace ----
// An uploaded folder is a copy: the server watches the copy, not the folder it came from. "update…" on the
// folder's page brings the copy up to date: it reads the folder on this device again, asks the server what the
// copy holds (each file's size and date), and sends only what is new or was changed since. Nothing is taken out
// of the copy. A browser that can (Chrome and its kin, on a computer) remembers which folder it was, so after the
// first time it asks only for leave to read it; any other is shown the folder chooser each time.
// Nothing is read into memory to do this: a folder is walked for names, sizes and dates, and a file that has to
// be sent is streamed from the disk by the browser, one at a time.
const canPick = 'showDirectoryPicker' in window;
const folderHandles = {   // the folders chosen, by workspace and name; kept apart from the copies, as plain handles the browser can store
  db: () => new Promise((ok, no) => { const r = indexedDB.open('hub-folders', 1); r.onupgradeneeded = () => r.result.createObjectStore('handles'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }),
  async get(folder) {
    try { const db = await this.db(); return await new Promise((ok) => { const q = db.transaction('handles').objectStore('handles').get(keyOf(folder)); q.onsuccess = () => ok(q.result || null); q.onerror = () => ok(null); }); }
    catch { return null; }
  },
  async set(folder, handle) {
    try { const db = await this.db(); await new Promise((ok) => { const t = db.transaction('handles', 'readwrite'); t.objectStore('handles').put(handle, keyOf(folder)); t.oncomplete = t.onerror = t.onabort = () => ok(); }); }
    catch { /* not remembered: the chooser is shown next time */ }
  },
};
const picked = new Map();   // folders chosen in this visit, by name: remembered once they are in the workspace
const leftOut = (rel, file) => rel.split('/').some((x) => x.startsWith('.') || x === 'node_modules') || file.size > uploadLimit;
// Every file in a chosen folder, each with its path from (and including) the folder's own name. Hidden files are not
// sent, but a codebase's .gitignore files are read (they say what else to leave out), and a .git folder is noted, not
// gone into: it says the folder is a codebase. (The browser's own chooser and a drop give every file; see codeInfo.)
async function filesIn(handle, rel = handle.name, out = []) {
  for await (const [name, h] of handle.entries()) {
    if (name === '.git' && h.kind === 'directory') { out.push({ rel: rel + '/.git/', file: null }); continue; }
    if (name === '.gitignore' && h.kind === 'file') { const file = await h.getFile().catch(() => null); if (file) out.push({ rel: rel + '/' + name, file }); continue; }
    if (name.startsWith('.') || name === 'node_modules' || name === '__pycache__') continue;
    if (h.kind === 'directory') await filesIn(h, rel + '/' + name, out);
    else { const file = await h.getFile().catch(() => null); if (file) out.push({ rel: rel + '/' + name, file }); }
  }
  return out;
}

// ---- what a folder brings when it is added: its kinds of file, how far down, and, for a codebase, the code alone -----
// A folder is taken for a codebase when its top holds what a project of some language has (a package.json, a
// pyproject.toml, a Makefile…), a .gitignore, or a .git folder. Whether it is treated as one is asked when it is added:
// a folder of web pages to read may have a package.json too. Treated as one, it is sent without what its .gitignore
// files list, nor what tools fetch or make for any project: dependencies, caches, build output, lock files, compiled
// files. And the library lists it under Code.
const CODE_MARKS = new Set(['package.json', 'pyproject.toml', 'setup.py', 'setup.cfg', 'requirements.txt', 'Pipfile', 'Cargo.toml', 'go.mod',
  'pom.xml', 'build.gradle', 'build.gradle.kts', 'settings.gradle', 'Gemfile', 'composer.json', 'Makefile', 'CMakeLists.txt', 'deno.json',
  'tsconfig.json', 'mix.exs', 'Package.swift', 'pubspec.yaml', 'meson.build', '.gitignore', '.git']);
const FLUFF_DIRS = new Set(['node_modules', '__pycache__', 'venv', 'site-packages', 'bower_components', 'jspm_packages', 'vendor', 'dist',
  'build', 'out', 'target', 'coverage', 'htmlcov', 'Pods', 'DerivedData', 'obj', 'cmake-build-debug', 'cmake-build-release']);
const FLUFF_FILES = /^(package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb|Cargo\.lock|poetry\.lock|Pipfile\.lock|composer\.lock|Gemfile\.lock|go\.sum)$|\.(pyc|pyo|o|obj|a|so|dylib|dll|exe|class|jar|war|whl|egg|min\.js|min\.css|map|log)$/i;
// A .gitignore's patterns, as tests on a path from the folder the file is in: enough of git's rules for the files
// people write. "#" a comment; "!" takes back what an earlier line left out; "/" at the end, folders only; "/" at the
// start or inside, from this folder only (otherwise at any depth); "*", "?", "[…]", and "**" for any folders.
function gitRules(text, base) {
  const rules = [], esc = (c) => c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  for (let line of text.split(/\r?\n/)) {
    if (!line.trim() || line.startsWith('#')) continue;
    line = line.replace(/(?<!\\)\s+$/, '');
    let neg = false, dirOnly = false;
    if (line.startsWith('!')) { neg = true; line = line.slice(1); } else if (/^\\[!#]/.test(line)) line = line.slice(1);
    if (line.endsWith('/')) { dirOnly = true; line = line.slice(0, -1); }
    const anchored = line.includes('/');
    line = line.replace(/^\//, '');
    if (!line) continue;
    let re = '';
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (c === '*' && line[i + 1] === '*') { if (line[i + 2] === '/') { re += '(?:.*/)?'; i += 2; } else { re += '.*'; i++; } }
      else if (c === '*') re += '[^/]*';
      else if (c === '?') re += '[^/]';
      else if (c === '[' && line.indexOf(']', i + 2) > 0) { const end = line.indexOf(']', i + 2); re += '[' + line.slice(i + 1, end).replace(/^!/, '^').replace(/\\/g, '\\\\') + ']'; i = end; }
      else if (c === '\\' && i + 1 < line.length) re += esc(line[++i]);
      else re += esc(c);
    }
    try { rules.push({ base, neg, dirOnly, re: new RegExp((anchored ? '^' : '^(?:.*/)?') + re + '(?:/.*)?$') }); } catch { /* a line git would not take either */ }
  }
  return rules;
}
// Whether git would leave `rel` (a path from the codebase's folder) out: the last line that speaks of it decides, and
// what is in a folder left out is left out, whatever a later "!" says of it.
function gitIgnores(rules, rel) {
  const says = (path, dir) => {
    let out = false;
    for (const r of rules) {
      if ((r.dirOnly && !dir) || (r.base && !path.startsWith(r.base + '/'))) continue;
      if (r.re.test(r.base ? path.slice(r.base.length + 1) : path)) out = !r.neg;
    }
    return out;
  };
  const parts = rel.split('/');
  for (let i = 1; i < parts.length; i++) if (says(parts.slice(0, i).join('/'), true)) return true;
  return says(rel, false);
}
// For each top folder among the files: whether it looks like a codebase (and why), and its .gitignore lines.
async function codeInfo(files) {
  const info = new Map();
  for (const top of new Set(files.map((f) => f.rel.split('/')[0]))) info.set(top, { why: '', rules: [] });
  for (const { rel, file } of files) {
    const parts = rel.split('/'), it = info.get(parts[0]);
    const vague = (w) => !w || w === '.gitignore' || w === '.git';   // a project's own file says more of what it is
    if (parts.length === 2 && CODE_MARKS.has(parts[1]) && vague(it.why)) it.why = parts[1];
    if (parts[1] === '.git' && !it.why) it.why = '.git';
    if (parts[parts.length - 1] === '.gitignore' && file && !parts.slice(1, -1).some((x) => x.startsWith('.'))) {
      const text = await file.text().catch(() => '');
      it.rules.push(...gitRules(text, parts.slice(1, -1).join('/')));
    }
  }
  // A deeper .gitignore speaks after the ones above it.
  for (const it of info.values()) it.rules.sort((a, b) => a.base.split('/').filter(Boolean).length - b.base.split('/').filter(Boolean).length);
  return info;
}
// What of the files is sent, as chosen: `code` (top folders treated as codebases), `ext` (one kind of file, '' for all),
// `deep` (what is in a folder's folders too, or only the files at its top). Says how many were left out, and why.
function chooseFiles(files, info, { code, ext, deep }) {
  const ok = [], big = [], out = new Map();
  const skip = (why) => out.set(why, (out.get(why) || 0) + 1);
  // A Python environment is a folder with pyvenv.cfg in it, whatever it is called.
  const envs = new Set(files.filter((f) => /(^|\/)pyvenv\.cfg$/.test(f.rel)).map((f) => f.rel.slice(0, -'/pyvenv.cfg'.length)));
  for (const f of files) {
    const parts = f.rel.split('/'), top = parts[0], inner = parts.slice(1).join('/');
    if (!f.file || parts.some((x) => x.startsWith('.') || x === 'node_modules')) { skip('hidden'); continue; }
    if (code.has(top)) {
      const dirs = parts.slice(1, -1);
      if (dirs.some((x, i) => FLUFF_DIRS.has(x) || x.endsWith('.egg-info') || envs.has(parts.slice(0, i + 2).join('/'))) || FLUFF_FILES.test(parts[parts.length - 1])) { skip('fluff'); continue; }
      if (gitIgnores(info.get(top)?.rules || [], inner)) { skip('gitignore'); continue; }
    }
    if (!deep && parts.length > 2) { skip('deeper'); continue; }
    if (ext && extOf(f.rel) !== ext) { skip('type'); continue; }
    if (f.file.size > uploadLimit) { big.push(f); continue; }
    ok.push(f);
  }
  return { ok, big, out };
}
const extOf = (rel) => { const name = rel.split('/').pop(), dot = name.lastIndexOf('.'); return dot > 0 ? name.slice(dot).toLowerCase() : name; };
// The kinds of file there are, the most common first: [ext, how many].
const kindsIn = (files) => { const n = new Map(); for (const { rel, file } of files) if (file && !rel.split('/').some((x) => x.startsWith('.'))) n.set(extOf(rel), (n.get(extOf(rel)) || 0) + 1); return [...n].sort((a, b) => b[1] - a[1]); };
// "412 files (left out: 3 hidden; 120 dependencies and build output; …)".
function saysChosen({ ok, big, out }) {
  const why = { hidden: 'hidden', fluff: 'dependencies, caches and build output', gitignore: 'listed in .gitignore', deeper: 'in its folders', type: 'of other kinds' };
  const parts = [...out].map(([k, n]) => `${n} ${why[k]}`);
  if (big.length) parts.push(`${big.length} over ${mb(uploadLimit)}, more than the server takes: ` + big.slice(0, 3).map((f) => f.rel.split('/').pop()).join(', ') + (big.length > 3 ? '\u2026' : ''));
  return `${ok.length} file${ok.length === 1 ? '' : 's'}` + (parts.length ? ` (left out: ${parts.join('; ')})` : '');
}
// The controls for the above, in an upload's dialog; `changed` is called with what they now say.
function chooseControls(files, info, changed) {
  const tops = [...info.keys()], code = new Set(tops.filter((t) => info.get(t).why));
  const kinds = kindsIn(files), type = el('select'), deepWrap = el('label', 'check'), deep = el('input'), codeWrap = el('label', 'check'), codeBox = el('input');
  type.title = 'Send only one kind of file';
  type.append(new Option(`All kinds of file (${kinds.reduce((n, [, c]) => n + c, 0)})`, ''));
  for (const [ext, n] of kinds.slice(0, 40)) type.append(new Option(`Only ${ext} (${n})`, ext));
  deep.type = codeBox.type = 'checkbox';
  deep.checked = true;
  deepWrap.append(deep, ' Its folders too (unticked: only the files at its top)');
  codeBox.checked = code.size > 0;
  const looks = tops.filter((t) => info.get(t).why).map((t) => `${tops.length > 1 ? t + ': ' : ''}${info.get(t).why}`);
  codeWrap.append(codeBox, ` Treat ${tops.length > 1 ? 'those that look like one' : 'it'} as a codebase: leave out dependencies, build output and what .gitignore lists, and list ${tops.length > 1 ? 'them' : 'it'} under Code` + (looks.length ? ` (${tops.length > 1 ? 'looks like one: ' : 'it looks like one: '}${looks.join(', ')})` : ''));
  if (tops.length > 1 && !code.size) codeBox.disabled = true, codeWrap.title = 'None of these looks like a codebase';
  const now = () => ({ code: codeBox.checked ? code : new Set(), ext: type.value, deep: deep.checked });
  for (const c of [type, deep, codeBox]) c.onchange = () => changed(now());
  if (tops.length === 1 && !code.size) code.add(tops[0]);   // one folder that does not look like a codebase can still be treated as one
  return { els: [codeWrap, type, deepWrap], now };
}

// The folder on this device that `folder` of the workspace is a copy of, as its files: the one remembered, or one chosen now.
async function sourceOf(folder) {
  if (!canPick) {
    // No lasting hold on a folder in this browser: the chooser, each time.
    return new Promise((ok) => {
      const inp = el('input');
      inp.type = 'file'; inp.webkitdirectory = true; inp.multiple = true;
      inp.onchange = () => ok({ name: (inp.files[0]?.webkitRelativePath || '').split('/')[0], files: [...inp.files].map((file) => ({ rel: file.webkitRelativePath || file.name, file })) });
      inp.oncancel = () => ok(null);
      inp.click();
    });
  }
  let handle = await folderHandles.get(folder);
  if (handle && (await handle.queryPermission({ mode: 'read' })) !== 'granted' && (await handle.requestPermission({ mode: 'read' }).catch(() => 'denied')) !== 'granted') handle = null;
  const known = !!handle;   // the folder this one was uploaded from: whatever it is called on its disk, it is the one
  if (!handle) { try { handle = await showDirectoryPicker({ mode: 'read' }); } catch { return null; } }
  return { name: handle.name, handle, known, files: await filesIn(handle).catch(() => null) };
}
async function updateFolder(folder) {
  const src = await sourceOf(folder);   // first, while the press still counts as one: a browser gives leave to read only then
  if (!src) return;
  const name = folder.split('/').pop();
  let box, line = el('p', '', 'Looking at what is in the folder\u2026');
  const done = (text) => { line.textContent = text; const ok = el('button', 'main', 'OK'); ok.onclick = closeGate; box.append(ok); ok.focus(); };
  showGate(`Update \u201c${name}\u201d`, (card) => { box = card; card.append(line); });
  if (!src.files) return done('That folder could not be read. It may have been moved or renamed: press "update\u2026" again and choose it.');
  if (src.name !== name && !src.known && !(await new Promise((ok) => {
    const go = el('button', 'main', `Update from \u201c${src.name}\u201d`), no = el('button', 'link', 'Cancel');
    line.textContent = `The folder chosen is \u201c${src.name}\u201d, and this one is \u201c${name}\u201d. What is in it would be added here.`;
    go.onclick = () => { go.remove(); no.remove(); ok(true); };
    no.onclick = () => ok(false);
    box.append(go, no);
  }))) return closeGate();
  let have;
  try { have = new Map((await api('/api/files?path=' + encodeURIComponent(folder))).map((f) => [f.asked || f.path, f])); }   // a file saved under a shorter name, by the one it was given
  catch (e) { return done(e.offline ? 'The server is not reachable.' : `The server that is running is older than this: ${startAgain}, then press "update\u2026" once more.`); }
  // New: not in the copy. Changed: another size, or touched on this device after its copy was made (two seconds' grace: some disks keep time in steps).
  const send = [];
  let skipped = 0;
  for (const { rel, file } of src.files) {
    if (leftOut(rel, file)) { skipped++; continue; }
    const path = folder + rel.slice(src.name.length), was = have.get(path);
    if (!was) send.push({ path, file, fresh: true });
    else if (was.size !== file.size || file.lastModified / 1000 > was.changed + 2) send.push({ path, file, fresh: false });
  }
  let added = 0, updated = 0, failed = 0;
  for (const [i, { path, file, fresh }] of send.entries()) {
    line.textContent = `Sending ${i + 1} of ${send.length}\u2026`;
    try {
      const r = await call('/api/upload?path=' + encodeURIComponent(path) + (fresh ? '' : '&replace=1'), { method: 'POST', body: file }).then((res) => res.json()).catch(() => ({}));
      if (r.replaced) updated++; else if (r.saved) added++; else failed++;
    } catch { failed += send.length - i; break; }   // out of reach: the rest would go the same way
  }
  if (src.handle) await folderHandles.set(folder, src.handle);
  if (added || updated) await loadDocs();
  const some = (n, what) => `${n} ${what}`;
  done((send.length ? [added && some(added, 'added'), updated && some(updated, 'updated'), failed && some(failed, 'not sent (press "update\u2026" again to retry)')].filter(Boolean).join(', ') + '.' : 'Nothing is new or changed.')
    + ` ${src.files.length - skipped - send.length} as they were.` + (skipped ? ` ${skipped} hidden or over 50 MB left out.` : ''));
}
// A browser's folder picker refuses some folders outright ("it contains system files": a home folder, a drive's top, a
// Library). Its older chooser does not, and gives every file to choose from here (system and hidden ones are left out
// by chooseFiles). When the picker comes back with nothing, that one is offered for a few seconds at the foot of the screen.
function offerOtherChooser() {
  document.querySelector('.otherChooser')?.remove();
  const box = el('div', 'otherChooser'), b = el('button', '', 'choose with the other chooser'), x = el('button', 'link', '\u00d7');
  b.onclick = () => { box.remove(); $('folderInput').click(); };
  x.onclick = () => box.remove();
  x.setAttribute('aria-label', 'Dismiss');
  box.append(el('span', '', 'No folder opened. If the browser said it holds system files: '), b, x);
  document.body.append(box);
  setTimeout(() => box.remove(), 8000);
}
$('uploadBtn').onclick = async () => {
  if (!canPick) return $('folderInput').click();
  let handle;
  try { handle = await showDirectoryPicker({ mode: 'read' }); } catch { offerOtherChooser(); return; }   // closed without choosing, or the folder refused
  picked.set(handle.name, handle);
  const files = await filesIn(handle);
  const all = [...gathered.filter((g) => !files.some((f) => f.rel === g.rel)), ...files];
  gathered = [];
  if (all.length) offerUpload(all);
};
// A browser's folder chooser gives one folder at a time. Several are gathered by choosing again ("add another
// folder…" in the dialog: what was chosen so far is held in `gathered`), or by dropping them all on the sidebar at once.
let gathered = [];
$('folderInput').onchange = (e) => {
  const files = [...e.target.files].map((file) => ({ rel: file.webkitRelativePath || file.name, file }));
  e.target.value = '';
  const all = [...gathered.filter((g) => !files.some((f) => f.rel === g.rel)), ...files];
  gathered = [];
  if (all.length) offerUpload(all);
};
// Everything in the folders dropped, each file with its path from the folder dropped. Null if no folder was among them.
async function droppedFolders(data) {
  const entries = [...(data.items || [])].map((it) => it.webkitGetAsEntry?.()).filter(Boolean);
  if (!entries.some((en) => en.isDirectory)) return null;
  const files = [];
  const walk = async (en) => {
    if (en.isFile) { const file = await new Promise((ok, no) => en.file(ok, no)).catch(() => null); if (file) files.push({ rel: en.fullPath.replace(/^\//, ''), file }); return; }
    const reader = en.createReader();
    for (;;) {   // a folder is read out a batch at a time, until a batch comes back empty
      const batch = await new Promise((ok, no) => reader.readEntries(ok, no)).catch(() => []);
      if (!batch.length) break;
      for (const inner of batch) await walk(inner);
    }
  };
  for (const en of entries) if (en.isDirectory) await walk(en);
  return files;
}

// The largest file the server takes in one upload, from its /api/device (50 MB until it has said). Asked once, at start.
let uploadLimit = 50 * 1024 * 1024;
// What to do about a server older than the page.
const startAgain = 'stop it and start it again (npm start)';
async function loadUploadLimit() {
  const origin = hub.url;
  try {
    const r = await call('/api/device', { quiet: true });
    const d = r.ok ? await r.json() : null;
    if (origin !== hub.url) return;
    if (d?.maxUpload > 0) uploadLimit = d.maxUpload;
  } catch { /* the old limit stands */ }
}

// A folder goes by a name of its own in the hub, asked for when it is uploaded: the name it has on the disk it
// came from is only what is offered first. So two folders called "Music", from two drives, can be told apart here,
// and a folder renamed on its disk since is not held to its old name. Characters no disk takes are left out.
const hubName = (s) => s.replace(/[\\/:*?"<>|\x00-\x1f]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/^\.+/, '').slice(0, 80).trim();
const underName = (files, from, to) => (to === from ? files : files.map((f) => (f.rel.split('/')[0] === from ? { ...f, rel: to + f.rel.slice(from.length) } : f)));
const takenName = (name) => allDocs.some((d) => d.path.toLowerCase().startsWith(name.toLowerCase() + '/'));
function nameBox(folder, onChange) {
  const wrap = el('label', 'nameRow', 'Name in the hub '), box = el('input'), says = el('p', 'sub');
  box.value = folder;
  box.maxLength = 80;
  box.autocomplete = 'off';
  box.spellcheck = false;
  box.title = 'What this folder is called here. It need not be its name on the disk it came from.';
  wrap.append(box);
  const name = () => hubName(box.value) || folder;
  const paint = () => {
    says.textContent = takenName(name()) ? `There is a folder \u201c${name()}\u201d here already: these files would be added to it. Give this one another name to keep them apart.` : name() !== folder ? `On its disk it is \u201c${folder}\u201d; here it will be \u201c${name()}\u201d.` : '';
    says.hidden = !says.textContent;
    onChange?.(name());
  };
  box.addEventListener('input', paint);
  return { wrap, says, name, paint };
}
// "Tags" in the upload dialogs (12 November 2026): what is uploaded can be put under tags as it is added, instead of
// found again afterwards and tagged. Names are typed with a space between (a "#" before one is allowed and not
// needed); the tags used lately are offered under the box as marks that write a name in, or take it out again. A name
// not used yet makes the tag. `tags()`: the names, each once, written as a tag of that name already is.
function tagField(preset = []) {
  const wrap = el('label', 'tagRow', 'Tags '), box = el('input'), chips = el('div', 'tags');
  box.type = 'text';
  box.autocomplete = 'off';
  box.spellcheck = false;
  box.setAttribute('autocapitalize', 'off');
  box.placeholder = 'none (names, a space between)';
  box.title = 'Put what is added under these tags. Names with a space between; a new name makes the tag.';
  box.value = preset.map((t) => '#' + t).join(' ');
  wrap.append(box);
  const typed = () => box.value.split(/[\s,]+/).map(tagName).filter(Boolean);
  const tags = () => [...new Map(typed().map((t) => [t.toLowerCase(), groups.find((g) => g.tag.toLowerCase() === t.toLowerCase())?.tag || t])).values()];
  const paint = () => {
    const now = new Set(tags().map((t) => t.toLowerCase()));
    const offered = [...new Set([FAV, ...recentGroups().map((g) => g.tag), ...preset])].slice(0, 8);
    chips.replaceChildren(...offered.map((t) => {
      const b = el('button', 'tag', '#' + t), on = now.has(t.toLowerCase());
      b.type = 'button';
      b.setAttribute('aria-pressed', on);
      b.title = on ? `Not under #${t} after all` : `Put under #${t} as well`;
      b.onclick = () => { box.value = (on ? typed().filter((x) => x.toLowerCase() !== t.toLowerCase()) : [...typed(), t]).map((x) => '#' + x).join(' '); paint(); };
      return b;
    }));
  };
  box.addEventListener('input', paint);
  paint();
  return { els: [wrap, chips], tags };
}
// The folders that arrived, put under the tags asked for in the dialog. What was done, to say (or '').
function tagFolders(tags, folders) {
  const there = folders.filter((f) => allDocs.some((d) => d.path.startsWith(f + '/')));
  if (!tags.length || !there.length) return '';
  for (const t of tags) addToTag(t, there.map((f) => ({ label: refLabel(f.split('/').pop()) + '/', target: encPath(f) + '/' })));
  return `Put under ${tags.map((t) => '#' + t).join(' ')}.`;
}
// The folder chosen is remembered for "update\u2026" under the name it goes by here.
function pickedAs(from, to) { if (to !== from && picked.has(from)) { picked.set(to, picked.get(from)); picked.delete(from); } }
// After a folder is picked: say what was found, and ask what of it to send (see chooseFiles) and where it should go.
async function offerUpload(files) {
  const folders = [...new Set(files.map((f) => f.rel.split('/')[0]))];
  if (folders.length > 1) return offerUploads(files, folders);
  const folder = files[0].rel.split('/')[0], info = await codeInfo(files);
  const said = el('p');
  let ok = [], chosen = null;
  const choose = (how) => {
    chosen = how;
    const c = chooseFiles(files, info, how);
    ok = c.ok;
    said.textContent = saysChosen(c) + '. Where should they go?';
    add.disabled = fresh.disabled = !ok.length;
  };
  const controls = chooseControls(files, info, choose);
  // Every folder gets a front page. Use one it already has, pick one of its
  // top-level markdown files, or have one made.
  const tops = files.filter(({ rel, file }) => file && rel.split('/').length === 2 && /\.md$/i.test(rel));
  const own = tops.find(({ rel }) => rel.endsWith('/FRONTPAGE.md'));
  const pick = el('select');
  pick.title = 'The front page for this folder';
  if (own) pick.append(new Option('Front page: use its FRONTPAGE.md', '-'));
  else {
    pick.append(new Option('Front page: make a new one', ''));
    for (const { rel } of tops) pick.append(new Option('Front page: copy ' + rel.split('/')[1], rel));
    const readme = tops.find(({ rel }) => /\/readme\.md$/i.test(rel));
    if (readme) pick.value = readme.rel;
  }
  const front = () => (pick.value === '-' ? null : { from: tops.find((f) => f.rel === pick.value)?.file || null });
  const add = el('button', 'main', '');
  const as = nameBox(folder, (n) => { add.textContent = `Add to this workspace, as the folder “${n}”`; });
  const tagged = tagField();
  add.onclick = () => { const to = as.name(); pickedAs(folder, to); if (chosen.code.size) markCode([to]); runUpload(underName(ok, folder, to), null, to, front(), lock.checked, [], tagged.tags()); };
  const fresh = el('button', '', 'Open as its own workspace, in place of this one');
  fresh.title = 'Nothing is deleted: the current workspace stays on disk and in the workspace menu';
  fresh.onclick = () => runUpload(ok, as.name(), as.name(), front());
  fresh.hidden = !WORKSPACES;   // set aside (see WORKSPACES)
  choose(controls.now());
  // A folder added to this workspace can be locked: its password is chosen the first time it is opened.
  const lockWrap = el('label', 'check'), lock = el('input');
  lock.type = 'checkbox';
  lockWrap.append(lock, ' Lock this folder: ask for a password before showing it');
  lock.onchange = () => { fresh.disabled = lock.checked; fresh.title = lock.checked ? 'A lock is for a folder inside a workspace' : 'Nothing is deleted: the current workspace stays on disk and in the workspace menu'; };
  const cancel = el('button', 'link', 'Cancel');
  cancel.onclick = closeGate;
  showGate(`Upload “${folder}”`, (card) => card.append(said, ...controls.els, as.wrap, as.says, pick, ...tagged.els, lockWrap, add, fresh, anotherFolder(files), cancel, ...servedHint()), true);
  as.paint();
  add.focus();
}
// On the hub's own computer an upload is a second copy of a folder already on its disk: it can be shown where it is instead.
function servedHint() {
  if (!canServe()) return [];
  const p = el('p', 'sub', 'This is the hub\u2019s own computer: rather than copying the folder in, it can be shown where it is, taking no room. '), b = el('button', 'link', 'show a folder where it is\u2026');
  b.onclick = () => { closeGate(); showServed(); };
  p.append(b);
  return [p];
}
// The folders added as codebases are kept in the workspace's settings, so the library on every device lists them under Code.
async function markCode(folders) {
  const code = [...new Set([...(config.code || []), ...folders])];
  try { config = ours(await api('/api/config', 'PUT', { code })); store.set(configSlot(), config); } catch { /* listed by what they hold, until it can be said */ }
}
// "add another folder…": the chooser again, and what it gives joins what is here already.
function anotherFolder(files) {
  const b = el('button', '', 'Add another folder…');
  b.title = 'Choose one more folder to upload together with this';
  b.onclick = () => { gathered = files; $('uploadBtn').onclick(); };
  return b;
}
// Several folders at once: each joins this workspace under its own name. A folder's front page is its own
// FRONTPAGE.md, or else a copy of its README.md, or else a new one.
async function offerUploads(files, folders) {
  const info = await codeInfo(files), said = el('p');
  let ok = [], chosen = null;
  const choose = (how) => {
    chosen = how;
    const c = chooseFiles(files, info, how);
    ok = c.ok;
    said.textContent = `${folders.length} folders: ` + saysChosen(c) + ':';
    for (const [f, n] of counts) n.textContent = ` ${ok.filter(({ rel }) => rel.startsWith(f + '/')).length} files${chosen.code.has(f) ? ', a codebase' : ''} `;
  };
  const counts = new Map();
  const controls = chooseControls(files, info, choose);
  const list = el('div', 'fly');
  const names = new Map();   // each folder's name in the hub, as typed in its line
  for (const f of folders) {
    const row = el('div'), out = el('button', 'link', 'leave out'), as = nameBox(f);
    names.set(f, as);
    const n = el('small');
    counts.set(f, n);
    row.append(as.wrap, n, out, as.says);
    out.onclick = () => offerUpload(files.filter(({ rel }) => rel.split('/')[0] !== f));
    list.append(row);
    as.paint();
  }
  const frontOfUpload = (f) => {
    const tops = files.filter(({ rel, file }) => file && rel.startsWith(f + '/') && rel.split('/').length === 2 && /\.md$/i.test(rel));
    if (tops.some(({ rel }) => rel.endsWith('/FRONTPAGE.md'))) return null;
    return { from: tops.find(({ rel }) => /\/readme\.md$/i.test(rel))?.file || null };
  };
  const lockWrap = el('label', 'check'), lock = el('input');
  lock.type = 'checkbox';
  lockWrap.append(lock, ' Lock these folders: ask for a password before showing them');
  const tagged = tagField();
  const add = el('button', 'main', `Add all ${folders.length} to this workspace`);
  add.onclick = () => {
    const fronts = new Map(folders.map((f) => [f, frontOfUpload(f)])), to = (f) => names.get(f).name();
    let all = ok;
    for (const f of folders) { all = underName(all, f, to(f)); pickedAs(f, to(f)); }
    if (chosen.code.size) markCode(folders.filter((f) => chosen.code.has(f)).map(to));
    runUpload(all, null, to(folders[0]), fronts.get(folders[0]), lock.checked, folders.slice(1).map((f) => ({ folder: to(f), front: fronts.get(f) })), tagged.tags());
  };
  const cancel = el('button', 'link', 'Cancel');
  cancel.onclick = closeGate;
  choose(controls.now());
  showGate(`Upload ${folders.length} folders`, (card) => card.append(said, ...controls.els, list, ...tagged.els, lockWrap, add, anotherFolder(files), cancel, ...servedHint()), true);
  add.focus();
}

// Send the files one at a time. `workspace` set: they become a workspace of
// their own (the top folder name is dropped); otherwise they join this one.
// `more`: further folders among the files ({ folder, front } each), when several are uploaded at once.
// `tags`: the tags the folders go under once they are here (the dialog's "Tags"; not for a workspace of its own).
async function runUpload(files, workspace, folder, front, lock, more = [], tags = []) {
  uploading = true;
  try { await sendUpload(files, workspace, folder, front, lock, more, tags); } finally {
    uploading = false;
    // What this upload changed is in the list it fetched at the end; anything else (notes) is still due.
    for (const f of changedFiles) if (!f.endsWith('notes.json')) changedFiles.delete(f);
    if (changedFiles.size && !changeTimer) changeTimer = setTimeout(applyChanges, 250);
  }
}
async function sendUpload(files, workspace, folder, front, lock, more, tags = []) {
  const line = el('p');
  let box;
  showGate(more.length ? `Upload ${more.length + 1} folders` : `Upload “${folder}”`, (card) => { box = card; card.append(line); });
  let saved = 0, skipped = 0, failed = 0, root = '', shortened = 0;
  const whyNot = new Map(); // reason -> how many files
  const notSaved = [];      // the first few files that were tried and refused, by name
  for (const [i, { rel, file }] of files.entries()) {
    line.textContent = `Uploading ${i + 1} of ${files.length}…`;
    const path = workspace ? rel.split('/').slice(1).join('/') : rel;
    const q = '?path=' + encodeURIComponent(path) + (workspace ? '&workspace=' + encodeURIComponent(workspace) : '');
    let why = '', stop = false;
    try {
      const res = await call('/api/upload' + q, { method: 'POST', body: file });
      const r = await res.json().catch(() => ({}));
      if (r.saved) { saved++; root = r.root; } else if (r.skipped) skipped++; else why = r.error || 'error ' + res.status;
      if (r.shortened && (r.saved || r.skipped)) shortened++;
      stop = res.status === 401 || res.status === 403 || res.status === 507; // the rest would fail the same way
    } catch {
      // The connection broke on this file. That need not mean the server has
      // gone, so it is asked: if it answers, only this file is counted as failed
      // and the rest go on.
      const there = await call('/api/config').then((r) => r.ok, () => false);
      why = there ? 'the connection was dropped while sending it' : 'the server was not reachable';
      stop = !there;
    }
    if (why) { failed++; whyNot.set(why, (whyNot.get(why) || 0) + 1); if (notSaved.length < 5) notSaved.push(rel.split('/').pop() + ` (${(file.size / 1048576).toFixed(1)} MB)`); }
    if (stop) { const rest = files.length - i - 1; if (rest) { failed += rest; whyNot.set('not tried after that', rest); } break; }
  }
  line.textContent = `${saved} added` + (skipped ? `, ${skipped} already here and left alone` : '') + '.'
    + (shortened ? ` ${shortened} had a name too long for the hub's system: ${shortened === 1 ? 'it is' : 'they are'} kept under a shorter one, and listed by the name you gave.` : '');
  if (failed) box.append(el('p', 'say', `${failed} not saved: ` + [...whyNot].map(([w, n]) => `${n} × ${w}`).join('; ') + (notSaved.length ? '. Refused: ' + notSaved.join('; ') : '') + '. Nothing was lost on your computer; upload the folder again to retry (files already here are skipped).'));
  const done = el('button', 'main', 'OK');
  done.onclick = closeGate;
  box.append(done);
  // The folder's front page: a copy of the chosen file, or a new one with the
  // folder's name as its title. Never replaces one that is already there.
  const frontText = async (front, folder) => (front.from ? await front.from.text() : `# ${folder}\n\nWhat this folder is for. Press the pencil to change this.\n`);
  if (workspace && root) {
    await openWorkspace(root);
    if (front && !(await api('/api/config')).front) await api('/api/front', 'PUT', { markdown: await frontText(front, folder) });
    location.href = '/';
  } else {
    await loadDocs();
    for (const one of [{ folder, front }, ...more]) {
      if (!allDocs.some((d) => d.path.startsWith(one.folder + '/'))) continue;   // nothing of it arrived
      if (picked.has(one.folder)) { await folderHandles.set(one.folder, picked.get(one.folder)); picked.delete(one.folder); }   // which folder it is a copy of, for "update…"
      if (one.front && !docOf(one.folder + '/FRONTPAGE.md')) { await api('/api/front', 'PUT', { markdown: await frontText(one.front, one.folder), folder: one.folder }); await loadDocs(); }
      if (lock && saved + skipped && !locks()[one.folder]) { await saveLocks({ ...locks(), [one.folder]: {} }); applyLocks(); renderTree(); }
    }
    const put = tagFolders(tags, [folder, ...more.map((m) => m.folder)]);
    if (put) done.before(el('p', 'sub', put));
    if (docOf(folder + '/FRONTPAGE.md')) openDoc(folder + '/FRONTPAGE.md');
    done.focus();
  }
}

// ---- phone: drawers for the sidebar and the notes -------------------------------
// A phone: a narrow window, or a touch screen turned on its side (wider than a narrow window, but short). On its side its
// drawers sit beside the page (`docked`), so choosing something in one leaves it open.
const phone = matchMedia('(max-width: 760px), (pointer: coarse) and (max-height: 500px)'), touch = matchMedia('(pointer: coarse)');
const docked = matchMedia('(pointer: coarse) and (max-height: 500px) and (orientation: landscape)');
const away = () => { if (!docked.matches) drawer(null); };   // a drawer goes once something in it is chosen, unless it is beside the page
// A pinch on a picture or a video makes that larger or smaller, where the reader as a whole stays as it is: the
// picture is given a width, and its stage scrolls. The spot between the fingers stays under them. Pinched back to
// the size it had, it is as it was.
const pinch = { m: null, stage: null, d: 0, k: 1 };
const spread = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
// As it was before any pinch: fitted to the stage, or at its own size.
function unpinch(stage) {
  const m = stage.querySelector('img, video');
  stage.classList.remove('pinched');
  if (m) { m.style.width = m.style.height = ''; delete m.dataset.w; delete m.dataset.h; delete m.dataset.k; }
}
document.addEventListener('touchstart', (e) => {
  const stage = e.touches.length === 2 && e.target.closest?.('.stage'), m = stage && stage.querySelector('img, video');
  if (!m) { pinch.m = null; return; }
  // The size it has now is what the pinch multiplies: fitted, that is the stage; at full size, the picture's own.
  if (!m.dataset.w) { const r = m.getBoundingClientRect(); m.dataset.w = r.width; m.dataset.h = r.height; m.dataset.k = 1; }
  Object.assign(pinch, { m, stage, d: spread(e.touches), k: Number(m.dataset.k) });
}, { passive: true });
document.addEventListener('touchmove', (e) => {
  const { m, stage } = pinch;
  if (!m || e.touches.length !== 2) return;
  e.preventDefault();
  const k = Math.min(8, Math.max(1, pinch.k * spread(e.touches) / pinch.d));
  const x = (e.touches[0].clientX + e.touches[1].clientX) / 2, y = (e.touches[0].clientY + e.touches[1].clientY) / 2;
  const was = m.getBoundingClientRect(), fx = (x - was.left) / was.width, fy = (y - was.top) / was.height;
  if (k <= 1.02) { unpinch(stage); pinch.m = null; return; }
  stage.classList.add('pinched');
  m.dataset.k = k;
  m.style.width = Number(m.dataset.w) * k + 'px';
  m.style.height = Number(m.dataset.h) * k + 'px';
  const now = m.getBoundingClientRect();
  stage.scrollLeft += now.left + fx * now.width - x;
  stage.scrollTop += now.top + fy * now.height - y;
}, { passive: false });
document.addEventListener('touchend', (e) => { if (e.touches.length < 2) pinch.m = null; }, { passive: true });
// An iPhone or iPad says a pinch is starting: it is refused, so the whole reader is not zoomed by accident (see the style sheet, too).
for (const ev of ['gesturestart', 'gesturechange']) document.addEventListener(ev, (e) => e.preventDefault(), { passive: false });
// A press in the list takes the place of the tab being looked at. The + at the end of the tab bar opens the list to
// add to the tabs instead: while it is open that way (`adding`, said at its top), what is pressed opens in a tab of its own.
let adding = false;
function drawer(name) {
  if (seekOn() && name === 'side') { document.body.classList.toggle('m-add', adding); return openSeek(); }   // no list: the search (see applySeek)
  const side = name === 'side' && !document.body.classList.contains('m-side');
  if (!side) adding = false;
  document.body.classList.toggle('m-side', side);
  if (side) focusTree();   // the list opens short, at where you are (see focusTree)
  document.body.classList.toggle('m-right', name === 'right' && !document.body.classList.contains('m-right'));
  document.body.classList.toggle('m-add', adding);
  // The bar's buttons say which drawer is out: pressed again, it goes.
  $('mFiles').setAttribute('aria-pressed', document.body.classList.contains('m-side'));
  $('mNotes').setAttribute('aria-pressed', document.body.classList.contains('m-right'));
}
function addTab() { drawer(null); adding = true; drawer('side'); }
// The notes' handle, at the top of the sheet they are on a phone held upright (the style sheet shows it only there):
// pressed, the sheet goes to nearly the whole height or back to half; dragged down by more than a little, it goes.
const sheetGrip = el('button');
sheetGrip.id = 'sheetGrip';
sheetGrip.type = 'button';
sheetGrip.title = 'Press for more of the notes, or less; drag down to put them away';
sheetGrip.setAttribute('aria-label', sheetGrip.title);
$('right').prepend(sheetGrip);
{
  let from = null;
  sheetGrip.onpointerdown = (e) => { from = { y: e.clientY, moved: false }; sheetGrip.setPointerCapture(e.pointerId); };
  sheetGrip.onpointermove = (e) => { if (from && Math.abs(e.clientY - from.y) > 8) from.moved = true; };
  sheetGrip.onpointerup = (e) => {
    if (!from) return;
    const dy = e.clientY - from.y, moved = from.moved;
    from = null;
    if (dy > 70) { $('right').classList.remove('full'); drawer(null); }
    else if (dy < -40) $('right').classList.add('full');
    else if (!moved) $('right').classList.toggle('full');
  };
  sheetGrip.onpointercancel = () => { from = null; };
}
$('mFiles').onclick = () => drawer('side');
$('mNotes').onclick = () => drawer('right');
$('backdrop').onclick = () => drawer(null);
// On a phone each drawer can also be closed from inside it, at its top: the bar's buttons are not always in reach (a
// picture fills the screen; on its side, the phone keeps the drawer beside the page, with no shade to press).
// On a computer there are no drawers: the file list's × tucks the sidebar away, as the button beside it does, and the
// notes close from their own first line (notesX), so the × is on them even with a document over them in that column.
for (const [id, into, what] of [['sideClose', $('sideHead'), 'the file list'], ['rightClose', $('right'), 'the notes']]) {
  const b = el('button', 'ic dClose', '\u00d7');
  b.id = id;
  b.type = 'button';
  b.title = 'Close ' + what;
  b.setAttribute('aria-label', b.title);
  b.onclick = () => { if (phone.matches || id === 'rightClose') drawer(null); else { setSideOpen(false); save(); } };
  if (id === 'rightClose') into.prepend(b); else into.append(b);
}
const notesX = el('button', 'ic notesX', '\u00d7');
notesX.type = 'button';
notesX.title = 'Close the notes';
notesX.setAttribute('aria-label', notesX.title);
notesX.onclick = () => { setNotesOpen(false); save(); };
// And by a swipe: in from the left edge, the file list; in from the right edge, the notes; a drawer swiped back toward
// its edge goes. A swipe is a quick, mostly sideways move of 50px or more; nothing it starts on is held up by it.
{
  let swipe = null;
  document.addEventListener('touchstart', (e) => {
    swipe = null;
    if (!phone.matches || e.touches.length !== 1) return;
    const t = e.touches[0], b = document.body.classList;
    swipe = { x: t.clientX, y: t.clientY, at: Date.now(), edge: t.clientX < 24 ? 'left' : t.clientX > innerWidth - 24 ? 'right' : '',
      side: b.contains('m-side') && $('side').contains(e.target), right: b.contains('m-right') && $('right').contains(e.target) };
  }, { passive: true });
  document.addEventListener('touchend', (e) => {
    const s = swipe, t = e.changedTouches[0];
    swipe = null;
    if (!s || !t) return;
    const dx = t.clientX - s.x, dy = t.clientY - s.y, b = document.body.classList;
    if (Math.abs(dx) < 50 || Math.abs(dy) > Math.abs(dx) * 0.6 || Date.now() - s.at > 800) return;
    if ((s.side && dx < 0) || (s.right && dx > 0)) drawer(null);
    else if (s.edge === 'left' && dx > 0 && !b.contains('m-side')) drawer('side');
    else if (s.edge === 'right' && dx < 0 && !b.contains('m-right')) drawer('right');
  }, { passive: true });
}

// ---- working without the server ------------------------------------------------
// Documents you open are copied into this browser's own storage, so they still
// open when the server is out of reach. Notes and highlights made meanwhile, and
// files added from this device, wait in an outbox and are sent when it answers.
const net = { online: true, said: '' };
let roomSaid = '';   // why the last copy could not be kept, for want of room: see noteRefusal
let outbox = [], pendingFiles = [], kept = new Set(), flushing = false;
const keyOf = (path) => config.root + '|' + path;
const isPending = (path) => pendingFiles.some((f) => f.path === path);
// The file itself is on this device: a kept copy, or added here and waiting to be sent (both open without the server).
const onDevice = (path) => kept.has(path) || isPending(path);
const canKeep = (path) => !docOf(path)?.made;   // documents, and (one at a time, or by their own "keep all") music, pictures and video
function saveLocal() {
  store.set('notes:' + config.root, notes);
  store.set('outbox:' + config.root, outbox);
  store.set('pending:' + config.root, pendingFiles);
}

function setOnline(on) {
  if (net.online === on) return;
  net.online = on;
  net.lostAt = on ? 0 : Date.now();
  document.body.classList.toggle('offline', !on);
  renderNet();
  renderPlayers();
  if (on) cameBack();
}
// Back in reach: send what was waiting, then take the server's view of things.
async function cameBack() {
  await flush();
  if (!net.online) return;
  if (store.get('thumbsOffDue:' + config.root)) sendThumbsOff();   // thumbnails hidden or brought back while out of reach
  if (store.get('folderPicsDue:' + config.root)) sendFolderPicks();   // a folder's picture chosen while out of reach
  // Started without the server: now it can say which device this is.
  if (!session) { try { const r = await call('/api/session', { quiet: true }); if (r.status === 401) return askToPair(); if (r.ok) session = await r.json(); } catch { return; } }
  await loadDocs();
  await loadNotes();
}
// While out of reach, look for the server every few seconds.
const probe = () => call('/api/config', { cache: 'no-store', probe: true }).catch(() => {});
let probedAt = 0, misses = 0;
setInterval(() => {
  if (net.online) { misses = 0; return; }
  if (document.hidden) return;
  const gap = misses < 15 ? 4000 : misses < 30 ? 15000 : 60000;   // every 4 s for a minute, then 15 s, then once a minute
  if (Date.now() - probedAt < gap) return;
  probedAt = Date.now();
  misses++;
  probe();
}, 4000);
window.addEventListener('online', probe);
document.addEventListener('visibilitychange', () => { if (!document.hidden && !net.online) probe(); });
window.addEventListener('unhandledrejection', (e) => {
  e.preventDefault();
  if (!e.reason?.offline) return showProblem(e.reason);
  if (e.reason.method !== 'GET') { net.said = 'That change was not saved: the server is not reachable.'; renderNet(); setTimeout(() => { net.said = ''; renderNet(); }, 6000); }
});
window.addEventListener('error', (e) => { if (e.error) showProblem(e.error); });

// ---- when something goes wrong ---------------------------------------------------
// One place turns an error into a sentence a person can act on, with the
// technical part folded away underneath for whoever wants it.
function explain(err) {
  const s = err?.status, name = err?.name || '';
  if (s === 401) return 'This device is not paired with the server, so it was not allowed.';
  if (s === 403) return 'The server refused that request.';
  if (s === 404) return 'That is no longer on the server.';
  if (s === 413) return 'That is too large for the server to accept.';
  if (s === 507) return 'The server\'s storage is full.';
  if (s === 503) return 'The server is busy. Try again in a moment.';
  if (s >= 500) return 'The server ran into a problem of its own.';
  if (s) return 'The server did not accept that.';
  if (name === 'QuotaExceededError') return 'This browser has no room left for copies on this device.';
  if (name === 'SecurityError' || name === 'NotAllowedError') return 'The browser did not allow that.';
  if (name === 'OperationError' || name === 'DataError') return 'Something stored on this device could not be decrypted.';
  if (name === 'AbortError') return 'That was interrupted before it finished.';
  return 'Something went wrong inside the reader. What you were doing may not have been saved.';
}
// The message and the few lines of the stack that say where, without the address prefix.
function technical(err) {
  const head = `${err?.name || 'Error'}: ${err?.message || String(err)}`;
  const where = String(err?.stack || '').split('\n').filter((l) => /:\d+:\d+/.test(l)).slice(0, 4)
    .map((l) => l.trim().replace(location.origin, '').replace(/^at /, ''));
  return [head, ...where].join('\n');
}
function problemBox(err, title) {
  const box = el('div', 'problem');
  box.setAttribute('role', 'alert');
  const details = el('details');
  details.append(el('summary', '', 'technical details'), el('pre', '', technical(err)));
  box.append(el('b', '', title || 'A problem'), el('p', '', explain(err)), details);
  return box;
}
let lastProblem = '';
function showProblem(err) {
  if (!err || err.offline) return;
  const key = technical(err);
  const tray = $('problems');
  if (key === lastProblem && tray.childElementCount) return; // the same failure, repeating
  lastProblem = key;
  const box = problemBox(err), row = el('div', 'row');
  const ok = el('button', '', 'dismiss'), again = el('button', '', 'reload the reader');
  ok.onclick = () => box.remove();
  again.onclick = () => location.reload();
  row.append(ok, again);
  box.append(row);
  tray.prepend(box);
  while (tray.childElementCount > 3) tray.lastChild.remove();
}

// ---- the gate: a screen in front of the reader -------------------------------------
// Used for unlocking the copies on this device, for pairing, and for the
// panels that manage devices and the passphrase.
const gate = $('gate');
const gateOpen = () => !gate.hidden;
function showGate(title, build, canClose) {
  const card = el('div', 'card');
  card.append(el('h2', '', title));
  build(card);
  if (canClose) { const x = el('button', 'x', 'close'); x.onclick = closeGate; card.append(x); swipeDown(card, closeGate); card.classList.add('swipes'); }
  gate.replaceChildren(card);
  gate.hidden = false;
  card.querySelector('input, button')?.focus();
}
function closeGate() { gate.hidden = true; gate.replaceChildren(); }
// On a phone the dialogs, the box that adds by name and the bar of what is selected are sheets that rise from the foot
// of the screen, where a thumb is (12 November 2026; index.html, "sheets"). A sheet is swiped down to close it: the
// finger takes it along, and let go 80 px down or more it closes; less, and it goes back. Not from a box of text, nor
// while something inside it is scrolled down (the swipe scrolls that back first). `when`: whether it is a sheet now.
function swipeDown(box, close, when = () => phone.matches) {
  let y0 = null, dy = 0;
  box.addEventListener('touchstart', (e) => {
    y0 = null;
    if (!when() || e.touches.length !== 1 || e.target.closest('input, textarea, select')) return;
    for (let n = e.target; n && n.nodeType === 1; n = n.parentNode) { if (n.scrollTop > 0) return; if (n === box) break; }
    y0 = e.touches[0].clientY;
    dy = 0;
  }, { passive: true });
  box.addEventListener('touchmove', (e) => { if (y0 == null) return; dy = e.touches[0].clientY - y0; box.style.transform = dy > 0 ? `translateY(${dy}px)` : ''; }, { passive: true });
  const end = () => { if (y0 == null) return; y0 = null; box.style.transform = ''; if (dy > 80) close(); };
  box.addEventListener('touchend', end);
  box.addEventListener('touchcancel', end);
}
function field(label, type = 'text') {
  const wrap = el('label', '', label), box = el('input');
  box.type = type;
  box.autocomplete = type === 'password' ? 'current-password' : 'off';
  box.spellcheck = false;
  // A password on a page with no name beside it: a browser that keeps passwords takes the nearest box of text for
  // the name, which here is the find box, and fills that in (with whatever was last looked for) whenever the
  // password is asked for. So the password gets a name of its own to be kept under, out of sight.
  if (type === 'password') {
    const who = el('input');
    who.type = 'text'; who.name = 'username'; who.autocomplete = 'username'; who.value = 'hub';
    who.tabIndex = -1; who.readOnly = true; who.setAttribute('aria-hidden', 'true'); who.style.display = 'none';
    wrap.append(who);
  }
  wrap.append(box);
  return [wrap, box];
}
const onEnter = (box, fn) => box.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); fn(); } });

// The copies on this device are encrypted and the key is not in memory.
function askUnlock() {
  return new Promise((resolve) => showGate('Unlock this device\'s copies', (card) => {
    const [wrap, pass] = field('Passphrase', 'password'), msg = el('p', 'say'), go = el('button', 'main', 'Unlock');
    const tryIt = async () => {
      go.disabled = true;
      msg.textContent = 'Checking…';
      if (await local.unlock(pass.value)) { closeGate(); return resolve(); }
      go.disabled = false;
      msg.textContent = 'That passphrase does not open them.';
      pass.select();
    };
    go.onclick = tryIt;
    onEnter(pass, tryIt);
    const skip = el('button', 'link', 'Continue without them');
    skip.title = 'Read from the server only. Nothing private is stored on this device until you unlock.';
    skip.onclick = () => { closeGate(); resolve(); };
    const forgot = el('button', 'link', 'I forgot it: remove the copies from this device');
    forgot.onclick = async () => {
      if (forgot.dataset.sure !== '1') { forgot.dataset.sure = '1'; forgot.textContent = 'Really remove them? Changes not yet sent to the server will be lost. Press again to confirm.'; return; }
      await local.forget();
      location.reload();
    };
    card.append(el('p', '', 'Documents, notes and changes kept on this device are encrypted. Enter your passphrase to use them.'), wrap, go, msg, skip, forgot);
  }));
}

// Paired with another hub: this device now keeps a key to it, which anything that can read this browser's storage
// could take and use from anywhere that hub is reached. Protection encrypts it, with everything else kept here.
function keyKept() {
  showGate(`Paired with “${hub.name}”`, (card) => {
    const yes = el('button', 'main', 'Protect…'), no = el('button', 'link', 'Not now');
    card.append(el('p', '', `This device now keeps a key to “${hub.name}”. Like everything the reader keeps here, it is stored readable, so anything that can read this browser's storage could take it and use it wherever “${hub.name}” can be reached.`),
      el('p', 'sub', '“Protect…” encrypts it, and the copies and notes kept here, with a passphrase. It can be done later from the settings, under This device.'), yes, no);
    yes.onclick = () => askNewPassphrase(() => location.reload());
    no.onclick = () => location.reload();
  }, false);
}
// The server does not know this device. Ask for the code it is offering.
let pairing = false;
function askToPair() {
  if (pairing) return;
  pairing = true;
  events?.close();
  showGate('Pair this device', (card) => {
    const at = new URL(hub.url || location.href);
    const plain = at.protocol !== 'https:' && !/^(localhost|127\.|\[::1\])/.test(at.host);
    const [codeWrap, code] = field('Pairing code'), [nameWrap, name] = field('A name for this device'), msg = el('p', 'say'), go = el('button', 'main', 'Pair');
    code.autocapitalize = 'characters';
    code.placeholder = 'XXXX-XXXX';
    name.value = /iPhone/.test(navigator.userAgent) ? 'iPhone' : /iPad/.test(navigator.userAgent) ? 'iPad' : /Android/.test(navigator.userAgent) ? 'Android phone' : /Mac/.test(navigator.userAgent) ? 'Mac' : /Windows/.test(navigator.userAgent) ? 'Windows PC' : 'Computer';
    const tryIt = async () => {
      go.disabled = true;
      msg.textContent = '';
      try {
        const r = await fetch(hub.url + '/api/pair', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: code.value, name: name.value }) });
        if (r.ok) {
          // Another hub hands this device its token to keep; this hub's own page gets a cookie.
          if (hub.url) {
            store.set('hub:tokens', { ...(store.get('hub:tokens') || {}), [hub.url]: (await r.json()).token });
            await local.whenSaved();
            // That key is kept in this browser's storage, readable unless protection is on (review, 27): say so now.
            if (local.mode === 'plain' && local.canProtect) return keyKept();
          }
          return location.reload();
        }
        const why = (await r.json().catch(() => null))?.error || '';
        msg.textContent = r.status === 403 && /site/.test(why) ? `“${hub.name}” takes pairing only from a reader on the home network, and this one was loaded from ${location.host}. Open the reader from a hub at a .local name or a home address, or pair on “${hub.name}” itself.`
          : r.status === 403 && /other sites/.test(why) ? 'Too many wrong codes were tried for this one from other hubs. Make a new code on that hub, under “devices…”.'
          : r.status === 403 ? 'That code is wrong, already used, or older than ten minutes. Ask for a new one.' : 'The server did not accept that (' + r.status + ').';
      } catch { msg.textContent = hub.url ? `“${hub.name}” did not answer. It may be off, or this device may not trust its certificate yet (open ${hub.url}/trust on this device).` : 'The server is not reachable.'; }
      go.disabled = false;
    };
    go.onclick = tryIt;
    onEnter(code, tryIt);
    onEnter(name, tryIt);
    if (hub.url) card.append(el('p', '', `“${hub.name}” (${hub.url}) is another hub, and this device has not been introduced to it yet.`));
    card.append(
      el('p', '', 'This server only answers paired devices. A code to pair with is shown in the terminal where the hub was started, for 10 minutes, while no device is paired yet. Otherwise make one on a device that is paired already: Settings → devices…. A device stays paired as long as it opens the hub at the same address.'),
      codeWrap, nameWrap, go, msg);
    if (plain) card.append(el('p', 'say', 'This connection is not encrypted, so the code and everything after it could be read on the network.'));
    else if (at.protocol === 'https:') {
      const a = el('a', '', 'About this hub\'s certificate, and how to trust it on this device');
      a.href = hub.url + '/trust';
      a.target = '_blank';
      card.append(a);
    }
    if (hub.url) card.append(homeButton());
  });
}

const homeButton = () => { const b = el('button', 'link', 'Go back to this hub'); b.onclick = () => switchHub(''); return b; };
// The list of other hubs, from this hub; without it, the list seen last time.
async function loadHubs() {
  try {
    const r = await homeCall('/api/hubs', { quiet: true });
    if (!r.ok) return;
    hubs = await r.json();
    store.set('hub:list', hubs);
  } catch { return; }
  if (hub.url && !hubs.some((h) => h.url === hub.url)) return switchHub('');   // it was taken off the list
  renderHubs();
}
async function saveHubs(next) {
  const r = await homeCall('/api/hubs', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ hubs: next }) });
  if (!r.ok) throw new Error((await r.json().catch(() => null))?.error || 'This hub answered ' + r.status);
  hubs = await r.json();
  store.set('hub:list', hubs);
  // The page kept on this device allows connections to the hubs it was sent with: let it go, so the next load is the
  // page as the server sends it now, allowed to reach the new list (a kept page would be one load late, and the
  // pairing with a hub just added would be refused).
  if ('caches' in self) for (const k of await caches.keys().catch(() => [])) await (await caches.open(k)).delete('/').catch(() => {});
}
function renderHubs() {
  // In the sidebar: which hub to look at. Shown once there is more than one.
  const sel = $('hubSel');
  sel.replaceChildren(new Option('This hub', '', false, !hub.url), ...hubs.map((h) => new Option(h.name, h.url, false, h.url === hub.url)));
  sel.hidden = !hubs.length;
  sel.onchange = () => switchHub(sel.value);
  // In the settings: the list, with a way to add to it and take from it.
  const box = $('hubsBox'), link = (text, fn) => { const b = el('button', '', text); b.onclick = fn; return b; };
  const row = (h) => {
    const d = el('div', ''), on = h.url === hub.url;
    d.append(el('b', '', h.name + ' '), el('span', 'sub', h.url ? new URL(h.url).host + ' ' : ''));
    if (on) d.append(el('span', 'sub', '(viewing) ')); else d.append(link('view', () => switchHub(h.url)), ' ');
    if (h.url && !hubToken(h.url)) d.append(el('span', 'sub', 'not paired here yet '));
    if (h.url) d.append(link('remove', async () => {
      try { await saveHubs(hubs.filter((x) => x.url !== h.url)); } catch (e) { net.said = e.offline ? 'This hub is not reachable, and it keeps the list of hubs.' : e.message; return renderNet(); }
      const { [h.url]: gone, ...rest } = store.get('hub:tokens') || {};
      store.set('hub:tokens', rest);
      if (on) switchHub(''); else renderHubs();
    }));
    return d;
  };
  box.replaceChildren(row(HOME), ...hubs.map(row), link('add a hub…', addHub));
}
function addHub() {
  showGate('Add a hub', (card) => {
    const [nameWrap, name] = field('A name for it (for example: Desktop)'), [addrWrap, addr] = field('Its address'), say = el('p', 'say'), go = el('button', 'main', 'Add');
    addr.placeholder = 'https://other-machine.local:4321';
    addr.inputMode = 'url';
    addr.autocapitalize = 'off';
    const run = async () => {
      say.textContent = '';
      let url = addr.value.trim();
      if (url && !/^[a-z]+:\/\//i.test(url)) url = 'https://' + url;
      try { url = new URL(url).origin; } catch { url = ''; }
      if (!/^https?:\/\//.test(url)) { say.textContent = 'That does not look like an address.'; return; }
      if (url === location.origin) { say.textContent = 'That is this hub.'; return; }
      if (location.protocol === 'https:' && url.startsWith('http:')) { say.textContent = 'This page is encrypted, so it can only talk to hubs that are too (https://).'; return; }
      if (!name.value.trim()) { say.textContent = 'Give it a name.'; return; }
      go.disabled = true;
      try { await saveHubs([...hubs.filter((h) => h.url !== url), { name: name.value.trim(), url }]); }
      catch (e) { go.disabled = false; say.textContent = e.offline ? 'This hub is not reachable, and it keeps the list of hubs.' : e.message; return; }
      switchHub(url);   // a fresh load: the page is then allowed to talk to it, and it asks for its pairing code
    };
    go.onclick = run;
    onEnter(name, run);
    onEnter(addr, run);
    card.append(
      el('p', '', 'Another hub is a reader server on a different machine. Once it is added, this device can look at either one, and what you keep from each stays on this device side by side.'),
      nameWrap, addrWrap, go, say,
      el('p', 'sub', 'Next, that hub asks this device for a pairing code. Make one on that machine: open its reader, then settings, then “devices…”.'),
      el('p', 'sub', 'If its address starts with https, this device must trust its certificate first: open its address followed by /trust on this device.'));
  }, true);
}
// Everything kept on this device, from every hub and workspace, and the room it takes: by workspace, and in each by
// folder (or the largest first), with a way to remove any of it, a whole folder or one thing at a time. A copy removed
// here is only this device's: the file stays on the server, and can be kept again. A book is one thing, its pages and
// the pictures in it together. Files added here and not yet sent are not copies, and are not listed: removing one
// would lose it. Pressing a line opens it, here, or from its own hub. ("space on this device…" opens it largest first.)
const showSpace = () => showKept('size');
async function showKept(order = 'folder') {
  const items = new Map();   // root + '|' + book or path -> { id, root, url, from, here, label, unit, folder, keys, size, book }
  let measuring = true, total = 0, used = null, by = typeof order === 'string' ? order : 'folder', checking = false, checked = false;
  // What a removal leaves as it was: each folder or tag left open or closed by the user (`opened`), the order the lines had
  // once measured (`rank`: largest first then, not again after each removal, so nothing moves under the pointer), the
  // place scrolled to, and the keyboard's place (`after`: the next copy's remove button in that folder, else its line).
  // The folder last removed from is marked (`lately`), so it is easy to find again.
  const opened = new Map(), rank = new Map();
  let after = null, lately = '';
  const ranked = (keys) => { if (!measuring) for (const k of keys) if (!rank.has(k)) rank.set(k, rank.size); return (a, b) => (rank.get(a) ?? Infinity) - (rank.get(b) ?? Infinity); };
  // Each copy of this workspace's read back whole, a piece at a time (so a large one is never held whole): one the
  // browser cannot read is marked with its reason. Another workspace's are not opened from here, so not checked.
  const checkCopies = async () => {
    checking = true;
    redraw();
    for (const it of items.values()) {
      if (it.root !== config.root) continue;
      it.bad = '';
      for (const key of it.keys) { const why = await unreadable(key); if (why) { it.bad = why; break; } }
      // A file of links opens as its gallery, kept beside it (keepCards).
      if (!it.bad && !hub.url && docOf(it.unit)?.links && !(await cardsKept(it.unit))) it.bad = 'its gallery is not on this device, so it shows nothing without the hub';
      if (!it.bad && !hub.url && ownPolicy.get(it.unit)?.app && !(await pageKept(it.unit))) it.bad = 'what lets this page run is not on this device, so it shows nothing without the hub';
    }
    checking = false;
    checked = true;
    if (!gate.hidden && gate.querySelector('h2')?.textContent === 'On this device') redraw();
  };
  const size = (n) => (n < 1 << 20 ? Math.max(1, Math.round(n / 1024)) + ' KB' : mb(n));
  const twice = (b, ask, act) => { b.onclick = async (e) => {
    e.stopPropagation();
    e.preventDefault();
    if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = ask; b.classList.add('sure'); return; }
    b.disabled = true;
    // Where the keyboard goes once it is gone: the copy after it in its folder (or the one before), else the folder's line,
    // else (the folder gone) the next folder's. Largest first, the copies are in no folder: the one after it in the list.
    const det = b.closest('details.keptFolder'), box = det || b.closest('.card'), rows = box ? [...box.querySelectorAll(':scope > .dev')] : [];
    lately = det?.dataset.key || '';
    after = { key: lately, at: rows.indexOf(b.closest('.dev')), next: det?.nextElementSibling?.dataset?.key || '' };
    await act();
  }; };
  // As dropCopy does, for every key of what is removed at once; the lists are drawn again once.
  const drop = async (list) => {
    let mine = false;
    for (const it of list) {
      for (const key of it.keys) {
        if (it.root === config.root && pinned(key.slice(key.indexOf('|') + 1))) continue;   // the front page stays
        await idb.del('docs', key);
        if (it.root !== config.root) continue;
        mine = true;
        const path = key.slice(key.indexOf('|') + 1);
        kept.delete(path);
        if (docOf(path)?.links && !hub.url) await dropCards(path);
        if (isHtml(path) && !hub.url) await dropPage(path);
        if (blobUrls.has(path)) { URL.revokeObjectURL(blobUrls.get(path)); blobUrls.delete(path); }
      }
      items.delete(it.id);
      total -= it.size;
    }
    if (mine) { renderTree(); renderNet(); renderPlayers(); paintFolderKeeps(); }
    if (navigator.storage?.estimate) used = await navigator.storage.estimate().catch(() => used);
    redraw();
  };
  const go = (it) => {
    if (!it.here && it.url === hub.url) return null;   // another workspace of this hub: switched to in the workspace menu
    return () => {
      if (!it.here) return switchHub(it.url, it.unit);
      closeGate();
      if (it.book) { const pages = docs.filter((d) => inBook(it.book, d.path) && inView(d)); if (pages.length) openDoc(bookTarget({ book: it.book, pages })); }
      else openDoc(it.unit);
    };
  };
  const row = (it, showFolder) => {
    const r = el('div', 'dev space'), name = el('span', '', it.label), stays = it.here && pinned(it.unit), out = el('button', '', stays ? 'always here' : 'remove');
    name.title = it.unit;
    out.title = stays ? 'The front page always stays on this device, so the reader opens without the server. Press for the connection.' : 'Remove this copy from the device. It stays on the server.';
    if (stays) out.onclick = (e) => { e.stopPropagation(); e.preventDefault(); statusFlyout(out); };
    else twice(out, 'remove from device?', () => drop([it]));
    r.append(name, el('small', '', showFolder ? it.folder || 'at the top' : it.book ? 'book' : ''), el('small', 'size', measuring && !it.size ? '…' : size(it.size)), out);
    if (it.bad) { r.classList.add('bad'); r.insertBefore(el('small', 'say', 'cannot be read: ' + it.bad), out); }
    const open = go(it);
    if (open) { r.classList.add('go'); r.tabIndex = 0; r.setAttribute('role', 'button'); r.onclick = open; }
    return r;
  };
  const fill = (card) => {
    if (used) card.append(el('p', 'sub', `The reader uses about ${mb(used.usage)} of this device${used.quota ? ` (it may use up to ${mb(used.quota)})` : ''}: the copies below, and the reader itself.`));
    // Whether the browser has agreed to keep all this: otherwise it may clear it when the device runs short of room.
    if (durable === true) card.append(el('p', 'sub', 'The browser has agreed to keep these until you remove them.'));
    else if (navigator.storage?.persist) {
      const ask = el('button', 'link', 'ask it to keep them');
      ask.onclick = async () => { askedDurable = false; await askDurable(); redraw(); };
      const p = el('p', 'sub', 'The browser may clear these if the device runs short of room. ');
      p.append(ask);
      card.append(p);
    }
    if (!items.size && !measuring) { card.append(el('p', '', 'Nothing is kept on this device yet. Documents are kept as you open them; press ○ beside a file or a folder, or “keep all”, for the rest.')); return; }
    const head = el('p', '', measuring ? 'Measuring… ' : `Copies kept here: ${size(total)} in all. Removing one frees its room here; it stays on the server. `);
    for (const [k, text] of [['folder', 'by folder'], ['tag', 'by tag'], ['size', 'largest first']]) {
      const b = el('button', 'link', text);
      b.setAttribute('aria-pressed', by === k);
      b.onclick = () => { by = k; redraw(); };
      head.append(b, ' ');
    }
    // Whether each copy of this workspace's can be read back whole, now: what the browser says of one that cannot.
    const check = el('button', 'link', checking ? 'checking…' : checked ? 'check again' : 'check that each opens');
    check.title = 'Read every copy of this workspace back from this device, to find any the browser can no longer read';
    check.disabled = checking || measuring;
    check.onclick = () => checkCopies();
    head.append(check);
    card.append(head);
    if (checked && !checking) {
      const bad = [...items.values()].filter((it) => it.bad);
      const p = el('p', bad.length ? 'say' : 'sub', bad.length ? `${bad.length} cop${bad.length === 1 ? 'y' : 'ies'} here cannot be read back from this device (marked below). Remove ${bad.length === 1 ? 'it' : 'them'} and keep ${bad.length === 1 ? 'it' : 'them'} again with the server in reach. ` : 'Every copy of this workspace was read back whole.');
      if (bad.length) { const out = el('button', '', 'remove those'); twice(out, 'remove them from this device?', () => drop(bad)); p.append(out); }
      card.append(p);
    }
    const groups = new Map();
    for (const it of items.values()) { if (!groups.has(it.from)) groups.set(it.from, []); groups.get(it.from).push(it); }
    const sum = (list) => list.reduce((n, it) => n + it.size, 0);
    const fromSorted = [...groups].sort((x, y) => (y[1][0].here ? 1 : 0) - (x[1][0].here ? 1 : 0) || sum(y[1]) - sum(x[1])), fromOrder = ranked(fromSorted.map(([f]) => 'from|' + f));
    for (const [from, list] of fromSorted.sort((x, y) => fromOrder('from|' + x[0], 'from|' + y[0]))) {
      const h = el('h5', '', `${from} · ${size(sum(list))} `), all = el('button', 'link', 'remove all');
      all.title = 'Remove every copy kept from here. They stay on the server.';
      twice(all, 'remove all from this device?', () => drop(list));
      h.append(all);
      card.append(h);
      if (!list[0].here && list[0].url === hub.url) card.append(el('p', 'sub', 'Another workspace of this hub: switch to it in the workspace menu to open these.'));
      if (by === 'size') { for (const it of [...list].sort((x, y) => y.size - x.size)) card.append(row(it, true)); continue; }
      // By folder, or by tag: each a line that opens out, the largest first, with what it holds and the room it takes.
      // By tag, a copy is under each tag it carries (its own, its book's, its folders'), and under "No tag" if none; the
      // tags are this workspace's, so another's copies are by folder. Its removal removes every copy listed under it.
      const byTag = by === 'tag' && list[0].here, sets = new Map();
      const put = (k, it) => (sets.get(k) || sets.set(k, []).get(k)).push(it);
      for (const it of list) {
        if (!byTag) { put(it.folder, it); continue; }
        const tags = [...docTags(it.unit)];
        if (!tags.length) put('', it);
        for (const t of tags) put('#' + t, it);
      }
      const keyOf = (name) => `${from}|${byTag ? 'tag' : 'folder'}|${name}`;
      const setSorted = [...sets].sort((x, y) => (byTag ? (x[0] ? 0 : 1) - (y[0] ? 0 : 1) : 0) || sum(y[1]) - sum(x[1])), setOrder = ranked(setSorted.map(([n]) => keyOf(n)));
      for (const [name, inside] of setSorted.sort((x, y) => setOrder(keyOf(x[0]), keyOf(y[0])))) {
        const key = keyOf(name);
        const det = el('details', 'keptFolder' + (key === lately ? ' lately' : '')), s = el('summary'), out = el('button', '', byTag ? 'remove these' : 'remove folder');
        det.dataset.key = key;
        out.title = byTag ? 'Remove the copies of everything under this tag from the device. They stay on the server.' : 'Remove the copies of everything in this folder from the device. It stays on the server.';
        twice(out, 'remove all of it?', () => drop(inside));
        s.append(el('span', '', name || (byTag ? 'No tag' : 'At the top')), el('small', '', ` ${inside.length} · ${size(sum(inside))} `), out);
        det.append(s, ...inside.sort((x, y) => y.size - x.size).map((it) => row(it, byTag)));
        if (!opened.has(key)) opened.set(key, sets.size <= 3);   // as first drawn: fewer folders after a removal opens no others
        det.open = opened.get(key);
        det.ontoggle = () => opened.set(key, det.open);
        card.append(det);
      }
    }
  };
  const redraw = () => {
    const y = gate.hidden ? null : gate.scrollTop, there = after;
    after = null;
    showGate('On this device', fill, true);
    if (y == null) return;
    // showGate focuses its first button, scrolling to the top: back to where it was, and after a removal the keyboard too.
    if (there) {
      const find = (k) => (k ? [...gate.querySelectorAll('details.keptFolder')].find((d) => d.dataset.key === k) : null);
      const det = find(there.key), box = there.key ? det : gate.querySelector('.card'), rows = box ? [...box.querySelectorAll(':scope > .dev')] : [];
      const to = rows.length && there.at >= 0 ? rows[Math.min(there.at, rows.length - 1)].querySelector('button') : (det || find(there.next))?.querySelector('summary');
      to?.focus({ preventScroll: true });
    }
    gate.scrollTop = y;
  };
  redraw();
  if (navigator.storage?.estimate) used = await navigator.storage.estimate().catch(() => null);
  if (navigator.storage?.persisted && durable == null) durable = await navigator.storage.persisted().catch(() => null);
  for (const key of (await idb.keys('docs')) || []) {
    const bar = key.indexOf('|');
    if (bar < 0) continue;
    const root = key.slice(0, bar), path = key.slice(bar + 1), m = /^(https?:\/\/\S+) (.*)$/.exec(root);
    if (root === config.root && gateOf(path)) continue;   // in a locked folder: not named until it is opened
    const url = m ? m[1] : '', space = (m ? m[2] : root).split('/').filter(Boolean).pop() || '', here = root === config.root;
    const from = (url ? hubs.find((h) => h.url === url)?.name || new URL(url).host : 'This hub') + ' · ' + space + (here ? ' (viewing)' : '');
    // A book is one thing: its pages, and the pictures and styles kept for them, all under the book's own name.
    const book = isBookPage(path) ? bookOf(path) : null, unit = book || path, id = root + '|' + unit;
    if (!items.has(id)) {
      const parts = unit.split('/'), label = book ? (here && docs.find((d) => inBook(book, d.path) && d.bookTitle)?.bookTitle) || parts[parts.length - 1].replace(/\.epub$/i, '') : parts[parts.length - 1];
      items.set(id, { id, root, url, from, here, label, unit, book, folder: parts.slice(0, -1).join(' / '), keys: [], size: 0 });
    }
    items.get(id).keys.push(key);
  }
  redraw();   // named and grouped at once; the sizes follow
  for (const it of items.values()) for (const key of it.keys) { const n = (await idb.size('docs', key)) || 0; it.size += n; total += n; }
  measuring = false;
  if (!gate.hidden && gate.querySelector('h2')?.textContent === 'On this device') redraw();
}

// ---- privacy: connection, this device, copies kept here ----------------------------
let session = null;
// What is stored on this device (the page itself, the copies, the notes still
// to be sent) has no expiry of its own. A browser may still clear a site's
// storage when the device runs short of space, unless it has agreed to keep
// it; so, once there is something worth keeping, it is asked to.
let durable = null;   // true, false, or null while unknown or when the browser cannot say
let askedDurable = false;
async function askDurable() {
  if (askedDurable || !navigator.storage?.persist) return;
  askedDurable = true;
  try { durable = (await navigator.storage.persisted()) || (await navigator.storage.persist()); } catch { return; }
  renderPrivacy();
}
const mb = (n) => (n >= 1 << 30 ? (n / (1 << 30)).toFixed(2) + ' GB' : (n === 0 ? 0 : Math.max(1, Math.round(n / (1 << 20)))) + ' MB');
let storage = null, storageAt = 0, storageFor = '', storagePending = false, storageDirty = false, storageTimer = 0;
const storageIdentity = () => hub.url + '\n' + config.workspace;
function invalidateStorage() {
  storageDirty = true;
  clearTimeout(storageTimer);
  storageTimer = setTimeout(() => {
    if (!document.hidden && !$('settings')?.hidden) { storageAt = 0; renderPrivacy(); }
  }, 300); // one refresh after a burst of writes, no periodic polling
}
function renderPrivacy() {
  const box = $('privacy');
  if (!box) return;
  const identity = storageIdentity();
  if (storageFor !== identity) { storageFor = identity; storage = null; storageAt = 0; storageDirty = true; }
  const line = (label, text, cls) => { const d = el('div', cls || ''); d.append(el('b', '', label + ' '), text); return d; };
  const link = (text, fn, title) => { const b = el('button', '', text); b.onclick = fn; if (title) b.title = title; return b; };
  const rows = [];
  // How the page reached the server.
  const at = new URL(hub.url || location.href), here = /^(localhost|127\.|\[::1\])/.test(at.host);
  if (hub.url) rows.push(line('Viewing', `${hub.name} (${at.host})`));
  if (at.protocol === 'https:') {
    const d = line('Connection', 'encrypted (HTTPS) ');
    d.append(link('certificate…', () => window.open(hub.url + '/trust', '_blank', 'noopener'), 'How to make a device trust this hub'));
    rows.push(d);
  } else if (here) rows.push(line('Connection', 'this computer only'));
  else rows.push(line('Connection', 'not encrypted: others on this network can read it', 'say'));
  // Who the server takes this device for.
  if (session) {
    const d = line('Device', session.device.name + ' ');
    d.append(link('devices…', showDevices, 'See, add and remove paired devices'));
    rows.push(d);
  }
  if (canServe()) {
    const d = line('Folders', 'of this computer, shown where they are ');
    d.append(link('folders on this computer…', showServed, 'Show a folder of this computer in the workspace without copying it in'));
    rows.push(d);
  }
  // What is stored here, and whether it is readable.
  const copies = line('Copies here', local.mode === 'plain' ? 'not encrypted ' : local.mode === 'open' ? 'encrypted, unlocked ' : 'encrypted, locked ');
  if (local.mode === 'plain' && local.canProtect) copies.append(link('protect…', () => askNewPassphrase(), 'Encrypt what is kept on this device with a passphrase'));
  else if (local.mode === 'plain') copies.title = 'Encrypting them needs an HTTPS connection.';
  else if (local.mode === 'open') copies.append(link('lock', () => local.lock()), ' ', link('turn off', turnOffProtection));
  else copies.append(link('unlock', () => location.reload()));
  rows.push(copies);
  // Whether the browser has agreed to keep what is stored here until it is removed by hand.
  if (durable != null) {
    const d = line('Kept here', durable ? 'until you remove it' : 'for now: the browser may clear it if the device runs short of space', durable ? '' : 'sub');
    if (!durable) d.title = 'Browsers keep an installed app\'s storage (Add to Home Screen, or Install) and that of sites you use often. Nothing here expires by itself.';
    rows.push(d);
  }
  if (storage) rows.push(line('Server storage', mb(storage.used) + ' used' + (storage.quota ? ' of ' + mb(storage.quota) : '') + (storage.free != null ? ', ' + mb(storage.free) + ' free on its disk' : '')));
  box.replaceChildren(...rows);
  // Read on first use, opening settings, or after a storage-change event.
  if (session && net.online && !storagePending && storageAt === 0) {
    storageAt = Date.now();
    storagePending = true;
    storageDirty = false;
    call('/api/storage', { quiet: true }).then((r) => (r.ok ? r.json() : null)).then((s) => {
      if (s && identity === storageIdentity()) { storage = s; renderPrivacy(); }
    }).catch(() => { storageAt = 0; }).finally(() => {
      storagePending = false;
      if (storageDirty) invalidateStorage();
    });
  }
}
function showDevices() {
  showGate('Paired devices', async (card) => {
    const list = el('div'), codeBox = el('p', 'code');
    card.append(el('p', '', 'Only these devices are answered by the server. Removing one locks it out at once.'), list);
    const draw = async () => {
      const devices = await api('/api/devices');
      list.replaceChildren();
      if (!devices.length) list.append(el('p', 'sub', 'None yet. This computer is trusted because the server runs on it.'));
      for (const d of devices) {
        const row = el('div', 'dev'), rm = el('button', '', d.current ? 'unpair this device' : 'remove');
        row.append(el('span', '', d.name + (d.current ? ' (this one)' : '')), el('small', '', 'last seen ' + d.seen), rm);
        rm.onclick = async () => {
          if (rm.dataset.sure !== '1') { rm.dataset.sure = '1'; rm.textContent = 'really?'; return; }
          await api('/api/devices/' + d.id, 'DELETE');
          if (d.current) location.reload(); else draw();
        };
        list.append(row);
      }
    };
    const add = el('button', 'main', 'Add a device');
    add.onclick = async () => {
      const c = await api('/api/pair/code', 'POST');
      codeBox.textContent = c.code;
      codeBox.after(el('p', 'sub', `Open this hub on the other device and type this code. It works once, for ${c.minutes} minutes.`));
      add.disabled = true;
    };
    card.append(add, codeBox);
    await draw();
  }, true);
}
// ---- folders of this computer, served where they are ---------------------------------------------------------
// On the hub's own computer a folder can be shown in the workspace without being copied in: the server links to it
// where it is and reads it from there (see API.md, "Folders served where they are"), so it takes no room in the hub,
// and what changes in it on this computer shows at once. It is read-only through the hub: nothing is uploaded into it,
// updated, given a front page or removed. A browser never says where a folder chosen in it is on the disk, so the path
// is typed. Only this computer's own page may do this (the session says `here`); every device sees such a folder as
// any other, with its own notes and highlights, but without "update…" or "remove folder…".
const canServe = () => !!session?.here && !hub.url;
// The served folder a path is in (its name at the top of the workspace), or null.
const servedFolder = (path) => (config.served || []).find((n) => path === n || path.startsWith(n + '/')) || null;
function showServed() {
  showGate('Folders on this computer', async (card) => {
    const list = el('div'), say = el('p', 'say');
    const [pw, pathBox] = field('Folder on this computer: its path (~ is your own folder)'), [nw, nameBox] = field('Its name in the workspace (if not its own)');
    pathBox.placeholder = '~/Music';
    const go = el('button', 'main', 'Show it where it is');
    card.append(el('p', '', 'A folder here is shown in the workspace without being copied into it: the hub reads it where it is, so it takes no room on the hub, and what changes in it on this computer shows at once. Nothing is added to it, changed or removed through the hub, from any device.'),
      list, pw, nw, go, say);
    const draw = async () => {
      const r = await api('/api/served');
      const tilde = (p) => (r.home && (p === r.home || p.startsWith(r.home + '/')) ? '~' + p.slice(r.home.length) : p);
      list.replaceChildren();
      if (!r.folders.length) list.append(el('p', 'sub', 'None yet.'));
      for (const f of r.folders) {
        const row = el('div', 'dev'), stop = el('button', '', 'stop showing');
        stop.title = 'Take it out of the workspace. The folder itself stays as it is, and the notes on what is in it are kept.';
        row.append(el('span', '', f.name), el('small', '', tilde(f.path) + (f.found ? '' : ' · not found: moved, or its disk is not connected')), stop);
        stop.onclick = async () => {
          if (stop.dataset.sure !== '1') { stop.dataset.sure = '1'; stop.textContent = 'really?'; return; }
          try { await api('/api/served?name=' + encodeURIComponent(f.name), 'DELETE'); } catch (e) { say.textContent = e.offline ? 'The server is not reachable.' : e.message; return; }
          await afterServed();
          draw();
        };
        list.append(row);
      }
    };
    const run = async () => {
      if (!pathBox.value.trim()) return pathBox.focus();
      go.disabled = true;
      say.textContent = '';
      try {
        const name = nameBox.value.trim();
        await api('/api/served', 'POST', { path: pathBox.value.trim(), ...(name ? { name } : {}) });
        pathBox.value = nameBox.value = '';
        await afterServed();
        await draw();
      } catch (e) { say.textContent = e.offline ? 'The server is not reachable.' : e.message.charAt(0).toUpperCase() + e.message.slice(1) + '.'; }
      go.disabled = false;
    };
    go.onclick = run;
    onEnter(pathBox, run);
    onEnter(nameBox, run);
    try { await draw(); }
    catch (e) { go.disabled = true; list.replaceChildren(el('p', 'say', e.status === 404 ? `The server that is running is older than this page: ${startAgain}.` : e.offline ? 'The server is not reachable.' : e.message)); }
  }, true);
}
async function afterServed() { await loadConfig(); await loadDocs(); }
function askNewPassphrase(then) {
  showGate('Protect the copies on this device', (card) => {
    const [w1, p1] = field('Passphrase', 'password'), [w2, p2] = field('The same again', 'password'), msg = el('p', 'say'), go = el('button', 'main', 'Encrypt');
    p1.autocomplete = p2.autocomplete = 'new-password';
    const tryIt = async () => {
      if (p1.value.length < 8) return (msg.textContent = 'Use at least 8 characters. A few unrelated words work well.');
      if (p1.value !== p2.value) return (msg.textContent = 'The two do not match.');
      go.disabled = true;
      msg.textContent = 'Encrypting what is stored…';
      await local.protect(p1.value);
      closeGate();
      renderPrivacy();
      then?.();
    };
    go.onclick = tryIt;
    onEnter(p2, tryIt);
    card.append(
      el('p', '', 'Documents, notes and waiting changes kept in this browser will be encrypted. You will be asked for the passphrase each time the reader is opened, and it locks itself after ten minutes in the background.'),
      el('p', '', 'The passphrase is never sent anywhere and cannot be recovered. If you forget it, the copies on this device are removed and fetched again from the server; only changes not yet sent would be lost.'),
      w1, w2, go, msg);
  }, true);
}
async function turnOffProtection() {
  showGate('Turn protection off?', (card) => {
    const go = el('button', 'main', 'Store them unencrypted');
    go.onclick = async () => { go.disabled = true; await local.unprotect(); closeGate(); renderPrivacy(); };
    card.append(el('p', '', 'The copies on this device will be stored readable again, as they were before.'), go);
  }, true);
}
// Left in the background for ten minutes, the reader locks itself.
let hiddenAt = 0;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { hiddenAt = Date.now(); return; }
  const long = hiddenAt && Date.now() - hiddenAt > 10 * 60 * 1000 && player.paused && (!bg || bg.el.paused);
  if (local.mode === 'open' && long) local.lock();
  else if (long && unlocked.size) { unlocked.clear(); locksChanged(); }   // locked folders close again too
});

// What is only partly on this device: a book with some of its pages kept, or a folder with some of its own
// documents, its music, or its pictures and videos kept, and the rest on the server only. The three kinds are
// counted apart in a folder, so a document read in a folder of videos does not make the videos "partly kept".
// Nothing is written down for this: it is counted from what is kept, so a "keep all" that was cut short (the
// server gone, the reader closed, no room) shows here as far as it got, and is carried on from there.
function partlyKept() {
  const units = new Map();
  for (const d of docs) {
    if (d.gallery || d.front || isPending(d.path) || !canKeep(d.path) || gateOf(d.path)) continue;
    const at = d.path.search(/\.epub\//i), book = at >= 0 ? d.path.slice(0, at + 5) : '';
    const kind = book ? 'book' : isAudio(d.path) ? 'music' : isImage(d.path) || isVideo(d.path) ? 'pictures and videos' : 'documents';
    const where = book || folderOf(d.path);
    if (!where) continue;   // a file at the top is by itself: on this device or not
    const key = where + '|' + kind, u = units.get(key) || units.set(key, { key, where, kind, items: [], missing: [] }).get(key);
    u.items.push(d);
    if (!kept.has(d.path)) u.missing.push(d);
  }
  return [...units.values()].filter((u) => u.missing.length && u.missing.length < u.items.length);
}
let partlyOpen = false;   // the list under "partly on this device", open or not: the box is redrawn often
// One line over the note box that always says, in the same words, whether everything is saved: on the server; waiting
// on this device to be sent (and since when the server has been out of reach); being sent; or refused.
// Whether every note and highlight has reached the server: in the settings, on the connection's line ("saved", "3 to
// send", "2 not saved"), not over the note box, which is for writing. What needs doing about it (a change refused or
// not saved) also shows in the line over the file list. Held here: renderNet empties the box it is in, and puts it back.
const savedEl = $('saved');
function paintSaved() {
  const s = savedEl;
  const waiting = outbox.length, since = net.lostAt ? new Date(net.lostAt).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) : '';
  s.textContent = refused.length ? `${refused.length} not saved` : flushing && waiting && net.online ? 'saving…' : waiting ? `${waiting} to send` : net.online ? 'saved' : 'all sent';
  if (!net.online) s.textContent += ' · offline' + (since ? ' since ' + since : '');
  s.className = refused.length ? 'say' : waiting || !net.online ? 'wait' : '';
  s.title = refused.length ? 'The server refused some changes: they are listed below'
    : waiting ? `${waiting} change${waiting > 1 ? 's are' : ' is'} kept on this device and will be sent when the server answers`
    : net.online ? 'Every note and highlight is saved on the server' : 'Nothing is waiting: every change was sent before the server went out of reach';
}
function renderNet() {
  paintSaved();
  // The phone's top bar says it in words too, for a screen reader and on pointing at it: a colour alone says nothing to some.
  const dot = document.querySelector('#mobileBar .dot');
  if (dot) { dot.setAttribute('role', 'img'); dot.title = net.online ? 'Connected to the server' : 'Not connected: working from this device'; dot.setAttribute('aria-label', dot.title); }
  const box = $('net');
  if (!box) return;
  box.textContent = '';
  box.append(el('span', 'dot'), el('b', '', net.online ? 'Connected to the server' : 'Server not reachable'), savedEl);
  if (!net.online) box.append(el('div', 'sub', 'Working from the copies on this device. New notes and files are held here and sent when it is back.'));
  if (outbox.length) box.append(el('div', 'sub', `${outbox.length} change${outbox.length > 1 ? 's' : ''} waiting to be sent`));
  if (stuck) box.append(el('div', 'say', stuck));
  if (refused.length) {
    const list = el('div', 'say', `${refused.length} change${refused.length > 1 ? 's were' : ' was'} refused by the server and not saved: ` + refused.map((x) => `${x.what} (${x.why})`).join('; ') + '. ');
    const ok = el('button', '', 'dismiss');
    ok.onclick = () => { refused = []; store.set('refused:' + config.root, refused); renderNet(); };
    list.append(ok);
    box.append(list);
  }
  // Copies on this device, counted and kept separately: documents (text and
  // HTML pages) are small; music can be large, so it is never fetched along with them.
  const keepable = docs.filter((d) => canKeep(d.path) && !isPending(d.path));
  const keepLine = (label, items) => {
    if (!items.length) return;
    const missing = items.filter((d) => !kept.has(d.path)), units = asItems(items);   // a book counts once, and is here when all of it is
    const line = el('div', 'sub', `${units.filter(hereOf).length} of ${units.length} ${label} copied to this device `);
    if (keeping?.label === label) line.append(`(copying ${keeping.done} of ${keeping.total}…)`);
    else if (net.online && missing.length && !keeping) {
      const all = el('button', '', 'keep all ' + label);
      all.onclick = () => keepAll(label, missing);
      line.append(all);
    }
    box.append(line);
  };
  keepLine('documents', keepable.filter((d) => !isMedia(d.path)));
  keepLine('music files', keepable.filter((d) => isAudio(d.path)));
  keepLine('pictures and videos', keepable.filter((d) => isImage(d.path) || isVideo(d.path)));
  // What is partly here, each with how far it has got; with the server in reach, one press fetches the rest of all of them.
  const partly = partlyKept(), ALL = 'what is partly here';
  if (partly.length || keeping?.label === ALL) {
    const det = el('details', 'partly'), sum = el('summary', 'sub', `${partly.length} book${partly.length === 1 ? ' or folder' : 's and folders'} only partly on this device `);
    det.open = partlyOpen;
    det.addEventListener('toggle', () => { partlyOpen = det.open; });
    const finish = (label, text, missing, title) => {
      if (keeping?.label === label) return el('span', '', `(copying ${keeping.done} of ${keeping.total}…)`);
      if (!net.online || keeping) return '';
      const b = el('button', '', text);
      b.title = title;
      b.onclick = (e) => { e.preventDefault(); keepAll(label, missing); };
      return b;
    };
    const rest = partly.flatMap((u) => u.missing);
    sum.append(finish(ALL, 'finish them all', rest, `Copy the ${rest.length} file${rest.length === 1 ? '' : 's'} still missing from them to this device`));
    det.append(sum);
    for (const u of partly) {
      const name = givenName(u.where).replace(/\.epub$/i, ''), row = el('div', 'sub');
      // A book is said by how much of it is here: what it is kept as (cover, contents, chapters, index) is not a count a reader has.
      const part = el('span', '', u.kind === 'book' ? `${name}: ${Math.max(1, Math.round(100 * (u.items.length - u.missing.length) / u.items.length))}% of the book ` : `${name}: ${u.items.length - u.missing.length} of ${u.items.length} ${u.kind} `);
      part.title = u.where;
      row.append(part, finish(u.key, 'finish', u.missing, `Copy the other ${u.missing.length} to this device`));
      det.append(row);
    }
    if (!net.online && partly.length) det.append(el('div', 'sub', 'The rest can be fetched when the server is in reach.'));
    box.append(det);
  }
  paintKeepBtns();
  // Show everything, or only what is on this device (what opens without the server).
  const only = el('button', '', view.onlyKept ? 'show everything' : 'show only what is on this device');
  only.title = view.onlyKept ? 'The lists are showing only what is kept on this device' : 'Narrow the file list, the playlist and the front-page lists to what is kept on this device';
  only.onclick = () => setOnlyKept(!view.onlyKept);
  box.append(el('div', 'sub', '').appendChild(only).parentNode);
  // The uploads under their kinds, shown or hidden (see uploadsShown); and the uploads in no collection filed by kind in one press.
  const ups = el('button', '', uploadsShown() ? 'hide the uploads' : 'show the uploads'), left = unfiled().folders.length;
  ups.title = uploadsShown() ? 'Take the uploads under their kinds out of the file list and the library: the collections, the tags and the inbox remain, with Unfiled for what is in no collection' : 'List the uploads under their kinds again, below the collections';
  ups.onclick = () => setUploadsShown(!uploadsShown());
  const row = el('div', 'sub', '');
  row.append(ups);
  if (left) { const file = el('button', '', `file the ${left} unfiled upload${left === 1 ? '' : 's'} by kind…`); file.title = 'One collection per kind, each upload put in the one of its kind; undone in one press'; file.onclick = fileByKind; row.append(' ', file); }
  box.append(row);
  const everything = el('button', '', 'everything on this device…');
  everything.title = 'What is kept here from every hub and workspace, by folder: open it, or remove it to free the room (it stays on the server)';
  everything.onclick = showKept;
  const space = el('button', '', 'space on this device…');
  space.title = 'How much each kept copy takes on this device, and remove copies to free the space (they stay on the server)';
  space.onclick = showSpace;
  const asideB = el('button', '', `put away…${(state.aside || []).length ? ` (${state.aside.length})` : ''}`);
  asideB.title = 'What was put away on this device: out of the lists for a while, still on the hub. Bring it back, or remove its copies too';
  asideB.onclick = showAside;
  const removed = el('button', '', 'removed folders…');
  removed.title = 'Folders removed from this workspace in the last seven days: put one back, or let it go for good';
  removed.onclick = showRemoved;
  box.append(el('div', 'sub', '● on this device   ○ server only   ↑ waiting to be sent'), everything, ' ', space, ' ', asideB, ' ', removed);
  if (net.said) box.append(el('div', 'say', net.said));
  if (roomSaid) {
    const full = el('div', 'say', roomSaid + ' '), ok = el('button', '', 'dismiss'), see = el('button', '', 'on this device…');
    ok.onclick = () => { roomSaid = ''; renderNet(); };
    see.onclick = () => showSpace();
    full.append(see, ' ', ok);
    box.append(full);
  }
  if (local.full) box.append(el('div', 'say', 'This browser\'s storage for the reader is full. Notes waiting to be sent, and the layout, may not survive closing it: connect to the server so they can be sent, or remove some kept copies.'));
  else if (local.unsaved) box.append(el('div', 'say', `Something the reader keeps on this device could not be saved, though not for want of room: ${local.unsaved.message || explain(local.unsaved)}${local.unsaved.name ? ' (' + local.unsaved.name + ')' : ''}. Notes waiting to be sent may not survive closing it: connect to the server so they can be sent.`));
  // With the settings folded away, anything that needs attention still shows, in one line. Being out of reach of the
  // server is not among them: the reader is used without it as much as with it, and a line saying so hung over the
  // page (with search to get around) in the way. The dot in the top bar says it (yellow), and the settings say more.
  const brief = (roomSaid ? 'No room left on this device for copies' : '') || net.said || stuck || (refused.length ? `${refused.length} change${refused.length > 1 ? 's' : ''} refused by the server` : '') || (local.full ? 'Storage on this device is full' : local.unsaved ? 'Something could not be saved on this device' : '');
  $('netBrief').hidden = !brief;
  $('netBrief').textContent = brief;
  $('seekGear')?.classList.toggle('attn', !!brief);   // with search to get around: a dot on its gear (see applySeek)
  if ($('seekGear')) $('seekGear').title = 'Settings: text, connection, this device, hubs' + (brief ? ' (' + brief + ')' : '');
  if (!$('settings').hidden) renderPrivacy();   // in the settings: drawn when they are opened (setSettingsOpen), not at each change while shut
}

// The text of a document: one added here and not yet sent, else from the
// server (keeping a copy), else the copy on this device. null if none.
async function docText(path) {
  if (isPending(path)) { const f = await idb.get('files', keyOf(path)); return f ? f.blob.text() : null; }
  // Known to be out of reach: the copy here is shown at once, without waiting on the server.
  const copy = kept.has(path) ? await idb.get('docs', keyOf(path)) : null;
  if (!net.online && copy?.text != null) return copy.text;
  try {
    // With a copy to fall back on, the server gets a shorter time to answer.
    const r = await call('/api/doc?path=' + encodeURIComponent(path), copy ? { wait: 2500 } : {});
    if (!r.ok) return '# Not found\n\nThis file is no longer in the folder.\n';
    const text = await r.text();
    if (keepsItself(path)) rememberDoc(path, text);
    return text;
  } catch {
    return copy ? copy.text : null;
  }
}
// Opening a document does not copy it to this device: that is asked for, with its keep mark. Two things are still
// written here when read from the server: a copy that is already kept (so it is the latest), and a front page (the
// way around the reader when the server is out of reach).
const keepsItself = (path) => kept.has(path) || isFront(path);
async function rememberDoc(path, text) {
  const had = kept.has(path);
  if (!(await idb.put('docs', { key: keyOf(path), root: config.root, path, text, ts: Date.now() }))) { if (!had) noteRefusal(idb.refused, path); return; }   // refused: it is simply not marked as kept
  if (!had && !(await idb.readable('docs', keyOf(path), { length: text.length }))) { await idb.del('docs', keyOf(path)); return; }
  kept.add(path);
  keepParts(path, text);   // its pictures and styles, behind it
  askDurable();
  if (!had) { renderTree(); renderNet(); }
}
// While a copy is being made, a thin bar under the item's line or card says how much of it has arrived (a book:
// how many of its pages). `getting`: path, or a book's, -> the share that is here, 0 to 1.
const getting = new Map();
function paintGot(key) {
  const at = CSS.escape(key), share = getting.get(key);
  for (const n of document.querySelectorAll(`.file[data-path="${at}"], .file[data-book="${at}"], .thumb[data-path="${at}"], .item[data-path="${at}"], #tree summary[data-folder="${at}"], [data-keepfolder="${at}"]`)) {
    n.classList.toggle('getting', share != null);
    if (share != null) n.style.setProperty('--got', Math.round(share * 100) + '%'); else n.style.removeProperty('--got');
  }
}
function setGot(key, share) {
  if (share == null) getting.delete(key);
  else { const was = getting.get(key); share = Math.min(1, share); if (was != null && share < 1 && share - was < 0.02) return; getting.set(key, share); }
  paintGot(key);
}
// What the server sent, read a piece at a time so the bar can move. Without a length to measure against, read whole.
async function bodyOf(r, path, binary) {
  const total = Number(r.headers.get('Content-Length')) || 0;
  if (!r.body || !total) return binary ? r.blob() : r.text();
  const parts = [], reader = r.body.getReader();
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    setGot(path, (got += value.length) / total);
  }
  // The connection closed before the whole file came (the phone slept, the server stopped): what came is not the file.
  if (got !== total && !r.headers.get('Content-Encoding')) throw Object.assign(new Error(`only ${got} of ${total} bytes arrived`), { name: 'AbortError', short: true });
  const blob = new Blob(parts, { type: r.headers.get('Content-Type') || '' });
  return binary ? blob : blob.text();
}
// Keep a copy of a file on this device. It counts as kept (its mark filled, "on this device") only once it has been
// read back from this device's storage whole, and, for a PDF, once what draws it is kept as well: so nothing is said to
// be here that will not open with the server off. The answer: true when kept; 'room' when the browser has no room left
// for it (nothing more is worth trying until room is made); false for any other failure (said in the settings).
async function keepCopy(path, quiet) {
  let stored = false;
  setGot(path, 0.03);   // a sliver at once: it has been asked for
  const name = path.split('/').pop(), key = keyOf(path);
  try {
    // A document comes as the server reads it out (/api/doc); a page, a file of links (JSON, a list of addresses: no
    // document to the server) and anything played or shown as it is, as the file itself.
    const r = await call(isHtml(path) || isBinary(path) || docOf(path)?.links ? rawUrl(path) : '/api/doc?path=' + encodeURIComponent(path));
    if (!r.ok) throw Object.assign(new Error('the server answered ' + r.status), { status: r.status });
    // Larger than the room the browser says is left: not fetched at all, rather than refused once it has all come.
    const length = Number(r.headers.get('Content-Length')) || 0, room = await roomLeft();
    if (length && room != null && length > room) { r.body?.cancel().catch(() => {}); throw new DOMException(`${length} bytes, with ${Math.max(0, room)} left`, 'QuotaExceededError'); }
    const body = isBinary(path) ? { blob: await bodyOf(r, path, true) } : { text: await bodyOf(r, path, false) };
    if (!(await idb.put('docs', { key, root: config.root, path, ...body, ts: Date.now() }))) throw idb.refused || new DOMException('The copy was not stored.', 'UnknownError');
    if (!(await idb.readable('docs', key, body.blob ? { size: body.blob.size } : { length: body.text.length }))) { await idb.del('docs', key); throw new DOMException('The copy could not be read back from this device.', 'NotReadableError'); }
    if (isPdf(path)) {
      const viewer = await keepViewer();
      if (viewer !== true) { await idb.del('docs', key); throw viewer; }
    }
    if (isHtml(path) && !hub.url && notePolicy(path, r.headers.get('Content-Security-Policy'))) {   // a page that runs: the server's answer too, with its policy
      const page = await keepPage(path);
      if (page !== true) { await idb.del('docs', key); throw page; }
    }
    if (docOf(path)?.links && !hub.url) {   // a file of links: its gallery too (another hub's is drawn by that hub, from its own address)
      const gallery = await keepCards(path);
      if (gallery !== true) { await idb.del('docs', key); throw gallery; }
    }
    kept.add(path);
    // A track's album picture comes with it (artOf: the folder's cover or the picture beside it), so that its thumbnail
    // and the player's artwork are there with the server off. Kept as any file is; the track is kept whether or not it is.
    if (isAudio(path)) { const art = artOf(folderOf(path)); if (art && !kept.has(art) && !gateOf(art)) keepCopy(art, true); }
    askDurable();
    stored = true;
    if (roomSaid) { roomSaid = ''; renderNet(); }   // room was found after all
    await keepParts(path, body.text);
  } catch (e) {
    if (!e?.offline) stored = noteRefusal(e, path) ? 'room' : false;
  }
  setGot(path, null);
  if (!quiet) { renderTree(); renderNet(); renderPlayers(); }
  return stored;
}
// How many bytes the browser says the reader may still store here, or null when it does not say. Approximate: a
// browser rounds, and pads what it reports of other sites' use. Only used to stop before fetching what will not fit.
async function roomLeft() {
  try { const e = await navigator.storage?.estimate?.(); return e?.quota ? e.quota - (e.usage || 0) : null; } catch { return null; }
}
// Why a copy was not kept, said where it stays seen. For want of room: a lasting line (in the settings and the line
// over the file list, until a copy is kept again or it is dismissed) with what the browser reports it uses and allows,
// and whether it has agreed to keep the copies; true is returned so a "keep all" stops. Anything else: the line for
// a few seconds, with the browser's reason. (`roomSaid` is declared with `net`.)
function noteRefusal(err, path) {
  const name = (path || '').split('/').pop(), why = err?.name || '';
  const full = why === 'QuotaExceededError' || /quota|no space|disk.*full|storage.*full/i.test(err?.message || '');
  if (full) {
    roomSaid = `This browser has no room left to keep “${name}” on this device.`;
    renderNet();
    navigator.storage?.estimate?.().then((e) => {
      if (!roomSaid || !e?.quota) return;
      roomSaid += ` It reports ${mb(e.usage || 0)} used of the ${mb(e.quota)} it allows the reader here.`;
      if (durable !== true) roomSaid += ' It has not agreed to keep the copies, so it may also clear them.';
      roomSaid += ' Remove copies under “On this device”, or free room on the device, then keep it again.';
      renderNet();
    }, () => {});
    return true;
  }
  if (err?.status) net.said = `“${name}” was not kept on this device: ${explain(err)}`;
  else if (err?.short) net.said = `“${name}” was not kept on this device: the connection closed before all of it came (${err.message}). Keep it again.`;
  else net.said = `“${name}” was not kept on this device: ${err?.message || explain(err)}${why ? ' (' + why + ')' : ''}.`;
  setTimeout(() => { net.said = ''; renderNet(); }, 12000);
  return false;
}
// The service worker's store did not take a file: it does not say why (sw.js hands the file over all the same). It is
// said to be for want of room only when the browser reports little left (under 1% of what it allows, or 5 MB);
// otherwise as a failure of its own, so a phone with room to spare is never told it is full.
async function notKept(what) {
  let e = null;
  try { e = await navigator.storage?.estimate?.(); } catch {}
  const quota = e?.quota || 0, room = quota ? quota - (e.usage || 0) : null;
  if (room != null && room < Math.max(5 << 20, quota / 100)) return new DOMException(what, 'QuotaExceededError');
  return new DOMException(what + (room != null ? `, though the browser reports ${mb(room)} free for the reader: keep it again` : ': keep it again'), 'UnknownError');
}
// What draws a PDF (PDF.js and the document engine, as the engine's manifest lists its files, all but its OCR), kept by
// the service worker so that a PDF kept here opens with the server off. The service worker keeps each of these the
// first time it is fetched; they are fetched here, through it, when a PDF is kept, so it no longer depends on a PDF
// having been opened once with the server in reach. True once every one is in its store (sw.js's CACHE); otherwise the
// error that says why. Asked once per start; asked again if it failed.
const SHELL_CACHE = 'hub-shell-v1';   // sw.js's CACHE
let viewerKept = null;
const keepViewer = () => (viewerKept ||= (async () => {
  // No service worker here (a page not served over HTTPS, or a browser that will not have one): the reader itself does
  // not open without the server, whatever is kept, so a PDF is kept as anything else is.
  const reg = await navigator.serviceWorker?.getRegistration?.().catch(() => null);
  if (!reg || !('caches' in self)) return true;
  if (!navigator.serviceWorker.controller) {
    // Just installed, the worker may not yet have this page: a moment, then it does (sw.js claims open pages).
    await Promise.race([new Promise((ok) => navigator.serviceWorker.addEventListener('controllerchange', ok, { once: true })), new Promise((ok) => setTimeout(ok, 3000))]);
    if (!navigator.serviceWorker.controller) return new DOMException('the reader is not installed on this device yet: reload it once with the server in reach, then keep this PDF again', 'InvalidStateError');
  }
  // From the hub this page came from (its own origin, the worker's), whichever hub is viewed.
  const get = async (p) => { try { return await fetch(p, { signal: AbortSignal.timeout(60000) }); } catch { throw unreachable({}); } };
  const m = await (await get('/vendor/marginalia/manifest.json')).json();
  const ocr = new Set(m.ocr || []);
  const paths = ['/vendor/pdf.mjs', '/vendor/pdf.worker.mjs', ...(m.files || []).filter((f) => !ocr.has(f) && !/\.d\.ts$/.test(f)).map((f) => MG + f)];
  const cache = await caches.open(SHELL_CACHE);
  for (const p of paths) {
    if (await cache.match(p)) continue;
    const r = await get(p);
    if (!r.ok) return Object.assign(new Error(`what draws a PDF could not be had from the server (${p}: ${r.status})`), { status: r.status });
    await r.arrayBuffer();
    // The worker keeps a file before handing it over, and hands it over all the same when the browser refuses to keep it.
    if (!(await cache.match(p))) return await notKept(`what draws a PDF could not be kept on this device (${p})`);
  }
  return true;
})().then((ok) => { if (ok !== true) viewerKept = null; return ok; }, (e) => { viewerKept = null; return e; }));
// ---- what a page needs beside itself ----
// A page of a book, or an HTML page, is its text and the stylesheets and pictures it names; a markdown document is
// its text and its pictures. Keeping the page keeps those too (a book's are files inside the book, which the list
// of files does not name), each under its own path like any kept file, and the copy is shown with them (pageFromCopy).
// Fonts are left out: the reader's content policy takes a font from the server only.
const relOnly = (src) => !!src && !/^([a-z][a-z0-9+.-]*:|\/|#)/i.test(src);   // a path beside the page: no site, no "/", not a place in the page itself
const isCss = (path) => /\.css$/i.test(path);
const cssUrls = (css) => [...css.matchAll(/url\(\s*(['"]?)([^'")]+)\1\s*\)/g)].map((m) => m[2]);
// A page's text as a document that loads nothing. A book's page is XHTML: read as that, then moved into an HTML
// document, so it is written out as HTML (a frame given text takes it for HTML, where <title/> would swallow the page).
function parsePage(path, text) {
  if (/\.xhtml$/i.test(path) || /^\s*<\?xml/.test(text)) {
    const x = new DOMParser().parseFromString(text, 'application/xhtml+xml');
    if (!x.querySelector('parsererror') && x.documentElement.localName === 'html') {
      const h = document.implementation.createHTMLDocument('');
      h.replaceChild(h.importNode(x.documentElement, true), h.documentElement);
      return h;
    }
  }
  return new DOMParser().parseFromString(text, 'text/html');
}
const hrefOf = (m) => ['src', 'href', 'xlink:href'].find((a) => m.hasAttribute(a));   // where a picture names its file (an <image> in a drawing: href)
function partsOf(path, text) {
  const out = new Set();
  const add = (src) => { if (relOnly(src)) { try { out.add(resolve(path, src)); } catch { /* not a path */ } } };
  if (isHtml(path)) {
    const d = parsePage(path, text);
    for (const l of d.querySelectorAll('link[href]')) if (/stylesheet/i.test(l.getAttribute('rel') || '')) add(l.getAttribute('href'));
    for (const m of d.querySelectorAll('img[src], image')) add(m.getAttribute(hrefOf(m) || 'src'));
  } else if (/\.md$/i.test(path)) {
    for (const m of text.matchAll(/!\[[^\]]*\]\(\s*<?([^)\s>]+)/g)) add(m[1]);
    for (const m of text.matchAll(/<img\b[^>]*?\bsrc\s*=\s*["']([^"']+)/gi)) add(m[1]);
  }
  return [...out].filter((p) => isImage(p) || isCss(p));
}
const partsBusy = new Set();
async function keepParts(path, text) {
  if (!net.online || text == null || !(isHtml(path) || /\.md$/i.test(path))) return;
  const one = async (p) => {
    if (kept.has(p) || partsBusy.has(p)) return;
    partsBusy.add(p);
    try {
      const r = await call(rawUrl(p), { quiet: true });
      if (!r.ok) return;
      const body = isCss(p) ? { text: await r.text() } : { blob: await r.blob() };
      if (!(await idb.put('docs', { key: keyOf(p), root: config.root, path: p, ...body, ts: Date.now() }))) return;
      if (!(await idb.readable('docs', keyOf(p), body.blob ? { size: body.blob.size } : { length: body.text.length }))) { await idb.del('docs', keyOf(p)); return; }
      kept.add(p);
      // a stylesheet's own pictures
      if (isCss(p)) for (const u of cssUrls(body.text)) { if (!relOnly(u)) continue; const q = resolve(p, u); if (isImage(q)) await one(q); }
    } catch { /* out of reach, or not a path: the page is kept without it */ } finally { partsBusy.delete(p); }
  };
  for (const p of partsOf(path, text)) await one(p);
}
// The address of a kept file's copy, for a page shown from its own: '' if this device has none.
async function keptUrl(path) {
  if (!onDevice(path)) return '';
  const u = await mediaSrc(path);
  return u.startsWith('blob:') ? u : '';
}
// A kept page as text for a frame, with what it names put in from this device: each stylesheet written into the
// page, each picture pointed at its copy, and each link given its whole address (text in a frame has no address
// of its own for "../ch2.xhtml" to be counted from).
async function pageFromCopy(path, text) {
  const d = parsePage(path, text);
  for (const l of [...d.querySelectorAll('link[href]')]) {
    const href = l.getAttribute('href');
    if (!/stylesheet/i.test(l.getAttribute('rel') || '') || !relOnly(href)) continue;
    const p = resolve(path, href), copy = kept.has(p) ? await idb.get('docs', keyOf(p)) : null;
    if (copy?.text == null) { l.remove(); continue; }
    let css = copy.text;
    for (const u of new Set(cssUrls(css))) { const src = relOnly(u) ? await keptUrl(resolve(p, u)) : ''; if (src) css = css.split(u).join(src); }
    const style = d.createElement('style');
    style.textContent = css;
    l.replaceWith(style);
  }
  for (const m of d.querySelectorAll('img[src], image')) {
    const at = hrefOf(m), src = at && m.getAttribute(at);
    if (!relOnly(src)) continue;
    const u = await keptUrl(resolve(path, src));
    if (u) m.setAttribute(at, u);
  }
  for (const a of d.querySelectorAll('a[href]')) {
    const h = a.getAttribute('href');
    if (relOnly(h)) a.setAttribute('href', rawUrl(resolve(path, h)) + (h.includes('#') ? '#' + h.split('#').slice(1).join('#') : ''));
  }
  return '<!doctype html>' + d.documentElement.outerHTML;
}
// Pages kept before their pictures and styles were: those are fetched once, quietly, the next time the server is in reach.
async function catchUpParts() {
  if (!net.online || store.get('parts:' + config.root)) return;
  for (const d of docs) {
    if (!net.online) return;
    if (!kept.has(d.path) || !(isHtml(d.path) || /\.md$/i.test(d.path))) continue;
    await keepParts(d.path, (await idb.get('docs', keyOf(d.path)))?.text);
  }
  store.set('parts:' + config.root, 1);
}
// "keep all": one after another, saying how far it has got.
let keeping = null;   // { label, done, total } while it runs
async function keepAll(label, items, key) {   // `key`: the book these are the pages of, for the bar on its line
  if (keeping) return;
  keeping = { label, done: 0, total: items.length };
  renderNet();
  paintFolderKeeps();
  if (key) setGot(key, 0.03);
  for (const d of items) {
    if (!net.online) break;
    const got = await keepCopy(d.path, true);
    if (got === 'room') break;   // no room: the rest would fail the same way
    if (got) keeping.done++; else keeping.failed = (keeping.failed || 0) + 1;
    if (key) setGot(key, keeping.done / keeping.total);
    if (keeping.done % 5 === 0) { renderNet(); paintFolderKeeps(); }   // the count moves in fives; the box is not rebuilt for every file
  }
  if (keeping.failed) { net.said = `${keeping.failed} of ${keeping.total} could not be kept on this device; the rest are here.` + (net.said ? ' The last: ' + net.said : ''); setTimeout(() => { net.said = ''; renderNet(); }, 12000); }
  keeping = null;
  if (key) setGot(key, null);
  renderTree();
  renderNet();
  renderPlayers();
  paintFolderKeeps();
}
// What in a folder ('': the whole workspace) can be kept on this device: every file in it, however far down (a book's
// pages among them), but what the reader makes itself, what is waiting to be sent, a file of saved links, and what is
// in a locked folder.
const keepableIn = (folder) => docs.filter((d) => (!folder || d.path.startsWith(folder + '/')) && !d.gallery && !d.front && canKeep(d.path) && !isPending(d.path) && !gateOf(d.path));
// How much of it is here, and what it is, in words.
function folderHere(folder) {
  const items = keepableIn(folder), missing = items.filter((d) => !kept.has(d.path));
  const songs = items.filter((d) => isAudio(d.path)).length, shots = items.filter((d) => isImage(d.path) || isVideo(d.path)).length;
  const texts = asItems(items).length - asItems(items.filter((d) => isMedia(d.path))).length;   // a book counts once
  const what = [texts && `${texts} document${texts === 1 ? '' : 's'}`, songs && `${songs} sound file${songs === 1 ? '' : 's'}`, shots && `${shots} picture${shots === 1 ? '' : 's'} and videos`].filter(Boolean).join(', ');
  return { items, missing, here: items.length - missing.length, all: items.length > 0 && !missing.length, what, busy: keeping?.label === keepLabel(folder) };
}
const keepLabel = (folder) => folder || 'everything in this workspace';
// Keep what is missing of a folder, one file after another (the bar under its line and its page's says how far it has
// got); or remove the copies of all of it (the files stay on the server). Every keep mark and line on the page follows.
async function keepFolder(folder) {
  const { missing } = folderHere(folder);
  if (missing.length) { const was = keeping; await keepAll(keepLabel(folder), missing, folder || undefined); if (was) return; }
  paintFolderKeeps();
}
async function dropFolder(folder) {
  for (const d of keepableIn(folder)) await dropCopy(d.path);
  for (const p of [...kept]) if (!folder || p.startsWith(folder + '/')) await dropCopy(p);   // with the pages go the pictures and styles kept for them
  renderTree();
  renderNet();
  paintFolderKeeps();
}
// The same for a tag: every file it stands for (what was put under it, folders, books and collections followed, and the
// files tagged so in themselves: expandTarget), as a folder's are counted (keepableIn). Kept the same way, one file after
// another, each counted only once read back from this device (keepCopy); the bar says how far it has got.
function tagHere(tag) {
  const paths = new Set(expandTarget('#' + tag));
  const items = docs.filter((d) => paths.has(d.path) && !d.gallery && !d.front && canKeep(d.path) && !isPending(d.path) && !gateOf(d.path));
  const missing = items.filter((d) => !kept.has(d.path));
  return { items, missing, here: items.length - missing.length, all: items.length > 0 && !missing.length, busy: keeping?.label === '#' + tag };
}
async function keepTag(tag) {
  const { missing } = tagHere(tag);
  if (missing.length) await keepAll('#' + tag, missing);
  renderTree();
}
async function dropTag(tag) {
  const items = tagHere(tag).items, books = new Set(items.map((d) => d.path.slice(0, d.path.search(/\.epub\//i) + 6)).filter((b) => b.length > 6));
  for (const d of items) if (kept.has(d.path)) await dropCopy(d.path);
  for (const p of [...kept]) if ([...books].some((b) => p.startsWith(b))) await dropCopy(p);   // a book's pictures and styles go with its pages
  renderTree();
  renderNet();
  paintFolderKeeps();
}
// What the keep line of a tag offers, as a folder's does: [label, what it does, (asks again first)], or null.
function tagKeepAct(tag) {
  const h = tagHere(tag);
  if (!h.items.length || h.busy) return null;
  if (h.all) return ['Remove the copies from this device', () => dropTag(tag), true];
  if (!net.online || keeping) return null;
  return [h.here ? `Keep the rest on this device (${h.missing.length})` : `Keep all of it on this device (${h.items.length})`, () => keepTag(tag)];
}
// Removing copies takes a second press, a few seconds at most after the first: `ask` says what the first one says.
function secondPress(b, ask, act) {
  if (!b.classList.contains('ask')) {
    const was = b.innerHTML, title = b.title;
    b.classList.add('ask');
    b.textContent = ask;
    b.title = 'Press again to remove the copies from this device';
    setTimeout(() => { if (b.classList.contains('ask')) { b.classList.remove('ask'); b.innerHTML = was; b.title = title; } }, 3000);
    return;
  }
  b.classList.remove('ask');
  b.disabled = true;
  act();
}
// The keep mark on a folder's line in the list: ○ nothing in it is on this device, ◐ some of it, ● all of it.
function folderKeep(sum, folder) {
  const h = folderHere(folder);
  if (!h.items.length) return;
  const st = el('button', 'st' + (h.all ? ' kept' : h.here ? ' part' : ''), h.all ? '\u25cf' : h.here ? '\u25d0' : '\u25cb');
  st.title = h.busy ? `Copying ${keeping.done} of ${keeping.total} to this device\u2026`
    : h.all ? `All of it is on this device (${h.what}), so it opens without the server. Press twice to remove the copies.`
    : (h.here ? `${h.here} of the ${h.items.length} files in it are on this device. ` : `On the server only: ${h.what}. `) + (net.online ? 'Press to keep all of it on this device.' : 'The server is out of reach.');
  st.setAttribute('aria-label', st.title);
  st.disabled = !h.all && (!net.online || !!keeping);
  st.onclick = (e) => {
    e.preventDefault();   // a press on the mark is not a press on the folder's line: it neither opens out nor opens
    e.stopPropagation();
    if (!h.all) keepFolder(folder); else secondPress(st, 'remove?', () => dropFolder(folder));
  };
  sum.insertBefore(st, sum.querySelector('button'));   // the first of the buttons that sit at the line's right end: the mark is the last of them, as on a file's line
  if (getting.has(folder)) paintGot(folder);
}
// The same on a folder's page (its front page, the page made for it, its gallery or music page), and for the whole
// workspace on its front page: a line under the title, with the button to keep the rest, or to remove the copies.
function addKeepTop(article, folder) {
  const h1 = article.querySelector('h1');
  if (!h1 || !keepableIn(folder).length) return;
  const box = el('div', 'keepTop');
  box.dataset.keepfolder = folder;
  paintKeepTop(box);
  (article.querySelector('.lockTop') || h1).after(box);
}
function paintKeepTop(box) {
  const folder = box.dataset.keepfolder, h = folderHere(folder);
  if (!h.items.length) { box.replaceChildren(); return; }
  const b = el('button');
  const says = h.busy ? `Copying to this device: ${keeping.done} of ${keeping.total}\u2026`
    : h.all ? `\u25cf All of ${folder ? 'it' : 'this workspace'} is on this device: ${h.what}.`
    : h.here ? `\u25d0 ${h.here} of the ${h.items.length} files in ${folder ? 'it' : 'this workspace'} are on this device.`
    : `\u25cb On the server only: ${h.what}.`;
  b.textContent = h.all ? 'remove the copies' : h.here ? 'keep the rest' : 'keep all of it on this device';
  b.title = h.all ? 'Remove the copies from this device (the files stay on the server)' : 'Copy everything in it to this device, to open without the server';
  b.disabled = h.busy || (!h.all && (!net.online || !!keeping));
  b.onclick = () => { if (!h.all) keepFolder(folder); else secondPress(b, 'press again to remove', () => dropFolder(folder)); };
  // The workspace's own front page (the library) stays on this device: its line has no "remove the copies" (copies are
  // removed one by one, by folder, or under "everything on this device…" in the settings), and ends in the connection's
  // mark instead, which opens the flyout (pinned, below).
  if (!folder) { box.replaceChildren(el('span', '', says + ' '), ...(h.all ? [] : [b]), pinBtn(config.front, true)); box.classList.toggle('kept', h.all); return; }
  box.replaceChildren(el('span', '', says + ' '), b);
  box.classList.toggle('kept', h.all);
  if (getting.has(folder)) paintGot(folder);
}
// On a folder's card (on a front page, among the folders in it): the keep button, at its top left.
function cardKeep(folder) {
  const b = el('button', 'ic keepB keepF');
  b.dataset.keepfolder = folder;
  paintCardKeep(b);
  b.onclick = (e) => {
    e.stopPropagation();
    if (b.dataset.all !== '1') keepFolder(folder); else secondPress(b, '\u00d7', () => dropFolder(folder));
  };
  return b;
}
function paintCardKeep(b) {
  const h = folderHere(b.dataset.keepfolder);
  b.dataset.all = h.all ? '1' : '';
  setIcon(b, h.all ? 'kept' : 'keep', h.busy ? 'Copying to this device\u2026' : h.all ? `On this device (${h.what}). Press twice to remove the copies.` : h.here ? `${h.here} of the ${h.items.length} files in it are on this device. Press to keep the rest.` : `Keep all of it on this device: ${h.what}`);
  b.classList.toggle('kept', h.all);
  b.classList.toggle('part', !h.all && h.here > 0);
  b.disabled = h.busy || (!h.all && (!net.online || !!keeping));
}
const paintFolderKeeps = () => {
  for (const box of document.querySelectorAll('.keepTop[data-keepfolder]')) paintKeepTop(box);
  for (const b of document.querySelectorAll('.keepF[data-keepfolder]')) paintCardKeep(b);
};
// What to give an element as the address of a file in the workspace. On this
// hub that is its address on the server. From another hub the browser cannot
// be given an address (it would not send this device's token), so the file
// is fetched here, whole, and handed over as a blob.
const remoteBlobs = new Map();
async function srcOf(path) {
  if (!hub.url) return rawUrl(path);
  if (!remoteBlobs.has(path)) {
    try { const r = await call(rawUrl(path)); if (!r.ok) return ''; remoteBlobs.set(path, URL.createObjectURL(await r.blob())); }
    catch { return ''; }
  }
  return remoteBlobs.get(path);
}
// Why a record of the kept copies cannot be read back whole, in the browser's words; '' when it can. Read in pieces of
// 4 MB, so a large file is never held whole for this.
async function unreadable(key) {
  let rec;
  try { rec = await idb.get('docs', key); } catch (e) { return `${e?.name || 'Error'}: ${e?.message || e}`; }
  if (!rec) return 'it is not in this browser\'s storage any more';
  if (!rec.blob) return typeof rec.text === 'string' ? '' : 'its record is empty';
  try { for (let at = 0; at < rec.blob.size; at += 4 << 20) await rec.blob.slice(at, at + (4 << 20)).arrayBuffer(); return ''; }
  catch (e) { return `${e?.name || 'Error'}: ${e?.message || e}`; }
}
// A kept file, to be shown or played. On WebKit (Safari, and every browser on an iPhone) the file is read into memory
// and handed over as a Blob of its own, not as the one IndexedDB gives back: WebKit's Blobs from IndexedDB are backed
// by its files on disk, and an address made for one (URL.createObjectURL), or one saved again, may fail to load
// ("WebKitBlobResource error 1"; WebKit bugs 235687 and 292142) while reading its bytes works. Null when there is no
// copy, or it cannot be read (then said, with the browser's reason, on the line over the file list).
const WEBKIT = /AppleWebKit/.test(navigator.userAgent) && !/Chrome|Chromium|Edg|Firefox/.test(navigator.userAgent);
// A file added on this device and not yet sent is read the same way, from where it waits (the "files" store).
async function keptBlob(path) {
  let copy;
  try { copy = await idb.get(isPending(path) ? 'files' : 'docs', keyOf(path)); } catch (e) { return copyUnread(path, e); }
  if (!copy?.blob) return null;
  if (!WEBKIT) return copy.blob;
  try { return new Blob([await copy.blob.arrayBuffer()], { type: copy.blob.type }); } catch (e) { return copyUnread(path, e); }
}
function copyUnread(path, e) {
  if (isPending(path)) net.said = `“${path.split('/').pop()}”, added on this device and not yet sent, cannot be read from this device's storage (${e?.name || 'Error'}: ${e?.message || e}). Discard it (its ↑ mark) and add it again.`;
  else net.said = `The copy of “${path.split('/').pop()}” on this device cannot be read (${e?.name || 'Error'}: ${e?.message || e}). Remove it under “On this device”, and keep it again with the server in reach.`;
  renderNet();
  setTimeout(() => { net.said = ''; renderNet(); }, 20000);
  return null;
}
// Where a picture or video is read from: the copy on this device if there is one, else the server.
const blobUrls = new Map();
async function mediaSrc(path) {
  if (!onDevice(path)) return srcOf(path);
  if (!blobUrls.has(path)) {
    const blob = await keptBlob(path);
    if (!blob) return srcOf(path);
    blobUrls.set(path, URL.createObjectURL(blob));
  }
  return blobUrls.get(path);
}
// The keep button on a picture or video: in the viewer's bar and on a gallery tile.
function paintKeepBtn(b) {
  const here = kept.has(b.dataset.keep);
  setIcon(b, here ? 'kept' : 'keep', here ? 'On this device. Press to remove the copy.' : 'Keep a copy on this device, to open without the server');
  b.classList.toggle('kept', here);
  b.disabled = !here && !net.online;
}
const paintKeepBtns = () => document.querySelectorAll('button[data-keep]').forEach(paintKeepBtn);
function keepBtn(path) {
  if (pinned(path)) return pinBtn(path);
  const b = el('button', 'ic keepB');
  b.dataset.keep = path;
  paintKeepBtn(b);
  b.onclick = (e) => { e.stopPropagation(); b.disabled = true; if (kept.has(path)) dropCopy(path); else keepCopy(path); };
  return b;
}
// ---- the front page stays on this device (12 November 2026) ----------------------------------------------------------
// The workspace's own front page (config.front: what the title in the header opens, and what the reader opens on) is
// the way around the reader with the server out of reach, so its copy is not one to remove. It is kept whenever the
// server is in reach and this device has none (pinFront, after each list of documents), dropCopy and the list of
// copies leave it be, and where its keep mark was (its tab, its line in the list, the ⋯ menu, the line under the
// library's title) a mark says it stays here, and pressed opens a small flyout of the connection (statusFlyout): this
// device's network, the server, and when the server last answered (sawServer). REVIEW.md 121.
const pinned = (path) => !!path && path === config.front && !!docOf(path) && canKeep(path) && !isPending(path) && !gateOf(path);
let pinning = false;
async function pinFront() {
  const p = config.front;
  if (!net.online || pinning || !pinned(p)) return;
  pinning = true;
  try {
    if (!kept.has(p)) await keepCopy(p);   // read back before it counts as kept; a refusal is said as any other (noteRefusal)
    else { const rec = await idb.get('docs', keyOf(p)).catch(() => null); if (rec?.text != null) await keepParts(p, rec.text); }   // its pictures and styles, any missing
  } finally { pinning = false; }
}
// When the server last answered this device (for the hub being looked at), kept on the device so it outlives a reload.
// Written at most every half minute: every request goes through call().
function seenAll() { return (net.seen ??= store.get('hub:seen') || {}); }
const lastSeen = () => seenAll()[hub.url || ''] || 0;
function sawServer() {
  const now = Date.now(), at = hub.url || '';
  seenAll()[at] = now;
  if (now - (net.seenWrote?.[at] || 0) > 30000) { (net.seenWrote ??= {})[at] = now; store.set('hub:seen', net.seen); }
}
const pointRect = (p) => ({ left: p?.x ?? 8, right: p?.x ?? 8, top: p?.y ?? 8, bottom: p?.y ?? 8 });
// The mark in place of a keep button. `wide`: with words, for the line under the library's title.
function pinBtn(path, wide = false) {
  const b = el('button', wide ? 'pinB' : 'ic keepB kept pinB');
  b.type = 'button';
  if (wide) { b.append(el('span', 'dot'), el('span', 'pinT', 'always here')); b.title = 'The front page always stays on this device. Press for the connection.'; b.setAttribute('aria-label', b.title); }
  else setIcon(b, 'kept', 'Always on this device, so the reader opens without the server. Press for the connection.');
  b.setAttribute('aria-haspopup', 'dialog');
  b.onclick = (e) => { e.stopPropagation(); e.preventDefault(); statusFlyout(b); };
  return b;
}
function pinMark() {
  const st = el('button', 'st kept pin', '●');
  st.type = 'button';
  st.title = 'Always on this device, so the reader opens without the server. Press for the connection.';
  st.setAttribute('aria-label', st.title);
  st.setAttribute('aria-haspopup', 'dialog');
  st.onclick = (e) => { e.stopPropagation(); e.preventDefault(); statusFlyout(st); };
  return st;
}
// How long ago, in words, with the time itself.
function agoSaid(t) {
  if (!t) return 'never, on this device';
  const s = Math.round((Date.now() - t) / 1000), when = new Date(t), today = when.toDateString() === new Date().toDateString();
  const at = when.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) + (today ? '' : ', ' + when.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' }));
  const ago = s < 45 ? 'just now' : s < 90 ? 'a minute ago' : s < 3600 ? `${Math.round(s / 60)} minutes ago` : s < 5400 ? 'an hour ago' : s < 86400 ? `${Math.round(s / 3600)} hours ago` : s < 172800 ? 'yesterday' : `${Math.round(s / 86400)} days ago`;
  return `${ago} (${at})`;
}
// The flyout: under (or, with no room, over) what was pressed, inside the screen. One at a time; a press elsewhere,
// Escape or the × closes it. It asks the server once as it opens (`probe`, as the look for it while out of reach does),
// so what it says is now, and reads the front page's copy back from this device before saying it is there.
const statusEl = el('div', 'statusFly');
statusEl.id = 'statusFly';
statusEl.hidden = true;
statusEl.setAttribute('role', 'dialog');
statusEl.setAttribute('aria-label', 'Connection');
document.body.append(statusEl);
let statusFrom = null, statusAsk = 0;
function closeStatus() { if (statusEl.hidden) return; statusEl.hidden = true; statusEl.replaceChildren(); const f = statusFrom; statusFrom = null; if (f?.isConnected) f.focus({ preventScroll: true }); }
document.addEventListener('pointerdown', (e) => { if (!statusEl.hidden && !statusEl.contains(e.target) && e.target !== statusFrom && !statusFrom?.contains(e.target)) closeStatus(); }, true);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !statusEl.hidden) { e.preventDefault(); closeStatus(); } });
addEventListener('resize', () => closeStatus());
async function statusFlyout(from) {
  if (!statusEl.hidden && statusFrom === from) return closeStatus();
  statusFrom = from instanceof Element ? from : null;
  const ask = ++statusAsk, server = hub.url ? hub.name || new URL(hub.url).host : location.host;
  const look = { checking: true, copy: null };
  const line = (label, value, cls = '') => { const r = el('div', 'sfRow ' + cls); r.append(el('span', 'sfK', label), el('span', 'sfV', value)); return r; };
  const draw = () => {
    if (ask !== statusAsk) return;
    const name = docOf(config.front) ? (config.title || titleOf(docOf(config.front))) : 'The front page';
    const x = el('button', 'sfX', '×');
    x.type = 'button';
    x.title = 'Close';
    x.setAttribute('aria-label', 'Close');
    x.onclick = () => closeStatus();
    const head = el('div', 'sfHead');
    head.append(el('b', '', 'Connection'), x);
    const dev = navigator.onLine ? 'online' : 'offline (no network)';
    const srv = look.checking ? 'checking…' : net.online ? 'connected' : 'not reachable';
    const rows = [
      head,
      line('This device', dev, navigator.onLine ? 'ok' : 'warn'),
      line('Server', srv + ' · ' + server, look.checking ? '' : net.online ? 'ok' : 'warn'),
      line('Last connected', net.online && !look.checking ? 'now' : agoSaid(lastSeen())),
    ];
    if (outbox.length) rows.push(line('Waiting to send', `${outbox.length} change${outbox.length > 1 ? 's' : ''}`, 'warn'));
    const c = look.copy;
    rows.push(el('p', 'sfPin ' + (c?.ok ? 'ok' : c ? 'warn' : ''), !c ? `${name} always stays on this device…`
      : c.ok ? `${name} always stays on this device, so the reader opens without the server (copy from ${agoSaid(c.ts).replace(/ \(.*\)$/, '')}). It cannot be removed.`
      : c.why ? `${name} should stay on this device, but its copy cannot be read: ${c.why}. ${net.online ? 'It is being copied again.' : 'It will be copied again when the server is in reach.'}`
      : `${name} is not on this device yet: ${net.online ? 'it is being copied now.' : 'it will be copied the next time the server is in reach.'}`));
    const again = el('button', 'sfAgain', look.checking ? 'checking…' : 'check now');
    again.type = 'button';
    again.disabled = look.checking;
    again.onclick = () => check();
    rows.push(again);
    statusEl.replaceChildren(...rows);
  };
  const place = () => {
    const r = statusFrom?.isConnected ? statusFrom.getBoundingClientRect() : from && !(from instanceof Element) ? from : { left: 8, right: 8, top: 56, bottom: 56 };
    const w = statusEl.offsetWidth, h = statusEl.offsetHeight, gap = 6;
    const below = r.bottom + gap + h <= innerHeight - 8 || r.top - gap - h < 8;
    statusEl.style.left = Math.max(8, Math.min(r.right - w, innerWidth - w - 8)) + 'px';
    statusEl.style.top = Math.max(8, Math.min(below ? r.bottom + gap : r.top - gap - h, innerHeight - h - 8)) + 'px';
  };
  const readCopy = async () => {
    const p = config.front;
    if (!pinned(p)) return (look.copy = null);
    const rec = kept.has(p) ? await idb.get('docs', keyOf(p)).catch(() => null) : null;
    const why = rec ? await unreadable(keyOf(p)) : '';
    look.copy = { ok: !!rec && !why, why, ts: rec?.ts || 0 };
  };
  const check = async () => {
    look.checking = true;
    draw(); place();
    await call('/api/config', { cache: 'no-store', probe: true, quiet: true, wait: 4000 }).catch(() => {});
    if (net.online) await pinFront();
    await readCopy();
    look.checking = false;
    if (ask !== statusAsk || statusEl.hidden) return;
    draw(); place();
  };
  closeItemMenu();
  await readCopy();
  statusEl.hidden = false;
  draw(); place();
  statusEl.querySelector('.sfAgain')?.focus({ preventScroll: true });
  check();
}
async function dropCopy(path) {
  if (pinned(path)) return;   // the front page stays (pinned, below)
  await idb.del('docs', keyOf(path));
  if (docOf(path)?.links && !hub.url) await dropCards(path);
  if (isHtml(path) && !hub.url) await dropPage(path);
  kept.delete(path);
  if (blobUrls.has(path)) { URL.revokeObjectURL(blobUrls.get(path)); blobUrls.delete(path); }
  renderTree();
  renderNet();
  renderPlayers();
}

// ---- when a change to a note was made -----------------------------------------------
// Each change to a note is stamped with a hybrid logical clock (see stamp_ok in server-cpp/src/hub.cpp): this device's
// clock, or the latest stamp it has seen if that is later, a counter, and a name for this device. The server applies a
// change to a part of a note (its text, its type, its place) only if it is newer than the last one that part had, so
// two devices editing one note while apart no longer leave whichever reconnects last as the winner.
const deviceTag = store.get('deviceTag') || (() => { const t = Math.random().toString(36).slice(2, 10) || 'device'; store.set('deviceTag', t); return t; })();
let hlc = store.get('clock') || { wall: 0, n: 0 };
function stamp() {
  const now = Date.now();
  hlc = now > hlc.wall ? { wall: now, n: 0 } : hlc.n < 9999 ? { wall: hlc.wall, n: hlc.n + 1 } : { wall: hlc.wall + 1, n: 0 };
  store.set('clock', hlc);
  return String(hlc.wall).padStart(16, '0') + '-' + String(hlc.n).padStart(4, '0') + '-' + deviceTag;
}
// The latest stamp on the notes the server sent: this device's next one comes after it, whatever its own clock says.
function seeStamps(list) {
  for (const n of list) for (const st of Object.values(n?.stamps || {})) {
    if (typeof st !== 'string' || st.length < 21) continue;
    const wall = Number(st.slice(0, 16)), k = Number(st.slice(17, 21));
    if (wall > hlc.wall || (wall === hlc.wall && k > hlc.n)) hlc = { wall, n: k };
  }
}

// ---- the outbox: changes are applied here first, then sent ------------------------
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const makeNote = (fields) => ({ id: newId(), heading: '', headingText: '', quote: '', type: '', text: '', ...fields, ts: new Date().toISOString(), status: fields.text ? 'open' : 'highlight' });
async function noteOp(op) {
  if (op.kind !== 'del' && !op.at) op.at = stamp();   // when it was made, which is what counts, however late it is sent
  if (op.kind === 'add') notes.push(op.note);
  if (op.kind === 'set') {
    const n = notes.find((x) => x.id === op.id);
    if (n) { Object.assign(n, op.fields); if (n.status === 'highlight' && n.text) n.status = 'open'; }
  }
  if (op.kind === 'del') notes = notes.filter((x) => x.id !== op.id);
  outbox.push(op);
  saveLocal();
  renderNotes();
  renderTree();
  refreshSheets(true);   // a sheet that is open shows the change
  renderNet();
  await flush();
}
// Send waiting changes in the order they were made. A change leaves the
// outbox only when the server took it, or said it can never be taken (the note
// is gone, the file is too large); those are listed so nothing vanishes
// unseen. Anything else (not paired, storage full, a server fault, silence)
// keeps it waiting, and everything behind it, to be tried again.
const FINAL = new Set([400, 404, 409, 410, 413, 415, 422]);
let refused = [], stuck = '';
const opLabel = (op) => (op.kind === 'file' ? `the file “${op.path.split('/').pop()}”` : op.kind === 'add' ? (op.note.text ? 'a note' : 'a highlight') : op.kind === 'del' ? 'a deletion' : 'an edit to a note');
async function flush() {
  if (flushing) return;
  flushing = true;
  paintSaved();
  const json = (method, body) => ({ method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
  let sentFile = false;
  stuck = '';
  try {
    while (outbox.length) {
      const op = outbox[0];
      let r = null, f = null;
      if (op.kind === 'add') r = await call('/api/notes', json('POST', op.at ? { ...op.note, at: op.at } : op.note));
      else if (op.kind === 'set') r = await call('/api/notes/' + op.id, json('PUT', op.at ? { ...op.fields, at: op.at } : op.fields));
      else if (op.kind === 'del') r = await call('/api/notes/' + op.id, json('DELETE'));
      else if (op.kind === 'file') {
        f = await idb.get('files', keyOf(op.path));
        // WebKit: a Blob from IndexedDB handed to fetch may fail as one shown from there does (see keptBlob), and the
        // failure would look like the hub being out of reach, for ever: its bytes are read first and sent from memory.
        let body = f?.blob;
        if (body && WEBKIT) { try { body = new Blob([await body.arrayBuffer()], { type: body.type }); } catch (e) { stuck = `“${op.path.split('/').pop()}”, added on this device, cannot be read from its storage (${e?.name || 'Error'}: ${e?.message || e}). It is kept waiting; discard it (its ↑ mark) and add it again.`; break; } }
        if (f) r = op.replace ? await sendReplace(op, body) : await sendFile(op, body);
        else { refused.push({ what: opLabel(op), why: 'its contents were not kept on this device, so it could not be sent', ts: Date.now() }); store.set('refused:' + config.root, refused); }
      }
      if (r && !r.ok) {
        const why = (await r.json().catch(() => null))?.error || 'error ' + r.status;
        // Deleting or editing something that is already gone has nothing left to do.
        const moot = r.status === 404 && op.kind !== 'add' && op.kind !== 'file';
        if (r.status === 412) { stuck = `Another workspace is open on the hub: ${opLabel(op)} is kept here, and sent when this one is open again.`; break; }
        if (!FINAL.has(r.status)) { stuck = `The server would not take ${opLabel(op)} (${why}). It is kept here and will be tried again.`; break; }
        if (!moot) { refused.push({ what: opLabel(op), why, ts: Date.now() }); store.set('refused:' + config.root, refused); }
      }
      if (op.kind === 'file' && (!r || r.ok)) {
        const said = r ? await r.clone().json().catch(() => null) : null, at = said?.path || op.path;
        // On the hub now. It stays on this device as a kept copy, so what was added here still opens without the server.
        if (r && f?.blob) await keepSent(at, f.blob, op.replace);
        await idb.del('files', keyOf(op.path));
        pendingFiles = pendingFiles.filter((x) => x.path !== op.path);
        sentFile = true;
        // Kept by the hub under a shorter name (its own was too long for the hub's system): a tab showing it follows.
        if (at !== op.path) for (const pane of state.panes) { pane.tabs = pane.tabs.map((t) => (t === op.path ? at : t)); if (pane.active === op.path) pane.active = at; }
      }
      outbox.shift();
      saveLocal();
    }
  } catch { /* still out of reach: everything left stays in the outbox */ }
  flushing = false;
  renderNet();
  if (sentFile && net.online) {
    await loadDocs();
    for (const path of keepAfterList) { keepAfterList.delete(path); if (net.online && allDocs.some((d) => d.path === path)) await keepCopy(path, true); }
    renderTree();
    renderNet();
  }
}
// A file added on this device, sent. The hub never writes over a file it has (`skipped`: POST /api/upload in
// server-cpp/API.md), and while this device was away another may have put a different file under the same name in
// the inbox: that answer was taken as sent, and the file added here was then let go from this device, lost. Now a
// skip counts as sent only when the hub's file is this one (sent before, its answer lost on the way back): the same
// size, then the same bytes. Otherwise the file is given the next free name ("photo 2.jpg") and sent again, and the
// notes made on it, and pictures in notes that show it, follow it there (renamePending). Throws when out of reach.
async function sendFile(op, blob) {
  for (let tries = 0; tries < 50; tries++) {
    const r = await call('/api/upload?path=' + encodeURIComponent(op.path), { method: 'POST', body: blob });
    if (!r.ok) return r;
    if (!(await r.clone().json().catch(() => null))?.skipped) return r;
    const folder = op.path.split('/').slice(0, -1).join('/');
    const there = await call('/api/files?path=' + encodeURIComponent(folder)).then((x) => (x.ok ? x.json() : [])).catch((e) => { if (e?.offline) throw e; return []; });
    const theirs = Array.isArray(there) ? there.find((x) => x.path === op.path) : null;
    if (theirs && theirs.size === blob.size && (await sameBytes(op.path, blob))) return r;
    const taken = new Set([...(Array.isArray(there) ? there.map((x) => x.path) : []), ...allDocs.map((d) => d.path), ...pendingFiles.map((x) => x.path)]);
    const name = op.path.split('/').pop();
    let to = op.path;
    for (let n = 2; taken.has(to); n++) to = (folder ? folder + '/' : '') + name.replace(/(\.[^.]*)?$/, ` ${n}$1`);
    if (!(await renamePending(op.path, to))) return new Response(JSON.stringify({ error: `“${name}” is on the hub already with other contents, and could not be given another name on this device` }), { status: 507, headers: { 'Content-Type': 'application/json' } });
    net.said = `“${name}” was already on the hub with other contents: the one added here is sent as “${to.split('/').pop()}”.`;
    setTimeout(() => { net.said = ''; renderNet(); }, 15000);
  }
  return new Response('{"error":"no free name was found for it"}', { status: 409, headers: { 'Content-Type': 'application/json' } });
}
// Whether the hub's file at `path` holds exactly these bytes: read from the hub a piece at a time and compared with
// the same piece of the file here, so neither is held whole.
async function sameBytes(path, blob) {
  const r = await call(rawUrl(path));
  if (!r.ok || !r.body) return false;
  const reader = r.body.getReader();
  let at = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return at === blob.size;
      if (at + value.length > blob.size) return false;
      const mine = new Uint8Array(await blob.slice(at, at + value.length).arrayBuffer());
      for (let i = 0; i < value.length; i++) if (mine[i] !== value[i]) return false;
      at += value.length;
    }
  } finally { reader.cancel().catch(() => {}); }
}
// A file waiting to be sent, given another name before it is sent: moved in this device's storage (written under the
// new name and read back before the old is removed), and everything here that names it follows: the outbox (its own
// entry, notes on it, pictures in notes), the notes, the file list and the tabs. False if it could not be moved.
const mdRef = (p) => encodeURI(p).replace(/\(/g, '%28').replace(/\)/g, '%29');   // as a picture in a note names it (notePictures)
// `carry` false (an edited scan sent beside the hub's changed one: sendReplace): only the file and its own outbox entry
// move; the notes and the tabs stay with the hub's file.
async function renamePending(from, to, carry = true) {
  const rec = await idb.get('files', keyOf(from));
  if (!rec?.blob) return false;
  if (!(await idb.put('files', { ...rec, key: keyOf(to), path: to }))) return false;
  if (!(await idb.readable('files', keyOf(to), { size: rec.blob.size }))) { await idb.del('files', keyOf(to)); return false; }
  await idb.del('files', keyOf(from));
  if (!carry) {
    for (const op of outbox) if (op.kind === 'file' && op.path === from) op.path = to;
    for (const x of pendingFiles) if (x.path === from) x.path = to;
    allDocs.push({ path: to, group: to.split('/').slice(0, -1).join('/'), title: to.split('/').pop(), side: false, front: false });
    if (blobUrls.has(from)) { URL.revokeObjectURL(blobUrls.get(from)); blobUrls.delete(from); }
    saveLocal();
    applyLocks();
    renderTree();
    return true;
  }
  const refFrom = '](' + mdRef(from) + ')', refTo = '](' + mdRef(to) + ')';
  const retext = (t) => (typeof t === 'string' ? t.split(refFrom).join(refTo) : t);
  const renote = (n) => { if (!n) return; if (n.doc === from) n.doc = to; n.text = retext(n.text); };
  for (const op of outbox) {
    if (op.kind === 'file' && op.path === from) op.path = to;
    if (op.kind === 'add') renote(op.note);
    if (op.kind === 'set' && op.fields) { if (op.fields.doc === from) op.fields.doc = to; if ('text' in op.fields) op.fields.text = retext(op.fields.text); }
  }
  for (const n of notes) renote(n);
  // Tagged as it was added: the tags are on this file, not on the hub's own of the old name.
  if (taggedOnAdd.delete(from)) {
    taggedOnAdd.add(to);
    for (const g of groups) for (const it of g.items) if (it.target === encPath(from)) { it.target = encPath(to); it.label = refLabel(to.split('/').pop()); }
    saveGroups();
  }
  for (const x of pendingFiles) if (x.path === from) x.path = to;
  // The hub's own file under the old name (listed from serverDocs) stays as it is; the one added here is listed anew.
  allDocs = allDocs.filter((d) => d.path !== from || serverDocs.includes(d));
  allDocs.push({ path: to, group: to.split('/').slice(0, -1).join('/'), title: to.split('/').pop(), side: false, front: false });
  for (const pane of state.panes) { pane.tabs = pane.tabs.map((t) => (t === from ? to : t)); if (pane.active === from) pane.active = to; }
  if (blobUrls.has(from)) { blobUrls.set(to, blobUrls.get(from)); blobUrls.delete(from); }
  saveLocal();
  applyLocks();
  renderTree();
  renderNotes();
  return true;
}
// A file sent from here, kept on this device as a copy of the hub's (as its keep mark would), so it opens without the
// server as it did while it waited. The file itself is kept, as a picture, a PDF or a song is kept; a document the
// hub reads out (its text, /api/doc) is fetched as keepCopy fetches it, once the list of documents has it. Counted as
// kept only once it reads back whole; if it is not, it is simply on the hub, as anything not kept is.
const keepAfterList = new Set();
// `replace`: an edited scan sent in place of the hub's: the copy kept here, if any, is replaced too, or let go if it
// cannot be, rather than left showing the version before.
async function keepSent(path, blob, replace = false) {
  if (!canKeep(path) || (kept.has(path) && !replace)) return;
  if (replace && kept.has(path)) {
    const key = keyOf(path), body = WEBKIT ? new Blob([await blob.arrayBuffer()], { type: blob.type }) : blob;
    if ((await idb.put('docs', { key, root: config.root, path, blob: body, ts: Date.now() })) && (await idb.readable('docs', key, { size: blob.size }))) return;
    await idb.del('docs', key);
    kept.delete(path);
    return;
  }
  if (!isBinary(path)) { keepAfterList.add(path); return; }
  const key = keyOf(path);
  try {
    // WebKit: a Blob from IndexedDB, stored again, may not read back (see keptBlob): its bytes are written instead.
    const body = WEBKIT ? new Blob([await blob.arrayBuffer()], { type: blob.type }) : blob;
    if (!(await idb.put('docs', { key, root: config.root, path, blob: body, ts: Date.now() }))) return void noteRefusal(idb.refused, path);
    if (!(await idb.readable('docs', key, { size: blob.size }))) return void (await idb.del('docs', key));
    if (isPdf(path) && (await keepViewer()) !== true) return void (await idb.del('docs', key));
  } catch (e) { if (!e?.offline) noteRefusal(e, path); await idb.del('docs', key); return; }
  kept.add(path);
}
// While something is stuck, try again every half minute.
setInterval(() => { if (stuck && net.online && !gateOpen()) flush(); }, 30000);

// ---- adding files from this device -------------------------------------------------
// They go to the folder "inbox". With the server in reach they are sent at once;
// without it they wait here, already openable, and are sent later.
// Each is kept on this device until sent, so files larger than this device
// should be asked to hold (200 MB) go by "Upload a folder" (the folder button), which sends straight
// from the disk. Whatever is left out is listed with the reason, not dropped.
async function addFiles(fileList, tags = [], dir = 'inbox') {   // `tags`: the dialog's "Tags"; `dir`: the folder they go to (a voice memo's is "Voice memos")
  const left = [], added = [];   // what was not taken, and why: said, not dropped quietly; and where each taken one went
  const limit = Math.min(uploadLimit, 200 * 1024 * 1024);   // what the server takes, and at most what this device is asked to hold
  for (const file of fileList) {
    const name = file.name.replace(/[\\/]/g, ' ').replace(/^\.+/, '').trim();
    if (!name) continue;
    if (file.size > limit) { left.push(`“${name}” is over ${mb(limit)}: put it in a folder and use "Upload a folder", which sends large files straight from the disk`); continue; }
    let path = dir + '/' + name;
    for (let n = 2; docs.some((d) => d.path === path); n++) path = dir + '/' + name.replace(/(\.[^.]*)?$/, ` ${n}$1`);
    // Kept only once it reads back from this device's storage whole (idb.readable): a file the browser refused, or lost
    // part of, is said so, and for want of room with what the browser reports (noteRefusal), never as added.
    const room = await roomLeft();
    if (room != null && file.size > room) { noteRefusal(new DOMException('no room', 'QuotaExceededError'), path); left.push(`no room on this device for “${name}” (${mb(file.size)}; the browser reports ${mb(Math.max(0, room))} left)`); continue; }
    if (!(await idb.put('files', { key: keyOf(path), root: config.root, path, blob: file }))) {
      const err = idb.refused;
      left.push(noteRefusal(err, path) ? `no room on this device for “${name}”` : `“${name}” could not be kept on this device${err?.message ? ': ' + err.message : ''}`);
      continue;
    }
    if (!(await idb.readable('files', keyOf(path), { size: file.size }))) { await idb.del('files', keyOf(path)); left.push(`“${name}” did not read back whole from this device's storage: add it again`); continue; }
    askDurable();
    pendingFiles.push({ path });
    added.push(path);
    outbox.push({ kind: 'file', path });
    allDocs.push({ path, group: dir, title: name, side: false, front: false });
    applyLocks();
  }
  if (left.length) { net.said = 'Not added: ' + left.join('; ') + '.'; setTimeout(() => { net.said = ''; renderNet(); }, 10000); }
  // Under the tags asked for as they were added (the dialog's "Tags"), before they are sent: a file waiting to be sent
  // is under its tag already, and one given another name on its way (renamePending) keeps it.
  if (tags.length && added.length) {
    for (const t of tags) addToTag(t, added.map((path) => ({ label: refLabel(path.split('/').pop()), target: encPath(path) })));
    for (const path of added) taggedOnAdd.add(path);
  }
  saveLocal();
  renderTree();
  renderNet();
  await flush();
  renderTree();
  return added;
}
const taggedOnAdd = new Set();   // the files added here with tags, this visit (see addFiles, renamePending)
async function discardPending(path) {
  // An edited scan waiting to replace the hub's: its note moves are taken back too, the notes put back as they were.
  const edit = outbox.find((op) => op.kind === 'file' && op.path === path && op.replace);
  if (edit) {
    for (const b of edit.notesBefore || []) { const n = notes.find((x) => x.id === b.id); if (n) Object.assign(n, b.fields); }
    outbox = outbox.filter((o) => !(o.kind === 'set' && o.scan === path));
    if ((await scanBefore())?.path === path) await idb.del('files', scanBeforeKey());
    renderNotes();
  }
  await idb.del('files', keyOf(path));
  pendingFiles = pendingFiles.filter((f) => f.path !== path);
  outbox = outbox.filter((op) => !(op.kind === 'file' && op.path === path));
  allDocs = allDocs.filter((d) => d.path !== path || serverDocs.some((x) => x.path === path));
  applyLocks();
  for (const [i, p] of state.panes.entries()) if (p.tabs.includes(path)) await closeTab(i, path);
  saveLocal();
  renderTree();
  renderNet();
}
// The file chooser, for "add files" and for a tag's "add files from this device…" (`tags`: written in the dialog's
// "Tags" to begin with). What it gives goes to the dialog (offerFiles), with what the dialog held already when it was
// "Add more files…" that asked.
let fileAsk = { tags: [], had: [] };
function pickFiles(tags = [], had = []) { fileAsk = { tags, had }; $('fileInput').click(); }
$('addBtn').onclick = () => pickFiles();
$('fileInput').onchange = (e) => {
  const files = [...e.target.files], { tags, had } = fileAsk;
  e.target.value = '';
  fileAsk = { tags: [], had: [] };
  const same = (a, b) => a.name === b.name && a.size === b.size && a.lastModified === b.lastModified;
  addOrScan([...had, ...files.filter((f) => !had.some((h) => same(h, f)))], tags);
};
$('fileInput').addEventListener('cancel', () => { fileAsk = { tags: [], had: [] }; });
// ---- scanning: photos of pages into one PDF ------------------------------------------------------------------------
// Photos of printed or handwritten pages made into a PDF on this device (js/scan.js), with the words recognised on
// them as its text layer, so it is selected, highlighted, found and noted like any PDF. Started from the scan button
// beside "add files" (a page at a time from the camera, or photos chosen), or offered when photos are added. The PDF is
// then added as any file is (addFiles): kept on this device, read back whole before it counts, and sent when the hub
// is in reach. Text recognition's files (~7 MB) are fetched from the hub once and kept (keepOcr); without them, and out
// of reach, the PDF is made without text and the scan says so.
const isPhoto = (f) => /^image\/(jpeg|png|webp|heic|heif|gif|bmp)$/i.test(f.type || '') || /\.(jpe?g|png|webp|heic|heif|gif|bmp)$/i.test(f.name || '');
let scanMod = null;
const scanLib = () => (scanMod ||= import('/js/scan.js').catch((e) => { scanMod = null; throw e; }));
// Whether text recognition's files are in this device's store (sw.js keeps each when first fetched): true, false, or
// null where there is no store to look in (no service worker: the page itself then needs the server anyway).
async function ocrKept() {
  if (!('caches' in self) || !navigator.serviceWorker?.controller) return null;
  try {
    const { ocrFiles } = await scanLib(), cache = await caches.open(SHELL_CACHE);
    for (const p of ocrFiles()) if (!(await cache.match(p))) return false;
    return true;
  } catch { return null; }
}
// Fetch them through the service worker so it keeps them, and check that it did. True, or the error that says why.
async function keepOcr() {
  const { ocrFiles } = await scanLib();
  const cache = 'caches' in self ? await caches.open(SHELL_CACHE) : null;
  for (const p of ocrFiles()) {
    if (cache && (await cache.match(p))) continue;
    let r;
    try { r = await fetch(p, { signal: AbortSignal.timeout(120000) }); } catch { return unreachable({}); }
    if (!r.ok) return Object.assign(new Error(`text recognition could not be had from the hub (${p}: ${r.status}); the hub may be older than this page`), { status: r.status });
    await r.arrayBuffer();
    if (cache && navigator.serviceWorker?.controller && !(await cache.match(p))) return await notKept('text recognition could not be kept on this device');
  }
  return true;
}
// Files added (the add button, dropped on the sidebar, or asked for from a tag): a dialog first, as a folder has
// (12 November 2026; before, they went to the inbox at once, and only photos were asked about). It lists them, each
// with its size and "leave out"; says where they go; takes the tags to put them under (tagField); and adds them. When
// every one is a photo it also offers one PDF of them, as a scanner would make (openScan, which takes the tags along).
// A file over what the server takes is listed and said, and not added. `tags`: written in "Tags" to begin with.
function addOrScan(files, tags = []) {
  let list = files.filter((f) => f.name.replace(/[\\/]/g, ' ').replace(/^\.+/, '').trim());
  if (!list.length) return;
  const limit = Math.min(uploadLimit, 200 * 1024 * 1024), size = (n) => (n < 1 << 20 ? Math.max(1, Math.round(n / 1024)) + ' KB' : mb(n));
  const said = el('p'), rows = el('div', 'fly upFiles'), photoSays = el('p', 'sub'), tagged = tagField(tags);
  const add = el('button', 'main', ''), scan = el('button', '', ''), more = el('button', '', 'Add more files…'), cancel = el('button', 'link', 'Cancel');
  const ok = () => list.filter((f) => f.size <= limit);
  const paint = () => {
    const fits = ok(), big = list.length - fits.length, one = list.length === 1;
    said.textContent = `${one ? 'One file' : `${list.length} files`}, ${size(list.reduce((n, f) => n + f.size, 0))}. ${one ? 'It goes' : 'They go'} in the inbox${net.online ? '' : ': kept on this device now, and sent when the hub is in reach'}.`
      + (big ? ` ${big === 1 ? 'One is' : `${big} are`} over ${mb(limit)} and will not be added: put ${big === 1 ? 'it' : 'them'} in a folder and use “Upload a folder”, which sends large files straight from the disk.` : '');
    rows.replaceChildren(...list.map((f) => {
      const row = el('div', 'upFile' + (f.size > limit ? ' big' : '')), out = el('button', 'link', 'leave out');
      out.type = 'button';
      out.onclick = () => { list = list.filter((x) => x !== f); if (list.length) paint(); else closeGate(); };
      row.append(el('span', 'nm', f.name), el('small', '', size(f.size) + (f.size > limit ? ', too large' : '')), ...(one ? [] : [out]));
      return row;
    }));
    add.textContent = fits.length === 1 ? (one ? 'Add it' : 'Add the one that fits') : `Add ${fits.length} files`;
    add.disabled = !fits.length;
    const photos = fits.length > 0 && fits.length === list.length && fits.every(isPhoto);
    scan.hidden = photoSays.hidden = !photos;
    scan.textContent = one ? 'Make a PDF of it…' : `Make one PDF of the ${fits.length}…`;
    photoSays.textContent = `${one ? 'A photo: it can be added as a picture, or made' : 'Photos: they can be added as pictures, or made'} into a PDF, as a scanner would, with the words in ${one ? 'it' : 'them'} recognised so they can be selected, highlighted and noted.`;
    if (photos) add.textContent = one ? 'Add as a picture' : 'Add as pictures';
  };
  add.onclick = () => { const fits = ok(), t = tagged.tags(); closeGate(); addFiles(fits, t); };
  scan.onclick = () => openScan(ok(), null, tagged.tags());
  more.title = 'Choose more files to add together with these';
  more.onclick = () => pickFiles(tagged.tags(), list);
  cancel.onclick = closeGate;
  showGate('Add files', (c) => c.append(said, rows, photoSays, ...tagged.els, add, scan, more, cancel), true);
  paint();
  add.focus();
}
// The scan: its pages in order, each with a small picture of how it will come out (tap it for a larger one), its own
// turn, clean-up and whether its words are read; moved by dragging its grip or with ↑ ↓, or taken out. More from the
// camera or the photos; the settings a page added starts with ("set every page to this" gives them to all); whether
// to keep the photos as taken (so a later edit can change a page's clean-up); its name; then made. `edit`, { path,
// title, scan (readScan's), blob, base (its SHA-256) }, opens a scan the hub made to change it (editScan): its pages as
// they are, and "Save the changes", which puts the new PDF in its place with its notes moved to their pages' new places
// (saveScanEdit). TODO.md, "Scanning, next", item 3.
const CLEANS = [['none', 'As photographed'], ['scan', 'Scan'], ['bw', 'Black and white']];
const CLEAN_SAYS = { none: 'colour, only made smaller', scan: 'greyscale, the paper made white', bw: 'black or white, the smallest file; pencil and pale ink can lose strokes' };
const MAX_SCAN_PAGES = 200, PAGE_GUESS = 350 * 1024;   // a page made from a photo is usually 200–500 KB
function openScan(first = [], edit = null, tags = []) {
  const saved = store.get('scanDefaults') || {};
  const def = { clean: CLEANS.some(([v]) => v === saved.clean) ? saved.clean : 'scan', ocr: saved.ocr ?? true };
  let keep = edit?.scan.recipe ? edit.scan.recipe.keep !== false : saved.keep ?? true;
  const pages = [];
  let seq = 0, closed = false, busy = false, gateBox = null;
  const add = (photo) => pages.push({ id: ++seq, photo, turn: 0, clean: def.clean, ocr: def.ocr });
  if (edit) for (const p of edit.scan.pages) pages.push({ id: ++seq, made: p, turn: p.turn, clean: p.clean, ocr: p.ocr });
  for (const f of first) add(f);
  const rank = (c) => CLEANS.findIndex(([v]) => v === c);
  // A page made already, as it is (its own JPEG shows it); one that cannot be cleaned up less (no photo as taken).
  const asMade = (pg) => pg.made && pg.turn === pg.made.turn && pg.clean === pg.made.clean;
  const fixed = (pg) => pg.made && !pg.made.original;
  const reads = (pg) => pg.ocr && (pg.photo || pg.turn !== pg.made.turn || !pg.made.ocr);

  // Pictures of the pages, turned and cleaned up as they will be, shown by the browser itself: the photo (or the page's
  // own JPEG) in an <img>, the turn a CSS rotation and the clean-up a CSS filter, near enough to choose by. Nothing is
  // decoded here: a phone's browser shows a large photo small without holding it whole, where drawing it on a canvas
  // to make a picture of it decoded every photo in full (a 48-megapixel photo is about 190 MB), and an iPhone ended the
  // reader for it after photos were chosen (5 November 2026). The pages are drawn for real only when the PDF is made.
  const urls = new Map();   // Blob -> its address, let go when the dialog closes
  const urlOf = (b) => { if (!urls.has(b)) urls.set(b, URL.createObjectURL(b)); return urls.get(b); };
  const FILTER = { none: '', scan: 'grayscale(1) contrast(1.6) brightness(1.12)', bw: 'grayscale(1) contrast(6) brightness(1.15)' };
  const showPage = (img, pg) => {
    let src, by, clean;
    if (pg.photo) [src, by, clean] = [pg.photo, pg.turn, pg.clean];
    else if (pg.made.original && pg.clean !== pg.made.clean) [src, by, clean] = [pg.made.original, pg.turn, pg.clean];
    else [src, by, clean] = [pg.made.jpeg, pg.turn - pg.made.turn, rank(pg.clean) > rank(pg.made.clean) ? pg.clean : 'none'];
    if (img.dataset.src !== urlOf(src)) { img.src = urlOf(src); img.dataset.src = img.src; }
    img.style.transform = by % 360 ? `rotate(${((by % 360) + 360) % 360}deg)` : '';
    img.style.filter = FILTER[clean] || '';
  };
  const list = el('ol', 'scanPages'), says = el('p', 'sub'), progress = el('p', 'sub'), ocrSays = el('p', 'sub');
  const moved = el('p', 'vh');
  moved.setAttribute('aria-live', 'polite');
  const letGo = () => { closed = true; for (const u of urls.values()) URL.revokeObjectURL(u); urls.clear(); };
  // Anything that goes wrong in the dialog is said in it, not lost.
  const said = (what, e) => { progress.textContent = `${what}: ${e?.name || 'Error'}: ${e?.message || e}`; };

  const picker = (camera) => {
    const i = el('input');
    i.type = 'file'; i.accept = 'image/*'; i.hidden = true;
    if (camera) i.capture = 'environment'; else i.multiple = true;
    i.onchange = () => {
      try {
        const all = [...(i.files || [])], photos = all.filter(isPhoto);
        for (const f of photos) add(f);
        i.remove();
        paint();
        if (all.length > photos.length) progress.textContent = `${all.length - photos.length} of the files chosen ${all.length - photos.length === 1 ? 'is not a photo this' : 'are not photos this'} browser can read (${all.filter((f) => !isPhoto(f)).map((f) => `${f.name || 'a file'}${f.type ? ', ' + f.type : ''}`).join('; ')}).`;
        list.lastElementChild?.scrollIntoView({ block: 'nearest' });
      } catch (e) { said('The photos chosen could not be listed', e); }
    };
    document.body.append(i);
    i.click();
  };
  const shot = el('button', '', 'Take a photo');
  shot.title = 'Photograph a page with this device\'s camera: one page each time';
  shot.onclick = () => picker(true);
  const pick = el('button', '', 'Choose photos…');
  pick.onclick = () => picker(false);
  const stamp = new Date(), two = (n) => String(n).padStart(2, '0');
  const nameWrap = el('label', '', 'Name'), name = el('input');
  name.type = 'text'; name.spellcheck = false;
  name.value = edit ? edit.title : `Scan ${stamp.getFullYear()}-${two(stamp.getMonth() + 1)}-${two(stamp.getDate())} ${two(stamp.getHours())}.${two(stamp.getMinutes())}`;
  if (edit) { name.readOnly = true; name.title = 'An edited scan keeps its name and its place, with its notes'; }
  nameWrap.append(name);
  const box = (label, on, title) => { const w = el('label', 'check'), c = el('input'); c.type = 'checkbox'; c.checked = on; w.title = title; w.append(c, ' ' + label); return { w, c }; };
  const cleanPick = (value, change, least = 'none') => {
    const s = el('select');
    for (const [v, label] of CLEANS) {
      const o = el('option', '', label);
      o.value = v;
      o.title = CLEAN_SAYS[v];
      if (rank(v) < rank(least)) { o.disabled = true; o.textContent += ' (its photo as taken was not kept)'; }
      s.append(o);
    }
    s.value = value;
    s.title = 'Clean-up: ' + CLEANS.map(([v, l]) => `${l}: ${CLEAN_SAYS[v]}`).join('. ') + '.';
    s.onchange = () => change(s.value);
    return s;
  };
  // The settings a page added starts with.
  const defs = el('div', 'scanDefaults');
  const defClean = cleanPick(def.clean, (v) => { def.clean = v; });
  const defOcr = box('Recognise the words', def.ocr, 'Text recognition (Tesseract) runs on this device. Printed pages read well; handwriting poorly.');
  defOcr.c.onchange = () => { def.ocr = defOcr.c.checked; };
  const toAll = el('button', '', 'Set every page to this');
  toAll.title = 'Every page takes this clean-up and this choice of recognising the words (a page whose photo as taken was not kept is cleaned up no less than it is)';
  toAll.onclick = () => { for (const pg of pages) { pg.clean = fixed(pg) && rank(def.clean) < rank(pg.made.clean) ? pg.made.clean : def.clean; pg.ocr = def.ocr; } paint(); };
  const turnAll = el('button', '', 'Turn every page ↻');
  turnAll.title = 'Every page a quarter to the right: for a run of photos taken sideways';
  turnAll.onclick = () => { for (const pg of pages) pg.turn = (pg.turn + 90) % 360; moved.textContent = 'Every page turned a quarter to the right.'; paint(); };
  const defLabel = el('span', '', 'New pages: ');
  defs.append(defLabel, defClean, ' ', defOcr.w, ' ', toAll, ' ', turnAll);
  const keepBox = box('Keep the photos as taken, so the clean-up can be changed later (about twice the size)', keep, 'Each photo, made smaller but not turned or cleaned up, goes into the PDF beside its page. "Edit scan" can then make a page lighter or in colour again; without it a page can only be cleaned up more.');
  keepBox.c.onchange = () => { keep = keepBox.c.checked; paint(); };
  const make = el('button', 'main', edit ? 'Save the changes' : 'Make the PDF');
  const cancel = el('button', 'link', 'Cancel');
  cancel.onclick = () => { letGo(); closeGate(); };

  const move = (from, to, focus) => {
    if (to < 0 || to >= pages.length || from === to) return;
    const [pg] = pages.splice(from, 1);
    pages.splice(to, 0, pg);
    moved.textContent = `Page ${from + 1} moved to ${to + 1}.`;
    paint();
    if (focus) list.children[to]?.querySelector(focus)?.focus();
  };
  const turn = (pg, by) => { pg.turn = (((pg.turn + by) % 360) + 360) % 360; paint(); };
  const drop = (pg) => { const b = pg.photo; if (b && urls.has(b)) { URL.revokeObjectURL(urls.get(b)); urls.delete(b); } };
  // A page's controls: the same in its row and in its larger picture.
  const controls = (pg, i, after) => {
    const btn = (t, title, fn, off, cls) => { const b = el('button', cls || '', t); b.title = title; b.setAttribute('aria-label', title); b.disabled = !!off; b.onclick = fn; return b; };
    const left = btn('↺', `Turn page ${i + 1} a quarter to the left`, () => { turn(pg, -90); after(); }, false, 'l');
    const right = btn('↻', `Turn page ${i + 1} a quarter to the right`, () => { turn(pg, 90); after(); }, false, 'r');
    const clean = cleanPick(pg.clean, (v) => { pg.clean = v; paint(); after(); }, fixed(pg) ? pg.made.clean : 'none');
    clean.setAttribute('aria-label', `Clean-up of page ${i + 1}`);
    const words = box('words', pg.ocr, 'Recognise the words on this page, so they can be selected, highlighted and found. Off for a photo or a drawing.');
    words.c.onchange = () => { pg.ocr = words.c.checked; paint(); after(); };
    words.c.setAttribute('aria-label', `Recognise the words on page ${i + 1}`);
    return [left, right, clean, words.w];
  };
  const bigger = (pg) => {
    const wrap = el('div', 'scanLook'), frame = el('div', 'scanBig'), img = el('img'), done = el('button', 'main', 'Done'), row = el('div', 'scanCtl');
    img.alt = 'the page, about as it will come out';
    frame.append(img);
    const show = () => {
      const i = pages.indexOf(pg);
      row.replaceChildren(el('span', 'nm', `Page ${i + 1}`), ...controls(pg, i, show));
      showPage(img, pg);
    };
    done.onclick = () => wrap.remove();
    wrap.append(frame, row, done);
    gateBox.append(wrap);
    show();
    done.focus();
  };
  // Dragging a page's grip moves the row with the finger (or the mouse); the others make room. Let go to drop it.
  const drag = (grip, li, pg) => {
    grip.onpointerdown = (e) => {
      if (busy || e.button > 0) return;
      e.preventDefault();
      grip.setPointerCapture(e.pointerId);
      li.classList.add('dragging');
      const was = pages.indexOf(pg);
      grip.onpointermove = (ev) => {
        const rows = [...list.children], lb = list.getBoundingClientRect();
        let to = rows.findIndex((r) => r !== li && ev.clientY < r.getBoundingClientRect().top + r.getBoundingClientRect().height / 2);
        if (to < 0) list.append(li); else if (rows[to] !== li.nextElementSibling) rows[to].before(li);
        if (ev.clientY < lb.top + 32) list.scrollTop -= 12; else if (ev.clientY > lb.bottom - 32) list.scrollTop += 12;
      };
      grip.onpointerup = grip.onpointercancel = () => {
        grip.onpointermove = grip.onpointerup = grip.onpointercancel = null;
        li.classList.remove('dragging');
        const order = [...list.children].map((r) => +r.dataset.id);
        pages.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
        const now = pages.indexOf(pg);
        if (now !== was) moved.textContent = `Page ${was + 1} moved to ${now + 1}.`;
        paint();
      };
    };
  };
  const estimate = () => pages.reduce((s, pg) => {
    if (asMade(pg)) return s + pg.made.jpeg.size + (keep && pg.made.original && pg.made.original !== pg.made.jpeg ? pg.made.original.size : 0);
    const kept = keep && (pg.photo ? pg.turn || pg.clean !== 'none' : pg.made.original && pg.made.original !== pg.made.jpeg);
    return s + (pg.made ? pg.made.jpeg.size : PAGE_GUESS) + (kept ? (pg.made?.original?.size || PAGE_GUESS * 1.4) : 0);
  }, 0);
  const limit = () => Math.min(uploadLimit, 200 * 1024 * 1024);
  const paint = () => { try { paintRows(); } catch (e) { said('The pages could not be shown', e); } };
  const paintRows = () => {
    list.replaceChildren();
    pages.forEach((pg, i) => {
      const li = el('li'), pic = el('span', 'scanPic'), img = el('img'), grip = el('button', 'grip', '⠿'), top = el('div', 'scanTop'), ctl = el('div', 'scanCtl'), side = el('div', 'scanSide');
      li.dataset.id = pg.id;
      grip.title = 'Drag to move this page'; grip.setAttribute('aria-label', `Move page ${i + 1}: drag it, or use ↑ and ↓`);
      drag(grip, li, pg);
      img.alt = `page ${i + 1}, about as it will come out`; img.title = 'Show it larger'; img.loading = 'lazy'; img.decoding = 'async';
      img.onerror = () => { li.classList.add('bad'); img.alt = 'this browser cannot show this photo'; };
      pic.append(img);
      pic.onclick = () => bigger(pg);
      const what = pg.photo ? pg.photo.name || 'photo' : `page ${pg.made.index + 1} of the scan`;
      const btn = (t, title, fn, off) => { const b = el('button', '', t); b.title = title; b.setAttribute('aria-label', title); b.disabled = !!off; b.onclick = fn; return b; };
      const up = btn('↑', `Page ${i + 1} earlier`, () => move(i, i - 1, '.up'), i === 0), down = btn('↓', `Page ${i + 1} later`, () => move(i, i + 1, '.down'), i === pages.length - 1);
      up.classList.add('up'); down.classList.add('down');
      const out = btn('✕', `Take page ${i + 1} out`, () => { pages.splice(i, 1); drop(pg); moved.textContent = `Page ${i + 1} taken out.`; paint(); });
      top.append(el('span', 'nm', `${i + 1}. ${what}`), up, down, out);
      ctl.append(...controls(pg, i, () => {}));
      side.append(top, ctl);
      if (pg.made && !asMade(pg)) side.append(el('span', 'scanNote', pg.turn !== pg.made.turn ? (pg.ocr ? 'turned: its words are read again' : 'turned') : 'cleaned up again'));
      li.append(grip, pic, side);
      list.append(li);
      showPage(img, pg);
    });
    const size = estimate(), over = size > limit(), many = pages.length > MAX_SCAN_PAGES;
    says.textContent = !pages.length ? (edit ? 'No pages left: add at least one, or cancel.' : 'No pages yet: take a photo of the first, or choose photos.')
      : `${pages.length} page${pages.length === 1 ? '' : 's'}, about ${mb(size)}${keep ? ' with the photos as taken' : ''}. A page is made about 2000 pixels on its long side, usually 200–500 KB; the recognised words add a few KB.`
        + (many ? ` A scan is at most ${MAX_SCAN_PAGES} pages: take some out, or make a second scan.` : '')
        + (over ? ` That is over what ${hub.url ? 'the hub' : 'this hub'} takes in one file (${mb(limit())})${keep ? ': untick "Keep the photos as taken" to about halve it, or make two scans' : ': make two scans'}.` : '');
    shot.textContent = pages.length ? 'Take another photo' : 'Take a photo';
    make.disabled = busy || !pages.length || many || over;
  };
  // Whether recognition will work: kept here (works offline), to be fetched (needs the hub, once), or out of reach.
  const paintOcr = async () => {
    const kept = await ocrKept();
    if (kept === true) ocrSays.textContent = 'Text recognition is kept on this device: it works with the hub out of reach.';
    else if (!net.online) ocrSays.textContent = 'Text recognition is not on this device yet, and the hub is out of reach: pages are made without their words. With the hub in reach, it is fetched once (about 7 MB) and kept.';
    else ocrSays.textContent = 'Text recognition is fetched from the hub the first time (about 7 MB) and kept, so it works offline after that.';
    ocrSays.append(el('br'), 'It reads printed pages well. Handwriting it reads poorly (neat printing in part, joined-up writing hardly): the PDF still has every page, and notes can be put on a page.');
  };
  const controlsOf = () => [make, shot, pick, cancel, defClean, defOcr.c, toAll, turnAll, keepBox.c, name, ...list.querySelectorAll('button, select, input')];
  make.onclick = async () => {
    if (!pages.length || busy) return;
    busy = true;
    for (const b of controlsOf()) b.disabled = true;
    const title = edit ? edit.title : name.value.replace(/[\\/]/g, ' ').replace(/^\.+/, '').trim() || 'Scan';
    const fail = (text) => { progress.textContent = text; busy = false; for (const b of controlsOf()) b.disabled = false; paint(); };
    let lib;
    try { lib = await scanLib(); } catch { return fail('Scanning could not be started: the reader on this device is older than its scanning. Reload it with the hub in reach.'); }
    let canRead = true, ocrWhy = '';
    if (pages.some(reads) && (await ocrKept()) !== true) {
      progress.textContent = 'Fetching text recognition from the hub (about 7 MB, once)…';
      const k = await keepOcr();
      if (k !== true) { canRead = false; ocrWhy = k?.offline ? 'the hub is out of reach, and text recognition is not on this device yet' : k?.message || 'it could not be fetched'; if (k?.name === 'QuotaExceededError') noteRefusal(k, 'text recognition'); }
    }
    const items = pages.map((pg) => pg.photo ? { photo: pg.photo, turn: pg.turn, clean: pg.clean, ocr: pg.ocr && canRead }
      : { ...pg.made, turn: pg.turn, clean: pg.clean, ocr: pg.ocr && (canRead || !reads(pg)), was: { turn: pg.made.turn, clean: pg.made.clean, ocr: pg.made.ocr } });
    const asked = items.some((x, i) => reads(pages[i]));
    let r;
    try { r = await lib.scanToPdf(items, { title, keep, status: (t) => { progress.textContent = t; } }); }
    catch (e) { return fail(`The PDF was not made: ${e?.message || e}.`); }
    if (!edit) store.set('scanDefaults', { clean: def.clean, ocr: def.ocr, keep });
    if (asked && !canRead) r.ocrError ||= ocrWhy;
    const words = r.words ? `${r.words} words recognised${r.confidence != null ? `, ${r.confidence}% confidence` : ''}${r.confidence != null && r.confidence < 70 ? ': low, as for handwriting, so the words may be wrong in places' : ''}` : 'no words recognised';
    const why = r.ocrError ? ` (some pages without their words: ${r.ocrError})` : '';
    const lighter = r.weaker.length ? ` Page${r.weaker.length > 1 ? 's' : ''} ${r.weaker.join(', ')} could not be cleaned up less: ${r.weaker.length > 1 ? 'their photos' : 'its photo'} as taken ${r.weaker.length > 1 ? 'were' : 'was'} not kept.` : '';
    const file = new File([r.pdf], title + '.pdf', { type: 'application/pdf' });
    if (edit) {
      progress.textContent = `Saving the changes (${mb(file.size)}) on this device${net.online ? ' and on the hub' : ''}…`;
      const turned = new Set(pages.filter((pg) => pg.made && (pg.turn !== pg.made.turn || reads(pg) || (!pg.ocr && pg.made.ocr))).map((pg) => pg.made.index));
      const done = await saveScanEdit(edit, file, r.from, turned);
      if (done !== true) return fail(`The changes were made but not saved: ${done}.`);
      letGo();
      closeGate();
      net.said = `Saved the changes to “${edit.path.split('/').pop()}”: ${r.pages} page${r.pages === 1 ? '' : 's'}, ${mb(file.size)}, ${words}${why}.${lighter} Its notes moved with their pages. ${net.online ? '' : 'It is sent to the hub when the hub is in reach. '}To take the changes back: “undo edit” over the PDF.`;
      setTimeout(() => { net.said = ''; renderNet(); }, 20000);
      renderNet();
      return;
    }
    progress.textContent = `Keeping the PDF (${mb(file.size)}) on this device${net.online ? ' and sending it to the hub' : ''}…`;
    const [path] = await addFiles([file], tags);
    if (!path) return fail(`The PDF (${mb(file.size)}) was made but not kept: ${net.said || roomSaid || 'see the line over the file list'}.`);
    letGo();
    closeGate();
    net.said = `Scanned “${path.split('/').pop()}”: ${r.pages} page${r.pages === 1 ? '' : 's'}, ${mb(file.size)}, ${r.words ? words : r.ocr ? 'no words were found on the pages' : `without its words (${r.ocrError || 'recognition was not asked for'})`}${r.words && why ? why : ''}. ${net.online ? 'Kept on this device and sent to the hub.' : 'Kept on this device; it is sent when the hub is in reach.'}`;
    setTimeout(() => { net.said = ''; renderNet(); }, 20000);
    renderNet();
    openDoc(path);
  };
  showGate(edit ? `Edit scan: ${edit.title}` : 'Scan pages', (c) => {
    gateBox = c;
    if (edit && !edit.scan.recipe) c.append(el('p', 'sub', 'This scan was made before scans kept their photos as taken: its pages can be moved, taken out, turned and added to, and cleaned up more, but not less.'));
    else if (edit && edit.scan.pages.some((p) => !p.original)) c.append(el('p', 'sub', 'Some pages were made without their photos as taken: those can be cleaned up more, not less.'));
    c.append(list, moved, says, shot, ' ', pick, defs, keepBox.w, nameWrap, ocrSays, make, progress, cancel);
  }, true);
  paint();
  paintOcr();
}
$('scanBtn').onclick = () => openScan();
// ---- voice memos (12 November 2026, asked) ---------------------------------------------------------------------------
// Recorded here with the browser's own recorder (MediaRecorder) in the format it makes (js/memo.js: MP4/AAC on an iPhone,
// a Mac's Safari and Chrome or Edge since 126; Ogg/Opus in Firefox; WebM/Opus, saved as .weba, in an older Chrome), then
// added as any file is (addFiles, to the folder "Voice memos"): kept on this device and read back whole before it is
// said to be saved, sent when the hub is in reach, and then annotated as any sound file is (marks on its moments).
// Limits (memoLimit): an hour at most; no more than half of what the browser reports this site may still store (a memo
// waits here until sent, beside everything else kept); no more than the hub takes in one file. The recorder is stopped
// by itself at the limit, and what was recorded is kept. Safety: the microphone is asked for only when Record is pressed,
// let go (every track stopped, so the system's microphone light goes out) as soon as recording stops or the dialog goes,
// and nothing recorded leaves this device except to the hub, as any added file. The browser allows it only on a secure
// address (https at learner-servr.local, or localhost on the hub's own computer): elsewhere it is said, not tried.
let memoMod = null;
const memoLib = () => (memoMod ||= import('/js/memo.js').catch((e) => { memoMod = null; throw e; }));
const MEMO_DIR = 'Voice memos';
async function openMemo() {
  let lib;
  try { lib = await memoLib(); } catch { return showGate('Voice memo', (c) => c.append(el('p', '', 'The recorder could not be loaded: the hub is out of reach and this page was kept before it had one. Open the hub once with it in reach.')), true); }
  const { pickFormat, extFor, memoLimit, stopAtBytes, memoName, clock, micRefusal, BITRATE } = lib;
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  let stream = null, rec = null, chunks = [], bytes = 0, started = 0, ranFor = 0, tick = 0, audio = null, meter = null, made = null, url = '', format = null, limit = null, why = '', saving = false;
  const card = el('div', 'memo');
  const status = el('p', 'sub'), time = el('div', 'memoTime', '0:00'), level = el('div', 'memoLevel'), bar = el('i');
  level.append(bar);
  const btns = el('div', 'memoBtns'), after = el('div', 'memoAfter');
  after.hidden = true;
  const recB = el('button', 'main', 'Record'), pauseB = el('button', '', 'Pause'), stopB = el('button', '', 'Stop'), closeB = el('button', '', 'Close');
  pauseB.hidden = stopB.hidden = true;
  btns.append(recB, pauseB, stopB, closeB);
  const player = el('audio'), [nameWrap, nameIn] = field('Its name'), saveB = el('button', 'main', 'Save'), againB = el('button', '', 'Record again'), dropB = el('button', '', 'Discard');
  player.controls = true;
  player.preload = 'metadata';
  const afterBtns = el('div', 'memoBtns');
  afterBtns.append(saveB, againB, dropB);
  after.append(player, nameWrap, afterBtns);
  card.append(status, time, level, btns, after);
  const say = (t) => { status.textContent = t; };
  const size = (n) => (n < 1 << 20 ? Math.max(1, Math.round(n / 1024)) + ' KB' : mb(n));
  const elapsed = () => ranFor + (rec?.state === 'recording' ? (Date.now() - started) / 1000 : 0);
  // The microphone let go: every track stopped (the system's light goes out), the meter's audio closed.
  const letGo = () => { for (const t of stream?.getTracks() || []) t.stop(); stream = null; try { audio?.close(); } catch {} audio = meter = null; clearInterval(tick); tick = 0; };
  const forget = () => { if (url) URL.revokeObjectURL(url); url = ''; made = null; chunks = []; bytes = 0; ranFor = 0; player.removeAttribute('src'); };
  const close = () => { if (rec && rec.state !== 'inactive') return void stopB.click(); letGo(); forget(); closeGate(); };
  closeB.onclick = close;
  showGate('Voice memo', (c) => c.append(card), false);
  // Where it may be recorded at all.
  const secure = window.isSecureContext;
  if (!secure || !navigator.mediaDevices?.getUserMedia) { recB.disabled = true; return say(micRefusal(null, { secure: false, ios, standalone: installed() })); }
  if (typeof MediaRecorder === 'undefined' || !(format = pickFormat((t) => MediaRecorder.isTypeSupported(t)))) { recB.disabled = true; return say('This browser cannot record sound (it has no recorder for any format the hub keeps).'); }
  // How long it may run, from what the browser reports.
  const measure = async () => {
    const room = await roomLeft();
    limit = memoLimit({ room, upload: Math.min(uploadLimit, 200 * 1024 * 1024), bitrate: BITRATE });
    const says = room == null ? 'the browser does not say how much room this site has' : `the browser reports ${mb(Math.max(0, room))} left for this site`;
    why = limit.why === 'cap' ? `up to ${clock(limit.seconds)} a memo` : limit.why === 'room' ? `up to ${clock(limit.seconds)}: half the room left on this device (${says})` : `up to ${clock(limit.seconds)}: the most the hub takes in one file (${mb(uploadLimit)})`;
    if (limit.seconds < 10) {
      recB.disabled = true;
      noteRefusal(new DOMException('no room', 'QuotaExceededError'), MEMO_DIR + '/memo');
      return say(`There is no room on this device for a memo: ${says}. Remove copies kept on this device (settings › on this device) and try again.`), false;
    }
    say(`Ready: ${why}. Kept on this device, then sent to the hub's “${MEMO_DIR}”.`);
    return true;
  };
  if (!(await measure())) return;
  const draw = () => {
    const s = elapsed();
    time.textContent = clock(s) + ' / ' + clock(limit.seconds);
    if (meter) { const d = new Uint8Array(meter.fftSize); meter.getByteTimeDomainData(d); let peak = 0; for (const v of d) peak = Math.max(peak, Math.abs(v - 128)); bar.style.width = Math.min(100, (peak / 128) * 160) + '%'; }
    if (s >= limit.seconds || bytes >= stopAtBytes(limit)) { say(`Stopped at the limit (${why}).`); stopB.click(); }
    if (!card.isConnected && rec?.state !== 'inactive') stopB.click();   // the dialog was replaced: what was recorded is kept, below
  };
  recB.onclick = async () => {
    forget();
    if (!(await measure())) return;
    askDurable();   // the memo waits here until sent: ask the browser not to clear this site's storage
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); }
    catch (e) { return say(micRefusal(e, { secure, ios, standalone: installed() })); }
    try { rec = new MediaRecorder(stream, { mimeType: format.type, audioBitsPerSecond: BITRATE }); }
    catch { try { rec = new MediaRecorder(stream); } catch (e) { letGo(); return say('The recorder would not start' + (e?.message ? ': ' + e.message : '.')); } }
    try { audio = new AudioContext(); meter = audio.createAnalyser(); meter.fftSize = 512; audio.createMediaStreamSource(stream).connect(meter); } catch { meter = null; }
    rec.ondataavailable = (e) => { if (e.data?.size) { chunks.push(e.data); bytes += e.data.size; } };
    rec.onstop = async () => {
      ranFor = elapsed();
      letGo();
      const type = rec.mimeType || format.type;
      made = chunks.length ? new Blob(chunks, { type: type.split(';')[0] }) : null;
      chunks = [];
      rec = null;
      recB.hidden = false; pauseB.hidden = stopB.hidden = true; closeB.hidden = false;
      if (!made) { recB.textContent = 'Record'; return say('Nothing was recorded. ' + (status.textContent.startsWith('Stopped at') ? '' : 'Try again.')); }
      format = { ...format, ext: extFor(type, format) };
      url = URL.createObjectURL(made);
      player.src = url;
      nameIn.value = memoName(new Date(started || Date.now()), format.ext).replace(/\.[^.]+$/, '');
      after.hidden = false;
      recB.hidden = true;
      if (!status.textContent.startsWith('Stopped at')) say(`${clock(ranFor)} recorded (${size(made.size)}). Listen to it, name it, and save it.`);
      if (!card.isConnected) await save();   // the dialog went while recording: kept rather than lost
    };
    // The microphone taken away (a call on a phone, the system, the page sent to the background on an iPhone): stopped, kept.
    for (const t of stream.getTracks()) t.onended = () => { if (rec?.state !== 'inactive') { say('The system took the microphone away: stopped, and what was recorded is kept.'); stopB.click(); } };
    rec.start(1000);   // in pieces of a second, so the size is known as it grows
    started = Date.now();
    ranFor = 0;
    tick = setInterval(draw, 200);
    after.hidden = true;
    recB.hidden = true; closeB.hidden = true; pauseB.hidden = stopB.hidden = false;
    pauseB.textContent = 'Pause';
    say(`Recording: ${why}.`);
  };
  pauseB.onclick = () => {
    if (!rec) return;
    if (rec.state === 'recording') { ranFor = elapsed(); rec.pause(); pauseB.textContent = 'Resume'; say('Paused.'); }
    else if (rec.state === 'paused') { started = Date.now(); rec.resume(); pauseB.textContent = 'Pause'; say(`Recording: ${why}.`); }
  };
  stopB.onclick = () => { if (rec && rec.state !== 'inactive') { if (rec.state === 'recording') ranFor = elapsed(); started ||= Date.now(); rec.stop(); } };
  againB.onclick = () => { after.hidden = true; recB.hidden = false; recB.textContent = 'Record'; recB.click(); };
  dropB.onclick = () => { forget(); after.hidden = true; recB.hidden = false; recB.textContent = 'Record'; measure(); };
  // Saved as any added file is: kept on this device, read back whole (addFiles), and only then said to be saved.
  async function save() {
    if (!made || saving) return;
    saving = true;
    saveB.disabled = true;
    say('Saving on this device…');
    const name = memoName(new Date(started || Date.now()), format.ext, nameIn.value);
    // WebKit: the recorder's Blob is written as bytes, as keepSent does, so it reads back from IndexedDB.
    const file = new File([WEBKIT ? await made.arrayBuffer() : made], name, { type: made.type || 'audio/mp4' });
    const before = net.said;
    const added = await addFiles([file], [], MEMO_DIR);
    saving = false;
    saveB.disabled = false;
    if (!added.length) return say((net.said !== before && net.said) || 'It could not be kept on this device. It is still here: try Save again.');
    const path = added[0], sent = !isPending(path);
    forget();
    const said = sent ? `Saved: “${name}”, kept on this device and sent to the hub.` : `Saved on this device: “${name}” (read back whole from its storage). It is sent to the hub when it is in reach.`;
    if (!card.isConnected) { net.said = said; renderNet(); setTimeout(() => { net.said = ''; renderNet(); }, 8000); return; }
    // Said in the dialog itself (on a phone the line over the file list is out of sight), with where to go next.
    after.hidden = true;
    time.textContent = '';
    level.hidden = true;
    say(said);
    const openB = el('button', 'main', 'Open it'), anotherB = el('button', '', 'Record another');
    openB.onclick = () => { closeGate(); openDoc(path); };
    anotherB.onclick = () => { done.remove(); level.hidden = false; btns.hidden = false; recB.hidden = false; recB.textContent = 'Record'; measure(); };
    const done = el('div', 'memoBtns');
    done.append(openB, anotherB);
    btns.hidden = true;
    const closeAfter = el('button', '', 'Close');
    closeAfter.onclick = close;
    done.append(closeAfter);
    card.append(done);
    openB.focus();
  }
  saveB.onclick = save;
  onEnter(nameIn, save);
}
$('memoBtn').onclick = () => openMemo();

// ---- editing a scan the hub made -------------------------------------------------------------------------------
// A scan this hub made says so in its Info dictionary (makePdf's /Producer, as hex), within its first few KB: looked
// for there, from the copy on this device or with a request for those bytes alone, so nothing else of the file is read
// to offer "edit scan". Remembered for the page's life, by the file's size.
const HUB_SCAN = '/Producer <' + [...'cs-learning hub'].map((c) => c.charCodeAt(0).toString(16).padStart(2, '0')).join('') + '>';
const scanSeen = new Map();   // path -> { size, yes }
async function isHubScan(path) {
  try {
    let head = null, size = null;
    if (onDevice(path)) {
      const rec = await idb.get(isPending(path) ? 'files' : 'docs', keyOf(path));
      if (!rec?.blob) return false;
      size = rec.blob.size;
      if (scanSeen.get(path)?.size === size) return scanSeen.get(path).yes;
      head = await rec.blob.slice(0, 32768).arrayBuffer();
    } else if (net.online) {
      const r = await call(rawUrl(path), { headers: { Range: 'bytes=0-32767' }, quiet: true });
      if (!r.ok) return false;
      size = Number((r.headers.get('Content-Range') || '').split('/')[1]) || null;
      if (size != null && scanSeen.get(path)?.size === size) { r.body?.cancel().catch(() => {}); return scanSeen.get(path).yes; }
      head = await r.arrayBuffer();
    } else return false;
    const yes = new TextDecoder('latin1').decode(head.slice(0, 32768)).includes(HUB_SCAN);
    scanSeen.set(path, { size, yes });
    return yes;
  } catch { return false; }
}
// The file's SHA-256, in hex, as the hub and the document engine give it. Reads the whole file.
async function sha256Of(blob) {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()));
  return [...d].map((b) => b.toString(16).padStart(2, '0')).join('');
}
// "edit scan" and, after an edit here, "undo edit", in a scan's bar.
async function scanButtons(bar, path) {
  if (!(await isHubScan(path)) || !bar.isConnected) return;
  const b = el('button', '', 'edit scan');
  b.title = 'Add pages from the camera or photos, move, take out or turn pages, or change how each is cleaned up. The notes on it move with their pages.';
  b.onclick = () => editScan(path);
  const undo = el('button', '', 'undo edit');
  undo.title = 'Put back this scan as it was before the last edit made on this device, its notes where they were';
  undo.onclick = () => undoScanEdit(path);
  undo.hidden = (await scanBefore())?.path !== path;
  const at = bar.querySelector('[data-keep]');
  if (at) at.before(b, undo); else bar.append(b, undo);
}
async function editScan(path) {
  const name = path.split('/').pop(), say = (t) => { net.said = t; renderNet(); setTimeout(() => { if (net.said === t) { net.said = ''; renderNet(); } }, 15000); };
  if (!net.online && !onDevice(path)) return say(`“${name}” is not on this device, and the hub is out of reach: it can be edited with the hub in reach, or once it is kept here.`);
  showGate('Edit scan', (c) => c.append(el('p', 'sub', `Reading “${name}”…`)), true);
  let blob, scan;
  try {
    blob = await pdfBlob(path);
    if (!blob) throw new Error('it could not be had');
    scan = await (await scanLib()).readScan(blob);
  } catch (e) { closeGate(); return say(`“${name}” could not be opened for editing: ${e?.message || e}.`); }
  if (!gateOpen()) return;   // closed meanwhile
  if (!scan) { closeGate(); return say(`“${name}” is not a scan this hub made, so it cannot be edited as one.`); }
  let base;
  try { base = await sha256Of(blob); } catch (e) { closeGate(); return say(`“${name}” could not be read whole on this device (${e?.name || 'Error'}: ${e?.message || e}).`); }
  openScan([], { path, title: name.replace(/\.pdf$/i, ''), scan, blob, base });
}

// The version of a scan before the last edit made on this device, kept here (one, the last) for "undo edit":
// { path, blob, sha (its SHA-256), after (the edit's), notes: [{ id, fields }] as they were }. Not on the hub: it
// refuses hidden names, and the file is replaced there in one step (upload with replace=1), never removed first.
const scanBeforeKey = () => keyOf('\u0000scan-before');
const scanBefore = () => idb.get('files', scanBeforeKey()).catch(() => null);
// Where a note on a scan's page is, from its engine anchor: the page (from 0), or null for none (taken out).
const anchorPage = (a) => { const m = /^p(\d+)$/.exec(a?.unit || ''); return m ? +m[1] - 1 : a?.unit === 'removed' ? null : Number.isInteger(a?.unitIndex) ? a.unitIndex : null; };
// An edited scan saved: kept here and waiting to be sent in place of the hub's (or sent at once), its notes moved to
// their pages' new places, sent after it. `from[i]` is the old page the new page i was made from (null: a new one);
// `reread` the old pages whose words were read again or dropped (turned, or recognition switched): their notes keep
// their words and are found again on the page by the engine (resolve), or said lost. True, or why it was not saved.
async function saveScanEdit(edit, file, from, reread) {
  let sha;
  try { sha = await sha256Of(file); } catch (e) { return `it could not be read back on this device (${e?.name || 'Error'}: ${e?.message || e})`; }
  const moves = [];
  for (const n of notes.filter((x) => x.doc === edit.path && x.mg?.anchor)) {
    const a = n.mg.anchor, old = anchorPage(a);
    if (old == null) continue;   // on a page taken out before: stays so
    const now = from.indexOf(old);
    const fields = now < 0
      ? { mg: { doc: sha, anchor: { ...a, unit: 'removed', unitIndex: 999999 } }, headingText: `page ${old + 1}, taken out of this scan` }
      : { mg: { doc: sha, anchor: reread.has(old) ? { ...a, unit: `p${now + 1}`, unitIndex: now, rects: [] } : { ...a, unit: `p${now + 1}`, unitIndex: now } }, headingText: `page ${now + 1}` };
    moves.push({ id: n.id, fields, before: { mg: n.mg, headingText: n.headingText } });
  }
  // The version before, for "undo edit": not having room for it does not stop the edit, and is said.
  let undoSaid = '';
  const prev = { key: scanBeforeKey(), root: config.root, path: edit.path, blob: edit.blob, sha: edit.base, after: sha, notes: moves.map((m) => ({ id: m.id, fields: m.before })) };
  if (!(await idb.put('files', prev)) || !(await idb.readable('files', prev.key, { size: edit.blob.size }))) { await idb.del('files', prev.key); undoSaid = ' (there was no room to keep the version before, so it cannot be undone)'; }
  const r = await replaceScan(edit.path, file, sha, edit.base, moves);
  if (r !== true) { await idb.del('files', prev.key); return r; }
  if (undoSaid) { net.said = `The changes to “${edit.path.split('/').pop()}” were saved${undoSaid}.`; renderNet(); }
  return true;
}
// The scan as it was before the last edit made here, put back as an edit is saved, its notes put back where they were.
async function undoScanEdit(path) {
  const rec = await scanBefore(), name = path.split('/').pop();
  if (!rec?.blob || rec.path !== path) return;
  const moves = (rec.notes || []).filter((m) => notes.some((n) => n.id === m.id)).map((m) => ({ id: m.id, fields: m.fields, before: null }));
  const r = await replaceScan(path, rec.blob, rec.sha, rec.after, moves);
  if (r === true) await idb.del('files', rec.key);
  net.said = r === true ? `“${name}” is back as it was before the last edit, its notes where they were.` : `“${name}” could not be put back: ${r}.`;
  renderNet();
  setTimeout(() => { net.said = ''; renderNet(); }, 15000);
}
// A scan's new version, kept on this device and waiting to be sent in place of the hub's (`base`: the SHA-256 of the
// version this was made from), with the note moves after it in the outbox, so the hub has the file before the notes
// that point into it. If an earlier version of this edit waits still, this takes its place (the hub's is still the base).
async function replaceScan(path, blob, sha, base, moves) {
  const key = keyOf(path);
  const room = await roomLeft();
  if (room != null && blob.size > room) { noteRefusal(new DOMException('no room', 'QuotaExceededError'), path); return `there is no room on this device for it (${mb(blob.size)}; the browser reports ${mb(Math.max(0, room))} left)`; }
  if (!(await idb.put('files', { key, root: config.root, path, blob }))) { const e = idb.refused; return noteRefusal(e, path) ? 'there is no room on this device for it' : `this device would not keep it${e?.message ? ': ' + e.message : ''}`; }
  if (!(await idb.readable('files', key, { size: blob.size }))) return 'it did not read back whole from this device\'s storage';
  askDurable();
  const waiting = outbox.find((op) => op.kind === 'file' && op.path === path);
  if (waiting) {
    waiting.sha = sha;
    const had = new Set((waiting.notesBefore || []).map((x) => x.id));
    if (waiting.replace) waiting.notesBefore = [...(waiting.notesBefore || []), ...moves.filter((m) => m.before && !had.has(m.id)).map((m) => ({ id: m.id, fields: m.before }))];
  } else outbox.push({ kind: 'file', path, replace: true, base, sha, notesBefore: moves.filter((m) => m.before).map((m) => ({ id: m.id, fields: m.before })) });
  if (!isPending(path)) pendingFiles.push({ path });
  for (const m of moves) {
    const n = notes.find((x) => x.id === m.id);
    if (n) Object.assign(n, m.fields);
    outbox.push({ kind: 'set', id: m.id, fields: m.fields, at: stamp(), scan: path });
  }
  // What was known of the old file goes: its size and print, any address made for it, whether it is a scan.
  store.set('mgPrints:' + config.root, { ...mgPrints(), [path]: { size: blob.size, print: sha } });
  scanSeen.delete(path);
  if (blobUrls.has(path)) { URL.revokeObjectURL(blobUrls.get(path)); blobUrls.delete(path); }
  if (remoteBlobs.has(path)) { URL.revokeObjectURL(remoteBlobs.get(path)); remoteBlobs.delete(path); }
  saveLocal();
  renderNotes();
  renderTree();
  renderNet();
  for (const [i, pane] of state.panes.entries()) if (pane.active === path) showDoc(i);
  flush();
  return true;
}
// Sending an edited scan in place of the hub's (flush). The hub's file is replaced only if it is still the version the
// edit was made from: if it is already this one, the earlier answer was lost on the way; if it is gone, this is sent as
// new; if another device changed it meanwhile, the hub's is left as it is, with its notes, and this one is sent beside
// it as "name 2.pdf", the note moves made for it put back as they were. Throws when out of reach.
async function sendReplace(op, blob) {
  const r0 = await call('/api/sha256?path=' + encodeURIComponent(op.path));
  if (r0.status === 404) { op.replace = false; return sendFile(op, blob); }
  if (!r0.ok) return r0;
  const { sha256 } = await r0.json();
  if (sha256 === op.sha) return new Response('{"saved":true}', { status: 200, headers: { 'Content-Type': 'application/json' } });
  if (sha256 === op.base) return call('/api/upload?path=' + encodeURIComponent(op.path) + '&replace=1', { method: 'POST', body: blob });
  const was = op.path, name = op.path.split('/').pop(), folder = op.path.split('/').slice(0, -1).join('/');
  for (const b of op.notesBefore || []) { const n = notes.find((x) => x.id === b.id); if (n) Object.assign(n, b.fields); }
  outbox = outbox.filter((o) => !(o.kind === 'set' && o.scan === op.path));
  const taken = new Set([...allDocs.map((d) => d.path), ...pendingFiles.map((x) => x.path)]);
  let to = op.path;
  for (let n = 2; taken.has(to); n++) to = (folder ? folder + '/' : '') + name.replace(/(\.[^.]*)?$/, ` ${n}$1`);
  if (!(await renamePending(op.path, to, false))) return new Response(JSON.stringify({ error: `“${name}” was changed on the hub meanwhile, and this edit could not be given another name on this device` }), { status: 507, headers: { 'Content-Type': 'application/json' } });
  op.replace = false;
  op.notesBefore = [];
  if ((await scanBefore())?.path === was) await idb.del('files', scanBeforeKey());
  net.said = `“${name}” was changed on the hub by another device since it was edited here: the hub's is left as it is, with its notes, and this edit is sent beside it as “${to.split('/').pop()}”, without notes.`;
  setTimeout(() => { net.said = ''; renderNet(); }, 20000);
  saveLocal();
  renderNotes();
  return sendFile(op, blob);
}
const sideEl = $('side');
// Files and folders are dropped on the sidebar; with search to get around, which has none, on the search (which a drag
// of files over the reader opens: see the search's own section).
function dropTarget(box) {
  box.addEventListener('dragover', (e) => { if (e.dataTransfer?.types.includes('Files')) { e.preventDefault(); box.classList.add('drop'); } });
  box.addEventListener('dragleave', () => box.classList.remove('drop'));
  box.addEventListener('drop', async (e) => {
    if (!e.dataTransfer?.files.length) return;
    e.preventDefault();
    box.classList.remove('drop');
    const loose = [...e.dataTransfer.files], inFolders = await droppedFolders(e.dataTransfer);   // read at once: what was dropped cannot be asked about later
    if (inFolders?.length) offerUpload(inFolders); else if (!inFolders) addOrScan(loose);
  });
}
dropTarget(sideEl);

// ---- file browser -----------------------------------------------------------
let serverDocs = [];

// ---- folder locks ---------------------------------------------------------------------
// A folder can be locked: the reader then shows nothing of it until its
// password is typed, and asks again each time the reader is opened (and after
// ten minutes in the background). The list of locked folders, with a salted
// hash to check the password against, is part of the workspace's settings,
// so every device sees the same locks and they hold without the server too.
// A lock with no hash yet is one whose password is given on first open.
//
// There is one password for all of them. The first folder locked chooses it;
// every folder locked after that is given the same salt and hash, after the
// password has been typed to show it is known. Typing it opens the folder it
// was typed for and no other: each locked folder is opened by itself. (Folders
// locked before this, each with a password of its own, keep theirs until their
// lock is removed and set again.)
//
// This is a lock on the reader, not on the files: they are stored as they
// are, and removing the folder and uploading it again takes the lock off.
let allDocs = [];                 // everything the server lists; `docs` is what may be shown
const unlocked = new Set();       // folders opened with their password, until the page is closed
const locks = () => config.locks || {};
// The outermost locked folder that still stands between the reader and this path.
const gateOf = (path) => Object.keys(locks()).filter((f) => path.startsWith(f + '/') && !unlocked.has(f)).sort((a, b) => a.length - b.length)[0] || null;
const frontOf = (folder) => folder + '/FRONTPAGE.md';
const INBOX = 'inbox';   // the folder added files go to
const CONSOLE = 'devbox:console';   // the console's page (no file: see showConsole), listed first in the Code section
// What each folder holds of its own: { shots, songs, other } (see applyLocks).
let holds = new Map();
// A folder's front page is its gallery and music page too: the tile it opens on.
const frontTile = (folder) => { const h = holds.get(folder) || {}, shelf = shelfUnder(folder); return shelf ? shelf.kind : h.shots && h.songs ? 'all' : h.shots ? 'media' : h.songs ? 'music' : null; };   // a shelf's page opens on its books
// The line in the file list that stands for a folder's sound files.
const musicLine = (folder) => (docOf(frontOf(folder)) ? frontOf(folder) : docOf(musicOf(folder)) ? musicOf(folder) : folder + '/');
// A folder's cover: a picture named "cover" in it. It is not a file of the folder anywhere (not in the list, a
// gallery or a count, and it does not make the folder one of pictures): it is shown on the folder's page, beside
// the title (see addCover).
const isCover = (path) => /\/cover\.(jpe?g|png|webp|gif)$/i.test(path) && !isBookPage(path);
let covers = new Map();   // folder -> the path of its cover
// ---- what a folder is, to whoever is looking for something in it ----
// A folder of things to look at, listen to or read is not opened out in the file list: it is one line, and its
// page shows what is in it. unitOf says which of three such a folder is, or null for one that opens out as before
// (notes, source, a mix with documents):
//   one    one thing and nothing else: a file (its front page apart), or a book
//   shelf  two or more things and no folder among them, each a book, a PDF, a picture, a video or a sound file
//          (an album; the same book as an .epub and as a PDF)
//   set    folders, each of them one of these three (an artist's albums, an author's books, a year of pictures),
//          with or without such files of its own beside them; never a folder of notes
// A folder holding nothing but one folder (front pages apart) is whatever that folder is, and so on down. `folder`
// is where the things are; `page` is what the line opens: the first front page on the way down, else a page made
// for it (the folder's path ending in "/", or an album's music page). `kind` is the tile that page opens on.
let ones = new Map();     // folder -> { path } or { book }: the one thing right inside it
let tally = new Map();    // folder -> what is right inside it: { files, books, kids (the folders) }
// Every book (an .epub, known only by its pages: "a/b.epub/OEBPS/ch1.xhtml" is a page of "a/b.epub"), wherever it is, the top
// of the workspace too, which the tally leaves out. A book's own path is no document and no folder of the tally, so what
// asks whether a target "is there" asks this (targetThere; REVIEW.md 115).
let bookSet = new Set();
// A path as the hub lists it: one that differs only in how an accent is written (é as one character or as e and a
// combining mark: a Mac writes the second, and what is typed or kept elsewhere the first) stands for the file listed.
let realIdx = null;
function realPath(path) {
  if (!path || docMap.has(path) || tally.has(path) || bookSet.has(path)) return path;
  const n = path.normalize('NFC');
  if (!realIdx) {
    realIdx = new Map();
    for (const k of [...docMap.keys(), ...tally.keys(), ...bookSet]) { const q = k.normalize('NFC'); if (!realIdx.has(q)) realIdx.set(q, k); }
  }
  return realIdx.get(n) ?? path;
}
let units = new Map();    // folder -> what unitOf found; forgotten when the list of files changes
function unitOf(f) {
  if (units.has(f)) return units.get(f);
  let u = null, page = null, at = f;
  for (;;) {
    if (docOf(frontOf(at))) page ||= frontOf(at);
    const t = tally.get(at);
    if (!t) break;
    if (ones.has(at)) { u = { type: 'one', folder: at, ...ones.get(at) }; break; }
    const own = t.files.length + t.books.size;
    if (!own && t.kids.size === 1) { [at] = t.kids; continue; }
    if (!t.files.every((p) => isMedia(p) || isPdf(p))) break;
    const books = t.books.size || t.files.some(isPdf), songs = t.files.some(isAudio), shots = t.files.some((p) => isImage(p) || isVideo(p));
    const kind = books ? (songs || shots ? 'all' : 'docs') : songs ? (shots ? 'all' : 'music') : shots ? 'media' : null;
    if (!t.kids.size) { if (own >= 2) u = { type: 'shelf', folder: at, count: own, kind }; break; }
    if (kindOf(at) === 'notes') break;
    const kids = [...t.kids].map((path) => ({ path, unit: unitOf(path) }));
    if (kids.every((k) => k.unit)) u = { type: 'set', folder: at, kids, own, kind };
    break;
  }
  if (u) u.page = page || (u.type === 'shelf' && u.kind === 'music' ? musicOf(u.folder) : u.folder + '/');
  units.set(f, u);
  return u;
}
const oneUnder = (f) => { const u = unitOf(f); return u?.type === 'one' ? u : null; };
const shelfUnder = (f) => { const u = unitOf(f); return u?.type === 'shelf' ? u : null; };
// The name such a folder goes by, in the list and on its page: its own, with before it those of the folders that
// hold nothing but it ("outer / inner"; once, if the two are the same).
function lineName(f) {
  let top = f;
  for (let p = folderOf(top); p; p = folderOf(top)) { const t = tally.get(p); if (!t || t.files.length || t.books.size || t.kids.size !== 1) break; top = p; }
  const from = f.split('/').length - f.slice(top.length - top.split('/').pop().length).split('/').length;
  return f.split('/').map((_, i, all) => givenName(all.slice(0, i + 1).join('/'))).slice(from).filter((n, i, all) => n !== all[i - 1]).join(' / ');
}
// The page that stands for a folder: its front page, else the one made for it. null for a folder that has neither.
const pageOf = (folder) => { const page = docOf(frontOf(folder)) ? frontOf(folder) : unitOf(folder)?.page || folder + '/'; return docOf(page) ? page : null; };
function applyLocks() {
  covers = new Map();
  docs = allDocs.filter((d) => {
    const g = gateOf(d.path);
    if (g) return d.path === frontOf(g);
    if (isCover(d.path)) { covers.set(folderOf(d.path), d.path); return false; }
    return true;
  });
  if (config.frontMade && !docs.some((d) => d.path === HOME_PAGE)) docs.unshift({ path: HOME_PAGE, group: '', title: config.title, side: false, front: true, made: true });
  // A locked folder is reached through its front page; one without gets a stand-in to carry the lock screen.
  for (const f of Object.keys(locks())) {
    if (gateOf(frontOf(f)) === f && !docs.some((d) => d.path === frontOf(f)) && allDocs.some((d) => d.path.startsWith(f + '/')))
      docs.push({ path: frontOf(f), group: f, title: f.split('/').pop(), side: false, front: false });
  }
  nameAlike(docs);
  docMap = new Map(docs.map((d) => [d.path, d]));
  countKinds();
  // A folder with pictures or videos of its own has a gallery: a page that is
  // no file (its path is the folder's, ending in "/"), opened from the folder's
  // line in the list. It can be looked up and opened; it is not in the list of files.
  // A folder with sound files of its own has a music page the same way (see musicOf).
  holds = new Map();
  for (const d of docs) {
    const f = folderOf(d.path);
    if (!f || isBookPage(d.path)) continue;
    const h = holds.get(f) || holds.set(f, {}).get(f);
    if (isAudio(d.path)) h.songs = true; else if (isMedia(d.path)) h.shots = true; else if (!isFront(d.path)) h.other = true;
    for (let up = folderOf(f); up; up = folderOf(up)) (holds.get(up) || holds.set(up, {}).get(up)).other = true;   // a folder inside counts as something else
  }
  ones = new Map();
  tally = new Map();
  bookSet = new Set();
  realIdx = null;
  units = new Map();
  folderCovers = new Map();
  collCovers = new Map();
  const inside = (f) => tally.get(f) || tally.set(f, { files: [], books: new Set(), kids: new Set() }).get(f);
  for (const d of docs) {
    const at = d.path.search(/\.epub\//i), item = at >= 0 ? d.path.slice(0, at + 5) : d.path, f = folderOf(item);
    if (at >= 0) bookSet.add(item);
    if (!f) continue;
    if (at >= 0) inside(f).books.add(item); else if (!isFront(d.path)) inside(f).files.push(d.path);
    for (let kid = f, up = folderOf(f); up; kid = up, up = folderOf(up)) inside(up).kids.add(kid);
  }
  for (const [f, t] of tally) {
    if (t.kids.size || gateOf(frontOf(f))) continue;
    if (t.files.length === 1 && !t.books.size) ones.set(f, { path: t.files[0] });
    else if (!t.files.length && t.books.size === 1) ones.set(f, { book: [...t.books][0] });
  }
  for (const f of ones.keys()) docMap.set(f + '/', { path: f + '/', title: f.split('/').pop(), gallery: 'one', side: false, front: false });
  for (const [f, h] of holds) {
    // A folder of pictures and music and nothing else has the one page, opened on everything.
    if (h.shots && !docMap.has(f + '/')) docMap.set(f + '/', { path: f + '/', title: f.split('/').pop(), gallery: h.songs && !h.other ? 'all' : 'media', side: false, front: false });
    if (h.songs && !docMap.has(musicOf(f))) docMap.set(musicOf(f), { path: musicOf(f), title: f.split('/').pop() + ' (music)', gallery: 'music', side: false, front: false });
  }
  // A folder with books of its own has such a page too, opened on them (a shelf's line opens it: see shelfUnder).
  for (const [f, t] of tally) {
    if (docMap.has(f + '/') || gateOf(frontOf(f)) || !(t.books.size || t.files.some(isPdf))) continue;
    docMap.set(f + '/', { path: f + '/', title: f.split('/').pop(), gallery: t.files.some(isMedia) ? 'all' : 'docs', side: false, front: false });
  }
  // A set has a page as well (see unitOf); and each of these pages goes by the name its line has in the list.
  for (const f of tally.keys()) { const u = unitOf(f); if (u?.type === 'set' && !docMap.has(u.folder + '/')) docMap.set(u.folder + '/', { path: u.folder + '/', title: '', gallery: 'set', side: false, front: false }); }
  // And so has every other folder: a page that shows the folders in it as cards and lists its own files (see
  // folderBody). The file list opens such a folder out; this page is the way into it from a card, from the pages
  // above it, and on a phone, where the list is out of sight.
  for (const f of tally.keys()) if (!docMap.has(f + '/') && !gateOf(frontOf(f))) docMap.set(f + '/', { path: f + '/', title: '', gallery: 'folder', side: false, front: false });
  for (const d of docMap.values()) if (d.gallery && d.path.endsWith('/')) d.title = lineName(d.path.slice(0, -1));
  // The inbox (where "add files" puts things) always has its page, with or without anything in it yet: everything in it, the latest first (see inboxBody).
  if (!gateOf(frontOf(INBOX))) docMap.set(INBOX + '/', { path: INBOX + '/', title: 'Inbox', gallery: 'inbox', side: false, front: false });
  // The console likewise: a page that is no file, always there (see showConsole).
  docMap.set(CONSOLE, { path: CONSOLE, title: 'Console', gallery: 'console', side: false, front: false });
  // Each collection's page (see collectionBody).
  for (const c of collections) docMap.set(collPath(c.id), { path: collPath(c.id), title: c.name, gallery: 'collection', side: false, front: false });
  // Each sheet's page (see sheetBody).
  for (const x of sheets) docMap.set(sheetPath(x.id), { path: sheetPath(x.id), title: x.name, gallery: 'sheet', side: false, front: false });
  fileTagIdx = tagIdx = null;   // the tags files give themselves are the list's (see fileTagged), so before the tags' pages
  registerTags();
  collMembers = new Map();
  alikeIdx = null;
}
// After a lock is opened, closed, set or removed: redraw everything that could show the folder.
async function locksChanged() {
  applyLocks();
  if (music.path && !docOf(music.path)) { endFade(); player.pause(); player.removeAttribute('src'); music.path = null; }
  if (bg && !docOf(bg.path)) stopVideo();
  state.panes.forEach((p, i) => {
    p.tabs = p.tabs.filter(docOf);
    if (!p.tabs.includes(p.active)) p.active = p.tabs[0] || null;
    if (!p.tabs.length && i === 0 && config.front) { p.tabs = [config.front]; p.active = config.front; }
  });
  renderTree();
  renderNet();
  renderPlayers();
  for (let i = 0; i < views.length; i++) { renderTabs(i); await showDoc(i); }
  chrome();
}
async function saveLocks(next) {
  config = ours(await api('/api/config', 'PUT', { locks: next }));
  store.set(configSlot(), config);
}
async function lockHash(password, salt) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password.normalize('NFKC')), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: Uint8Array.from(atob(salt), (c) => c.charCodeAt(0)), iterations: 100000 }, key, 256);
  return btoa(String.fromCharCode(...new Uint8Array(bits)));
}
// The password form: to open a locked folder, or to choose the password of one that has none yet.
function lockForm(box, folder, done) {
  const lock = locks()[folder], fresh = !lock?.hash;
  const shared = Object.values(locks()).find((l) => l.hash), choose = fresh && !shared;   // the one password, if a folder has it already
  if (!globalThis.crypto?.subtle) {
    // The browser keeps the cryptography a lock needs for encrypted pages (and localhost).
    const p = el('p', 'say', 'Folder locks need an encrypted connection. ');
    if (config.address) {
      const a = el('a', '', 'Open this hub at ' + config.address);
      a.href = config.address + '/';
      p.append(a, ' (the first time on this device, trust it at ', Object.assign(el('a', '', '/trust'), { href: '/trust' }), ').');
    } else p.append('Open the reader over https://, or on the hub\'s own computer at localhost.');
    box.append(p);
    return;
  }
  const [w1, p1] = field(choose ? 'New password' : 'Password', 'password'), say = el('p', 'say');
  box.append(el('p', '', choose ? 'Choose a password. It is the one password for every locked folder, and is asked for each time the reader is opened.' : fresh ? 'Locked folders share one password. Type it to lock this folder with it.' : 'This folder is locked. Type the password to see what is in it.'), w1);
  let p2 = null;
  if (choose) {
    const [w2, again] = field('The same again', 'password');
    p2 = again;
    p1.autocomplete = p2.autocomplete = 'new-password';
    box.append(w2);
  }
  const go = el('button', 'main', choose ? 'Set password' : fresh ? 'Lock' : 'Unlock');
  const run = async () => {
    say.textContent = '';
    if (!p1.value || go.disabled) return;
    if (choose && p1.value !== p2.value) { say.textContent = 'The two do not match.'; return; }
    go.disabled = true;
    // What the typed password is checked against: this folder's own, or the shared one it is about to be given.
    const known = fresh ? shared : lock;
    let mine = known;
    if (choose) {
      const salt = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))));
      mine = { salt, hash: await lockHash(p1.value, salt) };
    } else if ((await lockHash(p1.value, known.salt)) !== known.hash) {
      go.disabled = false;
      say.textContent = 'That is not the password.';
      p1.select();
      return;
    }
    if (fresh) {
      // This folder, and any other still waiting for a password, take the one password.
      const next = { ...locks(), [folder]: { salt: mine.salt, hash: mine.hash } };
      for (const f of Object.keys(next)) if (!next[f].hash) next[f] = { salt: mine.salt, hash: mine.hash };
      try { await saveLocks(next); }
      catch (e) { go.disabled = false; say.textContent = e.offline ? 'The server is not reachable. A folder can only be locked while connected.' : e.message; return; }
    }
    // The password has been typed for this folder: this one is open. The others stay locked, the same password or not, until each is opened itself.
    unlocked.add(folder);
    done();
  };
  go.onclick = run;
  onEnter(p1, run);
  if (p2) onEnter(p2, run);
  box.append(go, say);
}
// In place of anything inside a locked folder.
function showLock(pane, folder) {
  const v = views[pane], box = el('div', 'lockbox');
  box.append(el('h2', '', `“${folder.split('/').pop()}” is locked`));
  lockForm(box, folder, locksChanged);
  const rm = el('button', 'link', 'Remove this folder from the workspace…');
  rm.onclick = () => removeFolder(folder);
  if (!servedFolder(folder)) box.append(rm);
  v.bar.style.width = '0%';
  v.body.replaceChildren(box);
}
// What can be done with a folder as a whole, under its page (its front page, or the one made for it: a gallery,
// a music page, a page of cards): bring it up to date, lock it, take it out of the workspace.
// "add to a collection…" on a folder's page: the folder as a whole, a reference (see collections).
function putInColl(folder) {
  const b = el('button', '', 'add to a collection…');
  b.title = 'Put this folder in one of your collections, or a new one. It stays where it is on the hub';
  b.onclick = () => chooseCollection([encPath(folder) + '/'], (c) => openDoc(collPath(c.id)));
  return b;
}
function folderActs(folder) {
  // A folder served where it is is the computer's own, read-only here: only its lock, and (on that computer) a way to stop showing it.
  const served = servedFolder(folder);
  if (served) {
    const out = [el('span', 'sub', served === folder ? 'Shown from this computer, where it is: read-only here. ' : `Inside \u201c${served}\u201d, shown from this computer where it is: read-only here. `), ...lockButtons(folder)];
    if (canServe() && served === folder) { const b = el('button', '', 'stop showing it…'); b.onclick = showServed; out.push(b); }
    out.push(putInColl(folder));
    return out;
  }
  const rm = el('button', '', 'remove folder…');
  rm.title = 'Take this folder and everything in it out of the workspace';
  rm.onclick = () => removeFolder(folder);
  const up = el('button', '', 'update…');
  up.title = 'Bring in what is new or changed in this folder on this device since it was uploaded. Only those files are sent.';
  up.onclick = () => updateFolder(folder);
  return [up, putInColl(folder), ...lockButtons(folder), rm];
}
// "lock now" once more, under the title of a page of a locked folder that is open: the one among the buttons at the
// foot of the page is a long way down a full folder. The folder that is locked may be one further out than the page's own.
function addLockTop(article, folder) {
  const f = Object.keys(locks()).filter((x) => (folder + '/').startsWith(x + '/') && unlocked.has(x)).sort((a, b) => a.length - b.length)[0];
  const h1 = article.querySelector('h1');
  if (!f || !h1) return;
  const box = el('div', 'lockTop'), b = el('button', '', f === folder ? 'lock now' : `lock \u201c${f.split('/').pop()}\u201d now`);
  b.title = 'Hide this folder again until its password is typed';
  b.onclick = () => { unlocked.delete(f); locksChanged(); };
  box.append(b);
  h1.after(box);
}
// Lock controls on a folder's front page (the folder is open, or not locked).
function lockButtons(folder) {
  const out = [];
  if (!locks()[folder]) {
    const b = el('button', '', 'lock…');
    b.title = 'Ask for a password before this folder is shown';
    b.onclick = () => showGate(`Lock “${folder.split('/').pop()}”`, (card) => lockForm(card, folder, () => { closeGate(); locksChanged(); }), true);
    out.push(b);
  } else {
    const now = el('button', '', 'lock now'), off = el('button', '', 'remove lock');
    now.title = 'Hide this folder again until its password is typed';
    now.onclick = () => { unlocked.delete(folder); locksChanged(); };
    off.onclick = async () => { const { [folder]: gone, ...rest } = locks(); await saveLocks(rest); locksChanged(); };
    out.push(now, off);
  }
  return out;
}
// Take a folder out of the workspace, after asking.
function removeFolder(folder) {
  const inside = allDocs.filter((d) => d.path.startsWith(folder + '/')).length;
  showGate(`Remove “${folder.split('/').pop()}”?`, (card) => {
    const say = el('p', 'say'), go = el('button', 'main', 'Remove the folder'), no = el('button', 'link', 'Cancel');
    card.append(el('p', '', `The folder and the ${inside} file${inside === 1 ? '' : 's'} in it are taken out of this workspace, on the server and for every device. The hub keeps it aside for seven days (less if the room is needed for something new), and it can be put back from the settings, under “removed folders…”.`),
      el('p', 'sub', 'Files on your own computer are not touched: a folder you uploaded can be uploaded again.'), go, no, say);
    no.onclick = closeGate;
    go.onclick = async () => {
      go.disabled = true;
      let done;
      try { done = await api('/api/folder?path=' + encodeURIComponent(folder), 'DELETE'); }
      catch (e) { go.disabled = false; say.textContent = e.offline ? 'The server is not reachable. A folder can only be removed while connected.' : e.message; return; }
      for (const d of allDocs) if (d.path.startsWith(folder + '/') && kept.has(d.path)) await dropCopy(d.path);
      queue = queue.filter((p) => !p.startsWith(folder + '/'));
      unshuffled = unshuffled.filter((p) => !p.startsWith(folder + '/'));
      saveQueue();
      closeGate();
      await loadConfig();
      await loadDocs();
      await locksChanged();
      if (done?.undo) showGate(`“${folder.split('/').pop()}” was removed`, (card) => {
        const back = el('button', '', 'Put it back'), ok = el('button', 'main', 'OK'), why = el('p', 'say');
        card.append(el('p', 'sub', 'Kept aside on the hub for seven days; “removed folders…” in the settings puts it back later too.'), ok, back, why);
        ok.onclick = closeGate;
        back.onclick = async () => {
          back.disabled = true;
          try { await putBack(done.undo); closeGate(); if (docOf(frontOf(folder))) openDoc(frontOf(folder)); }
          catch (e) { back.disabled = false; why.textContent = e.message; }
        };
        ok.focus();
      }, true);
    };
  }, true);
}
// A removed folder, put back where it was, with its lock (see /api/folder/restore).
async function putBack(undo) {
  const done = await api('/api/folder/restore', 'POST', { undo });
  await loadConfig();
  await loadDocs();
  await locksChanged();
  return done.restored;
}
// Folders removed from this workspace that the hub still keeps aside, newest first: each can be put back, or let go
// for good now (to free the room at once). A folder that was locked is not named.
async function showRemoved() {
  let list = null, why = '';
  const size = (n) => (n < 1 << 20 ? Math.max(1, Math.round(n / 1024)) + ' KB' : mb(n));
  const fill = (card) => {
    card.append(el('p', 'sub', 'A folder removed from this workspace is kept aside on the hub for seven days, or less when the room is needed for something new. Put back, it is where it was, with its lock; notes on it were never removed.'));
    if (why) return card.append(el('p', 'say', why));
    if (!list) return card.append(el('p', 'sub', 'Asking the hub…'));
    if (!list.length) return card.append(el('p', '', 'Nothing removed is kept now.'));
    for (const r of [...list].reverse()) {
      const row = el('div', 'dev space'), name = el('span', '', r.locked ? 'A locked folder' : r.from.split('/').pop());
      if (!r.locked) name.title = r.from;
      const back = el('button', '', 'put back'), drop = el('button', '', 'let go');
      back.title = 'Put it back where it was';
      drop.title = 'Delete it for good now, to free its room on the hub';
      back.onclick = async () => {
        back.disabled = drop.disabled = true;
        try { await putBack(r.undo); list = list.filter((x) => x !== r); }
        catch (e) { why = e.message; }
        redraw();
      };
      drop.onclick = async () => {
        if (drop.dataset.sure !== '1') { drop.dataset.sure = '1'; drop.textContent = 'delete for good?'; drop.classList.add('sure'); return; }
        back.disabled = drop.disabled = true;
        try { await api('/api/removed?undo=' + encodeURIComponent(r.undo), 'DELETE'); list = list.filter((x) => x !== r); }
        catch (e) { why = e.message; }
        redraw();
      };
      const parent = r.locked ? '' : r.from.split('/').slice(0, -1).join(' / ');
      row.append(name, el('small', '', (parent ? parent + ' · ' : '') + ago(Date.parse(r.at))), el('small', 'size', size(r.size)), back, drop);
      card.append(row);
    }
  };
  const redraw = () => showGate('Removed folders', fill, true);
  redraw();
  try { list = await api('/api/removed'); } catch (e) { why = e.offline ? 'The hub is not reachable: removed folders can be seen and put back only while it is.' : e.message; }
  if (!gate.hidden && gate.querySelector('h2')?.textContent === 'Removed folders') redraw();
}
async function loadDocs(asked = null) {   // `asked`: the list, already on its way (the start asks for it with the settings)
  try { serverDocs = (asked && await asked) || await api('/api/docs'); store.set('docs:' + config.root, serverDocs); }
  catch { serverDocs = store.get('docs:' + config.root) || serverDocs; }
  // Files added on this device and not yet sent appear in the list too.
  const waiting = pendingFiles.filter((f) => !serverDocs.some((d) => d.path === f.path))
    .map((f) => ({ path: f.path, group: f.path.split('/').slice(0, -1).join('/'), title: f.path.split('/').pop(), side: false, front: false }));
  allDocs = serverDocs.concat(waiting);
  learnGivenNames();
  applyLocks();
  renderTree();
  renderNet();
  renderPlayers();
  pinFront();   // behind the list: the front page's copy, if this device has none yet
}

// ---- only what is on this device ---------------------------------------------------------
// One switch (in the settings, beside the counts) narrows every list to what
// is kept here: the file list, the playlist and the front-page lists. A line
// above the file list says so while it is on, and turns it off.
const inView = (d) => (!view.onlyKept || d.front || kept.has(d.path) || isPending(d.path)) && (d.front || asideShown.on || !putAway(d.path));
// ---- put away: out of the library for a while, on this device alone ----------------------------------------------
// A file, a book or a folder put away leaves every list, the library, the search's results and the inbox on this device
// (`state.aside`, this device's, like the pins), but stays on the hub, in its collections and on every other device,
// and its copies stay here unless the panel is told otherwise. "Put away" in the settings, and under the collections,
// lists it all, to bring back one or all, or to remove the copies too. Not the hub's "remove folder…" (for every
// device, seven days): this is a view, undone in one press.
let asideFiles = new Set(), asideDirs = [];   // from state.aside, for inView: one lookup and a few prefixes
function learnAside() {
  asideFiles = new Set(); asideDirs = [];
  for (const a of state.aside || []) { if (a.target.endsWith('/')) asideDirs.push(a.target); else asideFiles.add(a.target); }
}
const putAway = (path) => !!path && (asideFiles.has(path) || asideDirs.some((d) => path.startsWith(d)));
const asideShown = { on: false };   // "show them" in the search or the inbox, until the box is cleared or the page left
function putAside(targets) {
  const now = Date.now(), list = [...(state.aside || [])];
  for (const t of targets) if (t && !list.some((a) => a.target === t)) list.push({ target: t, ts: now });
  state.aside = list;
  asideChanged();
}
function bringBack(target) { state.aside = (state.aside || []).filter((a) => a.target !== target); asideChanged(); }
function asideChanged() {
  save();
  learnAside();
  renderTree();
  renderNet();
  renderPlayers();
  for (let i = 0; i < views.length; i++) { const p = state.panes[i]?.active; if (isFront(p || '') || docOf(p)?.gallery) showDoc(i, null, true); }
  if (finding) drawFound();
  if (!$('seekNow')?.hidden) drawNow();
}
// What a put-away target is called: a file by its title, a folder by its name, a book by its own.
const asideLabel = (t) => (t.endsWith('/') ? lineName(t.slice(0, -1)) : docOf(t) ? (isBinary(t) ? showName(t) : titleOf(docOf(t))) : tally.has(t) || bookSet.has(t) ? givenName(t) : t.split('/').pop());
// The panel: everything put away on this device, the latest first.
function showAside() {
  showGate('Put away on this device', (card) => {
    const list = [...(state.aside || [])].sort((a, b) => b.ts - a.ts), box = el('div', 'listing');
    card.append(el('p', 'sub', 'Out of the lists, the library, the search and the inbox on this device alone; on the hub, in its collections and on every other device as before. Not the hub’s “remove folder…”.'));
    if (!list.length) card.append(el('p', '', 'Nothing is put away. “Put away” is in the menu of any file, book or folder (the ⋯, the context menu, a long press).'));
    for (const a of list) {
      const row = el('div', 'item'), back = el('button', 'qlink', 'bring back'), drop = el('button', 'qlink', 'also remove its copies from this device');
      row.append(el('span', '', asideLabel(a.target)), el('small', '', new Date(a.ts).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })), back);
      back.onclick = () => { bringBack(a.target); showAside(); };
      const path = a.target.endsWith('/') ? a.target.slice(0, -1) : a.target;
      const copies = a.target.endsWith('/') ? folderHere(path).here : (kept.has(path) ? 1 : docs.filter((d) => inBook(path, d.path) && kept.has(d.path)).length);
      if (copies) { drop.onclick = async () => { if (a.target.endsWith('/')) await dropFolder(path); else if (kept.has(path)) await dropCopy(path); else for (const d of docs) if (inBook(path, d.path) && kept.has(d.path)) await dropCopy(d.path); showAside(); }; row.append(drop); }
      box.append(row);
    }
    card.append(box);
    if (list.length > 1) { const all = el('button', '', 'bring all back'); all.onclick = () => { state.aside = []; asideChanged(); showAside(); }; card.append(all); }
  }, true);
}
// The line that says some of what was found, or of what reached the inbox, is put away: pressed, it is shown this once.
function asideNote(n, redraw) {
  const line = el('div', 'sub'), show = el('button', 'qlink', asideShown.on ? 'hide them again' : 'show them');
  line.append(`${n} put away ${n === 1 ? 'is' : 'are'} left out · `, show);
  show.onclick = () => { asideShown.on = !asideShown.on; redraw(); };
  return line;
}

function setOnlyKept(on) {
  view.onlyKept = on;
  store.set('view', view);
  showOnlyKept();
  renderTree();
  renderNet();
  renderPlayers();
  for (let i = 0; i < views.length; i++) if (isFront(state.panes[i]?.active || '')) showDoc(i, null, true);   // front-page lists
}
function showOnlyKept() {
  const b = $('keptOnly'), shown = asItems(docs.filter(inView)).length;
  b.hidden = !view.onlyKept;
  b.textContent = `On this device only: ${shown} of ${asItems(docs).length}. Show everything`;
}
$('keptOnly').onclick = () => setOnlyKept(false);

// ---- find -------------------------------------------------------------------------------
// The box above the file list. As you type it narrows the list to files whose
// name or title matches; from three letters on it also looks inside the
// documents (the server does that; without it, the copies kept here are
// searched) and in your notes, and lists the lines found. The files that match
// are listed under the box as well, because finding opens no folder: the
// folders in the list stay as they were left, open or closed.
// "#name" finds what carries that tag instead (see tagQuery): the documents in the group, or in a folder or book in
// it, and every highlight and note on them, at once and without the server; words after it narrow both.
let finding = '', findTimer = 0, findRun = 0;
let findTag = null;   // what "#name" in the box asks for (tagQuery), or null for words
let inside = null;   // what was last found inside the documents and notes, and for which words: { q, hits, mine }
const findBox = $('find'), findClear = $('findClear'), foundEl = $('found');
const matchesFind = (d) => !finding || (findTag
  ? !gateOf(d.path) && hasTag(docTags(d.path, true), findTag.tags) && (d.title + ' ' + d.path).toLowerCase().includes(findTag.words)   // nothing in a locked folder is named for its tags
  : ((gateOf(d.path) ? '' : d.title + ' ') + d.path).toLowerCase().includes(finding));   // a locked folder's title is not matched
findBox.addEventListener('input', () => {
  finding = findBox.value.trim().toLowerCase();
  findTag = tagQuery(finding);
  findClear.hidden = !findBox.value;
  renderTree();
  clearTimeout(findTimer);
  if (findTag) inside = null;   // everything it looks at is on this device already: no wait, and no server (drawFound)
  else if (finding.length < 3) inside = null; else findTimer = setTimeout(runFind, 350);
  drawFound();
});
const clearFind = () => { findBox.value = ''; asideShown.on = false; findBox.dispatchEvent(new Event('input')); };
findBox.addEventListener('keydown', (e) => { if (e.key === 'Escape') { clearFind(); findBox.blur(); } });
findClear.onclick = () => { clearFind(); findBox.focus(); };   // the × over the end of the box
async function findInside(q) {
  try {
    const r = await call('/api/search?q=' + encodeURIComponent(q), { quiet: true });
    if (r.ok) return await r.json();
  } catch { /* out of reach: fall through to what is kept here */ }
  const hits = [];
  for (const d of docs) {
    if (hits.length >= 60) break;
    if (isBinary(d.path) || !kept.has(d.path) || gateOf(d.path)) continue;
    const copy = await idb.get('docs', keyOf(d.path));
    if (!copy?.text) continue;
    const lines = copy.text.split('\n');
    let n = 0;
    for (let i = 0; i < lines.length && n < 3; i++) {
      const at = lines[i].toLowerCase().indexOf(q);
      if (at < 0) continue;
      hits.push({ path: d.path, line: i + 1, text: lines[i].slice(Math.max(0, at - 60), at + q.length + 100).trim() });
      n++;
    }
  }
  return hits;
}
async function runFind() {
  const q = finding, run = ++findRun;
  if (findTag) return;   // worked out as it is drawn (drawFound), so it follows the notes and the groups as they change
  const hits = (await findInside(q)).filter((h) => docOf(h.path) && !gateOf(h.path));   // nothing from a locked folder, its front page included
  if (run !== findRun || q !== finding) return;                       // typed on since: this answer is out of date
  const mine = notes.filter((n) => docOf(n.doc) && !gateOf(n.doc) && ((n.text || '') + ' ' + (n.quote || '')).toLowerCase().includes(q)).slice(0, 20);
  inside = { q, hits, mine };
  drawFound();
}
// What comes first among what was found: what was read here lately (the latest opened, then the places kept while
// reading, the newest last: see keepPlace), the latest first; then the rest by when it last changed on the hub, the
// latest first. A book goes by its pages; a line or a note by the document it is in. Returns a sort key, larger first.
function freshness() {
  const read = new Map(), kept = Object.keys(placesOf()), latest = state.recent || [];
  kept.forEach((p, i) => read.set(isBookPage(p) ? bookOf(p) : p, i + 1));
  latest.forEach((p, i) => read.set(isBookPage(p) ? bookOf(p) : p, kept.length + latest.length - i));
  const changed = new Map();
  for (const d of docs) { const k = isBookPage(d.path) ? bookOf(d.path) : d.path; changed.set(k, Math.max(changed.get(k) || 0, d.changed || 0)); }
  return (path) => { const k = isBookPage(path) ? bookOf(path) : path; return read.has(k) ? 1e13 + read.get(k) : changed.get(k) || 0; };
}
// What a found line or note is in, as [name, where]: a book by its name and the chapter's, never the files inside it;
// anything else by its title and its folder (`line`: where in the file).
function foundWhere(path, line = '') {
  if (!isBookPage(path)) return [titleOf(docOf(path)), shortPath(path) + line];
  const d = docOf(path), book = bookOf(path);
  return [d?.bookTitle || givenName(book).replace(/\.epub$/i, ''), `in \u201c${d ? pageTitle(d) : 'a chapter'}\u201d`];
}
// What was found, under the box: the files by name, then the lines inside documents, then the notes; in each, what was
// read lately or changed lately first (freshness).
// The button on a line of what was found (and of what was opened lately, and of what is in a group) that opens it beside
// what is open, in the other pane, as the tab bar's "open on right" does: a small arrow at the line's end, so the line
// keeps its room for its name and for the "+" of picking (which takes its place then; REVIEW.md 75). Shown while the
// line is pointed at, on a computer; a phone shows one pane.
function rightBtn(go) {
  const b = el('button', 'sideB', '\u2192');
  b.type = 'button';
  b.title = state.panes.length > 1 ? 'Open in the other pane' : 'Open on the right, beside what is open';
  b.setAttribute('aria-label', b.title);
  b.onclick = (e) => { e.stopPropagation(); go(); };
  return b;
}
const aside = (e) => !!(e && (e.metaKey || e.ctrlKey || e.altKey));   // a press that asks for the other pane
function drawFound() {
  foundEl.replaceChildren();
  foundEl.hidden = !finding;
  if (!finding) return;
  // `open` is how to come back to this result: it is kept, with the words, as the latest search (see keepSearch).
  const row = (title, where, text, go, open) => {
    const r = el('div', 'hit');
    r.tabIndex = 0;
    r.setAttribute('role', 'button');
    r.append(el('b', '', title));
    if (where) r.append(el('small', '', where));
    if (text) r.append(el('span', '', text));
    // What it is, for a group being made or a reference in a note (see refParts): a note, or a file (at one of its saved links).
    if (open.id) r.dataset.id = open.id; else { r.dataset.path = open.path; if (/^item=\d+$/.test(open.hash || '')) r.dataset.hash = open.hash; }
    r.onclick = (e) => { keepSearch(finding, title, open); go(e); };
    r.append(rightBtn(() => { keepSearch(finding, title, open); go({ altKey: true }); }));
    foundEl.append(r);
  };
  const some = (n, what) => `${n} ${what}${n === 1 ? '' : 's'}`;
  // "#name" with no group of that name: the groups there are, as marks to press.
  if (findTag && !findTag.tags.size) {
    const every = tagsShown(true), near = every.filter((g) => g.tag.toLowerCase().includes(findTag.name)), list = near.length ? near : every;
    foundEl.append(el('div', 'sub', !every.length ? 'No tags yet. Press # beside Files to make one, or #fav over the note box.'
      : findTag.name ? `No tag is called #${findTag.name}. ${near.length ? 'Tags with that in their name:' : 'The tags there are:'}` : 'Find what carries a tag: what was put under it, and everything on that.'));
    const chips = el('div', 'tags');
    for (const g of list.slice(0, 12)) { const b = el('button', 'tag', '#' + g.tag); b.dataset.chip = g.tag; b.onclick = () => findTagged(g.tag); chips.append(b); }
    if (every.length) foundEl.append(chips);
    return;
  }
  const fresh = freshness(), byFresh = (a, b) => fresh(b) - fresh(a);
  const names = asItems(docs.filter((d) => matchesFind(d) && inView(d))).sort((a, b) => byFresh(a.path, b.path)), most = findTag ? 50 : 20;
  for (const d of names.slice(0, most)) {
    // A book is one line: found by its own name, it opens where it was last read; found by a page's name, at that page.
    if (d.book) {
      const page = d.book.toLowerCase().includes(finding) ? null : d.pages[0], to = page ? page.path : bookTarget({ book: d.book, pages: docs.filter((x) => inBook(d.book, x.path) && inView(x)) });
      row(d.title, shortPath(folderOf(d.path)), page ? page.title : 'Book', (e) => openDoc(to, { side: e.metaKey || e.ctrlKey || e.altKey }), { path: to });
      continue;
    }
    const name = d.path.split('/').pop(), locked = gateOf(d.path);
    row(isFront(d.path) ? 'Front page' : name, shortPath(folderOf(d.path)), locked ? 'Locked: open to unlock' : d.title && d.title !== name ? d.title : '', (e) => pressFile(d.path, e), { path: d.path });
  }
  // Lines in the same document stay in their order; the documents go by freshness. Notes: by their document, then the newest first.
  const q = inside?.q, hits = (inside?.hits || []).filter((h) => docOf(h.path) && !gateOf(h.path) && (asideShown.on || !putAway(h.path))).map((h, i) => [h, i]).sort(([a, i], [b, j]) => byFresh(a.path, b.path) || i - j).map(([h]) => h);
  const newest = (a, b) => byFresh(a.doc, b.doc) || String(b.ts || '').localeCompare(String(a.ts || ''));
  const mine = (inside?.mine || []).filter((n) => docOf(n.doc)).sort(newest);
  if (findTag) {
    // The highlights and notes, in the order of the documents they are on, then as they were made.
    const words = findTag.words, mine = taggedNotes(findTag.tags).filter((n) => !words || ((n.text || '') + ' ' + (n.quote || '')).toLowerCase().includes(words));
    mine.sort(newest);
    for (const n of mine.slice(0, 100)) row(isBookPage(n.doc) ? foundWhere(n.doc)[0] : titleOf(docOf(n.doc)), (n.text ? 'your note' : 'your highlight') + (isBookPage(n.doc) ? ', ' + foundWhere(n.doc)[1] : ''), n.text || n.quote, async (e) => { await openDoc(n.doc, { hash: n.heading || undefined, side: aside(e) }); if (n.quote) showFound(state.active, n.quote.toLowerCase().slice(0, 40)); }, { path: n.doc, id: n.id, hash: n.heading || undefined, words: n.quote ? n.quote.toLowerCase().slice(0, 40) : undefined });
    const tags = [...findTag.tags].map((t) => '#' + t).join(', ');
    foundEl.prepend(el('div', 'sub', `${tags}: ${some(names.length, 'file')}${names.length > most ? ` (the first ${most})` : ''}, ${mine.length} ${mine.length === 1 ? 'highlight or note' : 'highlights and notes'}${mine.length > 100 ? ' (the first 100)' : ''}${findTag.words ? ` with \u201c${findTag.words}\u201d` : ''}`));
    return;
  }
  for (const h of hits) {
    // A line of a document opens it there. What was found in a file of saved links is one of its items: the file opens at that item's card, or its row.
    if (h.item != null) row(titleOf(docOf(h.path)), shortPath(h.path) + ', saved link', h.text, (e) => openDoc(h.path, { hash: 'item=' + h.item, side: aside(e) }), { path: h.path, hash: 'item=' + h.item });
    else row(...foundWhere(h.path, ', line ' + h.line), h.text.replace(/[*_`#>|]+/g, ' ').replace(/\s+/g, ' ').trim(), async (e) => { await openDoc(h.path, { side: aside(e) }); showFound(state.active, q); }, { path: h.path, words: q });
  }
  for (const n of mine) row(isBookPage(n.doc) ? foundWhere(n.doc)[0] : titleOf(docOf(n.doc)), (n.text ? 'your note' : 'your highlight') + (isBookPage(n.doc) ? ', ' + foundWhere(n.doc)[1] : ''), n.text || n.quote, async (e) => { await openDoc(n.doc, { hash: n.heading || undefined, side: aside(e) }); if (n.quote) showFound(state.active, n.quote.toLowerCase().slice(0, 40)); }, { path: n.doc, id: n.id, hash: n.heading || undefined, words: n.quote ? n.quote.toLowerCase().slice(0, 40) : undefined });
  // What is put away on this device is left out of the results, and said to be.
  const away = asideShown.on ? 0 : asItems(docs.filter((d) => matchesFind(d) && putAway(d.path))).length + (inside?.hits || []).filter((h) => docOf(h.path) && !gateOf(h.path) && putAway(h.path)).length;
  if (away) foundEl.prepend(asideNote(away, drawFound));
  let said = some(names.length, 'file') + ' by name' + (names.length > 20 ? ' (the first 20)' : '');
  if (finding.length < 3) said += '. From three letters on, documents and notes are looked inside too.';
  else if (!inside) said += '. Looking inside documents and notes…';
  else said += `, ${some(hits.length, 'line')} in documents${hits.length >= 60 ? ' (the first 60)' : ''}, ${mine.length} in notes${net.online ? '' : ' · searched the copies on this device only'}`;
  if (inside && !names.length && !hits.length && !mine.length) said = `Nothing found for “${q}”${net.online ? '' : ' in the copies on this device'}.`;
  foundEl.prepend(el('div', 'sub', said));
}
// The latest searches: for each set of words, the one result that was opened from it (the last, if several
// were). Kept on this device, per workspace, the newest first; listed on the main front page (appendSearches).
const searchesOf = () => { const s = store.get('searches:' + config.root); return Array.isArray(s) ? s : []; };
function keepSearch(q, label, open) {
  if (!q || !open?.path) return;
  store.set('searches:' + config.root, [{ q, label, open, ts: Date.now() }, ...searchesOf().filter((s) => s.q !== q)].slice(0, 30));
}
async function openSearch(s) {
  if (!docOf(s.open.path)) return;
  await openDoc(s.open.path, { hash: s.open.hash });
  if (s.open.words) showFound(state.active, s.open.words);
}
// On the main front page, over its title: closed until pressed. Pressing a line opens what was opened from that search; × forgets it.
function appendSearches(article) {
  const list = searchesOf().filter((s) => !gateOf(s.open?.path || ''));   // not what was found in a folder that is locked now: its words and the file's name would say what is in there
  if (!list.length) return;
  const det = el('details', 'searches'), sum = el('summary', '', 'Latest searches'), count = el('small', '', ' \u00b7 ' + list.length), rows = el('div', 'listing');
  sum.append(count);
  for (const s of list) {
    const row = el('div', 'item'), out = el('button', '', '\u00d7');
    row.tabIndex = 0;
    row.setAttribute('role', 'button');
    out.title = 'Forget this search';
    out.setAttribute('aria-label', out.title);
    out.onclick = (e) => {
      e.stopPropagation();
      store.set('searches:' + config.root, searchesOf().filter((x) => x.q !== s.q));
      row.remove();
      count.textContent = ' \u00b7 ' + rows.children.length;
      if (!rows.children.length) det.remove();
    };
    row.append(el('span', '', s.q), el('small', '', s.label + (docOf(s.open.path) ? '' : ' (no longer here)')), out);
    row.onclick = () => openSearch(s);
    rows.append(row);
  }
  det.append(sum, rows);
  article.prepend(det);
}
// Bring the first place the words appear in an open document into view, and mark it for a moment.
function showFound(pane, q) {
  const v = views[pane], root = v?.surface || v?.article;
  if (!root) return;
  const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node; (node = walker.nextNode());) {
    if (!node.nodeValue.toLowerCase().includes(q)) continue;
    const block = node.parentElement;
    block.scrollIntoView({ block: 'center' });
    block.classList.add('found');
    setTimeout(() => block.classList.remove('found'), 2500);
    return;
  }
}

// What a folder holds, everything inside it counted: sound, video, a gallery, or books and documents alone, or a
// mix of them. A gallery is a file of saved links (its page is a grid of the pictures and video it points to), or
// a folder of nothing but pictures. Beside anything else, pictures are company (a cover with an album, the figures
// of a text) and do not make a mix. Each folder's line carries the sign of its kind, and the folders added to the
// workspace are listed under the five kinds (CATS), each kind one line that opens out.
const KIND_ICONS = {
  mixed: '<path d="M3 4h7v7H3zM14 4h7v7h-7zM3 15h7v7H3zM14 15h7v7h-7z"/>',
  audio: '<path d="M9 18V5l11-2v13"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="17.5" cy="16" r="2.5"/>',
  video: '<path d="M3 5h18v14H3z"/><path d="M10 9l5 3-5 3z"/>',
  pics: '<path d="M3 4h18v16H3zM3 16l5-5 4 4 3-3 6 6"/><circle cx="16" cy="9" r="1.6"/>',
  docs: '<path d="M12 6c-2-1.5-5-2-9-2v15c4 0 7 .5 9 2 2-1.5 5-2 9-2V4c-4 0-7 .5-9 2zM12 6v15"/>',
  code: '<path d="M8 7l-5 5 5 5M16 7l5 5-5 5M13.5 4l-3 16"/>',
  notes: '<path d="M6 2h9l5 5v15H6zM15 2v5h5M9 12h8M9 16h8M9 8h3"/>',
  pin: '<path d="M9 3h6l-1 7 3 3H7l3-3zM12 13v8"/>',
  inbox: '<path d="M3 13l3-9h12l3 9v7H3zM3 13h5l1 3h6l1-3h5"/>',
  sheet: '<path d="M5 3h14v18H5z"/><path d="M8 8h8M8 12h8M8 16h5"/>',
  coll: '<path d="M3 7h6l2 2h10v11H3zM3 7V4h6l2 2"/><path d="M12 11.5l1.1 2.3 2.5.3-1.8 1.7.5 2.5-2.3-1.2-2.3 1.2.5-2.5-1.8-1.7 2.5-.3z"/>',
};
// Notes: a folder where more than this share of what is in it, its folders' contents counted too, is markdown.
const NOTES_SHARE = 0.5;
const CODE_SHARE = 0.5;   // Code: a folder where more than this share is source files (see isSource)
const CATS = [['notes', 'Notes'], ['code', 'Code'], ['mixed', 'Mixed'], ['audio', 'Audio'], ['video', 'Video'], ['pics', 'Image/video galleries'], ['docs', 'Books and documents']];
const KIND_SAYS = { notes: 'Notes: mostly markdown', code: 'Code: a codebase',  mixed: 'A mix of kinds', audio: 'Sound', video: 'Video', pics: 'Pictures, and galleries of saved links', docs: 'Books and documents', inbox: 'What was added, the latest first', sheet: 'Sheets: highlights and notes from anywhere, brought together' };
let folderBits = new Map();   // folder -> what is inside it: 1 sound, 2 video, 4 documents, 8 pictures, 16 files of saved links
let folderCount = new Map();   // folder -> [how many things are inside it (a book is one), how many of them markdown]
function countKinds() {
  folderBits = new Map();
  folderCount = new Map();
  const books = new Set();
  // What is in a locked folder is counted too (it is not in `docs`): locked, the folder is still of its kind, and stays under it in the list.
  for (const d of [...docs, ...allDocs.filter((x) => gateOf(x.path) && !isCover(x.path))]) {
    if (d.gallery || d.front || isFront(d.path)) continue;
    const cut = d.path.search(/\.epub\//i), item = cut >= 0 ? d.path.slice(0, cut + 5) : d.path;
    if (cut < 0 || !books.has(item)) {
      books.add(item);
      const md = cut < 0 && /\.md$/i.test(item) ? 1 : 0, code = cut < 0 && isSource(item) ? 1 : 0;
      for (let at = item.lastIndexOf('/'); at > 0; at = item.lastIndexOf('/', at - 1)) { const f = item.slice(0, at), c = folderCount.get(f) || folderCount.set(f, [0, 0, 0]).get(f); c[0]++; c[1] += md; c[2] += code; }
    }
    const p = d.path, bit = /\.epub\//i.test(p) ? 4 : isAudio(p) ? 1 : isVideo(p) ? 2 : isImage(p) ? 8 : d.links ? 16 : 4;   // whatever is in a book is the book
    for (let at = p.lastIndexOf('/'); at > 0; at = p.lastIndexOf('/', at - 1)) { const f = p.slice(0, at); folderBits.set(f, folderBits.get(f) | bit); }
  }
}
const kindOfBits = (b) => ({ 1: 'audio', 2: 'video', 4: 'docs', 16: 'pics', 0: b & 8 ? 'pics' : 'docs' })[b & 23] || 'mixed';
// A folder added as a codebase is Code, and so is one most of whose files are source files; then mostly markdown, Notes.
const codeFolder = (folder) => (config.code || []).some((c) => folder === c || folder.startsWith(c + '/'));
const kindOf = (folder) => { const c = folderCount.get(folder); return codeFolder(folder) || (c && c[2] / c[0] > CODE_SHARE) ? 'code' : c && c[1] / c[0] > NOTES_SHARE ? 'notes' : kindOfBits(folderBits.get(folder) || 0); };
const catOf = kindOf;   // a kind is listed under its own name
function kindIcon(kind) {
  const s = el('span', 'kind');
  s.title = KIND_SAYS[kind];
  s.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true">${KIND_ICONS[kind]}</svg>`;
  return s;
}
// Pinning: a folder's line has a pin at its end (shown when the line is pointed at; always, once pinned). A pinned
// folder is listed under "Pinned", over the kinds, wherever it is in the workspace: a folder at the top moves
// there, one inside another is listed there as well as in its place. Kept with the layout, on this device.
function addPin(sum, folder) {
  const on = (state.pinned || []).includes(folder), b = el('button', 'pin');
  b.innerHTML = `<svg viewBox="0 0 24 24" fill="${on ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true">${KIND_ICONS.pin}</svg>`;
  b.title = on ? 'Pinned to the top of the list. Press to unpin.' : 'Pin to the top of the list';
  b.setAttribute('aria-label', b.title);
  b.setAttribute('aria-pressed', on);
  b.onclick = (e) => {
    e.preventDefault();
    e.stopPropagation();
    state.pinned = on ? state.pinned.filter((f) => f !== folder) : [...(state.pinned || []), folder];
    save();
    renderTree();
  };
  sum.append(b);
}
// A line that opens out and is no folder (the starter material, a kind of folder): whether it is open is kept under `key`.
function holdOpen(det, key) {
  det.open = state.opened.includes(key);
  det.addEventListener('toggle', () => {
    pinNext();
    state.opened = state.opened.filter((p) => p !== key);
    if (det.open) state.opened.push(key);
    else for (const inner of det.querySelectorAll('details[open]')) inner.open = false;
    stickFolders();
    save();
  });
}
function renderTree() {
  showOnlyKept();
  // One pass over notes, rather than filtering them for every file/book row.
  const counts = new Map();
  for (const note of notes) {
    counts.set(note.doc, (counts.get(note.doc) || 0) + 1);
    const at = note.doc?.search(/\.epub\//i);
    if (at >= 0) { const book = note.doc.slice(0, at + 5); counts.set(book, (counts.get(book) || 0) + 1); }
  }
  const y = treeEl.scrollTop, tools = (renderTree.tools ||= $('treeTools'));   // taken from the list before it is emptied
  if (tools) tools.onclick = tools.ondblclick = (e) => e.stopPropagation();   // a press on a button there is not one on the line
  treeEl.innerHTML = '';
  const root = { dirs: {}, files: [] };
  for (const d of docs) {
    if (d.front || !matchesFind(d) || !inView(d)) continue;
    let node = root;
    // A book is one folder of pages in reading order: the folders inside its file are not shown.
    for (const part of d.path.split('/').slice(0, -1)) { node = node.dirs[part] ??= { dirs: {}, files: [] }; if (/\.epub$/i.test(part)) break; }
    node.files.push(d);
  }
  // The first line is the workspace's front page, under the workspace's name. Under it, a row of the list's own buttons:
  // make a tag, add files, upload a folder (at the line's end they lay under the ⋯ that comes over a line pointed at).
  const front = docs.find((d) => d.front), frontRow = front ? fileRow(front, config.title || 'Front page', counts) : null, head = front && matchesFind(front) ? frontRow : el('div', 'file bare');
  head.classList.add('head');
  // Its keep mark is not on the line, where the room goes to the name: it is on the home button over the list, between the title and the house.
  const st = frontRow?.querySelector('.st');
  $('hubHome').querySelector('.st')?.remove();
  if (st) $('hubHome').querySelector('svg').before(st);
  treeEl.append(head);
  if (tools && !seekOn()) { const row = el('div', 'treeToolsRow'); row.append(tools); treeEl.append(row); }   // with search to get around, they are in the search (see applySeek)
  const draw = (node, parent, prefix) => {
    // A folder's own front page comes first, under that name.
    const fp = prefix ? node.files.find((f) => isFront(f.path)) : null;
    if (fp) parent.append(fileRow(fp, gateOf(fp.path) ? 'Locked: open to unlock' : 'Front page', counts));
    // A folder's pictures and videos are one line, its gallery, not a line each
    // (while finding, each file that matches is still listed).
    const shots = finding || !prefix ? [] : node.files.filter((f) => isImage(f.path) || isVideo(f.path));
    // Its sound files likewise: one line, its music page.
    const songs = finding || !prefix ? [] : node.files.filter((f) => isAudio(f.path));
    // With a front page, that page is the gallery and the music page: no lines apart from it.
    if (shots.length && !fp) parent.append(galleryRow(prefix, 'Gallery', shots.length));
    if (songs.length && !fp) parent.append(galleryRow(musicOf(prefix.slice(0, -1)), 'Music', songs.length, 'sound files'));
    for (let [name, sub] of Object.entries(node.dirs)) {
      const whole = prefix + name;   // the folder this line stands for, however far down what it shows is: what a pin remembers
      // A folder of things to look at, listen to or read (see unitOf) is one line, with nothing to open out:
      // pressing it opens the page that shows what is in it, and that is where it is gone into.
      const u = finding || gateOf(whole + '/') === whole ? null : unitOf(whole);
      if (u) {
        // A lone document that is text is read as it is: no page stands before it. Inside another folder it is the file's own line.
        const text = u.type === 'one' && !!u.path && !isBinary(u.path) && u.page.endsWith('/');
        if (text && prefix) { const row = fileRow(docOf(u.path), undefined, counts); row.title = u.path; parent.append(row); continue; }
        const says = u.type === 'one' ? (u.book || u.path).split('/').pop() + ', in ' + u.folder : `${u.type === 'set' ? u.kids.length + u.own : u.count} in ${u.folder}`;
        addPin(parent.appendChild(leafRow(u.folder, text ? u.path : u.page, [], lineName(u.folder), says)).firstChild, whole);
        continue;
      }
      // A folder holding nothing but one folder is that folder's line: the two names on it (once, if they are the
      // same), and what it opens, or opens out to, is what the inner folder holds. So on, as far down as that goes.
      let label = givenName(prefix + name);
      if (!finding && !/\.epub$/i.test(name)) for (let inner; !sub.files.length && ([inner] = Object.keys(sub.dirs)).length === 1 && !/\.epub$/i.test(inner);) {
        const shown = givenName(prefix + name + '/' + inner);
        if (shown !== label.split(' / ').pop()) label += ' / ' + shown;
        name += '/' + inner;
        sub = sub.dirs[inner];
      }
      // A locked folder stays where it was in the list, as one line that says it is locked: pressing it asks for the password.
      if (!finding && gateOf(prefix + name + '/') === prefix + name) {
        const line = leafRow(prefix + name, frontOf(prefix + name), [], label, 'Locked: press to unlock');
        line.firstChild.classList.add('lockedLine');
        line.firstChild.append(el('small', '', ' \u00b7 locked'));
        addPin(parent.appendChild(line).firstChild, whole);
        continue;
      }
      if (!finding) {
        // A book is one line that opens it: its chapters are in the outline.
        if (/\.epub$/i.test(name)) { if (sub.files.length) parent.append(bookRow(prefix + name, sub.files, counts)); continue; }
        // A folder of nothing but pictures, videos and sound files is one line
        // too: its front page if it has one (the page lists them), or else its
        // gallery or music page. Only a folder that also holds documents, or
        // folders, opens out.
        // A folder inside another that holds one file and nothing else is that file's line, under the file's own name: no folder to open for it.
        if (prefix && sub.files.length === 1 && !Object.keys(sub.dirs).length && !gateOf(sub.files[0].path)) {
          const only = sub.files[0], row = fileRow(only, isFront(only.path) ? label : undefined, counts);
          row.title = only.path;
          parent.append(row);
          continue;
        }
        const front = sub.files.find((f) => isFront(f.path)), media = sub.files.filter((f) => f !== front);
        if (media.length && media.every((f) => isMedia(f.path)) && !Object.keys(sub.dirs).length) {
          addPin(parent.appendChild(leafRow(prefix + name, front ? front.path : media.every((f) => isAudio(f.path)) ? musicOf(prefix + name) : prefix + name + '/', media, label)).firstChild, whole);
          continue;
        }
      }
      const det = el('details'), sum = el('summary', '', label), fsign = kindIcon(kindOf(prefix + name));
      sum.prepend(fsign);
      if (!gateOf(frontOf(prefix + name))) coverInto(fsign, () => folderCoverUrl(prefix + name));   // its picture, where it has one (folderCoverUrl); its sign otherwise
      det.open = state.opened.includes(prefix + name);   // folders start closed, and finding opens none: what matches is listed under the find box
      sum.dataset.folder = prefix + name;
      paintQuick(sum);
      if (pageOf(prefix + name)) sum.append(plusBtn(() => pageOf(prefix + name)));
      addPin(sum, whole);
      folderKeep(sum, prefix + name);
      det.append(sum);
      det.addEventListener('toggle', () => {
        pinNext();
        // Closing a folder forgets what was open inside it, so it comes back with its subfolders closed.
        state.opened = state.opened.filter((p) => p !== prefix + name && (det.open || !p.startsWith(prefix + name + '/')));
        if (det.open) state.opened.push(prefix + name);
        else for (const inner of det.querySelectorAll('details[open]')) inner.open = false;
        stickFolders();
        save();
      });
      const kids = el('div', 'kids');
      det.append(kids);
      fillOnOpen(det, () => draw(sub, kids, prefix + name + '/'));
      parent.append(det);
    }
    for (const f of node.files) if (f !== fp && !shots.includes(f) && !songs.includes(f)) parent.append(fileRow(f, /\.epub\//i.test(f.path) ? pageTitle(f) : undefined, counts));   // a page of a book goes by its name in the contents
  };
  // Sections. What hub.json lists under "starter" (the material every copy
  // begins with) is kept together, first. Each other top-level folder, added
  // since, is a section by itself; files added loose come last.
  const starter = new Set((config.starter || []).map((s) => s.replace(/\/$/, '')));
  // A loose starter file is in the starter line, or, once that is a collection, in the collection and nowhere else (the list stays as short).
  const base = { dirs: {}, files: collById(STARTER_ID) ? [] : root.files.filter((f) => starter.has(f.path)) }, loose = root.files.filter((f) => !starter.has(f.path));
  const section = (cls, heading) => { const s = el('div', 'sect' + cls); if (heading) s.append(el('div', 'sect-h', heading)); treeEl.append(s); return s; };
  drawGroups(section);
  // The inbox is a line of its own, with nothing to open out: its page shows all of it, the latest first.
  const inboxed = !finding && !!docOf(INBOX + '/') && !starter.has(INBOX);
  if (inboxed) {
    const det = el('details', 'leaf'), sum = el('summary', '', 'Inbox'), n = asItems(docs.filter((d) => d.path.startsWith(INBOX + '/') && !isFront(d.path) && inView(d))).length;
    sum.prepend(kindIcon('inbox'));
    if (n) sum.append(el('small', '', ' \u00b7 ' + n));
    sum.dataset.folder = INBOX;
    sum.dataset.path = INBOX + '/';
    sum.setAttribute('role', 'button');
    if (state.panes.some((p) => p.tabs.some((t) => inLine(sum, t)))) sum.classList.add('open');
    if (inLine(sum, activeDoc())) sum.classList.add('active');
    sum.onclick = (e) => { e.preventDefault(); openDoc(INBOX + '/', { side: e.metaKey || e.ctrlKey || e.altKey }); };
    sum.ondblclick = () => openDoc(INBOX + '/', { keep: true });
    sum.append(plusBtn(() => INBOX + '/'));
    det.append(sum);
    section(' cat').append(det);
  }
  if (!finding && !uploadsShown()) section(' cat').append(consoleLine());   // with the kinds not listed, the console is a line of its own
  drawCollections(section, draw, root, counts);
  drawSheets(section);
  // With the uploads hidden: what is in no collection, as a section of its own, and nothing under the kinds.
  if (!uploadsShown() && !finding) {
    const u = unfiled(), n = u.folders.length + u.files.length;
    if (n) {
      const det = el('details'), sum = el('summary', '', 'Unfiled'), kids = el('div', 'kids');
      sum.dataset.name = 'Unfiled';
      sum.prepend(kindIcon('mixed'));
      sum.append(el('small', '', ' \u00b7 ' + n));
      sum.title = 'Uploads and files at the top that are in no collection';
      holdOpen(det, ':unfiled');
      det.append(sum, kids);
      fillOnOpen(det, () => {
        for (const f of u.folders) { const node = root.dirs[f]; if (!node) continue; const s = el('div', 'sect up'); kids.append(s); draw({ dirs: { [f]: node }, files: [] }, s, ''); }
        for (const f of u.files) { const d = docOf(f); if (d) kids.append(fileRow(d, undefined, counts)); }
      });
      section(' cat unfiled').append(det);
    }
  }
  // The starter material is one folder's line, "cs-learning", closed until it is pressed like any other folder: until it
  // is a collection of its own (loadCollections), after which its folders are uploads like the others.
  const starterLine = uploadsShown() && !collById(STARTER_ID);
  if (starterLine) for (const [name, sub] of Object.entries(root.dirs)) if (starter.has(name)) base.dirs[name] = sub;
  if (Object.keys(base.dirs).length || base.files.length) {
    const det = el('details'), sum = el('summary', '', 'cs-learning'), kids = el('div', 'kids');
    sum.dataset.name = 'cs-learning';
    // Its kind, from everything in it together (a starter file that is loose is a document, or a note).
    const [all, md] = [...starter].reduce((a, s) => { const c = folderCount.get(s) || [1, /\.md$/i.test(s) ? 1 : 0]; return [a[0] + c[0], a[1] + c[1]]; }, [0, 0]);
    sum.prepend(kindIcon(all && md / all > NOTES_SHARE ? 'notes' : kindOfBits([...starter].reduce((b, s) => b | (folderBits.get(s) || 4), 0))));
    holdOpen(det, ':starter');   // no folder can be named so
    det.append(sum, kids);
    fillOnOpen(det, () => draw(base, kids, ''));
    section(' up').append(det);
  }
  // The added folders, under their kinds: each kind is one line, closed until it is pressed, with its folders inside.
  // In a kind, inbox/ (where "add files…" puts things) leads, so what was just added is easy to find; under it, the
  // folder most recently added to comes first (by the newest file in each; folders the server gave no time for keep their order, last).
  const newest = {};
  for (const d of docs) { const top = d.path.split('/')[0]; if (d.changed > (newest[top] || 0)) newest[top] = d.changed; }
  // The pinned folders, in the order they were pinned.
  const nodeAt = (f) => f.split('/').reduce((n, part) => n?.dirs[part], root);
  const pins = finding ? [] : (state.pinned || []).filter(nodeAt);
  if (pins.length) {
    const box = section(' pins', 'Pinned');
    for (const f of pins) { const s = el('div', 'sect up'), cut = f.lastIndexOf('/'); box.append(s); draw({ dirs: { [f.slice(cut + 1)]: nodeAt(f) }, files: [] }, s, f.slice(0, cut + 1)); }
  }
  if (!uploadsShown()) { treeEl.append(nextPin); for (const key of getting.keys()) paintGot(key); trimTree(); stickFolders(); treeEl.scrollTop = y; pinNext(); return; }   // the collections, Unfiled, the pinned and the tags are the whole list
  const added = Object.entries(root.dirs).filter(([name]) => !(starterLine && starter.has(name)) && !pins.includes(name) && !(inboxed && name === INBOX)).sort(([a], [b]) => (b === 'inbox') - (a === 'inbox') || (newest[b] || 0) - (newest[a] || 0));
  for (const [cat, label] of CATS) {
    const mine = added.filter(([name]) => catOf(name) === cat);
    if (!mine.length && (cat !== 'code' || finding)) continue;   // Code is there with no codebase in it: the console is in it
    const det = el('details'), sum = el('summary', '', label), kids = el('div', 'kids');
    sum.dataset.name = label;
    sum.prepend(kindIcon(cat));
    if (mine.length) sum.append(el('small', '', ' \u00b7 ' + mine.length));
    holdOpen(det, ':cat:' + cat);
    det.append(sum, kids);
    fillOnOpen(det, () => {
      if (cat === 'code' && !finding) kids.append(consoleLine());
      for (const [name, sub] of mine) { const s = el('div', 'sect up'); kids.append(s); draw({ dirs: { [name]: sub }, files: [] }, s, ''); }
    });
    section(' cat').append(det);
  }
  if (loose.length) draw({ dirs: {}, files: loose }, section('', starter.size && starterLine ? 'Other files' : ''), '');
  treeEl.append(nextPin);
  for (const key of getting.keys()) paintGot(key);
  trimTree();
  stickFolders();
  treeEl.scrollTop = y;
  pinNext();
}
// What a closed folder holds is drawn when it is first opened, not with the list: a workspace of 20,000 files was
// 100,000 lines and buttons in the sidebar, nearly all inside folders nobody had opened. Rows are marked (open,
// active, playing) as they are made; a copy being kept is marked here.
function fillOnOpen(det, fill) {
  if (det.open) return fill();
  const once = () => {
    if (!det.open) return;
    det.removeEventListener('toggle', once);
    fill();
    for (const key of getting.keys()) paintGot(key);
    stickFolders();
  };
  det.addEventListener('toggle', once);
}
// Each open folder's line is held at the top of the list while its contents
// scroll (the style sheet does that). A folder inside another is held just
// under its parent's line, so the whole way down to where one is stays in sight.
function stickFolders() {
  for (const sum of treeEl.querySelectorAll('details[open] > summary')) {   // in the order of the page: a parent before what is in it
    const up = sum.parentNode.parentNode.closest('details')?.querySelector(':scope > summary');
    const top = up ? (parseFloat(up.style.top) || 0) + up.offsetHeight : 0;
    sum.style.top = top + 'px';
    sum.style.zIndex = String(Math.max(1, 20 - Math.round(top / 10)));   // a line further in slides away beneath the ones above it
  }
}
addEventListener('resize', stickFolders);
// ---- the list, short: only the way to where you are ----
// Each time the list is opened (the reader starting, the drawer on a phone, the sidebar brought back or peeked at),
// everything in it is closed but the way down to the folder being read in, and that folder is open with all it holds.
// In each folder on the way (and the section it is in) only the next step down is shown; the rest of what is in it
// waits behind "Show N more" at its top, so a long list does not all come at once. Finding is left as it is.
let treeFocus = null;   // { folder, shown }: the folder being read in when the list was opened, and the folders whose other contents were asked for since
function focusTree() {
  const path = activeDoc() || '', book = path.search(/\.epub\//i), at = book < 0 ? path : path.slice(0, book + 5);
  const folder = at.endsWith('/') ? at.slice(0, -1) : folderOf(at);   // a book's place is the folder it is in; the main front page's, none
  // The section it is in: the starter material's, or the kind of the folder at the top (a book at the top is listed under
  // a kind as a folder is). A loose file at the top is in none.
  const parts = folder ? folder.split('/') : [], top = parts[0] || (book >= 0 ? at : '');
  const sects = sectionKeysFor(top || at);
  treeFocus = { folder, shown: new Set() };
  state.opened = [...sects, ...parts.map((_, i) => parts.slice(0, i + 1).join('/'))];
  state.groupsOpen = [];
  save();
  renderTree();
  // A section opened above that does not lead there after all (the inbox and a pinned folder have lines of their own): closed again.
  const marks = focusMarks(treeFocus);
  for (const det of treeEl.querySelectorAll('details[open]')) if (!marks.some((m) => m === det || det.contains(m))) det.open = false;
  (marks[0]?.matches('details') ? marks[0].querySelector(':scope > summary') : marks[0])?.scrollIntoView({ block: 'nearest' });
}
// What stands for the place in the list: the folder's own line, or else the line of what is open in it (a file, a
// book, a folder that is one line). It may be there twice, when a folder it is in is pinned.
function focusMarks(f) {
  const marks = f.folder ? [...treeEl.querySelectorAll('summary[data-folder]')].filter((x) => x.dataset.folder === f.folder).map((x) => x.parentNode) : [];
  return marks.length ? marks : [...treeEl.querySelectorAll('.file.active, .leaf > summary.active')].map((x) => (x.matches('summary') ? x.parentNode : x));
}
function trimTree() {
  const f = treeFocus;
  if (!f || finding) return;
  const marks = focusMarks(f), keep = new Set();
  for (const m of marks) for (let n = m; n && n !== treeEl; n = n.parentNode) keep.add(n);
  for (const m of marks) for (let det = m.parentNode.closest('details'); det && treeEl.contains(det); det = det.parentNode.closest('details')) {
    const kids = det.querySelector(':scope > .kids'), sum = det.querySelector(':scope > summary');
    const key = sum.dataset.folder || ':' + sum.dataset.name;
    if (!det.open || !kids || f.shown.has(key) || kids.querySelector(':scope > .moreRow')) continue;
    const rest = [...kids.children].filter((c) => !keep.has(c));
    if (!rest.length) continue;
    for (const c of rest) c.hidden = true;
    const name = sum.dataset.name || sum.dataset.folder.split('/').pop(), more = el('div', 'file moreRow');
    more.append(el('span', 'name', `Show ${rest.length} more`));
    more.tabIndex = 0;
    more.setAttribute('role', 'button');
    more.title = `Everything else in ${name}`;
    more.onclick = (e) => {
      e.stopPropagation();
      f.shown.add(key);
      for (const c of rest) c.hidden = false;
      more.remove();
      stickFolders();
      pinNext();
    };
    kids.prepend(more);
  }
}
// A folder that is one line: it looks like any folder's line, quick open and
// all, but has nothing to open out to (no arrow). Pressing it opens the
// folder's page: its front page, or else its gallery or music page.
// Whether `p` is what a one-line folder opens, or anything inside the folder: such a line is the only sign in the list of all that is in it.
const inLine = (sum, p) => !!p && (p === sum.dataset.path || p.startsWith(sum.dataset.folder + '/'));
// The console's line (see showConsole): first in the Code section, or after the inbox when the kinds are not listed.
function consoleLine() {
  const det = el('details', 'leaf'), sum = el('summary', '', 'Console');
  sum.prepend(kindIcon('code'));
  sum.append(el('small', '', ' \u00b7 JS, TS'));
  sum.title = 'Small programs, run on this device as in a browser’s console';
  sum.dataset.folder = CONSOLE;
  sum.dataset.path = CONSOLE;
  sum.setAttribute('role', 'button');
  if (state.panes.some((p) => p.tabs.includes(CONSOLE))) sum.classList.add('open');
  if (activeDoc() === CONSOLE) sum.classList.add('active');
  sum.onclick = (e) => { e.preventDefault(); openDoc(CONSOLE, { side: e.metaKey || e.ctrlKey || e.altKey }); };
  sum.ondblclick = () => openDoc(CONSOLE, { keep: true });
  sum.append(plusBtn(() => CONSOLE));
  det.append(sum);
  return det;
}
function leafRow(folder, path, media, label, says) {
  const det = el('details', 'leaf'), sum = el('summary', '', label || folder.split('/').pop()), sign = kindIcon(kindOf(folder));
  sum.prepend(sign);
  coverInto(sign, () => folderCoverUrl(folder));   // books, albums, and whatever else has a picture to show (code and notes too, since 12 November 2026: a page drawn small)
  sum.dataset.folder = folder;
  sum.dataset.path = path;
  sum.setAttribute('role', 'button');
  const songs = media.filter((f) => isAudio(f.path)).length, shots = media.length - songs;
  sum.title = says || [shots && `${shots} picture${shots === 1 ? '' : 's'} and videos`, songs && `${songs} sound file${songs === 1 ? '' : 's'}`].filter(Boolean).join(', ') + ' in ' + folder;
  if (state.panes.some((p) => p.tabs.some((t) => inLine(sum, t)))) sum.classList.add('open');
  if (inLine(sum, activeDoc())) sum.classList.add('active');
  if (inLine(sum, music.path)) sum.classList.add('playing');
  paintQuick(sum);
  sum.onclick = (e) => { e.preventDefault(); openDoc(path, { side: e.metaKey || e.ctrlKey || e.altKey }); };   // never opens out
  sum.ondblclick = () => openDoc(path, { keep: true });
  sum.append(plusBtn(() => path));
  folderKeep(sum, folder);
  det.append(sum);
  return det;
}
// A folder's gallery, or its music page, as a line in the list of an open folder.
function galleryRow(path, label, count, what = 'pictures and videos') {
  const row = el('div', 'file');
  row.tabIndex = 0;
  row.setAttribute('role', 'button');
  row.dataset.path = path;
  row.title = `${count} ${what} in ${folderOf(path)}`;
  if (state.panes.some((p) => p.tabs.includes(path))) row.classList.add('open');
  if (path === activeDoc()) row.classList.add('active');
  if (music.path && path === musicLine(folderOf(music.path))) row.classList.add('playing');
  row.append(el('span', 'name', label), el('small', '', count), plusBtn(() => path));
  row.onclick = (e) => openDoc(path, { side: e.metaKey || e.ctrlKey || e.altKey });
  row.ondblclick = () => openDoc(path, { keep: true });
  return row;
}
// A book is one thing to whoever reads it, whatever number of pages the server lists it as: wherever files are
// counted or chosen from, its pages are folded into one entry, { book, path (the book's own), title, pages }.
function asItems(list) {
  const out = [], seen = new Map();
  for (const d of list) {
    const at = d.path.search(/\.epub\//i);
    if (at < 0) { out.push(d); continue; }
    const book = d.path.slice(0, at + 5);
    let b = seen.get(book);
    if (!b) { b = { book, path: book, title: givenName(book).replace(/\.epub$/i, ''), pages: [] }; seen.set(book, b); out.push(b); }
    b.pages.push(d);
  }
  return out;
}
// Where a book opens: the page last read in it, or its first.
// Where a book begins for a reader: its contents, where it has a page of them, and not its cover or the pages
// before. Told by the page's name in the book ("Contents", "Table of Contents"), else by its file's ("toc",
// "contents"). Many books name neither; for those the page is looked for once, in the background (see
// learnBookStarts), and remembered. Failing that, a file named "nav" (every newer book has one, though some keep
// it out of the reading order), and failing that the first page.
// What comes before a book's text (its cover, title page, copyright page, dedication, contents and the like) is told
// apart by the document engine (its frontMatter: from the book's own landmarks and contents, its file names and its
// text). Each book is read for this once, quietly (learnBookFronts), and what is found is kept on this device:
// book -> { pages (how many it had then), roles: { page: role } }, roles null for a book the engine could not read.
// From it come where a book begins (bookStart), and a name for a leading page that has none but its file's.
const FRONT_NAMES = { cover: 'Cover', titlePage: 'Title page', copyright: 'Copyright', dedication: 'Dedication', epigraph: 'Epigraph', alsoBy: 'Also by', toc: 'Contents' };
let fronts = null;
const bookFronts = () => (fronts?.root === config.root ? fronts.books : (fronts = { root: config.root, books: store.get('bookFronts:' + config.root) || {} }).books);
const frontRole = (path) => (isBookPage(path) ? bookFronts()[bookOf(path)]?.roles?.[path] : undefined);
// An HTML page's title is its <title>, which an app's exports all share ("Chordbook" on every song exported from it):
// one that two pages or more have says nothing of either, so each of those is named by its file instead ("At Your
// Best You Are Love The Isley Brothers" for At-Your-Best-You-Are-Love-The-Isley-Brothers.html), and the title it
// gives itself is kept as `ownTitle` (shown on hovering its line). Pages of a book are named by the book (pageTitle).
const fileTitle = (path) => { const n = path.split('/').pop().replace(/\.x?html?$/i, ''); return /\s/.test(n) ? n : n.replace(/[-_]+/g, ' ').trim() || n; };
function nameAlike(list) {
  const seen = new Map();
  for (const d of list) if (isHtml(d.path) && !isBookPage(d.path) && d.title) seen.set(d.ownTitle ?? d.title, (seen.get(d.ownTitle ?? d.title) || 0) + 1);
  for (const d of list) {
    if (!isHtml(d.path) || isBookPage(d.path) || !d.title) continue;
    const own = d.ownTitle ?? d.title;
    if (seen.get(own) > 1) { d.ownTitle = own; d.title = fileTitle(d.path); }
  }
}
const pageTitle = (d) => { const named = FRONT_NAMES[frontRole(d.path)]; return named && (!d.title || d.title === d.path.split('/').pop().replace(/\.x?html?$/i, '')) ? named : d.title; };
async function learnBookFronts() {
  const known = bookFronts();
  let lib = null, learned = false;
  for (const b of asItems(docs).filter((d) => d.book)) {
    if (known[b.book]?.pages === b.pages.length || gateOf(b.book)) continue;
    if (!net.online) break;   // another time
    let engine = null;
    try {
      // A book open in the engine already (one of its pages is being read) is asked as it is.
      const open = bookOpen.get(b.book);
      if (open) {
        const roles = {}, pageOf = new Map([...open.units].map(([page, unit]) => [unit, page]));
        for (const f of await open.engine.frontMatter()) { const page = pageOf.get(f.unit); if (page) roles[page] = f.role; }
        known[b.book] = { pages: b.pages.length, roles };
        learned = true;
        store.set('bookFronts:' + config.root, known);
        continue;
      }
      lib ||= await marginalia();
      // From this hub, read in place (see bookEngine); from another, fetched whole.
      const source = hub.url ? await call(rawUrl(b.book), { quiet: true }).then((r) => (r.ok ? r.blob() : null)) : { url: rawUrl(b.book) };
      if (!source) continue;
      engine = new lib.Engine();
      const summary = await engine.open(source, hub.url ? {} : { fingerprint: ZERO_PRINT }), roles = {};
      for (const f of await engine.frontMatter()) { const href = summary.units[f.unit]?.href; if (href) roles[b.book + '/' + href] = f.role; }
      known[b.book] = { pages: b.pages.length, roles };
    } catch (e) {
      if (!lib) return;   // no engine to be had (a server from before it had one): the older ways of finding a book's start stand
      if (!['malformed', 'unsupported', 'encrypted', 'limit_exceeded'].includes(e?.code)) continue;   // not the book's doing: tried again another time
      known[b.book] = { pages: b.pages.length, roles: null };
    } finally { engine?.close(); }
    learned = true;
    store.set('bookFronts:' + config.root, known);
  }
  if (learned) { renderTree(); views.forEach((v, i) => renderTabs(i)); chrome({ notes: false }); }   // names and starts of books: not the notes
}
const bookStarts = () => store.get('bookStarts:' + config.root) || {};   // book -> the page found to be its contents ('' for none)
function bookStart(pages) {
  const named = (test) => pages.find((d) => test.test(d.path.split('/').pop().replace(/\.x?html?$/i, '')));
  const found = pages.length ? bookStarts()[pages[0].path.slice(0, pages[0].path.search(/\.epub\//i) + 5)] : '';
  // The engine has read this book: at the start of its front matter (its cover, title page, contents and the like,
  // which the engine tells apart), else at its first page, where its text begins.
  const roles = pages.length ? bookFronts()[bookOf(pages[0].path)]?.roles : null;
  if (roles) return pages.find((d) => roles[d.path]) || pages[0];
  return pages.find((d) => /^\s*(table\s+of\s+)?contents\s*$/i.test(d.title || '')) || named(/^(toc|contents|table[-_ ]?of[-_ ]?contents)$/i)
    || (found && pages.find((d) => d.path === found)) || named(/^nav$/i) || pages[0];
}
// A contents page that is not named as one is known by what it does: it is the page, among a book's first few,
// that leads to the most other pages of the book (four or more). Each book without a named one is looked at once,
// quietly, a page at a time, and what is found is kept on this device; nothing read for this is kept as a copy.
async function learnBookStarts() {
  const known = bookStarts();
  for (const b of asItems(docs).filter((d) => d.book)) {
    if (b.book in known || bookFronts()[b.book]?.roles || bookStart(b.pages) !== b.pages[0]) continue;
    let best = '', most = 3;
    for (const d of b.pages.slice(0, 8)) {
      if (!net.online) return;   // another time
      const text = kept.has(d.path) ? (await idb.get('docs', keyOf(d.path)))?.text
        : await call('/api/doc?path=' + encodeURIComponent(d.path), { quiet: true }).then((r) => (r.ok ? r.text() : null)).catch(() => null);
      if (text == null) continue;
      const leads = new Set();
      for (const a of parsePage(d.path, text).querySelectorAll('a[href]')) {
        const h = a.getAttribute('href');
        if (!relOnly(h)) continue;
        try { const to = resolve(d.path, h); if (to !== d.path && inBook(b.book, to)) leads.add(to); } catch { /* not a path */ }
      }
      if (leads.size > most) { most = leads.size; best = d.path; }
    }
    known[b.book] = best;
    store.set('bookStarts:' + config.root, known);
  }
}
// Where a book opens, from wherever it is opened: the page last read in it, or where it begins (see bookStart).
const bookTarget = (b) => { const last = state.last?.[b.book]; return b.pages.some((d) => d.path === last) ? last : bookStart(b.pages)?.path; };
const hereOf = (d) => (d.book ? d.pages.every((p) => kept.has(p.path)) : kept.has(d.path));   // on this device: a book, when every page is
// A book as one line: pressing it opens the page last read in it, or its first.
// The mark at its end keeps a copy of every page on this device, or removes them.
const inBook = (book, path) => !!path && path.startsWith(book + '/');
function bookRow(book, pages, counts) {
  const row = el('div', 'file');
  row.tabIndex = 0;
  row.setAttribute('role', 'button');
  row.dataset.book = book;
  row.title = book.split('/').pop();
  if (state.panes.some((p) => p.tabs.some((t) => inBook(book, t)))) row.classList.add('open');
  if (inBook(book, activeDoc())) row.classList.add('active');
  const sign = kindIcon('docs');
  coverInto(sign, () => coverUrl(book));
  row.append(sign, el('span', 'name', givenName(book).replace(/\.epub$/i, '')));
  const n = counts.get(book) || 0;
  if (n) row.append(el('small', '', n));
  row.append(plusBtn(() => bookTarget({ book, pages })));
  const missing = pages.filter((d) => !kept.has(d.path) && !isPending(d.path)), here = !missing.length;
  const st = el('button', 'st ' + (here ? 'kept' : ''), here ? '●' : '○');
  st.title = here ? 'The whole book is copied to this device, so it opens without the server. Press to remove the copy.'
    : (missing.length < pages.length ? `About ${Math.max(1, Math.round(100 * (pages.length - missing.length) / pages.length))}% of this book is copied to this device. ` : 'On the server only. ') + 'Press to keep all of it.';
  st.setAttribute('aria-label', st.title);
  st.onclick = async (e) => { e.stopPropagation(); if (here) { for (const d of pages) await dropCopy(d.path); for (const p of [...kept]) if (inBook(book, p)) await dropCopy(p); } else await keepAll(row.title, missing, book); renderTree(); };   // with the pages go the pictures and styles kept for them
  row.append(st);
  const target = () => bookTarget({ book, pages });
  row.onclick = (e) => openDoc(target(), { side: e.metaKey || e.ctrlKey || e.altKey });
  row.ondblclick = () => openDoc(target(), { keep: true });
  return row;
}
// Quick open: a closed folder's line carries the document last opened inside
// it (at any depth), so that can be returned to without opening the folder.
function paintQuick(sum) {
  sum.querySelector('.quick')?.remove();
  const d = docOf(state.last?.[sum.dataset.folder]);
  if (!d || !inView(d) || gateOf(d.path) || d.path === sum.dataset.path) return;   // a one-line folder's own page is what its line opens already
  const b = el('button', 'quick', d.front || isFront(d.path) ? 'Front page' : d.title ? titleOf(d) : d.path.split('/').pop());
  b.title = 'Open what was last opened in this folder: ' + d.path;
  b.onclick = (e) => { e.preventDefault(); e.stopPropagation(); if (isAudio(d.path) && playable(d.path)) askPlay(d.path); else openDoc(d.path); };   // not a press on the folder's line: it stays closed. A track plays, as it does from its own line
  sum.append(b);
}
// A handle to get past an open folder: while a top-level folder (or group)
// that is open runs off the bottom of the list, the line of the one after it
// in the list is held at the bottom edge; pressing it brings that folder to
// the top. It goes once the folder itself has come into sight. What is inside
// the open folder (its subfolders, its books) is never what is held there.
const nextPin = el('button', 'nextPin');
let pinTo = null, pinAsked = 0;
function pinNext() {
  const edge = treeEl.getBoundingClientRect().bottom - (nextPin.hidden ? 0 : nextPin.offsetHeight);
  const tops = [...treeEl.querySelectorAll('.sect > details')];
  // A kind's line holds folders that are found here too: the one meant is the innermost that runs off the bottom, and what follows is the first line not inside it.
  const cut = tops.findLast((d) => { const r = d.getBoundingClientRect(); return d.open && r.top < edge && r.bottom > edge + 1; });
  pinTo = cut ? tops.slice(tops.indexOf(cut) + 1).find((d) => !cut.contains(d))?.querySelector('summary') || null : null;
  nextPin.hidden = !pinTo;
  if (pinTo) nextPin.textContent = '↓ ' + (pinTo.dataset.folder?.split('/').pop() || pinTo.dataset.name || pinTo.firstChild.textContent);
}
nextPin.hidden = true;
nextPin.onclick = () => { if (pinTo) { treeEl.scrollTop += pinTo.getBoundingClientRect().top - treeEl.getBoundingClientRect().top; pinNext(); } };
const askPin = () => { if (!pinAsked) pinAsked = requestAnimationFrame(() => { pinAsked = 0; pinNext(); }); };
treeEl.addEventListener('scroll', askPin, { passive: true });
addEventListener('resize', askPin);

// Pressing a file's line, in the list or among what was found (see fileRow for why a sound file differs).
function pressFile(path, e) {
  const mod = e.metaKey || e.ctrlKey || e.altKey;
  return isAudio(path) && !mod ? (playable(path) ? askPlay(path) : openDoc(path)) : openDoc(path, { side: mod });
}
// The + on a line of the list: opens it in a tab of its own, alongside what is already open. On a folder's line
// that is the folder's page (its front page, or else the one made for it), and the line neither opens out nor closes for it.
function plusBtn(target) {
  const plus = el('button', 'plus', '+');
  plus.title = 'Open alongside what is already open';
  plus.setAttribute('aria-label', 'Open alongside what is already open');
  plus.onclick = (e) => { e.preventDefault(); e.stopPropagation(); openDoc(target(), { keep: true }); };
  return plus;
}
// Where a file is, as a mark that changes it: waiting to be sent (↑; pressed, it is discarded), copied to this device
// (●; pressed, the copy is removed) or on the server only (○; pressed, a copy is kept). Null for what cannot be kept.
// `after`: what to draw again once it has changed, besides the file list (which keepCopy and dropCopy draw).
function keepMark(path, after) {
  if (pinned(path)) return pinMark();
  if (!isPending(path) && !canKeep(path)) return null;
  const pend = isPending(path), here = kept.has(path);
  const st = el('button', 'st ' + (pend ? 'wait' : here ? 'kept' : ''), pend ? '↑' : here ? '●' : '○');
  st.type = 'button';
  st.title = pend ? 'Added on this device, waiting to be sent to the server. Press to discard it.'
    : here ? 'A copy is on this device, so it opens without the server. Press to remove the copy.'
    : 'On the server only. Press to keep a copy on this device.';
  st.setAttribute('aria-label', st.title);
  st.onclick = async (e) => { e.stopPropagation(); if (pend) await discardPending(path); else if (here) await dropCopy(path); else await keepCopy(path); after?.(); };
  return st;
}
// The file itself, saved out of the reader: a download in a browser; in the installed app, shown over the reader with
// the share sheet (openOut). `n`: its size, for the title, where it is known. The icon: an arrow leaving its box (the
// keep button's arrow goes down into the device).
const DOWNLOAD_ICON = '<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>';
function dlLink(file, n) {
  const a = el('a', 'ic dlB'), given = givenName(file);
  a.href = rawUrl(file);
  a.download = given;
  a.title = 'Download ' + given + (n != null ? ' (' + fileSize(n) + ')' : '') + ': save the file itself, out of the reader';
  a.setAttribute('aria-label', a.title);
  a.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${DOWNLOAD_ICON}</svg>`;
  a.onclick = (e) => { e.stopPropagation(); openOut(a.href, given, e); };
  return a;
}
function fileRow(d, label, counts) {
  const row = el('div', 'file');
  row.tabIndex = 0;
  row.setAttribute('role', 'button');
  row.dataset.path = d.path;
  row.title = d.ownTitle ? `${d.title} (it calls itself “${d.ownTitle}”)` : d.title;
  if (state.panes.some((p) => p.tabs.includes(d.path))) row.classList.add('open');
  if (d.path === activeDoc()) row.classList.add('active');
  row.append(el('span', 'name', label || showName(d.path)));
  const n = counts.get(d.path) || 0;
  if (n) row.append(el('small', '', n));
  row.append(plusBtn(() => d.path));
  const st = keepMark(d.path);
  if (st) row.append(st);
  if (isAudio(d.path) || isVideo(d.path)) row.append(queueBtn(d.path));
  const side = el('button', 'sideBtn', '\u2192');   // a small arrow, as rightBtn's
  side.title = 'Open on the right, beside what is open';
  side.setAttribute('aria-label', side.title);
  side.onclick = (e) => { e.stopPropagation(); openDoc(d.path, { side: true }); };
  row.append(side);
  // A sound file plays without taking the place of what is being read: the
  // controls appear at the foot of the sidebar, and its name there opens the
  // player. Everything else opens in the pane.
  const plays = isAudio(d.path);
  row.onclick = (e) => pressFile(d.path, e);
  row.ondblclick = () => openDoc(d.path, { keep: true });
  if ((plays && d.path === music.path) || (music.path && isFront(d.path) && folderOf(music.path) && d.path === musicLine(folderOf(music.path)))) row.classList.add('playing');
  return row;
}

// ---- getting around by search ---------------------------------------------------------
// Chosen in the settings ("search to get around"; this device's own, like the text size): no file list. A search over
// the page is the way to everything: the magnifier at the start of the tab bar, "/" or Cmd/Ctrl+K, and on a phone the
// top bar's Search (and the tab bar's +, and a swipe in from the left edge, which opened the list). Opened empty, it
// shows where you were, what was opened lately and the tags, #fav first: not the folders. Typing finds as the find box
// always has (it is that box, moved here, with what it finds): names at once, then words in the documents and in the
// notes. "browse" opens the front page, whose folders open one level at a time; "expand" gives the search the whole
// page. Opening what was found closes it. What else the sidebar held comes along: adding files and making a group,
// settings, the notes, the music; the outline is the contents button over the page, and the sidebar's notices (a newer
// reader, another workspace opened) are laid over the top of the page.
const SEEK_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/></svg>';
function seekOn() { return view.nav === 'search'; }   // a declaration: the list and the drawers ask it from the start
const seekEl = el('div'), seekHead = el('div', 'seekHead'), seekBody = el('div', 'seekBody'), seekNow = el('div'), seekFoot = el('div', 'seekFoot'), seekNotices = el('div');
seekEl.id = 'seek';
seekNow.id = 'seekNow';
seekNotices.id = 'seekNotices';
seekEl.hidden = true;
seekEl.setAttribute('role', 'dialog');
seekEl.setAttribute('aria-label', 'Search');
seekEl.append(seekHead, seekBody, seekFoot);
$('work').append(seekEl, seekNotices);
const seekX = el('button', 'ic seekX', '×');
seekX.type = 'button';
seekX.title = 'Close (Escape)';
seekX.setAttribute('aria-label', 'Close the search');
seekX.onclick = () => closeSeek();
// Settings are the gear on the search's first line, beside its box, and open at the top of what is under it: at hand
// without scrolling to the foot, on a phone above all.
const seekSettings = el('button', 'ic seekGear');
seekSettings.id = 'seekGear';
seekSettings.type = 'button';
seekSettings.title = 'Settings: text, connection, this device, hubs';
seekSettings.setAttribute('aria-label', seekSettings.title);
seekSettings.setAttribute('aria-controls', 'settings');
seekSettings.setAttribute('aria-expanded', 'false');
seekSettings.append($('settingsBtn').querySelector('svg').cloneNode(true));
seekSettings.onclick = () => { setSettingsOpen($('settings').hidden); if (!$('settings').hidden) seekBody.scrollTop = 0; };
seekHead.append(seekSettings, seekX);
const seekBtn = (label, title, onclick) => { const b = el('button', '', label); b.type = 'button'; b.title = title; b.onclick = onclick; return b; };
const seekBrowse = seekBtn('browse', 'The front page: the folders, opened one level at a time', () => { const f = docs.find((d) => d.front); if (f) openDoc(f.path); });
const seekNotes = seekBtn('notes', 'Show or hide the notes beside the page', () => { setNotesOpen(!state.notesOpen); save(); });
const seekFull = seekBtn('expand', 'Give the search the whole page', () => { seekEl.classList.toggle('full'); paintSeekFull(); drawNow(); });
seekNotes.className = 'seekNotesB';
seekFull.className = 'seekFullB';
seekFoot.append(seekBrowse, seekNotes, seekFull);
function paintSeekFull() {
  const full = seekEl.classList.contains('full');
  seekFull.textContent = full ? 'smaller' : 'expand';
  seekFull.title = full ? 'Back to a box over the page' : 'Give the search the whole page';
}
// Where each part of the sidebar was, so it can go back when the list is chosen again.
const seekMarks = new Map(), FIND_SAYS = findBox.placeholder;
function seekTake(node, into, first = false) {
  if (!node) return;
  if (!seekMarks.has(node)) { const m = document.createComment(node.id || 'part'); node.before(m); seekMarks.set(node, m); }
  if (first) into.prepend(node); else into.append(node);
}
function applySeek() {
  const on = seekOn();
  document.body.classList.toggle('seek', on);
  $('navToggle').setAttribute('aria-pressed', on);
  const files = $('mFiles');
  files.innerHTML = on ? SEEK_ICON : '☰';
  files.setAttribute('aria-label', on ? 'Search' : 'Files and outline');
  bareSeek.hidden = !on;
  findBox.placeholder = on ? 'Find a file, words in files and notes, or #tag' : FIND_SAYS;
  if (on) {
    if (document.body.classList.contains('m-side')) drawer(null);   // a phone's list drawer, if it was out: there is no list now
    seekTake($('findWrap'), seekHead, true);
    for (const id of ['pickNote', 'pickBar']) seekTake($(id), seekBody);
    seekBody.append(seekNow);
    for (const id of ['found', 'mini']) seekTake($(id), seekBody);
    // What needs attention (storage on this device full, changes refused) is in the search, under its settings, as it
    // is in the list's panel without it: never over the page. While the search is closed, its gear has a dot (renderNet).
    seekTake($('netBrief'), seekBody, true);
    seekTake($('settings'), seekBody, true);   // first: the gear above opens them
    for (const id of ['treeTools', 'hubSel', 'workspace']) seekTake($(id), seekFoot);
    for (const id of ['fresh', 'moved', 'keptOnly']) seekTake($(id), seekNotices);
  } else {
    closeSeek();
    for (const [node, m] of seekMarks) m.replaceWith(node);
    seekMarks.clear();
    seekNow.remove();
    renderTree();   // which puts the list's own buttons back on its first line
  }
  drawNow();
}
// While a group is being made (see startPick), its bar (what is picked, the name, save) is in the search while that is
// open, and over the page while it is closed: the things to pick are on the page too, and pressing there closes it.
function openSeek() {
  if (!seekOn()) return;
  if (!pick.sel) seekNow.before($('pickBar'));
  seekEl.hidden = false;
  document.body.classList.add('seeking');
  drawNow();
  drawFound();
  seekBody.scrollTop = 0;
  findBox.focus();
  findBox.select();
}
function closeSeek() {
  if (seekEl.hidden) return;
  seekEl.hidden = true;
  seekEl.classList.remove('full');
  paintSeekFull();
  if (!$('settings').hidden) setSettingsOpen(false);   // asked for each time: the search opens on what is found
  if (findBox.value) clearFind();   // and opens empty next time, on where you were, lately and the groups (past searches are on the front page)
  document.body.classList.remove('seeking', 'm-add');
  adding = false;   // the tab bar's + asked for a tab of its own; closed without a choice, that is dropped
  if (seekEl.contains(document.activeElement)) document.activeElement.blur();
  if (seekOn() && !$('pickBar').hidden && !pick.sel) seekNotices.append($('pickBar'));   // see openSeek
}
// What the search shows before anything is typed.
function drawNow() {
  seekNow.hidden = !!finding;
  seekNow.replaceChildren();
  if (finding || !seekOn()) return;
  const full = seekEl.classList.contains('full'), front = (p) => docOf(p)?.front;
  const where = whereParts(), at = store.get('where:' + config.root)?.path;
  if (where.length) seekNow.append(el('div', 'sub', 'Where you were'), ...where.map((p) => whereRow(p, closeSeek)));
  const lately = (state.recent || []).filter((p) => docOf(p) && !gateOf(p) && !front(p) && p !== at && p !== activeDoc());
  if (lately.length) {
    seekNow.append(el('div', 'sub', 'Lately'));
    for (const p of lately.slice(0, full ? 12 : 5)) {
      const r = el('div', 'hit'), [name, place] = foundWhere(p);
      r.tabIndex = 0;
      r.setAttribute('role', 'button');
      r.dataset.path = p;
      r.append(el('b', '', name), el('small', '', place), rightBtn(() => pressFile(p, { altKey: true })));
      r.onclick = (e) => pressFile(p, e);
      seekNow.append(r);
    }
  }
  // Every group, as the file list has them: marks side by side on as many lines as they need; pressing one lists what
  // is in it under the marks (each to open, or take out), with what carries its tag and what can be played.
  // The collections at the top, each a mark that opens its page.
  const roots = collectionTree(collections).roots;
  if (roots.length) {
    const bar = el('div', 'tags');
    for (const c of roots) { const b = el('button', 'tag', c.name); b.append(el('small', '', ' ' + c.items.length)); b.onclick = () => { closeSeek(); openDoc(collPath(c.id)); }; bar.append(b); }
    seekNow.append(el('div', 'sub', 'Collections'), bar);
  }
  drawGroups((cls) => { const box = el('div', 'sect' + cls); seekNow.append(box); return box; }, drawNow);
  if (!seekNow.children.length) seekNow.append(el('div', 'sub', 'Type a file’s name, words in your documents or notes, or #tag.'));
}
// Using the search while its settings are showing (pressing into its box, typing in it) switches back to what is found.
const backToSearch = () => { if (seekOn() && !seekEl.hidden && !$('settings').hidden) setSettingsOpen(false); };
findBox.addEventListener('focus', backToSearch);
findBox.addEventListener('input', backToSearch);
findBox.addEventListener('input', () => { if (!seekEl.hidden) { drawNow(); seekBody.scrollTop = 0; } });
// Escape in the box: first it is emptied (its own handler), then the search closes.
// With its settings showing, Escape goes back to what is found first; the next one closes the search.
seekEl.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || (e.target === findBox && findBox.value)) return;
  e.stopPropagation();
  if (!$('settings').hidden) { setSettingsOpen(false); findBox.focus(); } else closeSeek();
}, true);
// "/" and Cmd/Ctrl+K: the search; with the file list, the list's find box (the same box), the sidebar sliding out for
// it while it has the cursor if it is tucked away (see setSideOpen), the drawer coming out on a phone.
document.addEventListener('keydown', (e) => {
  if (gateOpen()) return;
  if (seekOn() && e.key === 'Escape' && !seekEl.hidden && !seekEl.contains(e.target)) return closeSeek();   // in it, see just above
  const typing = e.target.closest?.('input, textarea, select, [contenteditable]');
  if (e.key === 'f' && (e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && openFind()) { e.preventDefault(); return; }
  if ((e.key === 'k' && (e.metaKey || e.ctrlKey)) || (e.key === '/' && !typing && !e.metaKey && !e.ctrlKey && !e.altKey)) {
    e.preventDefault();
    if (!seekOn()) { if (phone.matches && !document.body.classList.contains('m-side')) drawer('side'); findBox.focus(); findBox.select(); }
    else if (seekEl.hidden) openSeek(); else findBox.focus();
  }
});
document.addEventListener('pointerdown', (e) => { if (!seekEl.hidden && !e.target.closest('#seek, .seekB, #bareSeek, #mFiles, #flyout, #gate, #problems')) closeSeek(); });
// Files dragged over the reader: the search opens to take them, as the sidebar would (see dropTarget).
dropTarget(seekEl);
document.addEventListener('dragenter', (e) => { if (seekOn() && seekEl.hidden && e.dataTransfer?.types.includes('Files') && !e.target.closest?.('#composer')) openSeek(); });   // over the note box a picture goes into the note (notePictures)
// While the tabs are put away, the magnifier is among the small things over the page's top left corner (see bareBar).
const bareSeek = el('button', 'ic');
bareSeek.id = 'bareSeek';
bareSeek.type = 'button';
bareSeek.title = 'Search (/ or Cmd/Ctrl+K)';
bareSeek.setAttribute('aria-label', 'Search');
bareSeek.innerHTML = SEEK_ICON;
bareSeek.hidden = true;
bareSeek.onclick = () => openSeek();
bareBar.prepend(bareSeek);
// Switched on from the sidebar's settings, the sidebar goes: the search opens on the settings, to show where they went.
// Switched off from the search, the sidebar comes back on them.
$('navToggle').onclick = () => {
  view.nav = seekOn() ? 'list' : 'search';
  store.set('view', view);
  applySeek();
  if (seekOn()) { openSeek(); $('settings').scrollIntoView({ block: 'nearest' }); }
  else { if (!state.sideOpen) { setSideOpen(true); save(); } if (phone.matches) drawer('side'); setSettingsOpen(true); }   // and back: the list, on the settings
};

// ---- panes and tabs ---------------------------------------------------------
// Open a document. A plain open takes the place of the tab being looked at, so
// the tabs do not pile up: what was there is one press of back away. Only `keep`
// (a double click, or the "+" on a file's line) adds a tab beside the others.
// A document that already has a tab is gone to there, never opened twice.
// `side` puts it in the right-hand pane, splitting if needed.
// Back: each pane remembers the places it has been, so the back button in its
// tab bar returns to them: the document before (a gallery after a picture, the
// page a link was followed from), or the section of this one that a link or the
// outline jumped away from. A place is a document, the section the reader was
// in, and how far down. Each document keeps at most two places in this history,
// the first one and the latest: moving about inside a document, or coming back
// to it later, replaces its latest place rather than adding another, so back
// crosses documents instead of walking through every section of one, and the
// 50 places reach further back. Kept for this visit only. With nothing left to
// return to, back goes up a level instead: to the front page of the folder the
// document is in, then the folder above, ending at the main front page.
const trail = [[], []];
function paneSpot(pane) {
  const v = views[pane], path = state.panes[pane]?.active;
  if (!path) return null;
  return { path, slug: v?.cur?.dataset?.slug || '', head: v?.cur?.textContent || '', y: v?.scroller ? v.scroller.scrollTop : null };
}
function leave(pane) {
  const at = paneSpot(pane), t = trail[pane] || (trail[pane] = []);
  if (!at) return;
  const last = t[t.length - 1];
  if (last && last.path === at.path && last.slug === at.slug) { last.y = at.y; return; }
  t.push(at);
  const mine = t.filter((x) => x.path === at.path);
  if (mine.length > 2) t.splice(t.indexOf(mine[1]), 1); // keep the first and this, the latest
  if (t.length > 50) t.shift();
}
const leavePane = (pane) => leave(pane);   // the same, where a `leave` of its own is in scope (drawPdf's, for a page)
// A jump inside the open document (a link to a heading, the outline, a note's
// place) is remembered, so back returns to where the reader was.
function jumpTo(pane, slug) {
  leave(pane);
  goTo(pane, slug);
  renderTabs(pane);
}
function upFrom(path) {
  if (!path) return null;
  let folder = folderOf(path);
  // A folder's own page (its front page, or the one made for it: an album's, a set's) goes up from the folder above.
  if (isFront(path) || docOf(path)?.gallery) { if (!folder) return null; folder = folderOf(folder); }
  for (;;) {
    const front = folder ? pageOf(folder) : config.front;
    if (front && front !== path && docOf(front)) return front;
    if (!folder) return null;
    folder = folderOf(folder);
  }
}
// Up one folder, from anything open: to the page of the folder it is in (from a folder's own page, the folder above),
// pressed again the one above, and so on to the front page. In the tab bar beside back, in either way of getting
// around, and in a phone's lightbox, which puts the tabs away. A document also has the whole way up over its title,
// as a folder's page has (addCrumbs).
const UP_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19V6M6 11l6-6 6 6"/></svg>';
function upButton(pane, path, cls) {
  const b = el('button', cls), to = upFrom(path);
  b.type = 'button';
  b.innerHTML = UP_ICON;
  b.title = to ? `Up to ${docOf(to)?.title || to}` : 'Up';
  b.setAttribute('aria-label', b.title);
  b.disabled = !to;
  b.onclick = () => { if (!to) return; setImmersive(false); openDoc(to, { pane }); };
  return b;
}
// Where back goes: the last place that still exists and is not where the
// reader is now. Only looks: right after a jump the section being read is not
// updated yet (that follows the scroll), so nothing may be removed on that basis.
function backTo(pane) {
  const t = trail[pane] || [], now = paneSpot(pane);
  for (let i = t.length - 1; i >= 0; i--) {
    const x = t[i];
    if (docOf(x.path) && !(now && x.path === now.path && x.slug === now.slug && x.y === now.y)) return x;
  }
  const up = upFrom(state.panes[pane].active);
  return up ? { path: up, slug: '', head: '', y: null } : null;
}
async function goBack(pane = state.active) {
  const to = backTo(pane), t = trail[pane] || [];
  if (!to) return;
  const at = t.lastIndexOf(to);
  if (at >= 0) t.splice(at); // it, and anything after it that was skipped
  if (to.path === state.panes[pane].active) { // a section of this document
    const v = views[pane];
    if (to.y != null && v.scroller) v.scroller.scrollTop = to.y; else if (to.slug) goTo(pane, to.slug);
    renderTabs(pane);
    return;
  }
  if (to.y != null) scrollMem.set(pane + ':' + to.path, to.y);
  await openDoc(to.path, { pane, back: true, hash: to.y == null && to.slug ? to.slug : undefined });
}
document.addEventListener('keydown', (e) => { if (e.altKey && e.key === 'ArrowLeft' && !e.target.matches?.('input, textarea, [contenteditable]')) { e.preventDefault(); goBack(); } });

async function openDoc(path, { pane = state.active, side = false, hash, keep = false, back = false, starting = false } = {}) {
  if (!docOf(path)) return;
  // A link is being picked for a note (startLooking): on a computer what is opened from the pane the note is in goes
  // beside it, so the note's document stays where it is.
  if (looking && !looking.ending && !phone.matches && !back && !starting && pane === looking.pane && path !== looking.doc) side = true;
  if (phone.matches) { side = false; keep ||= adding; if (adding) drawer(null); else away(); }   // one document at a time on a phone; after the tab bar's +, in a tab of its own
  if (!starting) closeSeek();   // what was found, opened: the search has done its work (not the reader starting, which may come after it was opened)
  // Asked for the other side while it is open on this one (the tab bar's "open on right" / "to other side", or the
  // arrow on a line for what is being read): it is moved across, not only gone to where it already is.
  if (side && !back) {
    const at = state.panes[pane]?.tabs.findIndex((t) => t === path || (isBookPage(path) && inBook(bookOf(path), t))) ?? -1;
    if (at >= 0) return moveAcross(pane, at, path, hash);
  }
  // A document is open in one tab at most. What is open already is gone to, however it is asked for (a press, the +
  // for a tab of its own, "side"), and never opened again in place of another tab: in whichever pane has it (on a
  // computer; a phone shows one pane). A book is one document: a page of a book that has a tab is turned to in that tab.
  // Going back is taken as asked, within its own pane.
  let into = -1;   // the tab of the same book, in `pane`, that the page goes into
  const twice = keep;   // a tab of its own was asked for: the second press of a double click (see below)
  if (!back) {
    const panes = phone.matches ? [pane] : [pane, ...state.panes.keys()].filter((i, n, all) => all.indexOf(i) === n);
    const has = panes.find((i) => state.panes[i]?.tabs.includes(path));
    if (has != null) { pane = has; side = keep = false; }
    else if (isBookPage(path)) {
      const book = bookOf(path);
      for (const i of panes) {
        const at = state.panes[i]?.tabs.findIndex((t) => inBook(book, t)) ?? -1;
        if (at >= 0) { pane = i; into = at; side = keep = false; break; }
      }
    }
  }
  let rebuilt = false;
  if (side) {
    if (state.panes.length < 2) { state.panes.push({ tabs: [], active: null }); rebuilt = true; pane = 1; }
    else pane = pane === 0 ? 1 : 0;
  }
  const p = state.panes[pane];
  remember(pane);
  if (!p.tabs.includes(path)) {
    const at = keep ? -1 : into >= 0 ? into : p.tabs.indexOf(p.active);
    if (at >= 0) { p.bumped = { path: p.tabs[at], by: path, at: Date.now() }; scrollMem.delete(pane + ':' + p.tabs[at]); p.tabs[at] = path; } else p.tabs.push(path);
  } else if (twice) {
    // A double click arrives as click + click: the first click has already
    // taken the place of the tab that was open, so put that one back beside the new one.
    const b = p.bumped;
    if (b && b.by === path && Date.now() - b.at < 800 && docOf(b.path) && !p.tabs.includes(b.path)) p.tabs.splice(p.tabs.indexOf(path), 0, b.path);
    p.bumped = null;
  }
  if (!back && (p.active !== path || hash)) leave(pane);
  state.recent = [...new Set([path, p.active, ...(state.recent || [])])].filter(Boolean).slice(0, 12);   // the latest opened (and what was left for it), for the list beside back
  for (let f = folderOf(path); f; f = folderOf(f)) (state.last ||= {})[f] = path;   // the last opened in each folder it is in: the folder's quick open
  p.active = path;
  state.active = pane;
  if (rebuilt) await buildPanes(); else { renderTabs(pane); await showDoc(pane, hash); }
  if (rebuilt && hash) goTo(pane, hash);
  if (keep && phone.matches) views[pane].tabsEl.querySelector('.tab.active')?.scrollIntoView({ block: 'nearest', inline: 'center' });   // the tab just added, where it can be seen
  chrome();
}

// A tab taken from its pane to the other one (made, on the right, if there is only one), after the tabs there. The
// last tab of a pane joins the other side and its pane closes (30 October 2026; it swapped the two sides before); the
// only tab of the only pane leaves the front page (or what was opened before it) on the left. Where it was being read
// goes with it (placesOf, by its path).
async function moveAcross(from, at, path, hash) {
  const src = state.panes[from], old = src.tabs[at];
  remember(from);
  leave(from);
  if (src.tabs.length === 1 && state.panes.length > 1) {
    const to = state.panes[1 - from];
    to.tabs.push(path);
    to.active = path;
    state.panes.splice(from, 1);
    trail.splice(from, 1);
    state.active = 0;
    scrollMem.clear();
    await buildPanes();
    if (hash) goTo(0, hash);
    chrome();
    return;
  }
  src.tabs.splice(at, 1);
  if (!src.tabs.length) {
    const fill = [config.front, ...(state.recent || [])].find((x) => x && x !== path && x !== old && docOf(x) && !isBookPage(x) && !state.panes.some((q) => q.tabs.includes(x)));
    if (!fill) { src.tabs.splice(at, 0, old); return; }
    src.tabs.push(fill);
  }
  scrollMem.delete(from + ':' + old);
  if (src.active === old) src.active = src.tabs[Math.min(at, src.tabs.length - 1)];
  const split = state.panes.length > 1;
  await openDoc(path, { pane: from, side: true, keep: true, hash });
  if (split) { renderTabs(from); await showDoc(from); chrome(); }   // made on the right, both were drawn anew (buildPanes)
}

async function closeTab(pane, path) {
  const p = state.panes[pane];
  const at = p.tabs.indexOf(path);
  p.tabs.splice(at, 1);
  scrollMem.delete(pane + ':' + path);
  if (p.active === path) p.active = p.tabs[Math.min(at, p.tabs.length - 1)] || null;
  if (!p.tabs.length && state.panes.length > 1) {
    state.panes.splice(pane, 1);
    trail.splice(pane, 1);
    state.active = 0;
    scrollMem.clear();
    await buildPanes();
  } else {
    // Closing the last document falls back to the front page.
    if (!p.tabs.length && config.front) { p.tabs.push(config.front); p.active = config.front; }
    renderTabs(pane);
    await showDoc(pane);
  }
  chrome();
}

function remember(pane) {
  const v = views[pane], path = state.panes[pane]?.active;
  if (v?.scroller && path) { scrollMem.set(pane + ':' + path, v.scroller.scrollTop); keepPlace(path, v.place ? v.place() : v.scroller.scrollTop); }
}
// Where each document was left, kept on this device per workspace, so a
// document opens where you stopped reading, also after the reader is closed.
// A page of text, a page of a book and a folder's page are kept as how far down they were scrolled. A PDF is kept
// as its page and how far down that page ("p12.370"): its pages are as wide as the screen, so a distance scrolled
// on one screen is another place on the next.
let places = null, placeTimer = 0;
const placesOf = () => (places ||= store.get('pos:' + config.root) || {});
function savePlaces() {
  clearTimeout(placeTimer);
  placeTimer = 0;
  if (!places) return;
  const paths = Object.keys(places);
  for (const p of paths.slice(0, Math.max(0, paths.length - 300))) delete places[p];   // the 300 most recent
  store.set('pos:' + config.root, places);
}
function keepPlace(path, top) {
  const all = placesOf();
  delete all[path];                       // re-added last, so the newest are the ones kept
  if (typeof top === 'string') all[path] = top;
  else if (top > 40) all[path] = Math.round(top);
  if (!placeTimer) placeTimer = setTimeout(savePlaces, 1500);
}
addEventListener('pagehide', savePlaces);
document.addEventListener('visibilitychange', () => { if (document.hidden) savePlaces(); });

function setActive(pane) {
  if (state.active === pane) return;
  state.active = pane;
  chrome();
}

async function buildPanes() {
  for (const v of views) parkVideo(v.body);
  panesEl.innerHTML = '';
  $('rightDoc').innerHTML = '';
  views.length = 0;
  state.panes.forEach((_, i) => {
    const root = el('section', 'pane'), tabsEl = el('div', 'tabs'), body = el('div', 'body');
    const bar = el('div', 'progress');
    bar.append(el('i'));
    root.append(tabsEl, bar, body);
    root.addEventListener('pointerdown', () => setActive(i), true);
    (i ? $('rightDoc') : panesEl).append(root);
    views.push({ root, tabsEl, body, bar: bar.firstChild, heads: [] });
  });
  applyLayout();
  await Promise.all(state.panes.map((_, i) => { renderTabs(i); return showDoc(i); }));
}

// The keep mark on the tab of what is being read: a copy on this device, made or removed from there. A page of a
// book stands for the book: the mark keeps all of it, and is filled only when all of it is here.
function tabKeepBtn(path) {
  if (!isBookPage(path)) return keepBtn(path);
  const book = path.slice(0, path.search(/\.epub\//i) + 5), pages = docs.filter((d) => inBook(book, d.path));
  const missing = pages.filter((d) => !kept.has(d.path) && !isPending(d.path)), here = !missing.length, b = el('button', 'ic keepB' + (here ? ' kept' : ''));
  setIcon(b, here ? 'kept' : 'keep', here ? 'The whole book is on this device. Press to remove the copy.' : 'Keep the whole book on this device, to read without the server');
  b.disabled = !here && (!net.online || !!keeping);
  b.onclick = async (e) => {
    e.stopPropagation();
    b.disabled = true;
    if (here) { for (const d of pages) await dropCopy(d.path); for (const p of [...kept]) if (inBook(book, p)) await dropCopy(p); }
    else await keepAll(givenName(book).replace(/\.epub$/i, ''), missing, book);
    views.forEach((_, i) => renderTabs(i));
  };
  return b;
}
const tabName = (path) => { const d = docOf(path); return gateOf(path) ? gateOf(path).split('/').pop() + ' (locked)' : d ? (d.front ? 'Front page' : isFront(path) ? d.title + ' (front page)' : titleOf(d)) : path; };
// The latest opened, newest first, as a list dropped from the tab bar: a tab is taken over by whatever is opened
// next, so this is the way back to something from a while ago. Pressing one opens it in the place of the tab being looked at.
const recentEl = el('div', 'recent');
recentEl.hidden = true;
document.body.append(recentEl);
const hideRecent = () => { recentEl.hidden = true; };
function showRecent(pane, from) {
  const list = (state.recent || []).filter((x) => docOf(x) && x !== state.panes[pane]?.active).slice(0, 11);
  recentEl.replaceChildren(el('small', '', list.length ? 'Latest opened' : 'Nothing opened before this yet'));
  for (const path of list) {
    const b = el('button', '', tabName(path)), where = folderOf(path.replace(/\/$/, ''));
    b.title = path;
    if (where) b.append(el('small', '', where.split('/').slice(-2).join(' / ')));
    b.onclick = () => { hideRecent(); openDoc(path, { pane }); };
    recentEl.append(b);
  }
  recentEl.hidden = false;
  const r = from.getBoundingClientRect();
  recentEl.style.left = Math.max(8, Math.min(r.left, innerWidth - recentEl.offsetWidth - 8)) + 'px';
  recentEl.style.top = r.bottom + 2 + 'px';
  recentEl.style.maxHeight = Math.max(120, innerHeight - r.bottom - 16) + 'px';
}
addEventListener('pointerdown', (e) => { if (!recentEl.hidden && !recentEl.contains(e.target) && !e.target.closest?.('.tabs > .back, .tabs > .recentB')) hideRecent(); }, true);
addEventListener('keydown', (e) => { if (e.key === 'Escape') hideRecent(); });
function renderTabs(pane) {
  if (pane === state.active) queueMicrotask(paintPhoneBar);
  const p = state.panes[pane], bar = views[pane].tabsEl;
  bar.innerHTML = '';
  const back = el('button', 'back keep', '‹');
  const to = backTo(pane);
  back.title = to ? `Back to ${docOf(to.path)?.title || to.path}${to.head && to.path !== p.active ? ' › ' + to.head : to.head ? ': ' + to.head : ''} (Alt + ←)` : 'Back';
  back.setAttribute('aria-label', 'Back');
  back.disabled = !to;
  // Held down (or pressed with the other button), back lists the latest opened; so does the mark beside it.
  let held = 0, listed = false;
  back.onpointerdown = () => { listed = false; held = setTimeout(() => { listed = true; showRecent(pane, back); }, 500); };
  back.onpointerup = back.onpointerleave = back.onpointercancel = () => clearTimeout(held);
  back.oncontextmenu = (e) => { e.preventDefault(); clearTimeout(held); listed = true; showRecent(pane, back); };
  back.onclick = () => { if (listed) listed = false; else goBack(pane); };
  const more = el('button', 'recentB keep', '▾');
  more.title = 'The latest opened (also: hold back down)';
  more.setAttribute('aria-label', 'The latest opened');
  more.onclick = () => (recentEl.hidden ? showRecent(pane, more) : hideRecent());
  const up = upButton(pane, p.active, 'upB keep');
  const find = el('button', 'seekB keep');
  find.innerHTML = SEEK_ICON;
  find.title = 'Search: files, words in them, notes, #tags (/ or Cmd/Ctrl+K)';
  find.setAttribute('aria-label', 'Search');
  find.onclick = () => { state.active = pane; openSeek(); };   // what is chosen opens in this pane
  bar.append(find, back, more, up);
  for (const path of p.tabs) {
    const d = docOf(path);
    const tab = el('div', 'tab' + (path === p.active ? ' active' : ''));
    tab.tabIndex = 0;
    tab.setAttribute('role', 'button');
    tab.title = path;
    // A book's or a PDF's tab carries its cover before its name.
    const cover = d && !gateOf(path) ? coverKeyOf(path) : null;
    if (cover) {
      const pic = el('img', 'tabCover');
      pic.alt = '';
      pic.hidden = true;
      pic.onload = () => { pic.hidden = false; };
      coverUrl(cover).then((u) => { if (u) pic.src = u; });
      tab.append(pic);
    }
    tab.append(el('span', '', tabName(path)));
    // A PDF being read says its page on its tab (on a phone, where its own bar is put away): the name gives way for it.
    if (path === p.active && isPdf(path)) {
      tab.classList.add('paged');
      const w = el('small', 'tabWhere', views[pane].where?.path === path ? views[pane].where.text : '');
      w.title = 'Go to a page';
      w.onclick = (e) => { e.stopPropagation(); pageBox(w, pane); };
      tab.append(w);
    }
    // What is being read can be kept on this device from its tab (a file, not a folder's page or one that is locked or still waiting to be sent).
    if (path === p.active && d && !d.gallery && !gateOf(path) && !isPending(path) && canKeep(path)) tab.append(tabKeepBtn(path));
    // No × on the tab (the ⋯ that comes over a tab pointed at lay over it): "Close this tab" is the first line of the
    // tab's menu (the ⋯, the context menu, a long press; showItemMenu), and a middle click closes it too.
    tab.onauxclick = (e) => { if (e.button === 1) { e.preventDefault(); closeTab(pane, path); } };
    tab.onclick = async () => {
      if (p.active === path) return;
      remember(pane);
      leave(pane);
      p.active = path;
      renderTabs(pane);
      await showDoc(pane);
      chrome();
    };
    bar.append(tab);
  }
  if (p.active) {
    const split = el('button', 'split', state.panes.length > 1 ? 'to other side' : 'open on right');
    split.title = state.panes.length > 1 ? 'Move this document to the other pane' : 'Move this document to a pane on the right';
    split.onclick = () => openDoc(p.active, { pane, side: true });
    bar.append(split);
  }
  // On a phone, at the end of the bar: the list of files, to open one more from (see addTab).
  const add = el('button', 'newTab keep', '+');
  add.title = 'Open another page, beside these';
  add.setAttribute('aria-label', 'Open another page in a new tab');
  add.onclick = addTab;
  bar.append(add);
}

// ---- rendering a document into a pane ---------------------------------------
function slugify(text, used) {
  const s = text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'section';
  let out = s, n = 2;
  while (used.has(out)) out = s + '-' + n++;
  used.add(out);
  return out;
}

// Source files are shown as one fenced code block, tagged with their language.
const LANG = { c: 'c', h: 'c', cpp: 'cpp', hpp: 'cpp', cc: 'cpp', cxx: 'cpp', hh: 'cpp', py: 'python', pyi: 'python', js: 'javascript', mjs: 'javascript', cjs: 'javascript', jsx: 'javascript',
  ts: 'typescript', tsx: 'typescript', rs: 'rust', go: 'go', java: 'java', kt: 'kotlin', kts: 'kotlin', swift: 'swift', m: 'objectivec', mm: 'objectivec', rb: 'ruby', php: 'php',
  cs: 'csharp', scala: 'scala', lua: 'lua', sh: 'bash', bash: 'bash', zsh: 'bash', ps1: 'powershell', sql: 'sql', r: 'r', pl: 'perl', hs: 'haskell', ex: 'elixir', exs: 'elixir',
  erl: 'erlang', clj: 'clojure', dart: 'dart', css: 'css', scss: 'scss', less: 'less', yaml: 'yaml', yml: 'yaml', toml: 'ini', ini: 'ini', cfg: 'ini', cmake: 'cmake',
  gradle: 'gradle', proto: 'protobuf', graphql: 'graphql', vue: 'xml', svelte: 'xml', html: 'xml', htm: 'xml', Makefile: 'makefile', Dockerfile: 'dockerfile', 'CMakeLists.txt': 'cmake' };
// An HTML file in a codebase (a folder added as one, or one of mostly source files, or any folder in such a one) is
// source code: it is shown as its code, and the page it makes is a press away (and remembered for that file, in
// state.asPage). Anywhere else an HTML file is a page to read, and is shown as one.
const inCodebase = (path) => { for (let f = folderOf(path); f; f = folderOf(f)) if (kindOf(f) === 'code') return true; return false; };
const asCode = (path) => isHtml(path) && !isBookPage(path) && inCodebase(path) && !(state.asPage || []).includes(path);
function viewAs(pane, path, page) {
  state.asPage = (state.asPage || []).filter((p) => p !== path);
  if (page) state.asPage = [...state.asPage, path].slice(-200);
  save();
  showDoc(pane, null);
}
async function fetchDoc(path) {
  if (docOf(path)?.made) return `# ${config.title}\n`;   // the front page made for a workspace that has none
  let text = await docText(path);
  if (text == null) return '# Not on this device\n\nThe server is not reachable, and no copy of this document was kept here.\n';
  if (path.endsWith('.md')) return text;
  const fence = '`'.repeat(Math.max(3, ...(text.match(/`+/g) || []).map((t) => t.length + 1)));
  const name = path.split('/').pop();
  return `# ${name}\n\n${fence}${LANG[name] || LANG[name.split('.').pop()] || ''}\n${text}\n${fence}\n`;   // by its whole name first: Makefile, CMakeLists.txt
}

// A book is read through by scrolling: at the end of a page, scrolling on turns to the next, and at the top,
// scrolling back turns to the one before (which opens at its end). Each page is still a page of its own, with
// its own progress bar. "scroll through books" in the settings turns this off; the arrows stay either way.
// A turn takes a deliberate push: a scroll that only arrives at the end, and what is left of its momentum, turns
// nothing. The wheel has to stop there and then go on (a touch: a drag of its own that starts at the end).
let landAt = null;   // { path, end }: where the page just turned to should open
// A web page shown in the reader: one laid out wider than the frame (a saved article made for a computer's screen) is
// shown whole, smaller, as a phone's browser shows it; then two fingers make it larger or smaller, up to four times,
// the spot between them staying under them, and once larger than the frame it slides sideways as well as up and down.
// Turning the phone fits it again. (CSS zoom on the page's root: its text and pictures are laid out again at the size.)
function fitFrame(frame, d) {
  const w = frame.contentWindow, root = d.documentElement;
  let fit = 1, z = 1, p = null;
  const set = (k) => { z = Math.min(4, Math.max(fit, k)); root.style.zoom = z === 1 ? '' : z; root.classList.toggle('hubZoomed', z > fit + 0.01); };
  const measure = () => {
    root.style.zoom = '';
    root.classList.remove('hubZoomed');
    const natural = Math.max(root.scrollWidth, d.body?.scrollWidth || 0), room = root.clientWidth;
    fit = natural > room * 1.04 ? room / natural : 1;
    set(fit);
  };
  measure();
  w.addEventListener('resize', () => { if (!p) measure(); });
  d.addEventListener('touchstart', (e) => { p = e.touches.length === 2 ? { d: spread(e.touches), z } : null; }, { passive: true });
  d.addEventListener('touchmove', (e) => {
    if (!p || e.touches.length !== 2) return;
    e.preventDefault();   // the pinch is the page's, not the reader's
    const x = (e.touches[0].clientX + e.touches[1].clientX) / 2, y = (e.touches[0].clientY + e.touches[1].clientY) / 2;
    const px = (w.scrollX + x) / z, py = (w.scrollY + y) / z;   // the spot under the fingers, at the page's own size
    set(p.z * spread(e.touches) / p.d);
    w.scrollTo(px * z - x, py * z - y);
  }, { passive: false });
  const done = (e) => { if (e.touches.length < 2) p = null; };
  d.addEventListener('touchend', done, { passive: true });
  d.addEventListener('touchcancel', done, { passive: true });
  for (const ev of ['gesturestart', 'gesturechange']) d.addEventListener(ev, (e) => e.preventDefault(), { passive: false });   // an iPhone's own pinch would zoom the whole reader
}
function scrollTurns(frame, d) {
  const w = frame.contentWindow, PUSH = 220, DRAG = 80;
  // Whether the page is at its end, or its top, is told by a mark at its very end (and one at its top) being in sight
  // on the screen, not by measuring the frame's scrolling: an iPhone measures a frame's scrolling in its own way, and
  // the page then never seemed to reach its end. (Measured, where a browser cannot say what is in sight.)
  let seenEnd = null, seenTop = null;
  const hint = () => { if (frame.hint) frame.hint.hidden = !(view.scrollTurn && frame.next && atEnd()); };
  if (w.IntersectionObserver && d.body) {
    const mark = (css) => { const m = d.createElement('div'); m.setAttribute('aria-hidden', 'true'); m.style.cssText = 'height:1px;width:1px;margin:0;padding:0;border:0;pointer-events:none;' + css; d.body.append(m); return m; };
    const endMark = mark('display:block;'), topMark = mark('position:absolute;top:0;left:0;');   // neither is a block of the text: no letters
    const look = new w.IntersectionObserver((all) => { for (const e of all) if (e.target === endMark) seenEnd = e.isIntersecting; else seenTop = e.isIntersecting; hint(); });
    look.observe(endMark);
    look.observe(topMark);
  }
  const atEnd = () => seenEnd ?? w.scrollY + w.innerHeight >= d.documentElement.scrollHeight - 2, atTop = () => seenTop ?? w.scrollY <= 0;
  let armed = false, pushed = 0, lastWheel = 0;
  d.addEventListener('wheel', (e) => {
    const now = performance.now(), gap = now - lastWheel, dir = e.deltaY > 0 && atEnd() ? 1 : e.deltaY < 0 && atTop() ? -1 : 0;
    lastWheel = now;
    if (!view.scrollTurn || e.ctrlKey || !dir) { armed = false; pushed = 0; return; }
    if (!armed) { if (gap < 180) return; armed = true; pushed = 0; }   // still the scroll that got here
    if (Math.sign(pushed) !== dir) pushed = 0;
    pushed += e.deltaY * (e.deltaMode === 1 ? 32 : 1);
    if (Math.abs(pushed) >= PUSH) { armed = false; pushed = 0; frame.turn(dir); }
  }, { passive: true });
  // By touch, a push past the end shows in three ways, and any one of them turns the page (phones differ in which
  // they give): the finger moving on while the page is at its end; the finger lifted further up than it came down,
  // for a browser that tells of the move late or not at all; and the page itself pulled past its end, which an
  // iPhone does and reports as a scroll beyond the last line.
  let from = null;   // a touch that began at the end, or at the top: { y, end, top }
  const touchPush = (y) => {
    if (!from || !view.scrollTurn) return;
    const up = from.y - y, dir = from.end && up > DRAG ? 1 : from.top && up < -DRAG ? -1 : 0;
    if (dir) { from = null; frame.turn(dir); }
  };
  d.addEventListener('touchstart', (e) => { from = e.touches.length === 1 ? { y: e.touches[0].clientY, end: atEnd(), top: atTop() } : null; }, { passive: true });
  d.addEventListener('touchmove', (e) => { if (e.touches.length === 1) touchPush(e.touches[0].clientY); }, { passive: true });
  d.addEventListener('touchend', (e) => { if (e.changedTouches.length) touchPush(e.changedTouches[0].clientY); from = null; }, { passive: true });
  d.addEventListener('touchcancel', () => { from = null; }, { passive: true });
  let pulled = 0;   // when the page was last turned by being pulled past its end: once a pull
  w.addEventListener('scroll', () => {
    if (!view.scrollTurn || !touch.matches || performance.now() - pulled < 1500) return;
    const over = w.scrollY - (d.documentElement.scrollHeight - w.innerHeight);
    if (over > 50) { pulled = performance.now(); frame.turn(1); } else if (w.scrollY < -50) { pulled = performance.now(); frame.turn(-1); }
  }, { passive: true });
  d.addEventListener('keydown', (e) => {
    if (!view.scrollTurn || e.altKey || e.ctrlKey || e.metaKey) return;
    if ((e.key === ' ' && !e.shiftKey || e.key === 'PageDown' || e.key === 'ArrowDown') && atEnd()) { e.preventDefault(); frame.turn(1); }
    else if ((e.key === ' ' && e.shiftKey || e.key === 'PageUp' || e.key === 'ArrowUp') && atTop()) { e.preventDefault(); frame.turn(-1); }
  });
  w.addEventListener('scroll', hint, { passive: true });
  hint();
}
// A document that fails to draw says so in its own pane; the rest of the reader carries on.
async function showDoc(pane, hash, keepScroll) {
  parkVideo(views[pane]?.body);
  const root = views[pane]?.root;
  root?.classList.add('loading');   // a spinner, if this takes more than a moment (see .pane.loading)
  try { await drawDoc(pane, hash, keepScroll); refind(pane); }
  catch (e) { if (e?.offline) throw e; views[pane]?.body.replaceChildren(problemBox(e, 'This document could not be shown')); }
  finally { root?.classList.remove('loading'); lightboxSync(); }
}
async function drawDoc(pane, hash, keepScroll) {
  const v = views[pane], path = state.panes[pane].active;
  const y = v.scroller ? v.scroller.scrollTop : 0;
  for (const u of v.urls || []) URL.revokeObjectURL(u);   // the pictures of a book's page drawn from the engine
  Object.assign(v, { heads: [], cur: null, article: null, surface: null, scroller: null, frame: null, dress: null, bookHere: null, place: null, pdfMarks: null, pdfNav: null, zoom: null, urls: null, gauntlet: null });
  sweepBooks();
  if (!path) { v.body.replaceChildren(el('p', 'empty', 'Nothing open. Pick a file on the left.')); return; }
  if (gateOf(path)) { showLock(pane, gateOf(path)); return; }

  if (path === CONSOLE) { showConsole(pane); return; }
  if (docOf(path)?.gallery) { showGallery(pane, path); return; }
  if (isAudio(path)) { showPlayer(pane, path); return; }
  if (docOf(path)?.links) { showLinks(pane, path, hash); return; }
  if (isPdf(path)) { showPdf(pane, path); return; }
  if (isMedia(path)) {
    if (playable(path)) showMedia(pane, path);
    else v.body.replaceChildren(el('p', 'empty', 'The server is not reachable, and this file has not been kept on this device.'));
    return;
  }

  // HTML files are shown as they are, in a frame (but one in a codebase as its code, further down: see asCode).
  if (isHtml(path) && !asCode(path)) {
    const frame = el('iframe');
    // A page's own scripts never run: the frame forbids them here, and the
    // server forbids them wherever the file is opened. The reader can still
    // reach in to read headings and draw highlights.
    // The exception is a page named under "scripts" in hub.json: a small
    // program of the user's own. It may run, but as a stranger: its frame is
    // given no share in the reader's origin, so it cannot read the reader's
    // data or ask the server for anything, and the reader cannot reach into it
    // either (no outline, no highlights there).
    // So may a page holding a script the hub trusts, and only that script: the player of a song exported from
    // Chordbook (trusted_in in hub.cpp). Which pages run is the server's to say, by its policy on them (runsItself).
    const app = await runsItself(path);
    if (views[pane] !== v || state.panes[pane].active !== path) return;   // changed while asking
    // Such a page is shown from the server, or with it out of reach from the service worker's copy (keepPage). A worker
    // may answer for a frame only if the frame's own sandbox lets it keep this origin, so where one is at work it does,
    // and what keeps the page a stranger is the server's policy on it (a sandbox without allow-same-origin; sw.js
    // hands over no copy without that), as for a gallery (cardsFrame).
    frame.setAttribute('sandbox', app ? 'allow-scripts allow-downloads allow-popups allow-modals allow-forms' + (navigator.serviceWorker?.controller ? ' allow-same-origin' : '') : frameSandbox());   // see framesHear
    if (app) frame.allow = 'clipboard-write; picture-in-picture; fullscreen';
    frame.referrerPolicy = 'no-referrer';
    let bounced = false;
    // A page of a book: drawn from the engine where it can be (see bookChapter), else as the server sends it.
    const chapter = isBookPage(path) && net.online && !isPending(path) && !hub.url ? await bookChapter(path) : null;
    if (views[pane] !== v || state.panes[pane].active !== path) { for (const u of chapter?.urls || []) URL.revokeObjectURL(u); return; }   // changed while loading
    if (app) {
      frame.src = pageUrl(path) + (kept.has(path) ? '&keep=1' : '');
      if (net.online && keepsItself(path)) call(rawUrl(path)).then((r) => (r.ok ? r.text() : null)).then((t) => t != null && rememberDoc(path, t)).catch(() => {});
    } else if (chapter) {
      v.urls = chapter.urls;
      frame.chapter = chapter;
      frame.srcdoc = scriptless('<!doctype html><html><head><meta charset="utf-8"></head><body></body></html>');
      if (keepsItself(path)) call(rawUrl(path)).then((r) => (r.ok ? r.text() : null)).then((t) => t != null && rememberDoc(path, t)).catch(() => {});   // the copy kept for reading offline is the server's
    } else if (net.online && !isPending(path) && !hub.url) {
      frame.src = rawUrl(path);
      if (keepsItself(path)) call(rawUrl(path)).then((r) => (r.ok ? r.text() : null)).then((t) => t != null && rememberDoc(path, t)).catch(() => {});   // a kept copy is brought up to date
    } else {
      // No server: show the copy kept on this device, if there is one.
      const copy = await docText(path);
      if (copy == null) { v.body.replaceChildren(el('p', 'empty', 'The server is not reachable, and no copy of this page was kept on this device.')); return; }
      frame.srcdoc = app ? copy : scriptless(await pageFromCopy(path, copy));   // with its styles and pictures, from this device
    }
    frame.onload = () => {
      if (app) { v.heads = []; v.surface = null; if (pane === state.active) { renderOutline(); renderContext(); } return; }
      // A page the server sends as a stranger (one that runs: runsItself) has no document the reader can reach, though
      // the frame allows it: asked, once that is so, and drawn again to run.
      if (!frame.contentDocument && !frame.hasAttribute('srcdoc')) {
        askPolicy(path).then((runs) => { if (runs && views[pane] === v && state.panes[pane].active === path) showDoc(pane, hash, keepScroll); });
        return;
      }
      try {
        const d = frame.contentDocument, used = new Set();
        // The first frame tells whether listeners in a frame without scripts are heard (see framesHear). Where they are
        // not, this one is loaded again, as every later one is made: allowed scripts by the sandbox, not by its policy.
        framesHear ??= hears(d);
        if (!framesHear && frame.getAttribute('sandbox') !== frameSandbox()) {
          frame.setAttribute('sandbox', frameSandbox());
          if (frame.hasAttribute('srcdoc')) frame.srcdoc = frame.srcdoc; else frame.src = frame.src;
          return;
        }
        if (frame.chapter) fillChapter(d, frame.chapter);
        v.heads = [...d.querySelectorAll('h1, h2, h3')];
        for (const h of v.heads) h.dataset.slug = slugify(h.textContent, used);
        v.surface = d.body;
        // No sideways sliding: the page scrolls up and down only. Images shrink
        // to fit; code blocks and tables that are too wide scroll inside themselves.
        // (A web page laid out wider than the screen is shown whole, smaller, and slides once pinched larger: fitFrame.)
        const lock = d.createElement('style');
        lock.textContent = 'html, body { overflow-x: hidden !important; overscroll-behavior-x: none; max-width: 100%; }' +
          ' html.hubZoomed { overflow-x: auto !important; max-width: none; } html.hubZoomed body { overflow-x: visible !important; max-width: none; }' +
          ' body { overflow-wrap: anywhere; } img, video, svg, canvas, iframe { max-width: 100%; height: auto; }' +
          ' pre { max-width: 100%; overflow-x: auto; }';
        d.head.append(lock);
        if (!isBookPage(path)) {
          // A web page: its own look, or the reader's colours and typeface ("pages in theme"; see dressBook).
          v.dress = d.createElement('style');
          v.dress.dataset.page = '1';
          d.head.append(v.dress);
          dressBook(v);
          if (isGauntlet(d)) gauntletBar(v, frame, d); else { v.gauntlet = null; v.body.querySelector(':scope > .pageLook')?.remove(); }
        } else {
          v.dress = d.createElement('style');
          d.head.append(v.dress);
          dressBook(v);
          d.addEventListener('pointermove', (e) => frameHere(v, e.target), { passive: true });   // focus: the block under the pointer
        }
        if (frame.step) d.addEventListener('keydown', (e) => { if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey) stepKey(e); });
        // Find from inside the page too (a key pressed in a frame is the frame's), and what was found painted on it again.
        d.addEventListener('keydown', (e) => { if (e.key === 'f' && (e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && openFind()) e.preventDefault(); });
        refind(pane);
        const wide = d.documentElement.clientWidth;
        for (const t of d.querySelectorAll('table')) {
          if (t.scrollWidth > wide) Object.assign(t.style, { display: 'block', maxWidth: '100%', overflowX: 'auto' });
        }
        if (!isBookPage(path)) fitFrame(frame, d);
        // A page drawn by its own scripts (an app's export: its body an empty <div id="root"> and a script) shows nothing
        // here, where they do not run: it says so, rather than being a blank pane.
        if (!isBookPage(path) && d.querySelector('script:not([type="application/json"]):not([type="application/ld+json"])') && !d.body.innerText.trim() && !d.body.querySelector('img, svg, video, canvas')) {
          const say = d.createElement('p');
          say.textContent = 'This page is drawn by its own scripts, and the hub does not run the scripts of a page it is given, so there is nothing to show here. It runs a page’s own only when the page is listed under "scripts" in hub.json, or holds a script the hub trusts, such as the player of a song exported from Chordbook (one of another version is added under "trustedScripts"; server-cpp/API.md, "Pages that may run their own scripts").';
          say.setAttribute('style', 'margin: 2em auto; max-width: 34em; padding: 1em 1.2em; border: 1px solid #8884; border-radius: 6px; font: 15px/1.5 system-ui, sans-serif; user-select: none; -webkit-user-select: none;');
          d.body.prepend(say);
          // What to add, if this is a script to trust: each one's hash, as hub.json and a content policy write it.
          if (crypto.subtle) Promise.all([...d.querySelectorAll('script:not([src]):not([type="application/json"]):not([type="application/ld+json"])')].map(async (sc) =>
            'sha256-' + btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(sc.textContent)))))))
            .then((hs) => { if (hs.length && say.isConnected) say.append(d.createElement('br'), d.createTextNode('Its scripts: ' + hs.join(' ') + '.')); }).catch(() => {});
        }
        const where = (r) => { const f = frame.getBoundingClientRect(); return { left: r.left + f.left, top: r.top + f.top, bottom: r.bottom + f.top, width: r.width, height: r.height }; };
        // A page drawn again meanwhile (its file changed) is in a new frame: this one's document then has no selection.
        const offerFlyout = (below) => {
          const sel = d.getSelection();
          if (!sel || sel.isCollapsed || !sel.rangeCount || !pendingQuote) return;
          activeHl = null;
          showFlyout(where(selRect(sel.getRangeAt(0))), below);
        };
        d.addEventListener('pointerdown', (e) => {
          setActive(pane);
          hideFlyout();
          closeDial();
          if (e.target.closest?.('mark[data-note]') || (!activeHl && !pendingQuote)) return;
          activeHl = null;
          pendingQuote = '';
          renderContext();
          renderNotes(false);
          markActive();
        });
        d.addEventListener('selectionchange', () => {
          const sel = d.getSelection();
          if (!sel || sel.isCollapsed || !sel.rangeCount) return;
          takeSelection(sel.toString(), pane, sel.getRangeAt(0).startContainer, sel.getRangeAt(0).startOffset);
          if (touch.matches) { clearTimeout(touchTimer); touchTimer = setTimeout(() => offerFlyout(true), 400); }
        });
        d.addEventListener('pointerup', () => setTimeout(() => offerFlyout(false)));
        d.addEventListener('click', (e) => {
          const mark = e.target.closest?.('mark[data-note]');
          if (mark) { e.preventDefault(); return selectHighlight(mark.dataset.note, where(mark.getBoundingClientRect())); }
          // A link in a page drawn from the engine: to a place in the book, or elsewhere (http, https or mailto only: the engine checked).
          const link = frame.chapter && e.target.closest?.('[data-mg-href], [data-mg-external]');
          if (link) {
            e.preventDefault();
            const out = link.getAttribute('data-mg-external');
            if (out) { window.open(out, '_blank', 'noopener,noreferrer'); return; }
            const [file, frag = ''] = link.getAttribute('data-mg-href').split('#');
            let id = frag;
            try { id = decodeURIComponent(frag); } catch { /* as written */ }
            const to = bookOf(path) + '/' + file;
            if (to === path) { if (id) d.getElementById(id)?.scrollIntoView(); }
            else if (docOf(to)) openDoc(to, { pane, hash: id, side: e.metaKey || e.ctrlKey || e.altKey });
            return;
          }
          // Links never take the frame somewhere else. Another document in the
          // folder opens in the reader; anything on another site opens in a new
          // browser tab, outside the hub.
          const a = e.target.closest?.('a[href], area[href]');
          if (!a) return;
          // Shown from a copy, the page has no address of its own: a place in it is gone to by hand.
          const own = a.getAttribute('href') || '';
          if (frame.srcdoc && own.startsWith('#')) {
            e.preventDefault();
            let id = own.slice(1);
            try { id = decodeURIComponent(id); } catch { /* as written */ }
            (d.getElementById(id) || d.getElementsByName(id)[0])?.scrollIntoView();
            return;
          }
          let url;
          try { url = new URL(a.href, d.baseURI); } catch { return e.preventDefault(); }
          const here = new URL(d.location.href);
          if (url.origin === location.origin && url.pathname === here.pathname && url.hash) return; // a jump within this page
          e.preventDefault();
          if (url.origin !== location.origin) {
            if (/^https?:$/.test(url.protocol) || url.protocol === 'mailto:') window.open(url.href, '_blank', 'noopener,noreferrer');
            return;
          }
          const rel = url.pathname.startsWith('/raw/') ? decodeURIComponent(url.pathname.slice(5)) : null;
          if (rel && docOf(rel)) openDoc(rel, { pane, hash: decodeURIComponent(url.hash.slice(1)), side: e.metaKey || e.ctrlKey || e.altKey });
          else if (rel) openOut(url.href, rel.split('/').pop());
        }, true);
        const follow = perFrame(() => track(pane));
        // Some EPUBs scroll a container inside the page. Those scroll events do not bubble to the window.
        d.addEventListener('scroll', follow, { capture: true, passive: true });
        frame.contentWindow.addEventListener('scroll', () => { follow(); hideFlyout(); keepPlace(path, frame.contentWindow.scrollY); }, { passive: true });
        highlightAll(v.surface, path);
        if (isBookPage(path)) placeBookMarks(v.surface, path);   // the engine is fetched now, so that it is there by the time words are selected
        // Turned to by scrolling: the next page begins at its top, the one before at its end, wherever it was left.
        if (landAt?.path === path) { frame.contentWindow.scrollTo(0, landAt.end ? d.documentElement.scrollHeight : 0); landAt = null; }
        else if (hash) goTo(pane, hash);
        else if (placesOf()[path]) frame.contentWindow.scrollTo(0, placesOf()[path]);
        if (frame.turn) scrollTurns(frame, d);
        track(pane);
      } catch {
        // The frame has left for another site (a redirect or a script, not a click).
        // Bring the saved page back; if it leaves again, stop and say so.
        v.heads = [];
        v.surface = null;
        frame.chapter = null;
        if (!bounced && !hub.url) { bounced = true; frame.removeAttribute('srcdoc'); frame.src = rawUrl(path); }
        else v.body.replaceChildren(el('p', 'empty', 'This page keeps trying to leave for another site, so it was stopped.'));
      }
      if (pane === state.active) { renderOutline(); renderContext(); }
    };
    v.frame = frame;
    // A page of a book has the page before and the page after at its sides:
    // faint arrows, and the left and right arrow keys, in the book's reading order.
    if (isBookPage(path)) {
      const book = path.slice(0, path.search(/\.epub\//i) + 5);
      const pages = docs.filter((x) => x.path.startsWith(book + '/') && inView(x)), at = pages.findIndex((x) => x.path === path);
      const wrap = el('div', 'bookwrap');
      frame.step = (dir) => pages[at + dir] && openDoc(pages[at + dir].path, { pane });
      // By scrolling (see scrollTurns): the same turn, and where the page turned to opens.
      frame.turn = (dir) => { if (at < 0 || !pages[at + dir]) return; landAt = { path: pages[at + dir].path, end: dir < 0 }; frame.step(dir); };
      frame.next = pages[at + 1] || null;
      wrap.append(frame);
      // The text is a column 40 letters' heights wide in the middle of the pane (see dressBook): the cover goes against its right side.
      addPageCover(wrap, book, () => 40 * view.fs + 190, true);
      if (frame.next) {
        // At the end of the page: what scrolling on leads to.
        frame.hint = el('button', 'turnHint', '\u2193 ' + pageTitle(frame.next));
        frame.hint.title = 'Scroll on, or press, for the next part of the book';
        frame.hint.hidden = true;
        frame.hint.onclick = () => frame.turn(1);
        wrap.append(frame.hint);
      }
      for (const [dir, sign, label] of [[-1, '‹', 'The page before in this book (←)'], [1, '›', 'The next page in this book (→)']]) {
        const b = el('button', 'step ' + (dir < 0 ? 'prev' : 'next'), sign);
        b.title = label;
        b.setAttribute('aria-label', label);
        b.disabled = at < 0 || !pages[at + dir];
        b.onclick = () => frame.step(dir);
        wrap.append(b);
      }
      v.body.replaceChildren(wrap);
      return;
    }
    // A page from a codebase, shown as one on asking: its code is a press away.
    if (inCodebase(path)) {
      const wrap = el('div', 'bookwrap'), code = el('button', 'viewAsBtn', 'show the code');
      code.title = 'Show this file as its HTML, as the rest of the codebase is shown';
      code.onclick = () => viewAs(pane, path, false);
      wrap.append(frame, code);
      v.body.replaceChildren(wrap);
      return;
    }
    v.body.replaceChildren(frame);
    return;
  }

  const md = await fetchDoc(path);
  if (views[pane] !== v || state.panes[pane].active !== path) return; // changed while loading
  const scroller = el('div', 'scroller'), article = el('article', 'md');
  article.replaceChildren(safeHtml(/\.md$/i.test(path) ? withoutFront(md) : md));
  if (isHtml(path)) {
    // Its code, being in a codebase: the page it makes, a press away.
    const says = el('p', 'viewAs', 'In a codebase, so shown as its code. '), page = el('button', 'link', 'show the page');
    page.title = 'Show the page this HTML makes, as a browser would (its scripts do not run)';
    page.onclick = () => viewAs(pane, path, true);
    says.append(page);
    (article.querySelector('h1') || article.firstChild)?.after(says);
  }
  // The main front page has, over its title, where you were, the latest notes and highlights and #fav: side by side,
  // two across, in the page's flow (25 October 2026; REVIEW.md 79; they were a column at the right, which pushed the
  // folders' cards down below them). Outside the article, so they are not themselves highlighted.
  // Its pictures first (up to five, chosen from those on the hub; drawFrontPics), then the boxes.
  if (docOf(path)?.front) { const pics = el('div', 'frontPics'), row = el('div', 'latestRow'); row.append(el('aside', 'latest where'), el('aside', 'latest'), el('aside', 'latest tagbox')); scroller.classList.add('has-latest'); scroller.append(pics, row); drawFrontPics(pics); }
  scroller.append(article);
  v.body.replaceChildren(scroller);
  Object.assign(v, { scroller, article, surface: article });
  renderLatest();

  const used = new Set();
  for (const h of article.querySelectorAll('h1, h2, h3')) {
    h.dataset.slug = slugify(h.textContent, used);
    h.id = `p${pane}-${h.dataset.slug}`;
    v.heads.push(h);
  }
  // Relative picture, video and sound paths load from the same storage.
  for (const m of article.querySelectorAll('img, video, audio, source')) {
    const src = m.getAttribute('src') || '';
    if (src && !/^([a-z]+:|\/)/i.test(src)) { m.dataset.path = resolve(path, src); m.removeAttribute('src'); mediaSrc(m.dataset.path).then((u) => { if (u) m.src = u; }); }   // the copy on this device, if there is one
    if (m.tagName === 'VIDEO') { m.controls = true; m.playsInline = true; m.preload = 'metadata'; }
  }
  colourCode(article);
  hideAnswers(article);
  labelTables(article);
  if (docOf(path)?.front) appendSearches(article);   // the tags are a box over the title (renderLatest)
  else if (!isFront(path)) addCrumbs(article, pane, path, path, true);   // a front page has its own, after what it lists
  // Under a front page: for the workspace's own, everything in it by kind; for a folder's, what the folder is (see folderBody).
  if (isFront(path)) {
    if (folderOf(path)) { folderBody(article, pane, folderOf(path), frontTile(folderOf(path))); addCrumbs(article, pane, folderOf(path), path); }
    else { addLibrary(article, pane); appendAlike(article, pane); appendBrowse(article, pane, '', frontTile('')); }
    ensureSlider(article);
  }
  if (isFront(path)) {
    // Editing is a pencil at the end of the description (beside the title, if there is none), not a button of its own.
    const acts = el('div', 'editFront'), b = el('button', 'ic editPen'), folder = folderOf(path);
    b.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4"/></svg>';
    b.title = 'Edit this front page: its title and description';
    b.setAttribute('aria-label', b.title);
    b.onclick = () => editFront(pane, md, folder);
    // A folder's own front page can also lock the folder, or take it out of the workspace.
    if (folder) acts.append(...folderActs(folder));
    const h1 = article.querySelector('h1'), after = h1?.nextElementSibling?.classList.contains('tiles') ? h1.nextElementSibling.nextElementSibling : h1?.nextElementSibling, says = after?.tagName === 'P' ? after : null;   // a folder's small tiles sit between the title and the description
    if (folder && servedFolder(folder)) { /* its front page is the computer's own file: not written through the hub */ }
    else if (says || h1) (says || h1).append(b); else acts.append(b);
    if (acts.children.length) article.append(acts);   // under everything: these are for now and then
    if (folder) addLockTop(article, folder);
    addKeepTop(article, folder);
  }
  highlightAll(article, path);
  article.addEventListener('click', (e) => onDocClick(e, pane));
  article.addEventListener('pointerup', () => setTimeout(() => {
    const sel = window.getSelection();
    if (sel.isCollapsed || !sel.rangeCount || !pendingQuote || !article.contains(sel.anchorNode)) return;
    activeHl = null;
    showFlyout(selRect(sel.getRangeAt(0)));
  }));
  const follow = perFrame(() => track(pane));   // headings are measured once per frame, not once per scroll event
  scroller.addEventListener('scroll', () => { follow(); hideFlyout(); keepPlace(path, scroller.scrollTop); }, { passive: true });
  article.addEventListener('mousemove', (e) => { if (view.focus) setHere(pane, e.target); });

  if (keepScroll) scroller.scrollTop = y;
  else if (hash) goTo(pane, hash);
  else scroller.scrollTop = scrollMem.get(pane + ':' + path) ?? placesOf()[path] ?? 0;
  track(pane);
}

// Colour fenced code by the language named on the fence (```c, ```python, …).
// Blocks with no language, or one that isn't known, are left plain.
// Tables with more than three columns do not fit a phone. Each cell is given
// its column's heading, so that on a narrow screen the style sheet can show
// every row as a small card: one line per cell, heading above value.
function labelTables(root) {
  for (const table of root.querySelectorAll('table')) {
    const heads = [...table.querySelectorAll('thead th')].map((th) => th.textContent.trim());
    if (heads.length <= 3) continue;
    table.classList.add('wide');
    for (const row of table.querySelectorAll('tbody tr')) [...row.children].forEach((cell, i) => { if (heads[i]) cell.dataset.label = heads[i]; });
  }
}
function colourCode(root) {
  if (!window.hljs) return;
  for (const code of root.querySelectorAll('pre code')) {
    const lang = (code.className.match(/language-([\w+#-]+)/) || [])[1];
    if (!lang || !hljs.getLanguage(lang)) continue;
    code.innerHTML = hljs.highlight(code.textContent, { language: lang, ignoreIllegals: true }).value;
  }
}

// ---- music ---------------------------------------------------------------------------
// One player for the whole reader, so music carries on while you read. Its
// playlist is every sound file in the folder, grouped by where it lives.
// `player` is the element of the track playing: a crossfade (crossfadeFrom) hands it to a fresh element and lets the
// one ending fade out on its own, so it is a `let`, and its listeners are put on and taken off together (wirePlayer).
let player = new Audio();
player.preload = 'metadata';
const music = { path: null, url: null };
const tracks = () => docs.filter((d) => isAudio(d.path));

// The queue: sound and video files lined up to play one after another, in the
// order they were added. While it is empty the player goes through every sound
// file, as before. When it runs out it starts again from the top, unless
// repeat is set to one song or switched off.
//
// Shuffle is a switch (12 November 2026; before, the button shuffled once and there was no way back): on, the queue is
// put in a random order and what is added meanwhile goes somewhere random after what is playing; off, the queue goes
// back to the order it had (`unshuffled`), what was added meanwhile after it, and a shuffle begun with nothing queued
// goes back to nothing queued (every track, in order). The shuffle button opens a flyout (`showQueueFly`) with the
// switch, "shuffle again" and "clear the queue". Clearing can be undone (`cleared`) until something is queued again.
let queue = [], repeat = 'all';   // repeat: 'all' (the queue), 'one' (this song), 'off'
let shuffled = false, unshuffled = [], cleared = null;
const saveQueue = () => store.set('queue:' + config.root, { list: queue, repeat, shuffled, unshuffled });
function loadQueue() {
  const q = store.get('queue:' + config.root);
  queue = Array.isArray(q?.list) ? q.list : [];
  repeat = ['all', 'one', 'off'].includes(q?.repeat) ? q.repeat : 'all';
  shuffled = q?.shuffled === true;
  unshuffled = shuffled && Array.isArray(q?.unshuffled) ? q.unshuffled : [];
  cleared = null;
}
// Paths put in the queue: at its end, or with shuffle on, each somewhere random after what is playing.
function enqueue(paths) {
  const add = paths.filter((p, i) => !queue.includes(p) && paths.indexOf(p) === i);
  if (!add.length) return;
  cleared = null;
  if (!shuffled) { queue = [...queue, ...add]; return; }
  unshuffled = [...unshuffled, ...add.filter((p) => !unshuffled.includes(p))];
  const from = queue.indexOf(nowPath()) + 1;   // 0 when nothing queued is playing
  for (const p of add) queue.splice(from + Math.floor(Math.random() * (queue.length - from + 1)), 0, p);
}
// The queue made `list` (a folder's tracks, say): with shuffle on, in a random order.
function replaceQueue(list) {
  cleared = null;
  queue = [...list];
  if (shuffled) { unshuffled = [...list]; mix(queue); }
}
const mix = (list) => { for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; } return list; };
function toggleQueue(path) {
  if (queue.includes(path)) { queue = queue.filter((p) => p !== path); unshuffled = unshuffled.filter((p) => p !== path); } else enqueue([path]);
  saveQueue();
  renderPlayers();
}
function clearQueue() {
  if (!queue.length) return;
  cleared = { queue, shuffled, unshuffled };
  queue = []; shuffled = false; unshuffled = [];
  saveQueue();
  renderPlayers();
}
function undoClear() {
  if (!cleared) return;
  ({ queue, shuffled, unshuffled } = cleared);
  cleared = null;
  saveQueue();
  renderPlayers();
}
// Move a line of the queue: one place up or down (-1, 1), or to its top or its bottom. What is playing goes on playing.
function moveQueue(path, to) {
  const at = queue.indexOf(path), end = queue.length - 1;
  const put = to === 'top' ? 0 : to === 'bottom' ? end : Math.min(end, Math.max(0, at + to));
  if (at < 0 || put === at) return;
  const list = queue.filter((p) => p !== path);
  list.splice(put, 0, path);
  queue = list;
  saveQueue();
  renderPlayers();
}
// Put the queue in a random order, keeping what is playing at the top. With
// nothing queued, every sound file is queued first. Turns shuffle on; pressed again ("shuffle again"), a new order.
function shuffleQueue() {
  if (!shuffled) { unshuffled = [...queue]; shuffled = true; }
  cleared = null;
  const now = nowPath(), list = mix((queue.length ? queue : tracks().map((t) => t.path)).filter((p) => p !== now));
  queue = now && (!queue.length || queue.includes(now)) ? [now, ...list] : list;
  saveQueue();
  renderPlayers();
}
// Shuffle off: the order the queue had before, what was added since after it, what was taken out left out.
function unshuffle() {
  if (!shuffled) return;
  queue = unshuffled.length ? [...unshuffled.filter((p) => queue.includes(p)), ...queue.filter((p) => !unshuffled.includes(p))] : [];
  shuffled = false;
  unshuffled = [];
  saveQueue();
  renderPlayers();
}
// The shuffle button: on or off at a glance; a press opens the flyout with the switch, "shuffle again" and "clear".
function shuffleBtn() {
  const b = iconBtn('shuffle', '', 'pl-shuf');
  b.setAttribute('aria-pressed', String(shuffled));
  b.setAttribute('aria-haspopup', 'dialog');
  b.title = (shuffled ? 'Shuffle is on' : 'Shuffle is off') + '. Press for shuffle and the queue';
  b.setAttribute('aria-label', b.title);
  b.onclick = (e) => { e.stopPropagation(); if (!queueFly.hidden) closeQueueFly(); else showQueueFly(b, true); };
  return b;
}
const queueFly = el('div');
queueFly.id = 'queueFly';
queueFly.hidden = true;
queueFly.setAttribute('role', 'dialog');
queueFly.setAttribute('aria-label', 'Shuffle and the queue');
document.body.append(queueFly);
let queueFlyAt = null;   // the button it was opened from, to put it beside again when the players are drawn again
function closeQueueFly() { queueFly.hidden = true; queueFly.replaceChildren(); queueFlyAt = null; }
function showQueueFly(anchor, focus) {
  queueFlyAt = anchor.closest('#mini') ? '#mini .pl-shuf' : '.player .pl-shuf';
  const sw = el('div', 'seg'), off = el('button', '', 'Off'), on = el('button', '', 'On');
  sw.setAttribute('role', 'group');
  sw.setAttribute('aria-label', 'Shuffle');
  off.setAttribute('aria-pressed', String(!shuffled));
  on.setAttribute('aria-pressed', String(shuffled));
  off.title = 'Play the queue in the order it was in, or every track in order if nothing was queued';
  on.title = queue.length ? 'Play the queue in a random order' : 'Queue every track, in a random order';
  off.onclick = () => { unshuffle(); queueFly.querySelector('[aria-pressed="true"]')?.focus(); };
  on.onclick = () => { if (!shuffled) shuffleQueue(); queueFly.querySelector('[aria-pressed="true"]')?.focus(); };
  sw.append(off, on);
  const head = el('div', 'row');
  head.append(el('span', 'what', 'Shuffle'), sw);
  const list = [head];
  if (shuffled) {
    const again = el('button', 'item', 'Shuffle again');
    again.title = 'A new random order';
    again.onclick = () => { shuffleQueue(); queueFly.querySelector('[aria-pressed="true"]')?.focus(); };
    list.push(again);
  }
  const clear = el('button', 'item danger', queue.length ? `Clear the queue (${queue.length})` : 'The queue is empty');
  clear.disabled = !queue.length;
  clear.onclick = () => { clearQueue(); queueFly.querySelector('[aria-pressed="true"]')?.focus(); };
  list.push(clear);
  if (cleared && !queue.length) {
    const undo = el('button', 'item', `Undo: put the ${cleared.queue.length} back`);
    undo.onclick = () => { undoClear(); queueFly.querySelector('[aria-pressed="true"]')?.focus(); };
    list.push(undo);
  }
  queueFly.replaceChildren(...list);
  queueFly.hidden = false;
  const r = anchor.getBoundingClientRect(), w = queueFly.offsetWidth, h = queueFly.offsetHeight;
  queueFly.style.left = Math.max(8, Math.min(r.left - 8, innerWidth - w - 8)) + 'px';
  queueFly.style.top = (r.top > h + 16 ? r.top - h - 6 : r.bottom + 6) + 'px';
  if (focus) (shuffled ? on : off).focus();
}
document.addEventListener('pointerdown', (e) => { if (!queueFly.hidden && !queueFly.contains(e.target) && !e.target.closest?.('.pl-shuf')) closeQueueFly(); }, true);
addEventListener('keydown', (e) => { if (e.key === 'Escape' && !queueFly.hidden) closeQueueFly(); });
const REPEATS = { all: ['repeat', 'Repeating the queue. Press to repeat this song only.'], one: ['repeat1', 'Repeating this song. Press to stop repeating.'], off: ['repeat', 'Not repeating. Press to repeat the queue.'] };
function cycleRepeat() {
  repeat = { all: 'one', one: 'off', off: 'all' }[repeat];
  saveQueue();
  renderPlayers();
}

// A video that is playing is not stopped by opening something else: its
// element is set aside, still playing, so the sound carries on, and put back
// in the viewer when you return to it. Music and a video never play at once.
let bg = null;                 // { el, path }: the one video element kept alive
let lastMedia = 'music';       // which of the two the sidebar controls act on
function parkVideo(body) {
  if (!bg || !body || !body.contains(bg.el)) return;
  if (bg.el.paused || bg.el.ended) { bg = null; return renderPlayers(); }
  $('park').append(bg.el);
  bg.el.play().catch(() => {});   // moving an element pauses it in some browsers
  renderPlayers();
}
function makeVideo() {
  const video = el('video');
  video.controls = true;
  video.playsInline = true;
  video.preload = 'metadata';
  video.addEventListener('play', () => { const was = lastMedia; lastMedia = 'video'; player.pause(); if (was !== 'video') renderPlayers(); else tickPlayers(); });
  for (const ev of ['pause', 'timeupdate', 'ended', 'loadedmetadata', 'durationchange']) video.addEventListener(ev, tickPlayers);
  // A video moves on to the next thing only when there is a queue to move through.
  video.addEventListener('ended', () => { if (bg?.el === video && queue.length) ended(video); });
  return video;
}
// Play a video from the queue. The one video element is reused. If a video
// is on show in a pane, the new one takes its place there; otherwise it plays
// out of sight (sound only), like a video left playing in the background.
function playVideo(path) {
  player.pause();
  if (!bg) { bg = { el: makeVideo(), path }; $('park').append(bg.el); }
  bg.path = path;
  lastMedia = 'video';
  const video = bg.el;
  mediaSrc(path).then((src) => {
    if (bg?.el !== video || bg.path !== path) return;
    video.src = src;
    video.play().catch(() => {});
    const pane = views.findIndex((v) => v.body?.contains(video));
    if (pane >= 0) openDoc(path, { pane }); else renderPlayers();
  });
}
function stopVideo() { if (bg) { bg.el.pause(); bg.el.remove(); bg = null; } }
const nowEl = () => (bg && (lastMedia === 'video' || !music.path) ? bg.el : player);
const nowPath = () => (nowEl() === player ? music.path : bg.path);
const skip = (media, seconds) => { if (isFinite(media.duration)) media.currentTime = Math.max(0, Math.min(media.duration, media.currentTime + seconds)); };
// Player controls are icons; the name is in the tooltip and for screen readers.
const round10 = '<path d="M12 5a7.5 7.5 0 1 1-7.5 7.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 1.5v7L7.5 5z"/>';
const ten = '<text x="12" y="15.8" text-anchor="middle" font-size="7.5" font-weight="700" font-family="Helvetica, Arial, sans-serif">10</text>';
const line = (d) => '<path d="' + d + '" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>';
const loop = 'M5 12V9a2 2 0 0 1 2-2h11M15.5 4.5 18 7l-2.5 2.5M19 12v3a2 2 0 0 1-2 2H6M8.5 19.5 6 17l2.5-2.5';
const PLAY_ICONS = {
  play: '<path d="M7 4v16l13-8z"/>',
  pause: '<path d="M6 4h4v16H6zM14 4h4v16h-4z"/>',
  stop: '<path d="M6 6h12v12H6z"/>',
  prev: '<path d="M5 5h2.5v14H5zM20 5v14L9 12z"/>',
  next: '<path d="M16.5 5H19v14h-2.5zM4 5v14l11-7z"/>',
  queue: '<path d="M3 6h12v2H3zM3 11h12v2H3zM3 16h8v2H3zM17 13h2v3h3v2h-3v3h-2v-3h-3v-2h3z"/>',
  queued: '<path d="M3 6h12v2H3zM3 11h12v2H3zM3 16h8v2H3z"/>' + line('M14 17.5l2.5 2.5 5-5'),
  remove: line('M6 6l12 12M18 6L6 18'),
  up: '<path d="M12 7l7 9H5z"/>',
  down: '<path d="M12 17l-7-9h14z"/>',
  top: '<path d="M5 4h14v2.5H5zM12 9l7 9H5z"/>',
  bottom: '<path d="M5 17.5h14V20H5zM12 15L5 6h14z"/>',
  keep: line('M12 4v11M7.5 10.5 12 15l4.5-4.5M5 19.5h14'),
  kept: line('M5 12.5l4.5 4.5L19 7.5M5 20.5h14'),
  fade: line('M3 7c7 0 11 10 18 10M3 17c7 0 11-10 18-10'),   // crossfade: one line going down as the other comes up
  shuffle: line('M3 7h3l9 10h4M3 17h3l3-3.3M12.5 10.3 15 7h4M17 4.5 19.5 7 17 9.5M17 14.5 19.5 17 17 19.5'),
  repeat: line(loop),
  repeat1: line(loop) + '<text x="12" y="14.8" text-anchor="middle" font-size="8" font-weight="700" font-family="Helvetica, Arial, sans-serif">1</text>',
  back10: round10 + ten,
  on10: '<g transform="translate(24 0) scale(-1 1)">' + round10 + '</g>' + ten,
};
function setIcon(b, name, label) {
  if (b.dataset.icon !== name) { b.dataset.icon = name; b.innerHTML = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">' + PLAY_ICONS[name] + '</svg>'; }
  if (label) { b.title = label; b.setAttribute('aria-label', label); }
}
function iconBtn(name, label, cls) { const b = el('button', 'ic' + (cls ? ' ' + cls : '')); setIcon(b, name, label); return b; }
// The button that adds a sound or video file to the queue, or takes it out.
// Every one on the page is kept in step with the queue by paintQueueBtns().
function paintQueueBtn(b) {
  const inQ = queue.includes(b.dataset.q);
  setIcon(b, inQ ? 'queued' : 'queue', inQ ? 'In the queue. Press to take it out.' : 'Add to the queue');
  b.classList.toggle('on', inQ);
}
const paintQueueBtns = () => document.querySelectorAll('button[data-q]').forEach(paintQueueBtn);
// A list of sound files as a tree: the files right at `base` first, then each folder under it as a line that opens
// out (closed to start with, and built only when first opened, so a large library costs nothing until it is looked
// into), its contents indented under it. What is in a folder is never listed as if it were loose beside it. A
// folder that holds one folder and nothing else is one line, "outer / inner".
const musicOpen = new Set();   // the folders open, for as long as the page stays
function musicTree(host, list, base, makeRow) {
  const at = base ? base.length + 1 : 0, own = [], kids = new Map();
  for (const d of list) {
    const rest = d.path.slice(at), cut = rest.indexOf('/');
    if (cut < 0) own.push(d);
    else { const k = rest.slice(0, cut); (kids.get(k) || kids.set(k, []).get(k)).push(d); }
  }
  for (const d of own) host.append(makeRow(d));
  for (const [name, items] of kids) {
    let folder = (base ? base + '/' : '') + name, label = name;
    for (;;) {
      const rest = items.map((d) => d.path.slice(folder.length + 1));
      if (rest.some((r) => !r.includes('/'))) break;
      const first = rest[0].split('/')[0];
      if (!rest.every((r) => r.startsWith(first + '/'))) break;
      folder += '/' + first;
      label += ' / ' + first;
    }
    const det = el('details', 'mtree'), sum = el('summary', '', label), body = el('div', 'kids');
    sum.append(el('small', '', String(items.length)));
    det.append(sum, body);
    const fill = () => { if (!body.firstChild) musicTree(body, items, folder, makeRow); };
    det.open = musicOpen.has(folder);
    if (det.open) fill();
    det.addEventListener('toggle', () => { if (det.open) { musicOpen.add(folder); fill(); } else musicOpen.delete(folder); });
    host.append(det);
  }
}
function queueBtn(path) {
  const b = el('button', 'ic q');
  b.dataset.q = path;
  paintQueueBtn(b);
  b.onclick = (e) => { e.stopPropagation(); toggleQueue(path); };
  return b;
}
function skipButtons(media) {
  const back = iconBtn('back10', 'Back ten seconds'), on = iconBtn('on10', 'Forward ten seconds');
  back.onclick = () => skip(media(), -10);
  on.onclick = () => skip(media(), 10);
  return [back, on];
}
const playable = (path) => net.online || onDevice(path);

async function playTrack(path, start = true) {
  if (!playable(path)) { net.said = 'That track is not on this device, and the server is not reachable.'; renderNet(); return; }
  // A track playing gives way to this one: with crossfade on, it fades out in an element of its own as this fades in.
  const fadeFrom = start && view.crossfade && music.path && !player.paused && !player.ended && player.currentTime > 0.2;
  const fromSilence = start && (!music.path || player.paused || player.ended);   // nothing was playing (12 November 2026, asked)
  endFade();   // a fade still under way ends here: its old track stops
  if (fadeFrom) crossfadeFrom();
  else if (music.url) URL.revokeObjectURL(music.url);
  music.url = null;
  fadeAsked = null;
  let src = '';
  if (onDevice(path)) { const blob = await keptBlob(path); if (blob) src = music.url = URL.createObjectURL(blob); }
  if (!src) src = await srcOf(path);
  music.path = path;
  player.src = src;
  if (start) {
    player.play().catch(() => {});
    if (fading) fadeIn();
    // The last thing opened in each folder it is in: the folder's quick open.
    for (let f = folderOf(path); f; f = folderOf(f)) (state.last ||= {})[f] = path;
    save();
    for (const sum of treeEl.querySelectorAll('summary[data-folder]')) paintQuick(sum);
  }
  if ('mediaSession' in navigator) {
    navigator.mediaSession.metadata = new MediaMetadata({ title: path.split('/').pop(), album: path.split('/').slice(0, -1).join(' / ') });
    // The artwork on the lock screen and in the system's controls: the track's thumbnail, once it is had.
    fileThumb(path).then((u) => { if (u && music.path === path && navigator.mediaSession.metadata) navigator.mediaSession.metadata.artwork = [{ src: new URL(u, location.href).href, sizes: '480x480', type: 'image/jpeg' }]; });
  }
  renderPlayers();
  if (isAudio(activeDoc() || '')) { renderContext(); renderNotes(false); }   // the player's notes are its track's
  // Played from silence on a computer: the player opens in the right pane, beside what is being read, unless a pane
  // shows it already. Not on a phone (one pane: it would cover what is read) or when the player is what is open.
  if (fromSilence && !phone.matches && !state.panes.some((x) => isAudio(x?.active || ''))) openDoc(path, { pane: 0, side: true });
}
// Next, or previous. "Previous" first goes back to the start of the track; a
// second press within three seconds goes to the track before.
// What next and previous step through: the queue, or every sound file if nothing is queued.
const playList = () => (queue.length ? queue : tracks().map((t) => t.path)).filter((p) => docOf(p) && playable(p));
const playPath = (path) => (isVideo(path) ? playVideo(path) : playTrack(path));
// A press on a track's line (in the list, the queue, a folder's page) while something is playing asks first: a line
// is easily pressed by accident, on a phone above all, and what was playing is then lost with its place. Nothing
// playing, or paused: it plays at once. The player's own buttons (next, previous) and the end of a track never ask.
const askEl = el('div', 'ask');
askEl.hidden = true;
document.body.append(askEl);
const closeAsk = () => { askEl.hidden = true; askEl.replaceChildren(); };
askEl.onclick = (e) => { if (e.target === askEl) closeAsk(); };
addEventListener('keydown', (e) => { if (e.key === 'Escape' && !askEl.hidden) closeAsk(); });
function askPlay(path) {
  const now = nowPath(), media = nowEl();
  if (!now || !docOf(now) || media.paused || media.ended) return playPath(path);
  const box = el('div'), row = el('div', 'row'), same = now === path;
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-modal', 'true');
  box.setAttribute('aria-label', same ? 'Start this again?' : 'Play this instead?');
  const said = el('p', '', 'Playing: ');
  said.append(el('b', '', showName(now)));
  const ask = el('p', '', same ? 'Start it again from the beginning?' : 'Play this instead? ');
  if (!same) ask.append(el('b', '', showName(path)));
  const stay = el('button', '', 'Keep playing'), go = el('button', 'main', same ? 'Start again' : 'Play instead');
  stay.onclick = closeAsk;
  go.onclick = () => { closeAsk(); playPath(path); };
  row.append(stay);
  if (!same && !queue.includes(path)) {
    const later = el('button', '', 'Add to queue');
    later.onclick = () => { closeAsk(); toggleQueue(path); };
    row.append(later);
  }
  row.append(go);
  box.append(said, ask, row);
  askEl.replaceChildren(box);
  askEl.hidden = false;
  stay.focus();   // Enter, or a second press in the same spot, changes nothing
}
// `auto`: the track ended by itself, so with repeat off the end of the list is the end.
function stepTrack(dir, auto) {
  const list = playList();
  if (!list.length) return;
  if (dir < 0 && nowEl().currentTime > 3) { nowEl().currentTime = 0; return; }
  const at = list.indexOf(nowPath());
  const to = at < 0 ? (dir > 0 ? 0 : list.length - 1) : at + dir;
  if (auto && repeat === 'off' && to >= list.length) return;
  playPath(list[(to + list.length) % list.length]);
}
// A sound or video file reached its end.
function ended(media) {
  if (repeat === 'one') { media.currentTime = 0; media.play().catch(() => {}); } else stepTrack(1, true);
}
const togglePlay = () => { if (!music.path) { const first = playList()[0]; if (first) playPath(first); } else if (player.paused) player.play().catch(() => {}); else player.pause(); };
const onPlayerEnded = () => ended(player);
const onPlayerPlay = () => { const was = lastMedia; lastMedia = 'music'; if (bg && !bg.el.paused) bg.el.pause(); if (was !== 'music') renderPlayers(); else tickPlayers(); };
const onPlayerPause = () => endFade();   // paused (by its button, a video, the system) in a crossfade: the one ending stops too
const onPlayerTime = () => fadeSoon();
function wirePlayer(a, on) {
  const f = on ? 'addEventListener' : 'removeEventListener';
  a[f]('ended', onPlayerEnded);
  a[f]('play', onPlayerPlay);
  a[f]('pause', onPlayerPause);
  a[f]('timeupdate', onPlayerTime);
  for (const ev of ['play', 'pause', 'timeupdate', 'loadedmetadata', 'durationchange', 'emptied']) a[f](ev, tickPlayers);
}
wirePlayer(player, true);

// ---- crossfade (25 October 2026, asked) -------------------------------------------------------------------------
// With "crossfade" on (the player's own row; view.crossfade, view.fadeSecs: 1 to 12 seconds, this device), a track
// that gives way to another while it plays fades out as the next fades in: on next and previous, on another track
// chosen, and at the end of a track (the next begins that many seconds before it ends; not with repeat one, nor at the
// end of the list with repeat off, nor for a track shorter than twice the fade). The one ending plays on in an element
// of its own, unwired from the player, so nothing is cut short or loaded again; pausing, or another change meanwhile,
// ends the fade at once. Videos are not faded.
let fading = null, fadeAsked = null;   // { from, url, start, t0, timer }; the track the end of which began a fade
const fadeSecs = () => Math.max(1, Math.min(12, Math.round(view.fadeSecs || 4)));
function crossfadeFrom() {
  const from = player;
  wirePlayer(from, false);
  fading = { from, url: music.url, start: from.volume, t0: 0, timer: 0 };
  player = new Audio();
  player.preload = 'auto';
  player.volume = 0;
  wirePlayer(player, true);
}
function fadeIn() {
  const f = fading;
  f.t0 = performance.now();
  // A timer, not animation frames: music plays on with the reader in the background, where frames stop.
  f.timer = setInterval(() => {
    if (fading !== f) return clearInterval(f.timer);
    const k = Math.min(1, (performance.now() - f.t0) / (fadeSecs() * 1000)), full = view.volume ?? 1;
    player.volume = full * k;
    f.from.volume = f.start * (1 - k);
    if (k >= 1) endFade();
  }, 50);
}
function endFade() {
  const f = fading;
  if (!f) return;
  fading = null;
  clearInterval(f.timer);
  f.from.pause();
  f.from.removeAttribute('src');
  f.from.load();
  if (f.url) URL.revokeObjectURL(f.url);
  player.volume = view.volume ?? 1;
}
// Its switch, in the sidebar's small player (asked: there, not in the large one). Pressed when off, it is turned on and
// a flyout over it holds the slider for the fade's length (1 to 12 s), gone again on a press anywhere else or Escape;
// pressed when on, it is turned off.
function fadeBtn() {
  const b = iconBtn('fade', '', 'pl-fade');
  const paint = () => { b.setAttribute('aria-pressed', !!view.crossfade); b.title = view.crossfade ? `Crossfade is on (${fadeSecs()} s): each track fades into the next, at its end and on next or previous. Press to turn it off` : 'Crossfade: fade each track into the next, at its end and on next or previous'; b.setAttribute('aria-label', b.title); };
  paint();
  b.onclick = (e) => {
    e.stopPropagation();
    view.crossfade = !view.crossfade;
    store.set('view', view);
    if (view.crossfade) showFadeFly(b); else { endFade(); closeFadeFly(); }
    paint();
  };
  return b;
}
const fadeFly = el('div');
fadeFly.id = 'fadeFly';
fadeFly.hidden = true;
fadeFly.setAttribute('role', 'dialog');
fadeFly.setAttribute('aria-label', 'Length of the crossfade');
document.body.append(fadeFly);
function closeFadeFly() { fadeFly.hidden = true; fadeFly.replaceChildren(); }
function showFadeFly(anchor) {
  const secs = el('input'), said = el('span', 'said', fadeSecs() + ' s');
  secs.type = 'range'; secs.min = 1; secs.max = 12; secs.step = 1; secs.value = fadeSecs();
  secs.setAttribute('aria-label', 'How long the crossfade is, in seconds');
  secs.oninput = () => { view.fadeSecs = Number(secs.value); said.textContent = secs.value + ' s'; store.set('view', view); };
  fadeFly.replaceChildren(el('span', 'what', 'Crossfade'), secs, said);
  fadeFly.hidden = false;
  const r = anchor.getBoundingClientRect(), w = fadeFly.offsetWidth, h = fadeFly.offsetHeight;
  fadeFly.style.left = Math.max(8, Math.min(r.left - 8, innerWidth - w - 8)) + 'px';
  fadeFly.style.top = (r.top > h + 16 ? r.top - h - 6 : r.bottom + 6) + 'px';
  secs.focus();
}
document.addEventListener('pointerdown', (e) => { if (!fadeFly.hidden && !fadeFly.contains(e.target) && !e.target.closest?.('.pl-fade')) closeFadeFly(); }, true);
addEventListener('keydown', (e) => { if (e.key === 'Escape' && !fadeFly.hidden) closeFadeFly(); });
// Near the end of a track, with crossfade on: the next one begins now.
function fadeSoon() {
  if (!view.crossfade || fading || repeat === 'one' || player.paused || !music.path || !isFinite(player.duration)) return;
  const secs = fadeSecs();
  if (player.duration - player.currentTime > secs || player.duration < secs * 2 || fadeAsked === music.path) return;
  const list = playList(), at = list.indexOf(music.path);
  if (!list.length || (repeat === 'off' && at === list.length - 1)) return;
  fadeAsked = music.path;
  stepTrack(1, true);
}
if ('mediaSession' in navigator) {
  navigator.mediaSession.setActionHandler('previoustrack', () => stepTrack(-1));
  navigator.mediaSession.setActionHandler('nexttrack', () => stepTrack(1));
}
if (view.volume != null) player.volume = view.volume;

function transport(withSeek) {
  const row = el('div', 'pl-row');
  const prev = iconBtn('prev', 'Back to the start; press again for the track before'), play = iconBtn('play', 'Play', 'pl-play'), next = iconBtn('next', 'Next track');
  prev.onclick = () => stepTrack(-1);
  play.onclick = togglePlay;
  next.onclick = () => stepTrack(1);
  const [back, on] = skipButtons(() => player);
  row.append(prev, back, play, on, next);
  if (!withSeek) return row;
  const again = iconBtn(...REPEATS[repeat], repeat === 'off' ? 'off' : '');
  again.onclick = cycleRepeat;
  row.append(shuffleBtn(), again);
  // Keep the track that is playing on this device, or remove its copy.
  if (music.path && !isPending(music.path)) {
    const path = music.path, here = kept.has(path);
    const keep = iconBtn(here ? 'kept' : 'keep', here ? 'This track is on this device. Press to remove the copy.' : 'Keep this track on this device, to play without the server', here ? 'kept' : '');
    keep.disabled = !here && !net.online;
    keep.onclick = () => { keep.disabled = true; if (here) dropCopy(path); else keepCopy(path); };
    row.append(keep);
  }
  const seek = el('input', 'pl-seek');
  seek.type = 'range'; seek.min = 0; seek.max = 1000; seek.value = 0;
  seek.setAttribute('aria-label', 'Position in the track');
  seek.oninput = () => { if (isFinite(player.duration)) player.currentTime = (seek.value / 1000) * player.duration; };
  row.append(seek, el('span', 'pl-time', '0:00 / 0:00'));
  // On a phone the device's own volume buttons do this job.
  if (!touch.matches) {
    const vol = el('input', 'pl-vol');
    vol.type = 'range'; vol.min = 0; vol.max = 100; vol.value = Math.round((view.volume ?? player.volume) * 100);   // not the player's own in a fade
    vol.title = 'Volume';
    vol.setAttribute('aria-label', 'Volume');
    vol.oninput = () => { player.volume = vol.value / 100; view.volume = player.volume; store.set('view', view); };
    row.append(vol);
  }
  return row;
}
function showPlayer(pane, path) {
  const v = views[pane];
  const box = el('div', 'player');
  v.bar.style.width = '0%';
  v.body.replaceChildren(box);
  // Opening the page does not start anything. With nothing loaded yet, this track is made ready, paused.
  if (!music.path) playTrack(path, false); else renderPlayers();
}
// The rows of the queue, in order. `where` adds the folder beside each name (the player has room for it; the sidebar does not).
function queueRows(where) {
  const rows = [];
  for (const p of queue) {
    if (gateOf(p)) continue;   // in a locked folder: not named until it is opened
    const ok = !!docOf(p) && playable(p);
    const row = el('div', 'track' + (p === nowPath() ? ' cur' : '') + (ok ? '' : ' gone'));
    row.dataset.path = p;
    row.tabIndex = 0;
    row.setAttribute('role', 'button');
    row.append(el('span', '', showName(p)));
    if (where) row.append(isVideo(p) ? el('small', '', 'video') : pathLabel(p.split('/').slice(0, -1).join(' / ') || 'top level'));
    // Its place in the queue: to the top, one up, one down, to the bottom.
    const moves = el('div', 'mvs'), first = p === queue[0], last = p === queue[queue.length - 1];
    for (const [icon, label, to, off] of [['top', 'To the top of the queue', 'top', first], ['up', 'One place up', -1, first], ['down', 'One place down', 1, last], ['bottom', 'To the bottom of the queue', 'bottom', last]]) {
      const b = iconBtn(icon, label, 'q mv');
      b.disabled = off;
      b.onclick = (e) => { e.stopPropagation(); moveQueue(p, to); };
      moves.append(b);
    }
    row.append(moves);
    const out = iconBtn('remove', 'Take out of the queue', 'q');
    out.onclick = (e) => { e.stopPropagation(); toggleQueue(p); };
    if (docOf(p) && canKeep(p)) row.append(keepBtn(p));   // keep a copy of it on this device, or remove the copy
    row.append(out);
    row.onclick = () => ok && askPlay(p);
    rows.push(row);
  }
  return rows;
}
const miniQ = { now: null, top: 0 };   // the sidebar's queue: what was playing when it was last drawn, and how far it was scrolled
function renderPlayers() {
  const name = music.path ? music.path.split('/').pop() : 'Nothing playing', dir = music.path ? music.path.split('/').slice(0, -1).join(' / ') || 'top level' : '';
  for (const box of document.querySelectorAll('.player')) {
    box.replaceChildren(el('div', 'now', name), el('div', 'where', dir), transport(true));
    const playing = music.path;   // its artwork (fileThumb), over its name, once it is had
    if (playing) fileThumb(playing).then((u) => { if (u && box.isConnected && music.path === playing && !box.querySelector('img.nowArt')) { const a = thumbImg(playing, u); a.classList.add('nowArt'); box.prepend(a); } });
    if (music.path) box.append(marksRail(music.path));
    // The queue, under the controls: what plays next, in order.
    const qHead = el('h5', 'qhead', 'Queue' + (queue.length ? ' · ' + queue.length : '') + (shuffled ? ' · shuffled' : ''));
    if (queue.length) qHead.append(clearQBtn());
    box.append(qHead);
    if (!queue.length) {
      const none = el('p', 'qnone', 'Nothing queued, so the player goes through every track. Press the queue button on a track or a video to line it up.');
      if (cleared) none.prepend('Queue cleared. ', undoQBtn(), ' ');
      box.append(none);
    }
    box.append(...queueRows(true));
    if (queue.length) {
      const keep = el('button', 'qlink', 'save as a tag…');
      keep.onclick = () => startPick(queue.filter((p) => !gateOf(p)).map((p) => ({ label: p.split('/').pop(), target: encPath(p) })));
      box.append(keep);
    }
    box.append(el('h5', '', 'All tracks'));
    // Folders, each a line that opens out with its contents indented under it, unless "show as a flat list" is chosen.
    const flat = !!state.musicFlat;
    const mode = el('button', 'qlink', flat ? 'group by folder' : 'show as a flat list');
    mode.onclick = () => { state.musicFlat = !flat; save(); renderPlayers(); };
    box.append(mode);
    const trackRow = (t, where) => {
      const here = kept.has(t.path), ok = playable(t.path);
      const row = el('div', 'track' + (t.path === music.path ? ' cur' : '') + (ok ? '' : ' gone'));
      row.dataset.path = t.path;
      row.tabIndex = 0;
      row.setAttribute('role', 'button');
      const st = el('button', 'st' + (here ? ' kept' : ''), here ? '\u25CF' : '\u25CB');
      st.title = here ? 'On this device. Press to remove the copy.' : 'On the server only. Press to keep a copy on this device.';
      st.setAttribute('aria-label', st.title);
      st.onclick = (e) => { e.stopPropagation(); if (here) dropCopy(t.path); else keepCopy(t.path); };
      row.append(st, el('span', '', t.path.split('/').pop()));
      if (where) row.append(pathLabel(t.path.split('/').slice(0, -1).join(' / ') || 'top level'));
      row.append(el('small', '', here ? 'on this device' : ok ? 'server only' : 'not available offline'), queueBtn(t.path));
      row.onclick = () => ok && askPlay(t.path);
      return row;
    };
    const all = tracks().filter(inView);
    if (flat) for (const t of all) box.append(trackRow(t, true));
    else musicTree(box, all, '', (t) => trackRow(t, false));
    if (!tracks().filter(inView).length) box.append(el('p', 'empty', view.onlyKept && tracks().length ? 'No sound files are kept on this device. “Show everything” in the file list brings the rest back.' : 'No sound files in this folder yet.'));
  }
  // The small controls in the sidebar: for the video that is carrying on in
  // the background, or else for the music.
  const mini = $('mini'), video = bg && nowEl() === bg.el;
  mini.hidden = !music.path && !bg;
  if (video) {
    const title = el('a', '', '▶ ' + bg.path.split('/').pop()), row = el('div', 'pl-row');
    const play = iconBtn('play', 'Play', 'v-play'), stop = iconBtn('stop', 'Stop'), [back, on] = skipButtons(() => bg.el);
    title.title = 'Go back to the video';
    title.onclick = () => openDoc(bg.path);
    play.onclick = () => (bg.el.paused ? bg.el.play().catch(() => {}) : bg.el.pause());
    stop.onclick = () => { const here = views.some((v) => v.body.contains(bg.el)); if (here) bg.el.pause(); else stopVideo(); renderPlayers(); };
    row.append(back, play, on, stop);
    if (queue.length) { const next = iconBtn('next', 'Next in the queue'); next.onclick = () => stepTrack(1); row.append(next); }
    row.append(el('span', 'pl-time v-time', ''));
    mini.replaceChildren(title, row);
  } else if (music.path) {
    const title = el('a', '', '♪ ' + name);
    title.title = 'Open the player and playlist to the side; press again to open it in the main pane';
    // The player opens to the right first, leaving what is being read where it is.
    // With the player already there, the next press opens it in the main pane.
    title.onclick = () => openDoc(music.path, isAudio(state.panes[1]?.active) ? { pane: 0 } : { pane: 0, side: true });
    // Beside the name, the same two ways said plainly (12 November 2026, asked): ○ opens the player here, in the main
    // pane; → in the right pane (not on a phone, which shows one pane).
    const head = el('div', 'mini-head'), here = el('button', 'ic mini-open', '○');
    here.title = 'Open the player here';
    here.setAttribute('aria-label', here.title);
    here.onclick = () => openDoc(music.path, { pane: 0 });
    head.append(title, here);
    if (!phone.matches) {
      const side = el('button', 'ic mini-open', '→');
      side.title = 'Open the player in the right pane';
      side.setAttribute('aria-label', side.title);
      side.onclick = () => openDoc(music.path, { pane: 0, side: true });
      head.append(side);
    }
    const row = transport(false);
    row.append(shuffleBtn(), fadeBtn());   // crossfade, on or off; its length in a flyout as it is turned on
    if (canKeep(music.path)) row.append(keepBtn(music.path));   // what is playing, kept on this device
    row.append(el('span', 'pl-time', ''));
    mini.replaceChildren(head, row);
  }
  // The queue, under the small controls: three rows show at a time, the rest by scrolling.
  if (!mini.hidden && queue.length) {
    const list = el('div', 'mini-q'), now = nowPath(), head = el('div', 'mini-qh', 'Up next · ' + queue.length + (shuffled ? ' · shuffled' : ''));
    head.append(clearQBtn());
    list.append(...queueRows(false));
    mini.append(head, list);
    // Keep the place it was scrolled to, unless what is playing has changed.
    const cur = list.querySelector('.cur');
    list.scrollTop = now === miniQ.now || !cur ? miniQ.top : cur.offsetTop;
    miniQ.now = now;
    list.onscroll = () => { miniQ.top = list.scrollTop; };
    miniQ.top = list.scrollTop;
  }
  if (!mini.hidden && !queue.length && cleared) { const head = el('div', 'mini-qh', 'Queue cleared. '); head.append(undoQBtn()); mini.append(head); }
  if (!queueFly.hidden) { const b = document.querySelector(queueFlyAt); if (b) showQueueFly(b); else closeQueueFly(); }
  paintQueueBtns();
  markPlaying();
  tickPlayers();
}
// "clear" beside the queue's heading, in the player and in the sidebar; "undo" once it has been.
function clearQBtn() {
  const b = el('button', 'qclear', 'clear');
  b.title = `Take all ${queue.length} out of the queue (it can be undone)`;
  b.setAttribute('aria-label', 'Clear the queue');
  b.onclick = (e) => { e.stopPropagation(); clearQueue(); };
  return b;
}
function undoQBtn() {
  const b = el('button', 'qclear', 'undo');
  b.title = `Put the ${cleared.queue.length} back in the queue`;
  b.onclick = (e) => { e.stopPropagation(); undoClear(); };
  return b;
}
// Mark the playing track in the file list (the list is not rebuilt for this).
function markPlaying() {
  for (const row of treeEl.querySelectorAll('.playing')) row.classList.remove('playing');
  if (music.path) for (const sum of treeEl.querySelectorAll('.leaf > summary')) if (inLine(sum, music.path)) sum.classList.add('playing');
  // A track that has no line of its own is marked on its folder's music line.
  if (music.path) for (const row of treeEl.querySelectorAll('.file')) if (row.dataset.path === music.path || (folderOf(music.path) && row.dataset.path === musicLine(folderOf(music.path)))) row.classList.add('playing');
}
function tickPlayers() {
  for (const b of document.querySelectorAll('.pl-play')) setIcon(b, player.paused ? 'play' : 'pause', player.paused ? 'Play' : 'Pause');
  for (const t of document.querySelectorAll('.pl-time:not(.v-time)')) t.textContent = clock(player.currentTime) + ' / ' + clock(player.duration);
  for (const b of document.querySelectorAll('.v-play')) setIcon(b, bg && !bg.el.paused ? 'pause' : 'play', bg && !bg.el.paused ? 'Pause' : 'Play');
  for (const t of document.querySelectorAll('.v-time')) if (bg) t.textContent = clock(bg.el.currentTime) + ' / ' + clock(bg.el.duration);
  for (const sk of document.querySelectorAll('.pl-seek')) if (document.activeElement !== sk) sk.value = isFinite(player.duration) && player.duration ? (player.currentTime / player.duration) * 1000 : 0;
  tickRails();
}

// ---- moments of a sound or video file --------------------------------------------------------
// A note, or a mark (a highlight with nothing written yet), can be on a moment of a sound or video file the hub
// serves, or on a stretch of it: `media: { t, end }`, in seconds from its start. Under a video, and in the player
// under its controls, a timeline shows where they are: a pin for each moment, a band for each stretch, in the colour of
// its highlight type, and the note being passed beside it as it plays. Pressing a pin goes there and brings up the
// swatches, as pressing a highlight does; "mark" (or M) is on where it is playing; dragging along the timeline is on
// that stretch, as selecting words is in a document; "end at" makes the moment the note box is on (or the mark chosen)
// run on to where it is playing. Pins nearer than a pin's width are drawn as one, with a count. The mark chosen (or the
// moment held for the next note) has a grip at each end, to drag either end anywhere without playing to it (`retime`).
// What is playing a file: the video kept alive, or the music player; null if neither has it.
const mediaFor = (path) => (bg && bg.path === path ? bg.el : music.path && music.path === path ? player : null);
const lengthOf = (path) => { const m = mediaFor(path); return m && Number.isFinite(m.duration) && m.duration > 0 ? m.duration : 0; };
// The document the notes are on: the one open, or, for the player, the track it has (next and previous change it).
const notesDoc = () => { const d = activeDoc(); return d && isAudio(d) && music.path && docOf(music.path) ? music.path : d; };
// Go to a moment of a file: in what is playing it, or, for a sound file, by making it the track. `play` starts it
// from there; otherwise it stays playing or paused, as it was.
async function seekMedia(path, t, play) {
  let media = mediaFor(path);
  if (!media && isAudio(path) && playable(path)) { await playTrack(path, false); media = mediaFor(path); }
  if (!media || !Number.isFinite(t)) return;
  const go = () => {
    if (mediaFor(path) !== media) return;   // something else was put in its place meanwhile
    media.currentTime = lengthOf(path) ? Math.min(t, lengthOf(path)) : t;
    if (play) media.play().catch(() => {});
    tickPlayers();
  };
  if (media.readyState >= 1) go(); else media.addEventListener('loadedmetadata', go, { once: true });
}
// The timelines on the page (js/marks.js draws them), each for one file. One is let go once it is off the page: the
// player draws its own afresh whenever it changes.
const rails = new Set();
function marksRail(path) {
  const rail = timeline({
    length: () => lengthOf(path),
    now: () => mediaFor(path)?.currentTime || 0,
    marks: () => notes.filter((n) => n.doc === path),
    held: () => (pendingTime?.path === path ? pendingTime : null),
    active: () => activeHl,
    endable: () => endable(path),
    colour: (n) => (n.type ? typeOf(n.type).color : ''),
    label: (n, most) => (n.text ? clip(n.text, most) : typeOf(n.type).name),
    seek: (t) => seekMedia(path, t),
    mark: (rect) => markNow(path, rect),
    pick: (span, rect) => { holdTime({ path, ...span }); showFlyout(rect); },
    choose: (n, rect) => selectHighlight(n.id, rect),
    show: (n) => showNote(n.id),
    endAt: () => endAt(path),
    retime: (n, span) => retime(n, span),
    rehold: (span) => { if (pendingTime?.path === path) { pendingTime = { path, ...span }; renderContext(); paintRails(); } },
    adjustable: (n) => !n.quote,
    markTitle: 'Mark where it is playing (M): a highlight on this moment, or a note',
  });
  rail.root.dataset.path = path;
  rails.add(rail);
  return rail.root;
}
// The next note, or highlight, is to be on this moment (or stretch) of a file: what was pending is let go.
function holdTime(at) {
  pendingQuote = '';
  dropPendingMg();
  activeHl = null;
  pendingTime = at;
  renderContext();
}
function markNow(path, near) {
  const media = mediaFor(path);
  if (!media || media.readyState < 1) return;
  holdTime({ path, t: ms(media.currentTime) });
  showFlyout(near);
}
// Where a stretch could start that "end at" would end: the moment the note box is on, or the mark chosen, if on this file.
function endable(path) {
  if (pendingTime) return pendingTime.path === path ? pendingTime : null;
  const hl = hlNote();
  return hl && hl.doc === path && timed(hl) && !hl.quote ? { path, t: hl.media.t, id: hl.id, src: hl.media.src } : null;
}
function endAt(path) {
  const from = endable(path), m = mediaFor(path);
  if (!from || !m || !(m.currentTime > from.t + 0.5)) return;
  const end = ms(m.currentTime);
  if (!from.id) { pendingTime.end = end; return void renderContext(); }
  noteOp({ kind: 'set', id: from.id, fields: { media: { t: from.t, end, ...(from.src ? { src: from.src } : {}) }, headingText: atLabel({ t: from.t, end }) } }).then(renderContext);   // where it is on the web, if it came from there, stays
}
// A grip of a mark's timeline was dragged: the mark is on that moment or stretch now (`span`: { t, end }, no `end` a
// moment). Where it is on the web, if it came from there, stays.
function retime(n, span) {
  const media = { ...span, ...(n.media?.src ? { src: n.media.src } : {}) };
  noteOp({ kind: 'set', id: n.id, fields: { media, headingText: atLabel(span) } }).then(() => { renderContext(); paintRails(); });
  paintRails();
}
// The pins and bands on every timeline shown, from the notes as they are now; and what moves as it plays. A timeline is
// put on the page in the same step it is made (nothing draws in between), so one that is not on the page has left it.
function eachRail(fn) {
  for (const r of rails) {
    if (r.root.isConnected) fn(r);
    else { r.destroy(); rails.delete(r); }
  }
}
const paintRails = () => eachRail((r) => r.paint());
const tickRails = () => eachRail((r) => r.tick());
// M marks where the file open is playing, as "mark" does (not while typing).
document.addEventListener('keydown', (e) => {
  if ((e.key !== 'm' && e.key !== 'M') || e.altKey || e.ctrlKey || e.metaKey) return;
  if (e.target.matches?.('input, textarea, select, [contenteditable]') || gateOpen()) return;
  const rail = views[state.active]?.body.querySelector('.tl');
  if (!rail) return;
  e.preventDefault();
  markNow(rail.dataset.path, rail.querySelector('.tl-mark').getBoundingClientRect());
});

// Pictures, video and sound. A picture starts fitted to the pane; clicking it
// (or the button) switches to its real size, keeping the clicked spot in place.
//
// On a phone the viewer is a lightbox: it takes the whole screen (the top bar
// and the tabs give way, the note box stays below it), so its bar carries its
// own way to the notes and its own close. A picture at its real size there is
// "immersive": the screen is the picture, with the bar, the arrows and the reel
// laid over it, and the browser's own bars put away where the browser allows.
// That is kept while stepping from one picture to the next.
let immersive = false;
function setImmersive(on) {
  on = on && phone.matches;
  if (immersive === on) return;
  immersive = on;
  document.body.classList.toggle('immersive', on);
  if (on) document.documentElement.requestFullscreen?.({ navigationUI: 'hide' })?.catch(() => {});   // an iPhone has none: the page alone is filled
  else if (document.fullscreenElement) document.exitFullscreen?.()?.catch(() => {});
}
// Full screen left by the device's own gesture or key: the picture goes back to fitting.
document.addEventListener('fullscreenchange', () => {
  if (document.fullscreenElement || !immersive) return;
  const box = views[state.active]?.body.querySelector(':scope > .viewer.lb');
  if (box?.unzoom) box.unzoom(); else setImmersive(false);
});
function lightboxSync() {
  const on = !!views[state.active]?.body.querySelector(':scope > .viewer.lb');
  document.body.classList.toggle('lightbox', on);
  if (!on) setImmersive(false);
}
// Close leaves the pictures altogether: back past the ones stepped through, to the page they were opened from.
function lightboxBtns(pane) {
  const filesB = el('button', 'lbOnly lbFiles'), notesB = el('button', 'lbOnly', 'notes'), x = el('button', 'lbOnly x', '×');
  // The file list, or with no list the search (see drawer): a sign, not a word, so the bar keeps to one line with up in it.
  if (seekOn()) filesB.innerHTML = SEEK_ICON; else filesB.textContent = '☰';
  filesB.title = seekOn() ? 'Search' : 'Files and outline';
  filesB.setAttribute('aria-label', filesB.title);
  filesB.onclick = () => drawer('side');   // the bar at the top, with its buttons, is put away while a picture fills the screen
  notesB.onclick = () => drawer('right');
  x.title = 'Close';
  x.setAttribute('aria-label', 'Close');
  x.onclick = () => {
    setImmersive(false);
    const t = trail[pane] || [];
    while (t.length && (isImage(t[t.length - 1].path) || isVideo(t[t.length - 1].path))) t.pop();   // places, not paths: see paneSpot
    if (backTo(pane)) goBack(pane); else closeTab(pane, state.panes[pane].active);
  };
  return [filesB, notesB, x, upButton(pane, state.panes[pane].active, 'lbOnly upL')];   // up: beside the way out (see the style sheet)
}
// One of the hub's own files, by itself: what "open in new tab" opens on a picture's, a video's or a PDF's bar, and a
// link in a document to a file the reader does not show. In a browser that is a new tab, and the browser's own way
// back. Installed on a phone's home screen there are no tabs, and nothing on the screen but the page: the file would
// take the reader's place with no way back but closing the app. There it is shown over the reader instead, under a
// bar with a way back (the phone's own back swipe closes it too), and a way to hand it to the device: the share
// sheet, to save it in Files or open it in Books.
const installed = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
function openOut(url, name, e) {
  if (!installed()) { if (!e) window.open(url, '_blank', 'noopener'); return; }   // a link opens its own tab
  e?.preventDefault();
  document.querySelector('.outView')?.remove();
  const box = el('div', 'outView'), bar = el('div', 'outBar'), back = el('button', 'outBack', '\u2039 Back to the reader'), frame = el('iframe');
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-label', name || 'File');
  const close = () => { box.remove(); removeEventListener('popstate', onPop); };
  const onPop = () => close();
  back.onclick = () => { if (history.state?.outView) history.back(); else close(); };
  history.pushState({ ...(history.state || {}), outView: true }, '');
  addEventListener('popstate', onPop);
  bar.append(back, el('span', '', name || ''));
  if (navigator.share) {
    // Fetched as it is shown, so the press on "share" still counts as a press by the time the file is there.
    const share = el('button', '', 'share or save\u2026'), got = fetch(url).then((r) => (r.ok ? r.blob() : null)).catch(() => null);
    share.onclick = async () => {
      const blob = await got;
      const file = blob && new File([blob], name || 'file', { type: blob.type });
      try { await navigator.share(file && navigator.canShare?.({ files: [file] }) ? { files: [file] } : { url: new URL(url, location.href).href }); } catch { /* closed, or not allowed */ }
    };
    bar.append(share);
  }
  frame.src = url;
  frame.title = name || 'File';
  box.append(bar, frame);
  document.body.append(box);
  back.focus();
}
// A swipe across a picture, or across the space around a video, steps to the one before or after, as the arrows do,
// and the picture follows the finger while it moves: once a move is plainly sideways (10px), the picture goes with it
// (held back to a third at the first or last, where there is nothing to step to); let go past a quarter of the width,
// or flicked, it slides off that side and the next one comes in from the other (`lbEnter`, in showMedia); else it
// goes back. The move is the reader's, not the browser's (a fitted stage pans up and down only, and a sideways move is
// not passed on), so the browser never takes it for its own back or forward. Not while the picture is at its own size
// or pinched larger (a drag then moves over it), nor from a phone's edges (its drawers come in from there), nor along a
// video's controls at its foot. A trackpad's two-finger swipe sideways steps too; it glides on after the fingers lift:
// the glide is let go by before the next swipe counts, though the stage it lands on is a new one (`glide` outlives it).
const glide = { sum: 0, done: false, quiet: 0 };
let lbEnter = 0;   // the side the next picture comes in from (1: the right), set by a swipe that stepped
function swipeSteps(wrap, stage, step, can) {
  const loose = () => stage.classList.contains('fit') && !stage.classList.contains('pinched');
  const media = () => stage.querySelector(':scope > img, :scope > video');
  const move = (m, x, ms) => { m.style.transition = ms ? `transform ${ms}ms ease-out, opacity ${ms}ms ease-out` : 'none'; m.style.transform = x ? `translateX(${x}px)` : ''; m.style.opacity = x ? String(Math.max(0.35, 1 - Math.abs(x) / (stage.clientWidth * 1.5))) : ''; };
  let s = null;
  wrap.addEventListener('touchstart', (e) => {
    s = null;
    const t = e.touches[0];
    if (e.touches.length !== 1 || !loose() || e.target.closest('button') || (phone.matches && (t.clientX < 24 || t.clientX > innerWidth - 24))) return;
    if (e.target.tagName === 'VIDEO' && t.clientY > e.target.getBoundingClientRect().bottom - 64) return;
    s = { x: t.clientX, y: t.clientY, at: Date.now(), drag: false, dx: 0, last: [t.clientX, Date.now()], v: 0 };
  }, { passive: true });
  wrap.addEventListener('touchmove', (e) => {
    if (!s) return;
    if (e.touches.length !== 1) { const m = media(); if (s.drag && m) move(m, 0, 150); s = null; return; }   // a second finger: a pinch, not a swipe
    const t = e.touches[0], dx = t.clientX - s.x, dy = t.clientY - s.y;
    if (!s.drag) {
      if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) { s = null; return; }   // up and down: not a swipe
      if (Math.abs(dx) < 10) return;
      s.drag = true;
    }
    if (e.cancelable) e.preventDefault();
    const now = Date.now(), dt = now - s.last[1];
    if (dt > 0) s.v = (t.clientX - s.last[0]) / dt;
    s.last = [t.clientX, now];
    s.dx = dx;
    const m = media();
    if (m) move(m, can(dx < 0 ? 1 : -1) ? dx : dx / 3, 0);
  }, { passive: false });
  const end = (e) => {
    const from = s;
    s = null;
    if (!from || e.touches?.length) return;
    const m = media(), t = e.changedTouches?.[0];
    const dx = from.drag ? from.dx : t ? t.clientX - from.x : 0, dir = dx < 0 ? 1 : -1, w = stage.clientWidth || innerWidth;
    // Far enough, or quick: a quarter of the width, or a flick (50px or more at half a pixel a millisecond).
    const goes = from.drag && can(dir) && (Math.abs(dx) > w / 4 || (Math.abs(dx) >= 50 && Math.abs(from.v) > 0.5 && Math.sign(from.v) === -dir));
    // Without a drag seen (no moves came), a quick sideways move of 50px still steps, as before.
    const quick = !from.drag && t && Math.abs(dx) >= 50 && Math.abs(t.clientY - from.y) <= Math.abs(dx) * 0.6 && Date.now() - from.at <= 800 && can(dir);
    if (goes) {
      if (m) move(m, -dir * w, 160);
      lbEnter = dir;
      setTimeout(() => step(dir), m ? 150 : 0);
    } else if (quick) { lbEnter = dir; step(dir); }
    else if (m && from.drag) move(m, 0, 180);
  };
  wrap.addEventListener('touchend', end, { passive: true });
  wrap.addEventListener('touchcancel', end, { passive: true });
  wrap.addEventListener('wheel', (e) => {
    if (!loose() || Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
    e.preventDefault();   // the browser's own back and forward are not what a swipe over a picture means here
    clearTimeout(glide.quiet);
    glide.quiet = setTimeout(() => { glide.sum = 0; glide.done = false; }, 200);
    if (glide.done) return;
    glide.sum += e.deltaX * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? innerWidth : 1);   // pixels, lines or pages
    if (Math.abs(glide.sum) > 60) { glide.done = true; step(glide.sum > 0 ? 1 : -1); }
  }, { passive: false });
}
function showMedia(pane, path) {
  const v = views[pane], url = rawUrl(path);
  const box = el('div', 'viewer lb'), bar = el('div', 'viewbar'), stage = el('div', 'stage fit');
  bar.append(el('span', '', path.split('/').pop()));
  const open = el('a', '', 'open');
  open.append(el('i', '', ' in new tab'));   // dropped in a phone's lightbox, where the bar has no room for it
  open.href = url;
  open.target = '_blank';
  open.rel = 'noopener';
  open.onclick = (e) => openOut(url, path.split('/').pop(), e);
  if (isImage(path)) {
    const img = el('img');
    img.alt = path.split('/').pop();
    img.decoding = 'async';
    const size = el('button', '', 'full size');
    const setFit = (fit, at) => {
      // Where the pointer is, as a fraction of the picture, so that spot stays put.
      // (Fitted, the picture is drawn in the middle of a box the size of the stage: the fraction is of what is drawn, not of the box.)
      const frame = img.getBoundingClientRect(), s = stage.getBoundingClientRect();
      const k = stage.classList.contains('fit') && img.naturalWidth ? Math.min(frame.width / img.naturalWidth, frame.height / img.naturalHeight) : 0;
      const r = k ? { left: frame.left + (frame.width - img.naturalWidth * k) / 2, top: frame.top + (frame.height - img.naturalHeight * k) / 2, width: img.naturalWidth * k, height: img.naturalHeight * k } : frame;
      const clamp = (x) => Math.min(1, Math.max(0, x));
      const fx = at ? clamp((at.clientX - r.left) / r.width) : 0.5, fy = at ? clamp((at.clientY - r.top) / r.height) : 0.5;
      const px = at ? at.clientX - s.left : s.width / 2, py = at ? at.clientY - s.top : s.height / 2;
      unpinch(stage);   // a pinch is let go: the two sizes are the picture's own and the window's
      stage.classList.toggle('fit', fit);
      size.textContent = fit ? 'full size' : 'fit to window';
      setImmersive(!fit);
      if (!fit) { stage.scrollLeft = fx * img.naturalWidth - px; stage.scrollTop = fy * img.naturalHeight - py; }
    };
    box.unzoom = () => setFit(true);
    // Stepped to from a picture at its real size on a phone: this one opens the same way, on its middle.
    if (immersive) { stage.classList.remove('fit'); size.textContent = 'fit to window'; }
    img.onload = () => {
      bar.firstChild.textContent = `${img.alt}  ·  ${img.naturalWidth} × ${img.naturalHeight}`;
      if (!stage.classList.contains('fit')) { stage.scrollLeft = (stage.scrollWidth - stage.clientWidth) / 2; stage.scrollTop = (stage.scrollHeight - stage.clientHeight) / 2; }
    };
    img.onclick = (e) => setFit(!stage.classList.contains('fit'), e);
    size.onclick = () => setFit(!stage.classList.contains('fit'));
    mediaSrc(path).then((src) => { img.src = src; });
    stage.append(img);
    bar.append(size);
  } else if (isVideo(path)) {
    // Coming back to the video that carried on in the background: the same element, still playing.
    let video = bg && bg.path === path ? bg.el : null;
    if (!video) {
      stopVideo();
      video = makeVideo();
      mediaSrc(path).then((src) => { video.src = src; });
      bg = { el: video, path };
    }
    const playing = !video.paused;
    queueMicrotask(() => { if (playing) video.play().catch(() => {}); });
    const full = el('button', '', 'full screen');
    full.onclick = () => (video.requestFullscreen || video.webkitEnterFullscreen)?.call(video);
    // A video always fits; reached while the pictures were filling the screen, it offers the way back out.
    const unzoom = el('button', 'immOnly', 'fit to window');
    unzoom.onclick = box.unzoom = () => setImmersive(false);
    stage.append(video);
    bar.append(queueBtn(path), full, unzoom);
  } else {
    const audio = el('audio');
    audio.controls = true;
    audio.preload = 'metadata';
    audio.src = url;
    stage.append(audio);
  }
  bar.append(keepBtn(path));
  if (!hub.url) bar.append(open);   // a tab of its own could not show this device's token to another hub
  bar.append(...lightboxBtns(pane));
  // The other pictures and videos in the same folder: arrows to the one before
  // and the one after, and a reel of the few on either side to jump to.
  const around = isImage(path) || isVideo(path) ? docs.filter((d) => (isImage(d.path) || isVideo(d.path)) && folderOf(d.path) === folderOf(path) && inView(d) && !gateOf(d.path)) : [];
  const at = around.findIndex((d) => d.path === path);
  const wrap = el('div', 'stagewrap');
  wrap.append(stage);
  box.append(bar, wrap);
  // Stepped to by a swipe: the picture comes in from the side the finger went away from. A video carried on in the
  // background is the same element as before, so whatever a swipe left on it is taken off first.
  {
    const m = stage.querySelector(':scope > img, :scope > video'), from = lbEnter;
    lbEnter = 0;
    if (m) { m.style.transition = 'none'; m.style.transform = ''; m.style.opacity = ''; }
    if (m && from && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      m.style.transform = `translateX(${from * 40}%)`;
      m.style.opacity = '0.35';
      requestAnimationFrame(() => requestAnimationFrame(() => { m.style.transition = 'transform 200ms ease-out, opacity 200ms ease-out'; m.style.transform = ''; m.style.opacity = ''; }));
    }
  }
  if (isVideo(path)) box.append(marksRail(path));   // the notes on it, along its length
  if (at >= 0 && around.length > 1) {
    const go = (i) => around[i] && openDoc(around[i].path, { pane });
    box.step = (dir) => go(at + dir);   // for the arrow keys
    swipeSteps(wrap, stage, box.step, (dir) => !!around[at + dir]);
    bar.firstChild.after(el('small', '', `${at + 1} of ${around.length}`));
    for (const [dir, sign, label] of [[-1, '‹', 'Previous in this folder (←)'], [1, '›', 'Next in this folder (→)']]) {
      const b = el('button', 'step ' + (dir < 0 ? 'prev' : 'next'), sign);
      b.title = label;
      b.setAttribute('aria-label', label);
      b.disabled = !around[at + dir];
      b.onclick = () => go(at + dir);
      wrap.append(b);
    }
    const reel = el('div', 'reel');
    for (let i = Math.max(0, at - 4); i <= Math.min(around.length - 1, at + 4); i++) {
      const d = around[i], t = el('div', 'thumb' + (i === at ? ' cur' : ''));
      t.dataset.path = d.path;
      t.tabIndex = 0;
      t.setAttribute('role', 'button');
      t.title = d.path.split('/').pop();
      if (i === at) t.setAttribute('aria-current', 'true');
      if (isImage(d.path)) { const small = el('img'); small.loading = 'lazy'; small.alt = ''; mediaSrc(d.path).then((src) => { small.src = src; }); t.append(small); }
      else t.append(videoThumb(d.path));
      t.onclick = () => go(i);
      reel.append(t);
    }
    box.append(reel);
  }
  v.bar.style.width = '0%';
  v.body.replaceChildren(box);
  // A reel wider than the screen is scrolled to have the current one in its middle.
  const reel = box.querySelector('.reel'), cur = reel?.querySelector('.cur');
  if (cur) { const r = reel.getBoundingClientRect(), c = cur.getBoundingClientRect(); reel.scrollLeft += c.left + c.width / 2 - (r.left + r.width / 2); }
}
// A PDF's pages are drawn by the reader itself, with PDF.js (see drawPdf):
// drawn here, words on a page can be selected, highlighted and written about,
// as in any other document. "reader" in the bar hands the PDF to the browser's
// own PDF viewer, in a frame, and back; it stays as chosen. In a frame nothing
// can be highlighted, and a phone's browser has no viewer for one (an iPhone
// or iPad draws the first page only, as a picture; Android's draws nothing).
// A PDF's pages are fixed drawings. Drawn here, "theme" in the bar gives them
// the pane's theme all the same: the paper is recoloured to the theme's paper
// and the ink to its ink, and the pictures are left as they are (the document
// engine says where they are). Off, the PDF is as it was made. It is on under
// a dark theme and off under a light one until the button is pressed; after
// that it stays as chosen, for every PDF on this device. Until the engine has
// the file, a dark theme's pages are turned inside out instead, pictures and all.
// In a frame the pages cannot be recoloured: the button there is "night", which
// turns the colours inside out, and is kept apart from "theme".
// Without the server (or for another hub's file, which a frame may not be
// given), the copy kept on this device is drawn the same way, read from the
// device a piece at a time: PDF.js itself is among what the service worker
// keeps (sw.js), so that needs no server either.
// The document engine (marginalia-engine: Rust as WebAssembly, in a worker of its own) reads a PDF's text with a box
// for every character, and makes the anchor a highlight is found again by. With it come the selection that is drawn
// here (double-press a word, drag its two handles), the layer highlights are drawn in, and the recolouring of pages.
// Fetched the first time a PDF is drawn here; without it a PDF is still drawn, and nothing on it can be selected.
let mgLib = null;
const marginalia = () => (mgLib ||= Promise.all(['index', 'selection', 'themes', 'find'].map((m) => import(`${MG}${m}.js`))).then((parts) => {
  for (const sheet of ['ui.css', 'find.css']) {
    const css = el('link');
    css.rel = 'stylesheet';
    css.href = MG + sheet;
    document.head.append(css);
  }
  return Object.assign({}, ...parts);
}).catch((e) => { mgLib = null; throw e; }));
// A PDF's file, for the engine, which reads it in place: the copy kept on this device, or the whole file from the server.
const pdfBlob = async (path) => (onDevice(path) ? await keptBlob(path) : null) || call(rawUrl(path)).then((r) => (r.ok ? r.blob() : null));
// The file's SHA-256 is what the engine knows it by. Working it out reads the whole file, so it is remembered.
const mgPrints = () => store.get('mgPrints:' + config.root) || {};
// A book (an .epub) is opened in the engine while one of its pages is open. From this hub the engine reads it from the
// server a piece at a time (engine.open({ url })): the end of the zip and its directory, then each chapter as it is
// drawn, never the whole file. A page of the book is then drawn from the engine (bookChapter): rebuilt from what is
// allowed, its text the engine's own letter for letter, so each highlight is placed by the engine's anchor (kept on
// the note as `mg`, beside the reader's own `anchor`): by the words and those around them, and their place in the
// chapter and in the book's own structure. So a highlight is still found when the book's text has changed a little,
// and means the same to anything else that reads the engine's anchors. With no engine (no server in reach, or a server
// from before it had one), a page is drawn as the server sends it and the reader's own anchor is all there is; where
// such a page's text is still the engine's (see bookSpot), new highlights get the engine's anchor all the same. From
// another hub, the book is fetched whole for the engine (the engine's own worker reads only what is in the browser).
const bookEngines = new Map();   // book -> a promise of { engine, print (a promise of the file's SHA-256, or null), units: page -> its number, texts: number -> its text }, or of null
const bookOpen = new Map();      // book -> the same, once it is there
const bookFailed = new Map();    // book -> when the engine last could not be had for it: not asked for again within the minute
// A file on this server is opened in the engine with a stand-in for its SHA-256 (which the engine would otherwise work
// out by reading the whole file), and the real one is asked of the server.
const ZERO_PRINT = '0'.repeat(64);
// A file's SHA-256 as the server works it out, where the file is; remembered here with the file's size. null if it cannot be had.
async function serverPrint(path) {
  try {
    const { size, sha256 } = await api('/api/sha256?path=' + encodeURIComponent(path));
    const prints = mgPrints();
    if (prints[path]?.print !== sha256 || prints[path]?.size !== size) store.set('mgPrints:' + config.root, { ...prints, [path]: { size, print: sha256 } });
    return sha256;
  } catch { return null; }
}
function bookEngine(book) {
  if (bookEngines.has(book)) return bookEngines.get(book);
  if (Date.now() - (bookFailed.get(book) || 0) < 60000) return Promise.resolve(null);
  const opening = (async () => {
    let engine = null;
    try {
      if (!net.online) return null;
      const lib = await marginalia();
      let summary, print;
      if (!hub.url) {
        engine = new lib.Engine();
        summary = await engine.open({ url: rawUrl(book) }, { fingerprint: ZERO_PRINT });
        print = serverPrint(book);
      } else {
        const blob = await call(rawUrl(book), { quiet: true }).then((r) => (r.ok ? r.blob() : null));
        if (!blob || bookEngines.get(book) !== opening) return null;
        engine = new lib.Engine();
        const prints = mgPrints(), known = prints[book];
        summary = await engine.open(blob, known?.size === blob.size ? { fingerprint: known.print } : {});
        if (known?.print !== summary.info.fingerprint || known.size !== blob.size) store.set('mgPrints:' + config.root, { ...prints, [book]: { size: blob.size, print: summary.info.fingerprint } });
        print = Promise.resolve(summary.info.fingerprint);
      }
      if (bookEngines.get(book) !== opening) { engine.close(); return null; }   // the book was left meanwhile
      const rec = { engine, print, units: new Map(summary.units.map((u, i) => [book + '/' + u.href, i])), texts: new Map() };
      engine.onBroken = () => { if (bookOpen.get(book) === rec) { bookOpen.delete(book); bookEngines.delete(book); } };
      bookOpen.set(book, rec);
      return rec;
    } catch (e) {
      engine?.close();
      console.warn('The document engine did not open ' + book + ': its highlights are placed by the reader alone.', e?.code || e);
      return null;
    }
  })();
  bookEngines.set(book, opening);
  opening.then((rec) => { if (!rec && bookEngines.get(book) === opening) { bookEngines.delete(book); bookFailed.set(book, Date.now()); } });   // not had this time: asked for again later
  return opening;
}
// A book none of whose pages is being read any more is closed: the engine holds its file, and a worker, until then.
function sweepBooks() {
  for (const [book, opening] of bookEngines) {
    if (state.panes.some((p) => inBook(book, p.active))) continue;
    bookEngines.delete(book);
    bookOpen.delete(book);
    opening.then((rec) => { if (!rec) return; rec.closed = true; rec.ahead = null; rec.engine.close(); });
  }
}
// Where each piece of a page's text begins in the page's whole text, which is what the engine counts in.
// Text in <script>, <style> and <noscript> is not part of it, for the engine as for the page's map (domMap).
const VISIBLE = { acceptNode: (n) => (/^(SCRIPT|STYLE|NOSCRIPT)$/i.test(n.parentNode.nodeName) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT) };
function rawIndex(article) {
  const walker = article.ownerDocument.createTreeWalker(article, NodeFilter.SHOW_TEXT, VISIBLE), starts = new Map();
  let text = '', node;
  while ((node = walker.nextNode())) { starts.set(node, text.length); text += node.data; }
  return { text, starts };
}
// The engine for the page of a book that `article` is, if it is there and has the same text for it: { rec, unit, raw }.
function bookSpot(article, path) {
  const rec = isBookPage(path) ? bookOpen.get(bookOf(path)) : null, unit = rec?.units.get(path);
  if (unit == null || !rec.texts.has(unit)) return null;
  const raw = rawIndex(article);
  return raw.text === rec.texts.get(unit) ? { rec, unit, raw } : null;
}
// A page of a book as the engine makes it, for its frame: { root, sheets, urls, text }. The markup is rebuilt from
// what is allowed (no scripts, forms or frames; links and pictures named by the engine, not followed by the browser),
// with every HTML entity resolved, and its text is the engine's own. The book's style sheets come with it, and the
// pictures and fonts they name are given addresses on this device (`urls`), let go with the page (drawDoc). null where
// the engine cannot be had within a few seconds or cannot make this page: the page is then drawn as the server sends it.
async function bookChapter(path) {
  const rec = await Promise.race([bookEngine(bookOf(path)), new Promise((ok) => setTimeout(ok, 6000, null))]);
  const unit = rec?.units.get(path);
  if (unit == null) return null;
  const urls = [], made = new Map();
  try {
    // The page after the one being read is asked of the engine ahead of time (below), so turning to it does not wait on
    // the hub: reading a chapter out of the book takes a round of requests. One page is held, no more.
    const ahead = rec.ahead?.unit === unit ? await rec.ahead.cv : null;
    rec.ahead = null;
    const cv = ahead || (await rec.engine.chapter(unit));
    const parsed = new DOMParser().parseFromString(cv.html, 'application/xhtml+xml');
    if (parsed.getElementsByTagName('parsererror').length) return null;
    // A file in the book (a picture, a font), as an address here.
    const address = (file) => {
      if (!made.has(file)) made.set(file, rec.engine.resource(file).then(({ bytes, mediaType }) => { const u = URL.createObjectURL(new Blob([bytes], { type: mediaType })); urls.push(u); return u; }, () => ''));
      return made.get(file);
    };
    // The engine writes a file a style sheet names as url("mg-res:<file>"), and the page's <body> as :host, since its
    // own reader puts a page in a shadow root. Here the page is a document of its own.
    const sheet = async (css) => {
      const files = [...new Set([...css.matchAll(/mg-res:([^"')\s]+)/g)].map((m) => m[1]))];
      const at = new Map(await Promise.all(files.map(async (f) => [f, await address(f)])));
      return css.replace(/mg-res:([^"')\s]+)/g, (_, f) => at.get(f) || '').replace(/:host\(([^)]*)\)/g, 'body$1').replace(/:host\b/g, 'body');
    };
    const sheets = [];
    for (const file of cv.stylesheets) {
      try { sheets.push(await sheet(new TextDecoder().decode((await rec.engine.resource(file)).bytes))); } catch { /* a style sheet the book names and does not hold */ }
    }
    for (const css of cv.styles) sheets.push(await sheet(css));
    const root = parsed.documentElement;
    await Promise.all([...root.querySelectorAll('[data-mg-src], [data-mg-poster]')].map(async (m) => {
      const src = m.getAttribute('data-mg-src'), poster = m.getAttribute('data-mg-poster');
      if (src) { const u = await address(src); if (u) m.setAttribute(m.namespaceURI === 'http://www.w3.org/2000/svg' ? 'href' : 'src', u); }
      if (poster) { const u = await address(poster); if (u) m.setAttribute('poster', u); }
    }));
    rec.texts.set(unit, cv.text);
    if (unit + 1 < rec.units.size) setTimeout(() => { if (!rec.ahead && !rec.closed) rec.ahead = { unit: unit + 1, cv: rec.engine.chapter(unit + 1).catch(() => null) }; }, 400);
    return { root, sheets, urls, text: cv.text };
  } catch {
    for (const u of urls) URL.revokeObjectURL(u);
    return null;
  }
}
// Put a page made by bookChapter into its frame's (empty) document: the book's style sheets, then the markup.
function fillChapter(d, ch) {
  for (const css of [...ch.sheets, '[data-mg-href], [data-mg-external] { cursor: pointer; text-decoration: underline; }']) {
    const s = d.createElement('style');
    s.textContent = css;
    d.head.append(s);
  }
  d.body.replaceChildren(d.importNode(ch.root, true));
  ch.root = null;   // the frame has its own copy now
  if (rawIndex(d.body).text !== ch.text) console.warn('A page of a book does not have the engine\'s text: its highlights are placed by the reader alone.');
}
// Where the engine found each highlight of a book: note id -> { exact (the words it was asked about), at: { unit, start, end } or null }.
const mgPlaces = new Map();
const placing = new WeakSet();
const backfilled = new Set();   // highlights already given the engine's anchor, or tried, in this session
// Ask the engine where the highlights on this page of a book are; if it has anything new to say, they are drawn again.
async function placeBookMarks(article, path) {
  if (placing.has(article)) return;
  placing.add(article);
  try {
    const rec = await bookEngine(bookOf(path)), unit = rec?.units.get(path);
    if (unit == null || !article.isConnected) return;
    let news = false;
    if (!rec.texts.has(unit)) { rec.texts.set(unit, (await rec.engine.text(unit)).text); news = true; }
    for (const n of notes.filter((x) => x.doc === path && x.mg?.anchor)) {
      const exact = n.mg.anchor.quote?.exact;
      if (mgPlaces.get(n.id)?.exact === exact) continue;
      let at = null;
      try { at = await rec.engine.resolve(n.mg.anchor); } catch { /* an anchor the engine cannot read: the reader's own places it */ }
      mgPlaces.set(n.id, { exact, at });
      news = true;
    }
    // A highlight made before the engine placed highlights on books has no anchor of the engine's. While this page's
    // text is the engine's, it is given one, once, from where the reader places it, and saved like any edit.
    const old = notes.filter((x) => x.doc === path && x.quote && !x.mg?.anchor && !backfilled.has(x.id));
    const spot = old.length ? bookSpot(article, path) : null, doc = spot ? await rec.print : null;
    if (doc && article.isConnected) {
      const map = domMap(article), raw = ([node, offset]) => spot.raw.starts.get(node) + offset;
      for (const n of old) {
        backfilled.add(n.id);
        const { start, length } = placeIn(map, n, article) || {};
        if (!length) continue;
        try {
          const anchor = await rec.engine.createAnchor(unit, raw(map.at[start]), raw(map.at[start + length - 1]) + 1);
          await noteOp({ kind: 'set', id: n.id, fields: { mg: { doc, anchor } } });
        } catch { /* left with the reader's own anchor */ }
      }
    }
    if (news && article.isConnected && notes.some((x) => x.doc === path && x.mg?.anchor)) highlightAll(article, path);
  } catch { /* the engine went away meanwhile */ } finally { placing.delete(article); }
}
// ---- find in a page or a book ---------------------------------------------------------------------------------------
// The engine's find bar (marginalia-engine/find) over what is open, as over a PDF (drawPdf): the count as it goes, next
// and previous, the closest spellings when nothing is exact. A page of a book is searched whole, every chapter, by the
// book's engine, and a hit in another chapter turns to it. Markdown, a text or code file and an HTML page are searched
// by the engine's find over the page's own text (`textFinder` over `/html`'s `pageText`), in a worker of their own with
// no file open. The hits are painted by `paintFound` (`/html`'s showFound: the browser's Highlight API: nothing in the page changes, so
// highlights, anchors and selections are left as they are), and the one chosen is brought to the middle of the window.
// One bar: it closes when another document comes in front, and stays open across a book's pages.
let pageFind = null;   // { key, pane, bar, lib, rec, found, current }
let pageEngine = null;   // the engine that finds in pages' own text (no file open in it)
const findKeyOf = (path) => (!path ? null : isBookPage(path) ? 'book:' + bookOf(path) : 'page:' + path);
// Whether what is open can be searched here: a PDF (its own bar), or a page drawn as text.
function findable(path) {
  if (!path) return false;
  if (isPdf(path)) return views[state.active]?.pdfFind?.path === path;
  return !(isMedia(path) || isAudio(path) || docOf(path)?.gallery || docOf(path)?.links || gateOf(path));
}
// The find bar's part of the engine, fetched a moment after the start, so Ctrl/Cmd+F opens it at once and what is typed
// straight after reaches its box (the engine's worker itself starts with the first search).
setTimeout(() => marginalia().catch(() => {}), 4000);
function openFind() {
  const path = state.panes[state.active]?.active;
  if (!path) return false;
  if (isPdf(path)) return openPdfFind();
  if (!views[state.active]?.surface) return false;   // nothing drawn to search (an app's own page, a picture): the browser's
  startFind(path).catch((e) => console.warn('Find could not start.', e));
  return true;
}
// The page in `pane` was drawn (again): what the find bar found is painted on it.
function refind(pane) {
  if (pageFind?.pane === pane && pageFind.key === findKeyOf(state.panes[pane]?.active) && pageFind.bar.shown) showFind(pageFind, false);
}
function endFind() {
  const f = pageFind;
  pageFind = null;
  if (!f) return;
  f.bar.destroy();
  const s = views[f.pane]?.surface;
  if (s) clearFound(s.ownerDocument);
}
async function startFind(path) {
  const key = findKeyOf(path), pane = state.active;
  if (pageFind?.key === key) return pageFind.bar.open();
  endFind();
  const lib = await marginalia();
  const rec = isBookPage(path) ? await bookEngine(bookOf(path)) : null;
  if (findKeyOf(state.panes[pane]?.active) !== key) return;   // left while the engine came
  const f = { key, pane, lib, rec, found: null, current: null };
  let finder, near;
  if (rec) {
    finder = lib.engineFinder(rec.engine);
    near = () => { const u = rec.units.get(state.panes[pane].active); return u == null ? null : { unit: u }; };
  } else {
    if (!pageEngine || pageEngine.broken) pageEngine = new lib.Engine();
    // A page being drawn again (its file changed, the settings changed) has no surface until its new frame is in
    // (drawDoc): a search then waits for it, up to ten seconds, rather than finding nothing in nothing.
    const live = () => { const s = views[pane]?.surface; return s?.ownerDocument.defaultView ? s : null; };
    const inPage = lib.textFinder(pageEngine, () => (live() ? pageText(live()).units : []));
    finder = async (query, from, to, signal) => {
      for (let i = 0; i < 100 && !live() && !signal?.aborted; i++) await new Promise((ok) => setTimeout(ok, 100));
      return inPage(query, from, to, signal);
    };
    // From the block a third of the way down the window.
    near = () => {
      const s = views[pane].surface, pt = s && pageText(s), line = innerHeight / 3;
      const top = (u) => { const n = pt.at[u][0][0].parentElement, r = n.getBoundingClientRect(), fr = n.ownerDocument.defaultView.frameElement?.getBoundingClientRect(); return r.bottom + (fr ? fr.top : 0); };
      const u = pt ? pt.units.findIndex((_, i) => top(i) > line) : -1;
      return u < 0 ? null : { unit: u };
    };
  }
  f.bar = new lib.FindBar({
    finder,
    near,
    go: (hit) => { f.current = hit; return showFind(f, true); },
    found: (found) => { f.found = found; showFind(f, false); },
    closed: () => { f.current = null; const s = views[pane]?.surface; if (s) clearFound(s.ownerDocument); },
    labels: rec ? { placeholder: 'Find in this book', panel: 'Find in this book' } : { placeholder: 'Find in this page', panel: 'Find in this page' },
  });
  pageFind = f;
  f.bar.open();
}
// Paint what was found on the page in front, and (`scroll`) bring the hit chosen to the middle of the window; a hit in
// another chapter of a book turns to it first.
async function showFind(f, scroll) {
  const { lib, rec, pane } = f;
  if (rec && scroll && f.current) {
    const page = [...rec.units].find(([, u]) => u === f.current.unit)?.[0];
    if (page && state.panes[pane].active !== page) {
      await openDoc(page, { pane });
      for (let i = 0; i < 60 && !(views[pane].surface && bookSpot(views[pane].surface, page)); i++) await new Promise((ok) => setTimeout(ok, 100));
    }
  }
  if (pageFind !== f) return;
  const s = views[pane]?.surface, path = state.panes[pane].active;
  if (!s) return;
  let range;
  if (rec) {
    // The engine's offsets are in the chapter's whole text, which is this page's while it is drawn from the engine.
    const spot = bookSpot(s, path), unit = rec.units.get(path);
    if (!spot) return;
    const nodes = [...spot.raw.starts].sort((a, b) => a[1] - b[1]);
    range = (h) => {
      const at = (off, end) => { for (let i = nodes.length - 1; i >= 0; i--) if (nodes[i][1] < off || (!end && nodes[i][1] === off)) return [nodes[i][0], off - nodes[i][1]]; return null; };
      const a = at(h.start, false), b = at(h.end, true);
      if (!a || !b) return null;
      const r = s.ownerDocument.createRange();
      r.setStart(...a);
      r.setEnd(...b);
      return r;
    };
    const mine = (f.found?.hits || []).filter((h) => h.unit === unit);
    const cur = f.current?.unit === unit ? range(f.current) : null;
    paintFound(s.ownerDocument, mine.map(range).filter(Boolean), cur);
    if (scroll && cur) cur.startContainer.parentElement?.scrollIntoView({ block: 'center' });
    return;
  }
  const pt = pageText(s);
  const cur = f.current && pageRange(pt, f.current.unit, f.current.start, f.current.end);
  paintFound(s.ownerDocument, (f.found?.hits || []).map((h) => pageRange(pt, h.unit, h.start, h.end)).filter(Boolean), cur);
  if (scroll && cur) cur.startContainer.parentElement?.scrollIntoView({ block: 'center' });
}

let pdfLib = null;   // PDF.js, fetched from the server the first time a PDF is drawn here
const pdfjs = () => (pdfLib ||= import('/vendor/pdf.mjs').then((m) => { m.GlobalWorkerOptions.workerSrc = '/vendor/pdf.worker.mjs'; return m; }).catch((e) => { pdfLib = null; throw e; }));
// The pages of a PDF, drawn by the reader: one under the other, each as wide
// as the pane (times the zoom). A page is drawn when it comes near the
// window and let go when it is far from it, so a long book costs no more
// memory than a short one; the file is fetched a piece at a time, as needed.
// Where PDF.js reads a PDF from: this server, by range requests, or (`copy`) the copy on this device, or another hub's
// file fetched whole. Either way PDF.js asks for the pieces it needs through a transport of the reader's own, so a long
// book is not read into memory whole, and what it has been handed is counted (`got.bytes`): PDF.js keeps every piece
// until the document is let go, and drawPdf opens it afresh when that count grows large. { range, size }, or { url }
// for a server that does not answer ranges (PDF.js then reads it by itself, as before).
async function pdfFrom(lib, path, copy, got = { bytes: 0 }) {
  let size, piece;
  if (!copy) {
    const r = await call(rawUrl(path), { headers: { Range: 'bytes=0-0' }, quiet: true });
    const total = /\/(\d+)\s*$/.exec(r.headers.get('Content-Range') || '');
    if (r.status !== 206 || !total) return { url: rawUrl(path) };
    size = Number(total[1]);
    // The server sends at most a few megabytes to one request: the rest of a larger piece is asked for again.
    piece = async (begin, end) => {
      const out = new Uint8Array(end - begin);
      for (let at = begin; at < end;) {
        const x = await call(rawUrl(path), { headers: { Range: `bytes=${at}-${end - 1}` }, quiet: true, wait: 60000 });
        const b = x.status === 206 ? new Uint8Array(await x.arrayBuffer()) : null;
        if (!b?.length) throw new Error('the server answered ' + x.status);
        out.set(b.subarray(0, end - at), at - begin);
        at += b.length;
      }
      return out;
    };
  } else {
    const blob = onDevice(path) ? (await idb.get(isPending(path) ? 'files' : 'docs', keyOf(path)))?.blob : await call(rawUrl(path)).then((r) => (r.ok ? r.blob() : null));
    if (!blob) throw new Error('no copy of it was found');
    size = blob.size;
    piece = (begin, end) => blob.slice(begin, end).arrayBuffer().then((b) => new Uint8Array(b));
  }
  const pieces = new lib.PDFDataRangeTransport(size, null);
  pieces.requestDataRange = (begin, end) => piece(begin, end).then((b) => { got.bytes += b.length; pieces.onDataRange(begin, b); }, () => {});
  return { range: pieces, size };
}
// What PDF.js is given besides the file. Some PDFs need its character maps (Chinese, Japanese and Korean, and some
// older encodings) or one of the fourteen standard typefaces a PDF may name without including it: without them their
// text is drawn wrong or not at all. The server has both (/vendor/pdfjs/); the page fetches them, not PDF.js's worker,
// whose policy lets it fetch nothing.
const PDF_OPTIONS = { isEvalSupported: false, disableAutoFetch: true, disableStream: true, rangeChunkSize: 1 << 20,
  cMapUrl: '/vendor/pdfjs/cmaps/', cMapPacked: true, standardFontDataUrl: '/vendor/pdfjs/standard_fonts/', useWorkerFetch: false };
const pdfOpen = async (lib, path, copy, got) => { const { size, ...source } = await pdfFrom(lib, path, copy, got); return { doc: await lib.getDocument({ ...source, ...PDF_OPTIONS }).promise, size: size || 0 }; };
async function drawPdf(pane, path, box, bar, copy) {
  const v = views[pane], scroller = el('div', 'pdfpages'), status = el('p', 'empty', 'Opening the PDF\u2026');
  const where = el('small', 'pdfwhere'), less = el('button', '', '\u2212'), more = el('button', '', '+');
  where.title = 'Go to a page: press, key it in, Enter';
  where.onclick = () => pageBox(where, pane);
  less.title = 'Smaller pages'; more.title = 'Larger pages';
  less.setAttribute('aria-label', less.title); more.setAttribute('aria-label', more.title);
  scroller.append(status);
  box.append(scroller);
  v.scroller = scroller;
  let doc, lib, fileSize = 0, ready;
  const got = { bytes: 0 };   // what PDF.js has been handed of the file since it was opened (see pdfFrom)
  const opened = new Promise((ok) => (ready = ok)), forget = () => { ready(null); if (openPdfs.get(path) === opened) openPdfs.delete(path); };
  openPdfs.set(path, opened);
  // Find in this PDF (marginalia-engine/find): there once the engine has the file (null if it cannot have it).
  let foundBar;
  const findBar = new Promise((ok) => (foundBar = ok));
  v.pdfFind = { path, open: async () => (await findBar)?.open() };
  try {
    lib = await pdfjs();
    ({ doc, size: fileSize } = await pdfOpen(lib, path, copy, got));
  } catch (e) {
    forget();
    // No PDF.js to be had: without the server, it was never kept on this device; with it, the server is one from before it had PDF.js, still running since then.
    status.textContent = pdfLib ? 'This PDF could not be drawn here' + (e?.message ? ' (' + e.message + ')' : '') + '.' + (copy ? '' : ' "open in new tab" hands it to the PDF viewer of this device.')
      : !net.online ? 'What the reader draws a PDF with is not on this device yet. With the server in reach, open the reader once: it is kept then, and from then on a kept PDF is drawn here without the server.'
      : `The server that is running is older than the reader's PDF pages: ${startAgain}, and the PDF is drawn here, every page.`;
    return;
  }
  if (!scroller.isConnected) { forget(); doc.destroy(); return; }
  ready(() => doc);
  const first = await doc.getPage(1), shape = first.getViewport({ scale: 1 });
  status.remove();
  const holders = [], jobs = new Map();
  let zoom = 1, line = Promise.resolve();
  const seen = new IntersectionObserver((all) => {
    if (!scroller.isConnected) { seen.disconnect(); shut(); forget(); doc.destroy(); return; }   // the pane shows something else now
    for (const e of all) { e.target.dataset.far = e.isIntersecting ? '0' : '1'; if (e.isIntersecting) draw(e.target); else drop(e.target); }   // "far" is kept on the page itself, so a drawing that finishes late knows it is no longer wanted
  }, { root: scroller, rootMargin: '150% 0px' });
  const canvasOf = (h) => h.querySelector(':scope > canvas');
  const drop = (h) => { jobs.get(h)?.cancel(); jobs.delete(h); const c = canvasOf(h); if (c) { c.width = c.height = 0; c.remove(); } leave(h); };
  // One page at a time: a phone has little memory for drawing surfaces.
  const draw = (h) => { line = line.then(async () => {
    if (!h.isConnected || canvasOf(h) || h.dataset.far === '1') return;
    try {
      const page = await doc.getPage(Number(h.dataset.n)), flat = page.getViewport({ scale: 1 });
      h.style.aspectRatio = String(flat.width / flat.height);
      // As sharp as the screen, within what a phone will hold for one surface.
      let scale = h.clientWidth * Math.min(devicePixelRatio || 1, 3) / flat.width;
      scale = Math.min(scale, Math.sqrt(5e6 / (flat.width * flat.height)));
      const view = page.getViewport({ scale }), canvas = el('canvas');
      canvas.width = Math.floor(view.width); canvas.height = Math.floor(view.height);
      const job = page.render({ canvasContext: canvas.getContext('2d'), viewport: view });
      jobs.set(h, job);
      await job.promise;
      jobs.delete(h);
      const theme = mg ? box.theme : null;
      const done = !!theme && await recolour(canvas, view, Number(h.dataset.n) - 1, theme).then(() => true, () => false);   // not recoloured: the page is turned inside out instead, as before
      if (h.dataset.far === '1' || canvasOf(h)) { canvas.width = canvas.height = 0; return; }
      h.classList.toggle('recoloured', done);
      h.style.background = done ? `rgb(${theme.bg.join(' ')})` : '';
      h.prepend(canvas);
      page.cleanup();
      proxies.set(h, page);
      enter(h);
      if (got.bytes > REOPEN && fileSize > REOPEN) await reopen();
    } catch { jobs.delete(h); /* let go while it was being drawn, or a page that cannot be read: its place stays blank */ }
  }); };
  // PDF.js keeps every piece of the file it has been handed until the document is let go, so reading slowly through a
  // large PDF would end with most of the file in memory. Past 64 MB, between two pages being drawn (one is drawn at a
  // time), the PDF is opened afresh: the pages already drawn stay as they are, the next come from the new document, and
  // the old one is let go with all it held.
  const REOPEN = 64 << 20;
  const reopen = async () => {
    const was = doc;
    got.bytes = 0;
    try {
      const fresh = (await pdfOpen(lib, path, copy, got)).doc;
      if (!scroller.isConnected) { fresh.destroy(); return; }
      doc = fresh;
      was.destroy();
    } catch { /* kept as it was: tried again after the next page */ }
  };
  for (let n = 1; n <= doc.numPages; n++) {
    const h = el('div', 'pdfpage');
    h.dataset.n = n;
    h.style.aspectRatio = String(shape.width / shape.height);
    holders.push(h);
  }
  scroller.append(...holders);
  for (const h of holders) { h.dataset.far = '1'; seen.observe(h); }
  const redraw = () => { for (const h of holders) if (canvasOf(h)) { drop(h); draw(h); } };
  // Its pages, for the contents (renderOutline, openDial) and for a page keyed in (pageBox): the page a third of the way
  // down, going to a page, and the PDF's own contents (its bookmarks, else what the engine finds: drawPdf's engine, below).
  v.pdfNav = {
    path,
    pages: holders.length,
    sections: [],
    current: () => { const top = scroller.getBoundingClientRect().top + scroller.clientHeight / 3; return Number((holders.find((h) => h.getBoundingClientRect().bottom > top) || holders[holders.length - 1]).dataset.n); },
    go: (n) => { const h = holders[Math.min(holders.length, Math.max(1, n)) - 1]; if (!h) return; leavePane(pane); scroller.scrollTop += h.getBoundingClientRect().top - scroller.getBoundingClientRect().top; },
  };
  const nav = v.pdfNav, navShown = () => { if (views[pane] === v && v.pdfNav === nav && pane === state.active) renderOutline(); };
  doc.getOutline().then(async (items) => {
    const out = [], walk = async (list, level) => {
      for (const it of list || []) {
        if (out.length >= 2000) return;
        let page = null;
        try {
          const dest = typeof it.dest === 'string' ? await doc.getDestination(it.dest) : it.dest;
          if (dest?.[0]) page = (typeof dest[0] === 'number' ? dest[0] : await doc.getPageIndex(dest[0])) + 1;
        } catch { /* a bookmark to nowhere */ }
        if (page && it.title?.trim()) out.push({ title: it.title.trim(), level, page });
        await walk(it.items, level + 1);
      }
    };
    await walk(items, 1);
    if (out.length && !nav.sections.length) { nav.sections = out; navShown(); }
  }).catch(() => {});
  navShown();

  // ---- words on the pages: selecting, highlighting, notes ----
  // The engine is given the file when the first pages are already showing; from then on each drawn page has its text and
  // the box of every character, and so can be selected on. A highlight is a note like any other, with the engine's anchor
  // in `mg`: where its words are is asked of the engine, which finds them by position, and by the words themselves if the
  // file has changed. Everything is drawn inside the page's own element, so it scrolls with the page.
  let mg = null;   // { lib, engine, summary, selection, recolourer }, once the engine has the file
  const pages = new Map();     // page (from 0) -> as drawn: what the selection and the highlights need of it
  const proxies = new Map();   // holder -> its PDF.js page
  const read = new Map();      // page -> its text and boxes, for the last few dozen pages drawn
  const marks = new Map();     // note id -> { exact, at }: where the engine found its words (`at` null: not found)
  const viewOf = (h) => { const page = proxies.get(h); return page.getViewport({ scale: h.clientWidth / page.getViewport({ scale: 1 }).width }); };
  const boxesIn = (view, at) => at.rects.map((r) => {
    const [ax, ay, bx, by] = view.convertToViewportRectangle([r.x0, r.y0, r.x1, r.y1]);
    return { left: Math.min(ax, bx), top: Math.min(ay, by), width: Math.abs(bx - ax), height: Math.abs(by - ay) };
  });
  // The one box around several, as the flyout wants it: in the window, `from` being the corner they are measured from.
  const around = (boxes, from = { left: 0, top: 0 }) => {
    const left = Math.min(...boxes.map((b) => b.left)), top = Math.min(...boxes.map((b) => b.top));
    return new DOMRect(from.left + left, from.top + top, Math.max(...boxes.map((b) => b.left + b.width)) - left, Math.max(...boxes.map((b) => b.top + b.height)) - top);
  };
  const textOf = (unit) => {
    if (!read.has(unit)) {
      read.set(unit, Promise.all([mg.engine.text(unit), mg.engine.geometry(unit)]).then(([t, geometry]) => ({ ...t, geometry })).catch((e) => { read.delete(unit); throw e; }));
      if (read.size > 48) read.delete(read.keys().next().value);
    }
    return read.get(unit);
  };
  const recolour = async (canvas, view, unit, theme) => {
    const t = await textOf(unit);
    await mg.recolourer.apply(canvas, mg.lib.pageJob(theme, { images: t.images, lines: t.lines?.map((l) => l.bbox), ocr: t.ocr, needsOcr: t.needsOcr, pageBox: mg.summary.units[unit].pageBox }, mg.lib.pdfjsToPx(view, 1)));
  };
  // A page has been drawn: make it one that can be selected on, and draw its highlights.
  const enter = async (h) => {
    if (!mg) return;
    const unit = Number(h.dataset.n) - 1, canvas = canvasOf(h);
    let t;
    try { t = await textOf(unit); } catch { return; }
    if (!mg || !canvas?.isConnected) return;   // let go while its text was read
    pages.set(unit, { unit, element: h, viewport: viewOf(h), text: t.text, geometry: t.geometry, overlay: pages.get(unit)?.overlay ?? new mg.lib.OverlayLayer(h) });
    mirror(h, unit, t);
    paintMarks(unit);
    mg.selection.render();
  };
  // What a screen reader is given of a page: its text, a line at a time, out of sight. The page itself is a picture,
  // and its words are only the engine's, so without this a page says nothing at all.
  const mirror = (h, unit, t) => {
    let m = h.querySelector(':scope > .pdftext');
    if (!m) { m = el('div', 'pdftext'); m.setAttribute('aria-label', 'Text of page ' + (unit + 1)); h.append(m); }
    m.textContent = (t.lines?.length ? t.lines.map((l) => t.text.slice(l.start, l.end)) : [t.text]).join('\n');
  };
  function leave(h) {
    const unit = Number(h.dataset.n) - 1, p = pages.get(unit);
    h.querySelector(':scope > .pdftext')?.remove();
    h.classList.remove('recoloured');
    h.style.background = '';
    if (!p) return;
    p.overlay.el.remove();
    pages.delete(unit);
    if (mg?.selection.sel?.unit === unit) mg.selection.clear();
  }
  const mine = () => notes.filter((n) => n.doc === path && n.mg?.anchor);
  const paintMarks = (unit) => {
    const p = pages.get(unit);
    if (!p) return;
    const shapes = [];
    for (const n of mine()) {
      const at = marks.get(n.id)?.at;
      if (at?.unit === unit) shapes.push({ annotation: { id: n.id, kind: 'highlight', color: n.type ? typeOf(n.type).color : '#fbeeb0', note: n.text }, boxes: boxesIn(p.viewport, at) });
    }
    p.overlay.set(shapes, activeHl);
  };
  const paintAll = () => { for (const unit of pages.keys()) paintMarks(unit); };
  // Ask the engine where each highlight's words are (once each), then draw them.
  let placing = Promise.resolve();
  const placeMarks = () => (placing = placing.then(async () => {
    if (!mg || !scroller.isConnected) return;
    const all = mine();
    for (const id of [...marks.keys()]) if (!all.some((n) => n.id === id)) marks.delete(id);
    for (const n of all) {
      const exact = n.mg.anchor.quote?.exact;
      if (marks.get(n.id)?.exact === exact) continue;
      let at = null;
      try { at = await mg.engine.resolve(n.mg.anchor); } catch { /* an anchor the engine cannot read: its words are not found */ }
      marks.set(n.id, { exact, at });
      if (at) lost.delete(n.id); else lost.add(n.id);
    }
    for (const d of notesEl.querySelectorAll('.note')) d.classList.toggle('lost', lost.has(d.dataset.id));
    paintAll();
  }).catch(() => {}));
  // Bring words on a page into view, a third of the way down the window, and outline them for a moment once the page is
  // drawn: a highlight's (showMark), or a word found (the find bar). `at` has their boxes on the page (`rects`).
  const showAt = async (unit, at) => {
    const h = holders[unit];
    if (!h || !at) return;
    const page = await doc.getPage(unit + 1), boxes = boxesIn(page.getViewport({ scale: h.clientWidth / page.getViewport({ scale: 1 }).width }), at);
    scroller.scrollTop += h.getBoundingClientRect().top + (boxes.length ? around(boxes).top : 0) - scroller.getBoundingClientRect().top - scroller.clientHeight / 3;
    let tries = 0;
    const wait = setInterval(() => {
      const p = pages.get(unit);
      if (p) p.overlay.flash(boxesIn(p.viewport, at));
      if (p || ++tries > 50 || !scroller.isConnected) clearInterval(wait);
    }, 100);
  };
  const showMark = async (id) => {
    await placeMarks();
    const at = marks.get(id)?.at;
    if (at) await showAt(at.unit, at);
  };
  v.pdfMarks = { place: placeMarks, paint: paintAll, show: showMark };
  // The pages' theme was changed (`again`), or the engine has just come: dark pages want their highlights laid over, not multiplied.
  box.repaint = (again) => {
    scroller.classList.toggle('mg-dark', !!mg && !!box.theme && mg.lib.isDark(box.theme));
    if (again && mg) redraw();
  };
  // The pages are as wide as the pane: when that changes, what is drawn over them is measured again.
  const sized = new ResizeObserver(perFrame(() => {
    if (!mg) return;
    for (const p of pages.values()) p.viewport = viewOf(p.element);
    paintAll();
    mg.selection.render();
  }));
  sized.observe(scroller);
  const shut = () => {
    sized.disconnect();
    mg?.find?.destroy();
    if (v.pdfFind?.path === path) v.pdfFind = null;
    if (v.pdfNav?.path === path) v.pdfNav = null;
    mg?.selection.destroy();
    mg?.recolourer.close();
    mg?.engine.close();
    if (pendingMg?.of === scroller) pendingMg = null;
    if (v.pdfMarks?.show === showMark) v.pdfMarks = null;
    mg = null;
  };
  (async () => {
    let engine;
    try {
      // From this server, a PDF that is not kept here is read in pieces as pages are drawn (engine.open({ url })), and its
      // SHA-256 comes from the server; otherwise the engine reads the copy on this device (or another hub's file, whole).
      const lib = await marginalia(), fromHere = !onDevice(path) && net.online && !hub.url;
      const print = fromHere ? await serverPrint(path) : null;
      let summary;
      if (print) {
        engine = new lib.Engine();
        summary = await engine.open({ url: rawUrl(path) }, { fingerprint: print });
      } else {
        const blob = await pdfBlob(path);
        if (!blob || !scroller.isConnected) return;
        engine = new lib.Engine();
        const prints = mgPrints(), known = prints[path];
        summary = await engine.open(blob, known?.size === blob.size ? { fingerprint: known.print } : {});
        if (known?.print !== summary.info.fingerprint || known.size !== blob.size) store.set('mgPrints:' + config.root, { ...prints, [path]: { size: blob.size, print: summary.info.fingerprint } });
      }
      if (!scroller.isConnected) { engine.close(); return; }
      const surface = lib.pdfSurface(() => pages.values());
      let flyTimer;
      const selection = new lib.SelectionEngine(scroller, surface, {
        // Runs at every step of a handle being dragged: the anchor is made only when the highlight or the note is.
        change: (range) => {
          clearTimeout(flyTimer);
          const text = range && pages.get(range.unit)?.text, cut = text ? lib.trimRange(text, range.start, range.end) : null;
          const quote = cut ? text.slice(cut.start, cut.end).replace(/\s+/g, ' ').trim() : '';
          if (!quote) {
            if (pendingMg?.of !== scroller) return;
            pendingMg = null;
            pendingQuote = '';
            hideFlyout();
          } else {
            if (pane !== state.active) { state.active = pane; chrome(); }
            pendingQuote = quote;
            pendingAt = pendingHead = activeHl = null;
            pendingMg = {
              of: scroller, clear: () => selection.clear(),
              fields: async () => ({ mg: { doc: summary.info.fingerprint, anchor: await engine.createAnchor(range.unit, cut.start, cut.end) }, heading: '', headingText: 'page ' + (range.unit + 1) }),
            };
            // The swatches come when the selection has stopped changing, beside it.
            flyTimer = setTimeout(() => {
              const b = pendingMg?.of === scroller ? surface.rects(range.unit, cut.start, cut.end) : [];
              // On a touch screen against the end of the last line selected (see selRect), beside it.
              const end = b.length && touch.matches ? around(b.slice(-1)) : null;
              if (b.length) showFlyout(end ? { left: end.right, top: end.top, bottom: end.bottom, width: 0 } : around(b), touch.matches);
            }, 350);
          }
          renderContext();
          paintAll();
          laterNotes();
        },
        // A press that selected nothing: on a highlight, it is the one being worked on; anywhere else, none is.
        tap: (x, y) => {
          for (const p of pages.values()) {
            const r = p.element.getBoundingClientRect();
            if (x < r.left || x > r.right || y < r.top || y > r.bottom) continue;
            const id = p.overlay.hit(x - r.left, y - r.top)[0];
            if (!id) break;
            dropPendingMg();
            selectHighlight(id, around(p.overlay.boxesOf(id), r));
            return true;
          }
          if (activeHl) { activeHl = null; hideFlyout(); renderContext(); renderNotes(false); markActive(); }
          return false;
        },
      });
      mg = { lib, engine, summary, selection, recolourer: new lib.Recolorer() };
      // A PDF with no bookmarks: the contents the engine finds in its text (headings by their size), for the outline.
      engine.sections().then((list) => {
        if (nav.sections.length || !list?.length) return;
        nav.sections = list.slice(0, 2000).filter((x) => x.title?.trim()).map((x) => ({ title: x.title.trim(), level: x.level, page: x.unit + 1 }));
        navShown();
      }).catch(() => {});
      // Find: every page searched by the engine, the count as it goes; the word chosen brought into view and outlined, as
      // a highlight pressed in the notes is. It begins from the page being read.
      mg.find = new lib.FindBar({
        finder: lib.engineFinder(engine),
        go: async (hit) => showAt(hit.unit, { rects: await engine.rects(hit.unit, hit.start, hit.end) }),
        near: () => {
          const top = scroller.getBoundingClientRect().top + scroller.clientHeight / 3, at = holders.find((h) => h.getBoundingClientRect().bottom > top);
          return at ? { unit: Number(at.dataset.n) - 1 } : null;
        },
        labels: { placeholder: 'Find in this PDF', panel: 'Find in this PDF' },
      });
      foundBar(mg.find);
      scroller.classList.add('mg-selectable');
      // The engine stopped and started again by itself: it has the file again, and nothing here was kept in it.
      engine.onRestart = async () => { read.clear(); marks.clear(); await placeMarks(); };
      engine.onBroken = shut;
      box.repaint();
      for (const h of holders) if (canvasOf(h)) { if (box.theme) { drop(h); draw(h); } else enter(h); }
      placeMarks();
    } catch (e) {
      // No engine (a server from before it had one), or a file it cannot read (locked with a password, or damaged): the pages are drawn all the same.
      engine?.close();
      foundBar(null);
      console.warn('The document engine did not open ' + path + ': nothing can be selected on its pages.', e?.code || e);
    }
  })();
  const tell = perFrame(() => {
    const top = scroller.getBoundingClientRect().top + scroller.clientHeight / 3;
    const at = holders.find((h) => h.getBoundingClientRect().bottom > top) || holders[holders.length - 1];
    where.textContent = `page ${at.dataset.n} of ${doc.numPages}`;
    // On a phone the PDF's own bar is put away, and its tab says the page (see renderTabs).
    v.where = { path, text: where.textContent };
    paintBareWhere();
    const onTab = state.panes[pane]?.active === path && v.tabsEl.querySelector('.tab.active .tabWhere');
    if (onTab) onTab.textContent = v.where.text;
    if (pane === state.active && state.panes[pane]?.active === path) { const m = $('mWhere'); if (!m.nextElementSibling?.classList.contains('pageAsk')) { m.hidden = false; m.textContent = v.where.text; } }   // the phone's bar, under the title
    if (pane === state.active) for (const a of tocEl.querySelectorAll('a.pg')) a.classList.toggle('here', a.dataset.page === at.dataset.n);   // the outline's pages
    v.bar.style.width = (100 * Number(at.dataset.n) / doc.numPages) + '%';
    if (views[pane] === v && state.panes[pane]?.active === path) keepPlace(path, place());
  });
  // The page at the top of what is in sight, and how far down it: "p12.370" (0 at the very start: nothing to keep).
  const place = () => {
    const top = scroller.getBoundingClientRect().top, h = holders.find((x) => x.getBoundingClientRect().bottom > top + 1) || holders[holders.length - 1], r = h.getBoundingClientRect();
    const part = Math.min(0.999, Math.max(0, (top - r.top) / Math.max(1, r.height)));
    return h === holders[0] && part < 0.05 ? 0 : 'p' + (Number(h.dataset.n) + part).toFixed(3);
  };
  v.place = place;
  scroller.addEventListener('scroll', tell, { passive: true });
  const setZoom = (z) => {
    const mid = (scroller.scrollTop + scroller.clientHeight / 2) / Math.max(1, scroller.scrollHeight);
    zoom = Math.min(4, Math.max(0.5, z));
    scroller.style.setProperty('--zoom', zoom);
    scroller.scrollTop = mid * scroller.scrollHeight - scroller.clientHeight / 2;
    redraw();   // drawn again at the new size
  };
  less.onclick = () => setZoom(zoom / 1.25);
  more.onclick = () => setZoom(zoom * 1.25);
  v.zoom = { path, by: (times) => setZoom(zoom * times) };   // for the small − and + over the page while the bars are away
  // Two fingers on the pages make them larger or smaller, as − and + do, the spot between the fingers staying under
  // them. While the fingers move the pages are stretched as they were drawn; when they lift, drawn again at the size.
  const pz = { d: 0, z: 1, live: 1 };
  scroller.addEventListener('touchstart', (e) => {
    if (e.touches.length === 2) Object.assign(pz, { d: spread(e.touches), z: zoom, live: zoom }); else if (e.touches.length > 2) pz.d = 0;
  }, { passive: true });
  scroller.addEventListener('touchmove', (e) => {
    if (!pz.d || e.touches.length !== 2) return;
    e.preventDefault();   // the reader as a whole is not zoomed: the pages are
    const r = scroller.getBoundingClientRect(), x = (e.touches[0].clientX + e.touches[1].clientX) / 2 - r.left, y = (e.touches[0].clientY + e.touches[1].clientY) / 2 - r.top;
    const fx = (scroller.scrollLeft + x) / Math.max(1, scroller.scrollWidth), fy = (scroller.scrollTop + y) / Math.max(1, scroller.scrollHeight);
    pz.live = Math.min(4, Math.max(0.5, pz.z * spread(e.touches) / pz.d));
    scroller.style.setProperty('--zoom', pz.live);
    scroller.scrollLeft = fx * scroller.scrollWidth - x;
    scroller.scrollTop = fy * scroller.scrollHeight - y;
  }, { passive: false });
  const pinched = (e) => { if (!pz.d || e.touches.length) return; pz.d = 0; if (Math.abs(pz.live - zoom) > 0.01) { zoom = pz.live; redraw(); } };
  scroller.addEventListener('touchend', pinched, { passive: true });
  scroller.addEventListener('touchcancel', pinched, { passive: true });
  bar.firstChild.after(where, less, more);
  const left = placesOf()[path], here = scrollMem.get(pane + ':' + path);
  if (here != null) scroller.scrollTop = here;   // a tab gone back to, the screen as it was
  else if (typeof left === 'string') {
    const at = parseFloat(left.slice(1)), h = holders[Math.min(holders.length, Math.max(1, Math.floor(at))) - 1], r = h.getBoundingClientRect();
    scroller.scrollTop += r.top - scroller.getBoundingClientRect().top + (at % 1) * r.height;
  } else scroller.scrollTop = left ?? 0;   // as it was kept before: a distance
  tell();
}
// On a phone a PDF's bar (its name, smaller and larger, night, reader, keep) is put away, so the page has the room:
// the button in the top bar brings it out and puts it back, and the page being read is said on the PDF's tab.
// Kept with the layout.
// With the top bar away (the bars put away for reading), the same button sits with the muted ones at the top left.
function togglePdfTools() {
  state.pdfTools = !state.pdfTools;
  save();
  for (const box of document.querySelectorAll('.viewer.pdfv')) box.classList.toggle('tools', state.pdfTools);
  paintBareWhere();
  $('mTools').setAttribute('aria-pressed', state.pdfTools);
}
$('mTools').onclick = togglePdfTools;
function showPdf(pane, path) {
  const v = views[pane], box = el('div', 'viewer pdfv' + (state.pdfTools ? ' tools' : '')), bar = el('div', 'viewbar');
  bar.append(el('span', 'vname', path.split('/').pop()));   // said only while the tab, which says it, is put away
  const open = el('a', '', 'open in new tab');
  open.target = '_blank';
  open.rel = 'noopener';
  open.onclick = (e) => openOut(open.href, path.split('/').pop(), e);
  v.bar.style.width = '0%';
  box.append(bar);
  v.body.replaceChildren(box);
  // This server's own address can be given to a frame or to PDF.js. Otherwise (no server in reach, or another hub's
  // file) the reader draws the pages itself, from the copy kept on this device, or from the other hub while it answers.
  const here = net.online && !hub.url && !isPending(path), copy = !here && (onDevice(path) || (!!hub.url && net.online));
  if (here || copy) {
    const own = copy || (state.pdfOwn ?? true), mine = el('button', '', 'reader');
    mine.title = 'Draw the pages in the reader itself, where their words can be highlighted and written about. Off: the browser\'s own PDF viewer, in which nothing can be highlighted.';
    mine.setAttribute('aria-pressed', own);
    mine.onclick = () => { state.pdfOwn = !own; save(); showDoc(pane); };
    const frame = el(own ? 'div' : 'iframe', 'pdf'), night = el('button', '', own ? 'theme' : 'night');   // drawn here, `frame` is only what carries the pages' theme
    if (!own) { frame.title = path.split('/').pop(); frame.referrerPolicy = 'no-referrer'; }
    const paint = () => {
      const probe = el('span');
      box.append(probe);
      // The pane's paper and ink, as the three numbers of each.
      const rgb = (name) => { probe.style.color = `var(${name})`; return getComputedStyle(probe).color.match(/[\d.]+/g).slice(0, 3).map((n) => Math.round(Number(n))); };
      const bg = rgb('--paper'), fg = rgb('--ink'), dark = bg[0] * 0.299 + bg[1] * 0.587 + bg[2] * 0.114 < 128;
      probe.remove();
      const on = (own ? state.pdfTheme : state.pdfNight) ?? dark;
      const was = JSON.stringify(frame.theme || null);
      frame.theme = own && on ? { bg, fg } : null;
      frame.classList.toggle('night', on && (dark || !own));   // turned inside out: in a frame, and here a dark theme's page that could not be recoloured
      night.setAttribute('aria-pressed', on);
      if (was !== JSON.stringify(frame.theme)) frame.repaint?.(true);
    };
    night.title = own ? 'The pages in this theme\'s colours: its paper and its ink, with pictures left as they are. Off: the PDF as it was made.' : 'Dark pages with light text. Pictures in the PDF are turned too.';
    night.onclick = () => { state[own ? 'pdfTheme' : 'pdfNight'] = night.getAttribute('aria-pressed') !== 'true'; save(); paint(); };
    frame.paint = paint;
    open.href = rawUrl(path);
    bar.append(night, keepBtn(path));
    scanButtons(bar, path);
    if (own) {
      const findB = el('button', '', 'find');
      findB.title = 'Find words in this PDF, every page (Ctrl/Cmd+F)';
      findB.onclick = () => views[pane]?.pdfFind?.open();
      night.before(findB);
    }
    if (here) { night.after(mine); bar.append(open); }   // a copy has the one way to be shown, and no address a tab of its own could open
    if (own) {
      frame.className = 'pdf pdfwrap';
      box.append(frame);
      drawPdf(pane, path, frame, bar, copy);
      addPageCover(frame, path, () => 1300);   // its pages are up to 1100 wide
    }
    else { frame.src = open.href; box.append(frame); }
    paint();
    return;
  }
  bar.append(keepBtn(path));
  box.append(el('p', 'empty', (hub.url ? `“${hub.name}” is not reachable` : 'The server is not reachable') + ', and this file has not been kept on this device.'));
}
// A video's thumbnail: the video itself, silent and still, showing its first
// frame. Nothing of it is fetched until the tile is in sight.
const thumbSeen = new IntersectionObserver((all) => {
  for (const e of all) {
    if (!e.isIntersecting) continue;
    thumbSeen.unobserve(e.target);
    mediaSrc(e.target.dataset.video).then((src) => { if (src) e.target.src = src + '#t=0.1'; });
  }
}, { rootMargin: '200px' });
function videoThumb(path) {
  if (thumbOff(path)) return kindSign('video');   // its thumbnail hidden (thumbOff): the sign of its kind
  const v = el('video');
  v.muted = true;
  v.playsInline = true;
  v.preload = 'metadata';
  v.tabIndex = -1;
  v.dataset.video = path;
  thumbSeen.observe(v);
  return v;
}
// Left and right arrows step through the folder's pictures and videos (not while typing, and not while a video has the keys: there they seek).
document.addEventListener('keydown', (e) => {
  if ((e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
  if (e.target.matches?.('input, textarea, select, video, audio, [contenteditable]')) return;
  stepKey(e);
});
// The same keys turn the pages of a book. Pressed inside a book's page they arrive in its frame, which hands them here.
function stepKey(e) {
  const stepper = views[state.active]?.body.querySelector('.viewer, .bookwrap iframe');
  if (!stepper?.step || gateOpen()) return;
  e.preventDefault();
  stepper.step(e.key === 'ArrowLeft' ? -1 : 1);
}

// A text or JSON file of web addresses, as media cards. The cards are a page
// the server makes, shown in a frame apart from the reader: that page loads
// pictures and media from the web; the reader itself still loads nothing from
// anywhere but its server.
// `at` ("item=12", from find): the item of the file the page is to open at.
function cardsFrame(path, within = document.body, at = '') {
  const frame = el('iframe', 'cards');
  // Its one script is the server's own. The page stays a stranger to the reader by its own policy: the hub sends it
  // with `sandbox` and without allow-same-origin (csp_cards in hub.cpp), so its origin is opaque whatever the frame
  // allows. The frame allows same-origin only so that the service worker may answer for it (a browser does not let a
  // worker answer for a frame whose own sandbox makes it a stranger), which is how a kept gallery opens with the hub out
  // of reach; sw.js hands over no gallery whose policy lacks that sandbox.
  frame.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox');
  frame.referrerPolicy = 'no-referrer';
  frame.allow = 'fullscreen; picture-in-picture';
  frame.title = 'Media from ' + path.split('/').pop();
  // The gallery is told the colours of the pane it will sit in, so it looks like the reader's own.
  const probe = el('span'), look = [];
  within.append(probe);
  for (const name of ['paper', 'shade', 'ink', 'muted', 'rule', 'accent']) {
    probe.style.color = `var(--${name})`;
    const rgb = getComputedStyle(probe).color.match(/[\d.]+/g);
    if (rgb) look.push(name + '=' + rgb.slice(0, 3).map((x) => Math.round(Number(x)).toString(16).padStart(2, '0')).join(''));
  }
  probe.remove();
  frame.src = cardsPath(path) + '?' + look.join('&') + '&size=' + cardSize() + (state.cardsReversed ? '&rev=1' : state.cardsOrder && state.cardsOrder !== 'file' ? '&order=' + encodeURIComponent(state.cardsOrder) : '') + (/^item=\d+$/.test(at || '') ? '&' + at : '');
  return frame;
}
const cardsPath = (path) => '/cards/' + path.split('/').map(encodeURIComponent).join('/');
// A file of links's gallery, kept by the service worker (sw.js, cards()) beside the file's own copy, so that it opens
// with the hub out of reach: its pictures and media come from the sites they are on, which a phone with the internet
// still reaches. True once it is in the worker's store; otherwise the error that says why. With no service worker
// here the reader does not open without the hub at all, so there is nothing to keep (true).
async function keepCards(path) {
  const reg = await navigator.serviceWorker?.getRegistration?.().catch(() => null);
  if (!reg || !('caches' in self)) return true;
  if (!navigator.serviceWorker.controller) return new DOMException('the reader is not installed on this device yet: reload it once with the server in reach, then keep this file again', 'InvalidStateError');
  try {
    const r = await fetch(cardsPath(path) + '?keep=1&size=' + cardSize(), { signal: AbortSignal.timeout(30000) });
    if (!r.ok) return Object.assign(new Error(`its gallery could not be had from the server (${r.status})`), { status: r.status });
    await r.text();
  } catch { return unreachable({}); }
  return (await cardsKept(path)) ? true : await notKept('its gallery could not be kept on this device');
}
const cardsKept = async (path) => { try { return !!(await (await caches.open(SHELL_CACHE)).match(cardsPath(path))); } catch { return false; } };
const dropCards = async (path) => { try { await (await caches.open(SHELL_CACHE)).delete(cardsPath(path)); } catch { /* nothing kept */ } };
// A page that runs its own scripts apart from the reader: one named under "scripts" in hub.json, or one holding a script
// the hub trusts (the Chordbook player; trusted_in in hub.cpp). The server says which by its policy on the page: a
// sandbox without allow-same-origin (CSP_APP, csp_player), read here from the first byte of the file, once for each
// version of it. With the server out of reach: a page whose copy the service worker keeps (keepPage).
const stranger = (csp) => /(^|;)\s*sandbox\b/.test(csp || '') && !/allow-same-origin/.test(csp || '');
// Not asked before a page is opened (that would hold every page up by a request): a page opened as a document whose
// frame then turns out to have no document the reader can reach is asked then (askPolicy, in drawDoc's frame.onload),
// and drawn again; the answer is kept for that version of the file, and given by keeping it (keepCopy).
const ownPolicy = new Map();   // path -> { changed, app }
async function runsItself(path) {
  if (hub.url || !isHtml(path) || isBookPage(path) || isPending(path)) return false;
  const had = ownPolicy.get(path);
  if (had && had.changed === docOf(path)?.changed) return had.app;
  return !net.online && pageKept(path);
}
const notePolicy = (path, csp) => { const app = stranger(csp); ownPolicy.set(path, { changed: docOf(path)?.changed, app }); return app; };
async function askPolicy(path) {
  if (hub.url || !isHtml(path) || isBookPage(path) || !net.online) return false;
  try {
    const r = await call(rawUrl(path), { headers: { Range: 'bytes=0-0' } });
    r.body?.cancel().catch(() => {});
    return r.ok && notePolicy(path, r.headers.get('Content-Security-Policy'));
  } catch { return false; }
}
// Such a page, kept by the service worker (sw.js, page()) beside the file's own copy, with the server's policy, so that
// it opens and runs with the hub out of reach: a copy written into the frame by the reader would take the reader's own
// policy, which runs no script but its own. True once it is in the worker's store; otherwise the error that says why.
const pageUrl = (path) => rawUrl(path) + '?app=1';
async function keepPage(path) {
  const reg = await navigator.serviceWorker?.getRegistration?.().catch(() => null);
  if (!reg || !('caches' in self)) return true;
  if (!navigator.serviceWorker.controller) return new DOMException('the reader is not installed on this device yet: reload it once with the server in reach, then keep this file again', 'InvalidStateError');
  try {
    const r = await fetch(pageUrl(path) + '&keep=1', { signal: AbortSignal.timeout(30000) });
    if (!r.ok) return Object.assign(new Error(`it could not be had from the server (${r.status})`), { status: r.status });
    await r.text();
  } catch { return unreachable({}); }
  return (await pageKept(path)) ? true : new DOMException('the page, with what lets it run, could not be kept on this device', 'QuotaExceededError');
}
const pageKept = async (path) => { try { return !!(await (await caches.open(SHELL_CACHE)).match(pageUrl(path))); } catch { return false; } };
const dropPage = async (path) => { try { await (await caches.open(SHELL_CACHE)).delete(pageUrl(path)); } catch { /* nothing kept */ } };
// How wide a card is in a gallery: set by the slider there, kept for this device.
const cardSize = () => Math.min(420, Math.max(70, Number(state.cardSize) || 150));
let cardSaved = 0;
function setCardSize(n) {
  if (!(n >= 70 && n <= 420)) return;
  state.cardSize = Math.round(n);
  for (const g of document.querySelectorAll('.thumbs')) g.style.setProperty('--card', state.cardSize + 'px');
  for (const g of document.querySelectorAll('.thumbs.inner')) innerColumns(g);
  for (const s of document.querySelectorAll('.cardSize input')) if (s !== document.activeElement) s.value = state.cardSize;   // every slider says the one size
  clearTimeout(cardSaved);
  cardSaved = setTimeout(save, 400);
}
// Cards inside something opened out on a page (a folder's files on the inbox's page; a run of cards under its folder's
// heading when a list is grouped by folder) are smaller than the page's own, and by more the smaller the slider sets
// them (14 November 2026). Their width is aimed at .85 × size − 20px (about 56% of a card at the slider's least, 72% at
// 150px, 80% at its most; never under 40px), and they always come in more columns than the page's own cards would in
// the same width, so on a phone, where the page's cards stretch to fill one or two columns, these are still smaller.
// Set from the grid's own width (one ResizeObserver for them all) and again when the slider moves. The style sheet's
// `.thumbs.inner` is the same aim without the count, for the moment before this runs.
const innerSeen = new ResizeObserver((all) => { for (const e of all) innerColumns(e.target); });
function innerColumns(grid) {
  const w = grid.clientWidth - (parseFloat(getComputedStyle(grid).paddingLeft) || 0) - (parseFloat(getComputedStyle(grid).paddingRight) || 0);
  if (!(w > 0)) return;
  const size = cardSize(), aim = Math.max(40, size * 0.85 - 20);
  const theirs = Math.max(1, Math.floor((w + 8) / (size + 8)));   // how many columns the page's own cards take here (gap 8px)
  const n = Math.max(theirs + 1, Math.floor((w + 6) / (aim + 6)));   // gap 6px inside
  if (grid.style.columns !== `auto ${n}`) grid.style.columns = `auto ${n}`;
}
function innerGrid() {
  const grid = el('div', 'thumbs inner');
  grid.style.setProperty('--card', cardSize() + 'px');
  innerSeen.observe(grid);
  return grid;
}
// The slider that sets it. One size holds for every page of cards, and a page has one slider only: the one in the bar
// over its list, beside the sort. A page with no such bar (the front page's folders alone, a folder's cards with nothing
// listed under them) is given one over its first cards (`auto`); it gives way, in the style sheet, while the page has a
// bar with a slider (`article:has(.listBar .cardSize)`, as the list is drawn again), so no page shows two (REVIEW.md 122).
function sizeSlider(cls = '') {
  const wide = el('label', 'cardSize' + cls, 'size '), slide = el('input');
  slide.type = 'range'; slide.min = 70; slide.max = 420; slide.value = cardSize();
  slide.setAttribute('aria-label', 'Size of the cards');
  slide.oninput = () => setCardSize(Number(slide.value));
  wide.append(slide);
  return wide;
}
function ensureSlider(article) {
  const first = article.querySelector('.thumbs');
  if (!first) return;
  // The bar over a list (gallery, list or table, the sort) stays at the top of the pane as the list scrolls: on a page
  // with cards it carries the slider too, so the bar never covers the page's own (REVIEW.md 78).
  for (const bar of article.querySelectorAll('.listBar')) barSlider(bar);
  if (article.querySelector('.cardSize.auto')) return;
  const box = first.closest('.library');
  if (box) box.prepend(sizeSlider(' auto')); else first.before(sizeSlider(' auto'));
}
function barSlider(bar) {
  if (bar.querySelector('.cardSize')) return;
  const v = bar.querySelector('.viewAs');
  if (v) v.after(sizeSlider()); else bar.prepend(sizeSlider());
}
// The gallery of a file of links is a page apart; its slider says what it was set to.
window.addEventListener('message', (e) => {
  const from = [...document.querySelectorAll('iframe.cards')].find((f) => f.contentWindow === e.source);
  if (!from) return;
  // The gallery's "Order": remembered here (for every gallery, on this device). The file's order last first is the
  // server's, so choosing it, or leaving it, loads the gallery again; the other orders the gallery makes itself.
  const ORDERS = ['file', 'file-rev', 'name', 'name-desc', 'kind', 'kind-desc', 'shuffle'];
  if (ORDERS.includes(e.data?.cardsOrder)) {
    const was = !!state.cardsReversed;
    state.cardsOrder = e.data.cardsOrder;
    state.cardsReversed = e.data.cardsOrder === 'file-rev';
    save();
    const u = new URL(from.src);
    u.searchParams.set('rev', state.cardsReversed ? '1' : '0');
    if (state.cardsReversed) u.searchParams.delete('order'); else u.searchParams.set('order', state.cardsOrder);
    if (state.cardsReversed !== was) { u.searchParams.delete('item'); from.src = u.href; }   // turned round, it opens at its top
  }
  if (typeof e.data?.cardSize === 'number') setCardSize(e.data.cardSize);
});
// A card takes the shape of its picture once that is known (kept within reason).
const shapeCard = (m) => { const w = m.naturalWidth || m.videoWidth, h = m.naturalHeight || m.videoHeight; if (w && h) m.parentNode.style.aspectRatio = String(Math.min(2.5, Math.max(0.4, w / h))); };
// Opening the file loads nothing from the web: it lists what is in it, as
// text. The pictures and media are fetched only when asked for, since that
// tells the sites they are on that this device is looking; the choice is
// remembered for the file.
async function showLinks(pane, path, at) {
  const v = views[pane], box = el('div', 'viewer lb'), bar = el('div', 'viewbar');
  // The file itself, to keep elsewhere: a download in a browser; in the installed app, shown over the reader with the share sheet (see openOut).
  const saveFile = el('a', '', 'save the file'), name = path.split('/').pop();   // not "save": that is the reader's own, which keeps its state
  saveFile.href = rawUrl(path);
  saveFile.download = name;
  saveFile.title = 'Save this file of links to the device';
  saveFile.onclick = (e) => openOut(saveFile.href, name, e);
  bar.append(el('span', '', name), saveFile, ...lightboxBtns(pane));
  box.append(bar);
  v.bar.style.width = '0%';
  v.body.replaceChildren(box);
  // Out of reach of the hub, the gallery kept with the file (keepCards) is shown, its media from the sites they are on.
  if (hub.url || (!net.online && !(kept.has(path) && (await cardsKept(path))))) {
    box.append(el('p', 'empty', hub.url ? 'The media in this file is shown by the server it is on, when that is in reach.'
      : kept.has(path) ? 'Its gallery is not on this device yet: with the hub in reach, open this file once, or remove its copy and keep it again.'
      : 'The hub is not reachable, and this file is not kept on this device. Keep it while the hub is in reach, and its gallery opens without the hub (its pictures and media come from their sites, over the internet).'));
    return;
  }
  const show = () => { box.replaceChildren(bar, cardsFrame(path, v.root, at)); };
  if ((state.linksShown || []).includes(path)) return show();
  const ask = el('div', 'linksAsk'), go = el('button', 'main', 'Show the pictures and media'), list = el('div', 'fly');
  ask.append(el('p', '', 'This file holds web addresses. Showing its pictures and media loads them from the sites they are on, which tells those sites this device\'s address. Nothing has been loaded yet.'), go, list);
  go.onclick = () => { state.linksShown = [...(state.linksShown || []), path]; save(); show(); };
  box.append(ask);
  api('/api/links?path=' + encodeURIComponent(path)).then((r) => {
    if (!ask.isConnected) return;
    const sites = new Set(r.items.flatMap((it) => [it.thumb, ...it.media.map((m) => m.url)]).filter(Boolean).map((u) => u.split('/')[2]));
    go.textContent = `Show the pictures and media (${r.items.length}${r.more ? '+' : ''} saved, from ${sites.size} site${sites.size === 1 ? '' : 's'})`;
    list.replaceChildren(...r.items.map((it) => {
      const row = el('div', '', it.title || (it.page || it.media[0]?.url || it.thumb).replace(/^https:\/\//, ''));
      row.prepend(el('small', '', it.media[0]?.kind || (it.thumb ? 'image' : 'page')));
      return row;
    }));
  }).catch(() => {});
}

// "Check Yourself" blocks: hide the answer until asked for.
function hideAnswers(root) {
  for (const bq of root.querySelectorAll('blockquote')) {
    const start = [...bq.children].find((c) => /^Answer/.test(c.querySelector('strong')?.textContent || ''));
    if (!start) continue;
    const details = el('details');
    start.before(details);
    details.append(el('summary', '', 'Show answer'));
    while (details.nextSibling) details.append(details.nextSibling);
  }
}

// Under a front page's description: a row of tiles, one per kind of file in
// that folder (the whole workspace for the main front page). Pressing a tile
// lists what is there; pressing it again closes the list.
const ICONS = {
  all: '<path d="M3 4h7v7H3zM14 4h7v7h-7zM3 15h7v7H3zM14 15h7v7h-7z"/>',
  docs: '<path d="M6 2h9l5 5v15H6zM15 2v5h5M9 12h8M9 16h8M9 8h3"/>',
  media: '<path d="M3 4h18v16H3zM3 16l5-5 4 4 3-3 6 6"/><circle cx="16" cy="9" r="1.6"/>',
  music: '<path d="M9 18V5l11-2v13"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="17.5" cy="16" r="2.5"/>',
};
const KINDS = [
  ['all', 'Everything', () => true],
  ['docs', 'Documents', (p) => !isMedia(p)],
  ['media', 'Pictures and video', (p) => isImage(p) || isVideo(p)],
  ['music', 'Music', (p) => isAudio(p)],
];
// A folder's gallery (see applyLocks): its name, and what a front page has under
// its description, opened on the pictures and video. A folder's music page is
// the same, opened on the music; each remembers the tile chosen on it apart.
// The folder's cover, on its page: at the side of the title. A folder with something kept on this device has its cover kept too.
function addCover(article, folder) {
  const path = covers.get(folder) || covers.get(unitOf(folder)?.folder);   // its own, or that of the folder it comes down to
  if (!path || (!net.online && !kept.has(path))) return;
  const img = el('img', 'cover');
  img.alt = '';
  mediaSrc(path).then((u) => { if (u) img.src = u; });
  const h1 = article.querySelector('h1');
  if (h1) h1.before(img); else article.prepend(img);
  if (net.online && !kept.has(path) && docs.some((d) => kept.has(d.path) && d.path.startsWith(folder + '/'))) keepCopy(path, true);
}
// A card that fills itself in (a book's cover, a PDF's first page) does so when it comes into sight, and one at a time.
let coverLine = Promise.resolve();
const coverSeen = new IntersectionObserver((all) => {
  for (const e of all) {
    if (!e.isIntersecting) continue;
    coverSeen.unobserve(e.target);
    coverLine = coverLine.then(() => (e.target.isConnected ? e.target.fill() : null)).catch(() => {});
  }
}, { rootMargin: '200px' });
// The first picture a book shows (its cover, in most): looked for in its first pages. '' if it has none there.
const bookCovers = new Map();
async function bookCover(book) {
  if (thumbOff(book)) return '';
  if (bookCovers.has(book)) return bookCovers.get(book);
  let found = '';
  for (const d of docs.filter((x) => inBook(book, x.path)).slice(0, 3)) {
    let text = null;
    // Asked for by itself, not through docText: looking for a cover should not leave the page kept on this device.
    if (kept.has(d.path)) text = (await idb.get('docs', keyOf(d.path)))?.text;
    else if (net.online) text = await call('/api/doc?path=' + encodeURIComponent(d.path), { quiet: true }).then((r) => (r.ok ? r.text() : null)).catch(() => null);
    found = text == null ? '' : partsOf(d.path, text).find(isImage) || '';
    if (found) break;
  }
  if (found || net.online) bookCovers.set(book, found);
  return found;
}
// The cover of a book or a PDF as the address of a picture, for wherever it is shown small: on its tab, and at the
// corner of its page. A book's is its first picture; a PDF's is its first page, drawn once and kept as a picture
// for this visit. `key`: the book's own path, or the PDF's. '' if it has none, or it cannot be had now.
const coverKeyOf = (path) => (isBookPage(path) ? path.slice(0, path.search(/\.epub\//i) + 5) : isPdf(path) ? path : null);
const coverUrls = new Map();
// A picture shown small (a cover on a tab, at a page's corner, on a folder's line or card): read once, drawn at most
// 480 pixels wide, and kept as a small JPEG for this visit. Shown from the server's address instead, it was read whole
// each time it appeared, since the browser keeps nothing the server sends of a workspace: for a book of large pictures,
// the whole cover again on every page turned, and a folder's cover on every redraw of the file list. Left as it was if
// it cannot be drawn (an SVG some browsers will not): then the bytes read are kept as they are, so they are still read once.
async function smallPicture(src) {
  if (!src) return '';
  let blob = null, pic;
  try {
    // A copy on this device (a blob: address) is read through a picture: the page may not fetch such an address.
    if (src.startsWith('blob:')) { pic = new Image(); pic.src = src; await pic.decode(); }
    else {
      const r = await fetch(src);
      if (!r.ok) return src;
      blob = await r.blob();
      pic = await createImageBitmap(blob);
    }
    const pw = pic.naturalWidth || pic.width, ph = pic.naturalHeight || pic.height, w = Math.min(480, pw), c = el('canvas');
    c.width = w;
    c.height = Math.max(1, Math.round((ph * w) / pw));
    c.getContext('2d').drawImage(pic, 0, 0, c.width, c.height);
    pic.close?.();
    const small = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.82));
    c.width = c.height = 0;
    return small ? URL.createObjectURL(small) : blob ? URL.createObjectURL(blob) : src;
  } catch { return blob ? URL.createObjectURL(blob) : src; }
}
function coverUrl(key) {
  if (thumbOff(key)) return Promise.resolve('');
  if (!coverUrls.has(key)) coverUrls.set(key, (async () => {
    if (!isPdf(key)) { const p = await bookCover(key); return !p ? '' : smallPicture(net.online ? await mediaSrc(p) : await keptUrl(p)); }
    const drawn = await pdfThumb(key);
    if (!drawn) return '';
    const blob = await new Promise((ok) => drawn.toBlob(ok, 'image/jpeg', 0.82));
    drawn.width = drawn.height = 0;
    return blob ? URL.createObjectURL(blob) : '';
  })().catch(() => '').then((u) => { if (!u) coverUrls.delete(key); return u; }));   // none this time: asked again the next
  return coverUrls.get(key);
}
// On a phone the cover is not in the page but beside the contents button, which floats at the top right there: one
// thumbnail for whatever is being read, identifying it without changing the reading position.
const coverBtn = el('div'), coverBtnImg = el('img');
coverBtn.id = 'coverBtn';
coverBtn.hidden = true;
coverBtnImg.alt = 'Cover of the current book or PDF';
coverBtn.append(coverBtnImg);
$('work').append(coverBtn);
function paintCoverBtn() {
  const path = activeDoc(), key = path && !gateOf(path) ? coverKeyOf(path) : null;
  coverBtn.dataset.key = key || '';
  if (!key) { coverBtn.hidden = true; return; }
  coverUrl(key).then((u) => { if (coverBtn.dataset.key !== key) return; coverBtn.hidden = !u; if (u) coverBtnImg.src = u; });
}
// At the top right of the page of a book or a PDF: its cover, small, so it is plain which book this is however far
// in. In the margin on a wide pane; smaller, beside the contents button, on a narrow one or a phone.
// `room`: how wide the pane has to be for the cover to sit beside the page; in less it is small, in the corner.
// `byText`: beside the text column of a book (which is in the middle of the pane), not at the pane's edge.
function addPageCover(wrap, key, room, byText) {
  const b = el('div', 'pageCover' + (byText ? ' byText' : '')), img = el('img');
  wrap.fitCover = () => b.classList.toggle('tight', wrap.clientWidth < room());   // asked again when the pane changes width, or the text its size
  new ResizeObserver(wrap.fitCover).observe(wrap);
  b.hidden = true;
  img.alt = 'Cover of the current book or PDF';
  img.onload = () => { b.hidden = false; };
  coverUrl(key).then((u) => { if (u) img.src = u; });
  b.append(img);
  wrap.append(b);
}
// PDFs open in a pane, by path: a promise of what gives the document, null if it could not be opened (see drawPdf).
const openPdfs = new Map();
// The first page of a PDF, as a small drawing. null if it cannot be had (not kept, and no server). A PDF being read
// is not opened a second time for it: its first page is drawn from the document the pane has open, so the start of
// the file is not fetched and held twice.
async function pdfThumb(path) {
  if (thumbOff(path)) return null;
  await new Promise((ok) => setTimeout(ok));   // the pane that draws it may be about to open it
  const open = (await openPdfs.get(path))?.();
  const here = net.online && !hub.url;
  if (!open && !here && !kept.has(path)) return null;
  const doc = open || (await pdfOpen(await pdfjs(), path, !here)).doc;
  try {
    const page = await doc.getPage(1), flat = page.getViewport({ scale: 1 }), view = page.getViewport({ scale: 480 / flat.width }), canvas = el('canvas');
    canvas.width = Math.floor(view.width); canvas.height = Math.floor(view.height);
    await page.render({ canvasContext: canvas.getContext('2d'), viewport: view }).promise;
    if (open) page.cleanup();   // what drawing it held, let go: the document is the pane's
    return canvas;
  } finally { if (!open) doc.destroy(); }
}
// On the page of a folder that comes down to one thing: that thing, as a card at the side of the title and the
// description. Its picture is the folder's cover if it has one, else the thing's own (the picture, the video's
// first frame, a PDF's first page, a book's first picture), else the sign of its kind. Pressing the card opens the
// thing in a tab of its own; a book opens where it was last read. False if the folder is not such a one.
function oneCard(article, folder) {
  const one = oneUnder(folder);
  if (!one) return false;
  const pages = one.book ? docs.filter((d) => inBook(one.book, d.path) && inView(d)) : [];
  const target = () => (one.book ? bookTarget({ book: one.book, pages }) : one.path);
  const kind = one.book ? 'docs' : kindOfBits(isAudio(one.path) ? 1 : isVideo(one.path) ? 2 : isImage(one.path) ? 8 : 4);
  const name = one.book ? givenName(one.book).replace(/\.epub$/i, '') : docOf(one.path)?.title || one.path.split('/').pop();
  const card = el('div', 'onecard'), pic = el('div', 'pic'), what = el('div', 'what'), go = el('button', 'main', one.book ? 'Read' : isAudio(one.path) ? 'Play' : 'Open');
  const open = () => { const p = target(); if (!p) return; if (isAudio(p) && playable(p)) askPlay(p); else openDoc(p); };
  card.tabIndex = 0;
  card.setAttribute('role', 'button');
  card.onclick = open;
  card.onkeydown = (e) => { if (e.key === 'Enter' && e.target === card) open(); };
  what.append(el('b', '', name), el('small', '', one.book ? 'Book' : one.path.split('/').pop()), go);
  card.append(pic, what);
  const sign = () => { pic.classList.add('sign'); pic.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" aria-hidden="true">${KIND_ICONS[kind]}</svg>`; };
  const put = (node) => { pic.classList.remove('sign'); pic.replaceChildren(node); };
  const show = async (p) => {
    const u = !p ? '' : net.online ? await mediaSrc(p) : await keptUrl(p);
    if (!u) return false;
    const img = el('img');
    img.alt = '';
    img.onerror = sign;
    img.src = u;
    put(img);
    return true;
  };
  sign();
  (async () => {
    const p = one.path;
    if (thumbOff(one.book || p)) return;   // its thumbnail hidden: the sign of its kind
    const cover = [folder, one.folder].map((f) => covers.get(f)).find(Boolean);
    if (await show(cover)) return;
    if (one.book) { if (!(await show(await bookCover(one.book)))) { const u = await fileThumb(one.book); if (u) put(thumbImg(one.book, u)); } }
    else if (isImage(p)) await show(p);
    else if (isVideo(p) && playable(p)) put(videoThumb(p));
    else if (isPdf(p)) { const c = await pdfThumb(p).catch(() => null); if (c) put(c); else { const u = await fileThumb(p); if (u) put(thumbImg(p, u)); } }
    else { const u = await fileThumb(p); if (u) put(thumbImg(p, u)); }
  })().catch(() => {});
  const h1 = article.querySelector('h1');
  if (h1) h1.before(card); else article.prepend(card);
  return true;
}
// The picture that stands for a folder. As an address (folderCoverUrl; for its line in the file list): its cover
// (its own, else the nearest one inside it), else the first picture in it, else the artwork inside one of its first
// sound files (embeddedArt), else the cover of the first book or PDF in it; '' if it has none. As something to put on a card (folderThumb): the same, with a video's first frame
// coming before a book's cover. What is found is kept until the list of files changes.
let folderCovers = new Map();
const pageCovers = new Set();   // the folders' pictures that are a page drawn small: shown from their top, as a page's own thumbnail is
function folderCoverUrl(root, books = true) {
  const key = (books ? 'b|' : 'p|') + root;
  if (thumbOff(root + '/')) return Promise.resolve('');
  if (!folderCovers.has(key)) folderCovers.set(key, (async () => {
    const url = async (p) => (!p ? '' : smallPicture(net.online ? await mediaSrc(p) : await keptUrl(p)));
    // Chosen on its menu (chooseFolderPicture): that file's picture, else, shuffled, one of its pictures at random.
    const pick = folderPick(root);
    if (pick === '*') {
      const pool = [...pickable(root).filter(isImage), ...[...covers.entries()].filter(([f]) => f === root || f.startsWith(root + '/')).map(([, c]) => c)]
        .filter((p) => !isBookPage(p) && (net.online || onDevice(p)));
      const one = pickOne([...new Set(pool)]);
      const got = one && (await url(one));
      if (got) return got;
    } else if (pick && isPicked(root, pick)) {
      const got = await pickedUrl(pick);
      if (got) return got;
    }
    const cover = [...covers.keys()].filter((f) => f === root || f.startsWith(root + '/')).sort((a, b) => a.length - b.length)[0];
    const inside = docs.filter((d) => d.path.startsWith(root + '/') && !gateOf(d.path) && !thumbOff(d.path));   // nothing whose own thumbnail is hidden
    // Out of reach, a picture kept on this device before one that is not (which cannot be shown now).
    const firstPic = (net.online ? inside : inside.filter((d) => onDevice(d.path))).find((d) => isImage(d.path) && !isBookPage(d.path));
    let pic = (await url(covers.get(cover))) || (await url(firstPic?.path));
    // An album with no picture beside its tracks: the artwork inside the first of them that has one (of the first few).
    for (const t of pic ? [] : inside.filter((d) => isAudio(d.path)).slice(0, 3)) if ((pic = await embeddedArt(t.path))) break;
    if (pic || !books) return pic || '';
    // A book's or a PDF's cover: the first of the first three that has one (a PDF that will not open, or one out of
    // reach and not kept here, gives way to the next, where it used to leave the folder with its sign).
    const keys = [...new Set(inside.filter((d) => isBookPage(d.path) || isPdf(d.path)).map((d) => coverKeyOf(d.path)))].slice(0, 3);
    for (const k of keys) if ((pic = await coverUrl(k))) return pic;
    // Nothing in it with a picture of its own (a folder of notes, of code, of web pages): the first of its documents
    // drawn small, as its own thumbnail is (fileThumb), so it has a picture rather than the sign of its kind (asked,
    // 12 November 2026: "certain folders still just show icons"). Out of reach, only from what is kept here.
    for (const d of inside.filter((x) => thumbable(x.path) && !isAudio(x.path) && (net.online || onDevice(x.path))).slice(0, 3)) if ((pic = await fileThumb(d.path))) { pageCovers.add(pic); return pic; }
    return '';
  })().catch(() => ''));
  return folderCovers.get(key);
}
async function folderThumb(root) {
  if (thumbOff(root + '/')) return null;
  const img = (u) => { if (!u) return null; const i = el('img', pageCovers.has(u) ? 'page' : ''); i.alt = ''; i.src = u; return i; };
  const pick = folderPick(root);
  if (pick && pick !== '*' && isVideo(pick) && isPicked(root, pick) && playable(pick)) return videoThumb(pick);   // a chosen video: its first frame
  const pic = img(await folderCoverUrl(root, false));
  if (pic) return pic;
  const video = docs.find((d) => d.path.startsWith(root + '/') && isVideo(d.path) && playable(d.path) && !gateOf(d.path) && !thumbOff(d.path));
  return video ? videoThumb(video.path) : img(await folderCoverUrl(root));
}
// ---- thumbnails of files that are not pictures (js/thumbs.js; 12 November 2026, asked) ----
// A sound file's is its album's picture or the artwork inside it; a markdown document's, an HTML page's and a source
// file's is its first part drawn small as a page. Each is made from the copy on this device when there is one, so it is
// there with the server off for whatever is kept; else from the server, reading only what it needs (a sound file's tag,
// not its sound; a page's first 64 KB). Made once per visit, as a small JPEG; at most THUMBS_HELD are held, the oldest
// let go first. '' when the file has none, or it cannot be had now (then asked again the next time it is wanted).
const thumbable = (path) => !!path && !isBookPage(path) && (isAudio(path) || /\.(md|markdown)$/i.test(path) || isHtml(path) || isSource(path));
const THUMBS_HELD = 240;
const fileThumbs = new Map();   // path → Promise<{ url, own } or { folder }>: own, a picture made here (let go with it); folder, the album's picture (folderArt)
// Any other file (a PDF or a book whose cover cannot be had, a video that cannot be played here, a file of links), and
// any of these that has no thumbnail of its own or cannot be read now: the picture in its own folder (artOf), if there
// is one (12 November 2026, asked). A picture is its own thumbnail. A thumbnail hidden (thumbOff): none.
function fileThumb(path) {
  if (!path || isImage(path) || isBookPage(path) || thumbOff(path)) return Promise.resolve('');
  if (!thumbable(path)) return folderArt(folderOf(path));
  let got = fileThumbs.get(path);
  if (got) { fileThumbs.delete(path); fileThumbs.set(path, got); }   // the latest asked for are the last let go
  else {
    got = (isAudio(path) ? audioThumb(path) : pageThumb(path)).catch(() => null).then((t) => { if (!t) fileThumbs.delete(path); return t || { url: '' }; });
    fileThumbs.set(path, got);
    while (fileThumbs.size > THUMBS_HELD) {
      const [old, was] = fileThumbs.entries().next().value;
      fileThumbs.delete(old);
      was.then((t) => { if (t.own) URL.revokeObjectURL(t.url); });
    }
  }
  return got.then((t) => (t.folder != null ? folderArt(t.folder) : t.url || folderArt(folderOf(path))));   // an album's picture is asked of folderArt each time: it is held there
}
// What is known to have no thumbnail ({ url: '' } held), told apart from what could not be read now (null: asked again).
const NONE = { url: '' };
// A picture's bytes, drawn at most 480 pixels wide as a JPEG of its own.
async function ownPicture(blob) {
  const pic = await createImageBitmap(blob);
  const w = Math.min(480, pic.width), c = el('canvas');
  c.width = w;
  c.height = Math.max(1, Math.round((pic.height * w) / pic.width));
  c.getContext('2d').drawImage(pic, 0, 0, c.width, c.height);
  pic.close?.();
  const small = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.82));
  c.width = c.height = 0;
  return small ? URL.createObjectURL(small) : '';
}
// Bytes `start` to `end` of a file: from the copy on this device (a slice of it: the whole is never read for this), else
// from the server by ranges (each answer is at most 4 MB: MAX_RANGE in hub.cpp; a server that sends the whole file
// instead is read no further than asked). Null when neither can be had now. `size` is set once it is known.
function byteReader(path) {
  const r = { size: null };
  let copy;
  r.read = async (start, end) => {
    if (copy === undefined) copy = onDevice(path) ? (await idb.get(isPending(path) ? 'files' : 'docs', keyOf(path)).catch(() => null))?.blob || null : null;
    if (copy) { r.size = copy.size; return new Uint8Array(await copy.slice(start, end).arrayBuffer()); }
    if (!net.online) throw unreachable({});
    const parts = [];
    let at = start;
    while (at < end && (r.size == null || at < r.size)) {
      const res = await call(rawUrl(path), { quiet: true, headers: { Range: `bytes=${at}-${end - 1}` } });
      if (res.status === 416) break;   // past the end
      if (!res.ok) throw new Error('the server answered ' + res.status);
      const whole = res.status !== 206, total = /\/(\d+)$/.exec(res.headers.get('Content-Range') || '')?.[1];
      if (total) r.size = Number(total); else if (whole) r.size = Number(res.headers.get('Content-Length')) || null;
      const reader = res.body.getReader();
      let skip = whole ? at : 0, got = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        let v = value;
        if (skip) { const n = Math.min(skip, v.length); v = v.subarray(n); skip -= n; }
        if (v.length) { parts.push(v.subarray(0, end - at - got)); got += Math.min(v.length, end - at - got); }
        if (at + got >= end) { reader.cancel().catch(() => {}); break; }
      }
      if (!got) break;   // the end of the file
      at += got;
      if (whole) break;
    }
    const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let o = 0;
    for (const p of parts) { out.set(p, o); o += p.length; }
    return out;
  };
  return r;
}
// The picture in a folder, for what is in it (an album's, for its tracks): the folder's cover, else the first picture right
// beside them (in that folder itself, not one inside it or above it). Shared by everything there; '' if none, or none can be had now.
const artOf = (folder) => covers.get(folder) || docs.find((d) => folderOf(d.path) === folder && isImage(d.path) && !isBookPage(d.path) && !gateOf(d.path) && !thumbOff(d.path))?.path || '';
const folderArts = new Map();   // the picture's path → Promise<its small picture>; the last 48 asked for
function folderArt(folder) {
  const p = artOf(folder);
  if (!p) return Promise.resolve('');
  let got = folderArts.get(p);
  if (got) { folderArts.delete(p); folderArts.set(p, got); return got.then((t) => t.u || ''); }
  got = (async () => { const src = net.online ? await mediaSrc(p) : await keptUrl(p), u = await smallPicture(src); return { src, u }; })()
    .catch(() => ({})).then((t) => { if (!t.u) folderArts.delete(p); return t; });
  folderArts.set(p, got);
  while (folderArts.size > 48) {
    const [old, was] = folderArts.entries().next().value;
    folderArts.delete(old);
    was.then((t) => { if (t.u && t.u !== t.src) URL.revokeObjectURL(t.u); });   // one made here; the file's own address stays
  }
  return got.then((t) => t.u || '');
}
// A folder that is an album: beside its pictures, nothing but sound. There the folder's picture stands for every track
// and the tracks are not read for their own; elsewhere (a folder of singles, a mix) a track's own artwork comes first.
const isAlbum = (folder) => { const here = docs.filter((d) => folderOf(d.path) === folder && !isImage(d.path) && !isFront(d.path)); return here.length > 0 && here.every((d) => isAudio(d.path)); };
async function audioThumb(path) {
  const folder = folderOf(path);
  if (isAlbum(folder) && (await folderArt(folder))) return { folder };
  const url = await embeddedArt(path);
  if (url) return { url, own: true };
  if (await folderArt(folder)) return { folder };
  return url === '' && net.online ? NONE : null;
}
// The artwork inside a sound file, as a small picture: '' if it has none; null if the file cannot be read now.
async function embeddedArt(path) {
  const r = byteReader(path);
  let art;
  try { art = await audioArt(r.read, r.size); } catch { return null; }
  return art ? ownPicture(new Blob([art.bytes], { type: art.type })) : '';
}
// A document's first part drawn small (drawPage): a markdown document, an HTML page (parsed, nothing in it loaded or
// run) or a source file, with the first picture it shows where it shows it, from this device's copy of it if the page
// is read from there. At most the first 64 KB of the text is read.
const PAGE_READ = 65536;
async function pageThumb(path) {
  let text = null;
  if (onDevice(path)) {
    const copy = await idb.get(isPending(path) ? 'files' : 'docs', keyOf(path)).catch(() => null);
    text = copy?.text != null ? copy.text.slice(0, PAGE_READ) : copy?.blob ? await copy.blob.slice(0, PAGE_READ).text() : null;
  }
  if (text == null) {
    if (!net.online) return null;
    const r = byteReader(path);
    text = new TextDecoder().decode(await r.read(0, PAGE_READ)).replace(/�$/, '');   // a character cut at the end
  }
  const blocks = isHtml(path) ? htmlPage(parsePage(path, text)) : /\.(md|markdown)$/i.test(path) ? markdownPage(text) : codePage(text);
  if (!blocks.length) return NONE;
  let pic = null;
  const src = blocks.find((b) => b.k === 'img')?.src;
  if (relOnly(src)) {
    try {
      const p = resolve(path, src.split('#')[0]), u = !isImage(p) ? '' : net.online && !hub.url ? await mediaSrc(p) : await keptUrl(p);
      if (u) { pic = new Image(); pic.src = u; await pic.decode(); }
    } catch { pic = null; }
  }
  const ext = /(?:\.([a-z0-9]+)|\/([A-Za-z]+))$/i.exec(path);
  const c = drawPage(el('canvas'), blocks, pic, (ext?.[1] || ext?.[2] || '').toUpperCase());
  const blob = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.8));
  c.width = c.height = 0;
  return blob ? { url: URL.createObjectURL(blob), own: true } : null;
}
// A thumbnail as a picture to put in place of a sign: a page drawn small shows its top on a square card.
// ---- thumbnails hidden, on every device (12 November 2026, asked) ----
// Any thumbnail can be hidden from the menu on an item ("Hide its thumbnail"): a file's, a book's, a folder's. Hidden, it
// shows the sign of its kind wherever it was, and nothing is fetched or drawn for it; "Show its thumbnail again" brings
// it back. Kept on the hub with the settings (hub.json's "thumbsOff"; js/thumbs.js, validOff and mergeOff), so every
// device has the same; and on this device, so it holds offline: a change made out of reach is sent when the hub answers
// again (cameBack), merged by when each was last changed. Targets: a file's or a book's path, a folder's ending in "/".
let thumbsOff = new Map();   // target → { target, ts, off }
const thumbOff = (target) => !!target && thumbsOff.get(target)?.off === true;
function loadThumbsOff() {
  const root = config.root, mine = validOff(store.get('thumbsOff:' + root)), theirs = validOff(config.thumbsOff), due = store.get('thumbsOffDue:' + root);
  const list = due && mine ? mergeOff(theirs || [], mine) : theirs || mine || [];
  thumbsOff = new Map(list.map((x) => [x.target, x]));
  store.set('thumbsOff:' + root, list);
  if (due) sendThumbsOff();
}
async function sendThumbsOff() {
  const root = config.root;
  store.set('thumbsOffDue:' + root, true);
  try {
    const c = await api('/api/config', 'PUT', { thumbsOff: [...thumbsOff.values()] });
    if (root !== config.root) return;
    config = ours(c);
    store.set(configSlot(), config);
    store.set('thumbsOffDue:' + root, false);
  } catch { /* still due: sent when the hub answers again, or when the reader next starts with it in reach */ }
}
// The settings were read again because hub.json changed (another device hid or brought one back): taken, if they differ.
function thumbsOffChanged() {
  if (store.get('thumbsOffDue:' + config.root)) return;
  const theirs = validOff(config.thumbsOff) || [];
  if (JSON.stringify(theirs) === JSON.stringify([...thumbsOff.values()])) return;
  thumbsOff = new Map(theirs.map((x) => [x.target, x]));
  store.set('thumbsOff:' + config.root, theirs);
  thumbsRedraw();
}
function setThumbOff(target, off) {
  thumbsOff.set(target, { target, ts: Date.now(), off });
  store.set('thumbsOff:' + config.root, [...thumbsOff.values()]);
  sendThumbsOff();
  thumbsRedraw();
}
// ---- a folder's picture, chosen (12 November 2026, asked) ----
// "Choose its picture…" on a folder's menu: what stands for it on its card and its line, the same on every device. Left
// to the reader (pick ""), it is what folderCoverUrl finds (its cover, the first picture in it, …; the sign of a folder
// when there is none). Chosen, it is one file in it: a picture as it is, a video's first frame, a PDF's first page, a
// book's cover, or the thumbnail fileThumb makes (a song's artwork, a page drawn small). Shuffled (pick "*"), it is one
// of its pictures at random, a different one each visit (chosen again when the list of files changes; out of reach,
// only from those kept on this device). Kept on the hub with the settings (hub.json's "folderPics"; js/thumbs.js,
// validPicks and mergePicks) and on this device, so a choice made out of reach holds and is sent when the hub answers.
let folderPicks = new Map();   // folder ("a/b/") → { folder, pick, ts }
const folderPick = (root) => folderPicks.get(root + '/')?.pick || '';
function loadFolderPicks() {
  const root = config.root, mine = validPicks(store.get('folderPics:' + root)), theirs = validPicks(config.folderPics), due = store.get('folderPicsDue:' + root);
  const list = due && mine ? mergePicks(theirs || [], mine) : theirs || mine || [];
  folderPicks = new Map(list.map((x) => [x.folder, x]));
  store.set('folderPics:' + root, list);
  if (due) sendFolderPicks();
}
async function sendFolderPicks() {
  const root = config.root;
  store.set('folderPicsDue:' + root, true);
  try {
    const c = await api('/api/config', 'PUT', { folderPics: [...folderPicks.values()] });
    if (root !== config.root) return;
    config = ours(c);
    store.set(configSlot(), config);
    store.set('folderPicsDue:' + root, false);
  } catch { /* still due: sent when the hub answers again */ }
}
function folderPicksChanged() {
  if (store.get('folderPicsDue:' + config.root)) return;
  const theirs = validPicks(config.folderPics) || [];
  if (JSON.stringify(theirs) === JSON.stringify([...folderPicks.values()])) return;
  folderPicks = new Map(theirs.map((x) => [x.folder, x]));
  store.set('folderPics:' + config.root, theirs);
  thumbsRedraw();
}
function setFolderPick(root, pick) {
  folderPicks.set(root + '/', { folder: root + '/', pick, ts: Date.now() });
  store.set('folderPics:' + config.root, [...folderPicks.values()]);
  sendFolderPicks();
  thumbsRedraw();
}
// What in a folder may stand for it: its pictures first, then anything else with a thumbnail (a book once, by its cover).
const PICKS_SHOWN = 120;
function pickable(root) {
  const seen = new Set(), pics = [], other = [];
  for (const d of docs) {
    if (!d.path.startsWith(root + '/') || gateOf(d.path) || thumbOff(d.path)) continue;
    const p = isBookPage(d.path) ? coverKeyOf(d.path) : d.path;
    if (!p || seen.has(p)) continue;
    seen.add(p);
    if (isImage(p)) pics.push(p);
    else if (isBookPage(d.path) || isPdf(p) || (isVideo(p) && playable(p)) || thumbable(p)) other.push(p);
  }
  return [...pics, ...other];
}
const isPicked = (root, p) => docs.some((d) => d.path === p || (isBookPage(d.path) && coverKeyOf(d.path) === p)) && p.startsWith(root + '/') && !gateOf(p) && !thumbOff(p);
// The chosen file's picture, as an address: '' if it has none here (a video's frame is not an address: folderThumb draws it).
async function pickedUrl(p) {
  if (isImage(p)) return smallPicture(net.online ? await mediaSrc(p) : await keptUrl(p));
  if (coverKeyOf(p) || /\.epub$/i.test(p)) return coverUrl(p);
  if (isVideo(p)) return '';
  return fileThumb(p);
}
// ---- a collection's picture (13 November 2026, asked: "need thumbnails for those, just thumbnails of whatever docs are
// in them, shuffled") ----
// What is in a collection (its items, folders and tags opened out to their documents, and the collections in it), in
// random order (randomOrder, js/thumbs.js): the first that has a picture stands for it (pickedUrl: a picture, a PDF's first page, a
// book's cover, a page drawn small, a song's artwork). Chosen once a visit, again when the list of files or the
// collections change. Out of reach, only from what is kept on this device. A collection with nothing that has a
// picture keeps its sign. At most COLL_TRIES are tried, so a large collection costs no more than a small one.
const COLL_TRIES = 8;
let collCovers = new Map();   // id -> Promise of an address, or ''
function collDocs(id, seen = new Set()) {
  if (seen.has(id)) return [];
  seen.add(id);
  const out = [...expandTarget('collection:' + id)];
  for (const k of collectionTree(collections).kids.get(id) || []) out.push(...collDocs(k.id, seen));
  return out;
}
function collCoverUrl(id) {
  if (gateOf(collPath(id))) return Promise.resolve('');
  if (!collCovers.has(id)) collCovers.set(id, (async () => {
    const seen = new Set(), list = [];
    for (const p of collDocs(id)) {
      const k = isBookPage(p) ? coverKeyOf(p) : p;
      if (!k || seen.has(k) || gateOf(p) || thumbOff(k) || isVideo(k)) continue;
      seen.add(k);
      if (!net.online && !onDevice(p)) continue;
      if (isImage(k) || isPdf(k) || isBookPage(p) || thumbable(k)) list.push(k);
    }
    for (const k of randomOrder(list).slice(0, COLL_TRIES)) {
      const u = await pickedUrl(k).catch(() => '');
      if (!u) continue;
      if (thumbable(k) && !isAudio(k)) pageCovers.add(u);   // a page drawn small: shown from its top
      return u;
    }
    return '';
  })().catch(() => ''));
  return collCovers.get(id);
}
function chooseFolderPicture(root) {
  showGate(`The picture for “${lineName(root)}”`, (c) => {
    const now = folderPick(root), choices = pickable(root);
    c.append(el('p', 'sub', 'What stands for this folder on its card and in the file list, on every device.'));
    const row = el('div', 'pickWays');
    for (const [pick, label] of [['', 'Found by the hub'], ['*', 'A different one each visit']]) {
      const b = el('button', now === pick ? 'main' : '', label);
      b.setAttribute('aria-pressed', String(now === pick));
      b.onclick = () => { setFolderPick(root, pick); closeGate(); };
      row.append(b);
    }
    c.append(row);
    if (!choices.length) { c.append(el('p', 'sub', 'There is nothing in it with a picture to choose.')); return; }
    c.append(el('p', 'sub', choices.length > PICKS_SHOWN ? `Or choose one (the first ${PICKS_SHOWN} of ${choices.length}):` : 'Or choose one:'));
    const grid = el('div', 'thumbs pickGrid');
    for (const p of choices.slice(0, PICKS_SHOWN)) {
      const t = el('button', 'thumb' + (p === now ? ' on' : '')), sign = kindSign(isImage(p) ? 'pics' : isVideo(p) ? 'video' : isAudio(p) ? 'audio' : 'docs'), name = el('b');
      name.append(el('span', 'nm', isMedia(p) ? showName(p) : givenName(p)));
      t.title = p.slice(root.length + 1);
      t.setAttribute('aria-pressed', String(p === now));
      t.append(sign, name);
      t.onclick = () => { setFolderPick(root, p); closeGate(); };
      t.fill = async () => {
        const pic = isVideo(p) ? videoThumb(p) : await pickedUrl(p).then((u) => (!u ? null : isImage(p) || coverKeyOf(p) || /\.epub$/i.test(p) ? Object.assign(el('img'), { alt: '', src: u }) : thumbImg(p, u))).catch(() => null);   // a picture or a cover fills the card; a page drawn small shows its top
        if (pic && t.isConnected) sign.replaceWith(pic);
      };
      coverSeen.observe(t);
      grid.append(t);
    }
    c.append(grid);
  }, true);
}
// Drawn again wherever thumbnails are shown: the file list, the player, the tabs' covers, and the pages of folders, the
// Inbox, tags and collections (a document's own page has none).
function thumbsRedraw() {
  folderCovers = new Map();   // a folder's picture is chosen from what in it is not hidden
  collCovers = new Map();
  renderTree();
  renderPlayers();
  paintCoverBtn();
  for (let i = 0; i < views.length; i++) {
    const p = state.panes[i]?.active, d = p && docOf(p);
    if (p && (isFront(p) || !d || d.gallery || d.made)) showDoc(i, null, true);
  }
}
// The sign of a kind, where a thumbnail would be.
function kindSign(kind) {
  const i = el('i');
  i.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" aria-hidden="true">${KIND_ICONS[kind]}</svg>`;
  return i;
}
function thumbImg(path, url) {
  const img = el('img', isAudio(path) ? 'art' : 'page');
  img.alt = '';
  img.onerror = () => img.remove();
  img.src = url;
  return img;
}
// In the file list, the sign before a folder's or a book's name gives way to its picture, where it has one (a book
// its cover, an album its artwork): fetched when the line comes into sight, one at a time (see coverSeen).
function coverInto(sign, find) {
  sign.fill = async () => {
    const u = await find();
    if (!u || !sign.isConnected) return;
    const img = el('img');
    img.alt = '';
    img.onload = () => { sign.classList.add('pic'); sign.replaceChildren(img); };
    img.src = u;
  };
  coverSeen.observe(sign);
}
// How much is in a folder, in a number and a word: "12 tracks", "3 books", "40 pictures".
function saysCount(folder) {
  // Pictures beside anything else are company (an album's artwork), and are not counted with it.
  const every = asItems(docs.filter((d) => d.path.startsWith(folder + '/') && !isFront(d.path) && inView(d))), main = every.filter((d) => !isImage(d.path));
  const items = main.length ? main : every, n = items.length;
  const all = (test) => n > 0 && items.every((d) => test(d.path));
  const word = all(isAudio) ? 'track' : all(isImage) ? 'picture' : all(isVideo) ? 'video' : n && items.every((d) => d.book || isPdf(d.path)) ? 'book' : 'item';
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}
// A file's name as it is shown: a picture, a video or a sound file goes by its name without the ending (the reader
// knows what it is, and says so by how it shows it). Anything else keeps its whole name: "notes.md" and "notes.c" are two things.
// What a part of a path was called when it came, where the hub saved it under a shorter name because the whole was too
// long for its system (`asked` in the list; see fit_path in hub.cpp): the list shows the name given, the path stays short.
const givenNames = new Map();
function learnGivenNames() {
  givenNames.clear();
  for (const d of allDocs) {
    if (!d.asked) continue;
    const a = d.asked.split('/'), s = d.path.split('/');
    for (let i = 0; i < s.length && i < a.length; i++) if (s[i] !== a[i]) givenNames.set(s.slice(0, i + 1).join('/'), a[i]);
  }
}
const givenName = (path) => givenNames.get(path) || path.split('/').pop();
const showName = (path) => { const name = givenName(path); return isMedia(path) ? name.replace(/\.[^.]+$/, '') : name; };
// Folders as cards (a set's page; the library on the front page): for each, a picture from inside it (see
// folderThumb), its name, and how much it holds. Pressing a card goes into the folder: to its page; or, where the
// folder is nothing more than one thing and has no front page to say more, straight to the thing; or, for a
// folder that opens out in the file list and has no page, to its place in the list. A folder with sound in it
// has a play button on its card: everything in it is lined up and the first track starts, without going in.
// `kids`: [{ path, unit }], `unit` as unitOf gives it (null for a folder that opens out).
function folderCards(pane, kids) {
  const grid = el('div', 'thumbs sets');
  grid.style.setProperty('--card', cardSize() + 'px');
  for (const kid of kids) {
    const k = kid.unit, t = el('div', 'thumb unit'), sign = el('i'), name = lineName(k ? k.folder : kid.path), locked = !!gateOf(frontOf(kid.path)), count = locked ? 'locked' : saysCount(kid.path);
    const pages = k?.book ? docs.filter((d) => inBook(k.book, d.path) && inView(d)) : [];
    const thing = k?.type === 'one' && k.page.endsWith('/') ? (k.book ? (pages.length ? bookTarget({ book: k.book, pages }) : null) : k.path) : null, to = thing || (k ? k.page : pageOf(kid.path));
    if (to) t.dataset.path = to; else t.dataset.folder = kid.path;
    t.tabIndex = 0;
    t.setAttribute('role', 'button');
    t.title = thing ? name : `${name} · ${count}`;
    sign.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" aria-hidden="true">${KIND_ICONS[kindOf(kid.path)]}</svg>`;
    const label = el('b');
    label.append(el('span', 'nm', name));
    if (!thing) label.append(el('small', '', count));   // on a line of its own, under the name
    t.append(sign, label);
    t.fill = async () => { const pic = await folderThumb(kid.path); if (pic && t.isConnected) sign.replaceWith(pic); };
    coverSeen.observe(t);
    if (!locked && keepableIn(kid.path).length) t.append(cardKeep(kid.path));
    const songs = locked ? [] : docs.filter((d) => isAudio(d.path) && d.path.startsWith(kid.path + '/') && playable(d.path)).map((d) => d.path);
    if (songs.length) {
      const play = el('button', 'ic playB');
      play.innerHTML = `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">${PLAY_ICONS.play}</svg>`;
      play.title = songs.length === 1 ? 'Play it' : `Play these ${songs.length} tracks, one after another`;
      play.setAttribute('aria-label', play.title);
      play.onclick = (e) => { e.stopPropagation(); replaceQueue(songs); saveQueue(); playTrack(queue[0]); renderPlayers(); };
      t.append(play);
    }
    const go = (e) => {
      const side = e.metaKey || e.ctrlKey || e.altKey;
      if (!to) openFolder(kid.path, side); else if (isAudio(to) && playable(to) && !side) askPlay(to); else openDoc(to, { pane, side });
    };
    t.onclick = go;
    t.onkeydown = (e) => { if (e.key === 'Enter' && e.target === t) go(e); };
    grid.append(t);
  }
  return grid;
}
// The library, on the workspace's front page: every folder at the top of the workspace as a card, under the same
// headings as the file list (the pinned ones, the starter material, then each kind), so any of them is one press
// from the front page with nothing to open out first.
function addLibrary(article, pane) {
  const tops = new Map();   // folder at the top -> when something in it last changed
  for (const d of docs) {
    const cut = d.path.indexOf('/'), top = cut < 0 ? '' : d.path.slice(0, cut);
    if (!top || /\.epub$/i.test(top) || !inView(d)) continue;
    tops.set(top, Math.max(tops.get(top) || 0, d.changed || 0));
  }
  const starter = new Set((config.starter || []).map((x) => x.replace(/\/$/, '')));
  const pins = (state.pinned || []).filter((f) => tops.has(f) || tally.has(f));
  const rest = [...tops].filter(([n]) => (collById(STARTER_ID) || !starter.has(n)) && !pins.includes(n)).sort(([a, x], [b, y]) => (b === 'inbox') - (a === 'inbox') || y - x).map(([n]) => n);
  const starterLine = !collById(STARTER_ID);   // the starter material has its own heading until it is a collection
  const groups = [['Pinned', pins], ['cs-learning', starterLine ? [...tops.keys()].filter((n) => starter.has(n) && !pins.includes(n)) : []], ...CATS.map(([cat, label]) => [label, rest.filter((n) => catOf(n) === cat)])].filter(([, list]) => list.length);
  const roots = collectionTree(collections).roots, loose = uploadsShown() ? [] : unfiled().folders.filter((f) => tops.has(f));
  if (!groups.length && !roots.length && !loose.length) return;
  const box = el('div', 'library');
  if (roots.length) box.append(el('h5', '', 'Collections'), collectionCards(pane, roots));
  if (!uploadsShown()) {   // the collections, and what is in none; the kinds live on as the tiles
    if (loose.length) box.append(el('h5', '', 'Unfiled'), folderCards(pane, loose.map((path) => ({ path, unit: unitOf(path) }))));
    article.append(box);
    return;
  }
  for (const [label, list] of groups) box.append(el('h5', '', label), folderCards(pane, list.map((path) => ({ path, unit: unitOf(path) }))));
  article.append(box);
}
// Over the title of a folder's page: the pages above it, from the front page down, each one press away. Over a
// document's (`folder` is then the document itself): the same, down to the folder it is in. `quiet`: the names are
// drawn by the style sheet (from data-name), so the document's text is what it was: the engine reads every word in
// the article into the map highlights are anchored by, and `nav` is one of its blocks.
function addCrumbs(article, pane, folder, path, quiet = false) {
  const steps = [];
  for (let f = folderOf(folder); f; f = folderOf(f)) { const page = pageOf(f); if (page && page !== path && !steps.some((x) => x.page === page)) steps.unshift({ page, name: f.split('/').pop() }); }
  if (config.front && config.front !== path && docOf(config.front)) steps.unshift({ page: config.front, name: config.title || 'Front page' });
  if (!steps.length) return;
  const nav = el('nav', 'crumbs' + (quiet ? ' quiet' : ''));
  nav.setAttribute('aria-label', 'Where this is');
  for (const step of steps) {
    const b = el('button', '', quiet ? null : step.name);
    if (quiet) { b.dataset.name = step.name; b.setAttribute('aria-label', step.name); }
    b.onclick = (e) => { e.stopPropagation(); openDoc(step.page, { pane, side: e.metaKey || e.ctrlKey || e.altKey }); };
    nav.append(b, el('span', '', quiet ? null : '›'));
  }
  article.prepend(nav);
}
// Under the title and description of a folder's page (its front page, or the one made for it): what is in the
// folder. One thing: its card. Folders: a card for each (an album, an author, a chapter's folder of notes), and
// the folder's own files listed, whichever there is more of first. No folders: its files by kind, opened on
// `first`. A folder holding nothing but one folder shows what that one holds, and so on down.
function folderBody(article, pane, folder, first) {
  const u = unitOf(folder);
  if (u?.type === 'one') { oneCard(article, folder); return; }
  let at = folder;
  for (let t; (t = tally.get(at)) && !t.files.length && !t.books.size && t.kids.size === 1;) [at] = t.kids;
  const t = tally.get(at), kids = t ? [...t.kids].map((path) => ({ path, unit: unitOf(path) })) : [], own = t ? t.files.length + t.books.size : 0;
  if (kids.length) {
    const list = () => { if (own) appendBrowse(article, pane, at, u?.kind ?? (at === folder ? first : null), 'browse:' + at, (d) => folderOf(d.path) === at); };
    if (own > kids.length) { list(); article.append(folderCards(pane, kids)); } else { article.append(folderCards(pane, kids)); list(); }
  } else appendBrowse(article, pane, folder, u ? u.kind : first);
  addCover(article, folder);
}
// ---- the console (Devbox: klyle-11/devbox) ------------------------------------------------------------------------
// (31 October 2026; REVIEW.md 106.) A page of its own, first in the Code section, that is no file: small programs typed
// and run on this device as in a browser's console, JavaScript and TypeScript to begin with, each language a session
// that keeps what its entries define, values drawn as trees, the session's variables beside it. Nothing of a codebase
// is run: its files import from each other and are for reading and annotating; a function is copied in to try it.
// Devbox is installed as the engine is (hub/package.json) and served from /vendor/devbox/<version>/ (its manifest names
// the version; sw.js keeps its files, so it opens with the hub out of reach); its runner is sent with eval and nothing
// else. One console for the reader, made the first time its page is shown and kept while the reader is open: its
// sessions live in it, so the page drawn again (a tab come back to, the list redrawn) finds them as they were.
let devbox = null;   // the promise of { host, box }
function loadDevbox() {
  devbox ||= (async () => {
    const r = await fetch('/vendor/devbox/manifest.json');
    if (!r.ok) throw new Error(r.status === 404 ? 'Devbox is not installed: run npm install in hub/ on the computer running the hub, then start the hub again' : `the server answered ${r.status}`);
    const base = `/vendor/devbox/${(await r.json()).version}/`;
    await new Promise((ok, fail) => {
      const link = Object.assign(document.createElement('link'), { rel: 'stylesheet', href: base + 'devbox.css' });
      link.onload = ok;
      link.onerror = () => fail(new Error('its style sheet could not be had'));
      document.head.append(link);
    });
    const { mountConsole } = await import(base + 'console.js');
    const host = el('div', 'devboxHost');
    const box = mountConsole(host, {
      store: { get: (k) => store.get(k), set: (k, v) => store.set(k, v) },   // each language's history, on this device
      highlight: (code, lang) => {
        const name = lang === 'ts' ? 'typescript' : 'javascript';
        if (!window.hljs?.getLanguage(name)) return null;
        const c = el('code', 'hljs');
        c.innerHTML = hljs.highlight(code, { language: name, ignoreIllegals: true }).value;   // as colourCode does: highlight.js's own escaping
        return c;
      },
    });
    return { host, box };
  })();
  devbox.catch(() => { devbox = null; });   // asked again next time
  return devbox;
}
async function showConsole(pane) {
  const v = views[pane];
  v.body.replaceChildren(el('p', 'empty', 'Opening the console…'));
  try {
    const { host } = await loadDevbox();
    if (state.panes[pane]?.active !== CONSOLE) return;   // gone elsewhere meanwhile
    v.body.replaceChildren(host);
    if (!matchMedia('(pointer: coarse)').matches) host.querySelector('.db-area')?.focus({ preventScroll: true });
  } catch (e) {
    v.body.replaceChildren(problemBox(e, 'The console could not be opened'));
  }
}

function showGallery(pane, path) {
  const v = views[pane], folder = folderOf(path), kind = docOf(path).gallery;
  const scroller = el('div', 'scroller'), article = el('article', 'md');
  article.append(el('h1', '', kind === 'collection' ? collById(collIdOf(path))?.name || 'Collection' : kind === 'sheet' ? sheetById(sheetIdOf(path))?.name || 'Sheet' : kind === 'tag' ? '#' + tagOfPath(path) : kind === 'inbox' ? 'Inbox' : lineName(folder)));
  scroller.append(article);
  v.body.replaceChildren(scroller);
  v.scroller = scroller;
  // The folder's own page is whatever the folder is (see folderBody); its music page lists every sound file in it.
  if (kind === 'collection') collectionBody(article, pane, collIdOf(path));
  else if (kind === 'sheet') sheetBody(article, pane, sheetIdOf(path));
  else if (kind === 'tag') tagBody(article, pane, tagOfPath(path));
  else if (kind === 'inbox') inboxBody(article, pane, folder);
  else if (path.endsWith('/')) folderBody(article, pane, folder, ['one', 'set', 'folder'].includes(kind) ? null : kind);
  else {
    // A music page shows the folders under it as cards too, above its list (which has them as lines that open out).
    if (kind === 'music') {
      const under = folder ? folder + '/' : '', subs = new Set();
      for (const d of docs) if (isAudio(d.path) && d.path.startsWith(under) && inView(d)) { const cut = d.path.indexOf('/', under.length); if (cut > 0) subs.add(d.path.slice(0, cut)); }
      if (subs.size) article.append(folderCards(pane, [...subs].map((p) => ({ path: p, unit: unitOf(p) }))));
    }
    appendBrowse(article, pane, folder, kind, 'browse:' + path);
    addCover(article, folder);
  }
  if (kind === 'collection' || kind === 'tag' || kind === 'sheet') addCollectionCrumbs(article, pane, kind === 'collection' ? collIdOf(path) : null); else addCrumbs(article, pane, folder, path);
  // A collection's page has what is done to it under it, as a folder's has; so has a tag's.
  if (kind === 'collection') { const acts = el('div', 'editFront'); acts.append(...collectionActs(collIdOf(path))); article.append(acts); }
  if (kind === 'tag') { const acts = el('div', 'editFront'); acts.append(...tagActs(tagOfPath(path), pane)); article.append(acts); }
  if (kind === 'sheet') { const acts = el('div', 'editFront'); acts.append(...sheetActs(sheetIdOf(path))); article.append(acts); }
  // A folder with no front page has these under the page made for it, as a front page has them (not the inbox, which is the reader's own).
  if (folder && kind !== 'inbox' && kind !== 'collection' && kind !== 'tag' && kind !== 'sheet') {
    const acts = el('div', 'editFront'), say = el('button', '', 'describe…');
    // No front page yet: this gives the folder one (a title and a description), which then stands for it.
    say.title = 'Give this folder a front page: a title and a description of your own';
    say.onclick = () => editFront(pane, `# ${folder.split('/').pop()}\n\n`, folder, () => openDoc(frontOf(folder), { pane }));
    if (!docOf(frontOf(folder)) && !path.endsWith(':music') && !servedFolder(folder)) acts.append(say);
    acts.append(...folderActs(folder));
    article.append(acts);
  }
  ensureSlider(article);
  if (folder && kind !== 'inbox' && kind !== 'collection' && kind !== 'tag' && kind !== 'sheet') { addLockTop(article, folder); addKeepTop(article, folder); }
  scroller.addEventListener('scroll', () => keepPlace(path, scroller.scrollTop), { passive: true });
  scroller.scrollTop = scrollMem.get(pane + ':' + path) ?? placesOf()[path] ?? 0;
}
// The inbox's page: everything in it, at any depth and of any kind, and whatever else reached the hub in the last two
// weeks, from any device (uploaded, or changed on the hub's own disk), the latest first (what is still waiting to be
// sent before all). A file on its own is a card: a picture or a video shows itself, a book or a PDF its cover, and
// anything else the sign of its kind; pressing it opens it, a sound file plays. Files that came in a folder (an upload,
// a folder made in the inbox) are one line for the folder instead, closed (inboxGroup): a folder of 300 photos is one
// entry, not 300 cards. At most 150 entries, and 150 cards in a folder opened.
const LATELY = 14 * 86400;   // seconds: what changed on the hub since then is new
const INBOX_MAX = 150;
const inboxOpen = new Set();   // the folders opened on the inbox's page, while the reader is open (kept over a re-draw)
// The folder a file in the inbox's list came in: under inbox/, the folder at its first level; elsewhere, the folder
// at the top of the workspace. '' for a file on its own (at the top of the inbox, or of the workspace).
function inboxFolderOf(p) {
  const parts = p.split('/');
  if (parts[0] === INBOX) return parts.length > 2 ? INBOX + '/' + parts[1] : '';
  return parts.length > 1 ? parts[0] : '';
}
function inboxBody(article, pane, folder) {
  const when = (d) => (d.book ? Math.max(...d.pages.map((p) => p.changed || 0)) : isPending(d.path) ? Number.MAX_VALUE : d.changed || 0);
  const since = Date.now() / 1000 - LATELY;
  const newest = sortFor('inbox').desc;
  const all = asItems(docs.filter((d) => (d.path.startsWith(folder + '/') || (d.changed || 0) >= since) && !isFront(d.path) && !d.front && !d.made && !d.gallery && inView(d)))
    .sort((a, b) => when(b) - when(a));
  // Into entries: a file on its own, or a folder with two or more of the files in it (one alone stays a card).
  const byFolder = new Map();
  for (const d of all) { const f = inboxFolderOf(d.book || d.path); if (f) (byFolder.get(f) || byFolder.set(f, []).get(f)).push(d); }
  const entries = [], placed = new Set();
  for (const d of all) {
    const f = inboxFolderOf(d.book || d.path), group = f && byFolder.get(f);
    if (group && group.length > 1) { if (!placed.has(f)) { placed.add(f); entries.push({ folder: f, items: group }); } }
    else entries.push({ item: d });
  }
  entries.splice(INBOX_MAX);   // the 150 latest, shown either way round
  if (!newest) { entries.reverse(); for (const e of entries) if (e.items) e.items = [...e.items].reverse(); }
  article.append(el('p', 'sub', `What is in the inbox, and whatever reached the hub in the last two weeks, from any device: ${newest ? 'the latest' : 'the oldest'} first. What came in a folder is under the folder.`));
  const away = asideShown.on ? 0 : asItems(docs.filter((d) => (d.path.startsWith(folder + '/') || (d.changed || 0) >= since) && !isFront(d.path) && !d.front && !d.made && !d.gallery && putAway(d.path))).length;
  if (away) article.append(asideNote(away, () => showDoc(pane, null, true)));
  if (!entries.length) { article.append(el('p', 'empty', 'Nothing here yet. What is added with “add files”, or anywhere from any device, shows here.')); return; }
  // One bar over it all, staying in sight as it scrolls: the order, and the size of the cards (marked as the page's own
  // slider, so ensureSlider adds no other before the first run of cards, which may be inside a folder opened).
  const bar = el('div', 'listBar');
  if (all.length > 1) bar.append(sortToggle('inbox', () => showDoc(pane, null, true)));
  bar.append(sizeSlider(' auto'));
  article.append(bar);
  // Files on their own one after another share a run of cards; a folder breaks the run with its line.
  let grid = null;
  for (const e of entries) {
    if (e.folder) { grid = null; article.append(inboxGroup(e.folder, e.items, pane, when)); continue; }
    if (!grid) { grid = el('div', 'thumbs'); grid.style.setProperty('--card', cardSize() + 'px'); article.append(grid); }
    grid.append(inboxCard(e.item, pane));
  }
}
// A folder on the inbox's page: one line, closed, with the folder's picture (artOf) or sign, its name, how many of
// its files are listed and when the latest came, and a button to its own page. Opened, its files as cards, made only
// then (a large upload costs nothing until it is opened). Opened or closed is remembered while the reader is open.
function inboxGroup(folder, items, pane, when) {
  const det = el('details', 'inboxFolder'), sum = el('summary');
  sum.dataset.folder = folder;   // the ⋯ menu of a folder
  const pic = el('span', 'fpic'), art = artOf(folder);
  pic.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h6l2 2h10v12H3z"/></svg>`;
  const show = (u) => { if (!u) return false; const img = el('img', pageCovers.has(u) ? 'page' : ''); img.alt = ''; img.onerror = () => img.remove(); img.src = u; pic.replaceChildren(img); return true; };
  // The picture right in the folder (artOf), else whatever stands for the folder elsewhere (folderCoverUrl: a picture
  // deeper in it, a song's artwork, a book's or PDF's cover, a document drawn small), so a folder that came with no
  // picture at its top no longer shows only the sign.
  // Looked for once the line comes into sight (coverSeen), as the file list's are.
  pic.fill = async () => {
    if (thumbOff(folder + '/') || !pic.isConnected) return;
    if (art && !thumbOff(art) && show(await (net.online ? mediaSrc(art) : keptUrl(art)).catch(() => ''))) return;
    show(await folderCoverUrl(folder));
  };
  coverSeen.observe(pic);
  const latest = Math.max(...items.map((d) => (when(d) === Number.MAX_VALUE ? Date.now() / 1000 : when(d))));
  const waiting = items.filter((d) => isPending(d.path)).length;
  const name = folder.startsWith(INBOX + '/') ? givenName(folder) : lineName(folder);
  const words = el('span', 'fwords');
  words.append(el('b', '', name), el('small', '', `${items.length} file${items.length === 1 ? '' : 's'}` + (waiting ? `, ${waiting} waiting to be sent` : latest > 0 ? ` · latest ${agoSaid(latest * 1000).replace(/ \(.*\)$/, '')}` : '')));
  sum.append(pic, words);
  const page = pageOf(folder);
  if (page) {
    const go = el('button', 'fopen', 'open');
    go.type = 'button';
    go.title = 'Open the folder’s own page: everything in it';
    go.onclick = (e) => { e.preventDefault(); e.stopPropagation(); openDoc(page, { pane, side: e.metaKey || e.ctrlKey || e.altKey }); };
    sum.append(go);
  }
  det.append(sum);
  const fill = () => {
    if (det.querySelector('.thumbs')) return;
    const grid = innerGrid();   // inside the folder opened out: smaller than the page's own cards
    for (const d of items.slice(0, INBOX_MAX)) grid.append(inboxCard(d, pane, folder));
    det.append(grid);
    if (items.length > INBOX_MAX) det.append(el('p', 'sub', `The ${INBOX_MAX} ${sortFor('inbox').desc ? 'latest' : 'oldest'} of ${items.length}; the rest are on the folder’s own page.`));
  };
  if (inboxOpen.has(folder)) { det.open = true; fill(); }
  det.ontoggle = () => { if (det.open) { inboxOpen.add(folder); fill(); } else inboxOpen.delete(folder); };
  return det;
}
// A card of the inbox's page. `within`: the folder it is shown under, so its name is said from there.
function inboxCard(d, pane, within = '') {
  const p = d.path, booky = !!d.book || isPdf(p), to = d.book ? bookTarget(d) : p, t = el('div', 'thumb ' + (booky ? 'book' : 'unit'));
  t.dataset.path = to;
  t.tabIndex = 0;
  t.setAttribute('role', 'button');
  t.title = p + (isPending(p) ? '\nwaiting to be sent' : '');
  const off = thumbOff(d.book || p);   // its thumbnail hidden: the sign of its kind, and nothing fetched for it
  if (isImage(p) && !off) { const img = el('img'); img.loading = 'lazy'; img.alt = ''; img.onload = () => shapeCard(img); mediaSrc(p).then((src) => { img.src = src; }); t.append(img); }
  else if (isVideo(p) && playable(p) && !off) { const still = videoThumb(p); still.addEventListener('loadedmetadata', () => shapeCard(still)); t.append(still); }
  else {
    const sign = el('i');
    sign.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" aria-hidden="true">${KIND_ICONS[booky ? 'docs' : isAudio(p) ? 'audio' : isVideo(p) ? 'video' : isImage(p) ? 'pics' : d.links ? 'pics' : 'notes']}</svg>`;
    t.append(sign);
    if (booky && !off) {
      t.fill = async () => {
        let pic = null;
        if (d.book) { const c = await bookCover(d.book), u = !c ? '' : net.online ? await mediaSrc(c) : await keptUrl(c); if (u) { pic = el('img'); pic.alt = ''; pic.onerror = () => pic.remove(); pic.src = u; } }
        else pic = await pdfThumb(p).catch(() => null);   // a PDF that will not open has no first page to show
        if (!pic) { const u = await fileThumb(d.book || p); if (u) pic = thumbImg(d.book || p, u); }   // none of its own: the picture in its folder
        if (pic && t.isConnected) sign.replaceWith(pic);
      };
      coverSeen.observe(t);
    } else if (!off && !isImage(p)) {   // a sound file's artwork, a document's page drawn small, else the picture in its folder
      t.fill = async () => { const u = await fileThumb(p); if (u && t.isConnected) sign.replaceWith(thumbImg(p, u)); };
      coverSeen.observe(t);
    }
  }
  const name = d.book ? d.title : isBinary(p) ? showName(p) : d.title || p.split('/').pop();
  const b = el('b', '', name);
  const sub = within ? folderOf(d.book || p).slice(within.length + 1) : '';   // deeper in the folder: where, under the name
  if (sub) { b.textContent = ''; b.classList.add('two'); b.append(el('span', 'nm', name), el('small', '', sub)); }
  t.append(b);
  if (booky) t.append(el('em', '', d.book ? 'EPUB' : 'PDF'));
  if (!d.book && !isPending(p)) t.append(keepBtn(p));
  const go = (e) => { const side = e.metaKey || e.ctrlKey || e.altKey; if (isAudio(to) && playable(to) && !side) askPlay(to); else openDoc(to, { pane, side }); };
  t.onclick = go;
  t.onkeydown = (e) => { if (e.key === 'Enter' && e.target === t) go(e); };
  return t;
}
// A folder's page as a table (the "table" beside "gallery" or "list" over what it shows): a line for each file or book,
// with the sign of its kind, a small picture of it where it has one (a picture, a video's first frame, a PDF's first
// page, a book's cover: fetched as the line comes into sight, as the gallery's cards are), its name (and the folder it is in, below the one shown), its kind, its size, when it last
// changed, and at its end the button that keeps it on this device (as on a gallery's card: a copy to open without the
// server; pressed again, the copy goes; a book, the whole book) and one that downloads it. The headings sort it (pressed again, the other way), remembered for every
// folder. Sizes are the server's (/api/files, once for the folder until the list of documents changes); "—" where the
// server cannot say (a file waiting to be sent, another hub, offline, a folder served where it is). Pressing a line
// opens the file, as in the list; a sound file plays.
const folderSizes = new Map();   // folder → { at: the docs they were asked with, got: Promise<Map path → { size, changed }> }
function sizesIn(folder) {
  const c = folderSizes.get(folder);
  if (c && c.at === docs) return c.got;
  const got = !net.online || hub.url ? Promise.resolve(new Map())
    : api('/api/files?path=' + encodeURIComponent(folder)).then((list) => new Map(list.map((f) => [f.asked || f.path, f]))).catch(() => new Map());
  folderSizes.delete(folder);
  folderSizes.set(folder, { at: docs, got });
  while (folderSizes.size > 8) folderSizes.delete(folderSizes.keys().next().value);   // the last few folders looked at
  return got;
}
// The table's headings set the list's rule (sortFor), so the table and the gallery or list agree: 'changed' is the rule's 'added'.
function fileTable(listing, files, folder, pane, whereOf, key = 'browse:' + folder) {
  const rule = sortFor(key), sort = { by: rule.by === 'added' ? 'changed' : ['name', 'kind', 'size'].includes(rule.by) ? rule.by : 'name', desc: ['name', 'kind', 'size', 'added'].includes(rule.by) ? rule.desc : false };
  const fileOf = (d) => d.book || d.path;
  const kindOf = (d) => (d.book ? 'EPUB' : (/\.([a-z0-9]{1,6})$/i.exec(d.path)?.[1] || '').toUpperCase() || '—');
  const nameOf = (d) => (d.book ? d.title : isBinary(d.path) ? showName(d.path) : titleOf(d));
  const signOf = (d) => KIND_ICONS[d.book || isPdf(d.path) ? 'docs' : isImage(d.path) ? 'pics' : isVideo(d.path) ? 'video' : isAudio(d.path) ? 'audio' : d.links ? 'pics' : isSource(d.path) ? 'code' : 'notes'];
  const spread = new Set(files.map((d) => folderOf(fileOf(d)))).size > 1;
  const pictured = (d) => !!d.book || isPdf(d.path) || isImage(d.path) || isVideo(d.path) || thumbable(d.path) || !!artOf(folderOf(d.path)), pics = files.some(pictured);
  const table = el('table', 'files'), head = el('thead'), body = el('tbody'), hr = el('tr');
  const cols = [['', '', 'sign'], ...(pics ? [['', '', 'pic']] : []), ['name', 'Name', 'name'], ['kind', 'Kind', 'kind'], ['size', 'Size', 'size'], ['changed', 'Changed', 'when'], ['', '', 'dl']];
  cols.forEach(([by, label, cls]) => {
    const th = el('th');
    th.className = cls;
    if (by) {
      const b = el('button', '', label);
      b.type = 'button';
      if (sort.by === by) { th.setAttribute('aria-sort', sort.desc ? 'descending' : 'ascending'); b.append(sort.desc ? ' ▾' : ' ▴'); }
      b.onclick = () => { setSort(key, by === 'changed' ? 'added' : by, sort.by === by ? !sort.desc : by === 'size' || by === 'changed'); fileTable(listing, files, folder, pane, whereOf, key); };
      th.append(b);
    } else th.append(el('span', 'vh', { sign: 'Kind of file', pic: 'Picture', dl: 'Keep on this device, or download' }[cls]));
    hr.append(th);
  });
  head.append(hr);
  table.append(head, body);
  listing.querySelector('table.files')?.replaceWith(table) ?? listing.append(table);
  const fill = (sizes) => {
    const info = (d) => sizes.get(fileOf(d)) || {};
    const changed = (d) => info(d).changed || (d.book ? Math.max(0, ...d.pages.map((p) => p.changed || 0)) : d.changed || 0);
    const value = { name: nameOf, kind: kindOf, size: (d) => info(d).size ?? -1, changed };
    const rows = [...files].sort((a, b) => {
      const x = value[sort.by](a), y = value[sort.by](b);
      const c = typeof x === 'string' ? x.localeCompare(y, undefined, { numeric: true, sensitivity: 'base' }) : x - y;
      return (sort.desc ? -c : c) || nameOf(a).localeCompare(nameOf(b), undefined, { numeric: true });
    });
    body.replaceChildren(...rows.map((d) => {
      const tr = el('tr'), file = fileOf(d), to = d.book ? bookTarget(d) : d.path, n = info(d).size, t = changed(d);
      tr.dataset.path = to;
      tr.tabIndex = 0;
      const sign = el('td', 'sign'), name = el('td', 'name'), dl = el('td', 'dl');
      sign.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" aria-hidden="true">${signOf(d)}</svg>`;
      name.append(el('span', '', nameOf(d)));
      if (spread && whereOf(d) !== 'here') name.append(el('small', '', whereOf(d)));
      name.title = file;
      const when = el('td', 'when', t ? new Date(t * 1000).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
      if (t) when.title = new Date(t * 1000).toLocaleString();
      if (isPending(file)) dl.append(el('small', '', 'not sent yet'));
      else {
        if (d.book && d.pages.length) dl.append(bookKeep(d));
        else if (!d.book && canKeep(file) && !gateOf(file)) dl.append(keepBtn(file));
        dl.append(dlLink(file, n));
      }
      tr.append(sign, ...(pics ? [thumbCell(d)] : []), name, el('td', 'kind', kindOf(d)), el('td', 'size', n != null ? fileSize(n) : '—'), when, dl);
      const go = (e) => { const side = e.metaKey || e.ctrlKey || e.altKey; if (isAudio(to) && playable(to) && !side) askPlay(to); else openDoc(to, { pane, side }); };
      tr.onclick = go;
      tr.onkeydown = (e) => { if (e.key === 'Enter' && e.target === tr) go(e); };
      return tr;
    }));
  };
  fill(new Map());
  sizesIn(folder).then((sizes) => { if (table.isConnected && sizes.size) fill(sizes); });
}
// A book's keep button in a line of the table: the whole book (tabKeepBtn), drawn again once it has been pressed.
function bookKeep(d) {
  const b = tabKeepBtn(d.pages[0].path), press = b.onclick;
  b.onclick = async (e) => { await press(e); if (b.isConnected) b.replaceWith(bookKeep(d)); };
  return b;
}
// A line's small picture: a picture itself (lazily), a video's first frame (videoThumb), a PDF's first page or a book's
// cover (coverUrl: drawn once, small, for this visit, when the line comes into sight), a sound file's artwork or a
// document's page drawn small (fileThumb, likewise). Empty for anything else.
function thumbCell(d) {
  const td = el('td', 'pic'), p = d.path;
  if (thumbOff(d.book || p)) return td;   // its thumbnail hidden
  if (!d.book && isVideo(p) && playable(p)) { td.append(videoThumb(p)); return td; }
  if (!d.book && !isPdf(p) && !isImage(p)) { td.fill = async () => { const u = await fileThumb(p); if (u && td.isConnected) td.append(thumbImg(p, u)); }; coverSeen.observe(td); return td; }
  const img = el('img');
  img.alt = '';
  img.loading = 'lazy';
  img.onerror = () => img.remove();
  if (isImage(p)) { pictureSrc(p).then((u) => { if (u) img.src = u; }); td.append(img); return td; }
  td.fill = async () => { const u = (await coverUrl(d.book || p)) || (await fileThumb(d.book || p)); if (u && td.isConnected) { img.src = u; td.append(img); } };
  coverSeen.observe(td);
  return td;
}
const fileSize = (n) => (n < 1024 ? n + ' B' : n < 1 << 20 ? Math.max(1, Math.round(n / 1024)) + ' KB' : n < 1 << 30 ? (n / (1 << 20)).toFixed(n < 10 << 20 ? 1 : 0) + ' MB' : (n / (1 << 30)).toFixed(2) + ' GB');


// ---- one menu on every item ----------------------------------------------------------------------------------------
// The same few actions wherever a thing is seen: a line in the file list, a card, a row of a table or a listing, a
// result of the search, a card of the inbox, a tab, a note. The menu opens from the ⋯ that appears at the end of a line
// or card pointed at, the context menu on a computer, or a long press on a touch screen. What each action does is the
// reader's own (keepCopy, dropCopy, keepFolder, dropFolder, chooseCollection, startPick, openDoc, openOut), so the
// buttons that were there before do the same as the menu.
const ITEM_TARGETS = '.acc > summary[data-folder], .acc > summary[data-coll], .accFile[data-path], .sect.group .file[data-target], .latest.tagbox .tick[data-target], .tagList .item[data-target], #tree summary[data-folder], #tree summary[data-coll], #tree summary[data-colls], #tree .file[data-path], .listing .item[data-path], .thumb[data-path], .thumb[data-folder], table.files tr[data-path], #found .hit[data-path], #seekNow .hit[data-path], #notes .note[data-id], .tab[title], .tag[data-chip]';
// What an element on the page stands for: { kind: 'file' | 'book' | 'folder' | 'collection' | 'note', path | id }.
function itemOf(node) {
  const e = node.closest?.(ITEM_TARGETS);
  if (!e) return null;
  if (e.dataset.chip) return { kind: 'tag', tag: e.dataset.chip, el: e };   // a tag's chip
  if (e.dataset.coll) return { kind: 'collection', id: e.dataset.coll, el: e };
  if (e.dataset.colls) return { kind: 'collections', el: e };   // the file list's "Collections" line, over them all
  if (e.dataset.id && e.matches('#notes .note')) return { kind: 'note', id: e.dataset.id, el: e };
  if (e.dataset.folder) return { kind: 'folder', path: e.dataset.folder, el: e };
  if (e.dataset.target) {   // a line under a tag: what it was put there as
    const t = e.dataset.target, kind = targetKind(t), path = targetPath(t);
    const it = kind === 'collection' ? { kind, id: collIdOf(t) } : kind === 'note' ? { kind, id: t.slice(t.indexOf('#note:') + 6) } : kind === 'folder' ? { kind, path } : itemFromPath(path);
    return { ...(it || { kind: 'none' }), el: e };
  }
  const it = itemFromPath(e.dataset.path ?? e.title);
  return it ? { ...it, el: e } : null;
}
// What a path in the reader stands for, as itemOf gives it (without the element).
function itemFromPath(path) {
  if (!path) return null;
  if (isCollPath(path)) return { kind: 'collection', id: collIdOf(path) };
  if (isSheetPath(path)) return sheetById(sheetIdOf(path)) ? { kind: 'sheet', id: sheetIdOf(path) } : null;
  if (path.endsWith(':music')) return { kind: 'folder', path: path.slice(0, -6) };
  if (path.endsWith('/')) return { kind: 'folder', path: path.slice(0, -1) };
  const at = path.search(/\.epub\//i);
  if (at >= 0) return { kind: 'book', path: path.slice(0, at + 5), page: path };
  if (bookSet.has(path)) return { kind: 'book', path };
  return docOf(path) ? { kind: 'file', path } : null;
}
const itemMenu = el('div');
itemMenu.id = 'itemMenu';
itemMenu.hidden = true;
itemMenu.setAttribute('role', 'menu');
document.body.append(itemMenu);
const itemDots = el('button', 'ic', '⋯');
itemDots.id = 'itemDots';
itemDots.hidden = true;
itemDots.title = 'What can be done with this';
itemDots.setAttribute('aria-label', itemDots.title);
document.body.append(itemDots);
let dotsFor = null;   // the element the ⋯ is over
function closeItemMenu() { itemMenu.hidden = true; itemMenu.replaceChildren(); }
// The menu's lines for an item: [label, what it does, (asks again first)].
function itemActions(it) {
  const out = [], put = (label, go, ask = false) => out.push([label, go, ask]);
  const target = (p) => encPath(p);
  // "in a new tab": a tab of its own in the middle pane, after the ones there, what is open left open (as after the tab
  // bar's +); each such press another tab. Not offered for what has a tab already, which openDoc would only go to.
  const tabbed = (has) => state.panes.some((x) => x.tabs.some(has));
  const newTab = (label, path, has = (t) => t === path) => { if (!tabbed(has)) put(label, () => openDoc(path, { pane: phone.matches ? state.active : 0, keep: true })); };   // a phone shows one pane: that one
  if (it.kind === 'file' || it.kind === 'book') {
    const open = it.page || (it.kind === 'book' ? bookTarget({ book: it.path, pages: docs.filter((d) => inBook(it.path, d.path)) }) : it.path);
    newTab('Open in a new tab', open, it.kind === 'book' ? (t) => inBook(it.path, t) : undefined);   // a book is one tab, whatever its page
    if (!phone.matches) put('Open beside', () => openDoc(open, { side: true }));   // a phone shows one pane: there it would only open it
    if (it.kind === 'book') {
      const pages = docs.filter((d) => inBook(it.path, d.path)), missing = pages.filter((d) => !kept.has(d.path) && !isPending(d.path));
      if (!missing.length && pages.length) put('Remove the book from this device', async () => { for (const d of pages) await dropCopy(d.path); for (const p of [...kept]) if (inBook(it.path, p)) await dropCopy(p); views.forEach((_, i) => renderTabs(i)); }, true);
      else if (net.online && !keeping) put('Keep the whole book on this device', () => keepAll(givenName(it.path).replace(/\.epub$/i, ''), missing, it.path));
    } else if (pinned(it.path)) {
      put('Always on this device: connection…', () => statusFlyout(phone.matches ? $('mMore') : pointRect(menuAt)));   // under the phone's ⋯, or where the menu was
    } else if (canKeep(it.path) && !gateOf(it.path) && !isPending(it.path)) {
      if (kept.has(it.path)) put('Remove from this device', () => dropCopy(it.path), true);
      else if (net.online) put('Keep on this device', () => keepCopy(it.path));
    }
    put('Add to a collection…', () => chooseCollection([target(it.path)], (c) => openDoc(collPath(c.id))));
    put('Tag…', () => askTag({ label: refLabel(it.kind === 'book' ? givenName(it.path) : isMedia(it.path) ? showName(it.path) : titleOf(docOf(it.path)) || it.path), target: target(it.path) }));
    if (it.kind === 'file' && !isPending(it.path)) put('Download', () => openOut(rawUrl(it.path), givenName(it.path)));
    put(thumbOff(it.path) ? 'Show its thumbnail again' : 'Hide its thumbnail (on every device)', () => setThumbOff(it.path, !thumbOff(it.path)));
    out.push(showHereAct(it));
    if (putAway(it.path)) put('Bring back (it was put away)', () => bringBack(asideFiles.has(it.path) ? it.path : [...asideDirs].find((d) => it.path.startsWith(d))));
    else put('Put away on this device', () => putAside([it.path]));
  } else if (it.kind === 'folder') {
    const page = pageOf(it.path);
    if (page) { put('Open its page', () => openDoc(page)); newTab('Open its page in a new tab', page); }
    const h = folderHere(it.path);
    if (h.items.length) {
      if (h.all) put('Remove the copies from this device', () => dropFolder(it.path), true);
      else if (net.online && !keeping) put(h.here ? 'Keep the rest on this device' : 'Keep all of it on this device', () => keepFolder(it.path));
    }
    // Pinned or not: its mark on the line is not shown on a phone, where a line is its name and little else.
    { const on = (state.pinned || []).includes(it.path); put(on ? 'Unpin from the top of the list' : 'Pin to the top of the list', () => { state.pinned = on ? state.pinned.filter((f) => f !== it.path) : [...(state.pinned || []), it.path]; save(); renderTree(); }); }
    put('Add to a collection…', () => chooseCollection([target(it.path) + '/'], (c) => openDoc(collPath(c.id))));
    put('Tag…', () => askTag({ label: lineName(it.path), target: target(it.path) + '/' }));
    put(thumbOff(it.path + '/') ? 'Show its picture again' : 'Hide its picture (on every device)', () => setThumbOff(it.path + '/', !thumbOff(it.path + '/')));
    if (!thumbOff(it.path + '/') && !gateOf(frontOf(it.path))) put('Choose its picture…', () => chooseFolderPicture(it.path));
    out.push(showHereAct(it));
    if (asideDirs.includes(it.path + '/')) put('Bring back (it was put away)', () => bringBack(it.path + '/'));
    else put('Put away on this device', () => putAside([it.path + '/']));
  } else if (it.kind === 'collection') {
    const c = collById(it.id);
    if (!c) return out;
    put('Open', () => openDoc(collPath(it.id)));
    newTab('Open in a new tab', collPath(it.id));
    put('Add things…', () => startPick([], it.id));
    put('New collection inside…', () => askNewCollection(it.id));
    put('Tag…', () => askTag({ label: refLabel(c.name), target: 'collection:' + it.id }));
    put('Rename…', () => showGate(`Rename “${c.name}”`, (card) => { const [w, name] = field('Its name'), go = el('button', 'main', 'Rename'); name.value = c.name; go.onclick = () => { renameCollection(it.id, name.value); closeGate(); }; onEnter(name, () => go.click()); card.append(w, go); }, true));
    put('Delete collection (nothing in it is removed)', () => { const up = c.parent ? collPath(c.parent) : config.front; deleteCollection(it.id); if (activeDoc() === collPath(it.id) && up && docOf(up)) openDoc(up); }, true);
  } else if (it.kind === 'sheet') {
    const s = sheetById(it.id), h = sheetHere(it.id);
    if (!s) return out;
    put('Open', () => openDoc(sheetPath(it.id)));
    newTab('Open in a new tab', sheetPath(it.id));
    put('Change what it finds…', () => askSheet(it.id));
    put('Another like it…', () => askSheet(null, s.rule));
    if (h.missing.length && net.online && !keeping) put(`Keep the documents it draws from on this device (${h.missing.length})`, () => keepSheet(it.id));
    put('Delete sheet (no highlight or note is removed)', () => { const was = activeDoc() === sheetPath(it.id); deleteSheet(it.id); if (was && config.front && docOf(config.front)) openDoc(config.front); }, true);
  } else if (it.kind === 'collections') {
    // The "Collections" line of the file list had no menu, so a right click on it gave the browser's own (13 November 2026).
    const det = it.el.parentNode, any = [...det.querySelectorAll(':scope > .kids details')];
    put('New collection…', () => askNewCollection(null));
    if (!det.open) put('Show the collections', () => { det.open = true; });
    else {
      put('Put the collections away', () => { det.open = false; });
      if (any.some((d) => d.open)) put('Close every collection', () => { for (const d of any) d.open = false; });
    }
  } else if (it.kind === 'tag') {
    const g = groups.find((x) => x.tag === it.tag);
    put('Open its page', () => { if (seekOn() && !seekEl.hidden) closeSeek(); openDoc(tagPath(it.tag)); });
    newTab('Open its page in a new tab', tagPath(it.tag));
    if (!phone.matches) put('Open its page beside', () => openDoc(tagPath(it.tag), { side: true }));
    const keep = tagKeepAct(it.tag);
    if (keep) out.push(keep);
    put('Find what carries it', () => findTagged(it.tag));
    put('Add…', () => askAddTag(it.tag));
    put('Pick things for it…', () => startPickInto(it.tag));
    if (g) put('Delete tag (nothing under it is removed)', () => { groups = groups.filter((x) => x !== g); saveGroups(); renderTree(); }, true);
  } else if (it.kind === 'note') {
    const n = notes.find((x) => x.id === it.id);
    if (!n) return out;
    put('Go to it', () => showNote(it.id));
    put('Tag…', () => askTag({ label: refLabel(n.text || n.quote) || 'note', target: `${target(n.doc)}#note:${n.id}` }));
    put('Add to a collection…', () => chooseCollection([`${target(n.doc)}#note:${n.id}`], (c) => openDoc(collPath(c.id))));
  }
  return out;
}
// "Show on this device" (3 November 2026): from an item in the hub to the real file on the device in hand. A page cannot
// open a file manager, so what it does depends on where the reader is:
// - on the hub's own computer (the session says `here`), the server shows it there: Finder or File Explorer with it
//   selected, or its folder opened on Linux (POST /api/reveal; API.md, "Show on this device"). A file, a book's .epub, a
//   folder. Needs the server running: greyed out, saying so, when it is out of reach.
// - anywhere else (the phone), only what is saved on this device: the copy kept in this browser's storage is handed to
//   the share sheet ("Save to Files" on an iPhone, or open it in another app), or where there is none (a computer's
//   browser), saved as a download. Works with the server off. Greyed out, with the reason, for what is not kept here
//   (the user's ask: "greyed out if the file isn't saved to the device"), a folder, or a book (kept as its pages, not
//   as the .epub file).
// The line: [label, what it does, asks again, why it cannot be done (greyed out) or ''].
function showHereAct(it) {
  const label = 'Show on this device', off = (why) => [label, null, false, why];
  const path = it.path;
  if (path === CONSOLE) return off('The console is a page of the hub, not a file.');
  if (!hub.url && session?.here) {
    if (isPending(path)) return off('It is still waiting to be sent to the hub, so it is not on this computer’s disk yet.');
    if (!net.online) return off('The hub’s server is not running: start it, and this shows it in the file manager.');
    return [label, () => revealHere(path)];
  }
  if (it.kind === 'folder') return off('A folder can be shown only on the hub’s own computer. Here, show a file in it that is kept on this device.');
  if (it.kind === 'book') return off('A book is kept here as its pages, not as its .epub file. On the hub’s own computer this shows the file.');
  if (!kept.has(path)) return off('Not saved on this device. Keep it on this device first (in this menu, with the server in reach).');
  return [label + '…', () => handOver(path)];
}
async function revealHere(path) {
  let r, why = '';
  try { r = await call('/api/reveal', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path }) }); }
  catch { return sayHere(`“${givenName(path)}” was not shown: the hub’s server is not reachable.`); }
  if (r.ok) { const a = await r.json().catch(() => ({})); return sayHere(`Shown in ${a.how || 'the file manager'}: ${a.where || path}`); }
  try { why = (await r.json()).error || ''; } catch { /* no reason given */ }
  sayHere(`“${givenName(path)}” was not shown: ${why || 'the server said ' + r.status}.`);
}
// The copy kept on this device, as a file to hand to the share sheet or save. Read from this browser's storage only.
async function keptFile(path) {
  let rec;
  try { rec = await idb.get('docs', keyOf(path)); } catch (e) { copyUnread(path, e); return null; }
  if (!rec) return null;
  const type = rec.blob?.type || (/\.html?$/i.test(path) ? 'text/html' : /\.md$/i.test(path) ? 'text/markdown' : 'text/plain');
  const blob = rec.blob ? await keptBlob(path) : typeof rec.text === 'string' ? new Blob([rec.text], { type }) : null;
  return blob && new File([blob], givenName(path), { type });
}
async function handOver(path) {
  const file = await keptFile(path);
  if (!file) return sayHere(`“${givenName(path)}” is not in this device’s storage any more: keep it again with the server in reach.`);
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return; }
    catch (e) {
      if (e?.name === 'AbortError') return;   // the sheet closed: nothing to say
      // Reading the copy took the press's moment away (a large file): a press of its own starts the sheet.
      if (e?.name === 'NotAllowedError') return showGate(givenName(path), (card) => {
        const go = el('button', 'main', 'Share or save…');
        go.onclick = async () => { closeGate(); try { await navigator.share({ files: [file] }); } catch (e2) { if (e2?.name !== 'AbortError') sayHere(`The share sheet could not be opened (${e2?.name || 'Error'}: ${e2?.message || e2}).`); } };
        card.append(el('p', 'sub', 'The copy on this device is ready. Choose “Save to Files” to put it in the Files app, or an app to open it in.'), go);
      }, true);
      return sayHere(`The share sheet could not be opened (${e?.name || 'Error'}: ${e?.message || e}).`);
    }
  }
  // No share sheet for files here (most computers' browsers): saved as a download, from the copy on this device.
  const a = el('a'), url = URL.createObjectURL(file);
  a.href = url;
  a.download = file.name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  sayHere(`“${file.name}” was handed to the browser to save, where it keeps downloads.`);
}
// A line on the status box over the file list, for a while; on a phone, where that box is in a drawer out of sight, a
// card over the page.
function sayHere(text) {
  if (phone.matches) return showGate('Show on this device', (card) => card.append(el('p', 'say', text)), true);
  net.said = text;
  renderNet();
  setTimeout(() => { if (net.said === text) { net.said = ''; renderNet(); } }, 10000);
}
// Show the menu for an item, at a point on the screen (kept inside the window). A line under a tag has, last, the way
// out from under it.
function showItemMenu(it, x, y) {
  const acts = itemActions(it), tag = it.el?.dataset.tag, target = it.el?.dataset.target;
  const tabPane = it.el?.matches('.tab[title]') ? views.findIndex((v) => v.tabsEl.contains(it.el)) : -1;
  if (tabPane >= 0) acts.unshift(['Close this tab', () => closeTab(tabPane, it.el.title)]);   // a tab's own ×, which the ⋯ covered
  if (tag && target) acts.push([`Take out of #${tag}`, () => { untag(tag, target); renderTree(); if (seekOn() && !seekEl.hidden) drawNow(); }, true]);
  showMenu(acts, x, y);
}
// The menu itself, for any list of [label, what it does, (asks again first)].
function showMenu(acts, x, y) {
  if (!acts.length) return;
  menuAt = { x, y };
  itemMenu.replaceChildren(...acts.map(([label, go, ask, why]) => {
    const b = el('button', '', label);
    b.type = 'button';
    b.setAttribute('role', 'menuitem');
    // A line that cannot be done here is greyed out with its reason under it, rather than left out or failing silently.
    if (!go) { b.disabled = true; b.setAttribute('aria-disabled', 'true'); b.classList.add('off'); if (why) b.append(el('span', 'why', why)); return b; }
    b.onclick = () => { if (ask && b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = label + ' — sure?'; return; } closeItemMenu(); go(); };
    return b;
  }));
  itemMenu.hidden = false;
  const w = itemMenu.offsetWidth, h = itemMenu.offsetHeight;
  itemMenu.style.left = Math.max(8, Math.min(x, innerWidth - w - 8)) + 'px';
  itemMenu.style.top = Math.max(8, Math.min(y, innerHeight - h - 8)) + 'px';
  itemMenu.querySelector('button:not(:disabled)')?.focus();
}
// The context menu on a computer; the ⋯ that follows the pointer; a long press on a touch screen.
document.addEventListener('contextmenu', (e) => {
  if (e.target.closest('input, textarea, [contenteditable]')) return;   // a box of text has the browser's own menu
  const it = itemOf(e.target);   // a document's text is no item, and keeps the browser's menu too
  if (!it) return;
  e.preventDefault();
  showItemMenu(it, e.clientX, e.clientY);
});
// On a line of a list or a tab the ⋯ takes a place of its own at the line's end, after its keep mark, arrow and the
// rest (1 November 2026: lying over the line's end, it covered them): the line keeps that room empty until it is
// pointed at (a spacer, DOT_ROWS below), so nothing moves when it comes. Over a card, a table's row or a note it
// still comes over the corner, where they have nothing to press.
const DOT_ROWS = '.tab[title], #tree .file[data-path], .sect.group .file[data-target], .accList .accFile[data-path], .accList details.acc > summary[data-folder], .accList details.acc > summary[data-coll]';
document.head.append(el('style', '', `@media (pointer: fine) { :is(${DOT_ROWS})::after { content: ''; flex: none; width: 24px; height: 1px; } :is(${DOT_ROWS}):has(> #itemDots:not([hidden]))::after { display: none; } }`));
function hideDots() { dotsFor = null; itemDots.hidden = true; if (itemDots.parentNode !== document.body) document.body.append(itemDots); }
document.addEventListener('pointerover', (e) => {
  if (e.pointerType !== 'mouse') return;
  // Over one of the item's own buttons or links (keep, download, +): where the ⋯ has its own place on the line it stays
  // beside them; where it would lie over them, it steps aside so that the press reaches them.
  if (e.target !== itemDots && e.target.closest('button, a, select, input')) { if (dotsFor && !itemDots.contains(e.target) && !(itemDots.parentNode === dotsFor && dotsFor.contains(e.target))) hideDots(); return; }
  const it = itemOf(e.target);
  // Off every item (or the item redrawn away), the ⋯ goes: left where it was, it would lie over whatever is there now.
  if (!it || it.kind === 'collections') { if (e.target !== itemDots && dotsFor) hideDots(); return; }   // (the "Collections" line has its + there, and its menu on a right click)
  if (it.el === dotsFor) return;
  dotsFor = it.el;
  itemDots.hidden = false;
  if (it.el.matches(DOT_ROWS)) {
    itemDots.classList.add('inRow');
    it.el.append(itemDots);
    return;
  }
  itemDots.classList.remove('inRow');
  if (itemDots.parentNode !== document.body) document.body.append(itemDots);
  const r = it.el.getBoundingClientRect();
  itemDots.style.left = Math.max(0, r.right - 26) + 'px';
  itemDots.style.top = (r.top + Math.min(r.height, 28) / 2 - 11) + 'px';
});
document.addEventListener('pointerout', (e) => {
  if (!dotsFor || e.relatedTarget === itemDots || dotsFor.contains(e.relatedTarget) || (e.relatedTarget && itemDots.contains(e.relatedTarget))) return;
  if (e.target === dotsFor || dotsFor.contains(e.target)) hideDots();
});
itemDots.onclick = (e) => { e.stopPropagation(); const it = dotsFor && itemOf(dotsFor); if (it) { const r = itemDots.getBoundingClientRect(); showItemMenu(it, r.left, r.bottom + 4); } };
// On a touch screen the long press is the menu's, not the browser's: the items of the lists (not a note, whose text is
// there to be copied) are not selected by it, and iOS shows no callout over them (a link's preview, "Copy", "Look up").
const NO_SELECT = [...ITEM_TARGETS.split(', ').filter((s) => !s.startsWith('#notes')), '#side', '.tag'].join(', ');   // all of the nav, and a tag's chip wherever it is
document.head.append(el('style', '', `@media (pointer: coarse) { :is(${NO_SELECT}), :is(${NO_SELECT}) * { -webkit-user-select: none; user-select: none; -webkit-touch-callout: none; } :is(${NO_SELECT}) :is(input, textarea, [contenteditable]) { -webkit-user-select: text; user-select: text; } }`));   // a box of text in one still takes typing
let pressTimer = 0, pressAt = null, pressed = null;
document.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'mouse') return;
  const it = itemOf(e.target);
  clearTimeout(pressTimer);
  pressed = null;
  if (!it) return;
  pressAt = { x: e.clientX, y: e.clientY };
  pressTimer = setTimeout(() => { pressTimer = 0; const sel = getSelection(); if (sel.anchorNode && it.el.contains(sel.anchorNode)) sel.removeAllRanges(); pressed = it.el; if (!pressSelects(it.el)) showItemMenu(it, e.clientX, e.clientY); }, 500);   // a selection the browser made anyway goes
}, { passive: true });
document.addEventListener('pointermove', (e) => { if (pressTimer && pressAt && Math.hypot(e.clientX - pressAt.x, e.clientY - pressAt.y) > 8) { clearTimeout(pressTimer); pressTimer = 0; } }, { passive: true });
for (const ev of ['pointerup', 'pointercancel']) document.addEventListener(ev, () => { clearTimeout(pressTimer); pressTimer = 0; }, { passive: true });
// The finger lifted after a long press is not also a press on the item (a tag's chip would open or close its list).
// The list may be drawn again while the finger is down (a list arriving, a copy kept): the item lifted from is then a new
// element standing for the same thing, and its click is caught too.
const sameItem = (a, b) => !!a && !!b && !a.isConnected && a.tagName === b.tagName && a.className === b.className && JSON.stringify({ ...a.dataset }) === JSON.stringify({ ...b.dataset });
document.addEventListener('click', (e) => {
  const lifted = pressed && (pressed.contains(e.target) || sameItem(pressed, e.target.closest?.(ITEM_TARGETS)));
  pressed = null;
  if (lifted) { e.preventDefault(); e.stopPropagation(); return; }
  // Selecting (a phone): a tap on a line selects it, or lets it go. A folder's line still opens and closes on a tap (a
  // long press selects it), and a button on a line (its keep mark) still does what it does.
  if (!pick.on || !pick.sel || e.target.closest?.('#pickBar, #itemMenu, #tagAsk, #gate')) return;
  const node = e.target.closest?.(REF_TARGETS), inner = e.target.closest?.('button, a, input');
  if (!node || node.tagName === 'SUMMARY' || (inner && inner !== node && node.contains(inner) && !inner.classList.contains('pickBtn'))) return;
  const item = refParts(node);
  if (!item) return;
  e.preventDefault();
  e.stopPropagation();
  togglePick(item);
}, { capture: true });
// A long press on a line that can be selected (a file, a book, a folder, a collection, a line under a tag, a card)
// selects it and begins selecting, where it used to open the line's menu: that menu is "More" on the bar now, while one
// thing is selected. While selecting, a long press selects one more, a folder too. Anything else (a tab, a tag's mark, a
// note) keeps its menu. False when the line is not one of those.
function pressSelects(node) {
  // (The list may have been drawn again while the finger was down: the line pressed is then out of the page, and the
  // one that stands for the same thing is looked for.)
  const line = node.isConnected ? node.closest?.(REF_TARGETS) : [...document.querySelectorAll(REF_TARGETS)].find((x) => sameItem(node, x));
  if (!line || line.matches(REF_NOTE_TARGETS) || line.matches('#toc a')) return false;
  const item = refParts(line);
  if (!item) return false;
  if (pick.on) togglePick(item); else startPick([item], null, null, true);
  return true;
}
document.addEventListener('pointerdown', (e) => { if (!itemMenu.hidden && !itemMenu.contains(e.target)) closeItemMenu(); }, { capture: true });
window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !itemMenu.hidden) { closeItemMenu(); e.stopPropagation(); } }, { capture: true });   // before the reader's own Escape, which may stop there
for (const ev of ['wheel', 'touchmove']) addEventListener(ev, closeItemMenu, { capture: true, passive: true });   // the user scrolling, not a page drawn again and scrolled back to where it was
// Keeping on this device, or removing from it, everything that is picked (files and folders; the rest is left as it is).
async function keepPicked(on) {
  for (const it of pick.items) {
    const kind = targetKind(it.target), path = targetPath(it.target);
    if (kind === 'folder') { if (on) await keepFolder(path); else await dropFolder(path); }
    else if (kind === 'file' && docOf(path) && canKeep(path) && !gateOf(path)) { if (on) { if (!kept.has(path)) await keepCopy(path, true); } else if (kept.has(path)) await dropCopy(path); }
  }
  renderTree(); renderNet(); paintFolderKeeps(); paintKeepBtns();
}

// ---- alike documents: versions and copies of one document, across the uploads ---------------------------------
// (js/alike.js finds the sets from names and titles; what the user said, hub.json's "alike", overrides it.) In a list,
// a set's members are one line with "n versions"; pressed, the strip under it lists every version with its upload,
// kind, size, when it changed, its notes and whether it is here: open, beside (the two panes), keep this one (the
// others put away on this device), not the same (taken out of the set, for every device). Sizes come from /api/files
// and, for same-size pairs, the server's SHA-256 says which are the same bytes: such a copy may be removed from the
// hub (DELETE /api/file, kept aside seven days). "Same and alike" on the front page lists every set.
let alikeIdx = null;   // { sets, of: Map path -> set }; forgotten when the list of documents, or what was said, changes
function alikeIndex() {
  if (alikeIdx) return alikeIdx;
  const items = asItems(docs.filter((d) => !d.front && !d.gallery && !isFront(d.path) && !isMedia(d.path) && !d.links && !gateOf(d.path))).map((d) => {
    const path = d.book || d.path, name = givenName(path), title = d.book ? d.title : d.title && d.title !== d.path.split('/').pop() ? d.title : '';
    return { path, name, title, doc: d };
  });
  const sets = alikeSets(items, config.alike || {}), of = new Map();
  for (const s of sets) for (const it of s.items) of.set(it.path, s);
  return (alikeIdx = { sets, of });
}
const alikeOf = (d) => alikeIndex().of.get(d.book || d.path) || null;
const noteCountOf = (d) => (d.book ? notes.filter((n) => inBook(d.book, n.doc)).length : notes.filter((n) => n.doc === d.path).length);
// Of a set's members, the one that stands for it: the most notes, else the newest.
const alikeLead = (members) => [...members].sort((a, b) => noteCountOf(b) - noteCountOf(a) || sortChanged(b) - sortChanged(a))[0];
// What the user said of a set, kept on the hub with the settings.
async function saveAlike(next) {
  try { config = ours(await api('/api/config', 'PUT', { alike: next })); store.set(configSlot(), config); } catch { config.alike = next; }
  alikeIdx = null;
  for (let i = 0; i < views.length; i++) { const p = state.panes[i]?.active; if (isFront(p || '') || docOf(p)?.gallery) showDoc(i, null, true); }
}
function versionsBadge(set, host, pane) {
  const b = el('button', 'versions', `${set.items.length} versions`);
  b.type = 'button';
  b.title = 'Versions and copies of this document across the uploads: compare, keep one, remove an exact copy';
  b.setAttribute('aria-expanded', 'false');
  b.onclick = (e) => { e.stopPropagation(); const had = host.nextElementSibling?.classList.contains('versionsStrip') ? host.nextElementSibling : null; if (had) { had.remove(); b.setAttribute('aria-expanded', 'false'); } else { host.after(versionsStrip(set, pane)); b.setAttribute('aria-expanded', 'true'); } };
  return b;
}
function versionsStrip(set, pane) {
  const box = el('div', 'versionsStrip'), members = set.items.map((it) => it.doc), lead = alikeLead(members), rowsEl = new Map();
  for (const d of members) {
    const path = d.book || d.path, row = el('div', 'version'), to = d.book ? bookTarget(d) : d.path, n = noteCountOf(d), t = sortChanged(d);
    row.dataset.path = path;
    if (d === lead) row.classList.add('lead');
    const size = el('small', 'size', '');
    const open = el('button', 'qlink', 'open'), beside = el('button', 'qlink', 'beside'), keep = el('button', 'qlink', 'keep this one'), apart = el('button', 'qlink', 'not the same');
    open.onclick = () => openDoc(to, { pane });
    beside.onclick = () => openDoc(to, { side: true });
    beside.hidden = phone.matches;   // a phone shows one pane
    keep.title = 'Put the other versions away on this device; they stay on the hub, and “put away…” in the settings brings them back';
    keep.onclick = () => putAside(members.filter((x) => x !== d).map((x) => x.book || x.path));
    apart.title = 'Not a version of the others: taken out of this set, for every device';
    apart.onclick = () => saveAlike({ same: config.alike?.same || [], apart: [...(config.alike?.apart || []), ...members.filter((x) => x !== d).map((x) => [x.book || x.path, path])] });
    row.append(el('b', '', d.book ? d.title : isBinary(d.path) ? showName(d.path) : titleOf(d)),
      el('small', '', [d.book ? 'EPUB' : sortKind(d), folderOf(path) || 'at the top', t ? new Date(t * 1000).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '', n ? `${n} note${n === 1 ? '' : 's'}` : ''].filter(Boolean).join(' · ')),
      size, open, beside, keep, apart);
    if (!d.book && kept.has(path)) row.append(el('small', '', 'on this device'));
    box.append(row);
    rowsEl.set(path, { row, d, size });
  }
  // Sizes, then for the same-size pairs the hashes: the same bytes are said so, and such a copy may be removed from the hub.
  (async () => {
    const tops = [...new Set(members.map((d) => (d.book || d.path).split('/')[0]).filter((x) => x && tally.has(x)))].slice(0, 8), all = new Map();
    for (const m of await Promise.all(tops.map(sizesIn))) for (const [k, v] of m) all.set(k, v);
    const sized = members.map((d) => ({ path: d.book || d.path, size: all.get(d.book || d.path)?.size }));
    for (const { path, size } of sized) { const r = rowsEl.get(path); if (r && size != null) r.size.textContent = fileSize(size); }
    const pairs = [];
    for (let i = 0; i < sized.length; i++) for (let j = i + 1; j < sized.length; j++) if (sized[i].size != null && sized[i].size > 0 && sized[i].size === sized[j].size) pairs.push([sized[i].path, sized[j].path]);
    if (!pairs.length || !net.online || hub.url) return;
    const prints = new Map();
    for (const p of new Set(pairs.flat())) prints.set(p, await serverPrint(p));
    for (const [a, b] of pairs) {
      if (!prints.get(a) || prints.get(a) !== prints.get(b)) continue;
      for (const [mine, other] of [[a, b], [b, a]]) {
        const r = rowsEl.get(mine);
        if (!r || !box.isConnected || r.row.querySelector('.exact')) continue;
        const o = rowsEl.get(other).d, rm = el('button', 'qlink', 'remove this copy from the hub…');
        rm.title = 'Taken off the hub for every device, kept aside seven days (“removed folders…” in the settings puts it back)';
        rm.onclick = async () => {
          if (rm.textContent === 'remove this copy from the hub…') { rm.textContent = 'remove it from the hub for every device?'; return; }
          try { const done = await api('/api/file?path=' + encodeURIComponent(mine), 'DELETE'); r.row.replaceChildren(el('b', '', givenName(mine)), el('small', '', 'removed from the hub' + (done.undo ? '; “removed folders…” in the settings puts it back' : ''))); }
          catch (e) { rm.textContent = e.message; }
        };
        r.row.append(el('small', 'exact', `the same bytes as ${o.book ? o.title : givenName(other)}`), rm);
      }
    }
  })();
  return box;
}
// "Same and alike" on the main front page: every set, the one that stands for it with the badge.
function appendAlike(article, pane) {
  const sets = alikeIndex().sets;
  if (!sets.length) return;
  const box = el('details', 'alike searches'), sum = el('summary', '', 'Same and alike'), list = el('div', 'listing');
  sum.append(el('small', '', ` · ${sets.length} set${sets.length === 1 ? '' : 's'}`));
  box.append(sum, el('p', 'sub', 'Documents that look like versions or copies of one another, by name and title, across the uploads: open one, compare two beside each other, keep one and put the others away, or remove an exact copy from the hub.'), list);
  for (const set of sets) {
    const members = set.items.map((it) => it.doc), lead = alikeLead(members), row = el('div', 'item');
    row.dataset.path = lead.book || lead.path;
    row.append(el('span', '', lead.book ? lead.title : titleOf(lead)), el('small', '', folderOf(lead.book || lead.path) || 'at the top'), versionsBadge(set, row, pane));
    row.onclick = (e) => { if (e.target.closest('button')) return; openDoc(lead.book ? bookTarget(lead) : lead.path, { pane }); };
    list.append(row);
  }
  article.append(box);
}

// ---- notes carried between versions of a document -------------------------------------------------------------
// (js/carry.js says where a note goes in another version; POST /api/notes/carry makes the copies, each with every
// field of its original, `from`, `placed` and, where the words differed, `quoteFrom`.) The notes panel of a document
// that has versions (an alike set) offers, for each other version with notes not carried here yet: "show them here"
// (read-only, each with where it would go) and "carry them here". The originals are never changed; "delete the
// originals" is offered after, asked twice. Notes on a PDF's page, a book's page or a moment of a recording are not
// carried: they wait for the engine's re-anchoring on another copy.
const carryState = { open: '', plans: null, report: new Map() };   // which version's notes are shown; the last report per document
// Notes of `from` that may be carried to `to`, those already carried there left out; the note before its replies.
function carryable(from, to) {
  const done = new Set(notes.filter((n) => n.doc === to && n.from).map((n) => n.from.id));
  const list = notes.filter((n) => n.doc === from && !done.has(n.id) && !n.mg && !timed(n));
  const out = [], put = new Set();
  for (let left = list, guard = 0; left.length && guard < 60; guard++) {
    const next = left.filter((n) => !n.replyTo || put.has(n.replyTo) || !list.some((x) => x.id === n.replyTo));
    for (const n of next.sort((a, b) => (a.ts < b.ts ? -1 : 1))) { out.push(n); put.add(n.id); }
    left = left.filter((n) => !put.has(n.id));
  }
  return out;
}
// The other versions of the open document with notes to carry: [{ path, name, notes }].
function carryOffers(doc) {
  const d = docOf(doc);
  if (!d || d.gallery || d.front || isBookPage(doc) || isPdf(doc) || isMedia(doc)) return [];
  const set = alikeOf(d);
  if (!set) return [];
  return set.items.map((it) => it.doc).filter((o) => !o.book && o.path !== doc && !isPdf(o.path))
    .map((o) => ({ path: o.path, name: givenName(o.path), notes: carryable(o.path, doc) })).filter((o) => o.notes.length);
}
// Where each note would go in `to` (the plans, in the notes' order).
async function planCarries(list, to) {
  const r = await call('/api/doc?path=' + encodeURIComponent(to), { quiet: true });
  if (!r.ok) throw new Error('the document could not be read');
  const src = await r.text(), texts = /\.md$/i.test(to) ? markdownBlocks(withoutFront(src)) : isHtml(to) ? htmlBlocks(src) : textBlocks(src);   // the blocks drawn: front matter is not
  const v = views.find((x, i) => state.panes[i]?.active === to);
  const heads = (v?.heads || []).map((h) => ({ slug: h.dataset.slug, text: h.textContent.trim() }));
  const mod = { mapOf, blocksOf, place, anchorAt, squeeze };
  // A reply with no words of its own goes with the note it answers (the server points it at that note's copy).
  return list.map((n) => ({ note: n, plan: n.replyTo && !n.quote ? { placed: 'exact', quote: '', heading: n.heading || '', headingText: n.headingText || '', reply: true } : planCarry(n, texts, mod, heads) }));
}
const PLACED_SAYS = { exact: 'at the same words', nearby: 'by nearby words, a little changed', fuzzy: 'where the words come closest', heading: 'on its heading (its words are not here)', lost: 'not found in this version' };
async function carryHere(from, to, line) {
  line.replaceChildren(el('span', 'sub', 'Carrying…'));
  try {
    const plans = await planCarries(carryable(from, to), to);
    const body = { to, notes: plans.map(({ note, plan }) => ({ id: note.id, quote: plan.quote, anchor: plan.anchor, heading: plan.heading, headingText: plan.headingText, placed: plan.placed, quoteFrom: plan.quoteFrom })) };
    const made = await api('/api/notes/carry', 'POST', body);
    const count = {};
    for (const n of made) count[n.placed] = (count[n.placed] || 0) + 1;
    carryState.report.set(to, { from, made: made.map((n) => n.id), originals: plans.map((p) => p.note.id), says: Object.entries(count).map(([k, n]) => `${n} ${k === 'exact' ? 'at the same words' : k === 'nearby' ? 'by nearby words' : k === 'fuzzy' ? 'where the words came closest' : k === 'heading' ? 'on their heading' : 'not found'}`).join(', ') });
    carryState.open = '';
    await loadNotes();
  } catch (e) { line.replaceChildren(el('span', 'say', e.offline ? 'Notes can be carried only while the hub is in reach.' : e.message)); }
}
// The line at the top of the notes panel: the offers, and the last carry's report with "delete the originals".
function carryLines(doc) {
  const box = el('div', 'carryBox'), rep = carryState.report.get(doc);
  if (rep) {
    const line = el('div', 'sub'), del = el('button', 'qlink', 'delete the originals…'), ok = el('button', 'qlink', 'OK');
    line.append(`Carried from ${givenName(rep.from)}: ${rep.says}. The originals are as they were. `, ok, ' ', del);
    ok.onclick = () => { carryState.report.delete(doc); renderNotes(false); };
    del.title = `Delete the notes carried from ${givenName(rep.from)} there (not here)`;
    del.onclick = async () => {
      if (del.textContent === 'delete the originals…') { del.textContent = `delete ${rep.originals.length} on ${givenName(rep.from)}?`; return; }
      for (const id of rep.originals) await noteOp({ kind: 'del', id });
      carryState.report.delete(doc);
      loadNotes();
    };
    box.append(line);
  }
  for (const o of carryOffers(doc)) {
    const line = el('div', 'sub carryOffer'), show = el('button', 'qlink', carryState.open === o.path ? 'hide them' : 'show them here'), go = el('button', 'qlink', 'carry them here');
    line.append(`${o.notes.length} ${o.notes.length === 1 ? 'note' : 'notes'} on another version (${o.name}) · `, show, ' · ', go);
    show.onclick = () => { carryState.open = carryState.open === o.path ? '' : o.path; renderNotes(false); };
    go.title = 'Copy them onto this version, with their times, types, replies and answers; the originals are left as they are';
    go.onclick = () => carryHere(o.path, doc, line);
    box.append(line);
    if (carryState.open === o.path) {
      const list = el('div', 'carryPreview');
      list.append(el('span', 'sub', 'Working out where each would go…'));
      planCarries(o.notes, doc).then((plans) => {
        list.replaceChildren(...plans.map(({ note, plan }) => {
          const row = el('div', 'note carried preview');
          if (note.quote) row.append(el('div', 'quote', note.quote.length > 160 ? note.quote.slice(0, 160) + '…' : note.quote));
          if (note.text) row.append(noteText(note.text));
          row.append(el('div', 'meta', `${new Date(note.ts).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })} · would go ${plan.reply ? 'with the note it answers' : PLACED_SAYS[plan.placed]}${plan.quoteFrom && plan.quote ? `: “${plan.quote}”` : ''}`));
          return row;
        }));
      }).catch((e) => list.replaceChildren(el('span', 'say', e.message)));
      box.append(list);
    }
  }
  return box.children.length ? box : null;
}
// On a copy: where it came from, and, until pressed once, how it was placed when that was not at the same words.
const carrySeen = () => new Set(store.get('carrySeen:' + config.root) || []);
function carriedMark(n) {
  if (!n.from) return null;
  const seen = carrySeen(), line = el('div', 'carriedFrom');
  line.append(`carried from ${givenName(n.from.doc)}`);
  if (n.placed && n.placed !== 'exact' && !seen.has(n.id)) {
    line.classList.add('fresh');
    line.append(` · ${PLACED_SAYS[n.placed] || n.placed}`);
    if (n.quoteFrom && n.quoteFrom !== n.quote) line.append(el('span', 'was', ` · the words were “${n.quoteFrom.length > 120 ? n.quoteFrom.slice(0, 120) + '…' : n.quoteFrom}”`));
    line.title = 'Press to say it has been seen';
    line.onclick = () => { store.set('carrySeen:' + config.root, [...seen, n.id].slice(-2000)); line.classList.remove('fresh'); line.replaceChildren(`carried from ${givenName(n.from.doc)}`); };
  }
  return line;
}

// ---- the phone's one bar ----------------------------------------------------------------------------------------
// On a phone the tab bar is not shown (index.html): the top bar has back, files, the title (pressed: the contents; a
// PDF's page under it, pressed: go to a page), find, notes, and ⋯ (pageMenu): the tabs, up, the latest opened, a PDF's
// controls, and what the item menu offers for the document open. (REVIEW.md 64; TODO.md, the phone fixes, a.)
function paintPhoneBar() {
  const pane = state.active, b = $('mBack'), to = backTo(pane);
  b.disabled = !to;
  b.title = to ? `Back to ${docOf(to.path)?.title || to.path} (hold for the latest opened)` : 'Back';
  const v = views[pane], path = state.panes[pane]?.active, w = $('mWhere');
  w.hidden = !(isPdf(path || '') && v?.where?.path === path);
  if (!w.hidden) w.textContent = v.where.text;
}
{
  const b = $('mBack');
  let held = 0, listed = false;
  b.onpointerdown = () => { listed = false; held = setTimeout(() => { listed = true; showRecent(state.active, b); }, 500); };
  b.onpointerup = b.onpointerleave = b.onpointercancel = () => clearTimeout(held);
  b.oncontextmenu = (e) => { e.preventDefault(); clearTimeout(held); listed = true; showRecent(state.active, b); };
  b.onclick = () => { if (listed) listed = false; else goBack(state.active); };
  $('mFind').innerHTML = SEEK_ICON;   // a magnifier: the title needs the room
  $('mHead').onclick = (e) => {
    if (e.target.id === 'mWhere') return void pageBox($('mWhere'), state.active);   // a PDF's page: go to another
    if (!$('tocBtn').hidden && getComputedStyle($('tocBtn')).display !== 'none') $('tocBtn').click();
  };
  $('mMore').onclick = () => { const r = $('mMore').getBoundingClientRect(); showMenu(pageMenu(), r.right - 240, r.bottom + 4); };
}
// What ⋯ offers for the page open in the active pane.
document.body.classList.toggle('phoneCards', !!view.phoneCards);
function pageMenu() {
  const pane = state.active, p = state.panes[pane], path = p?.active, out = [], put = (label, go, ask = false) => out.push([label, go, ask]);
  if (path && findable(path)) put('Find in this page', () => openFind());
  if (path && isPdf(path)) {
    put(state.pdfTools ? 'Put this PDF’s controls away' : 'This PDF’s controls (size, theme, keep)', () => $('mTools').click());
    if (views[pane]?.pdfNav) put('Go to a page…', () => { const w = $('mWhere'); w.hidden = false; pageBox(w, pane); });
  }
  const up = path ? upButton(pane, path, '') : null;
  if (up && !up.disabled) put(up.title, () => up.click());
  put('The latest opened…', () => showRecent(pane, $('mMore')));
  for (const t of (p?.tabs || []).filter((x) => x !== path)) put('Tab: ' + tabName(t), () => { remember(pane); leave(pane); p.active = t; renderTabs(pane); showDoc(pane).then(chrome); });
  if (path) put('Close this tab', () => closeTab(pane, path));
  put('Open another page in a new tab', () => addTab());
  const it = path ? itemFromPath(path) : null;
  if (it) for (const a of itemActions(it).filter(([label]) => label !== 'Open beside' && label !== 'Open' && label !== 'Open its page')) out.push(a);
  // What is done to a folder or a collection, from the foot of its page (describe, update, lock, remove; rename, move…),
  // and the folders on it as cards or as a list.
  const article = views[pane]?.scroller;
  for (const b of article?.querySelectorAll('.editFront > button') || []) if (!b.disabled && !out.some(([l]) => l.toLowerCase() === b.textContent.trim().toLowerCase())) put(b.textContent.trim().replace(/^./, (c) => c.toUpperCase()), () => b.click());
  if (article?.querySelector('.thumbs.sets')) put(view.phoneCards ? 'Show the folders as a list' : 'Show the folders as cards', () => { view.phoneCards = !view.phoneCards; store.set('view', view); document.body.classList.toggle('phoneCards', view.phoneCards); });
  return out;
}
// ---- one sort rule over every list -----------------------------------------------------------------------------
// Each place a list is drawn (a folder's page, a collection's, a kind's: appendBrowse's `key`) keeps its own rule on this
// device (`state.sort[key]`), and the table's headings set the same rule, so the two never disagree. Within the sections
// a list already has (Pictures and video, Music, Books, Documents; or by folder), the items go by the rule.
const SORTS = [
  ['name', false, 'Name, A to Z'], ['name', true, 'Name, Z to A'], ['added', true, 'Newest first'], ['added', false, 'Oldest first'],
  ['opened', false, 'Last opened first'], ['opened', true, 'Opened longest ago first'], ['size', true, 'Largest first'], ['size', false, 'Smallest first'],
  ['notes', true, 'Most notes first'], ['notes', false, 'Fewest notes first'], ['kind', false, 'By kind of file'], ['kind', true, 'By kind of file, reversed'],
];
// A tag's page and the inbox are by when each was put there, latest first, until another rule is chosen.
const defaultSort = (key) => (key.startsWith('browse:collection:') || key.startsWith('tag:') || key === 'inbox' ? { by: 'added', desc: true } : { by: 'name', desc: false });
const sortFor = (key) => state.sort?.[key] || defaultSort(key);
function setSort(key, by, desc) { state.sort = { ...(state.sort || {}), [key]: { by, desc } }; save(); }
const sortName = (d) => (d.book ? d.title : isBinary(d.path) ? showName(d.path) : titleOf(d));
const sortChanged = (d) => (d.book ? Math.max(0, ...d.pages.map((p) => p.changed || 0)) : d.changed || 0);
const sortKind = (d) => (d.book ? 'EPUB' : (/\.([a-z0-9]{1,6})$/i.exec(d.path)?.[1] || '').toUpperCase());
// `sizes`: what /api/files gave for the folders concerned (sizesIn), for "largest first"; without it sizes are unknown and alike.
function sortItems(items, { by, desc }, sizes = new Map()) {
  const recent = new Map((state.recent || []).map((p, i) => [p, i]));
  const counts = new Map();
  if (by === 'notes') for (const n of notes) { counts.set(n.doc, (counts.get(n.doc) || 0) + 1); const at = n.doc?.search(/\.epub\//i); if (at >= 0) { const b = n.doc.slice(0, at + 5); counts.set(b, (counts.get(b) || 0) + 1); } }
  const fileOf = (d) => d.book || d.path;
  const value = {
    name: sortName, kind: sortKind, added: sortChanged,
    opened: (d) => (d.book ? Math.min(...d.pages.map((p) => recent.get(p.path) ?? Infinity)) : recent.get(d.path) ?? Infinity),
    size: (d) => sizes.get(fileOf(d))?.size ?? -1,
    notes: (d) => counts.get(fileOf(d)) || 0,
  }[by] || sortName;
  return [...items].sort((a, b) => {
    const x = value(a), y = value(b);
    const c = typeof x === 'string' ? x.localeCompare(y, undefined, { numeric: true, sensitivity: 'base' }) : (x === y ? 0 : x < y ? -1 : 1);
    return (desc ? -c : c) || sortName(a).localeCompare(sortName(b), undefined, { numeric: true, sensitivity: 'base' });
  });
}
// The up/down button: the same rule the other way round (A to Z becomes Z to A, newest first oldest first), whatever it sorts by.
function sortToggle(key, redraw) {
  const { by, desc } = sortFor(key), now = SORTS.find(([b, d]) => b === by && d === desc)?.[2] || (desc ? 'descending' : 'ascending');
  const b = el('button', 'sortDir', desc ? '↓' : '↑');
  b.type = 'button';
  b.title = `Order: ${now}. Press for the opposite order.`;
  b.setAttribute('aria-label', b.title);
  b.onclick = () => { setSort(key, by, !desc); redraw(); };
  return b;
}
// The chooser, for a list's bar, with the up/down button beside it. `only`: the kinds of rule (SORTS' first words) this list has.
function sortSelect(key, redraw, only = null) {
  const box = el('span', 'sortBox'), sel = el('select', 'sortSel'), { by, desc } = sortFor(key);
  sel.title = 'The order of this list, kept for this place on this device';
  sel.setAttribute('aria-label', sel.title);
  for (const [b, d, label] of SORTS) { if (only && !only.includes(b)) continue; const o = new Option(label, b + (d ? ':desc' : '')); o.selected = b === by && d === desc; sel.append(o); }
  sel.onchange = () => { const [b, d] = sel.value.split(':'); setSort(key, b, d === 'desc'); redraw(); };
  box.append(sel, sortToggle(key, redraw));
  return box;
}
// What a tag's lines are ordered by: when each was put under it, its name, its kind, or when it was last opened.
// (`added`: the order they were put there in, whatever times they carry.)
function sortTagItems(items, { by, desc }, all) {
  const at = new Map(all.map((x, i) => [x, i])), recent = new Map((state.recent || []).map((p, i) => [p, i]));
  const kindOf = (it) => { const k = targetKind(it.target), p = targetPath(it.target); return k + ':' + (/\.([a-z0-9]{1,6})$/i.exec(p)?.[1] || '').toLowerCase(); };
  const value = { added: (it) => at.get(it), name: (it) => shownLabel(it) || '', kind: kindOf, opened: (it) => recent.get(targetPath(it.target)) ?? Infinity }[by] || ((it) => at.get(it));
  return [...items].sort((a, b) => {
    const x = value(a), y = value(b);
    const c = typeof x === 'string' ? x.localeCompare(y, undefined, { numeric: true, sensitivity: 'base' }) : (x === y ? 0 : x < y ? -1 : 1);
    return (desc ? -c : c) || (at.get(b) - at.get(a));   // alike: the one put later first
  });
}
// Sizes for "largest first": the folder's own, or, for a collection (no one folder), those of the top folders of what
// is listed, a few at most (the last eight folders asked about are kept: sizesIn).
const sizesForSort = new Map();   // key -> Map of sizes, once fetched
async function fetchSizesFor(key, folder, items) {
  const tops = folder ? [folder] : [...new Set(items.map((d) => (d.book || d.path).split('/')[0]).filter((t) => t && tally.has(t)))].slice(0, 8);
  const all = new Map();
  for (const m of await Promise.all(tops.map(sizesIn))) for (const [k, v] of m) all.set(k, v);
  sizesForSort.set(key, all);
  return all;
}
// `first`: the tile that is pressed until one has been chosen for this folder.
// `only`: a test that narrows what is counted and listed (a set's page lists its own files, not those of the folders in it).
function appendBrowse(article, pane, folder, first = null, key = 'browse:' + folder, only = null) {
  const inside = asItems(docs.filter((d) => !isFront(d.path) && inView(d) && (!folder || d.path.startsWith(folder + '/')))).filter((d) => !only || only(d));   // a book is one of them
  const box = el('div', 'browse'), tiles = el('div', 'tiles'), listing = el('div', 'listing');
  // Only the kinds that are here are offered; with one kind alone, that one and no "Everything", which would be the same.
  const has = KINDS.filter(([id, , test]) => id !== 'all' && inside.some((d) => test(d.path))).map(([id]) => id);
  const offered = (id) => (id === 'all' ? has.length > 1 : has.includes(id));
  // A folder with one kind of thing in it lists that, with no tile to press for it. One with several opens on what
  // it was left on, else on `first`, else (unless it is large) on everything: what is in a folder is seen on arriving.
  const lone = (!!folder || key.startsWith('browse:collection:')) && has.length === 1;   // a collection's page too
  const chosen = () => {
    if (lone) return has[0];
    const c = state.browse && key in state.browse ? state.browse[key] : first ?? (folder && inside.length <= 400 ? 'all' : null);
    return c && !offered(c) ? (has.length === 1 ? has[0] : null) : c;
  };
  const draw = () => {
    const open = chosen();
    for (const t of tiles.children) t.setAttribute('aria-pressed', t.dataset.kind === open);
    listing.replaceChildren();
    const kind = KINDS.find((k) => k[0] === open);
    if (!kind) return;
    const sort = sortFor(key), sizes = sizesForSort.get(key);
    if (sort.by === 'size' && !sizes) fetchSizesFor(key, folder, inside).then(() => { if (listing.isConnected) draw(); });   // drawn again once the sizes are known
    const files = sortItems(inside.filter((d) => kind[2](d.path)), sort, sizes);
    // What sets how the list is shown (gallery or table, the size of the cards, grouped or not) is a bar that stays at
    // the top of the pane as the list scrolls under it; a table's headings stay just under it (--barH).
    const bar = el('div', 'listBar');
    listing.append(bar);
    new ResizeObserver(() => listing.style.setProperty('--barH', bar.offsetHeight + 'px')).observe(bar);
    const whereOf = (d) => (folderOf(d.path).slice(folder ? folder.length + 1 : 0) || 'here').replace(/\//g, ' / ');
    // A folder's page can list what is shown here as a table instead (fileTable): remembered for each folder.
    if ((folder || key.startsWith('browse:collection:')) && files.length) {   // a folder's page, or a collection's
      const tabled = !!state.tables?.[key], viewAs = el('div', 'viewAs'), cards = files.some((d) => isImage(d.path) || isVideo(d.path) || d.book || isPdf(d.path));
      viewAs.setAttribute('role', 'group');
      viewAs.setAttribute('aria-label', 'Show as');
      for (const [on, label] of [[false, cards ? 'gallery' : 'list'], [true, 'table']]) {
        const b = el('button', '', label);
        b.type = 'button';
        b.setAttribute('aria-pressed', String(tabled === on));
        b.onclick = () => { const t = { ...(state.tables || {}) }; if (on) t[key] = true; else delete t[key]; state.tables = t; save(); draw(); };
        viewAs.append(b);
      }
      bar.append(viewAs);
      if (tabled) { fileTable(listing, files, folder, pane, whereOf, key); const art = listing.closest('article'); if (art) ensureSlider(art); return; }
    }
    if (files.length > 1) bar.append(sortSelect(key, draw));
    // Everything is listed together unless "group by folder" is chosen: offered only where what is listed is in more folders than one.
    const spread = new Set(files.map((d) => folderOf(d.path))).size > 1, grouped = spread && !!state.grouped;
    if (spread) {
      // Music is listed by folder unless the flat list is chosen; the rest by the older switch (everything together by default).
      const music = open === 'music', flat = music ? !!state.musicFlat : grouped;
      const mode = el('button', '', music ? (flat ? 'group by folder' : 'show as a flat list') : grouped ? 'show all together' : 'group by folder');
      mode.style.cssText = 'border: 0; padding: 0; color: var(--accent); text-decoration: underline;';
      mode.onclick = () => { if (music) state.musicFlat = !flat; else state.grouped = !grouped; save(); draw(); renderPlayers(); };
      bar.append(mode);
    }
    if (open === 'all' || open === 'media') bar.prepend(...bar.querySelectorAll('.viewAs'), sizeSlider());
    else { const art = listing.closest('article'); if (art?.querySelector('.thumbs')) barSlider(bar); }   // cards elsewhere on the page: the bar has the slider too
    if (!bar.children.length) bar.remove();
    const section = (title, items, build) => { if (items.length) { if (title) listing.append(el('h5', '', title)); build(items); } };
    const itemRow = (d, where) => {
      const row = el('div', 'item');
      row.dataset.path = d.path;
      row.tabIndex = 0;
      row.setAttribute('role', 'button');
      row.append(el('span', '', isBinary(d.path) ? showName(d.path) : titleOf(d)));
      if (where && where !== 'here') row.append(pathLabel(where));
      if (kept.has(d.path)) row.append(el('small', '', 'on this device'));
      if (isAudio(d.path) || isVideo(d.path)) row.append(keepBtn(d.path), queueBtn(d.path));   // keep a copy on this device; line it up
      row.onclick = (e) => (isAudio(d.path) && playable(d.path) && !(e.metaKey || e.ctrlKey || e.altKey) ? askPlay(d.path) : openDoc(d.path, { pane, side: e.metaKey || e.ctrlKey || e.altKey }));
      return row;
    };
    // A set of alike documents (versions, copies) is one line among what is listed, with the badge that opens its strip.
    const seenSets = new Set();
    const rows = (items) => {
      let group = null;
      for (const d of items) {
        const set = asideShown.on ? null : alikeOf(d);
        if (set) { if (seenSets.has(set)) continue; seenSets.add(set); }
        const where = whereOf(d);
        if (grouped && where !== group) { group = where; listing.append(el('h5', '', where)); }
        const row = itemRow(d, !grouped && where);
        if (set) row.append(versionsBadge(set, row, pane));
        listing.append(row);
      }
    };
    // Sound files by folder, each folder a line that opens out (see musicTree); one list only when asked for.
    const songs = (items) => {
      if (state.musicFlat) { for (const d of items) listing.append(itemRow(d, whereOf(d))); return; }
      musicTree(listing, items, folder, (d) => itemRow(d, ''));
    };
    // A file of saved links is one card. Pointing at it lists the addresses;
    // pressing it opens the card out into the media itself, scrolling inside the card.
    const linkCards = (items) => {
      for (const d of items) {
        const card = el('div', 'linkcard'), head = el('div', 'head'), fly = el('div', 'fly'), count = el('small', '', 'saved links');
        card.dataset.path = d.path;
        head.tabIndex = 0;
        head.setAttribute('role', 'button');
        head.title = 'Show the media in this file';
        head.append(el('b', '', d.title), count);
        fly.hidden = true;
        let asked = false;   // the addresses are fetched the first time they are wanted
        const load = async () => {
          if (asked) return;
          asked = true;
          try {
            const r = await api('/api/links?path=' + encodeURIComponent(d.path));
            count.textContent = r.items.length + (r.more ? '+' : '') + ' saved';
            fly.replaceChildren(...r.items.map((it) => {
              const row = el('div', '', it.title || (it.page || it.media[0]?.url || it.thumb).replace(/^https:\/\//, ''));
              row.prepend(el('small', '', it.media[0]?.kind || (it.thumb ? 'image' : 'page')));
              return row;
            }));
          } catch { asked = false; }
        };
        card.onmouseenter = () => { if (card.classList.contains('super')) return; load(); fly.hidden = false; };
        card.onmouseleave = () => { fly.hidden = true; };
        head.onclick = () => {
          const on = card.classList.toggle('super');
          fly.hidden = true;
          card.querySelector('iframe')?.remove();
          if (on) { load(); card.append(cardsFrame(d.path, card)); }
        };
        card.append(head, fly);
        listing.append(card);
      }
    };
    const thumbs = (items) => {
      if (grouped) {
        const by = new Map();
        for (const d of items) by.set(whereOf(d), [...(by.get(whereOf(d)) || []), d]);
        for (const [where, group] of by) { listing.append(el('h5', '', where)); thumbGrid(group, true); }
      } else thumbGrid(items);
    };
    // `inner`: a run of cards under its folder's heading (grouped by folder), smaller than the page's own (.thumbs.inner).
    const thumbGrid = (items, inner = false) => {
      const grid = inner ? innerGrid() : el('div', 'thumbs');
      grid.style.setProperty('--card', cardSize() + 'px');
      for (const d of items) {
        const t = el('div', 'thumb');
        t.dataset.path = d.path;
        t.tabIndex = 0;
        t.setAttribute('role', 'button');
        t.title = d.path;
        if (isImage(d.path)) { const img = el('img'); img.loading = 'lazy'; img.alt = ''; img.onload = () => shapeCard(img); mediaSrc(d.path).then((src) => { img.src = src; }); t.append(img); }
        else { const still = videoThumb(d.path); still.addEventListener('loadedmetadata', () => shapeCard(still)); t.append(still); }
        t.append(el('b', '', showName(d.path)), keepBtn(d.path));
        t.onclick = (e) => openDoc(d.path, { pane, side: e.metaKey || e.ctrlKey || e.altKey });
        grid.append(t);
      }
      listing.append(grid);
    };
    // Books (and PDFs, which are books too) are shown as a shelf: each a card with its cover, pressed to open it.
    const isBook = (d) => !!d.book || isPdf(d.path);
    const shelf = (items) => {
      const grid = el('div', 'thumbs');
      grid.style.setProperty('--card', cardSize() + 'px');
      for (const d of items) {
        const set = asideShown.on ? null : alikeOf(d);
        if (set) { if (seenSets.has(set)) continue; seenSets.add(set); }
        const t = el('div', 'thumb book'), to = d.book ? bookTarget(d) : d.path, sign = el('i');
        t.dataset.path = to;
        t.tabIndex = 0;
        t.setAttribute('role', 'button');
        t.title = d.book ? d.title : d.path;
        sign.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" aria-hidden="true">${KIND_ICONS.docs}</svg>`;
        t.append(sign, el('b', '', d.book ? d.title : d.path.split('/').pop().replace(/\.pdf$/i, '')), el('em', '', d.book ? 'EPUB' : 'PDF'));   // which form of the book: it may be here as both
        if (!d.book) t.append(keepBtn(d.path));
        if (set) t.append(versionsBadge(set, t, pane));
        // Its cover: fetched and drawn when the card comes into sight, one card at a time.
        t.fill = async () => {
          let pic = null;
          if (d.book) {
            const p = await bookCover(d.book), u = !p ? '' : net.online ? await mediaSrc(p) : await keptUrl(p);
            if (u) { pic = el('img'); pic.alt = ''; pic.onerror = () => pic.remove(); pic.src = u; }
          } else pic = await pdfThumb(d.path);
          if (pic && t.isConnected) sign.replaceWith(pic);
        };
        coverSeen.observe(t);
        t.onclick = (e) => openDoc(to, { pane, side: e.metaKey || e.ctrlKey || e.altKey });
        grid.append(t);
      }
      listing.append(grid);
    };
    const papers = (d) => !isMedia(d.path) && !d.links && !isBook(d);
    if (open === 'all') {
      section('Pictures and video', files.filter((d) => isImage(d.path) || isVideo(d.path)), thumbs);
      section('Music', files.filter((d) => isAudio(d.path)), songs);
      section('Saved links', files.filter((d) => d.links), linkCards);
      section('Books', files.filter(isBook), shelf);
      section('Documents', files.filter(papers), rows);
    } else if (open === 'media') thumbs(files);
    else if (open === 'docs' && files.some(isBook)) {
      const rest = files.filter((d) => !isBook(d));
      section(rest.length ? 'Books' : '', files.filter(isBook), shelf);
      section('Documents', rest, rows);
    } else if (open === 'music') songs(files);
    else rows(files);
    if (!files.length) listing.append(el('p', 'empty', 'Nothing of this kind here yet.'));
  };
  for (const [id, label, test] of KINDS) {
    if (!offered(id) || lone) continue;
    const n = inside.filter((d) => test(d.path)).length;
    const t = el('button', 'tile');
    t.dataset.kind = id;
    t.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" aria-hidden="true">${ICONS[id]}</svg>`;
    t.append(el('span', '', label), el('small', '', String(n)));
    t.onclick = () => { state.browse = { ...(state.browse || {}), [key]: chosen() === id ? null : id }; save(); draw(); };
    tiles.append(t);
  }
  // The main front page has the tiles large, across the page. A folder's page has them small, at the right beside
  // its description, so what is in the folder comes sooner.
  if (folder && article.querySelector('h1')) { tiles.classList.add('small'); if (tiles.children.length) article.querySelector('h1').after(tiles); box.append(listing); }
  else box.append(tiles, listing);
  article.append(box);
  draw();
}

// The front page can be edited in place; it is saved back to FRONTPAGE.md.
function editFront(pane, md, folder = '', after = null) {
  editing = true;
  const box = el('div', 'frontEditor'), ta = el('textarea');
  ta.value = md;
  const done = async () => { editing = false; await showDoc(pane); chrome(); };
  const saveBtn = el('button', '', 'Save');
  saveBtn.onclick = async () => { await api('/api/front', 'PUT', { markdown: ta.value, folder }); await loadConfig(); await loadDocs(); if (after) { editing = false; after(); } else done(); };
  const cancel = el('button', '', 'Cancel');
  cancel.onclick = done;
  box.append(el('p', '', 'Markdown. The first "# Heading" is the title; everything after it is the description.'), ta, saveBtn, cancel);
  const scroller = el('div', 'scroller');
  scroller.append(box);
  views[pane].body.replaceChildren(scroller);
  ta.focus();
}

function goTo(pane, slug) {
  const h = views[pane].heads.find((x) => x.dataset?.slug === slug);
  if (h) h.scrollIntoView();
}

// Links between files stay in the hub. Documents listed under "side" in
// hub.json, and modifier-clicks, open in the other pane.
function onDocClick(e, pane) {
  const mark = e.target.closest('mark');
  if (mark) return selectHighlight(mark.dataset.note, mark.getBoundingClientRect());
  // A picture in a document opens in the viewer, where it can be seen full size.
  const pic = e.target.closest('img[data-path]');
  if (pic && !e.target.closest('a') && docOf(pic.dataset.path)) return openDoc(pic.dataset.path, { pane, side: e.metaKey || e.ctrlKey || e.altKey });
  const a = e.target.closest('a');
  if (!a) return;
  const href = a.getAttribute('href') || '';
  if (href.startsWith('#')) { e.preventDefault(); return jumpTo(pane, decodeURIComponent(href.slice(1))); }
  if (/^[a-z]+:/i.test(href)) { a.target = '_blank'; a.rel = 'noopener'; return; }
  const [file, hash] = href.split('#');
  if (!file) return;
  const resolved = resolve(state.panes[pane].active, file);
  const target = docOf(resolved);
  e.preventDefault();
  if (!target) { if (!hub.url) openOut(rawUrl(resolved), resolved.split('/').pop()); return; }
  openDoc(resolved, { pane, hash, side: target.side || e.metaKey || e.ctrlKey || e.altKey });
}

// ---- outline, and which heading the reader is under ---------------------------
function track(pane) {
  const v = views[pane];
  let top, scrolled, room;
  if (v.scroller) {
    const box = v.scroller.getBoundingClientRect();
    top = box.top;
    scrolled = v.scroller.scrollTop;
    room = v.scroller.scrollHeight - v.scroller.clientHeight;
    if (view.focus && v.article) setHere(pane, document.elementFromPoint(box.left + box.width / 2, top + box.height * 0.35));
  } else if (v.frame && v.surface) {
    // A framed page: positions are measured inside the frame's own window.
    const w = v.frame.contentWindow;
    if (view.focus && v.dress && !v.dress.dataset.page) frameHere(v, v.surface.ownerDocument.elementFromPoint(w.innerWidth / 2, w.innerHeight * 0.35));   // a book's page: the block at the reading line
    top = 0;
    scrolled = w.scrollY;
    room = v.surface.ownerDocument.documentElement.scrollHeight - w.innerHeight;
  } else return;
  v.bar.style.width = (room > 0 ? Math.round((scrolled / room) * 100) : 100) + '%';
  let cur = v.heads[0] || null;
  for (const h of v.heads) { if (h.getBoundingClientRect().top - top < 48) cur = h; else break; }
  if (cur === v.cur) return;
  v.cur = cur;
  if (pane === state.active) { markOutline(); renderContext(); noteWhere(); }
}

// ---- where was I ---------------------------------------------------------------------
// Where the reader was (the document and the section being read) and the last note made, said on the main front page
// and, on coming back after a while (the reader opened again, or brought to the front after two hours or more), in a
// small card over the page that closes by itself. What is in a locked folder is not named.
function noteWhere() {
  const path = activeDoc(), d = docOf(path);
  if (!d || d.front || gateOf(path)) return;
  const cur = views[state.active]?.cur;
  store.set('where:' + config.root, { path, slug: cur?.dataset?.slug || '', text: (cur?.textContent || '').trim().slice(0, 120), ts: Date.now() });
}
function ago(ms) {
  const s = (Date.now() - ms) / 1000, h = Math.round(s / 3600), d = Math.round(s / 86400);
  return s < 90 ? 'just now' : s < 3600 ? Math.round(s / 60) + ' minutes ago' : s < 86400 ? (h === 1 ? 'an hour ago' : h + ' hours ago') : d === 1 ? 'yesterday' : d < 14 ? d + ' days ago' : new Date(ms).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}
function whereParts(at = store.get('where:' + config.root)) {
  const parts = [], d = at && docOf(at.path);
  if (d && !d.front && !gateOf(at.path)) {
    const where = titleOf(d) + (at.text && at.text !== d.title ? ' › ' + at.text : '');
    parts.push({ label: 'You were reading', what: where, when: at.ts, button: 'Go there', go: () => openDoc(at.path, { hash: at.slug || undefined }) });
  }
  const last = notes.filter((n) => docOf(n.doc) && !gateOf(n.doc) && (n.text || n.quote)).reduce((a, n) => (!a || n.ts > a.ts ? n : a), null);
  if (last) parts.push({ label: last.text ? 'Your last note' : 'Your last highlight', what: '“' + clip(last.text || last.quote, 110) + '” · ' + titleOf(docOf(last.doc)), when: Date.parse(last.ts), button: 'Show it', go: async () => { await openDoc(last.doc); showNote(last.id); } });
  return parts;
}
function whereRow(part, close) {
  const row = el('div', 'whereRow'), go = el('button', '', part.button);
  go.type = 'button';
  go.onclick = () => { close?.(); part.go(); };
  const words = el('div', 'words');
  words.append(el('small', '', part.label + (part.when ? ' · ' + ago(part.when) : '')), el('div', 'what', part.what));
  row.append(words, go);
  return row;
}
let whereCard = null;
function showWhereWas(at) {
  const parts = whereParts(at);
  if (!parts.length || docOf(activeDoc())?.front) return;   // the main front page says it already
  whereCard?.remove();
  const card = el('div', 'whereCard'), x = el('button', 'x', '×'), close = () => { card.remove(); if (whereCard === card) whereCard = null; };
  card.setAttribute('role', 'status');
  x.type = 'button';
  x.title = 'Close';
  x.setAttribute('aria-label', 'Close');
  x.onclick = close;
  card.append(el('h5', '', 'Where was I'), x, ...parts.map((p) => whereRow(p, close)));
  $('work').append(card);
  whereCard = card;
  let timer = setTimeout(close, 30000);
  card.addEventListener('pointerenter', () => clearTimeout(timer));
  card.addEventListener('pointerleave', () => { clearTimeout(timer); timer = setTimeout(close, 10000); });
}
// When the reader was last in front of someone: kept, so coming back after a while can be told from a reload.
const AWAY = 2 * 3600e3;
let awaySince = 0;
const markSeen = () => store.set('seenAt:' + (config.root || ''), Date.now());
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { awaySince = Date.now(); markSeen(); return; }
  if (awaySince && Date.now() - awaySince > AWAY && config.root) showWhereWas();
  awaySince = 0;
});
addEventListener('pagehide', markSeen);
setInterval(() => { if (!document.hidden && config.root) markSeen(); }, 60000);

// A box to key a page of a PDF into, `now` in it: Enter (or leaving it changed) goes there.
function pageInput(nav, now) {
  const box = el('input', 'pageBox');
  Object.assign(box, { type: 'number', min: 1, max: nav.pages, value: now, inputMode: 'numeric', enterKeyHint: 'go' });
  box.setAttribute('aria-label', `Go to page (1 to ${nav.pages})`);
  box.title = 'Key in a page and press Enter';
  const go = () => { const n = Math.round(Number(box.value)); if (n >= 1 && n <= nav.pages && n !== nav.current()) nav.go(n); };
  box.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); go(); box.blur(); } });
  box.addEventListener('change', go);
  box.addEventListener('focus', () => box.select());
  return box;
}
// "page 12 of 300", pressed (the PDF's bar, its tab on a phone, the corner while the bars are away): it becomes a box to
// key another page into; Enter goes there, Escape or leaving it puts the words back.
function pageBox(label, pane) {
  const nav = views[pane]?.pdfNav;
  if (!nav || nav.path !== state.panes[pane]?.active || label.hidden) return;
  const box = pageInput(nav, nav.current()), wrap = el('span', 'pageAsk');
  wrap.append('page ', box, ` of ${nav.pages}`);
  for (const t of ['click', 'pointerdown']) wrap.addEventListener(t, (e) => e.stopPropagation());   // not a press on the tab around it
  const done = () => { if (!wrap.isConnected) return; wrap.remove(); label.hidden = false; };
  box.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); done(); } });
  box.addEventListener('blur', done);   // at once: Enter (which leaves it) or a press elsewhere puts the words back
  label.hidden = true;
  label.after(wrap);
  box.focus();
}
function renderOutline() {
  const v = views[state.active];
  tocEl.innerHTML = '';
  // With two panes the label says which document the outline is of, cut short with … when it does not fit. With one,
  // the tab and the page's own title are already saying it.
  const of = docOf(activeDoc()), name = of ? (of.front ? config.title : of.title) : '';
  $('tocLabel').textContent = 'Outline' + (name && state.panes.length > 1 ? ' · ' + name : '');
  $('tocLabel').title = name;
  if (!v) return;
  // A PDF: its contents (its bookmarks, or what the engine found), and every page, with a box to key one in.
  const nav = v.pdfNav;
  if (of && isPdf(of.path) && nav?.path === of.path) {
    const now = nav.current(), row = el('div', 'tocPage');
    const box = pageInput(nav, now);
    row.append('Page ', box, ` of ${nav.pages}`);
    box.addEventListener('change', () => away());
    tocEl.append(row);
    const go = (a, n) => { a.href = '#'; a.onclick = (e) => { e.preventDefault(); nav.go(n); away(); }; };
    if (nav.sections.length) {
      tocEl.append(el('div', 'tocSub', 'Contents'));
      for (const x of nav.sections) { const a = el('a', 'l' + Math.min(3, x.level)); a.append(x.title, el('small', 'tocPg', String(x.page))); go(a, x.page); tocEl.append(a); }
    }
    tocEl.append(el('div', 'tocSub', 'Pages'));
    const starts = new Map();
    for (const x of nav.sections) if (!starts.has(x.page)) starts.set(x.page, x.title);
    for (let n = 1; n <= nav.pages; n++) {
      const a = el('a', 'pg' + (n === now ? ' here' : ''), 'Page ' + n + (starts.has(n) ? ' · ' + starts.get(n) : ''));
      a.dataset.page = n;
      go(a, n);
      tocEl.append(a);
    }
    tocEl.querySelector('a.pg.here')?.scrollIntoView({ block: 'nearest' });
    return;
  }
  const heading = (h, cls) => {
    const a = el('a', cls, h.textContent);
    a.head = h;
    a.href = '#' + (h.dataset?.slug || '');
    a.onclick = (e) => {
      e.preventDefault();
      leave(state.active);
      h.scrollIntoView();
      renderTabs(state.active);
      away();
      if (h.dataset?.slug) history.replaceState(null, '', '?doc=' + encodeURIComponent(activeDoc()) + '#' + h.dataset.slug);
    };
    tocEl.append(a);
  };
  // A page of a book: the outline is the book's, every chapter by name, with
  // this page's own headings under its chapter (one step in; a heading that
  // only repeats the chapter's name is left out).
  if (of && isBookPage(of.path)) {
    const book = of.path.slice(0, of.path.search(/\.epub\//i) + 5);
    $('tocLabel').textContent = 'Outline · ' + givenName(book).replace(/\.epub$/i, '');
    for (const d of docs) {
      if (!inBook(book, d.path) || !inView(d)) continue;
      const a = el('a', 'l1' + (d === of ? ' here' : ''), pageTitle(d));
      a.href = '?doc=' + encodeURIComponent(d.path);
      a.onclick = (e) => { e.preventDefault(); away(); openDoc(d.path); };
      tocEl.append(a);
      if (d === of) for (const h of v.heads) if (h.textContent.trim() !== d.title.trim()) heading(h, 'l' + Math.min(3, Number(h.tagName[1]) + 1));
    }
    markOutline();
    if (!tocEl.querySelector('.active')) tocEl.querySelector('.here')?.scrollIntoView({ block: 'nearest' });
    return;
  }
  for (const h of v.heads) heading(h, 'l' + h.tagName[1]);
  markOutline();
}
function markOutline() {
  const v = views[state.active];
  for (const a of tocEl.children) a.classList.toggle('active', !!a.head && a.head === v.cur);
  tocEl.querySelector('.active')?.scrollIntoView({ block: 'nearest' });
}

// ---- contents dial ----------------------------------------------------------------
// Scroll the list: the heading nearest its centre is selected (and drawn big).
// Tap the selected heading to go there; tap another to bring it to the centre.
const dial = $('dial'), tocBtn = $('tocBtn');
function closeDial() { dial.hidden = true; tocBtn.setAttribute('aria-expanded', 'false'); }
function markDial() {
  const box = dial.getBoundingClientRect(), mid = box.top + box.height / 2;
  let best = null, gap = Infinity;
  for (const d of dial.querySelectorAll('.d')) {
    const r = d.getBoundingClientRect(), g = Math.abs(r.top + r.height / 2 - mid);
    if (g < gap) { gap = g; best = d; }
  }
  for (const d of dial.querySelectorAll('.d')) d.classList.toggle('sel', d === best);
}
function openDial() {
  const v = views[state.active], of = docOf(activeDoc());
  dial.innerHTML = '';
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  // A line of the dial: pressed while it is the one selected, it goes there; otherwise it comes to the centre.
  const line = (cls, text, go) => {
    const d = el('div', 'd ' + cls, text);
    d.tabIndex = 0;
    d.setAttribute('role', 'button');
    d.onclick = () => {
      if (d.classList.contains('sel')) { go(); closeDial(); }
      else d.scrollIntoView({ block: 'center', behavior: calm ? 'auto' : 'smooth' });
    };
    dial.append(d);
    return d;
  };
  let at = null;
  // A page of a book: as in the outline, the dial is the book's, every page by name, with this page's own headings
  // under it (one step in; a heading that only repeats the page's name is left out).
  if (v && of && isBookPage(of.path)) {
    const book = of.path.slice(0, of.path.search(/\.epub\//i) + 5);
    for (const d of docs) {
      if (!inBook(book, d.path) || !inView(d)) continue;
      const page = line('l1', pageTitle(d), () => { if (d !== of) openDoc(d.path); else (v.article || v.surface)?.scrollIntoView(); });   // the page being read: back to its top
      if (d !== of) continue;
      at = page;
      for (const h of v.heads) {
        if (h.textContent.trim() === d.title.trim()) continue;
        const mine = line('l' + Math.min(3, Number(h.tagName[1]) + 1), h.textContent, () => h.scrollIntoView());
        if (h === v.cur) at = mine;
      }
    }
  } else if (v?.pdfNav && of && v.pdfNav.path === of.path) {
    // A PDF: every page, named by the section that starts on it, at the page being read.
    const nav = v.pdfNav, now = nav.current(), starts = new Map();
    for (const x of nav.sections) if (!starts.has(x.page)) starts.set(x.page, x.title);
    for (let n = 1; n <= nav.pages; n++) {
      const mine = line(starts.has(n) ? 'l1' : 'l2', 'Page ' + n + (starts.has(n) ? ' · ' + starts.get(n) : ''), () => nav.go(n));
      if (n === now) at = mine;
    }
  } else if (v) for (const h of v.heads) { const mine = line('l' + h.tagName[1], h.textContent, () => h.scrollIntoView()); if (h === v.cur) at = mine; }
  if (!dial.children.length) dial.append(el('div', 'none', 'No headings in this document.'));
  dial.hidden = false;
  tocBtn.setAttribute('aria-expanded', 'true');
  at?.scrollIntoView({ block: 'center', behavior: 'auto' });
  markDial();
}
tocBtn.onclick = () => (dial.hidden ? openDial() : closeDial());
dial.addEventListener('scroll', markDial, { passive: true });
document.addEventListener('pointerdown', (e) => { if (!dial.hidden && !e.target.closest('#dial, #tocBtn')) closeDial(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !dial.hidden) { closeDial(); tocBtn.focus(); } });

// Everything outside the panes that depends on which document has focus.
let focused = null;   // the pane and document chrome() last drew for
// `notes: false`: what changed is not the notes' (the books' starts learned after the start): the notes panel is left as
// it is unless the document in focus is another.
function chrome({ notes: withNotes = true } = {}) {
  views.forEach((v, i) => v.root.classList.toggle('active', i === state.active));
  lightboxSync();
  paintCoverBtn();
  for (const sum of treeEl.querySelectorAll('summary[data-folder]')) paintQuick(sum);
  for (const row of treeEl.querySelectorAll('.file')) {
    const book = row.dataset.book;   // a book's line stands for every page in it
    row.classList.toggle('active', book ? inBook(book, activeDoc()) : row.dataset.path === activeDoc());
    row.classList.toggle('open', state.panes.some((p) => (book ? p.tabs.some((t) => inBook(book, t)) : p.tabs.includes(row.dataset.path))));
  }
  for (const sum of treeEl.querySelectorAll('.leaf > summary')) {
    sum.classList.toggle('active', inLine(sum, activeDoc()));
    sum.classList.toggle('open', state.panes.some((p) => p.tabs.some((t) => inLine(sum, t))));
  }
  treeEl.querySelector('.file.active, summary.active')?.scrollIntoView({ block: 'nearest' });
  // What the note box is on (words selected, a highlight, a moment, the note answered) and the flyout over it are let
  // go when the reader moves to another document or pane, not when this is only drawn again: the books looked
  // through quietly after the start (learnBookFronts), a lock changed elsewhere, a tab of the other pane closed.
  const now = state.active + '\n' + activeDoc(), moved = now !== focused;
  if (moved) {
    focused = now;
    if (pageFind && (pageFind.pane !== state.active || pageFind.key !== findKeyOf(activeDoc()))) endFind();   // the find bar is the page's, or the book's
    pendingQuote = '';
    pendingTime = null;
    activeHl = null;
    replyTo = null;
    hideFlyout();
    closeDial();
  }
  renderOutline();
  renderContext();
  if (withNotes || moved) renderNotes(false);
  paintWay();   // the way back along links followed, over the page now in front
  setTabTitle();
  const here = docOf(activeDoc());
  $('mTitle').textContent = here ? (here.front ? config.title : here.title) : config.title;
  paintPhoneBar();
  $('mTools').hidden = !isPdf(activeDoc());
  $('mFind').hidden = !findable(activeDoc());
  $('mTools').setAttribute('aria-pressed', !!state.pdfTools);
  if (activeDoc()) history.replaceState(null, '', '?doc=' + encodeURIComponent(activeDoc()));
  noteWhere();
  save();
}

// ---- selection → what the note is about ---------------------------------------
function takeSelection(raw, pane, node, offset = 0) {
  const text = raw.replace(/\s+/g, ' ').trim();
  if (text.length < 3) return;
  if (pane !== state.active) { state.active = pane; chrome(); }
  // The notes are drawn again only when what they show changes: their "attach selection" buttons come with the first
  // words selected, and a highlight that was on is let go. Not at every step of a drag, where selectionchange comes
  // again and again (it was the whole panel, notes' markdown and all, 30 times over one paragraph).
  const notesChange = !pendingQuote || !!activeHl;
  pendingQuote = text;
  pendingAt = node && views[pane].surface ? { article: views[pane].surface, node, offset } : null;
  activeHl = null;
  // The heading the selection sits under (not merely the one scrolled to).
  pendingHead = node ? views[pane].heads.filter((h) => h.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING).pop() || null : null;
  renderContext();
  if (notesChange) renderNotes(false);
}
document.addEventListener('selectionchange', () => {
  const sel = window.getSelection();
  if (sel.isCollapsed || !sel.rangeCount) return;
  const node = sel.getRangeAt(0).commonAncestorContainer;
  const pane = views.findIndex((v) => v.article?.contains(node));
  if (pane < 0) return;
  takeSelection(sel.toString(), pane, sel.getRangeAt(0).startContainer, sel.getRangeAt(0).startOffset);
  if (!touch.matches) return;
  clearTimeout(touchTimer);
  touchTimer = setTimeout(() => {
    const s = window.getSelection();
    if (s.isCollapsed || !s.rangeCount || !pendingQuote) return;
    activeHl = null;
    showFlyout(selRect(s.getRangeAt(0)), true);
  }, 400);
});

function renderContext() {
  paintNotePics();   // the box's text may have been set (a note being edited, or saved and emptied)
  const c = $('context'), d = docOf(notesDoc());
  queueMicrotask(paintIdle);   // once what the box is about has been settled below
  paintRails();   // the moment the note box is on, if it is on one
  paintFav();
  paintBareWhere();
  c.textContent = '';
  if (discardAsk) {   // see confirmDiscard
    const yes = el('button', 'discard', 'discard'), no = el('button', '', 'keep writing');
    yes.type = no.type = 'button';
    yes.onclick = discardNow;
    no.onclick = keepWriting;
    return c.append(el('b', '', 'Discard what you wrote? '), yes, ' ', no, el('small', '', ' · Esc again to discard'));
  }
  if (!d) return c.append('Open a document to take notes on it.');
  const to = replyTo && notes.find((n) => n.id === replyTo);
  if (replyTo && !to) replyTo = null;
  const hl = hlNote(), mine = editingNote && notes.find((n) => n.id === editingNote);
  if (editingNote && !mine) editingNote = null;
  if (mine) {
    const x = el('button', '', '×');
    x.type = 'button';
    x.title = 'Stop editing';
    x.onclick = () => confirmDiscard(() => { editingNote = null; input.value = ''; renderContext(); renderNotes(false); });
    const said = (mine.quote || mine.text || '').replace(/\s+/g, ' ').trim();
    c.append('Editing ', x, el('b', '', '“' + (said.length > 80 ? said.slice(0, 80) + '…' : said) + '”'));
  } else if (to) {
    const x = el('button', '', '×');
    x.type = 'button';
    x.title = 'Stop replying';
    x.onclick = () => { replyTo = null; renderContext(); };
    const said = (to.text || to.quote || '').replace(/\s+/g, ' ').trim();
    c.append('Replying to ', x, el('b', '', '“' + (said.length > 80 ? said.slice(0, 80) + '…' : said) + '”'));
  } else if (hl) {
    const x = el('button', '', '×');
    x.type = 'button';
    x.title = 'Stop annotating this highlight';
    x.onclick = () => { activeHl = null; renderContext(); markActive(); };
    const sw = el('span', 'sw');
    sw.style.background = typeOf(hl.type).color;
    c.append('Annotating ', sw, ' ', x, el('b', '', hl.quote ? '“' + hl.quote + '”' : timed(hl) ? atLabel(hl.media) : ''));
  } else if (pendingTime) {
    const at = pendingTime, x = el('button', '', '×');
    x.type = 'button';
    x.title = 'Not on this moment';
    x.onclick = () => { pendingTime = null; hideFlyout(); renderContext(); };
    c.append('At ', x, el('b', '', atLabel(at)), ' in ' + showName(at.path));
  } else if (pendingQuote) {
    const x = el('button', '', '×');
    x.type = 'button';
    x.title = 'Drop the quote';
    x.onclick = () => { pendingQuote = ''; dropPendingMg(); renderContext(); renderNotes(false); };
    c.append('On: ', x, el('b', '', '“' + pendingQuote + '”'));
  } else {
    const cur = views[state.active].cur;
    if (askWords && input.value.trim()) return c.append(el('b', '', mediaFor(d.path) ? 'Mark a moment first' : 'Select the words first'), mediaFor(d.path) ? ': a note goes on a moment (M, or “mark”). It is kept here meanwhile.' : ': a note goes on a highlight. It is kept here meanwhile.');
    c.append('In: ', el('b', '', (d.front ? 'Front page' : titleOf(d)) + (cur && cur.textContent !== d.title ? ' › ' + cur.textContent : '')), mediaFor(d.path) ? (touch.matches ? '  · “mark” pins the note to where it is playing' : '  · M, or “mark”, pins the note to where it is playing') : '  · select words to write a note on them');
  }
  if (hl || pendingQuote || pendingTime || mine || to) askWords = false;
}
// While nothing is being written, the note box is one line: the button that puts the bars away, the box itself, and #fav.
// What it is about, the help and "Save note" come when the box is pressed into, or while it holds something (text, a
// quote, a highlight, a reply, an edit, a pick). It goes back to one line a moment after it is left, and never during a
// press: a button in it must not move from under the finger or the pointer.
const composerEl = $('composer'), HELP = input.placeholder;
let pressingComposer = false, idleTimer = 0;
function paintIdle() {
  clearTimeout(idleTimer);
  const busy = !!input.value.trim() || !!replyTo || !!editingNote || !!hlNote() || !!pendingQuote || pick.on || !!linkAsk || document.activeElement === input;
  if (!busy && pressingComposer) return;   // tried again when the press is over
  composerEl.classList.toggle('idle', !busy);
  input.placeholder = !busy ? 'Write a note…' : touch.matches ? (pendingQuote || hlNote() ? 'Write a note on these words…' : 'Write a note…') : HELP;   // a touch screen has no keys to name (REVIEW.md 66)
}
const idleSoon = () => { clearTimeout(idleTimer); idleTimer = setTimeout(paintIdle, 250); };
input.addEventListener('focus', paintIdle);
// While a note is written on words (a selection, or a highlight), the words stay in sight just above the note box: on a
// phone the box opens taller, and the keyboard comes up under it (REVIEW.md 67). Scrolled only if they are under it.
function passageInSight() {
  if (document.activeElement !== input) return;
  const v = views[state.active], sc = v?.scroller;
  if (!sc) return;
  let r = null;
  // The words selected: the page's selection is the note box's once it has the focus, so where they are is taken from
  // what the reader kept of it (pendingAt: the text node they begin in), the first lines of their block.
  // (or, where the page was drawn again since, the first block of it that has the words).
  const at = pendingQuote && pendingAt?.node?.isConnected && pendingAt.node.ownerDocument === document ? pendingAt.node : null;
  const flat = (x) => x.replace(/\s+/g, ' ').trim(), want = flat(pendingQuote || '').slice(0, 80);
  const block = at ? (at.nodeType === 3 ? at.parentElement : at)
    : want && v.surface?.ownerDocument === document ? [...v.surface.querySelectorAll('p, li, td, th, pre, blockquote, h1, h2, h3, h4, h5, h6, dd, dt')].find((e) => flat(e.textContent).includes(want)) : null;
  if (block) { const b = block.getBoundingClientRect(); r = { top: b.top, bottom: Math.min(b.bottom, b.top + 56) }; }
  if (!r) { const n = hlNote(), m = n && v.surface?.querySelector(`mark[data-note="${CSS.escape(n.id)}"]`); if (m) r = m.getBoundingClientRect(); }
  if (!r) return;
  const top = $('composer').getBoundingClientRect().top, head = sc.getBoundingClientRect().top;
  if (r.bottom > top - 12) sc.scrollTop += r.bottom - top + 24;
  else if (r.top < head) sc.scrollTop -= head - r.top + 24;
}
input.addEventListener('focus', () => setTimeout(passageInSight, 250));   // once the box has opened out
input.addEventListener('input', paintIdle);
composerEl.addEventListener('focusout', idleSoon);
composerEl.addEventListener('pointerdown', () => { pressingComposer = true; });
for (const ev of ['pointerup', 'pointercancel']) document.addEventListener(ev, () => { if (pressingComposer) { pressingComposer = false; idleSoon(); } }, true);

// ---- notes ---------------------------------------------------------------------
// A note being replied to (its id): the note box then writes a reply, shown under it in the notes, in its thread.
let replyTo = null;
// A note being edited (its id): the note box holds its text, and saving replaces it. A bare highlight gets its text this way too.
let editingNote = null;
// What is written in the note box is never thrown away without asking: Escape or × while editing, editing another note,
// "+ new annotation" over a note being edited or answered. It asks only when something would be lost: a note being
// edited whose text was changed, or anything written in a new note or a reply. The question is in the line above the
// box ("Discard what you wrote?"); Escape again, or "discard", lets it go, "keep writing" or typing on keeps it.
let discardAsk = null;   // what to do once the question is answered "discard"
function unsaved() {
  const mine = editingNote && notes.find((n) => n.id === editingNote);
  return mine ? input.value !== (mine.text || '') : !!input.value.trim();
}
function confirmDiscard(go) {
  if (!unsaved()) { discardAsk = null; return go(); }
  discardAsk = go;
  hideFlyout();
  if (phone.matches) away();   // the note box in sight, with the question over it
  renderContext();
  flash($('context'));
  input.focus();
}
function discardNow() { const go = discardAsk; discardAsk = null; go?.(); }
function keepWriting() { discardAsk = null; renderContext(); input.focus(); }
input.addEventListener('input', () => { if (discardAsk) keepWriting(); });
// Leaving the page (closing it, reloading) with something written: the browser asks (where it does: not iOS Safari).
addEventListener('beforeunload', (e) => { if (unsaved()) { e.preventDefault(); e.returnValue = ''; } });
function editNote(id) {
  const n = notes.find((x) => x.id === id);
  if (!n) return;
  if (editingNote === id) return void input.focus();
  confirmDiscard(() => startEdit(n));
}
function startEdit(n) {
  const id = n.id;
  editingNote = id;
  replyTo = null;
  activeHl = null;
  pendingQuote = '';
  dropPendingMg();
  hideFlyout();
  if (phone.matches) away();   // on a phone, the notes drawer goes: what is written now is in the note box
  input.value = n.text || '';
  renderContext();
  renderNotes(false);
  input.focus();
}
function replyToNote(id) {
  editingNote = null;
  replyTo = id;
  activeHl = null;
  pendingQuote = '';
  dropPendingMg();
  hideFlyout();
  if (phone.matches) away();   // as for editing
  renderContext();
  markActive();
  input.focus();
}
// `quiet`: fetched because something may have changed (a change on disk, which this reader's own writes come back as; the
// minute's poll; a note just saved, already drawn by noteOp): drawn again only if the notes are not what is shown. What
// is compared leaves out the server's stamps (when each part was changed) and the order of a note's keys, which the
// server writes in its own order: a note just sent comes back so, and is the same note.
const notesShown = (list) => JSON.stringify(list.map((n) => Object.keys(n).filter((k) => k !== 'stamps').sort().map((k) => [k, n[k]])));
// What the notes panel shows of them: the notes of the document it is for, and those of its other versions it offers to
// carry here (carryLines). A change elsewhere leaves the panel as it is; the counts in the list and the front page's
// latest are drawn again.
const panelShown = () => { const d = notesDoc(), offers = d ? carryOffers(d).map((o) => o.path) : []; return JSON.stringify(offers) + notesShown(notes.filter((n) => n.doc === d || offers.includes(n.doc))); };
async function loadNotes({ quiet = false } = {}) {
  // While changes are still waiting to be sent, this device's copy is the newer one.
  if (!outbox.some((op) => op.kind !== 'file')) {
    try {
      const got = await api('/api/notes'), shown = quiet && notesShown(notes), panel = quiet && panelShown();
      notes = got;
      seeStamps(notes);
      saveLocal();
      if (quiet && notesShown(got) === shown) return;
      if (quiet && panelShown() === panel) { renderLatest(); renderTree(); refreshSheets(true); return; }
    }
    catch (e) { notes = store.get('notes:' + config.root) || notes; if (e.refused) { net.said = 'Notes shown are this device\'s copy: ' + e.message + '.'; renderNet(); } }
  }
  renderNotes();
  renderTree();
  refreshSheets(true);
}

$('composer').onsubmit = async (e) => {
  e.preventDefault();
  discardAsk = null;   // saved, not discarded
  const text = input.value.trim(), doc = activeDoc();
  if (!text || !doc) return;
  const hl = hlNote(), to = replyTo && notes.find((n) => n.id === replyTo), mine = editingNote && notes.find((n) => n.id === editingNote);
  // A note goes on something: a highlight, words selected (made a highlight in the colour in use), a moment of a
  // recording, or the note it answers. With none of those (the selection was lost, say), it is not saved and what was
  // written stays in the box, so it never becomes a note on nothing.
  if (!mine && !to && !hl && !pendingQuote && !pendingTime) { askWords = true; renderContext(); flash($('context')); return; }
  const was = pendingNow();
  endRefs();
  input.value = '';
  replyTo = null;
  editingNote = null;
  let id;   // the note just saved, brought into sight below
  if (mine) { id = mine.id; await noteOp({ kind: 'set', id, fields: { text } }); }
  else if (to) { const n = makeNote({ doc: to.doc, text, replyTo: to.id, heading: to.heading, headingText: to.headingText }); id = n.id; await noteOp({ kind: 'add', note: n }); }
  else if (hl && !hl.text) { id = hl.id; await noteOp({ kind: 'set', id, fields: { text } }); }
  else if (hl) { const n = makeNote({ doc: hl.doc, text, quote: hl.quote, type: hl.type, heading: hl.heading, headingText: hl.headingText, ...(hl.anchor ? { anchor: hl.anchor } : {}), ...(hl.mg ? { mg: hl.mg } : {}), ...(timed(hl) ? { media: hl.media } : {}) }); id = n.id; await noteOp({ kind: 'add', note: n }); }
  else id = (await createNote(text))?.id;
  letGo(was);
  renderContext();
  renderNotes();   // the words let go: no "attach selection" left on the notes (the page's highlights as noteOp left them)
  await loadNotes({ quiet: true });   // the server's copy, drawn only if it differs
  if (!state.notesOpen) setNotesOpen(true);
  // The note itself, wherever it is in the list (newest passage first, so a new one near the top; before 30 October
  // 2026 the list's last element was scrolled to: the oldest).
  (id && notesEl.querySelector(`.note[data-id="${CSS.escape(id)}"]`))?.scrollIntoView({ block: 'nearest' });
};
// Enter is a new line, on a phone and a computer alike; Ctrl+Enter (⌘+Enter on a Mac) or "Save note" saves.
input.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); $('composer').requestSubmit(); }
  if (e.key === 'Escape') {
    endRefs();
    if (discardAsk) discardNow();   // asked already: Escape again lets it go
    else if (editingNote) confirmDiscard(() => { editingNote = null; input.value = ''; renderContext(); renderNotes(false); });
    else if (replyTo) { replyTo = null; renderContext(); }   // what is written stays, now a note of its own
  }
});
// Markdown as it is written (the engine's marginalia-engine/markdown, after the keys above): words selected and [ makes a
// link, ( puts them in parentheses; a list goes on with Enter and is left by Enter on an empty item; Tab and Shift+Tab
// take list items in and out. Ctrl/Cmd+Enter stays the reader's (saving).
markdownKeys(input);

// ---- references inside a note ----------------------------------------------------
// Typing "//" in the note box (not followed by a space, and not the "//" of a
// web address) puts a link button on every file, heading, note, highlight and
// media item on the page. Pressing one writes a reference where the "//" was;
// any number can be added. Typing anything else, sending the note or Escape
// takes the buttons away again.
// A reference is written [label](path), [label](path#heading-slug) or
// [label](path#note:id), with the path counted from the top of the workspace.
// "//" first opens a small flyout over the note box: link to an annotation or highlight (the notes open, and
// only they carry link buttons), or to a document or media (the sidebar opens, the search is focused, and
// everything else carries them). `kind` is '' until one is chosen.
// Since 10 November 2026 "//" opens the link picker instead (askLink, "making a link"): `ref` is never on, and what is
// left of it here is what picking for a tag shares with it (paintRefs, REF_TARGETS).
const ref = { on: false, at: 0, len: 0, n: 0, kind: '' };
const REF_NOTE_TARGETS = '#found .hit[data-id], #notes .note[data-id], .latest .tick[data-id]';
const REF_TARGETS = '.acc > summary[data-folder], .acc > summary[data-coll], .accFile[data-path], .sect.group .file[data-target], .tagList .item[data-target], #found .hit[data-path], #found .hit[data-id], #tree summary[data-folder], #tree summary[data-coll], .thumb.coll[data-path], #tree .file[data-path], #tree .file[data-book], .listing .item[data-path], .thumb[data-path], .track[data-path], #toc a, #notes .note[data-id], .latest .tick[data-id]';
const REF_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/></svg>';
const refWatch = new MutationObserver(() => paintRefs());   // lists are redrawn while the buttons are showing
// What an item on the page is, as a label and a target to open: a file, a heading, a note or highlight.
const encPath = (p) => p.split('/').map(encodeURIComponent).join('/').replace(/\(/g, '%28').replace(/\)/g, '%29');
const refLabel = (s) => { const t = s.replace(/[\[\]\s]+/g, ' ').trim(); return t.length > 60 ? t.slice(0, 60) + '…' : t; };
function refParts(node) {
  const label = refLabel;
  if (node.dataset.target) return { label: node.dataset.label || label(targetLabel(node.dataset.target)), target: node.dataset.target };   // a line under a tag: what it was put there as
  if (node.dataset.id) {
    const n = notes.find((x) => x.id === node.dataset.id);
    return n ? { label: label(n.text || n.quote) || 'note', target: `${encPath(n.doc)}#note:${n.id}` } : null;
  }
  if (node.matches('#toc a')) {
    const d = activeDoc(), slug = (node.getAttribute('href') || '').slice(1);
    return d ? { label: label(node.textContent) || 'heading', target: encPath(d) + (slug ? '#' + slug : '') } : null;
  }
  if (node.dataset.folder) return { label: label(node.dataset.folder.split('/').pop()) + '/', target: encPath(node.dataset.folder) + '/' };   // a folder: its path, ending in "/"
  // A collection (its line in the list, or its card): everything in it carries the tag (see tagIndex).
  if (node.dataset.coll || isCollPath(node.dataset.path)) { const id = node.dataset.coll || collIdOf(node.dataset.path); return collById(id) ? { label: label(collName(id)), target: 'collection:' + id } : null; }
  // A book: its line in the list, or a card that opens a page of it. The book goes under the tag, as "Tag…" in its
  // menu puts it, not the page its card happens to open (12 November 2026: its line had no "+" at all).
  const inside = node.dataset.hash ? -1 : (node.dataset.path || '').search(/\.epub\//i), book = node.dataset.book || (inside > 0 && bookSet.has(node.dataset.path.slice(0, inside + 5)) ? node.dataset.path.slice(0, inside + 5) : '');
  if (book) return { label: label(givenName(book).replace(/\.epub$/i, '')), target: encPath(book) };
  const path = node.dataset.path, d = docOf(path);
  return { label: label(d && !isMedia(path) ? (d.front ? config.title : d.title) : path.split('/').pop()), target: encPath(path) + (node.dataset.hash ? '#' + node.dataset.hash : '') };
}
function refTo(node) {
  const p = refParts(node);
  return p ? `[${shownLabel(p)}](${p.target})` : '';
}
// The buttons on the items: a link button while references are being added
// to a note, a "+" while items are being picked for a group.
function paintRefs() {
  if (!ref.on && !pick.on) return;
  for (const node of document.querySelectorAll(REF_TARGETS)) {
    const host = node.querySelector('.meta') || node;
    const isNote = node.matches(REF_NOTE_TARGETS);
    if (ref.on && ref.kind && isNote !== (ref.kind === 'note') && node.querySelector('.refBtn')) node.querySelector('.refBtn').remove();
    if (ref.on && ref.kind && isNote === (ref.kind === 'note') && !node.querySelector('.refBtn')) {
      const b = el('button', 'refBtn');
      b.type = 'button';
      b.innerHTML = REF_ICON;
      b.title = 'Add a reference to this in the note';
      b.setAttribute('aria-label', b.title);
      b.onmousedown = (e) => e.preventDefault();   // the note box keeps the cursor
      b.onclick = (e) => { e.preventDefault(); e.stopPropagation(); };
      host.append(b);
    }
    if (pick.on && !node.querySelector('.pickBtn')) {
      const item = refParts(node);
      if (!item) continue;
      const b = el('button', 'pickBtn');
      b.type = 'button';
      b.dataset.target = item.target;
      b.onclick = (e) => { e.preventDefault(); e.stopPropagation(); togglePick(item); };
      host.append(b);
      paintPick(b);
    }
  }
}
const watchItems = () => { if (ref.on || pick.on) refWatch.observe(document.body, { childList: true, subtree: true }); else refWatch.disconnect(); };
// The note box let go of (saved, emptied, Escape): a picker left open for it goes too.
function endRefs() {
  if (picker.shown && linkAsk && !linkAsk.into) { linkAsk = null; picker.close(); }
}

// ---- focus groups -------------------------------------------------------------
// A group is a list of items under a name of the reader's choosing, "#name":
// files, headings, notes, highlights, media, in any mix. Making one: press "#"
// beside Files, press "+" on each item wanted (anywhere on the page), give the
// name, save. A queue of music can be saved as one too. Groups are listed at
// the top of the file list, closed until opened, and are kept on this device.
// One group is there for the asking, "#fav": the button over the note box puts what is open in it (or the highlight
// being worked on), in one press, and takes it out again. It is a group like any other, and nothing is in one group
// only: what is in #fav can be picked into others later, and stays in both. What is in it is listed on the main
// front page, under the latest notes.
let groups = [];
const pick = { on: false, items: [], into: null, tag: null, sel: false };   // `into`: the collection the picked go in, instead of under a tag; `tag`: the tag there is that they go under (startPickInto), its name not asked; `sel`: selecting, on a phone or a touch screen (lines are tapped, the bar is a sheet at the foot)
const FAV = 'fav';
const favGroup = () => groups.find((g) => g.tag === FAV);
const saveGroups = () => { tagIdx = null; store.set('groups:' + config.root, groups); registerTags(); paintFav(); renderLatest(); if (findTag) { findTag = tagQuery(finding); renderTree(); drawFound(); } sendGroups(); refreshTagPages(); };
// The tags (called groups in this code and in this device's store; "tags" in the reader and on the hub since 24 October
// 2026, "groups" in hub.json before: the server reads either and writes the new name) are the workspace's, kept on the
// hub so every device has the same ones; this device keeps a copy, for when the hub is out of reach. A change made then
// is sent once it answers ("groupsDue"). The first time a device meets the tags on the hub, what it had of its own is
// added to them, not lost ("groupsHub").
const validGroups = (g) => (Array.isArray(g) ? g.filter((x) => x && typeof x.tag === 'string' && Array.isArray(x.items)) : null);
function mergeGroups(a, b) {
  const out = a.map((g) => ({ ...g, items: [...g.items] }));
  for (const g of b) {
    const had = out.find((x) => x.tag === g.tag);
    if (!had) { out.push({ ...g, items: [...g.items] }); continue; }
    for (const it of g.items) if (!had.items.some((x) => x.target === it.target)) had.items.push(it);
    had.ts = Math.max(had.ts || 0, g.ts || 0);
  }
  return out;
}
async function sendGroups() {
  const root = config.root;
  store.set('groupsDue:' + root, true);
  try {
    const c = await api('/api/config', 'PUT', { tags: groups });
    if (root !== config.root) return;
    config = ours(c);
    store.set(configSlot(), config);
    store.set('groupsDue:' + root, false);
    if (Array.isArray(c.tags) || Array.isArray(c.groups)) store.set('groupsHub:' + root, true);   // a server from before tags were kept there says nothing of them
  } catch { /* still due: sent with the next change, or when the reader next starts with the hub in reach */ }
}
function loadGroups() {
  const root = config.root, mine = validGroups(store.get('groups:' + root)), theirs = validGroups(config.tags ?? config.groups);
  if (mine && store.get('groupsDue:' + root)) { groups = mine; sendGroups(); }   // changed here while the hub was out of reach
  else if (mine?.length && !store.get('groupsHub:' + root)) { groups = mergeGroups(theirs || [], mine); sendGroups(); }   // kept here before the hub kept them
  else groups = theirs || mine || [];
  store.set('groups:' + root, groups);
  tagIdx = null;
}
// The settings were read again because hub.json changed (on another device, perhaps): its groups, if they differ.
function groupsChanged() {
  if (store.get('groupsDue:' + config.root)) return;   // this device's own change is still to be sent, and goes first
  const theirs = validGroups(config.tags ?? config.groups);
  if (!theirs || JSON.stringify(theirs) === JSON.stringify(groups)) return;
  groups = theirs;
  store.set('groups:' + config.root, groups);
  tagIdx = null;
  registerTags();
  refreshTagPages();
  paintFav();
  renderLatest();
  renderTree();
  if (findTag) { findTag = tagQuery(finding); drawFound(); }
  for (let i = 0; i < views.length; i++) if (docOf(state.panes[i]?.active)?.front) showDoc(i, null, true);   // a front page lists the groups
}

// ---- collections: the user's own folders in the reader ------------------------------------------------------------
// (TODO.md, "Collections over the uploads"; js/collections.js has the part that needs no page.) Kept on the hub as the
// tags are (hub.json's "collections", the same on every device), with a copy on this device for when the hub is out of
// reach, a change made then sent once it answers ("collectionsDue"), and what this device had of its own merged in the
// first time it meets the hub's ("collectionsHub"). An item is a reference: one thing may be in any number of
// collections, and nothing on disk moves. A collection's page is at collPath(id) (made up, as a folder's gallery is).
let collections = [];
const STARTER_ID = 'starter';   // the starter material (hub.json's "starter") as a collection, made once (see loadCollections)
const collById = (id) => collections.find((c) => c.id === id);
const collName = (id) => collById(id)?.name || 'a collection';
// The path in a target, as the hub lists it (realPath: an accent written the other way still finds its file).
const targetPath = (target) => { const p = targetPathAsGiven(target); return p ? realPath(p) : p; };
// The paths a file, folder, book or tag target stands for (collections are followed by membersOf itself).
function expandTarget(target, seen = new Set()) {
  const kind = targetKind(target), path = targetPath(target);
  if (kind === 'collection') return [...membersOf(collections, collIdOf(target), (t) => expandTarget(t, seen), seen)];
  const under = (f) => docs.filter((d) => d.path.startsWith(f + '/') && !isFront(d.path) && !d.gallery && !d.front).map((d) => d.path);
  if (kind === 'folder') return under(path);
  if (kind === 'file' || kind === 'heading' || kind === 'note') { const d = docOf(path); return d && !d.gallery ? [path] : bookSet.has(path) || tally.has(path) ? under(path) : []; }   // a book is a folder of pages
  if (kind === 'tag') {
    if (seen.has(target)) return [];
    seen.add(target);
    const name = target.slice(1).toLowerCase(), g = groups.find((x) => x.tag.toLowerCase() === name);
    return [...(g?.items || []).flatMap((it) => expandTarget(it.target, seen)), ...(fileTagged().get(name)?.paths || [])];   // and the files tagged so in themselves
  }
  return [];
}
let collMembers = new Map();   // id -> the documents in it (membersOf); forgotten when the collections or the list of documents change
const membersIn = (id) => { if (!collMembers.has(id)) collMembers.set(id, membersOf(collections, id, expandTarget)); return collMembers.get(id); };
// Whether what a target names is on the hub now (an upload removed on the hub leaves its item, said to be gone).
function targetThere(target) {
  const kind = targetKind(target), path = targetPath(target);
  if (kind === 'tag') return true;   // a tag is a name: there is nothing of it to remove, and one with nothing under it yet is still itself
  if (kind === 'collection') return !!collById(collIdOf(target));
  if (kind === 'folder') return tally.has(path) || !!docOf(path + '/');
  if (kind === 'note') return notes.some((n) => n.id === target.slice(target.indexOf('#note:') + 6));
  return !!docOf(path) || tally.has(path) || bookSet.has(path);
}
// What an item is called, from its target alone (the hub keeps no label on it).
function targetLabel(target) {
  const kind = targetKind(target), path = targetPath(target);
  if (kind === 'tag') return target;
  if (kind === 'collection') return collById(collIdOf(target))?.name || 'a collection';
  if (kind === 'folder') return tally.has(path) ? lineName(path) : path.split('/').pop();
  if (kind === 'note') { const n = notes.find((x) => x.id === target.slice(target.indexOf('#note:') + 6)); return n ? refLabel(n.text || n.quote) || 'note' : 'a note'; }
  if (kind === 'heading') return `${target.slice(target.indexOf('#') + 1)} in ${docOf(path) ? titleOf(docOf(path)) : path.split('/').pop()}`;
  const d = docOf(path);
  return d ? (isBinary(path) ? showName(path) : titleOf(d)) : bookSet.has(path) ? givenName(path).replace(/\.epub$/i, '') : tally.has(path) ? lineName(path) : path.split('/').pop();
}
function saveCollections() {
  collMembers = new Map();
  tagIdx = null;
  store.set('collections:' + config.root, collections);
  sendCollections();
  applyLocks();   // a collection's page is registered there
  refreshCollections();
}
async function sendCollections() {
  const root = config.root;
  store.set('collectionsDue:' + root, true);
  try {
    const c = await api('/api/config', 'PUT', { collections });
    if (root !== config.root) return;
    config = ours(c);
    store.set(configSlot(), config);
    store.set('collectionsDue:' + root, false);
    if (Array.isArray(c.collections)) store.set('collectionsHub:' + root, true);   // a server from before collections says nothing of them
  } catch { /* still due: sent with the next change, or when the reader next starts with the hub in reach */ }
}
function loadCollections() {
  const root = config.root, mine = validCollections(store.get('collections:' + root)), theirs = validCollections(config.collections);
  if (mine && store.get('collectionsDue:' + root)) { collections = mine; sendCollections(); }
  else if (mine?.length && !store.get('collectionsHub:' + root)) { collections = mergeCollections(theirs || [], mine); sendCollections(); }
  else collections = theirs || mine || [];
  // The starter material as a collection of its own, "cs-learning", made once where there are no collections yet
  // (the special case the file list and the library made of it goes with this).
  const starter = (config.starter || []).map((s) => s.replace(/\/$/, ''));
  if (!collections.length && starter.length && !store.get('collectionsStarted:' + root)) {
    const now = Date.now();
    collections = [{ id: STARTER_ID, name: 'cs-learning', ts: now, items: starter.map((s) => ({ target: encPath(s) + (tally.has(s) || !/\.[^/]+$/.test(s) ? '/' : ''), ts: now })) }];
    store.set('collectionsStarted:' + root, true);
    sendCollections();
  }
  store.set('collections:' + root, collections);
  collMembers = new Map();
}
// The settings were read again because hub.json changed (on another device, perhaps): the collections, if they differ.
function collectionsChanged() {
  if (store.get('collectionsDue:' + config.root)) return;
  const theirs = validCollections(config.collections);
  if (!theirs || JSON.stringify(theirs) === JSON.stringify(collections)) return;
  collections = theirs;
  store.set('collections:' + config.root, collections);
  collMembers = new Map();
  tagIdx = null;
  applyLocks();   // each collection's page is registered there
  refreshCollections();
}
// Draw again whatever shows the collections: the list, the library on the front page, and any collection's page that is open.
function refreshCollections() {
  collCovers = new Map();   // what is in them changed: their pictures chosen again
  renderTree();
  for (let i = 0; i < views.length; i++) { const p = state.panes[i]?.active; if (docOf(p)?.front || isCollPath(p)) showDoc(i, null, true); }
}
function makeCollection(name, parent = null, targets = []) {
  const now = Date.now(), c = { id: newCollectionId(), name: name.trim().slice(0, 100), ts: now, items: targets.map((t) => ({ target: t, ts: now })) };
  if (parent && collById(parent)) c.parent = parent;
  collections = [...collections, c];
  saveCollections();
  return c;
}
function renameCollection(id, name) {
  const c = collById(id);
  if (!c || !name.trim()) return;
  c.name = name.trim().slice(0, 100);
  c.ts = Date.now();
  saveCollections();
}
// Takes the collection out of the list, and nothing else: what was in it stays where it is on the hub, the collections
// inside it move up to where it was, and a reference to it elsewhere goes.
function deleteCollection(id) {
  const c = collById(id);
  if (!c) return;
  for (const k of collections) if (k.parent === id) { if (c.parent) k.parent = c.parent; else delete k.parent; }
  collections = collections.filter((x) => x !== c);
  for (const k of collections) k.items = k.items.filter((it) => it.target !== 'collection:' + id);
  saveCollections();
}
// Put a collection in another (or at the top, with `parent` null): not into itself or anything under it.
function moveCollection(id, parent) {
  const c = collById(id);
  if (!c || parent === id || (parent && collectionsBelow(collections, id).includes(parent))) return;
  if (parent && collById(parent)) c.parent = parent; else delete c.parent;
  c.ts = Date.now();
  saveCollections();
}
// How many of `targets` were not in it already.
function putInCollection(id, targets) {
  const c = collById(id);
  if (!c) return 0;
  const now = Date.now();
  let n = 0;
  for (const t of targets) if (t && !c.items.some((x) => x.target === t)) { c.items.push({ target: t, ts: now }); n++; }
  if (n) { c.ts = now; saveCollections(); }
  return n;
}
function takeOutOf(id, target) {
  const c = collById(id);
  if (!c) return;
  c.items = c.items.filter((x) => x.target !== target);
  saveCollections();
}
// A list of the collections to choose one from, as a tree, each a button: `exclude` ids (and what is under them)
// are not offered; `top`, if given, is one more choice, for the top of the tree. Then, for `make`, a name for a new one.
function collectionChoice(card, { exclude = [], top = null, make = null, chosen }) {
  const list = el('div', 'chooseColl'), out = new Set(exclude.flatMap((id) => [id, ...collectionsBelow(collections, id)]));
  if (top) { const b = el('button', '', top); b.onclick = () => chosen(null); list.append(b); }
  for (const { id, depth } of collectionTree(collections).ordered) {
    if (out.has(id)) continue;
    const b = el('button', '', collById(id).name);
    b.style.marginLeft = 16 * depth + 'px';
    b.onclick = () => chosen(id);
    list.append(b);
  }
  card.append(list);
  if (!collectionTree(collections).ordered.some(({ id }) => !out.has(id))) card.append(el('p', 'sub', make ? 'No collection yet: make the first one below.' : 'No other collection to choose.'));
  if (make) {
    const [nameWrap, name] = field('Or a new collection'), go = el('button', 'main', make);
    go.onclick = () => { if (!name.value.trim()) { name.focus(); return; } chosen(null, name.value); };
    onEnter(name, () => go.click());
    card.append(nameWrap, go);
  }
}
// "Add to a collection…", for anything that can be referred to: an existing collection in one press, or a new one by name.
function chooseCollection(targets, after = null) {
  showGate('Add to a collection', (card) => collectionChoice(card, {
    make: 'Make it and add them',
    chosen: (id, name) => { closeGate(); const c = id ? collById(id) : makeCollection(name, null, targets); const n = id ? putInCollection(id, targets) : targets.length; after?.(c, n); },
  }), true);
}
function askNewCollection(parent = null) {
  showGate(parent ? `A new collection in “${collById(parent)?.name}”` : 'A new collection', (card) => {
    const [nameWrap, name] = field('Its name'), go = el('button', 'main', 'Make it');
    go.onclick = () => { if (!name.value.trim()) { name.focus(); return; } const c = makeCollection(name.value, parent); closeGate(); openDoc(collPath(c.id)); };
    onEnter(name, () => go.click());
    card.append(nameWrap, go);
  }, true);
}
// Collections as cards (the library on the front page; a collection's page for those inside it): a sign, the name,
// how much is in it. Pressing one opens its page.
function collectionCards(pane, list) {
  const grid = el('div', 'thumbs sets');
  grid.style.setProperty('--card', cardSize() + 'px');
  const t = collectionTree(collections);
  for (const c of list) {
    const card = el('div', 'thumb unit coll'), sign = el('i'), n = c.items.length + (t.kids.get(c.id) || []).length, label = el('b');
    sign.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" aria-hidden="true">${KIND_ICONS.coll}</svg>`;
    label.append(el('span', 'nm', c.name), el('small', '', `${n} item${n === 1 ? '' : 's'}`));   // as a folder's card: the count under the name
    card.dataset.path = collPath(c.id);
    card.tabIndex = 0;
    card.setAttribute('role', 'button');
    card.title = `${c.name} · ${n} item${n === 1 ? '' : 's'}`;
    card.append(sign, label);
    // Its picture, once the card is in sight: one of its documents', shuffled (collCoverUrl); its sign until then, or if none.
    card.fill = async () => {
      const u = await collCoverUrl(c.id);
      if (!u || !card.isConnected || !sign.isConnected) return;
      const img = el('img', pageCovers.has(u) ? 'page' : '');
      img.alt = '';
      img.onerror = () => img.replaceWith(sign);
      img.src = u;
      sign.replaceWith(img);
    };
    coverSeen.observe(card);
    const go = (e) => openDoc(collPath(c.id), { pane, side: e.metaKey || e.ctrlKey || e.altKey });
    card.onclick = go;
    card.onkeydown = (e) => { if (e.key === 'Enter' && e.target === card) go(e); };
    grid.append(card);
  }
  return grid;
}
// A collection's page: the collections in it as cards, then its items: folders (and books) as cards, tags as marks,
// its documents listed as a folder's are (the tiles, gallery or table, the sort), and what is gone from the hub named.
function collectionBody(article, pane, id) {
  const c = collById(id);
  if (!c) { article.append(el('p', 'say', 'This collection is gone.')); return; }
  const kids = collectionTree(collections).kids.get(id) || [];
  const folders = [], tags = [], gone = [], refs = [];
  let away = 0;   // items put away on this device: left out, and counted (asideNote)
  for (const it of c.items) {
    const kind = targetKind(it.target), path = targetPath(it.target);
    if (!targetThere(it.target)) { if (kind !== 'collection') gone.push(it); continue; }
    if (!asideShown.on && (kind === 'folder' || kind === 'file') && (putAway(path) || putAway(path + '/'))) { away++; continue; }
    if (kind === 'folder' || (kind === 'file' && !docOf(path) && bookSet.has(path))) folders.push(path);
    else if (kind === 'tag') tags.push(it.target);
    else if (kind === 'collection') refs.push(collById(collIdOf(it.target)));
  }
  // "+ Add…" first, where it is seen at once, on a phone too (askAdd); then the collections inside it, those it refers
  // to, and its folders and books, as lines that open out where they are (collInside).
  const addB = el('button', 'collAddB', '+ Add\u2026');
  addB.type = 'button';
  addB.title = 'Add a file, a folder, a tag or another collection: type its name';
  addB.onclick = () => (tagAsk.hidden ? askAdd(id, addB.getBoundingClientRect()) : closeTagAsk());
  article.append(addB);
  if (kids.length || refs.length || folders.length) {
    const acc = el('div', 'accList');
    collInside(pane, acc, id, new Set([id]), true);
    article.append(acc);
  }
  if (tags.length) { const row = el('div', 'tags'); for (const tag of tags) { const b = el('button', 'tag', tag); b.dataset.chip = tag.slice(1); b.title = `Everything carrying ${tag}`; b.onclick = () => findTagged(tag.slice(1)); row.append(b); } article.append(row); }
  if (away) article.append(asideNote(away, () => showDoc(pane, null, true)));
  // Its own documents (and those carrying a tag that is in it) are listed as a folder's are: the gallery or the table,
  // the sort. What is in its folders and collections is seen by opening them out above.
  const own = new Set(c.items.flatMap((it) => { const k = targetKind(it.target); return k === 'file' || k === 'heading' || k === 'note' ? [targetPath(it.target)] : k === 'tag' ? expandTarget(it.target) : []; }));
  const ownBooks = [...own].filter((p) => !docOf(p) && bookSet.has(p));
  if (own.size) appendBrowse(article, pane, '', 'all', 'browse:' + collPath(id), (d) => own.has(d.path) || ownBooks.some((b) => inBook(b, d.path)));
  else if (!kids.length && !folders.length && !tags.length && !refs.length) article.append(el('p', 'sub', 'Nothing in it yet. “+ Add…” above finds what to put in by its name; “Add to a collection…” in any item’s menu puts that item here.'));
  if (gone.length) {
    const box = el('div', 'listing');
    box.append(el('h5', '', 'Not on the hub now'));
    for (const it of gone) {
      const row = el('div', 'item gone'), out = el('button', 'qlink', 'take out');
      out.onclick = (e) => { e.stopPropagation(); takeOutOf(id, it.target); };
      row.append(el('span', '', targetLabel(it.target)), el('small', '', 'removed from the hub; “removed folders…” in the settings puts it back'), out);
      box.append(row);
    }
    article.append(box);
  }
}
// Over a collection's title: the front page, then the collections it is in, each one press away.
function addCollectionCrumbs(article, pane, id) {
  const nav = el('nav', 'crumbs');
  nav.setAttribute('aria-label', 'Where this is');
  const steps = [];
  if (config.front && docOf(config.front)) steps.push({ page: config.front, name: config.title || 'Front page' });
  for (const c of collectionChain(collections, id).slice(0, -1)) steps.push({ page: collPath(c.id), name: c.name });
  if (!steps.length) return;
  for (const step of steps) { const b = el('button', '', step.name); b.onclick = (e) => { e.stopPropagation(); openDoc(step.page, { pane, side: e.metaKey || e.ctrlKey || e.altKey }); }; nav.append(b, el('span', 'sep', '›')); }
  const h1 = article.querySelector('h1');
  if (h1) h1.before(nav); else article.prepend(nav);
}
// What is done to a collection, under its page: things picked into it, a collection inside, a new name, another place, or gone.
function collectionActs(id) {
  const c = collById(id);
  if (!c) return [];
  const add = el('button', '', 'add things…'), inside = el('button', '', 'new collection inside…'), rename = el('button', '', 'rename…'), move = el('button', '', 'move to…'), drop = el('button', '', 'delete collection');
  add.title = 'Pick files, folders, headings, notes or tags anywhere in the reader; they go in here';
  add.onclick = () => startPick([], id);
  inside.onclick = () => askNewCollection(id);
  rename.onclick = () => showGate(`Rename “${c.name}”`, (card) => {
    const [w, name] = field('Its name'), go = el('button', 'main', 'Rename');
    name.value = c.name;
    go.onclick = () => { renameCollection(id, name.value); closeGate(); };
    onEnter(name, () => go.click());
    card.append(w, go);
  }, true);
  move.onclick = () => showGate(`Move “${c.name}” to`, (card) => collectionChoice(card, { exclude: [id], top: 'The top', chosen: (parent) => { closeGate(); moveCollection(id, parent); } }), true);
  drop.title = 'Take this collection out of the list. Nothing in it is removed from the hub.';
  drop.onclick = () => { if (drop.textContent === 'delete collection') return (drop.textContent = 'really delete? (nothing in it is removed)'); const up = c.parent ? collPath(c.parent) : config.front; deleteCollection(id); if (up && docOf(up)) openDoc(up); };
  return [add, inside, rename, move, drop];
}
// The collections, in the file list: one section, each collection a line that opens out to the collections in it and
// then its items (a folder as its lines, a file as its line, a tag as a mark, another collection as a line to its page).
// `draw`, `root` and `counts` are renderTree's.
function drawCollections(section, draw, root, counts) {
  if (finding || !collections.length) return;
  const t = collectionTree(collections);
  const det = el('details'), sum = el('summary', '', 'Collections'), kids = el('div', 'kids'), add = el('button', 'plus', '+');
  sum.dataset.name = 'Collections';
  sum.dataset.colls = '1';   // its menu (a right click, a long press): a new collection (itemOf)
  sum.prepend(kindIcon('coll'));
  sum.append(el('small', '', ' · ' + collections.length));
  add.title = 'Make a new collection';
  add.setAttribute('aria-label', add.title);
  add.onclick = (e) => { e.preventDefault(); e.stopPropagation(); askNewCollection(null); };
  sum.append(add);
  holdOpen(det, ':colls');
  det.append(sum, kids);
  const nodeAt = (f) => f.split('/').reduce((n, part) => n?.dirs[part], root);
  const goneRow = (c, it) => {
    const row = el('div', 'file gone'), out = el('button', '', '×');
    row.title = 'Removed from the hub; “removed folders…” in the settings puts it back';
    out.title = 'Take out of this collection';
    out.setAttribute('aria-label', out.title);
    out.onclick = (e) => { e.stopPropagation(); takeOutOf(c.id, it.target); };
    row.append(el('span', 'name', targetLabel(it.target)), el('small', '', 'removed'), out);
    return row;
  };
  const drawColl = (c, into) => {
    const d = el('details'), s = el('summary', '', c.name), k = el('div', 'kids'), n = c.items.length + (t.kids.get(c.id) || []).length, csign = kindIcon('coll');
    s.prepend(csign);
    coverInto(csign, () => collCoverUrl(c.id));   // its picture, where something in it has one (collCoverUrl)
    s.dataset.name = c.name;
    s.dataset.coll = c.id;
    s.append(el('small', '', ' · ' + n));
    s.append(plusBtn(() => collPath(c.id)));
    if (state.panes.some((p) => p.tabs.includes(collPath(c.id)))) s.classList.add('open');
    if (activeDoc() === collPath(c.id)) s.classList.add('active');
    holdOpen(d, ':coll:' + c.id);
    d.append(s, k);
    fillOnOpen(d, () => {
      for (const kid of t.kids.get(c.id) || []) { const sec = el('div', 'sect up'); k.append(sec); drawColl(kid, sec); }
      for (const it of c.items) {
        const kind = targetKind(it.target), path = targetPath(it.target);
        if (kind === 'folder' || (kind === 'file' && !docOf(path) && bookSet.has(path))) {
          const node = nodeAt(path);
          if (!node) { k.append(goneRow(c, it)); continue; }
          const sec = el('div', 'sect up'), cut = path.lastIndexOf('/');
          k.append(sec);
          draw({ dirs: { [path.slice(cut + 1)]: node }, files: [] }, sec, path.slice(0, cut + 1));
        } else if (kind === 'file') {
          const doc = docOf(path);
          k.append(doc ? fileRow(doc, undefined, counts) : goneRow(c, it));
        } else if (kind === 'tag') {
          const b = el('button', 'tag', it.target);
          b.dataset.chip = it.target.slice(1);
          b.title = `Everything carrying ${it.target}`;
          b.onclick = () => findTagged(it.target.slice(1));
          k.append(b);
        } else if (kind === 'collection') {
          const r = collById(collIdOf(it.target));
          if (!r) { k.append(goneRow(c, it)); continue; }
          const row = el('div', 'file');
          row.tabIndex = 0;
          row.setAttribute('role', 'button');
          row.dataset.path = collPath(r.id);
          row.append(kindIcon('coll'), el('span', 'name', r.name), el('small', '', 'here as well'));
          row.onclick = (e) => openDoc(collPath(r.id), { side: e.metaKey || e.ctrlKey || e.altKey });
          k.append(row);
        } else if (targetThere(it.target)) {
          const row = el('div', 'file');
          row.tabIndex = 0;
          row.setAttribute('role', 'button');
          row.dataset.path = path;
          row.append(el('span', 'name', targetLabel(it.target)));
          row.onclick = (e) => openRef(it.target, e.metaKey || e.ctrlKey || e.altKey);
          k.append(row);
        } else k.append(goneRow(c, it));
      }
    });
    into.append(d);
  };
  for (const c of t.roots) { const sec = el('div', 'sect up'); kids.append(sec); drawColl(c, sec); }
  const away = (state.aside || []).length;
  if (away) { const line = el('button', 'qlink asideLine', `${away} put away on this device…`); line.title = 'Out of the lists for a while; press to bring back'; line.onclick = (e) => { e.preventDefault(); showAside(); }; kids.append(line); }
  section(' cat colls').append(det);
}
// The section of the list a folder at the top is in: the starter collection's, when the starter material is one; else
// its own line's, or its kind's.

// ---- sheets: highlights and notes from any number of documents, brought together ------------------------------------
// (TODO.md, "Sheets: highlights and notes brought together"; js/sheets.js has the part that needs no page.) A sheet is
// a rule (highlight types, kinds, places, a time, words) and what it shows is worked out from the notes each time it is
// drawn: a reference, never a copy, so a note edited is edited on every sheet. Kept on the hub as the collections are
// (hub.json's "sheets", the same on every device), with a copy on this device for when the hub is out of reach; a
// change made then is sent once it answers ("sheetsDue") and merged with the hub's (the later of each sheet).
// A sheet's page is at sheetPath(id) (made up, as a collection's is). Arranging a sheet by hand (pin, hide, order,
// headings: "curated") is the plan's second step; its shape is kept and sent already, and nothing here arranges yet.
let sheets = [];
const sheetById = (id) => sheets.find((s) => s.id === id);
function loadSheets() {
  const root = config.root, mine = validSheets(store.get('sheets:' + root)), theirs = validSheets(config.sheets), due = store.get('sheetsDue:' + root);
  sheets = due && mine ? mergeSheets(theirs || [], mine) : theirs || mine || [];
  store.set('sheets:' + root, sheets);
  if (due) sendSheets();
}
async function sendSheets() {
  const root = config.root;
  store.set('sheetsDue:' + root, true);
  try {
    const c = await api('/api/config', 'PUT', { sheets });
    if (root !== config.root) return;
    config = ours(c);
    store.set(configSlot(), config);
    store.set('sheetsDue:' + root, false);
  } catch { /* still due: sent with the next change, or when the reader next starts with the hub in reach */ }
}
function saveSheets() {
  store.set('sheets:' + config.root, sheets);
  sendSheets();
  applyLocks();   // a sheet's page is registered there
  refreshSheets();
}
// The settings were read again because hub.json changed (on another device, perhaps): the sheets, if they differ.
function sheetsChanged() {
  if (store.get('sheetsDue:' + config.root)) return;
  const theirs = validSheets(config.sheets) || [];
  if (JSON.stringify(theirs) === JSON.stringify(sheets)) return;
  sheets = theirs;
  store.set('sheets:' + config.root, sheets);
  applyLocks();
  refreshSheets();
}
// Draw again whatever shows the sheets: the list, and any sheet's page that is open (`pagesOnly`: the notes changed,
// the list of sheets did not).
function refreshSheets(pagesOnly = false) {
  if (!pagesOnly) renderTree();
  for (let i = 0; i < views.length; i++) if (isSheetPath(state.panes[i]?.active)) showDoc(i, null, true);
}
// What a rule finds now: [{ note, replies }], oldest first (js/sheets.js, matching). Notes on what is locked are left out.
function sheetRows(sheet) {
  const where = sheet.rule.where?.length ? new Set(sheet.rule.where.flatMap((t) => expandTarget(t))) : null;
  return sheetMatching(sheet, notes.filter((n) => !gateOf(n.doc)), { now: Date.now(), inWhere: (doc) => where.has(doc) || [...where].some((p) => bookSet.has(p) && inBook(p, doc)) });
}
const sheetNames = {
  typeName: (id) => types().find((t) => t.id === id)?.name || id,
  whereName: (t) => targetLabel(t),
  dateLabel: (ms) => new Date(ms).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }),
};
function makeSheet(name, rule) {
  const s = { id: newSheetId(), name: name.trim().slice(0, 100), ts: Date.now(), rule: validRule(rule), group: 'doc' };
  sheets = [...sheets, s];
  saveSheets();
  return s;
}
function changeSheet(id, fields) {
  const s = sheetById(id);
  if (!s) return;
  if (fields.name?.trim()) s.name = fields.name.trim().slice(0, 100);
  if (fields.rule) s.rule = validRule(fields.rule);
  if (fields.group) s.group = fields.group;
  s.ts = Date.now();
  saveSheets();
}
// Takes the sheet out of the list, and nothing else: the highlights and notes it showed are where they were.
function deleteSheet(id) {
  sheets = sheets.filter((s) => s.id !== id);
  saveSheets();
}
// The documents a sheet draws from, as a tag's are counted for keeping (tagHere): those that can be kept, those not
// here yet. A page of a book counts as its page; going to a note needs its document on this device.
function sheetHere(id) {
  const s = sheetById(id), paths = new Set(s ? sheetRows(s).map((r) => r.note.doc) : []);
  const items = docs.filter((d) => paths.has(d.path) && !d.gallery && !d.front && canKeep(d.path) && !isPending(d.path) && !gateOf(d.path));
  const missing = items.filter((d) => !kept.has(d.path));
  return { items, missing, here: items.length - missing.length, all: items.length > 0 && !missing.length, busy: keeping?.label === 'sheet:' + id };
}
async function keepSheet(id) {
  const { missing } = sheetHere(id);
  if (missing.length) await keepAll('sheet:' + id, missing);   // each counts only once read back from this device (keepCopy)
  refreshSheets();
}
// "New sheet" and "change what it finds…": its name and its rule, each part optional, with how many it finds now said
// as the rule is made. `id`: the sheet being changed; `from`: a rule to start from.
function askSheet(id = null, from = null) {
  const s = id ? sheetById(id) : null;
  if (id && !s) return;
  const rule = structuredClone(s?.rule || from || {});
  rule.types = rule.types || []; rule.kinds = rule.kinds || []; rule.where = rule.where || [];
  showGate(s ? `“${s.name}”: what it finds` : 'A new sheet', (card) => {
    card.classList.add('sheetAsk');
    const [nameWrap, name] = field('Its name'), found = el('p', 'sub sheetFound'), go = el('button', 'main', s ? 'Save' : 'Make it');
    name.value = s?.name || '';
    name.maxLength = 100;
    const count = () => { const n = sheetRows({ rule: validRule(rule) }).length; found.textContent = n ? `${n} ${n === 1 ? 'highlight or note' : 'highlights and notes'} now. It fills itself as more are made.` : 'Nothing yet: it fills itself as highlights and notes are made.'; };
    const chips = (label, list, all, paint) => {
      const row = el('div', 'tags sheetChips');
      for (const [value, text, colour] of all) {
        const b = el('button', 'tag', text);
        b.type = 'button';
        if (colour) { b.style.borderLeft = `10px solid ${colour}`; }
        const draw = () => b.setAttribute('aria-pressed', list.includes(value));
        b.onclick = () => { if (list.includes(value)) list.splice(list.indexOf(value), 1); else list.push(value); draw(); paint?.(); count(); };
        draw();
        row.append(b);
      }
      const wrap = el('div', 'sheetPart');
      wrap.append(el('h5', '', label), row);
      return wrap;
    };
    // Where: the places chosen as chips (a press takes one out), and a box that finds a place by its name (addables).
    const whereWrap = el('div', 'sheetPart'), whereRow = el('div', 'tags sheetChips'), whereBox = el('input'), sugs = el('div', 'sheetSugs');
    whereBox.placeholder = 'a document, folder, tag or collection';
    whereBox.setAttribute('aria-label', 'Find a place by its name');
    whereBox.autocomplete = 'off';
    const drawWhere = () => {
      whereRow.replaceChildren(...rule.where.map((t) => { const b = el('button', 'tag', targetLabel(t) + ' ×'); b.type = 'button'; b.title = 'Take this place out'; b.onclick = () => { rule.where.splice(rule.where.indexOf(t), 1); drawWhere(); count(); }; return b; }));
      if (!rule.where.length) whereRow.append(el('small', 'sub', 'everywhere'));
    };
    const drawSugs = () => {
      const typed = whereBox.value.trim();
      sugs.replaceChildren(...(typed ? addables(typed, null) : []).filter((o) => !rule.where.includes(o.target)).slice(0, 8).map((o) => {
        const b = el('button', 'sheetSug', o.label);
        b.type = 'button';
        b.append(el('small', '', o.where || ''));
        b.onclick = () => { rule.where.push(o.target); whereBox.value = ''; drawSugs(); drawWhere(); count(); whereBox.focus(); };
        return b;
      }));
    };
    whereBox.oninput = drawSugs;
    onEnter(whereBox, () => sugs.querySelector('button')?.click());
    whereWrap.append(el('h5', '', 'Where'), whereRow, whereBox, sugs);
    // When: any time, the last so many days, or since a day.
    const whenWrap = el('div', 'sheetPart'), whenSel = el('select'), sinceBox = el('input');
    sinceBox.type = 'date';
    sinceBox.setAttribute('aria-label', 'Since this day');
    whenSel.setAttribute('aria-label', 'When');
    for (const [v, t] of [['', 'any time'], ['7', 'the last 7 days'], ['30', 'the last 30 days'], ['90', 'the last 90 days'], ['365', 'the last year'], ['since', 'since a day…']]) whenSel.append(new Option(t, v));
    const day = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
    if (rule.days && ![7, 30, 90, 365].includes(rule.days)) whenSel.append(new Option(`the last ${rule.days} days`, String(rule.days)));
    whenSel.value = rule.days ? String(rule.days) : rule.since ? 'since' : '';
    if (rule.since) sinceBox.value = day(rule.since);
    const readWhen = () => {
      delete rule.days; delete rule.since;
      sinceBox.hidden = whenSel.value !== 'since';
      if (whenSel.value === 'since') { const t = sinceBox.value ? new Date(sinceBox.value + 'T00:00:00').getTime() : 0; if (t > 0) rule.since = t; }
      else if (whenSel.value) rule.days = Number(whenSel.value);
      count();
    };
    whenSel.onchange = sinceBox.onchange = readWhen;
    sinceBox.hidden = whenSel.value !== 'since';
    whenWrap.append(el('h5', '', 'When'), whenSel, sinceBox);
    const [wordsWrap, words] = field('Words in the passage or the note');
    words.value = rule.words || '';
    words.maxLength = 200;
    words.oninput = () => { rule.words = words.value; count(); };
    go.onclick = () => {
      if (!name.value.trim()) { name.focus(); return; }
      closeGate();
      if (s) changeSheet(id, { name: name.value, rule });
      else openDoc(sheetPath(makeSheet(name.value, rule).id));
    };
    onEnter(name, () => go.click());
    onEnter(words, () => go.click());
    card.append(nameWrap);
    if (types().length) card.append(chips('Highlight types', rule.types, types().map((t) => [t.id, t.name, t.color])));
    card.append(chips('Kinds', rule.kinds, [['note', 'with a note'], ['highlight', 'bare highlights']]), whereWrap, whenWrap, wordsWrap, found, go);
    drawWhere();
    count();
  }, true);
}
// A sheet's page: what it finds in a line, how it is laid out (by document, by type, by date), then each passage: its
// words in italics on its colour, what was written on it in bold, the user's own replies one step in, and where it is. Nothing answers a note: a sheet
// only shows what the user made (CLAUDE.md, "Notes"). A press on
// the words goes to them in their document (followLink: the way back comes here again).
function sheetBody(article, pane, id) {
  const s = sheetById(id);
  if (!s) { article.append(el('p', 'say', 'This sheet is gone.')); return; }
  const rows = sheetRows(s), all = rows.flatMap((r) => [r.note, ...r.replies]);
  article.classList.add('sheetPage');
  article.append(el('p', 'sub sheetRule', sheetRuleLine(s.rule, sheetNames)));
  const bar = el('div', 'listBar sheetBar'), lay = el('div', 'viewAs');
  lay.setAttribute('role', 'group');
  lay.setAttribute('aria-label', 'Laid out by');
  for (const [v, t] of [['doc', 'by document'], ['type', 'by type'], ['date', 'by date']]) {
    const b = el('button', '', t);
    b.type = 'button';
    b.dataset.lay = v;
    b.setAttribute('aria-pressed', s.group === v);
    b.onclick = () => { if (s.group !== v) changeSheet(id, { group: v }); };
    lay.append(b);
  }
  bar.append(lay, el('small', 'sub sheetCount', `${rows.length} ${rows.length === 1 ? 'passage' : 'passages'}`));
  if (rows.length) {
    const out = el('select', 'exportNotes');
    out.title = 'Save what this sheet shows, oldest first, with the colour legend on top';
    out.setAttribute('aria-label', 'Export this sheet');
    for (const [v, t] of [['', 'export…'], ['png', 'as image (PNG)'], ['html', 'as web page (HTML)'], ['pdf', 'as PDF (print dialog)'], ['md', 'as Markdown (.md)']]) out.append(new Option(t, v));
    out.onchange = () => { const f = out.value; out.value = ''; if (f) exportNotes(all, f, s.name); };
    bar.append(out);
  }
  article.append(bar);
  // Keeping what it draws from: the sheet itself is on this device as the notes are; going to a passage needs its document.
  const h = sheetHere(id);
  if (h.items.length) {
    const line = el('p', 'sub sheetKeep');
    if (h.busy) line.textContent = `keeping… ${keeping.done} of ${keeping.total}`;
    else if (h.all) line.textContent = `Every document it draws from is on this device (${h.items.length}).`;
    else {
      line.textContent = `${h.here} of the ${h.items.length} ${h.items.length === 1 ? 'document' : 'documents'} it draws from ${h.here === 1 ? 'is' : 'are'} on this device. `;
      if (net.online && !keeping) { const b = el('button', 'qlink', `keep the ${h.missing.length === 1 ? 'other' : h.here ? 'rest' : 'documents'} here (${h.missing.length})`); b.onclick = () => keepSheet(id); line.append(b); }
      else if (!net.online) line.append('The hub is out of reach: those not here cannot be opened until it answers.');
    }
    article.append(line);
  }
  if (!rows.length) { article.append(el('p', 'sub', 'Nothing found yet. It fills itself as highlights and notes are made; “change what it finds…” below widens it.')); return; }
  const docTitle = (p) => { const d = docOf(p); return d ? (isBinary(p) || isMedia(p) ? showName(p) : titleOf(d) || showName(p)) : p.split('/').pop() + ' (not on the hub now)'; };
  const ctx = { docOrder: docs.map((d) => d.path), docTitle, types: types().map((t) => t.id), typeName: sheetNames.typeName,
    dayLabel: (ms) => new Date(ms).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' }) };
  const go = (n, e) => followLink(n.id, { side: !!e && (e.metaKey || e.ctrlKey || e.altKey) });
  for (const g of sheetGrouped(rows, s.group, ctx)) {
    const sec = el('section', 'sheetGroup'), head = el('h2', '', g.label);
    head.append(el('small', '', ' · ' + g.rows.length));
    if (s.group === 'doc' && docOf(g.key)) {
      head.classList.add('goes');
      head.tabIndex = 0;
      head.setAttribute('role', 'link');
      head.title = 'Open this document';
      head.onclick = (e) => openDoc(g.key, { pane, side: e.metaKey || e.ctrlKey || e.altKey });
      head.onkeydown = (e) => { if (e.key === 'Enter') openDoc(g.key, { pane }); };
    } else if (s.group === 'type' && g.key) head.style.borderLeft = `10px solid ${typeOf(g.key).color}`;
    sec.append(head);
    for (const { note: n, replies } of g.rows) {
      const row = el('div', 'sheetRow'), there = !!docOf(n.doc), reach = there && (net.online || kept.has(n.doc));
      row.dataset.id = n.id;
      if (n.quote || timed(n)) {
        const q = el('button', 'quote', timed(n) ? '▶ ' + atLabel(n.media) + (n.quote ? '  ' + n.quote : '') : n.quote);
        q.type = 'button';
        if (n.type) q.style.borderLeftColor = typeOf(n.type).color;
        q.title = !there ? 'Its document is not on the hub now' : reach ? 'Go to this passage' : 'Its document is not on this device, and the hub is out of reach';
        q.disabled = !reach;
        q.onclick = (e) => go(n, e);
        row.append(q);
      }
      if (n.text) { const t = noteText(n.text, { at: n.id, chain: [n.id] }); t.classList.add('sheetText'); row.append(t); }
      for (const r of replies) {
        if (!r.text) continue;
        const d = el('div', 'sheetReply');
        d.append(noteText(r.text, { at: r.id, chain: [r.id] }));
        row.append(d);
      }
      const meta = el('div', 'meta');
      meta.append(new Date(n.ts).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }));
      if (n.type && s.group !== 'type') meta.append(' · ', typeOf(n.type).name);
      if (n.headingText && !timed(n)) meta.append(' · ', n.headingText);
      if (s.group !== 'doc') meta.append(' · ', docTitle(n.doc));
      if (n.from) meta.append(' · carried from another version');
      if (reach && !n.quote && !timed(n)) { const b = el('button', 'qlink', 'go to it'); b.onclick = (e) => go(n, e); meta.append(' · ', b); }
      if (there && !reach) meta.append(' · not on this device');
      row.append(meta);
      sec.append(row);
    }
    article.append(sec);
  }
}
// What is done to a sheet, under its page.
function sheetActs(id) {
  const s = sheetById(id);
  if (!s) return [];
  const change = el('button', '', 'change what it finds…'), copy = el('button', '', 'another like it…'), drop = el('button', '', 'delete sheet');
  change.title = 'Its name, and the highlight types, kinds, places, time and words it looks for';
  change.onclick = () => askSheet(id);
  copy.title = 'A new sheet that starts from this one\'s rule';
  copy.onclick = () => askSheet(null, s.rule);
  drop.title = 'Take this sheet out of the list. The highlights and notes it shows stay where they are.';
  drop.onclick = () => { if (drop.textContent === 'delete sheet') return (drop.textContent = 'really delete? (no highlight or note is removed)'); deleteSheet(id); if (config.front && docOf(config.front)) openDoc(config.front); };
  return [change, copy, drop];
}
// The sheets, in the file list: one section, always there (its "+" is how the first is made), and under it the kinds of
// sheet as lines that open out: "Live" (filled by a rule) and, once there is one, "Curated" (arranged by hand).
function drawSheets(section) {
  if (finding) return;
  const det = el('details'), sum = el('summary', '', 'Sheets'), kids = el('div', 'kids'), add = el('button', 'plus', '+');
  sum.dataset.name = 'Sheets';
  sum.prepend(kindIcon('sheet'));
  if (sheets.length) sum.append(el('small', '', ' · ' + sheets.length));
  add.title = 'Make a new sheet';
  add.setAttribute('aria-label', add.title);
  add.onclick = (e) => { e.preventDefault(); e.stopPropagation(); askSheet(); };
  sum.append(add);
  holdOpen(det, ':sheets');
  det.append(sum, kids);
  const kind = (key, label, title, list) => {
    const d = el('details'), s2 = el('summary', '', label), k = el('div', 'kids');
    s2.dataset.name = label;
    s2.title = title;
    s2.append(el('small', '', ' · ' + list.length));
    if (!state.opened.includes(':sheets:' + key + ':shut') && !state.opened.includes(':sheets:' + key)) state.opened.push(':sheets:' + key);   // open the first time
    holdOpen(d, ':sheets:' + key);
    d.addEventListener('toggle', () => { state.opened = state.opened.filter((p) => p !== ':sheets:' + key + ':shut'); if (!d.open) state.opened.push(':sheets:' + key + ':shut'); save(); });
    for (const s of list) {
      const row = el('div', 'file'), n = sheetRows(s).length;
      row.tabIndex = 0;
      row.setAttribute('role', 'button');
      row.dataset.path = sheetPath(s.id);
      row.dataset.name = s.name;
      row.title = sheetRuleLine(s.rule, sheetNames);
      row.append(el('span', 'name', s.name), el('small', '', String(n)));
      if (state.panes.some((p) => p.tabs.includes(sheetPath(s.id)))) row.classList.add('open');
      if (activeDoc() === sheetPath(s.id)) row.classList.add('active');
      row.onclick = (e) => { away(); openDoc(sheetPath(s.id), { side: e.metaKey || e.ctrlKey || e.altKey }); };
      row.onkeydown = (e) => { if (e.key === 'Enter') row.click(); };
      k.append(row);
    }
    d.append(s2, k);
    const sec = el('div', 'sect up');
    sec.append(d);
    kids.append(sec);
  };
  const live = sheets.filter((s) => !s.curated), curated = sheets.filter((s) => s.curated);
  if (!sheets.length) { const none = el('button', 'qlink', 'Highlights and notes from anywhere, on one page. Make the first…'); none.onclick = () => askSheet(); kids.append(none); }
  if (live.length) kind('live', 'Live', 'Filled by a rule: each shows whatever its rule finds now', live);
  if (curated.length) kind('curated', 'Curated', 'Arranged by hand', curated);
  section(' cat sheets').append(det);
}

// ---- the uploads shown or hidden (this device's choice, like the text size) --------------------------------------
// Shown, the file list and the library have the uploads under their kinds below the collections, as they always had.
// Hidden, only the collections, the tags and the inbox remain as the ways around, with **Unfiled** for the uploads (and
// loose files at the top) that are in no collection, so nothing is out of reach for not having been filed; the kinds
// live on as the tiles on every page.
const uploadsShown = () => view.uploads !== false;
function setUploadsShown(on) {
  view.uploads = on;
  store.set('view', view);
  renderTree();
  renderNet();
  drawNow();
  for (let i = 0; i < views.length; i++) if (isFront(state.panes[i]?.active || '')) showDoc(i, null, true);   // the library
}
// The uploads (folders at the top of the workspace) and loose files at the top that are in no collection.
function unfiled() {
  const filed = filedTops(collections), files = new Set();
  for (const c of collections) for (const it of c.items) { const k = targetKind(it.target), p = targetPath(it.target); if (k === 'file' && p && !p.includes('/')) files.add(p); }
  const tops = new Set();
  for (const d of docs) { const cut = d.path.indexOf('/'); if (cut > 0) tops.add(d.path.slice(0, cut)); }
  return {
    folders: [...tops].filter((t) => !filed.has(t) && t !== INBOX && !/\.epub$/i.test(t)),
    files: docs.filter((d) => !d.path.includes('/') && !d.front && !d.gallery && !files.has(d.path)).map((d) => d.path),
  };
}
// One collection per kind that has unfiled uploads, named as the kinds are, each upload put in the one of its kind
// (a collection of that name at the top already takes them instead). Says what was done, with one press to undo it.
function fileByKind() {
  const { folders } = unfiled();
  if (!folders.length) return;
  const made = [], added = [], now = Date.now();
  for (const [cat, label] of CATS) {
    const mine = folders.filter((f) => catOf(f) === cat);
    if (!mine.length) continue;
    const targets = mine.map((f) => encPath(f) + '/');
    let c = collections.find((x) => !x.parent && x.name === label);
    if (c) { for (const t of targets) if (!c.items.some((x) => x.target === t)) { c.items.push({ target: t, ts: now }); added.push([c.id, t]); } c.ts = now; }
    else { c = { id: newCollectionId(), name: label, ts: now, items: targets.map((t) => ({ target: t, ts: now })) }; collections = [...collections, c]; made.push(c.id); }
  }
  saveCollections();
  showGate('Filed by kind', (card) => {
    const ok = el('button', 'main', 'OK'), undo = el('button', '', 'undo');
    card.append(el('p', '', `${folders.length} upload${folders.length === 1 ? '' : 's'} put in ${made.length} new collection${made.length === 1 ? '' : 's'}${added.length ? ` and ${added.length} into ones there were` : ''}, by kind. Nothing moved on the hub: each is a reference, and the upload stays an upload.`));
    if (uploadsShown()) { const hide = el('button', '', 'and hide the uploads'); hide.onclick = () => { closeGate(); setUploadsShown(false); }; card.append(ok, hide, undo); } else card.append(ok, undo);
    ok.onclick = closeGate;
    undo.onclick = () => { collections = collections.filter((c) => !made.includes(c.id)); for (const [id, t] of added) { const c = collById(id); if (c) c.items = c.items.filter((x) => x.target !== t); } saveCollections(); closeGate(); };
    ok.focus();
  }, true);
}
// The collection a folder at the top is in (the first that has its line), for the way to it in the list.
const collectionHolding = (top) => collections.find((c) => c.items.some((it) => targetKind(it.target) === 'folder' && targetPath(it.target) === top));
// The way to where you are in the list. With the uploads shown it goes through the kinds, as it did (the list stays as
// short): the starter material's own line while it has one, else its folder's kind. With them hidden, through the
// collection the folder is in (and those that one is in), else Unfiled.
function sectionKeysFor(top) {
  if (!top) return [];
  if (top === CONSOLE) return uploadsShown() ? [':cat:code'] : [];   // first in Code, or a line of its own
  if (!uploadsShown()) { const c = collectionHolding(top); return c ? [':colls', ...collectionChain(collections, c.id).map((x) => ':coll:' + x.id)] : [':unfiled']; }
  const starter = (config.starter || []).map((x) => x.replace(/\/$/, '')).includes(top);
  if (starter && !collById(STARTER_ID)) return [':starter'];
  return [':cat:' + catOf(top)];
}
// A group's name is a tag on what is in it, and on what that holds: a document's tags are its highlights' and notes'
// tags too, whenever they were made, before the document was put in the group or after. So are a folder's (everything
// in it), a book's (its pages) and a heading's (what is under it). A highlight or note put in a group itself has that
// tag as well. The group's own list shows only what was put in it; "#name" in the find box finds all of it.
// What each group's items tag, by kind; made again when the groups change.
let tagIdx = null;
function tagIndex() {
  if (tagIdx) return tagIdx;
  const put = (map, key, tag) => (map.get(key) || map.set(key, new Set()).get(key)).add(tag);
  const docsT = new Map(), heads = new Map(), partly = new Map(), noteIds = new Map(), dirs = [];
  for (const g of groups) {
    const tag = g.tag.toLowerCase();
    for (const it of g.items) {
      const cut = (it.target || '').indexOf('#'), hash = cut < 0 ? '' : it.target.slice(cut + 1);
      let path;
      try { path = decodeURIComponent(cut < 0 ? it.target || '' : it.target.slice(0, cut)); } catch { continue; }
      if (!path) continue;
      if (hash.startsWith('note:')) put(noteIds, hash.slice(5), tag);
      else if (path.startsWith('collection:')) { for (const p of membersIn(collIdOf(path))) put(docsT, p, tag); }   // a collection: every document in it, through what it refers to
      else if (path.endsWith('/')) dirs.push([path, tag]);
      else if (hash && !hash.includes('=')) { put(heads, path + '#' + hash, tag); put(partly, path, tag); }   // a heading ("item=", "page=": a place in the whole)
      else put(docsT, path, tag);
    }
  }
  for (const [tag, e] of fileTagged()) for (const p of e.paths) put(docsT, p, tag);   // and those the files give themselves
  return (tagIdx = { docs: docsT, heads, partly, noteIds, dirs });
}
// The tags a file gives itself: a markdown file's front matter (`tags: [a, b]`), which the server lists as the
// document's `tags` (read_front in server-cpp/src/hub.cpp; a clip exported from Focus Aid carries its tags so). They
// are tags as those of hub.json are, found by "#name", shown with them and carried by the notes on the file, but they
// are the file's: here nothing can be taken out from under them or deleted, and they change when the file does.
// Lower case, as tags are compared. Made again with the list of documents (applyLocks), which leaves out what is locked.
let fileTagIdx = null;
function fileTagged() {
  if (fileTagIdx) return fileTagIdx;
  const out = new Map();   // tag -> { tag, paths, ts: when the latest of them changed }
  for (const d of docs) for (const t of d.tags || []) {
    const tag = String(t).toLowerCase(), e = out.get(tag) || out.set(tag, { tag, paths: [], ts: 0 }).get(tag);
    if (e.paths[e.paths.length - 1] !== d.path) e.paths.push(d.path);   // each document once (its tags differ, but may differ only in case)
    e.ts = Math.max(e.ts, (d.changed || 0) * 1000);
  }
  return (fileTagIdx = out);
}
// Every tag there is, as the lists show them: each of hub.json's (`group`, what was put under it as `items`) and then
// those that only files give, by name; `files` are the documents that carry it in their own front matter and were not
// put under it as well. With `recent`, the most recently made, added to or changed first.
function tagsShown(recent = false) {
  const ft = fileTagged(), seen = new Set();
  const targetOf = (it) => { try { return decodeURIComponent(it.target); } catch { return it.target; } };
  const out = (recent ? recentGroups() : groups).map((g) => {
    const key = g.tag.toLowerCase(), put = new Set(g.items.map(targetOf));
    seen.add(key);
    return { tag: g.tag, group: g, items: g.items, files: (ft.get(key)?.paths || []).filter((p) => !put.has(p)), ts: g.ts || 0 };
  });
  const own = [...ft.values()].filter((e) => !seen.has(e.tag)).map((e) => ({ tag: e.tag, group: null, items: [], files: e.paths, ts: e.ts }));
  own.sort((a, b) => a.tag.localeCompare(b.tag));
  return recent ? [...out, ...own].sort((a, b) => b.ts - a.ts) : [...out, ...own];   // the sort keeps the groups' order where times tie
}
const tagCount = (t) => t.items.length + t.files.length;
// The tags a document carries: its own, the book it is a page of, the folders it is in. With `partly`, also those of a
// heading in it (the document is then where something with the tag is).
function docTags(path, partly) {
  const ix = tagIndex(), out = new Set(ix.docs.get(path));
  const at = path.search(/\.epub\//i);
  if (at >= 0) for (const t of ix.docs.get(path.slice(0, at + 5)) || []) out.add(t);
  for (const [dir, t] of ix.dirs) if (path.startsWith(dir)) out.add(t);
  if (partly) for (const t of ix.partly.get(path) || []) out.add(t);
  return out;
}
// The tags a highlight or note carries: those of what it is on (its document, and the heading it is under), and those
// of the groups it was put in itself.
function noteTags(n) {
  const ix = tagIndex(), out = docTags(n.doc);
  for (const t of ix.noteIds.get(n.id) || []) out.add(t);
  if (n.heading) for (const t of ix.heads.get(n.doc + '#' + n.heading) || []) out.add(t);
  return out;
}
const hasTag = (set, wanted) => [...wanted].some((t) => set.has(t));
// The highlights and notes carrying a tag that can be shown: not those in a locked folder, nor on what is gone.
const taggedNotes = (tags) => notes.filter((n) => docOf(n.doc) && !gateOf(n.doc) && hasTag(noteTags(n), tags));
// What "#name" typed in the find box asks for, maybe with words after it: the tags it names (the group of that name,
// or, while it is being typed, those whose names start so), and the words that narrow what carries them.
function tagQuery(q) {
  const m = /^#+([^\s#]*)\s*(.*)$/.exec(q);
  if (!m) return null;
  const name = m[1], all = tagsShown().map((g) => g.tag.toLowerCase()), same = all.filter((t) => t === name);
  return { name, words: m[2].trim(), tags: new Set(same.length ? same : name ? all.filter((t) => t.startsWith(name)) : []) };
}
// Look for what carries a tag, from a group's line.
function findTagged(tag) {
  findBox.value = '#' + tag;
  findBox.dispatchEvent(new Event('input'));
  if (seekOn()) return openSeek();   // the box is in the search
  setSideOpen(true);   // the box is in the sidebar (on a phone, a drawer)
  if (phone.matches && !document.body.classList.contains('m-side')) drawer('side');
}
const pickBar = el('div'), pickCount = el('span'), pickName = el('input'), pickSave = el('button', 'main', 'save'), pickStop = el('button', '', 'cancel');
pickBar.id = 'pickBar';
pickBar.hidden = true;
pickName.placeholder = 'name';
pickName.setAttribute('aria-label', 'Name of the tag');
pickName.maxLength = 40;
// The groups there are already are offered under the name, as marks to press: five, the most recently made or added
// to first; once something is typed, the five whose names have it in them (those that begin with it first). Pressing
// one writes its name, so what is picked joins that group. (The reader's own list, a browser's being hard to count on, on a phone least of all.)
pickName.autocomplete = 'off';
const pickHints = el('div', 'tags');
function paintHints() {
  const typed = pickName.value.replace(/^#+/, '').trim().replace(/\s+/g, '-').toLowerCase();
  const has = [...recentGroups(), ...(favGroup() ? [] : [{ tag: FAV, items: [] }])].filter((g) => g.tag.toLowerCase().includes(typed));   // #fav is always offered
  const list = [...has.filter((g) => g.tag.toLowerCase().startsWith(typed)), ...has.filter((g) => !g.tag.toLowerCase().startsWith(typed))].slice(0, 5);
  pickHints.replaceChildren(...list.map((g) => {
    const same = g.tag.toLowerCase() === typed, b = el('button', 'tag', '#' + g.tag);
    b.type = 'button';
    b.append(el('small', '', ' ' + g.items.length));
    b.setAttribute('aria-pressed', same);
    b.title = same ? 'What is picked goes under this tag' : 'Put under this tag: writes its name';
    b.onclick = () => { pickName.value = g.tag; paintHints(); pickName.focus(); };
    return b;
  }));
  pickHints.hidden = !list.length;
  const joins = groups.find((g) => g.tag.toLowerCase() === typed);
  pickSave.textContent = joins ? 'add to it' : 'save';
  paintCount();
}
// What the bar says before the name: how many are picked, and where they go (a collection, a tag there is, a new one).
function paintCount() {
  const n = pick.items.length, typed = tagName(pickName.value).toLowerCase(), joins = !pick.into && typed && groups.some((g) => g.tag.toLowerCase() === typed);
  pickCount.textContent = pick.into ? (n ? `${n} picked · into “${collName(pick.into)}”` : `${pick.sel ? 'Tap' : 'Press + on'} what goes into “${collName(pick.into)}”`)
    : pick.tag ? (n ? `${n} picked · under #${pick.tag}` : `${pick.sel ? 'Tap' : 'Press + on'} what goes under #${pick.tag}`)
    : pick.sel ? (n ? `${n} selected` : 'Tap what to select; press and hold for a folder')
    : joins ? (n ? `${n} picked · under` : 'Press + on what goes under') : n ? `${n} picked · save as` : 'Press + on what belongs together · save as';
}
pickName.addEventListener('input', paintHints);
// Most recently made or added to, first. (A group from before this was kept has no time: those follow, the last made first.)
const recentGroups = () => groups.map((g, i) => [g, i]).sort(([a, i], [b, j]) => (b.ts || 0) - (a.ts || 0) || j - i).map(([g]) => g);
const pickHash = el('b', '', '#');
pickHash.id = 'pickHash';
const pickInto = el('button', '', 'add to a collection…'), pickKeep = el('button', '', 'keep on this device'), pickDrop = el('button', '', 'remove from this device');
pickKeep.type = pickDrop.type = 'button';
pickKeep.title = 'Keep every file and folder picked on this device';
pickDrop.title = 'Remove the copies of every file and folder picked from this device (they stay on the hub)';
pickKeep.onclick = () => { if (pick.items.length) keepPicked(true); };
pickDrop.onclick = () => { if (pick.items.length) keepPicked(false); };
pickInto.type = 'button';
pickInto.title = 'Put what is picked in a collection instead';
pickInto.onclick = () => { if (!pick.items.length) return; chooseCollection(pick.items.map((it) => it.target), () => endPick()); };
const pickAside = el('button', '', 'put away');
pickAside.type = 'button';
pickAside.title = 'Take everything picked out of the lists on this device, for a while (the hub keeps it; "Put away" in the settings brings it back)';
pickAside.onclick = () => { if (!pick.items.length) return; putAside(pick.items.map((it) => { const k = targetKind(it.target), p = targetPath(it.target); return k === 'folder' ? p + '/' : k === 'file' ? p : ''; }).filter(Boolean)); endPick(); };
// The bar is kept small (12 November 2026; it was nine controls in a panel a few fingers wide): what it is doing and
// "cancel" on one line, the name and "save" (or "add to it") on the next, and the rest of what can be done with what is
// picked behind "more…", offered once something is.
const pickMore = el('div', 'pickMore'), pickMoreBtn = el('button', 'qlink', 'more…'), pickTop = el('div', 'pickTop');
pickMore.hidden = true;
pickMoreBtn.type = 'button';
pickMoreBtn.title = 'What else can be done with what is picked: a collection, kept on this device or not, put away';
pickMoreBtn.onclick = () => { pickMore.hidden = !pickMore.hidden; pickMoreBtn.setAttribute('aria-expanded', !pickMore.hidden); };
pickMore.append(pickInto, pickKeep, pickDrop, pickAside);
pickTop.append(pickCount, pickStop);
// Selecting (a phone): the bar is a sheet at the foot of the screen with four things to do with what is selected, Tag,
// Collection, Keep and More (the line's own menu while one thing is selected; for several, the copies removed or put
// away). Adding to a tag or a collection there is, it is the one button, "add to it".
const selActs = el('div', 'selActs'), selTag = el('button', 'main', 'Tag'), selColl = el('button', '', 'Collection'), selKeep = el('button', '', 'Keep'), selMore = el('button', '', 'More');
for (const b of [selTag, selColl, selKeep, selMore]) b.type = 'button';
selTag.title = 'Put what is selected under a tag';
selColl.title = 'Put what is selected in a collection';
selKeep.title = 'Keep every file and folder selected on this device';
selMore.title = 'What else can be done with what is selected';
selTag.onclick = () => { if (pick.items.length) askTagMany(selTag.getBoundingClientRect()); };
selColl.onclick = () => pickInto.onclick();
selKeep.onclick = async () => { if (!pick.items.length) return; const n = pick.items.length; selKeep.disabled = true; await keepPicked(true); endPick(); net.said = `Keeping ${n === 1 ? 'it' : `the ${n}`} on this device.`; renderNet(); setTimeout(() => { net.said = ''; renderNet(); }, 6000); };
selMore.onclick = () => {
  if (!pick.items.length) return;
  const then = (go) => go && (() => { go(); if (pick.on) endPick(); });
  // One thing: its own menu, as a long press used to open (found from its line, wherever that is on the page).
  const line = pick.items.length === 1 && [...document.querySelectorAll('.pickBtn')].find((b) => b.dataset.target === pick.items[0].target)?.closest(ITEM_TARGETS), it = line && itemOf(line);
  const own = it ? itemActions(it).filter(([label]) => !/^(Tag…|Add to a collection…|Keep on this device|Keep all of it on this device)$/.test(label)) : [];
  const acts = own.length ? own : [['Remove the copies from this device', () => keepPicked(false)], ['Put away on this device', () => pickAside.onclick()]];
  const r = pickBar.getBoundingClientRect();
  showMenu(acts.map(([label, go, ask, why]) => [label, then(go), ask, why]), r.right - 240, 8);
  itemMenu.style.top = Math.max(8, r.top - itemMenu.offsetHeight - 6) + 'px';   // over the bar, not on it
};
selActs.append(selTag, selColl, selKeep, selMore);
pickBar.append(pickTop, pickHash, pickName, pickSave, pickMoreBtn, selActs, pickHints, pickMore);
swipeDown(pickBar, () => endPick(), () => pick.sel);
treeEl.before(pickBar);
const groupBtn = el('button', 'ic', '#');
groupBtn.id = 'groupBtn';
groupBtn.title = 'Make a tag: pick items, then name it';
groupBtn.setAttribute('aria-label', groupBtn.title);
$('addBtn').before(groupBtn);
// One "+" where there were four buttons (a tag, files, a scan, a folder; 12 November 2026): it opens a short menu of
// them. The four stay in the page, out of sight, for what presses them from elsewhere. A voice memo (openMemo, the
// microphone button, built the same day on another branch) is the menu's fifth way in.
const newBtn = el('button', 'ic');
newBtn.id = 'newBtn';
newBtn.type = 'button';
newBtn.innerHTML = $('addBtn').innerHTML;
newBtn.title = 'Add: files, a scan, a voice memo, a folder, or a tag';
newBtn.setAttribute('aria-label', newBtn.title);
newBtn.setAttribute('aria-haspopup', 'menu');
newBtn.onclick = () => {
  const r = newBtn.getBoundingClientRect();
  showMenu([['Add files…', () => pickFiles()], ['Scan pages…', () => openScan()], ['Record a voice memo…', () => openMemo()], ['Upload a folder…', () => $('uploadBtn').click()], ['Make a tag…', () => startPick()]], r.left, r.bottom > innerHeight - 240 ? r.top - 210 : r.bottom + 4);
};
groupBtn.before(newBtn);
// What is in the collection, or under the tag, that is being added to (pick.into, pick.tag) already.
function pickedAlready(target) {
  if (pick.into) return !!collById(pick.into)?.items.some((x) => x.target === target);
  return !!pick.tag && !!groups.find((g) => g.tag === pick.tag)?.items.some((x) => x.target === target);
}
// A "+" while picking: ✓ once pressed (pressed again, it is let go). Adding to a tag or a collection there is, what is
// there already is ✓ from the start, paler, and a press leaves it there: taking out is on the tag's own page, asked
// twice (REVIEW.md 76, 77; 12 November 2026: these showed "+" like anything else, and adding them did nothing).
function paintPick(b) {
  const has = pickedAlready(b.dataset.target), inIt = has || pick.items.some((x) => x.target === b.dataset.target);
  const where = pick.into ? `“${collName(pick.into)}”` : pick.tag ? '#' + pick.tag : '';
  b.textContent = inIt ? '✓' : '+';
  b.classList.toggle('has', has);
  b.setAttribute('aria-pressed', inIt);
  if (has) b.setAttribute('aria-disabled', 'true'); else b.removeAttribute('aria-disabled');
  b.title = has ? `${pick.into ? 'In' : 'Under'} ${where} already${pick.tag ? ' (its page takes things out)' : ''}`
    : inIt ? `Picked for ${where || 'the tag being made'}. Press to let it go.` : where ? `Put ${pick.into ? 'in' : 'under'} ${where}` : 'Put under the tag being made';
  b.setAttribute('aria-label', b.title);
}
function paintPicks() {
  paintFav();
  const n = pick.items.length;
  paintCount();
  const fixed = !!(pick.into || pick.tag);   // where they go is known: no name is asked
  pickName.hidden = pickHash.hidden = fixed;
  if (fixed) { pickHints.hidden = true; pickSave.textContent = 'add to it'; }
  pickInto.hidden = fixed;
  pickSave.disabled = !n;
  pickBar.toggleAttribute('data-fixed', fixed);
  for (const b of [selTag, selColl, selKeep, selMore]) b.disabled = !n;
  pickMoreBtn.hidden = !n;
  if (!n) { pickMore.hidden = true; pickMoreBtn.setAttribute('aria-expanded', 'false'); }
  for (const b of document.querySelectorAll('.pickBtn')) paintPick(b);
}
function togglePick(item) {
  if (pickedAlready(item.target)) return;
  const at = pick.items.findIndex((x) => x.target === item.target);
  if (at >= 0) pick.items.splice(at, 1); else pick.items.push(item);
  paintPicks();
}
// The bar is where the list is, or in the search: brought into sight however the group was begun (the player's queue
// begins one from its own page, with the list put away, or the search closed).
// `here`: begun from a line (a long press): nothing is opened or moved, the bar comes up where the user is.
function startPick(items = [], into = null, tag = null, here = false) {
  pick.on = true;
  pick.sel = phone.matches || touch.matches;
  document.body.classList.toggle('selecting', pick.sel);
  pick.items = [...items];
  pick.into = into && collById(into) ? into : null;
  pick.tag = !pick.into && tag ? tag : null;
  pickBar.hidden = false;
  if (pick.sel) document.body.append(pickBar);   // a sheet at the foot of the screen, over whatever is open
  if (here) { /* where the user is */ }
  else if (seekOn()) { if (pick.sel) openSeek(); else if (seekEl.hidden) seekNotices.append(pickBar); }   // over the page (see openSeek)
  else { if (!state.sideOpen) { setSideOpen(true); save(); } if (phone.matches && !document.body.classList.contains('m-side')) drawer('side'); }
  pickName.value = '';
  paintHints();
  document.body.classList.add('picking');
  groupBtn.setAttribute('aria-pressed', 'true');
  paintRefs();
  paintPicks();
  watchItems();
  if (items.length && !pick.into && !pick.tag) pickName.focus();
}
function endPick() {
  pick.on = false;
  pick.items = [];
  pick.into = null;
  pick.tag = null;
  if (pick.sel) { pick.sel = false; document.body.classList.remove('selecting'); pickBar.style.transform = ''; if (seekOn()) seekNow.before(pickBar); else treeEl.before(pickBar); if (!itemMenu.hidden) closeItemMenu(); }
  pickBar.hidden = true;
  watchItems();
  document.body.classList.remove('picking');
  groupBtn.setAttribute('aria-pressed', 'false');
  paintFav();
  for (const b of document.querySelectorAll('.pickBtn')) b.remove();
}
function savePick() {
  if (pick.into) { const id = pick.into, n = putInCollection(id, pick.items.map((it) => it.target)); endPick(); if (!n) renderTree(); return; }
  const tag = pick.tag || pickName.value.replace(/^#+/, '').trim().replace(/\s+/g, '-');
  if (!tag) { pickName.focus(); return; }
  if (!pick.items.length) return;
  // A name already in use: the items join that group.
  const had = groups.find((g) => g.tag === tag);
  if (had) { for (const it of pick.items) if (!had.items.some((x) => x.target === it.target)) had.items.push(it); had.ts = Date.now(); }
  else groups.push({ tag, items: pick.items, ts: Date.now() });
  saveGroups();
  state.groupsOpen = [tag];   // listed this once, to see what was made
  save();
  endPick();
  renderTree();
  for (let i = 0; i < views.length; i++) if (docOf(state.panes[i]?.active)?.front) showDoc(i, null, true);   // the front page lists the groups
}
groupBtn.onclick = () => (pick.on ? endPick() : startPick());
const favBtn = el('button', '', '#' + FAV);
favBtn.id = 'favBtn';
favBtn.type = 'button';
$('send').before(favBtn);
// "#": what is being worked on (the highlight, or what is open) put under a tag of any name, typed, with the tags there
// are offered as it is typed, #fav first (askTag). The one button on the note box for tags: the "#fav" beside it was
// taken away (25 October 2026, asked); its element stays, hidden, for what it says while picking (paintFav).
favBtn.hidden = true;
const tagBtn = el('button', '', '#');
tagBtn.id = 'tagBtn';
tagBtn.type = 'button';
tagBtn.title = 'Put under a tag: type its name';
tagBtn.setAttribute('aria-label', tagBtn.title);
favBtn.after(tagBtn);
tagBtn.onclick = () => { if (!tagAsk.hidden) return closeTagAsk(); askTag(favItem(), tagBtn.getBoundingClientRect()); };
// The link button: a link to another highlight or note (or a document, or a web page) where the cursor is, chosen in
// the picker; the same as typing "//" (askLink).
const linkBtn = el('button');
linkBtn.id = 'linkBtn';
linkBtn.type = 'button';
linkBtn.innerHTML = REF_ICON;
linkBtn.title = 'Link to another highlight or note, a document or a web page (or type //)';
linkBtn.setAttribute('aria-label', linkBtn.title);
tagBtn.after(linkBtn);
linkBtn.onclick = () => { if (picker.shown) return picker.close(); askLink({ at: input.selectionStart ?? input.value.length, len: 0 }); };
// What "#fav" is pressed for: the highlight or note being worked on, or else the document that is open.
function favItem() {
  const n = hlNote(), path = activeDoc(), d = docOf(path);
  if (n) return { label: refLabel(n.text || n.quote) || 'note', target: `${encPath(n.doc)}#note:${n.id}` };
  return d ? { label: refLabel(isMedia(path) ? path.split('/').pop() : d.front ? config.title : d.title), target: encPath(path) } : null;
}
function paintFav() {
  const item = favItem(), inIt = !!item && !!favGroup()?.items.some((x) => x.target === item.target);
  favBtn.disabled = pick.on ? !pick.items.length : !item;
  favBtn.setAttribute('aria-pressed', !pick.on && inIt);
  favBtn.title = pick.on ? 'Put what is picked in #fav' : !item ? 'Open something to put it in #fav' : inIt ? 'In #fav. Press to take it out.' : hlNote() ? 'Put this highlight in #fav' : 'Put what is open in #fav';
  favBtn.setAttribute('aria-label', favBtn.title);
  tagBtn.hidden = pick.on;
  tagBtn.disabled = !item;
  tagBtn.title = !item ? 'Open something to put it under a tag' : hlNote() ? 'Put this highlight under a tag: type its name' : 'Put what is open under a tag: type its name';
  tagBtn.setAttribute('aria-label', tagBtn.title);
  paintIdle();   // picking keeps the note box open
}
favBtn.onclick = () => {
  if (pick.on) { pick.tag = null; pickName.value = FAV; savePick(); return; }   // while picking: what is picked goes in
  const item = favItem(), g = favGroup();
  if (!item) return;
  if (g?.items.some((x) => x.target === item.target)) { g.items = g.items.filter((x) => x.target !== item.target); if (!g.items.length) groups = groups.filter((x) => x !== g); }
  else if (g) { g.items.push(item); g.ts = Date.now(); }
  else groups.push({ tag: FAV, items: [item], ts: Date.now() });
  saveGroups();
  renderTree();
  for (let i = 0; i < views.length; i++) if (i !== state.active && docOf(state.panes[i]?.active)?.front) showDoc(i, null, true);   // a front page beside this one lists the groups
};
pickSave.onclick = savePick;
pickStop.onclick = endPick;
pickName.addEventListener('keydown', (e) => { if (e.key === 'Enter') savePick(); if (e.key === 'Escape') endPick(); });
// Every group on the main front page, the most recent first, under the latest searches and over the title: closed
// until pressed, like them. Pressing a group lists what is in it, there.
// A small picture for what a target names, before its name on a line under a tag (the file list, the search, the front
// page's #fav and Tags, a tag's page; 25 October 2026, asked): a picture itself, a video's first frame, a PDF's first
// page or a book's cover, a folder's picture from inside, a sound file's artwork, a document's page drawn small
// (fileThumb); anything else (a note, a collection, a tag) the sign of its kind. Fetched when the line comes into sight, one at a time (coverSeen), as the file list's covers are;
// nothing of a locked folder.
function targetThumb(target) {
  const box = el('span', 'tthumb'), kind = targetKind(target), path = targetPath(target);
  const sign = (k) => { box.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true">${KIND_ICONS[k]}</svg>`; };
  const later = (find) => { box.fill = async () => { const got = await find(); if (!got || !box.isConnected) return; if (typeof got === 'string') { const i = el('img'); i.alt = ''; i.onerror = () => i.remove(); i.src = got; box.replaceChildren(i); } else box.replaceChildren(got); }; coverSeen.observe(box); };
  if (kind === 'tag') { box.textContent = '#'; box.classList.add('hash'); return box; }
  if (kind === 'collection') { sign('coll'); later(() => collCoverUrl(collIdOf(target))); return box; }
  if (kind === 'note') { sign('notes'); return box; }
  const book = !docOf(path) && bookSet.has(path);
  if (kind === 'folder' || book) {
    sign(book ? 'docs' : 'mixed');
    if (!gateOf(frontOf(path)) && !gateOf(path + '/x')) later(book ? async () => (await coverUrl(path)) || fileThumb(path) : () => folderThumb(path));
    return box;
  }
  const d = docOf(path);
  if (!d || gateOf(path)) { sign('docs'); return box; }
  const own = async () => { const u = await fileThumb(path); return u ? thumbImg(path, u) : null; };   // its own, else its folder's picture
  if (thumbOff(path)) sign(isImage(path) ? 'pics' : isVideo(path) ? 'video' : isAudio(path) ? 'audio' : 'docs');
  else if (isImage(path)) { sign('pics'); later(() => pictureSrc(path)); }
  else if (isVideo(path) && playable(path)) box.replaceChildren(videoThumb(path));
  else if (isPdf(path)) { sign('docs'); later(async () => (await coverUrl(path)) || own()); }
  else {
    sign(isAudio(path) ? 'audio' : isVideo(path) ? 'video' : /\.(md|markdown|txt)$/i.test(path) ? 'notes' : isHtml(path) ? 'docs' : 'code');
    later(own);
  }
  return box;
}
// The buttons on a line of what is under a tag, in the file list, the search and the front page's #fav: for a file,
// kept on this device or not (○ ●, as in the file list: pressed, it keeps a copy or removes it); for anything, → (open
// on the right). Nothing there takes it out from under the tag, which is too easily pressed by mistake: that is on the
// tag's own page, asked twice (tagBody), and last in the item's menu, asked twice too (REVIEW.md 76, 77).
function tagLineButtons(item, redraw) {
  const out = [], path = fileTarget(item.target);
  if (path) { const st = keepMark(path, redraw); if (st) out.push(st); }
  out.push(rightBtn(() => openRef(item.target, true)));
  return out;
}
// The path of the file a target names, if it names a whole file there is ('' for anything else, or a file in a locked folder).
function fileTarget(target) {
  const path = targetKind(target) === 'file' ? targetPath(target) : '', d = path ? docOf(path) : null;
  return d && !d.gallery && !gateOf(path) ? path : '';
}
// Take what a target names out from under a tag. The tag itself stays, empty, when it is done from the tag's own page
// (`keep`); anywhere else a tag left with nothing under it goes.
function untag(tag, target, keep = false) {
  const g = groups.find((x) => x.tag === tag);
  if (!g) return;
  g.items = g.items.filter((x) => x.target !== target);
  if (!g.items.length && !keep) groups = groups.filter((x) => x !== g);
  saveGroups();
}
// Put items under a tag, made if there is none of that name. Each once.
function addToTag(tag, items) {
  const g = groups.find((x) => x.tag === tag);
  if (g) { for (const it of items) if (!g.items.some((x) => x.target === it.target)) g.items.push(it); g.ts = Date.now(); }
  else groups.push({ tag, items: [...items], ts: Date.now() });
  saveGroups();
  renderTree();
}
// A name typed for a tag, as tags are kept: no # before it, a dash for each run of spaces.
const tagName = (s) => s.replace(/^#+/, '').trim().replace(/\s+/g, '-').slice(0, 40);

// ---- a tag's own page ----------------------------------------------------------------------------------------------
// Each tag has a page (25 October 2026; REVIEW.md 77), at a made-up path as a collection's is: what is under it, one
// line each, latest first, with download, kept here or not, open on the right, and "remove…" (asked twice; the tag
// stays, even empty); under them "add things…" (picking, straight into this tag), "rename…" and "delete tag".
const tagPath = (tag) => 'tag:' + encodeURIComponent(tag) + '/';
const isTagPath = (p) => typeof p === 'string' && p.startsWith('tag:') && p.endsWith('/');
const tagOfPath = (p) => { try { return decodeURIComponent(p.slice(4, -1)); } catch { return ''; } };
function registerTags() {
  for (const k of [...docMap.keys()]) if (isTagPath(k)) docMap.delete(k);
  for (const g of tagsShown()) docMap.set(tagPath(g.tag), { path: tagPath(g.tag), title: '#' + g.tag, gallery: 'tag', side: false, front: false });   // hub.json's and those files give (fileTagged)
}
// A tag's page that is open is drawn again when the tags change; one whose tag is gone goes back to the front page.
function refreshTagPages() {
  for (let i = 0; i < views.length; i++) {
    const p = state.panes[i]?.active;
    if (!isTagPath(p)) continue;
    if (docOf(p)) showDoc(i, null, true);
    else if (config.front && docOf(config.front)) openDoc(config.front, { pane: i });
  }
}
function tagBody(article, pane, tag) {
  const t = tagsShown().find((x) => x.tag === tag), g = t ? t.group || t : null;   // a tag only files give has no group (fileTagged)
  if (!g) { article.append(el('p', 'say', 'This tag is gone.')); return; }
  const sortKey = 'tag:' + g.tag, rule = sortFor(sortKey);
  const shown = sortTagItems(g.items.filter((item) => { try { return !gateOf(decodeURIComponent(item.target.split('#')[0])); } catch { return true; } }), rule, g.items);
  const files = t.files.length ? ` ${t.files.length === 1 ? 'One more is' : `${t.files.length} more are`} tagged so in the file itself (its front matter), listed after them: it keeps the tag while the file does.` : '';
  article.append(el('p', 'sub', !g.items.length && !t.files.length ? 'Nothing under it yet. “+ Add…” puts things under it by name, from the lists, or as files from this device; “#” on the note box, or “Tag…” in any item’s menu, puts one thing there.'
    : !g.items.length ? `${t.files.length} tagged so in ${t.files.length === 1 ? 'the file itself' : 'the files themselves'} (their front matter): they keep the tag while the files do. “+ Add…” puts more under it.`
    : `${g.items.length} under it${shown.length < g.items.length ? ` (${g.items.length - shown.length} in locked folders, not named)` : ''}, ${rule.by === 'added' && rule.desc ? 'the latest put here first' : 'in the order chosen below'}.${files}`));
  // "+ Add…" first, where it is seen at once, as on a collection's page (askAddTag).
  article.append(tagAddBtn(g.tag, 'collAddB', '+ Add\u2026'));
  // Their order, and the button that turns it round: kept for this tag on this device.
  if (shown.length > 1) { const bar = el('div', 'listBar'); bar.append(sortSelect(sortKey, () => showDoc(pane, null, true), ['added', 'name', 'kind', 'opened'])); article.append(bar); }
  const list = el('div', 'listing tagList');
  for (const item of shown) {
    const row = el('div', 'item'), kind = targetKind(item.target), path = fileTarget(item.target);
    row.tabIndex = 0;
    row.setAttribute('role', 'button');
    Object.assign(row.dataset, { target: item.target, label: item.label || '', tag: g.tag });
    const name = el('span', 'nm', shownLabel(item));
    const parent = targetPath(item.target).split('/').slice(0, -1).join(' / ');
    const where = kind === 'folder' ? (parent ? 'folder in ' + parent : 'folder') : kind === 'file' ? parent || 'top level' : kind === 'heading' ? 'a heading' : kind === 'note' ? 'a note' : kind;
    row.append(targetThumb(item.target), name, el('small', 'where', where));
    if (!targetThere(item.target)) row.classList.add('gone');
    if (path && !isPending(path)) row.append(dlLink(path));
    if (path) { const st = keepMark(path, () => showDoc(pane, null, true)); if (st) row.append(st); }
    row.append(rightBtn(() => openRef(item.target, true)));
    const out = el('button', 'qlink untag', 'remove…');
    out.type = 'button';
    out.title = `Take this out from under #${g.tag} (nothing is removed from the hub)`;
    out.onclick = (e) => {
      e.stopPropagation();
      if (out.dataset.sure !== '1') { out.dataset.sure = '1'; out.textContent = `remove from #${g.tag}?`; out.classList.add('sure'); return; }
      untag(g.tag, item.target, true);
    };
    row.addEventListener('pointerleave', () => { if (out.dataset.sure === '1') { out.dataset.sure = ''; out.textContent = 'remove…'; out.classList.remove('sure'); } });
    row.append(out);
    row.onclick = (e) => openRef(item.target, e.metaKey || e.ctrlKey || e.altKey);
    list.append(row);
  }
  for (const p of t.files) {
    // A file tagged so in its own front matter: as a line above, but with nothing to take out.
    const row = el('div', 'item from-file'), target = encPath(p);
    row.tabIndex = 0;
    row.setAttribute('role', 'button');
    Object.assign(row.dataset, { target, label: '' });
    const parent = p.split('/').slice(0, -1).join(' / ');
    row.append(targetThumb(target), el('span', 'nm', titleOf(docOf(p))), el('small', 'where', (parent || 'top level') + ' · tagged in the file'));
    if (!isPending(p)) row.append(dlLink(p));
    const st = keepMark(p, () => showDoc(pane, null, true));
    if (st) row.append(st);
    row.append(rightBtn(() => openRef(p, true)));
    row.onclick = (e) => openRef(p, e.metaKey || e.ctrlKey || e.altKey);
    list.append(row);
  }
  if (shown.length || t.files.length) article.append(list);
  const foot = el('div', 'group-foot');
  const carry = taggedNotes(new Set([g.tag.toLowerCase()])).length;
  if (carry) {
    const find = el('button', 'qlink', `${carry} ${carry === 1 ? 'highlight or note carries' : 'highlights and notes carry'} #${g.tag}`);
    find.onclick = () => findTagged(g.tag);
    foot.append(find);
  }
  const plays = g.items.map((x) => fileTarget(x.target)).filter((p) => p && (isAudio(p) || isVideo(p)));
  if (plays.length) {
    const play = el('button', 'qlink', 'add to the queue');
    play.onclick = () => { enqueue(plays); saveQueue(); renderPlayers(); };
    foot.append(play);
  }
  if (foot.children.length) article.append(foot);
}
// Picking, straight into a tag: what is pressed + on goes under it when "add to it" is pressed. As into a collection,
// its name is not asked again and what is under it already is marked (paintPick; 12 November 2026).
function startPickInto(tag) {
  startPick([], null, tag);
}
function tagActs(tag, pane) {
  const g = groups.find((x) => x.tag === tag);
  const add = el('button', '', 'add things…'), rename = el('button', '', 'rename…'), drop = el('button', '', 'delete tag');
  add.title = `Press + on files, folders, headings, notes or collections anywhere in the reader; they go under #${tag}`;
  add.onclick = () => startPickInto(tag);
  // Everything under it kept on this device (or the copies removed), as on its chip's menu and its list in the nav.
  const act = tagKeepAct(tag), keep = act && el('button', '', act[0].toLowerCase());
  if (keep) keep.onclick = () => { if (act[2] && keep.dataset.sure !== '1') { keep.dataset.sure = '1'; keep.textContent = 'really remove the copies?'; return; } act[1](); };
  const keeps = keep ? [keep] : [];
  // A tag only files give (fileTagged): things can be put under it as well, which makes it one of hub.json's; it is
  // not renamed or deleted here, since the files would still say it.
  if (!g) return tagsShown().some((x) => x.tag === tag) ? [add, ...keeps] : [];
  rename.onclick = () => showGate(`Rename #${tag}`, (card) => {
    const [w, name] = field('Its name'), go = el('button', 'main', 'Rename');
    name.value = tag;
    go.onclick = () => { renameTag(tag, name.value); closeGate(); };
    onEnter(name, () => go.click());
    card.append(w, go);
  }, true);
  drop.title = 'Take this tag away. Nothing under it is removed from the hub.';
  drop.onclick = () => {
    if (drop.textContent === 'delete tag') return (drop.textContent = 'really delete? (nothing under it is removed)');
    groups = groups.filter((x) => x.tag !== tag);
    saveGroups();
    renderTree();
  };
  return [add, ...keeps, rename, drop];
}
// A new name for a tag: what is under it keeps it; a name in use already joins the two. Its page, where open, follows.
// The highlights and notes that carry "#old" in their words keep it (they are the user's own writing).
function renameTag(tag, typed) {
  const name = tagName(typed), g = groups.find((x) => x.tag === tag);
  if (!g || !name || name === tag) return;
  const into = groups.find((x) => x !== g && x.tag.toLowerCase() === name.toLowerCase());
  if (into) { for (const it of g.items) if (!into.items.some((x) => x.target === it.target)) into.items.push(it); into.ts = Date.now(); groups = groups.filter((x) => x !== g); }
  else { g.tag = name; g.ts = Date.now(); }
  const was = tagPath(tag), now = tagPath(into ? into.tag : name);
  for (const p of state.panes) { p.tabs = p.tabs.map((t) => (t === was ? now : t)); if (p.active === was) p.active = now; }
  if (state.groupsOpen?.includes(tag)) state.groupsOpen = [into ? into.tag : name];
  save();
  saveGroups();
  views.forEach((_, i) => renderTabs(i));
  renderTree();
}

// ---- # on a document: a tag typed, the ones there are offered as it is typed ------------------------------------
// The "#" beside #fav on the note box, and "Tag…" in any item's menu: a box to type a tag's name in, under it the
// tags there are (the most recently used first; once something is typed, those with it in their name, those that
// begin with it first), and a new one of the name typed. Enter, or a press, puts the item under it; ↑ ↓ choose. What
// it is under already is said, and is not taken out from here (that is on the tag's page).
const tagAsk = el('div');
tagAsk.id = 'tagAsk';
swipeDown(tagAsk, () => closeTagAsk());
tagAsk.hidden = true;
tagAsk.setAttribute('role', 'dialog');
tagAsk.setAttribute('aria-label', 'Put under a tag');
document.body.append(tagAsk);
let menuAt = { x: 80, y: 80 };   // where the item menu was last shown: "Tag…" opens the box there
function closeTagAsk() { tagAsk.hidden = true; tagAsk.replaceChildren(); }
// The box itself, for a tag (askTag) or a collection (askAdd): a line of what it is for, a box to type in, the choices
// offered under it as it is typed (↑ ↓ to choose, Enter or a press to take one; the box stays, for one more), a line
// saying what was done or what is so already, and anything else at its foot. `cfg`: { what, label, sign, placeholder,
// offer(typed) → [{ text, small, in, … }], take(o) (returns what to say), said() (the line when nothing was just
// done), foot }. Beside what opened it: above it when that is low on the screen (the note box), under it otherwise.
function openAsk(cfg, at = null) {
  const input = el('input'), list = el('div', 'tagSugs'), said = el('div', 'tagSaid'), head = el('div', 'tagHead');
  input.placeholder = cfg.placeholder;
  input.setAttribute('aria-label', cfg.label);
  input.autocomplete = 'off';
  input.maxLength = 80;
  head.append(el('b', '', cfg.sign), input);
  let sel = -1, opts = [];
  const draw = (just) => {
    opts = cfg.offer(input.value.trim());
    if (input.value.trim() && sel < 0 && opts.length) sel = 0;
    sel = Math.min(sel, opts.length - 1);
    list.replaceChildren(...opts.map((o, i) => {
      const b = el('button', 'tagSug' + (o.in ? ' in' : ''), o.text);
      b.type = 'button';
      b.setAttribute('role', 'option');
      b.setAttribute('aria-selected', i === sel);
      if (o.small) b.append(el('small', '', o.small));
      b.onmousedown = (e) => e.preventDefault();   // the box keeps the cursor
      b.onclick = () => take(o);
      return b;
    }));
    said.replaceChildren(...(just ? [el('b', '', just + ' ')] : []), ...cfg.said());
  };
  const take = (o) => {
    if (!o) return;
    if (o.in) { said.textContent = o.inSays || 'There already.'; return; }
    const just = cfg.take(o);
    input.value = '';
    sel = -1;
    draw(just);
    input.focus();
  };
  input.oninput = () => { sel = -1; draw(); };
  input.onkeydown = (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); sel = (sel + (e.key === 'ArrowDown' ? 1 : -1) + opts.length) % Math.max(1, opts.length); draw(); }
    else if (e.key === 'Enter') { e.preventDefault(); if (sel >= 0) take(opts[sel]); }
    else if (e.key === 'Escape') { e.preventDefault(); closeTagAsk(); }
  };
  const x = el('button', 'x', '×');
  x.type = 'button';
  x.title = 'Close';
  x.setAttribute('aria-label', x.title);
  x.onclick = closeTagAsk;
  head.append(x);
  tagAsk.setAttribute('aria-label', cfg.label);
  tagAsk.replaceChildren(el('div', 'tagWhat', cfg.what), head, list, said, ...(cfg.foot || []));
  tagAsk.hidden = false;
  draw();
  const r = at || { left: menuAt.x, right: menuAt.x, top: menuAt.y, bottom: menuAt.y }, w = tagAsk.offsetWidth, h = tagAsk.offsetHeight;
  tagAsk.style.left = Math.max(8, Math.min(r.left, innerWidth - w - 8)) + 'px';
  tagAsk.style.top = (r.top > innerHeight / 2 ? Math.max(8, r.top - h - 6) : Math.min(innerHeight - h - 8, r.bottom + 6)) + 'px';
  input.focus();
}
function askTag(item, at = null) {
  if (!item) return;
  const inTag = (g) => g.items.some((x) => x.target === item.target);
  openAsk({
    what: 'Tag: ' + (item.label || targetLabel(item.target)), label: 'Tag name', sign: '#', placeholder: 'tag name',
    offer: (raw) => {
      const typed = tagName(raw), low = typed.toLowerCase();
      const fav = favGroup() || { tag: FAV, items: [] }, has = [fav, ...recentGroups().filter((g) => g !== fav)].filter((g) => g.tag.toLowerCase().includes(low));   // #fav first, always offered
      const out = [...has.filter((g) => g.tag.toLowerCase().startsWith(low)), ...has.filter((g) => !g.tag.toLowerCase().startsWith(low))].slice(0, 8)
        .map((g) => ({ tag: g.tag, text: '#' + g.tag, small: inTag(g) ? 'under it already' : String(g.items.length), in: inTag(g), inSays: `Under #${g.tag} already.` }));
      if (typed && !out.some((o) => o.tag.toLowerCase() === low)) out.push({ tag: typed, text: '#' + typed, small: 'new tag' });
      return out;
    },
    take: (o) => { addToTag(o.tag, [item]); return `Put under #${o.tag}.`; },
    said: () => {
      const now = groups.filter(inTag);
      return now.length ? ['Under ', ...now.flatMap((g, i) => { const a = el('button', 'qlink', '#' + g.tag); a.title = `#${g.tag}'s page`; a.onclick = () => { closeTagAsk(); openDoc(tagPath(g.tag)); }; return i ? [' ', a] : [a]; })] : ['Under no tag yet.'];
    },
  }, at);
}
// "Tag" on the bar of what is selected: the same box, for all of them at once. A tag chosen, they go under it and the
// selecting ends.
function askTagMany(at = null) {
  const items = [...pick.items], n = items.length;
  if (!n) return;
  openAsk({
    what: n === 1 ? 'Tag: ' + (items[0].label || targetLabel(items[0].target)) : `Tag the ${n} selected`, label: 'Tag name', sign: '#', placeholder: 'tag name',
    offer: (raw) => {
      const typed = tagName(raw), low = typed.toLowerCase();
      const fav = favGroup() || { tag: FAV, items: [] }, has = [fav, ...recentGroups().filter((g) => g !== fav)].filter((g) => g.tag.toLowerCase().includes(low));
      const out = [...has.filter((g) => g.tag.toLowerCase().startsWith(low)), ...has.filter((g) => !g.tag.toLowerCase().startsWith(low))].slice(0, 8).map((g) => ({ tag: g.tag, text: '#' + g.tag, small: String(g.items.length) }));
      if (typed && !out.some((o) => o.tag.toLowerCase() === low)) out.push({ tag: typed, text: '#' + typed, small: 'new tag' });
      return out;
    },
    take: (o) => { addToTag(o.tag, items); endPick(); setTimeout(closeTagAsk, 0); net.said = `${n === 1 ? 'Put' : `${n} put`} under #${o.tag}.`; renderNet(); setTimeout(() => { net.said = ''; renderNet(); }, 6000); return ''; },
    said: () => [],
  }, at);
}
// "+ Add…" on a collection's page: type the name of a file, a folder, a book, a tag or another collection; what has it
// in its name is offered as it is typed (those beginning with it first; with nothing typed, what was opened lately),
// and a press or Enter puts it in. "pick from the lists…" at its foot is the other way: + on things anywhere.
function askAdd(id, at = null) {
  const c = collById(id);
  if (!c) return;
  const inIt = (target) => c.items.some((x) => x.target === target);
  const pick = el('button', 'qlink', 'or pick from the lists…');
  pick.title = 'Press + on files, folders, headings, notes or tags anywhere in the reader; they go in here';
  pick.onclick = () => { closeTagAsk(); startPick([], id); };
  openAsk({
    what: `Add to “${c.name}”`, label: 'Find what to add', sign: '+', placeholder: 'a file, folder, tag or collection',
    offer: (typed) => addables(typed, id).map((o) => ({ ...o, text: o.label, small: inIt(o.target) ? 'in it already' : o.where, in: inIt(o.target), inSays: `“${o.label}” is in it already.` })),
    take: (o) => { putInCollection(id, [o.target]); return `Added “${o.label}”.`; },
    said: () => [`${c.items.length} in it.`],
    foot: [pick],
  }, at);
}
// The same for a tag (12 November 2026: a tag had only the picking, so "add" under a tag did not do what "+ Add…" on a
// collection does): type the name of a file, a folder, a book or a collection, and a press or Enter puts it under the
// tag at once. At its foot the two other ways: + on things anywhere (startPickInto), and files from this device, which
// go to the inbox with the tag on them (pickFiles, the dialog's "Tags").
function askAddTag(tag, at = null) {
  const under = () => groups.find((g) => g.tag === tag)?.items || [], inIt = (target) => under().some((x) => x.target === target);
  const pickB = el('button', 'qlink', 'pick from the lists…'), up = el('button', 'qlink', 'files from this device…');
  pickB.title = `Press + on files, folders, headings, notes or collections anywhere in the reader; they go under #${tag}`;
  pickB.onclick = () => { closeTagAsk(); startPickInto(tag); };
  up.title = `Choose files on this device: they are added to the inbox and put under #${tag}`;
  up.onclick = () => { closeTagAsk(); pickFiles([tag]); };
  openAsk({
    what: `Add under #${tag}`, label: 'Find what to add', sign: '+', placeholder: 'a file, folder, book or collection',
    offer: (typed) => addables(typed, null, false).map((o) => ({ ...o, text: o.label, small: inIt(o.target) ? 'under it already' : o.where, in: inIt(o.target), inSays: `“${o.label}” is under #${tag} already.` })),
    take: (o) => { addToTag(tag, [{ label: refLabel(o.label) + (o.kind === 'folder' ? '/' : ''), target: o.target }]); return `Put “${o.label}” under #${tag}.`; },
    said: () => [`${under().length} under it.`],
    foot: [(() => { const f = el('div', 'askFoot'); f.append(pickB, up); return f; })()],
  }, at);
}
// The "+ Add…" button of a tag, wherever it is (its page, its list in the nav, the front page's box).
function tagAddBtn(tag, cls, text) {
  const b = el('button', cls, text);
  b.type = 'button';
  b.title = `Add a file, a folder, a book or a collection under #${tag}: type its name, pick from the lists, or add files from this device`;
  b.onclick = (e) => { e.stopPropagation(); if (tagAsk.hidden) askAddTag(tag, b.getBoundingClientRect()); else closeTagAsk(); };
  return b;
}
// What may be added to a collection, by a name typed: [{ label, target, where, kind }], ten at most, those whose name
// begins with it first, then folders, collections, tags and files in that order. Nothing typed: what was opened lately.
function addables(typed, id, withTags = true) {
  const low = typed.toLowerCase(), out = [];
  const docLine = (d) => ({ kind: 'file', label: isBinary(d.path) || isMedia(d.path) ? showName(d.path) : titleOf(d) || showName(d.path), target: encPath(d.path), where: folderOf(d.path).replace(/\//g, ' / ') || 'top level' });
  if (!low) {
    for (const p of state.recent || []) { const d = docOf(p); if (d && !d.gallery && !d.front && !isBookPage(p) && !gateOf(p)) out.push(docLine(d)); if (out.length >= 6) break; }
    return out;
  }
  const named = (...names) => names.some((n) => n && n.toLowerCase().includes(low));
  const begins = (o) => o.label.replace(/^#/, '').toLowerCase().startsWith(low);
  for (const f of tally.keys()) {
    if (f.includes('.epub/') || gateOf(frontOf(f)) || !named(givenName(f), lineName(f))) continue;
    const book = /\.epub$/i.test(f), up = folderOf(f).replace(/\//g, ' / ');
    out.push({ kind: book ? 'book' : 'folder', label: book ? givenName(f).replace(/\.epub$/i, '') : lineName(f), target: encPath(f) + (book ? '' : '/'), where: (book ? 'book' : 'folder') + (up ? ' in ' + up : '') });
  }
  for (const x of collections) if (x.id !== id && named(x.name)) out.push({ kind: 'collection', label: x.name, target: 'collection:' + x.id, where: 'collection' });
  if (withTags) for (const g of recentGroups()) if (named(g.tag)) out.push({ kind: 'tag', label: '#' + g.tag, target: '#' + g.tag, where: `tag · ${g.items.length}` });
  let files = 0;
  for (const d of docs) {
    if (files >= 200) break;
    if (d.gallery || d.front || isFront(d.path) || isBookPage(d.path) || gateOf(d.path) || !named(titleOf(d), givenName(d.path))) continue;
    out.push(docLine(d));
    files++;
  }
  const order = { folder: 0, book: 1, collection: 2, tag: 3, file: 4 };
  return out.sort((a, b) => (begins(b) - begins(a)) || order[a.kind] - order[b.kind]).slice(0, 10);
}

// ---- a collection's page: what is in it, opened out where it is --------------------------------------------------
// (25 October 2026; REVIEW.md 78.) The collections in it, the ones it refers to, and its folders and books are lines
// that open out in place to what is inside them, at any depth (folders, books, files), without going to each one's
// gallery; "›" at a line's end opens its page. What is opened stays open while the page is drawn again, for this visit.
const accOpen = new Set();
function accLine(key, sign, name, count, go, fill) {
  const d = el('details', 'acc'), sum = el('summary'), body = el('div', 'accBody');
  sum.append(sign, el('span', 'nm', name));
  if (count) sum.append(el('small', '', count));
  if (go) {
    const b = el('button', 'accGo', '›');
    b.type = 'button';
    b.title = 'Open its page';
    b.setAttribute('aria-label', b.title);
    b.onclick = (e) => { e.preventDefault(); e.stopPropagation(); go(e); };
    sum.append(b);
  }
  d.append(sum, body);
  let filled = false;
  const show = () => { if (!filled) { filled = true; fill(body); } };
  d.ontoggle = () => { if (d.open) { accOpen.add(key); show(); } else accOpen.delete(key); };
  if (accOpen.has(key)) { d.open = true; show(); }
  return [d, sum];
}
const svgSign = (paths) => { const s = el('span', 'kind'); s.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`; return s; };
const byShown = (a, b) => givenName(a).localeCompare(givenName(b), undefined, { numeric: true, sensitivity: 'base' });
function accFolder(pane, f) {
  const t = tally.get(f), locked = !!gateOf(frontOf(f));
  const n = t ? t.files.filter((p) => !isFront(p)).length + t.books.size + t.kids.size : 0;
  const fsign = kindIcon(kindOf(f));
  if (!locked) coverInto(fsign, () => folderCoverUrl(f));   // its picture, where it has one; its sign otherwise
  const [d, sum] = accLine('f:' + f, fsign, lineName(f), locked ? 'locked' : n ? String(n) : '', (e) => { const page = pageOf(f); if (page) openDoc(page, { pane, side: aside(e) }); }, (body) => {
    if (locked) return body.append(el('p', 'sub', 'Locked: its page asks for the password.'));
    accInside(pane, body, f);
  });
  sum.dataset.folder = f;
  return d;
}
function accInside(pane, body, f) {
  const t = tally.get(f);
  if (t) {
    for (const k of [...t.kids].sort(byShown)) if (!/\.epub$/i.test(k) && (asideShown.on || !putAway(k + '/'))) body.append(accFolder(pane, k));
    for (const b of [...t.books].sort(byShown)) body.append(accBook(pane, b));
    for (const p of [...t.files].sort(byShown)) { const d = docOf(p); if (d && !isFront(p) && inView(d) && !gateOf(p)) body.append(accFile(pane, p)); }
  }
  if (!body.children.length) body.append(el('p', 'sub', 'Nothing in it.'));
}
// A keep mark that puts itself back, changed, once pressed (the page is not drawn again for it).
function liveKeep(p) {
  const st = keepMark(p, () => { const now = liveKeep(p); if (now) st.replaceWith(now); else st.remove(); });
  return st;
}
function accFile(pane, p) {
  const d = docOf(p), row = el('div', 'accFile');
  row.dataset.path = p;
  row.tabIndex = 0;
  row.setAttribute('role', 'button');
  row.title = p;
  row.append(el('span', 'nm', isBinary(p) || isMedia(p) ? showName(p) : titleOf(d) || showName(p)));
  const st = liveKeep(p);
  if (st) row.append(st);
  row.append(rightBtn(() => openDoc(p, { side: true })));
  row.onclick = (e) => pressFile(p, e);
  row.onkeydown = (e) => { if (e.key === 'Enter' && e.target === row) pressFile(p, e); };
  return row;
}
function accBook(pane, b) {
  const row = el('div', 'accFile'), open = (e) => { const pages = docs.filter((d) => inBook(b, d.path)), at = bookTarget({ book: b, pages }); if (at) openDoc(at, { pane, side: aside(e) }); };
  row.dataset.path = b;
  row.tabIndex = 0;
  row.setAttribute('role', 'button');
  row.append(el('span', 'nm', givenName(b).replace(/\.epub$/i, '')), el('small', '', 'book'), rightBtn(() => open({ altKey: true })));
  row.onclick = open;
  row.onkeydown = (e) => { if (e.key === 'Enter' && e.target === row) open(e); };
  return row;
}
function accColl(pane, c, seen) {
  const kids = collectionTree(collections).kids.get(c.id) || [], n = c.items.length + kids.length;
  const csign = svgSign(KIND_ICONS.coll);
  coverInto(csign, () => collCoverUrl(c.id));
  const [d, sum] = accLine('c:' + c.id, csign, c.name, n ? String(n) : '', (e) => openDoc(collPath(c.id), { pane, side: aside(e) }), (body) => collInside(pane, body, c.id, new Set([...seen, c.id]), false));
  sum.dataset.coll = c.id;
  return d;
}
// What a collection holds, as lines that open out. `top`: on its own page, where its documents are listed below, as a
// folder's are, rather than as lines here.
function collInside(pane, body, id, seen, top) {
  const c = collById(id);
  if (!c) return;
  for (const k of collectionTree(collections).kids.get(id) || []) if (!seen.has(k.id)) body.append(accColl(pane, k, seen));
  for (const it of c.items) {
    const kind = targetKind(it.target), path = targetPath(it.target);
    if (!targetThere(it.target)) continue;
    if (kind === 'collection') { const x = collById(collIdOf(it.target)); if (x && !seen.has(x.id)) { const line = accColl(pane, x, seen); line.querySelector('summary').title = 'In here as well'; body.append(line); } }
    else if (kind === 'folder' && (asideShown.on || !putAway(path + '/'))) body.append(accFolder(pane, path));
    else if (kind === 'file' && !docOf(path) && bookSet.has(path)) body.append(accBook(pane, path));
    else if (!top && kind === 'file' && docOf(path) && !docOf(path).gallery && (asideShown.on || !putAway(path))) body.append(accFile(pane, path));
    else if (!top && kind === 'tag') { const b = el('button', 'tag', it.target); b.dataset.chip = it.target.slice(1); b.onclick = () => openDoc(tagPath(it.target.slice(1))); body.append(b); }
  }
  if (!top && !body.children.length) body.append(el('p', 'sub', 'Nothing in it.'));
}
document.addEventListener('pointerdown', (e) => { if (!tagAsk.hidden && !tagAsk.contains(e.target) && e.target !== tagBtn) closeTagAsk(); }, true);
// A tag that is open (13 November 2026): its marks run on one line that is scrolled sideways, and what is under it is
// a list of its own beneath them, scrolled by itself, with its foot ("its page", "+ add…") held under the list. So
// there is one thing to scroll up and down, not a cloud of marks and then a list growing under it. Both are drawn
// again on every change (a line kept, a file added), so where each was scrolled to is put back (`tagScrolls`, by
// where it is and its tag; forgotten when another tag is pressed): otherwise keeping the tenth line would show the first.
// Only the list now drawn for a key is listened to: the one it replaced, emptied or taken out of the page, can still
// send a last "scroll" (back at 0) before the new one's place is put back, and that 0 would be what is put back.
const tagScrolls = new Map(), tagScrollNode = new Map();
function holdTagScroll(node, key, axis, first = null) {
  // Only the reader's own scrolling is kept: not what a list says as it is taken out of the page (emptied, it goes back
  // to its top and says so), nor what putting it back says when the list is not yet as long as it was. Either would
  // be kept as "the top", and the next drawing would start there (seen as a check that failed in some runs only).
  // And only the list that is there now answers for its place (the other thread's guard, kept with this one).
  tagScrollNode.set(key, node);
  let ready = false;
  node.addEventListener('scroll', () => { if (ready && tagScrollNode.get(key) === node && node.isConnected) tagScrolls.set(key, node[axis]); }, { passive: true });
  requestAnimationFrame(() => {
    if (!node.isConnected) return;
    if (tagScrolls.has(key)) node[axis] = tagScrolls.get(key); else first?.();
    requestAnimationFrame(() => { ready = true; });   // after the frame in which that scroll is reported
  });
}
// The mark pressed, brought into the line where it was out of it.
function showMark(bar, mark) {
  const a = bar.getBoundingClientRect(), b = mark.getBoundingClientRect();
  if (b.left < a.left || b.right > a.right) bar.scrollLeft += b.left - a.left - 8;
}
function forgetTagScrolls(where) { for (const k of [...tagScrolls.keys()]) if (k.startsWith(where + '|')) tagScrolls.delete(k); }
// The groups, at the top of the file list.
// `redraw` draws again what the marks are in: the file list, or the search when it is the way around (see drawNow).
function drawGroups(section, redraw = renderTree, subset = null) {
  const every = subset || tagsShown();
  if (subset === null) {
    // Only tags supplied exclusively by Focus Aid clips are tucked away. Shared and user-created tags stay general.
    const fromClips = (t) => !t.group && t.files.length > 0 && t.files.every((p) =>
      p.split('/').some((part) => /^focus[ -]aid[ -]clips$/i.test(part)));
    const clips = every.filter(fromClips), general = every.filter((t) => !fromClips(t));
    for (const [key, label, list] of [['tags', 'Tags', general], ['clips', 'Focus Aid clips tags', clips]]) {
      if (!list.length) continue;
      const host = section(' group'), fold = el('details', 'nav-tags');
      fold.open = !!state.navTagsOpen?.[key];
      fold.append(el('summary', '', label + ' (' + list.length + ')'));
      fold.ontoggle = () => { state.navTagsOpen = { ...state.navTagsOpen, [key]: fold.open }; save(); };
      host.append(fold);
      drawGroups(() => { const body = el('div', 'tag-section'); fold.append(body); return body; }, redraw, list);
    }
    return;
  }
  if (!every.length) return;
  // Every group is a small mark, #name and how many are in it, one after another on as many lines as they need.
  // What is in a group is listed only once its mark is pressed, under the marks; pressing it again, or another, puts the list away.
  // A tag that files give themselves (fileTagged) lists them after what was put under it, with no × (the file says so).
  const box = section(' group'), bar = el('div', 'tags'), open = state.groupsOpen || [];
  const where = redraw === renderTree ? 'nav' : 'seek';
  box.append(bar);
  for (const t of every) {
    const g = t.group || t, n = tagCount(t), on = open.includes(g.tag), mark = el('button', 'tag', '#' + g.tag);
    mark.append(el('small', '', ' ' + n));
    mark.dataset.chip = g.tag;   // its menu: its page, keep all of it on this device, … (itemOf)
    mark.setAttribute('aria-expanded', on);
    mark.title = on ? 'Put the list of what is under this tag away' : `List the ${n} under this tag`;
    mark.onclick = () => { forgetTagScrolls(where); state.groupsOpen = on ? [] : [g.tag]; save(); redraw(); };
    bar.append(mark);
    if (!on) continue;
    bar.classList.add('one-row');
    holdTagScroll(bar, `${where}|marks|${g.tag}`, 'scrollLeft', () => showMark(bar, mark));
    const kids = el('div', 'tag-items'), open1 = el('div', 'kids tag-open');
    kids.setAttribute('role', 'group');
    kids.setAttribute('aria-label', `What is under #${g.tag}`);
    holdTagScroll(kids, `${where}|items|${g.tag}`, 'scrollTop');
    for (const item of g.items) {
      // What is in a locked folder is not named while the folder is locked; it is still in the group.
      let inFolder = '';
      try { inFolder = decodeURIComponent(item.target.split('#')[0]); } catch { /* as it is */ }
      if (inFolder && gateOf(inFolder)) continue;
      const row = el('div', 'file');
      row.tabIndex = 0;
      row.setAttribute('role', 'button');
      row.title = shownLabel(item);
      // What it is, so that it can be picked into another tag, or referred to in a note, from here (paintRefs), and
      // what can be done with it is under ⋯ or a right click (itemOf).
      row.dataset.target = item.target;
      row.dataset.label = item.label || '';
      row.dataset.tag = g.tag;
      row.append(targetThumb(item.target), el('span', 'name', shownLabel(item)), ...tagLineButtons(item, redraw));
      row.onclick = (e) => openRef(item.target, e.metaKey || e.ctrlKey || e.altKey);
      kids.append(row);
    }
    for (const p of t.files) {
      // As the other lines are (pickable, its menu), but with no tag on it: it is not to be taken out (fileTagged).
      const row = el('div', 'file from-file'), target = encPath(p);
      row.tabIndex = 0;
      row.setAttribute('role', 'button');
      row.title = `${titleOf(docOf(p))}: tagged so in the file itself`;
      row.dataset.target = target;
      row.append(targetThumb(target), el('span', 'name', titleOf(docOf(p))), ...tagLineButtons({ target }, redraw));
      row.onclick = (e) => openRef(p, e.metaKey || e.ctrlKey || e.altKey);
      kids.append(row);
    }
    // What can be played goes to the queue in one press.
    const plays = g.items.map((x) => { try { return x.target.includes('#') ? '' : decodeURIComponent(x.target); } catch { return ''; } }).filter((p) => p && (isAudio(p) || isVideo(p)) && docOf(p));
    const foot = el('div', 'group-foot');
    // Its page (where things are taken out from under it), and picking straight into it.
    const page = el('button', 'qlink', 'its page'), more = tagAddBtn(g.tag, 'qlink', '+ add…');
    page.title = `#${g.tag}'s page: what is under it, to open, download, keep or take out`;
    page.onclick = () => { if (seekOn() && !seekEl.hidden) closeSeek(); openDoc(tagPath(g.tag)); };
    foot.append(page, more);
    // Everything under it kept on this device in one press (or the copies removed), as a folder's line offers.
    const keepIt = tagKeepAct(g.tag), h = tagHere(g.tag);
    if (h.busy) foot.append(el('small', 'from-files', `keeping… ${keeping.done} of ${keeping.total}`));
    else {
      if (h.all) foot.append(el('small', 'from-files', `all ${h.items.length} on this device`));
      if (keepIt) {
        const k = el('button', 'qlink keepTag', h.all ? 'remove the copies' : keepIt[0].toLowerCase());
        k.title = h.all ? `Remove from this device the copies of what is under #${g.tag} (it stays on the hub)` : `Copies of the ${h.missing.length} file${h.missing.length === 1 ? '' : 's'} under #${g.tag} not here yet, to read with the hub out of reach; each counts as kept once read back from this device`;
        k.onclick = () => { if (keepIt[2] && k.dataset.sure !== '1') { k.dataset.sure = '1'; k.textContent = 'really remove the copies?'; return; } keepIt[1](); };
        foot.append(k);
      }
    }
    // The highlights and notes that carry the tag are not listed here, among what was put in the group: the find box has them.
    const carry = taggedNotes(new Set([g.tag.toLowerCase()])).length;
    if (carry) {
      const find = el('button', 'qlink', `${carry} ${carry === 1 ? 'highlight or note carries' : 'highlights and notes carry'} #${g.tag}`);
      find.title = 'Find them: every highlight and note on what is under this tag, and those put under it themselves';
      find.onclick = () => findTagged(g.tag);
      foot.append(find);
    }
    if (plays.length) {
      const play = el('button', 'qlink', 'add to the queue');
      play.onclick = () => { enqueue(plays); saveQueue(); renderPlayers(); };
      foot.append(play);
    }
    // Deleting takes away what was put under it; a tag the files give themselves stays while they do.
    if (t.group) {
      // ("delete tag" was here too until 12 November 2026: it is on the tag's page and in its menu, and the list is narrow.)
    } else foot.append(el('small', 'from-files', 'tagged so in the files themselves'));
    if (!kids.children.length) kids.hidden = true;
    open1.append(kids, foot);
    box.append(open1);
  }
}

// "//" typed in the note box (not the "//" of a web address) asks for a link: the picker opens over the box, and what
// is chosen takes the place of the "//" (askLink). Typing on closes nothing: the picker has the cursor until it is done.
input.addEventListener('input', () => {
  const before = input.value.slice(0, input.selectionStart);
  if (/(^|[^:\/])\/\/$/.test(before)) askLink({ at: before.length - 2, len: 2 });
});
// A note's text is markdown, drawn as a document's is (marked, then cleaned: safeHtml's CLEAN), with the rules a note
// keeps of its own:
// * a line break stays where it was typed, and HTML typed in a note is shown as typed (`vector<int>`, `<b>`), not drawn;
// * a heading is a line that begins with one to six # and a space, # the largest (#### and smaller alike); a tag (#fav,
//   no space) is not one, nor a line under a line of --- or === (--- alone is a rule across);
// * a list nested with the note box's Tab (two spaces a step: markdownKeys), under `1.` as under `-`, is nested so;
// * code between ``` lines is coloured by the language named after them (```java), as a document's is (colourCode),
//   and a task box, [ ] or [x], is drawn as one;
// * a reference is a link (a document, a heading in one, a note: openRef; one on the web opens in a new tab), and a
//   picture (![words](path)) is shown, small: pressed, it opens in the gallery of the document's pictures (openGallery).
//   One on the web is a link, not fetched.
let noteMd = null;
const escHtml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
function noteMarked() {
  if (noteMd) return noteMd;
  noteMd = new marked.Marked({ gfm: true, breaks: true });
  noteMd.use({
    tokenizer: { lheading: () => undefined },
    renderer: {
      html: ({ text, block }) => (block ? '<p>' + escHtml(text.replace(/\n+$/, '')).replace(/\n/g, '<br>') + '</p>' : escHtml(text)),
      heading: ({ text, raw }) => (text.trim() ? false : '<p>' + escHtml(raw.trim()) + '</p>'),   // a # alone is a #
      checkbox: ({ checked }) => `<span class="box">${checked ? '☑' : '☐'}</span> `,
    },
  });
  return noteMd;
}
// The items of a list are given the indent markdown wants for their depth, the depth read from how far in each was
// typed: two spaces a step, as the note box's Tab makes them, would leave an item under `1.` out of it.
function noteLists(text) {
  let fence = null, open = null;   // the fence a block of code began with; how far in each list item open is
  return text.split('\n').map((line) => {
    const f = /^ {0,3}(`{3,}|~{3,})/.exec(line);
    if (fence) { if (f && f[1][0] === fence[0] && f[1].length >= fence.length) fence = null; return line; }
    if (f) { fence = f[1]; return line; }
    const m = /^([ \t]*)(?:[-*+]|\d{1,9}[.)])(?:[ \t]|$)/.exec(line);
    if (!m) { if (line.trim() && !/^[ \t]/.test(line)) open = null; return line; }   // a paragraph ends the list
    const w = m[1].replace(/\t/g, '    ').length;
    open ||= [];
    while (open.length && open[open.length - 1] >= w) open.pop();
    const depth = open.length;
    open.push(w);
    return '    '.repeat(depth) + line.slice(m[1].length);
  }).join('\n');
}
// What a note's text turns into (markdown, then DOMPurify) is kept per text: the notes are drawn again often, each note's
// text rarely changes, and the two are most of the cost of drawing a note. At most NOTE_HTML_MAX texts, the oldest let go.
const noteHtml = new Map(), NOTE_HTML_MAX = 600;
function noteTextHtml(text) {
  let html = noteHtml.get(text);
  if (html == null) {
    html = DOMPurify.sanitize(noteMarked().parse(noteLists(forMarkdown(text))), CLEAN);
    if (noteHtml.size >= NOTE_HTML_MAX) noteHtml.delete(noteHtml.keys().next().value);
  } else noteHtml.delete(text);
  noteHtml.set(text, html);
  return html;
}
function noteText(text, opts = {}) {
  const box = el('div', 'text'), made = document.createElement('template');
  made.innerHTML = noteTextHtml(text);
  // Pictures are put in place while still in the template, where nothing is fetched.
  for (const img of made.content.querySelectorAll('img')) img.replaceWith(notePicture(img.getAttribute('src') || '', img.getAttribute('alt') || '', opts));
  for (const h of made.content.querySelectorAll('h1, h2, h3, h4, h5, h6')) {
    const level = +h.tagName[1], d = el('div', 'nh nh' + Math.min(level, 4));
    d.setAttribute('role', 'heading');
    d.setAttribute('aria-level', String(level));
    d.append(...h.childNodes);
    h.replaceWith(d);
  }
  box.append(made.content);
  const chips = [];
  for (const a of box.querySelectorAll('a[href]')) {
    const target = a.getAttribute('href'), ann = annId(target);
    a.className = 'ref';
    if (ann) chips.push(linkChip(a, ann, box, opts));   // a link to an annotation: opened in place, or followed
    else if (/^[a-z][a-z\d+.-]*:/i.test(target)) { a.target = '_blank'; a.rel = 'noopener noreferrer'; a.onclick = (e) => e.stopPropagation(); }
    else {
      a.href = '#';
      a.onclick = (e) => { e.preventDefault(); e.stopPropagation(); openRef(target, e.metaKey || e.ctrlKey || e.altKey); };
    }
  }
  for (const paint of chips) paint?.();   // those left open, open again
  colourCode(box);
  return box;
}

// ---- links between annotations ------------------------------------------------------------------------------------
// The plan of 22 October 2026 (TODO.md, "Links between annotations, across documents"), built 10 November 2026. A note
// can point at any annotation, in this document or another, and the one pointed at knows it.
// * A link names the annotation by its id: [words](ann:<id>), so moving or renaming its document breaks nothing; those
//   written before as [words](path#note:<id>) are left as they are and read by their id the same way (js/links.js,
//   annId; the grammar is the engine's). A link to a note that was removed says so.
// * One display for both directions (linkCard): what a link in a note points at ("citations"), opened in place under
//   the note, and the notes that link to a note ("↩ linked from 2 notes", backLine), are drawn by the same function,
//   so they read alike: the highlighted words in their colour, the note in full, its document and heading, how many
//   replies, and "Go to it in … →". To read, not to edit. A card's own links open in turn inside it.
// * In the notes panel a link is its words, cut short, with ▸; pressed, it opens there, and the document and the rest
//   of the panel stay as they are. Several can be open; they close when the panel is drawn for another document.
//   Anywhere else a note's text is drawn (the front page's latest, an exported page), a link is followed when pressed.
// * Following a link (followLink) opens the other document in the same pane at the highlight, the note linked to
//   marked in the panel, and leaves "← back to <document>" over the page and over the panel: a list (back several
//   steps), for this visit only. Ctrl/⌘-click opens it beside instead, with nothing to go back from; on a phone, which
//   shows one document, a long press does as a press does.
// * Which notes link to which is the engine's `backlinks` over every note's text, worked out once per drawing of the
//   panel (backIndex). A note in a locked folder is neither shown in a card nor counted.
// Everything here reads the notes this device holds, so it works the same with the hub out of reach.
const way = new WayBack();
const openLinks = new Set(), openBack = new Set();   // the links, and the "linked from" lines, opened in the panel
let linksDoc = null;    // the document the panel was last drawn for: another one closes them
let linkedTo = null;    // the note a link was last followed to: marked in the panel
let backIdx = null;     // which notes link to which (the engine's backlinks), until the notes are drawn again
const backIndex = () => (backIdx ||= backlinksOf(notes));
const linkedFrom = (id) => (backIndex().get(id) || []).map((x) => notes.find((n) => n.id === x)).filter((n) => n && !gateOf(n.doc));
const docName = (path) => { const d = docOf(path); return !d ? path.split('/').pop() : d.front ? config.title : isMedia(path) ? showName(path) : titleOf(d); };
function repliesTo(id) {
  const byId = new Map(notes.map((n) => [n.id, n]));
  let count = 0;
  for (const n of notes) for (let r = n, i = 0; r?.replyTo && i < 50; r = byId.get(r.replyTo), i++) if (r.replyTo === id) { count++; break; }
  return count;
}
// The one display of an annotation where it is not at home: under a note that links to it, or under a note it links
// to. `at`: its place among what is open (a key: the note it is under, then each link opened on the way to it);
// `chain`: the notes on that way, the first the note of this panel it all hangs from, which is where back returns to.
function linkCard(id, { at = '', chain = [], back = false } = {}) {
  const n = notes.find((x) => x.id === id), card = el('div', 'linkCard' + (back ? ' from' : ''));
  card.dataset.id = id;
  card.dataset.key = at;
  const gate = n && gateOf(n.doc);
  if (!n || gate) {
    card.classList.add('gone');
    card.append(el('p', 'lcGone', !n ? 'The note linked to was removed.' : `The note linked to is in a locked folder (${gate}).`));
    return card;
  }
  if (n.quote || timed(n)) {
    const q = el('div', 'quote', n.quote || '▶ ' + atLabel(n.media));
    if (n.type) q.style.borderLeftColor = typeOf(n.type).color;
    card.append(q);
  }
  if (n.text) card.append(noteText(n.text, { at, chain: [...chain, id] }));
  const meta = el('div', 'lcMeta'), replies = repliesTo(id);
  meta.append(docName(n.doc));
  if (n.headingText) meta.append(' · ', n.headingText);
  if (n.replyTo) meta.append(' · a reply');
  if (replies) meta.append(` · ${replies} ${replies === 1 ? 'reply' : 'replies'}`);
  card.append(meta);
  if (!docOf(n.doc)) { card.append(el('p', 'lcGone', 'Its document is not on this hub now.')); return card; }
  const go = el('button', 'lcGo');
  go.type = 'button';
  go.append('Go to it in ', el('i', '', docName(n.doc)), ' →');
  go.title = 'Open the document at this highlight. A way back is kept. Ctrl or ⌘ and a press opens it beside instead';
  go.onclick = (e) => { e.stopPropagation(); followLink(id, { side: e.metaKey || e.ctrlKey || e.altKey, from: chain[0] || '' }); };
  card.append(go);
  return card;
}
// A link to an annotation, in a note's text: its words and ▸. In the panel (`opts.at`: the note it is in) a press opens
// what it points at under the note, and again closes it; elsewhere, or where it points back at a note already open on
// the way to it, a press follows it. Gives what draws it open if it was left so (run once the text is whole).
function linkChip(a, id, box, opts) {
  const words = el('span', 'lnkWords'), chain = opts.chain || [];
  words.append(...a.childNodes);
  a.replaceChildren(words);
  a.classList.add('lnk');
  a.classList.toggle('gone', !notes.some((n) => n.id === id));
  a.href = '#';
  a.dataset.ann = id;
  const follow = (side) => followLink(id, { side, from: chain[0] || '' });
  const beside = (e) => e.metaKey || e.ctrlKey || e.altKey;
  if (!opts.at || chain.includes(id) || chain.length > 5) {
    a.title = 'Go to the note this links to';
    a.onclick = (e) => { e.preventDefault(); e.stopPropagation(); follow(beside(e)); };
    return null;
  }
  const key = opts.at + '>' + id;
  a.append(el('span', 'lnkArrow'));
  a.setAttribute('role', 'button');
  a.title = 'Read what this links to, here. Ctrl or ⌘ and a press opens it beside';
  const paint = () => {
    const open = openLinks.has(key);
    a.setAttribute('aria-expanded', String(open));
    let holder = box.querySelector(':scope > .linksOpen');
    const had = holder && [...holder.children].find((c) => c.dataset.key === key);
    if (open && !had) {
      if (!holder) { holder = el('div', 'linksOpen'); box.append(holder); }
      holder.append(linkCard(id, { at: key, chain }));
    }
    if (!open && had) { had.remove(); if (!holder.children.length) holder.remove(); }
  };
  a.onclick = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (beside(e)) return follow(true);
    if (openLinks.has(key)) { for (const k of [...openLinks]) if (k === key || k.startsWith(key + '>')) openLinks.delete(k); }
    else openLinks.add(key);
    paint();
  };
  a.oncontextmenu = (e) => { if (!touch.matches) return; e.preventDefault(); follow(true); };   // a long press on a phone
  return paint;
}
// Under a note that others link to: "↩ linked from 2 notes", closed; opened, each of them as a card, to go to.
function backLine(n) {
  const from = linkedFrom(n.id);
  if (!from.length) return null;
  const box = el('div', 'backLinks'), b = el('button', 'backLine', `↩ linked from ${from.length} ${from.length === 1 ? 'note' : 'notes'}`), list = el('div', 'linksOpen');
  b.type = 'button';
  b.title = 'The notes that link to this one';
  const paint = () => {
    const open = openBack.has(n.id);
    b.setAttribute('aria-expanded', String(open));
    list.hidden = !open;
    list.replaceChildren(...(open ? from.map((f) => linkCard(f.id, { at: 'back:' + n.id + '>' + f.id, chain: [n.id], back: true })) : []));
  };
  b.onclick = (e) => { e.stopPropagation(); if (openBack.has(n.id)) openBack.delete(n.id); else openBack.add(n.id); paint(); };
  box.append(b, list);
  paint();
  return box;
}
// How many notes link to a highlight: to it, or to anything written on it (the flyout's "↩ 2 links").
const passageNotes = (hl) => [hl, ...threadOn(notes, hl, byTime).filter((n) => n.id !== hl.id)];
const linksTo = (hl) => new Set(passageNotes(hl).flatMap((n) => linkedFrom(n.id).map((f) => f.id))).size;
// The flyout's line pressed: the notes come out, with the "linked from" lines of that passage open.
function showBacklinks(id) {
  const hl = notes.find((n) => n.id === id);
  if (!hl) return;
  const linked = passageNotes(hl).filter((n) => linkedFrom(n.id).length);
  for (const n of linked) openBack.add(n.id);
  if (phone.matches) { if (!document.body.classList.contains('m-right')) drawer('right'); } else if (!state.notesOpen) setNotesOpen(true);
  renderNotes(false);
  notesEl.querySelector(`.note[data-id="${CSS.escape((linked[0] || hl).id)}"] .backLinks`)?.scrollIntoView({ block: 'nearest' });
}
// Follow a link to the annotation `id`: its document in this pane, at the highlight, the note marked in the panel;
// where the reader was (and the note the link was in, `from`) is left on the way back. `side`: beside instead (a
// computer), with nothing to go back from.
async function followLink(id, { side = false, from = '' } = {}) {
  const n = notes.find((x) => x.id === id);
  if (!n || gateOf(n.doc) || !docOf(n.doc)) return;   // its card, or its link, says why
  const beside = side && !phone.matches;
  hideFlyout();
  if (!beside) way.leave({ ...paneSpot(state.active), pane: state.active, note: from });
  await openDoc(n.doc, { side: beside });
  linkedTo = id;
  if (!phone.matches && !state.notesOpen) setNotesOpen(true);
  showNote(id);
  renderNotes(false);
  notesEl.querySelector(`.note[data-id="${CSS.escape(id)}"]`)?.scrollIntoView({ block: 'nearest' });
  paintWay();
}
// "← back to <document>": the place the last link was followed from, and the note it was in.
async function backAlongLinks() {
  const at = way.back();
  if (!at) return;
  linkedTo = null;
  if (docOf(at.path)) {
    await openDoc(at.path, { pane: at.pane < state.panes.length ? at.pane : state.active });
    const v = views[state.active];
    if (at.y != null && v?.scroller && activeDoc() === at.path) v.scroller.scrollTop = at.y;
  }
  const n = at.note && notes.find((x) => x.id === at.note);
  if (n && n.doc === notesDoc() && (n.quote || timed(n))) { activeHl = n.id; renderContext(); markActive(); }
  renderNotes(false);
  const row = n && notesEl.querySelector(`.note[data-id="${CSS.escape(n.id)}"]`);
  if (row) { row.scrollIntoView({ block: 'nearest' }); row.classList.add('flash'); setTimeout(() => row.classList.remove('flash'), 1200); }
  paintWay();
}
function wayButton() {
  const at = way.top;
  if (!at) return null;
  const b = el('button', 'wayBack');
  b.type = 'button';
  b.append('← back to ', el('i', '', docName(at.path)));
  if (way.size > 1) b.append(el('small', '', ` · ${way.size} steps`));
  b.title = 'Back to where you followed the link from' + (way.size > 1 ? `: ${way.list.map((x) => docName(x.path)).reverse().join(', then ')}` : '');
  b.onclick = backAlongLinks;
  return b;
}
// Over the page being read (the panel's own is drawn with the notes: renderNotes).
function paintWay() {
  for (const old of document.querySelectorAll('.pane > .body > .wayBar')) old.remove();
  const b = wayButton(), v = views[state.active];
  if (!b || !v) return;
  const bar = el('div', 'wayBar'), x = el('button', 'wayX', '×');
  x.type = 'button';
  x.title = 'Forget the way back';
  x.setAttribute('aria-label', x.title);
  x.onclick = () => { way.clear(); paintWay(); renderNotes(false); };
  bar.append(b, x);
  v.body.prepend(bar);
}

// ---- making a link: the picker, a note already written, going to look ----------------------------------------------
// "//" in the note box, or its link button, opens the engine's picker over the box (marginalia-engine/picker, themed
// through --mg-picker-*): a search over the annotations of every document (this document's first, then those of the
// documents opened lately; what is typed filters on the words, the note and the document's name), and tabs for
// documents (with this document's headings, and folders) and a web address. A row pressed writes the link where the
// cursor was and writing goes on. "link" on a note in the panel opens the same picker, and the link is added at the
// end of that note, as an edit. `linkAsk` says which: { into: <note id> } or { at, len } in the box.
// "Find it in a document…" is the trip (`looking`): the note being written, what it is on and the place are held;
// on a computer the document then chosen opens beside, on a phone in place, under the bar "Picking a link for your
// note · Cancel". There the flyout over a highlight is one button, "Link here", and every note in the panel has "link
// here"; one pressed comes back with the link written, Cancel without. Words that were only selected are made a
// highlight before leaving (as the flyout's "note" does), so the note stays on them whatever is drawn meanwhile.
let linkAsk = null, looking = null;
const picker = new Picker({
  links: ({ kind, query }) => (kind === 'annotation' ? annotationRows(notes, {
    here: notesDoc() || '', recent: state.recent || [], query, nameOf: docName, colorOf: (t) => (t ? typeOf(t)?.color : '') || '',
    skip: (n) => !!gateOf(n.doc) || !docOf(n.doc) || n.id === linkAsk?.into || n.id === editingNote,
  }) : documentRows(query)),
  on: {
    pick: (row, kind) => {
      const ask = linkAsk;
      linkAsk = null;
      if (!ask) return;
      const bare = kind === 'web' && row.label === row.target && /^https?:/i.test(row.target);
      writeLink(ask, bare ? row.target : `[${linkLabel(row.label, kind === 'web' ? 'link' : 'note')}](${row.target})`);
    },
    // Escape or Cancel: writing goes on in the note box. A press elsewhere on the page keeps what was pressed.
    cancel: (why) => { const ask = linkAsk; linkAsk = null; if (ask && !ask.into && why !== 'outside') input.focus(); else paintIdle(); },
    look: () => startLooking(),
  },
});
function askLink(ask) {
  if (looking) return;
  linkAsk = ask;
  hideFlyout();
  if (phone.matches) away();   // the note box in sight, the picker over it
  paintIdle();
  picker.open(composerEl);
}
// Documents, for the picker: this document's headings, then documents (those opened lately first), then folders.
function documentRows(query) {
  const q = query.toLowerCase().split(/\s+/).filter(Boolean), has = (s) => q.every((w) => s.toLowerCase().includes(w));
  const rows = [], here = activeDoc(), recent = state.recent || [];
  if (here) for (const a of tocEl.querySelectorAll('a[href^="#"]')) {
    const slug = a.getAttribute('href').slice(1), text = a.textContent.trim();
    if (slug && text && has(text) && (q.length || rows.length < 8)) rows.push({ label: linkLabel(text, 'heading'), target: encPath(here) + '#' + slug, doc: docName(here), group: 'Headings of this document' });
  }
  const found = docs.filter((d) => !gateOf(d.path) && has(docName(d.path) + ' ' + d.path));
  const rank = (d) => { const i = recent.indexOf(d.path); return i < 0 ? 1e6 : i; };
  found.sort((a, b) => rank(a) - rank(b) || docName(a.path).localeCompare(docName(b.path)));
  for (const d of found.slice(0, 60)) rows.push({ label: linkLabel(docName(d.path), 'document'), target: encPath(d.path), doc: folderOf(d.path) || '', group: recent.includes(d.path) ? 'Opened lately' : 'Documents' });
  if (q.length) {
    const folders = new Set();
    for (const d of docs) for (let f = folderOf(d.path); f; f = folderOf(f)) if (!gateOf(d.path)) folders.add(f);
    for (const f of [...folders].filter((f) => has(f)).sort().slice(0, 20)) rows.push({ label: linkLabel(f.split('/').pop()) + '/', target: encPath(f) + '/', doc: folderOf(f) || '', group: 'Folders' });
  }
  return rows;
}
// The link written: at the end of a note already written (an edit, stamped and sent as one), or into the note box where
// the cursor was (in place of the "//" that asked).
async function writeLink(ask, token) {
  if (ask.into) {
    const n = notes.find((x) => x.id === ask.into);
    if (!n) return;
    await noteOp({ kind: 'set', id: n.id, fields: { text: addLink(n.text, token) } });
    renderNotes();
    await loadNotes({ quiet: true });
    notesEl.querySelector(`.note[data-id="${CSS.escape(n.id)}"]`)?.scrollIntoView({ block: 'nearest' });
    return;
  }
  const put = putLink(input.value, ask.at ?? input.value.length, ask.len || 0, token);
  input.value = put.text;
  input.focus();
  input.setSelectionRange(put.at, put.at);
  paintIdle();
  paintNotePics();
}
const lookBar = el('div');
lookBar.id = 'lookBar';
lookBar.hidden = true;
lookBar.setAttribute('role', 'status');
{
  const x = el('button', '', 'Cancel');
  x.type = 'button';
  x.onclick = () => endLooking(null);
  lookBar.title = 'Open the document, press the highlight, then “Link here”. The note you were writing is kept as it is.';
  lookBar.append(el('span', '', 'Picking a link for your note'), ' · ', x);
  document.body.append(lookBar);
}
async function startLooking() {
  const ask = linkAsk;
  linkAsk = null;
  if (!ask) return;
  if (!ask.into && !editingNote && !replyTo && !hlNote() && (pendingQuote || pendingTime)) await highlightSelection(curType().id);
  looking = { ask, pane: state.active, doc: activeDoc(), spot: paneSpot(state.active), hl: activeHl, replyTo, editingNote };
  document.body.classList.add('looking');
  lookBar.hidden = false;
  renderNotes(false);
  // The search for the document: the same one as ever.
  if (seekOn()) openSeek();
  else { if (!state.sideOpen) setSideOpen(true); if (phone.matches && !document.body.classList.contains('m-side')) drawer('side'); $('find').focus(); }
}
// Back from the trip, with the annotation chosen (`id`) or without (Cancel): the document and the place, what the
// note box was on, and then the link.
async function endLooking(id) {
  const L = looking;
  if (!L || L.ending) return;
  L.ending = true;
  hideFlyout();
  const pane = Math.min(L.pane, state.panes.length - 1);
  if (state.panes[pane]?.active === L.doc) setActive(pane);   // still there (a computer: the other was opened beside)
  else if (docOf(L.doc)) {
    await openDoc(L.doc, { pane });
    const v = views[state.active];
    if (L.spot?.y != null && v?.scroller && activeDoc() === L.doc) v.scroller.scrollTop = L.spot.y;
  }
  looking = null;
  document.body.classList.remove('looking');
  lookBar.hidden = true;
  const still = (x) => (x && notes.some((n) => n.id === x) ? x : null);
  editingNote = still(L.editingNote);
  replyTo = still(L.replyTo);
  activeHl = still(L.hl);
  if (phone.matches) away();
  renderContext();
  renderNotes(false);
  markActive();
  const n = id && notes.find((x) => x.id === id);
  if (n) await writeLink(L.ask, annLink(n.text || n.quote || n.headingText, id));
  else if (!L.ask.into) input.focus();
}
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || !looking || picker.shown || e.target.closest?.('input, textarea, select, [contenteditable]')) return;
  e.preventDefault();
  endLooking(null);
});

// ---- pictures in notes, and the gallery ---------------------------------------------
// A note can hold pictures and videos: ![words](path), the path a file of the workspace's (a picture pasted or dropped
// into the note box is added to the inbox and written in so: notePictures). One on the web (https:) is shown as a link,
// as the reader's pages take pictures from the hub alone. They are shown small, in the note and in a strip under the
// note box while it is written; pressed, the gallery opens at that one, with every picture and video of the document in
// front and of its notes, to step through (‹ ›, the arrow keys, a swipe that follows the finger). It covers the pages
// only: the note box stays over it, the same box in the same state (writing, a reply, a note being edited), and on a
// computer the notes stay beside it; on a phone the notes drawer is put away for it.
const NOTE_PICTURE = /!\[([^\]\n]*)\]\(([^()\s]+)\)/g;
const notePath = (src) => { try { return decodeURIComponent(src).replace(/^\.?\//, ''); } catch { return null; } };
const pendingUrls = new Map();
// Where a picture is read from: as for media (mediaSrc), or, added here and not yet sent, the file on this device.
async function pictureSrc(path) {
  if (isPending(path)) {
    if (!pendingUrls.has(path)) {
      const f = await idb.get('files', keyOf(path));
      if (f?.blob) pendingUrls.set(path, URL.createObjectURL(f.blob));
    }
    if (pendingUrls.has(path)) return pendingUrls.get(path);
  }
  return mediaSrc(path);
}
function notePicture(src, alt, opts = {}) {
  if (/^https?:/i.test(src)) {
    const a = el('a', 'ref', '🖼 ' + (alt || src));
    Object.assign(a, { href: src, target: '_blank', rel: 'noopener noreferrer' });
    a.onclick = (e) => e.stopPropagation();
    return a;
  }
  const path = notePath(src);
  if (path && isAudio(path)) {
    // A voice memo (or any sound file): played where it is, not in the gallery. Nothing is fetched until it is played.
    const sound = el('audio', 'noteSound');
    Object.assign(sound, { controls: true, preload: 'none', title: alt || path.split('/').pop() });
    sound.onclick = (e) => e.stopPropagation();
    pictureSrc(path).then((u) => { if (u) sound.src = u; });
    return sound;
  }
  const pic = el(path && isVideo(path) ? 'video' : 'img', 'notePic');
  if (pic.tagName === 'VIDEO') { pic.muted = true; pic.preload = 'metadata'; pic.playsInline = true; } else { pic.alt = alt || ''; pic.loading = 'lazy'; }
  pic.title = (alt ? alt + ' · ' : '') + 'Open in the gallery of this document\'s pictures';
  pic.tabIndex = 0;
  pic.setAttribute('role', 'button');
  if (path) pictureSrc(path).then((u) => { if (u) pic.src = u; });
  const open = (e) => { e.preventDefault(); e.stopPropagation(); away(); openGallery(docGallery(opts.doc), path ? 'p:' + path : 'u:' + src); };
  pic.onclick = open;
  pic.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') open(e); };
  return pic;
}
// The pictures written into the note box, small, under it: what the note will show.
const notePics = el('div');
notePics.id = 'notePics';
input.after(notePics);
function paintNotePics() {
  const want = [...input.value.matchAll(NOTE_PICTURE)].map((m) => [m[2], m[1]]), key = JSON.stringify(want);
  if (notePics.dataset.key === key) return;
  notePics.dataset.key = key;
  notePics.replaceChildren(...want.map(([src, alt]) => notePicture(src, alt)));
  notePics.hidden = !want.length;
}
input.addEventListener('input', paintNotePics);
// A picture or video pasted into the note box, or dropped on it: added to the inbox (as "add files" does: kept on this
// device until sent) and written in where the caret is. Anything else pasted or dropped is left to the browser.
// A picture from the note box's photo button comes the same way (`word` "photo" names it, as "pasted" names a paste).
// Every picture is first made fit to keep (notePhoto): a photo is 3-5 MB, and shares this device's room with the copies.
const isHeic = (f) => /^image\/hei[cf](-sequence)?$/i.test(f.type) || (!f.type && /\.hei[cf]$/i.test(f.name));
async function notePictures(files, word = 'pasted') {
  const pics = files.filter((f) => /^(image|video)\//.test(f.type) || isHeic(f));
  if (!pics.length) return false;
  const when = new Date().toISOString().slice(0, 19).replace('T', ' ').replace(/:/g, '.'), kept = [];
  const fitted = [];
  for (const f of pics) {
    const { file, said } = await notePhoto(f, { crop: word === 'photo' });
    if (said) kept.push(said);
    if (file) fitted.push(file);   // none: its crop was cancelled
  }
  if (!fitted.length) { input.focus(); return true; }   // every crop cancelled: back to writing
  const named = fitted.map((f, i) => (/^image\.(png|jpe?g|gif|webp|hei[cf])$/i.test(f.name) || !f.name ? new File([f], `${word} ${when}${fitted.length > 1 ? ' ' + (i + 1) : ''}.${(f.type.split('/')[1] || 'png').replace('jpeg', 'jpg')}`, { type: f.type }) : f));
  const paths = await addFiles(named);
  if (kept.length && paths.length) { net.said = kept.join(' '); renderNet(); setTimeout(() => { net.said = ''; renderNet(); }, 12000); }
  if (!paths.length) return true;
  putInNote(paths);
  return true;
}
// Files of the workspace written into the note box where the caret is, as ![name](path): pictures, videos, memos.
function putInNote(paths) {
  const put = paths.map((p) => `![${p.split('/').pop().replace(/\.[^.]+$/, '').replace(/[\[\]]/g, '')}](${encodeURI(p).replace(/\(/g, '%28').replace(/\)/g, '%29')})`).join('\n');
  input.focus();
  if (!document.execCommand('insertText', false, put)) { input.setRangeText(put, input.selectionStart, input.selectionEnd, 'end'); input.dispatchEvent(new Event('input')); }
  paintNotePics();
}
// A picture made fit to keep with a note: redrawn on this device as a JPEG at most PHOTO_EDGE pixels on its long side,
// turned as the camera held it. That turns a HEIC (an iPhone's own format, which only Apple's browsers show) into
// what every browser shows, brings a 12-megapixel photo from 3-5 MB to about half a megabyte, and leaves behind what
// the camera wrote in the file (where it was taken, among it). Kept as it is: a video, a GIF (it may move), an SVG,
// and a picture already within the size and no larger than its redrawing would be. A HEIC this browser cannot read
// (Chrome, Firefox, Windows: they have no decoder for it) is kept as it is, and `said` says it may not show elsewhere.
// With `crop` (the photo button), the crop step comes first (cropPhoto): a photo cropped is always redrawn, and one
// whose crop is cancelled is not added (file null).
// Returns { file, said? }.
const PHOTO_EDGE = 2048, PHOTO_QUALITY = 0.85;
async function notePhoto(file, { crop = false } = {}) {
  if (!/^image\//.test(file.type) && !isHeic(file)) return { file };
  if (/^image\/(gif|svg)/i.test(file.type)) return { file };
  let pic = null, w = 0, h = 0, url = null;
  try {
    pic = await createImageBitmap(file, { imageOrientation: 'from-image' });
    w = pic.width; h = pic.height;
  } catch {
    try {
      url = URL.createObjectURL(file);
      const img = new Image();
      img.src = url;
      await img.decode();
      pic = img; w = img.naturalWidth; h = img.naturalHeight;
    } catch { pic = null; }
  }
  const heic = isHeic(file), base = file.name.replace(/\.[^.]+$/, '') || 'image';
  try {
    if (!pic || !w || !h) return heic ? { file, said: `“${file.name}” is a HEIC photo, which this browser cannot read, so it was added as it is: it shows in Safari, and may not in other browsers.` } : { file };
    let r = { x: 0, y: 0, w, h };
    if (crop) {
      const got = await cropPhoto(pic, w, h, file.name);
      if (!got) return { file: null };
      r = got;
    }
    const cut = r.w !== w || r.h !== h;
    const k = Math.min(1, PHOTO_EDGE / Math.max(r.w, r.h)), cw = Math.max(1, Math.round(r.w * k)), ch = Math.max(1, Math.round(r.h * k));
    const canvas = document.createElement('canvas');
    canvas.width = cw; canvas.height = ch;
    const g = canvas.getContext('2d');
    g.fillStyle = '#fff';   // a JPEG has no transparency: what was see-through is white, not black
    g.fillRect(0, 0, cw, ch);
    g.drawImage(pic, r.x, r.y, r.w, r.h, 0, 0, cw, ch);
    const blob = await new Promise((ok) => canvas.toBlob(ok, 'image/jpeg', PHOTO_QUALITY));
    canvas.width = canvas.height = 0;   // let the pixels go at once: a phone holds little
    if (!blob) return heic ? { file, said: `“${file.name}” could not be turned into a JPEG here, so it was added as it is.` } : { file };
    if (!heic && !cut && k === 1 && /^image\/(jpeg|png|webp)$/i.test(file.type) && file.size <= blob.size) return { file };
    return { file: new File([blob], base + '.jpg', { type: 'image/jpeg', lastModified: file.lastModified }) };
  } finally {
    pic?.close?.();
    if (url) URL.revokeObjectURL(url);
  }
}
// The crop step for a photo from the photo button: the photo over the whole screen, a frame on it to drag (inside it
// moves it, a corner resizes it), and "Cancel", "Whole photo" and "Crop" (Escape and Enter for the first and last).
// What is shown is a copy at most 1600 px on its long side (a phone's memory); the frame is worked back to the photo's
// own pixels. Resolves { x, y, w, h } in those pixels, or null when cancelled.
function cropPhoto(pic, w, h, name) {
  return new Promise((done) => {
    const box = el('div'), stage = el('div', 'cropStage'), bar = el('div', 'cropBar'), frame = el('div', 'cropFrame');
    box.id = 'cropBox';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-label', 'Crop the photo');
    const view = document.createElement('canvas'), s = Math.min(1, 1600 / Math.max(w, h));
    view.width = Math.max(1, Math.round(w * s)); view.height = Math.max(1, Math.round(h * s));
    view.getContext('2d').drawImage(pic, 0, 0, view.width, view.height);
    for (const c of ['nw', 'ne', 'sw', 'se']) { const k = el('span', 'cropKnob ' + c); k.dataset.c = c; frame.append(k); }
    stage.append(view, frame);
    const cancel = el('button', '', 'Cancel'), whole = el('button', '', 'Whole photo'), ok = el('button', 'go', 'Crop');
    for (const b of [cancel, whole, ok]) b.type = 'button';
    bar.append(el('span', '', name || 'Photo'), cancel, whole, ok);
    box.append(stage, bar);
    document.body.append(box);
    // The frame in the shown canvas's CSS pixels; it starts as the whole photo, inset a little to show it can move.
    const size = () => view.getBoundingClientRect();
    let f = null;
    const place = () => { frame.style.left = f.x + 'px'; frame.style.top = f.y + 'px'; frame.style.width = f.w + 'px'; frame.style.height = f.h + 'px'; };
    const fit = () => { const b = size(), m = Math.min(b.width, b.height) * 0.05; f = { x: m, y: m, w: b.width - 2 * m, h: b.height - 2 * m }; frame.style.transform = `translate(${view.offsetLeft}px, ${view.offsetTop}px)`; place(); };
    requestAnimationFrame(fit);
    const MIN = 32;
    let drag = null;
    frame.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      frame.setPointerCapture(e.pointerId);
      drag = { c: e.target.dataset.c || 'move', x: e.clientX, y: e.clientY, f: { ...f } };
    });
    frame.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const b = size(), dx = e.clientX - drag.x, dy = e.clientY - drag.y, o = drag.f;
      let { x, y, w: fw, h: fh } = o;
      if (drag.c === 'move') { x = Math.min(Math.max(0, o.x + dx), b.width - o.w); y = Math.min(Math.max(0, o.y + dy), b.height - o.h); }
      else {
        if (drag.c.includes('w')) { x = Math.min(Math.max(0, o.x + dx), o.x + o.w - MIN); fw = o.x + o.w - x; }
        if (drag.c.includes('e')) fw = Math.min(Math.max(MIN, o.w + dx), b.width - o.x);
        if (drag.c.includes('n')) { y = Math.min(Math.max(0, o.y + dy), o.y + o.h - MIN); fh = o.y + o.h - y; }
        if (drag.c.includes('s')) fh = Math.min(Math.max(MIN, o.h + dy), b.height - o.y);
      }
      f = { x, y, w: fw, h: fh };
      place();
    });
    const up = () => { drag = null; };
    frame.addEventListener('pointerup', up);
    frame.addEventListener('pointercancel', up);
    const onResize = () => fit();
    addEventListener('resize', onResize);
    const finish = (out) => {
      removeEventListener('resize', onResize);
      document.removeEventListener('keydown', key, true);
      view.width = view.height = 0;
      box.remove();
      done(out);
    };
    const region = () => {
      const b = size(), k = w / b.width, x = Math.round(f.x * k), y = Math.round(f.y * k);
      return { x, y, w: Math.max(1, Math.min(w - x, Math.round(f.w * k))), h: Math.max(1, Math.min(h - y, Math.round(f.h * k))) };
    };
    const key = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(null); }
      else if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); finish(region()); }
    };
    document.addEventListener('keydown', key, true);
    cancel.onclick = () => finish(null);
    whole.onclick = () => finish({ x: 0, y: 0, w, h });
    ok.onclick = () => finish(region());
    ok.focus();
  });
}
// The note box's photo button: on an iPhone or iPad one menu offers the photo library, the camera and the Files app
// (the input has no `capture`, which would leave the camera alone). `accept` is image/* and does not name HEIC: so
// named, Safari would hand over the HEIC itself rather than the JPEG it makes of a photo from the library.
$('photoBtn').onclick = () => $('photoInput').click();
$('photoInput').onchange = (e) => { const files = [...e.target.files]; e.target.value = ''; if (files.length) notePictures(files, 'photo'); };
// ---- a voice memo in a note (13 November 2026, asked: "in the small flyout when you select text … and in the text inputs")
// The note box's microphone, beside the photo button: a press records, the next stops and keeps. The recorder is the
// engine's (marginalia-engine/record: it asks for the microphone only from that press, lets it go the moment the memo
// ends, and ends it when the page is hidden); the button and what becomes of the memo are the reader's. The memo is
// added as any file is (addFiles, to "Voice memos": kept on this device, read back whole, sent when the hub is in
// reach) and written into the note as ![its name](its path), which a note shows as a player (notePicture). The
// flyout's microphone over a selection or a highlight starts the same recorder (fly, below), with the note box on that
// passage. Limits: an hour; no more than half of what the browser says this site may still store, nor more than the
// hub takes in one file (the dialog's own rule, js/memo.js); reached, the memo ends and is kept, and why is said.
// What is said when the microphone is refused is the dialog's too (micRefusal).
const memoSay = (text, ms = 12000) => { net.said = text; renderNet(); setTimeout(() => { if (net.said === text) { net.said = ''; renderNet(); } }, ms); };
const memoCannot = recordLib ? recordLib.cannotRecord() : { code: 'unsupported' };
const noteMemo = recordLib && recordLib.recordControl({
  limits: { seconds: 3600, bytes: 200 * 1024 * 1024, keepFree: 0 },
  bitsPerSecond: 64000,
  room: async () => { const room = await roomLeft(), top = Math.min(uploadLimit, 200 * 1024 * 1024); return room == null ? top : Math.min(Math.max(0, room) / 2, top); },
  on: {
    async done(memo) {
      if (!memo.blob?.size) return memoSay('Nothing was recorded.');
      const { memoName } = await memoLib();
      const ext = memo.ext === 'webm' ? 'weba' : memo.ext;   // a WebM of sound alone: the hub lists ".weba" as sound, ".webm" as video
      const file = new File([memo.blob], memoName(new Date(memo.started), ext), { type: memo.type.split(';')[0] });
      const paths = await addFiles([file], [], MEMO_DIR);   // not kept: addFiles has said why
      if (!paths.length) return;
      putInNote(paths);
      const why = { time: 'it reached an hour', bytes: 'it reached the largest file the hub takes', room: 'this device has little room left (or it reached the largest file the hub takes)', hidden: 'the page was hidden', ended: 'the microphone went away', refused: 'it could not be kept' }[memo.why];
      if (why) memoSay(`The memo was ended and kept (${clockOf(memo.seconds)}): ${why}.`);
    },
    async error(e) {
      if (e.code === 'no-room') {
        noteRefusal(new DOMException('no room', 'QuotaExceededError'), MEMO_DIR + '/memo');
        const room = await roomLeft();
        return memoSay(`There is no room on this device for a memo${room != null ? ` (the browser reports ${mb(Math.max(0, room))} left)` : ''}. Remove copies kept on this device (settings › on this device) and try again.`);
      }
      if (e.code === 'unsupported') return memoSay('This browser cannot record sound.');
      if (e.code === 'gesture') return;   // not from a press: nothing to say
      let words = 'The microphone could not be started' + (e.message ? ': ' + e.message : '.');
      try {
        const { micRefusal } = await memoLib();
        const name = { denied: 'NotAllowedError', policy: 'SecurityError', 'no-mic': 'NotFoundError', busy: 'NotReadableError' }[e.code] || '';
        words = micRefusal({ name, message: e.message }, { secure: e.code !== 'insecure', ios: /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1), standalone: installed() });
      } catch { /* the plain words stand */ }
      memoSay(words, 20000);
    },
  },
}, { button: $('noteMemoBtn'), time: $('noteMemoTime') }, { start: 'Record a voice memo into this note', stop: 'Stop, and put the memo in the note' });
const clockOf = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
if (memoCannot?.code === 'unsupported') $('noteMemoBtn').hidden = true;   // a browser with no recorder: no button (and none in the flyout)
// What a paste holds as pictures: files (a picture copied in a browser, a screenshot, a photo on a phone), as the
// clipboard lists them or as its items, and pictures written into copied HTML as data. A picture copied from a web page
// with no file behind it (only its address) is left to the browser: the reader shows pictures from the hub alone.
function pastedPictures(cd) {
  const out = [...(cd?.files || [])];
  for (const it of cd?.items || []) {
    if (it.kind !== 'file' || !/^(image|video)\//.test(it.type)) continue;
    const f = it.getAsFile();
    if (f && !out.some((x) => x.size === f.size && x.type === f.type)) out.push(f);
  }
  if (!out.some((f) => /^image\//.test(f.type))) {
    const html = cd?.getData?.('text/html') || '';
    for (const m of html.matchAll(/<img[^>]+src="(data:(image\/[a-z+.-]+);base64,([^"]+))"/gi)) {
      try { out.push(new File([Uint8Array.from(atob(m[3]), (c) => c.charCodeAt(0))], 'image.' + m[2].split('/')[1].replace('jpeg', 'jpg').replace(/\+.*/, ''), { type: m[2] })); } catch { /* not a picture after all */ }
    }
  }
  return out.filter((f) => /^(image|video)\//.test(f.type));
}
input.addEventListener('paste', (e) => {
  const files = pastedPictures(e.clipboardData);
  if (files.length) { e.preventDefault(); notePictures(files); }
});
input.addEventListener('dragover', (e) => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault(); });
input.addEventListener('drop', (e) => {
  const files = [...(e.dataTransfer?.files || [])];
  if (!files.some((f) => /^(image|video)\//.test(f.type))) return;
  e.preventDefault();
  e.stopPropagation();
  notePictures(files);
});
// Every picture and video of a document, in order: those on its page (the document in front), then those in its notes
// (oldest first), then those in the note box. Each { key, path?, src?, kind, alt }.
function docGallery(doc = notesDoc()) {
  const out = [], seen = new Set();
  const add = (it) => { if (!seen.has(it.key)) { seen.add(it.key); out.push(it); } };
  const v = views.find((x, i) => state.panes[i]?.active === doc) || views[state.active], page = v?.surface;
  for (const m of page ? page.querySelectorAll('img, video') : []) {
    if (m.closest('#notes') || (m.tagName === 'IMG' && m.naturalWidth && m.naturalWidth < 48 && m.naturalHeight < 48)) continue;   // icons and the like
    const path = m.dataset.path, src = m.currentSrc || m.src || m.querySelector?.('source')?.src;
    if (!path && !src) continue;
    add({ key: path ? 'p:' + path : 'u:' + src, path, src: path ? null : src, kind: m.tagName === 'VIDEO' ? 'video' : 'image', alt: m.alt || m.title || '' });
  }
  const texts = notes.filter((n) => n.doc === doc).sort(byTime).map((n) => n.text || '');
  for (const t of [...texts, input.value]) {
    for (const m of t.matchAll(NOTE_PICTURE)) {
      if (/^https?:/i.test(m[2])) continue;
      const path = notePath(m[2]);
      if (path && !isAudio(path)) add({ key: 'p:' + path, path, kind: isVideo(path) ? 'video' : 'image', alt: m[1] });   // a memo is sound: not the gallery's
    }
  }
  return out;
}
let gallery = null;   // the one open: { el, items, at }
function openGallery(items, key) {
  if (!items.length) return;
  closeGallery();
  const box = el('div', 'galleryBox'), bar = el('div', 'viewbar'), stage = el('div', 'stage fit'), wrap = el('div', 'stagewrap');
  box.id = 'gallery';
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-label', 'Pictures of this document');
  const count = el('small'), words = el('span'), open = el('button', '', 'open'), x = el('button', 'x', '×');
  open.title = 'Open it in the reader';
  x.title = 'Close (Escape)';
  x.setAttribute('aria-label', x.title);
  bar.append(words, count, open, x);
  wrap.append(stage);
  const steps = [-1, 1].map((dir) => {
    const b = el('button', 'step ' + (dir < 0 ? 'prev' : 'next'), dir < 0 ? '‹' : '›');
    b.title = dir < 0 ? 'The one before (←)' : 'The next (→)';
    b.setAttribute('aria-label', b.title);
    b.onclick = () => show(gallery.at + dir);
    wrap.append(b);
    return b;
  });
  box.append(bar, wrap);
  $('composer').before(box);   // in the reading area, under the note box (see #gallery)
  // Room at its foot for the note box over it, as tall as that is now.
  const room = () => { const c = $('composer'); box.style.paddingBottom = (c.offsetParent ? c.offsetHeight + 20 : 0) + 'px'; };
  const roomy = new ResizeObserver(room);
  roomy.observe($('composer'));
  room();
  gallery = { el: box, items, at: Math.max(0, items.findIndex((it) => it.key === key)), roomy };
  function show(i) {
    if (!gallery || !items[i]) return;
    gallery.at = i;
    const it = items[i], m = el(it.kind === 'video' ? 'video' : 'img');
    if (it.kind === 'video') { m.controls = true; m.playsInline = true; m.preload = 'metadata'; } else m.alt = it.alt;
    (it.path ? pictureSrc(it.path) : Promise.resolve(it.src)).then((u) => { if (u) m.src = u; });
    stage.replaceChildren(m);
    words.textContent = it.alt || (it.path ? it.path.split('/').pop() : '');
    count.textContent = items.length > 1 ? `${i + 1} of ${items.length}` : '';
    steps[0].disabled = !items[i - 1];
    steps[1].disabled = !items[i + 1];
    open.hidden = !(it.path && docOf(it.path));
    // Stepped to by a swipe: it comes in from the side the finger went away from (as in the viewer, lbEnter).
    const from = lbEnter;
    lbEnter = 0;
    if (from && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      m.style.transform = `translateX(${from * 40}%)`;
      m.style.opacity = '0.35';
      requestAnimationFrame(() => requestAnimationFrame(() => { m.style.transition = 'transform 200ms ease-out, opacity 200ms ease-out'; m.style.transform = ''; m.style.opacity = ''; }));
    }
  }
  gallery.show = show;
  swipeSteps(wrap, stage, (dir) => show(gallery.at + dir), (dir) => !!items[gallery.at + dir]);
  open.onclick = () => { const it = items[gallery.at]; closeGallery(); if (it?.path) openDoc(it.path); };
  x.onclick = closeGallery;
  show(gallery.at);
  x.focus();
}
function closeGallery() {
  if (!gallery) return;
  gallery.el.querySelector('video')?.pause();
  gallery.roomy.disconnect();
  gallery.el.remove();
  gallery = null;
}
document.addEventListener('keydown', (e) => {
  if (!gallery || e.target.closest?.('#composer, input, textarea, select, [contenteditable]')) return;   // keys typed in the note box are its own
  if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); closeGallery(); }
  else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); e.stopImmediatePropagation(); gallery.show(gallery.at + (e.key === 'ArrowLeft' ? -1 : 1)); }
}, true);
async function openRef(target, side) {
  if (/^https?:/i.test(target)) return void window.open(target, '_blank', 'noopener');
  const cut = target.indexOf('#'), hash = cut < 0 ? '' : target.slice(cut + 1), id = hash.startsWith('note:') ? hash.slice(5) : '';
  let path;
  try { path = decodeURIComponent(cut < 0 ? target : target.slice(0, cut)); } catch { return; }
  if (path.endsWith('/') && cut < 0) return openFolder(path.slice(0, -1), side);
  if (path.startsWith('collection:')) return collById(collIdOf(path)) ? openDoc(collPath(collIdOf(path)), { side }) : undefined;
  path = realPath(path);
  // A book is one thing to open (the page last read, or its first), as the item menu's "Open" does.
  if (!docOf(path) && bookSet.has(path)) { const pages = docs.filter((d) => inBook(path, d.path) && inView(d)); return pages.length ? openDoc(bookTarget({ book: path, pages }), { side }) : undefined; }
  if (!docOf(path)) return;
  await openDoc(path, { side, hash: id ? undefined : hash || undefined });
  if (id) showNote(id);
}
// A folder (in a group, or referred to in a note): its front page if it has one; otherwise it is opened in the file
// list and brought into view, where the list is in sight. With no list (search to get around), or on a phone, where
// the list is a drawer that is put away, the page every folder has (see applyLocks).
async function openFolder(folder, side) {
  if (docOf(frontOf(folder))) return openDoc(frontOf(folder), { side });
  if ((seekOn() || phone.matches) && pageOf(folder)) return openDoc(pageOf(folder), { side });
  const parts = folder.split('/');
  state.opened = [...new Set([...state.opened, ...sectionKeysFor(parts[0]), ...parts.map((_, i) => parts.slice(0, i + 1).join('/'))])];
  save();
  renderTree();
  const sum = [...treeEl.querySelectorAll('summary[data-folder]')].find((s) => s.dataset.folder === folder);
  if (sum) { sum.scrollIntoView({ block: 'center' }); flash(sum); }
}
// Bring a note or highlight into view: its passage in the open document, and its entry in the notes.
function showNote(id) {
  const n = notes.find((x) => x.id === id);
  if (!n) return;
  seekNote(n);
  if (n.quote || timed(n)) selectHighlight(id); else flash(notesEl.querySelector(`.note[data-id="${CSS.escape(id)}"]`));
}

// The passage a note is on, brought into view in the open document: its mark, its place on a PDF's page, or its heading.
// On a sound or video file: that moment of it, playing.
function seekNote(n) {
  if (timed(n)) return void seekMedia(n.doc, n.media.t, true);
  const v = views[state.active], mark = v.surface?.querySelector(`mark[data-note="${CSS.escape(n.id)}"]`);
  leave(state.active);   // back returns to where the reader was (see "Back")
  if (n.mg && v.pdfMarks) v.pdfMarks.show(n.id);
  else if (mark) flash(mark);
  else if (n.heading) goTo(state.active, n.heading);
  renderTabs(state.active);
}
// Where the words now selected are, as fields to add to a note: an anchor in a document's text, or the engine's on a
// PDF's page (with the page as its heading); {} if it cannot be worked out.
async function pendingPlace() {
  if (pendingMg) return pendingMg.fields().catch(() => ({}));
  const spot = pendingSpot();
  if (!spot) return {};
  const fields = { anchor: spot.anchor }, path = activeDoc(), article = pendingAt.article;
  // On a page of a book the engine's anchor goes with it, where the engine has this very text (see bookSpot).
  const at = views[state.active].surface === article ? bookSpot(article, path) : null;
  if (at) {
    const raw = ([node, offset]) => at.raw.starts.get(node) + offset;
    try {
      const doc = await at.rec.print, anchor = doc && (await at.rec.engine.createAnchor(at.unit, raw(spot.map.at[spot.start]), raw(spot.map.at[spot.start + spot.length - 1]) + 1));
      if (anchor) fields.mg = { doc, anchor };
    } catch { /* the reader's own anchor stands alone */ }
  }
  return fields;
}
// The selection on a PDF's page is done with (made into a highlight, or let go).
function dropPendingMg() { const m = pendingMg; pendingMg = null; m?.clear(); }
// What a note was on is let go once the hub has it, unless something else was picked while it answered (a stretch
// dragged on the timeline just after a note was saved, say): that stays held (REVIEW.md 74).
const pendingNow = () => ({ q: pendingQuote, t: pendingTime, mg: pendingMg, hl: activeHl });
const pickedSince = (was) => pendingQuote !== was.q || pendingTime !== was.t || pendingMg !== was.mg;
function letGo(was) {
  if (pendingQuote === was.q) pendingQuote = '';
  if (pendingTime === was.t) pendingTime = null;
  if (pendingMg === was.mg) dropPendingMg();
  if (activeHl === was.hl) activeHl = null;
}
const laterNotes = perFrame(() => renderNotes(false));
// A note or highlight on the current selection, in the colour in use (the first kind until one is chosen), or on the
// moment of a recording. Never on nothing: the note box and highlightSelection only call it with one of the two.
async function createNote(text) {
  if (pendingTime) {   // on a moment of a sound or video file (see marksRail)
    const at = pendingTime, note = makeNote({ doc: at.path, text, type: curType().id, headingText: atLabel(at), media: at.end > at.t ? { t: at.t, end: at.end } : { t: at.t } });
    await noteOp({ kind: 'add', note });
    return note;
  }
  const head = (pendingQuote && pendingHead) || views[state.active].cur;
  const note = makeNote({
    doc: notesDoc(), text, quote: pendingQuote, type: curType().id,
    heading: head?.dataset?.slug || '', headingText: head?.textContent || '',
    ...(await pendingPlace()),
  });
  await noteOp({ kind: 'add', note });
  return note;
}

// ---- highlights -------------------------------------------------------------------
// The flyout (the document engine's: marginalia-engine/flyout): one swatch per highlight type. On a fresh selection a
// swatch highlights it; on an existing highlight it changes the type.
let touchTimer;
// `below`: on touch screens the system's own selection menu sits above the text.
// On a highlight with something written on it, what is written comes first: a line to write one more, then each
// annotation by its first words (a reply under what it answers, marked ↳), which pressed is edited in the note box.
// That is the way to them without going to the notes, on a phone above all. The colours and remove are under them.
// The engine draws it and says what was pressed; what each press does is the reader's. Its look is the reader's theme,
// through the engine's --mg-flyout-* variables (index.html).
let flyHl = null;   // the highlight the flyout was shown over, if any
const fly = new Flyout({ element: $('flyout'), actions: {
  type: (id) => pickType(id),
  // On a fresh selection, "note" highlights it first; the highlight is then the one being annotated: the box says so.
  note: async () => { if (!flyHl) await highlightSelection(curType().id); input.focus(); },
  newAnnotation: () => newAnnotation(flyHl),
  edit: (id) => editNote(id),
  remove: async (id) => { await noteOp({ kind: 'del', id }); activeHl = null; renderContext(); loadNotes(); },
  // Links between annotations: "↩ 2 links" over a highlight others link to (the notes, at that line), and "Link here"
  // while a link is being picked for a note written elsewhere (startLooking).
  links: (id) => showBacklinks(id),
  linkHere: (id) => endLooking(id),
  // The microphone: a voice memo on the words selected, or on the highlight. The recorder starts in this press (a
  // browser, and the recorder, take a recording to start from one); then the note box is on the passage, as for "note"
  // (a fresh selection is highlighted first; over a highlight a new note is begun, unless one is being written
  // already: the memo then goes into that one). It is seen, and stopped, at the note box's microphone.
  ...(memoCannot?.code === 'unsupported' ? {} : { record: async () => {
    const hl = flyHl;
    noteMemo.recorder.start();
    if (!hl) await highlightSelection(curType().id);
    else if (!editingNote && !replyTo) return startAnnotation(hl);
    input.focus();
  } }),
} });
// What the flyout is placed against for words selected: on a touch screen the end of the selection, where the finger
// left the last handle, so that it goes beside the words (the engine's `side`, its default there) and iOS's own Copy and
// Look Up menu, over or under them, does not cover it; elsewhere the words' whole box, with the flyout above them.
const selRect = (range) => (touch.matches ? endRect(range) : range.getBoundingClientRect());
function showFlyout(rect, below) {
  const hl = flyHl = hlNote();
  fly.show(rect, {
    types: types(),
    current: hl ? typeOf(hl.type).id : curType().id,
    highlight: hl ? { id: hl.id, written: !!hl.text } : null,
    annotations: hl ? threadOn(notes, hl, byTime).map((n) => ({ id: n.id, text: n.text, reply: !!n.replyTo })) : [],
    links: hl ? linksTo(hl) : 0,
    linkHere: !!looking,
  }, { below });
}
function hideFlyout() { fly.hide(); }
// "+ new annotation" over a highlight: the note box writes one more note on it. If the box held another note (one being
// edited, or answered) that goes: the box is emptied, so what is written now is a new note on this highlight, beside
// the others (renderNotes), not a change to one of them. A draft of a new note stays as it is.
function newAnnotation(hl) {
  if (editingNote || replyTo) return confirmDiscard(() => { editingNote = null; replyTo = null; input.value = ''; endRefs(); startAnnotation(hl); });
  startAnnotation(hl);
}
function startAnnotation(hl) {
  if (hl) activeHl = hl.id;
  pendingQuote = '';
  dropPendingMg();
  renderContext();
  renderNotes(false);
  markActive();
  input.focus();
}

async function highlightSelection(typeId) {
  if (!pendingQuote && !pendingTime) return;
  store.set('hlType', typeId);
  const was = pendingNow(), n = await createNote('');
  if (pickedSince(was)) { letGo(was); await loadNotes(); return renderContext(); }   // something new was picked meanwhile: it stays
  letGo(was);
  window.getSelection().removeAllRanges();
  views[state.active].surface?.ownerDocument.getSelection()?.removeAllRanges();
  activeHl = n.id;
  await loadNotes();
  renderContext();
}
async function pickType(typeId) {
  const hl = hlNote();
  store.set('hlType', typeId);
  hideFlyout();
  if (!hl) return highlightSelection(typeId);
  await noteOp({ kind: 'set', id: hl.id, fields: { type: typeId } });
  await loadNotes();
  renderContext();
}
function selectHighlight(id, rect) {
  activeHl = id;
  pendingQuote = '';
  renderContext();
  renderNotes(false);
  markActive();
  if (rect) showFlyout(rect);
  flash(notesEl.querySelector(`.note[data-id="${id}"]`));
}
function markActive() {
  for (const v of views) {
    if (!v.surface) continue;
    const framed = v.surface.ownerDocument !== document; // a framed page has none of the reader's styles
    for (const m of v.surface.querySelectorAll('mark[data-note]')) {
      const on = m.dataset.note === activeHl;
      m.classList.toggle('on', on);
      if (framed) m.style.boxShadow = on ? '0 0 0 2px #8c2f1b' : '';
    }
  }
  for (const v of views) v.pdfMarks?.paint();
  paintRails();
}
// Clicking elsewhere in a document drops the flyout and the active highlight.
document.addEventListener('pointerdown', (e) => {
  if (e.target.closest('#flyout')) return;
  hideFlyout();
  if (!e.target.closest('.md') || e.target.closest('mark')) return;
  if (!activeHl && !pendingQuote) return;
  activeHl = null;
  pendingQuote = '';
  renderContext();
  renderNotes(false);
  markActive();
});

// The legend under the notes: rename a type, change its colour, add one. Choosing one is done over the selection (the
// flyout), so here it is one small line of its colours, closed until it is wanted, and kept open across redraws while
// it is being used.
let typesOpen = false;
function renderTypes() {
  const box = el('details'), sum = el('summary');
  box.id = 'types';
  box.open = typesOpen;
  box.ontoggle = () => { typesOpen = box.open; };
  sum.title = 'Highlight types: rename one, change its colour, add one';
  for (const t of types()) { const sw = el('span', 'swatch'); sw.style.background = t.color; sw.title = t.name; sum.append(sw); }
  sum.append(el('span', '', 'highlight types'));
  box.append(sum);
  const saveTypes = async () => { config = ours(await api('/api/config', 'PUT', { highlights: types() })); renderNotes(); };
  for (const t of types()) {
    const row = el('div', 'type' + (t.id === curType().id ? ' cur' : ''));
    const color = el('input');
    color.type = 'color';
    color.value = t.color;
    color.title = 'Change colour';
    color.onchange = () => { t.color = color.value; saveTypes(); };
    const name = el('span', '', t.name);
    name.contentEditable = 'plaintext-only';
    name.spellcheck = false;
    name.title = 'Click to rename';
    name.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); name.blur(); } };
    name.onblur = () => { const v = name.textContent.trim(); if (v && v !== t.name) { t.name = v; saveTypes(); } else name.textContent = t.name; };
    row.append(color, name);
    box.append(row);
  }
  const add = el('button', '', '+ add a type');
  add.onclick = () => { config.highlights = [...types(), { id: 't' + Date.now().toString(36), name: 'New type', color: '#e0d4f5' }]; saveTypes(); };
  box.append(add);
  return box;
}

function flash(node) {
  if (!node) return;
  node.scrollIntoView({ block: 'center' });
  if (node.ownerDocument !== document) { // inside a framed page: no stylesheet to lean on
    node.style.outline = '2px solid #8c2f1b';
    setTimeout(() => { node.style.outline = ''; }, 1200);
    return;
  }
  node.classList.add('flash');
  setTimeout(() => node.classList.remove('flash'), 1200);
}

const byTime = (a, b) => (a.ts < b.ts ? -1 : a.ts > b.ts ? 1 : 0);

// "export": the highlights and notes of the open document, as one PNG or as one HTML page (chosen from the list over the
// notes). The legend (the colours in use, in the order they first appear) is on top; below, oldest first, each passage in
// italics on its colour at the left and what was written about it at the right, its replies (however deep) one step in. Not the whole document: the
// passages are the preview. A link to another note in the note's text is not shown as [label](path) but as the number
// that note has here ("→ 3"), and the two are joined by a bracket in the left margin. A link to a picture or video shows
// a small preview of it under the note. Drawn on a canvas / written as one file, so nothing leaves the device.
// A written link, [label](target) (the target may hold one level of brackets), or a bare web address.
// Groups: 1 label, 2 target, 3 bare address.
const NOTE_LINK = /\[([^\]\n]+)\]\(((?:[^()\s]|\([^()\s]*\))+)\)|(https?:\/\/[^\s<>()[\]]+[^\s<>()[\].,;:!?'"])/g;
// A picture or a frame of a video, scaled to fit inside w x h, as a canvas; null if it cannot be read.
async function previewOf(path, w, h) {
  try {
    const src = await mediaSrc(path);
    let pic, sw, sh;
    if (!src) return null;
    if (isImage(path)) { pic = new Image(); pic.src = src; await pic.decode(); sw = pic.naturalWidth; sh = pic.naturalHeight; }
    else if (isVideo(path)) {
      pic = document.createElement('video');
      pic.muted = true; pic.preload = 'auto'; pic.src = src;
      await new Promise((ok, no) => { pic.onloadeddata = ok; pic.onerror = no; setTimeout(no, 6000); });
      pic.currentTime = Math.min(1, (pic.duration || 0) / 10);
      await new Promise((ok) => { pic.onseeked = ok; setTimeout(ok, 3000); });
      sw = pic.videoWidth; sh = pic.videoHeight;
    } else return null;
    if (!sw || !sh) return null;
    const k = Math.min(w / sw, h / sh, 1), c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(sw * k)); c.height = Math.max(1, Math.round(sh * k));
    c.getContext('2d').drawImage(pic, 0, 0, c.width, c.height);
    return c;
  } catch { return null; }
}
// What each exported row says: numbers for links to other notes, previews for links to media.
async function exportRows(mine) {
  const ids = new Set(mine.map((n) => n.id));
  const tops = mine.filter((n) => !n.replyTo || !ids.has(n.replyTo)).sort(byTime);
  // Every reply under a note, however deep (a reply to a reply too), oldest first: in the export all at one step in.
  const replies = (top) => {
    const under = new Set([top.id]), out = [];
    for (let grew = true; grew;) {
      grew = false;
      for (const n of mine) if (!under.has(n.id) && n.replyTo && under.has(n.replyTo)) { under.add(n.id); out.push(n); grew = true; }
    }
    return out.filter((n) => n.text).sort(byTime);
  };
  const numOf = new Map();
  tops.forEach((n, i) => { numOf.set(n.id, i + 1); for (const r of replies(n)) numOf.set(r.id, i + 1); });
  const rows = [];
  for (const [i, n] of tops.entries()) {
    const media = [], refs = new Set();
    // A note's text as parts: { t } words, { ref } the number of another note here.
    const partsOf = (text) => {
      const out = [];
      let at = 0;
      for (const m of text.matchAll(NOTE_LINK)) {
        out.push({ t: text.slice(at, m.index) });
        at = m.index + m[0].length;
        const web = m[3] || (/^https?:/i.test(m[2]) ? m[2] : '');
        if (web) { out.push({ t: m[3] || m[1], href: web }); continue; }
        const [file, hash = ''] = m[2].split('#'), id = hash.startsWith('note:') ? hash.slice(5) : '';
        let p = file;
        try { p = decodeURIComponent(file); } catch { /* as it is */ }
        if (id && numOf.has(id)) { out.push({ ref: numOf.get(id) }); if (numOf.get(id) !== i + 1) refs.add(numOf.get(id)); }
        else { out.push({ t: m[1] }); if (!id && isMedia(p) && docOf(p) && !media.includes(p)) media.push(p); }
      }
      out.push({ t: text.slice(at) });
      return out;
    };
    const said = [n, ...replies(n)].filter((x) => x.text).map((x, k) => ({ lead: k ? '↳ ' : '', reply: k > 0, parts: partsOf(x.text) }));
    const plain = said.map((s) => s.lead + s.parts.map((p) => (p.ref ? '→ ' + p.ref : p.t)).join(''));
    const previews = [];
    for (const p of media.slice(0, 3)) previews.push({ path: p, name: p.split('/').pop(), canvas: await previewOf(p, 180, 110) });
    rows.push({ n, i, t: typeOf(n.type), said, plain, replies: replies(n), refs: [...refs], previews });
  }
  return rows;
}
// Brackets in the margin: each pair of rows that refer to one another gets a lane, the shortest nearest the text.
function bracketLanes(rows, mid) {
  const edges = [];
  for (const r of rows) for (const to of r.refs) { const a = Math.min(r.i, to - 1), b = Math.max(r.i, to - 1); if (!edges.some((e) => e.a === a && e.b === b)) edges.push({ a, b }); }
  edges.sort((p, q) => p.b - p.a - (q.b - q.a));
  const lanes = [];
  for (const e of edges) {
    let k = 0;
    while (lanes[k]?.some((o) => e.a <= o.b && o.a <= e.b)) k++;
    (lanes[k] ||= []).push(e);
    e.lane = k;
  }
  return edges.map((e) => ({ ...e, y1: mid(e.a), y2: mid(e.b) }));
}
async function exportNotes(mine, format = 'png', named = '') {   // `named`: what it is called when it is not one document's (a sheet)
  const doc = activeDoc();
  const who = prompt('Name of the annotator, shown on the export:', store.get('annotator') || '');
  if (who === null) return;
  store.set('annotator', who.trim());
  const d = docOf(doc), title = named || (d ? titleOf(d) : doc);
  const rows = await exportRows(mine);
  const legend = [];
  for (const r of rows) if (r.t && !legend.includes(r.t)) legend.push(r.t);
  const byline = [who.trim() && 'Annotated by ' + who.trim(), new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' }),
    `${rows.length} ${rows.length === 1 ? 'passage' : 'passages'}`].filter(Boolean).join('  ·  ');
  const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50);
  const fname = [slug(title) || 'notes', slug(who), 'annotations'].filter(Boolean).join('-');
  const save = (blob, ext) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = fname + '.' + ext;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  };
  const clipQuote = (q) => { const t = q.replace(/\s+/g, ' ').trim(); return t.length > 420 ? t.slice(0, 420) + '…' : t; };
  const SERIF = 'Georgia, "Times New Roman", serif', SANS = 'system-ui, "Segoe UI", Arial, sans-serif';

  // Markdown: the notes as they were written (their own markdown kept), each passage a numbered heading with its words
  // quoted under it; a link to another note exported here is pointed at that one's number.
  if (format === 'md') {
    const num = new Map();
    for (const r of rows) { num.set(r.n.id, r.i + 1); for (const x of r.replies) num.set(x.id, r.i + 1); }
    const textOf = (text) => text.replace(NOTE_LINK, (all, label, target) => {
      const hash = (target || '').split('#')[1] || '', id = hash.startsWith('note:') ? hash.slice(5) : '';
      return id && num.has(id) ? `[${label} (→ ${num.get(id)})](#${num.get(id)})` : all;
    });
    // A note's own headings go in under its passage's (# becomes ###), code left as it is.
    const under = (text) => { let fence = ''; return text.split('\n').map((l) => { const f = /^ {0,3}(`{3,}|~{3,})/.exec(l); if (f) { fence = fence ? (f[1][0] === fence[0] ? '' : fence) : f[1]; return l; } return !fence && /^#{1,6}[ \t]/.test(l) ? ('##' + l).replace(/^#{7,}/, '######') : l; }).join('\n'); };
    const quoted = (t) => t.trim().split('\n').map((l) => '> ' + l).join('\n');
    const out = ['# ' + title, '', '_' + byline.replace(/ {2}·  /g, ' · ') + '_', ''];
    if (legend.length) out.push(legend.map((t) => '**' + t.name + '**').join(' · '), '');
    for (const r of rows) {
      out.push(`## ${r.i + 1}${r.n.headingText ? ' · ' + r.n.headingText : ''}`, '');
      if (r.n.quote) out.push(quoted(r.n.quote), '');
      if (r.t?.name && r.n.type) out.push('_' + r.t.name + '_', '');
      const all = [r.n, ...r.replies].filter((x) => x.text);
      all.forEach((x, k) => out.push((k ? '↳ ' : '') + under(textOf(x.text)).trim(), ''));
    }
    save(new Blob([out.join('\n').replace(/\n+$/, '\n')], { type: 'text/markdown' }), 'md');
    return;
  }

  if (format === 'html' || format === 'pdf') {
    const esc = (s) => String(s).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
    const body = rows.map((r) => {
      const said = r.said.map((s) => (s.reply ? '<p class="re">' : '<p>') + esc(s.lead) + s.parts.map((p) => (p.ref ? `<a class="to" href="#n${p.ref}" data-to="${p.ref}">→ ${p.ref}</a>` : p.href ? `<a href="${esc(p.href)}" target="_blank" rel="noopener">${esc(p.t)}</a>` : esc(p.t))).join('') + '</p>').join('');
      const pv = r.previews.map((p) => `<figure>${p.canvas ? `<img alt="" src="${p.canvas.toDataURL('image/jpeg', .85)}">` : ''}<figcaption>${esc(p.name)}</figcaption></figure>`).join('');
      return `<section class="row" id="n${r.i + 1}" data-n="${r.i + 1}"><b class="num">${r.i + 1}</b><div class="q">${r.n.headingText ? `<small>${esc(r.n.headingText)}</small>` : ''}${r.n.quote ? `<i style="background:${esc(r.t.color)}">${esc(clipQuote(r.n.quote))}</i>` : ''}</div><div class="said">${said}${pv ? `<div class="pv">${pv}</div>` : ''}</div></section>`;
    }).join('\n');
    const script = [
      'function drawBrackets() {',
      "  var svg = document.getElementById('brackets'), edges = [], lanes = [], out = '';",
      "  document.querySelectorAll('.to').forEach(function (a) {",
      "    var from = +a.closest('.row').dataset.n, to = +a.dataset.to;",
      '    if (from === to) return;',
      '    var lo = Math.min(from, to), hi = Math.max(from, to);',
      '    if (!edges.some(function (e) { return e.lo === lo && e.hi === hi; })) edges.push({ lo: lo, hi: hi });',
      '  });',
      '  edges.sort(function (p, q) { return (p.hi - p.lo) - (q.hi - q.lo); });',
      '  var w = svg.getBoundingClientRect().width;',
      '  edges.forEach(function (e) {',
      '    var k = 0;',
      '    while (lanes[k] && lanes[k].some(function (o) { return e.lo <= o.hi && o.lo <= e.hi; })) k++;',
      '    (lanes[k] = lanes[k] || []).push(e);',
      "    var x = w - 14 - Math.min(k, 7) * 9, y1 = document.getElementById('n' + e.lo).offsetTop + 22, y2 = document.getElementById('n' + e.hi).offsetTop + 22;",
      "    out += '<path d=\"M' + (w - 6) + ' ' + y1 + 'H' + x + 'V' + y2 + 'H' + (w - 6) + '\" fill=\"none\" stroke=\"#8c2f1b\" stroke-width=\"1.5\"/>';",
      '  });',
      '  svg.innerHTML = out;',
      '}',
      "window.addEventListener('load', drawBrackets);",
      "window.addEventListener('resize', drawBrackets);",
      "if (window.matchMedia) matchMedia('print').addEventListener('change', drawBrackets);",
      "window.addEventListener('beforeprint', drawBrackets);",
    ].join('\n');
    const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)} — annotations</title>
<style>
body { margin: 0; background: #fffdf8; color: #1d1b17; font: 16px/1.5 ${SANS}; }
header, main { max-width: 1100px; margin: 0 auto; padding: 0 24px; }
h1 { margin: 40px 0 4px; font: 600 30px ${SERIF}; }
.by { margin: 0 0 12px; color: #6b6558; font-size: 15px; }
.legend span { display: inline-block; margin-right: 18px; font-size: 14px; }
.legend i { display: inline-block; width: 22px; height: 16px; margin-right: 8px; vertical-align: -3px; border: 1px solid rgba(0,0,0,.25); }
main { position: relative; padding-left: 96px; margin-top: 24px; }
.row { display: grid; grid-template-columns: 28px 1fr 1fr; gap: 0 24px; padding: 14px 0; border-top: 1px solid #e6e0d2; }
.num { color: #9a927f; font-size: 12px; padding-top: 4px; }
.q small { display: block; color: #8a8272; font-size: 12px; margin-bottom: 4px; }
.q i { font: italic 17px/1.55 ${SERIF}; padding: 1px 3px; -webkit-box-decoration-break: clone; box-decoration-break: clone; }
.said p { margin: 0 0 .7em; white-space: pre-wrap; }
.said p.re { margin-left: 22px; }
.said a { color: #8c2f1b; }
.to { color: #8c2f1b; text-decoration: none; border-bottom: 1px solid currentColor; }
.pv { display: flex; flex-wrap: wrap; gap: 8px; }
.pv figure { margin: 0; } .pv img { display: block; max-width: 180px; max-height: 110px; border: 1px solid #cfc8b8; }
.pv figcaption { font-size: 11px; color: #8a8272; max-width: 180px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
#brackets { position: absolute; left: 0; top: 0; width: 96px; height: 100%; pointer-events: none; overflow: visible; }
@media print { @page { margin: 14mm; } body { -webkit-print-color-adjust: exact; print-color-adjust: exact; } .row { break-inside: avoid; } }
@media (max-width: 720px) { main { padding-left: 64px; } #brackets { width: 64px; } .row { grid-template-columns: 24px 1fr; } .said { grid-column: 2; } }
</style></head><body>
<header><h1>${esc(title)}</h1><p class="by">${esc(byline)}</p><div class="legend">${legend.map((t) => `<span><i style="background:${esc(t.color)}"></i>${esc(t.name)}</span>`).join('')}</div></header>
<main id="rows"><svg id="brackets" aria-hidden="true"></svg>
${body}
</main>
<script>
${script}
<\/script>
</body></html>
`;
    if (format === 'html') return save(new Blob([html], { type: 'text/html' }), 'html');
    // PDF: the same page, printed from a frame no one sees; the print dialog's "Save as PDF" makes the file, links kept.
    const frame = document.createElement('iframe');
    frame.setAttribute('aria-hidden', 'true');
    frame.style.cssText = 'position:fixed;left:-9999px;top:0;width:1100px;height:800px;border:0';
    frame.onload = () => {
      setTimeout(() => { frame.contentWindow.focus(); frame.contentWindow.print(); setTimeout(() => frame.remove(), 60000); }, 300);
    };
    frame.srcdoc = html;
    document.body.append(frame);
    return;
  }

  const S = 2, W = 1400, M = 72, GAP = 40, LW = 640, RX = M + LW + GAP, RW = W - M - RX;
  const c = document.createElement('canvas'), g = c.getContext('2d');
  const wrap = (text, font, width) => {
    g.font = font;
    const lines = [];
    for (const para of String(text).split('\n')) {
      let line = '';
      for (let word of para.split(/\s+/).filter(Boolean)) {
        while (g.measureText(word).width > width) {   // a word wider than the column: break it
          let k = word.length;
          while (k > 1 && g.measureText(word.slice(0, k)).width > width) k--;
          if (line) { lines.push(line); line = ''; }
          lines.push(word.slice(0, k)); word = word.slice(k);
        }
        const t = line ? line + ' ' + word : word;
        if (line && g.measureText(t).width > width) { lines.push(line); line = word; } else line = t;
      }
      lines.push(line);
    }
    return lines;
  };
  // Measure first, then draw.
  const FQ = `italic 17px ${SERIF}`, FN = `16px ${SANS}`, RI = 22, LHQ = 26, LHN = 23, PH = 110 + 18;
  const top = 150 + (legend.length ? 0 : -30);
  let at = top;
  for (const r of rows) {
    r.qLines = r.n.quote ? wrap(clipQuote(r.n.quote), FQ, LW - 36) : [];
    r.nLines = r.plain.flatMap((x, k) => [...wrap(x, FN, RW - 36 - (k ? RI : 0)).map((t) => ({ t, re: k > 0 })), ...(k < r.plain.length - 1 ? [{ t: '' }] : [])]);
    r.place = r.n.headingText ? wrap(r.n.headingText, `12px ${SANS}`, LW - 36)[0] : '';
    r.pv = r.previews.length ? PH + 8 : 0;
    r.h = Math.max(r.qLines.length * LHQ + (r.place ? 22 : 0), r.nLines.length * LHN + r.pv, 24) + 28;
    r.y = at;
    at += r.h;
  }
  const H = at + 60;
  c.width = W * S; c.height = H * S;
  g.scale(S, S);
  g.fillStyle = '#fffdf8'; g.fillRect(0, 0, W, H);
  g.textBaseline = 'alphabetic';
  g.fillStyle = '#1d1b17'; g.font = `600 30px ${SERIF}`;
  g.fillText(wrap(title, g.font, W - 2 * M)[0], M, 72);
  g.fillStyle = '#6b6558'; g.font = `15px ${SANS}`;
  g.fillText(byline, M, 100);
  let x = M;
  g.font = `14px ${SANS}`;
  for (const t of legend) {
    g.fillStyle = t.color; g.fillRect(x, 118, 22, 16);
    g.strokeStyle = 'rgba(0,0,0,.25)'; g.strokeRect(x + .5, 118.5, 21, 15);
    g.fillStyle = '#1d1b17'; g.fillText(t.name, x + 30, 131);
    x += 30 + g.measureText(t.name).width + 28;
  }
  g.strokeStyle = '#cfc8b8'; g.lineWidth = 1;
  g.beginPath(); g.moveTo(M, top - 8.5); g.lineTo(W - M, top - 8.5); g.stroke();
  for (const r of rows) {
    const y = r.y;
    let ly = y + 14;
    g.fillStyle = '#9a927f'; g.font = `600 12px ${SANS}`;
    g.fillText(String(r.i + 1), M, ly + 14);
    if (r.place) { g.fillStyle = '#8a8272'; g.font = `12px ${SANS}`; g.fillText(r.place, M + 28, ly + 8); ly += 22; }
    g.font = FQ;
    for (const line of r.qLines) {
      g.fillStyle = r.t.color; g.fillRect(M + 26, ly, g.measureText(line).width + 8, LHQ - 2);
      g.fillStyle = '#1d1b17'; g.fillText(line, M + 30, ly + 19); ly += LHQ;
    }
    g.fillStyle = '#9a927f'; g.font = `600 12px ${SANS}`;
    if (r.nLines.length) g.fillText(String(r.i + 1), RX, y + 28);
    g.fillStyle = '#1d1b17'; g.font = FN;
    r.nLines.forEach((line, k) => g.fillText(line.t, RX + 28 + (line.re ? RI : 0), y + 28 + k * LHN));
    // Previews of linked pictures and videos, under the note.
    let px = RX + 28;
    const py = y + 28 + Math.max(r.nLines.length, 1) * LHN - 8;
    for (const p of r.previews) {
      const w = p.canvas ? p.canvas.width : 120;
      if (p.canvas) { g.drawImage(p.canvas, px, py, p.canvas.width, p.canvas.height); g.strokeStyle = '#cfc8b8'; g.strokeRect(px + .5, py + .5, p.canvas.width - 1, p.canvas.height - 1); }
      else { g.fillStyle = '#efe9da'; g.fillRect(px, py, w, 60); g.fillStyle = '#6b6558'; g.font = `600 22px ${SANS}`; g.fillText('▶', px + 8, py + 36); }
      g.fillStyle = '#8a8272'; g.font = `11px ${SANS}`;
      let name = p.name;
      while (name.length > 3 && g.measureText(name).width > Math.max(w, 120)) name = name.slice(0, -2);
      g.fillText(name === p.name ? name : name + '…', px, py + (p.canvas ? p.canvas.height : 60) + 13);
      px += Math.max(w, 120) + 8;
    }
    g.strokeStyle = '#e6e0d2'; g.beginPath(); g.moveTo(M, y + r.h - .5); g.lineTo(W - M, y + r.h - .5); g.stroke();
  }
  // Brackets in the left margin: notes that refer to one another, joined at their numbers.
  g.strokeStyle = '#8c2f1b'; g.lineWidth = 1.5;
  for (const e of bracketLanes(rows, (i) => rows[i].y + 24)) {
    const bx = M - 16 - Math.min(e.lane, 5) * 9;
    g.beginPath(); g.moveTo(M - 8, e.y1); g.lineTo(bx, e.y1); g.lineTo(bx, e.y2); g.lineTo(M - 8, e.y2); g.stroke();
  }
  c.toBlob((blob) => { if (blob) save(blob, 'png'); }, 'image/png');
}


// ---- copying a note (13 November 2026, asked) ----------------------------------------------------------------------
// "copy" under a note puts it on the clipboard with every reply under it (js/copy.js says what is copied and how). Rich
// text by default: the highlight in italics in quotes, the note in bold as the panel draws it, its pictures inside the
// copy (read from this device's copy where there is one, so it works with the hub out of reach), links pointed at the
// hub; the clipboard holds the Markdown beside it for a place that takes plain text. "copy as Markdown" (the notes
// panel's line at the top, kept on this device) copies the Markdown alone.
const copyAs = () => (store.get('copyAs') === 'md' ? 'md' : 'rich');
// Where a link in a copied note opens from elsewhere: a document or a heading in one by the reader's ?doc= address, a
// note by its document's (at its heading), a picture by the file on the hub.
function copyUrl(target, picture) {
  const id = annId(target);
  if (id) {
    const n = notes.find((x) => x.id === id);
    return n && !gateOf(n.doc) ? new URL('/?doc=' + encodeURIComponent(n.doc) + (n.heading ? '#' + n.heading : ''), location.href).href : '';
  }
  const cut = target.indexOf('#');
  let path;
  try { path = decodeURIComponent(cut < 0 ? target : target.slice(0, cut)).replace(/^\.?\//, ''); } catch { return ''; }
  if (!path || gateOf(path)) return '';
  if (picture) return new URL(rawUrl(path), location.href).href;
  return docOf(realPath(path)) ? new URL('/?doc=' + encodeURIComponent(realPath(path)) + (cut < 0 ? '' : target.slice(cut)), location.href).href : '';
}
const copyMoment = (n) => (timed(n) ? '▶ ' + atLabel(n.media) : '');
// A picture as data, to go inside the copy: at most 1600 pixels a side; PNG where the file may be clear or drawn, else JPEG.
async function pictureData(path) {
  if (!isImage(path)) return null;
  const c = await previewOf(path, 1600, 1600);
  return c ? c.toDataURL(/\.jpe?g$/i.test(path) ? 'image/jpeg' : 'image/png', 0.9) : null;
}
async function copyNote(n, mine, btn) {
  const list = copySet(n, mine), md = copyAs() === 'md';
  const markdown = copyMarkdown(list, { url: copyUrl, moment: copyMoment });
  const said = (ok, why = '') => {
    btn.textContent = ok ? 'copied' : 'not copied';
    btn.classList.toggle('bad', !ok);
    if (why) btn.title = why;
    clearTimeout(btn.done);
    btn.done = setTimeout(() => { btn.textContent = 'copy'; btn.classList.remove('bad'); }, ok ? 1600 : 5000);
  };
  // The page's own copy (document.execCommand), for a browser without the clipboard's write: what is given is put on the
  // clipboard as it is, so the pictures there are the hub's addresses, not the pictures.
  const byCommand = (html) => {
    let done = false;
    const put = (e) => { e.preventDefault(); if (html) e.clipboardData.setData('text/html', html); e.clipboardData.setData('text/plain', markdown); done = true; };
    document.addEventListener('copy', put, { once: true });
    try { document.execCommand('copy'); } catch { /* says nothing: done stays false */ }
    document.removeEventListener('copy', put);
    return done;
  };
  const box = el('div');
  if (!md) writeRich(box, list, { html: noteTextHtml, url: copyUrl, moment: copyMoment });
  const plainHtml = md ? '' : box.innerHTML;
  const clip = navigator.clipboard;
  try {
    if (md && clip?.writeText) await clip.writeText(markdown);
    else if (!md && clip?.write && window.ClipboardItem) {
      // The pictures are read while the clipboard waits (a promise in the item keeps the press's permission on Safari).
      const html = (async () => {
        for (const img of box.querySelectorAll('img[data-path]')) {
          const p = notePath(img.dataset.path), data = p && await pictureData(p);
          if (data) img.src = data;
          img.removeAttribute('data-path');
        }
        return new Blob(['<meta charset="utf-8">' + box.innerHTML], { type: 'text/html' });
      })();
      await clip.write([new ClipboardItem({ 'text/html': html, 'text/plain': new Blob([markdown], { type: 'text/plain' }) })]);
    } else if (!byCommand(plainHtml)) throw new Error('This browser gave no way to copy.');
    said(true);
  } catch (e) {
    // Refused (no permission, the page not in front): the page's own copy, which needs no permission, before giving up.
    if (byCommand(plainHtml)) said(true, 'Copied without the pictures inside it (their addresses on the hub instead): ' + (e?.message || e));
    else said(false, 'The browser did not let this be copied: ' + (e?.message || e));
  }
}

// Which highlight a note is on, for the notes panel to put the notes on one highlight together: its words and where
// they are (its anchor, or the engine's on a PDF or a book's page), or its moment of a recording. null for a note on
// nothing in particular.
function passageKey(n) {
  if (timed(n)) return `${n.doc}@${n.media.t}-${n.media.end ?? ''}`;
  if (!n.quote) return null;
  const a = n.anchor, m = n.mg?.anchor;
  const at = a ? `${a.block}:${a.nth || 0}:${a.start || 0}` : m ? `${m.unit}:${m.position?.start ?? ''}` : '';
  return `${n.doc}|${n.quote.replace(/\s+/g, ' ').trim()}|${at}`;
}
function renderNotes(rehighlight = true) {
  const doc = notesDoc(), mine = doc && gateOf(doc) ? [] : notes.filter((n) => n.doc === doc);
  $('mNotes').textContent = 'Notes' + (mine.length ? ` (${mine.length})` : '');
  notesEl.innerHTML = '';
  notesEl.append(notesX);   // first, so it is the corner and what else is on the first line stays beside it
  // Links between annotations: which notes link to which is worked out afresh for this drawing; what was opened (a
  // link, a "linked from" line) stays open while the panel is this document's; the way back, if there is one, is first.
  backIdx = null;
  if (doc !== linksDoc) { linksDoc = doc; openLinks.clear(); openBack.clear(); }
  const wayB = wayButton();
  if (wayB) notesEl.append(wayB);
  if (state.panes.length > 1) {
    const flip = el('button', 'flip', state.notesTop ? 'move notes below' : 'move notes above');
    flip.onclick = () => { state.notesTop = !state.notesTop; applyLayout(); renderNotes(false); save(); };
    notesEl.append(flip);
  }
  // No heading: what is here is this document's, and says so by being here. Export sits on a line of its own, at its end.
  if (mine.length) {
    const head = el('div', 'notesHead'), out = el('select', 'exportNotes');
    notesEl.append(head);
    out.title = 'Save the highlights and notes of this document, oldest first, with the colour legend on top';
    out.setAttribute('aria-label', 'Export the highlights and notes');
    for (const [v, t] of [['', 'export…'], ['png', 'as image (PNG)'], ['html', 'as web page (HTML)'], ['pdf', 'as PDF (print dialog)'], ['md', 'as Markdown (.md)']]) out.append(new Option(t, v));
    out.onchange = () => { const f = out.value; out.value = ''; if (f) exportNotes(mine, f); };
    // How the copy button under each note copies: rich text (the default) or Markdown; kept on this device.
    const as = el('select', 'copyAs');
    as.title = 'What "copy" under a note puts on the clipboard: rich text (the highlight in italics, in quotes; the note in bold; its pictures and links) or Markdown. Kept on this device';
    as.setAttribute('aria-label', 'Copy notes as');
    for (const [v, t] of [['rich', 'copy as rich text'], ['md', 'copy as Markdown']]) as.append(new Option(t, v));
    as.value = copyAs();
    as.onchange = () => { store.set('copyAs', as.value); renderNotes(false); };
    head.append(as, out);   // on the heading's line, at its end, however wide the panel is
  }
  const carry = carryLines(doc);
  if (carry) notesEl.append(carry);
  if (!mine.length) notesEl.append(el('p', 'empty', 'Select text to highlight it, or write a note below.'));
  // Replies are shown under the note they answer, in its thread, oldest first; a reply to a reply goes in the same
  // thread. A reply whose note was removed stands on its own, and says so.
  const byId = new Map(mine.map((n) => [n.id, n]));
  const rootOf = (n) => { let r = n; for (let i = 0; r.replyTo && byId.has(r.replyTo) && i < 50; i++) r = byId.get(r.replyTo); return r; };
  const threads = new Map();
  for (const n of mine) { const r = rootOf(n); if (r !== n) { if (!threads.has(r.id)) threads.set(r.id, []); threads.get(r.id).push(n); } }
  for (const list of threads.values()) list.sort((a, b) => (a.ts < b.ts ? -1 : a.ts > b.ts ? 1 : 0));
  // Notes on one highlight (the same words at the same place: the same anchor, or the same words where there is none;
  // or the same moment of a recording) are one passage: its words once, then each note on them at the same level,
  // oldest first, each with its own time; replies stay under the note they answer. The passage stands where its first
  // note does. A further note on a highlight is made by "+ new annotation" in the flyout (newAnnotation).
  const passages = new Map(), tops = mine.filter((n) => rootOf(n) === n);
  for (const n of tops) {
    const k = passageKey(n) ?? 'note:' + n.id;
    if (!passages.has(k)) passages.set(k, []);
    passages.get(k).push(n);
  }
  for (const list of passages.values()) list.sort(byTime);
  // Newest first here (by when each passage began); the exported image (exportNotes) runs oldest to newest.
  for (const passage of [...passages.values()].sort((a, b) => byTime(a[0], b[0])).reverse())
  for (const [i, top] of passage.entries()) {
    const shared = passage.length > 1;
    for (const n of [top, ...(threads.get(top.id) || [])]) {
      const div = el('div', 'note' + (n === top ? '' : ' replyNote') + (n === top && i > 0 ? ' samePassage' : ''));
      div.dataset.id = n.id;
      // On words or a moment: the words (or the moment) stand out to the left, what is written goes in under them.
      if (n === top && (n.quote || timed(n))) div.classList.add('onWords');
      if (n.quote && (n !== top || i === 0)) {
        const q = el('div', 'quote', n.quote.length > 160 ? n.quote.slice(0, 160) + '…' : n.quote);
        if (n.type) q.style.borderLeftColor = typeOf(n.type).color;
        q.onclick = () => {
          away();
          seekNote(n);
          selectHighlight(n.id);
        };
        div.append(q);
      }
      if (timed(n) && (n !== top || i === 0)) {
        const at = el('button', 'at', '▶ ' + atLabel(n.media));
        at.type = 'button';
        at.title = 'Play from here';
        if (n.type) at.style.borderLeftColor = typeOf(n.type).color;
        at.onclick = () => { away(); seekNote(n); selectHighlight(n.id); };
        div.append(at);
      }
      if (n.id === activeHl) div.classList.add('on');
      if (lost.has(n.id)) div.classList.add('lost');
      if (n.id === linkedTo) div.classList.add('linkedTo');   // a link was followed to this one
      if (n.text) div.append(noteText(n.text, { at: n.id, chain: [n.id] }));
      const fromMark = carriedMark(n);
      if (fromMark) div.append(fromMark);

      const meta = el('div', 'meta');
      // On a passage with more than one note, each says its time as well as its day, so their order can be read.
      meta.append(new Date(n.ts).toLocaleString(undefined, shared ? { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' } : { day: 'numeric', month: 'short' }));
      if (n.replyTo) meta.append(' · ', byId.has(n.replyTo) ? 'reply' : 'reply to a note that was removed');
      if (n.type) meta.append(' · ', typeOf(n.type).name);
      if (n.headingText && !timed(n)) {   // a moment's heading is its time, on the button above
        const where = el('a', '', n.headingText);
        where.href = '#' + n.heading;
        where.onclick = (e) => { e.preventDefault(); seekNote(n); };
        meta.append(' · ', where);
      }
      if (pendingQuote) {
        const attach = el('button', '', n.quote ? 'move to selection' : 'attach selection');
        attach.onclick = async () => { await noteOp({ kind: 'set', id: n.id, fields: { quote: pendingQuote, ...(await pendingPlace()) } }); pendingQuote = ''; dropPendingMg(); renderContext(); loadNotes(); };
        meta.append(attach);
      }
      const edit = el('button', '', 'edit');
      edit.title = n.quote ? 'Change what is written on this highlight' : 'Change this note';
      edit.onclick = () => editNote(n.id);
      if (n.id === editingNote) div.classList.add('replying');
      const answer = el('button', '', 'reply');
      answer.title = 'Write a reply to this, shown under it';
      answer.onclick = () => replyToNote(n.id);
      if (n.id === replyTo) div.classList.add('replying');
      const del = el('button', '', 'delete');
      del.onclick = async () => { if (del.textContent === 'delete') return (del.textContent = 'really delete?'); await noteOp({ kind: 'del', id: n.id }); loadNotes(); };
      const link = el('button', '', 'link');
      link.title = 'Add a link to another highlight or note, in any document, at the end of this one';
      link.onclick = () => askLink({ into: n.id });
      const copy = el('button', 'copyNote', 'copy'), under = n === top ? (threads.get(top.id) || []).length : 0;   // a reply's own, counted when pressed
      copy.title = `Copy ${n.quote ? 'the highlight and ' : ''}this note${under ? ` with the ${under} ${under === 1 ? 'reply' : 'replies'} under it` : n === top ? '' : ' with any reply under it'}, as ${copyAs() === 'md' ? 'Markdown' : 'rich text'} (chosen at the top of the notes)`;
      copy.onclick = () => copyNote(n, mine, copy);
      meta.append(edit, answer, link, copy, del);
      if (looking) {   // a link is being picked for a note written elsewhere: this one can be it
        const here = el('button', 'linkHere', 'link here');
        here.title = 'Put a link to this in the note you were writing';
        here.onclick = () => endLooking(n.id);
        meta.append(here);
      }
      div.append(meta);
      const back = backLine(n);
      if (back) div.append(back);
      notesEl.append(div);
    }
  }
  notesEl.append(renderTypes());
  if (rehighlight) views.forEach((v, i) => (v.surface ? (hlSig.get(v.surface) === marksSig(state.panes[i].active) ? markActive() : highlightAll(v.surface, state.panes[i].active)) : v.pdfMarks?.place()));
  paintRails();
  renderLatest();
}
// The latest notes and highlights from every document, newest first, beside
// the main front page. Pressing one opens its document at that passage.
// A note's text is markdown (noteText): in a line of a list it is its words alone, without the marks that shape it.
const plainMd = (s) => s
  .replace(/^ {0,3}(`{3,}|~{3,}).*$/gm, '')   // the fences of a block of code (the code stays)
  .replace(/^ {0,3}(-{3,}|\*{3,}|_{3,})[ \t]*$/gm, '')   // a rule
  .replace(/^ {0,3}(#{1,6}|>)[ \t]+/gm, '')   // a heading's #, a quote's >
  .replace(/^[ \t]*(?:[-*+]|\d{1,9}[.)])[ \t]+(?:\[[ xX]\][ \t]+)?/gm, '')   // a list item's marker
  .replace(/!?\[([^\]\n]*)\]\((?:[^()\s]|\([^()\s]*\))+\)/g, '$1')   // a link or a picture: its words
  .replace(/(\*\*|__|~~)(?=\S)([^\n]+?)(?<=\S)\1/g, '$2')
  .replace(/(^|[^\w*])\*(?=\S)([^*\n]+?)(?<=\S)\*(?!\w)/g, '$1$2')
  .replace(/(^|[^\w])_(?=\S)([^_\n]+?)(?<=\S)_(?!\w)/g, '$1$2')   // not the _ in a_name
  .replace(/`+([^`\n]+?)`+/g, '$1');
const clip = (s, n) => { const t = plainMd(s).replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n) + '…' : t; };
// Each of the three is a box that folds (`latestBox`), its name and how many are in it on the line that folds it:
// where you were and the recent annotations open, #fav folded, until opened or folded here (kept for this device).
// On a narrow page they leave a strip at the right free, so the page can be scrolled past them there.
// ---- the main front page's pictures (25 October 2026, asked) --------------------------------------------------------
// Up to five pictures from those on the hub (hub.json's "frontPics", the same on every device), over the boxes and the
// title: laid together in rows, each as wide as its shape asks for the row's height (flex-grow by its proportions,
// known once it has loaded), so a wide one and a tall one sit side by side whole, and the rows fill the width. A press
// opens a picture; "pictures…" (or, with none, "+ pictures for the front page") chooses them, in the order chosen.
function drawFrontPics(box) {
  const pics = (config.frontPics || []).filter((p) => docOf(p) && isImage(p) && !gateOf(p));
  box.replaceChildren();
  box.classList.toggle('none', !pics.length);
  for (const p of pics) {
    const fig = el('button', 'fp'), img = el('img');
    fig.type = 'button';
    fig.title = showName(p);
    img.alt = showName(p);
    img.onload = () => { if (img.naturalHeight) fig.style.setProperty('--ar', (img.naturalWidth / img.naturalHeight).toFixed(3)); };
    pictureSrc(p).then((u) => { if (u) img.src = u; });
    fig.append(img);
    fig.onclick = (e) => openDoc(p, { side: e.metaKey || e.ctrlKey || e.altKey });
    box.append(fig);
  }
  const edit = el('button', 'fpEdit', pics.length ? 'pictures\u2026' : '+ pictures for the front page');
  edit.type = 'button';
  edit.title = 'Choose up to five pictures from those on the hub for the front page';
  edit.onclick = chooseFrontPics;
  box.append(edit);
}
function chooseFrontPics() {
  const picked = (config.frontPics || []).filter((p) => docOf(p));
  const all = docs.filter((d) => isImage(d.path) && !gateOf(d.path)).map((d) => d.path);
  showGate('Pictures for the front page', (card) => {
    const say = el('p', 'sub'), find = el('input'), grid = el('div', 'fpChoose'), row = el('div', 'row'), saveB = el('button', 'main', 'Save'), clear = el('button', '', 'none');
    find.type = 'search';
    find.placeholder = 'Find a picture by its name or folder';
    find.setAttribute('aria-label', find.placeholder);
    const cells = new Map();
    const paint = () => {
      say.textContent = all.length ? `${picked.length} of 5 chosen, shown in the order chosen. Press one to choose it, again to let it go.` : 'There are no pictures on the hub yet.';
      for (const [p, b] of cells) { const n = picked.indexOf(p); b.classList.toggle('on', n >= 0); b.querySelector('b').textContent = n >= 0 ? String(n + 1) : ''; b.disabled = n < 0 && picked.length >= 5; }
    };
    for (const p of all) {
      const b = el('button', 'fpPick'), img = el('img');
      b.type = 'button';
      b.title = p;
      img.alt = '';
      b.append(img, el('b'));
      b.fill = async () => { const u = await pictureSrc(p); if (u) img.src = u; };
      coverSeen.observe(b);
      b.onclick = () => { const n = picked.indexOf(p); if (n >= 0) picked.splice(n, 1); else if (picked.length < 5) picked.push(p); paint(); };
      cells.set(p, b);
      grid.append(b);
    }
    find.oninput = () => { const q = find.value.trim().toLowerCase(); for (const [p, b] of cells) b.hidden = !!q && !p.toLowerCase().includes(q); };
    saveB.onclick = async () => {
      saveB.disabled = true;
      try { config = ours(await api('/api/config', 'PUT', { frontPics: picked })); store.set(configSlot(), config); closeGate(); for (let i = 0; i < views.length; i++) for (const b of views[i].body.querySelectorAll('.frontPics')) drawFrontPics(b); }
      catch (e) { say.textContent = e.offline ? 'The pictures are kept on the hub: it is out of reach just now.' : e.message; saveB.disabled = false; }
    };
    clear.onclick = () => { picked.length = 0; paint(); };
    row.append(saveB, clear);
    card.classList.add('wide');
    card.append(say, find, grid, row);
    paint();
  }, true);
}
const LATEST_OPEN = { where: true, recent: true, tags: false };
function latestBox(box, id, label, count, rows) {
  const open = { ...LATEST_OPEN, ...(state.latestOpen || {}) }[id];
  const fold = el('details'), head = el('summary');
  fold.open = open;
  head.append(el('span', '', label));
  if (count) head.append(el('small', '', String(count)));
  fold.append(head, ...rows);
  fold.ontoggle = () => { if (fold.open === open) return; state.latestOpen = { ...(state.latestOpen || {}), [id]: fold.open }; save(); };
  box.replaceChildren(fold);
}
function renderLatest() {
  const cut = clip;
  // At the top of the main front page: where the reader was, and the last note (see whereParts).
  for (const box of document.querySelectorAll('.latest.where')) {
    const parts = whereParts();
    box.hidden = !parts.length;
    latestBox(box, 'where', 'Where you were', 0, parts.map((p) => whereRow(p)));
  }
  for (const box of document.querySelectorAll('.latest:not(.favs, .where)')) {
    const recent = notes.filter((n) => docOf(n.doc) && !gateOf(n.doc)).sort((x, y) => (y.ts > x.ts ? 1 : y.ts < x.ts ? -1 : 0)).slice(0, 15);
    box.hidden = !recent.length;   // an empty box says nothing worth its room
    latestBox(box, 'recent', 'Recent annotations', recent.length, recent.map((n) => {
      const row = el('div', 'tick');
      row.dataset.id = n.id;
      row.tabIndex = 0;
      row.setAttribute('role', 'button');
      if (n.type) row.style.borderLeftColor = typeOf(n.type).color;
      if (n.quote) row.append(el('div', 'quote', '“' + cut(n.quote, n.text ? 70 : 120) + '”'));
      if (n.text) row.append(el('div', 'said', cut(n.text, 120)));
      row.append(el('div', 'meta', new Date(n.ts).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) + (n.replyTo ? ' · reply' : '') + (timed(n) ? ' · ' + atLabel(n.media) : '') + ' · ' + titleOf(docOf(n.doc))));
      row.onclick = async () => { await openDoc(n.doc); showNote(n.id); };
      return row;
    }));
  }
  // Beside them, the tags (asked: in the place #fav had): every tag a mark, #fav first; pressing one lists what is
  // under it (its picture, its name, keep and →), pressing it again puts the list away. The mark open is kept.
  for (const box of document.querySelectorAll('.latest.tagbox')) {
    const every = tagsShown(true);
    box.hidden = !every.length;
    if (!every.length) continue;
    const fav = every.find((x) => x.tag === FAV), marks = [...(fav ? [fav] : []), ...every.filter((x) => x !== fav)];
    const chips = el('div', 'chips'), listing = el('div', 'listing');
    const open = marks.find((x) => x.tag === state.frontTag) ? state.frontTag : null;
    for (const t of marks) {
      const c = el('button', '', '#' + t.tag);
      c.type = 'button';
      c.dataset.tag = t.tag;
      c.setAttribute('aria-pressed', t.tag === open);
      c.append(el('small', '', ' ' + tagCount(t)));
      c.onclick = () => { forgetTagScrolls('front'); state.frontTag = t.tag === open ? null : t.tag; save(); renderLatest(); };
      chips.append(c);
    }
    const t = marks.find((x) => x.tag === open);
    if (t) {
      const g = t.group || t, items = el('div', 'tag-items'), pressed = [...chips.children].find((c) => c.dataset.tag === open);
      // As in the file list (holdTagScroll): the marks on one line, the list under them scrolled by itself, its foot under it.
      chips.classList.add('one-row');
      holdTagScroll(chips, `front|marks|${g.tag}`, 'scrollLeft', () => showMark(chips, pressed));
      items.setAttribute('role', 'group');
      items.setAttribute('aria-label', `What is under #${g.tag}`);
      holdTagScroll(items, `front|items|${g.tag}`, 'scrollTop');
      const row = (item, label, tag) => {
        const r = el('div', 'tick tagged'), acts = el('span', 'acts');
        r.tabIndex = 0;
        r.setAttribute('role', 'button');
        Object.assign(r.dataset, { target: item.target, label: item.label || '' }, tag ? { tag } : {});
        acts.append(...tagLineButtons(item, renderLatest));
        r.append(targetThumb(item.target), el('div', 'said', label), acts);
        r.onclick = (e) => openRef(item.target, e.metaKey || e.ctrlKey || e.altKey);
        return r;
      };
      const shown = [...g.items].reverse().filter((item) => { try { return !gateOf(decodeURIComponent(item.target.split('#')[0])); } catch { return true; } });
      items.append(...shown.map((item) => row(item, shownLabel(item), g.tag)), ...(t.files || []).map((p) => row({ target: encPath(p) }, titleOf(docOf(p)))));
      if (items.children.length) listing.append(items);
      const page = el('button', 'qlink', `#${g.tag}'s page`), more = tagAddBtn(g.tag, 'qlink', '+ add…');
      page.onclick = () => openDoc(tagPath(g.tag));
      const foot = el('div', 'foot');
      foot.append(page, ' ', more);
      listing.append(foot);
    }
    latestBox(box, 'tags', 'Tags', marks.length, [chips, listing]);
  }
}

// Wrap each note's quote in <mark>. Matching ignores whitespace so a selection
// that crossed paragraphs or inline formatting still finds its place.
// ---- anchors: where in a document a highlight belongs ---------------------------
// A highlight used to be found by its words alone, so words that occur twice
// were always marked at the first place. It now carries an anchor as well:
//
//   block, nth   the block it is in (a paragraph, heading, list item, cell):
//                a hash of the block's letters and digits, and which one of
//                the blocks with that hash (0 for the first)
//   start        how far into the block it begins, counted in characters
//                that are not spaces
//   before, after   the few characters on either side
//   prev, next      the first 8 hex digits of the hashes of the blocks before
//                   and after (left out at either end)
//
// Placing one: the block and offset if the words are still there (where copies
// of the paragraph have them, the one between the anchor's neighbours, then the
// one whose surroundings fit best, then its nth: a copy added before it would
// otherwise take the highlight); otherwise every place the words occur,
// choosing the one whose surroundings fit best; otherwise (a note from before
// anchors) the first place under its heading.
// These are the document engine's text anchors (marginalia-engine/anchor and /html, loaded at the top of this file),
// checked against its cases (anchor-vectors.json: test/anchors.mjs here, and server-cpp's build/anchors for the
// server, which includes the engine's marginalia-anchor.hpp). Neither keeps a copy.
// A highlight that cannot be placed is said to be lost, not dropped.
const lost = new Set();   // highlights whose words were not found in the document as it is now
// Where the text now selected is: { anchor, map, start, length } (the anchor to add to a note, and the place in the
// page's map it was worked out from); null if it cannot be worked out.
function pendingSpot() {
  const p = pendingAt;
  if (!p || !pendingQuote || !p.article.isConnected) return null;
  try { return pointAnchor(p.article, p.node, p.offset, pendingQuote); } catch { return null; }
}
// The heading a note was made under, in the page: where a highlight with nothing better to go by is looked for first.
function headingIn(article, slug) {
  try { return (slug && article.querySelector(`[data-slug="${CSS.escape(slug)}"]`)) || null; } catch { return null; }
}
// Where a note's words are in a page's map (domMap): { start, length }, or null if they are not there.
const placeIn = (map, n, article) => locate(map, { quote: n.quote, anchor: n.anchor, after: headingIn(article, n.heading) });
// What the highlights on a page are drawn from (where, their colour, whether written on or answered, for the margin's
// counts): when it is as it was when they were last drawn there, a redraw of the notes leaves the page alone. Putting
// them in again walks the whole page (the engine's domMap): about 110 ms for 150 highlights, each time a note changed.
const hlSig = new WeakMap();   // a page's article -> marksSig when its highlights were drawn
const marksSig = (path) => JSON.stringify(notes.filter((n) => n.doc === path && (n.quote || n.replyTo)).map((n) => [n.id, n.quote, n.anchor, n.mg?.anchor, n.type && typeOf(n.type).color, n.heading, !!n.text, n.replyTo]));
function highlightAll(article, path) {
  hlSig.set(article, marksSig(path));
  clear(article);   // first, so a book's page is measured as it is without marks (bookSpot)
  const mine = notes.filter((n) => n.doc === path && n.quote);
  // On a page of a book the engine's word on where a highlight is comes first, where it has one (see placeBookMarks):
  // its offsets are in the page's whole text, and are turned into the map's.
  const book = mine.some((n) => n.mg?.anchor) ? bookSpot(article, path) : null;
  const marks = mine.map((n) => {
    const at = book && n.mg?.anchor ? mgPlaces.get(n.id)?.at : null;
    return {
      id: n.id, quote: n.quote, anchor: n.anchor, color: n.type ? typeOf(n.type).color : '', after: headingIn(article, n.heading),
      place: at && at.unit === book.unit ? (map) => { const start = rawAt(map, book, at.start); return { start, length: rawAt(map, book, at.end) - start }; } : null,
    };
  });
  const gone = new Set(highlight(article, marks).lost);
  for (const n of mine) if (gone.has(n.id)) lost.add(n.id); else lost.delete(n.id);
  // In a frame the reader's style sheet does not reach: the marks carry their look themselves.
  if (article.ownerDocument !== document) {
    for (const m of article.querySelectorAll('mark[data-note]')) { m.style.background ||= '#fbeeb0'; m.style.color = '#1d1b16'; m.style.cursor = 'pointer'; }
  }
  for (const d of notesEl.querySelectorAll('.note')) d.classList.toggle('lost', lost.has(d.dataset.id));
  marginCounts(article, path);
  markActive();
  if (isBookPage(path) && mine.some((n) => n.mg?.anchor && mgPlaces.get(n.id)?.exact !== n.mg.anchor.quote?.exact)) placeBookMarks(article, path);   // a highlight the engine has not been asked about yet
}
// The first character of a page's map at or after `offset` in the page's whole text (what the engine counts in).
function rawAt(map, book, offset) {
  const rawOf = (k) => book.raw.starts.get(map.at[k][0]) + map.at[k][1];
  let lo = 0, hi = map.at.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (rawOf(mid) < offset) lo = mid + 1; else hi = mid; }
  return lo;
}
// In the margin beside each paragraph that has notes written on it: how many (with the replies to them). A highlight
// with nothing written shows as its colour already and is not counted. The number is drawn by the style sheet from an
// attribute of the paragraph, not put into its text, so no highlight's place in the text moves. Pressing it opens the
// notes at them. Counted again whenever the highlights are drawn.
const COUNTED = 'p, li, h1, h2, h3, h4, h5, h6, blockquote, dd, dt, figcaption';
function marginCounts(article, path) {
  for (const b of article.querySelectorAll('[data-notes]')) { delete b.dataset.notes; delete b.dataset.noteIds; }
  const said = new Set(notes.filter((n) => n.doc === path && n.text).map((n) => n.id));
  for (const n of notes) if (n.doc === path && n.replyTo && said.has(n.replyTo)) said.add(n.id);
  const at = new Map();   // paragraph -> the ids of the notes on it
  for (const m of article.querySelectorAll('mark[data-note]')) {
    const id = m.dataset.note;
    if (!said.has(id)) continue;
    const b = m.closest(COUNTED);
    if (!b || !article.contains(b) || b.closest('pre, table')) continue;   // a code block or a table scrolls, and would hide it
    if (!at.has(b)) at.set(b, new Set());
    at.get(b).add(id);
    for (const r of notes) if (r.replyTo === id && r.doc === path) at.get(b).add(r.id);
  }
  for (const [b, ids] of at) { b.dataset.notes = ids.size; b.dataset.noteIds = [...ids].join(' '); }
  if (article.countsWired) return;
  article.countsWired = true;
  article.addEventListener('click', (e) => {
    const b = e.target.closest?.('[data-notes]');
    if (!b || e.clientX < b.getBoundingClientRect().right - 2) return;   // the number sits past the paragraph's right edge
    e.preventDefault();
    e.stopPropagation();
    if (phone.matches) { if (!document.body.classList.contains('m-right')) drawer('right'); }   // drawer() toggles: out already (beside the page on a phone on its side), it stays
    else if (!state.notesOpen) setNotesOpen(true);
    const entries = b.dataset.noteIds.split(' ').map((id) => notesEl.querySelector(`.note[data-id="${CSS.escape(id)}"]`)).filter(Boolean);
    entries[0]?.scrollIntoView({ block: 'nearest' });
    for (const d of entries) flash(d);
  }, true);
}
// ---- live reload when files change on disk --------------------------------------
let events = null;
let asking = 0;
function listen() {
  events?.close();
  if (hub.url) {
    clearInterval(asking);
    asking = setInterval(() => { if (net.online && !document.hidden && !gateOpen()) { loadDocs(); loadNotes({ quiet: true }); } }, 60000);
    return;
  }
  events = new EventSource('/api/events');
  events.onerror = probe;
  events.onopen = () => setOnline(true);
  events.onmessage = onFileChange;
  events.addEventListener('storage', invalidateStorage);
}
// Changes come in bursts (a folder of files uploaded, a notes file rewritten
// twice), and every list fetched means the server looks over the whole folder,
// which takes a while for a large one. So changes are gathered for a quarter of a
// second and dealt with together, and while they keep coming (another device
// uploading a thousand files, one at a time) the list is fetched at most once
// every three seconds. During this page's own upload nothing is fetched: it
// fetches the list once at the end. Another workspace opened on the hub is
// said at once.
const changedFiles = new Set();
let changeTimer = 0, changesApplied = 0, uploading = false;
function onFileChange(e) {
  invalidateStorage();
  const said = JSON.parse(e.data);
  if (said.workspace) { if (said.workspace !== config.workspace) workspaceMoved(); return; }
  changedFiles.add(said.file);
  if (!changeTimer && !uploading) changeTimer = setTimeout(applyChanges, Math.max(250, changesApplied + 3000 - Date.now()));
}
async function applyChanges() {
  changeTimer = 0;
  changesApplied = Date.now();
  const files = [...changedFiles];
  changedFiles.clear();
  if (files.some((f) => f.endsWith('notes.json'))) loadNotes({ quiet: true });
  const others = files.filter((f) => !f.endsWith('notes.json'));
  if (!others.length) return;
  // The settings but the tags and the collections, which are redrawn by their own (groupsChanged, collectionsChanged).
  const rest = () => JSON.stringify({ ...config, tags: 0, groups: 0, collections: 0 }), was = rest();
  if (others.some((f) => f === 'hub.json' || f === config.front || f === 'FRONTPAGE.md')) await loadConfig();
  // hub.json written by this page itself (the collections or the tags it sent) comes back as a change too, and one
  // made elsewhere may touch only the tags or the collections: neither redraws the pages. Redrawing them threw away
  // what was being done there, a drag along a timeline among them (REVIEW.md 74).
  const settings = others.includes('hub.json') && rest() !== was;
  if (others.includes('hub.json')) { groupsChanged(); collectionsChanged(); sheetsChanged(); thumbsOffChanged(); folderPicksChanged(); alikeIdx = null; }
  if (others.every((f) => f === 'hub.json') && !settings) return;
  await loadDocs();
  if (editing) return;
  if (settings) return locksChanged();   // settings changed elsewhere, locks among them: redraw whatever they now hide or show
  for (let i = 0; i < state.panes.length; i++) {
    // A document that changed is drawn again; so is a collection's page, whose members are whatever the list now holds.
    if (!others.includes(state.panes[i].active) && !isCollPath(state.panes[i].active)) continue;
    renderTabs(i);
    await showDoc(i, null, true);
    if (i === state.active) renderOutline();
  }
}

// Keep a copy of the page itself, so the reader opens without the server (see sw.js).
// Browsers allow this on HTTPS and on localhost only.
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch(() => {});
  // The page shown came from the copy kept here; the worker has since fetched a changed one.
  navigator.serviceWorker.addEventListener('message', (e) => { if (e.data?.type === 'page-updated') $('fresh').hidden = false; });
}
$('fresh').onclick = () => location.reload();
$('moved').onclick = () => { location.href = '/'; };

(async function init() {
  // Private copies first: if they are encrypted, ask for the passphrase.
  if (local.start() === 'locked') await askUnlock();
  else await local.load();
  // A value that could not be kept, or is kept after all (the larger store took it): said, or unsaid, at once.
  let netDue = false;
  local.onUnsaved(() => { if (!netDue) { netDue = true; queueMicrotask(() => { netDue = false; try { renderNet(); } catch {} }); } });
  // Which hub to look at: this one, or the other one this device was pointed at last.
  hubs = store.get('hub:list') || [];
  hub = hubs.find((h) => h.url === store.get('hub:at')) || HOME;
  renderHubs();
  loadHubs();
  // Then find out whether the server knows this device.
  try {
    const r = await call('/api/session', { quiet: true, wait: 8000 });
    if (r.status === 401) return askToPair();
    if (r.ok) session = await r.json();
  } catch { /* not reachable: carry on with what is on this device */ }
  // What the start needs besides the settings: the list of files and the notes. Asked for together with them, not one
  // after another: each answer is a round trip of its own, and the page waits on all three.
  const early = { docs: api('/api/docs').catch(() => null), notes: api('/api/notes').catch(() => null) };
  try { await loadConfig(); }
  catch (e) {
    if (pairing) return;
    $('panes').replaceChildren(problemBox(e, e.offline ? (hub.url ? `“${hub.name}” is not reachable, and nothing from it is kept on this device yet` : 'The server is not reachable, and nothing from it is kept on this device yet') : 'The reader could not start'));
    if (hub.url) $('panes').append(homeButton());
    return;
  }
  adoptLook();
  listen();
  loadWorkspaces();
  loadUploadLimit();
  const wasAt = store.get('where:' + config.root), awayFor = Date.now() - (store.get('seenAt:' + config.root) || Date.now());
  markSeen();
  refused = store.get('refused:' + config.root) || [];
  outbox = store.get('outbox:' + config.root) || [];
  loadQueue();
  loadGroups();
  loadCollections();
  loadSheets();
  loadThumbsOff();
  loadFolderPicks();
  pendingFiles = store.get('pending:' + config.root) || [];
  kept = new Set(((await idb.keys('docs')) || []).filter((k) => k.startsWith(config.root + '|')).map((k) => k.slice(config.root.length + 1)));
  if (kept.size || matchMedia('(display-mode: standalone)').matches) askDurable();
  // PDFs kept before what draws them was kept with them (it was kept only once a PDF had been opened): kept now, behind the start.
  // Files of links kept before their galleries were kept with them: kept now, behind the start.
  if (net.online && !hub.url) setTimeout(async () => { for (const p of [...kept]) if (net.online && docOf(p)?.links && !(await cardsKept(p))) await keepCards(p); }, 5000);
  // Pages that run (runsItself) kept before their answer was kept too: caught up the same way.
  if (net.online && !hub.url) setTimeout(async () => { for (const p of [...kept]) if (net.online && isHtml(p) && !isBookPage(p) && !(await pageKept(p)) && (await askPolicy(p))) await keepPage(p); }, 7000);
  if (net.online && [...kept, ...pendingFiles.map((f) => f.path)].some(isPdf)) setTimeout(() => keepViewer().then((ok) => { if (ok !== true && !ok?.offline) noteRefusal(ok, 'what draws a PDF'); }), 3000);
  setTimeout(catchUpParts, 8000);
  setTimeout(() => learnBookFronts().catch(() => {}).then(learnBookStarts), 5000);
  try { notes = outbox.some((op) => op.kind !== 'file') ? store.get('notes:' + config.root) || [] : (await early.notes) || await api('/api/notes'); seeStamps(notes); saveLocal(); }
  catch { notes = store.get('notes:' + config.root) || []; }
  await loadDocs(early.docs);

  const saved = store.get('layout:' + config.root);
  if (saved?.panes?.length) state = { ...state, ...saved, opened: (saved.opened || []).filter((k) => k.startsWith(':cat:') || k === ':colls' || k === ':unfiled'), groupsOpen: [] };   // every folder, subfolder and group starts closed, whatever was open last time
  learnAside();
  for (const p of state.panes) {
    p.tabs = p.tabs.filter(docOf);
    if (!p.tabs.includes(p.active)) p.active = p.tabs[0] || null;
  }
  state.panes = state.panes.filter((p, i) => i === 0 || p.tabs.length).slice(0, 2);
  state.active = Math.min(state.active, state.panes.length - 1);
  if (!state.panes[0].tabs.length) {
    const first = docs.find((d) => d.front) || docs.find((d) => !d.side) || docs[0];
    if (first) state.panes[0] = { tabs: [first.path], active: first.path };
  }
  setNotesOpen(state.notesOpen);
  setSideOpen(state.sideOpen);
  applySeek();
  renderTree();
  await buildPanes();

  const want = new URLSearchParams(location.search).get('doc');
  const hash = decodeURIComponent(location.hash.slice(1));
  if (want && docOf(want) && want !== activeDoc()) await openDoc(want, { hash, starting: true });
  else { if (want && hash) goTo(state.active, hash); chrome(); }
  focusTree();   // the list starts short, at where you are
  renderNet();
  flush(); // anything left waiting from last time
  if (awayFor > AWAY) setTimeout(() => showWhereWas(wasAt), 1200);
})().catch(showProblem);
