// The rule language (hub/js/rules.js) on its own, in Node: what a rule may hold, each part, a rule that takes in (all
// parts) and one that leaves out (any part, and which), the words folded, and what a part says.
//   node test/rules.mjs
import { validRule, partsOf, isEmpty, dropPart, holds, allHold, caughtBy, saysPart, foldWords, PARTS } from '../js/rules.js';

let n = 0, bad = 0;
const check = (ok, what) => { n++; if (!ok) { bad++; console.log('FAIL  ' + what); } };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// What a rule may hold.
check(same(validRule(null), {}) && same(validRule([]), {}) && same(validRule('x'), {}) && isEmpty(validRule({ nope: 1 })), 'not a rule: an empty one');
const r = validRule({ tags: ['#Raft', 'raft', 'mit : ds', '', 3, 'a'.repeat(300)], kinds: ['video', 'Video', 'x y', 'music', 'video'], untagged: 'yes', where: ['a.md', '', 'b\u0001.md', 'docs/'], days: 30.7, since: 5, words: '  consensus  ', extra: true });
check(same(r.tags, ['Raft', 'mit:ds', 'a'.repeat(40)]), 'tags cleaned as names are, each once in lower case: ' + JSON.stringify(r.tags));
check(same(r.kinds, ['video', 'music']), 'kinds: ids only, each once');
check(!('untagged' in r), 'untagged only when true');
check(same(r.where, ['a.md', 'docs/']), 'where: targets without control characters');
check(r.days === 30 && !('since' in r), 'days kept whole; since dropped when days is given');
check(r.words === 'consensus' && !('extra' in r), 'words trimmed; nothing else kept');
check(validRule({ since: 1000 }).since === 1000 && !('days' in validRule({ days: 0 })) && !('days' in validRule({ days: 40000 })), 'since alone; days out of range dropped');
check(!('words' in validRule({ words: 'a\u0007b' })) && validRule({ words: 'é'.repeat(300) }).words.length === 200, 'words: no control characters, at most 200');
check(same(validRule({ tags: Array.from({ length: 80 }, (_, i) => 't' + i) }).tags.length, 50), 'at most 50 of a part');
check(same(partsOf({ tags: ['a'], days: 3, words: 'x' }), ['tags', 'time', 'words']) && same(partsOf({ since: 1 }), ['time']) && PARTS.length === 6, 'the parts a rule has, in order');
check(same(dropPart({ tags: ['a'], days: 3 }, 'time'), { tags: ['a'] }) && same(dropPart({ tags: ['a'], kinds: ['video'] }, 'kinds'), { tags: ['a'] }), 'a part dropped');

// Each part.
const now = Date.UTC(2026, 10, 21);
const within = (t) => (t === 'docs/' ? new Set(['docs/a.md', 'docs/b.md']) : t === 'x.md' ? new Set(['x.md']) : new Set());
const ctx = { now, within };
const video = { path: 'v/talk.mp4', kind: 'video', tags: ['mit:ds:week-one'], name: 'Raft talk.mp4', title: '', ts: now - 2 * 86400000 };
const doc = { path: 'docs/a.md', kind: 'document', tags: [], name: 'a.md', title: 'Consénsus, Explained', ts: now - 90 * 86400000 };
check(holds({ tags: ['mit'] }, 'tags', video, ctx) && holds({ tags: ['MIT:DS'] }, 'tags', video, ctx) && !holds({ tags: ['mi'] }, 'tags', video, ctx) && !holds({ tags: ['mit:ds:week-one:x'] }, 'tags', video, ctx), 'tags: a parent holds what is under it, in any case; a prefix that is no level does not');
check(holds({ kinds: ['music', 'video'] }, 'kinds', video, ctx) && !holds({ kinds: ['music'] }, 'kinds', video, ctx), 'kinds: any one of them');
check(holds({ untagged: true }, 'untagged', doc, ctx) && !holds({ untagged: true }, 'untagged', video, ctx), 'untagged: only what carries no tag');
check(holds({ where: ['docs/'] }, 'where', doc, ctx) && !holds({ where: ['x.md'] }, 'where', doc, ctx) && !holds({ where: ['docs/'] }, 'where', doc, {}), 'where: what the targets lead to, the caller\'s to say');
check(holds({ days: 7 }, 'time', video, ctx) && !holds({ days: 7 }, 'time', doc, ctx) && holds({ since: now - 100 * 86400000 }, 'time', doc, ctx) && !holds({ days: 7 }, 'time', { ...doc, ts: 0 }, ctx), 'time: in the last days, or since; nothing without a time');
check(holds({ words: 'consensus explained' }, 'words', doc, ctx) && holds({ words: 'RAFT' }, 'words', video, ctx) && !holds({ words: 'paxos' }, 'words', doc, ctx), 'words: in the name or the title, case and accents not counting');
check(foldWords(' Ça  Va ') === 'ca va', 'words folded');

// Taking in: every part; leaving out: any part, and which.
check(allHold({ kinds: ['video'], days: 7 }, video, ctx) && !allHold({ kinds: ['video'], days: 1 }, video, ctx) && !allHold({}, video, ctx), 'a rule that takes in: every part it has; an empty one takes nothing');
check(same(caughtBy({ kinds: ['video'], tags: ['draft'] }, video, ctx), ['kinds']) && same(caughtBy({ kinds: ['video'], tags: ['mit'] }, video, ctx), ['tags', 'kinds']) && same(caughtBy({ kinds: ['music'] }, video, ctx), []), 'a rule that leaves out: any part catches, and it says which');
check(same(caughtBy({}, video, ctx), []), 'an empty exclusion leaves nothing out');

// What a part says.
check(saysPart({ kinds: ['video', 'music', 'book'] }, 'kinds', { kindName: (k) => k[0].toUpperCase() + k.slice(1) }) === 'Video, Music or Book', 'a part in words: ' + saysPart({ kinds: ['video', 'music', 'book'] }, 'kinds', { kindName: (k) => k[0].toUpperCase() + k.slice(1) }));
check(saysPart({ tags: ['draft', 'old'] }, 'tags') === 'tagged #draft or #old' && saysPart({ days: 1 }, 'time') === 'changed in the last 1 day' && saysPart({ words: 'x' }, 'words') === 'named with “x”' && saysPart({ untagged: true }, 'untagged') === 'carrying no tag', 'the other parts in words');
// Names that are no keys: a level called __proto__ is a level.
check(holds({ tags: ['__proto__'] }, 'tags', { tags: ['__proto__:x'] }, ctx) && same(validRule({ tags: ['__proto__'] }).tags, ['__proto__']), 'a tag called __proto__ is a tag');

console.log(`rules: ${n - bad} of ${n} checks ok`);
if (bad) process.exit(1);
