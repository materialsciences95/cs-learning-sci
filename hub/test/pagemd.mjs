// A whole Gauntlet page as markdown (hub/js/pagemd.js). `npm run test:pagemd`.
import assert from 'node:assert/strict';
import { toMarkdown, wholeLinks, wholeMarkdown, wholeGauntletPage, pageOf, fileNameOf } from '../js/pagemd.js';

let n = 0;
const ok = async (name, fn) => { await fn(); n++; console.log('ok', name); };

// A small tree from well-formed HTML, enough for these checks: nodeType, nodeName, childNodes, getAttribute, data.
const VOID = new Set(['br', 'img', 'hr', 'input', 'meta', 'link']);
function tree(html) {
  const root = { nodeType: 9, nodeName: '#document', childNodes: [] };
  const stack = [root];
  const ent = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
  for (const m of html.matchAll(/<(\/?)([a-zA-Z0-9]+)([^>]*?)(\/?)>|([^<]+)/g)) {
    const top = stack[stack.length - 1];
    if (m[5] != null) { top.childNodes.push({ nodeType: 3, nodeName: '#text', data: ent(m[5]) }); continue; }
    const name = m[2].toLowerCase();
    if (m[1]) { while (stack.length > 1 && stack.pop().nodeName.toLowerCase() !== name); continue; }
    const attrs = {};
    for (const a of m[3].matchAll(/([\w-]+)(?:="([^"]*)")?/g)) attrs[a[1]] = a[2] == null ? '' : ent(a[2]);
    const node = { nodeType: 1, nodeName: name.toUpperCase(), childNodes: [], getAttribute: (k) => (k in attrs ? attrs[k] : null) };
    top.childNodes.push(node);
    if (!VOID.has(name) && !m[4]) stack.push(node);
  }
  root.documentElement = root.childNodes.find((c) => c.nodeType === 1) || root;
  return root;
}

await ok('headings, paragraphs, inline marks, links and line breaks', () => {
  const d = tree('<div><h2>Ground Floor — Two writers</h2><p>Use <code>psql</code> and <strong>read</strong> <em>first</em>, see <a href="X-M104.html">M104</a>.<br>Next line.</p></div>');
  assert.equal(toMarkdown(d.documentElement), '## Ground Floor — Two writers\n\nUse `psql` and **read** *first*, see [M104](X-M104.html).  \nNext line.');
});

await ok('elements side by side kept apart; a link within the page is its words', () => {
  const d = tree('<div><p class="k">Tools</p><div class="tags"><span>RHEL</span><span>Rocky Linux</span><span>systemd</span></div><p><a href="#day-2">Day 2</a> is next</p></div>');
  assert.equal(toMarkdown(d.documentElement), 'Tools\n\nRHEL · Rocky Linux · systemd\n\nDay 2 is next');
});

await ok('nested lists, numbered from their start, and a code block kept exactly', () => {
  const d = tree('<div><ol start="3"><li>One<ul><li>inner</li></ul></li><li>Two</li></ol><pre><code class="language-sql">SELECT *\n  FROM note;\n</code></pre></div>');
  assert.equal(toMarkdown(d.documentElement), '3. One\n  - inner\n4. Two\n\n```sql\nSELECT *\n  FROM note;\n```');
});

await ok('tables, with a pipe in a cell escaped', () => {
  const d = tree('<table><thead><tr><th>Part</th><th>Ends</th></tr></thead><tbody><tr><td>Start <code>a|b</code></td><td>CRLF</td></tr></tbody></table>');
  assert.equal(toMarkdown(d.documentElement), '| Part | Ends |\n|---|---|\n| Start `a\\|b` | CRLF |');
});

await ok('quotes; the site\'s own controls, scripts, buttons and the workspace left out', () => {
  const d = tree('<main><nav class="crumbs"><a href="index.html">Home</a></nav><span class="chips"><span class="chip id">M1</span></span><blockquote><p><strong>Story.</strong> As someone</p></blockquote><button>Export</button><script>x()</script><section class="sec workspace"><h2>Your work</h2></section><p>kept</p></main>');
  assert.equal(toMarkdown(d.documentElement), '> **Story.** As someone\n\nkept');
});

await ok('headings shifted a level inside a whole file', () => {
  const d = tree('<main><h1>Title</h1><h2>Briefing</h2><h4>GF.1 — Picture</h4></main>');
  assert.equal(toMarkdown(d.documentElement, { headingShift: 1 }), '## Title\n\n### Briefing\n\n##### GF.1 — Picture');
});

const VOL = '<html data-skin="dots"><body><main class="volume" data-volume="XI"><header class="band"><nav class="crumbs"><a href="index.html">Home</a></nav><p class="eyebrow">Volume XI</p><h1>The Gauntlet XI</h1></header>' +
  '<ul class="reading-list"><li><a href="three-week-tracker.html">Tracker</a></li><li><a href="XI-p01-intro.html">Intro</a></li></ul>' +
  '<h2 id="w1">Week 1: Bare metal</h2><div class="prose group-intro"><p>Linux first.</p></div>' +
  '<ul class="cards"><li class="card"><a href="XI-M107.html"><span class="card-title">A Linux box</span></a></li><li class="card"><a href="XI-M108.html">Postgres</a></li></ul>' +
  '<h2 id="w2">Week 2 <span class="count">7</span></h2><ul class="cards"><li class="card"><a href="XI-M114.html">HTTP</a></li></ul></main></body></html>';
const MOD = (id, title) => `<html><body><main class="module" data-title="${id} — ${title}"><nav class="crumbs"><a href="vol-XI.html">XI</a></nav><header class="mod-head"><span class="chips"><span class="chip id">${id}</span></span><h1>${title}</h1><p class="stack">Day 1</p></header><section class="sec"><h2>Briefing</h2><p>Text of ${id}.</p></section><nav class="pager"><a href="x">next</a></nav></main></body></html>`;

await ok('a volume page: its reading list, then its cards under their groups', () => {
  assert.deepEqual(wholeLinks(tree(VOL)), [
    { href: 'three-week-tracker.html', group: '' }, { href: 'XI-p01-intro.html', group: '' },
    { href: 'XI-M107.html', group: 'Week 1: Bare metal' }, { href: 'XI-M108.html', group: 'Week 1: Bare metal' }, { href: 'XI-M114.html', group: 'Week 2' }]);
  assert.equal(pageOf(tree(MOD('M107', 'A Linux box'))).title, 'M107 — A Linux box');
});

await ok('the whole file: every page in order, under its group, a missing one named, a whole page only linked', async () => {
  const pages = { 'XI-p01-intro.html': '<main><h1>Intro</h1><p>Read me.</p></main>', 'XI-M107.html': MOD('M107', 'A Linux box'), 'XI-M114.html': MOD('M114', 'HTTP') };
  const asked = [], steps = [];
  const md = await wholeMarkdown(tree(VOL), async (h) => { asked.push(h); return pages[h] ? tree(pages[h]) : null; }, { onStep: (a, b) => steps.push(`${a}/${b}`) });
  assert.deepEqual(asked, ['XI-p01-intro.html', 'XI-M107.html', 'XI-M108.html', 'XI-M114.html']);
  assert.deepEqual(steps, ['1/4', '2/4', '3/4', '4/4']);
  assert.match(md, /^# The Gauntlet XI\n\nVolume XI\n\n- See also: \[three-week-tracker\.html\]\(three-week-tracker\.html\)\n\n## Intro\n\nRead me\.\n\n---\n\n# Week 1: Bare metal\n\nLinux first\.\n\n## M107 — A Linux box\n\nDay 1\n\n### Briefing\n\nText of M107\./);
  assert.match(md, /## XI-M108\.html\n\n\*\(This page could not be had: locked, removed or out of reach\.\)\*/);
  assert.match(md, /# Week 2\n\n## M114 — HTTP/);
  assert.doesNotMatch(md, /next|chip|M107<\/span>/);
});

await ok('which pages are whole, and the file\'s name', () => {
  for (const p of ['Gauntlet/vol-XI.html', 'vol-I.html', 'g/stacks.html', 'g/three-week-tracker.html']) assert.ok(wholeGauntletPage(p), p);
  for (const p of ['XI-M107.html', 'index.html', 'vol-XI.md']) assert.ok(!wholeGauntletPage(p), p);
  assert.equal(fileNameOf('The Gauntlet XI — Three Weeks to Temple: an Interview Track'), 'The Gauntlet XI - Three Weeks to Temple an Interview Track.md');
});

console.log(`${n} checks passed`);
