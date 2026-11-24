// Tags offered as one types (24 November 2026, asked: "All the UIs to add a tag to an item, to anything, need to
// auto-suggest in the input field to existing tags"), with nothing of the reader in it: which of the tags there are
// match the word being typed, in what order, and the word put in place of what was typed. Tested in Node
// (test/tagsuggest.mjs); the reader hands it the tags this device holds (tagChoices in app.js), so it works with the hub
// out of reach, and never a tag locked and shut on this device.
//
// A word matches a tag compared folded, as `fold` in tags.js does ("week one" is "week-one" is "Week_One"), anywhere in
// the whole name, across its levels too (asked the same day: "8th house funding" offered for "funding", "fund", "house
// fun" and "nding"), the best first: the whole name ("rosen"), then a name beginning with it ("ros" → #rosen), then a
// level or a word of it beginning with it, read on past it ("week" → #mit:week-one, "house fun" → #8th-house-funding),
// then anywhere ("nding", "dsweek" → #mit:ds:week-one); then the shorter name, then the order given (the reader gives
// the most recently used first). In a field of several names, split by spaces, the last two and three words are tried
// joined as well as the last one, since a name may have been typed with spaces ("house fun"): a match on more words
// comes first (words typed together that run on in one name say most of what is meant), and taking it puts the name
// in place of all of them.
import { fold, levels } from './tags.js';

export const SUGGEST_MOST = 8;
const SEP = /[\s,]/;
// How well `word` finds `tag`: 0 the whole name, 1 the name begins with it, 2 a level or a word of it does, 3 it is in
// it; null not at all.
export function rankOf(tag, word) {
  const f = fold(String(word ?? '').replace(/^#+/, ''));
  if (!f) return null;
  const t = fold(tag);
  if (t === f) return 0;
  if (t.startsWith(f) || fold(String(tag).replace(/:/g, '')).startsWith(f)) return 1;
  // From each start of a word or a level, read on to the end of the name (so a match may run across words and levels).
  const name = String(tag), starts = [0];
  for (let i = 1; i < name.length; i++) if (/[\s\-_:./]/.test(name[i - 1]) && !/[\s\-_:./]/.test(name[i])) starts.push(i);
  if (starts.some((i) => fold(name.slice(i)).startsWith(f) || fold(name.slice(i).replace(/:/g, '')).startsWith(f))) return 2;
  if (t.includes(f) || fold(levels(tag).join('')).includes(f)) return 3;
  return null;
}
// The tags of `choices` ([{ tag, … }], in the order to prefer) that `word` finds, best first, `most` at most, leaving
// out those whose folded names are in `skip` (a field of several names: those typed already). With no word, the
// choices as given.
export function suggestTags(choices, word, most = SUGGEST_MOST, skip = []) {
  const left = new Set([...skip].map((s) => fold(String(s).replace(/^#+/, ''))));
  const ok = (choices || []).filter((c) => c && typeof c.tag === 'string' && c.tag && !left.has(fold(c.tag)));
  if (!fold(String(word ?? '').replace(/^#+/, ''))) return ok.slice(0, most);
  return ok.map((c, i) => [c, rankOf(c.tag, word), i]).filter((x) => x[1] != null).sort((a, b) => a[1] - b[1] || a[0].tag.length - b[0].tag.length || a[2] - b[2]).slice(0, most).map((x) => x[0]);
}
// The words being typed at `caret`, as spans to try: the last word, then it with the one or two before it (a field of
// several names; `upTo` words at most), each { start, end, word, hash, words }. A field of one: the whole of it.
export function spansAt(value, caret = String(value ?? '').length, multi = true, upTo = 3) {
  const one = wordAt(value, caret, multi);
  if (!multi || !one.word) return one.word ? [{ ...one, words: 1 }] : [];
  const v = String(value ?? ''), out = [{ ...one, words: 1 }];
  let start = one.start;
  for (let n = 2; n <= upTo; n++) {
    let i = start;
    while (i > 0 && /\s/.test(v[i - 1])) i--;   // only spaces between: a comma ends a name
    if (i === start || i === 0 || v[i - 1] === ',') break;
    const prev = wordAt(v, i, true);
    if (!prev.word || prev.end !== i || /,/.test(v.slice(prev.end, start))) break;
    start = prev.start;
    const raw = v.slice(start, one.end);
    out.push({ start, end: one.end, word: raw.replace(/^#+/, ''), hash: raw.startsWith('#'), words: n });
  }
  return out;
}
// What a field offers for what is typed at `caret`: the tags of `choices` found by the last word, or by the last two or
// three joined (a field of several), a match on more words first, then the best; each with
// the span it would take the place of: [{ …choice, span }]. The other names typed are not offered again.
export function suggestAt(choices, value, caret, { multi = true, most = SUGGEST_MOST } = {}) {
  const spans = spansAt(value, caret, multi), skip = otherWords(value, caret, multi), seen = new Map();
  spans.forEach((sp) => {
    const v = String(value ?? ''), outside = multi ? (v.slice(0, sp.start) + ' ' + v.slice(sp.end)).split(/[\s,]+/).map((w) => w.replace(/^#+/, '')).filter(Boolean) : [];
    const left = new Set((sp.words > 1 ? outside : skip).map((w) => fold(w)));
    (choices || []).forEach((c, i) => {
      if (!c || typeof c.tag !== 'string' || !c.tag || left.has(fold(c.tag))) return;
      const r = rankOf(c.tag, sp.word);
      if (r == null) return;
      const k = fold(c.tag), was = seen.get(k);
      if (!was || sp.words > was.sp.words || (sp.words === was.sp.words && r < was.r)) seen.set(k, { c, r, sp, i });
    });
  });
  return [...seen.values()].sort((a, b) => b.sp.words - a.sp.words || a.r - b.r || a.c.tag.length - b.c.tag.length || a.i - b.i).slice(0, most).map((x) => ({ ...x.c, span: x.sp }));
}
// The word being typed at `caret`: in a field of several names (`multi`), the run between spaces or commas around it;
// else the whole field. { start, end, word (without a "#" before it), hash (one was typed) }.
export function wordAt(value, caret = String(value ?? '').length, multi = true) {
  const v = String(value ?? '');
  let start = 0, end = v.length;
  if (multi) {
    const at = Math.max(0, Math.min(caret, v.length));
    start = at;
    while (start > 0 && !SEP.test(v[start - 1])) start--;
    end = at;
    while (end < v.length && !SEP.test(v[end])) end++;
  }
  const raw = v.slice(start, end), lead = raw.length - raw.trimStart().length, trail = raw.length - raw.trimEnd().length;
  const word = raw.trim();
  return { start: start + lead, end: end - trail, word: word.replace(/^#+/, ''), hash: word.startsWith('#') };
}
// The other names typed in a field of several (to leave out of what is offered): every word but the one at `caret`.
export function otherWords(value, caret, multi = true) {
  if (!multi) return [];
  const at = wordAt(value, caret, true), v = String(value ?? '');
  return (v.slice(0, at.start) + ' ' + v.slice(at.end)).split(/[\s,]+/).map((w) => w.replace(/^#+/, '')).filter(Boolean);
}
// The field with `tag` in place of the word being typed: { value, caret }. In a field of several, a space after it, for
// the next; "#" before it where one was typed, or always with `hash`.
export function putWord(value, caret, tag, { multi = true, hash = false, span = null } = {}) {
  const v = String(value ?? ''), at = span || wordAt(v, caret, multi), put = (hash || at.hash ? '#' : '') + tag;
  if (!multi) return { value: put, caret: put.length };
  const before = v.slice(0, at.start), after = v.slice(at.end), gap = after && SEP.test(after[0]) ? '' : ' ';
  return { value: before + put + gap + after, caret: before.length + put.length + 1 };
}

// The suggester on an input: as one types, the tags `opt.names()` gives ([{ tag, small }], in the order to prefer)
// that match the word being typed are offered under the field (after `opt.after`, else the input), in the reader's
// `.tagSugs` look. ↑ ↓ move, Enter or Tab or a press takes one (the word replaced, the field keeping the cursor),
// Escape shuts the list (and only the list). Enter on a word that is already the name offered first is left to the
// field (its own Enter: save, add). `opt.multi`: a field of several names, the last word typed the one; `opt.hash`:
// "#" before each name put in; `opt.onTake(tag)`: after one is taken (an input event is sent too, as if typed).
// `doc`: the document to draw in. Returns { close, refresh }.
export function attachTagSuggest(input, opt = {}, doc = input.ownerDocument) {
  const list = doc.createElement('div');
  list.className = 'tagSugs inField';
  list.setAttribute('role', 'listbox');
  list.hidden = true;
  list.id = 'tagSugs' + Math.random().toString(36).slice(2, 9);
  input.setAttribute('aria-autocomplete', 'list');
  input.setAttribute('aria-controls', list.id);
  input.setAttribute('aria-expanded', 'false');
  let opts = [], sel = -1, held = null, quiet = false, blurTimer = 0;
  const caret = () => (input.selectionStart ?? input.value.length);
  const close = () => { list.hidden = true; opts = []; sel = -1; input.setAttribute('aria-expanded', 'false'); };
  const draw = () => {
    list.replaceChildren(...opts.map((o, i) => {
      const b = doc.createElement('button');
      b.type = 'button';
      b.className = 'tagSug';
      b.setAttribute('role', 'option');
      b.setAttribute('aria-selected', String(i === sel));
      b.tabIndex = -1;
      b.textContent = '#' + o.tag;
      if (o.small) { const s = doc.createElement('small'); s.textContent = o.small; b.append(s); }
      b.addEventListener('mousedown', (e) => e.preventDefault());   // the field keeps the cursor
      b.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); take(o); });
      return b;
    }));
    list.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest' });
  };
  const refresh = () => {
    if (quiet || input.disabled) return;
    const at = wordAt(input.value, caret(), !!opt.multi);
    if (!at.word || caret() < at.start || caret() > at.end) return close();
    held ||= opt.names?.() || [];
    opts = suggestAt(held, input.value, caret(), { multi: !!opt.multi, most: opt.most || SUGGEST_MOST });
    if (!opts.length) return close();
    sel = 0;
    const anchor = opt.after || input;
    if (!list.isConnected && anchor.parentNode) anchor.after(list);
    list.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    draw();
    list.scrollIntoView?.({ block: 'nearest' });
  };
  const take = (o) => {
    if (!o) return;
    const put = putWord(input.value, caret(), o.tag, { multi: !!opt.multi, hash: !!opt.hash, span: o.span });
    input.value = put.value;
    try { input.setSelectionRange(put.caret, put.caret); } catch {}
    close();
    quiet = true;
    try { input.dispatchEvent(new Event('input', { bubbles: true })); } finally { quiet = false; }
    input.focus();
    opt.onTake?.(o.tag);
  };
  input.addEventListener('input', refresh);
  input.addEventListener('focus', () => { clearTimeout(blurTimer); held = null; });
  input.addEventListener('blur', () => { clearTimeout(blurTimer); blurTimer = setTimeout(close, 150); });
  input.addEventListener('keydown', (e) => {
    if (list.hidden || !opts.length || e.isComposing) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault(); e.stopPropagation();
      sel = (sel + (e.key === 'ArrowDown' ? 1 : -1) + opts.length) % opts.length;
      draw();
    } else if (e.key === 'Escape') {
      e.preventDefault(); e.stopPropagation();
      close();
    } else if ((e.key === 'Enter' || e.key === 'Tab') && !e.shiftKey && !e.altKey && !e.metaKey && !e.ctrlKey && sel >= 0) {
      const o = opts[sel];
      if (e.key === 'Enter' && o.tag === o.span?.word) { close(); return; }   // typed whole already: the field's own Enter
      e.preventDefault(); e.stopImmediatePropagation();
      take(o);
    }
  }, true);   // before the field's own keys (onEnter): on the field itself, a listener for the capture runs first
  return { close, refresh, list };
}
