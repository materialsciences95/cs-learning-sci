// Tags (hub/js/tags.js) in Node: names and their levels, matching what is typed, the tree, renaming a parent, the
// records of what was done applied to a stale list (in either order, the same lists), and what of a list is sent.
//   node test/tags.mjs
import { cleanName, levels, leafOf, parentOf, parentsOf, isUnder, under, fold, matches, tree, mergeGroups, renameUnder, applyLog, bringTogether, sumOf, seenOf, changesOf, aliasOf, validLog, recordKey, validGroups } from '../js/tags.js';
let n = 0, bad = 0;
const check = (ok, what) => { n++; if (!ok) { bad++; console.log('FAIL  ' + what); } };
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const t = (tag, targets, ts = 1) => ({ tag, ts, items: targets.map((x) => (typeof x === 'string' ? { label: '', target: x, ts } : x)) });
const names = (g) => g.map((x) => x.tag).sort();
const sorted = (g) => [...g].map((x) => ({ ...x, items: [...x.items].sort((a, b) => a.target.localeCompare(b.target)) })).sort((a, b) => a.tag.localeCompare(b.tag));

// Names.
check(cleanName('  mit-courseware : distributed systems ::week-one: ') === 'mit-courseware:distributed systems:week-one', 'levels trimmed, an empty level dropped, none leading or ending');
check(cleanName('#raft') === 'raft' && cleanName(':::') === '' && cleanName('') === '' && cleanName(null) === '', 'a leading # is not the name; nothing left is no name');
check(cleanName('a:b:c:d:e') === 'a:b:c:d', 'at most four levels');
check(cleanName('x'.repeat(50)) === 'x'.repeat(40), 'a level is cut at 40 characters');
check(new TextEncoder().encode(cleanName(['é'.repeat(40), 'é'.repeat(40), 'é'.repeat(40)].join(':'))).length <= 160, 'the whole at most 160 bytes, even of letters that take two');
check(cleanName('a\u0007b') === 'ab', 'no control characters');
check(eq(levels('a:b:c'), ['a', 'b', 'c']) && leafOf('a:b:c') === 'c' && parentOf('a:b:c') === 'a:b' && parentOf('a') === '', 'levels, the last, the parent');
check(eq(parentsOf('a:b:c'), ['a', 'a:b']) && eq(parentsOf('a'), []), 'every parent, nearest last');

// A parent matches everything under it, and only that.
check(isUnder('mit:ds:week-one', 'mit') && isUnder('MIT:ds', 'mit:DS') && isUnder('mit', 'mit'), 'under a parent, in any case, and itself');
check(!isUnder('mitx:ds', 'mit') && !isUnder('mit', 'mit:ds'), 'a name that only begins the same is not under it, nor is the parent under its child');
check(eq(under('mit', ['mit', 'mit:ds', 'mit:ds:w1', 'mitx', 'other']), ['mit', 'mit:ds', 'mit:ds:w1']), 'the names under a parent');

// Matching what is typed.
check(fold('Week-One') === fold('week one') && fold('week_one') === 'weekone', 'spaces, hyphens and case do not count');
check(matches('mit-courseware:distributed-systems:week-one', 'week one') && matches('mit-courseware:distributed-systems:week-one', 'distributed'), 'any level on its own');
check(matches('a:b', '') && !matches('a:b', 'c') && matches('linear-algebra:ch-6', 'algebra ch'), 'nothing typed finds all; across the levels without their colon');

// The tree.
const tr = tree(['mit:ds:week-10', 'mit:ds:week-2', 'raft', 'mit:ds:week-1', '__proto__:x', 'constructor']);
check(eq(tr.map((x) => [x.name, x.made]), [['__proto__', false], ['constructor', true], ['mit', false], ['raft', true]]), 'the top, in reading order; parents nobody made are lines');
check(eq(tr[2].kids[0].kids.map((x) => x.name), ['week-1', 'week-2', 'week-10']) && tr[2].kids[0].path === 'mit:ds', 'numbers by value; each line knows its whole name');
check(tr[0].kids[0].path === '__proto__:x' && tr[0].kids[0].made, '"__proto__" is a level like any other');
check(eq(tree(['A:b', 'a:c']).map((x) => x.kids.length), [2]), 'one level whatever its case');

// Joining.
const j = mergeGroups([t('a', ['1', '2'], 1)], [t('A', ['2', '3'], 5), t('b', ['4'])]);
check(eq(names(j), ['a', 'b']) && eq(j[0].items.map((x) => x.target), ['1', '2', '3']) && j[0].ts === 5, 'a tag in both with the items of both and the later ts, in any case');
check(eq(validGroups([t('a', []), { tag: 3 }, null, { tag: 'b' }]).map((x) => x.tag), ['a']) && validGroups('x') === null, 'only tags are tags');

// Renaming a parent.
const r = renameUnder([t('mit:ds', ['1']), t('mit:ds:w1', ['2']), t('mitx', ['3']), t('x:w1', ['4'])], 'mit:ds', 'x');
check(eq(names(r), ['mitx', 'x', 'x:w1']) && eq(r.find((g) => g.tag === 'x:w1').items.map((i) => i.target), ['2', '4']), 'a parent renamed takes what is under it; one meeting a tag of the new name is joined with it');

// Records applied.
check(eq(validLog([{ op: 'rename', from: 'a', to: 'b', ts: 1 }, { op: 'rename', from: 'a', ts: 1 }, { op: 'x', ts: 1 }, { op: 'delete', tag: 'a' }, null]).length, 1), 'only records are records');
check(recordKey({ op: 'out', tag: 'a', target: 'x', ts: 3 }) === recordKey({ ts: 3, target: 'x', tag: 'a', op: 'out' }), 'a record has one key whatever its order');
const del = applyLog([t('a', ['1'], 5), t('b', ['2'], 20)], [{ op: 'delete', tag: 'a', ts: 10 }, { op: 'delete', tag: 'B', ts: 10 }]);
check(eq(names(del), ['b']), 'a tag deleted later than it was last added to stays deleted; one added to after stays');
const out = applyLog([t('a', [{ target: 'x', ts: 1 }, { target: 'y', ts: 30 }], 30)], [{ op: 'out', tag: 'a', target: 'x', ts: 10 }, { op: 'out', tag: 'a', target: 'y', ts: 10 }]);
check(eq(out[0].items.map((i) => i.target), ['y']), 'an item taken out stays out, unless put there again after');
check(eq(names(applyLog([t('a', ['1'])], [{ op: 'rename', from: 'b', to: 'c', ts: 2 }, { op: 'rename', from: 'a', to: 'b', ts: 1 }])), ['c']), 'records oldest first: a then b then c');

// The case of the plan: one reader renames a parent while another, out of reach, adds to a child.
const hubBefore = [t('mit:ds', ['p1'], 1), t('mit:ds:w1', ['l1'], 1)];
const rename = { op: 'rename', from: 'mit', to: 'mit-courseware', ts: 10 };
const hubAfter = applyLog(hubBefore, [rename]);
const stale = [t('mit:ds', ['p1'], 1), t('mit:ds:w1', ['l1', { label: '', target: 'l2', ts: 20 }], 20)];
const both = bringTogether(hubAfter, stale, [rename], []);
check(eq(names(both), ['mit-courseware:ds', 'mit-courseware:ds:w1']) && eq(both.find((g) => g.tag.endsWith('w1')).items.map((i) => i.target).sort(), ['l1', 'l2']), 'both end with the new name and the added item');
// And one where the stale device removed something while out of reach.
const stale2 = [t('mit:ds', [], 1), t('mit:ds:w1', ['l1'], 1)];
const both2 = bringTogether(hubAfter, stale2, [rename], [{ op: 'out', tag: 'mit:ds', target: 'p1', ts: 15 }]);
check(both2.find((g) => g.tag === 'mit-courseware:ds').items.length === 1, 'a record of this device made before it saw the rename names the old tag: the hub\'s list keeps the item...');
const both3 = bringTogether(hubAfter, applyLog(stale2, [rename]), [], [{ op: 'out', tag: 'mit-courseware:ds', target: 'p1', ts: 15 }]);
check(both3.find((g) => g.tag === 'mit-courseware:ds').items.length === 0, '...and one made under the name it now has takes it out of the hub\'s');
// Either order, the same lists (the suite's rule for merges).
const A = [t('a', ['1', '2'], 3), t('b', ['3'], 3), t('c:d', ['4'], 3)];
const B = [t('a', ['1'], 4), t('c:d', ['4', '5'], 6), t('e', ['6'], 2)];
const logA = [{ op: 'rename', from: 'c', to: 'z', ts: 5 }, { op: 'out', tag: 'a', target: '2', ts: 5 }];
const logB = [{ op: 'delete', tag: 'b', ts: 7 }];
check(eq(sorted(bringTogether(A, B, logA, logB)), sorted(bringTogether(B, A, logB, logA))), 'the records applied in either order give the same lists');
const once = bringTogether(A, B, logA, logB);
check(eq(sorted(bringTogether(once, once, logA, logB)), sorted(once)), 'applying them again changes nothing');

// What is sent.
const hub = [t('a', ['1']), t('b', ['2']), t('gone', ['3'])];
const seen = seenOf(hub);
check(sumOf({ ...hub[0], rev: 9 }) === sumOf(hub[0]) && sumOf({ ts: 1, items: hub[0].items, tag: 'a' }) === sumOf(hub[0]), 'the sum leaves the hub\'s rev out and ignores the order of keys');
const mine = [t('a', ['1']), t('b', ['2', '9']), t('new', ['4'])];
const ch = changesOf(mine, seen);
check(eq(ch.set.map((g) => g.tag), ['b', 'new']) && eq(ch.drop, ['gone']), 'only the tags changed or new are sent, and the names of those gone');
check(!('rev' in changesOf([{ ...t('x', []), rev: 3 }], {}).set[0]), 'the hub\'s rev is not sent back');
const many = Array.from({ length: 30 }, (_, i) => t('t' + i, Array.from({ length: 200 }, (_, k) => 'some/long/enough/path/' + k + '.md')));
const big = changesOf(many, {}, 50000);
check(big.pieces.length > 1 && big.pieces.flatMap((p) => p.set).length === 30 && big.pieces.every((p) => !p.add.length && JSON.stringify(p.set).length <= 50000), 'a large change goes in pieces, every tag in one');
check(eq(changesOf([], {}).pieces, [{ set: [], add: [], expect: {} }]), 'nothing to send is one empty piece (the records may still go)');
// No limit on a tag (24 November 2026, asked): one larger than a piece goes in parts, set with its first items, then added to.
const huge = t('Huge', Array.from({ length: 5000 }, (_, k) => 'some/long/enough/path/' + k + '.md'));
const parts = changesOf([t('small', ['1']), huge, t('after', ['2'])], {}, 50000).pieces;
const hugeSet = parts.flatMap((p) => p.set).filter((g) => g.tag === 'Huge'), hugeAdd = parts.flatMap((p) => p.add);
check(hugeSet.length === 1 && hugeAdd.length > 1 && hugeAdd.every((g) => g.tag === 'Huge'), 'a tag too large for a piece: set once, the rest added');
check(eq([...hugeSet, ...hugeAdd].flatMap((g) => g.items.map((i) => i.target)), huge.items.map((i) => i.target)), 'every item of it is sent, once, in order');
check(parts.every((p) => JSON.stringify({ set: p.set, add: p.add }).length <= 50000 + 200), 'each piece is within the size');
check(parts.filter((p) => p.expect.huge).map((p) => p.expect.huge).at(-1) === 5000 && parts.flatMap((p) => p.set).map((g) => g.tag).includes('after'), 'what the hub then holds is expected, to the last; the tags around it are sent too');

// A file's own tag shown under its new name.
check(aliasOf('ch-6', [{ op: 'rename', from: 'ch-6', to: 'linear-algebra:ch-6', ts: 1 }]) === 'linear-algebra:ch-6', 'a file\'s own tag follows a rename');
check(aliasOf('ch-6:eigen', [{ op: 'rename', from: 'ch-6', to: 'la:ch-6', ts: 1 }, { op: 'rename', from: 'la', to: 'linear', ts: 2 }]) === 'linear:ch-6:eigen', 'and the renames after it, under a parent too');
check(aliasOf('other', [{ op: 'rename', from: 'ch-6', to: 'x', ts: 1 }]) === 'other', 'one not renamed keeps its name');

console.log(`${n - bad} of ${n} checks passed`);
process.exit(bad ? 1 : 0);
