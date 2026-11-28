// Kinds (hub/js/kinds.js) in Node: what each thing is, told from its name and the two folders that say what is in
// them; the pages' paths; names in the order a person reads them; a Kind's items under their tags, and the untagged by
// the folder they are kept in.
//   node test/kinds.mjs
import { KINDS, KIND_IDS, kindById, kindPath, isKindPath, kindIdOf, kindOf, countKinds, natural, byTag, byFolder, folderOf } from '../js/kinds.js';
let n = 0, bad = 0;
const check = (ok, what) => { n++; if (!ok) { bad++; console.log('FAIL  ' + what); } };
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const k = (path, more = {}) => kindOf({ path, ...more });

// What each thing is.
check(k('books/Rosen.epub') === 'book' && k('Books/SICP.EPUB') === 'book', 'an EPUB is a book, whatever its case');
check(k('papers/raft.pdf') === 'document' && k('notes/a.md') === 'document' && k('x.txt') === 'document' && k('odd.bin') === 'document', 'a PDF, markdown, text and anything unknown are documents');
check(k('Music/Album/01 Song.flac') === 'music' && k('a.aiff') === 'music' && k('b.opus') === 'music', 'sound is music');
check(k('Voice memos/memo 1.m4a') === 'recording' && k('Voice memos/x/y.weba') === 'recording', 'sound under "Voice memos/" is a recording');
check(k('voice memos/memo.m4a') === 'music' && k('Music/Voice memos/a.mp3') === 'music', 'only that folder, at the top, as written');
check(k('Focus Aid clips/laptop/clip.md') === 'clip', 'a file under "Focus Aid clips/" is a clip');
check(k('notes/Focus Aid clips/a.md') === 'document', 'a folder of that name elsewhere is not');
check(k('Clips/a quick line.md') === 'clip' && k('notes/Clips/a.md') === 'document', 'a line typed in the Studio\'s Ideas, under "Clips/", is a clip; a folder of that name elsewhere is not');
check(k('Clips/take 3.mp4') !== 'clip' && k('Clips/a picture.png') !== 'clip' && k('Clips/A LINE.MD') === 'clip', 'only a markdown file under "Clips/" is a typed clip: a video or a picture kept there is what it is');
check(k('a.png') === 'picture' && k('a.JPG') === 'picture' && k('a.mp4') === 'video' && k('a.webm') === 'video', 'pictures and video');
check(k('saved/page.html') === 'web' && k('a.htm') === 'web' && k('crawl.wacz') === 'web' && k('x.warc') === 'web', 'HTML and web archives are Web archive');
check(k('links.json', { links: true }) === 'web' && k('links.txt', { links: true }) === 'web', 'a file of saved links is Web archive');
check(k('data.json') === 'document' && k('data.json', { source: true }) === 'code', 'JSON without links: a document, or code where it is source');
check(k('src/main.c', { source: true }) === 'code' && k('a.md', { source: false }) === 'document', 'a source file is code');
check(k('a.html', { source: true }) === 'web', 'HTML is Web archive before it is code');
check(k('') === 'document' && kindOf(null) === 'document' && kindOf({}) === 'document', 'nothing to go by: a document');
check(KINDS.every((x) => KIND_IDS.includes(x.id) && x.name && x.one && x.sign) && new Set(KIND_IDS).size === KINDS.length, 'every Kind has an id of its own, a name and a sign');
for (const p of ['a.epub', 'a.pdf', 'a.mp3', 'Voice memos/a.m4a', 'a.png', 'a.mp4', 'Focus Aid clips/d/a.md', 'a.html']) check(KIND_IDS.includes(k(p)), 'a known Kind for ' + p);

// Counting.
const c = countKinds([{ path: 'a.epub' }, { path: 'b.epub' }, { path: 'c.mp3' }, { path: 'd.md' }]);
check(c.book === 2 && c.music === 1 && c.document === 1 && c.video === 0 && Object.keys(c).length === KINDS.length, 'counts, every Kind there');

// Pages.
check(kindPath('book') === 'kind:book/' && isKindPath('kind:book/') && kindIdOf('kind:music/') === 'music', 'a Kind\'s page and back');
check(!isKindPath('kind:nope/') && !isKindPath('kind:book') && !isKindPath('collection:book/') && !isKindPath(null) && kindIdOf('kind:nope/') === '', 'only the Kinds there are');
check(kindById('clip').name === 'Clips' && kindById('x') === null, 'a Kind by its id');

// Order: numbers by their value, case aside.
check(eq(['10 b', '2 a', '1 c', 'Alpha', 'beta'].sort(natural), ['1 c', '2 a', '10 b', 'Alpha', 'beta']), '2 before 10; case aside');
check(eq(['week-10', 'week-2', 'week-1'].sort(natural), ['week-1', 'week-2', 'week-10']), 'numbers inside a name too');
check(eq(['track 02.mp3', 'track 1.mp3', 'track 10.mp3'].sort(natural), ['track 1.mp3', 'track 02.mp3', 'track 10.mp3']), 'padded or not');
check(natural('a', 'a') === 0 && natural('a', 'A') !== 0 && natural('a', 'b') < 0, 'a tie only for the same name');

// Under their tags.
const items = [{ path: 'x/10.md' }, { path: 'x/2.md' }, { path: 'y/a.md' }, { path: 'loose.md' }, { path: 'z/b.md' }];
const tags = { 'x/10.md': ['course'], 'x/2.md': ['course', 'course', 'fav'], 'y/a.md': ['fav'] };
const g = byTag(items, { tagsOf: (it) => tags[it.path] || [], nameOf: (it) => it.path.split('/').pop(), latest: (t) => ({ fav: 50, course: 10 })[t] });
check(eq(g.tags.map((t) => [t.tag, t.items.map((i) => i.path)]), [['fav', ['x/2.md', 'y/a.md']], ['course', ['x/2.md', 'x/10.md']]]), 'the tag last added to first; items by name; one with two tags under both, once each');
check(eq(g.untagged.map((i) => i.path), ['z/b.md', 'loose.md']), 'what carries none, by name');
const g2 = byTag(items, { tagsOf: (it) => tags[it.path] || [] });
check(eq(g2.tags.map((t) => t.tag), ['course', 'fav']), 'no times: the tags by name');
check(eq(byTag(items).untagged.length, 5) && byTag([]).tags.length === 0, 'no tags given: all untagged; nothing: nothing');
check(new Set(g.tags.flatMap((t) => t.items)).size + g.untagged.length === items.length, 'nothing left out, nothing made up');

// By folder.
check(folderOf('a/b/c.md') === 'a/b' && folderOf('c.md') === '', 'the folder a thing is in');
const f = byFolder([{ path: 'top.md' }, { path: 'b/10/x.mp3' }, { path: 'b/2/y.mp3' }, { path: 'b/2/z.mp3' }, { path: 'A/q.mp3' }]);
check(eq(f.map((x) => [x.folder, x.items.length]), [['A', 1], ['b/2', 2], ['b/10', 1], ['', 1]]), 'folders by name, numbers by value, the top last');

console.log(`${n - bad} of ${n} checks passed`);
process.exit(bad ? 1 : 0);
