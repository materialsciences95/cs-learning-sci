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

// The lightness at hue h and chroma c whose luminance is `lum`, found by halving.
function lightnessFor(lum, c, h, up) {
  let lo = 0, hi = 1;
  for (let i = 0; i < 30; i++) { const mid = (lo + hi) / 2; if (luminance(fromOklch([mid, c, h])) < lum) lo = mid; else hi = mid; }
  return up ? hi : lo;
}
// From a start in OKLCH, moved toward (dark) or away from (light) black in lightness until it is `bar`:1 against every
// colour in `on`. Hue kept; chroma eased as it nears the end.
function reach([L, C, h], on, bar, light) {
  for (let i = 0; i <= 60; i++) {
    const x = fromOklch([L, C, h]);
    if (on.every((p) => ratio(x, p) >= bar)) return x;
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
export function tintTheme(asked) {
  const hex = cleanHex(asked) || DEFAULT;
  let [L, C, h] = toOklch(hex);
  const light = luminance(hex) >= Math.sqrt(LIGHT_LUM * DARK_LUM);
  // Near white or black there is no room on one side: the drift's lightness goes the other way (a white paper moves
  // into its tints, never past white, where it would stand still).
  const top = Math.max(...DRIFT.map(([, dl]) => dl));
  const flip = L + top > 0.985 ? -1 : L - top < 0.03 ? 1 : 0;
  const points = (L0) => DRIFT.map(([dh, dl, dc]) => fromOklch([L0 + (flip ? flip * Math.abs(dl) : dl), C * dc, h + dh]));
  // Every point held to its side of the line: the whole drift lifted (or deepened) together until its farthest point
  // is, so it keeps its shape. A colour already on its side is left exactly as it is.
  const on = (s) => s.every((x) => (light ? luminance(x) >= LIGHT_LUM : luminance(x) <= DARK_LUM));
  let stops = points(L), L0 = L;
  for (let i = 0; i < 200 && !on(stops); i++) { L0 += light ? 0.004 : -0.004; stops = points(L0); }
  if (!on(stops)) stops = stops.map((x) => (on([x]) ? x : light ? fromOklch([lightnessFor(LIGHT_LUM, 0, h, true), 0, h]) : fromOklch([lightnessFor(DARK_LUM, 0, h, false), 0, h])));
  if (L0 === L) stops[0] = hex;   // the colour chosen, exactly, where the drift starts and ends
  const base = stops[0];
  [L, C, h] = toOklch(base);
  if (C < 0.02) [, , h] = toOklch(hex);
  const ink0 = light ? [0.24, Math.min(0.05, C * 0.5), h] : [0.95, Math.min(0.03, C * 0.4), h];
  const ink = reach(ink0, stops, 10, light);
  const away = (dh, l, c, bar) => reach([light ? l : 1 - l + 0.12, c, h + dh], stops, bar, light);
  const muted = reach([light ? 0.42 : 0.8, Math.min(0.06, C * 0.6), h], stops, 5, light);
  const accent = away(180, 0.46, 0.15, 4.6);
  const accent2 = fromOklch([light ? 0.6 : 0.78, 0.17, h + 180]);
  const code = { 'c-kw': away(300, 0.44, 0.14, 4.6), 'c-str': away(145 - h, 0.46, 0.12, 4.6), 'c-com': reach([light ? 0.48 : 0.75, Math.min(0.04, C * 0.4), h], stops, 4.6, light),
    'c-num': away(60 - h, 0.48, 0.13, 4.6), 'c-fn': away(255 - h, 0.45, 0.13, 4.6), 'c-type': away(300 - h, 0.45, 0.13, 4.6) };
  const state = { ok: away(145 - h, 0.47, 0.13, 4.6), bad: away(28 - h, 0.47, 0.17, 4.6), wait: away(70 - h, 0.47, 0.12, 4.6),
    warn: reach([light ? 0.7 : 0.82, 0.16, 85], stops, 3, light), 'field-edge': reach([light ? 0.6 : 0.62, Math.min(0.04, C * 0.4), h], stops, 3.2, light) };
  const [ir, ig, ib] = rgbOf(ink).map((x) => Math.round(x * 255));
  const veil = (a) => `rgba(${ir}, ${ig}, ${ib}, ${a})`;
  const tokens = {
    shade: veil(light ? 0.07 : 0.1), ink, muted, rule: veil(0.26), accent, accent2,
    mark: fromOklch([light ? Math.min(0.97, L + 0.08) : Math.max(0.3, L + 0.14), 0.09, h + 60]),
    reply: light ? 'rgba(255, 255, 255, 0.24)' : 'rgba(255, 255, 255, 0.07)', field: light ? 'rgba(255, 255, 255, 0.32)' : 'rgba(0, 0, 0, 0.22)', quote: muted,
    press: ink, 'press-ink': base, ...code, ...state,
  };
  return { hex, base, light, stops, tokens, lifted: base !== hex };
}

// The cloth laid over the paper: two fields of noise stretched into threads, one across and one down, in the ink's
// colour at a few hundredths of its strength, drawn large ("zoomed in so it's not easy to tell what it is"). One tile,
// stitched so its edges meet; the reader lays it over the whole page, never pressed, and moves it slowly (index.html, `--own-weave`).
export function weaveSvg(ink) {
  const [r, g, b] = rgbOf(cleanHex(ink) || '#000000').map((x) => x.toFixed(3));
  return `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="640">`
    + `<filter id="w" x="0" y="0" width="100%" height="100%">`
    + `<feTurbulence type="fractalNoise" baseFrequency="0.006 0.09" numOctaves="3" seed="7" stitchTiles="stitch" result="a"/>`
    + `<feTurbulence type="fractalNoise" baseFrequency="0.09 0.006" numOctaves="3" seed="3" stitchTiles="stitch" result="b"/>`
    + `<feBlend in="a" in2="b" mode="multiply" result="c"/>`
    + `<feColorMatrix in="c" type="matrix" values="0 0 0 0 ${r}  0 0 0 0 ${g}  0 0 0 0 ${b}  -1.6 0 0 0 1.1"/>`
    + `</filter><rect width="100%" height="100%" filter="url(#w)"/></svg>`;
}
export const weaveUrl = (ink) => `url("data:image/svg+xml,${encodeURIComponent(weaveSvg(ink))}")`;

/**
 * The style sheet for `[data-theme="custom"]`: its tokens, `--own` at the colour (what is shown where nothing moves:
 * reduced motion, a probe), and `@keyframes ownDrift` through its stops. Text: the reader puts it in a <style> of
 * its own. The rest (the animation and the cloth) is in index.html, so it is there before a colour is chosen.
 */
export function tintCss(asked) {
  const t = tintTheme(asked);
  const decl = Object.entries(t.tokens).map(([k, v]) => `--${k}: ${v};`).join(' ');
  const n = t.stops.length, frames = t.stops.map((s, i) => `${((i * 100) / n).toFixed(2)}% { --own: ${s}; }`).join(' ');
  return `[data-theme="custom"] { color-scheme: ${t.light ? 'light' : 'dark'}; --own: ${t.base}; --paper: var(--own); ${decl} --own-weave: ${weaveUrl(t.tokens.ink)}; }\n`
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
