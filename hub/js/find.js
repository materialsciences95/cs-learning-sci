// The search's terms (22 November 2026, asked: "search by both keyword and string matching in the same search bar,
// search terms separated by ", " comma and any given comma separated term is treated as a keyword or string match";
// TODO.md, "The search: terms between commas"), with nothing of the reader in it. The server's /api/search follows the
// same rules (search_terms, terms_found, fold_utf8, word_before, markup_away in server-cpp/src/hub.cpp): keep the two the
// same. Tested in Node (test/find.mjs); the server by the contract's "search: …" requests.
//
// What is typed is cut into terms at each comma followed by a space ("raft, leader election, 2019"); a comma with no
// space after it is part of a term ("1,000"). Each term is found in a thing (a file's name, a line of a document, a
// note) either
//   as a string: the term as typed, anywhere, letter case aside ("raft" in "Craft" too), or
//   as keywords: each of its words at the start of a word, in any order ("leader election" in "election of a leader").
// A string match ranks above a keyword match. The thing is found when every term is ("every", the default) or, when
// asked, when any one is ("any"). Terms shorter than two characters are left out; so are one-letter words as
// keywords (they would find almost everything); at most eight terms; what is typed is read up to QUERY_MOST
// characters (the server refuses more).
//
// Made the same as the server's on 22 November 2026 (the review of pull request 85; REVIEW.md 167): letter case is
// folded for ASCII, Latin-1, Latin Extended-A, Greek and Cyrillic, each letter to one of the same length (`fold`, the
// server's fold_utf8), so positions found in the folded text are positions in the text itself ("İ", whose small letter
// is two, is left as it is); a word starts after anything that is not a letter or a digit, curly quotes, dashes and
// no-break spaces among them (`wordChar`, the server's word_before); spaces are ASCII's; lengths are in characters.

export const TERM_LEAST = 2, TERMS_MOST = 8, QUERY_MOST = 200;
// One letter folded to its small letter where the server folds it too (fold_cp in hub.cpp: keep the two the same).
function foldCp(c) {
  if (c >= 0x41 && c <= 0x5a) return c + 0x20;
  if (c >= 0xc0 && c <= 0xde && c !== 0xd7) return c + 0x20;
  if (c >= 0x100 && c <= 0x137 && c % 2 === 0 && c !== 0x130) return c + 1;
  if (c >= 0x139 && c <= 0x148 && c % 2 === 1) return c + 1;
  if (c >= 0x14a && c <= 0x177 && c % 2 === 0) return c + 1;
  if (c === 0x178) return 0xff;
  if (c >= 0x179 && c <= 0x17e && c % 2 === 1) return c + 1;
  if (c === 0x386) return 0x3ac;
  if (c >= 0x388 && c <= 0x38a) return c + 0x25;
  if (c === 0x38c) return 0x3cc;
  if (c === 0x38e || c === 0x38f) return c + 0x3f;
  if (c >= 0x391 && c <= 0x3ab && c !== 0x3a2) return c + 0x20;
  if (c >= 0x400 && c <= 0x40f) return c + 0x50;
  if (c >= 0x410 && c <= 0x42f) return c + 0x20;
  return c;
}
// The text in small letters, every character where it was: what is found in it is found at the same place in the text.
export const fold = (s) => String(s ?? '').replace(/[A-Z\u00C0-\u00DE\u0100-\u017E\u0386-\u03AB\u0400-\u042F]/g, (ch) => String.fromCharCode(foldCp(ch.charCodeAt(0))));
// What is not part of a word past ASCII: Latin-1's punctuation and signs (the no-break space, « », ¿, ×, ÷), general
// punctuation (dashes, curly quotes, …, the thin spaces), arrows, CJK punctuation, full-width punctuation.
const notWord = (c) => (c >= 0xa0 && c <= 0xbf) || c === 0xd7 || c === 0xf7 || (c >= 0x2000 && c <= 0x206f) || (c >= 0x2190 && c <= 0x21ff) || (c >= 0x3000 && c <= 0x303f) || (c >= 0xff01 && c <= 0xff0f);
// A letter or a digit, for where a word starts: ASCII's, and anything past ASCII that is not punctuation (as the server).
const wordChar = (c) => c !== undefined && (/[a-z0-9]/i.test(c) || (c.charCodeAt(0) >= 0x80 && !notWord(c.charCodeAt(0))));
const chars = (s) => [...s].length;

// The terms of what was typed: [{ text, words }], folded, spaces made one.
export function parse(q) {
  const out = [];
  const typed = [...String(q ?? '')].slice(0, QUERY_MOST).join('');
  for (const raw of fold(typed).replace(/[ \t\n\r\f\v]+/g, ' ').split(/, /)) {
    const text = raw.replace(/,+$/, '').trim();
    if (chars(text) < TERM_LEAST || out.some((t) => t.text === text)) continue;
    out.push({ text, words: [...new Set(text.split(' ').filter((w) => chars(w) >= TERM_LEAST))] });
    if (out.length >= TERMS_MOST) break;
  }
  return out;
}
// Where `word` starts a word in `hay` (lower case), from `from`, or -1.
export function wordAt(hay, word, from = 0) {
  for (let at = hay.indexOf(word, from); at >= 0; at = hay.indexOf(word, at + 1)) if (at === 0 || !wordChar(hay[at - 1])) return at;
  return -1;
}
// How one term is found in `hay` (lower case): 2 as a string, 1 as keywords, 0 not.
export function termIn(term, hay) {
  if (hay.includes(term.text)) return 2;
  return term.words.length && term.words.every((w) => wordAt(hay, w) >= 0) ? 1 : 0;
}
// Whether the terms are found in `text`, every one (or `any` one): a score above 0 if so (two for each found as a
// string, one for each as keywords: for putting the closer first), else 0.
export function found(terms, text, any = false) {
  if (!terms.length) return 0;
  const hay = fold(text);
  let score = 0;
  for (const t of terms) {
    const s = termIn(t, hay);
    if (!s && !any) return 0;
    score += s;
  }
  return score;
}
// Which of the terms are found in `text`, by their places in `terms` (1 December 2026, asked: "when more than one search
// term is used separated by comma, prioritize at the top files that match the most terms at once"): what was found is
// put first by how many terms it holds at once (a file by its name and every line found in it together), then by
// `found`'s score.
export function which(terms, text) {
  const hay = fold(text), out = [];
  terms.forEach((t, i) => { if (termIn(t, hay)) out.push(i); });
  return out;
}
// What to show of a thing found, and to look for in it once opened: the first term found in `text` as a string, else
// the first of a term's words found there; else the first term. → { at, len } in the text (at -1 when none), `word`.
export function where(terms, text) {
  const hay = fold(text);
  for (const t of terms) { const at = hay.indexOf(t.text); if (at >= 0) return { at, len: t.text.length, word: t.text }; }
  for (const t of terms) for (const w of t.words) { const at = wordAt(hay, w); if (at >= 0) return { at, len: w.length, word: w }; }
  return { at: -1, len: 0, word: terms[0]?.text || '' };
}
// Whether a line of a document is one to show for terms that found the document: it holds a term as a string, or a
// word of one at the start of a word.
export const lineShows = (terms, line) => where(terms, line).at >= 0;
// An HTML page's text as it is searched: each tag, comment, and what is inside <script> and <style> made spaces where
// it stands, its line breaks kept (so a keyword never finds the page's own markup, and lines keep their numbers). The
// server does the same (markup_away in hub.cpp).
export function markupAway(t) {
  // Built from slices of the text, the parts taken away made spaces of their own length (not an array of every
  // character, which held about eleven times a page: REVIEW.md 167).
  const s = String(t ?? ''), out = [], name = /[A-Za-z0-9]*/y;
  const blank = (a, b) => out.push(s.slice(a, b).replace(/[^\n]/g, ' '));
  let i = 0, kept = 0;
  while ((i = s.indexOf('<', i)) >= 0) {
    out.push(s.slice(kept, i));
    if (s.startsWith('<!--', i)) { let e = s.indexOf('-->', i + 4); e = e < 0 ? s.length : e + 3; blank(i, e); i = kept = e; continue; }
    const e = s.indexOf('>', i);
    if (e < 0) { blank(i, s.length); i = kept = s.length; break; }
    name.lastIndex = i + 1;
    const tag = name.exec(s)[0].toLowerCase();
    blank(i, e + 1);
    i = kept = e + 1;
    if (tag === 'script' || tag === 'style') {
      const close = tag === 'script' ? /<\/script/gi : /<\/style/gi;
      close.lastIndex = i;
      const c = close.exec(s)?.index ?? s.length;
      blank(i, c);
      i = kept = c;
    }
  }
  out.push(s.slice(kept));
  return out.join('');
}
// What was typed, said back: "raft" · "leader election" (every term / any term).
export const said = (terms) => terms.map((t) => `“${t.text}”`).join(' · ');
