// Thumbnails for files that are not pictures (hub/js/thumbs.js) in Node: the artwork read out of sound files made here
// (MP3 with ID3 v2.2, v2.3 and v2.4 tags, unsynchronised or not; an .m4a with its "moov" at the end; an Ogg file whose
// picture runs across pages; a WAV with an "id3 " chunk), asking only for the pieces it needs; and a markdown
// document and a source file as the blocks a small page is drawn from.
//   node test/thumbs.mjs
import { audioArt, id3Picture, markdownPage, codePage, pictureType, validOff, mergeOff, validPicks, mergePicks, pickOne, randomOrder } from '../js/thumbs.js';
let n = 0, bad = 0;
const check = (ok, what) => { n++; if (!ok) { bad++; console.log('FAIL  ' + what); } };

const enc = (s) => new TextEncoder().encode(s);
const cat = (...parts) => { const len = parts.reduce((a, p) => a + p.length, 0), out = new Uint8Array(len); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out; };
const be = (v) => new Uint8Array([v >>> 24, (v >>> 16) & 255, (v >>> 8) & 255, v & 255]);
const le = (v) => new Uint8Array([v & 255, (v >>> 8) & 255, (v >>> 16) & 255, v >>> 24]);
const safe = (v) => new Uint8Array([(v >> 21) & 127, (v >> 14) & 127, (v >> 7) & 127, v & 127]);
const jpeg = (tag) => cat(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]), enc('JFIF-' + tag + '-'), new Uint8Array(40).fill(0xff), new Uint8Array([0xff, 0xd9]));
const png = cat(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), new Uint8Array(40));
const same = (a, b) => !!a && a.length === b.length && a.every((x, i) => x === b[i]);
// A reader over bytes that counts what was asked for.
const reader = (file) => { const r = { asked: 0, calls: 0 }; r.read = async (s, e) => { r.calls++; const b = file.subarray(s, Math.min(e, file.length)); r.asked += b.length; return b; }; return r; };
const audio = new Uint8Array(400000).fill(0x55);   // stands for the sound itself

// ID3 v2.3: a back cover first, then the front cover; the front one is the one taken.
const apic23 = (kind, pic) => { const d = cat(new Uint8Array([0]), enc('image/jpeg\0'), new Uint8Array([kind]), enc('desc\0'), pic); return cat(enc('APIC'), be(d.length), new Uint8Array([0, 0]), d); };
const frames23 = cat(cat(enc('TIT2'), be(6), new Uint8Array([0, 0, 0]), enc('Song\0')), apic23(4, jpeg('back')), apic23(3, jpeg('front')));
const mp3 = cat(enc('ID3'), new Uint8Array([3, 0, 0]), safe(frames23.length + 100), frames23, new Uint8Array(100), audio);
let r = reader(mp3), got = await audioArt(r.read, mp3.length);
check(got?.type === 'image/jpeg' && same(got.bytes, jpeg('front')), 'ID3 v2.3: the front cover, of two pictures');
check(r.asked < 70000, `only the start of the file is read (${r.asked} bytes)`);

// ID3 v2.3, a description in UTF-16 (two zero bytes end it) and the MIME type "image/jpg" (the bytes say what it is).
const d16 = cat(new Uint8Array([1]), enc('image/jpg\0'), new Uint8Array([3]), new Uint8Array([0xff, 0xfe, 0x41, 0, 0, 0]), png);
const f16 = cat(enc('APIC'), be(d16.length), new Uint8Array([0, 0]), d16);
got = id3Picture(cat(enc('ID3'), new Uint8Array([3, 0, 0]), safe(f16.length), f16));
check(got?.type === 'image/png' && same(got.bytes, png), 'ID3 v2.3: a UTF-16 description, and the type from the bytes');

// ID3 v2.4: synchsafe frame sizes; the picture larger than the first 64 KB read, so the tag is read whole after.
const big = cat(jpeg('big'), new Uint8Array(150000).fill(1));
const d24 = cat(new Uint8Array([3]), enc('image/jpeg\0'), new Uint8Array([3]), enc('\0'), big);
const f24 = cat(enc('APIC'), safe(d24.length), new Uint8Array([0, 0]), d24);
const mp3b = cat(enc('ID3'), new Uint8Array([4, 0, 0]), safe(f24.length), f24, audio);
r = reader(mp3b); got = await audioArt(r.read, mp3b.length);
check(same(got?.bytes, big), 'ID3 v2.4: a picture past the first piece read');
check(r.calls === 2 && r.asked < f24.length + 70000, `the tag, and not the sound after it (${r.calls} reads, ${r.asked} bytes)`);

// ID3 v2.3 unsynchronised: FF 00 in the tag stands for FF.
const unsy = (b) => { const o = []; for (let i = 0; i < b.length; i++) { o.push(b[i]); if (b[i] === 0xff && (i + 1 === b.length || b[i + 1] === 0 || b[i + 1] >= 0xe0)) o.push(0); } return new Uint8Array(o); };
const fu = unsy(apic23(3, jpeg('unsync')));
got = id3Picture(cat(enc('ID3'), new Uint8Array([3, 0, 0x80]), safe(fu.length), fu));
check(same(got?.bytes, jpeg('unsync')), 'ID3 v2.3, unsynchronised');

// ID3 v2.2: "PIC", three-byte sizes and a format of three letters.
const d22 = cat(new Uint8Array([0]), enc('PNG'), new Uint8Array([3]), enc('\0'), png);
const f22 = cat(enc('PIC'), new Uint8Array([0, d22.length >> 8, d22.length & 255]), d22);
got = id3Picture(cat(enc('ID3'), new Uint8Array([2, 0, 0]), safe(f22.length), f22));
check(same(got?.bytes, png), 'ID3 v2.2 (PIC)');
const plain = cat(enc('ID3'), new Uint8Array([3, 0, 0]), safe(20), cat(enc('TIT2'), be(6), new Uint8Array([0, 0, 0]), enc('Song\0')), new Uint8Array(4), audio);
check(await audioArt(reader(plain).read, plain.length) === null, 'a tag without a picture: none');

// MP4 (.m4a): ftyp, a large mdat, then moov > udta > meta (a full box) > ilst > covr > data.
const box = (type, ...kids) => { const body = cat(...kids); return cat(be(body.length + 8), Uint8Array.from(type, (c) => c.charCodeAt(0)), body); };   // a type's letters as bytes ("\xa9nam" is four)
const covr = box('covr', box('data', be(13), be(0), jpeg('m4a')));
const m4a = cat(box('ftyp', enc('M4A '), be(0), enc('isomM4A ')), box('mdat', new Uint8Array(1 << 20)), box('moov', box('mvhd', new Uint8Array(100)), box('udta', box('meta', be(0), box('hdlr', new Uint8Array(25)), box('ilst', box('\xa9nam', box('data', be(1), be(0), enc('Song'))), covr)))));
r = reader(m4a); got = await audioArt(r.read, m4a.length);
check(same(got?.bytes, jpeg('m4a')), 'MP4: the artwork in moov, after the sound');
check(r.asked < 70000 + 1000, `the boxes before it are stepped over by their headers (${r.asked} bytes read of ${m4a.length})`);

// Ogg (Vorbis): a comment METADATA_BLOCK_PICTURE (FLAC's picture block in base64) that runs across pages.
const flacPic = (pic) => cat(be(3), be(10), enc('image/jpeg'), be(0), be(1), be(1), be(24), be(0), be(pic.length), pic);
const b64 = Buffer.from(flacPic(cat(jpeg('ogg'), new Uint8Array(120000).fill(7)))).toString('base64');
const comment = (s) => cat(le(enc(s).length), enc(s));
const packet = cat(new Uint8Array([3]), enc('vorbis'), comment('hub test'), le(2), comment('TITLE=Song'), comment('METADATA_BLOCK_PICTURE=' + b64), new Uint8Array([1]));
const ogg = [];
const page = (payload, serial, last) => {   // one page: lacing values of 255, then the remainder
  const segs = [];
  let left = payload.length;
  while (left >= 255) { segs.push(255); left -= 255; }
  if (last) segs.push(left);
  return cat(enc('OggS'), new Uint8Array([0, 0]), new Uint8Array(8), le(serial), le(0), le(0), new Uint8Array([segs.length]), new Uint8Array(segs), payload);
};
ogg.push(page(cat(new Uint8Array([1]), enc('vorbis'), new Uint8Array(23)), 7, true));
for (let at = 0; at < packet.length; at += 255 * 200) { const part = packet.subarray(at, at + 255 * 200); ogg.push(page(part, 7, at + 255 * 200 >= packet.length)); }
const oggFile = cat(...ogg, audio);
r = reader(oggFile); got = await audioArt(r.read, oggFile.length);
check(got?.type === 'image/jpeg' && same(got.bytes.subarray(0, 12), jpeg('ogg').subarray(0, 12)) && got.bytes.length === jpeg('ogg').length + 120000, 'Ogg: a picture comment across pages, read further when it goes on');
check(r.asked < oggFile.length, `not the whole file (${r.asked} of ${oggFile.length})`);

// WAV with an "id3 " chunk after its data.
const wavData = new Uint8Array(200001);
const tag = cat(enc('ID3'), new Uint8Array([3, 0, 0]), safe(apic23(3, jpeg('wav')).length), apic23(3, jpeg('wav')));
const wav = cat(enc('RIFF'), le(0), enc('WAVE'), enc('fmt '), le(16), new Uint8Array(16), enc('data'), le(wavData.length), wavData, new Uint8Array(1), enc('id3 '), le(tag.length), tag);
got = await audioArt(reader(wav).read, wav.length);
check(same(got?.bytes, jpeg('wav')), 'WAV: an id3 chunk after the sound');

// AIFF with an "ID3 " chunk after its sound (lengths big-endian), the sound of odd length (a pad byte follows).
const aiff = cat(enc('FORM'), be(0), enc('AIFF'), enc('COMM'), be(18), new Uint8Array(18), enc('SSND'), be(wavData.length + 8), new Uint8Array(8), wavData, new Uint8Array(1), enc('ID3 '), be(tag.length), tag);
r = reader(aiff); got = await audioArt(r.read, aiff.length);
check(same(got?.bytes, jpeg('wav')) && r.asked < 70000, `AIFF: an ID3 chunk after the sound, the sound not read (${r.asked} bytes)`);
got = await audioArt(reader(aiff.subarray(0, aiff.length - tag.length - 8)).read, aiff.length - tag.length - 8);
check(got === null, 'AIFF with no tag: none');

// FLAC: its picture blocks before the sound; the front cover is taken, though a back cover comes first.
const nativePic = (kind, pic) => cat(be(kind), be(10), enc('image/jpeg'), be(0), new Uint8Array(16), be(pic.length), pic);
const block = (type, last, body) => cat(new Uint8Array([type | (last ? 0x80 : 0), body.length >> 16, (body.length >> 8) & 255, body.length & 255]), body);
const flac = cat(enc('fLaC'), block(0, false, new Uint8Array(34)), block(6, false, nativePic(4, jpeg('flac-back'))), block(6, true, nativePic(3, jpeg('flac-front'))), audio);
r = reader(flac); got = await audioArt(r.read, flac.length);
check(same(got?.bytes, jpeg('flac-front')) && r.asked < 70000, 'FLAC: the front cover, of two picture blocks');
const flacBig = cat(enc('fLaC'), block(0, false, new Uint8Array(34)), block(6, true, nativePic(0, big)), audio);
got = await audioArt(reader(flacBig).read, flacBig.length);
check(same(got?.bytes, big), 'FLAC: a picture past the first 64 KB read, and one that is not a front cover when it is the only one');
got = await audioArt(reader(cat(enc('fLaC'), block(0, true, new Uint8Array(34)), audio)).read, 400042);
check(got === null, 'FLAC with no picture: none');
// 28 November 2026: of two that are not the front cover, the first, not the last block's; a size learnt as it is read.
const flacTwo = cat(enc('fLaC'), block(0, false, new Uint8Array(34)), block(6, false, nativePic(4, jpeg('flac-a'))), block(6, true, nativePic(5, jpeg('flac-b'))), audio);
got = await audioArt(reader(flacTwo).read, flacTwo.length);
check(same(got?.bytes, jpeg('flac-a')), 'FLAC: of two pictures neither the front cover, the first');
{ const rr = reader(flac), known = { size: null }; got = await audioArt(async (s0, e) => { const b = await rr.read(s0, e); known.size = flac.length; return b; }, () => known.size); check(same(got?.bytes, jpeg('flac-front')), 'the file\'s length may be given as it becomes known'); }
// Ogg: two pictures, the front cover second: the front cover.
{
  const pic = (kind, tag) => 'METADATA_BLOCK_PICTURE=' + Buffer.from(cat(be(kind), be(10), enc('image/jpeg'), be(0), be(1), be(1), be(24), be(0), be(jpeg(tag).length), jpeg(tag))).toString('base64');
  const pk = cat(new Uint8Array([3]), enc('vorbis'), comment('hub'), le(2), comment(pic(4, 'ogg-back')), comment(pic(3, 'ogg-front')), new Uint8Array([1]));
  const two = cat(page(cat(new Uint8Array([1]), enc('vorbis'), new Uint8Array(23)), 9, true), page(pk, 9, true), audio);
  got = await audioArt(reader(two).read, two.length);
  check(same(got?.bytes, jpeg('ogg-front')), `Ogg: of two pictures, the front cover, though it comes second`);
}
check(await audioArt(reader(audio).read, audio.length) === null, 'no tag at all: none');
check(pictureType(enc('GIF89a')) === 'image/gif' && pictureType(enc('hello')) === '', 'a picture is known by its bytes');

// Markdown as blocks: front matter left out, a heading, a paragraph joined, a list, code, the first picture only.
const md = '---\ntags: [a]\n---\n# Functions and proofs\n\nA function **maps** each [element](x.md) of\none set to `one` of another.\n\n![diagram](img/f.png)\n![second](img/g.png)\n\n- injective\n- [x] surjective\n\n```c\nint f(int x) { return x; }\n```\n> quoted\n';
const bl = markdownPage(md);
check(bl[0]?.k === 'h1' && bl[0].t === 'Functions and proofs', 'markdown: the heading, without front matter');
check(bl[1]?.k === 'p' && bl[1].t === 'A function maps each element of one set to one of another.', `markdown: a paragraph's lines joined, its marks taken out (${bl[1]?.t})`);
check(bl.filter((b) => b.k === 'img').length === 1 && bl[2].src === 'img/f.png', 'markdown: the first picture, by its path as written');
check(bl.filter((b) => b.k === 'li').map((b) => b.t).join('|') === 'injective|surjective', 'markdown: list items, a task box left out');
check(bl.some((b) => b.k === 'code' && b.t === 'int f(int x) { return x; }') && bl.at(-1).k === 'quote', 'markdown: code and a quote');
check(markdownPage('x\n'.repeat(5000)).length < 5000 && markdownPage(('# h\n\n' + 'word '.repeat(100) + '\n\n').repeat(200)).length < 60, 'markdown: no more than fills a small page');
check(codePage('a\n'.repeat(500))[0].t.split('\n').length === 60, 'source: its first lines');

// Thumbnails hidden on one device and brought back on another: the later word on each target stands.
const hub = [{ target: 'a.mp3', ts: 10, off: true }, { target: 'B/', ts: 5, off: true }];
const phone = [{ target: 'a.mp3', ts: 20, off: false }, { target: 'B/', ts: 1, off: false }, { target: 'c.md', ts: 3, off: true }, { target: 'bad\u0007', ts: 1, off: true }, { target: 'd', off: 'yes' }];
const m = Object.fromEntries(mergeOff(hub, phone).map((x) => [x.target, x.off]));
check(m['a.mp3'] === false && m['B/'] === true && m['c.md'] === true && Object.keys(m).length === 3, `hidden thumbnails merged by when each was last changed (${JSON.stringify(m)})`);
check(validOff(null) === null && validOff([{ target: 'x', off: true }])[0].ts === 0, 'hidden thumbnails: a list or nothing, a missing time as 0');

// A folder's picture chosen on one device and changed on another: the later word on each folder stands; a pick outside
// its folder, a folder without its "/", is left out, as the server leaves it out.
const hubPicks = [{ folder: 'a/', pick: 'a/x.png', ts: 10 }, { folder: 'b/', pick: '*', ts: 5 }];
const phonePicks = [{ folder: 'a/', pick: '', ts: 20 }, { folder: 'b/', pick: 'b/y.jpg', ts: 1 }, { folder: 'c/', pick: 'd/z.png', ts: 30 }, { folder: 'e', pick: '' }, { folder: 'f/', pick: 'f/g/' }, { folder: 'h/', pick: 'h/i.mp3' }];
const mp = Object.fromEntries(mergePicks(hubPicks, phonePicks).map((x) => [x.folder, x.pick]));
check(mp['a/'] === '' && mp['b/'] === '*' && mp['h/'] === 'h/i.mp3' && Object.keys(mp).length === 3, `folder pictures merged by when each was last changed (${JSON.stringify(mp)})`);
check(validPicks('x') === null && validPicks([{ folder: 'a/', pick: '*' }])[0].ts === 0, 'folder pictures: a list or nothing, a missing time as 0');
check(pickOne([], 0.5) === undefined && pickOne(['a', 'b', 'c'], 0) === 'a' && pickOne(['a', 'b', 'c'], 0.999) === 'c' && pickOne(['a', 'b'], 1) === 'b', 'a picture at random: each of them, never past the end');

// A collection's documents in random order: every one once, the list given left as it was, each order possible.
const items = ['a', 'b', 'c', 'd'], firsts = new Set();
let allSame = true;
for (let i = 0; i < 200; i++) { const s = randomOrder(items); if ([...s].sort().join() !== 'a,b,c,d') allSame = false; firsts.add(s[0]); }
check(allSame && items.join() === 'a,b,c,d' && firsts.size === 4, `randomOrder: each once, the original untouched, any first (${[...firsts].join('')})`);
check(randomOrder([]).length === 0 && randomOrder(['x'], () => 0.999)[0] === 'x' && randomOrder(['a', 'b'], () => 1).length === 2, 'randomOrder: nothing, one, and a random number of 1 kept in bounds');

console.log(`${n - bad} of ${n} checks passed`);
process.exit(bad ? 1 : 0);
