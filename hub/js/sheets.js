// Sheets: pages that bring together highlights and notes from any number of documents (TODO.md, "Sheets: highlights
// and notes brought together"), kept on the hub as hub.json's "sheets" (server-cpp/API.md, "Settings"), the same on
// every device. Each is { id, name, ts, rule, group, curated?, items?, hidden? }:
//   rule   what it finds: { types: [highlight type ids], kinds: ['note' | 'highlight'],
//          where: [targets, as a collection's items are], days: the last so many | since: a time (ms), words: text }.
//          Every part is optional; a part left out does not narrow. Within a part any one is enough; the parts all hold.
//   group  how its page is laid out: 'doc', 'type' or 'date'.
//   curated, items ([{ id } | { heading }], in the user's order), hidden ([ids]): a sheet arranged by hand (step 2 of
//          the plan). The shape is kept and sent here already, so the hub's file does not change again; the reader
//          does not arrange yet.
// A sheet holds references and never a copy: what it shows is worked out from the notes each time (`matching`).
//
// This file knows nothing of the page: which documents a target stands for, and what things are called, are the
// caller's to say, so these can be checked in Node (test/sheets.mjs) and used by the reader (app.js) alike.

export const ID = /^[A-Za-z0-9_-]{1,40}$/;
export const KINDS = ['note', 'highlight'];   // with something written, or a bare highlight
export const GROUPS = ['doc', 'type', 'date'];

const texts = (list, ok, most = 50) => (Array.isArray(list) ? [...new Set(list.filter((x) => typeof x === 'string' && x && ok(x)))].slice(0, most) : []);

// A rule with only what a rule may hold, each part left out when it is empty.
export function validRule(rule) {
  const r = rule && typeof rule === 'object' ? rule : {}, out = {};
  const types = texts(r.types, (x) => ID.test(x)), kinds = texts(r.kinds, (x) => KINDS.includes(x)), where = texts(r.where, (x) => x.length <= 1000);
  if (types.length) out.types = types;
  if (kinds.length) out.kinds = kinds;
  if (where.length) out.where = where;
  if (Number.isFinite(r.days) && r.days >= 1 && r.days <= 36500) out.days = Math.floor(r.days);
  else if (Number.isFinite(r.since) && r.since >= 0) out.since = r.since;
  if (typeof r.words === 'string' && r.words.trim()) out.words = r.words.trim().slice(0, 200);
  if (r.clips === true) out.clips = true;   // Focus Aid's clips shown as passages (ORGANIZATION.md, step 7)
  return out;
}
// The list as the hub or this device kept it, with anything that is not a sheet left out; null if it is no list.
export const validSheets = (list) => (Array.isArray(list)
  ? list.filter((s) => s && typeof s.id === 'string' && ID.test(s.id) && typeof s.name === 'string' && s.name)
    .filter((s, i, all) => all.findIndex((x) => x.id === s.id) === i)
    .map((s) => ({ id: s.id, name: s.name, ...(Number.isFinite(s.ts) ? { ts: s.ts } : {}), rule: validRule(s.rule), group: GROUPS.includes(s.group) ? s.group : 'doc',
      ...(s.curated === true ? { curated: true,
        items: (Array.isArray(s.items) ? s.items : []).map((it) => (it && typeof it.id === 'string' && ID.test(it.id) ? { id: it.id } : it && typeof it.heading === 'string' && it.heading ? { heading: it.heading } : null)).filter(Boolean),
        hidden: texts(s.hidden, (x) => ID.test(x), 20000) } : {}) }))
  : null);

// A new sheet's id: the time, then chance (as a collection's, with its own first letter).
export const newId = () => 's' + Date.now().toString(36).slice(-5) + Math.floor(Math.random() * 36 ** 4).toString(36).padStart(4, '0');

// A sheet's page in the reader is at this path (a made-up one, as a collection's is).
export const sheetPath = (id) => 'sheet:' + id + '/';
export const isSheetPath = (p) => typeof p === 'string' && p.startsWith('sheet:') && p.endsWith('/');
export const sheetIdOf = (p) => (typeof p === 'string' && p.startsWith('sheet:') ? p.slice(6).replace(/\/$/, '') : '');

// Two lists made apart (this device's, kept while the hub was out of reach, and the hub's), as one: a sheet in both
// is the one changed later, whole (a rule is one thing: half of each would be neither); one in one list alone is
// kept. A removal made on one side is not carried to the other (as the collections' merge).
export function merge(a, b) {
  const out = a.map((s) => ({ ...s }));
  for (const s of b) {
    const at = out.findIndex((x) => x.id === s.id);
    if (at < 0) out.push({ ...s });
    else if ((s.ts || 0) > (out[at].ts || 0)) out[at] = { ...s };
  }
  return out;
}

// Words as they are compared: lower case, accents off, spaces as one.
const fold = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
const when = (n) => { const t = Date.parse(n?.ts); return Number.isFinite(t) ? t : 0; };

// The notes as threads: every note that answers no other note here (a "top"), and under each id its replies, however
// deep, oldest first. A reply whose note was removed stands as a top of its own.
export function threads(notes) {
  const byId = new Map(notes.map((n) => [n.id, n])), under = new Map(), tops = [];
  const rootOf = (n) => { let r = n; for (let i = 0; r.replyTo && byId.has(r.replyTo) && i < 50; i++) r = byId.get(r.replyTo); return r; };
  for (const n of notes) {
    const r = rootOf(n);
    if (r === n) tops.push(n);
    else (under.get(r.id) || under.set(r.id, []).get(r.id)).push(n);
  }
  for (const [k, list] of under) if (list.length > 1) under.set(k, byTime(list, when));
  return { tops, under };
}

// Whether one top note (with its replies) is what a rule asks for. `ctx.inWhere(doc)`: whether a document is in one
// of the rule's places (the page's to work out, once, from rule.where); `ctx.now`: the time, for "the last N days".
export function matches(rule, n, replies, ctx) {
  if (rule.types?.length && !rule.types.includes(n.type || '')) return false;
  if (rule.kinds?.length) {
    const has = { note: !!(n.text || '').trim(), highlight: !(n.text || '').trim() && !!(n.quote || n.media) };
    if (!rule.kinds.some((k) => has[k])) return false;
  }
  if (rule.where?.length && !ctx.inWhere(n.doc)) return false;
  const from = rule.days ? (ctx.now ?? Date.now()) - rule.days * 86400000 : rule.since || 0;
  if (from && Math.max(when(n), ...replies.map(when)) < from) return false;   // a reply written since brings its note in
  if (rule.words) {
    const all = fold([n.quote, n.text, n.headingText, ...replies.map((r) => r.text)].join(' '));
    if (!fold(rule.words).split(' ').every((w) => all.includes(w))) return false;
  }
  return true;
}

// A reply to a clip (ORGANIZATION.md, Section 12, step 2): a note on a clip's file that answers no other note and is on
// no passage of it (no words, no place, no moment): written under the clip's row, on a sheet.
export const onClip = (n, isClip) => !!n && !n.replyTo && !n.quote && !n.anchor && !n.mg && !n.media && isClip(n.doc);

// What a sheet shows: the top notes its rule finds, each with its replies ({ note, replies }), oldest first.
// A note carried to another version of its document is a copy of the one it came from (`from.id`): where both are
// found, only the copy is shown (the later version's), so one remark is not there twice.
// With `rule.clips` and `ctx.clips` (the clips there are: [{ path, title, ts }], ts the file's last change), each clip
// the rule finds is a row of its own, { clip, replies } (Section 12, step 1): a passage that is the clip's own text and
// counts as a bare highlight (no type: a rule that asks for types does not find it); `where` is its path, the time its
// file's, `words` its title and, where `ctx.clipText(path)` has it (the text on this device), its text. The notes on
// a clip that are replies to it (`onClip`) are under its row and not rows of their own while the rule finds it.
// `ctx.member(doc)`, where given, is the place it must be in as well (a collection's notes view: what it holds).
export function matching(sheet, notes, ctx) {
  const rule = sheet.rule || {}, member = ctx.member || (() => true);
  const clips = rule.clips && Array.isArray(ctx.clips) ? ctx.clips.filter((c) => member(c.path) && clipMatches(rule, c, ctx)) : [];
  const shown = new Set(clips.map((c) => c.path)), isShown = (doc) => shown.has(doc);
  const { tops, under } = threads(notes);
  const onShown = new Map();
  for (const n of tops) if (onClip(n, isShown)) (onShown.get(n.doc) || onShown.set(n.doc, []).get(n.doc)).push(n, ...(under.get(n.id) || []));
  const found = tops.filter((n) => !onClip(n, isShown) && member(n.doc) && matches(rule, n, under.get(n.id) || [], ctx));
  const carried = new Set(found.map((n) => n.from?.id).filter(Boolean));
  const rows = found.filter((n) => !carried.has(n.id)).map((n) => ({ note: n, replies: under.get(n.id) || [] }));
  for (const c of clips) rows.push({ clip: c, replies: (onShown.get(c.path) || []).sort((x, y) => when(x) - when(y)) });
  return byTime(rows, rowTime);
}
// Oldest first, each time worked out once (20,000 notes: a date read twice per comparison was most of the work).
const byTime = (list, time) => list.map((x, i) => [time(x), i, x]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map((t) => t[2]);
// A clip's row, against the parts of a rule that a clip has.
export function clipMatches(rule, c, ctx) {
  if (rule.types?.length) return false;   // a clip has no highlight type
  if (rule.kinds?.length && !rule.kinds.includes('highlight')) return false;   // it counts as a bare highlight
  if (rule.where?.length && !ctx.inWhere?.(c.path)) return false;
  const from = rule.days ? (ctx.now ?? Date.now()) - rule.days * 86400000 : rule.since || 0;
  if (from && (Number(c.ts) || 0) < from) return false;
  if (rule.words) {
    const all = fold([c.title, ctx.clipText?.(c.path) || ''].join(' '));
    if (!fold(rule.words).split(' ').every((w) => all.includes(w))) return false;
  }
  return true;
}
// A row's document, type and time, whichever it is.
export const rowDoc = (r) => (r.clip ? r.clip.path : r.note.doc);
export const rowTime = (r) => (r.clip ? Number(r.clip.ts) || 0 : when(r.note));
export const rowKey = (r) => (r.clip ? 'clip:' + r.clip.path : r.note.id);

// The found, laid out: [{ key, label, rows }]. By document (in the order `ctx.docOrder` gives, a document's own
// oldest first), by highlight type (in the order of `ctx.types`, those with none last), or by day (the latest first).
// `ctx.docTitle(path)`, `ctx.typeName(id)` and `ctx.dayLabel(ms)` say what each is called.
export function grouped(rows, by, ctx) {
  const out = new Map();
  // `label` is worked out once a group, not once a row: a date's name costs a tenth of a millisecond, 20,000 of them two seconds.
  const put = (key, label, row) => (out.get(key) || out.set(key, { key, label: label(), rows: [] }).get(key)).rows.push(row);
  if (by === 'type') {
    const order = ctx.types || [];
    for (const r of rows) { const t = order.includes(r.note?.type) ? r.note.type : ''; put(t, () => (t ? ctx.typeName(t) : 'No type'), r); }
    return [...out.values()].sort((a, b) => (a.key ? order.indexOf(a.key) : order.length) - (b.key ? order.indexOf(b.key) : order.length));
  }
  if (by === 'date') {
    const day = (ms) => { const d = new Date(ms); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); };
    for (const r of [...rows].reverse()) { const d = day(rowTime(r)); put(String(d), () => ctx.dayLabel(d), r); }
    return [...out.values()];
  }
  for (const r of rows) put(rowDoc(r), () => ctx.docTitle(rowDoc(r)), r);
  const order = ctx.docOrder || [], at = (k) => { const i = order.indexOf(k); return i < 0 ? order.length : i; };
  return [...out.values()].sort((a, b) => at(a.key) - at(b.key) || a.label.localeCompare(b.label));
}

// A rule said in a line, for under a sheet's title and beside its name: "Question, Unclear · notes · in maths, #exam ·
// the last 30 days · “proof”". `ctx.typeName(id)`, `ctx.whereName(target)`, `ctx.dateLabel(ms)`.
export function ruleLine(rule, ctx) {
  const parts = [], kindName = { note: 'with a note', highlight: 'bare highlights' };
  if (rule.types?.length) parts.push(rule.types.map(ctx.typeName).join(', '));
  if (rule.kinds?.length) parts.push(rule.kinds.map((k) => kindName[k]).join(', '));
  if (rule.where?.length) parts.push('in ' + rule.where.map(ctx.whereName).join(', '));
  if (rule.days) parts.push(rule.days === 1 ? 'the last day' : `the last ${rule.days} days`);
  else if (rule.since) parts.push('since ' + ctx.dateLabel(rule.since));
  if (rule.words) parts.push(`“${rule.words}”`);
  if (rule.clips) parts.push('with clips');
  return parts.length ? parts.join(' · ') : 'every highlight and note';
}

// ---- sheets folded into collections (ORGANIZATION.md, step 7) ------------------------------------------------------
// A collection that shows notes is a group of tags (`v: 2`) with `show: 'notes' | 'both'` and `notes`, a sheet's rule
// without its places: where the notes are is what the collection holds (its tags, its rule, less its exclusion, plus
// what was taken back), or, for one that holds nothing by any of those, every document. Its layout is `group` (as a
// sheet's), and a sheet's hand arrangement is carried as `curated`, `order` and `hidden`.
export const SHOWS = ['items', 'notes', 'both'];
export const showsNotes = (c) => !!c && (c.show === 'notes' || c.show === 'both');
export const holdsBy = (c) => !!c && ((c.tags || []).length > 0 || Object.keys(c.rule || {}).length > 0 || (c.keep || []).length > 0 || (c.items || []).length > 0);
// A collection's notes rule as a sheet's rule: no places of its own (they are the collection's).
export const notesRule = (c) => { const r = validRule(c?.notes); delete r.where; return r; };

// A sheet as a collection that shows its notes, its id kept (so `sheet:<id>/` everywhere can go on to
// `collection:<id>/`). Its places become what the collection holds: a `#tag` its tag, a folder that is a tag's
// (`ctx.tagOf(target)`: the tag that holds that folder, from step 5, or null) that tag, anything else the collection's
// rule's `where`. Its types, kinds, time, words and clips are its notes rule; its layout and arrangement are kept.
export function sheetToCollection(sheet, ctx = {}) {
  const r = validRule(sheet.rule), tags = [], where = [];
  for (const t of r.where || []) {
    const tag = t.startsWith('#') ? t.slice(1) : ctx.tagOf?.(t) || '';
    if (tag && !tags.some((x) => x.toLowerCase() === tag.toLowerCase())) tags.push(tag);
    else if (!tag) where.push(t);
  }
  delete r.where;
  const c = { id: sheet.id, name: sheet.name, ...(Number.isFinite(sheet.ts) ? { ts: sheet.ts } : {}), v: 2, tags, items: [], show: 'notes' };
  if (where.length) c.rule = { where };
  if (Object.keys(r).length) c.notes = r;
  if (sheet.group && sheet.group !== 'doc') c.group = sheet.group;
  if (sheet.curated) Object.assign(c, { curated: true, order: sheet.items || [], hidden: sheet.hidden || [] });
  return c;
}
