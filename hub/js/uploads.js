// Uploads, flattened (ORGANIZATION.md, step 4; TODO.md, "Step 4"), with nothing of the reader in it: what a folder that
// is being uploaded holds, the tags it is to go under, the folder on the hub's disk it is kept in, and which tags a
// file the hub already had (merged by its bytes) is put under instead. Tested in Node (test/uploads.mjs).
//
// The disk is a storage detail: an uploaded folder is still written as `Name/inner/file`, and what the reader shows
// is the tag. So a tag holds the folder (`Name/`, one item for a thousand files), an inner folder ticked holds
// `Name/inner/`, and only a file that was merged into one the hub had elsewhere is held by its own path.

import { cleanName, fold, keyOf } from './tags.js';

const AUDIO = /\.(mp3|m4a|wav|ogg|weba|aiff?|flac|aac|opus|oga)$/i;   // as the reader's isAudio and the server's is_media

// A folder's name made a tag's name, as the reader's tagName makes one: spaces within a level become hyphens.
export const asTag = (s) => cleanName(String(s ?? '').replace(/^#+/, '').split(':').map((l) => l.trim().replace(/\s+/g, '-')).join(':'));

// `files`: [{ rel }] with `rel` beginning with the top folder ("Course/week-1/a.pdf"). The first level of folders
// inside the top one, each with how many files are under it, in natural order; files at the top itself are in none.
export function innerFolders(files, top) {
  const counts = new Map();
  for (const { rel } of files) {
    const parts = String(rel).split('/');
    if (parts[0] !== top || parts.length < 3) continue;
    counts.set(parts[1], (counts.get(parts[1]) || 0) + 1);
  }
  const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
  return [...counts].map(([name, count]) => ({ name, count })).sort((a, b) => collator.compare(a.name, b.name));
}

// Whether most of what is in the folder is sound: Music orders itself by its own metadata, so its inner folders (an
// album's discs, an artist's albums) are not offered ticked.
export const mostlySound = (files) => files.length > 0 && files.filter((f) => AUDIO.test(f.rel || f.name || '')).length * 2 > files.length;

// The tag an inner folder is given: under the upload's tag ("course:week-1") or on its own ("week-1"). '' when the
// name cannot be a tag (a level left empty), or when nesting would make more than four levels.
export function innerTag(main, inner, nested) {
  const leaf = asTag(inner).replace(/:/g, '-');
  if (!leaf) return '';
  if (!nested || !main) return leaf;
  const name = asTag(main + ':' + leaf);
  return name.toLowerCase().endsWith(':' + leaf.toLowerCase()) ? name : '';
}

// The name the folder is kept under on the hub's disk: its own, or, when that is taken, the first of "Name 2",
// "Name 3"… that is free. `taken(name)` says whether a folder of that name (any case) is there already. The tag is
// what the user named; two folders called "Music" from two computers can sit side by side under one tag.
export function freeFolder(name, taken) {
  if (!taken(name)) return name;
  for (let n = 2; n < 10000; n++) if (!taken(`${name} ${n}`)) return `${name} ${n}`;
  return `${name} ${Date.now()}`;
}

// A tag typed that exists already (compared folded: "Week-One" and "week one" are one): the tag as it is kept, or null.
export function existingTag(name, groups) {
  const f = fold(name);
  if (!f) return null;
  return (groups || []).find((g) => fold(g.tag) === f) || null;
}

const enc = (p) => String(p).split('/').map(encodeURIComponent).join('/').replace(/\(/g, '%28').replace(/\)/g, '%29');

// What each tag is to hold once the folder is here. `folder`: its name on the hub's disk; `tags`: the upload's tags;
// `inner`: [{ name, tag }] for the inner folders ticked. Returns [{ tag, target, label }], each tag and target once.
export function folderTargets(folder, tags, inner = []) {
  const out = new Map();
  const put = (tag, target, label) => { const k = keyOf(tag) + '\u0000' + target; if (tag && !out.has(k)) out.set(k, { tag, target, label }); };
  for (const t of tags) put(t, enc(folder) + '/', folder + '/');
  for (const { name, tag } of inner) put(tag, enc(folder + '/' + name) + '/', name + '/');
  return [...out.values()];
}

// The tags a merged file goes under, by its own path on the hub (`same`) since it is not in the folder: the upload's
// tags, and the inner folder's tag when it was in a ticked one. `rel`: where it was in the upload, with the folder's
// name on the hub's disk at its front ("Course 2/week-1/a.pdf").
export function mergedTargets(merged, folder, tags, inner = []) {
  const byInner = new Map(inner.map((i) => [i.name, i.tag]));
  const out = [];
  for (const { rel, same } of merged) {
    const parts = String(rel).split('/'), label = String(same).split('/').pop();
    if (parts[0] !== folder) continue;
    for (const t of tags) out.push({ tag: t, target: enc(same), label });
    const it = parts.length > 2 && byInner.get(parts[1]);
    if (it) out.push({ tag: it, target: enc(same), label });
  }
  return out;
}

// Files small enough for this device to work out their SHA-256 before sending, and ask the hub whether it has them
// (GET /api/have): WebCrypto's digest holds the whole file at once, and a phone will not hold a large one twice.
export const PRECHECK_MOST = 16 * 1024 * 1024;
export const worthAsking = (size) => size > 0 && size <= PRECHECK_MOST;
