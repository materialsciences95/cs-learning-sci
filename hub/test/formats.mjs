// Songs in two formats (hub/js/formats.js) in Node: which sound files are one song (what the user said, the tags, the
// names), what is never paired, and which of a song's files a device keeps.
//   node test/formats.mjs
import { tierOf, formatOf, nameWords, nameKey, tagKey, songSets, keepOf, songKey, formatsSaid, swapFrees, SONG_MOST } from '../js/formats.js';
let n = 0, bad = 0;
const check = (ok, what) => { n++; if (!ok) { bad++; console.log('FAIL  ' + what); } };
const paths = (sets) => sets.map((s) => s.items.map((it) => it.path));
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

check(formatOf('a/b.FLAC').label === 'FLAC' && formatOf('b.flac').lossless && !formatOf('b.mp3').lossless && formatOf('b.aif').id === formatOf('b.aiff').id && formatOf('b.pdf') === null, 'formats by ending; AIF and AIFF one format');
check(eq(nameWords('05 Blue (320 kbps) [FLAC]'), ['05', 'blue']) && eq(nameWords('Blue 24-bit'), ['blue']) && eq(nameWords('Blue 2'), ['blue', '2']) && eq(nameWords('Song (Live)'), ['song', 'live']) && eq(nameWords('FLAC'), []), 'tails that say a format or a quality dropped; a track\'s own words kept');
check(nameKey('Music/Album (FLAC)/05 Blue.flac') === nameKey('Music/MP3/Album/05 Blue.mp3') && nameKey('A/05 Blue.flac') !== nameKey('B/05 Blue.mp3'), 'folders that differ only by a format are one place; others are not');
check(nameKey('x/Childish_Gambino_Black_Faces_ROYALTY.flac', ['Childish Gambino']) === nameKey('x/Black Faces ROYALTY.mp3', ['Childish Gambino']), 'the artist at the front of a name is no part of it');
check(tagKey({ title: 'Blue', artist: 'Joni Mitchell' }) === tagKey({ title: 'blue', albumArtist: 'JONI MITCHELL' }) && tagKey({ title: 'Blue' }) === '', 'tags: the title and the artist, folded; nothing without both');

const T = (path, size, d = {}) => ({ path, size, d, ...(d.codec ? { codec: d.codec } : {}) });   // the codec on the item, as app.js's songIndex puts it
const run = (list, said) => songSets(list, { detailsFor: (it) => it.d, said });
// By the tags, wherever the files are.
let s = run([T('FLAC/a.flac', 30e6, { title: 'Blue', artist: 'Joni Mitchell', album: 'Blue', track: 5, seconds: 182 }), T('phone/blue (320).mp3', 7e6, { title: 'Blue', artist: 'Joni Mitchell', track: 5, seconds: 181 })]);
check(eq(paths(s), [['FLAC/a.flac', 'phone/blue (320).mp3']]) && s[0].by === 'tags', 'one song by its tags, the larger first');
check(run([T('a.flac', 1, { title: 'Blue', artist: 'J', seconds: 182 }), T('b.mp3', 1, { title: 'Blue', artist: 'J', seconds: 240 })]).length === 0, 'not when the lengths are more than 2 s apart (a live take)');
check(run([T('a.flac', 1, { title: 'Blue', artist: 'J', track: 5 }), T('b.mp3', 1, { title: 'Blue', artist: 'J', track: 6 })]).length === 0 && run([T('a.flac', 1, { title: 'Blue', artist: 'J', album: 'Blue' }), T('b.mp3', 1, { title: 'Blue', artist: 'J', album: 'Hits' })]).length === 0, 'not when the track or the album differs');
check(run([T('a.mp3', 1, { title: 'Blue', artist: 'J' }), T('b.mp3', 2, { title: 'Blue', artist: 'J' })]).length === 0, 'never two files in the one format');
// By the names.
s = run([T('Album (FLAC)/05 Blue.flac', 30), T('Album (MP3)/05 Blue.mp3', 7), T('Album (MP3)/06 Green.mp3', 7)]);
check(eq(paths(s), [['Album (FLAC)/05 Blue.flac', 'Album (MP3)/05 Blue.mp3']]) && s[0].by === 'name', 'one song by its name, in folders that differ only by a format');
check(run([T('x/Blue.flac', 30, { title: 'Blue', artist: 'A' }), T('x/Blue.mp3', 7, { title: 'Blue', artist: 'B' })]).length === 0, 'names alike, tags that differ: two songs');
check(run([T('x/Blue.flac', 30, { seconds: 100 }), T('x/Blue.mp3', 7, { seconds: 300 })]).length === 0, 'names alike, lengths apart: two songs');
// Three formats; a file in the same format as one already in the song is left on its own.
s = run([T('x/Blue.flac', 30), T('x/Blue.mp3', 7), T('x/Blue.aiff', 50), T('x/Blue (320).mp3', 8)]);
check(eq(paths(s), [['x/Blue.aiff', 'x/Blue.flac', 'x/Blue.mp3']]), `three formats one song, a second MP3 left out (${JSON.stringify(paths(s))})`);
// What the user said.
s = run([T('a/one.flac', 30), T('b/two.mp3', 7)], { same: [['a/one.flac', 'b/two.mp3']] });
check(eq(paths(s), [['a/one.flac', 'b/two.mp3']]) && s[0].by === 'said', '"same song" joins any two');
check(run([T('x/Blue.flac', 30), T('x/Blue.mp3', 7)], { apart: [['x/Blue.flac', 'x/Blue.mp3']] }).length === 0, '"not the same song" keeps them apart, whatever the names say');
check(run([T('a/one.flac', 30), T('b/two.mp3', 7)], { same: [['a/one.flac', 'b/two.mp3', 'c/gone.mp3']] }).length === 0 && run([T('a/one.flac', 30)], { same: [['a/one.flac', 'notes.md']] }).length === 0, 'a list with a file not here (or a document\'s) says nothing of songs');
check(run([T('x/Blue.mp3', 1), T('x/Blue.pdf', 1)]).length === 0, 'only sound files');
const many = Array.from({ length: 12 }, (_, i) => T(`d${i}/Blue.${['flac', 'mp3', 'aiff', 'wav', 'm4a', 'ogg', 'opus', 'aac', 'weba', 'flac', 'mp3', 'wav'][i]}`, i, { title: 'Blue', artist: 'J' }));
check(run(many).every((x) => x.items.length <= SONG_MOST), 'at most SONG_MOST files to a song');
// Keeping one.
const set = { items: [{ path: 'b.flac', size: 30 }, { path: 'a.mp3', size: 7 }] };
check(keepOf(set, 'larger') === 'b.flac' && keepOf(set, 'smaller') === 'a.mp3' && keepOf(set, 'smaller', 'b.flac') === 'b.flac' && keepOf(set, 'larger', 'gone.mp3') === 'b.flac', 'which is kept: the device\'s choice, a song\'s own over it, one gone ignored');
check(keepOf({ items: [{ path: 'a.mp3' }, { path: 'b.flac' }] }, 'smaller') === 'a.mp3' && keepOf({ items: [{ path: 'a.mp3' }, { path: 'b.flac' }] }, 'larger') === 'b.flac', 'sizes not known: a lossless file counts as the larger');
check(songKey(set) === 'a.mp3' && formatsSaid(set) === 'FLAC · MP3' && swapFrees(set, 'b.flac', 'a.mp3') === 23 && swapFrees(set, 'a.mp3', 'b.flac') === -23, 'its key, its formats in words, the room a swap frees');

// The two tiers, every pairing (29 November 2026, asked: AIFF too; M4A with MP3, smaller; WAV with FLAC and AIFF, larger).
check(['flac', 'aiff', 'aif', 'wav'].every((e) => tierOf('x.' + e) === 'larger') && ['mp3', 'm4a', 'aac', 'ogg', 'opus', 'weba'].every((e) => tierOf('x.' + e) === 'smaller'), 'FLAC, AIFF and WAV the larger tier; MP3, M4A and the rest the smaller');
const big = ['flac', 'aiff', 'wav'], lil = ['mp3', 'm4a', 'aac', 'ogg', 'opus'];
let pairs = true, picks = true;
for (const a of big) for (const b of lil) {
  const two = run([T(`x/Blue.${a}`, 40, { seconds: 100 }), T(`x/Blue.${b}`, 5, { seconds: 100 })]);
  if (two.length !== 1) pairs = false;
  const st = { items: [{ path: `x/Blue.${a}`, size: 40 }, { path: `x/Blue.${b}`, size: 5 }] };
  const unk = { items: [{ path: `x/Blue.${a}`, size: 40 }, { path: `x/Blue.${b}` }] };
  const unk2 = { items: [{ path: `x/Blue.${a}` }, { path: `x/Blue.${b}`, size: 5 }] };
  if (keepOf(st, 'smaller') !== `x/Blue.${b}` || keepOf(st, 'larger') !== `x/Blue.${a}` || keepOf(unk, 'smaller') !== `x/Blue.${b}` || keepOf(unk2, 'larger') !== `x/Blue.${a}`) picks = false;
}
for (const [a, b] of [['flac', 'aiff'], ['flac', 'wav'], ['aiff', 'wav'], ['mp3', 'm4a'], ['m4a', 'ogg']]) if (run([T(`x/Blue.${a}`, 40), T(`x/Blue.${b}`, 30)]).length !== 1) pairs = false;
check(pairs, 'one song for every pair of formats: either tier with the other, and two of one tier');
check(picks, 'the tier asked for wins, a size known or not (a WAV measured never beats an M4A not yet for "smaller")');
const four = { items: [{ path: 'a.wav', size: 50 }, { path: 'a.flac', size: 30 }, { path: 'a.mp3', size: 8 }, { path: 'a.m4a', size: 6 }] };
check(keepOf(four, 'smaller') === 'a.m4a' && keepOf(four, 'larger') === 'a.wav' && keepOf({ items: [{ path: 'a.wav', size: 50 }, { path: 'a.flac', size: 30 }] }, 'smaller') === 'a.flac' && keepOf({ items: [{ path: 'a.mp3', size: 8 }, { path: 'a.m4a', size: 6 }] }, 'larger') === 'a.mp3', 'within a tier the size decides; a song all of one tier takes its nearest');

// ALAC: an .m4a by its codec, the larger tier (29 November 2026, asked: "and ALAC, large lossless").
check(formatOf('a.m4a', 'alac')?.label === 'ALAC' && formatOf('a.m4a', 'alac').lossless && formatOf('a.m4a', 'aac')?.label === 'M4A' && formatOf('a.m4a')?.label === 'M4A' && formatOf('a.alac') === null && tierOf('a.m4a', 'alac') === 'larger' && tierOf('a.m4a') === 'smaller', 'ALAC by the codec alone, never by an ending');
s = run([T('Blue (ALAC)/Blue.m4a', 30, { codec: 'alac', seconds: 100 }), T('Blue/Blue.m4a', 5, { codec: 'aac', seconds: 100 })]);
check(s.length === 1 && formatsSaid(s[0]) === 'ALAC · M4A', `an ALAC .m4a and an AAC .m4a of one song are two formats (${JSON.stringify(paths(s))})`);
const al = { items: [{ path: 'L/Blue.m4a', codec: 'alac' }, { path: 'P/Blue.m4a', codec: 'aac', size: 5 }, { path: 'X/Blue.flac', size: 30 }] };
check(keepOf(al, 'smaller') === 'P/Blue.m4a' && ['L/Blue.m4a', 'X/Blue.flac'].includes(keepOf(al, 'larger')) && run([T('x (ALAC)/Blue.m4a', 30, { codec: 'alac' }), T('x (FLAC)/Blue.flac', 30)]).length === 1, 'ALAC beside AAC and FLAC: the tiers hold');
console.log(`${n - bad} of ${n} checks passed`);
process.exit(bad ? 1 : 0);
