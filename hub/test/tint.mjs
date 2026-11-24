// Your colour (hub/js/tint.js) in Node: a hex cleaned; from any colour, the colours the paper moves through stay close
// to it and on one side of the line, and every token drawn on them meets the bars of the themes for reading comfort
// (EVALUATION.md: text 7:1, secondary text, links, code and wrong 4.5:1, field edges and marks 3:1) against every one
// of them; the colour chosen is kept exactly unless text cannot read on it; the style sheet; the favourites.
//   node test/tint.mjs
import { cleanHex, tintTheme, tintCss, ratio, toOklch, weaveSvg, cleanFavourites, addFavourite, removeFavourite, FAVOURITES_MOST, DEFAULT } from '../js/tint.js';
let n = 0, bad = 0;
const check = (ok, what) => { n++; if (!ok) { bad++; console.log('FAIL  ' + what); } };
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

check(cleanHex('#FFFFB6') === '#ffffb6' && cleanHex(' fb6 ') === '#ffbb66' && cleanHex('abc') === '#aabbcc', 'a hex, with or without #, three or six digits, any case');
for (const v of ['', '#ffff', 'ggg', '#1234567', null, 7, 'red', 'url(x)']) check(cleanHex(v) === null, `not a hex: ${JSON.stringify(v)}`);
check(tintTheme('nonsense').hex === DEFAULT, 'nothing usable: the default colour');

// Colours across the whole range, the mid ones that cannot keep their own colour among them.
const colours = ['#ffffb6', '#ffd6a5', '#ffffff', '#000000', '#808080', '#ff0000', '#00ff00', '#0000ff', '#0047ab', '#1d163e', '#ff69b4', '#3a7d44', '#7f7f00', '#ff4500', '#c0c0c0', '#202020', '#e8e4f7', '#6a5acd'];
const bars = { ink: 7, muted: 4.5, accent: 4.5, quote: 4.5, 'c-kw': 4.5, 'c-str': 4.5, 'c-com': 4.5, 'c-num': 4.5, 'c-fn': 4.5, 'c-type': 4.5, ok: 4.5, bad: 4.5, wait: 4.5, warn: 3, 'field-edge': 3 };
for (const c of colours) {
  const t = tintTheme(c);
  const short = Object.entries(bars).flatMap(([k, bar]) => t.stops.map((s) => [k, ratio(t.tokens[k], s)]).filter(([, r]) => r < bar).map(([kk, r]) => `${kk} ${r.toFixed(2)}`));
  check(!short.length, `${c}: every token meets its bar on every colour the paper passes through${short.length ? ' (short: ' + short.slice(0, 4).join(', ') + ')' : ''}`);
  check(t.stops.length === 6 && t.stops[0] === t.base, `${c}: six colours, the first the one it moves around`);
  check(t.lifted || t.base === c, `${c}: kept exactly when text reads on it (${t.base})`);
  // Close to the colour: within a few degrees of hue and a little lightness of the base.
  const [L0, C0, h0] = toOklch(t.base);
  const far = t.stops.map(toOklch).filter(([L, C, h]) => Math.abs(L - L0) > 0.06 || (C0 > 0.04 && C > 0.02 && Math.min(Math.abs(h - h0), 360 - Math.abs(h - h0)) > 20));
  check(!far.length, `${c}: it moves only around the colour (${t.stops.join(' ')})`);
  check(t.light === (ratio('#000000', t.base) > ratio('#ffffff', t.base)), `${c}: dark text on a light paper, light on a dark (${t.light ? 'light' : 'dark'})`);
}
const red = tintTheme('#ff0000');
check(red.lifted && red.base !== '#ff0000', `a mid colour is lifted so text reads on it, and says so (${red.base})`);
check(tintTheme('#ffffff').stops.every((s) => s !== '#ffffff' || s === tintTheme('#ffffff').stops[0]) && new Set(tintTheme('#ffffff').stops).size > 3, 'white moves into its tints, not past white');
check(new Set(tintTheme('#ffffb6').stops).size === 6, 'a pale yellow moves through six colours');

// The style sheet.
const css = tintCss('#ffffb6');
check(css.includes('[data-theme="custom"]') && css.includes('--own: #ffffb6;') && css.includes('--paper: var(--own);') && /@keyframes ownDrift \{ 0\.00% \{ --own: #ffffb6; \}/.test(css) && css.includes('100% { --own: #ffffb6; }'), 'the sheet: the tokens, the colour where nothing moves, and the drift through its colours and back');
check(!/[<>]/.test(css.replace(/url\("data:image\/svg\+xml,[^"]*"\)/, '')) && /url\("data:image\/svg\+xml,%3Csvg/.test(css), 'the cloth is one quoted data address, and nothing else in the sheet can close it');
check(css === tintCss('#FFFFB6') && tintCss('<style>') === tintCss(DEFAULT), 'only a cleaned colour reaches the sheet');
check(weaveSvg('#2b2410').includes('stitchTiles="stitch"') && weaveSvg('</svg><script>').includes('values="0 0 0 0 0.000'), 'the cloth: tiles that meet, in the ink\'s colour (a colour that is not one: black)');

// Favourites.
check(eq(cleanFavourites(['#ABC', 'aabbcc', 'nope', '#ffffb6', 3]), ['#aabbcc', '#ffffb6']), 'favourites: cleaned, each once');
check(eq(addFavourite(['#aabbcc', '#ffffb6'], '#FFFFB6'), ['#ffffb6', '#aabbcc']), 'one added again moves to the front, once');
check(eq(addFavourite(['#aabbcc'], 'x'), ['#aabbcc']), 'nothing added that is not a colour');
check(eq(removeFavourite(['#aabbcc', '#ffffb6'], 'AABBCC'), ['#ffffb6']), 'one taken out');
const many = Array.from({ length: 40 }, (_, i) => '#' + (0x100000 + i * 997).toString(16));
check(addFavourite(many, '#123456').length === FAVOURITES_MOST && addFavourite(many, '#123456')[0] === '#123456', `at most ${FAVOURITES_MOST}, the newest kept`);

console.log(`${n - bad} of ${n} passed`);
process.exit(bad ? 1 : 0);
