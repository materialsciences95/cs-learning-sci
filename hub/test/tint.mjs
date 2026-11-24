// Your colour (hub/js/tint.js) in Node: a hex cleaned; from any colour, the colours the paper moves through stay close
// to it and on one side of the line, and every token drawn on them meets the bars of the themes for reading comfort
// (EVALUATION.md: text 7:1, secondary text, links, code and wrong 4.5:1, field edges and marks 3:1) against every one
// of them; the colour chosen is kept exactly unless text cannot read on it; the style sheet; the favourites.
//   node test/tint.mjs
import { cleanHex, tintTheme, tintCss, ratio, toOklch, drapeSlope, drawDrape, drapeAlphas, DRAPE_STRENGTH, bloomAt, POP_TURN, POP_LEEWAY, POP_BAR, cleanHue, cleanRipple, RIPPLE_MOST, RIPPLE_PHONE, cleanSeed, newSeed, clothOf, SPEEDS, cleanSpeed, jewelOf, JEWEL_HUE, LEAN_MOST, SEED_MOST, cleanFavourites, addFavourite, removeFavourite, FAVOURITES_MOST, DEFAULT, cleanRipples, addRipple, removeRipple, RIPPLES_MOST } from '../js/tint.js';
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
  const [d, l] = drapeAlphas(t.light, t.strength), out = [null, ['#000000', d]];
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
      const ruby = jewelOf(c, t.light) !== null, toRuby = Math.min(Math.abs(toOklch(p)[2] - JEWEL_HUE), 360 - Math.abs(toOklch(p)[2] - JEWEL_HUE));
      check(grey || (ruby ? toRuby <= 12 : Math.abs(hueOff(p, t.base) - POP_TURN) <= POP_LEEWAY + 1), ruby ? `${name}: a dark blue to violet paper pops chartreuse (${toRuby.toFixed(0)} degrees off)` : `${name}: near the opposite of the paper, as the Panel themes' (${hueOff(p, t.base).toFixed(0)} degrees)`);
      check(ratio(p, t.tokens['press-ink']) >= 4.5 && ['#000000', '#ffffff'].includes(t.tokens['press-ink']), `${name}: black or white on it, ${ratio(p, t.tokens['press-ink']).toFixed(1)}:1`);
      check(toOklch(t.tokens.accent)[1] >= 0.045 && toOklch(plain.tokens.accent)[1] <= 0.04 && toOklch(plain.tokens.accent2)[1] <= 0.05, `${name}: pop turns the accent on: links in a colour (${t.tokens.accent}), and without it a slate or a cream (${plain.tokens.accent})`);
      check(t.tokens.stitch === p && plain.tokens.stitch === plain.tokens.accent, `${name}: soft edges' stitches in the pop, and in the links' colour without it`);
    }
    if (how.glow) check(t.glow && t.glow.most > 0 && t.glow.most <= 0.2 && t.glow.a !== undefined, `${name}: a sheen, at most ${t.glow.most} of opaque`);
  }
}
// The pop as vivid as the Panel themes': on most colours (a salmon's opposite is a dark teal, which cannot be).
const vivid = colours.filter((c) => toOklch(tintTheme(c, { pop: true }).tokens.accent2)[1] >= 0.14);
check(vivid.length >= colours.length - 4, `the pop vivid on most colours (${vivid.length} of ${colours.length} at 0.14 chroma or more)`);
check(hueOff(tintTheme('#ffffb6', { pop: true }).tokens.accent2, '#2b4fff') < 30 && Math.abs(toOklch(tintTheme('#1d163e', { pop: true }).tokens.accent2)[2] - JEWEL_HUE) < 12, 'pale yellow pops blue, as Gold\'s Klein blue; a midnight indigo pops chartreuse (asked: "maybe a red? jewellish")');
// The glow's frame: coloured lights, never past the most, a bloom that wanders.
const gt = tintTheme('#ffd6a5', { glow: true }), gw = 40, gh = 30, gp = drawDrape(new Uint8ClampedArray(gw * gh * 4), gw, gh, 12, 9, true, DRAPE_STRENGTH, gt.glow);
let tinted = 0, past = 0;
for (let k = 0; k < gp.length; k += 4) { if (gp[k + 3] > 0 && !(gp[k] === gp[k + 1] && gp[k + 1] === gp[k + 2])) tinted++; if (gp[k + 3] > Math.ceil((gt.glow.most + drapeAlphas(true)[0]) * 255) + 1) past++; }
check(tinted > gw * gh * 0.3 && !past, `a glowing frame: its lights in the sheen's colours (${tinted} of ${gw * gh} points), none past the most (a shadow under the sheen adds its own)`);
const b0 = bloomAt(150, 120, 1200, 800, 0), b1 = bloomAt(150, 120, 1200, 800, 90), bs = [0, 300, 600, 900, 1200].map((x) => bloomAt(x, 400, 1200, 800, 30));
check(b0 >= 0 && b0 <= 1 && Math.abs(b0 - b1) > 0.05 && Math.max(...bs) - Math.min(...bs) > 0.2, `the bloom: soft, uneven over the page, wandering over minutes (${b0.toFixed(2)} → ${b1.toFixed(2)})`);
check(tintCss('#ffd6a5', { pop: true }).includes('--title-ink: ' + tintTheme('#ffd6a5', { pop: true }).tokens.accent2 + ';') && !tintCss('#ffd6a5').includes('--title-ink'), 'the sheet: the pop names the titles\' ink, the plain theme leaves it');

// The accent's hue picked on the ring, and the ripples' strength (24 November 2026, asked: "a color picker for the
// accent color after it does its auto calculations, a rainbow diagram"; "a ripple effect intensity slider"). Whatever
// is picked, every token at its bar; the hue picked is the links' and the pop's, only their lightness fitted.
check(cleanHue(30) === 30 && cleanHue(-10) === 350 && cleanHue(360) === 0 && cleanHue('45') === 45 && cleanHue(12.6) === 13, 'a hue: whole degrees, 0 to 359');
for (const v of [null, undefined, '', true, 'x', NaN, Infinity]) check(cleanHue(v) === null, `no hue picked: ${JSON.stringify(v) ?? 'undefined'}`);
check(cleanRipple(undefined) === 1 && cleanRipple(3) === RIPPLE_MOST && cleanRipple(-1) === 0 && cleanRipple(1.34) === 1.3 && cleanRipple('x') === 1 && cleanRipple('0') === 0, 'a ripple strength: tenths, 0 to the most, 1 when nothing usable');
check(RIPPLE_PHONE > 1 && RIPPLE_PHONE <= RIPPLE_MOST, `a phone's ripples a little stronger by default (${RIPPLE_PHONE})`);
for (const c of colours) {
  const plain = tintTheme(c);
  check(eq(tintTheme(c, { hue: null, ripple: 1 }), plain), `${c}: no hue picked and the usual ripples, the theme as it was`);
  { const popped = tintTheme(c, { pop: true }), d = Math.abs(toOklch(popped.tokens.accent2)[2] - plain.hueAuto) % 360;
    check(plain.hue === null && plain.hueAuto === popped.hueAuto && (toOklch(popped.tokens.accent2)[1] < 0.04 || Math.min(d, 360 - d) <= 12), `${c}: the hue worked out named, the pop's, with pop off or on (${plain.hueAuto})`); }
  for (const hue of [0, 60, 120, 200, 280]) for (const how of [{}, { pop: true }, { pop: true, glow: true }]) {
    const t = tintTheme(c, { ...how, hue }), name = `${c} hue ${hue}${how.pop ? ' pop' : ''}${how.glow ? '+glow' : ''}`;
    const short = Object.entries(bars).map(([k, bar]) => [k, lowest(t, t.tokens[k]), bar]).filter(([, r, bar]) => r < bar).map(([k, r]) => `${k} ${r.toFixed(2)}`);
    check(!short.length, `${name}: every token at its bar${short.length ? ' (short: ' + short.slice(0, 4).join(', ') + ')' : ''}`);
    const off = (x) => { const d = Math.abs(toOklch(x)[2] - hue) % 360; return toOklch(x)[1] < 0.04 ? 0 : Math.min(d, 360 - d); };
    if (how.pop) check(t.hue === hue && off(t.tokens.accent) <= 12, `${name}: the links at the hue picked (${t.tokens.accent}, ${off(t.tokens.accent).toFixed(0)} degrees off)`);
    else check(t.hue === hue && toOklch(t.tokens.accent)[1] <= 0.05, `${name}: without pop the links a slate or a cream whatever the hue (${t.tokens.accent})`);
    if (how.pop) check(off(t.tokens.accent2) <= 12 && lowest(t, t.tokens.accent2) >= POP_BAR && t.tokens.stitch === t.tokens.accent2, `${name}: the pop at the hue picked too (${t.tokens.accent2}), ${lowest(t, t.tokens.accent2).toFixed(2)}:1, the stitches in it`);
    else check(t.tokens.stitch === t.tokens.accent, `${name}: the stitches in the links' colour`);
    check(t.hueAuto === tintTheme(c, how).hueAuto, `${name}: the hue it would have still named, for the ring's mark`);
  }
  for (const ripple of [0, 0.5, RIPPLE_PHONE, RIPPLE_MOST]) for (const how of [{}, { glow: true }]) {
    const t = tintTheme(c, { ...how, ripple }), name = `${c} ripples ${ripple}${how.glow ? ' glow' : ''}`;
    const short = Object.entries(bars).map(([k, bar]) => [k, lowest(t, t.tokens[k]), bar]).filter(([, r, bar]) => r < bar).map(([k, r]) => `${k} ${r.toFixed(2)}`);
    check(Math.abs(t.strength - DRAPE_STRENGTH * ripple) < 1e-9 && !short.length, `${name}: the cloth at ${(t.strength * 100).toFixed(1)}%, every token at its bar under it${short.length ? ' (short: ' + short.slice(0, 4).join(', ') + ')' : ''}`);
  }
}
// #1d163e's links (asked: "can the color for #1d163e be tweaked just slightly"): a yellow on dark paper starts light,
// so it is a yellow and not an olive.
{ const [L, C, H] = toOklch(tintTheme('#1d163e', { pop: true }).tokens.accent), [L2, C2] = toOklch(tintTheme('#1d163e').tokens.accent);
  check(C >= 0.15 && Math.abs(H - JEWEL_HUE) < 12 && L2 >= 0.9 && C2 <= 0.05, `#1d163e: with pop its links a chartreuse (L ${L.toFixed(2)}, C ${C.toFixed(2)}, hue ${H.toFixed(0)}), without a cream (L ${L2.toFixed(2)}, C ${C2.toFixed(2)})`); }
{ const t = tintTheme('#2b4f3a', { pop: true, hue: 100 }), [L, , H] = toOklch(t.tokens.accent); check(L >= 0.74 && Math.abs(H - 100) < 12, `a yellow picked on dark paper is a clear yellow, not olive (L ${L.toFixed(2)})`); }
// A frame at the strongest ripples: twice the usual layer at the most.
{ const w2 = 40, h2 = 30, px2 = drawDrape(new Uint8ClampedArray(w2 * h2 * 4), w2, h2, 12, 9, true, DRAPE_STRENGTH * RIPPLE_MOST), most2 = Math.max(...drapeAlphas(true, DRAPE_STRENGTH * RIPPLE_MOST));
  let top = 0; for (let k = 3; k < px2.length; k += 4) top = Math.max(top, px2[k]);
  check(top <= Math.ceil(most2 * 255) && top > Math.ceil(Math.max(...drapeAlphas(true)) * 255), `the strongest ripples: deeper folds, at most ${Math.round(most2 * 100)}% of opaque (${top})`); }

// A cloth from a seed (24 November 2026, asked: "randomly ripple in a different direction or at least render a different
// ripple each time its turned on, and maybe user can save a specific instance"): the same seed the same cloth; seeds
// lean every way within LEAN_MOST; the lean wanders as it moves; the slope in range and moving slowly whatever the seed;
// a frame never deeper than the plain cloth's, so every colour measured above holds.
check(cleanSeed(12345) === 12345 && cleanSeed('9ix') === parseInt('9ix', 36) && cleanSeed(SEED_MOST) === SEED_MOST, 'a seed: a whole number, or its base 36');
for (const v of [0, -1, 1.5, SEED_MOST + 1, 'ZZ', '1234567', '', null, true, 'a-b']) check(cleanSeed(v) === null, `not a seed: ${JSON.stringify(v)}`);
check(Array.from({ length: 50 }, newSeed).every((n) => cleanSeed(n) === n) && new Set(Array.from({ length: 50 }, newSeed)).size > 45, 'new seeds: each a seed, and different');
check(eq(clothOf(777), clothOf(777)) && eq(clothOf(null), clothOf(undefined)) && clothOf(null).lean === 0, 'the same seed, the same cloth; none, the cloth as it was');
check(drapeSlope(130, 240, 7) === drapeSlope(130, 240, 7, clothOf(null)), 'no seed: the slope exactly as before');
const leans = Array.from({ length: 40 }, (_, i) => (clothOf(1000 + i * 7919).lean * 180) / Math.PI);
check(Math.min(...leans) < -LEAN_MOST / 2 && Math.max(...leans) > LEAN_MOST / 2 && leans.every((l) => Math.abs(l) <= LEAN_MOST), `seeds lean every way, within ${LEAN_MOST} degrees (${Math.min(...leans).toFixed(0)} to ${Math.max(...leans).toFixed(0)})`);
const look = (c, t) => { const v = []; for (let y = 0; y < 600; y += 40) for (let x = 0; x < 800; x += 40) v.push(drapeSlope(x, y, t, c)); return v; };
const apart = (a, b) => a.reduce((n, x, i) => n + Math.abs(x - b[i]), 0) / a.length;
check(apart(look(clothOf(11), 30), look(clothOf(12), 30)) > 0.3, `two seeds, two different cloths (${apart(look(clothOf(11), 30), look(clothOf(12), 30)).toFixed(2)} apart on average)`);
for (const seed of [1, 4242, 99991, SEED_MOST]) {
  const c = clothOf(seed), a = look(c, 50), frame = apart(a, look(c, 50.1)), minute = apart(a, look(c, 110));
  check(a.every((x) => x >= -1 && x <= 1) && Math.min(...a) < -0.4 && Math.max(...a) > 0.4 && frame < 0.02 && minute > 0.2, `seed ${seed}: the slope in range, moving slowly (${frame.toFixed(3)} a frame, ${minute.toFixed(2)} in a minute)`);
}
{ const c = clothOf(31337), turnAt = (t) => c.lean + c.wander * Math.sin((2 * Math.PI * t) / c.wanderPeriod + c.wanderPhase), most = Math.max(...Array.from({ length: 60 }, (_, i) => Math.abs(turnAt(i * 10) - turnAt(0))));
  check(c.wander > 0 && most * 180 / Math.PI > 15, `the lean wanders as it moves (up to ${(most * 180 / Math.PI).toFixed(0)} degrees in ten minutes)`); }
{ const w3 = 40, h3 = 30, px3 = drawDrape(new Uint8ClampedArray(w3 * h3 * 4), w3, h3, 12, 9, true, DRAPE_STRENGTH, null, clothOf(5150));
  let top = 0; for (let k = 3; k < px3.length; k += 4) top = Math.max(top, px3[k]);
  check(top > 0 && top <= Math.ceil(Math.max(...drapeAlphas(true)) * 255), `a seeded frame no deeper than the plain cloth's (${top})`); }

// Its speed (asked: "Yea maybe a speed setting"): one of SPEEDS, still at 0, the usual pace when nothing usable.
check(SPEEDS[0] === 0 && SPEEDS.includes(1) && SPEEDS.every((v, i) => !i || v > SPEEDS[i - 1]) && cleanSpeed(4) === 4 && cleanSpeed('0.5') === 0.5 && cleanSpeed(0) === 0, `speeds: still, then ${SPEEDS.slice(1).join(', ')} times`);
for (const v of [undefined, null, '', 5, -1, 'fast', 100]) check(cleanSpeed(v) === 1, `not a speed, the usual pace: ${JSON.stringify(v) ?? 'undefined'}`);

// Favourites.
check(eq(cleanFavourites(['#ABC', 'aabbcc', 'nope', '#ffffb6', 3]), ['#aabbcc', '#ffffb6']), 'favourites: cleaned, each once');
check(eq(addFavourite(['#aabbcc', '#ffffb6'], '#FFFFB6'), ['#ffffb6', '#aabbcc']), 'one added again moves to the front, once');
check(eq(addFavourite(['#aabbcc'], 'x'), ['#aabbcc']), 'nothing added that is not a colour');
check(eq(removeFavourite(['#aabbcc', '#ffffb6'], 'AABBCC'), ['#ffffb6']), 'one taken out');
const many = Array.from({ length: 40 }, (_, i) => '#' + (0x100000 + i * 997).toString(16));
check(addFavourite(many, '#123456').length === FAVOURITES_MOST && addFavourite(many, '#123456')[0] === '#123456', `at most ${FAVOURITES_MOST}, the newest kept`);
// Kept ripples (24 November 2026): each seed once with when it was kept, the newest first, at most RIPPLES_MOST.
check(eq(cleanRipples([{ seed: 5, at: 10 }, { seed: 7, at: 20 }, { seed: 5, at: 30 }, { seed: 0, at: 5 }, { seed: 9 }, 'x']), [{ seed: 7, at: 20 }, { seed: 5, at: 10 }]), 'kept ripples: cleaned, each seed once, the newest first');
check(eq(addRipple([{ seed: 5, at: 10 }], 7, 20), [{ seed: 7, at: 20 }, { seed: 5, at: 10 }]) && eq(addRipple([{ seed: 7, at: 20 }, { seed: 5, at: 10 }], 5, 99)[0], { seed: 5, at: 10 }), 'a ripple kept is added with its time; kept again, it keeps its first time and comes first');
check(eq(addRipple([], 'no-pe', 1), []) && eq(removeRipple([{ seed: 7, at: 20 }, { seed: 5, at: 10 }], 7), [{ seed: 5, at: 10 }]), 'nothing added that is no seed; one let go of');
check(cleanRipples(Array.from({ length: 40 }, (_, i) => ({ seed: i + 1, at: i + 1 }))).length === RIPPLES_MOST, `at most ${RIPPLES_MOST}`);

console.log(`${n - bad} of ${n} passed`);
process.exit(bad ? 1 : 0);
