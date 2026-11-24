// Alike documents: versions and copies of one document scattered over the uploads, found by what the list of documents
// already gives (TODO.md, "Collections over the uploads", step 7). Two documents are alike when their names come to the
// same stem once a tail is dropped (" 2", "(1)", "copy", "v2", "final", "draft", a date), when the same stem is under
// two endings (the one book as EPUB and PDF), or when their titles are the same words. What the user said overrides
// it: "same" lists are one set whatever the names, "apart" pairs are never one. Exact copies (the same bytes) are a
// question for the server's SHA-256, asked by the page for same-size pairs only; this file only says which pairs to ask
// about. It knows nothing of the page, so it is checked in Node (test/collections.mjs runs it too).

import { keptBy, keptSays } from './keptby.js';

// The endings a document may be kept under in turn (the one book as EPUB and PDF, a page saved as HTML and as
// Markdown): two files with one stem under two of these are alike; under any other ending (a C file and its header,
// say) the ending is part of the stem.
const DOC_ENDINGS = new Set(['pdf', 'epub', 'md', 'markdown', 'html', 'htm', 'txt', 'text', 'rtf', 'docx', 'doc', 'odt']);
export const ending = (name) => (/\.([a-z0-9]{1,6})$/i.exec(String(name || '').split('/').pop())?.[1] || '').toLowerCase();
// The stem of a file name: lower case, without its ending (kept where it is not a document's), with the tails that
// mark a copy or a version dropped, and spaces, dots, hyphens and underscores made one space.
export function stem(name) {
  let s = String(name || '').split('/').pop().toLowerCase();
  const e = ending(s);
  s = DOC_ENDINGS.has(e) ? s.replace(/\.[a-z0-9]{1,6}$/i, '') : s.replace(/\.([a-z0-9]{1,6})$/i, ' $1');   // the ending
  s = s.replace(/[_\-.]+/g, ' ').replace(/\s+/g, ' ').trim();
  for (let n = 0; n < 4; n++) {                                        // tails, as many as there are
    const before = s;
    s = s.replace(/\s*\((\d{1,3}|copy|\d+(st|nd|rd|th) copy)\)$/, '')  // "(1)", "(copy)"
      .replace(/\s+(copy|copy \d+|duplicate|final|draft|old|new|latest|backup|bak)$/, '')
      .replace(/\s+v\d{1,2}(\s\d{1,2}){0,2}$/, '')                    // " v2", " v1 2 3"
      .replace(/\s[2-9]$/, '')                                          // " 2": a second copy (macOS); not "lesson 01" or "chapter 12", which are a series
      .replace(/\s+(19|20)\d{2}(\s?\d{2}){0,2}$/, '')                  // a date: 2024, 2024 01 02, 20240102
      .replace(/^(copy of|kopie von|copie de)\s+/, '')
      .trim();
    if (s === before) break;
  }
  return s;
}
// A title as the words it is made of, for "the same title": lower case, letters and digits only, spaces made one.
export const titleKey = (title) => String(title || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

// The sets. `items`: [{ path, name, title, size }] (a book as one item at its file's path; `title` where the document
// has one that is not its file name; `size` in bytes where known). `said`: { same: [[path]], apart: [[a, b]], bytes:
// [[path]] }: `bytes` the hub's index's sets of the same bytes (GET /api/same, ORGANIZATION.md step 8), one set whatever
// the names (an "apart" pair still kept apart: the user said so).
// Returns [{ items: [item], exactPairs: [[a, b]], copy: { path: n } }] with two or more items each, in the order of the
// first item in each; `exactPairs` are the same-size pairs in the set not already named by the index, for the page to
// confirm by hash; `copy` the number of each member's set of the same bytes, where the index names one (members with
// the one number are copies), never expanded into pairs: a set may have a thousand. An empty file is no one's copy (every
// empty file has the same bytes), and at most BYTES_MOST members of one set of the same bytes are joined as versions.
export const BYTES_MOST = 200;
export function alikeSets(items, said = {}) {
  const parent = new Map(), find = (x) => { while (parent.get(x) !== x) { parent.set(x, parent.get(parent.get(x))); x = parent.get(x); } return x; };
  const union = (a, b) => { a = find(a); b = find(b); if (a !== b) parent.set(b, a); };
  const byPath = new Map();
  for (const it of items) {
    if (!it || !it.path || byPath.has(it.path) || keptBy(it.path)) continue;   // never a file another program keeps (js/keptby.js)
    byPath.set(it.path, it); parent.set(it.path, it.path);
  }
  const apart = new Set();
  for (const pair of said.apart || []) if (Array.isArray(pair) && pair.length >= 2) for (let i = 0; i < pair.length; i++) for (let j = i + 1; j < pair.length; j++) apart.add(pair[i] + '\n' + pair[j]).add(pair[j] + '\n' + pair[i]);
  const may = (a, b) => !apart.has(a + '\n' + b);
  // By stem, then by title.
  const byStem = new Map(), byTitle = new Map();
  for (const it of byPath.values()) {
    const s = stem(it.name || it.path);
    if (s.length >= 3) (byStem.get(s) || byStem.set(s, []).get(s)).push(it.path);
    const t = it.title && titleKey(it.title) !== titleKey((it.name || it.path).split('/').pop().replace(/\.[a-z0-9]{1,6}$/i, '')) ? titleKey(it.title) : '';
    if (t.length >= 6 && t.split(' ').length >= 2) (byTitle.get(t) || byTitle.set(t, []).get(t)).push(it.path);
  }
  for (const group of [...byStem.values(), ...byTitle.values()]) for (let i = 1; i < group.length; i++) if (may(group[0], group[i])) union(group[0], group[i]);
  for (const list of said.same || []) if (Array.isArray(list)) { const here = list.filter((p) => byPath.has(p)); for (let i = 1; i < here.length; i++) union(here[0], here[i]); }
  const copyOf = new Map();   // path -> the number of its set of the same bytes
  (said.bytes || []).forEach((list, k) => {
    if (!Array.isArray(list)) return;
    const here = list.filter((p) => typeof p === 'string' && byPath.has(p) && byPath.get(p).size !== 0).slice(0, BYTES_MOST);
    for (const p of here) copyOf.set(p, k);
    // Each joined to the first before it that it may be: "not the same" said of one does not split the others.
    for (let i = 1; i < here.length; i++) for (let j = 0; j < i; j++) if (may(here[j], here[i])) { union(here[j], here[i]); break; }
  });
  const sets = new Map();
  for (const path of byPath.keys()) { const r = find(path); (sets.get(r) || sets.set(r, []).get(r)).push(byPath.get(path)); }
  const out = [];
  for (const members of sets.values()) {
    if (members.length < 2) continue;
    const exactPairs = [], copy = {};
    for (const m of members) if (copyOf.has(m.path)) copy[m.path] = copyOf.get(m.path);
    const loose = members.filter((m) => !copyOf.has(m.path));
    for (let i = 0; i < loose.length; i++) for (let j = i + 1; j < loose.length; j++) {
      if (loose[i].size != null && loose[i].size === loose[j].size && loose[i].size > 0) exactPairs.push([loose[i].path, loose[j].path]);
    }
    out.push({ items: members, exactPairs, copy });
  }
  return out;
}

// "Replace the others with this one" (19 November 2026, asked): what becomes of each other version of a set when one of
// them is put in its place, everywhere it is. `src` the path of the one chosen; `others` the paths of the rest; `taken`
// every path of the workspace (and those waiting to be sent); `cannot(path)` a reason a path may not be written over
// (a folder served where it is, a locked one, a file not yet sent), or ''. Each other version gets one of:
//   replace  the file at its path becomes this one's bytes (the same ending);
//   move     it is taken away and this one is put beside where it was, under its name with this one's ending (an EPUB
//            replaced by a PDF: "book.epub" goes, "book.pdf" comes), unless a file of that name is there already;
//   remove   it is taken away, nothing put in its place: this one, or another version just replaced, is at that name;
//   skip     left as it is, with `why`.
// The ones at their own paths come first, so a move never lands on a version that is itself to be replaced.
// A file another program keeps (js/keptby.js) is never replaced, moved onto or taken away, whatever `cannot` says, and
// is never the one put in the others' place (the plan is then every other skipped).
export function replacePlan(src, others, taken = new Set(), cannot = () => '') {
  const e = ending(src), at = new Set([src]), plan = [];
  const renamed = (p) => { const o = ending(p), bare = o ? p.slice(0, -(o.length + 1)) : p; return e ? `${bare}.${e}` : bare; };
  const todo = [...new Set(others)].filter((p) => p && p !== src).map((from) => ({ from, to: ending(from) === e ? from : renamed(from) }));
  todo.sort((a, b) => (a.to === a.from ? 0 : 1) - (b.to === b.from ? 0 : 1));
  for (const { from, to } of todo) {
    const why = keptSays(src) ? `the one chosen is ${keptSays(src)}` : keptSays(from) || cannot(from);
    if (why) { plan.push({ from, to: from, act: 'skip', why }); continue; }
    if (to === from) { at.add(to); plan.push({ from, to, act: 'replace' }); continue; }
    if (at.has(to)) { plan.push({ from, to, act: 'remove' }); continue; }
    if (taken.has(to)) { plan.push({ from, to: from, act: 'skip', why: `a file named “${to.split('/').pop()}” is there already` }); continue; }
    if (keptSays(to) || cannot(to)) { plan.push({ from, to: from, act: 'skip', why: keptSays(to) || cannot(to) }); continue; }
    at.add(to);
    plan.push({ from, to, act: 'move' });
  }
  return plan;
}

// ---- one kept copy for each set of the same bytes (step 8b) ----
// The path whose kept copy opens `path` on a device, or '': its own record (`has`), unless that is shed (kept only for
// the paths that hold it); else, if its unit (a file, or a book for its pages: `unitOf`) is held by another (`held`:
// unit -> { as }), the same place under that one, if it has a record there. Never asks a lock: a hold stands.
export function heldPath(path, { has, held, shed, unitOf = (p) => p }) {
  if (has(path) && !shed.has(unitOf(path))) return path;
  const u = unitOf(path), h = held.get(u);
  if (!h) return '';
  const q = h.as + path.slice(u.length);
  return has(q) ? q : '';
}
// What "free second copies" on this device would do: of each set (paths with the same bytes, the hub's: `sets`) with
// two or more paths kept here as copies of their own (`kept(p)`) that may be held (`can(p)`), the one copy that stays
// and the others it would stand for. `rank(a, b)` orders the kept ones, the one to stay first (pinned, auto-downloaded,
// with notes, the newest: the caller's to say). → [{ keep, free: [...] }], in the order of the sets.
export function secondsPlan(sets, { kept = () => false, can = () => true, rank = () => 0 } = {}) {
  const out = [];
  for (const set of sets || []) {
    const here = [...new Set(set)].filter((p) => kept(p) && can(p));
    if (here.length < 2) continue;
    here.sort(rank);
    out.push({ keep: here[0], free: here.slice(1) });
  }
  return out;
}
// Items folded by their set (Kinds, the search: step 8b): items whose `setOf(item)` is one number are one, shown as
// the one `pick(members)` chooses (the first, if it does not), with `same` listing every member, it first. An item in
// no set (null) is left as it is, and so is a set of one. Only what it is given is folded: what is locked or filtered
// out is the caller's to leave out first. The order is the order each set was first met in.
export function foldSame(items, setOf, pick = (m) => m[0]) {
  const at = new Map(), out = [];
  for (const it of items || []) {
    const n = setOf(it);
    if (n == null) { out.push({ one: it }); continue; }
    if (at.has(n)) { at.get(n).push(it); continue; }
    const members = [it];
    at.set(n, members);
    out.push({ members });
  }
  return out.map((x) => {
    if (x.one) return x.one;
    if (x.members.length === 1) return x.members[0];
    const shown = pick(x.members) || x.members[0];
    return { ...shown, same: [shown, ...x.members.filter((m) => m !== shown)] };
  });
}
