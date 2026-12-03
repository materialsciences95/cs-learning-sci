// Music played from this device with the server off, as on a phone left in a pocket (REVIEW.md 136): three tracks kept
// through the settings, the server's process stopped, then the player as a person and the system use it: play at once,
// the next track read ahead and begun on the same element as the one before ends, "play next", the speed, the lock
// screen's controls (navigator.mediaSession), a pause by the system undone when the reader is looked at again, a file
// that stops with an error opened again where it was, what was playing ready again after a reload, a track's menu kept
// through a redraw, "play next" with nothing queued, a pause at the very end taken as the end, and "one at a time". Run twice: as
// Chromium, and as an iPhone names itself with the volume a page cannot set (no crossfade there: one element, always).
// A scratch copy of the sample under server-cpp/build/playback-test/ (ignored by git); never the live workspace.
//
//   node test/playback.mjs           (needs server-cpp/hubd built, and a Chromium: see test/browser.mjs)
//
// HUBD=<path> tests another copy of the server; HUB_TEST_BROWSER=<path> names the browser; HUB_TEST_PORT moves it off 4433.
// Not a real phone: whether an iPhone lets the page go on with its screen locked is not tried here, only that the page
// does what the system asks of one.
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { covered } from './cover.mjs';   // HUB_TEST_COVER=<folder>: which code this suite runs (test:map)

const here = dirname(fileURLToPath(import.meta.url)), hubDir = resolve(here, '..'), repo = resolve(hubDir, '..');
const work = join(repo, 'server-cpp', 'build', 'playback-test'), ws = join(work, 'ws');
const port = Number(process.env.HUB_TEST_PORT || 4433), base = `http://localhost:${port}`;
const results = [], errors = [];
let label = '';
const check = (ok, what) => { results.push((ok ? 'ok    ' : 'FAIL  ') + label + what); };

function silence(seconds) {
  const n = 8000 * seconds, b = Buffer.alloc(44 + n, 128);
  b.write('RIFF', 0, 'latin1'); b.writeUInt32LE(36 + n, 4); b.write('WAVEfmt ', 8, 'latin1');
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(8000, 24); b.writeUInt32LE(8000, 28);
  b.writeUInt16LE(1, 32); b.writeUInt16LE(8, 34); b.write('data', 36, 'latin1'); b.writeUInt32LE(n, 40);
  return b;
}
const A = 'tunes/a.wav', B = 'tunes/b.wav', C = 'tunes/c.wav', ART = 'mix/art.mp3';
// A sound file with artwork inside it: an ID3 v2.3 tag whose APIC frame is a small PNG, then bytes that are no sound
// (it is never played here: its picture is what is looked at).
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAgAAAAGCAIAAABxZ0isAAAAEUlEQVR4nGOw6TmBFTEMpAQA4JFLAUrew4UAAAAASUVORK5CYII=', 'base64');
function withArt() {
  const d = Buffer.concat([Buffer.from([0]), Buffer.from('image/png\0', 'latin1'), Buffer.from([3]), Buffer.from('cover\0', 'latin1'), PNG]);
  const size = Buffer.alloc(4); size.writeUInt32BE(d.length);
  const frame = Buffer.concat([Buffer.from('APIC', 'latin1'), size, Buffer.from([0, 0]), d]), n = frame.length;
  const safe = Buffer.from([(n >> 21) & 127, (n >> 14) & 127, (n >> 7) & 127, n & 127]);
  return Buffer.concat([Buffer.from('ID3', 'latin1'), Buffer.from([3, 0, 0]), safe, frame, Buffer.alloc(2000, 0x55)]);
}
function fresh() {
  rmSync(work, { recursive: true, force: true });
  mkdirSync(join(ws, 'tunes'), { recursive: true });
  cpSync(join(repo, 'sample'), ws, { recursive: true });
  mkdirSync(join(ws, 'notes'), { recursive: true });
  writeFileSync(join(ws, 'notes', 'notes.json'), '[]\n');
  for (const t of [A, B, C]) writeFileSync(join(ws, t), silence(30));
  // The tracks' folder is an album with a front page: a cover the page shows, and another picture beside the tracks.
  writeFileSync(join(ws, 'tunes', 'FRONTPAGE.md'), '# Tunes\n\nThree quiet tracks.\n\n![the cover](cover.png)\n');
  writeFileSync(join(ws, 'tunes', 'cover.png'), PNG);
  writeFileSync(join(ws, 'tunes', 'back.png'), PNG);
  mkdirSync(join(ws, 'mix'), { recursive: true });
  writeFileSync(join(ws, ART), withArt());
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
  try { browser = await chromium.launch({ headless: true, args: ['--autoplay-policy=no-user-gesture-required'], ...t }); break; } catch { /* the next */ }
}
if (!browser) throw new Error('no browser found');
covered(browser, 'playback');
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.4 Mobile/15E148 Safari/604.1';

async function run(name, iphone) {
  label = name;
  fresh();
  await startHub();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, ...(iphone ? { userAgent: IPHONE } : {}) });
  // What the page makes and asks of the system, noted: every sound element, every address made for a Blob, and the
  // handlers given to the system's controls. As an iPhone, the volume is the device's: a page's is always 1.
  await ctx.addInitScript((phone) => {
    window.__auds = []; window.__urls = []; window.__ms = {};
    const Au = window.Audio;
    window.Audio = function (...a) { const x = new Au(...a); window.__auds.push(x); return x; };
    window.Audio.prototype = Au.prototype;
    const make = URL.createObjectURL;
    URL.createObjectURL = function (b) { const u = make.call(URL, b); window.__urls.push(u); return u; };
    const set = navigator.mediaSession.setActionHandler.bind(navigator.mediaSession);
    navigator.mediaSession.setActionHandler = (what, go) => { window.__ms[what] = go; return set(what, go); };
    if (phone) Object.defineProperty(HTMLMediaElement.prototype, 'volume', { get() { return 1; }, set() {} });
    // The view's crossfade left on, as from a computer's settings: it must do nothing where it cannot fade.
    if (phone) try { const v = JSON.parse(localStorage.getItem('view') || '{}'); if (v.crossfade === undefined) { v.crossfade = true; localStorage.setItem('view', JSON.stringify(v)); } } catch {}
  }, !!iphone);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  const until = (fn, arg, timeout = 15000) => p.waitForFunction(fn, arg, { timeout });
  const start = async (doc) => { await p.goto(base + (doc ? '/?doc=' + encodeURIComponent(doc) : '/')); await until(() => document.querySelector('#tree .file, #tree summary')); };
  // The track playing: the one element that is not paused. `el()` is the player's element whether playing or not: the last made with a file.
  const now = () => p.evaluate(() => { const a = window.__auds.filter((x) => x.src); const x = a.find((y) => !y.paused) || a[a.length - 1]; return x ? { n: window.__auds.filter((y) => !y.paused && y.src).length, made: window.__auds.length, src: x.src, blob: x.src.startsWith('blob:'), paused: x.paused, rate: x.playbackRate, at: x.currentTime, known: window.__urls.indexOf(x.src) } : null; });
  const saved = (key) => p.evaluate((k) => JSON.parse(localStorage.getItem(Object.keys(localStorage).find((x) => x.includes(k))) || 'null'), key);
  const title = () => p.evaluate(() => navigator.mediaSession.metadata?.title || '');

  await start();
  await p.evaluate(() => navigator.serviceWorker.ready);
  if (!(await p.evaluate(() => !!navigator.serviceWorker.controller))) await start();
  await p.click('#mFiles');
  await p.click('#settingsBtn');
  await p.locator('button', { hasText: 'keep all music files' }).first().evaluate((x) => x.click());
  await until(() => { const line = [...document.querySelectorAll('#settings .sub')].find((d) => d.textContent.includes(' music files copied')); const m = line && /(\d+) of (\d+)/.exec(line.textContent); return m && m[1] === '4' && m[2] === '4'; }, null, 60000);
  check(true, 'the tracks are kept on this device');
  // A kept track's artwork is kept with it: a small picture beside the copies, read back, not a copy of any file.
  const arts = () => p.evaluate(() => new Promise((ok) => { const open = indexedDB.open('hub'); open.onerror = () => ok(null); open.onsuccess = () => { const all = open.result.transaction('docs').objectStore('docs').getAll(); all.onsuccess = async () => { const out = []; for (const r of all.result) if (String(r.key).startsWith('art ')) out.push({ key: decodeURIComponent(r.key), size: r.blob?.size || 0, type: r.blob?.type || '', read: r.blob ? (await r.blob.arrayBuffer().catch(() => null))?.byteLength || 0 : 0 }); open.result.close(); ok(out); }; all.onerror = () => ok(null); }; }));
  let had = null;
  for (let i = 0; i < 40; i++) { had = await arts(); if (had?.length) break; await p.waitForTimeout(250); }
  check(had?.length === 1 && had[0].key.endsWith('\n' + ART) && had[0].size > 0 && had[0].read === had[0].size && had[0].type === 'image/jpeg', `the artwork inside a track is kept with it as it is kept, and read back (${JSON.stringify(had)})`);
  // And what comes with a track: its folder's front page and pictures, kept without being asked for.
  const copies = () => p.evaluate(() => new Promise((ok) => { const open = indexedDB.open('hub'); open.onerror = () => ok([]); open.onsuccess = () => { const keys = open.result.transaction('docs').objectStore('docs').getAllKeys(); keys.onsuccess = () => { open.result.close(); ok(keys.result.map(String).filter((k) => !k.startsWith('art ')).map((k) => k.slice(k.indexOf('|') + 1))); }; }; }));
  const wanted = ['tunes/FRONTPAGE.md', 'tunes/cover.png', 'tunes/back.png'];
  let here = [];
  for (let i = 0; i < 60; i++) { here = await copies(); if (wanted.every((w) => here.includes(w))) break; await p.waitForTimeout(250); }
  check(wanted.every((w) => here.includes(w)), `keeping a track keeps its folder's front page and pictures too (${wanted.filter((w) => here.includes(w)).join(', ') || 'none'})`);
  await p.waitForTimeout(1000);
  await stopHub();
  // With the server stopped: that front page opens from the device, its picture shown.
  await start('tunes/FRONTPAGE.md');
  await until(() => { const i = document.querySelector('#panes .pane.active article img'); return i && i.complete && i.naturalWidth > 0; }, null, 15000)
    .then(() => check(true, '  and with the server off the front page opens from this device, its picture shown'), async () => check(false, '  and with the server off the front page opens from this device, its picture shown [' + (await p.evaluate(() => document.getElementById('panes').innerText.slice(0, 120)).catch(() => '')).replace(/\s+/g, ' ') + ']'));

  // With the server's process stopped: the player, its queue in the order pressed.
  await start(A);
  await until(() => document.querySelector('.pane.active .player .pl-play'));
  // The track's page is the Music page (28 November 2026): every track is a line of its "Every track" table, with its queue button.
  await until((x) => document.querySelector(`.pane.active [data-q="${x}"]`), B);
  // A line of the queue shows its track's artwork, from this device with the server off; a track with none, an empty square.
  const qLine = (path) => `.pane.active .player .track[data-path="${path}"]:has(.qart)`;   // a line of the queue, including the current track
  const queueArt = async (path) => { await p.evaluate((x) => document.querySelector(`.pane.active [data-q="${x}"]`).click(), path); await until(() => !document.getElementById('trackFly').hidden); await p.evaluate(() => [...document.querySelectorAll('#trackFly .item')].find((b) => b.textContent === 'Add last').click()); };
  await queueArt(ART);
  await queueArt(A);
  await until((q) => document.querySelector(q + ' .qart img')?.naturalWidth > 0, qLine(A), 10000).then(() => check(true, 'a track of an album shows the album\'s picture on its line of the queue, with the server off'), () => check(false, 'a track of an album shows the album\'s picture on its line of the queue, with the server off'));
  // A is ready to play, so its line is the middle of the list (2 December 2026) and has no ×: it stays; ART is queued after it.
  check(await p.evaluate((q) => !document.querySelector(q + ' > button.q[data-icon="remove"]'), qLine(A)), 'the line of what is playing (or ready) has no × to take it out');
  await until((q) => { const i = document.querySelector(q + ' .qart img'); return i && i.complete && i.naturalWidth > 0; }, qLine(ART), 10000)
    .then(async () => check(await p.evaluate((q) => document.querySelector(q + ' .qart img').src.startsWith('blob:'), qLine(ART)), 'a line of the queue shows its track\'s artwork, from this device with the server off'), () => check(false, 'a line of the queue shows its track\'s artwork, from this device with the server off'));
  // Its artwork lost (as for a track kept before this was made): made again from the copy, behind the start, with the server off.
  await p.evaluate(() => new Promise((ok) => { const open = indexedDB.open('hub'); open.onsuccess = () => { const tx = open.result.transaction('docs', 'readwrite'), st = tx.objectStore('docs'), keys = st.getAllKeys(); keys.onsuccess = () => { for (const k of keys.result) if (String(k).startsWith('art ')) st.delete(k); }; tx.oncomplete = () => { open.result.close(); ok(); }; }; }));
  await start(A);
  had = null;
  for (let i = 0; i < 60; i++) { had = await arts(); if (had?.length) break; await p.waitForTimeout(250); }
  check(had?.length === 1 && had[0].read > 0, `a kept track with no artwork kept has it made from its copy after the start, with the server off (${JSON.stringify(had?.map((x) => x.size))})`);
  await until(() => document.querySelector('.pane.active .player .pl-play'));
  await until((q) => document.querySelector(q + ' .qart img')?.naturalWidth > 0, qLine(ART), 10000).then(() => check(true, '  and the line shows it again'), () => check(false, '  and the line shows it again'));
  await p.evaluate((q) => document.querySelector(q + ' > button.q[data-icon="remove"]').click(), qLine(ART));
  await until((q) => !document.querySelector(q), qLine(ART));
  // A menu under a button of a track's line: its lines as { t, off }, and one of them pressed.
  const menu = async (sel) => { await p.evaluate((q) => { const b = document.querySelector(q); b.scrollIntoView({ block: 'center' }); b.click(); }, sel);   // in sight first, as a finger finds it
  await until(() => !document.getElementById('trackFly').hidden); return p.evaluate(() => [...document.querySelectorAll('#trackFly .item')].map((b) => ({ t: b.textContent, off: b.disabled }))); };
  const pick = (what) => p.evaluate((w) => [...document.querySelectorAll('#trackFly .item')].find((b) => b.textContent === w).click(), what);
  const qBtn = (path) => `.pane.active [data-q="${path}"]`;
  // The queue button is one button with a menu: "Play next" or "Add last".
  const offered = await menu(qBtn(A));
  check(offered.map((x) => x.t).join() === 'Play next,Add last', `the queue button of a track opens a menu: play next, or add last (${offered.map((x) => x.t).join()})`);
  await pick('Add last');
  check(await p.evaluate(() => document.getElementById('trackFly').hidden), '  which closes as one is chosen');
  for (const t of [B, C]) { await menu(qBtn(t)); await pick('Add last'); }
  check((await saved('queue:'))?.list.join() === [A, B, C].join(), '"add last" queues in the order pressed, with the server off');
  const fitsMenu = async () => p.evaluate(() => { const r = document.getElementById('trackFly').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight; });
  const queued = await menu(qBtn(B));
  check(queued.map((x) => x.t).join() === 'Play next,Take out of the queue' && await fitsMenu(), `for a track in the queue: play next, or take it out; on the screen (${queued.map((x) => x.t).join()})`);
  await p.keyboard.press('Escape');
  check(await p.evaluate(() => !!document.querySelector('.pane.active .player .pl-fade')) === !iphone, iphone ? 'crossfade is hidden when the device controls volume' : 'crossfade is offered in the main player');

  // Play: the button says so in the same turn as the press, not when the first sound comes.
  const atOnce = await p.evaluate(() => { const b = document.querySelector('.pane.active .player .pl-play'); b.click(); return b.getAttribute('aria-label'); });
  check(atOnce === 'Pause', `the play button is drawn as playing at the press (${atOnce})`);
  await until(() => window.__auds.some((a) => !a.paused && a.currentTime > 0.3));
  let n = await now();
  check(n.blob && n.n === 1, `the kept track plays from this device (${JSON.stringify(n)})`);
  // "Add the rest of its folder": the tracks that follow what is playing in its folder, queued after it at one press.
  // Always there while a track of a folder plays (2 December 2026, asked); with the rest queued already, it asks before or after the queue.
  check(await p.evaluate(() => document.querySelector('.pane.active .player .qrest')?.textContent) === 'add the rest of “tunes” · 2', 'with every track of the folder queued, "add the rest" is still offered');
  await menu('.pane.active .player .qrest');
  check((await p.evaluate(() => [...document.querySelectorAll('#trackFly .item')].map((b) => b.textContent))).join() === 'Before the queue: next, all 2,After the queue: last', '  and asks where: before the queue or after it');
  await p.keyboard.press('Escape');
  for (const t of [B, C]) { await p.evaluate((q) => document.querySelector(q + ' > button.q[data-icon="remove"]').click(), qLine(t)); await until((q) => !document.querySelector(q), qLine(t)); }
  const offer = await p.evaluate(() => document.querySelector('.pane.active .player .qrest')?.textContent || '');
  check(offer === 'add the rest of “tunes” · 2', `with two tracks of its folder after what is playing not queued, it is offered (${offer})`);
  await p.evaluate(() => document.querySelector('.pane.active .player .qrest').click());
  check((await saved('queue:')).list.join() === [A, B, C].join() && await p.evaluate(() => !!document.querySelector('.pane.active .player .qrest')), `pressed with nothing queued, they are queued after what is playing, in the folder's order, and the button stays (${(await saved('queue:')).list.join()})`);
  await p.evaluate(() => document.querySelector('.pane.active .player .qhead .qclear').click());
  await p.evaluate(() => document.querySelector('.pane.active .player .qrest').click());
  check((await saved('queue:')).list.join() === [A, B, C].join(), `with nothing queued, the queue becomes what is playing and the rest of its folder (${(await saved('queue:')).list.join()})`);
  await p.evaluate(() => document.querySelector('#mini .pl-shuf')?.click());
  check(await p.evaluate(() => [...document.querySelectorAll('#queueFly .item')].filter((b) => /^Add the rest/.test(b.textContent)).map((b) => b.textContent).join()) === 'Add the rest of “tunes” · 2 before the queue,Add the rest of “tunes” · 2 after the queue', '  and the shuffle button\'s menu offers it, before the queue or after it');
  await p.keyboard.press('Escape');
  // The music button on the note box (a phone's): in the accent while sound plays, grey when it does not.
  const tint = () => p.evaluate(() => { const b = document.getElementById('musicBtn'), probe = document.createElement('i'); probe.style.color = 'var(--accent2)'; document.body.append(probe); const acc = getComputedStyle(probe).color; probe.remove(); return { on: getComputedStyle(b).color === acc, c: getComputedStyle(b).color, acc }; });
  let lit = await tint();
  check(lit.on, `the note box's music button is in the accent while a track plays (${lit.c}, the accent ${lit.acc})`);
  const made = n.made;   // the sound elements made by now (the player's, and the one the volume is tried on): no more are to be

  // "Play next": the last of the queue put straight after what is playing; then that line says so and is not pressable.
  // A line of the queue: one up, one down, and a ⋯ whose menu has play next, to the top, to the bottom.
  const line = (path) => `.pane.active .player .qhead ~ .track[data-path="${path}"]`, more = (path) => line(path) + ' .mvs button.more';
  const onLine = await p.evaluate((q) => [...document.querySelectorAll(q + ' .mvs button')].map((b) => b.dataset.icon).join(), line(B));
  check(onLine === 'up,down,more', `a line of the queue has one up, one down and a menu (${onLine})`);
  // What is playing is the middle of the list (2 December 2026: the history above it, the queue below): it is not moved.
  check(await p.evaluate((q) => !document.querySelector(q + ' .mvs'), line(A)), 'the line of what is playing has no up, down or menu');
  let m = await menu(more(B));
  check(m.map((x) => x.t + (x.off ? ' (off)' : '')).join() === 'Play next (off),To the top of the queue (off),To the bottom of the queue' && await fitsMenu(), `its menu: play next, to the top, to the bottom; off where they would change nothing; on the screen (${m.map((x) => x.t + (x.off ? ' (off)' : '')).join()})`);
  await p.keyboard.press('Escape');
  await menu(more(C));
  await pick('Play next');
  check((await saved('queue:')).list.join() === [A, C, B].join(), `"play next" puts a track straight after what is playing (${(await saved('queue:')).list.join()})`);
  await menu(more(B));
  await pick('To the top of the queue');
  check((await saved('queue:')).list.join() === [A, B, C].join(), `"to the top" from the menu: next to play, never above what is playing (${(await saved('queue:')).list.join()})`);
  await menu(more(B));
  await pick('To the bottom of the queue');
  check((await saved('queue:')).list.join() === [A, C, B].join(), `"to the bottom" from the menu (${(await saved('queue:')).list.join()})`);
  await p.evaluate((q) => document.querySelector(q + ' .mvs button[data-icon="up"]').click(), line(B));
  await p.evaluate((q) => document.querySelector(q + ' .mvs button[data-icon="down"]').click(), line(B));
  check((await saved('queue:')).list.join() === [A, C, B].join(), 'up and down move a line one place');

  // The speed: its button says what it is; the slider in its flyout changes the element, and it is kept.
  check(await p.textContent('.pane.active .player .pl-speed') === '1×', 'the speed\'s button says 1× to begin with');
  // The large player's rows: what plays, the place in the track, then how it plays and keeping it.
  const rows = await p.evaluate(() => [...document.querySelectorAll('.pane.active .player .pl-all > .pl-row')].map((r) => [...r.children].map((c) => c.dataset.icon || c.className.split(' ').pop()).join(' ')));
  check(rows.length === 3 && /^prev back10 (play|pause) on10 next$/.test(rows[0]) && /^pl-seek pl-time$/.test(rows[1]) && new RegExp('^shuffle repeat1? pl-speed ' + (iphone ? '' : 'fade ') + '(keep|kept)$').test(rows[2]), `the player's buttons that play are over the place in the track; shuffle, repeat, the speed and keeping it under it (${rows.join(' / ')})`);
  await p.evaluate(() => document.querySelector('.pane.active .player .pl-speed').click());
  await until(() => !document.getElementById('speedFly').hidden);
  await p.evaluate(() => { const s = document.querySelector('#speedFly input'); s.value = 1.5; s.dispatchEvent(new Event('input')); });
  n = await now();
  check(n.rate === 1.5 && await p.textContent('.pane.active .player .pl-speed') === '1.5×' && (await saved('view')).speed === 1.5, `the slider sets the speed of what is playing, and it is kept (${n.rate})`);
  const fits = await p.evaluate(() => { const r = document.getElementById('speedFly').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight; });
  check(fits, 'its flyout fits a phone\'s screen');
  await p.keyboard.press('Escape');
  check(await p.evaluate(() => document.getElementById('speedFly').hidden), '  and goes on Escape');

  // The end of a track: the next was read ahead, so its address was made before this one ended, and it begins on the
  // same element, at the speed chosen.
  await until((x) => window.__urls.length >= 2, null, 10000).catch(() => {});
  const before = await p.evaluate(() => window.__urls.length);
  const first = n.src;
  await p.evaluate(() => { const a = window.__auds.find((x) => !x.paused && x.src); a.currentTime = a.duration - 0.6; });
  await until((was) => window.__auds.some((a) => !a.paused && a.src && a.src !== was && a.currentTime > 0.2), first, 10000);
  n = await now();
  check(await title() === 'c.wav', `at its end the next in the queue plays (${await title()})`);
  check(n.blob && n.known >= 0 && n.known < before, `  from a copy read ahead while the one before played (address ${n.known + 1} of ${before} made by then)`);
  check(n.n === 1 && n.made === made && (iphone || !(await saved('view')).crossfade), `  on the same element: none made for it, one playing (${n.made} made, ${n.n} playing)`);
  check(n.rate === 1.5, `  at the speed chosen (${n.rate})`);

  // The system's controls.
  const ms = await p.evaluate(() => Object.keys(window.__ms).filter((k) => window.__ms[k]).sort());
  check(['nexttrack', 'pause', 'play', 'previoustrack', 'seekto'].every((k) => ms.includes(k)) && !ms.includes('seekforward') && !ms.includes('seekbackward'), `the system's controls have play, pause, next, previous and the place, and no ten-second steps in their place (${ms.join(', ')})`);
  await p.evaluate(() => window.__ms.pause());
  await p.waitForTimeout(200);
  n = await now();
  const state = await p.evaluate(() => navigator.mediaSession.playbackState);
  check(n.paused && state === 'paused' && await p.getAttribute('.pane.active .player .pl-play', 'aria-label') === 'Play', `pause from the lock screen pauses, and the reader's button follows (${state})`);
  lit = await tint();
  check(!lit.on, `  and the note box's music button is grey again (${lit.c})`);
  // Paused by a press: looking at the reader again does not start it.
  await p.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')); window.dispatchEvent(new Event('pageshow')); });
  await p.waitForTimeout(300);
  check((await now()).paused, '  and it stays paused when the reader is looked at again');
  await p.evaluate(() => window.__ms.play());
  await until(() => window.__auds.some((a) => !a.paused));
  await p.evaluate(() => window.__ms.seekto({ seekTime: 12 }));
  await p.waitForTimeout(300);
  n = await now();
  check(!n.paused && n.at >= 12 && n.at < 14, `play, and the place dragged on the lock screen (${n.at.toFixed(1)} s)`);

  // Paused by the system (a call, another app's sound), not by a press: it starts again when the reader is looked at.
  await p.evaluate(() => window.__auds.find((a) => a.src).pause());
  await p.waitForTimeout(200);
  check((await now()).paused, 'paused by the system');
  await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await until(() => window.__auds.some((a) => !a.paused), null, 5000).then(() => check(true, '  it starts again when the reader is looked at'), () => check(false, '  it starts again when the reader is looked at'));

  // The file stops with an error (its address gone): opened again where it was.
  await p.evaluate(() => { const a = window.__auds.find((x) => x.src); a.pause(); });   // its place is written down as it pauses
  await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await until(() => window.__auds.some((a) => !a.paused), null, 5000).catch(() => {});
  const bad = await p.evaluate(() => { const a = window.__auds.find((x) => x.src); const was = a.src; a.src = 'blob:' + location.origin + '/00000000-0000-0000-0000-000000000000'; return was; });
  await until((gone) => window.__auds.some((a) => !a.paused && a.src.startsWith('blob:') && !a.src.endsWith('000000000000') && a.currentTime > 11), bad, 10000)
    .then(async () => { const x = await now(); check(await title() === 'c.wav' && x.made === made, `a file that stops with an error is opened again where it was (${x.at.toFixed(1)} s)`); }, async () => check(false, `a file that stops with an error is opened again where it was (${JSON.stringify(await now())})`));

  // Next from the lock screen; then the reader closed and opened, still with the server off: what was playing is
  // ready again, paused, at its place.
  await p.evaluate(() => window.__ms.nexttrack());
  await until(() => navigator.mediaSession.metadata?.title === 'b.wav' && window.__auds.some((a) => !a.paused && a.currentTime > 0.2), null, 10000).then(() => check(true, 'next from the lock screen plays the next in the queue'), () => check(false, 'next from the lock screen plays the next in the queue'));
  await p.evaluate(() => { window.__ms.seekto({ seekTime: 20 }); });
  await p.waitForTimeout(400);
  await p.evaluate(() => window.__ms.pause());
  await p.waitForTimeout(200);
  await start();
  await until(() => window.__auds.some((a) => a.src && a.readyState >= 1 && a.currentTime > 1), null, 15000).catch(() => {});
  n = await now();
  check(!!n && n.paused && n.blob && n.at >= 19.5 && n.at < 22 && await title() === 'b.wav' && n.rate === 1.5, `after the reader is opened again with the server off, what was playing is ready, paused, at its place and speed (${JSON.stringify(n && { paused: n.paused, at: n.at, rate: n.rate })}, ${await title()})`);
  check(await p.evaluate(() => /b\.wav/.test(document.getElementById('mini').textContent) && !document.getElementById('mini').hidden), '  and named in the small player');

  // A track's menu stays open while the players are drawn again (a thumbnail had, the connection changing: 28 November
  // 2026, asked: "Play next doesnt work at least on mobile"), beside the button drawn in its button's place, and works.
  await until(() => document.querySelector('.pane.active .player .pl-play'));
  await until((x) => document.querySelector(`.pane.active [data-q="${x}"]`), A);
  await p.evaluate(() => document.querySelector('.pane.active .player .qhead .qclear')?.click());
  await menu(qBtn(A));
  const rep = () => p.evaluate(() => document.querySelector('.pane.active .player [data-icon^="repeat"]').click());
  for (let i = 0; i < 3; i++) await rep();   // each a redraw of every player; three bring repeat back to where it was
  const kept = await p.evaluate((q) => { const f = document.getElementById('trackFly'), b = document.querySelector(q); return { open: !f.hidden, lines: [...f.querySelectorAll('.item')].map((x) => x.textContent).join(), at: !!b && b.getAttribute('aria-expanded') === 'true' }; }, qBtn(A));
  check(kept.open && kept.at && kept.lines === 'Play next,Add last', `a track's menu stays open through the players drawn again, beside its button drawn anew (${JSON.stringify(kept)})`);
  // "Play next" with nothing queued: what is playing, this, then the rest of its folder, so the music goes on after it.
  await pick('Play next');
  check((await saved('queue:')).list.join() === [B, A, C].join(), `  and "play next" with nothing queued queues what is playing, it, then the rest of the folder (${(await saved('queue:')).list.join()})`);

  // Stopped by the system a moment before its end, the end not said (an iPhone with an estimated length): what follows plays.
  await p.evaluate(() => window.__ms.play());
  await until(() => window.__auds.some((a) => !a.paused && a.currentTime > 0.2));
  await p.evaluate(() => { const a = window.__auds.find((x) => !x.paused && x.src); a.currentTime = a.duration - 0.3; a.pause(); });
  await until(() => navigator.mediaSession.metadata?.title === 'a.wav' && window.__auds.some((a) => !a.paused && a.currentTime > 0.2), null, 10000)
    .then(() => check(true, 'a track paused by the system at its very end, with no end said, goes on to the next'), async () => check(false, `a track paused by the system at its very end, with no end said, goes on to the next (${await title()})`));

  // After a track: one at a time, from the shuffle button's flyout. At the end the player stops, the next ready, paused.
  await p.evaluate(() => document.querySelector('.pane.active .player .pl-shuf').click());
  await until(() => !document.getElementById('queueFly').hidden);
  const after = await p.evaluate(() => [...document.querySelectorAll('#queueFly .after button')].map((b) => b.textContent + (b.getAttribute('aria-pressed') === 'true' ? '*' : '')).join());
  check(after === 'Play on*,Stop', `the shuffle button's flyout has "after a track": play on (as before) or stop (${after})`);
  await p.evaluate(() => [...document.querySelectorAll('#queueFly .after button')].find((b) => b.textContent === 'Stop').click());
  check((await saved('view')).oneAtATime === true, '  "stop" is kept on this device');
  await p.keyboard.press('Escape');
  await p.evaluate(() => { const a = window.__auds.find((x) => !x.paused && x.src); a.currentTime = a.duration - 0.5; });
  await until(() => navigator.mediaSession.metadata?.title === 'c.wav', null, 10000).catch(() => {});
  await p.waitForTimeout(1200);
  n = await now();
  check(await title() === 'c.wav' && n.paused && n.at < 0.5 && await p.getAttribute('.pane.active .player .pl-play', 'aria-label') === 'Play', `one at a time: at the end the player stops, the next ready at its start (${await title()}, ${JSON.stringify(n && { paused: n.paused, at: n.at })})`);
  await p.evaluate(() => window.__ms.play());
  await until(() => navigator.mediaSession.metadata?.title === 'c.wav' && window.__auds.some((a) => !a.paused && a.currentTime > 0.2), null, 5000).then(() => check(true, '  and play from the lock screen plays it'), () => check(false, '  and play from the lock screen plays it'));
  await p.evaluate(() => document.querySelector('.pane.active .player .pl-shuf').click());
  await until(() => !document.getElementById('queueFly').hidden);
  await p.evaluate(() => [...document.querySelectorAll('#queueFly .after button')].find((b) => b.textContent === 'Play on').click());
  check((await saved('view')).oneAtATime === false, '  and "play on" turns it back');
  await p.keyboard.press('Escape');

  // "Play next" with nothing queued while the last track of its folder plays: the folder that comes next follows, so
  // the music does not come down to two tracks going back and forth.
  await p.evaluate(() => document.querySelector('.pane.active .player .qhead .qclear').click());
  await menu(qBtn(A));
  await pick('Play next');
  check((await saved('queue:')).list.join() === [C, A, ART].join(), `"play next" with nothing queued, the last of its folder playing: it, then the folder that comes next (${(await saved('queue:')).list.join()})`);
  // A menu kept through a redraw says what holds now: the queue cleared under it, "take out" becomes "add last".
  const was = (await menu(qBtn(A))).map((x) => x.t).join();
  await p.evaluate(() => document.querySelector('.pane.active .player .qhead .qclear').click());
  const is = await p.evaluate(() => ({ open: !document.getElementById('trackFly').hidden, lines: [...document.querySelectorAll('#trackFly .item')].map((b) => b.textContent).join() }));
  check(was === 'Play next,Take out of the queue' && is.open && is.lines === 'Play next,Add last', `a menu kept through a redraw has its lines brought up to date (${was} → ${JSON.stringify(is)})`);
  await pick('Add last');
  check((await saved('queue:')).list.join() === A, `  and the line pressed does what it now says (${(await saved('queue:')).list.join()})`);

  // Repeat one, the track taken as ended at a pause by the system: it begins again, and at its real end once more
  // (the mark of an end taken at a pause is let go when it plays again).
  for (let i = 0; i < 3 && (await saved('queue:')).repeat !== 'one'; i++) await rep();
  await p.evaluate(() => window.__ms.play());
  await until(() => window.__auds.some((a) => !a.paused && a.currentTime > 0.2));
  const one = await title();
  await p.evaluate(() => { const a = window.__auds.find((x) => !x.paused && x.src); a.currentTime = a.duration - 0.3; a.pause(); });
  await until(() => window.__auds.some((a) => !a.paused && a.currentTime > 0.2 && a.currentTime < 5), null, 8000).catch(() => {});
  await p.evaluate(() => { const a = window.__auds.find((x) => !x.paused && x.src); if (a) a.currentTime = a.duration - 0.4; });
  await p.waitForTimeout(1500);
  await until(() => window.__auds.some((a) => !a.paused && a.currentTime > 0.2 && a.currentTime < 5), null, 8000)
    .then(async () => check(await title() === one, `repeat one: taken as ended at a pause it begins again, and again at its real end (${one})`), async () => check(false, `repeat one: taken as ended at a pause it begins again, and again at its real end (${JSON.stringify(await now())})`));
  await ctx.close();
}

try {
  await run('', false);
  await run('[as an iPhone] ', true);
} catch (e) {
  results.push('FAIL  ' + label + e.message.split('\n')[0]);
} finally {
  server?.kill();
  await browser.close();
}
for (const r of results) console.log(r);
for (const e of errors) console.log('page error: ' + e);
const failed = results.filter((r) => r.startsWith('FAIL')).length;
console.log(failed ? `${failed} failed` : 'all passed');
process.exitCode = failed ? 1 : 0;
