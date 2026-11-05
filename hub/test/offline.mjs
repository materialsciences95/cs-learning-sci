// Kept on this device, then opened with the server off: the reader on a phone, its service worker allowed, keeps
// everything through its own buttons ("keep all …" in the settings), then the server is stopped (the process, not a
// browser setting) and each kind of file is opened again from what this device holds. A scratch copy of the sample
// under server-cpp/build/offline-test/ (ignored by git); never the live workspace.
//
//   node test/offline.mjs            (needs server-cpp/hubd built, and a Chromium: see test/browser.mjs)
//
// HUBD=<path> tests another copy of the server; HUB_TEST_BROWSER=<path> names the browser; HUB_TEST_PORT moves it off 4431.
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url)), hubDir = resolve(here, '..'), repo = resolve(hubDir, '..');
const work = join(repo, 'server-cpp', 'build', 'offline-test'), ws = join(work, 'ws');
const port = Number(process.env.HUB_TEST_PORT || 4431), base = `http://localhost:${port}`;
const results = [];
const check = (ok, what) => { results.push((ok ? 'ok    ' : 'FAIL  ') + label + what); };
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
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAGCAIAAABxZ0isAAAAEUlEQVR4nGOw6TmBFTEMpAQA4JFLAUrew4UAAAAASUVORK5CYII=';

rmSync(work, { recursive: true, force: true });
mkdirSync(join(ws, 'kept'), { recursive: true });
cpSync(join(repo, 'sample'), ws, { recursive: true });
mkdirSync(join(ws, 'notes'), { recursive: true });
writeFileSync(join(ws, 'notes', 'notes.json'), '[]\n');
writeFileSync(join(ws, 'kept', 'paper.pdf'), pdf());
writeFileSync(join(ws, 'kept', 'quiet.wav'), silence(3));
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

let server;
async function startHub() {
  const hubd = process.env.HUBD || join(repo, 'server-cpp', process.platform === 'win32' ? 'hubd.exe' : 'hubd');
  if (!existsSync(hubd)) throw new Error(`no server at ${hubd}: build it first (cd server-cpp && make)`);
  server = spawn(hubd, [ws, '--port', String(port), '--www', hubDir, '--state', join(work, 'state'), '--workspaces', join(work, 'workspaces')], { stdio: 'ignore' });
  for (let i = 0; i < 50; i++) { try { if ((await fetch(base + '/')).ok) return; } catch { /* not yet */ } await new Promise((ok) => setTimeout(ok, 200)); }
  throw new Error('the hub did not start');
}
async function stopHub() {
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
const errors = [];
// An iPhone's browser as it names itself: the reader then reads a kept file into memory before showing it, as it does on
// WebKit (keptBlob in app.js). Chromium still does the work; what is tried is the reader's way through.
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.4 Mobile/15E148 Safari/604.1';
async function run(name, userAgent, roomToo) {
  label = name;
  rmSync(join(work, 'state'), { recursive: true, force: true });
  await startHub();
  await fetch(base + '/api/config', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ tags: [{ tag: 'reading', ts: 1, items: [{ target: 'kept/paper.pdf' }] }] }) });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'allow', ...(userAgent ? { userAgent } : {}) });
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
  const pageFrame = async (want) => { for (let i = 0; i < 40; i++) { const f = p.frames().find((x) => x.url().includes('/raw/kept/')); const t = f && await f.evaluate(() => document.body?.innerText || '').catch(() => ''); if (t && want.test(t)) return { t, origin: await f.evaluate(() => origin).catch(() => '?') }; await p.waitForTimeout(250); } return null; };
  await p.goto(base + '/?doc=' + encodeURIComponent('kept/song.html'));
  let song = await pageFrame(/Drawn by its player/);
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
  check(before?.skin === 'dots' && before.bg === 'rgb(255, 255, 252)', `a Gauntlet page uploaded without its styles is given the workbook's, in its Dots skin (${JSON.stringify(before)})`);
  await p.evaluate(() => { const s = document.querySelector('#panes .pageLook select'); s.value = 'classic'; s.dispatchEvent(new Event('change')); });
  await p.evaluate(() => { const b = document.querySelector('#panes .pageLook button'); if (b.getAttribute('aria-pressed') !== 'true') b.click(); });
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
  // A file of links: its gallery, kept with it, from this device; the media it shows are asked of their sites (here
  // unreachable, so only that they are asked for is looked at).
  await opens('kept/saved.json', () => document.querySelector('#panes iframe.cards') || [...document.querySelectorAll('#panes button')].some((b) => /Show the pictures and media/.test(b.textContent)), 'a kept file of links offers its gallery');
  await p.evaluate(() => [...document.querySelectorAll('#panes button')].find((b) => /Show the pictures and media/.test(b.textContent))?.click());
  const galleryFrame = async () => { for (let i = 0; i < 40; i++) { const f = p.frames().find((x) => x.url().includes('/cards/')); const t = f && await f.evaluate(() => document.body?.innerText || '').catch(() => ''); if (t && /A saved clip/.test(t)) return { t, origin: await f.evaluate(() => origin) }; await p.waitForTimeout(250); } return null; };
  const g = await galleryFrame();
  check(!!g && /A saved picture/.test(g.t) && g.origin === 'null', `and its gallery opens from this device, its cards named, the page still a stranger to the reader (origin ${g?.origin})`);
  await p.goto(base + '/?doc=' + encodeURIComponent('kept/song.html'));
  song = await pageFrame(/Drawn by its player/);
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
    const said = await q.waitForFunction(() => /no room left/.test(document.getElementById('net')?.innerText || '') && document.getElementById('net').innerText, null, { timeout: 15000 }).then((h) => h.jsonValue(), () => '');
    const line = await q.evaluate((w) => [...document.querySelectorAll('#settings .sub')].find((d) => d.textContent.includes(' ' + w + ' copied'))?.textContent || '', what);
    const brief = await q.evaluate(() => document.getElementById('netBrief').textContent);
    check(/no room left to keep “(photo\.png|quiet\.wav)”/.test(said) && /^0 of 1/.test(line) && /No room left/.test(brief), `when ${how}: nothing counted as kept, the settings say there is no room, the line over the list too (${JSON.stringify({ said: said.split('\n').find((l) => /no room/.test(l)), line, brief })})`);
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
    'paper.pdf': pdf(),
    'photo.png': Buffer.from(PNG, 'base64'),
    'clash.png': Buffer.from(PNG, 'base64'),
    'same.wav': silence(1),
  };
  await start('README.md');
  await p.setInputFiles('#fileInput', Object.entries(files).map(([n, buffer]) => ({ name: n, mimeType: n.endsWith('.md') ? 'text/markdown' : n.endsWith('.pdf') ? 'application/pdf' : n.endsWith('.wav') ? 'audio/wav' : 'image/png', buffer })));
  // What waits to be sent, as the reader keeps it (its "pending" list, in the store the page reads at start).
  const waiting = () => p.evaluate(async () => { const { store } = await import('/local.js'); return (store.get('pending:' + store.get('hub:config')?.root) || []).map((f) => f.path).sort(); });
  for (let i = 0; i < 60 && (await waiting()).length < 5; i++) await p.waitForTimeout(250);
  check((await waiting()).length === 5, `five files added with the hub off are held to be sent (${(await waiting()).join(', ')})`);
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
  await until(() => /2 photos/.test(document.querySelector('#gate h2')?.textContent || ''));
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
  } catch { check(false, 'with the hub off, after a reload, the scanned PDF opens and its recognised words are its text  [' + ((await p.evaluate(() => document.getElementById('panes')?.innerText.slice(0, 160)).catch(() => '')) || '').replace(/\s+/g, ' ') + ']'); }

  // The hub back: the PDF is sent by itself, the words in it as they were made here.
  await startHub();
  for (let i = 0; i < 160 && !onHub('Offline scan.pdf'); i++) await p.waitForTimeout(250);
  const offline = onHub('Offline scan.pdf') ? await pdfWords(join(ws, 'inbox', 'Offline scan.pdf')) : { n: 0, text: '' };
  check(offline.n === 2 && /next free slot/i.test(offline.text), `once the hub is back, the PDF scanned offline is on it, with its words (${offline.n} pages)`);
  await ctx.close();
  await stopHub();
  rmSync(join(ws, 'inbox'), { recursive: true, force: true });
}
try {
  await scanned('[scanned] ', null);
  await scanned('[scanned, as an iPhone] ', IPHONE);
  await addedOffline('[added offline] ', null);
  await addedOffline('[added offline, as an iPhone] ', IPHONE);
  await run('', null);
  await run('[as an iPhone] ', IPHONE);
  label = '';
  await outOfRoom();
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
