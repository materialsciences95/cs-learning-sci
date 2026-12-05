// Collections: the user's own folders in the reader (TODO.md, "Collections over the uploads"), kept on the hub as
// hub.json's "collections" (server-cpp/API.md, "Settings"), the same on every device. Each is
// { id, name, parent, ts, items: [{ target, ts }] }: `parent` the id of the collection it is in (none at the top), and
// every item a reference, never a copy: a file's path, a folder's path ending in "/", "#tag" (everything carrying that
// tag), or "collection:<id>" (another collection, seen from here as well). Paths are written as the tags' targets are
// (percent-encoded, app.js's encPath).
//
// A collection as a group of tags (21 November 2026; ORGANIZATION.md, step 3), marked `v: 2`:
// { id, name, ts, v: 2, own, tags, rule?, except?, keep?, items }
//   tags    the tags it gathers: everything carrying any of them, or a tag under one, is in it
//   own     the one of `tags` that what is put in it by hand goes under (made from its name when it is made or turned
//           into tags; renaming the collection does not rename it)
//   rule    things taken in by a rule as well, every part of it holding (js/rules.js; decided: a collection may
//           carry a rule as well as tags)
//   except  things left out: any part of it that holds leaves a thing out (js/rules.js, caughtBy); the collection
//           says how many and lets them be reviewed
//   keep    targets kept in whatever `except` says (a "keep this one" in the review)
//   items   what has no tag to go under yet (a heading or a note put in it: step 7's), shown as before
// It has no parent: collections do not nest (decided). Members = (what its tags and items lead to) ∪ (what its rule
// finds) − (what its exclusion catches) ∪ what it keeps: `groupMembers`. A collection of the old shape (no `v`) is
// read and shown as before, and turned into this one by `translate` when the user asks.
//
// This file knows nothing of the page: what a target leads to is the caller's to say (`expand`), so these can be
// checked in Node (test/collections.mjs) and used by the reader (app.js) alike.

import { validRule as noteRule, cleanOrder } from './sheets.js';
import { validRule, isEmpty, allHold, caughtBy } from './rules.js';
import { cleanName } from './tags.js';

export const ID = /^[A-Za-z0-9_-]{1,40}$/;
export const TAGS_MOST = 50, KEEP_MOST = 500;
export const isGroup = (c) => !!c && c.v === 2;
const plainTarget = (t) => typeof t === 'string' && t.length > 0 && t.length <= 1000 && !/[\u0000-\u001f\u007f]/.test(t);
const lower = (s) => String(s).toLowerCase();

// The tags of a group as they may be kept: names cleaned (js/tags.js), each once in lower case, at most 50.
export function cleanTags(list) {
  const out = [];
  for (const t of Array.isArray(list) ? list : []) {
    const name = typeof t === 'string' ? cleanName(t) : '';
    if (name && !out.some((x) => lower(x) === lower(name)) && out.length < TAGS_MOST) out.push(name);
  }
  return out;
}
// What a group holds besides its items, cleaned: `own` only if it is one of its tags; a rule kept only if it says
// something; `keep` targets, each once, at most 500.
function groupFields(c) {
  const tags = cleanTags(c.tags), own = typeof c.own === 'string' ? cleanName(c.own) : '';
  const out = { v: 2, tags };
  const mine = own && tags.find((t) => lower(t) === lower(own));
  if (mine) out.own = mine;
  const rule = validRule(c.rule), except = validRule(c.except);
  if (!isEmpty(rule)) out.rule = rule;
  if (!isEmpty(except)) out.except = except;
  const keep = Array.isArray(c.keep) ? [...new Set(c.keep.filter(plainTarget))].slice(0, KEEP_MOST) : [];
  if (keep.length) out.keep = keep;
  // One that shows notes (ORGANIZATION.md, step 7: the sheets folded in; js/sheets.js, "sheets folded into
  // collections"): `show`, its notes rule (a sheet's, without places), its layout, and a sheet's hand arrangement.
  if (c.show === 'notes' || c.show === 'both') out.show = c.show;
  const notes = noteRule(c.notes);
  delete notes.where;
  if (Object.keys(notes).length) out.notes = notes;
  if (c.group === 'type' || c.group === 'date' || c.group === 'hand') out.group = c.group;
  // Arranged by hand (5 December 2026): `order` also names files picked for it ({ path }: a clip, a voice memo), and
  // `fill: false` is one that holds only what was picked (js/sheets.js, matching).
  if (c.curated === true) {
    out.curated = true;
    out.order = cleanOrder(c.order);
    out.hidden = Array.isArray(c.hidden) ? [...new Set(c.hidden.filter((x) => typeof x === 'string' && ID.test(x)))] : [];
    if (c.fill === false) out.fill = false;
  }
  return out;
}

// The list as the hub or this device kept it, with anything that is not a collection left out; null if it is no list.
// A group of tags keeps no parent (collections do not nest).
export const validCollections = (list) => (Array.isArray(list)
  ? list.filter((c) => c && typeof c.id === 'string' && ID.test(c.id) && typeof c.name === 'string' && Array.isArray(c.items))
    .map((c) => ({ id: c.id, name: c.name, ...(c.v !== 2 && typeof c.parent === 'string' && ID.test(c.parent) ? { parent: c.parent } : {}), ...(Number.isFinite(c.ts) ? { ts: c.ts } : {}),
      ...(c.v === 2 ? groupFields(c) : {}),
      items: c.items.filter((it) => it && typeof it.target === 'string' && it.target).map((it) => ({ target: it.target, ...(Number.isFinite(it.ts) ? { ts: it.ts } : {}) })) }))
  : null);

// A new collection's id: the time, then chance; short, and never the same twice on one device within a millisecond.
export const newId = () => 'c' + Date.now().toString(36).slice(-5) + Math.floor(Math.random() * 36 ** 4).toString(36).padStart(4, '0');

// A collection's page in the reader is at this path (a made-up one, as a folder's gallery is at "folder/").
export const collPath = (id) => 'collection:' + id + '/';
export const isCollPath = (p) => typeof p === 'string' && p.startsWith('collection:') && p.endsWith('/');
// The id in a page's path or an item's target ("collection:<id>", with or without the "/").
export const collIdOf = (p) => (typeof p === 'string' && p.startsWith('collection:') ? p.slice(11).replace(/\/$/, '') : '');

// What kind of thing a target names.
export function targetKind(target) {
  if (typeof target !== 'string' || !target) return 'none';
  if (target.startsWith('#')) return 'tag';
  if (target.startsWith('collection:')) return 'collection';
  if (/^https?:/i.test(target)) return 'web';
  const cut = target.indexOf('#');
  if (cut >= 0) return target.slice(cut + 1).startsWith('note:') ? 'note' : 'heading';
  return target.endsWith('/') ? 'folder' : 'file';
}
// The path in a target (decoded; a folder's without its "/"), or '' for a tag, a collection or a web address.
export function targetPath(target) {
  const k = targetKind(target);
  if (k === 'tag' || k === 'collection' || k === 'web' || k === 'none') return '';
  const cut = target.indexOf('#');
  let path = cut < 0 ? target : target.slice(0, cut);
  try { path = decodeURIComponent(path); } catch { /* as it is */ }
  return k === 'folder' ? path.slice(0, -1) : path;
}

// The collections as a tree: `byId`; `kids`, each parent's (the top's under ''), in the list's order; `roots`; and
// `ordered`, every collection depth-first with its depth, for a list to choose from. A parent that names no
// collection, the collection itself, or one that leads back round (a loop the server would have cut) counts as none.
export function tree(list) {
  const byId = new Map(list.map((c) => [c.id, c]));
  const parentOf = (c) => {
    let p = c.parent && c.parent !== c.id && byId.has(c.parent) && !isGroup(byId.get(c.parent)) ? c.parent : '';   // a group of tags holds no collection inside it
    for (let at = p, n = 0; at && n <= list.length; at = byId.get(at)?.parent || '', n++) if (at === c.id) { p = ''; break; }
    return p;
  };
  const kids = new Map([['', []]]);
  for (const c of list) { const p = parentOf(c); if (!kids.has(p)) kids.set(p, []); kids.get(p).push(c); }
  const ordered = [];
  const walk = (p, depth) => { for (const c of kids.get(p) || []) { ordered.push({ id: c.id, depth }); walk(c.id, depth + 1); } };
  walk('', 0);
  return { byId, kids, roots: kids.get(''), ordered };
}
// The way down to a collection: from the top to it, itself last.
export function chain(list, id) {
  const { byId } = tree(list), out = [];
  for (let c = byId.get(id), n = 0; c && n <= list.length; c = c.parent && !isGroup(byId.get(c.parent)) ? byId.get(c.parent) : null, n++) { if (out.includes(c)) break; out.unshift(c); }
  return out;
}
// Everything below a collection (its children, theirs, and so on), by id.
export function below(list, id) {
  const { kids } = tree(list), out = [];
  const walk = (p) => { for (const c of kids.get(p) || []) { out.push(c.id); walk(c.id); } };
  walk(id);
  return out;
}

// Two lists made apart (this device's, kept while the hub was out of reach, and the hub's), as one: a collection in
// both keeps the name, parent and time of the one changed later, and every item of either; one in one list alone is
// kept. Nothing is lost by a merge; a removal made on one side is not carried to the other (as the tags' merge).
// A group of tags is one thing, as a sheet's rule is: where either side is one, the group changed later is taken
// whole (half of two rules would be neither), and an old-shaped side adds only the items it was given after the group
// was made (a device that had not heard of the change, adding to the collection meanwhile).
const copyOf = (c) => ({ ...c, items: c.items.map((it) => ({ ...it })), ...(c.tags ? { tags: [...c.tags] } : {}), ...(c.keep ? { keep: [...c.keep] } : {}) });
export function merge(a, b) {
  const out = a.map(copyOf);
  for (const c of b) {
    const at = out.findIndex((x) => x.id === c.id), had = out[at];
    if (!had) { out.push(copyOf(c)); continue; }
    if (isGroup(had) || isGroup(c)) {
      const g = isGroup(had) && isGroup(c) ? ((c.ts || 0) > (had.ts || 0) ? c : had) : isGroup(c) ? c : had, other = g === c ? had : c;
      const next = copyOf(g);
      for (const it of other.items) if (!isGroup(other) && (it.ts || 0) > (g.ts || 0) && !next.items.some((x) => x.target === it.target)) next.items.push({ ...it });
      out[at] = next;
      continue;
    }
    for (const it of c.items) if (!had.items.some((x) => x.target === it.target)) had.items.push(it);
    if ((c.ts || 0) > (had.ts || 0)) { had.name = c.name; if (c.parent) had.parent = c.parent; else delete had.parent; had.ts = c.ts; }
  }
  return out;
}

// The documents a collection holds, by path: what its items lead to, through the collections it refers to as well
// (each once, however it is reached). `expand(target)` is the page's: the paths a file, folder, book or tag target
// stands for; it is not asked about collections, which are followed here.
// A group of tags is worked out by `groupMembers`, with `ctx` (below) when there is one; without it, from its tags and
// items alone (no rule, nothing left out).
export function membersOf(list, id, expand, seen = new Set(), ctx = null) {
  const out = new Set(), c = list.find((x) => x.id === id);
  if (!c || seen.has(id)) return out;
  seen.add(id);
  if (isGroup(c)) return ctx ? groupMembers(c, { ...ctx, expand }).members : groupMembers(c, { expand, universe: () => [], factsOf: () => ({}) }).members;
  for (const it of c.items) {
    if (targetKind(it.target) === 'collection') { for (const p of membersOf(list, collIdOf(it.target), expand, seen, ctx)) out.add(p); continue; }
    for (const p of expand(it.target) || []) out.add(p);
  }
  return out;
}

// What a group of tags holds (ORGANIZATION.md, step 3):
//   members = (what its tags and items lead to) ∪ (what its rule finds) − (what its exclusion catches) ∪ what it keeps.
// ctx: expand(target) -> paths (a tag brings what is under it, as the reader's expandTarget does); universe() -> every
// path a rule may find; factsOf(path) -> the thing as js/rules.js reads it; now; within(target) -> Set of paths (the
// rules' `where`). → { members: Set, excluded: Map path -> [the parts that caught it], found: Set (what the rule
// brought that no tag did) }. An item naming a collection is not followed: a group does not nest.
export function groupMembers(c, ctx) {
  const base = new Set(), found = new Set(), keep = new Set();
  for (const t of c.tags || []) for (const p of ctx.expand('#' + t) || []) base.add(p);
  for (const it of c.items || []) if (targetKind(it.target) !== 'collection') for (const p of ctx.expand(it.target) || []) base.add(p);
  if (c.rule && !isEmpty(c.rule)) for (const p of ctx.universe()) if (!base.has(p) && allHold(c.rule, ctx.factsOf(p), ctx)) { base.add(p); found.add(p); }
  for (const t of c.keep || []) for (const p of ctx.expand(t) || []) keep.add(p);
  const excluded = new Map(), members = new Set();
  for (const p of base) {
    const by = c.except && !keep.has(p) ? caughtBy(c.except, ctx.factsOf(p), ctx) : [];
    if (by.length) excluded.set(p, by); else members.add(p);
  }
  for (const p of keep) members.add(p);
  return { members, excluded, found };
}

// What a collection stands for as tags, for one that names it (ORGANIZATION.md, step 3, "Translating today's"): a
// group's own tags; an old one's `#tag` items, a tag made from its name for its files and folders, and, followed once,
// what the collections it refers to and those inside it stand for (a loop is cut where it comes back). `tagFor(name)`
// is the reader's: a collection's name made a tag's (app.js, tagName). → { tags, under: Map tag -> [targets to put
// under it], left: [items with no tag to go under: headings, notes, web addresses], followed: [ids] }.
export function tagsFor(list, id, tagFor, seen = new Set(), acc = { tags: [], under: new Map(), left: [], followed: [] }, ownName = null) {
  const c = list.find((x) => x.id === id);
  if (!c || seen.has(id)) return acc;
  const top = seen.size === 0;
  seen.add(id);
  if (!top) acc.followed.push(id);
  const add = (t) => { const n = cleanName(t); if (n && !acc.tags.some((x) => lower(x) === lower(n))) acc.tags.push(n); return n; };
  if (isGroup(c)) { for (const t of c.tags || []) add(t); if (top) acc.left.push(...c.items); return acc; }
  const own = ownName || tagFor(c.name);
  for (const it of c.items) {
    const kind = targetKind(it.target);
    if (kind === 'tag') add(it.target.slice(1));
    else if (kind === 'file' || kind === 'folder') {
      const n = add(own);
      if (!n) continue;
      const key = lower(n);
      if (!acc.under.has(key)) acc.under.set(key, { tag: n, targets: [] });
      const u = acc.under.get(key);
      if (!u.targets.includes(it.target)) u.targets.push(it.target);
    } else if (kind === 'collection') tagsFor(list, collIdOf(it.target), tagFor, seen, acc);
    else if (top) acc.left.push(it);   // a heading or a note of the collection itself; those of one it refers to stay there
  }
  for (const k of list) if (k.parent === id && !isGroup(k)) tagsFor(list, k.id, tagFor, seen, acc);
  return acc;
}
// One old collection turned into a group of tags: its id kept (pins, auto-download and open tabs go on working), its
// tags what `tagsFor` gives, its own tag (`ownName`, the user's word in the dialog, else its name made a tag's) first
// and kept for what is put in it later. The collections inside it are let out to the top (`freed`), unchanged.
// → { coll, under: [{ tag, targets }] (to be put under those tags first), freed: [ids], followed: [ids] }.
export function translate(list, id, tagFor, ownName = null, now = Date.now()) {
  const c = list.find((x) => x.id === id);
  if (!c || isGroup(c)) return null;
  const own = cleanName(ownName || tagFor(c.name)) || 'collection';
  const acc = tagsFor(list, id, tagFor, new Set(), { tags: [own], under: new Map(), left: [], followed: [] }, own);
  const tags = acc.tags.slice(0, TAGS_MOST);
  const coll = { id: c.id, name: c.name, ts: now, v: 2, own: tags[0], tags, items: acc.left.map((it) => ({ ...it })) };
  return { coll, under: [...acc.under.values()].map((u) => ({ tag: u.tag, targets: u.targets })), freed: list.filter((k) => k.parent === id).map((k) => k.id), followed: acc.followed };
}
// Where things put into a group by hand go: a tag joins its tags; a collection joins by what it stands for (tagsFor);
// a file or a folder goes under its own tag; anything else (a heading, a note) is an item. → { tags (to add to the
// group), under (targets for its own tag), items (targets), alsoUnder: [{ tag, targets }] (an old collection's files,
// under the tag made from its name) }.
export function placeIn(list, c, targets, tagFor) {
  const out = { tags: [], under: [], items: [], alsoUnder: [] };
  for (const t of targets) {
    const kind = targetKind(t);
    if (kind === 'tag') { const n = cleanName(t.slice(1)); if (n) out.tags.push(n); }
    else if (kind === 'collection') {
      if (collIdOf(t) === c.id) continue;
      const acc = tagsFor(list, collIdOf(t), tagFor);
      out.tags.push(...acc.tags);
      out.alsoUnder.push(...[...acc.under.values()].map((u) => ({ tag: u.tag, targets: u.targets })));
    } else if (kind === 'file' || kind === 'folder') out.under.push(t);
    else if (kind !== 'none') out.items.push(t);
  }
  return out;
}

// The folders at the top of the workspace that are in some collection: those whose own line ("name/") is an item.
// A folder with only a file of its own filed is not: the whole of it is still unfiled.
export function filedTops(list) {
  const out = new Set();
  for (const c of list) for (const it of c.items) {
    if (targetKind(it.target) !== 'folder') continue;
    const path = targetPath(it.target);
    if (path && !path.includes('/')) out.add(path);
  }
  return out;
}
