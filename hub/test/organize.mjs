import { readFileSync } from 'node:fs';
// Organize (hub/js/organize.js) in Node: a draft made, kept and read back (damaged too), tags put on and taken off
// cancelling each other, renames planned through, details only where they differ, collections, versions, copies,
// the table's lines, what it shows and in which order, the duplicates, and the plan of what Apply writes.
//   node test/organize.mjs
import {
  emptyDraft, validDraft, addTags, dropTags, setFields, renameInDraft, through, newCollection, addToNew, sayAlike, markRemove, keepHash, hashFresh,
  rowOf, filterRows, byTermsHeld, sortRows, sameSize, exactSets, keeperOf, planApply, tagsAfter, overLimits, HUB_COLLS_MOST, collectionsOf, draftCount, changeLines, dropChange, forgetPath,
  afterApply, keepable, nextApply, editCollection, collectionsEdited, APPLY_STEPS, PATHS_MOST, typeOf, rowSets, setNames, keepPattern, keepOne, matchSet, pickLines,
} from '../js/organize.js';
import { keptBy, keptSays, holdsKept, withoutKept } from '../js/keptby.js';
let n = 0, bad = 0;
const check = (ok, what) => { n++; if (!ok) { bad++; console.log('FAIL  ' + what); } };
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ---- the draft --------------------------------------------------------------------------------------------------
const d = emptyDraft(1);
addTags(d, ['a/1.md', 'a/2.md'], ['Course: Week One', 'raft']);
check(eq(d.add['a/1.md'], ['Course:Week One', 'raft']), `tags put on, cleaned as names are, nested with a colon (${JSON.stringify(d.add['a/1.md'])})`);
addTags(d, ['a/1.md'], ['RAFT']);
check(d.add['a/1.md'].length === 2, 'a tag put on twice (in another case) is there once');
dropTags(d, ['a/1.md'], ['raft']);
check(eq(d.add['a/1.md'], ['Course:Week One']) && !d.drop['a/1.md'], 'taking off a tag that was only to be put on cancels it, and is not a removal');
dropTags(d, ['b/3.md'], ['old']);
addTags(d, ['b/3.md'], ['old']);
check(!d.drop['b/3.md'] && !d.add['b/3.md'], 'putting back a tag that was to be taken off cancels it the other way');
dropTags(d, ['b/3.md'], ['old']);
setFields(d, ['m/1.mp3', 'm/2.mp3'], { album: 'Blue', track: '03', year: 'nineteen' });
check(eq(d.meta['m/1.mp3'], { album: 'Blue', track: 3 }), `details cleaned, a year that is not one left out (${JSON.stringify(d.meta['m/1.mp3'])})`);
setFields(d, ['m/2.mp3'], { album: null, artist: '' });
check(eq(d.meta['m/2.mp3'], { track: 3, artist: '' }), 'null takes a field out of the draft; empty is kept, meaning "none"');
renameInDraft(d, 'raft', 'papers:raft');
check(!renameInDraft(d, 'x', 'X'), 'a rename to the same name (in another case) is not kept');
check(through('raft:notes', d.renames) === 'papers:raft:notes' && through('rafting', d.renames) === 'rafting', 'a rename takes its children with it, and nothing that only begins the same');
const c = newCollection(d, { name: 'Distributed systems', tags: ['raft', 'paxos'], paths: ['a/1.md'] }, () => 'cTEST1');
check(c && c.id === 'cTEST1' && eq(c.tags, ['raft', 'paxos']), 'a collection to make: its tags');
check(addToNew(d, 'cTEST1', ['a/1.md', 'a/2.md']) === 1, 'files put in a collection of the draft: only the new counted');
sayAlike(d, ['v/a.pdf', 'v/a 2.pdf']);
sayAlike(d, ['v/b.pdf', 'v/c.pdf'], false);
markRemove(d, ['x/copy.mp3', 'x/copy.mp3']);
check(d.remove.length === 1, 'a copy to remove is held once');
keepHash(d, 'x/copy.mp3', { sha256: 'a'.repeat(64), size: 10, changed: 5 });
check(hashFresh(d.hashes['x/copy.mp3'], 10, 5) && !hashFresh(d.hashes['x/copy.mp3'], 11, 5) && !hashFresh(d.hashes['x/copy.mp3'], 10, 6), 'a content check holds while the size and time do');
check(draftCount(d) === 3 + 1 + 2 + 1 + 1 + 2 + 1, `the changes counted (${draftCount(d)})`);

// Kept and read back, and a damaged one.
const back = validDraft(keepable(d));
check(eq(keepable(back).add, keepable(d).add) && eq(back.renames, d.renames) && eq(back.colls, d.colls) && eq(back.remove, d.remove) && back.hashes['x/copy.mp3'].sha256 === 'a'.repeat(64), 'a draft kept and read back is the same');
const junk = validDraft({ add: { ok: ['t'], ['bad\u0001']: ['t'], __proto__: ['evil'] }, meta: { p: { album: 'x', nope: 'y' } }, renames: [{ from: 'a', to: 'a' }, { from: 1 }], colls: [{ id: '../x', name: 'n' }, { id: 'ok1', name: '' }], view: { tab: 'nowhere', sort: { col: 'evil' }, sel: 'no' }, applying: { done: ['copy', 'rm -rf'] } });
check(eq(Object.keys(junk.add), ['ok']) && eq(junk.meta.p, { album: 'x' }) && !junk.renames.length && !junk.colls.length, 'a damaged draft keeps only what a draft may hold');
check(junk.view.tab === 'files' && junk.view.sort.col === 'folder' && eq(junk.view.sel, []) && eq(junk.applying.done, ['copy']), 'and its view and progress fall back to the start');
const proto = validDraft(JSON.parse('{"add":{"__proto__":["x"]}}'));
addTags(proto, ['__proto__', 'constructor'], ['y']);
check(({}).x === undefined && Object.getPrototypeOf(proto.add) === null && eq(proto.add['__proto__'], ['x', 'y']) && eq(proto.add.constructor, ['y']), '"__proto__" as a path is a path like any other, and nothing is polluted');
const many = emptyDraft();
const lots = Array.from({ length: PATHS_MOST + 5 }, (_, i) => 'f/' + i);
check(addTags(many, lots, ['t']) === 5 && Object.keys(many.add).length === PATHS_MOST, 'past the bound, what could not be held is counted, not lost silently');

// ---- the table ----------------------------------------------------------------------------------------------------
const tagsNow = { 'a/1.md': [{ tag: 'raft', how: 'own' }, { tag: 'course', how: 'folder' }], 'b/3.md': [{ tag: 'old', how: 'own' }], 'c/4.md': [] };
const ctx = { draft: d, kind: (it) => (it.path.endsWith('.mp3') ? 'music' : 'document'), tags: (p) => tagsNow[p] || [], details: (p) => (p === 'm/1.mp3' ? { album: 'Blue', artist: 'Me' } : {}), exact: (p) => (p.startsWith('x/') ? 0 : -1), similar: () => -1 };
const items = [
  { path: 'a/1.md', changed: 30, size: 100 }, { path: 'a/2.md', changed: 20, size: 100 }, { path: 'b/3.md', changed: 10, size: null },
  { path: 'c/4.md', changed: 5, size: 7 }, { path: 'm/1.mp3', changed: 1, size: 5000 }, { path: 'x/copy.mp3', changed: 1, size: 10 }, { path: 'top.md', changed: 2, size: 1 },
];
const rows = items.map((it) => rowOf(it, ctx));
check(JSON.stringify(items.map((it) => rowOf(it, { ...ctx, ...rowSets(d) }))) === JSON.stringify(rows), 'the lines are the same with the draft\'s Sets made once for the table');
const r1 = rows[0];
check(r1.tags[0].tag === 'papers:raft' && r1.adds.includes('Course:Week One') && r1.pending, 'a line: its tags under their new names, the tags to put on, marked as changed');
check(rows[2].tags[0].off, 'a tag of its own to be taken off is marked off');
check(rows[4].details.album === 'Blue' && rows[4].details.track === 3 && rows[4].edited.includes('track'), 'its details: the draft\'s over the hub\'s');
check(typeOf('x/Y.Tar.GZ') === 'GZ' && rows[6].top === '' && rows[0].top === 'a', 'its type and its top folder');
check(eq(filterRows(rows, { show: 'untagged' }).map((r) => r.path), ['b/3.md', 'c/4.md', 'm/1.mp3', 'x/copy.mp3', 'top.md']), 'untagged: nothing carried once the draft is applied (b/3\'s one tag is coming off; a/2 has tags coming)');
check(eq(filterRows(rows, { q: '#papers' }).map((r) => r.path), ['a/1.md', 'a/2.md']), '"#papers" finds what is under it, through the rename (a/2 has it coming)');
check(eq(filterRows(rows, { q: 'blue' }).map((r) => r.path), ['m/1.mp3']), 'words find details too');
check(eq(filterRows(rows, { top: '/' }).map((r) => r.path), ['top.md']) && filterRows(rows, { kind: 'music' }).length === 2, 'by top folder (the files at the top) and by Kind');
// The find box read as the reader's search is: terms between ", ", each a string or keywords, every term or any.
check(eq(filterRows(rows, { q: 'b/3, m/1' }).map((r) => r.path), []) && eq(filterRows(rows, { q: 'b/3, m/1', any: true }).map((r) => r.path), ['b/3.md', 'm/1.mp3']), 'two terms: a file with both, or with either when any will do');
check(eq(filterRows(rows, { q: 'blue mp3' }).map((r) => r.path), ['m/1.mp3']), 'a term\'s words as keywords, in any order, across the name and the details');
check(eq(filterRows(rows, { q: '#papers, a/1' }).map((r) => r.path), ['a/1.md']) && filterRows(rows, { q: '#papers, a/1', any: true }).length === 2, 'a #tag term with a words term: both, or either');
{   // several terms (1 December 2026, asked): the lines holding the most of them first, the column's order within
  const q = { q: 'md, #papers, a/1', any: true }, got = byTermsHeld(sortRows(filterRows(rows, q), { col: 'name', dir: 1 }), q).map((r) => r.path);
  check(got[0] === 'a/1.md' && got[1] === 'a/2.md' && got.slice(2).every((p) => p.endsWith('.md')), 'any of several terms: a/1 (three at once) first, a/2 (two) next, then the files with one');
  check(eq(byTermsHeld(rows, { q: 'blue' }), rows) && eq(byTermsHeld(rows, {}), rows), '  one term, or none: the order as it came');
}
check(validDraft({ view: { any: true } }).view.any === true && validDraft({ view: {} }).view.any === true && validDraft({ view: { any: false } }).view.any === false, 'every or any is kept for picking up; any term unless every term was chosen');
check(eq(filterRows(rows, { show: 'exact' }).map((r) => r.path), ['x/copy.mp3']) && filterRows(rows, { show: 'changed' }).length >= 4, 'exact copies, and what has changes');
const bySize = sortRows(rows, { col: 'size', dir: -1 }).map((r) => r.path);
check(bySize[0] === 'm/1.mp3' && bySize[bySize.length - 1] === 'b/3.md', 'by size, largest first, an unknown size last');
check(sortRows(rows, { col: 'size', dir: 1 }).pop().path === 'b/3.md', 'an unknown size is last the other way too');
check(eq(sortRows([{ path: 'f/10', name: '10', folder: 'f' }, { path: 'f/2', name: '2', folder: 'f' }].map((x) => ({ ...x, tags: [], adds: [] })), { col: 'name', dir: 1 }).map((r) => r.name), ['2', '10']), 'names with numbers by their value');
const timed = [{ path: 'x/a', added: 300, opened: 0 }, { path: 'x/b', added: 0, opened: 50 }, { path: 'x/c', added: 100, opened: 900 }].map((it) => rowOf(it, { draft: emptyDraft() }));
check(timed[1].added === null && timed[0].opened === null && timed[2].opened === 900, 'a time not known is none, not 1970');
check(eq(sortRows(timed, { col: 'added', dir: -1 }).map((r) => r.path), ['x/a', 'x/c', 'x/b']) && eq(sortRows(timed, { col: 'added', dir: 1 }).map((r) => r.path), ['x/c', 'x/a', 'x/b']), 'by when added, the latest first or last, one not known last either way');
// The review of pull request 85: a folder whose name begins another's is not mixed with it; Name sorts by the name
// shown (one given in the draft); a column given its own key (the pattern's new names) sorts by it, unknown last.
{
  const mk = (path, extra = {}) => ({ path, folder: path.split('/')[0], name: path.split('/')[1], tags: [], adds: [], ...extra });
  const js = [mk('Java/Arrays.md'), mk('JavaScript/Basics.md'), mk('Java/Threads.md'), mk('JavaScript/Closures.md')];
  check(eq(sortRows(js, { col: 'folder', dir: 1 }).map((r) => r.path), ['Java/Arrays.md', 'Java/Threads.md', 'JavaScript/Basics.md', 'JavaScript/Closures.md']), 'by folder: "Java" whole before "JavaScript", not mixed');
  const named = [mk('b/a.pdf', { newName: 'Zeta.pdf' }), mk('b/m.pdf'), mk('b/z.pdf', { newName: 'Alpha.pdf' })];
  check(eq(sortRows(named, { col: 'name', dir: 1 }).map((r) => r.newName || r.name), ['Alpha.pdf', 'm.pdf', 'Zeta.pdf']), 'by name: the name shown, one given in the draft');
  const to = { 'b/a.pdf': 'Q', 'b/z.pdf': 'B' };
  check(eq(sortRows(named, { col: 'tags', dir: 1 }, { tags: (r) => to[r.path] || null }).map((r) => r.path), ['b/z.pdf', 'b/a.pdf', 'b/m.pdf']), 'a column with a key of its own (the new names) by it, one without last');
}
check(eq(sortRows(timed, { col: 'opened', dir: -1 }).map((r) => r.path), ['x/c', 'x/b', 'x/a']), 'by when opened here, the latest first, one never opened last');
check(validDraft({ view: { sort: { col: 'opened', dir: -1 } } }).view.sort.col === 'opened', 'the order by when opened is kept for picking up');

// ---- duplicates -----------------------------------------------------------------------------------------------------
const ss = sameSize(rows);
check(eq(ss, [{ size: 100, paths: ['a/1.md', 'a/2.md'] }]), 'files of one size are what is worth checking by content');
const hashes = Object.assign(Object.create(null), { 'a/1.md': { sha256: 'b'.repeat(64), size: 100 }, 'a/2.md': { sha256: 'b'.repeat(64), size: 100 }, 'z.md': { sha256: 'c'.repeat(64), size: 1 } });
check(eq(exactSets(hashes).map((s) => s.paths), [['a/1.md', 'a/2.md']]), 'the same SHA-256 and size are one set');
check(exactSets(hashes, new Set(['a/1.md'])).length === 0, 'a file no longer there is left out of a set');
check(keeperOf(['deep/er/a.md', 'a.md', 'b.md'], (p) => ({ notes: p === 'b.md' ? 1 : 0 })) === 'b.md' && keeperOf(['deep/er/a.md', 'z/a.md']) === 'z/a.md', 'the copy kept: the one with notes, else the one filed highest');

// ---- the plan -------------------------------------------------------------------------------------------------------
const plan = planApply(d, { tags: ctx.tags, details: ctx.details, exists: (p) => p !== 'gone.md', notes: (p) => (p === 'x/copy.mp3' ? 0 : 0), alike: { same: [], apart: [['v/c.pdf', 'v/b.pdf']] } });
check(eq(plan.renames, [{ from: 'raft', to: 'papers:raft' }]), 'renames first, in order');
check(plan.put.some((x) => x.tag === 'Course:Week One' && eq(x.paths, ['a/1.md', 'a/2.md'])), 'a tag put on files, once for all of them');
check(plan.out.some((x) => x.tag === 'old' && eq(x.paths, ['b/3.md'])), 'a tag the file holds itself is taken off');
check(plan.meta.length === 1 && eq(plan.meta[0].fields, { track: 3 }) && eq(plan.meta[0].paths, ['m/1.mp3', 'm/2.mp3']), `details only where they differ from the hub's (the album is Blue already, "none" where there is none), files given the same as one write (${JSON.stringify(plan.meta)})`);
check(plan.colls[0].own === 'Distributed-systems' && plan.colls[0].tags[0] === 'Distributed-systems' && plan.colls[0].tags.includes('papers:raft'), 'a collection: its own tag first, its tags through the renames');
check(plan.alike.same.length === 1 && plan.alike.apart.length === 0, 'versions said already on the hub are not said again');
check(eq(plan.remove, ['x/copy.mp3']), 'a copy with no notes is removed');
const p2 = planApply({ ...emptyDraft(), remove: ['n.md'], drop: Object.assign(Object.create(null), { 'a/1.md': ['course'] }), add: Object.assign(Object.create(null), { 'gone.md': ['t'] }) }, { tags: ctx.tags, exists: (p) => p !== 'gone.md', notes: () => 2 });
check(eq(p2.keepNotes, ['n.md']) && !p2.remove.length, 'a copy with notes on it is never removed');
check(p2.notOut.some((x) => x.tag === 'course') && !p2.out.length, 'a tag the file has from its folder cannot be taken off one file: said, not done');
check(eq(p2.gone, ['gone.md']) && !p2.put.length, 'a file no longer on the hub is left out and named');
const groups = [{ tag: 'old', items: [{ target: 'b/3.md' }, { target: 'b/keep.md' }], ts: 1 }];
const after = tagsAfter(groups, plan, { now: 9 });
check(eq(after.find((g) => g.tag === 'old').items.map((x) => x.target), ['b/keep.md']) && groups[0].items.length === 2, 'the tags after: what was taken off is gone, the list given is left as it was');
check(after.find((g) => g.tag === 'Course:Week One').items.length === 2 && after.find((g) => g.tag === 'Distributed-systems').items.length === 2, 'tags put on, and the collection\'s own tag holding its files');
check(eq(collectionsOf(plan, 9)[0], { id: 'cTEST1', name: 'Distributed systems', ts: 9, v: 2, own: 'Distributed-systems', tags: plan.colls[0].tags, items: [] }), 'a collection made as a group of tags');
check(eq(tagsAfter(after, plan, { now: 10 }).map((g) => g.items.length), after.map((g) => g.items.length)), 'the tags after, applied twice, are the same');

// ---- looking over and taking back -------------------------------------------------------------------------------------
const lines = changeLines(d);
check(lines[0].kind === 'rename' && lines.some((l) => l.kind === 'add' && l.paths.length === 2) && lines.some((l) => l.kind === 'remove'), 'the draft as lines: renames first, a tag put on many as one line');
const d2 = validDraft(keepable(d));
dropChange(d2, lines.find((l) => l.kind === 'add' && l.tag === 'Course:Week One').undo);
check(!d2.add['a/1.md'] && eq(d2.add['a/2.md'], ['raft']), 'a line taken back takes the tag off every file it was for, and only that tag');
dropChange(d2, lines.find((l) => l.kind === 'meta' && l.field === 'track').undo);
check(eq(d2.meta['m/1.mp3'], { album: 'Blue' }) && eq(d2.meta['m/2.mp3'], { artist: '' }), 'a field taken back, from every file it was for, the rest left');
forgetPath(d2, 'x/copy.mp3');
check(!d2.remove.length, 'everything said of one file taken back');
const done = afterApply(d, ['3 tags'], '.hub.moveover.x.json', 50);
check(draftCount(done) === 0 && done.hashes['x/copy.mp3'] && done.last.copy === '.hub.moveover.x.json' && done.view.tab === d.view.tab, 'after applying: an empty draft, the content checks and the record kept');
check(nextApply(['copy', 'folders']) === 'renames' && nextApply(APPLY_STEPS) === null, 'applying goes on from the first step not done');
{
  const kept = validDraft({ applying: { done: ['copy'], copy: 'c', said: ['one', 2, 'x'.repeat(3000)], renamed: ['#a → #a:b', {}] } }).applying;
  check(eq(kept.said.map((x) => x.length), [3, 2000]) && eq(kept.renamed, ['#a → #a:b']), 'a run stopped part way keeps what it had done and said, as text, cut to its bounds');
}

// Names the hub is to show (by pattern, js/rename.js): kept in the draft, planned only where they differ, taken back.
const nd = emptyDraft();
setNames(nd, { 'b/x.pdf': 'Ada - Art (2019).pdf', 'b/y.pdf': 'a/b\u0001c.pdf', 'b/z.pdf': 'Same.pdf' });
check(nd.names['b/x.pdf'] === 'Ada - Art (2019).pdf' && nd.names['b/y.pdf'] === 'a-b c.pdf', `names kept, cleaned of slashes and control characters (${nd.names['b/y.pdf']})`);
setNames(nd, { 'b/y.pdf': null });
check(!('b/y.pdf' in nd.names), 'null takes a name out of the draft');
const np = planApply(nd, { exists: () => true, nameOf: (p) => (p === 'b/z.pdf' ? 'Same.pdf' : p.split('/').pop()) });
check(eq(np.names, [{ path: 'b/x.pdf', name: 'Ada - Art (2019).pdf' }]), 'only names that differ from what the hub shows now are written');
check(rowOf({ path: 'b/x.pdf' }, { draft: nd }).newName === 'Ada - Art (2019).pdf' && rowOf({ path: 'b/x.pdf' }, { draft: nd }).pending, 'a line shows its new name, and is changed');
const nl = changeLines(nd).find((l) => l.kind === 'names');
check(nl && nl.paths.length === 2 && eq(nl.examples[0], ['x.pdf', 'Ada - Art (2019).pdf']), 'the names as one line of the draft, with examples');
dropChange(nd, nl.undo);
check(Object.keys(nd.names).length === 0, 'taken back, every name goes');
keepPattern(nd, '{a} - {b}', '{b} - {a}'); keepPattern(nd, '{x}', '{x}'); keepPattern(nd, '{a} - {b}', '{b} - {a}');
const kept2 = validDraft(keepable(nd));
check(eq(kept2.view.patterns, [{ match: '{a} - {b}', to: '{b} - {a}' }, { match: '{x}', to: '{x}' }]), 'patterns used lately kept, the newest first, each once, through a reload');
check(APPLY_STEPS.indexOf('names') > APPLY_STEPS.indexOf('details') && APPLY_STEPS.indexOf('names') < APPLY_STEPS.indexOf('remove'), 'names are applied after the details and before copies are taken off');

// The hub's limits, measured before Apply (MIGRATION-READINESS.md, G7): the collections only; the tags have none (24 November 2026).
{
  const tagOf = (name, k) => ({ tag: name, items: Array.from({ length: k }, (_, i) => ({ target: `${name}/${i}.md` })) });
  check(eq(overLimits({ groups: [tagOf('everything', 50000), ...Array.from({ length: 3000 }, (_, i) => tagOf('t' + i, 1))], collections: Array.from({ length: 500 }, (_, i) => ({ id: 'c' + i })) }), []), 'limits: no limit on the tags (a tag of 50,000 things, 3000 tags), 500 collections within theirs');
  check(overLimits({ collections: Array.from({ length: 501 }, (_, i) => ({ id: 'c' + i })) }).some((t) => /501 collections/.test(t)), 'limits: 501 collections are refused');
  const src = readFileSync(new URL('../../server-cpp/src/hub.cpp', import.meta.url), 'utf8');
  const c = /static const int COLLS_MOST = (\d+)/.exec(src);
  check(!!c && +c[1] === HUB_COLLS_MOST && !/TAG_ITEMS_EACH|TAG_ITEMS_ALL|TAGS_MOST/.test(src), 'limits: the same as the server’s (hub.cpp), which has none on the tags');
}

// A file another program keeps in the workspace (js/keptby.js; 23 November 2026: the job app's Apps/JobAppApp/): a line
// of the table saying whose, and nothing of a draft may name it.
{
  const SHA = 'ab'.repeat(32), ATT = `Apps/JobAppApp/attachments/${SHA}.bin`, SYNC = `Apps/JobAppApp/sync/${'cd'.repeat(32)}.bin`, CV = 'papers/cv.pdf';
  check(keptBy(ATT)?.id === 'job-app' && keptBy(SYNC) && keptBy('apps/jobappapp/x.bin') && keptBy('Apps/JobAppApp'), 'the job app\'s folder and what is in it are its own, whatever the case');
  check(!keptBy('Apps/JobAppApp 2/x.bin') && !keptBy('Apps/Writings/writings.json') && !keptBy('Apps/YouTube Shelf/youtube-shelf.json') && !keptBy('x/Apps/JobAppApp/y.bin') && !keptBy('') && !keptBy(null), 'a folder named alike, the hub\'s own apps\' files and the same name deeper are not');
  check(keptSays(ATT) === 'kept by the job app' && keptSays(CV) === '', 'what a line says of it');
  check(holdsKept('Apps')?.id === 'job-app' && holdsKept('apps/') && holdsKept('Apps/JobAppApp') && holdsKept('Apps/JobAppApp/sync') && !holdsKept('Apps/Writings') && !holdsKept('App') && !holdsKept('Apps/JobAppApp 2') && !holdsKept('papers') && !holdsKept(''), 'a folder that is its folder, is in it or holds it is not one to remove whole; one beside it is');
  check(eq(withoutKept([[CV, ATT], [CV, 'old/cv.pdf', ATT], [ATT, SYNC], 'x', null]), [[CV, 'old/cv.pdf']]), 'sets of the same bytes without them: a set left with one path is none');
  const kd = emptyDraft(1);
  addTags(kd, [ATT, CV], ['jobs']); dropTags(kd, [ATT], ['old']); setFields(kd, [ATT, CV], { title: 'CV' }); setNames(kd, { [ATT]: 'cv.bin', [CV]: 'My CV.pdf' });
  const kc = newCollection(kd, { name: 'Jobs', paths: [ATT, CV] }, () => 'k1');
  addToNew(kd, 'k1', [SYNC]);
  markRemove(kd, [ATT, SYNC]);
  keepHash(kd, ATT, { sha256: SHA, size: 9 }); keepHash(kd, CV, { sha256: SHA, size: 9 }); keepHash(kd, 'old/cv.pdf', { sha256: SHA, size: 9 });
  check(!kd.add[ATT] && !kd.drop[ATT] && !kd.meta[ATT] && !kd.names[ATT] && !kd.hashes[ATT] && eq(kc.paths, [CV]) && kd.remove.length === 0, 'no tag, detail, name, collection, hash or removal is held for one');
  check(eq(kd.add[CV], ['jobs']) && kd.meta[CV].title === 'CV' && kd.names[CV] === 'My CV.pdf' && kd.hashes[CV], 'the user\'s own file beside it is held as ever');
  check(sayAlike(kd, [ATT, CV]) === false && kd.alike.same.length === 0, 'never said a version of a document');
  // A draft kept before the rule, or changed by hand, is shed of them when read.
  const old = keepable(emptyDraft(1));
  old.add[ATT] = ['x']; old.meta[ATT] = { title: 'x' }; old.names[ATT] = 'x.bin'; old.remove = [ATT, 'old/cv.pdf']; old.hashes[ATT] = { sha256: SHA, size: 9, changed: 0 };
  old.colls = [{ id: 'c1', name: 'C', tags: [], paths: [ATT, CV] }]; old.alike = { same: [[ATT, CV], [CV, 'old/cv.pdf', ATT]], apart: [[ATT, CV]] }; old.view = { sel: [ATT, CV] };
  const shed = validDraft(old);
  check(!shed.add[ATT] && !shed.meta[ATT] && !shed.names[ATT] && !shed.hashes[ATT] && eq(shed.remove, ['old/cv.pdf']) && eq(shed.colls[0].paths, [CV]) && eq(shed.alike.same, [[CV, 'old/cv.pdf']]) && shed.alike.apart.length === 0 && eq(shed.view.sel, [CV]), `a draft read back holds nothing of them (${JSON.stringify([shed.remove, shed.alike, shed.view.sel])})`);
  // Even a draft that got one past both: the plan takes none off.
  const forced = emptyDraft(1); forced.remove.push(ATT, 'old/cv.pdf');
  check(eq(planApply(forced, { exists: () => true }).remove, ['old/cv.pdf']), 'the plan never takes one off, whatever the draft holds');
  // The table: its line says whose, with nothing else on it; it is in no set.
  const ctx = { draft: kd, kind: () => 'pdf', tags: () => [{ tag: 'apps', how: 'folder' }], details: () => ({ title: 'T' }), exact: () => 3, similar: () => 4 };
  const row = rowOf({ path: ATT, size: 9, changed: 5, added: 4, opened: 6 }, ctx), mine = rowOf({ path: CV, size: 9, changed: 5 }, ctx), other = rowOf({ path: 'old/cv.pdf', size: 9, changed: 5 }, ctx);
  check(row.keptBy === 'kept by the job app' && row.kind === 'other' && row.tags.length === 0 && eq(row.details, {}) && row.exact === -1 && row.similar === -1 && !row.pending && !row.remove && row.size === 9, `its line: whose it is, its size, and nothing else (${JSON.stringify(row)})`);
  check(mine.keptBy === '' && mine.exact === 3 && mine.tags.length === 1, 'another line is as ever');
  check(eq(sameSize([row, mine]), []) && eq(sameSize([row, mine, other]).map((g) => g.paths), [['old/cv.pdf', CV]]), 'never one of the files of one size to check by content');
  check(eq(exactSets({ [ATT]: { sha256: SHA, size: 9 }, [CV]: { sha256: SHA, size: 9 } }), []) && eq(exactSets({ [ATT]: { sha256: SHA, size: 9 }, [CV]: { sha256: SHA, size: 9 }, 'old/cv.pdf': { sha256: SHA, size: 9 } })[0].paths, ['old/cv.pdf', CV]), 'never a member of a set of exact copies');
  check(keeperOf([ATT, 'a/b/c/deep.pdf']) === 'a/b/c/deep.pdf', 'never the copy "kept" of a set (so never what the others are taken off for)');
  check(filterRows([row, mine], { show: 'untagged' }).length === 0 && eq(filterRows([row, mine], { q: 'kept by the job' }).map((r) => r.path), [ATT]), 'not among the files with no tag; found by whose it is');
}

// ---- exact copies made the same, or made one (24 November 2026, asked) --------------------------------------------
{
  const H = 'b'.repeat(64), md = emptyDraft(1);
  const tagsOf = { 'x/a.pdf': [{ tag: 'papers', how: 'folder' }], 'y/a.pdf': [{ tag: 'raft', how: 'own' }], 'z/a.pdf': [] };
  const detailsOf = { 'x/a.pdf': { title: 'Raft' }, 'y/a.pdf': { title: 'raft (copy)', artist: 'Ongaro' }, 'z/a.pdf': {} };
  const ctx = { draft: md, tags: (p) => tagsOf[p], details: (p) => detailsOf[p] };
  const rows = ['x/a.pdf', 'y/a.pdf', 'z/a.pdf'].map((p) => rowOf({ path: p, size: 9 }, ctx));
  const made = matchSet(md, rows, 'x/a.pdf');
  check(eq(md.add['x/a.pdf'], ['raft']) && eq(md.add['y/a.pdf'], ['papers']) && eq(md.add['z/a.pdf'], ['papers', 'raft']), `the same tags on every copy (${JSON.stringify(md.add)})`);
  check(eq(md.meta['y/a.pdf'], { title: 'Raft' }) && eq(md.meta['z/a.pdf'], { title: 'Raft', artist: 'Ongaro' }) && eq(md.meta['x/a.pdf'], { artist: 'Ongaro' }), `the kept one's details win, a field one copy has given to all (${JSON.stringify(md.meta)})`);
  check(made === 8, `counted (${made})`);
  const again = ['x/a.pdf', 'y/a.pdf', 'z/a.pdf'].map((p) => rowOf({ path: p, size: 9 }, ctx));
  check(matchSet(md, again, 'x/a.pdf') === 0, 'made the same twice: nothing more');
  for (const p of ['x/a.pdf', 'y/a.pdf', 'z/a.pdf']) keepHash(md, p, { sha256: H, size: 9 });
  keepOne(md, 'x/a.pdf', ['x/a.pdf', 'y/a.pdf', 'z/a.pdf']);
  check(eq(md.remove, ['y/a.pdf', 'z/a.pdf']) && md.carry['y/a.pdf'] === 'x/a.pdf' && !('x/a.pdf' in md.carry), 'keep one: the others taken off, their notes to go on the one kept');
  const nOf = { 'y/a.pdf': 2 };
  let plan = planApply(md, { exists: () => true, notes: (p) => nOf[p] || 0, tags: (p) => tagsOf[p], details: (p) => detailsOf[p] });
  check(eq(plan.remove, ['y/a.pdf', 'z/a.pdf']) && eq(plan.carry, [{ from: 'y/a.pdf', to: 'x/a.pdf' }]) && !plan.keepNotes.length, `a copy with notes is taken off once its notes go on the kept one (${JSON.stringify(plan.carry)})`);
  keepHash(md, 'y/a.pdf', { sha256: 'c'.repeat(64), size: 9 });
  plan = planApply(md, { exists: () => true, notes: (p) => nOf[p] || 0 });
  check(eq(plan.keepNotes, ['y/a.pdf']) && !plan.carry.length, 'not when what was checked says they differ: it stays, with its notes');
  keepHash(md, 'y/a.pdf', { sha256: H, size: 9 });
  plan = planApply(md, { exists: (p) => p !== 'x/a.pdf', notes: (p) => nOf[p] || 0 });
  check(eq(plan.keepNotes, ['y/a.pdf']), 'not when the one kept is gone from the hub');
  const back = validDraft(keepable(md));
  check(back.carry['y/a.pdf'] === 'x/a.pdf', 'kept and read back');
  check(changeLines(md).find((l) => l.kind === 'remove' && l.paths[0] === 'y/a.pdf')?.to === 'x/a.pdf', 'its line says where the notes go');
  dropChange(md, { kind: 'remove', path: 'y/a.pdf' });
  check(!md.remove.includes('y/a.pdf') && !('y/a.pdf' in md.carry), 'taken back: kept, and nothing carried');
  markRemove(md, ['z/a.pdf'], false);
  check(!md.remove.length && !Object.keys(md.carry).length, 'kept after all: the same');
  const odd = validDraft({ remove: ['a.md'], carry: { 'a.md': 'a.md', 'b.md': 'c.md' } });
  check(!Object.keys(odd.carry).length, 'a carry onto itself, or for a copy not taken off, is dropped when read');
}

// ---- picking lines as a file manager does (24 November 2026, asked) ----------------------------------------------
{
  const o = ['a', 'b', 'c', 'd', 'e', 'f'], go = (st, act, opt) => pickLines(o, st, act, opt);
  let st = go({ sel: ['x'] }, { how: 'one', path: 'b' });
  check(eq(st.sel, ['b']) && st.anchor === 'b' && st.cursor === 'b', 'a click: that line alone, and the start of a range');
  st = go(st, { how: 'range', path: 'e', mode: 'only' });
  check(eq(st.sel, ['b', 'c', 'd', 'e']) && st.anchor === 'b' && st.cursor === 'e', `Shift-click: every line between, the anchor kept (${st.sel})`);
  st = go(st, { how: 'range', path: 'a', mode: 'only' });
  check(eq(st.sel, ['a', 'b']), 'Shift-click above the anchor: the range turns round it, what was below let go');
  st = go(st, { how: 'toggle', path: 'e' });
  check(eq(st.sel, ['a', 'b', 'e']) && st.anchor === 'e', '⌘/Ctrl-click: one more, the others kept, the anchor moved there');
  st = go(st, { how: 'toggle', path: 'a' });
  check(eq(st.sel, ['b', 'e']), '⌘/Ctrl-click on a picked line: let go');
  st = go({ ...st, anchor: 'e' }, { how: 'range', path: 'f', mode: 'add' });
  check(eq(st.sel, ['b', 'e', 'f']), '⌘-Shift-click: the range added to what was picked');
  st = go({ sel: ['a', 'b', 'c', 'd'], anchor: 'a' }, { how: 'range', path: 'c', mode: 'off' });
  check(eq(st.sel, ['d']), 'Shift on a tick taken off: the range let go');
  st = go({ sel: [] }, { how: 'step', by: 1 });
  check(eq(st.sel, ['a']) && st.cursor === 'a', 'the down arrow with nothing yet: the first line');
  st = go(st, { how: 'step', by: 1, extend: true });
  st = go(st, { how: 'step', by: 1, extend: true });
  check(eq(st.sel, ['a', 'b', 'c']) && st.anchor === 'a' && st.cursor === 'c', `Shift and the arrows stretch from the anchor (${st.sel})`);
  st = go(st, { how: 'step', by: Infinity });
  check(eq(st.sel, ['f']) && st.cursor === 'f', 'End: the last line alone');
  st = go(st, { how: 'step', by: 1 });
  check(st.cursor === 'f', 'past the last line: it stays there');
  st = go({ sel: ['zz'] }, { how: 'all' });
  check(eq(st.sel, ['zz', ...o]), '⌘A: every line shown, what was picked under another filter kept');
  check(eq(go(st, { how: 'none' }).sel, []), 'Escape: nothing picked');
  st = go({ sel: [] }, { how: 'range', path: 'c', mode: 'only' }, { can: (p) => p !== 'b' });
  check(eq(st.sel, ['c']), 'Shift-click with no anchor in sight: the line itself');
  st = go({ sel: [], anchor: 'a' }, { how: 'range', path: 'd', mode: 'only' }, { can: (p) => p !== 'b' });
  check(eq(st.sel, ['a', 'c', 'd']), 'a line never picked (another program\'s file) is left out of a range');
  st = go({ sel: [], anchor: 'a' }, { how: 'range', path: 'f', mode: 'only' }, { most: 3 });
  check(st.sel.length === 3 && st.over === 3, 'past the most at once: what could not be held is counted');
  check(eq(go({ sel: ['b'] }, { how: 'one', path: 'gone' }).sel, ['b']), 'a line no longer shown: nothing changes');
}

// ---- collections already on the hub, changed (the collection maker) ------------------------------------------------
{
  const ed = emptyDraft(1);
  check(editCollection(ed, 'c1', { add: ['#Papers', 'raft'], paths: ['a/1.md', 'a/1.md'] }) === 3, 'tags and files put in a collection on the hub, each once');
  check(editCollection(ed, 'c1', { drop: ['papers'] }) === 1 && eq(ed.edits.c1.add, ['raft']) && !ed.edits.c1.drop.length, 'a tag dropped that was added in the draft takes the add back');
  editCollection(ed, 'c1', { drop: ['old'] });
  check(editCollection(ed, '../x', { add: ['t'] }) === 0 && !ed.edits['../x'], 'no collection with an id that is no id');
  check(draftCount(ed) === 3, `counted: a tag added, a tag dropped, a file (${draftCount(ed)})`);
  const back = validDraft(keepable(ed));
  check(eq(back.edits.c1, ed.edits.c1), 'kept and read back the same');
  const hub = { c1: { name: 'Reading list', v: 2, tags: ['old', 'week'] }, c2: { name: 'Old', tags: [] }, c3: { name: 'Shut', v: 2, tags: [], locked: true } };
  editCollection(ed, 'c2', { add: ['x'] }); editCollection(ed, 'c3', { add: ['x'] }); editCollection(ed, 'c9', { add: ['x'] });
  const pl = planApply(ed, { exists: (p) => p !== 'gone.md', coll: (id) => hub[id] || null });
  const e = pl.edits[0];
  check(pl.edits.length === 1 && e.own === 'Reading-list' && eq(e.add, ['Reading-list', 'raft']) && eq(e.drop, ['old']) && eq(e.paths, ['a/1.md']), `planned: its own tag made from its name for the files, the tags added and dropped (${JSON.stringify(e)})`);
  check(eq(pl.editsLeft.map((x) => x.why).sort(), ['gone', 'locked', 'old']), 'one of the old shape, locked or gone is left and said');
  const list = [{ id: 'c1', name: 'Reading list', v: 2, tags: ['old', 'week'], items: [] }, { id: 'c2', name: 'Old', items: [] }];
  const next = collectionsEdited(list, pl, 7);
  check(eq(next[0].tags, ['week', 'Reading-list', 'raft']) && next[0].own === 'Reading-list' && next[0].ts === 7 && list[0].tags.length === 2 && next[1] === list[1], `applied: tags, its own tag; the list given and the others as they were (${JSON.stringify(next[0])})`);
  check(eq(collectionsEdited(next, pl, 8)[0].tags, next[0].tags), 'applied twice, the same');
  check(tagsAfter([], pl, { now: 1 }).find((g) => g.tag === 'Reading-list')?.items.length === 1, 'the files go under its own tag');
  const later = afterApply(ed, ['done'], '', 9, pl.editsLeft);
  check(eq(Object.keys(later.edits).sort(), ['c2', 'c3']) && eq(later.edits.c3.add, ['x']) && !later.edits.c1 && !later.edits.c9, 'after applying: the changes to one locked or of the old shape wait in the draft, those applied and to one gone do not');
  check(draftCount(later) === 2 && eq(validDraft(keepable(later)).edits, keepable(later).edits), 'they are counted, and kept and read back the same');
  {
    const r = emptyDraft(); editCollection(r, 'c1', { paths: ['p/in.md'] });
    const sets = rowSets(r);
    check(rowOf({ path: 'p/in.md' }, { draft: r }).pending && rowOf({ path: 'p/in.md' }, { draft: r, ...sets }).pending && !rowOf({ path: 'p/out.md' }, { draft: r, ...sets }).pending, 'a file put in a collection on the hub is a changed line, with or without the Sets');
    check(filterRows([rowOf({ path: 'p/in.md' }, { draft: r, ...sets })], { show: 'changed' }).length === 1, 'and shown by "changed"');
  }
  const ln = changeLines(ed).find((l) => l.kind === 'edit' && l.id === 'c1');
  check(ln && eq(ln.add, ['raft']), 'a line in Changes');
  dropChange(ed, ln.undo);
  check(!ed.edits.c1, 'taken back from Changes');
  const fp = emptyDraft(); editCollection(fp, 'c1', { paths: ['z.md'] }); forgetPath(fp, 'z.md');
  check(!fp.edits.c1, 'a file forgotten takes its put-in with it');
  const withOwn = planApply((() => { const x = emptyDraft(); editCollection(x, 'c1', { paths: ['a/1.md'], drop: ['mine'] }); return x; })(), { coll: () => ({ name: 'N', v: 2, own: 'mine', tags: ['mine'] }) });
  check(eq(withOwn.edits[0].add, []) && eq(withOwn.edits[0].drop, []) && withOwn.edits[0].own === 'mine', 'files put in one with its own tag go under it, and that tag is not dropped with them');
}

console.log(`${n - bad} of ${n} checks passed`);
process.exit(bad ? 1 : 0);
