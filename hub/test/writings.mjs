// Writings' merge, markdown and comparison (hub/js/weave.js), and that the app's copy of it is the module's own.
// `npm run test:writings`.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import W from '../js/weave.js';

let n = 0;
const ok = (name, fn) => { fn(); n++; console.log('ok', name); };
let clock = 0;
const st = (dev = 'aa') => String(1763700000000 + ++clock).padStart(16, '0') + '-0000-' + dev;
const fresh = () => ({ app: 'writings', v: 1, pieces: {} });
const same = (a, b) => assert.equal(JSON.stringify(W.clean(a)), JSON.stringify(W.clean(b)));
const md = (p) => W.toMarkdown(p, { front: false });

ok('places sort between', () => {
  let keys = [W.between(null, null)];
  for (let i = 0; i < 300; i++) keys.splice(1, 0, W.between(keys[0], keys[1] || null));   // always just after the first
  for (let i = 0; i < 300; i++) keys.push(W.between(keys[keys.length - 1], null));
  for (let i = 0; i < 300; i++) keys.unshift(W.between(null, keys[0]));
  const sorted = [...keys].sort();
  assert.deepEqual(keys, sorted);
  assert.equal(new Set(keys).size, keys.length);
  assert.ok(keys.every((k) => !k.endsWith('0')));
});

ok('a piece reads as markdown, headings by depth, bullets nested', () => {
  const s = fresh(), p = W.newPiece(s, 'On proofs', st());
  const h = W.add(p, { kind: 'h', text: 'Why' }, st());
  const t = W.add(p, { parent: h, kind: 'p', text: 'Because **it** matters.' }, st());
  const sub = W.add(p, { parent: h, after: t, kind: 'h', text: 'Smaller' }, st());
  const li = W.add(p, { parent: sub, kind: 'li', text: 'one' }, st());
  W.add(p, { parent: li, kind: 'li', text: 'one.a' }, st());
  W.add(p, { parent: sub, after: li, kind: 'li', text: 'two' }, st());
  W.add(p, { parent: sub, kind: 'e', emb: { kind: 'note', id: 'n1', quote: 'a passage', text: 'my note', docTitle: 'Functions', where: '4.1', replies: [{ text: 'and later' }] } }, st());
  assert.equal(md(p), '# On proofs\n\n## Why\n\nBecause **it** matters.\n\n### Smaller\n\n> “a passage”\n>\n> my note\n>\n> ↳ and later\n>\n> — [Functions · 4.1](ann:n1)\n\n- one\n  - one.a\n- two\n');
  const full = W.toMarkdown(p);
  assert.match(full, /^---\ntitle: "On proofs"\ntags: \["writings"\]\n/);
});

ok('a PDF highlight brought in with its look (quoteMd) is published as that markdown, its own lines kept', () => {
  const a = fresh(), p = W.newPiece(a, 'Looks', st(), 'wl');
  W.add(p, { kind: 'e', emb: { kind: 'note', id: 'n2', quote: 'Title Full Name: x help', quoteMd: '# Title\n\n**Full Name:** x\n*help*\n\n- a\n- b', docTitle: 'Form' } }, st());
  assert.equal(md(p), '# Looks\n\n> # Title\n>\n> **Full Name:** x  \n> *help*\n>\n> - a\n> - b\n>\n> — [Form](ann:n2)\n');
  W.add(p, { kind: 'e', emb: { kind: 'note', id: 'n3', quote: '', quoteMd: '**no words**', docTitle: 'Form' } }, st());
  assert.ok(!JSON.stringify(a).includes('no words'), 'a look with no quote beside it is not kept');
});

ok('the same edits in either order are the same piece; merging twice changes nothing', () => {
  const a = fresh(), p = W.newPiece(a, 'Draft', st(), 'w1');
  const b1 = W.add(p, { text: 'first' }, st(), 'b1');
  W.add(p, { after: b1, text: 'second' }, st(), 'b2');
  const b = structuredClone(a);
  // Apart: one device writes the first paragraph and adds one; the other writes the second and the title.
  W.set(a.pieces.w1, 'b1', 'text', 'first, on the phone', st('ph'));
  W.add(a.pieces.w1, { after: 'b2', text: 'third, phone' }, st('ph'), 'b3');
  W.set(b.pieces.w1, 'b2', 'text', 'second, on the laptop', st('lp'));
  W.setField(b.pieces.w1, 'title', 'Draft, retitled', st('lp'));
  const ab = W.merge(a, b), ba = W.merge(b, a);
  same(ab, ba);
  same(W.merge(ab, ab), ab);
  same(W.merge(W.merge(a, b), b), ab);
  assert.equal(md(ab.pieces.w1), '# Draft, retitled\n\nfirst, on the phone\n\nsecond, on the laptop\n\nthird, phone\n');
});

ok('the same paragraph written on both is the later write; a move and a write both stand', () => {
  const a = fresh(), p = W.newPiece(a, 'x', st(), 'w1');
  W.add(p, { text: 'one' }, st(), 'b1'); W.add(p, { after: 'b1', text: 'two' }, st(), 'b2');
  const b = structuredClone(a);
  W.set(a.pieces.w1, 'b1', 'text', 'one (earlier)', st('ph'));
  W.set(b.pieces.w1, 'b1', 'text', 'one (later)', st('lp'));
  W.move(a.pieces.w1, 'b1', '', 'b2', st('ph'));   // moved after two, on the phone
  const m = W.merge(a, b);
  assert.equal(md(m.pieces.w1), '# x\n\ntwo\n\none (later)\n');
});

ok('taken out on one, written under on the other: nothing is lost from sight', () => {
  const a = fresh(), p = W.newPiece(a, 'x', st(), 'w1');
  W.add(p, { kind: 'h', text: 'Part' }, st(), 'h1');
  const b = structuredClone(a);
  W.remove(a.pieces.w1, 'h1', st('ph'));
  W.add(b.pieces.w1, { parent: 'h1', text: 'written under it meanwhile' }, st('lp'), 'c1');
  assert.equal(md(W.merge(a, b).pieces.w1), '# x\n\nwritten under it meanwhile\n');
});

ok('a loop of parents made apart is drawn at the top', () => {
  const a = fresh(), p = W.newPiece(a, 'x', st(), 'w1');
  W.add(p, { text: 'A' }, st(), 'A'); W.add(p, { after: 'A', text: 'B' }, st(), 'B');
  const b = structuredClone(a);
  W.move(a.pieces.w1, 'A', 'B', null, st('ph'));
  W.move(b.pieces.w1, 'B', 'A', null, st('lp'));
  const t = W.tree(W.merge(a, b).pieces.w1);
  assert.equal(t.length, 2);
  assert.ok(t.every((x) => x.depth === 0));
});

ok('a block is never moved under itself', () => {
  const s = fresh(), p = W.newPiece(s, 'x', st());
  const a = W.add(p, { text: 'a' }, st()), c = W.add(p, { parent: a, text: 'c' }, st());
  W.move(p, a, c, null, st());
  assert.equal(W.tree(p).find((x) => x.id === a).depth, 0);
});

ok('versions: kept, restored, and a restore undone', () => {
  const s = fresh(), p = W.newPiece(s, 'Essay', st());
  const b1 = W.add(p, { text: 'The first try.' }, st());
  const v1 = W.keep(p, { name: 'first', at: 1 });
  W.set(p, b1, 'text', 'The second try, longer.', st());
  W.add(p, { after: b1, text: 'Another paragraph.' }, st());
  const before = W.restore(p, v1.id, st(), 2);
  assert.equal(md(p), '# Essay\n\nThe first try.\n');
  W.restore(p, before.id, st(), 3);
  assert.equal(md(p), '# Essay\n\nThe second try, longer.\n\nAnother paragraph.\n');
  assert.equal(Object.keys(p.vers).length, 3);
});

ok('comparing two versions: paragraphs, then words', () => {
  const d = W.diff('# T\n\nOne two three.\n\nGone.\n\nSame.', '# T\n\nOne 2 three four.\n\nSame.\n\nNew.');
  assert.deepEqual(d.map((x) => x.op), ['same', 'change', 'del', 'same', 'add']);
  const words = d[1].words.map((w) => w.op + ':' + w.t).join('|');
  assert.ok(words.includes('del:two') && words.includes('add:2'), words);
});

ok('a copy from anywhere is cleaned: what is not a copy is left out', () => {
  const bad = { pieces: { 'w 1': {}, w2: { id: 'w2', f: { title: ['ok', 'bad stamp'], state: ['published', st()] }, b: { b1: { text: [{ x: 1 }, st()], kind: ['script', st()] } } } } };
  const c = W.clean(bad);
  assert.deepEqual(Object.keys(c.pieces), ['w2']);
  assert.equal(c.pieces.w2.f.title, undefined);
  assert.equal(W.field(c.pieces.w2, 'state'), 'published');
  assert.equal(c.pieces.w2.b.b1.text[0], '');
  assert.equal(c.pieces.w2.b.b1.kind[0], 'p');
  assert.deepEqual(W.parse('not json'), { app: 'writings', v: 1, pieces: {} });
});

ok('the published page is the version kept when it was published, not the draft since', () => {
  const s = fresh(), p = W.newPiece(s, 'Out', st());
  const b = W.add(p, { text: 'As published.' }, st());
  assert.equal(W.toMarkdown(p, { published: true }), '');
  W.setField(p, 'tags', ['essays', 'Writings'], st());
  W.keep(p, { why: 'published', at: 5 });
  W.set(p, b, 'text', 'Edited after.', st());
  const page = W.toMarkdown(p, { published: true });
  assert.match(page, /tags: \["writings", "essays"\]/);
  assert.match(page, /# Out\n\nAs published\.\n$/);
  W.setField(p, 'featured', true, st());
  assert.match(W.toMarkdown(p, { published: true }), /tags: \["writings", "writings:featured", "essays"\]/);   // a featured piece under the nested tag too
});

ok('names for the published files differ, and are kept once made', () => {
  const s = fresh(), a = W.newPiece(s, 'Café notes!', st()), b = W.newPiece(s, 'Cafe notes', st());
  W.setField(a, 'slug', W.slugFor(s, a), st());
  assert.equal(W.field(a, 'slug'), 'cafe-notes');
  assert.equal(W.slugFor(s, b), 'cafe-notes-2');
  W.setField(a, 'title', 'Renamed', st());
  assert.equal(W.slugFor(s, a), 'cafe-notes');
});

ok('the newest stamp is found, so a device writes after it', () => {
  const s = fresh(), p = W.newPiece(s, 'x', st());
  const top = st('zz');
  W.add(p, { text: 'y' }, top);
  assert.equal(W.latest(s), top);
});

ok('pictures: one a picture, more a gallery; kept by path, described, and nothing that climbs out', () => {
  const s = fresh(), p = W.newPiece(s, 'Trip', st());
  const one = W.add(p, { kind: 'pic', pics: [{ path: 'Apps/Writings/pictures/w1/a (1).jpg', alt: 'The harbour', w: 1600, h: 1200 }] }, st());
  W.add(p, { after: one, kind: 'pic', pics: [{ path: 'Apps/Writings/pictures/w1/b.jpg' }, { path: 'inbox/my photo.png', alt: 'Me [there]' }, { path: '../etc/passwd' }, { path: '/abs.png' }, { path: 'a/./b.png' }] }, st());
  assert.equal(md(p), '# Trip\n\n![The harbour](pictures/w1/a%20%281%29.jpg)\n\n![](pictures/w1/b.jpg) ![Me  there ](../../inbox/my%20photo.png)\n');
  assert.deepEqual(W.live(p).find((b) => b.id === one).pics, [{ path: 'Apps/Writings/pictures/w1/a (1).jpg', alt: 'The harbour', w: 1600, h: 1200 }]);
  const v = W.keep(p, { name: 'with pictures' });
  W.set(p, one, 'pics', [], st());
  assert.ok(!md(p).includes('harbour'));
  W.restore(p, v.id, st());
  assert.ok(md(p).includes('![The harbour]'), 'a version keeps its pictures');
  assert.deepEqual([...W.picPaths(s)].sort(), ['Apps/Writings/pictures/w1/a (1).jpg', 'Apps/Writings/pictures/w1/b.jpg', 'inbox/my photo.png']);
  // Kept by the hub under another path: every block that shows it follows, and a copy from elsewhere merges.
  const other = W.clean(JSON.parse(JSON.stringify(s)));
  assert.deepEqual(W.repath(s, 'Apps/Writings/pictures/w1/b.jpg', 'Apps/Writings/pictures/w1/b 2.jpg', st()), [p.id]);
  assert.ok(md(s.pieces[p.id]).includes('pictures/w1/b%202.jpg'));
  same(W.merge(s, other), W.merge(other, s));
  assert.ok(md(W.merge(other, s).pieces[p.id]).includes('b%202.jpg'));
  assert.deepEqual(W.repath(s, 'x.png', '../out.png', st()), []);
});

ok('notes brought in are brought up to date with their notes, and kept as they were when the note is not to be had', () => {
  const s = fresh(), p = W.newPiece(s, 'Essay', st());
  const emb = { kind: 'note', id: 'n1', quote: 'a line', text: 'first thought', doc: 'a.md', docTitle: 'A' };
  const b = W.add(p, { kind: 'e', emb }, st());
  W.add(p, { kind: 'e', emb: { kind: 'clip', path: 'Focus Aid clips/x.md', text: 'clip' } }, st());
  const now = { n1: { ...emb, text: 'second thought', replies: [{ text: 'and a reply', ts: '2026-11-22T01:00:00Z' }] } };
  assert.deepEqual(W.refreshNotes(s, (id) => now[id] || null, st()), [p.id]);
  assert.ok(md(p).includes('second thought') && md(p).includes('↳ and a reply'));
  assert.deepEqual(W.refreshNotes(s, (id) => now[id] || null, st()), [], 'the same again changes nothing');
  assert.deepEqual(W.refreshNotes(s, () => null, st()), [], 'a note removed or locked: the embed stays');
  assert.ok(md(p).includes('second thought'));
  // Two devices refreshing the same note come to the same piece.
  const a = W.clean(JSON.parse(JSON.stringify(s))), c = W.clean(JSON.parse(JSON.stringify(s)));
  now.n1 = { ...now.n1, text: 'third' };
  W.refreshNotes(a, (id) => now[id] || null, st('aa'));
  W.refreshNotes(c, (id) => now[id] || null, st('bb'));
  assert.equal(md(W.merge(a, c).pieces[p.id]), md(W.merge(c, a).pieces[p.id]));
  assert.ok(md(W.merge(a, c).pieces[p.id]).includes('third'));
  // A block taken out is left alone.
  W.remove(p, b, st());
  now.n1 = { ...now.n1, text: 'fourth' };
  assert.deepEqual(W.refreshNotes(s, (id) => now[id] || null, st()), []);
});

ok("the app's copy is this module's", () => {
  const me = fs.readFileSync(new URL('../js/weave.js', import.meta.url), 'utf8');
  const app = fs.readFileSync(new URL('../apps/writings.html', import.meta.url), 'utf8');
  const part = (t) => t.slice(t.indexOf('/* weave:begin */'), t.indexOf('/* weave:end */'));
  assert.ok(part(app).length > 1000, 'the app has no weave marks');
  assert.equal(part(app), part(me), 'run: node hub/js/weave.js --into hub/apps/writings.html');
});

ok('application prompt embeds keep their field identity, survive merge and export in italics', () => {
  const applicationUrl = 'https://notebook.example/?application=grant-1';
  const payload = 'NOTEBOOK-PROMPTS/1\n' + JSON.stringify({ applicationId: 'grant-1', title: 'Fellowship', applicationUrl, prompts: [{ field: 'details', label: 'Requirements', text: 'Describe your research.' }] });
  const [emb] = W.applicationPrompts(payload);
  assert.equal(emb.kind, 'application'); assert.equal(emb.applicationId, 'grant-1'); assert.equal(emb.field, 'details');
  const state = fresh(), piece = W.newPiece(state, 'Statement', st());
  W.add(piece, { kind: 'e', emb }, st());
  const merged = W.merge(state, state);
  assert.equal(W.tree(merged.pieces[piece.id])[0].emb.applicationId, 'grant-1');
  assert.equal(W.tree(merged.pieces[piece.id])[0].emb.applicationUrl, applicationUrl);
  assert.equal(W.applicationPrompts(payload.replace(applicationUrl, applicationUrl + '&extra=discarded'))[0].applicationUrl, applicationUrl);
  for (const invalid of ['javascript:alert(1)', 'https://name@notebook.example/?application=grant-1', 'https://notebook.example/?application=other']) {
    assert.equal(W.applicationPrompts(payload.replace(applicationUrl, invalid))[0].applicationUrl, undefined);
  }
  assert.ok(md(piece).includes('*Describe your research.*'));
  assert.deepEqual(W.applicationPrompts('ordinary prose'), []);
  assert.deepEqual(W.applicationPrompts('NOTEBOOK-PROMPTS/1\n{}'), []);
  assert.deepEqual(W.applicationPrompts(payload.replace('grant-1', '')), []);
  assert.deepEqual(W.applicationPrompts(payload.replace('Describe your research.', 'x'.repeat(4001))), []);
});

ok('a reader from before application prompts cannot cut one down for the others', () => {
  const payload = 'NOTEBOOK-PROMPTS/1\n' + JSON.stringify({ applicationId: 'grant-1', title: 'Fellowship', prompts: [{ field: 'details', label: 'Requirements', text: 'Describe your research.' }] });
  const state = fresh(), piece = W.newPiece(state, 'Statement', st());
  const b = W.add(piece, { kind: 'e', emb: W.applicationPrompts(payload)[0] }, st());
  // What the older reader made of it: a plain note under the same stamp, sent back to the hub.
  const old = structuredClone(state), reg = old.pieces[piece.id].b[b.id || b].emb;
  reg[0] = { kind: 'note', docTitle: reg[0].docTitle, where: reg[0].where, text: reg[0].text };
  for (const m of [W.merge(state, old), W.merge(old, state)]) {
    const e = W.tree(m.pieces[piece.id])[0].emb;
    assert.equal(e.kind, 'application'); assert.equal(e.applicationId, 'grant-1'); assert.equal(e.field, 'details');
  }
});

ok('prompts pasted again are brought up to date where they are, not put in twice', () => {
  const pay = (text, more = []) => 'NOTEBOOK-PROMPTS/1\n' + JSON.stringify({ applicationId: 'grant-1', title: 'Fellowship', prompts: [{ field: 'details', label: 'Requirements', text }, ...more] });
  const state = fresh(), piece = W.newPiece(state, 'Statement', st());
  const b = W.add(piece, { kind: 'e', emb: W.applicationPrompts(pay('Describe your research.'))[0] }, st());
  const id = b.id || b;
  let r = W.refreshPrompts(piece, W.applicationPrompts(pay('Describe your research.')), st());
  assert.deepEqual([r.fresh.length, r.changed.length, r.same], [0, 0, 1]);
  r = W.refreshPrompts(piece, W.applicationPrompts(pay('Describe your research in 500 words.', [{ field: 'budget', label: 'Budget', text: 'Attach a budget.' }, { field: 'budget', label: 'Budget', text: 'Attach a budget.' }])), st());
  assert.deepEqual(r.changed, [id]); assert.equal(r.fresh.length, 1); assert.equal(r.fresh[0].field, 'budget');
  assert.equal(W.tree(piece)[0].emb.text, 'Describe your research in 500 words.');
  W.remove(piece, id, st());
  assert.equal(W.refreshPrompts(piece, W.applicationPrompts(pay('x')), st()).fresh.length, 1, 'one taken out comes in anew');
});

ok('prompts from the Notebook as it writes them: a Windows clipboard, a link kept, a name with a colon, one not readable', () => {
  // As frontend/src/pwa/ApplicationPrompts.tsx of the job app builds it (read 23 November 2026): the label in the text too.
  const url = 'https://learner-servr.local:8787/?application=6f1c2d3e-0000-4000-8000-000000000001';
  const body = (over = {}) => JSON.stringify({ applicationId: '6f1c2d3e-0000-4000-8000-000000000001', title: 'Fellowship', applicationUrl: url, roundupPath: 'Funding/Talk: part 1.md', prompts: [{ field: 'details', label: 'Application requirements', text: 'Application requirements: Describe your research.' }, { field: 'deadline', label: 'Deadline', text: 'Deadline: 2026-12-01' }], ...over });
  const lf = W.applicationPrompts('NOTEBOOK-PROMPTS/1\n' + body());
  assert.equal(lf.length, 2); assert.equal(lf[0].applicationUrl, url);
  assert.equal(lf[0].roundupPath, 'Funding/Talk: part 1.md', 'a colon in a file\u2019s name is not a drive letter');
  assert.equal(W.applicationPrompts('NOTEBOOK-PROMPTS/1\n' + body({ roundupPath: 'C:/Users/x/r.md' }))[0].roundupPath, undefined);
  assert.equal(W.applicationPrompts('NOTEBOOK-PROMPTS/1\n' + body({ roundupPath: '../r.md' }))[0].roundupPath, undefined);
  assert.equal(W.applicationPrompts('NOTEBOOK-PROMPTS/1\r\n' + body()).length, 2, 'CR LF after the first line');
  assert.equal(W.applicationPrompts('  \nNOTEBOOK-PROMPTS/1\n' + body() + '\n').length, 2, 'space around it');
  // Copied again where there is no way back (the Notebook opened from a file): what the piece has is kept.
  const state = fresh(), piece = W.newPiece(state, 'Statement', st());
  for (const emb of lf) W.add(piece, { kind: 'e', emb }, st());
  const bare = W.applicationPrompts('NOTEBOOK-PROMPTS/1\n' + body({ applicationUrl: undefined, roundupPath: undefined }));
  assert.equal(bare[0].applicationUrl, undefined);
  let r = W.refreshPrompts(piece, bare, st());
  assert.deepEqual([r.fresh.length, r.changed.length, r.same], [0, 0, 2], 'nothing to change, and nothing taken away');
  assert.equal(W.tree(piece)[0].emb.applicationUrl, url); assert.equal(W.tree(piece)[0].emb.roundupPath, 'Funding/Talk: part 1.md');
  bare[0].text = 'Application requirements: Describe your research in 500 words.';
  r = W.refreshPrompts(piece, bare, st());
  assert.equal(r.changed.length, 1);
  const now = W.tree(piece).map((b) => b.emb).find((e) => e.field === 'details');
  assert.equal(now.text, bare[0].text); assert.equal(now.applicationUrl, url); assert.equal(now.roundupPath, 'Funding/Talk: part 1.md');
  // Meant as prompts and not readable: known as such, so it is said and not pasted as JSON.
  const long = 'NOTEBOOK-PROMPTS/1\n' + body({ prompts: [{ field: 'details', label: 'L', text: 'x'.repeat(4001) }] });
  assert.deepEqual(W.applicationPrompts(long), []); assert.equal(W.promptsMeant(long), true);
  assert.equal(W.promptsMeant('NOTEBOOK-PROMPTS/2\r\n{}'), true); assert.equal(W.promptsMeant('Notes on NOTEBOOK-PROMPTS/1'), false); assert.equal(W.promptsMeant('ordinary prose'), false);
});

// Requirements that got shorter (23 November 2026, asked: "Fix the old parts lingering"): the Notebook sends long
// requirements as "details", "details-2", … and a paste with "details" in it is the whole of them as they are now.
const reqs = (parts, more = [], id = 'grant-1') => W.applicationPrompts('NOTEBOOK-PROMPTS/1\n' + JSON.stringify({ applicationId: id, title: 'Fellowship',
  prompts: [...parts.map((text, i) => ({ field: i ? `details-${i + 1}` : 'details', label: i ? `Requirements (${i + 1} of ${parts.length})` : 'Requirements', text })), ...more] }));
// A piece as the page makes it from a paste: each prompt with an empty paragraph under it.
function pasted(embs) {
  const state = fresh(), piece = W.newPiece(state, 'Statement', st()), ids = [];
  let after = null;
  for (const emb of embs) { const e = W.add(piece, { after, kind: 'e', emb }, st()); const a = W.add(piece, { after: e, kind: 'p', text: '' }, st()); ids.push({ e, a }); after = a; }
  return { state, piece, ids };
}
const fields = (p) => W.tree(p).filter((b) => b.kind === 'e' && b.emb.kind === 'application').map((b) => b.emb.field + (b.emb.stale ? ':' + b.emb.stale : ''));
const texts = (p) => W.tree(p).filter((b) => b.kind !== 'e').map((b) => b.text);

ok('requirements pasted again shorter: a part nothing was written under goes, with its empty paragraph', () => {
  const { piece, ids } = pasted(reqs(['One.', 'Two.', 'Three.']));
  W.set(piece, ids[0].a, 'text', 'My first answer.', st());
  const r = W.refreshPrompts(piece, reqs(['One.', 'Two.']), st());
  assert.deepEqual(r.out, [ids[2].e]); assert.deepEqual(r.hidden, [ids[2].e, ids[2].a]); assert.deepEqual(r.kept, []); assert.deepEqual(r.fresh, []);
  assert.equal(r.changed.length, 1, 'the second is now "2 of 2"'); assert.equal(r.same, 1); assert.deepEqual(r.marked, []);
  assert.deepEqual(fields(piece), ['details', 'details-2']);
  assert.deepEqual(texts(piece), ['My first answer.', '']);
  assert.ok(!md(piece).includes('Three.'));
  // Pasted once more: nothing left to do, and the part taken out is not counted again.
  const again = W.refreshPrompts(piece, reqs(['One.', 'Two.']), st());
  assert.deepEqual([again.out.length, again.kept.length, again.changed.length, again.same], [0, 0, 0, 2]);
  // Down to one part: the second goes too. No paragraph under a part (taken out by hand): the part alone goes.
  const two = pasted(reqs(['One.', 'Two.', 'Three.']));
  W.remove(two.piece, two.ids[1].a, st()); W.remove(two.piece, two.ids[2].a, st());
  const r2 = W.refreshPrompts(two.piece, reqs(['One.']), st());
  assert.equal(r2.out.length, 2); assert.deepEqual(fields(two.piece), ['details']);
});

ok('a part with an answer under it is never taken out: it stays, marked as of an earlier version', () => {
  const { piece, ids } = pasted(reqs(['One.', 'Two.', 'Three.']));
  W.set(piece, ids[2].a, 'text', 'What I wrote for the third.', st());
  const r = W.refreshPrompts(piece, reqs(['One.', 'Two.']), st());
  assert.deepEqual(r.out, []); assert.deepEqual(r.hidden, []); assert.deepEqual(r.kept, [ids[2].e]); assert.deepEqual(r.drawn.includes(ids[2].e), true);
  assert.deepEqual(fields(piece), ['details', 'details-2', 'details-3:earlier']);
  assert.ok(texts(piece).includes('What I wrote for the third.'));
  assert.match(md(piece), /from an earlier version of the requirements/);
  // Pasted again: still kept and said so, written no second time.
  const before = JSON.stringify(piece.b[ids[2].e]);
  const again = W.refreshPrompts(piece, reqs(['One.', 'Two.']), st());
  assert.deepEqual(again.kept, [ids[2].e]); assert.deepEqual(again.drawn, []); assert.equal(JSON.stringify(piece.b[ids[2].e]), before);
  // The answer need not be in the paragraph the paste made: a second paragraph, a bullet under it, a note brought in.
  for (const put of [(p, x) => W.add(p, { after: x.a, kind: 'p', text: 'Further down.' }, st()), (p, x) => W.add(p, { parent: x.a, kind: 'li', text: 'A point.' }, st()), (p, x) => W.add(p, { after: x.a, kind: 'e', emb: { kind: 'note', id: 'n1', text: 'A note.' } }, st())]) {
    const t = pasted(reqs(['One.', 'Two.']));
    put(t.piece, t.ids[1]);
    const rr = W.refreshPrompts(t.piece, reqs(['One.']), st());
    assert.deepEqual([rr.out.length, rr.kept.length], [0, 1]); assert.deepEqual(fields(t.piece), ['details', 'details-2:earlier']);
  }
  // What is under a heading after the last part is not its answer.
  const h = pasted(reqs(['One.', 'Two.']));
  const head = W.add(h.piece, { after: h.ids[1].a, kind: 'h', text: 'Cover letter' }, st());
  W.add(h.piece, { after: head, kind: 'p', text: 'Dear committee.' }, st());
  assert.equal(W.refreshPrompts(h.piece, reqs(['One.']), st()).out.length, 1);
  assert.deepEqual(texts(h.piece), ['', 'Cover letter', 'Dear committee.']);
  // Taken out by hand (the page's "Take this prompt out"): the prompt alone, the answer stays.
  W.set(piece, ids[2].e, 'gone', true, st());
  assert.deepEqual(fields(piece), ['details', 'details-2']); assert.ok(texts(piece).includes('What I wrote for the third.'));
  // The answer cleared since, then pasted again: now it goes.
  const c = pasted(reqs(['One.', 'Two.']));
  W.set(c.piece, c.ids[1].a, 'text', 'Draft.', st());
  W.refreshPrompts(c.piece, reqs(['One.']), st());
  W.set(c.piece, c.ids[1].a, 'text', '', st());
  assert.equal(W.refreshPrompts(c.piece, reqs(['One.']), st()).out.length, 1); assert.deepEqual(fields(c.piece), ['details']);
});

ok('a kept part whose words changed under an answer is marked until dismissed; without an answer it is only updated', () => {
  const { piece, ids } = pasted(reqs(['One.', 'Two.']));
  W.set(piece, ids[1].a, 'text', 'My answer to two.', st());
  let r = W.refreshPrompts(piece, reqs(['One, reworded.', 'Two, reworded.']), st());
  assert.deepEqual(r.changed.sort(), [ids[0].e, ids[1].e].sort()); assert.deepEqual(r.marked, [ids[1].e]);
  assert.deepEqual(fields(piece), ['details', 'details-2:changed']);
  assert.equal(W.tree(piece).find((b) => b.id === ids[1].e).emb.text, 'Two, reworded.', 'the words are the new ones');
  assert.ok(texts(piece).includes('My answer to two.'));
  // Pasted again the same: the mark stays (it was not dismissed) and nothing is written.
  r = W.refreshPrompts(piece, reqs(['One, reworded.', 'Two, reworded.']), st());
  assert.deepEqual([r.changed.length, r.same, r.marked.length], [0, 2, 0]); assert.deepEqual(fields(piece), ['details', 'details-2:changed']);
  // Dismissed: gone for good, until the words change again.
  assert.equal(W.unmark(piece, ids[1].e, st()), true); assert.equal(W.unmark(piece, ids[1].e, st()), false);
  assert.deepEqual(fields(piece), ['details', 'details-2']);
  r = W.refreshPrompts(piece, reqs(['One, reworded.', 'Two, reworded.']), st());
  assert.equal(r.same, 2); assert.deepEqual(fields(piece), ['details', 'details-2']);
  r = W.refreshPrompts(piece, reqs(['One, reworded.', 'Two, a third way.']), st());
  assert.deepEqual(r.marked, [ids[1].e]);
  // A part of an earlier version that is asked again: with its old words no mark at all, with others "changed".
  const back = pasted(reqs(['One.', 'Two.']));
  W.set(back.piece, back.ids[1].a, 'text', 'Kept.', st());
  W.refreshPrompts(back.piece, reqs(['One.']), st());
  assert.deepEqual(fields(back.piece), ['details', 'details-2:earlier']);
  r = W.refreshPrompts(back.piece, reqs(['One.', 'Two.']), st());
  assert.deepEqual(r.fresh, []); assert.deepEqual(fields(back.piece), ['details', 'details-2']);
});

ok('a paste without the requirements, or of another application, takes out and marks nothing', () => {
  const { piece } = pasted([...reqs(['One.', 'Two.', 'Three.']), ...reqs(['Other one.', 'Other two.'], [], 'grant-2')]);
  const before = JSON.stringify(piece);
  const other = [{ field: 'deadline', label: 'Deadline', text: '1 December' }];
  let r = W.refreshPrompts(piece, reqs([], other), st());
  assert.deepEqual([r.out.length, r.kept.length, r.marked.length, r.hidden.length, r.fresh.length], [0, 0, 0, 0, 1]); assert.equal(JSON.stringify(piece), before);
  // A later part alone (never what the Notebook sends, but it is not "details"): nothing either.
  r = W.refreshPrompts(piece, reqs(['x', 'Two.', 'y']).slice(1, 2), st());
  assert.equal(r.out.length, 0); assert.equal(JSON.stringify(piece), before);
  // The first application's requirements shorter: the second application's parts are not touched.
  r = W.refreshPrompts(piece, reqs(['One.']), st());
  assert.equal(r.out.length, 2);
  assert.deepEqual(W.tree(piece).filter((b) => b.kind === 'e').map((b) => b.emb.applicationId + ' ' + b.emb.field), ['grant-1 details', 'grant-2 details', 'grant-2 details-2']);
  // Other fields of the application stay whatever the paste holds: only parts of the requirements are ever stale.
  const f = pasted(reqs(['One.', 'Two.'], other));
  r = W.refreshPrompts(f.piece, reqs(['One.']), st());
  assert.deepEqual(fields(f.piece), ['details', 'deadline']);
});

ok('a part taken out on one device and answered on another at the same time: the answer stands, with its prompt, in any order', () => {
  const { state, piece, ids } = pasted(reqs(['One.', 'Two.', 'Three.']));
  const a = structuredClone(state), b = structuredClone(state), pa = a.pieces[piece.id], pb = b.pieces[piece.id];
  // Device A pastes the shorter requirements; device B, not having heard, answers the third part. Either may be later.
  for (const order of ['answer first', 'paste first']) {
    const x = structuredClone(a), y = structuredClone(b), px = x.pieces[piece.id], py = y.pieces[piece.id];
    if (order === 'answer first') W.set(py, ids[2].a, 'text', 'Written on the other device.', st('bb'));
    const r = W.refreshPrompts(px, reqs(['One.', 'Two.']), st('aa'));
    if (order === 'paste first') W.set(py, ids[2].a, 'text', 'Written on the other device.', st('bb'));
    assert.deepEqual(r.out, [ids[2].e]); assert.deepEqual(fields(px), ['details', 'details-2']);
    const m1 = W.merge(x, y), m2 = W.merge(y, x), m3 = W.merge(W.merge(x, y), W.merge(y, x)), m4 = W.merge(m1, x);
    same(m1, m2); same(m1, m3); same(m1, m4);
    const p = m1.pieces[piece.id];
    assert.ok(texts(p).includes('Written on the other device.'), order + ': the answer is kept');
    assert.deepEqual(fields(p), ['details', 'details-2', 'details-3:earlier'], order + ': under its prompt, marked');
    assert.equal(W.tree(p).findIndex((t) => t.id === ids[2].a), W.tree(p).findIndex((t) => t.id === ids[2].e) + 1);
    // Through the file and back (what the hub keeps): the same.
    same(W.parse(JSON.stringify(m1)), m1); assert.deepEqual(fields(W.parse(JSON.stringify(m1)).pieces[piece.id]), ['details', 'details-2', 'details-3:earlier']);
    // And pasted there again: kept because answered.
    assert.deepEqual(W.refreshPrompts(p, reqs(['One.', 'Two.']), st('aa')).kept, [ids[2].e]);
  }
  // Both devices paste the shorter requirements while apart: taken out once, the same in any order.
  W.refreshPrompts(pa, reqs(['One.', 'Two.']), st('aa')); W.refreshPrompts(pb, reqs(['One.', 'Two.']), st('bb'));
  same(W.merge(a, b), W.merge(b, a)); assert.deepEqual(fields(W.merge(a, b).pieces[piece.id]), ['details', 'details-2']);
  // One device takes the part out, the other marks it (it has an answer the first has not seen): the answer stands.
  const c = structuredClone(state), d = structuredClone(state), pc = c.pieces[piece.id], pd = d.pieces[piece.id];
  W.set(pd, ids[2].a, 'text', 'Seen only here.', st('bb'));
  W.refreshPrompts(pd, reqs(['One.', 'Two.']), st('bb')); W.refreshPrompts(pc, reqs(['One.', 'Two.']), st('aa'));
  same(W.merge(c, d), W.merge(d, c));
  assert.deepEqual(fields(W.merge(c, d).pieces[piece.id]), ['details', 'details-2', 'details-3:earlier']); assert.ok(texts(W.merge(c, d).pieces[piece.id]).includes('Seen only here.'));
  // An answer typed on one device in a part whose words changed on the other: the answer and the new words both stand
  // (no mark: neither device saw both; the next paste marks it only if the words change again).
  const e = structuredClone(state), f = structuredClone(state);
  W.set(f.pieces[piece.id], ids[1].a, 'text', 'Typed apart.', st('bb'));
  W.refreshPrompts(e.pieces[piece.id], reqs(['One.', 'Two, reworded.', 'Three.']), st('aa'));
  same(W.merge(e, f), W.merge(f, e)); assert.ok(texts(W.merge(e, f).pieces[piece.id]).includes('Typed apart.'));
});

ok('taking a part out: undone on the page it stands again; a version from before brings it back; an older reader reads it harmlessly', () => {
  const { state, piece, ids } = pasted(reqs(['One.', 'Two.']));
  const v = W.keep(piece, { name: 'before' });
  W.refreshPrompts(piece, reqs(['One.']), st());
  assert.deepEqual(fields(piece), ['details']);
  // The page's undo puts the two blocks back and commits: `drop` written false, as the page's commit does.
  const undone = structuredClone(piece);
  W.set(undone, ids[1].e, 'drop', false, st()); W.set(undone, ids[1].a, 'drop', false, st());
  assert.deepEqual(fields(undone), ['details', 'details-2:earlier']); assert.equal(W.tree(undone).length, 4);
  // A block that never had the register is not given one by a commit.
  const plain = structuredClone(piece); W.set(plain, ids[0].a, 'drop', false, st()); assert.equal(plain.b[ids[0].a].drop, undefined);
  W.restore(piece, v.id, st());
  assert.equal(W.tree(piece).length, 4); assert.equal(W.tree(piece)[2].emb.field, 'details-2');
  // A reader from before this (it keeps only the registers it knows, and reads the mark off the prompt under the same
  // stamp): the part and its paragraph are simply there again for it, and what it sends back cuts nothing down here.
  const now = pasted(reqs(['One.', 'Two.']));
  W.set(now.piece, now.ids[1].a, 'text', 'Answered.', st());
  W.refreshPrompts(now.piece, reqs(['One.']), st());
  const old = structuredClone(now.state), po = old.pieces[now.piece.id];
  for (const b of Object.values(po.b)) { delete b.drop; if (b.emb?.[0]?.stale) delete b.emb[0].stale; }
  for (const m of [W.merge(now.state, old), W.merge(old, now.state)]) assert.deepEqual(fields(m.pieces[now.piece.id]), ['details', 'details-2:earlier']);
  // A register of nonsense is as if never written.
  const odd = W.parse(JSON.stringify({ pieces: { [now.piece.id]: { ...now.piece, b: { ...now.piece.b, [now.ids[0].a]: { ...now.piece.b[now.ids[0].a], drop: [{ no: 1 }, st()] } } } } }));
  assert.equal(odd.pieces[now.piece.id].b[now.ids[0].a].drop[0], false);
  const emb = W.clean({ pieces: { x: { id: 'x', b: { y: { id: 'y', kind: ['e', st()], emb: [{ kind: 'note', text: 'n', stale: 'earlier' }, st()] }, z: { id: 'z', kind: ['e', st()], emb: [{ ...reqs(['One.'])[0], stale: 'anything' }, st()] } } } } });
  assert.equal(emb.pieces.x.b.y.emb[0].stale, undefined, 'only a prompt carries it'); assert.equal(emb.pieces.x.b.z.emb[0].stale, undefined, 'and only the two words');
});

// Found reading the above against two devices (23 November 2026, REVIEW.md 179): the removal done again
// by redo, an answer anywhere under the part, the requirements grown back, an older reader's file, a paste of one
// field, the person's own words after the last part.
ok('a removal undone and done again is still by `drop`: an answer typed on another device meanwhile stands with its prompt', () => {
  const { state, piece, ids } = pasted(reqs(['One.', 'Two.', 'Three.']));
  const a = structuredClone(state), b = structuredClone(state), pa = a.pieces[piece.id], pb = b.pieces[piece.id];
  W.refreshPrompts(pa, reqs(['One.']), st('aa'));
  // Undo: the page has the blocks again and its commit writes `drop` false for them.
  for (const x of [ids[1], ids[2]]) { W.set(pa, x.e, 'drop', false, st('aa')); W.set(pa, x.a, 'drop', false, st('aa')); }
  assert.deepEqual(fields(pa), ['details', 'details-2:earlier', 'details-3:earlier']);
  // Redo: they are off the page again, and the commit hands what left to `leave`.
  W.leave(pa, [ids[1].e, ids[1].a, ids[2].e, ids[2].a], st('aa'));
  assert.deepEqual(fields(pa), ['details']);
  for (const x of [ids[1], ids[2]]) for (const id of [x.e, x.a]) { assert.equal(pa.b[id].gone, undefined, 'never by `gone`'); assert.equal(pa.b[id].drop[0], true); }
  W.set(pb, ids[1].a, 'text', 'Typed on the other device.', st('bb'));
  const m1 = W.merge(a, b), m2 = W.merge(b, a); same(m1, m2);
  assert.deepEqual(fields(m1.pieces[piece.id]), ['details', 'details-2:earlier']); assert.ok(texts(m1.pieces[piece.id]).includes('Typed on the other device.'));
  // What a person takes off the page by hand is taken out as ever: a paragraph, an answered part with its answer, an
  // earlier part alone (its paragraph stays, and words typed there later do not bring the prompt back).
  const h = pasted(reqs(['One.', 'Two.']));
  W.set(h.piece, h.ids[1].a, 'text', 'Answered.', st()); W.refreshPrompts(h.piece, reqs(['One.']), st());
  const both = structuredClone(h.piece); W.leave(both, [h.ids[1].e, h.ids[1].a, h.ids[0].a], st());
  for (const id of [h.ids[1].e, h.ids[1].a, h.ids[0].a]) assert.equal(both.b[id].gone[0], true);
  const alone = structuredClone(h.piece); W.set(alone, h.ids[1].a, 'text', '', st()); W.leave(alone, [h.ids[1].e], st());
  assert.equal(alone.b[h.ids[1].e].gone[0], true); W.set(alone, h.ids[1].a, 'text', 'Later.', st()); assert.deepEqual(fields(alone), ['details']);
  W.leave(alone, ['nothing-there'], st());
});

ok('an answer typed anywhere under a part taken out elsewhere brings the prompt back over it: a second paragraph, a bullet, under the prompt, a new paragraph', () => {
  for (const how of ['second paragraph', 'bullet', 'under the prompt', 'new paragraph', 'no paragraph between two parts']) {
    const { state, piece, ids } = pasted(reqs(['One.', 'Two.', 'Three.']));
    if (how === 'second paragraph') W.add(piece, { after: ids[1].a, kind: 'p', text: '' }, st(), 'second');
    if (how === 'bullet') W.set(piece, ids[1].a, 'kind', 'li', st());
    if (how === 'no paragraph between two parts') W.set(piece, ids[1].a, 'gone', true, st());
    const a = structuredClone(state), b = structuredClone(state), pa = a.pieces[piece.id], pb = b.pieces[piece.id];
    const r = W.refreshPrompts(pa, reqs(['One.']), st('aa'));
    assert.equal(r.out.length, 2, how); assert.deepEqual(fields(pa), ['details'], how);
    assert.ok(Object.values(pa.b).every((x) => !x.gone || x.id === ids[1].a), how + ': nothing is taken out by `gone`');
    if (how === 'second paragraph') W.set(pb, 'second', 'text', 'The answer.', st('bb'));
    if (how === 'bullet') W.set(pb, ids[1].a, 'text', 'The answer.', st('bb'));
    if (how === 'under the prompt') W.add(pb, { parent: ids[1].e, kind: 'p', text: 'The answer.' }, st('bb'));
    if (how === 'new paragraph' || how === 'no paragraph between two parts') W.add(pb, { after: ids[1].e, kind: 'p', text: 'The answer.' }, st('bb'));
    const m1 = W.merge(a, b), m2 = W.merge(b, a), p = m1.pieces[piece.id]; same(m1, m2);
    assert.deepEqual(fields(p), ['details', 'details-2:earlier'], how);
    const t = W.tree(p), at = t.findIndex((x) => x.id === ids[1].e);
    assert.equal(t[at + 1].text, 'The answer.', how + ': right under its prompt, the empty blocks beside it out of sight');
    assert.equal(t.filter((x) => x.kind !== 'e' && !x.text).length, 1, how + ': only the first part’s own paragraph is empty');
  }
});

ok('requirements that grow back: the part taken out is the same block brought back where it was, never a second one', () => {
  const { state, piece, ids } = pasted(reqs(['One.', 'Two.', 'Three.']));
  const apart = structuredClone(state);
  W.refreshPrompts(piece, reqs(['One.']), st('aa'));
  const stored = Object.keys(piece.b).length;
  const r = W.refreshPrompts(piece, reqs(['One.', 'Two, longer now.', 'Three.']), st('aa'));
  assert.equal(r.fresh.length, 0); assert.deepEqual(r.back, [ids[1].e, ids[1].a, ids[2].e, ids[2].a]);
  assert.deepEqual(W.tree(piece).map((b) => b.id), ids.flatMap((x) => [x.e, x.a]), 'in their old places');
  assert.deepEqual(fields(piece), ['details', 'details-2', 'details-3']); assert.equal(W.tree(piece)[2].emb.text, 'Two, longer now.');
  assert.equal(Object.keys(piece.b).length, stored, 'nothing added');
  // An answer typed on another device under the old part while all this went on is under the one prompt.
  W.set(apart.pieces[piece.id], ids[2].a, 'text', 'Typed apart.', st('bb'));
  const m1 = W.merge(state, apart), m2 = W.merge(apart, state), p = m1.pieces[piece.id]; same(m1, m2);
  assert.deepEqual(fields(p), ['details', 'details-2', 'details-3']); assert.equal(W.tree(p)[5].text, 'Typed apart.');
  // Short, long, short, long: the piece holds what it held.
  for (let i = 0; i < 3; i++) { W.refreshPrompts(piece, reqs(['One.']), st('aa')); W.refreshPrompts(piece, reqs(['One.', 'Two.', 'Three.']), st('aa')); }
  assert.equal(Object.keys(piece.b).length, stored); assert.deepEqual(fields(piece), ['details', 'details-2', 'details-3']);
  // A part that comes back with no paragraph to answer in is given one.
  const g = pasted(reqs(['One.', 'Two.']));
  W.set(g.piece, g.ids[1].a, 'gone', true, st()); W.refreshPrompts(g.piece, reqs(['One.']), st());
  const rb = W.refreshPrompts(g.piece, reqs(['One.', 'Two.']), st());
  assert.equal(rb.back.length, 2); assert.deepEqual(W.tree(g.piece).map((b) => b.kind), ['e', 'p', 'e', 'p']);
});

ok('what is written after a block in sight is never under a part out of sight; own words after the last part count as its answer', () => {
  // The last part taken out, then a closing paragraph written at the end of the piece (as `add` and the page's commit
  // place it: `room`): the part does not come back for it.
  const { piece, ids } = pasted(reqs(['One.', 'Two.']));
  W.refreshPrompts(piece, reqs(['One.']), st());
  W.add(piece, { after: ids[0].a, kind: 'p', text: 'A closing paragraph.' }, st());
  assert.deepEqual(fields(piece), ['details']); assert.deepEqual(texts(piece), ['', 'A closing paragraph.']);
  assert.ok(W.room(piece, '', piece.b[ids[0].a].pos[0], null) < piece.b[ids[1].e].pos[0]);
  assert.ok(W.room(piece, '', null, null) < piece.b[ids[1].e].pos[0]);
  // And it comes back where it was, over its own paragraph, when the requirements grow again.
  W.refreshPrompts(piece, reqs(['One.', 'Two.']), st());
  assert.deepEqual(W.tree(piece).map((b) => (b.kind === 'e' ? b.emb.field : b.text)), ['details', '', 'A closing paragraph.', 'details-2', '']);
  // Words of the person's own that were there after the last part, with no heading between, count as written under
  // it (decided: it errs to keeping, and says "earlier"); under a heading they do not.
  const own = pasted(reqs(['One.', 'Two.']));
  W.add(own.piece, { after: own.ids[1].a, kind: 'p', text: 'My own closing.' }, st());
  assert.equal(W.refreshPrompts(own.piece, reqs(['One.']), st()).kept.length, 1);
  const headed = pasted(reqs(['One.', 'Two.']));
  const hd = W.add(headed.piece, { after: headed.ids[1].a, kind: 'h', text: 'Closing' }, st()); W.add(headed.piece, { after: hd, kind: 'p', text: 'My own closing.' }, st());
  assert.equal(W.refreshPrompts(headed.piece, reqs(['One.']), st()).out.length, 1);
});

ok('a paste of one field with new words over an answer marks it changed, requirements or not; it marks nothing as earlier', () => {
  const org = (text) => [{ field: 'organization', label: 'Organization', text }];
  const { piece, ids } = pasted(reqs(['One.', 'Two.'], org('Fund')));
  W.set(piece, ids[2].a, 'text', 'About them.', st());
  const r = W.refreshPrompts(piece, reqs([], org('The Fund, Inc.')), st());
  assert.deepEqual([r.marked.length, r.out.length, r.kept.length, r.hidden.length], [1, 0, 0, 0]);
  assert.deepEqual(fields(piece), ['details', 'details-2', 'organization:changed']);
});

ok('an older reader’s file: the marks are not in it, and a device that holds them has more than the file, so it sends them again', () => {
  const now = pasted(reqs(['One.', 'Two.', 'Three.']));
  W.set(now.piece, now.ids[2].a, 'text', 'Answered.', st());
  W.refreshPrompts(now.piece, reqs(['One.']), st());
  // The file as a reader from before 23 November writes it: no `drop`, no `stale`.
  const file = structuredClone(now.state);
  for (const b of Object.values(file.pieces[now.piece.id].b)) { delete b.drop; if (b.emb?.[0]?.stale) delete b.emb[0].stale; }
  // A device that reads only that file shows the parts again, unmarked (known: said in REVIEW.md), with nothing lost.
  assert.deepEqual(fields(W.parse(JSON.stringify(file)).pieces[now.piece.id]), ['details', 'details-2', 'details-3']);
  // The device that pasted (or any that had its copy) brings the two together to what it had, which is not the file:
  // that difference is what makes the reader send it (wrLoad's `more`, wrSendOnce's merge).
  const merged = W.merge(now.state, W.parse(JSON.stringify(file)));
  same(merged, now.state); same(merged, W.merge(W.parse(JSON.stringify(file)), now.state));
  assert.notEqual(JSON.stringify(merged), JSON.stringify(W.parse(JSON.stringify(file))));
  assert.deepEqual(fields(merged.pieces[now.piece.id]), ['details', 'details-3:earlier']);
});

// Applications that come by themselves (24 November 2026): the file the job app's companion keeps, read into pieces.
{
  const st = (k) => String(1764000000000 + k).padStart(16, '0') + '-0000-apps';
  const fileOf = (apps, tag = '#funding') => JSON.stringify({ format: 'NOTEBOOK-APPLICATIONS/1', tag, applications: apps });
  const app = (id, prompts, more = {}) => ({ applicationId: id, title: 'Role ' + id, applicationUrl: 'https://learner-servr.local:8787/?application=' + encodeURIComponent(id), prompts, ...more });
  const two = [{ field: 'details', label: 'Application requirements', text: 'Describe your research.' }, { field: 'deadline', label: 'Deadline', text: '1 December' }];
  const ALL = { make: true };   // every application a piece, as the setting asks; without it none is made (below)
  const embsOf = (p) => W.tree(p).filter((b) => b.emb?.kind === 'application').map((b) => b.emb.field);
  ok('applications: the file is read, and what is not one is nothing', () => {
    for (const bad of ['', 'x', '[]', '{}', JSON.stringify({ format: 'NOTEBOOK-APPLICATIONS/2', applications: [] }), 'x'.repeat(4000001)]) assert.equal(W.applications(bad), null);
    const apps = W.applications(fileOf([app('a', two), app('a', two), app('', two), app('big', [{ field: 'details', label: 'L', text: 'x'.repeat(4001) }]), { title: 'no id', prompts: two }]));
    assert.deepEqual([apps.tag, apps.list.map((x) => x.id)], ['funding', ['a']]);
  });
  ok('applications: each gets one piece, under the tag, a paragraph under each prompt; read again nothing changes; two devices make one', () => {
    const apps = W.applications(fileOf([app('a', two), app('b', two)]));
    const one = W.clean(null), other = W.clean(null);
    const made = W.applyApplications(one, apps, st(1), ALL);
    assert.equal(made.length, 2);
    const p = Object.values(one.pieces).find((x) => W.field(x, 'app', '') === 'a');
    assert.deepEqual([W.title(p), W.field(p, 'tags', []), embsOf(p), W.tree(p).map((b) => b.kind)], ['Role a', ['funding'], ['details', 'deadline'], ['e', 'p', 'e', 'p']]);
    assert.deepEqual(W.applyApplications(one, apps, st(2), ALL), []);
    W.applyApplications(other, apps, st(3), ALL);
    same(W.merge(one, other), W.merge(other, one));
    assert.equal(Object.keys(W.merge(one, other).pieces).length, 2);
    assert.deepEqual(embsOf(W.merge(one, other).pieces[p.id]), ['details', 'deadline']);
    same(W.clean(JSON.parse(JSON.stringify(one))), one);
    assert.match(W.toMarkdown(p), /tags: \["writings", "funding"\]\napplication: "a"\n/);
  });
  ok('applications: a new field comes at the end, one taken out is not put back, a piece removed is not made again', () => {
    const s = W.clean(null);
    W.applyApplications(s, W.applications(fileOf([app('a', two)])), st(1), ALL);
    const p = Object.values(s.pieces)[0];
    const deadline = W.tree(p).find((b) => b.emb?.field === 'deadline');
    W.set(p, deadline.id, 'gone', true, st(2));
    const more = W.applications(fileOf([app('a', [...two, { field: 'organization', label: 'Organization', text: 'University' }])]));
    assert.deepEqual(W.applyApplications(s, more, st(3), ALL), [p.id]);
    assert.deepEqual(embsOf(p), ['details', 'organization']);
    assert.deepEqual(W.applyApplications(s, more, st(4), ALL), []);
    W.setField(p, 'state', 'gone', st(5));
    assert.deepEqual(W.applyApplications(s, more, st(6), ALL), []);
    assert.equal(Object.keys(s.pieces).length, 1);
  });
  ok('applications: a piece with prompts pasted by hand is brought up to date, nothing added, and no second piece made', () => {
    const s = W.clean(null), p = W.newPiece(s, 'My own', st(1));
    const [emb] = W.applicationPrompts('NOTEBOOK-PROMPTS/1\n' + JSON.stringify(app('a', [two[0]])));
    const e = W.add(p, { kind: 'e', emb }, st(2));
    W.add(p, { after: e, kind: 'p', text: 'My answer.' }, st(2));
    const changedWords = [{ ...two[0], text: 'Describe your research and its use.' }, two[1]];
    assert.deepEqual(W.applyApplications(s, W.applications(fileOf([app('a', changedWords)])), st(3), ALL), [p.id]);
    assert.equal(Object.keys(s.pieces).length, 1);
    assert.deepEqual(embsOf(p), ['details']);
    assert.ok(W.tree(p).some((b) => b.text === 'My answer.'));
    assert.equal(W.tree(p).find((b) => b.emb).emb.text, 'Describe your research and its use.');
  });
  ok('applications: a reader from before them drops the piece’s `app`, and the piece is still the application’s', () => {
    const s = W.clean(null), apps = W.applications(fileOf([app('a', two)]));
    W.applyApplications(s, apps, st(1), ALL);
    const p = Object.values(s.pieces)[0];
    delete p.f.app;
    assert.deepEqual(W.applyApplications(s, apps, st(2), ALL), []);
    assert.equal(Object.keys(s.pieces).length, 1);
  });
  ok('applications: none is made unless asked; those made or pasted still brought up to date; the rest offered, one at a time', () => {
    const s = W.clean(null), apps = W.applications(fileOf([app('a', two), app('b', two), app('c', two)]));
    assert.deepEqual(W.applyApplications(s, apps, st(1)), []);
    assert.equal(Object.keys(s.pieces).length, 0);
    assert.deepEqual(W.offered(s, apps).map((x) => [x.id, x.title, x.prompts]), [['a', 'Role a', 2], ['b', 'Role b', 2], ['c', 'Role c', 2]]);
    assert.equal(W.applyApplications(s, apps, st(2), { make: new Set(['b']) }).length, 1);
    assert.deepEqual(W.offered(s, apps).map((x) => x.id), ['a', 'c']);
    const p = Object.values(s.pieces)[0], mine = W.newPiece(s, 'Mine', st(3));
    W.add(mine, { kind: 'e', emb: W.applicationPrompts('NOTEBOOK-PROMPTS/1\n' + JSON.stringify(app('c', [two[0]])))[0] }, st(3));
    assert.deepEqual(W.offered(s, apps).map((x) => x.id), ['a']);
    const more = W.applications(fileOf([app('a', two), app('b', [...two, { field: 'organization', label: 'Organization', text: 'U' }]), app('c', two)]));
    assert.deepEqual(W.applyApplications(s, more, st(4)), [p.id]);   // the piece pasted by hand had nothing new: nothing added to it
    assert.deepEqual(embsOf(p), ['details', 'deadline', 'organization']);
    assert.deepEqual(W.fromApplications(s), [p.id]);
    W.setField(p, 'state', 'gone', st(5));
    assert.deepEqual([W.fromApplications(s), W.offered(s, more).map((x) => x.id)], [[], ['a']]);   // taken out: not offered again
  });
  ok('applications: those made by themselves found to take out together, by their mark or their id', () => {
    const s = W.clean(null), apps = W.applications(fileOf([app('a', two), app('b', two)]));
    W.applyApplications(s, apps, st(1), ALL);
    W.newPiece(s, 'Mine', st(2));
    const ids = W.fromApplications(s);
    assert.equal(ids.length, 2);
    for (const id of ids) delete s.pieces[id].f.app;   // a reader from before them
    assert.equal(W.fromApplications(s).length, 2);
  });
}

ok('documents linked to a piece: paths of the workspace, each once, kept in order and merged as any field', () => {
  const s = fresh(), p = W.newPiece(s, 'Linked', st());
  W.setField(p, 'refs', [{ path: 'papers/a.pdf', title: 'A paper' }, { path: 'papers/a.pdf' }, { path: '../out.md' }, { path: '/abs' }, { path: 'c\\d' }, { path: 'notes/b.md', title: '  ' }, 'x'], st());
  assert.deepEqual(W.field(p, 'refs', []), [{ path: 'papers/a.pdf', title: 'A paper' }, { path: 'notes/b.md' }]);
  const other = W.clean(JSON.parse(JSON.stringify(s)));
  W.setField(other.pieces[p.id], 'refs', [{ path: 'notes/b.md' }], st('bb'));
  assert.deepEqual(W.field(W.merge(s, other).pieces[p.id], 'refs', []), [{ path: 'notes/b.md' }]);
  same(W.merge(s, other), W.merge(other, s));
  W.setField(p, 'refs', Array.from({ length: 60 }, (_, i) => ({ path: 'f/' + i + '.md' })), st());
  assert.equal(W.field(p, 'refs', []).length, 40);
});

ok('a quote with its lines is published with them: paragraphs apart, a line of its own by a hard break', () => {
  const s = fresh(), p = W.newPiece(s, 'Quoted', st());
  W.add(p, { kind: 'e', emb: { kind: 'note', id: 'n1', quote: 'Please list:\n• One\n• Two\n\nAfter.', doc: 'a.pdf' } }, st());
  assert.match(md(p), /> “Please list:  \n> • One  \n> • Two\n>\n> After\.”/);
});

console.log(`writings: ${n} checks passed`);
