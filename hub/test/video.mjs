// The video queue and picture in picture, with the server off (1 December 2026, asked: "Video queuing in separate, allow
// PIP with seamless transition, and allow looping vids individually and looping the queue by default"). Three short
// videos kept on this device through the settings, the server's process stopped, then, at a phone's size in Chromium:
// a video queued goes to the videos' own queue and never the music's (and one queued there before is moved); at a
// video's end the next in that queue plays on the same element and in the same page; at the queue's end it goes round
// (looping is on to begin with) or, turned off, stops; one video looped by itself starts again on its own element;
// picture in picture holds the very element the page shows, across leaving its page and coming back, without the video
// starting again; leaving a playing video puts it there by itself, or plays its sound only when that is chosen; the
// phone's player sheet shows the video and its queue.
// A scratch copy of the sample under server-cpp/build/video-test/ (ignored by git); never the live workspace. Needs
// ffmpeg to make the videos (skipped without it).
//
//   node test/video.mjs           (needs server-cpp/hubd built, and a Chromium: see test/browser.mjs)
//
// Not an iPhone: Safari's own picture in picture (webkitSetPresentationMode) is not tried here, only the standard one.
import { chromium } from 'playwright-core';
import { spawn, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { covered } from './cover.mjs';
import { barsOut } from './phone-bars.mjs';

const here = dirname(fileURLToPath(import.meta.url)), hubDir = resolve(here, '..'), repo = resolve(hubDir, '..');
const work = join(repo, 'server-cpp', 'build', 'video-test'), ws = join(work, 'ws');
const port = Number(process.env.HUB_TEST_PORT || 4434), base = `http://localhost:${port}`;
const results = [], errors = [];
const check = (ok, what) => { const r = (ok ? 'ok    ' : 'FAIL  ') + what; results.push(r); console.log(r); };
const A = 'films/a.webm', B = 'films/b.webm', C = 'films/c.webm', DOC = 'films/notes.md';

function fresh() {
  rmSync(work, { recursive: true, force: true });
  mkdirSync(join(ws, 'films'), { recursive: true });
  cpSync(join(repo, 'sample'), ws, { recursive: true });
  mkdirSync(join(ws, 'notes'), { recursive: true });
  writeFileSync(join(ws, 'notes', 'notes.json'), '[]\n');
  writeFileSync(join(ws, DOC), '# Notes on the films\n\nA page to go to while a video plays.\n');
  for (const [f, hz] of [[A, 330], [B, 440], [C, 550]]) {
    const r = spawnSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=160x120:rate=10', '-f', 'lavfi', '-i', `sine=frequency=${hz}`, '-t', '6', '-c:v', 'libvpx', '-b:v', '60k', '-c:a', 'libopus', join(ws, f)], { stdio: 'ignore' });
    if (r.status !== 0) return false;
  }
  return true;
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

if (!fresh()) { console.log('skip  the video queue (no ffmpeg to make videos)'); process.exit(0); }
let browser;
for (const t of [process.env.HUB_TEST_BROWSER && { executablePath: process.env.HUB_TEST_BROWSER }, { channel: 'chrome' }, {}].filter(Boolean)) {
  try { browser = await chromium.launch({ headless: true, args: ['--autoplay-policy=no-user-gesture-required'], ...t }); break; } catch { /* the next */ }
}
if (!browser) throw new Error('no browser found');
covered(browser, 'video');
barsOut(browser);

try {
  await startHub();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  const until = (fn, arg, timeout = 15000) => p.waitForFunction(fn, arg, { timeout, polling: 100 });
  const start = async (doc) => { await p.goto(base + (doc ? '/?doc=' + encodeURIComponent(doc) : '/')); await until(() => document.querySelector('#tree .file, #tree summary')); };
  const stored = (prefix) => p.evaluate((k) => { const key = Object.keys(localStorage).find((x) => x.startsWith(k)); return key ? JSON.parse(localStorage.getItem(key)) : null; }, prefix);
  const vid = () => p.evaluate(() => { const v = window.__v; return v ? { src: decodeURIComponent(v.src.startsWith('blob:') ? (window.__srcOf?.(v.src) || v.src) : v.src), blob: v.src.startsWith('blob:'), paused: v.paused, t: v.currentTime, loop: v.loop, pip: document.pictureInPictureElement === v, inPage: !!v.closest('.viewer'), parked: !!v.closest('#park'), videos: [...document.querySelectorAll('.viewer .stage > video')].length, shown: document.querySelector('.viewer .stage > video') === v } : null; });
  const nowName = () => p.evaluate(() => navigator.mediaSession.metadata?.title || '');
  const toEnd = async () => { await until(() => isFinite(window.__v.duration) && window.__v.duration > 1, null, 8000); await p.evaluate(() => { window.__v.currentTime = window.__v.duration - 0.3; }); };
  const open = async (doc) => { await p.evaluate(() => { document.getElementById('mFiles')?.click(); }); await p.locator(`#tree [data-path="${doc}"]`).first().click(); };

  await start();
  await p.evaluate(() => navigator.serviceWorker.ready);
  if (!(await p.evaluate(() => !!navigator.serviceWorker.controller))) await start();
  await p.click('#mFiles');
  await p.click('#settingsBtn');
  await p.locator('button', { hasText: 'keep all pictures and videos' }).first().evaluate((x) => x.click());
  await until(() => { const line = [...document.querySelectorAll('#settings .sub')].find((d) => d.textContent.includes(' pictures and videos copied')); const m = line && /(\d+) of (\d+)/.exec(line.textContent); return m && m[1] === m[2]; }, null, 60000);
  await p.locator('button', { hasText: 'keep all documents' }).first().evaluate((x) => x.click()).catch(() => {});
  await until(() => { const line = [...document.querySelectorAll('#settings .sub')].find((d) => d.textContent.includes(' documents copied')); const m = line && /(\d+) of (\d+)/.exec(line.textContent); return !line || (m && m[1] === m[2]); }, null, 60000);
  check(true, 'the videos are kept on this device');

  // A video queued with the music before there was a video queue: moved to the videos' own when the reader opens.
  await p.evaluate((a) => { const key = Object.keys(localStorage).find((x) => x.startsWith('queue:')) || 'queue:' + JSON.parse(localStorage.getItem('hub:config') || '{}').root; localStorage.setItem(key, JSON.stringify({ list: [a], repeat: 'all' })); }, A);
  await stopHub();
  await start(A);
  await until(() => document.querySelector('.viewer video'));
  const moved = { q: await stored('queue:'), v: await stored('vqueue:') };
  check(!moved.q?.list.includes(A) && moved.v?.list.join() === A, `a video queued with the music before is moved to the video queue, with the server off (${JSON.stringify(moved)})`);
  check(moved.v?.loopQueue === true, 'the video queue loops to begin with');

  // Queued from its page's queue button: to the video queue, never the music's.
  const queueIt = async (doc) => { await start(doc); await until(() => document.querySelector('.viewer .viewbar button[data-q]')); await p.click('.viewer .viewbar button[data-q]'); await p.locator('#trackFly .item', { hasText: 'Add last' }).click(); };
  await queueIt(B);
  await queueIt(C);
  const q = await stored('vqueue:'), mq = await stored('queue:');
  check(q.list.join() === [A, B, C].join() && !mq.list.some((x) => /\.webm$/.test(x)), `"add last" on a video lines it up in the video queue, not the music's (${q.list.join()} | ${mq.list.join()})`);
  check(await p.evaluate(() => [...document.querySelectorAll('.viewer .vq .track')].map((t) => t.dataset.path).join()) === [A, B, C].join(), 'the video queue is drawn under the video, in its order');

  // At a video's end, the next in the video queue: the same element, in the same page.
  await start(A);
  await until(() => document.querySelector('.viewer video'));
  await p.evaluate(() => { window.__v = document.querySelector('.viewer video'); });
  await p.evaluate(() => { window.__v.play().catch(() => {}); });
  await until(() => !window.__v.paused && window.__v.currentTime > 0.2).catch(async () => check(false, 'the video plays from this device: ' + JSON.stringify(await p.evaluate(() => ({ src: window.__v.src, rs: window.__v.readyState, err: window.__v.error?.message, paused: window.__v.paused })))));
  await toEnd();
  await until(() => document.querySelector('.viewer .viewbar span')?.textContent.includes('b'), null, 8000).catch(() => {});
  await until(() => !window.__v.paused && window.__v.currentTime > 0.1 && window.__v.currentTime < 4, null, 8000).catch(() => {});
  let v = await vid();
  check(await nowName() === 'b' && v.inPage && v.shown && v.videos === 1 && !v.paused && v.blob, `at its end the next in the video queue plays, on the same element, in the page, from this device (${await nowName()}, ${JSON.stringify(v)})`);
  // To the last, then round to the first: the queue loops by itself.
  await toEnd();
  await until(() => navigator.mediaSession.metadata?.title === 'c', null, 8000).catch(() => {});
  await until(() => !window.__v.paused && window.__v.currentTime > 0.1 && window.__v.currentTime < 4, null, 8000).catch(() => {});
  await toEnd();
  await until(() => navigator.mediaSession.metadata?.title === 'a' && !window.__v.paused, null, 8000).catch(() => {});
  check(await nowName() === 'a', `at the queue's end it starts again from the top (${await nowName()})`);

  // One video looped by itself: the element's own loop, so it starts again with nothing reloaded.
  await until(() => document.querySelector('.viewer .vq-one'));
  await p.click('.viewer .vq-one');
  v = await vid();
  check(v.loop && (await stored('vqueue:')).loops.includes(A) && await p.getAttribute('.viewer .vq-one', 'aria-pressed') === 'true', `"loop this video" loops it, and is kept (${JSON.stringify(v)})`);
  await toEnd();
  await p.waitForTimeout(1500);
  v = await vid();
  check(await nowName() === 'a' && !v.paused && v.t < 2, `looped, it starts again at its end instead of going on (${await nowName()}, ${JSON.stringify(v)})`);
  await p.click('.viewer .vq-one');
  check(!(await vid()).loop, 'pressed again, it no longer loops');

  // The queue's loop turned off: at the last video's end it stops there.
  await p.click('.viewer .vq-loop');
  check((await stored('vqueue:')).loopQueue === false, 'the queue\'s loop can be turned off, and that is kept');
  await toEnd();
  await until(() => navigator.mediaSession.metadata?.title === 'b' && !window.__v.paused && window.__v.currentTime < 4, null, 8000).catch(() => {});
  await toEnd();
  await until(() => navigator.mediaSession.metadata?.title === 'c' && !window.__v.paused && window.__v.currentTime < 4, null, 8000).catch(() => {});
  await toEnd();
  await p.waitForTimeout(1500);
  v = await vid();
  check(await nowName() === 'c' && (v.paused || v.t > 5), `with the loop off, the queue stops at its end (${await nowName()}, ${JSON.stringify(v)})`);
  await p.click('.viewer .vq-loop');

  // Picture in picture: the same element, across leaving its page and coming back.
  await p.evaluate(() => { window.__v.currentTime = 1; window.__v.play().catch(() => {}); });
  await p.click('.viewer .vq-pip');
  await until(() => document.pictureInPictureElement === window.__v, null, 5000).catch(() => {});
  v = await vid();
  check(v.pip && !v.paused && await p.getAttribute('.viewer .vq-pip', 'aria-pressed') === 'true', `the picture in picture button puts the video playing in the small window (${JSON.stringify(v)})`);
  const before = v.t;
  await open(DOC);
  await until(() => document.querySelector('.pane.active .md h1, .pane.active article h1'));
  await p.waitForTimeout(800);
  v = await vid();
  check(v.pip && !v.paused && v.parked && v.t > before, `going to another page, it plays on in the small window, not started again (${before.toFixed(2)} → ${v.t.toFixed(2)}, ${JSON.stringify(v)})`);
  check(await p.evaluate(() => !!document.querySelector('#mini .vq-pip[aria-pressed="true"]')), 'the small controls under the list have its picture in picture button, pressed');
  const t1 = v.t;
  await p.evaluate(() => document.exitPictureInPicture());
  await until(() => document.querySelector('.viewer video') === window.__v, null, 5000).catch(() => {});
  v = await vid();
  check(v.inPage && !v.pip && !v.paused && v.t >= t1 - 0.05 && v.shown, `back from the small window, its page opens again on the same element, carrying on (${t1.toFixed(2)} → ${v.t.toFixed(2)}, ${JSON.stringify(v)})`);

  // Leaving a playing video's page: in the small window by itself (a press is what leaves it).
  await open(DOC);
  await until(() => document.pictureInPictureElement === window.__v, null, 5000).catch(() => {});
  v = await vid();
  check(v.pip && !v.paused && v.parked, `leaving a playing video's page puts it in picture in picture by itself (${JSON.stringify(v)})`);
  await p.evaluate(() => document.exitPictureInPicture());
  await until(() => document.querySelector('.viewer video') === window.__v, null, 5000).catch(() => {});

  // "Sound only" chosen: leaving the page plays on out of sight, not in the small window.
  await p.locator('.viewer .vleave button', { hasText: 'Sound only' }).click();
  check((await stored('view')).videoPip === false, '"Sound only" is kept for this device');
  await p.evaluate(() => { window.__v.play().catch(() => {}); });
  await open(DOC);
  await p.waitForTimeout(800);
  v = await vid();
  check(!v.pip && !v.paused && v.parked, `with "Sound only", leaving its page plays it on out of sight (${JSON.stringify(v)})`);

  // The phone's player sheet: the video playing and its queue, under the music's.
  await p.evaluate(() => document.getElementById('musicBtn').click());
  await until(() => document.querySelector('#playSheet:not([hidden]) .vq .vnow'), null, 5000).catch(() => {});
  const sheet = await p.evaluate(() => ({ now: document.querySelector('#playSheet .vq .vnow')?.dataset.path, rows: [...document.querySelectorAll('#playSheet .vq .track:not(.vnow)')].map((t) => t.dataset.path) }));
  check(sheet.now === C && sheet.rows.join() === [A, B, C].join(), `the phone's player sheet shows the video and its queue (${JSON.stringify(sheet)})`);
  if (process.env.HUB_TEST_SHOTS) { mkdirSync(process.env.HUB_TEST_SHOTS, { recursive: true }); await p.screenshot({ path: join(process.env.HUB_TEST_SHOTS, 'sheet-server-off-phone.png') }); }
  await p.evaluate(() => document.querySelector('#playSheet .x').click());
  await p.evaluate(() => document.querySelector('#playSheet .x')?.click());
  if (process.env.HUB_TEST_SHOTS) {
    await p.locator('.viewer .vleave button', { hasText: 'Picture in picture' }).click().catch(() => {});
    await start(A);
    await until(() => document.querySelector('.viewer .vq .track'));
    await p.screenshot({ path: join(process.env.HUB_TEST_SHOTS, 'video-page-server-off-phone.png') });
  }
  await ctx.close();
} catch (e) {
  check(false, e.message.split('\n')[0]);
} finally {
  server?.kill();
  await browser.close();
}
for (const e of errors) console.log('page error: ' + e);
const failed = results.filter((r) => r.startsWith('FAIL')).length;
console.log(failed ? `${failed} failed` : 'all passed');
process.exitCode = failed ? 1 : 0;
