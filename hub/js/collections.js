// Collections: the user's own folders in the reader (TODO.md, "Collections over the uploads"), kept on the hub as
// hub.json's "collections" (server-cpp/API.md, "Settings"), the same on every device. Each is
// { id, name, parent, ts, items: [{ target, ts }] }: `parent` the id of the collection it is in (none at the top), and
// every item a reference, never a copy: a file's path, a folder's path ending in "/", "#tag" (everything carrying that
// tag), or "collection:<id>" (another collection, seen from here as well). Paths are written as the tags' targets are
// (percent-encoded, app.js's encPath).
//
// This file knows nothing of the page: what a target leads to is the caller's to say (`expand`), so these can be
// checked in Node (test/collections.mjs) and used by the reader (app.js) alike.

export const ID = /^[A-Za-z0-9_-]{1,40}$/;

// The list as the hub or this device kept it, with anything that is not a collection left out; null if it is no list.
export const validCollections = (list) => (Array.isArray(list)
  ? list.filter((c) => c && typeof c.id === 'string' && ID.test(c.id) && typeof c.name === 'string' && Array.isArray(c.items))
    .map((c) => ({ id: c.id, name: c.name, ...(typeof c.parent === 'string' && ID.test(c.parent) ? { parent: c.parent } : {}), ...(Number.isFinite(c.ts) ? { ts: c.ts } : {}),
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
    let p = c.parent && c.parent !== c.id && byId.has(c.parent) ? c.parent : '';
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
  for (let c = byId.get(id), n = 0; c && n <= list.length; c = c.parent ? byId.get(c.parent) : null, n++) { if (out.includes(c)) break; out.unshift(c); }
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
export function merge(a, b) {
  const out = a.map((c) => ({ ...c, items: [...c.items] }));
  for (const c of b) {
    const had = out.find((x) => x.id === c.id);
    if (!had) { out.push({ ...c, items: [...c.items] }); continue; }
    for (const it of c.items) if (!had.items.some((x) => x.target === it.target)) had.items.push(it);
    if ((c.ts || 0) > (had.ts || 0)) { had.name = c.name; if (c.parent) had.parent = c.parent; else delete had.parent; had.ts = c.ts; }
  }
  return out;
}

// The documents a collection holds, by path: what its items lead to, through the collections it refers to as well
// (each once, however it is reached). `expand(target)` is the page's: the paths a file, folder, book or tag target
// stands for; it is not asked about collections, which are followed here.
export function membersOf(list, id, expand, seen = new Set()) {
  const out = new Set(), c = list.find((x) => x.id === id);
  if (!c || seen.has(id)) return out;
  seen.add(id);
  for (const it of c.items) {
    if (targetKind(it.target) === 'collection') { for (const p of membersOf(list, collIdOf(it.target), expand, seen)) out.add(p); continue; }
    for (const p of expand(it.target) || []) out.add(p);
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
