// The Move over page (ORGANIZATION.md, step 5; TODO.md, "Step 5"), with nothing of the reader in it: the report of what a
// workspace holds and what each top folder would become, and the writes that move it over. Tested in Node
// (test/moveover.mjs). Nothing here moves a file: a folder becomes a tag that holds it (one item, as an upload's does),
// its inner folders tags of their own if ticked, its front page the tag's, its lock the tag's.

import { asTag, innerFolders, innerTag, mostlySound } from './uploads.js';
import { fold } from './tags.js';

// Top folders that are not made tags, by name (any case): the inbox and the notes are the reader's own; responses are
// left from before; voice memos and Focus Aid's clips are told as Kinds by their folder already, so a tag would only
// repeat that; Apps holds the hub's own apps' files.
export const SKIP_TOPS = ['inbox', 'notes', 'responses', 'Voice memos', 'Focus Aid clips', 'Apps'];
// The starter set's collection (app.js, STARTER_ID) becomes this tag, as the October plan meant (Section 8, 7).
export const STARTER_ID = 'starter', STARTER_TAG = 'cs-learning';
// Past this many inner folders, or when most of it is sound (Music orders itself), the inner folders are not ticked.
export const INNER_TICKED_MOST = 30;

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
const skipped = (name) => SKIP_TOPS.some((s) => s.toLowerCase() === String(name).toLowerCase());
const enc = (p) => String(p).split('/').map(encodeURIComponent).join('/').replace(/\(/g, '%28').replace(/\)/g, '%29');

// What the workspace holds and what would become of it. Everything comes from what the device holds already:
//   paths        every file's path (the list, front pages and book pages included)
//   locks        { folder: { salt, hash } }        served   [top folder names served where they are]
//   collections  the collections (each { id, name, items, parent?, v? })   isGroup(c): one of step 3's already
//   sheets       [{ id, name, rule: { where? } }]   groups   the tags ({ tag, items })   alike  how many sets of versions
//   kept         [paths kept on this device]
export function moveReport({ paths = [], locks = {}, served = [], collections = [], sheets = [], groups = [], alike = 0, kept = [], isGroup = (c) => c?.v === 2 } = {}) {
  const tops = new Map();
  let loose = 0;
  for (const p of paths) {
    const at = String(p).indexOf('/');
    if (at < 0) { loose++; continue; }
    const top = p.slice(0, at);
    (tops.get(top) || tops.set(top, []).get(top)).push({ rel: p });
  }
  const keptIn = (name) => kept.filter((p) => String(p).startsWith(name + '/')).length;
  const out = { folders: [], skipped: [], loose, sameTag: [], collections: { clean: [], notClean: [], groups: 0 }, sheets: [], locked: [], served: [], alike };
  for (const [name, files] of tops) {
    if (skipped(name)) { out.skipped.push({ name, count: files.length }); continue; }
    const inner = innerFolders(files, name), sound = mostlySound(files);
    const lockKeys = Object.keys(locks).filter((k) => k === name || k.startsWith(name + '/'));
    const f = {
      name, count: files.length, tag: asTag(name), inner, sound,
      ticked: !sound && inner.length <= INNER_TICKED_MOST,
      front: files.some((x) => x.rel === name + '/FRONTPAGE.md'),
      locked: lockKeys.length > 0, lockedWhole: !!locks[name]?.hash, served: served.includes(name), kept: keptIn(name),
      tagExists: groups.some((g) => fold(g.tag) === fold(asTag(name))),
    };
    out.folders.push(f);
    if (f.locked) out.locked.push({ name, kept: f.kept, inner: lockKeys.filter((k) => k !== name) });
    if (f.served) out.served.push(name);
  }
  out.folders.sort((a, b) => collator.compare(a.name, b.name));
  out.skipped.sort((a, b) => collator.compare(a.name, b.name));
  // Two folders whose tags would be one ("Week One" and "week-one"): shown, never guessed; each can be given another.
  const byTag = new Map();
  for (const f of out.folders) { const k = fold(f.tag); (byTag.get(k) || byTag.set(k, []).get(k)).push(f.name); }
  out.sameTag = [...byTag.values()].filter((v) => v.length > 1);
  // Collections: those of step 3 already; old ones that translate as they are; and those that do not (one inside
  // another, one holding another, one naming another), which still translate, with what that changes said.
  const ids = new Set(collections.map((c) => c.id));
  for (const c of collections) {
    if (isGroup(c)) { out.collections.groups++; continue; }
    const why = [];
    if (c.parent && ids.has(c.parent)) why.push('it is inside another collection');
    if (collections.some((k) => k.parent === c.id)) why.push('it holds another collection');
    if ((c.items || []).some((it) => String(it.target).startsWith('collection:'))) why.push('it names another collection');
    (why.length ? out.collections.notClean : out.collections.clean).push({ id: c.id, name: c.name, why, starter: c.id === STARTER_ID });
  }
  // Sheets whose places name folders: they go on working (the folders stay), and are listed so they can be changed.
  for (const s of sheets) {
    const where = (s.rule?.where || []).filter((t) => String(t).endsWith('/'));
    if (where.length) out.sheets.push({ id: s.id, name: s.name, where });
  }
  return out;
}

// The review of one folder, as it is to be applied: the tag (the folder's own made a tag, unless one was typed), the
// inner folders ticked, nested under it or each its own, or the folder left as it is (`skip`). `r` is what was kept of
// the review (hub.json's "moveOver".folders[name]), or nothing.
export function reviewed(f, r = {}) {
  return {
    tag: asTag(r.tag ?? f.tag) || '',
    inner: Array.isArray(r.inner) ? r.inner.filter((n) => f.inner.some((i) => i.name === n)) : f.ticked ? f.inner.map((i) => i.name) : [],
    nested: r.nested ?? true,
    skip: !!r.skip,
  };
}

// The writes that move it over, worked out from the report and the review (`review`: { folder: kept review }), in the
// order they are applied (ORGANIZATION.md, step 5, "Applying"); each can be applied twice without harm:
//   tags       [{ tag, targets }]: each folder's tag holding the folder, each inner folder ticked its tag
//   fronts     [{ tag, path }]: the folder's FRONTPAGE.md shown at the top of its tag's page
//   from       [{ tag, folder }]: where the tag came from (its picture is the folder's)
//   tagLocks   { tag: { salt, hash } }: a locked folder's lock, the same password, on its tag (an inner folder's on its)
// `locks`: the folders' locks. A folder skipped, or whose tag is empty, is left as it is.
export function moveWrites(report, review = {}, { locks = {} } = {}) {
  const tags = new Map(), out = { tags: [], fronts: [], from: [], tagLocks: {} };
  const put = (tag, target) => {
    const k = fold(tag);
    const t = tags.get(k) || tags.set(k, { tag, targets: [] }).get(k);
    if (!t.targets.includes(target)) t.targets.push(target);
  };
  for (const f of report.folders) {
    const r = reviewed(f, review[f.name]);
    if (r.skip || !r.tag) continue;
    put(r.tag, enc(f.name) + '/');
    if (f.front) out.fronts.push({ tag: r.tag, path: f.name + '/FRONTPAGE.md' });
    out.from.push({ tag: r.tag, folder: f.name });
    if (locks[f.name]?.hash) out.tagLocks[r.tag] = { salt: locks[f.name].salt, hash: locks[f.name].hash };
    // An inner folder made a tag carries its own lock too, and knows where it came from (24 November 2026, asked: "there
    // are still locked folders but they arent being migrated to tags"), so unlocking either opens both.
    for (const name of r.inner) {
      const t = innerTag(r.tag, name, r.nested), path = f.name + '/' + name;
      if (!t) continue;
      put(t, enc(path) + '/');
      if (locks[path]?.hash) { out.tagLocks[t] = { salt: locks[path].salt, hash: locks[path].hash }; out.from.push({ tag: t, folder: path }); }
    }
  }
  out.tags = [...tags.values()];
  return out;
}

// The tags with the writes' added: an existing tag (compared folded) gains the targets it lacks; a new one is made.
// `labelOf(target)`: what an item is called. Returns a new list; `groups` is left as it is.
export function withTags(groups, writes, labelOf = (t) => t, now = Date.now()) {
  const next = groups.map((g) => ({ ...g, items: [...(g.items || [])] }));
  for (const { tag, targets } of writes.tags) {
    let g = next.find((x) => fold(x.tag) === fold(tag));
    if (!g) { g = { tag, items: [], ts: now }; next.push(g); }
    for (const target of targets) if (!g.items.some((x) => x.target === target)) g.items.push({ label: labelOf(target), target, ts: now });
  }
  return next;
}

// Whether the writes would lock a tag that is not locked yet with that lock (its name folded): a folder made a tag
// before its lock was carried, or locked since, is due again for the lock alone. `tagLocks`: hub.json's.
export function locksDue(writes, tagLocks = {}) {
  const have = new Map(Object.keys(tagLocks).map((k) => [fold(k), tagLocks[k]]));
  return Object.keys(writes.tagLocks).some((t) => have.get(fold(t))?.hash !== writes.tagLocks[t].hash);
}

// The locked folders a report cannot show: their files are not sent to a device that has not unlocked them (the hub
// cuts them from the list), so they are in no folder's line until opened. Each with a password, not open here
// (`isOpen(name)`), not under a top folder that is skipped: { name, top, inside } (`inside`: not a top folder; `deep`: deeper than
// an inner folder, so it can be no tag of its own and stays locked as a folder inside its top folder's tag). Sorted by name. Their names are already in the settings every
// device has (`"locks"`), and the file list shows them as locked: naming them here shows nothing they hold.
export function lockedAway(report, locks = {}, isOpen = () => false) {
  const shown = new Set(report.folders.map((f) => f.name)), out = [];
  for (const name of Object.keys(locks)) {
    if (!locks[name]?.hash || isOpen(name)) continue;
    const top = name.split('/')[0];
    if (skipped(top)) continue;
    // Under a folder that is itself locked and shut here: that one is listed, and opens first.
    if (Object.keys(locks).some((k) => k !== name && name.startsWith(k + '/') && locks[k]?.hash && !isOpen(k))) continue;
    if (name === top && shown.has(top)) continue;
    out.push({ name, top, inside: name !== top, deep: name.split('/').length > 2 });
  }
  return out.sort((a, b) => collator.compare(a.name, b.name));
}

// The steps of applying, in order, and the first not done yet (`done`: hub.json's "moveOver".done): opening the page
// again goes on from there.
export const STEPS = ['copy', 'tags', 'collections', 'fronts', 'locks', 'applied'];
export const nextStep = (done = []) => STEPS.find((s) => !done.includes(s)) || null;
