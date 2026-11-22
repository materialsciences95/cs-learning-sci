// The search's terms (hub/js/find.js) in Node: cut at commas, each found as a string or as keywords, every term or any.
// The same cases are asked of the server by the contract (server-cpp/test/contract.sh, "search: …").
//   node test/find.mjs
import { parse, found, termIn, wordAt, where, lineShows, markupAway, TERMS_MOST } from '../js/find.js';
let n = 0, bad = 0;
const check = (ok, what) => { n++; if (!ok) { bad++; console.log('FAIL  ' + what); } };
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

check(eq(parse('Raft, Leader  Election, 1,000, x, , raft').map((t) => t.text), ['raft', 'leader election', '1,000']), 'cut at a comma and a space; a comma with none is part of a term; short and repeated terms left out');
check(eq(parse('c programming').map((t) => t.words), [['programming']]), 'a one-letter word is no keyword (it would find almost everything), though it stays in the string');
check(parse('raft,').length === 1 && parse('raft,')[0].text === 'raft', 'a comma typed at the end, waiting for the next term, is no part of this one');
check(parse(Array.from({ length: 12 }, (_, i) => 'term' + i).join(', ')).length === TERMS_MOST, `at most ${TERMS_MOST} terms`);

const [raft] = parse('raft'), [le] = parse('leader election');
check(termIn(raft, 'a craft fair') === 2, 'as a string, a term is found inside a word too');
check(termIn(le, 'the election of a leader') === 1 && termIn(le, 'leader election here') === 2, 'as keywords, its words in any order, at the starts of words; the phrase itself is a string match');
check(termIn(le, 'misleader selections') === 0, 'keywords must start words');
check(wordAt('élan leader', 'leader') === 5 && wordAt('xleader', 'leader') === -1 && wordAt('naïveté', 'té') === -1, 'a word starts after a space, never after a letter (one past ASCII counts as a letter)');

const terms = parse('raft, leader election');
check(found(terms, 'Raft: the election of a leader') === 3, 'every term found: raft as a string (2), the other as keywords (1)');
check(found(terms, 'raft only') === 0 && found(terms, 'raft only', true) === 2, 'one term missing: not found, unless any term will do');
check(found(terms, 'nothing here', true) === 0 && found([], 'x') === 0, 'no term found, or none typed: not found');
check(found(parse('1,000'), 'paid 1,000 dollars') === 2, 'a term with a comma in it, found as typed');

const w = where(terms, 'We elect a LEADER, then raft on');
check(w.word === 'raft' && w.at === 24, 'what to show: the first term found as a string');
check(where(parse('leader election'), 'Election of a leader').word === 'leader', 'else the first of a term\'s words found, in the term\'s order');
check(lineShows(terms, 'about the leader') && !lineShows(terms, 'nothing'), 'a line is shown when it holds a term or a word of one');

const page = '<html><head><title>T</title><style>p { color: red }</style></head>\n<body><h1>Same</h1><p>item one</p><!-- a\ncomment --><script>var body = 1;</script></body></html>';
const away = markupAway(page);
check(away.length === page.length && away.split('\n').length === page.split('\n').length, 'an HTML page\'s markup made spaces: as long, its lines where they were');
check(!found(parse('body'), away) && found(parse('item one'), away) && !found(parse('color'), away) && !found(parse('comment'), away) && found(parse('same'), away), 'its words are found, not its tags, styles, scripts or comments');
console.log(`${n - bad} of ${n} checks passed`);
process.exit(bad ? 1 : 0);
