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
