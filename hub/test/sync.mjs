// Bringing this device's changes and the hub's together (hub/js/sync.js; the sync dialog, ORGANIZATION.md, Section 10,
// 6½), in Node: what only one side changed goes through by itself (an item put in on either side, one taken out on
// either side, a collection taken out on one side and untouched on the other, a new one on either); a field changed two
// ways, or a collection taken out on one side and changed on the other, is asked about, with nothing lost meanwhile; a
// group's tags and kept items brought together as sets; what is sent afterwards; a tag renamed two ways; the queue.
//   node test/sync.mjs
import { bringCollections, collChangesOf, renameAsks, addAsks, askKey, keptBoth, merge3, set3, stable } from '../js/sync.js';
let n = 0, bad = 0;
const check = (ok, what) => { n++; if (!ok) { bad++; console.log('FAIL  ' + what); } };
const ids = (list) => list.map((c) => c.id).join();
const targets = (c) => c.items.map((it) => it.target).join();

const seen = [
  { id: 'a', name: 'Reading', ts: 1, items: [{ target: 'x.md', ts: 1 }, { target: 'y.md', ts: 1 }] },
  { id: 'b', name: 'Papers', ts: 1, items: [{ target: 'p.pdf', ts: 1 }] },
  { id: 'c', name: 'Old', ts: 1, items: [] },
  { id: 'd', name: 'Kept', ts: 1, items: [] },
];
const clone = (x) => JSON.parse(JSON.stringify(x));

// Only one side changed: goes through.
{ const mine = clone(seen), theirs = clone(seen);
  mine[0].items = mine[0].items.filter((it) => it.target !== 'y.md');   // taken out here
  theirs[1].items.push({ target: 'q.pdf', ts: 2 });                     // put in there
  const r = bringCollections(seen, mine, theirs);
  check(!r.asks.length && targets(r.list.find((c) => c.id === 'a')) === 'x.md' && targets(r.list.find((c) => c.id === 'b')) === 'p.pdf,q.pdf', `one side each: taken out here stays out, put in there is in, nothing asked (${JSON.stringify(r.asks)})`); }
// Both changed one collection's items: put in on either side, taken out on either side.
{ const mine = clone(seen), theirs = clone(seen);
  mine[0].items = [{ target: 'x.md', ts: 1 }, { target: 'z.md', ts: 3 }];   // y out, z in, here
  theirs[0].items = [{ target: 'y.md', ts: 1 }, { target: 'w.md', ts: 4 }]; // x out, w in, there
  const r = bringCollections(seen, mine, theirs);
  check(!r.asks.length && targets(r.list[0]) === 'w.md,z.md', `both changed its items: what either took out is out, what either put in is in (${targets(r.list[0])})`); }
// The F1 case: taken out here while the hub changed another collection: it stays gone.
{ const mine = clone(seen).filter((c) => c.id !== 'c'), theirs = clone(seen);
  theirs[0].name = 'Reading list';
  const r = bringCollections(seen, mine, theirs);
  check(!r.list.some((c) => c.id === 'c') && r.list[0].name === 'Reading list' && !r.asks.length, `a collection taken out here does not come back from the hub's list (${ids(r.list)})`); }
// Taken out there, untouched here: gone; taken out there, changed here: kept and asked.
{ const mine = clone(seen), theirs = clone(seen).filter((c) => c.id !== 'c' && c.id !== 'd');
  mine[3].items.push({ target: 'k.md', ts: 5 });
  const r = bringCollections(seen, mine, theirs);
  check(!r.list.some((c) => c.id === 'c') && r.list.some((c) => c.id === 'd') && r.asks.length === 1 && r.asks[0].id === 'd' && r.asks[0].theirs === null && r.asks[0].clash[0] === 'gone', `taken out on the hub: gone where untouched here, kept and asked where changed here (${JSON.stringify(r.asks.map((a) => [a.id, a.clash]))})`); }
// The name changed two ways: the hub's kept for now, asked.
{ const mine = clone(seen), theirs = clone(seen);
  mine[1].name = 'My papers'; theirs[1].name = 'Their papers'; mine[1].items.push({ target: 'm.pdf', ts: 6 });
  const r = bringCollections(seen, mine, theirs);
  const b = r.list.find((c) => c.id === 'b');
  check(b.name === 'Their papers' && targets(b) === 'p.pdf,m.pdf' && r.asks.length === 1 && r.asks[0].clash.join() === 'name' && r.asks[0].mine.name === 'My papers', `the name changed two ways: the hub's for now, what was put in kept, and asked (${b.name}; ${JSON.stringify(r.asks[0]?.clash)})`); }
// The same change on both: nothing asked.
{ const mine = clone(seen), theirs = clone(seen);
  mine[1].name = theirs[1].name = 'Same';
  check(!bringCollections(seen, mine, theirs).asks.length, 'the same change on both sides: nothing asked'); }
// New on either side; a device from before (no seen): the old merge, nothing asked.
{ const mine = [...clone(seen), { id: 'n1', name: 'Mine', items: [] }], theirs = [...clone(seen), { id: 'n2', name: 'Theirs', items: [] }];
  const r = bringCollections(seen, mine, theirs);
  check(ids(r.list) === 'a,b,c,d,n2,n1' && !r.asks.length, `new on either side: both in, the hub's order then this device's (${ids(r.list)})`);
  const old = bringCollections(null, clone(seen).slice(1), clone(seen));
  check(old.list.length === 4 && !old.asks.length, 'no list seen yet: the old merge, nothing lost, nothing asked'); }
// A group of tags: its tags and kept items as sets; its own tag dropped with its tag; a rule changed two ways asked.
{ const s = { id: 'g', name: 'G', v: 2, tags: ['raft', 'paxos'], own: 'raft', keep: ['k1'], rule: { words: 'a' }, items: [] };
  const m = { ...clone(s), tags: ['paxos', 'Zab'], rule: { words: 'mine' } }, t = { ...clone(s), keep: ['k1', 'k2'], rule: { words: 'theirs' } };
  const { c, clash } = merge3(s, m, t);
  check(c.tags.join() === 'paxos,Zab' && c.keep.join() === 'k1,k2' && !c.own && c.rule.words === 'theirs' && clash.join() === 'rule', `a group: tags and kept items as sets, its own tag gone with its tag, a rule changed two ways the hub's and asked (${JSON.stringify(c)})`); }
check(set3(['a', 'b'], ['a', 'b', 'c'], ['b', 'd'], (x) => x).join() === 'b,d,c', 'a set: the hub\'s order, then what is new here');
// What is sent afterwards: only what differs from the hub's; the ids taken out; the hub's rev never sent.
{ const theirs = clone(seen).map((c) => ({ ...c, rev: 7 })), list = [{ ...theirs[0], name: 'Changed' }, theirs[1], theirs[3], { id: 'n', name: 'New', items: [] }];
  const ch = collChangesOf(list, theirs);
  check(ch.set.map((c) => c.id).join() === 'a,n' && ch.drop.join() === 'c' && !ch.set.some((c) => 'rev' in c), `sent: the changed and the new, the one taken out by id, no rev (${ch.set.map((c) => c.id)}; ${ch.drop})`);
  const big = Array.from({ length: 200 }, (_, i) => ({ id: 'z' + i, name: 'x'.repeat(90), items: Array.from({ length: 200 }, (_, j) => ({ target: 'p/' + j + '.md' })) }));
  check(collChangesOf(big, []).pieces.length > 1 && collChangesOf(big, []).pieces.every((p) => JSON.stringify(p).length < 450000), 'a large change in pieces under the hub\'s 512 KB'); }
// A tag renamed two ways; the same rename on both is no clash.
{ const asks = renameAsks([{ op: 'rename', from: 'Old', to: 'theirs', ts: 1 }, { op: 'rename', from: 'b', to: 'same', ts: 1 }], [{ op: 'rename', from: 'old', to: 'Mine', ts: 2 }, { op: 'rename', from: 'B', to: 'Same', ts: 2 }]);
  check(asks.length === 1 && asks[0].mine === 'Mine' && asks[0].theirs === 'theirs', `a tag renamed two ways is asked; the same rename on both is not (${JSON.stringify(asks)})`); }
// The queue: one ask per thing, the later in place of the earlier.
{ let q = addAsks([], [{ kind: 'collection', id: 'b', clash: ['name'] }], 1);
  q = addAsks(q, [{ kind: 'collection', id: 'b', clash: ['rule'] }, { kind: 'merged', pairs: [{ from: 'x', to: 'y' }] }], 2);
  check(q.length === 2 && q[0].clash[0] === 'rule' && askKey(q[1]) === 'm:x', `the queue keeps one ask per thing, the later (${JSON.stringify(q)})`); }
check(keptBoth({ id: 'a', name: 'Reading', rev: 3, items: [] }, 'a2').name === 'Reading (this device)' && !('rev' in keptBoth({ id: 'a', name: 'R', rev: 3, items: [] }, 'a2')), 'kept both: a copy under a new id, its name saying whose');
check(stable({ b: 1, a: [2, { d: 1, c: 2 }] }) === stable({ a: [2, { c: 2, d: 1 }], b: 1 }), 'compared whatever the order of the keys');

console.log(bad ? `${bad} of ${n} checks failed` : `${n} of ${n} checks passed`);
process.exitCode = bad ? 1 : 0;
