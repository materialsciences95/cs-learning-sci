// Chordbook, an app of the hub (hub/apps/chordbook.html, built by hub/apps/chordbook/build.mjs), against the real
// server on a scratch copy of the sample, with the hub's process stopped and started again:
//   - served as a stranger (CSP_APP), drawn in its frame with no error, nothing of its own stored
//   - a song made is saved on the hub, in Apps/Chordbook/chordbook.json (Chordbook's own backup's shape)
//   - "HTML" saves the song on the hub as Apps/Chordbook/Songs/<name>.html, a page whose player the hub trusts, and
//     the Studio's Songs lists it
//   - with the hub's process stopped: the app opens from what this device kept, shows the library, takes a new song,
//     says it is kept on this device, and sends it when the hub is back
// As a computer and as an iPhone by its name, at a phone's size.
//
//   node test/chordbook.mjs     (needs server-cpp/hubd built, and a Chromium: see test/browser.mjs)
// HUB_TEST_PORT moves it off 4433; HUB_TEST_SHOTS=<folder> leaves pictures there.
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { barsOut } from './phone-bars.mjs';

const here = dirname(fileURLToPath(import.meta.url)), hubDir = resolve(here, '..'), repo = resolve(hubDir, '..');
const work = join(repo, 'server-cpp', 'build', 'chordbook-test'), ws = join(work, 'ws');
const port = Number(process.env.HUB_TEST_PORT || 4433), base = `http://localhost:${port}`;
const shots = process.env.HUB_TEST_SHOTS || '';
const results = [];
let label = '';
const check = (ok, what) => { results.push((ok ? 'ok    ' : 'FAIL  ') + label + what); console.log(results.at(-1)); };

let server;
async function startHub() {
  const hubd = process.env.HUBD || join(repo, 'server-cpp', process.platform === 'win32' ? 'hubd.exe' : 'hubd');
  if (!existsSync(hubd)) throw new Error(`no server at ${hubd}: build it first (cd server-cpp && make)`);
  server = spawn(hubd, [ws, '--port', String(port), '--www', hubDir, '--state', join(work, 'state'), '--workspaces', join(work, 'workspaces'), '--index-settle', '0'], { stdio: 'ignore' });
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
const hubFile = async (path) => { const r = await fetch(base + '/raw/' + path.split('/').map(encodeURIComponent).join('/'), { cache: 'no-store' }); return r.ok ? r : null; };
const waitFor = async (fn, ms = 20000) => { for (const end = Date.now() + ms; Date.now() < end;) { const v = await fn(); if (v) return v; await new Promise((ok) => setTimeout(ok, 250)); } return null; };

let browser;
for (const t of [process.env.HUB_TEST_BROWSER && { executablePath: process.env.HUB_TEST_BROWSER }, { channel: 'chrome' }, {}].filter(Boolean)) {
  try { browser = await chromium.launch({ headless: true, ...t }); break; } catch { /* the next */ }
}
if (!browser) throw new Error('no browser found');
barsOut(browser);
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.4 Mobile/15E148 Safari/604.1';

async function run(name, phone) {
  label = name + ': ';
  rmSync(work, { recursive: true, force: true });
  mkdirSync(ws, { recursive: true });
  cpSync(join(repo, 'sample'), ws, { recursive: true });
  mkdirSync(join(ws, 'notes'), { recursive: true });
  writeFileSync(join(ws, 'notes', 'notes.json'), '[]\n');
  await startHub();
  const ctx = await browser.newContext({ serviceWorkers: 'allow', ...(phone ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, userAgent: IPHONE } : { viewport: { width: 1400, height: 900 } }) });
  const p = await ctx.newPage(), errors = [];
  p.on('pageerror', (e) => errors.push('reader: ' + e.message));
  p.on('frameattached', (f) => f.page().on('console', (m) => { if (m.type() === 'error' && !/Content Security Policy|Failed to load resource/.test(m.text())) errors.push('console: ' + m.text()); }));
  const until = (fn, arg, timeout = 20000) => p.waitForFunction(fn, arg, { timeout });
  const start = async (doc) => { await p.goto(base + (doc ? '/?doc=' + encodeURIComponent(doc) : '/')); await until(() => document.querySelector('#tree .file, #tree summary')); };
  const app = async () => {
    await until(() => document.querySelector('iframe.hubApp[data-app="chordbook"]'));
    const f = await (await p.$('iframe.hubApp[data-app="chordbook"]')).contentFrame();
    await f.waitForFunction(() => [...document.querySelectorAll('button')].some((b) => /New Song/.test(b.textContent)) && document.getElementById('hubLine'), null, { timeout: 20000 });
    return f;
  };
  const line = (f) => f.evaluate(() => document.getElementById('hubLine')?.textContent || '');
  const newSong = async (f, title) => {
    await f.evaluate(() => [...document.querySelectorAll('button')].find((b) => /New Song/.test(b.textContent)).click());
    await f.fill('input[placeholder="Enter song name..."]', title);
    await f.press('input[placeholder="Enter song name..."]', 'Enter');
  };
  const shot = async (file) => { if (shots) { mkdirSync(shots, { recursive: true }); await p.screenshot({ path: join(shots, file) }); } };
  try {
    await start();
    await p.evaluate(() => navigator.serviceWorker.ready);
    if (!(await p.evaluate(() => !!navigator.serviceWorker.controller))) await start();

    const r = await fetch(base + '/apps/chordbook.html');
    const csp = r.headers.get('content-security-policy') || '';
    check(r.ok && /sandbox allow-scripts/.test(csp) && !/allow-same-origin/.test(csp), 'served as a stranger (a sandbox without allow-same-origin)');

    await start('app:chordbook');
    let f = await app();
    check(true, 'drawn in its frame: its song list, and the line saying where its things are');
    check(await f.evaluate(() => { try { return localStorage.length === 0 && typeof indexedDB === 'object'; } catch { return false; } }), 'its localStorage is one in memory (the real one is not a stranger\'s)');
    await newSong(f, 'Hub Song');
    const saved = await waitFor(async () => { const x = await hubFile('Apps/Chordbook/chordbook.json'); return x && (await x.text()).includes('Hub Song') && x; });
    check(!!saved, 'a song made is saved on the hub in Apps/Chordbook/chordbook.json');
    const file = JSON.parse(await (await hubFile('Apps/Chordbook/chordbook.json')).text());
    check(file.version === '3.1' && Array.isArray(file.songs) && Array.isArray(file.leads) && typeof file.timestamp === 'string' && !file.appState.some((s) => s.key === 'currentSongId' || s.key === 'selectedTheme'),
      'the file is Chordbook\'s own backup (3.1), with no setting of this device in it');
    await f.waitForFunction(() => /Saved on the hub/.test(document.getElementById('hubLine').textContent), null, { timeout: 10000 }).catch(() => {});
    check(/Saved on the hub/.test(await line(f)), `it says so (${await line(f)})`);

    // A song open: export it as HTML.
    await f.waitForFunction(() => [...document.querySelectorAll('button')].some((b) => b.textContent.trim() === 'HTML'), null, { timeout: 10000 });
    await f.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'HTML').click());
    const page = await waitFor(() => hubFile('Apps/Chordbook/Songs/Hub-Song.html'));
    check(!!page && /sandbox allow-scripts/.test(page.headers.get('content-security-policy') || '') && /script-src 'sha256-/.test(page.headers.get('content-security-policy') || ''),
      '"HTML" saves the song on the hub as Apps/Chordbook/Songs/Hub-Song.html, its player trusted by the hub');
    await f.waitForFunction(() => /is on the hub/.test(document.getElementById('hubLine').textContent), null, { timeout: 10000 }).catch(() => {});
    check(/is on the hub/.test(await line(f)) && /Download a copy/.test(await line(f)), `and says where, with "Download a copy" (${await line(f)})`);
    await shot(phone ? 'chordbook-phone.png' : 'chordbook-desktop.png');

    await start('studio:/');
    const songs = () => [...document.querySelectorAll('#panes .pane.active details')].find((d) => /^Songs/.test(d.querySelector('summary')?.textContent.trim() || ''));
    await until((x) => { const d = (0, eval)(x)(); return d && /1 thing/.test(d.querySelector('summary').textContent); }, songs.toString(), 20000).catch(() => {});
    const said = await p.evaluate((x) => (0, eval)(x)()?.querySelector('summary').textContent.replace(/\s+/g, ' ').trim() || 'no Songs panel', songs.toString());
    check(/1 thing/.test(said), `the Studio's Songs holds it (${said})`);
    await p.evaluate((x) => { const d = (0, eval)(x)(); if (d) d.open = true; }, songs.toString());
    await until((x) => /Hub Song/.test((0, eval)(x)()?.textContent || ''), songs.toString(), 10000).catch(() => {});
    check(await p.evaluate((x) => /Hub Song/.test((0, eval)(x)()?.textContent || ''), songs.toString()), 'named by its file, "Hub Song", not "Chordbook"');

    // The hub's process stopped.
    await start('app:chordbook');
    await app();
    await p.waitForTimeout(1500);
    await stopHub();
    await p.goto(base + '/?doc=' + encodeURIComponent('app:chordbook'));
    f = await app();
    await f.waitForFunction(() => /Hub Song/.test(document.body.innerText), null, { timeout: 15000 }).catch(() => {});
    check(await f.evaluate(() => /Hub Song/.test(document.body.innerText)), 'with the hub stopped, it opens from this device, its song there');
    check(/out of reach/.test(await line(f)), `and says the hub is out of reach (${await line(f)})`);
    await f.evaluate(() => document.querySelector('[aria-label="Back to all songs"]')?.click());
    await f.waitForFunction(() => [...document.querySelectorAll('button')].some((b) => /New Song/.test(b.textContent)), null, { timeout: 10000 }).catch(() => {});
    if (await f.evaluate(() => [...document.querySelectorAll('button')].some((b) => /New Song/.test(b.textContent)))) {
      await newSong(f, 'Away Song');
      await f.waitForFunction(() => /this device/.test(document.getElementById('hubLine').textContent), null, { timeout: 10000 }).catch(() => {});
      check(/this device/.test(await line(f)), `a song made with the hub stopped is kept on this device (${await line(f)})`);
      await shot(phone ? 'chordbook-server-off-phone.png' : 'chordbook-server-off-desktop.png');
      await startHub();
      const sent = await waitFor(async () => { const x = await hubFile('Apps/Chordbook/chordbook.json'); return x && (await x.text()).includes('Away Song'); }, 60000);
      check(!!sent, 'and sent to the hub when it is back');
      const both = JSON.parse(await (await hubFile('Apps/Chordbook/chordbook.json')).text()).songs.map((s) => s.name).sort().join(', ');
      check(both === 'Away Song, Hub Song', `nothing lost on the way (${both})`);
    } else check(false, 'its song list, with the hub stopped');
    check(!errors.length, 'no error in the reader or the app' + (errors.length ? ': ' + errors.slice(0, 4).join(' | ') : ''));
  } catch (e) {
    check(false, 'stopped: ' + e.message.split('\n')[0]);
  } finally {
    await ctx.close();
    server?.kill();
  }
}

await run('computer', false);
await run('iPhone', true);
await browser.close();
const failed = results.filter((r) => r.startsWith('FAIL'));
console.log(`\n${results.length - failed.length} of ${results.length} passed`);
process.exit(failed.length ? 1 : 0);
