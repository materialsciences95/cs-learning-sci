import { lstat, readdir } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { asTag, folderTargets, innerFolders, innerTag, mostlySound } from './js/uploads.js';
import { INNER_TICKED_MOST, moveReport, moveWrites, SKIP_TOPS } from './js/moveover.js';
import { emptyDraft, newCollection, planApply, editCollection, collectionsOf, collectionsEdited, overLimits, COLL_TAGS_MOST } from './js/organize.js';
import { targetKind, targetPath } from './js/collections.js';
import { fold, isUnder } from './js/tags.js';

const usage = `npm run organize -- [--hub URL] [--workspace ROOT_OR_ID] [--tag NAME] [--collection NAME] [TOP_FOLDER_OR_FILE...]
Preview the open Hub workspace (default http://127.0.0.1:4321).
--tag sets the main tag. --collection creates or extends a group gathering the main tags.
Repeat with --apply --workspace ROOT_OR_ID to write the proposed changes.
With no paths, organize the workspace Hub lists. Paths are relative to its root.
For a local upload preview: npm run organize -- --import [--tag NAME] [--collection NAME] FILE_OR_FOLDER...
Each import folder is a separate Hub upload. Follow the printed steps in Hub.`;

const skipped = (name) => name.startsWith('.') || name === 'node_modules';

async function scan(folder, rel, files) {
  for (const entry of await readdir(folder, { withFileTypes: true })) {
    if (skipped(entry.name)) continue;
    const child = rel + '/' + entry.name;
    if (entry.isDirectory()) await scan(join(folder, entry.name), child, files);
    else if (entry.isFile()) files.push({ rel: child });
  }
}

async function main() {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: {
    hub: { type: 'string' }, workspace: { type: 'string' }, apply: { type: 'boolean' }, import: { type: 'boolean' },
    help: { type: 'boolean', short: 'h' }, tag: { type: 'string' }, collection: { type: 'string' },
  } });
  if (values.help) return console.log(usage);
  const tag = asTag(values.tag);
  if (values.tag !== undefined && !tag) throw new Error('Give --tag a Hub tag name.');
  const collection = values.collection?.trim();
  if (values.collection !== undefined && !collection) throw new Error('Give --collection a name.');
  if (!values.import) return organizeWorkspace(values, positionals, tag, collection);
  if (values.apply || values.hub || values.workspace || !positionals.length) throw new Error(usage);
  const lines = ['Preview for an empty Hub. Review file filters, duplicate matches and the destination in Hub before adding.'];
  const tags = new Map();
  let count = 0;
  for (const path of new Set(positionals.map((p) => resolve(p)))) {
    const name = basename(path), stat = await lstat(path);
    if (!name || skipped(name) || !(stat.isFile() || stat.isDirectory())) {
      throw new Error('Choose a visible regular file or folder: ' + path);
    }
    const folder = stat.isDirectory();
    const files = [];
    if (folder) await scan(path, name, files);
    else files.push({ rel: name });
    lines.push('\n' + JSON.stringify(path) + ' — ' + files.length + ' file(s)');
    if (!files.length) continue;
    count += files.length;
    const mainTag = tag || asTag(folder ? name : collection);
    if (mainTag.includes(',')) throw new Error('Hub separates typed tags at commas. Choose a --tag without a comma.');
    if (collection && !mainTag) throw new Error('Use --tag to give this input a tag for the collection.');
    if (mainTag && !tags.has(fold(mainTag))) tags.set(fold(mainTag), mainTag);
    const music = mostlySound(files);
    if (music) lines.push('Mostly sound. Hub Music groups tracks by their details.');
    lines.push('In Hub, choose + → ' + (folder ? 'Upload a folder…' : 'Add files…') +
      (mainTag ? ' and set Tags to #' + mainTag : ' and leave Tags empty') + '.');
    if (folder) {
      const inner = innerFolders(files, name);
      const selected = !music && inner.length <= INNER_TICKED_MOST ? inner : [];
      const targets = folderTargets(name, [mainTag], selected.map(({ name }) => ({ name, tag: innerTag(mainTag, name, true) })));
      if (inner.length) lines.push('Also tag by inner folder: ' + (selected.length ? 'tick all, nested' : 'none') + '.');
      for (const { tag, target } of targets) lines.push('  #' + tag + ' → ' + decodeURIComponent(target));
    }
  }
  if (collection && count) {
    if (tags.size > COLL_TAGS_MOST) throw new Error('Too many collection tags. Use a shared --tag or split the inputs.');
    const planned = emptyDraft();
    if (!newCollection(planned, { name: collection, tags: [...tags.values()] })) throw new Error('Give --collection a visible name.');
    const [c] = planApply(planned).colls;
    lines.push('\nAfter adding the files, open Settings → Organize → Collections → New collection….',
      'Name it ' + JSON.stringify(c.name) + ' and select ' + [...tags.values()].map((t) => '#' + t).join(', ') + '.',
      'Choose Make it in the draft, then review Changes → Apply. The collection gathers ' + c.tags.map((t) => '#' + t).join(', ') + '.');
  }
  if (!count) lines.push('No files to add.');
  console.log(lines.join('\n'));
}

// The CLI shares the local reader's unlock grants. Keep protected paths out of
// new tags even when an open reader has already unlocked them.
function protectedItems(cfg, docs) {
  const folders = Object.keys(cfg.locks || {}).map((path) => path.toLowerCase() + '/');
  const files = new Set(), tags = Object.keys(cfg.tagLocks || {});
  const add = (target) => {
    const path = targetPath(target).toLowerCase();
    if (targetKind(target) === 'folder' && path) folders.push(path + '/');
    else if (path) files.add(path);
  };
  for (const c of cfg.collections || []) {
    if (!Object.hasOwn(cfg.collLocks || {}, c.id)) continue;
    tags.push(...(c.tags || []), ...(c.rule?.tags || []));
    for (const target of [...(c.items || []).map((it) => it.target), ...(c.keep || [])]) {
      if (targetKind(target) === 'tag') tags.push(target.slice(1));
      else add(target);
    }
  }
  const protectedTag = (tag) => tags.some((parent) => isUnder(tag, parent.replace(/^#/, '')));
  if (tags.length) {
    for (const g of cfg.tags || []) if (protectedTag(g.tag)) for (const it of g.items) add(it.target);
    for (const d of docs) if (d.tags?.some(protectedTag)) files.add(d.path.toLowerCase());
  }
  const protectedPath = (path) => {
    const key = path.toLowerCase();
    return files.has(key) || folders.some((prefix) => key.startsWith(prefix));
  };
  return { protectedTag, protectedPath };
}

// Inventory comes from the running Hub so its paths, access checks and workspace id
// are the same ones used when writing. Never open or rewrite workspace files here.
async function organizeWorkspace(options, selection, tag, collection) {
  const url = new URL(options.hub || 'http://127.0.0.1:4321');
  const headers = { 'X-Hub-Reader': '6' };
  async function api(path, body) {
    const response = await fetch(new URL('/api/' + path, url), {
      method: body === undefined ? 'GET' : 'POST', redirect: 'error',
      headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    if ([409, 412].includes(response.status)) throw new Error(path + ' conflict (' + response.status + '). Preview the current workspace again.');
    if (!response.ok) throw new Error(path + ' returned ' + response.status + ': ' + (await response.text()).slice(0, 180));
    return response.json();
  }
  const cfg = await api('config');
  if (cfg.rev === undefined) cfg.rev = 0; // A fresh hub.json has no revision until its first settings write.
  if (!cfg.workspace || !Number.isSafeInteger(cfg.rev)) throw new Error('Hub workspace id and revision are required.');
  headers['X-Hub-Workspace'] = cfg.workspace;
  if (options.workspace !== undefined && ![cfg.workspace, cfg.root].includes(options.workspace)) {
    throw new Error('The open Hub workspace does not match --workspace.');
  }
  if (options.apply && !options.workspace) throw new Error('Apply requires --workspace with the id or root shown in the preview.');
  const docs = await api('docs'), { folders } = await api('files?tops=1');
  const { protectedTag, protectedPath } = protectedItems(cfg, docs);
  const wanted = new Set(selection.map((p) => p.replace(/\/$/, '')));
  const includes = (p) => !wanted.size || wanted.has(p);
  const skip = new Set(SKIP_TOPS.map((p) => p.toLowerCase()).filter((p) => p !== 'inbox'));
  const files = new Set(), folderPaths = [], singles = [], matched = new Set();
  for (const folder of folders) {
    if (skip.has(folder.toLowerCase()) || protectedPath(folder + '/')) continue;
    if (!includes(folder) && ![...wanted].some((p) => p.startsWith(folder + '/'))) continue;
    const entries = await api('files?path=' + encodeURIComponent(folder));
    if (includes(folder)) matched.add(folder);
    for (const { path } of entries) {
      if (protectedPath(path) || (!includes(folder) && !includes(path))) continue;
      matched.add(path);
      files.add(path);
      if (includes(folder) && folder.toLowerCase() !== 'inbox') folderPaths.push(path);
      else singles.push(path);
    }
  }
  for (const doc of docs) {
    if (doc.path.includes('/') || doc.front || doc.path === 'hub.json' || protectedPath(doc.path) || !includes(doc.path)) continue;
    files.add(doc.path);
    singles.push(doc.path);
    matched.add(doc.path);
  }
  for (const p of wanted) if (!matched.has(p)) throw new Error('No eligible top folder or file listed by Hub: ' + p);
  const groups = cfg.tags || [], collections = cfg.collections || [];
  const report = moveReport({ paths: folderPaths });
  const review = Object.create(null);
  if (tag) for (const f of report.folders) review[f.name] = { tag };
  const writes = moveWrites(report, review);
  const groupBy = new Map(groups.map((g) => [fold(g.tag), g]));
  const changes = new Map(), held = new Set(), mainTags = new Set();
  const key = (path, tag) => path + '\0' + fold(tag);
  function remember(path, tag) { held.add(key(path, tag)); }
  function carries(path, tag) {
    if (held.has(key(path, tag))) return true;
    for (let at = path.indexOf('/'); at >= 0 && at < path.length - 1; at = path.indexOf('/', at + 1)) {
      if (held.has(key(path.slice(0, at + 1), tag))) return true;
    }
    return false;
  }
  for (const g of groups) for (const it of g.items || []) {
    const kind = targetKind(it.target);
    if (kind === 'folder' || kind === 'file') remember(targetPath(it.target) + (kind === 'folder' ? '/' : ''), g.tag);
  }
  for (const d of docs) for (const t of d.tags || []) remember(d.path, t);
  function propose(tag, target) {
    const path = decodeURIComponent(target);
    if (!tag || carries(path, tag)) return;
    const g = groupBy.get(fold(tag));
    if (g?.locked || protectedTag(g?.tag || tag)) {
      throw new Error('Review locked tag in Hub: #' + tag);
    }
    if (Buffer.byteLength(target) > 1000) throw new Error('Target exceeds the Hub limit: ' + path);
    const name = g?.tag || changes.get(fold(tag))?.tag || tag;
    if (!changes.has(fold(tag))) changes.set(fold(tag), { tag: name, targets: [] });
    changes.get(fold(tag)).targets.push(target);
    remember(path, name);
  }
  for (const { tag, targets } of writes.tags) for (const target of targets) propose(tag, target);
  for (const f of report.folders) if (tag || f.tag) mainTags.add(tag || f.tag);
  const encode = (p) => p.split('/').map(encodeURIComponent).join('/').replace(/\(/g, '%28').replace(/\)/g, '%29');
  for (const path of singles) {
    const name = tag || (mostlySound([{ rel: path }]) ? 'Music' : 'Files');
    propose(name, encode(path));
    mainTags.add(name);
  }
  let tracks = 0;
  for (const path of files) if (mostlySound([{ rel: path }])) {
    tracks++;
    propose('Music', encode(path));
  }
  const draft = emptyDraft();
  const tags = [...new Map([...mainTags].map((t) => [fold(t), groupBy.get(fold(t))?.tag || changes.get(fold(t))?.tag || t])).values()];
  const matches = collection ? collections.filter((c) => c.name.toLowerCase() === collection.toLowerCase()) : [];
  if (matches.length > 1 || matches.some((c) => c.locked || Object.hasOwn(cfg.collLocks || {}, c.id) || c.v !== 2)) throw new Error('Choose an unambiguous, unlocked group collection.');
  const existing = matches[0];
  if (collection && tags.length) {
    if (Buffer.byteLength(collection) > 100 || /[\x00-\x1f\x7f]/.test(collection)) throw new Error('Choose a collection name within 100 bytes without control characters.');
    const all = [...(existing?.tags || [asTag(collection) || 'collection']), ...tags];
    if (new Set(all.map(fold)).size > COLL_TAGS_MOST) throw new Error('The collection would exceed the Hub tag limit.');
    if (existing) editCollection(draft, existing.id, { add: tags });
    else {
      const ownTag = asTag(collection) || 'collection';
      newCollection(draft, { name: collection, tags: tags.filter((t) => t.toLowerCase() !== ownTag.toLowerCase()) });
    }
  }
  const plan = planApply(draft, { coll: () => existing });
  const [create] = collectionsOf(plan);
  const update = plan.edits.length ? collectionsEdited([existing], plan)[0] : null;
  const changeCollection = create || update;
  if (changeCollection) {
    const limits = overLimits({ collections: create ? [...collections, create] : collections });
    if (limits.length) throw new Error(limits.join(' '));
    if (changeCollection.tags.length > COLL_TAGS_MOST) throw new Error('The collection would exceed the Hub tag limit.');
    if (Buffer.byteLength(JSON.stringify({ base: Number.MAX_SAFE_INTEGER, set: [changeCollection] })) > 512 * 1024) {
      throw new Error('The collection exceeds the Hub request size limit.');
    }
  }
  const delta = [...changes.values()];
  console.log(JSON.stringify({ workspace: cfg.workspace, root: cfg.root, files: files.size,
    music: { tracks, grouping: "Hub Music groups tracks by their artist and album details." },
    tags: delta, collection: create ? { create: create.name, tags: create.tags } :
      update ? { extend: update.name, add: plan.edits[0].add } : null }, null, 2));
  if (!delta.length && !create && !update) return console.log('No changes.');
  if (!options.apply) return console.log('Preview only. Append these flags to the same command: --apply --workspace ' + JSON.stringify(cfg.workspace));

  // Only append missing targets to existing tags.
  const backup = await api('config/copy', {});
  console.log('Hub settings copy: ' + backup.copy);
  let latest = cfg;
  for (const change of delta) {
    const original = groupBy.get(fold(change.tag));
    const current = latest.tags?.find((g) => fold(g.tag) === fold(change.tag));
    if (!!current !== !!original || current?.rev !== original?.rev) throw new Error('Tags changed during apply. Preview again.');
    let exists = !!original;
    for (let at = 0; at < change.targets.length; at += 200) {
      const items = change.targets.slice(at, at + 200).map((target) => ({
        target, label: Array.from(decodeURIComponent(target).replace(/\/$/, '').split('/').pop()).slice(0, 50).join(''), ts: Date.now(),
      }));
      latest = await api('tags', { base: latest.rev, [exists ? 'add' : 'set']: [{ tag: change.tag, ts: Date.now(), items }] });
      const saved = latest.tags.find((g) => g.tag === change.tag);
      const targets = new Set(saved?.items?.map((it) => it.target));
      if (items.some((it) => !targets.has(it.target))) throw new Error('Hub did not accept every target. Preview again.');
      exists = true;
    }
  }
  if (changeCollection) {
    const c = changeCollection;
    if ((latest.revs?.collections || 0) !== (cfg.revs?.collections || 0)) throw new Error('Collections changed during apply. Preview again.');
    const answer = await api('collections', { base: latest.rev, set: [c] });
    const saved = answer.collections.find((x) => x.id === c.id);
    if (!c.tags.every((t) => saved?.tags?.includes(t))) throw new Error('Hub did not accept the collection. Preview again.');
  }
  console.log('Applied.');
}

main().catch((error) => { console.error(error.message); process.exitCode = 1; });
