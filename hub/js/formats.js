// Songs in two formats (29 November 2026, asked: "for when I have the same songs in different file types - eg AIFF or
// FLAC and mp3, so they're swappable when I want to save space on keeping to device - they show up together where they
// are, and in the dialog to manage whats kept on the device, that option is there to choose the higher or lower storage
// file type"; TODO.md, "Songs in two formats"; REVIEW.md 230). Nothing of the reader is in here: it says which sound
// files are one song, and which of a song's files a device keeps; app.js folds them into one item and swaps the copies.
// Checked in Node (test/formats.mjs).
//
// Two files are one song when they are in different formats and one of these holds, in this order:
//   1. the user said so ("Same song as…"; `said.same`), and never when the user said not ("Not the same song";
//      `said.apart`): the reader keeps both in hub.json's "alike" beside a document's, which reads no sound file;
//   2. their tags agree: the title and the artist (or the album artist) the same once folded, the album and the track
//      number the same where both have them;
//   3. their names agree: the same words once the ending, the artist at the front (rename.js, artistOff) and tails
//      such as "(320)", "[FLAC]" or "24-bit" are dropped, in the same folder or in folders that differ only so
//      ("Album (FLAC)/" and "Album (MP3)/", "FLAC/Album/" and "MP3/Album/").
// For 2 and 3, the lengths (a detail, `seconds`, read from the file's header: meta.js audioLength) must be within
// LENGTH_SLACK seconds where both are known: a live take and the album take share a title. Two files in the one format
// are never one song by 2 or 3 (they are versions or copies, which the hub already folds by their bytes).

import { splitName, artistOff, wordsAt } from './rename.js';

export const FORMATS = {
  flac: { label: 'FLAC', lossless: true }, aiff: { label: 'AIFF', lossless: true }, aif: { label: 'AIFF', lossless: true },
  wav: { label: 'WAV', lossless: true }, mp3: { label: 'MP3' }, m4a: { label: 'M4A' }, aac: { label: 'AAC' },
  ogg: { label: 'Ogg' }, oga: { label: 'Ogg' }, opus: { label: 'Opus' }, weba: { label: 'WebM' },
  alac: { label: 'ALAC', lossless: true },   // never an ending: an .m4a whose details say codec "alac" (meta.js mp4Codec)
};
export const LENGTH_SLACK = 2;   // seconds
export const SONG_MOST = 8;      // files of one song at most (the rest are left on their own)

// A sound file's format, by its ending: { id, label, lossless }, or null for anything else. AIFF and AIF are one
// format: the same song as .aif and .aiff is a copy, not a second format. An .m4a is AAC or ALAC (Apple Lossless) by
// what it holds, not its ending: `codec` is its detail (29 November 2026, asked: "and ALAC, large lossless"); one not
// read yet is taken as AAC, the usual.
export function formatOf(path, codec = '') {
  let e = splitName(String(path ?? '').split('/').pop())[1].toLowerCase();
  if (e === 'm4a' && codec === 'alac') e = 'alac';
  const f = e === 'alac' && codec !== 'alac' ? null : FORMATS[e];
  return f ? { id: e === 'aif' ? 'aiff' : e === 'oga' ? 'ogg' : e, label: f.label, lossless: !!f.lossless } : null;
}

// Words that say a file's format or quality, not what it is: dropped from a name's end, from brackets anywhere, and from
// a folder's name ("Album (FLAC)" is "Album"; a folder "MP3" is no folder).
const TAIL = new Set(['flac', 'mp3', 'aiff', 'aif', 'wav', 'wave', 'alac', 'aac', 'm4a', 'ogg', 'opus', 'lossless', 'lossy', 'hires', 'hi', 'res', 'hq', 'cd', 'web', 'vinyl', 'rip', 'cbr', 'vbr', 'v0', 'v2', 'kbps', 'khz', 'bit', 'mono', 'stereo', 'remaster', 'remastered']);
const BITRATES = new Set(['96', '112', '128', '160', '192', '224', '256', '320']);
const tailWord = (w) => TAIL.has(w) || BITRATES.has(w) || /^(96|112|128|160|192|224|256|320)(k|kbps)$/.test(w) || /^\d{2}(bit|b)$/.test(w) || /^\d{2,3}(\.\d)?khz$/.test(w);
const UNIT = /^(bit|b|khz|kbps|k)$/;
// The words of a name or a folder's name that say what it is: brackets that hold only tails (and numbers) taken out,
// then tails at its end, a number before a unit going with it. "05 Blue (320 kbps) [FLAC]" → ["05", "blue"];
// "Blue 24-bit" → ["blue"]; "Blue 2" stays "blue 2".
export function nameWords(text) {
  const s = String(text ?? '').replace(/[([{]([^)\]}]*)[)\]}]/g, (all, inner) => (wordsAt(inner).every((w) => tailWord(w.text) || /^\d+$/.test(w.text)) ? ' ' : all));
  const w = wordsAt(s).map((x) => x.text);
  while (w.length > 1 && tailWord(w[w.length - 1])) {
    const last = w.pop();
    if (UNIT.test(last) && w.length > 1 && /^\d+$/.test(w[w.length - 1])) w.pop();
  }
  if (w.length === 1 && tailWord(w[0])) return [];   // a folder called "FLAC" or "MP3 320": no name of its own
  return w;
}
// The key of a file's name for matching: its folder's words (each folder's name without its tails, a folder of tails
// alone left out) and its own words, the artist taken off its front first.
export function nameKey(path, artists = []) {
  const parts = String(path ?? '').split('/'), file = parts.pop();
  const own = artistOff(file, artists) || file;
  const words = nameWords(splitName(own)[0]);
  if (!words.length) return '';
  const folders = parts.map((p) => nameWords(p).join(' ')).filter(Boolean);
  return folders.join('/') + '\u0000' + words.join(' ');
}
const fold = (s) => wordsAt(s).map((w) => w.text).join(' ');
// The key of a file's tags for matching, or '' without a title and an artist.
export function tagKey(d = {}) {
  const title = fold(d.title || ''), artist = fold(d.albumArtist || d.artist || '');
  return title && artist ? title + '\u0000' + artist : '';
}
const num = (v) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : null);
// Whether two files' tags agree beyond the title and the artist: the album and the track where both have them.
function tagsAgree(a, b) {
  if (a.album && b.album && fold(a.album) !== fold(b.album)) return false;
  const ta = num(a.track), tb = num(b.track);
  if (ta && tb && ta !== tb) return false;
  const da = num(a.disc), db = num(b.disc);
  return !(da && db && da !== db);
}
const lengthsAgree = (a, b) => { const x = num(a.seconds), y = num(b.seconds); return x == null || y == null || Math.abs(x - y) <= LENGTH_SLACK; };

// The songs. `items`: [{ path, size, codec }] (`codec` an .m4a's detail, else from `detailsFor`; sound files, already left out what is locked or another program's); `detailsFor
// (item)`: its details ({ title, artist, albumArtist, album, track, disc, seconds }); `said`: { same: [[path]], apart:
// [[a, b]] } (the user's, from hub.json's "alike": only lists of sound files count here).
// → [{ items (the larger first), by: 'said' | 'tags' | 'name' }], each two or more files of one song, in the order of
// the first file of each in `items`.
export function songSets(items, { detailsFor = () => ({}), said = {} } = {}) {
  const list = [], at = new Map();
  for (const it of items || []) {
    if (!it?.path || at.has(it.path) || !formatOf(it.path)) continue;
    at.set(it.path, list.length);
    const d = detailsFor(it) || {};
    list.push({ it, d, f: formatOf(it.path, it.codec || d.codec).id });
  }
  const parent = list.map((_, i) => i), by = list.map(() => '');
  const find = (i) => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
  const members = new Map(list.map((_, i) => [i, [i]]));
  const apart = new Set();
  for (const pair of said.apart || []) if (Array.isArray(pair)) for (const a of pair) for (const b of pair) if (a !== b && at.has(a) && at.has(b)) apart.add(at.get(a) + ' ' + at.get(b));
  const join = (i, j, how, check) => {
    let a = find(i), b = find(j);
    if (a === b) return false;
    const ma = members.get(a), mb = members.get(b);
    if (ma.length + mb.length > SONG_MOST) return false;
    for (const x of ma) for (const y of mb) {
      if (apart.has(x + ' ' + y)) return false;
      if (check && (list[x].f === list[y].f || !lengthsAgree(list[x].d, list[y].d))) return false;
    }
    if (a > b) [a, b] = [b, a];
    parent[b] = a;
    members.set(a, [...ma, ...mb]);
    members.delete(b);
    by[a] = by[a] === 'said' || how === 'said' ? 'said' : by[a] === 'tags' || by[b] === 'tags' || how === 'tags' ? 'tags' : how;
    return true;
  };
  for (const same of said.same || []) {
    if (!Array.isArray(same)) continue;
    const here = same.filter((p) => at.has(p)).map((p) => at.get(p));
    if (here.length < 2 || here.length !== same.length) continue;   // a list of documents, or with a file gone: not a song's
    for (let k = 1; k < here.length; k++) join(here[0], here[k], 'said', false);
  }
  const groups = (keyOf) => { const g = new Map(); list.forEach((x, i) => { const k = keyOf(x); if (k) (g.get(k) || g.set(k, []).get(k)).push(i); }); return g.values(); };
  for (const g of groups((x) => tagKey(x.d))) for (let k = 0; k < g.length; k++) for (let m = k + 1; m < g.length; m++) if (tagsAgree(list[g[k]].d, list[g[m]].d)) join(g[k], g[m], 'tags', true);
  for (const g of groups((x) => nameKey(x.it.path, [x.d.artist, x.d.albumArtist]))) for (let k = 0; k < g.length; k++) for (let m = k + 1; m < g.length; m++) {
    // Names agree, but tags that both have and that differ say otherwise.
    const a = list[g[k]].d, b = list[g[m]].d;
    if (tagKey(a) && tagKey(b) && tagKey(a) !== tagKey(b)) continue;
    join(g[k], g[m], 'name', true);
  }
  const out = [];
  for (const [root, m] of [...members.entries()].sort((x, y) => x[0] - y[0])) {
    if (m.length < 2) continue;
    const its = m.map((i) => list[i].it).sort((a, b) => (Number(b.size) || 0) - (Number(a.size) || 0) || (a.path < b.path ? -1 : 1));
    out.push({ items: its, by: by[root] || 'name' });
  }
  return out;
}

// A song's key on a device: its files' paths, sorted, the first of them (stable while that file is there).
export const songKey = (set) => [...set.items.map((it) => it.path)].sort()[0];
// Which file of a song a device keeps: `want` 'larger' or 'smaller' (the device's choice), `pick` the path chosen for
// this song by hand, if it is still one of its files. The formats are two tiers (29 November 2026, asked: "m4a is one
// too, comparable to mp3, smaller size. wav is larger tier"): the larger, lossless (FLAC, AIFF, WAV), and the smaller,
// the rest (MP3, M4A, AAC, Ogg, Opus, WebM); ALAC, an .m4a by its codec (an item's `codec`), is the larger. The tier asked for comes first, whatever sizes are known or not, so a WAV
// whose size is known never beats an M4A not measured yet for "smaller"; within the tier the size decides, a size not
// known after every known one; a song with nothing in that tier takes the other's nearest (its smallest lossless for
// "smaller").
export const tierOf = (path, codec = '') => (formatOf(path, codec)?.lossless ? 'larger' : 'smaller');
export function keepOf(set, want = 'larger', pick = '') {
  const its = set.items;
  if (pick && its.some((it) => it.path === pick)) return pick;
  const small = want === 'smaller';
  const known = (it) => it.size != null && it.size !== '' && Number.isFinite(Number(it.size));
  const rank = (it) => [tierOf(it.path, it.codec) === (small ? 'smaller' : 'larger') ? 0 : 1, known(it) ? 0 : 1, known(it) ? (small ? 1 : -1) * Number(it.size) : 0];
  const sorted = [...its].sort((a, b) => { const x = rank(a), y = rank(b); return x[0] - y[0] || x[1] - y[1] || x[2] - y[2] || (a.path < b.path ? -1 : 1); });
  return sorted[0].path;
}
// The formats of a song as words: "FLAC · MP3", the larger first.
export const formatsSaid = (set) => [...new Set(set.items.map((it) => formatOf(it.path, it.codec)?.label).filter(Boolean))].join(' · ');
// What a swap to `to` does to the room on the device: the bytes freed (less than 0 when it takes more).
export const swapFrees = (set, from, to) => (Number(set.items.find((it) => it.path === from)?.size) || 0) - (Number(set.items.find((it) => it.path === to)?.size) || 0);
