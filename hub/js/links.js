// Links between annotations, in any document (TODO.md, "Links between annotations, across documents", 22 October 2026):
// what the reader's side of them needs that touches no page, so it is checked in Node (test/links.mjs). A link names an
// annotation by its id: written `[words](ann:<id>)` since 10 November 2026, `[words](path#note:<id>)` before (those are
// never rewritten, and are read by their id the same way: where the document is now does not matter). The grammar, and
// which notes link to which (`backlinks`), are the document engine's (marginalia-engine/notes, 0.8.0); drawing a note,
// the card a link opens into, going to a document and the way back are app.js's (see "links between annotations" there).

const ID = '[A-Za-z0-9_-]{1,128}';
const ANN = new RegExp(`^ann:(${ID})$`), NOTE = new RegExp(`#note:(${ID})$`);
// The id of the annotation a link's target names, or '' where it names something else (a document, a heading, a web page).
export function annId(target) {
  const t = String(target || '');
  if (t.startsWith('ann:')) return ANN.exec(t)?.[1] || '';
  if (/^[a-z][a-z\d+.-]*:/i.test(t)) return '';   // a web address, whatever its fragment
  return NOTE.exec(t)?.[1] || '';
}
// A link's words: on one line, no brackets (they would end the link), cut to 60 characters.
export function linkLabel(s, fallback = 'note') {
  const t = String(s || '').replace(/!?\[([^\]\n]*)\]\([^)\s]*\)/g, '$1').replace(/[\[\]\s]+/g, ' ').trim();
  return (t.length > 60 ? t.slice(0, 60).trimEnd() + '…' : t) || fallback;
}
export const annLink = (label, id) => `[${linkLabel(label)}](ann:${id})`;
// A note's text as markdown reads it: `ann:<id>` is a scheme markdown's cleaning would drop, so it is drawn from the
// fragment form, which is a link within the page (noteText gives every link its meaning by its target afterwards).
export const forMarkdown = (text) => String(text).replace(new RegExp(`\\]\\(ann:(${ID})\\)`, 'g'), '](#note:$1)');
// A link written into what is being typed: in place of `len` characters at `at` (the "//" that asked for it), a space
// before it where it would touch a word, one after it where more follows. Gives the text and where the cursor goes.
export function putLink(text, at, len, token) {
  const a = Math.max(0, Math.min(at, text.length)), before = text.slice(0, a), after = text.slice(Math.min(text.length, a + Math.max(0, len)));
  const put = (before && !/\s$/.test(before) ? ' ' : '') + token + (after && !/^\s/.test(after) ? ' ' : after ? '' : ' ');
  return { text: before + put + after, at: before.length + put.length };
}
// A link added to a note already written: at its end, on the same line.
export const addLink = (text, token) => { const t = String(text || '').replace(/\s+$/, ''); return t ? t + ' ' + token : token; };

// The rows of the picker's annotations: this document's first, then those of the documents opened most lately, then
// the rest, each group newest first. What is typed filters on the highlighted words, what is written and the
// document's name alike (every word typed must be in one of them). `skip`: a note not to offer (the one being written
// on, a locked folder's); `nameOf`: a document's name as the reader shows it; `colorOf`: a highlight type's colour.
export function annotationRows(notes, { here = '', recent = [], query = '', skip = () => false, nameOf = (p) => p, colorOf = () => '', most = 80 } = {}) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean), flat = (s) => String(s || '').replace(/\s+/g, ' ').trim();
  const rank = (doc) => (doc === here ? 0 : recent.includes(doc) ? 1 + recent.indexOf(doc) : 1e6);
  const rows = [];
  for (const n of notes) {
    if (!n || !n.id || !n.doc || skip(n)) continue;
    const quote = flat(n.quote), text = flat(plain(n.text)), name = nameOf(n.doc);
    if (!quote && !text && !n.media) continue;   // nothing to tell it by
    const hay = (quote + '\n' + text + '\n' + name + '\n' + (n.headingText || '')).toLowerCase();
    if (!words.every((w) => hay.includes(w))) continue;
    rows.push({
      label: linkLabel(text || quote || n.headingText), target: 'ann:' + n.id, words: cut(quote || (n.media ? n.headingText : ''), 120), note: cut(text, 120), color: colorOf(n.type) || '',
      doc: name + (n.headingText ? ' · ' + n.headingText : ''), group: n.doc === here ? 'This document' : recent.includes(n.doc) ? 'Opened lately' : 'Other documents', rank: rank(n.doc), ts: n.ts || '',
    });
  }
  rows.sort((a, b) => a.rank - b.rank || (a.ts < b.ts ? 1 : a.ts > b.ts ? -1 : 0));
  return rows.slice(0, most).map(({ rank: _r, ts: _t, ...row }) => row);
}
const cut = (s, n) => (s.length > n ? s.slice(0, n) + '…' : s);
// A note's words without the marks of a link or a picture.
const plain = (s) => String(s || '').replace(/!?\[([^\]\n]*)\]\((?:[^()\s]|\([^()\s]*\))+\)/g, '$1');

// The way back: the places links were followed from, latest last. A place is the document, where in it (the reader's
// own spot: see paneSpot) and the note the link was in. Following a link from the place just come back to does not add
// it twice; forty places at most. Kept for this visit only.
export class WayBack {
  constructor(most = 40) { this.most = most; this.list = []; }
  get size() { return this.list.length; }
  get top() { return this.list[this.list.length - 1] || null; }
  leave(place) {
    if (!place || !place.path) return;
    const last = this.top;
    if (last && last.path === place.path && last.note === place.note) { Object.assign(last, place); return; }
    this.list.push({ ...place });
    if (this.list.length > this.most) this.list.shift();
  }
  back() { return this.list.pop() || null; }
  clear() { this.list.length = 0; }
}
