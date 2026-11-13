// Sheets: pages that bring together highlights and notes from any number of documents (TODO.md, "Sheets: highlights
// and notes brought together"), kept on the hub as hub.json's "sheets" (server-cpp/API.md, "Settings"), the same on
// every device. Each is { id, name, ts, rule, group, curated?, items?, hidden? }:
//   rule   what it finds: { types: [highlight type ids], kinds: ['note' | 'highlight' | 'open' | 'answered'],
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
export const KINDS = ['note', 'highlight', 'open', 'answered'];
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
  for (const list of under.values()) list.sort((x, y) => when(x) - when(y));
  return { tops, under };
}

// Whether one top note (with its replies) is what a rule asks for. `ctx.inWhere(doc)`: whether a document is in one
// of the rule's places (the page's to work out, once, from rule.where); `ctx.now`: the time, for "the last N days".
export function matches(rule, n, replies, ctx) {
  if (rule.types?.length && !rule.types.includes(n.type || '')) return false;
  if (rule.kinds?.length) {
    const has = { note: !!(n.text || '').trim(), highlight: !(n.text || '').trim() && !!(n.quote || n.media), open: n.status === 'open', answered: n.status === 'answered' || !!n.reply };
    if (!rule.kinds.some((k) => has[k])) return false;
  }
  if (rule.where?.length && !ctx.inWhere(n.doc)) return false;
  const from = rule.days ? (ctx.now ?? Date.now()) - rule.days * 86400000 : rule.since || 0;
  if (from && Math.max(when(n), ...replies.map(when)) < from) return false;   // a reply written since brings its note in
  if (rule.words) {
    const all = fold([n.quote, n.text, n.reply, n.headingText, ...replies.flatMap((r) => [r.text, r.reply])].join(' '));
    if (!fold(rule.words).split(' ').every((w) => all.includes(w))) return false;
  }
  return true;
}

// What a sheet shows: the top notes its rule finds, each with its replies ({ note, replies }), oldest first.
// A note carried to another version of its document is a copy of the one it came from (`from.id`): where both are
// found, only the copy is shown (the later version's), so one remark is not there twice.
export function matching(sheet, notes, ctx) {
  const { tops, under } = threads(notes), rule = sheet.rule || {};
  const found = tops.filter((n) => matches(rule, n, under.get(n.id) || [], ctx));
  const carried = new Set(found.map((n) => n.from?.id).filter(Boolean));
  return found.filter((n) => !carried.has(n.id)).sort((x, y) => when(x) - when(y)).map((n) => ({ note: n, replies: under.get(n.id) || [] }));
}

// The found, laid out: [{ key, label, rows }]. By document (in the order `ctx.docOrder` gives, a document's own
// oldest first), by highlight type (in the order of `ctx.types`, those with none last), or by day (the latest first).
// `ctx.docTitle(path)`, `ctx.typeName(id)` and `ctx.dayLabel(ms)` say what each is called.
export function grouped(rows, by, ctx) {
  const out = new Map();
  const put = (key, label, row) => (out.get(key) || out.set(key, { key, label, rows: [] }).get(key)).rows.push(row);
  if (by === 'type') {
    const order = ctx.types || [];
    for (const r of rows) { const t = order.includes(r.note.type) ? r.note.type : ''; put(t, t ? ctx.typeName(t) : 'No type', r); }
    return [...out.values()].sort((a, b) => (a.key ? order.indexOf(a.key) : order.length) - (b.key ? order.indexOf(b.key) : order.length));
  }
  if (by === 'date') {
    const day = (ms) => { const d = new Date(ms); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); };
    for (const r of [...rows].reverse()) { const d = day(when(r.note)); put(String(d), ctx.dayLabel(d), r); }
    return [...out.values()];
  }
  for (const r of rows) put(r.note.doc, ctx.docTitle(r.note.doc), r);
  const order = ctx.docOrder || [], at = (k) => { const i = order.indexOf(k); return i < 0 ? order.length : i; };
  return [...out.values()].sort((a, b) => at(a.key) - at(b.key) || a.label.localeCompare(b.label));
}

// A rule said in a line, for under a sheet's title and beside its name: "Question, Unclear · notes · in maths, #exam ·
// the last 30 days · “proof”". `ctx.typeName(id)`, `ctx.whereName(target)`, `ctx.dateLabel(ms)`.
export function ruleLine(rule, ctx) {
  const parts = [], kindName = { note: 'with a note', highlight: 'bare highlights', open: 'open', answered: 'answered' };
  if (rule.types?.length) parts.push(rule.types.map(ctx.typeName).join(', '));
  if (rule.kinds?.length) parts.push(rule.kinds.map((k) => kindName[k]).join(', '));
  if (rule.where?.length) parts.push('in ' + rule.where.map(ctx.whereName).join(', '));
  if (rule.days) parts.push(rule.days === 1 ? 'the last day' : `the last ${rule.days} days`);
  else if (rule.since) parts.push('since ' + ctx.dateLabel(rule.since));
  if (rule.words) parts.push(`“${rule.words}”`);
  return parts.length ? parts.join(' · ') : 'every highlight and note';
}
