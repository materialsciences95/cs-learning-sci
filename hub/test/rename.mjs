// Names by pattern (hub/js/rename.js) in Node: the user's own example of a downloaded book's name, its parts, the
// new names made from them by two templates, empty parts leaving nothing behind, what is refused and why.
//   node test/rename.mjs
import { compile, partsOf, format, plan, detailsFrom, templateNames, splitName, cleanName, placeOf, withTail, NAME_MOST, artistOff, wordsAt } from '../js/rename.js';
let n = 0, bad = 0;
const check = (ok, what) => { n++; if (!ok) { bad++; console.log('FAIL  ' + what); } };
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// The example (22 November 2026): "123456 (6 digit code) --- -- [publisher] - [year] [title] --- -- [site dl from]-rhfhdjdcode [author]".
const P = '{code:######} --- -- [{publisher}] - [{year:####}] {title} --- -- [{site}]-{*} [{author}]';
const file = '482913 --- -- [Penguin Classics] - [2019] The Art of Sorting --- -- [libgen.rs]-rhfhdjdcode [Ada Lovelace].pdf';
const c = compile(P);
check(!c.error && eq(c.names, ['code', 'publisher', 'year', 'title', 'site', 'author']), `the pattern is read, its parts named (${c.error || c.names})`);
const parts = partsOf(c, file);
check(parts && parts.code === '482913' && parts.publisher === 'Penguin Classics' && parts.year === '2019' && parts.title === 'The Art of Sorting' && parts.site === 'libgen.rs' && parts.author === 'Ada Lovelace' && parts.ext === 'pdf', `its parts from the name (${JSON.stringify(parts)})`);
check(eq(format('{author} - {title} ({year})', parts), 'Ada Lovelace - The Art of Sorting (2019).pdf'), 'a new name from them, its ending kept');
check(eq(format('{year} {publisher} - {title:upper} [{code}]', parts), '2019 Penguin Classics - THE ART OF SORTING [482913].pdf'), 'another new name from the same parts, one in capitals');
check(eq(format('{title:title}', { title: 'the art of sorting', ext: 'pdf' }), 'The Art Of Sorting.pdf') && eq(format('{author:lower}', parts), 'ada lovelace.pdf'), 'each word capitalised, and small letters');
check(eq(format('{author} - {title}.{ext}', parts), 'Ada Lovelace - The Art of Sorting.pdf') && eq(format('{title}.pdf', parts), 'The Art of Sorting.pdf'), '{ext} placed by the template; an ending written into it not doubled');
check(eq(format('{author} - {title} ({year}) [{site}]', { title: 'T', ext: 'epub' }), 'T.epub'), 'parts with nothing in them leave no empty brackets or dangling dashes');
check(eq(format('{author} - {year} - {title}', { author: 'A', title: 'B', ext: '' }), 'A - B'), 'a separator doubled by an empty part is one');
// The review of pull request 85 (REVIEW.md 166): only what an empty part leaves is tidied, never a part's own text or the
// template's; the folder goes before an ending the template writes itself; title case after an apostrophe; a name kept
// within the 300 bytes a detail holds, its ending with it; "İ" leaves every part where it was.
check(eq(format('{code} --- -- [{publisher}] - {title}', { code: '123456', publisher: 'P', title: 'T', ext: 'pdf' }), '123456 --- -- [P] - T.pdf'), 'the template\'s own separators kept as written ("--- --")');
check(eq(format('{code} --- -- [{publisher}] - {title}', { code: '123456', title: 'T', ext: 'pdf' }), '123456 --- -- T.pdf'), '  an empty part in brackets between them: the first separator kept');
check(eq(format('{title} ({year})', { title: 'Using select() and poll()', year: '2019', ext: 'pdf' }), 'Using select() and poll() (2019).pdf') && eq(format('{title}', { title: 'Arrays: int[] and String[]', ext: 'pdf' }), 'Arrays: int[] and String[].pdf') && eq(format('{title}', { title: '.NET in Action', ext: 'pdf' }), '.NET in Action.pdf') && eq(format('{title}', { title: 'C-- a portable assembly', ext: 'pdf' }), 'C-- a portable assembly.pdf'), 'a part\'s own brackets, dashes and dot kept');
check(eq(format('{author} - {title}', { title: 'T', ext: 'pdf' }), 'T.pdf') && eq(format('{title} - {author}', { title: 'T', ext: 'pdf' }), 'T.pdf'), '  an empty part at either end takes its separator with it');
check(eq(format('{title:title}', { title: "the hitchhiker's guide", ext: 'pdf' }), "The Hitchhiker's Guide.pdf") && eq(format('{title:title}', { title: "'tis don't panic", ext: '' }), "'Tis Don't Panic"), 'title case: not after an apostrophe inside a word');
check(eq(plan([{ path: 'Books/Computing/A - T.pdf' }], '{a} - {b}', '{b}.pdf', { tail: 'folder' }).renamed[0]?.to, 'T - Computing.pdf'), 'the folder before an ending the template writes itself, not after it');
check(eq(partsOf(compile('{a} - {b}'), 'İstanbul - Hatıralar ve Şehir.pdf')?.b, 'Hatıralar ve Şehir') && eq(partsOf(compile('{author} - {title}'), 'İlber Ortaylı - İmparatorluğun En Uzun Yüzyılı.pdf')?.title, 'İmparatorluğun En Uzun Yüzyılı'), '"İ" (two small letters) moves no part');
{
  const long = cleanName('作'.repeat(150) + ' (Books)', 'pdf'), bytes = new TextEncoder().encode(long).length;
  check(bytes <= 300 && long.endsWith('.pdf') && [...long].length > 90, `a name in CJK kept within 300 bytes, its ending kept (${bytes} bytes)`);
}
check(partsOf(c, '48291 --- -- [P] - [2019] T --- -- [s]-x [A].pdf') === null, 'five digits where six are asked: no match');
check(partsOf(c, '482913 --- -- [p] - [2019] T --- -- [s]-x [A]') !== null, 'a name with no ending matches too');
check(partsOf(compile('{a} - {b}'), 'One_-_Two.md')?.b === 'Two', 'a space in the pattern matches underscores too');
check(partsOf(compile('chapter {n:#+} {title}'), 'CHAPTER 12 Trees.md')?.n === '12', 'letter case does not matter; #+ for any number of digits');
check(eq(splitName('a/b.c/d.tar.gz'), ['d.tar', 'gz']) && eq(splitName('README'), ['README', '']), 'a name and its ending');

// Refused, saying why.
for (const [p, why] of [['', 'empty'], ['{', 'not closed'], ['a } b', 'stray brace'], ['{1x}', 'bad name'], ['{a} {A}', 'named twice'], ['{name}', "the hub's own"], ['{a:abc}', 'bad kind'], ['{a}'.repeat(13), 'too many']]) check(compile(p).error, `refused: ${why}`);
check(templateNames('{a:shout}').error && templateNames('{a').error && !templateNames('{a} {b:upper}').error, 'a template is checked too');

// The plan for many: a name that does not match, one that would not change, two given one name in one folder.
const files = [
  { path: 'books/482913 --- -- [P] - [2019] T --- -- [s]-x [A].pdf' },
  { path: 'books/111111 --- -- [Q] - [2019] T --- -- [s]-y [A].pdf' },
  { path: 'books/other.pdf' },
  { path: 'more/222222 --- -- [P] - [2020] U --- -- [s]-z [B].pdf' },
];
const pl = plan(files, P, '{author} - {title} ({year})');
check(!pl.error && pl.renamed.length === 3 && eq(pl.missed, ['books/other.pdf']), `the plan: three renamed, one that does not match (${pl.error})`);
check(eq(pl.clashes, [['books/482913 --- -- [P] - [2019] T --- -- [s]-x [A].pdf', 'books/111111 --- -- [Q] - [2019] T --- -- [s]-y [A].pdf']]), 'two given one name in one folder are said');
check(plan(files, P, '{author} - {missing}').error.includes('{missing}'), 'a template asking for a part the pattern has not is refused');
check(plan([{ path: 'x/A - B.md' }], '{a} - {b}', '{a} - {b}').same === 1, 'a name that would not change is counted apart');
check(eq(detailsFrom(parts), { year: '2019', title: 'The Art of Sorting', artist: 'Ada Lovelace' }), 'the parts that are details: title, author (as artist), year');

// Names are cleaned: no slash, no control character, bounded with the ending kept.
check(cleanName('a/b\\c\u0001d', 'md') === 'a-b-c d.md', 'no slash or control character in a name');
check(cleanName('x'.repeat(400), 'pdf').length === NAME_MOST && cleanName('x'.repeat(400), 'pdf').endsWith('.pdf'), 'a long name cut, its ending kept');
const slow = Date.now();
partsOf(compile('{a} {b} {c} {d} {e} {f} {g} {h} {i} {j} {k} x'), 'a '.repeat(120) + 'y');
check(Date.now() - slow < 1000, `a pattern of many parts against a long name that does not match ends quickly (${Date.now() - slow} ms)`);

// The folder at the end (asked: "append the folder name (last slug or whole path) to the end of the new in hub filename").
check(JSON.stringify(placeOf('Books/Computing/x.pdf')) === JSON.stringify({ folder: 'Computing', path: 'Books - Computing' }) && placeOf('top.md').folder === '' && placeOf('top.md').path === '', 'where a file is: its folder, and its whole path');
check(placeOf('a/b/x.md', (f) => (f === 'a/b' ? 'Week One' : '')).folder === 'Week One', 'a folder by the reader\'s name for it');
check(withTail('{a} - {b}', 'folder') === '{a} - {b} - {folder}' && withTail('{a}.{ext}', 'path') === '{a} - {path}.{ext}' && withTail('{a}', '') === '{a}', 'put at the end, before an ending the template places itself');
const tailed = plan([{ path: 'Books/Computing/482913 --- -- [P] - [2019] T --- -- [s]-x [A].pdf' }], P, '{author} - {title}', { tail: 'folder' });
check(tailed.renamed[0]?.to === 'A - T - Computing.pdf', `the folder's name at the end of the new name, its ending after it (${tailed.renamed[0]?.to})`);
check(plan([{ path: 'Books/Computing/482913 --- -- [P] - [2019] T --- -- [s]-x [A].pdf' }], P, '{author} - {title}', { tail: 'path' }).renamed[0]?.to === 'A - T - Books - Computing.pdf', 'or the whole path');
check(plan([{ path: 'top 482913 x.pdf' }], 'top {code:######} {rest}', '{rest}', { tail: 'folder' }).renamed[0]?.to === 'x.pdf', 'at the top there is no folder, and nothing is added');
check(plan([{ path: 'Week 1/notes.md' }], '{title}', '{title}', { tail: 'folder' }).renamed[0]?.to === 'notes - Week 1.md', 'with {title} matching any name, the folder is added to every name');
check(compile('{folder}').error && compile('{path}').error, '{folder} and {path} are the hub\'s own, not a pattern\'s');

// The artist taken off the front of a track's name (29 November 2026, asked: "Childish_Gambino_Black_Faces_ROYALTY ...
// I just want to change it to Black_Faces_ROYALTY automatically").
const off = (f, ...a) => artistOff(f, a);
check(off('Childish_Gambino_Black_Faces_ROYALTY.mp3', 'Childish Gambino') === 'Black_Faces_ROYALTY.mp3', 'the user\'s example: the artist and its underscore go, the rest kept as it was');
check(off('Prince - Kiss.flac', 'Prince') === 'Kiss.flac' && off('prince--kiss.mp3', 'Prince') === 'kiss.mp3' && off('Prince. Kiss.mp3', 'Prince') === 'Kiss.mp3', 'any separator, any letter case');
check(off('Princess.mp3', 'Prince') === '' && off('Princess_Nokia_Tomboy.mp3', 'Prince') === '' && off('PrinceKiss.mp3', 'Prince') === '', 'never part of a word, never run into what follows');
check(off('Childish Gambino.mp3', 'Childish Gambino') === '' && off('Childish Gambino - .mp3', 'Childish Gambino') === '', 'a name that is only the artist is left as it is');
check(off('01 - Simon & Garfunkel - The Boxer.mp3', 'Simon & Garfunkel') === '01 - The Boxer.mp3' && off('Simon_and_Garfunkel_The_Boxer.mp3', 'Simon & Garfunkel') === 'The_Boxer.mp3', 'a track number before it stays; "&" written as "and"');
check(off('The Beatles - Help.mp3', 'Beatles') === 'Help.mp3' && off('Beatles-Help.mp3', 'The Beatles') === 'Help.mp3', '"The" or not');
check(off('Beyonce_Halo.m4a', 'Beyoncé') === 'Halo.m4a' && off('ACDC - Thunderstruck.mp3', 'AC/DC') === 'Thunderstruck.mp3', 'accents, and an artist whose words run together');
check(off('Kanye West - Gold Digger.mp3', 'Jamie Foxx', 'Kanye West') === 'Gold Digger.mp3' && off('Blue.mp3', 'Joni Mitchell') === '' && off('Blue.mp3') === '', 'the album artist as well as the artist; no artist, nothing');
check(off('2Pac - Changes.mp3', '2Pac') === 'Changes.mp3' && off('01 2Pac - Changes.mp3', '2Pac') === '', 'an artist that starts with a digit is looked for at the front only');
check(JSON.stringify(wordsAt('a_Bé-c').map((w) => [w.text, w.start, w.end])) === '[["a",0,1],["be",2,4],["c",5,6]]', 'words and where they are in the name as given');

console.log(`${n - bad} of ${n} checks passed`);
process.exit(bad ? 1 : 0);
