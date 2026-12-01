// Scanning (hub/js/scan.js) in Node: the PDF made of pages and the words recognised on them, read back by PDF.js as a
// reader would. The words must be the text of the page, in order, each where its box was in the picture and as wide;
// a page with no words a picture alone; the JPEG put in byte for byte; and Tesseract's TSV read into words and lines.
// Then (5 November 2026) a scan read back for editing (readScan): its recipe and photos as taken embedded, PDF.js
// unbothered by them, a scan made before recipes (PR 35) read from its own layout, any other PDF refused; an edit that
// moves and removes pages copies them byte for byte with their words; and the clean-up modes on pixels.
//   node test/scan.mjs
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { makePdf, wordsOfTsv, winAnsi, readScan, scanToPdf, cleanUp, otsu, wordsOfContents, RECIPE, scanLooks, sharpen } from '../js/scan.js';
const here = dirname(fileURLToPath(import.meta.url));
const pdfjs = await import(pathToFileURL(join(here, '../node_modules/pdfjs-dist/legacy/build/pdf.mjs')).href);
let n = 0, bad = 0;
const check = (ok, what) => { n++; if (!ok) { bad++; console.log('FAIL  ' + what); } };

// A 40 × 60 JPEG (made with Pillow), standing in for a photo of a page.
const JPEG = Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDABALDA4MChAODQ4SERATGCgaGBYWGDEjJR0oOjM9PDkzODdASFxOQERXRTc4UG1RV19iZ2hnPk1xeXBkeFxlZ2P/2wBDARESEhgVGC8aGi9jQjhCY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2P/wAARCAA8ACgDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDuKKKKkAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKAP//Z', 'base64');

const tsv = ['level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext',
  '1\t1\t0\t0\t0\t0\t0\t0\t40\t60\t-1\t',
  '4\t1\t1\t1\t1\t0\t4\t10\t30\t6\t-1\t',
  '5\t1\t1\t1\t1\t1\t4\t10\t12\t6\t91.5\tHello,',
  '5\t1\t1\t1\t1\t2\t20\t11\t14\t5\t88\tworld',
  '4\t1\t1\t1\t2\t0\t4\t30\t28\t6\t-1\t',
  '5\t1\t1\t1\t2\t1\t4\t30\t28\t6\t40\t“café”',
  '5\t1\t1\t1\t2\t2\t30\t30\t2\t6\t95\t '].join('\n');
const { words } = wordsOfTsv(tsv);
check(words.length === 3 && words[0].text === 'Hello,' && words[1].lineBox.y === 10 && words[2].lineBox.y === 30, `TSV: the words with text, each with its line's box (${JSON.stringify(words.map((w) => w.text))})`);
check(winAnsi('“café”—€ж').join(',') === [0x93, 0x63, 0x61, 0x66, 0xe9, 0x94, 0x97, 0x80, 0x3f].join(','), 'WinAnsi: quotes, accents, dash and euro at their places, anything else "?"');

const jpeg = new Blob([JPEG], { type: 'image/jpeg' });
const blob = makePdf([{ jpeg, width: 40, height: 60, words }, { jpeg, width: 60, height: 40 }], { title: 'Scan test' });
const bytes = new Uint8Array(await blob.arrayBuffer());
check(Buffer.from(bytes).indexOf(JPEG) > 0, 'the JPEG is in the PDF byte for byte');
const doc = await pdfjs.getDocument({ data: bytes, standardFontDataUrl: join(here, '../node_modules/pdfjs-dist/standard_fonts/'), verbosity: 0 }).promise;
check(doc.numPages === 2, `two pages (${doc.numPages})`);
const meta = await doc.getMetadata();
check(meta.info.Title === 'Scan test', `the title (${meta.info.Title})`);
const p1 = await doc.getPage(1), p2 = await doc.getPage(2);
const [, , W1, H1] = p1.view, [, , W2, H2] = p2.view;
check(Math.abs(W1 - 612) < 0.01 && Math.abs(H1 - 918) < 0.01, `a portrait page is 612 pt wide, the picture's shape (${W1} × ${H1})`);
check(Math.abs(H2 - 612) < 0.01 && Math.abs(W2 - 918) < 0.01, `a landscape page is 612 pt high (${W2} × ${H2})`);
const t1 = await p1.getTextContent(), items = t1.items.filter((i) => i.str.trim());
check(items.map((i) => i.str).join(' ') === 'Hello, world “café”', `the words are the page's text, in order (${JSON.stringify(items.map((i) => i.str))})`);
const k = 612 / 40;   // points per pixel
const near = (a, b, tol) => Math.abs(a - b) <= tol;
const geo = items.map((it, i) => ({ x: it.transform[4], w: it.width, want: words[i] }));
check(geo.every((g) => near(g.x, g.want.x * k, 0.5) && near(g.w, g.want.w * k, 1)), `each word starts where its box does and is as wide (${JSON.stringify(geo.map((g) => [Math.round(g.x), Math.round(g.want.x * k), Math.round(g.w), Math.round(g.want.w * k)]))})`);
const y = items[0].transform[5], lineFoot = H1 - (10 + 6) * k;
check(y > lineFoot && y < lineFoot + 6 * k * 0.5, `the first line's baseline is just above its foot (${Math.round(y)}, foot ${Math.round(lineFoot)})`);
const ops = await p1.getOperatorList();
check(ops.fnArray.includes(pdfjs.OPS.paintImageXObject), 'the page draws its picture');
const t2 = await p2.getTextContent();
check(t2.items.filter((i) => i.str.trim()).length === 0, 'a page with no words has no text');
await doc.destroy();

// ---- read back for editing ----
const near2 = (a, b) => Math.abs(a - b) < 0.05;
const sameWords = (a, b) => a.length === b.length && a.every((w, i) => w.text === b[i].text && near2(w.x, b[i].x) && near2(w.w, b[i].w) && near2(w.lineBox.y, b[i].lineBox.y) && near2(w.lineBox.h, b[i].lineBox.h));
const bytesOf = async (b) => Buffer.from(await b.arrayBuffer());
// A scan made before recipes (the PDF above): its pages, JPEGs and words come back from its own layout.
const old = await readScan(blob);
check(old && old.recipe === null && old.title === 'Scan test' && old.pages.length === 2, `a scan made before recipes is read back (${old && JSON.stringify({ recipe: old.recipe, title: old.title, pages: old.pages.length })})`);
check(old && (await bytesOf(old.pages[0].jpeg)).equals(JPEG) && old.pages[0].width === 40 && old.pages[1].width === 60, 'its pages\' JPEGs are cut out of the file byte for byte, with their sizes');
check(old && sameWords(old.pages[0].words, words.filter((w) => winAnsi(w.text).length)) && old.pages[1].words.length === 0, `its words come back where they were (${old && JSON.stringify(old.pages[0].words.map((w) => [w.text, +w.x.toFixed(2), +w.w.toFixed(2)]))})`);
check(old && old.pages[0].ocr === true && old.pages[1].ocr === false && old.pages[0].clean === 'scan' && old.pages[0].original === null, 'without a recipe: read where it has words, cleaned up as a scan, no photo as taken');

// With a recipe and a photo as taken.
const photo = new Blob([Buffer.concat([JPEG, Buffer.from('photo')])], { type: 'image/jpeg' });
const recipe = { v: 1, keep: true, pages: [{ turn: 90, clean: 'bw', ocr: true, confidence: 61, original: 'original-0001.jpg' }, { turn: 0, clean: 'none', ocr: false, confidence: null, original: 'page' }] };
const made = makePdf([{ jpeg, width: 40, height: 60, words }, { jpeg, width: 60, height: 40 }], { title: 'With recipe', files: [{ name: RECIPE, blob: JSON.stringify(recipe), type: 'application/json' }, { name: 'original-0001.jpg', blob: photo, type: 'image/jpeg' }] });
const madeBytes = new Uint8Array(await made.arrayBuffer());
const doc2 = await pdfjs.getDocument({ data: madeBytes.slice(), verbosity: 0 }).promise;
const att = await doc2.getAttachments();
check(doc2.numPages === 2 && (await (await doc2.getPage(1)).getTextContent()).items.filter((i) => i.str.trim()).map((i) => i.str).join(' ') === 'Hello, world “café”', 'with files embedded, PDF.js reads the pages and their words as before');
check(att && Object.keys(att).sort().join() === ['cs-learning-scan.json', 'original-0001.jpg'].join(), `PDF.js sees the embedded files as attachments (${att && Object.keys(att)})`);
await doc2.destroy();
const back = await readScan(made);
check(back && back.recipe?.v === 1 && back.pages.length === 2, 'a scan with a recipe is read back with it');
const [b1, b2] = back?.pages || [];
check(b1 && b1.turn === 90 && b1.clean === 'bw' && b1.ocr === true && b1.confidence === 61, `the first page's settings from the recipe (${b1 && JSON.stringify({ turn: b1.turn, clean: b1.clean, ocr: b1.ocr, confidence: b1.confidence })})`);
check(b1 && b1.original && (await bytesOf(b1.original)).equals(await bytesOf(photo)), 'the first page\'s photo as taken comes back byte for byte');
check(b2 && b2.original === b2.jpeg && b2.clean === 'none' && b2.ocr === false, 'a page that is its own photo as taken gives its JPEG as the original');

// Not a scan of this hub's: another producer, a damaged file, not a PDF.
const other = makePdf([{ jpeg, width: 40, height: 60 }], { producer: 'Someone else' });
check((await readScan(other)) === null, 'a PDF from another producer is not taken for a scan');
check((await readScan(new Blob([madeBytes.slice(0, madeBytes.length - 40)]))) === null, 'a cut-off file is not taken for a scan');
check((await readScan(new Blob(['hello world, this is not a PDF at all, it is just text to be long enough']))) === null, 'nor is a text file');

// How each page was cleaned up, read from the recipe alone (scanLooks, 1 December 2026), counting what is read: the
// reader draws a page as photographed as it is, sharpened, never in the theme's colours.
const reads = (b) => { const got = { n: 0, bytes: 0 }; const dec = new TextDecoder('latin1'); return { got, text: async (a, z) => { got.n++; got.bytes += z - a; return dec.decode(await b.slice(a, z).arrayBuffer()); } }; };
const rm = reads(made), looksMade = await scanLooks(made.size, rm.text);
check(looksMade?.join() === 'bw,none', `scanLooks: each page's clean-up from the recipe (${looksMade})`);
check(rm.got.n <= 10 && rm.got.bytes < 40000, `scanLooks reads only a few small pieces, never the pictures (${rm.got.n} reads, ${rm.got.bytes} bytes of ${made.size})`);
check((await scanLooks(blob.size, reads(blob).text))?.join() === 'scan,scan', 'scanLooks: a scan from before recipes was cleaned up on every page');
check((await scanLooks(other.size, reads(other).text)) === null, 'scanLooks: another producer\'s PDF is none of the hub\'s');
check((await scanLooks(madeBytes.length - 40, reads(new Blob([madeBytes.slice(0, madeBytes.length - 40)])).text)) === null, 'scanLooks: a cut-off file is none either');

// An edit that moves and removes pages, keeping the photos as taken: no page is decoded (there is no canvas in Node),
// each is copied byte for byte with its words, and the recipe follows.
const three = makePdf([{ jpeg, width: 40, height: 60, words }, { jpeg: photo, width: 60, height: 40 }, { jpeg, width: 40, height: 40 }], { title: 'Three', files: [{ name: RECIPE, type: 'application/json', blob: JSON.stringify({ v: 1, keep: true, pages: [{ turn: 0, clean: 'scan', ocr: true, confidence: 90, original: 'original-0001.jpg' }, { turn: 0, clean: 'none', ocr: false, original: 'page' }, { turn: 0, clean: 'scan', ocr: false, original: null }] }) }, { name: 'original-0001.jpg', blob: photo, type: 'image/jpeg' }] });
const r3 = await readScan(three);
const order = [r3.pages[1], r3.pages[0]];   // the third taken out, the first two swapped
const edited = await scanToPdf(order.map((p) => ({ ...p, was: { turn: p.turn, clean: p.clean, ocr: p.ocr } })), { title: 'Three', keep: true });
check(edited.pages === 2 && edited.from.join() === '1,0' && edited.weaker.length === 0, `the edit made two pages from pages 2 and 1 (${edited.from})`);
const e = await readScan(edited.pdf);
check(e && (await bytesOf(e.pages[0].jpeg)).equals(await bytesOf(photo)) && (await bytesOf(e.pages[1].jpeg)).equals(JPEG), 'each page\'s JPEG is copied as it was, in the new order');
check(e && sameWords(e.pages[1].words, r3.pages[0].words) && e.pages[0].words.length === 0 && e.pages[1].confidence === 90, 'the words go with their page, not read again');
check(e && e.pages[0].original === e.pages[0].jpeg && e.pages[1].original && (await bytesOf(e.pages[1].original)).equals(await bytesOf(photo)), 'and so does each photo as taken');
const lighter = await scanToPdf([{ ...r3.pages[2], clean: 'none', was: { turn: 0, clean: 'scan', ocr: false } }], { keep: true });
check(lighter.weaker.join() === '1' && (await bytesOf((await readScan(lighter.pdf)).pages[0].jpeg)).equals(JPEG), 'a page with no photo as taken, asked to be cleaned up less, is said and left as it was');
const dropped = await scanToPdf([{ ...r3.pages[0], was: { turn: 0, clean: 'scan', ocr: true } }], { keep: false });
check((await readScan(dropped.pdf)).pages[0].original === null, 'without "keep", the photos as taken are left out');

// Words written into a page and read back by the inverse of the writer.
check(sameWords(wordsOfContents('/F1 10 Tf 100 Tz 1 0 0 1 5 7 Tm <41> Tj', 612, 792), wordsOfContents('/F1 10 Tf 100 Tz 1 0 0 1 5 7 Tm <41> Tj', 612, 792)) && wordsOfContents('nothing here', 10, 10).length === 0, 'wordsOfContents reads only the writer\'s lines');

// ---- the clean-up on pixels ----
const fake = (vals) => { const data = new Uint8ClampedArray(vals.length * 4); vals.forEach((v, i) => { data.set(v, i * 4); data[i * 4 + 3] = 255; }); const img = { data }; return { img, getImageData: () => img, putImageData() {} }; };
const pixels = [];
for (let i = 0; i < 100; i++) pixels.push(i < 15 ? [40, 30, 20] : i < 20 ? [120, 110, 100] : [215, 205, 185]);   // ink, a pale stroke, yellowish paper
const g1 = fake(pixels); cleanUp(g1, 10, 10, 'none');
check(g1.img.data[0] === 40 && g1.img.data[1] === 30, '"none" leaves the pixels');
const g2 = fake(pixels); cleanUp(g2, 10, 10, 'scan');
const grey = [...g2.img.data].filter((_, i) => i % 4 === 0), same = [...g2.img.data].every((v, i) => i % 4 === 3 || v === g2.img.data[i - (i % 4)]);
check(same && grey[0] === 0 && grey[99] === 255 && grey[17] > 0 && grey[17] < 255, `"scan": greyscale, ink black, paper white, the pale stroke grey (${grey[0]}, ${grey[17]}, ${grey[99]})`);
const g3 = fake(pixels); cleanUp(g3, 10, 10, 'bw');
const bw = [...g3.img.data].filter((_, i) => i % 4 === 0);
check(bw.every((v) => v === 0 || v === 255) && bw[0] === 0 && bw[99] === 255, '"bw": every pixel black or white');
cleanUp(fake(pixels), 10, 10, true);   // the older true still means "scan"
// Sharpening a page as photographed: flat paper unchanged, an edge made steeper, the frame's edge left.
const edge = []; for (let i = 0; i < 25; i++) edge.push((i % 5) < 2 ? [60, 60, 60] : [200, 190, 180]);
const g4 = fake(edge); sharpen(g4, 5, 5);
const at = (x, yy, c = 0) => g4.img.data[(yy * 5 + x) * 4 + c];
check(at(0, 2) === 60 && at(4, 2) === 200 && at(4, 2, 2) === 180, `sharpen leaves the frame's edge and flat paper (${at(0, 2)}, ${at(4, 2)})`);
check(at(1, 2) < 60 && at(2, 2) > 200 && at(3, 2) === 200, `sharpen steepens an edge: the dark side darker, the light side lighter (${at(1, 2)}, ${at(2, 2)}, ${at(3, 2)})`);
const hist = new Float64Array(256); hist[20] = 30; hist[220] = 70;
const t = otsu(hist, 100);
check(t >= 20 && t < 220, `Otsu splits two levels between them (${t})`);
console.log(`scan: ${n - bad} of ${n} checks ok`);
if (bad) process.exit(1);
