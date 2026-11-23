// Files another program keeps in the workspace (23 November 2026, decided: the job app stays its own repository and
// program, and what it shares between the user's computers is kept in the hub; server-cpp/API.md, "A folder another
// program keeps: Apps/JobAppApp/"; REVIEW.md 178, 179), with nothing of the reader in it. One rule, in this one place for the
// reader (and `kept_by_another` in server-cpp/src/hub.cpp for the server: change both together): a path inside such a
// folder is that program's file, not a document of the user's. It is shown in Organize's table as kept by that
// program, with nothing offered on it (no removal, name, tag, details or collection), it is never a member of a set of
// copies or of versions, and "replace the others with this…" never touches it. The hub's own apps' files
// (Apps/Writings/, Apps/YouTube Shelf/) are not here: the reader itself writes those. Tested in Node
// (test/organize.mjs, test/collections.mjs).

// `folder`: the top of what the program keeps, as written; matched whatever the case (a disk may not tell them apart).
export const PROGRAMS = [
  { id: 'job-app', name: 'the job app', folder: 'Apps/JobAppApp' },
];
const FOLDS = PROGRAMS.map((p) => [p.folder.toLowerCase(), p]);

// The program that keeps the file (or the folder) at `path`, or null when it is the user's or the hub's.
export function keptBy(path) {
  if (typeof path !== 'string' || !path) return null;
  const low = path.toLowerCase();
  for (const [f, p] of FOLDS) if (low === f || low.startsWith(f + '/')) return p;
  return null;
}
// The program that keeps files at or under `folder` ("Apps" holds the job app's folder, as does "Apps/JobAppApp/sync"):
// such a folder is not removed as one of the user's, or the program's files would go with it (the server refuses it
// too: `holds_kept` in hub.cpp).
export function holdsKept(folder) {
  if (typeof folder !== 'string' || !folder) return null;
  const low = folder.toLowerCase().replace(/\/+$/, '');
  for (const [f, p] of FOLDS) if (low === f || low.startsWith(f + '/') || f.startsWith(low + '/')) return p;
  return null;
}
// What a line or a refusal says of such a file: "kept by the job app".
export const keptSays = (path) => { const p = keptBy(path); return p ? `kept by ${p.name}` : ''; };
// Sets of paths (the hub's sets of the same bytes, GET /api/same) without such files; a set left with one path is none.
export const withoutKept = (sets) => (Array.isArray(sets) ? sets : []).map((s) => (Array.isArray(s) ? s.filter((p) => !keptBy(p)) : [])).filter((s) => s.length > 1);
