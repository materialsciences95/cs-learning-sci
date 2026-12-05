// "Replace the others with this…" in a set's versions strip (19 November 2026; REVIEW.md 147; a removal since 24
// November 2026, REVIEW.md 190), and "Delete…" in a file's menu: on a phone, one version of three is kept and the others
// are taken off the hub, their notes and collections moved onto it, this device's copy of one let go at once and a
// computer's when it next reaches the hub; on the computer a file is deleted from its menu, put back, and deleted again,
// and the phone lets its copy go. Then, with the server's process stopped, neither device lists what was removed, and
// the one kept opens. A scratch workspace under server-cpp/build/versions-test/ (ignored by git); never the live one.
//
//   node test/versions.mjs           (needs server-cpp/hubd built, and a Chromium: see test/browser.mjs)
//
// HUBD=<path> tests another copy of the server; HUB_TEST_BROWSER=<path> names the browser; HUB_TEST_PORT moves it off 4433;
// HUB_TEST_SHOTS=<folder> leaves pictures of the dialog, the result and the copy opened with the hub off there.
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { covered } from './cover.mjs';   // HUB_TEST_COVER=<folder>: which code this suite runs (test:map)

// The folders are not drawn anywhere unless the settings' "show the storage folders" is on (foldersShown in app.js; 5
// December 2026): pressed here, for the checks of what is drawn only then (the old lists by folder, the versions on the
// front page).
const foldersOn = (p) => p.evaluate(async () => {
  const wait = (f) => new Promise((ok) => { const t = setInterval(() => { if (f()) { clearInterval(t); ok(); } }, 50); });
  const sb = document.getElementById('settingsBtn'), sw = () => document.getElementById('foldersSwitch');
  if (!sw()) sb.click();
  await wait(sw);
  if (/^show/.test(sw().textContent)) { sw().click(); await wait(() => /^hide/.test(sw()?.textContent || '')); }
  sb.click();
});
const here = dirname(fileURLToPath(import.meta.url)), hubDir = resolve(here, '..'), repo = resolve(hubDir, '..');
const work = join(repo, 'server-cpp', 'build', 'versions-test'), ws = join(work, 'ws');
const port = Number(process.env.HUB_TEST_PORT || 4433), base = `http://localhost:${port}`;
const shots = process.env.HUB_TEST_SHOTS || '';
const results = [], errors = [];
const check = (ok, what) => results.push((ok ? 'ok    ' : 'FAIL  ') + what);
const sha = (b) => createHash('sha256').update(b).digest('hex');

// A PDF of one page saying `words`.
function pdf(words) {
  const objs = [], add = (s) => objs.push(Buffer.from(s, 'latin1'));
  const text = `BT /F1 28 Tf 72 700 Td (${words}) Tj ET`;
  add('<< /Type /Catalog /Pages 2 0 R >>');
  add('<< /Type /Pages /Kids [4 0 R] /Count 1 >>');
  add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  add('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 5 0 R /Resources << /Font << /F1 3 0 R >> >> >>');
  add(`<< /Length ${text.length} >>\nstream\n${text}\nendstream`);
  let out = Buffer.from('%PDF-1.4\n', 'latin1');
  const at = [];
  objs.forEach((o, i) => { at.push(out.length); out = Buffer.concat([out, Buffer.from(`${i + 1} 0 obj\n`, 'latin1'), o, Buffer.from('\nendobj\n', 'latin1')]); });
  const xref = out.length, table = `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + at.map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('');
  return Buffer.concat([out, Buffer.from(table + `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`, 'latin1')]);
}

const NEW = pdf('The chosen version'), OLD = pdf('An older version, longer'), GONE = pdf('A file to delete');
rmSync(work, { recursive: true, force: true });
for (const d of ['notes', 'maths', 'old', 'books', 'misc']) mkdirSync(join(ws, d), { recursive: true });
writeFileSync(join(ws, 'FRONTPAGE.md'), '# Versions\n\nA scratch workspace.\n');
writeFileSync(join(ws, 'notes', 'notes.json'), '[]\n');
writeFileSync(join(ws, 'maths', 'Rosen Discrete Maths.pdf'), NEW);              // the one chosen
writeFileSync(join(ws, 'old', 'Rosen Discrete Maths (1).pdf'), OLD);            // another version, kept on both devices
writeFileSync(join(ws, 'books', 'rosen-discrete-maths.md'), '# Rosen\n\nThe notes taken as markdown.\n');   // another ending
writeFileSync(join(ws, 'misc', 'Throwaway notes.pdf'), GONE);                    // deleted from its menu
// A file another program keeps (js/keptby.js; 23 November 2026): the job app's attachment with the old version's very
// bytes, and one with the chosen one's. Neither is a version of the document, and neither is touched.
const ATT = `Apps/JobAppApp/attachments/${sha(OLD)}.bin`, ATT2 = `Apps/JobAppApp/attachments/${sha(NEW)}.bin`;
mkdirSync(join(ws, 'Apps', 'JobAppApp', 'attachments'), { recursive: true });
writeFileSync(join(ws, ATT), OLD);
writeFileSync(join(ws, ATT2), NEW);
const A = 'maths/Rosen Discrete Maths.pdf', B = 'old/Rosen Discrete Maths (1).pdf', C = 'books/rosen-discrete-maths.md', D = 'misc/Throwaway notes.pdf';
const enc = (p) => p.split('/').map(encodeURIComponent).join('/').replace(/\(/g, '%28').replace(/\)/g, '%29');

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

let browser;
for (const t of [process.env.HUB_TEST_BROWSER && { executablePath: process.env.HUB_TEST_BROWSER }, { channel: 'chrome' }, {}].filter(Boolean)) {
  try { browser = await chromium.launch({ headless: true, ...t }); break; } catch { /* the next */ }
}
if (!browser) throw new Error('no browser found');
covered(browser, 'versions');

// A device: a browser context of its own, with what the checks need of its page.
async function device(phone) {
  const ctx = await browser.newContext(phone ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'allow' } : { viewport: { width: 1280, height: 820 }, serviceWorkers: 'allow' });
  ctx.setDefaultTimeout(20000);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push((phone ? 'phone: ' : 'computer: ') + e.message));
  const until = (fn, arg, timeout = 20000) => p.waitForFunction(fn, arg, { timeout });
  const start = async (doc) => { await p.goto(base + (doc ? '/?doc=' + encodeURIComponent(doc) : '/')); await until(() => document.querySelector('#tree .file, #tree summary')); };
  const shot = async (file) => { if (shots) await p.screenshot({ path: join(shots, file) }); };
  const keptSize = (path) => p.evaluate(async (path) => { const { store, idb } = await import('/local.js'); return (await idb.size('docs', store.get('hub:config')?.root + '|' + path)) || 0; }, path);
  const keep = async (path) => {
    await start(path);
    await until((path) => document.querySelector(`button[data-keep="${CSS.escape(path)}"]`), path);
    await p.evaluate((path) => document.querySelector(`button[data-keep="${CSS.escape(path)}"]`).click(), path);
    await until((path) => document.querySelector(`button[data-keep="${CSS.escape(path)}"]`)?.classList.contains('kept'), path, 30000);
    return keptSize(path);
  };
  await start();
  await p.evaluate(() => navigator.serviceWorker.ready);
  if (!(await p.evaluate(() => !!navigator.serviceWorker.controller))) await start();
  return { ctx, p, until, start, shot, keptSize, keep };
}
// The open document's menu: a phone's ⋯ in its bar, a computer's right press on the open tab.
async function pageMenu(dv, phone) {
  if (phone) { if (!(await dv.p.isVisible('#mMore'))) await dv.p.click('#bareFull').catch(() => {}); await dv.p.click('#mMore'); }
  else await dv.p.evaluate(() => { const t = document.querySelector('#panes .pane.active .tab.active') || document.querySelector('.tab.active'); const r = t.getBoundingClientRect(); t.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.x + 10, clientY: r.y + 10 })); });
  await dv.until(() => !document.getElementById('itemMenu').hidden, null, 5000);
  return dv.p.evaluate(() => [...document.querySelectorAll('#itemMenu button')].map((b) => b.textContent));
}

try {
  await startHub();
  await fetch(base + '/api/notes', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ doc: C, quote: 'notes taken', text: 'a made-up note on the markdown' }) });
  const onB = await (await fetch(base + '/api/notes', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ doc: B, quote: '', headingText: 'page 1', text: 'a made-up note on the old PDF' }) })).json();
  await fetch(base + '/api/notes', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ doc: D, quote: '', headingText: 'page 1', text: 'a made-up note on the file deleted' }) });
  await fetch(base + '/api/config', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ collections: [{ id: 'maths', name: 'Maths', ts: 1, items: [{ target: enc(B), ts: 1 }] }] }) });

  const ph = await device(true), pc = await device(false);
  const pcB = await pc.keep(B);
  check(pcB === OLD.length, `the computer keeps the old version first (${pcB} bytes)`);
  const phB = await ph.keep(B), phD = await ph.keep(D);
  check(phB === OLD.length && phD === GONE.length, `the phone keeps the old version and the file to be deleted first (${phB}, ${phD} bytes)`);

  // The set's line in its folder, its strip, and the dialog, on the phone.
  const p = ph.p, until = ph.until;
  await ph.start('FRONTPAGE.md');
  // The short front page (21 November 2026) has the versions behind "Folders, as before…".
  await until(() => document.getElementById('settingsBtn'));
  await foldersOn(p);
  await until(() => document.querySelector('.pane.active details.alike .item .versions'));
  await p.evaluate(() => { const d = document.querySelector('.pane.active details.alike'); d.open = true; d.scrollIntoView(); d.querySelector('.item .versions').click(); });
  await until(() => document.querySelectorAll('.pane.active .versionsStrip .version').length === 3);
  await p.evaluate((path) => { const r = document.querySelector(`.pane.active .versionsStrip .version[data-path="${CSS.escape(path)}"]`); r.scrollIntoView({ block: 'center' }); [...r.querySelectorAll('button')].find((b) => b.textContent === 'replace the others with this…').click(); }, A);
  await until(() => !document.getElementById('gate').hidden && document.querySelectorAll('#gate .replacePlan li').length === 2);
  const ask = await p.evaluate(() => ({ title: document.querySelector('#gate h2').textContent, lines: [...document.querySelectorAll('#gate .replacePlan li')].map((li) => li.className + ': ' + li.textContent), go: [...document.querySelectorAll('#gate button.danger')].map((b) => b.textContent), wide: document.documentElement.scrollWidth <= innerWidth }));
  check(/^Replace the other versions with/.test(ask.title) && ask.go[0] === 'Remove all 2' && ask.wide, `the dialog asks, with one button that does it (${JSON.stringify({ title: ask.title, go: ask.go })})`);
  check(ask.lines.some((l) => /^remove: .*old · removed from the hub.*its note moves onto this one.*on this device: its copy goes/.test(l)) && ask.lines.some((l) => /^remove: .*books · removed from the hub.*its note moves onto this one/.test(l)), `each other version is listed as removed, with its notes and this device's copy (${JSON.stringify(ask.lines)})`);
  await ph.shot('replace-dialog-phone.png');

  // Nothing changed until it is pressed.
  check(sha(readFileSync(join(ws, B))) === sha(OLD) && existsSync(join(ws, C)), 'nothing is written before the button is pressed');
  await p.evaluate(() => document.querySelector('#gate button.danger').click());
  await until(() => /removed\./.test(document.querySelector('#gate .replaceSay')?.textContent || ''), null, 60000);
  const said = await p.evaluate(() => ({ say: document.querySelector('#gate .replaceSay').textContent, lines: [...document.querySelectorAll('#gate .replacePlan li')].map((li) => li.className + ': ' + li.textContent) }));
  check(/^2 of 2 removed\. 2 notes moved onto this one\.$/.test(said.say) && said.lines.every((l) => /done/.test(l) && /✓/.test(l)), `it says what was done, line by line (${JSON.stringify(said)})`);
  await ph.shot('replace-done-phone.png');

  // On the hub: B and C are gone (kept aside), A is as it was, the notes and the collection are on A.
  check(!existsSync(join(ws, B)) && !existsSync(join(ws, C)), 'the other versions are no longer in the workspace');
  check(sha(readFileSync(join(ws, A))) === sha(NEW), 'the chosen one is as it was');
  check(sha(readFileSync(join(ws, ATT))) === sha(OLD) && sha(readFileSync(join(ws, ATT2))) === sha(NEW) && !ask.lines.some((l) => /JobAppApp|attachments/.test(l)), 'the job app\'s files with the same bytes were never in the set, and are as they were');
  const docs = await (await fetch(base + '/api/docs')).json();
  check(!docs.some((d) => d.path === B || d.path === C) && docs.some((d) => d.path === A), `the hub lists only the one kept (${docs.map((d) => d.path).filter((x) => /Rosen|rosen/.test(x)).join(', ')})`);
  const all = await (await fetch(base + '/api/notes')).json(), moved = all.filter((n) => /made-up note on the (markdown|old PDF)/.test(n.text));
  check(moved.length === 2 && moved.every((n) => n.doc === A && n.from?.doc) && moved.some((n) => n.id === onB.id), `both notes are on the one kept, ids kept, each saying where it was (${JSON.stringify(moved.map((n) => ({ doc: n.doc, from: n.from?.doc, placed: n.placed })))})`);
  const cfg = await (await fetch(base + '/api/config')).json(), maths = (cfg.collections || []).find((c) => c.id === 'maths');
  check(maths && maths.items.length === 1 && maths.items[0].target === enc(A), `the collection that held the old version holds the one kept (${JSON.stringify(maths?.items)})`);
  const removed = await (await fetch(base + '/api/removed')).json();
  check([B, C].every((x) => removed.some((r) => r.from === x)), `what was removed is kept aside, to be put back (${removed.map((r) => r.from).join(', ')})`);
  check((await ph.keptSize(B)) === 0, 'the phone\'s copy of the old version is let go of at once');
  await p.evaluate(() => document.querySelector('#gate button.main')?.click());

  // The computer, at its next reach of the hub: its copy of the old version goes too.
  await pc.start();
  await pc.until(async (path) => { const { store, idb } = await import('/local.js'); return !(await idb.size('docs', store.get('hub:config')?.root + '|' + path)); }, B, 20000).catch(() => {});
  check((await pc.keptSize(B)) === 0, 'the computer lets go of its copy of the removed version when it next reaches the hub');

  // "Delete…" on the computer, from the open file's menu; then "Put it back", then deleted again.
  await pc.start(D);
  await pc.until(() => document.querySelector('#panes .pane.active .viewer.pdfv canvas'), null, 30000);
  let menu = await pageMenu(pc, false);
  check(menu[0] === 'Open' || menu.includes('Delete…'), `the file's menu has "Delete…" (${JSON.stringify(menu)})`);
  check(menu.includes('Delete…'), 'Delete is offered');
  await pc.p.evaluate(() => [...document.querySelectorAll('#itemMenu button')].find((b) => b.textContent === 'Delete…').click());
  await pc.until(() => !document.getElementById('gate').hidden && document.querySelector('#gate.deleteAsk, #gate .deleteAsk, .deleteAsk'));
  const dask = await pc.p.evaluate(() => ({ title: document.querySelector('#gate h2').textContent, text: document.querySelector('.deleteAsk').textContent }));
  check(/^Delete “/.test(dask.title) && /every device/.test(dask.text) && /seven days/.test(dask.text) && /Its note stays with it/.test(dask.text), `it asks first, saying where it goes and how to put it back (${JSON.stringify(dask)})`);
  await pc.shot('delete-dialog-desktop.png');
  await pc.p.evaluate(() => document.querySelector('.deleteAsk button.danger').click());
  await pc.until(() => document.querySelector('.deleteDone'));
  check(!existsSync(join(ws, D)) && (await (await fetch(base + '/api/removed')).json()).some((r) => r.from === D), 'the file is off the hub, kept aside');
  const tabs = await pc.p.evaluate((path) => [...document.querySelectorAll('.tab')].some((t) => t.title === path), D);
  check(!tabs, 'its tab is closed');
  await pc.shot('delete-done-desktop.png');
  await pc.p.evaluate(() => [...document.querySelectorAll('.deleteDone button')].find((b) => b.textContent === 'Put it back').click());
  await pc.until(() => document.getElementById('gate').hidden || !document.querySelector('.deleteDone'));
  await new Promise((ok) => setTimeout(ok, 500));
  check(existsSync(join(ws, D)) && (await (await fetch(base + '/api/notes')).json()).some((n) => n.doc === D), '"Put it back" brings it back where it was, its note with it');
  await pc.start(D);
  await pc.until(() => document.querySelector('#panes .pane.active .viewer.pdfv canvas'), null, 30000);
  await pageMenu(pc, false);
  await pc.p.evaluate(() => [...document.querySelectorAll('#itemMenu button')].find((b) => b.textContent === 'Delete…').click());
  await pc.until(() => document.querySelector('.deleteAsk button.danger'));
  await pc.p.evaluate(() => document.querySelector('.deleteAsk button.danger').click());
  await pc.until(() => document.querySelector('.deleteDone'));
  check(!existsSync(join(ws, D)), 'deleted again');
  await pc.p.evaluate(() => document.querySelector('.deleteDone button.main')?.click());

  // The phone, at its next reach of the hub: its copy of the deleted file goes.
  await ph.start();
  await until(async (path) => { const { store, idb } = await import('/local.js'); return !(await idb.size('docs', store.get('hub:config')?.root + '|' + path)); }, D, 20000).catch(() => {});
  check((await ph.keptSize(D)) === 0, 'the phone lets go of its copy of the deleted file when it next reaches the hub');
  // The phone's own menu has it too.
  await ph.start(A);
  await until(() => document.querySelector('#panes .pane.active .viewer.pdfv canvas'), null, 30000);
  menu = await pageMenu(ph, true);
  check(menu.includes('Delete…'), `a phone's ⋯ has "Delete…" (${JSON.stringify(menu)})`);
  await ph.shot('delete-in-menu-phone.png');
  await p.keyboard.press('Escape').catch(() => {});

  // Keep the one kept on the phone, then stop the hub's process: neither device lists what was removed, the one kept opens.
  await ph.keep(A);
  await pc.keep(A);
  await stopHub();
  for (const [dv, name, phone] of [[ph, 'phone', true], [pc, 'desktop', false]]) {
    await dv.start(A);
    await dv.until(() => document.querySelector('#panes .pane.active .viewer.pdfv canvas'), null, 30000).catch(() => {});
    const listed = await dv.p.evaluate(async (paths) => { const { store } = await import('/local.js'); const docs = store.get('docs:' + store.get('hub:config')?.root) || []; return paths.filter((x) => docs.some((d) => d.path === x)); }, [B, C, D]);
    check(!listed.length, `with the hub off, the ${name} lists none of what was removed (${JSON.stringify(listed)})`);
    if (phone) {
      await dv.until(() => /The chosen version/.test(document.querySelector('#panes .pane.active .viewer.pdfv')?.textContent || ''), null, 30000).catch(() => {});
      const text = await dv.p.evaluate(() => document.querySelector('#panes .pane.active .viewer.pdfv')?.textContent || '');
      check(/The chosen version/.test(text), `with the hub off the one kept opens from the phone (${JSON.stringify(text.slice(0, 60))})`);
    }
    // The notes panel of the one kept holds the moved notes.
    const n = await dv.p.evaluate(() => document.body.textContent.includes('a made-up note on the old PDF'));
    if (!phone) check(n, 'with the hub off, the moved note is shown on the one kept');
    await dv.shot(`server-off-${name}.png`);
  }
  await ph.ctx.close(); await pc.ctx.close();
} catch (e) {
  results.push('FAIL  ' + (e.stack || e.message));
} finally {
  await browser.close();
  try { server?.kill(); } catch { /* gone */ }
}
for (const e of errors) results.push('FAIL  page error: ' + e);
console.log(results.join('\n'));
const bad = results.filter((r) => r.startsWith('FAIL')).length;
console.log(`versions: ${results.length - bad} of ${results.length} checks ok`);
process.exit(bad ? 1 : 0);
