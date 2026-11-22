// The search's terms (22 November 2026, asked: "search by both keyword and string matching in the same search bar,
// search terms separated by ", " comma and any given comma separated term is treated as a keyword or string match";
// TODO.md, "The search: terms between commas"), with nothing of the reader in it. The server's /api/search follows the
// same rules (search_terms, term_found in server-cpp/src/hub.cpp): keep the two the same. Tested in Node (test/find.mjs).
//
// What is typed is cut into terms at each comma followed by a space ("raft, leader election, 2019"); a comma with no
// space after it is part of a term ("1,000"). Each term is found in a thing (a file's name, a line of a document, a
// note) either
//   as a string: the term as typed, anywhere, letter case aside ("raft" in "Craft" too), or
//   as keywords: each of its words at the start of a word, in any order ("leader election" in "election of a leader").
// A string match ranks above a keyword match. The thing is found when every term is ("every", the default) or, when
// asked, when any one is ("any"). Terms shorter than two characters are left out; so are one-letter words as
// keywords (they would find almost everything); at most eight terms.

export const TERM_LEAST = 2, TERMS_MOST = 8;
// A letter or a digit, for where a word starts: ASCII ones, and anything past ASCII (as the server, which reads bytes).
const wordChar = (c) => c !== undefined && (/[a-z0-9]/i.test(c) || c.charCodeAt(0) >= 0x80);

// The terms of what was typed: [{ text, words }], in lower case, spaces made one.
export function parse(q) {
  const out = [];
  for (const raw of String(q ?? '').toLowerCase().replace(/\s+/g, ' ').split(/,\s+/)) {
    const text = raw.replace(/,+$/, '').trim();
    if (text.length < TERM_LEAST || out.some((t) => t.text === text)) continue;
    out.push({ text, words: [...new Set(text.split(' ').filter((w) => w.length >= TERM_LEAST))] });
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
  const hay = String(text ?? '').toLowerCase();
  let score = 0;
  for (const t of terms) {
    const s = termIn(t, hay);
    if (!s && !any) return 0;
    score += s;
  }
  return score;
}
// What to show of a thing found, and to look for in it once opened: the first term found in `text` as a string, else
// the first of a term's words found there; else the first term. → { at, len } in the text (at -1 when none), `word`.
export function where(terms, text) {
  const hay = String(text ?? '').toLowerCase();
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
  const out = String(t ?? '').split('');
  const blank = (a, b) => { for (let k = a; k < b && k < out.length; k++) if (out[k] !== '\n') out[k] = ' '; };
  const low = String(t ?? '').toLowerCase();
  let i = 0;
  while ((i = low.indexOf('<', i)) >= 0) {
    if (low.startsWith('<!--', i)) { let e = low.indexOf('-->', i + 4); e = e < 0 ? low.length : e + 3; blank(i, e); i = e; continue; }
    const e = low.indexOf('>', i);
    if (e < 0) { blank(i, low.length); break; }
    const name = /^[a-z0-9]*/.exec(low.slice(i + 1, e))[0];
    blank(i, e + 1);
    i = e + 1;
    if (name === 'script' || name === 'style') { let c = low.indexOf('</' + name, i); if (c < 0) c = low.length; blank(i, c); i = c; }
  }
  return out.join('');
}
// What was typed, said back: "raft" · "leader election" (every term / any term).
export const said = (terms) => terms.map((t) => `“${t.text}”`).join(' · ');
