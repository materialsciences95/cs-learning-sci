// The extension in a browser: Playwright's own Chromium, with the extension loaded (built for the tests: open to every
// site, since a test cannot press the browser's button). The pages it is tried on are made here and answered by
// Playwright at the addresses they claim (a YouTube watch page, a course site): nothing is fetched from the internet.
//   node extension/test/extension.mjs       (from the repository; npm run test:extension from hub/)
// HUB_TEST_BROWSER=<path> names the Chromium to use (Chrome and Edge themselves no longer load an extension this way).
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url)), ext = join(here, '..', 'build-test');
const { chromium } = createRequire(join(here, '..', '..', 'hub', 'package.json'))('playwright-core');   // hub/'s dev dependency
execFileSync(process.execPath, [join(here, '..', 'build.mjs'), '--test'], { stdio: 'ignore' });
const profile = mkdtempSync(join(tmpdir(), 'csl-ext-'));
let failed = 0;
const check = (ok, what) => { if (!ok) failed++; console.log((ok ? 'ok    ' : 'FAIL  ') + what); };

// Twenty seconds of silence (a <video> plays sound files too; its box is set by the page).
function silence(seconds) {
  const n = 8000 * seconds, b = Buffer.alloc(44 + n, 128);
  b.write('RIFF', 0, 'latin1'); b.writeUInt32LE(36 + n, 4); b.write('WAVEfmt ', 8, 'latin1');
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(8000, 24); b.writeUInt32LE(8000, 28); b.writeUInt16LE(1, 32); b.writeUInt16LE(8, 34);
  b.write('data', 36, 'latin1'); b.writeUInt32LE(n, 40);
  return b;
}
const SOUND = silence(20);
const watchPage = (title) => `<!doctype html><html><head><title>${title} - YouTube</title><meta property="og:title" content="${title}"></head><body style="margin:0">
<div id="movie_player" class="html5-video-player"><video id="v" src="/media/quiet.wav" preload="auto" style="display:block;width:640px;height:360px;background:#000"></video></div>
<div id="owner"><div id="channel-name"><a>MIT OpenCourseWare</a></div></div><p id="below">The description under the video.</p>
<script>window.__keys = []; window.__said = []; document.addEventListener('keydown', (e) => __keys.push(e.key), true); addEventListener('message', (e) => __said.push(e.data));</script></body></html>`;
async function answer(route) {
  const req = route.request(), url = new URL(req.url());
  if (url.pathname.startsWith('/media/')) {
    const range = /bytes=(\d+)-(\d*)/.exec(req.headers().range || '');
    if (!range) return route.fulfill({ status: 200, contentType: 'audio/wav', headers: { 'Accept-Ranges': 'bytes' }, body: SOUND });
    const start = Number(range[1]), end = range[2] ? Math.min(Number(range[2]), SOUND.length - 1) : SOUND.length - 1;
    return route.fulfill({ status: 206, contentType: 'audio/wav', headers: { 'Accept-Ranges': 'bytes', 'Content-Range': `bytes ${start}-${end}/${SOUND.length}` }, body: SOUND.subarray(start, end + 1) });
  }
  if (url.hostname === 'www.youtube.com') return route.fulfill({ contentType: 'text/html', body: watchPage('Lecture 3: Hash tables') });
  return route.fulfill({ contentType: 'text/html', body: `<!doctype html><title>Lesson 3</title><link rel="canonical" href="https://course.example/lesson/3"><video id="v" src="/media/quiet.wav" preload="auto" style="display:block;width:560px;height:315px"></video>` });
}

const context = await chromium.launchPersistentContext(profile, {
  headless: true, executablePath: process.env.HUB_TEST_BROWSER || undefined, acceptDownloads: true, viewport: { width: 1100, height: 800 },
  args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
});
try {
  await context.route('https://www.youtube.com/**', answer);
  await context.route('https://course.example/**', answer);
  const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'));
  const extId = new URL(worker.url()).host;
  const stored = () => worker.evaluate(() => chrome.storage.local.get(null));
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });   // the overlay frame's own, among them
  await page.goto('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=1s');
  await page.waitForFunction(() => document.getElementById('v').readyState >= 1);
  const tabId = await worker.evaluate(async () => (await chrome.tabs.query({ url: 'https://www.youtube.com/*' }))[0].id);
  await worker.evaluate((id) => globalThis.cslPress(id, 'toggle'), tabId);
  const overlay = async () => { for (let i = 0; i < 50; i++) { const f = page.frames().find((x) => x.url().endsWith('/overlay.html')); if (f) return f; await page.waitForTimeout(100); } return null; };
  let strip = await overlay();
  check(!!strip, 'the button puts the timeline under the video, in a frame of its own');
  await strip.waitForFunction(() => document.querySelector('.tl')?.dur > 19, null, { timeout: 8000 });
  const box = await page.evaluate(() => { const f = document.querySelector('iframe[src*="overlay.html"]').getBoundingClientRect(), v = document.getElementById('v').getBoundingClientRect(); return { f: f.top, v: v.bottom }; });
  check(Math.abs(box.f - box.v) < 6, `  just under the video (${Math.round(box.f)} / ${Math.round(box.v)})`);

  await page.evaluate(() => { const v = document.getElementById('v'); v.pause(); v.currentTime = 5; });
  await strip.waitForFunction(() => /mark 0:05/.test(document.querySelector('.tl-mark').textContent));
  await strip.click('.tl-mark');
  await strip.click('#types .sw >> nth=0');
  await strip.waitForFunction(() => document.querySelectorAll('.tl-pin').length === 1);
  let video = (await stored())['video:youtube:dQw4w9WgXcQ'];
  check(video?.notes.length === 1 && Math.abs(video.notes[0].media.t - 5) < 0.3 && video.notes[0].type === 'important', `"mark" and a colour mark that moment (${JSON.stringify(video?.notes[0]?.media)})`);
  check(video?.source.title === 'Lecture 3: Hash tables' && video.source.channel === 'MIT OpenCourseWare' && video.source.url === 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', '  kept under the video, with its title and channel');
  await strip.locator('#text').pressSequentially('Why so quiet here?');   // key by key: the page must hear none of them
  await strip.press('#text', 'Enter');
  await strip.waitForFunction(() => document.querySelector('.tl-pin.said'));
  video = (await stored())['video:youtube:dQw4w9WgXcQ'];
  check(video.notes[0].text === 'Why so quiet here?', '  and what is typed then goes on that mark');

  const bar = await strip.locator('.tl-bar').boundingBox();
  await page.mouse.move(bar.x + bar.width * 0.5, bar.y + bar.height / 2);
  await page.mouse.down();
  await page.mouse.move(bar.x + bar.width * 0.75, bar.y + bar.height / 2, { steps: 6 });
  await page.mouse.up();
  await strip.fill('#text', 'All of this stretch');
  await strip.press('#text', 'Enter');
  await strip.waitForFunction(() => document.querySelectorAll('.tl-band').length === 1);
  video = (await stored())['video:youtube:dQw4w9WgXcQ'];
  const stretch = video.notes.find((n) => n.text === 'All of this stretch');
  check(stretch && Math.abs(stretch.media.t - 10) < 0.4 && Math.abs(stretch.media.end - 15) < 0.4, `dragging along it writes a note on that stretch (${JSON.stringify(stretch?.media)})`);
  await strip.click('.tl-pin >> nth=0');
  await page.waitForFunction(() => Math.abs(document.getElementById('v').currentTime - 5) < 0.3);
  check(true, 'pressing a pin goes to that moment of the video');

  // What the page can and cannot see.
  const seen = await page.evaluate(() => {
    const f = document.querySelector('iframe[src*="overlay.html"]');
    let inside = 'unreadable';
    try { inside = f.contentDocument ? 'readable' : 'unreadable'; } catch { /* cross-origin */ }
    const before = document.getElementById('v').currentTime;
    f.contentWindow.postMessage({ kind: 'seek', t: 0 }, '*');
    return { html: document.documentElement.outerHTML, inside, keys: window.__keys.length, runtime: typeof window.chrome?.runtime?.sendMessage, before };
  });
  const shot = process.env.SHOT && (await page.screenshot({ path: process.env.SHOT }));
  void shot;
  check(!seen.html.includes('Why so quiet') && !seen.html.includes('All of this stretch'), 'the page has none of the notes’ words');
  check(seen.inside === 'unreadable', '  cannot read into the frame');
  check(seen.keys === 0, '  heard none of the keys typed in it');
  check(seen.runtime === 'undefined', '  cannot message the extension');
  await page.waitForTimeout(300);
  check(Math.abs((await page.evaluate(() => document.getElementById('v').currentTime)) - seen.before) < 0.05, '  and a message posted into the frame does nothing');

  // YouTube goes to another video without loading a page; and an advert plays in the same element.
  await page.evaluate(() => { history.pushState({}, '', '/watch?v=abcdefghijk'); document.title = 'Lecture 4 - YouTube'; document.querySelector('meta[property="og:title"]').content = 'Lecture 4'; const v = document.getElementById('v'); v.src = '/media/quiet.wav?4'; });
  await strip.waitForFunction(() => document.querySelectorAll('.tl-pin').length === 0, null, { timeout: 5000 });
  check(true, 'another video in the same page starts with no notes');
  await page.evaluate(() => document.getElementById('movie_player').classList.add('ad-showing'));
  await strip.waitForFunction(() => document.querySelector('.tl-mark').disabled, null, { timeout: 5000 });
  check(true, '  and while an advert plays, nothing can be marked');
  await page.evaluate(() => document.getElementById('movie_player').classList.remove('ad-showing'));

  // Any other site: the video goes by the page's own address for itself.
  const course = await context.newPage();
  await course.goto('https://course.example/lesson/3?utm_source=mail');
  await course.waitForFunction(() => document.getElementById('v').readyState >= 1);
  const courseTab = await worker.evaluate(async () => (await chrome.tabs.query({ url: 'https://course.example/*' }))[0].id);
  await worker.evaluate((id) => globalThis.cslPress(id, 'mark'), courseTab);
  let other = null;
  for (let i = 0; i < 50 && !other; i++) { other = course.frames().find((x) => x.url().endsWith('/overlay.html')); if (!other) await course.waitForTimeout(100); }
  await other.waitForSelector('#edit:not([hidden])');
  await other.click('#types .sw >> nth=2');
  await other.waitForFunction(() => document.querySelectorAll('.tl-pin').length === 1);
  check(!!(await stored())['video:web:https://course.example/lesson/3'], 'on another site, the mark shortcut shows the timeline and marks; kept by the page’s own address');

  // The side panel's page: every video, and the export.
  const panel = await context.newPage();
  await panel.goto(`chrome-extension://${extId}/panel.html`);
  await panel.waitForFunction(() => document.querySelectorAll('#all .video').length === 2);
  check(/2 notes/.test(await panel.textContent('#all')), 'the side panel lists every video with notes');
  const [file] = await Promise.all([panel.waitForEvent('download'), panel.click('#exportAll')]);
  const exported = JSON.parse(readFileSync(await file.path(), 'utf8'));
  const lecture = exported.videos.find((v) => v.source.id === 'dQw4w9WgXcQ');
  check(exported.format === 'cs-learning-video-notes' && exported.version === 1 && exported.types.length === 4, `export writes the file cs-learning imports (${file.suggestedFilename()})`);
  check(lecture?.notes.map((n) => Math.round(n.media.t)).join(',') === '5,10' && lecture.notes[1].media.end > 14, '  with each video’s notes, in the order of their moments');

  await page.bringToFront();
  strip = await overlay();
  await strip.click('.tl-row .side >> nth=1');
  await page.waitForFunction(() => !document.querySelector('iframe[src*="overlay.html"]'));
  check(true, '“hide” puts the timeline away');
  check(!errors.length, `no errors on the page${errors.length ? ': ' + errors.join(' | ') : ''}`);
} catch (e) {
  failed++;
  console.log('FAIL  ' + (e.message || e).split('\n')[0]);
} finally {
  await context.close();
  rmSync(profile, { recursive: true, force: true });
}
console.log(failed ? `FAIL: ${failed}` : 'PASS: extension');
process.exit(failed ? 1 : 0);
