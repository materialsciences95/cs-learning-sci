// Import from Hypothesis (hub/js/hypothesis.js) on the engine's text anchors, in Node: the export read and checked
// (the sidebar's file, the API's rows, what is refused whole), a page's name from its address, where a saved page says
// it came from, and what becomes of each annotation on the hub's copy of the page (placed by its words and what stood
// around them, a little changed, lost, a note on the page, replies, someone else's, there already).
//   node test/hypothesis.mjs
import { pathToFileURL, fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import { LIMITS, pageKey, savedFrom, noteId, readExport, noteTime, noteWords, planPage, byPage, tally } from '../js/hypothesis.js';
const here = dirname(fileURLToPath(import.meta.url));
const anchor = await import(pathToFileURL(join(here, '../node_modules/marginalia-engine/dist/anchor.js')).href);
let n = 0, bad = 0;
const check = (ok, what) => { n++; if (!ok) { bad++; console.log('FAIL  ' + what); } };
const refused = (text) => { try { readExport(text); return ''; } catch (e) { return e.message; } };

// ---- a page's name
check(pageKey('https://www.Example.com/problems/backtracking/?utm_source=x&b=2&a=1#top') === 'example.com/problems/backtracking?a=1&b=2', `www, the final slash, the fragment and tracking aside; the query in order (${pageKey('https://www.Example.com/problems/backtracking/?utm_source=x&b=2&a=1#top')})`);
check(pageKey('http://example.com/problems/backtracking') === pageKey('https://example.com/problems/backtracking/'), 'http and https name the same page');
check(pageKey('https://example.com/a') !== pageKey('https://example.com/b'), 'two pages are two');
check(pageKey('urn:x-pdf:abc') === '' && pageKey('file:///etc/passwd') === '' && pageKey('javascript:alert(1)') === '' && pageKey('not an address') === '', 'what is no web address names no page');

// ---- where a saved page came from
const saved = (address) => `<!DOCTYPE html>\n<!--\n Saved from: ${address}\n Saved on: 2026-11-28T19:00:00.000Z\n-->\n<html><head></head><body><p>x</p></body></html>`;
check(savedFrom(saved('https://example.com/problems/backtracking')) === 'https://example.com/problems/backtracking', 'the comment page capture writes is read');
check(savedFrom(saved('https://example.com/a%2D%2Db')) === 'https://example.com/a--b', 'the "--" it wrote as %2D%2D is put back');
check(savedFrom('<!DOCTYPE html><html><body><p>Saved from: https://example.com/x </p></body></html>') === '', 'the same words in the page itself are not the comment');
check(savedFrom(saved('javascript:alert(1)')) === '' && savedFrom(saved('file:///etc/passwd')) === '', 'a comment naming no web address says nothing');
check(savedFrom('<html><body>' + 'x'.repeat(9000) + saved('https://example.com/late')) === '', 'only the top of the file is read');

// ---- ids and times
check(noteId('AbC_dEf-0123456789xyzQ') === 'hyp-AbC_dEf-0123456789xyzQ', 'an id of Hypothesis\'s is kept in the note\'s');
const odd = noteId('an id / with ? other characters');
check(/^hyp-x[0-9a-f]{16}$/.test(odd) && odd === noteId('an id / with ? other characters') && odd !== noteId('another / id'), `any other id gives one of the hub's kind, the same each time (${odd})`);
check(noteId('x'.repeat(36)).length === 40 && /^hyp-x[0-9a-f]{16}$/.test(noteId('x'.repeat(37))), 'never longer than a note\'s id may be');
check(noteTime('2026-11-28T19:00:00.123456+00:00') === '2026-11-28T19:00:00.123Z' && noteTime('2026-11-28T14:00:00-05:00') === '2026-11-28T19:00:00.000Z' && noteTime('soon') === '', 'the time as the hub keeps it; none for what is no date');

// ---- the file
const quote = (exact, prefix = '', suffix = '') => [{ source: 'https://example.com/problems/backtracking', selector: [{ type: 'RangeSelector', startContainer: '/div[1]', endContainer: '/div[1]', startOffset: 0, endOffset: 4 }, { type: 'TextPositionSelector', start: 10, end: 20 }, { type: 'TextQuoteSelector', exact, prefix, suffix }] }];
const ann = (id, fields = {}) => ({ id, created: '2026-11-28T19:00:00.000000+00:00', updated: '2026-11-28T19:00:00.000000+00:00', user: 'acct:me@hypothes.is', uri: 'https://example.com/problems/backtracking', text: '', tags: [], group: '__world__', target: [{ source: 'https://example.com/problems/backtracking' }], references: [], ...fields });
const file = (annotations, more = {}) => JSON.stringify({ export_date: '2026-11-28T19:05:00.000Z', export_userid: 'acct:me@hypothes.is', client_version: '1.1500.0', annotations, ...more });
const one = readExport(file([ann('a1', { text: 'Why does the order matter?', tags: ['dfs', 'interview prep'], target: quote('the  state\nof the path', 'we keep ', ' as we go') })]));
check(one.user === 'acct:me@hypothes.is' && one.annotations.length === 1, 'the sidebar\'s export: whose it is, and its annotations');
const a1 = one.annotations[0];
check(a1.id === 'a1' && a1.exact === 'the  state\nof the path' && a1.prefix === 'we keep ' && a1.suffix === ' as we go' && a1.uri === 'https://example.com/problems/backtracking' && a1.parent === '', 'an annotation: its words, what stood either side, its page');
check(noteWords(a1) === 'Why does the order matter?\n\n#dfs #interview-prep', `what was written, then its tags as #words (${JSON.stringify(noteWords(a1))})`);
check(noteWords({ text: '  ', tags: [] }) === '' && noteWords({ text: '', tags: ['a b', '<script>'] }) === '#a-b #script', 'a bare highlight has no words; a tag is letters, digits, - and _');
check(readExport(JSON.stringify({ total: 1, rows: [ann('r1')] })).annotations.length === 1 && readExport(JSON.stringify([ann('r1'), ann('r2')])).annotations.length === 2, 'the API\'s answer and its rows alone are read too');
check(readExport(JSON.stringify([ann('r1')])).user === '', 'a file that names no owner has none');
check(readExport(file([ann('d'), ann('d')])).annotations.length === 1, 'the same annotation twice in a file is one');
check(readExport(file([ann('p'), ann('r', { references: ['p', 'q'] })])).annotations[1].parent === 'q', 'a reply answers the last of its references');
check(readExport(file([ann('s', { uri: undefined, target: quote('words') })])).annotations[0].uri === 'https://example.com/problems/backtracking', 'with no address of its own, its target\'s');
// Refused whole.
check(/not JSON/.test(refused('<html>')) && /no list of annotations/.test(refused('{"notes":[]}')) && /no list of annotations/.test(refused('"text"')), 'what is not JSON, or no export, is refused');
check(/larger than 5 MB/.test(refused('['.padEnd(LIMITS.bytes + 1, ' '))), 'a file over the limit is refused unread');
check(/more than 5000/.test(refused(JSON.stringify(Array.from({ length: LIMITS.annotations + 1 }, (_, i) => ({ id: 'n' + i }))))), 'too many annotations');
check(/annotation 2 is not an annotation/.test(refused(file([ann('ok'), 'text']))), 'an annotation that is none: all refused, and which');
check(/annotation 1 has no id/.test(refused(file([ann('')]))) && /its id is not text/.test(refused(file([ann(7)]))), 'no id, or one that is not text');
check(/its text is not text/.test(refused(file([ann('t', { text: { html: '<b>' } })]))) && /its text is longer/.test(refused(file([ann('t', { text: 'x'.repeat(LIMITS.text + 1) })]))), 'text of the wrong kind or size');
check(/its tags are not a list/.test(refused(file([ann('t', { tags: 'dfs' })]))) && /its tag is not text/.test(refused(file([ann('t', { tags: [1] })]))) && /more than 50 tags/.test(refused(file([ann('t', { tags: Array(51).fill('x') })]))), 'tags of the wrong kind or number');
check(/its target is not a list/.test(refused(file([ann('t', { target: {} })]))) && /its selectors are not a list/.test(refused(file([ann('t', { target: [{ selector: 'x' }] })]))) && /its quoted words is not text/.test(refused(file([ann('t', { target: quote(['x']) })]))), 'a target or its words of the wrong kind');
check(/its address is longer/.test(refused(file([ann('t', { uri: 'https://example.com/' + 'x'.repeat(LIMITS.uri) })]))) && /its references are not a list/.test(refused(file([ann('t', { references: 'p' })]))), 'an address too long; references of the wrong kind');

// ---- by page
const mixed = readExport(file([
  ann('m1', { uri: 'https://example.com/problems/backtracking' }), ann('m2', { uri: 'https://www.example.com/problems/backtracking/#section' }),
  ann('m3', { uri: 'https://example.com/problems/dfs' }), ann('m4', { uri: 'urn:x-pdf:abc' }),
  ann('m5', { uri: 'https://example.com/elsewhere', references: ['m3'] }),
])).annotations;
const pages = byPage(mixed);
check(pages.size === 3 && pages.get('example.com/problems/backtracking').annotations.length === 2 && pages.get('').annotations.length === 1, `one entry for each page, however its address was written; what is on no web page apart (${[...pages.keys()]})`);
check(pages.get('example.com/problems/dfs').annotations.map((a) => a.id).join() === 'm3,m5', 'a reply goes with the note it answers');

// ---- on the hub's copy of the page
const doc = 'Captures/example.com/Backtracking-2026-11-28.html';
const texts = anchor.htmlBlocks(`<!DOCTYPE html><html><body>
  <h1>Backtracking</h1>
  <p>We keep the state of the path as we go, and undo it on the way back.</p>
  <p>The template has three parts: the end case, the choices, and the undo.</p>
  <ul><li>Draw the tree first.</li><li>Then write the template.</li><li>Draw the tree first.</li></ul>
  <p>Backtracking with memoization is dynamic programming.</p>
</body></html>`);
const map = anchor.mapOf(texts);
const plan = planPage(readExport(file([
  ann('h1', { target: quote('the state\n  of the path', 'We keep ', ' as we go') }),                                    // as it is, white space aside
  ann('h2', { text: 'Which one?', target: quote('Draw the tree first.', 'Then write the template.', '') }),             // twice on the page: the second, by what stood before
  ann('h3', { target: quote('The template has four parts: the end case', '', '') }),                                    // a word changed since
  ann('h4', { text: 'Gone from the page.', target: quote('A paragraph the site has since taken out entirely.', '', '') }),
  ann('h5', { text: 'A note on the whole page.', tags: ['review'] }),
  ann('h6', { text: 'Second thought.', references: ['h2'] }), ann('h7', { text: 'And a third.', references: ['h2', 'h6'] }),
  ann('h8', { text: 'Someone else wrote this.', user: 'acct:other@hypothes.is', target: quote('dynamic programming') }),
  ann('h9', {}), ann('h10', { text: 'To a note that is not here.', references: ['zz'] }), ann('h11', { references: ['h1'] }),
])).annotations, doc, texts, anchor, new Set(), 'acct:me@hypothes.is');
const got = Object.fromEntries(plan.map((p) => [p.a.id, p]));
check(plan.map((p) => p.a.id).join() === 'h1,h2,h3,h4,h5,h6,h7,h8,h9,h10,h11', 'one line for each annotation, in the file\'s order');
const h1 = got.h1.note;
check(got.h1.act === 'add' && h1.placed === 'exact' && h1.quote === 'the state of the path' && h1.id === 'hyp-h1' && h1.doc === doc && h1.status === 'highlight' && h1.text === '' && h1.ts === '2026-11-28T19:00:00.000Z', `words as they are: placed exactly, the note a highlight with its time (${JSON.stringify(h1)})`);
check(h1.anchor && anchor.place(map, h1.quote, h1.anchor) === map.flat.indexOf('thestateofthepath') && /^[0-9a-f]{16}$/.test(h1.anchor.block), 'its anchor is the engine\'s, and finds the words');
const first = map.flat.indexOf('Drawthetreefirst.'), second = map.flat.indexOf('Drawthetreefirst.', first + 1);
check(got.h2.note.placed === 'exact' && got.h2.note.status === 'open' && second > first && anchor.place(map, got.h2.note.quote, got.h2.note.anchor) === second, 'words that are there twice: the place the words before them say');
check(got.h3.note.placed === 'fuzzy' && got.h3.note.quote === 'The template has three parts: the end case' && got.h3.note.anchor, `a word changed since: where the words come closest, with the page's words (${got.h3.note.placed}: ${got.h3.note.quote})`);
check(got.h4.note.placed === 'lost' && !got.h4.note.anchor && got.h4.note.quote === 'A paragraph the site has since taken out entirely.' && got.h4.note.text === 'Gone from the page.', 'words not on the page: kept with its words and its note, no place made up');
check(got.h5.note.placed === 'page' && got.h5.note.quote === '' && got.h5.note.text === 'A note on the whole page.\n\n#review', 'a note on the page quotes nothing');
check(got.h6.note.placed === 'reply' && got.h6.note.replyTo === 'hyp-h2' && got.h7.note.replyTo === 'hyp-h6' && got.h6.note.doc === doc, 'a reply answers its note\'s copy, a reply to a reply its own');
check(got.h8.act === 'other' && got.h9.act === 'empty' && got.h10.act === 'orphan' && got.h11.act === 'empty', 'left out: someone else\'s, one with nothing in it, a reply to a note that is nowhere, a reply that says nothing');
const sum = tally(plan);
check(sum.add === 7 && sum.exact === 2 && sum.fuzzy === 1 && sum.lost === 1 && sum.page === 1 && sum.reply === 2 && sum.other === 1 && sum.empty === 2 && sum.orphan === 1 && sum.here === 0, `counted (${JSON.stringify(sum)})`);
check(plan.every((p) => p.act !== 'add' || /^[A-Za-z0-9_-]{6,40}$/.test(p.note.id)), 'every id is one the hub keeps as given');
// Again, with those notes there: nothing is added, and a new reply to one of them is.
const have = new Set(plan.filter((p) => p.act === 'add').map((p) => p.note.id));
const again = planPage(readExport(file([ann('h1', { target: quote('the state of the path') }), ann('h6', { text: 'Second thought.', references: ['h2'] }), ann('h12', { text: 'Later.', references: ['h6'] })])).annotations, doc, texts, anchor, have, 'acct:me@hypothes.is');
check(again[0].act === 'here' && again[1].act === 'here' && again[2].act === 'add' && again[2].note.replyTo === 'hyp-h6', 'the same file again adds nothing; a new reply to a note that is here is added');
// A file that names no owner: everyone's are taken (the API's rows are the asker's own).
check(planPage(readExport(JSON.stringify([ann('h8', { user: 'acct:other@hypothes.is', target: quote('dynamic programming') })])).annotations, doc, texts, anchor)[0].act === 'add', 'with no owner named, nothing is someone else\'s');
// A reply listed before its note is still placed after it.
const early = planPage(readExport(file([ann('e2', { text: 'reply', references: ['e1'] }), ann('e1', { text: 'note' })])).annotations, doc, texts, anchor, new Set(), 'acct:me@hypothes.is');
check(early[0].act === 'add' && early[0].note.replyTo === 'hyp-e1' && early[1].act === 'add', 'a reply the file lists before its note');
// Text stays text: nothing in a note is made of the file's markup but its words.
const sly = planPage(readExport(file([ann('x1', { text: '<img src=x onerror=alert(1)>', target: quote('undo it') })])).annotations, doc, texts, anchor, new Set(), 'acct:me@hypothes.is')[0].note;
check(sly.text === '<img src=x onerror=alert(1)>' && Object.keys(sly).sort().join() === 'anchor,doc,heading,headingText,id,placed,quote,status,text,ts,type', `a note has the hub's own fields and no other (${Object.keys(sly).sort()})`);

console.log(`hypothesis: ${n - bad} of ${n} checks ok`);
if (bad) process.exit(1);
