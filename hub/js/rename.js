// Names by pattern (22 November 2026, asked: "pattern matching for file names and changing all with that file name, like
// naming a format like 123456 (6 digit code) --- -- [publisher] - [year] [title] --- -- [site dl from]-rhfhdjdcode
// [author], can choose a different reformat with those same variables"; TODO.md, "Organize: the migration dialog"),
// with nothing of the reader in it. Tested in Node (test/rename.mjs).
//
// A pattern describes a file's name as it is, with the parts that vary named in braces:
//   {title}        any text (as little as lets the rest of the name match)
//   {code:######}  digits, exactly as many as there are #      {n:#+}  one or more digits
//   {*}            any text, not kept (a site's junk code)
// Everything else is the name's own text, matched as it is but for letter case, and a run of spaces in the pattern
// matches any run of spaces or underscores. The pattern is matched against the whole name without its ending (".pdf").
//   {code:######} --- -- [{publisher}] - [{year:####}] {title} --- -- [{site}]-{*} [{author}]
//
// A new name is made from the same parts by a template:
//   {author} - {title} ({year})          the ending is kept by itself unless the template says {ext}
//   {title:upper} / {title:lower} / {title:title}   the part in capitals, small letters, or each word capitalised
// Also there: {name} (the old name without its ending), {ext} (the ending, no dot), {folder} (the name of the folder
// the file is in) and {path} (every folder it is in, " - " between them: "Books - Computing"). A part with nothing in
// it leaves no empty brackets or dangling dashes behind. And, asked the same day ("append the folder name (last slug or
// whole path) to the end of the new in hub filename"), the folder or the whole path can be put at the end of every
// new name, before its ending, by `tail` ('folder' or 'path': format's `tail`, tailOf).
//
// The name made is the name the hub shows for the file (its "name" detail): the file on the disk keeps its own, so
// nothing that names it by its path (notes, tags, kept copies) is touched.

export const PATTERN_MOST = 300, FIELDS_MOST = 12, NAME_MOST = 200;
// A name is kept as a detail of at most 300 bytes of UTF-8 (meta.js FIELD_MOST, the server's META_FIELD_MOST): a
// longer one was cut there, its ending with it, or refused by the hub. So a name is cut to that too, here, its ending
// kept (the review of pull request 85; REVIEW.md 166).
export const NAME_BYTES = 300;
// Small letters with every character where it was ("İ", whose small letter is two characters, made "i"): the parts
// are cut out of the name by where they were found in this.
const lowKeep = (x) => String(x).replace(/\u0130/g, 'i').toLowerCase();
const bytesOf = (x) => new TextEncoder().encode(x).length;
const NAME = /^[A-Za-z][A-Za-z0-9_]{0,23}$/;
const BUILT_IN = new Set(['name', 'ext', 'folder', 'path']);

// A file name split into its stem and its ending ("a.b.pdf" → ["a.b", "pdf"]); an ending is 1 to 8 letters or digits.
export function splitName(file) {
  const base = String(file ?? '').split('/').pop();
  const m = /^(.+)\.([A-Za-z0-9]{1,8})$/.exec(base);
  return m ? [m[1], m[2]] : [base, ''];
}

// The pattern read into its pieces: { tokens, names, error }. An error says what is wrong in words; `tokens` is then
// null. Matching is done by `partsOf` with a table of what was tried (never a regular expression with many open parts,
// which can take minutes on a long name that does not match): at most pieces × length² steps, a few million at worst.
export function compile(pattern) {
  const p = String(pattern ?? '');
  if (!p.trim()) return { tokens: null, names: [], error: 'Write how the names go, with the parts in braces: {title}.' };
  if (p.length > PATTERN_MOST) return { tokens: null, names: [], error: `A pattern of at most ${PATTERN_MOST} characters.` };
  const names = [], tokens = [];
  let i = 0, fields = 0;
  const fail = (error) => ({ tokens: null, names, error });
  while (i < p.length) {
    const open = p.indexOf('{', i);
    const lit = p.slice(i, open < 0 ? p.length : open);
    if (lit.includes('}')) return fail('A “}” with no “{” before it.');
    if (lit) tokens.push({ kind: 'lit', text: lowKeep(lit) });
    if (open < 0) break;
    const close = p.indexOf('}', open);
    if (close < 0) return fail('A “{” that is not closed.');
    const body = p.slice(open + 1, close).trim();
    if (++fields > FIELDS_MOST) return fail(`At most ${FIELDS_MOST} parts in braces.`);
    if (body === '*') tokens.push({ kind: 'skip' });
    else {
      const [name, kind = ''] = body.split(':').map((x) => x.trim());
      if (!NAME.test(name)) return fail(`“{${body}}”: a part's name is letters, digits and _, starting with a letter.`);
      if (BUILT_IN.has(name.toLowerCase())) return fail(`“{${name}}” is the hub's own (the old name, its ending, its folder or its path): call the part something else.`);
      if (names.some((x) => x.toLowerCase() === name.toLowerCase())) return fail(`“{${name}}” is named twice.`);
      if (!kind) tokens.push({ kind: 'text', name });
      else if (/^#+$/.test(kind)) tokens.push({ kind: 'digits', n: kind.length, name });
      else if (kind === '#+') tokens.push({ kind: 'digits', n: 0, name });
      else return fail(`“{${body}}”: after the colon, # for each digit (####) or #+ for any number of them.`);
      names.push(name);
    }
    i = close + 1;
  }
  return { tokens, names, error: '' };
}

const SPACE = /[\s_]/;
// Where a piece of the pattern's own text ends when laid at `at` in `s` (lower case already), or -1: its letters as
// they are, a run of spaces in it taking one or more spaces or underscores.
function litEnd(text, s, at) {
  let i = at;
  for (let j = 0; j < text.length;) {
    if (/\s/.test(text[j])) {
      while (j < text.length && /\s/.test(text[j])) j++;
      if (i >= s.length || !SPACE.test(s[i])) return -1;
      while (i < s.length && SPACE.test(s[i])) i++;
      continue;
    }
    if (s[i] !== text[j]) return -1;
    i++; j++;
  }
  return i;
}
const isDigit = (c) => c >= '0' && c <= '9';
// The parts of one file name, or null when it does not match: { name: the old stem, ext, …each named part, trimmed }.
export function partsOf(compiled, file) {
  if (!compiled?.tokens) return null;
  const [stem, ext] = splitName(file), raw = stem.trim(), s = lowKeep(raw), T = compiled.tokens, tried = new Set(), got = [];
  // Whether the pieces from `k` on can take s from `at` to its end; what each named part took is put in `got`.
  const go = (k, at) => {
    if (k === T.length) return at === s.length;
    const key = k * (s.length + 1) + at;
    if (tried.has(key)) return false;
    const t = T[k];
    if (t.kind === 'lit') { const e = litEnd(t.text, s, at); if (e >= 0 && go(k + 1, e)) return true; }
    else if (t.kind === 'digits') {
      let e = at;
      while (e < s.length && isDigit(s[e])) e++;
      const ends = t.n ? (e - at >= t.n ? [at + t.n] : []) : Array.from({ length: e - at }, (_, x) => e - x);
      for (const end of ends) { if (t.n && end < s.length && isDigit(s[end])) continue; got[k] = [at, end]; if (go(k + 1, end)) return true; }
    } else {
      for (let end = at + (t.kind === 'text' ? 1 : 0); end <= s.length; end++) { got[k] = [at, end]; if (go(k + 1, end)) return true; }
    }
    tried.add(key);
    return false;
  };
  if (!go(0, 0)) return null;
  const out = { name: stem, ext };
  T.forEach((t, k) => { if (t.name) out[t.name] = raw.slice(got[k][0], got[k][1]).replace(/[\s_]+/g, ' ').trim(); });
  return out;
}

// Each word capitalised: after a space, a dash, a bracket, a quote or a slash; after a straight apostrophe only where it
// opens a quotation ("'Tis", not "Hitchhiker'S").
const caps = (s) => s.toLowerCase().replace(/(^|[\s\-–—(\[{"“‘/]|(?<![\p{L}\p{N}])')(\p{L})/gu, (_, a, b) => a + b.toUpperCase());
// Which names a template asks for, and whether it can be read: { names, error }.
export function templateNames(template) {
  const t = String(template ?? ''), names = [];
  if (!t.trim()) return { names, error: 'Write the new name, with the parts in braces: {author} - {title}.' };
  if (t.length > PATTERN_MOST) return { names, error: `A new name of at most ${PATTERN_MOST} characters.` };
  for (const m of t.matchAll(/\{([^{}]*)\}/g)) {
    const [name, how = ''] = m[1].split(':').map((x) => x.trim());
    if (!NAME.test(name)) return { names, error: `“{${m[1]}}”: a part's name is letters, digits and _.` };
    if (how && !['upper', 'lower', 'title'].includes(how.toLowerCase())) return { names, error: `“{${m[1]}}”: after the colon, upper, lower or title.` };
    names.push(name);
  }
  if (/[{}]/.test(t.replace(/\{[^{}]*\}/g, ''))) return { names, error: 'A brace that is not closed.' };
  return { names, error: '' };
}
// A name with nothing a name may not have: no slash, no control character, at most NAME_MOST characters and NAME_BYTES
// bytes (its ending kept: the rest is cut, a whole character at a time).
export function cleanName(s, ext = '') {
  let t = String(s ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/[/\\]/g, '-').replace(/\s+/g, ' ').trim();
  const tail = ext ? '.' + ext : '';
  if (tail && t.toLowerCase().endsWith(tail.toLowerCase())) t = t.slice(0, -tail.length).trim();
  const cs = [...t].slice(0, Math.max(1, NAME_MOST - tail.length)), room = NAME_BYTES - bytesOf(tail);
  let used = bytesOf(cs.join(''));
  while (cs.length > 1 && used > room) used -= bytesOf(cs.pop());
  t = cs.join('').trim();
  return t ? t + tail : '';
}
// The new name for a file's parts. Unknown parts are empty; then what an empty part leaves behind goes: brackets with
// nothing else in them, a separator doubled by it ("Smith - {year} - Title" with no year → "Smith - Title"), and one left
// at either end. Only there: a part's own text and the template's own (its "--- --", "select()", ".NET") are never
// rewritten (the review of pull request 85; REVIEW.md 166). The ending is put back unless the template placed {ext}
// itself; `tail` (the folder's or the path's name, withTail) goes after the rest, before the ending.
const GONE = '\u0001';   // where an empty part was, while what it left is tidied
const SEP = '[-–—|·,;]';
export function format(template, parts, tail = '') {
  const t = String(template ?? '');
  const lookup = new Map(Object.entries(parts || {}).map(([k, v]) => [k.toLowerCase(), String(v ?? '').replace(/\u0001/g, '')]));
  let out = t.replace(/\{([^{}]*)\}/g, (_, body) => {
    const [name, how = ''] = body.split(':').map((x) => x.trim());
    const v = lookup.get(name.toLowerCase()) ?? '';
    const h = how.toLowerCase();
    return !v.trim() ? GONE : h === 'upper' ? v.toUpperCase() : h === 'lower' ? v.toLowerCase() : h === 'title' ? caps(v) : v;
  });
  for (let n = 0; n < 4; n++) {
    const before = out;
    out = out.replace(/\u0001(?:\s*\u0001)+/g, GONE)                                               // empty parts side by side: one
      .replace(/\(\s*\u0001\s*\)|\[\s*\u0001\s*\]|\{\s*\u0001\s*\}|“\s*\u0001\s*”|"\s*\u0001\s*"|'\s*\u0001\s*'/g, GONE)   // brackets round nothing
      .replace(new RegExp(`(${SEP}(?:[\\s]*${SEP})*)\\s*\u0001\\s*${SEP}(?:\\s*${SEP})*`, 'g'), '$1 ')   // a separator doubled by it: the first kept
      .replace(new RegExp(`^\\s*\u0001\\s*(?:${SEP}|[:._])*\\s*|\\s*(?:${SEP}|[:_])*\\s*\u0001\\s*$`, 'g'), '');   // and at either end
    if (out === before) break;
  }
  out = out.replace(/\s*\u0001\s*/g, ' ').trim();
  const ext = parts?.ext || '', own = /\{\s*ext\s*(:[^}]*)?\}/i.test(t);
  out = own ? cleanName(out) : cleanName(out, ext);
  return tail ? withTailOf(out, own ? '' : ext, tail) : out;
}
// A name with `name` put at its end, before its ending (the file's, or one the template wrote itself: ".pdf").
function withTailOf(made, ext, name) {
  const v = String(name ?? '').trim();
  if (!v) return made;
  const end = ext && made.toLowerCase().endsWith('.' + ext.toLowerCase()) ? '.' + ext : (/\.[A-Za-z0-9]{1,8}$/.exec(made)?.[0] || '');
  const stem = end ? made.slice(0, -end.length) : made;
  return cleanName(`${stem} - ${v}`, end.slice(1));
}

// Where a file is, as parts of every name: { folder: the folder it is in, path: every folder it is in, " - " between
// them }, both '' at the top. `nameOf(folderPath)` names a folder (the reader's name for it), else its own.
export function placeOf(path, nameOf = (f) => f.split('/').pop()) {
  const dirs = String(path ?? '').split('/').slice(0, -1);
  const names = dirs.map((_, i) => nameOf(dirs.slice(0, i + 1).join('/')) || dirs[i]);
  return { folder: names[names.length - 1] || '', path: names.join(' - ') };
}
// The template with the folder ('folder') or the whole path ('path') put at its end, before ".{ext}" where it ends so.
// What a name is given is made by `format` with the folder's or the path's name as its `tail` (tailOf), which also puts
// it before an ending the template writes itself ("{title}.pdf"): this is the template as it reads, to show it.
export const TAILS = ['', 'folder', 'path'];
export const tailOf = (parts, tail) => (tail === 'folder' ? parts?.folder || '' : tail === 'path' ? parts?.path || '' : '');
export function withTail(template, tail) {
  const t = String(template ?? '');
  if (tail !== 'folder' && tail !== 'path') return t;
  const add = ` - {${tail}}`, m = /\.\{\s*ext\s*(:[^}]*)?\}\s*$/i.exec(t);
  return m ? t.slice(0, m.index) + add + t.slice(m.index) : t + add;
}
// The plan for many files: for each that matches, its parts and its new name. `files`: [{ path, name? }] (`name` the
// file's own name, else the path's last part; `place`, its { folder, path }, else placeOf its path). `tail`: the folder
// or the path put at the end of each (withTail). → { renamed: [{ path, from, to, parts }], same: n (the name would
// not change), missed: [paths], clashes: [[paths]] (two or more given one name in one folder), error }.
export function plan(files, pattern, template, { tail = '' } = {}) {
  const c = compile(pattern), t = templateNames(template);
  const out = { renamed: [], same: 0, missed: [], clashes: [], error: c.error || t.error };
  if (out.error) return out;
  const unknown = t.names.filter((n) => !BUILT_IN.has(n.toLowerCase()) && !c.names.some((x) => x.toLowerCase() === n.toLowerCase()));
  if (unknown.length) { out.error = `${unknown.map((n) => `{${n}}`).join(', ')} ${unknown.length === 1 ? 'is' : 'are'} not in the pattern.`; return out; }
  const byName = new Map();
  for (const f of files) {
    const from = f.name || String(f.path).split('/').pop(), parts = partsOf(c, from);
    if (!parts) { out.missed.push(f.path); continue; }
    Object.assign(parts, f.place || placeOf(f.path));
    const to = format(template, parts, tailOf(parts, tail));
    if (!to || to === from) { out.same++; continue; }
    out.renamed.push({ path: f.path, from, to, parts });
    const key = String(f.path).slice(0, Math.max(0, String(f.path).lastIndexOf('/') + 1)) + to.toLowerCase();
    (byName.get(key) || byName.set(key, []).get(key)).push(f.path);
  }
  out.clashes = [...byName.values()].filter((l) => l.length > 1);
  return out;
}

// What of the parts can be a file's details, by the details' own names (an author is the details' "artist", which
// the reader calls Author for what is not sound): { title, artist, albumArtist, album, year, track, disc, genre }.
const AS_DETAIL = { title: 'title', author: 'artist', artist: 'artist', albumartist: 'albumArtist', album: 'album', year: 'year', track: 'track', disc: 'disc', genre: 'genre' };
export function detailsFrom(parts) {
  const out = {};
  for (const [k, v] of Object.entries(parts || {})) {
    const f = AS_DETAIL[k.toLowerCase()];
    if (f && String(v).trim()) out[f] = String(v).trim();
  }
  return out;
}
export const DETAIL_PARTS = Object.keys(AS_DETAIL);

// ---- the artist taken off the front of a track's name (29 November 2026, asked: "can it match the metadata artist to
// the beginning of filenames and remove it if it detects it? The artist metadata may be Childish Gambino but the
// filename is like Childish_Gambino_Black_Faces_ROYALTY, and I just want to change it to Black_Faces_ROYALTY
// automatically"). As everything here, the name made is the hub's name for the file, never the file's on the disk.
//
// The words of a text, each with where it starts and ends in it: a word is a run of letters and digits once accents are
// taken off and small letters made ("Beyoncé" is "beyonce"); anything else (spaces, underscores, dashes, dots, "&")
// is between words. Places are in the text as given, so a cut is made in it as it is.
export function wordsAt(text) {
  const s = String(text ?? ''), out = [];
  let cur = null, i = 0;
  for (const ch of s) {
    const f = ch.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
    if (f && /^[\p{L}\p{N}]+$/u.test(f)) {
      if (!cur) cur = { text: '', start: i, end: i };
      cur.text += f;
      cur.end = i + ch.length;
    } else if (cur) { out.push(cur); cur = null; }
    i += ch.length;
  }
  if (cur) out.push(cur);
  return out;
}
// The ways an artist's name may be written at a name's front, each as its words: as it is, with "&" or "+" as "and"
// and without it, with a leading "The" or without it, and all its words run together ("AC/DC" as "ACDC").
export function artistForms(artist) {
  const a = String(artist ?? '').trim();
  if (!a) return [];
  const forms = [], add = (w) => { if (w.length && !forms.some((f) => f.join(' ') === w.join(' '))) forms.push(w); };
  for (const text of [a, a.replace(/\s*[&+]\s*/g, ' and ')]) {
    const w = wordsAt(text).map((x) => x.text);
    add(w);
    if (w[0] === 'the' && w.length > 1) add(w.slice(1));
    else if (w.length) add(['the', ...w]);   // "The Beatles - Help" for an artist written "Beatles"
    if (w.length > 1) add([w.join('')]);
  }
  return forms;
}
// What follows an artist at a name's front and goes with it: spaces, underscores, dashes of any length, dots, colons,
// a bar, a tilde.
const AFTER_ARTIST = /^[\s_.:|~\-‐-―]+/u;
// The name with the artist taken off its front, or '' when it does not start with one of them (`artists`: the track's
// artist and album artist, as its details say). A track number before the artist stays ("01 - Artist - Song" →
// "01 - Song"); the ending stays; the rest of the name is kept as it was, underscores and all. The artist must be
// followed by something that is not a letter or a digit, so "Prince" is never taken off "Princess"; and a name that is
// only the artist is left as it is (nothing would be left of it).
export function artistOff(file, artists) {
  const [stem, ext] = splitName(file);
  const words = wordsAt(stem);
  if (words.length < 2) return '';
  const lists = [...new Set((Array.isArray(artists) ? artists : [artists]).map((x) => String(x ?? '').trim()).filter(Boolean))].flatMap(artistForms)
    .sort((x, y) => y.length - x.length);   // the longest first: "Simon and Garfunkel" before "Simon"
  // Where the artist may begin: the first word, or the second when the first is a track number (1 to 3 digits).
  const starts = [0];
  if (/^\d{1,3}$/.test(words[0].text)) starts.push(1);
  for (const at of starts) {
    for (const w of lists) {
      if (at === 1 && /^\d/.test(w[0])) continue;
      if (words.length <= at + w.length) continue;   // nothing would be left after it
      if (!w.every((x, i) => words[at + i].text === x)) continue;
      const end = words[at + w.length - 1].end;
      const rest = stem.slice(end).replace(AFTER_ARTIST, '');
      if (!rest || rest === stem.slice(end)) continue;   // the artist runs into what follows: not its own words
      if (!wordsAt(rest).length) continue;
      const before = at ? stem.slice(0, words[at].start) : '';
      const out = before + rest + (ext ? '.' + ext : '');
      return out === file ? '' : out;
    }
  }
  return '';
}
