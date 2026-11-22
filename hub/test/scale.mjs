// One scale for the sizes in the page's stylesheet (REVIEW.md 132): every padding, margin and gap, every text size and
// every corner in hub/index.html's <style> is a value of the scale written at its top, so that things meant to look
// alike do. It reads the file and nothing else: no server, no browser.
//
//   npm run test:scale
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const html = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'index.html'), 'utf8');
const css = html.slice(html.indexOf('<style>'), html.indexOf('</style>'));
const SPACE = new Set([0, 1, 2, 4, 6, 8, 10, 12, 14, 16, 20, 24, 32]);   // and 40 or more: a measure of the layout
const TEXT = new Set([12, 13, 14, 15, 16, 18, 20, 22, 24, 28, 32]);       // and 100 or more: a sign drawn large
const CORNER = new Set([0, 18, 22, 40, 999]);                               // the note box's own, a sheet's foot, a pill; the rest are tokens
const lineOf = (i) => css.slice(0, i).split('\n').length + html.slice(0, html.indexOf('<style>')).split('\n').length - 1;
const off = [];
const each = (re, sizes, ok, what) => {
  for (const m of css.matchAll(re)) for (const v of sizes(m[1])) if (!ok(Math.abs(v))) off.push(`line ${lineOf(m.index)}: ${what} ${v}px in "${m[0].trim().slice(0, 70)}"`);
};
const pxs = (s0) => [...s0.replace(/calc\(.*\)/g, '').matchAll(/(?<![\w.])(-?\d+(?:\.\d+)?)px/g)].map((x) => Number(x[1]));   // what is worked out (calc) is a measure, not a size chosen
each(/(?:padding|margin|gap|row-gap|column-gap)(?:-[a-z]+)*:\s*([^;}]+)/g, pxs, (v) => SPACE.has(v) || v >= 40, 'space');
each(/font-size:\s*([^;}]+)/g, pxs, (v) => TEXT.has(v) || v >= 100, 'text');
each(/\bfont:\s*([^;}]+)/g, (s) => pxs(s).slice(0, 1), (v) => TEXT.has(v) || v >= 100, 'text');
each(/border(?:-[a-z]+)*-radius:\s*([^;}]+)/g, pxs, (v) => CORNER.has(v), 'corner');
// A text size in rem is off the scale whatever it comes to (the scale is px, or em that follows the text around it):
// .62rem slipped past the px check once (22 November 2026).
for (const m of css.matchAll(/(?:font-size|\bfont):\s*([^;}]+)/g)) if (/(?<![\w.])\d*\.?\d+rem\b/.test(m[1].replace(/calc\(.*\)/g, ''))) off.push(`line ${lineOf(m.index)}: text in rem in "${m[0].trim().slice(0, 70)}"`);
for (const t of ['--r-xs', '--r-ctl', '--r-box', '--r-card', '--r-panel']) if (!new RegExp(`:root \\{[^}]*${t}:`).test(css)) off.push(`${t} is not set on :root`);
if (off.length) { console.log(off.join('\n')); console.log(`FAIL: ${off.length} sizes off the scale (hub/index.html, the comment at the top of its styles)`); process.exit(1); }
console.log('ok    every space, text size and corner in the stylesheet is on the scale');
