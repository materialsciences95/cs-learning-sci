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

// One part: the lines of one page cut to [start, end), each { text, line }. Lines with nothing selected are left out.
function linesOf({ text, lines, start, end }) {
  if (!Array.isArray(lines) || !lines.length) return [{ text: text.slice(start, end), line: null }];
  const out = [];
  for (const l of [...lines].sort((a, b) => a.start - b.start)) {
    const a = Math.max(start, l.start), b = Math.min(end, l.end);
    if (b <= a) continue;
    out.push({ text: text.slice(a, b), line: l });
  }
  // Words of the cut outside every line (an engine that left a gap): kept, as a line of their own.
  if (!out.length) out.push({ text: text.slice(start, end), line: null });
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

// parts: [{ text, lines, start, end }] in order, one for each page the highlight is on. Returns the words, shaped.
export function shapedQuote(parts) {
  let out = '', last = null;
  for (const part of parts || []) {
    if (!part || typeof part.text !== 'string') continue;
    const ls = linesOf(part).map((x) => ({ ...x, text: x.text.replace(/[ \t\r\f\v ]+/g, ' ').replace(/\s*\n\s*/g, ' ') }));
    const widths = (Array.isArray(part.lines) ? part.lines : []).map(width).filter((w) => w > 0).sort((a, b) => a - b);   // the whole page's lines, not only those selected
    const page = { wide: widths.length >= 3 ? widths[Math.floor(widths.length * 0.8)] : 0 };   // most lines are full lines: one near the top of them
    ls.forEach((x, i) => {
      const piece = x.text.trim();
      if (!piece) return;
      let br = ' ';
      if (i > 0 && last) br = breakBetween(last, x, page);
      else if (last) {   // the first line on the next page
        const p = last.text.trim();
        br = BULLET.test(piece) ? '\n' : /[\p{L},-]$/u.test(p) && LOWER.test(piece) ? ' ' : '\n\n';
      }
      out = join(out, piece, br);
      last = x;
    });
  }
  return out.replace(/\n{3,}/g, '\n\n').trim();
}

// The same words flattened, as a highlight's words were kept until now: for comparing an old quote with a new one.
export const flatQuote = (t) => String(t || '').replace(/\s+/g, ' ').trim();
