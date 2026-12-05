// Your colour on every device (5 December 2026, asked: "theme color/saved colors and saved ripples etc should save and
// sync across devices"), against the real server on a scratch copy of the sample, two devices (a phone by its size and
// a computer, each a browser of its own), the hub's process stopped and started again:
//   - a colour chosen, a favourite and a ripple kept on one are on the hub (hub.json's "ownLook") and on the other
//   - a change on one reaches the other while both are open, with no reload
//   - with the hub's process stopped: each device changes something, has it after a reload, and both have both once
//     the hub is back; a favourite taken out on one while away is out on the other, not brought back by it
//   - a device in another theme is not put in Your colour by what another device chose
//
//   node test/ownsync.mjs     (npm run test:ownsync)     (needs server-cpp/hubd built, and a Chromium)
// HUB_TEST_PORT moves it off 4457; HUB_TEST_SHOTS=<folder> leaves pictures there.
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { covered } from './cover.mjs';   // HUB_TEST_COVER=<folder>: which code this suite runs (test:map)

const here = dirname(fileURLToPath(import.meta.url)), hubDir = resolve(here, '..'), repo = resolve(hubDir, '..');
const work = join(repo, 'server-cpp', 'build', 'ownsync-test'), ws = join(work, 'ws');
const port = Number(process.env.HUB_TEST_PORT || 4457), base = `http://localhost:${port}`;
const shots = process.env.HUB_TEST_SHOTS || '';
let server, fails = 0;
const check = (ok, what) => { if (!ok) fails++; console.log((ok ? 'ok    ' : 'FAIL  ') + what); };
async function startHub() {
  const hubd = process.env.HUBD || join(repo, 'server-cpp', process.platform === 'win32' ? 'hubd.exe' : 'hubd');
  if (!existsSync(hubd)) throw new Error(`no server at ${hubd}: build it first (cd server-cpp && make)`);
  server = spawn(hubd, [ws, '--port', String(port), '--www', hubDir, '--state', join(work, 'state'), '--workspaces', join(work, 'workspaces'), '--index-settle', '0'], { stdio: 'ignore' });
  for (let i = 0; i < 50; i++) { try { if ((await fetch(base + '/')).ok) return; } catch { /* not yet */ } await new Promise((ok) => setTimeout(ok, 200)); }
  throw new Error('the hub did not start');
}
async function stopHub() { const gone = new Promise((ok) => server.once('exit', ok)); server.kill(); await gone; }
process.on('exit', () => { try { server?.kill(); } catch { /* gone already */ } });
let browser;
for (const t of [process.env.HUB_TEST_BROWSER && { executablePath: process.env.HUB_TEST_BROWSER }, { channel: 'chrome' }, {}].filter(Boolean)) {
  try { browser = await chromium.launch({ headless: true, ...t }); break; } catch { /* the next */ }
}
if (!browser) throw new Error('no browser found');
covered(browser, 'ownsync');

rmSync(work, { recursive: true, force: true });
mkdirSync(ws, { recursive: true });
cpSync(join(repo, 'sample'), ws, { recursive: true });
await startHub();

const until = async (f, ms = 20000) => { const end = Date.now() + ms; let v; while (Date.now() < end) { try { v = await f(); } catch { v = null; } if (v) return v; await new Promise((ok) => setTimeout(ok, 250)); } return null; };
const hubReg = async () => { const c = await (await fetch(base + '/api/config')).json(); return Object.fromEntries((c.ownLook || []).map((x) => [x.k, x.v])); };
async function device(opts) {
  const ctx = await browser.newContext(opts), p = await ctx.newPage();
  const open = async () => { await p.goto(base + '/', { waitUntil: 'domcontentloaded' }); await p.waitForFunction(() => document.querySelector('#ownHex')?.value && document.documentElement.dataset.theme, null, { timeout: 30000 }); await p.waitForTimeout(1500); };
  await open();
  // The shell kept, so the reader starts with the hub's process stopped.
  await p.waitForFunction(async () => !!(await navigator.serviceWorker?.getRegistration())?.active && (await caches.keys()).length > 0, null, { timeout: 30000 });
  return {
    p, open,
    hex: () => p.evaluate(() => document.querySelector('#ownHex').value),
    setHex: (h) => p.evaluate((h) => { const e = document.querySelector('#ownHex'); e.value = h; e.dispatchEvent(new Event('change')); }, h),
    press: (id) => p.evaluate((id) => document.querySelector('#' + id).click(), id),
    favs: () => p.evaluate(() => [...document.querySelectorAll('#ownFavs .ownUse')].map((b) => b.textContent.trim()).sort()),
    dropFav: (h) => p.evaluate((h) => [...document.querySelectorAll('#ownFavs .ownFav')].find((l) => l.textContent.includes(h))?.querySelector('.ownDrop').click(), h),
    ripples: () => p.evaluate(() => [...document.querySelectorAll('#ownRipples option')].map((o) => o.value).filter((v) => /^\d+$/.test(v))),
    pressed: (id) => p.evaluate((id) => document.querySelector('#' + id).getAttribute('aria-pressed') === 'true', id),
    theme: () => p.evaluate(() => document.documentElement.dataset.theme),
    setTheme: (t) => p.evaluate((t) => { const e = document.querySelector('#theme'); e.value = t; e.dispatchEvent(new Event('change')); }, t),
    due: () => p.evaluate(() => Object.entries(localStorage).filter(([k]) => k.endsWith('ownRegDue')).map(([, v]) => v).join()),
  };
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

try {
  const phone = await device({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const desk = await device({ viewport: { width: 1280, height: 800 } });

  // The computer reads in Plain; the phone chooses a colour, keeps it a favourite and keeps its ripple.
  await desk.setTheme('plain');
  await phone.setHex('#0047ab');
  await phone.press('ownSave');
  await phone.press('ownKeepCloth');
  const seed = (await phone.ripples())[0];
  check(await phone.theme() === 'custom' && !!seed, 'the phone is in Your colour, its ripple kept');
  let reg = await until(async () => { const r = await hubReg(); return r.colour === '0047ab' && r['fav:0047ab'] === '1' && /-r[0-9a-z]+$/.test(r.fx || '') && Object.keys(r).some((k) => k.startsWith('ripple:')) && r; });
  const kept = reg && reg['ripple:' + Number(seed).toString(36)];
  check(!!reg, 'the hub holds the colour, the favourite, the ripple in use and the kept ripple (' + JSON.stringify(await hubReg()) + ')');
  check(await until(async () => (await desk.hex()) === '#0047ab' && same(await desk.favs(), ['#0047ab']) && same(await desk.ripples(), [seed]) && await desk.pressed('ownKeepCloth') !== null), 'the computer, open all along, has the colour, the favourite and the ripple with no reload');
  check(await desk.theme() === 'plain', 'and stays in Plain: another device\'s colour does not change the theme in use');
  check(await until(async () => (await phone.due()).split(',').every((v) => v === 'false')), 'nothing left to send on the phone');

  // A new device (a browser that kept nothing) starts with them.
  const third = await device({ viewport: { width: 1024, height: 768 } });
  check(await until(async () => (await third.hex()) === '#0047ab' && same(await third.favs(), ['#0047ab']) && same(await third.ripples(), [seed])), 'a device opened for the first time has them');
  await third.p.context().close();

  // The hub's process stopped: each changes something of its own.
  await stopHub();
  await phone.setHex('#c0ffee');
  await phone.press('ownSave');
  await phone.dropFav('#0047ab');
  await desk.press('ownPop');
  await desk.setHex('#0047ab');          // the same colour again: the computer is now in Your colour, nothing new to send for it
  await desk.setHex('#112233');
  await desk.press('ownSave');
  await desk.setHex('#0047ab');
  await new Promise((ok) => setTimeout(ok, 1500));
  await phone.setHex('#000001');
  await phone.setHex('#c0ffee');         // the phone's colour is the one chosen last (the same colour set again would be no change)
  await phone.open();
  check((await phone.hex()) === '#c0ffee' && same(await phone.favs(), ['#c0ffee']), 'hub stopped: after a reload the phone has its colour and its favourites as changed (' + await phone.hex() + ' ' + JSON.stringify(await phone.favs()) + ')');
  check((await phone.due()).includes('true'), 'and knows it has something to send');
  await desk.open();
  check(await desk.pressed('ownPop') && same(await desk.favs(), ['#0047ab', '#112233']), 'hub stopped: after a reload the computer has its switch and its favourite (' + JSON.stringify(await desk.favs()) + ')');
  if (shots) { mkdirSync(shots, { recursive: true }); await phone.p.screenshot({ path: join(shots, 'own-colour-hub-stopped-phone.png') }); }

  // The hub back: both have both.
  await startHub();
  await phone.open(); await desk.open();
  reg = await until(async () => { const r = await hubReg(); return r.colour === 'c0ffee' && r['fav:0047ab'] === '' && r['fav:c0ffee'] === '1' && r['fav:112233'] === '1' && /^pop/.test(r.fx || '') && r['ripple:' + Number(seed).toString(36)] === kept && r; }, 40000);
  check(!!reg, 'the hub back: it holds the later colour, both new favourites, the removal, the switch, and the ripple as it was kept (' + JSON.stringify(await hubReg()) + ')');
  for (const [name, d] of [['the phone', phone], ['the computer', desk]]) {
    const ok = await until(async () => (await d.hex()) === '#c0ffee' && same(await d.favs(), ['#112233', '#c0ffee']) && await d.pressed('ownPop') && same(await d.ripples(), [seed]), 30000);
    check(!!ok, `${name} has the colour chosen last, both favourites, not the one taken out, the switch and the ripple (${await d.hex()} ${JSON.stringify(await d.favs())})`);
    check(await until(async () => (await d.due()).split(',').every((v) => v === 'false')), `${name} has nothing left to send`);
  }
  if (shots) { await phone.press('themeBtn').catch(() => {}); await desk.p.screenshot({ path: join(shots, 'own-colour-synced-desktop.png') }); }
} finally {
  await browser.close();
  if (server.exitCode === null && server.signalCode === null) await stopHub();
}
console.log(fails ? `${fails} failed` : 'ownsync: all passed');
process.exit(fails ? 1 : 0);
