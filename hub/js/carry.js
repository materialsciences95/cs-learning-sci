// Notes carried between versions of a document (TODO.md, "Collections over the uploads", step 9): where a note made on
// one version goes in another. Works on the engine's text map of the other version (marginalia-engine/anchor: the
// blocks' text without white space, their hashes, `place` and `anchorAt`), so it needs no page: the caller gives the
// block texts (markdownBlocks, htmlBlocks or textBlocks of the other version's source) and the anchor module.
//
// The order (each a method named on the copy): the words at the anchor as they were (`exact`); the words, with up to a
// fifth of their characters changed, in the block beside an unchanged neighbour (`nearby`); the same over every block,
// a match clearly above the next best (`fuzzy`); the heading the note was under (`heading`); nothing (`lost`), and the
// copy keeps the original words so the reader says it is lost rather than guessing.

// The edit distance between `pattern` and the best-matching substring of `text` (Sellers: a free start, a free end),
// and where that substring is: { edits, start, end } on `text`, or null for an empty pattern. O(|pattern| × |text|).
export function bestMatch(text, pattern) {
  const m = pattern.length, n = text.length;
  if (!m || !n) return null;
  let prev = new Array(n + 1).fill(0), cur = new Array(n + 1);
  // starts[j]: where the match ending at j began, carried along with the cost.
  let prevStart = Array.from({ length: n + 1 }, (_, j) => j), curStart = new Array(n + 1);
  for (let i = 1; i <= m; i++) {
    cur[0] = i; curStart[0] = 0;
    const pc = pattern.charCodeAt(i - 1);
    for (let j = 1; j <= n; j++) {
      const sub = prev[j - 1] + (text.charCodeAt(j - 1) === pc ? 0 : 1), del = prev[j] + 1, ins = cur[j - 1] + 1;
      if (sub <= del && sub <= ins) { cur[j] = sub; curStart[j] = prevStart[j - 1]; }
      else if (del <= ins) { cur[j] = del; curStart[j] = prevStart[j]; }
      else { cur[j] = ins; curStart[j] = curStart[j - 1]; }
    }
    [prev, cur] = [cur, prev]; [prevStart, curStart] = [curStart, prevStart];
  }
  let best = 1, bestJ = 0;
  for (let j = 1; j <= n; j++) if (prev[j] < best || bestJ === 0) { best = prev[j]; bestJ = j; }
  return { edits: best, start: prevStart[bestJ], end: bestJ };
}
// The text of `blockText` whose letters (white space aside) run from `flatStart` for `flatLen`: the words with their
// spaces back, for a copy's quote.
export function spaced(blockText, flatStart, flatLen) {
  let seen = 0, from = -1, to = blockText.length;
  for (let i = 0; i < blockText.length; i++) {
    if (/\s/.test(blockText[i])) continue;
    if (seen === flatStart) from = i;
    if (seen === flatStart + flatLen) { to = i; break; }
    seen++;
  }
  if (from < 0) return '';
  return blockText.slice(from, to).replace(/\s+/g, ' ').trim();
}
// The most of the quote's characters that may change and still be the same words.
export const TOLERANCE = 0.2;

// Where a note goes in the other version. `note`: { quote, anchor?, heading?, headingText? }. `texts`: the other
// version's block texts, in order; `anchor`: the engine's anchor module (mapOf, blocksOf, place, anchorAt, squeeze);
// `headings`: [{ slug, text }] of the other version. Returns { placed, quote, anchor?, heading, headingText, quoteFrom? }.
export function planCarry(note, texts, anchorMod, headings = []) {
  const { mapOf, blocksOf, place, anchorAt, squeeze } = anchorMod;
  // The map counts no block of white space alone (htmlBlocks gives one between elements): left out here too, so the
  // map's block i is texts[i] where a copy's words are read back from it (`made`).
  texts = texts.filter((t) => /\S/.test(t));
  const quote = note.quote || '', heading = note.heading || '', headingText = note.headingText || '';
  const headingHere = headings.find((h) => (heading && h.slug === heading) || (headingText && h.text === headingText));
  const onHeading = () => ({ placed: 'heading', quote: '', heading: headingHere ? headingHere.slug : heading, headingText: headingHere ? headingHere.text : headingText, quoteFrom: quote || undefined });
  if (!quote) return headingHere ? onHeading() : { placed: 'lost', quote: '', heading, headingText };
  const map = mapOf(texts), blocks = blocksOf(map), q = squeeze(quote);
  // 1. The words as they were, at the anchor (or, with no anchor, anywhere).
  const at = place(map, quote, note.anchor || null, 0);
  if (at >= 0) return { placed: 'exact', quote, anchor: anchorAt(map, at, q.length) || undefined, heading, headingText };
  // The block's text in the map: from its start to the next block's.
  const span = (i) => map.flat.slice(blocks[i].start, i + 1 < blocks.length ? blocks[i + 1].start : map.flat.length);
  const fuzzyIn = (i) => {
    const m = bestMatch(span(i), q);
    return m && m.edits <= Math.floor(q.length * TOLERANCE) ? { i, ...m } : null;
  };
  const made = (i, m, placed) => {
    const start = blocks[i].start + m.start, len = m.end - m.start, text = spaced(texts[i], m.start, len) || quote;
    return { placed, quote: text, anchor: anchorAt(map, start, len) || undefined, heading, headingText, quoteFrom: text !== quote ? quote : undefined };
  };
  // 2. Beside an unchanged neighbour: the block after `prev`, or before `next`.
  const a = note.anchor || {};
  if (a.prev || a.next) {
    const candidates = new Set();
    blocks.forEach((b, i) => { if (a.prev && b.hash.startsWith(a.prev) && i + 1 < blocks.length) candidates.add(i + 1); if (a.next && b.hash.startsWith(a.next) && i > 0) candidates.add(i - 1); });
    let best = null;
    for (const i of candidates) { const m = fuzzyIn(i); if (m && (!best || m.edits < best.edits)) best = m; }
    if (best) return made(best.i, best, 'nearby');
  }
  // 3. Over every block: the best, and only if clearly better than the next.
  const all = [];
  for (let i = 0; i < blocks.length; i++) { const m = fuzzyIn(i); if (m) all.push(m); }
  all.sort((x, y) => x.edits - y.edits);
  if (all.length && (all.length === 1 || all[1].edits - all[0].edits >= Math.max(1, Math.floor(q.length * 0.05)))) return made(all[0].i, all[0], 'fuzzy');
  // 4. Its heading. 5. Lost: the words kept, so the reader says so.
  if (headingHere) return onHeading();
  return { placed: 'lost', quote, heading, headingText };
}
