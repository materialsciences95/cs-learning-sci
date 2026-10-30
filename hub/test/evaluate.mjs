// The evaluation's measurements (EVALUATION.md), repeatable: a hub of its own on a scratch copy of the sample, under
// server-cpp/build/evaluation/ (ignored by git), walked on a phone and a computer, both ways of getting around.
// It writes report.md and screenshots there, and changes nothing anywhere else. It judges nothing: the numbers and the
// pictures are for a person (or an agent) to read against EVALUATION.md's bars.
//
//   npm run evaluate            (npm run evaluate:win on Windows)
//   node test/evaluate.mjs plain eva     only those themes for the walk (the contrast table always has every theme)
//
// axe-core, the usual automated accessibility check, is used when installed (npm i --no-save axe-core); without it
// the walk still measures targets, type sizes and names. HUB_TEST_BROWSER=<path> names the browser; HUBD the server.
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const here = dirname(fileURLToPath(import.meta.url)), hubDir = resolve(here, '..'), repo = resolve(hubDir, '..');
const work = join(repo, 'server-cpp', 'build', 'evaluation'), ws = join(work, 'ws'), shots = join(work, 'shots');
const port = Number(process.env.HUB_TEST_PORT || 4430), base = `http://localhost:${port}`;
const walkThemes = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const out = [];
const say = (line = '') => { out.push(line); console.log(line); };

// ---- the workspace: the sample, with pictures, sound, a deep folder and notes ----------------------------------------
function png(w, h, [r, g, b]) {
  const crcT = (() => { const t = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc = (buf) => { let c = 0xffffffff; for (const x of buf) c = crcT[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => { const len = Buffer.alloc(4), t = Buffer.from(type), c = Buffer.alloc(4); len.writeUInt32BE(data.length); c.writeUInt32BE(crc(Buffer.concat([t, data]))); return Buffer.concat([len, t, data, c]); };
  const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: w }, () => [r, g, b]).flat())]);
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(Buffer.concat(Array(h).fill(row)))), chunk('IEND', Buffer.alloc(0))]);
}
function wav(seconds) {
  const n = 8000 * seconds, b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(8000, 24); b.writeUInt32LE(16000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  return b;
}
function prepare() {
  rmSync(work, { recursive: true, force: true });
  for (const d of ['notes', 'trips/pictures', 'shelf/topic/deeper', 'music']) mkdirSync(join(ws, d), { recursive: true });
  mkdirSync(shots, { recursive: true }); mkdirSync(join(work, 'state')); mkdirSync(join(work, 'spaces'));
  cpSync(join(repo, 'sample'), ws, { recursive: true });
  [[200, 60, 60], [60, 160, 60], [60, 60, 200], [200, 180, 40]].forEach((c, i) => writeFileSync(join(ws, 'trips', 'pictures', `photo-${i + 1}.png`), png(64, 42, c)));
  for (const n of ['one', 'two']) writeFileSync(join(ws, 'music', `${n}.wav`), wav(3));
  writeFileSync(join(ws, 'trips', 'notes.md'), '# Trip notes\n\nWhere we went, and what we saw on the way.\n');
  writeFileSync(join(ws, 'shelf', 'topic', 'deeper', 'deep.md'), '# Deep doc\n\nA document three folders down.\n');
  writeFileSync(join(ws, 'shelf', 'topic', 'FRONTPAGE.md'), '# Topic\n\nThe topic folder.\n');
  const d = 'c-lessons-project/README.md';
  writeFileSync(join(ws, 'notes', 'notes.json'), JSON.stringify([
    { id: 'n1', doc: d, heading: '', headingText: '', quote: 'actually works', type: '', text: '', ts: '2026-10-28T10:00:00Z', status: 'highlight' },
    { id: 'n2', doc: d, heading: '', headingText: '', quote: 'hiding three pieces of machinery', type: '', text: 'Which three? **memory**, growth, indexing?', ts: '2026-10-28T10:01:00Z', status: 'open' },
  ], null, 1));
}
let server;
async function startHub() {
  const hubd = process.env.HUBD || join(repo, 'server-cpp', process.platform === 'win32' ? 'hubd.exe' : 'hubd');
  if (!existsSync(hubd)) throw new Error(`no server at ${hubd}: build it first (cd server-cpp && make)`);
  server = spawn(hubd, [ws, '--port', String(port), '--www', hubDir, '--state', join(work, 'state'), '--workspaces', join(work, 'spaces')], { stdio: 'ignore' });
  for (let i = 0; i < 50; i++) { try { if ((await fetch(base + '/')).ok) return; } catch { /* not yet */ } await new Promise((r) => setTimeout(r, 200)); }
  throw new Error('the hub did not start');
}
async function launch() {
  for (const t of [process.env.HUB_TEST_BROWSER ? { executablePath: process.env.HUB_TEST_BROWSER } : null, { channel: 'chrome' }, { channel: 'msedge' }, {}].filter(Boolean)) {
    try { return await chromium.launch({ headless: true, ...t }); } catch { /* the next */ }
  }
  throw new Error('no browser found: install Chrome, or name one with HUB_TEST_BROWSER=<path>');
}
let AXE = null;
try { AXE = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8'); } catch { /* optional */ }

const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };
const COMPUTER = { viewport: { width: 1440, height: 900 } };
// What axe does not measure: targets (WCAG 2.5.8: 24 px; 44 px asked of touch), text under 12 px, how many type sizes, unnamed controls.
function measure() {
  const vis = (e) => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth && !e.closest('[hidden], [aria-hidden="true"]'); };
  const ctl = [...document.querySelectorAll('button, a[href], input, select, textarea, [role="button"], summary, [tabindex]:not([tabindex="-1"])')].filter(vis);
  let u24 = 0, u44 = 0, unnamed = 0;
  for (const e of ctl) {
    const r = e.getBoundingClientRect();
    if (!(e.getAttribute('aria-label') || e.getAttribute('aria-labelledby') || e.title || e.textContent.trim() || (e.labels && e.labels.length) || e.placeholder)) unnamed++;
    if (e.tagName === 'A' && e.closest('.md p, .md li')) continue;   // a link in running text is exempt
    if (Math.min(r.width, r.height) < 24) u24++; else if (Math.min(r.width, r.height) < 44) u44++;
  }
  const sizes = new Set();
  let tiny = 0;
  for (const n of document.querySelectorAll('body *')) {
    if (!vis(n) || ![...n.childNodes].some((c) => c.nodeType === 3 && c.data.trim())) continue;
    const fs = parseFloat(getComputedStyle(n).fontSize);
    sizes.add(Math.round(fs * 2) / 2);
    if (fs < 12) tiny++;
  }
  return { controls: ctl.length, under24: u24, under44: u44, unnamed, textUnder12: tiny, typeSizes: sizes.size, nodes: document.getElementsByTagName('*').length };
}

async function walk(browser, theme) {
  say(`\n### Walk, theme ${theme}\n`);
  say('| layout | way around | page | axe (impact:rule(count)) | controls | < 24 px | 24–43 px | unnamed | text < 12 px | type sizes | nodes |');
  say('|---|---|---|---|---|---|---|---|---|---|---|');
  const list = await (await fetch(base + '/api/docs')).json();
  const book = (Array.isArray(list) ? list : list.docs).find((d) => /\.epub\/.+\.x?html?$/i.test(d.path))?.path;
  const pages = [['front', 'FRONTPAGE.md'], ['document', 'c-lessons-project/README.md'], ['gallery', 'trips/pictures/'], ['picture', 'trips/pictures/photo-2.png'], ['book', book], ['music', 'music/one.wav']];
  for (const [dev, opts] of [['phone', PHONE], ['computer', COMPUTER]]) {
    for (const nav of ['list', 'search']) {
      const ctx = await browser.newContext({ serviceWorkers: 'block', bypassCSP: true, ...opts });   // bypassCSP: for axe only; the page's own policy is checked by the browser suite
      await ctx.addInitScript(([n, t]) => { try { localStorage.setItem('view', JSON.stringify({ nav: n })); localStorage.setItem('theme', JSON.stringify(t)); } catch { /* measured without */ } }, [nav, theme]);
      const p = await ctx.newPage();
      const errors = [];
      p.on('pageerror', (e) => errors.push(e.message));
      for (const [name, path] of pages) {
        if (!path) continue;
        await p.goto(base + '/?doc=' + encodeURIComponent(path));
        await p.waitForTimeout(1200);
        await p.screenshot({ path: join(shots, `${theme}-${dev}-${nav}-${name}.png`) });
        let axe = 'not installed';
        if (AXE) { await p.addScriptTag({ content: AXE }); axe = (await p.evaluate(async () => (await window.axe.run(document, { resultTypes: ['violations'] })).violations.map((v) => `${v.impact}:${v.id}(${v.nodes.length})`))).join(' ') || 'none'; }
        const m = await p.evaluate(measure);
        say(`| ${dev} | ${nav} | ${name} | ${axe} | ${m.controls} | ${m.under24} | ${dev === 'phone' ? m.under44 : '-'} | ${m.unnamed} | ${m.textUnder12} | ${m.typeSizes} | ${m.nodes} |`);
      }
      if (dev === 'computer') {
        // Keyboard only: Tab presses from the top of the page to the note box, and focus that cannot be seen on the way.
        await p.goto(base + '/?doc=' + encodeURIComponent('c-lessons-project/README.md'));
        await p.waitForTimeout(1000);
        let tabs = 0, unseen = 0;
        for (; tabs < 150; tabs++) {
          await p.keyboard.press('Tab');
          const f = await p.evaluate(() => { const e = document.activeElement; if (!e || e === document.body) return { id: '' }; const s = getComputedStyle(e); return { id: e.id, ring: (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0) || s.boxShadow !== 'none' }; });
          if (f.id && !f.ring) unseen++;
          if (f.id === 'input') break;
        }
        // And by the skip buttons, the first two Tab stops: Tab, Tab, Enter.
        await p.goto(base + '/?doc=' + encodeURIComponent('c-lessons-project/README.md'));
        await p.waitForTimeout(1000);
        await p.keyboard.press('Tab'); await p.keyboard.press('Tab');
        const skip = await p.evaluate(() => document.activeElement?.id);
        await p.keyboard.press('Enter');
        const there = await p.evaluate(() => document.activeElement?.id === 'input');
        say(`| ${dev} | ${nav} | keyboard | Tab presses to the note box: ${tabs + 1}; by the skip buttons (Tab, Tab, Enter): ${there ? 'yes' : `no (focus on ${skip || 'nothing'})`}; focus without a visible ring: ${unseen} | | | | | | | |`);
      }
      if (errors.length) say(`| ${dev} | ${nav} | errors | ${errors.join('; ').slice(0, 200)} | | | | | | | |`);
      await ctx.close();
    }
  }
}

async function contrast(browser) {
  say('\n### Contrast, every theme (WCAG ratios; ! under the bar in brackets)\n');
  say('| theme | ink (7) | muted (4.5) | muted on shade (4.5) | accent (4.5) | field edge (3) | green (3) | yellow dot (3: its fill, or the dark ring round it) | red (4.5) | code comment (4.5) |');
  say('|---|---|---|---|---|---|---|---|---|---|');
  const p = await (await browser.newContext({ serviceWorkers: 'block', ...COMPUTER })).newPage();
  await p.goto(base + '/?doc=' + encodeURIComponent('c-lessons-project/README.md'));
  await p.waitForTimeout(1500);
  const rows = await p.evaluate(() => {
    const probe = document.createElement('span'); document.body.append(probe);
    const rgb = (css) => { probe.style.color = ''; probe.style.color = css; return getComputedStyle(probe).color.match(/[\d.]+/g).map(Number).slice(0, 3); };
    const lum = ([r, g, b]) => { const f = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
    const ratio = (a, b) => { const x = lum(a), y = lum(b); return Math.round(((Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)) * 10) / 10; };
    // The status colours: the theme's own if it has them (--ok, --warn, --bad), else the fixed values in use.
    // The offline dot has a ring of black at .55 round it (index.html, #net .dot): a pale yellow is told from the paper by that ring.
    const tok = (name, fixed) => { const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim(); return v ? rgb(v) : fixed; };
    return [...document.querySelectorAll('#theme option')].map((o) => {
      document.documentElement.dataset.theme = o.value;
      const v = (n) => rgb(`var(--${n})`), paper = v('paper');
      const c = document.querySelector('.hljs-comment'), pre = c?.closest('pre');
      return { t: o.value, dark: lum(paper) < 0.2, ink: ratio(v('ink'), paper), muted: ratio(v('muted'), paper), mutedShade: ratio(v('muted'), v('shade')), accent: ratio(v('accent'), paper), rule: ratio(v('field-edge'), paper),
        green: ratio(tok('--ok', [63, 143, 79]), paper), yellow: Math.max(ratio(tok('--warn', [226, 164, 0]), paper), ratio(paper.map((x) => x * 0.45), paper)), red: ratio(tok('--bad', [192, 57, 43]), paper),
        code: c ? ratio(rgb(getComputedStyle(c).color), rgb(getComputedStyle(pre).backgroundColor)) : null };
    });
  });
  const m = (x, need) => (x == null ? '-' : x < need ? `! ${x}` : String(x));
  for (const r of rows) say(`| ${r.t}${r.dark ? ' (dark)' : ''} | ${m(r.ink, 7)} | ${m(r.muted, 4.5)} | ${m(r.mutedShade, 4.5)} | ${m(r.accent, 4.5)} | ${m(r.rule, 3)} | ${m(r.green, 3)} | ${m(r.yellow, 3)} | ${m(r.red, 4.5)} | ${m(r.code, 4.5)} |`);
}

async function performance(browser) {
  say('\n### Start-up and memory (no service worker: the worst case)\n');
  say('| layout | page | text shown | script | layout | heap | nodes | listeners |');
  say('|---|---|---|---|---|---|---|---|');
  for (const [dev, opts, slow] of [['computer', COMPUTER, 1], ['phone (CPU 4× slower)', PHONE, 4]]) {
    for (const doc of ['FRONTPAGE.md', 'c-lessons-project/README.md']) {
      const ctx = await browser.newContext({ serviceWorkers: 'block', ...opts });
      const p = await ctx.newPage(), cdp = await ctx.newCDPSession(p);
      await cdp.send('Performance.enable');
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: slow });
      const t0 = Date.now();
      await p.goto(base + '/?doc=' + encodeURIComponent(doc));
      await p.waitForFunction(() => document.querySelector('.pane .md h1, .pane .md p'), null, { timeout: 30000 });
      const shown = Date.now() - t0;
      await p.waitForTimeout(2500);
      const x = Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((k) => [k.name, k.value]));
      say(`| ${dev} | ${doc} | ${shown} ms | ${Math.round(x.ScriptDuration * 1000)} ms | ${Math.round(x.LayoutDuration * 1000)} ms | ${(x.JSHeapUsedSize / 1048576).toFixed(1)} MB | ${x.Nodes} | ${x.JSEventListeners} |`);
      await ctx.close();
    }
  }
  say('\n| the page\'s own files, first load | bytes, as sent |');
  say('|---|---|');
  let total = 0;
  for (const f of ['/', '/app.js', '/local.js', '/vault.js', '/vendor/marked.js', '/vendor/highlight.js', '/vendor/purify.js']) {
    const n = (await (await fetch(base + f)).arrayBuffer()).byteLength;
    total += n;
    say(`| ${f} | ${n.toLocaleString('en')} |`);
  }
  say(`| all of them | ${total.toLocaleString('en')} |`);
}

// Notes written to attack the reader: nothing may run, nothing may be fetched from elsewhere.
async function hostileNotes(browser) {
  const doc = 'c-lessons-project/README.md';
  const evil = ['[click](javascript:window.__x=1)', '<img src=x onerror="window.__x=2">', '<a href="javascript:window.__x=3">a</a>', '![t](https://tracker.example/pixel.png)',
    '<iframe src="https://evil.example"></iframe>', '<svg onload="window.__x=4"></svg>', '[d](data:text/html,<script>parent.__x=5</script>)', '<form action="https://evil.example"><button>go</button></form>',
    '```js\n</code><img src=x onerror=window.__x=6>\n```', '<style>body{display:none}</style>', '<meta http-equiv="refresh" content="0;url=https://evil.example">'];
  for (const [i, text] of evil.entries()) await fetch(base + '/api/notes', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ doc, quote: '', text: `hostile ${i} ${text}` }) });
  const p = await (await browser.newContext({ serviceWorkers: 'block', ...COMPUTER })).newPage();
  const outside = [];
  p.on('request', (r) => { if (new URL(r.url()).hostname !== 'localhost') outside.push(r.url()); });
  p.on('dialog', (d) => { outside.push('dialog'); d.dismiss(); });
  await p.goto(base + '/?doc=' + encodeURIComponent(doc));
  await p.waitForTimeout(2500);
  for (const a of await p.$$('#notes .note a')) { try { await a.click({ timeout: 500 }); } catch { /* not clickable */ } }
  await p.waitForTimeout(600);
  const r = await p.evaluate(() => ({ ran: window.__x || null, risky: document.querySelectorAll('#notes :is(iframe, form, meta, style, svg, a[href^="javascript:" i], a[href^="data:" i]), #notes [onerror], #notes [onload]').length, shown: getComputedStyle(document.body).display }));
  say(`\n### Hostile notes\n\n${evil.length} notes with scripts, handlers, frames, forms, styles and outside pictures: ran ${r.ran ?? 'nothing'}; risky elements drawn ${r.risky}; requests elsewhere ${outside.length ? outside.join(', ') : 'none'}; the page ${r.shown === 'none' ? 'HIDDEN' : 'shown'}.`);
}

let failed = false;
try {
  prepare();
  await startHub();
  const browser = await launch();
  say(`# Evaluation measurements, ${new Date().toISOString().slice(0, 10)}\n\nBrowser ${browser.version()}, hub ${base} on a scratch copy of the sample. axe-core: ${AXE ? 'yes' : 'not installed (npm i --no-save axe-core)'}. Read against EVALUATION.md.`);
  for (const t of walkThemes.length ? walkThemes : ['plain']) await walk(browser, t);
  await contrast(browser);
  await performance(browser);
  await hostileNotes(browser);
  await browser.close();
} catch (e) {
  failed = true;
  say('\ncould not finish: ' + (e.message || e));
} finally {
  server?.kill();
}
writeFileSync(join(work, 'report.md'), out.join('\n') + '\n');
console.log(`\nreport: ${join(work, 'report.md')}; screenshots: ${shots}`);
process.exit(failed ? 1 : 0);
