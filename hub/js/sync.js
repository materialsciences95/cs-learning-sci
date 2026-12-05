// Bringing this device's changes and the hub's together (the sync dialog, 22 November 2026, asked: "must need a sync
// dialog then, for conflicts, same w merges"; "simple cases go thru"; ORGANIZATION.md, Section 10, 6½). Nothing of the
// reader is in here: app.js keeps the lists and draws the dialog. `node test/sync.mjs` checks it.
//
// The collections are brought together against the hub's list as this device last had it (`seen`), item by item, so
// what only one side changed goes through by itself: an item put in on either side is in, one taken out on either side
// stays out (before, a collection or an item taken out here came back after a refused save: F1), a collection taken
// out on one side and not changed on the other is gone. Only a real clash is asked about: the same field (the name,
// the parent, a group's own tag, rule or exclusion) changed two ways, or a collection taken out on one side and changed
// on the other. Until it is answered, the collection is kept, with what both put in it and the hub's value where they
// clash: nothing is lost by waiting.
import { merge as mergeCollections, isGroup } from './collections.js';
import { keyOf, validLog } from './tags.js';

// A value as text with its keys in order, so two copies compare equal however their keys were written.
export function stable(v) {
  if (Array.isArray(v)) return '[' + v.map(stable).join(',') + ']';
  if (v && typeof v === 'object') return '{' + Object.keys(v).filter((k) => v[k] !== undefined).sort().map((k) => JSON.stringify(k) + ':' + stable(v[k])).join(',') + '}';
  return JSON.stringify(v ?? null);
}
export const same = (a, b) => stable(a) === stable(b);
const without = (c, ...keys) => { const o = { ...c }; for (const k of keys) delete o[k]; return o; };
// A collection as compared: its "rev" (the hub's own count) left out.
export const sameCollection = (a, b) => same(without(a, 'rev'), without(b, 'rev'));

// The fields taken whole: the later side's where one changed, the hub's where both did (and asked).
export const WHOLE = ['name', 'parent', 'v', 'own', 'rule', 'except', 'show', 'notes', 'group', 'curated', 'order', 'hidden', 'fill'];   // since step 7, a notes view's too
// A set brought together against what it was: put in on either side is in, taken out on either side is out. The hub's
// order, then what is new here; an item in both is the hub's.
export function set3(seen, mine, theirs, key) {
  const was = new Set((seen || []).map(key)), here = new Set((mine || []).map(key)), there = new Set((theirs || []).map(key)), out = [];
  for (const x of theirs || []) { const k = key(x); if (was.has(k) && !here.has(k)) continue; out.push(x); }
  for (const x of mine || []) { const k = key(x); if (there.has(k) || was.has(k)) continue; out.push(x); }
  return out;
}
// One collection, changed on both sides since `s`: → { c, clash: [fields changed two ways] }.
export function merge3(s, m, t) {
  const out = { id: t.id }, clash = [];
  for (const f of WHOLE) {
    const sv = s[f], mv = m[f], tv = t[f];
    let v;
    if (same(mv, sv)) v = tv;
    else if (same(tv, sv)) v = mv;
    else if (same(mv, tv)) v = tv;
    else { v = tv; clash.push(f); }
    if (v !== undefined) out[f] = v;
  }
  const ts = Math.max(...[s.ts, m.ts, t.ts].filter(Number.isFinite));
  if (Number.isFinite(ts)) out.ts = ts;
  if (isGroup(out)) {
    delete out.parent;   // a group has none (collections do not nest)
    const tags = set3(s.tags, m.tags, t.tags, keyOf);
    out.tags = tags;
    const keep = set3(s.keep, m.keep, t.keep, (x) => x);
    if (keep.length) out.keep = keep;
    if (out.own && !tags.some((x) => keyOf(x) === keyOf(out.own))) delete out.own;
  }
  out.items = set3(s.items, m.items, t.items, (it) => it.target);
  return { c: out, clash };
}
// The two lists brought together: `seen`, the hub's as this device last had it; `mine`, this device's; `theirs`, the
// hub's now. → { list, asks: [{ kind: 'collection', id, name, mine, theirs, clash }] } (`mine` or `theirs` null: taken
// out on that side). Without a `seen` (a device from before this was kept), the old merge: nothing lost, nothing asked.
export function bringCollections(seen, mine, theirs) {
  if (!Array.isArray(seen)) return { list: mergeCollections(theirs, mine), asks: [] };
  const S = new Map(seen.map((c) => [c.id, c])), M = new Map(mine.map((c) => [c.id, c])), T = new Map(theirs.map((c) => [c.id, c]));
  const ids = [...theirs.map((c) => c.id), ...mine.map((c) => c.id).filter((id) => !T.has(id))];
  const list = [], asks = [];
  const ask = (id, m, t, clash) => asks.push({ kind: 'collection', id, name: (t || m).name, mine: m || null, theirs: t || null, clash });
  for (const id of ids) {
    const s = S.get(id), m = M.get(id), t = T.get(id);
    if (m && t) {
      if (sameCollection(m, t)) { list.push(t); continue; }
      if (!s) { list.push(mergeCollections([t], [m])[0]); continue; }   // made on both with one id: joined (ids are chance)
      if (sameCollection(m, s)) { list.push(t); continue; }
      if (sameCollection(t, s)) { list.push(m); continue; }
      const { c, clash } = merge3(s, m, t);
      list.push(c);
      if (clash.length) ask(id, m, t, clash);
    } else if (t) {   // not here: new on the hub, taken out here, or taken out here while it changed there
      if (!s) list.push(t);
      else if (!sameCollection(t, s)) { list.push(t); ask(id, null, t, ['gone']); }
    } else if (m) {
      if (!s) list.push(m);
      else if (!sameCollection(m, s)) { list.push(m); ask(id, m, null, ['gone']); }
    }
  }
  return { list, asks };
}
// What of `list` has to be sent for the hub, which last had `seen`, to have it: the collections new or changed, and the
// ids of those gone; `set` in pieces of at most `most` characters of JSON (the hub takes bodies up to 512 KB).
export function collChangesOf(list, seen, most = 400000) {
  const was = new Map((seen || []).map((c) => [c.id, c])), now = new Set(list.map((c) => c.id));
  const set = list.filter((c) => !was.has(c.id) || !sameCollection(c, was.get(c.id))).map((c) => without(c, 'rev'));
  const drop = [...was.keys()].filter((id) => !now.has(id));
  const pieces = [];
  let piece = [], size = 0;
  for (const c of set) {
    const n = JSON.stringify(c).length;
    if (piece.length && size + n > most) { pieces.push(piece); piece = []; size = 0; }
    piece.push(c);
    size += n;
  }
  if (piece.length) pieces.push(piece);
  return { set, drop, pieces: pieces.length ? pieces : [[]] };
}

// The tags are brought together by their records (js/tags.js, bringTogether): what was put in or taken out, deleted
// or renamed, goes through by itself. One clash is left: one tag renamed here and on the hub to two names. →
// [{ kind: 'rename', from, mine, theirs }].
export function renameAsks(theirLog, myLog) {
  const out = [], seen = new Set();
  const theirs = validLog(theirLog).filter((r) => r.op === 'rename');
  for (const r of validLog(myLog)) {
    if (r.op !== 'rename') continue;
    for (const x of theirs) {
      if (keyOf(x.from) !== keyOf(r.from) || keyOf(x.to) === keyOf(r.to)) continue;
      const k = keyOf(r.from);
      if (seen.has(k)) continue;
      seen.add(k);
      out.push({ kind: 'rename', from: r.from, mine: r.to, theirs: x.to });
    }
  }
  return out;
}

// What waits to be asked, each once: a later ask about the same thing takes the place of the one before.
export const askKey = (a) => a.kind === 'collection' ? 'c:' + a.id : a.kind === 'rename' ? 'r:' + keyOf(a.from) : 'm:' + (a.pairs || []).map((p) => p.from).join('\u0000');
export function addAsks(queue, asks, now = Date.now()) {
  const out = (Array.isArray(queue) ? queue : []).filter((a) => a && !asks.some((b) => askKey(b) === askKey(a)));
  return [...out, ...asks.map((a) => ({ ...a, ts: now }))].slice(-200);
}
// A collection's copy made to keep both: a new id, its name saying where it came from.
export const keptBoth = (c, id, from = 'this device') => ({ ...without(c, 'rev'), id, name: `${c.name} (${from})`.slice(0, 100) });
