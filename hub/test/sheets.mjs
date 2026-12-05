// The sheets' helpers (hub/js/sheets.js) on their own, in Node: what is a sheet and what is not, the merge of two
// lists made apart, what a rule finds (each part, and all of them), a carried note shown once, and the three layouts.
//   node test/sheets.mjs
import { validSheets, validRule, merge, threads, matches, matching, grouped, ruleLine, newId, sheetPath, isSheetPath, sheetIdOf, ID, onClip, rowKey, rowDoc, showsNotes, holdsBy, notesRule, sheetToCollection, arranged, cleanOrder, entryKey, inOrder, headingsOf, orderAdd, orderTake, orderMove, orderInto, orderRename, orderMoveGroup } from '../js/sheets.js';
import { validCollections } from '../js/collections.js';

let n = 0, bad = 0;
const check = (ok, what) => { n++; if (!ok) { bad++; console.log('FAIL  ' + what); } };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// Validity.
const raw = [
  { id: 's1', name: 'Q', ts: 3, rule: { types: ['question', 'bad id!', 'question'], kinds: ['highlight', 'nonsense'], where: ['a/', '', 7], days: 30.7, since: 5, words: '  proof  ', other: 1 }, group: 'type', items: [{ id: 'x' }], extra: true },
  { id: 's2', name: 'Picked', rule: { since: 12, days: 0 }, group: 'sideways', curated: true, items: [{ heading: 'First' }, { id: 'note-1' }, { id: 'bad id!' }, null], hidden: ['note-2', 'bad id!', 7] },
  { id: 'bad id', name: 'B', rule: {} }, { id: 's3', name: '', rule: {} }, { id: 's1', name: 'Twice' }, null, { id: 's4', name: 'No rule' },
];
const v = validSheets(raw);
check(same(v.map((s) => s.id), ['s1', 's2', 's4']), 'valid: a bad id, no name, an id seen twice and a null are left out: ' + v.map((s) => s.id));
check(same(v[0], { id: 's1', name: 'Q', ts: 3, rule: { types: ['question'], kinds: ['highlight'], where: ['a/'], days: 30, words: 'proof' }, group: 'type' }), 'valid: a live sheet keeps its rule cleaned, days before since, and no items: ' + JSON.stringify(v[0]));
check(same(v[1], { id: 's2', name: 'Picked', rule: { since: 12 }, group: 'doc', curated: true, items: [{ heading: 'First' }, { id: 'note-1' }], hidden: ['note-2'] }), 'valid: a curated sheet keeps its items and hidden ids, an unknown layout is by document: ' + JSON.stringify(v[1]));
check(same(v[2].rule, {}) && v[2].group === 'doc', 'valid: no rule is the empty rule');
check(validSheets('no') === null && validSheets(undefined) === null, 'valid: not a list is null');
check(same(validRule(null), {}) && same(validRule({ days: 99999 }), {}), 'a rule: nothing from nothing, days out of range left out');
check(ID.test(newId()) && newId() !== newId() && newId().startsWith('s'), 'an id is short, allowed, and new each time');
check(sheetPath('s1') === 'sheet:s1/' && isSheetPath('sheet:s1/') && !isSheetPath('sheet:s1') && !isSheetPath('collection:s1/') && sheetIdOf('sheet:s1/') === 's1' && sheetIdOf('x/') === '', 'a sheet\'s page, and the id in it');

// Merge: the later one whole; one side's own kept; nothing given is changed.
const a = [{ id: 'm', name: 'Old', ts: 1, rule: { types: ['q'] }, group: 'doc' }, { id: 'onlyA', name: 'A', rule: {}, group: 'doc' }];
const b = [{ id: 'm', name: 'New', ts: 2, rule: { words: 'x' }, group: 'date' }, { id: 'onlyB', name: 'B', rule: {}, group: 'doc' }];
const m = merge(a, b);
check(m.length === 3 && m[0].name === 'New' && same(m[0].rule, { words: 'x' }) && m[2].id === 'onlyB', 'merge: the later sheet whole, each side\'s own kept');
check(merge(b, a)[0].name === 'New' && a[0].name === 'Old', 'merge: the later wins whichever order, and what was given is left alone');

// The notes: two documents, three types, a thread, a carried copy, a moment of a recording.
const day = 86400000, now = Date.parse('2026-11-13T12:00:00Z'), at = (d) => new Date(now - d * day).toISOString();
const notes = [
  { id: 'n-q1', doc: 'maths/1.md', type: 'question', quote: 'injective', text: 'Why one to one?', status: 'open', ts: at(40), headingText: '4.1 Injective' },
  { id: 'n-r1', doc: 'maths/1.md', replyTo: 'n-q1', text: 'because of the Proof below', status: 'open', ts: at(2) },
  { id: 'n-r2', doc: 'maths/1.md', replyTo: 'n-r1', text: 'a reply to the reply', status: 'open', ts: at(1) },
  { id: 'n-h1', doc: 'maths/1.md', type: 'important', quote: 'surjective means onto', text: '', status: 'highlight', ts: at(20) },
  { id: 'n-a1', doc: 'c/pointers.md', type: 'question', quote: 'a pointer is an address', text: 'Of what?', status: 'answered', reply: 'Of an object.', ts: at(10) },
  { id: 'n-u1', doc: 'c/pointers.md', type: 'unclear', quote: 'décalage', text: '', status: 'highlight', ts: at(5) },
  { id: 'n-old', doc: 'maths/1.md', type: 'question', quote: 'bijective', text: 'Both?', status: 'open', ts: at(30) },
  { id: 'n-new', doc: 'maths/1-v2.md', type: 'question', quote: 'bijective', text: 'Both?', status: 'open', ts: at(3), from: { id: 'n-old', doc: 'maths/1.md', at: at(3) }, placed: 'exact' },
  { id: 'n-m1', doc: 'talks/a.mp3', text: 'listen again', status: 'open', ts: at(8), media: { t: 12 } },
  { id: 'n-lone', doc: 'c/pointers.md', replyTo: 'gone', text: 'a reply whose note was removed', status: 'open', ts: at(6) },
];
const th = threads(notes);
check(th.tops.length === 8 && same(th.under.get('n-q1').map((x) => x.id), ['n-r1', 'n-r2']) && th.tops.some((x) => x.id === 'n-lone'), 'threads: replies however deep under their note, oldest first; a reply to a removed note on its own');

const inFolder = (f) => (doc) => doc.startsWith(f);
const ids = (rule, ctx = {}) => matching({ rule }, notes, { now, inWhere: () => true, ...ctx }).map((r) => r.note.id);
check(same(ids({}), ['n-q1', 'n-h1', 'n-a1', 'n-m1', 'n-lone', 'n-u1', 'n-new']), 'no rule: every top note, oldest first, the carried one once (its copy): ' + ids({}));
check(same(ids({ types: ['question'] }), ['n-q1', 'n-a1', 'n-new']), 'types: only those: ' + ids({ types: ['question'] }));
check(same(ids({ types: ['question', 'unclear'] }), ['n-q1', 'n-a1', 'n-u1', 'n-new']), 'types: any one of them is enough');
check(same(ids({ kinds: ['highlight'] }), ['n-h1', 'n-u1']), 'kinds: bare highlights: ' + ids({ kinds: ['highlight'] }));
check(same(validRule({ kinds: ['open', 'answered'] }), {}) && same(ids(validRule({ kinds: ['answered'] })), ids({})), 'kinds: only the two; another is no kind, and narrows nothing once cleaned');
check(same(ids({ kinds: ['note'] }), ['n-q1', 'n-a1', 'n-m1', 'n-lone', 'n-new']), 'kinds: with a note (a moment of a recording too)');
check(same(ids({ where: ['c/'] }, { inWhere: inFolder('c/') }), ['n-a1', 'n-lone', 'n-u1']), 'where: only those documents');
check(same(ids({ where: ['maths/1.md'] }, { inWhere: (d) => d === 'maths/1.md' }), ['n-q1', 'n-old', 'n-h1']), 'where: the original of a carried note is shown where its copy is not among the found: ' + ids({ where: ['x'] }, { inWhere: (d) => d === 'maths/1.md' }));
check(same(ids({ days: 7 }), ['n-q1', 'n-lone', 'n-u1', 'n-new']), 'days: the last week, and an old note with a reply written since: ' + ids({ days: 7 }));
check(same(ids({ since: now - 15 * day }), ['n-q1', 'n-a1', 'n-m1', 'n-lone', 'n-u1', 'n-new']), 'since: from a time on');
check(same(ids({ words: 'PROOF' }), ['n-q1']) && same(ids({ words: 'decalage' }), ['n-u1']) && same(ids({ words: 'injective one' }), ['n-q1']) && same(ids({ words: 'object' }), []), 'words: in a reply, whatever the case or the accents, every word asked for; an old answer left on a note is not looked in');
check(same(ids({ types: ['question'], kinds: ['note'], where: ['maths/'], days: 7 }, { inWhere: inFolder('maths/') }), ['n-q1', 'n-new']), 'all the parts hold together');
check(matching({ rule: {} }, notes, { now, inWhere: () => true })[0].replies.length === 2, 'a found note comes with its replies');
check(matches({ kinds: ['highlight'] }, { quote: 'x', text: '  ' }, [], {}) && !matches({ kinds: ['highlight'] }, { text: '' }, [], {}), 'a bare highlight is words (or a moment) with nothing written');

// The layouts.
const rows = matching({ rule: {} }, notes, { now, inWhere: () => true });
const ctx = { docOrder: ['c/pointers.md', 'maths/1.md'], docTitle: (p) => 'T:' + p, types: ['important', 'question', 'unclear'], typeName: (t) => t.toUpperCase(), dayLabel: (ms) => new Date(ms).toISOString().slice(0, 10) };
const byDoc = grouped(rows, 'doc', ctx);
check(same(byDoc.map((g) => g.key), ['c/pointers.md', 'maths/1.md', 'maths/1-v2.md', 'talks/a.mp3']) && byDoc[0].label === 'T:c/pointers.md' && same(byDoc[0].rows.map((r) => r.note.id), ['n-a1', 'n-lone', 'n-u1']), 'by document: in the list\'s order, the rest by name after, each oldest first: ' + byDoc.map((g) => g.key));
const byType = grouped(rows, 'type', ctx);
check(same(byType.map((g) => g.label), ['IMPORTANT', 'QUESTION', 'UNCLEAR', 'No type']) && byType[3].rows.length === 2, 'by type: in the types\' order, those with none last: ' + byType.map((g) => g.label));
const byDate = grouped(rows, 'date', ctx);
check(byDate.length === 7 && byDate[0].rows[0].note.id === 'n-new' && byDate[6].rows[0].note.id === 'n-q1', 'by date: a day each, the latest first');
check(grouped([], 'doc', ctx).length === 0, 'nothing found, nothing laid out');

// A rule in a line.
const names = { typeName: (t) => t[0].toUpperCase() + t.slice(1), whereName: (t) => t.replace(/\/$/, ''), dateLabel: () => '1 Nov' };
check(ruleLine({}, names) === 'every highlight and note', 'a line: the empty rule');
check(ruleLine({ types: ['question', 'unclear'], kinds: ['note'], where: ['maths/', '#exam'], days: 30, words: 'proof' }, names) === 'Question, Unclear · with a note · in maths, #exam · the last 30 days · “proof”', 'a line: every part: ' + ruleLine({ types: ['question', 'unclear'], kinds: ['note'], where: ['maths/', '#exam'], days: 30, words: 'proof' }, names));
check(ruleLine({ since: 5 }, names) === 'since 1 Nov' && ruleLine({ days: 1 }, names) === 'the last day', 'a line: since a day, and one day');

// Clips in sheets (ORGANIZATION.md, Section 12, steps 1 and 2): a clip the rule finds is a row of its own, a bare
// highlight with no type; the notes written under it are its replies, not rows; without "clips" nothing changes.
{
  const clips = [{ path: 'Focus Aid clips/mac/c1.md', title: 'On consensus', ts: now - 3 * day }, { path: 'Focus Aid clips/mac/c2.md', title: 'Old clip', ts: now - 50 * day }];
  const isClip = (p) => p.startsWith('Focus Aid clips/');
  const withClips = [...notes,
    { id: 'n-c1', doc: 'Focus Aid clips/mac/c1.md', text: 'a reply to the clip', status: 'open', ts: at(1), via: { sheet: 's1' } },
    { id: 'n-c1r', doc: 'Focus Aid clips/mac/c1.md', replyTo: 'n-c1', text: 'and under it', status: 'open', ts: at(0.5) },
    { id: 'n-c1h', doc: 'Focus Aid clips/mac/c1.md', quote: 'a passage', text: '', status: 'highlight', ts: at(2) }];
  const keys = (rule, extra = {}) => matching({ rule }, withClips, { now, inWhere: () => true, clips, ...extra }).map(rowKey);
  check(!keys({}).some((k) => k.startsWith('clip:')) && keys({}).includes('n-c1'), 'without "clips": no clip rows, a reply to a clip is a note as before');
  const all = keys({ clips: true });
  check(all.includes('clip:Focus Aid clips/mac/c1.md') && all.includes('clip:Focus Aid clips/mac/c2.md') && !all.includes('n-c1') && all.includes('n-c1h'), `with "clips": each clip a row, the notes written under it not rows of their own, a highlight in it still one (${all})`);
  const row = matching({ rule: { clips: true } }, withClips, { now, inWhere: () => true, clips }).find((r) => r.clip?.path.endsWith('c1.md'));
  check(row.replies.map((x) => x.id).join() === 'n-c1,n-c1r' && rowDoc(row) === 'Focus Aid clips/mac/c1.md', 'a clip\'s row has its replies, however deep, oldest first');
  check(!keys({ clips: true, types: ['question'] }).some((k) => k.startsWith('clip:')), 'a rule that asks for types finds no clip (a clip has none)');
  check(keys({ clips: true, kinds: ['highlight'] }).filter((k) => k.startsWith('clip:')).length === 2 && !keys({ clips: true, kinds: ['note'] }).some((k) => k.startsWith('clip:')), 'a clip counts as a bare highlight');
  check(keys({ clips: true, days: 7 }).filter((k) => k.startsWith('clip:')).join() === 'clip:Focus Aid clips/mac/c1.md', 'the time is its file\'s');
  check(keys({ clips: true, words: 'consensus' }).filter((k) => k.startsWith('clip:')).length === 1 && keys({ clips: true, words: 'leader' }, { clipText: (p) => (p.endsWith('c2.md') ? 'the leader is elected' : null) }).filter((k) => k.startsWith('clip:')).join() === 'clip:Focus Aid clips/mac/c2.md', 'words: in its title, and in its text where this device has it');
  check(keys({ clips: true, where: ['x'] }, { inWhere: (d) => d.endsWith('c2.md') }).filter((k) => k.startsWith('clip:')).length === 1, 'where: its path');
  check(onClip({ doc: 'Focus Aid clips/a.md', text: 'x' }, isClip) && !onClip({ doc: 'Focus Aid clips/a.md', text: 'x', quote: 'y' }, isClip) && !onClip({ doc: 'Focus Aid clips/a.md', text: 'x', replyTo: 'z' }, isClip) && !onClip({ doc: 'a.md', text: 'x' }, isClip), 'a reply to a clip: on a clip, on no passage, answering no note');
  check(validRule({ clips: true }).clips === true && !('clips' in validRule({ clips: 'yes' })) && ruleLine({ clips: true }, names) === 'with clips', 'clips: true only, and said in the line');
  check(grouped(matching({ rule: { clips: true } }, withClips, { now, inWhere: () => true, clips }), 'type', ctx).some((g) => g.key === '' && g.rows.some((r) => r.clip)), 'a clip row is laid out by type under "No type", by date by its file\'s time');
  check(grouped(matching({ rule: { clips: true } }, withClips, { now, inWhere: () => true, clips }), 'date', ctx).flatMap((g) => g.rows).length === matching({ rule: { clips: true } }, withClips, { now, inWhere: () => true, clips }).length, '  every row once, by date');
}

// Sheets folded into collections (ORGANIZATION.md, step 7).
{
  const c = sheetToCollection({ id: 's9', name: 'Exam', ts: 4, rule: { types: ['question'], where: ['#exam', 'maths/', 'c/pointers.md', '#Exam'], days: 30, clips: true }, group: 'type', curated: true, items: [{ id: 'n1' }], hidden: ['n2'] }, { tagOf: (t) => (t === 'maths/' ? 'Maths' : null) });
  check(same(c, { id: 's9', name: 'Exam', ts: 4, v: 2, tags: ['exam', 'Maths'], items: [], show: 'notes', rule: { where: ['c/pointers.md'] }, notes: { types: ['question'], days: 30, clips: true }, group: 'type', curated: true, order: [{ id: 'n1' }], hidden: ['n2'] }), 'a sheet as a collection: its id kept, a tag and a folder that is a tag\'s become its tags (each once), another place its rule, the rest its notes rule, its layout and arrangement kept: ' + JSON.stringify(c));
  const plain = sheetToCollection({ id: 's8', name: 'All', rule: {}, group: 'doc' });
  check(same(plain, { id: 's8', name: 'All', v: 2, tags: [], items: [], show: 'notes' }) && !holdsBy(plain) && holdsBy(c), 'one with no places holds nothing by any part (so its notes are every document\'s)');
  check(showsNotes(c) && showsNotes({ show: 'both' }) && !showsNotes({ show: 'items' }) && !showsNotes({}), 'what shows notes');
  check(same(notesRule({ notes: { types: ['q'], where: ['x/'] } }), { types: ['q'] }), 'a collection\'s notes rule has no places of its own');
  // The same notes as the sheet found, the places now what the collection holds.
  const sheet = { rule: { types: ['question'], where: ['maths/'] } }, inMaths = (d) => d.startsWith('maths/');
  const before = matching(sheet, notes, { now, inWhere: inMaths }).map(rowKey), coll = sheetToCollection({ id: 'x', name: 'x', ...sheet }, { tagOf: () => 'maths' });
  const after = matching({ rule: notesRule(coll) }, notes, { now, inWhere: () => true, member: inMaths }).map(rowKey);
  check(same(before, after), `translated, it finds what the sheet found (${after})`);
}

// Handpicked (5 December 2026): what was picked is shown whatever the rule says; a sheet that only holds what was
// picked finds nothing by its rule; a reply picked brings its note; a file picked is a clip (a memo one that plays);
// one taken off by hand is hidden; and the order's own helpers.
{
  const file = (p) => (p === 'Voice memos/a.m4a' ? { path: p, title: 'a', ts: now - 3 * day, sound: true } : p === 'Clips/c.md' ? { path: p, title: 'c', ts: now - day } : null);
  const ctx = { now, inWhere: () => true, file };
  const only = matching({ rule: {}, fill: false, order: [{ id: 'n-h1' }, { path: 'Voice memos/a.m4a' }, { heading: 'G' }, { id: 'n-r2' }, { id: 'gone' }, { path: 'not/here.md' }] }, notes, ctx);
  check(same(only.map(rowKey), ['n-q1', 'n-h1', 'clip:Voice memos/a.m4a']), `only what was picked, a reply bringing its note, what is gone left out, oldest first (${only.map(rowKey)})`);
  check(only.find((r) => r.clip)?.clip.sound === true && only.find((r) => r.note?.id === 'n-q1').replies.length === 2, 'a picked memo is a clip that plays; a picked note has its replies');
  const all = matching({ rule: {} }, notes, { now, inWhere: () => true }).length;
  const both = matching({ rule: { types: ['important'] }, order: [{ id: 'n-q1' }, { path: 'Clips/c.md' }] }, notes, ctx);
  check(both.some((r) => r.note?.id === 'n-h1') && both.some((r) => r.note?.id === 'n-q1' && r.picked) && both.some((r) => r.clip?.path === 'Clips/c.md') && both.length === 3, `a sheet that fills itself shows what its rule finds and what was picked, each once (${both.map(rowKey)})`);
  check(matching({ rule: {}, hidden: ['n-h1'] }, notes, { now, inWhere: () => true }).length === all - 1 && matching({ rule: {}, hidden: ['n-h1'], order: [{ id: 'n-h1' }] }, notes, ctx).length === all, 'one taken off by hand is hidden; picked again it is shown');
  const memos = matching({ rule: { memos: true, kinds: ['highlight'] } }, [], { now, inWhere: () => true, memos: [file('Voice memos/a.m4a')] });
  check(memos.length === 1 && memos[0].clip.sound && !matching({ rule: {} }, [], { now, memos: [file('Voice memos/a.m4a')] }).length && same(validRule({ memos: true, clips: 1 }), { memos: true }) && /with voice memos/.test(ruleLine({ memos: true }, {})), 'a rule with memos finds the voice memos as clips; without it none; kept by validRule and said');
  const onMemo = [{ id: 'm1', doc: 'Voice memos/a.m4a', text: 'said under it', ts: at(1) }];
  const withReply = matching({ rule: {}, fill: false, order: [{ path: 'Voice memos/a.m4a' }] }, onMemo, ctx);
  check(withReply.length === 1 && withReply[0].replies[0]?.id === 'm1', 'a note on a picked memo with no place is a reply under its row');
  // The order.
  const o = cleanOrder([{ id: 'a' }, { id: 'a' }, { heading: 'One' }, { path: 'p.m4a' }, { path: 'bad\u0007' }, { id: 'bad id!' }, { heading: '' }, null, { id: 'b' }, { heading: 'Two' }]);
  check(same(o, [{ id: 'a' }, { heading: 'One' }, { path: 'p.m4a' }, { id: 'b' }, { heading: 'Two' }]), `the order cleaned: each item once, bad entries out (${JSON.stringify(o)})`);
  check(entryKey({ path: 'p.m4a' }) === 'clip:p.m4a' && inOrder(o, 'clip:p.m4a') && !inOrder(o, 'One') && same(headingsOf(o), [{ at: 1, heading: 'One' }, { at: 4, heading: 'Two' }]), 'an entry\'s key is its row\'s; the groups and their places');
  check(same(orderAdd(o, { id: 'c' }), [...o, { id: 'c' }]) && same(orderAdd(o, { id: 'c' }, 1), [{ id: 'a' }, { heading: 'One' }, { path: 'p.m4a' }, { id: 'b' }, { id: 'c' }, { heading: 'Two' }]) && same(orderAdd(o, { id: 'a' }, 4), o) && o.length === 5, 'added at the end, or at the end of a group; one there already is not added twice; the list given is left alone');
  check(same(orderTake(o, 'b'), [{ id: 'a' }, { heading: 'One' }, { path: 'p.m4a' }, { heading: 'Two' }]), 'taken out');
  check(same(orderMove(o, 'clip:p.m4a', -1), [{ id: 'a' }, { path: 'p.m4a' }, { heading: 'One' }, { id: 'b' }, { heading: 'Two' }]) && same(orderMove(o, 'a', -1), o) && same(orderMove(o, 'b', 1).map(entryKey), ['a', '', 'clip:p.m4a', '', 'b']), 'moved a place up or down, past a heading into the next group; at an end it stays');
  check(same(orderInto(o, 'a', 4), [{ heading: 'One' }, { path: 'p.m4a' }, { id: 'b' }, { heading: 'Two' }, { id: 'a' }]) && same(orderInto(o, 'b', -1), [{ id: 'a' }, { id: 'b' }, { heading: 'One' }, { path: 'p.m4a' }, { heading: 'Two' }]), 'moved into a group, or out of every group');
  check(same(orderRename(o, 1, ' Uno ')[1], { heading: 'Uno' }) && same(orderRename(o, 1, ''), [{ id: 'a' }, { path: 'p.m4a' }, { id: 'b' }, { heading: 'Two' }]) && same(orderRename(o, 0, 'x'), o), 'a group renamed; its heading taken away, what was under it staying');
  check(same(orderMoveGroup(o, 4, -1), [{ id: 'a' }, { heading: 'Two' }, { heading: 'One' }, { path: 'p.m4a' }, { id: 'b' }]) && same(orderMoveGroup(o, 1, -1), o) && same(orderMoveGroup(o, 1, 1), orderMoveGroup(o, 4, -1)), 'a whole group moved up or down with what is under it');
  const rows = [{ note: { id: 'a' } }, { note: { id: 'b' } }, { clip: { path: 'p.m4a' } }, { note: { id: 'z' } }];
  const laid = arranged(rows, o);
  check(same(laid.map((g) => [g.label, g.rows.map(rowKey), g.at ?? null, !!g.rest]), [['', ['a'], null, false], ['One', ['clip:p.m4a', 'b'], 1, false], ['Two', [], 4, false], ['Not arranged yet', ['z'], null, true]]), `arranged: before the first heading, each group (an empty one too), then what was not placed (${JSON.stringify(laid.map((g) => [g.label, g.rows.map(rowKey)]))})`);
  check(same(arranged(rows.slice(0, 2), []).map((g) => [g.label, g.rows.length]), [['', 2]]) && same(arranged([], [{ heading: 'G' }]).map((g) => g.label), ['G']), 'arranged with no order: one run with no heading; with a group and nothing: the group');
  // A collection keeps it.
  const kept = validCollections([{ id: 'c1', name: 'S', v: 2, tags: [], items: [], show: 'notes', group: 'hand', curated: true, fill: false, order: [{ id: 'a' }, { path: 'Voice memos/a.m4a' }, { heading: 'G' }, { path: '' }], hidden: ['h', 'h'], notes: { memos: true } }, { id: 'c2', name: 'T', v: 2, tags: [], items: [], show: 'notes', fill: false, order: [{ id: 'a' }] }]);
  check(same(kept[0].order, [{ id: 'a' }, { path: 'Voice memos/a.m4a' }, { heading: 'G' }]) && kept[0].fill === false && kept[0].group === 'hand' && same(kept[0].hidden, ['h']) && same(kept[0].notes, { memos: true }) && kept[1].fill === undefined && kept[1].order === undefined, `a collection keeps a picked file, "fill": false and the layout "hand" only when arranged by hand (${JSON.stringify(kept)})`);
}

console.log(bad ? `${bad} of ${n} FAILED` : `PASS: ${n} checks (sheets)`);
process.exit(bad ? 1 : 0);
