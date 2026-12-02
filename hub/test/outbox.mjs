// The outbox's order when a file added on this device cannot be read (hub/js/outbox.js): one such file never holds back
// what was added after it, and what needs it waits with it. Run: node test/outbox.mjs (also in npm run quicktest).
import { heldOf, waitsFor, nextToSend, heldSays, isTextFile, heldActions, swapWarning, toSay } from '../js/outbox.js';

let ok = 0, bad = 0;
const check = (name, cond) => { if (cond) ok++; else { bad++; console.log('FAIL', name); } };

const lost = new Set(['inbox/song.md']);
const held = (op) => op.kind === 'file' && lost.has(op.path);
const docOf = (id) => ({ n1: 'inbox/song.md', n2: 'notes/x.md' })[id] || '';

// The case seen: an unreadable file first, then files added later. The next to send is the first of those.
const box = [
  { kind: 'file', path: 'inbox/song.md' },
  { kind: 'file', path: 'inbox/new 1.pdf' },
  { kind: 'file', path: 'inbox/new 2.jpg' },
];
check('an unreadable file does not hold back the ones after it', nextToSend(box, held, docOf) === 1);
check('nothing held: the first is next', nextToSend(box, () => false, docOf) === 0);
check('empty outbox: none', nextToSend([], held, docOf) === -1);
check('only the held file left: none', nextToSend([box[0]], held, docOf) === -1);

// What needs the held file waits with it.
const h = heldOf([{ kind: 'file', path: 'inbox/song.md', job: 'j1' }], held);
check('held paths', h.paths.has('inbox/song.md') && h.jobs.has('j1'));
check('a second entry for the same file waits', waitsFor({ kind: 'file', path: 'inbox/song.md', replace: true }, h, docOf));
check('its upload\'s closing entry waits', waitsFor({ kind: 'upload', id: 'j1' }, h, docOf));
check('another upload goes on', !waitsFor({ kind: 'upload', id: 'j2' }, h, docOf));
check('a new note on it waits', waitsFor({ kind: 'add', note: { doc: 'inbox/song.md' } }, h, docOf));
check('a new note elsewhere goes on', !waitsFor({ kind: 'add', note: { doc: 'notes/x.md' } }, h, docOf));
check('an edit to a note on it waits', waitsFor({ kind: 'set', id: 'n1', fields: {} }, h, docOf));
check('removing a note on it waits', waitsFor({ kind: 'del', id: 'n1' }, h, docOf));
check('an edit to a note elsewhere goes on', !waitsFor({ kind: 'set', id: 'n2', fields: {} }, h, docOf));
check('a note moved with an edit of it waits', waitsFor({ kind: 'set', id: 'n9', scan: 'inbox/song.md', fields: {} }, h, docOf));
check('nothing held: nothing waits', !waitsFor({ kind: 'add', note: { doc: 'inbox/song.md' } }, heldOf([], held), docOf));

// In a mixed outbox the order of what goes is kept.
const mixed = [
  { kind: 'file', path: 'inbox/song.md', job: 'j1' },
  { kind: 'add', note: { doc: 'inbox/song.md' } },
  { kind: 'upload', id: 'j1' },
  { kind: 'add', note: { doc: 'notes/x.md' } },
  { kind: 'file', path: 'inbox/new.pdf' },
];
const sent = [];
const queue = [...mixed];
for (let i; (i = nextToSend(queue, held, docOf)) >= 0;) sent.push(queue.splice(i, 1)[0]);
check('the rest is sent, in order', sent.length === 2 && sent[0] === mixed[3] && sent[1] === mixed[4]);
check('what needs it is left waiting, in order', queue.length === 3 && queue[0] === mixed[0] && queue[1] === mixed[1] && queue[2] === mixed[2]);
// The file read again later (or discarded): everything goes.
lost.clear();
check('readable again: it goes first', nextToSend(queue, held, docOf) === 0);

// What is said.
check('said of none', heldSays([]) === '');
const one = heldSays(['song.md'], 'NotFoundError: gone');
check('said of one', one.includes('“song.md”') && one.includes('NotFoundError') && one.includes('Everything else is sent'));
check('said of two', heldSays(['a.md', 'b.md']).startsWith('2 files'));

// The dialog's choices for each held file.
check('a markdown file is text', isTextFile('inbox/All I want for Christmas is you jazz guitar cover.md'));
check('a picture is not', !isTextFile('inbox/photo.png') && !isTextFile('inbox/song.mp3') && !isTextFile('paper.pdf'));
check('text: re-upload, re-create, leave, cancel', JSON.stringify(heldActions('a/b.md')) === '["reupload","recreate","leave","cancel"]');
check('not text: re-upload, leave, cancel', JSON.stringify(heldActions('a/b.pdf')) === '["reupload","leave","cancel"]');
check('a file left is not said', JSON.stringify(toSay([{ path: 'a', quiet: true }, { path: 'b' }]).map((h) => h.path)) === '["b"]');
check('all left: nothing said', toSay([{ path: 'a', quiet: true }]).length === 0);
check('the same ending fits', swapWarning('inbox/x.md', 'y.MD') === '');
check('another ending is asked about', /a \.pdf, not a \.md/.test(swapWarning('inbox/x.md', 'y.pdf')));
check('no ending is said so', /no ending/.test(swapWarning('inbox/x.md', 'README')));

console.log(bad ? `${bad} of ${ok + bad} outbox checks failed` : `${ok} of ${ok} outbox checks passed`);
process.exit(bad ? 1 : 0);
