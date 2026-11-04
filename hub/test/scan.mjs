// Scanning (hub/js/scan.js) in Node: the PDF made of pages and the words recognised on them, read back by PDF.js as a
// reader would. The words must be the text of the page, in order, each where its box was in the picture and as wide;
// a page with no words a picture alone; the JPEG put in byte for byte; and Tesseract's TSV read into words and lines.
//   node test/scan.mjs
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { makePdf, wordsOfTsv, winAnsi } from '../js/scan.js';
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
console.log(`scan: ${n - bad} of ${n} checks ok`);
if (bad) process.exit(1);
