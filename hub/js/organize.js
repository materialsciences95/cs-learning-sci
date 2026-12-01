// Organize: the occasional migration dialog (22 November 2026, asked; ORGANIZATION.md, Section 8, "Organize, the
// dialog"; TODO.md, "Organize: the migration dialog"), with nothing of the reader in it. Every file of the workspace in
// one table, with what can be changed on it written into a draft first, never straight onto the hub: tags put on or
// taken off (nested with a colon), a tag renamed (which is how flat tags are put under a parent), a file's details,
// collections made as groups of tags, versions said to be one document or not, exact copies taken off. The draft is
// kept on the device as it is made, so the dialog can be left and picked up where it was; nothing is written to the hub
// until "Apply", and then as a plan worked out here (`planApply`), each part of which the reader writes through the
// routes it already has. The folders made tags are the Move over page's review (hub.json's "moveOver".folders,
// js/moveover.js), shared with it, so the two never disagree. Tested in Node (test/organize.mjs).

import { cleanName, fold, isUnder } from './tags.js';
import { cleanField, FIELDS } from './meta.js';
import { ID, newId } from './collections.js';
import { asTag } from './uploads.js';
import { cleanName as cleanFileName } from './rename.js';
import { parse as parseTerms, termIn } from './find.js';
import { keptBy, keptSays } from './keptby.js';

// Bounds: a draft lives in the device's small store (mirrored into IndexedDB), so it may not grow with the library.
export const PATHS_MOST = 5000;          // files a draft may hold tag changes for, and details for (each)
export const TAGS_PER_PATH = 20;         // tags put on or taken off one file
export const RENAMES_MOST = 200;
export const COLLS_MOST = 50, COLL_PATHS_MOST = 2000, COLL_TAGS_MOST = 50;
export const ALIKE_MOST = 500;           // versions said one, and pairs said apart
export const REMOVE_MOST = 500;          // exact copies to take off the hub
export const HASHES_MOST = 5000;         // what "check by content" found, kept so it is not asked again
export const SELECTED_MOST = 2000;       // the rows picked, kept for picking up
export const PATTERNS_KEPT = 10;         // name patterns used lately, offered again
export const TABS = ['files', 'folders', 'colls', 'tags', 'same', 'changes'];
export const EDITS_MOST = 500;           // collections already on the hub a draft may change (the hub keeps 500)
export const SHOWS = ['all', 'untagged', 'changed', 'exact', 'similar'];
export const COLUMNS = ['name', 'folder', 'kind', 'type', 'size', 'changed', 'added', 'opened', 'tags'];
// The columns whose value may be unknown (no size, no time): those go last whichever way the order runs.
const MAY_BE_UNKNOWN = new Set(['size', 'added', 'opened']);

const low = (s) => String(s).toLowerCase();
const plain = (s, most = 1000) => typeof s === 'string' && s.length > 0 && s.length <= most && !/[\u0000-\u001f\u007f]/.test(s);
const obj = (x) => (x && typeof x === 'object' && !Array.isArray(x) ? x : {});
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
const natural = (a, b) => collator.compare(String(a), String(b)) || (String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0);
const sameTag = (a, b) => fold(a) === fold(b);
// Every key of a plain object, never through its prototype (a path called "__proto__" is a path like any other).
const own = (o) => Object.keys(o).filter((k) => Object.prototype.hasOwnProperty.call(o, k));
const dict = () => Object.create(null);
// A file another program keeps in the workspace (js/keptby.js: the job app's Apps/JobAppApp/) is in the table, and
// nothing in a draft may name it: not a tag, a detail, a name, a collection, a set of versions, a copy to take off.
// Every way into the draft passes its paths through `ours`, and a draft read back is shed of them (`shed`).
const theirs = (p) => !!keptBy(p);
const ours = (paths) => (Array.isArray(paths) ? paths : [...paths]).filter((p) => !theirs(p));
function shed(d) {
  for (const part of [d.add, d.drop, d.meta, d.names, d.hashes]) for (const p of own(part)) if (theirs(p)) delete part[p];
  d.remove = ours(d.remove);
  for (const p of own(d.carry || {})) if (theirs(p) || theirs(d.carry[p])) delete d.carry[p];
  for (const c of d.colls) c.paths = ours(c.paths);
  for (const id of own(d.edits || {})) d.edits[id].paths = ours(d.edits[id].paths);
  d.alike.same = d.alike.same.map(ours).filter((l) => l.length >= 2);
  d.alike.apart = d.alike.apart.filter((l) => !l.some(theirs));
  if (Array.isArray(d.view?.sel)) d.view.sel = ours(d.view.sel);
  return d;
}

export function emptyDraft(now = Date.now()) {
  return { v: 1, at: now, add: dict(), drop: dict(), meta: dict(), names: dict(), renames: [], colls: [], edits: dict(), alike: { same: [], apart: [] }, remove: [], carry: dict(), hashes: dict(), view: {} };
}

// A draft as it was kept (on this device, maybe by an older reader, maybe damaged): only what a draft may hold, each
// part cut to its bound. Never throws.
export function validDraft(raw, now = Date.now()) {
  const d = obj(raw), out = emptyDraft(Number.isFinite(d.at) ? d.at : now);
  const tagLists = (src, into) => {
    for (const p of own(obj(src)).slice(0, PATHS_MOST)) {
      if (!plain(p)) continue;
      const list = [];
      for (const t of Array.isArray(src[p]) ? src[p] : []) { const n = typeof t === 'string' ? cleanName(t) : ''; if (n && !list.some((x) => sameTag(x, n)) && list.length < TAGS_PER_PATH) list.push(n); }
      if (list.length) into[p] = list;
    }
  };
  tagLists(d.add, out.add);
  tagLists(d.drop, out.drop);
  for (const p of own(obj(d.meta)).slice(0, PATHS_MOST)) {
    if (!plain(p)) continue;
    const f = obj(d.meta[p]), kept = {};
    for (const k of FIELDS) {
      const v = f[k];
      if (v === '') kept[k] = '';
      else if ((typeof v === 'string' || Number.isFinite(v)) && cleanField(k, v) !== '') kept[k] = cleanField(k, v);
    }
    if (Object.keys(kept).length) out.meta[p] = kept;
  }
  // The names the hub is to show for files (js/rename.js): a name with no slash or control character, at most 200.
  for (const p of own(obj(d.names)).slice(0, PATHS_MOST)) { const n = typeof d.names[p] === 'string' ? cleanFileName(d.names[p]) : ''; if (plain(p) && n) out.names[p] = n; }
  for (const r of Array.isArray(d.renames) ? d.renames : []) {
    const from = typeof r?.from === 'string' ? cleanName(r.from) : '', to = typeof r?.to === 'string' ? cleanName(r.to) : '';
    if (from && to && !sameTag(from, to) && out.renames.length < RENAMES_MOST) out.renames.push({ from, to });
  }
  for (const c of Array.isArray(d.colls) ? d.colls : []) {
    const name = typeof c?.name === 'string' ? c.name.trim().replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 100) : '';
    if (!name || !ID.test(c?.id || '') || out.colls.length >= COLLS_MOST || out.colls.some((x) => x.id === c.id)) continue;
    const tags = [];
    for (const t of Array.isArray(c.tags) ? c.tags : []) { const n = typeof t === 'string' ? cleanName(t) : ''; if (n && !tags.some((x) => sameTag(x, n)) && tags.length < COLL_TAGS_MOST) tags.push(n); }
    const paths = [...new Set((Array.isArray(c.paths) ? c.paths : []).filter((p) => plain(p)))].slice(0, COLL_PATHS_MOST);
    out.colls.push({ id: c.id, name, tags, paths });
  }
  // Collections already on the hub, changed: tags it is to gather (`add`), tags it is to stop gathering (`drop`), files
  // put in it (under its own tag). By id; the collection itself is looked up only when the plan is made.
  for (const id of own(obj(d.edits))) {
    if (!ID.test(id) || own(out.edits).length >= EDITS_MOST) continue;
    const e = obj(d.edits[id]), add = [], drop = [];
    for (const [src, into] of [[e.add, add], [e.drop, drop]]) for (const t of Array.isArray(src) ? src : []) { const n = typeof t === 'string' ? cleanName(t) : ''; if (n && !add.some((x) => sameTag(x, n)) && !drop.some((x) => sameTag(x, n)) && into.length < COLL_TAGS_MOST) into.push(n); }
    const paths = [...new Set((Array.isArray(e.paths) ? e.paths : []).filter((p) => plain(p)))].slice(0, COLL_PATHS_MOST);
    if (add.length || drop.length || paths.length) out.edits[id] = { add, drop, paths };
  }
  const a = obj(d.alike);
  out.alike.same = (Array.isArray(a.same) ? a.same : []).map((l) => [...new Set((Array.isArray(l) ? l : []).filter((p) => plain(p)))]).filter((l) => l.length >= 2).slice(0, ALIKE_MOST);
  out.alike.apart = (Array.isArray(a.apart) ? a.apart : []).filter((l) => Array.isArray(l) && l.length === 2 && plain(l[0]) && plain(l[1]) && l[0] !== l[1]).map((l) => [l[0], l[1]]).slice(0, ALIKE_MOST);
  out.remove = [...new Set((Array.isArray(d.remove) ? d.remove : []).filter((p) => plain(p)))].slice(0, REMOVE_MOST);
  // An exact copy taken off with its notes put on the copy kept (keepOne): only for a copy being taken off.
  for (const p of own(obj(d.carry))) { const to = d.carry[p]; if (out.remove.includes(p) && plain(to) && to !== p) out.carry[p] = to; }
  for (const p of own(obj(d.hashes)).slice(-HASHES_MOST)) {
    const h = obj(d.hashes[p]);
    if (plain(p) && /^[0-9a-f]{64}$/.test(h.sha256 || '') && Number.isFinite(h.size)) out.hashes[p] = { sha256: h.sha256, size: h.size, changed: Number.isFinite(h.changed) ? h.changed : 0 };
  }
  const v = obj(d.view);
  out.view = {
    tab: TABS.includes(v.tab) ? v.tab : 'files',
    q: typeof v.q === 'string' ? v.q.slice(0, 200) : '',
    any: v.any !== false,   // any term unless every term was chosen (29 November 2026, asked: "should be OR")
    kind: typeof v.kind === 'string' && /^[a-z]{0,20}$/.test(v.kind) ? v.kind : '',
    top: typeof v.top === 'string' ? v.top.slice(0, 1000) : '',
    show: SHOWS.includes(v.show) ? v.show : 'all',
    sort: COLUMNS.includes(v.sort?.col) ? { col: v.sort.col, dir: v.sort.dir === -1 ? -1 : 1 } : { col: 'folder', dir: 1 },
    scroll: obj(v.scroll),
    sel: [...new Set((Array.isArray(v.sel) ? v.sel : []).filter((p) => plain(p)))].slice(0, SELECTED_MOST),
    open: plain(v.open) ? v.open : '',
    // Names by pattern: the panel open or not, what is typed in it, and the last few used, to choose again.
    pattern: { on: !!v.pattern?.on, match: typeof v.pattern?.match === 'string' ? v.pattern.match.slice(0, 300) : '', to: typeof v.pattern?.to === 'string' ? v.pattern.to.slice(0, 300) : '', only: v.pattern?.only !== false, details: !!v.pattern?.details, tail: ['folder', 'path'].includes(v.pattern?.tail) ? v.pattern.tail : '' },
    patterns: (Array.isArray(v.patterns) ? v.patterns : []).filter((x) => typeof x?.match === 'string' && typeof x?.to === 'string' && x.match.length <= 300 && x.to.length <= 300).slice(0, PATTERNS_KEPT).map((x) => ({ match: x.match, to: x.to })),
  };
  for (const k of own(out.view.scroll)) if (!TABS.includes(k) || !Number.isFinite(out.view.scroll[k])) delete out.view.scroll[k];
  if (d.applying && typeof d.applying === 'object') out.applying = { done: (Array.isArray(d.applying.done) ? d.applying.done : []).filter((s) => APPLY_STEPS.includes(s)), copy: typeof d.applying.copy === 'string' ? d.applying.copy : '', at: Number.isFinite(d.applying.at) ? d.applying.at : now,
    // What a run stopped part way had done and said so far (the tags renamed, the lines for the record): text only.
    said: (Array.isArray(d.applying.said) ? d.applying.said : []).filter((s) => typeof s === 'string').slice(0, 40).map((s) => s.slice(0, 2000)), removed: Number.isInteger(d.applying.removed) && d.applying.removed > 0 ? d.applying.removed : 0, moved: Number.isInteger(d.applying.moved) && d.applying.moved > 0 ? d.applying.moved : 0, renamed: (Array.isArray(d.applying.renamed) ? d.applying.renamed : []).filter((s) => typeof s === 'string').slice(0, RENAMES_MOST).map((s) => s.slice(0, 400)) };
  if (d.last && typeof d.last === 'object') out.last = { at: Number.isFinite(d.last.at) ? d.last.at : 0, copy: typeof d.last.copy === 'string' ? d.last.copy : '', said: (Array.isArray(d.last.said) ? d.last.said : []).filter((s) => typeof s === 'string').slice(0, 40) };
  return shed(out);   // a draft kept before the rule, or by hand: nothing of another program's files stays in it
}

// ---- changing the draft (each returns the draft, changed in place) -------------------------------------------------
const listOf = (into, p) => (into[p] ||= []);
const takeFrom = (into, p, tag) => {
  if (!into[p]) return false;
  const before = into[p].length;
  into[p] = into[p].filter((x) => !sameTag(x, tag));
  if (!into[p].length) delete into[p];
  return before !== (into[p]?.length || 0);
};
// Tags put on files. A tag that was to be taken off one of them is simply not taken off (the two cancel). Returns
// how many paths could not be held (past PATHS_MOST).
export function addTags(d, paths, tags) {
  let over = 0;
  paths = ours(paths);
  for (const raw of tags) {
    const tag = cleanName(raw);
    if (!tag) continue;
    for (const p of paths) {
      if (takeFrom(d.drop, p, tag)) continue;
      if (!d.add[p] && own(d.add).length >= PATHS_MOST) { over++; continue; }
      const l = listOf(d.add, p);
      if (!l.some((x) => sameTag(x, tag)) && l.length < TAGS_PER_PATH) l.push(tag);
    }
  }
  return over;
}
// Tags taken off files (only where the file is under the tag itself: the plan leaves out the rest, and says so). A tag
// that was only to be put on is no longer put on.
export function dropTags(d, paths, tags) {
  let over = 0;
  paths = ours(paths);
  for (const raw of tags) {
    const tag = cleanName(raw);
    if (!tag) continue;
    for (const p of paths) {
      if (takeFrom(d.add, p, tag)) continue;
      if (!d.drop[p] && own(d.drop).length >= PATHS_MOST) { over++; continue; }
      const l = listOf(d.drop, p);
      if (!l.some((x) => sameTag(x, tag)) && l.length < TAGS_PER_PATH) l.push(tag);
    }
  }
  return over;
}
// Details set on files: `fields` { field: value }, '' meaning "none" (it outvotes what the file says); `null` as a
// value takes that field out of the draft (back to what the hub has).
export function setFields(d, paths, fields) {
  let over = 0;
  for (const p of ours(paths)) {
    if (!d.meta[p] && own(d.meta).length >= PATHS_MOST) { over++; continue; }
    const m = { ...(d.meta[p] || {}) };
    for (const f of FIELDS) {
      if (!(f in fields)) continue;
      if (fields[f] === null) { delete m[f]; continue; }
      const v = fields[f] === '' ? '' : cleanField(f, fields[f]);
      if (fields[f] !== '' && v === '') continue;
      m[f] = v;
    }
    if (Object.keys(m).length) d.meta[p] = m; else delete d.meta[p];
  }
  return over;
}
// Names the hub is to show for files: `names` { path: name }, a name cleaned (no slash, no control character), and
// null or '' taking it out of the draft. Returns how many could not be held.
export function setNames(d, names) {
  let over = 0;
  for (const [p, raw] of Object.entries(names)) {
    if (!plain(p) || theirs(p)) continue;
    const n = raw == null || raw === '' ? '' : cleanFileName(raw);
    if (!n) { delete d.names[p]; continue; }
    if (!d.names[p] && own(d.names).length >= PATHS_MOST) { over++; continue; }
    d.names[p] = n;
  }
  return over;
}
// A pattern and its template kept among the last used (the newest first), to be chosen again.
export function keepPattern(d, match, to) {
  if (!match || !to) return;
  d.view.patterns = [{ match, to }, ...(d.view.patterns || []).filter((x) => x.match !== match || x.to !== to)].slice(0, PATTERNS_KEPT);
}
// A tag renamed: everything under it follows (a parent renamed renames its children), on the hub and in the draft's
// own changes, which are planned under the new name. "a" renamed "course:a" is how a tag is put under a parent.
export function renameInDraft(d, from, to) {
  from = cleanName(from); to = cleanName(to);
  if (!from || !to || sameTag(from, to) || d.renames.length >= RENAMES_MOST) return false;
  d.renames.push({ from, to });
  return true;
}
// A name as it will be once the draft's renames are applied, in order.
export function through(tag, renames = []) {
  let t = tag;
  for (const r of renames) if (isUnder(t, r.from)) t = r.to + t.slice(r.from.length);
  return t;
}
// A collection to make: a group of tags (step 3), gathering `tags`, with `paths` put under its own tag (named from its
// name, as the reader names a group's own tag). Returns it, or null past the bound or without a name.
export function newCollection(d, { name, tags = [], paths = [] }, makeId = newId) {
  name = String(name || '').trim().replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 100);
  if (!name || d.colls.length >= COLLS_MOST) return null;
  const c = { id: makeId(), name, tags: [], paths: [...new Set(ours(paths).filter((p) => plain(p)))].slice(0, COLL_PATHS_MOST) };
  for (const t of tags) { const n = cleanName(t); if (n && !c.tags.some((x) => sameTag(x, n)) && c.tags.length < COLL_TAGS_MOST) c.tags.push(n); }
  d.colls.push(c);
  return c;
}
// Files put in a collection of the draft.
export function addToNew(d, id, paths) {
  const c = d.colls.find((x) => x.id === id);
  if (!c) return 0;
  const had = new Set(c.paths);
  let n = 0;
  for (const p of ours(paths)) if (plain(p) && !had.has(p) && c.paths.length < COLL_PATHS_MOST) { c.paths.push(p); had.add(p); n++; }
  return n;
}
// A collection already on the hub, changed in the draft (the collection maker in Organize, 24 November 2026, asked):
// tags it is to gather (`add`), tags it is to stop gathering (`drop`), files put in it (`paths`, under its own tag
// when applied). A tag added takes back the same tag dropped, and the other way. Returns how many were new.
export function editCollection(d, id, { add = [], drop = [], paths = [] } = {}) {
  if (!ID.test(String(id || ''))) return 0;
  d.edits ||= dict();
  if (!d.edits[id] && own(d.edits).length >= EDITS_MOST) return 0;
  const e = d.edits[id] || { add: [], drop: [], paths: [] };
  let n = 0;
  for (const [list, into, other] of [[add, e.add, e.drop], [drop, e.drop, e.add]]) for (const t of list) {
    const name = cleanName(String(t || '').replace(/^#+/, ''));
    if (!name) continue;
    const was = other.findIndex((x) => sameTag(x, name));
    if (was >= 0) { other.splice(was, 1); n++; continue; }
    if (!into.some((x) => sameTag(x, name)) && into.length < COLL_TAGS_MOST) { into.push(name); n++; }
  }
  const had = new Set(e.paths);
  for (const p of ours(paths)) if (plain(p) && !had.has(p) && e.paths.length < COLL_PATHS_MOST) { e.paths.push(p); had.add(p); n++; }
  if (e.add.length || e.drop.length || e.paths.length) d.edits[id] = e; else delete d.edits[id];
  return n;
}
// Versions of one document (`same`), or two files that are not (`apart`): what the reader keeps as hub.json's "alike".
export function sayAlike(d, paths, same = true) {
  paths = [...new Set(ours(paths).filter((p) => plain(p)))];
  if (paths.length < 2) return false;
  if (same) {
    d.alike.apart = d.alike.apart.filter(([a, b]) => !(paths.includes(a) && paths.includes(b)));
    if (d.alike.same.length < ALIKE_MOST) d.alike.same.push(paths);
  } else {
    const [first, ...rest] = paths;
    for (const p of rest) if (d.alike.apart.length < ALIKE_MOST && !d.alike.apart.some(([a, b]) => (a === first && b === p) || (a === p && b === first))) d.alike.apart.push([first, p]);
    d.alike.same = d.alike.same.filter((l) => !paths.every((p) => l.includes(p)));
  }
  return true;
}
// Exact copies to take off the hub (each kept aside seven days by the hub, as any file removed is).
export function markRemove(d, paths, on = true) {
  for (const p of paths) {
    if (!plain(p)) continue;
    if (on && theirs(p)) continue;   // never a file another program keeps
    if (on) { if (!d.remove.includes(p) && d.remove.length < REMOVE_MOST) d.remove.push(p); }
    else { d.remove = d.remove.filter((x) => x !== p); delete d.carry[p]; }
  }
}
// Exact copies made one (24 November 2026, asked: "replace them all with one … so its not a bunch of clutter and/or
// notes dont get lost on different versions"): every copy but `keeper` taken off when applied, the notes on each put
// on `keeper` first (POST /api/notes/move, which checks the two are the same bytes; ids, anchors and replies as they
// were). Give the set the same tags and details first (matchSet) so nothing said of a copy is lost with it.
export function keepOne(d, keeper, others) {
  if (!plain(keeper) || theirs(keeper)) return;
  for (const p of others) {
    if (p === keeper || !plain(p) || theirs(p)) continue;
    markRemove(d, [p]);
    if (d.remove.includes(p)) d.carry[p] = keeper;
  }
}
// The same tags and details on every copy of a set (24 November 2026, asked: "duplicates all get applied the same
// metadata … a clear button so they're all the same"): `rows` the set's lines (rowOf), `keeper` the one whose details
// win where two copies say different things; a field only one copy has is given to all. Tags: every tag any copy
// carries (its own, its folder's, put on in the draft) put on the others. Into the draft; returns how many changes.
export function matchSet(d, rows, keeper = '') {
  rows = rows.filter((r) => r && !r.keptBy && plain(r.path));
  if (rows.length < 2) return 0;
  const first = rows.find((r) => r.path === keeper) || rows[0], order = [first, ...rows.filter((r) => r !== first)];
  const live = (r) => [...r.tags.filter((t) => !t.off).map((t) => t.tag), ...r.adds];
  const all = [];
  for (const r of order) for (const t of live(r)) if (!all.some((x) => sameTag(x, t))) all.push(t);
  let n = 0;
  for (const r of rows) {
    const missing = all.filter((t) => !live(r).some((x) => sameTag(x, t)));
    if (missing.length) { addTags(d, [r.path], missing); n += missing.length; }
  }
  for (const f of FIELDS) {
    const src = order.find((r) => String(r.details[f] ?? '') !== '');
    if (!src) continue;
    const v = src.details[f];
    for (const r of rows) if (String(r.details[f] ?? '') !== String(v)) { setFields(d, [r.path], { [f]: v }); n++; }
  }
  return n;
}
// What "check by content" found, kept until the file changes.
export function keepHash(d, path, { sha256, size, changed = 0 }) {
  if (!plain(path) || theirs(path) || !/^[0-9a-f]{64}$/.test(sha256 || '') || !Number.isFinite(size)) return;
  delete d.hashes[path];
  d.hashes[path] = { sha256, size, changed };
  const keys = own(d.hashes);
  for (let i = 0; i < keys.length - HASHES_MOST; i++) delete d.hashes[keys[i]];
}
export const hashFresh = (h, size, changed) => !!h && h.size === size && (!changed || !h.changed || h.changed === changed);

// ---- the table -----------------------------------------------------------------------------------------------------
export const typeOf = (path) => { const m = /\.([a-z0-9]{1,8})$/i.exec(String(path).split('/').pop()); return m ? m[1].toUpperCase() : ''; };
export const topOf = (path) => { const at = String(path).indexOf('/'); return at < 0 ? '' : path.slice(0, at); };
export const folderOf = (path) => { const at = String(path).lastIndexOf('/'); return at < 0 ? '' : path.slice(0, at); };
// One line of the table, from what the caller knows of a file:
//   item   { path, name (as shown), changed, added (made on the hub's disk), opened (last opened on this device): seconds,
//            0 or absent when not known; size (bytes or null) }
//   ctx    { kind(item) → Kind id, tags(path) → [{ tag, how: 'own' | 'folder' | 'file' }], details(path) → { field },
//            exact(path) → set number or -1, similar(path) → set number or -1, draft,
//            removing, inColl: Sets of the draft's copies to remove and files put in its collections (rowSets), so a
//            table of thousands does not look through the draft once a line }
// A file another program keeps (js/keptby.js) is a line too, with `keptBy` saying whose ("kept by the job app") and
// nothing else of the hub's on it: no tag, detail, name, set or change.
export function rowOf(item, ctx) {
  const d = ctx.draft || emptyDraft(), path = item.path, renames = d.renames;
  if (theirs(path)) {
    return {
      path, name: item.name || path.split('/').pop(), folder: folderOf(path), top: topOf(path), kind: 'other', type: typeOf(path),
      size: Number.isFinite(item.size) ? item.size : null, changed: item.changed || 0,
      added: Number.isFinite(item.added) && item.added > 0 ? item.added : null, opened: null,
      tags: [], adds: [], details: {}, edited: [], newName: null, exact: -1, similar: -1, remove: false, pending: false, keptBy: keptSays(path),
    };
  }
  const held = (ctx.tags?.(path) || []).map((t) => ({ ...t, tag: through(t.tag, renames) }));
  const drops = (d.drop[path] || []).map((t) => through(t, renames));
  const adds = (d.add[path] || []).map((t) => through(t, renames)).filter((t) => !held.some((h) => sameTag(h.tag, t)));
  const now = ctx.details?.(path) || {}, mine = d.meta[path] || {};
  const tags = held.map((h) => ({ ...h, off: h.how === 'own' && drops.some((t) => sameTag(t, h.tag)) }));
  const removing = ctx.removing ? ctx.removing.has(path) : d.remove.includes(path), inColl = ctx.inColl ? ctx.inColl.has(path) : d.colls.some((c) => c.paths.includes(path)) || Object.values(d.edits || {}).some((e) => e.paths.includes(path));
  return {
    path, name: item.name || path.split('/').pop(), folder: folderOf(path), top: topOf(path),
    kind: ctx.kind?.(item) || '', type: typeOf(path), size: Number.isFinite(item.size) ? item.size : null, changed: item.changed || 0,
    added: Number.isFinite(item.added) && item.added > 0 ? item.added : null, opened: Number.isFinite(item.opened) && item.opened > 0 ? item.opened : null,
    tags, adds, details: { ...now, ...mine }, edited: Object.keys(mine), newName: d.names[path] || null,
    exact: ctx.exact?.(path) ?? -1, similar: ctx.similar?.(path) ?? -1,
    remove: removing, keptBy: '',
    pending: adds.length > 0 || tags.some((t) => t.off) || Object.keys(mine).length > 0 || removing || inColl || !!d.names[path],
  };
}
// The Sets rowOf looks in, made once for a table.
export const rowSets = (d) => ({ removing: new Set(d.remove), inColl: new Set([...d.colls.flatMap((c) => c.paths), ...Object.values(d.edits || {}).flatMap((e) => e.paths)]) });
// What the table shows: `f` { q, any, kind, top ('' for all, '/' for the files at the top), show (one of SHOWS) }.
// `q` is read as the reader's search is (js/find.js; 22 November 2026, asked: "Add a filter search to organize too"):
// terms between ", ", each found as a string or as keywords in a file's path, name, new name, type, tags and details;
// a term "#name" asks for what carries that tag (a parent its children); every term must be found, or with `any` one
// (the draft's view has `any` on unless every term was chosen: validDraft).
// What the find box asks, read once: its #tags and its terms between ", ".
function asked(f) {
  const raw = String(f.q || '').split(/,\s+/).map((x) => x.trim()).filter(Boolean);
  const tagsAsked = raw.filter((x) => x.startsWith('#') && x.length > 1).map((x) => x.slice(1).toLowerCase());
  const terms = parseTerms(raw.filter((x) => !x.startsWith('#')).join(', '));
  return { tagsAsked, terms, n: tagsAsked.length + terms.length };
}
// How many of what is asked (#tags and terms) a line holds.
function hitsOf(r, a) {
  const live = [...r.tags.filter((t) => !t.off).map((t) => t.tag), ...r.adds];
  let hits = 0;
  for (const t of a.tagsAsked) if (live.some((x) => isUnder(x, t) || fold(x).includes(fold(t)))) hits++;
  if (a.terms.length) {
    const hay = [r.path, r.name, r.newName || '', r.type, r.keptBy || '', ...live.map((x) => '#' + x), ...Object.values(r.details)].join(' ').toLowerCase();
    for (const t of a.terms) if (termIn(t, hay)) hits++;
  }
  return hits;
}
export function filterRows(rows, f = {}) {
  const a = asked(f), any = !!f.any;
  return rows.filter((r) => {
    if (f.kind && r.kind !== f.kind) return false;
    if (f.top === '/' ? r.top !== '' : f.top && r.top !== f.top) return false;
    const live = [...r.tags.filter((t) => !t.off).map((t) => t.tag), ...r.adds];
    switch (f.show) {
      case 'untagged': if (live.length || r.keptBy) return false; break;   // another program's file takes no tag
      case 'changed': if (!r.pending) return false; break;
      case 'exact': if (r.exact < 0) return false; break;
      case 'similar': if (r.similar < 0) return false; break;
      default: break;
    }
    if (!a.n) return true;
    const hits = hitsOf(r, a);
    return any ? hits > 0 : hits === a.n;
  });
}
// Several terms asked (1 December 2026, asked: "when more than one search term is used separated by comma, prioritize
// at the top files that match the most terms at once"): the lines holding the most of them at once first, each such
// group in the order it came (sortRows' order, so the column chosen orders within it). One term, or none: as they came.
export function byTermsHeld(rows, f = {}) {
  const a = asked(f);
  if (a.n < 2) return rows;
  const held = new Map(rows.map((r) => [r.path, hitsOf(r, a)]));
  return rows.map((r, i) => [r, i]).sort(([x, i], [y, j]) => held.get(y.path) - held.get(x.path) || i - j).map(([r]) => r);
}
// In the order asked: `sort` { col (one of COLUMNS), dir (1 or -1) }. A size or a time not known goes last either way;
// ties by the path, so the order is the same each time.
export function sortRows(rows, sort = { col: 'folder', dir: 1 }, keys = {}) {
  const dir = sort.dir === -1 ? -1 : 1, col = COLUMNS.includes(sort.col) ? sort.col : 'folder';
  // What each column shows is what it sorts by: a name given in the draft is the Name column's (the review of pull
  // request 85: it sorted by the old name under the new one). `keys` gives a column another key (the names-by-pattern
  // panel shows the new name the pattern makes where the tags are); null there is a value not known, last either way.
  const key = keys[col] || {
    name: (r) => r.newName || r.name, folder: (r) => r.folder, kind: (r) => r.kind, type: (r) => r.type,
    size: (r) => r.size, changed: (r) => r.changed, added: (r) => r.added, opened: (r) => r.opened, tags: (r) => r.tags.filter((t) => !t.off).length + r.adds.length,
  }[col];
  const unknown = MAY_BE_UNKNOWN.has(col) || !!keys[col];
  // The folder, then the name within it: never the two joined by a character the collator passes over (U+0000 was,
  // and "Java" and "JavaScript" went in among each other).
  const then = col === 'folder' ? (a, b) => natural(a.newName || a.name, b.newName || b.name) : () => 0;
  return rows.map((r) => [r, key(r)]).sort(([a, x], [b, y]) => {
    if (unknown) { if (x == null && y == null) return natural(a.path, b.path); if (x == null) return 1; if (y == null) return -1; }
    const c = typeof x === 'number' && typeof y === 'number' ? x - y : natural(x, y);
    return c * dir || then(a, b) * dir || natural(a.path, b.path);
  }).map(([r]) => r);
}

// ---- duplicates ----------------------------------------------------------------------------------------------------
// Files that may be the same bytes: those of one size, two or more, the largest first (where a second copy costs
// most). Only these are worth asking the hub's SHA-256 of; the same size alone never says they are the same. A file
// another program keeps is never one of them, so it is never hashed for a set, shown in one or offered to take off.
export function sameSize(rows, { least = 1 } = {}) {
  const by = new Map();
  for (const r of rows) if (!r.keptBy && !theirs(r.path) && Number.isFinite(r.size) && r.size >= least) (by.get(r.size) || by.set(r.size, []).get(r.size)).push(r.path);
  return [...by.entries()].filter(([, l]) => l.length > 1).sort((a, b) => b[0] - a[0]).map(([size, paths]) => ({ size, paths: paths.sort(natural) }));
}
// The sets of exact copies among what was checked: the same SHA-256 and the same size, two or more paths each.
export function exactSets(hashes, alive = null) {
  const by = new Map();
  for (const p of own(hashes)) {
    if ((alive && !alive.has(p)) || theirs(p)) continue;
    const h = hashes[p], k = h.sha256 + ':' + h.size;
    (by.get(k) || by.set(k, { sha256: h.sha256, size: h.size, paths: [] }).get(k)).paths.push(p);
  }
  return [...by.values()].filter((s) => s.paths.length > 1).map((s) => ({ ...s, paths: s.paths.sort(natural) })).sort((a, b) => b.size - a.size || natural(a.paths[0], b.paths[0]));
}
// Which copy of a set to keep, by default (never a file another program keeps): the one with the most notes, then one kept on this device, then the one
// whose folder is shortest (likely the one filed), then the oldest name. `facts(path)` → { notes, kept }.
export function keeperOf(paths, facts = () => ({})) {
  return ours(paths).sort((a, b) => {
    const x = facts(a), y = facts(b);
    return (y.notes || 0) - (x.notes || 0) || (y.kept ? 1 : 0) - (x.kept ? 1 : 0) || a.split('/').length - b.split('/').length || natural(a, b);
  })[0];
}

// ---- picking lines as a file manager does -------------------------------------------------------------------------
// (24 November 2026, asked: "explorer/finder controls, click the item to select it, shift click on one further down to
// select it and all in between, hold ctrl to select multiple, etc.") What a press or a key does to what is picked.
// `order`: the paths of the lines shown, top to bottom. `st` { sel: [paths], anchor, cursor }: what is picked (lines not
// shown now among them: picked under another filter), the line a range starts from, and the line the keys are on (each
// a path, or ''). `act`:
//   { how: 'one', path }           a click: this line alone
//   { how: 'toggle', path }        ⌘ or Ctrl and a click, a tick, a tap while picking: this line in or out, the rest as they are
//   { how: 'range', path, mode }   Shift and a click: every line from the anchor to this one; `mode` 'only' (in place of
//                                  what was picked), 'add' (with it) or 'off' (taken from it)
//   { how: 'step', by, extend }    the arrow keys: the cursor `by` lines on (±Infinity: the first, the last), that line
//                                  alone, or with `extend` (Shift) every line from the anchor to it
//   { how: 'all' }                 every line shown, with what was picked already
//   { how: 'none' }
// `can(path)` is false for a line that is never picked (a file another program keeps): the cursor may still be on it.
// `at`: the lines' places (a Map of path to index), when the caller holds one. → { sel, anchor, cursor, over }, `over`
// how many could not be held (past `most`).
export function pickLines(order, st = {}, act = {}, { can = () => true, most = SELECTED_MOST, at = null } = {}) {
  const place = at || new Map(order.map((p, i) => [p, i])), had = Array.isArray(st.sel) ? st.sel : [], n = order.length;
  let sel = had, anchor = st.anchor || '', cursor = st.cursor || '';
  const between = (a, b) => { const i = place.get(a), j = place.get(b), out = []; for (let k = Math.min(i, j); k <= Math.max(i, j); k++) out.push(order[k]); return out; };
  const from = (to) => (place.has(anchor) ? anchor : place.has(cursor) ? cursor : to);   // with no anchor in sight, the range is the line itself
  if (act.how === 'none') sel = [];
  else if (act.how === 'all') { const have = new Set(had); sel = [...had, ...order.filter((p) => !have.has(p))]; }
  else if (act.how === 'step') {
    if (!n) return { sel: had, anchor, cursor, over: 0 };
    const i = place.get(cursor), to = order[Math.max(0, Math.min(n - 1, (i ?? (act.by < 0 ? n : -1)) + act.by))];
    if (act.extend) { anchor = from(to); sel = between(anchor, to); } else { sel = [to]; anchor = to; }
    cursor = to;
  } else if (place.has(act.path)) {
    if (act.how === 'one') { sel = [act.path]; anchor = cursor = act.path; }
    else if (act.how === 'toggle') { sel = had.includes(act.path) ? had.filter((p) => p !== act.path) : [...had, act.path]; anchor = cursor = act.path; }
    else if (act.how === 'range') {
      anchor = from(act.path);
      const run = between(anchor, act.path);
      if (act.mode === 'off') { const out = new Set(run); sel = had.filter((p) => !out.has(p)); }
      else if (act.mode === 'add') { const have = new Set(had); sel = [...had, ...run.filter((p) => !have.has(p))]; }
      else sel = run;
      cursor = act.path;
    }
  }
  sel = sel.filter((p) => can(p));
  const over = Math.max(0, sel.length - most);
  return { sel: over ? sel.slice(0, most) : sel, anchor, cursor, over };
}

// ---- what the draft would do -----------------------------------------------------------------------------------------
// The plan, against the hub as this device holds it. `ctx`:
//   tags(path)     the tags the file carries now, as rowOf takes them
//   details(path)  its details now          exists(path)  whether the file is on the hub's list
//   notes(path)    how many notes are on it  alike         hub.json's "alike" now ({ same, apart })
// → { renames, put: [{ tag, paths }], out: [{ tag, paths }], notOut: [{ tag, paths }] (carried by a folder or the file
//    itself: cannot be taken off one file), colls: [{ id, name, own, tags, paths }], meta: [{ fields, paths }],
//    edits: [{ id, name, own, add, drop, paths }] (collections on the hub changed: `ctx.coll(id)` gives one as
//    { name, own, tags, v, locked }; one gone, locked or of the old shape is in `editsLeft` by name instead),
//    alike: { same, apart } (only what is new), remove: [paths], keepNotes: [paths] (copies with notes: not removed),
//    gone: [paths] (no longer on the hub: left out), count }
export function planApply(d, ctx = {}) {
  const exists = ctx.exists || (() => true), renames = d.renames.slice(), held = (p) => (ctx.tags?.(p) || []).map((t) => ({ ...t, tag: through(t.tag, renames) }));
  const gone = new Set(), put = new Map(), out = new Map(), notOut = new Map();
  const into = (m, tag, p) => { const k = low(tag); const e = m.get(k) || m.set(k, { tag, paths: [] }).get(k); if (!e.paths.includes(p)) e.paths.push(p); };
  for (const p of own(d.add)) {
    if (!exists(p)) { gone.add(p); continue; }
    const h = held(p);
    for (const t of d.add[p]) { const tag = through(t, renames); if (!h.some((x) => sameTag(x.tag, tag))) into(put, tag, p); }
  }
  for (const p of own(d.drop)) {
    if (!exists(p)) { gone.add(p); continue; }
    const h = held(p);
    for (const t of d.drop[p]) {
      const tag = through(t, renames), there = h.filter((x) => sameTag(x.tag, tag));
      if (there.some((x) => x.how === 'own')) into(out, tag, p);
      else if (there.length) into(notOut, tag, p);
    }
  }
  const colls = d.colls.map((c) => {
    const ownTag = asTag(c.name) || 'collection';   // as the reader names a group's own tag (tagName in app.js)
    const paths = c.paths.filter((p) => { if (exists(p)) return true; gone.add(p); return false; });
    return { id: c.id, name: c.name, own: ownTag, tags: [...new Set([ownTag, ...c.tags.map((t) => through(t, renames))])], paths };
  });
  // Collections on the hub, changed: only what would change, against the collection as it is now.
  const edits = [], editsLeft = [];
  for (const id of own(d.edits || {})) {
    const e = d.edits[id], c = ctx.coll?.(id);
    if (!c || c.locked || c.v !== 2) { editsLeft.push({ id, name: c?.name || '', why: !c ? 'gone' : c.locked ? 'locked' : 'old' }); continue; }
    const now = (c.tags || []).map((t) => through(t, renames)), has = (t) => now.some((x) => sameTag(x, t));
    const ownTag = c.own ? through(c.own, renames) : (asTag(c.name) || 'collection');
    const paths = e.paths.filter((p) => { if (exists(p)) return true; gone.add(p); return false; });
    const add = [...new Set(e.add.map((t) => through(t, renames)))].filter((t) => !has(t));
    if (paths.length && !has(ownTag) && !add.some((t) => sameTag(t, ownTag))) add.unshift(ownTag);
    const drop = e.drop.map((t) => through(t, renames)).filter((t) => has(t) && !(paths.length && sameTag(t, ownTag)));
    if (add.length || drop.length || paths.length) edits.push({ id, name: c.name, own: ownTag, add, drop, paths });
  }
  // Details: only fields that differ from what the hub has; files given the same fields are one write.
  const byFields = new Map();
  for (const p of own(d.meta)) {
    if (!exists(p)) { gone.add(p); continue; }
    const now = ctx.details?.(p) || {}, f = {};
    for (const [k, v] of Object.entries(d.meta[p])) if (String(now[k] ?? '') !== String(v)) f[k] = v;
    if (!Object.keys(f).length) continue;
    const key = JSON.stringify(Object.keys(f).sort().map((k) => [k, f[k]]));
    (byFields.get(key) || byFields.set(key, { fields: f, paths: [] }).get(key)).paths.push(p);
  }
  // Versions: only what hub.json's "alike" does not say already.
  const was = ctx.alike || {}, saidSame = (l) => (was.same || []).some((s) => l.every((p) => s.includes(p)));
  const saidApart = ([a, b]) => (was.apart || []).some(([x, y]) => (x === a && y === b) || (x === b && y === a));
  const alike = { same: d.alike.same.map((l) => l.filter(exists)).filter((l) => l.length > 1 && !saidSame(l)), apart: d.alike.apart.filter(([a, b]) => exists(a) && exists(b) && !saidApart([a, b])) };
  // Names: those that differ from the name the hub shows now (`ctx.nameOf`), one write each.
  const names = [];
  for (const p of own(d.names)) { if (!exists(p)) { gone.add(p); continue; } if ((ctx.nameOf?.(p) || '') !== d.names[p]) names.push({ path: p, name: d.names[p] }); }
  // A copy with notes is taken off only when they go on the copy kept (keepOne), the two the same bytes by what was
  // checked here and the one kept still on the hub; the hub checks again as it moves them.
  const keepNotes = [], remove = [], carry = [], hashOf = (p) => d.hashes[p]?.sha256 || '';
  for (const p of d.remove) {
    if (theirs(p)) continue;
    if (!exists(p)) { gone.add(p); continue; }
    const to = d.carry[p];
    if ((ctx.notes?.(p) || 0) > 0) {
      if (to && exists(to) && !d.remove.includes(to) && hashOf(p) && hashOf(p) === hashOf(to)) { carry.push({ from: p, to }); remove.push(p); }
      else keepNotes.push(p);
    } else remove.push(p);
  }
  const plan = {
    renames, put: [...put.values()], out: [...out.values()], notOut: [...notOut.values()], colls, edits, editsLeft, meta: [...byFields.values()], names, alike, remove, carry, keepNotes, gone: [...gone].sort(natural),
  };
  plan.count = plan.renames.length + plan.put.reduce((n, x) => n + x.paths.length, 0) + plan.out.reduce((n, x) => n + x.paths.length, 0) + plan.colls.length
    + plan.edits.reduce((n, x) => n + x.add.length + x.drop.length + x.paths.length, 0) + plan.meta.reduce((n, x) => n + x.paths.length, 0) + plan.names.length + plan.alike.same.length + plan.alike.apart.length + plan.remove.length;
  return plan;
}
// The tags with the plan's renames, tags put on and tags taken off, and the collections' own tags holding their files:
// a new list, `groups` left as it is. `target(path)` makes a file's target; `labelOf(target)` names it. Renames are
// the reader's to apply (they keep records, move open tabs, and rename what files give themselves), so this takes
// the tags as they are after them.
export function tagsAfter(groups, plan, { target = (p) => p, labelOf = (t) => t, now = Date.now() } = {}) {
  const next = groups.map((g) => ({ ...g, items: [...(g.items || [])] }));
  const find = (tag) => next.find((x) => sameTag(x.tag, tag));
  const putIn = (tag, paths) => {
    let g = find(tag);
    if (!g) { g = { tag, items: [], ts: now }; next.push(g); }
    let n = 0;
    for (const p of paths) { const t = target(p); if (!g.items.some((x) => x.target === t)) { g.items.push({ label: labelOf(t), target: t, ts: now }); n++; } }
    if (n) g.ts = now;
  };
  for (const { tag, paths } of plan.put) putIn(tag, paths);
  for (const c of plan.colls) if (c.paths.length) putIn(c.own, c.paths);
  for (const e of plan.edits || []) if (e.paths.length) putIn(e.own, e.paths);
  for (const { tag, paths } of plan.out) {
    const g = find(tag);
    if (!g) continue;
    const gone = new Set(paths.map(target));
    const before = g.items.length;
    g.items = g.items.filter((x) => !gone.has(x.target));
    if (g.items.length !== before) g.ts = now;
  }
  return next;
}
// The collections the plan makes, as the hub keeps a group of tags (server-cpp/API.md, "A collection as a group of tags").
export const collectionsOf = (plan, now = Date.now()) => plan.colls.map((c) => ({ id: c.id, name: c.name, ts: now, v: 2, own: c.own, tags: c.tags, items: [] }));
// The collections with the plan's changes to those already on the hub: a new list, `collections` left as it is. Only a
// group of tags is changed (one of the old shape, or locked here, is left as it is); its own tag set where it had none
// and files are put in it; a tag it stops gathering that was its own leaves it with none (as takeOutOfGroup does).
export function collectionsEdited(collections, plan, now = Date.now()) {
  const by = new Map((plan.edits || []).map((e) => [e.id, e]));
  return collections.map((c) => {
    const e = by.get(c.id);
    if (!e || c.v !== 2 || c.locked) return c;
    const next = { ...c, tags: [...(c.tags || [])], ts: now };
    for (const t of e.add) if (!next.tags.some((x) => sameTag(x, t))) next.tags.push(t);
    next.tags = next.tags.filter((t) => !e.drop.some((x) => sameTag(x, t)));
    if (e.paths.length && !next.own) next.own = next.tags.find((t) => sameTag(t, e.own)) || e.own;
    if (next.own && !next.tags.some((t) => sameTag(t, next.own))) delete next.own;
    return next;
  });
}

// What the hub holds at most (hub.cpp: COLLS_MOST; server-cpp/API.md): past it the hub refuses the write (413) part way
// through an Apply, so a plan is measured before anything is written (MIGRATION-READINESS.md, G7). The tags have no
// limit since 24 November 2026 (asked: "dont want any limits on tags especially since theyre folders now"): a tag too
// large for one request is sent in parts (changesOf in tags.js). Keep this the same as the server's.
export const HUB_COLLS_MOST = 500;
// Why the tags and collections as they would be once applied (`orgOutcome` in app.js) cannot be: lines to show, none
// when they are within the limits.
export function overLimits({ collections = [] } = {}) {
  const n = (x) => x.toLocaleString('en-US');
  return collections.length > HUB_COLLS_MOST ? [`There would be ${n(collections.length)} collections: the hub keeps at most ${n(HUB_COLLS_MOST)}.`] : [];
}

// The steps of applying, in order; each can be applied twice without harm, and what is done is kept in the draft
// (`applying.done`), so a run stopped part way goes on from the first not done.
export const APPLY_STEPS = ['copy', 'folders', 'renames', 'tags', 'collections', 'alike', 'details', 'names', 'remove'];
export const nextApply = (done = []) => APPLY_STEPS.find((s) => !done.includes(s)) || null;
// Whether a step changes the hub's settings (and so wants the copy kept before it).
export const SETTINGS_STEPS = new Set(['folders', 'renames', 'tags', 'collections', 'alike']);

// The draft with what was applied taken out, its view, its content checks and the record of what was done kept.
// `left` is the plan's `editsLeft`: the changes to a collection locked on this device or of the old shape were not
// applied and stay in the draft, waiting (unlocked, or made a group of tags, they apply at the next Apply); those to a
// collection gone from the hub go.
export function afterApply(d, said = [], copy = '', now = Date.now(), left = []) {
  const next = emptyDraft(now);
  next.hashes = d.hashes;
  for (const x of left) {
    const e = d.edits?.[x?.id];
    if (!e || x.why === 'gone') continue;
    const map = (t) => through(t, d.renames || []);
    next.edits[x.id] = { add: [...new Set(e.add.map(map))], drop: [...new Set(e.drop.map(map))], paths: e.paths.slice() };
  }
  next.view = { ...d.view, sel: [], open: '' };
  next.last = { at: now, copy, said: said.slice(0, 40) };
  return next;
}

// How many changes the draft holds, for the badge: a tag on a file, a file's details, a rename, a collection, a set of
// versions, a copy to remove each count one.
export function draftCount(d) {
  let n = d.renames.length + d.colls.length + d.alike.same.length + d.alike.apart.length + d.remove.length + own(d.meta).length + own(d.names).length;
  for (const p of own(d.add)) n += d.add[p].length;
  for (const p of own(d.drop)) n += d.drop[p].length;
  for (const id of own(d.edits || {})) { const e = d.edits[id]; n += e.add.length + e.drop.length + e.paths.length; }
  return n;
}

// The draft as lines to look over, each with what takes it out again (`undo`, for dropChange): tags put on (by tag),
// tags taken off (by tag), details (by field and value), renames, collections, versions, copies to remove.
export function changeLines(d) {
  const lines = [];
  const byTag = (src, kind) => {
    const m = new Map();
    for (const p of own(src)) for (const t of src[p]) { const k = low(t); (m.get(k) || m.set(k, { tag: t, paths: [] }).get(k)).paths.push(p); }
    for (const e of [...m.values()].sort((a, b) => natural(a.tag, b.tag))) lines.push({ kind, tag: through(e.tag, d.renames), paths: e.paths.sort(natural), undo: { kind, tag: e.tag } });
  };
  for (const [i, r] of d.renames.entries()) lines.push({ kind: 'rename', from: r.from, to: r.to, undo: { kind: 'rename', i } });
  byTag(d.add, 'add');
  byTag(d.drop, 'drop');
  const fields = new Map();
  for (const p of own(d.meta)) for (const [f, v] of Object.entries(d.meta[p])) { const k = f + '\u0000' + v; (fields.get(k) || fields.set(k, { field: f, value: v, paths: [] }).get(k)).paths.push(p); }
  for (const e of [...fields.values()].sort((a, b) => FIELDS.indexOf(a.field) - FIELDS.indexOf(b.field) || natural(a.value, b.value))) lines.push({ kind: 'meta', field: e.field, value: e.value, paths: e.paths.sort(natural), undo: { kind: 'meta', field: e.field, value: e.value } });
  const named = own(d.names).sort(natural);
  if (named.length) lines.push({ kind: 'names', paths: named, examples: named.slice(0, 3).map((p) => [p.split('/').pop(), d.names[p]]), undo: { kind: 'names' } });
  for (const id of own(d.edits || {})) { const e = d.edits[id]; lines.push({ kind: 'edit', id, add: e.add.map((t) => through(t, d.renames)), drop: e.drop.map((t) => through(t, d.renames)), paths: e.paths, undo: { kind: 'edit', id } }); }
  for (const c of d.colls) lines.push({ kind: 'coll', id: c.id, name: c.name, tags: c.tags.map((t) => through(t, d.renames)), paths: c.paths, undo: { kind: 'coll', id: c.id } });
  for (const [i, l] of d.alike.same.entries()) lines.push({ kind: 'same', paths: l, undo: { kind: 'same', i } });
  for (const [i, l] of d.alike.apart.entries()) lines.push({ kind: 'apart', paths: l, undo: { kind: 'apart', i } });
  for (const p of d.remove) lines.push({ kind: 'remove', paths: [p], to: d.carry[p] || '', undo: { kind: 'remove', path: p } });
  return lines;
}
// One line of changeLines taken out of the draft.
export function dropChange(d, u) {
  if (!u) return;
  const fromAll = (src) => { for (const p of own(src)) takeFrom(src, p, u.tag); };
  if (u.kind === 'add') fromAll(d.add);
  else if (u.kind === 'drop') fromAll(d.drop);
  else if (u.kind === 'rename') d.renames.splice(u.i, 1);
  else if (u.kind === 'meta') { for (const p of own(d.meta)) if (d.meta[p][u.field] === u.value) { delete d.meta[p][u.field]; if (!Object.keys(d.meta[p]).length) delete d.meta[p]; } }
  else if (u.kind === 'edit') { if (d.edits) delete d.edits[u.id]; }
  else if (u.kind === 'coll') d.colls = d.colls.filter((c) => c.id !== u.id);
  else if (u.kind === 'names') { for (const p of own(d.names)) delete d.names[p]; }
  else if (u.kind === 'same') d.alike.same.splice(u.i, 1);
  else if (u.kind === 'apart') d.alike.apart.splice(u.i, 1);
  else if (u.kind === 'remove') { d.remove = d.remove.filter((p) => p !== u.path); delete d.carry[u.path]; }
}
// Everything the draft says of one file taken out (its row's "undo all").
export function forgetPath(d, path) {
  delete d.add[path]; delete d.drop[path]; delete d.meta[path]; delete d.names[path];
  d.remove = d.remove.filter((p) => p !== path);
  delete d.carry[path];
  for (const p of own(d.carry)) if (d.carry[p] === path) delete d.carry[p];
  for (const c of d.colls) c.paths = c.paths.filter((p) => p !== path);
  for (const id of own(d.edits || {})) { const e = d.edits[id]; e.paths = e.paths.filter((p) => p !== path); if (!e.add.length && !e.drop.length && !e.paths.length) delete d.edits[id]; }
}
// The draft as it is kept: plain objects, so JSON keeps every key (a dict made with no prototype stringifies the same).
export const keepable = (d) => JSON.parse(JSON.stringify(d));
