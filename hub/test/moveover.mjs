// The Move over page (hub/js/moveover.js) in Node: the report from a made-up workspace (two folders with one tag, a
// collection inside another, a locked folder, a served folder, the folders that are skipped, the loose files), the
// review's defaults, the writes it applies in order, and the tags they make.
//   node test/moveover.mjs
import { moveReport, reviewed, moveWrites, withTags, locksDue, lockedAway, nextStep, STEPS, SKIP_TOPS, STARTER_TAG } from '../js/moveover.js';
let n = 0, bad = 0;
const check = (ok, what) => { n++; if (!ok) { bad++; console.log('FAIL  ' + what); } };
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const paths = [
  'FRONTPAGE.md', 'loose.md',
  'Rosen/FRONTPAGE.md', 'Rosen/ch 1/a.md', 'Rosen/ch 2/b.md', 'Rosen/ch 10/c.md',
  'Week One/x.md', 'week-one/y.md',
  'Music/Artist/Album/1.mp3', 'Music/Artist/Album/2.flac', 'Music/Other/3.mp3',
  'Private/diary.md', 'Private/deep/more.md',
  'Songs/hum.wav', 'Songs/about.md',
  'inbox/new.md', 'notes/notes.json', 'Voice memos/m.m4a', 'Focus Aid clips/desk/q.md', 'Apps/YouTube Shelf/youtube-shelf.json',
];
const collections = [
  { id: 'starter', name: 'Starter', items: [{ target: 'Rosen/' }] },
  { id: 'c1', name: 'Maths', items: [{ target: 'collection:c2' }] },
  { id: 'c2', name: 'Inside', parent: 'c1', items: [] },
  { id: 'g1', name: 'Group', v: 2, tags: ['a'], items: [] },
];
const r = moveReport({
  paths, locks: { Private: { salt: 's', hash: 'h' }, 'Rosen/ch 2': { salt: 's', hash: 'h' } }, served: ['Songs'], collections,
  sheets: [{ id: 's1', name: 'From Rosen', rule: { where: ['Rosen/', 'loose.md'] } }, { id: 's2', name: 'Any', rule: {} }],
  groups: [{ tag: 'rosen', items: [] }], kept: ['Private/diary.md', 'Rosen/ch 1/a.md'], alike: 2,
});
check(eq(r.folders.map((f) => f.name), ['Music', 'Private', 'Rosen', 'Songs', 'Week One', 'week-one']), `the top folders, in order, the reader's own and the Kinds' left out (${r.folders.map((f) => f.name)})`);
check(eq(r.skipped.map((s) => s.name).sort(), ['Apps', 'Focus Aid clips', 'inbox', 'notes', 'Voice memos'].sort()) && SKIP_TOPS.includes('responses'), 'the inbox, the notes, the memos, the clips and the apps are skipped by name');
check(r.loose === 2, 'the loose files at the top are counted: they stay untagged items');
const rosen = r.folders.find((f) => f.name === 'Rosen');
check(rosen.tag === 'Rosen' && rosen.tagExists && rosen.front && rosen.ticked && eq(rosen.inner.map((i) => i.name), ['ch 1', 'ch 2', 'ch 10']), 'a folder: its tag, the tag there already, its front page, its inner folders ticked, in natural order');
check(rosen.locked && !rosen.lockedWhole && r.locked.some((l) => l.name === 'Rosen' && eq(l.inner, ['Rosen/ch 2'])), 'a lock inside a folder is reported with it');
const music = r.folders.find((f) => f.name === 'Music');
check(music.sound && !music.ticked, 'a folder of sound: its inner folders are not ticked (Music orders itself)');
check(r.folders.find((f) => f.name === 'Private').lockedWhole && r.locked.find((l) => l.name === 'Private').kept === 1, 'a locked folder, and how many of its copies this device keeps');
check(eq(r.served, ['Songs']), 'a folder served where it is is listed (its paths change if its link is made again)');
check(eq(r.sameTag, [['Week One', 'week-one']]), 'two folders whose tags would be one are shown, not guessed');
check(r.collections.groups === 1 && eq(r.collections.clean.map((c) => c.id), ['starter']) && r.collections.clean[0].starter, 'collections: one already a group; the starter set clean, and known');
check(eq(r.collections.notClean.map((c) => [c.id, c.why.length]), [['c1', 2], ['c2', 1]]), 'a collection holding one and naming it, and the one inside, do not translate cleanly, and say why');
check(eq(r.sheets, [{ id: 's1', name: 'From Rosen', where: ['Rosen/'] }]) && r.alike === 2, 'a sheet whose places name folders is listed; the sets of versions are counted');

// The review: defaults, then what was kept of it.
check(eq(reviewed(rosen), { tag: 'Rosen', inner: ['ch 1', 'ch 2', 'ch 10'], nested: true, skip: false }), 'by default: the folder’s tag, every inner folder ticked, nested');
check(eq(reviewed(rosen, { tag: 'rosen-book', inner: ['ch 2', 'gone'], nested: false }), { tag: 'rosen-book', inner: ['ch 2'], nested: false, skip: false }), 'what was kept of the review wins; an inner folder no longer there is let go');
check(eq(reviewed(music).inner, []) && reviewed(music, { skip: true }).skip, 'a folder of sound has none ticked; one can be left as it is');

const w = moveWrites(r, { Music: { skip: true }, 'week-one': { tag: 'week one b' }, Songs: { tag: '' } }, { locks: { Private: { salt: 's', hash: 'h' } } });
check(eq(w.tags.find((t) => t.tag === 'Rosen').targets, ['Rosen/']) && eq(w.tags.find((t) => t.tag === 'Rosen:ch-10').targets, ['Rosen/ch%2010/']), 'the folder’s tag holds the folder, one item; each inner folder its nested tag');
check(!w.tags.some((t) => t.tag.startsWith('Music')) && !w.tags.some((t) => t.targets.includes('Songs/')), 'a folder skipped, or given no tag, is left as it is');
check(w.tags.some((t) => t.tag === 'week-one-b') && w.tags.some((t) => t.tag === 'Week-One'), 'a clash is resolved by the name typed');
check(eq(w.fronts, [{ tag: 'Rosen', path: 'Rosen/FRONTPAGE.md' }]) && w.from.some((x) => x.tag === 'Private' && x.folder === 'Private'), 'a folder’s front page becomes its tag’s; the tag knows the folder it came from');
check(eq(w.tagLocks, { Private: { salt: 's', hash: 'h' } }), 'a locked folder’s lock goes on its tag, with the same password');
// Inner folders' locks (24 November 2026, asked: locked folders were not carried over to tags).
const wi = moveWrites(r, {}, { locks: { 'Rosen/ch 2': { salt: 's', hash: 'h' }, 'Rosen/ch 1/deep': { salt: 's', hash: 'h' } } });
check(eq(wi.tagLocks, { 'Rosen:ch-2': { salt: 's', hash: 'h' } }) && wi.from.some((x) => x.tag === 'Rosen:ch-2' && x.folder === 'Rosen/ch 2'), 'an inner folder made a tag carries its own lock, and knows its folder');
const wn = moveWrites(r, { Rosen: { inner: ['ch 1'] } }, { locks: { 'Rosen/ch 2': { salt: 's', hash: 'h' } } });
check(eq(wn.tagLocks, {}), 'an inner folder not ticked makes no tag, so no lock is carried (it stays locked as a folder)');
check(locksDue(w, {}) && locksDue(w, { private: { salt: 's', hash: 'x' } }) && !locksDue(w, { private: { salt: 's', hash: 'h' } }) && !locksDue(moveWrites(r, {}, { locks: {} }), {}), 'a tag lacking its folder’s lock is due for it (names folded); one that has it is not');
const away = lockedAway({ folders: [{ name: 'Rosen' }, { name: 'Private' }] }, {
  Vault: { salt: 's', hash: 'h' }, 'Vault/inner': { salt: 's', hash: 'h' }, 'Rosen/ch 2': { salt: 's', hash: 'h' }, 'Rosen/a/b': { salt: 's', hash: 'h' },
  Private: { salt: 's', hash: 'h' }, Waiting: {}, 'inbox/secret': { salt: 's', hash: 'h' }, Open: { salt: 's', hash: 'h' },
}, (k) => k === 'Open');
check(eq(away.map((a) => [a.name, a.inside, a.deep]), [['Rosen/a/b', true, true], ['Rosen/ch 2', true, false], ['Vault', false, false]]),
  'locked folders the report cannot show: shut ones, not one listed or open, not one waiting for a password, not under a skipped folder or a shut lock');
const both = moveWrites(r, { 'week-one': {} });
check(eq(both.tags.find((t) => t.tag === 'Week-One').targets, ['Week%20One/', 'week-one/']), 'two folders with one tag, left so: one tag holding both');

const g = withTags([{ tag: 'rosen', items: [{ label: 'x', target: 'Rosen/' }] }], w, (t) => t, 5);
check(g.find((x) => x.tag === 'rosen').items.length === 1 && g.some((x) => x.tag === 'Rosen:ch-1' && x.items[0].ts === 5), 'an existing tag (folded) gains only what it lacks; a new one is made');
const again = withTags(g, w, (t) => t, 6);
check(eq(again.map((x) => x.items.length), g.map((x) => x.items.length)), 'applied twice, nothing more is added');

check(nextStep([]) === 'copy' && nextStep(['copy', 'tags']) === 'collections' && nextStep(STEPS) === null, 'applying goes on from the first step not done');
check(STARTER_TAG === 'cs-learning', 'the starter set becomes the tag cs-learning');

console.log(bad ? `FAIL: ${bad} of ${n} checks` : `PASS: ${n} checks`);
process.exit(bad ? 1 : 0);
