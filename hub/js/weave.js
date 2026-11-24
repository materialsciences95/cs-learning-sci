// Writings, the app of the hub for articles and longer pieces (hub/apps/writings.html; 22 November 2026, asked): what a
// piece is, how two devices' copies become one, how a piece reads as markdown, and how two versions differ. Nothing of
// the reader or of the page in it, so it is checked in Node (test/writings.mjs) and used by both: the reader imports
// this module (app.js, showHubApp's `w` messages), and the app, which runs as a stranger and may load no script,
// carries a copy of the part between the two marks below. Do not edit that copy by hand:
//   node hub/js/weave.js --into hub/apps/writings.html
// writes it again, and `npm run test:writings` fails while the two differ.
//
// The shape (the file Apps/Writings/writings.json, and this device's copy of it):
//   { app: 'writings', v: 1, pieces: { <id>: piece } }
//   piece  { id, made (ms), f: { title, state ('draft' | 'published' | 'gone'), featured, tags ([names]), slug,
//            published (ms) }, b: { <id>: block }, vers: { <id>: version } }
//   block  { id, parent ('' for the top), pos (a place among its siblings), kind ('h' heading, 'p' text, 'li' bullet,
//            'q' quote, 'e' something brought in, 'pic' pictures), text, emb (what was brought in, for 'e'), pics (for
//            'pic': [{ path, alt, w, h }], one a picture, more a gallery; each a file of the workspace), gone (taken out),
//            drop (taken out while nothing is written there: an empty block for as long as it is empty, a prompt
//            for as long as nothing is written under it; see `live`) }
//   version { id, at (ms), name, why ('saved' | 'published' | 'before restoring'), title, blocks: [{ id, parent, pos,
//            kind, text, emb, pics }] }: a piece as it was, never changed once made.
// Every field of a piece and of a block other than its id is a register, [value, stamp]: the stamp is the reader's own
// (a hybrid logical clock, `stamp` in app.js: 16 digits of time, 4 of a counter, the device's name), so the later change
// wins field by field, whatever the devices' clocks say. Two copies are brought together by `merge`: every register
// the later of the two, versions and blocks the union of both, nothing taken out but by a register saying so (`gone`).
// It is the same whichever copy comes first, and merging a copy into itself changes nothing, so the reader and the
// app may merge as often as they like and every device comes to the same piece. The same paragraph written on two
// devices while apart is the later one's (the other is in neither, unless a version holds it); two different
// paragraphs both stand; a paragraph moved on one and written on the other is moved and written.
/* weave:begin */
const Weave = (() => {
  const DIG = '0123456789abcdefghijklmnopqrstuvwxyz';
  const KINDS = ['h', 'p', 'li', 'q', 'e', 'pic'];
  const STATES = ['draft', 'published', 'gone'];
  const MOST = { pieces: 2000, blocks: 20000, text: 100000, versions: 300, tags: 32, tag: 160, title: 300, emb: 4000, pics: 24, refs: 40 };
  const STAMP = /^\d{16}-\d{4}-[A-Za-z0-9_-]{1,40}$/;
  const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
  const str = (x, most) => (typeof x === 'string' ? x.slice(0, most) : '');
  const okId = (x) => typeof x === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(x);
  const newId = (p = '') => p + Date.now().toString(36).slice(-6) + Math.floor(Math.random() * 36 ** 5).toString(36).padStart(5, '0');

  // A place strictly between two others (either may be missing: the first, the last), as text that sorts so. Places
  // never end in "0", so there is always room before one.
  function between(a, b) {
    let lo = a || '', hi = b || null, out = '';
    for (let i = 0; i < 400; i++) {
      const dl = i < lo.length ? DIG.indexOf(lo[i]) : 0, dh = hi == null ? 36 : i < hi.length ? DIG.indexOf(hi[i]) : 0;
      if (dh - dl > 1) return out + DIG[(dl + dh) >> 1];
      out += DIG[dl];
      if (dh - dl === 1) hi = null;   // from here, anything after lo's rest is before hi
    }
    return out + 'i';
  }

  // Registers: [value, stamp]. The later stamp wins; on the same stamp (never, but for a copy broken by hand), the one
  // whose value sorts later, so both sides still agree.
  const reg = (v, st) => [v, st];
  const later = (x, y) => {
    if (!y) return x;
    if (!x) return y;
    if (y[1] !== x[1]) return y[1] > x[1] ? y : x;
    // A reader from before application prompts (23 November 2026) reads one as a plain note and keeps the stamp: its
    // copy is the same thing with less in it, so the whole one stays, whichever comes first, and both sides agree.
    // The same of a reader from before a prompt's `stale` (23 November 2026): the one that says more stays.
    const whole = (v) => (isObj(v) && v.kind === 'application' ? (v.stale ? 2 : 1) : 0);
    if (whole(x[0]) !== whole(y[0])) return whole(y[0]) > whole(x[0]) ? y : x;
    return JSON.stringify(y[0]) > JSON.stringify(x[0]) ? y : x;
  };
  const val = (r, d) => (Array.isArray(r) ? r[0] : d);

  // What may be in a register, cleaned: anything else is left out, as if it had never been written.
  const cleanTags = (v) => (Array.isArray(v) ? [...new Set(v.filter((t) => typeof t === 'string').map((t) => t.trim().slice(0, MOST.tag)).filter(Boolean))].slice(0, MOST.tags) : []);
  function applicationLink(value, id) {
    if (typeof value !== 'string' || value.length > 2000) return '';
    try {
      const url = new URL(value);
      const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
      if (url.username || url.password || (url.protocol !== 'https:' && !(local && url.protocol === 'http:'))) return '';
      if (url.searchParams.get('application') !== id) return '';
      url.search = new URLSearchParams({ application: id }).toString();
      url.hash = '';
      return url.href;
    } catch { return ''; }
  }
  function cleanEmb(e) {
    if (!isObj(e)) return null;
    const out = { kind: e.kind === 'application' ? 'application' : e.kind === 'clip' ? 'clip' : 'note' };
    if (out.kind === 'application') {
      if (typeof e.applicationId !== 'string' || !e.applicationId.trim() || e.applicationId.length > 200 || typeof e.field !== 'string' || !/^[A-Za-z][A-Za-z0-9_-]{0,79}$/.test(e.field)) return null;
      out.applicationId = e.applicationId; out.field = e.field;
      const link = applicationLink(e.applicationUrl, e.applicationId);
      if (link) out.applicationUrl = link;
      if (okPath(e.roundupPath) && !e.roundupPath.includes('\\') && !/^[A-Za-z]:/.test(e.roundupPath)) out.roundupPath = e.roundupPath;
    }
    for (const k of ['id', 'path', 'doc', 'docTitle', 'where', 'quote', 'text', 'type', 'colour', 'ts']) if (typeof e[k] === 'string' && e[k]) out[k] = e[k].slice(0, k === 'text' || k === 'quote' ? MOST.emb : 1000);
    // The quote's look as markdown (a PDF's highlight, 24 November 2026: the reader's js/lines.js): kept whole beside a
    // quote, or not at all (a cut one could end inside a mark).
    if (out.quote && typeof e.quoteMd === 'string' && e.quoteMd.trim() && e.quoteMd.length <= MOST.emb * 2) out.quoteMd = e.quoteMd;
    if (out.id && !okId(out.id) && !/^[A-Za-z0-9_.:-]{1,80}$/.test(out.id)) delete out.id;
    if (out.colour && !/^#[0-9a-fA-F]{3,8}$|^[a-z]{3,20}$/.test(out.colour)) delete out.colour;
    // The thread under a note, its replies oldest first, as they were when it was brought in.
    const replies = (Array.isArray(e.replies) ? e.replies : []).filter((r) => isObj(r) && typeof r.text === 'string' && r.text.trim()).slice(0, 50)
      .map((r) => ({ text: r.text.slice(0, MOST.emb), ...(typeof r.ts === 'string' ? { ts: r.ts.slice(0, 40) } : {}) }));
    if (replies.length) out.replies = replies;
    // A prompt no longer what the application asks (refreshPrompts): 'earlier', a part of requirements that are shorter
    // now, kept for the answer under it; 'changed', its words changed after it was answered. Last, so a reader from
    // before it reads the same thing with less in it.
    if (out.kind === 'application' && (e.stale === 'earlier' || e.stale === 'changed')) out.stale = e.stale;
    return out;
  }
  // An explicit clipboard handoff, never a request to another app. Only supported prompt fields survive.
  function applicationPrompts(text) {
    if (typeof text !== 'string' || text.length > 100000) return [];
    text = text.replace(/\r\n?/g, '\n').trimStart();   // a clipboard may hand the line's end back as CR LF (Windows), or put a space in front
    if (!text.startsWith('NOTEBOOK-PROMPTS/1\n')) return [];
    try {
      const payload = JSON.parse(text.slice('NOTEBOOK-PROMPTS/1\n'.length));
      if (!Array.isArray(payload.prompts) || payload.prompts.length > 20) return [];
      if (payload.prompts.some((e) => !e || typeof e.label !== 'string' || typeof e.text !== 'string' || e.text.length > MOST.emb || e.label.length > 1000)) return [];
      return payload.prompts.map((e) => cleanEmb({ kind: 'application', applicationId: payload.applicationId, applicationUrl: payload.applicationUrl, docTitle: payload.title, roundupPath: payload.roundupPath, field: e.field, where: e.label, text: e.text || e.label })).filter(Boolean);
    } catch { return []; }
  }
  // Whether a text is meant as an application's prompts at all, readable or not: one that is and gives none is said so,
  // never pasted as its JSON.
  const promptsMeant = (text) => typeof text === 'string' && /^\s*NOTEBOOK-PROMPTS\/\d+\r?\n/.test(text.slice(0, 200));
  // Prompts pasted again (23 November 2026): one this piece has already (the same application and field, not taken
  // out) is brought up to date where it is, the answer under it untouched; `fresh` are those it has not, `changed` the
  // blocks written again. So an application's prompts copied twice are in the piece once.
  //
  // Requirements that got shorter (23 November 2026, asked: "Fix the old parts lingering"). Long requirements come as
  // "details", "details-2", … "details-N". A paste that holds "details" holds all of that application's requirements
  // as they are now, so a part of it in this piece ("details-K") that the paste does not hold is of an earlier version:
  //   - nothing written under it: it is taken out (`out`), with whatever empty blocks are under it. Never by `gone`
  //     but by `drop`, which holds only while nothing is written under the prompt (`live`): an answer typed there on
  //     another device at the same time, in whichever block under it or in a new one, brings the prompt back over it,
  //     whichever copy is merged first, and nothing written is lost;
  //   - something written under it: nothing is taken out. The prompt stays, marked `stale: 'earlier'` (`kept`).
  // A part the paste does hold whose words changed, with an answer under it, is marked `stale: 'changed'` (`marked`)
  // until it is dismissed (`unmark`), never silently given other words over the answer: this for any field, whatever
  // else the paste holds. A paste without "details" (other fields alone were copied) takes nothing out and marks
  // nothing as earlier. A part taken out so and pasted again later (the requirements grew back) is the same block
  // brought back where it was (`back`), with an empty paragraph under it, never a second one beside it. What is
  // "under" a prompt: what follows it at its level, and anything deeper, up to the next prompt or heading (so words
  // of the person's own after the last part, with no heading between, count as written under it: it errs to keeping).
  // `hidden` are the blocks no longer shown, `drawn` those whose look changed; the page draws itself again from the
  // piece after a paste.
  const isPrompt = (b) => b.kind === 'e' && b.emb?.kind === 'application';
  const written = (b) => b.kind === 'e' || (b.pics || []).length > 0 || !!b.text.trim();
  const keyOf = (e) => e.applicationId + '\n' + e.field;
  // What is under the prompt at `i` of a tree.
  const runUnder = (all, i) => {
    const run = [];
    for (let j = i + 1; j < all.length; j++) {
      if (all[j].depth < all[i].depth || (all[j].depth === all[i].depth && (isPrompt(all[j]) || all[j].kind === 'h'))) break;
      run.push(all[j]);
    }
    return run;
  };
  function refreshPrompts(piece, embs, st) {
    const out = { fresh: [], changed: [], same: 0, out: [], kept: [], marked: [], hidden: [], drawn: [], back: [] };
    embs = (embs || []).filter((e) => e?.kind === 'application');
    const links = (emb, was) => { const next = { ...emb }; for (const k of ['applicationUrl', 'roundupPath']) if (!next[k] && was[k]) next[k] = was[k]; return next; };
    // First, parts taken out as unanswered that the paste holds again: back where they were.
    const shown = new Set(live(piece).map((b) => b.id)), away = new Map(), returned = new Set();
    for (const b of Object.values(piece.b).sort((x, y) => (x.id < y.id ? -1 : 1))) {
      const e = val(b.emb, null);
      if (!val(b.gone, false) && val(b.drop, false) && !shown.has(b.id) && val(b.kind, 'p') === 'e' && e?.kind === 'application' && !away.has(keyOf(e))) away.set(keyOf(e), b);
    }
    const here = new Set([...shown].map((id) => piece.b[id]).filter((b) => val(b.kind, 'p') === 'e' && val(b.emb, null)?.kind === 'application').map((b) => keyOf(val(b.emb, null))));
    for (const emb of embs) {
      const key = keyOf(emb), b = away.get(key);
      if (!b || here.has(key) || returned.has(key)) continue;
      const next = links(emb, val(b.emb, null)); delete next.stale;
      b.emb = reg(cleanEmb(next), st); b.drop = reg(false, st);
      const full = treeOf(Object.values(piece.b).filter((x) => !val(x.gone, false)).map(snap)), at = full.findIndex((x) => x.id === b.id);
      const run = runUnder(full, at).filter((x) => val(piece.b[x.id].drop, false));
      for (const x of run) piece.b[x.id].drop = reg(false, st);
      out.back.push(b.id, ...run.map((x) => x.id));
      if (!run.some((x) => x.kind === 'p' && x.depth === full[at].depth)) out.back.push(add(piece, { parent: val(b.parent, ''), after: b.id, kind: 'p' }, st));
      returned.add(key);
    }
    const all = tree(piece), have = new Map(), under = (i) => runUnder(all, i);
    all.forEach((b, i) => { if (isPrompt(b)) have.set(keyOf(b.emb), i); });
    const pasted = new Set(), whole = new Set();
    for (const emb of embs) {
      const key = keyOf(emb), i = have.get(key);
      pasted.add(key);
      if (emb.field === 'details') whole.add(emb.applicationId);
      if (returned.has(key)) continue;
      if (i == null) { if (!out.fresh.some((e) => keyOf(e) === key)) out.fresh.push(emb); continue; }
      // Copied again on a device that knows no way back (the Notebook opened from a file, or with its roundup not on
      // that device), a prompt comes without its link or its roundup: those the piece has are kept, never taken away.
      const b = piece.b[all[i].id], was = val(b.emb, null), next = links(emb, was);
      if (under(i).some(written) && (was.text !== next.text || was.stale === 'changed')) next.stale = 'changed';
      if (JSON.stringify(was) === JSON.stringify(cleanEmb(next))) { out.same++; continue; }
      b.emb = reg(cleanEmb(next), st); out.changed.push(b.id); out.drawn.push(b.id);
      if (next.stale && was.stale !== 'changed') out.marked.push(b.id);
    }
    all.forEach((snapped, i) => {
      const e = snapped.emb;
      if (!isPrompt(snapped) || !whole.has(e.applicationId) || !/^details-\d+$/.test(e.field) || pasted.has(keyOf(e))) return;
      const b = piece.b[snapped.id], run = under(i);
      if (e.stale !== 'earlier') b.emb = reg(cleanEmb({ ...e, stale: 'earlier' }), st);
      if (run.some(written)) { out.kept.push(b.id); if (e.stale !== 'earlier') out.drawn.push(b.id); return; }
      b.drop = reg(true, st);
      for (const x of run) piece.b[x.id].drop = reg(true, st);
      out.hidden.push(b.id, ...run.map((x) => x.id));
      out.out.push(b.id);
    });
    return out;
  }
  // Blocks that left the page (the page's commit: deleted by hand, or a step gone forward to again). They are taken
  // out with `gone`, but for a part of earlier requirements that goes with everything under it and nothing written
  // there: that is the paste's removal done again (undone, then redone), so it is by `drop` as the paste's was, and
  // an answer typed under it on another device meanwhile still stands with its prompt.
  function leave(p, ids, st) {
    const going = new Set(ids), all = tree(p), soft = new Set();
    all.forEach((b, i) => {
      if (!going.has(b.id) || !isPrompt(b) || b.emb.stale !== 'earlier') return;
      const run = runUnder(all, i);
      if (run.some((x) => written(x) || !going.has(x.id))) return;
      soft.add(b.id); for (const x of run) soft.add(x.id);
    });
    for (const id of going) if (p.b[id]) set(p, id, soft.has(id) ? 'drop' : 'gone', true, st);
  }
  // A prompt's mark taken off by hand ("the requirements changed since this was answered", dismissed).
  function unmark(piece, id, st) {
    const b = piece?.b?.[id], e = val(b?.emb, null);
    if (!e?.stale) return false;
    const next = { ...e }; delete next.stale;
    b.emb = reg(cleanEmb(next), st);
    return true;
  }
  // Pictures (a block of kind 'pic'): each a file of the workspace by its path (never a path that climbs out or starts
  // at the root), with what it shows in words and its size in pixels when known, so its room is kept before it loads.
  const okPath = (x) => typeof x === 'string' && x.length > 0 && x.length <= 1000 && !x.startsWith('/') && !/(^|\/)\.{1,2}(\/|$)/.test(x) && !/[\u0000-\u001f]/.test(x);
  const px = (n) => (Number.isInteger(n) && n > 0 && n <= 100000 ? n : 0);
  const cleanPics = (v) => (Array.isArray(v) ? v : []).filter((x) => isObj(x) && okPath(x.path)).slice(0, MOST.pics)
    .map((x) => ({ path: x.path, ...(typeof x.alt === 'string' && x.alt.trim() ? { alt: x.alt.trim().slice(0, 300) } : {}), ...(px(x.w) && px(x.h) ? { w: px(x.w), h: px(x.h) } : {}) }));
  const cleanRefs = (v) => {
    const out = [], seen = new Set();
    for (const x of Array.isArray(v) ? v : []) {
      if (!isObj(x) || !okPath(x.path) || x.path.includes('\\') || seen.has(x.path)) continue;
      seen.add(x.path);
      out.push({ path: x.path, ...(typeof x.title === 'string' && x.title.trim() ? { title: x.title.trim().slice(0, 200) } : {}) });
      if (out.length >= MOST.refs) break;
    }
    return out;
  };
  const FIELD = {
    title: (v) => str(v, MOST.title),
    state: (v) => (STATES.includes(v) ? v : 'draft'),
    featured: (v) => v === true,
    tags: cleanTags,
    slug: (v) => str(v, 80).replace(/[^a-z0-9-]/g, ''),
    published: (v) => (Number.isFinite(v) && v > 0 ? v : 0),
    // The Notebook application a piece was made for by itself (applyApplications); '' for any other piece.
    app: (v) => str(v, 200),
    // Documents of the hub linked to the piece (24 November 2026, asked: "link a document from the hub into a Writings
    // piece … it then appears in the top corner and can be referenced, it opens in a tab"): each a path of the workspace
    // and its name as it was when linked, in the order linked. A reference, never a copy: nothing of the document is in
    // the piece, and the reader opens it only if it is there and not locked.
    refs: cleanRefs,
  };
  const BLOCK = {
    parent: (v) => (okId(v) ? v : ''),
    pos: (v) => (typeof v === 'string' && /^[0-9a-z]{1,400}$/.test(v) ? v : 'i'),
    kind: (v) => (KINDS.includes(v) ? v : 'p'),
    text: (v) => str(v, MOST.text),
    emb: (v) => cleanEmb(v),
    pics: cleanPics,
    gone: (v) => v === true,
    drop: (v) => v === true || okId(v),   // an id, as first written on 23 November 2026, means the same as true
  };
  const cleanReg = (r, clean) => (Array.isArray(r) && r.length === 2 && typeof r[1] === 'string' && STAMP.test(r[1]) ? [clean(r[0]), r[1]] : null);
  function cleanSnap(b) {
    if (!isObj(b) || !okId(b.id)) return null;
    return { id: b.id, parent: BLOCK.parent(b.parent), pos: BLOCK.pos(b.pos), kind: BLOCK.kind(b.kind), text: BLOCK.text(b.text), ...(b.emb ? { emb: cleanEmb(b.emb) } : {}), ...(Array.isArray(b.pics) ? { pics: cleanPics(b.pics) } : {}) };
  }
  function cleanVersion(x) {
    if (!isObj(x) || !okId(x.id)) return null;
    return { id: x.id, at: Number.isFinite(x.at) ? x.at : 0, name: str(x.name, 200), why: str(x.why, 40) || 'saved', title: str(x.title, MOST.title),
      blocks: (Array.isArray(x.blocks) ? x.blocks : []).slice(0, MOST.blocks).map(cleanSnap).filter(Boolean) };
  }
  function cleanPiece(p) {
    if (!isObj(p) || !okId(p.id)) return null;
    const out = { id: p.id, made: Number.isFinite(p.made) ? p.made : 0, f: {}, b: {}, vers: {} };
    for (const k of Object.keys(FIELD)) { const r = cleanReg(p.f?.[k], FIELD[k]); if (r) out.f[k] = r; }
    let n = 0;
    for (const [id, b] of Object.entries(isObj(p.b) ? p.b : {})) {
      if (!okId(id) || !isObj(b) || ++n > MOST.blocks) continue;
      const nb = { id };
      for (const k of Object.keys(BLOCK)) { const r = cleanReg(b[k], BLOCK[k]); if (r) nb[k] = r; }
      out.b[id] = nb;
    }
    const vs = Object.values(isObj(p.vers) ? p.vers : {}).map(cleanVersion).filter(Boolean).sort((a, b) => b.at - a.at).slice(0, MOST.versions);
    for (const v of vs) out.vers[v.id] = v;
    return out;
  }
  // A copy as it came (the hub's file, this device's, the app's), with only what a copy may hold; an empty one when it
  // is not a copy at all.
  function clean(x) {
    const out = { app: 'writings', v: 1, pieces: {} };
    if (!isObj(x) || !isObj(x.pieces)) return out;
    let n = 0;
    for (const [id, p] of Object.entries(x.pieces)) { if (++n > MOST.pieces) break; const c = cleanPiece(p); if (c && c.id === id) out.pieces[id] = c; }
    return out;
  }
  const parse = (text) => { try { return clean(JSON.parse(text)); } catch { return clean(null); } };

  // Two copies as one (see the top of this file). Neither is changed.
  function mergePiece(a, b) {
    if (!a) return structuredClone(b);
    if (!b) return structuredClone(a);
    const out = { id: a.id, made: Math.min(a.made || b.made, b.made || a.made), f: {}, b: {}, vers: {} };
    for (const k of new Set([...Object.keys(a.f), ...Object.keys(b.f)])) out.f[k] = structuredClone(later(a.f[k], b.f[k]));
    for (const id of new Set([...Object.keys(a.b), ...Object.keys(b.b)])) {
      const x = a.b[id], y = b.b[id];
      if (!x || !y) { out.b[id] = structuredClone(x || y); continue; }
      const nb = { id };
      for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) if (k !== 'id') nb[k] = structuredClone(later(x[k], y[k]));
      out.b[id] = nb;
    }
    for (const v of [...Object.values(a.vers), ...Object.values(b.vers)].sort((x, y) => y.at - x.at || (y.id > x.id ? 1 : -1)).slice(0, MOST.versions)) out.vers[v.id] ||= structuredClone(v);
    return out;
  }
  function merge(a, b) {
    const out = { app: 'writings', v: 1, pieces: {} };
    for (const id of new Set([...Object.keys(a?.pieces || {}), ...Object.keys(b?.pieces || {})])) out.pieces[id] = mergePiece(a?.pieces?.[id], b?.pieces?.[id]);
    return out;
  }
  // The latest stamp in a copy, so a device's next one comes after it (as seeStamps does for the notes).
  function latest(state) {
    let top = '';
    const see = (r) => { if (Array.isArray(r) && typeof r[1] === 'string' && r[1].slice(0, 21) > top.slice(0, 21)) top = r[1]; };
    for (const p of Object.values(state?.pieces || {})) { for (const r of Object.values(p.f || {})) see(r); for (const b of Object.values(p.b || {})) for (const [k, r] of Object.entries(b)) if (k !== 'id') see(r); }
    return top;
  }

  // ---- reading a piece ----------------------------------------------------------------------------------------------
  const field = (p, k, d) => val(p?.f?.[k], d);
  const title = (p) => field(p, 'title', '') || 'Untitled';
  const stateOf = (p) => field(p, 'state', 'draft');
  const snap = (b) => ({ id: b.id, parent: val(b.parent, ''), pos: val(b.pos, 'i'), kind: val(b.kind, 'p'), text: val(b.text, ''), ...(val(b.emb, null) ? { emb: val(b.emb, null) } : {}), ...(val(b.pics, []).length ? { pics: val(b.pics, []) } : {}) });
  // What is shown of a piece. Not what was taken out (`gone`), and not what was taken out while nothing is written
  // there (`drop`, refreshPrompts): an empty block for as long as it is empty, a prompt for as long as nothing is
  // written under it, where "under" is read from the blocks as they now stand (runUnder), those taken out so among
  // them. Read from the registers each time, never written back, so an answer typed under a part on another device,
  // in any block or a new one, stands with its prompt whichever copy comes first. Only a prompt or an empty block is
  // ever out of sight this way.
  function live(p) {
    const all = Object.values(p?.b || {}).filter((b) => !val(b.gone, false)).map(snap);
    if (!all.some((s) => val(p.b[s.id].drop, false))) return all;
    const t = treeOf(all), hide = new Set();
    t.forEach((s, i) => {
      if (!val(p.b[s.id].drop, false)) return;
      if (isPrompt(s) ? !runUnder(t, i).some(written) : !written(s)) hide.add(s.id);
    });
    return all.filter((s) => !hide.has(s.id));
  }
  const order = (x, y) => (x.pos < y.pos ? -1 : x.pos > y.pos ? 1 : x.id < y.id ? -1 : x.id > y.id ? 1 : 0);
  // The blocks as a tree, in the order they read: [{ ...block, depth, under (the parent it is drawn under) }]. A block
  // whose parent was taken out (on another device, while this one put something under it) stands at the top, as does
  // one caught in a loop of parents (each device moved one under the other). So nothing written is ever out of sight.
  function treeOf(blocks) {
    const byId = new Map(blocks.map((b) => [b.id, b])), kids = new Map();
    const under = new Map();
    for (const b of blocks) {
      let p = byId.has(b.parent) ? b.parent : '';
      const seen = new Set([b.id]);
      for (let at = p; at; at = byId.get(at)?.parent && byId.has(byId.get(at).parent) ? byId.get(at).parent : '') { if (seen.has(at)) { p = ''; break; } seen.add(at); }
      under.set(b.id, p);
      (kids.get(p) || kids.set(p, []).get(p)).push(b);
    }
    for (const list of kids.values()) list.sort(order);
    const out = [], walk = (id, depth) => { for (const b of kids.get(id) || []) { out.push({ ...b, depth, under: under.get(b.id) }); if (depth < 60) walk(b.id, depth + 1); } };
    walk('', 0);
    return out;
  }
  const tree = (p) => treeOf(live(p));
  const kidsOf = (p, parent) => live(p).filter((b) => b.parent === parent).sort(order);

  // ---- changing a piece (each with the stamp to write it under) -----------------------------------------------------
  function newPiece(state, name, st, id = newId('w')) {
    state.pieces[id] = { id, made: Number(st.slice(0, 16)) || Date.now(), f: { title: reg(str(name, MOST.title), st), state: reg('draft', st) }, b: {}, vers: {} };
    return state.pieces[id];
  }
  const setField = (p, k, v, st) => { if (FIELD[k]) p.f[k] = reg(FIELD[k](v), st); };
  const set = (p, id, k, v, st) => { const b = p.b[id]; if (b && BLOCK[k] && JSON.stringify(val(b[k], k === 'gone' || k === 'drop' ? false : undefined)) !== JSON.stringify(BLOCK[k](v))) b[k] = reg(BLOCK[k](v), st); };
  // The place after `after` (a sibling's id; null for first) under `parent`.
  function placeAfter(p, parent, after, skip = '') {
    const sibs = kidsOf(p, parent).filter((b) => b.id !== skip);
    const at = after ? sibs.findIndex((b) => b.id === after) : -1;
    return room(p, parent, at >= 0 ? sibs[at].pos : null, sibs[at + 1]?.pos || null);
  }
  // A place between two of a parent's (as `between`), and before anything there that was taken out while unanswered
  // (`drop`): what is put after a block the person sees is then never under a prompt they do not see, where it would
  // count as that prompt's answer and bring it back.
  function room(p, parent, lo, hi) {
    let top = hi || null;
    for (const b of Object.values(p.b)) {
      if (!val(b.drop, false) || val(b.gone, false) || val(b.parent, '') !== parent) continue;
      const at = val(b.pos, 'i');
      if ((!lo || at > lo) && (top == null || at < top)) top = at;
    }
    return between(lo || null, top);
  }
  function add(p, { parent = '', after = null, kind = 'p', text = '', emb = null, pics = null } = {}, st, id = newId('b')) {
    const pos = placeAfter(p, parent, after);
    p.b[id] = { id, parent: reg(BLOCK.parent(parent), st), pos: reg(pos, st), kind: reg(BLOCK.kind(kind), st), text: reg(BLOCK.text(text), st), ...(emb ? { emb: reg(cleanEmb(emb), st) } : {}), ...(pics ? { pics: reg(cleanPics(pics), st) } : {}) };
    return id;
  }
  function move(p, id, parent, after, st) {
    if (!p.b[id] || id === parent) return;
    for (let at = parent, i = 0; at && i < 200; at = val(p.b[at]?.parent, ''), i++) if (at === id) return;   // not under itself
    const pos = placeAfter(p, parent, after, id);
    set(p, id, 'parent', parent, st);
    set(p, id, 'pos', pos, st);
  }
  // Taken out with everything under it.
  function remove(p, id, st) {
    const all = tree(p), at = all.findIndex((b) => b.id === id);
    if (at < 0) return [];
    const out = [id];
    for (let i = at + 1; i < all.length && all[i].depth > all[at].depth; i++) out.push(all[i].id);
    for (const x of out) set(p, x, 'gone', true, st);
    return out;
  }
  // A version: the piece as it is now, kept as it is.
  function keep(p, { name = '', why = 'saved', at = Date.now() } = {}, id = newId('v')) {
    p.vers[id] = { id, at, name: str(name, 200), why, title: field(p, 'title', ''), blocks: live(p) };
    return p.vers[id];
  }
  // Back to a version: what it held stands again as it was there (the same blocks, so a note made since on another
  // device in a paragraph it held is that paragraph's later write, as ever), and what it did not hold is taken out.
  // The piece as it was before is kept as a version first, so a restore is undone by restoring that one.
  function restore(p, vid, st, at = Date.now()) {
    const v = p.vers[vid];
    if (!v) return null;
    const before = keep(p, { name: '', why: 'before restoring', at });
    const held = new Set(v.blocks.map((b) => b.id));
    for (const b of v.blocks) {
      if (!p.b[b.id]) p.b[b.id] = { id: b.id };
      for (const k of ['parent', 'pos', 'kind', 'text']) set(p, b.id, k, b[k], st);
      if (b.emb) set(p, b.id, 'emb', b.emb, st);
      if (b.pics) set(p, b.id, 'pics', b.pics, st);
      set(p, b.id, 'gone', false, st);
      set(p, b.id, 'drop', false, st);
    }
    for (const b of live(p)) if (!held.has(b.id)) set(p, b.id, 'gone', true, st);
    setField(p, 'title', v.title, st);
    return before;
  }

  // Notes brought in, brought up to date with the notes they came from (asked 22 November 2026: "an embedded note
  // doesn't refresh when you edit the note later"). `fresh(id)` gives the note as it is now, in an embed's shape, or
  // null when it is not to be had (removed, in a locked place, not read yet): then the embed stays as it was, so a
  // piece never loses what it quotes. What it shows of the note is written again, under one stamp, only where it
  // differs; versions keep what they held. Returns the ids of the pieces changed.
  function refreshNotes(state, fresh, st) {
    const out = [];
    for (const p of Object.values(state?.pieces || {})) {
      let changed = false;
      for (const b of Object.values(p.b)) {
        if (val(b.gone, false) || val(b.kind, 'p') !== 'e') continue;
        const e = val(b.emb, null);
        if (!e || e.kind !== 'note' || !e.id) continue;
        const now = fresh(e.id);
        if (!isObj(now)) continue;
        const next = cleanEmb({ ...now, kind: 'note', id: e.id });
        if (JSON.stringify(next) !== JSON.stringify(e)) { b.emb = reg(next, st); changed = true; }
      }
      if (changed) out.push(p.id);
    }
    return out;
  }
  // A picture's file given another path (the hub kept it under another name, or had the same bytes elsewhere): every
  // block that shows it follows. Returns the ids of the pieces changed.
  function repath(state, from, to, st) {
    const out = [];
    if (!okPath(to)) return out;
    for (const p of Object.values(state?.pieces || {})) {
      let changed = false;
      for (const b of Object.values(p.b)) {
        const pics = val(b.pics, []);
        if (!pics.some((x) => x.path === from)) continue;
        b.pics = reg(cleanPics(pics.map((x) => (x.path === from ? { ...x, path: to } : x))), st);
        changed = true;
      }
      if (changed) out.push(p.id);
    }
    return out;
  }
  // Every picture a copy shows or showed (its versions too): what the reader will hand the app, and nothing else.
  function picPaths(state) {
    const out = new Set();
    for (const p of Object.values(state?.pieces || {})) {
      for (const b of Object.values(p.b)) for (const x of val(b.pics, [])) out.add(x.path);
      for (const v of Object.values(p.vers)) for (const b of v.blocks) for (const x of b.pics || []) out.add(x.path);
    }
    return out;
  }

  // ---- as markdown --------------------------------------------------------------------------------------------------
  const quoteLines = (t, pad = '') => String(t).split('\n').map((l) => pad + (l ? '> ' + l : '>')).join('\n');
  // Where a link from Apps/Writings/<name>.md to a file of the workspace goes: counted from the published file's folder.
  const encPath = (path) => String(path).split('/').map(encodeURIComponent).join('/');
  const fromWritings = (path) => '../../' + encPath(path);
  // A picture, from the published file: one of Writings' own as "pictures/…", any other from the top of the workspace.
  const picRef = (path) => (path.startsWith('Apps/Writings/') ? encPath(path.slice('Apps/Writings/'.length)) : fromWritings(path)).replace(/\(/g, '%28').replace(/\)/g, '%29');
  // Pictures as markdown: one paragraph of them, so the hub draws more than one as a gallery.
  const picsMd = (pics, pad = '') => pad + (pics || []).map((x) => `![${(x.alt || '').replace(/[[\]\n]/g, ' ')}](${picRef(x.path)})`).join(' ');
  function embMd(e, pad = '') {
    if (!e) return '';
    const parts = [];
    // A quote keeps its lines (a PDF's, since 24 November 2026: js/lines.js): a paragraph apart by a blank line, a line of
    // its own (a bullet, a line of a form) by a hard break, so the published page reads as the page did.
    // One with its look (quoteMd: headings, bold, links, lists) is that markdown as it is, a line of its own by a hard break.
    if (e.quote && e.quoteMd) parts.push(e.quoteMd.trim().split(/\n{2,}/).map((x) => x.split('\n').map((l, i, all) => (i < all.length - 1 && !/^\s*(?:[-*+]|\d{1,9}[.)])\s/.test(all[i + 1]) ? l + '  ' : l)).join('\n')).join('\n\n'));
    else if (e.quote) parts.push('“' + e.quote.trim().split(/\n{2,}/).map((x) => x.split('\n').map((l) => l.trim()).join('  \n')).join('\n\n') + '”');
    if (e.text) parts.push(e.kind === 'application' ? '*' + e.text.trim().replace(/\*/g, '\\*') + '*' : e.text.trim());
    for (const r of e.replies || []) parts.push('↳ ' + r.text.trim());
    const name = [e.docTitle || (e.path || e.doc || '').split('/').pop(), e.where].filter(Boolean).join(' · ') || (e.kind === 'clip' ? 'a clip' : 'a note');
    const link = e.kind === 'note' && e.id ? `ann:${e.id}` : e.path ? fromWritings(e.path) : e.doc ? fromWritings(e.doc) : '';
    parts.push('— ' + (link ? `[${name.replace(/[[\]]/g, '')}](${link})` : name) + (e.stale === 'earlier' ? ' · from an earlier version of the requirements' : ''));
    return parts.map((x) => quoteLines(x, pad)).join('\n' + pad + '>\n');
  }
  // The blocks as markdown: a heading's level from the headings it is under (the piece's title is the one "#"), a bullet
  // indented by the bullets it is under, what is under a bullet one step in, a quote and what was brought in as quotes.
  function blocksMd(blocks) {
    const all = treeOf(blocks), byId = new Map(all.map((b) => [b.id, b]));
    const ups = (b) => { const out = []; for (let at = b.under, i = 0; at && i < 60; at = byId.get(at)?.under, i++) if (byId.has(at)) out.push(byId.get(at)); return out; };
    const out = [];
    let prev = null;
    for (const b of all) {
      const up = ups(b), heads = up.filter((x) => x.kind === 'h').length, inList = [];
      for (const x of up) { if (x.kind === 'li') inList.push(x); else break; }
      const pad = '  '.repeat(inList.length);
      let md;
      const text = b.text.replace(/\s+$/, '');
      if (b.kind === 'h') md = '#'.repeat(Math.min(6, 2 + heads)) + ' ' + text.replace(/\n+/g, ' ');
      else if (b.kind === 'li') md = pad + '- ' + text.split('\n').join('\n' + pad + '  ');
      else if (b.kind === 'q') md = quoteLines(text, pad);
      else if (b.kind === 'e') md = embMd(b.emb, pad);
      else if (b.kind === 'pic') md = (b.pics || []).length ? picsMd(b.pics, pad) : '';
      else md = text.split('\n').map((l) => pad + l).join('\n');
      if (!md.trim()) { prev = b; continue; }
      const tight = prev && prev.kind === 'li' && b.kind === 'li';
      out.push((out.length ? (tight ? '\n' : '\n\n') : '') + md);
      prev = b;
    }
    return out.join('') + (out.length ? '\n' : '');
  }
  const yamlText = (s) => JSON.stringify(String(s));
  // A piece as its published file: front matter (its title, its tags with "writings" first, so the hub lists it under
  // that tag; when it was published), its title as the one "#" heading, then the blocks.
  // `published`: the version kept when it was last published, not the draft as it is now ('' if never published).
  function toMarkdown(p, { front = true, published = false } = {}) {
    let blocks = live(p), t = title(p);
    if (published) {
      const v = Object.values(p.vers).filter((x) => x.why === 'published').sort((a, b) => b.at - a.at)[0];
      if (!v) return '';
      blocks = v.blocks;
      t = v.title || 'Untitled';
    }
    // "writings" first, so the hub lists every published piece under one tag (its page the list of articles, as a grid
    // or a table); a featured one under "writings:featured" too, the tag nested by the colon; then the piece's own.
    const tags = ['writings', ...(field(p, 'featured', false) ? ['writings:featured'] : []), ...field(p, 'tags', []).filter((x) => !/^writings(:featured)?$/i.test(x))];
    const head = front ? ['---', 'title: ' + yamlText(t), 'tags: [' + tags.map(yamlText).join(', ') + ']', ...(field(p, 'published', 0) ? ['published: ' + new Date(field(p, 'published', 0)).toISOString()] : []), ...(field(p, 'app', '') ? ['application: ' + yamlText(field(p, 'app', ''))] : []), 'from: "Writings, an app of the hub"', '---', ''].join('\n') : '';
    return head + '# ' + t.replace(/\n+/g, ' ') + '\n\n' + blocksMd(blocks);
  }
  const versionMd = (v) => '# ' + (v.title || 'Untitled').replace(/\n+/g, ' ') + '\n\n' + blocksMd(v.blocks);
  // A name for the published file, from the title, made once and kept (`slug`), and different from every other piece's.
  function slugFor(state, p) {
    const have = field(p, 'slug', '');
    if (have) return have;
    const base = (title(p).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'untitled');
    const taken = new Set(Object.values(state.pieces).filter((x) => x.id !== p.id).map((x) => field(x, 'slug', '')).filter(Boolean));
    let s = base;
    for (let n = 2; taken.has(s); n++) s = base + '-' + n;
    return s;
  }
  const words = (p) => live(p).reduce((n, b) => n + (b.kind === 'e' ? 0 : (b.text.match(/[\p{L}\p{N}’'-]+/gu) || []).length), 0);

  // ---- two versions compared ----------------------------------------------------------------------------------------
  // The longest run the two have in common, as pairs of places (a, b): LCS by the usual table, cut to its budget (a
  // piece of 4000 paragraphs against another is compared by paragraphs, never by every word of the whole).
  function lcs(a, b, eq = (x, y) => x === y) {
    const n = a.length, m = b.length;
    if (n * m > 4e6) {   // too large for the table: what is the same at the start and the end, the rest changed
      let s = 0; while (s < n && s < m && eq(a[s], b[s])) s++;
      let e = 0; while (e < n - s && e < m - s && eq(a[n - 1 - e], b[m - 1 - e])) e++;
      return [...Array(s).keys()].map((i) => [i, i]).concat([...Array(e).keys()].reverse().map((i) => [n - 1 - i, m - 1 - i]));
    }
    const t = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) t[i][j] = eq(a[i], b[j]) ? t[i + 1][j + 1] + 1 : Math.max(t[i + 1][j], t[i][j + 1]);
    const out = [];
    for (let i = 0, j = 0; i < n && j < m; ) { if (eq(a[i], b[j])) { out.push([i, j]); i++; j++; } else if (t[i + 1][j] >= t[i][j + 1]) i++; else j++; }
    return out;
  }
  // Words (and the spaces after them) of one paragraph against another: [{ op: 'same' | 'del' | 'add', t }].
  function wordDiff(x, y) {
    const a = x.match(/\S+\s*|\s+/g) || [], b = y.match(/\S+\s*|\s+/g) || [], same = lcs(a, b, (p, q) => p.trim() === q.trim());
    const out = [], push = (op, t) => { const last = out[out.length - 1]; if (last && last.op === op) last.t += t; else out.push({ op, t }); };
    let i = 0, j = 0;
    for (const [si, sj] of [...same, [a.length, b.length]]) {
      while (i < si) push('del', a[i++]);
      while (j < sj) push('add', b[j++]);
      if (si < a.length) { push('same', b[sj]); i++; j++; }
    }
    return out;
  }
  // Two markdown texts by paragraph: [{ op: 'same' | 'del' | 'add' | 'change', a, b, words }]. A paragraph taken out and
  // one put in at the same place are one changed paragraph, its words compared.
  function diff(x, y) {
    const split = (t) => String(t).replace(/\r/g, '').split(/\n{2,}/).map((s) => s.replace(/\s+$/, '')).filter((s) => s.trim());
    const a = split(x), b = split(y), same = lcs(a, b), out = [];
    let i = 0, j = 0;
    for (const [si, sj] of [...same, [a.length, b.length]]) {
      const dels = a.slice(i, si), adds = b.slice(j, sj);
      const k = Math.min(dels.length, adds.length);
      for (let n = 0; n < k; n++) out.push({ op: 'change', a: dels[n], b: adds[n], words: wordDiff(dels[n], adds[n]) });
      for (const d of dels.slice(k)) out.push({ op: 'del', a: d });
      for (const d of adds.slice(k)) out.push({ op: 'add', b: d });
      if (si < a.length) out.push({ op: 'same', a: a[si], b: b[sj] });
      i = si + 1; j = sj + 1;
    }
    return out;
  }

  // Applications that come by themselves (24 November 2026, asked: "I'd think it would be tied to the tag that job app
  // syncs with"). The job app's companion keeps one file in its folder of the workspace, Apps/JobAppApp/writings/
  // applications.json: `{ "format": "NOTEBOOK-APPLICATIONS/1", "tag": "#name", "applications": [ … ] }`, each
  // application the object a copied NOTEBOOK-PROMPTS/1 holds. The reader reads it when Writings opens; nothing is asked
  // of the Notebook. `applications` reads it (null when it is not one; an application whose prompts cannot be read is
  // left out), and `applyApplications` brings the pieces in step:
  // - an application with no piece gets one, its id made from the application's (so two devices that make it at the same
  //   moment make one piece, and one removed stays removed: its id is taken), named after it, under the tag, with every
  //   prompt and a paragraph under each for the answer, their ids made from the application and the field likewise;
  // - its piece is brought up to date as a paste would (refreshPrompts), and a prompt it never had is put at its end; one
  //   the person took out is not put back;
  // - a piece that only holds prompts pasted by hand is brought up to date too, and nothing is added to it.
  // Returns the ids of the pieces changed. Nothing a person wrote is removed, here as in a paste.
  const MOST_APPS = 300;
  const hashId = (s) => { let a = 0x811c9dc5, b = 0x1b873593; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 0x01000193); b = (Math.imul(b ^ c, 0x85ebca6b) + a) | 0; } return (a >>> 0).toString(36).padStart(7, '0') + (b >>> 0).toString(36).padStart(7, '0'); };
  function applications(text) {
    if (typeof text !== 'string' || text.length > 4000000) return null;
    try {
      const v = JSON.parse(text);
      if (!isObj(v) || v.format !== 'NOTEBOOK-APPLICATIONS/1' || !Array.isArray(v.applications)) return null;
      const list = [], seen = new Set();
      for (const a of v.applications.slice(0, MOST_APPS)) {
        if (!isObj(a) || typeof a.applicationId !== 'string' || seen.has(a.applicationId)) continue;
        const embs = applicationPrompts('NOTEBOOK-PROMPTS/1\n' + JSON.stringify({ applicationId: a.applicationId, title: a.title, applicationUrl: a.applicationUrl, roundupPath: a.roundupPath, prompts: a.prompts }));
        if (!embs.length) continue;
        seen.add(a.applicationId);
        list.push({ id: a.applicationId, title: str(a.title, MOST.title).trim(), embs });
      }
      return { tag: cleanTags([typeof v.tag === 'string' ? v.tag.replace(/^#/, '') : ''])[0] || '', list };
    } catch { return null; }
  }
  // Which applications become pieces is the person's (24 November 2026, asked: "All job applications synced to Writings
  // and made Writings pieces mistakenly … stop the apps from doing that"): `make` is a Set of the application ids to
  // make a piece for, or true for every one (what the setting "a piece for each new application" asks); without it no
  // piece is made, and those already made, or pasted by hand, are still brought up to date. `offered` lists the rest.
  function applyApplications(state, apps, st, { make = null } = {}) {
    const changed = [];
    if (!apps || !Array.isArray(apps.list)) return changed;
    const holds = (p, id) => Object.values(p.b).some((b) => !val(b.gone, false) && val(b.emb, null)?.kind === 'application' && val(b.emb, null).applicationId === id);
    for (const a of apps.list) {
      const pid = 'wa' + hashId(a.id), all = Object.values(state.pieces);
      const own = all.filter((p) => field(p, 'app', '') === a.id || p.id === pid).sort((x, y) => (x.id < y.id ? -1 : 1));
      if (own.length) {
        const p = own.find((x) => stateOf(x) !== 'gone');
        if (!p) continue;   // made once and removed: not made again
        const before = JSON.stringify(p), r = refreshPrompts(p, a.embs, st);
        for (const emb of r.fresh) {
          const id = 'ba' + hashId(a.id + '\n' + emb.field);
          if (p.b[id]) continue;   // it was here and was taken out
          const kids = kidsOf(p, '');
          add(p, { after: kids.length ? kids[kids.length - 1].id : null, kind: 'e', emb }, st, id);
          add(p, { after: id, kind: 'p', text: '' }, st, 'bp' + hashId(a.id + '\n' + emb.field));
        }
        if (JSON.stringify(p) !== before) changed.push(p.id);
        continue;
      }
      const byHand = all.filter((p) => stateOf(p) !== 'gone' && holds(p, a.id));
      if (byHand.length) {
        for (const p of byHand) { const before = JSON.stringify(p); refreshPrompts(p, a.embs, st); if (JSON.stringify(p) !== before) changed.push(p.id); }
        continue;
      }
      if (!(make === true || make?.has?.(a.id))) continue;
      if (Object.keys(state.pieces).length >= MOST.pieces) continue;
      const p = newPiece(state, a.title || 'An application', st, pid);
      setField(p, 'app', a.id, st);
      if (apps.tag) setField(p, 'tags', [apps.tag], st);
      let last = null;
      for (const emb of a.embs) {
        const id = 'ba' + hashId(a.id + '\n' + emb.field);
        add(p, { after: last, kind: 'e', emb }, st, id);
        last = add(p, { after: id, kind: 'p', text: '' }, st, 'bp' + hashId(a.id + '\n' + emb.field));
      }
      changed.push(p.id);
    }
    return changed;
  }
  // The applications of the file that have no piece and could have one: never made (a piece made and taken out stays
  // taken out, and is not offered again), and not pasted by hand into a piece. Each { id, title, prompts }.
  function offered(state, apps) {
    if (!apps || !Array.isArray(apps.list)) return [];
    const all = Object.values(state.pieces);
    const had = new Set(all.map((p) => field(p, 'app', '')).filter(Boolean)), ids = new Set(Object.keys(state.pieces));
    const pasted = new Set();
    for (const p of all) if (stateOf(p) !== 'gone') for (const b of Object.values(p.b)) { const e = val(b.emb, null); if (!val(b.gone, false) && e?.kind === 'application') pasted.add(e.applicationId); }
    return apps.list.filter((a) => !had.has(a.id) && !ids.has('wa' + hashId(a.id)) && !pasted.has(a.id)).map((a) => ({ id: a.id, title: a.title || 'An application', prompts: a.embs.length }));
  }
  // The pieces made for applications by themselves (applyApplications), not taken out: for taking them out together.
  const fromApplications = (state) => Object.values(state.pieces).filter((p) => stateOf(p) !== 'gone' && (field(p, 'app', '') || /^wa[0-9a-z]{14}$/.test(p.id))).map((p) => p.id);

  return { KINDS, MOST, applicationPrompts, promptsMeant, refreshPrompts, applications, applyApplications, offered, fromApplications, unmark, leave, room, between, merge, clean, parse, latest, field, title, stateOf, live, tree, treeOf, kidsOf, newPiece, setField, set, add, move, remove, keep, restore, refreshNotes, repath, picPaths, toMarkdown, versionMd, blocksMd, slugFor, words, diff, wordDiff, newId };
})();
/* weave:end */

export default Weave;
export const { KINDS, MOST, applicationPrompts, promptsMeant, refreshPrompts, applications, applyApplications, offered, fromApplications, unmark, leave, room, between, merge, clean, parse, latest, field, title, stateOf, live, tree, treeOf, kidsOf, newPiece, setField, set, add, move, remove, keep, restore, refreshNotes, repath, picPaths, toMarkdown, versionMd, blocksMd, slugFor, words, diff, wordDiff, newId } = Weave;

// `node hub/js/weave.js --into <page>`: the part between the marks, written into the page between the same marks.
if (typeof process !== 'undefined' && process.argv?.[1]?.endsWith('weave.js') && process.argv[2] === '--into') {
  const fs = await import('node:fs'), url = await import('node:url');
  const me = fs.readFileSync(url.fileURLToPath(import.meta.url), 'utf8'), page = process.argv[3];
  const part = (t) => { const a = t.indexOf('/* weave:begin */'), b = t.indexOf('/* weave:end */'); if (a < 0 || b < a) throw new Error('no weave marks in ' + page); return [a, b + '/* weave:end */'.length]; };
  const [a, b] = part(me), text = fs.readFileSync(page, 'utf8'), [c, d] = part(text);
  fs.writeFileSync(page, text.slice(0, c) + me.slice(a, b) + text.slice(d));
  console.log('weave: written into ' + page);
}
