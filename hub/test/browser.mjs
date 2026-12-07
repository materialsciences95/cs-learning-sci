// The reader in a browser: checks run against a hub of its own, on a scratch copy of the sample made under
// server-cpp/build/browser-test/ (ignored by git), never the live workspace. It needs the server built
// (cd server-cpp && make) and a Chrome, Edge or Chromium on this machine: playwright-core, a dev dependency, drives it
// and downloads nothing.
//
//   npm run test:browser                 every check (npm run test:browser:win on Windows)
//   node test/browser.mjs notes tabs     only those whose names start so
//
// HUB_TEST_BROWSER=<path> names the browser to use; otherwise Chrome, then Edge, then Playwright's own Chromium if one
// is installed. HUBD=<path> tests another copy of the server than server-cpp/hubd. HUB_TEST_PORT moves it off 4420.
// The scratch folder is left in place when a check fails, to look at.
import { chromium } from 'playwright-core';
import { spawn, spawnSync } from 'node:child_process';
import { appendFileSync, chmodSync, cpSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pbkdf2Sync } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { barsOut } from './phone-bars.mjs';
import { covered, mark } from './cover.mjs';   // HUB_TEST_COVER=<folder>: which code each check runs (test:map)
import Weave from '../js/weave.js';

const here = dirname(fileURLToPath(import.meta.url)), hubDir = resolve(here, '..'), repo = resolve(hubDir, '..');
const win = process.platform === 'win32';
const work = join(repo, 'server-cpp', 'build', 'browser-test'), ws = join(work, 'ws'), state = join(work, 'state'), spaces = join(work, 'workspaces');
const revealer = join(repo, 'server-cpp', 'build', 'reveal-stand-in.sh'), revealed = join(repo, 'server-cpp', 'build', 'revealed.txt');   // outside `work`, which is made afresh
const port = Number(process.env.HUB_TEST_PORT || 4420), base = `http://localhost:${port}`;
const only = process.argv.slice(2).filter((a) => !a.startsWith('--'));

// ---- the scratch workspace ----------------------------------------------------------------
function prepare() {
  rmSync(work, { recursive: true, force: true });
  mkdirSync(work, { recursive: true });
  cpSync(join(repo, 'sample'), ws, { recursive: true });
  mkdirSync(join(ws, 'notes'), { recursive: true });
  writeFileSync(join(ws, 'notes', 'notes.json'), '[]\n');
  // Folders three deep, for the file list.
  for (const f of ['shelf/notes-a/deep/inner.md', 'shelf/notes-a/deep/inner2.md', 'shelf/notes-a/one.md', 'shelf/notes-a/two.md', 'shelf/notes-b/x.md', 'shelf/notes-b/y.md', 'shelf/top.md']) {
    mkdirSync(dirname(join(ws, f)), { recursive: true });
    writeFileSync(join(ws, f), `# ${f.split('/').pop().replace('.md', '')}\n\nSome text to read in ${f}.\n`);
  }
  // Four pictures in a folder of their own, for the lightbox (its ×, swiping, up).
  mkdirSync(join(ws, 'trips', 'pictures'), { recursive: true });
  for (let i = 1; i <= 4; i++) writeFileSync(join(ws, 'trips', 'pictures', `photo-${i}.png`), Buffer.from(PNG, 'base64'));
  writeFileSync(join(ws, 'trips', 'notes.md'), '# Trip notes\n\nWhere we went.\n');
  mkdirSync(join(ws, 'gonefolder', 'inner'), { recursive: true });
  writeFileSync(join(ws, 'gonefolder', 'FRONTPAGE.md'), '# Gone folder\n\nA folder to remove.\n');
  mkdirSync(join(ws, 'shelf', 'find'), { recursive: true });
  writeFileSync(join(ws, 'shelf', 'find', 'find.html'), '<!doctype html><html><head><meta charset="utf-8"><title>Find</title></head><body><h1>Find here</h1><p>Alpha beta gamma.</p><p>And Beta again, in a <b>second</b> paragraph.</p></body></html>');
  writeFileSync(join(ws, 'gonefolder', 'inner', 'a.md'), '# A\n\nText.\n');
  // What must not act: markup that tries to run, and a page with a script.
  writeFileSync(join(ws, 'attack.md'), '# Attack\n\n<img src="x" onerror="window.__ran = 1">\n\n<script>window.__ran = 2</script>\n\nPlain text after.\n');
  writeFileSync(join(ws, 'attack.html'), '<html><body><h1>Page</h1><script>parent.__ran = 3</script></body></html>\n');
  writeFileSync(join(ws, 'fonts.pdf'), pdfNeedingData());
  writeFileSync(join(ws, 'shelf', 'find', 'pages.pdf'), pdfWithPages());
  // A web page with a look of its own, whose highlighted paragraph will be copied in above it.
  writeFileSync(join(ws, 'styled.html'), STYLED(''));
  // Gauntlet pages (the "gauntlet pages" check): one as the workbook's Export HTML saves it (its styles inside, a ◐
  // checkbox, no script) and one of its site, which links to an assets/ folder that is not beside it.
  mkdirSync(join(ws, 'gauntlet'), { recursive: true });
  writeFileSync(join(ws, 'gauntlet', 'export.html'), '<!doctype html><html lang="en" data-skin="dots" data-theme="light"><head><meta charset="utf-8"><title>M1 · Gauntlet</title>' +
    '<style>:root { --bg: rgb(250, 250, 250); } :root[data-skin="dots"] { --bg: rgb(1, 2, 3); } :root[data-theme]:where(:has(.theme-switch:checked)) { --bg: rgb(9, 9, 9); } :root[data-skin="dots"][data-theme]:where(:has(.theme-switch:checked)) { --bg: rgb(4, 5, 6); } body { background: var(--bg); }</style></head>' +
    '<body><input class="theme-switch" type="checkbox" id="theme-switch"><label class="theme-switch-label" for="theme-switch">◐</label><main data-module="I-M1"><h1>Exported</h1><p>An exported module.</p></main></body></html>');
  writeFileSync(join(ws, 'gauntlet', 'site.html'), '<!doctype html><html lang="en" data-skin="dots"><head><meta charset="utf-8"><title>M2 · Gauntlet</title><link rel="stylesheet" href="assets/app.css"></head>' +
    '<body><header class="topbar"><button data-action="skin"></button><button data-action="theme">◐</button></header><main data-module="I-M2"><h1>Of the site</h1><p>A module of the site.</p></main></body></html>');
  // Twenty seconds of silence to put notes on, and, where ffmpeg is installed, six seconds of video.
  mkdirSync(join(ws, 'media'), { recursive: true });
  writeFileSync(join(ws, 'media', 'quiet.wav'), silence(20));
  writeFileSync(join(ws, 'media', 'quiet2.wav'), Buffer.concat([silence(20).subarray(0, 44), Buffer.from([129]), silence(20).subarray(45)]));   // a second track, for the crossfade: not the same bytes, which would be one track (step 8b)
  // A folder with one picture among other things (a paper that will not open, a sound file with no artwork, a note),
  // and an album (a picture and nothing else but sound): for "a file does not take its folder's picture".
  mkdirSync(join(ws, 'inbox', 'mixbox'), { recursive: true });
  mkdirSync(join(ws, 'inbox', 'album'), { recursive: true });
  writeFileSync(join(ws, 'inbox', 'mixbox', 'cover.png'), Buffer.from(PNG, 'base64'));
  writeFileSync(join(ws, 'inbox', 'mixbox', 'paper.pdf'), 'not a PDF at all\n');
  writeFileSync(join(ws, 'inbox', 'mixbox', 'voice.wav'), silence(1));
  writeFileSync(join(ws, 'inbox', 'mixbox', 'jotting.md'), '# Jotting\n\nA line of words.\n');
  writeFileSync(join(ws, 'inbox', 'album', 'cover.png'), Buffer.from(PNG, 'base64'));
  writeFileSync(join(ws, 'inbox', 'album', 'one.wav'), silence(1));
  writeFileSync(join(ws, 'inbox', 'album', 'two.wav'), silence(1));
  // A folder elsewhere on this computer, to be shown where it is (not copied).
  mkdirSync(join(work, 'elsewhere', 'Songs'), { recursive: true });
  writeFileSync(join(work, 'elsewhere', 'Songs', 'about.md'), '# About these songs\n\nRead where they are.\n');
  writeFileSync(join(work, 'elsewhere', 'Songs', 'hum.wav'), silence(2));
  // Clips as Focus Aid exports them: markdown with front matter whose tags the hub takes as tags (the "tags from files" check).
  mkdirSync(join(ws, 'Focus Aid clips', 'desk', '2026-04'), { recursive: true });
  writeFileSync(join(ws, 'Focus Aid clips', 'desk', '2026-04', 'q_a.md'), '---\nid: q_a\ntags: [linear-algebra, eigen]\n---\n# A clip about eigenvalues\n\nAn eigenvector is a direction that a matrix only stretches, never turns.\n');
  writeFileSync(join(ws, 'Focus Aid clips', 'desk', '2026-04', 'q_b.md'), '---\nid: q_b\ntags:\n  - eigen\n---\n# Another clip\n\nThe eigenvalue is how much the eigenvector is stretched by the matrix.\n');
  spawnSync('ffmpeg', ['-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc=duration=6:size=160x120:rate=10', '-c:v', 'libvpx', '-b:v', '100k', join(ws, 'media', 'clip.webm')], { stdio: 'ignore' });
}
// A picture, 8 × 6 pixels of one colour.
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAGCAIAAABxZ0isAAAAEUlEQVR4nGOw6TmBFTEMpAQA4JFLAUrew4UAAAAASUVORK5CYII=';
// The page the "pages in theme" check uses; `copy` goes in above everything else.
const PARA = 'A long paragraph, whose words are highlighted somewhere in the middle of it and nowhere near its edges.';
function STYLED(copy) {
  return '<!doctype html><html><head><style>body { background: rgb(255, 250, 240); color: rgb(200, 0, 0); } a { color: rgb(0, 128, 0); }</style></head>' +
    `<body>${copy}<h1>A styled page</h1><p>Opening, with <a href="#x">a link</a>.</p><p id="orig">${PARA}</p><p>Closing.</p></body></html>\n`;
}
// The text anchors the reader uses: the document engine's, as installed (see test/anchors.mjs).
const readerAnchors = () => import(pathToFileURL(join(hubDir, 'node_modules', 'marginalia-engine', 'dist', 'anchor.js')).href);

// A WAV file of `seconds` of silence: 8000 samples a second, 8 bits, one channel.
function silence(seconds) {
  const n = 8000 * seconds, b = Buffer.alloc(44 + n, 128);
  b.write('RIFF', 0, 'latin1'); b.writeUInt32LE(36 + n, 4); b.write('WAVEfmt ', 8, 'latin1');
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(8000, 24); b.writeUInt32LE(8000, 28); b.writeUInt16LE(1, 32); b.writeUInt16LE(8, 34);
  b.write('data', 36, 'latin1'); b.writeUInt32LE(n, 40);
  return b;
}
// A one-page PDF whose text needs PDF.js's own data: a Symbol line, a Japanese line in a predefined CMap, a plain line.
function pdfNeedingData() {
  const objs = [];
  const add = (s) => objs.push(Buffer.isBuffer(s) ? s : Buffer.from(s, 'latin1'));
  const content = 'BT /F1 24 Tf 72 700 Td (abg) Tj ET BT /F2 24 Tf 72 640 Td <82a082a282a4> Tj ET BT /F3 18 Tf 72 580 Td (Plain words) Tj ET';
  add('<< /Type /Catalog /Pages 2 0 R >>');
  add('<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  add('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R /F2 6 0 R /F3 8 0 R >> >> >>');
  add(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
  add('<< /Type /Font /Subtype /Type1 /BaseFont /Symbol >>');
  add('<< /Type /Font /Subtype /Type0 /BaseFont /MS-Mincho /Encoding /90ms-RKSJ-H /DescendantFonts [7 0 R] >>');
  add('<< /Type /Font /Subtype /CIDFontType0 /BaseFont /MS-Mincho /CIDSystemInfo << /Registry (Adobe) /Ordering (Japan1) /Supplement 2 >> /FontDescriptor << /Type /FontDescriptor /FontName /MS-Mincho /Flags 6 /FontBBox [0 -141 1000 859] /ItalicAngle 0 /Ascent 859 /Descent -141 /CapHeight 700 /StemV 80 >> /DW 1000 >>');
  add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  let out = Buffer.from('%PDF-1.4\n', 'latin1');
  const offsets = [];
  objs.forEach((o, i) => { offsets.push(out.length); out = Buffer.concat([out, Buffer.from(`${i + 1} 0 obj\n`, 'latin1'), o, Buffer.from('\nendobj\n', 'latin1')]); });
  const xref = out.length;
  const table = `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offsets.map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('');
  return Buffer.concat([out, Buffer.from(table + `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`, 'latin1')]);
}

// Twelve pages, each saying its number, and two bookmarks (the PDF's own contents): "Opening" on page 1, "Middle" on 7.
function pdfWithPages() {
  const N = 12, objs = [];
  const add = (str) => objs.push(Buffer.from(str, 'latin1'));
  const page = (i) => 5 + 2 * i;   // each page's object, its contents the next
  add('<< /Type /Catalog /Pages 2 0 R /Outlines 3 0 R /PageMode /UseOutlines >>');
  add(`<< /Type /Pages /Kids [${Array.from({ length: N }, (_, i) => `${page(i)} 0 R`).join(' ')}] /Count ${N} >>`);
  add(`<< /Type /Outlines /First ${5 + 2 * N} 0 R /Last ${6 + 2 * N} 0 R /Count 2 >>`);
  add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  for (let i = 0; i < N; i++) {
    const text = `BT /F1 28 Tf 72 700 Td (Page number ${i + 1}) Tj ET`;
    add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ${page(i) + 1} 0 R /Resources << /Font << /F1 4 0 R >> >> >>`);
    add(`<< /Length ${text.length} >>\nstream\n${text}\nendstream`);
  }
  add(`<< /Title (Opening) /Parent 3 0 R /Next ${6 + 2 * N} 0 R /Dest [${page(0)} 0 R /Fit] >>`);
  add(`<< /Title (Middle) /Parent 3 0 R /Prev ${5 + 2 * N} 0 R /Dest [${page(6)} 0 R /Fit] >>`);
  let out = Buffer.from('%PDF-1.4\n', 'latin1');
  const offsets = [];
  objs.forEach((o, i) => { offsets.push(out.length); out = Buffer.concat([out, Buffer.from(`${i + 1} 0 obj\n`, 'latin1'), o, Buffer.from('\nendobj\n', 'latin1')]); });
  const xref = out.length;
  const table = `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offsets.map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('');
  return Buffer.concat([out, Buffer.from(table + `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`, 'latin1')]);
}

// ---- the hub ------------------------------------------------------------------------------
let server;
// Organize's "Collection…" for picked files: where collections are there already it asks which (or a new one, the
// collection maker); this goes on to the maker's name box either way (24 November 2026).
async function orgNewCollection(p, until) {
  await until(p, () => !document.getElementById('gate').hidden && document.querySelector('#gate button.main'));
  if (await p.evaluate(() => document.querySelector('#gate button.main').textContent.startsWith('A new collection'))) {
    await p.evaluate(() => document.querySelector('#gate button.main').click());
    await until(p, () => document.querySelector('#gate button.main')?.textContent.startsWith('Make it'));
  }
  await until(p, () => document.querySelector('#gate:not([hidden]) input'));
}
async function startHub() {
  const hubd = process.env.HUBD || join(repo, 'server-cpp', win ? 'hubd.exe' : 'hubd');
  if (!existsSync(hubd)) throw new Error(`no server at ${hubd}: build it first (cd server-cpp && make)`);
  // "Show on this device" on the hub's computer starts the file manager: here a stand-in that writes down what it was
  // given (HUB_REVEAL_WITH; API.md, "Show on this device"). On Windows the line is looked at but not pressed.
  const env = { ...process.env };
  if (!win) { mkdirSync(work, { recursive: true }); writeFileSync(revealer, `#!/bin/sh\nprintf '%s' "$1" > '${revealed}'\n`); chmodSync(revealer, 0o755); env.HUB_REVEAL_WITH = revealer; }
  server = spawn(hubd, [ws, '--port', String(port), '--www', hubDir, '--state', state, '--workspaces', spaces, '--index-settle', '0'], { stdio: ['ignore', 'pipe', 'pipe'], env });
  server.log = '';
  server.stdout.on('data', (d) => (server.log += d));
  server.stderr.on('data', (d) => (server.log += d));
  for (let i = 0; i < 50; i++) {
    try { if ((await fetch(base + '/')).ok) break; } catch { /* not yet */ }
    await new Promise((ok) => setTimeout(ok, 200));
  }
  // A second workspace, for the check that a page left on one does not write into the other.
  await fetch(base + '/api/upload?path=other.md&workspace=Other', { method: 'POST', body: '# Other place\n\nText.\n' });
}
const api = (path, method = 'GET', body) => fetch(base + path, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body && JSON.stringify(body) }).then((r) => r.json());
const notesOnDisk = (dir = ws) => (existsSync(join(dir, 'notes', 'notes.json')) ? JSON.parse(readFileSync(join(dir, 'notes', 'notes.json'), 'utf8')) : []);
const openHome = async () => api('/api/workspace', 'POST', { root: (await api('/api/workspaces')).find((w) => w.home).root });

// ---- the browser --------------------------------------------------------------------------
async function launch() {
  const tries = [];
  if (process.env.HUB_TEST_BROWSER) tries.push({ executablePath: process.env.HUB_TEST_BROWSER });
  tries.push({ channel: 'chrome' }, { channel: 'msedge' }, {});
  for (const t of tries) {
    // A microphone of the browser's own (a tone), allowed without asking: for the voice memo's check.
    try { return await chromium.launch({ headless: true, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'], ...t }); } catch { /* the next */ }
  }
  throw new Error('no browser found: install Chrome, or name one with HUB_TEST_BROWSER=<path>');
}
let browser;
// The tags in the list (and the search) are folded away at first (the "Tags" and "Focus Aid clips tags" folds of
// drawGroups, 25 October 2026): open them, as a press on each fold's name would.
// (Opened until they stay open: the list may be drawn again before the reader has noted a fold as open.)
const openTagFolds = (p, scope = '#tree') => until(p, (sc) => { const all = [...document.querySelectorAll(sc + ' details.nav-tags')]; let open = all.length > 0; for (const d of all) if (!d.open) { d.open = true; open = false; } return open; }, scope);
// Press a tag's mark there, once its fold is open (opened again if the list was drawn anew meanwhile; a mark inside a
// closed fold still has a width in Chromium, so the fold itself is what is looked at), and wait for the fold to be
// open after the press too, the list being drawn again by it.
async function pressTag(p, name, scope = '#tree') {
  const fold = ([sc, n]) => {
    for (const d of document.querySelectorAll(sc + ' :is(details.nav-tags, details.seekSect[data-sect="tags"])')) if (!d.open) d.open = true;
    const b = [...document.querySelectorAll(sc + ' .sect.group .tag')].find((x) => x.firstChild?.textContent === '#' + n);
    return !!b && !!b.closest('details')?.open && b;
  };
  await until(p, fold, [scope, name]);
  await p.waitForTimeout(100);   // the fold's toggle noted by the reader (state.navTagsOpen), so a redraw keeps it open
  await p.evaluate(([sc, n]) => [...document.querySelectorAll(sc + ' .sect.group .tag')].find((x) => x.firstChild?.textContent === '#' + n).click(), [scope, name]);
  await until(p, ([sc, n]) => { for (const d of document.querySelectorAll(sc + ' :is(details.nav-tags, details.seekSect[data-sect="tags"])')) if (!d.open) d.open = true; const b = [...document.querySelectorAll(sc + ' .sect.group .tag')].find((x) => x.firstChild?.textContent === '#' + n); return !!b && b.getAttribute('aria-expanded') === 'true' && !!b.closest('details')?.open; }, [scope, name]);
}
// A Kind's page or a tag's page in cards, where its tags are panels that open where they are (since 24 November 2026 a
// table unless cards are chosen): "cards" pressed on its bar, and the page drawn again with them.
async function cardsOn(p) {
  await until(p, () => [...document.querySelectorAll('.pane.active .viewAs button')].some((b) => b.textContent === 'cards'), null, 15000);
  await p.evaluate(() => { const b = [...document.querySelectorAll('.pane.active .viewAs button')].find((x) => x.textContent === 'cards'); if (b.getAttribute('aria-pressed') !== 'true') b.click(); });
  await until(p, () => [...document.querySelectorAll('.pane.active .viewAs button')].some((b) => b.textContent === 'cards' && b.getAttribute('aria-pressed') === 'true'));
}
const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };
const COMPUTER = { viewport: { width: 1300, height: 900 } };
// A page in a context of its own (its own storage). Its script errors are collected: any is a failure of the check.
async function page(t, opts = COMPUTER) {
  const ctx = await browser.newContext({ serviceWorkers: 'block', ...opts });
  t.contexts.push(ctx);
  const p = await ctx.newPage();
  // Playwright's own blocking of service workers throws in a frame sandboxed without allow-same-origin (a gallery of
  // saved links): its error, not the page's (seen 25 October 2026, gone with service workers allowed).
  p.on('pageerror', (e) => { if (!/Service worker is disabled because the context is sandboxed/.test(e.message)) t.errors.push(e.message); });
  return p;
}
// These checks were written when the file list ended with the folders and get about by their lines, so each page has
// "show the storage folders" pressed once, the first time it opens anything (kept on the device, so it holds over a
// load). What the reader is without them is checked by "folders are not a grouping", which opens its page with openPlain.
const withFolders = new WeakSet();
const openPlain = async (p, path, hash = '') => { await p.goto(base + '/?doc=' + encodeURIComponent(path) + hash); await p.waitForFunction(() => document.querySelector('#tree .file, #tree summary')); };
const open = async (p, path, hash = '') => {
  await openPlain(p, path, hash);
  if (withFolders.has(p)) return;
  withFolders.add(p);
  await p.waitForFunction(() => document.getElementById('settingsBtn'));
  await foldersOn(p);
  for (let i = 0; i < 50; i++) {
    if (await p.evaluate(async () => { const { store } = await import('/local.js'); return !!store.get('layout:' + store.get('hub:config')?.root)?.homeFolders; })) break;
    await p.waitForTimeout(100);
  }
  await openPlain(p, path, hash);   // drawn from the start as it would be with the folders shown
};
// Started again on what it has open (its layout kept with that page active), so there is nothing to go back to: the
// line over the title is its place alone. (Started on another address, what it had open is a step back: "way back".)
const openAfresh = async (p, path) => {
  await open(p, path);
  for (let i = 0; i < 50; i++) {
    if (await p.evaluate(async (w) => { const { store } = await import('/local.js'); return store.get('layout:' + store.get('hub:config')?.root)?.panes?.some((x) => x.active === w); }, path)) break;
    await p.waitForTimeout(100);
  }
  await open(p, path);
};
const until = (p, fn, arg, timeout = 8000) => p.waitForFunction(fn, arg, { timeout });
// "/" opens the search; in Search mode the reader opens on it by itself (21 November 2026), where "/" is a letter typed.
// The short front page (21 November 2026) has the folders, the versions and the browse behind "Folders, as before…".
// The folders are not drawn anywhere unless the settings' "show the storage folders" is on (foldersShown in app.js; 5
// December 2026): pressed here, for the checks of what is drawn only then (the old lists by folder, the versions on the
// front page).
const foldersOn = (p) => p.evaluate(async () => {
  const wait = (f) => new Promise((ok) => { const t = setInterval(() => { if (f()) { clearInterval(t); ok(); } }, 50); });
  const sb = document.getElementById('settingsBtn'), sw = () => document.getElementById('foldersSwitch');
  if (!sw()) sb.click();
  await wait(sw);
  if (/^show/.test(sw().textContent)) { sw().click(); await wait(() => /^hide/.test(sw()?.textContent || '')); }
  sb.click();
});
const asBefore = foldersOn;
const openSearch = async (p) => { if (await p.evaluate(() => document.getElementById('seek').hidden)) await p.keyboard.press('/'); };
function check(t, ok, what) { t.done.push((ok ? 'ok    ' : 'FAIL  ') + what); if (!ok) t.failed = true; }
// The lines of the file list that can be seen (inside open folders, not put aside behind "Show N more").
const shownLines = (p) => p.evaluate(() => [...document.querySelectorAll('#tree summary, #tree .file')].filter((e) => {
  if (e.closest('[hidden]')) return false;
  for (let x = e.parentNode; x && x.id !== 'tree'; x = x.parentNode) if (x.tagName === 'DETAILS' && !x.open && !(e.tagName === 'SUMMARY' && e.parentNode === x)) return false;
  return true;
}).length);
// Write a note and save it: Enter is a new line in the note box, Ctrl+Enter saves.
const write = async (p, text) => { await p.fill('#input', text); await p.press('#input', 'Control+Enter'); };
// Select the first words of a paragraph of the document being read (the active pane's) (a note goes on words selected, or on a highlight).
const selectWords = async (p, skip = 0) => {
  await until(p, () => [...document.querySelectorAll('#panes .pane.active article p')].some((e) => e.firstChild?.nodeType === 3 && e.firstChild.data.trim().split(/\s+/).length > 6), null, 15000);
  const picked = await p.evaluate((skip) => {
    const paras = [...document.querySelectorAll('#panes .pane.active article p')].filter((e) => e.firstChild?.nodeType === 3 && e.firstChild.data.trim().split(/\s+/).length > 6);
    const t0 = paras[skip % paras.length].firstChild, words = t0.data.match(/^\s*\S+\s+\S+\s+\S+/)[0], r = document.createRange();
    r.setStart(t0, words.search(/\S/)); r.setEnd(t0, words.length);
    getSelection().removeAllRanges(); getSelection().addRange(r);
    document.dispatchEvent(new Event('selectionchange'));
    return r.toString().replace(/\s+/g, ' ').trim();
  }, skip);
  await until(p, (s) => (document.getElementById('context')?.textContent || '').includes(s), picked);
  return picked;
};
const savedLine = (p) => p.evaluate(() => document.getElementById('saved').textContent);

// ---- the checks ---------------------------------------------------------------------------
const checks = [
  ['desktop full screen and close shortcuts', async (t) => {
    const p = await page(t), doc = 'c-lessons-project/README.md';
    await open(p, doc);
    await p.evaluate(async (doc) => {
      const { store } = await import('/local.js');
      store.set('layout:' + store.get('hub:config').root, { panes: [{ tabs: [doc], active: doc }], active: 0 });
    }, doc);
    await p.reload();
    await until(p, () => document.querySelectorAll('.pane.active .tab').length === 1);
    await p.keyboard.press('Control+4');
    await until(p, () => !!document.fullscreenElement);
    check(t, await p.evaluate(() => !!document.fullscreenElement), 'Ctrl+4 enters full screen');
    await p.keyboard.press('Control+4');
    await until(p, () => !document.fullscreenElement);
    check(t, await p.evaluate(() => !document.fullscreenElement), 'Ctrl+4 leaves full screen');
    const prevented = await p.evaluate(() => {
      const event = new KeyboardEvent('keydown', { code: 'KeyW', key: 'w', ctrlKey: true, bubbles: true, cancelable: true });
      window.dispatchEvent(event); return event.defaultPrevented;
    });
    await until(p, (doc) => document.querySelector('.pane.active .tab.active')?.title !== doc, doc);
    await until(p, () => !!document.querySelector('.pane.active .library.home'));   // the front page is drawn a moment after its tab (the pane is "loading" until then)
    check(t, prevented && await p.evaluate(() => !!document.querySelector('.pane.active .library.home')), 'Ctrl+W is consumed and the last tab returns Home');
    await open(p, 'app:writings');
    const f = p.frameLocator('iframe.hubApp[data-app="writings"]');
    await f.locator('#status').filter({ hasText: /./ }).waitFor();
    await f.locator('#title').fill('Close shortcut draft');
    await f.locator('#title').dispatchEvent('keydown', { code: 'KeyW', key: 'w', ctrlKey: true, bubbles: true, cancelable: true });
    await until(p, () => !document.querySelector('iframe.hubApp[data-app="writings"]'));
    const file = join(ws, 'Apps', 'Writings', 'writings.json');
    for (let i = 0; i < 100 && !(existsSync(file) && readFileSync(file, 'utf8').includes('Close shortcut draft')); i++) await p.waitForTimeout(100);
    check(t, existsSync(file) && readFileSync(file, 'utf8').includes('Close shortcut draft'), 'Ctrl+W inside Writings flushes the draft before closing its tab');

  }],
  ['Writings application prompts', async (t) => {
    rmSync(join(ws, 'Apps', 'Writings'), { recursive: true, force: true });
    const roundupPath = 'Funding/Research fellowship roundup.md';
    mkdirSync(join(ws, 'Funding'), { recursive: true });
    writeFileSync(join(ws, roundupPath), '# Research fellowship roundup\n\nA grant to pursue.\n');
    const applicationUrl = 'https://notebook.example/?application=grant-1';
    const payload = 'NOTEBOOK-PROMPTS/1\n' + JSON.stringify({ applicationId: 'grant-1', title: 'Research fellowship', roundupPath, applicationUrl, prompts: [{ field: 'details', label: 'Requirements', text: 'Describe your research.' }] });
    for (const opts of [COMPUTER, PHONE]) {
      const p = await page(t, opts); await open(p, 'app:writings');
      const f = p.frameLocator('iframe.hubApp[data-app="writings"]');
      await f.locator('#status').filter({ hasText: /./ }).waitFor();
      await f.locator('#body').evaluate((body, text) => {
        const data = new DataTransfer(); data.setData('text/plain', text);
        body.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
      }, payload);
      const prompt = f.locator('.application-prompt').last();
      await prompt.filter({ hasText: 'Describe your research' }).waitFor();
      check(t, await prompt.locator('.t').evaluate(e => getComputedStyle(e).fontStyle) === 'italic' && await prompt.locator('input, textarea').count() === 0, 'an italic embed rather than a form field');
      await prompt.locator('xpath=following-sibling::*[1]').click();
      await p.keyboard.type('My research answer.');
      const savedPath = join(ws, 'Apps', 'Writings', 'writings.json');
      for (let i = 0; i < 100 && !(existsSync(savedPath) && readFileSync(savedPath, 'utf8').includes('My research answer.')); i++) await p.waitForTimeout(100);
      check(t, existsSync(savedPath) && readFileSync(savedPath, 'utf8').includes('My research answer.'), 'the answer is written to the hub before reloading');
      await p.reload();
      await f.locator('.application-prompt').last().filter({ hasText: 'Describe your research' }).waitFor();
      check(t, await f.locator('#body').textContent().then(text => text.includes('My research answer.')), 'prompt and answer survive save and reload');
      // Pasted again with the requirement reworded: the prompt there is brought up to date, not put in a second time.
      const before = await f.locator('.application-prompt').count(), reworded = `Describe your research for a ${opts === PHONE ? 'phone' : 'computer'}.`;
      await f.locator('#body').evaluate((body, text) => {
        const data = new DataTransfer(); data.setData('text/plain', text);
        body.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
      }, payload.replace('Describe your research.', reworded));
      await f.locator('.application-prompt').filter({ hasText: reworded }).waitFor();
      for (let i = 0; i < 100 && !readFileSync(savedPath, 'utf8').includes(reworded); i++) await p.waitForTimeout(100);
      check(t, await f.locator('.application-prompt').count() === before && readFileSync(savedPath, 'utf8').includes(reworded) && await f.locator('#body').textContent().then(text => text.includes('My research answer.')), `pasted again, the prompt is brought up to date where it is, the answer kept (${before} before, ${await f.locator('.application-prompt').count()} after)`);
      await f.getByRole('button', { name: /Open application in Notebook/ }).last().click();
      await p.locator('.outAsk .outUrl').waitFor();
      check(t, await p.locator('.outAsk .outUrl').textContent() === applicationUrl, 'the original application opens through the reader’s external-link confirmation');
      await p.locator('.outAsk').getByRole('button', { name: 'Cancel' }).click();
      await f.getByRole('button', { name: /Open source roundup/ }).last().click();
      await p.waitForFunction(path => document.querySelector('.tab.active')?.title === path, roundupPath);
      check(t, await p.locator('.tab[title="app:writings"]').count() === (opts === PHONE ? 0 : 1) && (opts !== PHONE || await p.evaluate(() => document.body.classList.contains('wrOn'))), 'the original roundup opens while the writing stays in its tab (on a phone, in its sheet at the foot)');
    }
    const saved = JSON.parse(readFileSync(join(ws, 'Apps', 'Writings', 'writings.json'), 'utf8'));
    check(t, JSON.stringify(saved).includes('grant-1') && JSON.stringify(saved).includes('details'), 'the application and field references are kept');
    rmSync(join(ws, 'Apps', 'Writings'), { recursive: true, force: true });
  }],
  ['Writings requirements pasted again shorter', async (t) => {
    // Long requirements come as "details", "details-2", "details-3" (the Notebook's promptsOf). Pasted again shorter,
    // a part with nothing under it goes, one with an answer stays and is marked (Weave.refreshPrompts).
    rmSync(join(ws, 'Apps', 'Writings'), { recursive: true, force: true });
    const pay = (parts) => 'NOTEBOOK-PROMPTS/1\n' + JSON.stringify({ applicationId: 'grant-2', title: 'Long fellowship',
      prompts: parts.map((text, i) => ({ field: i ? `details-${i + 1}` : 'details', label: i ? `Requirements (${i + 1} of ${parts.length})` : 'Requirements', text })) });
    const savedPath = join(ws, 'Apps', 'Writings', 'writings.json');
    for (const opts of [COMPUTER, PHONE]) {
      rmSync(join(ws, 'Apps', 'Writings'), { recursive: true, force: true });
      const p = await page(t, opts); await open(p, 'app:writings');
      const f = p.frameLocator('iframe.hubApp[data-app="writings"]'), where = opts === PHONE ? 'phone' : 'computer';
      await f.locator('#status').filter({ hasText: /./ }).waitFor();
      const paste = (text) => f.locator('#body').evaluate((body, text) => {
        const data = new DataTransfer(); data.setData('text/plain', text);
        body.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
      }, text);
      const prompts = () => f.locator('.application-prompt .t').allTextContents();
      const saved = () => (existsSync(savedPath) ? readFileSync(savedPath, 'utf8') : '');
      const shown = () => f.locator('#body').evaluate(() => { const W = Weave, pc = piece && W.tree(piece); return pc ? pc.map((b) => (b.kind === 'e' ? '[' + b.emb.field + (b.emb.stale ? ':' + b.emb.stale : '') + ']' : b.text)) : []; });
      await paste(pay(['Part one.', 'Part two.', 'Part three.', 'Part four.']));
      await f.locator('.application-prompt').nth(3).waitFor();
      // An answer under the second part, nothing under the third and the fourth.
      await f.locator('.application-prompt').nth(1).locator('xpath=following-sibling::*[1]').click();
      await p.keyboard.type('Answer two.');
      for (let i = 0; i < 100 && !saved().includes('Answer two.'); i++) await p.waitForTimeout(100);
      // Shorter: one part, reworded. The second has an answer (kept, marked), the third and fourth go.
      await paste(pay(['Part one, reworded.']));
      await f.locator('.application-prompt.stale-earlier').waitFor();
      check(t, JSON.stringify(await prompts()) === JSON.stringify(['Part one, reworded.', 'Part two.']), `${where}: the parts nothing was written under are taken out, the answered one stays (${JSON.stringify(await prompts())})`);
      const toast = await f.locator('#toast span').first().textContent();
      check(t, /1 updated/.test(toast) && /2 taken out/.test(toast) && /1 kept because answered/.test(toast), `${where}: the paste says what happened (${toast})`);
      const stale = f.locator('.application-prompt.stale-earlier');
      check(t, await stale.locator('.stale').textContent().then((x) => /earlier version of the requirements/.test(x)) && Number(await stale.locator('.t').evaluate((e) => getComputedStyle(e).opacity)) < 1, `${where}: the answered part is drawn faint, as from an earlier version of the requirements`);
      check(t, await f.locator('#body').textContent().then((x) => x.includes('Answer two.')), `${where}: the answer under it is kept`);
      check(t, JSON.stringify((await shown()).filter(Boolean)) === JSON.stringify(['[details]', '[details-2:earlier]', 'Answer two.']), `${where}: the piece holds what the page shows (${JSON.stringify(await shown())})`);
      for (let i = 0; i < 100 && !(saved().includes('Part one, reworded.') && saved().includes('"drop"')); i++) await p.waitForTimeout(100);
      await p.reload();
      await f.locator('.application-prompt.stale-earlier').waitFor();
      check(t, JSON.stringify(await prompts()) === JSON.stringify(['Part one, reworded.', 'Part two.']) && await f.locator('#body').textContent().then((x) => x.includes('Answer two.')), `${where}: the same after a reload from the hub (${JSON.stringify(await prompts())})`);
      // An answer under the first part, then its words change: marked until dismissed.
      await f.locator('.application-prompt').first().locator('xpath=following-sibling::*[1]').click();
      await p.keyboard.type('Answer one.');
      await paste(pay(['Part one, a third way.']));
      await f.locator('.application-prompt.stale-changed').waitFor();
      check(t, await f.locator('.application-prompt.stale-changed .t').textContent() === 'Part one, a third way.' && await f.locator('.application-prompt.stale-changed .stale').textContent().then((x) => /changed since this was answered/.test(x)), `${where}: a part whose words changed under an answer says so, with the new words`);
      await f.locator('.application-prompt.stale-changed').getByRole('button', { name: 'Dismiss' }).click();
      await f.locator('.application-prompt.stale-changed').waitFor({ state: 'detached' });
      check(t, await f.locator('#body').textContent().then((x) => x.includes('Answer one.')), `${where}: dismissed, the answer untouched`);
      // The stale part taken out by hand: the prompt alone goes.
      await f.locator('.application-prompt.stale-earlier').getByRole('button', { name: /Take this prompt out/ }).click();
      await f.locator('.application-prompt.stale-earlier').waitFor({ state: 'detached' });
      check(t, JSON.stringify(await prompts()) === JSON.stringify(['Part one, a third way.']) && await f.locator('#body').textContent().then((x) => x.includes('Answer two.') && x.includes('Answer one.')), `${where}: taken out by hand, the prompt goes and both answers stay`);
      const kept = () => Object.values(Weave.parse(saved()).pieces).flatMap((x) => Weave.tree(x)).filter((b) => b.kind === 'e').map((b) => b.emb.field + (b.emb.stale ? ':' + b.emb.stale : '')).join();
      for (let i = 0; i < 100 && kept() !== 'details'; i++) await p.waitForTimeout(100);
      await p.reload();
      await f.locator('.application-prompt').first().waitFor();
      check(t, JSON.stringify(await prompts()) === JSON.stringify(['Part one, a third way.']) && await f.locator('.application-prompt.stale-changed, .application-prompt.stale-earlier').count() === 0 && await f.locator('#body').textContent().then((x) => x.includes('Answer two.') && x.includes('Answer one.')), `${where}: and so it is kept on the hub`);
      // The requirements grow back: the third part, taken out before, is the same block again where it was, not a
      // second one; the second (taken out by hand) comes in anew.
      const blocksOf = (field) => f.locator('#body').evaluate((x, field) => Object.values(piece.b).filter((b) => b.emb && b.emb[0] && b.emb[0].field === field).map((b) => ({ gone: !!(b.gone && b.gone[0]), drop: !!(b.drop && b.drop[0]) })), field);
      const third = (await blocksOf('details-3')).length;
      await f.locator('.application-prompt').first().locator('xpath=following-sibling::*[1]').click();
      await paste(pay(['Part one, a third way.', 'Part two again.', 'Part three again.']));
      await f.locator('.application-prompt').nth(2).waitFor();
      const grown = await f.locator('#toast span').first().textContent();
      check(t, third === 1 && (await blocksOf('details-3')).length === 1 && (await prompts()).includes('Part three again.') && /brought back/.test(grown), `${where}: a part taken out and pasted again is the same block brought back (${grown})`);
      // Shorter again, undone, done again: the removal is still the paste's (by drop, never gone), so an answer typed
      // on another device meanwhile would stand.
      await paste(pay(['Part one, a third way.']));
      const three = f.locator('.application-prompt', { hasText: 'Part three again.' });
      await three.waitFor({ state: 'detached' });
      await f.locator('#body').evaluate(() => undo());
      await three.waitFor();
      check(t, await three.evaluate((e) => e.classList.contains('stale-earlier')), `${where}: undone, the part stands again, marked as earlier`);
      await f.locator('#body').evaluate(() => redo());
      await three.waitFor({ state: 'detached' });
      const again = await blocksOf('details-3');
      check(t, again.length === 1 && again[0].drop && !again[0].gone, `${where}: done again, the part is out as the paste took it out, not for good (${JSON.stringify(again)})`);
      // Written at the end of the piece afterwards: the part out of sight does not come back for it.
      const before = JSON.stringify(await prompts());
      await f.locator('#body > *').last().click();
      await p.keyboard.press('End'); await p.keyboard.press('Enter');
      await p.keyboard.type('A closing line.');
      await f.locator('#body').evaluate(() => commit());
      check(t, JSON.stringify(await prompts()) === before && (await shown()).includes('A closing line.') && !(await shown()).some((x) => /details-3/.test(x)), `${where}: words written after it do not bring it back (${JSON.stringify(await shown())})`);
    }
    rmSync(join(ws, 'Apps', 'Writings'), { recursive: true, force: true });
  }],
  ['Writings piece links', async (t) => {
    const data = join(ws, 'Apps', 'Writings', 'writings.json');
    const model = Weave.clean(null), st = '0001800000000000-0000-links';
    Weave.newPiece(model, 'Linked fellowship', st, 'linked-piece');
    Weave.newPiece(model, 'Another draft', st, 'other-piece');
    mkdirSync(dirname(data), { recursive: true }); writeFileSync(data, JSON.stringify(model));
    const { root, workspace: space } = await api('/api/config');
    const link = (id, workspace = root) => base + '/?' + new URLSearchParams({ doc: 'app:writings', writing: id, workspace });
    for (const opts of [COMPUTER, PHONE]) {
      const p = await page(t, opts);
      const frame = async () => { const f = p.frameLocator('iframe.hubApp[data-app="writings"]'); await f.locator('#status').filter({ hasText: /./ }).waitFor(); return f; };
      await p.goto(link('linked-piece'));
      let f = await frame();
      await f.locator('#title').filter({ hasText: 'Linked fellowship' }).waitFor();
      check(t, await f.locator('#title').textContent() === 'Linked fellowship', 'the linked piece opens rather than the most recent piece');
      await f.locator('#pieceBtn').click();
      await f.getByRole('button', { name: 'Link to this piece', exact: false }).click();
      const copied = await f.getByLabel('Piece link').inputValue();
      check(t, copied === link('linked-piece', space) && !copied.includes(encodeURIComponent(root)), `the selectable piece link carries the workspace's id, not its folder, and the piece's stable id (opened by a link of the older kind, with the folder: still read)`);
      check(t, /this computer/.test(await f.locator('#sheet, .sheet, body').first().textContent()), 'made at this computer\u2019s own address, the sheet says the link opens nowhere else');
      await p.goto(link('linked-piece', space)); f = await frame();
      await f.locator('#title').filter({ hasText: 'Linked fellowship' }).waitFor();
      check(t, await f.locator('#title').textContent() === 'Linked fellowship' && !/another workspace/.test(await f.locator('#status').textContent()), 'the link with the id opens the piece');
      await p.goto(link('missing-piece')); f = await frame();
      await f.locator('#status').filter({ hasText: 'not available' }).waitFor();
      check(t, !(await f.locator('#title').textContent()).includes('Another draft'), 'a missing piece does not fall back to an unrelated draft');
      // A piece the link asks for that comes with a later merge (another device had not sent it yet) is opened then.
      const late = Weave.merge(model, Weave.clean(null)); Weave.newPiece(late, 'Arrived later', '0001800000000001-0000-links', 'late-piece');
      await p.goto(link('late-piece', space)); f = await frame();
      await f.locator('#status').filter({ hasText: 'not available' }).waitFor();
      await p.evaluate((state) => document.querySelector('iframe.hubApp[data-app="writings"]').contentWindow.postMessage({ w: 'synced', state }, '*'), JSON.stringify(late));
      await f.locator('#title').filter({ hasText: 'Arrived later' }).waitFor({ timeout: 5000 }).catch(() => {});
      check(t, await f.locator('#title').textContent() === 'Arrived later' && !/not available/.test(await f.locator('#status').textContent()), 'a linked piece that arrives with a later merge is opened, and the notice goes');
      await p.goto(link('linked-piece', 'another-workspace')); f = await frame();
      await f.locator('#status').filter({ hasText: 'another workspace' }).waitFor();
      check(t, !(await f.locator('#title').textContent()).includes('Linked fellowship'), 'a link from another workspace does not select a local piece');
    }
    rmSync(dirname(data), { recursive: true, force: true });
  }],
  ['storage', async (t) => {
    const p = await page(t);
    let free = 2 ** 30, requests = 0;
    await p.route('**/api/storage', (r) => {
      requests++;
      return r.fulfill({ json: { used: 0, quota: 0, free } });
    });
    await p.clock.install();
    await p.goto(base + '/');
    // The settings draw their parts when they are opened (setSettingsOpen; 5 December 2026), so they are opened first.
    await p.locator('#settingsBtn').click();
    await until(p, () => /1.00 GB free/.test(document.getElementById('privacy').textContent));
    const before = requests;
    free = 0;
    await api('/api/upload?path=storage-refresh.md', 'POST', '# Space changed');
    await p.waitForTimeout(100);
    await p.clock.fastForward(1000);
    await until(p, () => /0 MB free/.test(document.getElementById('privacy').textContent));
    check(t, requests === before + 1, 'a write refreshes open settings, including zero, with one coalesced request');
    await p.locator('#settingsBtn').click();
    // Counted from the closing: the upload sends two events ("storage" and the file's), and one arriving while the
    // first request is out asks once more 300 ms later; the page's clock keeps running, so that one can be sent before
    // the settings close. What is asked here is that nothing is asked once they are shut.
    const atClose = requests;
    await p.clock.fastForward(31000);
    check(t, requests === atClose, `closed settings do not poll storage (${requests - atClose} asked after closing)`);
  }],
  ['starts', async (t) => {
    const p = await page(t);
    await p.goto(base + '/');
    await until(p, () => document.getElementById('hubTitle').textContent.length > 0);
    check(t, (await p.title()).length > 0, 'the reader starts, with a title');
    // The hub here has two workspaces; the menu between them is set aside (WORKSPACES in app.js).
    await p.waitForTimeout(500);
    check(t, await p.evaluate(() => document.getElementById('workspace').hidden && document.getElementById('workspace').options.length > 1), 'with two workspaces on the hub, no workspace menu is offered (set aside)');
  }],

  ['file list', async (t) => {
    const p = await page(t);
    await open(p, 'docs/02-data-structures/lru-cache.md');
    await until(p, () => document.querySelectorAll('#tree .moreRow').length >= 2);
    const lines = await shownLines(p), kinds = await p.evaluate(() => document.querySelectorAll('#tree .sect.kinds summary, #tree .sect.kinds .file').length);
    // The Kinds, Lately and Apps under the inbox (21 November 2026) are the way around, a short run of their own: counted apart.
    check(t, lines - kinds < 22, `the list opens short at the folder being read (${lines - kinds} lines, and ${kinds} of the Kinds; two of them the folded tags')`);
    check(t, await p.evaluate(() => document.querySelectorAll('#tree .moreRow').length >= 2), 'the rest of each folder on the way is behind "Show N more"');
    await p.evaluate(() => [...document.querySelectorAll('#tree .moreRow')].find((m) => m.title.endsWith(' docs')).click());
    check(t, (await shownLines(p)) > lines, '"Show N more" brings the rest back');
    // What a closed folder holds is drawn when it is opened (fillOnOpen), so the list costs what is open, not what is there.
    // (Its own line may be in sight, under its kind, since the starter material's folders are uploads under the kinds like any other; what is in it is not.)
    check(t, await p.evaluate(() => !document.querySelector('#tree [data-path^="shelf/"], #tree [data-folder^="shelf/"]')), 'a closed folder\'s contents are not drawn');
    await p.evaluate(() => { for (const s of document.querySelectorAll('#tree .sect.cat > details:not(.leaf):not([open]) > summary')) s.click(); });
    await until(p, () => document.querySelector('#tree summary[data-folder="shelf"]'));
    await p.evaluate(() => document.querySelector('#tree summary[data-folder="shelf"]').click());
    check(t, !!(await until(p, () => document.querySelector('#tree .file[data-path="shelf/top.md"]')).catch(() => null)), 'and are drawn once it is opened');
  }],

  ['search to get around', async (t) => {
    const p = await page(t);
    const started = (q) => until(q, () => document.body.classList.contains('seek') && [...document.querySelectorAll('.pane.active .tab.active')].length);
    await open(p, 'c-lessons-project/README.md');
    await until(p, () => [...document.querySelectorAll('.pane.active .tab.active')].some((x) => x.textContent.includes('Lesson 01')));
    await p.evaluate(() => document.getElementById('navToggle').click());
    await p.keyboard.press('Escape');
    await p.reload();
    await started(p);
    check(t, await p.evaluate(() => getComputedStyle(document.getElementById('side')).display === 'none'), 'chosen, there is no file list, and it stays so after a reload');
    // Two more documents, found and opened from the search, as they would be: "Lately" leaves out what is open and where you were.
    for (const [words, end] of [['relations', '4-relations.md'], ['induction', '5-induction.md']]) {
      await openSearch(p);
      await until(p, () => !document.getElementById('seek').hidden);
      await p.fill('#find', words);
      await until(p, (e) => document.querySelector(`#found .hit[data-path$="${e}"]`), end);
      await p.click(`#found .hit[data-path$="${end}"]`);
      await until(p, (e) => new URLSearchParams(location.search).get('doc')?.endsWith(e) && document.getElementById('seek').hidden, end);
    }
    await openSearch(p);
    await until(p, () => !document.getElementById('seek').hidden && document.activeElement?.id === 'find');
    // Opened empty, it is panels, closed (19 November 2026, asked): the tags (30 November 2026, asked), where you were and lately, then the rest.
    const shut = await p.evaluate(() => [...document.querySelectorAll('#seekNow > details.seekSect')].map((d) => d.dataset.sect + (d.open ? ':open' : '')).concat(document.querySelector('#seekNow .hit, #seekNow .whereRow') ? ['listed'] : []));
    check(t, shut.filter((x) => x !== 'inbox' && x !== 'tags')[0] === 'where' && !shut.slice(1).includes('inbox') && !shut.some((x) => x.endsWith(':open') || x === 'listed'), `"/" opens it on closed panels, nothing listed until one is pressed (${shut.join(', ')})`);
    check(t, shut.includes('tags') && shut.filter((x) => x !== 'inbox')[0] === 'tags' && shut.indexOf('tags') < shut.indexOf('where'), `  the tags right under the inbox, over where you were (30 November 2026, asked) (${shut.join(', ')})`);
    await p.click('#seekNow details.seekSect[data-sect="where"] > summary');
    await until(p, () => document.querySelector('#seekNow .seekSect[data-sect="where"][open] .sub'));
    const now = await p.evaluate(() => [...document.querySelectorAll('#seekNow .seekSect[data-sect="where"] .sub')].map((e) => e.textContent));
    check(t, now.includes('Where you were') && now.includes('Lately'), `pressed, its first panel shows where you were and what was opened lately (${now.join(', ')})`);
    // The tags, as the file list has them: pressing one lists what is in it, and that opens from there.
    await p.evaluate(() => fetch('/api/config', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ tags: [{ tag: 'review', ts: 1, items: [{ label: 'Relations', target: 'discrete-math/lessons/4-relations.md' }] }] }) }));
    await p.reload();
    await started(p);
    await openSearch(p);
    await pressTag(p, 'review', '#seekNow');
    await until(p, () => document.querySelector('#seekNow .sect.group .kids .file'));
    check(t, await p.evaluate(() => document.querySelector('#seekNow .sect.group .kids .file .name').textContent === 'Relations'), 'its tags are listed, and pressing one lists what is under it');
    // The gear switches the search to its settings, what is found put away; Escape, or using the search, switches back.
    const showing = () => p.evaluate(() => ({ settings: !document.getElementById('settings').hidden, found: getComputedStyle(document.getElementById('seekNow')).display !== 'none', open: !document.getElementById('seek').hidden }));
    await p.click('#seekGear');
    let s = await showing();
    check(t, s.settings && !s.found, `the gear switches the search to its settings (${JSON.stringify(s)})`);
    await p.keyboard.press('Escape');
    s = await showing();
    check(t, !s.settings && s.found && s.open, `Escape there goes back to the search, not out of it (${JSON.stringify(s)})`);
    await p.click('#seekGear');
    await p.click('#find');
    await p.keyboard.type('rel');
    s = await showing();
    check(t, !s.settings && s.open, `using the search while its settings show switches back to it (${JSON.stringify(s)})`);
    await p.fill('#find', '');
    await p.keyboard.press('Escape');
    await openSearch(p);
    await until(p, () => !document.getElementById('seek').hidden);
    await p.keyboard.type('relations');
    await until(p, () => document.querySelector('#found .hit[data-path$="4-relations.md"]'));
    await p.click('#found .hit[data-path$="4-relations.md"]');
    await until(p, () => new URLSearchParams(location.search).get('doc')?.endsWith('4-relations.md'));
    check(t, await p.evaluate(() => document.getElementById('seek').hidden), 'what is found opens, and the search closes');
    // "open on right" on a line found: beside what is open, in the other pane.
    await openSearch(p);
    await until(p, () => !document.getElementById('seek').hidden);
    await p.fill('#find', 'induction');
    await until(p, () => document.querySelector('#found .hit[data-path$="5-induction.md"]'));
    await p.hover('#found .hit[data-path$="5-induction.md"]');
    await p.click('#found .hit[data-path$="5-induction.md"] .sideB');
    await until(p, () => document.querySelectorAll('.pane').length === 2 && [...document.querySelectorAll('.pane')][1].querySelector('.tab.active'));
    check(t, await p.evaluate(() => document.getElementById('seek').hidden), '"open on right" on what was found opens it in the other pane');
    await p.keyboard.press('Control+k');
    await until(p, () => !document.getElementById('seek').hidden);
    await p.keyboard.press('Escape');
    await p.keyboard.press('Escape');
    check(t, await p.evaluate(() => document.getElementById('seek').hidden), 'Ctrl+K opens it; Escape empties the box, then closes it');
    await p.evaluate(() => { document.querySelector('.tabs .seekB').click(); document.getElementById('seekGear').click(); document.getElementById('navToggle').click(); });
    check(t, await p.evaluate(() => !document.body.classList.contains('seek') && !!document.querySelector('#side #findWrap') && !!document.querySelector('#tree #treeTools')), 'switched back, the list and its box return');
    const q = await page(t, PHONE);
    await open(q, 'c-lessons-project/README.md');
    await until(q, () => [...document.querySelectorAll('.pane.active .tab.active')].some((x) => x.textContent.includes('Lesson 01')));   // started: opening a document closes the search
    await q.evaluate(() => document.getElementById('navToggle').click());
    await q.click('.seekX');
    const tabs = await q.evaluate(() => document.querySelectorAll('.pane.active .tab').length);
    await (async () => { await q.tap('#mMore'); await until(q, () => !document.getElementById('itemMenu').hidden); await q.evaluate((l) => [...document.querySelectorAll('#itemMenu button')].find((b) => b.textContent === l).click(), 'Open another page in a new tab'); })();   // on a phone the tabs are in ⋯
    await until(q, () => !document.getElementById('seek').hidden);
    await q.fill('#find', 'relations');
    await until(q, () => document.querySelector('#found .hit[data-path$="4-relations.md"]'));
    await q.click('#found .hit[data-path$="4-relations.md"]');
    await until(q, (n) => document.querySelectorAll('.pane.active .tab').length > n, tabs);
    check(t, true, "on a phone, ⋯ \u203a \u201cOpen another page in a new tab\u201d opens the search, and what is chosen opens in a tab of its own");
    // Settings: the gear on the search's first line, open at the top of what is under it, in sight without scrolling.
    await (async () => { await q.tap('#mMore'); await until(q, () => !document.getElementById('itemMenu').hidden); await q.evaluate((l) => [...document.querySelectorAll('#itemMenu button')].find((b) => b.textContent === l).click(), 'Open another page in a new tab'); })();
    await until(q, () => !document.getElementById('seek').hidden);
    const controls = await q.evaluate(() => {
      const refresh = document.getElementById('seekRefresh'), add = document.getElementById('newBtn'), voice = document.getElementById('quickMemoBtn');
      const size = (b) => { const { width, height } = b.getBoundingClientRect(); return `${width}×${height}`; };
      return { footer: !!refresh.closest('.seekFoot') && refresh.parentElement === add.parentElement && refresh.parentElement === voice.parentElement,
        sizes: [refresh, add, voice].map(size), feedback: document.getElementById('seekSaid').nextElementSibling?.classList.contains('seekFoot') };
    });
    check(t, controls.footer && controls.feedback && new Set(controls.sizes).size === 1 && controls.sizes[0] !== '0×0', `refresh shares the footer and button size with add and record (${JSON.stringify(controls)})`);
    await q.tap('#seekGear');
    await until(q, () => !document.getElementById('settings').hidden);
    const gear = await q.evaluate(() => {
      const box = (s) => document.querySelector(s).getBoundingClientRect(), head = box('#seek .seekHead'), body = box('#seek .seekBody'), set = box('#settings');
      return { inHead: box('#seekGear').top >= head.top && box('#seekGear').bottom <= head.bottom + 1, seen: set.top >= body.top - 1 && set.top < body.bottom,
        expanded: document.getElementById('seekGear').getAttribute('aria-expanded'), foot: [...document.querySelectorAll('.seekFoot button')].some((b) => /settings/i.test(b.textContent)) };
    });
    check(t, gear.inHead && gear.seen && gear.expanded === 'true' && !gear.foot, `on a phone, settings are the gear on the search's first line, and open in sight at the top (${JSON.stringify(gear)})`);
    // Each panel its settings open (devices, kept copies, removed folders, protect, another hub…) comes in front of the
    // search, which fills a phone's screen; it was behind it, out of sight until the search was put away.
    const panels = [];
    for (const label of await q.evaluate(() => [...document.querySelectorAll('#settings a, #settings button')].map((x) => x.textContent.trim()).filter((x) => x.endsWith('…')))) {
      await q.evaluate((l) => [...document.querySelectorAll('#settings a, #settings button')].find((x) => x.textContent.trim() === l).click(), label);
      // A dialog in #gate, or Organize's own (#organize, 22 November 2026), which stands over the reader by itself.
      await until(q, () => !document.getElementById('gate').hidden || document.getElementById('organize'), null, 5000).catch(() => {});
      const front = await q.evaluate(() => { const g = document.getElementById('gate').hidden ? document.getElementById('organize') : document.getElementById('gate'); return !!g && g.contains(document.elementFromPoint(innerWidth / 2, innerHeight / 2)); });
      panels.push(`${label} ${front ? 'in front' : 'HIDDEN'}`);
      await q.evaluate(() => { const o = document.querySelector('#organize .orgClose'); if (o) return o.click(); const x = document.querySelector('#gate .card > .x') || [...document.querySelectorAll('#gate button')].find((b) => /^(close|cancel)$/i.test(b.textContent.trim())); if (x) x.click(); else { const g = document.getElementById('gate'); g.hidden = true; g.replaceChildren(); } });
    }
    check(t, panels.length >= 5 && panels.every((x) => x.endsWith('in front')), `on a phone, each panel the search's settings open comes in front of it (${panels.join('; ')})`);
  }],

  ['to the other side', async (t) => {
    // The tab bar's "open on right" moves what is being read into a pane on the right (the front page left on the left);
    // "to other side" from the right, its only tab, closes the right pane and puts it after the tabs on the left
    // (30 October 2026; the sides swapped before). Before 30 October 2026 both only went to where it already was.
    const p = await page(t);
    await open(p, 'c-lessons-project/README.md');
    await until(p, () => document.querySelector('#panes .pane .tab.active'));
    const sides = () => p.evaluate(() => [...document.querySelectorAll('.pane')].map((e) => ({ tabs: [...e.querySelectorAll('.tab[title]')].map((b) => b.title), active: e.querySelector('.tab.active')?.title || null })));
    const split = (i, label) => p.evaluate(([i, label]) => { const b = [...document.querySelectorAll('.pane')][i].querySelector('.tabs button.split'); return b && b.textContent === label && (b.click(), true); }, [i, label]);
    const was = await sides();
    check(t, await split(0, 'to the right →'), `one pane: its tab bar says "to the right →" (${JSON.stringify(was)})`);
    await until(p, () => document.querySelectorAll('.pane').length === 2 && document.querySelectorAll('.pane')[1].querySelector('.tab.active'));
    let s = await sides();
    check(t, s.length === 2 && s[1].active === 'c-lessons-project/README.md' && !s[0].tabs.includes('c-lessons-project/README.md') && s[0].active, `"open on right" moves it to a pane on the right, something left on the left (${JSON.stringify(s)})`);
    check(t, await split(1, '← main'), 'two panes: the right one\'s bar says "← main"');
    await until(p, () => document.querySelectorAll('.pane').length === 1 && document.querySelector('.pane .tab.active')?.title === 'c-lessons-project/README.md');
    s = await sides();
    check(t, s.length === 1 && s[0].tabs.join() === ['FRONTPAGE.md', 'c-lessons-project/README.md'].join(), `"to other side" from the right closes the right pane, the tab after those on the left (${JSON.stringify(s)})`);
    // With more than one tab on its side, only that tab goes across.
    await p.click('#tree .file[data-path="c-lessons-project/dyn_array.c"]', { button: 'right' });
    await until(p, () => !document.getElementById('itemMenu').hidden);
    await p.evaluate(() => [...document.querySelectorAll('#itemMenu button')].find((b) => b.textContent === 'Open in a new tab').click());
    await until(p, () => document.querySelectorAll('.pane')[0].querySelector('.tab.active')?.title === 'c-lessons-project/dyn_array.c');
    const before = await sides();
    check(t, await split(0, 'to the right →'), `  with three tabs on the left (${JSON.stringify(before)})`);
    await until(p, () => document.querySelectorAll('.pane')[1]?.querySelector('.tab.active')?.title === 'c-lessons-project/dyn_array.c');
    s = await sides();
    check(t, s[0].tabs.join() === before[0].tabs.filter((x) => x !== 'c-lessons-project/dyn_array.c').join() && s[1].tabs.join() === 'c-lessons-project/dyn_array.c', `only that tab goes across, the others staying (${JSON.stringify(s)})`);
    // A tab has no × (the ⋯ over a tab pointed at lay over it): "Close this tab" is the first line of its menu.
    check(t, await p.evaluate(() => ![...document.querySelectorAll('.tab[title] button')].some((b) => b.textContent === '×')), 'a tab has no ×');
    await p.click('.pane .tab[title="c-lessons-project/dyn_array.c"]', { button: 'right' });
    await until(p, () => !document.getElementById('itemMenu').hidden);
    check(t, await p.evaluate(() => document.querySelector('#itemMenu button')?.textContent === 'Close this tab'), '  "Close this tab" is the first line of its menu');
    await p.evaluate(() => document.querySelector('#itemMenu button').click());
    await until(p, () => document.querySelectorAll('.pane').length === 1);
    check(t, !(await sides()).some((x) => x.tabs.includes('c-lessons-project/dyn_array.c')), '  and closes it (its pane with it, it being the only one there)');
    // A phone shows one pane: nothing there offers to open beside, which would only open it.
    const m = await page(t, PHONE);
    await open(m, 'c-lessons-project/README.md');
    await until(m, () => document.querySelector('.pane.active .tab.active'));
    check(t, await m.evaluate(() => !document.querySelector('.tabs > button.split')?.getClientRects().length), 'on a phone the tab bar has no "open on right"');
    await m.evaluate(() => { const e = document.querySelector('#tree .file[data-path="c-lessons-project/dyn_array.c"]'), r = e.getBoundingClientRect(); e.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch', clientX: r.left + 20, clientY: r.top + 10 })); });
    // A long press opens the line's menu (14 November 2026; for two days it selected the line instead).
    await until(m, () => !document.getElementById('itemMenu').hidden);
    const menu = await m.evaluate(() => [...document.querySelectorAll('#itemMenu button')].map((b) => b.textContent));
    check(t, menu[0] === 'Open' && menu.includes('Open in a new tab') && !menu.some((l) => /beside/.test(l)), `  and a file's menu begins with "Open" and offers a new tab, not "Open beside" (${menu.join(' · ')})`);
  }],

  ['a new note in sight', async (t) => {
    // The notes are listed newest first: a note just saved is brought into sight where it is, near the top, not the
    // list's last element, the oldest (as it was before 30 October 2026).
    const kept = notesOnDisk(), doc = 'c-lessons-project/README.md';
    const old = Array.from({ length: 30 }, (_, i) => ({ id: 'old' + i, doc, heading: '', headingText: '', quote: '', type: '', text: 'An older note, number ' + i + '\n\nwith a second line to take room.', ts: new Date(Date.UTC(2026, 0, 1 + i)).toISOString(), status: 'open' }));
    writeFileSync(join(ws, 'notes', 'notes.json'), JSON.stringify([...kept, ...old], null, 2) + '\n');
    const p = await page(t);
    await open(p, doc);
    await until(p, () => document.querySelectorAll('#notes .note').length >= 30, null, 10000);
    const box = () => p.evaluate((sel) => { const n = document.querySelector(sel); let s = n?.parentElement; while (s && !(s.scrollHeight > s.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(s).overflowY))) s = s.parentElement; if (!n || !s) return null; const a = n.getBoundingClientRect(), b = s.getBoundingClientRect(); return { inSight: a.bottom > b.top && a.top < b.bottom, top: Math.round(s.scrollTop) }; }, '#notes .note');
    check(t, (await box()) !== null, 'the notes list scrolls (30 older notes)');
    const text = 'The newest note ' + Date.now();
    await selectWords(p);
    await write(p, text);
    await until(p, (s) => [...document.querySelectorAll('#notes .note')].some((n) => n.textContent.includes(s)), text);
    await p.waitForTimeout(300);
    const at = await p.evaluate((s) => { const n = [...document.querySelectorAll('#notes .note')].find((x) => x.textContent.includes(s)); let c = n.parentElement; while (c && !(c.scrollHeight > c.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(c).overflowY))) c = c.parentElement; const a = n.getBoundingClientRect(), b = c.getBoundingClientRect(); return { first: n === document.querySelector('#notes .note'), inSight: a.bottom > b.top && a.top < b.bottom, last: document.querySelector('#notes .note:last-of-type')?.textContent.slice(0, 30) }; }, text);
    check(t, at.first && at.inSight, `the note just saved is first in the list and in sight, not scrolled past to the oldest (${JSON.stringify(at)})`);
    writeFileSync(join(ws, 'notes', 'notes.json'), JSON.stringify(kept, null, 2) + '\n');
  }],

  ['the ⋯ in its own place', async (t) => {
    // On a tab and a line of the file list the ⋯ takes a place of its own at the end, kept empty until it is pointed at:
    // it covers none of the line's buttons (the keep mark, the arrow, the +), the line does not change width when it
    // comes, and it stays while the pointer is on those buttons (1 November 2026: it lay over the keep mark before).
    const p = await page(t);
    await open(p, 'c-lessons-project/README.md');
    await until(p, () => document.querySelector('.pane .tab.active .keepB') && document.querySelector('#tree .file[data-path] .sideBtn'));
    for (const sel of ['.pane .tab.active', '#tree .file[data-path]:not(.active)']) {
      const e = p.locator(sel).first();
      await e.scrollIntoViewIfNeeded();   // the list is longer since the Kinds came under the inbox (21 November 2026)
      const before = await e.boundingBox();
      await p.mouse.move(before.x + 8, before.y + before.height / 2);
      await until(p, () => !document.getElementById('itemDots').hidden);
      const after = await e.boundingBox();
      const got = await p.evaluate((sel) => {
        const row = document.querySelector(sel), d = document.getElementById('itemDots'), dr = d.getBoundingClientRect();
        const hit = (x) => { const r = x.getBoundingClientRect(); return r.width > 0 && r.left < dr.right && r.right > dr.left && r.top < dr.bottom && r.bottom > dr.top; };
        return { inRow: d.parentNode === row, covers: [...row.querySelectorAll('button, .st')].filter((x) => x !== d && hit(x)).map((x) => x.className) };
      }, sel);
      check(t, got.inRow && !got.covers.length && Math.abs(after.width - before.width) < 0.5, `${sel}: the ⋯ in a place of its own, over nothing, the line the same width (${JSON.stringify(got)}, ${before.width} -> ${after.width})`);
      const btn = await p.evaluate((sel) => { const b = [...document.querySelector(sel).querySelectorAll('button')].find((x) => x.id !== 'itemDots' && x.getBoundingClientRect().width > 0); const r = b.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }, sel);
      await p.mouse.move(btn.x, btn.y);
      await p.waitForTimeout(100);
      check(t, await p.evaluate(() => !document.getElementById('itemDots').hidden), '  and it stays while the pointer is on the line\'s own button');
    }
    await p.locator('#itemDots').click();
    await until(p, () => !document.getElementById('itemMenu').hidden);
    check(t, true, 'pressed there, it opens the line\'s menu');
  }],

  ['notes', async (t) => {
    const p = await page(t);
    await open(p, 'c-lessons-project/README.md');
    // Enter is a new line, not "save".
    await p.fill('#input', 'line one');
    await p.press('#input', 'Enter');
    await p.keyboard.type('line two');
    check(t, (await p.inputValue('#input')) === 'line one\nline two', 'Enter in the note box makes a new line');
    // With nothing selected and no highlight, a note is not saved: it stays in the box, and the box says why.
    const before = notesOnDisk().length;
    await p.press('#input', 'Control+Enter');
    await p.waitForTimeout(400);
    check(t, notesOnDisk().length === before && (await p.inputValue('#input')) === 'line one\nline two' && /Select the words first/.test(await p.textContent('#context')),
      'a note with nothing to go on is not saved, and stays in the box');
    const text = 'A note from the browser test ' + Date.now();
    const on = await selectWords(p);
    await write(p, text);
    await until(p, (s) => [...document.querySelectorAll('#notes .note')].some((n) => n.textContent.includes(s)), text);
    let made = notesOnDisk().find((n) => n.text === text);
    for (let i = 0; i < 40 && !made; i++) { await p.waitForTimeout(100); made = notesOnDisk().find((n) => n.text === text); }
    check(t, made?.quote === on && !!made?.type, `on words selected, it is a highlight in the colour in use, and the note on it (${made?.type})`);
    const parent = notesOnDisk().find((n) => n.text === text);
    check(t, !!parent?.stamps?.text, 'a note reaches the server, stamped');
    await p.evaluate((id) => [...document.querySelectorAll(`#notes .note[data-id="${id}"] .meta button`)].find((b) => b.textContent === 'reply').click(), parent.id);
    await write(p, 'A reply to it');
    await until(p, () => document.querySelector('#notes .note.replyNote'));
    check(t, notesOnDisk().some((n) => n.replyTo === parent.id), 'a reply is saved with the note it answers');
    // The reply shows at once, before the server has answered; the line says "saving…" until it has (a moment).
    await until(p, () => document.getElementById('saved').textContent === 'saved', undefined, 4000).catch(() => {});
    const said = await savedLine(p);
    check(t, said === 'saved', `the saved line says "saved"${said === 'saved' ? '' : ` (it says "${said}")`}`);
    // Words selected in a document and written about: the note carries the document engine's text anchor for them
    // (marginalia-engine/html's pointAnchor, from where the selection began), and they are drawn as a highlight.
    const picked = await p.evaluate(() => {
      const para = [...document.querySelectorAll('#panes article p')].find((e) => e.firstChild?.nodeType === 3 && e.firstChild.data.trim().split(/\s+/).length > 6);
      const t0 = para.firstChild, words = t0.data.match(/^\s*\S+\s+\S+\s+\S+/)[0], r = document.createRange();
      r.setStart(t0, words.search(/\S/)); r.setEnd(t0, words.length);
      getSelection().removeAllRanges(); getSelection().addRange(r);
      document.dispatchEvent(new Event('selectionchange'));
      return r.toString().replace(/\s+/g, ' ').trim();
    });
    await until(p, (s) => (document.getElementById('context')?.textContent || '').includes(s), picked);
    const about = 'About the selected words ' + Date.now();
    await write(p, about);
    await until(p, (s) => [...document.querySelectorAll('#notes .note')].some((n) => n.textContent.includes(s)), about);
    let kept = null;
    for (let i = 0; i < 20 && !kept?.anchor; i++) { await p.waitForTimeout(150); kept = notesOnDisk().find((n) => n.text === about); }
    check(t, kept?.quote === picked && /^[0-9a-f]{16}$/.test(kept?.anchor?.block || '') && kept.anchor.start >= 0, `a note on selected words carries their text anchor (${JSON.stringify(kept?.anchor)})`);
    const shown = await until(p, (id) => document.querySelector(`#panes article mark[data-note="${id}"]`)?.textContent, kept?.id).then((h) => h.jsonValue()).catch(() => '');
    check(t, shown.replace(/\s+/g, ' ').trim() === picked, `and the words are drawn as a highlight (${JSON.stringify(shown)})`);
  }],

  // Words selected are the note box's until the reader moves to another document or pane: a redraw of the page's
  // surroundings (here the quiet look through the workspace's books, five seconds after the page starts, which draws
  // the file list and tabs again) leaves them as they are.
  ['a selection outlasts a redraw', async (t) => {
    const p = await page(t);
    await open(p, 'c-lessons-project/README.md');
    const on = await selectWords(p, 4);
    await until(p, () => Object.keys(localStorage).some((k) => k.startsWith('bookFronts:')), null, 15000);
    await p.waitForTimeout(300);
    check(t, (await p.textContent('#context')).includes(on), 'words selected before the books were looked through are still the note box\'s');
    const text = 'Written after a redraw ' + Date.now();
    await write(p, text);
    await until(p, (s) => [...document.querySelectorAll('#notes .note')].some((n) => n.textContent.includes(s)), text);
    // The note is drawn before the server has written it: wait for the file, as in "moments" (seen failing on CI, 31 October 2026).
    let saved = notesOnDisk().find((n) => n.text === text);
    for (let i = 0; i < 40 && !saved; i++) { await p.waitForTimeout(100); saved = notesOnDisk().find((n) => n.text === text); }
    check(t, saved?.quote === on, `and the note is saved on them${saved ? (saved.quote === on ? '' : ` (on ${JSON.stringify(saved.quote)})`) : ' (not on the server after 4 s)'}`);
    const again = await selectWords(p, 5);
    // A loose file at the top (a starter file's line is inside the starter collection now, closed).
    await p.evaluate(() => document.querySelector('#tree .file[data-path="styled.html"]').click());
    await until(p, () => location.search.includes('styled.html'));
    check(t, !(await p.textContent('#context')).includes(again), 'opening another document lets them go');
  }],

  // The note box writes markdown with the engine's keys (marginalia-engine/markdown); a picture pasted into it is added to
  // the inbox and written in, shown small under the box and in the note; pressed, the gallery of the document's
  // pictures opens. In the notes, the words stand out to the left and what is written goes in under them.
  ['note box markdown and pictures', async (t) => {
    const p = await page(t);
    await open(p, 'c-lessons-project/README.md');
    await until(p, () => document.querySelector('#panes .pane.active article p'));
    await p.click('#input');
    await p.keyboard.type('- one');
    await p.keyboard.press('Enter');
    await p.keyboard.type('two');
    await p.keyboard.press('Enter');
    await p.keyboard.press('Enter');
    await p.keyboard.type('see the proof');
    const list = await p.inputValue('#input');
    await p.evaluate(() => { const i = document.getElementById('input'); const at = i.value.indexOf('the proof'); i.setSelectionRange(at, at + 9); });
    await p.keyboard.press('[');
    await p.keyboard.type('docs/a.md');
    await p.evaluate(() => { const i = document.getElementById('input'); const at = i.value.indexOf('see'); i.setSelectionRange(at, at + 3); });
    await p.keyboard.press('"');
    check(t, list === '- one\n- two\n\nsee the proof' && (await p.inputValue('#input')) === '- one\n- two\n\n"see" [the proof](docs/a.md)', `the note box: a list goes on and is left by Enter on an empty item; [ makes a link of words selected, " puts them in quotes (${JSON.stringify(await p.inputValue('#input'))})`);
    // A picture pasted: into the inbox, written in, shown under the box. (A picture of its own: the fixture's PNG is the
    // trip's photos' bytes, which the hub has already: that case is below.)
    await p.evaluate(async () => {
      const i = document.getElementById('input'), c = document.createElement('canvas');
      c.width = 5; c.height = 4;
      c.getContext('2d').fillStyle = '#3a7'; c.getContext('2d').fillRect(1, 1, 3, 2);
      i.setSelectionRange(i.value.length, i.value.length);
      const blob = await new Promise((ok) => c.toBlob(ok, 'image/png')), dt = new DataTransfer();
      dt.items.add(new File([blob], 'image.png', { type: 'image/png' }));
      i.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    });
    await until(p, () => /!\[pasted [^\]]+\]\(inbox\/pasted%20[^)]+\.png\)/.test(document.getElementById('input').value), null, 10000);
    await until(p, () => document.querySelector('#notePics img.notePic')?.naturalWidth > 0, null, 10000);
    const pasted = /\(inbox\/([^)]+)\)/.exec(await p.inputValue('#input'))[1];
    // A picture copied from a page as HTML, with no file (written into it as data): the same. Another picture than the
    // first: the same bytes twice would be one file on the hub (ORGANIZATION.md, step 4), and the note one picture.
    await p.evaluate(() => {
      const i = document.getElementById('input'), dt = new DataTransfer(), c = document.createElement('canvas');
      c.width = c.height = 3;
      c.getContext('2d').fillRect(0, 0, 2, 2);
      i.setSelectionRange(i.value.length, i.value.length);
      dt.setData('text/html', `<p>copied</p><img alt="x" src="${c.toDataURL('image/png')}">`);
      i.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    });
    await until(p, () => document.getElementById('input').value.match(/\]\(inbox\//g)?.length === 2, null, 10000);
    await until(p, () => !document.querySelector('#tree .pending, .pending'), null, 15000).catch(() => {});
    check(t, true, `a picture pasted (a file, or copied HTML with the picture in it) is added to the inbox, written into the note, and shown under the box (${decodeURIComponent(pasted)})`);
    // A picture whose bytes the hub has already (ORGANIZATION.md, steps 4 and 8): not written again, written into the note
    // under the hub's path, and shown (found 22 November 2026: it was written in under the inbox path nothing was at).
    await fetch(base + '/api/upload?path=' + encodeURIComponent('pics known/known.png'), { method: 'POST', body: Buffer.from(PNG, 'base64') });
    await p.evaluate((b64) => {
      const i = document.getElementById('input');
      i.setSelectionRange(i.value.length, i.value.length);
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)), dt = new DataTransfer();
      dt.items.add(new File([bytes], 'image.png', { type: 'image/png' }));
      i.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    }, PNG);
    await until(p, () => (document.getElementById('input').value.match(/!\[[^\]]*\]\(([^)]+)\)/g) || []).length === 3, null, 10000);
    const third = /!\[[^\]]*\]\(([^)]+)\)$/.exec((await p.inputValue('#input')).trim())?.[1] || '';
    await until(p, () => [...document.querySelectorAll('#notePics img.notePic')].length === 3 && [...document.querySelectorAll('#notePics img.notePic')].every((i) => i.naturalWidth > 0), null, 10000).catch(() => {});
    const shows = await p.evaluate(() => [...document.querySelectorAll('#notePics img.notePic')].map((i) => i.naturalWidth > 0));
    check(t, !third.startsWith('inbox/') && shows.length === 3 && shows.every(Boolean), `a picture the hub has already is written in under the hub's path, and shows (${decodeURIComponent(third)}; ${shows})`);
    // The sync dialog asks once whether the two are one item (Section 10, 6½): one item, as it is.
    await until(p, () => /^Sync/.test(document.querySelector('#gate:not([hidden]) h2')?.textContent || ''), null, 10000);
    await p.evaluate(() => [...document.querySelectorAll('#gate button')].find((b) => b.textContent === 'One item').click());
    await until(p, () => document.getElementById('gate').hidden);
    await p.evaluate((ref) => { const i = document.getElementById('input'); i.value = i.value.split('](' + ref + ')').join('](REMOVED)').replace(/!\[[^\]]*\]\(REMOVED\)/, ''); i.dispatchEvent(new Event('input')); }, third);   // the rest of this check counts two
    // The photo button (what a phone uses): a large photo chosen through it is cropped, or not, then redrawn as a JPEG of
    // at most 2048 pixels on its long side (notePhoto), kept, written in, and shown under the box.
    check(t, (await p.getAttribute('#photoInput', 'accept')) === 'image/*' && (await p.getAttribute('#photoInput', 'capture')) == null, 'the photo input asks for pictures, without `capture` (which would leave a phone the camera alone)');
    // Each photo goes through the crop step (cropPhoto): "Whole photo" keeps it all; a corner dragged in, then "Crop",
    // keeps what is in the frame; "Cancel" adds nothing.
    const choose = (name) => p.evaluate(async (name) => {
      const c = document.createElement('canvas');
      c.width = 3000; c.height = 2000;
      const g = c.getContext('2d');
      for (let i = 0; i < 400; i++) { g.fillStyle = `hsl(${i * 37 % 360} 70% 50%)`; g.fillRect((i * 97) % 3000, (i * 53) % 2000, 120, 90); }
      const blob = await new Promise((ok) => c.toBlob(ok, 'image/png'));
      const i = document.getElementById('input');
      i.focus();
      i.setSelectionRange(i.value.length, i.value.length);
      const dt = new DataTransfer();
      dt.items.add(new File([blob], name + '.png', { type: 'image/png' }));
      const f = document.getElementById('photoInput');
      f.files = dt.files;
      f.dispatchEvent(new Event('change'));
    }, name);
    const shown = (name) => until(p, (name) => { const m = [...document.querySelectorAll('#notePics img.notePic')].find((x) => x.alt === name); return m?.naturalWidth ? [m.naturalWidth, m.naturalHeight] : null; }, name, 15000).then((h) => h.jsonValue());
    await choose('IMG_0001');
    await p.waitForSelector('#cropBox .cropFrame', { timeout: 15000 });
    await p.click('#cropBox button:has-text("Whole photo")');
    await until(p, () => /\]\(inbox\/IMG_0001\.jpg\)/.test(document.getElementById('input').value), null, 15000);
    const photo = await shown('IMG_0001');
    check(t, photo[0] === 2048 && photo[1] === 1365 && !(await p.$('#cropBox')), `a photo from the photo button, kept whole at the crop step, is made a JPEG of at most 2048 pixels and written into the note (${photo.join('×')})`);
    await choose('IMG_0002');
    await p.waitForSelector('#cropBox .cropFrame', { timeout: 15000 });
    await p.waitForTimeout(100);
    const knob = await p.locator('#cropBox .cropKnob.se').boundingBox(), frameBox = await p.locator('#cropBox .cropFrame').boundingBox();
    await p.mouse.move(knob.x + knob.width / 2, knob.y + knob.height / 2);
    await p.mouse.down();
    await p.mouse.move(knob.x - frameBox.width / 2, knob.y, { steps: 6 });
    await p.mouse.up();
    await p.click('#cropBox button.go');
    await until(p, () => /\]\(inbox\/IMG_0002\.jpg\)/.test(document.getElementById('input').value), null, 15000);
    const cropped = await shown('IMG_0002');
    check(t, cropped[0] > 1000 && cropped[0] < 1800 && cropped[1] > 1500 && cropped[1] < 2000, `a corner dragged in at the crop step keeps what is in the frame, at the photo's own resolution (${cropped.join('×')})`);
    const before = await p.inputValue('#input');
    await choose('IMG_0003');
    await p.waitForSelector('#cropBox .cropFrame', { timeout: 15000 });
    await p.keyboard.press('Escape');
    await until(p, () => !document.getElementById('cropBox'));
    await p.waitForTimeout(300);
    check(t, (await p.inputValue('#input')) === before && (await p.evaluate(() => document.activeElement?.id)) === 'input', 'cancelled at the crop step (Escape), nothing is added, and the note box has the keyboard again');
    // Taken out again, so the note below holds the pictures the rest of this check counts.
    await p.evaluate(() => { const i = document.getElementById('input'); i.value = i.value.replace(/!\[IMG_000[12]\]\([^)]*\)/g, ''); i.dispatchEvent(new Event('input')); });
    // The note saved with it, and a picture of the workspace's: both small in the note; the gallery steps through them.
    await p.evaluate(() => { const i = document.getElementById('input'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); });
    await p.keyboard.type(' ![a trip](trips/pictures/photo-1.png)');
    await selectWords(p, 7);
    await p.press('#input', 'Control+Enter');
    await until(p, () => document.querySelectorAll('#notes .note .notePic').length === 3, null, 10000);
    await until(p, () => [...document.querySelectorAll('#notes .note .notePic')].every((m) => m.naturalWidth > 0), null, 10000);
    await p.click('#notes .note .notePic >> nth=2');
    await until(p, () => document.getElementById('gallery'));
    const first = await p.evaluate(() => [document.querySelector('#gallery .viewbar small').textContent, document.querySelector('#gallery .viewbar > span').textContent]);
    await p.keyboard.press('ArrowLeft');
    const second = await p.evaluate(() => document.querySelector('#gallery .viewbar small').textContent);
    await until(p, () => document.querySelector('#gallery .stage img')?.naturalWidth > 0, null, 5000);
    // The note box stays over it (the same box), and the notes beside it; keys typed in the box are the box's.
    const over = await p.evaluate(() => {
      const at = (sel) => { const r = document.querySelector(sel).getBoundingClientRect(); return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); };
      return { box: !!at('#input')?.closest('#composer'), notes: !!at('#notes')?.closest('#right'), gallery: !!at('#gallery .stage')?.closest('#gallery') };
    });
    await p.click('#input');
    await p.keyboard.type('while looking');
    await p.keyboard.press('ArrowLeft');
    const typed = await p.evaluate(() => [document.getElementById('input').value, document.querySelector('#gallery .viewbar small').textContent]);
    check(t, over.box && over.notes && over.gallery && typed[0] === 'while looking' && typed[1] === '2 of 3', `the gallery covers the pages only: the note box over it, typed into as ever, and the notes beside it (${JSON.stringify(over)}, ${JSON.stringify(typed)})`);
    await p.click('#gallery .viewbar > span');   // out of the note box: Escape is the gallery's again
    await p.keyboard.press('Escape');
    check(t, first[0] === '3 of 3' && first[1] === 'a trip' && second === '2 of 3' && (await p.evaluate(() => !document.getElementById('gallery'))),
      `the note's pictures, small; pressed, the gallery of the document's pictures, stepped with the arrows, closed with Escape (${first.join(' · ')} → ${second})`);
    const look = await p.evaluate(() => {
      const n = [...document.querySelectorAll('#notes .note.onWords')].find((x) => x.querySelector('.notePic')), q = n?.querySelector('.quote'), tx = n?.querySelector('.text');
      return { quote: q && getComputedStyle(q).fontSize, italic: q && getComputedStyle(q).fontStyle, text: tx && getComputedStyle(tx).fontSize, under: tx && q && tx.getBoundingClientRect().left - q.getBoundingClientRect().left };
    });
    check(t, look.quote === '16px' && look.italic === 'italic' && look.text === '15px' && look.under >= 20, `in the notes, the words a touch larger and italic at the left, what is written in under them (${JSON.stringify(look)})`);
    // The line under a note (REVIEW.md 131): when at its start; reply, edit, copy and "more" at its end, together on a line
    // (under the when where that is long);
    // link and delete behind "more", delete in the colour of what is not undone.
    const line = await p.evaluate(() => {
      const n = [...document.querySelectorAll('#notes .note.onWords')].find((x) => x.querySelector('.notePic')), m = n.querySelector(':scope > .meta'), shown = (e) => !!e.getClientRects().length;
      const acts = [...m.querySelectorAll('.acts button')], more = m.querySelector('.more'), del = more.querySelector('.del'), before = { more: shown(more), del: shown(del) };
      const ys = acts.map((e) => { const r = e.getBoundingClientRect(); return (r.top + r.bottom) / 2; }), h0 = n.offsetHeight;
      m.querySelector('.moreBtn').click();
      const out = { pushed: n.offsetHeight - h0, over: getComputedStyle(more).position, names: acts.map((x) => x.textContent).join(' '), oneLine: Math.max(...ys) - Math.min(...ys) < 6, ys, before, after: { more: shown(more), del: shown(del), names: [...more.querySelectorAll('button')].map((x) => x.textContent).join(' ') }, left: Math.round(m.querySelector('.when').getBoundingClientRect().left - n.querySelector('.text').getBoundingClientRect().left),
        quiet: getComputedStyle(acts[0]).color === getComputedStyle(m).color, danger: getComputedStyle(del).color !== getComputedStyle(acts[0]).color, open: m.querySelector('.moreBtn').getAttribute('aria-expanded') };
      m.querySelector('.moreBtn').click();
      return { ...out, shut: !shown(more) };
    });
    check(t, line.names === 'reply edit copy ⋯' && line.oneLine && !line.before.more && !line.before.del && line.after.more && line.after.del && line.after.names === 'link delete' && line.left === 0 && line.quiet && line.danger && line.open === 'true' && line.shut && line.pushed === 0 && line.over === 'absolute',
      `under a note: when and where, then reply, edit, copy and more together on one line, quiet; link and delete only behind "more", in a tiny flyout over the note that pushes nothing down, delete in its own colour (${JSON.stringify(line)})`);
    // Open, the settings have the sidebar to themselves; shut, the search, the list and the outline are back.
    const side = async () => p.evaluate(() => Object.fromEntries(['settings', 'findWrap', 'tree', 'toc'].map((id) => [id, !!document.getElementById(id).getClientRects().length])));
    await p.evaluate(() => document.getElementById('settingsBtn').click());
    const sOpen = await side(), fits = await p.evaluate(() => { const s = document.getElementById('settings').getBoundingClientRect(), n = document.getElementById('side').getBoundingClientRect(); return s.bottom <= n.bottom + 1 && s.height > n.height * 0.6; });
    await p.evaluate(() => document.getElementById('settingsBtn').click());
    const sShut = await side();
    check(t, sOpen.settings && !sOpen.findWrap && !sOpen.tree && !sOpen.toc && fits && !sShut.settings && sShut.findWrap && sShut.tree, `open, the settings have the sidebar to themselves, nothing drawn under their cut; shut, the search and the list are back (${JSON.stringify(sOpen)}, ${JSON.stringify(sShut)}, ${fits})`);
  }],

  // What is written in the note box is not thrown away without asking (Escape, ×, editing another note), and only when
  // something would be lost; leaving the page with something written, the browser asks.
  ['nothing written is lost', async (t) => {
    const d = 'discrete-math/lessons/6-counting.md';
    const a = await api('/api/notes', 'POST', { doc: d, quote: 'without listing them', text: 'First thought' });
    const p = await page(t);
    await open(p, d);
    await until(p, (id) => document.querySelector(`#notes .note[data-id="${id}"]`), a.id);
    const ctx = () => p.evaluate(() => document.getElementById('context').textContent);
    const edit = () => p.evaluate((id) => [...document.querySelectorAll(`#notes .note[data-id="${id}"] .meta button`)].find((b) => b.textContent === 'edit').click(), a.id);
    await edit();
    await until(p, () => document.getElementById('input').value === 'First thought');
    await p.focus('#input');
    await p.keyboard.press('Escape');
    const plain = { ctx: await ctx(), box: await p.inputValue('#input') };
    await edit();
    await until(p, () => document.getElementById('input').value === 'First thought');
    await p.focus('#input');
    await p.keyboard.press('End');
    await p.keyboard.type(', and more');
    await p.keyboard.press('Escape');
    const asked = { ctx: await ctx(), box: await p.inputValue('#input') };
    await p.click('#context button:has-text("keep writing")');
    const kept = { ctx: await ctx(), box: await p.inputValue('#input') };
    await p.focus('#input');
    await p.keyboard.press('Escape');
    await p.keyboard.press('Escape');
    const gone = { ctx: await ctx(), box: await p.inputValue('#input') };
    check(t, !/Discard/.test(plain.ctx) && plain.box === '' && /Discard what you wrote\?/.test(asked.ctx) && asked.box === 'First thought, and more'
      && !/Discard/.test(kept.ctx) && kept.box === 'First thought, and more' && /Editing/.test(kept.ctx) && !/Discard|Editing/.test(gone.ctx) && gone.box === '',
      `Escape with nothing changed leaves at once; with changes it asks, "keep writing" keeps them, Escape again lets them go (${JSON.stringify({ plain, asked, kept, gone })})`);
    // A draft of a new note, then "edit" on a note: asked first; "discard" goes on to it.
    await p.fill('#input', 'A draft of my own');
    await edit();
    const draft = { ctx: await ctx(), box: await p.inputValue('#input') };
    await p.click('#context button.discard');
    await until(p, () => document.getElementById('input').value === 'First thought');
    check(t, /Discard what you wrote\?/.test(draft.ctx) && draft.box === 'A draft of my own' && notesOnDisk().find((n) => n.id === a.id)?.text === 'First thought',
      `editing a note over a draft asks first, and "discard" goes on to it; nothing was saved (${JSON.stringify(draft)})`);
    // Leaving with something written: the browser asks.
    await p.focus('#input');
    await p.keyboard.type(' — unsaved');
    let asks = '';
    p.on('dialog', (dl) => { asks = dl.type(); dl.dismiss().catch(() => {}); });
    await p.close({ runBeforeUnload: true });
    await new Promise((ok) => setTimeout(ok, 500));
    check(t, asks === 'beforeunload', `leaving the page with something written, the browser asks (${asks || 'no dialog'})`);
  }],

  // A note's text is markdown: headings (# to ####, # the largest; a tag, #fav, is not one), code coloured by its
  // language, lists nested by the note box's Tab, quotes, rules, task boxes; HTML typed in it is shown as typed, and a
  // link to another note opens that note.
  ['markdown in a note', async (t) => {
    const d = 'discrete-math/lessons/6-counting.md';
    const to = await api('/api/notes', 'POST', { doc: d, quote: 'without listing them', text: 'the one linked to' });
    const re1 = await api('/api/notes', 'POST', { doc: d, replyTo: to.id, text: 'a reply' });
    await api('/api/notes', 'POST', { doc: d, replyTo: re1.id, text: 'a reply to the reply' });
    const text = '# Big idea\n\nWhy it works.\n## Smaller\n### Smaller still\n#### Least, with [a link](docs/a.md)\n#fav and #todo stay tags\n'
      + 'Some **bold**, _slanted_, ~~gone~~ and `inline code`; std::vector<int> v; <b>as typed</b>\nline two, under it\n\n'
      + '1. first\n  - nested by the box\'s Tab\n  - [x] a done task\n2. second\n\n> a quote\n\nabove a rule\n---\n\n'
      + '```java\npublic class Hi { int n = 1; }\n```\n'
      + `see [the other note](${d}#note:${to.id}) and https://example.com/x.`;
    const n = await api('/api/notes', 'POST', { doc: d, text });
    const p = await page(t);
    await open(p, d);
    await until(p, (id) => document.querySelector(`#notes .note[data-id="${id}"] .nh`), n.id);
    const got = await p.evaluate((id) => {
      const box = document.querySelector(`#notes .note[data-id="${id}"] .text`), q = (s) => box.querySelector(s);
      const web = [...box.querySelectorAll('a.ref')].find((a) => a.textContent === 'https://example.com/x');
      return {
        heads: [...box.querySelectorAll('.nh')].map((h) => [h.textContent, h.getAttribute('aria-level'), parseFloat(getComputedStyle(h).fontSize)]),
        headLink: !!q('.nh4 a.ref'), tags: box.textContent.includes('#fav and #todo stay tags') && box.textContent.includes('Why it works.'),
        inline: [q('strong')?.textContent, q('em')?.textContent, q('del')?.textContent, q('p > code')?.textContent],
        typed: box.textContent.includes('std::vector<int> v; <b>as typed</b>') && !q('b'), br: !!q('p br'),
        list: [...box.querySelectorAll('ol > li')].map((li) => li.firstChild.textContent.trim()), nested: [...box.querySelectorAll('ol > li > ul > li')].map((li) => li.textContent),
        quote: q('blockquote')?.textContent.trim(), rule: !!q('hr') && !box.querySelector('.nh')?.textContent.includes('above a rule'),
        code: q('pre code.language-java')?.textContent, coloured: !!q('pre code .hljs-keyword') && getComputedStyle(q('pre code .hljs-keyword')).color !== getComputedStyle(q('pre code')).color,
        mono: /mono|menlo|consolas/i.test(getComputedStyle(q('pre code')).fontFamily),
        web: web ? [web.target, web.getAttribute('href')] : null,
      };
    }, n.id);
    const sizes = got.heads.map((h) => h[2]);
    check(t, got.heads.map((h) => h[0] + '/' + h[1]).join(' | ') === 'Big idea/1 | Smaller/2 | Smaller still/3 | Least, with a link/4' && sizes.every((x, i) => !i || x < sizes[i - 1]) && got.headLink && got.tags,
      `# to #### at a line's start are headings, # the largest, links in them work; tags are as typed (${JSON.stringify(got.heads)})`);
    check(t, got.inline.join('|') === 'bold|slanted|gone|inline code' && got.typed && got.br, `bold, slanted, struck out and inline code; HTML shown as typed; a line break kept (${JSON.stringify([got.inline, got.typed, got.br])})`);
    check(t, got.list.join('|') === 'first|second' && got.nested.join('|') === "nested by the box's Tab|☑ a done task" && got.quote === 'a quote' && got.rule,
      `a numbered list with a list nested in it by two spaces, a task box, a quote and a rule (not a heading) (${JSON.stringify([got.list, got.nested, got.quote, got.rule])})`);
    check(t, got.code === 'public class Hi { int n = 1; }\n' && got.coloured && got.mono, `\`\`\`java code is in the code typeface, coloured as a document's (${JSON.stringify([got.code, got.coloured, got.mono])})`);
    check(t, got.web?.[0] === '_blank' && got.web?.[1] === 'https://example.com/x', `a web address is a link that opens in a new tab, the full stop after it left out (${JSON.stringify(got.web)})`);
    // In the panel a link to a note opens it in place (since 10 November 2026: "links between annotations"); "go to it" brings it up.
    await p.evaluate((id) => [...document.querySelectorAll(`#notes .note[data-id="${id}"] .text a.ref`)].find((a) => a.textContent === 'the other note').click(), n.id);
    await until(p, (id) => document.querySelector(`#notes .note[data-id="${id}"] .linkCard .lcGo`), n.id);
    await p.click(`#notes .note[data-id="${n.id}"] .linkCard .lcGo`);
    const on = await until(p, (id) => document.querySelector(`#notes .note.on[data-id="${id}"]`), to.id).then(() => true, () => false);
    check(t, on, 'a link to another note opens it in place, and "go to it" brings that note up');
    // Exported as Markdown: the notes as written, each passage numbered, its words quoted, a link to a note here to its number.
    p.once('dialog', (dl) => dl.accept('Ada'));
    const [file] = await Promise.all([p.waitForEvent('download'), p.selectOption('#notes select.exportNotes', 'md')]);
    const md = readFileSync(await file.path(), 'utf8'), at = (/## (\d+)\n\n> without listing them\n\nthe one linked to/.exec(md) || [])[1];   // other checks may have notes here too
    check(t, file.suggestedFilename().endsWith('-ada-annotations.md') && /^# .+\n\n_Annotated by Ada · /.test(md) && at && md.includes('```java\npublic class Hi { int n = 1; }\n```')
      && md.includes('\n### Big idea\n') && md.includes('\n###### Least') && md.includes('std::vector<int> v;') && md.includes(`[the other note (→ ${at})](#${at})`) && md.includes('the one linked to\n\n↳ a reply\n\n↳ a reply to the reply'),
      `"export… as Markdown" saves the replies at any depth, and the notes as written, numbered, the words quoted, a link to a note to its number (${file.suggestedFilename()}: ${JSON.stringify(md.slice(0, 160))}…)`);
    // As a web page: what was written in the body's weight, not bold; every reply, however deep, one step in.
    p.once('dialog', (dl) => dl.accept('Ada'));
    const [page2] = await Promise.all([p.waitForEvent('download'), p.selectOption('#notes select.exportNotes', 'html')]);
    const html = readFileSync(await page2.path(), 'utf8');
    const v = await p.context().newPage();
    await v.setContent(html);
    const look = await v.evaluate(() => { const ps = [...document.querySelectorAll('.said p')]; return { weights: [...new Set(ps.map((x) => getComputedStyle(x).fontWeight))], re: ps.filter((x) => x.classList.contains('re')).map((x) => [x.textContent, parseFloat(getComputedStyle(x).marginLeft)]) }; });
    await v.close();
    check(t, look.weights.join() === '400' && JSON.stringify(look.re) === JSON.stringify([['↳ a reply', 22], ['↳ a reply to the reply', 22]]), `exported as a web page: the notes not bold, each reply (a reply to a reply too) one step in (${JSON.stringify(look)})`);
  }],

  // "copy" under a note (13 November 2026): the note and every reply under it, as rich text by default (the highlight in
  // italics in quotes, the note in bold, its picture inside the copy, a link to a document pointed at the hub) with the
  // Markdown beside it; "copy as Markdown" at the top of the notes copies the Markdown alone, and is kept on the device.
  ['copy a note', async (t) => {
    const d = 'discrete-math/lessons/6-counting.md';
    const top = await api('/api/notes', 'POST', { doc: d, quote: 'without listing them', text: 'Why **this** works\n\n![a photo](trips/pictures/photo-1.png) and [the trip](trips/notes.md)' });
    const re1 = await api('/api/notes', 'POST', { doc: d, replyTo: top.id, text: 'copied reply' });
    await api('/api/notes', 'POST', { doc: d, replyTo: re1.id, text: 'copied reply to the reply' });
    await api('/api/notes', 'POST', { doc: d, text: 'not under it' });
    const p = await page(t);
    await p.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base });
    await open(p, d);
    const btn = (id) => `#notes .note[data-id="${id}"] > .meta button.copyNote`;
    await until(p, (sel) => document.querySelector(sel), btn(top.id));
    const asked = await p.evaluate(() => document.querySelector('#notes select.copyAs')?.value);
    await p.click(btn(top.id));
    await until(p, (sel) => document.querySelector(sel).textContent === 'copied', btn(top.id), 15000);
    const clip = () => p.evaluate(async () => { const [item] = await navigator.clipboard.read(); const out = { types: [...item.types] }; for (const ty of item.types) out[ty] = await (await item.getType(ty)).text(); return out; });
    const rich = await clip(), html = rich['text/html'] || '';
    const look = await p.evaluate((h) => {
      const box = document.createElement('div');
      box.innerHTML = h;
      return { em: box.querySelector('em')?.textContent, strong: [...box.querySelectorAll('strong')].map((b) => b.textContent).join('|'),
        img: (box.querySelector('img')?.getAttribute('src') || '').slice(0, 22), link: box.querySelector('a')?.getAttribute('href') || '',
        replies: [...box.querySelectorAll(':scope > div')].slice(1).map((x) => x.textContent.trim()), indent: [...box.querySelectorAll(':scope > div')].slice(1).every((x) => parseFloat(x.style.marginLeft) > 0) };
    }, html);
    check(t, asked === 'rich' && look.em === '“without listing them”' && /^Why \|this\| works\|/.test(look.strong) && look.img === 'data:image/png;base64,'
      && look.link === base + '/?doc=' + encodeURIComponent('trips/notes.md') && look.replies.join('|') === '↳ copied reply|↳ copied reply to the reply' && look.indent && !html.includes('not under it'),
      `rich text by default: the highlight in italics in quotes, the note in bold, its picture inside, the link to the hub, every reply under it set in, nothing else (${JSON.stringify(look)})`);
    check(t, rich['text/plain']?.startsWith('*“without listing them”*\n\n**Why** **this** **works**') && rich['text/plain'].includes('↳ **copied reply to the reply**'),
      `the Markdown beside it, for a place that takes plain text (${JSON.stringify(rich['text/plain'])})`);
    await p.selectOption('#notes select.copyAs', 'md');
    await until(p, (sel) => document.querySelector(sel), btn(re1.id));
    await p.click(btn(re1.id));
    await until(p, (sel) => document.querySelector(sel).textContent === 'copied', btn(re1.id));
    const md = await clip();
    await p.reload();
    await until(p, () => document.querySelector('#notes select.copyAs'));
    const kept = await p.evaluate(() => document.querySelector('#notes select.copyAs').value);
    check(t, md['text/plain'] === '**copied reply**\n\n↳ **copied reply to the reply**\n' && !md['text/html'] && kept === 'md',
      `"copy as Markdown": a reply and the reply under it, as Markdown alone; the choice kept on reloading (${JSON.stringify({ md, kept })})`);
  }],

  // A folder's page as a table: the switch over its listing; a line for each file with its kind, its size from the
  // server, when it changed and a download button; the headings sort it; the choice kept for the folder.
  ['folder as a table', async (t) => {
    const p = await page(t);
    await open(p, 'shelf/find/');
    await until(p, () => document.querySelector('.viewAs'));
    const offered = await p.evaluate(() => [...document.querySelectorAll('.viewAs button')].map((b) => b.textContent + ':' + b.getAttribute('aria-pressed')).join(' '));
    await p.click('.viewAs button:has-text("table")');
    await until(p, () => document.querySelectorAll('table.files tbody tr').length === 2 && [...document.querySelectorAll('table.files td.size')].every((c) => c.textContent !== '—'));
    const rows = () => p.evaluate(() => [...document.querySelectorAll('table.files tbody tr')].map((r) => [r.dataset.path, r.querySelector('.kind').textContent, r.querySelector('.size').textContent, !!r.querySelector('.sign svg'), !!r.querySelector('a.dlB'), r.querySelector('.when').textContent]));
    const first = await rows();
    const kb = (f) => { const n = statSync(join(ws, f)).size; return n < 1024 ? n + ' B' : Math.max(1, Math.round(n / 1024)) + ' KB'; };
    const want = { 'shelf/find/find.html': ['HTML', kb('shelf/find/find.html')], 'shelf/find/pages.pdf': ['PDF', kb('shelf/find/pages.pdf')] };
    check(t, offered === 'gallery:true table:false' && first.every((r) => want[r[0]]?.[0] === r[1] && want[r[0]]?.[1] === r[2] && r[3] && r[4] && /\d{4}/.test(r[5])),
      `"gallery" and "table" over a folder's listing; as a table, a line for each file: its sign, kind, size from the server, date and a download button (${offered}; ${JSON.stringify(first)})`);
    // A small picture beside the sign: a PDF's first page; an HTML page's first part drawn small (since 12 November 2026: fileThumb).
    const pdfPic = await until(p, () => document.querySelector('table.files tr[data-path="shelf/find/pages.pdf"] td.pic img')?.naturalWidth > 0, null, 15000).then(() => true, () => false);
    const htmlPic = await until(p, () => document.querySelector('table.files tr[data-path="shelf/find/find.html"] td.pic img.page')?.naturalWidth > 0, null, 15000).then(() => true, () => false);
    check(t, pdfPic && htmlPic, `a small picture beside the sign: a PDF's first page, an HTML page drawn small (${JSON.stringify({ pdfPic, htmlPic })})`);
    await p.click('table.files th.size button');
    const bySize = (await rows()).map((r) => r[0]);
    const bigger = statSync(join(ws, 'shelf/find/pages.pdf')).size > statSync(join(ws, 'shelf/find/find.html')).size ? 'shelf/find/pages.pdf' : 'shelf/find/find.html';
    const sorted = await p.evaluate(() => document.querySelector('table.files th.size').getAttribute('aria-sort'));
    check(t, bySize[0] === bigger && sorted === 'descending', `"Size" sorts it, the largest first (${JSON.stringify(bySize)}, ${sorted})`);
    const [file] = await Promise.all([p.waitForEvent('download'), p.click('table.files tr[data-path="shelf/find/pages.pdf"] a.dlB')]);
    const same = readFileSync(await file.path()).equals(readFileSync(join(ws, 'shelf/find/pages.pdf')));
    const stayed = await p.evaluate(() => !!document.querySelector('table.files'));
    check(t, file.suggestedFilename() === 'pages.pdf' && same && stayed, `the download button saves the file itself, and the page stays (${file.suggestedFilename()}, same bytes: ${same})`);
    // Kept on this device from its line, as from a gallery's card; pressed again, the copy goes.
    const keepB = 'table.files tr[data-path="shelf/find/pages.pdf"] button.keepB';
    const keepTitle = await p.evaluate((s) => document.querySelector(s)?.title, keepB);
    await p.click(keepB);
    const keptHere = await until(p, (s) => document.querySelector(s)?.classList.contains('kept'), keepB, 10000).then(() => true, () => false);
    await p.click(keepB);
    const dropped = await until(p, (s) => { const b = document.querySelector(s); return b && !b.classList.contains('kept') && !b.disabled; }, keepB, 10000).then(() => true, () => false);
    check(t, /keep a copy on this device/i.test(keepTitle || '') && keptHere && dropped, `each line can be kept on this device ("${keepTitle}"), and the copy removed again (${JSON.stringify({ keptHere, dropped })})`);
    await open(p, 'shelf/find/');
    const kept = await until(p, () => document.querySelector('table.files tbody tr')).then(() => true, () => false);
    await p.click('table.files tr[data-path="shelf/find/find.html"] td.name');
    const opened = await until(p, () => new URLSearchParams(location.search).get('doc') === 'shelf/find/find.html').then(() => true, () => false);
    await open(p, 'shelf/find/');
    await until(p, () => document.querySelector('.viewAs'));
    await p.click('.viewAs button:has-text("gallery")');
    const back = await p.evaluate(() => !document.querySelector('table.files') && !!document.querySelector('.listing .thumbs, .listing .item'));
    check(t, kept && opened && back, `the table is kept for the folder; pressing a line opens the file; "gallery" goes back (${JSON.stringify({ kept, opened, back })})`);
    await open(p, 'trips/pictures/');
    await until(p, () => document.querySelector('.viewAs'));
    await p.click('.viewAs button:has-text("table")');
    const shots = await until(p, () => { const m = [...document.querySelectorAll('table.files td.pic img')]; return m.length === 4 && m.every((x) => x.naturalWidth > 0); }, null, 10000).then(() => true, () => false);
    check(t, shots, 'a folder of pictures as a table: each line with its picture, small');
    // Scrolled down, the bar (gallery or table, the cards' size) stays at the top of the pane, and a table's headings under it.
    await p.setViewportSize({ width: 1000, height: 360 });
    const stuck = () => p.evaluate(() => {
      const sc = document.querySelector('#panes .pane.active .scroller'), bar = document.querySelector('#panes .pane.active .listBar'), th = document.querySelector('#panes .pane.active table.files thead th');
      // Down until what is listed has gone in under the bar by 30 pixels (the table's headings leave with the table's end).
      const list = bar.nextElementSibling, top0 = sc.getBoundingClientRect().top;
      sc.scrollTop += list.getBoundingClientRect().top - top0 + 30;
      const top = sc.getBoundingClientRect().top, b = bar?.getBoundingClientRect();
      return { scrolled: sc.scrollTop > 40, bar: b ? Math.round(b.top - top) : null, head: th ? Math.round(th.getBoundingClientRect().top - b.bottom) : null, slider: !!bar?.querySelector('.cardSize') };
    });
    await p.waitForTimeout(100);
    const asTable = await stuck();
    await p.click('.viewAs button:has-text("gallery")');
    await until(p, () => document.querySelector('#panes .pane.active .listBar .cardSize'));
    const asCards = await stuck();
    check(t, asTable.scrolled && asTable.bar === 0 && asTable.head === 0 && asCards.scrolled && asCards.bar === 0 && asCards.slider,
      `scrolled down, the bar stays at the top of the pane, the table's headings just under it; in the gallery, the bar with the cards' size (${JSON.stringify({ asTable, asCards })})`);
    // A page with cards (a folder's) and a list of documents: the bar over the list has the cards' size too, as a list
    // and as a table, so the bar that stays at the top never covers the page's slider (REVIEW.md 78).
    await p.setViewportSize({ width: 1300, height: 900 });
    await open(p, 'trips/');
    await until(p, () => document.querySelector('#panes .pane.active .thumbs') && document.querySelector('#panes .pane.active .listBar .viewAs'));
    const asList = await p.evaluate(() => !!document.querySelector('#panes .pane.active .listBar .cardSize'));
    await p.click('#panes .pane.active .viewAs button:has-text("table")');
    await until(p, () => document.querySelector('#panes .pane.active table.files'));
    const asTable2 = await p.evaluate(() => !!document.querySelector('#panes .pane.active .listBar .cardSize'));
    await p.click('#panes .pane.active .viewAs button:has-text("list")');
    check(t, asList && asTable2, `on a page with cards, the bar over the list has the cards' size as a list and as a table (${JSON.stringify({ asList, asTable2 })})`);
    // One slider on a page, the one in the bar beside the sort, and it sizes every card on the page (REVIEW.md 122).
    const sliders = () => p.evaluate(() => {
      const shown = [...document.querySelectorAll('#panes .pane.active .cardSize')].filter((s) => s.getClientRects().length);
      const sorts = !!document.querySelector('#panes .pane.active .listBar :is(.sortDir, .sortSel)');   // a list of one has no sort
      return { n: shown.length, sort: !sorts || !!shown[0]?.closest('.listBar')?.querySelector('.sortDir, .sortSel') };
    });
    const one = {};
    for (const [name, at] of [['folder', 'trips/'], ['inbox', 'inbox/'], ['front', '']]) {
      await open(p, at);
      await until(p, () => document.querySelector('#panes .pane.active .thumbs')).catch(() => {});
      await p.waitForTimeout(300);
      one[name] = await sliders();
    }
    await open(p, 'trips/');
    await until(p, () => document.querySelector('#panes .pane.active .listBar .cardSize'));
    await p.evaluate(() => { const s = [...document.querySelectorAll('#panes .pane.active .cardSize input')].find((x) => x.getClientRects().length); s.value = 300; s.dispatchEvent(new Event('input')); });
    const sized = await p.evaluate(() => [...document.querySelectorAll('#panes .pane.active .thumbs')].map((g) => g.style.getPropertyValue('--card')));
    await p.evaluate(() => { const s = [...document.querySelectorAll('#panes .pane.active .cardSize input')].find((x) => x.getClientRects().length); s.value = 150; s.dispatchEvent(new Event('input')); });
    check(t, Object.values(one).every((x) => x.n <= 1 && x.sort) && one.folder.n === 1 && sized.length && sized.every((v) => v === '300px'),
      `one card-size slider on a page, beside the sort, sizing every gallery on it (${JSON.stringify({ one, sized })})`);
  }],

  // The main front page: "where you were", the recent annotations and #fav each fold, under a name with how many are
  // in it; #fav starts folded, the others open, and what is chosen is kept. A note's markdown is plain words there. On a
  // phone they leave a strip at the right to scroll past them. A folder's card has its count on a line of its own.
  ['front page', async (t) => {
    const had = (await api('/api/config')).groups || [];
    await api('/api/config', 'PUT', { groups: [...had.filter((g) => g.tag !== 'fav'), { tag: 'fav', ts: 1, items: [{ label: 'Relations', target: 'discrete-math/lessons/4-relations.md' }] }] });
    await api('/api/notes', 'POST', { doc: 'discrete-math/lessons/6-counting.md', text: '## Why it works\n**Each** choice is `independent`, see [the rule](discrete-math/lessons/6-counting.md)' });
    const home = async (p) => { await p.goto(base + '/'); await p.waitForFunction(() => document.querySelector('#tree .file, #tree summary')); };
    try {
      const p = await page(t);
      await home(p);
      await until(p, () => document.querySelector('.latest.tagbox summary') && !document.querySelector('.latest.tagbox').hidden && document.querySelector('.latest:not(.tagbox):not(.where) .tick'));
      const boxes = () => p.evaluate(() => Object.fromEntries([...document.querySelectorAll('.latest:not([hidden])')].map((b) => [b.classList.contains('tagbox') ? 'tags' : b.classList.contains('where') ? 'where' : b.classList.contains('collbox') ? 'colls' : 'recent', [b.querySelector('summary').textContent, b.querySelector('details').open]])));
      const first = await boxes();
      const said = await p.evaluate(() => document.querySelector('.latest:not(.tagbox):not(.where) .tick .said')?.textContent);
      check(t, /^Tags\d/.test(first.tags?.[0]) && first.tags[1] === false && first.recent?.[0].startsWith('Recent annotations') && first.recent[1] === true && (!first.where || first.where[1] === true),
        `the front page's boxes each fold under their name and count: the tags (in #fav's place) folded, the others open (${JSON.stringify(first)})`);
      // The collections' box over the title was taken out (5 December 2026, asked; REVIEW.md 264): the section under it shows them.
      check(t, !first.colls && await p.evaluate(() => !document.querySelector('.latestRow .collbox')), '  no collections\' box over the title: the Collections section under it has them');
      check(t, said === 'Why it works Each choice is independent, see the rule', `a note's markdown is shown as plain words there ("${said}")`);
      await p.click('.latest.tagbox summary');
      await until(p, () => document.querySelector('.latest.tagbox .chips button'));
      check(t, await p.evaluate(() => document.querySelector('.latest.tagbox .chips button').dataset.tag) === 'fav', '  #fav the first of its marks');
      await p.click('.latest.tagbox .chips button[data-tag="fav"]');
      await until(p, () => document.querySelector('.latest.tagbox .tick[data-target="discrete-math/lessons/4-relations.md"] .tthumb'));
      check(t, true, '  a mark pressed lists what is under it, with its picture');
      await p.click('.latest:not(.tagbox):not(.where) summary');
      await p.waitForTimeout(200);
      await p.reload();
      await until(p, () => document.querySelector('.latest.tagbox summary') && !document.querySelector('.latest.tagbox').hidden);
      const after = await boxes();
      check(t, after.tags?.[1] === true && after.recent?.[1] === false, `opened and folded, they stay so after a reload (${JSON.stringify(after)})`);
      // On a computer: "where you were" and the recent annotations side by side over the title, the first at the left
      // and the second at the right with their tops level (a grid since 7 December 2026, REVIEW.md 265: in columns a
      // browser could balance both into the first), the tags' box under both; the library wider than a text's column.
      await p.setViewportSize({ width: 1600, height: 1000 });
      const flow = await p.evaluate(() => {
        const b = [...document.querySelectorAll('.latestRow .latest:not([hidden])')].map((x) => x.getBoundingClientRect()), h1 = document.querySelector('.pane.active article h1').getBoundingClientRect(), row = document.querySelector('.latestRow').getBoundingClientRect();
        const cols = new Set(b.map((r) => Math.round(r.left))).size;
        const at = (q) => { const x = document.querySelector('.latestRow > ' + q); return x && !x.hidden ? x.getBoundingClientRect() : null; }, w = at('.latest.where'), r = at('.latest:not(.where, .tagbox)'), g = at('.latest.tagbox');
        return { beside: !w || !r || (w.right <= r.left && Math.abs(w.top - r.top) < 1), across: !g || (Math.abs(g.left - row.left) < 1 && Math.abs(g.right - row.right) < 1 && (!r || g.top >= r.bottom)), grid: getComputedStyle(document.querySelector('.latestRow')).display, cols, under: h1.top >= row.bottom - 1, fits: b.every((r) => r.bottom <= row.bottom + 1), wide: Math.round(document.querySelector('.pane.active article').getBoundingClientRect().width) };
      });
      await p.setViewportSize({ width: 1300, height: 900 });
      check(t, flow.cols === 2 && flow.grid === 'grid' && flow.beside && flow.across && flow.under && flow.fits && flow.wide > 760, `on a computer the boxes are side by side over the title, the tags' under both, and the library is wider than a text (${JSON.stringify(flow)})`);
      // A folder's line in the library: its name, then its count on a line of its own under it.
      const card = await p.evaluate(() => { const b = document.querySelector('.library details.inboxFolder .fwords'), nm = b?.querySelector('b'), sm = b?.querySelector('small'); return nm && sm ? { below: sm.getBoundingClientRect().top >= nm.getBoundingClientRect().bottom - 1, count: sm.textContent, name: nm.textContent } : null; });
      check(t, card?.below && /\d/.test(card.count), `a folder's line: its count on a line of its own under the name (${JSON.stringify(card)})`);
      const ph = await page(t, PHONE);
      await home(ph);
      await until(ph, () => document.querySelector('.latest:not([hidden]) summary'));
      const room = await ph.evaluate(() => { const box = document.querySelector('.latest:not([hidden])'), sc = box.closest('.scroller'); return Math.round(sc.getBoundingClientRect().right - box.getBoundingClientRect().right); });
      check(t, room >= 56, `on a phone they leave a strip at the right to scroll the page past them (${room} px)`);
    } finally { await api('/api/config', 'PUT', { groups: had }); }
  }],

  ['front pictures', async (t) => {
    // Up to five pictures from the hub over the main front page, laid in rows whole, each as wide as its shape asks;
    // chosen in a dialog of the hub's pictures, in the order pressed; kept on the hub (asked).
    await api('/api/config', 'PUT', { frontPics: [] });
    const p = await page(t);
    await open(p, (await api('/api/config')).front);
    await until(p, () => document.querySelector('.frontPics.none .fpEdit'));
    await p.click('.frontPics .fpEdit');
    await until(p, () => document.querySelectorAll('#gate .fpChoose .fpPick').length >= 4);
    for (const n of [1, 3, 2]) await p.click(`#gate .fpPick[title="trips/pictures/photo-${n}.png"]`);
    check(t, (await p.textContent(`#gate .fpPick[title="trips/pictures/photo-3.png"] b`)) === '2', 'chosen in the order pressed, numbered');
    await p.fill('#gate .fpChoose ~ input, #gate input[type="search"]', 'photo-4');
    check(t, await p.evaluate(() => [...document.querySelectorAll('#gate .fpPick')].filter((b) => !b.hidden).map((b) => b.title).join()) === 'trips/pictures/photo-4.png', '  found by name');
    await p.click('#gate button.main');
    let cfg;
    for (let i = 0; i < 40; i++) { await p.waitForTimeout(100); cfg = await api('/api/config'); if ((cfg.frontPics || []).length === 3) break; }
    check(t, JSON.stringify(cfg.frontPics) === '["trips/pictures/photo-1.png","trips/pictures/photo-3.png","trips/pictures/photo-2.png"]', `kept on the hub, in that order (${JSON.stringify(cfg.frontPics)})`);
    await until(p, () => [...document.querySelectorAll('.frontPics .fp img')].filter((i) => i.naturalWidth > 0).length === 3);
    const laid = await p.evaluate(() => {
      const f = [...document.querySelectorAll('.frontPics .fp')].map((b) => { const r = b.getBoundingClientRect(), i = b.querySelector('img'); return { w: r.width, h: r.height, ar: i.naturalWidth / i.naturalHeight }; });
      const h1 = document.querySelector('.pane.active article h1').getBoundingClientRect(), box = document.querySelector('.frontPics').getBoundingClientRect();
      return { n: f.length, shapes: f.every((x) => Math.abs(x.w / x.h - x.ar) < 0.05), above: box.bottom <= h1.top };
    });
    check(t, laid.n === 3 && laid.shapes && laid.above, `over the title, each whole, as wide as its shape asks (${JSON.stringify(laid)})`);
    await api('/api/config', 'PUT', { frontPics: [] });
  }],

  ['phone lists, drawer and sheet', async (t) => {
    // The phone fixes c to e and 73 (REVIEW.md 69 to 73): a folder's folders one line each (cards from ⋯), its actions
    // in ⋯; the Files drawer the search and the list (no outline, no "+" but when choosing a new tab); the settings
    // without pane themes, 44 px rows; the notes a sheet from the foot, its handle taking it higher and dragging it
    // away; on its side the bars away at first, a press at the top bringing them back.
    const m = await page(t, PHONE);
    await open(m, 'docs/');
    await until(m, () => document.querySelectorAll('.pane.active .thumbs.sets .thumb.unit').length >= 4);
    const row = () => m.evaluate(() => { const r = document.querySelector('.pane.active .thumbs.sets .thumb.unit').getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height) }; });
    const asRow = await row();
    check(t, asRow.w > 300 && asRow.h < 80, `a folder's folders are one line each, the width of the screen (${JSON.stringify(asRow)})`);
    await m.click('#mMore');
    await until(m, () => !document.getElementById('itemMenu').hidden);
    const menu = await m.evaluate(() => [...document.querySelectorAll('#itemMenu button')].map((b) => b.textContent));
    check(t, menu.includes('Show the folders as cards') && menu.some((l) => /^Describe/.test(l)) && menu.some((l) => /^Lock/.test(l)), `⋯ has cards on request and the folder's own actions (${menu.join(' · ')})`);
    await m.evaluate(() => [...document.querySelectorAll('#itemMenu button')].find((b) => b.textContent === 'Show the folders as cards').click());
    const asCard = await row();
    check(t, asCard.h > 120 && asCard.w < 300, `  as cards on request (${JSON.stringify(asCard)})`);
    await m.click('#mMore');
    await m.evaluate(() => [...document.querySelectorAll('#itemMenu button')].find((b) => b.textContent === 'Show the folders as a list').click());
    check(t, (await row()).h < 80, '  and back to a list');
    // The Files drawer.
    await open(m, 'discrete-math/lessons/4-relations.md');
    await m.click('#mFiles');
    await until(m, () => document.body.classList.contains('m-side'));
    const drawer = await m.evaluate(() => ({ outline: getComputedStyle(document.getElementById('toc')).display, plus: [...document.querySelectorAll('#tree .file .plus, #tree summary .plus')].filter((b) => b.offsetWidth).length }));
    check(t, drawer.outline === 'none' && drawer.plus === 0, `the Files drawer: no outline, no "+" on its lines (${JSON.stringify(drawer)})`);
    await m.evaluate(() => document.getElementById('backdrop').click());
    await m.click('#mMore');
    await m.evaluate(() => [...document.querySelectorAll('#itemMenu button')].find((b) => b.textContent === 'Open another page in a new tab').click());
    await until(m, () => document.body.classList.contains('m-add'));
    check(t, await m.evaluate(() => [...document.querySelectorAll('#tree .file .plus')].some((b) => b.offsetWidth)), '  the "+" back while choosing what to open in a new tab');
    await m.evaluate(() => document.getElementById('backdrop').click());
    // The settings.
    await m.click('#mFiles');
    await m.click('#settingsBtn');
    const settings = await m.evaluate(() => ({ mode: getComputedStyle(document.getElementById('themeMode')).display, panes: ['themeSide', 'themeMiddle', 'themeRight'].map((id) => getComputedStyle(document.getElementById(id)).display), small: [...document.querySelectorAll('#sideTools :is(button, select)')].filter((b) => b.offsetWidth && b.getBoundingClientRect().height < 43).length }));
    check(t, settings.mode !== 'none' && settings.panes.every((d) => d === 'none') && settings.small === 0, `the settings: the panes menu, no pane menus while there is one theme, every control 44 px (${JSON.stringify(settings)})`);
    // Sides and middle (14 November 2026): the drawers at the left and the right one theme, the page another.
    const sides = await m.evaluate(() => {
      const mode = document.getElementById('themeMode'), side = document.getElementById('themeSide');
      mode.value = 'sides'; mode.dispatchEvent(new Event('change'));
      side.value = 'panel-midnight'; side.dispatchEvent(new Event('change'));
      const shown = ['themeSide', 'themeMiddle', 'themeRight'].map((id) => !document.getElementById(id).hidden), label = side.options[side.selectedIndex].text;
      const themes = ['side', 'work', 'right'].map((id) => document.getElementById(id).dataset.theme || '');
      mode.value = 'one'; mode.dispatchEvent(new Event('change'));
      return { shown, label, themes, after: ['side', 'work', 'right'].map((id) => document.getElementById(id).dataset.theme || '') };
    });
    check(t, sides.shown.join() === 'true,false,false' && sides.label === 'Sides: Midnight' && sides.themes.join() === 'panel-midnight,,panel-midnight' && sides.after.join() === ',,',
      `sides and middle: one menu, "Sides: …", the file list and the notes take it and the page does not; one theme again puts it back (${JSON.stringify(sides)})`);
    await m.evaluate(() => document.getElementById('backdrop').click());
    // The notes, a sheet.
    await m.click('#mNotes');
    await until(m, () => document.body.classList.contains('m-right'));
    await m.waitForTimeout(400);
    const sheet = () => m.evaluate(() => { const r = document.getElementById('right').getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(r.bottom), w: Math.round(r.width) }; });
    const half = await sheet();
    check(t, half.w === 390 && half.bottom === 844 && half.top > 300 && half.top < 420, `the notes are a sheet from the foot, about half the height, the page above it (${JSON.stringify(half)})`);
    await m.click('#sheetGrip');
    await m.waitForTimeout(400);
    const full = await sheet();
    check(t, full.top < 100, `  its handle takes it nearly to the top (${JSON.stringify(full)})`);
    const g = await m.locator('#sheetGrip').boundingBox();
    await m.mouse.move(g.x + g.width / 2, g.y + 10); await m.mouse.down(); await m.mouse.move(g.x + g.width / 2, g.y + 200, { steps: 5 }); await m.mouse.up();
    await until(m, () => !document.body.classList.contains('m-right'));
    check(t, true, '  dragged down, it goes');
    // On its side.
    await m.setViewportSize({ width: 844, height: 390 });
    await until(m, () => document.body.classList.contains('bare'));
    check(t, await m.evaluate(() => getComputedStyle(document.getElementById('mobileBar')).display === 'none'), 'on its side the bars are away at first');
    await m.click('#bareEdge');
    await until(m, () => !document.body.classList.contains('bare'));
    check(t, true, '  a press at the top brings them back');
    await m.tap('#mMore');
    const landscapeMenu = await m.evaluate(() => {
      const menu = document.getElementById('itemMenu'), more = document.getElementById('mMore').getBoundingClientRect(), rect = menu.getBoundingClientRect();
      menu.scrollTop = menu.scrollHeight;
      return { inside: rect.top >= 0 && rect.bottom <= more.top, scrolls: menu.scrollTop > 0,
        settings: [...menu.querySelectorAll('button')].some((b) => b.textContent === 'Settings…') };
    });
    check(t, landscapeMenu.inside && landscapeMenu.scrolls && landscapeMenu.settings, `landscape: the page menu fits above navigation and scrolls to the remaining actions (${JSON.stringify(landscapeMenu)})`);
    await m.keyboard.press('Escape');
    await m.setViewportSize({ width: 390, height: 844 });
    check(t, await m.evaluate(() => !document.body.classList.contains('bare')), '  upright, as they were chosen there');
  }],

  ['documents full screen on a phone', async (t) => {
    // Asked 22 November 2026: "Open books docs in phone in fullscreen by default, with a transparent button on top with
    // the others. Actually just a toggle fullscreen button not menu button" (readingKey in app.js). The default is kept
    // here (fullScreen: true; every other phone check starts with it off, phone-bars.mjs).
    const m = await page(t, { ...PHONE, fullScreen: true });
    const look = () => m.evaluate(() => {
      const shown = (e) => !!e && !e.hidden && getComputedStyle(e).display !== 'none' && !!e.getClientRects().length;
      const b = document.getElementById('bareFull'), bar = document.getElementById('bareBar'), on = [...bar.children].filter(shown);
      const crumbs = document.querySelector('.pane.active .md .crumbs'), bb = b.getBoundingClientRect(), cr = crumbs?.getBoundingClientRect();
      return { full: document.body.classList.contains('bare'), topBar: shown(document.getElementById('mobileBar')), toggle: shown(b), first: on[0] === b,
        pressed: b.getAttribute('aria-pressed'), shown: on.map((e) => e.id), clear: !shown(b) || !cr || cr.top >= bb.bottom - 1 };
    });
    const md = 'discrete-math/sources/1-functions-and-proofs.md', other = 'discrete-math/lessons/4-relations.md';
    await open(m, md);
    await until(m, () => document.body.classList.contains('bare') && document.querySelector('.pane.active .md h1'));
    let s = await look();
    check(t, s.full && !s.topBar && s.toggle && s.first && s.pressed === 'true' && s.clear, `a document opens full screen: the top bar away, the toggle first over the page's top left, the crumbs clear of it (${JSON.stringify(s)})`);
    await m.tap('#bareFull');
    await until(m, () => !document.body.classList.contains('bare'));
    s = await look();
    check(t, s.topBar && s.toggle && s.shown.join() === 'bareFull,bareQuick' && s.pressed === 'false' && s.clear, `  pressed, the top bar is back and the toggle stays there, with only ⚡ (the quick row's, 23 November 2026) beside it (${JSON.stringify(s)})`);
    await m.tap('#bareFull');
    await until(m, () => document.body.classList.contains('bare'));
    check(t, !(await look()).topBar, '  pressed again, full screen again');
    await m.tap('#bareFull');
    await until(m, () => !document.body.classList.contains('bare'));
    await open(m, md);   // loaded again: the choice is the document's, kept with the layout
    await until(m, () => document.querySelector('.pane.active .md h1') && document.getElementById('bareFull').getAttribute('aria-pressed') === 'false');
    await m.waitForTimeout(300);
    check(t, !(await look()).full, '  the choice is kept for that document across a reload');
    await open(m, other);
    await until(m, () => document.body.classList.contains('bare') && document.querySelector('.pane.active .md h1'));
    check(t, !(await look()).topBar, '  another document opens full screen again');
    // A book: the choice is the book's, any page of it.
    const page2 = 'cs-learning.epub/EPUB/text/ch002.xhtml', page3 = 'cs-learning.epub/EPUB/text/ch003.xhtml';
    const bookIn = () => until(m, () => [...document.querySelectorAll('iframe')].some((x) => x.srcdoc && x.contentDocument?.body?.innerText.length > 100), null, 15000);
    await open(m, page2);
    await bookIn();
    await until(m, () => document.body.classList.contains('bare'));
    check(t, (await look()).toggle, 'a page of a book opens full screen too, the toggle over it');
    await m.tap('#bareFull');
    await until(m, () => !document.body.classList.contains('bare'));
    await open(m, page3);
    await bookIn();
    await m.waitForTimeout(300);
    s = await look();
    check(t, !s.full && s.topBar, `  another page of the same book keeps the book's choice (${JSON.stringify(s)})`);
    // A page that is not a document: the top bar, which is the way about there, and no toggle.
    await open(m, 'FRONTPAGE.md');
    await until(m, () => document.querySelector('.pane.active .md, .pane.active .home'));
    await m.waitForTimeout(500);
    s = await look();
    check(t, !s.full && s.topBar && !s.toggle, `the front page keeps its top bar, with no toggle (${JSON.stringify(s)})`);
    // The setting switched off: a document opens with its bar, as a page does, and the toggle is still over it.
    await m.evaluate(() => document.getElementById('fullToggle').click());
    check(t, await m.evaluate(() => document.getElementById('fullToggle').getAttribute('aria-pressed') === 'false'), 'the settings\' "documents full screen", switched off');
    await open(m, 'discrete-math/lessons/5-induction.md');
    await until(m, () => document.querySelector('.pane.active .md h1'));
    await m.waitForTimeout(300);
    s = await look();
    check(t, !s.full && s.topBar && s.toggle, `  a document then opens with its top bar, the toggle over it (${JSON.stringify(s)})`);
    // A computer: as it was.
    const c = await page(t);
    await open(c, md);
    await until(c, () => document.querySelector('.pane.active .md h1'));
    check(t, await c.evaluate(() => !document.body.classList.contains('bare') && document.getElementById('bareFull').hidden && getComputedStyle(document.getElementById('fullToggle')).display === 'none'), 'a computer: no full screen by itself, no toggle, no switch');
  }],

  ['outbox', async (t) => {
    const p = await page(t);
    await open(p, 'c-lessons-project/README.md');
    await p.route('**/api/notes', (r) => (r.request().method() === 'POST' ? r.abort() : r.continue()));
    const text = 'Written while the server would not take it ' + Date.now();
    await selectWords(p, 1);   // each check its own paragraph: the highlights of the ones before are redrawn meanwhile
    await write(p, text);
    await until(p, () => /to send/.test(document.getElementById('saved').textContent));
    check(t, true, 'a note the server does not take waits ("to send")');
    await p.unroute('**/api/notes');
    await p.reload();
    await until(p, (s) => document.getElementById('saved').textContent === 'saved', null, 15000);
    check(t, notesOnDisk().some((n) => n.text === text), 'and is sent when the server is back');
  }],

  ['full storage', async (t) => {
    const p = await page(t);
    await open(p, 'c-lessons-project/README.md');
    await p.evaluate(() => { window.__roomGone = true; const chunk = 'x'.repeat(256 * 1024); try { for (let i = 0; ; i++) localStorage.setItem('junk' + i, chunk); } catch {} for (const size of [16384, 1024, 64, 1]) { try { for (let i = 0; ; i++) localStorage.setItem(`jnk${size}_${i}`, 'x'.repeat(size)); } catch {} } });
    await p.route('**/api/notes', (r) => (r.request().method() === 'POST' ? r.abort() : r.continue()));
    const text = 'Written with the small store full ' + Date.now();
    await selectWords(p, 2);
    await write(p, text);
    await until(p, () => /to send/.test(document.getElementById('saved').textContent));
    // "to send" is painted in the turn the note is made; the outbox reaches the larger store a little later (local.js,
    // spill), behind the writes before it. Reloaded before that, the note is gone and the line still comes to "saved".
    await until(p, (text) => new Promise((done) => { const o = indexedDB.open('hub'); o.onerror = () => done(false); o.onsuccess = () => { const g = o.result.transaction('kv').objectStore('kv').getAll(); g.onerror = () => done(false); g.onsuccess = () => { o.result.close(); done(g.result.some((r) => String(r.key).startsWith('plain|outbox:') && String(r.json).includes(text))); }; }; }), text);
    await p.unroute('**/api/notes');
    await p.reload();
    await until(p, () => document.getElementById('saved').textContent === 'saved', null, 15000);
    // "saved" can be shown a moment before the hub has written it (the start writes more to the larger store when the
    // small one is full: the sync dialog's list as last seen, 22 November 2026): waited for, up to three seconds.
    for (let i = 0; i < 30 && !notesOnDisk().some((n) => n.text === text); i++) await p.waitForTimeout(100);
    check(t, notesOnDisk().some((n) => n.text === text), 'a note made with the small store full survives a reload and is sent');
  }],

  // YouTube Shelf, an app of the hub (21 November 2026, asked): served as a stranger, framed in a pane, its collection a
  // file on the hub written by the reader for it; an add button at the foot and Upload in its bar; a link out asked about.
  ['YouTube Shelf, an app of the hub', async (t) => {
    const data = join(ws, 'Apps', 'YouTube Shelf', 'youtube-shelf.json');
    rmSync(join(ws, 'Apps'), { recursive: true, force: true });
    const p = await page(t);
    const head = await p.request.get(base + '/apps/yt-shelf.html');
    const csp = head.headers()['content-security-policy'] || '';
    check(t, head.ok() && /(^|;)\s*sandbox\b/.test(csp) && !/allow-same-origin/.test(csp) && /connect-src https:/.test(csp), `served as a stranger: a sandbox without allow-same-origin (${csp.slice(0, 90)}…)`);
    await open(p, 'app:yt-shelf');
    await until(p, () => document.querySelector('.pane.active iframe.hubApp'));
    const frame = await (await p.$('.pane.active iframe.hubApp')).contentFrame();
    await frame.waitForFunction(() => /new shelf|From the hub|On this device/.test(document.getElementById('status').textContent), null, { timeout: 8000 });
    const alone = await frame.evaluate(() => { try { localStorage.length; return 'storage'; } catch { return 'none'; } });
    await frame.fill('#category-name', 'Lectures to watch');
    await frame.press('#category-name', 'Enter');
    await frame.waitForFunction(() => document.getElementById('status').textContent === 'Saved on the hub', null, { timeout: 8000 });
    const onHub = existsSync(data) && readFileSync(data, 'utf8').includes('Lectures to watch');
    check(t, alone === 'none' && onHub, `with no storage of its own (${alone}), a category added is saved on the hub as “Apps/YouTube Shelf/youtube-shelf.json” (${onHub})`);
    // The add button at the foot, and Upload in the bar.
    const fab = await frame.evaluate(() => { const s = document.querySelector('#add-menu > summary'), r = s.getBoundingClientRect(); s.click(); const items = [...document.querySelectorAll('#add-menu .menu-list button')].filter((b) => b.getClientRects().length).map((b) => b.textContent); const up = document.getElementById('upload'); return { inView: r.bottom <= innerHeight && r.right <= innerWidth && r.width >= 44, items, upload: up.getClientRects().length > 0 && up.textContent }; });
    check(t, fab.inView && fab.items.join('|') === 'Add a YouTube link|New category|New family|Upload a collection file…' && /Upload/.test(fab.upload), `a "+" at the foot with what can be added or uploaded, and "Upload" in the bar (${JSON.stringify(fab)})`);
    // A file uploaded takes the shelf's place, after asking, and is saved on the hub.
    const upload = { version: 6, lastAddCategory: 'inbox', recentSort: 'latest', recentOrder: [], families: [], channels: [], channelSort: 'latest', categories: [{ id: 'inbox', name: 'Uncategorized', collapsed: true, order: [] }, { id: 'c2', name: 'From my file', collapsed: false, order: [] }], items: [] };
    frame.page().once('dialog', (d) => d.accept());
    await frame.setInputFiles('#file-input', { name: 'mine.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(upload)) });
    await frame.waitForFunction(() => document.body.textContent.includes('From my file') && document.getElementById('status').textContent === 'Saved on the hub', null, { timeout: 8000 });
    check(t, readFileSync(data, 'utf8').includes('From my file'), 'a collection file uploaded is on the shelf and saved on the hub');
    // Opened again: from the hub.
    await p.reload();
    await until(p, () => document.querySelector('.pane.active iframe.hubApp'));
    const again = await (await p.$('.pane.active iframe.hubApp')).contentFrame();
    await again.waitForFunction(() => document.getElementById('status').textContent === 'From the hub' && document.body.textContent.includes('From my file'), null, { timeout: 8000 });
    // Asked without the token: no answer. A link out: the reader's dialog with its address.
    const unasked = await again.evaluate(() => new Promise((res) => { const on = (e) => { if (e.data?.id === 4242) res('answered'); }; addEventListener('message', on); parent.postMessage({ shelf: 'load', id: 4242 }, '*'); setTimeout(() => res('no answer'), 800); }));
    await again.evaluate(() => { const a = document.createElement('a'); a.href = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ'; a.target = '_blank'; a.textContent = 'out'; document.body.append(a); a.click(); });
    await until(p, () => /youtube\.com\/watch/.test(document.querySelector('.outAsk .outUrl')?.textContent || ''));
    check(t, unasked === 'no answer', `opened again it reads the hub's file; a message without the page's token is not answered (${unasked}); a link out shows the reader's dialog with its address`);
    await p.evaluate(() => document.querySelector('.outAsk button:not(.main)')?.click());
    // Its sidebar (22 November 2026, asked): one line per item, cut with an ellipsis and whole on hover; the panel itself
    // never scrolls, an open section's list does, and none is squeezed under three lines. A big shelf, drawn only.
    const side = await again.evaluate(() => {
      state.categories = Array.from({ length: 30 }, (_, i) => ({ id: 'c' + i, name: 'A long category name, number ' + i + ', about distributed systems and consensus' }));
      state.families = Array.from({ length: 6 }, (_, i) => ({ id: 'f' + i, name: 'Family ' + i, categoryIds: ['c' + i, 'c' + (i + 1)] }));
      state.items = Array.from({ length: 300 }, (_, i) => ({ id: 'i' + i, title: 'Lecture ' + i + ': a very long title for a video in a long series', url: 'https://www.youtube.com/watch?v=abcdefghij' + (i % 10), categories: ['c' + (i % 30)], createdAt: i }));
      ['recent', 'categories', 'families', 'category::c0', 'family:f1'].forEach((k) => expandedNav.add(k));
      document.body.classList.remove('sidebar-hidden'); renderSidebar();
      const box = document.getElementById('shelf-sidebar'), last = box.querySelector('#sidebar-nav').lastElementChild;
      const lab = box.querySelector('#nav-group-categories .nav-label'), ls = getComputedStyle(lab);
      const scrolls = [...box.querySelectorAll('*')].filter((e) => /auto|scroll/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 1).map((e) => e.id);
      const lines = ['recent', 'categories', 'families'].map((k) => Math.round(document.getElementById('nav-group-' + k).clientHeight / lab.closest('.nav-link').offsetHeight));
      return { outer: box.scrollHeight - box.clientHeight, lastIn: last.getBoundingClientRect().bottom <= box.getBoundingClientRect().bottom + 1, scrolls, cut: ls.whiteSpace === 'nowrap' && ls.textOverflow === 'ellipsis' && lab.scrollWidth > lab.clientWidth, whole: lab.title === lab.textContent, lines };
    });
    check(t, side.outer === 0 && side.lastIn && side.scrolls.join() === 'nav-group-recent,nav-group-categories,nav-group-families' && side.cut && side.whole && side.lines.every((n) => n >= 3), `the Shelf's sidebar: no scroll of its own and its last line in sight, only the open sections scroll, a long name cut to one line with the whole on hover, three lines at least each (${JSON.stringify(side)})`);
    // Under "Apps" in the file list.
    const listed = await p.evaluate(() => [...document.querySelectorAll('#tree [data-page="app:yt-shelf"]')].length);
    check(t, listed >= 1, `a line for it under "Apps" (${listed})`);
  }],

  // Writings, an app of the hub (22 November 2026, asked; REVIEW.md 160): a piece written in it saved on the hub; a note
  // sent to it under one of its headings from the note's menu, with its reply; its source opened beside the writing,
  // the note box hidden while the writing is in front; published, a page of the hub whose citation opens the note.
  ['Writings, an app of the hub', async (t) => {
    rmSync(join(ws, 'Apps', 'Writings'), { recursive: true, force: true });
    const data = join(ws, 'Apps', 'Writings', 'writings.json'), d = 'discrete-math/lessons/6-counting.md';
    const n = await api('/api/notes', 'POST', { doc: d, quote: 'without listing them', text: 'For the essay' });
    await api('/api/notes', 'POST', { doc: d, replyTo: n.id, text: 'and a reply to it' });
    const p = await page(t);
    const head = await p.request.get(base + '/apps/writings.html');
    check(t, head.ok() && /(^|;)\s*sandbox\b/.test(head.headers()['content-security-policy'] || '') && !/allow-same-origin/.test(head.headers()['content-security-policy'] || ''), 'served as a stranger: a sandbox without allow-same-origin');
    const frameOf = async () => { await until(p, () => document.querySelector('.pane iframe.hubApp[data-app="writings"]'), null, 15000); const f = await (await p.$('.pane iframe.hubApp[data-app="writings"]')).contentFrame(); await f.waitForFunction(() => document.getElementById('status').textContent.length > 0 && typeof Weave === 'object', null, { timeout: 10000 }); return f; };
    await open(p, 'app:writings');
    let f = await frameOf();
    await f.click('#title');
    await p.keyboard.type('An essay');
    await p.keyboard.press('Enter');
    await p.keyboard.type('# Part one');
    await p.keyboard.press('Enter');
    await p.keyboard.type('Opening line.');
    await f.waitForFunction(() => document.getElementById('status').textContent.includes('Saved on the hub'), null, { timeout: 10000 });
    const composer = await p.evaluate(() => getComputedStyle(document.getElementById('composer')).display);
    check(t, existsSync(data) && readFileSync(data, 'utf8').includes('Opening line.') && composer === 'none', `a piece written is saved on the hub as Apps/Writings/writings.json, and the note box is hidden while the writing is in front (${composer})`);
    // Send to Writings, from the note's menu, under the heading.
    await open(p, d);
    await until(p, (id) => document.querySelector(`#notes .note[data-id="${id}"]`), n.id);
    await p.click(`#notes .note[data-id="${n.id}"]`, { button: 'right' });
    await until(p, () => [...document.querySelectorAll('#itemMenu button')].some((b) => b.textContent.startsWith('Send to Writings')));
    await p.evaluate(() => [...document.querySelectorAll('#itemMenu button')].find((b) => b.textContent.startsWith('Send to Writings')).click());
    await until(p, () => document.querySelector('#gate .wrPick .wrRow'));
    const rows = await p.evaluate(() => [...document.querySelectorAll('#gate .wrPick .wrRow .nm')].map((x) => x.textContent));
    await p.evaluate(() => [...document.querySelectorAll('#gate .wrPick .wrRow')].find((r) => r.textContent.includes('Part one')).click());
    const onHub = await new Promise((ok) => { let i = 0; const go = () => { const w = existsSync(data) ? readFileSync(data, 'utf8') : ''; if (w.includes(n.id) || ++i > 40) ok(w.includes(n.id)); else setTimeout(go, 250); }; go(); });
    check(t, rows.join('|') === 'An essay|Part one|A new piece' && onHub, `"Send to Writings…" offers each piece and its headings (${rows.join(' | ')}), and the note goes in, on the hub too (${onHub})`);
    // Back in the writing: the note under the heading, with its reply; its source opened in a tab of its own beside the
    // writing's, in the same pane (22 November 2026, asked: nothing opens on the right unless asked for).
    await open(p, 'app:writings');
    f = await frameOf();
    await f.waitForSelector('#body .emb');
    const emb = await f.evaluate(() => { const e = document.querySelector('#body .emb'); return { text: e.textContent, depth: e.dataset.d, after: e.previousElementSibling?.textContent }; });
    await f.click('#body .emb .src');
    await until(p, (doc) => new URLSearchParams(location.search).get('doc') === doc, d, 10000).catch(() => {});
    const beside = await p.evaluate(() => ({ panes: document.querySelectorAll('section.pane').length, tabs: [...document.querySelectorAll('#panes .pane .tab')].map((x) => x.title), active: new URLSearchParams(location.search).get('doc') }));
    check(t, emb.text.includes('without listing them') && emb.text.includes('and a reply to it') && emb.depth === '1' && emb.after === 'Opening line.' && beside.panes === 1 && beside.tabs.includes('app:writings') && beside.tabs.includes(d) && beside.active === d, `the note is in the piece under “Part one”, with its reply (${JSON.stringify(emb)}); its source opens in a tab beside the writing's, in the main pane (${JSON.stringify(beside)})`);
    // The note changed in the reader, the writing beside it: the piece shows it as it is now, and so does the hub's copy.
    const soon = (fn, ms = 10000) => new Promise((ok) => { const end = Date.now() + ms; const go = () => { const v = fn(); if (v || Date.now() > end) ok(v); else setTimeout(go, 250); }; go(); });
    const onDisk = () => (existsSync(data) ? readFileSync(data, 'utf8') : '');
    await until(p, (id) => document.querySelector(`#notes .note[data-id="${id}"] .meta button`), n.id);
    await p.evaluate((id) => [...document.querySelectorAll(`#notes .note[data-id="${id}"] .meta button`)].find((b) => b.textContent === 'edit').click(), n.id);
    await until(p, () => document.getElementById('input').value === 'For the essay');
    await write(p, 'For the essay, said better');
    await open(p, 'app:writings');   // its tab, beside the document's in the same pane
    f = await frameOf();
    const refreshed = await f.waitForFunction(() => document.querySelector('#body .emb')?.textContent.includes('said better'), null, { timeout: 12000 }).then(() => true, () => false);
    const refreshedHub = await soon(() => onDisk().includes('said better'));
    check(t, refreshed && refreshedHub, `a note changed in the reader is changed in the piece it was brought into (${refreshed}), and in the hub's copy of the pieces (${refreshedHub})`);
    // Pictures, chosen from the writing: made smaller on the device, kept as files of the hub under
    // Apps/Writings/pictures/<piece>/; two are a gallery; one pressed opens the hub's gallery over the page.
    const imgOf = async (w, h, type) => Buffer.from(await p.evaluate(([w, h, type]) => new Promise((ok) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); g.fillStyle = '#3a6b8c'; g.fillRect(0, 0, w, h); g.fillStyle = '#f4e7c5'; g.fillRect(w / 4, h / 4, w / 2, h / 2); c.toBlob(async (b) => ok([...new Uint8Array(await b.arrayBuffer())]), type, 0.9); }), [w, h, type]));
    await f.evaluate(() => putCaret([...document.querySelectorAll('#body .b')].find((b) => b.textContent === 'Opening line.'), 0));
    await f.setInputFiles('#picInput', [{ name: 'harbour.jpg', mimeType: 'image/jpeg', buffer: await imgOf(3000, 2000, 'image/jpeg') }, { name: 'map.png', mimeType: 'image/png', buffer: await imgOf(300, 200, 'image/png') }]);
    await f.waitForFunction(() => [...document.querySelectorAll('#body .b.pics img')].filter((i) => i.src.startsWith('blob:') && i.naturalWidth > 0).length === 2, null, { timeout: 15000 }).catch(() => {});
    const pics = await f.evaluate(() => { const g = document.querySelector('#body .b.pics'); return g ? { n: g._pics.length, w: g._pics[0].w, h: g._pics[0].h, cols: getComputedStyle(g).gridTemplateColumns.split(' ').length, shown: [...g.querySelectorAll('img')].filter((i) => i.naturalWidth > 0).length, paths: g._pics.map((x) => x.path) } : null; });
    const picsHub = await soon(() => pics?.paths.every((x) => existsSync(join(ws, x))) && pics.paths.every((x) => onDisk().includes(JSON.stringify(x).slice(1, -1))));
    check(t, pics?.n === 2 && pics.w === 2400 && pics.h === 1600 && pics.shown === 2 && pics.cols >= 2 && pics.paths.every((x) => x.startsWith('Apps/Writings/pictures/')) && picsHub, `two pictures chosen are a gallery in the piece, a photo made 2400 pixels along on the device, each a file of the hub under Apps/Writings/pictures/ (${JSON.stringify(pics)}, on the hub: ${picsHub})`);
    await f.click('#body .b.pics figure:nth-child(2) img');
    await until(p, () => document.querySelector('#gallery img')?.naturalWidth > 0, null, 8000).catch(() => {});
    const lb = await p.evaluate(() => { const g = document.getElementById('gallery'); return g ? { count: g.querySelector('.viewbar small').textContent, shown: g.querySelector('.stage img')?.naturalWidth || 0 } : null; });
    await p.keyboard.press('Escape');
    check(t, lb?.count === '2 of 2' && lb.shown === 300, `a picture pressed opens in the hub's gallery, the piece's pictures stepped through from it (${JSON.stringify(lb)})`);
    // Published: a page of the hub; its citation opens the note.
    f = await frameOf();
    await f.click('#pieceBtn');
    await f.click('#sheet .line');
    await f.waitForFunction(() => /Published/.test(document.getElementById('status').textContent), null, { timeout: 10000 });
    const pub = join(ws, 'Apps', 'Writings', 'an-essay.md');
    await new Promise((ok) => { let i = 0; const go = () => (existsSync(pub) || ++i > 40 ? ok() : setTimeout(go, 250)); go(); });
    const md = existsSync(pub) ? readFileSync(pub, 'utf8') : '';
    check(t, /^---\ntitle: "An essay"\ntags: \["writings"\]/.test(md) && md.includes(`(ann:${n.id})`) && md.includes('## Part one') && md.includes('said better') && /\n!\[\]\(pictures\/[^)\s]+\.jpg\) !\[\]\(pictures\/[^)\s]+\.png\)\n/.test(md), `published as Apps/Writings/an-essay.md under #writings, the note cited by its id as it is now, the two pictures one paragraph (${JSON.stringify(md.slice(0, 80))})`);
    await p.goto(base + '/?doc=' + encodeURIComponent('Apps/Writings/an-essay.md'));
    await until(p, () => [...document.querySelectorAll('.pane.active a[href^="#note:"]')].length, null, 15000).catch(() => {});
    await p.evaluate(() => document.querySelector('.pane.active a[href^="#note:"]')?.click());
    const followed = await until(p, ([doc, id]) => new URLSearchParams(location.search).get('doc') === doc && document.querySelector(`#notes .note[data-id="${id}"]`), [d, n.id], 10000).then(() => true, () => false);
    const listed = await p.evaluate(() => document.querySelectorAll('#tree [data-page="app:writings"]').length);
    check(t, followed && listed >= 1, `the published page's citation opens the note's document (${followed}); a line for Writings under "Apps" (${listed})`);
    // The published page's pictures: a grid, each opening the hub's gallery of the page's pictures.
    await p.goto(base + '/?doc=' + encodeURIComponent('Apps/Writings/an-essay.md'));
    await until(p, () => [...document.querySelectorAll('.pane.active .md p.gallery img')].filter((i) => i.naturalWidth > 0).length === 2, null, 15000).catch(() => {});
    const grid = await p.evaluate(() => { const g = document.querySelector('.pane.active .md p.gallery'); return g ? { display: getComputedStyle(g).display, n: g.querySelectorAll('img').length, square: Math.abs(g.querySelector('img').getBoundingClientRect().width - g.querySelector('img').getBoundingClientRect().height) < 2 } : null; });
    await p.evaluate(() => document.querySelector('.pane.active .md p.gallery img').click());
    await until(p, () => document.querySelector('#gallery .stage img')?.naturalWidth > 0, null, 8000).catch(() => {});
    const pubLb = await p.evaluate(() => document.querySelector('#gallery .viewbar small')?.textContent || '');
    await p.keyboard.press('Escape');
    check(t, grid?.display === 'grid' && grid.n === 2 && grid.square && pubLb === '1 of 2', `on the published page the pictures are a grid of squares (${JSON.stringify(grid)}), and one pressed opens the hub's gallery (${pubLb})`);
    // Left as it was for the checks after: no piece, no "writings" tag, no notes of this check's.
    rmSync(join(ws, 'Apps', 'Writings'), { recursive: true, force: true });
    for (const x of notesOnDisk().filter((y) => y.id === n.id || y.replyTo === n.id)) await api(`/api/notes/${x.id}`, 'DELETE');
  }],

  // With search to get around, the notices laid over the page (here "a newer version of the reader is ready") come into
  // the search while it is open, under its box, where they are not hidden by it; and go back over the page when it closes.
  ['newer version, in the search', async (t) => {
    const p = await page(t);
    await p.addInitScript(() => { try { localStorage.setItem('view', JSON.stringify({ nav: 'search' })); } catch {} });
    await open(p, 'c-lessons-project/README.md');
    await until(p, () => document.body.classList.contains('seek'));
    await p.evaluate(() => { document.getElementById('fresh').hidden = false; });
    const closed = await p.evaluate(() => { const b = document.getElementById('fresh'), r = b.getBoundingClientRect(); return { over: !!b.closest('#seekNotices'), top: document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === b }; });
    await p.evaluate(() => document.querySelector('.tabs .seekB').click());
    await until(p, () => !document.getElementById('seek').hidden);
    const open_ = await p.evaluate(() => { const b = document.getElementById('fresh'), r = b.getBoundingClientRect(); return { inSearch: b.parentElement?.id === 'seek' && b.previousElementSibling?.classList.contains('seekHead'), top: r.height > 0 && document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === b }; });
    await p.keyboard.press('Escape');
    await until(p, () => document.getElementById('seek').hidden);
    const back = await p.evaluate(() => !!document.getElementById('fresh').closest('#seekNotices'));
    check(t, closed.over && closed.top && open_.inSearch && open_.top && back, `"a newer version … Reload" over the page with the search closed, under the search's box while it is open and pressable there, and back over the page after (${JSON.stringify({ closed, open: open_, back })})`);
  }],

  // With search to get around, what needs attention (here: the store full) is in the search, under its settings, and its
  // gear has a dot; nothing hangs over the page.
  ['full storage, in the search', async (t) => {
    const p = await page(t);
    await p.addInitScript(() => { try { if (!localStorage.getItem('view')) localStorage.setItem('view', JSON.stringify({ nav: 'search' })); } catch {} });
    // Both stores out of room: the small one filled below, the larger one refusing the values that would go to it
    // instead (with only the small one full, nothing is lost, and nothing is said: REVIEW.md 105).
    await p.addInitScript(() => { const put = IDBObjectStore.prototype.put; IDBObjectStore.prototype.put = function (v, ...rest) { if (window.__roomGone && typeof v?.key === 'string' && v.key.startsWith('plain|')) throw new DOMException('The quota has been exceeded.', 'QuotaExceededError'); return put.call(this, v, ...rest); }; });
    await open(p, 'c-lessons-project/README.md');
    await until(p, () => document.body.classList.contains('seek'));
    await p.evaluate(() => { window.__roomGone = true; const chunk = 'x'.repeat(256 * 1024); try { for (let i = 0; ; i++) localStorage.setItem('junk' + i, chunk); } catch {} for (const size of [16384, 1024, 64, 1]) { try { for (let i = 0; ; i++) localStorage.setItem(`jnk${size}_${i}`, 'x'.repeat(size)); } catch {} } });
    await p.route('**/api/notes', (r) => (r.request().method() === 'POST' ? r.abort() : r.continue()));
    await selectWords(p, 6);
    await write(p, 'Written in the search with the store full ' + Date.now());
    await until(p, () => /full/.test(document.getElementById('netBrief')?.textContent || ''), null, 10000);
    const where = await p.evaluate(() => {
      const b = document.getElementById('netBrief'), over = document.getElementById('seekNotices');
      return { inSearch: !!b.closest('#seek .seekBody'), overPage: over.contains(b), shownOver: [...over.children].some((c) => !c.hidden && c.offsetHeight), dot: document.getElementById('seekGear').classList.contains('attn') };
    });
    await p.unroute('**/api/notes');
    check(t, where.inSearch && !where.overPage && !where.shownOver && where.dot, `"storage on this device is full" is in the search, under its settings, and its gear has a dot; nothing over the page (${JSON.stringify(where)})`);
  }],

  // Set aside with the reader's workspaces (WORKSPACES in app.js, 23 October 2026): not in the default run; run it by
  // name (node test/browser.mjs workspaces). Another workspace is opened through the server, as another device would.
  ['workspaces', async (t) => {
    const a = await page(t);
    await open(a, 'c-lessons-project/README.md');
    try {
      await api('/api/workspace', 'POST', { root: (await api('/api/workspaces')).find((w) => w.name === 'Other').root });
      await until(a, () => !document.getElementById('moved').hidden);
      check(t, true, 'a page left on a workspace is told another was opened');
      var text = 'Meant for the first workspace ' + Date.now();
      await selectWords(a, 3);
      await write(a, text);
      await until(a, () => /to send/.test(document.getElementById('saved').textContent));
      check(t, !notesOnDisk(join(spaces, 'Other')).some((n) => n.text === text) && !notesOnDisk().some((n) => n.text === text), 'its note goes into neither workspace, and waits');
    } finally { await openHome(); }   // the checks after this one read the first workspace
    await a.goto(base + '/');
    await until(a, () => document.getElementById('saved').textContent === 'saved', null, 15000);
    check(t, notesOnDisk().some((n) => n.text === text), 'and is sent into its own when that one is open again');
  }],

  ['kept folder', async (t) => {
    // A folder another program keeps files in (js/keptby.js: the job app's Apps/JobAppApp/) is not removed whole, nor a
    // folder that holds it: those files are in no list of the reader's. Not offered, and refused by the hub.
    const put = (f, body) => fetch(base + '/api/upload?path=' + encodeURIComponent(f), { method: 'POST', body });
    const SYNC = 'Apps/JobAppApp/sync/' + 'cd'.repeat(32) + '.bin';
    await put(SYNC, 'history'); await put('Apps/FRONTPAGE.md', '# Apps\n'); await put('Besides/FRONTPAGE.md', '# Besides\n');
    const p = await page(t);
    // The folder's own page, not the one this device had in front before it (drawn first, with the same buttons).
    const acts = async (doc) => { await open(p, doc); await until(p, (name) => document.querySelector('.pane.active article h1')?.textContent.trim() === name && [...document.querySelectorAll('.pane.active .editFront button')].some((b) => /update/.test(b.textContent)), doc.split('/')[0]); return p.evaluate(() => [...document.querySelectorAll('.pane.active .editFront button')].map((b) => b.textContent)); };
    const theirs = await acts('Apps/FRONTPAGE.md'), mine = await acts('Besides/FRONTPAGE.md');
    check(t, !theirs.some((a) => /remove folder/.test(a)) && mine.some((a) => /remove folder/.test(a)), `the folder that holds the job app's has no "remove folder…", one beside it has (${theirs.join(', ')} | ${mine.join(', ')})`);
    const r = await fetch(base + '/api/folder?path=Apps', { method: 'DELETE' });
    check(t, r.status === 409 && existsSync(join(ws, SYNC)), `asked of the hub all the same, it is refused and the files stay (${r.status})`);
    rmSync(join(ws, 'Apps'), { recursive: true, force: true }); rmSync(join(ws, 'Besides'), { recursive: true, force: true });
  }],

  ['removal', async (t) => {
    const p = await page(t);
    await open(p, 'gonefolder/FRONTPAGE.md');
    await until(p, () => [...document.querySelectorAll('button')].some((x) => /remove folder/.test(x.textContent)));
    await p.evaluate(() => [...document.querySelectorAll('button')].find((x) => /remove folder/.test(x.textContent)).click());
    await until(p, () => [...document.querySelectorAll('#gate button')].some((x) => x.textContent === 'Remove the folder'));
    await p.evaluate(() => [...document.querySelectorAll('#gate button')].find((x) => x.textContent === 'Remove the folder').click());
    await until(p, () => /was removed/.test(document.querySelector('#gate h2')?.textContent || ''));
    check(t, !existsSync(join(ws, 'gonefolder')), 'a removed folder leaves the workspace');
    await p.evaluate(() => [...document.querySelectorAll('#gate button')].find((x) => x.textContent === 'Put it back').click());
    await until(p, () => document.getElementById('gate').hidden);
    check(t, existsSync(join(ws, 'gonefolder', 'inner', 'a.md')), '"Put it back" returns it');
  }],

  ['tabs', async (t) => {
    const p = await page(t);
    const tabs = () => p.evaluate(() => [...document.querySelectorAll('.pane')].map((pane) => [...pane.querySelectorAll('.tab')].map((x) => (x.classList.contains('active') ? '*' : '') + x.textContent.replace('×', '').trim().slice(0, 6)).join('|')).join(' / '));
    const reveal = () => p.evaluate(() => { for (const d of document.querySelectorAll('#tree details')) d.open = true; for (const h of document.querySelectorAll('#tree [hidden]')) h.hidden = false; });
    await open(p, 'shelf/notes-a/one.md');
    await until(p, () => document.querySelector('#tree .file[data-path="shelf/notes-a/two.md"]'));
    await reveal();
    await p.evaluate(() => document.querySelector('#tree .file[data-path="shelf/notes-a/two.md"] .plus').click());
    await until(p, () => document.querySelectorAll('.pane .tab').length === 2);
    await reveal();
    await p.evaluate(() => document.querySelector('#tree .file[data-path="shelf/notes-a/one.md"]').click());
    await until(p, () => document.querySelector('.pane .tab.active')?.textContent.includes('one'));
    check(t, (await tabs()) === '*one|two', 'pressing what is open goes to its tab, and keeps the other');
    await reveal();
    await p.evaluate(() => document.querySelector('#tree .file[data-path="shelf/notes-a/two.md"] .plus').click());
    await p.waitForTimeout(600);
    check(t, (await tabs()) === 'one|*two', 'and so does its + (a document has one tab at most)');
    await reveal();
    await p.evaluate(() => document.querySelector('#tree .file[data-path="shelf/notes-b/x.md"] .sideBtn').click());
    await until(p, () => document.querySelectorAll('.pane').length === 2);
    await p.evaluate(() => document.querySelector('.pane').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })));
    await reveal();
    await p.evaluate(() => document.querySelector('#tree .file[data-path="shelf/notes-b/x.md"]').click());
    await p.waitForTimeout(800);
    check(t, (await tabs()) === 'one|*two / *x', `and in the other pane (${await tabs()})`);
  }],

  ['book', async (t) => {
    const p = await page(t);
    let covers = 0;
    p.on('request', (r) => { if (/\/raw\/cs-learning\.epub\/.*\.(png|jpe?g|gif|svg)$/i.test(r.url()) && r.resourceType() === 'image') covers++; });
    await open(p, 'cs-learning.epub/EPUB/text/ch002.xhtml');
    const frameText = () => p.evaluate(() => { const f = [...document.querySelectorAll('iframe')].find((x) => x.srcdoc); return f?.contentDocument?.body?.innerText.length || 0; });
    await until(p, () => [...document.querySelectorAll('iframe')].some((x) => x.srcdoc && x.contentDocument?.body?.innerText.length > 100), null, 15000);
    check(t, (await frameText()) > 100, 'a page of a book is drawn from the engine');
    // A highlight with no anchor at all (as made before anchors): placed by its words, given the engine's anchor once
    // (placeBookMarks: the page's map from marginalia-engine/html, turned into the engine's offsets), then drawn from it.
    const page2 = 'cs-learning.epub/EPUB/text/ch002.xhtml';
    const quote = await p.evaluate(() => {
      const d = [...document.querySelectorAll('iframe')].find((x) => x.srcdoc).contentDocument;
      const para = [...d.querySelectorAll('p')].find((e) => e.textContent.trim().split(/\s+/).length > 8);
      return para.textContent.trim().split(/\s+/).slice(2, 6).join(' ');
    });
    const made = await api('/api/notes', 'POST', { doc: page2, quote, text: 'On a page of a book' });
    // Given when the page is drawn: away and back.
    await open(p, 'cs-learning.epub/EPUB/text/ch003.xhtml');
    await open(p, page2);
    await until(p, () => [...document.querySelectorAll('iframe')].some((x) => x.srcdoc && x.contentDocument?.body?.innerText.length > 100), null, 15000);
    let mg = null;
    for (let i = 0; i < 40 && !mg; i++) { await p.waitForTimeout(250); mg = notesOnDisk().find((n) => n.id === made.id)?.mg; }
    check(t, !!mg?.anchor?.quote && mg.doc?.length === 64, `a highlight on a page of a book is given the engine's anchor (${JSON.stringify(mg?.anchor?.quote)})`);
    const drawn = await until(p, (id) => [...document.querySelectorAll('iframe')].find((x) => x.srcdoc)?.contentDocument?.querySelector(`mark[data-note="${id}"]`)?.textContent, made.id).then((h) => h.jsonValue()).catch(() => '');
    check(t, quote.startsWith(drawn.trim()) && drawn.trim().length > 0, `and it is drawn on the page (${JSON.stringify(drawn)})`);
    // Its words changed in the notes file so that the page no longer has them: only the engine's anchor can place it.
    const all = notesOnDisk();
    all.find((n) => n.id === made.id).quote = quote + ' zzz';
    writeFileSync(join(ws, 'notes', 'notes.json'), JSON.stringify(all, null, 2) + '\n');
    await until(p, () => /zzz/.test(document.getElementById('notes')?.textContent || ''), null, 10000).catch(() => {});
    await p.waitForTimeout(500);
    const byEngine = await p.evaluate((id) => {
      const d = [...document.querySelectorAll('iframe')].find((x) => x.srcdoc)?.contentDocument;
      return { mark: d?.querySelector(`mark[data-note="${id}"]`)?.textContent || '', lost: !!document.querySelector(`#notes .note.lost[data-id="${id}"]`) };
    }, made.id);
    check(t, byEngine.mark.trim().length > 0 && !byEngine.lost, `and drawn by the engine's anchor alone when its words are not on the page (${JSON.stringify(byEngine)})`);
    await api(`/api/notes/${made.id}`, 'DELETE');
    const was = covers;
    await p.keyboard.press('ArrowRight');
    await until(p, () => location.search.includes('ch003'));
    await p.waitForTimeout(1200);
    check(t, covers === was, 'turning the page does not fetch the cover again');
  }],

  ['pdf', async (t) => {
    const p = await page(t), asked = [];
    p.on('request', (r) => { if (r.url().includes('/vendor/pdfjs/')) asked.push(r.url()); });
    await open(p, 'fonts.pdf');
    await until(p, () => document.querySelector('.pdfpage canvas'), null, 15000);
    check(t, true, 'a PDF is drawn');
    await until(p, () => /Plain words/.test(document.querySelector('.pdftext')?.textContent || ''), null, 15000);
    check(t, true, 'its page carries its text for screen readers');
    check(t, asked.some((u) => u.includes('90ms-RKSJ-H')) && asked.some((u) => u.includes('FoxitSymbol')), 'PDF.js is given its character maps and typefaces');
  }],

  // Find in a PDF (the engine's find bar): Ctrl/Cmd+F over the PDF opens it; a word part finds the word, the count says
  // so, and the hit is outlined on its page; a misspelling finds the word spelt closest; on a phone, "find" in the top
  // bar opens it, the width of the window.
  ['find in a pdf', async (t) => {
    const p = await page(t);
    await open(p, 'fonts.pdf');
    await until(p, () => document.querySelector('.mg-selectable') && /Plain words/.test(document.querySelector('.pdftext')?.textContent || ''), null, 20000);
    await p.click('.pdfpages');
    await p.keyboard.press(process.platform === 'darwin' ? 'Meta+f' : 'Control+f');
    await until(p, () => { const b = document.querySelector('.mg-find'); return b && !b.hidden && document.activeElement === b.querySelector('input'); });
    check(t, true, 'Ctrl/Cmd+F over the PDF opens its find bar, the box focused');
    await p.keyboard.type('plai');
    await until(p, () => document.querySelector('.mg-fd-count')?.textContent === '1 of 1', null, 10000);
    check(t, true, 'a word part finds the word ("plai" → Plain): 1 of 1');
    await until(p, () => document.querySelector('.pdfpage .mg-flash rect'), null, 5000);
    check(t, true, 'the word found is outlined on its page');
    await p.fill('.mg-find input', 'plian');
    await until(p, () => /Close spellings of “plian”/.test(document.querySelector('.mg-fd-note')?.textContent || ''), null, 10000);
    check(t, true, 'a misspelling finds the word spelt closest, and says so');
    await p.keyboard.press('Escape');
    check(t, await p.evaluate(() => document.querySelector('.mg-find').hidden), 'Escape closes it');
    const q = await page(t, PHONE);
    await open(q, 'fonts.pdf');
    await until(q, () => document.querySelector('.mg-selectable'), null, 20000);
    await until(q, () => { const b = document.getElementById('mFind'); return b && !b.hidden; });
    await q.tap('#mFind');
    await until(q, () => { const b = document.querySelector('.mg-find'); return b && !b.hidden; });
    const r = await q.evaluate(() => { const b = document.querySelector('.mg-find').getBoundingClientRect(); return [Math.round(b.left), Math.round(innerWidth - b.right)]; });
    check(t, r[0] === 8 && r[1] === 8, `on a phone, "find" in the top bar opens it, the width of the window (${r})`);
  }],

  // Find in markdown, an HTML page and a book: the engine's find bar, over the page's own text (its findText, no file
  // open) or the whole book (the book's engine), the hits painted by the Highlight API, a book turned to the chapter.
  ['find in a page and a book', async (t) => {
    const key = process.platform === 'darwin' ? 'Meta+f' : 'Control+f';
    const painted = (p, sel) => p.evaluate((sel) => {
      const w = sel ? document.querySelector(sel)?.contentWindow : window, c = w?.CSS.highlights.get('mg-found-current');
      return c ? [...c][0].toString() : null;
    }, sel);
    const p = await page(t);
    await open(p, 'c-lessons-project/README.md');
    await until(p, () => document.querySelector('#panes .pane.active article p'));
    await p.keyboard.press(key);
    await until(p, () => { const b = document.querySelector('.mg-find'); return b && !b.hidden && document.activeElement === b.querySelector('input'); });
    await p.keyboard.type('dynam');
    await until(p, () => /^\d+ of \d+$/.test(document.querySelector('.mg-fd-count')?.textContent || ''), null, 15000);   // from where the reader is
    await until(p, () => CSS.highlights.has('mg-found-current'), null, 5000);
    const md = await painted(p);
    check(t, /^dynam/i.test(md || ''), `markdown: Ctrl/Cmd+F finds a word part, painted where it is ("${md}")`);
    const before = await p.evaluate(() => document.querySelector('#panes .pane.active article').innerHTML);
    await p.keyboard.press('Escape');
    check(t, await p.evaluate((b) => !CSS.highlights.has('mg-found') && document.querySelector('#panes .pane.active article').innerHTML === b, before), 'Escape takes the paint away, and the page was never changed');
    await open(p, 'shelf/find/find.html');
    await until(p, () => document.querySelector('#panes .pane.active iframe')?.contentDocument?.querySelector('p'));
    await p.evaluate(() => document.getElementById('mFind') && null);
    await p.frameLocator('#panes .pane.active iframe').locator('p').first().click();
    await p.keyboard.press(key);
    await until(p, () => { const b = document.querySelector('.mg-find'); return b && !b.hidden; });
    await p.keyboard.type('beta');
    // Two hits, the first one chosen (or the second, when the search starts from further down the page).
    await until(p, () => / of 2$/.test(document.querySelector('.mg-fd-count')?.textContent || ''), null, 15000)
      .catch(async (e) => { throw new Error(`${e.message} (the bar: ${JSON.stringify(await p.evaluate(() => [document.querySelector('.mg-fd-count')?.textContent, document.querySelector('.mg-find input')?.value, document.querySelector('.mg-fd-note')?.textContent]))})`); });
    await until(p, () => document.querySelector('#panes .pane.active iframe').contentWindow.CSS.highlights.has('mg-found-current'), null, 5000);
    check(t, /^beta$/i.test((await painted(p, '#panes .pane.active iframe')) || ''), 'an HTML page: Ctrl/Cmd+F from inside it, two hits, painted in its frame');
    // A page drawn again (its file changed) has nothing to search until its new frame is in: a search typed then waits
    // for it, rather than finding nothing. The page's answer is held back here, to make that moment long.
    let release;
    const held = new Promise((ok) => { release = ok; });
    await p.route('**/raw/shelf/find/find.html', async (r) => { await held; await r.continue(); }, { times: 1 });
    const oldFrame = await p.evaluateHandle(() => document.querySelector('#panes .pane.active iframe'));
    const page0 = readFileSync(join(ws, 'shelf/find/find.html'), 'utf8');
    writeFileSync(join(ws, 'shelf/find/find.html'), page0.replace('</body>', ' </body>'));
    await until(p, (o) => document.querySelector('#panes .pane.active iframe') !== o, oldFrame, 10000);
    await p.fill('.mg-find input', 'alpha');
    await p.waitForTimeout(600);
    release();
    const again = await until(p, () => document.querySelector('.mg-fd-count')?.textContent === '1 of 1', null, 10000).then(() => 'found', async () => p.evaluate(() => document.querySelector('.mg-fd-count')?.textContent));
    check(t, again === 'found', `a search typed while the page is drawn again finds in the page once it is in (${again})`);
    await p.keyboard.press('Escape');
    await open(p, 'cs-learning.epub/EPUB/text/ch002.xhtml');
    await until(p, () => document.querySelector('#panes .pane.active iframe')?.contentDocument?.querySelector('p'), null, 20000);
    await p.keyboard.press(key);
    await until(p, () => { const b = document.querySelector('.mg-find'); return b && !b.hidden; });
    check(t, await p.evaluate(() => document.querySelector('.mg-find input').placeholder === 'Find in this book'), 'a page of a book: the bar finds in the whole book');
    await p.keyboard.type('bloom');
    await until(p, () => new URLSearchParams(location.search).get('doc')?.endsWith('ch001.xhtml'), null, 20000);
    await until(p, () => document.querySelector('#panes .pane.active iframe')?.contentWindow?.CSS.highlights.has('mg-found-current'), null, 10000);
    const b = await painted(p, '#panes .pane.active iframe');
    check(t, /^bloom$/i.test(b || ''), `a word only in another chapter turns to it, painted there ("${b}")`);
    const q = await page(t, PHONE);
    await open(q, 'c-lessons-project/README.md');
    await until(q, () => { const m = document.getElementById('mFind'); return m && !m.hidden; });
    await q.tap('#mFind');
    await until(q, () => { const b = document.querySelector('.mg-find'); return b && !b.hidden; });
    check(t, true, 'on a phone, "find" in the top bar opens it over markdown');
  }],

  // A PDF's pages: the outline and the contents button list them (and the PDF's own contents), and the page shown, pressed,
  // takes a page keyed in.
  ['pdf pages', async (t) => {
    const p = await page(t);
    await open(p, 'shelf/find/pages.pdf');
    await until(p, () => /^page 1 of 12$/.test(document.querySelector('.pdfwhere')?.textContent || ''), null, 20000);
    await until(p, () => document.querySelectorAll('#toc a.pg').length === 12 && [...document.querySelectorAll('#toc a')].some((a) => a.textContent.startsWith('Middle')), null, 10000);
    const toc = await p.evaluate(() => ({ box: !!document.querySelector('#toc .tocPage input'), here: document.querySelector('#toc a.pg.here')?.textContent, seventh: document.querySelector('#toc a.pg[data-page="7"]')?.textContent }));
    check(t, toc.box && toc.here === 'Page 1 · Opening' && toc.seventh === 'Page 7 · Middle', `the outline: a page box, the contents, and every page (${JSON.stringify(toc)})`);
    await p.evaluate(() => [...document.querySelectorAll('#toc a')].find((a) => a.textContent.startsWith('Middle')).click());
    await until(p, () => /^page 7 of 12$/.test(document.querySelector('.pdfwhere')?.textContent || ''), null, 5000);
    check(t, true, 'a section of its contents, pressed, goes to its page');
    await p.click('.pdfwhere');
    await until(p, () => document.activeElement?.classList.contains('pageBox'));
    await p.keyboard.type('11');
    await p.keyboard.press('Enter');
    await until(p, () => /^page 11 of 12$/.test(document.querySelector('.pdfwhere')?.textContent || ''), null, 5000);
    check(t, await p.evaluate(() => !document.querySelector('.pageAsk')), 'the page shown, pressed, takes a page keyed in, and Enter goes there');
    await p.click('#sideToggle');   // with the sidebar in, its outline is the contents; tucked away, the button over the page
    await p.click('#tocBtn');
    await until(p, () => !document.getElementById('dial').hidden);
    const dial = await p.evaluate(() => ({ n: document.querySelectorAll('#dial .d').length, sel: document.querySelector('#dial .d.sel')?.textContent }));
    check(t, dial.n === 12 && dial.sel === 'Page 11', `the contents button: every page, at the one being read (${JSON.stringify(dial)})`);
    await p.evaluate(() => [...document.querySelectorAll('#dial .d')].find((d) => d.textContent === 'Page 3').click());
    await p.waitForTimeout(400);
    await p.evaluate(() => { const d = [...document.querySelectorAll('#dial .d')].find((x) => x.textContent === 'Page 3'); if (d.classList.contains('sel')) d.click(); });
    await until(p, () => /^page 3 of 12$/.test(document.querySelector('.pdfwhere')?.textContent || ''), null, 5000);
    check(t, true, 'a page in it, brought to the middle and pressed, goes there');
    const q = await page(t, PHONE);
    await open(q, 'shelf/find/pages.pdf');
    await until(q, () => /page 1 of 12/.test(document.getElementById('mWhere')?.textContent || '') && !document.getElementById('mWhere').hidden, null, 20000);
    await q.tap('#mWhere');   // on a phone the page is under the title in the one bar
    await until(q, () => document.activeElement?.classList.contains('pageBox'));
    await q.keyboard.type('5');
    await q.keyboard.press('Enter');
    await until(q, () => /page 5 of 12/.test(document.getElementById('mWhere')?.textContent || ''), null, 5000);
    check(t, true, 'on a phone, the page under the title, tapped, takes a page keyed in');
  }],

  // The other checks block the service worker; a phone has it. Two of its faults left the engine unable to start on an
  // iPhone after the engine moved to versioned paths: an answer shared by two requests at once (one could not read it),
  // and a first fetch cut off after 8 s (on a slow link the WebAssembly never arrived, so was never kept, every load).
  ['the engine under the service worker', async (t) => {
    const p = await page(t, { ...PHONE, serviceWorkers: 'allow' });
    await open(p, 'README.md');
    await p.evaluate(() => navigator.serviceWorker.ready);
    if (!(await p.evaluate(() => !!navigator.serviceWorker.controller))) await open(p, 'README.md');
    check(t, await p.evaluate(() => !!navigator.serviceWorker.controller), 'the page is the service worker\'s');
    const got = await p.evaluate(async () => {
      const { version } = await (await fetch('/vendor/marginalia/manifest.json')).json(), url = `/vendor/marginalia/${version}/wasm/marginalia_wasm_bg.wasm`;
      const sizes = await Promise.all([fetch(url), fetch(url)].map((r) => r.then((x) => x.arrayBuffer()).then((b) => b.byteLength, (e) => String(e))));
      return { sizes, kept: !!(await (await caches.open('hub-shell-v1')).match(url)) };
    });
    check(t, got.sizes.every((n) => n === got.sizes[0] && n > 1e6), `two asking at once for the engine's WebAssembly both get it (${got.sizes.join(', ')})`);
    check(t, got.kept, 'and it is kept for the next load');
    await open(p, 'fonts.pdf');
    await until(p, () => /Plain words/.test(document.querySelector('.pdftext')?.textContent || '') && document.querySelector('.mg-selectable'), null, 20000);
    check(t, true, 'a PDF opens in the engine, its words selectable');
  }],

  ['where was I', async (t) => {
    const p = await page(t);
    await open(p, 'c-lessons-project/README.md');
    await p.waitForTimeout(1500);
    await p.close();
    const q = await t.contexts[0].newPage();
    q.on('pageerror', (e) => t.errors.push(e.message));
    await q.addInitScript(() => { if (sessionStorage.getItem('aged')) return; sessionStorage.setItem('aged', '1'); for (const k of Object.keys(localStorage)) if (k.startsWith('seenAt:')) localStorage.setItem(k, JSON.stringify(Date.now() - 3 * 3600e3)); });
    await open(q, 'shelf/top.md');
    await until(q, () => document.querySelector('.whereCard'));
    check(t, /Lesson 01/.test(await q.evaluate(() => document.querySelector('.whereCard').innerText)), 'coming back after hours, a card says where you were');
  }],

  ['margin', async (t) => {
    const d = 'docs/02-data-structures/lru-cache.md';
    const n = await api('/api/notes', 'POST', { doc: d, heading: '1-why-this-matters', headingText: '1. Why this matters', quote: 'the classic eviction policy', text: 'Why LRU?' });
    await api('/api/notes', 'POST', { doc: d, text: 'A reply', replyTo: n.id });
    await api('/api/notes', 'POST', { doc: d, heading: '1-why-this-matters', headingText: '1. Why this matters', quote: 'Almost no one writes it' });
    const p = await page(t);
    await open(p, d, '#1-why-this-matters');
    await until(p, () => document.querySelector('.md [data-notes]'));
    const counts = await p.evaluate(() => [...document.querySelectorAll('.md [data-notes]')].map((b) => b.dataset.notes));
    check(t, counts.includes('2') && counts.length === 1, `a paragraph with a note and its reply shows 2, a bare highlight none (${counts})`);
  }],

  ['moments', async (t) => {
    const p = await page(t), file = 'media/quiet.wav';
    const onDisk = () => notesOnDisk().filter((n) => n.doc === file);
    await open(p, file);
    await until(p, () => document.querySelector('.player .tl')?.dur > 0);
    const bar = p.locator('.player .tl-bar'), box = await bar.boundingBox();
    await bar.click({ position: { x: box.width * 0.25, y: box.height / 2 } });
    await p.keyboard.press('m');
    await until(p, () => !document.getElementById('flyout').hidden && /At .*5/.test(document.getElementById('context').textContent));
    await p.locator('#flyout .mg-fl-sw').first().click();
    await until(p, () => document.querySelectorAll('.player .tl-pin').length === 1);
    // The pin is drawn before the server has written the note: wait for the file, not just the page.
    let mark = onDisk()[0];
    for (let i = 0; i < 40 && !mark; i++) { await p.waitForTimeout(100); mark = onDisk()[0]; }
    check(t, mark && Math.abs(mark.media.t - 5) < 0.3 && mark.status === 'highlight' && mark.headingText === '0:05', `a press on the timeline and M mark that moment (${JSON.stringify(mark?.media)})`);
    await write(p, 'Why so quiet here?');
    await until(p, (id) => /Why so quiet/.test(document.querySelector(`#notes .note[data-id="${id}"]`)?.textContent || ''), mark.id);
    check(t, onDisk().length === 1 && onDisk()[0].text === 'Why so quiet here?', 'writing then puts the note on that mark');
    await p.mouse.move(box.x + box.width * 0.5, box.y + box.height / 2);
    await p.mouse.down();
    await p.mouse.move(box.x + box.width * 0.75, box.y + box.height / 2, { steps: 6 });
    await p.mouse.up();
    await until(p, () => /At .*0:10–0:15/.test(document.getElementById('context').textContent));
    await write(p, 'All of this stretch');
    await until(p, () => document.querySelectorAll('.player .tl-band').length === 1);
    // The band too is drawn before the server has written the note: wait for the file (seen failing on CI, 30 October 2026).
    let stretch = onDisk().find((n) => n.text === 'All of this stretch');
    for (let i = 0; i < 40 && !stretch; i++) { await p.waitForTimeout(100); stretch = onDisk().find((n) => n.text === 'All of this stretch'); }
    check(t, stretch && Math.abs(stretch.media.t - 10) < 0.3 && Math.abs(stretch.media.end - 15) < 0.3, `dragging along it writes a note on that stretch (${JSON.stringify(stretch?.media)})`);
    await p.evaluate((id) => document.querySelector(`#notes .note[data-id="${id}"] .at`).click(), stretch.id);
    await until(p, () => document.querySelector('.player .tl-now')?.textContent.includes('All of this stretch'));
    check(t, true, 'its time in the notes plays from there, and the timeline names the note being passed');
    // The ends of the mark chosen are dragged anywhere, without playing to them (12 November 2026).
    const grip = async (which, toFrac) => {
      const g = await p.locator(`.player .tl-grip.${which}`).boundingBox(), b = await bar.boundingBox();
      await p.mouse.move(g.x + g.width / 2, g.y + g.height / 2);
      await p.mouse.down();
      await p.mouse.move(b.x + b.width * toFrac, g.y + g.height / 2, { steps: 8 });
      await p.mouse.up();
    };
    const span = async () => { await p.waitForTimeout(150); for (let i = 0; i < 40; i++) { const n = onDisk().find((x) => x.id === stretch.id); if (n && n.headingText !== was) return n; await p.waitForTimeout(100); } return onDisk().find((x) => x.id === stretch.id); };
    let was = stretch.headingText;
    await p.evaluate((id) => document.querySelector(`#notes .note[data-id="${id}"] .at`).click(), stretch.id);
    await p.evaluate((id) => { const pins = [...document.querySelectorAll('.player .tl-pin')]; pins.find((x) => /0:10/.test(x.getAttribute('aria-label')))?.click(); }, stretch.id);
    await until(p, () => !document.querySelector('.player .tl-grip.end')?.hidden);
    await grip('end', 0.9);
    let moved = await span();
    check(t, Math.abs(moved.media.t - 10) < 0.3 && Math.abs(moved.media.end - 18) < 0.4 && moved.headingText === '0:10–0:18', `dragging the end grip moves the stretch's end, not played to (${JSON.stringify(moved.media)} ${moved.headingText})`);
    was = moved.headingText;
    await grip('start', 0.6);
    moved = await span();
    check(t, Math.abs(moved.media.t - 12) < 0.4 && Math.abs(moved.media.end - 18) < 0.4, `and the start grip its start (${JSON.stringify(moved.media)})`);
    was = moved.headingText;
    await grip('end', 0.6);
    moved = await span();
    check(t, !(moved.media.end > moved.media.t) && moved.headingText === '0:12' && await p.evaluate(() => document.querySelector('.player .tl-grip.end').classList.contains('out')), `the end dragged onto the start makes it a moment again, with a tab to pull it out (${JSON.stringify(moved.media)})`);
    if (!existsSync(join(ws, 'media', 'clip.webm'))) return void t.done.push('skip  a video\'s timeline (no ffmpeg to make one)');
    await open(p, 'media/clip.webm');
    await until(p, () => document.querySelector('.viewer .tl')?.dur > 0, null, 10000);
    const vbar = p.locator('.viewer .tl-bar'), vbox = await vbar.boundingBox();
    await vbar.click({ position: { x: vbox.width * 0.5, y: vbox.height / 2 } });
    await p.keyboard.press('m');
    await until(p, () => !document.getElementById('flyout').hidden);
    await p.locator('#flyout .mg-fl-sw').first().click();
    await until(p, () => document.querySelectorAll('.viewer .tl-pin').length === 1);
    const v = notesOnDisk().find((n) => n.doc === 'media/clip.webm');
    check(t, v && Math.abs(v.media.t - 3) < 0.3, `and a video's, under it (${JSON.stringify(v?.media)})`);
    await p.evaluate(() => { document.querySelector('.viewer video').currentTime = 4.5; });
    await until(p, () => !document.querySelector('.viewer .tl-end').hidden);
    await p.locator('.viewer .tl-end').click();
    await until(p, () => document.querySelectorAll('.viewer .tl-band').length === 1);
    const longer = notesOnDisk().find((n) => n.id === v.id);
    check(t, Math.abs(longer.media.end - 4.5) < 0.3 && longer.headingText === '0:03–0:04', `"end at" makes the mark a stretch (${JSON.stringify(longer.media)})`);
  }],

  ['served', async (t) => {
    const p = await page(t), songs = join(work, 'elsewhere', 'Songs');
    await open(p, 'c-lessons-project/README.md');
    await p.locator('#settingsBtn').click();
    await p.getByText('folders on this computer…').click();
    await p.locator('#gate input').first().fill(songs);
    await p.locator('#gate button.main').click();
    await until(p, () => /Songs/.test(document.querySelector('#gate .dev')?.textContent || ''));
    check(t, lstatSync(join(ws, 'Songs'), { throwIfNoEntry: false })?.isSymbolicLink(), 'from the settings on this computer, a folder is shown where it is: a link, not a copy');
    check(t, (await api('/api/docs')).some((d) => d.path === 'Songs/about.md'), '  and listed');
    await p.locator('#gate button.x').click();
    await open(p, 'Songs/about.md');
    await until(p, () => /Read where they are/.test(document.querySelector('.md')?.textContent || ''));
    check(t, true, '  a document in it opens');
    await p.goto(base + '/?doc=' + encodeURIComponent('Songs/:music'));
    await until(p, () => /Shown from this computer/.test(document.body.textContent));
    const acts = await p.evaluate(() => [...document.querySelectorAll('.editFront button')].map((b) => b.textContent));
    check(t, !acts.some((a) => /remove folder|update|describe/.test(a)) && acts.some((a) => /stop showing/.test(a)), `  its page offers no upload, update or removal (${acts.join(', ')})`);
    await p.locator('#settingsBtn').click();
    await p.getByText('folders on this computer…').click();
    await until(p, () => document.querySelector('#gate .dev button'));
    await p.locator('#gate .dev button').click();
    await p.locator('#gate .dev button').click();
    await until(p, () => /None yet/.test(document.getElementById('gate').textContent));
    check(t, !existsSync(join(ws, 'Songs')) && existsSync(join(songs, 'hum.wav')), 'stopping takes the link away, and leaves the folder as it was');
  }],

  ['annotations on a phone', async (t) => {
    const d = 'c-lessons-project/README.md', q = 'actually works';
    await api('/api/notes', 'POST', { doc: d, quote: q });   // the highlight, nothing written
    const a = await api('/api/notes', 'POST', { doc: d, quote: q, text: 'Which part is the trick here?' });
    await api('/api/notes', 'POST', { doc: d, text: 'The growth', replyTo: a.id });
    const p = await page(t, PHONE);
    await open(p, d);
    await until(p, () => document.querySelector('.md mark[data-note]'));
    await p.tap('.md mark[data-note]');
    await until(p, () => !document.getElementById('flyout').hidden);
    const lines = await p.evaluate(() => [...document.querySelectorAll('#flyout .mg-fl-list button')].map((b) => b.textContent));
    check(t, lines[0] === '+ new annotation' && lines.length === 3, `tapping a highlight with annotations offers a new one, then each by its first words (${lines.join(' | ')})`);
    await p.tap('#flyout .mg-fl-list button:nth-child(2)');
    check(t, await p.evaluate(() => document.getElementById('input').value === 'Which part is the trick here?'), 'tapping one edits it in the note box');
    await p.evaluate(() => document.querySelector('#context button').click());   // × stops editing: nothing changed, so nothing is asked
    await p.tap('#mNotes');
    await until(p, () => document.body.classList.contains('m-right'));
    // That note's own "edit" (the notes on one highlight are listed together, oldest first: the bare highlight is first).
    await p.evaluate((id) => [...document.querySelectorAll(`#notes .note[data-id="${id}"] .meta button`)].find((x) => x.textContent === 'edit').click(), a.id);
    check(t, await p.evaluate(() => !document.body.classList.contains('m-right') && !!document.getElementById('input').value), '"edit" in the notes drawer closes it, with the note in the box');
  }],

  ['panels close', async (t) => {
    const shown = (p, sel) => p.evaluate((s) => { const e = document.querySelector(s); return !!e && getComputedStyle(e).display !== 'none' && getComputedStyle(e).visibility !== 'hidden' && e.getClientRects().length > 0; }, sel);
    const has = (p, cls) => p.evaluate((c) => document.body.classList.contains(c), cls);
    // A computer: no drawers. The phone drawer's × was shown here and did nothing (its own display lost to .ic's).
    const p = await page(t);
    await open(p, 'c-lessons-project/README.md');
    await until(p, () => document.querySelector('#notes .notesX'));   // the notes are drawn once they are in
    check(t, !(await shown(p, '#rightClose')) && await shown(p, '#notes .notesX'), "a computer: the notes' × is on the notes, the phone drawer's is not shown");
    await p.click('#notes .notesX');
    check(t, await has(p, 'no-right'), "the notes' × closes them");
    await p.click('#notesToggle');
    await p.click('#sideClose');
    check(t, await has(p, 'side-closed'), "the sidebar's × tucks it away");
    // Back as a person brings it: the edge, hovered, slides the sidebar out over itself (so a click on the edge would
    // land on the sidebar whenever that came first), and the sidebar's own button keeps it.
    await p.hover('#sideEdge');
    await until(p, () => document.body.classList.contains('side-peek'));
    await p.click('#sideToggle');
    await until(p, () => !document.body.classList.contains('side-closed'));
    // A document open on the right, over the notes: their × is on them, under it, and leaves it there.
    await p.fill('#find', 'challenge_phase');
    await p.click('#found .hit[data-path]', { modifiers: ['Control'] });
    await until(p, () => document.querySelector('#rightDoc .pane'));
    const under = await p.evaluate(() => document.querySelector('#notes .notesX').getBoundingClientRect().top >= document.querySelector('#rightDoc').getBoundingClientRect().bottom);
    await p.click('#notes .notesX');
    check(t, under && await p.evaluate(() => document.getElementById('right').classList.contains('no-notes')) && await shown(p, '#rightDoc'), "with a document on the right, the notes' × is under it, and closes the notes alone");
    // A phone: each drawer by its ×, and by the shade beside it.
    const m = await page(t, PHONE);
    await open(m, 'c-lessons-project/README.md');
    await until(m, () => document.querySelector('#notes .notesX'));
    check(t, !(await shown(m, '#notes .notesX')), "a phone: the notes' own × is left to the drawer's");
    for (const [btn, x, cls, away] of [['#mNotes', '#rightClose', 'm-right', 10], ['#mFiles', '#sideClose', 'm-side', 380]]) {
      await m.tap(btn);
      await until(m, (c) => document.body.classList.contains(c), cls);
      await m.tap(x);
      const byX = !(await has(m, cls));
      await m.tap(btn);
      await until(m, (c) => document.body.classList.contains(c), cls);
      await m.touchscreen.tap(away, 400);
      check(t, byX && !(await has(m, cls)), `a phone: ${btn === '#mNotes' ? 'the notes' : 'the file list'} close by the drawer's × and by the shade`);
    }
    // A phone on its side: the notes beside the page, no shade. A paragraph's count, pressed, shows its notes and leaves them out.
    const d = 'discrete-math/lessons/6-counting.md';
    await api('/api/notes', 'POST', { doc: d, quote: 'without listing them', text: 'How, without listing?' });
    const s = await page(t, { viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true });
    await open(s, d);
    await until(s, () => document.querySelector('.md [data-notes]'));
    // On its side the bars are away at first (REVIEW.md 73): the strip along the top brings them back.
    await until(s, () => document.body.classList.contains('bare'));
    await s.tap('#bareEdge');
    await until(s, () => !document.body.classList.contains('bare'));
    await s.tap('#mNotes');
    await until(s, () => document.body.classList.contains('m-right'));
    const at = await s.evaluate(() => { const b = document.querySelector('.md [data-notes]'); b.scrollIntoView({ block: 'center' }); const r = b.getBoundingClientRect(); return { x: r.right + 8, y: r.top + 8 }; });
    await s.mouse.click(at.x, at.y);
    await s.waitForTimeout(200);
    check(t, await has(s, 'm-right'), "a phone on its side: a paragraph's count, pressed with the notes out, leaves them out");
  }],

  ['lightbox', async (t) => {
    const active = (p) => p.evaluate(() => document.querySelector('.pane.active .tab.active')?.title);
    const nth = (p) => p.evaluate(() => document.querySelector('.viewer.lb .viewbar small')?.textContent || '');
    const at = (p, n) => until(p, (s) => document.querySelector('.viewer.lb .viewbar small')?.textContent.startsWith(s), `${n} of`);
    // A phone: opened from the folder's pictures and stepped on twice, × leaves the pictures altogether, back to where
    // they were opened from (it went back one picture: the places back keeps were taken for paths).
    const p = await page(t, PHONE);
    await open(p, 'trips/pictures/');
    await until(p, () => document.querySelector('.thumb[data-path$="photo-1.png"]'));
    await p.tap('.thumb[data-path$="photo-1.png"]');
    await at(p, 1);
    await p.tap('.viewer.lb .step.next');
    await at(p, 2);
    await p.tap('.viewer.lb .step.next');
    await at(p, 3);
    await p.tap('.viewer.lb .viewbar .x');
    await until(p, () => !document.body.classList.contains('lightbox'));
    check(t, (await active(p)) === 'trips/pictures/', `× after stepping through pictures closes them, back to the page they were opened from (${await active(p)})`);
    // A swipe across the picture steps, as the arrows do; a short one does not.
    const cdp = await p.context().newCDPSession(p);
    const swipe = async (x0, x1, y = 400) => {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y }] });
      for (let i = 1; i <= 6; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x0 + ((x1 - x0) * i) / 6, y }] }); await p.waitForTimeout(20); }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await p.waitForTimeout(400);
    };
    await p.tap('.thumb[data-path$="photo-2.png"]');
    await at(p, 2);
    await swipe(300, 100);
    const left = await nth(p);
    await swipe(100, 300);
    const right = await nth(p);
    await swipe(200, 180);
    check(t, left.startsWith('3 of') && right.startsWith('2 of') && (await nth(p)).startsWith('2 of'), `a swipe steps to the next or the one before, a short move does not (${left}, ${right}, ${await nth(p)})`);
    // The picture follows the finger while it moves, and the move is the reader's (a sideways move is not passed on to
    // the browser, which could take it for back or forward); a slow drag past a quarter of the width steps, a shorter
    // one goes back.
    await p.evaluate(() => { window.__claimed = 0; document.addEventListener('touchmove', (e) => { if (e.defaultPrevented) window.__claimed++; }, { passive: true }); });
    const drag = async (x0, x1, y = 400) => {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y }] });
      for (let i = 1; i <= 12; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x0 + ((x1 - x0) * i) / 12, y }] }); await p.waitForTimeout(40); }
      const mid = await p.evaluate(() => document.querySelector('.viewer.lb .stage > img')?.style.transform || '');
      await p.waitForTimeout(150);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await p.waitForTimeout(600);
      return mid;
    };
    const following = await drag(250, 190);
    const back = await p.evaluate(() => document.querySelector('.viewer.lb .stage > img')?.style.transform || '');
    const still = await nth(p);
    const far = await drag(320, 120);
    check(t, /translateX\(-60px\)/.test(following) && !back && still.startsWith('2 of') && /translateX\(-200px\)/.test(far) && (await nth(p)).startsWith('3 of') && (await p.evaluate(() => window.__claimed)) > 0,
      `a picture follows the finger; let go short it goes back, past a quarter it steps; the move is not the browser's (${following} / ${back || 'back'} / ${still} / ${far} / ${await nth(p)})`);
    // Up, from the lightbox (which puts the tabs away): the folder's page.
    await p.tap('.viewer.lb .upL');
    await until(p, () => !document.body.classList.contains('lightbox'));
    check(t, (await active(p)) === 'trips/pictures/', `up, in a phone's lightbox, goes to the folder's page (${await active(p)})`);
    // A computer: a trackpad's swipe sideways steps once, the glide after it included.
    const c = await page(t);
    await open(c, 'trips/pictures/photo-2.png');
    await at(c, 2);
    const box = await c.locator('.viewer.lb .stage').boundingBox();
    await c.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    for (let i = 0; i < 12; i++) { await c.mouse.wheel(25, 2); await c.waitForTimeout(16); }
    await c.waitForTimeout(500);
    check(t, (await nth(c)).startsWith('3 of'), `a trackpad's swipe sideways steps once (${await nth(c)})`);
  }],

  ['way up', async (t) => {
    const active = (p) => p.evaluate(() => document.querySelector('.pane.active .tab.active')?.title);
    for (const nav of ['list', 'search']) {
      const p = await page(t);
      await p.context().addInitScript((n) => { try { localStorage.setItem('view', JSON.stringify({ nav: n })); } catch { /* the test fails on its own */ } }, nav);
      await openAfresh(p, 'shelf/notes-a/deep/inner.md');   // nothing to go back to, so the line is its place
      await until(p, () => document.querySelector('.pane.active .tab.active')?.title === 'shelf/notes-a/deep/inner.md' && document.querySelector('.pane.active .md .crumbs'));
      // Over the title, the folders it is in, from the front page down: drawn by the style sheet, no words in the text.
      const crumbs = await p.evaluate(() => { const n = document.querySelector('.md .crumbs.quiet'); return n ? { names: [...n.querySelectorAll('button')].map((b) => b.dataset.name), words: n.textContent } : null; });
      check(t, crumbs?.names.slice(-3).join('/') === 'shelf/notes-a/deep' && crumbs.words === '', `${nav}: over a document's title, the folders it is in, adding no words to it (${JSON.stringify(crumbs)})`);
      await p.evaluate(() => [...document.querySelectorAll('.md .crumbs.quiet button')].find((b) => b.dataset.name === 'notes-a').click());
      await until(p, () => document.querySelector('.pane.active .tab.active')?.title === 'shelf/notes-a/');
      check(t, true, `${nav}: pressing one opens that folder's page`);
      // Up, in the tab bar: one folder at a time, to the front page, where it can go no further.
      await open(p, 'shelf/notes-a/deep/inner.md');
      await until(p, () => document.querySelector('.pane.active .tabs .upB:not(:disabled)'));
      const went = [];
      for (let i = 0; i < 6 && !(await p.evaluate(() => document.querySelector('.pane.active .tabs .upB').disabled)); i++) {
        const was = await active(p);
        await p.click('.pane.active .tabs .upB');
        await until(p, (w) => document.querySelector('.pane.active .tab.active')?.title !== w, was);
        went.push(await active(p));
      }
      check(t, went[0] === 'shelf/notes-a/deep/' && went[1] === 'shelf/notes-a/' && went[2] === 'shelf/' && /FRONTPAGE\.md$/.test(went[went.length - 1] || ''), `${nav}: up goes a folder at a time to the front page, and stops there (${went.join(' → ')})`);
    }
  }],

  ['way back', async (t) => {
    const path = 'shelf/top.md', cfg = await api('/api/config');
    try {
      await api('/api/config', 'PUT', {
        collections: [...(cfg.collections || []), { id: 'parents', name: 'Reading', items: [{ target: path }], ts: 1 }],
        groups: [...(cfg.groups || []), { tag: 'Topic', items: [{ target: path }], ts: 1 }],
      });
      const desktop = await page(t), phone = await page(t, PHONE);
      await open(desktop, 'shelf/notes-a/one.md');
      await desktop.locator('#tree .file[data-path="shelf/top.md"]').evaluate((b) => b.click());
      await open(phone, path);
      const links = '.pane.active nav.crumbs.quiet';
      for (const p of [desktop, phone]) {
        await p.locator(links + ' button[aria-label="#Topic"]').waitFor();
        const names = await p.locator(links + ' button').evaluateAll((bs) => bs.map((b) => b.dataset.name));
        check(t, names.includes('Reading (collection)') && !names.includes('one'), 'the same collection and tag from a direct open and after another document');
        check(t, await p.locator(links).textContent() === '', 'location names add no text to highlight anchors');
      }
      await api('/api/config', 'PUT', { groups: [...(cfg.groups || []), { tag: 'Renamed', items: [{ target: path }], ts: 2 }] });
      for (const p of [desktop, phone]) {
        await p.locator(links + ' button[aria-label="#Renamed"]').waitFor();
        check(t, !await p.locator(links + ' button[aria-label="#Topic"]').count(), 'an open document picks up a tag changed on the hub');
      }
      await phone.locator(links + ' button[aria-label="#Renamed"]').click();
      await until(phone, () => document.querySelector('.pane.active .tab.active')?.title === 'tag:Renamed/');
      await desktop.click('.pane.active .tabs .back');
      await until(desktop, () => document.querySelector('.pane.active .tab.active')?.title === 'shelf/notes-a/one.md');
    } finally { await api('/api/config', 'PUT', { collections: cfg.collections || [], groups: cfg.groups || [] }); }
  }],

  ['links between annotations', async (t) => {
    // The links plan of 22 October 2026 (TODO.md), steps c to e: a link in a note opened in place, followed with a way
    // back, the note linked to knowing it ("linked from"), in one display; a link added to a note already written; the
    // picker over the note box; and going to look in another document. Notes are made on the server first.
    const from = 'shelf/top.md', to = 'trips/notes.md';
    const target = await api('/api/notes', 'POST', { doc: to, quote: 'Where we went', text: 'the target note', type: 'question' });
    await api('/api/notes', 'POST', { doc: to, replyTo: target.id, text: 'a reply to it' });
    const citing = await api('/api/notes', 'POST', { doc: from, quote: 'Some text to read', text: `compare [where we went, a long label that is cut short](ann:${target.id}) with this` });
    const old = await api('/api/notes', 'POST', { doc: from, replyTo: citing.id, text: `the older form [older](trips/notes.md#note:${target.id}), after a rename [moved](was/called/otherwise.md#note:${target.id}), and [gone](ann:zz9removed)` });
    const p = await page(t);
    await open(p, from);
    const note = (id) => `#notes .note[data-id="${id}"]`;
    await until(p, (sel) => document.querySelector(sel + ' a.lnk'), note(citing.id));
    const chip = await p.evaluate((sel) => { const a = document.querySelector(sel + ' a.lnk'), w = a.querySelector('.lnkWords'); return { open: a.getAttribute('aria-expanded'), cut: w.scrollWidth > w.clientWidth, card: !!document.querySelector(sel + ' .linkCard'), arrow: getComputedStyle(a.querySelector('.lnkArrow'), '::before').content }; }, note(citing.id));
    check(t, chip.open === 'false' && chip.cut && !chip.card && chip.arrow.includes('▸'), `a link in a note is its words, cut short, with ▸, and closed (${JSON.stringify(chip)})`);
    // Opened in place: the words, the note, the document, the replies; this document stays.
    await p.click(note(citing.id) + ' a.lnk');
    const card = await p.evaluate((sel) => { const c = document.querySelector(sel + ' .linkCard'); return c && { quote: c.querySelector('.quote')?.textContent, colour: c.querySelector('.quote')?.style.borderLeftColor, text: c.querySelector('.text')?.textContent.trim(), meta: c.querySelector('.lcMeta')?.textContent, go: c.querySelector('.lcGo')?.textContent, open: document.querySelector(sel + ' a.lnk').getAttribute('aria-expanded'), doc: new URLSearchParams(location.search).get('doc') }; }, note(citing.id));
    check(t, card?.quote === 'Where we went' && !!card.colour && card.text === 'the target note' && /Trip notes/.test(card.meta) && /1 reply/.test(card.meta) && card.open === 'true', `opened in place it shows the highlighted words in their colour, the note, its document and its replies (${JSON.stringify(card)})`);
    check(t, card?.doc === from && /Go to it in Trip notes/.test(card?.go || ''), 'this document stays, and the card offers to go to it');
    // The older form, a path that no longer names the document, and a note that was removed.
    const olds = await p.evaluate((sel) => [...document.querySelectorAll(sel + ' > .text a.lnk')].map((a) => [a.textContent, a.classList.contains('gone')]), note(old.id));
    check(t, olds.length === 3 && !olds[0][1] && !olds[1][1] && olds[2][1], `a link written as path#note:id resolves, after its document is renamed too; one to a removed note is marked (${JSON.stringify(olds)})`);
    await p.click(note(old.id) + ' > .text a.lnk:nth-of-type(2)');
    await p.click(note(old.id) + ' > .text a.lnk.gone');
    const oldCards = await p.evaluate((sel) => [...document.querySelectorAll(sel + ' .linkCard')].map((c) => c.querySelector('.quote')?.textContent || c.textContent), note(old.id));
    check(t, oldCards.length === 2 && oldCards[0] === 'Where we went' && /was removed/.test(oldCards[1]), `the renamed one opens the same card; the removed one says so (${JSON.stringify(oldCards)})`);
    // The panel drawn again (another note taken up to edit), what was opened stays open; a second press closes it.
    await p.evaluate((sel) => [...document.querySelectorAll(sel + ' > .meta button')].find((b) => b.textContent === 'edit').click(), note(old.id));
    await until(p, (sel) => document.querySelector(sel + '.replying'), note(old.id));
    check(t, await p.evaluate((sel) => !!document.querySelector(sel + ' .linkCard') && document.querySelector(sel + ' a.lnk').getAttribute('aria-expanded') === 'true', note(citing.id)), 'drawn again, what was opened is still open');
    await p.press('#input', 'Escape');
    await p.click(note(citing.id) + ' a.lnk');
    check(t, await p.evaluate((sel) => !document.querySelector(sel + ' .linkCard') && document.querySelector(sel + ' a.lnk').getAttribute('aria-expanded') === 'false', note(citing.id)), 'pressed again, it closes');
    // Go to it: the other document, at the highlight, the note marked; and the way back, over the page and the notes.
    await p.click(note(citing.id) + ' a.lnk');
    await p.click(note(citing.id) + ' .linkCard .lcGo');
    await until(p, (id) => document.querySelector(`#notes .note.linkedTo[data-id="${id}"]`), target.id);
    const there = await p.evaluate((id) => ({ doc: new URLSearchParams(location.search).get('doc'), mark: document.querySelector(`#panes .pane.active mark[data-note="${id}"]`)?.classList.contains('on'), bar: document.querySelector('#panes .pane.active .wayBar .wayBack')?.textContent, panel: document.querySelector('#notes > .wayBack')?.textContent, panes: document.querySelectorAll('.pane').length }), target.id);
    check(t, there.doc === to && there.mark && there.panes === 1, `"go to it" opens the other document in the same pane, at the highlight (${JSON.stringify(there)})`);
    check(t, /back to top/.test(there.bar || '') && /back to top/.test(there.panel || ''), 'the way back is over the page and first in the notes');
    // The note linked to knows it: "linked from", closed; opened, the same card for each note that links to it.
    const line = await p.evaluate((id) => { const b = document.querySelector(`#notes .note[data-id="${id}"] .backLine`); return b && { text: b.textContent, open: b.getAttribute('aria-expanded'), cards: document.querySelectorAll(`#notes .note[data-id="${id}"] .backLinks .linkCard`).length }; }, target.id);
    check(t, line?.text === '↩ linked from 2 notes' && line.open === 'false' && line.cards === 0, `the note linked to says "linked from 2 notes", closed (${JSON.stringify(line)})`);
    await p.click(note(target.id) + ' .backLine');
    const backs = await p.evaluate((id) => [...document.querySelectorAll(`#notes .note[data-id="${id}"] .backLinks .linkCard`)].map((c) => ({ id: c.dataset.id, from: c.classList.contains('from'), quote: c.querySelector(':scope > .quote')?.textContent || '', text: c.querySelector(':scope > .text')?.textContent.trim().slice(0, 12), meta: c.querySelector(':scope > .lcMeta')?.textContent, go: !!c.querySelector(':scope > .lcGo') })), target.id);
    check(t, backs.length === 2 && backs[0].id === citing.id && backs[1].id === old.id && backs.every((b) => b.from && b.go && /top/.test(b.meta)) && backs[0].quote === 'Some text to read' && backs[0].text === 'compare wher', `opened, each note that links to it is shown in the same card: words, note, document, and a way to it (${JSON.stringify(backs)})`);
    // Over the highlight, the flyout says so in one line; pressed, the notes are at that line.
    await p.click(`#panes .pane.active mark[data-note="${target.id}"]`);
    const fl = await until(p, () => document.querySelector('#flyout:not([hidden]) .mg-fl-links')?.textContent).then((h) => h.jsonValue()).catch(() => '');
    check(t, fl === '↩ 2 links', `over the highlight the flyout says "↩ 2 links" (${fl})`);
    // Back: the place and the note come back, and the way back is used up.
    await p.keyboard.press('Escape');
    await p.click('#panes .pane.active .wayBar .wayBack');
    await until(p, (d) => new URLSearchParams(location.search).get('doc') === d, from);
    const home = await p.evaluate((id) => ({ bar: !!document.querySelector('.wayBar, #notes > .wayBack'), flashed: document.querySelector(`#notes .note[data-id="${id}"]`)?.classList.contains('flash'), on: document.querySelector(`#notes .note[data-id="${id}"]`)?.classList.contains('on') }), citing.id);
    check(t, !home.bar && home.flashed && home.on, `back returns to the document and the note the link was in, and the way back is gone (${JSON.stringify(home)})`);
    // Ctrl-click opens it beside, with nothing to go back from.
    await p.click(note(citing.id) + ' a.lnk', { modifiers: ['Control'] });
    await until(p, () => document.querySelectorAll('.pane').length === 2);
    check(t, await p.evaluate(() => !document.querySelector('.wayBar')), 'Ctrl and a press opens it beside, with nothing to go back from');

    // "link" on a note already written: the picker, and the link at the end of that note, as an edit.
    const q = await page(t);
    await open(q, from);
    await until(q, (sel) => document.querySelector(sel + ' .meta'), note(citing.id));
    await q.evaluate((sel) => [...document.querySelectorAll(sel + ' > .meta button')].find((b) => b.textContent === 'link').click(), note(citing.id));
    await until(q, () => document.querySelector('.mg-picker:not([hidden]) .mg-pk-row'));
    const rows = await q.evaluate(() => ({ groups: [...document.querySelectorAll('.mg-picker .mg-pk-group')].map((g) => g.textContent), targets: [...document.querySelectorAll('.mg-picker .mg-pk-row')].map((r) => r.dataset.target), focus: document.activeElement?.className, colour: getComputedStyle(document.querySelector('.mg-picker')).backgroundColor === getComputedStyle(document.getElementById('input')).backgroundColor }));
    check(t, rows.groups[0] === 'This document' && rows.groups.length >= 2 && rows.targets.includes('ann:' + target.id) && !rows.targets.includes('ann:' + citing.id) && rows.focus === 'mg-pk-find', `"link" on a note opens the picker: this document's annotations first, then the others, never the note itself (${JSON.stringify(rows)})`);
    check(t, rows.colour, 'the picker is in the reader\'s colours');
    await q.keyboard.type('trip target');   // the document's name and the note's words
    await until(q, () => document.querySelectorAll('.mg-picker .mg-pk-row').length === 1);
    await q.keyboard.press('Enter');
    const edited = await until(q, (id) => { const a = [...document.querySelectorAll(`#notes .note[data-id="${id}"] > .text a.lnk`)]; return a.length === 2 && a[1].textContent; }, citing.id).then((h) => h.jsonValue()).catch(() => '');
    await q.waitForTimeout(300);
    const disk = notesOnDisk().find((n) => n.id === citing.id)?.text || '';
    check(t, edited === 'the target note' && disk.endsWith(` with this [the target note](ann:${target.id})`), `the link is added at the end of that note, by the annotation's id (${JSON.stringify(disk)})`);

    // "//" in the note box: the picker over it; a row chosen is written where the "//" was, and writing goes on.
    await q.click('#panes .pane.active mark[data-note]');
    await q.keyboard.press('Escape');
    await q.click('#input');
    await q.keyboard.type('see  too');
    for (let i = 0; i < 4; i++) await q.keyboard.press('ArrowLeft');
    await q.keyboard.type('//');   // in the middle of what is written
    await until(q, () => document.querySelector('.mg-picker:not([hidden]) .mg-pk-find') === document.activeElement);
    const over = await q.evaluate(() => { const b = document.querySelector('.mg-picker').getBoundingClientRect(), c = document.getElementById('composer').getBoundingClientRect(); return b.bottom <= c.top + 1 && b.top >= 0; });
    check(t, over, '"//" in the note box opens the picker over it');
    await q.keyboard.type('trip where');
    await until(q, () => document.querySelectorAll('.mg-picker .mg-pk-row').length === 1);
    await q.click('.mg-picker .mg-pk-row');
    const typed = await q.evaluate(() => ({ v: document.getElementById('input').value, at: document.getElementById('input').selectionStart, focus: document.activeElement?.id, shown: !document.querySelector('.mg-picker').hidden }));
    check(t, typed.v === `see [the target note](ann:${target.id}) too` && typed.focus === 'input' && typed.at === typed.v.length - 4 && !typed.shown, `the row pressed is written where the "//" was, and the cursor is after it (${JSON.stringify(typed)})`);
    // The note box's link button does the same at the cursor; a document, and a web address, from the other tabs.
    await q.fill('#input', 'read ');
    await q.click('#linkBtn');
    await q.click('.mg-picker .mg-pk-tab[data-kind="document"]');
    await q.keyboard.type('Trip notes');
    await until(q, () => document.querySelector('.mg-picker .mg-pk-row')?.dataset.target === 'trips/notes.md');
    await q.keyboard.press('Enter');
    await q.click('#linkBtn');
    await q.click('.mg-picker .mg-pk-tab[data-kind="web"]');
    await q.fill('.mg-picker .mg-pk-address', 'example.org/a');
    await q.keyboard.press('Enter');
    const both = await q.inputValue('#input');
    check(t, both === 'read [Trip notes](trips/notes.md) https://example.org/a ', `the link button: a document, and a web address, from the picker's other tabs (${JSON.stringify(both)})`);
    await q.fill('#input', 'x //');
    await until(q, () => !document.querySelector('.mg-picker').hidden);
    await q.keyboard.press('Escape');
    const esc = await q.evaluate(() => ({ hidden: document.querySelector('.mg-picker').hidden, focus: document.activeElement?.id, v: document.getElementById('input').value }));
    check(t, esc.hidden && esc.focus === 'input' && esc.v === 'x //', `Escape closes the picker and leaves what was written, the cursor back in the note box (${JSON.stringify(esc)})`);

    // Going to look (a computer): the note being written and what it is on are held; the document chosen opens
    // beside; "Link here" in the flyout over a highlight there brings the link back into the note.
    const g = await page(t), mine = 'c-lessons-project/README.md';
    await open(g, mine);
    const words = await selectWords(g), tab = await g.evaluate(() => document.querySelector('#panes .pane .tab.active')?.textContent);
    await g.click('#input');
    await g.keyboard.type('as in //');
    await until(g, () => document.querySelector('.mg-picker:not([hidden]) .mg-pk-look'));
    await g.click('.mg-picker .mg-pk-look');
    await until(g, () => document.body.classList.contains('looking'));
    const held = await g.evaluate(() => ({ bar: document.getElementById('lookBar').textContent, shown: !document.getElementById('lookBar').hidden, find: document.activeElement?.id, context: document.getElementById('context').textContent, v: document.getElementById('input').value }));
    check(t, held.shown && /Picking a link for your note/.test(held.bar) && /Cancel/.test(held.bar) && held.find === 'find', `"Find it in a document…": a bar says a link is being picked, with Cancel, and the search for the document is ready (${JSON.stringify(held)})`);
    check(t, held.v === 'as in //' && held.context.includes(words), `the note being written stays, on the words it was on, now a highlight (${JSON.stringify(held.context)})`);
    await g.keyboard.type('Trip notes');
    await until(g, () => document.querySelector('#found .hit[data-path="trips/notes.md"]'));
    await g.click('#found .hit[data-path="trips/notes.md"]');
    await until(g, (id) => document.querySelectorAll('.pane').length === 2 && document.querySelector(`#panes .pane.active mark[data-note="${id}"], #rightDoc .pane.active mark[data-note="${id}"]`), target.id);
    const beside = await g.evaluate(() => ({ left: document.querySelector('#panes .pane .tab.active')?.textContent || '', here: [...document.querySelectorAll('#notes .note .linkHere')].length }));
    check(t, beside.left === tab && beside.here >= 1, `the document chosen opens beside; the note's own stays; each note there offers "link here" (${JSON.stringify(beside)})`);
    await g.click(`.pane.active mark[data-note="${target.id}"]`);
    const one = await until(g, () => { const f = document.querySelector('#flyout:not([hidden])'); return f && [...f.querySelectorAll('button')].map((b) => b.textContent).join('|'); }).then((h) => h.jsonValue()).catch(() => '');
    check(t, one === 'Link here', `over a highlight there the flyout is one button, "Link here" (${one})`);
    await g.click('#flyout .mg-fl-here');
    await until(g, () => !document.body.classList.contains('looking'));
    const backHome = await g.evaluate(() => ({ v: document.getElementById('input').value, context: document.getElementById('context').textContent, bar: document.getElementById('lookBar').hidden, active: document.querySelector('.pane.active .tab.active')?.textContent || '', focus: document.activeElement?.id, here: document.querySelectorAll('#notes .note .linkHere').length }));
    check(t, backHome.v === `as in [the target note](ann:${target.id}) ` && backHome.context.includes(words) && backHome.bar && backHome.active === tab && backHome.focus === 'input' && backHome.here === 0, `back in the note, with the link in it, on the same words, in its own document (${JSON.stringify(backHome)})`);
    await g.press('#input', 'Control+Enter');
    await until(g, () => !document.getElementById('input').value);
    await g.waitForTimeout(300);
    const saved = notesOnDisk().find((n) => n.text === `as in [the target note](ann:${target.id})`);
    check(t, saved?.doc === mine && saved.quote === words, `saved, it is a note on those words that links to the other document's annotation (${JSON.stringify(saved && { doc: saved.doc, quote: saved.quote })})`);
    // Cancel leaves the note as it was.
    await g.click(`#panes .pane mark[data-note="${saved?.id}"]`);
    await g.keyboard.press('Escape');
    await g.click('#input');
    await g.keyboard.type('kept //');
    await g.click('.mg-picker .mg-pk-look');
    await until(g, () => document.body.classList.contains('looking'));
    await g.click('#lookBar button');
    const cancelled = await g.evaluate(() => ({ v: document.getElementById('input').value, looking: document.body.classList.contains('looking'), bar: document.getElementById('lookBar').hidden }));
    check(t, cancelled.v === 'kept //' && !cancelled.looking && cancelled.bar, `Cancel leaves the note as it was (${JSON.stringify(cancelled)})`);

    // A phone: one document at a time. The card and "linked from" in the notes drawer; following puts the drawer away
    // and leaves the way back; going to look opens the other document under the bar, and "link here" on a note there
    // comes back to the note, the place and the link.
    const m = await page(t, PHONE);
    await open(m, from);
    await m.tap('#mNotes');
    await until(m, (sel) => document.querySelector(sel + ' a.lnk'), note(citing.id));
    await m.tap(note(citing.id) + ' > .text a.lnk');
    const tall = await m.evaluate((sel) => { const c = document.querySelector(sel + ' .linkCard'), go = c?.querySelector('.lcGo'), r = c?.getBoundingClientRect(); return c && { inside: r.left >= 0 && r.right <= innerWidth, go: go.getBoundingClientRect().height, wide: document.documentElement.scrollWidth <= innerWidth }; }, note(citing.id));
    check(t, tall?.inside && tall.go >= 36 && tall.wide, `on a phone the card opens in the notes, inside the screen, its "go to it" large enough to press (${JSON.stringify(tall)})`);
    await m.tap(note(citing.id) + ' .linkCard .lcGo');
    await until(m, (d) => new URLSearchParams(location.search).get('doc') === d, to);
    const mThere = await m.evaluate(() => ({ drawer: document.body.classList.contains('m-right'), bar: document.querySelector('#panes .pane.active .wayBar .wayBack')?.textContent || '', h: document.querySelector('#panes .pane.active .wayBar .wayBack')?.getBoundingClientRect().height }));
    check(t, !mThere.drawer && /back to top/.test(mThere.bar) && mThere.h >= 36, `followed on a phone: the drawer is put away, the document is in front, and the way back is over it (${JSON.stringify(mThere)})`);
    await m.tap('#panes .pane.active .wayBar .wayBack');
    await until(m, (d) => new URLSearchParams(location.search).get('doc') === d, from);
    await m.tap('#panes .pane.active mark[data-note]');
    await m.tap('#input');
    await m.keyboard.type('phone //');
    await until(m, () => document.querySelector('.mg-picker:not([hidden]) .mg-pk-look'));
    const mPick = await m.evaluate(() => { const b = document.querySelector('.mg-picker').getBoundingClientRect(); return { inside: b.left >= 0 && b.right <= innerWidth && b.top >= 0 && b.bottom <= innerHeight, row: document.querySelector('.mg-picker .mg-pk-row')?.getBoundingClientRect().height }; });
    check(t, mPick.inside && mPick.row >= 40, `the picker on a phone is inside the screen, its rows large enough to press (${JSON.stringify(mPick)})`);
    await m.tap('.mg-picker .mg-pk-look');
    await until(m, () => document.body.classList.contains('looking'));
    await m.keyboard.type('Trip notes');
    await until(m, () => document.querySelector('#found .hit[data-path="trips/notes.md"]'));
    await m.tap('#found .hit[data-path="trips/notes.md"]');
    await until(m, (d) => new URLSearchParams(location.search).get('doc') === d, to);
    const under = await m.evaluate(() => { const bar = document.getElementById('lookBar').getBoundingClientRect(), app = document.getElementById('app').getBoundingClientRect(); return { bar: !document.getElementById('lookBar').hidden && bar.top === 0, under: app.top >= bar.bottom - 1 }; });
    check(t, under.bar && under.under, `on a phone the other document opens under the bar (${JSON.stringify(under)})`);
    await m.tap('#mNotes');
    await until(m, (sel) => document.querySelector(sel + ' .linkHere'), note(target.id));
    await m.tap(note(target.id) + ' .linkHere');
    await until(m, (d) => !document.body.classList.contains('looking') && new URLSearchParams(location.search).get('doc') === d, from);
    const mBack = await m.evaluate(() => ({ v: document.getElementById('input').value, context: document.getElementById('context').textContent, drawer: document.body.classList.contains('m-right') }));
    check(t, mBack.v === `phone [the target note](ann:${target.id}) ` && /Annotating/.test(mBack.context) && !mBack.drawer, `"link here" on a note there comes back to the note being written, still on its highlight, with the link (${JSON.stringify(mBack)})`);
  }],

  ['both ways around', async (t) => {
    // What the search to get around moved or took away, checked in both ways of getting around.
    const shown = (p, sel) => p.evaluate((s) => { const e = document.querySelector(s); if (!e || e.closest('[hidden]')) return false; const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden' && r.right > 0 && r.left < innerWidth; }, sel);
    const searching = async (opts) => { const p = await page(t, opts); await p.context().addInitScript(() => { try { localStorage.setItem('view', JSON.stringify({ nav: 'search' })); } catch { /* the test fails on its own */ } }); return p; };
    // The file list, a computer: "/" is the find box, as it is the search with no list.
    const l = await page(t);
    await open(l, 'trips/notes.md');
    await l.click('.md h1');
    await l.keyboard.press('/');
    check(t, await l.evaluate(() => document.activeElement?.id === 'find'), 'with the file list, "/" puts the cursor in its find box');
    // The file list, a phone: "//" in the note box, then "Documents" in the picker that opens over it.
    const m = await page(t, PHONE);
    await open(m, 'trips/notes.md');
    await m.tap('#input');
    await m.keyboard.type('see //');
    await until(m, () => document.querySelector('.mg-picker:not([hidden]) .mg-pk-tab[data-kind="document"]'));
    await m.tap('.mg-picker .mg-pk-tab[data-kind="document"]');
    await m.keyboard.type('Trip notes');
    await until(m, () => document.querySelector('.mg-picker .mg-pk-row[data-target="trips/notes.md"]'));   // after this document's headings
    await m.tap('.mg-picker .mg-pk-row[data-target="trips/notes.md"]');
    check(t, (await m.inputValue('#input')) === 'see [Trip notes](trips/notes.md) ', 'with the file list on a phone, "//" opens the link picker, and a document found in it is written into the note (the picker, since 10 November 2026)');
    // The search, a computer: making a tag, the bar to name it stays while things on the page are picked.
    const s = await searching();
    await open(s, 'trips/pictures/');
    await until(s, () => document.querySelector('.thumb[data-path]'));
    await s.click('.tabs .seekB');
    await s.evaluate(() => document.getElementById('groupBtn').click());   // behind the list's one "+" since 12 November 2026
    await s.mouse.click(12, 780);   // outside the search, which is larger since 21 November 2026
    await until(s, () => document.querySelector('.thumb[data-path] .pickBtn'));
    await s.click('.thumb[data-path] .pickBtn');
    check(t, await shown(s, '#pickBar') && /1 picked/.test(await s.evaluate(() => document.querySelector('#pickBar span').textContent)), 'with the search, the bar to name a tag stays over the page while things on it are picked');
    await s.evaluate(() => [...document.querySelectorAll('#pickBar button')].find((b) => b.textContent === 'cancel').click());
    // Files dragged over the reader open the search, which takes them (the sidebar would, with the list).
    const took = await s.evaluate(() => {
      const dt = new DataTransfer();
      dt.items.add(new File(['# Dropped\n\nText.\n'], 'dropped-on-search.md', { type: 'text/markdown' }));
      document.body.dispatchEvent(new DragEvent('dragenter', { dataTransfer: dt, bubbles: true }));
      const seek = document.getElementById('seek'), drop = new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true });
      if (seek.hidden) return false;
      seek.dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, bubbles: true, cancelable: true }));
      seek.dispatchEvent(drop);
      return drop.defaultPrevented;
    });
    // The dialog first (12 November 2026), listing what was dropped; pressed, it is added.
    await until(s, () => !document.getElementById('gate').hidden && document.querySelectorAll('#gate .upFile').length === 1);
    const asked = !existsSync(join(ws, 'inbox', 'dropped-on-search.md'));
    await s.evaluate(() => document.querySelector('#gate button.main').click());
    let there = false;
    for (let i = 0; i < 30 && !there; i++) { await s.waitForTimeout(100); there = existsSync(join(ws, 'inbox', 'dropped-on-search.md')); }
    check(t, took && asked && there, 'with the search, files dragged over the reader open it, and dropped there they are listed in the dialog and added from it');
    // A note's link to a folder with no front page: its page (with the list, it is shown in the list instead).
    await api('/api/notes', 'POST', { doc: 'trips/notes.md', text: 'Pictures: [the trip](trips/pictures/)' });
    await open(s, 'trips/notes.md');
    await until(s, () => [...document.querySelectorAll('#notes .note a')].some((a) => a.textContent === 'the trip'));
    await s.evaluate(() => [...document.querySelectorAll('#notes .note a')].find((a) => a.textContent === 'the trip').click());
    await until(s, () => document.querySelector('.pane.active .tab.active')?.title === 'trips/pictures/').catch(() => {});
    check(t, (await s.evaluate(() => document.querySelector('.pane.active .tab.active')?.title)) === 'trips/pictures/', 'with the search, a note\'s link to a folder opens the folder\'s page');
    // The player's queue, "save as a tag…", with the search closed: the bar to name it comes out over the page.
    await open(s, 'media/quiet.wav');
    // Shuffle on, with nothing queued, queues every track (its switch is in the shuffle button's flyout since 12 November 2026).
    await until(s, () => document.querySelector('.pane .player .pl-shuf'));
    await s.evaluate(() => document.querySelector('.pane .player .pl-shuf').click());
    await until(s, () => !document.getElementById('queueFly').hidden);
    await s.evaluate(() => [...document.querySelectorAll('#queueFly .seg button')].find((b) => b.textContent === 'On').click());
    await until(s, () => [...document.querySelectorAll('.pane .player .qlink')].some((b) => b.textContent.startsWith('save as a tag')));
    await s.evaluate(() => [...document.querySelectorAll('.pane .player .qlink')].find((b) => b.textContent.startsWith('save as a tag')).click());
    check(t, await shown(s, '#pickBar') && await s.evaluate(() => !!document.activeElement?.closest('#pickBar')), 'with the search closed, the queue\'s "save as a tag…" brings out the bar to name it');
    await s.evaluate(() => [...document.querySelectorAll('#pickBar button')].find((b) => b.textContent === 'cancel').click());
    // A phone's lightbox: with no list, its button for it is the search.
    const q = await searching(PHONE);
    await open(q, 'trips/pictures/photo-1.png');
    await until(q, () => document.querySelector('.viewer.lb .lbFiles'));
    // TAATAP's word (the top right of every page) is put away over a picture full screen: it lay over this button on a phone.
    check(t, await q.evaluate(() => { const b = document.querySelector('.viewer.lb .lbFiles'), r = b.getBoundingClientRect(), e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!e && (e === b || b.contains(e)) && getComputedStyle(document.getElementById('taatap')).display === 'none'; }), 'a phone\'s lightbox: nothing lies over its buttons (TAATAP\'s word is put away there)');
    await q.tap('.viewer.lb .lbFiles');
    check(t, (await q.evaluate(() => document.querySelector('.viewer.lb .lbFiles').getAttribute('aria-label'))) === 'Search' && await shown(q, '#seek'), 'with the search, a phone\'s lightbox has the search where the list was, and it opens');
  }],

  // Greyscale, light or dark, draws the whole reader without colour (21 November 2026, asked: "Full filter over
  // everything"); and the frame (the tabs, the list, the search) takes a theme of its own ("outer theme of the nav").
  ['greyscale over everything, and the frame', async (t) => {
    const p = await page(t);
    await open(p, 'c-lessons-project/README.md');
    await until(p, () => document.querySelector('.pane .md h1'));
    const before = await p.evaluate(() => { const d = document.getElementById('dial') || document.body; return document.querySelector('.pane .tabs').getBoundingClientRect().top; });
    const grey = await p.evaluate(async () => {
      const out = {};
      for (const th of ['greyscale', 'greyscale-dark', 'dim']) { const s = document.getElementById('theme'); s.value = th; s.dispatchEvent(new Event('change')); out[th] = getComputedStyle(document.documentElement).filter; }
      // Greyscale on one pane only: that pane alone is filtered.
      const m = document.getElementById('themeMode'); m.value = 'each'; m.dispatchEvent(new Event('change'));
      const mid = document.getElementById('themeMiddle'); mid.value = 'greyscale'; mid.dispatchEvent(new Event('change'));
      const f = (id) => getComputedStyle(document.getElementById(id)).filter;
      out.one = { root: getComputedStyle(document.documentElement).filter, work: f('work'), side: f('side') };
      mid.value = ''; mid.dispatchEvent(new Event('change')); m.value = 'one'; m.dispatchEvent(new Event('change'));
      return out;
    });
    const after = await p.evaluate(() => document.querySelector('.pane .tabs').getBoundingClientRect().top);
    check(t, grey.greyscale === 'grayscale(1)' && grey['greyscale-dark'] === 'grayscale(1)' && grey.dim === 'none' && after === before, `Greyscale and Greyscale dark filter the whole reader, nothing moved; another theme does not (${JSON.stringify(grey)})`);
    check(t, grey.one.root === 'none' && grey.one.work === 'grayscale(1)' && grey.one.side === 'none', `Greyscale on the middle pane alone: that pane is filtered, and nothing else (${JSON.stringify(grey.one)})`);
    const frame = await p.evaluate(() => {
      const t = document.getElementById('theme'); t.value = 'snow'; t.dispatchEvent(new Event('change'));
      const f = document.getElementById('themeFrame'); f.value = 'slate'; f.dispatchEvent(new Event('change'));
      const bg = (e) => getComputedStyle(e).backgroundColor, tabs = document.querySelector('.pane > .tabs');
      return { shown: !f.hidden, label: f.options[f.selectedIndex].text, tabs: tabs.dataset.theme, side: document.getElementById('side').dataset.theme, tabsBg: bg(tabs), page: bg(document.querySelector('.pane .body')) || '', kept: localStorage.getItem('themeFrame') };
    });
    check(t, frame.shown && frame.label === 'Frame: Slate' && frame.tabs === 'slate' && frame.side === 'slate' && frame.tabsBg === 'rgb(38, 48, 64)' && /slate/.test(frame.kept || ''), `"Frame: Slate" over Snow: the tabs and the list in Slate, kept on this device (${JSON.stringify(frame)})`);
    await p.reload();
    await until(p, () => document.querySelector('.pane .md h1'));
    const again = await p.evaluate(() => ({ tabs: document.querySelector('.pane > .tabs')?.dataset.theme, root: document.documentElement.dataset.theme }));
    await p.evaluate(() => { const f = document.getElementById('themeFrame'); f.value = ''; f.dispatchEvent(new Event('change')); const t = document.getElementById('theme'); t.value = 'plain'; t.dispatchEvent(new Event('change')); });
    const off = await p.evaluate(() => ({ tabs: document.querySelector('.pane > .tabs').dataset.theme ?? null, side: document.getElementById('side').dataset.theme ?? null }));
    check(t, again.tabs === 'slate' && again.root === 'snow' && off.tabs === null && off.side === null, `after a reload the frame is still Slate; set to "same", it follows its pane again (${JSON.stringify({ again, off })})`);
  }],

  ['code follows the text size', async (t) => {
    // 1 December 2026, asked: "when user uses ctrl + or - zoom … the code blocks in markdown dont change size - they
    // should change size proportional to the regular markdown text". Ctrl + and − are the reader's text size (zoomKey):
    // a code block was 14px whatever it was; it follows the text now, the same at the usual size as before.
    const p = await page(t);
    await open(p, 'discrete-math/lessons/4-relations.md');
    await until(p, () => document.querySelector('.pane.active .md pre code') && document.querySelector('.pane.active .md p'));
    const sizes = () => p.evaluate(() => { const px = (sel) => parseFloat(getComputedStyle(document.querySelector('.pane.active .md ' + sel)).fontSize); return { text: px('p'), code: px('pre code'), inline: document.querySelector('.pane.active .md p code') ? px('p code') : null }; });
    const at18 = await sizes();
    await p.click('.pane.active .md p');
    for (let i = 0; i < 4; i++) await p.keyboard.press('Control+Equal');
    await until(p, (was) => parseFloat(getComputedStyle(document.querySelector('.pane.active .md p')).fontSize) > was, at18.text);
    const bigger = await sizes();
    for (let i = 0; i < 8; i++) await p.keyboard.press('Control+Minus');
    await until(p, (was) => parseFloat(getComputedStyle(document.querySelector('.pane.active .md p')).fontSize) < was, at18.text);
    const smaller = await sizes();
    const ratio = (x) => x.code / x.text;
    const same = (a, b) => Math.abs(ratio(a) - ratio(b)) < 0.01;
    check(t, Math.abs(at18.code - 12) < 0.5, `at the usual size a code block's text is as before, about 12px (${at18.text}px text, ${at18.code}px code)`);
    check(t, bigger.code > at18.code && smaller.code < at18.code && same(at18, bigger) && same(at18, smaller), `Ctrl + and Ctrl − make a code block larger and smaller with the text, in proportion (${[at18, bigger, smaller].map((x) => `${x.text}→${x.code.toFixed(1)}`).join(', ')})`);
  }],
  ['inbox: #fav and locks', async (t) => {
    // 1 December 2026, asked. (1) "Every added file automatically gets saved under #fav? That's false": #fav pressed on
    // the inbox's page put the inbox folder under #fav, so every file added there carried it; that page is not offered to
    // #fav now, and a #fav holding the inbox folder has it taken out once, said. (2) "If items are in a locked tag, they
    // shouldnt show in the inbox": one card for the lock instead, open or shut. (3) Organize says on hover which folder
    // an inherited tag comes from.
    const salt = Buffer.from('saltsaltsaltsalt').toString('base64'), hash = pbkdf2Sync('open sesame', Buffer.from(salt, 'base64'), 100000, 32, 'sha256').toString('base64');
    await fetch(base + '/api/upload?path=' + encodeURIComponent('inbox/plain new.md'), { method: 'POST', body: '# Plain new\n\nNothing locks it.\n' });
    await fetch(base + '/api/upload?path=' + encodeURIComponent('inbox/hushed new.md'), { method: 'POST', body: '# Hushed new\n\nA locked tag holds it.\n' });
    const c0 = await api('/api/config');
    const keepTags = (c0.tags || []).filter((g) => !['fav', 'inboxlocked'].includes(g.tag));
    await api('/api/config', 'PUT', { base: c0.rev, tags: [...keepTags, { tag: 'fav', ts: 1, items: [{ label: 'Inbox', target: 'inbox/', ts: 1 }, { label: 'Attack', target: 'attack.md', ts: 1 }] }, { tag: 'inboxlocked', ts: 1, items: [{ label: 'hushed', target: 'inbox/hushed%20new.md', ts: 1 }] }] });
    await api('/api/config', 'PUT', { tagLocks: { ...(c0.tagLocks || {}), inboxlocked: { salt, hash } } });
    await api('/api/lock', 'POST', {});
    const p = await page(t);
    await open(p, 'inbox/');
    const fav = async () => (await api('/api/config')).tags.find((g) => g.tag === 'fav');
    let f;
    for (let i = 0; i < 40; i++) { f = await fav(); if (f && !f.items.some((x) => x.target === 'inbox/')) break; await p.waitForTimeout(150); }
    const said = await p.evaluate(() => document.body.textContent.includes('The inbox folder was under #fav'));
    check(t, f && !f.items.some((x) => x.target === 'inbox/') && f.items.some((x) => x.target === 'attack.md') && said, `#fav holding the inbox folder: that one item taken out, the rest kept, and said (${JSON.stringify(f?.items.map((x) => x.target))}, said ${said})`);
    const btn = await p.evaluate(() => ({ disabled: document.getElementById('favBtn').disabled, title: document.getElementById('favBtn').title }));
    check(t, btn.disabled, `on the inbox's page #fav offers nothing to put under it (${btn.title})`);
    // The inbox's page: the lock's card, not the file it holds; the plain file as a card.
    const look = () => p.evaluate(() => ({ lock: [...document.querySelectorAll('.pane.active .lockCard')].map((c) => c.dataset.lock + ': ' + c.textContent), hushed: [...document.querySelectorAll('.pane.active [data-path]')].some((e) => /hushed new/.test(e.dataset.path)), plain: [...document.querySelectorAll('.pane.active [data-path]')].some((e) => /plain new/.test(e.dataset.path)) }));
    await until(p, () => [...document.querySelectorAll('.pane.active [data-path]')].some((e) => /plain new/.test(e.dataset.path)));
    const shut = await look();
    // (A device that never opened the lock has nothing of it: no card, and nothing named.)
    check(t, !shut.hushed && shut.plain && !shut.lock.length, `shut, never opened here: the file under the locked tag is not on the inbox's page, nor its card (${JSON.stringify(shut)})`);
    await open(p, 'tag:inboxlocked/');
    await until(p, () => document.querySelector('.pane.active .lockbox input[type=password]'));
    await p.fill('.pane.active .lockbox input[type=password]', 'open sesame');
    await p.click('.pane.active .lockbox button.main');
    await until(p, () => !document.querySelector('.pane.active .lockbox') && [...document.querySelectorAll('.pane.active [data-path], .pane.active tr')].some((e) => /hushed new|Hushed new/.test((e.dataset.path || '') + e.textContent)), undefined, 10000);
    await p.evaluate(() => document.querySelector('#tree summary[data-path="inbox/"]')?.click());
    await until(p, () => new URLSearchParams(location.search).get('doc') === 'inbox/' || document.querySelector('.pane.active h1')?.textContent === 'Inbox');
    await until(p, () => document.querySelector('.pane.active .lockCard'));
    const open1 = await look();
    check(t, !open1.hushed && open1.plain && open1.lock.length === 1 && /inboxlocked/.test(open1.lock[0]) && /open here/.test(open1.lock[0]), `open on this device: the inbox's page shows the lock's one card, still not the file it holds (${JSON.stringify(open1)})`);
    await p.click('.pane.active .lockCard');
    await until(p, () => [...document.querySelectorAll('.pane.active [data-path], .pane.active tr')].some((e) => /hushed new|Hushed new/.test((e.dataset.path || '') + e.textContent)) && /inboxlocked/.test(document.querySelector('.pane.active h1')?.textContent || ''));
    check(t, true, '  pressed, the card opens the tag, where the file is');
    // Locked again on this device: the card stays, saying so; the file still not shown.
    await p.evaluate(() => [...document.querySelectorAll('.pane.active button')].find((b) => /lock now/i.test(b.textContent))?.click());
    await open(p, 'inbox/');
    await until(p, () => document.querySelector('.pane.active .lockCard') && [...document.querySelectorAll('.pane.active [data-path]')].some((e) => /plain new/.test(e.dataset.path)));
    const shut2 = await look();
    check(t, !shut2.hushed && shut2.lock.length === 1 && /its password opens it/.test(shut2.lock[0]), `opened once and shut again: the card says it is locked, and names nothing it holds (${JSON.stringify(shut2)})`);
    // (3) Organize: a tag that comes through a folder says which folder on hover.
    const c2 = await api('/api/config');
    await api('/api/config', 'PUT', { base: c2.rev, tags: [...(c2.tags || []).filter((g) => g.tag !== 'viafolder'), { tag: 'viafolder', ts: 1, items: [{ label: 'trips', target: 'trips/', ts: 1 }] }] });
    await p.reload();
    await until(p, () => document.querySelector('#tree .file, #tree summary'));
    await open(p, 'trips/');
    await until(p, () => document.querySelector('.pane.active [data-path="trips/notes.md"]'), null, 15000);
    await p.click('.pane.active [data-path="trips/notes.md"]', { button: 'right' });
    await until(p, () => !document.getElementById('itemMenu').hidden);
    await p.evaluate(() => [...document.querySelectorAll('#itemMenu button')].find((b) => b.textContent === 'Edit in Organize…')?.click());
    const opened = await until(p, () => document.querySelector('#organize .orgSide:not([hidden])')?.dataset.path === 'trips/notes.md', null, 15000).then(() => true, () => false);
    const hover = opened ? await until(p, () => [...document.querySelectorAll('#organize .orgSide .orgTag.folder')].find((x) => /viafolder/.test(x.textContent))?.title, null, 10000).then((h) => h.jsonValue(), () => '') : 'Organize not opened at the file';
    check(t, /trips\//.test(hover), `in Organize, a tag carried through a folder names the folder on hover ("${hover}")`);
    await p.evaluate(() => document.querySelector('#organize .orgClose')?.click());
    await api('/api/unlock', 'POST', { target: '#inboxlocked', password: 'open sesame' });
    const c1 = await api('/api/config');
    const tl = { ...(c1.tagLocks || {}) }; delete tl.inboxlocked;
    await api('/api/config', 'PUT', { tagLocks: tl });
    // The tags as this check found them (later checks read them: their order, #fav), and the device's repair forgotten.
    const c3 = await api('/api/config');
    await api('/api/config', 'PUT', { base: c3.rev, tags: [...(c3.tags || []).filter((g) => !['inboxlocked', 'viafolder', 'fav'].includes(g.tag)), ...(c0.tags || []).filter((g) => g.tag === 'fav')] });
  }],
  ['picture reel and locks', async (t) => {
    // 1 December 2026, asked: "Items under locked folders shouldnt show in the photo gallery lightbox reels either". A
    // picture's reel (its folder's pictures) leaves out what a lock holds, open or shut; one behind a lock steps only
    // through its lock's own.
    const salt = Buffer.from('saltsaltsaltsalt').toString('base64'), hash = pbkdf2Sync('open sesame', Buffer.from(salt, 'base64'), 100000, 32, 'sha256').toString('base64');
    for (const n of ['a', 'b', 'c', 'd']) await fetch(base + '/api/upload?path=' + encodeURIComponent(`reel lock/${n}.png`), { method: 'POST', body: Buffer.from(PNG, 'base64') });
    const c0 = await api('/api/config');
    await api('/api/config', 'PUT', { base: c0.rev, tags: [...(c0.tags || []).filter((g) => g.tag !== 'reellocked'), { tag: 'reellocked', ts: 1, items: [{ label: 'b', target: 'reel%20lock/b.png', ts: 1 }, { label: 'd', target: 'reel%20lock/d.png', ts: 1 }] }] });
    await api('/api/config', 'PUT', { tagLocks: { ...(c0.tagLocks || {}), reellocked: { salt, hash } } });
    await api('/api/lock', 'POST', {});
    const reel = (p) => p.evaluate(() => ({ reel: [...document.querySelectorAll('.pane.active .reel .thumb')].map((x) => x.dataset.path.split('/').pop()), n: document.querySelector('.pane.active .viewer .viewbar small')?.textContent || '' }));
    const p = await page(t);
    await open(p, 'reel lock/a.png');
    await until(p, () => document.querySelector('.pane.active .reel .thumb'));
    const shut = await reel(p);
    check(t, shut.reel.join() === 'a.png,c.png', `shut: the reel has only what no lock holds (${JSON.stringify(shut)})`);
    await open(p, 'tag:reellocked/');
    await until(p, () => document.querySelector('.pane.active .lockbox input[type=password]'));
    await p.fill('.pane.active .lockbox input[type=password]', 'open sesame');
    await p.click('.pane.active .lockbox button.main');
    await until(p, () => !document.querySelector('.pane.active .lockbox') && [...document.querySelectorAll('.pane.active [data-path], .pane.active tr')].some((e) => /b\.png/.test((e.dataset.path || '') + e.textContent)), undefined, 10000);
    // Opened from inside the tag (no reload: what is open lives in this page): its own pictures only.
    await p.click('.pane.active [data-path="reel lock/b.png"]');
    await until(p, () => document.querySelector('.pane.active .reel .thumb[data-path$="b.png"].cur'));
    const inside = await reel(p);
    check(t, inside.reel.join() === 'b.png,d.png' && /of 2/.test(inside.n), `a picture behind the lock steps only through its lock's own (${JSON.stringify(inside)})`);
    // Still open here, a picture of the same folder behind no lock: the locked ones are not in its reel.
    // The folder's page from the file list, in the same page.
    for (let i = 0; i < 3; i++) await p.evaluate(() => { for (const d of document.querySelectorAll('#tree details:not([open])')) d.open = true; });
    await until(p, () => document.querySelector('#tree summary[data-path="reel lock/"]'));
    await p.evaluate(() => document.querySelector('#tree summary[data-path="reel lock/"]').click());
    await until(p, () => document.querySelector('.pane.active [data-path="reel lock/a.png"]'), undefined, 10000);
    await p.evaluate(() => [...document.querySelectorAll('.pane.active [data-path]')].find((e) => e.dataset.path === 'reel lock/a.png')?.click());
    await until(p, () => document.querySelector('.pane.active .reel .thumb[data-path$="a.png"].cur'));
    const open1 = await reel(p);
    check(t, open1.reel.join() === 'a.png,c.png' && /of 2/.test(open1.n), `open on this device: not in the reel of a picture behind no lock (${JSON.stringify(open1)})`);
    await api('/api/unlock', 'POST', { target: '#reellocked', password: 'open sesame' });
    const c1 = await api('/api/config');
    const tl = { ...(c1.tagLocks || {}) }; delete tl.reellocked;
    await api('/api/config', 'PUT', { tagLocks: tl });
    const c2 = await api('/api/config');
    await api('/api/config', 'PUT', { base: c2.rev, tags: (c2.tags || []).filter((g) => g.tag !== 'reellocked') });
    for (const n of ['a', 'b', 'c', 'd']) await fetch(base + '/api/file?path=' + encodeURIComponent(`reel lock/${n}.png`), { method: 'DELETE' });
  }],
  ['reading comfort', async (t) => {
    // The themes for reading comfort (29 October 2026; REVIEW.md 97): in the menu, and each meets EVALUATION.md's bars.
    const p = await page(t);
    await open(p, 'c-lessons-project/README.md');
    await until(p, () => document.querySelector('.pane .md h1'));
    const themes = await p.evaluate(() => [...document.querySelectorAll('#theme optgroup[label="For reading comfort"] option, #theme optgroup[label="More"] option')].map((o) => o.value));
    check(t, themes.join() === 'quiet,cream,rosetint,dim,greyscale,greyscale-dark,sepia,sage,snow,slate,dusk,black,yellow', `the themes for reading comfort and the more of 21 November 2026 are in the menu, High contrast now a switch over any of them (${themes})`);
    const ratios = await p.evaluate((list) => {
      const probe = document.createElement('span'); document.body.append(probe);
      const rgb = (css) => { probe.style.color = ''; probe.style.color = css; return getComputedStyle(probe).color.match(/[\d.]+/g).map(Number).slice(0, 3); };
      const lum = ([r, g, b]) => { const f = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
      const ratio = (a, b) => { const x = lum(rgb(a)), y = lum(rgb(b)); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
      const out = {};
      for (const th of [...list, 'plain', 'eva']) {
        document.documentElement.dataset.theme = th;
        const v = (n) => `var(--${n})`, cs = getComputedStyle(document.documentElement);
        out[th] = { ink: ratio(v('ink'), v('paper')), muted: Math.min(ratio(v('muted'), v('paper')), ratio(v('muted'), v('shade'))), accent: ratio(v('accent'), v('paper')),
          comment: ratio(v('c-com'), v('shade')), edge: ratio(v('field-edge'), v('paper')), ok: ratio(v('ok'), v('paper')), bad: ratio(v('bad'), v('paper')),
          tokens: ['--ok', '--warn', '--wait', '--bad'].map((n) => cs.getPropertyValue(n).trim()).join(' ') };
      }
      probe.remove();
      return out;
    }, themes);
    const short = Object.entries(ratios).filter(([th]) => themes.includes(th)).flatMap(([th, r]) => [['ink', 7], ['muted', 4.5], ['accent', 4.5], ['comment', 4.5], ['edge', 3], ['ok', 3], ['bad', 4.5]].filter(([k, n]) => r[k] < n).map(([k]) => `${th} ${k} ${r[k].toFixed(1)}`));
    check(t, !short.length, `each meets the bars: text 7, secondary text, links, code comments and wrong 4.5, field edges and marks 3${short.length ? ' (short: ' + short.join(', ') + ')' : ''}`);
    check(t, ratios.plain.tokens === '#3f8f4f #e2a400 #b9770e #c0392b' && ratios.eva.tokens === ratios.plain.tokens, `the themes from before keep the colours they had (${ratios.plain.tokens})`);
    // Sizes (REVIEW.md 93): no text under 12 px, no control under 24 px (links in running text, a document's or a note's, apart: WCAG 2.5.8's inline exception).
    const sizes = (q) => q.evaluate(() => {
      const vis = (e) => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth && !e.closest('[hidden], [aria-hidden="true"], svg'); };
      let small = 9999;
      for (const n of document.querySelectorAll('body *')) if (vis(n) && [...n.childNodes].some((c) => c.nodeType === 3 && c.data.trim())) small = Math.min(small, parseFloat(getComputedStyle(n).fontSize));
      const tiny = [...document.querySelectorAll('button, a[href], input, select, textarea, [role="button"], summary')].filter((e) => vis(e) && !(e.tagName === 'A' && e.closest('.md p, .md li, .note .text')))
        .filter((e) => { const r = e.getBoundingClientRect(); return Math.min(r.width, r.height) < 23.5; }).map((e) => (e.title || e.textContent || e.tagName).trim().slice(0, 24));
      return { small, tiny };
    });
    let s = await sizes(p);
    check(t, s.small >= 12 && !s.tiny.length, `on a computer: text 12 px or more (smallest ${s.small}), no control under 24 px${s.tiny.length ? ' (' + s.tiny.join(' | ') + ')' : ''}`);
    const m = await page(t, PHONE);
    await open(m, 'c-lessons-project/README.md');
    await until(m, () => document.querySelector('.pane .md h1'));
    s = await sizes(m);
    const floor = await m.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--fs-xs').trim());
    check(t, s.small >= 12 && floor === '13px' && !s.tiny.length, `on a phone: the smallest text's size is 13 px (${floor}), none under 12 (smallest ${s.small}), no control under 24 px${s.tiny.length ? ' (' + s.tiny.join(' | ') + ')' : ''}`);
    // Keyboard (REVIEW.md 91): from the top, Tab and Enter to the text; Tab, Tab and Enter to the note box (it was 52 Tabs).
    const k = await page(t);
    await open(k, 'c-lessons-project/README.md');
    await until(k, () => document.querySelector('.pane .md h1'));
    await k.keyboard.press('Tab');
    const first = await k.evaluate(() => document.activeElement?.id);
    await k.keyboard.press('Enter');
    const text = await k.evaluate(() => !!document.activeElement?.closest('.pane'));
    await k.reload();
    await until(k, () => document.querySelector('.pane .md h1'));
    await k.keyboard.press('Tab'); await k.keyboard.press('Tab'); await k.keyboard.press('Enter');
    check(t, first === 'skipText' && text && await k.evaluate(() => document.activeElement?.id === 'input'), `the first Tab is "Skip to the text" (${first}), which goes to the text; the second, "Skip to the note box", goes there`);
  }],

  ['high contrast over any theme', async (t) => {
    // High contrast is a switch in the settings over whichever theme is chosen (1 November 2026), no longer a theme of
    // its own: on, every theme's colours meet its bars (applyContrast in app.js); off, the theme's own come back; a pane
    // with a theme of its own is done too; it is kept over a reload; whoever had the old theme gets Plain with it on.
    const p = await page(t);
    await open(p, 'c-lessons-project/README.md');
    await until(p, () => document.querySelector('.pane .md h1'));
    const menus = await p.evaluate(() => ({ pressed: document.getElementById('contrastToggle')?.getAttribute('aria-pressed'), old: ['theme', 'themeSide', 'themeMiddle', 'themeRight'].filter((id) => [...document.getElementById(id).options].some((o) => o.value === 'contrast')) }));
    check(t, menus.pressed === 'false' && !menus.old.length, `"high contrast" is a switch in the settings, off at first, and no theme menu has the old theme (${JSON.stringify(menus)})`);
    const before = await p.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--ink').trim());
    await p.evaluate(() => document.getElementById('contrastToggle').click());
    const measure = (scope) => p.evaluate((scope) => {
      const host = scope ? document.getElementById(scope) : document.body, probe = document.createElement('span'); host.append(probe);
      const rgba = (css) => { probe.style.color = ''; probe.style.color = css; const s = getComputedStyle(probe).color, n = s.match(/[\d.]+/g).map(Number); return /^color\(srgb/.test(s) ? [n[0] * 255, n[1] * 255, n[2] * 255, n[3] ?? 1] : [n[0], n[1], n[2], n[3] ?? 1]; };
      const lum = ([r, g, b]) => { const f = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
      const ratio = (a, b) => { const x = lum(rgba(`var(--${a})`)), y = lum(rgba(`var(--${b})`)); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
      const shade = rgba('var(--shade)')[3] === 1;
      const r = { ink: ratio('ink', 'paper'), muted: Math.min(ratio('muted', 'paper'), shade ? ratio('muted', 'shade') : 99), accent: ratio('accent', 'paper'), comment: Math.min(ratio('c-com', 'paper'), shade ? ratio('c-com', 'shade') : 99),
        bad: ratio('bad', 'paper'), edge: ratio('field-edge', 'paper'), pressed: ratio('press-ink', 'press') };
      probe.remove();
      return r;
    }, scope);
    const theme = (v) => p.evaluate((x) => { const s = document.getElementById('theme'); s.value = x; s.dispatchEvent(new Event('change')); }, v);
    const bars = (th, r) => [['ink', th === 'sun-sound' || th === 'custom' ? 7 : 18], ['muted', 7], ['accent', 7], ['comment', 7], ['bad', 7], ['edge', 4.5], ['pressed', 7]].filter(([k, n]) => r[k] < n).map(([k]) => `${th} ${k} ${r[k].toFixed(1)}`);
    const short = [];
    for (const th of await p.evaluate(() => [...document.getElementById('theme').options].map((o) => o.value))) { await theme(th); short.push(...bars(th, await measure())); }
    check(t, !short.length, `on, every theme meets the bars: text 18 (Sun Sound and Your colour, whose moving paper is kept, 7), secondary text, links, code comments, wrong and a pressed button's text 7, field edges 4.5${short.length ? ' (short: ' + short.join(', ') + ')' : ''}`);
    await theme('plain');
    const aids = await p.evaluate(() => { const a = document.querySelector('.pane .md a'); return { on: document.documentElement.dataset.contrast, link: a ? getComputedStyle(a).textDecorationLine : 'underline' }; });
    check(t, aids.on === 'high' && aids.link === 'underline', `and links are underlined (${JSON.stringify(aids)})`);
    // A pane with a theme of its own: its colours are pushed apart too.
    await p.evaluate(() => { const mode = document.getElementById('themeMode'); mode.value = 'each'; mode.dispatchEvent(new Event('change')); const s = document.getElementById('themeRight'); s.value = 'dim'; s.dispatchEvent(new Event('change')); });
    const right = await measure('right');
    check(t, !bars('dim (right pane)', right).length, `a pane with a theme of its own (Dim on the right) meets them too (ink ${right.ink.toFixed(1)}, muted ${right.muted.toFixed(1)})`);
    await p.evaluate(() => { const s = document.getElementById('themeRight'); s.value = ''; s.dispatchEvent(new Event('change')); const mode = document.getElementById('themeMode'); mode.value = 'one'; mode.dispatchEvent(new Event('change')); });
    await p.reload();
    await until(p, () => document.querySelector('.pane .md h1'));
    const kept = await p.evaluate(() => ({ on: document.documentElement.dataset.contrast, pressed: document.getElementById('contrastToggle').getAttribute('aria-pressed'), theme: document.documentElement.dataset.theme }));
    check(t, kept.on === 'high' && kept.pressed === 'true' && kept.theme === 'plain', `kept over a reload, with the theme (${JSON.stringify(kept)})`);
    await p.evaluate(() => document.getElementById('contrastToggle').click());
    const after = await p.evaluate(() => ({ ink: getComputedStyle(document.documentElement).getPropertyValue('--ink').trim(), on: document.documentElement.dataset.contrast }));
    check(t, after.on === 'normal' && after.ink === before, `off, the theme's own colours come back (${after.ink}, was ${before})`);
    // Whoever had the old "High contrast" theme: Plain with the switch on, and kept so.
    const o = await page(t);
    await o.addInitScript(() => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('theme', JSON.stringify('contrast')); } });
    await open(o, 'c-lessons-project/README.md');
    await until(o, () => document.querySelector('.pane .md h1'));
    const moved = await o.evaluate(() => ({ theme: document.documentElement.dataset.theme, on: document.documentElement.dataset.contrast, kept: [localStorage.getItem('theme'), localStorage.getItem('contrast')] }));
    check(t, moved.theme === 'plain' && moved.on === 'high' && moved.kept.join() === '"plain",true', `the old High contrast theme becomes Plain with the switch on (${JSON.stringify(moved)})`);
    await o.evaluate(() => document.getElementById('contrastToggle').click());   // and the hub's look left without it, for the checks after this one
    await o.waitForTimeout(1600);
    const look = (await api('/api/config')).look || {};
    if (look.contrast) await api('/api/config', 'PUT', { look: { ...look, contrast: false } });
  }],
  ['soft edges', async (t) => {
    // "soft edges" in the settings (9 October 2026; gone over on 14 November 2026 for what had been added since): a
    // thing that floats has the round edge and no shadow, an icon button's pressed block is round, and on a phone a
    // sheet from the foot is round at the top only, with no outline of stitches around it.
    const look = (p, sel) => p.evaluate((sel) => { const e = document.querySelector(sel); if (!e) return null; const c = getComputedStyle(e); return { tl: c.borderTopLeftRadius, bl: c.borderBottomLeftRadius, shadow: c.boxShadow, outline: c.outlineStyle }; }, sel);
    const soft = async (p) => { await p.goto(base + '/'); await until(p, () => document.querySelector('#tree .file, #tree summary')); await p.evaluate(() => document.getElementById('softToggle').click()); };
    const p = await page(t);
    await soft(p);
    check(t, await p.evaluate(() => document.documentElement.dataset.edges === 'soft' && document.getElementById('softToggle').getAttribute('aria-pressed') === 'true'), '"soft edges" in the settings turns it on');
    await p.click('#newBtn');
    await until(p, () => document.getElementById('itemMenu'));
    const menu = await look(p, '#itemMenu'), plus = await look(p, '#newBtn');
    check(t, menu.tl === '14px' && menu.shadow === 'none' && plus.tl === '10px', `the "+" menu has the round edge and no shadow, and the "+" itself a round corner (${JSON.stringify({ menu, plus })})`);
    await p.keyboard.press('Escape');
    await p.reload(); await until(p, () => document.querySelector('#tree .file, #tree summary'));
    check(t, await p.evaluate(() => document.documentElement.dataset.edges === 'soft'), 'it is kept over a reload');
    const ph = await page(t, PHONE);
    await soft(ph);
    await ph.click('#mFiles'); await ph.click('#newBtn');
    await ph.locator('#itemMenu button', { hasText: 'Scan' }).click();
    await until(ph, () => document.querySelector('#gate .card'));
    const sheet = await look(ph, '#gate .card');
    check(t, sheet.tl === '18px' && sheet.bl === '0px' && sheet.shadow === 'none' && sheet.outline === 'none', `on a phone a dialog is a sheet round at the top only, with no shadow and no outline (${JSON.stringify(sheet)})`);
    const notes = await look(ph, '#right');
    check(t, notes.tl === '18px' && notes.bl === '0px' && notes.shadow === 'none', `and the notes' sheet the same (${JSON.stringify(notes)})`);
  }],

  ['redraws', async (t) => {
    // What is drawn again, and what is left (REVIEW.md 103): a drag over a paragraph does not draw the notes again at
    // each step; a note from another device on another document leaves the page's highlights and this document's notes
    // as they are; one on this document without words draws the notes, not the highlights.
    const doc = 'c-lessons-project/README.md', p = await page(t);
    await open(p, doc);
    await until(p, () => document.querySelectorAll('.pane.active .md p').length > 2);
    const words = await p.evaluate(() => [...document.querySelectorAll('.pane.active .md p')].map((x) => x.textContent.match(/[A-Za-z]{7,}/g) || []).flat().filter((w, i, all) => all.indexOf(w) === i && all.filter((x) => x === w).length === 1).slice(0, 2));
    for (const q of words) await api('/api/notes', 'POST', { doc, quote: q, text: 'on ' + q, status: 'open' });
    await until(p, () => document.querySelectorAll('.pane.active mark[data-note]').length >= 2, null, 10000);
    await p.waitForTimeout(3500);   // the last of those changes taken up too (at most every 3 s: applyChanges)
    const tag = () => p.evaluate(() => { for (const m of document.querySelectorAll('.pane.active mark[data-note], #notes .note')) m.__kept = 1; });
    const kept = () => p.evaluate(() => ({ marks: [...document.querySelectorAll('.pane.active mark[data-note]')].every((m) => m.__kept), notes: [...document.querySelectorAll('#notes .note')].every((n) => n.__kept), count: document.querySelectorAll('#notes .note').length }));
    await tag();
    await api('/api/notes', 'POST', { doc: 'attack.md', text: 'from elsewhere', status: 'open' });
    await p.waitForTimeout(4000);   // changes on disk are taken up at most every 3 s (applyChanges)
    let k = await kept();
    check(t, k.marks && k.notes, `a note from another device on another document: this page's highlights and notes left as they were (${JSON.stringify(k)})`);
    const n0 = k.count;
    await api('/api/notes', 'POST', { doc, text: 'a note on no words', status: 'open' });
    await until(p, (n) => document.querySelectorAll('#notes .note').length > n, n0, 10000);
    k = await kept();
    check(t, k.marks && !k.notes, `one on this document, on no words: its notes drawn again, its highlights not (${JSON.stringify(k)})`);
    // A drag over a paragraph: the notes drawn at most twice (the first words, and the end), not at each step.
    await p.evaluate(() => { window.__drawn = 0; new MutationObserver((l) => { for (const r of l) if (r.removedNodes.length > 3) window.__drawn++; }).observe(document.getElementById('notes'), { childList: true }); });
    const r = await p.evaluate(() => { const x = [...document.querySelectorAll('.pane.active .md p')].find((e) => e.textContent.length > 80 && e.getBoundingClientRect().top > 60); x.scrollIntoView({ block: 'center' }); const b = x.getBoundingClientRect(); return { x: b.left + 2, y: b.top + 8, w: b.width - 10 }; });
    await p.mouse.move(r.x, r.y);
    await p.mouse.down();
    for (let i = 1; i <= 20; i++) await p.mouse.move(r.x + (r.w * i) / 20, r.y);
    await p.mouse.up();
    await p.waitForTimeout(400);
    const drawn = await p.evaluate(() => window.__drawn), said = await p.evaluate(() => getSelection().toString().length);
    check(t, said > 20 && drawn <= 2, `a drag over a paragraph (${said} characters selected): the notes drawn ${drawn} times, not at each step`);
  }],
  ['kept list stays put', async (t) => {
    // "On this device": removing a copy, or a folder of them, draws the list again. The folders opened stay open and
    // the closed stay closed, nothing moves (the order is the one they had once measured, not again by size), the place
    // scrolled to stays, the keyboard is on the next copy's remove button in that folder (or on the next folder's line,
    // the folder gone), and the folder removed from is marked.
    const p = await page(t);
    await open(p, 'attack.md');
    await p.click('#settingsBtn');
    const b = p.locator('#settings button', { hasText: 'keep all documents' });
    if (await b.count()) await b.first().evaluate((x) => x.click());
    await until(p, () => { const line = [...document.querySelectorAll('#settings .sub')].find((d) => d.textContent.includes(' documents copied')); const m = line && /(\d+) of (\d+)/.exec(line.textContent); return m && m[1] === m[2]; }, null, 60000);
    await p.evaluate(() => [...document.querySelectorAll('#settings button')].find((x) => /everything on this device/.test(x.textContent)).click());
    await until(p, () => /Copies kept here: \d/.test(document.getElementById('gate').innerText), null, 30000);
    const look = () => p.evaluate(() => {
      const dets = [...document.querySelectorAll('#gate details.keptFolder')];
      const f = document.activeElement, det = f?.closest('details.keptFolder');
      return { names: dets.map((d) => d.dataset.key), open: dets.filter((d) => d.open).map((d) => d.dataset.key), lately: dets.filter((d) => d.classList.contains('lately')).map((d) => d.dataset.key),
        y: document.getElementById('gate').scrollTop, focus: f ? (f.tagName === 'SUMMARY' ? 'line of ' : f.closest('.dev') ? 'remove in ' : f.tagName + ' in ') + (det?.dataset.key || '') : '' };
    });
    const first = await look();
    // Two folders with more than one copy opened (the list has more than three, so all start closed), then scrolled.
    const two = await p.evaluate(() => { const ds = [...document.querySelectorAll('#gate details.keptFolder')].filter((d) => d.querySelectorAll(':scope > .dev').length > 2).slice(-2); for (const d of ds) d.open = true; return ds.map((d) => d.dataset.key); });
    await p.waitForTimeout(100);
    await p.evaluate((k) => [...document.querySelectorAll('#gate details.keptFolder')].find((x) => x.dataset.key === k).scrollIntoView({ block: 'start' }), two[0]);   // not to the very end, where a shorter list cannot stay
    const before = await look();
    // A copy in the first of them removed: pressed, then pressed again ("remove from device?").
    await p.evaluate((k) => { const d = [...document.querySelectorAll('#gate details.keptFolder')].find((x) => x.dataset.key === k); const btn = d.querySelectorAll(':scope > .dev button')[1]; btn.click(); btn.click(); }, two[0]);
    await until(p, (n) => document.querySelectorAll('#gate .dev').length === n - 1, await p.evaluate(() => document.querySelectorAll('#gate .dev').length));
    const one = await look();
    check(t, first.open.length === 0 && two.length === 2, `the list starts with its folders closed (${first.names.length} folders)`);
    check(t, one.open.join() === before.open.join() && one.names.join() === before.names.join(), `a copy removed: the same folders open, in the same order (${one.open.join(', ')})`);
    check(t, Math.abs(one.y - before.y) < 4 && one.y > 0, `  scrolled where it was (${before.y} → ${one.y})`);
    check(t, one.focus === 'remove in ' + two[0] && one.lately.join() === two[0], `  the keyboard on the next copy's remove, the folder marked (${one.focus})`);
    // The whole of the first of them removed: the next folder's line has the keyboard; the other stays open.
    await p.evaluate((k) => { const d = [...document.querySelectorAll('#gate details.keptFolder')].find((x) => x.dataset.key === k); const btn = d.querySelector('summary button'); btn.click(); btn.click(); }, two[0]);
    await until(p, (k) => ![...document.querySelectorAll('#gate details.keptFolder')].some((x) => x.dataset.key === k), two[0]);
    const gone = await look();
    check(t, gone.open.join() === before.open.filter((k) => k !== two[0]).join() && gone.names.join() === before.names.filter((k) => k !== two[0]).join() && gone.focus === 'line of ' + before.names[before.names.indexOf(two[0]) + 1], `a folder removed: the rest as they were, the keyboard on the next folder's line (${gone.focus})`);
    await p.evaluate(() => document.querySelector('#gate .x')?.click());
  }],
  ['one more note on a highlight', async (t) => {
    // A highlight with a note; that note opened from the flyout to be edited; then "+ new annotation": the box is
    // emptied, and what is written is a second note on the same highlight, beside the first in the notes panel.
    const d = 'docs/02-data-structures/open-addressed-hash-map.md', q = 'the most-used data structure';
    const first = await api('/api/notes', 'POST', { doc: d, quote: q, text: 'Why the most used?' });
    const p = await page(t);
    await open(p, d);
    await until(p, () => document.querySelector('.md mark[data-note]'));
    await p.click('.md mark[data-note]');
    await until(p, () => !document.getElementById('flyout').hidden);
    await p.click('#flyout .mg-fl-list button:nth-child(2)');
    await until(p, () => document.getElementById('input').value === 'Why the most used?');
    check(t, true, 'a note opened from the flyout is in the note box to be edited');
    await p.click('.md mark[data-note]');
    await until(p, () => !document.getElementById('flyout').hidden);
    await p.click('#flyout .mg-fl-new');
    check(t, await p.evaluate(() => document.getElementById('input').value === ''), '"+ new annotation" empties the box of the note that was being edited');
    await p.keyboard.type('Because every object is one.');
    await p.keyboard.press('Control+Enter');
    for (let i = 0; i < 40 && notesOnDisk().filter((n) => n.doc === d).length < 2; i++) await p.waitForTimeout(100);
    const on = notesOnDisk().filter((n) => n.doc === d).sort((a, b) => (a.ts < b.ts ? -1 : 1));
    check(t, on.length === 2 && on[0].text === 'Why the most used?' && on[1].text === 'Because every object is one.' && on[1].quote === q && !on[1].replyTo,
      `the first note is unchanged, and the second is a note of its own on the same words, not a reply (${JSON.stringify(on.map((n) => [n.text, n.replyTo || '']))})`);
    await until(p, () => document.querySelectorAll('#notes .note.samePassage').length === 1);
    const panel = await p.evaluate(() => [...document.querySelectorAll('#notes .note')].filter((n) => n.dataset.id).map((n) => ({ id: n.dataset.id, quote: !!n.querySelector('.quote'), same: n.classList.contains('samePassage'), reply: n.classList.contains('replyNote'), time: /\d:\d\d/.test(n.querySelector('.meta')?.textContent || '') })));
    const at = panel.findIndex((x) => x.id === first.id);
    check(t, at >= 0 && panel[at].quote && panel[at + 1]?.id === on[1].id && panel[at + 1].same && !panel[at + 1].quote && !panel[at + 1].reply,
      `in the notes, both are under the highlight's words, shown once, at the same level, oldest first (${JSON.stringify(panel)})`);
    check(t, panel[at].time && panel[at + 1].time, 'each says its own time');
  }],

  ['typefaces', async (t) => {
    const p = await page(t);
    const fonts = [];
    // Pinyon Script is TAATAP's word at the top of every page (REVIEW.md 163), fetched with the page: not a reading typeface.
    p.on('request', (r) => { if (r.url().includes('/vendor/fonts/') && !r.url().includes('pinyon-script')) fonts.push(r.url()); });
    await open(p, 'c-lessons-project/README.md');
    const before = fonts.length;
    await p.evaluate(() => document.getElementById('settingsBtn').click());
    await p.selectOption('#fontToggle', 'dyslexic');
    await until(p, () => [...document.fonts].some((f) => f.family.includes('OpenDyslexic') && f.status === 'loaded'));
    check(t, before === 0 && fonts.length > 0, 'a reading typeface is fetched only once chosen, and is used');
    await p.selectOption('#fontToggle', 'serif');   // as it was, for the checks after
  }],

  ['tag thumbnails', async (t) => {
    // Each line under a tag has a small picture: a picture itself, a folder's from inside, a PDF's first page, and a
    // document's first part drawn small (since 12 November 2026: fileThumb); in the file list, the front page's #fav and the tag's page (asked).
    await api('/api/config', 'PUT', { tags: [{ tag: 'fav', ts: 1, items: [{ label: 'Photo', target: 'trips/pictures/photo-1.png' }, { label: 'trips', target: 'trips/' }, { label: 'Fonts', target: 'fonts.pdf' }, { label: 'Attack', target: 'attack.md' }] }] });
    const p = await page(t);
    await open(p, 'styled.html');
    await pressTag(p, 'fav');
    // What the lines show is read in the same turn as it is waited for: the file list is drawn again by itself a few
    // seconds after the page starts (and each line then shows its sign until its picture is put back), so pictures
    // waited for in one call and read in the next were now and then read just after such a redraw (23 November 2026).
    const lines = ([sel, must]) => {
      const want = { 'trips/pictures/photo-1.png': 'picture', 'trips/': 'picture', 'fonts.pdf': 'picture', 'attack.md': 'picture' };
      const got = [...document.querySelectorAll(sel)].map((r) => { const b = r.querySelector('.tthumb'); const i = b?.querySelector('img, video'); return [r.dataset.target, !b ? 'none' : i ? (i.tagName === 'IMG' ? (i.naturalWidth > 0 ? 'picture' : 'loading') : 'video') : b.querySelector('svg') ? 'sign' : b.textContent]; });
      const drawn = !!document.querySelector(sel + '[data-target="attack.md"] .tthumb img.page');
      const ok = got.length === 4 && got.every(([k, v]) => want[k] === v) && drawn;
      return (ok || !must) && { got, drawn, ok };
    };
    const rows = '#tree .sect.group .kids .file';
    // A line's picture is made only once the line is near the screen: after other checks the list is long, and the
    // tag's lines may be under its foot (all four stayed signs, twice, in whole runs).
    await until(p, (sel) => document.querySelector(sel), rows);
    await p.evaluate((sel) => document.querySelector(sel).scrollIntoView({ block: 'center' }), rows);
    const { got, drawn, ok } = await until(p, lines, [rows, true], 15000).then((h) => h.jsonValue(), () => p.evaluate(lines, [rows, false]));
    check(t, ok, `in the file list: a picture, a folder's picture from inside, a PDF's first page, a document drawn small (${JSON.stringify(got)}, drawn: ${drawn}${ok ? '' : '; the first line at ' + await p.evaluate((sel) => { const r = document.querySelector(sel)?.getBoundingClientRect(); return r ? Math.round(r.top) + ' of ' + innerHeight : 'none'; }, rows)})`);
    await open(p, 'tag:fav/');
    await until(p, () => document.querySelectorAll('.pane.active .tagItems tbody tr .tthumb').length === 4);
    const big = await p.evaluate(() => Math.round(document.querySelector('.pane.active .tagItems tbody tr .tthumb').getBoundingClientRect().width));
    check(t, big === 40, `on the tag's page, larger (${big} px)`);
    await open(p, (await api('/api/config')).front);
    await until(p, () => document.querySelector('.latest.tagbox summary'));
    if (!(await p.evaluate(() => document.querySelector('.latest.tagbox details')?.open))) await p.click('.latest.tagbox summary');
    if (!(await p.evaluate(() => document.querySelector('.latest.tagbox .chips button[data-tag="fav"][aria-pressed="true"]')))) await p.click('.latest.tagbox .chips button[data-tag="fav"]');
    await until(p, () => document.querySelectorAll('.latest.tagbox .tick .tthumb').length === 4);
    check(t, true, 'and on the front page\'s #fav');
    await api('/api/config', 'PUT', { tags: [] });
  }],

  ['voice memo', async (t) => {
    // Recorded with the browser's microphone (a fake one here), listened to, named and saved (12 November 2026, asked):
    // said to be saved only once kept on this device and read back, and then on the hub in "Voice memos", as sound.
    const p = await page(t, { ...COMPUTER, permissions: ['microphone'] });
    await open(p, 'styled.html');
    await p.click('#newBtn');   // the microphone button is one of the "+" menu's ways in (since the joint pull request of 12 November 2026)
    await p.click('#itemMenu button:has-text("Record a voice memo")');
    await until(p, () => /Ready: up to/.test(document.querySelector('#gate .memo p.sub')?.textContent || ''));
    check(t, true, 'the dialog says how long a memo may be, from the room the browser reports');
    await p.click('#gate .memo .memoBtns button:has-text("Record")');
    await until(p, () => /Recording/.test(document.querySelector('#gate .memo p.sub').textContent));
    await p.waitForTimeout(2200);
    await p.click('#gate .memo .memoBtns button:has-text("Stop")');
    await until(p, () => document.querySelector('#gate .memo audio')?.src);
    const secs = await p.evaluate(async () => { const a = document.querySelector('#gate .memo audio'); if (!(a.duration > 0) || a.duration === Infinity) await new Promise((ok) => { a.onloadedmetadata = ok; setTimeout(ok, 3000); }); return a.duration; });
    check(t, secs > 1 && secs < 10 || secs === Infinity, `recorded, and plays here before it is saved (${secs} s)`);
    await p.fill('#gate .memo input', 'check memo');
    await p.click('#gate .memo button:has-text("Save")');
    await until(p, () => /^Saved/.test(document.querySelector('#gate .memo p.sub')?.textContent || ''), null, 15000);
    const dir = join(ws, 'Voice memos');
    let made = [];
    for (let i = 0; i < 40 && !made.length; i++) { made = existsSync(dir) ? readdirSync(dir).filter((f) => f.startsWith('check memo.')) : []; if (!made.length) await p.waitForTimeout(250); }
    check(t, made.length === 1 && /\.(m4a|ogg|weba)$/.test(made[0]) && statSync(join(dir, made[0])).size > 1000, `on the hub, in "Voice memos", as sound (${made.join()})`);
    await p.click('#gate .memo button:has-text("Open it")');
    // The player is the reader's own (showPlayer: a "player" box with its clock; the sound in an Audio of its own, not in
    // the page), so it is looked for by that, with the memo's name in it. Before 12 November 2026's joint pull request
    // this waited for an <audio> on the page, which is the dialog's alone and goes with it: it failed on CI every time.
    await until(p, () => document.querySelector('#panes .player .pl-time') && /check memo/.test(document.getElementById('panes').innerText));
    check(t, true, 'and opened, to be listened to and marked');
    rmSync(dir, { recursive: true, force: true });
  }],

  ['the quick memo button', async (t) => {
    // ORGANIZATION.md, step 6: one press records at once (the same recorder and its rules as the "+" menu's); the
    // Studio's records into #idea.
    const p = await page(t, { ...COMPUTER, permissions: ['microphone'] });
    await open(p, 'studio:/');
    await until(p, () => document.querySelector('#quickMemoBtn'));
    check(t, true, 'a microphone in the file list’s top row');
    await p.evaluate(() => [...document.querySelectorAll('.pane.active .musicBar button')].find((b) => b.textContent === 'Record an idea').click());
    await until(p, () => /Recording/.test(document.querySelector('#gate .memo p.sub')?.textContent || ''));
    check(t, await p.evaluate(() => /#idea/.test(document.querySelector('#gate .memo').textContent)), 'the Studio’s button records at once, saying it goes under #idea');
    await p.waitForTimeout(1500);
    await p.click('#gate .memo .memoBtns button:has-text("Stop")');
    await until(p, () => document.querySelector('#gate .memo audio')?.src);
    await p.fill('#gate .memo input', 'quick idea');
    await p.click('#gate .memo button:has-text("Save")');
    await until(p, () => /^Saved/.test(document.querySelector('#gate .memo p.sub')?.textContent || ''), null, 15000);
    let tagged;
    for (let i = 0; i < 40 && !(tagged = ((await api('/api/config')).tags || []).find((g) => g.tag === 'idea')?.items.some((it) => /quick%20idea|quick idea/.test(it.target))); i++) await p.waitForTimeout(150);
    check(t, tagged, 'saved, read back, and put under #idea');
    const dir = join(ws, 'Voice memos');
    rmSync(dir, { recursive: true, force: true });
    const c = await api('/api/config');
    await api('/api/tags', 'POST', { base: c.revs?.tags ?? c.rev, drop: ['idea'] });
  }],

  ['a memo in a note', async (t) => {
    // The engine's recorder (marginalia-engine/record) on the reader's own buttons (13 November 2026, asked: "in the
    // small flyout when you select text … and in the text inputs"): the flyout's microphone over words selected, and the
    // note box's; the memo kept as a file in "Voice memos", written into the note, and played there; the microphone let
    // go when the memo ends; and the page alone allowed it (Permissions-Policy).
    const head = async (path) => (await (await fetch(base + path)).headers.get('permissions-policy'));
    check(t, (await head('/')) === 'microphone=(self)' && (await head('/app.js')) === 'microphone=()' && (await head('/api/doc?path=c-lessons-project/README.md')) === 'microphone=()', 'the server allows the microphone to the reader\'s page and to nothing else it serves');
    const p = await page(t, { ...COMPUTER, permissions: ['microphone'] });
    await p.addInitScript(() => {
      window.mics = [];
      const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
      navigator.mediaDevices.getUserMedia = async (c) => { const s = await real(c); window.mics.push(s); return s; };
      window.micsLive = () => window.mics.flatMap((m) => m.getTracks()).filter((x) => x.readyState === 'live').length;
    });
    await open(p, 'c-lessons-project/README.md');
    const dir = join(ws, 'Voice memos');
    rmSync(dir, { recursive: true, force: true });
    const words = await selectWords(p, 8);
    await p.evaluate(() => document.querySelector('#panes .pane.active article').dispatchEvent(new PointerEvent('pointerup', { bubbles: true })));   // the mouse let go: the flyout comes
    await p.waitForSelector('#flyout .mg-fl-record svg');
    check(t, (await p.getAttribute('#flyout .mg-fl-record', 'aria-label')) === 'Voice memo', 'the flyout over words selected has a microphone');
    await p.click('#flyout .mg-fl-record');
    await until(p, () => document.getElementById('noteMemoBtn').dataset.mgRecord === 'recording');
    await until(p, () => /^0:0[1-9]/.test(document.getElementById('noteMemoTime').textContent), null, 6000);
    const during = await p.evaluate(() => ({ live: micsLive(), pressed: document.getElementById('noteMemoBtn').getAttribute('aria-pressed'), shown: document.getElementById('noteMemoBtn').getBoundingClientRect().width > 0, focus: document.activeElement?.id, ctx: document.getElementById('context').textContent }));
    check(t, during.live === 1 && during.pressed === 'true' && during.shown && during.focus === 'input' && during.ctx.includes(words), `pressed, it records at once, with the note box on those words and its microphone showing the time (${JSON.stringify(during)})`);
    await p.click('#noteMemoBtn');
    // A memo alone in the box is saved as it stops (23 November 2026, asked for a phone's fewer presses; REVIEW.md 177):
    // the box is emptied by the save, the note holding the memo.
    await until(p, () => document.getElementById('noteMemoBtn').dataset.mgRecord === 'idle' && document.getElementById('input').value === '' && [...document.querySelectorAll('#notes .note')].some((n) => n.querySelector('audio.noteSound')), null, 15000);
    const after = await p.evaluate(() => ({ live: micsLive(), state: document.getElementById('noteMemoBtn').dataset.mgRecord, time: document.getElementById('noteMemoTime').textContent, box: document.getElementById('input').value }));
    check(t, after.live === 0 && after.state === 'idle' && after.time === '' && after.box === '', `pressed again: the microphone is let go, and the memo, alone in the box, is saved as a note by itself (${JSON.stringify(after)})`);
    let made = [];
    for (let i = 0; i < 60 && !made.length; i++) { made = existsSync(dir) ? readdirSync(dir).filter((f) => f.startsWith('Voice memo ')) : []; if (!made.length) await p.waitForTimeout(250); }
    check(t, made.length === 1 && statSync(join(dir, made[0])).size > 1000, `the memo is on the hub, in "Voice memos" (${made.join()})`);
    let note = null;
    for (let i = 0; i < 40 && !note; i++) { note = notesOnDisk().find((n) => /Voice%20memos\//.test(n.text || '')); if (!note) await p.waitForTimeout(250); }
    check(t, !!note && note.quote.replace(/\s+/g, ' ').includes(words), `the note is on those words and holds the memo (${note?.text})`);
    await until(p, () => [...document.querySelectorAll('#notes audio.noteSound, #right audio.noteSound, .note audio.noteSound')].some((x) => x.src), null, 10000);
    const plays = await p.evaluate(async () => {
      const a = [...document.querySelectorAll('audio.noteSound')].find((x) => x.src && !x.closest('#notePics'));
      a.preload = 'metadata'; a.load();
      await new Promise((ok) => { a.onloadedmetadata = ok; a.onerror = ok; setTimeout(ok, 5000); });
      return { ready: a.readyState, err: a.error?.code ?? null, gallery: !!document.querySelector('#gallery:not([hidden]), .gallery.open') };
    });
    check(t, plays.ready >= 1 && plays.err === null, `in the note it is a player that loads the memo (${JSON.stringify(plays)})`);
    // The note box's own microphone, on a note being written: the same, without the flyout.
    // The note box still has the focus from the note just saved, and the words selected next are below the screen: with
    // the box focused the reader scrolls them into sight a frame after the box grows (passageInSight), and a scroll puts
    // the flyout away, before or after the press below as the frames fall. A press in the page takes the focus first.
    await p.evaluate(() => document.activeElement?.blur());
    await selectWords(p, 9);
    await p.evaluate(() => document.querySelector('#panes .pane.active article').dispatchEvent(new PointerEvent('pointerup', { bubbles: true })));   // the mouse let go: the flyout comes
    await p.click('#flyout .mg-fl-word:has-text("note")');
    await p.fill('#input', 'Said aloud: ');
    await p.click('#noteMemoBtn');
    await until(p, () => document.getElementById('noteMemoBtn').dataset.mgRecord === 'recording');
    await p.waitForTimeout(1300);
    await p.click('#noteMemoBtn');
    await until(p, () => /^Said aloud: !\[Voice memo [^\]]+\]\(Voice%20memos\//.test(document.getElementById('input').value), null, 15000);
    check(t, (await p.evaluate(() => micsLive())) === 0, 'the note box\'s microphone: a memo into the note being written, after what was typed; the microphone let go');
    // Refused: said in words, nothing recorded, the button at rest.
    await p.evaluate(() => { navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('no', 'NotAllowedError'); }; });
    await p.click('#noteMemoBtn');
    await until(p, () => /microphone was not allowed/i.test(document.body.innerText), null, 8000);
    check(t, (await p.getAttribute('#noteMemoBtn', 'data-mg-record')) === 'idle', 'the microphone refused: said so, with where to allow it; nothing recorded');
    await p.fill('#input', '');
    rmSync(dir, { recursive: true, force: true });
  }],

  ['list width and one #', async (t) => {
    // The list's edge dragged on a computer: wider, to 360 px at most, never narrower than its own 250, kept; on a phone
    // no edge. The note box has one button for tags, "#", whose box offers #fav first.
    const p = await page(t);
    await open(p, 'styled.html');
    const width = () => p.evaluate(() => Math.round(document.getElementById('side').getBoundingClientRect().width));
    const w0 = await width();
    const drag = async (x) => { const g = await p.locator('#sideGrip').boundingBox(); await p.mouse.move(g.x + 3, g.y + 200); await p.mouse.down(); await p.mouse.move(x, g.y + 200, { steps: 5 }); await p.mouse.up(); };
    await drag(320);
    const w1 = await width();
    await drag(700);
    const w2 = await width();
    await drag(120);
    const w3 = await width();
    await drag(300);
    await p.reload();
    await until(p, () => Math.round(document.getElementById('side').getBoundingClientRect().width) === 300, null, 5000).catch(() => {});
    const w4 = await width();
    check(t, w0 === 250 && w1 === 320 && w2 === 360 && w3 === 250 && w4 === 300, `the list's edge drags it wider, to 360 at most, never under 250, and the width is kept (${[w0, w1, w2, w3, w4]})`);
    await p.dblclick('#sideGrip');
    check(t, (await width()) === 250, '  a double-click puts it back');
    const m = await page(t, PHONE);
    await open(m, 'styled.html');
    check(t, await m.evaluate(() => getComputedStyle(document.getElementById('sideGrip')).display === 'none'), '  a phone has no edge to drag');
    const buttons = await p.evaluate(() => [...document.querySelectorAll('#composer button')].filter((b) => b.offsetWidth && /^#/.test(b.textContent)).map((b) => b.textContent));
    check(t, JSON.stringify(buttons) === '["#"]', `the note box has one button for tags, "#" (${buttons})`);
    await p.click('#tagBtn');
    await until(p, () => !document.getElementById('tagAsk').hidden && document.querySelector('#tagAsk .tagSug'));
    check(t, await p.evaluate(() => document.querySelector('#tagAsk .tagSug').firstChild.textContent) === '#fav', '  its box offers #fav first');
    await p.keyboard.press('Escape');
  }],

  ['shuffle and clear', async (t) => {
    // Shuffle is a switch in a flyout from its button (on, off back to the order before, shuffle again, clear), and the
    // queue has a "clear" beside its heading, in the player and in the sidebar, that can be undone (12 November 2026).
    const p = await page(t), a = 'media/quiet.wav', b = 'media/quiet2.wav';
    await open(p, a);
    await until(p, () => document.querySelector('.player .pl-shuf'));
    const saved = () => p.evaluate(() => JSON.parse(localStorage.getItem(Object.keys(localStorage).find((k) => k.includes('queue:'))) || 'null'));
    // The queue button is one button with a menu (14 November 2026): "Play next" or "Add last".
    const queueIt = async (path) => { await p.evaluate((x) => document.querySelector(`[data-q="${x}"]`)?.click(), path); await until(p, () => !document.getElementById('trackFly').hidden); await p.locator('#trackFly .item', { hasText: 'Add last' }).click(); };
    await until(p, () => document.querySelector('[data-q="media/quiet2.wav"]'));   // a line of the Music page's "Every track" (28 November 2026)
    await queueIt(b); await queueIt(a);
    let q = await saved();
    // `a` is open, so ready to play: added, it takes its place first, what was queued after it (2 December 2026: the list is the history, what is playing, then the queue).
    check(t, q?.list.join() === [a, b].join() && !q.shuffled, `queued: what is ready to play first, then the rest (${JSON.stringify(q?.list)})`);
    await p.click('.player .pl-shuf');
    await until(p, () => !document.getElementById('queueFly').hidden);
    await p.locator('#queueFly .seg button', { hasText: /^On$/ }).click();
    q = await saved();
    check(t, q.shuffled && q.unshuffled.join() === [b].join() && await p.getAttribute('.player .pl-shuf', 'aria-pressed') === 'true', 'shuffle on: the button says so, and the order before is kept');
    check(t, await p.locator('#queueFly .item', { hasText: 'Shuffle again' }).isVisible(), '  the flyout stays, with "shuffle again"');
    await p.locator('#queueFly .seg button', { hasText: /^Off$/ }).click();
    q = await saved();
    check(t, !q.shuffled && q.list.join() === [a, b].join(), `off puts the queue back in its order (${JSON.stringify(q.list)})`);
    await p.keyboard.press('Escape');
    await p.click('.player .qhead .qclear');
    q = await saved();
    check(t, q.list.length === 0 && await p.locator('.player .qnone .qclear', { hasText: 'undo' }).isVisible(), '"clear" beside the queue empties it, and offers undo');
    await p.click('.player .qnone .qclear');
    check(t, (await saved()).list.join() === [a, b].join(), '  undo puts it back');
    await p.click('#mini .mini-qh .qclear');
    check(t, (await saved()).list.length === 0, 'the sidebar\'s "clear" beside "Up next" too');
    await p.click('#mini .pl-shuf');
    await p.locator('#queueFly .seg button', { hasText: /^On$/ }).click();
    const all = (await saved()).list.length;
    await p.locator('#queueFly .seg button', { hasText: /^Off$/ }).click();
    check(t, all >= 2 && (await saved()).list.length === 0, `shuffle with nothing queued queues every track (${all}); off goes back to none queued`);
  }],

  ['crossfade', async (t) => {
    // With crossfade on, next (pressed in the middle of a track) fades the one playing out as the next fades in, two
    // playing at once for the length chosen, then one at full volume; near a track's end the next begins by itself;
    // off, next is a plain switch. The page's sound elements are not in the page, so each is noted as it is played.
    const p = await page(t);
    await p.addInitScript(() => { window.__auds = []; const play = HTMLMediaElement.prototype.play; HTMLMediaElement.prototype.play = function () { if (this instanceof HTMLAudioElement && !window.__auds.includes(this)) window.__auds.push(this); return play.call(this); }; });
    await p.reload();
    const playing = () => p.evaluate(() => window.__auds.filter((a) => !a.paused && a.src).map((a) => ({ src: decodeURIComponent(a.src.split('/').pop()), vol: Math.round(a.volume * 100) / 100, at: Math.round(a.currentTime) })));
    await open(p, 'media/quiet.wav');
    const fade = '.pane.active .player .pl-fade';
    await p.locator(fade).waitFor();
    check(t, !await p.locator('#mini .pl-fade').count(), 'crossfade is in the full player alongside playback options');
    await p.click(fade);
    await until(p, () => document.querySelector('.pane.active .player .pl-fade[aria-pressed="true"]') && !document.getElementById('fadeFly').hidden);
    await p.evaluate(() => { const s = document.querySelector('#fadeFly input'); s.value = 3; s.dispatchEvent(new Event('input')); });
    check(t, /3 s/.test(await p.textContent('#fadeFly .said')), 'turned on, a flyout over it holds the slider for its length (3 s)');
    await p.mouse.click(700, 300);
    await until(p, () => document.getElementById('fadeFly').hidden);
    check(t, true, '  and goes on a press elsewhere');
    await p.click('.pane.active .player .pl-play');
    await until(p, () => window.__auds.some((a) => !a.paused && a.currentTime > 1.5), null, 10000);
    await p.click('.pane.active .player .pl-row button[aria-label="Next track"], .pane.active .player .pl-row button[title="Next track"]');
    await p.waitForTimeout(1200);
    const mid = await playing();
    check(t, mid.length === 2 && mid.some((a) => a.vol > 0 && a.vol < 1) && mid.some((a) => /quiet2/.test(a.src)), `next in the middle of a track: both playing, one fading out as the next fades in (${JSON.stringify(mid)})`);
    await p.waitForTimeout(2600);
    const after = await playing();
    check(t, after.length === 1 && /quiet2/.test(after[0].src) && after[0].vol === 1, `then the next alone, at full volume (${JSON.stringify(after)})`);
    // Near the end of a track, the next begins by itself.
    await p.evaluate(() => { const a = window.__auds.find((x) => !x.paused && x.src); a.currentTime = a.duration - 4.5; });
    await until(p, () => window.__auds.filter((a) => !a.paused && a.src).length === 2, null, 6000);
    check(t, true, 'near a track\'s end the next begins, fading in over the end of the one before');
    // Pausing in a fade stops both.
    await p.click('.pane.active .player .pl-play');
    await p.waitForTimeout(300);
    check(t, (await playing()).length === 0, 'paused in a fade: both stop');
    // Off: next is a plain switch.
    await p.click(fade);
    check(t, await p.evaluate(() => document.querySelector('.pane.active .player .pl-fade').getAttribute('aria-pressed') === 'false' && document.getElementById('fadeFly').hidden), 'pressed again it is off, with no flyout');
    await p.click('.pane.active .player .pl-play');
    await until(p, () => window.__auds.some((a) => !a.paused && a.currentTime > 0.5), null, 10000);
    await p.click('.pane.active .player .pl-row button[aria-label="Next track"], .pane.active .player .pl-row button[title="Next track"]');
    await p.waitForTimeout(700);
    const plain = await playing();
    check(t, plain.length === 1 && plain[0].vol === 1, `crossfade off: next is a plain switch (${JSON.stringify(plain)})`);
    await p.click('.pane.active .player .pl-play');
  }],

  ['panel themes', async (t) => {
    // The nine panel themes after the reader's own, each with its colours; their titles in Ballet in the hover ink, and
    // the reader's own themes' titles as before; a UI typeface fetched only once chosen, and used (REVIEW.md 80).
    const p = await page(t);
    const fonts = [];
    // Not Pinyon Script: TAATAP's word, on every page whatever the theme (REVIEW.md 163).
    p.on('request', (r) => { if (r.url().includes('/vendor/fonts/') && !r.url().includes('pinyon-script')) fonts.push(r.url().split('/').pop()); });
    await open(p, 'c-lessons-project/README.md');
    await until(p, () => document.querySelector('.pane.active .md h1'));
    // A document in the theme: with "pages in theme" off it is on plain paper (REVIEW.md 241), its title the plain one.
    await p.evaluate(() => document.getElementById('pagesToggle').click());
    const theme = (v) => p.evaluate((x) => { const s = document.getElementById('theme'); s.value = x; s.dispatchEvent(new Event('change')); }, v);
    const look = () => p.evaluate(() => { const h = document.querySelector('.pane.active .md h1'), cs = getComputedStyle(h); return { paper: getComputedStyle(document.documentElement).getPropertyValue('--paper').trim(), face: cs.fontFamily, ink: cs.color, weight: cs.fontWeight, scheme: getComputedStyle(document.documentElement).colorScheme }; });
    const values = await p.evaluate(() => [...document.getElementById('theme').options].map((o) => o.value));
    check(t, values.slice(0, 11).join() === 'plain,selenized,lime,sky,lime-dark,sky-dark,eva,triple-m,sun-sound,periwinkle,mahogany' && values.slice(11, 20).join() === 'panel-light,panel-periwinkle,panel-gold,panel-mint,panel-rose,panel-dark,panel-midnight,panel-forest,panel-mocha' && values.slice(20).join() === 'quiet,cream,rosetint,dim,greyscale,greyscale-dark,sepia,sage,snow,slate,dusk,black,yellow,custom', `the panel themes come after the reader's own, which are as they were, then the reading-comfort ones and the more of 21 November 2026 last (${values})`);
    const plainBefore = await look();
    const side = () => p.evaluate(() => { const t = getComputedStyle(document.getElementById('hubTitle')), f = getComputedStyle(document.getElementById('flourish'), '::before'); return { face: t.fontFamily, size: t.fontSize, ink: t.color, cut: t.overflow + ' ' + t.textOverflow + ' ' + t.position + ' ' + t.pointerEvents, behind: f.content, behindInk: f.color }; });
    const sideBefore = await side();
    // The room things take, and whether the buttons beside the name are pressed through it.
    const room = () => p.evaluate(() => {
      const h1 = document.querySelector('.pane.active .md h1').getBoundingClientRect(), head = document.getElementById('sideHead').getBoundingClientRect(), next = document.querySelector('.pane.active .md h1 + *')?.getBoundingClientRect();
      const hit = [...document.querySelectorAll('#sideHead button')].filter((b) => b.offsetWidth).map((b) => { const r = b.getBoundingClientRect(), e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!e && (e === b || b.contains(e)); });
      return { h1: Math.round(h1.height), below: next ? Math.round(next.top) : null, head: Math.round(head.height), pressable: hit.every(Boolean) && hit.length > 0 };
    });
    const roomBefore = await room();
    await theme('panel-gold');
    await until(p, () => [...document.fonts].some((f) => f.family === 'Ballet' && f.status === 'loaded'));
    const gold = await look();
    check(t, gold.paper === '#fffcf5' && /Ballet/.test(gold.face) && gold.ink === 'rgb(0, 47, 167)' && gold.weight === '400' && gold.scheme === 'light', `Gold: its paper, and the title in Ballet in its hover ink, Klein blue (${JSON.stringify(gold)})`);
    const goldSide = await side();
    const goldRoom = await room();
    check(t, goldRoom.h1 === roomBefore.h1 && goldRoom.below === roomBefore.below && goldRoom.head === roomBefore.head && goldRoom.pressable, `the script takes no more room than the plain titles (the page's title, what follows it, the head of the list), and the buttons beside the name are pressed through it (${JSON.stringify({ roomBefore, goldRoom })})`);
    check(t, /Ballet/.test(goldSide.face) && goldSide.ink === 'rgb(0, 47, 167)' && /^"/.test(goldSide.behind) && goldSide.behind.length > 2, `Gold: the hub's name over the list in Ballet, in the hover ink, and large behind the page (${JSON.stringify(goldSide)})`);
    await theme('panel-midnight');
    const night = await look();
    check(t, night.paper === '#0f1327' && night.scheme === 'dark' && night.ink === 'rgb(255, 246, 0)', `Midnight: dark, its title in cadmium yellow (${JSON.stringify(night)})`);
    await theme('periwinkle');
    const peri = await look();
    await theme('plain');
    const plainAfter = await look();
    const sideAfter = await side();
    check(t, !/Ballet/.test(peri.face) && JSON.stringify(plainAfter) === JSON.stringify(plainBefore) && JSON.stringify(sideAfter) === JSON.stringify(sideBefore) && sideBefore.behind === 'none' && !/Ballet/.test(sideBefore.face) && sideBefore.cut === 'hidden ellipsis static auto', `the reader's own themes keep their titles, the name over the list as it was and nothing behind the page (Periwinkle ${peri.face}; Plain ${JSON.stringify(sideAfter)})`);
    check(t, fonts.every((f) => f.startsWith('ballet-')), `only Ballet was fetched for the titles (${fonts})`);
    await p.evaluate(() => document.getElementById('settingsBtn').click());
    await p.selectOption('#uiFont', 'jersey-10');
    await until(p, () => [...document.fonts].some((f) => f.family === 'Jersey 10' && f.status === 'loaded'));
    const ui = await p.evaluate(() => getComputedStyle(document.querySelector('#sideTools button')).fontFamily);
    check(t, /Jersey 10/.test(ui) && fonts.some((f) => f.startsWith('jersey-10-latin-400-normal')), `a UI typeface, chosen, is fetched and used on the controls (${ui})`);
    await p.selectOption('#uiFont', '');
    check(t, !/Jersey/.test(await p.evaluate(() => getComputedStyle(document.querySelector('#sideTools button')).fontFamily)), '  and "as the text\'s" puts it back');
  }],

  ['pages in theme', async (t) => {
    const p = await page(t);
    const theme = (t) => p.evaluate((v) => { const s = document.getElementById('theme'); s.value = v; s.dispatchEvent(new Event('change')); }, t);
    // A highlight made on the page, then a copy of its paragraph put in above everything: the anchor's neighbours keep
    // it in the paragraph it was made in (its `nth` alone would now name the copy).
    const A = await readerAnchors(), blocks = ['A styled page', 'Opening, with a link.', PARA, 'Closing.'];
    const quote = 'highlighted somewhere in the middle', map = A.mapOf(blocks), sq = quote.replace(/\s+/g, '');
    const anchor = A.anchorAt(map, map.flat.indexOf(sq), sq.length);
    await api('/api/notes', 'POST', { doc: 'styled.html', quote, anchor, text: 'In the original' });
    writeFileSync(join(ws, 'styled.html'), STYLED(`<blockquote>${PARA}</blockquote>`));
    await open(p, 'styled.html');
    await theme('eva');
    await until(p, () => document.querySelector('.body > iframe')?.contentDocument?.querySelector('mark[data-note]'));
    const where = await p.evaluate(() => document.querySelector('.body > iframe').contentDocument.querySelector('mark[data-note]').closest('#orig, blockquote')?.nodeName);
    check(t, !!anchor.prev && !!anchor.next && where === 'P', `a highlight stays in its paragraph when a copy of it is put in above (it is in ${where})`);
    const look = () => p.evaluate(() => {
      const d = document.querySelector('.body > iframe').contentDocument, cs = (s) => d.defaultView.getComputedStyle(d.querySelector(s));
      const probe = document.createElement('span');
      document.querySelector('.body > iframe').parentElement.append(probe);
      probe.style.color = 'var(--paper)'; const paper = getComputedStyle(probe).color;
      probe.style.color = 'var(--accent)'; const accent = getComputedStyle(probe).color;
      probe.remove();
      return { bg: cs('body').backgroundColor, link: cs('a').color, mark: cs('mark').backgroundColor, paper, accent };
    });
    const own = await look();
    check(t, own.bg === 'rgb(255, 250, 240)' && own.link === 'rgb(0, 128, 0)', `a web page keeps its own look by default (${own.bg})`);
    await p.evaluate(() => document.getElementById('pagesToggle').click());
    const themed = await look();
    check(t, themed.bg === themed.paper && themed.link === themed.accent && themed.mark === own.mark, `"pages in theme": it takes the reader's paper and link colour, its highlights keep theirs (${themed.bg} / ${themed.paper})`);
    await p.evaluate(() => document.getElementById('pagesToggle').click());
    check(t, (await look()).bg === own.bg, 'and gives them back when it is switched off');
    writeFileSync(join(ws, 'styled.html'), STYLED(''));
    // Wait for the reader to show the page as written back, so that its reload does not land in the next check.
    await until(p, () => { const d = document.querySelector('.body > iframe')?.contentDocument; return d?.querySelector('#orig') && !d.querySelector('blockquote'); }, null, 15000);
    await theme('plain');
  }],

  // Pages of the Gauntlet workbook: their look (Dots, Classic, the reader's theme) and light or dark set from the bar
  // over them and kept; an exported page through its ◐ checkbox, one of the site through data-theme, given the
  // workbook's styles when its own are not beside it. (Kept and opened with the server stopped: test/offline.mjs.)
  ['gauntlet pages', async (t) => {
    const p = await page(t);
    const look = () => p.evaluate(() => {
      const d = document.querySelector('.body iframe')?.contentDocument, bar = document.querySelector('.pageLook');
      return d?.body && bar ? { skin: d.documentElement.dataset.skin, theme: d.documentElement.dataset.theme, box: d.getElementById('theme-switch')?.checked ?? null,
        bg: getComputedStyle(d.body).backgroundColor, own: getComputedStyle(d.querySelector('.theme-switch-label, [data-action="theme"]')).display, pick: bar.querySelector('select').value,
        dark: bar.querySelector('button[aria-label="Dark"]').getAttribute('aria-pressed') } : null;
    });
    const pick = (v) => p.evaluate((v) => { const s = document.querySelector('.pageLook select'); s.value = v; s.dispatchEvent(new Event('change')); }, v);
    await open(p, 'gauntlet/export.html');
    await until(p, () => document.querySelector('.pageLook'));
    let l = await look();
    const options = await p.evaluate(() => [...document.querySelectorAll('.pageLook select option')].map((o) => o.value).join());
    check(t, l?.skin === 'classic' && l.box === false && l.bg === 'rgb(250, 250, 250)' && l.own === 'none' && l.pick === 'classic' && options === 'classic,reader',
      `an exported page made in the polka-dot skin: its bar, drawn Classic (no Dots to pick: ${options}), light as the reader is, its own ◐ hidden (${JSON.stringify(l)})`);
    await p.evaluate(() => document.querySelector('.pageLook button[aria-label="Dark"]').click());
    l = await look();
    check(t, l?.box === true && l.theme === 'light' && l.bg === 'rgb(9, 9, 9)' && l.dark === 'true', `◐ makes it dark, through its checkbox (${JSON.stringify(l)})`);
    await p.reload();
    await until(p, () => document.querySelector('.pageLook'));
    l = await look();
    check(t, l?.skin === 'classic' && l.box === true && l.pick === 'classic', `both kept over a reload (${JSON.stringify(l)})`);
    await pick('reader');
    const paper = await p.evaluate(() => { const s = document.createElement('span'); document.querySelector('.body').append(s); s.style.color = 'var(--paper)'; const c = getComputedStyle(s).color; s.remove(); return c; });
    l = await look();
    check(t, l?.bg === paper && l.pick === 'reader', `"Reader's theme" gives it the reader's paper (${l?.bg} / ${paper})`);
    await open(p, 'gauntlet/site.html');
    await until(p, () => document.querySelector('.pageLook') && document.querySelector('.body iframe')?.contentDocument?.querySelector('style[data-hub="gauntlet"]'));
    await pick('classic');
    l = await look();
    check(t, l?.skin === 'classic' && l.theme === 'dark' && l.bg === 'rgb(21, 21, 20)' && l.own === 'none', `a page of the site without its assets, made Dots: the workbook's styles, Classic, dark through data-theme, its dead buttons hidden (${JSON.stringify(l)})`);
    await p.evaluate(() => document.querySelector('.pageLook button[aria-label="Dark"]').click());
    l = await look();
    check(t, l?.theme === 'light' && l.bg === 'rgb(251, 250, 247)', `and light again (${JSON.stringify(l)})`);
    await open(p, 'styled.html');
    await until(p, () => document.querySelector('.body > iframe')?.contentDocument?.body);
    check(t, !(await p.evaluate(() => !!document.querySelector('.pageLook'))), 'another web page has no such bar');
  }],

  ['a page on an iPhone', async (t) => {
    // WebKit calls no listener on a frame that may not run scripts (framesHear in app.js). Chromium does, so the reader
    // is made to take WebKit's way here: its frames get scripts from the sandbox, and only the policy keeps a page's own
    // from running. Then, on a phone: selecting in a page reaches the note box and brings the flyout, a highlight can be
    // pressed, and neither a page's script nor a book page's runs.
    const p = await page(t, PHONE);
    await p.addInitScript(() => { window.__hubFramesHear = false; });
    const frame = '.body > iframe';
    await open(p, 'styled.html');
    await until(p, (f) => document.querySelector(f)?.contentDocument?.querySelector('#orig mark[data-note]'), frame);
    check(t, /allow-scripts/.test(await p.evaluate((f) => document.querySelector(f).getAttribute('sandbox'), frame)), 'the page\'s frame is allowed scripts by its sandbox');
    await p.evaluate((f) => {
      const d = document.querySelector(f).contentDocument, t0 = d.querySelector('p').firstChild, r = d.createRange();
      r.setStart(t0, 0); r.setEnd(t0, 'Opening, with'.length);
      d.getSelection().removeAllRanges(); d.getSelection().addRange(r);
    }, frame);
    await until(p, () => /Opening, with/.test(document.getElementById('context')?.textContent || ''));
    check(t, true, 'selecting words in the page puts them in the note box');
    await until(p, () => !document.getElementById('flyout').hidden);
    check(t, true, 'and brings the highlight flyout');
    await p.evaluate(() => document.getElementById('flyout').hidden = true);
    await p.frameLocator(frame).locator('#orig mark[data-note]').first().tap();
    await until(p, () => !document.getElementById('flyout').hidden && document.querySelectorAll('#flyout .mg-fl-list button').length > 0);
    check(t, true, 'pressing a highlight in the page offers its notes');
    await open(p, 'attack.html');
    await until(p, (f) => document.querySelector(f)?.contentDocument?.querySelector('h1'), frame);
    await p.waitForTimeout(1000);
    check(t, (await p.evaluate(() => window.__ran)) === undefined, 'a page\'s own script still does not run');
    await open(p, 'cs-learning.epub/EPUB/text/ch002.xhtml');
    await until(p, () => [...document.querySelectorAll('iframe')].some((x) => x.srcdoc && x.contentDocument?.body?.innerText.length > 100), null, 15000);
    const policy = await p.evaluate(() => [...document.querySelectorAll('iframe')].find((x) => x.srcdoc).contentDocument.querySelector('meta[http-equiv="Content-Security-Policy"]')?.content);
    check(t, policy === "script-src 'none'", `a book's page made here forbids scripts itself (${policy})`);
  }],

  ['content cannot act', async (t) => {
    const p = await page(t);
    await open(p, 'attack.md');
    await until(p, () => /Plain text after/.test(document.querySelector('.md')?.textContent || ''));
    await p.waitForTimeout(500);
    check(t, (await p.evaluate(() => window.__ran)) === undefined, 'markup in a document does not run');
    const policy = (await fetch(base + '/raw/attack.html')).headers.get('content-security-policy') || '';
    check(t, /sandbox/.test(policy) && !/script-src/.test(policy.replace("script-src 'none'", '')), 'an HTML file is sent sandboxed, without scripts');
    await open(p, 'attack.html');
    await p.waitForTimeout(1500);
    check(t, (await p.evaluate(() => window.__ran)) === undefined, 'nor does an HTML page shown in the reader');
  }],
  ['collections', async (t) => {
    // A workspace with no collections yet: the starter material becomes one, "cs-learning", made once and sent to the hub.
    const p = await page(t);
    await p.goto(base + '/');
    await until(p, () => document.querySelector('#tree summary[data-coll="starter"]'));
    let cfg = await api('/api/config');
    check(t, cfg.collections?.[0]?.id === 'starter' && cfg.collections[0].items.some((i) => i.target === 'docs/'), 'the starter material is a collection of its own on the hub, made once, with its folders as references');
    check(t, await p.evaluate(() => !document.querySelector('#tree summary[data-name="cs-learning"]:not([data-coll])') && [...document.querySelectorAll('#tree summary')].some((s) => s.textContent.startsWith('Collections'))), 'the list has a Collections section with it, and no starter line of its own any more');
    // Collections made elsewhere (another device, through the hub) reach the page: a folder, a file, a tag, and one inside.
    await api('/api/config', 'PUT', { collections: [{ id: 'c1', name: 'Maths', ts: 2, items: [{ target: 'discrete-math/' }, { target: 'linked-list.md' }, { target: '#review' }] }, { id: 'c2', name: 'Inside', parent: 'c1', ts: 1, items: [] }] });
    await until(p, () => document.querySelector('#tree summary[data-coll="c1"]') && !document.querySelector('#tree summary[data-coll="starter"]'));
    check(t, true, 'a change to the collections on the hub shows in the list without a reload');
    await open(p, 'collection:c1/');
    await until(p, () => document.querySelector('.pane.active article h1')?.textContent === 'Maths');
    await until(p, () => document.querySelector('.pane.active .thumb[data-item="linked-list.md"]'));
    // One grid of everything in it (14 November 2026): the collection inside it, the folder and the file, a card each;
    // no tiles by kind, nothing left out for its kind; its tag a panel under them, closed.
    const made = await p.evaluate(() => { const a = document.querySelector('.pane.active article'), g = a.querySelectorAll('.collItems > .thumbs'), tl = a.querySelector('.collItems > .folderTiles'), box = (q) => { const r = tl.querySelector(q).getBoundingClientRect(); return r.width > 2 * r.height; }; return { grids: g.length, cards: [...tl.children, ...g[0].children].map((c) => c.dataset.item || c.dataset.path).sort().join(' '), coll: !!tl.querySelector('.thumb.coll.lying[data-path="collection:c2/"]'), tiles: tl.children.length, files: g[0].children.length, flat: box('[data-item="discrete-math/"]') && box('.thumb.coll'), holds: tl.querySelector('[data-item="discrete-math/"]').dataset.holds, says: tl.querySelector('[data-item="discrete-math/"] small').textContent, sign: !!tl.querySelector('[data-item="discrete-math/"] small .kindSign svg'), tag: !!a.querySelector('.collTags details.tagPanel:not([open]) > summary[data-chip="review"]'), old: !!a.querySelector('.accList, .tiles, .browse') }; });
    check(t, made.grids === 1 && made.cards === 'collection:c2/ discrete-math/ linked-list.md' && made.coll && made.tag && !made.old, `its page: a card for the collection inside it, the folder and the file, its tag a closed panel under them; no lines that open out, no tiles by kind (${JSON.stringify(made)})`);
    check(t, made.tiles === 2 && made.files === 1 && made.flat && made.holds === 'folders' && /^\d+ folders? · \d+ /.test(made.says) && made.sign, '  the folder and the collection are tiles lying down over the file’s card, the folder with a sign and a count of the folders in it');
    check(t, await p.evaluate(() => !document.querySelector('.pane.active .thumb[data-path="discrete-math/lessons/4-relations.md"]')), 'the folder’s documents are not cards of their own: the folder is the item');
    // The way to it over its title, itself last: the front page one press away.
    const trail = await p.evaluate(() => { const n = document.querySelector('.pane.active nav.crumbs'); return { steps: [...n.querySelectorAll('button')].length, here: n.querySelector('.here[aria-current="page"]')?.textContent }; });
    check(t, trail.steps === 1 && trail.here === 'Maths (collection)', `the trail over the title: the front page, then “Maths (collection)” (${JSON.stringify(trail)})`);
    await p.click('.pane.active .thumb.coll[data-path="collection:c2/"]');
    await until(p, () => document.querySelector('.pane.active nav.crumbs .here')?.textContent === 'Inside (collection)');
    check(t, await p.evaluate(() => [...document.querySelectorAll('.pane.active nav.crumbs button')].map((b) => b.textContent).pop()) === 'Maths (collection)', 'a collection inside it has the one it was come from last on its trail');
    await p.evaluate(() => [...document.querySelectorAll('.pane.active nav.crumbs button')].pop().click());
    await until(p, () => document.querySelector('.pane.active article h1')?.textContent === 'Maths' && document.querySelector('.pane.active .thumb[data-item="linked-list.md"]'));
    check(t, true, '  and a press on that step goes back up to it');
    // As a list: every item a line, with its kind, its size and its date.
    await p.evaluate(() => [...document.querySelectorAll('.pane.active .viewAs button')].find((b) => b.textContent === 'list').click());
    await until(p, () => { const r = document.querySelector('.pane.active table.collList tr[data-item="linked-list.md"]'); return r && /\d/.test(r.querySelector('td.size').textContent); });
    const lines = await p.evaluate(() => [...document.querySelectorAll('.pane.active table.collList tbody tr')].map((r) => [r.querySelector('td.kind').textContent, r.querySelector('td.size').textContent, r.querySelector('td.when').textContent, r.querySelector('small.meta').textContent]));
    const fileLine = lines.find((l) => l[0] === 'MD'), folderLine = lines.find((l) => l[0] === 'Folder');
    check(t, lines.length === 4 && lines.map((l) => l[0]).sort().join() === 'Collection,Folder,MD,Tag' && /\d (B|KB)$/.test(fileLine[1]) && /\d{4}/.test(fileLine[2]) && /\d/.test(folderLine[1]) && /\d{4}/.test(folderLine[2]) && fileLine[3].startsWith('MD · '), `as a list: four lines (its tag one of them since 24 November 2026), each with its kind, the file and the folder with a size and a date (${JSON.stringify(lines)})`);
    await p.evaluate(() => document.querySelector('.pane.active table.collList th.name button').click());
    await until(p, () => document.querySelector('.pane.active table.collList th.name')?.getAttribute('aria-sort') === 'ascending');
    check(t, await p.evaluate(() => { const n = [...document.querySelectorAll('.pane.active table.collList td.name > span')].map((e) => e.textContent); return n.join() === [...n].sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })).join(); }), '  its Name heading puts them A to Z, folders, files and all together');
    await open(p, 'collection:c1/');
    await until(p, () => document.querySelector('.pane.active table.collList'));
    check(t, true, '  and the list is kept for this collection on this device');
    // Taken out from its menu, asked twice; the file stays on the hub.
    await p.click('.pane.active table.collList tr[data-item="linked-list.md"]', { button: 'right' });
    await until(p, () => [...document.querySelectorAll('#itemMenu button')].at(-1)?.textContent === 'Remove from collection “Maths”');
    await p.evaluate(() => [...document.querySelectorAll('#itemMenu button')].at(-1).click());
    await p.evaluate(() => [...document.querySelectorAll('#itemMenu button')].find((b) => /sure\?$/.test(b.textContent))?.click());
    await until(p, () => !document.querySelector('.pane.active tr[data-item="linked-list.md"]'));
    check(t, (await api('/api/docs')).some((d) => d.path === 'linked-list.md') && !(await api('/api/config')).collections.find((c) => c.id === 'c1').items.some((it) => it.target === 'linked-list.md'), 'an item’s menu takes it out of the collection (asked twice); it is still on the hub');
    // "Remove from collection" wherever an item is shown as in one (15 November 2026, asked: "remove a folder or anything
    // from a collection with right click"): the front page's panel of it, its lines in the file list, and a collection
    // inside it, which moves up a level. Asked twice; nothing leaves the hub.
    {
      const removeVia = async (sel, name) => {
        await p.click(sel, { button: 'right' });
        await until(p, (n) => [...document.querySelectorAll('#itemMenu button')].at(-1)?.textContent === `Remove from collection “${n}”`, name);
        await p.evaluate(() => [...document.querySelectorAll('#itemMenu button')].at(-1).click());
        const asked = await p.evaluate(() => [...document.querySelectorAll('#itemMenu button')].at(-1)?.textContent);
        await p.evaluate(() => [...document.querySelectorAll('#itemMenu button')].at(-1).click());
        return /sure\?$/.test(asked || '');
      };
      const items = async (id) => { for (let i = 0; i < 20; i++) { const c = (await api('/api/config')).collections.find((x) => x.id === id); if (c) return c; await p.waitForTimeout(100); } return null; };
      cfg = await api('/api/config');
      await api('/api/config', 'PUT', { collections: [...cfg.collections, { id: 'c9', name: 'Spare', ts: 3, items: [{ target: 'discrete-math/' }, { target: 'linked-list.md' }, { target: '#review' }] }, { id: 'c10', name: 'Spare inside', parent: 'c9', ts: 3, items: [] }] });
      const front = cfg.front;
      await open(p, front);
      // Since 5 December 2026 (REVIEW.md 264) the front page's collections are cards in rows; one pressed opens out under its row.
      const c9 = '.pane.active .homeCollGrid .thumb.coll[data-path="collection:c9/"]';
      await until(p, () => document.querySelector('.pane.active .homeCollGrid .thumb.coll'));
      for (let i = 0; i < 5 && !(await p.evaluate((q) => !!document.querySelector(q), c9)); i++) await p.evaluate(() => document.querySelector('.pane.active .homeSect[data-sect="colls"] .kindMore')?.click());
      await p.evaluate((q) => { const d = document.querySelector(q); d.scrollIntoView(); if (d.getAttribute('aria-expanded') !== 'true') d.click(); }, c9);
      const opened = await p.evaluate((q) => { const d = document.querySelector(q), u = d.nextElementSibling, g = d.parentElement; return !!u && u.matches('details.under[open]') && u.querySelector('summary').dataset.path === 'collection:c9/' && Math.abs(u.getBoundingClientRect().width - g.getBoundingClientRect().width) < 2 && u.getBoundingClientRect().top >= d.getBoundingClientRect().bottom - 1; }, c9);
      check(t, opened, 'the front page’s collections are cards; one pressed opens out under its row, the grid’s whole width');
      await until(p, () => document.querySelector('.pane.active details[data-in-coll="c9"] .thumb[data-item="discrete-math/"]'));
      const asked1 = await removeVia('.pane.active details[data-in-coll="c9"] .thumb[data-item="discrete-math/"]', 'Spare');
      for (let i = 0; i < 20 && (await items('c9')).items.some((x) => x.target === 'discrete-math/'); i++) await p.waitForTimeout(100);
      const after1 = await items('c9');
      check(t, asked1 && !after1.items.some((x) => x.target === 'discrete-math/') && (await api('/api/docs')).some((d) => d.path.startsWith('discrete-math/')), 'the front page’s panel of a collection: a folder’s card has “Remove from collection”, asked twice; the folder is still on the hub');
      // The file list: the collection's line opened, a file's line under it.
      await p.evaluate(() => { const d = document.querySelector('#tree summary[data-coll="c9"]').parentElement; d.open = true; d.parentElement.closest('details').open = true; });
      await until(p, () => document.querySelector('#tree [data-in-coll="c9"] .file[data-item="linked-list.md"]'));
      const asked2 = await removeVia('#tree [data-in-coll="c9"] .file[data-item="linked-list.md"]', 'Spare');
      for (let i = 0; i < 20 && (await items('c9')).items.some((x) => x.target === 'linked-list.md'); i++) await p.waitForTimeout(100);
      check(t, asked2 && !(await items('c9')).items.some((x) => x.target === 'linked-list.md') && (await api('/api/docs')).some((d) => d.path === 'linked-list.md'), 'the file list: a file’s line under a collection has it too; the file is still on the hub');
      check(t, await p.evaluate(() => !!document.querySelector('#tree summary[data-coll="c9"]')), '  and the collection’s own line is still there');
      // A collection inside it: moved up a level, not deleted.
      await open(p, 'collection:c9/');
      await until(p, () => document.querySelector('.pane.active .thumb.coll[data-path="collection:c10/"]'));
      const asked3 = await removeVia('.pane.active .thumb.coll[data-path="collection:c10/"]', 'Spare');
      let kid = null;
      for (let i = 0; i < 20 && (kid = await items('c10'))?.parent; i++) await p.waitForTimeout(100);
      check(t, asked3 && kid && !kid.parent, 'a collection inside one: “Remove from collection” moves it up a level; it is still a collection');
      await p.click('.pane.active .collTags summary[data-item="#review"]', { button: 'right' });
      await until(p, () => [...document.querySelectorAll('#itemMenu button')].at(-1)?.textContent === 'Remove from collection “Spare”');
      check(t, true, 'a tag’s panel in it has it too');
      await p.keyboard.press('Escape');
      cfg = await api('/api/config');
      await api('/api/config', 'PUT', { collections: cfg.collections.filter((c) => c.id !== 'c9' && c.id !== 'c10') });
      await until(p, () => !document.querySelector('#tree summary[data-coll="c9"]'));
      await open(p, 'collection:c1/');
      await until(p, () => document.querySelector('.pane.active article h1')?.textContent === 'Maths');
    }
    await p.evaluate(() => [...document.querySelectorAll('.pane.active .viewAs button')].find((b) => b.textContent === 'grid').click());
    await until(p, () => document.querySelector('.pane.active .thumb[data-item="discrete-math/"]'));
    await p.click('.pane.active .thumb[data-item="discrete-math/"]');
    await until(p, () => document.querySelector('.pane.active article h1')?.textContent !== 'Maths');
    check(t, true, 'a folder’s card opens the folder’s own page');
    // Reached from the collection, the folder's page says so over its title, and so does what is under it; from the file list, its place on the disk.
    const way = () => p.evaluate(() => [...document.querySelectorAll('.pane.active nav.crumbs button')].map((b) => b.textContent || b.dataset.name).join(' › '));
    const front = (await way()).split(' › ')[0];
    check(t, (await way()) === `${front} › Maths (collection)`, `  its trail goes through the collection it was opened from (${await way()})`);
    await open(p, 'discrete-math/lessons/4-relations.md');
    await until(p, () => document.querySelector('.pane.active nav.crumbs button'));
    check(t, (await way()).includes('Maths (collection)') && (await way()).includes('discrete-math'), `  and so does a document under it, after a reload (${await way()})`);
    await p.evaluate(() => [...document.querySelectorAll('.pane.active nav.crumbs button')].find((b) => (b.textContent || b.dataset.name) === 'Maths (collection)').click());
    await until(p, () => document.querySelector('.pane.active article h1')?.textContent === 'Maths');
    check(t, true, '  the collection on the trail is one press away');
    await open(p, 'linked-list.md');
    await until(p, () => document.querySelector('.pane.active article'));
    await open(p, 'discrete-math/lessons/4-relations.md');
    await until(p, () => document.querySelector('.pane.active nav.crumbs button'));
    check(t, (await way()).includes('Maths (collection)'), `  opening from elsewhere keeps the same collection (${await way()})`);
    // "+ Add…": the name typed, what has it in its name offered as it is typed; Enter puts it in.
    await open(p, 'collection:c1/');
    await until(p, () => document.querySelector('.pane.active .collAddB'));
    await p.click('.pane.active .collAddB');
    await until(p, () => !document.getElementById('tagAsk').hidden && document.activeElement === document.querySelector('#tagAsk input'));
    await p.keyboard.type('trip');
    await until(p, () => /trips/.test(document.querySelector('#tagAsk .tagSug[aria-selected="true"]')?.textContent || ''));
    const offered = await p.evaluate(() => [...document.querySelectorAll('#tagAsk .tagSug')].map((b) => b.textContent));
    await p.keyboard.press('Enter');
    for (let i = 0; i < 40 && !(cfg = await api('/api/config')).collections?.find((c) => c.id === 'c1')?.items.some((it) => it.target === 'trips/'); i++) await p.waitForTimeout(100);
    check(t, cfg.collections.find((c) => c.id === 'c1').items.some((it) => it.target === 'trips/'), `“+ Add…” offers what has the name typed, the folder first, and Enter puts it in (${offered})`);
    await until(p, () => document.querySelector('.pane.active .thumb[data-item="trips/"]'));
    check(t, /Added/.test(await p.textContent('#tagAsk .tagSaid')), '  the box says so, and stays for one more');
    await p.keyboard.press('Escape');
    await p.evaluate(async () => { const c = (await (await fetch('/api/config')).json()).collections; c.find((x) => x.id === 'c1').items = c.find((x) => x.id === 'c1').items.filter((it) => it.target !== 'trips/'); await fetch('/api/config', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ collections: c }) }); });
    // "add to a collection…" on a folder's page: the folder goes in as a reference, and the hub lists no more files than before.
    const before = (await api('/api/docs')).length;
    await open(p, 'trips/');
    await until(p, () => [...document.querySelectorAll('.pane.active button')].some((b) => b.textContent === 'add to a collection…'));
    await p.evaluate(() => [...document.querySelectorAll('.pane.active button')].find((b) => b.textContent === 'add to a collection…').click());
    await until(p, () => !document.getElementById('gate').hidden && [...document.querySelectorAll('#gate .chooseColl button')].some((b) => b.textContent === 'Inside'));
    await p.evaluate(() => [...document.querySelectorAll('#gate .chooseColl button')].find((b) => b.textContent === 'Inside').click());
    await until(p, () => document.querySelector('.pane.active article h1')?.textContent === 'Inside');
    for (let i = 0; i < 40 && !(cfg = await api('/api/config')).collections?.find((c) => c.id === 'c2')?.items.some((it) => it.target === 'trips/'); i++) await p.waitForTimeout(100);
    check(t, cfg.collections.find((c) => c.id === 'c2').items.some((it) => it.target === 'trips/'), 'the folder is in the collection on the hub');
    check(t, (await api('/api/docs')).length === before, 'as a reference: the hub has no more files than before');
    await until(p, () => document.querySelector('.pane.active .thumb[data-item="trips/"]'));
    check(t, true, 'and on its page as a line that opens out');
    // A new collection inside, from the page.
    await p.evaluate(() => [...document.querySelectorAll('.pane.active button')].find((b) => b.textContent === 'new collection inside…').click());
    await until(p, () => !document.getElementById('gate').hidden && document.querySelector('#gate input'));
    await p.fill('#gate input', 'Fresh');
    await p.press('#gate input', 'Enter');
    await until(p, () => document.querySelector('.pane.active article h1')?.textContent === 'Fresh');
    for (let i = 0; i < 40 && !(cfg = await api('/api/config')).collections?.some((c) => c.name === 'Fresh'); i++) await p.waitForTimeout(100);
    check(t, cfg.collections.find((c) => c.name === 'Fresh')?.parent === 'c2', 'a new collection made on its parent’s page is on the hub, inside it');
    // A folder removed on the hub stays in its collection, said to be gone; put back, it is there again.
    await fetch(base + '/api/upload?path=collfolder/x.md', { method: 'POST', body: '# X\n' });
    await until(p, () => [...document.querySelectorAll('#tree summary, #tree .file')].length > 0);
    cfg = await api('/api/config');
    cfg.collections.find((c) => c.id === 'c1').items.push({ target: 'collfolder/' });
    await api('/api/config', 'PUT', { collections: cfg.collections });
    const gone = await api('/api/folder?path=collfolder', 'DELETE');
    await open(p, 'collection:c1/');
    await until(p, () => document.querySelector('.pane.active .item.gone'));
    check(t, await p.evaluate(() => document.querySelector('.pane.active .item.gone span').textContent === 'collfolder'), 'an upload removed on the hub is still in the collection, named as gone');
    await api('/api/folder/restore', 'POST', { undo: gone.undo });
    await until(p, () => !document.querySelector('.pane.active .item.gone') && document.querySelector('.pane.active .thumb[data-item="collfolder/"]'));
    check(t, true, 'put back, it is in the collection as before');
    await api('/api/config', 'PUT', { collections: [] });
  }],
  ['folders are not a grouping', async (t) => {
    // 5 December 2026, asked: "I want the only grouping to be tags and collections and Kinds". With the settings'
    // "show the storage folders" off, as it starts, a folder under a tag is the files in it, the file list has no
    // folders, and one of the files can be taken out by itself; the switch brings the folders back.
    await api('/api/config', 'PUT', { tags: [{ tag: 'tripflat', ts: 1, items: [{ label: 'trips/', target: 'trips/' }, { label: 'Trip notes', target: 'trips/notes.md' }, { label: 'Attack', target: 'attack.md' }] }], collections: [{ id: 'cflat', name: 'Flat one', ts: 1, items: [{ label: 'trips/', target: 'trips/' }] }] });
    const p = await page(t);
    await openPlain(p, 'tag:tripflat/');
    await until(p, () => document.querySelector('.pane.active .tagItems tbody tr'));
    const table = await p.evaluate(() => { const a = document.querySelector('.pane.active article'); return { rows: [...a.querySelectorAll('.tagItems tbody tr')].map((r) => r.dataset.path || ('folder ' + r.dataset.folder)), says: a.querySelector('p.sub')?.textContent || '', count: a.querySelector('.listBar .count')?.textContent || '' }; });
    check(t, table.rows.length === 6 && !table.rows.some((r) => r.startsWith('folder ')) && ['trips/notes.md', 'attack.md', 'trips/pictures/photo-1.png', 'trips/pictures/photo-4.png'].every((x) => table.rows.includes(x)), `a tag's table: a folder under it is the files in it, each once, no line for the folder (${table.rows})`);
    check(t, /^6 under it/.test(table.says) && /^6 things/.test(table.count), `and it counts the files (${table.says} · ${table.count})`);
    await cardsOn(p);
    const cards = await p.evaluate(() => { const a = document.querySelector('.pane.active article'); return { tiles: a.querySelectorAll('.tagItems .folderTiles .thumb, .tagItems .thumb.lying').length, cards: a.querySelectorAll('.tagItems > .thumbs > .thumb').length }; });
    check(t, cards.tiles === 0 && cards.cards === 6, `in cards: no tile lying down, a card for each file (${JSON.stringify(cards)})`);
    const nav = await p.evaluate(() => ({ folders: [...document.querySelectorAll('#tree summary[data-folder]')].map((x) => x.dataset.folder).filter((f) => f !== 'inbox' && f !== 'devbox:console'), names: [...document.querySelectorAll('#tree > .sect > details > summary')].map((x) => x.dataset.name || x.textContent.trim().split(/\s/)[0]) }));
    check(t, !nav.folders.length && !nav.names.includes('Folders') && !nav.names.includes('Unfiled'), `the file list has no folder and no Folders section (${JSON.stringify(nav)})`);
    await openTagFolds(p);
    const mark = await p.evaluate(() => [...document.querySelectorAll('#tree .sect.group .tag')].find((x) => x.firstChild?.textContent === '#tripflat')?.textContent || '');
    check(t, /6/.test(mark), `the tag's mark in the list counts the files (${mark})`);
    // One file of the folder taken out by itself: the others stay, each an item now; nothing else goes.
    await p.evaluate(() => [...document.querySelectorAll('.pane.active .viewAs button')].find((b) => b.textContent === 'table').click());
    await until(p, () => document.querySelector('.pane.active .tagItems tbody tr[data-path="trips/pictures/photo-2.png"]'));
    const row = await p.evaluate(() => { const r = document.querySelector('.pane.active .tagItems tbody tr[data-path="trips/pictures/photo-2.png"]'); return { tag: r.dataset.tag, target: r.dataset.target }; });
    check(t, row.tag === 'tripflat' && row.target === 'trips/pictures/photo-2.png', `a file there through its folder carries the tag and its own target, for "Take out of #tag" (${JSON.stringify(row)})`);
    await p.click('.pane.active .tagItems tbody tr[data-path="trips/pictures/photo-2.png"]', { button: 'right' });
    await until(p, () => !document.getElementById('itemMenu').hidden);
    await p.evaluate(() => [...document.querySelectorAll('#itemMenu button')].find((b) => /^Take out of #tripflat/.test(b.textContent)).click());
    await until(p, () => /sure\?/.test([...document.querySelectorAll('#itemMenu button')].at(-1)?.textContent || ''));   // asked again first
    await p.evaluate(() => [...document.querySelectorAll('#itemMenu button')].at(-1).click());
    await until(p, () => document.querySelectorAll('.pane.active .tagItems tbody tr').length === 5 && !document.querySelector('.pane.active .tagItems tbody tr[data-path="trips/pictures/photo-2.png"]'));
    let kept = [];
    for (let i = 0; i < 40; i++) { kept = ((await api('/api/config')).tags || []).find((x) => x.tag === 'tripflat')?.items.map((x) => x.target) || []; if (!kept.includes('trips/')) break; await p.waitForTimeout(150); }
    check(t, !kept.includes('trips/') && !kept.includes('trips/pictures/photo-2.png') && ['trips/notes.md', 'attack.md', 'trips/pictures/photo-1.png', 'trips/pictures/photo-3.png', 'trips/pictures/photo-4.png'].every((x) => kept.includes(x)) && kept.length === 5, `taken out, the hub's tag holds the other files, each an item, and not that one (${kept})`);
    // A collection of the old shape with the folder in it: the same.
    await openPlain(p, 'collection:cflat/');
    await until(p, () => document.querySelector('.pane.active .collItems'));
    const coll = await p.evaluate(() => { const a = document.querySelector('.pane.active article'); return { tiles: a.querySelectorAll('.collItems .thumb.lying, .collItems tr[data-folder]').length, files: a.querySelectorAll('.collItems .thumb[data-path], .collItems tr[data-path]').length }; });
    check(t, coll.tiles === 0 && coll.files === 5, `a collection holding the folder shows its files, no tile (${JSON.stringify(coll)})`);
    // Over a file's title no folder is a step; its folder's page, from a link, is one list with no folders in it.
    await openPlain(p, 'trips/notes.md');
    await until(p, () => document.querySelector('.pane.active .crumbs, .pane.active nav.way'), null, 8000).catch(() => {});
    const way = await p.evaluate(() => [...document.querySelectorAll('.pane.active article :is(.crumbs, nav.way, .way) :is(a, button)')].map((x) => x.textContent.trim()));
    check(t, !way.includes('trips'), `over a document's title no folder is a step (${way})`);
    await openPlain(p, 'trips/');
    await until(p, () => document.querySelector('.pane.active .browse'));
    const fp = await p.evaluate(() => { const a = document.querySelector('.pane.active article'); return { folderCards: a.querySelectorAll('.thumb[data-folder]').length, group: [...a.querySelectorAll('.listBar button')].some((b) => /group by folder/.test(b.textContent)), items: a.querySelectorAll('.browse [data-path]').length }; });
    check(t, fp.folderCards === 0 && !fp.group && fp.items >= 5, `a folder's own page is one list of everything in it: no folder card, no "group by folder" (${JSON.stringify(fp)})`);
    // The switch, in the settings: on, the folders are back; off again, gone.
    await foldersOn(p);
    await until(p, () => document.querySelector('#tree summary[data-name="Folders"]'));
    await openPlain(p, 'collection:cflat/');
    await until(p, () => document.querySelector('.pane.active .collItems'));
    check(t, await p.evaluate(() => !!document.querySelector('.pane.active .collItems :is(.thumb.lying, tr[data-folder])')), '"show the storage folders" in the settings: the Folders section is back, and the collection has the folder as a tile');
    await p.evaluate(async () => { const wait = (f) => new Promise((ok) => { const t = setInterval(() => { if (f()) { clearInterval(t); ok(); } }, 50); }); const sb = document.getElementById('settingsBtn'), sw = () => document.getElementById('foldersSwitch'); if (!sw()) sb.click(); await wait(sw); sw().click(); await wait(() => /^show/.test(sw()?.textContent || '')); sb.click(); });
    await until(p, () => !document.querySelector('#tree summary[data-name="Folders"]') && !document.querySelector('.pane.active .collItems :is(.thumb.lying, tr[data-folder])'));
    check(t, true, 'pressed again, they are gone from the list and the page at once');
    await api('/api/config', 'PUT', { tags: [], collections: [] });
  }],
  ['uploads hidden', async (t) => {
    // The uploads under their kinds can be hidden on this device: the collections, the tags and the inbox remain, with
    // Unfiled for what is in no collection; the kinds live on as the tiles; shown again, all is as it was.
    const p = await page(t);
    await open(p, '');   // with the folders shown (foldersOn): the uploads' switch is about them
    await until(p, () => document.querySelector('#tree summary[data-coll="starter"]') && document.querySelector('#tree summary[data-name="Folders"]'));   // one line for the folders (24 November 2026), no heading for each kind
    await p.click('#settingsBtn');
    await until(p, () => [...document.querySelectorAll('#settings button')].some((b) => b.textContent === 'hide the uploads'));
    await p.evaluate(() => [...document.querySelectorAll('#settings button')].find((b) => b.textContent === 'hide the uploads').click());
    await until(p, () => !document.querySelector('#tree summary[data-name="Folders"]') && document.querySelector('#tree summary[data-name="Unfiled"]'));
    check(t, await p.evaluate(() => ![...document.querySelectorAll('#tree .sect.cat > details > summary')].some((s) => ['Notes', 'Code', 'Mixed', 'Audio', 'Video', 'Image/video galleries', 'Books and documents'].includes(s.dataset.name)) && !!document.querySelector('#tree summary[data-coll="starter"]')), 'hidden: no kind in the list, the collections still there');
    await p.evaluate(() => { document.querySelector('#tree summary[data-name="Unfiled"]').parentNode.open = true; });
    await until(p, () => document.querySelector('#tree summary[data-folder="shelf"]'));
    check(t, await p.evaluate(() => !!document.querySelector('#tree summary[data-folder="trips"]') && !document.querySelector('#tree summary[data-folder="docs"]') && !!document.querySelector('#tree .file[data-path="styled.html"]')), 'Unfiled holds the uploads and loose files in no collection, not the starter material');
    await p.click('#settingsBtn');
    await open(p, '');
    // The short front page has the folders only with "show the storage folders" on, as it is here (open).
    await until(p, () => document.querySelector('.pane.active .library:not(.home) h5'));
    check(t, await p.evaluate(() => [...document.querySelectorAll('.pane.active .library:not(.home) h5')].map((h) => h.textContent).join(',') === 'Collections,Unfiled'), 'the library: the collections and Unfiled, no kind');
    check(t, await p.evaluate(() => document.querySelectorAll('.pane.active .tiles button').length > 0), 'the kinds live on as the tiles');
    await open(p, 'docs/02-data-structures/lru-cache.md');
    await until(p, () => document.querySelector('#tree summary[data-folder="docs/02-data-structures"]'));
    check(t, await p.evaluate(() => document.querySelector('#tree summary[data-coll="starter"]').parentNode.open && !!document.querySelector('#tree .file.active[data-path="docs/02-data-structures/lru-cache.md"]')), 'the way to where you are goes through the collection the folder is in');
    // Filing by kind: one collection per kind of the unfiled uploads, on the hub; Unfiled is then the loose files alone.
    await p.click('#settingsBtn');
    await until(p, () => [...document.querySelectorAll('#settings button')].some((b) => b.textContent.startsWith('file the ')));
    await p.evaluate(() => [...document.querySelectorAll('#settings button')].find((b) => b.textContent.startsWith('file the ')).click());
    await until(p, () => !document.getElementById('gate').hidden);
    let cfg;
    for (let i = 0; i < 40 && !(cfg = await api('/api/config')).collections?.some((c) => c.items.some((it) => it.target === 'trips/')); i++) await p.waitForTimeout(100);
    const byKind = cfg.collections.filter((c) => c.id !== 'starter');
    check(t, byKind.length >= 2 && byKind.every((c) => !c.parent) && byKind.some((c) => c.items.some((it) => it.target === 'trips/')), `filed by kind: ${byKind.map((c) => c.name).join(', ')} on the hub, each upload in the one of its kind`);
    await p.evaluate(() => [...document.querySelectorAll('#gate button')].find((b) => b.textContent === 'undo').click());
    for (let i = 0; i < 40 && (cfg = await api('/api/config')).collections?.length !== 1; i++) await p.waitForTimeout(100);
    check(t, cfg.collections.length === 1, 'undone in one press');
    await p.evaluate(() => [...document.querySelectorAll('#settings button')].find((b) => b.textContent === 'show the uploads').click());
    await until(p, () => document.querySelector('#tree summary[data-name="Folders"]') && !document.querySelector('#tree summary[data-name="Unfiled"]'));
    check(t, true, 'shown again: the folders are back and Unfiled gone');
    // With search to get around, the search's empty page lists the collections.
    await p.evaluate(() => [...document.querySelectorAll('#settings button')].find((b) => b.textContent === 'search to get around').click());
    await until(p, () => document.body.classList.contains('seek') && !document.getElementById('seek').hidden);   // chosen, the search opens at once, empty
    await until(p, () => { const d = document.querySelector('#seekNow details.seekSect[data-sect="colls"]'); if (d && !d.open) d.open = true; return !!d && [...d.querySelectorAll('.tag')].some((b) => b.textContent.startsWith('cs-learning')); });
    check(t, true, 'the search opened empty lists the collections');
  }],
  ['sort', async (t) => {
    // One rule over a list, kept for the place on this device; the table's headings set the same rule.
    const p = await page(t);
    // The order: the files and the folder together, by one rule.
    await api('/api/config', 'PUT', { collections: [{ id: 'c1', name: 'Maths', ts: 2, items: [{ target: 'discrete-math/' }, { target: 'linked-list.md' }, { target: 'discrete-math/lessons/4-relations.md' }, { target: 'discrete-math/lessons/5-induction.md' }, { target: 'discrete-math/lessons/6-counting.md' }] }] });
    await open(p, 'collection:c1/');
    await until(p, () => document.querySelectorAll('.pane.active .collItems .thumb[data-item]').length >= 5);
    const docs = await api('/api/docs'), changed = new Map(docs.map((d) => [d.path, d.changed]));
    const order = () => p.evaluate(() => [...document.querySelectorAll('.pane.active .collItems .thumb[data-item]')].map((r) => r.dataset.item).filter((x) => !x.endsWith('/')));
    let rows = await order();
    check(t, rows.length === 4 && rows.every((x, i) => !i || changed.get(rows[i - 1]) >= changed.get(x)), 'a collection lists newest first by default');
    await p.selectOption('.pane.active .listBar select.sortSel', 'name:desc');
    await until(p, () => document.querySelector('.pane.active .listBar select.sortSel').value === 'name:desc');
    const names = await p.evaluate(() => [...document.querySelectorAll('.pane.active .collItems > .thumbs .thumb[data-item] > b')].map((e) => (e.querySelector('.nm') || e).textContent));
    check(t, names.length === 4 && names.every((x, i) => !i || names[i - 1].localeCompare(x, undefined, { numeric: true, sensitivity: 'base' }) >= 0), 'Name, Z to A, the files under the folder’s tile: ' + names.slice(0, 3).join(' · '));
    await open(p, 'collection:c1/');
    await until(p, () => document.querySelector('.pane.active .listBar select.sortSel'));
    check(t, await p.evaluate(() => document.querySelector('.pane.active .listBar select.sortSel').value) === 'name:desc', 'kept for the place');
    // The list shows the same rule, and its heading changes it for the grid too.
    await p.evaluate(() => [...document.querySelectorAll('.pane.active .viewAs button')].find((b) => b.textContent === 'list')?.click());
    await until(p, () => document.querySelector('.pane.active table.files th[aria-sort]'));
    check(t, await p.evaluate(() => document.querySelector('.pane.active table.files th.name')?.getAttribute('aria-sort')) === 'descending', 'the list’s Name heading shows Z to A');
    await p.evaluate(() => document.querySelector('.pane.active table.files th.when button').click());
    await until(p, () => document.querySelector('.pane.active table.files th.when')?.getAttribute('aria-sort') === 'descending');
    await p.evaluate(() => [...document.querySelectorAll('.pane.active .viewAs button')].find((b) => b.textContent === 'grid')?.click());
    await until(p, () => document.querySelector('.pane.active .collItems > .thumbs'));
    check(t, await p.evaluate(() => document.querySelector('.pane.active .listBar select.sortSel').value) === 'added:desc', 'pressing Changed in the list makes the grid newest first');
    // Most notes first: a note on one of them puts it first.
    await api('/api/notes', 'POST', { doc: 'discrete-math/lessons/6-counting.md', text: 'a note for the sort' });
    await p.selectOption('.pane.active .listBar select.sortSel', 'notes:desc');
    await until(p, () => document.querySelector('.pane.active .collItems > .thumbs .thumb[data-item]')?.dataset.item === 'discrete-math/lessons/6-counting.md');
    check(t, true, 'most notes first');
    await api('/api/config', 'PUT', { collections: [] });
  }],
  ['sheets', async (t) => {
    // Sheets (13 November 2026; TODO.md, "Sheets: highlights and notes brought together"): a section of the list, a
    // sheet made from its dialog, its page (what its rule finds, laid out three ways), a press on a passage going to
    // it in its document with the way back, a note made since arriving by itself, the sheet on the hub and on a phone.
    const cfg0 = await api('/api/config'), kinds = cfg0.highlights.map((h) => h.id), [tA, tB] = kinds;
    // Two documents of its own, in a folder of their own: the sheet looks there, whatever notes other checks left elsewhere.
    const a = 'sheetdocs/top.md', b = 'sheetdocs/trip.md', n0 = (await api('/api/notes')).length;
    await fetch(base + '/api/upload?path=' + encodeURIComponent(a), { method: 'POST', body: '# top\n\nSome text to read in the first.\n' });
    await fetch(base + '/api/upload?path=' + encodeURIComponent(b), { method: 'POST', body: '# Trip notes\n\nWhere we went.\n' });
    const q1 = await api('/api/notes', 'POST', { doc: a, quote: 'Some text to read', text: 'why is this **here**?', type: tA });
    await api('/api/notes', 'POST', { doc: a, replyTo: q1.id, text: 'a reply under it' });
    await api('/api/notes', 'POST', { doc: b, quote: 'Where we went', text: '', type: tA });
    await api('/api/notes', 'POST', { doc: b, quote: 'Trip notes', text: 'of the other type', type: tB });
    const p = await page(t);
    await p.goto(base + '/');
    await until(p, () => document.querySelector('#tree summary[data-name="Sheets"]'));
    check(t, await p.evaluate(() => { const s = document.querySelector('#tree summary[data-name="Sheets"]'); return !!s.querySelector('button.plus') && !document.querySelector('#tree summary[data-name="Live"]'); }), 'the list has a Sheets section with its “+”, there before any sheet is made, and no kinds under it yet');
    // The dialog: a name, one highlight type pressed; how many it finds is said as the rule is made.
    await p.evaluate(() => document.querySelector('#tree summary[data-name="Sheets"] button.plus').click());
    await until(p, () => document.querySelector('#gate .card.sheetAsk input'));
    await p.fill('#gate .card.sheetAsk input', 'First type');
    // A place found by its name; then a type pressed.
    await p.fill('#gate .sheetPart input[aria-label="Find a place by its name"]', 'sheetdoc');
    await until(p, () => /sheetdocs/.test(document.querySelector('#gate .sheetSug')?.textContent || ''));
    await p.click('#gate .sheetSug');
    const placed = await p.evaluate(() => ({ said: document.querySelector('#gate .sheetFound').textContent, chips: document.querySelector('#gate .sheetPart:has(input[aria-label="Find a place by its name"]) .sheetChips').textContent }));
    check(t, /^3 /.test(placed.said) && /sheetdocs/.test(placed.chips), `a place typed is offered by its name, and the dialog says how many the rule finds now (“${placed.said}”, ${placed.chips})`);
    await p.evaluate(() => document.querySelector('#gate .sheetChips .tag').click());
    const one = await p.evaluate(() => ({ said: document.querySelector('#gate .sheetFound').textContent, pressed: document.querySelector('#gate .sheetChips .tag').getAttribute('aria-pressed') }));
    check(t, /^2 /.test(one.said) && one.pressed === 'true', `and again as a type is pressed (“${one.said}”)`);
    await p.click('#gate button.main');
    await until(p, () => document.querySelector('.pane.active article.sheetPage h1')?.textContent === 'First type');
    let cfg;
    const madeOf = (c) => (c.collections || []).find((x) => x.name === 'First type');
    for (let i = 0; i < 40 && !madeOf(cfg = await api('/api/config')); i++) await p.waitForTimeout(100);
    const made = madeOf(cfg);
    // Since step 7 (ORGANIZATION.md) a new sheet is a collection that shows its notes: its place what it holds.
    check(t, made?.v === 2 && made.show === 'notes' && JSON.stringify(made.notes) === JSON.stringify({ types: [tA] }) && JSON.stringify(made.rule) === JSON.stringify({ where: ['sheetdocs/'] }) && !made.group && !(cfg.sheets || []).length, `made, its page opens and it is on the hub as a collection showing its notes, its place what it holds (${JSON.stringify(made)})`);
    const sp = 'collection:' + made.id + '/';
    const shown = await p.evaluate(() => ({
      groups: [...document.querySelectorAll('.pane.active .sheetGroup > h2')].map((h) => h.textContent),
      rows: [...document.querySelectorAll('.pane.active .sheetRow')].map((r) => ({ q: r.querySelector('.quote')?.textContent || '', style: r.querySelector('.quote') && getComputedStyle(r.querySelector('.quote')).fontStyle, bold: r.querySelector('.sheetText') && getComputedStyle(r.querySelector('.sheetText')).fontWeight, strong: !!r.querySelector('.sheetText strong'), reply: r.querySelector('.sheetReply')?.textContent || '' })),
      rule: document.querySelector('.pane.active .sheetRule').textContent, count: document.querySelector('.pane.active .sheetCount').textContent,
      nav: [...document.querySelectorAll('#tree summary[data-name="Live"] ~ .kids .file')].map((r) => r.textContent),
    }));
    check(t, shown.groups.length === 2 && shown.rows.length === 2 && shown.rows[0].q === 'Some text to read' && shown.rows[0].style === 'italic' && Number(shown.rows[0].bold) >= 600 && shown.rows[0].strong && /a reply under it/.test(shown.rows[0].reply) && shown.rows[1].q === 'Where we went' && /2 passages/.test(shown.count),
      `its page: a part for each document, each passage’s words in italics, what was written in bold as markdown, the reply under it; the other type is not there (${JSON.stringify(shown)})`);
    check(t, shown.nav.length === 1 && /^First type2$/.test(shown.nav[0]), `the list has it under “Live”, with how many it finds (${shown.nav})`);
    // Laid out by type, and by date: kept on the hub.
    await p.click('.pane.active .sheetBar button[data-lay="type"]');
    await until(p, () => document.querySelectorAll('.pane.active .sheetGroup').length === 1 && document.querySelector('.pane.active .sheetBar button[data-lay="type"]').getAttribute('aria-pressed') === 'true');
    for (let i = 0; i < 40 && madeOf(cfg = await api('/api/config')).group !== 'type'; i++) await p.waitForTimeout(100);
    check(t, madeOf(cfg).group === 'type' && await p.evaluate(() => /top/i.test(document.querySelector('.pane.active .sheetRow .meta').textContent)), 'laid out by type: one part, each passage says its document, and the layout is kept on the hub');
    // A press on a passage's words: its document, the highlight, the way back to the sheet.
    await p.evaluate(() => [...document.querySelectorAll('.pane.active .sheetRow .quote')].find((x) => x.textContent === 'Where we went').click());
    await until(p, () => document.querySelector('.pane.active article h1')?.textContent === 'Trip notes' && document.querySelector('#notes .note.linkedTo'));
    check(t, await p.evaluate(() => !!document.querySelector('.pane.active mark[data-note]')), 'a press on a passage goes to it in its document, its note marked in the panel');
    await p.evaluate(() => document.querySelector('#notes .wayBack, .wayBack')?.click());
    const back = await until(p, () => document.querySelector('.pane.active article.sheetPage h1')?.textContent === 'First type', null, 4000).then(() => true, () => false);
    check(t, back, 'and the way back comes to the sheet again');
    // A highlight made since (on another device, through the hub) is on the sheet without a reload.
    if (!back) await open(p, sp);
    await api('/api/notes', 'POST', { doc: b, quote: 'Trip', text: 'made since', type: tA });
    await until(p, () => document.querySelectorAll('.pane.active .sheetRow').length === 3, null, 15000);
    check(t, true, 'a note made elsewhere since is on the open sheet by itself');
    // Its rule changed: only those with a note.
    await p.evaluate(() => [...document.querySelectorAll('.pane.active .editFront button')].find((x) => /the notes it finds/.test(x.textContent)).click());
    await until(p, () => document.querySelector('#gate .card.sheetAsk'));
    await p.evaluate(() => [...document.querySelectorAll('#gate .sheetChips .tag')].find((x) => x.textContent === 'with a note').click());
    await p.click('#gate button.main');
    await until(p, () => document.querySelectorAll('.pane.active .sheetRow').length === 2 && /with a note/.test(document.querySelector('.pane.active .sheetRule').textContent));
    check(t, true, '“the notes it finds…” narrows it, and its page says the rule in a line');
    // A sheet made on another device reaches this one; one arranged by hand is under "Curated".
    await api('/api/config', 'PUT', { sheets: [...((await api('/api/config')).sheets || []), { id: 'sElse', name: 'From elsewhere', ts: Date.now(), rule: { words: 'other type', where: ['sheetdocs/'] }, group: 'doc' }, { id: 'sCur', name: 'By hand', ts: Date.now(), rule: {}, group: 'doc', curated: true, items: [], hidden: [] }] });
    await until(p, () => document.querySelector('#tree .file[data-path="sheet:sElse/"]') && document.querySelector('#tree summary[data-name="Handpicked"] ~ .kids .file[data-path="sheet:sCur/"]'), null, 15000);
    check(t, await p.evaluate(() => /1$/.test(document.querySelector('#tree .file[data-path="sheet:sElse/"]').textContent)), 'a sheet made on another device shows in the list without a reload, with its count; a curated one under “Handpicked”');
    // On a phone: the page inside the screen, a passage a full touch target, the dialog inside the screen.
    const m = await page(t, PHONE);
    await open(m, sp);
    await until(m, () => document.querySelector('article.sheetPage .sheetRow .quote'));
    const ph = await m.evaluate(() => { const q = document.querySelector('article.sheetPage .sheetRow .quote').getBoundingClientRect(), a = document.querySelector('article.sheetPage'); return { h: q.height, right: q.right, wide: document.documentElement.scrollWidth, over: a.scrollWidth > a.clientWidth + 1 }; });
    check(t, ph.h >= 44 && ph.right <= 390 && ph.wide <= 390 && !ph.over, `on a phone the sheet is inside the screen and a passage is at least 44 px to press (${JSON.stringify(ph)})`);
    await m.evaluate(() => [...document.querySelectorAll('article.sheetPage .editFront button')].find((x) => /the notes it finds/.test(x.textContent)).click());
    await until(m, () => document.querySelector('#gate .card.sheetAsk'));
    const dlg = await m.evaluate(() => { const c = document.querySelector('#gate .card.sheetAsk').getBoundingClientRect(); return { left: c.left, right: c.right, top: c.top, bottom: c.bottom }; });
    check(t, dlg.left >= 0 && dlg.right <= 390 && dlg.top >= 0 && dlg.bottom <= 844, `and its dialog is inside the screen (${JSON.stringify(dlg)})`);
    // Deleted: asked twice, gone from the hub; the notes are where they were.
    // An old sheet moved into a collection: its id kept, the same notes found, its old address going on to it.
    await open(p, 'sheet:sElse/');
    await until(p, () => [...document.querySelectorAll('.pane.active .editFront button')].some((x) => x.textContent === 'make it a collection…'));
    const oldRows = await p.evaluate(() => [...document.querySelectorAll('.pane.active .sheetRow')].map((r) => r.dataset.id).join());
    await p.evaluate(() => [...document.querySelectorAll('.pane.active .editFront button')].find((x) => x.textContent === 'make it a collection…').click());
    await until(p, () => /notes of a collection/.test(document.querySelector('#gate')?.textContent || ''));
    await p.click('#gate button.main');
    await until(p, () => decodeURIComponent(location.search).includes('collection:sElse/') || document.querySelector('.pane.active article.sheetPage .collShow'), null, 8000);
    for (let i = 0; i < 40 && !(cfg = await api('/api/config')).collections?.some((c) => c.id === 'sElse'); i++) await p.waitForTimeout(100);
    const moved = cfg.collections.find((c) => c.id === 'sElse');
    const newRows = await p.evaluate(() => [...document.querySelectorAll('.pane.active .sheetRow')].map((r) => r.dataset.id).join());
    check(t, moved?.show === 'notes' && JSON.stringify(moved.rule) === JSON.stringify({ where: ['sheetdocs/'] }) && moved.notes?.words === 'other type' && !cfg.sheets.some((x) => x.id === 'sElse') && newRows === oldRows && newRows.length > 0, `“make it a collection…”: its id kept, its place what it holds, the same notes found (${oldRows} → ${newRows}; ${JSON.stringify(moved)})`);
    await open(p, 'sheet:sElse/');
    await until(p, () => document.querySelector('.pane.active .collShow button[data-show="notes"][aria-pressed="true"]'), null, 8000);
    check(t, true, '  and its old address goes on to the collection, showing its notes');
    // Items | Notes on its page.
    await p.click('.pane.active .collShow button[data-show="items"]');
    await until(p, () => !document.querySelector('.pane.active .sheetRow') && document.querySelector('.pane.active .collShow button[data-show="items"][aria-pressed="true"]'));
    for (let i = 0; i < 40 && (cfg = await api('/api/config')).collections.find((c) => c.id === 'sElse').show; i++) await p.waitForTimeout(100);
    check(t, !cfg.collections.find((c) => c.id === 'sElse').show, '“Items” shows what it holds, and is kept on the hub');
    await p.click('.pane.active .collShow button[data-show="notes"]');
    await until(p, () => document.querySelector('.pane.active .sheetRow'));
    // Deleted: asked twice, gone from the hub; the notes are where they were.
    await open(p, sp);
    await until(p, () => [...document.querySelectorAll('.pane.active .editFront button')].some((x) => x.textContent === 'delete collection'));
    await p.evaluate(() => [...document.querySelectorAll('.pane.active .editFront button')].find((x) => x.textContent === 'delete collection').click());
    check(t, await p.evaluate(() => /really delete/.test([...document.querySelectorAll('.pane.active .editFront button')].at(-1).textContent)), 'deleting asks again first');
    await p.evaluate(() => [...document.querySelectorAll('.pane.active .editFront button')].at(-1).click());
    for (let i = 0; i < 40 && (cfg = await api('/api/config')).collections?.some((s) => s.id === made.id); i++) await p.waitForTimeout(100);
    check(t, !cfg.collections.some((s) => s.id === made.id) && (await api('/api/notes')).length === n0 + 5, 'deleted, it is gone from the hub and every highlight and note is where it was');
  }],
  ['clips in sheets, replies on a sheet', async (t) => {
    // ORGANIZATION.md, step 7 and Section 12's steps 1 and 2: a collection that shows notes with "include clips" has each
    // clip as a passage, its text read only near the screen; sixty rows at a time; "reply" under a passage writes a
    // note that answers it (under a clip, a note on the clip) and says which page it was written on.
    rmSync(join(ws, 'Focus Aid clips', 'sheettest'), { recursive: true, force: true });   // its own folder: the fixture's clips are another check's
    const clip = (i) => `Focus Aid clips/sheettest/clip ${String(i).padStart(2, '0')}.md`;
    for (let i = 1; i <= 65; i++) await fetch(base + '/api/upload?path=' + encodeURIComponent(clip(i)), { method: 'POST', body: `---\ntitle: "Clip ${i}"\ntags: [reading]\n---\n\nThe words of clip number ${i}, on consensus.\n` });
    const hl = await api('/api/notes', 'POST', { doc: clip(2), quote: 'The words of clip number 2', text: '' });
    const was = (await api('/api/config')).collections || [];
    await api('/api/config', 'PUT', { collections: [...was.filter((c) => c.id !== 'clipsheet'), { id: 'clipsheet', name: 'Clips here', v: 2, tags: [], show: 'notes', notes: { clips: true }, rule: { where: ['Focus%20Aid%20clips/sheettest/'] }, items: [] }] });
    const p = await page(t);
    await open(p, 'collection:clipsheet/');
    await until(p, () => document.querySelectorAll('.pane.active .sheetRow.sheetClip').length > 0, undefined, 10000);
    const first = await p.evaluate(() => ({ rows: document.querySelectorAll('.pane.active .sheetRow').length, clips: document.querySelectorAll('.pane.active .sheetRow.sheetClip').length, more: document.querySelector('.pane.active .kindMore')?.textContent || '', count: document.querySelector('.pane.active .sheetCount').textContent }));
    check(t, first.rows === 60 && /show 6 more \(6 left\)/.test(first.more) && /66 passages/.test(first.count), `sixty rows at a time: 65 clips and a highlight in one (${JSON.stringify(first)})`);
    // A clip's time is its file's (the list gives seconds): this year, and found by "the last 7 days".
    const dated = await p.evaluate(() => document.querySelector('.pane.active .sheetRow.sheetClip .meta')?.textContent || '');
    const week = await api('/api/config');
    // As the reader sends it (X-Hub-Reader 6): from a sender that does not say, the hub keeps a group's notes view as stored.
    const put = await (await fetch(base + '/api/config', { method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-Hub-Reader': '6' }, body: JSON.stringify({ base: week.rev, collections: week.collections.map((c) => (c.id === 'clipsheet' ? { ...c, notes: { clips: true, days: 7 } } : c)) }) })).json();
    if (!put.collections?.some((c) => c.id === 'clipsheet' && c.notes?.days === 7)) throw new Error('the week rule not stored: ' + JSON.stringify(put).slice(0, 200));
    await p.waitForLoadState('networkidle').catch(() => {});   // nothing of the page's in flight to be cut off by the reload
    await p.reload();
    await open(p, 'collection:clipsheet/');
    await until(p, () => /the last 7 days/.test(document.querySelector('.pane.active .sheetRule')?.textContent || ''), undefined, 10000);
    const weekCount = await p.evaluate(() => document.querySelector('.pane.active .sheetCount')?.textContent || '');
    check(t, dated.includes(String(new Date().getFullYear())) && /66 passages/.test(weekCount), `a clip is dated by its file, and "the last 7 days" finds it (${JSON.stringify({ dated, weekCount })})`);
    await until(p, () => /clip number \d+, on consensus/.test(document.querySelector('.pane.active .sheetClip .sheetClipText')?.textContent || ''), undefined, 10000);
    const lazy = await p.evaluate(() => { const r = [...document.querySelectorAll('.pane.active .sheetClip .sheetClipText')]; return { firstRead: /consensus/.test(r[0].textContent), lastWaits: r.at(-1).textContent.trim() === '…', front: /title:|tags:/.test(r[0].textContent) }; });
    check(t, lazy.firstRead && lazy.lastWaits && !lazy.front, `a clip's text is read when its row is near the screen, not before; its front matter is not shown (${JSON.stringify(lazy)})`);
    await p.evaluate(() => document.querySelector('.pane.active .kindMore').click());
    await until(p, () => document.querySelectorAll('.pane.active .sheetRow').length === 66);
    check(t, true, '  “show more” draws the rest');
    // A reply under a clip.
    await p.evaluate(() => { const row = document.querySelector('.pane.active .sheetRow.sheetClip'); [...row.querySelectorAll('.meta button')].find((b) => b.textContent === 'reply').click(); });
    await until(p, () => document.querySelector('.pane.active .sheetAnswer textarea'));
    const which = await p.evaluate(() => document.querySelector('.pane.active .sheetAnswer').closest('.sheetRow').dataset.clip);
    // The page drawn again while a reply is being written (a note made on another device): the box and its words stay.
    await p.fill('.pane.active .sheetAnswer textarea', 'written under');
    await p.evaluate(() => { document.querySelector('.pane.active .sheetAnswer textarea').dataset.old = '1'; });
    const other = await api('/api/notes', 'POST', { doc: 'trips/notes.md', quote: '', text: 'made elsewhere meanwhile' });
    await until(p, () => { const a = document.querySelector('.pane.active .sheetAnswer textarea'); return !!a && !a.dataset.old; }, undefined, 10000);
    const kept = await p.evaluate(() => { const a = document.querySelector('.pane.active .sheetAnswer textarea'); return { words: a.value, row: a.closest('.sheetRow').dataset.clip, focused: document.activeElement === a }; });
    check(t, kept.words === 'written under' && kept.row === which && kept.focused, `drawn again while a reply is being written, the box opens again with its words, under its row, still focused (${JSON.stringify(kept)})`);
    await fetch(base + '/api/notes/' + other.id, { method: 'DELETE' });
    await p.fill('.pane.active .sheetAnswer textarea', 'written under the clip');
    await p.click('.pane.active .sheetAnswer button.main');
    let notes, mine;
    for (let i = 0; i < 50 && !(mine = (notes = await api('/api/notes')).find((n) => n.text === 'written under the clip')); i++) await p.waitForTimeout(100);
    check(t, mine?.doc === which && !mine.replyTo && mine.via?.sheet === 'clipsheet' && !mine.quote, `a reply under a clip is a note on the clip, saying which page it was written on (${JSON.stringify(mine)})`);
    await until(p, (w) => [...document.querySelectorAll('.pane.active .sheetRow.sheetClip')].some((r) => r.dataset.clip === w && /written under the clip/.test(r.querySelector('.sheetReply')?.textContent || '')), which, 10000);
    // Since 5 December 2026 (REVIEW.md 261) the page drawn again keeps how far "show more" went: all 66, not one more.
    check(t, await p.evaluate(() => document.querySelectorAll('.pane.active .sheetRow').length === 66), '  shown under its clip, not as a row of its own (and the rows shown before the reply are all still there)');
    // A reply under a highlight.
    await p.evaluate((id) => { const row = document.querySelector(`.pane.active .sheetRow[data-id="${id}"]`) || [...document.querySelectorAll('.pane.active .sheetRow')].find((r) => r.dataset.id === id); row.scrollIntoView(); [...row.querySelectorAll('.meta button')].find((b) => b.textContent === 'reply').click(); }, hl.id).catch(async () => { await p.evaluate(() => document.querySelector('.pane.active .kindMore')?.click()); });
    if (!(await p.$('.pane.active .sheetAnswer textarea'))) await p.evaluate((id) => { const row = [...document.querySelectorAll('.pane.active .sheetRow')].find((r) => r.dataset.id === id); [...row.querySelectorAll('.meta button')].find((b) => b.textContent === 'reply').click(); }, hl.id);
    await until(p, () => document.querySelector('.pane.active .sheetAnswer textarea'));
    await p.fill('.pane.active .sheetAnswer textarea', 'an answer to the highlight');
    await p.click('.pane.active .sheetAnswer button.main');
    for (let i = 0; i < 50 && !(mine = (await api('/api/notes')).find((n) => n.text === 'an answer to the highlight')); i++) await p.waitForTimeout(100);
    check(t, mine?.replyTo === hl.id && mine.doc === clip(2) && mine.via?.sheet === 'clipsheet', `a reply under a highlight answers it (${JSON.stringify(mine)})`);
    const left = await api('/api/config');
    await api('/api/config', 'PUT', { base: left.rev, collections: left.collections.filter((c) => c.id !== 'clipsheet') });
    for (const n of await api('/api/notes')) if (n.doc.startsWith('Focus Aid clips/sheettest/')) await fetch(base + '/api/notes/' + n.id, { method: 'DELETE' });
    rmSync(join(ws, 'Focus Aid clips', 'sheettest'), { recursive: true, force: true });   // its own folder: the fixture's clips are another check's
  }],
  // A line found's ⋯ and its menu, and its → (25 November 2026, asked: on a computer, pressing a Gauntlet page's ⋯ in the
  // search closed the search and the menu came up empty or not at all; its → and "Open beside", with the Gauntlet in
  // front on the right, put the page in place of the document read in the main pane). In Search mode and with the list.
  // Ctrl+. is the page's own full screen (25 November 2026, asked), the window's staying on Ctrl+4.
  ['page full screen key', async (t) => {
    const p = await page(t);
    await open(p, 'discrete-math/sources/1-functions-and-proofs.md');
    await p.waitForTimeout(500);
    const bare = () => p.evaluate(() => document.body.classList.contains('bare'));
    const was = await bare();
    await p.keyboard.press('Control+.');
    await until(p, (w) => document.body.classList.contains('bare') !== w, was);
    check(t, (await bare()) !== was, `Ctrl+. takes the bars away or brings them back (${was} to ${!was})`);
    await p.keyboard.press('Control+.');
    await until(p, (w) => document.body.classList.contains('bare') === w, was);
    check(t, (await bare()) === was, 'and again puts them as they were');
    check(t, await p.evaluate(() => !document.fullscreenElement), 'the window itself is not made full screen');
  }],
  ['search result menu', async (t) => {
    for (const nav of ['search', 'list']) {
      const p = await page(t);
      await p.addInitScript((n) => { try { if (!localStorage.getItem('view')) localStorage.setItem('view', JSON.stringify({ nav: n })); } catch {} }, nav);
      await open(p, 'discrete-math/sources/1-functions-and-proofs.md');
      const tabs = () => p.evaluate(() => [...document.querySelectorAll('.pane')].map((x) => [...x.querySelectorAll('.tab')].map((b) => b.title)));
      const find = async (q, end) => {
        if (nav === 'search') { await openSearch(p); await until(p, () => !document.getElementById('seek').hidden); } else await p.keyboard.press('Control+k');
        await p.fill('#find', q);
        await until(p, (e) => document.querySelector(`#found .hit[data-path$="${e}"]`), end);
        return `#found .hit[data-path$="${end}"]`;
      };
      await p.click(await find('export', 'gauntlet/export.html'));
      await until(p, () => document.querySelectorAll('.pane').length === 2);
      const before = await tabs();
      check(t, before[0].some((x) => x.endsWith('1-functions-and-proofs.md')) && before[1].some((x) => x.endsWith('export.html')), `${nav}: a Gauntlet page opens on the right (${JSON.stringify(before)})`);
      const line = await find('site', 'gauntlet/site.html');
      await p.hover(line);
      await until(p, () => !document.getElementById('itemDots').hidden);
      await p.click('#itemDots');
      await until(p, () => !document.getElementById('itemMenu').hidden).catch(() => {});
      const s = await p.evaluate(() => ({ seek: !document.getElementById('seek').hidden, found: !!document.querySelector('#found .hit[data-path$="site.html"]'), menu: [...document.querySelectorAll('#itemMenu:not([hidden]) button')].map((b) => b.textContent) }));
      check(t, s.found && (nav === 'list' || s.seek) && s.menu.includes('Open beside') && s.menu.includes('Open in a new tab'), `${nav}: the ⋯ of a line found opens its menu, the search left open (${JSON.stringify(s)})`);
      await p.locator('#itemMenu button', { hasText: 'Open beside' }).click();
      await until(p, () => [...document.querySelectorAll('.pane')][1]?.querySelectorAll('.tab').length === 2).catch(() => {});
      let now = await tabs();
      check(t, now[0].some((x) => x.endsWith('1-functions-and-proofs.md')) && now[1].some((x) => x.endsWith('export.html')) && now[1].some((x) => x.endsWith('site.html')), `${nav}: "Open beside" puts it in a tab of its own on the right, the main pane's document left (${JSON.stringify(now)})`);
      await p.evaluate(() => [...document.querySelectorAll('.pane')][1].querySelector('.tab[title$="export.html"]')?.click());
      await p.waitForTimeout(200);
      const arrow = await find('functions', '1-functions-and-proofs.md');
      await p.hover(arrow);
      await p.click(arrow + ' .sideB');
      await p.waitForTimeout(400);
      now = await tabs();
      check(t, now.flat().filter((x) => x.endsWith('1-functions-and-proofs.md')).length === 1 && now[1].some((x) => x.endsWith('site.html')), `${nav}: → on a line found for what is open goes to it, nothing taken away (${JSON.stringify(now)})`);
    }
  }],
  ['item menu', async (t) => {
    // The same few actions wherever a thing is seen: from the context menu on a computer, a long press on a phone.
    const p = await page(t);
    await api('/api/config', 'PUT', { collections: [{ id: 'c1', name: 'Maths', ts: 2, items: [{ target: 'discrete-math/' }] }] });
    await open(p, 'styled.html');
    await until(p, () => document.querySelector('#tree .file[data-path="styled.html"]'));
    await p.click('#tree .file[data-path="styled.html"]', { button: 'right' });
    await until(p, () => !document.getElementById('itemMenu').hidden);
    const lines = await p.evaluate(() => [...document.querySelectorAll('#itemMenu button')].map((b) => b.textContent));
    check(t, lines[0] === 'Open' && await p.evaluate(() => { const b = document.querySelector('#itemMenu button'); return b.classList.contains('main') && Number(getComputedStyle(b).fontWeight) >= 600; }) && lines.includes('Keep on this device') && lines.includes('Add to a collection…') && lines.includes('Tag…') && lines.includes('Download') && !lines.includes('Tags, Collections…'), 'a file’s menu, “Open” first and heavier: ' + lines.join(' · '));
    await p.evaluate(() => [...document.querySelectorAll('#itemMenu button')].find((b) => b.textContent === 'Keep on this device').click());
    await until(p, () => document.querySelector('#tree .file[data-path="styled.html"] .st.kept'));
    check(t, true, 'keep on this device from the menu keeps it');
    await p.click('#tree .file[data-path="styled.html"]', { button: 'right' });
    await until(p, () => !document.getElementById('itemMenu').hidden);
    check(t, await p.evaluate(() => [...document.querySelectorAll('#itemMenu button')].some((b) => b.textContent === 'Remove from this device')), 'kept, the menu offers to remove it');
    // On the hub's own computer (this page is its, from 127.0.0.1) "Show on this device" asks the server to show the file
    // in the file manager, where it really is.
    const shows = await p.evaluate(() => { const b = [...document.querySelectorAll('#itemMenu button')].find((x) => x.textContent === 'Show on this device'); return b ? !b.disabled : null; });
    check(t, shows === true, `on the hub's computer a file's menu offers "Show on this device" (${shows})`);
    if (!win && shows) {
      rmSync(revealed, { force: true });
      await p.evaluate(() => [...document.querySelectorAll('#itemMenu button')].find((x) => x.textContent === 'Show on this device').click());
      let got = '';
      for (let i = 0; i < 40 && !got; i++) { await p.waitForTimeout(100); got = existsSync(revealed) ? readFileSync(revealed, 'utf8') : ''; }
      check(t, got === realpathSync(join(ws, 'styled.html')), `  and the server shows it where it is (${got})`);
      await until(p, () => /Shown in /.test(document.getElementById('net')?.textContent || ''));
      check(t, true, '  and the reader says so');
      await p.click('#tree .file[data-path="styled.html"]', { button: 'right' });
      await until(p, () => !document.getElementById('itemMenu').hidden);
    }
    await p.mouse.click(3, 3);   // a press elsewhere closes it (Escape does too; with a page in a frame open, Playwright's key press did not return)
    await until(p, () => document.getElementById('itemMenu').hidden);
    // A folder's card on a collection's page: put in a collection, from the menu.
    await open(p, 'collection:c1/');
    await until(p, () => document.querySelector('.pane.active .thumb[data-item="discrete-math/"]'));
    await p.click('.pane.active .thumb[data-item="discrete-math/"]', { button: 'right' });
    await until(p, () => !document.getElementById('itemMenu').hidden);
    await p.evaluate(() => [...document.querySelectorAll('#itemMenu button')].find((b) => b.textContent === 'Add to a collection…').click());
    await until(p, () => !document.getElementById('gate').hidden && document.querySelector('#gate .chooseColl'));
    check(t, true, 'a folder’s card on a collection’s page: add to a collection… opens the chooser');
    await p.evaluate(() => document.querySelector('#gate .x')?.click());
    // The tab: the open document's menu.
    await p.click('.pane.active .tab.active', { button: 'right' });
    await until(p, () => !document.getElementById('itemMenu').hidden);
    check(t, await p.evaluate(() => [...document.querySelectorAll('#itemMenu button')].some((b) => b.textContent === 'Open')), 'a tab has the menu of what it shows');
    check(t, await p.evaluate(() => ![...document.querySelectorAll('#itemMenu button')].some((b) => b.textContent === 'Open in a new tab')), '  without "Open in a new tab": it has its tab');
    await p.mouse.click(3, 3);
    await until(p, () => document.getElementById('itemMenu').hidden);
    // "Open in a new tab": a tab of its own in the middle, after what is open there, which stays; again, another tab.
    const tabsOf = (q) => q.evaluate(() => [...document.querySelectorAll('.pane')].map((e) => [...e.querySelectorAll('.tab[title]')].map((b) => b.title)));
    const was = (await tabsOf(p))[0];
    for (const path of ['attack.md', 'fonts.pdf']) {
      await p.click(`#tree .file[data-path="${path}"]`, { button: 'right' });
      await until(p, () => !document.getElementById('itemMenu').hidden);
      await p.evaluate(() => [...document.querySelectorAll('#itemMenu button')].find((b) => b.textContent === 'Open in a new tab').click());
      await until(p, (x) => document.querySelector('.pane.active .tab.active')?.title === x, path);
    }
    const now = await tabsOf(p);
    check(t, now.length === 1 && now[0].join() === [...was, 'attack.md', 'fonts.pdf'].join(), `"Open in a new tab", twice: each a tab of its own after what was open, in the middle, none on the right (${JSON.stringify(now)})`);
    // Several picked: keep them all on this device from the bar.
    await p.evaluate(() => document.getElementById('groupBtn').click());
    await until(p, () => document.querySelectorAll('#tree .file .pickBtn').length >= 2);
    await p.evaluate(() => { for (const path of ['attack.md', 'fonts.pdf']) document.querySelector(`#tree .file[data-path="${path}"] .pickBtn`)?.click(); });
    await until(p, () => /2 picked/.test(document.getElementById('pickBar').textContent));
    await p.evaluate(() => [...document.querySelectorAll('#pickBar button')].find((b) => b.textContent === 'keep on this device').click());
    await until(p, () => document.querySelector('#tree .file[data-path="attack.md"] .st.kept') && document.querySelector('#tree .file[data-path="fonts.pdf"] .st.kept'), null, 15000);
    check(t, true, 'everything picked is kept on this device from the bar');
    await p.evaluate(() => [...document.querySelectorAll('#pickBar button')].find((b) => b.textContent === 'cancel').click());
    // A phone: a long press on a line opens its menu, "Open" first, with room for a finger; tagging and collections
    // are its one line "Tags, Collections…".
    const m = await page(t, PHONE);
    await open(m, 'collection:c1/');
    await until(m, () => document.querySelector('.pane.active .thumb[data-item="discrete-math/"]'));
    await m.evaluate(() => { const e = document.querySelector('.pane.active .thumb[data-item="discrete-math/"]'), r = e.getBoundingClientRect(); e.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch', clientX: r.left + 20, clientY: r.top + 20 })); });
    await until(m, () => !document.getElementById('itemMenu').hidden);
    const held = await m.evaluate(() => ({ lines: [...document.querySelectorAll('#itemMenu button')].map((b) => b.textContent), tall: document.querySelector('#itemMenu button').getBoundingClientRect().height, sel: document.body.classList.contains('selecting') }));
    check(t, held.tall >= 40 && !held.sel && held.lines[0] === 'Open' && held.lines.includes('Tags, Collections…') && !held.lines.includes('Tag…') && !held.lines.includes('Add to a collection…'), `a long press on a phone opens the line's menu, nothing selected: “Open” first, “Tags, Collections…” for tags and collections, its lines 40 px or taller (${held.lines.join(' · ')})`);
    check(t, await m.evaluate(() => { const e = document.querySelector('.pane.active .thumb[data-item="discrete-math/"]'); return getComputedStyle(e).userSelect === 'none' && getComputedStyle(e.querySelector('*') || e).userSelect === 'none'; }), '  and the press selects none of its text (no iOS selection or callout over it)');
    const mWas = (await tabsOf(m))[0];
    await m.evaluate(() => [...document.querySelectorAll('#itemMenu button')].find((b) => b.textContent === 'Open in a new tab').click());
    await until(m, (n) => document.querySelectorAll('.pane .tab[title]').length > n, mWas.length);
    const mNow = await tabsOf(m);
    check(t, mNow.length === 1 && mNow[0].length === mWas.length + 1 && mNow[0].slice(0, -1).join() === mWas.join(), `on a phone, "Open in a new tab" adds a tab after the open one (${JSON.stringify(mNow)})`);
    await api('/api/config', 'PUT', { collections: [] });
  }],
  ['keep a tag', async (t) => {
    // A tag's chip has the item menu too (right click; a long press on a phone): its page, and everything under it kept
    // on this device in one press, or the copies removed (asked twice). Its list in the nav offers the same keep. On a
    // phone nothing in the nav is selected by a press, and the finger lifted after the long press does not also press
    // the chip (which would open or close its list).
    await api('/api/config', 'PUT', { tags: [{ tag: 'trip', ts: 1, items: [{ label: 'Attack', target: 'attack.md' }, { label: 'Fonts', target: 'fonts.pdf' }] }] });
    const p = await page(t);
    await open(p, 'styled.html');
    const chip = '#tree .sect.group .tag[data-chip="trip"]';
    const menuOn = async (q, sel, how) => {
      await until(q, (c) => document.querySelector(c), sel);
      await q.evaluate(([c, h]) => { const e = document.querySelector(c), r = e.getBoundingClientRect(), at = { bubbles: true, cancelable: true, clientX: r.left + 4, clientY: r.top + 4 }; e.dispatchEvent(h === 'touch' ? new PointerEvent('pointerdown', { ...at, pointerType: 'touch' }) : new MouseEvent('contextmenu', at)); }, [sel, how]);
      await until(q, () => !document.getElementById('itemMenu').hidden);
      return q.evaluate(() => [...document.querySelectorAll('#itemMenu button')].map((b) => b.textContent));
    };
    const press = (q, label) => q.evaluate((l) => [...document.querySelectorAll('#itemMenu button')].find((b) => b.textContent.startsWith(l)).click(), label);
    let menu = await menuOn(p, chip);
    check(t, menu[0] === 'Open' && menu.includes('Keep all of it on this device (2)'), `a tag's chip has its menu: “Open” (its page) first, keep all of it (${menu.join(' | ')})`);
    await p.evaluate(() => document.querySelector('#itemMenu button').click());
    await until(p, () => document.querySelector('.pane.active article h1')?.textContent === '#trip');
    check(t, true, '  its page opens from it');
    menu = await menuOn(p, chip);
    await press(p, 'Keep all of it on this device');
    await pressTag(p, 'trip');
    await until(p, () => /all 2 on this device/.test(document.querySelector('#tree .sect.group .group-foot')?.textContent || ''), null, 30000);
    check(t, true, '  both files under it kept on this device, the nav says so under its list');
    menu = await menuOn(p, chip);
    check(t, menu.includes('Remove the copies from this device'), `  then its menu offers to remove the copies (${menu.join(' | ')})`);
    await press(p, 'Remove the copies from this device');
    await p.waitForTimeout(300);
    check(t, /sure\?/.test(await p.evaluate(() => [...document.querySelectorAll('#itemMenu button')].find((b) => b.textContent.startsWith('Remove'))?.textContent || '')), '  one press only asks');
    await press(p, 'Remove the copies from this device');
    await until(p, () => /keep all of it on this device \(2\)/.test(document.querySelector('#tree .sect.group .group-foot')?.textContent || ''), null, 15000);
    check(t, true, '  the second removes them, and the list in the nav offers to keep them again');
    await p.evaluate(() => [...document.querySelectorAll('#tree .group-foot .qlink')].find((b) => /^keep all/.test(b.textContent)).click());
    await until(p, () => /all 2 on this device/.test(document.querySelector('#tree .sect.group .group-foot')?.textContent || ''), null, 30000);
    check(t, true, '  kept again from the nav, in one press');
    // A phone.
    const m = await page(t, PHONE);
    await open(m, 'styled.html');
    const sel = await m.evaluate(() => [document.getElementById('side'), document.querySelector('#tree summary, #tree .file'), document.querySelector('.tag[data-chip]')].map((e) => e && getComputedStyle(e).userSelect));
    check(t, sel.every((x) => x === 'none'), `on a phone the nav and the tags' chips select no text (${sel})`);
    await m.evaluate(() => { for (const d of document.querySelectorAll('#tree details.nav-tags')) d.open = true; });
    const was = await m.evaluate((c) => document.querySelector(c)?.getAttribute('aria-expanded'), chip);
    menu = await menuOn(m, chip, 'touch');
    await m.evaluate((c) => document.querySelector(c).click(), chip);   // the finger lifted
    await m.waitForTimeout(200);
    check(t, menu[0] === 'Open' && await m.evaluate((c) => document.querySelector(c)?.getAttribute('aria-expanded'), chip) === was, `  a long press on a chip opens its menu, and lifting the finger leaves its list as it was (${was})`);
    await api('/api/config', 'PUT', { tags: [] });
  }],
  ['a tag’s list scrolls by itself', async (t) => {
    // A tag pressed, in the file list and in the front page's Tags box: the marks go onto one line scrolled sideways
    // (the one pressed in sight), and what is under it is a list of its own, scrolled by itself and no taller than its
    // limit, its foot under it; where it was scrolled to outlasts a redraw (a line kept draws the list again). And the
    // "Collections" line of the file list has a menu on a right click.
    const mds = readdirSync(ws, { recursive: true }).map((f) => String(f).replaceAll('\\', '/')).filter((f) => f.endsWith('.md') && !f.startsWith('Focus Aid') && !f.startsWith('notes/')).slice(0, 30);
    // extra00 is the oldest tag but had something put under it last (the item's own ts): open, it leads the line.
    const many = Array.from({ length: 24 }, (_, i) => ({ tag: 'extra' + String(i).padStart(2, '0'), ts: i + 2, items: [{ label: 'Attack', target: 'attack.md', ...(i ? {} : { ts: 1000 }) }] }));
    await api('/api/config', 'PUT', { tags: [...many, { tag: 'zlong', ts: 1, items: mds.map((f) => ({ label: f, target: f.split('/').map(encodeURIComponent).join('/') })) }] });
    for (const [name, opts] of [['a computer', COMPUTER], ['a phone', PHONE]]) {
      const p = await page(t, opts);
      await open(p, 'styled.html');
      if (opts === PHONE) await p.click('#mFiles');
      await openTagFolds(p);
      const cloud = await p.evaluate(() => { const b = document.querySelector('#tree .sect.group .tags'); return { wraps: getComputedStyle(b).flexWrap, one: b.classList.contains('one-row') }; });
      check(t, cloud.wraps === 'wrap' && !cloud.one, `${name}: no tag pressed, the marks wrap as before`);
      if (opts === COMPUTER) {
        const closed = await p.evaluate(() => [...document.querySelector('#tree .sect.group .tags').children].map((b) => b.dataset.chip));   // the Tags fold, not the clips' one
        check(t, closed.slice(0, 3).join() === 'extra00,extra23,extra22' && closed.at(-1) === 'zlong', `${name}: none pressed, the marks run from the tag last added to too (${closed.slice(0, 3)} … ${closed.at(-1)})`);
      }
      await pressTag(p, 'zlong');
      await until(p, () => document.querySelectorAll('#tree .tag-open .tag-items .file').length >= 20);
      await p.waitForTimeout(150);
      const nav = () => p.evaluate(() => {
        const bar = document.querySelector('#tree .sect.group .tags.one-row'), mark = bar?.querySelector('.tag[aria-expanded="true"]'), list = document.querySelector('#tree .tag-open .tag-items'), foot = document.querySelector('#tree .tag-open > .group-foot');
        if (!bar || !mark || !list || !foot) return null;
        const a = bar.getBoundingClientRect(), m = mark.getBoundingClientRect(), l = list.getBoundingClientRect(), tops = new Set([...bar.children].map((c) => Math.round(c.getBoundingClientRect().top)));
        return { lines: tops.size, sideways: bar.scrollWidth > bar.clientWidth, seen: m.left >= a.left - 1 && m.right <= a.right + 1, scrolls: list.scrollHeight > list.clientHeight + 20, tall: l.height, limit: Math.min(21 * 16, innerHeight * 0.45) + 3, footUnder: foot.getBoundingClientRect().top >= l.bottom - 1, footIn: list.contains(foot), top: list.scrollTop };
      });
      let n = await nav();
      check(t, n && n.lines === 1 && n.sideways && n.seen, `${name}: a tag pressed, the marks are one line scrolled sideways with the one pressed in sight`);
      if (opts === COMPUTER) {
        const order = await p.evaluate(() => [...document.querySelectorAll('#tree .sect.group .tags.one-row > .tag')].map((b) => b.dataset.chip));
        check(t, order.slice(0, 4).join() === 'extra00,extra23,extra22,extra21' && order.at(-1) === 'zlong', `${name}: open, the marks run from the tag last added to (an item's own time, else the tag's) (${order.slice(0, 4)} … ${order.at(-1)})`);
      }
      check(t, n && n.scrolls && n.tall <= n.limit && n.footUnder && !n.footIn, `${name}: what is under it is a list of its own, scrolled by itself, its foot under it (${Math.round(n?.tall)}px)`);
      // Scrolled down, then a line kept (which draws the list again): it is where it was.
      await p.evaluate(() => { const l = document.querySelector('#tree .tag-open .tag-items'); l.scrollTop = 200; l.dispatchEvent(new Event('scroll')); });
      await p.evaluate(() => { const l = document.querySelector('#tree .tag-open .tag-items'); l.dataset.old = '1'; [...l.querySelectorAll('.file .st')].find((b) => { const r = b.getBoundingClientRect(), q = l.getBoundingClientRect(); return r.top > q.top && r.bottom < q.bottom; }).click(); });
      await until(p, () => { const l = document.querySelector('#tree .tag-open .tag-items'); return l && !l.dataset.old && l.scrollTop > 150; }).catch(() => {});
      await until(p, () => Math.abs((document.querySelector('#tree .tag-open .tag-items')?.scrollTop ?? 0) - 200) < 30, null, 3000).catch(() => {});
      n = await nav();
      check(t, n && Math.abs(n.top - 200) < 30, `${name}: the list is where it was scrolled to after a line is kept (${n?.top})`);
      // Another tag pressed: its list from the top, and its mark in sight.
      await pressTag(p, 'extra20');
      await p.waitForTimeout(150);
      n = await nav();
      check(t, n && n.seen && n.top === 0 && !n.scrolls, `${name}: another tag pressed is in sight on the line, its short list not scrolled`);
      await pressTag(p, 'zlong');
      // The front page's box.
      await open(p, (await api('/api/config')).front);
      await until(p, () => document.querySelector('.latest.tagbox summary'));
      if (!(await p.evaluate(() => document.querySelector('.latest.tagbox details')?.open))) await p.click('.latest.tagbox summary');
      // Since 5 December 2026 (REVIEW.md 264) a press changes only the list under the marks: the marks stay a cloud, the
      // one pressed where it was; 18 marks, then "more…"; a tag's first 8 lines, then "show more"; nothing scrolls by itself.
      await until(p, () => document.querySelector('.latest.tagbox .chips .tagMoreMarks'));
      const few = await p.evaluate(() => ({ n: document.querySelectorAll('.latest.tagbox .chips button[data-tag]').length, last: !!document.querySelector('.latest.tagbox .chips button[data-tag="zlong"]'), more: document.querySelector('.latest.tagbox .tagMoreMarks').textContent }));
      check(t, few.n === 18 && !few.last && /^\d+ more…$/.test(few.more), `${name}: the front page’s Tags box shows 18 marks and "more…" for the rest (${JSON.stringify(few)})`);
      await p.evaluate(() => document.querySelector('.latest.tagbox .tagMoreMarks').click());
      await until(p, () => document.querySelector('.latest.tagbox .chips button[data-tag="zlong"]'));
      const place = () => p.evaluate(() => { const r = document.querySelector('.latest.tagbox .chips button[data-tag="zlong"]').getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top)].join(); });
      const was = await place(), first = await p.evaluate(() => document.querySelector('.latest.tagbox .chips button'));
      await p.evaluate(() => { window.__first = document.querySelector('.latest.tagbox .chips button'); document.querySelector('.latest.tagbox .chips button[data-tag="zlong"]').click(); });
      await until(p, () => document.querySelectorAll('.latest.tagbox .tag-items .tick').length === 8);
      await p.waitForTimeout(150);
      const f = await p.evaluate(() => {
        const box = document.querySelector('.latest.tagbox'), bar = box.querySelector('.chips'), mark = bar?.querySelector('[aria-pressed="true"]'), list = box.querySelector('.tag-items'), foot = box.querySelector('.listing > .foot'), more = foot?.querySelector('.tagMoreLines');
        if (!bar || !mark || !list || !foot) return null;
        const scrolls = (n) => n.scrollHeight > n.clientHeight + 1 && getComputedStyle(n).overflowY !== 'visible';
        return { cloud: getComputedStyle(bar).flexWrap === 'wrap' && !bar.classList.contains('one-row'), same: window.__first === bar.querySelector('button'), head: box.querySelector('.tagHead b')?.textContent, lines: list.children.length, more: more?.textContent || '', footUnder: foot.getBoundingClientRect().top >= list.getBoundingClientRect().bottom - 1, scrolls: [box, bar, list].map(scrolls).join(), wide: document.documentElement.scrollWidth > innerWidth + 1 };
      });
      check(t, f && f.cloud && f.same && (await place()) === was && f.head === '#zlong' && f.lines === 8 && /^show 8 more \(\d+ left\)$/.test(f.more) && f.footUnder && f.scrolls === 'false,false,false' && !f.wide, `${name}: a tag pressed there: the marks are not drawn again and the one pressed stays where it was, its first 8 lines under them, nothing scrolled by itself (${JSON.stringify(f)})`);
      await p.evaluate(() => document.querySelector('.latest.tagbox .tagMoreLines').click());
      await until(p, () => document.querySelectorAll('.latest.tagbox .tag-items .tick').length === 16);
      check(t, (await place()) === was, `${name}: "show more" adds 8 lines, the marks where they were`);
      await p.evaluate(() => document.querySelector('.latest.tagbox .tagHead button').click());
      await until(p, () => !document.querySelector('.latest.tagbox .tag-items') && !document.querySelector('.latest.tagbox .chips [aria-pressed="true"]'));
      if (opts !== COMPUTER) continue;
      // The "Collections" line: a right click gives the reader's menu, not the browser's.
      await until(p, () => document.querySelector('#tree summary[data-colls]'));
      const stopped = await p.evaluate(() => { const e = document.querySelector('#tree summary[data-colls]'), r = e.getBoundingClientRect(); return !e.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 30, clientY: r.top + 6 })); });
      const lines = await p.evaluate(() => document.getElementById('itemMenu').hidden ? [] : [...document.querySelectorAll('#itemMenu button')].map((b) => b.textContent));
      check(t, stopped && lines[0] === 'New collection…' && lines.length >= 2, `the Collections line has a menu on a right click (${lines.join(', ')})`);
      await p.evaluate(() => [...document.querySelectorAll('#itemMenu button')][0].click());
      await until(p, () => !document.getElementById('gate').hidden);
      check(t, await p.evaluate(() => document.getElementById('itemMenu').hidden && !!document.querySelector('#gate input')), '  “New collection…” asks for its name');
    }
  }],
  ['picking from a tag', async (t) => {
    // What is under a tag in the file list can be picked into a new one: the line's "open on right" is a small arrow at
    // its end, and while picking the "+" takes its place (REVIEW.md 75).
    await api('/api/config', 'PUT', { tags: [{ tag: 'fav', ts: 1, items: [{ label: 'Attack', target: 'attack.md', ts: 1 }, { label: 'Fonts', target: 'fonts.pdf', ts: 1 }] }] });
    const p = await page(t);
    await open(p, 'attack.md');
    await pressTag(p, 'fav');
    // Measured inside the wait: the list is drawn once more as the hub's word of the changed tags comes back.
    const row = await (await until(p, () => { if (document.querySelectorAll('#tree .sect.group .kids .file').length !== 2) return null; const r = document.querySelector('#tree .sect.group .kids .file'), b = r.querySelector('.sideB'); return { arrow: b?.textContent, label: b?.getAttribute('aria-label'), name: r.querySelector('.name').getBoundingClientRect().width, all: r.getBoundingClientRect().width, side: b.getBoundingClientRect().width }; })).jsonValue();
    check(t, row.arrow === '\u2192' && /right|other pane/.test(row.label) && row.side <= 24, `open on right is a small arrow on a line under a tag (${JSON.stringify(row)})`);
    await p.evaluate(() => document.getElementById('groupBtn').click());
    await until(p, () => document.querySelectorAll('#tree .sect.group .kids .file .pickBtn').length === 2);
    check(t, await p.evaluate(() => [...document.querySelectorAll('#tree .sect.group .kids .file .sideB')].every((b) => !b.offsetWidth)), 'while picking, the arrow gives its place to the +');
    await p.evaluate(() => { for (const b of document.querySelectorAll('#tree .sect.group .kids .file .pickBtn')) b.click(); });
    await until(p, () => /2 picked/.test(document.getElementById('pickBar').textContent));
    await p.fill('#pickBar input', 'reading');
    await p.evaluate(() => [...document.querySelectorAll('#pickBar button')].find((b) => b.textContent === 'save').click());
    let tag;
    for (let i = 0; i < 40 && !tag; i++) { await p.waitForTimeout(100); tag = ((await api('/api/config')).tags || []).find((g) => g.tag === 'reading'); }
    check(t, tag && ['attack.md', 'fonts.pdf'].every((x) => tag.items.some((it) => it.target === x)), `what is under #fav is picked into a new tag (${JSON.stringify(tag?.items)})`);
    await api('/api/config', 'PUT', { tags: [] });
  }],
  ['a tag\'s lines', async (t) => {
    // A line under a tag in the file list and the front page's #fav: kept here or not, and open on the right; nothing
    // there takes it out from under the tag. Its page (from the list's "its page"): download, keep, →, and "remove…"
    // asked twice. "add…" picks straight into the tag. The item menu's "Take out of #tag" asks twice (REVIEW.md 76, 77).
    await api('/api/config', 'PUT', { tags: [{ tag: 'fav', ts: 1, items: [{ label: 'Attack', target: 'attack.md' }, { label: 'Fonts', target: 'fonts.pdf' }, { label: 'trips', target: 'trips/' }] }] });
    const p = await page(t), fav = async () => (await api('/api/config')).tags.find((g) => g.tag === 'fav');
    const waitFav = async (ok) => { let g; for (let i = 0; i < 40; i++) { g = await fav(); if (ok(g)) break; await p.waitForTimeout(100); } return g; };
    await open(p, 'styled.html');
    await pressTag(p, 'fav');
    await until(p, () => document.querySelectorAll('#tree .sect.group .kids .file').length === 3);
    const has = await p.evaluate(() => [...document.querySelectorAll('#tree .sect.group .kids .file')].map((r) => [r.dataset.target, [...r.querySelectorAll('a, button')].map((b) => b.classList[b.classList.length - 1])]));
    check(t, JSON.stringify(has) === JSON.stringify([['attack.md', ['st', 'sideB']], ['fonts.pdf', ['st', 'sideB']], ['trips/', ['sideB']]]), `in the file list, a file under a tag has keep and →, a folder →; nothing to take it out (${JSON.stringify(has)})`);
    const line = '#tree .sect.group .kids .file[data-target="attack.md"]';
    await p.click(`${line} .st`);
    await until(p, (l) => document.querySelector(l + ' .st.kept'), line, 15000);
    await p.click(`${line} .st`);
    await until(p, (l) => document.querySelector(l + ' .st') && !document.querySelector(l + ' .st.kept'), line);
    check(t, true, 'kept on this device from the line, and the copy removed');
    await p.click(line, { button: 'right' });
    await until(p, () => !document.getElementById('itemMenu').hidden);
    check(t, await p.evaluate(() => [...document.querySelectorAll('#itemMenu button')].at(-1).textContent) === 'Take out of #fav', 'its menu ends with taking it out of the tag');
    await p.evaluate(() => [...document.querySelectorAll('#itemMenu button')].at(-1).click());
    await p.waitForTimeout(400);
    check(t, (await fav()).items.length === 3 && await p.evaluate(() => /sure\?/.test([...document.querySelectorAll('#itemMenu button')].at(-1)?.textContent || '')), '  one press only asks');
    await p.evaluate(() => [...document.querySelectorAll('#itemMenu button')].at(-1).click());
    check(t, (await waitFav((g) => g.items.length === 2)).items.every((it) => it.target !== 'attack.md'), '  the second takes it out, on the hub');
    // Its page.
    await until(p, () => [...document.querySelectorAll('#tree .group-foot .qlink')].some((b) => b.textContent === 'its page'));
    await p.evaluate(() => [...document.querySelectorAll('#tree .group-foot .qlink')].find((b) => b.textContent === 'its page').click());
    await until(p, () => document.querySelector('.pane.active article h1')?.textContent === '#fav' && document.querySelectorAll('.pane.active .tagItems tbody tr').length === 2);
    const row = '.pane.active .tagItems tbody tr[data-target="fonts.pdf"]';
    // A table by default since 24 November 2026 (asked): a line with its picture, name, kind, size, date, keep and remove….
    const parts = await p.evaluate((r) => [...document.querySelector(r).querySelectorAll('a, button')].map((b) => b.classList[b.classList.length - 1]), row);
    check(t, parts.at(-1) === 'untag' && parts.length === 3 && parts[0] === 'editB', `a tag has its own page: each line with ✎ (its line in Organize), keep and remove… (${parts})`);
    await p.click(`${row} .untag`);
    await p.waitForTimeout(400);
    check(t, (await fav()).items.length === 2 && /remove from #fav\?/.test(await p.textContent(`${row} .untag`)), '  remove… asks first');
    await p.click(`${row} .untag`);
    check(t, (await waitFav((g) => g.items.length === 1)).items[0].target === 'trips/', '  and then takes it out, on the hub');
    await until(p, () => document.querySelectorAll('.pane.active .tagItems tbody tr').length === 1);
    await p.click('.pane.active .tagItems tbody tr .untag');
    await p.click('.pane.active .tagItems tbody tr .untag');
    const empty = await waitFav((g) => g && !g.items.length);
    check(t, empty && !empty.items.length && await p.evaluate(() => document.querySelector('.pane.active article h1')?.textContent === '#fav'), 'taken out to the last, the tag and its page stay');
    // "add things…" on its page: picking straight into the tag.
    await p.evaluate(() => [...document.querySelectorAll('.pane.active .editFront button')].find((b) => b.textContent === 'add things…').click());
    await until(p, () => !document.getElementById('pickBar').hidden && /Press \+ on what goes under #fav/.test(document.getElementById('pickBar').textContent) && document.querySelector('#pickBar input').hidden);
    await until(p, () => document.querySelector('#tree .file[data-path="attack.md"] .pickBtn'));
    await p.click('#tree .file[data-path="attack.md"] .pickBtn');
    await p.evaluate(() => [...document.querySelectorAll('#pickBar button')].find((b) => b.textContent === 'add to it').click());
    check(t, (await waitFav((g) => g.items.length === 1)).items[0]?.target === 'attack.md', '“add things…” on the page: + on a file and “add to it” puts it under the tag');
    await until(p, () => document.querySelectorAll('.pane.active .tagItems tbody tr').length === 1);
    // The front page's #fav: keep and → only.
    await open(p, (await api('/api/config')).front);
    await until(p, () => document.querySelector('.latest.tagbox summary'));
    if (!(await p.evaluate(() => document.querySelector('.latest.tagbox details')?.open))) await p.click('.latest.tagbox summary');
    if (!(await p.evaluate(() => document.querySelector('.latest.tagbox .chips button[data-tag="fav"][aria-pressed="true"]')))) await p.click('.latest.tagbox .chips button[data-tag="fav"]');
    await until(p, () => document.querySelector('.latest.tagbox .tick.tagged[data-target="attack.md"] .st'));
    check(t, await p.evaluate(() => [...document.querySelectorAll('.latest.tagbox .tick.tagged .acts > *')].map((b) => b.classList[b.classList.length - 1]).join()) === 'st,sideB', 'the front page’s #fav: keep and → only');
    // Rename, then delete, from its page.
    await open(p, 'tag:fav/');
    await until(p, () => document.querySelector('.pane.active article h1')?.textContent === '#fav');
    await p.evaluate(() => [...document.querySelectorAll('.pane.active .editFront button')].find((b) => b.textContent === 'rename…').click());
    await until(p, () => !document.getElementById('gate').hidden);
    await p.fill('#gate input', 'kept close');
    await p.click('#gate button.main');
    await until(p, () => document.querySelector('.pane.active article h1')?.textContent === '#kept-close');
    const named = await waitFav(() => true).then(async () => (await api('/api/config')).tags);
    check(t, named.length === 1 && named[0].tag === 'kept-close' && named[0].items[0].target === 'attack.md', `renamed, what is under it kept and its page followed (${JSON.stringify(named)})`);
    const del = () => p.evaluate(() => [...document.querySelectorAll('.pane.active .editFront button')].find((b) => /delete tag|really delete/.test(b.textContent)).click());
    await del();
    await p.waitForTimeout(300);
    check(t, (await api('/api/config')).tags.length === 1, '  delete tag asks first');
    await del();
    let gone;
    for (let i = 0; i < 40 && !gone; i++) { await p.waitForTimeout(100); gone = !(await api('/api/config')).tags.length; }
    check(t, gone && await p.evaluate(() => !location.search.includes('tag%3A') && document.querySelector('.pane.active article h1')?.textContent !== '#kept-close'), '  and then it is gone, and its page with it');
    await api('/api/config', 'PUT', { tags: [] });
  }],
  ['tag a document', async (t) => {
    // "#…" beside #fav: type, the tags there are offered as it is typed, Enter puts what is open under the one chosen
    // (or a new one); what it is under already is said (REVIEW.md 77).
    await api('/api/config', 'PUT', { tags: [{ tag: 'reading', ts: 5, items: [] }, { tag: 'review', ts: 4, items: [{ label: 'Fonts', target: 'fonts.pdf' }] }, { tag: 'later', ts: 3, items: [] }] });
    const p = await page(t);
    await open(p, 'attack.md');
    await until(p, () => document.querySelector('#tagBtn') && !document.querySelector('#tagBtn').disabled);
    await p.click('#tagBtn');
    await until(p, () => !document.getElementById('tagAsk').hidden && document.activeElement === document.querySelector('#tagAsk input'));
    const sugs = () => p.evaluate(() => [...document.querySelectorAll('#tagAsk .tagSug')].map((b) => b.firstChild.textContent));
    const first = await sugs();
    await p.keyboard.type('re');
    await until(p, () => document.querySelectorAll('#tagAsk .tagSug').length === 3);
    const typed = await sugs();
    check(t, first.slice(0, 4).join() === '#fav,#reading,#review,#later' && typed.join() === '#review,#reading,#re', `#fav first, then the tags there are, the latest first; narrowed as it is typed (the shorter name first where they match alike: js/tagsuggest.js), a new one of the name last (${first} → ${typed})`);
    await p.keyboard.type('a');
    await until(p, () => document.querySelectorAll('#tagAsk .tagSug').length === 2);
    await p.keyboard.press('Enter');
    let tags;
    for (let i = 0; i < 40; i++) { await p.waitForTimeout(100); tags = (await api('/api/config')).tags; if (tags.find((g) => g.tag === 'reading').items.length) break; }
    check(t, tags.find((g) => g.tag === 'reading').items.some((it) => it.target === 'attack.md'), 'Enter puts the document under the one offered');
    check(t, typeof tags.find((g) => g.tag === 'reading').items.find((it) => it.target === 'attack.md')?.ts === 'number', '  with when it was put there, which the hub keeps');
    await p.keyboard.type('brand new');
    await until(p, () => /new tag/.test(document.querySelector('#tagAsk .tagSug[aria-selected="true"]')?.textContent || ''));
    await p.keyboard.press('Enter');
    for (let i = 0; i < 40; i++) { await p.waitForTimeout(100); tags = (await api('/api/config')).tags; if (tags.some((g) => g.tag === 'brand-new')) break; }
    check(t, tags.find((g) => g.tag === 'brand-new')?.items[0]?.target === 'attack.md', 'a name not used yet makes the tag, with the document under it');
    const said = await p.textContent('#tagAsk .tagSaid');
    check(t, /#reading/.test(said) && /#brand-new/.test(said), `the box says what it is under now (${said})`);
    await p.keyboard.type('read');
    await until(p, () => /under it already/.test(document.querySelector('#tagAsk .tagSug')?.textContent || ''));
    check(t, true, '  and a tag it is under already is marked so');
    await p.keyboard.press('Escape');
    await until(p, () => document.getElementById('tagAsk').hidden);
    // Many long names: each line as tall as its words, none running over the next (19 November 2026).
    await api('/api/config', 'PUT', { tags: Array.from({ length: 14 }, (_, i) => ({ tag: `a-rather-long-tag-name-that-wraps-onto-two-lines-${i}`, ts: i, items: [] })) });
    const q = await page(t);
    await open(q, 'attack.md');
    await until(q, () => document.querySelector('#tagBtn') && !document.querySelector('#tagBtn').disabled);
    await q.click('#tagBtn');
    await until(q, () => document.querySelectorAll('#tagAsk .tagSug').length >= 5);
    const lines = await q.evaluate(() => [...document.querySelectorAll('#tagAsk .tagSug')].map((b) => { const r = b.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, cut: b.scrollHeight > b.clientHeight + 1 }; }));
    check(t, lines.every((l, i) => !l.cut && (!i || l.top >= lines[i - 1].bottom - 1)), `  a long name keeps its line whole and runs over no other (${lines.filter((l) => l.cut).length} cut)`);
    await q.keyboard.press('Escape');
    // On a phone, from the page's ⋯: Tag… opens the same box.
    const m = await page(t, PHONE);
    await open(m, 'styled.html');
    await m.click('#mMore');
    await until(m, () => [...document.querySelectorAll('#itemMenu button')].some((b) => b.textContent === 'Tag…'));
    await m.evaluate(() => [...document.querySelectorAll('#itemMenu button')].find((b) => b.textContent === 'Tag…').click());
    await until(m, () => !document.getElementById('tagAsk').hidden);
    const box = await m.evaluate(() => { const r = document.getElementById('tagAsk').getBoundingClientRect(); return [r.left, r.right, innerWidth]; });
    check(t, box[0] >= 0 && box[1] <= box[2], `on a phone, Tag… in ⋯ opens the box, inside the screen (${box})`);
    await api('/api/config', 'PUT', { tags: [] });
  }],
  ['a file does not take its folder’s picture', async (t) => {
    // 14 November 2026 (asked): a file with no thumbnail of its own showed the picture in its folder, so one album cover
    // in a folder made every paper there look like a track of it. Now: its own, or the sign of its kind. A track in an
    // album (a folder of nothing but sound beside its pictures) still has the album's, and the folder its picture.
    // On the inbox's page they are cards, under the line of the upload they came in or loose (1 December 2026); since 3
    // December songs are not on it (one Music card), so the tracks are seen under a tag; the folder's own picture is seen
    // on a collection's page, as a tile.
    const m = await page(t, PHONE);
    await open(m, 'inbox/');
    const cards = async (folder) => {
      await until(m, (f) => { for (const b of document.querySelectorAll('.pane.active .inboxMore')) b.click(); return document.querySelector(`.pane.active article .thumb[data-path^="${f}/"]`); }, folder);
      return (want) => m.evaluate(([f, want]) => { for (const b of document.querySelectorAll('.pane.active .inboxMore')) b.click(); const o = {}; const cs = [...document.querySelectorAll(`.pane.active article .thumb[data-path^="${f}/"]`)]; for (const c of cs) { const i = c.querySelector('img'); o[c.dataset.path.split('/').pop()] = i ? (i.naturalWidth > 0 ? (i.classList.contains('page') ? 'page' : 'picture') : 'loading') : c.querySelector('svg') ? 'sign' : 'none'; } if (!want) return o; cs.find((c) => o[c.dataset.path.split('/').pop()] !== want[c.dataset.path.split('/').pop()])?.scrollIntoView({ block: 'center' }); return Object.entries(want).every(([k, v]) => o[k] === v); }, [folder, want]);
    };
    const mixed = await cards("inbox/mixbox"), wantMixed = { 'paper.pdf': 'sign', 'jotting.md': 'page' };
    await until(m, () => { for (const b of document.querySelectorAll('.pane.active .inboxMore')) b.click(); const c = document.querySelector('.pane.active article .thumb[data-path$="mixbox/jotting.md"]'); c?.scrollIntoView({ block: 'center' }); return c?.querySelector('img.page'); }, null, 15000).catch(() => {});
    for (const f of ['paper.pdf', 'jotting.md']) { await m.evaluate((f) => document.querySelector(`.pane.active article .thumb[data-path="inbox/mixbox/${f}"]`)?.scrollIntoView({ block: 'center' }), f); await m.waitForTimeout(500); }   // each seen, so a borrowed picture would be asked for
    await m.waitForTimeout(1500);   // time for a borrowed picture to arrive, were one still asked for
    for (let i = 0; i < 20 && !(await mixed(wantMixed)); i++) await m.waitForTimeout(500);   // each card brought into sight in turn: a picture is drawn only once seen
    check(t, await mixed(wantMixed), `beside a picture, a paper that will not open keeps the sign of its kind, and a note is drawn small (${JSON.stringify(await mixed())})`);
    await api('/api/config', 'PUT', { collections: [{ id: 'fpic', name: 'Folder picture', ts: 1, items: [{ target: 'inbox/mixbox/', ts: 1 }] }] });
    await open(m, 'collection:fpic/');
    await until(m, () => { const t = document.querySelector('.pane.active .thumb[data-item="inbox/mixbox/"]'); t?.scrollIntoView(); return t?.querySelector('img')?.naturalWidth > 0; }, null, 15000).catch(() => {});
    check(t, await m.evaluate(() => document.querySelector('.pane.active .thumb[data-item="inbox/mixbox/"] img')?.naturalWidth > 0), 'the folder itself keeps its picture (its tile on a collection’s page)');
    await api('/api/config', 'PUT', { collections: [] });
    // The same in a table of the folder's files and under a tag.
    await api('/api/config', 'PUT', { tags: [{ tag: 'borrowed', ts: 1, items: [{ label: 'Paper', target: 'inbox/mixbox/paper.pdf' }, { label: 'Voice', target: 'inbox/mixbox/voice.wav' }, { label: 'One', target: 'inbox/album/one.wav' }, { label: 'Two', target: 'inbox/album/two.wav' }] }] });
    const p = await page(t);
    await open(p, 'styled.html');
    await pressTag(p, 'borrowed');
    // Brought into sight each time: the list may be drawn again meanwhile (the hub's sets of the same bytes arriving fold
    // copies above it into one line each), and a line's picture is fetched only once it is in sight.
    await until(p, () => { const r = document.querySelector('#tree .sect.group .kids .file[data-target="inbox/album/one.wav"]'); r?.scrollIntoView({ block: 'center' }); return r?.querySelector('.tthumb img')?.naturalWidth > 0; }, null, 15000).catch(() => {});
    await p.waitForTimeout(1500);
    // The file list is drawn again by itself some seconds after the reader starts (its books looked into: learnBookFronts),
    // every line with its sign first and its picture after. So the lines are read in the turn the track's picture is
    // there: they fill one at a time, in order (coverSeen), and the paper's and the voice's have had theirs by then.
    const under = (wait) => { const o = Object.fromEntries([...document.querySelectorAll('#tree .sect.group .kids .file')].map((r) => [r.dataset.target, r.querySelector('.tthumb img') ? 'picture' : 'sign'])); return wait && (o['inbox/album/one.wav'] !== 'picture' || o['inbox/album/two.wav'] !== 'picture') ? null : o; };
    const lines = await until(p, under, true, 15000).then((h) => h.jsonValue(), () => p.evaluate(under, false));
    check(t, lines['inbox/album/one.wav'] === 'picture' && lines['inbox/album/two.wav'] === 'picture', `a track in an album has the album’s picture (under a tag: ${JSON.stringify(lines)})`);
    check(t, lines['inbox/mixbox/paper.pdf'] === 'sign' && lines['inbox/mixbox/voice.wav'] === 'sign', `under a tag, a paper that will not open and a sound file with no artwork keep the sign of their kind (${JSON.stringify(lines)})`);
    await api('/api/config', 'PUT', { tags: [] });
  }],

  ['inbox latest uploads and times', async (t) => {
    // 1 December 2026, asked: "group by time - with a latest category like I described" (the latest 5-10 uploads, "not
    // items, but set of uploaded files"). Files sent together are one line under "Latest", named by the tag they carry,
    // else their folder; open, two rows, the rest behind "show N more". Their times are set ahead of every other file's,
    // so they are the latest upload whatever the checks before this one added.
    mkdirSync(join(ws, 'inbox', 'batch'), { recursive: true });
    const ahead = Date.now() / 1000 + 600;
    for (let i = 1; i <= 9; i++) { const f = join(ws, 'inbox', 'batch', `part-${i}.md`); writeFileSync(f, `# Part ${i}\n\nSent together.\n`); utimesSync(f, ahead - i, ahead - i); }
    try {
      const m = await page(t, PHONE);
      await open(m, 'inbox/');
      await until(m, () => document.querySelector('.pane.active details.inboxUpload > summary[data-folder="inbox/batch"]'));
      const first = await m.evaluate(() => {
        const a = document.querySelector('.pane.active article'), kids = [...a.children];
        const at = (q) => kids.findIndex((x) => x.matches(q));
        return { latest: at('h2.inboxHead[data-part="latest"]'), batch: at('details.inboxUpload:has(> summary[data-folder="inbox/batch"])'), name: a.querySelector('summary[data-folder="inbox/batch"] b').textContent, sub: a.querySelector('summary[data-folder="inbox/batch"] small').textContent };
      });
      check(t, first.latest >= 0 && first.batch > first.latest && first.name === 'batch' && /^9 files/.test(first.sub), `files sent together in a folder are one line under "Latest", named by their folder (${JSON.stringify(first)})`);
      await api('/api/config', 'PUT', { tags: [{ tag: 'batch-notes', ts: Date.now(), items: [{ label: 'batch', target: 'inbox/batch/' }] }] });
      await open(m, 'inbox/');
      await until(m, () => document.querySelector('.pane.active summary[data-chip="batch-notes"] ~ .thumbs .thumb'));
      const line = () => m.evaluate(() => {
        const d = document.querySelector('.pane.active summary[data-chip="batch-notes"]').parentElement, cols = new Map();
        for (const c of d.querySelectorAll('.thumb')) { const x = Math.round(c.getBoundingClientRect().left); cols.set(x, (cols.get(x) || 0) + 1); }
        return { open: d.open, cards: d.querySelectorAll('.thumb').length, perCol: [...cols.values()], more: d.querySelector('.inboxMore')?.textContent || '' };
      });
      const g = await line();
      const left = Number(/^show (\d+) more$/.exec(g.more)?.[1] || 0);
      check(t, g.open && Math.max(...g.perCol) <= 2 && g.cards + left === 9 && (!left || g.cards === 2 * g.perCol.length), `tagged, they are the tag's line, open, two rows at most and the rest behind "show N more" (${JSON.stringify(g)})`);
      if (left) await m.click('.pane.active summary[data-chip="batch-notes"] ~ .inboxMore');
      check(t, (await line()).cards === 9, 'all of them once "show N more" is pressed');
      // Its cards are smaller than the page's own would be in the same width, and by more when the slider is moved down (14 November 2026).
      const sizes = (v) => m.evaluate((v) => {
        const s = document.querySelector('.pane.active .listBar .cardSize input');
        s.value = v; s.dispatchEvent(new Event('input'));
        return new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(() => {
          const g = document.querySelector('.pane.active summary[data-chip="batch-notes"]').parentElement.querySelector('.thumbs.inner'), w = g.clientWidth - 16;
          const cols = Math.max(1, Math.floor((w + 8) / (v + 8))), theirs = (w - 8 * (cols - 1)) / cols, mine = g.querySelector('.thumb').getBoundingClientRect().width;
          ok({ v, theirs: Math.round(theirs), mine: Math.round(mine), ratio: mine / theirs });
        })));
      }, v);
      const big = await sizes(150), small = await sizes(70);
      await sizes(150);   // as it was, for what follows
      check(t, big.mine < big.theirs && small.mine < small.theirs && small.ratio < big.ratio, `a line's cards are smaller than the page's own, more so with the slider down (${JSON.stringify([big, small])})`);
      await m.click('.pane.active summary[data-chip="batch-notes"] .fopen');
      await until(m, () => /batch-notes/.test(document.querySelector('.pane.active h1')?.textContent || ''));
      check(t, true, '“open” goes to the tag’s own page');
    } finally {
      await api('/api/config', 'PUT', { tags: [] });
      rmSync(join(ws, 'inbox', 'batch'), { recursive: true, force: true });
    }
  }],
  ['moved into a collection inside', async (t) => {
    // 15 November 2026: a thing put in a collection that is inside the one it is in moves there; one put in a collection
    // beside it is in both, as before.
    await api('/api/config', 'PUT', { collections: [{ id: 'm1', name: 'Outer', ts: 1, items: [{ target: 'trips/', ts: 1 }, { target: 'trips/notes.md', ts: 2 }] }, { id: 'm2', name: 'Inner', parent: 'm1', ts: 1, items: [] }, { id: 'm3', name: 'Beside', ts: 1, items: [] }] });
    const p = await page(t);
    await open(p, 'collection:m1/');
    const putIn = async (item, name) => {
      await until(p, (q) => document.querySelector(`.pane.active .collItems .thumb[data-item="${q}"]`), item);
      await p.click(`.pane.active .collItems .thumb[data-item="${item}"]`, { button: 'right' });
      await until(p, () => [...document.querySelectorAll('#itemMenu button')].some((b) => b.textContent === 'Add to a collection…'));
      await p.evaluate(() => [...document.querySelectorAll('#itemMenu button')].find((b) => b.textContent === 'Add to a collection…').click());
      await until(p, (n) => [...document.querySelectorAll('#gate .chooseColl button')].some((b) => b.textContent.trim().startsWith(n)), name);
      await p.evaluate((n) => [...document.querySelectorAll('#gate .chooseColl button')].find((b) => b.textContent.trim().startsWith(n)).click(), name);
    };
    await putIn('trips/', 'Inner');
    let cfg;
    for (let i = 0; i < 40 && !(cfg = await api('/api/config')).collections.find((c) => c.id === 'm2').items.some((x) => x.target === 'trips/'); i++) await p.waitForTimeout(100);
    const of = (id) => cfg.collections.find((c) => c.id === id).items.map((x) => x.target).join(' ');
    check(t, of('m2') === 'trips/' && of('m1') === 'trips/notes.md', `a folder put in the collection inside moves there: it is no longer in the one above (Outer: ${of('m1')}; Inner: ${of('m2')})`);
    await open(p, 'collection:m1/');
    await until(p, () => document.querySelector('.pane.active .collItems .thumb[data-item="trips/notes.md"]'));
    check(t, await p.evaluate(() => !document.querySelector('.pane.active .collItems .thumb[data-item="trips/"]') && !!document.querySelector('.pane.active .collItems .thumb.coll[data-path="collection:m2/"]')), '  the page above shows the collection inside, and the folder no longer beside it');
    await putIn('trips/notes.md', 'Beside');
    for (let i = 0; i < 40 && !(cfg = await api('/api/config')).collections.find((c) => c.id === 'm3').items.some((x) => x.target === 'trips/notes.md'); i++) await p.waitForTimeout(100);
    check(t, of('m3') === 'trips/notes.md' && of('m1') === 'trips/notes.md', `put in a collection beside it, a thing is in both (Outer: ${of('m1')}; Beside: ${of('m3')})`);
    await api('/api/config', 'PUT', { collections: [] });
  }],
  ['pinning', async (t) => {
    // 15 November 2026: anything can be pinned from its menu (a file, a book, a collection, a folder as before); what is
    // pinned is one section that opens and closes, under the inbox in the file list and first in the front page's library.
    await api('/api/config', 'PUT', { collections: [{ id: 'pinc', name: 'Pinned set', ts: 1, items: [{ target: 'trips/notes.md', ts: 1 }] }] });
    const p = await page(t);
    await open(p, 'trips/');
    const menu = async (sel, label) => {
      await until(p, (q) => document.querySelector(q), sel);
      await p.click(sel, { button: 'right' });
      await until(p, () => !document.getElementById('itemMenu').hidden);
      const lines = await p.evaluate(() => [...document.querySelectorAll('#itemMenu button')].map((b) => b.textContent));
      await p.evaluate((l) => [...document.querySelectorAll('#itemMenu button')].find((b) => b.textContent === l).click(), label);
      return lines;
    };
    const PIN = 'Pin to the top of the list', UNPIN = 'Unpin from the top of the list';
    const fileLines = await menu('.pane.active [data-path="trips/notes.md"]', PIN);
    await until(p, () => document.querySelector('#tree details.pinsBox[open] .file[data-path="trips/notes.md"]'));
    check(t, fileLines[0] === 'Open' && fileLines.includes(PIN), `a file's menu pins it: it is in “Pinned” in the file list, open (${fileLines.slice(0, 5).join(' · ')})`);
    await p.evaluate(() => { const d = document.querySelector('#tree details.collsBox'); if (d && !d.open) d.querySelector('summary').click(); });   // open by itself since 24 November 2026 (collsBox)
    await menu('#tree summary[data-coll="pinc"]', PIN);
    await until(p, () => document.querySelector('#tree details.pinsBox .file[data-path="collection:pinc/"]'));
    await open(p, 'shelf/');
    await menu('.pane.active .thumb[data-path^="shelf/notes-a"], .pane.active .thumb[data-folder="shelf/notes-a"]', PIN);
    await until(p, () => document.querySelector('#tree details.pinsBox summary[data-folder="shelf/notes-a"]'));
    const nav = await p.evaluate(() => { const box = document.querySelector('#tree details.pinsBox'), sects = [...document.querySelectorAll('#tree > .sect')], at = sects.indexOf(box.parentNode), inbox = sects.findIndex((x) => x.querySelector(':scope > details > summary[data-folder="inbox"]')); return { says: box.querySelector(':scope > summary').textContent, after: at === inbox + 1, order: [...box.querySelectorAll(':scope > .kids > *')].map((x) => x.querySelector('summary[data-folder]')?.dataset.folder || x.dataset.path).join(' ') }; });
    check(t, /^Pinned · 3$/.test(nav.says.trim()) && nav.after && nav.order === 'shelf/notes-a trips/notes.md collection:pinc/', `the section is right under the inbox and counts them: the folder, then the file and the collection as they were pinned (${JSON.stringify(nav)})`);
    await p.click('#tree details.pinsBox > summary');
    await until(p, () => !document.querySelector('#tree details.pinsBox').open);
    await p.waitForTimeout(600);   // its "toggle" comes after the press, and the layout is kept a moment later
    await p.reload();
    await until(p, () => document.querySelector('#tree details.pinsBox'));
    check(t, await p.evaluate(() => !document.querySelector('#tree details.pinsBox').open), '  closed, it stays closed over a reload');
    await p.click('#tree details.pinsBox > summary');
    await until(p, () => document.querySelector('#tree details.pinsBox[open] .file[data-path="collection:pinc/"]'));
    // The front page: the same, first in the library, a panel that opens and closes.
    const front = (await api('/api/config')).front || 'FRONTPAGE.md';
    await open(p, front);
    await until(p, () => document.querySelector('.pane.active .library details.pinsPanel'));
    const home = await p.evaluate(() => { const box = document.querySelector('.pane.active details.pinsPanel'), lib = box.closest('.library'); return { first: lib.querySelector('details') === box, open: box.open, says: box.querySelector('.fwords').textContent, folder: !!box.querySelector('details > summary[data-folder="shelf/notes-a"]'), coll: !!box.querySelector('details > summary[data-path="collection:pinc/"]'), file: !!box.querySelector('.thumbs.inner .thumb[data-path="trips/notes.md"]') }; });
    check(t, home.first && home.open && home.says === 'Pinned3 items' && home.folder && home.coll && home.file, `the front page's library begins with “Pinned”, open: the folder and the collection as panels, the file a card (${JSON.stringify(home)})`);
    await p.click('.pane.active .library details.pinsPanel > summary .fwords');
    await until(p, () => !document.querySelector('.pane.active .library details.pinsPanel').open);
    check(t, true, '  and it closes');
    await p.click('.pane.active .library details.pinsPanel > summary .fwords');
    // Unpinned from the card's menu: gone from both.
    const again = await menu('.pane.active .pinsPanel .thumb[data-path="trips/notes.md"]', UNPIN);
    await until(p, () => !document.querySelector('#tree details.pinsBox .file[data-path="trips/notes.md"]') && !document.querySelector('.pane.active .pinsPanel .thumb[data-path="trips/notes.md"]'));
    check(t, again.includes(UNPIN) && !again.includes(PIN) && (await api('/api/docs')).some((d) => d.path === 'trips/notes.md'), 'unpinned from its menu, it leaves both; the file is where it was');
    // A phone: the same section, and nothing wider than the screen.
    const m = await page(t, PHONE);
    await open(m, front);
    await asBefore(m);
    await until(m, () => document.querySelector('.pane.active .library summary[data-folder="trips"]'));
    await m.evaluate(() => document.querySelector('.pane.active .library summary[data-folder="trips"] .fwords').click());
    await until(m, () => document.querySelector('.pane.active .library .thumb[data-path="trips/notes.md"]'));
    await m.evaluate(() => { const e = document.querySelector('.pane.active .library .thumb[data-path="trips/notes.md"]'), r = e.getBoundingClientRect(); e.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch', clientX: r.left + 20, clientY: r.top + 20 })); });
    await until(m, () => [...document.querySelectorAll('#itemMenu button')].some((b) => b.textContent === 'Pin to the top of the list'));
    await m.evaluate(() => [...document.querySelectorAll('#itemMenu button')].find((b) => b.textContent === 'Pin to the top of the list').click());
    await until(m, () => document.querySelector('.pane.active .library details.pinsPanel[open] .thumb[data-path="trips/notes.md"]'));
    check(t, await m.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.querySelector('.pane.active .library details.pinsPanel').getBoundingClientRect().width <= innerWidth), 'on a phone a file pinned from a long press on the front page is in its “Pinned” panel, nothing wider than the screen');
    if (process.env.HUB_TEST_SHOTS) await m.screenshot({ path: join(process.env.HUB_TEST_SHOTS, 'pinned-home-phone.png') });
    await m.evaluate(() => document.getElementById('mFiles').click());
    await until(m, () => document.querySelector('#tree details.pinsBox[open] .file[data-path="trips/notes.md"]'));
    await m.waitForTimeout(400);
    if (process.env.HUB_TEST_SHOTS) await m.screenshot({ path: join(process.env.HUB_TEST_SHOTS, 'pinned-nav-phone.png') });
    check(t, true, '  and in the file list’s “Pinned”, under the inbox');
    await api('/api/config', 'PUT', { collections: [] });
  }],
  ['front page panels', async (t) => {
    // The front page's folders and collections are panels that open where they are, as the inbox's folders (14 November
    // 2026, asked): closed, one line and no card made; opened, what is in it as cards smaller than a page's own; "open"
    // goes to its page; opened is remembered when the page is drawn again.
    await api('/api/config', 'PUT', { collections: [{ id: 'panelc', name: 'Panel set', ts: 1, items: [{ target: 'trips/', ts: 1 }, { target: 'trips/notes.md', ts: 2 }, { target: '#panelmark', ts: 3 }] }] });
    const m = await page(t, PHONE);
    await m.goto(base + '/');
    await asBefore(m);
    const line = (f) => `.pane.active .library summary[data-folder="${f}"]`;
    await until(m, (q) => document.querySelector(q), line('trips'));
    const shut = await m.evaluate((q) => { const d = document.querySelector(q).parentElement, lib = d.closest('.library'); return { open: d.open, cards: lib.querySelectorAll('.thumb').length, lines: lib.querySelectorAll('details.inboxFolder').length, words: d.querySelector('.fwords').textContent, w: Math.round(d.getBoundingClientRect().width), h: Math.round(d.getBoundingClientRect().height) }; }, line('trips'));
    check(t, !shut.open && !shut.cards && shut.lines >= 3 && /\d/.test(shut.words) && shut.w > 300 && shut.h < 80, `the library's folders are closed lines the width of the screen, no card made (${JSON.stringify(shut)})`);
    await m.click(line('trips') + ' .fwords');
    await until(m, (q) => document.querySelector(q).parentElement.querySelector('.thumbs.inner .thumb[data-path="trips/notes.md"]'), line('trips'));
    const inside = await m.evaluate((q) => { const d = document.querySelector(q).parentElement; return { folder: !!d.querySelector('.thumbs.inner .thumb[data-path="trips/pictures/"], .thumbs.inner .thumb[data-folder="trips/pictures"]'), n: d.querySelectorAll('.thumb').length, deep: !!d.querySelector('.thumb[data-path^="trips/pictures/photo"]'), w: Math.round(d.querySelector('.thumb').getBoundingClientRect().width) }; }, line('trips'));
    check(t, inside.folder && inside.n === 2 && !inside.deep && inside.w < 170, `opened, the folder inside it and its own file are small cards, nothing deeper (${JSON.stringify(inside)})`);
    // A collection: its folder and its file as cards, its tag as a mark.
    const coll = '.pane.active .library summary[data-path="collection:panelc/"]';
    await m.click(coll + ' .fwords');
    await until(m, (q) => document.querySelector(q).parentElement.querySelector('.thumbs.inner .thumb'), coll);
    const cin = await m.evaluate((q) => { const d = document.querySelector(q).parentElement; return { n: d.querySelectorAll('.thumb').length, file: !!d.querySelector('.thumb[data-path="trips/notes.md"]'), tag: d.querySelector('.tags .tag')?.textContent }; }, coll);
    check(t, cin.n === 2 && cin.file && cin.tag === '#panelmark', `a collection opens the same way: its folder and file as cards, its tag a mark (${JSON.stringify(cin)})`);
    // Drawn again, both are still open; closed, a line again.
    await m.reload();
    await until(m, (q) => document.querySelector(q), line('trips'));
    const again = await m.evaluate((q) => document.querySelector(q).parentElement.open, line('trips'));
    await m.click(line('trips') + ' .fwords');
    await until(m, (q) => document.querySelector(q).parentElement.open, line('trips'));
    await m.click(line('trips') + ' ~ .thumbs .thumb[data-path="trips/notes.md"]');   // into a file in it, and back
    await until(m, () => /Trip notes/.test(document.querySelector('.pane.active h1')?.textContent || ''));
    await m.click("#mBack");
    await until(m, (q) => document.querySelector(q), line('trips'));
    const kept = await m.evaluate((q) => document.querySelector(q).parentElement.open, line('trips'));
    check(t, !again && kept, `opened is remembered while the reader is open (after leaving the page: ${kept}), not over a reload (${again})`);
    await m.click(line('trips') + ' .fopen');
    await until(m, () => /trips|Trip/i.test(document.querySelector('.pane.active h1')?.textContent || '') );
    check(t, true, '“open” goes to the folder’s own page');
    await api('/api/config', 'PUT', { collections: [] });
  }],
  ['put away', async (t) => {
    // Out of the lists for a while, on this device alone: still on the hub and in its collections; brought back in one press.
    const p = await page(t);
    await api('/api/config', 'PUT', { collections: [{ id: 'c1', name: 'Maths', ts: 2, items: [{ target: 'trips/' }, { target: 'styled.html' }] }] });
    await open(p, 'collection:c1/');
    await until(p, () => document.querySelector('.pane.active .thumb[data-item="styled.html"]') && document.querySelector('.pane.active .thumb[data-item="trips/"]'));
    await p.click('.pane.active .thumb[data-item="styled.html"]', { button: 'right' });
    await until(p, () => [...document.querySelectorAll('#itemMenu button')].some((b) => b.textContent === 'Put away on this device'));
    await p.evaluate(() => [...document.querySelectorAll('#itemMenu button')].find((b) => b.textContent === 'Put away on this device').click());
    await until(p, () => !document.querySelector('.pane.active .thumb[data-item="styled.html"]') && !document.querySelector('#tree .file[data-path="styled.html"]'));
    check(t, true, 'a file put away leaves the collection’s page and the file list');
    check(t, (await api('/api/docs')).some((d) => d.path === 'styled.html') && (await api('/api/config')).collections[0].items.some((it) => it.target === 'styled.html'), 'on the hub and in the collection as before');
    await p.click('.pane.active .thumb[data-item="trips/"]', { button: 'right' });
    await until(p, () => [...document.querySelectorAll('#itemMenu button')].some((b) => b.textContent === 'Put away on this device'));
    await p.evaluate(() => [...document.querySelectorAll('#itemMenu button')].find((b) => b.textContent === 'Put away on this device').click());
    await until(p, () => !document.querySelector('.pane.active .thumb[data-item="trips/"]'));
    check(t, true, 'a folder put away leaves the page too');
    // The search says what it left out, and shows it this once.
    await p.fill('#find', 'styled');
    await until(p, () => /put away/.test(document.getElementById('found').textContent));
    check(t, await p.evaluate(() => !document.querySelector('#found .hit[data-path="styled.html"]')), 'the search leaves it out and says so');
    await p.evaluate(() => [...document.querySelectorAll('#found button')].find((b) => b.textContent === 'show them').click());
    await until(p, () => document.querySelector('#found .hit[data-path="styled.html"]'));
    check(t, true, '“show them” brings it into the results this once');
    await p.fill('#find', '');
    // The inbox says so too.
    await open(p, 'inbox/');
    await until(p, () => document.querySelector('.pane.active article'));
    check(t, await p.evaluate(() => /put away/.test(document.querySelector('.pane.active article').textContent) && !document.querySelector('.pane.active .thumb[data-path="trips/notes.md"]')), 'the inbox leaves it out and says so');
    // Another device (another page with its own storage) sees everything.
    const q = await page(t);
    await open(q, 'collection:c1/');
    await until(q, () => document.querySelector('.pane.active .thumb[data-item="styled.html"]') && document.querySelector('.pane.active .thumb[data-item="trips/"]'));
    check(t, true, 'another device sees them as before: it is this device’s alone');
    // The panel: bring back.
    await p.click('#settingsBtn');
    await until(p, () => [...document.querySelectorAll('#settings button')].some((b) => b.textContent.startsWith('put away…')));
    check(t, await p.evaluate(() => [...document.querySelectorAll('#settings button')].find((b) => b.textContent.startsWith('put away…')).textContent) === 'put away… (2)', 'the settings count what is put away');
    await p.evaluate(() => [...document.querySelectorAll('#settings button')].find((b) => b.textContent.startsWith('put away…')).click());
    await until(p, () => !document.getElementById('gate').hidden && document.querySelectorAll('#gate .item').length === 2);
    await p.evaluate(() => [...document.querySelectorAll('#gate button')].find((b) => b.textContent === 'bring all back').click());
    await until(p, () => document.querySelector('#tree .file[data-path="styled.html"]'));
    check(t, true, 'brought all back');
    await api('/api/config', 'PUT', { collections: [] });
  }],
  ['alike', async (t) => {
    // Versions and copies of one document across the uploads: one line with "n versions", the strip, the same bytes said, keep one, not the same, a copy removed from the hub.
    const p = await page(t);
    const orig = await (await fetch(base + '/raw/docs/02-data-structures/lru-cache.md')).text();
    await fetch(base + '/api/upload?path=' + encodeURIComponent('twins/lru-cache.md'), { method: 'POST', body: orig });
    await fetch(base + '/api/upload?path=' + encodeURIComponent('twins/lru-cache (1).md'), { method: 'POST', body: orig + '\nOne more line.\n' });
    await open(p, '');
    await asBefore(p);
    await until(p, () => document.querySelector('.pane.active details.alike'));
    check(t, await p.evaluate(() => [...document.querySelectorAll('.pane.active details.alike .item')].some((r) => /lru-cache/.test(r.dataset.path) && r.querySelector('.versions')?.textContent === '3 versions')), '"Same and alike" on the front page has the three as one set');
    await open(p, 'twins/');
    await until(p, () => document.querySelector('.pane.active .item[data-path^="twins/"] .versions'));
    check(t, await p.evaluate(() => document.querySelectorAll('.pane.active .item[data-path^="twins/"]').length === 1), 'the folder lists the two as one line');
    await p.evaluate(() => document.querySelector('.pane.active .item[data-path^="twins/"] .versions').click());
    await until(p, () => document.querySelectorAll('.pane.active .versionsStrip .version').length === 3);
    await until(p, () => document.querySelectorAll('.pane.active .versionsStrip .version .exact').length === 2, null, 15000);
    check(t, await p.evaluate(() => !document.querySelector('.pane.active .versionsStrip .version[data-path="twins/lru-cache (1).md"] .exact')), 'the strip: three versions, the two with the same bytes said so, the changed one not');
    // Not the same: the changed one leaves the set, for every device.
    await p.evaluate(() => [...document.querySelectorAll('.pane.active .versionsStrip .version[data-path="twins/lru-cache (1).md"] button')].find((b) => b.textContent === 'not the same').click());
    let cfg;
    for (let i = 0; i < 40 && !(cfg = await api('/api/config')).alike?.apart?.length; i++) await p.waitForTimeout(100);
    check(t, cfg.alike.apart.some((pair) => pair.includes('twins/lru-cache (1).md')), '"not the same" is kept on the hub');
    await until(p, () => [...document.querySelectorAll('.pane.active .item .versions')].some((b) => b.textContent === '2 versions'));
    check(t, true, 'and the set is two from then on');
    // A copy removed from the hub, kept aside.
    await p.evaluate(() => [...document.querySelectorAll('.pane.active .item .versions')].find((b) => b.textContent === '2 versions').click());
    await until(p, () => document.querySelectorAll('.pane.active .versionsStrip .version .exact').length === 2, null, 15000);
    const rm = () => p.evaluate(() => { const b = [...document.querySelectorAll('.pane.active .versionsStrip .version[data-path="twins/lru-cache.md"] button')].find((x) => x.textContent.startsWith('remove')); b.click(); return b.textContent; });
    await rm();
    await until(p, () => [...document.querySelectorAll('.pane.active .versionsStrip .version[data-path="twins/lru-cache.md"] button')].some((x) => x.textContent === 'remove it from the hub for every device?'));
    check(t, true, 'the first press asks the hub whether they are still the same bytes, then asks again');
    await rm();
    await until(p, () => /removed from the hub/.test(document.querySelector('.pane.active .versionsStrip')?.textContent || ''));
    const removed = await api('/api/removed');
    check(t, removed.some((r) => r.from === 'twins/lru-cache.md'), 'the copy is off the hub, kept aside');
    await api('/api/folder/restore', 'POST', { undo: removed.find((r) => r.from === 'twins/lru-cache.md').undo });
    // Keep this one: the others put away on this device.
    await open(p, 'twins/');
    await until(p, () => document.querySelector('.pane.active .item[data-path^="twins/"] .versions'));
    await p.evaluate(() => document.querySelector('.pane.active .item[data-path^="twins/"] .versions').click());
    await until(p, () => document.querySelectorAll('.pane.active .versionsStrip .version').length >= 2);
    await p.evaluate(() => [...document.querySelectorAll('.pane.active .versionsStrip .version.lead button')].find((b) => b.textContent === 'keep this one').click());
    await until(p, () => /put away on this device/.test(document.getElementById('tree').textContent));
    check(t, true, '"keep this one" puts the other versions away on this device');
    await api('/api/config', 'PUT', { alike: { same: [], apart: [] } });
  }],
  ['the same bytes (step 8)', async (t) => {
    // The hub's index: two files of the same bytes under names that are nothing alike are one set of versions, said the
    // same without the page asking for a hash; the settings show the index and the copies, and pause it; the details of
    // one say where it came from.
    const p = await page(t);
    const words = 'Nothing alike in their names or their titles, the same in their bytes: ' + Date.now() + '\n';   // no heading: the same title would make them alike by itself
    await fetch(base + '/api/upload?path=' + encodeURIComponent('samebytes/notes alpha.md') + '&from=' + encodeURIComponent('the old laptop'), { method: 'POST', body: words });
    await fetch(base + '/api/upload?path=' + encodeURIComponent('samebytes/zebra crossing.md'), { method: 'POST', body: words });
    const same = await api('/api/same');
    check(t, same.sets.some((x) => x.includes('samebytes/notes alpha.md') && x.includes('samebytes/zebra crossing.md')), 'the hub finds the two the same as they arrive');
    const asked = [];
    p.on('request', (r) => { if (/\/api\/sha256/.test(r.url())) asked.push(r.url()); });
    await open(p, 'samebytes/');
    await until(p, () => [...document.querySelectorAll('.pane.active .item[data-path^="samebytes/"] .versions')].some((b) => b.textContent === '2 versions'), null, 30000);
    check(t, true, 'unlike names, the same bytes: one line with "2 versions"');
    await p.evaluate(() => document.querySelector('.pane.active .item[data-path^="samebytes/"] .versions').click());
    await until(p, () => document.querySelectorAll('.pane.active .versionsStrip .version .exact').length === 2);
    check(t, !asked.length, `the strip says they are the same bytes from the hub's sets, asking for no hash (${asked.join(' ')})`);
    // The settings: the index and the copies.
    await p.evaluate(() => document.getElementById('settingsBtn').click());
    await until(p, () => [...document.querySelectorAll('#settings button')].some((b) => b.textContent === 'the hub\u2019s index…'));
    await p.evaluate(() => [...document.querySelectorAll('#settings button')].find((b) => b.textContent === 'the hub\u2019s index…').click());
    await until(p, () => /known|Not begun yet/.test(document.querySelector('#gate .indexSays')?.textContent || ''), null, 15000);
    const says = await p.evaluate(() => document.querySelector('#gate .indexSays').textContent);
    check(t, /files? known|Not begun yet/.test(says), `the dialog says how far the pass has got (${says})`);
    await until(p, () => [...document.querySelectorAll('#gate .sameSet')].some((r) => /notes alpha/.test(r.textContent) && /zebra crossing/.test(r.textContent)));
    check(t, true, 'and lists the copies, each a way to open it');
    await p.evaluate(() => [...document.querySelectorAll('#gate button')].find((b) => b.textContent === 'pause').click());
    await until(p, () => /^Paused/.test(document.querySelector('#gate .indexSays')?.textContent || ''));
    check(t, (await api('/api/index')).paused === true, 'pause stops the pass, on the hub');
    await p.evaluate(() => [...document.querySelectorAll('#gate button')].find((b) => b.textContent === 'go on').click());
    await until(p, () => !/^Paused/.test(document.querySelector('#gate .indexSays')?.textContent || 'Paused'));
    check(t, (await api('/api/index')).paused === false, '"go on" lets it read on');
    await p.evaluate(() => document.querySelector('#gate button.x').click());
    await p.evaluate(() => document.getElementById('settingsBtn').click());
    // Details: where it came from, and the other copy.
    await open(p, 'samebytes/notes alpha.md');
    await until(p, () => document.querySelector('#tree .file[data-path^="samebytes/"]'));
    const line = await p.evaluate(() => { const f = document.querySelector('#tree .file[data-path^="samebytes/"]'); f.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 300, clientY: 300 })); return f.dataset.path; });
    await until(p, () => [...document.querySelectorAll('#itemMenu button')].some((b) => b.textContent === 'Details…'));
    await p.evaluate(() => [...document.querySelectorAll('#itemMenu button')].find((b) => b.textContent === 'Details…').click());
    await until(p, () => /Where it came from/.test(document.querySelector('#gate .origin')?.textContent || ''), null, 15000);
    const from = await p.evaluate(() => document.querySelector('#gate .origin').textContent);
    const alpha = line === 'samebytes/notes alpha.md';
    check(t, /Uploaded on the hub’s own computer/.test(from) && /the old laptop/.test(from) === alpha && new RegExp('The same bytes as ' + (alpha ? 'zebra crossing' : 'notes alpha')).test(from), `the details say where it came from and its other copy (${line}: ${from})`);
    await p.evaluate(() => document.querySelector('#gate button.x')?.click());
    for (const f of ['samebytes/notes alpha.md', 'samebytes/zebra crossing.md']) await fetch(base + '/api/file?path=' + encodeURIComponent(f), { method: 'DELETE' });
  }],
  ['one item for the same bytes (step 8b)', async (t) => {
    // Two files with the same bytes at two paths, under two tags: one card on their Kind's page (under each tag, the tags of
    // both together), one line among the files found by name (it says where else it is), a line inside them found once,
    // and the card's menu opens either path.
    const p = await page(t);
    const words = 'Folded once, though written twice: ' + Date.now() + ' quokkaline\n';
    await fetch(base + '/api/upload?path=' + encodeURIComponent('samefold/a/samefold one.md'), { method: 'POST', body: words });
    await fetch(base + '/api/upload?path=' + encodeURIComponent('samefold/b/samefold two.md'), { method: 'POST', body: words });
    await api('/api/config', 'PUT', { tags: [{ tag: 'sfa', ts: 2, items: [{ target: 'samefold/a/samefold one.md' }] }, { tag: 'sfb', ts: 1, items: [{ target: 'samefold/b/samefold two.md' }] }] });
    check(t, (await api('/api/same')).sets.some((x) => x.includes('samefold/a/samefold one.md') && x.includes('samefold/b/samefold two.md')), 'the hub has the two as one set');
    await open(p, 'kind:document/');
    // The sets reach the page a moment after the list: the Kind's page counts them as one once they have.
    let cards = [];
    for (let i = 0; i < 40; i++) {
      await open(p, 'kind:document/');
      await cardsOn(p);
      await until(p, () => document.querySelector('.pane.active .kindPage > .panels > details > summary'), null, 15000);
      await p.evaluate(() => { for (const d of document.querySelectorAll('.pane.active .kindPage > .panels > details')) if (/#sf[ab]/.test(d.querySelector('summary b')?.textContent || '')) d.open = true; });
      await p.waitForTimeout(300);
      cards = await p.evaluate(() => [...document.querySelectorAll('.pane.active .kindPage > .panels > details[open] .thumb')].map((c) => c.dataset.path).filter((x) => x.startsWith('samefold/')));
      if (cards.length === 2 && cards[0] === cards[1]) break;
      await p.waitForTimeout(500);
    }
    check(t, cards.length === 2 && cards[0] === cards[1], `one card for both paths, under each of their tags (${cards.join(', ')})`);
    // Its menu opens it at the other path.
    const other = cards[0] === 'samefold/a/samefold one.md' ? 'samefold/b/samefold two.md' : 'samefold/a/samefold one.md';
    await p.evaluate(() => { const c = [...document.querySelectorAll('.pane.active .kindPage details[open] .thumb')].find((x) => x.dataset.path.startsWith('samefold/')); c.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 300, clientY: 300 })); });
    await until(p, () => [...document.querySelectorAll('#itemMenu button')].some((b) => b.textContent.startsWith('Open at ')));
    const menu = await p.evaluate(() => [...document.querySelectorAll('#itemMenu button')].map((b) => b.textContent));
    check(t, menu[0] === 'Open' && menu.includes(`Open at “${other.split('/').slice(0, -1).join('/')}/${other.split('/').pop()}”`), `its menu begins with Open, then "Open at" the other path (${menu.slice(0, 3).join(' | ')})`);
    await p.evaluate(() => [...document.querySelectorAll('#itemMenu button')].find((b) => b.textContent.startsWith('Open at ')).click());
    await until(p, (x) => new URLSearchParams(location.search).get('doc') === x, other, 10000).then(() => check(t, true, '"Open at" opens that path'), () => check(t, false, '"Open at" opens that path'));
    // Found by name: one line, saying it is at one other path too; a line inside: found once.
    await p.fill('#find', 'samefold');
    await until(p, () => document.querySelectorAll('#found .hit[data-path^="samefold/"]').length >= 1);
    await p.waitForTimeout(300);
    const byName = await p.evaluate(() => [...document.querySelectorAll('#found .hit[data-path^="samefold/"]')].map((h) => h.querySelector('small')?.textContent || ''));
    check(t, byName.length === 1 && /also at 1 other path/.test(byName[0]), `found by name, the two are one line (${byName.join(' | ')})`);
    await p.fill('#find', 'quokkaline');
    await until(p, () => /line/.test(document.querySelector('#found .sub')?.textContent || '') && !/Looking inside/.test(document.querySelector('#found .sub')?.textContent || ''), null, 15000);
    const inside = await p.evaluate(() => [...document.querySelectorAll('#found .hit[data-path^="samefold/"]')].length);
    check(t, inside === 1, `a line inside both is found once (${inside})`);
    await p.fill('#find', '');
    await api('/api/config', 'PUT', { tags: [] });
    for (const f of ['samefold/a/samefold one.md', 'samefold/b/samefold two.md']) await fetch(base + '/api/file?path=' + encodeURIComponent(f), { method: 'DELETE' });
  }],
  ['tags and collections', async (t) => {
    // A collection under a tag: everything in it carries the tag. A tag in a collection: everything carrying it is a member.
    const p = await page(t);
    await api('/api/config', 'PUT', { collections: [{ id: 'c1', name: 'Maths', ts: 2, items: [{ target: 'discrete-math/' }] }, { id: 'c2', name: 'Tagged', ts: 1, items: [{ target: '#maths' }] }], tags: [] });
    // From the collection's own menu (its tab, which does not depend on how the list is laid out), "Tag…": the box to type a tag's name; #maths made.
    await open(p, 'collection:c1/');
    await until(p, () => document.querySelector('.pane.active article h1')?.textContent === 'Maths');
    await p.click('.pane.active .tab.active', { button: 'right' });
    await until(p, () => [...document.querySelectorAll('#itemMenu button')].some((b) => b.textContent === 'Tag…'));
    await p.evaluate(() => [...document.querySelectorAll('#itemMenu button')].find((b) => b.textContent === 'Tag…').click());
    await until(p, () => !document.getElementById('tagAsk').hidden);
    await p.fill('#tagAsk input', 'maths');
    await p.keyboard.press('Enter');
    let cfg;
    for (let i = 0; i < 40 && !(cfg = await api('/api/config')).tags?.some((g) => g.tag === 'maths'); i++) await p.waitForTimeout(100);
    check(t, cfg.tags.find((g) => g.tag === 'maths')?.items.some((it) => it.target === 'collection:c1'), 'the collection is under the tag on the hub, as "collection:<id>"');
    // #maths finds the documents in the collection.
    await p.fill('#find', '#maths');
    await until(p, () => document.querySelector('#found .hit[data-path="discrete-math/lessons/4-relations.md"]'));
    check(t, true, '#maths finds a document inside the collection: the tag follows into it');
    await p.fill('#find', '');
    // The tag's list opens the collection.
    await p.evaluate(() => { const b = [...document.querySelectorAll('#tree .tag')].find((x) => x.textContent.startsWith('#maths')); if (b.getAttribute('aria-expanded') !== 'true') b.click(); });   // open after saving already: left so
    await until(p, () => document.querySelector('#tree .sect.group .kids .file'));
    await p.evaluate(() => document.querySelector('#tree .sect.group .kids .file').click());
    await until(p, () => document.querySelector('.pane.active article h1')?.textContent === 'Maths');
    check(t, true, 'the collection in the tag’s list opens its page');
    // The tag as a collection's item: the collection "Tagged" holds #maths, so its members are the documents under the tag, through the collection.
    await open(p, 'collection:c2/');
    // Its tag is a panel under its items, closed; opened where it is, the files carrying the tag (through the other collection, and no loop) as cards.
    await until(p, () => document.querySelector('.pane.active .collTags details.tagPanel > summary[data-chip]'));
    check(t, await p.evaluate(() => !document.querySelector('.pane.active [data-path="discrete-math/lessons/4-relations.md"]') && /^[1-9]\d* files? carry it$/.test(document.querySelector('.pane.active .tagPanel .fwords small').textContent)), 'a tag in a collection is a closed panel saying how many files carry it, none of them drawn yet');
    await p.click('.pane.active .collTags details.tagPanel > summary .fwords');
    await until(p, () => document.querySelector('.pane.active .tagPanel[open] .thumbs.inner .thumb[data-path="discrete-math/lessons/4-relations.md"]'));
    check(t, await p.evaluate(() => document.querySelector('.pane.active article h1').textContent !== 'Maths' && !!document.querySelector('.pane.active .tagPanel .fopen')), '  opened where it is: the files carrying the tag as small cards, and “open” for the tag’s own page');
  }],
  ['tag views', async (t) => {
    // 24 November 2026, asked: "Need table views on all tags, tables and cards - often getting the horizontal bar
    // expandables, but that should just be on card mode. Want thumbnails on tags." A tag's page, a Kind's page and a
    // collection's tags: a table by default (or the collection's list), panels only with cards; a tag has a picture.
    await api('/api/config', 'PUT', { tags: [{ tag: 'tv', ts: 2, items: [{ target: 'trips/pictures/photo-1.png' }, { target: 'trips/' }, { target: 'attack.md' }] }, { tag: 'tv:inner', ts: 1, items: [{ target: 'trips/pictures/photo-2.png' }] }], collections: [{ id: 'cv', name: 'Viewed', ts: 1, items: [{ target: '#tv' }, { target: 'attack.md' }] }] });
    const p = await page(t);
    await open(p, 'tag:tv/');
    await until(p, () => document.querySelectorAll('.pane.active .tagItems tbody tr').length === 4, null, 15000);
    const table = await p.evaluate(() => { const a = document.querySelector('.pane.active article'); return { rows: [...a.querySelectorAll('.tagItems tbody tr')].map((r) => r.dataset.chip ? '#' + r.dataset.chip : r.dataset.target), panels: a.querySelectorAll('details.inboxFolder').length, pressed: a.querySelector('.tagItems .viewAs button[aria-pressed="true"]')?.textContent }; });
    check(t, table.pressed === 'table' && !table.panels && table.rows[0] === '#tv:inner' && table.rows.length === 4, `a tag's page is a table: the tag under it a line of its own, first, then what is under it; no panels (${JSON.stringify(table)})`);
    // Its Name heading orders the lines (the page drawn again, as the order's select does), and pressed again, reverses them.
    const named = () => p.evaluate(() => [...document.querySelectorAll('.pane.active .tagItems tbody tr:not([data-chip])')].map((r) => r.querySelector('.nm')?.textContent.trim() || ''));
    const inOrder = (list, desc) => list.every((x, i) => !i || (desc ? -1 : 1) * list[i - 1].localeCompare(x, undefined, { numeric: true, sensitivity: 'base' }) <= 0);
    const byName = [];
    for (const desc of [false, true]) {
      const was = JSON.stringify(await named());
      await p.evaluate(() => document.querySelector('.pane.active .tagItems th.name button').click());
      await until(p, (d) => document.querySelector('.pane.active .tagItems th.name')?.getAttribute('aria-sort') === (d ? 'descending' : 'ascending'), desc);
      const now = await named();
      byName.push({ was: JSON.parse(was), now });
      check(t, now.length === 3 && inOrder(now, desc), `  its Name heading orders the lines by name, ${desc ? 'then the other way' : 'A first'} (${JSON.stringify(byName.at(-1))})`);
    }
    // The tag under it has a picture: one of the things under it (its photo), as a collection has.
    await until(p, () => document.querySelector('.pane.active .tagItems tbody tr[data-chip="tv:inner"] .tthumb img')?.naturalWidth > 0, null, 15000);
    check(t, true, '  the tag under it has a picture of what is under it, not only “#”');
    await p.click('.pane.active .tagItems tbody tr[data-chip="tv:inner"] .nm');
    await until(p, () => document.querySelector('.pane.active article h1')?.textContent === '#tv:inner');
    check(t, true, '  its line opens its page');
    await open(p, 'tag:tv/');
    await cardsOn(p);
    const cards = await p.evaluate(() => { const a = document.querySelector('.pane.active article'); return { panels: [...a.querySelectorAll('.tagKids > details.inboxFolder > summary')].map((x) => x.dataset.chip), tiles: a.querySelectorAll('.folderTiles .thumb.lying').length, cards: a.querySelectorAll('.tagItems > .thumbs > .thumb').length }; });
    check(t, JSON.stringify(cards.panels) === '["tv:inner"]' && cards.tiles === 1 && cards.cards === 2, `with cards: the tag under it a panel that opens where it is, the folder lying down, the files as cards (${JSON.stringify(cards)})`);
    await until(p, () => document.querySelector('.pane.active .tagKids summary .fpic img'), null, 15000);
    check(t, true, '  the panel has the tag’s picture');
    await p.reload();
    await until(p, () => document.querySelector('.pane.active .tagKids details.inboxFolder'), null, 15000);
    check(t, true, '  cards kept for this tag on this device, after a reload');
    // A Kind's page: its tags as lines of a table, each with its picture, then the untagged.
    await open(p, 'kind:picture/');
    await until(p, () => document.querySelector('.pane.active .kindTable tbody tr[data-chip]'), null, 15000);
    const kind = await p.evaluate(() => { const a = document.querySelector('.pane.active article'); return { tags: [...a.querySelectorAll('.kindTable table:first-of-type tbody tr[data-chip]')].map((r) => r.dataset.chip), panels: a.querySelectorAll('details.inboxFolder').length }; });
    check(t, kind.tags.includes('tv') && !kind.panels, `a Kind's page is a table of its tags, no panels (${JSON.stringify(kind)})`);
    // Collections first (24 November 2026, asked: "Collections should show more prominent and first on pages before tags"):
    // a Kind's page has the collections that hold its things over its tags, a tag's page those that hold what is under
    // it, and the file list has them open, above the Kinds and the tags.
    await until(p, () => document.querySelector('.pane.active .kindTable > h5.kindHead + .collWrap tbody tr[data-path="collection:cv/"]'), null, 15000).catch(() => null);
    const first = await p.evaluate(() => { const a = document.querySelector('.pane.active article'), heads = [...a.querySelectorAll('.kindTable > h5')].map((h) => h.textContent); return { heads, colls: [...a.querySelectorAll('.kindTable > h5.kindHead:first-of-type + .collWrap tbody tr')].map((r) => r.dataset.path) }; });
    check(t, first.heads[0] === 'Collections' && first.heads[1] === 'Tags' && first.colls.includes('collection:cv/'), `  the collections that hold pictures first, over the tags (${JSON.stringify(first)})`);
    const nav = await p.evaluate(() => { const order = [...document.querySelectorAll('#tree .sect')].map((s) => s.classList.contains('colls') ? 'colls' : s.classList.contains('kinds') ? 'kinds' : s.classList.contains('group') ? 'tags' : '').filter(Boolean); return { order, open: document.querySelector('#tree details.collsBox')?.open }; });
    // The file list since 24 November 2026 (asked: "move tags up to be above Collections on the side nav"; "Kinds can be
    // under Sheets and default be expanded"): the tags, the collections open, the sheets, the Kinds open.
    const nav2 = await p.evaluate(() => ({ order: [...document.querySelectorAll('#tree .sect')].map((s) => s.classList.contains('colls') ? 'colls' : s.classList.contains('kinds') ? 'kinds' : s.classList.contains('sheets') ? 'sheets' : s.classList.contains('group') ? 'tags' : '').filter(Boolean).filter((x, i, a) => a.indexOf(x) === i),
      kindsOpen: document.querySelector('#tree details.kindsBox')?.open, heads: [...document.querySelectorAll('#tree .sect.cat > details > summary')].map((x) => x.dataset.name),
      indent: (() => { const d = document.querySelector('#tree details.kindsBox'); const a = d?.querySelector(':scope > summary')?.getBoundingClientRect(), b = d?.querySelector(':scope > .kids > .file')?.getBoundingClientRect(); return a && b ? Math.round(b.left - a.left) : null; })() }));
    check(t, nav.open && nav2.order.join() === 'tags,colls,sheets,kinds' && nav2.kindsOpen && nav2.indent >= 12 && !nav2.heads.some((h) => ['Notes', 'Code', 'Mixed', 'Audio', 'Video', 'Image/video galleries', 'Books and documents'].includes(h)),
      `  the file list: the tags, the collections open, the sheets, the Kinds open, each section's lines set in under it, no heading for each kind of folder (${JSON.stringify({ ...nav2, collsOpen: nav.open })})`);
    await cardsOn(p);
    await until(p, () => document.querySelector('.pane.active .kindPage > .panels > details.inboxFolder'));
    check(t, true, '  with cards, its tags are panels again');
    check(t, await p.evaluate(() => [...document.querySelectorAll('.pane.active .kindColls > details.inboxFolder > summary')].some((x) => x.dataset.path === 'collection:cv/')), '  and the collections are panels over them');
    // Opened, its cards carry what each is in it as, the panel the collection, for "Remove from collection" (collectionOut).
    await p.evaluate(() => [...document.querySelectorAll('.pane.active .kindColls > details.inboxFolder > summary')].find((x) => x.dataset.path === 'collection:cv/').querySelector('.fwords').click());
    await until(p, () => document.querySelector('.pane.active .kindColls > details.inboxFolder[open] .thumb'), null, 15000);
    const marked = await p.evaluate(() => { const d = document.querySelector('.pane.active .kindColls > details.inboxFolder[open]'); return { inColl: d.dataset.inColl, items: [...d.querySelectorAll('.thumb')].map((x) => x.dataset.item) }; });
    check(t, marked.inColl === 'cv' && marked.items.length && marked.items.every(Boolean), `  opened, it marks the collection and what each card is in it as (${JSON.stringify(marked)})`);
    await open(p, 'tag:tv/');
    await until(p, () => document.querySelector('.pane.active .tagColls .thumb[data-path="collection:cv/"]'), null, 15000);
    check(t, await p.evaluate(() => { const a = document.querySelector('.pane.active article'); return a.querySelector('.tagColls').compareDocumentPosition(a.querySelector('.tagItems')) & Node.DOCUMENT_POSITION_FOLLOWING; }), '  a tag’s page: the collections holding what is under it, as cards, over it');
    // A collection's tag: a panel in the grid, a line of the list.
    await open(p, 'collection:cv/');
    await until(p, () => document.querySelector('.pane.active .collTags details.tagPanel'), null, 15000);
    await p.evaluate(() => [...document.querySelectorAll('.pane.active .collItems .viewAs button')].find((b) => b.textContent === 'list').click());
    await until(p, () => document.querySelector('.pane.active .collItems tbody tr[data-chip="tv"]'));
    check(t, await p.evaluate(() => !document.querySelector('.pane.active .collTags') && document.querySelector('.pane.active .collItems tbody tr[data-chip="tv"]').dataset.item === '#tv'), 'a collection as a list: its tag is a line of the table (with its way out of the collection), not a panel');
    await api('/api/config', 'PUT', { tags: [], collections: [] });
  }],
  ['books', async (t) => {
    // 24 November 2026, asked: "table should show all of the metadata, title, year etc, especially for books. Need the
    // Books kind views to be tailored to books". What the book says of itself (the server's `bookInfo`, from its
    // package file) in the table's columns, "Reading" for a book begun, and "Details…" written over it.
    const listed = (await api('/api/docs')).find((d) => d.path.startsWith('cs-learning.epub/') && d.bookInfo);
    check(t, listed?.bookInfo?.author && /^\d{4}$/.test(listed.bookInfo.year || ''), `the hub lists a book with what its package file says: author, year (${JSON.stringify(listed?.bookInfo)})`);
    const p = await page(t);
    await open(p, 'cs-learning.epub/EPUB/text/ch002.xhtml');
    await until(p, () => document.querySelector('.pane.active .bookPage, .pane.active iframe, .pane.active article'), null, 15000);
    await open(p, 'kind:book/');
    await until(p, () => document.querySelector('.pane.active .itemsTable tbody tr'), null, 15000);
    const row = await p.evaluate(() => { const a = document.querySelector('.pane.active article'), head = [...a.querySelectorAll('.itemsTable thead th')].map((h) => h.textContent.replace(/[▴▾]/g, '').trim()).filter(Boolean), tr = [...a.querySelectorAll('.itemsTable tbody tr')].find((r) => r.dataset.item === 'cs-learning.epub'); return { head, by: tr?.querySelector('td.info.by')?.textContent, year: tr?.querySelector('td.info.year')?.textContent, read: tr?.querySelector('td.info.progress')?.textContent, reading: [...a.querySelectorAll('.reading .readingCard')].map((c) => c.textContent) }; });
    check(t, row.head.includes('Author') && row.head.includes('Year') && row.by === listed.bookInfo.author && row.year === listed.bookInfo.year, `the Books page's table: an Author and a Year column, filled from the book (${JSON.stringify(row)})`);
    check(t, /%/.test(row.read || '') && row.reading.some((x) => /% read/.test(x)), '  a book begun on this device: how far, in its column and under “Reading”');
    await p.evaluate(() => [...document.querySelectorAll('.pane.active .itemsTable thead th.year button')][0].click());
    check(t, await p.evaluate(() => document.querySelector('.pane.active .itemsTable thead th.year').getAttribute('aria-sort') === 'descending'), '  sorted by year, latest first');
    // 24 November 2026, asked: "Tables should have thumbnails not just icons for all items". Every line of the Books
    // page's tables has a picture of the file itself: a book's cover, or its first page drawn small where it has none
    // (bookThumb, bookPageThumb).
    // Pictures are drawn as their lines come in sight (coverSeen): the lines on the screen are the ones asked.
    await p.evaluate(() => { window.__inSight = () => [...document.querySelectorAll('.pane.active table.collList tbody tr .tthumb')].filter((b) => { const r = b.getBoundingClientRect(); return r.width && r.bottom > 0 && r.top < innerHeight; }); });
    const pics = async () => p.evaluate(() => window.__inSight().map((b) => (b.querySelector('img') ? 'img' : b.querySelector('video') ? 'video' : 'sign')));
    await until(p, () => window.__inSight().every((b) => b.querySelector('img, video')), null, 15000).catch(() => {});
    const got = await pics();
    check(t, got.length >= 2 && got.every((x) => x !== 'sign'), `every line of the Books page's tables has a picture, none a sign (${got.join(' ')})`);
    await open(p, 'kind:document/');
    await p.evaluate(() => { window.__inSight = () => [...document.querySelectorAll('.pane.active table.collList tbody tr .tthumb')].filter((b) => { const r = b.getBoundingClientRect(); return r.width && r.bottom > 0 && r.top < innerHeight; }); });
    await until(p, () => window.__inSight().length && window.__inSight().every((b) => b.querySelector('img, video')), null, 15000).catch(() => {});
    const docsGot = await pics();
    check(t, docsGot.length >= 1 && docsGot.every((x) => x !== 'sign'), `  and the Documents page's lines in sight (${docsGot.join(' ')})`);
    await open(p, 'kind:book/');
    await until(p, () => document.querySelector('.pane.active .itemsTable tbody tr'), null, 15000);
    await cardsOn(p);
    await until(p, () => document.querySelector('.pane.active .booksPage details.inboxFolder'), null, 15000);
    const cards = await p.evaluate(() => [...document.querySelectorAll('.pane.active .booksPage > .panels > details.inboxFolder > summary')].map((s) => s.textContent));
    check(t, cards.some((c) => /Authors/.test(c)), `with cards: the books by author, a panel each (${cards.join(' | ')})`);
  }],
  ['edit in organize', async (t) => {
    // 24 November 2026, asked: "Allow editing a books metadata and most files, from their table entries or their long
    // tap/... menus - goes to its entry in organize". The ✎ on a book's line, and "Edit in Organize…" in a file's menu.
    const p = await page(t);
    await open(p, 'kind:book/');
    await until(p, () => document.querySelector('.pane.active .itemsTable tbody tr[data-book="cs-learning.epub"] .editB'), null, 15000);
    await p.click('.pane.active .itemsTable tbody tr[data-book="cs-learning.epub"] .editB');
    await until(p, () => document.querySelector('#organize .orgSide:not([hidden])')?.dataset.path === 'cs-learning.epub', null, 15000);
    const at = await p.evaluate(() => ({ tab: document.querySelector('#organize .orgTab.on')?.textContent, cur: document.querySelector('#organize .orgRow.cur')?.dataset.path, fields: [...document.querySelectorAll('#organize .orgSide [data-key^="side:"]')].map((x) => x.dataset.key), focus: document.activeElement?.dataset.key }));
    check(t, at.tab === 'Files' && at.cur === 'cs-learning.epub' && at.fields.includes('side:title') && at.fields.includes('side:artist'), `the ✎ on a book's line opens Organize at its own line, its details there to change (${JSON.stringify(at)})`);
    await p.fill('#organize .orgSide [data-key="side:year"]', '2025');
    await p.press('#organize .orgSide [data-key="side:year"]', 'Tab');
    await until(p, () => /Changes \(\d+\)/.test(document.querySelector('#organize .orgTab:last-child')?.textContent || ''));
    check(t, true, '  a year written there is in the draft, to apply under Changes');
    await p.click('#organize .orgClose');
    // A file's menu: "Edit in Organize…", opening on that file.
    await open(p, 'trips/');
    await until(p, () => document.querySelector('.pane.active [data-path="trips/notes.md"]'), null, 15000);
    await p.click('.pane.active [data-path="trips/notes.md"]', { button: 'right' });
    await until(p, () => !document.getElementById('itemMenu').hidden);
    const lines = await p.evaluate(() => [...document.querySelectorAll('#itemMenu button')].map((b) => b.textContent));
    check(t, lines.includes('Edit in Organize…'), `a file's menu has “Edit in Organize…” (${lines.join(' · ')})`);
    await p.evaluate(() => [...document.querySelectorAll('#itemMenu button')].find((b) => b.textContent === 'Edit in Organize…').click());
    await until(p, () => document.querySelector('#organize .orgSide:not([hidden])')?.dataset.path === 'trips/notes.md', null, 15000);
    check(t, true, '  it opens Organize at that file');
    await p.click('#organize .orgClose');
  }],
  ['HEIC photos added', async (t) => {
    // 2 December 2026, asked: "make all HEICs import as GIF", then "GIF for moving, JPEG for still". A HEIC added through
    // the dialog is made, on this device, a JPEG when it holds one picture and a looping GIF when it holds several,
    // under its own name with the new ending; the HEIC itself is not sent. Chromium has no HEIC decoder of its own, so
    // this is the hub's (js/heic.js, /vendor/heic/).
    const p = await page(t);
    await open(p, 'FRONTPAGE.md');
    const heic = (n) => readFileSync(new URL(`./heic/${n}.heic`, import.meta.url));
    await p.setInputFiles('#fileInput', [{ name: 'IMG_0001.HEIC', mimeType: 'image/heic', buffer: heic('still') }, { name: 'IMG_0002.HEIC', mimeType: 'image/heic', buffer: heic('burst') }]);
    await until(p, () => !document.getElementById('gate').hidden && document.querySelectorAll('#gate .upFile').length === 2);
    const says = await p.evaluate(() => [document.querySelector('#gate p').textContent, [...document.querySelectorAll('#gate .upFile small')].map((s) => s.textContent).join(' | ')]);
    check(t, /HEIC photos are made a JPEG as they are added, or a looping GIF/.test(says[0]) && !/kept but not listed/.test(says.join()) && /made a JPEG or GIF/.test(says[1]), `the dialog says what becomes of them (${says.join(' / ')})`);
    await p.click('#gate button.main');
    let listed = [];
    for (const end = Date.now() + 60000; Date.now() < end && listed.length < 2; await new Promise((r) => setTimeout(r, 300))) listed = (await api('/api/files?path=inbox')).map((f) => f.path).filter((x) => /IMG_000[12]/.test(x));
    check(t, listed && listed.includes('inbox/IMG_0001.jpg') && listed.includes('inbox/IMG_0002.gif') && !listed.some((x) => /\.heic$/i.test(x)), `one picture is a JPEG, several a GIF, and no HEIC is sent (${listed})`);
    const [jpg, gif] = await Promise.all(['inbox/IMG_0001.jpg', 'inbox/IMG_0002.gif'].map((x) => fetch(base + '/raw/' + x).then((r) => r.arrayBuffer()).then((b) => Buffer.from(b))));
    check(t, jpg[0] === 0xff && jpg[1] === 0xd8 && gif.subarray(0, 6).toString() === 'GIF89a' && gif.includes(Buffer.from('NETSCAPE2.0')) && [...gif.toString('latin1').matchAll(/\x21\xF9\x04/g)].length === 4, `the JPEG is a JPEG, the GIF loops through its four frames (${jpg.length} B, ${gif.length} B)`);
    const shown = await p.evaluate(async () => { const i = new Image(); i.src = '/raw/inbox/IMG_0001.jpg'; await i.decode(); return [i.naturalWidth, i.naturalHeight]; });
    check(t, shown[0] === 64 && shown[1] === 48, `and Chromium draws it at its own size (${shown})`);
  }],
  ['organize right click', async (t) => {
    // 1 December 2026, asked: "Allow deleting from everything in the Organize tab, in bulk etc via right click - give all
    // organize items the regular file context menu that exists in the regular hub". A right click on a line of
    // Organize's table is the reader's own menu for that file; on one of several picked, the menu for all of them,
    // whose "Delete N files…" takes them off the hub after one question.
    for (const n of ['one', 'two', 'three']) await fetch(base + '/api/upload?path=' + encodeURIComponent(`bulkdel/bulk ${n}.md`), { method: 'POST', body: `# Bulk ${n}\n` });
    const p = await page(t);
    await open(p, 'bulkdel/');
    if (await p.evaluate(() => document.getElementById('settings').hidden)) await p.locator('#settingsBtn').click();
    await until(p, () => [...document.querySelectorAll('#settings button')].some((b) => /^organize…/.test(b.textContent)), null, 15000);
    await p.evaluate(() => [...document.querySelectorAll('#settings button')].find((b) => /^organize…/.test(b.textContent)).click());
    await until(p, () => document.querySelector('#organize .orgTab.on'));
    await p.evaluate(() => document.querySelector('#organize .orgTab').click());   // Files
    await p.fill('#organize .orgBar input[type="search"]', 'bulkdel');
    const row = (n) => `#organize .orgSpace > .orgRow[data-path="bulkdel/bulk ${n}.md"]`;
    await until(p, (sel) => document.querySelector(sel), row('three'), 15000);
    await p.click(row('one') + ' .orgName', { button: 'right' });
    await until(p, () => !document.getElementById('itemMenu').hidden);
    const one = await p.evaluate(() => ({ lines: [...document.querySelectorAll('#itemMenu button')].map((b) => b.textContent), picked: [...document.querySelectorAll('#organize .orgRow.sel')].map((r) => r.dataset.path) }));
    check(t, one.lines[0] === 'Open' && one.lines.includes('Delete…') && one.lines.includes('Tag…') && !one.lines.includes('Edit in Organize…') && one.picked.join() === 'bulkdel/bulk one.md', `a right click on a line: the reader's menu for that file, the line picked alone (${one.lines.join(' · ')})`);
    await p.keyboard.press('Escape');
    await p.click(row('two') + ' .orgName', { modifiers: [process.platform === 'darwin' ? 'Meta' : 'Control'] });
    await until(p, () => document.querySelectorAll('#organize .orgRow.sel').length === 2);
    await p.click(row('two') + ' .orgName', { button: 'right' });
    await until(p, () => !document.getElementById('itemMenu').hidden);
    const many = await p.evaluate(() => [...document.querySelectorAll('#itemMenu button')].map((b) => b.textContent));
    check(t, many[0] === 'Delete 2 files…' && many.some((x) => /^Tag…/.test(x)), `on one of two picked: the menu for both (${many.join(' · ')})`);
    await p.evaluate(() => [...document.querySelectorAll('#itemMenu button')].find((b) => b.textContent === 'Delete 2 files…').click());
    await until(p, () => !document.getElementById('gate').hidden && [...document.querySelectorAll('#gate button')].some((b) => b.textContent === 'Delete 2'));
    const asked = await p.evaluate(() => [...document.querySelectorAll('#gate .deleteList li')].map((li) => li.title));
    check(t, asked.length === 2 && asked.includes('bulkdel/bulk one.md') && asked.includes('bulkdel/bulk two.md'), `  asked once, both named (${asked.join(', ')})`);
    await p.evaluate(() => [...document.querySelectorAll('#gate button')].find((b) => b.textContent === 'Delete 2').click());
    await until(p, () => /2 files deleted/.test(document.querySelector('#gate h2')?.textContent || ''), null, 15000);
    const left = (await api('/api/docs')).map((d) => d.path).filter((x) => x.startsWith('bulkdel/'));
    check(t, left.join() === 'bulkdel/bulk three.md', `  both off the hub, the third left (${left.join(', ')})`);
    const lines = await until(p, () => document.querySelectorAll('#organize .orgSpace > .orgRow[data-path^="bulkdel/"]').length === 1, null, 10000).then(() => true, () => false);
    check(t, lines, '  and out of the table');
    await p.evaluate(() => [...document.querySelectorAll('#gate button')].find((b) => b.textContent === 'OK')?.click());
    await p.click('#organize .orgClose');
  }],
  ['add under a tag', async (t) => {
    // 12 November 2026: a tag has "+ Add…" as a collection has (a name typed, put under it at once), picking into it
    // marks what is there already and takes a book's line, the pick bar is small, one "+" stands for the four buttons
    // that add, and files added go through a dialog that can tag them.
    await api('/api/config', 'PUT', { tags: [{ tag: 'alpha', ts: 1, items: [{ label: 'Attack', target: 'attack.md' }] }] });
    const p = await page(t), tagOf = async (n) => (await api('/api/config')).tags.find((g) => g.tag === n);
    const waitTag = async (n, ok) => { let g; for (let i = 0; i < 50; i++) { g = await tagOf(n); if (g && ok(g)) break; await p.waitForTimeout(100); } return g; };
    await open(p, 'tag:alpha/');
    await until(p, () => document.querySelector('.pane.active .collAddB'));
    await p.click('.pane.active .collAddB');
    await until(p, () => !document.getElementById('tagAsk').hidden && document.activeElement === document.querySelector('#tagAsk input'));
    await p.keyboard.type('trips');
    await until(p, () => document.querySelector('#tagAsk .tagSug'));
    const offered = await p.evaluate(() => [...document.querySelectorAll('#tagAsk .tagSug')].map((b) => b.firstChild.textContent));
    await p.keyboard.press('Enter');
    const a1 = await waitTag('alpha', (g) => g.items.length === 2);
    check(t, a1.items.some((it) => it.target === 'trips/') && !offered.some((o) => o.startsWith('#')), `“+ Add…” on a tag’s page: a name typed, Enter puts it under the tag; no tags are offered (${offered.join(', ')})`);
    await p.evaluate(() => [...document.querySelectorAll('#tagAsk .qlink')].find((b) => /pick from the lists/.test(b.textContent)).click());
    await until(p, () => !document.getElementById('pickBar').hidden && /goes under #alpha/.test(document.getElementById('pickBar').textContent));
    const bar = await p.evaluate(() => ({ seen: [...document.querySelectorAll('#pickBar button, #pickBar input')].filter((b) => b.offsetWidth).map((b) => b.textContent || 'input'), tools: document.getElementById('treeTools').offsetWidth, off: [...document.querySelectorAll('#pickBar button')].find((b) => b.textContent === 'add to it').disabled }));
    check(t, JSON.stringify(bar.seen) === JSON.stringify(['cancel', 'add to it']) && bar.off && !bar.tools, `picking into a tag: the bar is “cancel” and “add to it” (off until something is picked), no name asked, the list’s own buttons away (${JSON.stringify(bar)})`);
    await p.evaluate(() => { for (const d of document.querySelectorAll('#tree details')) d.open = true; });
    await until(p, () => document.querySelector('#tree .file[data-path="attack.md"] .pickBtn') && document.querySelector('#tree .file[data-book] .pickBtn'));
    const had = await p.evaluate(() => { const b = document.querySelector('#tree .file[data-path="attack.md"] .pickBtn'); b.click(); return [b.textContent, b.classList.contains('has'), document.getElementById('pickBar').textContent.includes('picked')]; });
    check(t, had[0] === '✓' && had[1] && !had[2], `what is under the tag already is ✓ from the start, and a press picks nothing (${had})`);
    await p.evaluate(() => document.querySelector('#tree .file[data-book] .pickBtn').click());
    await until(p, () => /1 picked · under #alpha/.test(document.getElementById('pickBar').textContent));
    check(t, await p.evaluate(() => [...document.querySelectorAll('#pickBar button')].filter((b) => b.offsetWidth).map((b) => b.textContent).join()) === 'cancel,add to it,more…', '  once something is picked, “more…” is offered (a collection, kept here or not, put away)');
    await p.evaluate(() => [...document.querySelectorAll('#pickBar button')].find((b) => b.textContent === 'add to it').click());
    const a2 = await waitTag('alpha', (g) => g.items.length === 3);
    check(t, a2.items.some((it) => it.target === 'cs-learning.epub'), `a book’s line has a “+” while picking, and the book goes under the tag (${a2.items.map((it) => it.target).join(', ')})`);
    // One "+" in the list, with the ways to add in its menu, page capture last; beside it only the quick memo's
    // microphone (ORGANIZATION.md, step 6, decided: "a quick voice memo button" in the nav's top row).
    const tools = await p.evaluate(() => [...document.querySelectorAll('#treeTools button')].filter((b) => b.offsetWidth).map((b) => b.id));
    await p.click('#newBtn');
    const menu = await p.evaluate(() => [...document.querySelectorAll('#itemMenu button')].map((b) => b.textContent));
    check(t, tools.join() === 'quickMemoBtn,newBtn' && menu.join('|') === 'Add files…|Scan pages…|Record a voice memo…|Write a clip…|Upload a folder…|Make a tag…|Capture a page…', `one “+” over the list, its menu the six ways to add and page capture (${tools}: ${menu.join(', ')})`);
    // "Capture a page…" opens page capture (another app, SUITE.html's port 8765) in a tab of its own, sending it nothing,
    // once its whole address is shown and "Open" pressed (21 November 2026: every link out asks first; REVIEW.md 152).
    const [opened, shut, said] = await p.evaluate(() => {
      const was = window.open; let asked;
      window.open = (...a) => { asked = a; return null; };
      [...document.querySelectorAll('#itemMenu button')].find((b) => b.textContent === 'Capture a page…').click();
      const before = asked, url = document.querySelector('#gate:not([hidden]) .outAsk .outUrl')?.textContent;
      [...document.querySelectorAll('#gate .outAsk button')].find((b) => b.textContent === 'Open')?.click();
      window.open = was;
      return [before ? null : asked, document.getElementById('itemMenu').hidden, url];
    });
    check(t, said === 'https://learner-servr.local:8765/' && opened?.[0] === 'https://learner-servr.local:8765/' && opened[1] === '_blank' && /noopener/.test(opened[2]) && /noreferrer/.test(opened[2]) && shut,
      `“Capture a page…” asks with the address first, then opens page capture at the suite's name, in a new tab, with no opener or referrer, and the menu closes (${said}; ${opened}, ${shut})`);
    // Files added: the dialog, with tags; nothing is added until it says so.
    await p.setInputFiles('#fileInput', [{ name: 'graph notes.md', mimeType: 'text/markdown', buffer: Buffer.from('# Graphs\n\nText.\n') }, { name: 'left out.md', mimeType: 'text/markdown', buffer: Buffer.from('# No\n') }]);
    await until(p, () => !document.getElementById('gate').hidden && document.querySelectorAll('#gate .upFile').length === 2);
    const before = (await api('/api/files?path=inbox')).some?.((f) => /graph notes/.test(f.path));
    await p.evaluate(() => [...document.querySelectorAll('#gate .upFile')].find((r) => /left out/.test(r.textContent)).querySelector('button').click());
    await p.evaluate(() => [...document.querySelectorAll('#gate .tags .tag')].find((b) => b.textContent === '#alpha').click());
    await p.evaluate(() => { const i = document.querySelector('#gate .tagRow input'); i.value += ' graphs'; i.dispatchEvent(new Event('input')); });
    const says = await p.evaluate(() => [document.querySelector('#gate p').textContent, document.querySelector('#gate button.main').textContent, document.querySelector('#gate .tagRow input').value]);
    await p.click('#gate button.main');
    const g1 = await waitTag('graphs', (g) => g.items.length === 1), a3 = await tagOf('alpha');
    check(t, !before && /^One file/.test(says[0]) && says[1] === 'Add it' && says[2] === '#alpha graphs' && g1?.items[0]?.target === 'inbox/graph%20notes.md' && a3.items.some((it) => it.target === 'inbox/graph%20notes.md'), `files added open a dialog: one left out, a tag pressed and one typed, then it is added and under both (${says.join(' | ')})`);
    await until(p, () => fetch('/api/files?path=inbox').then((r) => r.json()).then((l) => l.some((f) => f.path === 'inbox/graph notes.md') && !l.some((f) => /left out/.test(f.path))));
    check(t, true, '  the one left out was not sent');
    // From a tag: "files from this device…" opens the chooser with the tag written in.
    await open(p, 'tag:graphs/');
    await until(p, () => document.querySelector('.pane.active .collAddB'));
    await p.click('.pane.active .collAddB');
    const [chooser] = await Promise.all([p.waitForEvent('filechooser'), p.evaluate(() => [...document.querySelectorAll('#tagAsk .qlink')].find((b) => /files from this device/.test(b.textContent)).click())]);
    await chooser.setFiles([{ name: 'second.md', mimeType: 'text/markdown', buffer: Buffer.from('# Second\n') }]);
    await until(p, () => document.querySelector('#gate .tagRow input')?.value === '#graphs');
    await p.click('#gate button.main');
    check(t, (await waitTag('graphs', (g) => g.items.length === 2)).items.some((it) => it.target === 'inbox/second.md'), 'from a tag, “files from this device…” adds them with the tag written in');
  }],
  ['uploads flattened', async (t) => {
    // ORGANIZATION.md, step 4 (22 November 2026): a folder uploaded is put under one tag, its own name to begin with;
    // its inner folders are ticks, nested under that tag; a tag that exists already says so, and they join it; the
    // folder is kept on the hub's disk under a free name when its own is taken; a file the hub had already elsewhere is
    // not sent again (asked first by its SHA-256), and is put under the tags where it is.
    await fetch(base + '/api/upload?path=' + encodeURIComponent('Course/old.md'), { method: 'POST', body: '# Old course\n' });
    await fetch(base + '/api/upload?path=' + encodeURIComponent('elsewhere/dup.md'), { method: 'POST', body: '# The same bytes\n\nTwice.\n' });
    await api('/api/config', 'PUT', { tags: [{ tag: 'course', ts: 1, items: [{ label: 'Old', target: 'Course/old.md' }] }] });
    const dir = join(work, 'upload-src', 'Course');
    rmSync(join(work, 'upload-src'), { recursive: true, force: true });
    for (const [rel, text] of [['readme.md', '# Read me\n'], ['week 1/a.md', '# A\n'], ['week 2/b.md', '# B\n'], ['dup.md', '# The same bytes\n\nTwice.\n']]) { mkdirSync(dirname(join(dir, rel)), { recursive: true }); writeFileSync(join(dir, rel), text); }
    const p = await page(t);
    await open(p, 'FRONTPAGE.md');
    await p.setInputFiles('#folderInput', dir);
    await until(p, () => !document.getElementById('gate').hidden && document.querySelector('#gate details.innerTags'));
    const seen = await p.evaluate(() => ({
      tag: document.querySelector('#gate .tagRow input').value, says: document.querySelector('#gate .tagSays').textContent,
      inner: document.querySelector('#gate details.innerTags summary').textContent, kept: document.querySelector('#gate details.keptAs summary').textContent,
      add: document.querySelector('#gate button.main').textContent,
    }));
    check(t, seen.tag === '#Course' && /#course is a tag already, with 1 item/.test(seen.says) && seen.add === 'Add, under #course', `one tag box, the folder's name in it; the tag there already is named, and joined (${seen.tag} | ${seen.says} | ${seen.add})`);
    check(t, /2 of 2/.test(seen.inner) && /“Course 2\/”/.test(seen.kept), `the inner folders ticked; kept as “Course 2/”, since “Course” is taken (${seen.inner} | ${seen.kept})`);
    await p.evaluate(() => { const i = document.querySelector('#gate .tagRow input'); i.value = ''; i.dispatchEvent(new Event('input')); });
    const none = await p.evaluate(() => [document.querySelector('#gate button.main').textContent, document.querySelector('#gate .tagSays').textContent]);
    check(t, none[0] === 'Add with no tag' && /Untagged/.test(none[1]), `emptied, the button says so, and where they go (${none.join(' | ')})`);
    await p.evaluate(() => { const i = document.querySelector('#gate .tagRow input'); i.value = '#course'; i.dispatchEvent(new Event('input')); });
    await p.click('#gate button.main');
    await until(p, () => /added/.test(document.querySelector('#gate p')?.textContent || '') && [...document.querySelectorAll('#gate button.main')].some((b) => b.textContent === 'OK'), undefined, 15000);
    const said = await p.evaluate(() => [...document.querySelectorAll('#gate p')].map((x) => x.textContent).join(' | '));
    const files = (await api('/api/files?path=' + encodeURIComponent('Course 2'))).map((f) => f.path).filter((x) => !x.endsWith('/FRONTPAGE.md')).sort();
    check(t, files.join() === 'Course 2/readme.md,Course 2/week 1/a.md,Course 2/week 2/b.md' && /1 the hub had already elsewhere/.test(said), `kept in “Course 2/”, the copy the hub had not sent again (${files.join(', ')} | ${said})`);
    let tags = [];
    const of = (n) => (tags.find((g) => g.tag === n)?.items || []).map((x) => x.target).sort().join();
    for (let i = 0; i < 50 && !of('course:week-2'); i++) { await p.waitForTimeout(100); tags = (await api('/api/config')).tags; }
    check(t, of('course') === 'Course%202/,Course/old.md,elsewhere/dup.md' && of('course:week-1') === 'Course%202/week%201/' && of('course:week-2') === 'Course%202/week%202/',
      `the tag holds the folder, each inner folder its nested tag, the merged file is under the tag where it is (${of('course')} | ${of('course:week-1')} | ${of('course:week-2')})`);
    const index = readFileSync(join(ws, '.hub-index', 'by-path.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    check(t, index.some((x) => x.path === 'Course 2/week 1/a.md' && /^[0-9a-f]{64}$/.test(x.sha256) && x.from?.device), 'the hub keeps each file’s SHA-256 and the device it came from');
  }],
  ['a locked folder', async (t) => {
    // ORGANIZATION.md, step 5 (22 November 2026): the hub keeps the lock too. A folder locked is left out of the list the
    // hub sends and its files are not served until the password has been given to the hub, for this device; the reader
    // still shows the folder, as a lock to open; "lock now" ends it on the hub as well; and no device can take a lock away
    // without having unlocked it.
    await fetch(base + '/api/upload?path=' + encodeURIComponent('Vaulted/secret.md'), { method: 'POST', body: '# Secret\n\nThe vaulted words.\n' });
    const salt = Buffer.from('saltsaltsaltsalt').toString('base64'), hash = pbkdf2Sync('open sesame', Buffer.from(salt, 'base64'), 100000, 32, 'sha256').toString('base64');
    await api('/api/config', 'PUT', { locks: { Vaulted: { salt, hash } } });
    const raw = async () => (await fetch(base + '/raw/Vaulted/secret.md')).status;
    const listed = async () => (await api('/api/docs')).some((d) => d.path.startsWith('Vaulted/'));
    check(t, (await raw()) === 404 && !(await listed()), 'locked: the hub serves none of it and lists none of it');
    const p = await page(t);
    await open(p, 'Vaulted/FRONTPAGE.md');
    await until(p, () => document.querySelector('.pane.active .lockbox input[type=password]'));
    check(t, true, 'the reader still shows the folder, as a lock to open (a stand-in, since the hub lists nothing of it)');
    await p.fill('.pane.active .lockbox input[type=password]', 'wrong');
    await p.click('.pane.active .lockbox button.main');
    await until(p, () => /not the password/.test(document.querySelector('.pane.active .lockbox .say')?.textContent || ''));
    await p.fill('.pane.active .lockbox input[type=password]', 'open sesame');
    await p.click('.pane.active .lockbox button.main');
    await until(p, () => !document.querySelector('.pane.active .lockbox'), undefined, 10000);
    const shown = await p.evaluate(() => document.querySelector('.pane.active').textContent + ' | ' + document.getElementById('tree').textContent);
    check(t, /secret/i.test(shown), `and the reader, having fetched the list again, shows what is in it (${shown.slice(0, 120)}…)`);
    check(t, (await raw()) === 200 && (await listed()), 'the password typed opens it on the hub too: its files are served and listed');
    // This check and the reader are one device to the hub (this computer): locking again ends the reader's unlock too.
    await api('/api/lock', 'POST', {});
    check(t, (await raw()) === 404, 'locked again on the hub (POST /api/lock), its files are not served');
    await api('/api/config', 'PUT', { locks: {} });
    check(t, !!(await api('/api/config')).locks?.Vaulted, 'and a device that has not unlocked it cannot take the lock away');
    await api('/api/unlock', 'POST', { target: 'Vaulted', password: 'open sesame' });
    await api('/api/config', 'PUT', { locks: {} });
    check(t, !(await api('/api/config')).locks?.Vaulted && (await raw()) === 200, 'once unlocked, it can');
  }],
  ['a locked tag and collection', async (t) => {
    // Asked 21 November 2026: tags and collections are locked as folders are, with the one password, and the hub sends
    // nothing under one until the password is typed. A tag's page and a collection's page show the lock; what they hold
    // is hidden everywhere in the reader and not served.
    await fetch(base + '/api/upload?path=' + encodeURIComponent('Hushed/t.md'), { method: 'POST', body: '# Hushed\n\nQuiet words.\n' });
    await fetch(base + '/api/upload?path=' + encodeURIComponent('Kept apart/c.md'), { method: 'POST', body: '# Apart\n\nKept apart.\n' });
    await api('/api/config', 'PUT', { tags: [{ tag: 'hush', ts: 1, items: [{ label: 'Hushed', target: 'Hushed/' }] }], collections: [{ id: 'apart', name: 'Apart', v: 2, tags: [], items: [{ target: 'Kept%20apart/c.md' }] }] });
    const salt = Buffer.from('saltsaltsaltsalt').toString('base64'), hash = pbkdf2Sync('open sesame', Buffer.from(salt, 'base64'), 100000, 32, 'sha256').toString('base64');
    await api('/api/config', 'PUT', { tagLocks: { hush: { salt, hash } }, collLocks: { apart: { salt, hash } } });
    await api('/api/lock', 'POST', {});
    const status = async (path) => (await fetch(base + '/raw/' + path.split('/').map(encodeURIComponent).join('/'))).status;
    check(t, (await status('Hushed/t.md')) === 404 && (await status('Kept apart/c.md')) === 404, 'the hub serves neither what the tag holds nor what the collection holds');
    const p = await page(t);
    await open(p, 'tag:hush/');
    await until(p, () => /#hush is locked/.test(document.querySelector('.pane.active .lockbox h2')?.textContent || ''));
    await open(p, 'collection:apart/');
    await until(p, () => /“Apart” is locked/.test(document.querySelector('.pane.active .lockbox h2')?.textContent || ''));
    check(t, true, 'the tag’s page and the collection’s page are each a lock to open');
    await p.fill('.pane.active .lockbox input[type=password]', 'open sesame');
    await p.click('.pane.active .lockbox button.main');
    await until(p, () => !document.querySelector('.pane.active .lockbox') && /c\.md|Kept apart|^Apart$/m.test([...document.querySelectorAll('.pane.active [data-path], .pane.active tr, .pane.active .thumb')].map((e) => (e.dataset.path || '') + ' ' + e.textContent).join('\n')), undefined, 10000);   // what it holds, not only its title
    check(t, (await status('Kept apart/c.md')) === 200 && (await status('Hushed/t.md')) === 404, 'the collection opened, on the hub too; the tag is still locked (each is opened by itself)');
    await api('/api/unlock', 'POST', { target: '#hush', password: 'open sesame' });
    await api('/api/config', 'PUT', { tagLocks: {}, collLocks: {} });
    const c = await api('/api/config');
    check(t, !c.tagLocks && !c.collLocks, `unlocked, both locks can be taken off (${JSON.stringify([c.tagLocks, c.collLocks])})`);
  }],
  ['move over', async (t) => {
    // ORGANIZATION.md, step 5: the Move over page. A report that changes nothing, a review a folder at a time ("Accept
    // all as suggested"), applying (a copy of the settings first, the tags, the collections made groups of tags, the
    // front page on its tag's page), and "Put it back as it was".
    for (const [f, text] of [['Moving/FRONTPAGE.md', '# Moving\n\nWhat moves over.\n'], ['Moving/ch1/a.md', '# A\n\nOne.\n'], ['Moving/ch2/b.md', '# B\n\nTwo.\n']]) await fetch(base + '/api/upload?path=' + encodeURIComponent(f), { method: 'POST', body: text });
    const before = (await api('/api/config')).collections || [];
    await api('/api/config', 'PUT', { collections: [...before, { id: 'oldshelf', name: 'Old shelf', ts: 1, items: [{ target: 'attack.md', ts: 1 }] }] });
    const was = await api('/api/config');
    const p = await page(t);
    await open(p, 'moveover:/');
    await until(p, () => document.querySelector('.pane.active article.moveOver h1')?.textContent === 'Move over' && document.querySelector('.pane.active details.inboxFolder summary[data-folder="Moving"]'));
    const report = await p.evaluate(() => document.querySelector('.pane.active article.moveOver').textContent);
    check(t, /would become/.test(report) && /“Old shelf”/.test(report) || /1 collection would become a group/.test(report), 'the page opens on a report of what would become of the folders and the collections');
    check(t, JSON.stringify((await api('/api/config')).tags || []) === JSON.stringify(was.tags || []), '  and changes nothing by being opened');
    await p.evaluate(() => [...document.querySelectorAll('.pane.active article.moveOver button')].find((b) => b.textContent === 'Accept all as suggested').click());
    await until(p, () => /reviewed/.test(document.querySelector('.pane.active article.moveOver .editFront small')?.textContent || '') && !/ 0 of/.test(document.querySelector('.pane.active article.moveOver .editFront small').textContent));
    let rec;
    for (let i = 0; i < 40 && !(rec = (await api('/api/config')).moveOver)?.folders?.Moving; i++) await p.waitForTimeout(100);
    check(t, rec?.folders?.Moving?.tag === 'Moving' && rec.folders.Moving.inner.join() === 'ch1,ch2', `the review is kept on the hub as it goes (${JSON.stringify(rec?.folders?.Moving)})`);
    await p.evaluate(() => [...document.querySelectorAll('.pane.active article.moveOver button.main')].find((b) => /^Apply/.test(b.textContent)).click());
    await until(p, () => /^Moved over/.test(document.querySelector('.pane.active article.moveOver > p')?.textContent || ''), undefined, 15000);
    const c = await api('/api/config'), tag = (n) => (c.tags || []).find((g) => g.tag === n);
    check(t, c.moveOver?.state === 'applied' && typeof c.moveOver.at === 'number' && ['copy', 'tags', 'collections', 'fronts', 'locks', 'applied'].every((s) => c.moveOver.done.includes(s)), `applied, each step kept as done (${JSON.stringify(c.moveOver?.done)})`);
    check(t, tag('Moving')?.items.some((it) => it.target === 'Moving/') && tag('Moving:ch1')?.items.some((it) => it.target === 'Moving/ch1/') && tag('Moving:ch2'), 'the folder is a tag that holds it, its inner folders nested tags');
    const shelf = (c.collections || []).find((x) => x.id === 'oldshelf');
    check(t, shelf?.v === 2 && shelf.own && tag(shelf.own)?.items.some((it) => it.target === 'attack.md'), `the old collection is a group of tags, what it held under its own tag (${JSON.stringify(shelf)})`);
    check(t, (c.tagFronts || []).some((x) => x.tag === 'Moving' && x.path === 'Moving/FRONTPAGE.md') && (c.tagFrom || []).some((x) => x.tag === 'Moving' && x.folder === 'Moving'), 'the folder’s front page is its tag’s, and where the tag came from is kept');
    const copies = await api('/api/config/copies');
    check(t, copies.some((x) => x.copy === c.moveOver.copy), `a copy of the settings was kept first (${c.moveOver.copy})`);
    check(t, (await (await fetch(base + '/raw/' + encodeURIComponent(c.moveOver.copy))).status) === 404, '  and is not served');
    await open(p, 'tag:Moving/');
    await until(p, () => /What moves over/.test(document.querySelector('.pane.active .tagFront')?.textContent || ''));
    check(t, true, 'the tag’s page shows the folder’s front page at its top');
    await open(p, 'moveover:/');
    await until(p, () => [...document.querySelectorAll('.pane.active article.moveOver button.danger')].some((b) => /Put it back/.test(b.textContent)));
    await p.evaluate(() => [...document.querySelectorAll('.pane.active article.moveOver button.danger')].find((b) => /Put it back/.test(b.textContent)).click());
    await until(p, () => [...document.querySelectorAll('#gate button.danger')].some((b) => b.textContent === 'Put it back'));
    await p.evaluate(() => [...document.querySelectorAll('#gate button.danger')].find((b) => b.textContent === 'Put it back').click());
    await until(p, () => document.getElementById('gate').hidden, undefined, 10000);
    const back = await api('/api/config');
    check(t, back.moveOver?.state !== 'applied' && !(back.tags || []).some((g) => g.tag === 'Moving') && !(back.collections || []).find((x) => x.id === 'oldshelf')?.v, `put back as it was: no tag made of the folder, the collection old-shaped again (${back.moveOver?.state}; ${(back.tags || []).map((g) => g.tag).join(',')}; ${JSON.stringify((back.collections || []).find((x) => x.id === 'oldshelf'))})`);
    await p.waitForTimeout(1500);
    const after = await api('/api/config');
    check(t, !(after.tags || []).some((g) => g.tag === 'Moving'), '  and the reader does not send the tags it had back over it');
    // Also, once (step 8): an old sheet moved into a collection from here, its id kept. The hub's other sheets set aside
    // for it (pressed, every sheet left is moved) and put back after, on another device so this one sends nothing back.
    const had = await api('/api/config');
    await api('/api/config', 'PUT', { base: had.rev, sheets: [{ id: 'moSheet', name: 'Old sheet', ts: Date.now(), rule: { words: 'moving' }, group: 'doc' }] });
    const q = await page(t);
    await open(q, 'moveover:/');
    await until(q, () => /1 sheet is still on its own/.test(document.querySelector('.pane.active .moveOnce')?.textContent || ''), undefined, 15000);
    check(t, true, '"Also, once" offers the old sheet that is not a collection yet');
    const press = () => q.evaluate(() => [...document.querySelectorAll('.pane.active .moveOnce button')].find((b) => /^move/.test(b.textContent)).click());
    await press();
    await until(q, () => [...document.querySelectorAll('.pane.active .moveOnce button')].some((b) => /No note changes/.test(b.textContent)));
    await press();
    let moved;
    for (let i = 0; i < 40 && !((moved = await api('/api/config')).collections || []).some((x) => x.id === 'moSheet'); i++) await q.waitForTimeout(100);
    const into = (moved.collections || []).find((x) => x.id === 'moSheet');
    check(t, into?.show === 'notes' && !(moved.sheets || []).some((x) => x.id === 'moSheet'), `pressed twice, it is the notes of a collection with its id, and no longer a sheet (${JSON.stringify(into)})`);
    await q.waitForTimeout(500);
    const left = await api('/api/config');
    await api('/api/config', 'PUT', { base: left.rev, sheets: had.sheets || [], collections: (left.collections || []).filter((x) => x.id !== 'oldshelf' && x.id !== 'moSheet'), moveOver: null });   // as it was before this check
  }],
  ['tag suggestions', async (t) => {
    // Every field where a tag's name is typed offers the tags there are as one types (24 November 2026, asked: "All the
    // UIs to add a tag to an item, to anything, need to auto-suggest in the input field to existing tags"; js/tagsuggest.js,
    // suggestOn in app.js): the upload dialog's Tags, the box of "Tag…", Organize's tag on a file; never a tag locked
    // and shut on this device.
    const salt = Buffer.from('saltsaltsaltsalt').toString('base64'), hash = pbkdf2Sync('open sesame', Buffer.from(salt, 'base64'), 100000, 32, 'sha256').toString('base64');
    const c0 = await api('/api/config');
    await api('/api/config', 'PUT', { base: c0.rev, tags: [...(c0.tags || []).filter((g) => !/^sugg/.test(g.tag)), { tag: 'suggest-alpha', ts: 3, items: [{ label: 'a', target: 'attack.html', ts: 3 }] }, { tag: 'sugg:week-one', ts: 2, items: [{ label: 'a', target: 'attack.html', ts: 2 }] }, { tag: 'suggest-shut', ts: 4, items: [{ label: 's', target: 'nowhere/shut.md', ts: 4 }] }] });
    await api('/api/config', 'PUT', { tagLocks: { 'suggest-shut': { salt, hash } } });
    await api('/api/lock', 'POST', {});
    const p = await page(t);
    await open(p, 'attack.md');
    const sugs = (sel) => p.evaluate((sel) => [...document.querySelectorAll(sel + ' .tagSug')].filter((b) => b.getClientRects().length).map((b) => b.firstChild.textContent), sel);
    try {
      // The upload dialog's Tags: a field of several names.
      await p.setInputFiles('#fileInput', [{ name: 'suggested.md', mimeType: 'text/markdown', buffer: Buffer.from('# Suggested\n') }]);
      await until(p, () => !document.getElementById('gate').hidden && document.querySelector('#gate .tagRow input'));
      await p.click('#gate .tagRow input');
      await p.keyboard.type('week');
      await until(p, () => document.querySelector('#gate .tagSugs.inField:not([hidden]) .tagSug'));
      const nested = await sugs('#gate .tagSugs.inField');
      check(t, nested[0] === '#sugg:week-one' && !nested.includes('#suggest-alpha'), `the upload dialog's Tags: typing offers the tags there are, a nested name found by its level (${nested.join(', ')})`);
      await p.keyboard.press('Escape');
      check(t, await p.evaluate(() => !document.querySelector('#gate .tagSugs.inField:not([hidden])') && !document.getElementById('gate').hidden), 'Escape shuts the list and only the list');
      for (let i = 0; i < 4; i++) await p.keyboard.press('Backspace');
      await p.keyboard.type('sugg');
      await until(p, () => document.querySelector('#gate .tagSugs.inField:not([hidden]) .tagSug'));
      const first = await sugs('#gate .tagSugs.inField');
      check(t, first[0] === '#suggest-alpha' && first.includes('#sugg:week-one') && !first.includes('#suggest-shut'), `the most recent first, none locked and shut on this device (${first.join(', ')})`);
      await p.keyboard.press('ArrowDown');
      await p.keyboard.press('Enter');
      const took = await p.evaluate(() => ({ value: document.querySelector('#gate .tagRow input').value, focus: document.activeElement === document.querySelector('#gate .tagRow input'), open: !document.getElementById('gate').hidden, list: !!document.querySelector('#gate .tagSugs.inField:not([hidden])') }));
      check(t, took.value === '#sugg:week-one ' && took.focus && took.open && !took.list, `↓ then Enter takes the second in place of the word, the field keeping the cursor, the dialog still open (${JSON.stringify(took)})`);
      await p.keyboard.type('alph');
      await until(p, () => document.querySelector('#gate .tagSugs.inField:not([hidden]) .tagSug'));
      const next = await sugs('#gate .tagSugs.inField');
      check(t, next[0] === '#suggest-alpha' && !next.includes('#sugg:week-one'), `the next word: a word of a name finds it; one typed already is not offered again (${next.join(', ')})`);
      await p.locator('#gate .tagSugs.inField .tagSug').first().click();
      const pressed = await p.evaluate(() => ({ value: document.querySelector('#gate .tagRow input').value, focus: document.activeElement === document.querySelector('#gate .tagRow input') }));
      check(t, pressed.value === '#sugg:week-one #suggest-alpha ' && pressed.focus, `a press takes one too, the field keeping the cursor (${JSON.stringify(pressed)})`);
      const look = await p.evaluate(() => { const b = document.querySelector('#gate .tagRow input'); b.value = '#sugg'; b.dispatchEvent(new Event('input')); const s = document.querySelector('#gate .tagSugs.inField .tagSug'), c = getComputedStyle(s); return { border: c.borderTopWidth, bg: c.backgroundColor, radius: c.borderTopLeftRadius }; });
      check(t, look.border === '0px', `in the .tagSug look, not a dialog button's (${JSON.stringify(look)})`);
      await p.evaluate(() => document.querySelector('#gate button.x')?.click());
      await until(p, () => document.getElementById('gate').hidden);
      // "Tag…" (askTag): the same tags in the same order, none shut here.
      await p.click('.pane.active .tab.active', { button: 'right' });
      await until(p, () => [...document.querySelectorAll('#itemMenu button')].some((b) => b.textContent === 'Tag…'));
      await p.evaluate(() => [...document.querySelectorAll('#itemMenu button')].find((b) => b.textContent === 'Tag…').click());
      await until(p, () => !document.getElementById('tagAsk').hidden);
      await p.keyboard.type('sugg');
      await until(p, () => document.querySelector('#tagAsk .tagSug'));
      const asked = await sugs('#tagAsk');
      check(t, asked[0] === '#suggest-alpha' && asked.includes('#sugg:week-one') && !asked.includes('#suggest-shut'), `“Tag…” offers the same, none shut here (${asked.join(', ')})`);
      await p.keyboard.press('Escape');
      // Organize: the tag box of a file at the side, a field of one name.
      if (await p.evaluate(() => document.getElementById('settings').hidden)) await p.locator('#settingsBtn').click();
      await until(p, () => [...document.querySelectorAll('#settings button')].some((b) => /^organize…/.test(b.textContent)));
      await p.evaluate(() => [...document.querySelectorAll('#settings button')].find((b) => /^organize…/.test(b.textContent)).click());
      await until(p, () => document.querySelector('#organize .orgTab.on'));
      await p.fill('#organize .orgBar input[type="search"]', 'attack');
      await until(p, () => document.querySelector('#organize .orgSpace > .orgRow[data-path="attack.html"]'));
      await p.evaluate(() => document.querySelector('#organize .orgSpace > .orgRow[data-path="attack.html"] .orgName').click());
      await until(p, () => document.querySelector('#organize .orgSide:not([hidden]) input[data-key="sideTag"]'));
      await p.click('#organize .orgSide input[data-key="sideTag"]');
      await p.keyboard.type('alph');
      await until(p, () => document.querySelector('#organize .tagSugs.inField:not([hidden]) .tagSug'));
      const org = await sugs('#organize .tagSugs.inField');
      await p.keyboard.press('Enter');
      const orgTook = await p.evaluate(() => document.querySelector('#organize .orgSide input[data-key="sideTag"]').value);
      check(t, org[0] === '#suggest-alpha' && orgTook === 'suggest-alpha', `Organize's tag on a file: a word of the name offers it, Enter takes it (${org.join(', ')} → ${orgTook})`);
      await p.keyboard.press('Enter');
      await until(p, () => [...document.querySelectorAll('#organize .orgSide .orgTag')].some((x) => /suggest-alpha/.test(x.textContent)), null, 5000).then(() => check(t, true, '  and Enter again, the name whole, is the box\'s own: the tag goes in the draft'), () => check(t, false, '  and Enter again, the name whole, is the box\'s own: the tag goes in the draft'));
      await p.evaluate(() => document.querySelector('#organize .orgClose').click());
    } finally {
      await api('/api/unlock', 'POST', { target: '#suggest-shut', password: 'open sesame' });   // a lock is taken off only once opened
      await api('/api/config', 'PUT', { tagLocks: {} });
      const c1 = await api('/api/config');
      check(t, !c1.tagLocks, `the lock taken off again, for the checks after (${JSON.stringify(c1.tagLocks)})`);
      await api('/api/config', 'PUT', { base: c1.rev, tags: (c1.tags || []).filter((g) => !/^sugg/.test(g.tag)) });
    }
  }],
  ['organize', async (t) => {
    // Organize, the migration dialog (22 November 2026, asked; TODO.md, "Organize: the migration dialog"): opened from
    // the settings, every file in one table; tags, details and a collection put in a draft, which survives the dialog
    // closed and the page loaded again, with where it was; a folder confirmed, a tag renamed under a parent, exact
    // copies found by content and one taken off; nothing written to the hub until Apply; then each part on the hub.
    const put = (f, body) => fetch(base + '/api/upload?path=' + encodeURIComponent(f), { method: 'POST', body });
    // "Added" is in whole seconds: run by itself, this check uploads in the second the scratch workspace was made in, and
    // its files tied with the sample's (MIGRATION-READINESS.md, G1: a check that stands on its own).
    await new Promise((r) => setTimeout(r, 1100));
    for (const [f, text] of [['Sorting/ch1/a.md', '# Sort A\n\nOne.\n'], ['Sorting/ch2/b.md', '# Sort B\n\nTwo.\n'], ['Sorting/dup one.txt', 'the same bytes here\n'], ['Elsewhere/dup two.txt', 'the same bytes here\n'], ['Elsewhere/about.md', '# About\n\nBeside the copy.\n']]) await put(f, text);
    await put('Tunes/01 song.wav', silence(1));
    // A file another program keeps (js/keptby.js; 23 November 2026): the job app's attachment, with the very bytes of
    // the two copies above. It is a line of the table and nothing else: never the third copy, never taken off.
    const ATT = 'Apps/JobAppApp/attachments/' + 'ab'.repeat(32) + '.bin';
    await put(ATT, 'the same bytes here\n');
    const before = await api('/api/config');
    await api('/api/config', 'PUT', { base: before.rev, tags: [...(before.tags || []).filter((g) => g.tag !== 'oldtag'), { tag: 'oldtag', ts: 1, items: [{ label: 'a', target: 'Sorting/ch1/a.md', ts: 1 }] }] });
    const was = await api('/api/config');
    const p = await page(t);
    await open(p, 'attack.md');
    const openOrg = async () => {
      if (await p.evaluate(() => document.getElementById('settings').hidden)) await p.locator('#settingsBtn').click();
      await until(p, () => [...document.querySelectorAll('#settings button')].some((b) => /^organize…/.test(b.textContent)));
      await p.evaluate(() => [...document.querySelectorAll('#settings button')].find((b) => /^organize…/.test(b.textContent)).click());
      await until(p, () => document.querySelector('#organize .orgTab.on'));
    };
    await openOrg();
    await until(p, () => document.querySelectorAll('#organize .orgSpace > .orgRow').length > 5);
    const rowsOf = () => p.evaluate(() => [...document.querySelectorAll('#organize .orgSpace > .orgRow')].map((r) => r.dataset.path));
    const drawn = (await rowsOf()).length, total = await p.evaluate(() => Number(/(\d+) files?/.exec(document.querySelector('#organize .orgCount').textContent)?.[1] || 0));
    check(t, total > drawn && drawn > 5, `opened from the settings: every file in one table, counted, only the lines in sight drawn (${drawn} of ${total})`);
    check(t, await p.evaluate(() => [...document.querySelectorAll('#organize .orgHead .orgSort')].map((b) => b.textContent).join() === 'Name,Folder,Kind,Type,Size,Changed,Added,Opened,Tags'), 'its columns: name, folder, Kind, type, size, when it changed, when it was added, when it was opened here, tags');
    // Sorted by a heading: when opened on this device (attack.md was, just now), and when added to the hub (the files
    // uploaded by this check are the newest), the latest first on the first press.
    const sortBy = async (col) => { await p.evaluate((c) => document.querySelector(`#organize .orgHead .orgSort[data-col="${c}"]`).click(), col); await until(p, (c) => document.querySelector(`#organize .orgHead .orgSort[data-col="${c}"]`).getAttribute('aria-sort') === 'descending', col); };
    await sortBy('opened');
    await until(p, () => document.querySelector('#organize .orgSpace > .orgRow')?.dataset.path === 'attack.md');
    check(t, await p.evaluate(() => document.querySelector('#organize .orgSpace > .orgRow').children[8].textContent !== ''), 'by when opened here: the file just opened first, its day shown');
    const disk = (await api('/api/files?path=Sorting')).some((f) => typeof f.added === 'number');
    await until(p, () => !/sizes:/.test(document.querySelector('#organize .orgCount').textContent), undefined, 10000);
    await sortBy('added');
    const firstAdded = await p.evaluate(() => document.querySelector('#organize .orgSpace > .orgRow').dataset.path);
    if (process.env.HUB_SHOTS) await p.screenshot({ path: join(process.env.HUB_SHOTS, 'organize-by-added.png') });
    check(t, !disk || ['Sorting/ch1/a.md', 'Sorting/ch2/b.md', 'Sorting/dup one.txt', 'Elsewhere/dup two.txt', 'Elsewhere/about.md', 'Tunes/01 song.wav', ATT].includes(firstAdded), `by when added: one of the files just uploaded first (${disk ? firstAdded : 'this disk keeps no time a file was made'})`);
    await p.evaluate(() => document.querySelector('#organize .orgHead .orgSort[data-col="folder"]').click());
    await p.fill('#organize .orgBar input[type="search"]', 'Sorting');
    await until(p, () => [...document.querySelectorAll('#organize .orgSpace > .orgRow')].every((r) => r.dataset.path.startsWith('Sorting/')) && document.querySelectorAll('#organize .orgSpace > .orgRow').length === 3);
    check(t, true, 'words typed narrow the table');
    // Terms between ", " (as the reader's search): any one by default (29 November 2026, asked: "should be OR"), every
    // one with the switch.
    await p.fill('#organize .orgBar input[type="search"]', 'sorting, ch1');
    // Any term: the three Sorting files and whatever else holds "ch1" (other checks of the suite add such files before
    // this one: the table is the whole workspace), never one holding neither.
    await until(p, () => { const rows = [...document.querySelectorAll('#organize .orgSpace > .orgRow')]; return rows.filter((r) => r.dataset.path.startsWith('Sorting/')).length === 3 && rows.length >= 3; });
    await p.evaluate(() => document.querySelector('#organize .orgBar button.orgAny').click());
    await until(p, () => document.querySelectorAll('#organize .orgSpace > .orgRow').length === 1);
    check(t, true, 'two terms: any term at first, every file with either; switched to every term, the file with both');
    await p.evaluate(() => document.querySelector('#organize .orgBar button.orgAny').click());
    await p.fill('#organize .orgBar input[type="search"]', 'Sorting');
    await until(p, () => document.querySelectorAll('#organize .orgSpace > .orgRow').length === 3);
    await until(p, () => /KB|B$/.test([...document.querySelectorAll('#organize .orgSpace > .orgRow .orgSize')].map((x) => x.textContent).join(' ')) && !/sizes:/.test(document.querySelector('#organize .orgCount').textContent), undefined, 10000);
    check(t, true, 'the sizes come from the hub, a folder at a time');
    // The job app's file: a line saying whose, that cannot be picked; its side offers nothing.
    await p.fill('#organize .orgBar input[type="search"]', 'JobAppApp');
    await until(p, (a) => document.querySelector(`#organize .orgSpace > .orgRow[data-path="${CSS.escape(a)}"]`), ATT);
    const theirs = await p.evaluate((a) => { const r = document.querySelector(`#organize .orgSpace > .orgRow[data-path="${CSS.escape(a)}"]`), ck = r.querySelector('input[type="checkbox"]'); return { cls: r.className, off: ck.disabled, says: r.querySelector('.orgTags').textContent, size: r.querySelector('.orgSize').textContent }; }, ATT);
    check(t, /theirs/.test(theirs.cls) && theirs.off && theirs.says === 'kept by the job app' && /B$/.test(theirs.size), `a file the job app keeps is a line of the table saying so, not to be picked (${JSON.stringify(theirs)})`);
    await p.evaluate(() => document.querySelector('#organize .orgHead input[type="checkbox"]').click());   // "pick every line shown"
    await p.waitForTimeout(200);
    check(t, await p.evaluate(() => document.querySelector('#organize .orgSelBar').hidden), 'picking every line shown picks none of them');
    await p.evaluate((a) => document.querySelector(`#organize .orgSpace > .orgRow[data-path="${CSS.escape(a)}"]`).click(), ATT);
    await until(p, () => document.querySelector('#organize .orgSide') && !document.querySelector('#organize .orgSide').hidden);
    const side = await p.evaluate(() => { const s = document.querySelector('#organize .orgSide'); return { text: s.textContent, boxes: s.querySelectorAll('input, select, textarea').length, buttons: [...s.querySelectorAll('button')].map((b) => b.textContent) }; });
    check(t, /Kept by the job app/.test(side.text) && /not one of your documents/.test(side.text) && side.boxes === 0 && side.buttons.join() === '×', `its side says whose it is and offers nothing: no tag, name, details, Open or removal (${JSON.stringify(side.buttons)})`);
    if (process.env.HUB_SHOTS) await p.screenshot({ path: join(process.env.HUB_SHOTS, 'organize-kept-by.png') });
    await p.evaluate(() => document.querySelector('#organize .orgSide .orgSideX').click());
    await p.fill('#organize .orgBar input[type="search"]', 'Sorting');
    await until(p, () => document.querySelectorAll('#organize .orgSpace > .orgRow').length === 3);
    // Pick the two lessons and tag them, nested.
    const pick = (path) => p.evaluate((x) => document.querySelector(`#organize .orgSpace > .orgRow[data-path="${CSS.escape(x)}"] input[type="checkbox"]`).click(), path);
    await pick('Sorting/ch1/a.md');
    await pick('Sorting/ch2/b.md');
    await until(p, () => /2 picked/.test(document.querySelector('#organize .orgSelBar')?.textContent || ''));
    await p.evaluate(() => [...document.querySelectorAll('#organize .orgSelBar button')].find((b) => b.textContent === 'Tag…').click());
    await until(p, () => document.querySelector('#gate:not([hidden]) input'));
    await p.fill('#gate input', 'course: week 1');
    await p.evaluate(() => [...document.querySelectorAll('#gate button.main')].find((b) => b.textContent === 'Put on them').click());
    await until(p, () => document.querySelectorAll('#organize .orgSpace > .orgRow.pending .orgTag.add').length === 2);
    check(t, await p.evaluate(() => document.querySelector('#organize .orgRow.pending .orgTag.add').textContent === '+#course:week-1'), 'Tag…: the tag in the draft, nested by its colon, shown as coming');
    await p.evaluate(() => [...document.querySelectorAll('#organize .orgSelBar button')].find((b) => b.textContent === 'Collection…').click());
    await orgNewCollection(p, until);
    await p.fill('#gate input', 'Reading list');
    await p.evaluate(() => [...document.querySelectorAll('#gate button.main')].find((b) => /Make it/.test(b.textContent)).click());
    await until(p, () => document.getElementById('gate').hidden);
    // The track's details, from its side.
    await p.fill('#organize .orgBar input[type="search"]', 'song');
    await until(p, () => document.querySelectorAll('#organize .orgSpace > .orgRow').length === 1);
    await p.evaluate(() => document.querySelector('#organize .orgSpace > .orgRow .orgName').click());
    await until(p, () => document.querySelector('#organize .orgSide:not([hidden]) .detailsGrid'));
    const album = p.locator('#organize .orgSide .detailsGrid label').filter({ hasText: /^Album$/ }).locator('input');
    await album.fill('Blue');
    await album.press('Tab');
    await until(p, () => document.querySelector('#organize .orgSide .detailsGrid label.edited'));
    check(t, true, 'a file pressed opens at the side; its details written there go in the draft');
    if (process.env.HUB_SHOTS) await p.screenshot({ path: join(process.env.HUB_SHOTS, 'organize-files.png') });
    const count = await p.evaluate(() => document.querySelector('#organize .orgTab:last-child').textContent);
    check(t, /Changes \(\d+\)/.test(count), `the changes counted on their tab (${count})`);
    check(t, JSON.stringify((await api('/api/config')).tags) === JSON.stringify(was.tags) && !(await api('/api/config')).collections?.some((c) => c.name === 'Reading list'), 'nothing is written to the hub before Apply');
    // Closed, the page loaded again: picked up where it was.
    await p.evaluate(() => document.querySelector('#organize .orgClose').click());
    await until(p, () => !document.getElementById('organize'));
    await p.reload();
    await p.waitForFunction(() => document.querySelector('#tree .file, #tree summary'));
    await openOrg();
    await until(p, () => document.querySelector('#organize .orgBar input[type="search"]')?.value === 'song' && document.querySelector('#organize .orgSide:not([hidden])') && /Changes \(\d+\)/.test(document.querySelector('#organize .orgTab:last-child').textContent));
    check(t, true, 'closed and the page loaded again: the draft, what was asked and the file at the side are as they were');
    // Folders → tags: one confirmed.
    await p.evaluate(() => [...document.querySelectorAll('#organize .orgTab')].find((b) => b.textContent.startsWith('Folders')).click());
    await until(p, () => [...document.querySelectorAll('#organize .orgFolder b')].some((b) => b.textContent === 'Sorting/'));
    await p.evaluate(() => { const row = [...document.querySelectorAll('#organize .orgFolder')].find((r) => r.querySelector('b').textContent === 'Sorting/'); const box = [...row.querySelectorAll('label.checkRow')].find((l) => /confirmed/.test(l.textContent)).querySelector('input'); box.click(); });
    await until(p, () => [...document.querySelectorAll('#organize .orgFolder.pending b')].some((b) => b.textContent === 'Sorting/'));
    check(t, true, 'a folder confirmed is in the draft (the Move over page’s review, the same list)');
    if (process.env.HUB_SHOTS) await p.screenshot({ path: join(process.env.HUB_SHOTS, 'organize-folders.png') });
    // Tags: oldtag renamed under a parent.
    await p.evaluate(() => [...document.querySelectorAll('#organize .orgTab')].find((b) => b.textContent === 'Tags').click());
    await until(p, () => [...document.querySelectorAll('#organize .orgTagLine')].some((l) => /#oldtag/.test(l.textContent)));
    await p.evaluate(() => [...document.querySelectorAll('#organize .orgTagLine')].find((l) => /#oldtag/.test(l.textContent)).querySelector('button.quiet').click());
    await until(p, () => document.querySelector('#gate:not([hidden]) input'));
    await p.fill('#gate input', 'papers:oldtag');
    await p.evaluate(() => [...document.querySelectorAll('#gate button.main')].find((b) => /Rename/.test(b.textContent)).click());
    await until(p, () => /oldtag → #papers:oldtag/.test(document.querySelector('#organize .orgBody').textContent) && [...document.querySelectorAll('#organize .orgTagLine')].some((l) => /was #oldtag/.test(l.textContent)));
    check(t, true, 'a tag renamed under a parent, in the draft: the tree shows it there');
    // Duplicates: checked by content, the other copy taken off.
    await p.evaluate(() => [...document.querySelectorAll('#organize .orgTab')].find((b) => b.textContent.startsWith('Duplicates')).click());
    await until(p, () => [...document.querySelectorAll('#organize .orgBody button')].some((b) => /by content/.test(b.textContent)));
    await p.evaluate(() => [...document.querySelectorAll('#organize .orgBody button')].find((b) => /by content/.test(b.textContent)).click());
    const dupSet = 'dup one.txt';
    await until(p, (n) => [...document.querySelectorAll('#organize .orgSet')].some((x) => x.querySelector('b') && x.textContent.includes(n)), dupSet, 15000);
    check(t, await p.evaluate((n) => [...document.querySelectorAll('#organize .orgSet')].find((x) => x.querySelector('b') && x.textContent.includes(n)).textContent.includes('dup two.txt'), dupSet), 'the two files the reader does not list are in the table too, and found to be one by content');
    await p.evaluate((n) => [...[...document.querySelectorAll('#organize .orgSet')].find((x) => x.querySelector('b') && x.textContent.includes(n)).querySelectorAll('button')].find((b) => /^Keep only /.test(b.textContent)).click(), dupSet);
    await until(p, (n) => /taken off when applied/.test([...document.querySelectorAll('#organize .orgSet')].find((x) => x.querySelector('b') && x.textContent.includes(n))?.textContent || ''), dupSet);
    check(t, true, 'exact copies found by the hub’s SHA-256; the copy not kept is to be taken off');
    const dupText = await p.evaluate((n) => [...document.querySelectorAll('#organize .orgSet')].find((x) => x.querySelector('b') && x.textContent.includes(n)).textContent, dupSet);
    check(t, /^2 copies/.test(dupText) && !/JobAppApp/.test(await p.evaluate(() => document.querySelector('#organize .orgBody').textContent)), `the job app's attachment with the same bytes is not a third copy, and is nowhere among the duplicates (${dupText.slice(0, 40)})`);
    // Changes: looked over, then applied.
    await p.evaluate(() => [...document.querySelectorAll('#organize .orgTab')].find((b) => b.textContent.startsWith('Changes')).click());
    const lines = await p.evaluate(() => [...document.querySelectorAll('#organize .orgChanges li > span')].map((x) => x.textContent));
    check(t, lines.some((l) => /^Folder Sorting\/ becomes #Sorting/.test(l)) && lines.some((l) => /^Rename #oldtag → #papers:oldtag/.test(l)) && lines.some((l) => /^Put #course:week-1 on 2 files/.test(l)) && lines.some((l) => /^Album: “Blue” on 1 file/.test(l)) && lines.some((l) => /^New collection “Reading list”/.test(l)) && lines.some((l) => /^Take off the hub: /.test(l)), `the draft as lines (${lines.join(' | ')})`);
    await p.evaluate(() => [...document.querySelectorAll('#organize .orgBody button.main')].find((b) => /^Apply/.test(b.textContent)).click());
    await until(p, () => /^Applied/.test(document.querySelector('#organize .orgBody h4')?.textContent || ''), undefined, 20000);
    check(t, (await fetch(base + '/raw/' + ATT.split('/').map(encodeURIComponent).join('/'))).status === 200, 'after Apply the job app’s file is on the hub as it was');
    const c = await api('/api/config'), tag = (n) => (c.tags || []).find((g) => g.tag.toLowerCase() === n.toLowerCase());
    check(t, tag('course:week-1')?.items.map((it) => it.target).sort().join() === 'Sorting/ch1/a.md,Sorting/ch2/b.md', `the tag put on both files, on the hub (${JSON.stringify(tag('course:week-1')?.items)})`);
    check(t, tag('papers:oldtag')?.items.some((it) => it.target === 'Sorting/ch1/a.md') && !tag('oldtag'), 'the tag renamed under its parent, what it held kept');
    check(t, tag('Sorting')?.items.some((it) => it.target === 'Sorting/'), 'the folder confirmed is a tag that holds it');
    const reading = (c.collections || []).find((x) => x.name === 'Reading list');
    check(t, reading?.v === 2 && reading.own && tag(reading.own)?.items.length === 2, `the collection made as a group of tags, its files under its own tag (${JSON.stringify(reading)})`);
    const meta = await api('/api/meta?since=0'), song = meta.items.find((e) => e.path === 'Tunes/01 song.wav');
    check(t, song?.mine?.album === 'Blue', `the track's details written on the hub (${JSON.stringify(song?.mine)})`);
    const removed = await api('/api/removed');
    const gone = ['Sorting/dup one.txt', 'Elsewhere/dup two.txt'].filter((x) => removed.some((r) => r.from === x));
    check(t, gone.length === 1, `one of the two exact copies taken off the hub, kept aside (${gone})`);
    check(t, (await api('/api/config/copies')).some((x) => x.copy === c.moveOver?.copy), 'a copy of the settings was kept before anything was written');
    check(t, await p.evaluate(() => [...document.querySelectorAll('#organize button.danger')].some((b) => /Put the settings back/.test(b.textContent)) && !/Changes \(/.test(document.querySelector('#organize .orgTab:last-child').textContent)), 'after: what was done, the draft empty, and a way to put the settings back');
    if (process.env.HUB_SHOTS) await p.screenshot({ path: join(process.env.HUB_SHOTS, 'organize-changes.png') });
    // On a phone: the same dialog, a line per file of two rows, the side as a sheet.
    const q = await page(t, PHONE);
    await open(q, 'attack.md');
    await q.evaluate(() => document.getElementById('settingsBtn').click());
    await until(q, () => [...document.querySelectorAll('#settings button')].some((b) => /^organize…/.test(b.textContent)));
    await q.evaluate(() => [...document.querySelectorAll('#settings button')].find((b) => /^organize…/.test(b.textContent)).click());
    await until(q, () => document.querySelectorAll('#organize .orgSpace > .orgRow').length > 3);
    const look = await q.evaluate(() => { const r = document.querySelector('#organize .orgSpace > .orgRow'), c = document.querySelector('#organize .orgCard').getBoundingClientRect(); return { h: r.getBoundingClientRect().height, line2: getComputedStyle(r.querySelector('.orgLine2')).display, w: c.width, wide: document.documentElement.scrollWidth <= innerWidth }; });
    check(t, look.h === 56 && look.line2 === 'block' && look.w === 390 && look.wide, `on a phone: the whole screen, a line of two rows each (${JSON.stringify(look)})`);
    await q.evaluate(() => document.querySelector('#organize .orgSpace > .orgRow .orgName').click());
    await until(q, () => document.querySelector('#organize .orgSide:not([hidden])'));
    const sheet = await q.evaluate(() => { const s = document.querySelector('#organize .orgSide').getBoundingClientRect(); return { bottom: Math.round(s.bottom), left: s.left, w: s.width }; });
    check(t, sheet.bottom === 844 && sheet.left === 0 && sheet.w === 390, `the side is a sheet at the foot of the screen (${JSON.stringify(sheet)})`);
    if (process.env.HUB_SHOTS) await q.screenshot({ path: join(process.env.HUB_SHOTS, 'organize-phone.png') });
    const left = await api('/api/config');
    await api('/api/config', 'PUT', { base: left.rev, collections: (left.collections || []).filter((x) => x.name !== 'Reading list'), moveOver: null });
  }],
  ['organize: kept from before, and put back', async (t) => {
    // MIGRATION-READINESS.md, G3 and G4 (22 November 2026, asked: "Both"). The first Apply keeps the hub as it was (the
    // settings, the tags, the names and details) on the hub until let go by hand: later copies do not push it out. It
    // can be downloaded as one file, which reads back as the hub's own files. "Put back": the tags and collections as
    // before, the names and details staying unless ticked, then as before too; refused with a lock closed on the
    // device, in words that say what to do; a copy taken off comes back from what the hub keeps aside; let go by hand.
    const { readBackup } = await import(pathToFileURL(join(hubDir, 'backup.mjs')).href);
    const put = (f, body) => fetch(base + '/api/upload?path=' + encodeURIComponent(f), { method: 'POST', body });
    for (const [f, text] of [['Keep/one.md', '# One\n\nKept.\n'], ['Keep/two.md', '# Two\n\nKept too.\n'], ['Keep/copy a.txt', 'bytes kept twice over\n'], ['Other/copy b.txt', 'bytes kept twice over\n']]) await put(f, text);
    for (const c of await api('/api/config/copies')) await api('/api/config/copy?copy=' + encodeURIComponent(c.copy), 'DELETE');
    const c0 = await api('/api/config');
    await api('/api/config', 'PUT', { base: c0.rev, tags: [...(c0.tags || []).filter((g) => g.tag !== 'keeptag'), { tag: 'keeptag', ts: 1, items: [{ label: 'one', target: 'Keep/one.md', ts: 1 }] }] });
    await api('/api/meta', 'PUT', { items: [{ path: 'Keep/two.md', fields: { name: 'Two, named before.md' }, at: '0001760000000001-0000-test' }] });
    const tagsOf = (c) => JSON.stringify((c.tags || []).map((g) => [g.tag, (g.items || []).map((i) => i.target).sort()]).sort());
    const collsOf = (c) => JSON.stringify((c.collections || []).map((x) => [x.id, x.name, x.tags || null]).sort());
    const mineOf = async (path) => (await api('/api/meta?since=0')).items.filter((e) => e.path === path).pop()?.mine || {};
    const p = await page(t);
    await open(p, 'attack.md');
    const openOrg = async () => {
      if (await p.evaluate(() => document.getElementById('settings').hidden)) await p.locator('#settingsBtn').click();
      await until(p, () => [...document.querySelectorAll('#settings button')].some((b) => /^organize…/.test(b.textContent)));
      await p.evaluate(() => [...document.querySelectorAll('#settings button')].find((b) => /^organize…/.test(b.textContent)).click());
      await until(p, () => document.querySelector('#organize .orgTab.on'));
    };
    const tab = (name) => p.evaluate((n) => [...document.querySelectorAll('#organize .orgTab')].find((b) => b.textContent.startsWith(n)).click(), name);
    // (Several terms are asked for together: "every term", where any term is the default since 29 November 2026.)
    const find = async (words, n) => { await tab('Files'); await until(p, () => document.querySelector('#organize .orgBar input[type="search"]')); if (words.includes(', ')) await until(p, () => { const b = document.querySelector('#organize .orgBar button.orgAny'); if (b && b.getAttribute('aria-pressed') === 'true') b.click(); return b && b.getAttribute('aria-pressed') === 'false'; }); await p.fill('#organize .orgBar input[type="search"]', words); await until(p, ([k, has]) => { const rows = [...document.querySelectorAll('#organize .orgSpace > .orgRow')]; return rows.length === k && rows.every((r) => r.dataset.path.includes(has)); }, [n, words.split(',')[0]]); };
    const pick = (path) => p.evaluate((x) => document.querySelector(`#organize .orgSpace > .orgRow[data-path="${CSS.escape(x)}"] input[type="checkbox"]`).click(), path);
    const tagThem = async (name) => {
      await p.evaluate(() => [...document.querySelectorAll('#organize .orgSelBar button')].find((b) => b.textContent === 'Tag…').click());
      await until(p, () => document.querySelector('#gate:not([hidden]) input'));
      await p.fill('#gate input', name);
      await p.evaluate(() => [...document.querySelectorAll('#gate button.main')].find((b) => b.textContent === 'Put on them').click());
      await until(p, () => document.getElementById('gate').hidden);
    };
    const apply = async () => {
      await tab('Changes');
      await until(p, () => [...document.querySelectorAll('#organize .orgBody button.main')].some((b) => /^Apply/.test(b.textContent) && !b.disabled));
      await p.evaluate(() => [...document.querySelectorAll('#organize .orgBody button.main')].find((b) => /^Apply/.test(b.textContent)).click());
      await until(p, () => /^Applied/.test(document.querySelector('#organize .orgBody h4')?.textContent || ''), undefined, 20000);
    };
    // "Kept from before" is drawn again, empty until the hub answers, whenever the dialog is (the copies checked by
    // content coming in, a name sent, the sizes): what is read of it or pressed in it is found and taken in one turn.
    const keptLines = async () => (await until(p, () => { const l = [...document.querySelectorAll('#organize .orgKept li')].map((x) => x.textContent); return l.length ? l : null; })).jsonValue();
    const keptBtn = (name) => until(p, (n) => { const b = [...document.querySelectorAll('#organize .orgKept li button')].find((x) => x.textContent === n); if (b) b.click(); return !!b; }, name);
    await openOrg();
    await find('Keep/, .md', 2);
    await until(p, () => /B$/.test(document.querySelector('#organize .orgSpace > .orgRow .orgSize')?.textContent || '') && !/sizes:/.test(document.querySelector('#organize .orgCount').textContent), undefined, 15000);   // the sizes read: the copies are found by them
    await pick('Keep/one.md');
    await pick('Keep/two.md');
    await until(p, () => /2 picked/.test(document.querySelector('#organize .orgSelBar')?.textContent || ''));
    await tagThem('kept: later');
    // A name by hand, at the file's side.
    await find('Keep/two', 1);
    await p.evaluate(() => document.querySelector('#organize .orgSpace > .orgRow .orgName').click());
    await until(p, () => document.querySelector('#organize .orgSide:not([hidden]) input[data-key="sideName"]'));
    check(t, await p.evaluate(() => document.querySelector('#organize .orgSide input[data-key="sideName"]').value === 'Two, named before.md'), 'the name given before is the one shown');
    await p.fill('#organize .orgSide input[data-key="sideName"]', 'Two, renamed in the migration.md');
    await p.locator('#organize .orgSide input[data-key="sideName"]').press('Tab');
    // The exact copy, taken off.
    await tab('Duplicates');
    await until(p, () => [...document.querySelectorAll('#organize .orgBody button')].some((b) => /by content/.test(b.textContent)));
    await p.evaluate(() => [...document.querySelectorAll('#organize .orgBody button')].find((b) => /by content/.test(b.textContent)).click());
    await until(p, () => [...document.querySelectorAll('#organize .orgSet')].some((x) => x.querySelector('b') && x.textContent.includes('copy a.txt')), undefined, 15000);
    await p.evaluate(() => [...[...document.querySelectorAll('#organize .orgSet')].find((x) => x.querySelector('b') && x.textContent.includes('copy a.txt')).querySelectorAll('button')].find((b) => /^Keep only /.test(b.textContent)).click());
    await tab('Changes');
    const none = await until(p, () => { const k = document.querySelector('#organize .orgKept'); return !!k && !k.querySelector('li') && /Nothing yet/.test(k.textContent); }).then(() => true, () => false);
    check(t, none, 'before the first Apply: nothing kept from before, and the dialog says the next Apply keeps it');
    const was = await api('/api/config');   // as the hub is before the first Apply (nothing is written before it)
    await apply();
    let copies = await api('/api/config/copies');
    check(t, copies.length === 1 && copies[0].kept && copies[0].details, `the first Apply kept the hub as it was, with the details, until let go (${JSON.stringify(copies)})`);
    const kept = copies[0].copy;
    const after = await api('/api/config');
    check(t, tagsOf(after) !== tagsOf(was) && (await mineOf('Keep/two.md')).name === 'Two, renamed in the migration.md', 'applied: the tag and the new name are on the hub');
    const removed = (await api('/api/removed')).filter((r) => ['Keep/copy a.txt', 'Other/copy b.txt'].includes(r.from));
    check(t, removed.length === 1, `one of the two copies was taken off, kept aside (${removed.map((r) => r.from)})`);
    const listed = await keptLines();
    check(t, listed.length === 1 && /settings, tags, names and details; kept on the hub until let go/.test(listed[0]), `Changes lists it under "Kept from before" (${listed})`);
    // Downloaded: one file, which reads back as the hub's own files as they were before.
    const [dl] = await Promise.all([p.waitForEvent('download'), keptBtn('download…')]);
    let back = null;
    try { back = readBackup(readFileSync(await dl.path(), 'utf8')); } catch (e) { back = { error: String(e.message) }; }
    check(t, /^hub-backup-\d{8}T\d{6}\.json$/.test(dl.suggestedFilename()) && back.files && /"keeptag"/.test(back.files['.hub.tags.json'] || '') && !/kept:later/.test(back.files['.hub.tags.json'] || '') && /Two, named before\.md/.test(back.files['.hub-meta.jsonl'] || '') && !/renamed in the migration/.test(back.files['.hub-meta.jsonl'] || ''), `downloaded as one file (${dl.suggestedFilename()}) that reads back: the tags and the names as they were before (${back.error || Object.keys(back.files)})`);
    // A second Apply, and three more copies: the one from before the migration is still there.
    await find('Keep/one', 1);
    await pick('Keep/one.md');
    await tagThem('second pass');
    await apply();
    for (let i = 0; i < 3; i++) await api('/api/config/copy', 'POST');
    copies = await api('/api/config/copies');
    check(t, copies.filter((c) => c.kept).length === 1 && copies.find((c) => c.kept).copy === kept && copies.filter((c) => !c.kept).length === 3, `a second Apply and three more copies later: the one from before is kept, the others roll (${copies.map((c) => (c.kept ? 'kept' : 'rolling')).join()})`);
    // With a lock closed on this device, putting back is refused, and the dialog says why and what to do.
    const salt = Buffer.from('saltsaltsaltsalt').toString('base64'), hash = pbkdf2Sync('open sesame', Buffer.from(salt, 'base64'), 100000, 32, 'sha256').toString('base64');
    await api('/api/config', 'PUT', { tagLocks: { keeptag: { salt, hash } } });
    await api('/api/lock', 'POST', {});
    const putBack = async (details) => {
      await tab('Changes');
      await keptBtn('put back…');
      await until(p, () => [...document.querySelectorAll('#gate:not([hidden]) button.danger')].some((b) => b.textContent === 'Put it back'));
      if (details) await p.evaluate(() => document.getElementById('backDetails').click());
      await p.evaluate(() => [...document.querySelectorAll('#gate button.danger')].find((b) => b.textContent === 'Put it back').click());
    };
    await p.reload();
    await p.waitForFunction(() => document.querySelector('#tree .file, #tree summary'));
    await openOrg();
    await putBack(false);
    const saidOf = () => [...document.querySelectorAll('#gate p.sub')].map((x) => x.textContent).filter((x) => /Unlock|Not put back|meanwhile/.test(x)).pop() || '';
    await until(p, saidOf);
    const refusedWords = await p.evaluate(saidOf);
    check(t, /Unlock every lock on this device first/.test(refusedWords) && tagsOf(await api('/api/config')) !== tagsOf(was), `with a lock closed on this device, putting back is refused and says what to do (“${refusedWords}”)`);
    await p.keyboard.press('Escape');
    await p.evaluate(() => { const g = document.getElementById('gate'); if (!g.hidden) [...g.querySelectorAll('button')].find((b) => /^(×|close|cancel)$/i.test(b.textContent.trim()))?.click(); });
    await api('/api/unlock', 'POST', { target: '#keeptag', password: 'open sesame' });
    await api('/api/config', 'PUT', { tagLocks: {} });
    await p.reload();
    await p.waitForFunction(() => document.querySelector('#tree .file, #tree summary'));
    await openOrg();
    // Put back, the names and details not ticked: the tags and the collections as before, the name staying, as it says.
    await putBack(false);
    await until(p, () => document.getElementById('gate').hidden, undefined, 15000);
    let now = await api('/api/config');
    check(t, tagsOf(now) === tagsOf(was) && collsOf(now) === collsOf(was) && JSON.stringify(now.moveOver || null) === JSON.stringify(was.moveOver || null) && JSON.stringify(now.tagLocks || null) === JSON.stringify(was.tagLocks || null), `put back: the tags, the collections, the locks and the Move over record as before (${tagsOf(now) === tagsOf(was)}, ${collsOf(now)} / ${collsOf(was)})`);
    check(t, (await mineOf('Keep/two.md')).name === 'Two, renamed in the migration.md', 'the names and details stay when not ticked, as the dialog says');
    // Again, ticked: the name as it was before, on the hub and in the reader.
    await putBack(true);
    await until(p, () => document.getElementById('gate').hidden, undefined, 15000);
    check(t, (await mineOf('Keep/two.md')).name === 'Two, named before.md' && tagsOf(await api('/api/config')) === tagsOf(was), `ticked: the name as it was before the migration (${JSON.stringify(await mineOf('Keep/two.md'))})`);
    await find('Keep/two', 1);
    await until(p, () => document.querySelector('#organize .orgSpace > .orgRow .orgName')?.textContent.includes('Two, named before.md'), undefined, 10000).catch(() => {});
    check(t, await p.evaluate(() => document.querySelector('#organize .orgSpace > .orgRow .orgName').textContent.includes('Two, named before.md')), 'and the reader shows it under that name again');
    // The copy taken off comes back from what the hub keeps aside.
    const got = await api('/api/folder/restore', 'POST', { undo: removed[0]?.undo });
    check(t, got.restored === removed[0]?.from && existsSync(join(ws, got.restored)), `the copy taken off is put back from “removed folders…” (${JSON.stringify(got)})`);
    // Let go by hand, and only then gone.
    await tab('Changes');
    await keptBtn('let go…');
    await until(p, () => [...document.querySelectorAll('#gate:not([hidden]) button.danger')].some((b) => b.textContent === 'Let it go'));
    await p.evaluate(() => [...document.querySelectorAll('#gate button.danger')].find((b) => b.textContent === 'Let it go').click());
    await until(p, () => !document.querySelector('#organize .orgKept li') && /Nothing yet/.test(document.querySelector('#organize .orgKept').textContent));
    check(t, !(await api('/api/config/copies')).some((c) => c.kept) && !readdirSync(ws).some((n) => n.startsWith('.hub.kept.')), 'let go by hand: no longer on the hub, none of its files left');
    for (const c of await api('/api/config/copies')) await api('/api/config/copy?copy=' + encodeURIComponent(c.copy), 'DELETE');
    const left = await api('/api/config');
    await api('/api/config', 'PUT', { base: left.rev, tags: (left.tags || []).filter((g) => g.tag !== 'keeptag') });
  }],
  ['organize: Apply stopped part way, and gone on with', async (t) => {
    // MIGRATION-READINESS.md, G5: "Apply stopped between any two steps and run again: nothing doubled, nothing lost".
    // The hub refuses the tags as Apply sends them (a rename that puts a tag under its own old name, and a tag put on
    // two files): Apply stops and says so, nothing is marked done that the hub does not have; gone on with, the tag is
    // renamed once (twice, it was "nest:inner:inner"), the files tagged once, and the record says all that was done.
    const put = (f, body) => fetch(base + '/api/upload?path=' + encodeURIComponent(f), { method: 'POST', body });
    for (const [f, text] of [['Stop/a.md', '# Stop A\n\nOne.\n'], ['Stop/b.md', '# Stop B\n\nTwo.\n']]) await put(f, text);
    const c0 = await api('/api/config');
    await api('/api/config', 'PUT', { base: c0.rev, tags: [...(c0.tags || []).filter((g) => !/^nest/.test(g.tag)), { tag: 'nest', ts: 1, items: [{ label: 'a', target: 'Stop/a.md', ts: 1 }] }] });
    const p = await page(t);
    await open(p, 'attack.md');
    if (await p.evaluate(() => document.getElementById('settings').hidden)) await p.locator('#settingsBtn').click();
    await until(p, () => [...document.querySelectorAll('#settings button')].some((b) => /^organize…/.test(b.textContent)));
    await p.evaluate(() => [...document.querySelectorAll('#settings button')].find((b) => /^organize…/.test(b.textContent)).click());
    await until(p, () => document.querySelector('#organize .orgTab.on'));
    const tab = (name) => p.evaluate((n) => [...document.querySelectorAll('#organize .orgTab')].find((b) => b.textContent.startsWith(n)).click(), name);
    await tab('Files');
    await until(p, () => document.querySelector('#organize .orgBar input[type="search"]'));
    await p.fill('#organize .orgBar input[type="search"]', 'Stop/');
    await until(p, () => { const rows = [...document.querySelectorAll('#organize .orgSpace > .orgRow')]; return rows.length === 2 && rows.every((r) => r.dataset.path.startsWith('Stop/')); });
    for (const f of ['Stop/a.md', 'Stop/b.md']) await p.evaluate((x) => document.querySelector(`#organize .orgSpace > .orgRow[data-path="${CSS.escape(x)}"] input[type="checkbox"]`).click(), f);
    await until(p, () => /2 picked/.test(document.querySelector('#organize .orgSelBar')?.textContent || ''));
    await p.evaluate(() => [...document.querySelectorAll('#organize .orgSelBar button')].find((b) => b.textContent === 'Tag…').click());
    await until(p, () => document.querySelector('#gate:not([hidden]) input'));
    await p.fill('#gate input', 'stopped');
    await p.evaluate(() => [...document.querySelectorAll('#gate button.main')].find((b) => b.textContent === 'Put on them').click());
    await until(p, () => document.getElementById('gate').hidden);
    await tab('Tags');
    await until(p, () => [...document.querySelectorAll('#organize .orgTagLine')].some((l) => /#nest/.test(l.textContent)));
    await p.evaluate(() => [...document.querySelectorAll('#organize .orgTagLine')].find((l) => /#nest/.test(l.textContent)).querySelector('button.quiet').click());
    await until(p, () => document.querySelector('#gate:not([hidden]) input'));
    await p.fill('#gate input', 'nest:inner');
    await p.evaluate(() => [...document.querySelectorAll('#gate button.main')].find((b) => /Rename/.test(b.textContent)).click());
    await until(p, () => document.getElementById('gate').hidden);
    await tab('Changes');
    const applyBtn = () => [...document.querySelectorAll('#organize .orgBody button.main')].find((b) => /^Apply/.test(b.textContent));
    await until(p, applyBtn);
    // The hub refuses the tags, each time they are sent.
    let refused = 0;
    const refuse = (route) => { refused++; route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"could not save"}' }); };
    await p.route('**/api/tags', refuse);
    await p.evaluate(() => [...document.querySelectorAll('#organize .orgBody button.main')].find((b) => /^Apply/.test(b.textContent)).click());
    await until(p, () => /^Stopped: /.test(document.querySelector('#organize .orgApplying')?.textContent || ''), undefined, 20000);
    await p.waitForTimeout(600);   // the tab is drawn again a moment later: why it stopped is still said then
    const stopped = await p.evaluate(() => document.querySelector('#organize .orgApplying').textContent);
    let c = await api('/api/config');
    const names = () => (c.tags || []).map((g) => g.tag).filter((n) => /^(nest|stopped)/.test(n)).sort().join();
    check(t, refused > 0 && /could not be sent/.test(stopped) && /goes on from (there|the next step)/.test(stopped) && names() === 'nest', `the hub refusing the tags, Apply stops and says so; the hub's tags are as they were (“${stopped}”; ${names()})`);
    // Stopped again at the same place: still nothing doubled.
    await p.evaluate(() => [...document.querySelectorAll('#organize .orgBody button.main')].find((b) => /^Apply/.test(b.textContent)).click());
    await until(p, (n) => new RegExp('^Stopped: ').test(document.querySelector('#organize .orgApplying')?.textContent || '') && !document.querySelector('#organize .orgBody button.main[disabled]'), undefined, 20000);
    await p.unroute('**/api/tags', refuse);
    // The page loaded again in between, as a run left for another day is.
    await p.reload();
    await p.waitForFunction(() => document.querySelector('#tree .file, #tree summary'));
    if (await p.evaluate(() => document.getElementById('settings').hidden)) await p.locator('#settingsBtn').click();
    await until(p, () => [...document.querySelectorAll('#settings button')].some((b) => /^organize…/.test(b.textContent)));
    await p.evaluate(() => [...document.querySelectorAll('#settings button')].find((b) => /^organize…/.test(b.textContent)).click());
    await until(p, () => document.querySelector('#organize .orgTab.on'));
    await tab('Changes');
    await until(p, () => [...document.querySelectorAll('#organize .orgBody button.main')].some((b) => /^Apply: go on/.test(b.textContent) && !b.disabled));
    check(t, await p.evaluate(() => /begun and not finished/.test(document.querySelector('#organize .orgApplying').textContent)), 'the page loaded again: Organize says applying was begun and not finished, and offers to go on');
    await p.evaluate(() => [...document.querySelectorAll('#organize .orgBody button.main')].find((b) => /^Apply/.test(b.textContent)).click());
    await until(p, () => /^Applied/.test(document.querySelector('#organize .orgBody h4')?.textContent || ''), undefined, 20000);
    c = await api('/api/config');
    const tag = (n) => (c.tags || []).find((g) => g.tag.toLowerCase() === n);
    check(t, names() === 'nest:inner,stopped' && tag('nest:inner').items.map((i) => i.target).join() === 'Stop/a.md', `gone on with: the tag renamed once, what it held kept (${names()}; ${JSON.stringify(tag('nest:inner')?.items.map((i) => i.target))})`);
    check(t, tag('stopped')?.items.map((i) => i.target).sort().join() === 'Stop/a.md,Stop/b.md', `the tag put on both files, each once (${JSON.stringify(tag('stopped')?.items.map((i) => i.target))})`);
    const record = await p.evaluate(() => [...document.querySelectorAll('#organize .orgBody ul.groupPlan li')].map((l) => l.textContent));
    check(t, record.filter((l) => /renamed: #nest → #nest:inner/.test(l)).length === 1 && record.some((l) => /put on files \(2 in all\)/.test(l)), `the record says all that was done, once, though it was done over three presses (${record.join(' | ')})`);
    check(t, (await api('/api/config/copies')).filter((x) => x.kept).length <= 1, 'and no more than one copy was kept for it');
    for (const x of await api('/api/config/copies')) await api('/api/config/copy?copy=' + encodeURIComponent(x.copy), 'DELETE');
    const left = await api('/api/config');
    await api('/api/config', 'PUT', { base: left.rev, tags: (left.tags || []).filter((g) => !/^(nest|stopped)/.test(g.tag)) });
  }],
  ['organize: Apply stopped at the collections and among the removals', async (t) => {
    // MIGRATION-READINESS.md, G5 (REVIEW.md 178): the hub refuses the collection, then the second of two copies to
    // take off. Each time Apply stops and says so; gone on with, the collection is made once, both copies are taken
    // off, and the record says each thing once, the tags written before the first stop among them.
    const put = (f, body) => fetch(base + '/api/upload?path=' + encodeURIComponent(f), { method: 'POST', body });
    for (const [f, text] of [['Halt/a.md', '# Halt A\n\nOne.\n'], ['Halt/b.md', '# Halt B\n\nTwo.\n'], ['Halt/c1.txt', 'the very same bytes, three times\n'], ['Halt/c2.txt', 'the very same bytes, three times\n'], ['Halt/c3.txt', 'the very same bytes, three times\n']]) await put(f, text);
    const p = await page(t);
    await open(p, 'attack.md');
    if (await p.evaluate(() => document.getElementById('settings').hidden)) await p.locator('#settingsBtn').click();
    await until(p, () => [...document.querySelectorAll('#settings button')].some((b) => /^organize…/.test(b.textContent)));
    await p.evaluate(() => [...document.querySelectorAll('#settings button')].find((b) => /^organize…/.test(b.textContent)).click());
    await until(p, () => document.querySelector('#organize .orgTab.on'));
    const tab = (name) => p.evaluate((n) => [...document.querySelectorAll('#organize .orgTab')].find((b) => b.textContent.startsWith(n)).click(), name);
    await tab('Files');
    await until(p, () => document.querySelector('#organize .orgBar input[type="search"]'));
    await p.fill('#organize .orgBar input[type="search"]', 'Halt/');
    await until(p, () => { const rows = [...document.querySelectorAll('#organize .orgSpace > .orgRow')]; return rows.length === 5 && rows.every((r) => r.dataset.path.startsWith('Halt/')); }, undefined, 10000);
    for (const f of ['Halt/a.md', 'Halt/b.md']) await p.evaluate((x) => document.querySelector(`#organize .orgSpace > .orgRow[data-path="${CSS.escape(x)}"] input[type="checkbox"]`).click(), f);
    await until(p, () => /2 picked/.test(document.querySelector('#organize .orgSelBar')?.textContent || ''));
    await p.evaluate(() => [...document.querySelectorAll('#organize .orgSelBar button')].find((b) => b.textContent === 'Tag…').click());
    await until(p, () => document.querySelector('#gate:not([hidden]) input'));
    await p.fill('#gate input', 'halted');
    await p.evaluate(() => [...document.querySelectorAll('#gate button.main')].find((b) => b.textContent === 'Put on them').click());
    await until(p, () => document.getElementById('gate').hidden);
    await p.evaluate(() => [...document.querySelectorAll('#organize .orgSelBar button')].find((b) => b.textContent === 'Collection…').click());
    await orgNewCollection(p, until);
    await p.fill('#gate input', 'Halt list');
    await p.evaluate(() => [...document.querySelectorAll('#gate button.main')].find((b) => /Make it/.test(b.textContent)).click());
    await until(p, () => document.getElementById('gate').hidden);
    await tab('Duplicates');
    await until(p, () => [...document.querySelectorAll('#organize .orgBody button')].some((b) => /by content/.test(b.textContent)));
    await p.evaluate(() => [...document.querySelectorAll('#organize .orgBody button')].find((b) => /by content/.test(b.textContent)).click());
    // All three in the set before its button is pressed: the hub checks them one at a time and the set is drawn as each
    // comes, so with two checked it is a set of two, and "Keep only" would mark one copy, not two.
    await until(p, () => [...document.querySelectorAll('#organize .orgSet')].some((x) => x.querySelector('b') && ['c1.txt', 'c2.txt', 'c3.txt'].every((f) => x.textContent.includes(f))), undefined, 15000);
    await p.evaluate(() => [...[...document.querySelectorAll('#organize .orgSet')].find((x) => x.querySelector('b') && x.textContent.includes('c1.txt')).querySelectorAll('button')].find((b) => /^Keep only /.test(b.textContent)).click());
    await until(p, () => ([...document.querySelectorAll('#organize .orgSet')].find((x) => x.querySelector('b') && x.textContent.includes('c1.txt'))?.textContent.match(/taken off when applied/g) || []).length === 2);
    await tab('Changes');
    const press = () => p.evaluate(() => [...document.querySelectorAll('#organize .orgBody button.main')].find((b) => /^Apply/.test(b.textContent)).click());
    const stoppedNow = async () => {
      await until(p, () => /^Stopped: /.test(document.querySelector('#organize .orgApplying')?.textContent || '') && !document.querySelector('#organize .orgBody button.main[disabled]'), undefined, 20000);
      await p.waitForTimeout(600);
      return p.evaluate(() => document.querySelector('#organize .orgApplying').textContent);
    };
    await until(p, () => [...document.querySelectorAll('#organize .orgBody button.main')].some((b) => /^Apply/.test(b.textContent)));
    // The hub refuses the collection.
    const refuse = (route) => route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"could not save"}' });
    await p.route('**/api/collections', refuse);
    await press();
    let why = await stoppedNow(), c = await api('/api/config');
    const lists = () => (c.collections || []).filter((x) => x.name === 'Halt list').length, tagged = () => ((c.tags || []).find((g) => g.tag === 'halted')?.items || []).map((i) => i.target).sort().join();
    const copies = async () => 3 - (await api('/api/removed')).filter((r) => /^Halt\/c\d\.txt$/.test(r.from)).length;
    check(t, /collections could not be sent/.test(why) && lists() === 0 && tagged() === 'Halt/a.md,Halt/b.md' && await copies() === 3, `the hub refusing the collection, Apply stops there: the tags are on the hub, the collection is not, no copy is taken off (“${why}”)`);
    await p.unroute('**/api/collections', refuse);
    // The hub takes one copy off and refuses the next.
    let dels = 0;
    const second = (route) => { if (route.request().method() !== 'DELETE') return route.continue().catch(() => {}); if (++dels === 1) return route.continue().catch(() => {}); return refuse(route); };
    await p.route('**/api/file?*', second);
    await press();
    why = await stoppedNow();
    c = await api('/api/config');
    check(t, dels === 2 && lists() === 1 && await copies() === 2, `gone on with, the collection is made, once; the hub refusing the second copy, Apply stops with one taken off (“${why}”; ${dels} asked)`);
    await p.unroute('**/api/file?*', second);
    await press();
    await until(p, () => /^Applied/.test(document.querySelector('#organize .orgBody h4')?.textContent || ''), undefined, 20000);
    c = await api('/api/config');
    check(t, lists() === 1 && tagged() === 'Halt/a.md,Halt/b.md' && await copies() === 1, `gone on with again: one collection, the tag on both files, one copy of the three left (${lists()}, ${tagged()}, ${await copies()})`);
    const record = await p.evaluate(() => [...document.querySelectorAll('#organize .orgBody ul.groupPlan li')].map((l) => l.textContent));
    const once = (re) => record.filter((l) => re.test(l)).length === 1;
    check(t, once(/put on files/) && once(/1 collection made: “Halt list”/) && once(/^2 copies taken off/), `the record says the tags, the collection and both copies, each once (${record.join(' | ')})`);
    for (const x of await api('/api/config/copies')) await api('/api/config/copy?copy=' + encodeURIComponent(x.copy), 'DELETE');
  }],
  ['organize: another device changes things while Apply runs', async (t) => {
    // MIGRATION-READINESS.md, G6: between Apply's steps another device adds to a tag the draft also adds to, makes a
    // tag of its own, and adds to a collection. The hub refuses this device's stale lists (409); the reader brings the
    // two together and sends again: Apply finishes, nothing of either device is lost, and nothing is asked (no clash).
    const put = (f, body) => fetch(base + '/api/upload?path=' + encodeURIComponent(f), { method: 'POST', body });
    for (const [f, text] of [['Both/a.md', '# Both A\n\nOne.\n'], ['Both/b.md', '# Both B\n\nTwo.\n']]) await put(f, text);
    const c0 = await api('/api/config');
    await api('/api/config', 'PUT', { base: c0.rev, tags: [...(c0.tags || []).filter((g) => !/^(shared|theirs)$/.test(g.tag)), { tag: 'shared', ts: 1, items: [{ label: 'a', target: 'Both/a.md', ts: 1 }] }],
      collections: [...(c0.collections || []).filter((x) => x.id !== 'bothcoll'), { id: 'bothcoll', name: 'Both had', ts: 1, items: [{ target: 'attack.md', ts: 1 }] }] });
    const p = await page(t);
    await open(p, 'attack.md');
    if (await p.evaluate(() => document.getElementById('settings').hidden)) await p.locator('#settingsBtn').click();
    await until(p, () => [...document.querySelectorAll('#settings button')].some((b) => /^organize…/.test(b.textContent)));
    await p.evaluate(() => [...document.querySelectorAll('#settings button')].find((b) => /^organize…/.test(b.textContent)).click());
    await until(p, () => document.querySelector('#organize .orgTab.on'));
    const tab = (name) => p.evaluate((n) => [...document.querySelectorAll('#organize .orgTab')].find((b) => b.textContent.startsWith(n)).click(), name);
    await tab('Files');
    await until(p, () => document.querySelector('#organize .orgBar input[type="search"]'));
    await p.fill('#organize .orgBar input[type="search"]', 'Both/');
    await until(p, () => { const rows = [...document.querySelectorAll('#organize .orgSpace > .orgRow')]; return rows.length === 2 && rows.every((r) => r.dataset.path.startsWith('Both/')); }, undefined, 10000);
    for (const f of ['Both/a.md', 'Both/b.md']) await p.evaluate((x) => document.querySelector(`#organize .orgSpace > .orgRow[data-path="${CSS.escape(x)}"] input[type="checkbox"]`).click(), f);
    await until(p, () => /2 picked/.test(document.querySelector('#organize .orgSelBar')?.textContent || ''));
    await p.evaluate(() => [...document.querySelectorAll('#organize .orgSelBar button')].find((b) => b.textContent === 'Tag…').click());
    await until(p, () => document.querySelector('#gate:not([hidden]) input'));
    await p.fill('#gate input', 'shared');
    await p.evaluate(() => [...document.querySelectorAll('#gate button.main')].find((b) => b.textContent === 'Put on them').click());
    await until(p, () => document.getElementById('gate').hidden);
    await p.evaluate(() => [...document.querySelectorAll('#organize .orgSelBar button')].find((b) => b.textContent === 'Collection…').click());
    await orgNewCollection(p, until);
    await p.fill('#gate input', 'Both made');
    await p.evaluate(() => [...document.querySelectorAll('#gate button.main')].find((b) => /Make it/.test(b.textContent)).click());
    await until(p, () => document.getElementById('gate').hidden);
    await tab('Changes');
    await until(p, () => [...document.querySelectorAll('#organize .orgBody button.main')].some((b) => /^Apply/.test(b.textContent) && !b.disabled));
    // The other device, just before this one's tags arrive, and again just before its collections do.
    let tagsSent = 0, collsSent = 0;
    const otherTags = async (route) => {
      if (!tagsSent++) { const c = await api('/api/config'); await api('/api/config', 'PUT', { base: c.rev, tags: [...(c.tags || []).map((g) => (g.tag === 'shared' ? { ...g, items: [...g.items, { label: 'attack', target: 'attack.md', ts: Date.now() }] } : g)), { tag: 'theirs', ts: Date.now(), items: [{ label: 'b', target: 'Both/b.md', ts: Date.now() }] }] }); }
      route.continue().catch(() => {});
    };
    const otherColls = async (route) => {
      if (!collsSent++) { const c = await api('/api/config'); await api('/api/config', 'PUT', { base: c.rev, collections: (c.collections || []).map((x) => (x.id === 'bothcoll' ? { ...x, items: [...x.items, { target: 'shelf/top.md', ts: Date.now() }] } : x)) }); }
      route.continue().catch(() => {});
    };
    await p.route('**/api/tags', otherTags);
    await p.route('**/api/collections', otherColls);
    await p.evaluate(() => [...document.querySelectorAll('#organize .orgBody button.main')].find((b) => /^Apply/.test(b.textContent)).click());
    await until(p, () => /^Applied/.test(document.querySelector('#organize .orgBody h4')?.textContent || '') || /^Stopped/.test(document.querySelector('#organize .orgApplying')?.textContent || ''), undefined, 30000);
    const ended = await p.evaluate(() => (document.querySelector('#organize .orgBody h4')?.textContent || '') + ' ' + (document.querySelector('#organize .orgApplying')?.textContent || ''));
    await p.unroute('**/api/tags', otherTags);
    await p.unroute('**/api/collections', otherColls);
    check(t, tagsSent >= 2 && collsSent >= 1 && /^Applied/.test(ended), `the hub refused this device's tags once (the other device's had arrived), the two were brought together and sent again, and Apply finished (${tagsSent} sends of tags, ${collsSent} of collections; “${ended.trim().slice(0, 120)}”)`);
    const c = await api('/api/config'), items = (n) => ((c.tags || []).find((g) => g.tag === n)?.items || []).map((i) => i.target).sort().join();
    check(t, items('shared') === 'Both/a.md,Both/b.md,attack.md' && items('theirs') === 'Both/b.md', `the tag has what both devices put under it, and the other device's own tag is there (#shared: ${items('shared')}; #theirs: ${items('theirs')})`);
    const had = (c.collections || []).find((x) => x.id === 'bothcoll'), made = (c.collections || []).filter((x) => x.name === 'Both made');
    check(t, made.length === 1 && had?.items.map((i) => i.target).sort().join() === 'attack.md,shelf/top.md', `the collection made here is on the hub once, and the other device's addition to another is kept (${made.length}; ${JSON.stringify(had?.items.map((i) => i.target))})`);
    const asks = await p.evaluate(() => Object.keys(localStorage).filter((k) => /syncAsk/.test(k)).map((k) => localStorage.getItem(k)).filter((v) => v && v !== '[]' && v !== 'null'));
    check(t, !asks.length, `nothing is asked of the user: no clash (${asks.join(' ').slice(0, 200)})`);
    for (const x of await api('/api/config/copies')) await api('/api/config/copy?copy=' + encodeURIComponent(x.copy), 'DELETE');
    const left = await api('/api/config');
    await api('/api/config', 'PUT', { base: left.rev, tags: (left.tags || []).filter((g) => !/^(shared|theirs)$/.test(g.tag)), collections: (left.collections || []).filter((x) => x.id !== 'bothcoll' && x.name !== 'Both made') });
  }],
  ['organize: two devices, each with a draft', async (t) => {
    // MIGRATION-READINESS.md, G6: a draft is the device's. Two devices each open Organize and draft (both put one tag
    // on a file of their own, each also a tag of its own); the first applies, then the second, whose lists are older
    // than the hub's by then: both drafts are on the hub whole, and neither device saw the other's draft before.
    const put = (f, body) => fetch(base + '/api/upload?path=' + encodeURIComponent(f), { method: 'POST', body });
    for (const [f, text] of [['Two/a.md', '# Two A\n\nOne.\n'], ['Two/b.md', '# Two B\n\nTwo.\n']]) await put(f, text);
    const drafted = async (file, tags) => {
      const p = await page(t);
      await open(p, 'attack.md');
      if (await p.evaluate(() => document.getElementById('settings').hidden)) await p.locator('#settingsBtn').click();
      await until(p, () => [...document.querySelectorAll('#settings button')].some((b) => /^organize…/.test(b.textContent)));
      await p.evaluate(() => [...document.querySelectorAll('#settings button')].find((b) => /^organize…/.test(b.textContent)).click());
      await until(p, () => document.querySelector('#organize .orgTab.on'));
      await p.evaluate(() => [...document.querySelectorAll('#organize .orgTab')].find((b) => b.textContent.startsWith('Files')).click());
      await until(p, () => document.querySelector('#organize .orgBar input[type="search"]'));
      await p.fill('#organize .orgBar input[type="search"]', file);
      await until(p, (f) => { const rows = [...document.querySelectorAll('#organize .orgSpace > .orgRow')]; return rows.length === 1 && rows[0].dataset.path === f; }, file, 10000);
      await p.evaluate(() => document.querySelector('#organize .orgSpace > .orgRow input[type="checkbox"]').click());
      await until(p, () => /1 picked/.test(document.querySelector('#organize .orgSelBar')?.textContent || ''));
      for (const tag of tags) {
        await p.evaluate(() => [...document.querySelectorAll('#organize .orgSelBar button')].find((b) => b.textContent === 'Tag…').click());
        await until(p, () => document.querySelector('#gate:not([hidden]) input'));
        await p.fill('#gate input', tag);
        await p.evaluate(() => [...document.querySelectorAll('#gate button.main')].find((b) => b.textContent === 'Put on them').click());
        await until(p, () => document.getElementById('gate').hidden);
      }
      await p.evaluate(() => [...document.querySelectorAll('#organize .orgTab')].find((b) => b.textContent.startsWith('Changes')).click());
      await until(p, () => [...document.querySelectorAll('#organize .orgBody button.main')].some((b) => /^Apply/.test(b.textContent) && !b.disabled));
      return p;
    };
    const apply = async (p) => {
      await p.evaluate(() => [...document.querySelectorAll('#organize .orgBody button.main')].find((b) => /^Apply/.test(b.textContent)).click());
      await until(p, () => /^Applied/.test(document.querySelector('#organize .orgBody h4')?.textContent || '') || /^Stopped/.test(document.querySelector('#organize .orgApplying')?.textContent || ''), undefined, 30000);
      return p.evaluate(() => (document.querySelector('#organize .orgBody h4')?.textContent || '') + ' ' + (document.querySelector('#organize .orgApplying')?.textContent || ''));
    };
    const one = await drafted('Two/a.md', ['two-both', 'two-first']), other = await drafted('Two/b.md', ['two-both', 'two-second']);
    const before = ((await api('/api/config')).tags || []).filter((g) => /^two-/.test(g.tag)).length;
    const otherSees = await other.evaluate(() => document.querySelector('#organize .orgBody').textContent);
    check(t, before === 0 && !/two-first/.test(otherSees) && /two-second/.test(otherSees), 'two devices have a draft each: nothing of either is on the hub, and neither shows the other’s');
    const a = await apply(one);
    const b = await apply(other);
    const c = await api('/api/config'), items = (n) => ((c.tags || []).find((g) => g.tag === n)?.items || []).map((i) => i.target).sort().join();
    check(t, /^Applied/.test(a) && /^Applied/.test(b), `both applied, the second over lists the first had changed (“${a.trim().slice(0, 60)}”; “${b.trim().slice(0, 60)}”)`);
    check(t, items('two-both') === 'Two/a.md,Two/b.md' && items('two-first') === 'Two/a.md' && items('two-second') === 'Two/b.md', `both drafts are on the hub whole (#two-both: ${items('two-both')}; #two-first: ${items('two-first')}; #two-second: ${items('two-second')})`);
    for (const x of await api('/api/config/copies')) await api('/api/config/copy?copy=' + encodeURIComponent(x.copy), 'DELETE');
    const left = await api('/api/config');
    await api('/api/config', 'PUT', { base: left.rev, tags: (left.tags || []).filter((g) => !/^two-/.test(g.tag)) });
  }],
  ['names by pattern', async (t) => {
    // Organize's names by pattern (22 November 2026, asked): the names of downloaded books matched by a pattern with
    // named parts, new names made from them, put in the draft for the files that match; applied, the name is the
    // file's "name" detail on the hub and what the reader calls it, while the file on the disk keeps its own.
    const names = ['482913 --- -- [Penguin Classics] - [2019] The Art of Sorting --- -- [libgen.rs]-rhfhdjdcode [Ada Lovelace].pdf', '771204 --- -- [Ox Press] - [2021] Graphs Gently --- -- [z-lib]-qq9code [Alan Turing].pdf', 'plain notes.md'];
    for (const n of names) await fetch(base + '/api/upload?path=' + encodeURIComponent('Downloads/' + n), { method: 'POST', body: n.endsWith('.md') ? '# Plain\n\nText.\n' : '%PDF-1.4\n%%EOF\n' });
    const p = await page(t);
    await open(p, 'attack.md');
    await p.locator('#settingsBtn').click();
    await until(p, () => [...document.querySelectorAll('#settings button')].some((b) => /^organize…/.test(b.textContent)));
    await p.evaluate(() => [...document.querySelectorAll('#settings button')].find((b) => /^organize…/.test(b.textContent)).click());
    await until(p, () => document.querySelectorAll('#organize .orgSpace > .orgRow').length > 3);
    await p.fill('#organize .orgBar input[type="search"]', 'Downloads/');
    await until(p, () => !/sizes:/.test(document.querySelector('#organize .orgCount').textContent) && document.querySelectorAll('#organize .orgSpace > .orgRow').length === 3, undefined, 10000);
    await p.evaluate(() => [...document.querySelectorAll('#organize .orgBar button')].find((b) => /^Names by pattern/.test(b.textContent)).click());
    await until(p, () => document.querySelector('#organize .orgPattern input'));
    await p.fill('#organize .orgPattern input[data-key="pmatch"]', '{code:######} --- -- [{publisher}] - [{year:####}] {title} --- -- [{site}]-{*} [{author}]');
    await p.fill('#organize .orgPattern input[data-key="pto"]', '{author} - {title} ({year})');
    await until(p, () => /^2 of 3 files shown match/.test(document.querySelector('#organize .orgPatSay').textContent) && document.querySelectorAll('#organize .orgSpace > .orgRow').length === 2);
    const preview = await p.evaluate(() => [...document.querySelectorAll('#organize .orgSpace > .orgRow .orgNewName')].map((x) => x.textContent).sort());
    check(t, JSON.stringify(preview) === JSON.stringify(['→ Ada Lovelace - The Art of Sorting (2019).pdf', '→ Alan Turing - Graphs Gently (2021).pdf']), `the files that match, each with its new name (${preview.join(' | ')})`);
    check(t, /code = “482913”.*author = “Ada Lovelace”/.test(await p.evaluate(() => document.querySelector('#organize .orgPatParts').textContent)) || /code = “771204”/.test(await p.evaluate(() => document.querySelector('#organize .orgPatParts').textContent)), 'the parts of the first are shown');
    await p.evaluate(() => [...document.querySelectorAll('#organize .orgPattern label.checkRow')].find((l) => /as details/.test(l.textContent)).querySelector('input').click());
    await p.evaluate(() => [...document.querySelectorAll('#organize .orgPattern button.main')].find((b) => /new names in the draft/.test(b.textContent)).click());
    await until(p, () => document.querySelectorAll('#organize .orgSpace > .orgRow .orgName.renamed').length === 2);
    check(t, /New names in the draft for 2 files/.test(await p.evaluate(() => document.querySelector('#organize .orgSay').textContent)), 'put in the draft for the two that match');
    // Another template from the same parts, used again from "used lately" later: here, the draft's line.
    await p.evaluate(() => [...document.querySelectorAll('#organize .orgTab')].find((b) => b.textContent.startsWith('Changes')).click());
    await until(p, () => [...document.querySelectorAll('#organize .orgChanges li > span')].some((x) => /^New names for 2 files/.test(x.textContent)));
    await p.evaluate(() => [...document.querySelectorAll('#organize .orgBody button.main')].find((b) => /^Apply/.test(b.textContent)).click());
    await until(p, () => /^Applied/.test(document.querySelector('#organize .orgBody h4')?.textContent || ''), undefined, 20000);
    const meta = await api('/api/meta?since=0'), entry = meta.items.filter((e) => e.path === 'Downloads/' + names[0]).pop();   // the file's latest line
    check(t, entry?.mine?.name === 'Ada Lovelace - The Art of Sorting (2019).pdf' && entry.mine.title === 'The Art of Sorting' && entry.mine.artist === 'Ada Lovelace' && entry.mine.year === 2019, `on the hub: the name, and the parts as details (${JSON.stringify(entry?.mine)})`);
    check(t, existsSync(join(ws, 'Downloads', names[0])) && !existsSync(join(ws, 'Downloads', 'Ada Lovelace - The Art of Sorting (2019).pdf')), 'the file on the disk keeps its own name');
    await p.evaluate(() => document.querySelector('#organize .orgClose').click());
    await open(p, 'Downloads/' + names[0]);
    await until(p, () => [...document.querySelectorAll('.pane.active .tab')].some((x) => /Ada Lovelace - The Art of Sorting/.test(x.textContent)), undefined, 10000);
    check(t, true, 'the reader calls it by its new name (its tab)');
    // The same pattern, a different new name: picked up again from "used lately".
    await p.locator('#settingsBtn').click();
    await p.evaluate(() => [...document.querySelectorAll('#settings button')].find((b) => /^organize…/.test(b.textContent)).click());
    await until(p, () => document.querySelector('#organize .orgTab.on')?.textContent.startsWith('Changes'));   // it opens where it was left
    await p.evaluate(() => [...document.querySelectorAll('#organize .orgTab')].find((b) => b.textContent === 'Files').click());
    await until(p, () => document.querySelector('#organize .orgPattern select[aria-label="Used lately"]'));
    check(t, await p.evaluate(() => [...document.querySelector('#organize .orgPattern select[aria-label="Used lately"]').options].some((o) => /\{author\} - \{title\} \(\{year\}\)/.test(o.textContent))), 'the pattern is offered again under "used lately", the dialog picked up with its panel open');
    await p.fill('#organize .orgPattern input[data-key="pto"]', '{year} - {title:upper}');
    await until(p, () => [...document.querySelectorAll('#organize .orgSpace > .orgRow .orgNewName')].some((x) => x.textContent === '→ 2019 - THE ART OF SORTING.pdf'));
    check(t, true, 'a different new name from the same parts');
    // The folder at the end (asked: "append the folder name (last slug or whole path) to the end of the new in hub filename").
    await p.selectOption('#organize .orgPattern select[aria-label="Folder at the end"]', 'folder');
    await until(p, () => [...document.querySelectorAll('#organize .orgSpace > .orgRow .orgNewName')].some((x) => x.textContent === '→ 2019 - THE ART OF SORTING - Downloads.pdf'));
    check(t, true, 'its folder\'s name put at the end of the new name, before its ending');
  }],
  ['the search: nothing drawn for other words', async (t) => {
    // MIGRATION-READINESS.md, G5 ("a result drawn over a newer query"): the lines found inside documents for the words
    // typed before are not shown under new words while the hub has not answered for them, nor counted as theirs.
    await fetch(base + '/api/upload?path=' + encodeURIComponent('stale/elect.md'), { method: 'POST', body: '# Elect\n\nThe quorum elects a leader here.\n' });
    const p = await page(t);
    await open(p, 'attack.md');
    const inner = () => p.evaluate(() => ({ lines: [...document.querySelectorAll('#found .hit small')].filter((x) => /, line \d+/.test(x.textContent)).length, said: document.querySelector('#found .sub')?.textContent || '' }));
    await p.fill('#find', 'quorum');
    await until(p, () => [...document.querySelectorAll('#found .hit small')].some((x) => /, line \d+/.test(x.textContent)), undefined, 10000);
    const first = await inner();
    // The hub slow to answer for the next words.
    let held = null;
    const slow = (route) => { held = route; };
    await p.route('**/api/search**', slow);
    await p.fill('#find', 'quorum elects zebra');
    await p.waitForTimeout(700);   // past the wait before it asks: the hub has been asked, and has not answered
    const between = await inner();
    check(t, first.lines > 0 && held && between.lines === 0 && /Looking inside/.test(between.said) && !/in documents/.test(between.said), `while the hub has not answered for the new words, the old words' lines are not shown as theirs (${first.lines} before; ${JSON.stringify(between)})`);
    await held.continue().catch(() => {});
    await p.unroute('**/api/search**', slow);
    await until(p, () => /Nothing found|in documents/.test(document.querySelector('#found .sub')?.textContent || ''), undefined, 10000);
    const after = await inner();
    check(t, after.lines === 0 && /Nothing found|0 lines in documents/.test(after.said), `then the answer for the new words (${after.said})`);
    await p.fill('#find', '');
  }],
  ['organize: a tag locked on this device', async (t) => {
    // MIGRATION-READINESS.md, G5 ("anything locked shown or changed"): a tag under a lock this device has not opened is
    // listed by its name, as everywhere, but cannot be renamed in the draft, nor its parent with it (the hub would
    // keep the locked one where it is); its files are not in the table.
    await fetch(base + '/api/upload?path=' + encodeURIComponent('Shut/s.md'), { method: 'POST', body: '# Shut\n\nKept shut.\n' });
    const salt = Buffer.from('saltsaltsaltsalt').toString('base64'), hash = pbkdf2Sync('open sesame', Buffer.from(salt, 'base64'), 100000, 32, 'sha256').toString('base64');
    const c0 = await api('/api/config');
    await api('/api/config', 'PUT', { base: c0.rev, tags: [...(c0.tags || []).filter((g) => !/^shelter/.test(g.tag)), { tag: 'shelter', ts: 1, items: [{ label: 'a', target: 'attack.md', ts: 1 }] }, { tag: 'shelter:shut', ts: 1, items: [{ label: 's', target: 'Shut/s.md', ts: 1 }] }] });
    await api('/api/config', 'PUT', { tagLocks: { 'shelter:shut': { salt, hash } } });
    await api('/api/lock', 'POST', {});
    const p = await page(t);
    await open(p, 'attack.md');
    await p.locator('#settingsBtn').click();
    await until(p, () => [...document.querySelectorAll('#settings button')].some((b) => /^organize…/.test(b.textContent)));
    await p.evaluate(() => [...document.querySelectorAll('#settings button')].find((b) => /^organize…/.test(b.textContent)).click());
    await until(p, () => document.querySelector('#organize .orgBar input[type="search"]'));
    await p.fill('#organize .orgBar input[type="search"]', 'Shut/');
    await until(p, () => !/sizes:/.test(document.querySelector('#organize .orgCount').textContent) && [...document.querySelectorAll('#organize .orgSpace > .orgRow')].every((r) => r.dataset.path.startsWith('Shut/')), undefined, 15000);
    await p.waitForTimeout(400);
    check(t, await p.evaluate(() => document.querySelectorAll('#organize .orgSpace > .orgRow').length === 0), 'the file under the locked tag is not in the table');
    await p.evaluate(() => [...document.querySelectorAll('#organize .orgTab')].find((b) => b.textContent === 'Tags').click());
    await until(p, () => [...document.querySelectorAll('#organize .orgTagLine')].some((l) => /shut/.test(l.textContent)));
    const lineOf = (name) => p.evaluate((n) => { const l = [...document.querySelectorAll('#organize .orgTagLine')].find((x) => x.querySelector('button.qlink')?.textContent === n); return l ? { rename: !!l.querySelector('button.quiet'), said: l.querySelector('.orgShut')?.textContent || '' } : null; }, name);
    const shut = await lineOf('shut'), parent = await lineOf('#shelter');
    check(t, shut && !shut.rename && /locked: unlock it to rename it/.test(shut.said) && parent?.rename, `the locked tag is listed with no "rename…", and says why; its parent has one (${JSON.stringify([shut, parent])})`);
    await p.evaluate(() => [...document.querySelectorAll('#organize .orgTagLine')].find((x) => x.querySelector('button.qlink')?.textContent === '#shelter').querySelector('button.quiet').click());
    await until(p, () => document.querySelector('#gate:not([hidden]) input'));
    await p.fill('#gate input', 'refuge');
    await p.evaluate(() => [...document.querySelectorAll('#gate button.main')].find((b) => /Rename/.test(b.textContent)).click());
    await until(p, () => /locked on this device/.test(document.querySelector('#gate')?.textContent || ''));
    check(t, await p.evaluate(() => !document.getElementById('gate').hidden && !/Changes \(/.test(document.querySelector('#organize .orgTab:last-child').textContent)), 'its parent is not renamed while it is locked here: the dialog says to unlock it first, and nothing goes in the draft');
    await p.keyboard.press('Escape');
    await api('/api/unlock', 'POST', { target: '#shelter:shut', password: 'open sesame' });
    await api('/api/config', 'PUT', { tagLocks: {} });
    const left = await api('/api/config');
    await api('/api/config', 'PUT', { base: left.rev, tags: (left.tags || []).filter((g) => !/^shelter/.test(g.tag)) });
  }],
  ['organize: picking as a file manager does', async (t) => {
    // 24 November 2026, asked: "explorer/finder controls, click the item to select it, shift click on one further down to
    // select it and all in between, hold ctrl to select multiple, etc." (pickLines in js/organize.js).
    for (let i = 1; i <= 6; i++) await fetch(base + '/api/upload?path=' + encodeURIComponent(`Pick/p${i}.md`), { method: 'POST', body: `# Pick ${i}\n\nLine ${i}.\n` });
    const openIt = async (p) => {
      await open(p, 'attack.md');
      await p.evaluate(() => document.getElementById('settingsBtn').click());
      await until(p, () => [...document.querySelectorAll('#settings button')].some((b) => /^organize…/.test(b.textContent)));
      await p.evaluate(() => [...document.querySelectorAll('#settings button')].find((b) => /^organize…/.test(b.textContent)).click());
      await until(p, () => document.querySelector('#organize .orgBar input[type="search"]'));
      await p.fill('#organize .orgBar input[type="search"]', 'Pick/');
      await until(p, () => { const r = [...document.querySelectorAll('#organize .orgSpace > .orgRow')]; return r.length === 6 && r.every((x) => x.dataset.path.startsWith('Pick/')); }, undefined, 15000);
    };
    const row = (n) => `#organize .orgSpace > .orgRow[data-path="Pick/p${n}.md"] .orgName`;
    const picked = (p) => p.evaluate(() => [...document.querySelectorAll('#organize .orgSpace > .orgRow.sel')].map((r) => r.dataset.path.slice(5, 7)).join(','));
    const p = await page(t);
    await openIt(p);
    const mod = process.platform === 'darwin' ? 'Meta' : 'Control';
    await p.click(row(2));
    await until(p, () => document.querySelectorAll('#organize .orgSpace > .orgRow.sel').length === 1);
    check(t, (await picked(p)) === 'p2' && await p.evaluate(() => !document.querySelector('#organize .orgSide').hidden), `a click picks the line alone and shows its side (${await picked(p)})`);
    await p.click(row(5), { modifiers: ['Shift'] });
    await until(p, () => document.querySelectorAll('#organize .orgSpace > .orgRow.sel').length === 4);
    check(t, (await picked(p)) === 'p2,p3,p4,p5', `Shift-click picks every line between (${await picked(p)})`);
    await p.click(row(3), { modifiers: [mod] });
    await until(p, () => document.querySelectorAll('#organize .orgSpace > .orgRow.sel').length === 3);
    await p.click(row(6), { modifiers: [mod] });
    await until(p, () => document.querySelectorAll('#organize .orgSpace > .orgRow.sel').length === 4);
    check(t, (await picked(p)) === 'p2,p4,p5,p6' && /4 picked/.test(await p.evaluate(() => document.querySelector('#organize .orgSelBar').textContent)), `${mod}-click lets one go and adds another; the bar says how many (${await picked(p)})`);
    await p.click(row(1));
    await p.keyboard.press('Shift+ArrowDown');
    await p.keyboard.press('Shift+ArrowDown');
    await until(p, () => document.querySelectorAll('#organize .orgSpace > .orgRow.sel').length === 3);
    check(t, (await picked(p)) === 'p1,p2,p3', `Shift and the down arrow stretch from the line clicked (${await picked(p)})`);
    await p.keyboard.press('ArrowDown');
    await until(p, () => document.querySelectorAll('#organize .orgSpace > .orgRow.sel').length === 1);
    check(t, (await picked(p)) === 'p4' && await p.evaluate(() => document.querySelector('#organize .orgSide h3')?.textContent === 'p4.md'), 'the down arrow alone: the next line alone, the side following it');
    await p.keyboard.press(mod + '+a');
    await until(p, () => document.querySelectorAll('#organize .orgSpace > .orgRow.sel').length === 6);
    check(t, true, `${mod}+A picks every line shown`);
    await p.keyboard.press('Escape');
    await until(p, () => !document.querySelector('#organize .orgSpace > .orgRow.sel'));
    check(t, await p.evaluate(() => !!document.getElementById('organize')), 'Escape lets go of what is picked, and the dialog stays open');
    // A phone: a tap opens the side as before; a long press picks; while anything is picked a tap picks or lets go.
    const q = await page(t, PHONE);
    await openIt(q);
    await q.tap(row(2));
    await until(q, () => document.querySelector('#organize .orgSide:not([hidden])'));
    check(t, (await picked(q)) === '', 'on a phone a tap opens the line’s side, picking nothing');
    await q.evaluate(() => document.querySelector('#organize .orgSideX').click());
    const box = await q.locator(row(3)).boundingBox();
    await q.evaluate(({ x, y }) => { const el = document.elementFromPoint(x, y).closest('.orgRow'); el.dispatchEvent(new PointerEvent('pointerdown', { pointerType: 'touch', clientX: x, clientY: y, bubbles: true })); }, { x: box.x + 10, y: box.y + 10 });
    await until(q, () => document.querySelectorAll('#organize .orgSpace > .orgRow.sel').length === 1, undefined, 3000);
    await q.evaluate(() => document.querySelector('#organize .orgSpace > .orgRow[data-path="Pick/p3.md"]').dispatchEvent(new PointerEvent('pointerup', { pointerType: 'touch', bubbles: true })));
    check(t, (await picked(q)) === 'p3', `a long press picks the line (${await picked(q)})`);
    await q.tap(row(5));
    await until(q, () => document.querySelectorAll('#organize .orgSpace > .orgRow.sel').length === 2);
    check(t, (await picked(q)) === 'p3,p5' && await q.evaluate(() => document.querySelector('#organize .orgSide').hidden), 'then a tap picks one more, and opens nothing');
  }],
  ['search terms', async (t) => {
    // The search by terms between ", " (22 November 2026, asked), each found as a string or as keywords: any one term is
    // enough (the default since 29 November 2026, asked: "should be OR"), or (the switch) every term must be found; a
    // line holding a term as typed comes first.
    for (const [f, text] of [['terms/raft.md', '# Raft notes\n\nThe election of a leader comes first.\n'], ['terms/paxos.md', '# Paxos notes\n\nA leader election here, as written.\n']]) await fetch(base + '/api/upload?path=' + encodeURIComponent(f), { method: 'POST', body: text });
    const p = await page(t);
    await open(p, 'attack.md');
    const lines = () => p.evaluate(() => [...document.querySelectorAll('#found .hit')].map((h) => h.dataset.path).filter((x) => x?.startsWith('terms/')));
    await p.fill('#find', 'raft, leader election');
    await until(p, () => [...document.querySelectorAll('#found .hit')].some((h) => h.dataset.path === 'terms/paxos.md') && [...document.querySelectorAll('#found .hit')].some((h) => h.dataset.path === 'terms/raft.md'), undefined, 10000);
    check(t, await p.evaluate(() => [...document.querySelectorAll('#found button.findAny')].some((b) => /^any term/.test(b.textContent))), 'two terms: any one is enough by default, both documents found, and the switch says so');
    await p.evaluate(() => document.querySelector('#found button.findAny').click());
    await until(p, () => /every term/.test(document.querySelector('#found button.findAny')?.textContent || '') && !/^any/.test(document.querySelector('#found button.findAny')?.textContent || ''), undefined, 10000);
    await until(p, () => /in documents/.test(document.querySelector('#found .sub')?.textContent || '') && ![...document.querySelectorAll('#found .hit')].some((h) => h.dataset.path === 'terms/paxos.md'), undefined, 10000);
    const every = await lines();
    check(t, every.includes('terms/raft.md') && !every.includes('terms/paxos.md'), `switched to every term: the document with both (raft as written, "leader election" as keywords), not the one with only the second (${every})`);
    await p.evaluate(() => document.querySelector('#found button.findAny').click());   // any term again
    await p.fill('#find', 'leader election');
    await until(p, () => [...document.querySelectorAll('#found .hit')].filter((h) => h.dataset.path?.startsWith('terms/')).length >= 2, undefined, 10000);
    const order = await lines();
    check(t, order.indexOf('terms/paxos.md') < order.indexOf('terms/raft.md'), `one term: found as typed (paxos) before found by keywords (raft) (${order})`);
    // Tags and collections by their names, with or without "#": pressed, their pages.
    const c0 = await api('/api/config');
    await api('/api/config', 'PUT', { base: c0.rev, tags: [...(c0.tags || []).filter((g) => g.tag !== 'distributed-systems'), { tag: 'distributed-systems', ts: 1, items: [{ label: 'raft', target: 'terms/raft.md', ts: 1 }] }], collections: [...(c0.collections || []).filter((x) => x.id !== 'rdlist'), { id: 'rdlist', name: 'Reading list', ts: 1, items: [{ target: 'terms/paxos.md', ts: 1 }] }] });
    await p.reload();
    await p.waitForFunction(() => document.querySelector('#tree .file, #tree summary'));
    const lineOf = (want) => p.evaluate((w) => [...document.querySelectorAll('#found .hit')].find((h) => h.querySelector('b')?.textContent === w)?.querySelector('small')?.textContent || '', want);
    // Each line that is a file shows its Kind first, then the tags and collections it is in, those the search matches
    // marked (22 November 2026, asked: "Kind should show on search result items … before its matching tags and collections").
    const marks = (path) => p.evaluate((w) => { const h = [...document.querySelectorAll('#found .hit')].find((x) => x.dataset.path === w && x.querySelector('.hitMeta')); return h ? [...h.querySelector('.hitMeta').children].map((c) => (c.classList.contains('on') ? '*' : '') + c.className.split(' ')[0] + ':' + c.textContent) : null; }, path);
    await p.fill('#find', 'paxos');
    await until(p, () => [...document.querySelectorAll('#found .hit')].some((h) => h.dataset.path === 'terms/paxos.md' && h.querySelector('.hitMeta .hitColl')));
    let m = await marks('terms/paxos.md');
    check(t, m?.[0] === 'hitKind:Document' && m.includes('hitColl:Reading list'), `a file found: its Kind first, then the collection it is in (${JSON.stringify(m)})`);
    await p.fill('#find', 'raft, distributed');
    await until(p, () => document.querySelector('#found button.findAny'));   // any term (the default): the file has "raft", the tag "distributed"
    await until(p, () => [...document.querySelectorAll('#found .hit')].some((h) => h.dataset.path === 'terms/raft.md' && h.querySelector('.hitMeta .hitTag')));
    m = await marks('terms/raft.md');
    check(t, m?.[0] === 'hitKind:Document' && m[1] === '*hitTag:#distributed-systems', `  a tag it carries that the search matches, after its Kind and marked (${JSON.stringify(m)})`);
    for (const [typed, path, kind] of [['cs-learning', 'cs-learning.epub', 'Book'], ['photo-1', 'trips/pictures/photo-1.png', 'Picture']]) {
      await p.fill('#find', typed);
      await until(p, (w) => [...document.querySelectorAll('#found .hit')].some((h) => h.dataset.path?.startsWith(w) && h.querySelector('.hitMeta .hitKind')), path);
      const k = await p.evaluate((w) => [...document.querySelectorAll('#found .hit')].find((h) => h.dataset.path?.startsWith(w) && h.querySelector('.hitMeta'))?.querySelector('.hitKind')?.textContent, path);
      check(t, k === kind, `  ${typed}: "${kind}" (${k})`);
    }
    for (const typed of ['distributed', '#distrib']) {
      await p.fill('#find', typed);
      await until(p, () => [...document.querySelectorAll('#found .hit b')].some((b) => b.textContent === '#distributed-systems'));
      check(t, /^tag/.test(await lineOf('#distributed-systems')), `"${typed}": the tag among what is found, said to be a tag`);
    }
    await p.evaluate(() => [...document.querySelectorAll('#found .hit')].find((h) => h.querySelector('b')?.textContent === '#distributed-systems').click());
    await until(p, () => new URLSearchParams(location.search).get('doc') === 'tag:distributed-systems/');
    check(t, true, 'pressed, the tag\'s page');
    await p.fill('#find', 'reading');
    await until(p, () => [...document.querySelectorAll('#found .hit b')].some((b) => b.textContent === 'Reading list'));
    check(t, /^collection/.test(await lineOf('Reading list')), 'a collection by its name, said to be one');
    await p.evaluate(() => [...document.querySelectorAll('#found .hit')].find((h) => h.querySelector('b')?.textContent === 'Reading list').click());
    await until(p, () => new URLSearchParams(location.search).get('doc') === 'collection:rdlist/');
    check(t, true, 'pressed, the collection\'s page');
    const c1 = await api('/api/config');
    await api('/api/config', 'PUT', { base: c1.rev, tags: (c1.tags || []).filter((g) => g.tag !== 'distributed-systems'), collections: (c1.collections || []).filter((x) => x.id !== 'rdlist') });
  }],
  ['the sync dialog', async (t) => {
    // ORGANIZATION.md, Section 10, 6½ (22 November 2026): collections sent one at a time; what only one side changed
    // goes through by itself; a clash (the name changed here and on the hub) is asked about, the two side by side, and
    // "Keep both" makes a copy of this device's; a file added that the hub had already elsewhere asks: one item, or both.
    const before = (await api('/api/config')).collections || [];
    await api('/api/config', 'PUT', { collections: [...before.filter((c) => !/^sy/.test(c.id)), { id: 'sy1', name: 'Shelf', ts: 1, items: [{ target: 'linked-list.md', ts: 1 }] }, { id: 'sy2', name: 'Beside', ts: 1, items: [{ target: 'trips/notes.md', ts: 1 }] }] });
    const p = await page(t);
    await open(p, 'collection:sy1/');
    await until(p, () => [...document.querySelectorAll('.pane.active button')].some((b) => b.textContent === 'rename…'));
    // The reader's send held until the hub has changed, so it goes with a base the hub has moved past.
    let release;
    const held = new Promise((r) => { release = r; });
    await p.route('**/api/collections', async (r) => { await held; await r.continue(); });
    await p.evaluate(() => [...document.querySelectorAll('.pane.active button')].find((b) => b.textContent === 'rename…').click());
    await until(p, () => document.querySelector('#gate:not([hidden]) input'));
    await p.fill('#gate input', 'Shelf here');
    await p.click('#gate button.main');
    await p.waitForTimeout(300);
    const now = await api('/api/config');
    await api('/api/config', 'PUT', { base: now.rev, collections: now.collections.map((c) => (c.id === 'sy1' ? { ...c, name: 'Shelf there', items: [...c.items, { target: 'styled.html', ts: 5 }] } : c.id === 'sy2' ? { ...c, items: [...c.items, { target: 'attack.md', ts: 5 }] } : c)) });
    release();
    await until(p, () => /^Sync: one to look at/.test(document.querySelector('#gate:not([hidden]) h2, #gate:not([hidden]) h3')?.textContent || document.querySelector('#gate:not([hidden])')?.textContent || ''), undefined, 10000);
    const shown = await p.evaluate(() => [...document.querySelectorAll('#gate .syncSide')].map((s) => s.textContent));
    check(t, shown.length === 2 && /On the hub/.test(shown[0]) && /Shelf there/.test(shown[0]) && /On this device/.test(shown[1]) && /Shelf here/.test(shown[1]), `the name changed two ways: the dialog shows the hub's and this device's side by side (${shown.join(' | ')})`);
    let c = await api('/api/config'), sy1 = c.collections.find((x) => x.id === 'sy1');
    for (let i = 0; i < 40 && !(sy1?.items.length === 2); i++) { await p.waitForTimeout(100); c = await api('/api/config'); sy1 = c.collections.find((x) => x.id === 'sy1'); }
    check(t, sy1?.name === 'Shelf there' && sy1.items.map((x) => x.target).sort().join() === 'linked-list.md,styled.html' && c.collections.find((x) => x.id === 'sy2')?.items.length === 2, `meanwhile the hub's name, what both put in kept; the other collection, changed on the hub alone, as it is there (${JSON.stringify(sy1)})`);
    await p.evaluate(() => [...document.querySelectorAll('#gate .syncActs button')].find((b) => b.textContent === 'Keep both').click());
    await until(p, () => document.getElementById('gate').hidden);
    let both;
    for (let i = 0; i < 50 && !(both = (await api('/api/config')).collections.find((x) => x.name === 'Shelf here (this device)')); i++) await p.waitForTimeout(100);
    check(t, both && both.id !== 'sy1' && (await api('/api/config')).collections.find((x) => x.id === 'sy1')?.name === 'Shelf there', `"Keep both": the hub's kept, this device's a collection of its own beside it (${JSON.stringify(both)})`);
    await p.unroute('**/api/collections');
    // Taken out here while the hub changed another one: it stays out (F1).
    await open(p, 'collection:sy2/');
    await until(p, () => [...document.querySelectorAll('.pane.active button')].some((b) => b.textContent === 'delete collection'));
    let release2;
    const held2 = new Promise((r) => { release2 = r; });
    await p.route('**/api/collections', async (r) => { await held2; await r.continue(); });
    await p.evaluate(() => { const b = [...document.querySelectorAll('.pane.active button')].find((x) => x.textContent === 'delete collection'); b.click(); b.click(); });
    await p.waitForTimeout(300);
    const now2 = await api('/api/config');
    await api('/api/config', 'PUT', { base: now2.rev, collections: now2.collections.map((x) => (x.id === 'sy1' ? { ...x, name: 'Shelf there, again' } : x)) });
    release2();
    let after;
    for (let i = 0; i < 50; i++) { after = (await api('/api/config')).collections; if (!after.some((x) => x.id === 'sy2')) break; await p.waitForTimeout(100); }
    check(t, !after.some((x) => x.id === 'sy2') && after.find((x) => x.id === 'sy1')?.name === 'Shelf there, again', `a collection taken out here stays out while the hub changed another (${after.map((x) => x.id + ':' + x.name).join(', ')})`);
    await p.waitForTimeout(800);
    check(t, await p.evaluate(() => document.getElementById('gate').hidden), '  and nothing is asked');
    await p.unroute('**/api/collections');
    // A file added that the hub had already at another path: asked, one item or both kept.
    await fetch(base + '/api/upload?path=' + encodeURIComponent('elsewhere/twin.md'), { method: 'POST', body: '# Twins\n\nThe same bytes.\n' });
    await open(p, 'FRONTPAGE.md');
    await p.setInputFiles('#fileInput', [{ name: 'twin copy.md', mimeType: 'text/markdown', buffer: Buffer.from('# Twins\n\nThe same bytes.\n') }]);
    await until(p, () => !document.getElementById('gate').hidden && document.querySelectorAll('#gate .upFile').length === 1);
    await p.click('#gate button.main');
    await until(p, () => document.querySelector('#gate:not([hidden]) .syncPairs'), undefined, 15000);
    const ask = await p.evaluate(() => [document.querySelector('#gate .syncPairs').textContent, [...document.querySelectorAll('#gate .syncActs button')].map((b) => b.textContent)]);
    check(t, /inbox\/twin copy\.md → elsewhere\/twin\.md/.test(ask[0]) && ask[1].join() === 'One item,Keep both,Later', `a file the hub had already elsewhere says where, and asks: one item or both (${ask[0]} | ${ask[1]})`);
    const twice = async () => (await api('/api/files?path=inbox')).some?.((f) => f.path === 'inbox/twin copy.md');
    check(t, !(await twice()), '  meanwhile it was not written again');
    await p.evaluate(() => [...document.querySelectorAll('#gate .syncActs button')].find((b) => b.textContent === 'Keep both').click());
    let kept = false;
    for (let i = 0; i < 50 && !(kept = await twice()); i++) await p.waitForTimeout(100);
    check(t, kept && (await (await fetch(base + '/raw/inbox/twin%20copy.md')).text()) === '# Twins\n\nThe same bytes.\n', '"Keep both": the same bytes written again where it was added');
    check(t, (await p.evaluate(() => document.getElementById('gate').hidden)) && !(await p.evaluate(() => document.querySelector('.homeSync'))), '  and nothing is left to ask: no "Sync" line on the front page');
    const left = await api('/api/config');
    await api('/api/config', 'PUT', { base: left.rev, collections: left.collections.filter((x) => !/^sy/.test(x.id) && !/Shelf here/.test(x.name)) });   // as it was before this check
  }],
  ['music sticky bar', async (t) => {
    // 28 November 2026, asked: the small bar that sticks over the Music page once the player is scrolled away has ten
    // seconds back and forward too, in the player's own order (fillStick).
    for (const [name, opts] of [['a computer', COMPUTER], ['a phone', PHONE]]) {
      const p = await page(t, opts);
      await open(p, 'media/quiet.wav');
      await until(p, () => document.querySelector('.pane.active .musicStick') && document.querySelector('.pane.active .player.inPage'), null, 15000);
      await until(p, () => { const sc = document.querySelector('.pane.active .scroller'); if (!sc) return false; sc.scrollTop = sc.scrollHeight; sc.dispatchEvent(new Event('scroll')); return document.querySelector('.pane.active .musicStick.on'); }, null, 10000);
      const bar = await p.evaluate(() => { const b = document.querySelector('.pane.active .musicStick .mstick'), r = b.getBoundingClientRect(); return { labels: [...b.querySelectorAll('button.ic')].map((x) => x.getAttribute('aria-label') || x.title), seen: [...b.querySelectorAll('button.ic')].every((x) => { const q = x.getBoundingClientRect(); return q.width >= 20 && q.right <= r.right + 1 && q.left >= r.left - 1; }), name: b.querySelector('.mwords').getBoundingClientRect().width }; });
      const order = bar.labels.map((l) => (/^Back ten/.test(l) ? 'back10' : /^Forward ten/.test(l) ? 'on10' : /^Next/.test(l) ? 'next' : /^Back to the start/.test(l) ? 'prev' : /^Play|^Pause/.test(l) ? 'play' : l));
      check(t, order.join() === 'prev,back10,play,on10,next' && bar.seen && bar.name > 40, `${name}: the sticky bar has previous, ten seconds back, play, ten seconds on, next, all inside it, the name still readable (${order.join()}; name ${Math.round(bar.name)} px)`);
      // The place, as the large player says it ("0:03 / 0:20"): the sound element is the player's own, not in the page.
      const at = () => p.evaluate(() => { const m = /^(\d+):(\d\d)/.exec(document.querySelector('.pane.active .player.inPage .pl-time')?.textContent || ''); return m ? +m[1] * 60 + +m[2] : -1; });
      const press = (re) => p.evaluate((re) => [...document.querySelectorAll('.pane.active .musicStick .mstick button.ic')].find((x) => new RegExp(re).test(x.getAttribute('aria-label') || x.title)).click(), re);
      await until(p, () => /\/ 0:2\d/.test(document.querySelector('.pane.active .player.inPage .pl-time')?.textContent || ''), null, 15000);   // its length known
      const before = await at();
      await press('^Forward ten');
      await until(p, (b) => { const m = /^(\d+):(\d\d)/.exec(document.querySelector('.pane.active .player.inPage .pl-time')?.textContent || ''); return m && +m[1] * 60 + +m[2] >= b + 9; }, before, 5000).catch(() => {});
      const after = await at();
      await press('^Back ten');
      await until(p, (b) => { const m = /^(\d+):(\d\d)/.exec(document.querySelector('.pane.active .player.inPage .pl-time')?.textContent || ''); return m && +m[1] * 60 + +m[2] <= b + 1; }, before, 5000).catch(() => {});
      const back = await at();
      check(t, after - before >= 9 && after - before <= 11 && back - before <= 1 && back >= 0, `  ten seconds on moves the place by ten, and back brings it back (${before} s → ${after} s → ${back} s)`);
    }
  }],
  ['details, the Music page, the Studio', async (t) => {
    // ORGANIZATION.md, step 6: what a track says of itself read on the device and kept on the hub; an edit written once
    // for what is picked, field by field; the Music page's albums in track order, played from a queue made in that
    // order; the Studio's four panels. Two tracks with ID3v2.4 tags, their names in the wrong order.
    const safe = (n) => [(n >> 21) & 0x7f, (n >> 14) & 0x7f, (n >> 7) & 0x7f, n & 0x7f];
    const id3 = (f) => {
      const body = Object.entries(f).flatMap(([k, v]) => { const b = [3, ...new TextEncoder().encode(v)]; return [...new TextEncoder().encode(k), ...safe(b.length), 0, 0, ...b]; });
      return new Uint8Array([...new TextEncoder().encode('ID3'), 4, 0, 0, ...safe(body.length), ...body, 0xff, 0xfb, 0x90, 0, ...new Array(2000).fill(0)]);
    };
    await fetch(base + '/api/upload?path=' + encodeURIComponent('Details test/b side.mp3'), { method: 'POST', body: id3({ TIT2: 'Opening', TPE1: 'Test Band', TALB: 'Test Album', TRCK: '1' }) });
    await fetch(base + '/api/upload?path=' + encodeURIComponent('Details test/a side.mp3'), { method: 'POST', body: id3({ TIT2: 'Closing', TPE1: 'Test Band', TALB: 'Test Album', TRCK: '2' }) });
    // Fourteen more: the page is drawn again every ten as they come in, and the run goes on through all of them.
    for (let i = 1; i <= 14; i++) await fetch(base + '/api/upload?path=' + encodeURIComponent(`Details test/more/${String(i).padStart(2, '0')}.mp3`), { method: 'POST', body: id3({ TIT2: 'More ' + i, TPE1: 'Many', TALB: 'Many tracks', TRCK: String(i) }) });
    const p = await page(t);
    await open(p, 'kind:music/');
    // Nothing pressed (asked 22 November 2026: "Both"): the page reads what is not read yet while it is open, and says so.
    await until(p, () => document.querySelector('.pane.active .musicPage'));
    const first = await p.evaluate(() => ({ bar: document.querySelector('.pane.active .musicBar')?.textContent || '', unread: [...document.querySelectorAll('.pane.active .musicPage summary b')].some((b) => b.textContent === 'Not read yet') }));
    check(t, /reading|read the details of/.test(first.bar), `opened, the Music page begins reading the tracks not read yet by itself (${JSON.stringify(first)})`);
    let meta;
    for (let i = 0; i < 60 && !((meta = await api('/api/meta')).items || []).some((e) => e.path === 'Details test/a side.mp3' && e.read?.title === 'Closing'); i++) await p.waitForTimeout(100);
    const read = (path) => meta.items.filter((e) => e.path === path).pop()?.read;
    check(t, read('Details test/a side.mp3')?.track === 2 && read('Details test/b side.mp3')?.album === 'Test Album', `what each track says of itself is read on the device and kept on the hub (${JSON.stringify(read('Details test/b side.mp3'))})`);
    const allRead = () => new Set((meta.items || []).filter((e) => e.path.startsWith('Details test/') && e.read).map((e) => e.path)).size;
    for (let i = 0; i < 100 && allRead() < 16; i++) { await p.waitForTimeout(100); meta = await api('/api/meta'); }
    check(t, allRead() === 16, `with nothing pressed, all sixteen are read, the page drawn again meanwhile (${allRead()} of 16)`);
    await until(p, () => ![...document.querySelectorAll('.pane.active .musicPage summary b')].some((b) => b.textContent === 'Not read yet'), undefined, 10000);
    check(t, true, '  and then nothing is left under "Not read yet"');
    await until(p, () => [...document.querySelectorAll('.pane.active .musicPage summary b')].some((b) => b.textContent === 'Albums'), undefined, 10000);
    await p.evaluate(() => [...document.querySelectorAll('.pane.active .musicPage summary')].find((s) => s.querySelector('b')?.textContent === 'Albums').click());
    await until(p, () => [...document.querySelectorAll('.pane.active .musicPage summary b')].some((b) => b.textContent === 'Test Album'));
    await p.evaluate(() => [...document.querySelectorAll('.pane.active .musicPage summary')].find((s) => s.querySelector('b')?.textContent === 'Test Album').click());
    await until(p, () => [...document.querySelectorAll('.pane.active .musicPage summary')].find((s) => s.querySelector('b')?.textContent === 'Test Album').parentNode.querySelectorAll('[data-path]').length === 2);
    const order = await p.evaluate(() => [...[...document.querySelectorAll('.pane.active .musicPage summary')].find((s) => s.querySelector('b')?.textContent === 'Test Album').parentNode.querySelectorAll('[data-path]')].map((x) => x.dataset.path));
    check(t, order.join() === 'Details test/b side.mp3,Details test/a side.mp3', `the album in track order, not by name (${order.join()})`);
    await p.evaluate(() => [...document.querySelectorAll('.pane.active .musicPage summary')].find((s) => s.querySelector('b')?.textContent === 'Test Album').querySelector('button').click());
    await p.waitForTimeout(500);
    const q = await p.evaluate(() => { const k = Object.keys(localStorage).find((x) => x.startsWith('queue:')); return k ? JSON.parse(localStorage.getItem(k)).list : []; });
    check(t, q.join() === order.join(), `"play" queues the album in that order, worked out before it plays (${q.join()})`);
    // Details of the two at once: only the field changed is written, to both.
    // (Played from silence on a computer, the player opens in the other pane: the Music page is no longer the active one.)
    await until(p, () => [...document.querySelectorAll('.musicPage summary')].find((s) => s.querySelector('b')?.textContent === 'Test Album')?.parentNode.querySelector('[data-path]'));
    await p.evaluate(() => [...[...document.querySelectorAll('.musicPage summary')].find((s) => s.querySelector('b')?.textContent === 'Test Album').parentNode.querySelectorAll('[data-path]')][0].dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 400, clientY: 400 })));
    await until(p, () => [...document.querySelectorAll('#itemMenu button')].some((b) => b.textContent === 'Details…'));
    await p.evaluate(() => [...document.querySelectorAll('#itemMenu button')].find((b) => b.textContent === 'Details…').click());
    await until(p, () => document.querySelector('#gate .detailsGrid'));
    const shown = await p.evaluate(() => [...document.querySelectorAll('#gate .detailsGrid label')].map((l) => l.firstChild.textContent + '=' + l.querySelector('input').value).join());
    check(t, /Title=Opening/.test(shown) && /Album=Test Album/.test(shown), `the dialog shows what the file says (${shown})`);
    await p.evaluate(() => { const box = [...document.querySelectorAll('#gate .detailsGrid label')].find((l) => l.firstChild.textContent === 'Genre').querySelector('input'); box.value = 'Test genre'; box.dispatchEvent(new Event('input')); [...document.querySelectorAll('#gate button.main')].find((b) => b.textContent === 'Save').click(); });
    for (let i = 0; i < 40 && !((meta = await api('/api/meta')).items || []).some((e) => e.path === 'Details test/b side.mp3' && e.mine?.genre === 'Test genre'); i++) await p.waitForTimeout(100);
    const mine = meta.items.filter((e) => e.path === 'Details test/b side.mp3').pop();
    check(t, mine?.mine?.genre === 'Test genre' && !('title' in (mine?.mine || {})) && /^\d{16}-\d{4}-/.test(mine?.at?.genre || ''), `an edit is kept on the hub field by field, with its stamp, the rest left as the file says (${JSON.stringify(mine?.mine)})`);
    // The Studio: its four panels, and its button that records into #idea.
    await open(p, 'studio:/');
    await until(p, () => document.querySelector('.pane.active .studioPage'));
    const panels = await p.evaluate(() => [...document.querySelectorAll('.pane.active .studioPage summary b')].map((b) => b.textContent).join());
    check(t, panels === 'Songs,Ideas,My tracks,Studying', `the Studio has its four panels (${panels})`);
    check(t, await p.evaluate(() => [...document.querySelectorAll('.pane.active .musicBar button')].some((b) => b.textContent === 'Record an idea')), '  and a button that records an idea');
    await api('/api/folder?path=' + encodeURIComponent('Details test'), 'DELETE');
  }],
  ['a phone: lines, sheets, selecting', async (t) => {
    // 12 November 2026 (REVIEW.md 125): on a phone a line is its name and its keep mark; since 14 November a long press
    // opens its menu, and "Tags, Collections…" there selects it (a tap then selects more); the bar of what is selected, the box that adds by name and the dialogs are sheets at the foot
    // of the screen, closed by a swipe down.
    await api('/api/config', 'PUT', { tags: [{ tag: 'alpha', ts: 1, items: [{ label: 'Attack', target: 'attack.md' }] }] });
    const m = await page(t, PHONE), tagOf = async (n) => (await api('/api/config')).tags.find((g) => g.tag === n);
    const waitTag = async (n, ok) => { let g; for (let i = 0; i < 50; i++) { g = await tagOf(n); if (g && ok(g)) break; await m.waitForTimeout(100); } return g; };
    // The line is waited for first: pressed before it was drawn, there was nothing to hold (a whole run, 23 November 2026).
    const hold = async (sel) => (await until(m, (q) => [...document.querySelectorAll(q)].some((x) => x.offsetWidth), sel)) && m.evaluate((q) => { const e = [...document.querySelectorAll(q)].find((x) => x.offsetWidth), r = e.getBoundingClientRect(), at = { bubbles: true, cancelable: true, clientX: r.left + 30, clientY: r.top + 8, pointerType: 'touch', pointerId: 1 }; e.dispatchEvent(new PointerEvent('pointerdown', at)); return new Promise((ok) => setTimeout(() => { e.dispatchEvent(new PointerEvent('pointerup', at)); e.dispatchEvent(new MouseEvent('click', at)); ok(); }, 650)); }, sel);
    const press = (sel) => m.evaluate((q) => [...document.querySelectorAll(q)].find((x) => x.offsetWidth).click(), sel);
    const swipe = (sel, by) => m.evaluate(([q, dy]) => { const e = document.querySelector(q), r = e.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + 6; const ev = (type, yy) => e.dispatchEvent(new TouchEvent(type, { bubbles: true, cancelable: true, touches: type === 'touchend' ? [] : [new Touch({ identifier: 1, target: e, clientX: x, clientY: yy })], changedTouches: [new Touch({ identifier: 1, target: e, clientX: x, clientY: yy })] })); ev('touchstart', y); ev('touchmove', y + dy / 2); ev('touchmove', y + dy); ev('touchend', y + dy); }, [sel, by]);
    await open(m, 'styled.html');
    await m.evaluate(() => document.getElementById('groupBtn').click());   // the drawer, with the list
    await press('#pickBar .pickTop button');
    await m.evaluate(() => { for (const d of document.querySelectorAll('#tree details')) d.open = true; });
    await until(m, () => [...document.querySelectorAll('#tree .file[data-path="attack.md"]')].some((x) => x.offsetWidth));
    await m.waitForTimeout(600);   // the list settled (it is drawn again as the reader starts)
    const line = await m.evaluate(() => { const r = [...document.querySelectorAll('#tree .file[data-path="attack.md"]')].find((x) => x.offsetWidth), f = [...document.querySelectorAll('#tree summary[data-folder]')].find((x) => x.offsetWidth); return [...r.querySelectorAll('button, a'), ...f.querySelectorAll('button, a')].filter((b) => b.offsetWidth).map((b) => b.className.split(' ')[0]); });
    check(t, line.every((c) => c === 'st'), `a line of the list is its name and its keep mark: no →, pin, + or download (${line.join(',') || 'none'})`);
    // A long press opens the menu, "Open" first; "Tags, Collections…" in it brings the sheet at the foot, the line selected.
    const organize = async (sel) => { await hold(sel); await until(m, () => !document.getElementById('itemMenu').hidden); const lines = await m.evaluate(() => [...document.querySelectorAll('#itemMenu button')].map((b) => b.textContent)); await m.evaluate(() => [...document.querySelectorAll('#itemMenu button')].find((b) => b.textContent === 'Tags, Collections…').click()); return lines; };
    const held = await organize('#tree .file[data-path="attack.md"]');
    check(t, held[0] === 'Open' && await m.evaluate(() => new URLSearchParams(location.search).get('doc') === 'styled.html'), `a long press opens the line's menu, “Open” first, and the finger lifted presses nothing in it (${held.join(' · ')})`);
    await until(m, () => document.body.classList.contains('selecting') && /Organize · 1 selected/.test(document.getElementById('pickBar').textContent));
    const bar = await m.evaluate(() => { const b = document.getElementById('pickBar'), r = b.getBoundingClientRect(); return { foot: Math.round(innerHeight - r.bottom), wide: Math.round(r.width), acts: [...b.querySelectorAll('button')].filter((x) => x.offsetWidth).map((x) => x.textContent), menu: !document.getElementById('itemMenu').hidden, tall: Math.min(...[...b.querySelectorAll('.selActs button')].map((x) => x.getBoundingClientRect().height)) }; });
    check(t, bar.foot === 0 && bar.wide === 390 && bar.acts.join() === 'cancel,Tag,Collection,More' && !bar.menu && bar.tall >= 40, `“Tags, Collections…” selects the line: a sheet at the foot, “Tag, Collection, More”, each 40 px or taller, the menu gone (${JSON.stringify(bar)})`);
    check(t, await m.evaluate(() => new URLSearchParams(location.search).get('doc') === 'styled.html'), '  the finger lifted does not open it');
    await press('#tree .file[data-path="fonts.pdf"]');
    await until(m, () => /2 selected/.test(document.getElementById('pickBar').textContent));
    await press('#tree .file[data-path="fonts.pdf"]');
    await until(m, () => /1 selected/.test(document.getElementById('pickBar').textContent));
    await press('#tree .file[data-path="fonts.pdf"]');
    await hold('#tree summary[data-folder="trips"]');
    await until(m, () => /3 selected/.test(document.getElementById('pickBar').textContent));
    check(t, await m.evaluate(() => new URLSearchParams(location.search).get('doc') === 'styled.html'), 'a tap selects one more and lets it go again; a long press selects a folder; nothing is opened by it');
    // "Tag": the box is a sheet too; a tag pressed, all three are under it, and the sheet stays for the next tag or
    // collection, saying what was done, until "done".
    await press('#pickBar .selActs button');
    await until(m, () => !document.getElementById('tagAsk').hidden && document.querySelector('#tagAsk .tagSug'));
    const ask = await m.evaluate(() => { const r = document.getElementById('tagAsk').getBoundingClientRect(); return [Math.round(innerHeight - r.bottom), Math.round(r.width)]; });
    await m.evaluate(() => [...document.querySelectorAll('#tagAsk .tagSug')].find((b) => b.firstChild.textContent === '#alpha').click());
    const a1 = await waitTag('alpha', (g) => g.items.length === 3);
    await until(m, () => document.getElementById('tagAsk').hidden && /3 selected · under #alpha/.test(document.getElementById('pickBar').textContent));
    check(t, ask.join() === '0,390' && ['attack.md', 'fonts.pdf', 'trips/'].every((x) => a1.items.some((it) => it.target === x)) && await m.evaluate(() => document.body.classList.contains('selecting') && document.querySelector('#pickBar .pickTop button').textContent === 'done'), `“Tag” opens the tag box as a sheet at the foot; a tag pressed, all that was selected is under it, the sheet says so and stays, “cancel” now “done” (${a1.items.map((it) => it.target).join(', ')})`);
    // "Collection" the same: into one, then another, the sheet still there.
    for (const name of ['First shelf', 'Second shelf']) {
      await press('#pickBar .selActs button:nth-child(2)');
      await until(m, () => !document.getElementById('gate').hidden && document.querySelector('#gate input'));
      await m.evaluate((n) => { const i = document.querySelector('#gate input'); i.value = n; i.dispatchEvent(new Event('input', { bubbles: true })); }, name);
      await m.evaluate(() => [...document.querySelectorAll('#gate button')].find((b) => /Make it and add them/.test(b.textContent)).click());
      await until(m, (n) => document.getElementById('gate').hidden && document.getElementById('pickBar').textContent.includes(`in “${n}”`), name);
    }
    const shelves = (await api('/api/config')).collections.filter((c) => /shelf$/.test(c.name));
    check(t, shelves.length === 2 && shelves.every((c) => c.items.length === 3) && await m.evaluate(() => document.body.classList.contains('selecting')), `“Collection” puts them in one collection and then another, the sheet staying (${shelves.map((c) => c.name + ': ' + c.items.length).join(', ')})`);
    await api('/api/config', 'PUT', { collections: [] });
    await press('#pickBar .pickTop button');
    await until(m, () => !document.body.classList.contains('selecting') && document.getElementById('pickBar').hidden);
    // A swipe down closes a sheet; a short one does not.
    await organize('#tree .file[data-path="attack.md"]');
    await until(m, () => document.body.classList.contains('selecting'));
    await swipe('#pickBar', 30);
    const stays = await m.evaluate(() => document.body.classList.contains('selecting'));
    await swipe('#pickBar', 140);
    await until(m, () => !document.body.classList.contains('selecting') && document.getElementById('pickBar').hidden);
    check(t, stays, 'the bar swiped down 140 px closes and the selecting ends; 30 px, and it stays');
    await m.setInputFiles('#fileInput', [{ name: 'swiped.md', mimeType: 'text/markdown', buffer: Buffer.from('# S\n') }]);
    await until(m, () => !document.getElementById('gate').hidden && document.querySelector('#gate .upFile'));
    const card = await m.evaluate(() => { const r = document.querySelector('#gate .card').getBoundingClientRect(), b = document.querySelector('#gate button.main').getBoundingClientRect(); return [Math.round(innerHeight - r.bottom), Math.round(r.width), Math.round(b.width) > 300]; });
    await swipe('#gate .card', 140);
    await until(m, () => document.getElementById('gate').hidden);
    await m.waitForTimeout(400);
    check(t, card.join() === '0,390,true' && !existsSync(join(ws, 'inbox', 'swiped.md')), `the files dialog is a sheet at the foot with one wide button; swiped down it closes and nothing is added (${card})`);
    // Adding to a tag there is: the sheet is the one button.
    await m.evaluate(() => { for (const d of document.querySelectorAll('#tree details.nav-tags')) d.open = true; });
    await pressTag(m, 'alpha');
    await press('#tree .group-foot .qlink:nth-child(2)');
    await until(m, () => !document.getElementById('tagAsk').hidden);
    await m.evaluate(() => [...document.querySelectorAll('#tagAsk .qlink')].find((b) => /pick from the lists/.test(b.textContent)).click());
    await until(m, () => document.body.classList.contains('selecting') && /Tap what goes under #alpha/.test(document.getElementById('pickBar').textContent));
    const into = await m.evaluate(() => [...document.querySelectorAll('#pickBar button')].filter((x) => x.offsetWidth).map((x) => x.textContent + (x.disabled ? ' (off)' : '')));
    await m.evaluate(() => { for (const d of document.querySelectorAll('#tree details')) d.open = true; });
    await until(m, () => [...document.querySelectorAll('#tree .file[data-path="styled.html"]')].some((x) => x.offsetWidth));
    await press('#tree .file[data-path="styled.html"]');
    await until(m, () => /1 picked · under #alpha/.test(document.getElementById('pickBar').textContent));
    await press('#pickBar > button.main');
    const a2 = await waitTag('alpha', (g) => g.items.length === 4);
    check(t, into.join() === 'cancel,add to it (off)' && a2.items.some((it) => it.target === 'styled.html'), `adding to a tag: the sheet is “cancel” and “add to it”; a line tapped, then it, and it is under the tag (${into.join()})`);
    // A computer is as it was: a + on each line, the bar over the list.
    const p = await page(t);
    await open(p, 'styled.html');
    await p.evaluate(() => document.getElementById('groupBtn').click());
    await until(p, () => document.querySelector('#tree .pickBtn'));
    check(t, await p.evaluate(() => !document.body.classList.contains('selecting') && document.getElementById('pickBar').parentNode.id === 'side' && getComputedStyle(document.querySelector('#tree .pickBtn')).pointerEvents !== 'none'), 'on a computer picking is as it was: “+” on each line, the bar over the list');
  }],
  ['tag lines are there', async (t) => {
    // REVIEW.md 115 and 116. A book under a tag, in a folder or at the top, and files whose names have spaces, #, %, ( ) and an
    // accent written the other way round (as a Mac writes it), were drawn crossed out ("gone") and would not open from the tag.
    const dir = join(ws, 'Tagged & more');
    mkdirSync(dir, { recursive: true });
    cpSync(join(ws, 'cs-learning.epub'), join(dir, 'My Book (2nd ed) #1.epub'));
    writeFileSync(join(dir, 'café.md'), '# Cafe\n');   // the accent as one character
    writeFileSync(join(dir, '50% done #2 (draft).md'), '# Done\n');
    const enc = (x) => x.split('/').map(encodeURIComponent).join('/').replace(/\(/g, '%28').replace(/\)/g, '%29');
    const targets = ['cs-learning.epub', 'Tagged & more/My Book (2nd ed) #1.epub', 'Tagged & more/café.md'.normalize('NFD'), 'Tagged & more/50% done #2 (draft).md', 'linked-list.md'].map(enc);
    await api('/api/config', 'PUT', { tags: [{ tag: 'present', ts: 1, items: targets.map((target) => ({ label: decodeURIComponent(target), target })) }] });
    const p = await page(t);
    await open(p, 'tag:present/');
    await until(p, (n) => document.querySelectorAll('.pane.active .tagItems tbody tr').length === n && document.querySelector('#tree .file, #tree summary'), targets.length, 15000);
    await p.waitForTimeout(1500);   // the folder just made, listed
    const rows = () => p.evaluate(() => [...document.querySelectorAll('.pane.active .tagItems tbody tr')].map((r) => (r.classList.contains('gone') ? 'GONE ' : 'ok ') + decodeURIComponent(r.dataset.target)));
    let now = await rows();
    check(t, now.every((r) => r.startsWith('ok ')), `books, awkward names and an accent written the other way are not crossed out (${now.join(' | ')})`);
    // Pressed, the nested book opens (a page of it, in a tab of its own).
    await p.click('.pane.active .tagItems tbody tr[data-target^="Tagged"][data-target*="epub"] .nm');
    await until(p, () => /\.epub\//.test(document.querySelector('.pane.active .tab.active')?.title || ''), null, 15000);
    check(t, true, 'a book pressed under a tag opens');
    // The order of a tag's lines, and the up/down button.
    await open(p, 'tag:present/');
    await until(p, () => document.querySelector('.pane.active .sortDir'));
    const order = () => p.evaluate(() => [...document.querySelectorAll('.pane.active .tagItems tbody tr')].map((r) => decodeURIComponent(r.dataset.target)));
    const first = await order();
    await p.click('.pane.active .sortDir');
    await until(p, (f) => document.querySelector('.pane.active .tagItems tbody tr')?.dataset.target !== f, encodeURI(first[0]) && first[0].split('/').map(encodeURIComponent).join('/').replace(/\(/g, '%28').replace(/\)/g, '%29'));
    const turned = await order();
    check(t, JSON.stringify(turned) === JSON.stringify([...first].reverse()), `the up/down button turns the order round (${first.length} lines, latest first to oldest first)`);
    await p.selectOption('.pane.active .sortSel', 'name');
    await until(p, () => document.querySelector('.pane.active .sortDir')?.textContent === '↑');
    const named = await p.evaluate(() => [...document.querySelectorAll('.pane.active .tagItems tbody tr .nm')].map((e) => e.textContent.toLowerCase()));
    check(t, JSON.stringify(named) === JSON.stringify([...named].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))), `by name, A to Z, with ↑ on the button (${named.join(' | ')})`);
    await p.click('.pane.active .sortDir');
    await until(p, () => document.querySelector('.pane.active .sortDir')?.textContent === '↓');
    const reversed = await p.evaluate(() => [...document.querySelectorAll('.pane.active .tagItems tbody tr .nm')].map((e) => e.textContent.toLowerCase()));
    check(t, JSON.stringify(reversed) === JSON.stringify([...named].reverse()), 'and Z to A after the button, kept for this tag on this device');
    rmSync(dir, { recursive: true, force: true });
    await api('/api/config', 'PUT', { tags: [] });
  }],
  ['tags from files', async (t) => {
    // A markdown file's front matter (a clip exported from Focus Aid): not drawn; its tags are tags, found by "#name",
    // listed with the hub's own (one of the same name merged with it), carried by the notes on the file, and not the
    // reader's to take out or delete.
    const clipA = 'Focus Aid clips/desk/2026-04/q_a.md', clipB = 'Focus Aid clips/desk/2026-04/q_b.md';
    await api('/api/config', 'PUT', { tags: [{ tag: 'eigen', ts: 1, items: [{ label: 'Trip notes', target: 'trips/notes.md' }] }] });
    const listed = await api('/api/docs');
    check(t, JSON.stringify(listed.find((d) => d.path === clipA)?.tags) === '["linear-algebra","eigen"]' && JSON.stringify(listed.find((d) => d.path === clipB)?.tags) === '["eigen"]', 'the server lists the tags of each file\u2019s front matter');
    const p = await page(t);
    await open(p, clipA);
    await until(p, () => document.querySelector('.pane.active article h1')?.textContent === 'A clip about eigenvalues');
    const drawn = await p.evaluate(() => { const a = document.querySelector('.pane.active article'); return { text: a.textContent, rules: a.querySelectorAll('hr').length }; });
    check(t, !/tags:|id: q_a/.test(drawn.text) && !drawn.rules && /only stretches/.test(drawn.text), 'the front matter is not drawn; the clip\u2019s own words are');
    const marks = async () => p.evaluate(() => Object.fromEntries([...document.querySelectorAll('#tree .sect.group .tags .tag')].map((b) => [b.firstChild.textContent, b.querySelector('small')?.textContent.trim()])));
    await until(p, () => [...document.querySelectorAll('#tree .tag')].some((b) => b.textContent.startsWith('#linear-algebra')));
    const m = await marks();
    check(t, m['#linear-algebra'] === '1' && m['#eigen'] === '3', `the file list has #linear-algebra (1, from a file) and #eigen (3: the hub\u2019s item and the two files): ${JSON.stringify(m)}`);
    await p.evaluate(() => [...document.querySelectorAll('#tree .tag')].find((b) => b.textContent.startsWith('#linear-algebra')).click());
    await until(p, () => document.querySelector('#tree .sect.group .kids .file'));
    const kids = await p.evaluate(() => { const k = document.querySelector('#tree .sect.group .kids'); return { rows: k.querySelectorAll('.file.from-file').length, outs: [...k.querySelectorAll('.file button')].filter((b) => b.textContent === '\u00d7').length, foot: k.querySelector('.group-foot').textContent }; });
    check(t, kids.rows === 1 && kids.outs === 0 && /tagged so in the files themselves/.test(kids.foot) && !/delete tag/.test(kids.foot), `a tag only files give lists them with nothing to take out and no "delete tag": ${JSON.stringify(kids)}`);
    await p.evaluate(() => [...document.querySelectorAll('#tree .tag')].find((b) => b.textContent.startsWith('#eigen')).click());
    await until(p, () => document.querySelectorAll('#tree .sect.group .kids .file').length === 3);
    const eigen = await p.evaluate(() => { const k = document.querySelector('#tree .sect.group .kids'); return { files: k.querySelectorAll('.file.from-file').length, own: k.querySelectorAll('.file[data-tag]').length, fileTagged: k.querySelectorAll('.file.from-file[data-tag]').length, drop: /delete tag/.test(k.querySelector('.group-foot').textContent), add: /\+ add…/.test(k.querySelector('.group-foot').textContent) }; });
    check(t, eigen.files === 2 && eigen.own === 1 && !eigen.fileTagged && !eigen.drop && eigen.add, `a hub tag of the same name: its item and the two files (not marked to be taken out); its foot has "+ add…" and no "delete tag" (that is on its page): ${JSON.stringify(eigen)}`);
    // The tags' own pages: one only files give lists them with nothing to take out and only "add things…"; one of the hub's lists its item, then the files.
    await open(p, 'tag:linear-algebra/');
    await until(p, () => document.querySelector('.pane.active .tagItems tbody tr.from-file'));
    const only = await p.evaluate(() => { const a = document.querySelector('.pane.active article'); return { files: a.querySelectorAll('.tagItems tbody tr.from-file').length, removes: a.querySelectorAll('.untag').length, acts: [...a.querySelectorAll('.editFront button')].map((b) => b.textContent) }; });
    // "rename…" since 21 November 2026 (ORGANIZATION.md, step 2): a record that shows the file's own tag under the new name; still no "delete tag".
    check(t, only.files === 1 && !only.removes && only.acts[0] === 'add things…' && only.acts.slice(1).every((a) => /^(keep |auto-download|rename…$)/.test(a)) && !only.acts.includes('delete tag'), `#linear-algebra's page: the clip, no "remove…" or "delete tag", only "add things…" (keeping it on this device, auto-downloading it, renaming it): ${JSON.stringify(only)}`);
    await open(p, 'tag:eigen/');
    await until(p, () => document.querySelectorAll('.pane.active .tagItems tbody tr').length === 3);
    const both = await p.evaluate(() => { const a = document.querySelector('.pane.active article'); return { files: a.querySelectorAll('.tagItems tbody tr.from-file').length, removes: a.querySelectorAll('.untag').length, acts: [...a.querySelectorAll('.editFront button')].map((b) => b.textContent) }; });
    check(t, both.files === 2 && both.removes === 1 && both.acts.includes('delete tag'), `#eigen's page: its item with "remove…", then the two clips without: ${JSON.stringify(both)}`);
    await open(p, clipA);
    await p.fill('#find', '#eigen');
    await until(p, (paths) => paths.every((x) => document.querySelector(`#found .hit[data-path="${x}"]`)), [clipA, clipB, 'trips/notes.md']);
    check(t, true, '#eigen finds both clips and what was put under the hub\u2019s tag');
    await p.fill('#find', '');
    // A note on a clip carries the clip's tags.
    await api('/api/notes', 'POST', { doc: clipA, quote: 'only stretches', text: 'So a rotation has none (over the reals)?' });
    await until(p, () => /\(1\)/.test(document.getElementById('mNotes').textContent));   // the page has it (the notes file changed)
    await p.fill('#find', '#linear-algebra');
    await until(p, () => /1 highlight or note/.test(document.querySelector('#found .sub')?.textContent || ''));
    check(t, true, 'a note on the clip carries its tags');
    await p.fill('#find', '');
    await api('/api/config', 'PUT', { tags: [] });
  }],
  ['carry notes', async (t) => {
    // Notes on one version of a document, carried to another: the same words placed exactly, edited words placed where
    // they come closest with the old words kept, a deleted paragraph's note on its heading, a reply following its note,
    // the originals unchanged.
    const v1 = '# Caches\n\nA cache keeps the most recent entries and drops the oldest ones when it is full.\n\n## Lookup\n\nThe hash map finds an entry in constant time on average.\n\nLinked lists keep the order of use, newest at the front.\n';
    const v2 = '# Caches\n\nA cache holds the most recent entries and drops the oldest ones when it is full.\n\n## Lookup\n\nLinked lists keep the order of use, newest at the front.\n';
    await fetch(base + '/api/upload?path=' + encodeURIComponent('versions/cache-notes.md'), { method: 'POST', body: v1 });
    await fetch(base + '/api/upload?path=' + encodeURIComponent('versions/cache-notes v2.md'), { method: 'POST', body: v2 });
    const post = (b) => api('/api/notes', 'POST', { doc: 'versions/cache-notes.md', ...b });
    const same = await post({ quote: 'order of use', text: 'same words', heading: 'lookup', headingText: 'Lookup', type: 'important' });
    const edited = await post({ quote: 'cache keeps the most recent entries', text: 'edited words', heading: 'caches', headingText: 'Caches' });
    const gone = await post({ quote: 'finds an entry in constant time', text: 'paragraph gone', heading: 'lookup', headingText: 'Lookup' });
    await post({ text: 'a reply', replyTo: same.id });
    const before = JSON.stringify((await api('/api/notes')).filter((n) => n.doc === 'versions/cache-notes.md'));
    const p = await page(t);
    await open(p, 'versions/cache-notes v2.md');
    await until(p, () => document.querySelector('#notes .carryOffer'));
    check(t, await p.evaluate(() => /4 notes on another version \(cache-notes\.md\)/.test(document.querySelector('#notes .carryOffer').textContent)), 'the notes panel offers the four notes of the other version');
    await p.evaluate(() => [...document.querySelectorAll('#notes .carryOffer button')].find((b) => b.textContent === 'show them here').click());
    await until(p, () => document.querySelectorAll('#notes .carryPreview .note.preview').length === 4);
    const says = await p.evaluate(() => [...document.querySelectorAll('#notes .carryPreview .meta')].map((m) => m.textContent).join(' | '));
    check(t, /at the same words/.test(says) && /where the words come closest|by nearby words/.test(says) && /on its heading/.test(says) && /with the note it answers/.test(says) && !/not found/.test(says), 'shown here first, each with where it would go: ' + says);
    await p.evaluate(() => [...document.querySelectorAll('#notes .carryOffer button')].find((b) => b.textContent === 'carry them here').click());
    await until(p, () => /Carried from cache-notes\.md/.test(document.querySelector('#notes .carryBox')?.textContent || ''));
    const all = await api('/api/notes'), copies = all.filter((n) => n.doc === 'versions/cache-notes v2.md' && n.from);
    const of = (id) => copies.find((n) => n.from.id === id);
    check(t, copies.length === 4, 'four copies on the other version');
    check(t, of(same.id)?.placed === 'exact' && of(same.id).quote === 'order of use' && of(same.id).type === 'important' && of(same.id).ts === same.ts && of(same.id).text === 'same words', 'the same words: exact, with its type, time and text');
    check(t, ['fuzzy', 'nearby'].includes(of(edited.id)?.placed) && of(edited.id).quote === 'cache holds the most recent entries' && of(edited.id).quoteFrom === 'cache keeps the most recent entries', `edited words: placed where they come closest (${of(edited.id)?.placed}), the old words kept`);
    check(t, of(gone.id)?.placed === 'heading' && of(gone.id).heading === 'lookup', 'a paragraph gone: on its heading');
    check(t, copies.some((n) => n.text === 'a reply' && n.replyTo === of(same.id).id), 'the reply follows its note');
    check(t, JSON.stringify(all.filter((n) => n.doc === 'versions/cache-notes.md')) === before, 'the originals are byte for byte as they were');
    await until(p, () => document.querySelector('#notes .carriedFrom.fresh'));
    check(t, await p.evaluate(() => !document.querySelector('#notes .carryOffer') && [...document.querySelectorAll('#notes .carriedFrom')].length === 4), 'no more offer; each copy says where it came from, how it was placed where not exactly');
    await until(p, () => document.querySelector('.pane.active mark[data-note]'));
    check(t, true, 'the copies are highlighted on the page');
  }],
  ['gallery order', async (t) => {
    // A file of saved links shown as a gallery: one labelled "Order" menu (as in the file either way round, by name either
    // way, by kind either way, shuffled), remembered by the reader for the next gallery.
    const saved = JSON.stringify([{ title: 'Bravo', thumbnailUrl: 'https://img.example/b.jpg' }, { title: 'alpha', thumbnailUrl: 'https://img.example/a.jpg' }, { title: 'Charlie', thumbnailUrl: 'https://img.example/c.jpg' }]);
    await fetch(base + '/api/upload?path=' + encodeURIComponent('saved/order.json'), { method: 'POST', body: saved });
    const p = await page(t);
    await open(p, 'saved/order.json');
    await until(p, () => [...document.querySelectorAll('.pane.active button')].some((b) => b.textContent.startsWith('Show the pictures and media')));
    await p.evaluate(() => [...document.querySelectorAll('.pane.active button')].find((b) => b.textContent.startsWith('Show the pictures and media')).click());
    const frame = p.frameLocator('iframe.cards');
    await frame.locator('#orderSel').waitFor();
    const names = () => frame.locator('#grid .card a[title]').evaluateAll((as) => as.map((a) => a.title));
    check(t, (await frame.locator('label.order').textContent()).startsWith('Order') && (await frame.locator('#orderSel').inputValue()) === 'file' && (await frame.locator('#orderSel option').count()) === 7, 'a labelled Order menu, as in the file to begin with, seven choices');
    check(t, JSON.stringify(await names()) === '["Bravo","alpha","Charlie"]', 'as in the file');
    await frame.locator('#orderSel').selectOption('name');
    await until(p, () => true);
    for (let i = 0; i < 30 && JSON.stringify(await names()) !== '["alpha","Bravo","Charlie"]'; i++) await p.waitForTimeout(100);
    check(t, JSON.stringify(await names()) === '["alpha","Bravo","Charlie"]', 'Name, A to Z (case aside)');
    await frame.locator('#orderSel').selectOption('name-desc');
    for (let i = 0; i < 30 && JSON.stringify(await names()) !== '["Charlie","Bravo","alpha"]'; i++) await p.waitForTimeout(100);
    check(t, JSON.stringify(await names()) === '["Charlie","Bravo","alpha"]', 'Name, Z to A');
    await until(p, () => JSON.parse(localStorage.getItem(Object.keys(localStorage).find((k) => k.startsWith('layout:'))) || '{}').cardsOrder === 'name-desc');
    check(t, true, 'the reader remembers it');
    await frame.locator('#orderSel').selectOption('file-rev');
    await until(p, () => /[?&]rev=1/.test(document.querySelector('iframe.cards')?.src || ''));
    await frame.locator('#orderSel').waitFor();
    for (let i = 0; i < 30 && JSON.stringify(await names()) !== '["Charlie","alpha","Bravo"]'; i++) await p.waitForTimeout(100);
    check(t, JSON.stringify(await names()) === '["Charlie","alpha","Bravo"]' && (await frame.locator('#orderSel').inputValue()) === 'file-rev', 'as in the file, last first: the gallery loaded again, turned round');
    await frame.locator('#orderSel').selectOption('name');
    await until(p, () => /[?&]rev=0/.test(document.querySelector('iframe.cards')?.src || '') && /order=name/.test(document.querySelector('iframe.cards')?.src || ''));
    await frame.locator('#orderSel').waitFor();
    for (let i = 0; i < 30 && JSON.stringify(await names()) !== '["alpha","Bravo","Charlie"]'; i++) await p.waitForTimeout(100);
    check(t, (await frame.locator('#orderSel').inputValue()) === 'name' && JSON.stringify(await names()) === '["alpha","Bravo","Charlie"]', 'back from last first to a name order: loaded again, by name');
  }],
  ['your colour\'s switches from the hub', async (t) => {
    // Pop and glow (24 November 2026, REVIEW.md 189): a device that has set neither takes them from the hub's look; one
    // that set a switch by hand keeps its own, whatever the hub's look says after.
    const cfg = await api('/api/config');
    await api('/api/config', 'PUT', { look: { ...(cfg.look || {}), theme: 'custom', own: 'ffd6a5', ownFx: 'pop-glow-h210-rabc12' } });
    const p = await page(t);
    await open(p, 'FRONTPAGE.md');
    await until(p, () => document.getElementById('ownPop').getAttribute('aria-pressed') === 'true');
    const took = await p.evaluate(() => [document.getElementById('ownPop').getAttribute('aria-pressed'), document.getElementById('ownGlow').getAttribute('aria-pressed')]);
    await until(p, () => document.getElementById('ownRing').getAttribute('aria-valuenow') === '210');
    const hue = await p.evaluate(() => document.getElementById('ownRing').getAttribute('aria-valuetext'));
    check(t, took.join() === 'true,true' && hue === '210 degrees', `a device that has set neither takes both from the hub, and the accent's hue picked on another (${took.join()}, ${hue})`);
    await p.waitForTimeout(1500);
    check(t, (await api('/api/config')).look.ownFx === 'pop-glow-h210-rabc12', 'the look as it was taken is what is sent back');
    const cloth = await p.evaluate(() => [document.getElementById('drape')?.dataset.seed, document.getElementById('ownKeepCloth').getAttribute('aria-pressed')]);
    check(t, cloth[0] === String(parseInt('abc12', 36)) && cloth[1] === 'true', `the ripple kept on another device is the cloth here (${cloth.join()})`);
    await p.evaluate(() => document.getElementById('ownGlow').click());   // set by hand: off
    await p.waitForTimeout(1500);   // the look is sent after a pause
    await api('/api/config', 'PUT', { look: { ...(await api('/api/config')).look, ownFx: 'pop-glow-h30' } });   // another device's, after
    await open(p, 'FRONTPAGE.md');
    await p.waitForTimeout(800);
    const kept = await p.evaluate(() => [document.getElementById('ownPop').getAttribute('aria-pressed'), document.getElementById('ownGlow').getAttribute('aria-pressed')]);
    const keptHue = await p.evaluate(() => document.getElementById('ownRing').getAttribute('aria-valuenow'));
    check(t, kept.join() === 'true,false' && keptHue === '210', `a switch set by hand is kept over the hub's look after a reload, and the other and the hue as they were taken (${kept.join()}, ${keptHue})`);
    await api('/api/config', 'PUT', { look: cfg.look || {} });
  }],
  ['a file updated', async (t) => {
    // "Update from this device…" in a single file's menu (24 November 2026, asked: "like we could folders"): the file
    // chosen is sent beside the one on the hub as its newer version, never over it; the same bytes again send nothing.
    await fetch(base + '/api/upload?path=' + encodeURIComponent('updates/plan.md'), { method: 'POST', body: '# Plan\n\nThe first.\n' });
    const p = await page(t);
    await p.addInitScript(() => { delete window.showOpenFilePicker; });   // the chooser every browser has (Safari's)
    await open(p, 'updates/plan.md');
    await until(p, () => document.querySelector('.pane .tab.active'));
    const menuLine = async (label) => {
      const tab = p.locator('.pane .tab.active').first(), box = await tab.boundingBox();
      await p.mouse.move(box.x + 8, box.y + box.height / 2);
      await until(p, () => !document.getElementById('itemDots').hidden);
      await p.locator('#itemDots').click();
      await until(p, () => !document.getElementById('itemMenu').hidden);
      const lines = await p.evaluate(() => [...document.querySelectorAll('#itemMenu button')].map((b) => b.textContent));
      const [chooser] = await Promise.all([p.waitForEvent('filechooser'), p.evaluate((l) => [...document.querySelectorAll('#itemMenu button')].find((b) => b.textContent === l).click(), label)]);
      return { lines, chooser };
    };
    const first = await menuLine('Update from this device…');
    check(t, first.lines.includes('Update from this device…'), `a file's menu has "Update from this device…" (${first.lines.join(' | ')})`);
    await first.chooser.setFiles([{ name: 'plan.md', mimeType: 'text/markdown', buffer: Buffer.from('# Plan\n\nThe second.\n') }]);
    await until(p, () => /newer version/.test(document.querySelector('#gate')?.textContent || ''), undefined, 10000);
    const files = (await api('/api/files?path=updates')).map((f) => f.path).sort();
    const cfg = await api('/api/config');
    const pair = (cfg.alike?.same || []).some((s) => s.includes('updates/plan.md') && s.includes('updates/plan 2.md'));
    check(t, files.join() === 'updates/plan 2.md,updates/plan.md' && pair, `sent beside it as "plan 2.md", the old one kept, the two versions of one document (${files.join(', ')}; joined: ${pair})`);
    const plan = await fetch(base + '/raw/updates/plan.md').then((r) => r.text());
    check(t, plan.includes('The first.'), '  the file on the hub was not written over');
    await p.click('#gate button.main');
    const again = await menuLine('Update from this device…');
    await again.chooser.setFiles([{ name: 'plan.md', mimeType: 'text/markdown', buffer: Buffer.from('# Plan\n\nThe second.\n') }]);
    await until(p, () => /nothing was sent/.test(document.querySelector('#gate')?.textContent || ''), undefined, 10000);
    const files2 = (await api('/api/files?path=updates')).map((f) => f.path);
    check(t, files2.length === 2, `the same bytes again: the hub has them already, nothing sent (${await p.evaluate(() => document.querySelector('#gate p').textContent)})`);
  }],
  ['phone bar', async (t) => {
    // One bar on a phone: no tab bar; on a document it is at the foot, lower, inside the note box after the quick row
    // and over the idle line (2 December 2026, asked: seatLow), every button 32 px or more; the top of the screen is the
    // document's. Back, the title opening the contents, and ⋯ with the tabs and what can be done with the document.
    const p = await page(t, PHONE);
    await open(p, 'discrete-math/sources/1-functions-and-proofs.md');
    await until(p, () => document.querySelector('.pane.active article h1'));
    const m = await p.evaluate(() => {
      const bar = document.getElementById('mobileBar'), tabs = document.querySelector('.pane.active .tabs'), r = bar.getBoundingClientRect();
      const input = document.getElementById('input').getBoundingClientRect(), row = document.getElementById('quickRow');
      const small = [...bar.querySelectorAll('button')].filter((b) => b.offsetParent && b.id !== 'mHead').map((b) => [b.id, Math.round(b.getBoundingClientRect().width), Math.round(b.getBoundingClientRect().height)]).filter(([, w, h]) => w < 32 || h < 32);
      return { height: Math.round(r.height), top: Math.round(r.top), bottom: Math.round(r.bottom), input: Math.round(input.top), inBox: bar.parentElement === document.querySelector('#composer .inner'), afterRow: bar.previousElementSibling === row, work: Math.round(document.getElementById('work').getBoundingClientRect().top), tabs: tabs ? getComputedStyle(tabs).display : 'none', small };
    });
    check(t, m.tabs === 'none' && m.height <= 44 && !m.small.length && m.inBox && m.afterRow && m.bottom <= m.input + 1 && m.top > 400 && m.work <= 1, `one bar at the foot, ${m.height} px tall, over the note box's line and under the quick row, the page from the screen's top; no tab bar, no button under 32 px (${JSON.stringify(m)})`);
    await p.tap('#mHead');
    await until(p, () => !document.getElementById('dial').hidden);
    check(t, true, 'the title opens the contents');
    await p.evaluate(() => document.getElementById('dial').hidden || document.getElementById('tocBtn').click());
    await open(p, 'discrete-math/lessons/4-relations.md');
    await until(p, () => !document.getElementById('mBack').disabled);
    await p.tap('#mMore');
    await until(p, () => !document.getElementById('itemMenu').hidden);
    const lines = await p.evaluate(() => [...document.querySelectorAll('#itemMenu button')].map((b) => b.textContent));
    check(t, lines.includes('Find in this page') && lines.includes('Close this tab') && lines.includes('Open another page in a new tab') && lines.includes('Keep on this device') && lines.includes('Add to a collection…') && lines.some((l) => l.startsWith('Up to')), 'the page menu: ' + lines.join(' · '));
    await p.evaluate(() => [...document.querySelectorAll('#itemMenu button')].find((b) => b.textContent === 'Keep on this device').click());
    await until(p, () => /kept|copy is on this device/i.test(document.querySelector('.pane.active .tab.active .keepB')?.title || '') || document.querySelector('.pane.active .tab.active .keepB.kept'));
    check(t, true, 'keep on this device from ⋯ keeps it');
    await p.tap('#mBack');
    await until(p, () => new URLSearchParams(location.search).get('doc') === 'discrete-math/sources/1-functions-and-proofs.md');
    check(t, true, 'back goes back');
    await p.locator('#mBack').click({ button: 'right' });
    await p.locator('.recent').waitFor();
    const recent = await p.evaluate(() => {
      const menu = document.querySelector('.recent').getBoundingClientRect(), back = document.getElementById('mBack').getBoundingClientRect();
      return menu.top >= 0 && menu.height > 0 && menu.bottom <= back.top;
    });
    check(t, recent, 'Recent opens above the bottom navigation bar');
    await p.keyboard.press('Escape');
    for (const [path, rendered] of [
      ['FRONTPAGE.md', '.library'],
      ['trips/', '.md'],
      ['shelf/find/pages.pdf', '.pdfpages'],
      ['media/quiet.wav', '.player.inPage'],
      ['app:chordbook', 'iframe.hubApp'],
    ]) {
      await open(p, path);
      await p.locator('.pane.active ' + rendered).first().waitFor();
      const placed = await p.evaluate(() => {
        const bar = document.getElementById('mobileBar'), rect = bar.getBoundingClientRect(), work = document.getElementById('work').getBoundingClientRect();
        return rect.height > 0 && rect.top > innerHeight / 2 && rect.bottom <= innerHeight && work.top <= 1;
      });
      check(t, placed, `${path}: navigation is at the foot of the page`);
    }
    await p.tap('#mMore');
    const fits = await p.evaluate(() => {
      const b = document.getElementById('mMore').getBoundingClientRect(), m = document.getElementById('itemMenu').getBoundingClientRect();
      return m.height > 0 && m.top >= 0 && m.bottom <= b.top;
    });
    check(t, fits, 'the app page menu opens above the bottom controls');
    await p.getByRole('menuitem', { name: 'Settings…' }).tap();
    await p.locator('#settings').waitFor();
    check(t, true, 'Settings opens directly from an app’s page menu');
    // Every open tab in one strip that slides, with how many in a small mark (2 December 2026, asked; paintMTabs).
    await open(p, 'discrete-math/lessons/4-relations.md');
    await until(p, () => document.querySelector('.pane.active article h1'));
    await p.waitForTimeout(400);   // the layout kept
    await p.evaluate(async () => {   // three tabs open in the pane, the lesson in front
      const { store } = await import('/local.js'), key = 'layout:' + store.get('hub:config')?.root, l = store.get(key);
      l.panes[0].tabs = ['FRONTPAGE.md', 'discrete-math/sources/1-functions-and-proofs.md', 'discrete-math/lessons/4-relations.md'];
      l.panes[0].active = 'discrete-math/lessons/4-relations.md';
      store.set(key, l);
    });
    await p.goto(base + '/');
    await until(p, () => document.querySelector('.pane.active article h1') && document.querySelectorAll('#mTabs .mTab').length > 1);
    await p.waitForTimeout(200);   // the strip slid to the tab in front
    const strip = await p.evaluate(() => {
      const box = document.getElementById('mTabs'), tabs = [...box.querySelectorAll('.mTab')], n = document.getElementById('mTabN');
      const rail = box.querySelector('.mTabsRail'), cur = box.querySelector('.mTab.cur'), r = rail.getBoundingClientRect(), c = cur?.getBoundingClientRect();
      return { shown: !box.hidden && box.getBoundingClientRect().width > 0, tabs: tabs.length, open: document.querySelectorAll('.pane.active .tabs .tab').length, n: n.textContent,
        rail: [Math.round(r.left), Math.round(r.right), rail.scrollLeft, rail.scrollWidth], c: c && [Math.round(c.left), Math.round(c.right)], cur: cur?.textContent, inSight: !!c && c.left >= r.left - 1 && (c.right <= r.right + 1 || c.width >= r.width), title: getComputedStyle(document.getElementById('mTitle')).display };
    });
    check(t, strip.shown && strip.tabs >= 2 && strip.tabs === strip.open && strip.n === String(strip.tabs) && strip.inSight && strip.title === 'none', `every open tab in one strip, the one in front in sight, the count beside it (${JSON.stringify(strip)})`);
    const other = await p.evaluate(() => document.querySelector('#mTabs .mTab:not(.cur)').dataset.tab);
    await p.locator(`#mTabs .mTab[data-tab="${other}"]`).tap();
    await until(p, (w) => document.querySelector('#mTabs .mTab.cur')?.dataset.tab === w, other);
    check(t, true, 'a tab pressed in the strip comes in front');
    await p.tap('#mTabN');
    await until(p, () => !document.getElementById('itemMenu').hidden);
    const listed = await p.evaluate(() => document.querySelectorAll('#itemMenu button').length);
    check(t, listed === strip.tabs, `the count lists every open tab (${listed})`);
    await p.keyboard.press('Escape');
    if (process.env.HUB_TEST_SHOTS) await p.screenshot({ path: process.env.HUB_TEST_SHOTS + '/phone-tab-strip.png' });

  }],
  ['annotating on a phone', async (t) => {
    // The note box on a touch screen names no keys; the words a note is written on stay above the note box while it is
    // open; the count of notes beside a paragraph stays inside the screen.
    const p = await page(t, PHONE);
    await open(p, 'discrete-math/sources/1-functions-and-proofs.md');
    await until(p, () => document.querySelectorAll('.pane.active article p').length > 10);
    // Words in a paragraph scrolled to the foot of the screen, under where the note box will open.
    const picked = await p.evaluate(() => {
      const sc = document.querySelector('.pane.active .scroller'), paras = [...document.querySelectorAll('.pane.active article p')].filter((e) => e.firstChild?.nodeType === 3 && e.firstChild.data.trim().split(/\s+/).length > 6);
      const para = paras[6], t0 = para.firstChild, words = t0.data.match(/^\s*\S+\s+\S+\s+\S+/)[0];
      sc.scrollTop += para.getBoundingClientRect().top - (innerHeight - 70);
      const r = document.createRange(); r.setStart(t0, words.search(/\S/)); r.setEnd(t0, words.length);
      getSelection().removeAllRanges(); getSelection().addRange(r); document.dispatchEvent(new Event('selectionchange'));
      return r.toString().replace(/\s+/g, ' ').trim();
    });
    await until(p, (w) => (document.getElementById('context')?.textContent || '').includes(w), picked);
    check(t, await p.evaluate(() => !/Ctrl|⌘|Enter/.test(document.getElementById('input').placeholder) && /these words/.test(document.getElementById('input').placeholder)), 'the note box names no keys on a touch screen: ' + await p.evaluate(() => document.getElementById('input').placeholder));
    await p.evaluate(() => document.getElementById('input').focus());
    await p.waitForTimeout(500);
    const at = await p.evaluate((w) => { const para = [...document.querySelectorAll('.pane.active article p')].find((e) => e.textContent.replace(/\s+/g, ' ').trim().startsWith(w)), r = para?.getBoundingClientRect(), top = document.getElementById('composer').getBoundingClientRect().top; return { words: r ? Math.round(r.top + 24) : null, box: Math.round(top) }; }, picked);
    check(t, at.words != null && at.words < at.box && at.words > 60, `the words written on stay in sight above the note box (${JSON.stringify(at)})`);
    // A note saved: its count beside the paragraph is inside the screen.
    await p.fill('#input', 'a note on a phone');
    await p.evaluate(() => document.getElementById('send')?.click() ?? document.getElementById('composer').requestSubmit());
    await until(p, () => document.querySelector('.pane.active .md [data-notes]'));
    const edge = await p.evaluate(() => { const e = document.querySelector('.pane.active .md [data-notes]'), cs = getComputedStyle(e, '::after'); return Math.round(e.getBoundingClientRect().right - parseFloat(cs.right)); });
    check(t, edge <= await p.evaluate(() => innerWidth) - 2, `the count beside the paragraph ends inside the screen (${edge} px)`);
  }],
  // The console (Devbox, klyle-11/devbox; showConsole in app.js): a line of the Code section (or of its own, with the
  // kinds not listed), its page a tab, an entry run on this device with what an earlier one defined, listed beside it,
  // and nothing of the reader's storage in the runner's reach; the runner sent with eval and nothing else.
  ['console', async (t) => {
    const p = await page(t);
    await p.goto(base + '/');
    await until(p, () => document.querySelector('#tree summary'));
    // (Opened until it stays open: the list may be drawn again as the reader starts, with the section closed.)
    await until(p, () => {
      const shown = (s) => [...document.querySelectorAll(s)].find((x) => x.offsetParent);
      if (shown('#tree summary[data-path="devbox:console"]')) return true;
      const code = shown('#tree summary[data-name="Apps"]');   // among the apps since 24 November 2026 (the heading "Code" gone)
      if (code && !code.parentElement.open) code.click();
      return false;
    }).then(() => check(t, true, 'the list has the console, among the Apps'), () => check(t, false, 'the list has the console, among the Apps'));
    // Pressed until it opens: a press on a line the list then draws again (the reader is still starting) is lost.
    await until(p, () => {
      if (document.querySelector('.devboxHost .db-area')) return true;
      const now = Date.now();
      const shown = (q) => [...document.querySelectorAll(q)].find((x) => x.offsetParent), line = shown('#tree summary[data-path="devbox:console"]');
      // The list drawn again with the Code section closed takes the line away (seen 13 November 2026: after 15 s the
      // page had no console line at all, `line: []` in what the failure says): the section is opened again, as above.
      if (!line) { const code = shown('#tree summary[data-name="Apps"]'); if (code && !code.parentElement.open) code.click(); return false; }
      if (now - (window.__consolePressed || 0) > 1500) { window.__consolePressed = now; line.click(); }
      return false;
    }, null, 15000).catch(async (e) => {
      // What the page shows instead (seen on CI 1 November 2026, two runs in four, not reproduced elsewhere): said, then failed.
      const seen = await p.evaluate(async () => ({ tab: document.querySelector('.pane.active .tab.active')?.textContent, body: document.querySelector('.pane.active')?.innerText.slice(0, 300),
        dbg: { gate: document.getElementById('gate')?.hidden, body: document.body.className, line: [...document.querySelectorAll('#tree summary[data-path="devbox:console"]')].map((x) => [!!x.offsetParent, x.className, typeof x.onclick]), tabs: [...document.querySelectorAll('.tab')].map((x) => x.textContent), search: location.search, pick: document.getElementById('pickBar')?.hidden }, manifest: await fetch('/vendor/devbox/manifest.json').then((r) => r.status + ' ' + r.statusText, (x) => String(x)), sheets: [...document.querySelectorAll('link[rel="stylesheet"]')].map((l) => l.href) })).catch((x) => String(x));
      throw new Error(e.message + ' — the page: ' + JSON.stringify(seen));
    });
    check(t, /Console/.test(await p.evaluate(() => document.querySelector('.pane.active .tab.active')?.textContent || '')), 'it opens in a tab of its own');
    const enter = async (code) => { await p.fill('.devboxHost .db-area', code); await p.press('.devboxHost .db-area', 'Enter'); };
    await enter('const sq = (v) => v * v');
    await enter('[sq(7), typeof indexedDB, typeof caches, typeof fetch]');
    await until(p, () => /49/.test([...document.querySelectorAll('.devboxHost .db-result')].pop()?.textContent || ''), null, 15000);
    const got = await p.evaluate(() => [...document.querySelectorAll('.devboxHost .db-result')].pop().textContent);
    check(t, got.includes("[49, 'undefined', 'undefined', 'undefined']"), `an entry runs with what the one before defined, and nothing of the reader's storage or the network is in reach (${got})`);
    check(t, await p.evaluate(() => [...document.querySelectorAll('.devboxHost .db-var .db-name')].some((n) => n.textContent === 'sq')), 'what was defined is listed beside it');
    const version = (await api('/vendor/devbox/manifest.json')).version;
    const runner = await fetch(`${base}/vendor/devbox/${version}/runner.js`);
    check(t, runner.headers.get('content-security-policy') === "default-src 'none'; script-src 'unsafe-eval'", 'its runner is sent with eval and nothing else: ' + runner.headers.get('content-security-policy'));
  }],
  // Pictures written into a markdown document as data: addresses (a transcript saved by page capture: a video's frames,
  // 15 MB of them, which froze the reader on a phone): lifted out of the text before it is drawn (js/pictures.js), each
  // given its room, and only those near the screen drawn (heldPictures in app.js). On a phone's screen.
  ['pictures written into a document', async (t) => {
    // A picture of 64 by 36 as a BMP (bytes Node can write and every browser draws), a colour of its own each.
    const bmp = (k) => { const b = Buffer.alloc(54 + 64 * 36 * 3, (k * 37) & 255); b.write('BM', 0, 'latin1'); b.writeUInt32LE(b.length, 2); b.writeUInt32LE(0, 6); b.writeUInt32LE(54, 10); b.writeUInt32LE(40, 14); b.writeInt32LE(64, 18); b.writeInt32LE(36, 22); b.writeUInt16LE(1, 26); b.writeUInt16LE(24, 28); b.fill(0, 30, 54); return b.toString('base64'); };
    const N = 12, words = Array.from({ length: 30 }, (_, k) => `Paragraph ${k + 1} of what was said, long enough to be a line or two on a phone.`).join('\n\n');
    mkdirSync(join(ws, 'transcript'), { recursive: true });
    writeFileSync(join(ws, 'transcript', 'lecture.md'), '# A lecture\n\n' + Array.from({ length: N }, (_, i) => `## Part ${i + 1}\n\n![The video at ${i}:00][frame-${i + 1}]\n\n${words}`).join('\n\n---\n\n') +
      '\n\n' + Array.from({ length: N }, (_, i) => `[frame-${i + 1}]: data:image/bmp;base64,${bmp(i + 1)}`).join('\n') + '\n');
    const p = await page(t, PHONE);
    await open(p, 'transcript/lecture.md');
    await until(p, () => { const m = document.querySelector('article.md img.held'); return m && m.naturalWidth === 64 && !m.classList.contains('away'); });
    const look = () => p.evaluate(() => {
      const imgs = [...document.querySelectorAll('article.md img')], sc = document.querySelector('.scroller');
      return { n: imgs.length, held: imgs.filter((m) => m.classList.contains('held')).length, shown: imgs.map((m) => (m.classList.contains('away') ? '-' : m.src.startsWith('blob:') && m.naturalWidth === 64 ? 'x' : '?')).join(''),
        blank: imgs.filter((m) => m.classList.contains('away')).every((m) => m.src.startsWith('data:image/svg+xml,')), sizes: [...new Set(imgs.map((m) => m.getBoundingClientRect().width + 'x' + m.getBoundingClientRect().height))].join(),
        text: document.querySelector('article.md').innerHTML.includes('base64'), high: sc.scrollHeight, heads: document.querySelectorAll('article.md h2').length };
    });
    const top = await look();
    check(t, top.n === N && top.held === N && top.heads === N, `the document is drawn whole: ${N} pictures and ${N} headings (${top.n}, ${top.held} held, ${top.heads})`);
    check(t, !top.text, 'none of the pictures\' base64 is in the page');
    check(t, /^x+-+$/.test(top.shown) && top.shown.endsWith('------') && top.blank, `only the pictures near the screen are drawn, the rest blank ones (${top.shown})`);
    check(t, top.sizes === '64x36', `each has its room, drawn or not (${top.sizes})`);
    await p.evaluate(() => [...document.querySelectorAll('article.md img')].pop().scrollIntoView());
    await until(p, () => { const imgs = [...document.querySelectorAll('article.md img')], last = imgs[imgs.length - 1]; return last.naturalWidth === 64 && !last.classList.contains('away') && imgs[0].classList.contains('away'); });
    const end = await look();
    check(t, /^-+x+$/.test(end.shown) && end.shown.startsWith('------') && end.blank, `scrolled to the last one: it is drawn and the first let go (${end.shown})`);
    check(t, end.high === top.high && end.sizes === '64x36', `the page is as long as it was (${top.high}, ${end.high})`);
    // Another document in the pane, and back: drawn afresh, at the place left.
    await open(p, 'attack.md');
    await open(p, 'transcript/lecture.md');
    await until(p, () => [...document.querySelectorAll('article.md img.held')].some((m) => !m.classList.contains('away') && m.naturalWidth === 64));
    check(t, (await look()).held === N, 'opened again, it is drawn again');
  }],
  ['after organize', async (t) => {
    // MIGRATION-READINESS.md, G2: a migration through Organize's own dialog, then every kind of page, counted before
    // and after. Last of the suite, since it makes a tag of every top folder of the scratch workspace. The workspace
    // is the suite's (folders three deep, a book's sample, PDFs, an album and loose sound, pictures, HTML pages, clips
    // with tags in their front matter, a folder with a front page), with a locked folder, an old collection inside
    // another, a tag to rename and made-up notes (a highlight, a timestamp on a track, a link to another note) added.
    const put = (f, body) => fetch(base + '/api/upload?path=' + encodeURIComponent(f), { method: 'POST', body });
    for (const [f, text] of [['Vault2/FRONTPAGE.md', '# Vault two\n\nThe locked front.\n'], ['Vault2/inner/hidden.md', '# Hidden\n\nKept from other devices.\n'], ['Fronted/FRONTPAGE.md', '# Fronted\n\nThis folder’s own front page.\n'], ['Fronted/deep/er/leaf.md', '# Leaf\n\nThree folders down.\n']]) await put(f, text);
    const salt = Buffer.from('saltsaltsaltsalt').toString('base64'), hash = pbkdf2Sync('open sesame', Buffer.from(salt, 'base64'), 100000, 32, 'sha256').toString('base64');
    let c = await api('/api/config');
    await api('/api/config', 'PUT', { base: c.rev, locks: { ...(c.locks || {}), Vault2: { salt, hash } },
      tags: [...(c.tags || []).filter((g) => g.tag !== 'aftertag'), { tag: 'aftertag', ts: 1, items: [{ label: 'top', target: 'shelf/top.md', ts: 1 }] }],
      collections: [...(c.collections || []).filter((x) => !/^after/.test(x.id)), { id: 'afterout', name: 'After outer', ts: 1, items: [{ target: 'attack.md', ts: 1 }] }, { id: 'afterin', name: 'After inner', parent: 'afterout', ts: 1, items: [{ target: 'shelf/top.md', ts: 1 }] }] });
    const n1 = await api('/api/notes', 'POST', { doc: 'shelf/top.md', quote: 'Some text to read', text: 'A made-up note on the top' });
    await api('/api/notes', 'POST', { doc: 'media/quiet.wav', media: { t: 3, stamp: true }, text: 'a named moment' });
    await api('/api/notes', 'POST', { doc: 'shelf/notes-a/one.md', quote: 'Some text', text: `see [the top](ann:${n1.id})` });
    const notesBy = async () => { const by = {}; for (const n of await api('/api/notes')) by[n.doc] = (by[n.doc] || 0) + 1; return by; };
    const notesWas = await notesBy(), docsWas = (await api('/api/docs')).map((d) => d.path).sort();
    const p = await page(t);
    const KINDS = ['book', 'document', 'music', 'recording', 'picture', 'video', 'clip', 'web', 'code'];
    const kinds = async () => {
      const out = {};
      for (const k of KINDS) {
        await open(p, `kind:${k}/`);
        await until(p, () => document.querySelector('.pane.active article .kindSays, .pane.active article p.sub'));
        out[k] = await p.evaluate(() => { const s = document.querySelector('.pane.active article .kindSays'); return s ? Number(/^([\d,]+)/.exec(s.textContent)?.[1].replace(/,/g, '')) : 0; });
      }
      return out;
    };
    // The hub's sets of the same bytes fold copies into one thing on a Kind's page (step 8b), and reach a new device a
    // moment after its list: counted before they came, the pictures were 9, and 5 after (the joint merge, 24 November
    // 2026). So the hub's pass is waited for, then this device's having its sets, before anything is counted.
    // (The pass is paused for the check, so the sets stay as counted; let go on again once the Kinds are counted after.)
    for (let i = 0; i < 150; i++) { const ix = await api('/api/index').catch(() => null); if (!ix || (ix.busy === false && ix.files > 0 && ix.known === ix.files)) break; await new Promise((r) => setTimeout(r, 200)); }
    await api('/api/index', 'POST', { pause: true }).catch(() => {});
    const sameNow = ((await api('/api/same').catch(() => null))?.sets || []).filter((x) => Array.isArray(x) && x.length > 1).length;
    await open(p, 'attack.md');
    await until(p, async (n) => { const { store } = await import('/local.js'); const had = store.get('copies:' + store.get('hub:config')?.root); return (Array.isArray(had) ? had.length : 0) === n; }, sameNow, 30000).catch(() => {});
    const kindsWas = await kinds();
    check(t, Object.values(kindsWas).reduce((a, b) => a + b, 0) > 20 && kindsWas.document > 5 && kindsWas.music > 2 && kindsWas.picture >= 1 && kindsWas.clip >= 2, `before: every Kind's page counted (${JSON.stringify(kindsWas)})`);
    // The migration, through the dialog, in one visit: the locked folder opened on this device first, as the user's
    // would be to migrate it (the counts before and after are both taken with it locked).
    await open(p, 'Vault2/FRONTPAGE.md');
    await until(p, () => document.querySelector('.pane.active .lockbox input[type=password]'));
    await p.fill('.pane.active .lockbox input[type=password]', 'open sesame');
    await p.click('.pane.active .lockbox button.main');
    await until(p, () => !document.querySelector('.pane.active .lockbox'), undefined, 10000);
    const organize = async () => {
      if (await p.evaluate(() => document.getElementById('settings').hidden)) await p.locator('#settingsBtn').click();
      await until(p, () => [...document.querySelectorAll('#settings button')].some((b) => /^organize…/.test(b.textContent)));
      await p.evaluate(() => [...document.querySelectorAll('#settings button')].find((b) => /^organize…/.test(b.textContent)).click());
      await until(p, () => document.querySelector('#organize .orgTab.on'));
    };
    const tab = (name) => p.evaluate((n) => [...document.querySelectorAll('#organize .orgTab')].find((b) => b.textContent.startsWith(n)).click(), name);
    await organize();
    await tab('Folders');
    await until(p, () => [...document.querySelectorAll('#organize .orgFolder b')].some((b) => b.textContent === 'shelf/'));
    const folders = await p.evaluate(() => [...document.querySelectorAll('#organize .orgFolder b')].map((b) => b.textContent));
    for (const f of folders) {
      await p.evaluate((name) => { const row = [...document.querySelectorAll('#organize .orgFolder')].find((r) => r.querySelector('b').textContent === name); const box = [...row.querySelectorAll('label.checkRow')].find((l) => /confirmed/.test(l.textContent))?.querySelector('input'); if (box && !box.checked) box.click(); }, f);
      // Confirmed (a folder an earlier check made a tag already is confirmed and has nothing waiting).
      await until(p, (name) => { const row = [...document.querySelectorAll('#organize .orgFolder')].find((r) => r.querySelector('b').textContent === name); return [...row.querySelectorAll('label.checkRow')].find((l) => /confirmed/.test(l.textContent))?.querySelector('input').checked; }, f);
    }
    check(t, folders.includes('Vault2/') && folders.includes('Fronted/') && folders.length >= 8, `every top folder is in Organize's Folders, each confirmed as a tag (${folders.join(' ')})`);
    await tab('Tags');
    await until(p, () => [...document.querySelectorAll('#organize .orgTagLine')].some((l) => /#aftertag/.test(l.textContent)));
    await p.evaluate(() => [...document.querySelectorAll('#organize .orgTagLine')].find((l) => /#aftertag/.test(l.textContent)).querySelector('button.quiet').click());
    await until(p, () => document.querySelector('#gate:not([hidden]) input'));
    await p.fill('#gate input', 'kept:aftertag');
    await p.evaluate(() => [...document.querySelectorAll('#gate button.main')].find((b) => /Rename/.test(b.textContent)).click());
    await until(p, () => document.getElementById('gate').hidden);
    await tab('Files');
    await until(p, () => document.querySelector('#organize .orgBar input[type="search"]'));
    await p.fill('#organize .orgBar input[type="search"]', 'shelf/notes-b/');
    await until(p, () => { const rows = [...document.querySelectorAll('#organize .orgSpace > .orgRow')]; return rows.length === 2 && rows.every((r) => r.dataset.path.startsWith('shelf/notes-b/')); }, undefined, 10000);
    for (const f of ['shelf/notes-b/x.md', 'shelf/notes-b/y.md']) await p.evaluate((x) => document.querySelector(`#organize .orgSpace > .orgRow[data-path="${CSS.escape(x)}"] input[type="checkbox"]`).click(), f);
    await until(p, () => /2 picked/.test(document.querySelector('#organize .orgSelBar')?.textContent || ''));
    await p.evaluate(() => [...document.querySelectorAll('#organize .orgSelBar button')].find((b) => b.textContent === 'Collection…').click());
    await orgNewCollection(p, until);
    await p.fill('#gate input', 'After reading');
    await p.evaluate(() => [...document.querySelectorAll('#gate button.main')].find((b) => /Make it/.test(b.textContent)).click());
    await until(p, () => document.getElementById('gate').hidden);
    await tab('Changes');
    await until(p, () => [...document.querySelectorAll('#organize .orgBody button.main')].some((b) => /^Apply/.test(b.textContent) && !b.disabled));
    await p.evaluate(() => [...document.querySelectorAll('#organize .orgBody button.main')].find((b) => /^Apply/.test(b.textContent)).click());
    await until(p, () => /^Applied/.test(document.querySelector('#organize .orgBody h4')?.textContent || '') || /^Stopped/.test(document.querySelector('#organize .orgApplying')?.textContent || ''), undefined, 40000);
    const said = await p.evaluate(() => (document.querySelector('#organize .orgApplying')?.textContent || '') + [...document.querySelectorAll('#organize .orgBody ul.groupPlan li')].map((l) => l.textContent).join(' | '));
    c = await api('/api/config');
    const tag = (n) => (c.tags || []).find((g) => g.tag.toLowerCase() === n.toLowerCase());
    check(t, /folders? made/.test(said) && /renamed: #aftertag → #kept:aftertag/.test(said) && /collection made: “After reading”/.test(said), `applied, through the dialog (${said.slice(0, 400)})`);
    check(t, tag('Vault2')?.items.some((i) => i.target === 'Vault2/') && !!c.tagLocks?.Vault2, `the locked folder, open on this device, is a locked tag that is open on this device too: Apply finished with it (${JSON.stringify(tag('Vault2')?.items.map((i) => i.target))})`);
    await api('/api/lock', 'POST', {});
    check(t, tag('shelf')?.items.some((i) => i.target === 'shelf/') && tag('shelf:notes-a') && tag('Fronted') && tag('kept:aftertag')?.items.some((i) => i.target === 'shelf/top.md') && !tag('aftertag'), `on the hub: the folders are tags, inner folders nested; the tag renamed under its parent (${(c.tags || []).map((g) => g.tag).join(' ')})`);
    // Nothing lost: the hub's documents, and every Kind's count.
    const docsNow = (await api('/api/docs')).map((d) => d.path).sort();
    check(t, JSON.stringify(docsNow) === JSON.stringify(docsWas), `the hub lists the documents it listed before (${docsWas.length}, ${docsNow.length})`);
    const kindsNow = await kinds();
    await api('/api/index', 'POST', { pause: false }).catch(() => {});
    check(t, JSON.stringify(kindsNow) === JSON.stringify(kindsWas), `every Kind's page counts what it counted before: no thing lost (${JSON.stringify(kindsNow)})`);
    await open(p, 'kind:document/');
    await cardsOn(p);
    await until(p, () => document.querySelector('.pane.active .kindPage details.inboxFolder'));
    const panels = await p.evaluate(() => [...document.querySelectorAll('.pane.active .kindPage > .panels > details.inboxFolder > summary')].map((x) => x.textContent.trim().split(/\s/)[0]));
    const has = (n) => panels.some((x) => new RegExp('^#' + n + '\\d').test(x));
    check(t, has('shelf') && has('Fronted') && has('kept') && !has('Vault2') && /^Untagged/.test(panels.at(-1)), `the Documents page has its things under the new tags, the locked one's not shown, “Untagged” last (${panels.join(' ')})`);
    // A tag's page: what it holds, its folder's front page at its top.
    await open(p, 'tag:Fronted/');
    await until(p, () => /own front page/.test(document.querySelector('.pane.active .tagFront')?.textContent || ''));
    check(t, true, 'a tag made of a folder shows that folder’s front page at the top of its page');
    await open(p, 'tag:shelf/');
    await until(p, () => document.querySelector('.pane.active article h1'));
    const shelf = await p.evaluate(() => document.querySelector('.pane.active article').textContent);
    check(t, /shelf/.test(shelf) && /notes-a/.test(shelf), `the tag's page names what is under it (${shelf.slice(0, 160).replace(/\s+/g, ' ')})`);
    // The file list: the tags as a tree.
    const tree = await p.evaluate(() => document.getElementById('tree').textContent);
    check(t, /shelf/.test(tree) && /kept/.test(tree) && /After reading/.test(tree), 'the file list has the tags and the new collection');
    // The collections: the new one, and the old ones, now groups of tags, still holding what they held.
    const coll = (n) => (c.collections || []).find((x) => x.name === n);
    const made = coll('After reading');
    await open(p, `collection:${made?.id}/`);
    await until(p, () => document.querySelector('.pane.active article h1')?.textContent === 'After reading' && document.querySelectorAll('.pane.active .collItems .thumb').length >= 2, undefined, 10000);
    const held = await p.evaluate(() => [...document.querySelectorAll('.pane.active .collItems .thumb')].map((x) => x.dataset.item || x.dataset.path).sort().join(' '));
    check(t, /x\.md/.test(held) && /y\.md/.test(held), `the collection made in Organize has its two files on its page (${held})`);
    for (const [id, name, file] of [['afterout', 'After outer', 'attack.md'], ['afterin', 'After inner', 'top.md']]) {
      await open(p, `collection:${id}/`);
      await until(p, (n) => document.querySelector('.pane.active article h1')?.textContent === n, name);
      await until(p, (f) => [...document.querySelectorAll('.pane.active article .thumb')].some((x) => (x.dataset.item || x.dataset.path || '').endsWith(f)), file, 10000);
    }
    check(t, coll('After outer')?.v === 2 && coll('After inner')?.v === 2, `the old collections, one inside the other, are groups of tags and their pages show what they held (${JSON.stringify([coll('After outer'), coll('After inner')].map((x) => ({ v: x?.v, own: x?.own, tags: x?.tags })))})`);
    // The search: by a new tag's name.
    await open(p, 'attack.md');
    await p.fill('#find', '#kept:aftertag');
    await until(p, () => document.querySelector('#found')?.textContent.length > 10, undefined, 10000);
    const found = await p.evaluate(() => document.getElementById('found').textContent);
    check(t, /aftertag/.test(found), `the search finds the renamed tag by its new name (${found.slice(0, 120).replace(/\s+/g, ' ')})`);
    // Notes: on their documents as before, the highlight drawn, the link between notes there.
    check(t, JSON.stringify(await notesBy()) === JSON.stringify(notesWas), `every note is on its document: the count for each as before (${JSON.stringify(notesWas)})`);
    await open(p, 'shelf/top.md');
    await until(p, () => document.querySelector('.pane.active article mark, .pane.active article .hl, .pane.active article [data-note]'), undefined, 10000);
    check(t, true, 'the highlight is drawn on its document');
    // Locks: the locked folder's tag is locked, and its files are not served once this device's unlock is ended.
    c = await api('/api/config');
    const shut = (await fetch(base + '/raw/Vault2/inner/hidden.md')).status;
    check(t, !!c.tagLocks?.Vault2 && !!c.locks?.Vault2 && shut === 404, `the locked folder's tag is locked too, and the hub answers ${shut} for what is in it to a device without the password (${Object.keys(c.tagLocks || {}).join(' ')})`);
    check(t, !(await api('/api/docs')).some((d) => d.path.startsWith('Vault2/')) && !JSON.stringify((c.tags || []).filter((g) => /^vault2/i.test(g.tag)).map((g) => g.items)).includes('hidden'), '  and lists nothing of it, in the documents or under its tag');
    // Organize itself, after a reload.
    await open(p, 'attack.md');
    await organize();
    await tab('Changes');
    await until(p, () => /Applied/.test(document.querySelector('#organize .orgBody')?.textContent || ''));
    check(t, await p.evaluate(() => !/begun and not finished/.test(document.querySelector('#organize .orgBody').textContent) && !!document.querySelector('#organize .orgKept, #organize .orgBody')), 'Organize, opened again after a reload, says what was applied and has nothing left to do');
  }],
  ['locked folders to tags', async (t) => {
    // 24 November 2026, asked: "there are still locked folders but they arent being migrated to tags". A locked folder
    // not open on a device is not sent to it, so Organize never listed it; now it is named with "unlock…", and once
    // opened it is made a tag with its lock, an inner folder's lock on its inner tag, and a tag and the folder it came
    // from open together (one password).
    const put = (f, body) => fetch(base + '/api/upload?path=' + encodeURIComponent(f), { method: 'POST', body });
    for (const [f, text] of [['Shut3/a.md', '# Shut a\n\nIn a locked folder.\n'], ['Shut3/in/b.md', '# Shut b\n\nDeeper in it.\n'], ['Open3/plain.md', '# Plain\n\nOpen.\n'], ['Open3/locked/c.md', '# Locked c\n\nA locked folder inside an open one.\n']]) await put(f, text);
    const salt = Buffer.from('saltsaltsaltsalt').toString('base64'), hash = pbkdf2Sync('open sesame', Buffer.from(salt, 'base64'), 100000, 32, 'sha256').toString('base64');
    let c = await api('/api/config');
    await api('/api/config', 'PUT', { base: c.rev, locks: { ...(c.locks || {}), Shut3: { salt, hash }, 'Open3/locked': { salt, hash } } });
    await api('/api/lock', 'POST', {});
    c = await api('/api/config');
    check(t, !!c.locks?.Shut3?.hash && !!c.locks?.['Open3/locked']?.hash, 'two folders locked, one at the top and one inside an open folder');
    const p = await page(t);
    await open(p, 'attack.md');
    const organize = async () => {
      if (await p.evaluate(() => document.getElementById('settings').hidden)) await p.locator('#settingsBtn').click();
      await until(p, () => [...document.querySelectorAll('#settings button')].some((b) => /^organize…/.test(b.textContent)));
      await p.evaluate(() => [...document.querySelectorAll('#settings button')].find((b) => /^organize…/.test(b.textContent)).click());
      await until(p, () => document.querySelector('#organize .orgTab.on'));
    };
    const tab = (name) => p.evaluate((n) => [...document.querySelectorAll('#organize .orgTab')].find((b) => b.textContent.startsWith(n)).click(), name);
    await organize();
    await tab('Folders');
    await until(p, () => document.querySelectorAll('#organize .orgLocked .orgFolderHead').length >= 2);
    const away = await p.evaluate(() => [...document.querySelectorAll('#organize .orgLocked .orgFolderHead b')].map((b) => b.textContent));
    const rowsNow = () => p.evaluate(() => [...document.querySelectorAll('#organize .orgFolder b')].map((b) => b.textContent));
    check(t, away.includes('Shut3/') && away.includes('Open3/locked/') && !(await rowsNow()).includes('Shut3/') && (await rowsNow()).includes('Open3/'), `the locked folders not open here are named with “unlock…”, and are in no folder's line (${away.join(' ')})`);
    const said = await p.evaluate(() => document.querySelector('#organize .orgLocked').textContent);
    check(t, !/a\.md|b\.md|c\.md|Shut b|Locked c/.test(said), 'nothing they hold is named');
    for (const name of ['Shut3/', 'Open3/locked/']) {
      await p.evaluate((n) => [...document.querySelectorAll('#organize .orgLocked .orgFolderHead')].find((l) => l.querySelector('b').textContent === n).querySelector('button').click(), name);
      await until(p, () => document.querySelector('#gate:not([hidden]) input[type=password]'));
      await p.fill('#gate input[type=password]', 'open sesame');
      await p.click('#gate button.main');
      await until(p, () => document.getElementById('gate').hidden, undefined, 10000);
    }
    await tab('Folders');
    await until(p, () => [...document.querySelectorAll('#organize .orgFolder b')].some((b) => b.textContent === 'Shut3/'), undefined, 10000);
    check(t, !(await p.evaluate(() => [...document.querySelectorAll('#organize .orgLocked .orgFolderHead b')].some((b) => /^(Shut3|Open3\/locked)\/$/.test(b.textContent)))), 'unlocked, each is listed as any folder, and gone from the list of locked ones');
    for (const f of ['Shut3/', 'Open3/']) {
      await p.evaluate((name) => { const row = [...document.querySelectorAll('#organize .orgFolder')].find((r) => r.querySelector('b').textContent === name); const box = [...row.querySelectorAll('label.checkRow')].find((l) => /confirmed/.test(l.textContent))?.querySelector('input'); if (box && !box.checked) box.click(); }, f);
      await until(p, (name) => { const row = [...document.querySelectorAll('#organize .orgFolder')].find((r) => r.querySelector('b').textContent === name); return [...row.querySelectorAll('label.checkRow')].find((l) => /confirmed/.test(l.textContent))?.querySelector('input').checked; }, f);
    }
    await tab('Changes');
    await until(p, () => [...document.querySelectorAll('#organize .orgBody button.main')].some((b) => /^Apply/.test(b.textContent) && !b.disabled));
    await p.evaluate(() => [...document.querySelectorAll('#organize .orgBody button.main')].find((b) => /^Apply/.test(b.textContent)).click());
    await until(p, () => /^Applied/.test(document.querySelector('#organize .orgBody h4')?.textContent || '') || /^Stopped/.test(document.querySelector('#organize .orgApplying')?.textContent || ''), undefined, 40000);
    c = await api('/api/config');
    const tagOf = (n) => (c.tags || []).find((g) => g.tag.toLowerCase() === n.toLowerCase());
    const inner = Object.keys(c.tagLocks || {}).find((k) => /^open3:locked$/i.test(k));
    check(t, c.tagLocks?.Shut3?.hash === hash && inner && c.tagLocks[inner].hash === hash, `applied: the top folder's tag and the inner folder's tag carry their folders' locks, the same password (${Object.keys(c.tagLocks || {}).join(' ')})`);
    check(t, (c.tagFrom || []).some((x) => x.tag === 'Shut3' && x.folder === 'Shut3') && (c.tagFrom || []).some((x) => /^open3:locked$/i.test(x.tag) && x.folder === 'Open3/locked'), 'each tag knows the folder it came from');
    check(t, !Object.keys(c.tagLocks || {}).some((k) => /^open3$/i.test(k)), 'the open folder’s own tag is not locked');
    // Every grant ended (the hub's computer is one device), then a page of its own: the tag opened by its password
    // opens the folder it came from too, so what is in it is served and listed.
    await api('/api/lock', 'POST', {});
    check(t, (await fetch(base + '/raw/Shut3/in/b.md')).status === 404 && (await fetch(base + '/raw/Open3/locked/c.md')).status === 404, 'locked again: the hub answers 404 for both');
    const q = await page(t);
    await open(q, 'tag:Shut3/');
    await until(q, () => document.querySelector('.pane.active .lockbox input[type=password]'), undefined, 10000);
    check(t, await q.evaluate(() => !/Shut b|Shut a/.test(document.querySelector('.pane.active article')?.textContent || document.querySelector('.pane.active').textContent)), 'the tag’s page names nothing it holds while locked');
    await q.fill('.pane.active .lockbox input[type=password]', 'open sesame');
    await q.click('.pane.active .lockbox button.main');
    await until(q, () => !document.querySelector('.pane.active .lockbox'), undefined, 10000);
    // (The box can go before the reader has given the hub the password for the folder too: the page is drawn again as
    // the tag opens. Asked for a few seconds, as a person pressing on would.)
    let raw = 0;
    for (let i = 0; i < 25 && raw !== 200; i++) { raw = await q.evaluate(async () => (await fetch('/raw/Shut3/in/b.md')).status); if (raw !== 200) await q.waitForTimeout(200); }
    check(t, raw === 200, `the tag opened, the folder it came from is open too, on the hub (${raw})`);
    await until(q, () => /Shut3\/\s*2 items/.test(document.querySelector('.pane.active')?.textContent || ''), undefined, 10000).catch(() => {});
    const shown = await q.evaluate(() => document.querySelector('.pane.active')?.textContent || '');
    check(t, /Shut3\/\s*2 items/.test(shown), `and its page shows what it holds, its folder with both files (${shown.slice(0, 300).replace(/\s+/g, ' ')})`);
    // "Lock now" from the tag's menu shuts the folder too.
    await api('/api/lock', 'POST', {});
    check(t, (await q.evaluate(async () => (await fetch('/raw/Shut3/a.md')).status)) === 404, 'ended on the hub, the folder is shut again');
    // Taken off for the checks after (each unlocked first: the hub keeps a lock a device has not opened).
    await api('/api/unlock', 'POST', { target: 'Shut3/', password: 'open sesame' });
    await api('/api/unlock', 'POST', { target: 'Open3/locked/', password: 'open sesame' });
    await api('/api/unlock', 'POST', { target: '#shut3', password: 'open sesame' });
    await api('/api/unlock', 'POST', { target: '#' + inner.toLowerCase(), password: 'open sesame' });
    c = await api('/api/config');
    const { Shut3: x1, 'Open3/locked': x2, ...restLocks } = c.locks || {};
    const tl = { ...(c.tagLocks || {}) }; delete tl.Shut3; delete tl[inner];
    await api('/api/config', 'PUT', { locks: restLocks, tagLocks: tl });
    await api('/api/lock', 'POST', {});
  }],
];

// ---- running them -------------------------------------------------------------------------
// Checks of what is set aside run only when named.
const SET_ASIDE = ['workspaces'];
const run = checks.filter(([name]) => (only.length ? only.some((o) => name.startsWith(o)) : !SET_ASIDE.includes(name)));
let failed = 0;
try {
  prepare();
  await startHub();
  browser = barsOut(covered(await launch(), 'browser'));   // phones start with documents' full screen off: see phone-bars.mjs
  console.log(`browser: ${browser.version()} | hub: ${base} on ${ws}`);
  for (const [name, fn] of run) {
    const t = { contexts: [], errors: [], done: [], failed: false };
    const started = Date.now();
    mark(name);
    try { await fn(t); } catch (e) {
      // Where in this file it stopped, and what Playwright was waiting for: a timeout alone does not say which step.
      const said = String(e.message || e).split('\n'), at = [...String(e.stack || '').matchAll(/browser\.mjs:(\d+)/g)].map((m) => m[1]).join(' < '), on = said.find((l) => /waiting for /.test(l))?.replace(/\x1b\[[0-9;]*m/g, '').trim().replace(/^- /, '');
      t.failed = true;
      t.done.push('FAIL  ' + said[0] + (at ? ` (line ${at}${on ? ', ' + on : ''})` : ''));
      appendFileSync(join(work, 'failures.txt'), `${name}\n${e.stack || e}\n\n`);   // the whole of it, call log and all (kept by CI with the scratch copy)
    }
    if (t.errors.length) { t.failed = true; t.done.push('FAIL  page errors: ' + t.errors.join(' | ')); }
    for (const c of t.contexts) await c.close().catch(() => {});
    console.log(`${t.failed ? 'FAIL' : 'pass'}  ${name} (${((Date.now() - started) / 1000).toFixed(1)} s)`);
    for (const line of t.done) console.log('        ' + line);
    if (t.failed) failed++;
  }
} catch (e) {
  console.error('could not run: ' + (e.message || e));
  failed = failed || 1;
} finally {
  server?.kill();
  // Close server-held event streams before waiting for Chromium to shut down.
  await browser?.close().catch(() => {});
}
console.log(failed ? `FAIL: ${failed} of ${run.length} checks (the scratch copy is in ${work})` : `PASS: ${run.length} checks`);
if (!failed) rmSync(work, { recursive: true, force: true });
process.exit(failed ? 1 : 0);
