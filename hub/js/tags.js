// Tags (ORGANIZATION.md, step 2; TODO.md, "The hub's organization", step 2), with nothing of the reader in it: their
// names and levels, how a stale list is brought up to date by the records of what was done, and what of a list has to
// be sent. Tested in Node (test/tags.mjs).
//
// A tag is { tag, ts, items: [{ label, target, ts }] } (server-cpp/API.md, "Tags"). Its name may have levels, joined by
// a colon ("mit-courseware:distributed-systems:week-one"): the colon is only read, never stored apart, so a nested tag
// is one string everywhere. A parent matches everything under it (`under`); a parent nobody made by hand (only "a:b"
// exists) is still a line of the tree (`tree`), with nothing of its own.
//
// Records ("tagLog" on the hub): { op: 'rename', from, to, ts }, { op: 'delete', tag, ts }, { op: 'out', tag, target,
// ts }. Each is sent with the change that made it. A list that has not seen a record (a device that was out of reach)
// has it applied before it is joined with the hub's; the hub's own list has had it already. Joining adds and never
// takes away, so it is the records that carry a removal or a rename across.

export const LEVEL_MOST = 40, LEVELS_MOST = 4, NAME_BYTES_MOST = 160;
const bytes = (s) => new TextEncoder().encode(s).length;
const low = (s) => String(s).toLowerCase();
export const keyOf = (tag) => low(tag);

export const validGroups = (g) => (Array.isArray(g) ? g.filter((x) => x && typeof x.tag === 'string' && Array.isArray(x.items)) : null);

// A name as typed, made a tag's name: each level trimmed and cut to 40 characters, an empty level dropped (so "::"
// is one colon and none leads or ends), at most four levels, the whole at most 160 bytes; a leading "#" is not part of
// it. '' when nothing is left. Control characters go.
export function cleanName(raw) {
  const parts = String(raw ?? '').replace(/[\u0000-\u001f\u007f]/g, '').replace(/^#+/, '').split(':')
    .map((p) => [...p.trim().replace(/\s+/g, ' ')].slice(0, LEVEL_MOST).join('').trim()).filter(Boolean);
  let name = parts.slice(0, LEVELS_MOST).join(':');
  while (bytes(name) > NAME_BYTES_MOST) name = [...name].slice(0, -1).join('').replace(/:$/, '');
  return name;
}
export const levels = (tag) => String(tag).split(':');
export const leafOf = (tag) => levels(tag).pop();
export const parentOf = (tag) => (String(tag).includes(':') ? String(tag).slice(0, String(tag).lastIndexOf(':')) : '');
// Every parent of a name, nearest last: "a:b:c" -> ["a", "a:b"].
export const parentsOf = (tag) => levels(tag).slice(0, -1).map((_, i, all) => all.slice(0, i + 1).join(':'));
// Whether `tag` is `parent` or under it (in any case).
export const isUnder = (tag, parent) => { const t = low(tag), p = low(parent); return t === p || t.startsWith(p + ':'); };
// The names of `all` that are `tag` or under it.
export const under = (tag, all) => all.filter((x) => isUnder(x, tag));

// For matching what is typed: lower case, spaces, hyphens and underscores dropped, so "week one", "week-one" and
// "Week_One" are the same.
export const fold = (s) => low(s).replace(/[\s\-_]+/g, '');
// Whether a typed query finds a tag: in any one level, or in the whole name read without its colons.
export function matches(tag, q) {
  const f = fold(q);
  if (!f) return true;
  return levels(tag).some((l) => fold(l).includes(f)) || fold(levels(tag).join('')).includes(f) || fold(tag).includes(f);
}

// The names as a tree: [{ name (its level), path (the whole name), made (a tag of that name exists), kids }], each
// level in the order a person reads it (numbers by value). Parents nobody made are there with `made: false`. Kept in
// Maps, never as an object's keys: a level called "__proto__" is a level like any other.
const natural = (a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
export function tree(names) {
  const root = { kids: new Map() };
  for (const name of names) {
    let at = root, path = '';
    for (const level of levels(name)) {
      path = path ? path + ':' + level : level;
      const k = low(level);
      if (!at.kids.has(k)) at.kids.set(k, { name: level, path, made: false, kids: new Map() });
      at = at.kids.get(k);
    }
    at.made = true;
    at.path = name;
  }
  const out = (node) => [...node.kids.values()].sort((a, b) => natural(a.name, b.name)).map((n) => ({ name: n.name, path: n.path, made: n.made, kids: out(n) }));
  return out(root);
}

const copy = (g) => ({ ...g, items: g.items.map((it) => ({ ...it })) });
// Two tags of one name made one: the items of both (by target; one in both as it was put there last, so joining in
// either order gives the same), the later ts.
function join(into, g) {
  for (const it of g.items) {
    const i = into.items.findIndex((x) => x.target === it.target);
    if (i < 0) into.items.push({ ...it });
    else if ((it.ts || 0) > (into.items[i].ts || 0)) into.items[i] = { ...it };
  }
  if ((g.ts || 0) > (into.ts || 0)) into.ts = g.ts;
  return into;
}
// Two lists joined: every tag of either, a tag in both with the items of both. Nothing is lost by it (a removal on one
// side is carried by a record, not by this).
export function mergeGroups(a, b) {
  const out = (a || []).map(copy), at = new Map(out.map((g, i) => [keyOf(g.tag), i]));
  for (const g of b || []) {
    const i = at.get(keyOf(g.tag));
    if (i === undefined) { at.set(keyOf(g.tag), out.length); out.push(copy(g)); }
    else join(out[i], g);
  }
  return out;
}

// A record, as it is compared and kept: its own key, the same on every device.
export const recordKey = (r) => JSON.stringify([r.op, r.from ?? r.tag ?? '', r.to ?? r.target ?? '', r.ts]);
export function validRecord(r) {
  if (!r || typeof r !== 'object' || typeof r.ts !== 'number') return false;
  if (r.op === 'rename') return typeof r.from === 'string' && typeof r.to === 'string' && !!r.from && !!r.to;
  if (r.op === 'delete') return typeof r.tag === 'string' && !!r.tag;
  if (r.op === 'out') return typeof r.tag === 'string' && typeof r.target === 'string' && !!r.tag && !!r.target;
  return false;
}
export const validLog = (log) => (Array.isArray(log) ? log.filter(validRecord) : []);

// Renaming: the tag `from` and every tag under it take the new name in its place ("a:b" renamed "x" makes "a:b:c"
// "x:c"); one that meets a tag of the new name is joined with it.
export function renameUnder(groups, from, to) {
  const out = [], at = new Map();
  for (const g of groups) {
    const name = isUnder(g.tag, from) ? to + g.tag.slice(from.length) : g.tag, k = keyOf(name);
    if (at.has(k)) join(out[at.get(k)], g);
    else { at.set(k, out.length); out.push({ ...copy(g), tag: name }); }
  }
  return out;
}
// The records applied to a list, oldest first (by ts; one ts twice, in the order given). A rename moves what is under
// the old name, whenever it was put there (a device that added to it while out of reach keeps what it added, under
// the new name). A tag deleted stays deleted unless it was added to after (its ts later than the record's). An item
// taken out stays out unless it was put there again after.
export function applyLog(groups, log) {
  let out = (groups || []).map(copy);
  const records = validLog(log).map((r, i) => [r, i]).sort((x, y) => x[0].ts - y[0].ts || x[1] - y[1]).map((x) => x[0]);
  for (const r of records) {
    if (r.op === 'rename') out = renameUnder(out, r.from, r.to);
    else if (r.op === 'delete') out = out.filter((g) => keyOf(g.tag) !== keyOf(r.tag) || (g.ts || 0) > r.ts);
    else if (r.op === 'out') for (const g of out) if (keyOf(g.tag) === keyOf(r.tag)) g.items = g.items.filter((it) => it.target !== r.target || (it.ts || 0) > r.ts);
  }
  return out;
}

// Bringing two lists together: the hub's (`theirs`, with the records this device has not seen yet, `theirLog`) and
// this device's (`mine`, with the records of its own not yet taken by the hub, `myLog`). Each side has the other's
// records applied, then the two are joined. Applying the records in either order gives the same lists.
export const bringTogether = (theirs, mine, theirLog = [], myLog = []) => mergeGroups(applyLog(theirs, myLog), applyLog(mine, theirLog));

// What a tag holds, as one string, whatever order its keys were written in (the hub's "rev" left out): to tell
// whether a tag differs from the hub's copy of it.
export const sumOf = (g) => {
  const s = JSON.stringify([g.tag, g.ts ?? null, g.items.map((it) => [it.label || '', it.target, it.ts ?? null])]);
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36) + ':' + s.length.toString(36);
};
// The hub's tags as last seen here: each name (in lower case) and the sum of what it held.
export const seenOf = (groups) => Object.fromEntries((groups || []).map((g) => [keyOf(g.tag), sumOf(g)]));
// What of `groups` has to be sent for the hub, which last had `seen`, to have it: the tags new or changed, and the
// names of those gone. Each piece is { set, add, expect }, at most `most` characters of JSON (the hub takes bodies up to
// 512 KB). There is no limit on a tag (24 November 2026, asked): one too large for a piece goes as a set with its first
// items, then as "add" pieces with the rest (POST /api/tags); `expect` is what that tag then holds on the hub, by name in
// lower case, so a hub that does not know "add" (one not restarted) is found out rather than left short.
export function changesOf(groups, seen = {}, most = 400000) {
  const now = new Map((groups || []).map((g) => [keyOf(g.tag), g]));
  const set = [...now.values()].filter((g) => !Object.hasOwn(seen, keyOf(g.tag)) || seen[keyOf(g.tag)] !== sumOf(g)).map(({ rev, ...g }) => g);
  const drop = Object.keys(seen).filter((k) => !now.has(k));
  const pieces = [];
  let piece = { set: [], add: [], expect: {} }, size = 0;
  const flush = () => { if (piece.set.length || piece.add.length) pieces.push(piece); piece = { set: [], add: [], expect: {} }; size = 0; };
  for (const g of set) {
    const n = JSON.stringify(g).length;
    if (n <= most) {
      if (size && size + n > most) flush();
      piece.set.push(g);
      size += n;
      continue;
    }
    // Too large for one piece: its items in runs that fit, the first set, the rest added, each run a piece of its own.
    flush();
    const items = g.items || [], head = JSON.stringify({ ...g, items: [] }).length;
    let run = [], runSize = head, first = true, sent = 0;
    const out = () => {
      sent += run.length;
      const part = { ...g, items: run };
      if (first) piece.set.push(part); else piece.add.push({ tag: g.tag, ts: g.ts, items: run });
      piece.expect[keyOf(g.tag)] = sent;
      first = false;
      flush();
      run = [];
      runSize = head;
    };
    for (const it of items) {
      const k = JSON.stringify(it).length + 1;
      if (run.length && runSize + k > most) out();
      run.push(it);
      runSize += k;
    }
    out();
  }
  flush();
  return { set, drop, pieces: pieces.length ? pieces : [{ set: [], add: [], expect: {} }] };
}

// A tag a file gives itself (its front matter) cannot be renamed in the hub: it is the file's. A rename of it is shown
// as an alias: the name it is shown under, following renames oldest first ("ch-6" renamed "linear-algebra:ch-6").
export function aliasOf(name, log) {
  let now = name;
  const renames = validLog(log).filter((r) => r.op === 'rename').sort((a, b) => a.ts - b.ts);
  for (const r of renames) if (isUnder(now, r.from)) now = r.to + now.slice(r.from.length);
  return now;
}
