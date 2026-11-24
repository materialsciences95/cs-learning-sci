// Auto-download for tags and collections (hub/js/autokeep.js) in Node: the list as the hub keeps it, cleaned and merged
// (a later word wins, a turn-off is kept), turning one on (with what was under it then left alone) and off, and what a
// device is to fetch by itself: what is under an entry that is on, can be kept and is not here yet, but not what was
// under it before "from now on", nor what this device let go of.
//   node test/autokeep.mjs
import { validAuto, mergeAuto, setAuto, autoOn, dueOf, coveredBy, autoTarget, dueItems } from '../js/autokeep.js';
let n = 0, bad = 0;
const check = (ok, what) => { n++; if (!ok) { bad++; console.log('FAIL  ' + what); } };
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// Targets: a tag or a collection, nothing else.
check(autoTarget('#music') && autoTarget('collection:c1') && !autoTarget('#') && !autoTarget('a/b.md') && !autoTarget('collection:../x') && !autoTarget('#a\nb'), 'targets: a tag or a collection only');
// Cleaned: bad entries out, ts defaulted, before kept as plain text only.
const clean = validAuto([{ target: '#a', on: true, ts: 5, before: ['x.md', 7, 'y\u0000'] }, { target: 'a.md', on: true }, { target: '#b', on: 'yes' }, null, { target: 'collection:k', on: false }]);
check(eq(clean, [{ target: '#a', on: true, ts: 5, before: ['x.md'] }, { target: 'collection:k', on: false, ts: 0 }]), 'cleaned as the server cleans it');
check(validAuto('no') === null, 'not a list: null');
// Merged: the later word wins; a tie goes to the last.
const m = mergeAuto([{ target: '#a', on: true, ts: 10 }], [{ target: '#a', on: false, ts: 20 }], [{ target: '#b', on: true, ts: 1 }]);
check(eq(m.map((x) => [x.target, x.on]), [['#a', false], ['#b', true]]), 'merge keeps the later of two');
check(mergeAuto([{ target: '#a', on: true, ts: 30 }], [{ target: '#a', on: false, ts: 20 }])[0].on === true, 'an older turn-off does not win');
// Turning on and off.
let list = setAuto([], '#a', true, ['old.md'], 100);
check(autoOn(list, '#a') && eq(list[0].before, ['old.md']), 'on, from now on: what was there is left alone');
list = setAuto(list, '#a', false, null, 200);
check(!autoOn(list, '#a') && list.length === 1 && list[0].on === false && !list[0].before, 'off: kept as off, its before gone');
list = setAuto(list, '#a', true, [], 300);
check(autoOn(list, '#a') && !('before' in list[0]), 'on with everything: no before');

// What a device fetches by itself.
const under = { '#a': ['old.md', 'new.md', 'song.mp3', 'gone.md', 'both.md'], 'collection:k': ['both.md', 'k.pdf', 'locked/x.md'], '#off': ['nope.md'] };
const expand = (t) => under[t] || [];
const keepable = (p) => !p.startsWith('locked/');
const entries = [{ target: '#a', on: true, ts: 1, before: ['old.md'] }, { target: 'collection:k', on: true, ts: 1 }, { target: '#off', on: false, ts: 1 }];
const due = dueOf(entries, { expand, keepable, kept: new Set(['song.mp3']), letGo: new Set(['gone.md']) });
check(eq(due, ['new.md', 'both.md', 'k.pdf']), 'due: new, not kept, not let go, not before, keepable, each once (got ' + JSON.stringify(due) + ')');
check(eq(dueOf(entries, { expand, keepable, kept: new Set(), skip: new Set(['k.pdf']) }), ['new.md', 'song.mp3', 'gone.md', 'both.md']), 'skip: what failed this session waits');
const cov = coveredBy(entries, expand);
check(cov.has('both.md') && cov.has('locked/x.md') && !cov.has('old.md') && !cov.has('nope.md'), 'what the entries that are on cover');
check(coveredBy(entries, expand, '#a').has('both.md') && !coveredBy(entries, expand, '#a').has('new.md'), 'covered by the others: one being turned off left out');

// A path left alone by one entry "from now on" is still due under another that has it (22 November 2026: it was not).
{
  const two = [{ target: '#a', on: true, ts: 1, before: ['x.pdf'] }, { target: '#b', on: true, ts: 2 }];
  const ex = (t) => (t === '#a' ? ['x.pdf', 'y.pdf'] : ['x.pdf']);
  check(eq(dueOf(two, { expand: ex, keepable: () => true, kept: new Set() }), ['y.pdf', 'x.pdf']), 'before of one entry does not hide a path another entry covers');
}
// One kept copy for each set of the same bytes (step 8b): `kept` is a view (has alone), and paths are counted as items.
{
  const view = { has: (p) => p === 'a/x.pdf' || p === 'b/x.pdf' };   // b/x.pdf held by a/x.pdf's copy
  const one = [{ target: '#s', on: true, ts: 1 }];
  check(eq(dueOf(one, { expand: () => ['a/x.pdf', 'b/x.pdf', 'c/x.pdf'], keepable: () => true, kept: view }), ['c/x.pdf']), 'a held path is not due; a mate not held yet is');
  const same = (p) => (p.endsWith('x.pdf') ? 'X' : p);
  const d = dueItems(['b/x.pdf', 'c/x.pdf', 'y.md'], { same });
  check(d.items === 2 && eq(d.fetch, ['b/x.pdf', 'y.md']), 'two paths with the same bytes are one item, fetched once');
  const h = dueItems(['c/x.pdf', 'y.md'], { same, here: (p) => p === 'c/x.pdf' });
  check(h.items === 2 && eq(h.fetch, ['y.md']), 'an item with a path here already needs nothing fetched');
  check(dueItems([]).items === 0 && dueItems(['a', 'b']).items === 2, 'no set: each path its own item');
}
console.log(`${n - bad} of ${n} passed`);
process.exit(bad ? 1 : 0);
