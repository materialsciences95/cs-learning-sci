// Your colour, the same on every device (5 December 2026, asked: "theme color/saved colors and saved ripples etc should
// save and sync across devices"). Nothing of the reader in it: `npm run test:looksync`.
//
// What is shared is a register: a list of { k, v, ts }, a key, its value and when it was last set (ms), each key once.
// Two registers are brought together a key at a time, the later stamp winning; a tie goes to the greater value, so
// every device and the hub (server-cpp/src/hub.cpp, "ownLook": the same rules, keep them in step) end with the same
// whatever the order. A removal is a key with an empty value: it stays, so a device that was away does not bring back
// what was taken out. So a change made out of reach is only kept here with its stamp and sent when the hub answers.
//
// The keys:  "colour"       Your colour's hex, no '#'
//            "fx"           the switches, the accent's hue and the ripple in use, as the look's `ownFx` ("pop-h210-r9ix2k")
//            "fav:<hex>"    a favourite colour: "1", or "" once taken out
//            "ripple:<seed in base 36>"   a ripple kept: when it was kept (ms, in digits), or "" once forgotten

export const REG_MOST = 300;   // as the hub's; past it the oldest removals go first, then the oldest of the rest
const KEY = /^[a-z0-9:-]{1,40}$/, VALUE = /^[A-Za-z0-9-]{0,40}$/;
const HEX = /^[0-9a-f]{6}$/;

const later = (a, b) => a.ts > b.ts || (a.ts === b.ts && a.v > b.v);   // a over b
const byKey = (a, b) => (a.k < b.k ? -1 : a.k > b.k ? 1 : 0);

/** Any number of registers brought together: each key once, the later kept; in the order of the keys; at most REG_MOST. */
export function mergeReg(...lists) {
  const by = new Map();
  for (const list of lists) for (const x of Array.isArray(list) ? list : []) {
    if (!x || typeof x.k !== 'string' || typeof x.v !== 'string' || !KEY.test(x.k) || !VALUE.test(x.v)) continue;
    if (typeof x.ts !== 'number' || !Number.isFinite(x.ts) || x.ts < 0) continue;
    const e = { k: x.k, v: x.v, ts: x.ts }, had = by.get(e.k);
    if (!had || later(e, had)) by.set(e.k, e);
  }
  let out = [...by.values()];
  if (out.length > REG_MOST) {
    const go = [...out].sort((a, b) => (a.v === '') !== (b.v === '') ? (a.v === '' ? -1 : 1) : a.ts - b.ts || byKey(a, b)).slice(0, out.length - REG_MOST);
    const gone = new Set(go.map((x) => x.k));
    out = out.filter((x) => !gone.has(x.k));
  }
  return out.sort(byKey);
}
export const cleanReg = (list) => mergeReg(list);
export const sameReg = (a, b) => JSON.stringify(cleanReg(a)) === JSON.stringify(cleanReg(b));
/** Does `mine` hold anything `theirs` would not keep as it is: is there something to send? */
export const holdsMore = (mine, theirs) => !sameReg(mergeReg(theirs, mine), theirs);
export const getReg = (list, k) => { const e = (Array.isArray(list) ? list : []).find((x) => x.k === k); return e ? e.v : null; };
/** A key set now. A stamp never goes back: one set on a device whose clock is behind still wins over what it replaces. */
export function setReg(list, k, v, now = Date.now()) {
  const had = cleanReg(list).find((x) => x.k === k);
  if (had && had.v === v) return cleanReg(list);
  return mergeReg(cleanReg(list).filter((x) => x.k !== k), [{ k, v, ts: Math.max(now, had ? had.ts + 1 : 0) }]);
}

const hexOf = (h) => { const s = String(h || '').replace(/^#/, '').toLowerCase(); return HEX.test(s) ? s : null; };
export const favKey = (hex) => { const h = hexOf(hex); return h ? 'fav:' + h : null; };
export const rippleKey = (seed) => (Number.isInteger(seed) && seed > 0 ? 'ripple:' + seed.toString(36) : null);

/** Your colour as the register has it ('#rrggbb'), or null. */
export const colourOf = (list) => { const h = hexOf(getReg(list, 'colour')); return h ? '#' + h : null; };
/** The favourites: '#rrggbb', the last added first. */
export const favsOf = (list, most = 24) => cleanReg(list).filter((x) => x.k.startsWith('fav:') && x.v !== '' && hexOf(x.k.slice(4)))
  .sort((a, b) => b.ts - a.ts || byKey(a, b)).slice(0, most).map((x) => '#' + x.k.slice(4));
/** The ripples kept: { seed, at }, the last kept first. */
export const ripplesOf = (list, most = 24) => cleanReg(list).filter((x) => x.k.startsWith('ripple:') && /^\d{1,16}$/.test(x.v) && /^[0-9a-z]{1,6}$/.test(x.k.slice(7)))
  .map((x) => ({ seed: parseInt(x.k.slice(7), 36), at: Number(x.v) })).filter((r) => r.seed > 0)
  .sort((a, b) => b.at - a.at || a.seed - b.seed).slice(0, most);

/**
 * The register a device starts with, from what it kept before there was one (`colour` '#rrggbb' or null when it never
 * chose one, `fx` or null likewise, `favs` newest first, `ripples` { seed, at }). Stamped as old as can be (the
 * favourites in their order), so anything set since on any device wins over it, and the lists simply join.
 */
export function regFrom({ colour = null, fx = null, favs = [], ripples = [] } = {}) {
  const out = [];
  if (hexOf(colour)) out.push({ k: 'colour', v: hexOf(colour), ts: 1 });
  if (typeof fx === 'string' && fx) out.push({ k: 'fx', v: fx, ts: 1 });
  favs.forEach((h, i) => { const k = favKey(h); if (k) out.push({ k, v: '1', ts: favs.length - i }); });
  for (const r of ripples) { const k = rippleKey(r?.seed); if (k && r.at > 0) out.push({ k, v: String(Math.round(r.at)), ts: Math.round(r.at) }); }
  return mergeReg(out);
}
