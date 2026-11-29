// A thing's details (hub/js/meta.js) in Node: what sound files made here say of themselves (ID3 v2.2, v2.3 with UTF-16,
// v2.4 with UTF-8 and several values, ID3v1 at an MP3's end, an .m4a with its "moov" after the sound, Ogg Vorbis, Opus,
// FLAC with a picture before its comments, an Ogg file with a picture before its words, a WAV's "id3 " chunk), read by
// pieces and never the sound; each version's frame flags; hostile files (a frame that runs past its tag, 100,000 empty
// frames, a value of 4 MB, a tag of 10 MB claimed and not there, a truncated file, a count of comments past the
// bytes); values cut and cleaned; an edit's fields won by the later stamp, an empty one outvoting an older value; two
// copies brought together; what a selection shares; albums and their order; the Studio's panels.
//   node test/meta.mjs
import { audioMeta, id3Meta, id3v1Meta, vorbisMeta, id3Frames, ID3_FRAMES_MOST, cleanText, cleanField, FIELD_MOST, valueOf, detailsOf, applyEdit, mergeEntry, shared, SEVERAL, albumsOf, trackOrder, leadingNumber, studioPanels, audioLength, LENGTH_FIELD, FIELDS, mp4Codec, CODEC_FIELD } from '../js/meta.js';
let n = 0, bad = 0;
const check = (ok, what) => { n++; if (!ok) { bad++; console.log('FAIL  ' + what); } };
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const enc = (s) => new TextEncoder().encode(s);
const cat = (...parts) => { const len = parts.reduce((a, p) => a + p.length, 0), out = new Uint8Array(len); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out; };
const be = (v) => new Uint8Array([v >>> 24, (v >>> 16) & 255, (v >>> 8) & 255, v & 255]);
const le = (v) => new Uint8Array([v & 255, (v >>> 8) & 255, (v >>> 16) & 255, v >>> 24]);
const safe = (v) => new Uint8Array([(v >> 21) & 127, (v >> 14) & 127, (v >> 7) & 127, v & 127]);
const reader = (file) => { const r = { asked: 0, calls: 0 }; r.read = async (s, e) => { r.calls++; const b = file.subarray(s, Math.min(e, file.length)); r.asked += b.length; return b; }; return r; };
const audio = new Uint8Array(400000).fill(0x55);

// ID3 v2.3: Latin-1 and UTF-16 text frames, a track "3/12", a picture of 100 KB after them.
const t23 = (id, s, utf16 = false) => { const body = utf16 ? cat(new Uint8Array([1, 0xff, 0xfe]), new Uint8Array([...s].flatMap((c) => [c.charCodeAt(0) & 255, c.charCodeAt(0) >> 8])), new Uint8Array([0, 0])) : cat(new Uint8Array([0]), enc(s)); return cat(enc(id), be(body.length), new Uint8Array([0, 0]), body); };
const apic = (() => { const d = cat(new Uint8Array([0]), enc('image/jpeg\0'), new Uint8Array([3]), enc('\0'), new Uint8Array([0xff, 0xd8]), new Uint8Array(100000)); return cat(enc('APIC'), be(d.length), new Uint8Array([0, 0]), d); })();
const f23 = cat(t23('TIT2', 'Café song', true), t23('TPE1', 'The Band'), t23('TPE2', 'Various Artists'), t23('TALB', 'Mixtape'), t23('TRCK', '3/12'), t23('TPOS', '1/2'), t23('TYER', '1999'), t23('TCON', '(17)'), apic);
const mp3 = cat(enc('ID3'), new Uint8Array([3, 0, 0]), safe(f23.length), f23, audio);
let r = reader(mp3), got = await audioMeta(r.read, mp3.length);
check(eq(got, { title: 'Café song', artist: 'The Band', albumArtist: 'Various Artists', album: 'Mixtape', track: 3, disc: 1, year: 1999, genre: 'Rock' }), `ID3 v2.3: every field, UTF-16 and Latin-1, "3/12" a 3, genre (17) named (${JSON.stringify(got)})`);
check(r.asked < f23.length + 70000 && r.asked < mp3.length, `the tag and not the sound (${r.asked} of ${mp3.length} bytes)`);

// ID3 v2.4: UTF-8, synchsafe sizes, TDRC a date, two values in one frame (the first taken).
const t24 = (id, s) => { const body = cat(new Uint8Array([3]), enc(s)); return cat(enc(id), safe(body.length), new Uint8Array([0, 0]), body); };
const f24 = cat(t24('TIT2', 'Ünïcode'), t24('TPE1', 'First\u0000Second'), t24('TDRC', '2019-05-01'));
got = id3Meta(cat(enc('ID3'), new Uint8Array([4, 0, 0]), safe(f24.length), f24));
check(eq(got, { title: 'Ünïcode', artist: 'First', year: 2019 }), `ID3 v2.4: UTF-8, the first of several values, a year from a date (${JSON.stringify(got)})`);

// ID3 v2.2: three-letter frames.
const t22 = (id, s) => { const body = cat(new Uint8Array([0]), enc(s)); return cat(enc(id), new Uint8Array([0, body.length >> 8, body.length & 255]), body); };
const f22 = cat(t22('TT2', 'Old'), t22('TP1', 'Older'), t22('TRK', '07'));
got = id3Meta(cat(enc('ID3'), new Uint8Array([2, 0, 0]), safe(f22.length), f22));
check(eq(got, { title: 'Old', artist: 'Older', track: 7 }), `ID3 v2.2 (${JSON.stringify(got)})`);

// A frame whose length runs past the tag: that frame and what follows are not believed; what came before is.
const lying = cat(t23('TIT2', 'Kept'), enc('TPE1'), be(1 << 30), new Uint8Array([0, 0, 0]), enc('x'));
got = id3Meta(cat(enc('ID3'), new Uint8Array([3, 0, 0]), safe(lying.length), lying));
check(eq(got, { title: 'Kept' }), `a frame longer than its tag ends the walk (${JSON.stringify(got)})`);
// A tag claiming 10 MB that is not there: read once, nothing invented.
const claim = cat(enc('ID3'), new Uint8Array([3, 0, 0]), safe(10 << 20), t23('TIT2', 'Cut'));
r = reader(claim); got = await audioMeta(r.read, claim.length);
check(eq(got, { title: 'Cut' }) && r.asked <= claim.length * 2, `a tag of 10 MB claimed, the file 30 bytes: what is there, nothing more (${JSON.stringify(got)})`);
// A tag past the limit: not read at all.
const huge = cat(enc('ID3'), new Uint8Array([3, 0, 0]), safe(200 << 20), t23('TIT2', 'No'));
r = reader(huge); got = await audioMeta(r.read, huge.length);
check(eq(got, {}) && r.calls === 1, 'a tag claimed past 16 MB is not read');
check(eq(await audioMeta(reader(new Uint8Array(5)).read, 5), {}), 'a file of five bytes: nothing');

// The frames' flags by version: v2.3 compression (0x80) and encryption (0x40) not read, a group's byte (0x20) passed;
// v2.4 a group's byte (0x40) and a data length (0x01) passed, and the tag's own unsynchronisation (0x80) undone in
// every frame.
const fl23 = (id, s, fmt, extra = []) => { const body = cat(new Uint8Array(extra), new Uint8Array([0]), enc(s)); return cat(enc(id), be(body.length), new Uint8Array([0, fmt]), body); };
const g23 = cat(fl23('TIT2', 'Packed', 0x80, [0, 0, 0, 9]), fl23('TPE1', 'Secret', 0x40, [1]), fl23('TALB', 'Grouped', 0x20, [7]), fl23('TIT2', 'Plain', 0));
got = id3Meta(cat(enc('ID3'), new Uint8Array([3, 0, 0]), safe(g23.length), g23));
check(eq(got, { title: 'Plain', album: 'Grouped' }), `ID3 v2.3: a compressed and an encrypted frame not read, a group's byte passed (${JSON.stringify(got)})`);
const fl24 = (id, bytes, fmt, extra = []) => { const body = cat(new Uint8Array(extra), bytes); return cat(enc(id), safe(body.length), new Uint8Array([0, fmt]), body); };
const g24 = cat(fl24('TALB', cat(new Uint8Array([3]), enc('Group four')), 0x41, [5, ...safe(11)]), fl24('TPE1', cat(new Uint8Array([3]), enc('Locked')), 0x04, [1]));
got = id3Meta(cat(enc('ID3'), new Uint8Array([4, 0, 0]), safe(g24.length), g24));
check(eq(got, { album: 'Group four' }), `ID3 v2.4: a group's byte and a data length passed, an encrypted frame not read (${JSON.stringify(got)})`);
const ff = cat(new Uint8Array([0]), enc('A'), new Uint8Array([0xff, 0x00]), enc('B'));   // Latin-1 "Aÿ B" written with its FF 00
const u24 = cat(enc('TIT2'), safe(ff.length), new Uint8Array([0, 0]), ff);
got = id3Meta(cat(enc('ID3'), new Uint8Array([4, 0, 0x80]), safe(u24.length), u24));
check(got.title === 'AÿB', `ID3 v2.4: the tag's unsynchronisation undone in a frame without its own flag (${JSON.stringify(got)})`);
const many = new Uint8Array(1 << 20);   // a megabyte of empty frames: the walk stops at its limit
for (let at = 0; at + 10 <= many.length; at += 10) many.set(enc('TXXX'), at);
check(id3Frames(cat(enc('ID3'), new Uint8Array([3, 0, 0]), safe(many.length), many)).length === ID3_FRAMES_MOST, `a tag of 100,000 empty frames: ${ID3_FRAMES_MOST} at most`);
const genre = (s) => id3Meta((() => { const f = t23('TCON', s); return cat(enc('ID3'), new Uint8Array([3, 0, 0]), safe(f.length), f); })()).genre;
check(genre('(13)') === 'Pop' && genre('17') === 'Rock' && genre('(13)Britpop') === 'Britpop' && genre('(200)') === undefined && genre('Shoegaze') === 'Shoegaze', 'genres: a number named, words after it kept, a number past the named left out, words as said');

// ID3v1 at the end of an MP3 with no v2 tag; the start a frame header.
const v1 = new Uint8Array(128);
v1.set(enc('TAG'), 0); v1.set(enc('Tail song'), 3); v1.set(enc('Tail band'), 33); v1.set(enc('Tail album'), 63); v1.set(enc('2001'), 93); v1[126] = 9; v1[127] = 8;
const mp3v1 = cat(new Uint8Array([0xff, 0xfb, 0x90, 0x00]), audio, v1);
r = reader(mp3v1); got = await audioMeta(r.read, mp3v1.length);
check(eq({ ...got, seconds: undefined }, { title: 'Tail song', artist: 'Tail band', album: 'Tail album', track: 9, year: 2001, genre: 'Jazz', seconds: undefined }) && got.seconds === Math.round((mp3v1.length * 8) / 128000) && r.calls === 2, `ID3v1 at the end: two reads, the start and the last 128 bytes (${JSON.stringify(got)})`);
check(eq(id3v1Meta(new Uint8Array(10)), {}), 'ID3v1: too short, nothing');
{ let known = null; const rr = reader(mp3v1), read = async (a, b) => { known = mp3v1.length; return rr.read(a, b); };   // a reader that learns the length from its first answer
  check((await audioMeta(read, () => known)).title === 'Tail song', 'ID3v1: the length said by a function, known after the first read'); }

// MP4 (.m4a): ftyp, a large mdat, then moov > udta > meta (full box) > ilst with text, trkn and disk.
const box = (type, ...kids) => { const body = cat(...kids); return cat(be(body.length + 8), Uint8Array.from(type, (c) => c.charCodeAt(0)), body); };
const item = (type, value) => box(type, box('data', new Uint8Array([0, 0, 0, 1, 0, 0, 0, 0]), value));
const ilst = box('ilst', item('©nam', enc('M4A song')), item('©ART', enc('M4A band')), item('aART', enc('M4A album band')), item('©alb', enc('M4A album')), item('trkn', new Uint8Array([0, 0, 0, 4, 0, 10, 0, 0])), item('disk', new Uint8Array([0, 0, 0, 2, 0, 2])), item('©day', enc('2010-01-01T00:00:00Z')));
const moov = box('moov', box('mvhd', new Uint8Array(100)), box('udta', box('meta', new Uint8Array(4), box('hdlr', new Uint8Array(25)), ilst)));
const m4a = cat(box('ftyp', enc('M4A '), new Uint8Array(4)), box('mdat', audio), moov);
r = reader(m4a); got = await audioMeta(r.read, m4a.length);
check(eq(got, { title: 'M4A song', artist: 'M4A band', albumArtist: 'M4A album band', album: 'M4A album', track: 4, disc: 2, year: 2010 }), `MP4: the iTunes list after the sound (${JSON.stringify(got)})`);
check(r.asked < 70000 + moov.length, `the sound passed by its length (${r.asked} bytes)`);
// The codec of an .m4a (29 November 2026, asked: "and ALAC, large lossless"): ALAC or AAC by its first sample entry.
{ const stsd = (t) => box('trak', box('mdia', box('minf', box('stbl', box('stsd', new Uint8Array(4), be(1), box(t, new Uint8Array(28)))))));
  const withCodec = (t) => cat(box('ftyp', enc('M4A '), new Uint8Array(4)), box('moov', box('mvhd', new Uint8Array(100)), stsd(t), box('udta', box('meta', new Uint8Array(4), box('hdlr', new Uint8Array(25)), ilst))));
  const alac = withCodec('alac'), aac = withCodec('mp4a'), bare = cat(box('ftyp', enc('M4A '), new Uint8Array(4)), box('moov', box('mvhd', new Uint8Array(100)), stsd('alac')));
  const a1 = await audioMeta(reader(alac).read, alac.length), a2 = await audioMeta(reader(aac).read, aac.length), a3 = await audioMeta(reader(bare).read, bare.length);
  check(a1[CODEC_FIELD] === 'alac' && a1.title === 'M4A song' && a2[CODEC_FIELD] === 'aac' && a3[CODEC_FIELD] === 'alac' && got[CODEC_FIELD] == null && mp4Codec(box('moov', box('mvhd', new Uint8Array(100)))) === '', `MP4: its codec, ALAC or AAC, with tags or none (${JSON.stringify([a1[CODEC_FIELD], a2[CODEC_FIELD], a3[CODEC_FIELD]])})`);
  check(detailsOf({ read: { codec: 'alac' } }).codec === 'alac' && !FIELDS.includes(CODEC_FIELD), 'the codec is a detail, never one to edit'); }

// Vorbis comments: Ogg Vorbis (on one page), Opus, FLAC with a picture block first.
const comments = (pairs) => cat(le(6), enc('vendor'), le(pairs.length), ...pairs.map((p) => cat(le(enc(p).length), enc(p))));
const oggPage = (payload, seq) => { const segs = []; let left = payload.length; while (left >= 255) { segs.push(255); left -= 255; } segs.push(left); return cat(enc('OggS'), new Uint8Array([0, 0]), new Uint8Array(8), le(1234), le(seq), le(0), new Uint8Array([segs.length]), new Uint8Array(segs), payload); };
const vorbis = cat(oggPage(cat(new Uint8Array([1]), enc('vorbis'), new Uint8Array(23)), 0), oggPage(cat(new Uint8Array([3]), enc('vorbis'), comments(['TITLE=Ogg song', 'artist=Ogg band', 'ALBUM=Ogg album', 'TRACKNUMBER=2', 'DATE=2005'])), 1), audio);
got = await audioMeta(reader(vorbis).read, vorbis.length);
check(eq(got, { title: 'Ogg song', artist: 'Ogg band', album: 'Ogg album', track: 2, year: 2005 }), `Ogg Vorbis comments, a key in any case (${JSON.stringify(got)})`);
const opus = cat(oggPage(cat(enc('OpusHead'), new Uint8Array(11)), 0), oggPage(cat(enc('OpusTags'), comments(['TITLE=Opus song', 'ALBUMARTIST=Opus label'])), 1), audio);
got = await audioMeta(reader(opus).read, opus.length);
check(eq(got, { title: 'Opus song', albumArtist: 'Opus label' }), `Opus tags (${JSON.stringify(got)})`);
const flacBlock = (kind, last, body) => cat(new Uint8Array([kind | (last ? 0x80 : 0), body.length >> 16, (body.length >> 8) & 255, body.length & 255]), body);
const flac = cat(enc('fLaC'), flacBlock(0, false, new Uint8Array(34)), flacBlock(6, false, new Uint8Array(200000)), flacBlock(4, true, comments(['TITLE=Flac song', 'ALBUM ARTIST=Flac label', 'DISCNUMBER=2/3'])), audio);
r = reader(flac); got = await audioMeta(r.read, flac.length);
check(eq(got, { title: 'Flac song', albumArtist: 'Flac label', disc: 2 }), `FLAC: comments after a picture of 200 KB (${JSON.stringify(got)})`);
check(r.asked < 70000 + 1000, `  the picture passed by its length, never read (${r.asked} bytes)`);
check(eq(vorbisMeta(cat(le(3), enc('abc'), le(4000000000), le(5), enc('A=b'))), {}), 'a comment count of four billion and a length past the bytes: nothing, quickly');
// An Ogg file whose comment packet holds a picture of 300 KB before its words (across many pages): read further.
{ const pic = 'METADATA_BLOCK_PICTURE=' + 'A'.repeat(300000), packet = cat(new Uint8Array([3]), enc('vorbis'), comments([pic, 'TITLE=After the picture']));
  const pages = []; for (let at = 0, seq = 1; at < packet.length; at += 255 * 200, seq++) pages.push(oggPage(packet.subarray(at, Math.min(packet.length, at + 255 * 200)), seq));
  const oggPic = cat(oggPage(cat(new Uint8Array([1]), enc('vorbis'), new Uint8Array(23)), 0), ...pages, audio);
  const rr = reader(oggPic); got = await audioMeta(rr.read, oggPic.length);
  check(got.title === 'After the picture' && rr.calls <= 4, `Ogg: words after a picture of 300 KB, read further (${JSON.stringify(got)}, ${rr.calls} reads)`); }

// A WAV with an "id3 " chunk.
const tag3 = cat(enc('ID3'), new Uint8Array([3, 0, 0]), safe(f23.length - apic.length), f23.subarray(0, f23.length - apic.length));
const wav3 = cat(enc('RIFF'), le(0), enc('WAVE'), enc('fmt '), le(16), new Uint8Array(16), enc('data'), le(audio.length), audio, enc('id3 '), le(tag3.length), tag3);
r = reader(wav3); got = await audioMeta(r.read, wav3.length);
check(got.title === 'Café song' && r.asked < 70000 + tag3.length + 100, `a WAV's "id3 " chunk after the sound, the sound passed (${JSON.stringify(got)}, ${r.asked} bytes)`);

// Values: control characters gone, cut to 300 bytes on a character, numbers from text.
check(cleanText('a\u0000b\u0007c  d\n') === 'a b c d', 'control characters made spaces, spaces run together');
const long = cleanText('é'.repeat(400));
check(new TextEncoder().encode(long).length <= FIELD_MOST && long.length === 150, `cut to ${FIELD_MOST} bytes on a character (${long.length})`);
{ const t0 = performance.now(), cut = cleanText('x'.repeat(4 << 20) + 'é'); check(cut.length === FIELD_MOST && performance.now() - t0 < 2000, `a value of 4 MB cut at once (${Math.round(performance.now() - t0)} ms)`); }
check(cleanText('ab' + '😀'.repeat(100)) === 'ab' + '😀'.repeat(74), 'cut before a character of four bytes, never inside it');
check(cleanField('track', '03/12') === 3 && cleanField('year', '1999-01-01') === 1999 && cleanField('year', '12') === '' && cleanField('disc', 'none') === '', 'numbers from text; a year of four digits');

// Edits: the later stamp wins field by field; an empty field outvotes an older value; an older edit loses.
const s1 = '0001760000000000-0000-aaaa', s2 = '0001760000000001-0000-bbbb', s3 = '0001760000000002-0000-aaaa';
let e = { path: 'm/a.mp3', read: { album: 'Read album', title: 'Read title' }, mine: {}, at: {} };
e = applyEdit(e, { album: 'My album' }, s2);
check(valueOf(e, 'album') === 'My album' && valueOf(e, 'title') === 'Read title', 'the user’s edit wins over what was read; the rest stays as read');
const older = applyEdit(e, { album: 'Older', title: 'T' }, s1);
check(valueOf(older, 'album') === 'My album' && valueOf(older, 'title') === 'T', 'an older edit loses on the field it lost, and wins where nothing was said');
const emptied = applyEdit(e, { album: '' }, s3);
check(valueOf(emptied, 'album') === '' && emptied.at.album === s3 && eq(detailsOf(emptied), { title: 'Read title' }), 'an emptied field is kept as none, with its stamp');
check(valueOf(applyEdit(e, { album: 'x' }, 'not a stamp'), 'album') === 'My album', 'an edit without a good stamp changes nothing');
check(!('evil' in applyEdit(e, { evil: 'x' }, s3).mine), 'a field not known is dropped');
{ const named = applyEdit(e, { name: 'Smith - Song.mp3' }, s3); check(valueOf(named, 'name') === 'Smith - Song.mp3' && named.at.name === s3 && !('name' in detailsOf(named)), 'the name the hub shows is kept and stamped as a detail is, but is not one of the details'); }
check(!('read' in applyEdit({ path: 'm/new.mp3' }, { album: 'Mine' }, s1)), 'an entry made by an edit alone has nothing read: its file is still read');
check(eq(mergeEntry({ path: 'p', read: { title: 'Here' } }, { path: 'p', read: {} }).read, {}) && eq(mergeEntry({ path: 'p', read: { title: 'Here' } }, { path: 'p', mine: {} }).read, { title: 'Here' }) && !('read' in mergeEntry({ path: 'p' }, { path: 'p', mine: {} })), 'brought together: the hub’s read wins (empty too), else this one’s, else none');
const theirs = applyEdit({ path: 'm/a.mp3', read: { album: 'Read album' } }, { album: 'Theirs', artist: 'Them' }, s1);
const both = mergeEntry(e, theirs);
check(valueOf(both, 'album') === 'My album' && valueOf(both, 'artist') === 'Them', 'two copies brought together: the later stamp wins field by field');
check(eq(mergeEntry(e, theirs), mergeEntry(e, mergeEntry(e, theirs))), 'and bringing them together again changes nothing');

// What a selection shares.
const sel = shared([{ read: { album: 'A', artist: 'X' } }, { read: { album: 'A', artist: 'Y' } }]);
check(sel.album === 'A' && sel.artist === SEVERAL && sel.title === '', 'a selection: what they share, "several" where they differ');

// Albums and their order: a compilation is one album by its album artist; tracks by disc, track, then a leading number.
const det = { 'c/1.mp3': { album: 'Comp', albumArtist: 'Various', artist: 'A', track: 2 }, 'c/2.mp3': { album: 'Comp', albumArtist: 'Various', artist: 'B', track: 1 },
  'd/03 Third.mp3': { album: 'Solo', artist: 'Ann' }, 'd/01 First.mp3': { album: 'solo', artist: 'ann' }, 'd/x.mp3': { album: 'Solo', artist: 'Ann', disc: 2, track: 1 }, 'loose.mp3': { title: 'Alone' } };
const items = Object.keys(det).map((path) => ({ path }));
const { albums, artists, loose } = albumsOf(items, { detailsFor: (it) => det[it.path] });
check(albums.length === 2 && albums.find((a) => a.album === 'Comp').tracks.map((t) => t.path).join() === 'c/2.mp3,c/1.mp3', `a compilation is one album, its tracks by number (${albums.map((a) => a.album + ':' + a.tracks.length)})`);
check(albums.find((a) => a.artist === 'Ann').tracks.map((t) => t.path).join() === 'd/01 First.mp3,d/03 Third.mp3,d/x.mp3', 'an album found whatever the case; by the number its name starts with, then disc 2');
check(loose.map((x) => x.path).join() === 'loose.mp3' && artists.map((a) => a.artist).join() === 'Ann,Various', `a track with no album is loose; artists by the album artist (${artists.map((a) => a.artist)})`);
check(leadingNumber('Album/12 - Song.mp3') === 12 && leadingNumber('Song 2.mp3') === null, 'a leading number, not one after');
check(trackOrder([{ path: 'b' }, { path: 'a' }]).map((x) => x.path).join() === 'a,b', 'no numbers: by name');

// The Studio: fixed rules over Kinds and tags.
check(eq(studioPanels('music', new Set(['mine', 'studying:theory'])), ['mine', 'studying']) && eq(studioPanels('recording', new Set(['idea'])), ['ideas']) && eq(studioPanels('document', new Set(['idea'])), []) && eq(studioPanels('clip', new Set(['idea'])), ['ideas']), 'the Studio: a tag or one under it, of the right Kind (a clip typed in Ideas too)');
check(eq(studioPanels('web', new Set(), { song: true }), ['songs']) && eq(studioPanels('web', new Set()), []) && eq(studioPanels('music', new Set(['song', 'mine'])), ['songs', 'mine']), 'the Studio: a Chordbook song, or anything tagged #song');
check(eq(studioPanels('recording', new Set(['song'])), ['songs']) && eq(studioPanels('picture', new Set(['song:lyrics'])), ['songs']), 'the Studio’s songs: anything tagged #song, of any Kind');

// A track's length from its header (29 November 2026: songs in two formats are one when their lengths agree).
{
  const be32 = (n) => new Uint8Array([n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]);
  const le32 = (n) => new Uint8Array([n & 255, (n >>> 8) & 255, (n >>> 16) & 255, n >>> 24]);
  const len = async (file) => { const r = reader(file); return { s: await audioLength(r.read, file.length), r }; };
  // FLAC: 44.1 kHz, 44100 × 183.4 samples.
  const si = new Uint8Array(34), total = Math.round(44100 * 183.4);
  si[10] = 44100 >> 12; si[11] = (44100 >> 4) & 255; si[12] = ((44100 & 15) << 4) | 0x02; si[13] = 0xf0 | Math.floor(total / 2 ** 32); si.set(be32(total >>> 0), 14);
  const flac = cat(enc('fLaC'), new Uint8Array([0x80, 0, 0, 34]), si, audio);
  let x = await len(flac);
  check(Math.abs(x.s - 183.4) < 0.01 && x.r.calls === 1, `FLAC: the stream info's samples over its rate, one read (${x.s})`);
  // WAV: 176,400 bytes a second, 3 seconds of data.
  const fmt = cat(enc('fmt '), le32(16), new Uint8Array([1, 0, 2, 0]), le32(44100), le32(176400), new Uint8Array([4, 0, 16, 0]));
  const wav = cat(enc('RIFF'), le32(0), enc('WAVE'), fmt, enc('data'), le32(176400 * 3), new Uint8Array(100));
  x = await len(wav);
  check(Math.abs(x.s - 3) < 0.001, `WAV: the data over the byte rate (${x.s})`);
  // AIFF: 48 kHz as an 80-bit number, 48000 × 2.5 frames.
  const rate48k = new Uint8Array([0x40, 0x0e, 0xbb, 0x80, 0, 0, 0, 0, 0, 0]);
  const comm = cat(enc('COMM'), be32(18), new Uint8Array([0, 2]), be32(120000), new Uint8Array([0, 16]), rate48k);
  const aiff = cat(enc('FORM'), be32(0), enc('AIFF'), comm, enc('SSND'), be32(8), new Uint8Array(8));
  x = await len(aiff);
  check(Math.abs(x.s - 2.5) < 0.001, `AIFF: the frames over the rate (${x.s})`);
  // MP4: mvhd version 0, a timescale of 1000 and 245,500.
  const mvhdBody = cat(new Uint8Array(4), be32(0), be32(0), be32(1000), be32(245500), new Uint8Array(80));
  const box = (t, body) => cat(be32(8 + body.length), enc(t), body);
  const m4a = cat(box('ftyp', enc('M4A \0\0\0\0')), box('moov', box('mvhd', mvhdBody)), box('mdat', new Uint8Array(64)));
  x = await len(m4a);
  check(Math.abs(x.s - 245.5) < 0.001, `M4A: the movie header's duration over its timescale (${x.s})`);
  // MP3 with an ID3 tag and a Xing header: 1000 frames of 1152 samples at 44.1 kHz.
  const frame = new Uint8Array(417); frame.set([0xff, 0xfb, 0x90, 0x00]); frame.set(enc('Xing'), 36); frame.set(be32(1), 40); frame.set(be32(1000), 44);
  const t = cat(enc('TIT2'), new Uint8Array([0, 0, 0, 3, 0, 0, 0]), enc('Hi'));
  const xing = cat(enc('ID3'), new Uint8Array([3, 0, 0]), new Uint8Array([0, 0, 0, t.length]), t, frame, audio);
  x = await len(xing);
  check(Math.abs(x.s - (1000 * 1152) / 44100) < 0.01, `MP3: a Xing header's frames (${x.s})`);
  got = await audioMeta(reader(xing).read, xing.length);
  check(got.title === 'Hi' && got[LENGTH_FIELD] === Math.round((1000 * 1152) / 44100) && !FIELDS.includes(LENGTH_FIELD), `audioMeta gives the length beside the tags, never as a field to edit (${JSON.stringify(got)})`);
  // Ogg Vorbis: a first page with the identification header, the last page's granule 44100 × 61.
  const page = (granule, payload) => { const h = new Uint8Array(27 + 1); h.set(enc('OggS')); h.set(le32(granule), 6); h[26] = 1; h[27] = payload.length; return cat(h, payload); };
  const ident = cat(new Uint8Array([1]), enc('vorbis'), le32(0), new Uint8Array([2]), le32(44100), new Uint8Array(13));
  const ogg = cat(page(0, ident), new Uint8Array(70000), page(44100 * 61, new Uint8Array(10)));
  x = await len(ogg);
  check(Math.abs(x.s - 61) < 0.001, `Ogg: the last granule over the rate, the end read (${x.s})`);
  check((await len(enc('nothing of a sound file here'))).s === null, 'nothing to tell it by: null');
}

console.log(bad ? `${bad} of ${n} checks failed` : `${n} of ${n} checks passed`);
process.exitCode = bad ? 1 : 0;
