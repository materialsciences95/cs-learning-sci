// Pictures written into a markdown document (hub/js/pictures.js) in Node: which are lifted out of the text and what is
// left in their place, their bytes from where they were, and their size from their first bytes. That only the ones near
// the screen are drawn is checked in the browser (test/browser.mjs, "pictures written into a document").
//   node test/pictures.mjs
import { liftPictures, placeOf, pictureBytes, pictureSize, sizeOf, PLACE } from '../js/pictures.js';
let n = 0, bad = 0;
const check = (ok, what) => { n++; if (!ok) { bad++; console.log('FAIL  ' + what); } };
const eq = (got, want, what) => check(JSON.stringify(got) === JSON.stringify(want), `${what}\n   got:  ${JSON.stringify(got)}\n   want: ${JSON.stringify(want)}`);
const b64 = (bytes) => Buffer.from(bytes).toString('base64');

// Pictures by their first bytes, then filler: enough for a size, and long enough to be lifted.
const be = (v, n) => Array.from({ length: n }, (_, i) => (v >>> (8 * (n - 1 - i))) & 255), le = (v, n) => be(v, n).reverse();
const fill = (head, size = 6000) => Uint8Array.from([...head, ...Array.from({ length: size - head.length }, (_, i) => (i * 7) & 255)]);
const png = (w, h) => fill([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, ...be(w, 4), ...be(h, 4)]);
const gif = (w, h) => fill([71, 73, 70, 56, 57, 97, ...le(w, 2), ...le(h, 2)]);
const bmp = (w, h) => fill([0x42, 0x4d, ...le(0, 12), ...le(40, 4), ...le(w, 4), ...le(h, 4)]);
// A JPEG as a browser's canvas writes it (JFIF, two tables, then the frame), and one with `before` bytes of a camera's in front.
const jpeg = (w, h, before = 0, sof = 0xc0) => fill([0xff, 0xd8, 0xff, 0xe0, 0, 16, ...Array(14).fill(0), ...(before ? [0xff, 0xe1, ...be(before + 2, 2), ...Array(before).fill(1)] : []),
  0xff, 0xdb, 0, 67, ...Array(65).fill(2), 0xff, 0xc4, 0, 5, 0, 0, 0, 0xff, sof, 0, 17, 8, ...be(h, 2), ...be(w, 2), 3], before + 6000);

eq(pictureSize(png(1280, 720)), { w: 1280, h: 720 }, 'a PNG says its size');
eq(pictureSize(gif(300, 200)), { w: 300, h: 200 }, 'a GIF says its size');
eq(pictureSize(bmp(64, 36)), { w: 64, h: 36 }, 'a BMP says its size');
eq(pictureSize(bmp(64, -36 >>> 0)), { w: 64, h: 36 }, 'a BMP written top down (its height below zero) says its size');
eq(pictureSize(jpeg(1280, 720)), { w: 1280, h: 720 }, 'a JPEG says its size, after its tables');
eq(pictureSize(jpeg(640, 360, 0, 0xc2)), { w: 640, h: 360 }, 'a progressive JPEG too');
eq(pictureSize(jpeg(1280, 720).subarray(0, 60)), null, 'a JPEG cut before its frame says none');
eq(pictureSize(Uint8Array.from([1, 2, 3, 4, 5, 6, 7, 8])), null, 'bytes of no picture say none');
eq(pictureSize(new Uint8Array(0)), null, 'nothing says none');

// A transcript as page capture writes it: the frames named in the text, their bytes at the file's end.
const frames = [jpeg(1280, 720), png(800, 600), jpeg(4000, 3000, 20000)];
const types = ['jpeg', 'png', 'jpg'];
const icon = b64(png(8, 6).subarray(0, 90));
const md = `# A lecture\n\n![The video at 0:00][frame-1]\n\n[0:00](https://example.com/v?t=0) Words.\n\n---\n\n![inline](data:image/png;base64,${b64(frames[1])})\n\n<img src="data:image/jpg;base64,${b64(frames[2])}" alt="raw">\n\n![icon](data:image/png;base64,${icon}) ![drawing](data:image/svg+xml;base64,${b64(fill([60], 6000))})\n\n[frame-1]: data:image/jpeg;base64,${b64(frames[0])}\n`;
const { text, pics } = liftPictures(md);
eq(pics.length, 3, 'three pictures are lifted: one named at the end, one in a picture\'s brackets, one in HTML');
eq(pics.map((x) => x.type), ['image/png', 'image/jpeg', 'image/jpeg'], 'in the order they are written, each of its kind (jpg is jpeg)');
check(text.length < 13000 && !frames.some((f) => text.includes(b64(f).slice(0, 200))), 'none of their base64 is left in the text');
check(text.includes(`![inline](${PLACE}0)`) && text.includes(`<img src="${PLACE}1" alt="raw">`) && text.includes(`[frame-1]: ${PLACE}2\n`), 'each leaves a short address where it was');
check(text.includes(`data:image/png;base64,${icon})`), 'a small one stays as it is written');
check(text.includes('data:image/svg+xml;base64,'), 'an SVG stays as it is written');
check(text.startsWith('# A lecture\n\n![The video at 0:00][frame-1]\n\n[0:00](https://example.com/v?t=0) Words.'), 'the words are as they were');
eq([placeOf(PLACE + '0'), placeOf(PLACE + '12'), placeOf('#hub-picture-x'), placeOf('a.png'), placeOf(''), placeOf(null)], [0, 12, -1, -1, -1, -1], 'which picture an address is, and that any other is none');
const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
check(same(pictureBytes(md, pics[0]), frames[1]) && same(pictureBytes(md, pics[1]), frames[2]) && same(pictureBytes(md, pics[2]), frames[0]), 'each picture\'s bytes are those written');
check(same(pictureBytes(md, pics[2], 100), frames[0].subarray(0, 102)), 'its first bytes alone: a whole number of threes');
check(same(pictureBytes(md, pics[0], 1e9), frames[1]), 'asked for more than there is: all of it');
eq(pics.map((x) => sizeOf(md, x)), [{ w: 800, h: 600 }, { w: 4000, h: 3000 }, { w: 1280, h: 720 }], 'the size of each, a camera\'s JPEG (20 KB in front of its frame) from further in');
eq(sizeOf('data:image/png;base64,@@@@', { type: 'image/png', at: 22, end: 26 }), null, 'what is not base64 has no size, and nothing is thrown');

const plain = '# Words\n\n![a](a.png) and `;base64,` in passing.\n';
check(liftPictures(plain).text === plain && liftPictures(plain).pics.length === 0, 'a text with no picture written into it is given back as it is');
eq(liftPictures(md, 1e6).pics.length, 0, 'nothing shorter than asked is lifted');
// As large as the largest seen (15 MB), in well under a second.
const big = '# Big\n\n' + Array.from({ length: 120 }, (_, i) => `![f][frame-${i}]\n\nWords.\n`).join('\n') + '\n' + Array.from({ length: 120 }, (_, i) => `[frame-${i}]: data:image/jpeg;base64,${b64(jpeg(1280, 720, 0, 0xc0)).repeat(16)}`).join('\n') + '\n';
const t0 = Date.now(), lifted = liftPictures(big);
check(lifted.pics.length === 120 && lifted.text.length < 8000 && Date.now() - t0 < 2000, `120 frames lifted out of ${(big.length / 1e6).toFixed(0)} MB of text (${Date.now() - t0} ms)`);

console.log(bad ? `FAIL: ${bad} of ${n}` : `PASS: ${n} checks (pictures written into a document)`);
process.exit(bad ? 1 : 0);
