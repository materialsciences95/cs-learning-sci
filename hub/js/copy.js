// Copying a note (13 November 2026, asked): what the "copy" button under a note in the notes panel puts on the
// clipboard, apart from the reader so it can be tested in Node (`node test/copy.mjs`). app.js (copyNote) presses the
// clipboard, draws the note's markdown and reads its pictures; nothing of the reader is here.
//
// What is copied: the note, and every reply under it however deep (a reply to a reply too), oldest first after it. A
// top-level note so carries its whole thread; a reply carries itself and the replies under it.
// How, by the notes panel's "copy as" (kept on the device):
// * rich text (the default): the highlighted words in italics, in quotes; what was written about them in bold, drawn
//   from its markdown (lists, headings, code, links) with its pictures in it; each reply under it, marked ↳ and set in.
//   The clipboard holds the same as Markdown for a place that takes plain text only.
// * Markdown: the same, written as Markdown: *“words”*, then each line of the note in **bold** (one that is bold
//   in part already has the rest put in bold around it; a rule, code, or a picture alone stays as it is).
// Links to a document or to another annotation point at the hub, where they open (`url`); a picture's address is the
// file on the hub in Markdown, and the picture itself, inside the copy, in rich text (app.js, embedding it).

// The note and every reply under it, however deep, oldest first after it. `notes`: those it may be among.
export function copySet(note, notes) {
  const under = new Set([note.id]), out = [];
  for (let grew = true; grew;) {
    grew = false;
    for (const n of notes) if (!under.has(n.id) && n.replyTo && under.has(n.replyTo)) { under.add(n.id); out.push(n); grew = true; }
  }
  out.sort((a, b) => (a.ts < b.ts ? -1 : a.ts > b.ts ? 1 : 0));
  return [note, ...out];
}

const oneLine = (s) => String(s || '').replace(/\s+/g, ' ').trim();
// The words a note is on, in quotes; a moment of a recording (`moment(n)`: "▶ 12:34") where there are no words.
export function quoteOf(n, moment = () => '') {
  const q = oneLine(n.quote);
  return q ? `“${q}”` : moment(n) || '';
}
// A PDF highlight's words with their look (`quoteMd`, js/lines.js richQuote; 24 November 2026): as a Markdown quotation,
// a line of its own kept by a hard break ("  " at its end) where it is inside a paragraph or an item.
export function quoteMdBlock(md) {
  return String(md || '').trim().split(/\n{2,}/).map((block) => block.split('\n').map((l, i, all) => (i < all.length - 1 && !/^\s*(?:[-*+]|\d{1,9}[.)])\s/.test(all[i + 1]) ? l + '  ' : l)).join('\n'))
    .join('\n\n').split('\n').map((l) => (l ? '> ' + l : '>')).join('\n');
}
// Characters that would make Markdown of a quotation's words.
const escMd = (s) => s.replace(/[\\*_`[\]<>]/g, '\\$&');

// A written link or picture: [words](target) or ![words](target), the target holding at most one level of brackets.
const MD_LINK = /(!?)\[([^\]\n]*)\]\(((?:[^()\s]|\([^()\s]*\))+)\)/g;
// The links and pictures of a note's text pointed at where they can be opened from elsewhere: `url(target, picture)`
// gives an address for a document, a note (ann:<id> or path#note:<id>) or a file, or '' for none, and a link with
// none becomes its words. A web address stays as it is.
export function pointLinks(text, url) {
  return String(text || '').replace(MD_LINK, (all, bang, words, target) => {
    if (/^[a-z][a-z\d+.-]*:/i.test(target) && !target.startsWith('ann:')) return all;
    const to = url(target, !!bang);
    return to ? `${bang}[${words}](${to})` : bang ? `[${words || 'picture'}]` : words;
  });
}

// Each line of a note's markdown in bold, as far as Markdown lets a line be: after its marks (a heading's #, a quote's
// >, a list item's marker and task box), not inside code between fences, not a rule, not a line that holds nothing but
// a picture; where part of a line is bold already, the rest is put in bold around it.
export function boldLines(text) {
  let fence = null;
  return String(text || '').split('\n').map((line) => {
    const f = /^ {0,3}(`{3,}|~{3,})/.exec(line);
    if (fence) { if (f && f[1][0] === fence[0] && f[1].length >= fence.length) fence = null; return line; }
    if (f) { fence = f[1]; return line; }
    if (/^ {0,3}(-{3,}|\*{3,}|_{3,})[ \t]*$/.test(line) || /^ {4,}|^\t/.test(line) && !/^[ \t]*(?:[-*+]|\d{1,9}[.)])[ \t]/.test(line)) return line;
    const m = /^([ \t]*(?:(?:#{1,6}|>)[ \t]+|>)*[ \t]*(?:(?:[-*+]|\d{1,9}[.)])[ \t]+(?:\[[ xX]\][ \t]+)?)?)(.*?)([ \t]*)$/.exec(line);
    const [, lead, body, tail] = m;
    if (!body || /^!\[[^\]\n]*\]\([^)\n]*\)$/.test(body)) return line;
    // Bold already in part: the rest put in bold around it, a piece at a time (bold cannot hold bold).
    const pieces = body.split(/(\*\*(?=\S)[^\n]*?\S\*\*|__(?=\S)[^\n]*?\S__)/);
    return lead + pieces.map((x, i) => (i % 2 || !x.trim() ? x : x.replace(/^(\s*)(.*?)(\s*)$/, '$1**$2**$3'))).join('') + tail;
  }).join('\n');
}

// The copy as Markdown. `opts.url` as for pointLinks; `opts.moment` as for quoteOf.
export function copyMarkdown(list, { url = () => '', moment } = {}) {
  const out = [];
  list.forEach((n, k) => {
    const parts = [], q = oneLine(n.quote);
    if (q && n.quoteMd) parts.push(quoteMdBlock(n.quoteMd));
    else if (q) parts.push(`*“${escMd(q)}”*`);
    else if (moment?.(n)) parts.push(`*${moment(n)}*`);
    const text = String(n.text || '').replace(/\s+$/, '');
    if (text) parts.push(boldLines(pointLinks(text, url)));
    if (!parts.length) return;
    if (k) parts[0] = '↳ ' + parts[0];
    out.push(parts.join('\n\n'));
  });
  return out.join('\n\n') + '\n';
}

// The copy as rich text, written into `box` (an element of the page, or of a template's content): the quote in italics,
// the note's own HTML (`html(text)`: its markdown drawn and cleaned, as the panel draws it) in bold, each reply after it
// set in and marked ↳. `doc` is the document the elements are made in. Links and pictures are pointed at the hub
// (`url(target, picture)`); a picture's `src` is left as that address, for the reader to put the picture itself in.
// Styles are written on the elements, since a place it is pasted into has none of the reader's.
const BLOCKS = new Set(['P', 'LI', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'TD', 'TH', 'DT', 'DD']);
const NOT_INLINE = new Set(['P', 'DIV', 'UL', 'OL', 'PRE', 'BLOCKQUOTE', 'TABLE', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'HR', 'DL', 'FIGURE']);
function embolden(el, doc) {
  for (const child of [...el.children]) if (child.tagName !== 'PRE') embolden(child, doc);
  if (!BLOCKS.has(el.tagName)) return;
  let run = [];
  const close = () => {
    if (run.some((x) => x.nodeType !== 3 || x.textContent.trim())) { const b = doc.createElement('strong'); run[0].before(b); b.append(...run); }
    run = [];
  };
  for (const x of [...el.childNodes]) {
    if (x.nodeType === 1 && (NOT_INLINE.has(x.tagName) || x.tagName === 'STRONG' || x.tagName === 'B')) close();
    else run.push(x);
  }
  close();
}
export function writeRich(box, list, { html, url = () => '', moment, doc = box.ownerDocument } = {}) {
  list.forEach((n, k) => {
    const part = doc.createElement('div');
    if (k) part.style.marginLeft = '1.5em';
    const q = quoteOf(n, moment);
    if (q && n.quoteMd && html) {
      // The words with the look the page gave them, set in as a quotation.
      const t = doc.createElement('template'), bq = doc.createElement('blockquote');
      t.innerHTML = html(n.quoteMd);
      for (const a of t.content.querySelectorAll('a[href]')) if (!/^(https?:|mailto:)/i.test(a.getAttribute('href'))) a.replaceWith(...a.childNodes);
      bq.style.cssText = 'margin:0 0 1em;padding-left:1em;border-left:3px solid #ccc';
      bq.append(t.content);
      part.append(bq);
    } else if (q) {
      const p = doc.createElement('p'), i = doc.createElement('em');
      i.textContent = q;
      p.append(i);
      part.append(p);
    }
    if (n.text) {
      const t = doc.createElement('template');
      t.innerHTML = html(n.text);
      for (const a of t.content.querySelectorAll('a[href]')) {
        const target = a.getAttribute('href');
        if (/^[a-z][a-z\d+.-]*:/i.test(target) && !target.startsWith('ann:')) continue;
        const to = url(target, false);
        if (to) a.setAttribute('href', to); else a.replaceWith(...a.childNodes);
      }
      for (const img of t.content.querySelectorAll('img[src]')) {
        const src = img.getAttribute('src');
        if (/^(https?:)?\/\//i.test(src)) continue;
        const to = url(src, true);
        if (to) { img.setAttribute('src', to); img.dataset.path = src; img.style.maxWidth = '100%'; } else img.replaceWith(img.alt || 'picture');
      }
      for (const tick of t.content.querySelectorAll('span.box')) tick.removeAttribute('class');
      const holder = doc.createElement('div');
      holder.append(t.content);
      embolden(holder, doc);
      part.append(...holder.childNodes);
    }
    if (!part.childNodes.length) return;
    if (k) {   // ↳ at the start of the reply's first block
      const first = part.firstElementChild;
      const at = first && (first.tagName === 'UL' || first.tagName === 'OL' || first.tagName === 'PRE') ? null : first;
      if (at) at.prepend('↳ '); else part.prepend('↳ ');
    }
    box.append(part);
  });
  return box;
}
