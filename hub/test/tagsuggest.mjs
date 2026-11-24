// The tags offered as one types (hub/js/tagsuggest.js) in Node: which match the word typed and in what order, the word
// found in a field of several names, and the field with a name taken in place of it. The suggester's DOM half is
// checked in the browser suite ("tag suggestions") and test:offline (part "tagsug").
//   node test/tagsuggest.mjs
import { rankOf, suggestTags, suggestAt, spansAt, wordAt, otherWords, putWord, SUGGEST_MOST } from '../js/tagsuggest.js';
import { cleanName } from '../js/tags.js';
let n = 0, bad = 0;
const check = (ok, what) => { n++; if (!ok) { bad++; console.log('FAIL  ' + what); } };
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const tags = (...names) => names.map((tag) => ({ tag }));
const offered = (choices, word, skip) => suggestTags(choices, word, SUGGEST_MOST, skip).map((c) => c.tag);

// How well a word finds a tag.
check(rankOf('rosen', 'rosen') === 0 && rankOf('Rosen', 'ROSEN') === 0, 'the whole name, in any case');
check(rankOf('week-one', 'week one') === 0 && rankOf('Week_One', 'weekone') === 0, 'folded as tags.js folds: spaces, hyphens and underscores dropped');
check(rankOf('rosen', 'ros') === 1 && rankOf('rosen', '#ros') === 1, 'a name that begins with it; a "#" typed is not part of it');
check(rankOf('mit:week-one', 'week') === 2 && rankOf('mit:ds:week-one', 'ds') === 2, 'a level of a nested name that begins with it');
check(rankOf('week-one', 'one') === 2 && rankOf('reading list', 'list') === 2, 'a word of a name that begins with it');
check(rankOf('mit:ds:week-one', 'dsweek') === 2 && rankOf('database', 'tab') === 3, 'anywhere in it, across its levels too');
// Any part of the name (asked 24 November 2026: "8th house funding" for "funding", "fund", "house fun", "nding"). A
// name may be stored with spaces (cleanName keeps them; tagName in the reader makes them hyphens): both are found.
for (const tag of ['8th-house-funding', cleanName('8th house funding')]) {
  check(rankOf(tag, 'funding') === 2 && rankOf(tag, 'fund') === 2 && rankOf(tag, 'house fun') === 2 && rankOf(tag, 'nding') === 3 && rankOf(tag, '8th') === 1, `"${tag}" found by funding, fund, house fun (words from a word's start), nding (anywhere), 8th (its start)`);
}
check(rankOf('a:bcd', 'abc') === 1 && rankOf('x:a:bcd', 'abc') === 2 && rankOf('x:a:bcd', 'xabc') === 1, 'across nested parts, read without the colons');
check(rankOf('rosen', 'xyz') === null && rankOf('rosen', '') === null && rankOf('rosen', '#') === null, 'not at all, or nothing typed');

// The order: best first, ties as given (the most recent first).
const all = tags('database', 'data', 'mit:data-structures', 'big-data', 'metadata', 'fav', 'cooking');
check(eq(offered(all, 'data'), ['data', 'database', 'big-data', 'mit:data-structures', 'metadata']), `whole name, begins with, a level or word begins with (the shorter first), then anywhere (${offered(all, 'data')})`);
check(eq(offered(tags('b-two', 'b-one'), 'b'), ['b-two', 'b-one']), 'ties of rank and length keep the order given (the most recent first)');
check(offered(all, '').length === all.length && offered(all, '')[0] === 'database', 'nothing typed: the choices as given');
check(suggestTags(tags(...Array.from({ length: 30 }, (_, i) => 'tag' + i)), 'tag').length === SUGGEST_MOST, `${SUGGEST_MOST} at most`);
check(eq(offered(all, 'data', ['#data', 'Big_Data']), ['database', 'mit:data-structures', 'metadata']), 'those typed already in the field are not offered again, compared folded');
check(eq(suggestTags([null, { tag: '' }, { tag: 5 }, { tag: 'ok' }], 'o').map((c) => c.tag), ['ok']), 'a choice that is not a name is passed over');

// The word being typed.
check(eq(wordAt('#rosen #wee', 11), { start: 7, end: 11, word: 'wee', hash: true }), 'a field of several: the last word, its "#" said apart');
check(eq(wordAt('rosen wee, more', 8), { start: 6, end: 9, word: 'wee', hash: false }), 'the word the cursor is in, between spaces or commas');
check(wordAt('rosen ', 6).word === '' && wordAt('', 0).word === '', 'after a space, no word yet');
check(eq(wordAt('  course:week ', 5, false), { start: 2, end: 13, word: 'course:week', hash: false }), 'a field of one: the whole of it, trimmed');
check(eq(otherWords('#rosen #wee data', 10), ['rosen', 'data']), 'the other names typed, without their "#"');
check(eq(otherWords('#rosen #wee', 11, false), []), 'a field of one has no others');

// A field of several names, split by spaces: the last word, and the last two or three joined.
const fund = tags('fun-run', '8th-house-funding', 'housing');
check(eq(spansAt('#rosen house fun', 16).map((x) => x.word), ['fun', 'house fun', 'rosen house fun']), 'the spans tried: the last word, two, three');
check(eq(spansAt('a, house fun', 12).map((x) => x.word), ['fun', 'house fun']), 'a comma ends a name: not joined over');
const hf = suggestAt(fund, '#rosen house fun', 16);
check(hf[0].tag === '8th-house-funding' && hf[0].span.start === 7 && hf.some((x) => x.tag === 'fun-run'), `"house fun" typed in a field of several finds the name with a space in it, first, over both words (${hf.map((x) => x.tag + '@' + x.span.start)})`);
check(eq(putWord('#rosen house fun', 16, hf[0].tag, { multi: true, span: hf[0].span }), { value: '#rosen 8th-house-funding ', caret: 25 }), '  and taking it puts the name in place of both words');
check(eq(suggestAt(fund, 'nding', 5).map((x) => x.tag), ['8th-house-funding']) && eq(suggestAt(fund, 'x fund', 6).map((x) => x.tag), ['fun-run', '8th-house-funding'].filter((t) => rankOf(t, 'fund') != null)), 'one word anywhere in a name finds it');
check(eq(suggestAt(fund, 'house fun', 9, { multi: false }).map((x) => x.tag), ['8th-house-funding']), 'a field of one: the whole of it, spaces and all');
check(!suggestAt(tags('rosen', 'rose'), '#rosen ros', 10).some((x) => x.tag === 'rosen'), 'a name typed already is not offered again');

// The name taken in place of the word.
check(eq(putWord('#rosen #wee', 11, 'week-one', { multi: true }), { value: '#rosen #week-one ', caret: 17 }), 'the word replaced, its "#" kept, a space for the next');
check(eq(putWord('rosen wee more', 9, 'week-one', { multi: true }), { value: 'rosen week-one more', caret: 15 }), 'in the middle: no second space where one is');
check(eq(putWord('wee', 3, 'week-one', { multi: true, hash: true }), { value: '#week-one ', caret: 10 }), 'a field that writes "#" before each name');
check(eq(putWord('cour', 4, 'course:week-1', { multi: false }), { value: 'course:week-1', caret: 13 }), 'a field of one: the whole of it, no space after');

console.log(`${n - bad} of ${n} checks passed`);
process.exit(bad ? 1 : 0);
