// The search's terms (hub/js/find.js) in Node: cut at commas, each found as a string or as keywords, every term or any.
// The same cases are asked of the server by the contract (server-cpp/test/contract.sh, "search: …").
//   node test/find.mjs
import { parse, found, which, termIn, wordAt, where, lineShows, markupAway, fold, TERMS_MOST, QUERY_MOST } from '../js/find.js';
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
// The review of pull request 85 (REVIEW.md 167): the same rules as the server's, which the contract asks too.
check(fold('ÜBER ИСТИНА Ωμέγα ŁÓDŹ Ÿ') === 'über истина ωμέγα łódź ÿ' && fold('İstanbul').length === 'İstanbul'.length, 'letters folded as the server folds them (Latin, Greek, Cyrillic), each to one character; "İ" left as it is');
check(found(parse('über'), 'ÜBER ALLES') > 0 && found(parse('истина'), 'ИСТИНА') > 0, '  so a capital past ASCII is found by its small letter');
check(termIn(parse('election leader')[0], 'the “leader” election') === 1 && termIn(parse('leader raft')[0], 'raft—leader') === 1 && termIn(parse('leader raft')[0], 'raft\u00a0leader') === 1, 'a word starts after a curly quote, a dash or a no-break space');
check(termIn(parse('über')[0], 'grüber') === 2 && wordAt('grüber', 'ber') < 0, '  and not after a letter past ASCII');
check(parse('raft,\u00a0leader').length === 1 && parse('raft, leader').length === 2, 'terms are cut at a comma and an ASCII space only (a no-break space is part of a term)');
check(parse('raft, 😀').length === 1 && parse('raft, 😀😀').length === 2, 'a term\'s length in characters (one emoji is one, too short)');
check(parse('a'.repeat(QUERY_MOST) + 'bcd')[0].text.length === QUERY_MOST, `what is typed is read to ${QUERY_MOST} characters`);
{
  const tr = '<p>İstanbul İzmir</p><a href="https://example.com/secret">link</a><p>more words</p>', a2 = markupAway(tr);
  check(a2.length === tr.length && found(parse('more words'), a2) > 0 && !found(parse('secret'), a2) && !found(parse('href'), a2), 'markup taken away where it is after an "İ" (no tag left, no word blanked)');
  check(markupAway('<SCRIPT>var x = "leader"</Script><p>raft</p>').trim() === 'raft' && markupAway('a <b unclosed').trim() === 'a', '  a script in capitals; a tag never closed');
  const big = '<p>' + 'word '.repeat(400000) + '</p>', before = process.memoryUsage().heapUsed, a3 = markupAway(big), grew = process.memoryUsage().heapUsed - before;
  check(a3.length === big.length && grew < big.length * 6, `  a 2 MB page made without an array of its characters (${Math.round(grew / 1e6)} MB more, for ${Math.round(big.length / 1e6)} MB)`);
}
{
  const t3 = parse('raft, leader election, paxos');
  check(eq(which(t3, 'Raft and Paxos'), [0, 2]) && eq(which(t3, 'the election of a leader'), [1]) && eq(which(t3, 'nothing'), []) && eq(which([], 'raft'), []), 'which terms a text holds, by their places (for putting what holds the most terms first)');
  check(which(t3, 'raft paxos').length > which(t3, 'raft raft raft').length && found(t3, 'raft raft raft', true) === found(t3, 'raft', true), '  two terms at once count above one term found many times');
}
console.log(`${n - bad} of ${n} checks passed`);
process.exit(bad ? 1 : 0);
