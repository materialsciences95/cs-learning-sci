// Your colour (24 November 2026, asked: "user puts a color in, and it makes a slow gradient just like sun sound, but
// maybe a bit of a fabric texture moving to it… the gradient just varies in a nice way around the hexcode chosen";
// "by moving I mean an animation around the chosen color, similar to what sun-sound theme does"). Nothing of the
// reader in it: from one colour, the theme's tokens, the colours its paper moves through, the cloth laid over it, and
// the favourites as kept on the device. `npm run test:tint`.
//
// As Sun Sound, the paper is one colour at a time that moves over minutes, not a gradient across the page. It moves
// around the colour chosen in OKLCH (a space where equal steps look equal): its hue a few degrees either side, a
// little lighter and darker, a little more and less saturated, and back. Everything drawn on it (ink, the quieter
// text, links, the code's colours, the states) is worked out against every colour it passes through, so it meets the
// same bars as the themes for reading comfort (EVALUATION.md: text 7:1, secondary text, links, code and wrong 4.5:1,
// field edges and marks 3:1) at every moment. A mid colour (one neither black nor white text reads on at 7:1) is
// lifted or deepened just enough that one does: the colour the paper moves around is then that, said in the settings.

export const DEFAULT = '#ffd6a5';
export const FAVOURITES_MOST = 24;

// ---- colours ----------------------------------------------------------------------------------------------------

/** '#abc', 'abc', '#aabbcc' or 'aabbcc' (any case, spaces around) to '#aabbcc'; anything else to null. */
export function cleanHex(v) {
  if (typeof v !== 'string') return null;
  let s = v.trim().replace(/^#/, '').toLowerCase();
  if (/^[0-9a-f]{3}$/.test(s)) s = [...s].map((c) => c + c).join('');
  return /^[0-9a-f]{6}$/.test(s) ? '#' + s : null;
}
const rgbOf = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
const hexOf = (rgb) => '#' + rgb.map((x) => Math.round(Math.min(1, Math.max(0, x)) * 255).toString(16).padStart(2, '0')).join('');
const toLinear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toGamma = (c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);

/** WCAG's relative luminance of '#rrggbb'. */
export function luminance(hex) {
  const [r, g, b] = rgbOf(hex).map(toLinear);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
/** WCAG's contrast ratio of two '#rrggbb'. */
export function ratio(a, b) {
  const x = luminance(a), y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

// OKLab (Björn Ottosson's matrices), and OKLCH as its polar form; hue in degrees.
function oklab([r, g, b]) {
  const [R, G, B] = [r, g, b].map(toLinear);
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
  const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
function linearOf([L, a, b]) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
}
export function toOklch(hex) {
  const [L, a, b] = oklab(rgbOf(hex));
  const C = Math.hypot(a, b);
  return [L, C, C < 1e-4 ? 0 : ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360];
}
/** An OKLCH colour to '#rrggbb', its chroma lowered until it is a colour a screen shows (the hue and lightness kept). */
export function fromOklch([L, C, h]) {
  L = Math.min(1, Math.max(0, L));
  const at = (c) => linearOf([L, c * Math.cos((h * Math.PI) / 180), c * Math.sin((h * Math.PI) / 180)]);
  const inside = (lin) => lin.every((x) => x >= -1e-4 && x <= 1 + 1e-4);
  let c = Math.max(0, C);
  if (!inside(at(c))) { let lo = 0, hi = c; for (let i = 0; i < 24; i++) { const mid = (lo + hi) / 2; if (inside(at(mid))) lo = mid; else hi = mid; } c = lo; }
  return hexOf(at(c).map((x) => toGamma(Math.min(1, Math.max(0, x)))));
}

// ---- the theme --------------------------------------------------------------------------------------------------

// How the paper moves around the colour: six points, then back to the first. Hue in degrees, lightness in OKLCH's L,
// chroma as a factor. Small: "varies in a nice way around the hexcode chosen", never somewhere else.
const DRIFT = [[0, 0, 1], [11, 0.022, 1.14], [5, -0.018, 0.92], [-9, 0.014, 1.1], [-14, -0.022, 0.86], [-4, 0.01, 1.06]];
const LIGHT_LUM = 0.32;   // a light paper's darkest point: black text on it is 7.4:1
const DARK_LUM = 0.09;    // a dark paper's lightest point: white text on it is 7.5:1
const INK_LEAST = 7.4;   // so the paper is held where black (or white) text reads at this, under the cloth as well

// The lightness at hue h and chroma c whose luminance is `lum`, found by halving.
function lightnessFor(lum, c, h, up) {
  let lo = 0, hi = 1;
  for (let i = 0; i < 30; i++) { const mid = (lo + hi) / 2; if (luminance(fromOklch([mid, c, h])) < lum) lo = mid; else hi = mid; }
  return up ? hi : lo;
}
// From a start in OKLCH, moved toward (dark) or away from (light) black in lightness until it is `bar`:1 against every
// surface in `on` (a colour of the paper, perhaps under a layer of the cloth, which lies over the text too: `ratioOn`).
// Hue kept; chroma eased as it nears the end.
function reach([L, C, h], on, bar, light) {
  for (let i = 0; i <= 60; i++) {
    const x = fromOklch([L, C, h]);
    if (on.every((p) => ratioOn(x, p) >= bar)) return x;
    L += light ? -0.012 : 0.012;
    if (L <= 0) return '#000000';
    if (L >= 1) return '#ffffff';
    if (L < 0.18 || L > 0.9) C *= 0.9;
  }
  return light ? '#000000' : '#ffffff';
}

/**
 * Everything the theme is, from one colour. `{ hex, base, light, stops, tokens, lifted }`: `hex` the colour asked for,
 * cleaned; `base` the colour the paper moves around (the same, but for a mid colour, `lifted`); `stops` the colours
 * it passes through, the first `base`; `tokens` the theme's colour tokens, without the `--`.
 */
export function tintTheme(asked, { pop = false, glow = false, hue = null, ripple = 1 } = {}) {
  const hex = cleanHex(asked) || DEFAULT;
  let [L, C, h] = toOklch(hex);
  const light = luminance(hex) >= Math.sqrt(LIGHT_LUM * DARK_LUM);
  const turn = cleanHue(hue), folds = cleanRipple(ripple), strength = DRAPE_STRENGTH * folds;
  const sheen = glow ? glowOf(hex, light, folds) : null;   // from the colour asked, so the sheen does not move as the paper lifts
  // Near white or black there is no room on one side: the drift's lightness goes the other way (a white paper moves
  // into its tints, never past white, where it would stand still).
  const top = Math.max(...DRIFT.map(([, dl]) => dl));
  const flip = L + top > 0.985 ? -1 : L - top < 0.03 ? 1 : 0;
  const points = (L0) => DRIFT.map(([dh, dl, dc]) => fromOklch([L0 + (flip ? flip * Math.abs(dl) : dl), C * dc, h + dh]));
  // Every point held to its side of the line: the whole drift lifted (or deepened) together until its farthest point
  // is, so it keeps its shape. A colour already on its side is left exactly as it is.
  // (Measured as text is seen: black on a light paper, white on a dark, under the cloth's layers too, at INK_LEAST:1.)
  const on = (s) => draped(s, light, strength, sheen).every((x) => ratioOn(light ? '#000000' : '#ffffff', x) >= INK_LEAST);
  let stops = points(L), L0 = L;
  for (let i = 0; i < 200 && !on(stops); i++) { L0 += light ? 0.004 : -0.004; stops = points(L0); }
  if (!on(stops)) stops = stops.map((x) => (on([x]) ? x : light ? fromOklch([lightnessFor(LIGHT_LUM, 0, h, true), 0, h]) : fromOklch([lightnessFor(DARK_LUM, 0, h, false), 0, h])));
  if (L0 === L) stops[0] = hex;   // the colour chosen, exactly, where the drift starts and ends
  const base = stops[0];
  [L, C, h] = toOklch(base);
  if (C < 0.02) [, , h] = toOklch(hex);
  const paper = stops;
  stops = draped(stops, light, strength, sheen);   // every token measured on the cloth's folds too: its shadows and its lights (and the glow's sheen)
  const ink0 = light ? [0.24, Math.min(0.05, C * 0.5), h] : [0.95, Math.min(0.03, C * 0.4), h];
  const ink = reach(ink0, stops, 10, light);
  const away = (dh, l, c, bar) => reach([light ? l : 1 - l + 0.12, c, h + dh], stops, bar, light);
  const muted = reach([light ? 0.42 : 0.8, Math.min(0.06, C * 0.6), h], stops, 5, light);
  // The accent (24 November 2026, asked: "pop is meant to toggle on/off the accent color itself - without pop, the
  // color should be near black/slate-ish or near white/cream"): with pop off, links and the small marks are a slate
  // on light paper, a cream on dark (links keep the browser's underline, so they are still told from the text);
  // with pop on, a colour: the hue picked on the ring (`hue`), or the far side of the paper's, or on a dark blue to
  // violet paper a chartreuse (asked: "a nicer accent color default for #1d163e… maybe a red? jewellish but not too
  // unsaturated": `jewelOf`). On dark paper a yellow at the accent's usual lightness is olive: the nearer its hue is
  // to yellow, the lighter it starts, as a yellow is seen bright or not as yellow at all.
  const jewel = jewelOf(hex, light), aHue = turn ?? jewel ?? h + 180, yellow = light ? 0 : Math.max(0, Math.cos(((aHue - YELLOW_HUE) * Math.PI) / 180)) ** 3;
  const accent = !pop ? reach(light ? [0.36, 0.035, SLATE_HUE] : [0.93, 0.03, CREAM_HUE], stops, 4.6, light)
    : reach([light ? 0.46 : 0.66 + 0.12 * yellow, jewel !== null && turn === null ? 0.19 : 0.15, aHue], stops, 4.6, light);
  const accent2 = !pop ? reach(light ? [0.46, 0.03, SLATE_HUE] : [0.86, 0.035, CREAM_HUE], stops, 3.05, light) : fromOklch([light ? 0.6 : 0.78, 0.17, aHue]);
  const code = { 'c-kw': away(300, 0.44, 0.14, 4.6), 'c-str': away(145 - h, 0.46, 0.12, 4.6), 'c-com': reach([light ? 0.48 : 0.75, Math.min(0.04, C * 0.4), h], stops, 4.6, light),
    'c-num': away(60 - h, 0.48, 0.13, 4.6), 'c-fn': away(255 - h, 0.45, 0.13, 4.6), 'c-type': away(300 - h, 0.45, 0.13, 4.6) };
  const state = { ok: away(145 - h, 0.47, 0.13, 4.6), bad: away(28 - h, 0.47, 0.17, 4.6), wait: away(70 - h, 0.47, 0.12, 4.6),
    warn: reach([light ? 0.7 : 0.82, 0.16, 85], stops, 3.05, light), 'field-edge': reach([light ? 0.6 : 0.62, Math.min(0.04, C * 0.4), h], stops, 3.2, light) };
  const [ir, ig, ib] = rgbOf(ink).map((x) => Math.round(x * 255));
  const veil = (a) => `rgba(${ir}, ${ig}, ${ib}, ${a})`;
  const tokens = {
    shade: veil(light ? 0.07 : 0.1), ink, muted, rule: veil(0.26), accent, accent2,
    mark: fromOklch([light ? Math.min(0.97, L + 0.08) : Math.max(0.3, L + 0.14), 0.09, h + 60]),
    reply: light ? 'rgba(255, 255, 255, 0.24)' : 'rgba(255, 255, 255, 0.07)', field: light ? 'rgba(255, 255, 255, 0.32)' : 'rgba(0, 0, 0, 0.22)', quote: muted,
    press: ink, 'press-ink': base, ...code, ...state,
  };
  // Pop: the second colour as the Panel themes have it, near the opposite of the paper and as vivid as a screen shows,
  // for titles, what is pressed and the small marks; links and text are as they were.
  const grey = toOklch(hex)[1] < 0.02;
  // The hue worked out, named for the ring's mark whether pop is on or not: the one the pop takes by itself.
  const hueAuto = jewel ?? popOf(grey ? null : h, light, stops).hue;
  if (pop) {
    const p = popOf(grey ? null : h, light, stops, turn ?? jewel);
    Object.assign(tokens, { accent2: p.colour, press: p.colour, 'press-ink': p.ink, 'title-ink': p.colour });
  }
  // The thread of soft edges' stitches, as Pale Sky's are its gold: the links' colour, or the pop's when it is on.
  tokens.stitch = pop ? tokens.accent2 : tokens.accent;
  return { hex, base, light, stops: paper, tokens, lifted: base !== hex, pop: !!pop, glow: sheen, hue: turn, hueAuto: Math.round(hueAuto) % 360, ripple: folds, strength };
}

// The accent's hue picked by hand (24 November 2026, asked: "a color picker for the accent color after it does its
// auto calculations, a rainbow diagram i can pick around"): a whole number of degrees of OKLCH hue, 0 to 359, or null
// for the hue worked out from the paper. Only the hue is the user's: how light and how vivid it is is still worked out,
// so it keeps its bar on every colour the paper passes through, as the automatic one does.
export function cleanHue(v) {
  if (v === null || v === undefined || v === '' || typeof v === 'boolean') return null;
  const n = Number(v);
  return Number.isFinite(n) ? ((Math.round(n) % 360) + 360) % 360 : null;
}
// How strong the cloth's ripples are (24 November 2026, asked: "a ripple effect intensity slider… a little stronger on
// phone, but I'd like to be able to vary it when I want"): a share of DRAPE_STRENGTH, 0 (no folds) to RIPPLE_MOST, in
// tenths. The paper and every colour are measured at the strength chosen, so text keeps its bar at any of them.
export const RIPPLE_MOST = 2;
// How fast the cloth moves (24 November 2026, asked: "Yea maybe a speed setting", after "is it moving?"): a share of
// its own slow time, one of SPEEDS (0 holds it still), chosen on a slider by its place in the list.
export const SPEEDS = [0, 0.5, 1, 2, 3, 4, 6, 8];
export const cleanSpeed = (v) => { const n = Number(v); return v === null || v === undefined || v === '' || !SPEEDS.includes(n) ? 1 : n; };
const YELLOW_HUE = 105;   // OKLCH's yellow, where the accent on dark paper starts lightest
const SLATE_HUE = 255, CREAM_HUE = 85;   // the accent with pop off: a blue-grey slate, a warm cream
// A dark paper of blue to violet (a sapphire, an amethyst, #1d163e's midnight indigo) takes a chartreuse (#7fff00) for its accent (a ruby was tried first), as
// jewellery sets them; its far side would be a yellow, which reads as olive there. Other papers: none, the far side.
export const JEWEL_HUE = 136;
export function jewelOf(hex, light) {
  const [, C, h] = toOklch(hex);
  return !light && C >= 0.02 && h >= 240 && h <= 330 ? JEWEL_HUE : null;
}
export const RIPPLE_PHONE = 1.3;
export function cleanRipple(v) {
  const n = Number(v);
  return v === null || v === undefined || v === '' || !Number.isFinite(n) ? 1 : Math.round(Math.min(RIPPLE_MOST, Math.max(0, n)) * 10) / 10;
}

// ---- pop and glow (24 November 2026, asked: two switches on top of the theme) -----------------------------------

// Pop ("a contrasting color mathematically similar to the contrast between main and accent colors on the Panel
// themes"): in the six Panel themes with a coloured paper, the hover ink is 120 to 178 degrees of OKLCH hue from the
// paper (most about 165) and as saturated as sRGB allows at its lightness (0.16 to 0.28). So: the paper's hue turned
// POP_TURN (give or take POP_LEEWAY, for the turn that keeps the most colour), the most chroma a screen shows, at a lightness that stands apart from the paper, moved further from it
// until it is POP_BAR:1 on every colour the paper and the cloth pass through (a title is large text, a mark is not
// text: WCAG's 3:1). With no hue to turn (a grey), the Light panel's: a shocking pink. Black or white on it, whichever
// reads better (always over 4.5:1).
export const POP_TURN = 165;
export const POP_BAR = 3.05;   // 3:1, with room for the canvas's whole-number alpha and the browser's 8-bit mixing
const POP_GREY_HUE = 345;
export const POP_LEEWAY = 25;
function popOf(h, light, on, fixed = null) {
  // The turn from POP_TURN - POP_LEEWAY to + POP_LEEWAY (the Panel themes span 120 to 178) that keeps the most
  // chroma once it stands POP_BAR:1 from the paper; within a little of the most, the one nearest POP_TURN.
  // At a hue, the lightness (of those a screen can show it vivid at, on this side of the paper) that keeps the most
  // chroma while standing POP_BAR:1 from every colour the paper passes through; none that does: the farthest from it.
  const fit = (hue) => {
    let best = null;
    for (let L = light ? 0.3 : 0.6; L <= (light ? 0.76 : 0.94); L += 0.02) {
      const colour = fromOklch([L, 0.4, hue]), chroma = toOklch(colour)[1];
      if (on.every((p) => ratioOn(colour, p) >= POP_BAR) && (!best || chroma > best.chroma + 0.005)) best = { colour, chroma };
    }
    return best || { colour: fromOklch([light ? 0.3 : 0.94, 0.4, hue]), chroma: 0 };
  };
  // A hue picked by hand (`fixed`) is taken as it is: only its lightness is fitted.
  const turns = h === null || fixed !== null ? [0] : Array.from({ length: (2 * POP_LEEWAY) / 5 + 1 }, (_, i) => i * 5 - POP_LEEWAY);
  const hueOf = (d) => (fixed !== null ? fixed : h === null ? POP_GREY_HUE : (h + POP_TURN + d + 360) % 360);
  const tried = turns.map((d) => ({ d, hue: hueOf(d), ...fit(hueOf(d)) }));
  const most = Math.max(...tried.map((x) => x.chroma));
  const { colour, hue } = tried.filter((x) => x.chroma >= most - 0.02).sort((a, b) => Math.abs(a.d) - Math.abs(b.d))[0];
  return { colour, hue, ink: ratio(colour, '#000000') >= ratio(colour, '#ffffff') ? '#000000' : '#ffffff' };
}

// Glow (asked with a picture: paint swatches, a fluorescent orange, pinks and greens with a gold sheen, a blue with a
// pearl one): the cloth's lights take a sheen that moves slowly between two colours either side of the paper's hue,
// and a soft bloom of it drifts over the page. On light paper the sheen is pale and pearly (lifting the colour); on
// dark paper it is the colour itself, vivid, as a fluorescent paint glows. How much of it, at most, in `most`: the
// theme's colours are measured under it, text and paper alike (`draped`, `ratioOn`).
export const GLOW_SPREAD = 50;
function glowOf(hex, light, folds = 1) {
  const [, C, h] = toOklch(hex), c = C < 0.02 ? 0 : light ? 0.09 : 0.4;
  const at = (dh) => fromOklch(light ? [0.97, c, h + dh] : [0.62, c, h + dh]);
  return { a: at(GLOW_SPREAD), b: at(-GLOW_SPREAD), mid: at(0), fold: (light ? 0.14 : 0.1) * folds, bloom: light ? 0.14 : 0.1, most: light ? 0.2 : 0.14 };
}

// The cloth over the paper (24 November 2026, asked: "ripples/folds/draped/drapery cloth texture, not like cross
// stitch"; "the animation is as if the drapery/ripples were moving, slowly"): folds hanging down, as a curtain's, each
// bending as it falls and swaying on its own slow time, lit from one side so a fold's one face is in shadow and the
// other catches the light. The height of the cloth is a sum of FOLDS, worked out at a point and a moment; what is
// drawn is its slope across, as the ink's colour at a few hundredths for a shadow and white for a light. Everything is
// in the page's own pixels, so the folds are as large on a phone as on a computer ("zoomed in"). The reader draws it
// small on a canvas over the page (`drapeFrame` in app.js) and lets the browser smooth it up: the folds are wide, so
// nothing is lost, and a frame is a few thousand points.
//   wave: px from one fold to the next; sway: px down the cloth for one bend; amp: its share; period: s for one sway.
export const FOLDS = [
  { wave: 520, sway: 1500, bend: 1.4, amp: 1, period: 170, drift: 260 },
  { wave: 300, sway: 1100, bend: 1.1, amp: 0.55, period: 130, drift: 210 },
  { wave: 820, sway: 2100, bend: 1.8, amp: 0.8, period: 230, drift: 330 },
  { wave: 190, sway: 800, bend: 0.9, amp: 0.25, period: 97, drift: 150 },
];
const TAU = Math.PI * 2;
const SLOPE_MOST = FOLDS.reduce((n, f) => n + (f.amp * TAU) / f.wave, 0);
// One cloth of many (24 November 2026, asked: "can it also randomly ripple in a different direction or at least render
// a different ripple each time its turned on, and maybe user can save a specific instance"): a whole number, the seed,
// makes the cloth's lean (up to LEAN_MOST degrees from hanging straight, either way), how far and how slowly that lean
// wanders as it moves (so the ripples turn now one way, now another, over minutes), and for each fold its width (85 to
// 115%), its starting place and the way it travels. The same seed is the same cloth on every device; none is the cloth
// as it was. A seed changes only the folds' shape: how deep they are, and so every colour's contrast, is the same.
export const LEAN_MOST = 60;
export const SEED_MOST = 2147483647;
/** A seed as kept: a whole number from 1 to SEED_MOST, from a number or its base 36; null for anything else. */
export function cleanSeed(v) {
  const n = typeof v === 'number' ? v : typeof v === 'string' && /^[0-9a-z]{1,6}$/.test(v) ? parseInt(v, 36) : NaN;
  return Number.isInteger(n) && n >= 1 && n <= SEED_MOST ? n : null;
}
/** A new seed, at random. */
export const newSeed = () => 1 + Math.floor(Math.random() * SEED_MOST);
const PLAIN_CLOTH = { lean: 0, wander: 0, wanderPeriod: 1, wanderPhase: 0, most: SLOPE_MOST, folds: FOLDS.map((f) => ({ ...f, dir: 1, at: 0, bendAt: 0 })) };
/** The cloth a seed makes (see above); the cloth as it was for none. */
export function clothOf(seed) {
  const n = cleanSeed(seed);
  if (n === null) return PLAIN_CLOTH;
  let a = n >>> 0;
  const rand = () => {   // mulberry32: the same numbers from the same seed, everywhere
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const deg = Math.PI / 180;
  const lean = (rand() * 2 - 1) * LEAN_MOST * deg, wander = (10 + rand() * 20) * deg, wanderPeriod = 300 + rand() * 300, wanderPhase = rand() * TAU;
  const folds = FOLDS.map((f) => ({ ...f, wave: f.wave * (0.85 + rand() * 0.3), dir: rand() < 0.5 ? -1 : 1, at: rand() * TAU, bendAt: rand() * TAU }));
  return { lean, wander, wanderPeriod, wanderPhase, folds, most: folds.reduce((m, f) => m + (f.amp * TAU) / f.wave, 0) };
}
/** The cloth's slope across at (x, y) px, at t s: from -1 (a face turned from the light) to 1 (one turned to it). */
export function drapeSlope(x, y, t, cloth = PLAIN_CLOTH) {
  const turn = cloth.lean + cloth.wander * Math.sin((TAU * t) / cloth.wanderPeriod + cloth.wanderPhase);
  const u = turn ? x * Math.cos(turn) + y * Math.sin(turn) : x, v = turn ? y * Math.cos(turn) - x * Math.sin(turn) : y;
  let s = 0;
  for (const f of cloth.folds) {
    const bend = f.bend * Math.sin((TAU * v) / f.sway + (TAU * t) / f.period + f.bendAt);
    s += ((f.amp * TAU) / f.wave) * Math.cos((TAU * u) / f.wave + bend + (f.dir * TAU * t) / f.drift + f.at);
  }
  return Math.max(-1, Math.min(1, (s / cloth.most) * 1.8));
}
/** How strong the cloth is: its deepest shadow, black at this much of opaque (less on dark paper), its brightest light white. */
export const DRAPE_STRENGTH = 0.08;
/** `[shadow, light]`, each the most of opaque it reaches: light paper shows the shadows more, dark paper the lights. */
export const drapeAlphas = (light, strength = DRAPE_STRENGTH) => [strength * (light ? 1 : 0.55), strength * (light ? 0.7 : 1)];
const mixTo = (hex, to, a) => hexOf(rgbOf(hex).map((c) => c * (1 - a) + to * a));
const mixHex = (hex, to, a) => { const t = rgbOf(to); return hexOf(rgbOf(hex).map((c, i) => c * (1 - a) + t[i] * a)); };
/**
 * Where text stands, as surfaces `{ p, g, a }`: each colour of the paper `p`, alone and under each layer of the cloth at
 * its strongest (`g` laid over at `a` of opaque): its deepest shadow, and its brightest light or, with a glow, its
 * sheen at the most it reaches (either end of its colours and between, alone and with a shadow under it). The cloth
 * is drawn over the whole page, text and all, so a colour is measured under the same layer as its paper: `ratioOn`.
 */
export const draped = (colours, light, strength = DRAPE_STRENGTH, sheen = null) => {
  const [d, l] = drapeAlphas(light, strength);
  const layers = [{ g: '#000000', a: d }];
  if (!sheen) layers.push({ g: '#ffffff', a: l });
  else for (const g of [sheen.a, sheen.mid, sheen.b]) {
    const both = sheen.most + d * (1 - sheen.most);   // the sheen with a shadow under it, as one layer
    layers.push({ g, a: sheen.most }, { g: hexOf(rgbOf(g).map((c) => (c * sheen.most) / both)), a: both });
  }
  return colours.flatMap((p) => [{ p, g: null, a: 0 }, ...layers.map((x) => ({ p, ...x }))]);
};
/** A colour as it is seen on a surface of `draped`: under the surface's layer, if it has one. */
export const seen = (x, s) => (s.g ? mixHex(x, s.g, s.a) : x);
/** The contrast of a colour on a surface of `draped`, both under its layer. */
export const ratioOn = (x, s) => ratio(seen(x, s), seen(s.p, s));
const sheenAt = (sheen, x, y, t) => 0.5 + 0.5 * Math.sin(TAU * (x / 900 + y / 1300) + (TAU * t) / 120);
/** The bloom's share at (x, y) of a page `W` × `H` px, at t s: two soft lights wandering over minutes, 0 to 1. */
export function bloomAt(x, y, W, H, t) {
  const r = 0.3 * Math.max(W, H), g = (cx, cy) => Math.exp(-((x - cx) ** 2 + (y - cy) ** 2) / (2 * r * r));
  const one = g(W * (0.5 + 0.38 * Math.sin((TAU * t) / 190)), H * (0.45 + 0.32 * Math.cos((TAU * t) / 240)));
  const two = g(W * (0.5 + 0.4 * Math.cos((TAU * t) / 270 + 2)), H * (0.55 + 0.35 * Math.sin((TAU * t) / 210 + 1)));
  return 1 - (1 - one) * (1 - 0.7 * two);
}
/**
 * One frame of the cloth into `data` (an ImageData's, `w` × `h` points, each `step` px of the page), at `t` s: a
 * shadow black, a light white, each at most what `drapeAlphas` gives. The theme's colours are measured on both
 * (`draped`), so text keeps its bar wherever a fold passes under it.
 */
export function drawDrape(data, w, h, step, t, light = true, strength = DRAPE_STRENGTH, sheen = null, cloth = PLAIN_CLOTH) {
  const [dark, lit] = drapeAlphas(light, strength);
  const A = sheen && rgbOf(sheen.a).map((x) => x * 255), B = sheen && rgbOf(sheen.b).map((x) => x * 255), W = w * step, H = h * step;
  for (let j = 0, k = 0; j < h; j++) {
    for (let i = 0; i < w; i++, k += 4) {
      const x = i * step, y = j * step, s = drapeSlope(x, y, t, cloth);
      if (!sheen) {
        const v = s < 0 ? 0 : 255;
        data[k] = v; data[k + 1] = v; data[k + 2] = v; data[k + 3] = Math.round(Math.abs(s) * (s < 0 ? dark : lit) * 255);
        continue;
      }
      // The sheen's colour here, and how much of it: the fold's light and the bloom together, never past `most`; a
      // shadow under it laid as one layer under the other ("over"), so the one point holds both.
      const m = sheenAt(sheen, x, y, t), g = [0, 1, 2].map((c) => A[c] * (1 - m) + B[c] * m);
      const bl = bloomAt(x, y, W, H, t) * sheen.bloom, fl = s > 0 ? s * sheen.fold : 0;
      const ag = Math.min(sheen.most, 1 - (1 - fl) * (1 - bl)), as = s < 0 ? -s * dark : 0, a = ag + as * (1 - ag);
      for (let c = 0; c < 3; c++) data[k + c] = a ? Math.round((g[c] * ag) / a) : 0;
      data[k + 3] = Math.round(a * 255);
    }
  }
  return data;
}

/**
 * The style sheet for `[data-theme="custom"]`: its tokens, `--own` at the colour (what is shown where nothing moves:
 * reduced motion, a probe), and `@keyframes ownDrift` through its stops. Text: the reader puts it in a <style> of
 * its own. The drift's animation is in index.html, so it is there before a colour is chosen; the cloth is drawn by the reader.
 */
export function tintCss(asked, how = {}) {
  const t = asked && typeof asked === 'object' ? asked : tintTheme(asked, how);   // a theme made already, or a colour
  const decl = Object.entries(t.tokens).map(([k, v]) => `--${k}: ${v};`).join(' ');
  const n = t.stops.length, frames = t.stops.map((s, i) => `${((i * 100) / n).toFixed(2)}% { --own: ${s}; }`).join(' ');
  return `[data-theme="custom"] { color-scheme: ${t.light ? 'light' : 'dark'}; --own: ${t.base}; --paper: var(--own); ${decl} }\n`
    + `@keyframes ownDrift { ${frames} 100% { --own: ${t.stops[0]}; } }\n`;
}

// ---- favourites -------------------------------------------------------------------------------------------------

/** A list of favourites as kept: cleaned hex, each once, newest first, at most FAVOURITES_MOST. */
export function cleanFavourites(v) {
  const out = [];
  for (const x of Array.isArray(v) ? v : []) { const h = cleanHex(x); if (h && !out.includes(h)) out.push(h); if (out.length >= FAVOURITES_MOST) break; }
  return out;
}
export const addFavourite = (list, hex) => { const h = cleanHex(hex); return h ? cleanFavourites([h, ...cleanFavourites(list).filter((x) => x !== h)]) : cleanFavourites(list); };
export const removeFavourite = (list, hex) => cleanFavourites(list).filter((x) => x !== cleanHex(hex));

// The ripples kept on this device (24 November 2026, asked: "where do I select a kept ripple? … a dropdown next to the
// kept ripple toggle with dates/times on the kept ones"): every seed ever kept here, with when (ms since 1970), the
// newest first, each seed once, at most RIPPLES_MOST. The one in use is still the look's `keep`, sent to the hub; this
// list is the device's alone.
export const RIPPLES_MOST = 24;
/** A list of kept ripples, cleaned: [{ seed, at }], each seed once, the newest first. */
export function cleanRipples(v) {
  const out = [], seen = new Set();
  for (const x of Array.isArray(v) ? v : []) {
    const seed = cleanSeed(x?.seed), at = Number.isFinite(x?.at) && x.at > 0 ? Math.floor(x.at) : null;
    if (seed === null || at === null || seen.has(seed)) continue;
    seen.add(seed);
    out.push({ seed, at });
  }
  return out.sort((a, b) => b.at - a.at).slice(0, RIPPLES_MOST);
}
/** A seed kept: added with its time, or moved to the front with its first time kept. */
export const addRipple = (list, seed, at = Date.now()) => { const n = cleanSeed(seed), l = cleanRipples(list); if (n === null) return l; const had = l.find((x) => x.seed === n); return cleanRipples([{ seed: n, at: had ? had.at : at }, ...l.filter((x) => x.seed !== n)]).sort((a, b) => (a.seed === n ? -1 : b.seed === n ? 1 : b.at - a.at)); };
/** A seed let go of from the list. */
export const removeRipple = (list, seed) => cleanRipples(list).filter((x) => x.seed !== cleanSeed(seed));
