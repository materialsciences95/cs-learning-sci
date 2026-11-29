// Clips and the Studio (28 November 2026, asked: "do all that", after the review of the Studio and its Ideas), against the
// real server on a scratch copy of the sample, as an iPhone by its name at a phone's size and as a computer, the hub's
// process stopped and started again:
//   - the Studio opens with Ideas open, counts by what they are, a finger's buttons on a phone, nothing off the screen
//   - a clip is kept with its true first words, listed at once, the box emptied only then and ready for the next
//   - what is typed in the box is kept through a redraw from elsewhere (words, caret, focus) and through a reload
//   - a refusal for want of room leaves the words and says why
//   - a clip's line has the item menu, "Open" first, "Edit…" in it; an edit replaces the same file, id and created kept
//   - "Write a clip…" from any page ("+" on a computer, ⋯ on a phone) keeps one under the tags given
//   - the Clips page lists the clips written here
//   - a recorded take has no lone "Close"; saved, the memo is in Ideas at once
//   - Studying says how many moments are past the 40 drawn
//   - with the hub's process stopped: a clip is kept, first, says it waits, is there after a reload, is changed, and is
//     sent once, as changed, when the hub is back
//
//   node test/clips.mjs [phone|desktop]     (npm run test:clips)     (needs server-cpp/hubd built, and a Chromium)
// HUB_TEST_PORT moves it off 4455; HUB_TEST_SHOTS=<folder> leaves pictures there. Chromium's stand-in microphone.
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { covered } from './cover.mjs';   // HUB_TEST_COVER=<folder>: which code this suite runs (test:map)

const here = dirname(fileURLToPath(import.meta.url)), hubDir = resolve(here, '..'), repo = resolve(hubDir, '..');
const work = join(repo, 'server-cpp', 'build', 'clips-test'), ws = join(work, 'ws');
const port = Number(process.env.HUB_TEST_PORT || 4455), base = `http://localhost:${port}`;
const shots = process.env.HUB_TEST_SHOTS || '';
const log = (...a) => console.log(...a);
let server;
async function startHub() {
  const hubd = process.env.HUBD || join(repo, 'server-cpp', process.platform === 'win32' ? 'hubd.exe' : 'hubd');
  if (!existsSync(hubd)) throw new Error(`no server at ${hubd}: build it first (cd server-cpp && make)`);
  server = spawn(hubd, [ws, '--port', String(port), '--www', hubDir, '--state', join(work, 'state'), '--workspaces', join(work, 'workspaces'), '--index-settle', '0'], { stdio: 'ignore' });
  for (let i = 0; i < 50; i++) { try { if ((await fetch(base + '/')).ok) return; } catch { /* not yet */ } await new Promise((ok) => setTimeout(ok, 200)); }
  throw new Error('the hub did not start');
}
async function stopHub() { const gone = new Promise((ok) => server.once('exit', ok)); server.kill(); await gone; }
const enc = (s) => new TextEncoder().encode(s), safe = (n) => [(n >> 21) & 0x7f, (n >> 14) & 0x7f, (n >> 7) & 0x7f, n & 0x7f];
function tagged(tags) { const body = Object.entries(tags).flatMap(([k, v]) => { const b = [3, ...enc(v)]; return [...enc(k), ...safe(b.length), 0, 0, ...b]; }); return Buffer.from([...enc('ID3'), 4, 0, 0, ...safe(body.length), ...body, 0xff, 0xfb, 0x90, 0, ...new Array(2000).fill(0)]); }
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.4 Mobile/15E148 Safari/604.1';
const args = ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'];
let browser;
for (const t of [process.env.HUB_TEST_BROWSER && { executablePath: process.env.HUB_TEST_BROWSER }, { channel: 'chrome' }, {}].filter(Boolean)) {
  try { browser = await chromium.launch({ headless: true, args, ...t }); break; } catch { /* the next */ }
}
if (!browser) throw new Error('no browser found');
covered(browser, 'clips');
let fails = 0;
async function run(name, phone) {
  const check = (ok, what) => { if (!ok) fails++; log((ok ? 'ok    ' : 'FAIL  ') + name + ': ' + what); };
  rmSync(work, { recursive: true, force: true });
  mkdirSync(ws, { recursive: true });
  cpSync(join(repo, 'sample'), ws, { recursive: true });
  for (const d of ['notes', 'Tracks', 'Voice memos', 'Clips']) mkdirSync(join(ws, d), { recursive: true });
  writeFileSync(join(ws, 'Tracks', 'demo one.mp3'), tagged({ TIT2: 'Demo one', TPE1: 'Me', TALB: 'Demos', TRCK: '1' }));
  writeFileSync(join(ws, 'Tracks', 'so what.mp3'), tagged({ TIT2: 'So What', TPE1: 'Miles Davis', TALB: 'Kind of Blue', TRCK: '1' }));
  writeFileSync(join(ws, 'Voice memos', 'memo chorus hum.m4a'), tagged({}));
  writeFileSync(join(ws, 'Clips', 'take 3.mp4'), Buffer.from([0, 0, 0, 24, 102, 116, 121, 112]));
  writeFileSync(join(ws, 'notes', 'notes.json'), JSON.stringify(Array.from({ length: 45 }, (_, i) => ({ id: 'n' + i, doc: 'Tracks/so what.mp3', heading: '', headingText: '0:' + String(i).padStart(2, '0'), quote: '', type: '', text: 'point ' + i, ts: '2026-11-20T10:00:00Z', status: 'open', media: { t: i, stamp: true } }))) + '\n');
  await startHub();
  const ts = '2026-11-20T10:00:00Z', item = (t) => ({ label: t.split('/').pop(), target: t.split('/').map(encodeURIComponent).join('/'), ts });
  const tags = [{ tag: 'idea', ts, items: [item('Voice memos/memo chorus hum.m4a'), item('Clips/take 3.mp4')] }, { tag: 'mine', ts, items: [item('Tracks/demo one.mp3')] }, { tag: 'studying', ts, items: [item('Tracks/so what.mp3')] }];
  const cfg = await (await fetch(base + '/api/config')).json();
  await fetch(base + '/api/config', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...cfg, tags }) });
  const ctx = await browser.newContext({ serviceWorkers: 'allow', permissions: ['microphone'], ...(phone ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, userAgent: IPHONE, deviceScaleFactor: 2 } : { viewport: { width: 1400, height: 900 }, deviceScaleFactor: 2 }) });
  const p = await ctx.newPage(), errors = [];
  p.on('pageerror', (e) => { errors.push(e.message); log(name, 'PAGEERROR', e.message, (e.stack || '').split('\n').slice(1, 3).join(' | ')); });
  p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) log(name, 'console.error', m.text().slice(0, 200)); });
  const until = (fn, arg, timeout = 15000) => p.waitForFunction(fn, arg, { timeout });
  const shot = async (f) => { if (shots) { await p.waitForTimeout(400); await p.screenshot({ path: join(shots, `${f}-${name}.png`) }); } };
  const studio = async () => { await p.goto(base + '/?doc=' + encodeURIComponent('studio:/')); await until(() => document.querySelector('.pane.active .studioPage')); await p.waitForTimeout(800); };
  const rows = () => p.evaluate(() => [...document.querySelectorAll('.pane.active ul.clipLines .clipRow')].map((r) => r.querySelector('b').textContent + ' | ' + r.querySelector('small').textContent));
  const subs = () => p.evaluate(() => [...document.querySelectorAll('.pane.active .studioPage summary')].map((s) => s.textContent.replace(/\s+/g, ' ').trim()));
  const press = (label, root = '.pane.active .clipBar') => p.evaluate(([l, r]) => [...document.querySelectorAll(r + ' button')].find((b) => b.textContent === l).click(), [label, root]);
  try {
    await studio();
    await shot('1-studio');
    const m = await p.evaluate(() => { const h = (s) => Math.round(document.querySelector(s)?.getBoundingClientRect().height || 0); return { rec: h('.pane.active .clipBar button.main'), keep: h('.pane.active .clipBar button:not(.main)'), box: h('.pane.active .clipLine'), open: [...document.querySelectorAll('.pane.active .studioPage details')].map((d) => d.open), ph: document.querySelector('.pane.active .clipLine').placeholder, intro: !!document.querySelector('.pane.active .kindSays'), sw: document.documentElement.scrollWidth, vw: innerWidth }; });
    log(name, JSON.stringify(m), JSON.stringify(await subs()));
    if (phone) check(m.rec >= 44 && m.keep >= 44, `a finger's buttons (${m.rec}, ${m.keep})`);
    check(m.open[1] && !m.intro && m.sw <= m.vw, 'Ideas open to begin with, no paragraph about the page, nothing wider than the screen');
    check((await subs())[1].startsWith('Ideas1 idea') && (await subs())[2].startsWith('My tracks1 track'), 'counts by what they are; a video under Clips/ is not an idea');
    // a clip
    await p.click('.pane.active .clipLine');
    await p.keyboard.insertText('A riff in D: try it over the bridge 🎸');
    await press('Clip it');
    await until(() => document.querySelector('.pane.active ul.clipLines .clipRow'));
    let r = await rows();
    for (let i = 0; i < 40 && !existsSync(join(ws, 'Clips', 'A riff in D try it over the bridge 🎸.md')); i++) await p.waitForTimeout(250);
    check(/^A riff in D: try it over the bridge 🎸 \| /.test(r[0]) && existsSync(join(ws, 'Clips', 'A riff in D try it over the bridge 🎸.md')), `kept with its true first words (${r[0]})`);
    await p.waitForTimeout(400);
    check(await p.evaluate(() => document.querySelector('.pane.active .clipLine').value === '' && document.activeElement?.classList.contains('clipLine')), 'the box emptied once kept, ready for the next');
    // the draft through a redraw from elsewhere (a tag given on another device)
    await p.click('.pane.active .clipLine');
    await p.keyboard.insertText('half a thou');
    const before = await p.evaluate(() => { const b = document.querySelector('.pane.active .clipLine'); b.dataset.mark = 'old'; return b.selectionStart; });
    await p.evaluate(() => [...document.querySelectorAll('.pane.active .studioPage details')][2].querySelector('summary').click());
    await p.click('.pane.active .clipLine');
    const cfg2 = await (await fetch(base + '/api/config')).json();
    const now = (await (await fetch(base + '/api/config')).json()).tags;
    await fetch(base + '/api/config', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...cfg2, tags: now.map((g) => (g.tag === 'mine' ? { ...g, items: [...g.items, item('Tracks/so what.mp3')] } : g)) }) });
    await until(() => /2 tracks/.test([...document.querySelectorAll('.pane.active .studioPage summary')][2]?.textContent || ''), null, 45000).catch(() => {});
    const after = await p.evaluate(() => { const b = document.querySelector('.pane.active .clipLine'); return { v: b.value, fresh: b.dataset.mark !== 'old', focus: document.activeElement === b, at: b.selectionStart }; });
    check(after.fresh && after.v === 'half a thou' && after.focus && after.at === before, `a redraw under the box keeps the words, the caret and the focus (${JSON.stringify(after)}; ${(await subs())[2]})`);
    await p.keyboard.insertText('ght');
    // a reload keeps the draft
    await p.waitForTimeout(500);
    await studio();
    check(await p.evaluate(() => document.querySelector('.pane.active .clipLine').value) === 'half a thought', 'a reload keeps what was typed and not kept');
    // a refusal keeps the words
    await p.evaluate(() => { const real = navigator.storage.estimate.bind(navigator.storage); window.__est = real; navigator.storage.estimate = async () => { const e = await real(); return { ...e, quota: e.usage + 10 }; }; });
    await press('Clip it');
    await p.waitForTimeout(1200);
    const ref = await p.evaluate(() => ({ v: document.querySelector('.pane.active .clipLine').value, said: document.querySelector('.pane.active .clipSaid')?.textContent, hidden: document.querySelector('.pane.active .clipSaid')?.hidden }));
    check(ref.v === 'half a thought' && /Not kept: .*no room.*Your words are still here/.test(ref.said) && !ref.hidden, `refused for want of room, the words stay and it says why (${JSON.stringify(ref)})`);
    await shot('2-refused');
    await p.evaluate(() => { navigator.storage.estimate = window.__est; });
    await press('Clip it');
    await until(() => document.querySelectorAll('.pane.active ul.clipLines .clipRow').length === 2);
    r = await rows();
    check(/^half a thought/.test(r[0]) && /^A riff/.test(r[1]), `newest first (${r.join(' / ')})`);
    // the menu of a line
    await p.evaluate(() => document.querySelector('.pane.active ul.clipLines .clipRow b').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 120, clientY: 300 })));
    await until(() => !document.querySelector('#itemMenu').hidden);
    const menu = await p.evaluate(() => [...document.querySelectorAll('#itemMenu button')].map((b) => b.textContent));
    check(menu[0] === 'Open' && menu.includes('Edit…') && menu.some((x) => /^Tag/.test(x)), `a clip's line has the menu, Open first (${menu.join(', ')})`);
    await shot('3-clip-menu');
    // edit
    await p.evaluate(() => [...document.querySelectorAll('#itemMenu button')].find((b) => b.textContent === 'Edit…').click());
    await until(() => document.querySelector('#gate .clipAsk textarea'));
    check(await p.evaluate(() => document.querySelector('#gate .clipAsk textarea').value) === 'half a thought', 'Edit… opens its words, without its front matter');
    await p.click('#gate .clipAsk textarea');
    await p.keyboard.press('Control+A');
    await p.keyboard.insertText('A whole thought, now.\n\nsecond paragraph');
    await shot('4-edit');
    await press('Save', '#gate');
    await until(() => document.querySelector('#gate').hidden);
    let text = '';
    for (let i = 0; i < 40 && !/A whole thought/.test(text); i++) { await p.waitForTimeout(250); text = readFileSync(join(ws, 'Clips', 'half a thought.md'), 'utf8'); }
    check(/^---\ntitle: "A whole thought, now\."\ntags: \["idea"\]\nid: "hub-[^\n]+\nsource: "hub"\ncreated: [^\n]+\nupdated: [^\n]+\n---\nA whole thought, now\.\n\nsecond paragraph\n$/.test(text) && readdirSync(join(ws, 'Clips')).filter((f) => /thought/.test(f)).length === 1, `the edit replaces the same file, its id and created kept (${JSON.stringify(text.slice(0, 200))})`);
    await until(() => [...document.querySelectorAll('.pane.active ul.clipLines .clipRow b')].some((b) => b.textContent === 'A whole thought, now.'), null, 40000).catch(() => {});
    check((await rows()).some((x) => x.startsWith('A whole thought, now.')), `its line says the new first words (${(await rows()).join(' / ')})`);
    // take it out of #idea
    // capture from any page: the "+" menu (computer) or ⋯ (phone)
    await p.goto(base + '/');
    await until(() => document.querySelector('#tree .file, #tree summary, .kindTile'));
    await p.waitForTimeout(1000);
    if (phone) await p.evaluate(() => document.querySelector('#mMore').click()); else await p.evaluate(() => document.querySelector('#newBtn').click());
    await until(() => [...document.querySelectorAll('#itemMenu button')].some((b) => b.textContent === 'Write a clip…'));
    await shot('5-menu-any-page');
    await p.evaluate(() => [...document.querySelectorAll('#itemMenu button')].find((b) => b.textContent === 'Write a clip…').click());
    await until(() => document.querySelector('#gate .clipAsk textarea'));
    await p.waitForTimeout(300);
    await p.keyboard.insertText('Caught from the front page');
    await p.evaluate(() => { const i = document.querySelector('#gate .tagRow input'); i.value = '#idea #lyrics'; i.dispatchEvent(new Event('input', { bubbles: true })); });
    await shot('6-clip-sheet');
    await press('Keep', '#gate');
    await until(() => document.querySelector('#gate').hidden);
    await p.waitForTimeout(300);
    const saidQ = await p.evaluate(() => { const n = [...document.querySelectorAll('body *')].find((x) => !x.children.length && /^Kept/.test(x.textContent || '') && x.getClientRects().length && getComputedStyle(x).visibility !== 'hidden'); return n ? n.textContent : ''; });   // seen, not only written: the passing line is a phone's
    let c2 = '';
    for (let i = 0; i < 40 && !c2; i++) { await p.waitForTimeout(250); try { c2 = readFileSync(join(ws, 'Clips', 'Caught from the front page.md'), 'utf8'); } catch {} }
    check(/tags: \["idea","lyrics"\]/.test(c2) && /Kept/.test(saidQ || ''), `a clip from any page, under the tags given, and said (${saidQ}; ${JSON.stringify(c2.slice(0, 80))})`);
    // the Clips page
    await p.goto(base + '/?doc=' + encodeURIComponent('kind:clip/'));
    await until(() => document.querySelector('.pane.active .clipsPage'));
    await p.waitForTimeout(800);
    check((await rows()).length === 3, `the Clips page lists the clips written here (${(await rows()).join(' / ')})`);
    await shot('7-clips-page');
    // record an idea: Close is not there with a take waiting; saved, it is in Ideas
    await studio();
    await press('Record an idea');
    await p.waitForTimeout(2200);
    await p.evaluate(() => [...document.querySelectorAll('#gate button')].find((b) => b.textContent === 'Stop').click());
    await p.waitForTimeout(1500);
    const vis = await p.evaluate(() => [...document.querySelectorAll('#gate button')].filter((b) => b.offsetParent).map((b) => b.textContent));
    check(!vis.includes('Close') && vis.includes('Save') && vis.includes('Discard'), `with a take waiting there is no lone Close (${vis.join(', ')})`);
    await shot('8-memo-take');
    await p.evaluate(() => [...document.querySelectorAll('#gate button')].find((b) => b.textContent === 'Save').click());
    await until(() => /5 ideas/.test([...document.querySelectorAll('.pane.active .studioPage summary')][1]?.textContent || ''), null, 10000).catch(() => {});
    const ideasNow = (await subs())[1];
    await p.evaluate(() => [...document.querySelectorAll('#gate button')].filter((b) => b.offsetParent).find((b) => b.textContent === 'Close')?.click());
    check(/^Ideas5 ideas/.test(ideasNow), `the memo saved is in Ideas at once (${ideasNow})`);
    // studying: 40 of 45 and "5 more…"
    await p.evaluate(() => { const d = [...document.querySelectorAll('.pane.active .studioPage details')][3]; if (!d.open) d.querySelector('summary').click(); });
    await p.waitForTimeout(600);
    const more = await p.evaluate(() => [...document.querySelectorAll('.pane.active .studyMoments button')].map((b) => b.textContent).filter((t) => /more/.test(t)));
    check(more.join() === '5 more…', `the moments past 40 are said (${more.join()})`);
    await shot('9-studio-full');
    // server off: a clip made, first in the list, there after a reload, sent when the hub is back
    await p.evaluate(() => navigator.serviceWorker.ready);
    await p.waitForTimeout(1000);
    await stopHub();
    await studio();
    await p.click('.pane.active .clipLine');
    await p.keyboard.insertText('Made with the hub off');
    await press('Clip it');
    await until(() => [...document.querySelectorAll('.pane.active ul.clipLines .clipRow b')].some((b) => b.textContent === 'Made with the hub off'), null, 8000).catch(() => {});
    r = await rows();
    check(/^Made with the hub off \| .*waiting to be sent/.test(r[0]), `with the hub's process stopped, a clip is kept, first, and says it waits (${r[0]})`);
    await shot('10-server-off');
    await studio();
    r = await rows();
    check(/^Made with the hub off \| .*waiting to be sent/.test(r[0]), `and is there, first, after a reload with the hub off (${r[0]})`);
    // edit it while it waits
    await p.evaluate(() => document.querySelector('.pane.active ul.clipLines .clipRow b').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 120, clientY: 300 })));
    await until(() => [...document.querySelectorAll('#itemMenu button')].some((b) => b.textContent === 'Edit…'));
    await p.evaluate(() => [...document.querySelectorAll('#itemMenu button')].find((b) => b.textContent === 'Edit…').click());
    await until(() => document.querySelector('#gate .clipAsk textarea'));
    await p.click('#gate .clipAsk textarea');
    await p.keyboard.press('Control+A');
    await p.keyboard.insertText('Made and changed with the hub off');
    await press('Save', '#gate');
    await until(() => document.querySelector('#gate').hidden);
    await p.waitForTimeout(500);
    await startHub();
    await studio();
    let sent = '';
    for (let i = 0; i < 60 && !sent; i++) { await p.waitForTimeout(500); try { sent = readFileSync(join(ws, 'Clips', 'Made with the hub off.md'), 'utf8'); } catch {} }
    check(/\nMade and changed with the hub off\n$/.test(sent) && readdirSync(join(ws, 'Clips')).filter((f) => /Made/.test(f)).length === 1, `sent when the hub is back, as changed, once (${JSON.stringify(sent.slice(-60))}; ${readdirSync(join(ws, 'Clips')).join(', ')})`);
    await until(() => { const li = document.querySelector('.pane.active ul.clipLines .clipRow'); return li && !/waiting/.test(li.textContent) && li.querySelector('button:not(.clipGo)'); }, null, 20000).catch(() => {});
    r = await rows();
    check(/^Made and changed with the hub off \|/.test(r[0]) && !/waiting/.test(r[0]) && await p.evaluate(() => !!document.querySelector('.pane.active ul.clipLines .clipRow button:not(.clipGo)')), `once sent its line says so no more, and has its keep mark (${r[0]})`);
  } catch (e) { fails++; log(name, 'ERROR', e.message.split('\n')[0], (e.stack.match(/clips\.mjs:\d+/g) || []).slice(-2).join(' ')); if (shots) await p.screenshot({ path: join(shots, `error-${name}.png`) }).catch(() => {}); }
  check(!errors.length, `no error on the page (${errors.join('; ')})`);
  await ctx.close();
  if (server.exitCode === null && server.signalCode === null) await stopHub();
}
process.on('exit', () => { try { server?.kill(); } catch { /* gone already */ } });   // whatever stopped the run, no hub left behind
const which = process.argv[2];
if (!which || which === 'phone') await run('phone', true);
if (!which || which === 'desktop') await run('desktop', false);
await browser.close();
console.log(fails ? `${fails} FAILED` : 'all passed');
process.exit(fails ? 1 : 0);
