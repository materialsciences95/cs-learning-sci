// The sides changed over (8 December 2026, asked: "In theme settings allow switching the orientation so that the notes
// panel opens on the left instead, and the file list if its open comes on the right"; REVIEW.md): "notes on the left" in
// the Look (view.flip, body.flip; applyLayout in app.js; index.html, "The sides changed over").
// In Chromium, with the hub running and then with its process stopped: a computer (the columns are the notes, the page,
// the right pane, the file list; the sidebar tucked away peeks from the right; turned off, all as before), a phone
// upright (the file list the drawer at the right, the notes still the sheet at the foot) and a phone on its side (the
// list at the right, the notes at the left). Not WebKit, not the iPhone.
//   node test/flip.mjs [--shots <folder>]        (needs server-cpp/hubd built)
import { spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const hubDir = join(dirname(fileURLToPath(import.meta.url)), '..'), root = join(hubDir, '..');
const hubd = join(root, 'server-cpp', process.platform === 'win32' ? 'hubd.exe' : 'hubd');
if (!existsSync(hubd)) { console.log('no server-cpp/hubd: build it first (cd server-cpp && make)'); process.exit(1); }
const shotsAt = process.argv.indexOf('--shots'), shots = shotsAt > 0 ? process.argv[shotsAt + 1] : '';
if (shots) mkdirSync(shots, { recursive: true });
const work = mkdtempSync(join(tmpdir(), 'hub-flip-')), ws = join(work, 'ws'), port = 4300 + Math.floor(Math.random() * 90);
cpSync(join(root, 'sample'), ws, { recursive: true });
let failed = 0, server = null;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'}  ${what}`); if (!ok) failed++; };
const start = async () => {
  server = spawn(hubd, [ws, '--port', String(port), '--www', hubDir, '--state', join(work, 'state'), '--workspaces', join(work, 'workspaces'), '--index-settle', '0'], { stdio: 'ignore' });
  for (let i = 0; i < 50; i++) { try { if ((await fetch(`http://localhost:${port}/api/config`)).ok) return; } catch {} await new Promise((r) => setTimeout(r, 100)); }
  throw new Error('the hub did not start');
};
const stop = () => new Promise((r) => { if (!server) return r(); server.once('exit', r); server.kill(); server = null; });
const url = `http://localhost:${port}/`;
const boxes = (p) => p.evaluate(() => {
  const box = (id) => { const e = document.getElementById(id), r = e.getBoundingClientRect(); return { l: Math.round(r.left), r: Math.round(r.right), t: Math.round(r.top), w: Math.round(r.width), shown: !!e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden' }; };
  return { side: box('side'), work: box('work'), right: box('right'), left: box('left'), notes: box('notes'), rightDoc: box('rightDoc'), edge: box('sideEdge'), W: innerWidth, H: innerHeight,
    notesIn: document.getElementById('notes').parentElement.id, flip: document.body.classList.contains('flip'), wide: document.body.classList.contains('flipWide') };
});
const ready = async (p) => { await p.waitForFunction(() => document.querySelector('#tree .file, #tree summary, #seek'), null, { timeout: 20000 }); await p.waitForTimeout(600); };
const pressFlip = async (p) => {   // as a person does: the Look, then its switch
  await p.evaluate(() => document.getElementById('lookBtn').click());
  await p.waitForSelector('#gate .lookMenu #flipToggle');
  await p.evaluate(() => document.querySelector('#gate .lookMenu #flipToggle').click());
  const on = await p.evaluate(() => document.getElementById('flipToggle').getAttribute('aria-pressed') === 'true');
  await p.keyboard.press('Escape');
  await p.waitForFunction(() => document.getElementById('gate').hidden);
  return on;
};
const shot = async (p, name) => { if (shots) await p.screenshot({ path: join(shots, name + '.png') }); };

let browser = null;
for (const t of [process.env.HUB_TEST_BROWSER && { executablePath: process.env.HUB_TEST_BROWSER }, { channel: 'chrome' }, {}].filter(Boolean)) {
  try { browser = await chromium.launch({ headless: true, ...t }); break; } catch { /* the next */ }
}
if (!browser) { console.log('no Chrome, Edge or Chromium found (HUB_TEST_BROWSER names one)'); process.exit(1); }
try {
  await start();
  // ---- a computer -------------------------------------------------------------------------------------------------
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'allow', deviceScaleFactor: shots ? 2 : 1 });
    const p = await ctx.newPage();
    await p.goto(url); await ready(p);
    await p.evaluate(() => navigator.serviceWorker.ready);
    if (!(await p.evaluate(() => !!navigator.serviceWorker.controller))) { await p.reload(); await ready(p); }
    const notesOn = async (on) => { if ((await p.evaluate(() => !document.getElementById('right').classList.contains('no-notes'))) !== on) await p.evaluate(() => document.getElementById('notesToggle').click()); await p.waitForTimeout(150); };
    const sideOn = async (on) => { if ((await p.evaluate(() => !document.body.classList.contains('side-closed'))) !== on) await p.evaluate(() => document.getElementById(document.body.classList.contains('side-closed') ? 'sideEdge' : 'sideToggle').click()); await p.waitForTimeout(250); };
    await sideOn(true); await notesOn(true);
    let b = await boxes(p);
    check(!b.flip && b.side.l === 0 && b.right.r === b.W && b.notesIn === 'right' && !b.left.shown, 'as it was: the file list at the left edge, the notes in the right column');
    check(await p.evaluate(() => document.getElementById('lookHeld').contains(document.getElementById('flipToggle'))), 'the switch is with the Look\'s switches over any theme (high contrast, soft edges)');
    check(await pressFlip(p), '"notes on the left" pressed in the Look: on');
    b = await boxes(p);
    check(b.flip && b.wide && b.notesIn === 'left' && b.left.shown && b.left.l === 0 && b.notes.l === 0, 'the notes are a column at the left edge');
    check(b.side.shown && b.side.r === b.W && b.side.l === b.work.r, 'the file list is at the right edge, against the page');
    check(b.left.r === b.work.l && !b.right.shown && b.left.w + b.work.w + b.side.w === b.W, 'the notes, the page and the list fill the window, the empty right column taking no room');
    await shot(p, 'notes-left-desktop');
    await notesOn(false);
    b = await boxes(p);
    check(!b.left.shown && b.work.l === 0 && b.side.r === b.W, 'the notes closed: the page reaches the left edge, the list stays at the right');
    await notesOn(true);
    // a document on the right: it stays on the right, between the page and the list
    const doc = await p.evaluate(() => { const f = document.querySelector('#tree .file[data-path$=".md"], #tree .file'); return f?.dataset.path || ''; });
    await p.locator('#tree .file', { hasText: 'Documents' }).first().click({ modifiers: ['Control'] });   // a Ctrl press opens it on the right
    await p.waitForTimeout(500);
    b = await boxes(p);
    if (b.right.shown) {
      check(b.left.l === 0 && b.left.r === b.work.l && b.work.r === b.right.l && b.right.r === b.side.l && b.side.r === b.W, 'with a document on the right: notes, page, right pane, file list, in that order');
      check(b.notesIn === 'left' && b.rightDoc.w >= b.right.w - 1, 'the right pane has its column to itself, the notes not under it');
      await shot(p, 'notes-left-right-pane-desktop');
      await p.evaluate(() => document.querySelector('.closeRight')?.click());
      await p.waitForTimeout(300);
    } else check(false, `a document could not be put on the right (${doc || 'no file'})`);
    // the sidebar tucked away: its edge and its peek are at the right
    await sideOn(false);
    b = await boxes(p);
    check(b.edge.shown && b.edge.r === b.W && b.side.l >= b.W - 1 && b.work.r <= b.W, 'the sidebar tucked away: its edge is the strip at the right, the list out past it');
    await p.hover('#sideEdge');
    await p.waitForTimeout(400);
    b = await boxes(p);
    check(b.side.r === b.W && b.side.l < b.W - 200, 'hovered, it peeks in from the right');
    await p.mouse.move(400, 400);
    await sideOn(true);
    // kept, and the same with the hub's process stopped
    check(await p.evaluate(async () => (await import('/local.js')).store.get('view')?.flip === true), 'kept on this device with the view');
    await p.waitForTimeout(1600);
    const sent = await (await fetch(url + 'api/config')).json();
    check(sent.look?.flip === true && Object.keys(sent.look).length <= 16, `sent with the look, which the hub keeps whole (${Object.keys(sent.look || {}).length} values of 16)`);
    await stop();
    await p.reload(); await ready(p);
    b = await boxes(p);
    check(b.flip && b.wide && b.notesIn === 'left' && b.left.l === 0 && b.side.r === b.W, 'the hub stopped, the page opened again: the sides are still changed over');
    await shot(p, 'notes-left-server-off-desktop');
    check(!(await pressFlip(p)), 'pressed again, the hub still stopped: off');
    b = await boxes(p);
    check(!b.flip && !b.wide && b.notesIn === 'right' && !b.left.shown && b.side.l === 0 && b.right.r === b.W && b.notes.r === b.W, 'and everything is where it was: the list at the left, the notes in the right column');
    await pressFlip(p);
    await start();
    await ctx.close();
  }
  // ---- a device that has chosen nothing takes it from the hub --------------------------------------------------------
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' });
    const p = await ctx.newPage();
    await p.goto(url); await ready(p);
    await p.waitForFunction(() => document.body.classList.contains('flip'), null, { timeout: 8000 }).catch(() => {});
    const b = await boxes(p);
    check(b.flip && b.side.r === b.W, 'a new device starts with the sides as the hub has them');
    await ctx.close();
  }
  // ---- a phone, upright and on its side --------------------------------------------------------------------------------
  for (const [name, viewport] of [['upright', { width: 390, height: 844 }], ['on its side', { width: 844, height: 390 }]]) {
    const ctx = await browser.newContext({ viewport, isMobile: true, hasTouch: true, serviceWorkers: 'allow' });
    const p = await ctx.newPage();
    await p.goto(url); await ready(p);
    await p.evaluate(() => navigator.serviceWorker.ready);
    if (!(await p.evaluate(() => !!navigator.serviceWorker.controller))) { await p.reload(); await ready(p); }
    await p.waitForFunction(() => document.body.classList.contains('flip'), null, { timeout: 8000 }).catch(() => {});
    let b = await boxes(p);
    check(b.flip && !b.wide && b.notesIn === 'right', `a phone ${name}: changed over, the notes kept in their own drawer`);
    const tall = name === 'upright';
    await stop();   // the rest with the hub's process stopped
    await p.reload(); await ready(p);
    await p.evaluate(() => document.getElementById('mFiles').click());
    await p.waitForTimeout(500);
    b = await boxes(p);
    check(b.side.shown && b.side.r === b.W && b.side.l > 0, `a phone ${name}, the hub stopped: the file list is the drawer at the right`);
    if (!tall) check(b.work.l === 0 && b.work.r === b.side.l, 'on its side the page makes room at the right for it');
    await shot(p, `files-right-server-off-phone${tall ? '' : '-sideways'}`);
    // swiped back toward its edge, it goes
    const cdp = await ctx.newCDPSession(p), y = Math.round(b.H / 2), x0 = b.side.l + 40;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x0 + 90, y }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await p.waitForTimeout(400);
    check(await p.evaluate(() => !document.body.classList.contains('m-side')), 'swiped toward the right edge, the list goes');
    await p.evaluate(() => document.getElementById('mNotes').click());
    await p.waitForTimeout(500);
    b = await boxes(p);
    if (tall) check(b.right.shown && b.right.l === 0 && b.right.r === b.W && b.right.t > 200, 'upright the notes are the sheet at the foot, as ever');
    else check(b.right.shown && b.right.l === 0 && b.right.r < b.W && b.work.l === b.right.r, 'on its side the notes are the drawer at the left, the page beside them');
    await shot(p, `notes-server-off-phone${tall ? '' : '-sideways'}`);
    await start();
    await ctx.close();
  }
} catch (e) { console.log('FAIL  ' + (e?.stack || e)); failed++; }
await browser.close();
await stop();
rmSync(work, { recursive: true, force: true });
console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exit(failed ? 1 : 0);
