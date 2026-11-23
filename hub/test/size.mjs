// The real size (MIGRATION-READINESS.md, G7): a scratch workspace made with a hub's own counts (as hub-counts.mjs
// prints them: numbers only), then Organize opened, filtered, sorted and applied on it in Chromium at a phone's size
// with the processor slowed four times, each step timed against a bar; the hub's limits looked at after the
// migration; and a plan that would pass a limit refused before Apply, saying why.
//   node test/size.mjs                    the counts below (the user's, 23 November 2026)
//   HUB_SIZE=<file.json> node test/size.mjs   another hub's counts
//   HUBD=<path>  another copy of the server    HUBD_ARGS="--profile small"  the Raspberry Pi's limits
//   HUB_TEST_PORT  off 4431    SLOW=1  no slowing (to compare)
// Every file is small (a few hundred bytes): what is measured is the number of things, not their bytes. Notes are
// made up. Nothing of data/ is read.
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { pbkdf2Sync } from 'node:crypto';
import { crc32 } from 'node:zlib';
import { fileURLToPath } from 'node:url';

const hubDir = join(dirname(fileURLToPath(import.meta.url)), '..'), repo = join(hubDir, '..'), win = process.platform === 'win32';
const work = join(repo, 'server-cpp', 'build', 'size-test'), ws = join(work, 'ws'), state = join(work, 'state'), spaces = join(work, 'workspaces');
const port = Number(process.env.HUB_TEST_PORT || 4431), base = `http://localhost:${port}`;
const SIZE = process.env.HUB_SIZE ? JSON.parse(readFileSync(process.env.HUB_SIZE, 'utf8')) : {
  files: 2434, topFolders: 62, foldersDeep: 8, mostFilesInOneFolder: 199, tags: 14, tagItems: 146, collections: 12, sheets: 0, locks: 3, notes: 112, detailsLines: 20,
  byEnding: { md: 401, html: 336, pdf: 252, png: 247, jpg: 225, epub: 204, mp3: 165, aif: 70, tsx: 69, css: 66, js: 60, json: 50 },
};
const RATE = process.env.SLOW === '1' ? 1 : 4;
// The bars, in milliseconds, at a phone's size with the processor slowed four times: what a press may take before it
// reads as stuck. About three times what was measured on 23 November 2026 (TODO.md, "Ready to migrate", G7).
const BARS = { start: 6000, open: 2000, filter: 1000, sort: 500, scroll: 500, folders: 1500, changes: 1500, apply: 20000, after: 6000 };

let bad = 0;
const lines = [];
const check = (ok, text) => { if (!ok) bad++; console.log((ok ? 'ok    ' : 'FAIL  ') + text); };
const timed = (name, ms) => { lines.push([name, Math.round(ms)]); check(ms <= BARS[name], `${name}: ${Math.round(ms)} ms (at most ${BARS[name]})`); };

// ---- the workspace ---------------------------------------------------------------------------
// A zip with nothing packed (stored), enough for a book the hub reads.
function zip(entries) {
  const parts = [], dir = [];
  let at = 0;
  for (const [name, text] of entries) {
    const n = Buffer.from(name), d = Buffer.from(text), h = Buffer.alloc(30), c = Buffer.alloc(46), crc = crc32(d);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt32LE(crc, 14); h.writeUInt32LE(d.length, 18); h.writeUInt32LE(d.length, 22); h.writeUInt16LE(n.length, 26);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt32LE(crc, 16); c.writeUInt32LE(d.length, 20); c.writeUInt32LE(d.length, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(at, 42);
    parts.push(h, n, d); dir.push(c, n); at += 30 + n.length + d.length;
  }
  const cd = Buffer.concat(dir), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, cd, end]);
}
const page1 = (t) => `<?xml version="1.0" encoding="utf-8"?>\n<html xmlns="http://www.w3.org/1999/xhtml"><head><title>${t}</title></head><body><h1>${t}</h1><p>Words of ${t}.</p></body></html>\n`;
const book = (i) => zip([['mimetype', 'application/epub+zip'], ['META-INF/container.xml', '<container><rootfiles><rootfile full-path="OEBPS/content.opf"/></rootfiles></container>'],
  ['OEBPS/content.opf', `<package><metadata><dc:title>Book ${i}</dc:title></metadata><manifest><item id="c0" href="ch0.xhtml" media-type="application/xhtml+xml"/><item id="c1" href="ch1.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="c0"/><itemref idref="c1"/></spine></package>`],
  ['OEBPS/ch0.xhtml', page1(`Book ${i}, chapter one`)], ['OEBPS/ch1.xhtml', page1(`Book ${i}, chapter two`)]]);
const bodyOf = (ext, i) => {
  if (ext === 'md') return `# Paper ${i}\n\nSome words of paper ${i}, to be found.\n\n## A part\n\nMore of it.\n`;
  if (ext === 'html') return `<!doctype html><title>Page ${i}</title><h1>Page ${i}</h1><p>Words of page ${i}.</p>\n`;
  if (ext === 'pdf') return `%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF ${i}\n`;
  if (ext === 'epub') return book(i);
  if (ext === 'json') return `{ "n": ${i} }\n`;
  if (['tsx', 'css', 'js', 'txt'].includes(ext)) return `/* file ${i} */\n`;
  return Buffer.from(`not a real ${ext}, number ${i}\n`);   // sound and pictures: never opened here, only listed
};
const LOCKED = [], PASSWORD = 'open sesame';
function makeWorkspace() {
  rmSync(work, { recursive: true, force: true });
  mkdirSync(join(ws, 'notes'), { recursive: true });
  writeFileSync(join(ws, 'notes', 'notes.json'), '[]');
  writeFileSync(join(ws, 'FRONTPAGE.md'), '# The real size\n\nA scratch hub.\n');
  // The endings, as counted; what the counts leave unnamed is plain text.
  const kinds = [];
  for (const [ext, n] of Object.entries(SIZE.byEnding)) for (let i = 0; i < n; i++) kinds.push(ext);
  while (kinds.length < SIZE.files - 1 - SIZE.locks) kinds.push('txt');   // less the front page, and each locked folder's
  kinds.length = SIZE.files - 1 - SIZE.locks;
  // Shuffled the same every time, so folders hold a mix.
  let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  for (let i = kinds.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [kinds[i], kinds[j]] = [kinds[j], kinds[i]]; }
  // The folders: the first holds the most there is in one folder; the second goes as deep as the hub does; the rest
  // share what is left, each with two inner folders.
  const tops = Array.from({ length: SIZE.topFolders }, (_, i) => `Folder ${String(i + 1).padStart(2, '0')} of things`);
  const paths = [];
  let k = 0;
  const put = (dir, n) => { mkdirSync(join(ws, dir), { recursive: true }); for (let i = 0; i < n && k < kinds.length; i++, k++) { const p = `${dir}/${String(k).padStart(4, '0')} thing.${kinds[k]}`; writeFileSync(join(ws, p), bodyOf(kinds[k], k)); paths.push(p); } };
  put(tops[0], SIZE.mostFilesInOneFolder);
  let deep = tops[1];
  for (let d = 1; d < SIZE.foldersDeep; d++) { deep += `/level ${d + 1}`; put(deep, 3); }
  const left = kinds.length - k, each = Math.max(1, Math.floor(left / (tops.length - 1) / 3));
  for (const t of tops.slice(1)) { put(t, each); put(`${t}/first part`, each); put(`${t}/second part`, each); }
  while (k < kinds.length) put(tops[2] + '/the rest', Math.min(150, kinds.length - k));
  for (let i = 0; i < SIZE.locks; i++) LOCKED.push(tops[tops.length - 1 - i]);
  // Each locked folder's front page links to the next one's: they are unlocked in one visit (what is unlocked is
  // forgotten when the page is loaded again), going from one to the next by the link.
  LOCKED.forEach((t, i) => { writeFileSync(join(ws, t, 'FRONTPAGE.md'), `# ${t}\n\nLocked.\n\n${LOCKED[i + 1] ? `[the next](../${encodeURIComponent(LOCKED[i + 1])}/FRONTPAGE.md)\n` : ''}`); paths.push(`${t}/FRONTPAGE.md`); });
  return { tops, paths };
}

// ---- the hub ---------------------------------------------------------------------------------
let server;
async function startHub() {
  const hubd = process.env.HUBD || join(repo, 'server-cpp', win ? 'hubd.exe' : 'hubd');
  if (!existsSync(hubd)) throw new Error(`no server at ${hubd}: build it first (cd server-cpp && make)`);
  server = spawn(hubd, [ws, '--port', String(port), '--www', hubDir, '--state', state, '--workspaces', spaces, ...(process.env.HUBD_ARGS || '').split(' ').filter(Boolean)], { stdio: ['ignore', 'pipe', 'pipe'] });
  server.log = ''; server.stdout.on('data', (d) => (server.log += d)); server.stderr.on('data', (d) => (server.log += d));
  for (let i = 0; i < 100; i++) { try { if ((await fetch(base + '/')).ok) return; } catch { /* not yet */ } await new Promise((ok) => setTimeout(ok, 200)); }
  throw new Error('the hub did not start: ' + server.log.slice(-400));
}
const api = async (path, method = 'GET', body) => { const r = await fetch(base + path, { method, headers: body ? { 'Content-Type': 'application/json', 'X-Hub-Reader': '6' } : {}, body: body && JSON.stringify(body) }); const t = await r.text(); if (!r.ok) throw new Error(`${method} ${path}: ${r.status} ${t.slice(0, 200)}`); return t ? JSON.parse(t) : null; };

async function fill({ tops, paths }) {
  // The tags, the old collections, the locks, made-up notes and details, as many as counted.
  const open = paths.filter((p) => !LOCKED.some((t) => p.startsWith(t + '/')));
  const tags = [];
  let at = 0;
  for (let i = 0; i < SIZE.tags; i++) { const n = Math.floor(SIZE.tagItems / SIZE.tags) + (i < SIZE.tagItems % SIZE.tags ? 1 : 0); tags.push({ tag: `was-tag-${i + 1}`, ts: 1, items: open.slice(at, at + n).map((p) => ({ label: p.split('/').pop(), target: p.split('/').map(encodeURIComponent).join('/'), ts: 1 })) }); at += n; }
  const collections = Array.from({ length: SIZE.collections }, (_, i) => ({ id: 'was' + i, name: `Old collection ${i + 1}`, ts: 1, ...(i % 4 === 3 ? { parent: 'was' + (i - 1) } : {}), items: open.slice(300 + i * 9, 300 + i * 9 + 8).map((p) => ({ target: p.split('/').map(encodeURIComponent).join('/'), ts: 1 })) }));
  const salt = Buffer.from('saltsaltsaltsalt').toString('base64'), hash = pbkdf2Sync(PASSWORD, Buffer.from(salt, 'base64'), 100000, 32, 'sha256').toString('base64');
  const c = await api('/api/config');
  await api('/api/config', 'PUT', { base: c.rev, tags, collections, locks: Object.fromEntries(LOCKED.map((t) => [t, { salt, hash }])) });
  const md = open.filter((p) => p.endsWith('.md'));
  for (let i = 0; i < SIZE.notes; i++) await api('/api/notes', 'POST', { doc: md[i % md.length], quote: i % 3 ? 'Some words' : '', text: i % 5 || !(i % 3) ? `A made-up note, number ${i}` : '' });
  const sound = open.filter((p) => /\.(mp3|aif)$/.test(p)).slice(0, SIZE.detailsLines);
  if (sound.length) await api('/api/meta', 'PUT', { items: sound.map((p, i) => ({ path: p, read: { title: `Track ${i}`, artist: 'Someone', album: 'An album', track: i + 1 } })) });
  return { tops, open };
}

// ---- the measuring ---------------------------------------------------------------------------
const until = (p, fn, arg, timeout = 60000) => p.waitForFunction(fn, arg, { timeout });
async function main() {
  const made = makeWorkspace();
  await startHub();
  const { tops } = await fill(made);
  const listed = (await api('/api/docs')).length;
  console.log(`the scratch hub: ${made.paths.length + 1} files in ${tops.length} top folders, ${SIZE.tags} tags of ${SIZE.tagItems}, ${SIZE.collections} collections, ${LOCKED.length} locks, ${SIZE.notes} notes; the hub lists ${listed} things; the processor slowed ${RATE} times`);
  let browser;
  for (const t of [process.env.HUB_TEST_BROWSER && { executablePath: process.env.HUB_TEST_BROWSER }, { channel: 'chrome' }, { channel: 'msedge' }, {}].filter(Boolean)) { try { browser = await chromium.launch({ headless: true, ...t }); break; } catch { /* the next */ } }
  if (!browser) throw new Error('no browser found: install Chrome, or name one with HUB_TEST_BROWSER=<path>');
  const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  const cdp = await ctx.newCDPSession(p);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: RATE });
  await p.addInitScript(() => { try { localStorage.setItem('hub:view', JSON.stringify({ ...(JSON.parse(localStorage.getItem('hub:view') || '{}')), phoneFull: false })); } catch { /* as it is */ } });
  const clock = async (fn) => { const t = Date.now(); await fn(); return Date.now() - t; };

  timed('start', await clock(async () => { await p.goto(base + '/'); await until(p, () => document.querySelector('.pane.active article') && document.querySelector('#tree .file, #tree summary, #tree details')); }));
  // The locked folders opened on this device, as the user's would be to migrate them.
  for (const [i, t] of LOCKED.entries()) {
    if (i === 0) await p.goto(base + '/?doc=' + encodeURIComponent(t + '/FRONTPAGE.md'));
    else await p.evaluate(() => [...document.querySelectorAll('.pane.active article a')].find((a) => a.textContent === 'the next').click());
    await until(p, (name) => document.querySelector('.pane.active .lockbox h2')?.textContent.includes(name) && document.querySelector('.pane.active .lockbox input[type=password]'), t);
    await p.fill('.pane.active .lockbox input[type=password]', PASSWORD);
    await p.evaluate(() => document.querySelector('.pane.active .lockbox button.main').click());
    await until(p, () => !document.querySelector('.pane.active .lockbox') && document.querySelector('.pane.active article h1'));
  }
  const settings = async () => { if (await p.evaluate(() => document.getElementById('settings').hidden)) await p.evaluate(() => document.getElementById('settingsBtn').click()); await until(p, () => [...document.querySelectorAll('#hubsBox button')].some((b) => /^organize…/.test(b.textContent))); };
  await settings();
  const total = () => p.evaluate(() => Number(/([\d,]+) files?/.exec(document.querySelector('#organize .orgCount')?.textContent || '')?.[1]?.replace(/,/g, '') || 0));
  timed('open', await clock(async () => { await p.evaluate(() => [...document.querySelectorAll('#hubsBox button')].find((b) => /^organize…/.test(b.textContent)).click()); await until(p, () => document.querySelectorAll('#organize .orgSpace > .orgRow').length > 5); }));
  await until(p, () => !/sizes:/.test(document.querySelector('#organize .orgCount').textContent), undefined, 120000);
  const all = await total();
  check(all >= SIZE.files - 5, `Organize's table has every file (${all} of ${SIZE.files})`);
  const drawn = await p.evaluate(() => document.querySelectorAll('#organize .orgSpace > .orgRow').length);
  check(drawn < 80, `only the lines in sight are drawn (${drawn})`);
  const find = '#organize .orgBar input[type="search"]';
  timed('filter', await clock(async () => { await p.fill(find, 'Folder 07'); await until(p, () => { const r = [...document.querySelectorAll('#organize .orgSpace > .orgRow')]; return r.length > 0 && r.every((x) => x.dataset.path.startsWith('Folder 07 ')) && /^\d+ of /.test(document.querySelector('#organize .orgCount').textContent); }); }));
  await p.fill(find, '');
  await until(p, () => document.querySelectorAll('#organize .orgSpace > .orgRow').length > 5 && !/^\d+ of /.test(document.querySelector('#organize .orgCount').textContent));
  timed('sort', await clock(async () => { await p.evaluate(() => document.querySelector('#organize .orgHead .orgSort[data-col="name"]').click()); await until(p, () => document.querySelector('#organize .orgHead .orgSort[data-col="name"]').getAttribute('aria-sort')); }));
  timed('scroll', await clock(async () => { const first = await p.evaluate(() => { const s = document.querySelector('#organize .orgSpace').parentElement; const f = document.querySelector('#organize .orgSpace > .orgRow').dataset.path; s.scrollTop = s.scrollHeight; return f; }); await until(p, (f) => { const r = document.querySelectorAll('#organize .orgSpace > .orgRow'); return r.length > 3 && ![...r].some((x) => x.dataset.path === f); }, first); }));
  const tab = (name) => p.evaluate((n) => [...document.querySelectorAll('#organize .orgTab')].find((b) => b.textContent.startsWith(n)).click(), name);

  // A plan past a limit: every file under one tag (2000 at once is the most picked: the first 2000 by name, then the
  // last 2000), which the hub would cut at 2000 without a word. Refused before Apply, saying why.
  if (all > 2000) {
    const pickAll = async () => { await p.evaluate(() => { const b = document.querySelector('#organize input[aria-label="Pick every line shown"]'); b.scrollIntoView(); if (!b.checked) b.click(); }); await until(p, () => /2000 picked/.test(document.querySelector('#organize .orgSelBar')?.textContent || ''), null, 15000).catch(async (e) => { console.log('      ' + JSON.stringify(await p.evaluate(() => ({ bar: document.querySelector('#organize .orgSelBar')?.textContent, count: document.querySelector('#organize .orgCount')?.textContent, box: !!document.querySelector('#organize input[aria-label="Pick every line shown"]'), tab: document.querySelector('#organize .orgTab.on')?.textContent })))); throw e; }); };
    const tagThem = async () => { await p.evaluate(() => [...document.querySelectorAll('#organize .orgSelBar button')].find((b) => b.textContent === 'Tag…').click()); await until(p, () => document.querySelector('#gate:not([hidden]) input')); await p.fill('#gate input', 'everything'); await p.evaluate(() => [...document.querySelectorAll('#gate button.main')].find((b) => b.textContent === 'Put on them').click()); await until(p, () => document.getElementById('gate').hidden); };
    await pickAll();
    check(await p.evaluate(() => /the most at once/.test(document.querySelector('#organize .orgSelBar b').textContent)), 'every line picked: 2000 are, and the bar says that is the most at once');
    await tagThem();
    await p.evaluate(() => [...document.querySelectorAll('#organize .orgSelBar button')].find((b) => b.textContent === 'Clear').click());
    await p.evaluate(() => document.querySelector('#organize .orgHead .orgSort[data-col="name"]').click());
    await until(p, () => document.querySelector('#organize .orgHead .orgSort[data-col="name"]').getAttribute('aria-sort') === 'descending');
    await pickAll();
    await tagThem();
    const before = await api('/api/config');
    await tab('Changes');
    await until(p, () => document.querySelector('#organize .orgOver') || [...document.querySelectorAll('#organize .orgBody button.main')].some((b) => /^Apply/.test(b.textContent)));
    const over = await p.evaluate(() => ({ text: document.querySelector('#organize .orgOver')?.textContent || '', off: [...document.querySelectorAll('#organize .orgBody button.main')].find((b) => /^Apply/.test(b.textContent))?.disabled }));
    check(/#everything would hold [\d,]+ things: a tag holds at most 2,000/.test(over.text) && over.off === true, `a plan past a limit is refused before Apply, and says why (“${over.text.slice(0, 160)}”)`);
    const after = await api('/api/config');
    check(after.rev === before.rev, 'nothing was written to the hub for it');
    // The draft thrown away, to go on with the migration itself.
    await p.evaluate(() => [...document.querySelectorAll('#organize .orgBody button.danger')].find((b) => /Throw the draft away/.test(b.textContent)).click());
    await until(p, () => [...document.querySelectorAll('#gate button.danger')].some((b) => /Throw it away/.test(b.textContent)));
    await p.evaluate(() => [...document.querySelectorAll('#gate button.danger')].find((b) => /Throw it away/.test(b.textContent)).click());
    await until(p, () => document.getElementById('gate').hidden && !document.querySelector('#organize .orgOver'));
  }

  // The migration: every top folder confirmed as a tag, then Apply.
  timed('folders', await clock(async () => { await tab('Folders'); await until(p, (n) => document.querySelectorAll('#organize .orgFolder').length >= n, tops.length, 15000).catch(async (e) => { console.log('      ' + JSON.stringify(await p.evaluate(() => ({ n: document.querySelectorAll('#organize .orgFolder').length, names: [...document.querySelectorAll('#organize .orgFolder b')].map((b) => b.textContent.slice(7, 9)).join(' ') })))); throw e; }); }));
  const t0 = Date.now();
  const names = await p.evaluate(() => [...document.querySelectorAll('#organize .orgFolder b')].map((b) => b.textContent));
  for (const f of names) {
    await p.evaluate((name) => { const row = [...document.querySelectorAll('#organize .orgFolder')].find((r) => r.querySelector('b').textContent === name); const box = [...row.querySelectorAll('label.checkRow')].find((l) => /confirmed/.test(l.textContent))?.querySelector('input'); if (box && !box.checked) box.click(); }, f);
    await until(p, (name) => { const row = [...document.querySelectorAll('#organize .orgFolder')].find((r) => r.querySelector('b').textContent === name); return [...row.querySelectorAll('label.checkRow')].find((l) => /confirmed/.test(l.textContent))?.querySelector('input').checked; }, f);
  }
  lines.push(['confirm each folder (mean)', Math.round((Date.now() - t0) / names.length)]);
  console.log(`      ${names.length} folders confirmed, ${Math.round((Date.now() - t0) / names.length)} ms each`);
  timed('changes', await clock(async () => { await tab('Changes'); await until(p, () => [...document.querySelectorAll('#organize .orgBody button.main')].some((b) => /^Apply/.test(b.textContent) && !b.disabled)); }));
  check(!(await p.evaluate(() => document.querySelector('#organize .orgOver'))), 'the migration itself is within the limits: nothing refused');
  timed('apply', await clock(async () => {
    await p.evaluate(() => [...document.querySelectorAll('#organize .orgBody button.main')].find((b) => /^Apply/.test(b.textContent)).click());
    await until(p, () => /^Applied/.test(document.querySelector('#organize .orgBody h4')?.textContent || '') || /^Stopped/.test(document.querySelector('#organize .orgApplying')?.textContent || ''), undefined, 300000);
  }));
  const said = await p.evaluate(() => (document.querySelector('#organize .orgApplying')?.textContent || '') + ' ' + (document.querySelector('#organize .orgBody h4')?.textContent || ''));
  check(/Applied/.test(said) && !/Stopped/.test(said), `applied (${said.trim().slice(0, 160)})`);

  // The hub after it, against its limits (hub.cpp; server-cpp/API.md).
  const c = await api('/api/config'), items = (c.tags || []).reduce((n, g) => n + (g.items || []).length, 0), most = Math.max(0, ...(c.tags || []).map((g) => (g.items || []).length));
  const size = (f) => { try { return statSync(join(ws, f)).size; } catch { return 0; } };
  const answer = Buffer.byteLength(JSON.stringify(c));
  console.log(`      after: ${c.tags.length} tags holding ${items} things (the largest ${most}), ${c.collections.length} collections; hub.json ${size('hub.json')} bytes, .hub.tags.json ${size('.hub.tags.json')} bytes; GET /api/config ${answer} bytes`);
  check(c.tags.length <= 2000 && items <= 40000 && most <= 2000, `the tags within the hub's limits: ${c.tags.length} of 2000, ${items} things of 40,000, the largest ${most} of 2000`);
  check(c.collections.length <= 500, `the collections within theirs: ${c.collections.length} of 500`);
  check(size('hub.json') < 1024 * 1024 && answer < 1024 * 1024, `the settings under the megabyte a request may be: hub.json ${size('hub.json')}, an answer ${answer}`);
  const tagOf = (t) => t.replace(/ /g, '-').toLowerCase();   // as the reader names a folder's tag
  check(tops.every((t) => c.tags.some((g) => g.tag.toLowerCase() === tagOf(t) && g.items.some((i) => decodeURIComponent(i.target) === t + '/'))), 'every top folder is a tag holding it');
  check(LOCKED.every((t) => Object.keys(c.tagLocks || {}).some((k) => k.toLowerCase() === tagOf(t))), 'each locked folder’s tag is locked');
  await api('/api/lock', 'POST', {});   // this computer is one device: what the page unlocked is shut again, as it was when counted
  const now = (await api('/api/docs')).length;
  check(now === listed, `the hub lists to a device that has unlocked nothing what it listed before (${listed}, ${now})`);
  lines.push(['tags after', c.tags.length], ['things under tags after', items], ['hub.json bytes', size('hub.json')], ['.hub.tags.json bytes', size('.hub.tags.json')], ['GET /api/config bytes', answer]);
  // The reader started again on the migrated hub, and a Kind's page.
  await p.evaluate(() => document.querySelector('#organize .orgClose')?.click());
  timed('after', await clock(async () => { await p.goto(base + '/?doc=' + encodeURIComponent('kind:document/')); await until(p, () => document.querySelector('.pane.active .kindPage details.inboxFolder, .pane.active article .kindSays')); }));
  check(errors.length === 0, `no script error on the way (${errors.slice(0, 3).join(' | ')})`);
  await browser.close();
}
try { await main(); } catch (e) { bad++; console.log('FAIL  ' + (e?.stack || e)); if (server) console.log(server.log.slice(-600)); }
finally { server?.kill(); }
console.log('\n' + lines.map(([k, v]) => `${k}\t${v}`).join('\n'));
console.log(bad ? `\n${bad} failed` : '\nall passed');
process.exit(bad ? 1 : 0);
