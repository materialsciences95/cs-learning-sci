// Links between annotations (hub/js/links.js) in Node, with the engine's grammar as installed: which note a link's
// target names in either form, a link written into what is typed, the picker's rows and their order, the way back, and
// that the engine's backlinks find a link by its id whatever its form (needs marginalia-engine 0.8.0).
//   node test/links.mjs          (MG_DIST=<folder> to read the engine's built files from elsewhere: an engine not yet released)
import { pathToFileURL, fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import { annId, annLink, linkLabel, forMarkdown, putLink, addLink, annotationRows, WayBack } from '../js/links.js';
const here = dirname(fileURLToPath(import.meta.url));
const engine = await import(pathToFileURL(join(process.env.MG_DIST || join(here, '../node_modules/marginalia-engine/dist'), 'notes.js')).href);
let n = 0, bad = 0;
const check = (ok, what) => { n++; if (!ok) { bad++; console.log('FAIL  ' + what); } };

check(annId('ann:m5k2x1') === 'm5k2x1' && annId('discrete-math/a%20b.md#note:m5k2x1') === 'm5k2x1' && annId('#note:q_1-z') === 'q_1-z', 'a link names its annotation by id, as ann:<id> or as path#note:<id>');
check(annId('a.md') === '' && annId('a.md#heading') === '' && annId('https://x.org/#note:abc') === '' && annId('ann:') === '' && annId('ann:a b') === '' && annId(null) === '', 'a document, a heading, a web address or nothing is no annotation');
check(annLink('some [words]\n here', 'k1') === '[some words here](ann:k1)' && linkLabel('', 'note') === 'note' && linkLabel('x'.repeat(80)).length === 61, 'a link\'s words: one line, no brackets, cut short');
check(linkLabel('see [the clocks](ann:a1) agree') === 'see the clocks agree', 'a link inside the words is its own words');
check(forMarkdown('see [a](ann:k1) and [b](x.md#note:k2), [c](ann:bad id)') === 'see [a](#note:k1) and [b](x.md#note:k2), [c](ann:bad id)', 'ann:<id> is drawn from the fragment form; the rest stays');

let p = putLink('see // here', 4, 2, '[w](ann:k)');
check(p.text === 'see [w](ann:k) here' && p.at === 14, `a link in place of the "//" (${JSON.stringify(p)})`);
p = putLink('see//', 3, 2, '[w](ann:k)');
check(p.text === 'see [w](ann:k) ' && p.at === 15, `a space before it where it would touch a word, and one after at the end (${JSON.stringify(p)})`);
p = putLink('', 0, 0, '[w](ann:k)');
check(p.text === '[w](ann:k) ' && p.at === 11, 'into an empty box');
p = putLink('ab', 1, 0, 'L');
check(p.text === 'a L b' && p.at === 4, `at the cursor, inside a word (${JSON.stringify(p)})`);
check(addLink('a note\n', '[w](ann:k)') === 'a note [w](ann:k)' && addLink('', '[w](ann:k)') === '[w](ann:k)', 'a link added at the end of a note already written, or as a bare highlight\'s first words');

const notes = [
  { id: 'a1', doc: 'time.md', quote: 'the clocks agree', text: 'why do they agree?', type: 'q', headingText: '2 Clocks', ts: '2026-11-01T10:00:00Z' },
  { id: 'a2', doc: 'time.md', quote: 'a bare highlight', text: '', type: 'u', ts: '2026-11-02T10:00:00Z' },
  { id: 'b1', doc: 'math/functions.md', quote: 'one to one', text: 'injective means [this](ann:a1)', headingText: '4.1 Injective', ts: '2026-10-01T10:00:00Z' },
  { id: 'c1', doc: 'old.md', quote: 'an old one', text: '', ts: '2026-11-05T10:00:00Z' },
  { id: 'r1', doc: 'time.md', replyTo: 'a1', text: 'a reply about clocks', ts: '2026-11-03T10:00:00Z' },
  { id: 'l1', doc: 'locked/x.md', quote: 'secret words', text: '', ts: '2026-11-06T10:00:00Z' },
  { id: 'e1', doc: 'time.md', quote: '', text: '', ts: '2026-11-06T10:00:00Z' },
  { id: 'm1', doc: 'talk.mp3', quote: '', text: '', media: { t: 754 }, headingText: '12:34', ts: '2026-11-04T10:00:00Z' },
];
const opts = { here: 'time.md', recent: ['math/functions.md', 'time.md'], nameOf: (d) => ({ 'time.md': 'Time', 'math/functions.md': 'Functions' })[d] || d, colorOf: (t) => ({ q: 'blue', u: 'red' })[t] || '', skip: (x) => x.doc.startsWith('locked/') };
let rows = annotationRows(notes, opts);
check(rows.map((r) => r.target).join() === 'ann:r1,ann:a2,ann:a1,ann:b1,ann:c1,ann:m1', `this document's first (newest first), then those opened lately, then the rest; a locked folder's and an empty one are not offered (${rows.map((r) => r.target)})`);
check(rows[0].group === 'This document' && rows[3].group === 'Opened lately' && rows[4].group === 'Other documents', 'each row says which group it is in');
check(rows[2].words === 'the clocks agree' && rows[2].note === 'why do they agree?' && rows[2].color === 'blue' && rows[2].doc === 'Time · 2 Clocks' && rows[2].label === 'why do they agree?', `a row: the words, the note, the colour, the document and its heading (${JSON.stringify(rows[2])})`);
check(rows[1].label === 'a bare highlight' && rows[1].note === '' && rows[3].note === 'injective means this' && rows[5].words === '12:34', 'a bare highlight goes by its words, a link in a note by its words, a moment by its time');
rows = annotationRows(notes, { ...opts, query: 'CLOCKS agree' });
check(rows.map((r) => r.target).join() === 'ann:a1', `typing filters on the words and the note (${rows.map((r) => r.target)})`);
rows = annotationRows(notes, { ...opts, query: 'functions' });
check(rows.map((r) => r.target).join() === 'ann:b1', 'and on the document\'s name');
check(annotationRows(notes, { ...opts, query: 'secret' }).length === 0 && annotationRows(notes, { ...opts, most: 2 }).length === 2, 'what is skipped is never found; at most so many rows');

const way = new WayBack(3);
way.leave({ path: 'a.md', note: 'n1', y: 10 });
way.leave({ path: 'a.md', note: 'n1', y: 40 });
check(way.size === 1 && way.top.y === 40, 'the same place left twice is one place, as it was last');
way.leave({ path: 'b.md', note: 'n2', y: 0 }); way.leave({ path: 'c.md', note: '', y: 0 }); way.leave({ path: 'd.md', note: '', y: 5 });
check(way.size === 3 && way.list[0].path === 'b.md', 'at most so many places, the oldest let go');
check(way.back().path === 'd.md' && way.back().path === 'c.md' && way.size === 1 && way.top.path === 'b.md', 'back returns them latest first');
way.leave(null); way.leave({});
check(way.size === 1, 'nowhere is not a place');
way.clear();
check(way.size === 0 && way.back() === null && way.top === null, 'cleared, there is nothing to go back to');

// The engine's part, as installed: both forms of a link are one annotation, and backlinks are by id.
if (typeof engine.backlinks !== 'function') check(false, 'marginalia-engine/notes has no backlinks(): the engine installed is older than 0.8.0 (npm run engine)');
else {
  const back = engine.backlinks(notes.concat([{ id: 'z1', doc: 'z.md', text: 'old form [w](time.md#note:a1), itself [me](ann:z1), gone [g](ann:nope)' }]));
  check(JSON.stringify(back.get('a1')) === '["b1","z1"]' && back.get('nope')?.join() === 'z1' && !back.has('z1'), `backlinks: by id in either form, a removed note's too, never a note's own (${JSON.stringify([...back])})`);
  const t = engine.parse('[w](math/functions.md#4-1-injective)')[0]?.target;
  check(t?.type === 'path' && engine.pathParts(t.path).fragment === '4-1-injective', 'a workspace path is a target of the grammar');
}
console.log(bad ? `links: ${bad} of ${n} checks FAILED` : `links: ${n} checks ok`);
process.exit(bad ? 1 : 0);
