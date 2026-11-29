// Highlights and notes made with Hypothesis (hypothes.is) on a web page, brought onto the copy of that page kept in
// the hub (TODO.md, "Import from Hypothesis"; REVIEW.md 154). Nothing of the reader in it: a file's text in, the
// notes the reader would add out. The reader picks the file, finds the pages, shows what would be done and adds them
// through the outbox as any note (`importHypothesis` in app.js). Nothing here asks the network for anything.
//
// The file is Hypothesis's own JSON: the sidebar's Share → Export ({ export_userid, annotations: [...] }), or what its
// API's search answers ({ rows: [...] }, or the rows alone, as its export scripts write them). An annotation there:
//   { id, created, user, uri, text, tags: [], references: [ids, the last the one answered],
//     target: [{ source, selector: [{ type: "TextQuoteSelector", exact, prefix, suffix }, ...] }] }
// The words (`exact`) and what stood either side (`prefix`, `suffix`) are all that is taken of where it was: the
// place in the hub's copy is found again by the engine's text anchors (js/carry.js: exactly, else where the words
// come closest, else kept with its words and said to be lost).
//
// The file is not trusted (it may be edited, or from elsewhere): it is checked whole before anything is planned, and
// one field of the wrong kind refuses all of it. Text stays text: the reader draws a note's words as it draws any.
import { planCarry } from './carry.js';

export const LIMITS = { bytes: 5 * 1024 * 1024, annotations: 5000, id: 100, text: 20000, quote: 20000, context: 2000, uri: 2000, tags: 50, tag: 100, references: 50 };
// What the engine's anchors keep either side of the words (marginalia-engine/anchor, CONTEXT).
const CONTEXT = 24;

const isObj = (x) => x && typeof x === 'object' && !Array.isArray(x);
const refuse = (why) => { throw new Error(why); };
const str = (x, max, what, i) => {
  if (x == null) return '';
  if (typeof x !== 'string') refuse(`annotation ${i + 1}: its ${what} is not text`);
  if (x.length > max) refuse(`annotation ${i + 1}: its ${what} is longer than ${max} characters`);
  return x;
};

// A web address as a page's name: http and https alike, "www." and a final "/" aside, no fragment, no tracking
// parameters, the rest of the query in order. '' for anything that is no web address (a PDF's urn:, a file:).
const TRACKING = /^(utm_[a-z0-9_]*|fbclid|gclid|dclid|msclkid|mc_cid|mc_eid|igshid)$/i;
export function pageKey(address) {
  let u;
  try { u = new URL(String(address)); } catch { return ''; }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return '';
  const query = [...u.searchParams].filter(([k]) => !TRACKING.test(k)).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([k, v]) => encodeURIComponent(k) + '=' + encodeURIComponent(v)).join('&');
  return u.hostname.toLowerCase().replace(/^www\./, '') + (u.port ? ':' + u.port : '') + u.pathname.replace(/\/+$/, '') + (query ? '?' + query : '');
}

// Where a saved page came from: the comment page capture writes at its top (klyle-11/ig-rb-ext, `savePage.ts` and
// `mobile/index.html`: "<!--\n Saved from: <address>\n Saved on: …\n-->", "--" in the address written %2D%2D).
// `head` is the file's first few thousand characters. '' if it says nothing, or names no web address.
export function savedFrom(head) {
  const m = /<!--\s*Saved from:[ \t]*(\S+)\s[^]*?-->/.exec(String(head).slice(0, 8192));
  if (!m || m[1].length > LIMITS.uri) return '';
  const address = m[1].replace(/%2D%2D/g, '--');
  return pageKey(address) ? address : '';
}

// The id a note made from annotation `id` has in the hub: always the same, so a file imported twice adds nothing
// (the server takes a note sent again under its id as the same note). A note's id is 6 to 40 letters, digits, _ or -.
export function noteId(id) {
  if (/^[A-Za-z0-9_-]{1,36}$/.test(id)) return 'hyp-' + id;
  let h = 0x811c9dc5, g = 0x01000193;
  for (let i = 0; i < id.length; i++) { h = Math.imul(h ^ id.charCodeAt(i), 0x01000193) >>> 0; g = Math.imul(g ^ id.charCodeAt(i), 0x811c9dc5) >>> 0; }
  return 'hyp-x' + h.toString(16).padStart(8, '0') + g.toString(16).padStart(8, '0');
}

// The file's text, checked: { user, annotations: [{ id, uri, user, created, text, tags, exact, prefix, suffix, parent }] }
// in the file's order. Throws, with the reason, for a file that is not such an export or has a field of the wrong
// kind or size: nothing of it is then used.
export function readExport(text) {
  if (typeof text !== 'string' || text.length > LIMITS.bytes) refuse(`the file is larger than ${LIMITS.bytes / 1024 / 1024} MB`);
  let data;
  try { data = JSON.parse(text); } catch { refuse('the file is not JSON: choose JSON when exporting from Hypothesis'); }
  const rows = Array.isArray(data) ? data : isObj(data) && Array.isArray(data.annotations) ? data.annotations : isObj(data) && Array.isArray(data.rows) ? data.rows : null;
  if (!rows) refuse('the file is not a Hypothesis export: it has no list of annotations');
  if (rows.length > LIMITS.annotations) refuse(`the file has more than ${LIMITS.annotations} annotations`);
  const user = isObj(data) && typeof data.export_userid === 'string' ? data.export_userid.slice(0, 200) : '';
  const seen = new Set(), annotations = [];
  rows.forEach((a, i) => {
    if (!isObj(a)) refuse(`annotation ${i + 1} is not an annotation`);
    const id = str(a.id, LIMITS.id, 'id', i);
    if (!id) refuse(`annotation ${i + 1} has no id`);
    if (seen.has(id)) return;   // the same one twice in a file: once
    seen.add(id);
    if (a.target != null && !Array.isArray(a.target)) refuse(`annotation ${i + 1}: its target is not a list`);
    const target = (a.target || [])[0];
    if (target != null && !isObj(target)) refuse(`annotation ${i + 1}: its target is not a target`);
    if (target?.selector != null && !Array.isArray(target.selector)) refuse(`annotation ${i + 1}: its selectors are not a list`);
    const quote = (target?.selector || []).find((s) => isObj(s) && s.type === 'TextQuoteSelector');
    if (a.tags != null && !Array.isArray(a.tags)) refuse(`annotation ${i + 1}: its tags are not a list`);
    if ((a.tags || []).length > LIMITS.tags) refuse(`annotation ${i + 1} has more than ${LIMITS.tags} tags`);
    if (a.references != null && !Array.isArray(a.references)) refuse(`annotation ${i + 1}: its references are not a list`);
    if ((a.references || []).length > LIMITS.references) refuse(`annotation ${i + 1} answers through more than ${LIMITS.references} others`);
    const references = (a.references || []).map((r) => str(r, LIMITS.id, 'reference', i)).filter(Boolean);
    annotations.push({
      id,
      uri: str(a.uri, LIMITS.uri, 'address', i) || str(target?.source, LIMITS.uri, 'address', i),
      user: str(a.user, 200, 'user', i),
      created: str(a.created, 40, 'date', i),
      text: str(a.text, LIMITS.text, 'text', i),
      tags: (a.tags || []).map((t) => str(t, LIMITS.tag, 'tag', i)).filter(Boolean),
      exact: str(quote?.exact, LIMITS.quote, 'quoted words', i),
      prefix: str(quote?.prefix, LIMITS.context, 'words before', i),
      suffix: str(quote?.suffix, LIMITS.context, 'words after', i),
      parent: references.length ? references[references.length - 1] : '',
    });
  });
  return { user, annotations };
}

// A note's time as the hub keeps it (ISO, UTC, ending in Z), from the annotation's; '' for one that is no date.
export function noteTime(created) {
  const t = Date.parse(created);
  return Number.isFinite(t) ? new Date(t).toISOString() : '';
}
// Its words: what was written, then its Hypothesis tags written after it as words ("#tag", a tag's spaces as "-"),
// which the find box finds. They are not put under the hub's own tags (hub.json's groups): that is done by hand.
export function noteWords(a) {
  const tags = a.tags.map((t) => t.trim().replace(/\s+/g, '-').replace(/[^\p{L}\p{N}_-]/gu, '')).filter(Boolean).map((t) => '#' + t);
  return [a.text.trim(), tags.join(' ')].filter(Boolean).join('\n\n');
}
const tidy = (s) => s.replace(/\s+/g, ' ').trim();
const squeezed = (s) => s.replace(/\s+/g, '');

// What becomes of each annotation of one page. `annotations`: those of the page, from readExport; `doc`: the path of
// the hub's copy; `texts`: its blocks' text (htmlBlocks of its source); `anchorMod`: the engine's anchor module
// (mapOf, blocksOf, place, anchorAt, squeeze); `have`: ids of the notes there are; `user`: whose annotations are
// taken ('' for everyone's: a file with no owner named). Returns [{ a, act, note? }], in the file's order:
//   'add'    note is the note to add; act says how it was placed: note.placed is 'exact', 'fuzzy', 'lost' (its
//            words kept, no place), 'page' (a note on the page, no words quoted) or 'reply'
//   'here'   a note with its id is there already
//   'other'  someone else's
//   'empty'  nothing to keep (no words quoted and nothing written)
//   'orphan' a reply whose note is neither in the file nor in the hub
// `placed` on a note is for the report alone: the reader takes it off before the note is kept.
export function planPage(annotations, doc, texts, anchorMod, have = new Set(), user = '') {
  const added = new Set(), out = [];
  const make = (a, fields) => {
    const text = noteWords(a), ts = noteTime(a.created);
    return { id: noteId(a.id), doc, heading: '', headingText: '', quote: '', type: '', text, ...(ts ? { ts } : {}), status: text ? 'open' : 'highlight', ...fields };
  };
  // A note before the replies to it, whatever the file's order.
  const order = [...annotations.filter((a) => !a.parent), ...annotations.filter((a) => a.parent)];
  const acts = new Map();
  for (let pass = 0, left = order; left.length && pass < LIMITS.references + 1; pass++) {
    const wait = [];
    for (const a of left) {
      const id = noteId(a.id);
      if (user && a.user && a.user !== user) { acts.set(a, { a, act: 'other' }); continue; }
      if (have.has(id)) { acts.set(a, { a, act: 'here' }); added.add(id); continue; }
      if (a.parent) {
        const to = noteId(a.parent);
        if (!added.has(to) && !have.has(to)) { wait.push(a); continue; }
        if (!noteWords(a)) { acts.set(a, { a, act: 'empty' }); continue; }
        acts.set(a, { a, act: 'add', note: make(a, { replyTo: to, placed: 'reply' }) });
      } else if (!squeezed(a.exact)) {
        if (!noteWords(a)) { acts.set(a, { a, act: 'empty' }); continue; }
        acts.set(a, { a, act: 'add', note: make(a, { placed: 'page' }) });
      } else {
        const hint = { before: squeezed(a.prefix).slice(-CONTEXT), after: squeezed(a.suffix).slice(0, CONTEXT) };
        const plan = planCarry({ quote: tidy(a.exact), anchor: hint }, texts, anchorMod, []);
        const placed = plan.placed === 'exact' ? 'exact' : plan.anchor ? 'fuzzy' : 'lost';
        acts.set(a, { a, act: 'add', note: make(a, { quote: plan.quote || tidy(a.exact), ...(plan.anchor ? { anchor: plan.anchor } : {}), placed }) });
      }
      added.add(id);
    }
    if (wait.length === left.length) { for (const a of wait) acts.set(a, { a, act: 'orphan' }); break; }
    left = wait;
  }
  for (const a of annotations) out.push(acts.get(a) || { a, act: 'orphan' });
  return out;
}

// The annotations by the page they are on: Map of pageKey → { address, annotations }, in the file's order; those on
// no web page (a PDF opened from a disk) under ''. A reply goes with the note it answers, whatever address it names.
export function byPage(annotations) {
  const byId = new Map(annotations.map((a) => [a.id, a])), pages = new Map();
  const rootOf = (a) => { for (let n = 0; a.parent && byId.has(a.parent) && n < LIMITS.references; n++) a = byId.get(a.parent); return a; };
  for (const a of annotations) {
    const root = rootOf(a), key = pageKey(root.uri);
    if (!pages.has(key)) pages.set(key, { address: key ? root.uri : '', annotations: [] });
    pages.get(key).annotations.push(a);
  }
  return pages;
}

// What a plan comes to, for the line that says so: { add, exact, fuzzy, lost, page, reply, here, other, empty, orphan }.
export function tally(plan) {
  const n = { add: 0, exact: 0, fuzzy: 0, lost: 0, page: 0, reply: 0, here: 0, other: 0, empty: 0, orphan: 0 };
  for (const p of plan) { n[p.act]++; if (p.act === 'add') n[p.note.placed]++; }
  return n;
}
