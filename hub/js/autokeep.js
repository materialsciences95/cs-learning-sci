// Auto-download (19 November 2026, asked): a tag or a collection set so that whatever is put under it is kept on every
// device that opens the hub, without being kept by hand. Kept on the hub with the settings (hub.json's "autoKeep";
// server-cpp/API.md), so every device has the same, and on each device so it holds offline.
//
// Each entry is { target, on, ts, before }: `target` "#tag" or "collection:<id>"; `on` whether it auto-downloads (false:
// turned off, kept so that a device that turned it on while out of reach and sends its list later is outvoted by the
// later word, as the hidden thumbnails are); `ts` when it was last changed; `before` the paths that were under it when it
// was turned on "from now on" only, which no device fetches by itself (absent: everything under it is fetched).
//
// This file knows nothing of the page: what a target leads to, what can be kept and what is kept are the caller's to
// say, so these can be checked in Node (test/autokeep.mjs) and used by the reader (app.js) alike.

export const MAX = 500, MAX_BEFORE = 20000;
const plain = (t) => typeof t === 'string' && t.length > 0 && t.length <= 1000 && !/[\u0000-\u001f\u007f]/.test(t);
export const autoTarget = (t) => plain(t) && ((t.startsWith('#') && t.length > 1) || /^collection:[A-Za-z0-9_-]{1,40}$/.test(t));

// The list as the hub or this device kept it, cleaned as the server cleans it (hub.cpp); null if it is no list.
export function validAuto(list) {
  if (!Array.isArray(list)) return null;
  let room = MAX_BEFORE;
  const out = [];
  for (const x of list) {
    if (!x || !autoTarget(x.target) || typeof x.on !== 'boolean') continue;
    const e = { target: x.target, on: x.on, ts: typeof x.ts === 'number' && x.ts >= 0 ? x.ts : 0 };
    if (Array.isArray(x.before)) { e.before = x.before.filter(plain).slice(0, room); room -= e.before.length; }
    out.push(e);
  }
  return out;
}
// Lists merged, a target seen twice keeping the later (the greater ts, the last on a tie).
export function mergeAuto(...lists) {
  const by = new Map();
  for (const list of lists) for (const x of validAuto(list) || []) { const had = by.get(x.target); if (!had || x.ts >= had.ts) by.set(x.target, x); }
  return [...by.values()].slice(0, MAX);
}
// The entry turned on or off, now: [entry] to put in place of the old one. `before`: the paths to leave alone (from now on).
export function setAuto(list, target, on, before = null, now = Date.now()) {
  const e = { target, on, ts: now };
  if (on && Array.isArray(before) && before.length) e.before = before.slice(0, MAX_BEFORE);
  return mergeAuto((list || []).filter((x) => x.target !== target), [e]);
}
export const autoOn = (list, target) => (list || []).some((x) => x.target === target && x.on);

// What this device is to fetch by itself: every path under an entry that is on, and can be kept, and is not kept here
// yet, and was not under it when it was turned on "from now on", and was not let go of on this device (removed from it
// by hand while auto-downloaded: not fetched again), in the order they come. `expand(target)` gives the paths under a
// target; `keepable(path)` whether it can be kept; `kept` and `letGo` sets of paths.
export function dueOf(list, { expand, keepable, kept, letGo = new Set(), skip = new Set() }) {
  const out = [], seen = new Set();
  for (const e of list || []) {
    if (!e.on) continue;
    const before = new Set(e.before || []);
    for (const p of expand(e.target)) {
      if (seen.has(p) || before.has(p)) continue;   // left alone by this entry: another may still bring it (22 November 2026)
      seen.add(p);
      if (kept.has(p) || letGo.has(p) || skip.has(p) || !keepable(p)) continue;
      out.push(p);
    }
  }
  return out;
}
// Every path that an entry that is on has under it (not one left alone "from now on"), but those under `except`.
export function coveredBy(list, expand, except = '') {
  const out = new Set();
  for (const e of list || []) {
    if (!e.on || e.target === except) continue;
    const before = new Set(e.before || []);
    for (const p of expand(e.target)) if (!before.has(p)) out.add(p);
  }
  return out;
}
// Paths counted as items (step 8b, one kept copy for each set of the same bytes): paths whose `same(p)` is one key are
// one item, and an item with a path `here(p)` already needs nothing fetched. { items, fetch }: how many items there are,
// and for each item not here the first of its paths (keeping it holds the others: they are still due, and cost nothing).
export function dueItems(paths, { same = (p) => p, here = () => false } = {}) {
  const by = new Map();
  for (const p of paths) {
    const k = same(p), e = by.get(k);
    if (!e) by.set(k, { first: p, here: !!here(p) });
    else if (!e.here && here(p)) e.here = true;
  }
  return { items: by.size, fetch: [...by.values()].filter((e) => !e.here).map((e) => e.first) };
}
