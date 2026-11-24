// The words of a highlight on a PDF with the shape they had on the page (24 November 2026, asked: "improve the
// integrity of highlights' paragraph formatting, preserve it always … a long highlight from a PDF across a couple pages,
// but it put all the bullets inline and pretty much everything in one paragraph"). A PDF has no paragraphs, only lines
// of words placed on a page; the engine gives a page's text and its lines (`unitText`'s `lines`: each its offsets into
// the text, its font size and its box, in page space, origin bottom-left). Until now the highlight's words were every
// run of white space made one space, and the pages joined by a space, so a list came out as one paragraph.
//
// Now each line of the page the highlight runs over is looked at, and the break after it kept as:
//   - a new line ("\n") when the next line begins an item of a list (•, ◦, ▪, ‣, –, -, *, "1." "a)" "(i)"), or the line
//     is short and ends a sentence while the next starts with a capital (a heading, a line of a form, an address);
//   - a new paragraph ("\n\n") when there is more room between the two than lines usually have (one and a half times
//     the line's height), or the next line is in a larger or smaller type (a heading);
//   - a space otherwise: a paragraph that runs on; a line ending in a hyphen joined to the next with no space and the
//     hyphen kept ("self-" + "contained" is "self-contained"; "re-" + "mainder", "re-mainder": the page's letters).
// Between pages the same, with no room to measure: a new paragraph unless the page ends mid-sentence and the next begins
// in lower case. Nothing else is changed: the letters are the page's, in its order.
//
// Nothing of the reader here (app.js gives the parts: the page's text, its lines, the start and end of the words on
// it), so it is checked in Node (test/lines.mjs, `npm run test:lines`).

const BULLET = /^\s*(?:[•◦▪▫‣⁃●○■□–—*-]\s|\(?(?:\d{1,3}|[a-zA-Z]|[ivxlcdm]{1,5})[.)]\s)/;
const ENDS = /[.!?:;)\]”"’]$/;
const CAP = /^[\s“"‘(]*[\p{Lu}\p{N}]/u;
const LOWER = /^[\s“"‘(]*\p{Ll}/u;

const height = (l) => Math.abs((l.bbox?.y1 ?? 0) - (l.bbox?.y0 ?? 0)) || l.fontSize || 0;
const width = (l) => Math.abs((l.bbox?.x1 ?? 0) - (l.bbox?.x0 ?? 0));

// One part: the lines of one page cut to [start, end), each { text, line, a, b } (a, b: the cut's offsets in the page's
// text). Lines with nothing selected are left out.
function linesOf({ text, lines, start, end }) {
  if (!Array.isArray(lines) || !lines.length) return [{ text: text.slice(start, end), line: null, a: start, b: end }];
  const out = [];
  for (const l of [...lines].sort((a, b) => a.start - b.start)) {
    const a = Math.max(start, l.start), b = Math.min(end, l.end);
    if (b <= a) continue;
    out.push({ text: text.slice(a, b), line: l, a, b });
  }
  // Words of the cut outside every line (an engine that left a gap): kept, as a line of their own.
  if (!out.length) out.push({ text: text.slice(start, end), line: null, a: start, b: end });
  return out;
}

// The break between two lines of one page, from what each is and where it is.
function breakBetween(prev, next, page) {
  const p = prev.text.trim(), n = next.text.trim();
  if (!p || !n) return ' ';
  if (BULLET.test(n)) return '\n';
  const a = prev.line, b = next.line;
  if (a && b && a.bbox && b.bbox) {
    const h = Math.max(height(a), height(b), 1);
    const gap = Math.min(a.bbox.y0, a.bbox.y1) - Math.max(b.bbox.y0, b.bbox.y1);   // origin bottom-left: the next line is lower
    if (gap > h * 0.75) return '\n\n';
    if (a.fontSize && b.fontSize && Math.abs(a.fontSize - b.fontSize) / Math.max(a.fontSize, b.fontSize) > 0.15) return '\n\n';
    // A line well short of the page's usual width that ends a sentence, with a capital next: a line of its own.
    if (page.wide && width(a) < page.wide * 0.7 && ENDS.test(p) && CAP.test(n)) return '\n';
    if (page.wide && width(a) < page.wide * 0.5 && CAP.test(n) && !LOWER.test(n)) return '\n';
  }
  return ' ';
}

const join = (out, piece, br) => {
  if (!out) return piece;
  // A line ending in a hyphen, the next in lower case: joined with no space, the hyphen kept. A word broken at the line's
  // end ("re-" + "mainder") cannot be told from a compound ("self-" + "contained"), and the letters are the page's.
  if (br === ' ' && /\p{L}-$/u.test(out) && LOWER.test(piece)) return out + piece.trimStart();
  return out.replace(/[ \t]+$/, '') + br + piece.trimStart();
};

// The lines a highlight runs over, in order, each with its words (`piece`, white space made one) and the break before it
// (`br`: '' for the first, else ' ', '\n' or '\n\n'), its page's part and what was measured of that page.
function walk(parts) {
  const steps = [];
  let last = null;
  for (const part of parts || []) {
    if (!part || typeof part.text !== 'string') continue;
    const ls = linesOf(part).map((x) => ({ ...x, text: x.text.replace(/[ \t\r\f\v\u00a0]+/g, ' ').replace(/\s*\n\s*/g, ' ') }));
    const all = Array.isArray(part.lines) ? part.lines : [];
    const widths = all.map(width).filter((w) => w > 0).sort((a, b) => a - b);   // the whole page's lines, not only those selected
    const page = { wide: widths.length >= 3 ? widths[Math.floor(widths.length * 0.8)] : 0, body: bodySize(all), left: leftEdge(all) };   // most lines are full lines: one near the top of them
    ls.forEach((x, i) => {
      const piece = x.text.trim();
      if (!piece) return;
      let br = '';
      if (i > 0 && last) br = breakBetween(last, x, page);
      else if (last) {   // the first line on the next page
        const p = last.text.trim();
        br = BULLET.test(piece) ? '\n' : /[\p{L},-]$/u.test(p) && LOWER.test(piece) ? ' ' : '\n\n';
      }
      steps.push({ ...x, piece, br, part, page });
      last = x;
    });
  }
  return steps;
}

// parts: [{ text, lines, start, end }] in order, one for each page the highlight is on. Returns the words, shaped.
export function shapedQuote(parts) {
  let out = '';
  for (const s of walk(parts)) out = join(out, s.piece, s.br || ' ');
  return out.replace(/\n{3,}/g, '\n\n').trim();
}

// The same words flattened, as a highlight's words were kept until now: for comparing an old quote with a new one.
export const flatQuote = (t) => String(t || '').replace(/\s+/g, ' ').trim();

// ---- The look of the words, kept as markdown (24 November 2026, asked: "can it maintain both links, bolding, header
// (h1-4) sizing, hierarchy etc, all the styling so it feels like rtf?") -------------------------------------------------
//
// A highlight's `quote` stays the words above, plain: it is what is searched, compared and found again. Beside it the
// reader keeps `quoteMd`, the same words as markdown with the look they had on the page:
//   - a heading (# to ####) where a paragraph is in a type larger than the page's own (`bodySize`: the size most of its
//     letters are in): 1.75 times or more #, 1.35 ##, 1.15 ###, 1.05 #### (and a line of its own all in bold at the
//     page's size, short and not ending a sentence: ####);
//   - **bold**, *italic* and `code` where the font says so (`fontStyle`: its name, as "Arial-BoldMT", "CMTI10");
//   - a link where the PDF has one over the words (its Link annotations to the web or to mail);
//   - a list: a line beginning with a bullet "- ", with a number "1. ", a step in for each place further right a list's
//     lines begin in the quote; a line of its own (a line of a form) a line break, a paragraph apart a blank line.
// What the look is comes from PDF.js (app.js gives it: each run of text with its box and font, each link's box) and is
// matched to the engine's letters by where each letter is (`charStyles`). The letters are the page's, as in `quote`.

export const BOLD = 1, ITALIC = 2, MONO = 4;

// The size most of a page's letters are in (its lines', each weighed by its letters): what a heading is larger than.
function bodySize(lines) {
  const by = new Map();
  for (const l of lines || []) {
    const s = Math.round((l?.fontSize || 0) * 2) / 2;
    if (s > 0) by.set(s, (by.get(s) || 0) + Math.max(1, (l.end || 0) - (l.start || 0)));
  }
  let best = 0, most = 0;
  for (const [s, n] of by) if (n > most || (n === most && s < best)) { best = s; most = n; }
  return best;
}

// Where most of a page's letters begin their lines (each line weighed by its letters): what a line set in is measured from.
function leftEdge(lines) {
  const by = new Map();
  for (const l of lines || []) {
    if (!l?.bbox) continue;
    const x = Math.round(Math.min(l.bbox.x0, l.bbox.x1));
    by.set(x, (by.get(x) || 0) + Math.max(1, (l.end || 0) - (l.start || 0)));
  }
  let best = 0, most = 0;
  for (const [x, n] of by) if (n > most || (n === most && x < best)) { best = x; most = n; }
  return best;
}

// A font's look from its name: "ABCDEF+Arial-BoldItalicMT" bold and italic; TeX's Computer Modern and cm-super by theirs
// (cmbx bold, cmti and cmsl italic, cmtt and sftt typewriter). Math italic (cmmi) is left plain: a formula is not emphasis.
export function fontStyle(name) {
  const n = String(name || '').replace(/^[A-Z]{6}\+/, '');
  let f = 0;
  if (/bold|black|heavy|semibold|demibold|extrabold|ultrabold|^(cmbx|cmb\d|sfbx)/i.test(n)) f |= BOLD;
  if (/italic|oblique|^(cmti|cmsl|cmbxti|sfti|sfsl)/i.test(n) || /[a-z](It|Obl)$|[-,](It|Ital|I)$/.test(n)) f |= ITALIC;
  if (/mono|courier|consol|menlo|inconsolata|^(cmtt|sftt)|code/i.test(n)) f |= MONO;
  return f;
}

// PDF.js's text runs as boxes with a look: items from `page.getTextContent()`, `styles` its `styles`, `fonts` a font's
// name for each `fontName` (what `page.commonObjs` has for it once the page is drawn). Only runs laid straight across.
export function pdfRuns(items, styles = {}, fonts = {}) {
  const out = [];
  for (const it of items || []) {
    if (!it || !it.str?.trim() || !Array.isArray(it.transform)) continue;   // a space PDF.js put between runs has no look of its own
    const [a, b, c, d, e, f] = it.transform;
    if (Math.abs(b) > 0.01 || Math.abs(c) > 0.01 || !(a > 0)) continue;
    const size = Math.abs(d) || Math.abs(a), st = styles[it.fontName] || {};
    const look = fontStyle(fonts[it.fontName]);
    if (!look) continue;
    const up = Number.isFinite(st.ascent) ? st.ascent : 0.8, down = Number.isFinite(st.descent) ? st.descent : -0.2;
    out.push({ x0: e, x1: e + (it.width || 0), y0: f + Math.min(down, 0) * size, y1: f + Math.max(up, 0.5) * size, f: look });
  }
  return out;
}

// The PDF's own links over its words, from `page.getAnnotations()`: those to the web or to mail.
export function pdfLinkBoxes(annotations) {
  const out = [];
  for (const a of annotations || []) {
    const url = a?.subtype === 'Link' ? a.url || a.unsafeUrl || '' : '';
    if (!/^(https?:\/\/|mailto:)\S+$/i.test(url) || !Array.isArray(a.rect)) continue;
    const [x0, y0, x1, y1] = a.rect;
    out.push({ x0: Math.min(x0, x1), x1: Math.max(x0, x1), y0: Math.min(y0, y1), y1: Math.max(y0, y1), url });
  }
  return out;
}

// For each letter of a page's text (the engine's: `text`, `geometry` 4 numbers a letter in page space, `lines`), its
// look (BOLD, ITALIC, MONO) and its link: the run and the link whose box holds the letter's middle. `{ f, link, urls }`:
// `link[i]` is 1 + the place of its address in `urls`, 0 for none.
export function charStyles({ text, geometry, lines }, runs, links) {
  const n = String(text || '').length, f = new Uint8Array(n), link = new Uint16Array(n), urls = [];
  if (!geometry || geometry.length < n * 4) return { f, link, urls };
  const at = (i) => { const x0 = geometry[i * 4], y0 = geometry[i * 4 + 1], x1 = geometry[i * 4 + 2], y1 = geometry[i * 4 + 3]; return x1 > x0 || y1 > y0 ? [(x0 + x1) / 2, (y0 + y1) / 2] : null; };
  const holds = (r, x, y, pad) => x >= r.x0 - pad && x <= r.x1 + pad && y >= r.y0 - pad && y <= r.y1 + pad;
  const spans = Array.isArray(lines) && lines.length ? lines.map((l) => [l.start, l.end, l.bbox]) : [[0, n, null]];
  for (const [s, e, box] of spans) {
    // The runs and links on this line's height only: a page's few hundred, a line's few.
    const near = (r) => !box || (r.y1 >= Math.min(box.y0, box.y1) - 2 && r.y0 <= Math.max(box.y0, box.y1) + 2);
    const rs = (runs || []).filter(near), ls = (links || []).filter(near);
    if (!rs.length && !ls.length) continue;
    for (let i = Math.max(0, s); i < Math.min(n, e); i++) {
      const p = at(i);
      if (!p) continue;
      // Of the runs that hold it, the one that begins nearest before it: a run's box may reach over the next one's first
      // letter (PDF.js counts a space after a run in its width).
      let r = null;
      for (const x of rs) if (holds(x, p[0], p[1], 0.5) && (!r || x.x0 > r.x0)) r = x;
      if (r) f[i] = r.f;
      const k = ls.find((r) => holds(r, p[0], p[1], 1));
      if (k) { let u = urls.indexOf(k.url); if (u < 0) { urls.push(k.url); u = urls.length - 1; } link[i] = Math.min(u + 1, 65535); }
    }
  }
  return { f, link, urls };
}

const ITEM = /^([•◦▪▫‣⁃●○■□–—*-])\s+/, NUMBERED = /^(\d{1,3})[.)]\s+/;
const esc = (t) => t.replace(/[\\`*_[\]~<]/g, '\\$&');
// What would start a block where a line starts: written as it is on the page, not as markdown.
const lineStart = (t) => t.replace(/^(\s*)(#{1,6}(?=\s|$)|>|[-+](?=\s)|\d{1,9}(?=[.)]\s))/, (m, sp, x) => sp + (/^\d/.test(x) ? x : '\\' + x)).replace(/^(\s*\d{1,9})([.)]\s)/, '$1\\$2');
const href = (u) => u.replace(/[\s()<>]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0'));

// Letters with their look, as markdown on one line or more ('\n' a line break).
function inline(cs) {
  // White space takes the look the words on both sides share; a line break none.
  const solid = (c) => !/\s/.test(c.c);
  for (let i = 0; i < cs.length; i++) {
    if (solid(cs[i])) continue;
    let p = i - 1, q = i + 1;
    while (p >= 0 && !solid(cs[p])) p--;
    while (q < cs.length && !solid(cs[q])) q++;
    const a = cs[p], b = cs[q];
    cs[i] = { c: cs[i].c, f: cs[i].c !== '\n' && a && b ? a.f & b.f & ~MONO : 0, l: cs[i].c !== '\n' && a && b && a.l === b.l ? a.l : '' };
    if (cs[i].f && a && b && a.f & MONO && b.f & MONO) cs[i].f |= MONO;
  }
  const look = (run) => {
    let out = '', i = 0;
    while (i < run.length) {
      let j = i;
      while (j < run.length && run[j].f === run[i].f) j++;
      const raw = run.slice(i, j).map((c) => c.c).join(''), f = run[i].f;
      const body = raw.trim(), lead = raw.slice(0, raw.length - raw.trimStart().length), trail = raw.slice(raw.trimEnd().length);
      let w;
      if (!body || !f) w = esc(raw);
      else if (f & MONO && !raw.includes('`')) w = lead + '`' + body + '`' + trail;
      else if ((f & (BOLD | ITALIC)) === (BOLD | ITALIC)) w = lead + '**_' + esc(body) + '_**' + trail;
      else if (f & BOLD) w = lead + '**' + esc(body) + '**' + trail;
      else if (f & ITALIC) w = lead + (out.endsWith('*') ? '_' : '*') + esc(body) + (out.endsWith('*') ? '_' : '*') + trail;
      else w = esc(raw);
      out += w;
      i = j;
    }
    return out;
  };
  let out = '', i = 0;
  while (i < cs.length) {
    let j = i;
    while (j < cs.length && cs[j].l === cs[i].l) j++;
    const run = cs.slice(i, j), words = look(run);
    out += cs[i].l && words.trim() && !words.includes('\n') ? '[' + words + '](' + href(cs[i].l) + ')' : words;
    i = j;
  }
  return out;
}

// parts: as shapedQuote's, each with `look` too where it is known (charStyles' answer for its page). Returns the
// markdown, or '' when the words have no look beyond what `quote` says (no heading, list, emphasis or link).
export function richQuote(parts) {
  const steps = walk(parts);
  const blocks = [];
  let cur = null;
  // A list whose bullets are drawn rather than written (a browser's PDF draws them so): lines set in from the page's
  // edge by more than a letter or so, each a line of its own, two or more together. One set in alone (a paragraph's first
  // line) is not.
  const xOf = (s) => (s.line?.bbox ? Math.min(s.line.bbox.x0, s.line.bbox.x1) : 0);
  const inset = steps.map((s) => !!(s.line?.bbox && s.page.left && xOf(s) - s.page.left >= 1.2 * (s.line.fontSize || 10)) && !ITEM.test(s.piece) && !NUMBERED.test(s.piece));
  const drawn = steps.map((s, i) => inset[i] && s.br !== ' ' && ((steps[i + 1]?.br === '\n' && inset[i + 1]) || (s.br === '\n' && inset[i - 1])));
  const allOf = (cs) => cs.filter((c) => c.c !== ' ').reduce((f, c) => f & c.f, BOLD | ITALIC | MONO);
  for (const [k, s] of steps.entries()) {
    const look = s.part.look, chars = [];
    // The letters of this line with their look, white space made one, as `piece` is.
    let pending = false;
    for (let i = s.a; i < s.b; i++) {
      const c = s.part.text[i];
      if (/\s/.test(c)) { pending = chars.length > 0; continue; }
      if (pending) { chars.push({ c: ' ', f: 0, l: '' }); pending = false; }
      const u = look?.link?.[i];
      chars.push({ c, f: look?.f?.[i] || 0, l: u ? look.urls[u - 1] || '' : '' });
    }
    if (!chars.length) continue;
    const piece = chars.map((c) => c.c).join('');
    const item = ITEM.exec(piece), num = !item && NUMBERED.exec(piece);
    const size = s.line?.fontSize || 0, ratio = s.page.body && size ? size / s.page.body : 1;
    let br = s.br;
    // A short line, then one wholly in another look (a bold label, its help in italics under it): a line of its own.
    if (br === ' ' && cur && s.page.wide && cur.last?.bbox && Math.abs(cur.last.bbox.x1 - cur.last.bbox.x0) < s.page.wide * 0.85) {
      const was = [...cur.chars].reverse().find((c) => c.c !== ' ' && c.c !== '\n');
      const line = cur.chars.slice(cur.chars.map((c) => c.c).lastIndexOf('\n') + 1);   // the line before, as far as it is its own
      if (was && ((allOf(chars) & ITALIC && !(was.f & ITALIC)) || (allOf(line) & ITALIC && !(chars[0].f & ITALIC)))) br = '\n';
    }
    const fresh = !cur || br === '\n\n' || item || num || drawn[k] || (br === '\n' && cur.kind === 'p' && Math.abs(ratio - cur.ratio) > 0.05);
    if (fresh) {
      // Where the item's words begin: past a written marker (its share of the line's width), as a drawn one's do.
      const mark = (item || num || [''])[0].length, wide = s.line?.bbox ? Math.abs(s.line.bbox.x1 - s.line.bbox.x0) : 0;
      cur = { kind: item || num || drawn[k] ? 'li' : 'p', last: s.line, n: num ? Number(num[1]) : 0, x: xOf(s) + (mark && piece.length ? wide * mark / piece.length : 0), size: s.line?.fontSize || 10, ratio, lines: 1, chars: chars.slice((item || num || [''])[0].length), alone: s.br !== '\n' && s.br !== ' ' };
      if (blocks.length) blocks[blocks.length - 1].next = s.br;
      blocks.push(cur);
      continue;
    }
    cur.lines++;
    cur.last = s.line;
    cur.ratio = Math.min(cur.ratio, ratio);
    if (br === ' ' && cur.chars.length && cur.chars[cur.chars.length - 1].c === '-' && /\p{L}/u.test(cur.chars[cur.chars.length - 2]?.c || '') && LOWER.test(piece)) cur.chars.push(...chars);
    else cur.chars.push({ c: br === '\n' ? '\n' : ' ', f: 0, l: '' }, ...chars);
  }
  let styled = false;
  // Where a list's items begin, each place a step further in, counted afresh for each list (items one after another).
  for (let i = 0; i < blocks.length;) {
    if (blocks[i].kind !== 'li') { i++; continue; }
    let j = i;
    while (j < blocks.length && blocks[j].kind === 'li') j++;
    const run = blocks.slice(i, j), tol = 0.6 * Math.max(...run.map((b) => b.size)), places = [];
    for (const x of run.map((b) => b.x).sort((a, b) => a - b)) if (!places.length || x - places[places.length - 1] > tol) places.push(x);
    for (const b of run) { let d = 0; places.forEach((x, k) => { if (b.x >= x - tol) d = k; }); b.depth = Math.min(d, 5); }
    i = j;
  }
  const out = [];
  let prev = null;
  for (const b of blocks) {
    const text = b.chars.map((c) => c.c).join('').trim();
    if (!text) continue;
    if (b.chars.some((c) => c.f || c.l)) styled = true;
    let md;
    const allBold = b.chars.every((c) => /\s/.test(c.c) || c.f & BOLD);
    const level = b.kind !== 'p' || text.length > 200 ? 0 : b.ratio >= 1.75 ? 1 : b.ratio >= 1.35 ? 2 : b.ratio >= 1.15 ? 3 : b.ratio >= 1.05 && allBold ? 4
      : allBold && b.lines === 1 && b.alone && (b.next ?? '\n\n') === '\n\n' && blocks.length > 1 && text.length <= 80 && !/[.,;:]$/.test(text) ? 4 : 0;
    if (level) {
      styled = true;
      md = '#'.repeat(level) + ' ' + inline(b.chars.map((c) => ({ ...c, f: c.f & ~BOLD }))).replace(/\n/g, ' ');
    } else if (b.kind === 'li') {
      styled = true;
      const pad = '  '.repeat(b.depth || 0), mark = b.n ? b.n + '. ' : '- ';
      md = pad + mark + inline(b.chars).split('\n').map((l, i) => (i ? pad + ' '.repeat(mark.length) + lineStart(l) : l)).join('\n');
    } else md = inline(b.chars).split('\n').map(lineStart).join('\n');
    if (prev) out.push(prev.kind === 'li' && b.kind === 'li' && !level ? '\n' : '\n\n');
    out.push(md);
    prev = { kind: level ? 'h' : b.kind };
  }
  return styled ? out.join('') : '';
}
