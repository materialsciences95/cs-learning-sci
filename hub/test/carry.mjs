// Notes carried between versions (hub/js/carry.js) on the engine's text anchors, in Node: the words as they were, a
// paragraph edited by a word, a paragraph moved, a paragraph gone (the heading, else lost), and a note on a heading.
//   node test/carry.mjs
import { pathToFileURL } from 'node:url';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { bestMatch, spaced, planCarry } from '../js/carry.js';
const here = dirname(fileURLToPath(import.meta.url));
const anchor = await import(pathToFileURL(join(here, '../node_modules/marginalia-engine/dist/anchor.js')).href);
let n = 0, bad = 0;
const check = (ok, what) => { n++; if (!ok) { bad++; console.log('FAIL  ' + what); } };

const m = bestMatch('thequickbrownfoxjumpsoverthelazydog', 'brownfoxjumps');
check(m && m.edits === 0 && m.start === 8 && m.end === 21, `an exact substring: no edits, where it is (${JSON.stringify(m)})`);
const m2 = bestMatch('thequickbrownfoxjumpsoverthelazydog', 'brownfoxleaps');
check(m2 && m2.edits <= 3 && m2.start === 8, `a few letters changed: few edits, the same start (${JSON.stringify(m2)})`);
check(spaced('A first paragraph, with  a link', 6, 9) === 'paragraph', 'the words with their spaces back');

const v1 = ['Chapter one', 'A cache keeps the most recent entries and drops the oldest ones.', 'The hash map finds an entry in constant time.', 'Linked lists keep the order of use.', 'Closing words'];
// In the other version the cache paragraph is edited by a word (its neighbour before it unchanged), the hash map paragraph is gone, the linked-list paragraph moved to the end, and an afterword is new.
const v2 = ['Chapter one', 'A cache holds the most recent entries and drops the oldest ones.', 'Closing words', 'Linked lists keep the order of use.', 'An afterword, new in this version.'];
// Notes on v1, with the anchors the reader would have made there.
const map1 = anchor.mapOf(v1);
const noteOn = (quote) => { const at = anchor.place(map1, quote, null, 0); return { quote, anchor: anchor.anchorAt(map1, at, anchor.squeeze(quote).length), heading: 'chapter-one', headingText: 'Chapter one' }; };
const heads = [{ slug: 'chapter-one', text: 'Chapter one' }, { slug: 'closing-words', text: 'Closing words' }];
const moved = planCarry(noteOn('order of use'), v2, anchor, heads);
check(moved.placed === 'exact' && moved.quote === 'order of use' && moved.anchor?.block, 'a paragraph moved whole: placed exactly, by its words');
const edited = planCarry(noteOn('cache keeps the most recent'), v2, anchor, heads);
check(edited.placed === 'nearby' && edited.quote === 'cache holds the most recent' && edited.quoteFrom === 'cache keeps the most recent', `a paragraph edited by one word, beside an unchanged neighbour: nearby, the new words, the old kept (${JSON.stringify(edited)})`);
const gone = planCarry(noteOn('finds an entry in constant time'), v2, anchor, heads);
check(gone.placed === 'heading' && gone.heading === 'chapter-one' && gone.quoteFrom === 'finds an entry in constant time', `a paragraph gone: on its heading, the words kept (${gone.placed})`);
const lostOne = planCarry({ quote: 'finds an entry in constant time', heading: 'nowhere', headingText: 'Nowhere' }, v2, anchor, heads);
check(lostOne.placed === 'lost' && lostOne.quote === 'finds an entry in constant time', 'no heading either: lost, with its words');
const far = planCarry({ quote: 'cache keeps the most recent' }, v2, anchor, heads);   // no anchor at all: the fuzzy search over every block
check(far.placed === 'fuzzy' && far.quote === 'cache holds the most recent', `with no anchor, the best block over the whole document (${far.placed})`);
const headingNote = planCarry({ quote: '', heading: 'closing-words', headingText: 'Closing words' }, v2, anchor, heads);
check(headingNote.placed === 'heading' && headingNote.heading === 'closing-words', 'a note on a heading goes on the same heading');
// A page's blocks as htmlBlocks gives them, the white space between elements among them: the new words are read
// from the block they are in (28 November 2026: they were read from the block that many entries along, white space counted).
const gapped = planCarry({ quote: 'cache keeps the most recent' }, ['\n  ', v2[0], '\n  ', v2[1], '\n', v2[2]], anchor, heads);
check(gapped.placed === 'fuzzy' && gapped.quote === 'cache holds the most recent', `white space between a page's blocks does not move where the words are read from (${gapped.quote})`);
console.log(`carry: ${n - bad} of ${n} checks ok`);
if (bad) process.exit(1);
