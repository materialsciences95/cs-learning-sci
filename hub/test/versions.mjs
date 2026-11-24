// "Replace the others with this…" in a set's versions strip (19 November 2026; REVIEW.md 147): on a phone, one version
// of three is put in place of the others, wherever they are; then, with the server's process stopped, the copy this
// device kept of a replaced version is the new one. A scratch workspace under server-cpp/build/versions-test/ (ignored
// by git); never the live workspace.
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

const NEW = pdf('The chosen version'), OLD = pdf('An older version, longer');
rmSync(work, { recursive: true, force: true });
for (const d of ['notes', 'maths', 'old', 'books', 'served']) mkdirSync(join(ws, d), { recursive: true });
writeFileSync(join(ws, 'FRONTPAGE.md'), '# Versions\n\nA scratch workspace.\n');
writeFileSync(join(ws, 'notes', 'notes.json'), '[]\n');
writeFileSync(join(ws, 'maths', 'Rosen Discrete Maths.pdf'), NEW);              // the one chosen
writeFileSync(join(ws, 'old', 'Rosen Discrete Maths (1).pdf'), OLD);            // the same ending: replaced at its path
writeFileSync(join(ws, 'books', 'rosen-discrete-maths.md'), '# Rosen\n\nThe notes taken as markdown.\n');   // another ending: replaced beside it as .pdf
// A file another program keeps (js/keptby.js; 23 November 2026): the job app's attachment with the old version's very
// bytes, and one with the chosen one's. Neither is a version of the document, and neither is touched.
const ATT = `Apps/JobAppApp/attachments/${sha(OLD)}.bin`, ATT2 = `Apps/JobAppApp/attachments/${sha(NEW)}.bin`;
mkdirSync(join(ws, 'Apps', 'JobAppApp', 'attachments'), { recursive: true });
writeFileSync(join(ws, ATT), OLD);
writeFileSync(join(ws, ATT2), NEW);
const A = 'maths/Rosen Discrete Maths.pdf', B = 'old/Rosen Discrete Maths (1).pdf', C = 'books/rosen-discrete-maths.md', C2 = 'books/rosen-discrete-maths.pdf';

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

try {
  await startHub();
  await fetch(base + '/api/notes', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ doc: C, quote: 'notes taken', text: 'a made-up note' }) });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'allow' });
  ctx.setDefaultTimeout(20000);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  const until = (fn, arg, timeout = 20000) => p.waitForFunction(fn, arg, { timeout });
  const start = async (doc) => { await p.goto(base + (doc ? '/?doc=' + encodeURIComponent(doc) : '/')); await until(() => document.querySelector('#tree .file, #tree summary')); };
  const shot = async (file) => { if (shots) await p.screenshot({ path: join(shots, file) }); };
  const keptSize = (path) => p.evaluate(async (path) => { const { store, idb } = await import('/local.js'); return (await idb.size('docs', store.get('hub:config')?.root + '|' + path)) || 0; }, path);
  await start();
  await p.evaluate(() => navigator.serviceWorker.ready);
  if (!(await p.evaluate(() => !!navigator.serviceWorker.controller))) await start();

  // Keep the old PDF on this device, from its own page's keep mark.
  await start(B);
  await until((path) => document.querySelector(`button[data-keep="${CSS.escape(path)}"]`), B);
  await p.evaluate((path) => document.querySelector(`button[data-keep="${CSS.escape(path)}"]`).click(), B);
  await until((path) => document.querySelector(`button[data-keep="${CSS.escape(path)}"]`)?.classList.contains('kept'), B, 30000);
  const before = await keptSize(B);
  check(before === OLD.length, `the old version is kept on this device first (${before} bytes, the file ${OLD.length})`);

  // The set's line in its folder, its strip, and the dialog.
  await start('FRONTPAGE.md');
  // The short front page (21 November 2026) has the versions behind "Folders, as before…".
  await until(() => document.querySelector('.pane.active .homeFolders button'));
  await p.evaluate(() => { const b = document.querySelector('.pane.active .homeFolders button'); if (/Folders, as before/.test(b.textContent)) b.click(); });
  await until(() => document.querySelector('.pane.active details.alike .item .versions'));
  await p.evaluate(() => { const d = document.querySelector('.pane.active details.alike'); d.open = true; d.scrollIntoView(); d.querySelector('.item .versions').click(); });
  await until(() => document.querySelectorAll('.pane.active .versionsStrip .version').length === 3);
  await p.evaluate((path) => { const r = document.querySelector(`.pane.active .versionsStrip .version[data-path="${CSS.escape(path)}"]`); r.scrollIntoView({ block: 'center' }); [...r.querySelectorAll('button')].find((b) => b.textContent === 'replace the others with this…').click(); }, A);
  await until(() => !document.getElementById('gate').hidden && document.querySelectorAll('#gate .replacePlan li').length === 2);
  const ask = await p.evaluate(() => ({ title: document.querySelector('#gate h2').textContent, lines: [...document.querySelectorAll('#gate .replacePlan li')].map((li) => li.className + ': ' + li.textContent), go: [...document.querySelectorAll('#gate button.danger')].map((b) => b.textContent), wide: document.documentElement.scrollWidth <= innerWidth }));
  check(/^Replace the other versions with/.test(ask.title) && ask.go[0] === 'Replace all 2' && ask.wide, `the dialog asks, with one button that does it (${JSON.stringify({ title: ask.title, go: ask.go })})`);
  check(ask.lines.some((l) => /^replace: .*old · replaced by this one.*on this device: fetched again/.test(l)) && ask.lines.some((l) => /^move: .*books · taken away; this one put there as “rosen-discrete-maths\.pdf”.*its note goes aside with it/.test(l)), `each other version is listed with what becomes of it, its notes and this device's copy (${JSON.stringify(ask.lines)})`);
  await shot('dialog-phone.png');

  // Nothing changed until it is pressed.
  check(sha(readFileSync(join(ws, B))) === sha(OLD) && existsSync(join(ws, C)), 'nothing is written before the button is pressed');
  await p.evaluate(() => document.querySelector('#gate button.danger').click());
  await until(() => /replaced\./.test(document.querySelector('#gate .replaceSay')?.textContent || ''), null, 60000);
  const said = await p.evaluate(() => ({ say: document.querySelector('#gate .replaceSay').textContent, lines: [...document.querySelectorAll('#gate .replacePlan li')].map((li) => li.className + ': ' + li.textContent) }));
  check(/^2 of 2 replaced\. 1 on this device fetched again\.$/.test(said.say) && said.lines.every((l) => /done/.test(l) && /✓/.test(l)), `it says what was done, line by line (${JSON.stringify(said)})`);
  await shot('done-phone.png');

  // On the hub: B is the chosen bytes; C went aside and C2 is the chosen bytes; A is as it was.
  check(sha(readFileSync(join(ws, B))) === sha(NEW), 'the version with the same ending is now the chosen one, at its own path');
  check(!existsSync(join(ws, C)) && existsSync(join(ws, C2)) && sha(readFileSync(join(ws, C2))) === sha(NEW), 'the one with another ending went, and the chosen one is beside where it was, under its name');
  check(sha(readFileSync(join(ws, A))) === sha(NEW), 'the chosen one is as it was');
  check(sha(readFileSync(join(ws, ATT))) === sha(OLD) && sha(readFileSync(join(ws, ATT2))) === sha(NEW) && !ask.lines.some((l) => /JobAppApp|attachments/.test(l)), 'the job app\'s files with the same bytes were never in the set, and are as they were');
  {
    // The hub's own answer, once its pass has been over the workspace: the same bytes are a set, without the job app's files.
    let same = { sets: [] };
    for (let i = 0; i < 60; i++) { const ix = await (await fetch(base + '/api/index')).json(); same = await (await fetch(base + '/api/same')).json(); if (ix.whole && same.sets.some((x) => x.includes(A))) break; await new Promise((ok) => setTimeout(ok, 500)); }
    const mine = same.sets.find((x) => x.includes(A)) || [];
    check(mine.includes(B) && mine.includes(C2) && !same.sets.some((x) => x.some((q) => /JobAppApp/i.test(q))), `the hub's sets of the same bytes hold the user's three and none of the job app's (${JSON.stringify(same.sets)})`);
    const files = await (await fetch(base + '/api/files?path=' + encodeURIComponent('Apps/JobAppApp/attachments'))).json();
    check(files.length === 2, `its files are still listed to it (${files.length})`);
  }
  const removed = await (await fetch(base + '/api/removed')).json();
  check([B, C].every((x) => removed.some((r) => r.from === x)), `what was replaced is kept aside, to be put back (${removed.map((r) => r.from).join(', ')})`);
  const after = await keptSize(B);
  check(after === NEW.length, `this device's copy of the replaced version is the new one, read back (${after} bytes, the chosen ${NEW.length})`);

  // The hub's process stopped: the replaced version opens from this device, and is the new one.
  await p.evaluate(() => document.querySelector('#gate button.main')?.click());
  await p.waitForTimeout(800);
  await stopHub();
  await start(B);
  await until(() => document.querySelector('#panes .pane.active .viewer.pdfv canvas'), null, 30000);
  await until(() => /The chosen version/.test(document.querySelector('#panes .pane.active .viewer.pdfv')?.textContent || ''), null, 30000).catch(() => {});
  const text = await p.evaluate(() => document.querySelector('#panes .pane.active .viewer.pdfv')?.textContent || '');
  check(/The chosen version/.test(text), `with the hub off the replaced version opens from this device as the chosen one (${JSON.stringify(text.slice(0, 80))})`);
  await shot('opened-server-off-phone.png');
  await ctx.close();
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
