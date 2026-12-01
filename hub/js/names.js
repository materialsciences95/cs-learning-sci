// People's names in either order (30 November 2026, asked: "For author fields, if the format is Hickel, Jason, then also
// provide … support for a transformation to Jason Hickel so it can be found both or either way"), with nothing of the
// reader in it. Tested in Node (test/names.mjs).
//
// An author (a book's, or the detail `artist` of a file, which the reader calls Author for what is not sound) may be
// written "Hickel, Jason" or "Jason Hickel". What is written is never changed or shown otherwise: these only give the
// other ways of writing it, for finding (`nameForms`, `findableNames`) and for telling that two ways of writing are
// one person (`personKey`, `authorsKey`).
//
// How a field is read:
//   - It may hold several people: cut at ";", " & " and " and " (as words, any letter case).
//   - Within one of those, commas. A part that is only a suffix ("Jr.", "Sr.", "II", "III", "IV", "PhD", "MD"…)
//     belongs to the name before it. Then:
//       two parts:  "Hickel, Jason" is surname, given names ("Jason Hickel"). If both parts have two words or more
//                   it may instead be two people ("Jason Hickel, Giorgos Kallis": the hub joins an EPUB's creators
//                   with ", "), so both readings are given ("Le Guin, Ursula K." is one person, and found as
//                   "Ursula K. Le Guin" too);
//       more parts: if every part has two words or more, each is a person ("Jason Hickel, Giorgos Kallis, X Y");
//                   otherwise they are surname, given names in pairs ("Hickel, Jason, Kallis, Giorgos"), an odd
//                   last part a name by itself.
//   - A name with no comma ("Jason Hickel") is given names then surname; the surname is the last word with any
//     particles before it ("van", "de", "Le"…: "Ursula K. Le Guin" is "Le Guin, Ursula K."), and a suffix after it
//     stays a suffix ("Martin Luther King Jr." is "King, Martin Luther, Jr."). One word ("Plato") is only itself.
// Extra readings only add ways to find a thing; they never hide one. So where a field is ambiguous, every reading is
// given rather than a guess.

const SUFFIX = /^(jr|sr|ii|iii|iv|v|vi|phd|ph\.d|md|m\.d|esq|dds|obe|cbe|kbe|qc|kc)\.?$/i;
const PARTICLES = new Set(['van', 'von', 'de', 'der', 'den', 'del', 'della', 'delle', 'dei', 'di', 'da', 'das', 'dos', 'du', 'des',
  'la', 'le', 'lo', 'st', 'st.', 'ste', 'ste.', 'bin', 'ibn', 'al', 'el', 'ten', 'ter', 'van der', 'y', 'op', "d'", 'mac']);
export const FIELD_MOST = 400;   // characters of a field read; more is not a name
const NAMES_MOST = 12;           // people read from one field

const space = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const words = (s) => space(s).split(' ').filter(Boolean);
export const isSuffix = (s) => SUFFIX.test(space(s).replace(/,$/, ''));

// One person written "Given Surname [Suffix]": [given, surname, suffix], given '' for one word.
function splitNatural(name) {
  const w = words(name);
  let suffix = '';
  while (w.length > 1 && isSuffix(w[w.length - 1])) suffix = w.pop().replace(/,$/, '') + (suffix ? ' ' + suffix : '');
  if (w.length) w[w.length - 1] = w[w.length - 1].replace(/,$/, '');
  if (w.length < 2) return ['', w.join(' '), suffix];
  let at = w.length - 1;   // where the surname starts: the last word, and the particles before it (never the first word)
  while (at > 1 && PARTICLES.has(w[at - 1].toLowerCase())) at--;
  return [w.slice(0, at).join(' '), w.slice(at).join(' '), suffix];
}

// A person from its parts: { given, surname, suffix, natural: "Given Surname Suffix", inverted: "Surname, Given, Suffix" }.
function person(given, surname, suffix) {
  given = space(given); surname = space(surname); suffix = space(suffix);
  const natural = [given, surname, suffix].filter(Boolean).join(' ');
  const inverted = given ? [surname, given, suffix].filter(Boolean).join(', ') : [surname, suffix].filter(Boolean).join(', ');
  return { given, surname, suffix, natural, inverted };
}
const fromNatural = (s) => person(...splitNatural(s));
const fromInverted = (surname, given, suffix = '') => {
  // "Hickel, Jason Jr." as well as "Hickel, Jason, Jr."
  const g = words(given);
  let suf = suffix;
  while (g.length > 1 && isSuffix(g[g.length - 1])) suf = g.pop() + (suf ? ' ' + suf : '');
  return person(g.join(' '), surname, suf);
};

// The parts between commas of one chunk, each suffix joined to the part before it: [{ text, suffix }].
function commaParts(chunk) {
  const out = [];
  for (const raw of chunk.split(',')) {
    const t = space(raw);
    if (!t) continue;
    if (isSuffix(t) && out.length) { out[out.length - 1].suffix = [out[out.length - 1].suffix, t].filter(Boolean).join(' '); continue; }
    out.push({ text: t, suffix: '' });
  }
  return out;
}

// Each reading of one chunk (a field cut at ";", "&", "and"): a list of readings, each a list of people.
function readingsOf(chunk) {
  const parts = commaParts(chunk);
  if (!parts.length) return [];
  if (parts.length === 1) return [[fromNatural(parts[0].text + (parts[0].suffix ? ' ' + parts[0].suffix : ''))]];
  const many = parts.every((p) => words(p.text).length >= 2);
  const asList = () => parts.map((p) => fromNatural(p.text + (p.suffix ? ' ' + p.suffix : '')));
  const asPairs = () => {
    const out = [];
    for (let i = 0; i < parts.length; i += 2) {
      const a = parts[i], b = parts[i + 1];
      out.push(b ? fromInverted(a.text, b.text, [a.suffix, b.suffix].filter(Boolean).join(' ')) : fromNatural(a.text + (a.suffix ? ' ' + a.suffix : '')));
    }
    return out;
  };
  if (parts.length === 2) return many ? [asPairs(), asList()] : [asPairs()];
  return many ? [asList()] : [asPairs()];
}

// The people a field names, every reading of it, each person once (by `personKey`): [{ natural, inverted, … }].
export function peopleOf(field) {
  const text = space([...String(field ?? '')].slice(0, FIELD_MOST).join(''));
  if (!text) return [];
  const out = [], seen = new Set();
  for (const chunk of text.split(/\s*;\s*|\s+&\s+|\s+and\s+/i)) {
    for (const reading of readingsOf(chunk)) for (const p of reading) {
      const k = keyOf(p);
      if (!k || seen.has(k)) continue;
      seen.add(k); out.push(p);
      if (out.length >= NAMES_MOST) return out;
    }
  }
  return out;
}

// Every way of writing what a field names: the field as written first, then each person as "Given Surname" and as
// "Surname, Given", each once (letter case aside).
export function nameForms(field) {
  const out = [], seen = new Set();
  const add = (s) => { const t = space(s); const k = t.toLowerCase(); if (t && !seen.has(k)) { seen.add(k); out.push(t); } };
  add([...String(field ?? '')].slice(0, FIELD_MOST).join(''));
  for (const p of peopleOf(field)) { add(p.natural); add(p.inverted); }
  return out;
}

// The text a search looks in for a field: every form of it (and each person as "Surname Given"), kept apart so no form runs into the next (a string
// match never spans two). Made once for each field written (a few hundred authors at most): `findableNames` keeps
// what it made, up to CACHE_MOST, then starts again.
const CACHE_MOST = 4000;
let cache = new Map();
export function findableNames(field) {
  const k = String(field ?? '');
  if (!k) return '';
  let v = cache.get(k);
  if (v === undefined) {
    if (cache.size >= CACHE_MOST) cache = new Map();
    // and "Hickel Jason" without its comma, as a catalogue is searched: typed so, it is found as a string too
    const bare = peopleOf(k).filter((p) => p.given).map((p) => [p.surname, p.given, p.suffix].filter(Boolean).join(' '));
    v = [...new Set([...nameForms(k), ...bare])].join(' · ');
    cache.set(k, v);
  }
  return v;
}

// One person, the same however written: given names and surname in small letters, marks on letters taken off,
// "Jason Hickel" and "Hickel, Jason" (and "HICKEL, Jason", "Hickel, Jason, Jr." with "Jason Hickel Jr.") alike.
const plain = (s) => space(String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' '));
function keyOf(p) { return plain([p.given, p.surname, p.suffix].join(' ')); }
export const personKey = (name) => { const [p] = peopleOf(name); return p ? keyOf(p) : ''; };
// A field as a whole, the same however each of its people is written, and in whatever order they are named: for
// putting the books of "Hickel, Jason" and of "Jason Hickel" under one author. Where a field has more than one
// reading, the first is taken (the reading a person would most likely mean).
export function authorsKey(field) {
  const text = space([...String(field ?? '')].slice(0, FIELD_MOST).join(''));
  if (!text) return '';
  const keys = [];
  for (const chunk of text.split(/\s*;\s*|\s+&\s+|\s+and\s+/i)) { const [first] = readingsOf(chunk); for (const p of first || []) keys.push(keyOf(p)); }
  return [...new Set(keys.filter(Boolean))].sort().join(' + ');
}
