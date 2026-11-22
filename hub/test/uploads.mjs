// Uploads, flattened (hub/js/uploads.js) in Node: a folder's inner folders, the tags they are given (nested or their
// own), the folder kept under a free name on the hub's disk, a tag typed that exists, what each tag holds once the
// folder is here, and the tags a file merged into one the hub had elsewhere goes under.
//   node test/uploads.mjs
import { asTag, innerFolders, mostlySound, innerTag, freeFolder, existingTag, folderTargets, mergedTargets, worthAsking, PRECHECK_MOST } from '../js/uploads.js';
let n = 0, bad = 0;
const check = (ok, what) => { n++; if (!ok) { bad++; console.log('FAIL  ' + what); } };
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

check(asTag('Distributed Systems') === 'Distributed-Systems' && asTag('#MIT courseware: week one') === 'MIT-courseware:week-one' && asTag('') === '', 'a folder name made a tag: spaces become hyphens, a colon is a level');

const course = [
  { rel: 'Course/readme.md' }, { rel: 'Course/week 10/a.pdf' }, { rel: 'Course/week 2/b.pdf' }, { rel: 'Course/week 2/c.pdf' },
  { rel: 'Course/week 2/deep/d.pdf' }, { rel: 'Other/x.md' },
];
check(eq(innerFolders(course, 'Course'), [{ name: 'week 2', count: 3 }, { name: 'week 10', count: 1 }]), 'the first level inside, with what is under each, numbers by value; the top’s own files and other folders in none');
check(eq(innerFolders([{ rel: 'Solo/a.md' }], 'Solo'), []), 'a folder with nothing inside it has no inner folders');

check(mostlySound([{ rel: 'A/1.mp3' }, { rel: 'A/2.flac' }, { rel: 'A/cover.jpg' }]) && !mostlySound([{ rel: 'A/1.mp3' }, { rel: 'A/a.pdf' }]) && !mostlySound([]), 'mostly sound: more than half');

check(innerTag('course', 'week 2', true) === 'course:week-2' && innerTag('course', 'week 2', false) === 'week-2', 'an inner folder nested under the upload’s tag, or its own');
check(innerTag('a:b:c:d', 'e', true) === '' && innerTag('a:b:c', 'd', true) === 'a:b:c:d', 'not more than four levels: past them it is no tag');
check(innerTag('course', 'a:b', true) === 'course:a-b', 'a colon in a folder’s name does not make levels of its own');
check(innerTag('', 'week 1', true) === 'week-1' && innerTag('x', '   ', true) === '', 'with no tag for the upload it is its own; an empty name is none');

const taken = (have) => (name) => have.some((h) => h.toLowerCase() === name.toLowerCase());
check(freeFolder('Music', taken([])) === 'Music' && freeFolder('Music', taken(['music'])) === 'Music 2' && freeFolder('Music', taken(['Music', 'Music 2'])) === 'Music 3', 'a taken name, in any case, goes to the next free one');

const groups = [{ tag: 'Week-One', items: [] }, { tag: 'rosen', items: [{ target: 'x' }] }];
check(existingTag('week one', groups)?.tag === 'Week-One' && existingTag('ROSEN', groups)?.tag === 'rosen' && existingTag('new', groups) === null && existingTag('', groups) === null, 'a tag that exists, compared folded');

check(eq(folderTargets('Course 2', ['course', 'Course'], [{ name: 'week 2', tag: 'course:week-2' }]), [
  { tag: 'course', target: 'Course%202/', label: 'Course 2/' },
  { tag: 'course:week-2', target: 'Course%202/week%202/', label: 'week 2/' },
]), 'each tag holds the folder, once in any case; an inner folder’s tag holds the inner folder');
check(eq(folderTargets('A (1)', ['a']), [{ tag: 'a', target: 'A%20%281%29/', label: 'A (1)/' }]), 'a target is written as the reader writes paths, brackets too');

check(eq(mergedTargets([{ rel: 'Course 2/week 2/b.pdf', same: 'old/b.pdf' }, { rel: 'Course 2/readme.md', same: 'inbox/readme.md' }, { rel: 'Else/z', same: 'z' }], 'Course 2', ['course'], [{ name: 'week 2', tag: 'course:week-2' }]), [
  { tag: 'course', target: 'old/b.pdf', label: 'b.pdf' }, { tag: 'course:week-2', target: 'old/b.pdf', label: 'b.pdf' }, { tag: 'course', target: 'inbox/readme.md', label: 'readme.md' },
]), 'a merged file goes under the upload’s tags and its inner folder’s, by the path the hub has it at');

check(worthAsking(1) && worthAsking(PRECHECK_MOST) && !worthAsking(PRECHECK_MOST + 1) && !worthAsking(0), 'asked about before sending only when small enough to hash here');

console.log(`${n - bad} of ${n} checks passed`);
process.exit(bad ? 1 : 0);
