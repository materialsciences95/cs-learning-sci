// The outbox's order, with nothing of the reader in it: which waiting change is sent next when some files added on
// this device cannot be read from its storage (2 December 2026, asked; REVIEW.md 250). Tested in Node (test/outbox.mjs).
//
// Changes are sent in the order they were made, and one the server has not taken keeps everything behind it waiting
// (flush in app.js). A file whose bytes this device can no longer read is different: trying again will not bring them
// back, so holding the queue for it meant that nothing added after it ever reached the hub (a WebKit "NotFoundError"
// on one file stalled every later upload for a week). Such a file is "held": it stays in the outbox and is
// read again on each pass, but the changes behind it go on, except those that need it there first:
//   - another entry for the same file (an edit of it waiting to replace it);
//   - its upload's closing entry (`upload` with the file's `job`: the folder's front page, lock and tags);
//   - a note or highlight on it, or a change to one (the note would name a file the hub does not have, and a file
//     given another name on its way takes its notes with it: renamePending);
//   - a note's move that came with an edit of it (`set` with `scan`).

// The paths and upload jobs that held entries stand for. `held(op)` says whether an entry is held (its bytes unreadable).
export function heldOf(outbox, held) {
  const paths = new Set(), jobs = new Set();
  for (const op of outbox) if (op?.kind === 'file' && held(op)) { paths.add(op.path); if (op.job) jobs.add(op.job); }
  return { paths, jobs };
}

// Whether `op` must wait for a held file. `docOfNote(id)`: the document a note already made is on ('' when unknown).
export function waitsFor(op, { paths, jobs }, docOfNote = () => '') {
  if (!op || (!paths.size && !jobs.size)) return false;
  if (op.kind === 'file') return paths.has(op.path);
  if (op.kind === 'upload') return jobs.has(op.id);
  if (op.kind === 'add') return paths.has(op.note?.doc);
  if (op.kind === 'set' || op.kind === 'del') return (op.scan && paths.has(op.scan)) || paths.has(docOfNote(op.id));
  return false;
}

// The place in the outbox of the next entry to send: the first that is neither held nor waiting for one that is; -1
// when there is none. `held(op)`: whether a file entry's bytes were found unreadable on this pass.
export function nextToSend(outbox, held, docOfNote) {
  const h = heldOf(outbox, held);
  return outbox.findIndex((op) => !(op?.kind === 'file' && held(op)) && !waitsFor(op, h, docOfNote));
}

// What the reader says of held files: one sentence for one, a list for several. `names`: their file names.
export function heldSays(names, why = '') {
  if (!names.length) return '';
  const what = names.length === 1 ? `“${names[0]}”, added on this device, cannot be read from its storage${why ? ` (${why})` : ''}.` :
    `${names.length} files added on this device cannot be read from its storage: ${names.map((n) => `“${n}”`).join(', ')}${why ? ` (${why})` : ''}.`;
  return `${what} Everything else is sent; ${names.length === 1 ? 'it waits' : 'they wait'}, with what needs ${names.length === 1 ? 'it' : 'them'} (notes on ${names.length === 1 ? 'it' : 'them'}, an upload's tags). Press here to choose what to do with ${names.length === 1 ? 'it' : 'each'}.`;
}

// What the dialog over a held file offers (2 December 2026, asked: "when you click that error/warning, it opens a
// dialog and you can choose to cancel/re-create/reupload each file, then clear the error once its done with"):
// "cancel" (discard it on this device), "reupload" (pick the file again: its bytes go in place of the lost ones, under
// the same name, so its notes, tags and upload stay with it) and, for a file of text, "recreate" (write its text again
// in a box, saved the same way). A picture, a sound or a PDF cannot be written in a box. And "leave" (asked the same
// day: "an option to just leave it but clear the alert, so the file will be empty or whatever it is but user can
// reupload it when they're on the device that has it"): it stays as it is, waiting, and is no longer said; the
// connection panel still names it quietly, with the dialog a press away.
const TEXT = /\.(md|markdown|txt|text|csv|tsv|json|ya?ml|html?|css|m?js|ts|py|c|h|cc|cpp|hpp|rs|go|java|sh|toml|ini|xml|svg|tex|org|rst)$/i;
export const isTextFile = (path) => TEXT.test(String(path || ''));
export const heldActions = (path) => (isTextFile(path) ? ['reupload', 'recreate', 'leave', 'cancel'] : ['reupload', 'leave', 'cancel']);
// Of the held files, those still to be said (not left): the alert goes once none is.
export const toSay = (held) => held.filter((h) => !h.quiet);
// A file picked to put in place of a held one: the same kind (its ending), or it is asked about first. '' when it fits.
export function swapWarning(path, picked) {
  const end = (p) => (String(p || '').match(/\.([^./]+)$/)?.[1] || '').toLowerCase();
  const a = end(path), b = end(picked);
  return a === b ? '' : `“${String(picked).split('/').pop()}” is ${b ? 'a .' + b : 'a file with no ending'}, not ${a ? 'a .' + a : 'a file with no ending'} like the one it would stand for.`;
}
