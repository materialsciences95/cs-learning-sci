// Kept on this device, then opened with the server off: the reader on a phone, its service worker allowed, keeps
// everything through its own buttons ("keep all …" in the settings), then the server is stopped (the process, not a
// browser setting) and each kind of file is opened again from what this device holds. A scratch copy of the sample
// under server-cpp/build/offline-test/ (ignored by git); never the live workspace.
//
//   node test/offline.mjs            (needs server-cpp/hubd built, and a Chromium: see test/browser.mjs)
//
// HUBD=<path> tests another copy of the server; HUB_TEST_BROWSER=<path> names the browser; HUB_TEST_PORT moves it off 4431;
// HUB_TEST_ONLY=lockaway,internallinks,chooser,scanned,edited,added,heldup,unreadable,kept,linked,pinned,sheets,handpicked,collection,tags,flat,nested,groups,inboxgroups,inboxmusic,seek,kinds,names,authors,way,outside,auto,merged,move,organize,collmaker,music,copies,held,writings,wrjoin,lockkin,look,keys,focus,back,quick,qbar,spread,outline,own,word,plain,room,refresh,movekeys runs only those parts (the contents button is in `kept`). HUB_TEST_LIVE=1 prints each check as it is made (the list is otherwise printed at the end).
// HUB_TEST_SHOTS=<folder> leaves pictures of the player's sheet (part "kept") and of the collection's page with the hub off there.
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { createHash, pbkdf2Sync } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { barsOut } from './phone-bars.mjs';
import { covered, mark } from './cover.mjs';   // HUB_TEST_COVER=<folder>: which code each part runs (test:map)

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
});// The same, waited for until this device has kept it, so that a load after it (the hub stopped) starts with them shown.
const foldersOnKept = async (p) => {
  await p.waitForFunction(() => document.getElementById('settingsBtn'));
  await foldersOn(p);
  for (let i = 0; i < 50 && !(await p.evaluate(async () => { const { store } = await import('/local.js'); return !!store.get('layout:' + store.get('hub:config')?.root)?.homeFolders; })); i++) await p.waitForTimeout(100);
};

const here = dirname(fileURLToPath(import.meta.url)), hubDir = resolve(here, '..'), repo = resolve(hubDir, '..');
const work = join(repo, 'server-cpp', 'build', 'offline-test'), ws = join(work, 'ws');
const port = Number(process.env.HUB_TEST_PORT || 4431), base = `http://localhost:${port}`;
const results = [];
const shots = process.env.HUB_TEST_SHOTS || '';   // a folder to put pictures of some steps in (the player's sheet), when asked
const check = (ok, what) => { results.push((ok ? 'ok    ' : 'FAIL  ') + label + what); if (process.env.HUB_TEST_LIVE) console.log(results.at(-1)); };
let label = '';   // which run of the checks (see run)

// A PDF of three pages, each saying its number.
function pdf() {
  const objs = [], add = (s) => objs.push(Buffer.from(s, 'latin1')), N = 3, pg = (i) => 4 + 2 * i;
  add('<< /Type /Catalog /Pages 2 0 R >>');
  add(`<< /Type /Pages /Kids [${Array.from({ length: N }, (_, i) => `${pg(i)} 0 R`).join(' ')}] /Count ${N} >>`);
  add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  for (let i = 0; i < N; i++) {
    const text = `BT /F1 28 Tf 72 700 Td (Offline page ${i + 1}) Tj ET`;
    add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ${pg(i) + 1} 0 R /Resources << /Font << /F1 3 0 R >> >> >>`);
    add(`<< /Length ${text.length} >>\nstream\n${text}\nendstream`);
  }
  let out = Buffer.from('%PDF-1.4\n', 'latin1');
  const at = [];
  objs.forEach((o, i) => { at.push(out.length); out = Buffer.concat([out, Buffer.from(`${i + 1} 0 obj\n`, 'latin1'), o, Buffer.from('\nendobj\n', 'latin1')]); });
  const xref = out.length, table = `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + at.map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('');
  return Buffer.concat([out, Buffer.from(table + `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`, 'latin1')]);
}
function silence(seconds) {
  const n = 8000 * seconds, b = Buffer.alloc(44 + n, 128);
  b.write('RIFF', 0, 'latin1'); b.writeUInt32LE(36 + n, 4); b.write('WAVEfmt ', 8, 'latin1');
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(8000, 24); b.writeUInt32LE(8000, 28);
  b.writeUInt16LE(1, 32); b.writeUInt16LE(8, 34); b.write('data', 36, 'latin1'); b.writeUInt32LE(n, 40);
  return b;
}
// Two seconds of a tone as AIFF (16 bits, two channels, 44.1 kHz, big-endian): what Chromium does not decode, so the
// reader rewraps it as WAV on the device (js/aiff.js) to play it.
function tone(seconds) {
  const frames = 44100 * seconds, n = frames * 4, b = Buffer.alloc(54 + n);
  b.write('FORM', 0, 'latin1'); b.writeUInt32BE(46 + n, 4); b.write('AIFFCOMM', 8, 'latin1'); b.writeUInt32BE(18, 16);
  b.writeUInt16BE(2, 20); b.writeUInt32BE(frames, 22); b.writeUInt16BE(16, 26);
  Buffer.from([0x40, 0x0e, 0xac, 0x44, 0, 0, 0, 0, 0, 0]).copy(b, 28);   // 44100, in 80 bits
  b.write('SSND', 38, 'latin1'); b.writeUInt32BE(n + 8, 42);
  for (let i = 0; i < frames; i++) { const v = Math.round(8000 * Math.sin(i * 2 * Math.PI * 440 / 44100)); b.writeInt16BE(v, 54 + i * 4); b.writeInt16BE(-v, 56 + i * 4); }
  return b;
}
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAGCAIAAABxZ0isAAAAEUlEQVR4nGOw6TmBFTEMpAQA4JFLAUrew4UAAAAASUVORK5CYII=';

rmSync(work, { recursive: true, force: true });
mkdirSync(join(ws, 'kept'), { recursive: true });
cpSync(join(repo, 'sample'), ws, { recursive: true });
mkdirSync(join(ws, 'notes'), { recursive: true });
writeFileSync(join(ws, 'notes', 'notes.json'), '[]\n');
writeFileSync(join(ws, 'kept', 'paper.pdf'), pdf());
writeFileSync(join(ws, 'kept', 'quiet.wav'), silence(3));
writeFileSync(join(ws, 'kept', 'tone.aiff'), tone(2));
writeFileSync(join(ws, 'kept', 'photo.png'), Buffer.from(PNG, 'base64'));
// A file of saved links (what a browser extension or Focus Aid saves): its gallery is the hub's page, its media on the web.
writeFileSync(join(ws, 'kept', 'saved.json'), JSON.stringify([{ title: 'A saved clip', thumbnailUrl: 'https://media.example/a.jpg', directMedia: 'https://media.example/a.mp4' }, { title: 'A saved picture', thumbnailUrl: 'https://media.example/b.png' }]));

// A page drawn by its own script, as a song exported from Chordbook is (its player trusted by the hub, by its hash): here
// a small player trusted under "trustedScripts" in hub.json; and one whose script is not trusted, which must not run.
const PLAYER = "document.getElementById('root').textContent = 'Drawn by its player, at ' + origin;";
writeFileSync(join(ws, 'kept', 'song.html'), `<!doctype html><html><head><meta charset="utf-8"><title>Songbook</title></head><body><div id="root"></div><script type="module">${PLAYER}</script></body></html>`);
writeFileSync(join(ws, 'kept', 'other.html'), `<!doctype html><html><head><meta charset="utf-8"><title>Songbook</title></head><body><div id="root"></div><script>document.getElementById('root').textContent = 'ran';</script></body></html>`);
// A module of the Gauntlet workbook, uploaded alone: it links to its site's assets/app.css, which is not beside it, and
// its own skin and ◐ buttons need its script. The reader gives it the workbook's styles it keeps, and its look.
writeFileSync(join(ws, 'kept', 'gauntlet.html'), '<!doctype html><html lang="en" data-skin="dots"><head><meta charset="utf-8"><title>M1 · Gauntlet</title><link rel="stylesheet" href="assets/app.css"><link rel="stylesheet" href="assets/dots.css"></head>' +
  '<body><header class="topbar"><button class="icon" type="button" data-action="theme">◐</button></header><main class="module" data-module="I-M1"><h1>One Honest Endpoint</h1><p>A module of the workbook.</p></main></body></html>');
{
  const cfg = JSON.parse(readFileSync(join(ws, 'hub.json'), 'utf8'));
  cfg.trustedScripts = ['sha256-' + createHash('sha256').update(PLAYER).digest('base64')];
  writeFileSync(join(ws, 'hub.json'), JSON.stringify(cfg, null, 2));
}

// Long names in a list table and on a tag's page (part "names"): their own folder, so no other part's counts change.
mkdirSync(join(ws, 'names'), { recursive: true });
writeFileSync(join(ws, 'names', 'long.md'), '# Discrete Mathematics for Coding Interviews: the TypeScript Edition, with every proof worked through\n\nA long title.\n');
writeFileSync(join(ws, 'names', 'short.md'), '# Short\n\nA short title.\n');

// The way back over a page's title (part "way"): three folders' front pages (kept on the device by themselves), each
// linking to the next.
for (const [f, title, next] of [['a', 'Alpha', 'b'], ['b', 'Beta', 'c'], ['c', 'Gamma', null]]) {
  mkdirSync(join(ws, 'way', f), { recursive: true });
  writeFileSync(join(ws, 'way', f, 'FRONTPAGE.md'), `# ${title}\n\n${next ? `[On to the next](../${next}/FRONTPAGE.md)` : 'The end of the way.'}\n`);
}

// Links out of the hub (part "outside", 21 November 2026): a front page (kept by itself) with a link to the web, an
// email address and a link within the hub; an HTML page (drawn in a frame) and a file of links (its gallery, the hub's
// own page in a sandboxed frame) with a link out each.
const OUT = 'https://outside.example/a/long/path/to/somewhere?with=a&query=1#and-a-place';
mkdirSync(join(ws, 'outside'), { recursive: true });
writeFileSync(join(ws, 'outside', 'FRONTPAGE.md'), `# Outside\n\n[To the web](${OUT}) · [Write](mailto:someone@outside.example) · [Within](../way/a/FRONTPAGE.md)\n`);
writeFileSync(join(ws, 'outside', 'page.html'), `<!doctype html><html><head><meta charset="utf-8"><title>Framed</title></head><body><p><a id="out" href="${OUT}">out of the frame</a></p></body></html>`);
// A PDF of two pages: on the first, a link to the web and a link to page 2 (Link annotations, as a PDF's links are).
function linkedPdf() {
  const objs = [], add = (x) => objs.push(x), text = (t) => `BT /F1 24 Tf 72 700 Td (${t}) Tj ET`;
  add('<< /Type /Catalog /Pages 2 0 R >>');
  add('<< /Type /Pages /Kids [4 0 R 6 0 R] /Count 2 >>');
  add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  add('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 5 0 R /Resources << /Font << /F1 3 0 R >> >> /Annots [8 0 R 9 0 R] >>');
  add(`<< /Length ${text('To the web').length + text('').length + 30} >>\nstream\n${text('To the web')}\nBT /F1 24 Tf 72 600 Td (To page two) Tj ET\nendstream`);
  add('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 7 0 R /Resources << /Font << /F1 3 0 R >> >> >>');
  add(`<< /Length ${text('Page two').length} >>\nstream\n${text('Page two')}\nendstream`);
  add('<< /Type /Annot /Subtype /Link /Rect [72 690 300 730] /Border [0 0 0] /A << /S /URI /URI (https://outside.example/from-a-pdf?page=1) >> >>');
  add('<< /Type /Annot /Subtype /Link /Rect [72 590 300 630] /Border [0 0 0] /Dest [6 0 R /Fit] >>');
  let out = '%PDF-1.4\n';
  const at = [];
  objs.forEach((o, i) => { at.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + at.map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('');
  return Buffer.from(out + `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`, 'latin1');
}
writeFileSync(join(ws, 'outside', 'linked.pdf'), linkedPdf());

// One highlight over two pages (part "spread", 22 November 2026): a PDF of two short pages, the first ending in a line
// that runs on onto the top of the second.
function spreadPdf() {
  const objs = [], add = (x) => objs.push(x), line = (y, t) => `BT /F1 20 Tf 72 ${y} Td (${t}) Tj ET`;
  const one = [line(300, 'First page opening line'), line(40, 'The end of page one runs on')].join('\n');
  const two = [line(320, 'onto page two and stops here'), line(40, 'Page two closing line')].join('\n');
  add('<< /Type /Catalog /Pages 2 0 R >>');
  add('<< /Type /Pages /Kids [4 0 R 6 0 R] /Count 2 >>');
  add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  add('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 360] /Contents 5 0 R /Resources << /Font << /F1 3 0 R >> >> >>');
  add(`<< /Length ${one.length} >>\nstream\n${one}\nendstream`);
  add('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 360] /Contents 7 0 R /Resources << /Font << /F1 3 0 R >> >> >>');
  add(`<< /Length ${two.length} >>\nstream\n${two}\nendstream`);
  let out = '%PDF-1.4\n';
  const at = [];
  objs.forEach((o, i) => { at.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + at.map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('');
  return Buffer.from(out + `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`, 'latin1');
}
mkdirSync(join(ws, 'spread'), { recursive: true });
writeFileSync(join(ws, 'spread', 'two.pdf'), spreadPdf());

// A highlight's lines kept (part "wrjoin", 24 November 2026): one page whose lines are a list and a paragraph after it.
function listPdf() {
  const objs = [], add = (x) => objs.push(x), line = (y, t) => `BT /F1 20 Tf 72 ${y} Td (${t}) Tj ET`;
  const one = [line(320, 'Please list:'), line(294, '- Your current role'), line(268, '- Your country'), line(210, 'After the list, a paragraph'), line(184, 'that runs on here.')].join('\n');
  add('<< /Type /Catalog /Pages 2 0 R >>');
  add('<< /Type /Pages /Kids [4 0 R] /Count 1 >>');
  add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  add('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 360] /Contents 5 0 R /Resources << /Font << /F1 3 0 R >> >> >>');
  add(`<< /Length ${one.length} >>\nstream\n${one}\nendstream`);
  let out = '%PDF-1.4\n';
  const at = [];
  objs.forEach((o, i) => { at.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + at.map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('');
  return Buffer.from(out + `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`, 'latin1');
}
mkdirSync(join(ws, 'lists'), { recursive: true });
writeFileSync(join(ws, 'lists', 'form.pdf'), listPdf());
writeFileSync(join(ws, 'outside', 'links.txt'), 'https://outside.example/a-saved-page\n');

// A highlight's look kept (part "look", 24 November 2026, asked: links, bold, headings, hierarchy kept "so it feels like
// rtf"): one page with a heading in a large type, a bold label, an italic line, a list, a link over words and a paragraph.
function lookPdf() {
  const objs = [], add = (x) => objs.push(x), line = (f, size, y, t) => `BT /${f} ${size} Tf 72 ${y} Td (${t}) Tj ET`;
  const one = [line('F2', 28, 318, 'Letters of Intent'), 'BT /F2 12 Tf 72 280 Td (Full Name) Tj /F1 12 Tf ( * [Text field]) Tj ET', line('F3', 12, 264, 'If you reside in more than one place.'),
    line('F1', 12, 232, '- Your current role'), line('F1', 12, 216, '- Your country'), line('F1', 12, 184, 'See the application page for more.'),
    line('F1', 12, 150, 'A plain paragraph in the page\'s own size, as most of its words are, to measure'), line('F1', 12, 136, 'the headings by: this line and the one above it are the page\'s body.')].join('\n');
  add('<< /Type /Catalog /Pages 2 0 R >>');
  add('<< /Type /Pages /Kids [4 0 R] /Count 1 >>');
  add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  add('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 360] /Contents 5 0 R /Resources << /Font << /F1 3 0 R /F2 6 0 R /F3 7 0 R >> >> /Annots [8 0 R] >>');
  add(`<< /Length ${one.length} >>\nstream\n${one}\nendstream`);
  add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>');
  add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Oblique >>');
  add('<< /Type /Annot /Subtype /Link /Rect [96 180 204 196] /Border [0 0 0] /A << /S /URI /URI (https://example.com/apply) >> >>');
  let out = '%PDF-1.4\n';
  const at = [];
  objs.forEach((o, i) => { at.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + at.map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('');
  return Buffer.from(out + `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`, 'latin1');
}
mkdirSync(join(ws, 'look'), { recursive: true });
writeFileSync(join(ws, 'look', 'form.pdf'), lookPdf());

let server;
async function startHub() {
  const hubd = process.env.HUBD || join(repo, 'server-cpp', process.platform === 'win32' ? 'hubd.exe' : 'hubd');
  if (!existsSync(hubd)) throw new Error(`no server at ${hubd}: build it first (cd server-cpp && make)`);
  server = spawn(hubd, [ws, '--port', String(port), '--www', hubDir, '--state', join(work, 'state'), '--workspaces', join(work, 'workspaces'), '--index-settle', '0'], { stdio: 'ignore' });
  for (let i = 0; i < 50; i++) { try { if ((await fetch(base + '/')).ok) return; } catch { /* not yet */ } await new Promise((ok) => setTimeout(ok, 200)); }
  throw new Error('the hub did not start');
}
async function stopHub() {
  // Stopped already (a part that stops it, then stops it again to be sure): its 'exit' has been and would never come again,
  // and the suite waited on it for ever (the lockkin part, 28 November 2026).
  if (!server || server.exitCode !== null || server.signalCode !== null) return;
  const gone = new Promise((ok) => server.once('exit', ok));
  server.kill();
  await gone;
  let up = true;
  try { await fetch(base + '/'); } catch { up = false; }
  if (up) throw new Error('the hub is still answering');
}

let browser;
for (const t of [process.env.HUB_TEST_BROWSER && { executablePath: process.env.HUB_TEST_BROWSER }, { channel: 'chrome' }, {}].filter(Boolean)) {
  try { browser = await chromium.launch({ headless: true, ...t }); break; } catch { /* the next */ }
}
if (!browser) throw new Error('no browser found');
barsOut(covered(browser, 'offline'));   // phones start with documents' full screen off: see phone-bars.mjs
const errors = [];
// An iPhone's browser as it names itself: the reader then reads a kept file into memory before showing it, as it does on
// WebKit (keptBlob in app.js). Chromium still does the work; what is tried is the reader's way through.
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.4 Mobile/15E148 Safari/604.1';
const SAFARI_MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.4 Safari/605.1.15';   // the hub computer's installed reader (REVIEW.md 250)
async function run(name, userAgent, roomToo) {
  label = name;
  rmSync(join(work, 'state'), { recursive: true, force: true });
  await startHub();
  await fetch(base + '/api/config', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ tags: [{ tag: 'reading', ts: 1, items: [{ target: 'kept/paper.pdf' }] }] }) });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'allow', ...(userAgent ? { userAgent } : {}) });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base });
  // A note with a picture in it, to be copied with the server off ("copy" under a note: hub/js/copy.js).
  const copied = await (await fetch(base + '/api/notes', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ doc: 'README.md', text: 'copied offline ![a photo](kept/photo.png)' }) })).json();
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  const until = (fn, arg, timeout = 15000) => p.waitForFunction(fn, arg, { timeout });
  const start = async (doc) => { await p.goto(base + (doc ? '/?doc=' + encodeURIComponent(doc) : '/')); await until(() => document.querySelector('#tree .file, #tree summary')); };
  await start();
  await p.evaluate(() => navigator.serviceWorker.ready);
  if (!(await p.evaluate(() => !!navigator.serviceWorker.controller))) await start();
  check(await p.evaluate(() => !!navigator.serviceWorker.controller), 'the page is the service worker\'s');

  // Keep everything, through the settings' own buttons.
  await p.click('#mFiles');
  await p.click('#settingsBtn');
  for (const what of ['documents', 'music files', 'pictures and videos']) {
    const b = p.locator('button', { hasText: 'keep all ' + what });
    if (await b.count()) await b.first().evaluate((x) => x.click());
    const all = (w) => { const line = [...document.querySelectorAll('#settings .sub')].find((d) => d.textContent.includes(' ' + w + ' copied')); const m = line && /(\d+) of (\d+)/.exec(line.textContent); return m && m[1] === m[2]; };
    await p.waitForTimeout(200);
    await until(all, what, 60000).catch(async () => { throw new Error(`not all ${what} kept: ` + await p.evaluate(() => document.getElementById('settings').innerText.replace(/\s+/g, ' ').slice(600, 2000))); });
    check(true, `the settings say every one of the ${what} is copied to this device`);
  }
  // Whatever the reader says it keeps for opening offline, it has said so by now.
  await p.waitForTimeout(1500);
  const saidKept = await p.evaluate(() => document.getElementById('settings').textContent.match(/\d+ of \d+ [a-z ]+ copied/g));
  results.push('      ' + JSON.stringify(saidKept));

  // The copies listed on this device, by tag, and each read back.
  await p.evaluate(() => [...document.querySelectorAll('#settings button')].find((b) => /everything on this device/.test(b.textContent)).click());
  await until(() => /Copies kept here/.test(document.getElementById('gate').innerText), null, 20000);
  await p.evaluate(() => [...document.querySelectorAll('#gate button')].find((b) => b.textContent === 'by tag').click());
  await until(() => [...document.querySelectorAll('#gate details.keptFolder summary span')].some((x) => x.textContent === '#reading'), null, 10000)
    .then(() => p.evaluate(() => [...document.querySelectorAll('#gate details.keptFolder')].map((d) => d.querySelector('summary span').textContent + ':' + d.querySelectorAll('.dev').length)))
    .then((tags) => check(tags[0].startsWith('#reading:1') && tags.some((t) => t.startsWith('No tag:')), `"by tag" lists the copies under their tags, then "No tag" (${tags.join(', ')})`), () => check(false, '"by tag" lists the copies under their tags'));
  await p.evaluate(() => [...document.querySelectorAll('#gate button')].find((b) => b.textContent === 'check that each opens').click());
  await until(() => /read back whole|cannot be read back/.test(document.getElementById('gate').innerText), null, 30000)
    .then(() => p.evaluate(() => document.getElementById('gate').innerText.match(/Every copy[^\n]*|\d+ cop[^\n]*/)?.[0]))
    .then((said) => check(/Every copy of this workspace was read back whole/.test(said), `"check that each opens" reads every copy back (${said})`), () => check(false, '"check that each opens" reads every copy back'));
  // A copy the browser can no longer read (as WebKit's "WebKitBlobResource error 1"): found by the check, with its reason.
  await p.evaluate(() => { const read = Blob.prototype.arrayBuffer; window.__read = read; Blob.prototype.arrayBuffer = function () { return this.size > 0 && this.size < 200 ? Promise.reject(new DOMException('WebKitBlobResource error 1.', 'NotReadableError')) : read.call(this); }; });
  await p.evaluate(() => [...document.querySelectorAll('#gate button')].find((b) => b.textContent === 'check again').click());
  await until(() => /cannot be read back/.test(document.getElementById('gate').innerText), null, 30000)
    .then(() => p.evaluate(() => ({ line: document.getElementById('gate').innerText.match(/\d+ cop[^\n]*/)?.[0], row: document.querySelector('#gate .dev.bad')?.innerText.replace(/\s+/g, ' ') })))
    .then((x) => check(/^1 copy here cannot be read back/.test(x.line) && /photo\.png.*cannot be read: NotReadableError: WebKitBlobResource error 1/.test(x.row) && /remove those/.test(x.line), `a copy that cannot be read is marked, with the browser's reason, and can be removed (${JSON.stringify(x)})`), () => check(false, 'a copy that cannot be read is marked'));
  await p.evaluate(() => { Blob.prototype.arrayBuffer = window.__read; });
  await p.evaluate(() => document.querySelector('#gate .x')?.click());

  // The page with a trusted player, with the server in reach: drawn, a stranger to the reader; the other, not run, and
  // both named by their files (their <title> is the same).
  // The frame's words once they say what is wanted. A page not yet drawn gives its script's source as its words (innerText
  // of what is not rendered is its textContent), so the player's line is looked for at the start, where the source is not
  // (14 November 2026: CI read the source once and failed "runs it, as a stranger").
  const pageFrame = async (want) => { for (let i = 0; i < 40; i++) { const f = p.frames().find((x) => x.url().includes('/raw/kept/')); const t = f && await f.evaluate(() => document.body?.innerText || '').catch(() => ''); if (t && want.test(t)) return { t, origin: await f.evaluate(() => origin).catch(() => '?') }; await p.waitForTimeout(250); } return null; };
  await p.goto(base + '/?doc=' + encodeURIComponent('kept/song.html'));
  let song = await pageFrame(/^\s*Drawn by its player/);
  check(!!song && /at null$/.test(song.t.trim()) && song.origin === 'null', `a page holding a trusted script runs it, as a stranger (${song?.t.trim()})`);
  check((await p.evaluate(() => [...document.querySelectorAll('.tab')].map((t) => t.textContent).join('|'))).includes('song'), 'and is named by its file, its <title> being another page\'s too');
  await p.goto(base + '/?doc=' + encodeURIComponent('kept/other.html'));
  const other = await pageFrame(/drawn by its own scripts|ran/);
  check(!!other && !/^ran/.test(other.t) && /Its scripts: sha256-/.test(other.t), `one whose script is not trusted does not run it, and says so with its script's hash (${other?.t.slice(0, 60)}…)`);

  // A Gauntlet page uploaded alone: styled from the reader's copy of the workbook's styles; Classic and dark chosen here.
  const gauntlet = () => p.evaluate(() => {
    const d = document.querySelector('#panes iframe')?.contentDocument, bar = document.querySelector('#panes .pageLook');
    return d?.body && bar ? { skin: d.documentElement.dataset.skin, theme: d.documentElement.dataset.theme, bg: getComputedStyle(d.body).backgroundColor, pick: bar.querySelector('select').value } : null;
  });
  await p.goto(base + '/?doc=' + encodeURIComponent('kept/gauntlet.html'));
  await until(() => document.querySelector('#panes .pageLook'), null, 20000).catch(() => {});
  const before = await gauntlet();
  check(before?.skin === 'classic' && before.bg === 'rgb(251, 250, 247)', `a Gauntlet page made Dots, uploaded without its styles, is given the workbook's, drawn Classic: no polka dots (${JSON.stringify(before)})`);
  await p.evaluate(() => { const s = document.querySelector('#panes .pageLook select'); s.value = 'classic'; s.dispatchEvent(new Event('change')); });
  await p.evaluate(() => { const b = document.querySelector('#panes .pageLook button:not(.toApp)'); if (b.getAttribute('aria-pressed') !== 'true') b.click(); });
  const chosen = await gauntlet();
  check(chosen?.skin === 'classic' && chosen.theme === 'dark' && chosen.bg === 'rgb(21, 21, 20)', `and takes Classic and dark from the reader's bar over it (${JSON.stringify(chosen)})`);

  const listed = await (await fetch(base + '/api/docs')).json();
  const bookPage = (listed.docs || listed).map((d) => d.path).find((x) => /^cs-learning\.epub\/.*\.x?html$/i.test(x));
  await stopHub();
  check(true, 'the server is stopped (its process ended, nothing answers on its port)');

  // From here, nothing can come from the server.
  await p.goto(base + '/?doc=' + encodeURIComponent('README.md'));
  await until(() => document.querySelector('#tree .file, #tree summary'), null, 20000).then(() => check(true, 'the reader starts with the server off'), () => check(false, 'the reader starts with the server off'));
  const opens = async (path, test, what) => {
    try {
      await p.goto(base + '/?doc=' + encodeURIComponent(path));
      await until(test, null, 20000);
      check(true, what);
    } catch { check(false, what + '  [' + ((await p.evaluate(() => document.getElementById('panes')?.innerText.slice(0, 160)).catch(() => '')) || '').replace(/\s+/g, ' ') + ']'); }
  };
  await opens('README.md', () => document.querySelector('#panes article h1, #panes article h2'), 'a kept markdown document opens');
  // "copy" under a note, with the server off: the note in bold, and its picture inside the copy, read from this device.
  {
    const sel = `#notes .note[data-id="${copied.id}"] > .meta button.copyNote`;
    const got = await until((q) => document.querySelector(q), sel).then(async () => {
      await p.evaluate((q) => document.querySelector(q).click(), sel);
      await until((q) => /copied/.test(document.querySelector(q).textContent), sel);
      return p.evaluate(async (q) => { const [item] = await navigator.clipboard.read(); const html = await (await item.getType('text/html')).text(); const box = document.createElement('div'); box.innerHTML = html; return { said: document.querySelector(q).textContent, strong: box.querySelector('strong')?.textContent, img: (box.querySelector('img')?.getAttribute('src') || '').slice(0, 22) }; }, sel);
    }).catch((e) => ({ error: String(e).slice(0, 200) }));
    check(got.said === 'copied' && /copied offline/.test(got.strong || '') && got.img === 'data:image/png;base64,', `a note is copied with the server off, its picture inside the copy from this device (${JSON.stringify(got)})`);
  }
  // "Show on this device" (the item menu), with the server off: a kept file is handed over from this device's storage
  // (this browser has no share sheet for files, so as a download, whose bytes are compared with the file); a folder is
  // greyed out, with its reason. The server is out of reach, so the page does not know it is on the hub's computer.
  // The page's ⋯ (a phone's bar) has the open document's or folder's menu, as a person on the phone reaches it.
  const pageMenu = async () => {
    await p.click('#mMore').catch(() => {});
    await until(() => !document.getElementById('itemMenu').hidden, null, 5000).catch(() => {});
    return p.evaluate(() => [...document.querySelectorAll('#itemMenu button')].map((b) => ({ t: b.textContent, off: b.disabled })));
  };
  const fileMenu = await pageMenu();
  const shows = fileMenu.find((b) => /^Show on this device/.test(b.t));
  check(!!shows && !shows.off, `a kept file can be shown on this device with the server off (${JSON.stringify(shows || fileMenu.map((b) => b.t))})`);
  if (shows && !shows.off) {
    const got = p.waitForEvent('download', { timeout: 10000 }).catch(() => null);
    await p.evaluate(() => [...document.querySelectorAll('#itemMenu button')].find((b) => /^Show on this device/.test(b.textContent))?.click());
    const dl = await got, path = dl && await dl.path().catch(() => null);
    check(!!path && readFileSync(path, 'utf8') === readFileSync(join(ws, 'README.md'), 'utf8'), `  and is handed over whole, from this device's storage (${dl?.suggestedFilename()})`);
  }
  await p.goto(base + '/?doc=' + encodeURIComponent('kept/'));
  await until(() => document.querySelector('.pane.active'), null, 20000).catch(() => {});
  const folderMenu = await pageMenu();
  const greyed = folderMenu.find((b) => /^Show on this device/.test(b.t));
  check(!!greyed && greyed.off && /hub’s own computer/.test(greyed.t), `a folder's is greyed out, saying why (${JSON.stringify(greyed || folderMenu.map((b) => b.t))})`);
  await opens('kept/paper.pdf', () => document.querySelector('.pdfpage canvas') && /Offline page 1/.test(document.querySelector('.pdftext')?.textContent || ''), 'a kept PDF opens, its text drawn');
  await opens('kept/photo.png', () => [...document.querySelectorAll('#panes img')].some((i) => i.complete && i.naturalWidth > 0), 'a kept picture shows');
  // The player is not in the page: its length shown says it read the file.
  await opens('kept/quiet.wav', () => /0:00 \/ 0:03/.test(document.getElementById('panes').innerText), 'a kept sound file is loaded into the player');
  // AIFF (15 November 2026): this browser (Chromium) does not decode it, so its length shown says the copy kept here
  // was rewrapped as WAV on the device and read; the copy itself is still the AIFF, byte for byte.
  {
    // The player holds the track before (what was heard last is made ready again): this one is pressed in its list.
    // A track's page is the Music page (28 November 2026): the track is a line of its "Every track" table.
    await until(() => document.querySelector('.pane.active tr[data-path="kept/tone.aiff"]'), null, 10000).catch(() => {});
    await p.evaluate(() => document.querySelector('.pane.active tr[data-path="kept/tone.aiff"]')?.click());
    await until(() => / \/ 0:02/.test(document.querySelector('.pane.active .pl-time')?.textContent || ''), null, 15000).catch(() => {});
    const now = await p.evaluate(() => ({ now: document.querySelector('.pane.active .now')?.textContent, time: document.querySelector('.pane.active .pl-time')?.textContent }));
    check(/tone/.test(now.now || '') && / \/ 0:02/.test(now.time || ''), `a kept AIFF file plays from this device, its length read (rewrapped as WAV here: this browser does not decode AIFF) (${JSON.stringify(now)})`);
    await p.evaluate(() => document.querySelector('.pane.active tr[data-path="kept/quiet.wav"]')?.click());   // back to the track the checks below go on with
    await until(() => / \/ 0:03/.test(document.querySelector('.pane.active .pl-time')?.textContent || ''), null, 15000).catch(() => {});
    await p.evaluate(() => { const b = document.querySelector('.pane.active .player .pl-play'); if (b && /pause/i.test(b.title || b.getAttribute('aria-label') || '')) b.click(); });
    const want = createHash('sha256').update(readFileSync(join(ws, 'kept', 'tone.aiff'))).digest('hex');
    const said = await p.evaluate(async () => {
      const a = new Audio(), plays = !!(a.canPlayType('audio/aiff') || a.canPlayType('audio/x-aiff'));
      const db = await new Promise((ok) => { const r = indexedDB.open('hub'); r.onsuccess = () => ok(r.result); r.onerror = () => ok(null); });
      const recs = db ? await new Promise((ok) => { const r = db.transaction('docs').objectStore('docs').getAll(); r.onsuccess = () => ok(r.result); r.onerror = () => ok([]); }) : [];
      const rec = recs.find((x) => String(x.key).endsWith('|kept/tone.aiff'));
      const sum = rec?.blob ? [...new Uint8Array(await crypto.subtle.digest('SHA-256', await rec.blob.arrayBuffer()))].map((x) => x.toString(16).padStart(2, '0')).join('') : '';
      return { plays, said: document.getElementById('net')?.textContent || '', sum };
    });
    check(!/cannot be played/.test(said.said) && said.sum === want, `  with nothing said against it, and the copy kept here still the AIFF, byte for byte (the browser plays AIFF itself: ${said.plays})`);
  }
  // The player as a sheet from the foot of the screen (14 November 2026): while reading, the note box's music button
  // opens it over the page; it lists the tracks kept here, plays one from this device, and is closed by "close" and by
  // a swipe down; the name of what is playing, at the foot of the list, opens it too. The page read stays where it was.
  {
    await p.goto(base + '/?doc=' + encodeURIComponent('README.md'));
    await until(() => document.querySelector('.pane.active article') && !document.getElementById('musicBtn').hidden, null, 20000).catch(() => {});
    const btn = await p.evaluate(() => { const b = document.getElementById('musicBtn'), r = b.getBoundingClientRect(); return { shown: !b.hidden && r.width > 0 && r.bottom <= innerHeight, inBox: !!b.closest('#composer'), sheet: document.getElementById('playSheet').hidden }; });
    check(btn.shown && btn.inBox && btn.sheet, `reading with the server off, the note box has a music button (${JSON.stringify(btn)})`);
    await p.tap('#musicBtn');
    await until(() => !document.getElementById('playSheet').hidden && document.querySelector('#playSheet .player .qhead'), null, 10000).catch(() => {});
    const up = await p.evaluate(() => { const c = document.querySelector('#playSheet .card').getBoundingClientRect(); return { open: !document.getElementById('playSheet').hidden, foot: Math.round(innerHeight - c.bottom), top: Math.round(c.top), wide: Math.round(c.width) === innerWidth, doc: new URLSearchParams(location.search).get('doc') }; });
    check(up.open && up.foot === 0 && up.top > 0 && up.wide && up.doc === 'README.md', `pressed, the player rises from the foot of the screen, over the page being read (${JSON.stringify(up)})`);
    await p.evaluate(() => [...document.querySelectorAll('#playSheet .player .qlink')].find((b) => b.textContent === 'show as a flat list')?.click());
    await until(() => document.querySelector('#playSheet .track[data-path="kept/quiet.wav"]'), null, 10000).catch(() => {});
    await p.tap('#playSheet .track[data-path="kept/quiet.wav"]');
    await until(() => /quiet\.wav/.test(document.querySelector('#playSheet .now')?.textContent || '') && / \/ 0:03/.test(document.querySelector('#playSheet .pl-time')?.textContent || ''), null, 15000).catch(() => {});
    if (shots) await p.screenshot({ path: join(shots, 'player-sheet-server-off-phone.png') });
    const played = await p.evaluate(() => ({ now: document.querySelector('#playSheet .now')?.textContent, time: document.querySelector('#playSheet .pl-time')?.textContent, doc: new URLSearchParams(location.search).get('doc'), open: !document.getElementById('playSheet').hidden }));
    check(/quiet\.wav/.test(played.now || '') && / \/ 0:03/.test(played.time || '') && played.open && played.doc === 'README.md', `a kept track pressed in it plays from this device, the sheet and the page staying (${JSON.stringify(played)})`);
    await p.tap('#playSheet button.x');
    const closed = await p.evaluate(() => ({ hidden: document.getElementById('playSheet').hidden, drawn: !!document.querySelector('#playSheet .player'), doc: new URLSearchParams(location.search).get('doc') }));
    check(closed.hidden && !closed.drawn && closed.doc === 'README.md', `"close" puts it away, the page still there (${JSON.stringify(closed)})`);
    if (shots) await p.screenshot({ path: join(shots, 'music-button-reading-phone.png') });
    await p.tap('#mFiles');
    await until(() => document.body.classList.contains('m-side') && document.querySelector('#mini .mini-head a'), null, 10000).catch(() => {});
    await p.waitForTimeout(400);   // the drawer comes in
    await p.tap('#mini .mini-head a');
    await until(() => !document.getElementById('playSheet').hidden && /quiet\.wav/.test(document.querySelector('#playSheet .now')?.textContent || ''), null, 10000).catch(() => {});
    const fromList = await p.evaluate(() => ({ open: !document.getElementById('playSheet').hidden, now: document.querySelector('#playSheet .now')?.textContent, doc: new URLSearchParams(location.search).get('doc') }));
    check(fromList.open && /quiet\.wav/.test(fromList.now || '') && fromList.doc === 'README.md', `the name of what is playing, at the foot of the list, opens the same sheet and not a page (${JSON.stringify(fromList)})`);
    // A swipe down on it, as a finger makes one.
    await p.evaluate(() => {
      const card = document.querySelector('#playSheet .card'), at = card.querySelector('.now'), x = 100, y0 = card.getBoundingClientRect().top + 30;
      const fire = (type, y) => { const t = new Touch({ identifier: 1, target: at, clientX: x, clientY: y }); at.dispatchEvent(new TouchEvent(type, { bubbles: true, cancelable: true, touches: type === 'touchend' ? [] : [t], changedTouches: [t] })); };
      fire('touchstart', y0); fire('touchmove', y0 + 60); fire('touchmove', y0 + 140); fire('touchend', y0 + 140);
    });
    check(await p.evaluate(() => document.getElementById('playSheet').hidden), 'swiped down, it closes');
    await p.evaluate(() => document.querySelectorAll('audio, video').forEach((m) => m.pause()));
  }
  // A file of links: its gallery, kept with it, from this device; the media it shows are asked of their sites (here
  // unreachable, so only that they are asked for is looked at).
  await opens('kept/saved.json', () => document.querySelector('#panes iframe.cards') || [...document.querySelectorAll('#panes button')].some((b) => /Show the pictures and media/.test(b.textContent)), 'a kept file of links offers its gallery');
  await p.evaluate(() => [...document.querySelectorAll('#panes button')].find((b) => /Show the pictures and media/.test(b.textContent))?.click());
  const galleryFrame = async () => { for (let i = 0; i < 40; i++) { const f = p.frames().find((x) => x.url().includes('/cards/')); const t = f && await f.evaluate(() => document.body?.innerText || '').catch(() => ''); if (t && /A saved clip/.test(t)) return { t, origin: await f.evaluate(() => origin) }; await p.waitForTimeout(250); } return null; };
  const g = await galleryFrame();
  check(!!g && /A saved picture/.test(g.t) && g.origin === 'null', `and its gallery opens from this device, its cards named, the page still a stranger to the reader (origin ${g?.origin})`);
  await p.goto(base + '/?doc=' + encodeURIComponent('kept/song.html'));
  song = await pageFrame(/^\s*Drawn by its player/);
  check(!!song && song.origin === 'null', `a kept page with a trusted player runs with the server off, still a stranger (${song?.t.trim()})`);
  await opens('kept/gauntlet.html', () => { const d = document.querySelector('#panes iframe')?.contentDocument; return d?.body && document.querySelector('#panes .pageLook') && getComputedStyle(d.body).backgroundColor === 'rgb(21, 21, 20)'; }, 'a kept Gauntlet page opens with the server off, styled, in the look chosen (Classic, dark)');
  const off = await gauntlet();
  check(off?.skin === 'classic' && off.pick === 'classic', `and its bar still says Classic (${JSON.stringify(off)})`);
  await opens(bookPage, () => document.querySelector('#panes article p, #panes iframe') && !/not on this device/.test(document.getElementById('panes').innerText), `a kept book's page opens (${bookPage})`);
  // The console (Devbox): its files kept by the service worker as it installed, so it opens and runs with the server off.
  await opens('devbox:console', () => document.querySelector('.devboxHost .db-area'), 'the console opens');
  await p.fill('.devboxHost .db-area', '[1, 2, 3].map((x) => x * x)').catch(() => {});
  await p.press('.devboxHost .db-area', 'Enter').catch(() => {});
  await until(() => /\[1, 4, 9\]/.test([...document.querySelectorAll('.devboxHost .db-result')].pop()?.textContent || ''), null, 15000)
    .then(() => check(true, 'and runs what is typed, on this device'), () => check(false, 'and runs what is typed, on this device'));
  // The contents button (pageOutline in app.js), with the server off: on every kind of page it says what the page is,
  // sums it up and lists where one can go, from what is drawn and what this device holds.
  {
    const outline = async (path, ready) => {
      await p.goto(base + '/?doc=' + encodeURIComponent(path));
      await until(ready, null, 20000).catch(() => {});
      await p.waitForTimeout(300);
      await p.evaluate(() => { if (document.getElementById('dial').hidden) document.getElementById('tocBtn').click(); });
      return p.evaluate(() => ({ kind: document.getElementById('tocBtn').dataset.kind, says: document.querySelector('#dial .dialWords small')?.textContent || '', lines: [...document.querySelectorAll('#dial .d')].map((d) => d.firstChild.textContent), here: document.querySelector('#dial .d.sel')?.firstChild.textContent || '' }));
    };
    const drawn = () => document.querySelector('#panes article h1');
    for (const [path, ready, kind, want, what] of [
      ['FRONTPAGE.md', drawn, 'home', (o) => o.lines.includes('Kinds') && o.lines.includes('Inbox') && !o.lines.includes('kept') && /documents/.test(o.says), 'the front page: its sections, the inbox and the Kinds (no folder: the short home), and how much of it is on this device'],
      ['kept/', drawn, 'folder', (o) => o.lines.includes('photo') && o.lines.includes('Documents') && /on this device/i.test(o.says), 'a folder: what is in it, by kind, and that it is on this device'],
      ['inbox/', drawn, 'inbox', (o) => o.lines[0] === 'Inbox' && o.lines.length > 1, 'the inbox: what came, by folder'],
      ['tag:reading/', drawn, 'tag', (o) => o.lines.includes('paper.pdf'), 'a tag: what is under it'],
      ['README.md', () => document.querySelector('#panes article h2'), 'doc', (o) => o.lines.length > 1 && /headings/.test(o.says) && /% through/.test(o.says), 'a document: its headings, how many, and how far in'],
      ['kept/paper.pdf', () => /Offline page 1/.test(document.querySelector('.pdftext')?.textContent || ''), 'pdf', (o) => o.lines.length === 3 && o.here === 'Page 1' && /page 1 of 3/.test(o.says), 'a PDF: its pages, at the one being read'],
      ['kept/photo.png', () => [...document.querySelectorAll('#panes img')].some((i) => i.complete && i.naturalWidth > 0), 'picture', (o) => o.here === 'photo.png' && o.lines.includes('paper.pdf') && /in its folder/.test(o.says), 'a picture: what is beside it in its folder'],
      ['kept/quiet.wav', () => /0:00 \/ 0:03/.test(document.getElementById('panes').innerText), 'audio', (o) => o.lines.includes('Queue') && o.lines.includes('Every track') && /0:03/.test(o.says), 'the player: the track it has, its queue and the Music page under it (every track)'],
      [bookPage, () => document.querySelector('#panes iframe'), 'book', (o) => o.lines.length > 1 && /part \d+ of \d+/.test(o.says), 'a book: its parts'],
    ]) {
      const o = await outline(path, ready).catch((e) => ({ error: String(e).slice(0, 120) }));
      check(o.kind === kind && want(o), `the contents button with the server off, on ${what} (${JSON.stringify({ ...o, lines: (o.lines || []).slice(0, 6) })})`);
    }
    // The settings: in their drawer over the page, the button lists their sections and goes to one.
    await p.goto(base + '/?doc=' + encodeURIComponent('README.md'));
    await until(() => document.querySelector('#panes article h1'));
    await p.click('#mFiles');
    await p.evaluate(() => { if (document.getElementById('settings').hidden) document.getElementById('settingsBtn').click(); });
    await until(() => document.getElementById('tocBtn').dataset.kind === 'settings').catch(() => {});
    await p.tap('#tocBtn');
    const set = await p.evaluate(() => ({ kind: document.getElementById('tocBtn').dataset.kind, lines: [...document.querySelectorAll('#dial .d')].map((d) => d.textContent), says: document.querySelector('#dial .dialWords small')?.textContent }));
    check(set.kind === 'settings' && set.lines.includes('On this device') && /out of reach/.test(set.says || ''), `the contents button over the settings lists their sections, and says the hub is out of reach (${JSON.stringify(set)})`);
    await p.evaluate(() => { document.getElementById('tocBtn').click(); document.getElementById('settingsBtn').click(); });
    await p.evaluate(() => document.body.classList.contains('m-side') && document.getElementById('mFiles').click());
  }
  // Timestamps (hub/js/stamps.js; app.js, "timestamps"), with the server off: made where the track is playing, named,
  // listed with one press to go to each, written out, put under a tag as an entry of its own, and still there after a
  // reload. They wait on this device and reach the hub when it answers (checked below, once it is back).
  {
    const track = async () => { await p.goto(base + '/?doc=' + encodeURIComponent('kept/quiet.wav')); await until(() => /0:00 \/ 0:03/.test(document.getElementById('panes').innerText), null, 20000).catch(() => {}); };
    const seek = (s) => p.evaluate((s) => { const k = document.querySelector('.player .pl-seek'); k.value = (s / 3) * 1000; k.dispatchEvent(new Event('input')); }, s);
    const list = () => p.evaluate(() => ({ btn: document.querySelector('.stampsB')?.textContent, up: !document.getElementById('stampFly').hidden, lines: [...document.querySelectorAll('#stampFly .sline')].map((l) => l.innerText.replace(/\s+/g, ' ').trim()), time: document.querySelector('.player .pl-time')?.textContent }));
    await track();
    for (const [s, name] of [[0, 'Start'], [2, 'Near the end']]) {
      await seek(s);
      await p.locator('.stampRow .stampAdd').tap();
      await until(() => document.activeElement?.matches('#stampFly .sName'), null, 5000).catch(() => {});
      await p.keyboard.type(name);
      await p.keyboard.press('Enter');
    }
    let l = await list();
    check(l.up && l.btn === 'timestamps · 2' && l.lines.join('|') === '0:00 Start|0:02 Near the end', `timestamps made and named with the server off are listed in the order they come (${JSON.stringify(l)})`);
    await p.locator('#stampFly .sline', { hasText: 'Start' }).tap();
    await until(() => /^0:0[01] /.test(document.querySelector('.player .pl-time')?.textContent || ''), null, 5000).catch(() => {});
    l = await list();
    check(/^0:0[01] /.test(l.time) && l.up, `one press on a line goes to its moment, the list left up (${l.time})`);
    await p.locator('#stampFly .sFoot button').tap();
    await p.locator('#itemMenu button', { hasText: 'Copy as text' }).tap();
    const text = await p.evaluate(() => navigator.clipboard.readText()).catch((e) => String(e));
    check(text === '0:00 Start\n0:02 Near the end\n', `"Export…" copies them as lines of text (${JSON.stringify(text)})`);
    await p.locator('#stampFly .sFoot button').tap();
    const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 10000 }).catch(() => null), p.locator('#itemMenu button', { hasText: 'CSV' }).tap()]);
    const csv = dl && readFileSync(await dl.path(), 'utf8');
    check(!!dl && dl.suggestedFilename() === 'quiet timestamps.csv' && /^time,seconds,end_seconds,label,kind\r\n0:00,0,,Start,timestamp\r\n0:02,[\d.]+,,Near the end,timestamp\r\n$/.test(csv), `and saves them as a table, made on this device (${dl?.suggestedFilename()}: ${JSON.stringify(csv)})`);
    // A line's menu (a long press on a phone): under a tag, as itself.
    await p.locator('#stampFly .sline', { hasText: 'Near the end' }).dispatchEvent('contextmenu', { clientX: 100, clientY: 500, bubbles: true });
    const menu = await p.evaluate(() => [...document.querySelectorAll('#itemMenu button')].map((b) => b.textContent));
    check(['Rename…', 'Tag…', 'Add to a collection…', 'Delete timestamp'].every((x) => menu.includes(x)), `a line's menu names it, tags it, puts it in a collection and deletes it (${menu.join(', ')})`);
    await p.locator('#itemMenu button', { hasText: 'Tag…' }).tap();
    await until(() => !document.getElementById('tagAsk').hidden, null, 5000).catch(() => {});
    await p.keyboard.type('moments');
    await p.keyboard.press('Enter');
    await until(() => /Put under #moments/.test(document.getElementById('tagAsk').innerText), null, 5000).catch(() => {});
    await p.goto(base + '/?doc=' + encodeURIComponent('tag:moments/'));
    await until(() => document.querySelector('.pane.active .tagItems table.collList tbody tr[data-target]'), null, 15000).catch(() => {});
    const under = await p.evaluate(() => [...document.querySelectorAll('.pane.active .tagItems table.collList tbody tr[data-target]')].map((x) => x.innerText.replace(/\s+/g, ' ').trim() + ' → ' + x.dataset.target));
    check(under.length === 1 && /▶ 0:02 Near the end/.test(under[0]) && /^.*kept\/quiet\.wav#note:/.test(under[0]), `the timestamp is under the tag as an entry of its own, after a reload with the server off (${under.join(' | ')})`);
    await track();
    await p.locator('.stampRow .stampsB').tap();
    l = await list();
    check(l.btn === 'timestamps · 2' && l.lines.length === 2, `and both are still on the track after that reload (${JSON.stringify(l)})`);
    const o = await p.evaluate(() => { document.getElementById('stampFly').querySelector('.x').click(); document.getElementById('tocBtn').click(); const r = [...document.querySelectorAll('#dial .d')].map((d) => d.firstChild.textContent); document.getElementById('tocBtn').click(); return r; });
    check(o.includes('Timestamps and notes') && o.includes('Start') && o.includes('Near the end'), `the contents button lists the same moments (${o.slice(0, 5).join(', ')})`);
  }
  // A file does not take its folder's picture (14 November 2026): `kept/` has one picture among other things, and from
  // the copies on this device its sound file, with no artwork of its own, keeps the sign of its kind. On the inbox's
  // page it is a card of its own, or under a collection's or a tag's line (two rows of it: "show N more" for the rest);
  // the folder's own line is no longer there (30 November 2026, asked: "Loose ones can be loose, not nested together").
  await p.goto(base + '/?doc=' + encodeURIComponent('inbox/'));
  await until(() => document.querySelector('.pane.active article .thumb[data-path], .pane.active article .inboxMore'), null, 15000).catch(() => {});
  await p.evaluate(() => { for (const b of document.querySelectorAll('.pane.active .inboxMore')) b.click(); });
  await until(() => document.querySelector('.pane.active .thumb[data-path="kept/quiet.wav"]'), null, 15000).catch(() => {});
  await p.evaluate(() => document.querySelector('.pane.active .thumb[data-path="kept/quiet.wav"]')?.scrollIntoView());
  await p.waitForTimeout(1500);   // time for a borrowed picture to arrive, were one still asked for
  const borrowed = await p.evaluate(() => { const c = document.querySelector('.pane.active .thumb[data-path="kept/quiet.wav"]'); return { card: !!c, sign: !!c?.querySelector('svg'), img: !!c?.querySelector('img') }; });
  check(borrowed.card && borrowed.sign && !borrowed.img, `a sound file beside a picture keeps the sign of its kind (${JSON.stringify(borrowed)})`);
  // The hub back: the timestamps made while it was off reach it, as timestamps.
  await startHub();
  await p.goto(base + '/?doc=' + encodeURIComponent('kept/quiet.wav'));
  let sent = [];
  for (let i = 0; i < 60 && sent.length < 2; i++) { await p.waitForTimeout(250); try { sent = JSON.parse(readFileSync(join(ws, 'notes', 'notes.json'), 'utf8')).filter((n) => n.doc === 'kept/quiet.wav' && n.media?.stamp === true); } catch { /* being written */ } }
  check(sent.length === 2 && sent.map((n) => n.text).sort().join('|') === 'Near the end|Start', `the timestamps made with the hub off are sent to it once it answers, as timestamps (${JSON.stringify(sent.map((n) => [n.text, n.media]))})`);
  for (const n of sent) await fetch(base + '/api/notes/' + n.id, { method: 'DELETE' });   // the next run starts with none
  await fetch(base + '/api/config', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ tags: [{ tag: 'reading', ts: 1, items: [{ target: 'kept/paper.pdf' }] }] }) });
  await stopHub();
  await ctx.close();
}
async function outOfRoom() {
  await startHub();
  // A browser out of room: nothing is said to be kept, and the settings say why, with what the browser reports.
  for (const [how, what, init] of [
    ['it reports less room left than the file needs', 'pictures and videos', () => { navigator.storage.estimate = async () => ({ usage: 1e9, quota: 1e9 + 10 }); }],
    ['IndexedDB refuses the write (QuotaExceededError)', 'music files', () => {
      const put = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function (v, ...rest) { if (v?.blob) throw new DOMException('The quota has been exceeded.', 'QuotaExceededError'); return put.call(this, v, ...rest); };
    }],
  ]) {
    const c = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
    await c.addInitScript(init);
    const q = await c.newPage();
    q.on('pageerror', (e) => errors.push(e.message));
    await q.goto(base + '/');
    await q.waitForFunction(() => document.querySelector('#tree .file, #tree summary'));
    await q.click('#mFiles');
    await q.click('#settingsBtn');
    await q.locator('button', { hasText: 'keep all ' + what }).first().evaluate((x) => x.click());
    // The front page is kept by itself (pinFront, REVIEW.md 121), so it may be the copy the line names: the last refused.
    const said = await q.waitForFunction(() => /no room left/.test(document.getElementById('net')?.innerText || '') && document.getElementById('net').innerText, null, { timeout: 15000 }).then((h) => h.jsonValue(), () => '');
    const line = await q.evaluate((w) => [...document.querySelectorAll('#settings .sub')].find((d) => d.textContent.includes(' ' + w + ' copied'))?.textContent || '', what);
    const brief = await q.evaluate(() => document.getElementById('netBrief').textContent);
    check(/no room left to keep “(photo\.png|quiet\.wav|tone\.aiff|FRONTPAGE\.md)”/.test(said) && /^0 of [12] /.test(line) && /No room left/.test(brief), `when ${how}: nothing counted as kept, the settings say there is no room, the line over the list too (${JSON.stringify({ said: said.split('\n').find((l) => /no room/.test(l)), line, brief })})`);
    await c.close();
  }

  // The small store (localStorage, about 5 MB for the whole site) full while the device has room: nothing is lost, the
  // larger store takes it, and the device is not said to be full. A refusal not for room is not called "full" either;
  // and with both stores out of room, it still is.
  const smallFull = () => { const set = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (/^(theme|font|view|hlType|annotator)/.test(k)) return set.call(this, k, v); throw new DOMException('The quota has been exceeded.', 'QuotaExceededError'); }; };
  const largeFull = () => { const put = IDBObjectStore.prototype.put; IDBObjectStore.prototype.put = function (v, ...rest) { if (typeof v?.key === 'string' && v.key.startsWith('plain|')) throw new DOMException('The quota has been exceeded.', 'QuotaExceededError'); return put.call(this, v, ...rest); }; };
  for (const [how, init, expect] of [
    ['the small store is full and the larger has room', `(${smallFull})()`, 'kept'],
    ['the small store refuses for another reason (SecurityError)', `Storage.prototype.setItem = function () { throw new DOMException('The operation is insecure.', 'SecurityError'); }`, 'other'],
    ['both stores are out of room', `(${smallFull})(); (${largeFull})()`, 'full'],
  ]) {
    const c = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
    await c.addInitScript(init);
    const q = await c.newPage();
    q.on('pageerror', (e) => errors.push(e.message));
    await q.goto(base + '/');
    await q.waitForFunction(() => document.querySelector('#tree .file, #tree summary'));
    const write = () => q.evaluate(async () => { const { store, local } = await import('/local.js'); store.set('layout:probe', { n: 1 }); store.set('notes:probe', [{ id: 'x' }]); await local.whenSaved(); await new Promise((r) => setTimeout(r, 50)); });
    await write();
    const brief = await q.evaluate(() => document.getElementById('netBrief').textContent);
    if (expect === 'kept') {
      await q.reload();
      await q.waitForFunction(() => document.querySelector('#tree .file, #tree summary'));
      const back = await q.evaluate(async () => { const { store } = await import('/local.js'); return JSON.stringify([store.get('layout:probe'), store.get('notes:probe')]); });
      check(!/full|could not be saved/i.test(brief) && back === '[{"n":1},[{"id":"x"}]]', `when ${how}: nothing is said to be full, and the values are read back after a reload (${JSON.stringify({ brief, back })})`);
    } else if (expect === 'other') check(!/full/i.test(brief) && /could not be saved/.test(brief), `when ${how}: it is not called full, and is said (${JSON.stringify(brief)})`);
    else check(/Storage on this device is full/.test(brief), `when ${how}: the device is said to be full (${JSON.stringify(brief)})`);
    await c.close();
  }

  await stopHub();
}
// Files chosen through "+" → "Add files…" (29 November 2026, asked: an iPhone's videos and screenshots chosen from the
// photo library came to nothing, with nothing said): the chooser is a new input each time, in the page, and what it
// gives reaches the dialog, which lists a video, a screenshot and a HEIC photo, says the HEIC is kept but not listed,
// and holds what is added on this device with the hub's process stopped. Chromium at a phone's size; not the iPhone.
async function chooserOff(name, userAgent) {
  label = name;
  rmSync(join(work, 'state'), { recursive: true, force: true });
  rmSync(join(ws, 'inbox'), { recursive: true, force: true });
  await startHub();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'allow', ...(userAgent ? { userAgent } : {}) });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  const until = (fn, arg, timeout = 15000) => p.waitForFunction(fn, arg, { timeout });
  const start = async () => { await p.goto(base + '/'); await until(() => document.querySelector('#tree .file, #tree summary'), null, 20000); };
  await start();
  await p.evaluate(() => navigator.serviceWorker.ready);
  if (!(await p.evaluate(() => !!navigator.serviceWorker.controller))) await start();
  await p.waitForTimeout(1000);
  await stopHub();
  await start();
  const pickAgain = async (files) => {
    await p.evaluate(() => document.getElementById('newBtn').click());
    await until(() => !document.getElementById('itemMenu').hidden);
    const [chooser] = await Promise.all([p.waitForEvent('filechooser'), p.evaluate(() => [...document.querySelectorAll('#itemMenu button')].find((b) => b.textContent === 'Add files…').click())]);
    const fresh = await p.evaluate(() => { const i = [...document.querySelectorAll('body > input[type=file]')].filter((x) => x.id !== 'fileInput'); return i.length === 1 && getComputedStyle(i[0]).display !== 'none'; });
    await chooser.setFiles(files);
    return fresh;
  };
  const video = { name: 'tiktok 7301.mp4', mimeType: 'video/mp4', buffer: Buffer.concat([Buffer.from('\0\0\0\x18ftypmp42'), Buffer.alloc(4096, 1)]) };
  const shot = { name: 'IMG_0412.PNG', mimeType: 'image/png', buffer: Buffer.concat([Buffer.from(PNG, 'base64'), Buffer.from('a screenshot')]) };
  const heic = { name: 'IMG_0413.HEIC', mimeType: 'image/heic', buffer: Buffer.alloc(2048, 3) };
  const fresh = await pickAgain([video, shot, heic]);
  check(fresh, 'the chooser is a new input in the page, not display: none');
  let ok = true;
  try { await until(() => !document.getElementById('gate').hidden && document.querySelectorAll('#gate .upFile').length === 3); } catch { ok = false; }
  const says = await p.evaluate(() => document.getElementById('gate').innerText.replace(/\s+/g, ' '));
  check(ok, `a video, a screenshot and a HEIC photo chosen reach the dialog (${JSON.stringify(says.slice(0, 300))})`);
  check(/kept but not listed/.test(says) && /HEIC/.test(says) && /kept on this device now/.test(says), 'the dialog says the HEIC is kept but not listed, and that they are kept here while the hub is away');
  await p.evaluate(() => document.querySelector('#gate button.main').click());
  const waiting = () => p.evaluate(async () => { const { store } = await import('/local.js'); return (store.get('pending:' + store.get('hub:config')?.root) || []).map((f) => f.path).sort(); });
  for (let i = 0; i < 60 && (await waiting()).length < 3; i++) await p.waitForTimeout(250);
  const held = await waiting();
  check(held.includes('inbox/tiktok 7301.mp4') && held.includes('inbox/IMG_0412.PNG'), `the video and the screenshot are held on this device to be sent (${held.join(', ')})`);
  const back = await p.evaluate(async () => { const { idb, store } = await import('/local.js'); const r = await idb.get('files', store.get('hub:config')?.root + '|inbox/tiktok 7301.mp4'); return r?.blob ? (await r.blob.arrayBuffer()).byteLength : null; }).catch((e) => String(e));
  check(back === video.buffer.length, `and the video reads back from this device's storage (${back})`);
  // A second time: the chooser before has gone, and a new one works the same.
  await pickAgain([{ ...shot, name: 'IMG_0414.PNG', buffer: Buffer.concat([shot.buffer, Buffer.from('2')]) }]);
  let again = true;
  try { await until(() => !document.getElementById('gate').hidden && document.querySelectorAll('#gate .upFile').length === 1); } catch { again = false; }
  check(again, 'chosen a second time, the files reach the dialog again');
  await ctx.close();
}
// Files added with the hub out of reach (the + button): held on this device, opened from there at once, still there after
// a reload, and sent by themselves once the hub answers again; then still on this device, as kept copies. While away,
// another device put a different file under one of their names in the inbox, and the same file under another: the
// different one is not written over, nor is the one added here lost (it is sent as "… 2"); the same one is just sent.
async function addedOffline(name, userAgent) {
  label = name;
  rmSync(join(work, 'state'), { recursive: true, force: true });
  rmSync(join(ws, 'inbox'), { recursive: true, force: true });
  await startHub();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'allow', ...(userAgent ? { userAgent } : {}) });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  const until = (fn, arg, timeout = 15000) => p.waitForFunction(fn, arg, { timeout });
  const start = async (doc) => { await p.goto(base + (doc ? '/?doc=' + encodeURIComponent(doc) : '/')); await until(() => document.querySelector('#tree .file, #tree summary'), null, 20000); };
  await start();
  await p.evaluate(() => navigator.serviceWorker.ready);
  if (!(await p.evaluate(() => !!navigator.serviceWorker.controller))) await start();
  // A PDF opened once with the hub in reach: what draws a PDF is then kept by the service worker (a device that never
  // opened one is told so, and has it from its next start with the hub in reach: see keepViewer in app.js).
  await p.goto(base + '/?doc=' + encodeURIComponent('kept/paper.pdf'));
  await until(() => document.querySelector('.pdfpage canvas'), null, 20000).catch(() => {});
  await p.waitForTimeout(1500);
  await stopHub();

  const files = {
    'memo.md': Buffer.from('# Written on the train\n\nAdded with the hub out of reach.\n'),
    // Bytes of their own: since step 8 the hub's pass knows the sample's kept/paper.pdf and kept/photo.png, and the same
    // bytes would be one item with those (part "merged" is that case), not files of the inbox.
    'paper.pdf': Buffer.concat([pdf(), Buffer.from('% added on this device\n')]),
    'photo.png': Buffer.concat([Buffer.from(PNG, 'base64'), Buffer.from('added here')]),
    'clash.png': Buffer.concat([Buffer.from(PNG, 'base64'), Buffer.from('this device')]),   // not photo.png's bytes: those would be one item with it (part "merged")
    'same.wav': silence(1),
  };
  await start('README.md');
  await p.setInputFiles('#fileInput', Object.entries(files).map(([n, buffer]) => ({ name: n, mimeType: n.endsWith('.md') ? 'text/markdown' : n.endsWith('.pdf') ? 'application/pdf' : n.endsWith('.wav') ? 'audio/wav' : 'image/png', buffer })));
  // The dialog that lists them first (12 November 2026): pressed, they are added.
  await p.waitForFunction(() => !document.getElementById('gate').hidden && document.querySelectorAll('#gate .upFile').length === 5);
  await p.evaluate(() => document.querySelector('#gate button.main').click());
  // What waits to be sent, as the reader keeps it (its "pending" list, in the store the page reads at start).
  const waiting = () => p.evaluate(async () => { const { store } = await import('/local.js'); return (store.get('pending:' + store.get('hub:config')?.root) || []).map((f) => f.path).sort(); });
  for (let i = 0; i < 60 && (await waiting()).length < 5; i++) await p.waitForTimeout(250);
  check((await waiting()).length === 5, `five files added with the hub off are held to be sent (${(await waiting()).join(', ')})`);
  // Added, the inbox's page is in front with them marked (30 November 2026, asked: "On upload, always jump to the inbox
  // and highlight the uploaded files"; showUploaded in app.js), held as they are.
  const marked = await until(() => document.querySelectorAll('#panes .thumb.justAdded').length === 5, null, 10000).then(() => true, () => false);
  const front = await p.evaluate(async () => { const { store } = await import('/local.js'); return { active: document.querySelector('#panes .pane .tab.on, #panes .tab.active')?.textContent || '', marked: [...document.querySelectorAll('#panes .thumb.justAdded')].map((t) => t.dataset.path).sort(), inSight: (() => { const t = document.querySelector('#panes .thumb.justAdded'); if (!t) return false; const r = t.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight; })() }; });
  check(marked && front.inSight, `with the hub off, the inbox's page comes up with the five added marked, the first in sight (${JSON.stringify(front)})`);
  const opens = async (path, test, what) => {
    try { await p.goto(base + '/?doc=' + encodeURIComponent(path)); await until(test, null, 20000); check(true, what); }
    catch { check(false, what + '  [' + ((await p.evaluate(() => document.getElementById('panes')?.innerText.slice(0, 160)).catch(() => '')) || '').replace(/\s+/g, ' ') + ']'); }
  };
  const allOpen = async (when, names) => {
    await opens(names.md, () => /Written on the train/.test(document.querySelector('#panes article')?.textContent || ''), `${when}: the markdown file added opens`);
    await opens(names.pdf, () => document.querySelector('.pdfpage canvas') && /Offline page 1/.test(document.querySelector('.pdftext')?.textContent || ''), `${when}: the PDF added opens, its text drawn`);
    await opens(names.png, () => [...document.querySelectorAll('#panes img')].some((i) => i.complete && i.naturalWidth > 0), `${when}: the picture added shows`);
    await opens(names.wav, () => /0:00 \/ 0:01/.test(document.getElementById('panes').innerText), `${when}: the sound file added is loaded into the player`);
  };
  // The page loaded again (the app closed and opened again on the phone), the hub still off: everything is still here.
  await allOpen('with the hub off, after a reload', { md: 'inbox/memo.md', pdf: 'inbox/paper.pdf', png: 'inbox/photo.png', wav: 'inbox/same.wav' });
  check((await waiting()).length === 5, `and all five are still held after reloads (${(await waiting()).join(', ')})`);

  // Meanwhile, on the hub: another device's different "clash.png", and the very same "same.wav".
  const other = Buffer.concat([Buffer.from(PNG, 'base64'), Buffer.from('another device')]);
  mkdirSync(join(ws, 'inbox'), { recursive: true });
  writeFileSync(join(ws, 'inbox', 'clash.png'), other);
  writeFileSync(join(ws, 'inbox', 'same.wav'), files['same.wav']);
  await startHub();
  // Nothing is pressed: the reader finds the hub again by itself and sends what waited.
  const onHub = (n) => { try { return readFileSync(join(ws, 'inbox', n)); } catch { return null; } };
  const sent = () => Object.entries(files).every(([n, b]) => (n === 'clash.png' ? onHub('clash 2.png') : onHub(n))?.equals(b));
  for (let i = 0; i < 120 && !sent(); i++) await p.waitForTimeout(250);
  check(sent(), 'once the hub is back, every file added is on it, as it was added, without anything pressed');
  check(onHub('clash.png')?.equals(other), 'the other device\'s "clash.png" is not written over, and the one added here is "clash 2.png"');
  check(!onHub('same 2.wav'), 'the same file, already there, is not sent twice under another name');
  await until(() => !document.querySelector('#tree .st.wait'), null, 15000).then(() => check(true, 'nothing is left marked as waiting to be sent'), () => check(false, 'nothing is left marked as waiting to be sent'));
  await p.waitForTimeout(2000);   // the copies kept behind the sending

  // With the hub off again, what was added here still opens: it stayed on this device as kept copies.
  await stopHub();
  await allOpen('after it was sent, with the hub off again', { md: 'inbox/memo.md', pdf: 'inbox/paper.pdf', png: 'inbox/clash 2.png', wav: 'inbox/same.wav' });
  await ctx.close();
  rmSync(join(ws, 'inbox'), { recursive: true, force: true });   // the runs after this one keep the sample as it was
}
// Uploads held until the hub answers (part "heldup", 28 November 2026, asked: "Upload from desktop and hold until
// connected to the server … just hold until ready to sync"): on a computer, with the hub's process stopped, a folder is
// uploaded through the folder chooser and a file of the hub is updated from its menu. Both are kept on this device (read
// back), listed and openable from here, marked ↑, and kept through a reload; once the hub is back, nothing pressed, the
// files are on it, the folder has its front page and its tag (the copy the hub had elsewhere under the tag where it
// is), the new version is beside the old one and the two are said to be versions, and nothing is left waiting.
// Files added here that can no longer be read (2 December 2026, asked; REVIEW.md 250): on the hub computer's installed
// reader one such file ("NotFoundError") held back every upload after it for a week. Their records are made unreadable
// here (a value in place of the Blob, which cannot be read as one, as a Blob whose bytes are gone cannot), and the file
// added after them must still reach the hub. Then the warning, pressed, opens a dialog with a line for each: one is
// re-uploaded, one re-created from a box, one left (the warning goes, it waits quietly), one discarded.
async function unreadableOff(name, userAgent) {
  label = name;
  rmSync(join(work, 'state'), { recursive: true, force: true });
  rmSync(join(ws, 'inbox'), { recursive: true, force: true });
  await startHub();
  const ctx = await browser.newContext({ viewport: { width: 1200, height: 800 }, serviceWorkers: 'allow', ...(userAgent ? { userAgent } : {}) });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  const until = (fn, arg, timeout = 15000) => p.waitForFunction(fn, arg, { timeout });
  const start = async () => { await p.goto(base + '/'); await until(() => document.querySelector('#tree .file, #tree summary'), null, 20000); };
  await start();
  await p.evaluate(() => navigator.serviceWorker.ready);
  if (!(await p.evaluate(() => !!navigator.serviceWorker.controller))) await start();
  await stopHub();
  const add = async (n, text) => {
    await p.setInputFiles('#fileInput', [{ name: n, mimeType: 'text/markdown', buffer: Buffer.from(text) }]);
    await until(() => !document.getElementById('gate').hidden && document.querySelectorAll('#gate .upFile').length === 1);
    await p.evaluate(() => document.querySelector('#gate button.main').click());
    await until(() => document.getElementById('gate').hidden, null, 10000).catch(() => {});
  };
  const waiting = () => p.evaluate(async () => { const { store } = await import('/local.js'); return (store.get('pending:' + store.get('hub:config')?.root) || []).map((f) => f.path).sort(); });
  const lost = ['lost a.md', 'lost b.md', 'lost c.md', 'lost d.md'];
  for (const n of lost) await add(n, `# ${n}, as it was\n`);
  for (let i = 0; i < 40 && (await waiting()).length < 4; i++) await p.waitForTimeout(250);
  // Their bytes gone: the records stay, their blobs are no longer ones.
  const broke = await p.evaluate(async (names) => {
    const { store, idb } = await import('/local.js');
    let n = 0;
    for (const name of names) {
      const key = store.get('hub:config')?.root + '|inbox/' + name, rec = await idb.get('files', key);
      if (rec && (await idb.put('files', { ...rec, blob: { gone: true } }))) n++;
    }
    return n;
  }, lost);
  check(broke === 4, `four files added with the hub off are made unreadable on this device (${broke})`);
  await add('later.md', '# Added after them\n');
  for (let i = 0; i < 40 && (await waiting()).length < 5; i++) await p.waitForTimeout(250);
  check((await waiting()).length === 5, `all five wait while the hub is off (${(await waiting()).join(', ')})`);
  await startHub();
  const onHub = (n) => { try { return readFileSync(join(ws, 'inbox', n), 'utf8'); } catch { return null; } };
  for (let i = 0; i < 160 && !onHub('later.md'); i++) await p.waitForTimeout(250);
  check(onHub('later.md') === '# Added after them\n', 'once the hub is back, the file added after the unreadable ones is on it');
  check(lost.every((n) => onHub(n) === null), 'the unreadable ones are not sent');
  const brief = () => p.evaluate(() => { const b = document.getElementById('netBrief'); return b.hidden ? '' : b.textContent; });
  const said = await until(() => /4 files added on this device cannot be read.*Everything else is sent/.test(document.getElementById('netBrief')?.textContent || ''), null, 15000).then(() => true, () => false);
  check(said, `the warning names the four and says everything else is sent (${await brief()})`);
  // Pressed, the dialog: a line for each.
  await p.evaluate(() => document.getElementById('netBrief').click());
  const rows = await until(() => document.querySelectorAll('#gate .heldRow').length === 4, null, 5000).then(() => true, () => false);
  check(rows, 'pressing the warning opens a dialog with a line for each of the four');
  const row = (n) => `#gate .heldRow:has(b:text-is("${n}"))`;
  const press = (n, label) => p.locator(`${row(n)} button`, { hasText: label }).first().click();
  // Re-upload: the file picked again goes in its place and is sent.
  const [chooser] = await Promise.all([p.waitForEvent('filechooser'), press('lost a.md', 'Re-upload')]);
  await chooser.setFiles([{ name: 'lost a.md', mimeType: 'text/markdown', buffer: Buffer.from('# lost a, found again\n') }]);
  for (let i = 0; i < 80 && !onHub('lost a.md'); i++) await p.waitForTimeout(250);
  check(onHub('lost a.md') === '# lost a, found again\n', 're-uploaded: the file picked again is on the hub under the same name');
  // Re-create: its text written again.
  await press('lost b.md', 'Re-create');
  await p.locator(`${row('lost b.md')} textarea`).fill('# lost b, written again\n');
  await press('lost b.md', 'Save and send');
  for (let i = 0; i < 80 && !onHub('lost b.md'); i++) await p.waitForTimeout(250);
  check(onHub('lost b.md') === '# lost b, written again\n', 're-created: the text written in the box is on the hub under the same name');
  // Leave it: still waiting, no longer said.
  await press('lost c.md', 'Leave it');
  await p.waitForTimeout(300);
  check(/“lost d\.md”, added on this device, cannot be read/.test(await brief()), `left: the warning now names only the one not dealt with (${await brief()})`);
  // Discard: asked on the button, then done.
  await press('lost d.md', 'Discard');
  await press('lost d.md', 'Discard: press again');
  const cleared = await until(() => { const b = document.getElementById('netBrief'); return b.hidden || !/cannot be read/.test(b.textContent); }, null, 10000).then(() => true, () => false);
  check(cleared, 'discarded and left: the warning is cleared');
  for (let i = 0; i < 40 && (await waiting()).length > 1; i++) await p.waitForTimeout(250);
  check(JSON.stringify(await waiting()) === '["inbox/lost c.md"]', `only the one left is still waiting (${(await waiting()).join(', ')})`);
  const quietly = await p.evaluate(() => [...document.querySelectorAll('#gate .heldRow b')].map((b) => b.textContent).join(',') + ' | ' + (document.getElementById('net')?.textContent || ''));
  check(/^lost c\.md \|/.test(quietly) && /1 file added on this device cannot be read and is left waiting/.test(quietly), `the dialog keeps the one left, and the connection panel names it quietly (${quietly.slice(0, 200)})`);
  await ctx.close();
  await stopHub();
}

async function heldUploadOff(name) {
  label = name;
  rmSync(join(work, 'state'), { recursive: true, force: true });
  rmSync(join(ws, 'Held trip'), { recursive: true, force: true });
  rmSync(join(ws, 'updates'), { recursive: true, force: true });
  rmSync(join(ws, 'elsewhere'), { recursive: true, force: true });
  mkdirSync(join(ws, 'updates'), { recursive: true });
  mkdirSync(join(ws, 'elsewhere'), { recursive: true });
  writeFileSync(join(ws, 'updates', 'plan.md'), '# Plan\n\nThe first.\n');
  const DUP = '# The same bytes\n\nAlready on the hub, elsewhere.\n';
  writeFileSync(join(ws, 'elsewhere', 'dup-held.md'), DUP);
  const src = join(work, 'held-src', 'Held trip');
  rmSync(join(work, 'held-src'), { recursive: true, force: true });
  const files = [['readme.md', '# Trip notes\n\nWritten before the train.\n'], ['day 1/a.md', '# Day one\n\nThe coast.\n'], ['day 2/b.md', '# Day two\n\nThe hills.\n'], ['dup.md', DUP]];
  for (const [rel, text] of files) { mkdirSync(dirname(join(src, rel)), { recursive: true }); writeFileSync(join(src, rel), text); }
  await startHub();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'allow' });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  const until = (fn, arg, timeout = 15000) => p.waitForFunction(fn, arg, { timeout });
  const start = async (doc) => { await p.goto(base + (doc ? '/?doc=' + encodeURIComponent(doc) : '/')); await until(() => document.querySelector('#tree .file, #tree summary'), null, 20000); };
  await p.addInitScript(() => { delete window.showOpenFilePicker; });   // the chooser every browser has, so the check can answer it
  await start('updates/plan.md');
  await p.evaluate(() => navigator.serviceWorker.ready);
  if (!(await p.evaluate(() => !!navigator.serviceWorker.controller))) await start('updates/plan.md');
  // The hub had elsewhere/dup-held.md hashed before it goes (its pass runs at start, --index-settle 0).
  for (let i = 0; i < 50; i++) { const ix = await fetch(base + '/api/index').then((r) => r.json()).catch(() => null); if (ix && !ix.busy && ix.whole) break; await p.waitForTimeout(200); }
  await stopHub();

  // A folder uploaded with the hub off.
  await start();
  await p.setInputFiles('#folderInput', src);
  await until(() => !document.getElementById('gate').hidden && document.querySelector('#gate button.main'));
  const says = await p.evaluate(() => document.querySelector('#gate p').textContent);
  check(/out of reach: they are kept on this device/.test(says), `the upload's dialog says the files will be kept here and sent when the hub answers (${says})`);
  await p.click('#gate button.main');
  await until(() => /kept on this device and sent/.test(document.getElementById('gate').textContent) && [...document.querySelectorAll('#gate button.main')].some((b) => b.textContent === 'OK'), null, 20000)
    .then(() => check(true, 'pressed, it says they are kept on this device, to be sent when the hub answers'), async () => check(false, 'pressed, it says they are kept on this device  [' + (await p.evaluate(() => document.getElementById('gate').textContent)).slice(0, 300) + ']'));
  await p.evaluate(() => [...document.querySelectorAll('#gate button.main')].find((b) => b.textContent === 'OK')?.click());
  const waiting = () => p.evaluate(async () => { const { store } = await import('/local.js'); const root = store.get('hub:config')?.root; return { pending: (store.get('pending:' + root) || []).map((f) => f.path).sort(), outbox: (store.get('outbox:' + root) || []).map((o) => o.kind) }; });
  let w = await waiting();
  check(w.pending.join() === 'Held trip/day 1/a.md,Held trip/day 2/b.md,Held trip/dup.md,Held trip/readme.md' && w.outbox.join() === 'file,file,file,file,upload', `the four files are held, and after them what follows the upload (${w.pending.join(', ')} | ${w.outbox.join(',')})`);
  // Behind the dialog, the inbox's page: the folder's line marked and opened, its four held files marked (showUploaded;
  // 30 November 2026, asked: "On upload, always jump to the inbox and highlight the uploaded files").
  const inbox = await until(() => document.querySelector('#panes details.inboxFolder.justAdded[open]') && document.querySelectorAll('#panes .thumb.justAdded').length === 4, null, 10000).then(() => true, () => false);
  const inboxSays = await p.evaluate(() => ({ line: document.querySelector('#panes details.inboxFolder.justAdded summary')?.innerText.replace(/\s+/g, ' ') || '', marked: [...document.querySelectorAll('#panes .thumb.justAdded')].map((t) => t.dataset.path).sort().join(', ') }));
  check(inbox && /just added/.test(inboxSays.line), `with the hub off, the inbox's page comes up with the folder held opened and its four files marked (${JSON.stringify(inboxSays)})`);

  // A file updated from its menu with the hub off.
  await start('updates/plan.md');
  await until(() => document.querySelector('.pane .tab.active'));
  const tab = p.locator('.pane .tab.active').first(), box = await tab.boundingBox();
  await p.mouse.move(box.x + 8, box.y + box.height / 2);
  await until(() => !document.getElementById('itemDots').hidden);
  await p.locator('#itemDots').click();
  await until(() => !document.getElementById('itemMenu').hidden);
  const lines = await p.evaluate(() => [...document.querySelectorAll('#itemMenu button')].map((b) => b.textContent));
  check(lines.includes('Update from this device…'), `with the hub off, a file's menu still has "Update from this device…"`);
  if (lines.includes('Update from this device…')) {
    const [chooser] = await Promise.all([p.waitForEvent('filechooser'), p.evaluate(() => [...document.querySelectorAll('#itemMenu button')].find((b) => b.textContent === 'Update from this device…').click())]);
    await chooser.setFiles([{ name: 'plan.md', mimeType: 'text/markdown', buffer: Buffer.from('# Plan\n\nThe second, written offline.\n') }]);
    await until(() => /kept on this device and sent when it answers/.test(document.getElementById('gate').textContent), null, 10000)
      .then(() => check(true, 'the new version is kept on this device, to go beside the old one when the hub answers'), async () => check(false, 'the new version is kept on this device  [' + (await p.evaluate(() => document.getElementById('gate').textContent)).slice(0, 300) + ']'));
    await p.evaluate(() => document.querySelector('#gate button.main')?.click());
  }

  // The app closed and opened again, the hub still off: all of it is still here, and opens.
  await start();
  w = await waiting();
  check(w.pending.length === 5 && w.outbox.filter((k) => k === 'upload').length === 2, `after a reload, still held (${w.pending.join(', ')} | ${w.outbox.join(',')})`);
  const opens = async (path, re, what) => {
    try { await p.goto(base + '/?doc=' + encodeURIComponent(path)); await until((r) => new RegExp(r).test(document.querySelector('#panes article')?.textContent || ''), re.source, 20000); check(true, what); }
    catch { check(false, what + '  [' + ((await p.evaluate(() => document.getElementById('panes')?.innerText.slice(0, 160)).catch(() => '')) || '').replace(/\s+/g, ' ') + ']'); }
  };
  await opens('Held trip/day 2/b.md', /The hills/, 'with the hub off, a file of the folder held opens from this device');
  await opens('updates/plan 2.md', /written offline/, 'and so does the new version held');
  const marked = await p.evaluate(() => document.querySelectorAll('#tree .st.wait').length);
  check(marked >= 1, `the held files are marked as waiting in the list (${marked} marks)`);

  // The hub back: nothing pressed.
  await startHub();
  const onHub = (n) => { try { return readFileSync(join(ws, n), 'utf8'); } catch { return null; } };
  const arrived = () => files.filter(([rel]) => rel !== 'dup.md').every(([rel, text]) => onHub('Held trip/' + rel) === text) && onHub('updates/plan 2.md')?.includes('written offline');
  for (let i = 0; i < 160 && !arrived(); i++) await p.waitForTimeout(250);
  check(arrived(), 'once the hub is back, every file held is on it, as it was, without anything pressed');
  check(onHub('updates/plan.md') === '# Plan\n\nThe first.\n', 'the file updated was not written over: the new one is beside it');
  check(onHub('Held trip/dup.md') === null, 'the file the hub had elsewhere was not written again');
  let cfg = null;
  const of = (t) => (cfg?.tags?.find((g) => g.tag.toLowerCase() === t)?.items || []).map((x) => x.target).sort().join();
  const done = () => onHub('Held trip/FRONTPAGE.md') && of('held-trip').includes('Held%20trip/') && of('held-trip').includes('elsewhere/dup-held.md') && (cfg?.alike?.same || []).some((s) => s.includes('updates/plan.md') && s.includes('updates/plan 2.md'));
  for (let i = 0; i < 80 && !done(); i++) { await p.waitForTimeout(250); cfg = await fetch(base + '/api/config').then((r) => r.json()).catch(() => null); }
  check(/Trip notes/.test(onHub('Held trip/FRONTPAGE.md') || ''), 'the folder has its front page, a copy of its readme, as the dialog had it');
  check(of('held-trip').includes('Held%20trip/') && of('held-trip').includes('elsewhere/dup-held.md'), `its tag holds the folder, and the copy the hub had elsewhere where it is (${of('held-trip')})`);
  check((cfg?.alike?.same || []).some((s) => s.includes('updates/plan.md') && s.includes('updates/plan 2.md')), 'the new version and the old are said to be versions of one document');
  for (let i = 0; i < 40 && (await waiting()).outbox.length; i++) await p.waitForTimeout(250);
  w = await waiting();
  check(!w.outbox.length && !w.pending.length, `nothing is left waiting (${w.outbox.join(',')})`);
  const refusedNow = await p.evaluate(async () => { const { store } = await import('/local.js'); return store.get('refused:' + store.get('hub:config')?.root) || []; });
  check(!refusedNow.length, `nothing was refused (${JSON.stringify(refusedNow).slice(0, 200)})`);
  await ctx.close();
  await stopHub();
  for (const d of ['Held trip', 'updates', 'elsewhere']) rmSync(join(ws, d), { recursive: true, force: true });   // the runs after this one keep the sample as it was
}
// Pages scanned into a PDF (openScan in app.js, js/scan.js): with the hub in reach, two photos of printed pages chosen
// through the scan button are made one PDF whose words are its text, and text recognition is kept on this device on
// the way; then with the hub's process stopped, two photos added through "add files" are offered as a scan, made one
// PDF with their words recognised here, held to be sent, opened with their words selectable, and sent once the hub is
// back. The photos are drawn by the page itself (a canvas, as a JPEG), so the test needs no picture files.
async function scanned(name, userAgent) {
  label = name;
  rmSync(join(work, 'state'), { recursive: true, force: true });
  rmSync(join(ws, 'inbox'), { recursive: true, force: true });
  await startHub();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'allow', ...(userAgent ? { userAgent } : {}) });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  const until = (fn, arg, timeout = 15000) => p.waitForFunction(fn, arg, { timeout });
  const start = async (doc) => { await p.goto(base + (doc ? '/?doc=' + encodeURIComponent(doc) : '/')); await until(() => document.querySelector('#tree .file, #tree summary'), null, 20000); };
  await start();
  await p.evaluate(() => navigator.serviceWorker.ready);
  if (!(await p.evaluate(() => !!navigator.serviceWorker.controller))) await start();
  // What draws a PDF, kept (as in addedOffline): a PDF opened once with the hub in reach.
  await p.goto(base + '/?doc=' + encodeURIComponent('kept/paper.pdf'));
  await until(() => document.querySelector('.pdfpage canvas'), null, 20000).catch(() => {});
  await start();
  // Two photos of printed pages, a little grey and tilted light, as a phone takes them.
  const photos = await p.evaluate(async () => {
    const page = async (lines) => {
      const c = document.createElement('canvas'); c.width = 1200; c.height = 1600;
      const g = c.getContext('2d'); g.fillStyle = '#d9d4c8'; g.fillRect(0, 0, 1200, 1600); g.fillStyle = '#222'; g.font = '44px serif';
      lines.forEach((l, i) => g.fillText(l, 100, 200 + i * 70));
      const b = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.85));
      return [...new Uint8Array(await b.arrayBuffer())];
    };
    return [await page(['Chapter three: hash tables', 'A hash table maps keys to values', 'by computing an index from each key.']), await page(['Collisions are resolved by chaining', 'or by open addressing, which probes', 'the next free slot in the array.'])];
  });
  const asFiles = (prefix) => photos.map((b, i) => ({ name: `${prefix}${i + 1}.jpg`, mimeType: 'image/jpeg', buffer: Buffer.from(b) }));
  const pdfWords = async (path) => {
    const pdfjs = await import(pathToFileURL(join(hubDir, 'node_modules/pdfjs-dist/legacy/build/pdf.mjs')).href);
    const doc = await pdfjs.getDocument({ data: new Uint8Array(readFileSync(path)), verbosity: 0 }).promise;
    let text = '';
    for (let i = 1; i <= doc.numPages; i++) text += (await (await doc.getPage(i)).getTextContent()).items.map((x) => x.str).join(' ') + '\n';
    const n = doc.numPages;
    await doc.destroy();
    return { n, text };
  };
  const make = async (title) => {
    await p.fill('#gate label:has-text("Name") input', title);
    await p.evaluate(() => [...document.querySelectorAll('#gate button')].find((b) => b.textContent === 'Make the PDF').click());
  };

  // With the hub in reach: the scan button, two photos chosen.
  await p.evaluate(() => document.getElementById('scanBtn').click());
  await until(() => /Scan pages/.test(document.querySelector('#gate h2')?.textContent || ''));
  const [chooser] = await Promise.all([p.waitForEvent('filechooser'), p.evaluate(() => [...document.querySelectorAll('#gate button')].find((b) => b.textContent.startsWith('Choose photos')).click())]);
  await chooser.setFiles(asFiles('online '));
  await until(() => document.querySelectorAll('#gate ol.scanPages li').length === 2);
  check(true, 'the scan lists the two photos chosen as its pages');
  await make('Online scan');
  const onHub = (n) => { try { return readFileSync(join(ws, 'inbox', n)); } catch { return null; } };
  for (let i = 0; i < 240 && !onHub('Online scan.pdf'); i++) await p.waitForTimeout(250);
  const online = onHub('Online scan.pdf') ? await pdfWords(join(ws, 'inbox', 'Online scan.pdf')) : { n: 0, text: '' };
  check(online.n === 2 && /hash table/i.test(online.text) && /open addressing/i.test(online.text), `with the hub in reach: one PDF of two pages is on the hub, its words recognised as its text (${online.n} pages; ${JSON.stringify(online.text.slice(0, 80))})`);
  const kept = await p.evaluate(async () => { const { ocrFiles } = await import('/js/scan.js'); const c = await caches.open('hub-shell-v1'); return Promise.all(ocrFiles().map(async (f) => !!(await c.match(f)))); });
  check(kept.length === 4 && kept.every(Boolean), `text recognition is kept on this device after the first scan (${JSON.stringify(kept)})`);
  await until(() => !document.querySelector('#tree .st.wait'), null, 15000).catch(() => {});
  await p.waitForTimeout(1000);

  // The hub's process stopped: photos added through "add files" are offered as a scan.
  await stopHub();
  await start('README.md');
  await p.setInputFiles('#fileInput', asFiles('offline '));
  await until(() => document.querySelectorAll('#gate .upFile').length === 2 && /^Photos:/.test(document.querySelector('#gate p.sub')?.textContent || ''));   // the files dialog (12 November 2026), which says they are photos
  await p.evaluate(() => [...document.querySelectorAll('#gate button')].find((b) => b.textContent.startsWith('Make one PDF')).click());
  await until(() => document.querySelectorAll('#gate ol.scanPages li').length === 2);
  await until(() => /Text recognition/.test(document.getElementById('gate').innerText)).catch(() => {});
  const says = await p.evaluate(() => document.getElementById('gate').innerText);
  check(/kept on this device: it works with the hub out of reach/.test(says), `with the hub off, the scan says text recognition is kept here (${JSON.stringify(says.replace(/\s+/g, ' ').slice(0, 400))})`);
  await make('Offline scan');
  const waiting = () => p.evaluate(async () => { const { store } = await import('/local.js'); return (store.get('pending:' + store.get('hub:config')?.root) || []).map((f) => f.path); });
  for (let i = 0; i < 240 && !(await waiting()).includes('inbox/Offline scan.pdf'); i++) await p.waitForTimeout(250);
  check((await waiting()).includes('inbox/Offline scan.pdf'), `with the hub off, the PDF made is held on this device to be sent (${(await waiting()).join(', ')})`);
  const said = await p.evaluate(() => document.getElementById('net')?.innerText || '');
  check(/Scanned “Offline scan\.pdf”: 2 pages, .*words recognised/.test(said), `and the reader says what was made (${JSON.stringify(said.replace(/\s+/g, ' ').slice(0, 200))})`);
  try {
    await p.goto(base + '/?doc=' + encodeURIComponent('inbox/Offline scan.pdf'));
    await until(() => document.querySelector('.pdfpage canvas') && /hash table/i.test(document.querySelector('.pdftext')?.textContent || ''), null, 30000);
    check(true, 'with the hub off, after a reload, the scanned PDF opens and its recognised words are its text');
    // A page as photographed (a new page's default) is drawn as it is, sharpened, never recoloured or turned inside out
    // (scanLooksOf; 1 December 2026: blocky dark patches over a photographed page under a dark theme).
    const look = await until(() => { const h = document.querySelector('.pdfpage'); return h?.querySelector('canvas') && h.classList.contains('asPhoto') && { recoloured: h.classList.contains('recoloured'), filter: getComputedStyle(h).filter }; }, null, 15000).then((x) => x.jsonValue()).catch(() => null);
    check(look && !look.recoloured && look.filter === 'none', `with the hub off, a scan's page as photographed is drawn as it is, not in the theme's colours (${JSON.stringify(look)})`);
  } catch { check(false, 'with the hub off, after a reload, the scanned PDF opens and its recognised words are its text  [' + ((await p.evaluate(() => document.getElementById('panes')?.innerText.slice(0, 160)).catch(() => '')) || '').replace(/\s+/g, ' ') + ']'); }

  // Page after page, still with the hub off (14 November 2026): a photo from "Take a photo" is shown by itself with
  // "Scan next page" and "Finish document"; a second is taken, taken again ("Retake"), and the document finished: one
  // PDF of the two, as photographed (the default now, whatever an older scan left as the clean-up kept), under the name
  // the dialog gave it, held here, opened from here.
  await start('README.md');
  await p.evaluate(async () => { const { store } = await import('/local.js'); store.set('scanDefaults', { clean: 'scan', ocr: true, keep: true }); });
  await p.evaluate(() => document.getElementById('scanBtn').click());
  await until(() => /Scan pages/.test(document.querySelector('#gate h2')?.textContent || ''));
  const defClean = await p.evaluate(() => document.querySelector('#gate .scanDefaults select')?.value);
  check(defClean === 'none', `a new page starts as photographed, whatever a scan made before left as its clean-up (${defClean})`);
  const gateBtn = (t) => p.evaluate((l) => [...document.querySelectorAll('#gate button')].find((x) => x.textContent === l && !x.disabled).click(), t);
  const shoot = async (button, file) => { const [fc] = await Promise.all([p.waitForEvent('filechooser'), gateBtn(button)]); await fc.setFiles([file]); return fc; };
  const stepSays = () => p.evaluate(() => document.querySelector('#gate .scanStep .nm')?.textContent || '');
  const fc1 = await shoot('Take a photo', asFiles('step ')[0]);
  await until(() => document.querySelector('#gate .scanStep'));
  check(!fc1.isMultiple() && (await stepSays()) === 'Page 1 of 1', `a photo taken is shown by itself, one at a time (${await stepSays()})`);
  const offered = await p.evaluate(() => [...document.querySelectorAll('#gate .scanStep button')].map((x) => x.textContent).filter((t) => /page|document|Retake/i.test(t)));
  check(['Scan next page', 'Finish document', 'Retake'].every((t) => offered.includes(t)), `with “Scan next page”, “Finish document” and “Retake” under it (${offered.join(', ')})`);
  await shoot('Scan next page', asFiles('step ')[0]);
  await until(() => /Page 2 of 2/.test(document.querySelector('#gate .scanStep .nm')?.textContent || ''));
  check(true, '“Scan next page” takes the second, shown as page 2 of 2');
  await shoot('Retake', asFiles('step ')[1]);
  await until(() => /step 2\.jpg/.test(document.querySelector('#gate ol.scanPages li:nth-child(2) .nm')?.textContent || ''));
  check((await stepSays()) === 'Page 2 of 2' && (await p.evaluate(() => document.querySelectorAll('#gate ol.scanPages li').length)) === 2, `“Retake” puts a new photo in that page's place: still two pages (${await stepSays()})`);
  const stepName = await p.evaluate(() => document.querySelector('#gate label input[type=text]')?.value || '');
  await gateBtn('Finish document');
  const stepPath = `inbox/${stepName}.pdf`;
  for (let i = 0; i < 240 && !(await waiting()).includes(stepPath); i++) await p.waitForTimeout(250);
  check(/^Scan \d{4}-/.test(stepName) && (await waiting()).includes(stepPath), `with the hub off, “Finish document” makes one PDF, held on this device to be sent (${(await waiting()).join(', ')})`);
  const stepSaid = await p.evaluate(() => document.getElementById('net')?.innerText || '');
  check(/Scanned “Scan [^”]*\.pdf”: 2 pages, .*words recognised/.test(stepSaid), `and the reader says it has two pages (${JSON.stringify(stepSaid.replace(/\s+/g, ' ').slice(0, 160))})`);
  try {
    await p.goto(base + '/?doc=' + encodeURIComponent(stepPath));
    await until(() => document.querySelectorAll('.pdfpage').length === 2 && /hash table/i.test(document.querySelector('.pdftext')?.textContent || ''), null, 30000);
    check(true, 'with the hub off, after a reload, it opens from this device: two pages, the first one\'s words its text');
  } catch { check(false, 'with the hub off, after a reload, it opens from this device: two pages, the first one\'s words its text'); }

  // The hub back: the PDF is sent by itself, the words in it as they were made here.
  await startHub();
  for (let i = 0; i < 160 && !onHub('Offline scan.pdf'); i++) await p.waitForTimeout(250);
  for (let i = 0; i < 160 && !onHub(stepName + '.pdf'); i++) await p.waitForTimeout(250);
  const stepHub = onHub(stepName + '.pdf') ? await pdfWords(join(ws, 'inbox', stepName + '.pdf')) : { n: 0, text: '' };
  const stepMade = stepHub.n ? await p.evaluate(async (pth) => {
    const { readScan } = await import('/js/scan.js'), sc = await readScan(await (await fetch('/raw/' + pth.split('/').map(encodeURIComponent).join('/'))).blob());
    return sc ? sc.pages.map((x) => ({ clean: x.clean, own: x.original === x.jpeg })) : null;
  }, stepPath).catch(() => null) : null;
  check(stepHub.n === 2 && /hash table/i.test(stepHub.text) && /next free slot/i.test(stepHub.text), `once the hub is back, the document scanned page after page is on it, the retaken page its second (${stepHub.n} pages)`);
  check(stepMade?.length === 2 && stepMade.every((x) => x.clean === 'none' && x.own), `its pages as photographed, each its own photo as taken, not held twice (${JSON.stringify(stepMade)})`);
  const offline = onHub('Offline scan.pdf') ? await pdfWords(join(ws, 'inbox', 'Offline scan.pdf')) : { n: 0, text: '' };
  check(offline.n === 2 && /next free slot/i.test(offline.text), `once the hub is back, the PDF scanned offline is on it, with its words (${offline.n} pages)`);
  // From the hub, not kept here: the recipe read by a few requests for its pieces, the page as photographed as it is.
  await p.goto(base + '/?doc=' + encodeURIComponent('inbox/Online scan.pdf'));
  const fromHub = await until(() => { const h = document.querySelector('.pdfpage'); return h?.querySelector('canvas') && { photo: h.classList.contains('asPhoto'), recoloured: h.classList.contains('recoloured') }; }, null, 30000).then((x) => x.jsonValue()).catch(() => null);
  check(fromHub?.photo && !fromHub.recoloured, `from the hub, a scan's page as photographed is drawn as it is (${JSON.stringify(fromHub)})`);
  await ctx.close();
  await stopHub();
  rmSync(join(ws, 'inbox'), { recursive: true, force: true });
}
// A scan made with settings for each page, then edited (TODO.md, "Scanning, next", item 3): three photos, the first
// photographed sideways and turned once in the dialog, the second left as photographed (in colour), each with a note on
// its words; then "edit scan": a fourth photo added and moved first, the second page taken out, the third cleaned up as
// black and white from its photo as taken. The hub's file is replaced at the same path, its pages and words as asked,
// and each note follows its page (the one on the page taken out is said so); "undo edit" puts the file and the notes
// back. Then, with the hub's process stopped, an edit (a page moved) is kept here, opens from here after a reload, and
// reaches the hub with its notes once it is back.
async function editedScan(name, userAgent) {
  label = name;
  rmSync(join(work, 'state'), { recursive: true, force: true });
  rmSync(join(ws, 'inbox'), { recursive: true, force: true });
  writeFileSync(join(ws, 'notes', 'notes.json'), '[]\n');
  await startHub();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'allow', ...(userAgent ? { userAgent } : {}) });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  const until = (fn, arg, timeout = 15000) => p.waitForFunction(fn, arg, { timeout });
  const start = async (doc) => { await p.goto(base + (doc ? '/?doc=' + encodeURIComponent(doc) : '/')); await until(() => document.querySelector('#tree .file, #tree summary'), null, 20000); };
  await start();
  await p.evaluate(() => navigator.serviceWorker.ready);
  if (!(await p.evaluate(() => !!navigator.serviceWorker.controller))) await start();
  await p.goto(base + '/?doc=' + encodeURIComponent('kept/paper.pdf'));
  await until(() => document.querySelector('.pdfpage canvas'), null, 20000).catch(() => {});
  await start();
  // Photos drawn by the page: printed lines on a greyish sheet; `sideways` drawn a quarter turn to the left (as a phone
  // held the wrong way takes it), `colour` on a coloured sheet with a red and a blue block.
  const photos = await p.evaluate(async () => {
    const page = async (lines, { sideways = false, colour = false } = {}) => {
      const c = document.createElement('canvas');
      [c.width, c.height] = sideways ? [1600, 1200] : [1200, 1600];
      const g = c.getContext('2d');
      g.fillStyle = colour ? '#f4e2b8' : '#d9d4c8'; g.fillRect(0, 0, c.width, c.height);
      if (sideways) { g.translate(0, 1200); g.rotate(-Math.PI / 2); }
      if (colour) { g.fillStyle = '#d02020'; g.fillRect(100, 600, 400, 400); g.fillStyle = '#2040d0'; g.fillRect(600, 600, 400, 400); }
      g.fillStyle = '#222'; g.font = '44px serif';
      lines.forEach((l, i) => g.fillText(l, 100, 200 + i * 70));
      const b = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.85));
      return [...new Uint8Array(await b.arrayBuffer())];
    };
    return [
      await page(['Chapter three: hash tables', 'A hash table maps keys to values', 'by computing an index from each key.'], { sideways: true }),
      await page(['Plate two: the colour figures', 'A red square and a blue square'], { colour: true }),
      await page(['Collisions are resolved by chaining', 'or by open addressing, which probes', 'the next free slot in the array.']),
      await page(['Appendix: a page added later', 'Load factors and resizing the table']),
    ];
  });
  const asFile = (i) => ({ name: `page ${i + 1}.jpg`, mimeType: 'image/jpeg', buffer: Buffer.from(photos[i]) });
  const path = 'inbox/Edit test.pdf', onHub = () => { try { return readFileSync(join(ws, path)); } catch { return null; } };
  const sha = (b) => b && createHash('sha256').update(b).digest('hex');
  const scanLib = await import(pathToFileURL(join(hubDir, 'js', 'scan.js')).href);
  const pdfjs = await import(pathToFileURL(join(hubDir, 'node_modules/pdfjs-dist/legacy/build/pdf.mjs')).href);
  const pagesText = async (bytes) => {
    const doc = await pdfjs.getDocument({ data: new Uint8Array(bytes), verbosity: 0 }).promise, out = [];
    for (let i = 1; i <= doc.numPages; i++) out.push((await (await doc.getPage(i)).getTextContent()).items.map((x) => x.str).join(' '));
    await doc.destroy();
    return out;
  };
  const hubNotes = () => JSON.parse(readFileSync(join(ws, 'notes', 'notes.json'), 'utf8'));
  const unitOf = (id) => hubNotes().find((n) => n.id === id)?.mg?.anchor?.unit;
  const click = (label) => p.evaluate((l) => [...document.querySelectorAll('#gate button')].find((b) => b.getAttribute('aria-label') === l || b.textContent === l).click(), label);
  const rows = () => p.evaluate(() => document.querySelectorAll('#gate ol.scanPages li').length);
  const outboxEmpty = () => p.evaluate(async () => { const { store } = await import('/local.js'); const root = store.get('hub:config')?.root; return !(store.get('outbox:' + root) || []).length && !(store.get('pending:' + root) || []).length; });

  // 1. Made with settings for each page.
  await p.evaluate(() => document.getElementById('scanBtn').click());
  await until(() => /Scan pages/.test(document.querySelector('#gate h2')?.textContent || ''));
  const [chooser] = await Promise.all([p.waitForEvent('filechooser'), p.evaluate(() => [...document.querySelectorAll('#gate button')].find((b) => b.textContent.startsWith('Choose photos')).click())]);
  await chooser.setFiles([asFile(0), asFile(1), asFile(2)]);
  await until(() => document.querySelectorAll('#gate ol.scanPages li').length === 3);
  await click('Turn page 1 a quarter to the right');
  const cleans = await p.evaluate(() => [...document.querySelectorAll('#gate ol.scanPages select')].map((x) => x.value));
  check(cleans.join() === 'none,none,none', `each page starts as photographed (${cleans.join()})`);
  await p.selectOption('#gate select[aria-label="Clean-up of page 3"]', 'scan');   // page 2 is left as photographed
  const keepOn = await p.evaluate(() => [...document.querySelectorAll('#gate label.check')].find((l) => /photos as taken/.test(l.textContent))?.querySelector('input').checked);
  check(keepOn === true, '"Keep the photos as taken" is on by default');
  // The small pictures are the photos themselves, shown by the browser (nothing decoded by the page: an iPhone ended
  // the reader when each was drawn on a canvas), turned and cleaned up by CSS.
  await until(() => [...document.querySelectorAll('#gate ol.scanPages img')].every((i) => i.complete && i.naturalWidth > 0), null, 20000).catch(() => {});
  const thumb = await p.evaluate(() => [...document.querySelectorAll('#gate ol.scanPages img')].map((i) => ({ blob: i.src.startsWith('blob:'), w: i.naturalWidth, h: i.naturalHeight, turn: i.style.transform, filter: i.style.filter })));
  check(thumb[0]?.blob && thumb[0].w === 1600 && thumb[0].turn === 'rotate(90deg)', `the small picture of the turned page is the photo itself, turned a quarter (${JSON.stringify(thumb[0])})`);
  check(thumb[1]?.filter === '' && /grayscale/.test(thumb[2]?.filter || ''), `the page left as photographed is shown in colour, the one cleaned up in grey (${JSON.stringify(thumb.map((t) => t.filter))})`);
  await p.fill('#gate label:has-text("Name") input', 'Edit test');
  await click('Make the PDF');
  for (let i = 0; i < 360 && !onHub(); i++) await p.waitForTimeout(250);
  const first = onHub(), firstSha = sha(first);
  const made = first ? await scanLib.readScan(new Blob([first])) : null;
  const madeText = first ? await pagesText(first) : [];
  check(made?.recipe?.v === 1 && made.pages.length === 3, `the scan is on the hub with its recipe, three pages (${made?.pages.length})`);
  check(made && made.pages[0].turn === 90 && typeof made.pages[0].original === 'object' && made.pages[0].original && made.pages[0].original !== made.pages[0].jpeg && made.pages[0].height > made.pages[0].width, 'page 1: turned a quarter, upright, its photo as taken kept beside it');
  check(/hash table/i.test(madeText[0] || ''), `page 1's words were read upright (${JSON.stringify((madeText[0] || '').slice(0, 60))})`);
  check(made && made.pages[1].clean === 'none' && made.pages[1].original === made.pages[1].jpeg, 'page 2: as photographed, the page its own photo as taken');
  const colour = await p.evaluate(async (pth) => {
    const { readScan } = await import('/js/scan.js'), s = await readScan(await (await fetch('/raw/' + pth.split('/').map(encodeURIComponent).join('/'))).blob());
    const bmp = await createImageBitmap(s.pages[1].jpeg), c = new OffscreenCanvas(bmp.width, bmp.height), g = c.getContext('2d');
    g.drawImage(bmp, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height).data;
    let most = 0;
    for (let i = 0; i < d.length; i += 4 * 97) most = Math.max(most, Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2]));
    return most;
  }, path);
  check(colour > 80, `page 2 is in colour (largest difference between its channels ${colour})`);
  check(/open addressing/i.test(madeText[2] || ''), 'page 3\'s words were read');

  // 2. A note on each page's words, as the reader makes them (the engine's anchor, by page and words).
  const note = async (unit, exact, text) => (await (await fetch(base + '/api/notes', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ doc: path, quote: exact, text, heading: '', headingText: 'page ' + unit, mg: { doc: firstSha, anchor: { unit: 'p' + unit, unitIndex: unit - 1, quote: { exact, prefix: '', suffix: '' } } } }) })).json()).id;
  const n1 = await note(1, 'hash table', 'on page 1'), n2 = await note(2, 'colour figures', 'on page 2'), n3 = await note(3, 'open addressing', 'on page 3');

  // 3. Edited: a page added and moved first, page 2 taken out, page 3 made black and white.
  await start(path);
  await until(() => [...document.querySelectorAll('.viewbar button')].some((b) => b.textContent === 'edit scan'), null, 20000);
  await p.evaluate(() => [...document.querySelectorAll('.viewbar button')].find((b) => b.textContent === 'edit scan').click());
  await until(() => document.querySelectorAll('#gate ol.scanPages li').length === 3, null, 20000);
  check(/Edit scan/.test(await p.evaluate(() => document.querySelector('#gate h2').textContent)), 'edit scan opens the scan\'s three pages');
  const [chooser2] = await Promise.all([p.waitForEvent('filechooser'), p.evaluate(() => [...document.querySelectorAll('#gate button')].find((b) => b.textContent.startsWith('Choose photos')).click())]);
  await chooser2.setFiles([asFile(3)]);
  await until(() => document.querySelectorAll('#gate ol.scanPages li').length === 4);
  for (const i of [4, 3, 2]) await click(`Page ${i} earlier`);
  await click('Take page 3 out');
  await p.selectOption('#gate select[aria-label="Clean-up of page 3"]', 'bw');
  check((await rows()) === 3 && /Appendix|page 4/.test(await p.evaluate(() => document.querySelector('#gate ol.scanPages li .nm').textContent)), 'in the dialog: the new page first, three pages');
  await click('Save the changes');
  for (let i = 0; i < 360 && (sha(onHub()) === firstSha || !(await outboxEmpty())); i++) await p.waitForTimeout(250);
  const second = onHub(), secondSha = sha(second), edited = second ? await scanLib.readScan(new Blob([second])) : null, editedText = second ? await pagesText(second) : [];
  check(secondSha !== firstSha && edited?.pages.length === 3, `the hub's file is replaced at the same path, three pages (${edited?.pages.length})`);
  check(/appendix/i.test(editedText[0] || '') && /hash table/i.test(editedText[1] || '') && /open addressing/i.test(editedText[2] || ''), `its pages in the new order, each with its words (${JSON.stringify(editedText.map((t) => t.slice(0, 24)))})`);
  check(edited && edited.pages[2].clean === 'bw' && edited.pages[1].turn === 90, 'page 3 black and white from its photo as taken; the turned page as it was');
  const ns = hubNotes(), [a1, a2, a3] = [n1, n2, n3].map((id) => ns.find((n) => n.id === id));
  check(a1?.mg?.anchor?.unit === 'p2' && a1.headingText === 'page 2' && a1.mg.doc === secondSha, `the note on the old page 1 is on page 2 now, of this file (${a1?.mg?.anchor?.unit}, ${a1?.headingText})`);
  check(a2?.mg?.anchor?.unit === 'removed' && /taken out/.test(a2.headingText), `the note on the page taken out says so (${a2?.headingText})`);
  check(a3?.mg?.anchor?.unit === 'p3' && a3.quote === 'open addressing' && a3.text === 'on page 3', 'the note on page 3 stays on page 3, its words and text as they were');

  // 4. Undone.
  await start(path);
  await until(() => [...document.querySelectorAll('.viewbar button')].some((b) => b.textContent === 'undo edit' && !b.hidden), null, 20000);
  await p.evaluate(() => [...document.querySelectorAll('.viewbar button')].find((b) => b.textContent === 'undo edit').click());
  for (let i = 0; i < 240 && (sha(onHub()) !== firstSha || !(await outboxEmpty())); i++) await p.waitForTimeout(250);
  check(sha(onHub()) === firstSha, 'undo edit puts back the file as it was, byte for byte');
  check(unitOf(n1) === 'p1' && unitOf(n2) === 'p2' && unitOf(n3) === 'p3', `and the notes where they were (${[n1, n2, n3].map(unitOf)})`);

  // 5. Edited with the hub's process stopped: page 3 moved before page 2.
  await stopHub();
  await start(path);
  await until(() => [...document.querySelectorAll('.viewbar button')].some((b) => b.textContent === 'edit scan'), null, 20000);
  await p.evaluate(() => [...document.querySelectorAll('.viewbar button')].find((b) => b.textContent === 'edit scan').click());
  await until(() => document.querySelectorAll('#gate ol.scanPages li').length === 3, null, 20000);
  await click('Page 3 earlier');
  await click('Save the changes');
  await until(() => document.getElementById('gate').hidden, null, 30000).catch(() => {});
  const waiting = await p.evaluate(async () => { const { store } = await import('/local.js'); return (store.get('pending:' + store.get('hub:config')?.root) || []).map((f) => f.path); });
  check(waiting.includes(path), `with the hub off, the edited scan is kept here to be sent (${waiting.join(', ')})`);
  try {
    await start(path);
    await until(() => /open addressing/i.test(document.querySelectorAll('.pdfpage')[1]?.querySelector('.pdftext')?.textContent || ''), null, 30000);
    check(true, 'after a reload with the hub off, the edited scan opens from this device, its pages in the new order');
  } catch { check(false, 'after a reload with the hub off, the edited scan opens from this device, its pages in the new order'); }
  await startHub();
  for (let i = 0; i < 240 && (sha(onHub()) === firstSha || !(await outboxEmpty())); i++) await p.waitForTimeout(250);
  const third = onHub(), thirdText = third ? await pagesText(third) : [];
  check(sha(third) !== firstSha && /open addressing/i.test(thirdText[1] || '') && /colour figures/i.test(thirdText[2] || ''), 'once the hub is back, the edit made offline replaces its file');
  check(unitOf(n3) === 'p2' && unitOf(n2) === 'p3' && unitOf(n1) === 'p1', `and its notes follow their pages (${[n1, n2, n3].map(unitOf)})`);
  await ctx.close();
  await stopHub();
  rmSync(join(ws, 'inbox'), { recursive: true, force: true });
  writeFileSync(join(ws, 'notes', 'notes.json'), '[]\n');
}
// Links between annotations with the hub's process stopped (10 November 2026): the notes are this device's copy, so a
// link opens in place, is followed to a kept document with the way back, and the note linked to says where from; and a
// link made with the hub off (the picker's rows are this device's notes) is kept here, to be sent.
async function linked(name, userAgent) {
  label = name;
  rmSync(join(work, 'state'), { recursive: true, force: true });
  await startHub();
  const post = (body) => fetch(base + '/api/notes', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json());
  const A = 'README.md', B = 'discrete-math/sources/1-functions-and-proofs.md';
  const target = await post({ doc: B, quote: 'It assumes you know nothing about discrete math.', text: 'the note linked to' });
  const citing = await post({ doc: A, quote: 'A series of self-contained, runnable C lessons.', text: `see [the other one](ann:${target.id})` });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'allow', ...(userAgent ? { userAgent } : {}) });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  const until = (fn, arg, timeout = 15000) => p.waitForFunction(fn, arg, { timeout });
  const start = async (doc) => { await p.goto(base + (doc ? '/?doc=' + encodeURIComponent(doc) : '/')); await until(() => document.querySelector('#tree .file, #tree summary'), null, 20000); };
  const docNow = () => p.evaluate(() => new URLSearchParams(location.search).get('doc'));
  try {
    await start();
    await p.evaluate(() => navigator.serviceWorker.ready);
    if (!(await p.evaluate(() => !!navigator.serviceWorker.controller))) await start();
    // Both documents kept, through the settings' own button.
    await p.click('#mFiles');
    await p.click('#settingsBtn');
    const keep = p.locator('button', { hasText: 'keep all documents' });   // not there when all are kept already
    if (await keep.count()) await keep.first().evaluate((x) => x.click());
    await p.waitForTimeout(200);
    await until(() => { const line = [...document.querySelectorAll('#settings .sub')].find((d) => d.textContent.includes(' documents copied')); const m = line && /(\d+) of (\d+)/.exec(line.textContent); return m && m[1] === m[2]; }, null, 60000);
    await p.waitForTimeout(1000);
    await stopHub();
    // With the hub's process stopped: the page from the service worker (the engine's notes.js and picker with it).
    await start(A);
    await p.tap('#mNotes');
    const chip = `#notes .note[data-id="${citing.id}"] > .text a.lnk`;
    await until((sel) => document.querySelector(sel), chip);
    await p.tap(chip);
    const card = await p.evaluate((id) => { const c = document.querySelector(`#notes .note[data-id="${id}"] .linkCard`); return c && { quote: c.querySelector('.quote')?.textContent, text: c.querySelector('.text')?.textContent.trim(), meta: c.querySelector('.lcMeta')?.textContent }; }, citing.id);
    check(card?.quote === 'It assumes you know nothing about discrete math.' && card.text === 'the note linked to' && /Functions and Proofs/.test(card.meta || ''), `with the hub off, a link opens in place from this device's notes (${JSON.stringify(card)})`);
    await p.tap(`#notes .note[data-id="${citing.id}"] .linkCard .lcGo`);
    await until((id) => document.querySelector(`#panes .pane.active mark[data-note="${id}"]`), target.id, 20000);
    check((await docNow()) === B && await p.evaluate(() => /back to/.test(document.querySelector('#panes .pane.active .wayBar .wayBack')?.textContent || '')), 'followed with the hub off: the kept document opens at the highlight, with the way back');
    await p.tap('#mNotes');
    const line = await until((id) => document.querySelector(`#notes .note[data-id="${id}"] .backLine`)?.textContent, target.id).then((h) => h.jsonValue()).catch(() => '');
    check(line === '↩ linked from 1 note', `and the note linked to says where from (${line})`);
    await p.tap(`#notes .note[data-id="${target.id}"] .backLine`);
    check(await p.evaluate(([id, from]) => document.querySelector(`#notes .note[data-id="${id}"] .backLinks .linkCard`)?.dataset.id === from, [target.id, citing.id]), 'opened, it is the note that links to it, in the same card');
    // A link made with the hub off: "link" on the note, the picker's rows from this device's notes.
    await p.evaluate((id) => [...document.querySelectorAll(`#notes .note[data-id="${id}"] > .meta button`)].find((b) => b.textContent === 'link').click(), target.id);
    await until(() => document.querySelector('.mg-picker:not([hidden]) .mg-pk-row'));
    await p.tap('.mg-picker .mg-pk-row');
    await until((id) => document.querySelector(`#notes .note[data-id="${id}"] > .text a.lnk`), target.id);
    const kept = await p.evaluate(async ([id, to]) => { const { store } = await import('/local.js'); const root = store.get('hub:config')?.root; const n = (store.get('notes:' + root) || []).find((x) => x.id === id); return { text: n?.text, waiting: (store.get('outbox:' + root) || []).length }; }, [target.id, citing.id]);
    check(kept.text === `the note linked to [see the other one](ann:${citing.id})` && kept.waiting >= 1, `a link made with the hub off is kept on this device, waiting to be sent (${JSON.stringify(kept)})`);
    // Back along the link, still off; and once the hub is back the link reaches it.
    await p.tap('#panes .pane.active .wayBar .wayBack');   // the drawer went when the picker came
    await until((d) => new URLSearchParams(location.search).get('doc') === d, A, 20000);
    check(true, 'the way back returns to the first document, with the hub off');
    await startHub();
    let onHub = '';
    for (let i = 0; i < 120 && !onHub.includes('ann:' + citing.id); i++) { await p.waitForTimeout(250); onHub = JSON.parse(readFileSync(join(ws, 'notes', 'notes.json'), 'utf8')).find((n) => n.id === target.id)?.text || ''; }
    check(onHub.includes(`(ann:${citing.id})`), 'once the hub is back, the link made offline is sent to it');
  } catch (e) { check(false, 'links with the hub off: ' + e.message.split('\n')[0]); }
  await ctx.close();
  if (server.exitCode === null) await stopHub();
  writeFileSync(join(ws, 'notes', 'notes.json'), '[]\n');
}
// The workspace's front page stays on this device (12 November 2026): copied without being asked, read back, offered
// nowhere for removal, and its mark opens the connection's flyout, which says the server is reachable, then (the hub's
// process stopped) that it is not and when it last answered; and the front page still opens.
async function pinned(name, userAgent) {
  label = name;
  rmSync(join(work, 'state'), { recursive: true, force: true });
  await startHub();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'allow', ...(userAgent ? { userAgent } : {}) });
  ctx.setDefaultTimeout(15000);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  const until = (fn, arg, timeout = 15000) => p.waitForFunction(fn, arg, { timeout });
  const start = async (doc) => { await p.goto(base + (doc ? '/?doc=' + encodeURIComponent(doc) : '/')); await until(() => document.querySelector('#tree .file, #tree summary'), null, 20000); };
  const front = () => p.evaluate(async () => { const { store } = await import('/local.js'); return store.get('hub:config')?.front; });
  const copied = (path) => p.evaluate(async (path) => { const { store, idb } = await import('/local.js'); const rec = await idb.get('docs', store.get('hub:config')?.root + '|' + path); return typeof rec?.text === 'string' && rec.text.length > 0; }, path);
  const menu = async () => { await p.tap('#mMore'); await until(() => !document.getElementById('itemMenu').hidden, null, 5000); return p.evaluate(() => [...document.querySelectorAll('#itemMenu button')].map((b) => b.textContent)); };
  const fly = async (want) => { await until((w) => { const f = document.getElementById('statusFly'); const t = f?.innerText.replace(/\s+/g, ' ') || ''; return f && !f.hidden && new RegExp(w).test(t) && !/checking…/.test(t); }, want, 15000); return p.evaluate(() => document.getElementById('statusFly').innerText.replace(/\s+/g, ' ')); };
  try {
    await start();
    await p.evaluate(() => navigator.serviceWorker.ready);
    if (!(await p.evaluate(() => !!navigator.serviceWorker.controller))) await start();
    const path = await front();
    check(!!path, `the workspace has a front page (${path})`);
    await start(path);
    let here = false;
    for (let i = 0; i < 40 && !(here = await copied(path)); i++) await p.waitForTimeout(250);
    check(here, 'the front page is copied to this device without being asked, and reads back');
    const lines = await menu();
    check(!lines.some((l) => /^Remove from this device/.test(l)) && lines.some((l) => /^Always on this device/.test(l)), `its ⋯ menu offers no removal, and says it stays (${lines.filter((l) => /device/.test(l)).join(' | ')})`);
    await p.evaluate(() => [...document.querySelectorAll('#itemMenu button')].find((b) => /^Always on this device/.test(b.textContent)).click());
    const on = await fly('Server connected');
    check(/This device online/.test(on) && /Last connected now/.test(on) && /always stays on this device/.test(on), `pressed, a flyout says the device is online, the server connected, last connected now (${on})`);
    const box = await p.evaluate(() => { const r = document.getElementById('statusFly').getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom }; });
    check(box.l >= 0 && box.r <= 390 && box.t >= 0 && box.b <= 844, `and fits on the phone's screen (${JSON.stringify(box)})`);
    await p.tap('#statusFly .sfX');
    check(await p.evaluate(() => document.getElementById('statusFly').hidden), 'its × closes it');
    // The line under the library's title: no "remove the copies", the mark instead.
    const top = await p.evaluate(() => { const t = document.querySelector('#panes .pane.active .keepTop'); return { text: t?.innerText.replace(/\s+/g, ' ') || '', mark: !!t?.querySelector('.pinB') }; });
    check(!/remove the copies/.test(top.text) && top.mark, `the line under its title has the connection's mark, not "remove the copies" (${top.text})`);
    // The front page's pictures (24 November 2026, asked): each kept by itself, read back, and not offered for removal.
    const pic = 'kept/photo.png';
    const setPics = await p.evaluate(async (pic) => (await fetch('/api/config', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ frontPics: [pic] }) })).status, pic);
    await start();
    const blobHere = () => p.evaluate(async (path) => { const { store, idb } = await import('/local.js'); const rec = await idb.get('docs', store.get('hub:config')?.root + '|' + path); return rec?.blob?.size || 0; }, pic);
    let picSize = 0;
    for (let i = 0; i < 60 && !(picSize = await blobHere()); i++) await p.waitForTimeout(250);
    check(setPics === 200 && picSize > 0, `a picture chosen for the front page is kept on this device by itself, and reads back (${setPics}, ${picSize} bytes)`);
    await stopHub();
    await start(path);
    await until(() => document.querySelector('#panes article h1'), null, 20000).then(() => check(true, 'with the hub\'s process stopped, the front page opens from this device'), () => check(false, 'with the hub\'s process stopped, the front page opens from this device'));
    await p.tap('#panes .pane.active .keepTop .pinB');
    const off = await fly('Server not reachable');
    check(/Last connected (just now|a minute ago|\d+ minutes ago)/.test(off) && /always stays on this device/.test(off), `the flyout says the server is not reachable, and when it last answered (${off})`);
    await p.tap('#statusFly .sfX');
    // Its folders are panels that open where they are (14 November 2026): with the hub stopped, one still opens to its
    // cards. Since 5 December 2026 only with the settings' "show the storage folders" on.
    const panel = '#panes .pane.active .library summary[data-folder="kept"]';
    check(!(await p.$(panel)), 'the short front page lists no folder');
    await foldersOn(p);
    await until((q) => document.querySelector(q), panel);
    await p.tap(panel + ' .fwords');
    await until((q) => document.querySelector(q).parentElement.querySelector('.thumbs.inner .thumb[data-path="kept/paper.pdf"]'), panel).then(() => check(true, 'with the hub off, a folder on the front page opens where it is, its files as cards'), () => check(false, 'with the hub off, a folder on the front page opens where it is, its files as cards'));
    await p.tap(panel + ' .fwords');
    const lines2 = await menu();
    check(!lines2.some((l) => /^Remove from this device/.test(l)), 'with the hub off, its menu still offers no removal');
    await start(pic);
    await until(() => document.querySelector('#panes .pane.active img'), null, 20000).then(() => check(true, 'with the hub off, the front page\'s picture opens from this device'), () => check(false, 'with the hub off, the front page\'s picture opens from this device'));
    const mark = await p.evaluate(() => [...document.querySelectorAll('#panes .pane.active .pinB, #panes .pane.active .keepB')].map((e) => ({ pin: e.classList.contains('pinB'), title: e.title || e.getAttribute('aria-label') || '' })));
    check(mark.length && mark.every((m) => m.pin && /Always on this device/.test(m.title)), `its keep button is the mark that it stays, never one that removes (${JSON.stringify(mark)})`);
    check(await blobHere() > 0, 'and its copy is still there');
  } catch (e) { check(false, 'the front page kept: ' + e.message.split('\n')[0]); }
  await ctx.close();
  if (server.exitCode === null && server.signalCode === null) await stopHub();   // stopped above: it ended by a signal
}
// Folders are not a grouping (5 December 2026, asked: "I want the only grouping to be tags and collections and Kinds"):
// a folder uploaded under a tag is kept through the tag's own "keep all of it", each file read back from this device;
// then, the hub's process stopped, the tag's page lists the files in it (those of the folder inside it too), no folder
// as a line or a tile, the file list has no folders, and a file deep in the folder opens from this device.
async function flatOff(name, userAgent) {
  label = name;
  rmSync(join(work, 'state'), { recursive: true, force: true });
  rmSync(join(ws, '.hub.tags.json'), { force: true });
  mkdirSync(join(ws, 'flatpack', 'inner'), { recursive: true });
  writeFileSync(join(ws, 'flatpack', 'first.md'), '# First of the pack\n\nFirst words.\n');
  writeFileSync(join(ws, 'flatpack', 'second.md'), '# Second of the pack\n\nSecond words.\n');
  writeFileSync(join(ws, 'flatpack', 'inner', 'deep.md'), '# Deep in the pack\n\nDeep words, kept on this device.\n');
  await startHub();
  const json = (path, method, body) => fetch(base + path, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json());
  await json('/api/config', 'PUT', { tags: [{ tag: 'flat', ts: Date.now(), items: [{ label: 'flatpack/', target: 'flatpack/', ts: Date.now() }] }] });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'allow', ...(userAgent ? { userAgent } : {}) });
  ctx.setDefaultTimeout(15000);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  const until = (fn, arg, timeout = 15000) => p.waitForFunction(fn, arg, { timeout });
  const start = async (doc) => { await p.goto(base + (doc ? '/?doc=' + encodeURIComponent(doc) : '/')); await until(() => document.querySelector('#tree .file, #tree summary'), null, 20000); };
  const copied = (path) => p.evaluate(async (path) => { const { store, idb } = await import('/local.js'); const rec = await idb.get('docs', store.get('hub:config')?.root + '|' + path); return typeof rec?.text === 'string' && rec.text.length > 0; }, path);
  const files = ['flatpack/first.md', 'flatpack/second.md', 'flatpack/inner/deep.md'];
  const look = () => p.evaluate(() => {
    const a = document.querySelector('#panes .pane.active article');
    return { rows: [...a.querySelectorAll('.tagItems tbody tr')].map((r) => r.dataset.path || 'folder ' + r.dataset.folder).sort(), says: a.querySelector('p.sub')?.textContent || '',
      nav: [...document.querySelectorAll('#tree summary[data-folder]')].map((x) => x.dataset.folder).filter((f) => f !== 'inbox' && f !== 'devbox:console'), section: !!document.querySelector('#tree summary[data-name="Folders"]') };
  });
  try {
    await start('tag:flat/');
    await p.evaluate(() => navigator.serviceWorker.ready);
    if (!(await p.evaluate(() => !!navigator.serviceWorker.controller))) await start('tag:flat/');
    await until(() => document.querySelectorAll('#panes .pane.active .tagItems tbody tr').length === 3);
    const on = await look();
    check(on.rows.join() === [...files].sort().join() && /^3 under it/.test(on.says), `a folder under a tag: its page lists the files in it, the ones in a folder inside it too, and counts them (${on.rows} · ${on.says})`);
    check(!on.nav.length && !on.section, `the file list has no folder and no Folders section (${JSON.stringify(on.nav)})`);
    await p.evaluate(() => [...document.querySelectorAll('#panes .pane.active article button')].find((b) => /^keep all of it on this device/.test(b.textContent)).click());
    let here = false;
    for (let i = 0; i < 80 && !here; i++) { here = (await Promise.all(files.map(copied))).every(Boolean); if (!here) await p.waitForTimeout(250); }
    check(here, 'the tag\'s "keep all of it" keeps every file of the folder, each read back from this device');
    await p.waitForTimeout(500);
    await stopHub();
    await start('tag:flat/');
    await until(() => document.querySelectorAll('#panes .pane.active .tagItems tbody tr').length === 3, null, 20000);
    const off = await look();
    check(off.rows.join() === [...files].sort().join() && !off.rows.some((r) => r.startsWith('folder ')) && !off.nav.length && !off.section, `with the hub off: the same three files, no line for the folder, none in the file list (${off.rows})`);
    await p.evaluate(() => [...document.querySelectorAll('#panes .pane.active .viewAs button')].find((b) => b.textContent === 'cards').click());
    await until(() => document.querySelectorAll('#panes .pane.active .tagItems > .thumbs > .thumb').length === 3);
    const cards = await p.evaluate(() => { const a = document.querySelector('#panes .pane.active article'); return { tiles: a.querySelectorAll('.tagItems .thumb.lying').length, cards: a.querySelectorAll('.tagItems > .thumbs > .thumb').length, wide: document.documentElement.scrollWidth > innerWidth + 1 }; });
    check(cards.tiles === 0 && cards.cards === 3 && !cards.wide, `as cards: a card for each file, no tile lying down, nothing wider than the phone (${JSON.stringify(cards)})`);
    if (shots) await p.screenshot({ path: join(shots, 'tag-folder-as-files-server-off-phone.png') });
    await p.evaluate(() => document.querySelector('#panes .pane.active .tagItems .thumb[data-path="flatpack/inner/deep.md"]').click());
    await until(() => /Deep words, kept on this device/.test(document.querySelector('#panes .pane.active article')?.textContent || ''), null, 20000).then(() => check(true, 'a file deep in the folder opens from this device, pressed on the tag\'s page'), () => check(false, 'a file deep in the folder opens from this device, pressed on the tag\'s page'));
    const way = await p.evaluate(() => [...document.querySelectorAll('#panes .pane.active nav.crumbs :is(a, button)')].map((x) => x.textContent.trim()));
    check(!way.some((w) => w === 'flatpack' || w === 'inner'), `over its title no folder is a step of the way (${way})`);
  } catch (e) { check(false, 'folders are not a grouping: ' + e.message.split('\n')[0]); }
  await ctx.close();
  if (server.exitCode === null && server.signalCode === null) await stopHub();
  rmSync(join(ws, 'flatpack'), { recursive: true, force: true });
  rmSync(join(ws, '.hub.tags.json'), { force: true });
}
// Sheets with the hub's process stopped (13 November 2026): the documents a sheet draws from are kept through its own
// line, each read back from this device before the sheet says so; then, the hub stopped, the sheet opens from what
// this device holds (the notes and the settings are its copies), a passage pressed opens its kept document at the
// highlight with the way back, and a sheet made with the hub off is kept here and sent once the hub answers.
async function sheetsOff(name, userAgent) {
  label = name;
  rmSync(join(work, 'state'), { recursive: true, force: true });
  await startHub();
  const json = (path, method, body) => fetch(base + path, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json());
  const A = 'README.md', B = 'discrete-math/sources/1-functions-and-proofs.md';
  const onB = await json('/api/notes', 'POST', { doc: B, quote: 'It assumes you know nothing about discrete math.', text: 'a note on the second' });
  await json('/api/notes', 'POST', { doc: A, quote: 'A series of self-contained, runnable C lessons.', text: '' });
  const before = (await fetch(base + '/api/config').then((r) => r.json())).sheets || [];
  await json('/api/config', 'PUT', { sheets: [...before, { id: 'sOff', name: 'Kept sheet', ts: Date.now(), rule: {}, group: 'doc' }] });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'allow', ...(userAgent ? { userAgent } : {}) });
  ctx.setDefaultTimeout(15000);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  const until = (fn, arg, timeout = 15000) => p.waitForFunction(fn, arg, { timeout });
  const start = async (doc) => { await p.goto(base + (doc ? '/?doc=' + encodeURIComponent(doc) : '/')); await until(() => document.querySelector('#tree .file, #tree summary'), null, 20000); };
  const copied = (path) => p.evaluate(async (path) => { const { store, idb } = await import('/local.js'); const rec = await idb.get('docs', store.get('hub:config')?.root + '|' + path); return typeof rec?.text === 'string' && rec.text.length > 0; }, path);
  const SHEET = 'sheet:sOff/';
  try {
    await start();
    await p.evaluate(() => navigator.serviceWorker.ready);
    if (!(await p.evaluate(() => !!navigator.serviceWorker.controller))) await start();
    await start(SHEET);
    await until(() => document.querySelectorAll('#panes article.sheetPage .sheetRow').length === 2);
    const line0 = await p.evaluate(() => document.querySelector('#panes .sheetKeep').textContent);
    check(/of the 2 documents it draws from/.test(line0) && !(await copied(B)), `the sheet says how many of its documents are on this device before any is kept (${line0})`);
    await p.evaluate(() => document.querySelector('#panes .sheetKeep button').click());
    await until(() => /Every document it draws from is on this device \(2\)/.test(document.querySelector('#panes .sheetKeep')?.textContent || ''), null, 60000);
    check(await copied(A) && await copied(B), 'its line keeps them, and says so only once both read back from this device\'s storage');
    await p.waitForTimeout(1000);
    await stopHub();
    // The hub's process stopped: the sheet from this device's notes and settings.
    await start(SHEET);
    await until(() => document.querySelectorAll('#panes article.sheetPage .sheetRow').length === 2, null, 20000);
    const off = await p.evaluate(() => ({ title: document.querySelector('#panes article.sheetPage h1').textContent, quotes: [...document.querySelectorAll('#panes .sheetRow .quote')].map((q) => [q.textContent, q.disabled]), text: document.querySelector('#panes .sheetRow .sheetText')?.textContent.trim() }));
    check(off.title === 'Kept sheet' && off.quotes.length === 2 && off.quotes.every((q) => !q[1]) && off.text === 'a note on the second', `with the hub off the sheet opens from this device, its passages there to press (${JSON.stringify(off)})`);
    await p.evaluate((id) => document.querySelector(`#panes .sheetRow[data-id="${id}"] .quote`).click(), onB.id);
    await until((id) => document.querySelector(`#panes .pane.active mark[data-note="${id}"]`), onB.id, 20000);
    check(await p.evaluate(() => /back to/.test(document.querySelector('#panes .pane.active .wayBar .wayBack')?.textContent || '')), 'a passage pressed with the hub off opens its kept document at the highlight, with the way back');
    await p.tap('#panes .pane.active .wayBar .wayBack');
    await until(() => document.querySelector('#panes .pane.active article.sheetPage'), null, 20000);
    check(true, 'and the way back returns to the sheet, still off');
    // A sheet made with the hub off: kept on this device, due to be sent.
    await p.evaluate(() => [...document.querySelectorAll('#panes .pane.active .editFront button')].find((b) => /another like it/.test(b.textContent)).click());
    await until(() => document.querySelector('#gate .card.sheetAsk input'));
    await p.fill('#gate .card.sheetAsk input', 'Made offline');
    await p.evaluate(() => document.querySelector('#gate button.main').click());
    await until(() => document.querySelector('#panes .pane.active article.sheetPage h1')?.textContent === 'Made offline', null, 20000);
    // Since step 7 a new sheet is a collection that shows its notes.
    const here = await p.evaluate(async () => { const { store } = await import('/local.js'); const root = store.get('hub:config')?.root; return { names: (store.get('collections:' + root) || []).filter((c) => c.show === 'notes').map((s) => s.name), due: store.get('collectionsDue:' + root) }; });
    check(here.names.includes('Made offline') && here.due === true, `a sheet made with the hub off (a collection that shows notes) opens, is kept on this device and is due to be sent (${JSON.stringify(here)})`);
    await startHub();
    await start(SHEET);   // the reader started with the hub in reach sends what is due
    let onHub = [];
    for (let i = 0; i < 120 && !onHub.includes('Made offline'); i++) { await p.waitForTimeout(250); const c = await fetch(base + '/api/config').then((r) => r.json()); onHub = [...(c.sheets || []), ...(c.collections || [])].map((s) => s.name); }
    check(onHub.includes('Made offline') && onHub.includes('Kept sheet'), `once the hub is back, the sheet made offline is on it, beside the one it had (${onHub})`);
    // Clips in a sheet with the hub off (ORGANIZATION.md, step 7; Section 12, step 1): a clip kept on this device shows
    // its text; one not kept shows its title and says it is not on this device, never an empty row.
    const C1 = 'Focus Aid clips/phone/kept clip.md', C2 = 'Focus Aid clips/phone/other clip.md';
    await fetch(base + '/api/upload?path=' + encodeURIComponent(C1), { method: 'POST', body: '---\ntitle: Kept clip\n---\n\nThe kept clip says this.\n' });
    await fetch(base + '/api/upload?path=' + encodeURIComponent(C2), { method: 'POST', body: '---\ntitle: Other clip\n---\n\nThe other clip.\n' });
    const cfgNow = await fetch(base + '/api/config').then((r) => r.json());
    await json('/api/config', 'PUT', { base: cfgNow.rev, collections: [...(cfgNow.collections || []).filter((c) => c.id !== 'clipsOff'), { id: 'clipsOff', name: 'Clips away', v: 2, tags: [], show: 'notes', notes: { clips: true }, rule: { where: [encodeURIComponent('Focus Aid clips').replace(/%2F/g, '/') + '/phone/kept%20clip.md'] }, items: [] }] });
    await start('collection:clipsOff/');
    await until(() => /The kept clip says this/.test(document.querySelector('#panes .sheetClip .sheetClipText')?.textContent || ''), null, 20000);
    await p.evaluate(() => document.querySelector('#panes .sheetKeep button')?.click());
    await until(() => /Every document it draws from is on this device/.test(document.querySelector('#panes .sheetKeep')?.textContent || ''), null, 60000);
    check(await copied(C1), 'the clip the collection draws from kept on this device, read back');
    const c2 = await fetch(base + '/api/config').then((r) => r.json());
    await json('/api/config', 'PUT', { base: c2.rev, collections: c2.collections.map((c) => (c.id === 'clipsOff' ? { ...c, rule: { where: [encodeURIComponent('Focus Aid clips').replace(/%2F/g, '/') + '/'] } } : c)) });
    await start('collection:clipsOff/');
    await until(() => document.querySelectorAll('#panes .sheetClip').length === 2, null, 20000);
    await p.waitForTimeout(1000);
    await stopHub();
    await start('collection:clipsOff/');
    await until(() => document.querySelectorAll('#panes .sheetClip').length === 2 && [...document.querySelectorAll('#panes .sheetClip .sheetClipText')].every((b) => b.textContent.trim() !== '…'), null, 20000);
    const rowsOff = await p.evaluate(() => [...document.querySelectorAll('#panes .sheetClip')].map((r) => [r.querySelector('.quote').textContent, r.querySelector('.sheetClipText').textContent.trim()]));
    const k = rowsOff.find((r) => r[0] === 'Kept clip'), o = rowsOff.find((r) => r[0] === 'Other clip');
    check(k && /The kept clip says this/.test(k[1]) && o && /Not on this device/.test(o[1]), `with the hub off: the kept clip's text from this device, the other its title and "not on this device" (${JSON.stringify(rowsOff)})`);
    await startHub();
    const c3 = await fetch(base + '/api/config').then((r) => r.json());
    await json('/api/config', 'PUT', { base: c3.rev, collections: (c3.collections || []).filter((c) => c.id !== 'clipsOff') });   // as it was
    rmSync(join(ws, 'Focus Aid clips'), { recursive: true, force: true });
  } catch (e) { check(false, 'sheets with the hub off: ' + e.message.split('\n')[0]); }
  await ctx.close();
  if (server.exitCode === null && server.signalCode === null) await stopHub();
  writeFileSync(join(ws, 'notes', 'notes.json'), '[]\n');
}
// A handpicked sheet with the hub's process stopped (5 December 2026): a note picked from its menu into a new sheet and
// a voice memo picked on the sheet's page; kept, then, the hub stopped, the sheet opens from this device with both, the
// memo plays from its kept copy where it is, a reply and a note are written in place (the note box at the foot put
// away meanwhile), a group is made and the memo moved under it; all of it kept here and on the hub once it answers.
async function handpickedOff(name, userAgent) {
  label = name;
  rmSync(join(work, 'state'), { recursive: true, force: true });
  await startHub();
  const json = (path, method, body) => fetch(base + path, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json());
  const A = 'README.md', MEMO = 'Voice memos/An idea said aloud.wav';
  mkdirSync(join(ws, 'Voice memos'), { recursive: true });
  writeFileSync(join(ws, 'Voice memos', 'An idea said aloud.wav'), silence(2));
  const onA = await json('/api/notes', 'POST', { doc: A, quote: 'A series of self-contained, runnable C lessons.', text: '' });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'allow', ...(userAgent ? { userAgent } : {}) });
  ctx.setDefaultTimeout(15000);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  const until = (fn, arg, timeout = 15000) => p.waitForFunction(fn, arg, { timeout });
  const start = async (doc) => { await p.goto(base + (doc ? '/?doc=' + encodeURIComponent(doc) : '/')); await until(() => document.querySelector('#tree .file, #tree summary'), null, 20000); };
  const press = (sel) => p.evaluate((sel) => document.querySelector(sel).click(), sel);
  const menuLine = (re) => p.evaluate((re) => [...document.querySelectorAll('#itemMenu button')].find((b) => new RegExp(re).test(b.textContent)).click(), re);
  const mine = () => p.evaluate(async () => { const { store } = await import('/local.js'); const root = store.get('hub:config')?.root; return (store.get('collections:' + root) || []).find((c) => c.name === 'Picked off'); });
  const shot = async (file) => { if (shots) await p.screenshot({ path: join(shots, file) }); };
  try {
    await start();
    await p.evaluate(() => navigator.serviceWorker.ready);
    if (!(await p.evaluate(() => !!navigator.serviceWorker.controller))) await start();
    // A note's menu: "Add to a sheet…", a new sheet by its name.
    await start(A);
    await until((id) => document.querySelector(`#notes .note[data-id="${id}"]`), onA.id, 20000);
    await p.evaluate((id) => document.querySelector(`#notes .note[data-id="${id}"]`).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 200, clientY: 300 })), onA.id);
    await until(() => !document.getElementById('itemMenu').hidden);
    await menuLine('^Add to a sheet');
    await until(() => document.querySelector('#gate .card.pickSheet input'));
    await p.fill('#gate .card.pickSheet input', 'Picked off');
    await press('#gate .card.pickSheet button.main');
    await until(() => document.getElementById('gate').hidden);
    const made = await mine();
    check(made && made.show === 'notes' && made.curated === true && made.fill === false && made.group === 'hand' && JSON.stringify(made.order) === JSON.stringify([{ id: onA.id }]), `a note's menu puts it on a new handpicked sheet: a collection that shows notes, only what was picked (${JSON.stringify(made)})`);
    const SHEET = 'collection:' + made.id + '/';
    await start(SHEET);
    await until((id) => document.querySelector(`#panes article.sheetPage .sheetRow[data-id="${id}"]`), onA.id, 20000);
    // "+ add…" on its page finds the voice memo; it is a row that plays.
    await press('#panes .sheetBar .sheetAdd');
    await until(() => document.querySelector('#gate .card.sheetFind .sheetSug'));
    await p.fill('#gate .card.sheetFind input', 'idea said');
    await until(() => document.querySelectorAll('#gate .card.sheetFind .sheetSug').length === 1);
    await press('#gate .card.sheetFind .sheetSug');
    await until(() => document.querySelector('#gate .card.sheetFind .sheetSug')?.disabled);
    await press('#gate .x');
    await until(() => document.querySelector('#panes .sheetRow.sheetMemo audio'));
    check(true, '“+ add…” on the sheet finds a voice memo by its name and puts it on the sheet as a clip with a player');
    await until(() => document.querySelector('#panes .sheetKeep button'));
    await press('#panes .sheetKeep button');
    await until(() => /Every document it draws from is on this device \(2\)/.test(document.querySelector('#panes .sheetKeep')?.textContent || ''), null, 60000);
    let onHub = null;
    for (let i = 0; i < 80 && !onHub; i++) { await p.waitForTimeout(250); onHub = ((await fetch(base + '/api/config').then((r) => r.json())).collections || []).find((c) => c.name === 'Picked off' && (c.order || []).some((x) => x.path)); }
    check(onHub && onHub.fill === false && JSON.stringify(onHub.order) === JSON.stringify([{ id: onA.id }, { path: MEMO }]), `the hub keeps the sheet with what was picked, the memo by its path (${JSON.stringify(onHub?.order)})`);

    // The hub's process stopped.
    await stopHub();
    await start(SHEET);
    await until(() => document.querySelectorAll('#panes article.sheetPage .sheetRow').length === 2, null, 20000);
    const played = await p.evaluate(async () => {
      const a = document.querySelector('#panes .sheetRow.sheetMemo audio');
      for (let i = 0; i < 100 && !a.src; i++) await new Promise((ok) => setTimeout(ok, 100));
      a.preload = 'auto'; a.muted = true;
      const ready = new Promise((ok) => { a.addEventListener('loadedmetadata', () => ok(true), { once: true }); a.addEventListener('error', () => ok(false), { once: true }); setTimeout(() => ok(false), 8000); });
      a.load();
      const ok = a.readyState >= 1 || await ready;
      return { ok, from: a.src.slice(0, 5), seconds: Math.round(a.duration || 0) };
    });
    check(played.ok && played.from === 'blob:' && played.seconds === 2, `with the hub off the sheet opens from this device and the memo plays where it is, from its kept copy (${JSON.stringify(played)})`);
    // A reply written in place: the note box at the foot is put away while the row's box is open, and back after.
    await press(`#panes .sheetRow[data-id="${onA.id}"] .rowReply`);
    await until(() => document.activeElement?.closest?.('.sheetAnswer'));
    await p.keyboard.type('A reply written with the hub off');
    const typing = await p.evaluate(() => ({ foot: getComputedStyle(document.getElementById('composer')).display, box: (() => { const r = document.querySelector('#panes .sheetAnswer').getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; })(), lines: document.querySelector('#panes .sheetAnswer textarea').rows }));
    await shot('handpicked-reply-server-off-phone.png');
    await press('#panes .sheetAnswer button.main');
    await until(() => [...document.querySelectorAll('#panes .sheetReply')].some((d) => /A reply written with the hub off/.test(d.textContent)));
    const after = await p.evaluate(() => ({ foot: getComputedStyle(document.getElementById('composer')).display, box: !!document.querySelector('#panes .sheetAnswer') }));
    check(typing.foot === 'none' && typing.box && typing.lines === 1 && after.foot !== 'none' && !after.box, `a reply is written in the row, in sight, the note box at the foot put away meanwhile and back once sent (${JSON.stringify({ typing, after })})`);
    // The note itself, written where the highlight is shown; a draft closed is kept and said.
    await press(`#panes .sheetRow[data-id="${onA.id}"] .meta .qlink:not(.rowReply)`);
    await until(() => document.activeElement?.closest?.('.sheetAnswer'));
    await p.keyboard.type('Its note, added on the sheet');
    await p.keyboard.press('Escape');
    await press(`#panes .sheetRow[data-id="${onA.id}"] .rowReply`);
    await p.keyboard.type('half a reply');
    await p.keyboard.press('Escape');
    const draft = await p.evaluate((id) => document.querySelector(`#panes .sheetRow[data-id="${id}"] .rowReply`).textContent, onA.id);
    await press(`#panes .sheetRow[data-id="${onA.id}"] .meta .qlink:not(.rowReply)`);
    const back = await p.evaluate(() => document.querySelector('#panes .sheetAnswer textarea').value);
    await p.keyboard.press('Control+Enter');
    await until(() => /Its note, added on the sheet/.test(document.querySelector('#panes .sheetRow .sheetText')?.textContent || ''));
    check(draft === 'reply (draft)' && back === 'Its note, added on the sheet', `a box closed with words in it keeps them as a draft (“${draft}”, “${back}”), and the note is written where the highlight is shown`);
    // A group, and the memo moved under it.
    await press('#panes .sheetBar .sheetGroupAdd');
    await until(() => document.querySelector('#gate input'));
    await p.fill('#gate input', 'Said aloud');
    await press('#gate button.main');
    await until(() => document.querySelector('#panes .sheetGroup[data-group] h2'));
    await press('#panes .sheetRow.sheetMemo .sheetDots');
    await until(() => !document.getElementById('itemMenu').hidden);
    await menuLine('^Move to a group');
    await until(() => document.querySelector('#gate .sheetSug'));
    await p.evaluate(() => [...document.querySelectorAll('#gate .sheetSug')].find((b) => /Said aloud/.test(b.textContent)).click());
    await until(() => document.querySelector('#panes .sheetGroup[data-group] .sheetRow.sheetMemo'));
    await shot('handpicked-arranged-server-off-phone.png');
    const laid = await p.evaluate(() => [...document.querySelectorAll('#panes .sheetGroup')].map((g) => [g.querySelector('h2').hidden ? '' : g.querySelector('h2').firstChild.textContent, g.querySelectorAll('.sheetRow').length]));
    check(JSON.stringify(laid) === JSON.stringify([['', 1], ['Said aloud', 1]]), `a group made with the hub off, the memo moved under it (${JSON.stringify(laid)})`);
    // Left and opened again, still off: all of it is on this device.
    await start(SHEET);
    await until(() => document.querySelector('#panes .sheetGroup[data-group] .sheetRow.sheetMemo') && [...document.querySelectorAll('#panes .sheetReply')].some((d) => /A reply written with the hub off/.test(d.textContent)), null, 20000);
    check(true, 'opened again with the hub still off: the group, the reply and the note are kept on this device');
    // The hub back: the sheet as arranged, and the reply, are on it.
    await startHub();
    await start(SHEET);
    let c = null, said = [];
    for (let i = 0; i < 120 && !(c && said.length === 2); i++) {
      await p.waitForTimeout(250);
      c = ((await fetch(base + '/api/config').then((r) => r.json())).collections || []).find((x) => x.name === 'Picked off' && (x.order || []).some((e) => e.heading));
      said = (await fetch(base + '/api/notes').then((r) => r.json())).filter((n) => /A reply written with the hub off|Its note, added on the sheet/.test(n.text || ''));
    }
    check(c && JSON.stringify(c.order) === JSON.stringify([{ id: onA.id }, { heading: 'Said aloud' }, { path: MEMO }]) && said.length === 2 && said.some((n) => n.replyTo === onA.id && n.via?.sheet === made.id), `once the hub is back it has the sheet as arranged and what was written (${JSON.stringify(c?.order)}, ${said.length} notes)`);
    const cfg = await fetch(base + '/api/config').then((r) => r.json());
    await json('/api/config', 'PUT', { base: cfg.rev, collections: (cfg.collections || []).filter((x) => x.name !== 'Picked off') });   // as it was
  } catch (e) { check(false, 'a handpicked sheet with the hub off: ' + e.message.split('\n')[0]); }
  await ctx.close();
  if (server.exitCode === null && server.signalCode === null) await stopHub();
  rmSync(join(ws, 'Voice memos'), { recursive: true, force: true });
  writeFileSync(join(ws, 'notes', 'notes.json'), '[]\n');
}
// A collection's page with the hub off (14 November 2026): one grid of what is in it, the trail over its title, and as
// a list the size of a file kept on this device (measured there, the server not being asked) and its date.
async function collectionOff(name, userAgent) {
  label = name;
  rmSync(join(work, 'state'), { recursive: true, force: true });
  await startHub();
  const json = (path, method, body) => fetch(base + path, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json());
  const before = (await fetch(base + '/api/config').then((r) => r.json())).collections || [];
  const tagsWere = (await fetch(base + '/api/config').then((r) => r.json())).tags || [];
  await json('/api/config', 'PUT', { tags: [...tagsWere.filter((g) => g.tag !== 'offmark'), { tag: 'offmark', ts: Date.now(), items: [{ label: 'paper', target: 'kept/paper.pdf' }, { label: 'photo', target: 'kept/photo.png' }] }] });
  await json('/api/config', 'PUT', { collections: [...before.filter((c) => !['cOff', 'cIn'].includes(c.id)), { id: 'cOff', name: 'Kept set', ts: Date.now(), items: [{ target: 'kept/' }, { target: 'kept/paper.pdf' }, { target: 'README.md' }, { target: '#offmark' }] }, { id: 'cIn', name: 'Inside it', parent: 'cOff', ts: Date.now(), items: [] }] });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'allow', ...(userAgent ? { userAgent } : {}) });
  ctx.setDefaultTimeout(15000);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  const until = (fn, arg, timeout = 15000) => p.waitForFunction(fn, arg, { timeout });
  const start = async (doc) => { await p.goto(base + (doc ? '/?doc=' + encodeURIComponent(doc) : '/')); await until(() => document.querySelector('#tree .file, #tree summary'), null, 20000); };
  const PAGE = 'collection:cOff/', PDF = 'kept/paper.pdf';
  const shot = async (file) => { if (process.env.HUB_TEST_SHOTS) await p.screenshot({ path: join(process.env.HUB_TEST_SHOTS, file) }); };
  try {
    await start();
    await p.evaluate(() => navigator.serviceWorker.ready);
    if (!(await p.evaluate(() => !!navigator.serviceWorker.controller))) await start();
    await foldersOnKept(p);   // the folder in it as a tile: only with "show the storage folders" on (5 December 2026; without: the part "flat")
    await start(PAGE);
    await until(() => document.querySelectorAll('#panes .pane.active .collItems .thumb').length === 4);
    await p.evaluate((path) => document.querySelector(`#panes .pane.active .thumb[data-item="${path}"] button[data-keep]`).click(), PDF);
    await until((path) => document.querySelector(`#panes .pane.active .thumb[data-item="${path}"] button[data-keep]`)?.classList.contains('kept'), PDF, 60000);
    const size = await p.evaluate(async (path) => { const { store, idb } = await import('/local.js'); return idb.size('docs', store.get('hub:config')?.root + '|' + path); }, PDF);
    check(size > 0, `a file kept from its card on the collection's page reads back from this device's storage (${size} bytes)`);
    await p.waitForTimeout(1000);
    await stopHub();
    // The hub's process stopped: the page from what this device holds.
    await start(PAGE);
    await until(() => document.querySelectorAll('#panes .pane.active .collItems .thumb').length === 4, null, 20000);
    const off = await p.evaluate(() => { const a = document.querySelector('#panes .pane.active article'); return { cards: [...a.querySelectorAll('.collItems > :is(.folderTiles, .thumbs) > .thumb')].map((c) => c.dataset.item || c.dataset.path).sort().join(' '), here: a.querySelector('nav.crumbs .here')?.textContent, old: !!a.querySelector('.accList, .tiles') }; });
    check(off.cards === 'README.md collection:cIn/ kept/ kept/paper.pdf' && off.here === 'Kept set (collection)' && !off.old, `with the hub off the collection's page is one grid of everything in it, its trail over the title (${JSON.stringify(off)})`);
    await shot('grid-server-off-phone.png');
    // Its folder is a tile lying down, over the files' cards.
    const tile = await p.evaluate(() => { const t = document.querySelector('#panes .pane.active .folderTiles .thumb.lying[data-item="kept/"]'), r = t.getBoundingClientRect(), f = document.querySelector('#panes .pane.active .collItems > .thumbs .thumb').getBoundingClientRect(); return { flat: r.width > 2 * r.height, over: r.bottom <= f.top, holds: t.dataset.holds, wide: document.documentElement.scrollWidth <= innerWidth }; });
    check(tile.flat && tile.over && tile.holds === 'files' && tile.wide, `  its folder is a tile lying down over the files' cards, said to be a folder (${JSON.stringify(tile)})`);
    // Its tag, a panel under the items: opened where it is, the files carrying it as cards.
    await p.evaluate(() => document.querySelector('#panes .pane.active .collTags details.tagPanel > summary[data-chip="offmark"] .fwords').click());
    await until(() => document.querySelectorAll('#panes .pane.active .tagPanel[open] .thumbs.inner .thumb').length === 2, null, 20000);
    const tagged = await p.evaluate(() => ({ says: document.querySelector('#panes .pane.active .tagPanel .fwords small').textContent, cards: [...document.querySelectorAll('#panes .pane.active .tagPanel .thumbs.inner .thumb')].map((c) => c.dataset.path).sort().join(' '), wide: document.documentElement.scrollWidth <= innerWidth }));
    check(tagged.says === '2 files carry it' && tagged.cards === 'kept/paper.pdf kept/photo.png' && tagged.wide, `with the hub off a tag in the collection opens where it is to the files carrying it (${JSON.stringify(tagged)})`);
    await p.evaluate(() => document.querySelector('#panes .pane.active .tagPanel').scrollIntoView({ block: 'center' }));
    await shot('tag-panel-server-off-phone.png');
    await p.evaluate(() => [...document.querySelectorAll('#panes .pane.active .viewAs button')].find((b) => b.textContent === 'list').click());
    await until((path) => /\d/.test(document.querySelector(`#panes .pane.active table.collList tr[data-item="${path}"] td.size`)?.textContent || ''), PDF, 20000);
    const line = await p.evaluate((path) => { const r = document.querySelector(`#panes .pane.active table.collList tr[data-item="${path}"]`), m = r.querySelector('small.meta'); return { n: document.querySelectorAll('#panes .pane.active table.collList tbody tr').length, meta: m.textContent, seen: m.getBoundingClientRect().height > 0, wide: document.documentElement.scrollWidth <= innerWidth }; }, PDF);
    check(line.n === 5 && line.seen && line.wide && /^PDF · [\d.]+ (B|KB) · .*\d{4}/.test(line.meta), `as a list with the hub off: five lines (its tag one of them), the kept file's kind, size (from its copy here) and date under its name, nothing wider than the phone (${JSON.stringify(line)})`);
    await shot('list-server-off-phone.png');
    await p.evaluate((path) => document.querySelector(`#panes .pane.active table.collList tr[data-item="${path}"]`).click(), PDF);
    await until(() => document.querySelector('#panes .pane.active .viewer.pdfv canvas'), null, 30000);
    check(true, 'and the kept file opens from its line, still off');
    // "Remove from collection" from a long press, still off (15 November 2026): the line goes, the file is still kept on
    // this device, and the change is sent once the hub answers.
    await start(PAGE);
    await until(() => document.querySelector('#panes .pane.active table.collList tr[data-item="README.md"]'), null, 20000);
    await p.evaluate(() => { const e = document.querySelector('#panes .pane.active table.collList tr[data-item="README.md"]'), r = e.getBoundingClientRect(), at = { bubbles: true, cancelable: true, clientX: r.left + 30, clientY: r.top + 8, pointerType: 'touch', pointerId: 1 }; e.dispatchEvent(new PointerEvent('pointerdown', at)); return new Promise((ok) => setTimeout(() => { e.dispatchEvent(new PointerEvent('pointerup', at)); e.dispatchEvent(new MouseEvent('click', at)); ok(); }, 650)); });
    await until(() => [...document.querySelectorAll('#itemMenu button')].at(-1)?.textContent === 'Remove from collection “Kept set”');
    await shot('remove-menu-server-off-phone.png');
    await p.evaluate(() => [...document.querySelectorAll('#itemMenu button')].at(-1).click());
    const asked = await p.evaluate(() => [...document.querySelectorAll('#itemMenu button')].at(-1)?.textContent);
    await p.evaluate(() => [...document.querySelectorAll('#itemMenu button')].at(-1).click());
    await until(() => !document.querySelector('#panes .pane.active table.collList tr[data-item="README.md"]') && document.querySelectorAll('#panes .pane.active table.collList tbody tr').length === 4, null, 20000);
    const keptStill = await p.evaluate(async (path) => { const { store, idb } = await import('/local.js'); return idb.size('docs', store.get('hub:config')?.root + '|' + path); }, PDF);
    check(/sure\?$/.test(asked) && keptStill > 0, `with the hub off a long press on a line offers “Remove from collection”, asked twice; the line goes, nothing kept on this device goes with it (${asked})`);
    // Reached from the collection: the folder's page says so over its title, with the hub still off.
    await start(PAGE);
    await p.evaluate(() => [...document.querySelectorAll('#panes .pane.active .viewAs button')].find((b) => b.textContent === 'grid').click());
    await until(() => document.querySelector('#panes .pane.active .folderTiles .thumb.lying[data-item="kept/"]'), null, 20000);
    await p.evaluate(() => document.querySelector('#panes .pane.active .folderTiles .thumb.lying[data-item="kept/"] b').click());
    await until(() => document.querySelector('#panes .pane.active article h1')?.textContent !== 'Kept set' && document.querySelector('#panes .pane.active nav.crumbs button'), null, 20000);
    const way = await p.evaluate(() => [...document.querySelectorAll('#panes .pane.active nav.crumbs button')].map((b) => b.textContent || b.dataset.name).join(' › '));
    check(/ › Kept set \(collection\)$/.test(way), `a folder opened from the collection with the hub off has the collection on its trail (${way})`);
    await shot('folder-trail-server-off-phone.png');
    await startHub();
    await start(PAGE);
    let sent = null;
    for (let i = 0; i < 50; i++) { sent = (await fetch(base + '/api/config').then((r) => r.json())).collections?.find((c) => c.id === 'cOff'); if (sent && !sent.items.some((x) => x.target === 'README.md')) break; await p.waitForTimeout(200); }
    check(sent && !sent.items.some((x) => x.target === 'README.md') && sent.items.some((x) => x.target === PDF), 'and once the hub answers, it is out of the collection there too (the rest still in it)');
  } catch (e) { check(false, 'a collection with the hub off: ' + e.message.split('\n')[0]); }
  await ctx.close();
  if (server.exitCode === null && server.signalCode === null) await stopHub();
}
// Auto-download for a tag (19 November 2026; app.js, "auto-download"; js/autokeep.js): turned on from the tag's page on
// one phone, with what is under it already; what another device then puts under it is kept by itself; a second phone
// that only opens the hub keeps all of it with nothing pressed, and opens it with the hub's process stopped; turned off
// on the first, asked, its copies removed there. A second tag turned on "from now on" leaves what was under it alone.
async function autoKeepOff(name, userAgent) {
  label = name;
  rmSync(join(work, 'state'), { recursive: true, force: true });
  await startHub();
  const json = (path, method, body) => fetch(base + path, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json());
  const cfg = () => fetch(base + '/api/config').then((r) => r.json());
  const tagsWere = ((await cfg()).tags || []).filter((g) => !['autodl', 'later'].includes(g.tag));
  const setTags = (auto, later) => json('/api/config', 'PUT', { tags: [...tagsWere, { tag: 'autodl', ts: Date.now(), items: auto.map((t) => ({ label: t, target: t })) }, { tag: 'later', ts: Date.now(), items: later.map((t) => ({ label: t, target: t })) }] });
  await setTags(['kept/paper.pdf'], ['README.md']);
  await json('/api/config', 'PUT', { autoKeep: [] });
  const shot = async (p, file) => { if (shots) await p.screenshot({ path: join(shots, file) }); };
  const phone = async () => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'allow', ...(userAgent ? { userAgent } : {}) });
    ctx.setDefaultTimeout(15000);
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errors.push(e.message));
    const until = (fn, arg, timeout = 20000) => p.waitForFunction(fn, arg, { timeout });
    const start = async (doc) => { await p.goto(base + (doc ? '/?doc=' + encodeURIComponent(doc) : '/')); await until(() => document.querySelector('#tree .file, #tree summary')); };
    const size = (path) => p.evaluate(async (path) => { const { store, idb } = await import('/local.js'); return (await idb.size('docs', store.get('hub:config')?.root + '|' + path)) || 0; }, path);
    const press = (sel, text) => p.evaluate(([sel, text]) => { const b = [...document.querySelectorAll(sel)].find((x) => x.textContent.includes(text)); if (!b) throw new Error('no button ' + text); b.click(); }, [sel, text]);
    return { ctx, p, until, start, size, press };
  };
  const A = await phone();
  let B = null;
  try {
    await A.start();
    await A.p.evaluate(() => navigator.serviceWorker.ready);
    if (!(await A.p.evaluate(() => !!navigator.serviceWorker.controller))) await A.start();
    // On, from the tag's page, with what is under it now: the dialog says what the browser reports of its room.
    await A.start('tag:autodl/');
    await A.until(() => document.querySelector('#panes .pane.active button.autoB'));
    await A.press('#panes .pane.active button.autoB', 'auto-download');
    await A.until(() => /Auto-download #autodl/.test(document.getElementById('gate').innerText));
    const dialog = await A.p.evaluate(() => document.getElementById('gate').innerText.replace(/\s+/g, ' '));
    check(/every device/.test(dialog) && /reports .* used of the .* it allows/.test(dialog) && /1 file is under it now/.test(dialog), `turning it on says what it does, the browser's room, and what is under it now (${dialog.slice(0, 200)}…)`);
    await shot(A.p, 'turn-on-phone.png');
    await A.press('#gate button', 'Those too');
    await A.until(async () => true);
    for (let i = 0; i < 100 && !(await A.size('kept/paper.pdf')); i++) await A.p.waitForTimeout(200);
    check((await A.size('kept/paper.pdf')) > 0, 'what was under it is kept on this device by itself, and reads back from its storage');
    let sent = (await cfg()).autoKeep || [];
    check(sent.some((e) => e.target === '#autodl' && e.on && !e.before), `the hub keeps it on, for every device (${JSON.stringify(sent)})`);
    // Another device puts something new under the tag: this phone keeps it with nothing pressed.
    await setTags(['kept/paper.pdf', 'kept/photo.png'], ['README.md']);
    for (let i = 0; i < 150 && !(await A.size('kept/photo.png')); i++) await A.p.waitForTimeout(200);
    check((await A.size('kept/photo.png')) > 0, 'what another device puts under it later is kept here by itself');
    const btn = await A.p.evaluate(() => document.querySelector('#panes .pane.active button.autoB')?.getAttribute('aria-pressed'));
    check(btn === 'true', 'the tag\'s page says it auto-downloads');
    // "From now on": what is under the second tag now is left alone.
    await A.start('tag:later/');
    await A.until(() => document.querySelector('#panes .pane.active button.autoB'));
    await A.press('#panes .pane.active button.autoB', 'auto-download');
    await A.until(() => /Auto-download #later/.test(document.getElementById('gate').innerText));
    await A.press('#gate button', 'Only what is added from now on');
    for (let i = 0; i < 50 && !((await cfg()).autoKeep || []).some((e) => e.target === '#later'); i++) await A.p.waitForTimeout(200);
    await A.p.waitForTimeout(2500);
    sent = (await cfg()).autoKeep || [];
    check(sent.some((e) => e.target === '#later' && e.on && e.before?.includes('README.md')) && !(await A.size('README.md')), `"only what is added from now on" leaves what was under it alone (${JSON.stringify(sent.find((e) => e.target === '#later'))})`);
    // A collection's page has the same button; a collection holding the tag says it is not itself auto-downloaded.
    const collsWere = ((await cfg()).collections || []).filter((c) => c.id !== 'cAuto');
    await json('/api/config', 'PUT', { collections: [...collsWere, { id: 'cAuto', name: 'Field notes', ts: Date.now(), items: [{ target: '#autodl' }, { target: 'README.md' }] }] });
    await A.start('collection:cAuto/');
    await A.until(() => document.querySelector('#panes .pane.active article button.autoB'));
    const coll = await A.p.evaluate(() => ({ b: document.querySelector('#panes .pane.active article button.autoB').textContent, wide: document.documentElement.scrollWidth <= innerWidth }));
    check(coll.b === 'auto-download\u2026' && coll.wide, `a collection's page offers auto-download beside "+ Add…" (${JSON.stringify(coll)})`);
    await shot(A.p, 'collection-page-phone.png');
    // A second phone: opens the hub, presses nothing, and has everything under #autodl.
    B = await phone();
    await B.start();
    await B.p.evaluate(() => navigator.serviceWorker.ready);
    if (!(await B.p.evaluate(() => !!navigator.serviceWorker.controller))) await B.start();
    for (let i = 0; i < 150 && !((await B.size('kept/paper.pdf')) && (await B.size('kept/photo.png'))); i++) await B.p.waitForTimeout(200);
    check((await B.size('kept/paper.pdf')) > 0 && (await B.size('kept/photo.png')) > 0 && !(await B.size('README.md')), 'another phone that only opens the hub keeps everything under the tag, by itself, and not what was left alone');
    await B.p.waitForTimeout(1500);
    await stopHub();
    await B.start('kept/paper.pdf');
    await B.until(() => document.querySelector('#panes .pane.active .viewer.pdfv canvas'), null, 30000).then(() => check(true, 'with the hub\'s process stopped, that phone opens the auto-downloaded PDF'), () => check(false, 'with the hub\'s process stopped, that phone opens the auto-downloaded PDF'));
    await B.start('tag:autodl/');
    await B.until(() => document.querySelector('#panes .pane.active button.autoB'));
    await shot(B.p, 'tag-page-server-off-phone.png');
    // Turned off on the first phone, with the hub still off: asked, the copies removed here; the change waits to be sent.
    await A.start('tag:autodl/');
    await A.until(() => document.querySelector('#panes .pane.active button.autoB[aria-pressed="true"]'));
    await A.press('#panes .pane.active button.autoB', 'auto-downloads');
    await A.until(() => /Stop auto-downloading #autodl/.test(document.getElementById('gate').innerText));
    const ask = await A.p.evaluate(() => [...document.querySelectorAll('#gate button')].map((b) => b.textContent));
    check(ask.includes('Stop, keep the copies') && ask.some((t) => /remove the 2 copies/.test(t)), `turning it off asks whether the copies go, keeping them a choice (${ask.join(' | ')})`);
    await shot(A.p, 'turn-off-phone.png');
    await A.press('#gate button', 'remove the 2 copies');
    for (let i = 0; i < 50 && (await A.size('kept/paper.pdf')); i++) await A.p.waitForTimeout(200);
    check(!(await A.size('kept/paper.pdf')) && !(await A.size('kept/photo.png')), 'the copies are gone from that phone');
    await startHub();
    let off = null;
    for (let i = 0; i < 100; i++) { off = ((await cfg()).autoKeep || []).find((e) => e.target === '#autodl'); if (off && !off.on) break; await A.p.waitForTimeout(200); }
    check(off && off.on === false, 'turned off with the hub out of reach, it is sent once the hub answers');
    await A.p.waitForTimeout(3000);
    check(!(await A.size('kept/paper.pdf')), 'and nothing comes back by itself');
  } catch (e) { check(false, 'auto-download: ' + e.message.split('\n')[0]); }
  await A.ctx.close();
  await B?.ctx.close();
  if (server.exitCode === null && server.signalCode === null) await stopHub();
}
// Tags with the hub's process stopped (19 November 2026): a tag opened in the file list puts its marks on one line,
// the tag last added to first (an item's own `ts`, else the tag's); something put under a tag with the hub off moves
// that tag to the front at once, is kept on this device, and reaches the hub with its time once the hub answers. And
// the box that adds by name keeps each line whole however long the name.
async function tagOrderOff(name, userAgent) {
  label = name;
  rmSync(join(work, 'state'), { recursive: true, force: true });
  await startHub();
  const json = (path, method, body) => fetch(base + path, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json());
  await json('/api/config', 'PUT', { tags: [
    { tag: 'oldest', ts: 1000, items: [{ label: 'paper', target: 'kept/paper.pdf', ts: Date.now() - 60000 }] },   // made first, added to a minute ago
    { tag: 'middle', ts: Date.now() - 3600000, items: [{ label: 'photo', target: 'kept/photo.png' }] },              // no item times: the tag's own
    { tag: 'newest-made', ts: Date.now() - 1800000, items: [{ label: 'quiet', target: 'kept/quiet.wav', ts: Date.now() - 1800000 }] },
    { tag: 'quiet-one', ts: 500, items: [{ label: 'song', target: 'kept/song.html', ts: 500 }] },
  ] });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'allow', ...(userAgent ? { userAgent } : {}) });
  ctx.setDefaultTimeout(15000);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  const until = (fn, arg, timeout = 15000) => p.waitForFunction(fn, arg, { timeout });
  const start = async () => { await p.goto(base + '/'); await until(() => document.querySelector('#tree .file, #tree summary'), null, 20000); };
  const shot = async (file) => { if (shots) await p.screenshot({ path: join(shots, file) }); };
  const marks = () => p.evaluate(() => [...document.querySelectorAll('#tree .sect.group .tags > .tag')].map((b) => b.dataset.chip));
  const press = async (tag) => {
    await p.evaluate(() => { for (const d of document.querySelectorAll('#tree details.nav-tags')) d.open = true; });
    await until((t) => document.querySelector(`#tree .sect.group .tag[data-chip="${t}"]`), tag);
    await p.evaluate((t) => document.querySelector(`#tree .sect.group .tag[data-chip="${t}"]`).click(), tag);
    await until((t) => document.querySelector(`#tree .sect.group .tags.one-row .tag[data-chip="${t}"][aria-expanded="true"]`), tag);
  };
  try {
    await start();
    await p.evaluate(() => navigator.serviceWorker.ready);
    if (!(await p.evaluate(() => !!navigator.serviceWorker.controller))) await start();
    await p.waitForTimeout(500);
    await stopHub();
    await start();
    // The front page's Tags box, and the file list's marks before one is pressed: the same order (asked the same day).
    await until(() => document.querySelectorAll('.latest.tagbox .chips button').length >= 4, null, 20000).catch(() => {});
    const home = await p.evaluate(() => [...document.querySelectorAll('.latest.tagbox .chips button')].map((b) => b.dataset.tag));
    check(home.slice(0, 4).join() === 'oldest,newest-made,middle,quiet-one', `with the hub off, the front page's tags run from the one last added to (${home.slice(0, 4)})`);
    if (shots) { await p.evaluate(() => { const d = document.querySelector('.latest.tagbox > details'); if (d) d.open = true; }); await p.waitForTimeout(200); }
    await shot('home-tags-ordered-server-off-phone.png');
    await p.tap('#mFiles');
    await p.evaluate(() => { for (const d of document.querySelectorAll('#tree details.nav-tags')) d.open = true; });
    await until(() => document.querySelectorAll('#tree .sect.group .tags > .tag').length >= 4);
    const closed = await marks();
    check(closed.slice(0, 4).join() === 'oldest,newest-made,middle,quiet-one' && !(await p.evaluate(() => !!document.querySelector('#tree .tags.one-row'))), `with the hub off and none pressed, the file list's marks run the same way (${closed.slice(0, 4)})`);
    await shot('nav-tags-closed-ordered-server-off-phone.png');
    await press('middle');
    await p.waitForTimeout(200);
    const open1 = await marks();
    check(open1.slice(0, 4).join() === 'oldest,newest-made,middle,quiet-one', `with the hub off, a tag opened: its marks run from the one last added to (${open1.slice(0, 4)})`);
    await p.evaluate(() => { const b = document.querySelector('#tree .tags.one-row'); b.scrollLeft = 0; });
    await shot('open-tag-ordered-server-off-phone.png');
    // Put something under "quiet-one" with the hub off, from its "+ add…": it comes first.
    await press('quiet-one');
    await p.evaluate(() => document.querySelector('#tree .tag-open .group-foot .qlink:nth-child(2)').click());
    await until(() => !document.getElementById('tagAsk').hidden);
    await p.keyboard.type('paper');
    await until(() => /paper/.test(document.querySelector('#tagAsk .tagSug[aria-selected="true"]')?.textContent || ''));
    await p.keyboard.press('Enter');
    await until(() => document.querySelector('#tree .tags.one-row > .tag')?.dataset.chip === 'quiet-one').then(() => check(true, 'something put under a tag with the hub off moves it to the front of the line'), () => check(false, 'something put under a tag with the hub off moves it to the front of the line'));
    await p.keyboard.press('Escape');
    await until(() => document.getElementById('tagAsk').hidden);
    await p.evaluate(() => { const b = document.querySelector('#tree .tags.one-row'); b.scrollLeft = 0; });
    await shot('added-offline-moves-first-server-off-phone.png');
    const kept = await p.evaluate(async () => { const { store } = await import('/local.js'); return store.get('groups:' + store.get('hub:config')?.root); });
    check(Array.isArray(kept) && typeof kept.find((g) => g.tag === 'quiet-one')?.items.find((it) => it.target === 'kept/paper.pdf')?.ts === 'number', 'kept on this device with when it was put there');
    await startHub();
    await start();   // the reader started with the hub in reach sends what is due
    let back;
    for (let i = 0; i < 60; i++) { await p.waitForTimeout(500); back = (await fetch(base + '/api/config').then((r) => r.json())).tags?.find((g) => g.tag === 'quiet-one'); if (back?.items.length === 2) break; }
    check(typeof back?.items.find((it) => it.target === 'kept/paper.pdf')?.ts === 'number', `the hub back, it reaches the hub with its time (${JSON.stringify(back?.items.map((it) => it.target))})`);
  } catch (e) { check(false, 'tags in order: ' + e.message.split('\n')[0]); }
  await ctx.close();
  if (server.exitCode === null && server.signalCode === null) await stopHub();
}
// Nested tags and the guard (21 November 2026; ORGANIZATION.md, step 2): one phone, with the hub's process stopped,
// opens the tree of tags (#mit ▸, then ds ▸, then week-one) and puts something under the child; meanwhile another
// device renames the parent on the hub. Once the hub answers, the phone's whole list must not be written over the
// rename: both must end with the new names and the thing added, nothing left under the old.
async function nestedOff(name, userAgent) {
  label = name;
  rmSync(join(work, 'state'), { recursive: true, force: true });
  rmSync(join(ws, '.hub.tags.json'), { force: true });
  await startHub();
  const json = (path, method, body) => fetch(base + path, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json());
  const now = Date.now();
  let cfg = await json('/api/config', 'PUT', { tags: [
    { tag: 'mit', ts: now - 9000, items: [{ label: 'song', target: 'kept/song.html', ts: now - 9000 }] },
    { tag: 'mit:ds', ts: now - 8000, items: [{ label: 'paper', target: 'kept/paper.pdf', ts: now - 8000 }] },
    { tag: 'mit:ds:week-one', ts: now - 7000, items: [{ label: 'photo', target: 'kept/photo.png', ts: now - 7000 }] },
  ] });
  check(typeof cfg.rev === 'number' && cfg.tags?.length === 3, `the hub counts its settings' writes (rev ${cfg.rev})`);
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'allow', ...(userAgent ? { userAgent } : {}) });
  ctx.setDefaultTimeout(15000);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  const until = (fn, arg, timeout = 15000) => p.waitForFunction(fn, arg, { timeout });
  const start = async () => { await p.goto(base + '/'); await until(() => document.querySelector('#tree .file, #tree summary'), null, 20000); };
  const shot = async (file) => { if (shots) await p.screenshot({ path: join(shots, file) }); };
  const marks = (sel) => p.evaluate((sel) => [...document.querySelectorAll(sel)].map((b) => b.textContent.replace(/\s+\d+$/, '').trim()), sel);
  const pressMark = async (text) => {
    await until((t) => [...document.querySelectorAll('#tree .sect.group .tag')].some((b) => b.textContent.startsWith(t)), text);
    await p.evaluate((t) => [...document.querySelectorAll('#tree .sect.group .tag')].find((b) => b.textContent.startsWith(t)).click(), text);
  };
  try {
    await start();
    await p.evaluate(() => navigator.serviceWorker.ready);
    if (!(await p.evaluate(() => !!navigator.serviceWorker.controller))) await start();
    await p.waitForTimeout(500);
    await stopHub();
    await start();
    await p.tap('#mFiles');
    await p.evaluate(() => { for (const d of document.querySelectorAll('#tree details.nav-tags')) d.open = true; });
    await until(() => document.querySelectorAll('#tree .sect.group .tags > .tag').length >= 1);
    const top = await marks('#tree .sect.group .tags:not(.tagLevel) > .tag');
    check(top.length === 1 && /^#mit ▸/.test(top[0]), `with the hub off, the file list's tags are a tree: one mark at the top for the three (${top})`);
    await pressMark('#mit ▸');
    await until(() => document.querySelector('#tree .tags.tagLevel'));
    const second = await marks('#tree .tags.tagLevel > .tag');
    check(second.length === 1 && /^#ds ▸/.test(second[0]) && await p.evaluate(() => !!document.querySelector('#tree .tag-open')), `opened, its line of the tags under it (${second}), and what is under #mit itself`);
    await pressMark('#ds ▸');
    await until(() => document.querySelectorAll('#tree .tags.tagLevel').length === 2);
    await pressMark('#week-one');
    await until(() => document.querySelector('#tree .tag-open .tag-items [data-target="kept/photo.png"]'));
    check(true, 'down to #week-one, its photo listed');
    await shot('nested-tags-server-off-phone.png');
    // Something put under the child with the hub off, from its "+ add…".
    await p.evaluate(() => document.querySelector('#tree .tag-open .group-foot .qlink:nth-child(2)').click());
    await until(() => !document.getElementById('tagAsk').hidden);
    await p.keyboard.type('quiet');
    await until(() => /quiet/.test(document.querySelector('#tagAsk .tagSug[aria-selected="true"]')?.textContent || ''));
    await p.keyboard.press('Enter');
    await until(() => document.querySelector('#tree .tag-open .tag-items [data-target="kept/quiet.wav"]'));
    await p.keyboard.press('Escape');
    const due = await p.evaluate(async () => { const { store } = await import('/local.js'); const root = store.get('hub:config')?.root; return { due: store.get('groupsDue:' + root), base: store.get('base:tags:' + root) }; });
    check(due.due === true && typeof due.base === 'number', `kept here to be sent, with the rev it was last brought together with (${due.base})`);
    // Meanwhile, another device renames the parent on the hub (as the reader does: the tags and a record).
    await startHub();
    cfg = await fetch(base + '/api/config').then((r) => r.json());
    const renamed = cfg.tags.map((g) => ({ ...g, tag: g.tag.replace(/^mit(?=:|$)/, 'mit-courseware') }));
    const r = await fetch(base + '/api/tags', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ base: cfg.rev, set: renamed, drop: cfg.tags.map((g) => g.tag), log: [{ op: 'rename', from: 'mit', to: 'mit-courseware', ts: Date.now() }] }) });
    check(r.ok, `another device renames #mit to #mit-courseware on the hub (${r.status})`);
    await start();   // the phone with the hub in reach: what is due is sent, refused as changed since, brought together and sent again
    let back;
    for (let i = 0; i < 60; i++) { await p.waitForTimeout(500); back = (await fetch(base + '/api/config').then((x) => x.json())).tags || []; const w = back.find((g) => g.tag === 'mit-courseware:ds:week-one'); if (w?.items.length === 2 && !back.some((g) => /^mit(:|$)/.test(g.tag))) break; }
    const week = back.find((g) => g.tag === 'mit-courseware:ds:week-one');
    check(!back.some((g) => /^mit(:|$)/.test(g.tag)), `nothing put back under the old name (${back.map((g) => g.tag)})`);
    check(week && week.items.map((it) => it.target).sort().join() === 'kept/photo.png,kept/quiet.wav', `the rename kept and the phone's addition with it (${JSON.stringify(week?.items.map((it) => it.target))})`);
    const mine = await p.evaluate(async () => { const { store } = await import('/local.js'); const root = store.get('hub:config')?.root; return { tags: (store.get('groups:' + root) || []).map((g) => g.tag).sort(), due: store.get('groupsDue:' + root), mine: store.get('tagLogMine:' + root) }; });
    check(mine.tags.join() === 'mit-courseware,mit-courseware:ds,mit-courseware:ds:week-one' && mine.due === false, `the phone has the same (${mine.tags}), nothing left to send`);
    // The rename from the reader itself, with what is under it: on the phone, from #mit-courseware:ds's page.
    await p.goto(base + '/?doc=' + encodeURIComponent('tag:' + encodeURIComponent('mit-courseware:ds') + '/'));
    await until(() => [...document.querySelectorAll('#panes button')].some((b) => b.textContent === 'rename…'), null, 20000);
    const nest = await p.evaluate(() => [...[...document.querySelectorAll('#panes .tagNest .tag')].map((b) => b.textContent.replace(/\s+\d+$/, '')), ...[...document.querySelectorAll('#panes .pane.active .tagItems tbody tr[data-chip] .nm')].map((n) => n.textContent)]);
    check(nest.join() === '#mit-courseware,#week-one', `a nested tag's page names the tag it is under and those under it (${nest})`);
    await p.evaluate(() => [...document.querySelectorAll('#panes button')].find((b) => b.textContent === 'rename…').click());
    await until(() => document.querySelector('#gate input'));
    check(/1 tag under it is renamed with it/.test(await p.evaluate(() => document.getElementById('gate').textContent)), 'the dialog says the tag under it goes with it');
    await p.fill('#gate input', 'mit-courseware:distributed systems');
    await p.evaluate(() => [...document.querySelectorAll('#gate button')].find((b) => b.textContent === 'Rename').click());
    for (let i = 0; i < 40; i++) { await p.waitForTimeout(500); back = (await fetch(base + '/api/config').then((x) => x.json())); if (back.tags.some((g) => g.tag === 'mit-courseware:distributed-systems:week-one')) break; }
    check(back.tags.map((g) => g.tag).sort().join() === 'mit-courseware,mit-courseware:distributed-systems,mit-courseware:distributed-systems:week-one', `renamed in the reader, the tag under it follows, on the hub too (${back.tags.map((g) => g.tag)})`);
    check(back.tagLog?.some((x) => x.op === 'rename' && x.from === 'mit-courseware:ds' && x.to === 'mit-courseware:distributed-systems'), 'and the hub has a record of it, for a device still out of reach');
  } catch (e) { check(false, 'nested tags: ' + e.message.split('\n')[0]); }
  await ctx.close();
  if (server.exitCode === null && server.signalCode === null) await stopHub();
}
// Long names (19 November 2026): in a collection's list and on a tag's page, a long name is one line cut short, its row
// as tall as a short one's; with the hub stopped, the first tap on it shows it whole and the second opens it.
async function namesOff(name, userAgent) {
  label = name;
  rmSync(join(work, 'state'), { recursive: true, force: true });
  await startHub();
  const json = (path, method, body) => fetch(base + path, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json());
  const cfg = await fetch(base + '/api/config').then((r) => r.json());
  await json('/api/config', 'PUT', { tags: [...(cfg.tags || []).filter((g) => g.tag !== 'longnames'), { tag: 'longnames', ts: Date.now(), items: [{ label: 'Discrete Mathematics for Coding Interviews: the TypeScript Edition, with every proof worked through', target: 'names/long.md' }, { label: 'Short', target: 'names/short.md' }] }] });
  await json('/api/config', 'PUT', { collections: [...(cfg.collections || []).filter((c) => c.id !== 'cNames'), { id: 'cNames', name: 'Names', ts: Date.now(), items: [{ target: 'names/long.md' }, { target: 'names/short.md' }] }] });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'allow', ...(userAgent ? { userAgent } : {}) });
  ctx.setDefaultTimeout(15000);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  const until = (fn, arg, timeout = 15000) => p.waitForFunction(fn, arg, { timeout });
  const start = async (doc) => { await p.goto(base + (doc ? '/?doc=' + encodeURIComponent(doc) : '/')); await until(() => document.querySelector('#tree .file, #tree summary'), null, 20000); };
  const shot = async (file) => { if (shots) await p.screenshot({ path: join(shots, file) }); };
  // The rows of `sel`: [height, cut] of the long one and the short one.
  const rows = (sel) => p.evaluate((sel) => [...document.querySelectorAll(sel)].map((r) => { const n = r.querySelector('.nm'); return { h: Math.round(r.getBoundingClientRect().height), cut: n.scrollWidth > n.clientWidth + 1, whole: r.classList.contains('whole'), text: n.textContent }; }), sel);
  const tryIt = async (where, sel) => {
    await until((sel) => document.querySelectorAll(sel).length === 2, sel, 20000);
    let r = await rows(sel);
    const long = r.findIndex((x) => /Discrete/.test(x.text)), short = 1 - long;
    check(long >= 0 && r[long].cut && Math.abs(r[long].h - r[short].h) <= 2, `${where}: a long name is cut to one line, its row as tall as a short one's (${r.map((x) => x.h)})`);
    await shot(`${where.replace(/\W+/g, '-')}-cut-server-off-phone.png`);
    await p.tap(`${sel}:nth-of-type(${long + 1}) .nm`);
    await p.waitForTimeout(200);
    r = await rows(sel);
    check(r[long].whole && !r[long].cut && r[long].h > r[short].h + 5 && !/\/long\.md/.test(await p.evaluate(() => location.search)), `${where}: the first tap shows it whole and opens nothing (${r[long].h}px)`);
    await shot(`${where.replace(/\W+/g, '-')}-whole-server-off-phone.png`);
    await p.tap(`${sel}:nth-of-type(${long + 1}) .nm`);
    await until(() => /long\.md/.test(decodeURIComponent(location.search)), null, 15000).then(() => check(true, `${where}: the second tap opens it`), async () => check(false, `${where}: the second tap opens it (${await p.evaluate(() => location.search + ' | ' + [...document.querySelectorAll('#panes .pane.active article h1, #panes .pane.active h1')].map((h) => h.textContent).join(' / ') + ' | ' + document.querySelector('#panes .pane.active article')?.innerText.slice(0, 120))})`));
  };
  try {
    await start();
    await p.evaluate(() => navigator.serviceWorker.ready);
    if (!(await p.evaluate(() => !!navigator.serviceWorker.controller))) await start();
    await start('collection:cNames/');
    await until(() => document.querySelector('#panes .pane.active .viewAs button'));
    await p.evaluate(() => [...document.querySelectorAll('#panes .pane.active .viewAs button')].find((b) => b.textContent === 'list').click());
    await until(() => document.querySelector('#panes .pane.active table.collList'));
    await p.waitForTimeout(500);
    await stopHub();
    await start('collection:cNames/');
    await tryIt('a collection as a list', '#panes .pane.active table.collList tbody tr');
    await start('tag:longnames/');
    await tryIt("a tag's page", '#panes .pane.active .tagItems table.collList tbody tr');
  } catch (e) { check(false, 'long names: ' + e.message.split('\n')[0]); }
  await ctx.close();
  if (server.exitCode === null && server.signalCode === null) await stopHub();
}
// The inbox's page groups what carries a tag or is in a collection (30 November 2026, asked: "Group by tags and
// collections cards expandable in Inbox for tagged items, not showing each individual"; then "Loose ones can be loose,
// not nested together, but collected ones should be collected, auto default expanded collection/tag up to a certain
// amount of items, enough to fit two rows on the page"), with the hub's process stopped: one line for each collection or
// tag, open to begin with, two rows of its cards and "show N more"; what has neither is a card of its own, a folder or not.
async function inboxGroupsOff(name, userAgent) {
  label = name;
  rmSync(join(work, 'state'), { recursive: true, force: true });
  rmSync(join(ws, 'inbox'), { recursive: true, force: true });
  mkdirSync(join(ws, 'inbox', 'pack'), { recursive: true });
  // Uploads, by their files' times (the hub's `changed`), set ahead of the workspace's own files (written as the checks
  // began: one upload of its own, Today): one file, twelve tagged #trip, a folder of two, five files on their own an
  // hour apart: eight uploads, Latest. Before them the workspace's files, then two files three days ago (Earlier this
  // week, whatever the hour) and one ten days ago (Earlier).
  const now = Date.now() / 1000, top = now + 9 * 3600, TRIP = Array.from({ length: 12 }, (_, i) => `trip-${String(i + 1).padStart(2, '0')}`);
  const files = [['loose', top - 300], ...TRIP.map((x, i) => [x, top - 1800 - i * 5]), ['pack/one', top - 7200], ['pack/two', top - 7210],
    ...[1, 2, 3, 4, 5].map((i) => [`single-${i}`, top - 7200 - i * 3600]), ['week-1', now - 3 * 86400], ['week-2', now - 3 * 86400 - 60], ['old-1', now - 10 * 86400]];
  for (const [f, t] of files) { const p = join(ws, 'inbox', f + '.md'); writeFileSync(p, `# ${f}\n\nIn the inbox.\n`); utimesSync(p, t, t); }
  await startHub();
  const json = (path, method, body) => fetch(base + path, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json());
  const was = await fetch(base + '/api/config').then((r) => r.json());
  await json('/api/config', 'PUT', { tags: [...(was.tags || []).filter((g) => g.tag !== 'trip'), { tag: 'trip', ts: Date.now(), items: TRIP.map((x) => ({ label: x, target: `inbox/${x}.md` })) }] });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'allow', ...(userAgent ? { userAgent } : {}) });
  ctx.setDefaultTimeout(15000);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  const until = (fn, arg, timeout = 15000) => p.waitForFunction(fn, arg, { timeout });
  const start = async (doc) => { await p.goto(base + (doc ? '/?doc=' + encodeURIComponent(doc) : '/')); await until(() => document.querySelector('#tree .file, #tree summary'), null, 20000); };
  const shot = async (file) => { if (shots) await p.screenshot({ path: join(shots, file) }); };
  const page = () => p.evaluate(() => {
    const a = document.querySelector('#panes .pane.active article');
    const line = (s) => {
      const d = s?.parentElement;
      if (!s) return null;
      const cards = [...d.querySelectorAll('.thumb[data-path]')], cols = new Map();
      for (const c of cards) { const x = Math.round(c.getBoundingClientRect().left); cols.set(x, (cols.get(x) || 0) + 1); }
      return { sub: s.querySelector('.fwords small')?.textContent || '', name: s.querySelector('.fwords b')?.textContent || '', open: d.open, cards: cards.map((t) => t.dataset.path), perCol: [...cols.values()], more: d.querySelector('.inboxMore')?.textContent || '' };
    };
    // The page in order: its headings, its lines (by name) and its loose cards (by path).
    const order = [...(a?.querySelectorAll(':scope > h2.inboxHead, :scope > details.inboxFolder > summary, :scope > .thumbs > .thumb[data-path]') || [])]
      .map((x) => (x.matches('h2') ? 'h2:' + x.textContent : x.matches('summary') ? 'line:' + x.querySelector('.fwords b').textContent : x.dataset.path.replace(/^inbox\//, '').replace(/\.md$/, '')))
      .map((x) => x.replace(/^line:Yesterday$/, 'line:Today'));   // the workspace's own files, written as the checks began: yesterday only just after midnight
    return {
      order, trip: line(a?.querySelector('details.inboxUpload > summary[data-chip="trip"]')), pack: line([...(a?.querySelectorAll('details.inboxUpload > summary:not([data-chip])') || [])].find((x) => x.parentElement.querySelector('.thumb[data-path^="inbox/pack/"]'))), packFolder: !!a?.querySelector('summary[data-folder="inbox/pack"]'),
      week: line(a?.querySelector('details.inboxPeriod[data-period="week"] > summary')), earlier: line(a?.querySelector('details.inboxPeriod[data-period="earlier"] > summary')),
    };
  });
  try {
    await start();
    await p.evaluate(() => navigator.serviceWorker.ready);
    if (!(await p.evaluate(() => !!navigator.serviceWorker.controller))) await start();
    await start('inbox/');
    await until(() => document.querySelector('#panes .pane.active details.inboxFolder > summary[data-chip="trip"]'), null, 20000).catch(() => {});
    await stopHub();
    // The hub's process stopped: the page from what this device holds.
    await start('inbox/');
    await until(() => document.querySelector('#panes .pane.active summary[data-chip="trip"] ~ .thumbs .thumb[data-path]'), null, 20000).catch(() => {});
    let o = await page();
    const want = ['h2:Latest', 'loose', 'line:#trip', 'line:2 files added together', 'single-1', 'single-2', 'single-3', 'single-4', 'single-5', 'h2:Before that', 'line:Today', 'line:Earlier this week', 'line:Earlier'];
    check(o.order.join('|') === want.join('|'), `"Latest", its eight uploads the latest first (a file alone a card, more a line), then "Before that" by when (${o.order.join(' | ')})`);
    const shown = o.trip?.cards.length || 0, left = Number(/^show (\d+) more$/.exec(o.trip?.more || '')?.[1] || 0);
    check(o.trip && /^12 files/.test(o.trip.sub) && o.trip.open, `the twelve files sent together under #trip are one line, open to begin with (${JSON.stringify(o.trip && { sub: o.trip.sub, open: o.trip.open })})`);
    check(shown > 0 && shown < 12 && Math.max(...o.trip.perCol) === 2 && shown === 2 * o.trip.perCol.length && shown + left === 12, `opened, two rows of its cards, as many as the width holds, and "show N more" for the rest (${shown} shown in columns ${JSON.stringify(o.trip.perCol)}, "${o.trip.more}")`);
    check(o.pack?.open && !o.packFolder && o.pack.name === '2 files added together' && /^2 files/.test(o.pack.sub) && o.pack.cards.sort().join('|') === 'inbox/pack/one.md|inbox/pack/two.md', `two files sent together in a folder with no tag are a line of files added together, not named by the folder (5 December 2026) (${JSON.stringify(o.pack)})`);
    check(o.week?.open && o.week.cards.join('|') === 'inbox/week-1.md|inbox/week-2.md' && o.earlier?.open && o.earlier.cards.join('|') === 'inbox/old-1.md', `before Latest, by when, each open, the latest first (${o.week?.cards.join(', ')}; ${o.earlier?.cards.join(', ')})`);
    await shot('inbox-latest-server-off-phone.png');
    await p.evaluate(() => document.querySelector('#panes .pane.active h2.inboxHead[data-part="earlier"]')?.scrollIntoView());
    await shot('inbox-by-time-server-off-phone.png');
    await p.evaluate(() => document.querySelector('#panes .pane.active summary[data-chip="trip"] ~ .inboxMore').click());
    o = await page();
    check(o.trip.cards.length === 12 && !o.trip.more && new Set(o.trip.cards).size === 12, `"show N more" brings the rest into the same run of cards (${o.trip.cards.length})`);
    const tagged = await p.evaluate(() => document.querySelector('#panes .pane.active summary[data-chip="trip"] ~ .thumbs .thumb[data-path="inbox/trip-01.md"]')?.dataset.tag);
    check(tagged === 'trip', `a card under the tag's line can be taken out from under it, from its menu (${tagged})`);
    // The order switch turns "Before that" around, never Latest.
    await p.evaluate(() => document.querySelector('#panes .pane.active .listBar .sortDir')?.click());
    await until(() => [...document.querySelectorAll('#panes .pane.active article > details.inboxPeriod')].map((d) => d.dataset.period).join() === 'earlier,week', null, 5000).catch(() => {});
    o = await page();
    check(o.order.slice(0, 3).join('|') === 'h2:Latest|loose|line:#trip' && o.order.slice(-3).join('|') === 'line:Earlier|line:Earlier this week|line:Today' && o.week?.cards.join('|') === 'inbox/week-2.md|inbox/week-1.md', `the oldest first turns the times around, Latest staying the latest first (${o.order.join(' | ')})`);
    await p.evaluate(() => document.querySelector('#panes .pane.active summary[data-chip="trip"] .fwords').click());
    o = await page();
    check(!o.trip.open, 'pressed, its line closes');
    // A reload opens the reader anew: every line is open again, two rows each.
    await start('inbox/');
    await until(() => document.querySelector('#panes .pane.active summary[data-chip="trip"] ~ .thumbs .thumb[data-path]'), null, 20000).catch(() => {});
    o = await page();
    check(o.trip?.open && o.trip.cards.length === shown, `after a reload with the hub off it is open again, two rows (${o.trip?.cards.length})`);
  } finally {
    await ctx.close();
    await startHub();
    const cfg = await fetch(base + '/api/config').then((r) => r.json());
    await json('/api/config', 'PUT', { tags: (cfg.tags || []).filter((g) => g.tag !== 'trip') });
    await stopHub();
    rmSync(join(ws, 'inbox'), { recursive: true, force: true });
  }
}
// Authors in either order, with the hub's process stopped (30 November 2026, asked: "Hickel, Jason" found as "Jason
// Hickel" and the other way about; js/names.js, `findableBy` in app.js): a file whose Author detail is written one way
// is found by the find box written the other, from what the device holds; a book by its package file's author too.
async function authorsOff(name, userAgent) {
  label = name;
  rmSync(join(work, 'state'), { recursive: true, force: true });
  mkdirSync(join(ws, 'by'), { recursive: true });
  writeFileSync(join(ws, 'by', 'less is more.md'), '# Notes on a book\n\nNothing here names who wrote it.\n');
  writeFileSync(join(ws, 'by', 'doughnut.md'), '# Another\n\nNor here.\n');
  await startHub();
  const at = String(Date.now()).padStart(16, '0') + '-0000-test';
  await fetch(base + '/api/meta', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ items: [
    { path: 'by/less is more.md', fields: { artist: 'Hickel, Jason' }, at },
    { path: 'by/doughnut.md', fields: { artist: 'Kate Raworth' }, at },
  ] }) });
  const listed = await (await fetch(base + '/api/docs')).json();
  const bookAuthor = (listed.docs || listed).find((d) => /^cs-learning\.epub\//i.test(d.path) && d.bookInfo?.author)?.bookInfo.author || '';
  const { nameForms } = await import(pathToFileURL(join(hubDir, 'js', 'names.js')).href);
  const bookOther = nameForms(bookAuthor)[1] || '';   // the book's author written the other way
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'allow', ...(userAgent ? { userAgent } : {}) });
  ctx.setDefaultTimeout(15000);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  const until = (fn, arg, timeout = 15000) => p.waitForFunction(fn, arg, { timeout });
  const findFor = async (q) => {
    await p.evaluate((q) => { const b = document.getElementById('find'); b.value = q; b.dispatchEvent(new Event('input')); }, q);
    await p.waitForTimeout(150);
    return p.evaluate(() => [...document.querySelectorAll('#found .hit')].map((h) => h.dataset.path || h.textContent));
  };
  const finds = async (q, path) => { for (let i = 0; i < 40; i++) { const got = await findFor(q); if (got.some((x) => x && x.includes(path))) return got; await p.waitForTimeout(250); } return findFor(q); };
  try {
    await p.goto(base + '/');
    await until(() => document.querySelector('#tree .file, #tree summary'), null, 20000);
    await p.evaluate(() => navigator.serviceWorker.ready);
    const up = await finds('Jason Hickel', 'by/less is more.md');
    check(up.some((x) => x.includes('by/less is more.md')), `with the hub up, "Jason Hickel" finds the file whose Author is "Hickel, Jason" (${up.join(' | ')})`);
    await findFor('');
    await p.waitForTimeout(800);   // the details kept on the device
    await stopHub();
    await p.reload();
    await until(() => document.querySelector('#tree .file, #tree summary'), null, 20000);
    const a = await finds('Jason Hickel', 'by/less is more.md');
    check(a.some((x) => x.includes('by/less is more.md')), `with the hub off, "Jason Hickel" finds the file whose Author is "Hickel, Jason" (${a.join(' | ')})`);
    const b = await finds('hickel jason', 'by/less is more.md');
    check(b.some((x) => x.includes('by/less is more.md')), `and "hickel jason", a catalogue's way (${b.join(' | ')})`);
    const c = await finds('Raworth, Kate', 'by/doughnut.md');
    check(c.some((x) => x.includes('by/doughnut.md')) && !c.some((x) => x.includes('by/less is more.md')), `"Raworth, Kate" finds the file whose Author is "Kate Raworth", and not the other (${c.join(' | ')})`);
    if (bookOther && bookOther !== bookAuthor) {
      const d = await finds(bookOther, 'cs-learning.epub');
      check(d.some((x) => /cs-learning\.epub/i.test(x)), `a book is found by its package file's author written the other way, "${bookOther}" for "${bookAuthor}" (${d.join(' | ')})`);
    } else check(true, `the fixture's book names no author with two words (${JSON.stringify(bookAuthor)}): its other order not tried`);
  } catch (e) { check(false, 'authors: ' + e.message.split('\n')[0]); }
  await ctx.close();
  if (server.exitCode === null && server.signalCode === null) await stopHub();
  rmSync(join(ws, 'by'), { recursive: true, force: true });
}
// Music on the inbox's page is one card (3 December 2026, asked: "don't show every song I add to the hub in the inbox,
// just show a music card, to link to the music app and indicate its been updated"), with the hub's process stopped:
// no track is a card or a line of its own, a voice memo is (a Recording, not a song), the Music card stands where the
// latest track came and says how many are new; pressed, it opens the Music app, after which they are seen.
async function inboxMusicOff(name, userAgent) {
  label = name;
  rmSync(join(work, 'state'), { recursive: true, force: true });
  rmSync(join(ws, 'inbox'), { recursive: true, force: true });
  rmSync(join(ws, 'Voice memos'), { recursive: true, force: true });
  mkdirSync(join(ws, 'inbox'), { recursive: true });
  mkdirSync(join(ws, 'Voice memos'), { recursive: true });
  // The memo and the notes set ahead of the workspace's own files (as `inboxgroups` does): Latest begins with them. The
  // songs came a little before now, so opening Music (now) sees them all.
  const now = Date.now() / 1000, top = now + 9 * 3600;
  const tracks = [['inbox/nd-1.wav', now - 1800], ['inbox/nd-2.wav', now - 1810], ['inbox/solo.wav', now - 7200], ['Voice memos/memo.wav', top - 600]];
  tracks.forEach(([p, t], i) => { const b = silence(1); b[60] = i + 1; const f = join(ws, p); writeFileSync(f, b); utimesSync(f, t, t); });   // bytes of their own: not one item
  for (const [p, t] of [['inbox/note.md', top - 300], ['inbox/s1.md', top - 3 * 3600]]) { const f = join(ws, p); writeFileSync(f, `# ${p}\n\nIn the inbox.\n`); utimesSync(f, t, t); }
  await startHub();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'allow', ...(userAgent ? { userAgent } : {}) });
  ctx.setDefaultTimeout(15000);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  const until = (fn, arg, timeout = 15000) => p.waitForFunction(fn, arg, { timeout });
  const start = async (doc) => { await p.goto(base + (doc ? '/?doc=' + encodeURIComponent(doc) : '/')); await until(() => document.querySelector('#tree .file, #tree summary'), null, 20000); };
  const shot = async (file) => { if (shots) await p.screenshot({ path: join(shots, file) }); };
  const page = () => p.evaluate(() => {
    const a = document.querySelector('#panes .pane.active article');
    const card = a?.querySelector('.thumb.musicCard');
    return {
      cards: (a?.querySelectorAll('.thumb.musicCard') || []).length,
      order: [...(a?.querySelectorAll(':scope > h2.inboxHead, :scope > .thumbs > .thumb') || [])].slice(0, 4).map((x) => (x.matches('h2') ? 'h2:' + x.textContent : x.classList.contains('musicCard') ? 'Music' : (x.dataset.path || '').replace(/^inbox\//, ''))),
      songs: [...(a?.querySelectorAll('[data-path$=".wav"]') || [])].map((x) => x.dataset.path).filter((x) => !x.startsWith('Voice memos/')),
      says: card?.querySelector('b small')?.textContent || '', badge: card?.querySelector('.newBadge')?.textContent || '',
    };
  });
  try {
    await start();
    await p.evaluate(() => navigator.serviceWorker.ready);
    if (!(await p.evaluate(() => !!navigator.serviceWorker.controller))) await start();
    await start('inbox/');
    await until(() => document.querySelector('#panes .pane.active .thumb.musicCard'), null, 20000).catch(() => {});
    await stopHub();
    await start('inbox/');
    await until(() => document.querySelector('#panes .pane.active .thumb.musicCard'), null, 20000).catch(() => {});
    const o = await page();
    check(!o.songs.length, `no song is a card or a line of its own on the inbox's page (${o.songs.join(', ')})`);
    const want = ['h2:Latest', 'note.md', 'Voice memos/memo.wav', 's1.md'];
    check(o.order.join('|') === want.join('|') && o.cards === 1, `one Music card (${o.cards}); a voice memo stays a card of its own (${o.order.join(' | ')})`);
    const n = Number(o.badge);
    check(n >= 3 && o.says.startsWith(`${n} new songs since you last opened Music`), `the card says how many are new, the three just added among them ("${o.says}", badge ${o.badge})`);
    await p.evaluate(() => document.querySelector('#panes .pane.active .thumb.musicCard')?.scrollIntoView({ block: 'center' }));
    await shot('inbox-music-card-server-off-phone.png');
    await p.click('#panes .pane.active .thumb.musicCard');
    await until(() => document.querySelector('#panes .pane.active article p.appSays'), null, 10000).catch(() => {});
    const app = await p.evaluate(() => ({ h1: document.querySelector('#panes .pane.active article h1')?.textContent || '', says: !!document.querySelector('#panes .pane.active article p.appSays') }));
    check(app.h1 === 'Music' && app.says, `pressed, it opens the Music app (${JSON.stringify(app)})`);
    await start('inbox/');
    await until(() => document.querySelector('#panes .pane.active .thumb.musicCard'), null, 20000).catch(() => {});
    const after = await page();
    check(/^\d+ songs added lately, all seen/.test(after.says) && !after.badge, `once Music was opened, nothing is new ("${after.says}")`);
  } finally {
    await ctx.close();
    rmSync(join(ws, 'inbox'), { recursive: true, force: true });
    rmSync(join(ws, 'Voice memos'), { recursive: true, force: true });
  }
}
// The search to get around, opened empty with the hub's process stopped (19 November 2026, asked): three closed panels
// (where you were and lately, the tags, the collections), nothing listed until one is pressed; the tags and the
// collections inside run from the one last added to (a collection counting what was put in the collections under it).
async function seekOff(name, userAgent) {
  label = name;
  rmSync(join(work, 'state'), { recursive: true, force: true });
  mkdirSync(join(ws, 'inbox'), { recursive: true });   // something in the inbox, so the search has its line (taken away at the end)
  writeFileSync(join(ws, 'inbox', 'arrived.md'), '# Arrived\n\nPut in the inbox.\n');
  await startHub();
  const json = (path, method, body) => fetch(base + path, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json());
  const now = Date.now();
  await json('/api/config', 'PUT', {
    frontPics: ['kept/photo.png'],   // the front page's picture, shown in the search too (21 November 2026)
    tags: [
      { tag: 'quiet-one', ts: 500, items: [{ label: 'song', target: 'kept/song.html', ts: 500 }] },   // kept first: the order shown is not the kept one
      { tag: 'middle', ts: now - 3600000, items: [{ label: 'photo', target: 'kept/photo.png' }] },   // no item times: the tag's own
      { tag: 'oldest', ts: 1000, items: [{ label: 'paper', target: 'kept/paper.pdf', ts: now - 60000 }] },   // made first, added to a minute ago
    ],
    collections: [
      { id: 'cold', name: 'Made long ago', ts: 1000, items: [{ target: 'kept/paper.pdf', ts: now - 120000 }] },
      { id: 'cmid', name: 'Reading list', ts: now - 7200000, items: [{ target: 'kept/photo.png' }] },
      { id: 'ctop', name: 'Projects', ts: 2000, items: [{ target: 'README.md', ts: 2000 }] },
      { id: 'ckid', name: 'Inside projects', parent: 'ctop', ts: now - 1000, items: [{ target: 'kept/song.html', ts: now - 1000 }] },
    ],
  });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'allow', ...(userAgent ? { userAgent } : {}) });
  ctx.setDefaultTimeout(15000);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  const until = (fn, arg, timeout = 15000) => p.waitForFunction(fn, arg, { timeout });
  const shot = async (file) => { if (shots) await p.screenshot({ path: join(shots, file) }); };
  const opened = (doc) => p.goto(base + '/?doc=' + encodeURIComponent(doc)).then(() => until((d) => new URLSearchParams(location.search).get('doc') === d && document.querySelector('.pane.active .tab.active'), doc, 20000));
  try {
    await p.goto(base + '/');
    await until(() => document.querySelector('#tree .file, #tree summary'), null, 20000);
    await p.evaluate(() => navigator.serviceWorker.ready);
    // Search to get around, chosen as from the settings; then a few documents read, so there is a where and a lately.
    await p.evaluate(async () => { const { store } = await import('/local.js'); store.set('view', { ...(store.get('view') || {}), nav: 'search' }); });
    for (const d of ['kept/other.html', 'kept/song.html', 'README.md']) await opened(d);
    // The front page's picture kept on this device, so the search can show it with the hub off.
    await p.goto(base + '/?doc=' + encodeURIComponent('kept/'));
    await until(() => document.querySelector('#panes .pane.active button[data-keep="kept/photo.png"]'), null, 20000);
    await p.evaluate(() => document.querySelector('#panes .pane.active button[data-keep="kept/photo.png"]').click());
    const kept = await p.evaluate(async () => { const { idb } = await import('/local.js'); for (let i = 0; i < 60; i++) { if (((await idb.keys('docs')) || []).some((k) => String(k).includes('kept/photo.png'))) return true; await new Promise((ok) => setTimeout(ok, 250)); } return false; });
    check(kept, 'the front page\'s picture is kept on this device, read back from its store');
    await opened('README.md');
    await p.waitForTimeout(500);
    await stopHub();
    await p.reload();
    await until(() => document.body.classList.contains('seek'), null, 20000);
    // In Search mode the reader opens on the search by itself (21 November 2026, asked): no key is pressed.
    await until(() => !document.getElementById('seek').hidden && document.querySelector('#seekNow > details.seekSect')).then(() => check(true, 'in Search mode the reader opens on the search, the hub off'), () => check(false, 'in Search mode the reader opens on the search, the hub off'));
    const big = await p.evaluate(() => ({ shade: getComputedStyle(document.getElementById('seekShade')).display, focus: document.activeElement?.id }));
    check(big.focus === 'find', `its box has the keys (${big.focus}); behind it the page is ${big.shade === 'none' ? 'the search itself, the whole screen on a phone' : 'dimmed'}`);
    const shut = await p.evaluate(() => ({ sects: [...document.querySelectorAll('#seekNow > details.seekSect')].map((d) => d.dataset.sect + (d.open ? ':open' : '')), listed: !!document.querySelector('#seekNow .hit, #seekNow .whereRow, #seekNow .tag'), names: [...document.querySelectorAll('#seekNow > details.seekSect > summary b')].map((b) => b.textContent) }));
    check(shut.sects.join() === 'inbox,tags,where,kinds,apps,colls' && !shut.listed, `with the hub off, the search opens on the inbox's line over five closed panels, the tags first under it (30 November 2026, asked), nothing listed (${shut.names.join(' | ')})`);
    // The front page's chosen pictures over the panels, small, in columns (21 November 2026, asked), from this device.
    const pics = await until(() => { const f = [...document.querySelectorAll('#seekNow > .seekPics .fp')]; return f.length && f.every((x) => x.querySelector('img').complete && x.querySelector('img').naturalWidth > 0) && f.map((x) => x.dataset.path); }).then((h) => h.jsonValue(), () => null);
    const first = await p.evaluate(() => document.querySelector('#seekNow').firstElementChild?.className);
    check(pics?.join() === 'kept/photo.png' && first === 'seekPics', `the front page's pictures are first in the search, drawn from this device (${pics}; first: ${first})`);
    await p.evaluate(() => document.activeElement?.blur());
    await shot('closed-server-off-phone.png');
    const press = async (key) => {
      await p.tap(`#seekNow details.seekSect[data-sect="${key}"] > summary`);
      await until((k) => document.querySelector(`#seekNow details.seekSect[data-sect="${k}"][open] > .seekIn`), key);
    };
    await press('where');
    const lately = await p.evaluate(() => [...document.querySelectorAll('#seekNow [data-sect="where"] .hit')].map((h) => h.dataset.path));
    check(lately.length >= 1 && !lately.includes('README.md'), `pressed, the first shows where you were and what was opened lately (${lately})`);
    await press('tags');
    const tags = await p.evaluate(() => [...document.querySelectorAll('#seekNow [data-sect="tags"] .tags > .tag')].map((b) => b.dataset.chip));
    check(tags.join() === 'oldest,middle,quiet-one', `the tags run from the one last added to (${tags})`);
    await press('colls');
    const colls = await p.evaluate(() => [...document.querySelectorAll('#seekNow [data-sect="colls"] .tag')].map((b) => b.firstChild.textContent));
    check(colls.join() === 'Projects,Made long ago,Reading list', `the collections too, one counting what was put in those under it (${colls})`);
    await press('apps');
    const apps = await p.evaluate(() => [...document.querySelectorAll('#seekNow [data-sect="apps"] .appCard .pickName')].map((b) => b.textContent));
    check(['YouTube Shelf', 'Writings', 'Studio', 'Console'].every((a) => apps.includes(a)) && apps.at(-1) === 'Add…', `the apps as cards, the hub's own first, "Add…" last (${apps.join(', ')})`);
    await p.evaluate(() => { document.activeElement?.blur(); document.querySelector('#seek .seekBody').scrollTop = 0; });
    await p.mouse.move(0, 0);
    await p.waitForTimeout(400);
    await shot('opened-server-off-phone.png');
    await p.tap('#seekNow [data-sect="colls"] .tag');
    await until(() => new URLSearchParams(location.search).get('doc') === 'collection:ctop/' && document.getElementById('seek').hidden).then(() => check(true, 'a collection there opens its page, the search closing'), () => check(false, 'a collection there opens its page, the search closing'));
    // The inbox's line goes to the inbox's page rather than opening out (20 November 2026, asked).
    await p.keyboard.press('/');
    await until(() => !document.getElementById('seek').hidden && document.querySelector('#seekNow > details.seekSect[data-sect="inbox"]'));
    await p.tap('#seekNow details.seekSect[data-sect="inbox"] > summary');
    await until(() => new URLSearchParams(location.search).get('doc') === 'inbox/' && document.getElementById('seek').hidden && document.querySelector('.pane.active h1')?.textContent === 'Inbox').then(() => check(true, 'the inbox\'s line opens the inbox, the search closing'), () => check(false, 'the inbox\'s line opens the inbox, the search closing'));
    await shot('inbox-opened-server-off-phone.png');
    // A picture there opens it, the search closing.
    await p.keyboard.press('/');
    await until(() => !document.getElementById('seek').hidden && document.querySelector('#seekNow .seekPics .fp'));
    await p.tap('#seekNow .seekPics .fp');
    await until(() => new URLSearchParams(location.search).get('doc') === 'kept/photo.png' && document.getElementById('seek').hidden).then(() => check(true, 'a picture there opens it, the search closing'), () => check(false, 'a picture there opens it, the search closing'));
    // An app there opens in a tab of its own, the search closing (22 November 2026, asked).
    await p.keyboard.press('/');
    await until(() => !document.getElementById('seek').hidden && document.querySelector('#seekNow details.seekSect[data-sect="apps"]'));
    await p.evaluate(() => { const d = document.querySelector('#seekNow details.seekSect[data-sect="apps"]'); if (!d.open) d.querySelector('summary').click(); });
    await until(() => document.querySelector('#seekNow [data-sect="apps"][open] .appCard'));
    await p.evaluate(() => [...document.querySelectorAll('#seekNow [data-sect="apps"] .appCard')].find((b) => b.querySelector('.pickName').textContent === 'Console').click());
    await until(() => new URLSearchParams(location.search).get('doc') === 'devbox:console' && document.getElementById('seek').hidden).then(() => check(true, 'an app there (the console) opens, the search closing'), async () => check(false, `an app there (the console) opens, the search closing (${await p.evaluate(() => location.search)})`));
  } catch (e) { check(false, 'search panels: ' + e.message.split('\n')[0]); }
  rmSync(join(ws, 'inbox'), { recursive: true, force: true });
  await ctx.close();
  if (server.exitCode === null && server.signalCode === null) await stopHub();
}
// A thing's details, the Music page and the Studio (ORGANIZATION.md, step 6; app.js, musicPart, studioBody, syncMeta;
// js/meta.js), with the hub's process stopped: what the tracks said of themselves, read while the hub was in reach, is
// kept on this device (the larger store alone), so the albums are drawn in track order with the hub off, and the
// Studio's panels with them.
function tagged(tags) {
  const enc = (s) => new TextEncoder().encode(s), safe = (n) => [(n >> 21) & 0x7f, (n >> 14) & 0x7f, (n >> 7) & 0x7f, n & 0x7f];
  const body = Object.entries(tags).flatMap(([k, v]) => { const b = [3, ...enc(v)]; return [...enc(k), ...safe(b.length), 0, 0, ...b]; });
  return Buffer.from([...enc('ID3'), 4, 0, 0, ...safe(body.length), ...body, 0xff, 0xfb, 0x90, 0, ...new Array(2000).fill(0)]);
}
async function musicOff(name, userAgent) {
  label = name;
  rmSync(join(work, 'state'), { recursive: true, force: true });
  rmSync(join(ws, '.hub-meta.jsonl'), { force: true });
  mkdirSync(join(ws, 'Album test'), { recursive: true });
  writeFileSync(join(ws, 'Album test', 'z first.mp3'), tagged({ TIT2: 'First', TPE1: 'Off Band', TALB: 'Offline Album', TRCK: '1' }));
  writeFileSync(join(ws, 'Album test', 'a second.mp3'), tagged({ TIT2: 'Second', TPE1: 'Off Band', TALB: 'Offline Album', TRCK: '2' }));
  await startHub();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'allow', ...(userAgent ? { userAgent } : {}) });
  ctx.setDefaultTimeout(15000);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  const until = (fn, arg, timeout = 15000) => p.waitForFunction(fn, arg, { timeout });
  const shot = async (file) => { if (shots) await p.screenshot({ path: join(shots, file) }); };
  const albumOrder = () => p.evaluate(() => { const s = [...document.querySelectorAll('.pane.active .musicPage summary')].find((x) => x.querySelector('b')?.textContent === 'Offline Album'); return s ? [...s.parentNode.querySelectorAll('[data-path]')].map((x) => x.dataset.path) : null; });
  const openAlbum = async () => {
    await until(() => [...document.querySelectorAll('.pane.active .musicPage summary b')].some((b) => b.textContent === 'Albums'), null, 20000);
    await p.evaluate(() => [...document.querySelectorAll('.pane.active .musicPage summary')].find((s) => s.querySelector('b')?.textContent === 'Albums').click());
    await until(() => [...document.querySelectorAll('.pane.active .musicPage summary b')].some((b) => b.textContent === 'Offline Album'));
    await p.evaluate(() => [...document.querySelectorAll('.pane.active .musicPage summary')].find((s) => s.querySelector('b')?.textContent === 'Offline Album').click());
    await until(() => [...document.querySelectorAll('.pane.active .musicPage summary')].find((s) => s.querySelector('b')?.textContent === 'Offline Album')?.parentNode.querySelectorAll('[data-path]').length === 2);
  };
  try {
    await p.goto(base + '/?doc=' + encodeURIComponent('kind:music/'));
    await until(() => document.querySelector('.pane.active .musicBar'), null, 20000);
    await p.evaluate(() => navigator.serviceWorker.ready);
    // Read by the page itself while it is open (asked 22 November 2026); nothing to press.
    await openAlbum();
    check((await albumOrder()).join() === 'Album test/z first.mp3,Album test/a second.mp3', 'with the hub in reach, the tracks read on the device and grouped as their album, in track order');
    const kept = await p.evaluate(async () => { const { store } = await import('/local.js'); for (let i = 0; i < 40; i++) { if (Object.keys(localStorage).every((k) => !k.startsWith('meta:'))) { const db = await new Promise((ok) => { const r = indexedDB.open('hub'); r.onsuccess = () => ok(r.result); r.onerror = () => ok(null); }); if (db) { const keys = await new Promise((ok) => { const t = db.transaction('kv').objectStore('kv').getAllKeys(); t.onsuccess = () => ok(t.result); t.onerror = () => ok([]); }); db.close(); if (keys.some((k) => String(k).startsWith('plain|meta:'))) return 'larger'; } } await new Promise((ok) => setTimeout(ok, 250)); } return Object.keys(localStorage).some((k) => k.startsWith('meta:')) ? 'small' : 'none'; });
    check(kept === 'larger', `the details are kept on this device in the larger store alone, not the small one (${kept})`);
    await stopHub();
    await p.goto(base + '/?doc=' + encodeURIComponent('kind:music/'));
    await openAlbum();
    check((await albumOrder()).join() === 'Album test/z first.mp3,Album test/a second.mp3', 'with the hub off, the Music page still has the album, in track order, from what this device kept');
    await shot('music-server-off-phone.png');
    await p.goto(base + '/?doc=' + encodeURIComponent('studio:/'));
    await until(() => document.querySelector('.pane.active .studioPage'), null, 20000);
    const panels = await p.evaluate(() => [...document.querySelectorAll('.pane.active .studioPage summary b')].map((b) => b.textContent).join());
    check(panels === 'Songs,Ideas,My tracks,Studying', `with the hub off, the Studio is drawn with its four panels (${panels})`);
  } catch (e) { check(false, 'music: ' + e.message.split('\n')[0] + (e.stack.match(/offline\.mjs:\d+/g) || []).slice(-2).join(' ')); }
  rmSync(join(ws, 'Album test'), { recursive: true, force: true });
  rmSync(join(ws, '.hub-meta.jsonl'), { force: true });
  await ctx.close();
  if (server.exitCode === null && server.signalCode === null) await stopHub();
}
// The same bytes (ORGANIZATION.md, step 8), with the hub's process stopped, on a phone: two files whose names and titles
// are nothing alike, the same in their bytes, are one set of versions from the hub's index; with the hub off, the page
// still counts them so, from the sets kept on this device, and the strip says they are the same bytes without asking.
async function copiesOff(name, userAgent) {
  label = name;
  rmSync(join(work, 'state'), { recursive: true, force: true });
  mkdirSync(join(ws, 'Copies test'), { recursive: true });
  const words = 'The same words in both, under names that are nothing alike.\n';
  writeFileSync(join(ws, 'Copies test', 'one thing.md'), words);
  writeFileSync(join(ws, 'Copies test', 'zebra other.md'), words);
  await startHub();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'allow', ...(userAgent ? { userAgent } : {}) });
  ctx.setDefaultTimeout(15000);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  const until = (fn, arg, timeout = 15000) => p.waitForFunction(fn, arg, { timeout });
  const shot = async (file) => { if (shots) await p.screenshot({ path: join(shots, file) }); };
  const two = () => until(() => [...document.querySelectorAll('.pane.active .item[data-path^="Copies test/"] .versions')].some((b) => b.textContent === '2 versions'), null, 40000);
  try {
    // Files put there by hand: found by the hub's pass, a few seconds after it starts.
    // Asked how far it has got (which does not hold it back, as other requests do) until it has been over everything.
    for (let i = 0; i < 120; i++) { const st = await (await fetch(base + '/api/index')).json(); if (!st.busy && st.files > 0) break; await new Promise((ok) => setTimeout(ok, 500)); }
    const sets = (await (await fetch(base + '/api/same')).json()).sets || [];
    check(sets.some((x) => x.includes('Copies test/one thing.md') && x.includes('Copies test/zebra other.md')), 'the hub’s pass finds the two put there by hand the same');
    await p.goto(base + '/?doc=' + encodeURIComponent('Copies test/'));
    await p.evaluate(() => navigator.serviceWorker.ready);
    await two();
    check(true, 'with the hub in reach, the two are one line, "2 versions"');
    await p.waitForTimeout(500);   // the sets written to this device's store
    await stopHub();
    await p.goto(base + '/?doc=' + encodeURIComponent('Copies test/'));
    await two();
    await p.evaluate(() => document.querySelector('.pane.active .item[data-path^="Copies test/"] .versions').click());
    await until(() => document.querySelectorAll('.pane.active .versionsStrip .version .exact').length === 2);
    check(true, 'with the hub off, still one set from what this device kept, and the strip says they are the same bytes');
    await shot('copies-server-off-phone.png');
  } catch (e) { check(false, 'copies: ' + e.message.split('\n')[0] + (e.stack.match(/offline\.mjs:\d+/g) || []).slice(-2).join(' ')); }
  rmSync(join(ws, 'Copies test'), { recursive: true, force: true });
  await ctx.close();
  if (server.exitCode === null && server.signalCode === null) await stopHub();
}
// One kept copy for each set of the same bytes (step 8b; REVIEW.md 175), with the hub's process stopped, on a phone: a
// PDF, a sound file and a book, each at two paths with the same bytes. The first path of each is kept; keeping the second
// fetches nothing (no /raw/ or /api/doc for it) and stores nothing under its own key: it is held by the first's copy. With
// the hub off, the second opens from that copy. Removing the first sheds it (its bytes stay for the second, and the
// first reads as not here); removing the second then lets both go. Then, with copies of both kept before the hub knew
// them the same (its pass paused), "free second copies" in "On this device" compares them here and keeps one, and both
// still open with the hub off.
async function heldOff(name, userAgent) {
  label = name;
  rmSync(join(work, 'state'), { recursive: true, force: true });
  const dir = join(ws, 'Held test');
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(join(dir, 'a'), { recursive: true });
  mkdirSync(join(dir, 'b'), { recursive: true });
  writeFileSync(join(dir, 'a', 'paper.pdf'), pdf());
  writeFileSync(join(dir, 'b', 'same paper.pdf'), pdf());
  writeFileSync(join(dir, 'a', 'tone.wav'), silence(3));
  writeFileSync(join(dir, 'b', 'tone again.wav'), silence(3));
  cpSync(join(ws, 'cs-learning.epub'), join(dir, 'a', 'book.epub'));
  cpSync(join(ws, 'cs-learning.epub'), join(dir, 'b', 'book again.epub'));
  const A = { pdf: 'Held test/a/paper.pdf', wav: 'Held test/a/tone.wav', book: 'Held test/a/book.epub' };
  const B = { pdf: 'Held test/b/same paper.pdf', wav: 'Held test/b/tone again.wav', book: 'Held test/b/book again.epub' };
  // Kept twice before the hub knew them the same (for "free second copies"): two more, the index paused meanwhile.
  writeFileSync(join(dir, 'a', 'early.wav'), silence(2));
  writeFileSync(join(dir, 'b', 'early too.wav'), silence(2));
  mkdirSync(join(ws, '.hub-index'), { recursive: true });
  writeFileSync(join(ws, '.hub-index', 'paused'), '');
  await startHub();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'allow', ...(userAgent ? { userAgent } : {}) });
  ctx.setDefaultTimeout(15000);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  const asked = [];
  const until = (fn, arg, timeout = 15000) => p.waitForFunction(fn, arg, { timeout });
  const keys = () => p.evaluate(async () => { const { idb } = await import('/local.js'); return ((await idb.keys('docs')) || []).map(String); });
  const under = async (path) => (await keys()).filter((k) => k.endsWith('|' + path) || k.includes('|' + path + '/'));
  // A file's page opened, and its own keep button pressed (a book's: the whole book); then waited on until it says kept.
  const firstPage = async (book) => { const j = await (await fetch(base + '/api/docs')).json(); return (j.docs || j).map((d) => d.path).find((x) => x.startsWith(book + '/') && /\.x?html$/i.test(x)); };
  let watching = false;   // what the hub is asked while a keep button is pressed, and only then (opening a file reads it too)
  p.on('request', (r) => { if (watching) asked.push(decodeURIComponent(r.url())); });
  const keepBy = async (path) => {
    const at = path.endsWith('.epub') ? await firstPage(path) : path;
    if (!at) throw new Error('no page of ' + path + ' listed');
    await p.goto(base + '/?doc=' + encodeURIComponent(at));
    await until((x) => new URLSearchParams(location.search).get('doc') === x && document.querySelector('.pane.active .tab .keepB'), at, 20000);
    await p.waitForLoadState('networkidle').catch(() => {});
    watching = true;
    await p.evaluate(() => { const b = document.querySelector('.pane.active .tab .keepB'); if (!b.classList.contains('kept')) b.click(); });
    await until(() => document.querySelector('.pane.active .tab .keepB.kept'), null, 30000);
    watching = false;
  };
  // A track pressed in the player's list (the player holds what was heard before), and its length shown: it read the file.
  const plays = async (path, len, what) => {
    try {
      await p.goto(base + '/?doc=' + encodeURIComponent(path));
      await until(() => document.querySelector('.pane.active tr[data-path], .pane.active .pl-time'), null, 20000);
      await until((x) => document.querySelector(`.pane.active tr[data-path="${x}"]`), path, 10000).catch(() => {});
      await p.evaluate((x) => document.querySelector(`.pane.active tr[data-path="${x}"]`)?.click(), path);
      await until(([x, l]) => document.querySelector('.pane.active .now')?.textContent.includes(x.split('/').pop()) && document.querySelector('.pane.active .pl-time')?.textContent.endsWith(' / ' + l), [path, len], 15000);
      check(true, what);
    } catch { check(false, what + '  [' + ((await p.evaluate(() => ({ now: document.querySelector('.pane.active .now')?.textContent, time: document.querySelector('.pane.active .pl-time')?.textContent })).catch(() => ({}))) && JSON.stringify(await p.evaluate(() => ({ now: document.querySelector('.pane.active .now')?.textContent, time: document.querySelector('.pane.active .pl-time')?.textContent })).catch(() => ({})))) + ']'); }
  };
  const dropBy = async (path) => {
    const at = path.endsWith('.epub') ? await firstPage(path) : path;
    await p.goto(base + '/?doc=' + encodeURIComponent(at));
    await until(() => document.querySelector('.pane.active .tab .keepB.kept'), null, 20000);
    await p.evaluate(() => document.querySelector('.pane.active .tab .keepB').click());
    await until(() => !document.querySelector('.pane.active .tab .keepB.kept'), null, 20000);
  };
  const opens = async (path, test, what) => {
    try { await p.goto(base + '/?doc=' + encodeURIComponent(path)); await until(test, null, 20000); check(true, what); }
    catch { check(false, what + '  [' + ((await p.evaluate(() => document.getElementById('panes')?.innerText.slice(0, 160)).catch(() => '')) || '').replace(/\s+/g, ' ') + ']'); }
  };
  const pdfDrawn = () => document.querySelector('.pdfpage canvas') && /Offline page 1/.test(document.querySelector('.pdftext')?.textContent || '');
  const wavRead = () => /0:00 \/ 0:03/.test(document.getElementById('panes').innerText);
  const bookShown = () => document.querySelector('#panes article p, #panes iframe') && !/not on this device|not reachable/.test(document.getElementById('panes').innerText);
  try {
    await p.goto(base + '/');
    await p.evaluate(() => navigator.serviceWorker.ready);
    if (!(await p.evaluate(() => !!navigator.serviceWorker.controller))) { await p.goto(base + '/'); await p.evaluate(() => navigator.serviceWorker.ready); }
    // Both early tracks kept with the index paused: no set known, so each is fetched and kept as its own.
    await keepBy('Held test/a/early.wav');
    await keepBy('Held test/b/early too.wav');
    check((await under('Held test/a/early.wav')).length === 1 && (await under('Held test/b/early too.wav')).length === 1, 'kept before the hub knew them the same, each has a copy of its own');
    await fetch(base + '/api/index', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pause: false }) });
    let sets = [];
    for (let i = 0; i < 120; i++) {
      const st = await (await fetch(base + '/api/index')).json();
      sets = (await (await fetch(base + '/api/same')).json()).sets || [];
      if (!st.busy && st.whole && sets.length >= 4) break;
      await new Promise((ok) => setTimeout(ok, 500));
    }
    const pairs = [[A.pdf, B.pdf], [A.wav, B.wav], [A.book, B.book], ['Held test/a/early.wav', 'Held test/b/early too.wav']];
    check(pairs.every(([a, b]) => sets.some((s) => s.includes(a) && s.includes(b))), `the hub's pass finds each pair the same (${sets.length} sets)`);
    // The sets reach the page (asked after the list, at most every 20 s): a fresh start asks at once.
    await p.goto(base + '/');
    await p.waitForFunction(async () => { const { store } = await import('/local.js'); const root = (await (await fetch('/api/config')).json()).root; return (store.get('copies:' + root) || []).length >= 4; }, null, { timeout: 40000, polling: 500 });
    // The first of each pair kept, then the second: the second fetches nothing and stores nothing of its own.
    for (const k of ['pdf', 'wav', 'book']) await keepBy(A[k]);
    asked.length = 0;
    for (const k of ['pdf', 'wav', 'book']) await keepBy(B[k]);
    const fetched = asked.filter((u) => /\/raw\/Held test\/b\/|\/api\/doc\?path=Held test\/b\//.test(u));
    check(!fetched.length, `keeping the second path of each fetched none of it (${fetched.slice(0, 3).join(', ') || 'nothing'}; asked the hub's SHA-256: ${asked.filter((u) => /\/api\/sha256/.test(u)).length})`);
    const own = [];
    for (const k of ['pdf', 'wav', 'book']) own.push(...(await under(B[k])));
    check(!own.length, `nothing is stored under the second paths' own keys (${own.length})`);
    const marks = [];
    for (const k of ['pdf', 'wav']) { await p.goto(base + '/?doc=' + encodeURIComponent(B[k])); marks.push(await until(() => document.querySelector('.pane.active .tab .keepB.kept')?.title || '', null, 15000).then((h) => h.jsonValue()).catch(() => '')); }
    check(marks.every((t) => /^On this device \(the same file as “(paper\.pdf|tone\.wav)”, Held test\/a: kept once\)/.test(t)), `each held path says it is on this device, the same file as the first, kept once (${marks.map((t) => t.slice(0, 70)).join(' | ')})`);
    const bPage = await firstPage(B.book);
    await p.waitForTimeout(500);
    await stopHub();
    // With the hub off, the second paths open from the first's copies.
    await opens(B.pdf, pdfDrawn, 'with the hub off, the held PDF opens, its text drawn');
    await opens(B.wav, wavRead, 'the held sound file is loaded into the player');
    await opens(bPage, bookShown, `a page of the held book shows (${bPage})`);
    // Removing the first PDF: shed (its bytes stay for the second), the first reads as not here, the second still opens.
    await dropBy(A.pdf);
    check((await under(A.pdf)).length === 1, 'the first PDF removed by hand stays stored, for the path that holds it');
    const said = await p.evaluate(() => document.body.textContent.match(/“paper\.pdf” is off this device[^)]*\)?[^:]*/)?.[0] || '');
    check(/same paper\.pdf/.test(said) && /same bytes/.test(said), `the reader says so, naming the other path (${said.slice(0, 140)})`);
    check(await p.evaluate(() => !document.querySelector('.pane.active .tab .keepB.kept')), 'the first PDF reads as not on this device');
    await opens(B.pdf, pdfDrawn, 'the second still opens from it, the hub off');
    // Removing the second: both go.
    await dropBy(B.pdf);
    check(!(await under(A.pdf)).length && !(await under(B.pdf)).length, 'removing the second lets the copy go: nothing of either is stored');
    // The order the other way: the second removed first lets only its hold go.
    await dropBy(B.wav);
    check((await under(A.wav)).length === 1, 'removing a held path takes only its hold, never its holder\'s bytes');
    await opens(A.wav, wavRead, 'and the first still plays');
  } catch (e) { check(false, 'held: ' + e.message.split('\n')[0] + ' ' + (e.stack.match(/offline\.mjs:\d+/g) || []).slice(-2).join(' ')); }
  // "free second copies": the two early tracks, each kept as its own, are made one with the hub in reach.
  try {
    await startHub();
    await p.goto(base + '/');
    await until(() => document.querySelector('#tree .file, #tree summary'), null, 20000);
    await p.click('#mFiles');
    await p.click('#settingsBtn');
    await p.evaluate(() => [...document.querySelectorAll('#settings button')].find((b) => /everything on this device/.test(b.textContent))?.click());
    await until(() => /Copies kept here/.test(document.getElementById('gate').innerText) && !/Measuring/.test(document.getElementById('gate').innerText), null, 20000);
    const offer = await p.evaluate(() => [...document.querySelectorAll('#gate p')].find((x) => /second cop/.test(x.textContent))?.textContent || '');
    check(/^1 copy here is a second copy/.test(offer), `"On this device" offers to free the one second copy, with its room as measured (${offer})`);
    // A refusal to write which path reads which: nothing is let go of.
    await p.evaluate(async () => { const { local } = await import('/local.js'); window.__saved = local.saved; local.saved = async () => false; });
    const press = () => p.evaluate(() => { const b = [...document.querySelectorAll('#gate p button')].find((x) => /^free|free them\?/.test(x.textContent)); b?.click(); return b?.textContent; });
    await press(); await press();
    await until(() => /could not be written here/.test(document.getElementById('gate').innerText), null, 20000);
    check((await under('Held test/a/early.wav')).length === 1 && (await under('Held test/b/early too.wav')).length === 1, 'the hold not written: both copies stay');
    await p.evaluate(async () => { const { local } = await import('/local.js'); local.saved = window.__saved; });
    await press(); await press();
    await until(() => /second copy freed/.test(document.getElementById('gate').innerText), null, 20000);
    const left = (await under('Held test/a/early.wav')).length + (await under('Held test/b/early too.wav')).length;
    check(left === 1, `freed: one copy stays for both paths (${left} stored)`);
    await stopHub();
    await plays('Held test/a/early.wav', '0:02', 'with the hub off, the first early track plays');
    await plays('Held test/b/early too.wav', '0:02', 'and the second, from the same copy');
  } catch (e) { check(false, 'free second copies: ' + e.message.split('\n')[0] + ' ' + (e.stack.match(/offline\.mjs:\d+/g) || []).slice(-2).join(' ')); }
  rmSync(dir, { recursive: true, force: true });
  rmSync(join(ws, '.hub-index', 'paused'), { force: true });
  await ctx.close();
  if (server.exitCode === null && server.signalCode === null) await stopHub();
}
// Kinds and the short home (21 November 2026, asked; app.js, kindBody, shortHome, drawKinds; js/kinds.js), with the
// hub's process stopped, on a phone: the front page is short (the inbox's line, a tile for each Kind, the collections
// last added to, the apps) with the folders one press away; a Kind's page has what is of that Kind under its tags, the
// tag last added to first, and "Untagged" last, nothing left out; a card there opens the file from this device.
async function kindsOff(name, userAgent) {
  label = name;
  rmSync(join(work, 'state'), { recursive: true, force: true });
  mkdirSync(join(ws, 'inbox'), { recursive: true });
  writeFileSync(join(ws, 'inbox', 'arrived.md'), '# Arrived\n\nPut in the inbox.\n');
  mkdirSync(join(ws, 'Voice memos'), { recursive: true });
  writeFileSync(join(ws, 'Voice memos', 'memo.wav'), silence(1));
  mkdirSync(join(ws, 'Focus Aid clips', 'laptop'), { recursive: true });
  writeFileSync(join(ws, 'Focus Aid clips', 'laptop', 'clip.md'), '---\ntitle: A clip\ntags: [raft]\n---\n\n> A passage clipped.\n');
  await startHub();
  const now = Date.now();
  await fetch(base + '/api/config', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
    tags: [
      { tag: 'older', ts: 1000, items: [{ target: 'kept/paper.pdf', ts: 1000 }, { target: 'names/short.md', ts: 1000 }] },
      { tag: 'Newer', ts: now, items: [{ target: 'names/short.md', ts: now }, { target: 'kept/quiet.wav', ts: now }] },
      { tag: 'Shelf', ts: 500, items: [] },   // holds nothing itself: the book is under the tag under it
      { tag: 'Shelf:reading', ts: 500, items: [{ target: 'cs-learning.epub', ts: 500 }] },
    ],
    collections: [{ id: 'cold', name: 'Made long ago', ts: 1000, items: [{ target: 'kept/paper.pdf', ts: 1000 }] }, { id: 'cnew', name: 'Added to now', ts: 2000, items: [{ target: 'README.md', ts: now }] }, { id: 'cbook', name: 'Book pile', ts: 500, items: [{ target: 'cs-learning.epub', ts: 500 }] }],
  }) });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'allow', ...(userAgent ? { userAgent } : {}) });
  ctx.setDefaultTimeout(15000);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  const until = (fn, arg, timeout = 15000) => p.waitForFunction(fn, arg, { timeout });
  const shot = async (file) => { if (shots) await p.screenshot({ path: join(shots, file) }); };
  const at = (doc) => until((d) => new URLSearchParams(location.search).get('doc') === d, doc, 20000);
  // A Kind's page is a table of its tags unless cards are chosen (24 November 2026, asked): its panels are with cards.
  const cardsOn = async () => {
    await until(() => [...document.querySelectorAll('.pane.active .viewAs button')].some((b) => b.textContent === 'cards'), null, 20000);
    await p.evaluate(() => { const b = [...document.querySelectorAll('.pane.active .viewAs button')].find((x) => x.textContent === 'cards'); if (b.getAttribute('aria-pressed') !== 'true') b.click(); });
  };
  try {
    await p.goto(base + '/');
    await until(() => document.querySelector('#tree .file, #tree summary') && document.querySelector('.pane.active .kindTile'), null, 20000);
    await p.evaluate(() => navigator.serviceWorker.ready);
    // The Books gallery seen with the hub in reach: its covers drawn and kept on this device (keepBookArt), the book not kept.
    await p.evaluate(() => document.querySelector('.pane.active .homeBooks')?.scrollIntoView());
    const coverKept = await p.evaluate(async () => { const { idb } = await import('/local.js'); for (let i = 0; i < 80; i++) { if (((await idb.keys('docs')) || []).some((k) => String(k).startsWith('art ') && decodeURIComponent(String(k)).endsWith('cs-learning.epub'))) return true; await new Promise((ok) => setTimeout(ok, 250)); } return false; });
    check(coverKept, 'the Books gallery keeps a book\'s cover on this device as it draws it, the book itself not kept');
    // One document kept from its card on a Kind's page, to open from there once the hub is off.
    await p.goto(base + '/?doc=' + encodeURIComponent('kind:document/'));
    await cardsOn();
    await until(() => document.querySelector('.pane.active .kindPage > .panels:not(.kindColls) > details > summary'), null, 20000);
    await p.tap('.pane.active .kindPage > .panels:not(.kindColls) > details:first-child > summary .fwords');
    await until(() => document.querySelector('.pane.active .kindPage > .panels:not(.kindColls) > details[open] .thumb .keepB'));
    await p.tap('.pane.active .kindPage > .panels:not(.kindColls) > details[open] .thumb .keepB');
    const here = await p.evaluate(async () => { const { idb } = await import('/local.js'); for (let i = 0; i < 60; i++) { if (((await idb.keys('docs')) || []).some((k) => String(k).includes('names/short.md'))) return true; await new Promise((ok) => setTimeout(ok, 250)); } return false; });
    check(here, 'a card on a Kind\'s page keeps its document on this device, read back from its store');
    await p.waitForTimeout(500);
    await stopHub();
    await p.goto(base + '/?doc=FRONTPAGE.md');
    await until(() => document.querySelector('.pane.active .kindTile'), null, 20000);
    const home = await p.evaluate(() => {
      const a = document.querySelector('.pane.active article');
      return { tiles: [...a.querySelectorAll('.kindTile:not(.studioTile)')].map((b) => [b.dataset.path, b.querySelector('b').textContent, Number(b.querySelector('small').textContent)]),
        inbox: a.querySelector('details.homeInbox .fwords')?.textContent || '', heads: [...a.querySelectorAll('.library h5')].map((h) => h.firstChild.textContent),
        lately: [...a.querySelectorAll('.homeCollGrid .thumb.coll .nm')].map((b) => b.textContent), tagTiles: [...a.querySelectorAll('.tagTiles .tagTile')].map((b) => b.querySelector('b').textContent + ' ' + b.querySelector('small').textContent), apps: [...a.querySelectorAll('.homeApps .tag')].map((b) => b.firstChild.textContent),
        folders: a.querySelectorAll('summary[data-folder]').length, sw: a.querySelector('.homeFolders button')?.textContent || '', wide: document.documentElement.scrollWidth > innerWidth + 1 };
    });
    const count = Object.fromEntries(home.tiles.map(([path, , n]) => [path, n]));
    check(home.tiles.length >= 6 && home.tiles.every(([path, nm, n]) => /^kind:[a-z]+\/$/.test(path) && nm && n > 0) && count['kind:recording/'] === 1 && count['kind:clip/'] === 1 && count['kind:book/'] >= 1,
      `with the hub off, the front page has a tile for each Kind with what is in it (${home.tiles.map(([, nm, n]) => nm + ' ' + n).join(', ')})`);
    check(/Inbox/.test(home.inbox) && home.heads.join() === 'Tags,Collections,Kinds,Apps,Books' && home.tagTiles.join() === 'Newer 2,older 2,Shelf +1' && home.lately.join() === 'Added to now,Made long ago,Book pile' && home.apps.includes('Page capture') && home.apps.at(-1).startsWith('+ Add'),
      `the inbox's line, then the tags (a nested one under its first name) and the collections as cards, the last added to first, the Kinds, the apps (${home.heads}; ${home.tagTiles}; ${home.lately}; ${home.apps.length} apps)`);
    check(home.folders === 0 && !home.sw && !home.wide, 'no folder is listed on it, and no switch for them at its foot (the settings have it, since 5 December 2026); nothing wider than the screen');
    await shot('home-server-off-phone.png');
    // The Books gallery at the foot (30 November 2026, asked): books, tags and collections in one grid, the last read
    // first; a tag's or a collection's card stands with the book read last in it, before it on a tie.
    const shelf = await p.evaluate(() => {
      const box = document.querySelector('.pane.active .homeBooks');
      if (!box) return null;
      const cards = [...box.querySelectorAll('.thumbs.shelf > .thumb')].map((t) => [t.dataset.holds || 'book', t.dataset.path, t.querySelector('b small')?.textContent || '', t.dataset.target || '']);
      return { last: box === [...document.querySelectorAll('.pane.active article .library')].at(-1), cards, page: box.querySelector('.homeBooksAll')?.dataset.path };
    });
    const iBook = shelf?.cards.findIndex(([k, path]) => k === 'book' && /^cs-learning\.epub\//.test(path)) ?? -1;
    const iTag = shelf?.cards.findIndex(([k, path]) => k === 'tag' && path === 'tag:Shelf/') ?? -1, iColl = shelf?.cards.findIndex(([k, path]) => k === 'collection' && path === 'collection:cbook/') ?? -1;
    const iKid = shelf?.cards.findIndex(([k, path]) => k === 'tag' && path === 'tag:Shelf%3Areading/') ?? -1;
    check(shelf && shelf.last && shelf.page === 'kind:book/' && iBook >= 0 && iTag >= 0 && iKid >= 0 && iColl >= 0 && iColl < iTag && iTag < iBook && iKid < iBook && /1 book/.test(shelf.cards[iTag][2]) && shelf.cards[iTag][3] === '#Shelf' && /collection/.test(shelf.cards[iColl][2]),
      `with the hub off, the Books gallery is last on the front page, the book, its tags (a parent holding the book under the tag under it, picked as the tag) and its collection cards in one grid (${JSON.stringify(shelf)})`);
    await p.evaluate(() => document.querySelector('.pane.active .homeBooks').scrollIntoView());
    const pics = await until(() => { const t = [...document.querySelectorAll('.pane.active .homeBooks .thumbs.shelf > .thumb')]; return t.length && t.every((x) => x.querySelector(':scope > img')) && t.length; }, null, 15000).then((h) => h.jsonValue(), () => 0);
    check(pics >= 4, `with the hub off, every card of the Books gallery (the book, its tags, its collection) shows the book's cover kept here (${pics})`);
    await shot('home-books-server-off-phone.png');
    await p.tap('.pane.active .homeBooks .thumb[data-holds="tag"][data-path="tag:Shelf/"]');
    await at('tag:Shelf/').then(() => check(true, 'a tag\'s card in the Books gallery opens its page, the hub off'), () => check(false, 'a tag\'s card in the Books gallery opens its page, the hub off'));
    await p.goto(base + '/?doc=FRONTPAGE.md');
    await until(() => document.querySelector('.pane.active .kindTile'), null, 20000);
    // A Kind's page.
    await p.tap('.pane.active .kindTile[data-path="kind:document/"]');
    await at('kind:document/');
    await until(() => document.querySelector('.pane.active .kindPage details.inboxFolder'));
    // As a table, with the hub off: a line for each tag, then the untagged as lines; back to cards after.
    await p.evaluate(() => [...document.querySelectorAll('.pane.active .viewAs button')].find((b) => b.textContent === 'table').click());
    await until(() => document.querySelector('.pane.active .kindTable tbody tr[data-chip]'), null, 20000);
    const tbl = await p.evaluate(() => ({ tags: [...document.querySelectorAll('.pane.active .kindTable > .collWrap tbody tr[data-chip]')].map((r) => r.dataset.chip), untagged: document.querySelectorAll('.pane.active .itemsTable tbody tr').length, panels: document.querySelectorAll('.pane.active details.inboxFolder').length, wide: document.documentElement.scrollWidth > innerWidth }));
    check(tbl.tags.join() === 'Newer,older' && tbl.untagged > 0 && !tbl.panels && !tbl.wide, `as a table with the hub off: a line for each tag, then the untagged, no panels, nothing wider than the screen (${JSON.stringify(tbl)})`);
    await shot('kind-table-server-off-phone.png');
    await cardsOn();
    await until(() => document.querySelector('.pane.active .kindPage details.inboxFolder'));
    const page = await p.evaluate(() => {
      const a = document.querySelector('.pane.active article');
      return { title: a.querySelector('h1').textContent, says: a.querySelector('.kindSays').textContent, panels: [...a.querySelectorAll('.kindPage > .panels:not(.kindColls) > details')].map((d) => [d.querySelector('summary b').textContent, parseInt(d.querySelector('summary small').textContent, 10), d.open]) };
    });
    const total = parseInt(page.says, 10), untagged = page.panels.find(([n]) => n === 'Untagged')?.[1] || 0;
    check(page.title === 'Documents' && total === count['kind:document/'] && page.panels.map(([n]) => n).join() === '#Newer,#older,Untagged' && page.panels.every(([, , open]) => !open),
      `the Documents' page: its tags, the one last added to first, then Untagged, all closed (${page.panels.map(([n, c]) => n + ' ' + c).join(', ')} of ${total})`);
    check(page.panels[0][1] === 1 && page.panels[1][1] === 2 && untagged === total - 2, `one document under two tags is under both, and counted once: ${total} = 2 tagged + ${untagged} untagged`);
    // The collections that hold documents, first, over the tags (24 November 2026, asked: "Collections should show more prominent and first on pages before tags").
    const colls = await p.evaluate(() => { const a = document.querySelector('.pane.active article'), box = a.querySelector('.kindPage'); return { heads: [...box.querySelectorAll(':scope > h5.kindHead')].map((h) => h.textContent), names: [...box.querySelectorAll('.kindColls > details > summary b')].map((b) => b.textContent) }; });
    check(colls.heads.join() === 'Collections,Tags' && colls.names.length > 0, `the collections that hold documents are panels over the tags, with the hub off (${JSON.stringify(colls)})`);
    await p.tap('.pane.active .kindPage > .panels:not(.kindColls) > details:first-child > summary .fwords');
    await until(() => document.querySelector('.pane.active .kindPage > .panels:not(.kindColls) > details[open] .thumb'));
    const cards = await p.evaluate(() => [...document.querySelectorAll('.pane.active .kindPage > .panels:not(.kindColls) > details[open] .thumb')].map((t) => t.dataset.path));
    check(cards.join() === 'names/short.md', `a tag opened where it is shows its documents as cards (${cards})`);
    await shot('kind-page-server-off-phone.png');
    await p.tap('.pane.active .kindPage > .panels:not(.kindColls) > details[open] .thumb');
    await until(() => document.querySelector('.pane.active article h1')?.textContent === 'Short', null, 20000).then(() => check(true, 'a card there opens the document from this device, the hub still off'), () => check(false, 'a card there opens the document from this device, the hub still off'));
    // Music and recordings apart; a clip by the tag its file gives it.
    await p.goto(base + '/?doc=' + encodeURIComponent('kind:clip/'));
    await cardsOn();
    await until(() => document.querySelector('.pane.active .kindPage details.inboxFolder'), null, 20000);
    const clip = await p.evaluate(() => [...document.querySelectorAll('.pane.active .kindPage > .panels:not(.kindColls) > details > summary b')].map((b) => b.textContent));
    check(clip.join() === '#raft', `a Focus Aid clip is a Clip, under the tag its own file gives it (${clip})`);
    await p.goto(base + '/?doc=' + encodeURIComponent('kind:music/'));
    await cardsOn();
    await until(() => document.querySelector('.pane.active .kindPage details.inboxFolder'), null, 20000);
    const music = await p.evaluate(() => ({ says: document.querySelector('.pane.active .kindSays').textContent, cards: [...document.querySelectorAll('.pane.active .kindPage .thumb')].map((t) => t.dataset.path) }));
    check(parseInt(music.says, 10) === count['kind:music/'] && !music.cards.some((c) => c.startsWith('Voice memos/')), `a voice memo is a Recording, not Music (${music.says.split('.')[0]})`);
    // The way over a Kind's page leads back to the front page.
    const way = await p.evaluate(() => [...document.querySelectorAll('.pane.active nav.crumbs button, .pane.active nav.crumbs a')].map((b) => b.textContent.trim()).filter(Boolean));
    check(way.length >= 1, `the line over its title is the way back (${way.join(' › ')})`);
    // The file list has the Kinds too.
    await p.tap('#mFiles');
    await until(() => document.querySelector('#tree .sect.kinds .kindsBox'));
    const nav = await p.evaluate(() => ({ open: document.querySelector('#tree .kindsBox').open, lines: [...document.querySelectorAll('#tree .kindsBox .file')].map((r) => r.dataset.page).filter((x) => x.startsWith('kind:')), studio: !!document.querySelector('#tree .kindsBox .file[data-page="studio:/"]'), parts: [...document.querySelectorAll('#tree .sect.kinds > details > summary')].map((s) => s.dataset.name) }));
    check(nav.studio, 'the Studio is a line beside the Kinds');
    check(nav.open && nav.lines.length === home.tiles.length && nav.lines.includes('kind:document/') && nav.parts.join() === 'Kinds,Apps', `the file list has them under the inbox and the collections, open: ${nav.lines.length} Kinds, then ${nav.parts.slice(1)}`);
    await shot('nav-server-off-phone.png');
  } catch (e) { check(false, 'kinds: ' + e.message.split('\n')[0] + (e.stack.match(/offline\.mjs:\d+/g) || []).slice(-2).join(' ')); }
  for (const d of ['inbox', 'Voice memos', 'Focus Aid clips']) rmSync(join(ws, d), { recursive: true, force: true });
  await ctx.close();
  if (server.exitCode === null && server.signalCode === null) await stopHub();
}
// The way back (19 November 2026, asked: "the path at the top of pages should reflect the back button and its history"):
// with the hub stopped, on a phone, pages gone through by their links; over each the way back to it, its last step where
// back goes; back pressed, the way is one shorter; a step pressed goes back to it.
async function wayOff(name, userAgent) {
  label = name;
  rmSync(join(work, 'state'), { recursive: true, force: true });
  await startHub();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'allow', ...(userAgent ? { userAgent } : {}) });
  ctx.setDefaultTimeout(15000);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  const until = (fn, arg, timeout = 15000) => p.waitForFunction(fn, arg, { timeout });
  const start = async (doc) => { await p.goto(base + (doc ? '/?doc=' + encodeURIComponent(doc) : '/')); await until(() => document.querySelector('#tree .file, #tree summary'), null, 20000); };
  const shot = async (file) => { if (shots) await p.screenshot({ path: join(shots, file) }); };
  const at = (title) => until((t) => document.querySelector('#panes .pane.active article h1')?.textContent === t && document.querySelector('#panes .pane.active nav.crumbs button'), title, 20000);
  const way = () => p.evaluate(() => [...document.querySelectorAll('#panes .pane.active nav.crumbs button')].map((b) => b.textContent || b.dataset.name));
  const next = async () => { await p.evaluate(() => document.querySelector('#panes .pane.active article a[href*="FRONTPAGE"]').click()); };
  try {
    await start();
    await p.evaluate(() => navigator.serviceWorker.ready);
    if (!(await p.evaluate(() => !!navigator.serviceWorker.controller))) await start();
    await foldersOnKept(p);   // the steps here are folders' own pages: only with "show the storage folders" on (5 December 2026)
    for (const f of ['a', 'b', 'c']) { await start(`way/${f}/FRONTPAGE.md`); await at({ a: 'Alpha', b: 'Beta', c: 'Gamma' }[f]); }   // a front page is kept by itself
    await p.waitForTimeout(500);
    await stopHub();
    await start('way/a/FRONTPAGE.md');
    await at('Alpha');
    for (let i = 0; i < 50 && !(await p.evaluate(async () => { const { store } = await import('/local.js'); return store.get('layout:' + store.get('hub:config')?.root)?.panes?.some((x) => x.active === 'way/a/FRONTPAGE.md'); })); i++) await p.waitForTimeout(100);
    await start('way/a/FRONTPAGE.md');   // again, once its layout is kept with this page open: nothing was come from
    await at('Alpha');
    const place = await way();
    check(place.length >= 1 && !place.some((n) => ['a', 'b', 'c'].includes(n)), `with the hub off, a page just opened has its place over its title (${place.join(' › ')})`);
    await next(); await at('Beta');
    await next(); await at('Gamma');
    const came = await way(), backSays = await p.evaluate(() => document.getElementById('mBack').title);
    check(came.join(' › ') === [...place, 'Alpha', 'Beta'].join(' › ') && /Back to Beta/.test(backSays), `two pages on by their links: the way back over the title, its last step where back goes (${came.join(' › ')}; ${backSays})`);
    await shot('way-back-server-off-phone.png');
    await p.tap('#mBack');
    await at('Beta');
    check((await way()).join(' › ') === [...place, 'Alpha'].join(' › '), `back pressed: one step shorter (${(await way()).join(' › ')})`);
    await p.evaluate(() => [...document.querySelectorAll('#panes .pane.active nav.crumbs button')].pop().click());
    await at('Alpha');
    check((await way()).join(' › ') === place.join(' › '), `a step pressed goes back to it, and its way is what was before it (${(await way()).join(' › ')})`);
    await shot('way-pressed-server-off-phone.png');
  } catch (e) { check(false, 'the way back: ' + e.message.split('\n')[0]); }
  await ctx.close();
  if (server.exitCode === null && server.signalCode === null) await stopHub();
}
// Links out of the hub (21 November 2026, asked; REVIEW.md 152): before anything outside the hub's address is opened, a
// dialog shows the whole address; "Cancel" opens nothing and "Open" opens it in a tab of its own. A link in the reader's
// page with the hub's process stopped (the front page, kept by itself), and, with the hub up, a link in an HTML page's
// frame and in a file of links' gallery. A link within the hub is followed as before, with no question.
// Passwords with the hub away, after a start with it up (part "lockaway"; 29 November 2026, asked: "Can passwords work
// while offline/away from the server? They should"). A locked folder opened once with the hub up and its file kept on
// this device; the reader then started again with the hub up (which sends the lock shut and the list without what is
// in the folder), the hub's process stopped, the reader started again: the password typed opens the file kept, and the
// tag made from the folder lists it.
async function lockAwayOff(name, userAgent) {
  label = name;
  rmSync(join(work, 'state'), { recursive: true, force: true });
  rmSync(join(ws, 'Away', 'later.md'), { force: true });   // added by the run before this one
  await startHub();
  const json = (path, method, body) => fetch(base + path, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json());
  const salt = Buffer.from('saltsaltsaltsalt').toString('base64'), hash = pbkdf2Sync('open sesame', Buffer.from(salt, 'base64'), 100000, 32, 'sha256').toString('base64');
  await fetch(base + '/api/upload?path=' + encodeURIComponent('Away/kept.md'), { method: 'POST', body: '# Kept away\n\nWords kept behind the lock.\n' });
  // And a locked collection (asked the same day: "locked collections too") holding a file no other lock covers.
  await fetch(base + '/api/upload?path=' + encodeURIComponent('Loose/inside.md'), { method: 'POST', body: '# Inside loose\n\nOnly the collection locks this.\n' });
  const c = await json('/api/config');
  await json('/api/config', 'PUT', { base: c.rev, locks: { Away: { salt, hash } }, tagLocks: { away: { salt, hash } }, collLocks: { awaycoll: { salt, hash } }, tagFrom: [{ tag: 'away', folder: 'Away' }], tags: [{ tag: 'away', ts: 1, items: [{ label: 'Away', target: 'Away/', ts: 1 }] }], collections: [...(c.collections || []).filter((x) => x.id !== 'awaycoll'), { id: 'awaycoll', name: 'Away reading', ts: 1, items: [{ target: 'Loose/inside.md', ts: 1 }] }] });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'allow', ...(userAgent ? { userAgent } : {}) });
  ctx.setDefaultTimeout(15000);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  const until = (fn, arg, timeout = 20000) => p.waitForFunction(fn, arg, { timeout });
  const start = async (doc) => { await p.goto(base + (doc ? '/?doc=' + encodeURIComponent(doc) : '/')); await until(() => document.querySelector('#tree .file, #tree summary')); };
  const unlock = async () => {
    await until(() => document.querySelector('.pane.active .lockbox input[type=password]'));
    await p.fill('.pane.active .lockbox input[type=password]', 'open sesame');
    await p.click('.pane.active .lockbox button.main');
    await until(() => !document.querySelector('.pane.active .lockbox') || /not the password|not reachable/.test(document.querySelector('.pane.active .lockbox .say')?.textContent || ''));
    return p.evaluate(() => document.querySelector('.pane.active .lockbox .say')?.textContent || '');
  };
  const keptSize = () => p.evaluate(async () => { const { store, idb } = await import('/local.js'); return (await idb.size('docs', store.get('hub:config')?.root + '|Away/kept.md')) || 0; });
  try {
    await start();
    await p.evaluate(() => navigator.serviceWorker.ready);
    if (!(await p.evaluate(() => !!navigator.serviceWorker.controller))) await start();
    // With the hub up: the file opened behind its lock, and kept on this device from its line in the list.
    await start('tag:away/');
    await unlock();
    // Pressed through, as a person would: the tag's page lists the folder's file itself (no folder is drawn, since 5
    // December 2026); kept on this device from the tag's "keep all of it on this device", then opened from its line.
    await until(() => document.querySelector('.pane.active [data-path="Away/kept.md"]'));
    await p.evaluate(() => [...document.querySelectorAll('.pane.active article button')].find((b) => /^keep all of it on this device/.test(b.textContent)).click());
    for (let i = 0; i < 60 && !(await keptSize()); i++) await p.waitForTimeout(250);
    check((await keptSize()) > 0, 'with the hub up, the file behind the lock is kept on this device');
    await p.evaluate(() => document.querySelector('.pane.active [data-path="Away/kept.md"]').click());
    await until(() => /Words kept behind the lock/.test(document.querySelector('.pane.active article')?.textContent || ''));
    // A second file put in the folder on the hub while it is open here: in this device's list, never fetched.
    await fetch(base + '/api/upload?path=' + encodeURIComponent('Away/later.md'), { method: 'POST', body: '# Never fetched\n\nNot kept on the device.\n' });
    for (let i = 0; i < 60 && !(await p.evaluate(async () => { const { store } = await import('/local.js'); return JSON.stringify(store.get('lockedList:' + store.get('hub:config')?.root) || {}).includes('Away/later.md'); })); i++) await p.waitForTimeout(250);
    // The locked collection opened too, by the search and its password: this device has what it holds.
    const findWords = async (words, re) => {
      await p.evaluate((w) => { const f = document.getElementById('find'); f.value = w; f.dispatchEvent(new Event('input', { bubbles: true })); }, words);
      return until((r) => [...document.querySelectorAll('#found .hit, #found [data-path]')].some((e) => new RegExp(r).test(e.textContent)), re, 10000).then(() => true, () => false);
    };
    const pressFound = (re) => p.evaluate((r) => { const x = [...document.querySelectorAll('#found .hit, #found [data-path]')].find((e) => new RegExp(r).test(e.textContent)); if (!x) return false; (x.querySelector('a, button.name') || x).click(); return true; }, re);
    await findWords('Away reading', 'Away reading');
    await pressFound('Away reading');
    await unlock();
    await until(() => /Inside loose|inside\.md/.test(document.querySelector('.pane.active')?.textContent || ''), null, 10000);
    // Started again with the hub up: locked again, the hub sending the lock shut and the list without the folder. The
    // hub's grant is ended first, as the page closing ends it (its beacon is not always sent by a page told to go).
    await p.evaluate(() => fetch('/api/lock', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }));
    await start();
    await p.waitForTimeout(1500);
    const listed = await p.evaluate(async () => { const { store } = await import('/local.js'); return JSON.stringify(store.get('docs:' + store.get('hub:config')?.root) || '').includes('Away/kept.md'); });
    check(!listed, 'started again with the hub up, the hub sends the list without what is behind the lock (the case asked about)');
    await stopHub();
    // The hub's process stopped, the reader started again: the folder found by its name in the search (as asked:
    // "when searching for the folder again, it wasn't there"), pressed, the password typed, checked on this device.
    await start();
    const findIt = async () => {
      await p.evaluate(() => { const f = document.getElementById('find'); f.value = 'Away'; f.dispatchEvent(new Event('input', { bubbles: true })); });   // the box, in the drawer on a phone
      return until(() => [...document.querySelectorAll('#found .hit, #found [data-folder], #found [data-path]')].some((e) => /Away(?! reading)/.test(e.textContent)), null, 10000).then(() => true, () => false);
    };
    // Before the password: nothing behind the lock is named, the file's own title searched for included.
    await p.evaluate(() => { const f = document.getElementById('find'); f.value = 'Kept away'; f.dispatchEvent(new Event('input', { bubbles: true })); });
    await p.waitForTimeout(1200);
    let leaked = await p.evaluate(() => [...document.querySelectorAll('#found .hit, #found [data-path], #tree .file, #tree summary')].filter((e) => /Kept away|kept\.md|Never fetched|later\.md/.test(e.textContent)).map((e) => e.textContent.trim().slice(0, 60)));
    await p.evaluate(() => { const f = document.getElementById('find'); f.value = 'Inside loose'; f.dispatchEvent(new Event('input', { bubbles: true })); });
    await p.waitForTimeout(1200);
    leaked = leaked.concat(await p.evaluate(() => [...document.querySelectorAll('#found .hit, #found [data-path], #tree .file, #tree summary')].filter((e) => /Inside loose|inside\.md/.test(e.textContent)).map((e) => e.textContent.trim().slice(0, 60))));
    check(!leaked.length, `  before the password, nothing behind the lock is named in the search or the list (${leaked.join(' | ') || 'nothing'})`);
    const found = await findIt();
    check(found, 'with the hub stopped, after a start with it up, the locked folder is found by its name');
    if (found) await p.evaluate(() => { const x = [...document.querySelectorAll('#found .hit, #found [data-folder], #found [data-path]')].find((e) => /Away(?! reading)/.test(e.textContent)); (x.querySelector('a, button.name') || x).click(); });
    const said = await unlock();
    const page = await until(() => document.querySelector('.pane.active [data-path="Away/kept.md"]') && document.querySelector('.pane.active [data-path="Away/later.md"]') ? 'listed' : document.querySelector('.pane.active .lockbox') ? '' : /Nothing open/.test(document.querySelector('.pane.active')?.textContent || '') ? 'nothing open' : '', null, 15000).then((h) => h.jsonValue()).catch(() => 'not shown');
    check(!said && page === 'listed', `  its password opens it onto what it holds, as this device last had it (${said || page})`);
    if (page === 'listed') await p.evaluate(() => document.querySelector('.pane.active [data-path="Away/kept.md"]').click());
    const words = await until(() => /Words kept behind the lock/.test(document.querySelector('.pane.active article')?.textContent || ''), null, 15000).then(() => true, () => false);
    check(words, '  and the file kept behind it opens, the hub being away');
    // The one never fetched: listed, and opened it says it is not on this device (asked: "just say it's not on this device").
    // (What the search finds of it is the tag made from the folder, and now its files: the one never fetched pressed there.)
    await findIt();
    await until(() => document.querySelector('#found [data-path="Away/later.md"]'), null, 10000);
    await p.evaluate(() => { const x = document.querySelector('#found [data-path="Away/later.md"]'); (x.querySelector('a, button.name') || x).click(); });
    const later = await until(() => { const t = document.querySelector('.pane.active')?.textContent || ''; return /not on this device|isn.t on this device|not kept on this device/i.test(t) ? t.match(/[^.]*not (?:kept )?on this device[^.]*/i)[0].trim().slice(0, 160) : ''; }, null, 10000).then((h) => h.jsonValue()).catch(async () => 'said nothing of it: ' + (await p.evaluate(() => (document.querySelector('.pane.active')?.textContent || '').slice(0, 200))));
    check(/not (kept )?on this device/i.test(later), `  and one never fetched is listed, and opened says it is not on this device ("${later}")`);
    // Searched for again, once it is open: still there.
    check(await findIt(), '  and searched for again, it is still found');
    await start('tag:away/');
    const saidTag = await unlock();
    const inTag = await until(() => !!document.querySelector('.pane.active :is(tr, .thumb, .item)[data-path="Away/kept.md"]'), null, 10000).then(() => true, () => false);   // the folder's files themselves (5 December 2026)
    check(!saidTag && inTag, `  and the tag made from the folder opens with it and lists what it holds (${saidTag || (inTag ? 'listed' : 'nothing listed')})`);
    // The locked collection: found by its name, its password opening it onto what it holds, as this device last had it.
    const collFound = await findWords('Away reading', 'Away reading');
    if (collFound) await pressFound('Away reading');
    const saidColl = collFound ? await unlock() : 'not found';
    const inColl = await until(() => /Inside loose|inside\.md/.test(document.querySelector('.pane.active')?.textContent || ''), null, 10000).then(() => true, () => false);
    check(collFound && !saidColl && inColl, `  and the locked collection is found, and its password opens it onto what it holds (${saidColl || (inColl ? 'listed' : 'nothing listed')})`);
  } catch (e) { check(false, 'the check ran: ' + e.message.split('\n')[0] + ' | ' + (await p.evaluate(() => (document.querySelector('.pane.active')?.textContent || '').slice(0, 300)).catch(() => '?'))); }
  await ctx.close();
  try { await stopHub(); } catch { /* already stopped */ }
}
// A locked folder and the tag made from it (part "lockkin"; 24 November 2026, asked: a locked folder made a tag keeps its
// lock): they open together with the one password, with the hub's process stopped too, where there is no hub to give it to.
async function lockKinOff(name, userAgent) {
  label = name;
  rmSync(join(work, 'state'), { recursive: true, force: true });
  await startHub();
  const json = (path, method, body) => fetch(base + path, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json());
  const salt = Buffer.from('saltsaltsaltsalt').toString('base64'), hash = pbkdf2Sync('open sesame', Buffer.from(salt, 'base64'), 100000, 32, 'sha256').toString('base64');
  await fetch(base + '/api/upload?path=' + encodeURIComponent('Kin/a.md'), { method: 'POST', body: '# Kin a\n\nIn a locked folder.\n' });
  const c = await json('/api/config');
  await json('/api/config', 'PUT', { base: c.rev, locks: { Kin: { salt, hash } }, tagLocks: { kin: { salt, hash } }, tagFrom: [{ tag: 'kin', folder: 'Kin' }], tags: [{ tag: 'kin', ts: 1, items: [{ label: 'Kin', target: 'Kin/', ts: 1 }] }] });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'allow', ...(userAgent ? { userAgent } : {}) });
  ctx.setDefaultTimeout(15000);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  const until = (fn, arg, timeout = 20000) => p.waitForFunction(fn, arg, { timeout });
  const start = async (doc) => { await p.goto(base + (doc ? '/?doc=' + encodeURIComponent(doc) : '/')); await until(() => document.querySelector('#tree .file, #tree summary')); };
  const unlock = async () => { await until(() => document.querySelector('.pane.active .lockbox input[type=password]')); await p.fill('.pane.active .lockbox input[type=password]', 'open sesame'); await p.click('.pane.active .lockbox button.main'); await until(() => !document.querySelector('.pane.active .lockbox')); };
  try {
    await start();
    await p.evaluate(() => navigator.serviceWorker.ready);
    if (!(await p.evaluate(() => !!navigator.serviceWorker.controller))) await start();
    // With the hub up, the folder opened (so this device has its list), and the page kept.
    await start('tag:kin/');
    await unlock();
    await p.waitForTimeout(800);
    await p.waitForTimeout(800);
    await stopHub();
    // The hub's process stopped, the page started again (everything locked again on this device): the tag opened with
    // the password, then the folder it holds pressed from its page: no password asked, the folder opened with the tag.
    await start('tag:kin/');
    await unlock();
    check(true, 'with the hub stopped, the tag opens with the password');
    await until(() => [...document.querySelectorAll('.pane.active tr, .pane.active .thumb')].some((e) => /^Kin(?![a-z])/.test(e.textContent.trim())));
    await p.evaluate(() => { const x = [...document.querySelectorAll('.pane.active tr, .pane.active .thumb')].find((e) => /^Kin(?![a-z])/.test(e.textContent.trim())); (x.querySelector('a, button.name, .name') || x).click(); });
    const got = await p.waitForFunction(() => document.querySelector('.pane.active .lockbox') ? 'lock' : /Kin a|a\.md/.test(document.querySelector('.pane.active')?.textContent || '') && !/#kin/.test(document.querySelector('.pane.active h1')?.textContent || '') ? 'open' : null, null, { timeout: 20000 }).then((h) => h.jsonValue()).catch(() => 'neither');
    check(got === 'open', `the folder the tag came from opened with it, the hub being away (${got})`);
  } catch (e) { check(false, 'the check ran: ' + e.message.split('\n')[0] + ' | ' + (await p.evaluate(() => (document.querySelector('.pane.active')?.textContent || '').slice(0, 400) + ' ERR ' + 1).catch(() => '?'))); }
  await ctx.close();
  try { await stopHub(); } catch { /* already stopped */ }
}
async function outsideOff(name, userAgent) {
  label = name;
  rmSync(join(work, 'state'), { recursive: true, force: true });
  await startHub();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'allow', ...(userAgent ? { userAgent } : {}) });
  ctx.setDefaultTimeout(15000);
  await ctx.route(/outside\.example/, (r) => r.fulfill({ contentType: 'text/html', body: '<p>outside</p>' }));
  const opened = [];
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  // What was opened in a tab of its own: the address it went to (a popup starts blank, then goes).
  p.on('popup', (pg) => { if (/outside/.test(pg.url())) opened.push(pg.url()); else pg.waitForURL(/outside/, { timeout: 5000 }).then(() => opened.push(pg.url()), () => {}); });
  const until = (fn, arg, timeout = 15000) => p.waitForFunction(fn, arg, { timeout });
  const start = async (doc) => { await p.goto(base + (doc ? '/?doc=' + encodeURIComponent(doc) : '/')); await until(() => document.querySelector('#tree .file, #tree summary'), null, 20000); };
  const shot = async (file) => { if (shots) await p.screenshot({ path: join(shots, file) }); };
  const asked = () => p.evaluate(() => { const c = document.querySelector('#gate:not([hidden]) .card.outAsk'); return c && { title: c.querySelector('h2').textContent, url: c.querySelector('.outUrl').textContent, buttons: [...c.querySelectorAll('button')].map((b) => b.textContent) }; });
  const press = (what) => p.evaluate((what) => [...document.querySelectorAll('#gate .card.outAsk button')].find((b) => b.textContent === what).click(), what);
  const tapIn = (sel) => p.evaluate((sel) => document.querySelector('#panes .pane.active article').querySelector(sel).click(), sel);
  const settle = () => p.waitForTimeout(600);
  try {
    await start();
    await p.evaluate(() => navigator.serviceWorker.ready);
    if (!(await p.evaluate(() => !!navigator.serviceWorker.controller))) await start();
    // With the hub up: an HTML page's frame, and a file of links' gallery.
    await start('outside/page.html');
    const inFrame = await until(() => { const f = document.querySelector('#panes .pane.active iframe'); return f?.contentDocument?.getElementById('out') ? true : null; }, null, 20000).then(() => true, () => false);
    if (inFrame) {
      await p.evaluate(() => document.querySelector('#panes .pane.active iframe').contentDocument.getElementById('out').click());
      await settle();
      const a = await asked();
      check(a?.url === OUT && opened.length === 0, `a link in an HTML page's frame asks first, with the whole address (${JSON.stringify(a)})`);
      await press('Open');
      await settle();
      check(opened.some((u) => u === OUT), `"Open" opens it in a tab of its own (${opened.join(', ')})`);
    } else check(false, 'the HTML page was drawn in its frame');
    opened.length = 0;
    await start('outside/links.txt');
    await until(() => [...document.querySelectorAll('#panes .pane.active button')].some((b) => /Show the pictures and media/.test(b.textContent)) || document.querySelector('#panes iframe.cards'), null, 20000);
    await p.evaluate(() => [...document.querySelectorAll('#panes .pane.active button')].find((b) => /Show the pictures and media/.test(b.textContent))?.click());
    const gallery = await until(() => document.querySelector('#panes iframe.cards'), null, 20000).then(() => true, () => false);
    let frame = null;
    for (let i = 0; gallery && !frame && i < 50; i++) { frame = p.frames().find((f) => f.url().includes('/cards/')); if (!frame) await p.waitForTimeout(200); }
    if (frame) {
      await frame.waitForSelector('a[href^="https://outside.example"]', { state: 'attached', timeout: 15000 });
      await frame.evaluate(() => document.querySelector('a[href^="https://outside.example"]').click());
      await settle();
      const a = await asked();
      check(a?.url === 'https://outside.example/a-saved-page' && opened.length === 0, `a link in a file of links' gallery asks the reader first (${JSON.stringify(a)})`);
      await press('Cancel');
    } else check(false, 'the gallery of the file of links opened');
    // A PDF drawn by the reader: its link to the web asks; its link to page 2 goes there.
    opened.length = 0;
    await start('outside/linked.pdf');
    const pdfLink = await until(() => document.querySelector('#panes .pane.active .pdfpage .pdfLinks a[href^="https://outside.example"]') ? true : null, null, 20000).then(() => true, () => false);
    if (pdfLink) {
      await p.evaluate(() => document.querySelector('#panes .pane.active .pdfpage .pdfLinks a[href^="https://outside.example"]').click());
      await settle();
      const a = await asked();
      check(a?.url === 'https://outside.example/from-a-pdf?page=1' && opened.length === 0, `a link in a PDF drawn by the reader asks first, with the whole address (${JSON.stringify(a)})`);
      await press('Cancel');
      const before = await p.evaluate(() => document.querySelector('#panes .pane.active .pdfv .pdfpage')?.parentNode.scrollTop);
      await p.evaluate(() => document.querySelector('#panes .pane.active .pdfpage .pdfLinks a[title="Page 2"]').click());
      await settle();
      const after = await p.evaluate(() => { const two = document.querySelector('#panes .pane.active .pdfpage[data-n="2"]'), sc = two.parentNode; return { top: Math.round(two.getBoundingClientRect().top - sc.getBoundingClientRect().top), scrolled: sc.scrollTop, end: sc.scrollTop >= sc.scrollHeight - sc.clientHeight - 1 }; });
      check(after.scrolled > before && (Math.abs(after.top) < 4 || after.end) && !(await asked()), `its link to page 2 goes there (as far as the last page can come up), with no question (${JSON.stringify({ before, ...after })})`);
    } else check(false, 'the PDF\'s links are laid over its page');
    // The hub's process stopped: the front page, kept by itself.
    opened.length = 0;
    await start('outside/FRONTPAGE.md');
    await until(() => /Outside/.test(document.querySelector('#panes .pane.active article h1')?.textContent || ''), null, 20000);
    await tapIn('a[href*="way/a"]');
    await until(() => document.querySelector('#panes .pane.active article h1')?.textContent === 'Alpha', null, 20000).then(() => true, () => false).then(async (ok) => check(ok && !(await asked()), 'a link within the hub is followed with no question'));
    await start('outside/FRONTPAGE.md');
    await until(() => /Outside/.test(document.querySelector('#panes .pane.active article h1')?.textContent || ''), null, 20000);
    await p.waitForTimeout(800);
    await stopHub();
    await start('outside/FRONTPAGE.md');
    await until(() => /Outside/.test(document.querySelector('#panes .pane.active article h1')?.textContent || ''), null, 20000);
    await tapIn(`a[href^="https://outside.example"]`);
    await settle();
    const a = await asked();
    check(a?.title === 'Open a link outside the hub?' && a.url === OUT && a.buttons.join() === 'Open,Cancel,close' && opened.length === 0, `with the hub off, a link to the web asks first, the whole address shown, nothing opened yet (${JSON.stringify(a)})`);
    const fits = await p.evaluate(() => { const u = document.querySelector('#gate .outUrl'), c = u.closest('.card'); return u.scrollWidth <= u.clientWidth + 1 && c.getBoundingClientRect().right <= innerWidth + 1; });
    check(fits, 'the address is broken to fit the screen, not cut');
    await shot('ask-server-off-phone.png');
    await press('Cancel');
    await settle();
    check(!(await asked()) && opened.length === 0, '"Cancel" closes it and opens nothing');
    await tapIn('a[href^="mailto:"]');
    await settle();
    const m = await asked();
    check(m?.title === 'Write an email?' && m.url === 'mailto:someone@outside.example', `an email address asks too (${JSON.stringify(m)})`);
    await p.keyboard.press('Escape').catch(() => {});
    await p.evaluate(() => { if (!document.getElementById('gate').hidden) document.querySelector('#gate .card.outAsk button.x')?.click(); });
  } catch (e) { check(false, 'links out of the hub: ' + e.message.split('\n')[0]); }
  await ctx.close();
  if (server.exitCode === null && server.signalCode === null) await stopHub();
}
// Auto-download nested (19 November 2026, asked): a tag set to auto-download that holds a folder's front page keeps
// everything in that folder, however far down, and what is added to the folder later, with nothing pressed; opened with
// the hub's process stopped.
async function autoNested(name, userAgent) {
  label = name;
  rmSync(join(work, 'state'), { recursive: true, force: true });
  const dir = join(ws, 'nested');
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(join(dir, 'sub'), { recursive: true });
  writeFileSync(join(dir, 'FRONTPAGE.md'), '# Nested\n\nThe folder\'s own page.\n');
  writeFileSync(join(dir, 'a.md'), '# A\n\nIn the folder.\n');
  writeFileSync(join(dir, 'sub', 'b.md'), '# B\n\nDeeper down.\n');
  await startHub();
  const json = (path, method, body) => fetch(base + path, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json());
  const tagsWere = ((await fetch(base + '/api/config').then((r) => r.json())).tags || []).filter((g) => g.tag !== 'nest');
  await json('/api/config', 'PUT', { tags: [...tagsWere, { tag: 'nest', ts: Date.now(), items: [{ label: 'Nested', target: 'nested/FRONTPAGE.md', ts: Date.now() }] }], autoKeep: [{ target: '#nest', on: true, ts: Date.now() }] });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'allow', ...(userAgent ? { userAgent } : {}) });
  ctx.setDefaultTimeout(15000);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  const until = (fn, arg, timeout = 20000) => p.waitForFunction(fn, arg, { timeout });
  const start = async (doc) => { await p.goto(base + (doc ? '/?doc=' + encodeURIComponent(doc) : '/')); await until(() => document.querySelector('#tree .file, #tree summary')); };
  const size = (path) => p.evaluate(async (path) => { const { store, idb } = await import('/local.js'); return (await idb.size('docs', store.get('hub:config')?.root + '|' + path)) || 0; }, path);
  const waitKept = async (paths) => { for (let i = 0; i < 150; i++) { if ((await Promise.all(paths.map(size))).every(Boolean)) return true; await p.waitForTimeout(200); } return false; };
  try {
    await start();
    await p.evaluate(() => navigator.serviceWorker.ready);
    if (!(await p.evaluate(() => !!navigator.serviceWorker.controller))) await start();
    check(await waitKept(['nested/FRONTPAGE.md', 'nested/a.md', 'nested/sub/b.md']), 'a tag holding a folder\'s front page keeps everything in the folder, however far down, read back from this device');
    writeFileSync(join(dir, 'sub', 'c.md'), '# C\n\nAdded later.\n');
    check(await waitKept(['nested/sub/c.md']), 'a file added to that folder later is kept too, with nothing pressed');
    await p.waitForTimeout(1500);
    await stopHub();
    await start('nested/sub/c.md');
    await until(() => /Added later/.test(document.querySelector('#panes .pane.active article')?.textContent || ''), null, 20000).then(() => check(true, 'with the hub\'s process stopped, the file added later opens from this device'), () => check(false, 'with the hub\'s process stopped, the file added later opens from this device'));
  } catch (e) { check(false, 'auto-download nested: ' + e.message.split('\n')[0]); }
  await ctx.close();
  if (server.exitCode === null && server.signalCode === null) await stopHub();
  rmSync(dir, { recursive: true, force: true });
}
// Collections as groups of tags (21 November 2026; ORGANIZATION.md, step 3): with the hub's process stopped, on a
// phone, a group's page from what the device holds: the tags it gathers, its count and what its exclusion leaves out;
// the review keeps one of those; an old collection that auto-downloads is made a group of tags, the dialog first saying
// what auto-download would do; a kept copy is never taken off for it. The hub back, both reach it once, and the files
// of the old one are under the tag made from its name.
async function groupsOff(name, userAgent) {
  label = name;
  rmSync(join(work, 'state'), { recursive: true, force: true });
  rmSync(join(ws, '.hub.tags.json'), { force: true });
  await startHub();
  const json = (path, method, body) => fetch(base + path, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json());
  const now = Date.now();
  await json('/api/config', 'PUT', {
    tags: [
      { tag: 'raft', ts: now - 9000, items: [{ label: 'paper', target: 'kept/paper.pdf', ts: now - 9000 }, { label: 'quiet', target: 'kept/quiet.wav', ts: now - 9000 }] },
      { tag: 'raft:audio', ts: now - 8000, items: [{ label: 'tone', target: 'kept/tone.aiff', ts: now - 8000 }] },
      { tag: 'pics', ts: now - 7000, items: [{ label: 'photo', target: 'kept/photo.png', ts: now - 7000 }] },
    ],
    collections: [
      { id: 'g1', name: 'Distributed', ts: now - 5000, v: 2, own: 'distributed', tags: ['distributed', 'raft', 'pics'], except: { kinds: ['music'] }, items: [] },
      // "v": 1: an old collection again, whatever a run before made of it (a body that says nothing of "v" keeps a
      // stored group's fields: the server's guard for a reader from before step 3).
      { id: 'old1', name: 'Old shelf', ts: now - 4000, v: 1, items: [{ target: 'kept/song.html', ts: now - 4000 }, { target: '#pics', ts: now - 4000 }] },
      { id: 'kid1', name: 'Tones', parent: 'old1', ts: now - 4000, items: [{ target: 'kept/tone.aiff', ts: now - 4000 }] },
    ],
    autoKeep: [{ target: 'collection:old1', on: true, ts: now - 3000 }],
  });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'allow', ...(userAgent ? { userAgent } : {}) });
  ctx.setDefaultTimeout(15000);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  const until = (fn, arg, timeout = 15000) => p.waitForFunction(fn, arg, { timeout });
  const start = async (doc) => { await p.goto(base + (doc ? '/?doc=' + encodeURIComponent(doc) : '/')); await until(() => document.querySelector('#tree .file, #tree summary'), null, 20000); };
  const shot = async (file) => { if (shots) await p.screenshot({ path: join(shots, file) }); };
  const head = () => p.evaluate(() => { const h = document.querySelector('#panes .pane.active .groupHead'); return h && { tags: [...h.querySelectorAll('.groupTags .tag')].map((b) => b.textContent), count: h.querySelector('.groupCount')?.textContent || '', rule: [...h.querySelectorAll('.groupRule')].map((x) => x.textContent) }; });
  const cards = () => p.evaluate(() => [...document.querySelectorAll('#panes .pane.active .collItems .thumb')].map((t) => t.dataset.item).sort());
  const kept = (path) => p.evaluate(async (path) => { const { store, idb } = await import('/local.js'); return (await idb.size('docs', store.get('hub:config')?.root + '|' + path)) || 0; }, path);
  const local = () => p.evaluate(async () => { const { store } = await import('/local.js'); const root = store.get('hub:config')?.root; return { due: store.get('collectionsDue:' + root), colls: store.get('collections:' + root) }; });
  try {
    await start();
    await p.evaluate(() => navigator.serviceWorker.ready);
    if (!(await p.evaluate(() => !!navigator.serviceWorker.controller))) await start();
    // Auto-download keeps the old collection's song first (read back from this device).
    for (let i = 0; i < 100 && !(await kept('kept/song.html')); i++) await p.waitForTimeout(200);
    check(await kept('kept/song.html') > 0, 'the old collection auto-downloads: its page is kept on this device, read back');
    await start('collection:g1/');
    await until(() => document.querySelector('#panes .pane.active .groupHead'));
    await p.waitForTimeout(500);
    await stopHub();
    // The hub's process stopped: the group's page from what this device holds.
    await start('collection:g1/');
    await until(() => document.querySelector('#panes .pane.active .groupHead .groupCount'), null, 20000);
    let h = await head();
    check(h.tags.join() === '#distributed,#raft,#pics' && /^2 items · 2 excluded \(review\)$/.test(h.count) && /Leaving out anything Music/.test(h.rule.join()), `with the hub off, a group's page: the tags it gathers, "2 items · 2 excluded (review)", its exclusion in words (${JSON.stringify(h)})`);
    check((await cards()).join() === 'kept/paper.pdf,kept/photo.png', `what it gathers, a parent bringing what is under it, minus what is left out (${await cards()})`);
    await shot('group-page-server-off-phone.png');
    await p.tap('#panes .pane.active .groupCount .qlink');
    await until(() => document.querySelector('#gate:not([hidden]) .card.groupReview'));
    const review = await p.evaluate(() => [...document.querySelectorAll('#gate .reviewPart')].map((s) => [s.querySelector('h5').textContent, [...s.querySelectorAll('li[data-path]')].map((li) => li.dataset.path).sort().join()]));
    check(review.length === 1 && /^Music · 2$/.test(review[0][0]) && review[0][1] === 'kept/quiet.wav,kept/tone.aiff', `the review: what is left out, under the part that caught it (${JSON.stringify(review)})`);
    await shot('group-review-server-off-phone.png');
    await p.evaluate(() => document.querySelector('#gate li[data-path="kept/quiet.wav"] button').click());
    await p.evaluate(() => [...document.querySelectorAll('#gate .card.groupReview button')].find((b) => b.textContent === 'Done').click());
    await until(() => /^3 items · 1 excluded/.test(document.querySelector('#panes .pane.active .groupCount')?.textContent || ''));
    let mine = await local();
    check(mine.due === true && JSON.stringify(mine.colls.find((c) => c.id === 'g1').keep) === '["kept/quiet.wav"]', `"keep this one", then "Done": 3 items, 1 left out, kept here to be sent (${JSON.stringify(mine.colls.find((c) => c.id === 'g1').keep)})`);
    // The old collection made a group of tags, with the hub off: the dialog says first what auto-download would do.
    await start('collection:old1/');
    await until(() => [...document.querySelectorAll('#panes .pane.active button')].some((b) => b.textContent === 'make it a group of tags…'), null, 20000);
    await p.evaluate(() => [...document.querySelectorAll('#panes .pane.active button')].find((b) => b.textContent === 'make it a group of tags…').click());
    await until(() => /Auto-download: /.test(document.querySelector('#gate .groupImpact')?.textContent || ''));
    const ask = await p.evaluate(() => ({ plan: [...document.querySelectorAll('#gate .groupPlan li')].map((l) => l.textContent), count: document.querySelector('#gate .sheetFound').textContent, impact: document.querySelector('#gate .groupImpact').textContent, name: document.querySelector('#gate input').value }));
    check(ask.name === 'Old-shelf' && /go under #Old-shelf/.test(ask.plan[0]) && /#pics #Tones/.test(ask.plan[1]) && /“Tones” comes in by its tags; “Tones”, inside it, is let out to the top/.test(ask.plan[2]) && /It shows 2 things now; as a group of tags, 3\./.test(ask.count), `the dialog: its tag from its name, what goes under it, what it gathers, what it shows now and would (${JSON.stringify(ask)})`);
    check(/2 kept on this device now; it would cover 3, 1 to fetch \(1 of unknown size\); none let go/.test(ask.impact), `and what auto-download would do, before anything is done; the hub out of reach, its size is said to be unknown (${ask.impact})`);
    await shot('group-translate-server-off-phone.png');
    await p.evaluate(() => [...document.querySelectorAll('#gate button')].find((b) => b.textContent === 'Make it a group of tags').click());
    await until(() => document.querySelector('#panes .pane.active .groupHead'));
    h = await head();
    check(h.tags.join() === '#Old-shelf,#pics,#Tones' && /^3 items$/.test(h.count), `made one: its page gathers #Old-shelf, #pics and #Tones, 3 items (${JSON.stringify(h)})`);
    check(await kept('kept/song.html') > 0 && await kept('kept/photo.png') > 0, 'the copies kept on this device are still here: a change of membership never takes one off');
    // The hub back: both reach it, once; the old one's file is under the tag made from its name.
    await startHub();
    await start('collection:old1/');
    let cfg;
    for (let i = 0; i < 60; i++) { await p.waitForTimeout(500); cfg = await fetch(base + '/api/config').then((r) => r.json()); const o = cfg.collections?.find((c) => c.id === 'old1'); if (o?.v === 2 && cfg.tags?.some((g) => g.tag === 'Old-shelf')) break; }
    const g1 = cfg.collections.find((c) => c.id === 'g1'), o1 = cfg.collections.find((c) => c.id === 'old1'), shelf = cfg.tags.find((g) => g.tag === 'Old-shelf');
    check(JSON.stringify(g1?.keep) === '["kept/quiet.wav"]' && JSON.stringify(g1?.except) === '{"kinds":["music"]}', `the hub back, the review reached it (${JSON.stringify(g1)})`);
    check(o1?.v === 2 && o1.own === 'Old-shelf' && o1.tags.join() === 'Old-shelf,pics,Tones' && !o1.items.length && shelf?.items.map((it) => it.target).join() === 'kept/song.html' && cfg.tags.find((g) => g.tag === 'Tones')?.items[0]?.target === 'kept/tone.aiff' && !cfg.collections.find((c) => c.id === 'kid1').parent, `and the translation: a group of tags, its file under #Old-shelf (${JSON.stringify(o1)}; ${JSON.stringify(shelf?.items)})`);
    for (let i = 0; i < 20 && (await local()).due; i++) await p.waitForTimeout(250);
    mine = await local();
    check(mine.due === false && cfg.autoKeep?.some((e) => e.target === 'collection:old1' && e.on), 'nothing left to send, and it still auto-downloads by its id');
  } catch (e) { check(false, 'groups of tags: ' + e.message.split('\n')[0] + (e.stack.match(/offline\.mjs:\d+/g) || []).slice(-2).join(' ') + ' ' + (await p.evaluate(() => (document.querySelector('#gate:not([hidden])')?.textContent || '') + ' | ' + (document.querySelector('#panes .pane.active article')?.textContent || '').slice(0, 300)).catch(() => ''))); }
  await ctx.close();
  if (server.exitCode === null && server.signalCode === null) await stopHub();
}
// A file added with the hub out of reach whose bytes the hub had already, elsewhere (part "merged"; ORGANIZATION.md,
// step 4): once the hub is back it is not written a second time; the tag it was given as it was added holds the hub's
// file instead, and that file is kept on this device and opens with the hub stopped again.
async function mergedOff(name, userAgent) {
  label = name;
  rmSync(join(work, 'state'), { recursive: true, force: true });
  rmSync(join(ws, 'inbox'), { recursive: true, force: true });
  rmSync(join(ws, 'elsewhere'), { recursive: true, force: true });
  await startHub();
  const bytes = '# Song notes\n\nThe same bytes, added twice.\n';
  await fetch(base + '/api/upload?path=' + encodeURIComponent('elsewhere/song notes.md'), { method: 'POST', body: bytes });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'allow', ...(userAgent ? { userAgent } : {}) });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  const until = (fn, arg, timeout = 15000) => p.waitForFunction(fn, arg, { timeout });
  const start = async (doc) => { await p.goto(base + (doc ? '/?doc=' + encodeURIComponent(doc) : '/')); await until(() => document.querySelector('#tree .file, #tree summary'), null, 20000); };
  try {
    await start();
    await p.evaluate(() => navigator.serviceWorker.ready);
    if (!(await p.evaluate(() => !!navigator.serviceWorker.controller))) await start();
    await p.waitForTimeout(1000);
    await stopHub();
    await start('README.md');
    await p.setInputFiles('#fileInput', [{ name: 'dup copy.md', mimeType: 'text/markdown', buffer: Buffer.from(bytes) }, { name: 'fresh.md', mimeType: 'text/markdown', buffer: Buffer.from('# Fresh\n\nNew here.\n') }]);
    await until(() => !document.getElementById('gate').hidden && document.querySelectorAll('#gate .upFile').length === 2);
    await p.evaluate(() => { const i = document.querySelector('#gate .tagRow input'); i.value = '#trip'; i.dispatchEvent(new Event('input')); });
    await p.evaluate(() => document.querySelector('#gate button.main').click());
    const waiting = () => p.evaluate(async () => { const { store } = await import('/local.js'); return (store.get('pending:' + store.get('hub:config')?.root) || []).map((f) => f.path).sort(); });
    for (let i = 0; i < 60 && (await waiting()).length < 2; i++) await p.waitForTimeout(250);
    check((await waiting()).join() === 'inbox/dup copy.md,inbox/fresh.md', `two files added with the hub off are held to be sent (${(await waiting()).join(', ')})`);
    await startHub();
    const tagged = async () => ((await (await fetch(base + '/api/config')).json()).tags || []).find((g) => g.tag === 'trip')?.items.map((x) => x.target).sort().join() || '';
    for (let i = 0; i < 120 && ((await waiting()).length || !/elsewhere/.test(await tagged())); i++) await p.waitForTimeout(250);
    check(!existsSync(join(ws, 'inbox', 'dup copy.md')) && existsSync(join(ws, 'inbox', 'fresh.md')), 'once the hub is back the new file is on it, and the one it had already is not written again');
    check(await tagged() === 'elsewhere/song%20notes.md,inbox/fresh.md', `the tag given as they were added holds the hub's file in place of the copy (${await tagged()})`);
    const kept = () => p.evaluate(async () => { const { idb } = await import('/local.js'); const root = (await import('/local.js')).store.get('hub:config')?.root; return !!(await idb.get('docs', root + '|elsewhere/song notes.md')); });
    for (let i = 0; i < 60 && !(await kept()); i++) await p.waitForTimeout(250);
    check(await kept(), 'the hub’s file is kept on this device under its own path');
    await stopHub();
    await start('elsewhere/song notes.md');
    await until(() => /The same bytes, added twice/.test(document.querySelector('#panes article')?.textContent || ''), null, 20000);
    check(true, 'and it opens with the hub stopped again');
    check(await p.evaluate(() => !document.querySelector('#tree .st.wait')), 'nothing is left marked as waiting to be sent');
  } catch (e) { check(false, 'merged: ' + e.message.split('\n')[0] + ' ' + (e.stack.match(/offline\.mjs:\d+/g) || []).slice(-2).join(' ')); }
  await ctx.close();
  if (server.exitCode === null && server.signalCode === null) await stopHub();
}
// Moving over (part "move"; ORGANIZATION.md, step 5): a workspace moved over from one device; with the hub's process
// stopped, what that device kept still opens and the page is its record; a second device that was away with a tag
// change of its own comes back: its change reaches the hub and the move is not undone.
async function moveOff(name, userAgent) {
  label = name;
  rmSync(join(work, 'state'), { recursive: true, force: true });
  rmSync(join(ws, '.hub.tags.json'), { force: true });
  await startHub();
  const json = (path, method, body) => fetch(base + path, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json());
  const now = Date.now();
  await json('/api/config', 'PUT', { tags: [], moveOver: null, tagFronts: [], tagFrom: [], collections: [{ id: 'old1', name: 'Old shelf', ts: now - 4000, v: 1, items: [{ target: 'kept/song.html', ts: now - 4000 }] }], autoKeep: [{ target: 'collection:old1', on: true, ts: now - 3000 }] });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'allow', ...(userAgent ? { userAgent } : {}) });
  const away = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'allow', ...(userAgent ? { userAgent } : {}) });
  ctx.setDefaultTimeout(15000); away.setDefaultTimeout(15000);
  const p = await ctx.newPage(), q = await away.newPage();
  for (const x of [p, q]) x.on('pageerror', (e) => errors.push(e.message));
  const until = (pg, fn, arg, timeout = 15000) => pg.waitForFunction(fn, arg, { timeout });
  const start = async (pg, doc) => { await pg.goto(base + (doc ? '/?doc=' + encodeURIComponent(doc) : '/')); await until(pg, () => document.querySelector('#tree .file, #tree summary'), null, 20000); };
  const shot = async (file) => { if (shots) await p.screenshot({ path: join(shots, file) }); };
  const kept = (path) => p.evaluate(async (path) => { const { store, idb } = await import('/local.js'); return (await idb.size('docs', store.get('hub:config')?.root + '|' + path)) || 0; }, path);
  const hub = () => fetch(base + '/api/config').then((r) => r.json());
  try {
    for (const pg of [p, q]) { await start(pg); await pg.evaluate(() => navigator.serviceWorker.ready); if (!(await pg.evaluate(() => !!navigator.serviceWorker.controller))) await start(pg); }
    for (let i = 0; i < 100 && !(await kept('kept/song.html')); i++) await p.waitForTimeout(200);
    check(await kept('kept/song.html') > 0, 'before: the old collection auto-downloads its page to this device, read back');
    await q.goto('about:blank');   // the second device goes away
    // Moved over on the first.
    await start(p, 'moveover:/');
    await until(p, () => [...document.querySelectorAll('#panes .pane.active article.moveOver button')].some((b) => b.textContent === 'Accept all as suggested'));
    await p.evaluate(() => [...document.querySelectorAll('#panes .pane.active article.moveOver button')].find((b) => b.textContent === 'Accept all as suggested').click());
    await p.waitForTimeout(500);
    await p.evaluate(() => [...document.querySelectorAll('#panes .pane.active article.moveOver button.main')].find((b) => /^Apply/.test(b.textContent)).click());
    await until(p, () => /^Moved over/.test(document.querySelector('#panes .pane.active article.moveOver p')?.textContent || ''), null, 30000);
    let c = await hub();
    const keptTag = c.tags.find((g) => g.tag === 'kept'), old1 = c.collections.find((x) => x.id === 'old1');
    check(c.moveOver?.state === 'applied' && keptTag?.items.some((it) => it.target === 'kept/') && old1?.v === 2, `moved over: the folder "kept" is a tag holding it, the old collection a group of tags (${JSON.stringify(old1)})`);
    for (let i = 0; i < 40 && !(await kept('kept/song.html')); i++) await p.waitForTimeout(250);
    check(await kept('kept/song.html') > 0, '  what was kept on this device is still kept');
    // The hub's process stopped: what was kept opens, and the page is the record.
    await stopHub();
    await start(p, 'kept/song.html');
    await until(p, () => (document.querySelector('#panes .pane.active iframe, #panes .pane.active article')), null, 20000);
    check(await p.evaluate(() => !/not been kept on this device/.test(document.querySelector('#panes .pane.active').textContent)), 'with the hub stopped, the page kept before the move opens');
    await start(p, 'moveover:/');
    await until(p, () => /^Moved over/.test(document.querySelector('#panes .pane.active article.moveOver p')?.textContent || ''), null, 20000);
    check(true, '  and the Move over page is its record, from what this device holds');
    await shot('move-over-record-server-off-phone.png');
    // The device that was away comes back with a tag of its own made while it was out of reach (written into its store
    // as the reader writes a change it could not send).
    await start(q);
    await q.evaluate(async () => {
      const { store } = await import('/local.js');
      const root = store.get('hub:config')?.root, at = Date.now();
      const mine = [...(store.get('groups:' + root) || []), { tag: 'trip-b', ts: at, items: [{ label: 'paper', target: 'kept/paper.pdf', ts: at }] }];
      store.set('groups:' + root, mine);
      store.set('groupsDue:' + root, true);
    });
    await startHub();
    await start(q);
    for (let i = 0; i < 80; i++) { c = await hub(); if (c.tags?.some((g) => g.tag === 'trip-b')) break; await q.waitForTimeout(250); }
    check(c.tags?.some((g) => g.tag === 'trip-b' && g.items.some((it) => it.target === 'kept/paper.pdf')), `the device that was away comes back: its tag reaches the hub (${(c.tags || []).map((g) => g.tag).join(', ')})`);
    check(c.moveOver?.state === 'applied' && c.tags.find((g) => g.tag === 'kept')?.items.some((it) => it.target === 'kept/') && c.collections.find((x) => x.id === 'old1')?.v === 2, '  and the move is not undone: the folder\'s tag and the group of tags are still there');
    const due = await q.evaluate(async () => { const { store } = await import('/local.js'); return store.get('groupsDue:' + store.get('hub:config')?.root); });
    check(due === false, '  nothing left to send from it');
  } catch (e) { check(false, 'move over: ' + e.message.split('\n')[0] + ' ' + (e.stack.match(/offline\.mjs:\d+/g) || []).slice(-2).join(' ')); }
  await ctx.close(); await away.close();
  if (server.exitCode === null && server.signalCode === null) await stopHub();
}
// The collection maker in Organize (part "collmaker", 24 November 2026, asked: "Need a collection maker in Organize";
// TODO.md, "Organize: the collection maker"). With the hub's process stopped: a new collection made by ticking a tag,
// one on the hub given another tag, and the file picked in Files put in it, all in the draft, kept through a reload;
// with the hub back, Apply writes them: the new group, the tag added to the old one with its own tag set, the file under
// that tag.
async function collMakerOff(name, userAgent, viewport = { width: 390, height: 844 }) {
  label = name;
  rmSync(join(work, 'state'), { recursive: true, force: true });
  rmSync(join(ws, '.hub.tags.json'), { force: true });
  await startHub();
  const json = (path, method, body) => fetch(base + path, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json());
  const now = Date.now();
  await json('/api/config', 'PUT', { moveOver: null, tags: [{ tag: 'papers', ts: now, items: [{ label: 'paper', target: 'kept/paper.pdf', ts: now }] }, { tag: 'sounds', ts: now, items: [{ label: 'quiet', target: 'kept/quiet.wav', ts: now }] }, { tag: 'pictures:mine', ts: now, items: [{ label: 'photo', target: 'kept/photo.png', ts: now }] }],
    collections: [{ id: 'reading1', name: 'Reading', v: 2, tags: ['papers'], ts: now, items: [] }] });
  const phone = viewport.width < 700;
  const ctx = await browser.newContext({ viewport, ...(phone ? { isMobile: true, hasTouch: true } : {}), serviceWorkers: 'allow', ...(userAgent ? { userAgent } : {}) });
  ctx.setDefaultTimeout(15000);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  const until = (fn, arg, timeout = 15000) => p.waitForFunction(fn, arg, { timeout });
  const shot = async (file) => { if (shots) await p.screenshot({ path: join(shots, file) }); };
  const start = async () => { await p.goto(base + '/'); await until(() => document.querySelector('#tree .file, #tree summary'), null, 20000); };
  const openOrg = async () => {
    if (await p.evaluate(() => document.getElementById('settings').hidden)) await p.evaluate(() => document.getElementById('settingsBtn').click());
    await until(() => [...document.querySelectorAll('#settings button')].some((b) => /^organize…/.test(b.textContent)));
    await p.evaluate(() => [...document.querySelectorAll('#settings button')].find((b) => /^organize…/.test(b.textContent)).click());
    await until(() => document.querySelector('#organize .orgTab'));
  };
  const tab = (n) => p.evaluate((n) => [...document.querySelectorAll('#organize .orgTab')].find((b) => b.textContent.startsWith(n)).click(), n);
  const press = (sel, text) => p.evaluate(([sel, text]) => [...document.querySelectorAll(sel)].find((b) => b.textContent.startsWith(text)).click(), [sel, text]);
  const tick = (tag) => p.evaluate((tag) => { const l = [...document.querySelectorAll('#gate label.orgPickTag')].find((x) => x.querySelector('span').textContent.replace(/^#/, '') === tag); l.querySelector('input').click(); }, tag);
  const suffix = phone ? 'phone' : 'desktop';
  try {
    await start();
    await p.evaluate(() => navigator.serviceWorker.ready);
    if (!(await p.evaluate(() => !!navigator.serviceWorker.controller))) await start();
    await stopHub();
    await start();
    await openOrg();
    await tab('Collections');
    await until(() => /Reading/.test(document.querySelector('#organize .orgBody')?.textContent || ''));
    check(await p.evaluate(() => [...document.querySelectorAll('#organize .orgTab')].map((b) => b.textContent).indexOf('Collections') < [...document.querySelectorAll('#organize .orgTab')].map((b) => b.textContent).indexOf('Tags')), 'with the hub stopped, Organize has Collections, before Tags, listing the one on the hub');
    // A new one, by ticking a tag.
    await press('#organize .orgBody button', 'New collection');
    await until(() => document.querySelector('#gate label.orgPickTag'));
    await p.fill('#gate input:not([type="search"])', 'Listening');
    await tick('sounds');
    await until(() => /1 thing in it/.test(document.querySelector('#gate').textContent));
    await shot(`collection-maker-new-server-off-${suffix}.png`);
    check(true, '  the maker: a name, every tag to tick, and what it would hold counted on this device');
    await press('#gate button.main', 'Make it');
    await until(() => /New, in the draft/.test(document.querySelector('#organize .orgBody').textContent));
    // The one on the hub: a tag found by name and ticked.
    await p.evaluate(() => { const b = [...document.querySelectorAll('#organize .orgColl')].find((x) => /^Reading/.test(x.textContent)); [...b.querySelectorAll('button')].find((x) => x.textContent === 'Tags…').click(); });
    await until(() => document.querySelector('#gate label.orgPickTag'));
    await p.fill('#gate .orgPicker input[type="search"]', 'mine');
    await until(() => document.querySelectorAll('#gate label.orgPickTag').length === 1);
    await tick('pictures:mine');
    await press('#gate button.main', 'Keep');
    await until(() => document.querySelector('#organize .orgColl .tag.adding')?.textContent === '+#pictures:mine');
    check(true, '  a tag found by name and added to the one on the hub, marked as added in the draft');
    // A file picked in Files put in it.
    await tab('Files');
    await until(() => document.querySelectorAll('#organize .orgSpace > .orgRow').length > 0);
    const picked = await p.evaluate(() => { const r = [...document.querySelectorAll('#organize .orgSpace > .orgRow')].find((x) => !x.classList.contains('theirs')); r.querySelector('input[type="checkbox"]').click(); return r.dataset.path; });
    await until(() => document.querySelector('#organize .orgSel b')?.textContent.startsWith('1 picked') || [...document.querySelectorAll('#organize button')].some((b) => b.textContent === 'Collection…'));
    await press('#organize button', 'Collection…');
    await until(() => [...document.querySelectorAll('#gate button.orgPickLine')].some((b) => b.textContent.startsWith('“Reading”')));
    await shot(`collection-maker-put-in-server-off-${suffix}.png`);
    await press('#gate button.orgPickLine', '“Reading”');
    await tab('Collections');
    await until(() => /1 file put in it in the draft/.test(document.querySelector('#organize .orgBody').textContent));
    await shot(`collection-maker-tab-server-off-${suffix}.png`);
    check(true, '  the file picked in Files put in the one on the hub, from the picked files\' "Collection…"');
    await p.evaluate(() => document.querySelector('#organize .orgClose').click());
    await start();
    await openOrg();
    await until(() => /Changes \(3\)/.test([...document.querySelectorAll('#organize .orgTab')].pop().textContent));
    check(true, '  kept through a reload, the hub still stopped: three changes (a collection, a tag added, the file)');
    await tab('Changes');
    await until(() => /Change collection “Reading”/.test(document.querySelector('#organize .orgBody').textContent));
    await startHub();
    await until(() => { const b = [...document.querySelectorAll('#organize .orgBody button.main')].find((x) => /^Apply/.test(x.textContent)); return b && !b.disabled; }, null, 30000);
    await p.evaluate(() => [...document.querySelectorAll('#organize .orgBody button.main')].find((b) => /^Apply/.test(b.textContent)).click());
    await until(() => /^Applied/.test(document.querySelector('#organize .orgBody h4')?.textContent || ''), null, 20000);
    let c;
    for (let i = 0; i < 60; i++) { c = await fetch(base + '/api/config').then((r) => r.json()); if (c.collections?.some((x) => x.name === 'Listening')) break; await p.waitForTimeout(250); }
    const made = c.collections?.find((x) => x.name === 'Listening'), reading = c.collections?.find((x) => x.id === 'reading1');
    check(made?.v === 2 && made.tags.includes('sounds'), `the hub back: Apply makes the new one, gathering the tag ticked (${JSON.stringify(made?.tags)})`);
    check(reading?.tags.includes('papers') && reading.tags.includes('pictures:mine') && reading.own && reading.tags.includes(reading.own), `  and changes the one there: the tag added, its own tag set (${JSON.stringify(reading)})`);
    check(c.tags?.some((g) => g.tag === reading?.own && g.items.some((it) => decodeURIComponent(it.target) === picked)), `  the file picked is under its own tag (${picked})`);
  } catch (e) { check(false, 'collection maker: ' + e.message.split('\n')[0] + ' ' + (e.stack.match(/offline\.mjs:\d+/g) || []).slice(-2).join(' ')); }
  await ctx.close();
  if (server.exitCode === null && server.signalCode === null) await stopHub();
}
// Organize (part "organize", 22 November 2026; TODO.md, "Organize: the migration dialog"): opened with the hub's process
// stopped, its table is drawn from what this device holds; a tag put on a file then is kept in the draft through a
// reload with the hub still stopped, and Apply waits, saying why; with the hub back, Apply is offered again and writes it.
// Tags offered as one types (24 November 2026, asked; js/tagsuggest.js, suggestOn in app.js), with the hub's process
// stopped: from the tags this device holds, in the upload dialog's Tags and in Organize's tag on a file; ↓ Enter, or
// Enter, takes one in place of the word, the field keeping the cursor.
async function tagSugOff(name, userAgent) {
  label = name;
  rmSync(join(work, 'state'), { recursive: true, force: true });
  rmSync(join(ws, '.hub.tags.json'), { force: true });
  await startHub();
  const json = (path, method, body) => fetch(base + path, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json());
  await json('/api/config', 'PUT', { tags: [{ tag: 'offline-reading', ts: 3, items: [{ label: 'R', target: 'README.md', ts: 3 }] }, { tag: 'course:offline-week', ts: 2, items: [{ label: 'R', target: 'README.md', ts: 2 }] }], moveOver: null });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'allow', ...(userAgent ? { userAgent } : {}) });
  ctx.setDefaultTimeout(15000);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  const until = (fn, arg, timeout = 15000) => p.waitForFunction(fn, arg, { timeout });
  const start = async () => { await p.goto(base + '/'); await until(() => document.querySelector('#tree .file, #tree summary'), null, 20000); };
  const sugs = (sel) => p.evaluate((sel) => [...document.querySelectorAll(sel + ' .tagSugs.inField:not([hidden]) .tagSug')].map((b) => b.firstChild.textContent), sel);
  try {
    await start();
    await p.evaluate(() => navigator.serviceWorker.ready);
    if (!(await p.evaluate(() => !!navigator.serviceWorker.controller))) await start();
    await stopHub();
    await start();
    // The upload dialog's Tags.
    await p.setInputFiles('#fileInput', [{ name: 'typed offline.md', mimeType: 'text/markdown', buffer: Buffer.from('# Typed offline\n') }]);
    await until(() => !document.getElementById('gate').hidden && document.querySelector('#gate .tagRow input'));
    await p.tap('#gate .tagRow input');
    await p.keyboard.type('offl');
    await until(() => document.querySelector('#gate .tagSugs.inField:not([hidden]) .tagSug'));
    const up = await sugs('#gate');
    await p.keyboard.press('ArrowDown');
    await p.keyboard.press('Enter');
    const took = await p.evaluate(() => ({ value: document.querySelector('#gate .tagRow input').value, focus: document.activeElement === document.querySelector('#gate .tagRow input'), open: !document.getElementById('gate').hidden }));
    check(up.join() === '#offline-reading,#course:offline-week' && took.value === '#course:offline-week ' && took.focus && took.open, `with the hub stopped, the upload dialog's Tags offers the tags this device holds; ↓ Enter takes one, the field keeping the cursor (${up.join(', ')} → ${JSON.stringify(took)})`);
    await p.keyboard.type('read');
    await until(() => document.querySelector('#gate .tagSugs.inField:not([hidden]) .tagSug'));
    await p.locator('#gate .tagSugs.inField .tagSug').first().tap();
    const tapped = await p.evaluate(() => document.querySelector('#gate .tagRow input').value);
    check(tapped === '#course:offline-week #offline-reading ', `  a tap takes one too (${tapped})`);
    await p.evaluate(() => [...document.querySelectorAll('#gate button')].find((b) => b.textContent === 'Cancel')?.click());
    await until(() => document.getElementById('gate').hidden, null, 5000).catch(() => p.evaluate(() => document.querySelector('#gate button.x')?.click()));
    // Organize's tag on a file.
    await p.evaluate(() => document.getElementById('settingsBtn').click());
    await until(() => [...document.querySelectorAll('#settings button')].some((b) => /^organize…/.test(b.textContent)));
    await p.evaluate(() => [...document.querySelectorAll('#settings button')].find((b) => /^organize…/.test(b.textContent)).click());
    await until(() => document.querySelectorAll('#organize .orgSpace > .orgRow').length > 0);
    await p.evaluate(() => document.querySelector('#organize .orgSpace > .orgRow .orgName').click());
    await until(() => document.querySelector('#organize .orgSide:not([hidden]) .orgInline input'));
    await p.tap('#organize .orgSide .orgInline input');
    await p.keyboard.type('week');
    await until(() => document.querySelector('#organize .tagSugs.inField:not([hidden]) .tagSug'));
    const org = await sugs('#organize');
    await p.keyboard.press('Enter');
    const orgTook = await p.evaluate(() => document.querySelector('#organize .orgSide .orgInline input').value);
    await p.keyboard.press('Enter');
    await until(() => document.querySelector('#organize .orgSide .orgTag.add')?.textContent.startsWith('+#course:offline-week'), null, 5000).catch(() => {});
    const added = await p.evaluate(() => document.querySelector('#organize .orgSide .orgTag.add')?.textContent || '');
    check(org[0] === '#course:offline-week' && orgTook === 'course:offline-week' && added.startsWith('+#course:offline-week'), `with the hub stopped, Organize's tag on a file offers a nested tag by its level; Enter takes it, Enter again puts it in the draft (${org.join(', ')} → ${orgTook} → ${added})`);
  } catch (e) { check(false, 'tag suggestions: ' + e.message.split('\n')[0]); }
  await ctx.close();
  if (server.exitCode === null && server.signalCode === null) await stopHub();
}
async function organizeOff(name, userAgent) {
  label = name;
  rmSync(join(work, 'state'), { recursive: true, force: true });
  rmSync(join(ws, '.hub.tags.json'), { force: true });
  await startHub();
  const json = (path, method, body) => fetch(base + path, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json());
  await json('/api/config', 'PUT', { tags: [], moveOver: null });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'allow', ...(userAgent ? { userAgent } : {}) });
  ctx.setDefaultTimeout(15000);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  const away = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block', ...(userAgent ? { userAgent } : {}) });
  away.setDefaultTimeout(15000);
  const q = await away.newPage();
  q.on('pageerror', (e) => errors.push(e.message));
  const until = (pg, fn, arg, timeout = 15000) => pg.waitForFunction(fn, arg, { timeout });
  const start = async () => { await p.goto(base + '/'); await until(p, () => document.querySelector('#tree .file, #tree summary'), null, 20000); };
  const openOrg = async () => {
    await p.evaluate(() => document.getElementById('settingsBtn').click());
    await until(p, () => [...document.querySelectorAll('#settings button')].some((b) => /^organize…/.test(b.textContent)));
    await p.evaluate(() => [...document.querySelectorAll('#settings button')].find((b) => /^organize…/.test(b.textContent)).click());
    await until(p, () => document.querySelectorAll('#organize .orgSpace > .orgRow').length > 0);
  };
  const tab = (name) => p.evaluate((n) => [...document.querySelectorAll('#organize .orgTab')].find((b) => b.textContent.startsWith(n)).click(), name);
  try {
    await start();
    await p.evaluate(() => navigator.serviceWorker.ready);
    if (!(await p.evaluate(() => !!navigator.serviceWorker.controller))) await start();
    // A second device opens the hub now, and is then away through all that follows (MIGRATION-READINESS.md, G6).
    await q.goto(base + '/');
    await until(q, () => document.querySelector('#tree .file, #tree summary'), null, 20000);
    await stopHub();
    await start();
    await openOrg();
    check(true, 'with the hub stopped, Organize opens and its table is drawn from what this device holds');
    await p.evaluate(() => document.querySelector('#organize .orgSpace > .orgRow .orgName').click());
    await until(p, () => document.querySelector('#organize .orgSide:not([hidden]) .orgInline input'));
    const path = await p.evaluate(() => document.querySelector('#organize .orgSide').dataset.path);
    await p.fill('#organize .orgSide .orgInline input', 'sorted-offline');
    await p.press('#organize .orgSide .orgInline input', 'Enter');
    await until(p, () => document.querySelector('#organize .orgSide .orgTag.add')?.textContent.startsWith('+#sorted-offline'));
    await p.evaluate(() => document.querySelector('#organize .orgClose').click());
    await start();
    await openOrg();
    await until(p, () => /Changes \(1\)/.test(document.querySelector('#organize .orgTab:last-child').textContent));
    check(true, '  a tag put on a file in the draft is kept through a reload, the hub still stopped');
    await tab('Changes');
    await until(p, () => [...document.querySelectorAll('#organize .orgBody button.main')].some((b) => /^Apply/.test(b.textContent)));
    const waits = await p.evaluate(() => { const b = [...document.querySelectorAll('#organize .orgBody button.main')].find((x) => /^Apply/.test(x.textContent)); return b.disabled && /out of reach/.test(document.querySelector('#organize .orgApplying').textContent); });
    check(waits, '  Apply waits for the hub, and says so');
    await startHub();
    await until(p, () => { const b = [...document.querySelectorAll('#organize .orgBody button.main')].find((x) => /^Apply/.test(x.textContent)); return b && !b.disabled; }, null, 30000);
    await p.evaluate(() => [...document.querySelectorAll('#organize .orgBody button.main')].find((b) => /^Apply/.test(b.textContent)).click());
    await until(p, () => /^Applied/.test(document.querySelector('#organize .orgBody h4')?.textContent || ''), null, 20000);
    const c = await fetch(base + '/api/config').then((r) => r.json());
    check(c.tags?.some((g) => g.tag === 'sorted-offline' && g.items.some((it) => decodeURIComponent(it.target) === path)), `  the hub back: Apply is offered again and writes it (${(c.tags || []).map((g) => g.tag).join(', ')})`);
    // The device that was away through the Apply comes back with a tag of its own, made while it was out of reach
    // (written into its store as the reader writes a change it could not send): it arrives, and what Organize applied
    // is not undone by the older lists that device held.
    await q.evaluate(async () => {
      const { store } = await import('/local.js');
      const root = store.get('hub:config')?.root, at = Date.now();
      store.set('groups:' + root, [...(store.get('groups:' + root) || []), { tag: 'away-through-it', ts: at, items: [{ label: 'paper', target: 'kept/paper.pdf', ts: at }] }]);
      store.set('groupsDue:' + root, true);
    });
    await q.goto(base + '/');
    await until(q, () => document.querySelector('#tree .file, #tree summary'), null, 20000);
    let c2;
    for (let i = 0; i < 80; i++) { c2 = await fetch(base + '/api/config').then((r) => r.json()); if (c2.tags?.some((g) => g.tag === 'away-through-it')) break; await q.waitForTimeout(250); }
    check(c2.tags?.some((g) => g.tag === 'away-through-it' && g.items.some((it) => it.target === 'kept/paper.pdf')), `a device away through the Apply comes back: its own tag reaches the hub (${(c2.tags || []).map((g) => g.tag).join(', ')})`);
    check(c2.tags?.some((g) => g.tag === 'sorted-offline' && g.items.some((it) => decodeURIComponent(it.target) === path)), '  and what Organize applied is not undone by it');
    const due = await q.evaluate(async () => { const { store } = await import('/local.js'); return store.get('groupsDue:' + store.get('hub:config')?.root); });
    check(due === false, '  nothing left to send from it');
    // After the migration, on the phone (MIGRATION-READINESS.md, G2): the tag Organize wrote is set to auto-download;
    // the phone fetches what is under it by itself, read back from its own store; then, the hub's process stopped, the
    // file opens from that copy and Organize still says what was applied.
    const kept = (f) => p.evaluate(async (f) => { const { store, idb } = await import('/local.js'); return (await idb.size('docs', store.get('hub:config')?.root + '|' + f)) || 0; }, f);
    const had = await kept(path);
    await json('/api/config', 'PUT', { base: c2.rev, autoKeep: [{ target: '#sorted-offline', on: true, ts: Date.now() }] });
    await start();
    for (let i = 0; i < 150 && !(await kept(path)); i++) await p.waitForTimeout(200);
    check(await kept(path) > 0, `after the migration, a tag it wrote set to auto-download: the phone keeps what is under it, read back (${path}; ${had ? 'kept before too' : 'not kept before'})`);
    await stopHub();
    await p.goto(base + '/?doc=' + encodeURIComponent(path));
    await until(p, () => document.querySelector('#tree .file, #tree summary'), null, 20000);
    await until(p, () => document.querySelector('#panes .pane.active iframe, #panes .pane.active article, #panes .pane.active canvas, #panes .pane.active audio, #panes .pane.active img'), null, 20000);
    check(await p.evaluate(() => !/not been kept on this device/.test(document.querySelector('#panes .pane.active').textContent)), '  with the hub stopped, it opens from that copy');
    await start();
    if (await p.evaluate(() => !document.getElementById('settings').hidden && ![...document.querySelectorAll('#settings button')].some((b) => /^organize…/.test(b.textContent)))) await p.evaluate(() => document.getElementById('settingsBtn').click());
    if (await p.evaluate(() => document.getElementById('settings').hidden)) await p.evaluate(() => document.getElementById('settingsBtn').click());
    await until(p, () => [...document.querySelectorAll('#settings button')].some((b) => /^organize…/.test(b.textContent)));
    await p.evaluate(() => [...document.querySelectorAll('#settings button')].find((b) => /^organize…/.test(b.textContent)).click());
    await until(p, () => document.querySelector('#organize .orgTab'));
    await tab('Changes');
    await until(p, () => /Applied/.test(document.querySelector('#organize .orgBody')?.textContent || ''));
    check(true, '  and Organize, the hub still stopped, says what was applied');
  } catch (e) { check(false, 'organize: ' + e.message.split('\n')[0] + ' ' + (e.stack.match(/offline\.mjs:\d+/g) || []).slice(-2).join(' ')); }
  await away.close();
  await ctx.close();
  if (server.exitCode === null && server.signalCode === null) await stopHub();
}
// Writings (part "writings", 22 November 2026): a piece written on a phone is kept on the device and on the hub; written
// on with the server's process stopped, it is kept on the device, opens again from there, and reaches the hub when it is
// back; two devices that wrote different paragraphs apart both stand, on the hub and on each; published, it is a page of
// the hub under the tag "writings"; the search rises over the lower half of the screen with the draft above it, and
// so does the Bring in dialog, whose pick comes into the piece with its replies, and is changed there when the note is
// changed on another device; pictures added with the server stopped are kept and shown, and sent when it is back.
async function writingsOff(name, userAgent) {
  label = name;
  rmSync(join(work, 'state'), { recursive: true, force: true });
  rmSync(join(ws, 'Apps', 'Writings'), { recursive: true, force: true });
  writeFileSync(join(ws, 'kept', 'notes.md'), '# Kept notes\n\nHere is a passage worth quoting, for the test.\n');
  const notesFile = join(ws, 'notes', 'notes.json'), hadNotes = existsSync(notesFile) ? readFileSync(notesFile, 'utf8') : null;
  mkdirSync(join(ws, 'notes'), { recursive: true });
  const old = hadNotes ? JSON.parse(hadNotes) : [];
  writeFileSync(notesFile, JSON.stringify([...old.filter((n) => !/^wr-/.test(n.id)),
    { id: 'wr-n1', doc: 'kept/notes.md', heading: '', headingText: 'Kept notes', quote: 'a passage worth quoting', type: '', text: 'A made-up note for the test', ts: '2026-11-20T10:00:00Z', status: 'open' },
    { id: 'wr-n2', doc: 'kept/notes.md', heading: '', headingText: 'Kept notes', quote: '', type: '', text: 'and a made-up reply', ts: '2026-11-20T11:00:00Z', status: 'open', replyTo: 'wr-n1' }]));
  await startHub();
  const data = join(ws, 'Apps', 'Writings', 'writings.json');
  const ctxOf = () => browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'allow', ...(userAgent ? { userAgent } : {}) });
  const a = await ctxOf(), b = await ctxOf();
  a.setDefaultTimeout(15000); b.setDefaultTimeout(15000);
  const pa = await a.newPage(), pb = await b.newPage();
  for (const p of [pa, pb]) p.on('pageerror', (e) => errors.push(e.message));
  const frameOf = async (p) => { await p.waitForFunction(() => document.querySelector(':is(.pane.active, #wrSheet) iframe.hubApp[data-app="writings"]'), null, { timeout: 20000 }); const f = await (await p.$(':is(.pane.active, #wrSheet) iframe.hubApp[data-app="writings"]')).contentFrame(); await f.waitForFunction(() => document.getElementById('status').textContent.length > 0 && typeof Weave === 'object', null, { timeout: 15000 }); return f; };
  const openApp = async (p) => { await p.goto(base + '/?doc=' + encodeURIComponent('app:writings')); return frameOf(p); };
  const shot = async (file) => { if (shots) await pa.screenshot({ path: join(shots, (userAgent ? 'iphone-' : '') + file) }); };
  const status = (f) => f.textContent('#status');
  const waitStatus = (f, re, timeout = 15000) => f.waitForFunction((src) => new RegExp(src).test(document.getElementById('status').textContent), re.source, { timeout });
  const pieceMd = (f) => f.evaluate(() => (piece ? Weave.toMarkdown(piece, { front: false }) : ''));
  const typeAt = async (f, p, sel, text) => { await f.click(sel); await f.evaluate((s) => { const d = document.querySelector(s), r = document.createRange(); d.closest('[contenteditable]')?.focus(); r.selectNodeContents(d); r.collapse(false); getSelection().removeAllRanges(); getSelection().addRange(r); }, sel); await p.keyboard.type(text); };
  try {
    for (const p of [pa, pb]) { await p.goto(base + '/'); await p.evaluate(() => navigator.serviceWorker.ready); }
    // Written on a phone, with the hub in reach: kept on the device and on the hub.
    let fa = await openApp(pa);
    const alone = await fa.evaluate(() => { try { localStorage.length; return 'storage'; } catch { return 'none'; } });
    await fa.click('#title');
    await pa.keyboard.type('Field notes');
    await pa.keyboard.press('Enter');
    await pa.keyboard.type('The first paragraph, from the phone.');
    await pa.keyboard.press('Enter');
    await pa.keyboard.type('The second paragraph.');
    await waitStatus(fa, /Saved on the hub/);
    check(alone === 'none' && existsSync(data) && readFileSync(data, 'utf8').includes('second paragraph'), `written in the app (no storage of its own: ${alone}), it is saved on the hub as Apps/Writings/writings.json`);
    // The second device reads it.
    let fb = await openApp(pb);
    await fb.waitForFunction(() => document.getElementById('body').textContent.includes('second paragraph'), null, { timeout: 10000 });
    // Both apart, the server's process stopped: each writes a paragraph of its own.
    await stopHub();
    await typeAt(fa, pa, '#body .b:nth-child(1)', ' Phone, apart.');
    await waitStatus(fa, /Kept on this device/);
    const saidA = await status(fa);
    await typeAt(fb, pb, '#body .b:nth-child(2)', ' Laptop, apart.');
    await waitStatus(fb, /Kept on this device/);
    // Opened again with the hub out of reach: from this device's copy.
    await pa.reload();
    fa = await frameOf(pa);
    await fa.waitForFunction(() => document.getElementById('body').textContent.includes('Phone, apart.'), null, { timeout: 15000 }).catch(() => {});
    const offline = await fa.evaluate(() => ({ text: document.getElementById('body').textContent, status: document.getElementById('status').textContent }));
    check(/Kept on this device/.test(saidA) && offline.text.includes('Phone, apart.') && /out of reach/.test(offline.status), `with the server stopped, a change is said kept only once read back on the device (“${saidA}”), and the app opens again from there (${JSON.stringify(offline.status)})`);
    // The hub back: each device's change reaches it, and each comes to the same piece.
    await startHub();
    await pa.reload(); fa = await frameOf(pa);
    await waitStatus(fa, /Saved on the hub|From the hub/);
    await pb.reload(); fb = await frameOf(pb);
    await fb.waitForFunction(() => document.getElementById('body').textContent.includes('Phone, apart.'), null, { timeout: 15000 }).catch(() => {});
    await waitStatus(fb, /Saved on the hub/).catch(() => {});
    await pa.reload(); fa = await frameOf(pa);
    await fa.waitForFunction(() => document.getElementById('body').textContent.includes('Laptop, apart.'), null, { timeout: 15000 }).catch(() => {});
    const [ma, mb] = [await pieceMd(fa), await pieceMd(fb)], onHub = readFileSync(data, 'utf8');
    check(ma === mb && ma.includes('from the phone. Phone, apart.') && ma.includes('second paragraph. Laptop, apart.') && onHub.includes('Phone, apart.') && onHub.includes('Laptop, apart.'), `two devices that wrote different paragraphs apart both stand, on the hub and on each (${JSON.stringify(ma)})`);
    // The contents button over the page: the piece's headings, told by the app; pressed, the app goes to one.
    await typeAt(fa, pa, '#body .b:last-child', '');
    await pa.keyboard.press('Enter');
    await pa.keyboard.type('# Part two');
    await pa.keyboard.press('Enter');
    await pa.keyboard.type('Under it.');
    await fa.evaluate(() => { document.getElementById('title').focus(); });   // the caret away from the heading
    await pa.waitForFunction(() => document.querySelector(':is(.pane.active, #wrSheet) iframe.hubApp')?.wrOutline?.lines.length, null, { timeout: 5000 }).catch(() => {});
    await pa.evaluate(() => { if (document.getElementById('dial').hidden) document.getElementById('tocBtn').click(); });
    const dial = await pa.evaluate(() => ({ kind: document.getElementById('tocBtn').dataset.kind, says: document.querySelector('#dial .dialWords small')?.textContent || '', lines: [...document.querySelectorAll('#dial .d')].map((d) => d.textContent.trim()) }));
    await pa.evaluate(() => [...document.querySelectorAll('#dial .d')].find((d) => d.textContent.includes('Part two'))?.click());
    const went = await fa.waitForFunction(() => getSelection().anchorNode?.parentElement?.closest?.('.b')?.textContent === 'Part two' || getSelection().anchorNode?.closest?.('.b')?.textContent === 'Part two', null, { timeout: 4000 }).then(() => true, () => false);
    check(dial.lines.some((l) => l.includes('Part two')) && /words/.test(dial.says) && went, `the contents button lists the piece's headings (${JSON.stringify(dial)}), and pressed, the app goes to one (${went})`);
    await pa.evaluate(() => { if (!document.getElementById('dial').hidden) document.getElementById('tocBtn').click(); });
    // Bring in: the reader's dialog, over the lower part of the screen, the draft above it; the pick comes in with its reply.
    await typeAt(fa, pa, '#body .b:last-child', '');
    await fa.click('#bringBtn');
    await pa.waitForSelector('#gate .card.wrPick .wrRow');
    const sheet = await pa.evaluate(() => { const c = document.querySelector('#gate .card.wrPick').getBoundingClientRect(), f = document.querySelector(':is(.pane.active, #wrSheet) iframe.hubApp').getBoundingClientRect(); return { top: Math.round(c.top), h: innerHeight, frameTop: Math.round(f.top) }; });
    await pa.evaluate(() => [...document.querySelectorAll('#gate .wrPick .wrRow')].find((r) => r.textContent.includes('a passage worth quoting')).click());
    await pa.evaluate(() => document.querySelector('#gate .wrPick button.main').click());
    await fa.waitForSelector('#body .emb');
    const emb = await fa.$eval('#body .emb', (e) => e.textContent);
    check(sheet.top > sheet.h * 0.35 && emb.includes('a passage worth quoting') && emb.includes('and a made-up reply'), `“Bring in” rises over the lower part of the screen only (its top at ${sheet.top} of ${sheet.h}), and a highlight comes in with its note and its reply (${JSON.stringify(emb.slice(0, 90))})`);
    await shot('writings-brought-in-phone.png');
    // The note changed later on another device: the piece shows it as it is now, here and in the hub's copy.
    const json = (path, method, body) => fetch(base + path, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json());
    const soon = (fn, ms = 15000) => new Promise((ok) => { const end = Date.now() + ms; const go = () => { const v = fn(); if (v || Date.now() > end) ok(v); else setTimeout(go, 250); }; go(); });
    await json('/api/notes/wr-n1', 'PUT', { text: 'A made-up note, changed later' });
    await json('/api/notes', 'POST', { doc: 'kept/notes.md', heading: '', headingText: 'Kept notes', replyTo: 'wr-n1', text: 'a later reply' });
    const fresh = await fa.waitForFunction(() => { const e = document.querySelector('#body .emb'); return !!e && e.textContent.includes('changed later') && e.textContent.includes('a later reply'); }, null, { timeout: 20000 }).then(() => true, () => false);
    const freshHub = await soon(() => readFileSync(data, 'utf8').includes('changed later'));
    check(fresh && freshHub, `a note brought in and changed later on another device is changed in the piece, with its new reply (${fresh}), and in the hub's copy (${freshHub})`);
    // Pictures, added with the server's process stopped: made smaller on the device, kept there and shown as a gallery
    // of two, shown again when the app is opened again from the device; sent when the hub is back; one pressed opens
    // the hub's gallery over the writing.
    const imgOf = async (w, h, type) => Buffer.from(await fa.evaluate(([w, h, type]) => new Promise((ok) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); g.fillStyle = '#3a6b8c'; g.fillRect(0, 0, w, h); g.fillStyle = '#f4e7c5'; g.fillRect(w / 4, h / 4, w / 2, h / 2); c.toBlob(async (b) => ok([...new Uint8Array(await b.arrayBuffer())]), type, 0.9); }), [w, h, type]));
    const shownPics = (f) => f.evaluate(() => [...document.querySelectorAll('#body .b.pics img')].filter((i) => i.src.startsWith('blob:') && i.naturalWidth > 0).length);
    const [photo, map] = [await imgOf(3000, 2000, 'image/jpeg'), await imgOf(300, 200, 'image/png')];
    await stopHub();
    await fa.evaluate(() => putCaret(document.querySelector('#body .b'), 0));
    await fa.setInputFiles('#picInput', [{ name: 'harbour.jpg', mimeType: 'image/jpeg', buffer: photo }, { name: 'map.png', mimeType: 'image/png', buffer: map }]);
    await fa.waitForFunction(() => [...document.querySelectorAll('#body .b.pics img')].filter((i) => i.naturalWidth > 0).length === 2, null, { timeout: 15000 }).catch(() => {});
    await waitStatus(fa, /Kept on this device/).catch(() => {});
    const added = await fa.evaluate(() => { const g = document.querySelector('#body .b.pics'); return g ? { n: g._pics.length, w: g._pics[0].w, h: g._pics[0].h, status: document.getElementById('status').textContent, paths: g._pics.map((x) => x.path) } : null; });
    await pa.reload(); fa = await frameOf(pa);
    await fa.waitForFunction(() => [...document.querySelectorAll('#body .b.pics img')].filter((i) => i.naturalWidth > 0).length === 2, null, { timeout: 15000 }).catch(() => {});
    const again = await shownPics(fa);
    check(added?.n === 2 && added.w === 2400 && added.h === 1600 && /Kept on this device/.test(added.status) && again === 2 && !added.paths.some((x) => existsSync(join(ws, x))), `with the server stopped, two pictures added are a gallery, a photo made 2400 pixels along, kept on the device (“${added?.status}”), and shown again when the app opens from there (${again} of 2)`);
    await shot('writings-pictures-phone.png');
    await startHub();
    await pa.reload(); fa = await frameOf(pa);
    const sent = await soon(() => { const w = readFileSync(data, 'utf8'); return added.paths.every((x) => existsSync(join(ws, x)) && w.includes(JSON.stringify(x).slice(1, -1))); }, 20000);
    await fa.waitForFunction(() => [...document.querySelectorAll('#body .b.pics img')].filter((i) => i.naturalWidth > 0).length === 2, null, { timeout: 15000 }).catch(() => {});
    await fa.click('#body .b.pics figure:nth-child(1) img');
    await pa.waitForFunction(() => document.querySelector('#gallery .stage img')?.naturalWidth > 0, null, { timeout: 8000 }).catch(() => {});
    const lb = await pa.evaluate(() => { const g = document.getElementById('gallery'); if (!g) return null; const r = g.getBoundingClientRect(); return { count: g.querySelector('.viewbar small').textContent, w: g.querySelector('.stage img')?.naturalWidth || 0, cover: r.width >= innerWidth - 1 && r.height > innerHeight * 0.7 }; });
    check(sent && lb?.count === '1 of 2' && lb.w === 2400 && lb.cover, `the hub back, the pictures reach it as files of Apps/Writings/pictures/ (${sent}); one pressed opens the hub's gallery over the writing, the screen's whole width (${JSON.stringify(lb)})`);
    await shot('writings-gallery-phone.png');
    await pa.evaluate(() => document.querySelector('#gallery .x')?.click());
    // The search, from the writing: half the screen from the foot, the draft above it.
    await pa.evaluate(async () => { const { store } = await import('/local.js'); store.set('view', { ...(store.get('view') || {}), nav: 'search' }); });
    await pa.waitForTimeout(800);   // written to the device's store a moment later
    await pa.reload(); fa = await frameOf(pa);
    await pa.waitForTimeout(400);
    await pa.evaluate(() => { if (!document.getElementById('seek').hidden) document.querySelector('#seek .seekX')?.click(); });   // Search mode opens on the search; closed, the writing is under it
    await fa.click('#searchBtn');
    await pa.waitForFunction(() => !document.getElementById('seek').hidden, null, { timeout: 8000 }).catch(() => {});
    const half = await pa.evaluate(() => { const s = document.getElementById('seek'); return { open: !s.hidden, half: s.classList.contains('half'), top: Math.round(s.getBoundingClientRect().top), h: innerHeight, shade: getComputedStyle(document.getElementById('seekShade')).display }; });
    check(half.open && half.half && half.top > half.h * 0.3 && half.shade === 'none', `the search opened from the writing rises over the lower part only, nothing blurred above it (${JSON.stringify(half)})`);
    await shot('writings-search-phone.png');
    await pa.evaluate(() => document.querySelector('#seek .seekX')?.click());
    // Published: a page of the hub under "writings", from the version kept then.
    await pa.waitForFunction(() => !document.body.classList.contains('wrPeek'), null, { timeout: 5000 }).catch(() => {}); await pa.waitForTimeout(300);   // the sheet back up from its bar (wrSheetBack)
    await fa.click('#pieceBtn');
    await fa.click('#sheet .line');
    await waitStatus(fa, /Published/);
    const page = join(ws, 'Apps', 'Writings', 'field-notes.md');
    const pub = existsSync(page) ? readFileSync(page, 'utf8') : '';
    check(/^---\ntitle: "Field notes"\ntags: \["writings"\]/.test(pub) && pub.includes('Phone, apart.') && pub.includes('(ann:wr-n1)'), `published, it is Apps/Writings/field-notes.md, tagged “writings”, its highlight cited by its id (${JSON.stringify(pub.slice(0, 120))})`);
  } catch (e) { check(false, 'writings: ' + e.message.split('\n')[0] + ' ' + (e.stack.match(/offline\.mjs:\d+/g) || []).slice(-2).join(' ')); }
  await a.close(); await b.close();
  rmSync(join(ws, 'kept', 'notes.md'), { force: true });
  rmSync(join(ws, 'Apps', 'Writings'), { recursive: true, force: true });
  if (hadNotes != null) writeFileSync(notesFile, hadNotes); else rmSync(notesFile, { force: true });
  if (server.exitCode === null && server.signalCode === null) await stopHub();
}
// One drag over the foot of a PDF's page onto the next (22 November 2026): with the hub's process stopped and the PDF
// kept, a mouse dragged (a computer) or a long press and the end handle carried down (a phone) from the last line of
// page 1 onto page 2 makes one highlight, painted on both pages, kept with an engine anchor for each page (`mg.anchor`,
// `mg.more`) and "pages 1–2"; after a reload, still both pages'; and on the hub, as one note, once it is back.
async function spreadOff(name, userAgent, phone) {
  label = name;
  // It needs the engine's selection across pages (0.10.3: `acrossUnits`, `rangeParts`), which the hub asks for (`^0.10.3`).
  rmSync(join(work, 'state'), { recursive: true, force: true });
  writeFileSync(join(ws, 'notes', 'notes.json'), '[]\n');
  await startHub();
  const ctx = await browser.newContext({ ...(phone ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : { viewport: { width: 1280, height: 900 } }), serviceWorkers: 'allow', ...(userAgent ? { userAgent } : {}) });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  const until = (fn, arg, timeout = 15000) => p.waitForFunction(fn, arg, { timeout });
  const doc = 'spread/two.pdf';
  const start = async (d) => { await p.goto(base + (d ? '/?doc=' + encodeURIComponent(d) : '/')); await until(() => document.querySelector('#tree .file, #tree summary'), null, 20000); };
  const opened = () => until(() => document.querySelector('.mg-selectable') && [...document.querySelectorAll('.pdfpage .pdftext')].filter((t) => /page (one|two)/.test(t.textContent)).length === 2, null, 30000);
  const mine = () => p.evaluate(async (d) => { const { store } = await import('/local.js'); const root = store.get('hub:config')?.root; return (store.get('notes:' + root) || []).filter((n) => n.doc === d); }, doc);
  const painted = () => p.evaluate(() => [1, 2].map((n) => document.querySelectorAll(`.pdfpage[data-n="${n}"] .mg-overlay .mg-ann`).length));
  const cdp = phone ? await ctx.newCDPSession(p) : null;
  const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  try {
    await start();
    await p.evaluate(() => navigator.serviceWorker.ready);
    if (!(await p.evaluate(() => !!navigator.serviceWorker.controller))) await start();
    // Opened once with the hub in reach (what draws a PDF, and the engine, kept), then every document kept.
    await start(doc);
    await opened();
    await p.evaluate(() => document.getElementById('settingsBtn').click());
    const keep = p.locator('button', { hasText: 'keep all documents' });
    if (await keep.count()) await keep.first().evaluate((x) => x.click());
    await p.waitForTimeout(200);
    await until(() => { const line = [...document.querySelectorAll('#settings .sub')].find((d) => d.textContent.includes(' documents copied')); const m = line && /(\d+) of (\d+)/.exec(line.textContent); return m && m[1] === m[2]; }, null, 60000);
    await p.waitForTimeout(1000);
    await stopHub();

    // The hub's process stopped: the PDF from this device, the foot of page 1 and the top of page 2 in sight.
    await start(doc);
    await opened();
    await p.evaluate(() => { const [a] = document.querySelectorAll('.pdfpage'), sc = a.closest('.mg-selectable'), r = sc.getBoundingClientRect(); sc.scrollTop += a.getBoundingClientRect().bottom - (r.top + r.height / 2); });
    await p.waitForTimeout(400);
    // A point on a page, in the PDF's own units (612 by 360, from its foot), in the window.
    const at = (n, x, y) => p.evaluate(([n, x, y]) => { const r = document.querySelector(`.pdfpage[data-n="${n}"]`).getBoundingClientRect(); return { x: r.left + (x / 612) * r.width, y: r.top + ((360 - y) / 360) * r.height }; }, [n, x, y]);
    const from = await at(1, phone ? 120 : 73, 47), to = await at(2, 205, 327);
    if (!phone) {
      await p.mouse.move(from.x, from.y);
      await p.mouse.down();
      await p.mouse.move(to.x, to.y, { steps: 12 });
      await p.mouse.up();
    } else {
      // A long press on "end", then the end handle carried down onto page 2 (it aims at the line above the finger).
      await touch('touchStart', from.x, from.y);
      await p.waitForTimeout(650);
      await touch('touchEnd');
      await until(() => document.querySelector('.handle.end b'));
      const h = await p.evaluate(() => { const b = document.querySelector('.handle.end b').getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; });
      const dy = h.y - from.y;
      await touch('touchStart', h.x, h.y);
      for (let k = 1; k <= 16; k++) await touch('touchMove', h.x + (to.x - h.x) * k / 16, h.y + (to.y + dy - h.y) * k / 16);
      await touch('touchEnd');
    }
    const sel = await p.evaluate(() => [...document.querySelectorAll('.pdfpage')].map((x) => x.querySelectorAll('.sel-layer .sel-rect').length));
    check(sel[0] > 0 && sel[1] > 0, `${phone ? 'a long press and the end handle carried down' : 'a mouse dragged'} over the foot of page 1 onto page 2 selects on both pages (${JSON.stringify(sel)})`);
    await until(() => { const f = document.getElementById('flyout'); return f && !f.hidden && f.querySelector('.mg-fl-sw'); }, null, 5000).catch(() => {});
    // On a phone the flyout is short: its ✓ highlights in the colour shown; on a computer, a swatch.
    await p.evaluate(() => (document.querySelector('#flyout .mg-fl-ok') || document.querySelector('#flyout .mg-fl-sw'))?.click());
    let n = [];
    for (let i = 0; i < 40 && !n.length; i++) { await p.waitForTimeout(150); n = await mine(); }
    const one = n[0];
    check(n.length === 1 && one.mg?.anchor?.unitIndex === 0 && one.mg?.more?.length === 1 && one.mg.more[0].unitIndex === 1 && one.headingText === 'pages 1\u20132', `one highlight, with an engine anchor for each page, kept on this device (${JSON.stringify(n.map((x) => ({ h: x.headingText, a: x.mg?.anchor?.quote?.exact, more: x.mg?.more?.map((m) => m.quote?.exact) })))})`);
    check(/end of page one runs on onto page two/.test(one?.quote || '') && !/First page|closing/.test(one?.quote || ''), `its words are those of both pages, in order (${JSON.stringify(one?.quote)})`);
    await until(() => [1, 2].every((n) => document.querySelector(`.pdfpage[data-n="${n}"] .mg-overlay .mg-ann`)), null, 5000).catch(() => {});
    check((await painted()).every((c) => c === 1), `it is painted on both pages (${JSON.stringify(await painted())})`);
    // Read again from this device, the hub still off.
    await start(doc);
    await opened();
    await until(() => [1, 2].every((n) => document.querySelector(`.pdfpage[data-n="${n}"] .mg-overlay .mg-ann`)), null, 10000).catch(() => {});
    check((await painted()).every((c) => c === 1), `after a reload with the hub off, still one highlight on both pages (${JSON.stringify(await painted())})`);

    // The hub back: the highlight reaches it as one note, its pages with it.
    await startHub();
    let onHub = [];
    for (let i = 0; i < 120 && !onHub.length; i++) { await p.waitForTimeout(250); try { onHub = JSON.parse(readFileSync(join(ws, 'notes', 'notes.json'), 'utf8')).filter((x) => x.doc === doc); } catch { /* being written */ } }
    check(onHub.length === 1 && onHub[0].id === one?.id && onHub[0].mg?.more?.length === 1 && onHub[0].mg.more[0].unit === one.mg.more[0].unit && onHub[0].headingText === 'pages 1\u20132', `the hub back, it reaches the hub as one note, both pages' anchors kept (${JSON.stringify(onHub.map((x) => ({ id: x.id, h: x.headingText, more: x.mg?.more?.length })))})`);
    if (shots) await p.screenshot({ path: join(shots, `spread-${phone ? 'phone' : 'desktop'}.png`) });
  } finally {
    await ctx.close();
    if (server.exitCode === null && server.signalCode === null) await stopHub();
  }
}

// A PDF highlight keeps the look of its words (part "look", 24 November 2026, asked): made with the hub in reach, its
// `quoteMd` holds the heading, the bold label, the italic line, the list and the link; the notes panel draws them; the
// hub keeps the field; and with the hub's process stopped the panel still draws them from what the device holds.
async function lookOff(name, userAgent, phone) {
  label = name;
  rmSync(join(work, 'state'), { recursive: true, force: true });
  writeFileSync(join(ws, 'notes', 'notes.json'), '[]\n');
  await startHub();
  const ctx = await browser.newContext({ ...(phone ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : { viewport: { width: 1280, height: 900 } }), serviceWorkers: 'allow', ...(userAgent ? { userAgent } : {}) });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  const until = (fn, arg, timeout = 15000) => p.waitForFunction(fn, arg, { timeout });
  const doc = 'look/form.pdf';
  const opened = () => until(() => document.querySelector('.mg-selectable') && [...document.querySelectorAll('.pdfpage .pdftext')].some((t) => /Your country/.test(t.textContent)), null, 30000);
  const mine = () => p.evaluate(async (d) => { const { store } = await import('/local.js'); const root = store.get('hub:config')?.root; return (store.get('notes:' + root) || []).filter((n) => n.doc === d); }, doc);
  const drawn = () => p.evaluate(() => { const q = document.querySelector('.note .quote'); return q ? { rich: q.classList.contains('rich'), h1: q.querySelector('.nh1')?.textContent || '', bold: [...q.querySelectorAll('strong')].map((x) => x.textContent), em: [...q.querySelectorAll('em')].map((x) => x.textContent), items: [...q.querySelectorAll('li')].map((x) => x.textContent), link: q.querySelector('a')?.getAttribute('href') || '', style: getComputedStyle(q).fontStyle } : null; });
  try {
    await p.goto(base + '/');
    await p.evaluate(() => navigator.serviceWorker.ready);
    await p.goto(base + '/?doc=' + encodeURIComponent(doc));
    await opened();
    const at = (x, y) => p.evaluate(([x, y]) => { const r = document.querySelector('.pdfpage[data-n="1"]').getBoundingClientRect(); return { x: r.left + (x / 612) * r.width, y: r.top + ((360 - y) / 360) * r.height }; }, [x, y]);
    const from = await at(73, 330), to = await at(380, 138);
    await p.mouse.move(from.x, from.y); await p.mouse.down(); await p.mouse.move(to.x, to.y, { steps: 14 }); await p.mouse.up();
    await until(() => { const f = document.getElementById('flyout'); return f && !f.hidden && f.querySelector('.mg-fl-sw'); }, null, 5000).catch(() => {});
    await p.evaluate(() => document.querySelector('#flyout .mg-fl-sw')?.click());
    let n = [];
    for (let i = 0; i < 60 && !n.length; i++) { await p.waitForTimeout(150); n = await mine(); }
    const md = n[0]?.quoteMd || '';
    check(md.startsWith('# Letters of Intent\n\n') && md.includes('**Full Name** \\* \\[Text field\\]') && md.includes('*If you reside in more than one place.*') && md.includes('- Your current role\n- Your country') && md.includes('See [the application page](https://example.com/apply) for more.'),
      `the highlight keeps its look as markdown: the heading, the bold label, the italic line, the list, the link (${JSON.stringify(md)})`);
    check(/^Letters of Intent\n/.test(n[0]?.quote || '') && !/\*\*|^#|\]\(/m.test(n[0]?.quote || ''), `its quote stays the plain words (${JSON.stringify(n[0]?.quote)})`);
    await until(() => document.querySelector('.note .quote.rich'), null, 5000).catch(() => {});
    const on = await drawn();
    check(on?.rich && on.h1 === 'Letters of Intent' && on.bold.includes('Full Name') && on.em.some((x) => x.includes('If you reside')) && on.items.join('|') === 'Your current role|Your country' && on.link === 'https://example.com/apply' && on.style === 'normal', `the notes panel draws the words with their look (${JSON.stringify(on)})`);
    let onHub = [];
    for (let i = 0; i < 80 && !onHub.length; i++) { await p.waitForTimeout(200); try { onHub = JSON.parse(readFileSync(join(ws, 'notes', 'notes.json'), 'utf8')).filter((x) => x.doc === doc); } catch { /* being written */ } }
    check(onHub[0]?.quoteMd === md, `the hub keeps the look beside the quote (${JSON.stringify(onHub[0]?.quoteMd?.slice(0, 40))})`);
    // Kept, then the hub stopped: opened again from the device, the look is still drawn.
    await p.evaluate(() => document.getElementById('settingsBtn').click());
    const keep = p.locator('button', { hasText: 'keep all documents' });
    if (await keep.count()) await keep.first().evaluate((x) => x.click());
    await until(() => { const line = [...document.querySelectorAll('#settings .sub')].find((d) => d.textContent.includes(' documents copied')); const m = line && /(\d+) of (\d+)/.exec(line.textContent); return m && m[1] === m[2]; }, null, 60000).catch(() => {});
    await p.waitForTimeout(800);
    await stopHub();
    await p.goto(base + '/?doc=' + encodeURIComponent(doc));
    await opened().catch(() => {});
    await until(() => document.querySelector('.note .quote.rich'), null, 10000).catch(() => {});
    const off = await drawn();
    check(off?.rich && off.h1 === 'Letters of Intent' && off.items.length === 2 && off.link === 'https://example.com/apply', `with the hub stopped, the panel still draws the look (${JSON.stringify(off)})`);
    if (shots) await p.screenshot({ path: join(shots, `look-${phone ? 'phone' : 'desktop'}.png`) });
  } finally {
    await ctx.close();
    if (server.exitCode === null && server.signalCode === null) await stopHub();
  }
}

// Writings joined to the hub (part "wrjoin", 24 November 2026, asked): a PDF highlight keeps its lines and Writings shows
// them; the job app's applications are offered, not made, and those made are taken out together; a document linked to a
// piece is in its top corner and opens in a tab; the theme turns from the app; the app follows the hub going away and
// coming back by itself; and what was brought in spans more than the text on a wide screen. With the hub's process stopped.
async function wrJoinOff(name, userAgent, phone) {
  label = name;
  rmSync(join(work, 'state'), { recursive: true, force: true });
  rmSync(join(ws, 'Apps', 'Writings'), { recursive: true, force: true });
  writeFileSync(join(ws, 'notes', 'notes.json'), '[]\n');
  const appsFile = join(ws, 'Apps', 'JobAppApp', 'writings', 'applications.json');
  mkdirSync(join(ws, 'Apps', 'JobAppApp', 'writings'), { recursive: true });
  const app = (id) => ({ applicationId: id, title: 'Role ' + id, prompts: [{ field: 'details', label: 'Application requirements', text: 'Describe ' + id + '.' }] });
  writeFileSync(appsFile, JSON.stringify({ format: 'NOTEBOOK-APPLICATIONS/1', tag: '#funding', applications: ['a', 'b', 'c'].map(app) }));
  await startHub();
  const ctxOf = () => browser.newContext({ ...(phone ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : { viewport: { width: 1400, height: 900 } }), serviceWorkers: 'allow', ...(userAgent ? { userAgent } : {}) });
  const ctx = await ctxOf(), other = await ctxOf();
  ctx.setDefaultTimeout(15000); other.setDefaultTimeout(15000);
  const p = await ctx.newPage(), q = await other.newPage();
  for (const x of [p, q]) x.on('pageerror', (e) => errors.push(e.message));
  const until = (fn, arg, timeout = 15000) => p.waitForFunction(fn, arg, { timeout });
  const frameOf = async (pg) => { await pg.waitForFunction(() => document.querySelector(':is(.pane.active, #wrSheet) iframe.hubApp[data-app="writings"]'), null, { timeout: 20000 }); const f = await (await pg.$(':is(.pane.active, #wrSheet) iframe.hubApp[data-app="writings"]')).contentFrame(); await f.waitForFunction(() => document.getElementById('status').textContent.length > 0 && typeof Weave === 'object', null, { timeout: 15000 }); return f; };
  const openApp = async (pg) => { await pg.goto(base + '/?doc=' + encodeURIComponent('app:writings')); return frameOf(pg); };
  const pieces = (f) => f.evaluate(() => Object.values(state.pieces).map((x) => ({ id: x.id, app: Weave.field(x, 'app', ''), st: Weave.field(x, 'state', 'draft'), title: Weave.title(x) })));
  try {
    for (const x of [p, q]) { await x.goto(base + '/'); await x.evaluate(() => navigator.serviceWorker.ready); }
    if (!phone) {
      // A highlight over a list on a PDF: its words keep their lines.
      const doc = 'lists/form.pdf';
      await p.goto(base + '/?doc=' + encodeURIComponent(doc));
      await until(() => document.querySelector('.mg-selectable') && [...document.querySelectorAll('.pdfpage .pdftext')].some((t) => /runs on here/.test(t.textContent)), null, 30000);
      const at = (x, y) => p.evaluate(([x, y]) => { const r = document.querySelector('.pdfpage[data-n="1"]').getBoundingClientRect(); return { x: r.left + (x / 612) * r.width, y: r.top + ((360 - y) / 360) * r.height }; }, [x, y]);
      const from = await at(73, 326), to = await at(240, 188);
      await p.mouse.move(from.x, from.y); await p.mouse.down(); await p.mouse.move(to.x, to.y, { steps: 12 }); await p.mouse.up();
      await until(() => { const f = document.getElementById('flyout'); return f && !f.hidden && f.querySelector('.mg-fl-sw'); }, null, 5000).catch(() => {});
      await p.evaluate(() => document.querySelector('#flyout .mg-fl-sw')?.click());
      let n = [];
      for (let i = 0; i < 40 && !n.length; i++) { await p.waitForTimeout(150); n = await p.evaluate(async (d) => { const { store } = await import('/local.js'); const root = store.get('hub:config')?.root; return (store.get('notes:' + root) || []).filter((x) => x.doc === d); }, doc); }
      check(n[0]?.quote === 'Please list:\n- Your current role\n- Your country\n\nAfter the list, a paragraph that runs on here.', `a highlight over a PDF's list keeps a line for each item and the paragraph after it apart (${JSON.stringify(n[0]?.quote)})`);
      // A list on it: the look kept too (part "look"), drawn as items; without a look, the plain words with their lines.
      const shown = await p.evaluate(() => { const q = document.querySelector('.note .quote'); return q ? { ws: getComputedStyle(q).whiteSpace, items: q.querySelectorAll('li').length, rich: q.classList.contains('rich') } : null; });
      check(shown?.rich ? shown.items === 2 : shown?.ws === 'pre-line', `the notes panel shows its lines (${JSON.stringify(shown)})`);
      for (let i = 0; i < 40; i++) { if (JSON.parse(readFileSync(join(ws, 'notes', 'notes.json'), 'utf8')).length) break; await p.waitForTimeout(200); }
    }
    // Writings opened: the applications offered, none made.
    let f = await openApp(p);
    const first = await pieces(f);
    const offered = await f.evaluate(() => offers.map((o) => o.id));
    const toast = await f.evaluate(() => document.getElementById('toast').textContent);
    check(first.length === 0 && offered.join() === 'a,b,c' && /3 job applications could be pieces/.test(toast), `the job app's applications are offered, not made: ${first.length} pieces, offered ${JSON.stringify(offered)}, said “${toast.slice(0, 60)}”`);
    // Picked: one piece. Then all; then all from the job app taken out together, with the hub stopped.
    await f.click('#piecesBtn');
    await f.evaluate(() => [...document.querySelectorAll('#sheet .line')].find((l) => /job applications could be/.test(l.textContent)).click());
    await f.evaluate(() => [...document.querySelectorAll('#sheet .line')].find((l) => l.textContent.includes('Role b')).click());
    await f.evaluate(() => document.querySelector('#sheet .sh-foot .btn.main').click());
    await f.waitForFunction(() => Object.keys(state.pieces).length === 1, null, { timeout: 8000 }).catch(() => {});
    const one = await pieces(f);
    check(one.length === 1 && one[0].app === 'b' && one[0].title === 'Role b', `the one picked becomes a piece, and only it (${JSON.stringify(one)})`);
    await f.click('#piecesBtn');
    await f.evaluate(() => [...document.querySelectorAll('#sheet .sh-foot .btn')].find((b) => b.textContent === 'Applications…').click());
    await f.evaluate(() => [...document.querySelectorAll('#sheet .sh-foot .btn')].find((b) => b.textContent === 'All').click());
    await f.evaluate(() => document.querySelector('#sheet .sh-foot .btn.main').click());
    await f.waitForFunction(() => Object.keys(state.pieces).length === 3, null, { timeout: 8000 }).catch(() => {});
    await f.evaluate(() => { document.getElementById('title').focus(); });
    await p.keyboard.type('Mine ');
    await f.waitForFunction(() => Object.values(state.pieces).length === 3 || Object.values(state.pieces).length === 4, null, { timeout: 4000 }).catch(() => {});
    await stopHub();
    await f.click('#piecesBtn');
    await f.evaluate(() => [...document.querySelectorAll('#sheet .sh-foot .btn')].find((b) => b.textContent === 'Select…').click());
    await f.evaluate(() => [...document.querySelectorAll('#sheet .sh-foot .btn')].find((b) => /All from the job app/.test(b.textContent)).click());
    const picked = await f.evaluate(() => [...document.querySelectorAll('#sheet .line.picked')].length);
    await f.evaluate(() => document.querySelector('#sheet .sh-foot .btn.danger').click());
    await f.waitForFunction(() => /Kept on this device/.test(document.getElementById('status').textContent), null, { timeout: 8000 }).catch(() => {});
    const after = await pieces(f);
    check(picked === 3 && after.filter((x) => x.app).every((x) => x.st === 'gone') && after.filter((x) => x.app).length === 3, `with the hub stopped, “All from the job app” picks the ${picked} made for applications and takes them out together (${JSON.stringify(after.map((x) => x.app + ':' + x.st))})`);
    await startHub();
    await p.reload(); f = await frameOf(p);
    await f.waitForFunction(() => /hub/.test(document.getElementById('status').textContent), null, { timeout: 15000 }).catch(() => {});
    const later = await pieces(f), offeredLater = await f.evaluate(() => offers.length);
    check(later.filter((x) => x.app && x.st !== 'gone').length === 0 && offeredLater === 0, `the hub back, the pieces taken out stay out and are not offered again (${JSON.stringify(later.map((x) => x.app + ':' + x.st))}, ${offeredLater} offered)`);
    // A document linked to the piece: from the reader's dialog, into the top corner; pressed, it opens in a tab.
    await f.evaluate(() => openPiece(null));
    await f.click('#title'); await p.keyboard.type('Linked piece'); await p.keyboard.press('Enter'); await p.keyboard.type('Some words.');
    await f.click('#linkBtn');
    await p.waitForSelector('#gate .card.wrPick input[type="search"]');
    await p.fill('#gate .card.wrPick input[type="search"]', 'form');
    await p.evaluate(() => [...document.querySelectorAll('#gate .wrPick .wrRow')].find((r) => r.title.includes('lists/form.pdf'))?.click());
    await f.waitForSelector('#refs .ref');
    await until(() => !document.body.classList.contains('wrPeek'), null, 5000).catch(() => {}); await p.waitForTimeout(300);   // on a phone, the sheet back up from its bar (wrSheetBack) before its chip is pressed
    const chip = await f.evaluate(() => { const r = document.querySelector('#refs .ref').getBoundingClientRect(), m = document.querySelector('main').getBoundingClientRect(); return { name: document.querySelector('#refs .ref .nm').textContent, right: Math.round(m.right - r.right), top: Math.round(r.top) }; });
    await f.click('#refs .ref .nm');
    const tab = await until(() => (window.__tabs = [...document.querySelectorAll('.pane.active .tab')].map((t) => t.title)).includes('lists/form.pdf'), null, 8000).then(() => true, () => false);
    check(chip.name.includes('form') && chip.right < 60 && chip.top < 140 && tab, `a document linked from the hub is in the piece's top corner (${JSON.stringify(chip)}) and, pressed, opens in a tab (${tab})`);
    await p.evaluate(() => [...document.querySelectorAll('.pane.active .tab')].find((t) => t.title === 'app:writings')?.click());
    f = await frameOf(p);
    const kept = await f.evaluate(() => Weave.field(piece, 'refs', []));
    check(kept.length === 1 && kept[0].path === 'lists/form.pdf', `the piece keeps the link (${JSON.stringify(kept)})`);
    // The theme from the app: the hub turns dark, and the app with it.
    const before = await f.evaluate(() => getComputedStyle(document.body).backgroundColor);
    await f.click('#themeBtn');
    await f.waitForFunction((b) => getComputedStyle(document.body).backgroundColor !== b, before, { timeout: 5000 }).catch(() => {});
    const turned = { hub: await p.evaluate(() => document.documentElement.dataset.theme), app: await f.evaluate(() => getComputedStyle(document.body).backgroundColor), pressed: await f.evaluate(() => document.getElementById('themeBtn').getAttribute('aria-pressed')) };
    check(turned.app !== before && turned.pressed === 'true' && turned.hub && turned.hub !== 'plain', `the app's light-or-dark turns the hub dark and the app with it (${JSON.stringify({ before, ...turned })})`);
    await f.click('#themeBtn');
    // The hub away and back, the app left open: it says so, and takes what another device wrote, unasked.
    await f.waitForFunction(() => /Saved on the hub/.test(document.getElementById('status').textContent), null, { timeout: 15000 }).catch(() => {});
    let g = await openApp(q);
    await stopHub();
    await p.evaluate(() => fetch('/api/config').catch(() => {}));
    const away = await f.waitForFunction(() => /out of reach/.test(document.getElementById('status').textContent), null, { timeout: 15000 }).then(() => true, () => false);
    await startHub();
    await q.reload(); g = await frameOf(q);
    await g.waitForFunction(() => Object.values(state.pieces).some((x) => Weave.title(x) === 'Linked piece'), null, { timeout: 15000 }).catch(() => {});
    await g.evaluate(() => { const p = Object.values(state.pieces).find((x) => Weave.title(x) === 'Linked piece'); openPiece(p.id); });
    await g.click('#body .b:last-child'); await q.keyboard.press('End'); await q.keyboard.type(' From the other device.');
    await g.waitForFunction(() => /Saved on the hub/.test(document.getElementById('status').textContent), null, { timeout: 15000 }).catch(() => {});
    await stopHub();
    await p.evaluate(() => fetch('/api/config').catch(() => {}));
    await f.waitForFunction(() => /out of reach/.test(document.getElementById('status').textContent), null, { timeout: 15000 }).catch(() => {});
    await startHub();
    const back = await f.waitForFunction(() => document.getElementById('body').textContent.includes('From the other device.'), null, { timeout: 30000 }).then(() => true, () => false);
    check(away && back, `left open, the app says when the hub is out of reach (${away}) and, when it is back, shows what another device wrote meanwhile without a reload (${back})`);
    // On a wide screen, what was brought in spans more than the text.
    if (!phone) {
      await f.evaluate(() => bringIn([{ kind: 'clip', path: 'lists/form.pdf', docTitle: 'A clip', text: 'Clip words' }]));
      const wide = await f.evaluate(() => { const e = document.querySelector('#body .b.emb').getBoundingClientRect(), t = document.querySelector('#body .b:not(.emb)').getBoundingClientRect(); return { emb: Math.round(e.width), text: Math.round(t.width) }; });
      check(wide.emb > wide.text + 100, `on a wide screen a clip brought in spans beyond the text's margins (${JSON.stringify(wide)})`);
    }
    // A note put in a piece from its "link" button's Writings tab: embedded there, a line under it in the panel; taken out
    // in Writings, the line goes by itself.
    if (!phone) {
      await f.waitForFunction(() => /Saved on the hub|Kept on this device/.test(document.getElementById('status').textContent), null, { timeout: 8000 }).catch(() => {});
      await p.evaluate(() => [...document.querySelectorAll('.pane.active .tab')].find((t) => t.title === 'lists/form.pdf')?.click());
      await until(() => [...document.querySelectorAll('#notes .note button')].some((b) => b.textContent === 'link'), null, 8000);
      await p.evaluate(() => [...document.querySelectorAll('#notes .note button')].find((b) => b.textContent === 'link').click());
      await until(() => [...document.querySelectorAll('.mg-pk-tab')].some((t) => t.textContent === 'Writings'), null, 5000);
      await p.evaluate(() => [...document.querySelectorAll('.mg-pk-tab')].find((t) => t.textContent === 'Writings').click());
      await until(() => [...document.querySelectorAll('.mg-pk-row')].some((r) => r.textContent.includes('Linked piece')), null, 5000);
      const tabs = await p.evaluate(() => [...document.querySelectorAll('.mg-pk-tab')].filter((t) => t.offsetParent).map((t) => t.textContent));
      const says = await p.evaluate(() => document.querySelector('.mg-picker:not([hidden]) .mg-pk-find')?.placeholder || '');
      await p.evaluate(() => [...document.querySelectorAll('.mg-pk-row')].find((r) => r.textContent.includes('Linked piece')).click());
      const line = await until(() => /in Writings: “Linked piece”/.test(document.querySelector('#notes .wrIn')?.textContent || ''), null, 8000).then(() => true, () => false);
      await p.evaluate(() => [...document.querySelectorAll('.pane.active .tab')].find((t) => t.title === 'app:writings')?.click());
      f = await frameOf(p);
      await f.evaluate(() => { const x = Object.values(state.pieces).find((y) => Weave.title(y) === 'Linked piece'); if (piece?.id !== x.id) openPiece(x.id); });
      const inIt = await f.waitForFunction(() => [...document.querySelectorAll('#body .b.emb')].some((b) => /After the list/.test(b.textContent)), null, { timeout: 8000 }).then(() => true, () => false);
      check(tabs.includes('Writings') && /piece of Writings/.test(says), `a note's link has a Writings tab, its find box in its own words (${JSON.stringify(tabs)}, “${says}”)`);
      check(line && inIt, `a piece picked there has the note embedded (${inIt}) and the panel says it is in it (${line})`);
      await f.evaluate(() => { [...document.querySelectorAll('#body .b.emb')].find((b) => /After the list/.test(b.textContent)).remove(); commit(); send(); });
      await p.evaluate(() => [...document.querySelectorAll('.pane.active .tab')].find((t) => t.title === 'lists/form.pdf')?.click());
      const gone = await until(() => document.querySelector('#notes .note') && !document.querySelector('#notes .wrIn'), null, 8000).then(() => true, () => false);
      check(gone, `taken out in Writings, the note's "in Writings" line goes from the panel by itself (${gone})`);
    }
  } catch (e) { check(false, 'wrjoin: ' + e.message.split('\n')[0] + ' ' + (e.stack.match(/offline\.mjs:\d+/g) || []).slice(-2).join(' ')); }
  await ctx.close(); await other.close();
  rmSync(join(ws, 'Apps'), { recursive: true, force: true });
  if (server.exitCode === null && server.signalCode === null) await stopHub();
}

// Quick buttons below (part "qbar", 24 November 2026, asked): on a phone with the setting on (its default), the top bar
// is back and the page's name only, lower; the list's button, "find", the notes and ⋯ are in the quick row, out on a
// document without ⚡ and staying out as the tabs are stepped through; ‹ greyed with no tab before, › with how many after,
// and the faint ones beside the name the same; find in the page lies under the top bar, faint until something is typed;
// the setting off puts the top bar back as it was. The hub's process stopped.
async function qbarOff(name, userAgent) {
  label = name;
  rmSync(join(work, 'state'), { recursive: true, force: true });
  writeFileSync(join(ws, 'kept', 'reading.md'), '# Reading with keys\n\n' + Array.from({ length: 40 }, (_, i) => `Paragraph ${i + 1} is here so that the page is long enough to be scrolled on a phone.`).join('\n\n') + '\n');
  await startHub();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'allow', quickBar: true, ...(userAgent ? { userAgent } : {}) });
  ctx.setDefaultTimeout(15000);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  const until = (fn, arg, timeout = 15000) => p.waitForFunction(fn, arg, { timeout });
  const start = async (doc) => { await p.goto(base + (doc ? '/?doc=' + encodeURIComponent(doc) : '/')); await until(() => document.querySelector('#tree .file, #tree summary, #seek'), null, 20000); };
  const settle = (ms = 400) => p.waitForTimeout(ms);
  const shown = (id) => `(() => { const e = document.getElementById('${id}'); return !!e && !!e.offsetParent && getComputedStyle(e).display !== 'none'; })()`;
  const look = () => p.evaluate(() => {
    const vis = (e) => !!e && !!e.offsetParent && getComputedStyle(e).display !== 'none';
    const bar = document.getElementById('mobileBar'), row = document.getElementById('quickRow');
    const btn = (k) => row.querySelector(`[data-key="${k}"]`);
    return {
      top: [...bar.children].filter(vis).map((b) => b.id), barH: Math.round(bar.getBoundingClientRect().height),
      row: vis(row) && !row.classList.contains('folded'), first: [...row.children].filter(vis)[0]?.id || '', last: [...row.children].filter(vis).at(-1)?.id || '',
      find: document.getElementById('mFind').textContent, inRow: ['mFiles', 'mFind', 'mNotes', 'mMore'].every((id) => document.getElementById(id).parentElement === row),
      prev: { off: btn('prevTab').disabled, n: btn('prevTab').querySelector('.n').textContent }, next: { off: btn('nextTab').disabled, n: btn('nextTab').querySelector('.n').textContent },
      swipe: [vis(document.querySelector('#mHead .swipeL')), vis(document.querySelector('#mHead .swipeR'))],
      quickBtn: vis(document.getElementById('bareQuick')), arrowsShown: vis(btn('prevTab')) || vis(btn('nextTab')),
      order: [...row.children].map((b) => b.id || b.dataset.key).filter((k) => ['mFiles', 'mFind', 'music', 'themes', 'apps', 'mNotes', 'mMore', 'closeTab', 'settings'].includes(k)),
      want: ['mFiles', 'mFind', 'music', 'themes', 'apps', 'mNotes', 'mMore', 'closeTab', 'settings'],
    };
  });
  try {
    await start();
    await p.evaluate(() => navigator.serviceWorker.ready);
    if (!(await p.evaluate(() => !!navigator.serviceWorker.controller))) await start();
    await p.click('#settingsBtn').catch(() => {});
    await settle(300);
    const keep = p.locator('button', { hasText: 'keep all documents' });
    if (await keep.count()) await keep.first().evaluate((x) => x.click());
    await until(() => { const line = [...document.querySelectorAll('#settings .sub')].find((d) => d.textContent.includes(' documents copied')); const m = line && /(\d+) of (\d+)/.exec(line.textContent); return m && m[1] === m[2]; }, null, 60000).catch(() => {});
    await settle(800);
    // Writings docks below the reader, including the navigation and note box.
    await start('app:writings');
    await p.locator('#wrSheet iframe.hubApp[data-app="writings"]').waitFor();
    if (await p.locator('body.wrFull').count()) await p.tap('#wrSheet .wrSize');
    const aboveSheet = await until(() => {
      const bar = document.getElementById('mobileBar').getBoundingClientRect();
      const sheet = document.getElementById('wrSheet').getBoundingClientRect();
      return document.body.classList.contains('wrDock') && bar.height > 0 && bar.top >= 0 && bar.bottom <= sheet.top;
    }, null, 10000).then(() => true, () => false);
    check(aboveSheet, 'the navigation bar stays at the foot of the reader above docked Writings');
    await stopHub();
    await start('kept/reading.md');
    await until(() => document.querySelectorAll('#panes .pane.active article p').length >= 2, null, 20000);
    await settle(600);
    const one = await look();
    if (shots) await p.screenshot({ path: join(shots, 'qbar-one.png') });
    check(one.top.join() === 'mBack,mHead' && one.barH <= 44 && one.row && one.first === 'mFiles' && one.order.join() === one.want.join() && one.find === 'find' && one.inRow && !one.quickBtn,
      `the navigation bar holds back and the page's name, lower; the row is out on a document, in the order asked: the list's button, "find" in letters, music, look, apps, notes, ⋯, ×, the gear (${JSON.stringify(one)})`);
    // A note being written: the row makes way, so its top bar buttons go back up meanwhile, and down again after.
    await p.tap('#input');
    await settle(400);
    const busy = await look();
    await p.evaluate(() => document.getElementById('input').blur());
    await settle(600);
    const idle = await look();
    check(busy.top.includes('mFiles') && busy.top.includes('mMore') && !busy.inRow && idle.inRow && idle.row, `while a note is written the list's button and ⋯ are in the navigation bar (${busy.top.join(', ')}), back in the row after (${idle.inRow})`);
    // Two tabs: the apps' Music.
    await p.tap('#quickRow [data-key="apps"]');
    await until(() => document.querySelector('#gate:not([hidden]) .appCard'));
    await p.evaluate(() => { const c = [...document.querySelectorAll('#gate .appCard')].find((x) => /^Music$/.test(x.querySelector('.pickName')?.textContent || '')) || document.querySelector('#gate .appCard'); c.click(); });
    await until(() => document.querySelectorAll('#panes .pane.active .tab').length >= 2, null, 10000).catch(() => {});
    await p.evaluate(() => document.querySelector('#panes .pane.active .tab[title="kept/reading.md"]')?.click());
    await settle(800);
    const first = await look();
    const tabLines = () => p.evaluate(() => [...document.querySelectorAll('#itemMenu:not([hidden]) button')].slice(0, 2).map((b) => ({ t: b.childNodes[0].textContent, off: b.disabled })));
    await p.tap('#mMore');
    await until(() => !document.getElementById('itemMenu').hidden, null, 5000);
    const m1 = await tabLines();
    check(first.swipe.join() === 'false,true' && !first.arrowsShown && m1.length === 2 && m1[0].off && m1[0].t === '‹ Tab before' && !m1[1].off && m1[1].t === 'Next tab › · 1',
      `on the first of two tabs, ‹ › are not in the row but ⋯'s first lines: "Tab before" greyed, "Next tab" says 1; a faint › beside the name (${JSON.stringify({ m1, swipe: first.swipe, arrows: first.arrowsShown })})`);
    // The other tabs are one line, not a line each (28 November 2026, asked; REVIEW.md 223).
    const all1 = await p.evaluate(() => [...document.querySelectorAll('#itemMenu button')].map((b) => b.textContent));
    check(!all1.some((t) => /^Tab: /.test(t)) && all1.filter((t) => /^Other tabs · 1…$/.test(t)).length === 1, `⋯ has one "Other tabs · 1…" line and no line for each tab (${all1.join(' · ')})`);
    await p.evaluate(() => [...document.querySelectorAll('#itemMenu button')].find((b) => b.textContent.startsWith('Next tab')).click());
    await until(() => !document.getElementById('itemMenu').hidden, null, 5000).catch(() => {});
    await settle(800);
    const second = await look(), m2 = await tabLines(), at2 = await p.evaluate(() => document.querySelector('#panes .pane.active .tab.active')?.title || '');
    check(second.row && at2 !== 'kept/reading.md' && m2.length === 2 && !m2[0].off && m2[0].t === '‹ Tab before · 1' && m2[1].off && second.swipe.join() === 'true,false',
      `"Next tab" goes on and ⋯'s menu is open again for going back at once: now "Tab before" says 1 and "Next tab" is greyed (${JSON.stringify({ at2, m2, row: second.row, swipe: second.swipe })})`);
    await p.evaluate(() => [...document.querySelectorAll('#itemMenu button')].find((b) => b.textContent.startsWith('‹ Tab before'))?.click());
    await settle(500);
    await p.keyboard.press('Escape');
    await settle(800);
    // "Other tabs…" opens a menu of them, and one pressed is the tab in front; and back the same way.
    const viaOthers = async () => {
      await p.tap('#mMore');
      await until(() => !document.getElementById('itemMenu').hidden, null, 5000);
      await p.evaluate(() => [...document.querySelectorAll('#itemMenu button')].find((b) => b.textContent.startsWith('Other tabs'))?.click());
      await settle(300);
      const lines = await p.evaluate(() => [...document.querySelectorAll('#itemMenu:not([hidden]) button')].map((b) => b.textContent));
      await p.evaluate(() => document.querySelector('#itemMenu:not([hidden]) button')?.click());
      await settle(800);
      return { lines, at: await p.evaluate(() => document.querySelector('#panes .pane.active .tab.active')?.title || '') };
    };
    const went = await viaOthers(), back = await viaOthers();
    check(went.lines.length === 1 && went.at !== 'kept/reading.md' && back.lines.length === 1 && back.at === 'kept/reading.md', `"Other tabs…" lists the one other tab and goes to it, and back (${JSON.stringify({ went, back })})`);
    // Find in the page: under the top bar, faint until something is typed.
    await p.tap('#mFind');
    await until(() => { const f = document.querySelector('.mg-find'); return f && !f.hidden; }, null, 8000);
    await settle(300);
    const empty = await p.evaluate(() => { const f = document.querySelector('.mg-find'), r = f.getBoundingClientRect(); return { v: document.documentElement.style.getPropertyValue('--mg-find-top'), cs: getComputedStyle(f).top, n: document.querySelectorAll('.mg-find').length, cls: f.className, top: Math.round(r.top), bar: Math.round(document.getElementById('bareBar').getBoundingClientRect().bottom), o: +getComputedStyle(f).opacity }; });
    await p.keyboard.type('Paragraph 3');
    await settle(400);
    const typed = await p.evaluate(() => +getComputedStyle(document.querySelector('.mg-find')).opacity);
    if (shots) await p.screenshot({ path: join(shots, 'qbar-find.png') });
    check(empty.top >= empty.bar && empty.o < 1 && typed === 1, `find in the page lies under what is at the top (the toggle and ⚡: the bar is at the foot) (${JSON.stringify(empty)}), faint while empty (${empty.o}), clear once typed in (${typed})`);
    await p.keyboard.press('Escape');
    // The setting off: the top bar as it was.
    await p.evaluate(() => document.getElementById('qbarToggle').click());
    await settle(300);
    const off = await look();
    check(off.top.includes('mFiles') && off.top.includes('mNotes') && off.top.includes('mMore') && !off.inRow, `"quick buttons below" off: the list's button, the notes and ⋯ are in the navigation bar again (${off.top.join(', ')})`);
  } catch (e) { check(false, 'qbar: ' + e.message.split('\n')[0] + ' ' + (e.stack.match(/offline\.mjs:\d+/g) || []).slice(-2).join(' ')); }
  await ctx.close();
  if (server.exitCode === null && server.signalCode === null) await stopHub();
}

// Moving a tab by the side named, and what is on the device (part "movekeys", 5 December 2026, asked: "shortcuts to
// move the focused tab to the other side, maybe cmd shift < or >, also a shortcut to pull up whats on the device"): on
// a computer with the server's process stopped, over what this device kept. Ctrl+Shift+> (⌘⇧> on a Mac) moves the tab
// in front to the right pane, opening it; pressed again it says the tab is there and moves nothing; Ctrl+Shift+< brings
// it back; Ctrl+, and Ctrl+. are still the settings and the page's full screen; Ctrl+9 opens "On this device" with the
// kept copies listed, and again closes it; "?" lists all three.
async function moveKeysOff(name) {
  label = name;
  rmSync(join(work, 'state'), { recursive: true, force: true });
  writeFileSync(join(ws, 'kept', 'move-one.md'), '# Move one\n\nThe document moved from side to side.\n');
  await startHub();
  const ctx = await browser.newContext({ viewport: { width: 1300, height: 860 }, deviceScaleFactor: 2, serviceWorkers: 'allow' });
  ctx.setDefaultTimeout(15000);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  const until = (fn, arg, timeout = 15000) => p.waitForFunction(fn, arg, { timeout });
  const start = async (doc) => { await p.goto(base + (doc ? '/?doc=' + encodeURIComponent(doc) : '/')); await until(() => document.querySelector('#tree .file, #tree summary, #seek'), null, 20000); };
  const shot = async (file) => { if (shots) await p.screenshot({ path: join(shots, file) }); };
  const settle = (ms = 400) => p.waitForTimeout(ms);
  const where = () => p.evaluate(() => { const ps = [...document.querySelectorAll('section.pane')]; return { panes: ps.length, active: ps.findIndex((x) => x.classList.contains('active')), tabs: ps.map((x) => [...x.querySelectorAll('.tab')].map((t) => (t.title || t.textContent).split('/').pop())) }; });
  const has = (w, i) => (w.tabs[i] || []).some((t) => /move-one/.test(t));
  try {
    await start();
    await p.evaluate(() => navigator.serviceWorker.ready);
    if (!(await p.evaluate(() => !!navigator.serviceWorker.controller))) await start();
    await start('kept/move-one.md');
    await until(() => document.querySelector('#panes .pane.active article h1'), null, 20000);
    await p.evaluate(() => { for (const b of document.querySelectorAll('.tab .keepB')) if (b.getAttribute('aria-pressed') !== 'true') b.click(); });
    await settle(1500);
    await stopHub();

    await start('kept/move-one.md');
    await until(() => document.querySelector('#panes .pane.active article h1'), null, 20000);
    await p.evaluate(() => document.activeElement?.blur());
    await p.keyboard.press('Control+Shift+Comma');
    await settle(300);
    let w = await where();
    check(w.panes === 1 && has(w, 0) && /in the main pane already/.test(await p.evaluate(() => document.body.innerText)), `Ctrl+Shift+< in the main pane says it is there already and moves nothing (${JSON.stringify(w)})`);
    await p.keyboard.press('Control+Shift+Period');
    await until(() => document.querySelectorAll('section.pane').length === 2, null, 10000);
    await settle(600);
    w = await where();
    check(w.active === 1 && has(w, 1) && !has(w, 0) && w.tabs[0].length >= 1, `Ctrl+Shift+> moves the tab in front to a pane on the right, in focus there, the main pane left with a page (${JSON.stringify(w)})`);
    check(await p.evaluate(() => !!document.querySelector('section.pane.active article h1')), '  and it is drawn there with the hub stopped');
    const tip = await p.evaluate(() => document.querySelector('section.pane.active .split.toMain')?.title || '');
    check(/Ctrl\+Shift\+</.test(tip), `  "← main" names its key (${tip})`);
    await shot('move-keys-right-desktop.png');
    await p.keyboard.press('Control+Shift+Period');
    await settle(300);
    w = await where();
    check(w.panes === 2 && has(w, 1) && /on the right already/.test(await p.evaluate(() => document.body.innerText)), `pressed again on the right, it says so and nothing moves (${JSON.stringify(w)})`);
    await p.keyboard.press('Control+Shift+Comma');
    await until(() => document.querySelectorAll('section.pane').length === 1, null, 10000);
    await settle(600);
    w = await where();
    check(w.panes === 1 && has(w, 0), `Ctrl+Shift+< brings it back to the main pane; its last tab gone, the right pane shuts (${JSON.stringify(w)})`);
    // The main pane's only tab sent right: it joins the tabs there and the two sides are one pane, as "to the right →" does.
    await p.keyboard.press('Control+Shift+Period');
    await until(() => document.querySelectorAll('section.pane').length === 2, null, 10000);
    await settle(600);
    await p.keyboard.press('Alt+Shift+ArrowLeft');
    await settle(200);
    await p.keyboard.press('Control+Shift+Period');
    await settle(800);
    w = await where();
    check(w.panes === 1 && w.tabs[0].length === 2, `the main pane's only tab sent right joins the tab there, one pane left, as the bar's button does (${JSON.stringify(w)})`);
    // The unshifted keys are what they were.
    await p.keyboard.press('Control+Comma');
    await settle(300);
    check(await p.evaluate(() => { const s = document.getElementById('settings'); return !!s && !s.hidden && s.getBoundingClientRect().height > 0; }), 'Ctrl+, is still the settings');
    await p.keyboard.press('Control+Comma');
    await settle(200);
    await p.keyboard.press('Control+Period');
    await settle(300);
    check(await p.evaluate(() => document.body.classList.contains('bare')), 'Ctrl+. is still the page\'s full screen');
    await p.keyboard.press('Control+Period');
    await settle(300);
    // What is on the device.
    await p.evaluate(() => document.activeElement?.blur());
    await p.keyboard.press('Control+9');
    await until(() => document.querySelector('#gate h2')?.textContent === 'On this device', null, 10000);
    await until(() => /move-one/.test(document.getElementById('gate').innerText) || document.querySelector('#gate details.keptFolder'), null, 15000);
    const kept = await p.evaluate(() => { for (const d of document.querySelectorAll('#gate details')) d.open = true; return document.getElementById('gate').innerText; });
    check(/move-one/.test(kept), `Ctrl+9 opens "On this device", the kept copy listed, with the hub stopped (${kept.slice(0, 200).replace(/\n/g, ' | ')})`);
    await shot('on-this-device-key-desktop.png');
    await p.keyboard.press('Control+9');
    await settle(300);
    check(await p.evaluate(() => document.getElementById('gate').hidden), 'Ctrl+9 again puts it away');
    await p.keyboard.press('Alt+9');
    await until(() => document.querySelector('#gate h2')?.textContent === 'On this device', null, 10000);
    check(true, 'Alt+9 opens it too');
    await p.keyboard.press('Escape');
    await settle(300);
    await p.evaluate(() => document.activeElement?.blur());
    await p.keyboard.press('?');
    await until(() => document.querySelector('.keysCard'));
    const list = await p.evaluate(() => document.querySelector('.keysCard').innerText);
    check(/Ctrl\+Shift\+>/.test(list) && /Ctrl\+Shift\+</.test(list) && /Ctrl\+9/.test(list) && /On this device/.test(list), '"?" lists Ctrl+Shift+>, Ctrl+Shift+< and Ctrl+9');
    await p.evaluate(() => [...document.querySelectorAll('.keysCard td')].find((x) => /right pane \(opens/.test(x.textContent))?.scrollIntoView({ block: 'center' }));
    await shot('move-keys-list-desktop.png');
  } catch (e) { check(false, 'movekeys: ' + e.message.split('\n')[0] + ' ' + (e.stack.match(/offline\.mjs:\d+/g) || []).slice(-2).join(' ')); }
  await ctx.close();
  if (server.exitCode === null && server.signalCode === null) await stopHub();
}

// HUB_TEST_ONLY=scanned,edited (names below, by commas) runs only those.
// Keyboard shortcuts (part "keys", 22 November 2026): on a computer, with the server's process stopped, over what this
// device kept: the flyout's keys (its letters shown; → then Enter highlights in the next colour; A highlights and
// opens the note box), ⌘O (Ctrl+O here) the list, the two modes, the settings, the notes, ⌘+, the themes tried and put
// back, Music, ⌘3's tag box, the apps as cards opening a new tab in the main pane, stepping through the tabs, moving a
// tab to the right and closing the right pane from its bar, a PDF read with the bars away, and the list of keys.
// Back (24 November 2026, asked: "a keyboard shortcut for going back to the previous page the tab was on ctrl <- arrow",
// and "When clicking to a linked document from writings theres no back button … there should always be that"): with the
// hub stopped, a document opened from a piece of Writings (its `source` message) on a phone opens full screen with a ‹
// over the page that goes back to the piece; on a computer Ctrl+← and Alt+← go back, and in a box of text Ctrl+← is the box's.
async function backOff(name, userAgent) {
  label = name;
  rmSync(join(work, 'state'), { recursive: true, force: true });
  writeFileSync(join(ws, 'kept', 'reading.md'), '# Reading back\n\nA paragraph to read, opened from a piece of Writings.\n');
  await startHub();
  const phoneCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'allow', fullScreen: true, ...(userAgent ? { userAgent } : {}) });
  phoneCtx.setDefaultTimeout(15000);
  const p = await phoneCtx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  const until = (pg, fn, arg, timeout = 15000) => pg.waitForFunction(fn, arg, { timeout });
  const start = async (pg, doc) => { await pg.goto(base + (doc ? '/?doc=' + encodeURIComponent(doc) : '/')); await until(pg, () => document.querySelector('#tree .file, #tree summary, #seek'), null, 20000); };
  const frameOf = async (pg) => { await until(pg, () => document.querySelector('.pane.active iframe.hubApp[data-app="writings"]'), null, 20000); const f = await (await pg.$('.pane.active iframe.hubApp[data-app="writings"]')).contentFrame(); await f.waitForFunction(() => document.getElementById('status').textContent.length > 0 && typeof Weave === 'object', null, { timeout: 15000 }); return f; };
  const active = (pg) => pg.evaluate(() => document.querySelector('#panes .pane.active .tab.active')?.title || '');
  try {
    await start(p);
    await until(p, () => navigator.serviceWorker.controller || navigator.serviceWorker.ready.then(() => true), null, 20000).catch(() => {});
    if (!(await p.evaluate(() => !!navigator.serviceWorker.controller))) await start(p);
    await start(p, 'kept/reading.md');   // read once with the hub there, so the copy the reader keeps of it is fresh
    await until(p, () => document.querySelector('#panes .pane.active article h1'), null, 20000);
    await p.evaluate(async () => { for (const b of document.querySelectorAll('.tab .keepB')) if (b.getAttribute('aria-pressed') !== 'true') b.click(); });
    await p.waitForTimeout(1500);
    await start(p, 'app:writings');
    await frameOf(p);
    await p.waitForTimeout(1500);
    await stopHub();

    await start(p, 'app:writings');
    const f = await frameOf(p);
    await f.evaluate(() => parent.postMessage({ w: 'source', emb: { path: 'kept/reading.md' }, id: 9001, t: hubToken }, '*'));
    await until(p, () => document.querySelector('#panes .pane.active .tab.active')?.title === 'kept/reading.md' && document.querySelector('#panes .pane.active article h1'), null, 20000);
    await p.waitForTimeout(400);
    const seen = await p.evaluate(() => { const b = document.getElementById('bareBack'), r = b?.getBoundingClientRect(); return { bare: document.body.classList.contains('bare'), shown: !!r && r.width > 0 && getComputedStyle(b).display !== 'none', on: !!b && !b.disabled, title: b?.title || '' }; });
    check(seen.bare && seen.shown && seen.on && /Writings/.test(seen.title), `with the hub stopped, a document opened from a piece of Writings opens full screen with ‹ over the page (${JSON.stringify(seen)})`);
    if (shots) await p.screenshot({ path: join(shots, 'back-from-writings-server-off-phone.png') });
    await p.click('#bareBack');
    await until(p, () => document.querySelector('#panes .pane.active .tab.active')?.title === 'app:writings', null, 10000).catch(() => {});
    check((await active(p)) === 'app:writings', `‹ goes back to the piece (${await active(p)})`);
    await phoneCtx.close();
    if (userAgent) return;   // the keys are a computer's: once

    // A computer: Ctrl+← and Alt+← go back; in a box of text, Ctrl+← is the box's. The front page is gone to by the
    // hub's name over the list (#hubHome), and back returns to the reading.
    const ctx = await browser.newContext({ viewport: { width: 1300, height: 860 }, serviceWorkers: 'allow' });
    ctx.setDefaultTimeout(15000);
    const c = await ctx.newPage();
    c.on('pageerror', (e) => errors.push(e.message));
    await startHub();
    await start(c);
    await until(c, () => navigator.serviceWorker.ready.then(() => true), null, 20000).catch(() => {});
    const R = 'kept/reading.md', isAt = (pg, path) => until(pg, (x) => document.querySelector('#panes .pane.active .tab.active')?.title === x, path, 8000).catch(() => {});
    await start(c, R);
    await until(c, () => document.querySelector('#panes .pane.active article h1'), null, 20000);
    await c.evaluate(async () => { for (const b of document.querySelectorAll('.tab .keepB')) if (b.getAttribute('aria-pressed') !== 'true') b.click(); });
    await c.waitForTimeout(1200);
    await stopHub();
    await start(c, R);
    await until(c, () => document.querySelector('#panes .pane.active article h1'), null, 20000);
    const home = async () => { await c.evaluate(() => document.getElementById('hubHome')?.click()); await until(c, (x) => { const t = document.querySelector('#panes .pane.active .tab.active')?.title; return t && t !== x; }, R, 8000).catch(() => {}); return active(c); };
    const away = await home();
    await c.mouse.click(700, 500);
    await c.keyboard.press('Control+ArrowLeft');
    await isAt(c, R);
    check(away !== R && (await active(c)) === R, `with the hub stopped, Ctrl+← goes back to the page the tab was on (${R} → ${away} → ${await active(c)})`);
    await home();
    await c.mouse.click(700, 500);
    await c.keyboard.press('Alt+ArrowLeft');
    await isAt(c, R);
    check((await active(c)) === R, `Alt+← too (${await active(c)})`);
    await c.fill('#input', 'two words');
    await c.focus('#input');
    await c.keyboard.press('End');
    await c.keyboard.press('Control+ArrowLeft');
    await c.waitForTimeout(400);
    const box = await c.evaluate(() => ({ at: document.getElementById('input').selectionStart, tab: document.querySelector('#panes .pane.active .tab.active')?.title }));
    check(box.tab === R && box.at === 4, `in the note box Ctrl+← moves by a word and the tab stays (${JSON.stringify(box)})`);
    const tip = await c.evaluate(() => document.querySelector('#panes .pane.active .tabs > button.back')?.title || '');
    check(/Ctrl\+←/.test(tip), `the tab bar's ‹ names its key (${tip})`);
    await ctx.close();
  } finally {
    await stopHub();
  }
}

// The pane in focus (28 November 2026, asked; app.js, "The pane in focus"): with the hub stopped, two panes on a
// computer; ⌥⇧← and ⌥⇧→ (Alt+Shift here) move the focus and the keyboard, with the ring; code focusing something in
// the other pane moves nothing, a Tab into it does; a press inside a page drawn in a frame does; the keys of a pane act
// on the one in focus; "?" lists the keys by where they act.
async function focusOff(name) {
  label = name;
  rmSync(join(work, 'state'), { recursive: true, force: true });
  writeFileSync(join(ws, 'kept', 'focus-one.md'), '# Focus one\n\nThe first document, read in the main pane.\n');
  writeFileSync(join(ws, 'kept', 'focus-page.html'), '<!doctype html><title>Focus page</title><body style="min-height:600px"><h1>A page in a frame</h1><p>Pressed here, its pane is in focus.</p></body>');
  await startHub();
  const ctx = await browser.newContext({ viewport: { width: 1300, height: 860 }, deviceScaleFactor: 2, serviceWorkers: 'allow' });
  ctx.setDefaultTimeout(15000);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  const until = (fn, arg, timeout = 15000) => p.waitForFunction(fn, arg, { timeout });
  const start = async (doc) => { await p.goto(base + (doc ? '/?doc=' + encodeURIComponent(doc) : '/')); await until(() => document.querySelector('#tree .file, #tree summary, #seek'), null, 20000); };
  const shot = async (file) => { if (shots) await p.screenshot({ path: join(shots, file) }); };
  const settle = (ms = 400) => p.waitForTimeout(ms);
  const active = () => p.evaluate(() => [...document.querySelectorAll('section.pane')].findIndex((x) => x.classList.contains('active')));
  const tabsOf = (i) => p.evaluate((i) => [...document.querySelectorAll('section.pane')][i]?.querySelectorAll('.tab').length || 0, i);
  try {
    await start();
    await p.evaluate(() => navigator.serviceWorker.ready);
    if (!(await p.evaluate(() => !!navigator.serviceWorker.controller))) await start();
    await p.click('#settingsBtn').catch(() => {});
    const keep = p.locator('button', { hasText: 'keep all documents' });
    if (await keep.count()) await keep.first().evaluate((x) => x.click());
    await settle(200);
    await until(() => { const line = [...document.querySelectorAll('#settings .sub')].find((d) => d.textContent.includes(' documents copied')); const m = line && /(\d+) of (\d+)/.exec(line.textContent); return m && m[1] === m[2]; }, null, 60000);
    await settle(1000);
    await stopHub();

    await start('kept/focus-page.html');
    await until(() => document.querySelector('#panes .pane.active iframe'), null, 20000);
    await settle(600);
    await p.evaluate(() => document.activeElement?.blur());
    await p.keyboard.press('Alt+Shift+ArrowRight');
    await settle(300);
    check(await p.evaluate(() => document.querySelectorAll('section.pane').length) === 1 && /Only the main pane is open/.test(await p.evaluate(() => document.body.innerText)), 'with one pane, Alt+Shift+→ says only the main pane is open');
    await p.keyboard.press('Alt+Backslash');   // the page to the right: the front page stays on the left
    await until(() => document.querySelectorAll('section.pane').length === 2, null, 10000);
    await settle(600);
    check(await active() === 1, `the tab moved to the right is in focus there (${await active()})`);
    await p.keyboard.press('Alt+Shift+ArrowLeft');
    await settle(100);
    const left = await p.evaluate(() => { const ps = [...document.querySelectorAll('section.pane')]; return { active: ps.findIndex((x) => x.classList.contains('active')), flash: ps[0].classList.contains('flash'), keys: ps[0].contains(document.activeElement), muted: getComputedStyle(ps[1].querySelector('.tab.active')).color !== getComputedStyle(ps[0].querySelector('.tab.active')).color }; });
    check(left.active === 0 && left.flash && left.keys, `Alt+Shift+← puts the main pane in focus, the keyboard in it, the ring round it (${JSON.stringify(left)})`);
    check(left.muted, '  the right pane\'s tab is drawn muted while the main pane is in focus');
    await shot('pane-focus-ring-desktop.png');
    await settle(900);
    check(await p.evaluate(() => !document.querySelector('section.pane.flash')), '  the ring is gone after a moment');
    // Code focusing something in the other pane is no press: the focus stays.
    await p.evaluate(() => { const b = document.querySelectorAll('section.pane')[1].querySelector('.body'); b.tabIndex = -1; b.focus(); });
    await settle(100);
    check(await active() === 0, `something in the right pane focused by code moves nothing (${await active()})`);
    // A Tab into it does (the keyboard going there).
    await p.evaluate(() => { document.activeElement?.blur(); dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', code: 'Tab', bubbles: true })); const b = document.querySelectorAll('section.pane')[1].querySelector('.tab'); b.tabIndex = 0; b.focus(); });
    await settle(100);
    check(await active() === 1, `a Tab into the right pane puts it in focus (${await active()})`);
    await p.keyboard.press('Alt+Shift+ArrowLeft');
    await settle(100);
    // A press inside the page in the right pane's frame.
    const box = await p.evaluate(() => { const f = document.querySelectorAll('section.pane')[1].querySelector('iframe'); const r = f?.getBoundingClientRect(); return r ? { x: r.left + r.width / 2, y: r.top + 120 } : null; });
    if (box) { await p.mouse.click(box.x, box.y); await settle(200); }
    check(!!box && await active() === 1, `a press inside the page in the right pane's frame puts that pane in focus (${await active()})`);
    // With the bars away, a line along the top of the pane in focus.
    await p.keyboard.press('Alt+Shift+ArrowLeft');
    await p.keyboard.press('Control+Period');
    await settle(400);
    const bare = await p.evaluate(() => { const ps = [...document.querySelectorAll('section.pane')]; return document.body.classList.contains('bare') ? ps.map((x) => getComputedStyle(x).borderTopColor) : null; });
    check(!!bare && bare.length === 2 && bare[0] !== bare[1], `with the bars away, the pane in focus has its own line along its top (${JSON.stringify(bare)})`);
    if (bare) { await shot('pane-focus-bare-desktop.png'); await p.keyboard.press('Control+Period'); await settle(300); }
    // "?" lists them by where they act.
    await p.evaluate(() => document.activeElement?.blur());
    await p.keyboard.press('?');
    await until(() => document.querySelector('.keysCard'));
    const groups = await p.evaluate(() => ({ labels: [...document.querySelectorAll('.keysCard > .label')].map((x) => x.textContent), now: document.querySelector('.keysCard .keyFocusNow')?.textContent || '' }));
    check(groups.labels.some((l) => /Which pane is in focus/.test(l)) && groups.labels.some((l) => /On the pane in focus/.test(l)) && groups.labels.some((l) => /Anywhere/.test(l)) && /main pane/.test(groups.now), `"?" lists the keys by where they act, and which pane is in focus now (${groups.labels.join(' | ')}; ${groups.now})`);
    await shot('pane-focus-keys-desktop.png');
    await p.keyboard.press('Escape');
    await settle(300);
    // The keys of a pane act on the one in focus: Alt+W with the main pane in focus closes the main pane's tab.
    await p.keyboard.press('Alt+Shift+ArrowLeft');
    await settle(100);
    const rightBefore = await tabsOf(1);
    await p.keyboard.press('Alt+w');
    await settle(600);
    const after = await p.evaluate(() => ({ panes: document.querySelectorAll('section.pane').length, left: [...document.querySelectorAll('section.pane')][0]?.querySelector('.tab.active')?.title || '' }));
    check(rightBefore === 1 && after.panes === 1 && /focus-page/.test(after.left), `Alt+W with the main pane in focus closes the main pane's only tab, the right pane's page left (it is the one pane now: ${JSON.stringify(after)})`);
  } catch (e) { check(false, 'focus: ' + e.message.split('\n')[0] + ' ' + (e.stack.match(/offline\.mjs:\d+/g) || []).slice(-2).join(' ')); }
  await ctx.close();
  if (server.exitCode === null && server.signalCode === null) await stopHub();
}
async function keysOff(name) {
  label = name;
  rmSync(join(work, 'state'), { recursive: true, force: true });
  writeFileSync(join(ws, 'kept', 'reading.md'), '# Reading with keys\n\nThe first paragraph has enough words in it to be selected for a highlight here.\n\nThe second paragraph also has enough words in it to be selected for a note.\n');
  mkdirSync(join(ws, 'inbox'), { recursive: true });
  writeFileSync(join(ws, 'inbox', 'dropped in.md'), '# Dropped in\n\nSomething added, waiting in the inbox.\n');
  await startHub();
  const ctx = await browser.newContext({ viewport: { width: 1300, height: 860 }, deviceScaleFactor: 2, serviceWorkers: 'allow' });
  ctx.setDefaultTimeout(15000);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  const until = (fn, arg, timeout = 15000) => p.waitForFunction(fn, arg, { timeout });
  const start = async (doc) => { await p.goto(base + (doc ? '/?doc=' + encodeURIComponent(doc) : '/')); await until(() => document.querySelector('#tree .file, #tree summary, #seek'), null, 20000); };
  const shot = async (file, clip) => { if (shots) await p.screenshot({ path: join(shots, file), ...(clip ? { clip } : {}) }); };
  const settle = (ms = 400) => p.waitForTimeout(ms);
  const select = (nth) => p.evaluate((nth) => {
    const para = [...document.querySelectorAll('#panes .pane.active article p')][nth], t0 = para.firstChild, r = document.createRange();
    r.setStart(t0, 4); r.setEnd(t0, 30);
    getSelection().removeAllRanges(); getSelection().addRange(r);
    document.dispatchEvent(new Event('selectionchange'));
    para.closest('article').dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
    return r.toString();
  }, nth);
  const flyout = () => until(() => !document.getElementById('flyout').hidden && document.querySelector('#flyout .mg-fl-sw'));
  const marks = () => p.evaluate(() => document.querySelectorAll('#panes .pane.active article mark').length);
  const panes = () => p.evaluate(() => document.querySelectorAll('section.pane').length);   // the right one is in #rightDoc
  const front = () => p.evaluate(() => document.querySelector('#panes .pane.active .tab.active')?.title || '');
  try {
    await start();
    await p.evaluate(() => navigator.serviceWorker.ready);
    if (!(await p.evaluate(() => !!navigator.serviceWorker.controller))) await start();
    await p.click('#settingsBtn').catch(() => {});
    const keep = p.locator('button', { hasText: 'keep all documents' });
    if (await keep.count()) await keep.first().evaluate((x) => x.click());
    await settle(200);
    await until(() => { const line = [...document.querySelectorAll('#settings .sub')].find((d) => d.textContent.includes(' documents copied')); const m = line && /(\d+) of (\d+)/.exec(line.textContent); return m && m[1] === m[2]; }, null, 60000);
    await settle(1000);
    await start('app:writings');   // an app is kept the first time it is opened (sw.js)
    await until(() => document.querySelector('#panes .pane.active iframe.hubApp'), null, 20000);
    await settle(2500);
    await stopHub();

    // The flyout's keys.
    await start('kept/reading.md');
    await until(() => document.querySelectorAll('#panes .pane.active article p').length >= 2, null, 20000);
    await select(0);
    await flyout();
    await settle(200);
    const letters = await p.evaluate(() => [...document.querySelectorAll('#flyout [data-key]')].map((b) => b.dataset.key).join(''));
    check(letters.includes('↵') && letters.includes('A') && letters.includes('→'), `with the hub stopped, the flyout shows its keys over its buttons (${letters})`);
    const box = await p.evaluate(() => { const r = document.getElementById('flyout').getBoundingClientRect(); return { x: Math.max(0, r.left - 60), y: Math.max(0, r.top - 70), width: Math.min(innerWidth, r.width + 120), height: r.height + 140 }; });
    await shot('flyout-keys-desktop.png', box);
    const before = await marks();
    await p.keyboard.press('ArrowRight');
    const ringed = await p.evaluate(() => [...document.querySelectorAll('#flyout .mg-fl-sw')].findIndex((b) => b.classList.contains('mg-fl-kbd')));
    check(ringed === 1, `→ rings the next colour (${ringed})`);
    const second = await p.evaluate(() => document.querySelectorAll('#flyout .mg-fl-sw')[1]?.title || '');
    await p.keyboard.press('Enter');
    await until((n) => document.querySelectorAll('#panes .pane.active article mark').length > n && document.getElementById('flyout').hidden, before);
    check(true, `Enter highlights the words in that colour (${second}), the flyout put away`);
    await select(1);
    await flyout();
    await p.keyboard.press('a');
    await until(() => document.activeElement?.id === 'input');
    check(await marks() > before + 0 && await p.evaluate(() => document.activeElement?.id === 'input'), 'A highlights the words and puts the cursor in the note box');
    await p.evaluate(() => document.activeElement.blur());

    // The panes and the modes.
    const shut = () => p.evaluate(() => document.body.classList.contains('side-closed'));
    const was = await shut();
    await p.keyboard.press('Control+o');
    check(await shut() !== was, 'Ctrl+O (⌘O on a Mac) puts the list away or brings it back');
    await p.keyboard.press('Control+o');
    await p.keyboard.press('Control+1');
    check(await p.evaluate(() => document.body.classList.contains('seek') && !document.getElementById('seek').hidden), 'Ctrl+1: Search mode, the search open');
    await p.keyboard.press('Escape');
    await p.keyboard.press('Control+o');
    check(await p.evaluate(() => !document.getElementById('seek').hidden), '  Ctrl+O there opens the search');
    await p.click('#seekNow details.seekSect[data-sect="apps"] > summary');
    await until(() => document.querySelector('#seekNow [data-sect="apps"][open] .appCard'));
    check(await p.evaluate(() => [...document.querySelectorAll('#seekNow [data-sect="apps"] .appCard .pickName')].some((b) => b.textContent === 'Writings')), '  its "Apps" panel has the apps as cards');
    await shot('search-apps-desktop.png');
    await p.click('#seekNow details.seekSect[data-sect="apps"] > summary');   // closed again, as it was
    await p.keyboard.press('Escape');
    await p.keyboard.press('Control+2');
    check(await p.evaluate(() => !document.body.classList.contains('seek')), 'Ctrl+2: the file list again');
    await p.keyboard.press('Control+Comma');
    check(await p.evaluate(() => !document.getElementById('settings').hidden), 'Ctrl+, opens the settings');
    await p.keyboard.press('Control+Comma');
    const tap = () => p.keyboard.down('Control').then(() => p.keyboard.down('Shift')).then(() => p.keyboard.up('Shift')).then(() => p.keyboard.up('Control'));
    await tap();
    check(await p.evaluate(() => document.getElementById('settings').hidden), 'away from a Mac, Ctrl and Shift tapped together do nothing to begin with (alone they switch Windows\' keyboard layout)');
    await p.keyboard.press('Shift+Slash');
    await until(() => document.querySelector('#gate:not([hidden]) .keysCard'));
    await p.evaluate(() => { const i = [...document.querySelectorAll('#gate .keySwitch')].find((l) => /tapped together/.test(l.textContent)).querySelector('input'); i.click(); i.focus(); });
    await p.keyboard.press('Shift+Slash');
    check(await p.evaluate(() => document.getElementById('gate').hidden), '  "?" closes the list with one of its switches pressed and focused (a switch is not typing)');
    await tap();
    check(await p.evaluate(() => !document.getElementById('settings').hidden), '  turned on in the list of keys ("?"), the tap opens the settings');
    await p.keyboard.press('Control+Comma');
    const notesWas = await p.evaluate(() => document.getElementById('right').classList.contains('no-notes'));
    await p.keyboard.press('Alt+n');
    check(await p.evaluate(() => document.getElementById('right').classList.contains('no-notes')) !== notesWas, 'Alt+N (Ctrl+N on a Mac) opens or closes the notes on the right');
    await p.keyboard.press('Alt+n');
    const fs = () => p.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--fs').trim());
    const fs0 = await fs();
    await p.keyboard.press('Control+Equal');
    const fs1 = await fs();
    await p.keyboard.press('Control+0');
    check(fs1 !== fs0 && (await fs()) === '18px', `Ctrl++ makes the text larger (${fs0} → ${fs1}), Ctrl+0 puts it back`);

    // The "+" menu and a voice memo (28 November 2026): Ctrl+I and Ctrl+V outside a box of text; in one they are the box's.
    { const menuUp = () => p.evaluate(() => { const m = document.getElementById('itemMenu'); return m.hidden ? '' : m.querySelector('button')?.textContent || ''; });
      const gateSays = () => p.evaluate(() => { const g = document.getElementById('gate'); return g && !g.hidden ? g.querySelector('h2')?.textContent || 'open' : ''; });
      await p.evaluate(() => document.activeElement?.blur?.());
      await p.keyboard.press('Control+i');
      await settle(200);
      const addMenu = await menuUp(), focused = await p.evaluate(() => document.activeElement?.textContent || '');
      await p.keyboard.press('Escape');
      await settle(200);
      check(/^Add files/.test(addMenu) && focused === addMenu && !(await menuUp()), `Ctrl+I opens the "+" menu, its first line in focus, with the server off; Escape puts it away (${JSON.stringify([addMenu, focused])})`);
      // The arrows through it, and the "+" glowing where it came from (30 November 2026, asked).
      await p.keyboard.press('Control+i');
      await settle(200);
      const marked = await p.evaluate(() => document.getElementById('newBtn').classList.contains('menuSrc') || document.getElementById('itemMenu').classList.contains('fromAdd'));
      await shot('add-menu-source-desktop.png');
      await p.keyboard.press('ArrowDown');
      await p.keyboard.press('ArrowDown');
      const third = await p.evaluate(() => document.activeElement?.textContent || '');
      await p.keyboard.press('ArrowUp');
      const second = await p.evaluate(() => document.activeElement?.textContent || '');
      // With Ctrl (⌘) still held from the key that opened it, as a hand does (1 December 2026: the arrows did nothing so,
      // and Ctrl+← was back).
      await p.keyboard.down('Control'); await p.keyboard.press('ArrowDown'); await p.keyboard.press('ArrowLeft'); await p.keyboard.up('Control');
      const held = await p.evaluate(() => [document.activeElement?.textContent || '', document.getElementById('itemMenu').hidden]);
      check(/^Scan/.test(held[0]) && !held[1], `  and with Ctrl still held: ↓ then ← back to the same line, the menu up, nothing else done (${JSON.stringify(held)})`);
      await p.keyboard.press('End');
      const last = await p.evaluate(() => document.activeElement?.textContent || '');
      await p.keyboard.press('ArrowDown');
      const round = await p.evaluate(() => document.activeElement?.textContent || '');
      await p.keyboard.press('Escape');
      await settle(200);
      const unmarked = await p.evaluate(() => !document.querySelector('.menuSrc') && !document.getElementById('itemMenu').classList.contains('fromAdd'));
      check(marked && /^Record/.test(third) && /^Scan/.test(second) && /^Capture/.test(last) && /^Add files/.test(round) && unmarked, `in the "+" menu ↓ ↑ End go from line to line, round at the end; the "+" is marked while it is up, and not after (${JSON.stringify([marked, third, second, last, round, unmarked])})`);
      // Ctrl+Shift+I and Ctrl+Shift+H: the Inbox's page and the front page, in the pane in focus, the hub stopped.
      await p.keyboard.press('Control+Shift+I');
      await until(() => document.querySelector('#panes .pane.active .tab.active')?.title?.startsWith('inbox/'), null, 5000).catch(() => {});
      const atInbox = await front();
      await p.keyboard.press('Control+Shift+H');
      await until(() => /FRONTPAGE/.test(document.querySelector('#panes .pane.active .tab.active')?.title || ''), null, 5000).catch(() => {});
      const atHome = await front();
      await p.keyboard.press('Alt+Shift+I');
      await until(() => document.querySelector('#panes .pane.active .tab.active')?.title?.startsWith('inbox/'), null, 5000).catch(() => {});
      const altInbox = await front();
      check(atInbox.startsWith('inbox/') && /FRONTPAGE/.test(atHome) && altInbox.startsWith('inbox/'), `Ctrl+Shift+I opens the Inbox, Ctrl+Shift+H Home, Alt+Shift+I the Inbox too, with the server off (${JSON.stringify([atInbox, atHome, altInbox])})`);
      await p.keyboard.press('Control+Shift+H');
      await settle(300);
      await p.focus('#input');
      await p.keyboard.type('some words');
      await p.keyboard.press('Control+i');
      await p.keyboard.press('Control+v');
      await settle(300);
      check(!(await menuUp()) && !(await gateSays()), `in the note box Ctrl+I and Ctrl+V are the box's: no menu, no recorder (${JSON.stringify([await menuUp(), await gateSays()])})`);
      await p.evaluate(() => { const i = document.getElementById('input'); i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true })); i.blur(); });
      await p.keyboard.press('Control+v');
      await until(() => !document.getElementById('gate').hidden, null, 5000).catch(() => {});
      const memo = await gateSays();
      check(/Voice memo/.test(memo), `Ctrl+V outside a box opens the voice memo, with the server off (${JSON.stringify(memo)})`);
      await p.evaluate(() => { const g = document.getElementById('gate'); [...g.querySelectorAll('button')].find((b) => b.textContent === 'Stop' && !b.hidden && !b.disabled)?.click(); });
      await settle(600);
      await p.evaluate(() => { const g = document.getElementById('gate'); ([...g.querySelectorAll('button')].find((b) => b.textContent === 'Discard' && !b.hidden) || g.querySelector('.card > button.x'))?.click(); });
      await settle(300);
      await p.evaluate(() => { const g = document.getElementById('gate'); [...g.querySelectorAll('button')].find((b) => b.textContent === 'Close' && b.offsetParent)?.click(); });
      await settle(300);
      const left = await p.evaluate(() => { const g = document.getElementById('gate'); return g.hidden ? '' : (g.querySelector('.card')?.innerText || '').replace(/\s+/g, ' ').slice(0, 300) + ' | ' + [...g.querySelectorAll('button')].filter((b) => b.offsetParent).map((b) => b.textContent + (b.disabled ? '(off)' : '')).join(','); });
      check(!(await gateSays()), `the recorder is put away again (${JSON.stringify(left)})`); }

    // Themes: tried and put back. Started from one that is not the first, so the list is seen to open on it.
    const theme = () => p.evaluate(() => document.documentElement.dataset.theme);
    const setTheme = (t) => p.evaluate((t) => { const s = document.getElementById('theme'); s.value = t ?? s.options[3].value; s.dispatchEvent(new Event('change')); }, t);
    const tOrig = await theme();
    await setTheme();
    const t0 = await theme();
    await p.keyboard.press('Control+8');
    await until(() => document.querySelector('#gate:not([hidden]) .lookMenu'));
    await settle(200);
    const onIt = await p.evaluate(() => { const at = document.querySelector('#gate .lookList [aria-checked="true"]'); return at === document.activeElement && at.querySelector('.pickName').textContent === document.getElementById('theme').selectedOptions[0].text; });
    check(onIt && (await theme()) === t0, `Ctrl+8 opens the look on the theme in use (${t0}), nothing changed by opening it`);
    const holds = await p.evaluate(() => { const m = document.querySelector('#gate .lookMenu'); return { heads: [...m.querySelectorAll('.lookSec h3')].map((h) => h.textContent), has: ['contrastToggle', 'softToggle', 'themeMode', 'themeFrame', 'fontToggle', 'uiFont', 'bigger', 'smaller', 'roomyToggle'].filter((id) => m.contains(document.getElementById(id))).length, sw: m.querySelectorAll('.lookSw').length, themes: document.getElementById('theme').options.length, cols: new Set([...m.querySelectorAll('.lookSec')].map((s) => Math.round(s.getBoundingClientRect().left))).size }; });
    check(holds.has === 9 && holds.sw === holds.themes && holds.heads.includes('Text') && holds.heads.includes('Panes and frame') && holds.heads.includes('Over any theme') && holds.cols >= 3, `  it holds every theme with its colours, the panes, high contrast and the rest, the typefaces and the size, in columns (${JSON.stringify(holds)})`);
    if (process.env.HUB_TEST_SHOTS) await p.screenshot({ path: `${process.env.HUB_TEST_SHOTS}/look-desktop.png` });
    const fsA = await fs();
    await p.click('#gate .lookMenu #bigger');
    check((await fs()) !== fsA, `  A+ in it makes the text larger (${fsA} → ${await fs()})`);
    await p.click('#gate .lookMenu #smaller');
    await p.focus('#gate .lookList [aria-checked="true"]');
    await p.keyboard.press('ArrowDown');
    const t1 = await theme();
    await p.keyboard.press('Shift+Slash');
    check(await p.evaluate(() => !!document.querySelector('#gate:not([hidden]) .lookMenu')), '  "?" over it does not close it (a dialog\'s keys are its own)');
    await p.keyboard.press('Escape');
    check(t1 !== t0 && (await theme()) === t0 && await p.evaluate(() => document.getElementById('gate').hidden), `Ctrl+8: the arrows try a theme (${t1}), Escape puts back ${t0}`);
    check(await p.evaluate(() => ['contrastToggle', 'themeMode', 'fontToggle', 'bigger'].every((id) => document.getElementById('sideTools').contains(document.getElementById(id)))), '  and the settings\' controls it lent are back in the settings');
    await p.keyboard.press('Control+8');
    await until(() => document.querySelector('#gate:not([hidden]) .lookMenu'));
    await settle(200);
    await p.keyboard.press('ArrowDown');
    await p.focus('#gate .card > .x');
    await p.keyboard.press('Enter');
    check((await theme()) === t0 && await p.evaluate(() => document.getElementById('gate').hidden), '  Enter on its "close" closes it, putting back the theme there was');
    await p.keyboard.press('Control+8');
    await until(() => document.querySelector('#gate:not([hidden]) .lookMenu'));
    await settle(200);
    await p.keyboard.press('ArrowDown'); await p.keyboard.press('ArrowDown');
    const t2 = await theme();
    await p.keyboard.press('Enter');
    const stays = await p.evaluate(() => !document.getElementById('gate').hidden);
    await p.keyboard.press('Escape');
    check(stays && (await theme()) === t2 && await p.evaluate((t) => localStorage.getItem('theme')?.includes(t), t2), `  and Enter keeps one (${t2}), the look staying open; Escape then leaves it`);
    await p.setViewportSize({ width: 390, height: 844 });
    await settle(300);
    await p.keyboard.press('Control+8');
    await until(() => document.querySelector('#gate:not([hidden]) .lookMenu'));
    await settle(300);
    const sheet = await p.evaluate(() => { const c = document.querySelector('#gate .lookMenu'), r = c.getBoundingClientRect(); return { cols: new Set([...c.querySelectorAll('.lookSec')].map((s) => Math.round(s.getBoundingClientRect().left))).size, foot: Math.round(innerHeight - r.bottom), wide: Math.round(r.width), scrolls: c.scrollHeight > c.clientHeight, over: document.documentElement.scrollWidth > innerWidth }; });
    if (process.env.HUB_TEST_SHOTS) await p.screenshot({ path: `${process.env.HUB_TEST_SHOTS}/look-phone.png` });
    await p.keyboard.press('Escape');
    await p.setViewportSize({ width: 1300, height: 860 });
    await settle(300);
    check(sheet.cols === 1 && sheet.foot <= 1 && sheet.wide === 390 && sheet.scrolls && !sheet.over, `  on a phone, the look is a sheet at the foot, one column that scrolls (${JSON.stringify(sheet)})`);
    await setTheme(tOrig);

    // ⌘3: the tag box on what is open, a collection at its foot.
    await p.keyboard.press('Control+3');
    await until(() => !document.getElementById('tagAsk').hidden);
    check(await p.evaluate(() => /Reading with keys/.test(document.querySelector('#tagAsk .tagWhat').textContent) && !!document.querySelector('#tagAsk .tagColl')), 'Ctrl+3: the tag box, on what is open, with "Add to a collection…"');
    await p.keyboard.type('keyed');
    await p.keyboard.press('Enter');
    check(await p.evaluate(() => /keyed/.test(document.querySelector('#tagAsk .tagSaid').textContent)), '  a tag typed and Enter: it is under it, with the hub stopped');
    await p.keyboard.press('Escape');

    // Music, apps, tabs, the right pane.
    await p.keyboard.press('Control+7');
    await until(() => document.querySelector('#panes .pane.active .tab.active')?.title === 'kind:music/');
    check(true, 'Ctrl+7: Music');
    await start('kept/reading.md');
    await until(() => document.querySelectorAll('#panes .pane.active article p').length >= 2, null, 20000);
    await p.keyboard.press('Control+Shift+Space');
    await until(() => document.querySelector('#gate:not([hidden]) .appCards .appCard'));
    const cards = await p.evaluate(() => [...document.querySelectorAll('#gate .appCard .pickName')].map((x) => x.textContent));
    check(cards.length >= 3, `Ctrl+Shift+Space: the apps as cards (${cards.join(', ')})`);
    await p.keyboard.press('ArrowRight');
    await shot('apps-desktop.png');
    const chosen = await p.evaluate(() => document.querySelector('#gate .appCard[aria-selected="true"] .pickName').textContent);
    await p.keyboard.press('Enter');
    // An app opens on the right by default (24 November 2026, asked); "← main" brings it into the main pane, beside
    // what was open, and the rest of this part goes on there.
    await until(() => document.querySelector('#rightDoc .pane .tab.active')?.title.startsWith('app:')).catch(() => {});
    const right = await p.evaluate(() => document.querySelector('#rightDoc .pane .tab.active')?.title || '');
    check(await panes() === 2 && right.startsWith('app:'), `  Enter opens ${chosen} in the right pane (${right})`);
    await p.evaluate(() => [...document.querySelectorAll('#rightDoc .pane .tabs .rightActs button')].find((b) => b.textContent === '← main')?.click());
    await until(() => document.querySelectorAll('section.pane').length === 1).catch(() => {});
    const tabs = await p.evaluate(() => [...document.querySelectorAll('#panes .pane:first-child .tab')].map((t) => t.title));
    check(await panes() === 1 && tabs.includes('kept/reading.md') && tabs.includes(right), `  "← main" moves it into the main pane, beside what was open (${tabs.join(', ')})`);
    // A key pressed inside the app's own frame is handed to the reader.
    await until(() => document.querySelector('#panes .pane.active iframe.hubApp'), null, 15000).catch(() => {});
    const app = p.frames().find((f) => /\/apps\//.test(f.url()));
    if (!app) results.push('      frames: ' + p.frames().map((f) => f.url()).join(' | '));
    if (app) {
      await app.waitForLoadState().catch(() => {});
      await app.evaluate(() => { document.body.tabIndex = -1; document.body.focus(); });
      const s0 = await shut();
      await p.keyboard.press('Control+o');
      await settle();
      check(await shut() !== s0, 'Ctrl+O pressed inside the app\'s frame works too (handed to the reader)');
      await p.keyboard.press('Control+o');
      await settle();
      // ⌘+ in the app is the browser's: its page does not follow the reader's text size, which stays as it was.
      const fsIn = await fs();
      await p.keyboard.press('Control+Equal');
      await settle();
      check((await fs()) === fsIn, `Ctrl++ inside the app leaves the reader's text size as it was (${fsIn}): the browser zooms an app's page`);
      // Typed, then at once a key that draws another tab in the app's pane (Music, beside it): the words are kept.
      await app.click('#title');
      await p.keyboard.type('Keyed piece');
      await p.keyboard.press('Enter');
      await p.keyboard.type('Typed just before the key.');
      await p.keyboard.press('Control+7');
      await until(() => document.querySelector('#panes .pane.active .tab.active')?.title === 'kind:music/');
      await p.evaluate(() => [...document.querySelectorAll('#panes .pane.active .tab')].find((t) => t.title === 'app:writings').click());
      await until(() => document.querySelector('#panes .pane.active iframe.hubApp'), null, 15000);
      await settle(600);
      const again = p.frames().find((f) => /\/apps\//.test(f.url()));
      const kept = again && await again.waitForFunction(() => document.getElementById('body')?.textContent.includes('Typed just before the key.'), null, { timeout: 10000 }).then(() => true, () => false);
      check(!!kept, '  words typed in Writings just before Ctrl+7 took it away are there when it is opened again');
      if (again) await again.evaluate(() => { document.body.tabIndex = -1; document.body.focus(); });
    } else check(false, 'the app is drawn in its frame');
    const f0 = await front();
    await p.keyboard.press('Alt+BracketRight');
    await settle();
    const f1 = await front();
    await p.keyboard.press('Alt+BracketLeft');
    await settle();
    check(f1 !== f0 && (await front()) === f0, `Alt+] and Alt+[ step through the tabs (${f0} → ${f1} → back)`);
    await p.keyboard.press('Alt+BracketRight');   // to the next tab (from inside the app: away from a Mac its Alt keys are handed over)
    await settle();
    const moving = await front(), focusIn = await p.evaluate(() => document.activeElement?.tagName + '.' + document.activeElement?.className);
    await p.keyboard.press('Alt+Backslash');
    await until(() => document.querySelectorAll('section.pane').length === 2).catch(async () => { throw new Error(`Alt+\\ did not open the right pane (front ${moving}, focus ${focusIn}, panes ${await panes()})`); });
    const bar = await p.evaluate(() => [...document.querySelectorAll('#rightDoc .pane .tabs .rightActs button')].map((b) => b.textContent));
    check(bar.join() === '← main,× close', `Alt+\\ moves the tab to the right pane, whose bar ends with "← main" and "× close" (${bar.join(', ')})`);
    await shot('right-pane-desktop.png');
    // Stepped from inside an app's frame, the tabs go on across the panes: the focus leaves the frame for the other
    // pane (else the next key, handed over from the frame, makes the app's pane the one in use again, and it sticks).
    const wrTab = await p.evaluate(() => { const t = [...document.querySelectorAll('section.pane .tab')].find((x) => x.title === 'app:writings'); t?.click(); return !!t; });
    if (wrTab) {
      await until(() => document.querySelector('section.pane iframe.hubApp'), null, 15000);
      await settle(600);
      const fr = p.frames().find((f) => /\/apps\//.test(f.url()));
      if (fr) await fr.evaluate(() => { document.body.tabIndex = -1; document.body.focus(); });
      const n = await p.evaluate(() => document.querySelectorAll('section.pane .tab').length);
      const where = () => p.evaluate(() => [...document.querySelectorAll('section.pane')].findIndex((x) => x.classList.contains('active')) + ':' + (document.querySelector('section.pane.active .tab.active')?.title || '?'));
      const seen = [];
      for (let i = 0; i <= n; i++) { await p.keyboard.press('Alt+BracketRight'); await settle(); seen.push(await where()); }
      check(n > 2 && seen.some((x) => x.startsWith('1:')) && seen.every((x, i) => i === 0 || x !== seen[i - 1]), `  Alt+] from inside Writings goes on across both panes, never sticking (${seen.join(' → ')})`);
    } else check(false, '  Writings is among the tabs to step through');
    await p.evaluate(() => [...document.querySelectorAll('#rightDoc .pane .tabs .rightActs button')].find((b) => b.textContent === '× close').click());
    await until(() => document.querySelectorAll('section.pane').length === 1);
    check(true, '  "× close" closes it');

    // A PDF opens with its bars on a computer, put away by choice and kept so for PDFs; the list of keys.
    await start('kept/paper.pdf');
    await until(() => document.querySelector('#panes .pane.active .pdfwrap'), null, 20000);
    await settle();
    check(await p.evaluate(() => !document.body.classList.contains('bare')), 'a PDF opens with the bars, not full screen');
    await p.evaluate(() => document.getElementById('bare').click());
    await settle();
    check(await p.evaluate(() => document.body.classList.contains('bare')), '  put away by choice, they stay away for PDFs');
    await p.keyboard.press('Alt+Backslash');   // to the right, the front page left on the left
    await until(() => document.querySelectorAll('section.pane').length === 2);
    await settle();
    const bareTwo = [await p.evaluate(() => document.body.classList.contains('bare'))];
    const inPanes = () => p.evaluate(() => [...document.querySelectorAll('section.pane')].map((x) => x.querySelector('.tab.active')?.title || '?').join(' | '));
    const twoAt = await inPanes();
    for (const sel of ['#panes section.pane .body', '#rightDoc section.pane .body']) { await p.click(sel, { position: { x: 40, y: 40 } }).catch(() => {}); await settle(200); bareTwo.push(await p.evaluate(() => document.body.classList.contains('bare'))); }
    check(bareTwo.every((b) => !b) && await p.evaluate(() => [...document.querySelectorAll('#rightDoc .rightActs button')].every((b) => b.offsetParent)), `  beside something that is not a PDF the bars stay, whichever pane is pressed, "← main" and "× close" in sight (${bareTwo}; ${twoAt} → ${await inPanes()})`);
    await p.keyboard.press('Alt+Shift+KeyW');
    await until(() => document.querySelectorAll('section.pane').length === 1);
    check(true, '  Alt+Shift+W closes the right pane');
    await start('kept/reading.md');
    await settle();
    check(await p.evaluate(() => !document.body.classList.contains('bare')), '  and a markdown document with them, as before');
    await p.keyboard.press('Shift+Slash');
    await until(() => document.querySelector('#gate:not([hidden]) .keysCard'));
    check(await p.evaluate(() => document.querySelectorAll('#gate .keyTable tr').length > 20 && /Ctrl\+O/.test(document.getElementById('gate').textContent)), '? lists every key as written here');
    await shot('keys-list-desktop.png');
    await p.keyboard.press('Shift+Slash');
    check(await p.evaluate(() => document.getElementById('gate').hidden), '  and "?" again closes it');
    // Escape closes what is in front wherever the focus is (24 November 2026, asked), asking first where words were typed.
    await p.keyboard.press('Shift+Slash');
    await until(() => document.querySelector('#gate:not([hidden]) .keysCard'));
    await p.evaluate(() => document.activeElement?.blur());
    await p.keyboard.press('Escape');
    check(await p.evaluate(() => document.getElementById('gate').hidden), '  Escape closes the list of keys, the focus anywhere');
    await p.keyboard.press('Control+8');
    await until(() => document.querySelector('#gate:not([hidden]) .lookMenu'));
    await p.evaluate(() => document.activeElement?.blur());
    await p.keyboard.press('Escape');
    check(await p.evaluate(() => document.getElementById('gate').hidden), '  and the Look (Ctrl+8)');
    await p.evaluate(() => { [...document.querySelectorAll('a, button')].find((x) => /^organize…/.test(x.textContent.trim()))?.click(); });
    const orgOpen = await until(() => document.body.classList.contains('organizing'), null, 8000).then(() => true, () => false);
    if (orgOpen) {
      await p.evaluate(() => document.activeElement?.blur());
      await p.keyboard.press('Escape');
      check(await p.evaluate(() => !document.body.classList.contains('organizing')), '  and Organize, its draft kept');
    } else check(false, '  Organize opened from the settings, to be closed by Escape');
  } catch (e) { check(false, 'keys: ' + e.message.split('\n')[0] + ' ' + (e.stack.match(/offline\.mjs:\d+/g) || []).slice(-2).join(' ')); }
  await ctx.close();
  if (server.exitCode === null && server.signalCode === null) await stopHub();
}
// The phone's ways to what has a key (23 November 2026, asked; `TODO.md`, "Phone ways for the keyboard shortcuts"): the
// quick row over the note box, "Highlight" for words selected, the title swiped for the tabs, close with Undo, the
// look's theme kept as it closes, "#" with nothing highlighted, "?" saying the phone's ways, the row folding on scroll.
// At a phone's size, touch, with the hub's process stopped.
async function quickOff(name, userAgent) {
  label = name;
  rmSync(join(work, 'state'), { recursive: true, force: true });
  writeFileSync(join(ws, 'kept', 'reading.md'), '# Reading with keys\n\nThe first paragraph has enough words in it to be selected for a highlight here.\n\nThe second paragraph also has enough words in it to be selected for a note.\n\n' + Array.from({ length: 60 }, (_, i) => `Paragraph ${i + 3} is here so that the page is long enough to be scrolled on a phone.`).join('\n\n') + '\n');
  await startHub();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'allow', ...(userAgent ? { userAgent } : {}) });
  ctx.setDefaultTimeout(15000);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  const until = (fn, arg, timeout = 15000) => p.waitForFunction(fn, arg, { timeout });
  const start = async (doc) => { await p.goto(base + (doc ? '/?doc=' + encodeURIComponent(doc) : '/')); await until(() => document.querySelector('#tree .file, #tree summary, #seek'), null, 20000); };
  const settle = (ms = 400) => p.waitForTimeout(ms);
  const row = () => p.evaluate(() => { const r = document.getElementById('quickRow'); return { shown: !!r && getComputedStyle(r).display !== 'none' && !r.classList.contains('folded'), folded: !!r?.classList.contains('folded'), keys: r ? [...r.querySelectorAll('button')].filter((b) => !b.hidden).map((b) => b.dataset.key) : [] }; });
  const tabsNow = () => p.evaluate(() => [...document.querySelectorAll('#panes .pane.active .tab')].map((t) => t.title));
  const front = () => p.evaluate(() => document.querySelector('#panes .pane.active .tab.active')?.title || '');
  // On a document the row is out only once ⚡ (#bareQuick) is pressed (24 November 2026, asked); elsewhere it is there.
  const shut = () => p.evaluate(() => document.getElementById('quickRow').classList.contains('shut'));
  const tapKey = async (k) => { if (await shut()) { await p.tap('#bareQuick'); await settle(300); } await p.tap(`#quickRow button[data-key="${k}"]`); };
  const swipe = (sel, dx) => p.evaluate(({ sel, dx }) => {
    const t = document.querySelector(sel), r = t.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
    const touch = (cx) => new Touch({ identifier: 1, target: t, clientX: cx, clientY: y });
    t.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, cancelable: true, touches: [touch(x)], changedTouches: [touch(x)] }));
    const end = new TouchEvent('touchend', { bubbles: true, cancelable: true, touches: [], changedTouches: [touch(x + dx)] });
    t.dispatchEvent(end);
    if (!end.defaultPrevented) t.click();   // a browser clicks after a touch it was not told to drop
    return end.defaultPrevented;
  }, { sel, dx });
  try {
    await start();
    await p.evaluate(() => navigator.serviceWorker.ready);
    if (!(await p.evaluate(() => !!navigator.serviceWorker.controller))) await start();
    await p.click('#mFiles');
    await p.click('#settingsBtn');
    const keep = p.locator('button', { hasText: 'keep all documents' });
    if (await keep.count()) await keep.first().evaluate((x) => x.click());
    await settle(200);
    await until(() => { const line = [...document.querySelectorAll('#settings .sub')].find((d) => d.textContent.includes(' documents copied')); const m = line && /(\d+) of (\d+)/.exec(line.textContent); return m && m[1] === m[2]; }, null, 60000)
      .catch(async () => { throw new Error('not all documents kept: ' + await p.evaluate(() => document.getElementById('settings').innerText.replace(/\s+/g, ' ').slice(0, 900))); });
    await p.click('#mFiles').catch(() => {});
    await settle(1000);
    await stopHub();

    await start('kept/reading.md');
    await until(() => document.querySelectorAll('#panes .pane.active article p').length >= 2, null, 20000);
    await settle(600);
    const asked = await p.evaluate(() => ({ row: getComputedStyle(document.getElementById('quickRow')).display, quick: getComputedStyle(document.getElementById('bareQuick')).display }));
    if (shots) await p.screenshot({ path: join(shots, 'quick-asked.png') });
    await p.tap('#bareFull');   // full screen: the toggle, ⚡ and find only with the bars out (CLAUDE.md, "Full screen on a phone"; REVIEW.md 202)
    await settle(500);
    const full = await p.evaluate(() => ({ bare: document.body.classList.contains('bare'), quick: getComputedStyle(document.getElementById('bareQuick')).display, row: getComputedStyle(document.getElementById('quickRow')).display }));
    if (shots) await p.screenshot({ path: join(shots, 'quick-full.png') });
    // Over a full-screen page, the way around of the mode in use (24 November 2026; CLAUDE.md, "Full screen on a phone"):
    // in list mode ☰ brings out the list over the page, in search mode the magnifier opens the search; neither changes
    // the mode, nor puts the bars back.
    const nav = async () => {
      const mode = await p.evaluate(() => ({ nav: document.body.classList.contains('seek') ? 'search' : 'list', seek: document.body.classList.contains('seek') }));
      const shown = await p.evaluate(() => ({ nav: getComputedStyle(document.getElementById('bareNav')).display !== 'none', seek: getComputedStyle(document.getElementById('bareSeek')).display !== 'none' }));
      let did = {};
      if (!mode.seek) {
        await p.tap('#bareNav'); await settle(400);
        did = await p.evaluate(() => ({ side: document.body.classList.contains('m-side'), bare: document.body.classList.contains('bare'), tree: !!document.querySelector('#tree')?.offsetHeight }));
        await p.touchscreen.tap(375, 420); await settle(400);   // the page beside the drawer: it goes, as any drawer
      } else {
        await p.tap('#bareSeek'); await settle(400);
        did = await p.evaluate(() => ({ open: !document.getElementById('seek').hidden, bare: document.body.classList.contains('bare') }));
        await p.keyboard.press('Escape'); await settle(300);
      }
      const after = await p.evaluate(() => ({ seek: document.body.classList.contains('seek'), side: document.body.classList.contains('m-side'), shut: document.getElementById('seek').hidden }));
      const ok = mode.seek ? shown.seek && !shown.nav && did.open && did.bare : shown.nav && !shown.seek && did.side && did.bare && did.tree;
      check(ok && after.seek === mode.seek && !after.side && after.shut, `  over a full-screen page in ${mode.nav} mode: its own way around shows and works, and the mode is as it was (${JSON.stringify({ shown, did, after })})`);
    };
    await nav();
    await p.evaluate(() => document.getElementById('navToggle').click()); await settle(300); await p.keyboard.press('Escape'); await p.evaluate(() => document.getElementById('backdrop')?.click()); await settle(300);
    await nav();
    await p.evaluate(() => document.getElementById('navToggle').click()); await settle(300); await p.keyboard.press('Escape'); await p.evaluate(() => document.getElementById('backdrop')?.click()); await settle(300);
    await p.evaluate(() => document.getElementById('bare').click());   // the bars back (the note box's toggle: #bareFull is away in full screen)
    await settle(500);
    check(full.bare && full.quick === 'none' && full.row === 'none', `  in full screen ⚡ is away with the toggle, the row with it (${JSON.stringify(full)})`);
    await p.tap('#bareQuick');
    await settle(300);
    const r0 = await row();
    check(asked.row === 'none' && asked.quick !== 'none', `on a document the row is not out until ⚡ at the page's top left is pressed (${JSON.stringify(asked)})`);
    check(r0.shown && ['find', 'themes', 'apps', 'notes', 'closeTab', 'settings'].every((k) => r0.keys.includes(k)) && !r0.keys.includes('nextTab'), `the quick row is over the idle note box, its tab steps away with one tab (${r0.keys.join(' ')})`);
    if (shots) await p.screenshot({ path: join(shots, 'quick-row.png') });

    // Words selected: the row goes, "Save note" is "Highlight" and highlights.
    const marks = () => p.evaluate(() => document.querySelectorAll('#panes .pane.active article mark').length);
    const m0 = await marks();
    await p.evaluate(() => {
      const para = document.querySelectorAll('#panes .pane.active article p')[0], t0 = para.firstChild, r = document.createRange();
      r.setStart(t0, 4); r.setEnd(t0, 30);
      getSelection().removeAllRanges(); getSelection().addRange(r);
      document.dispatchEvent(new Event('selectionchange'));
      para.closest('article').dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
    });
    await until(() => document.getElementById('send').textContent === 'Highlight' && getComputedStyle(document.getElementById('send')).display !== 'none', null, 8000).catch(() => {});
    const sel = await p.evaluate(() => ({ send: document.getElementById('send').textContent, row: getComputedStyle(document.getElementById('quickRow')).display }));
    if (shots) await p.screenshot({ path: join(shots, 'quick-highlight.png') });
    await p.evaluate(() => document.getElementById('flyout').hidden || document.dispatchEvent(new Event('noop')));
    await p.tap('#send');
    await until((m) => document.querySelectorAll('#panes .pane.active article mark').length > m, m0, 8000).catch(() => {});
    const m1 = await marks();
    check(sel.send === 'Highlight' && sel.row === 'none' && m1 > m0, `  words selected: the row makes way, "Save note" reads "Highlight" and highlights them (${JSON.stringify(sel)}, marks ${m0} → ${m1})`);
    await p.evaluate(() => { document.getElementById('input').value = 'typed'; document.getElementById('input').dispatchEvent(new Event('input')); });
    check(await p.evaluate(() => document.getElementById('send').textContent) === 'Save note', '  and with words typed it is "Save note" again');
    await p.evaluate(() => { document.getElementById('input').value = ''; document.getElementById('input').dispatchEvent(new Event('input')); document.getElementById('input').blur(); });
    await p.evaluate(() => { getSelection().removeAllRanges(); document.querySelector('#panes .pane.active article')?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); });
    await p.keyboard.press('Escape');
    await settle(600);

    // "#" with nothing highlighted: what is open, and a collection under it (⌘3's).
    await p.evaluate(() => { document.activeElement?.blur?.(); });
    await settle(400);
    const tagNow = await p.evaluate(() => { const b = document.getElementById('tagBtn'); b.click(); const a = document.getElementById('tagAsk'); return { open: !a.hidden, coll: !!a.querySelector('.tagColl') }; });
    await p.keyboard.press('Escape');
    await p.evaluate(() => { const a = document.getElementById('tagAsk'); if (!a.hidden) a.querySelector('.x, button[aria-label="Close"]')?.click(); });
    await settle(300);
    check(tagNow.open, `  "#" on the idle line opens the tag box (${JSON.stringify(tagNow)})`);

    // Apps from the row, Music opened: two tabs, the steps there.
    await settle(400);
    await tapKey('apps');
    await until(() => document.querySelector('#gate:not([hidden]) .appCard'));
    // A swipe over the cards is sideways only (28 November 2026, asked: "a tiny vertical scroll in it so it gets confused
    // between scrolling y or x"): the strip has no height to scroll, a vertical pan is not let begin on it, and the
    // sheet does not follow the few pixels down a thumb drifts. Real touches, through the browser's own input.
    {
      await settle(300);
      const cdp = await ctx.newCDPSession(p);
      const strip = await p.evaluate(() => { const s = document.querySelector('#gate .appCards'), r = s.getBoundingClientRect(), cs = getComputedStyle(s);
        s.scrollLeft = 0; return { x: r.left + r.width - 30, y: r.top + r.height / 2, oy: cs.overflowY, ta: cs.touchAction, tall: s.scrollHeight - s.clientHeight, wide: s.scrollWidth - s.clientWidth }; });
      const sheet = () => p.evaluate(() => { const c = document.querySelector('#gate .card'); return { tf: c.style.transform, top: c.scrollTop, open: !document.getElementById('gate').hidden, left: document.querySelector('#gate .appCards').scrollLeft }; });
      const drag = async (dx, dy) => {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: strip.x, y: strip.y }] });
        let mid;
        for (let n = 1; n <= 10; n++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: strip.x + (dx * n) / 10, y: strip.y + (dy * n) / 10 }] }); await p.waitForTimeout(16); if (n === 5) mid = await sheet(); }
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await settle(500);
        return { mid, end: await sheet() };
      };
      const side = await drag(-220, 14);   // leftwards, drifting down as a thumb does
      const down = await drag(0, 120);     // straight down over the cards: not the sheet's, and not a scroll
      check(strip.oy === 'hidden' && strip.ta === 'pan-x' && strip.tall <= 0 && strip.wide > 0, `  the apps' strip scrolls sideways only (${JSON.stringify(strip)})`);
      check(side.end.left > 60 && !side.mid.tf && side.end.top === 0 && side.end.open, `  a sideways swipe with a drift down moves the cards, not the sheet (${JSON.stringify(side)})`);
      check(!down.mid.tf && down.end.open && down.end.top === 0, `  a swipe down over the cards leaves the sheet where it is (${JSON.stringify(down)})`);
      await cdp.detach();
      if (process.env.HUB_TEST_SHOTS) await p.screenshot({ path: `${process.env.HUB_TEST_SHOTS}/apps-swiped-server-off-phone.png` });
    }
    const cardName = await p.evaluate(() => { const c = [...document.querySelectorAll('#gate .appCard')].find((x) => /^Music$/.test(x.querySelector('.pickName')?.textContent || '')) || document.querySelector('#gate .appCard'); c.click(); return c.querySelector('.pickName').textContent; });
    await until(() => document.querySelectorAll('#panes .pane.active .tab').length >= 2, null, 10000).catch(() => {});
    await settle(800);
    const t2 = await tabsNow(), f2 = await front();
    const r2 = await row();
    check(t2.length === 2 && r2.keys.includes('prevTab') && r2.keys.includes('nextTab'), `  ▦ opens the apps; ${cardName} opened makes two tabs, and ‹ › are in the row (${t2.join(', ')}; ${r2.keys.join(' ')})`);
    await tapKey('prevTab');
    await settle(800);
    const f3 = await front(), said = await p.evaluate(() => { const s = document.getElementById('quickSay'); return s.hidden ? '' : s.textContent; });
    check(f3 !== f2 && /1\/2|2\/2/.test(said), `  ‹ goes to the tab before (${f2} → ${f3}), and says which of how many ("${said}")`);

    // The title swiped: the next tab; a tap still opens the contents, a swipe does not.
    const prevented = await swipe('#mHead', -120);
    await settle(800);
    const f4 = await front(), dial = await p.evaluate(() => !document.getElementById('gate').hidden || !!document.querySelector('#tocPanel:not([hidden]), .tocPanel:not([hidden]), #dial[aria-expanded="true"]'));
    check(prevented && f4 !== f3 && !dial, `  a swipe left on the title goes to the next tab (${f3} → ${f4}), with no tap after it`);
    const back = await swipe('#mHead', 120);
    await settle(800);
    check(back && (await front()) === f3, '  and a swipe right, back');

    // × closes the tab, Undo puts it back in its place.
    const before = await tabsNow(), closing = await front();
    await tapKey('closeTab');
    await settle(800);
    const after = await tabsNow(), undo = await p.evaluate(() => !!document.querySelector('#quickSay:not([hidden]) button'));
    if (shots) await p.screenshot({ path: join(shots, 'quick-undo.png') });
    await p.tap('#quickSay button').catch(() => {});
    await settle(1200);
    const again = await tabsNow();
    check(after.length === before.length - 1 && undo && JSON.stringify(again) === JSON.stringify(before), `  × closes the tab in front (${closing}) and Undo puts it back where it was (${before.join(', ')} → ${after.join(', ')} → ${again.join(', ')})`);

    // The look: a theme tried and closed is kept on a touch screen.
    await p.evaluate(() => { const r = document.querySelector('#panes .pane.active .tab[title="kept/reading.md"]'); r?.click(); });
    await settle(600);
    const theme = () => p.evaluate(() => document.documentElement.dataset.theme);
    const th0 = await theme();
    await tapKey('themes');
    await until(() => document.querySelector('#gate:not([hidden]) .lookMenu'));
    await settle(300);
    const other = await p.evaluate((t) => [...document.querySelectorAll('#gate .lookList button')].find((b) => b.dataset.value !== t).dataset.value, th0);
    await p.focus(`#gate .lookList button[data-value="${other}"]`);
    await settle(200);
    await p.tap('#gate .card > .x');
    await settle(300);
    check((await theme()) === other && await p.evaluate((t) => (localStorage.getItem('theme') || '').includes(t), other), `  ◐: a theme tried, then the look closed, is kept on a touch screen (${th0} → ${other})`);
    await p.evaluate((t) => { const s = document.getElementById('theme'); s.value = t; s.dispatchEvent(new Event('change')); }, th0);

    // "?" says the phone's ways first.
    await p.keyboard.press('Shift+Slash');
    await until(() => document.querySelector('#gate:not([hidden]) .keysCard'));
    const first = await p.evaluate(() => document.querySelector('#gate .keysCard .label')?.textContent);
    await p.keyboard.press('Escape');
    check(first === 'On this phone', `  "?" on a touch screen lists the phone's ways first ("${first}")`);

    // On a document, asked for with ⚡: put away again by a finger scrolling on, and by another page coming in front.
    await settle(300);
    const scrollTo = (y, finger) => p.evaluate(({ y, finger }) => { const s = document.querySelector('#panes .pane.active .scroller'); if (finger) document.dispatchEvent(new Event('touchmove')); s.scrollTop = y; }, { y, finger });
    await scrollTo(200, false);
    await settle(500);
    await p.tap('#bareQuick');
    await settle(500);
    const out = !(await shut());
    await scrollTo(260, false);
    await settle(500);
    const restoredKeeps = !(await shut());
    await scrollTo(600, true);
    await settle(500);
    const scrolledAway = await shut();
    await p.tap('#bareQuick');
    await settle(500);
    await p.evaluate(() => { const r = document.querySelector('#panes .pane.active .tab:not(.active)'); r?.click(); });
    await settle(900);
    await p.evaluate(() => { const r = document.querySelector('#panes .pane.active .tab:not(.active)'); r?.click(); });
    await settle(900);
    const movedAway = await shut();
    check(out && restoredKeeps && scrolledAway && movedAway, `  ⚡'s row is put away by a finger scrolling on (not by a place set without one) and by another page in front (${[out, restoredKeeps, scrolledAway, movedAway].join(', ')})`);
  } catch (e) { check(false, 'quick: ' + e.message.split('\n')[0] + ' ' + (e.stack.match(/offline\.mjs:\d+/g) || []).slice(-2).join(' ')); }
  await ctx.close();
  if (server.exitCode === null && server.signalCode === null) await stopHub();
}
// The outline under the file list (24 November 2026, asked): shut by default on a phone and opened by its name, dragged
// shorter at its grip, and both kept over a reload, all with the server's process stopped; on a computer open by default.
async function outlineOff(name, userAgent) {
  label = name;
  rmSync(join(work, 'state'), { recursive: true, force: true });
  await startHub();
  const st = (p) => p.evaluate(() => { const s = document.getElementById('side'), t = document.getElementById('toc'), l = document.getElementById('tocLabel'); return { shut: s.classList.contains('tocShut'), h: Math.round(t.getBoundingClientRect().height), label: Math.round(l.getBoundingClientRect().height), said: l.getAttribute('aria-expanded') }; });
  const grip = (p) => p.evaluate(() => { const r = document.getElementById('tocGrip').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
  for (const phone of [true, false]) {
    const ctx = await browser.newContext({ ...(phone ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : { viewport: { width: 1280, height: 800 } }), serviceWorkers: 'allow', ...(userAgent && phone ? { userAgent } : {}) });
    const p = await ctx.newPage(), on = phone ? 'a phone' : 'a computer';
    p.on('pageerror', (e) => errors.push(e.message));
    const start = async () => { await p.goto(base + '/'); await p.waitForFunction(() => document.querySelector('#tree .file, #tree summary'), null, { timeout: 20000 }); await p.waitForTimeout(500); if (phone) { await p.click('#mFiles'); await p.waitForTimeout(400); } };
    try {
      if (server.exitCode !== null || server.signalCode !== null) await startHub();
      await start();
      await p.evaluate(() => navigator.serviceWorker.ready);
      await start();
      await stopHub();
      await start();
      const first = await st(p);
      check(first.label > 0 && first.shut === phone && first.said === String(!phone) && (phone ? first.h === 0 : first.h > 20), `the outline with the server off, on ${on}: ${phone ? 'its name there, shut until asked for' : 'open'} (${JSON.stringify(first)})`);
      if (phone) await p.tap('#tocLabel');
      const open = await st(p);
      check(!open.shut && open.h > 20, `  opened by its name (${open.h} px)`);
      const g = await grip(p);
      if (phone) {
        const cdp = await ctx.newCDPSession(p), touch = (type, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: g.x, y }] });
        await touch('touchStart', g.y); for (let i = 1; i <= 6; i++) await touch('touchMove', g.y + i * 10); await touch('touchEnd');
      } else { await p.mouse.move(g.x, g.y); await p.mouse.down(); await p.mouse.move(g.x, g.y + 60, { steps: 5 }); await p.mouse.up(); }
      await p.waitForTimeout(200);
      const small = await st(p);
      check(small.h < open.h && small.h >= 48, `  dragged shorter at its grip (${open.h} to ${small.h} px)`);
      await start();
      const again = await st(p);
      check(!again.shut && again.h === small.h, `  open and as tall as it was left, after a reload (${JSON.stringify(again)})`);
      await p.click('#tocLabel'); await start();
      const shut = await st(p);
      check(shut.shut && shut.h === 0 && shut.label > 0, `  shut by its name, and still shut after a reload (${JSON.stringify(shut)})`);
    } catch (e) { check(false, `outline, ${on}: ` + e.message.split('\n')[0]); }
    await ctx.close();
  }
  if (server.exitCode === null && server.signalCode === null) await stopHub();
}
// Pale Yellow and Your colour (24 November 2026, asked), with the server stopped: chosen from the settings and from
// ⌘8's Look, a colour typed in moving the paper around it (its drift running, the cloth over the reader), kept as a
// favourite, and all of it there again after a reload with the hub still away; with reduced motion, nothing moves.
async function ownOff(name, userAgent) {
  label = name;
  rmSync(join(work, 'state'), { recursive: true, force: true });
  await startHub();
  const look = (p) => p.evaluate(() => {
    const r = document.documentElement, cs = getComputedStyle(r), d = document.getElementById('drape');
    return { theme: r.dataset.theme, paper: cs.getPropertyValue('--paper').trim(), drift: cs.animationName, cloth: !!d && !d.hidden && getComputedStyle(d).display !== 'none', frame: +(d?.dataset.frame || 0), pointer: d ? getComputedStyle(d).pointerEvents : '',
      favs: [...document.querySelectorAll('#ownFavs .ownUse')].map((b) => b.textContent), hex: document.getElementById('ownHex').value, box: !document.getElementById('ownBox').hidden };
  });
  const choose = (p, id, v) => p.evaluate(([id, v]) => { const s = document.getElementById(id); s.value = v; s.dispatchEvent(new Event('change')); }, [id, v]);
  for (const phone of [true, false]) {
    const ctx = await browser.newContext({ ...(phone ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : { viewport: { width: 1280, height: 800 } }), serviceWorkers: 'allow', ...(userAgent && phone ? { userAgent } : {}) });
    const p = await ctx.newPage(), on = phone ? 'a phone' : 'a computer';
    p.on('pageerror', (e) => errors.push(e.message));
    const start = async () => { await p.goto(base + '/'); await p.waitForFunction(() => document.querySelector('#tree .file, #tree summary'), null, { timeout: 20000 }); await p.waitForTimeout(500); };
    try {
      if (server.exitCode !== null || server.signalCode !== null) await startHub();
      await start();
      await p.evaluate(() => navigator.serviceWorker.ready);
      await start();
      await stopHub();
      await start();
      await choose(p, 'theme', 'yellow');
      await start();
      const y = await look(p);
      check(y.theme === 'yellow' && y.paper === '#ffffb6' && !y.box, `Pale Yellow chosen with the server off, on ${on}, and still the theme after a reload (${JSON.stringify({ theme: y.theme, paper: y.paper })})`);
      await choose(p, 'theme', 'custom');
      const c0 = await look(p);
      await p.waitForTimeout(600);
      const c0b = await look(p);
      check(c0.theme === 'custom' && c0.box && c0.drift === 'ownDrift' && c0.cloth && c0b.frame > c0.frame && c0.pointer === 'none', `  Your colour: its paper moving, the cloth's folds over it, moving and never pressed, its controls under the theme (${JSON.stringify({ ...c0, later: c0b.frame })})`);
      await p.evaluate(() => { const i = document.getElementById('ownHex'); i.value = '#ffffb6'; i.dispatchEvent(new Event('input')); i.dispatchEvent(new Event('change')); });
      await p.waitForTimeout(100);
      await p.evaluate(() => document.getElementById('ownSave').click());
      await p.evaluate(() => { const i = document.getElementById('ownHex'); i.value = 'c0e8ff'; i.dispatchEvent(new Event('input')); i.dispatchEvent(new Event('change')); });
      await p.waitForTimeout(100);
      await p.evaluate(() => document.getElementById('ownSave').click());
      const c1 = await look(p);
      const moved = await p.evaluate(async () => { const at = () => getComputedStyle(document.documentElement).getPropertyValue('--paper').trim(); const a = at(); document.getAnimations().filter((x) => x.animationName === 'ownDrift').forEach((x) => { x.currentTime = 100000; }); await new Promise((r) => requestAnimationFrame(r)); return [a, at()]; });
      check(c1.hex === '#c0e8ff' && c1.favs.join() === '#c0e8ff,#ffffb6' && moved[0] !== moved[1], `  a colour typed in, two kept as favourites, newest first, and the paper moving around it (${JSON.stringify({ favs: c1.favs, moved })})`);
      await start();
      const c2 = await look(p);
      check(c2.theme === 'custom' && c2.hex === '#c0e8ff' && c2.favs.join() === '#c0e8ff,#ffffb6' && c2.drift === 'ownDrift', `  after a reload with the server still off: the theme, the colour and the favourites (${JSON.stringify({ theme: c2.theme, hex: c2.hex, favs: c2.favs })})`);
      await p.evaluate(() => document.querySelector('#ownFavs .ownUse').parentElement.nextElementSibling.querySelector('.ownUse').click());
      await p.evaluate(() => document.querySelector('#ownFavs .ownFav:last-child .ownDrop').click());
      const c3 = await look(p);
      check(c3.hex === '#ffffb6' && c3.favs.join() === '#c0e8ff', `  a favourite pressed is the colour, and × takes one out (${JSON.stringify({ hex: c3.hex, favs: c3.favs })})`);
      // Pop and glow (asked: switches on top): pop's colour on the title and what is pressed; glow's sheen in the cloth;
      // both kept over a reload with the server still off, and both let go of.
      const fx = () => p.evaluate(() => {
        const cs = getComputedStyle(document.documentElement), d = document.getElementById('drape'), h1 = document.querySelector('.pane.active .md h1');
        let tinted = 0;
        if (d && !d.hidden) { const px = d.getContext('2d').getImageData(0, 0, d.width, d.height).data; for (let k = 0; k < px.length; k += 4) if (px[k + 3] && !(px[k] === px[k + 1] && px[k + 1] === px[k + 2])) tinted++; }
        return { pop: document.getElementById('ownPop').getAttribute('aria-pressed'), glow: document.getElementById('ownGlow').getAttribute('aria-pressed'),
          accent2: cs.getPropertyValue('--accent2').trim(), press: cs.getPropertyValue('--press').trim(), title: cs.getPropertyValue('--title-ink').trim(), h1: h1 && getComputedStyle(h1).color, tinted };
      });
      const f0 = await fx();
      await p.evaluate(() => { document.getElementById('ownPop').click(); document.getElementById('ownGlow').click(); });
      await p.waitForTimeout(300);
      const f1 = await fx();
      check(f0.pop === 'false' && f0.glow === 'false' && !f0.tinted && f1.pop === 'true' && f1.glow === 'true' && f1.accent2 !== f0.accent2 && f1.press === f1.accent2 && f1.title === f1.accent2 && f1.tinted > 0, `  pop and glow, off at first, pressed: the pop on the titles and what is pressed, the cloth's light in a sheen (${JSON.stringify({ f0, f1 })})`);
      await p.evaluate(() => document.getElementById('softToggle').click());
      const thread = await p.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--thread'));
      await p.evaluate(() => document.getElementById('softToggle').click());
      check(thread.includes(f1.accent2), `  with soft edges, the stitches in the pop's colour (${thread.trim()})`);
      await start();
      const f2 = await fx();
      check(f2.pop === 'true' && f2.glow === 'true' && f2.accent2 === f1.accent2 && f2.tinted > 0, `  both kept over a reload with the server still off (${JSON.stringify(f2)})`);
      await p.evaluate(() => { document.getElementById('ownPop').click(); document.getElementById('ownGlow').click(); });
      await p.waitForTimeout(300);
      const f3 = await fx();
      check(f3.pop === 'false' && f3.glow === 'false' && f3.accent2 === f0.accent2 && f3.title !== f1.accent2 && !f3.tinted, `  and let go of: the theme as it was (${JSON.stringify(f3)})`);
      // The accent's hue on the ring and the ripples' strength (asked: "a rainbow diagram i can pick around"; "a ripple
      // effect intensity slider… a little stronger on phone"): the keys move the hue, "auto" puts it back; the ripples
      // start stronger on a phone and are deeper at 200%; both kept over a reload with the server still off.
      const rg = () => p.evaluate(() => {
        const cs = getComputedStyle(document.documentElement), d = document.getElementById('drape'), ring = document.getElementById('ownRing');
        let most = 0;
        if (d && !d.hidden) { const px = d.getContext('2d').getImageData(0, 0, d.width, d.height).data; for (let k = 3; k < px.length; k += 4) most = Math.max(most, px[k]); }
        return { now: +ring.getAttribute('aria-valuenow'), text: ring.getAttribute('aria-valuetext'), accent: cs.getPropertyValue('--accent').trim(), auto: document.getElementById('ownHueAuto').getAttribute('aria-pressed'), ripple: document.getElementById('ownRipple').value, most, pop: document.getElementById('ownPop').getAttribute('aria-pressed'), line: (() => { const l = document.createElement('a'); l.href = '#x'; l.textContent = 'x'; document.body.append(l); const v = getComputedStyle(l).textDecorationLine; l.remove(); return v; })() };
      });
      const r0 = await rg();
      await p.evaluate(() => { const r = document.getElementById('ownRing'); r.focus(); for (const key of ['PageUp', 'PageUp', 'ArrowRight']) r.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })); });
      await p.waitForTimeout(300);
      const r1 = await rg();
      check(r0.auto === 'true' && /worked out/.test(r0.text) && r1.auto === 'false' && r1.now === (r0.now + 65) % 360 && r1.accent !== r0.accent, `  the ring: the keys turn the accent's hue, worked out at first (${r0.now} → ${r1.now}, ${r0.accent} → ${r1.accent})`);
      check(r0.pop === 'false' && r0.line === 'underline' && r1.pop === 'true', `  pop off: the links a slate or a cream, underlined (${r0.accent}, ${r0.line}); a hue picked turns pop on (${r1.pop})`);
      check(r0.ripple === (phone ? '1.3' : '1'), `  the ripples ${phone ? 'a little stronger on a phone' : 'as they were on a computer'} until moved (${r0.ripple})`);
      await p.evaluate(() => { const r = document.getElementById('ownRipple'); r.value = '2'; r.dispatchEvent(new Event('input')); r.dispatchEvent(new Event('change')); });
      await p.waitForTimeout(400);
      const r2 = await rg();
      check(r2.ripple === '2' && r2.most > r0.most, `  the ripples at 200%: the cloth deeper (${r0.most} → ${r2.most} of 255 at its most)`);
      await start();
      const r3 = await rg();
      check(r3.now === r1.now && r3.accent === r2.accent && r3.ripple === '2', `  the hue and the ripples kept over a reload with the server still off (${JSON.stringify(r3)})`);
      await p.evaluate(() => document.getElementById('ownHueAuto').click());
      await p.evaluate(() => { const r = document.getElementById('ownRipple'); r.value = '1'; r.dispatchEvent(new Event('input')); r.dispatchEvent(new Event('change')); });
      await p.waitForTimeout(300);
      const r4 = await rg();
      check(r4.auto === 'true' && r4.now === r0.now && r4.ripple === '1', `  "auto": the hue worked out again (${r4.now})`);
      // High contrast (asked: "the ripple itself wouldnt have to be high contrast… high contrast is really so that the text
      // is more readable"): the cloth stays; the text colours are measured as seen under its shadow and its light.
      await p.evaluate(() => document.getElementById('contrastToggle').click());
      await p.waitForTimeout(500);
      const hc = await p.evaluate(() => {
        const d = document.getElementById('drape'), cs = getComputedStyle(document.documentElement);
        const rgb = (c) => (c.match(/[\d.]+/g) || []).slice(0, 3).map(Number);
        const lum = ([r, g, b]) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
        const mix = (a, g, k) => a.map((v, i) => v * (1 - k) + g[i] * k), ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
        const probe = document.createElement('span'); document.body.append(probe);
        const col = (v) => { probe.style.color = ''; probe.style.color = `var(--${v})`; return rgb(getComputedStyle(probe).color); };
        const ink = col('ink'), paper = col('paper'), accent = col('accent');
        probe.remove();
        const worst = (x, bar) => Math.min(...[[0, 0, 0], [255, 255, 255]].map((g) => ratio(mix(x, g, 0.08), mix(paper, g, 0.08))), ratio(x, paper));
        return { shown: !!d && !d.hidden, frames: d && +d.dataset.frame, contrast: document.documentElement.dataset.contrast, ink: worst(ink), accent: worst(accent) };
      });
      check(hc.shown && hc.contrast === 'high' && hc.ink >= 12 && hc.accent >= 5.5, `  high contrast: the cloth stays, the text still readable under its folds (ink ${hc.ink.toFixed(1)}:1, links ${hc.accent.toFixed(1)}:1) ${JSON.stringify(hc)}`);
      await p.evaluate(() => document.getElementById('contrastToggle').click());
      await p.waitForTimeout(300);
      // A new ripple each time it is turned on, one kept (asked: "render a different ripple each time its turned on, and
      // maybe user can save a specific instance"): the canvas names its cloth's seed.
      const seed = () => p.evaluate(() => ({ seed: document.getElementById('drape')?.dataset.seed, kept: document.getElementById('ownKeepCloth').getAttribute('aria-pressed') }));
      const reTheme = async () => { await p.evaluate(() => { const t = document.getElementById('theme'); t.value = 'plain'; t.dispatchEvent(new Event('change')); t.value = 'custom'; t.dispatchEvent(new Event('change')); }); await p.waitForTimeout(300); };
      const s0 = await seed();
      await reTheme();
      const s1 = await seed();
      await p.evaluate(() => document.getElementById('ownNewCloth').click());
      await p.waitForTimeout(200);
      const s2 = await seed();
      check(s0.seed && s1.seed && s1.seed !== s0.seed && s2.seed !== s1.seed && s0.kept === 'false', `  a new ripple each time it is turned on, and with "new ripple" (${s0.seed} → ${s1.seed} → ${s2.seed})`);
      await p.evaluate(() => document.getElementById('ownKeepCloth').click());
      await reTheme();
      const s3 = await seed();
      await start();
      const s4 = await seed();
      check(s3.seed === s2.seed && s3.kept === 'true' && s4.seed === s2.seed && s4.kept === 'true', `  one kept: the same each time it is turned on, and after a reload with the server still off (${s3.seed}, ${s4.seed})`);
      await p.evaluate(() => document.getElementById('ownKeepCloth').click());
      await reTheme();
      const s5 = await seed();
      check(s5.seed !== s2.seed && s5.kept === 'false', `  let go of: a new one again (${s5.seed})`);
      // Its speed (asked: "Yea maybe a speed setting"): held still at 0, faster at 8×, kept over a reload.
      const setSpeed = (i) => p.evaluate((i) => { const r = document.getElementById('ownSpeed'); r.value = String(i); r.dispatchEvent(new Event('input')); r.dispatchEvent(new Event('change')); }, i);
      const px = () => p.evaluate(() => { const d = document.getElementById('drape'), a = d.getContext('2d').getImageData(0, 0, d.width, d.height).data; return { frame: +d.dataset.frame, a: Array.from(a.filter((_, k) => k % 4 === 3)) }; });
      const apartPx = (a, b) => a.a.reduce((n, x, i) => n + Math.abs(x - b.a[i]), 0) / a.a.length;
      await setSpeed(0);
      const sh0 = await px(); await p.waitForTimeout(1500); const sh1 = await px();
      await setSpeed(2);
      const sn0 = await px(); await p.waitForTimeout(1500); const sn1 = await px();
      await setSpeed(7);
      const sf0 = await px(); await p.waitForTimeout(1500); const sf1 = await px();
      const says = await p.evaluate(() => document.getElementById('ownSpeedSays').textContent);
      check(apartPx(sh0, sh1) === 0 && sh1.frame === sh0.frame && apartPx(sf0, sf1) > apartPx(sn0, sn1) && says === '8×', `  the speed: still at 0 (no frames drawn), 8× moving more than 1× (${apartPx(sn0, sn1).toFixed(3)} → ${apartPx(sf0, sf1).toFixed(3)} in 1.5 s), says ${says}`);
      await start();
      const sp = await p.evaluate(() => [document.getElementById('ownSpeed').value, document.getElementById('ownSpeedSays').textContent]);
      check(sp.join() === '7,8×', `  the speed kept over a reload with the server still off (${sp.join()})`);
      await setSpeed(2);
      if (!phone) {
        await p.keyboard.press('Alt+8');
        await p.waitForSelector('.lookMenu', { timeout: 5000 });
        const lk = await p.evaluate(() => ({ lines: [...document.querySelectorAll('.lookMenu .lookList button')].map((b) => b.dataset.value).filter((v) => v === 'yellow' || v === 'custom'), box: !!document.querySelector('.lookMenu #ownBox:not([hidden])'), fx: !!document.querySelector('.lookMenu #ownBox #ownPop') && !!document.querySelector('.lookMenu #ownBox #ownGlow') && !!document.querySelector('.lookMenu #ownBox #ownRing') && !!document.querySelector('.lookMenu #ownBox #ownRipple') && !!document.querySelector('.lookMenu #ownBox #ownKeepCloth') && !!document.querySelector('.lookMenu #ownBox #ownSpeed') }));
        await p.evaluate(() => { const i = document.getElementById('ownHex'); i.value = '#2a1f3d'; i.dispatchEvent(new Event('input')); i.dispatchEvent(new Event('change')); });
        await p.keyboard.press('Escape');
        const after = await look(p);
        check(lk.lines.join() === 'yellow,custom' && lk.box && lk.fx && after.theme === 'custom' && after.hex === '#2a1f3d' && after.box, `  ⌘8's Look has both, and Your colour's controls with pop and glow; a colour chosen there is kept when it closes (${JSON.stringify({ lk, theme: after.theme, hex: after.hex })})`);
      }
    } catch (e) { check(false, `your colour, ${on}: ` + e.message.split('\n')[0]); }
    await ctx.close();
  }
  // Reduced motion: the colour itself, still; the cloth, still.
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce' });
  const p = await ctx.newPage();
  try {
    if (server.exitCode !== null || server.signalCode !== null) await startHub();
    await p.goto(base + '/'); await p.waitForFunction(() => document.querySelector('#tree .file, #tree summary'), null, { timeout: 20000 });
    await choose(p, 'theme', 'custom');
    const r = await look(p);
    await p.waitForTimeout(600);
    const r2 = await look(p);
    check(r.drift === 'none' && r.cloth && r2.frame === r.frame && r.paper === 'rgb(255, 214, 165)', `  with reduced motion: the paper the colour itself and still, the cloth there and still (${JSON.stringify({ drift: r.drift, cloth: r.cloth, frames: [r.frame, r2.frame], paper: r.paper })})`);
    const panes = await p.evaluate(async () => {
      const set = (id, v) => { const s = document.getElementById(id); s.value = v; s.dispatchEvent(new Event('change')); };
      set('theme', 'plain'); set('themeMode', 'each'); set('themeSide', 'custom'); set('themeMiddle', 'plain'); set('themeRight', 'plain');
      await new Promise((ok) => setTimeout(ok, 300));
      const c = document.getElementById('drape');
      const one = c && !c.hidden && c.style.clipPath.startsWith('path(');
      set('themeMiddle', 'custom');
      await new Promise((ok) => setTimeout(ok, 300));
      set('themeMode', 'one'); set('theme', 'custom');
      return { one, seed: c?.dataset.seed, seed2: document.getElementById('drape')?.dataset.seed, frame: c?.dataset.frame };
    });
    check(panes.one && panes.seed === panes.seed2, `  panes in different themes: one cloth, cut away over the others, the same seed on (${JSON.stringify(panes)})`);
    const inner = await p.evaluate(async () => {
      const f = document.createElement('iframe'); f.id = 'probeFrame'; f.style.cssText = 'position:fixed;left:300px;top:200px;width:200px;height:150px'; document.body.append(f);
      const get = async () => { await new Promise((ok) => setTimeout(ok, 300)); return document.getElementById('drape').style.clipPath; };
      const on = await get();
      document.getElementById('ownInner').click();
      const off = await get();
      document.getElementById('ownInner').click();
      const back = await get();
      f.remove();
      return { on: on.includes('h 200 v 150'), off: off.includes('evenodd') && off.includes('h 200 v 150'), back: back.includes('h 200 v 150') };
    });
    check(!inner.on && inner.off && !inner.back, `  ripple over pages: a frame is under the cloth by default, a hole in it when off (${JSON.stringify(inner)})`);
    await p.evaluate(() => document.getElementById('contrastToggle').click());
    const hc = await look(p);
    check(hc.cloth, `  with high contrast: the cloth stays (${JSON.stringify({ cloth: hc.cloth })})`);
  } catch (e) { check(false, 'your colour, reduced motion: ' + e.message.split('\n')[0]); }
  await ctx.close();
  if (server.exitCode === null && server.signalCode === null) await stopHub();
}
// Internal links: actual reader tabs and panes, from kept HTML and markdown, with the hub's process stopped.
async function internalLinksOff(phoneMode) {
  label = phoneMode ? '[internal links, a phone] ' : '[internal links, a computer] ';
  rmSync(join(work, 'state'), { recursive: true, force: true });
  const page = (body) => '<!doctype html><html data-skin="classic"><head><title>Link workbook</title></head><body><main>' + body + '</main></body></html>';
  writeFileSync(join(ws, 'kept', 'links-a.html'), page('<h1>Page A</h1><a id="next" href="links-b.html#target">Page B</a><a id="outside" href="https://example.com/">Outside</a><a id="unknown" href="missing.html">Unknown</a>'));
  writeFileSync(join(ws, 'kept', 'links-b.html'), page('<h1 id="target">Page B</h1>'));
  writeFileSync(join(ws, 'kept', 'links.md'), '# Link source\n\n[Page B](links-b.html#target)\n');
  mkdirSync(join(ws, 'Shut'), { recursive: true });
  writeFileSync(join(ws, 'Shut', 's.md'), '# Behind a lock\n');
  await startHub();
  const addNote = async (body) => (await fetch(base + '/api/notes', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json();
  const targetNote = await addNote({ doc: 'kept/links-b.html', text: 'The destination note.' });
  await fetch(base + '/api/config', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ collections: [{ id: 'linkset', name: 'Link set', ts: 1, items: [] }] }) });
  await addNote({ doc: 'kept/links.md', text: '[Note document](kept/links-b.html) and [Annotation](ann:' + targetNote.id + ') and [Collection](collection%3Alinkset/)' });
  const ctx = await browser.newContext({ viewport: phoneMode ? { width: 390, height: 844 } : { width: 1280, height: 800 }, isMobile: phoneMode, hasTouch: phoneMode, serviceWorkers: 'allow' });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  const until = (fn, arg) => p.waitForFunction(fn, arg, { timeout: 20000 });
  const start = async (path) => {
    await p.goto(base + '/?doc=' + encodeURIComponent(path));
    await until(() => document.querySelector('#tree .file, #tree summary'));
  };
  const frame = async () => {
    await until(() => document.querySelector('.pane.active iframe')?.contentDocument?.querySelector('#next'));
    return (await p.$('.pane.active iframe')).contentFrame();
  };
  const tabs = () => p.evaluate(() => [...document.querySelectorAll('section.pane .tab')].map((t) => t.title));
  try {
    await start('kept/links-a.html');
    await p.evaluate(() => navigator.serviceWorker.ready);
    if (!(await p.evaluate(() => navigator.serviceWorker.controller))) await start('kept/links-a.html');
    await frame();
    if (phoneMode) await p.click('#mFiles');
    await p.click('#settingsBtn');
    await p.getByRole('button', { name: 'keep all documents', exact: true }).evaluate((b) => b.click());
    await until(() => { const s = [...document.querySelectorAll('#settings .sub')].find((d) => d.textContent.includes(' documents copied')); const m = s && /(\d+) of (\d+)/.exec(s.textContent); return m && m[1] === m[2]; });
    await p.waitForTimeout(1200);
    // A locked folder (27 November 2026): a note's link to it opens the lock's form, as a press on it always did (openLink
    // had made it do nothing), and has no flyout. The reader lists only the folder's stand-in front page, locked.
    const salt = Buffer.from('saltsaltsaltsalt').toString('base64'), hash = pbkdf2Sync('open sesame', Buffer.from(salt, 'base64'), 100000, 32, 'sha256').toString('base64');
    const conf = await (await fetch(base + '/api/config')).json();
    await fetch(base + '/api/config', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ base: conf.rev, locks: { Shut: { salt, hash } } }) });
    await addNote({ doc: 'kept/links.md', text: 'And [Shut away](Shut/)' });
    await start('kept/links-a.html');
    await p.waitForTimeout(800);
    await stopHub();
    await start('kept/links-a.html');
    let f = await frame();
    await f.click('#next');
    await until(() => document.querySelector('.pane.active .tab.active')?.title === 'kept/links-b.html');
    const opened = await tabs();
    check(opened.includes('kept/links-a.html') && opened.includes('kept/links-b.html'), 'a Gauntlet link keeps its source and opens a tab with the hub stopped');

    await start('kept/links-a.html'); f = await frame();
    if (phoneMode) {
      await f.locator('#next').evaluate((a) => a.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch', clientX: 20, clientY: 80 })));
      await p.waitForTimeout(650);
      await f.locator('#next').evaluate((a) => { a.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerType: 'touch' })); a.click(); });
      check(await p.locator('#linkFly').isVisible() && await p.evaluate(() => document.querySelector('.pane.active .tab.active')?.title) === 'kept/links-a.html', 'long press offers choices and swallows its following click');
    } else {
      await f.hover('#next');
      await until(() => document.querySelector('#linkFly:not([hidden])'));
      check(true, 'hover offers the tiny flyout inside a frame');
    }
    if (shots) await p.screenshot({ path: join(shots, phoneMode ? 'internal-link-phone.png' : 'internal-link-desktop.png') });
    await p.getByRole('button', { name: 'New tab', exact: true }).click();
    await until(() => document.querySelector('.pane.active .tab.active')?.title === 'kept/links-b.html');
    check((await tabs()).includes('kept/links-a.html'), 'New tab keeps the source');

    await start('kept/links-a.html'); f = await frame();
    await f.click('#next', { button: 'right' });
    await p.getByRole('button', { name: phoneMode ? 'Here' : 'To the side', exact: true }).click();
    await until(() => document.querySelector('.pane.active .tab.active')?.title === 'kept/links-b.html');
    check(await p.evaluate((phone) => phone ? document.querySelectorAll('section.pane').length === 1 : [...document.querySelectorAll('section.pane')].some((s) => s.querySelector('.tab.active')?.title === 'kept/links-a.html'), phoneMode), 'the second choice opens here on a phone or leaves the source beside it on a computer');

    await start('kept/links.md');
    await until(() => document.querySelector('.pane.active article a'));
    await p.locator('.pane.active article a').first().click({ button: 'middle' });
    await until(() => document.querySelector('.pane.active .tab.active')?.title === 'kept/links-b.html');
    check((await tabs()).includes('kept/links.md'), 'middle click on a markdown link opens a reader tab');

    for (const words of ['Note document', 'Annotation', 'Collection']) {
      await start('kept/links.md');
      await until((words) => [...document.querySelectorAll('#notes .text a')].some((a) => a.textContent === words), words);
      await p.evaluate((words) => [...document.querySelectorAll('#notes .text a')].find((a) => a.textContent === words).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })), words);
      await p.getByRole('button', { name: 'New tab', exact: true }).click();
      await until((path) => document.querySelector('.pane.active .tab.active')?.title === path, words === 'Collection' ? 'collection:linkset/' : 'kept/links-b.html');
      check((await tabs()).includes('kept/links.md'), words + ' in a note opens in a new tab from its flyout');
    }

    await start('kept/links-a.html'); f = await frame();
    await f.click('#next', { button: 'right' }); await p.keyboard.press('Escape');
    check(await p.locator('#linkFly').isHidden(), 'Escape dismisses the flyout');
    await f.click('#unknown', { button: 'right' });
    check(await p.locator('#linkFly').isHidden(), 'an unknown path has no internal-link flyout');
    await f.click('#outside');
    await until(() => !document.getElementById('gate').hidden);
    check(await p.locator('#linkFly').isHidden(), 'an external link still asks through the existing dialog');
    await p.keyboard.press('Escape');

    await start('kept/links.md');
    await until(() => [...document.querySelectorAll('#notes .text a')].some((a) => a.textContent === 'Shut away'));
    const shut = (what) => p.evaluate((what) => { const a = [...document.querySelectorAll('#notes .text a')].find((a) => a.textContent === 'Shut away'); if (what === 'menu') a.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })); else a.click(); }, what);
    await shut('menu');
    check(await p.locator('#linkFly').isHidden(), 'a link into a locked folder has no flyout');
    await shut('click');
    const got = await p.waitForFunction(() => document.querySelector('.pane.active .lockbox') ? 'lock' : null, null, { timeout: 8000 }).then(() => 'lock', () => p.evaluate(() => (document.querySelector('.pane.active .tab.active')?.title || '?')));
    check(got === 'lock', `a link into a locked folder opens the lock's form, the hub stopped (${got})`);
  } finally {
    await ctx.close();
    if (server.exitCode === null && server.signalCode === null) await stopHub();
    // The locked folder taken away again, so the parts after this one see the workspace as they always did.
    const hj = join(ws, 'hub.json'), c = existsSync(hj) ? JSON.parse(readFileSync(hj, 'utf8')) : null;
    if (c?.locks?.Shut) { delete c.locks.Shut; writeFileSync(hj, JSON.stringify(c, null, 2)); }
    rmSync(join(ws, 'Shut'), { recursive: true, force: true });
  }
}
// A Word document (1 December 2026, asked: "Can this read docx? I want to build that support, same as any other type of
// finished doc"; server-cpp/src/docx.hpp). Made here as Word writes one (a zip of WordprocessingML, stored), with a
// title, a heading, bold and italic, a bulleted and a numbered list, a table with cells joined across, a picture, a
// link and a footnote. Opened on a phone with the hub up: drawn in the reader's column, a note's highlight on its words,
// its picture shown, found by the hub's search; kept from its ⋯ menu (the page and its picture read back from this
// device's storage); then the hub's process stopped and the document opened again from there, picture and highlight too.
function crc32(buf) {
  let c, crc = 0xffffffff;
  for (const b of buf) { c = (crc ^ b) & 0xff; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crc = (crc >>> 8) ^ c; }
  return (crc ^ 0xffffffff) >>> 0;
}
function zipStored(files) {   // [[name, Buffer]]: each stored as it is (method 0), as a zip may
  const parts = [], dir = [];
  let at = 0;
  for (const [name, data] of files) {
    const n = Buffer.from(name), crc = crc32(data), head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(20, 4); head.writeUInt32LE(crc, 14); head.writeUInt32LE(data.length, 18); head.writeUInt32LE(data.length, 22); head.writeUInt16LE(n.length, 26);
    const cen = Buffer.alloc(46);
    cen.writeUInt32LE(0x02014b50, 0); cen.writeUInt16LE(20, 4); cen.writeUInt16LE(20, 6); cen.writeUInt32LE(crc, 16); cen.writeUInt32LE(data.length, 20); cen.writeUInt32LE(data.length, 24); cen.writeUInt16LE(n.length, 28); cen.writeUInt32LE(at, 42);
    parts.push(head, n, data);
    dir.push(cen, n);
    at += 30 + n.length + data.length;
  }
  const d = Buffer.concat(dir), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(d.length, 12); end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, d, end]);
}
function wordDoc() {
  const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
  const p = (style, ...runs) => `<w:p>${style ? `<w:pPr>${style}</w:pPr>` : ''}${runs.join('')}</w:p>`, r = (t, props = '') => `<w:r>${props ? `<w:rPr>${props}</w:rPr>` : ''}<w:t xml:space="preserve">${t}</w:t></w:r>`;
  const li = (num, t) => p(`<w:pStyle w:val="ListParagraph"/><w:numPr><w:ilvl w:val="0"/><w:numId w:val="${num}"/></w:numPr>`, r(t));
  const cell = (t, span) => `<w:tc>${span ? `<w:tcPr><w:gridSpan w:val="${span}"/></w:tcPr>` : ''}${p('', r(t))}</w:tc>`;
  const body = [
    p('<w:pStyle w:val="Title"/>', r('Proofs in Word')),
    p('', r('A passage from Word, with '), r('bold', '<w:b/>'), r(' and '), r('italic', '<w:i/>'), r(' words.'), `<w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:footnoteReference w:id="1"/></w:r>`),
    p('<w:pStyle w:val="Kop1"/>', r('Induction')),
    li(1, 'a point'), li(1, 'another point'), li(2, 'the base case'), li(2, 'the step'),
    `<w:tbl><w:tblPr/><w:tr><w:trPr><w:tblHeader/></w:trPr>${cell('Joined across', 2)}</w:tr><w:tr>${cell('left')}${cell('right')}</w:tr></w:tbl>`,
    p('', `<w:r><w:drawing><wp:inline xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"><wp:docPr id="1" name="Picture 1" descr="a small red box"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:blipFill><a:blip r:embed="rIdPic"/></pic:blipFill></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`),
    p('', r('See '), `<w:hyperlink r:id="rIdLink">${r('the site')}</w:hyperlink>`, r('.')),
    `<w:sectPr><w:pgSz w:w="12240" w:h="15840"/></w:sectPr>`,
  ].join('');
  const files = [
    ['[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'],
    ['_rels/.rels', '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'],
    ['word/document.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${W}><w:body>${body}</w:body></w:document>`],
    ['word/_rels/document.xml.rels', '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdPic" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/image1.png"/><Relationship Id="rIdLink" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="https://outside.example/from-word" TargetMode="External"/></Relationships>'],
    // A heading style whose id is not English (Dutch Word's "Kop1"), found by its name, as Word in any language names it.
    ['word/styles.xml', `<?xml version="1.0" encoding="UTF-8"?><w:styles ${W}><w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/></w:style><w:style w:type="paragraph" w:styleId="Kop1"><w:name w:val="heading 1"/></w:style><w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/></w:style></w:styles>`],
    ['word/numbering.xml', `<?xml version="1.0" encoding="UTF-8"?><w:numbering ${W}><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/></w:lvl></w:abstractNum><w:abstractNum w:abstractNumId="1"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num><w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num></w:numbering>`],
    ['word/footnotes.xml', `<?xml version="1.0" encoding="UTF-8"?><w:footnotes ${W}><w:footnote w:type="separator" w:id="-1">${p('', '<w:r><w:separator/></w:r>')}</w:footnote><w:footnote w:id="1">${p('', '<w:r><w:footnoteRef/></w:r>', r(' A footnote of its own.'))}</w:footnote></w:footnotes>`],
  ].map(([n, t]) => [n, Buffer.from(t)]);
  files.push(['word/media/image1.png', Buffer.from(PNG, 'base64')]);
  return zipStored(files);
}
async function wordOff(name, userAgent) {
  label = name;
  rmSync(join(work, 'state'), { recursive: true, force: true });
  mkdirSync(join(ws, 'word'), { recursive: true });
  writeFileSync(join(ws, 'word', 'Proofs in Word.docx'), wordDoc());
  const DOC = 'word/Proofs in Word.docx', PIC = DOC + '/word/media/image1.png';
  await startHub();
  const note = await (await fetch(base + '/api/notes', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ doc: DOC, quote: 'A passage from Word', text: '' }) })).json();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'allow', ...(userAgent ? { userAgent } : {}) });
  ctx.setDefaultTimeout(15000);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  const until = (fn, arg, timeout = 15000) => p.waitForFunction(fn, arg, { timeout });
  const start = async (doc) => { await p.goto(base + (doc ? '/?doc=' + encodeURIComponent(doc) : '/')); await until(() => document.querySelector('#tree .file, #tree summary'), null, 20000); };
  const record = (path) => p.evaluate(async (path) => { const { store, idb } = await import('/local.js'); const rec = await idb.get('docs', store.get('hub:config')?.root + '|' + path); return rec ? { text: typeof rec.text === 'string' ? rec.text.length : 0, blob: rec.blob?.size || 0 } : null; }, path);
  const drawn = () => p.evaluate(() => {
    const a = document.querySelector('#panes .pane.active article.md');
    if (!a) return null;
    const img = a.querySelector('img[data-path]');
    return {
      title: a.querySelector('h1')?.textContent, h1s: a.querySelectorAll('h1').length, bold: a.querySelector('strong')?.textContent, italic: a.querySelector('em')?.textContent,
      bullets: a.querySelectorAll('ul > li').length, numbers: a.querySelectorAll('ol > li').length, joined: a.querySelector('table th[colspan="2"]')?.textContent,
      pic: img ? { path: img.dataset.path, alt: img.alt, w: img.naturalWidth, src: (img.getAttribute('src') || '').slice(0, 5) } : null,
      link: a.querySelector('a[href^="https://outside.example"]')?.textContent, mark: a.querySelector('mark[data-note]')?.textContent || '',
      footnote: /A footnote of its own/.test(a.textContent), code: !!a.querySelector('pre code'),
    };
  });
  const whole = (d) => d && d.title === 'Proofs in Word' && d.bold === 'bold' && d.italic === 'italic' && d.bullets === 2 && d.numbers >= 2 && d.joined === 'Joined across' && d.link === 'the site' && d.footnote && !d.code;
  try {
    await start();
    await p.evaluate(() => navigator.serviceWorker.ready);
    if (!(await p.evaluate(() => !!navigator.serviceWorker.controller))) await start();
    const listed = await (await fetch(base + '/api/docs')).json();
    check((Array.isArray(listed) ? listed : listed.docs || []).some((d) => d.path === DOC), 'the hub lists the Word document as a document');
    const found = await (await fetch(base + '/api/search?q=' + encodeURIComponent('base case'))).json();
    check(found.some((h) => h.path === DOC && /base case/.test(h.text)), `the hub's search finds words inside it (${JSON.stringify(found.filter((h) => h.path === DOC))})`);
    await start(DOC);
    await until(() => document.querySelector('#panes .pane.active article.md h1') && document.querySelector('#panes .pane.active article.md img')?.naturalWidth > 0, null, 20000).catch(() => {});
    let d = await drawn();
    check(whole(d), `with the hub up, it is drawn in the reader's column: title, bold and italic, both lists, the table's joined cell, the link, the footnote (${JSON.stringify(d)})`);
    check(d?.h1s === 2 && d?.pic?.path === PIC && d.pic.alt === 'a small red box' && d.pic.w > 0, `its heading in a style named in another language is a heading, and its picture is drawn from inside it (${JSON.stringify(d?.pic)})`);
    for (let i = 0; i < 20 && !(d = await drawn())?.mark; i++) await p.waitForTimeout(250);
    check(d?.mark === 'A passage from Word', `a highlight on its words is drawn there (“${d?.mark}”)`);
    if (shots) await p.screenshot({ path: join(shots, 'word-server-on-phone.png') });
    // Kept from its ⋯ menu: the page made from it and its picture, each read back from this device.
    await p.tap('#mMore');
    await until(() => !document.getElementById('itemMenu').hidden, null, 5000);
    const keepLine = await p.evaluate(() => { const b = [...document.querySelectorAll('#itemMenu button')].find((x) => /^Keep on this device/.test(x.textContent)); b?.click(); return !!b; });
    check(keepLine, 'its ⋯ menu offers "Keep on this device"');
    let doc = null, pic = null;
    for (let i = 0; i < 60 && !((doc = await record(DOC))?.text && (pic = await record(PIC))?.blob); i++) await p.waitForTimeout(250);
    check(doc?.text > 0 && pic?.blob > 0, `kept: the page made from it, as text, and its picture beside it (${JSON.stringify({ doc, pic })})`);
    await stopHub();
    await start(DOC);
    await until(() => document.querySelector('#panes .pane.active article.md h1'), null, 20000).catch(() => {});
    for (let i = 0; i < 20 && !((d = await drawn())?.pic?.w > 0 && d.mark); i++) await p.waitForTimeout(250);
    check(whole(d) && d.pic?.w > 0 && d.pic.src === 'blob:' && d.mark === 'A passage from Word', `with the hub's process stopped it opens from this device: the text, its picture from the copy here, the highlight (${JSON.stringify(d)})`);
    if (shots) await p.screenshot({ path: join(shots, 'word-server-off-phone.png') });
  } finally {
    await ctx.close();
    if (server.exitCode === null && server.signalCode === null) await stopHub();
    rmSync(join(ws, 'word'), { recursive: true, force: true });
    const nf = join(ws, 'notes', 'notes.json');   // its note taken away, so the parts after this one see the notes as they were
    if (existsSync(nf)) { try { const all = JSON.parse(readFileSync(nf, 'utf8')); if (Array.isArray(all)) writeFileSync(nf, JSON.stringify(all.filter((n) => n.id !== note?.id && !String(n.doc || '').startsWith('word/')), null, 2)); } catch { /* left as it is */ } }
  }
}
// Plain pages (1 December 2026, asked): with "pages in theme" off, a markdown document and a Word document are on plain
// paper (white, or Dim's dark grey at night) whatever the theme; light or night follows the theme until "plain pages"
// is pressed; the front page keeps the theme; "pages in theme" on gives the theme back; and all of it with the hub's
// process stopped, from the copies kept here. `desk`: a computer, where ◐ over the full screen turns the page.
async function plainOff(name, userAgent, desk) {
  label = name;
  rmSync(join(work, 'state'), { recursive: true, force: true });
  mkdirSync(join(ws, 'plain'), { recursive: true });
  writeFileSync(join(ws, 'plain', 'Plain notes.md'), '# Plain notes\n\nA paragraph on plain paper, with [a link](https://outside.example/) and `code`.\n\n```js\nconst x = 1;\n```\n');
  writeFileSync(join(ws, 'plain', 'Proofs in Word.docx'), wordDoc());
  const MD = 'plain/Plain notes.md', DOC = 'plain/Proofs in Word.docx';
  await startHub();
  const ctx = await browser.newContext({ ...(desk ? { viewport: { width: 1280, height: 800 } } : { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }), serviceWorkers: 'allow', ...(userAgent ? { userAgent } : {}) });
  ctx.setDefaultTimeout(15000);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  const until = (fn, arg, timeout = 15000) => p.waitForFunction(fn, arg, { timeout });
  const start = async (doc) => { await p.goto(base + (doc ? '/?doc=' + encodeURIComponent(doc) : '/')); await until(() => document.querySelector('#tree .file, #tree summary'), null, 20000); };
  const opened = (doc) => until((doc) => { const a = document.querySelector('#panes .pane.active article.md h1'); return a && (doc === null || /Plain notes|Proofs in Word/.test(a.textContent)); }, doc, 20000).catch(() => {});
  const look = () => p.evaluate(() => {
    const body = document.querySelector('#panes .pane.active .body'), a = body?.querySelector('article.md');
    if (!a) return null;
    const link = a.querySelector('a[href^="https"]');
    return { theme: body.dataset.theme || '', bg: getComputedStyle(body).backgroundColor, ink: getComputedStyle(a).color, link: link ? getComputedStyle(link).color : null,
      reader: document.documentElement.dataset.theme, btn: document.getElementById('plainToggle').getAttribute('aria-pressed'), btnHidden: document.getElementById('plainToggle').hidden };
  });
  const setTheme = (t) => p.evaluate((t) => { const s = document.getElementById('theme'); s.value = t; s.dispatchEvent(new Event('change')); }, t);
  const press = (id) => p.evaluate((id) => document.getElementById(id).click(), id);
  const WHITE = 'rgb(255, 255, 255)', NIGHT = 'rgb(31, 33, 36)';
  const keep = async (doc) => {
    await start(doc);
    await opened(doc);
    if (desk) await p.evaluate(() => document.getElementById('mMore').click());   // the page's menu (pageMenu), as a computer's ⋯ opens it
    else await p.tap('#mMore');
    await until(() => !document.getElementById('itemMenu').hidden, null, 5000).catch(() => {});
    return p.evaluate(() => { const b = [...document.querySelectorAll('#itemMenu button')].find((x) => /^Keep on this device/.test(x.textContent)); b?.click(); return !!b; });
  };
  try {
    await start();
    await p.evaluate(() => navigator.serviceWorker.ready);
    if (!(await p.evaluate(() => !!navigator.serviceWorker.controller))) await start();
    await setTheme('sky');
    await start(MD);
    await opened(MD);
    let l = await look();
    check(l?.theme === 'page-light' && l.bg === WHITE && l.reader === 'sky' && !l.btnHidden && l.btn === 'false', `pages in theme off, a light theme: a markdown document is on white (${JSON.stringify(l)})`);
    await setTheme('eva');
    l = await look();
    check(l?.theme === 'page-night' && l.bg === NIGHT && l.btn === 'true', `a dark theme: it follows, on Dim's dark grey (${JSON.stringify(l)})`);
    await press('plainToggle');
    l = await look();
    check(l?.theme === 'page-light' && l.bg === WHITE && l.reader === 'eva', `"plain pages" pressed: white, the reader still in its dark theme (${JSON.stringify(l)})`);
    if (desk) {
      await p.evaluate(() => document.getElementById('bareTheme').click());
      l = await look();
      check(l?.theme === 'page-night' && l.reader === 'eva', `◐ over the page turns the page, not the reader (${JSON.stringify(l)})`);
      await press('plainToggle');
    }
    await start('FRONTPAGE.md');
    await until(() => document.querySelector('#panes .pane.active article.md'), null, 20000).catch(() => {});
    l = await look();
    check(l && l.theme === '', `the front page keeps the theme (${JSON.stringify(l)})`);
    await press('pagesToggle');
    await start(MD);
    await opened(MD);
    l = await look();
    check(l?.theme === '' && l.btnHidden && l.bg !== WHITE, `pages in theme on: the document takes the theme again, and "plain pages" is put away (${JSON.stringify(l)})`);
    await press('pagesToggle');
    check(await keep(MD), 'the markdown document is kept from its menu');
    check(await keep(DOC), 'the Word document is kept from its menu');
    await p.waitForTimeout(1500);
    await stopHub();
    for (const [doc, what] of [[MD, 'the markdown document'], [DOC, 'the Word document']]) {
      await start(doc);
      await opened(doc);
      l = await look();
      check(l?.theme === 'page-light' && l.bg === WHITE && l.reader === 'eva', `with the hub's process stopped, ${what} opens from this device on white, as chosen (${JSON.stringify(l)})`);
    }
    if (shots) await p.screenshot({ path: join(shots, `plain-light-server-off-${desk ? 'desktop' : 'phone'}.png`) });
    await press('plainToggle');
    l = await look();
    check(l?.theme === 'page-night' && l.bg === NIGHT, `and turned to night there (${JSON.stringify(l)})`);
    if (shots) await p.screenshot({ path: join(shots, `plain-night-server-off-${desk ? 'desktop' : 'phone'}.png`) });
  } finally {
    await ctx.close();
    if (server.exitCode === null && server.signalCode === null) await stopHub();
    rmSync(join(ws, 'plain'), { recursive: true, force: true });
  }
}
// The search's refresh (1 December 2026, asked: "Button on the search mode modal to refresh icon, that reloads any
// uploads/updates to the server files any other device has made etc, without doing an app reload"; refreshHub). The
// hub's live line is cut, as a phone asleep misses what it said; a file written on the hub meanwhile is fetched by the
// press, the page not loaded again; then with the hub's process stopped the press says so and nothing goes.
async function refreshOff(name, userAgent) {
  label = name;
  rmSync(join(work, 'state'), { recursive: true, force: true });
  const made = join(ws, 'inbox', 'from-another-device.md');
  rmSync(made, { force: true });
  await startHub();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'allow', ...(userAgent ? { userAgent } : {}) });
  ctx.setDefaultTimeout(15000);
  await ctx.route('**/api/events', (r) => r.abort());   // nothing said live: only the press can bring it
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  const until = (fn, arg, timeout = 15000) => p.waitForFunction(fn, arg, { timeout });
  const shot = async (file) => { if (shots) await p.screenshot({ path: join(shots, file) }); };
  try {
    await p.goto(base + '/');
    await until(() => document.querySelector('#tree .file, #tree summary'), null, 20000);
    await p.evaluate(() => navigator.serviceWorker.ready);
    await p.evaluate(async () => { const { store } = await import('/local.js'); store.set('view', { ...(store.get('view') || {}), nav: 'search' }); });
    await p.reload();
    await until(() => document.getElementById('seek') && !document.getElementById('seek').hidden && document.getElementById('seekRefresh'), null, 20000);
    await p.evaluate(() => { window.__stillHere = true; });
    mkdirSync(join(ws, 'inbox'), { recursive: true });
    writeFileSync(made, '# From another device\n\nWritten on the hub while this page was not told.\n');
    await p.waitForTimeout(1500);
    const before = await p.evaluate(() => !!document.querySelector('#tree [data-path="inbox/from-another-device.md"]'));
    await p.tap('#seekRefresh');
    const said = await until(() => { const s = document.getElementById('seekSaid'); return !s.hidden && /^Up to date/.test(s.textContent) && s.textContent; }).then((h) => h.jsonValue(), () => null);
    check(!before && /1 new file/.test(said || ''), `the refresh brings a file another device put on the hub, and says so (${said})`);
    await p.fill('#find', 'from another device');
    const found = await until(() => document.querySelector('#found .hit[data-path="inbox/from-another-device.md"], #found [data-path="inbox/from-another-device.md"]')).then(() => true, () => false);
    const still = await p.evaluate(() => window.__stillHere === true);
    check(found && still, `it is found in the search at once, and the page was not loaded again (found: ${found}, same page: ${still})`);
    await shot('refreshed-phone.png');
    await stopHub();
    await p.tap('#seekRefresh');
    const off = await until(() => { const s = document.getElementById('seekSaid'); return !s.hidden && s.classList.contains('wait') && /not reachable/.test(s.textContent) && s.textContent; }, null, 20000).then((h) => h.jsonValue(), () => null);
    const kept = await p.evaluate(() => ({ found: !!document.querySelector('#found [data-path="inbox/from-another-device.md"]'), busy: document.getElementById('seekRefresh').disabled, same: window.__stillHere === true }));
    check(!!off && kept.found && !kept.busy && kept.same, `with the hub's process stopped the press says so and keeps what is shown (${off}; still listed: ${kept.found})`);
    await shot('refresh-server-off-phone.png');
  } finally {
    await ctx.close();
    await stopHub();
    rmSync(made, { force: true });
  }
}
// Back in front (2 December 2026, asked: updates on the hub's own computer that the other devices did not show; wakeUp
// in app.js, js/wake.js; REVIEW.md 254). The live line is cut, as a phone's web app asleep in the background misses
// what it said; a file written on the hub meanwhile is shown once the page comes back in front after more than a
// glance away, the page not loaded again and nothing pressed. A glance away takes nothing.
async function wakeOff(name, userAgent) {
  label = name;
  rmSync(join(work, 'state'), { recursive: true, force: true });
  const made = join(ws, 'inbox', 'while-asleep.md');
  rmSync(made, { force: true });
  await startHub();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'allow', ...(userAgent ? { userAgent } : {}) });
  ctx.setDefaultTimeout(15000);
  await ctx.route('**/api/events', (r) => r.abort());   // nothing said live: as a phone asleep
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  const listed = async () => { await p.fill('#find', ''); await p.fill('#find', 'while asleep'); await p.waitForTimeout(800); return p.evaluate(() => !!document.querySelector('#found [data-path="inbox/while-asleep.md"]')); };
  // The page put in the background and brought back `ms` later (the clock moved on by as much, not waited for).
  const away = (ms) => p.evaluate((ms) => {
    const real = Date.now.bind(Date), shift = (window.__shift || 0);
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
    document.dispatchEvent(new Event('visibilitychange'));
    window.__shift = shift + ms;
    if (!window.__clock) { window.__clock = true; const r = real; Date.now = () => r() + window.__shift; }
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
    document.dispatchEvent(new Event('visibilitychange'));
  }, ms);
  try {
    await p.goto(base + '/');
    await p.waitForFunction(() => document.querySelector('#tree .file, #tree summary'), null, { timeout: 20000 });
    await p.evaluate(() => navigator.serviceWorker.ready);
    await p.evaluate(async () => { const { store } = await import('/local.js'); store.set('view', { ...(store.get('view') || {}), nav: 'search' }); });
    await p.reload();
    await p.waitForFunction(() => document.getElementById('seek') && !document.getElementById('seek').hidden && document.getElementById('find'), null, { timeout: 20000 });
    await p.evaluate(() => { window.__stillHere = true; });
    mkdirSync(join(ws, 'inbox'), { recursive: true });
    writeFileSync(made, '# While asleep\n\nWritten on the hub while this page was in the background.\n');
    await p.waitForTimeout(1500);
    const before = await listed();
    await away(2000);
    await p.waitForTimeout(2000);
    const glance = await listed();
    check(!before && !glance, `a glance away takes nothing again (before: ${before}, after a glance: ${glance})`);
    await away(5 * 60e3);
    let shown = false;
    for (let i = 0; i < 10 && !shown; i++) shown = await listed();
    const still = await p.evaluate(() => window.__stillHere === true);
    check(shown && still, `back in front after a while, a file another device put on the hub is listed, the page not loaded again (listed: ${shown}, same page: ${still})`);
  } finally {
    await ctx.close();
    await stopHub();
    rmSync(made, { force: true });
  }
}
const only = (process.env.HUB_TEST_ONLY || '').split(',').filter(Boolean), runs = (what) => { const yes = !only.length || only.includes(what); if (yes) mark(what); return yes; };
try {
  if (runs('internallinks')) { await internalLinksOff(false); await internalLinksOff(true); }
  if (runs('scanned')) await scanned('[scanned] ', null);
  if (runs('scanned')) await scanned('[scanned, as an iPhone] ', IPHONE);
  if (runs('edited')) await editedScan('[edited scan] ', null);
  if (runs('edited')) await editedScan('[edited scan, as an iPhone] ', IPHONE);
  if (runs('chooser')) await chooserOff('[files chosen] ', null);
  if (runs('chooser')) await chooserOff('[files chosen, as an iPhone] ', IPHONE);
  if (runs('added')) await addedOffline('[added offline] ', null);
  if (runs('added')) await addedOffline('[added offline, as an iPhone] ', IPHONE);
  if (runs('heldup')) await heldUploadOff('[uploads held, a computer] ');
  if (runs('unreadable')) await unreadableOff('[unreadable file] ', null);
  if (runs('unreadable')) await unreadableOff('[unreadable file, as Safari] ', SAFARI_MAC);
  if (runs('linked')) await linked('[links] ', null);
  if (runs('linked')) await linked('[links, as an iPhone] ', IPHONE);
  if (runs('pinned')) await pinned('[front page kept] ', null);
  if (runs('pinned')) await pinned('[front page kept, as an iPhone] ', IPHONE);
  if (runs('sheets')) await sheetsOff('[sheets] ', null);
  if (runs('sheets')) await sheetsOff('[sheets, as an iPhone] ', IPHONE);
  if (runs('handpicked')) await handpickedOff('[handpicked] ', null);
  if (runs('handpicked')) await handpickedOff('[handpicked, as an iPhone] ', IPHONE);
  if (runs('collection')) await collectionOff('[collection] ', null);
  if (runs('collection')) await collectionOff('[collection, as an iPhone] ', IPHONE);
  if (runs('tags')) await tagOrderOff('[tags in order] ', null);
  if (runs('tags')) await tagOrderOff('[tags in order, as an iPhone] ', IPHONE);
  if (runs('flat')) await flatOff('[folders are not a grouping] ', null);
  if (runs('flat')) await flatOff('[folders are not a grouping, as an iPhone] ', IPHONE);
  if (runs('nested')) await nestedOff('[nested tags] ', null);
  if (runs('nested')) await nestedOff('[nested tags, as an iPhone] ', IPHONE);
  if (runs('groups')) await groupsOff('[groups of tags] ', null);
  if (runs('groups')) await groupsOff('[groups of tags, as an iPhone] ', IPHONE);
  if (runs('seek')) await seekOff('[search panels] ', null);
  if (runs('seek')) await seekOff('[search panels, as an iPhone] ', IPHONE);
  if (runs('refresh')) await refreshOff('[refresh in the search] ', null);
  if (runs('refresh')) await refreshOff('[refresh in the search, as an iPhone] ', IPHONE);
  if (runs('wake')) await wakeOff('[back in front] ', null);
  if (runs('wake')) await wakeOff('[back in front, as an iPhone] ', IPHONE);
  if (runs('kinds')) await kindsOff('[kinds] ', null);
  if (runs('kinds')) await kindsOff('[kinds, as an iPhone] ', IPHONE);
  if (runs('inboxgroups')) await inboxGroupsOff('[inbox groups] ', null);
  if (runs('inboxgroups')) await inboxGroupsOff('[inbox groups, as an iPhone] ', IPHONE);
  if (runs('inboxmusic')) await inboxMusicOff('[inbox music card] ', null);
  if (runs('inboxmusic')) await inboxMusicOff('[inbox music card, as an iPhone] ', IPHONE);
  if (runs('names')) await namesOff('[long names] ', null);
  if (runs('names')) await namesOff('[long names, as an iPhone] ', IPHONE);
  if (runs('authors')) await authorsOff('[authors either way] ', null);
  if (runs('way')) await wayOff('[the way back] ', null);
  if (runs('way')) await wayOff('[the way back, as an iPhone] ', IPHONE);
  if (runs('lockaway')) await lockAwayOff('[a password with the hub away] ', null);
  if (runs('lockaway')) await lockAwayOff('[a password with the hub away, as an iPhone] ', IPHONE);
  if (runs('lockkin')) await lockKinOff('[locked folder and its tag] ', null);
  if (runs('lockkin')) await lockKinOff('[locked folder and its tag, as an iPhone] ', IPHONE);
  if (runs('outside')) await outsideOff('[links out] ', null);
  if (runs('outside')) await outsideOff('[links out, as an iPhone] ', IPHONE);
  if (runs('auto')) await autoKeepOff('[auto-download] ', null);
  if (runs('auto')) await autoKeepOff('[auto-download, as an iPhone] ', IPHONE);
  if (runs('auto')) await autoNested('[auto-download nested] ', null);
  if (runs('auto')) await autoNested('[auto-download nested, as an iPhone] ', IPHONE);
  if (runs('merged')) await mergedOff('[merged] ', null);
  if (runs('merged')) await mergedOff('[merged, as an iPhone] ', IPHONE);
  if (runs('move')) await moveOff('[move over] ', null);
  if (runs('move')) await moveOff('[move over, as an iPhone] ', IPHONE);
  if (runs('tagsug')) await tagSugOff('[tag suggestions] ', null);
  if (runs('tagsug')) await tagSugOff('[tag suggestions, as an iPhone] ', IPHONE);
  if (runs('organize')) await organizeOff('[organize] ', null);
  if (runs('organize')) await organizeOff('[organize, as an iPhone] ', IPHONE);
  if (runs('collmaker')) await collMakerOff('[collection maker] ', null);
  if (runs('collmaker')) await collMakerOff('[collection maker, as an iPhone] ', IPHONE);
  if (runs('collmaker')) await collMakerOff('[collection maker, a computer] ', null, { width: 1280, height: 800 });
  if (runs('music')) await musicOff('[music] ', null);
  if (runs('music')) await musicOff('[music, as an iPhone] ', IPHONE);
  if (runs('copies')) await copiesOff('[the same bytes] ', null);
  if (runs('copies')) await copiesOff('[the same bytes, as an iPhone] ', IPHONE);
  if (runs('held')) await heldOff('[one copy for the same bytes] ', null);
  if (runs('held')) await heldOff('[one copy for the same bytes, as an iPhone] ', IPHONE);
  if (runs('writings')) await writingsOff('[writings] ', null);
  if (runs('writings')) await writingsOff('[writings, as an iPhone] ', IPHONE);
  if (runs('wrjoin')) await wrJoinOff('[writings joined, a computer] ', null, false);
  if (runs('wrjoin')) await wrJoinOff('[writings joined, as an iPhone] ', IPHONE, true);
  if (runs('look')) await lookOff('[a highlight\'s look, a computer] ', null, false);
  if (runs('keys')) await keysOff('[keys] ');
  if (runs('focus')) await focusOff('[the pane in focus] ');
  if (runs('movekeys')) await moveKeysOff('[moving a tab by key, on this device] ');
  if (runs('back')) await backOff('[back] ', null);
  if (runs('back')) await backOff('[back, as an iPhone] ', IPHONE);
  if (runs('quick')) await quickOff('[quick, a phone] ', null);
  if (runs('quick')) await quickOff('[quick, as an iPhone] ', IPHONE);
  if (runs('qbar')) await qbarOff('[quick buttons below, a phone] ', null);
  if (runs('qbar')) await qbarOff('[quick buttons below, as an iPhone] ', IPHONE);
  if (runs('spread')) await spreadOff('[across pages, a computer] ', null, false);
  if (runs('spread')) await spreadOff('[across pages, a phone] ', null, true);
  if (runs('spread')) await spreadOff('[across pages, as an iPhone] ', IPHONE, true);
  if (runs('kept')) await run('', null);
  if (runs('kept')) await run('[as an iPhone] ', IPHONE);
  label = '';
  if (runs('outline')) await outlineOff('[outline] ', null);
  if (runs('outline')) await outlineOff('[outline, as an iPhone] ', IPHONE);
  if (runs('own')) await ownOff('[your colour] ', null);
  if (runs('own')) await ownOff('[your colour, as an iPhone] ', IPHONE);
  if (runs('word')) await wordOff('[a Word document] ', null);
  if (runs('word')) await wordOff('[a Word document, as an iPhone] ', IPHONE);
  if (runs('plain')) await plainOff('[plain pages, a phone] ', null, false);
  if (runs('plain')) await plainOff('[plain pages, as an iPhone] ', IPHONE, false);
  if (runs('plain')) await plainOff('[plain pages, a computer] ', null, true);
  if (runs('room')) await outOfRoom();
} catch (e) {
  results.push('FAIL  ' + e.message.split('\n')[0]);
} finally {
  server?.kill();
  await browser.close();
}
for (const r of results) console.log(r);
for (const e of errors) console.log('page error: ' + e);
const failed = results.filter((r) => r.startsWith('FAIL')).length;
console.log(failed ? `${failed} failed` : 'all passed');
process.exitCode = failed ? 1 : 0;
