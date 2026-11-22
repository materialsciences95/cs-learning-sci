// TAATAP's affirmations (hub/js/affirm.js) in Node: the list cleaned as the hub cleans it (hub.cpp, affirm_*), merged
// as the hub merges it (a union; a removal wins for ever; either order, any number of times the same), one added and one
// removed, and whether a list still has something to send.
//   node test/affirm.mjs
import { validList, merge, covers, added, without, shuffled, validText, LIMITS } from '../js/affirm.js';
let n = 0, bad = 0;
const check = (ok, what) => { n++; if (!ok) { bad++; console.log('FAIL  ' + what); } };
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const A = { items: [{ id: 'a', text: 'I am calm', createdAt: '2026-11-01T10:00:00Z' }, { id: 'b', text: 'Breathe', createdAt: '2026-11-02T10:00:00Z' }] };
const R = { removed: [{ id: 'a', at: '2026-11-03T10:00:00Z' }] };
// Cleaned: what the hub would leave out is left out here; newest first.
const clean = validList({ items: [...A.items, { id: 'x y', text: 'bad id', createdAt: '2026-11-01T10:00:00Z' }, { id: 'c', text: '   ', createdAt: '2026-11-01T10:00:00Z' },
  { id: 'd', text: 'ok', createdAt: 'yesterday' }, { id: 'e', text: 'bell\u0007', createdAt: '2026-11-01T10:00:00Z' }, { id: 'f', text: 'two\nlines', createdAt: '2026-11-01T09:00:00Z' }, null, 7], removed: [{ id: 'q' }, 'no'] });
check(eq(clean.items.map((i) => i.id), ['b', 'a', 'f']) && eq(clean.removed, []), 'cleaned as the hub cleans it, newest first');
check(eq(validList(null), { items: [], removed: [] }) && eq(validList('no'), { items: [], removed: [] }), 'nothing usable: an empty list');
// Merged: a union, the removal winning; the same either way round, and merging twice changes nothing.
const one = merge(merge(validList(A), R), A), two = merge(merge(validList(R), A), A);
check(eq(one, two) && eq(one.items.map((i) => i.id), ['b']) && one.removed[0].id === 'a', 'a removal wins over an old copy, in either order');
check(eq(merge(one, one), one), 'merging the same again changes nothing');
check(merge(one, { removed: [{ id: 'a', at: '2026-11-05T10:00:00Z' }] }).removed[0].at === '2026-11-03T10:00:00Z' && merge(one, { removed: [{ id: 'a', at: '2026-11-02T10:00:00Z' }] }).removed[0].at === '2026-11-02T10:00:00Z', 'the earliest removal time is kept');
const v1 = { items: [{ id: 'z', text: 'one', createdAt: '2026-11-01T10:00:00Z' }] }, v2 = { items: [{ id: 'z', text: 'two', createdAt: '2026-11-01T09:00:00Z' }] };
check(eq(merge(v1, v2), merge(v2, v1)) && merge(v1, v2).items[0].text === 'two', 'one id with two texts: the same winner either way');
// The same answer as the hub gives for the contract test (server-cpp/test/expected.txt, "remove an affirmation").
check(eq(merge(validList({ items: [{ id: 'a1', text: 'I am calm', createdAt: '2026-11-01T10:00:00Z' }, { id: 'a2', text: 'Breathe\nslowly', createdAt: '2026-11-02T10:00:00Z' }] }), { removed: [{ id: 'a1', at: '2026-11-03T10:00:00Z' }] }),
  { items: [{ id: 'a2', text: 'Breathe\nslowly', createdAt: '2026-11-02T10:00:00Z' }], removed: [{ id: 'a1', at: '2026-11-03T10:00:00Z' }] }), 'the hub\'s answer, field for field');
// Added and removed here.
const now = new Date('2026-11-22T08:00:00Z');
let list = added(validList(A), '  Rest is work too \r\n', now);
const mine = list.items.find((i) => i.text === 'Rest is work too');
check(mine && mine.createdAt === now.toISOString() && /^[A-Za-z0-9._:-]{1,100}$/.test(mine.id) && list.items[0] === mine, 'added: trimmed, stamped, a valid id, first');
check(added(list, '   ') === null && added(list, 'x'.repeat(LIMITS.text + 1)) === null && added(list, 'x'.repeat(LIMITS.text)) !== null, 'nothing, or too long: not added');
check(validText('🌿'.repeat(1000)) && !validText('🌿'.repeat(1000) + 'a'), '2000 UTF-16 units, as the hub counts');
list = without(list, mine.id, now);
check(!list.items.some((i) => i.id === mine.id) && list.removed.some((r) => r.id === mine.id && r.at === now.toISOString()), 'removed: gone, and kept as removed');
check(eq(merge(list, { items: [mine] }).items, list.items), 'and not brought back');
// Still to send?
check(covers(one, validList(A)) && covers(one, validList(R)) && !covers(validList(A), one) && !covers(one, list), 'covers: what the hub has already');
// Limits.
const many = { items: Array.from({ length: 2100 }, (_, k) => ({ id: 'n' + k, text: 't', createdAt: '2026-11-01T10:00:00Z' })) };
check(validList(many).items.length === LIMITS.items, 'at most 2000 kept');
const gone = { removed: Array.from({ length: LIMITS.removed + 5 }, (_, k) => ({ id: 'g' + k, at: `2026-${String(1 + (k % 12)).padStart(2, '0')}-01T10:00:00Z` })) };
check(merge(gone, { removed: [{ id: 'late', at: '2026-12-31T10:00:00Z' }] }).removed.length <= LIMITS.removed, 'removals beyond the limit let go of');
// Shuffled: every one, each once.
const s = shuffled(['a', 'b', 'c', 'd'], () => 0.3);
check(eq([...s].sort(), ['a', 'b', 'c', 'd']), 'shuffled: all of them, once each');

console.log(bad ? `${bad} of ${n} checks failed` : `all ${n} affirmation checks passed`);
process.exit(bad ? 1 : 0);
