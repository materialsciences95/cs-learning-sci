// Uploads, flattened (ORGANIZATION.md, step 4; TODO.md, "Step 4"), with nothing of the reader in it: what a folder that
// is being uploaded holds, the tags it is to go under, the folder on the hub's disk it is kept in, and which tags a
// file the hub already had (merged by its bytes) is put under instead. Tested in Node (test/uploads.mjs).
//
// The disk is a storage detail: an uploaded folder is still written as `Name/inner/file`, and what the reader shows
// is the tag. So a tag holds the folder (`Name/`, one item for a thousand files), an inner folder ticked holds
// `Name/inner/`, and only a file that was merged into one the hub had elsewhere is held by its own path.

import { cleanName, fold, keyOf, LEVELS_MOST } from './tags.js';

const AUDIO = /\.(mp3|m4a|wav|ogg|weba|aiff?|flac|aac|opus|oga)$/i;   // as the reader's isAudio and the server's is_media
const DOC_FILE = /\.(md|markdown|html?|xhtml)$/i;
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

const cmpSegments = (a, b) => {
  const pa = String(a).split('/'), pb = String(b).split('/');
  const n = Math.min(pa.length, pb.length);
  for (let i = 0; i < n; i++) {
    const d = collator.compare(pa[i], pb[i]);
    if (d) return d;
  }
  return pa.length - pb.length;
};

// A folder's name made a tag's name, as the reader's tagName makes one: spaces within a level become hyphens,
// repeated hyphens collapsed so "Module 5 - Linked Lists" becomes "Module-5-Linked-Lists".
export const asTag = (s) => cleanName(String(s ?? '').replace(/^#+/, '').split(':')
  .map((l) => l.trim().replace(/\s+/g, '-').replace(/-{2,}/g, '-')).join(':'));

// Whether a folder being uploaded looks like a structured set of Markdown / HTML pages (e.g. an exported course
// or auto-saved site tree with nested modules/subsections and cross-links).
export function isStructuredDocs(files, top) {
  let total = 0, docs = 0, nestedDocs = 0, deepDocs = 0;
  for (const f of files || []) {
    const rel = String(f.rel || '');
    const parts = rel.split('/');
    if (top && parts[0] !== top) continue;
    if (parts.some((x) => x.startsWith('.') || x === 'node_modules')) continue;
    total++;
    if (DOC_FILE.test(rel)) {
      docs++;
      if (parts.length >= 3) nestedDocs++;
      if (parts.length >= 4) deepDocs++;
    }
  }
  if (!docs || !nestedDocs) return false;
  return deepDocs >= 1 || (nestedDocs >= 2 && docs * 3 >= total);
}

// `files`: [{ rel }] with `rel` beginning with the top folder ("Course/week-1/a.pdf").
// Without `deep`, returns the first level of folders inside the top one, each with how many files are under it.
// With `deep: true`, walks nested subfolders up to `maxDepth` (default LEVELS_MOST - 1 = 3, fitting under the top tag)
// in natural tree order so multi-level hierarchies (Module -> Subsection -> Lessons) stay intact.
export function innerFolders(files, top, { deep = false, maxDepth = LEVELS_MOST - 1 } = {}) {
  const counts = new Map();
  const direct = new Map();
  const hasKids = new Set();
  const limit = deep ? Math.max(1, Math.min(maxDepth, LEVELS_MOST - 1)) : 1;
  for (const { rel } of files) {
    const parts = String(rel).split('/');
    if (parts[0] !== top || parts.length < 3) continue;
    if (parts.some((x) => x.startsWith('.') || x === 'node_modules')) continue;
    const maxD = Math.min(parts.length - 2, limit);
    for (let d = 1; d <= maxD; d++) {
      const sub = parts.slice(1, d + 1).join('/');
      counts.set(sub, (counts.get(sub) || 0) + 1);
      if (d > 1) hasKids.add(parts.slice(1, d).join('/'));
      if (d === parts.length - 2) direct.set(sub, (direct.get(sub) || 0) + 1);
    }
  }
  return [...counts]
    .map(([name, count]) => ({
      name,
      leaf: name.includes('/') ? name.slice(name.lastIndexOf('/') + 1) : name,
      depth: name.split('/').length,
      count,
      directCount: direct.get(name) || 0,
      hasKids: hasKids.has(name),
    }))
    .sort((a, b) => cmpSegments(a.name, b.name));
}

// Whether most of what is in the folder is sound: Music orders itself by its own metadata, so its inner folders (an
// album's discs, an artist's albums) are not offered ticked.
export const mostlySound = (files) => files.length > 0 && files.filter((f) => AUDIO.test(f.rel || f.name || '')).length * 2 > files.length;

// The tag an inner folder is given: under the upload's tag ("course:module-5-linked-lists:practice-problems") or on
// its own ("module-5-linked-lists:practice-problems"). Supports multi-level `inner` paths separated by "/".
// Returns '' when the name cannot be a tag (a level left empty), or when nesting would exceed LEVELS_MOST levels.
export function innerTag(main, inner, nested) {
  const segs = String(inner ?? '').split('/').map((s) => asTag(s).replace(/:/g, '-')).filter(Boolean);
  if (!segs.length) return '';
  const suffix = segs.join(':');
  if (!nested || !main) {
    const own = cleanName(suffix);
    return own.split(':').length === segs.length ? own : '';
  }
  const mainLevels = cleanName(main).split(':').filter(Boolean);
  if (!mainLevels.length || mainLevels.length + segs.length > LEVELS_MOST) return '';
  const name = cleanName(mainLevels.join(':') + ':' + suffix);
  return name.toLowerCase().endsWith(':' + segs[segs.length - 1].toLowerCase()) ? name : '';
}

// The name the folder is kept under on the hub's disk: its own, or, when that is taken, the first of "Name 2",
// "Name 3"… that is free. `taken(name)` says whether a folder of that name (any case) is there already. The tag is
// what the user named; two folders called "Music" from two computers can sit side by side under one tag.
export function freeFolder(name, taken) {
  if (!taken(name)) return name;
  for (let n = 2; n < 10000; n++) if (!taken(`${name} ${n}`)) return `${name} ${n}`;
  return `${name} ${Date.now()}`;
}

// A tag typed that exists already (compared folded: "Week-One" and "week one" are one): the tag as it is kept, or null.
export function existingTag(name, groups) {
  const f = fold(name);
  if (!f) return null;
  return (groups || []).find((g) => fold(g.tag) === f) || null;
}

const enc = (p) => String(p).split('/').map(encodeURIComponent).join('/').replace(/\(/g, '%28').replace(/\)/g, '%29');

// What each tag is to hold once the folder is here. `folder`: its name on the hub's disk; `tags`: the upload's tags;
// `inner`: [{ name, tag }] for the inner folders ticked.
// When `structured` is true and inner folders are nested under the upload's tag, only leaf inner folders attach their
// folder path while parent folders/root attach only direct files (leaving child tags to hold subfolders without
// double-counting in the sidebar or dumping every lesson flat at the root tag page).
export function folderTargets(folder, tags, inner = [], { structured = false, files = [] } = {}) {
  const out = new Map();
  const put = (tag, target, label) => { const k = keyOf(tag) + '\u0000' + target; if (tag && !out.has(k)) out.set(k, { tag, target, label }); };
  const nestedInner = structured && inner.length > 0;
  if (!nestedInner) {
    for (const t of tags) put(t, enc(folder) + '/', folder + '/');
    for (const { name, tag } of inner) put(tag, enc(folder + '/' + name) + '/', name.split('/').pop() + '/');
    return [...out.values()];
  }
  const innerSet = new Set(inner.map((i) => i.name));
  const hasTickedChild = (dir) => {
    const prefix = dir ? dir + '/' : '';
    for (const name of innerSet) {
      if (dir ? name.startsWith(prefix) : true) return true;
    }
    return false;
  };
  const directUnder = (dir) => {
    const prefix = dir ? `${folder}/${dir}/` : `${folder}/`;
    return files
      .map((f) => String(f.rel || f))
      .filter((p) => p.startsWith(prefix) && !p.slice(prefix.length).includes('/') && !/\/FRONTPAGE\.md$/i.test(p));
  };
  // Root tags: direct top-level files only when subfolders are tagged, so root stays structured via child tags.
  const rootDirect = directUnder('');
  for (const t of tags) {
    for (const p of rootDirect) put(t, enc(p), p.split('/').pop());
  }
  for (const { name, tag } of inner) {
    if (hasTickedChild(name)) {
      for (const p of directUnder(name)) put(tag, enc(p), p.split('/').pop());
    } else {
      put(tag, enc(folder + '/' + name) + '/', name.split('/').pop() + '/');
    }
  }
  return [...out.values()];
}

// The tags a merged file goes under, by its own path on the hub (`same`) since it is not in the folder: the upload's
// tags, and the deepest matching inner folder's tag when it was in a ticked one. `rel`: where it was in the upload,
// with the folder's name on the hub's disk at its front ("Course 2/week-1/a.pdf").
export function mergedTargets(merged, folder, tags, inner = []) {
  const byInner = new Map(inner.map((i) => [i.name, i.tag]));
  const out = [];
  for (const { rel, same } of merged) {
    const parts = String(rel).split('/'), label = String(same).split('/').pop();
    if (parts[0] !== folder) continue;
    let matchedInner = '';
    for (let d = parts.length - 2; d >= 1; d--) {
      const sub = parts.slice(1, d + 1).join('/');
      if (byInner.has(sub)) { matchedInner = byInner.get(sub); break; }
    }
    if (matchedInner) out.push({ tag: matchedInner, target: enc(same), label });
    else for (const t of tags) out.push({ tag: t, target: enc(same), label });
  }
  return out;
}

// Build a structured Markdown FRONTPAGE.md mirroring the folder's nested Markdown and HTML files.
export function buildStructureFrontpage(folder, files) {
  const docs = (files || [])
    .map((f) => String(f.rel || f))
    .filter((rel) => rel.startsWith(folder + '/') && DOC_FILE.test(rel) && !/\/FRONTPAGE\.md$/i.test(rel))
    .map((rel) => rel.slice(folder.length + 1))
    .sort(cmpSegments);
  if (!docs.length) return `# ${folder}\n\nWhat this folder is for. Press the pencil to change this.\n`;

  const root = { files: [], dirs: new Map() };
  for (const rel of docs) {
    const parts = rel.split('/');
    let node = root;
    for (let i = 0; i < parts.length - 1; i++) {
      if (!node.dirs.has(parts[i])) node.dirs.set(parts[i], { files: [], dirs: new Map() });
      node = node.dirs.get(parts[i]);
    }
    node.files.push({ name: parts[parts.length - 1], rel });
  }

  const labelOf = (fileName) => fileName.replace(/\.(md|markdown|html?|xhtml)$/i, '').replace(/[_]+/g, ' ').trim() || fileName;
  const lines = [`# ${folder}`, ''];

  const emit = (node, depth) => {
    const sortedFiles = [...node.files].sort((a, b) => collator.compare(a.name, b.name));
    for (const f of sortedFiles) {
      const indent = depth > 2 ? '  '.repeat(depth - 2) : '';
      lines.push(`${indent}- [${labelOf(f.name)}](${enc(f.rel)})`);
    }
    if (sortedFiles.length && node.dirs.size) lines.push('');
    const sortedDirs = [...node.dirs.entries()].sort(([a], [b]) => collator.compare(a, b));
    for (const [dirName, child] of sortedDirs) {
      if (depth === 0) lines.push(`## ${dirName}`, '');
      else if (depth === 1) lines.push(`### ${dirName}`, '');
      else lines.push(`${'  '.repeat(depth - 2)}- **${dirName}**`);
      emit(child, depth + 1);
      if (depth <= 1 && lines[lines.length - 1] !== '') lines.push('');
    }
  };

  emit(root, 0);
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd() + '\n';
}

// Files small enough for this device to work out their SHA-256 before sending, and ask the hub whether it has them
// (GET /api/have): WebCrypto's digest holds the whole file at once, and a phone will not hold a large one twice.
export const PRECHECK_MOST = 16 * 1024 * 1024;
export const worthAsking = (size) => size > 0 && size <= PRECHECK_MOST;
