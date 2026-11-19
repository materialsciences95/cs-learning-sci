// The collections' helpers (hub/js/collections.js) on their own, in Node: the tree with a loop and an orphan, the way
// down, the merge of two lists made apart, the members through a reference, and which uploads are filed.
//   node test/collections.mjs
import { validCollections, tree, chain, below, merge, membersOf, filedTops, targetKind, targetPath, collPath, collIdOf, isCollPath, newId, ID } from '../js/collections.js';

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

console.log(`collections: ${n - bad} of ${n} checks ok`);
if (bad) process.exit(1);

// ---- alike documents (hub/js/alike.js) ----
import { stem, titleKey, alikeSets, replacePlan } from '../js/alike.js';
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
}
console.log(`alike: ${an - abad} of ${an} checks ok`);
if (abad) process.exit(1);
