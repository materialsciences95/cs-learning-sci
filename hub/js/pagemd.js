// A whole Gauntlet volume as one markdown file (25 November 2026, asked: "give each full gauntlet page incl
// three-weeks, XI, all the full gauntlets and by stack on the gauntlet on the hub a button to export markdown").
//
// The Gauntlet workbook's site (klyle-11/gauntlet-html-reader, built) has a page for each volume (`vol-XI.html`: cards
// that link to its modules, and a reading list of its opening pages), one for every build by stack (`stacks.html`), and
// one page per module (`XI-M107.html`, its text in `<main class="module" data-title="M107 — …">`). The bar over such a
// whole page (gauntletBar in app.js) has "Export markdown": the reader fetches each page the whole page links to, in
// order, turns each `<main>` into markdown here, and hands the browser one file to save.
//
// Nothing of the reader here: it walks whatever tree it is given through nodeType, nodeName, childNodes, getAttribute
// and data alone (a DOMParser's document in the reader; small made-up trees in `test/pagemd.mjs`, `npm run test:pagemd`).
// The three-week tracker, a page that runs itself and so cannot be reached into, carries its own copy of `toMarkdown`
// (written into it by the workbook's tools, `make-tracker.py`), so keep this function free of anything around it.

// Whether a page of the site is a whole one: a volume, every build by stack, or the three-week tracker.
export function wholeGauntletPage(path) {
  const name = String(path || '').split('/').pop();
  return /^vol-[^/]+\.html$/i.test(name) || /^stacks\.html$/i.test(name) || /^three-week-tracker\.html$/i.test(name);
}

// The markdown of a tree of HTML (an element, or a document's <main>). Headings, paragraphs, lists (nested), code
// blocks, inline code, bold, italics, links (as [words](href)), quotes and tables. Buttons, forms, navigation, scripts,
// styles and the site's own controls (its chips, pager, crumbs, progress and workspace) are left out.
export function toMarkdown(root, opts) {
  var o = opts || {};
  var skipTags = { SCRIPT: 1, STYLE: 1, NAV: 1, BUTTON: 1, FORM: 1, TEXTAREA: 1, SELECT: 1, INPUT: 1, SVG: 1, TEMPLATE: 1, NOSCRIPT: 1 };
  var skipClass = /(^|\s)(workspace|pager|crumbs|chips|chip|vol-progress|card-progress|export-html|backlinks|modlink|count)(\s|$)/;
  var blocks = [];
  function attr(n, k) { return (n.getAttribute && n.getAttribute(k)) || ''; }
  function name(n) { return String(n.nodeName || '').toUpperCase(); }
  function kids(n) { return Array.prototype.slice.call(n.childNodes || []); }
  function skipped(n) { return skipTags[name(n)] || skipClass.test(attr(n, 'class')) || (n.getAttribute && n.getAttribute('hidden') != null) || attr(n, 'aria-hidden') === 'true'; }
  function text(n) {
    if (n.nodeType === 3) return n.data;
    if (n.nodeType !== 1 || skipped(n)) return '';
    return kids(n).map(text).join('');
  }
  function squash(s) { return s.replace(/[ \t\r\n]+/g, ' ').trim(); }
  // Inline: the words of an element, with bold, italics, code and links marked.
  function inline(n) {
    if (n.nodeType === 3) return n.data.replace(/[ \t\r\n]+/g, ' ');
    if (n.nodeType !== 1 || skipped(n)) return '';
    var t = name(n), parts = kids(n).map(inline);
    // Elements side by side with no words between them (a day's role tags, a list of tools) are kept apart.
    var bare = kids(n).every(function (c) { return c.nodeType === 1 || !String(c.data).trim(); });
    var inner = bare && parts.filter(function (x) { return x.trim(); }).length > 1 ? parts.map(function (x) { return x.trim(); }).filter(Boolean).join(' · ') : parts.join('');
    if (t === 'BR') return '  \n';
    if (t === 'CODE' || t === 'KBD' || t === 'SAMP') { var c = text(n); return c ? '`' + c + '`' : ''; }
    if (t === 'STRONG' || t === 'B') return inner.trim() ? '**' + inner.trim() + '**' : '';
    if (t === 'EM' || t === 'I') return inner.trim() ? '*' + inner.trim() + '*' : '';
    if (t === 'A') {
      var href = attr(n, 'href'), w = inner.trim();
      if (!w) return '';
      return href && !/^(javascript:|#)/i.test(href) && o.links !== false ? '[' + w + '](' + href + ')' : w;
    }
    if (t === 'IMG') { var alt = attr(n, 'alt'); return alt ? '[' + alt + ']' : ''; }
    return inner;
  }
  function push(s) { if (s != null) blocks.push(s); }
  function para(n, prefix) {
    var s = squash(inline(n).replace(/ {2}\n/g, '\u0000')).replace(/\u0000\s*/g, '  \n');
    if (s) push((prefix || '') + s);
  }
  function list(n, depth) {
    var ordered = name(n) === 'OL', i = Number(attr(n, 'start')) || 1, lines = [];
    kids(n).forEach(function (li) {
      if (li.nodeType !== 1 || name(li) !== 'LI' || skipped(li)) return;
      var mark = ordered ? (i++) + '. ' : '- ', pad = '  '.repeat(depth), own = [], subs = [];
      kids(li).forEach(function (c) {
        if (c.nodeType === 1 && (name(c) === 'UL' || name(c) === 'OL')) subs.push(c);
        else if (c.nodeType === 1 && name(c) === 'PRE') own.push('\n' + fence(c, pad + '   '));
        else if (c.nodeType === 1 && name(c) === 'P') own.push(' ' + inline(c) + ' ');
        else own.push(inline(c));
      });
      lines.push(pad + mark + squash(own.join('')).replace(/^\s+/, ''));
      subs.forEach(function (s) { lines.push(list(s, depth + 1)); });
    });
    return lines.join('\n');
  }
  function fence(n, pad) {
    var p = pad || '', code = text(n).replace(/\n+$/, ''), lang = '';
    var inner = kids(n).filter(function (c) { return c.nodeType === 1 && name(c) === 'CODE'; })[0];
    var cls = inner ? attr(inner, 'class') : '';
    var m = /language-([\w+-]+)/.exec(cls);
    if (m) lang = m[1];
    var ticks = /```/.test(code) ? '````' : '```';
    return [p + ticks + lang].concat(code.split('\n').map(function (l) { return p + l; }), [p + ticks]).join('\n');
  }
  function table(n) {
    var rows = [];
    (function walk(x) {
      kids(x).forEach(function (c) {
        if (c.nodeType !== 1) return;
        if (name(c) === 'TR') rows.push(kids(c).filter(function (d) { return d.nodeType === 1 && (name(d) === 'TD' || name(d) === 'TH'); })
          .map(function (d) { return squash(inline(d)).replace(/\|/g, '\\|'); }));
        else walk(c);
      });
    })(n);
    if (!rows.length) return;
    var w = Math.max.apply(null, rows.map(function (r) { return r.length; }));
    rows = rows.map(function (r) { while (r.length < w) r.push(''); return r; });
    var out = ['| ' + rows[0].join(' | ') + ' |', '|' + new Array(w + 1).join('---|')];
    rows.slice(1).forEach(function (r) { out.push('| ' + r.join(' | ') + ' |'); });
    push(out.join('\n'));
  }
  var BLOCK = /^(P|DIV|SECTION|ARTICLE|MAIN|HEADER|FOOTER|ASIDE|FIGURE|FIGCAPTION|UL|OL|PRE|TABLE|BLOCKQUOTE|H[1-6]|HR|DETAILS|SUMMARY|DL|DT|DD|LI)$/;
  function hasBlock(n) { return kids(n).some(function (c) { return c.nodeType === 1 && !skipped(c) && BLOCK.test(name(c)); }); }
  function block(n, quote) {
    if (n.nodeType === 3) { if (n.data.trim()) push((quote || '') + squash(n.data)); return; }
    if (n.nodeType !== 1 || skipped(n)) return;
    var t = name(n), shift = o.headingShift || 0;
    var hm = /^H([1-6])$/.exec(t);
    if (hm) { var h = squash(inline(n)); if (h) push((quote || '') + '#'.repeat(Math.min(6, Number(hm[1]) + shift)) + ' ' + h); return; }
    if (t === 'P' || t === 'DT' || t === 'DD' || t === 'FIGCAPTION') { para(n, quote); return; }
    if (t === 'SUMMARY') { var s = squash(inline(n)); if (s) push((quote || '') + '**' + s + '**'); return; }
    if (t === 'UL' || t === 'OL') { var l = list(n, 0); if (l) push(quote ? l.split('\n').map(function (x) { return quote + x; }).join('\n') : l); return; }
    if (t === 'PRE') { push(fence(n, quote)); return; }
    if (t === 'TABLE') { table(n); return; }
    if (t === 'HR') { push('---'); return; }
    if (t === 'BLOCKQUOTE') { kids(n).forEach(function (c) { block(c, (quote || '') + '> '); }); return; }
    if (!hasBlock(n)) { para(n, quote); return; }
    // A container: its loose words between blocks are paragraphs of their own.
    var run = [];
    function flush() { var s = squash(run.join('')); run = []; if (s) push((quote || '') + s); }
    kids(n).forEach(function (c) {
      if (c.nodeType === 1 && !skipped(c) && BLOCK.test(name(c))) { flush(); block(c, quote); }
      else run.push(inline(c));
    });
    flush();
  }
  block(root, '');
  return blocks.join('\n\n').replace(/\n{3,}/g, '\n\n').trim();
}

// Elements under `n` that `pred` picks, in document order (no querySelector: any tree will do).
export function elementsOf(n, pred, out = []) {
  for (const c of Array.from(n.childNodes || [])) {
    if (c.nodeType !== 1) continue;
    if (pred(c)) out.push(c);
    elementsOf(c, pred, out);
  }
  return out;
}
const cls = (n, c) => (' ' + ((n.getAttribute && n.getAttribute('class')) || '') + ' ').includes(' ' + c + ' ');
const tag = (n, t) => String(n.nodeName || '').toUpperCase() === t;
const words = (n) => (n.nodeType === 3 ? n.data : Array.from(n.childNodes || []).map(words).join('')).replace(/\s+/g, ' ').trim();

// A page's title and its text as markdown: its <main> (or its body), the h1 taken as the title. A module page's title
// is its `data-title` ("M107 — A Linux box by hand"), as the volume's markdown has it.
export function pageOf(doc) {
  const root = doc.documentElement || doc;
  const main = elementsOf(root, (n) => tag(n, 'MAIN'))[0] || elementsOf(root, (n) => tag(n, 'BODY'))[0] || root;
  const h1 = elementsOf(main, (n) => tag(n, 'H1'))[0];
  const title = (main.getAttribute && main.getAttribute('data-title')) || (h1 ? words(h1) : '');
  return { title, main, h1 };
}

// What a whole page gathers, in order: [{ href, group }] (`group`: the heading the link sits under, a week or a stack,
// so the file keeps the page's own grouping); each group's own words go in `intros`, by its name. Its reading list first (a volume's opening pages), then its cards.
export function wholeLinks(doc, intros = new Map()) {
  const { main } = pageOf(doc);
  const out = [], seen = new Set();
  let group = '';
  const take = (href, g) => {
    if (!href || seen.has(href) || /^[a-z]+:|^\/|^#/i.test(href) || !/\.html?$/i.test(href.split('#')[0])) return;
    seen.add(href);
    out.push({ href, group: g });
  };
  (function walk(n) {
    for (const c of Array.from(n.childNodes || [])) {
      if (c.nodeType !== 1) continue;
      if (/^H[2-3]$/.test(String(c.nodeName).toUpperCase())) { group = words({ nodeType: 1, childNodes: Array.from(c.childNodes || []).filter((x) => !(x.nodeType === 1 && cls(x, 'count'))) }); continue; }
      if (tag(c, 'DIV') && cls(c, 'group-intro')) { intros.set(group, toMarkdown(c)); continue; }
      if (tag(c, 'UL') && cls(c, 'reading-list')) {
        for (const a of elementsOf(c, (x) => tag(x, 'A'))) take(a.getAttribute('href'), '');
        continue;
      }
      if (tag(c, 'LI') && cls(c, 'card')) {
        const a = elementsOf(c, (x) => tag(x, 'A'))[0];
        if (a) take(a.getAttribute('href'), group);
        continue;
      }
      walk(c);
    }
  })(main);
  return out;
}

// The whole page as one markdown file. `fetchDoc(href)` gives the page a link names as a document, or null when it
// cannot be had (locked, gone, out of reach): it is named in the file as missing, never left out without a word.
// `onStep(done, of)` is told as each page arrives. Pages that are themselves whole (another volume, the tracker) are
// named, not gathered.
export async function wholeMarkdown(doc, fetchDoc, { onStep = () => {}, source = '' } = {}) {
  const { title, main, h1 } = pageOf(doc);
  const intros = new Map();   // a group's own words (a week's line), drawn under its heading
  const links = wholeLinks(doc, intros).filter((l) => !wholeGauntletPage(l.href));
  const named = wholeLinks(doc).filter((l) => wholeGauntletPage(l.href));
  const out = [`# ${title || 'The Gauntlet'}`];
  // The whole page's own words: its lede and the intro of each group (not its cards, which become the pages below).
  const intro = elementsOf(main, (n) => tag(n, 'P') && (cls(n, 'lede') || cls(n, 'eyebrow')));
  for (const p of intro) { const md = toMarkdown(p); if (md && !(h1 && md === words(h1))) out.push(md); }
  if (source) out.push(`*Exported from ${source} on ${new Date().toISOString().slice(0, 10)}.*`);
  if (!links.length) {
    // A page with nothing to gather (the tracker, as the reader sees it): its own text.
    const md = toMarkdown(main, { headingShift: 0 });
    if (md) out.push(md.replace(/^# .*\n+/, ''));
    return out.join('\n\n') + '\n';
  }
  if (named.length) out.push(named.map((l) => `- See also: [${l.href}](${l.href})`).join('\n'));
  let group = null, done = 0;
  for (const l of links) {
    if (l.group && l.group !== group) { group = l.group; out.push(`---\n\n# ${group}`); if (intros.get(group)) out.push(intros.get(group)); }
    const page = await fetchDoc(l.href).catch(() => null);
    onStep(++done, links.length);
    if (!page) { out.push(`## ${l.href}\n\n*(This page could not be had: locked, removed or out of reach.)*`); continue; }
    const p = pageOf(page);
    // Inside the file each page is a level lower: its title "##", its sections "###" and so on.
    const body = toMarkdown(p.main, { headingShift: 1 }).replace(/^## .*\n*/, '');
    out.push(`## ${p.title || l.href}\n\n${body}`.trim());
  }
  return out.join('\n\n').replace(/\n{3,}/g, '\n\n') + '\n';
}

// A file name for it: the title, made safe, ending in .md.
export function fileNameOf(title) {
  const base = String(title || 'gauntlet').normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[—–]/g, '-')
    .replace(/[^\w .()-]+/g, '').replace(/\s+/g, ' ').trim().slice(0, 120);
  return (base || 'gauntlet') + '.md';
}
