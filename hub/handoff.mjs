// Moves the hub from one computer to another, so the phone's installed reader carries on as if nothing happened.
// The reader on a phone is tied to the address it was installed from (https://learner-servr.local:4321): its pairing,
// its offline copies and what was typed in the code sandbox are kept by the phone under that address. A computer that
// answers at that name with the same authority and the same paired devices, and serves the same data/, is the same hub
// to the phone. This carries those in one file (`hub-handoff-<time>.tar`), one computer to the other, either way.
//
//   node handoff.mjs out [folder]        write the hand-off file (into folder, else the folder it was typed in);
//                                         this computer then counts as handed off: start.mjs will not start the hub on
//                                         it until a newer hand-off is taken in (or --anyway)
//   node handoff.mjs in <file> [--force]  take in identity, metadata and catalogues; clients fill the missing files.
//                                         What was here is moved aside first, never deleted. An older hand-off than the
//                                         last one this computer gave or took is refused unless --force
//   node handoff.mjs status               which hand-off this computer has, and whether it holds the hub
//
// New exports carry only notes, settings, catalogues and stable workspace IDs (not document payloads).
// Readers and the desktop contributor fill missing exact versions after import. Legacy full exports still import.
// What travels: the state folder (the authority, its key, the hub's certificate, the paired devices, the other hubs),
// notes, settings and content catalogues for data/ and each workspace. What does not: served.json and the links it made (folders of *this* computer, served
// where they are: each computer keeps its own and they are made again here after a hand-off is taken in), .hub-cache
// (remade at start), .removed/ (what was removed and kept for seven days stays on the computer it was removed on).
// The hub must not be running on this computer while either is done (checked by its port).
//
// The file is a plain tar (any tar can list it), its last entry `handoff/manifest.json`: every file with its size and
// SHA-256. Taking one in reads it twice: once to check every name and that the manifest is there, once to write the
// files beside where they go, checking each against the manifest; only when all are right is anything here replaced.
// It holds the authority's private key: carry it by AirDrop, a cable or a USB stick, not through cloud storage, and
// delete it once taken in (CERTIFICATES.md, "Moving the hub to another computer").
//
// Settings (environment variables), as start.mjs: HUB_ROOT (data/), HUB_STATE (the state folder), PORT; and
// HUB_WORKSPACES (the workspaces folder, hub/workspaces/), for tests.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync, readdirSync, lstatSync, statSync, realpathSync, symlinkSync, utimesSync, chmodSync, rmSync, mkdtempSync, linkSync } from 'node:fs';
import { open } from 'node:fs/promises';
import { connect } from 'node:net';
import { spawnSync } from 'node:child_process';
import { hostname, homedir } from 'node:os';
import { dirname, join, resolve, basename } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url)), top = resolve(here, '..');
const env = process.env;
export const places = () => ({
  data: env.HUB_ROOT || join(top, 'data'),
  workspaces: env.HUB_WORKSPACES || join(here, 'workspaces'),
  state: env.HUB_STATE || (process.platform === 'win32' ? join(env.APPDATA || '.', 'hub') : join(homedir(), '.config', 'hub')),
});
// What this computer knows of hand-offs, in the state folder: { generation, holds, at, computer, to? }. A computer that
// never gave or took one has none: generation 0, and it holds the hub.
const MARK = 'handoff.json';
export function mark(state = places().state) {
  try { const m = JSON.parse(readFileSync(join(state, MARK), 'utf8')); if (Number.isInteger(m.generation)) return m; } catch {}
  return { generation: 0, holds: true };
}
const setMark = (state, m) => { mkdirSync(state, { recursive: true }); writeFileSync(join(state, MARK), JSON.stringify(m, null, 2) + '\n', { mode: 0o600 }); };
// What start.mjs says, and why it stops, on a computer that has handed the hub on. null when it holds it.
export function handedOff(state = places().state) {
  const m = mark(state);
  return m.holds ? null : `This computer handed the hub on at ${m.at}${m.to ? ` (${m.to})` : ''}: what is in data/ here is older than what the phone has been using since.\n` +
    '  Bring the newer one back first: on the computer that has it, stop the hub and run  npm run handoff:out\n' +
    '  then here:  npm run handoff:in -- <that file>      (or start anyway with  npm start -- --anyway)';
}

const SKIP_DATA = new Set(['.hub-cache', '.removed', '.hub-content-parts']), SKIP_STATE = new Set(['served.json', MARK]);
const stamp = () => new Date().toISOString().replace(/[:.]/g, '-').replace(/-\d{3}Z$/, 'Z');
const say = (s) => console.log(s);
const fail = (s) => { console.error(s); process.exit(1); };

// Whether something answers on the hub's port on this computer.
function running(port = Number(env.PORT) || 4321) {
  return new Promise((ok) => {
    const s = connect({ host: '127.0.0.1', port });
    s.setTimeout(1000, () => { s.destroy(); ok(false); });
    s.on('connect', () => { s.destroy(); ok(true); });
    s.on('error', () => ok(false));
  });
}

// Every file under a folder, as [path inside the archive, path on disk], links not followed (a served folder's link is
// this computer's own), and the names in `skip` at its top left out.
function walk(dir, prefix, skip = new Set()) {
  const out = [];
  if (!existsSync(dir)) return out;
  const go = (abs, rel, depth) => {
    for (const e of readdirSync(abs, { withFileTypes: true })) {
      if (depth === 0 && skip.has(e.name)) continue;
      const a = join(abs, e.name), r = `${rel}/${e.name}`;
      if (e.isSymbolicLink()) continue;
      if (e.isDirectory()) { out.push([r + '/', a]); go(a, r, depth + 1); } else if (e.isFile()) out.push([r, a]);
    }
  };
  go(dir, prefix, 0);
  return out;
}

// ---- tar, ustar with pax headers for long or non-ASCII names and sizes over 8 GB --------------------------------------
const BLOCK = 512, PIECE = 1 << 20;
function header(name, size, mtime, type) {
  const h = Buffer.alloc(BLOCK);
  h.write(name, 0, 100, 'utf8');
  h.write((type === '5' ? '0000755' : '0000644') + '\0', 100);
  h.write('0000000\0', 108); h.write('0000000\0', 116);
  h.write((size < 0o77777777777 ? size : 0).toString(8).padStart(11, '0') + '\0', 124);
  h.write(Math.floor(mtime).toString(8).padStart(11, '0') + '\0', 136);
  h.write('        ', 148);
  h.write(type, 156);
  h.write('ustar\0' + '00', 257);
  let sum = 0; for (const b of h) sum += b;
  h.write(sum.toString(8).padStart(6, '0') + '\0 ', 148);
  return h;
}
function paxRecord(key, value) {
  const body = ` ${key}=${value}\n`;
  let n = Buffer.byteLength(body) + 1;
  while (String(n).length + Buffer.byteLength(body) !== n) n = String(n).length + Buffer.byteLength(body);
  return `${n}${body}`;
}
const pad = (n) => (BLOCK - (n % BLOCK)) % BLOCK;

async function writeArchive(file, entries) {
  const fh = await open(file, 'wx', 0o600);
  let at = 0;
  const put = async (buf) => { await fh.write(buf, 0, buf.length, at); at += buf.length; };
  const begin = async (name, size, mtime, type) => {
    const plain = /^[\x20-\x7e]*$/.test(name) && Buffer.byteLength(name) < 100;
    if (!plain || size >= 0o77777777777) {
      const pax = Buffer.from((plain ? '' : paxRecord('path', name)) + (size >= 0o77777777777 ? paxRecord('size', String(size)) : ''));
      await put(header('PaxHeader', pax.length, mtime, 'x')); await put(pax); await put(Buffer.alloc(pad(pax.length)));
    }
    await put(header(plain ? name : name.replace(/[^\x20-\x7e]/g, '_').slice(0, 99), size, mtime, type));
  };
  const manifest = [];
  try {
    for (const [name, abs] of entries) {
      const st = statSync(abs);
      if (name.endsWith('/')) { await begin(name, 0, st.mtimeMs / 1000, '5'); continue; }
      await begin(name, st.size, st.mtimeMs / 1000, '0');
      const hash = createHash('sha256'), src = await open(abs, 'r'), buf = Buffer.alloc(PIECE);
      let left = st.size, pos = 0;
      try {
        while (left > 0) {
          const { bytesRead } = await src.read(buf, 0, Math.min(PIECE, left), pos);
          if (!bytesRead) throw new Error(`${abs} became shorter while it was being read`);
          hash.update(buf.subarray(0, bytesRead)); await put(buf.subarray(0, bytesRead));
          left -= bytesRead; pos += bytesRead;
        }
      } finally { await src.close(); }
      await put(Buffer.alloc(pad(st.size)));
      manifest.push({ path: name, size: st.size, sha256: hash.digest('hex') });
    }
    return { manifest, end: async (m) => { const b = Buffer.from(JSON.stringify(m, null, 1) + '\n'); await begin('handoff/manifest.json', b.length, Date.now() / 1000, '0'); await put(b); await put(Buffer.alloc(pad(b.length) + 2 * BLOCK)); await fh.sync(); await fh.close(); } };
  } catch (e) { await fh.close(); rmSync(file, { force: true }); throw e; }
}

// Each entry of an archive in turn: { name, type, size, mtime, read(cb) }, read giving the content a piece at a time.
async function* readArchive(file) {
  const fh = await open(file, 'r'), h = Buffer.alloc(BLOCK);
  let at = 0, pax = {};
  const field = (o, n) => h.toString('utf8', o, o + n).replace(/\0.*$/s, '');
  try {
    for (;;) {
      const { bytesRead } = await fh.read(h, 0, BLOCK, at);
      if (bytesRead < BLOCK) throw new Error('the file ends in the middle: it was not copied whole');
      if (h.every((b) => b === 0)) return;
      let sum = 0; for (let i = 0; i < BLOCK; i++) sum += i >= 148 && i < 156 ? 32 : h[i];
      if (sum !== parseInt(field(148, 8).trim(), 8)) throw new Error('the file is damaged (a header does not add up)');
      const type = field(156, 1) || '0', size = pax.size ? Number(pax.size) : parseInt(field(124, 12).trim() || '0', 8);
      const name = pax.path || field(0, 100), mtime = parseInt(field(136, 12).trim() || '0', 8);
      const start = at + BLOCK;
      at = start + size + pad(size);
      if (type === 'x') {
        const b = Buffer.alloc(size); await fh.read(b, 0, size, start);
        pax = {};
        for (let i = 0; i < b.length;) {   // records "<length> <key>=<value>\n", the length counting itself, in bytes
          const sp = b.indexOf(0x20, i), n = parseInt(b.toString('utf8', i, sp), 10);
          if (!(n > 0)) throw new Error('the file is damaged (a pax header)');
          const rec = b.toString('utf8', sp + 1, i + n - 1), eq = rec.indexOf('=');
          pax[rec.slice(0, eq)] = rec.slice(eq + 1);
          i += n;
        }
        continue;
      }
      pax = {};
      yield { name, type, size, mtime, read: async (cb) => {
        const buf = Buffer.alloc(Math.min(PIECE, Math.max(size, 1)));
        for (let left = size, pos = start; left > 0;) {
          const { bytesRead } = await fh.read(buf, 0, Math.min(buf.length, left), pos);
          if (!bytesRead) throw new Error('the file ends in the middle: it was not copied whole');
          await cb(buf.subarray(0, bytesRead)); left -= bytesRead; pos += bytesRead;
        }
      } };
    }
  } finally { await fh.close(); }
}

// A name from the archive, checked: inside one of the three places, no part empty, `.` or `..`, and (on Windows) none
// that Windows cannot hold. Gives the place and the rest, or a reason.
const WIN_BAD = /[<>:"|?*\x00-\x1f]|[. ]$|^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i;
function placeOf(name) {
  const parts = name.replace(/\/$/, '').split('/');
  if (!['state', 'data', 'workspaces', 'handoff'].includes(parts[0])) return { why: 'is not part of a hand-off' };
  for (const p of parts) if (!p || p === '.' || p === '..' || p.includes('\\')) return { why: 'is not a plain path' };
  if (process.platform === 'win32') for (const p of parts.slice(1)) if (WIN_BAD.test(p)) return { why: `has a name Windows cannot hold ("${p}"): rename it on the other computer and hand off again` };
  return { place: parts[0], rest: parts.slice(1) };
}

async function hashFile(file) {
  const fh = await open(file, 'r'), hash = createHash('sha256'), buf = Buffer.alloc(1 << 20);
  try { for (;;) { const { bytesRead } = await fh.read(buf); if (!bytesRead) break; hash.update(buf.subarray(0, bytesRead)); } }
  finally { await fh.close(); }
  return hash.digest('hex');
}

async function out(folder) {
  const p = places();
  if (await running()) fail('The hub is running on this computer: stop it first (Ctrl-C where it runs), so nothing changes while it is copied.');
  if (!existsSync(p.data)) fail(`There is no ${p.data} to hand on.`);
  const m = mark(p.state);
  if (!m.holds && !process.argv.includes('--force')) fail(handedOff(p.state).split('\n')[0] + '\n  Handing it on again would hand on that older copy. If that is really what you want: npm run handoff:out -- --force');
  const generation = m.generation + 1, at = new Date().toISOString(), computer = hostname();
  // Keep server identity, notes and settings portable; documents stay at their sources.
  const exe = env.HUBD || join(top, 'server-cpp', process.platform === 'win32' ? 'hubd.exe' : 'hubd');
  if (!env.HUBD) {
    const built = spawnSync(process.execPath, [join(here, 'start.mjs'), 'build'], { stdio: 'inherit' });
    if (built.status !== 0) fail('The server could not be built; nothing was handed off.');
  }
  const scratch = join(top, 'server-cpp', 'build');
  mkdirSync(scratch, { recursive: true });
  const staging = mkdtempSync(join(scratch, 'handoff-catalogue-'));
  const roots = [[p.data, 'data']];
  if (existsSync(p.workspaces)) for (const e of readdirSync(p.workspaces, { withFileTypes: true })) {
    if (e.isDirectory() && !e.name.startsWith('.')) roots.push([join(p.workspaces, e.name), 'workspaces/' + e.name]);
  }
  mkdirSync(p.state, { recursive: true });
  const entries = [['state/', p.state], ['workspaces/', staging],
    ...walk(p.state, 'state', SKIP_STATE).filter(([n]) => !n.startsWith('state/.before-handoff-'))];
  const metadata = (name, prefix, sources) => {
    if (name.endsWith('/')) return false;
    const rel = name.slice(prefix.length + 1);
    if (sources.includes(rel.split('/')[0])) return false;
    return rel.startsWith('notes/') || ['hub.json', '.names.json'].includes(rel) || basename(rel) === 'FRONTPAGE.md';
  };
  try {
    for (const [root, prefix] of roots) {
      say(`Cataloguing ${root} (reading hashes; document bytes stay here)…`);
      const result = spawnSync(exe, [root, '--www', here, '--state', p.state,
        '--workspaces', join(staging, 'unused-workspaces'), '--content-catalogue'], { encoding: 'utf8', maxBuffer: 34 * 1024 * 1024 });
      if (result.status !== 0 || result.error) throw new Error(result.stderr || result.error?.message || 'catalogue failed');
      const catalogue = JSON.parse(result.stdout);
      const generated = join(staging, String(roots.findIndex(([r]) => r === root)));
      mkdirSync(generated);
      writeFileSync(join(generated, '.hub-content.json'), JSON.stringify(catalogue));
      writeFileSync(join(generated, '.hub-workspace.json'), JSON.stringify({ root: catalogue.root, sourceFolders: catalogue.sourceFolders || [] }));
      entries.push([prefix + '/', root], ...walk(root, prefix, SKIP_DATA).filter(([n]) => metadata(n, prefix, catalogue.sourceFolders || [])),
        [prefix + '/.hub-content.json', join(generated, '.hub-content.json')],
        [prefix + '/.hub-workspace.json', join(generated, '.hub-workspace.json')]);
    }
    if (existsSync(join(p.workspaces, '.current'))) entries.push(['workspaces/.current', join(p.workspaces, '.current')]);
    const file = join(resolve(folder || env.INIT_CWD || process.cwd()), `hub-handoff-${stamp()}.tar`);
    say(`Writing ${file} (identity, notes, settings and catalogues; no document payloads)`);
    const w = await writeArchive(file, entries);
    const info = { generation, at, computer, contentMode: 'clients', files: w.manifest.length, bytes: w.manifest.reduce((s, f) => s + f.size, 0) };
    await w.end({ ...info, manifest: w.manifest });
    const back = await check(file);
    if (back.why) { rmSync(file, { force: true }); throw new Error(`hand-off did not read back: ${back.why}`); }
    for (const [root] of roots) {
      const identity = join(root, '.hub-workspace.json');
      if (!existsSync(identity)) writeFileSync(identity, JSON.stringify({ root: root.replaceAll('\\', '/') }), { flag: 'wx' });
    }
    setMark(p.state, { generation, holds: false, at, computer, to: `hand-off ${generation}, ${basename(file)}` });
    say(`Done: ${(info.bytes / 1e6).toFixed(1)} MB, read back and checked. Documents remain on this computer.\n` +
      `  On the other computer, with its hub stopped: npm run handoff:in -- <path to ${basename(file)}>\n` +
      `  Paired readers offer their kept copies automatically. Here, use npm run contribute -- --pair --hub https://learner-servr.local:4321 --folder "${p.data}"\n` +
      `  This file holds the hub's private key: carry it by cable, AirDrop or USB, and delete it after import.\n` +
      `  This computer will not start the hub until a newer hand-off is taken in (use the contributor instead).`);
  } finally { rmSync(staging, { recursive: true, force: true }); }
}

// Reads the whole archive: every name usable here, every file's bytes matching the manifest. { meta } or { why }.
async function check(file) {
  const seen = new Map();
  let meta = null;
  try {
    for await (const e of readArchive(file)) {
      if (e.name === 'handoff/manifest.json') { const parts = []; await e.read((b) => { parts.push(Buffer.from(b)); }); meta = JSON.parse(Buffer.concat(parts).toString('utf8')); continue; }
      const p = placeOf(e.name);
      if (p.why) return { why: `${e.name} ${p.why}` };
      if (e.type === '5') continue;
      if (e.type !== '0') return { why: `${e.name} is not a plain file` };
      const isCatalogue = e.name.endsWith('/.hub-content.json');
      if (isCatalogue && e.size > 32 * 1024 * 1024) return { why: `${e.name} exceeds the catalogue limit` };
      const hash = createHash('sha256'), chunks = []; let n = 0;
      await e.read((b) => { hash.update(b); n += b.length; if (isCatalogue) chunks.push(Buffer.from(b)); });
      if (isCatalogue) {
        const catalogue = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if (catalogue.version !== 1 || typeof catalogue.root !== 'string' || !catalogue.root || !Array.isArray(catalogue.files) || !Array.isArray(catalogue.docs)) return { why: `${e.name} is not a supported content catalogue` };
        const prefix = e.name.slice(0, -'/.hub-content.json'.length), paths = new Set();
        for (const f of catalogue.files) {
          if (typeof f.path !== 'string' || !Number.isSafeInteger(f.size) || f.size < 0 || !/^[a-f0-9]{64}$/.test(f.sha256)) return { why: `${e.name} has an invalid file entry` };
          const checked = placeOf(prefix + '/' + f.path);
          if (checked.why) return { why: `${f.path} ${checked.why}` };
          if (paths.has(f.path)) return { why: `${e.name} repeats ${f.path}` };
          paths.add(f.path);
        }
      }
      seen.set(e.name, { size: n, sha256: hash.digest('hex') });
    }
  } catch (err) { return { why: err.message }; }
  if (!meta || !Array.isArray(meta.manifest) || !Number.isInteger(meta.generation)) return { why: 'it has no manifest at its end: it was not copied whole, or is not a hand-off' };
  if (meta.manifest.length !== seen.size) return { why: `the manifest names ${meta.manifest.length} files, the file holds ${seen.size}` };
  for (const f of meta.manifest) { const s = seen.get(f.path); if (!s || s.size !== f.size || s.sha256 !== f.sha256) return { why: `${f.path} is not as it was written` }; }
  return { meta };
}

async function take(file) {
  const p = places();
  if (!file) fail('Which file? npm run handoff:in -- <path to hub-handoff-….tar>');
  file = resolve(env.INIT_CWD || process.cwd(), file);
  if (!existsSync(file)) fail(`There is no ${file}.`);
  if (await running()) fail('The hub is running on this computer: stop it first (Ctrl-C where it runs).');
  say(`Checking ${file}…`);
  const { meta, why } = await check(file);
  if (why) fail(`Not taken in: ${why}. Nothing here was changed.`);
  const m = mark(p.state);
  if (meta.generation <= m.generation && !process.argv.includes('--force'))
    fail(`Not taken in: this is hand-off ${meta.generation} (from ${meta.computer}, ${meta.at}), and this computer already had hand-off ${m.generation}${m.holds ? ' and holds the hub' : ''}.\n  Taking an older one in would put older notes in place of newer. If that is really what you want: npm run handoff:in -- <file> --force`);

  // Written beside where each goes, under names of their own, so that what is here is untouched until all is written.
  const t = stamp(), incoming = { data: `${p.data}.handoff-incoming`, workspaces: `${p.workspaces}.handoff-incoming`, state: join(p.state, `.handoff-incoming-${t}`) };
  for (const d of Object.values(incoming)) rmSync(d, { recursive: true, force: true });
  const times = [];
  try {
    for await (const e of readArchive(file)) {
      const { place, rest } = placeOf(e.name);
      if (place === 'handoff') continue;
      const dest = join(incoming[place], ...rest);
      if (e.type === '5') { mkdirSync(dest, { recursive: true }); times.push([dest, e.mtime]); continue; }
      mkdirSync(dirname(dest), { recursive: true });
      const fh = await open(dest, 'wx', place === 'state' ? 0o600 : 0o644);
      let pos = 0;
      try { await e.read(async (b) => { await fh.write(b, 0, b.length, pos); pos += b.length; }); await fh.sync(); } finally { await fh.close(); }
      utimesSync(dest, e.mtime, e.mtime);
    }
    for (const [d, s] of times.reverse()) utimesSync(d, s, s);
  } catch (err) {
    for (const d of Object.values(incoming)) rmSync(d, { recursive: true, force: true });
    fail(`Not taken in: ${err.message}. Nothing here was changed.`);
  }

  // Now the swap: what was here moved aside (never deleted), what came put in its place.
  const aside = [], previous = {};
  for (const place of ['data', 'workspaces']) {
    const has = existsSync(incoming[place]), was = existsSync(p[place]);
    if (was) { const to = `${p[place]}.before-handoff-${t}`; renameSync(p[place], to); aside.push(to); previous[place] = to; }
    if (has) renameSync(incoming[place], p[place]);
  }
  mkdirSync(p.state, { recursive: true });
  chmodSync(p.state, 0o700);
  const keep = join(p.state, `.before-handoff-${t}`);
  for (const name of readdirSync(incoming.state)) {
    const to = join(p.state, name);
    if (existsSync(to)) { mkdirSync(keep, { recursive: true, mode: 0o700 }); renameSync(to, join(keep, name)); }
    renameSync(join(incoming.state, name), to);
  }
  rmSync(incoming.state, { recursive: true, force: true });
  if (existsSync(keep)) aside.push(keep);
  setMark(p.state, { generation: meta.generation, holds: true, at: new Date().toISOString(), computer: hostname(), from: `${meta.computer}, ${meta.at}` });

  // This computer's own folders served where they are: their links were in the data/ just moved aside.
  const relinked = [], missing = [];
  try {
    const served = JSON.parse(readFileSync(join(p.state, 'served.json'), 'utf8')).folders || [];
    for (const f of served) {
      const root = f.workspace;
      let real = null; try { real = realpathSync(root); } catch {}
      if (!real) continue;
      const link = join(real, f.name);
      if (existsSync(link) || (() => { try { lstatSync(link); return true; } catch { return false; } })()) { missing.push(`${f.name} (something by that name came with the hand-off)`); continue; }
      if (!existsSync(f.path)) { missing.push(`${f.name} (${f.path} is not there)`); continue; }
      try { symlinkSync(f.path, link, process.platform === 'win32' ? 'junction' : 'dir'); relinked.push(f.name); } catch (err) { missing.push(`${f.name} (${err.message})`); }
    }
  } catch {}

  // Reuse identical ordinary files already on this disk without retransferring
  // them. Hard links leave the preserved source in place; later API edits replace
  // files atomically. Never follow an unregistered link in a previous workspace.
  let reused = 0;
  if (meta.contentMode === 'clients') {
    const roots = [[p.data, previous.data]];
    if (previous.workspaces && existsSync(p.workspaces)) for (const e of readdirSync(p.workspaces, { withFileTypes: true })) {
      if (e.isDirectory()) roots.push([join(p.workspaces, e.name), join(previous.workspaces, e.name)]);
    }
    for (const [root, old] of roots) {
      if (!old || !existsSync(old)) continue;
      let catalogue;
      try { catalogue = JSON.parse(readFileSync(join(root, '.hub-content.json'), 'utf8')); } catch { continue; }
      for (const f of catalogue.files || []) {
        const parts = f.path.split('/');
        if (parts.some((x) => !x || x === '.' || x === '..' || x.includes('\\'))) continue;
        const from = join(old, ...parts), to = join(root, ...parts);
        if (existsSync(to)) continue;
        try {
          const real = realpathSync(from), base = realpathSync(old);
          if (!real.startsWith(base + (process.platform === 'win32' ? '\\' : '/'))) continue;
          if (statSync(real).size !== f.size || await hashFile(real) !== f.sha256) continue;
          mkdirSync(dirname(to), { recursive: true });
          linkSync(real, to); reused++;
        } catch { /* a source that is absent or cannot be linked can contribute later */ }
      }
    }
  }

  say(`Taken in: hand-off ${meta.generation} from ${meta.computer} (${meta.at}), ${meta.files} files.\n` +
    (reused ? `  ${reused} matching local files reused without copying bytes.\n` : '') +
    (meta.contentMode === 'clients' ? '  Missing documents will be filled by connected clients; keep source computers and their data available.\n' : '') +
    (aside.length ? `  What was here is kept, not deleted:\n${aside.map((a) => `    ${a}`).join('\n')}\n  Keep preserved data while any originals may still be needed; inspect it before removing anything.\n` : '') +
    (relinked.length ? `  This computer's own served folders linked again: ${relinked.join(', ')}\n` : '') +
    (missing.length ? `  Not linked again: ${missing.join('; ')}\n` : '') +
    `  Start the hub as before (npm run start:network, or start:network:win). The phone needs nothing: same address, same pairing.\n` +
    `  Now delete ${basename(file)}: it holds the hub's private key.`);
}

function status() {
  const p = places(), m = mark(p.state);
  say(m.generation === 0 ? 'No hand-off given or taken here: this computer holds the hub.'
    : m.holds ? `This computer holds the hub: hand-off ${m.generation}, taken in ${m.at}${m.from ? ` (from ${m.from})` : ''}.`
    : handedOff(p.state));
  say(`  data: ${p.data}\n  workspaces: ${p.workspaces}\n  state: ${p.state}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [what, arg] = process.argv.slice(2).filter((a) => a !== '--win' && a !== '--force');
  if (what === 'out') await out(arg);
  else if (what === 'in') await take(arg);
  else if (what === 'status') status();
  else fail('node handoff.mjs out [folder] | in <file> [--force] | status');
}
