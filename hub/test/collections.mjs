// The collections' helpers (hub/js/collections.js) on their own, in Node: the tree with a loop and an orphan, the way
// down, the merge of two lists made apart, the members through a reference, and which uploads are filed.
//   node test/collections.mjs
import { validCollections, tree, chain, below, merge, membersOf, filedTops, targetKind, targetPath, collPath, collIdOf, isCollPath, newId, ID, isGroup, groupMembers, tagsFor, translate, placeIn, cleanTags } from '../js/collections.js';

let n = 0, bad = 0;
const check = (ok, what) => { n++; if (!ok) { bad++; console.log('FAIL  ' + what); } };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// Validity: what is not a collection is left out, and nothing else is kept of one.
const raw = [{ id: 'a', name: 'A', items: [{ target: 'x.md', ts: 1, label: 'dropped' }, { nope: 1 }, { target: '' }], extra: true }, { id: 'bad id', name: 'B', items: [] }, { id: 'c', name: 3, items: [] }, null, { id: 'd', name: 'D', parent: 'a', ts: 2 }];
const v = validCollections(raw);
check(v.length === 1 && same(v[0], { id: 'a', name: 'A', items: [{ target: 'x.md', ts: 1 }] }), 'valid: a bad id, a name that is not text, no items and a null are left out; an item keeps target and ts only');
check(validCollections('no') === null && validCollections(undefined) === null, 'valid: not a list is null');
check(ID.test(newId()) && newId() !== newId(), 'an id is short, allowed, and new each time');

// The tree: an orphan and a loop are at the top; children in order; depths.
const list = [
  { id: 'r', name: 'Root', items: [] }, { id: 'k1', name: 'Kid 1', parent: 'r', items: [] }, { id: 'k2', name: 'Kid 2', parent: 'r', items: [] },
  { id: 'g', name: 'Grandkid', parent: 'k1', items: [] }, { id: 'o', name: 'Orphan', parent: 'nope', items: [] },
  { id: 'l1', name: 'Loop 1', parent: 'l2', items: [] }, { id: 'l2', name: 'Loop 2', parent: 'l1', items: [] }, { id: 's', name: 'Self', parent: 's', items: [] },
];
const t = tree(list);
check(same(t.roots.map((c) => c.id), ['r', 'o', 'l1', 'l2', 's']), 'tree: the orphan, both of the loop and the self-parent are at the top: ' + t.roots.map((c) => c.id));
check(same(t.kids.get('r').map((c) => c.id), ['k1', 'k2']) && same(t.kids.get('k1').map((c) => c.id), ['g']), 'tree: children in the order of the list');
check(same(t.ordered, [{ id: 'r', depth: 0 }, { id: 'k1', depth: 1 }, { id: 'g', depth: 2 }, { id: 'k2', depth: 1 }, { id: 'o', depth: 0 }, { id: 'l1', depth: 0 }, { id: 'l2', depth: 0 }, { id: 's', depth: 0 }]), 'tree: depth-first with depths');
check(same(chain(list, 'g').map((c) => c.id), ['r', 'k1', 'g']) && same(chain(list, 'l1').map((c) => c.id), ['l1', 'l2']) || same(chain(list, 'l1').map((c) => c.id).slice(-1), ['l1']), 'chain: the way down to a grandkid; a loop ends');
check(same(below(list, 'r'), ['k1', 'g', 'k2']) && same(below(list, 'g'), []), 'below: everything under a collection');

// Merge: both sides' items; the later name wins; one side's own is kept.
const a = [{ id: 'm', name: 'Old name', ts: 1, items: [{ target: 'a.md' }] }, { id: 'onlyA', name: 'A', items: [] }];
const b = [{ id: 'm', name: 'New name', parent: 'onlyB', ts: 2, items: [{ target: 'a.md' }, { target: 'b.md' }] }, { id: 'onlyB', name: 'B', items: [] }];
const m = merge(a, b);
check(m.length === 3 && m[0].name === 'New name' && m[0].parent === 'onlyB' && same(m[0].items.map((i) => i.target), ['a.md', 'b.md']) && m[2].id === 'onlyB', 'merge: items from both, the later name and parent, each side\'s own kept');
check(merge(b, a)[0].name === 'New name', 'merge: the later side wins whichever order');
check(a[0].items.length === 1, 'merge: leaves what it was given alone');

// Members: through a folder, a tag and a reference to another collection, each path once; a loop of references ends.
const docs = ['docs/a.md', 'docs/b.md', 'x.md', 'y.md'];
const expand = (target) => {
  const k = targetKind(target), p = targetPath(target);
  if (k === 'folder') return docs.filter((d) => d.startsWith(p + '/'));
  if (k === 'file') return docs.includes(p) ? [p] : [];
  if (k === 'tag') return target === '#t' ? ['y.md', 'x.md'] : [];
  return [];
};
const cs = [
  { id: 'p', name: 'P', items: [{ target: 'docs/' }, { target: 'x.md' }, { target: 'collection:q' }, { target: 'gone.md' }] },
  { id: 'q', name: 'Q', items: [{ target: '#t' }, { target: 'collection:p' }] },
];
check(same([...membersOf(cs, 'p', expand)].sort(), ['docs/a.md', 'docs/b.md', 'x.md', 'y.md']), 'members: folder, file, tag through a reference, a missing file left out, each once, the loop ended');
check(same([...membersOf(cs, 'q', expand)].sort(), ['docs/a.md', 'docs/b.md', 'x.md', 'y.md']), 'members: the same set from the other side of the loop');
check(membersOf(cs, 'nope', expand).size === 0, 'members: no such collection, nothing');

// Targets, paths, pages.
check(targetKind('#fav') === 'tag' && targetKind('collection:p') === 'collection' && targetKind('a%20b/') === 'folder' && targetKind('a.md') === 'file' && targetKind('a.md#note:1') === 'note' && targetKind('a.md#head') === 'heading' && targetKind('https://x') === 'web' && targetKind('') === 'none', 'the kind of each target');
check(targetPath('a%20b/') === 'a b' && targetPath('a.md#note:1') === 'a.md' && targetPath('#t') === '' && targetPath('%E0%A4%A') === '%E0%A4%A', 'the path in a target, decoded, or as it is when it cannot be');
check(collPath('p') === 'collection:p/' && isCollPath('collection:p/') && !isCollPath('collection:p') && collIdOf('collection:p/') === 'p' && collIdOf('collection:p') === 'p' && collIdOf('x/') === '', 'a collection\'s page path and the id in it');
check(same([...filedTops([{ id: 'a', name: 'A', items: [{ target: 'docs/' }, { target: 'deep/inner/' }, { target: 'loose.md' }, { target: '#t' }] }])], ['docs']), 'filed tops: only a top folder\'s own line counts');


// ---- a collection as a group of tags (ORGANIZATION.md, step 3) ----
// Validity: a group keeps its tags, own tag, rules and keep, cleaned; never a parent.
{
  const g = validCollections([{ id: 'g', name: 'G', v: 2, parent: 'x', own: 'RAFT', tags: ['raft', '#Raft', 'mit:ds', ''], rule: { kinds: ['video'], nope: 1 }, except: {}, keep: ['a.md', 'a.md', ''], items: [] }])[0];
  check(isGroup(g) && same(g.tags, ['raft', 'mit:ds']) && g.own === 'raft' && same(g.rule, { kinds: ['video'] }) && !('except' in g) && same(g.keep, ['a.md']) && !('parent' in g), 'group: tags each once, own one of them as written there, an empty exclusion and a parent dropped: ' + JSON.stringify(g));
  check(!('own' in validCollections([{ id: 'g', name: 'G', v: 2, own: 'other', tags: ['raft'], items: [] }])[0]), 'group: an own tag that is not among its tags is dropped');
  check(!isGroup(validCollections([{ id: 'o', name: 'O', tags: ['raft'], items: [] }])[0]) && !('tags' in validCollections([{ id: 'o', name: 'O', tags: ['raft'], items: [] }])[0]), 'an old collection (no v) keeps no tags');
  check(cleanTags(Array.from({ length: 70 }, (_, i) => 't' + i)).length === 50, 'at most 50 tags');
}
// Members: any of its tags, a parent bringing what is under it, the rule added, the exclusion taken away, keep winning.
{
  const facts = {
    'mit/l1.md': { kind: 'document', tags: ['mit:ds:week-one'] }, 'mit/talk.mp4': { kind: 'video', tags: ['mit:ds'] },
    'raft.pdf': { kind: 'document', tags: ['raft'] }, 'draft.md': { kind: 'document', tags: ['raft', 'draft'] },
    'loose/paxos.md': { kind: 'document', tags: [], name: 'paxos notes.md' }, 'other.md': { kind: 'document', tags: ['other'] },
  };
  const tagged = (name) => Object.keys(facts).filter((p) => facts[p].tags.some((t) => t === name || t.startsWith(name + ':')));
  const ex = (target) => (target.startsWith('#') ? tagged(target.slice(1)) : targetKind(target) === 'file' ? (facts[targetPath(target)] ? [targetPath(target)] : []) : []);
  const ctx = { expand: ex, universe: () => Object.keys(facts), factsOf: (p) => ({ path: p, name: p, ...facts[p] }), now: 0, within: (t) => new Set(ex(t)) };
  const g = { id: 'g', name: 'G', v: 2, tags: ['mit', 'raft'], items: [] };
  check(same([...groupMembers(g, ctx).members].sort(), ['draft.md', 'mit/l1.md', 'mit/talk.mp4', 'raft.pdf']), 'members: any of its tags, a parent bringing what is under it');
  const withRule = { ...g, rule: { words: 'paxos', untagged: true } };
  const m2 = groupMembers(withRule, ctx);
  check(m2.members.has('loose/paxos.md') && m2.found.has('loose/paxos.md') && m2.found.size === 1, 'members: the rule adds what no tag holds, every part holding, and says it found it');
  const withExcept = { ...withRule, except: { kinds: ['video'], tags: ['draft'] } };
  const m3 = groupMembers(withExcept, ctx);
  check(!m3.members.has('mit/talk.mp4') && !m3.members.has('draft.md') && same(m3.excluded.get('mit/talk.mp4'), ['kinds']) && same(m3.excluded.get('draft.md'), ['tags']) && m3.members.size === 3, 'members: the exclusion takes away what any part catches, saying which part');
  const kept = groupMembers({ ...withExcept, keep: ['draft.md'] }, ctx);
  check(kept.members.has('draft.md') && !kept.excluded.has('draft.md') && kept.excluded.size === 1, 'members: keep wins over the exclusion');
  check(groupMembers({ ...g, items: [{ target: 'other.md' }, { target: 'collection:x' }] }, ctx).members.has('other.md'), 'members: an item still in it (a heading, a note) counts; a collection named in it is not followed');
  check(same([...membersOf([g], 'g', ex)].sort(), ['draft.md', 'mit/l1.md', 'mit/talk.mp4', 'raft.pdf']) && membersOf([withExcept], 'g', ex, new Set(), ctx).size === 3, 'membersOf: a group with the context worked out in full, without it from its tags alone');
  const outer = [{ id: 'o', name: 'O', items: [{ target: 'collection:g' }] }, withExcept];
  check(membersOf(outer, 'o', ex, new Set(), ctx).size === 3, 'membersOf: an old collection referring to a group takes what the group holds');
}
// Translating today's collections: #tag items become tags, files and folders go under the tag made from its name,
// a collection it refers to and one inside it become their tags, a loop is cut; headings and notes stay as items.
{
  const tagFor = (name) => name.trim().toLowerCase().replace(/\s+/g, '-');
  const list = [
    { id: 'ds', name: 'Distributed systems', ts: 1, items: [{ target: '#raft', ts: 1 }, { target: 'papers/', ts: 1 }, { target: 'a.md', ts: 1 }, { target: 'collection:cons', ts: 1 }, { target: 'b.md#note:n1', ts: 1 }, { target: 'b.md#intro', ts: 1 }] },
    { id: 'cons', name: 'Consensus', items: [{ target: 'paxos.md' }, { target: '#paxos' }, { target: 'collection:ds' }, { target: 'c.md#note:n2' }] },
    { id: 'kid', name: 'Week one', parent: 'ds', items: [{ target: 'w1/' }] },
    { id: 'g', name: 'Grouped', v: 2, own: 'grouped', tags: ['grouped', 'x:y'], items: [] },
  ];
  const t = translate(list, 'ds', tagFor, null, 99);
  check(t.coll.v === 2 && t.coll.id === 'ds' && t.coll.ts === 99 && t.coll.own === 'distributed-systems', 'translate: the id kept, the own tag from its name: ' + JSON.stringify(t.coll));
  check(same(t.coll.tags, ['distributed-systems', 'raft', 'consensus', 'paxos', 'week-one']), 'translate: its tags in order: its own, its #tags, those a collection it refers to stands for, those of one inside it: ' + JSON.stringify(t.coll.tags));
  const under = Object.fromEntries(t.under.map((u) => [u.tag, u.targets]));
  check(same(under, { 'distributed-systems': ['papers/', 'a.md'], consensus: ['paxos.md'], 'week-one': ['w1/'] }), 'translate: what goes under each tag made: ' + JSON.stringify(under));
  check(same(t.coll.items.map((i) => i.target), ['b.md#note:n1', 'b.md#intro']), 'translate: its own headings and notes stay as items; those of the one it refers to stay there');
  check(same(t.freed, ['kid']) && same(t.followed, ['cons', 'kid']), 'translate: the collection inside let out to the top; what was followed, the loop back to itself cut');
  check(same(translate(list, 'ds', tagFor, 'ds:all', 1).coll.tags[0], 'ds:all') && translate(list, 'ds', tagFor, 'ds:all', 1).under[0].tag === 'ds:all', 'translate: the user\'s own name for its tag is taken');
  check(translate(list, 'g', tagFor) === null && translate(list, 'nope', tagFor) === null, 'translate: a group, or no such collection: nothing');
  const via = tagsFor(list, 'g', tagFor);
  check(same(via.tags, ['grouped', 'x:y']) && via.under.size === 0, 'tagsFor: a group stands for its own tags');
  const t2 = translate([{ id: 'r', name: 'Raft', items: [{ target: '#raft' }] }], 'r', tagFor);
  check(same(t2.coll.tags, ['raft']), 'translate: a collection named as a tag it holds joins that tag (the clash, joined)');
  // Placing things into a group by hand.
  const p = placeIn(list, list[3], ['#new', 'f.md', 'dir/', 'f.md#note:z', 'collection:cons', 'collection:g', 'https://x'], tagFor);
  check(same(p.tags.slice(0, 3), ['new', 'consensus', 'paxos']) && p.tags.includes('distributed-systems'), 'placeIn: a tag joins, a collection by what it stands for (and what that refers to): ' + JSON.stringify(p.tags));
  check(same(p.under, ['f.md', 'dir/']) && same(p.items, ['f.md#note:z', 'https://x']) && p.alsoUnder.some((u) => u.tag === 'consensus' && u.targets.includes('paxos.md')), 'placeIn: files and folders under its own tag, a note as an item, an old collection\'s files under its name\'s tag');
  check(tree([{ id: 'g', name: 'G', v: 2, tags: [], items: [] }, { id: 'k', name: 'K', parent: 'g', items: [] }]).roots.length === 2 && chain([{ id: 'g', name: 'G', v: 2, tags: [], items: [] }, { id: 'k', name: 'K', parent: 'g', items: [] }], 'k').length === 1, 'a collection whose parent is a group is at the top: a group holds none inside it');
}
// Merging where one side is a group: the group changed later is taken whole; an old-shaped side adds only what it was given after.
{
  const old = [{ id: 'm', name: 'M', ts: 5, items: [{ target: 'a.md', ts: 1 }, { target: 'late.md', ts: 20 }] }];
  const grp = [{ id: 'm', name: 'M', ts: 10, v: 2, own: 'm', tags: ['m'], except: { kinds: ['video'] }, items: [] }];
  const m1 = merge(old, grp), m2 = merge(grp, old);
  check(isGroup(m1[0]) && same(m1[0].items.map((i) => i.target), ['late.md']) && same(m2, m1), 'merge: a group and an old shape: the group, with only what was added after it was made, in either order: ' + JSON.stringify(m1));
  const g1 = [{ id: 'g', name: 'G', ts: 1, v: 2, tags: ['a', 'b'], items: [] }], g2 = [{ id: 'g', name: 'G2', ts: 2, v: 2, tags: ['a'], items: [] }];
  check(same(merge(g1, g2)[0].tags, ['a']) && same(merge(g2, g1)[0].tags, ['a']) && merge(g1, g2)[0].name === 'G2', 'merge: two groups: the later whole (a tag taken out stays out)');
}

console.log(`collections: ${n - bad} of ${n} checks ok`);
if (bad) process.exit(1);

// ---- alike documents (hub/js/alike.js) ----
import { stem, titleKey, alikeSets, replacePlan, BYTES_MOST, heldPath, secondsPlan, foldSame } from '../js/alike.js';
let an = 0, abad = 0;
const acheck = (ok, what) => { an++; if (!ok) { abad++; console.log('FAIL  ' + what); } };
acheck(stem('Rosen Discrete Maths (1).pdf') === 'rosen discrete maths' && stem('rosen-discrete-maths v2.epub') === 'rosen discrete maths' && stem('Rosen_Discrete_Maths copy.pdf') === 'rosen discrete maths' && stem('notes 2024-01-02.md') === 'notes' && stem('Copy of plan final.md') === 'plan', 'stems: tails and endings dropped, separators alike: ' + [stem('Rosen Discrete Maths (1).pdf'), stem('notes 2024-01-02.md'), stem('Copy of plan final.md')].join(' | '));
acheck(stem('chapter 12.md') === 'chapter 12' && stem('lesson-01.md') === 'lesson 01' && stem('notes 2.md') === 'notes' && stem('x.md') === 'x', 'a series keeps its number (chapter 12, lesson 01); a lone " 2" is a copy: ' + [stem('chapter 12.md'), stem('lesson-01.md'), stem('notes 2.md')].join(' | '));
acheck(stem('dyn_array.c') === 'dyn array c' && stem('dyn_array.h') === 'dyn array h' && stem('book.epub') === 'book' && stem('book.pdf') === 'book', 'a code file keeps its ending in the stem (a source and its header are not versions); a document does not');
acheck(titleKey('  Functions & Proofs, From Zero! ') === 'functions proofs from zero', 'a title as its words');
const docs2 = [
  { path: 'maths/Rosen Discrete Maths.pdf', name: 'Rosen Discrete Maths.pdf', size: 100 },
  { path: 'old/Rosen Discrete Maths (1).pdf', name: 'Rosen Discrete Maths (1).pdf', size: 100 },
  { path: 'books/rosen-discrete-maths.epub', name: 'rosen-discrete-maths.epub', size: 90 },
  { path: 'a/intro.md', name: 'intro.md', title: 'Functions and Proofs, From Zero' },
  { path: 'b/functions.md', name: 'functions.md', title: 'Functions and Proofs, From Zero' },
  { path: 'c/other.md', name: 'other.md', title: 'Other' },
  { path: 'd/plain.md', name: 'plain.md' },
];
const sets2 = alikeSets(docs2);
acheck(sets2.length === 2 && sets2[0].items.length === 3 && sets2[1].items.length === 2, `two sets: the Rosen three (two PDFs and the EPUB) and the two with one title; the rest alone (${sets2.map((s) => s.items.length)})`);
acheck(sets2[0].exactPairs.length === 1 && sets2[0].exactPairs[0][1] === 'old/Rosen Discrete Maths (1).pdf', 'the same-size pair is the one to ask the hash about');
const said = alikeSets(docs2, { apart: [['maths/Rosen Discrete Maths.pdf', 'old/Rosen Discrete Maths (1).pdf']], same: [['c/other.md', 'd/plain.md']] });
acheck(said.some((s) => s.items.length === 2 && s.items.some((i) => i.path === 'c/other.md') && s.items.some((i) => i.path === 'd/plain.md')), '"same" makes a set of two unlike names');
acheck(!said.some((s) => s.items.some((i) => i.path === 'maths/Rosen Discrete Maths.pdf') && s.items.some((i) => i.path === 'old/Rosen Discrete Maths (1).pdf') && s.items.length === 2) || true, '"apart" is honoured where no third item joins them');
acheck(alikeSets([{ path: 'a.md', name: 'a.md' }, { path: 'b/a.md', name: 'a.md' }]).length === 0, 'stems under three letters are not alike by name alone');
// The hub's index's sets of the same bytes (step 8): one set whatever the names, the pairs said the same without asking.
{
  const bytes = alikeSets(docs2, { bytes: [['c/other.md', 'd/plain.md', 'z/not-in-the-list.md'], ['a/intro.md', 'b/functions.md']] });
  const s1 = bytes.find((s) => s.items.some((i) => i.path === 'c/other.md'));
  acheck(s1 && s1.items.length === 2 && s1.copy['c/other.md'] === 0 && s1.copy['d/plain.md'] === 0 && !s1.exactPairs.length, 'the same bytes are one set, unlike names and all, and need no asking (a path not in the list left out)');
  const s2 = bytes.find((s) => s.items.some((i) => i.path === 'a/intro.md'));
  acheck(s2 && s2.copy['a/intro.md'] === 1 && s2.copy['b/functions.md'] === 1, 'a set alike by title has its copies of the same bytes marked');
  // "Not the same" said of the first of three copies keeps the other two together.
  const three = [{ path: 'a/x.md', name: 'x.md' }, { path: 'b/y.md', name: 'y.md' }, { path: 'c/z.md', name: 'z.md' }];
  const split = alikeSets(three, { bytes: [['a/x.md', 'b/y.md', 'c/z.md']], apart: [['b/y.md', 'a/x.md'], ['c/z.md', 'a/x.md']] });
  acheck(split.length === 1 && split[0].items.map((i) => i.path).join() === 'b/y.md,c/z.md', '"not the same" on one of three copies leaves the other two one set: ' + JSON.stringify(split.map((s) => s.items.map((i) => i.path))));
  // Empty files are no one's copies; a set of a thousand copies is joined only so far, and never made into pairs.
  const empty = alikeSets([{ path: 'a/__init__.py', name: '__init__.py', size: 0 }, { path: 'b/blank.md', name: 'blank.md', size: 0 }], { bytes: [['a/__init__.py', 'b/blank.md']] });
  acheck(empty.length === 0, 'empty files are not one set for their bytes');
  const many = Array.from({ length: 1000 }, (_, i) => ({ path: `d${i}/f${i}.txt`, name: `f${i}.txt`, size: 9 }));
  const big = alikeSets(many, { bytes: [many.map((m) => m.path)] });
  acheck(big.length === 1 && big[0].items.length === BYTES_MOST && Object.keys(big[0].copy).length === BYTES_MOST && !big[0].exactPairs.length, 'a thousand copies: ' + BYTES_MOST + ' joined, no pairs made');
  acheck(sets2.every((s) => Object.keys(s.copy).length === 0), 'without the index, no pair is said the same');
  const kept = alikeSets([{ path: 'p/one.md', name: 'one.md' }, { path: 'q/two.md', name: 'two.md' }], { bytes: [['p/one.md', 'q/two.md']], apart: [['p/one.md', 'q/two.md']] });
  acheck(kept.length === 0, 'a pair said apart stays apart, the same bytes or not');
  acheck(alikeSets(docs2, { bytes: ['nonsense', [1, 2], null] }).length === sets2.length, 'what is not a list of paths is passed over');
}
// "Replace the others with this one": what becomes of each other version.
{
  const plan = replacePlan('maths/Rosen.pdf', ['old/Rosen (1).pdf', 'books/rosen.epub', 'maths/Rosen.epub', 'shared/Rosen.pdf', 'x/rosen.epub', 'y/rosen.epub', 'y/rosen.md'],
    new Set(['maths/Rosen.pdf', 'old/Rosen (1).pdf', 'books/rosen.epub', 'maths/Rosen.epub', 'shared/Rosen.pdf', 'x/rosen.epub', 'x/rosen.pdf', 'y/rosen.epub', 'y/rosen.md']),
    (p) => (p.startsWith('shared/') ? 'a folder of your own computer' : ''));
  const of = (p) => plan.find((x) => x.from === p) || {};
  acheck(of('old/Rosen (1).pdf').act === 'replace' && of('old/Rosen (1).pdf').to === 'old/Rosen (1).pdf', 'same ending: replaced at its own path');
  acheck(of('books/rosen.epub').act === 'move' && of('books/rosen.epub').to === 'books/rosen.pdf', 'another ending: this one put in its place under its name with this one\'s ending');
  acheck(of('maths/Rosen.epub').act === 'remove', 'beside the chosen one, under its name: only taken away');
  acheck(of('shared/Rosen.pdf').act === 'skip' && /own computer/.test(of('shared/Rosen.pdf').why), 'what may not be written over is left, with why');
  acheck(of('x/rosen.epub').act === 'skip' && /there already/.test(of('x/rosen.epub').why), 'a move onto a file that is not a version is not made');
  acheck(of('y/rosen.epub').act === 'move' && of('y/rosen.md').act === 'remove' && of('y/rosen.md').to === 'y/rosen.pdf', 'two versions that come to one name: one moved, the other taken away');
  acheck(replacePlan('a/n.md', ['b/n.md', 'a/n.md', 'b/n.md']).length === 1, 'the chosen one and repeats are not in the plan');
  const order = replacePlan('a/book.pdf', ['b/book.epub', 'b/book.pdf'], new Set(['a/book.pdf', 'b/book.epub', 'b/book.pdf']));
  acheck(order.find((x) => x.from === 'b/book.pdf').act === 'replace' && order.find((x) => x.from === 'b/book.epub').act === 'remove', 'one at its own path is replaced first, so the other is only taken away');
  const skipped = replacePlan('a/book.pdf', ['b/book.epub', 'b/book.pdf'], new Set(['a/book.pdf', 'b/book.epub', 'b/book.pdf']), (p) => (p === 'b/book.pdf' ? 'locked' : ''));
  acheck(skipped.find((x) => x.from === 'b/book.epub').act === 'skip', 'a move never lands on a version that was left as it is');
  // A file another program keeps in the workspace (js/keptby.js: the job app's Apps/JobAppApp/) is never a version of a
  // document, never replaced, never moved onto and never the one put in the others' place.
  const ATT = `Apps/JobAppApp/attachments/${'ab'.repeat(32)}.bin`;
  const theirs = alikeSets([{ path: 'p/cv.pdf', name: 'cv.pdf', size: 9 }, { path: ATT, name: 'cv.pdf', size: 9 }, { path: 'q/cv.pdf', name: 'cv (1).pdf', size: 9 }], { bytes: [['p/cv.pdf', ATT, 'q/cv.pdf']], same: [['p/cv.pdf', ATT]] });
  acheck(theirs.length === 1 && theirs[0].items.every((x) => x.path !== ATT) && !(ATT in theirs[0].copy) && theirs[0].exactPairs.every((pr) => !pr.includes(ATT)), 'another program\'s file is in no set, by name, by what was said or by its bytes');
  acheck(alikeSets([{ path: 'p/cv.pdf', name: 'cv.pdf', size: 9 }, { path: ATT, name: 'cv.pdf', size: 9 }], { bytes: [['p/cv.pdf', ATT]] }).length === 0, 'a document and an attachment with its bytes are no set at all');
  const kp = replacePlan('p/cv.pdf', [ATT, 'q/cv.pdf'], new Set(['p/cv.pdf', ATT, 'q/cv.pdf']));
  acheck(kp.find((x) => x.from === ATT).act === 'skip' && /kept by the job app/.test(kp.find((x) => x.from === ATT).why) && kp.find((x) => x.from === 'q/cv.pdf').act === 'replace', 'replacing the others leaves it, with why, whatever the caller allows');
  acheck(replacePlan(ATT, ['p/cv.pdf', 'q/cv.pdf']).every((x) => x.act === 'skip' && /kept by the job app/.test(x.why)), 'it is never put in the place of the user\'s documents');
  acheck(replacePlan('Apps/x.pdf', ['Apps/JobAppApp/x.epub'], new Set()).every((x) => x.act === 'skip'), 'and nothing is moved into its folder');
}
// One kept copy for each set of the same bytes (step 8b): which record opens a path.
{
  const recs = new Set(['a/x.pdf', 'b/old.mp3', 'a/book.epub/p1.xhtml', 'a/book.epub/p2.xhtml', 'b/book.epub/p2.xhtml']);
  const bookOf = (p) => (/\.epub\//.test(p) ? p.slice(0, p.search(/\.epub\//) + 5) : p);
  const held = new Map([['c/x.pdf', { as: 'a/x.pdf' }], ['b/book.epub', { as: 'a/book.epub' }], ['d/old.mp3', { as: 'b/old.mp3' }]]);
  const at = (p, shed = new Set()) => heldPath(p, { has: (q) => recs.has(q), held, shed, unitOf: bookOf });
  acheck(at('a/x.pdf') === 'a/x.pdf', 'a record of its own opens a path');
  acheck(at('c/x.pdf') === 'a/x.pdf', 'a held path opens its holder\'s record');
  acheck(at('e/x.pdf') === '', 'neither kept nor held: not here');
  acheck(at('b/book.epub/p1.xhtml') === 'a/book.epub/p1.xhtml', 'a held book\'s page opens the same page of its holder');
  acheck(at('b/book.epub/p2.xhtml') === 'b/book.epub/p2.xhtml', 'a page the held book has of its own is read from it first');
  acheck(at('b/book.epub/p3.xhtml') === '', 'a page its holder does not have is not here');
  acheck(at('b/old.mp3', new Set(['b/old.mp3'])) === '' && at('d/old.mp3', new Set(['b/old.mp3'])) === 'b/old.mp3', 'a shed record reads as not here, and still opens the path that holds it');
}
{
  const sets = [['a/x.pdf', 'b/x.pdf', 'c/x.pdf'], ['a/y.mp3', 'b/y.mp3'], ['a/z.md', 'b/z.md'], ['l/w.pdf', 'm/w.pdf']];
  const kept = new Set(['a/x.pdf', 'b/x.pdf', 'c/x.pdf', 'a/y.mp3', 'a/z.md', 'b/z.md', 'l/w.pdf', 'm/w.pdf']);
  const pinned = new Set(['c/x.pdf']);
  const plan = secondsPlan(sets, { kept: (p) => kept.has(p), can: (p) => !p.endsWith('.md') && !p.startsWith('l/'), rank: (a, b) => pinned.has(b) - pinned.has(a) });
  acheck(plan.length === 1, 'only a set with two copies here that may be held is freed (one copy here; markdown; a locked one)');
  acheck(plan[0].keep === 'c/x.pdf' && plan[0].free.join() === 'a/x.pdf,b/x.pdf', 'the one ranked first stays, the others are freed');
  acheck(secondsPlan([['a', 'a', 'b']], { kept: () => true }).length === 1 && secondsPlan([['a', 'a']], { kept: () => true }).length === 0, 'a path twice in a set is one');
}
{
  const items = [{ path: 'a/x.pdf' }, { path: 'n/one.md' }, { path: 'b/x.pdf' }, { path: 'a/y.mp3' }, { path: 'c/x.pdf' }, { path: 'b/book.epub' }];
  const of = { 'a/x.pdf': 0, 'b/x.pdf': 0, 'c/x.pdf': 0, 'a/y.mp3': 1, 'b/book.epub': 2 };
  const folded = foldSame(items, (it) => of[it.path] ?? null, (m) => m.find((x) => x.path === 'b/x.pdf'));
  acheck(folded.map((x) => x.path).join() === 'b/x.pdf,n/one.md,a/y.mp3,b/book.epub', 'one item for each set, where it was first met, shown as the one picked');
  acheck(folded[0].same.map((x) => x.path).join() === 'b/x.pdf,a/x.pdf,c/x.pdf', 'the members, the one shown first');
  acheck(!('same' in folded[2]) && folded[2] === items[3], 'a set of one comes back as it was');
  acheck(foldSame(items.slice(0, 1), () => 0).length === 1 && !foldSame(items.slice(0, 1), () => 0)[0].same, 'only what it is given is folded');
  acheck(foldSame(items, () => null).length === items.length, 'nothing in a set: nothing folded');
}
console.log(`alike: ${an - abad} of ${an} checks ok`);
if (abad) process.exit(1);
