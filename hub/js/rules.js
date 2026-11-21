// The rule language (ORGANIZATION.md, step 3; TODO.md, "Step 3"): one way of saying which things a view takes in or
// leaves out, used by a collection's rule and its exclusion now, and by the sheets when they are folded into
// collections (step 7). With nothing of the reader in it: tested in Node (test/rules.mjs).
//
// A rule is { tags, kinds, untagged, where, days | since, words }, every part optional:
//   tags      tag names: the thing carries one of them, or one under it ("mit" holds "mit:ds"; js/tags.js, isUnder)
//   kinds     Kind ids (js/kinds.js): the thing is of one of them
//   untagged  true: the thing carries no tag at all
//   where     targets, as a collection's items are (a file, a folder ending in "/", "#tag"): the thing is one of what
//             they lead to (`ctx.within`, the caller's)
//   days      changed in the last so many days (1 to 36500); or `since`, a time in milliseconds
//   words     text: the thing's name or title has these words (folded: case, accents and what is between words not counting).
//             Never the text inside a file, which needs the server and would not work out of reach; never a pattern.
// Within a part any one is enough. How the parts go together depends on the use:
//   a rule that takes things in (a collection's `rule`): every part given must hold (`allHold`), as a sheet's rule
//   a rule that leaves things out (a collection's `except`): any part that holds leaves it out (`caughtBy` says
//   which), so "Video, or tagged draft" is one exclusion, and the review can say which part caught each thing.
// A rule is data, never code: fixed keys, fixed kinds of value, cleaned here and by the server alike.
//
// A thing, as the caller gives it: { path, kind, tags (lower-case names: any iterable), name, title, ts (ms) }.
// ctx: { now (ms), within(target) -> Set of paths }.

import { cleanName, isUnder } from './tags.js';

export const PARTS = ['tags', 'kinds', 'untagged', 'where', 'time', 'words'];
export const KIND_ID = /^[a-z]{1,20}$/;
const MOST = 50;
const plain = (t, most) => typeof t === 'string' && t.length > 0 && t.length <= most && !/[\u0000-\u001f\u007f]/.test(t);
const texts = (list, ok) => (Array.isArray(list) ? [...new Set(list.filter((x) => typeof x === 'string' && ok(x)))].slice(0, MOST) : []);

// Words as they are compared: lower case, accents off, and anything between words (spaces, punctuation, the "_" and
// "-" of a file's name) as one space, so "raft talk" finds "Raft_talk-2.mp4".
export const foldWords = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

// A rule with only what a rule may hold, each part left out when it is empty. Tag names are cleaned as names are
// (js/tags.js, cleanName), each once in lower case.
export function validRule(rule) {
  const r = rule && typeof rule === 'object' && !Array.isArray(rule) ? rule : {}, out = {};
  const tags = [];
  for (const t of Array.isArray(r.tags) ? r.tags : []) {
    const name = typeof t === 'string' ? cleanName(t) : '';
    if (name && !tags.some((x) => x.toLowerCase() === name.toLowerCase()) && tags.length < MOST) tags.push(name);
  }
  const kinds = texts(r.kinds, (x) => KIND_ID.test(x)), where = texts(r.where, (x) => plain(x, 1000));
  if (tags.length) out.tags = tags;
  if (kinds.length) out.kinds = kinds;
  if (r.untagged === true) out.untagged = true;
  if (where.length) out.where = where;
  if (Number.isFinite(r.days) && r.days >= 1 && r.days <= 36500) out.days = Math.floor(r.days);
  else if (Number.isFinite(r.since) && r.since >= 0) out.since = r.since;
  if (typeof r.words === 'string' && r.words.trim() && !/[\u0000-\u001f\u007f]/.test(r.words)) out.words = [...r.words.trim()].slice(0, 200).join('');
  return out;
}
// The parts a rule has, in PARTS's order.
export const partsOf = (rule) => PARTS.filter((p) => (p === 'time' ? 'days' in (rule || {}) || 'since' in (rule || {}) : p in (rule || {})));
export const isEmpty = (rule) => partsOf(rule).length === 0;
// The rule without one part.
export function dropPart(rule, part) {
  const out = { ...(rule || {}) };
  if (part === 'time') { delete out.days; delete out.since; } else delete out[part];
  return out;
}

// Whether one part holds for a thing.
export function holds(rule, part, item, ctx = {}) {
  const tags = [...(item?.tags || [])].map((t) => String(t).toLowerCase());
  switch (part) {
    case 'tags': return (rule.tags || []).some((want) => tags.some((t) => isUnder(t, want)));
    case 'kinds': return (rule.kinds || []).includes(item?.kind);
    case 'untagged': return rule.untagged === true && tags.length === 0;
    case 'where': return (rule.where || []).some((target) => !!ctx.within?.(target)?.has(item?.path));
    case 'time': {
      const ts = Number(item?.ts) || 0;
      if (!ts) return false;
      if (Number.isFinite(rule.days)) return ts >= (ctx.now ?? Date.now()) - rule.days * 86400000;
      return Number.isFinite(rule.since) && ts >= rule.since;
    }
    case 'words': { const w = foldWords(rule.words); return !!w && foldWords(`${item?.name || ''} ${item?.title || ''}`).includes(w); }
    default: return false;
  }
}
// A rule that takes things in: every part it has holds. An empty rule takes nothing in.
export function allHold(rule, item, ctx) {
  const parts = partsOf(rule);
  return parts.length > 0 && parts.every((p) => holds(rule, p, item, ctx));
}
// A rule that leaves things out: the parts that catch the thing ([] when none does, and so it stays).
export const caughtBy = (rule, item, ctx) => partsOf(rule).filter((p) => holds(rule, p, item, ctx));

// What a part says, in words, for the review and the line under a collection's title. `kindName(id)` and
// `targetName(target)` are the caller's (what the reader calls them).
export function saysPart(rule, part, { kindName = (k) => k, targetName = (t) => t } = {}) {
  const or = (list) => (list.length <= 2 ? list.join(' or ') : list.slice(0, -1).join(', ') + ' or ' + list[list.length - 1]);
  switch (part) {
    case 'tags': return 'tagged ' + or((rule.tags || []).map((t) => '#' + t));
    case 'kinds': return or((rule.kinds || []).map(kindName));
    case 'untagged': return 'carrying no tag';
    case 'where': return or((rule.where || []).map(targetName));
    case 'time': return Number.isFinite(rule.days) ? `changed in the last ${rule.days} day${rule.days === 1 ? '' : 's'}` : `changed since ${new Date(rule.since).toLocaleDateString()}`;
    case 'words': return `named with “${rule.words}”`;
    default: return '';
  }
}
