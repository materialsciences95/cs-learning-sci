// Your colour (hub/js/tint.js) in Node: a hex cleaned; from any colour, the colours the paper moves through stay close
// to it and on one side of the line, and every token drawn on them meets the bars of the themes for reading comfort
// (EVALUATION.md: text 7:1, secondary text, links, code and wrong 4.5:1, field edges and marks 3:1) against every one
// of them; the colour chosen is kept exactly unless text cannot read on it; the style sheet; the favourites.
//   node test/tint.mjs
import { cleanHex, tintTheme, tintCss, ratio, toOklch, drapeSlope, drawDrape, drapeAlphas, DRAPE_STRENGTH, bloomAt, POP_TURN, POP_LEEWAY, POP_BAR, cleanFavourites, addFavourite, removeFavourite, FAVOURITES_MOST, DEFAULT } from '../js/tint.js';
let n = 0, bad = 0;
const check = (ok, what) => { n++; if (!ok) { bad++; console.log('FAIL  ' + what); } };
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
// What the reader shows, worked out here rather than by tint.js: the cloth is a canvas over the whole page, so a colour
// and its paper are both under the same layer (black at the shadow's most; white at the light's, or the glow's sheen
// at its most, alone and with a shadow under it). A pair's contrast is measured as seen.
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const hex = (c) => '#' + c.map((x) => Math.round(Math.min(255, Math.max(0, x))).toString(16).padStart(2, '0')).join('');
const over = (x, g, a) => hex(rgb(x).map((v, i) => v * (1 - a) + rgb(g)[i] * a));
function layersOf(t) {
  const [d, l] = drapeAlphas(t.light), out = [null, ['#000000', d]];
  if (!t.glow) out.push(['#ffffff', l]);
  else for (const g of [t.glow.a, t.glow.mid, t.glow.b]) { const both = t.glow.most + d * (1 - t.glow.most); out.push([g, t.glow.most], [hex(rgb(g).map((v) => (v * t.glow.most) / both)), both]); }
  return out;
}
const lowest = (t, colour) => Math.min(...t.stops.flatMap((p) => layersOf(t).map((L) => (L ? ratio(over(colour, ...L), over(p, ...L)) : ratio(colour, p)))));

check(cleanHex('#FFFFB6') === '#ffffb6' && cleanHex(' fb6 ') === '#ffbb66' && cleanHex('abc') === '#aabbcc', 'a hex, with or without #, three or six digits, any case');
for (const v of ['', '#ffff', 'ggg', '#1234567', null, 7, 'red', 'url(x)']) check(cleanHex(v) === null, `not a hex: ${JSON.stringify(v)}`);
check(tintTheme('nonsense').hex === DEFAULT, 'nothing usable: the default colour');

// Colours across the whole range, the mid ones that cannot keep their own colour among them.
const colours = ['#ffffb6', '#ffd6a5', '#ffffff', '#000000', '#808080', '#ff0000', '#00ff00', '#0000ff', '#0047ab', '#1d163e', '#ff69b4', '#3a7d44', '#7f7f00', '#ff4500', '#c0c0c0', '#202020', '#e8e4f7', '#6a5acd'];
const bars = { ink: 7, muted: 4.5, accent: 4.5, quote: 4.5, 'c-kw': 4.5, 'c-str': 4.5, 'c-com': 4.5, 'c-num': 4.5, 'c-fn': 4.5, 'c-type': 4.5, ok: 4.5, bad: 4.5, wait: 4.5, warn: 3, 'field-edge': 3 };
for (const c of colours) {
  const t = tintTheme(c);
  const short = Object.entries(bars).map(([k, bar]) => [k, lowest(t, t.tokens[k]), bar]).filter(([, r, bar]) => r < bar).map(([k, r]) => `${k} ${r.toFixed(2)}`);
  check(!short.length, `${c}: every token meets its bar on every colour the paper passes through, under the cloth's folds too${short.length ? ' (short: ' + short.slice(0, 4).join(', ') + ')' : ''}`);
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
check(!/[<>]/.test(css), 'nothing in the sheet can close its <style>');
check(css === tintCss('#FFFFB6') && tintCss('<style>') === tintCss(DEFAULT), 'only a cleaned colour reaches the sheet');

// The cloth: folds, each a shadow beside a light, moving slowly; never stronger than the colours were measured under.
const slopes = [];
for (let y = 0; y < 900; y += 30) for (let x = 0; x < 1400; x += 20) slopes.push(drapeSlope(x, y, 17));
check(slopes.every((s) => s >= -1 && s <= 1) && Math.min(...slopes) < -0.6 && Math.max(...slopes) > 0.6, `the slope runs from a face turned away to one turned to the light (${Math.min(...slopes).toFixed(2)} to ${Math.max(...slopes).toFixed(2)})`);
// Broad folds: across a phone's width the light changes side only a few times, and no step of 12 px jumps.
let turns = 0, jump = 0;
for (let x = 12; x < 390; x += 12) { const a = drapeSlope(x - 12, 200, 5), b = drapeSlope(x, 200, 5); if (Math.sign(a) !== Math.sign(b)) turns++; jump = Math.max(jump, Math.abs(a - b)); }
check(turns >= 1 && turns <= 6 && jump < 0.5, `folds wide enough to be cloth, not a weave (${turns} turns across 390 px, the largest step ${jump.toFixed(2)})`);
// Slow: in a tenth of a second (a frame) a point hardly changes; in a minute the folds have moved.
const still = Math.max(...[0, 300, 700].map((x) => Math.abs(drapeSlope(x, 300, 40.1) - drapeSlope(x, 300, 40))));
const later = Math.max(...[0, 150, 300, 450, 600, 750].map((x) => Math.abs(drapeSlope(x, 300, 100) - drapeSlope(x, 300, 40))));
check(still < 0.02 && later > 0.3, `it moves slowly (${still.toFixed(3)} in a frame, ${later.toFixed(2)} in a minute)`);
const w = 40, h = 30, px = drawDrape(new Uint8ClampedArray(w * h * 4), w, h, 12, 9, true);
const [dk, lt] = drapeAlphas(true), alphas = [], greys = new Set();
for (let k = 0; k < px.length; k += 4) { alphas.push(px[k + 3]); greys.add(px[k] + ',' + px[k + 1] + ',' + px[k + 2]); }
check(Math.max(...alphas) <= Math.ceil(Math.max(dk, lt) * 255) && Math.max(...alphas) > 0 && [...greys].every((g) => g === '0,0,0' || g === '255,255,255'), `a frame: black shadows and white lights, at most ${Math.round(DRAPE_STRENGTH * 100)}% of opaque`);
check(drapeAlphas(false)[1] > drapeAlphas(false)[0] && drapeAlphas(true)[0] > drapeAlphas(true)[1], 'light paper shows the shadows more, dark paper the lights');

// Pop and glow (24 November 2026, asked: switches on top). Every token still at its bar, under the glow's sheen too;
// the pop near the opposite of the paper, as the Panel themes' hover ink is, vivid, 3:1 on everything the paper and the
// cloth pass through, with black or white on it at 4.5:1; without either, the theme exactly as before.
const hueOff = (a, b) => { const d = Math.abs(toOklch(a)[2] - toOklch(b)[2]) % 360; return Math.min(d, 360 - d); };
for (const c of colours) {
  const plain = tintTheme(c);
  check(eq(tintTheme(c, {}), plain) && eq(tintTheme(c, { pop: false, glow: false }).tokens, plain.tokens), `${c}: with neither switch, the theme as it was`);
  for (const how of [{ pop: true }, { glow: true }, { pop: true, glow: true }]) {
    const t = tintTheme(c, how), name = `${c} ${Object.keys(how).join('+')}`;
    const short = Object.entries(bars).map(([k, bar]) => [k, lowest(t, t.tokens[k]), bar]).filter(([, r, bar]) => r < bar).map(([k, r]) => `${k} ${r.toFixed(2)}`);
    check(!short.length, `${name}: every token at its bar on every colour, under the folds${how.glow ? ' and the sheen' : ''}${short.length ? ' (short: ' + short.slice(0, 4).join(', ') + ')' : ''}`);
    if (how.pop) {
      const p = t.tokens.accent2, low = lowest(t, p), grey = toOklch(c)[1] < 0.02;
      check(t.tokens.press === p && t.tokens['title-ink'] === p && low >= POP_BAR, `${name}: the pop (${p}) on the titles, what is pressed and the marks, ${low.toFixed(2)}:1 at the least`);
      check(grey || Math.abs(hueOff(p, t.base) - POP_TURN) <= POP_LEEWAY + 1, `${name}: near the opposite of the paper, as the Panel themes' (${hueOff(p, t.base).toFixed(0)} degrees)`);
      check(ratio(p, t.tokens['press-ink']) >= 4.5 && ['#000000', '#ffffff'].includes(t.tokens['press-ink']), `${name}: black or white on it, ${ratio(p, t.tokens['press-ink']).toFixed(1)}:1`);
      check(t.tokens.accent === plain.tokens.accent || how.glow, `${name}: links as they were`);
      check(t.tokens.stitch === p && plain.tokens.stitch === plain.tokens.accent, `${name}: soft edges' stitches in the pop, and in the links' colour without it`);
    }
    if (how.glow) check(t.glow && t.glow.most > 0 && t.glow.most <= 0.2 && t.glow.a !== undefined, `${name}: a sheen, at most ${t.glow.most} of opaque`);
  }
}
// The pop as vivid as the Panel themes': on most colours (a salmon's opposite is a dark teal, which cannot be).
const vivid = colours.filter((c) => toOklch(tintTheme(c, { pop: true }).tokens.accent2)[1] >= 0.14);
check(vivid.length >= colours.length - 4, `the pop vivid on most colours (${vivid.length} of ${colours.length} at 0.14 chroma or more)`);
check(hueOff(tintTheme('#ffffb6', { pop: true }).tokens.accent2, '#2b4fff') < 30 && hueOff(tintTheme('#1d163e', { pop: true }).tokens.accent2, '#fff600') < 30, 'pale yellow pops blue, as Gold\'s Klein blue; midnight pops yellow, as Midnight\'s');
// The glow's frame: coloured lights, never past the most, a bloom that wanders.
const gt = tintTheme('#ffd6a5', { glow: true }), gw = 40, gh = 30, gp = drawDrape(new Uint8ClampedArray(gw * gh * 4), gw, gh, 12, 9, true, DRAPE_STRENGTH, gt.glow);
let tinted = 0, past = 0;
for (let k = 0; k < gp.length; k += 4) { if (gp[k + 3] > 0 && !(gp[k] === gp[k + 1] && gp[k + 1] === gp[k + 2])) tinted++; if (gp[k + 3] > Math.ceil((gt.glow.most + drapeAlphas(true)[0]) * 255) + 1) past++; }
check(tinted > gw * gh * 0.3 && !past, `a glowing frame: its lights in the sheen's colours (${tinted} of ${gw * gh} points), none past the most (a shadow under the sheen adds its own)`);
const b0 = bloomAt(150, 120, 1200, 800, 0), b1 = bloomAt(150, 120, 1200, 800, 90), bs = [0, 300, 600, 900, 1200].map((x) => bloomAt(x, 400, 1200, 800, 30));
check(b0 >= 0 && b0 <= 1 && Math.abs(b0 - b1) > 0.05 && Math.max(...bs) - Math.min(...bs) > 0.2, `the bloom: soft, uneven over the page, wandering over minutes (${b0.toFixed(2)} → ${b1.toFixed(2)})`);
check(tintCss('#ffd6a5', { pop: true }).includes('--title-ink: ' + tintTheme('#ffd6a5', { pop: true }).tokens.accent2 + ';') && !tintCss('#ffd6a5').includes('--title-ink'), 'the sheet: the pop names the titles\' ink, the plain theme leaves it');

// Favourites.
check(eq(cleanFavourites(['#ABC', 'aabbcc', 'nope', '#ffffb6', 3]), ['#aabbcc', '#ffffb6']), 'favourites: cleaned, each once');
check(eq(addFavourite(['#aabbcc', '#ffffb6'], '#FFFFB6'), ['#ffffb6', '#aabbcc']), 'one added again moves to the front, once');
check(eq(addFavourite(['#aabbcc'], 'x'), ['#aabbcc']), 'nothing added that is not a colour');
check(eq(removeFavourite(['#aabbcc', '#ffffb6'], 'AABBCC'), ['#ffffb6']), 'one taken out');
const many = Array.from({ length: 40 }, (_, i) => '#' + (0x100000 + i * 997).toString(16));
check(addFavourite(many, '#123456').length === FAVOURITES_MOST && addFavourite(many, '#123456')[0] === '#123456', `at most ${FAVOURITES_MOST}, the newest kept`);

console.log(`${n - bad} of ${n} passed`);
process.exit(bad ? 1 : 0);
