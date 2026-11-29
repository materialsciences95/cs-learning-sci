// The hub's apps (24 November 2026), against the real server on a scratch copy of the sample, with the hub's process
// stopped and started again.
// Apps open on the right, half the window, and stay where they were moved ("← main"); The Gauntlet's page lists the
// workbook's pages (listed by the server as site: "gauntlet"), and a page opened from it has the app as its place.
// Chordbook (hub/apps/chordbook.html, built by hub/apps/chordbook/build.mjs):
//   - served as a stranger (CSP_APP), drawn in its frame with no error, nothing of its own stored
//   - a song made is saved on the hub, in Apps/Chordbook/chordbook.json (Chordbook's own backup's shape)
//   - "HTML" saves the song on the hub as Apps/Chordbook/Songs/<name>.html, a page whose player the hub trusts, and
//     the Studio's Songs lists it
//   - with the hub's process stopped: the app opens from what this device kept, shows the library, takes a new song,
//     says it is kept on this device, and sends it when the hub is back
// As a computer and as an iPhone by its name, at a phone's size.
//
//   node test/apps.mjs     (npm run test:apps)     (needs server-cpp/hubd built, and a Chromium: see test/browser.mjs)
// HUB_TEST_PORT moves it off 4433; HUB_TEST_SHOTS=<folder> leaves pictures there.
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { barsOut } from './phone-bars.mjs';
import { covered } from './cover.mjs';

const here = dirname(fileURLToPath(import.meta.url)), hubDir = resolve(here, '..'), repo = resolve(hubDir, '..');
const work = join(repo, 'server-cpp', 'build', 'apps-test'), ws = join(work, 'ws');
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
barsOut(covered(browser, 'apps'));
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.4 Mobile/15E148 Safari/604.1';

async function run(name, phone) {
  label = name + ': ';
  rmSync(work, { recursive: true, force: true });
  mkdirSync(ws, { recursive: true });
  cpSync(join(repo, 'sample'), ws, { recursive: true });
  mkdirSync(join(ws, 'notes'), { recursive: true });
  writeFileSync(join(ws, 'notes', 'notes.json'), '[]\n');
  mkdirSync(join(ws, 'lessons'), { recursive: true });
  writeFileSync(join(ws, 'lessons', 'module-1.html'), '<!doctype html>\n<html lang="en" data-skin="dots"><head><title>Module 1: Loops</title></head><body><main data-module="1"><h1>Loops</h1><p>A loop runs its body again.</p></main></body></html>\n');
  writeFileSync(join(ws, 'lessons', 'index.html'), '<!doctype html>\n<html lang="en" data-skin="dots"><head><title>Gauntlet</title></head><body><main data-module="0"><h1>The Gauntlet</h1><p><a id="go" href="module-1.html">Module 1</a></p></main></body></html>\n');
  writeFileSync(join(ws, 'lessons', 'plain.html'), '<!doctype html>\n<html lang="en"><head><title>Not a module</title></head><body><p>A saved page.</p></body></html>\n');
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

    // Apps on the right, The Gauntlet.
    const listed = await (await fetch(base + '/api/docs')).json();
    const made = listed.filter((d) => d.site).map((d) => d.path + ':' + d.site).join(', ') + (listed.some((d) => d.made) ? ' (and made: ' + listed.filter((d) => d.made).map((d) => d.path).join() + ')' : '');
    check(made === 'lessons/index.html:gauntlet, lessons/module-1.html:gauntlet', `the server lists the Gauntlet's pages as made by it, and only those (${made})`);
    const rightApp = () => p.evaluate(() => document.querySelector('#rightDoc .tab.active')?.title || '');
    const homeApp = async (name) => {
      await start('FRONTPAGE.md');
      await until((n) => [...document.querySelectorAll('.homeApps button')].some((b) => b.textContent === n), name, 10000);
      await p.evaluate((n) => [...document.querySelectorAll('.homeApps button')].find((b) => b.textContent === n).click(), name);
    };
    const paneOf = (page) => p.evaluate((x) => { const t = [...document.querySelectorAll('.tab')].find((e) => e.title === x); return !t ? -1 : t.closest('#rightDoc') ? 1 : 0; }, page);
    if (!phone) {
      await homeApp('The Gauntlet');
      await until(() => document.querySelector('#rightDoc .tab.active')?.title === 'lessons/index.html', null, 10000).catch(() => {});
      check(await rightApp() === 'lessons/index.html', `an app opens in the right pane (${await rightApp() || 'not there'})`);
      const share = await p.evaluate(() => { const r = document.getElementById('right').getBoundingClientRect(), l = document.getElementById('panes').getBoundingClientRect(); return Math.round(r.width / (r.width + l.width) * 100); });
      check(share >= 45 && share <= 55, `taking half the room beside the list (${share}%)`);
    } else await start('app:gauntlet');
    // The app is its site: its front page opens, its links go on in place, a page is a document, and every app is a tab of its own on the right.
    const right = () => p.evaluate(() => [...document.querySelectorAll('#rightDoc .tab')].map((t) => t.title + (t.classList.contains('active') ? '*' : '')).join(' '));
    await until(() => [...document.querySelectorAll('.tab.active')].some((t) => t.title === 'lessons/index.html'), null, 15000).catch(() => {});
    check(await p.evaluate(() => [...document.querySelectorAll('.tab.active')].some((t) => t.title === 'lessons/index.html')), `The Gauntlet opens the site's own front page (${await right()})`);
    check(!(await p.evaluate(() => [...document.querySelectorAll('.pageLook .toApp')].some((b) => b.offsetParent))), 'with no way back to the app on the front page itself');
    await p.waitForTimeout(600);
    await shot(phone ? 'gauntlet-front-phone.png' : 'gauntlet-front-desktop.png');
    const gframe = () => p.frameLocator(phone ? '#panes iframe' : '#rightDoc iframe');
    await gframe().locator('a#go').click();
    await until(() => [...document.querySelectorAll('.tab.active')].some((t) => t.title === 'lessons/module-1.html'), null, 15000).catch(() => {});
    check(await p.evaluate(() => [...document.querySelectorAll('.tab.active')].some((t) => t.title === 'lessons/module-1.html')), `its link opens the next page as a document (${await right()})`);
    // Since 25 November 2026 (REVIEW.md 216, asked) a link between Gauntlet pages opens a reader tab of its own, the page it was on kept beside it.
    if (!phone) check((await right()).split(' ').length === 2 && /lessons\/index\.html(?!\*)/.test(await right()), `as a tab of its own, its source kept (${await right()})`);
    await p.waitForTimeout(600);
    await shot(phone ? 'gauntlet-page-phone.png' : 'gauntlet-page-desktop.png');
    await until(() => [...document.querySelectorAll('.pageLook .toApp')].some((b) => b.offsetParent), null, 15000).catch(() => {});
    const way = await p.evaluate(() => [...document.querySelectorAll('.pageLook .toApp')].find((b) => b.offsetParent)?.textContent || '');
    check(/The Gauntlet/.test(way), `the page's bar begins with the way back to the app (${way})`);
    await p.locator('.pageLook .toApp:visible').first().click();
    await until(() => [...document.querySelectorAll('.tab.active')].some((t) => t.title === 'lessons/index.html'), null, 10000).catch(() => {});
    check(await p.evaluate(() => [...document.querySelectorAll('.tab.active')].some((t) => t.title === 'lessons/index.html')), 'which goes back to the front page');
    if (!phone) {
      check((await right()).includes('lessons/index.html*'), `in the right pane (${await right()})`);
      // Another app, opened while this one is up on the right: a tab of its own there.
      await homeApp('YouTube Shelf');
      await until(() => document.querySelector('#rightDoc .tab.active')?.title === 'app:yt-shelf', null, 10000).catch(() => {});
      check(/lessons\/index.html/.test(await right()) && /app:yt-shelf\*/.test(await right()), `a second app opened on the right is a tab beside the first (${await right()})`);
      await p.waitForTimeout(600);
      await shot('two-apps-right-desktop.png');
      await p.evaluate(() => [...document.querySelectorAll('#rightDoc .tab')].find((t) => t.title === 'lessons/index.html')?.click());
      await until(() => document.querySelector('#rightDoc .tab.active')?.title === 'lessons/index.html', null, 10000).catch(() => {});
      // Moved to the main pane, it opens there next time.
      await p.click('#rightDoc .rightActs .toMain');
      await until(() => document.querySelector('#panes .tab.active')?.title === 'lessons/index.html', null, 10000).catch(() => {});
      check(await paneOf('lessons/index.html') === 0, `"← main" moves it to the main pane (${await right()} / main: ${await p.evaluate(() => [...document.querySelectorAll('#panes .tab')].map((t) => t.title).join(' '))})`);
      await p.evaluate(() => [...document.querySelectorAll('.tab')].find((t) => t.title === 'lessons/index.html')?.dispatchEvent(new MouseEvent('auxclick', { bubbles: true, button: 1 })));
      await until(() => ![...document.querySelectorAll('.tab')].some((t) => t.title === 'lessons/index.html'), null, 10000).catch(() => {});
      await homeApp('The Gauntlet');
      await until(() => [...document.querySelectorAll('.tab.active')].some((t) => t.title === 'lessons/index.html'), null, 10000).catch(() => {});
      check(await paneOf('lessons/index.html') === 0, `closed and opened again, it opens in the main pane where it was put (pane ${await paneOf('lessons/index.html')})`);
      await homeApp('Chordbook');
      await until(() => document.querySelector('#rightDoc .tab.active')?.title === 'app:chordbook', null, 10000).catch(() => {});
      check(await paneOf('app:chordbook') === 1, 'another app still opens on the right');
    }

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
    const songsSays = () => p.evaluate(() => [...document.querySelectorAll('section.pane details > summary')].map((x) => x.textContent.replace(/\s+/g, ' ').trim()).find((t) => /^Songs/.test(t)) || 'no Songs panel');
    for (let i = 0; i < 40 && !/1 song/.test(await songsSays()); i++) await p.waitForTimeout(500);
    const said = await songsSays();
    check(/1 song/.test(said), `the Studio's Songs holds it (${said})`);
    await p.evaluate(() => { const d = [...document.querySelectorAll('section.pane details')].find((x) => /^Songs/.test(x.querySelector(':scope > summary')?.textContent.trim() || '')); if (d) d.open = true; });
    await until(() => [...document.querySelectorAll('section.pane details')].some((x) => /^Songs/.test(x.querySelector(':scope > summary')?.textContent.trim() || '') && /Hub Song/.test(x.textContent)), null, 10000).catch(() => {});
    check(await p.evaluate(() => [...document.querySelectorAll('section.pane details')].some((x) => /^Songs/.test(x.querySelector(':scope > summary')?.textContent.trim() || '') && /Hub Song/.test(x.textContent))), 'named by its file, "Hub Song", not "Chordbook"');

    // A clip typed in Ideas (24 November 2026, asked): markdown like a note, its own file under Clips/, under #idea.
    await p.click('section.pane .clipLine');
    await p.keyboard.type('A **riff** in D, see [the lesson](lessons/module-1.html)');
    await p.keyboard.press('Shift+Enter');
    await p.keyboard.type('second line');
    await p.keyboard.press('Control+Enter');
    const clipFile = await waitFor(() => hubFile('Clips/A riff in D, see the lesson.md'));
    const clipText = clipFile ? await clipFile.text() : '';
    check(/\*\*riff\*\*/.test(clipText) && /\n.*second line/.test(clipText) && /^---\ntitle: "A riff in D, see the lesson"\ntags: \["idea"\]\nid: "hub-/.test(clipText), `Ctrl+Enter keeps a clip as markdown, its own file named by its words, with front matter as Focus Aid's clips have (${JSON.stringify(clipText.slice(0, 120))})`);
    const listedClip = (await (await fetch(base + '/api/docs')).json()).find((d) => d.path === 'Clips/A riff in D, see the lesson.md');
    check(listedClip?.title === 'A riff in D, see the lesson' && JSON.stringify(listedClip?.tags) === '["idea"]', `the hub reads its title and tag from its front matter, as a Focus Aid clip's (${JSON.stringify(listedClip)})`);
    await until(() => [...document.querySelectorAll('section.pane ul.clipLines .clipRow b')].some((a) => /A riff in D/.test(a.textContent)), null, 10000).catch(() => {});
    check(await p.evaluate(() => [...document.querySelectorAll('section.pane ul.clipLines .clipRow b')].some((a) => /A riff in D/.test(a.textContent)) && document.activeElement?.classList.contains('clipLine')),
      'it is listed under the Studio\'s Ideas at once, and the box is ready for the next');
    await shot(phone ? 'studio-clips-phone.png' : 'studio-clips-desktop.png');
    if (!phone) {
      // The Studio, an app with two doors (24 November 2026, asked): under Apps and under the Kinds, the same page.
      const doors = await p.evaluate(() => ({ apps: [...document.querySelectorAll('#tree details')].some((d) => d.querySelector(':scope > summary')?.dataset.name === 'Apps' && d.querySelector('.file[data-page="studio:/"]')), kinds: !!document.querySelector('#tree .kindsBox .file[data-page="studio:/"]') }));
      check(doors.apps && doors.kinds, `the Studio is under Apps and under the Kinds, one page (${JSON.stringify(doors)})`);
      // The apps latest opened first (24 November 2026, asked): the console pressed just now, Chordbook before it (a page
      // the reader starts on, ?doc=, is not counted).
      await p.evaluate(() => document.querySelector('#tree summary[data-path="devbox:console"]').click());
      await until(() => document.querySelector('.tab.active')?.title === 'devbox:console', null, 10000).catch(() => {});
      await p.waitForTimeout(300);
      const order = await p.evaluate(() => [...[...document.querySelectorAll('#tree details')].find((d) => d.querySelector(':scope > summary')?.dataset.name === 'Apps').querySelectorAll(':scope > .kids > .file[data-page], :scope > .kids > details > summary[data-path]')].map((x) => x.dataset.page || x.dataset.path));
      check(order[0] === 'devbox:console' && order[1] === 'app:chordbook', `the apps are in the order they were last opened, latest first (${order.join(', ')})`);
      // The quick buttons on a computer (24 November 2026, asked), each with its key small over it; off from the settings.
      await start('README.md');
      await until(() => document.querySelector('#composer.idle #quickRow button[data-key="themes"]')?.offsetParent, null, 10000).catch(() => {});
      const row = await p.evaluate(() => [...document.querySelectorAll('#quickRow button[data-key]')].filter((b) => b.offsetParent).map((b) => b.dataset.key + '=' + (b.dataset.kl || '') + '/' + getComputedStyle(b, '::after').content));
      check(row.length >= 5 && row.every((x) => /=[^/]+\/"/.test(x)), `on a computer the quick buttons are over the note box, each with its key written over it (${row.join(', ')})`);
      await shot('quick-row-desktop.png');
      await p.evaluate(() => document.getElementById('dquickToggle').click());
      check(await p.evaluate(() => !document.querySelector('#quickRow')?.offsetParent), '  and "quick buttons on a computer" in the settings puts them away');
      await p.evaluate(() => document.getElementById('dquickToggle').click());
      await p.keyboard.press('Control+8');
      await until(() => document.querySelector('#gate:not([hidden]) .lookMenu'));
      await p.evaluate(() => document.activeElement?.blur());
      await p.keyboard.press('Escape');
      check(await p.evaluate(() => document.getElementById('gate').hidden), '  Escape closes the Look');
    }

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
      await f.waitForFunction(() => /sent when it answers/.test(document.getElementById('hubLine').textContent), null, { timeout: 10000 }).catch(() => {});
      check(/sent when it answers/.test(await line(f)), `a song made with the hub stopped is kept on this device (${await line(f)})`);
      await shot(phone ? 'chordbook-server-off-phone.png' : 'chordbook-server-off-desktop.png');
      // The Gauntlet's page, from what this device holds.
      await p.goto(base + '/?doc=' + encodeURIComponent('app:gauntlet'));
      await until(() => [...document.querySelectorAll('.tab.active')].some((t) => t.title === 'lessons/index.html'), null, 15000).catch(() => {});
      check(await p.evaluate(() => [...document.querySelectorAll('.tab.active')].some((t) => t.title === 'lessons/index.html')), 'with the hub stopped, The Gauntlet still goes to its front page (the page itself is there when it was kept on this device)');
      await startHub();
      const sent = await waitFor(async () => { const x = await hubFile('Apps/Chordbook/chordbook.json'); return x && (await x.text()).includes('Away Song'); }, 60000);
      check(!!sent, 'and sent to the hub when it is back');
      const both = JSON.parse(await (await hubFile('Apps/Chordbook/chordbook.json')).text()).songs.map((s) => s.name).sort().join(', ');
      check(both === 'Away Song, Hub Song', `nothing lost on the way (${both})`);
    } else check(false, 'its song list, with the hub stopped');
    check(!errors.length, 'no error in the reader or the app' + (errors.length ? ': ' + errors.slice(0, 4).join(' | ') : ''));
  } catch (e) {
    check(false, 'stopped: ' + e.message.split('\n')[0] + ' ' + (e.stack || '').split('\n').find((l) => l.includes('apps.mjs')));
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
