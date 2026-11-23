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

console.log(`writings: ${n} checks passed`);
