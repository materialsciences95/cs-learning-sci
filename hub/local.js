// Everything the reader keeps on this device goes through here: small values
// (`store`, in localStorage) and document copies and files waiting to be sent
// (`idb`, in IndexedDB). With protection off they are stored as they are. With
// it on (see vault.js) they are stored encrypted, under names that are hashed,
// and can only be read while the reader is unlocked.
import { vault } from './vault.js';
export { vault };

// How the reader looks is not private, and is needed before unlocking.
const PLAIN = new Set(['theme', 'themeSide', 'themeRight', 'font', 'view', 'hlType', 'annotator']);
const VAULT_META = 'hub:vault';
const te = new TextEncoder(), td = new TextDecoder();

let mode = 'plain';      // 'plain': no protection.  'locked': protected, no key.  'open': protected, unlocked.
const cache = new Map(); // private values, decrypted, while unlocked (JSON text by key)
let tail = Promise.resolve(); // encrypted writes happen one after another, in order
const later = (job) => (tail = tail.then(job).catch(() => {}));

// A very small wrapper over IndexedDB. If the browser refuses storage, every
// call quietly does nothing and the reader simply keeps no copies.
const db = {
  open() {
    return (this.db ||= new Promise((resolve) => {
      try {
        const req = indexedDB.open('hub', 2);
        req.onupgradeneeded = () => { for (const name of ['docs', 'files', 'kv']) if (!req.result.objectStoreNames.contains(name)) req.result.createObjectStore(name, { keyPath: 'key' }); };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch { resolve(null); }
    }));
  },
  // Why the last write was refused: the browser's error (its name says whether it was for want of room,
  // QuotaExceededError), or null. A caller that needs to say why reads it at once (idb.refused).
  refused: null,
  async run(name, how, fn) {
    const d = await this.open();
    if (!d) { if (how === 'readwrite') this.refused = new DOMException('This browser keeps no storage for the reader.', 'UnknownError'); return null; }
    return new Promise((resolve) => {
      let tx, req;
      try { tx = d.transaction(name, how); req = fn(tx.objectStore(name)); }
      catch (e) { if (how === 'readwrite') this.refused = e; return resolve(null); }   // a value it cannot store (DataCloneError) throws here
      tx.oncomplete = () => { if (how === 'readwrite') this.refused = null; resolve(req ? req.result : null); };
      tx.onerror = tx.onabort = () => { if (how === 'readwrite') this.refused = tx.error || req?.error || new DOMException('The write was not completed.', 'AbortError'); resolve(null); };
    });
  },
  get: (name, key) => db.run(name, 'readonly', (s) => s.get(key)),
  put: (name, value) => db.run(name, 'readwrite', (s) => s.put(value)),
  del: (name, key) => db.run(name, 'readwrite', (s) => s.delete(key)),
  keys: (name) => db.run(name, 'readonly', (s) => s.getAllKeys()),
  all: (name) => db.run(name, 'readonly', (s) => s.getAll()),
  clear: (name) => db.run(name, 'readwrite', (s) => s.clear()),
};

const lsGet = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
// Whether a refusal was for want of room: by its name, or by the old numeric codes (22 in WebKit and Chrome, 1014 in
// Firefox). Anything else (storage switched off, a value that cannot be written as JSON, the store gone away while the
// app slept) is a failure of its own, and is never said to be the device being full.
const isFull = (e) => e?.name === 'QuotaExceededError' || e?.name === 'NS_ERROR_DOM_QUOTA_REACHED' || e?.code === 22 || e?.code === 1014;
// The values that could not be kept anywhere on this device, each with the browser's reason; one that is written later
// comes off the list. A value the small store refuses but the larger store takes is not on it: nothing was lost.
const unsaved = new Map();
let onUnsaved = null;   // the reader's: told when the list changes, so what it says is never left over from a moment ago
const markUnsaved = (k, err) => { const was = unsaved.get(k); unsaved.set(k, err || new DOMException('The value was not written.', 'UnknownError')); if (!was || isFull(was) !== isFull(unsaved.get(k))) onUnsaved?.(); };
const markSaved = (k) => { if (unsaved.delete(k)) onUnsaved?.(); };

// The small store (localStorage) holds about 5 MB for the whole site, every hub and workspace kept here together,
// however much room the device has. A value it refuses for want of room goes to the larger store (IndexedDB) instead,
// numbered as the mirrored ones are, and is read from there (see below): so a full small store loses nothing.
const mirrors = new Map();   // key -> JSON text, for the keys whose copy in the larger store is the newer one
let numbered = 0;
const nextNumber = () => (numbered = Math.max(Date.now(), numbered + 1));
const mirrorKey = (k) => 'plain|' + k;
function spill(k, json, smallErr) {
  const n = nextNumber();
  mirrors.set(k, json);
  later(async () => { if ((await db.put('kv', { key: mirrorKey(k), k, json, n })) != null) markSaved(k); else markUnsaved(k, isFull(smallErr) ? smallErr : db.refused || smallErr); });
}
function lsSet(k, v) {
  let json;
  try { json = JSON.stringify(v); } catch (e) { return markUnsaved(k, e); }
  try {
    localStorage.setItem(k, json);
    // Once spilled, the larger store's copy is older now: numbered, so the start reads this one.
    if (mirrors.has(k)) { mirrors.delete(k); try { localStorage.setItem('n:' + k, String(nextNumber())); } catch {} later(() => db.del('kv', mirrorKey(k))); }
    markSaved(k);
  } catch (e) {
    if (isFull(e) && !PLAIN.has(k)) spill(k, json, e); else markUnsaved(k, e);
  }
}

async function putKv(k, json) {
  const key = await vault.name('kv|' + k);
  // With protection on, values live in the larger store; a failed write there is noted the same way.
  if ((await db.put('kv', { key, data: await vault.seal(te.encode(JSON.stringify({ k, json })), key) })) == null) markUnsaved(k, db.refused); else markSaved(k);
}

// The notes, what waits to be sent, and the lists of documents can outgrow the small store, and a write it refuses was
// lost on the next start. Unprotected, they are written to the larger store too, numbered, and at the start the newer
// of the two is read: so a full small store loses none of them, and a write still lands at once wherever it fits.
// (Protected, everything private is in the larger store already.)
// The tags, the collections and the sheets (21 November 2026; ORGANIZATION.md, step 2) as well: a list of thousands
// of items is written to both stores at once, not left to a refusal of the small one to spill it. Organize's draft
// (22 November 2026) the same way: it holds changes for up to 5,000 files; and when each file was last opened here
// (`opened:`, up to 5,000).
const MIRRORED = /^(notes|outbox|pending|refused|docs|groups|collections|collsSeen|sheets|syncAsk|organize|opened):/;
function setMirrored(k, v) {
  const json = JSON.stringify(v), n = nextNumber();
  mirrors.set(k, json);
  // The small store's copy is numbered only once it is written whole: a refused write leaves its number behind. The
  // value is lost only if neither store takes it, and is said to be only once the larger store has answered.
  let small = null;
  try { localStorage.setItem(k, json); localStorage.setItem('n:' + k, String(n)); markSaved(k); } catch (e) { small = e; }
  later(async () => { if ((await db.put('kv', { key: mirrorKey(k), k, json, n })) != null) markSaved(k); else if (small) markUnsaved(k, isFull(small) ? small : db.refused || small); });
}
async function loadMirrors() {
  mirrors.clear();
  for (const rec of (await db.all('kv')) || []) {
    if (!rec.key?.startsWith?.('plain|') || typeof rec.json !== 'string') continue;
    numbered = Math.max(numbered, rec.n || 0);
    const small = Number(localStorage.getItem('n:' + rec.k)) || 0;
    if ((rec.n || 0) > small || localStorage.getItem(rec.k) == null) mirrors.set(rec.k, rec.json);
  }
}

// A thing's details (ORGANIZATION.md, step 6: 20,000 tracks are about 3 MB, most of the small store's room) are kept in
// the larger store alone, as a refused value spills there: never in the small store at all. So are the hub's sets of the
// same bytes (step 8, `copies:<root>`: up to 512 KB of paths a workspace), and which kept copy each path with the same
// bytes reads (step 8b, `held:<root>:<n>`, 32 buckets a workspace: up to 20,000 pairs, about 2 MB).
const LARGE = /^(meta|copies|held|lockedList|lockedTags|lockedColls):/;   // and what is behind a lock (`lockedList:<root>`, `lockedTags:<root>`, `lockedColls:<root>`: app.js, heldBehindLocks, hubColls)
export const store = {
  get(k) {
    if (PLAIN.has(k)) return lsGet(k);
    if (mode === 'plain') { if (mirrors.has(k)) { try { return JSON.parse(mirrors.get(k)); } catch { return null; } } return lsGet(k); }
    try { return cache.has(k) ? JSON.parse(cache.get(k)) : null; } catch { return null; }
  },
  set(k, v) {
    if (PLAIN.has(k)) return lsSet(k, v);
    if (mode === 'plain') { if (LARGE.test(k)) { let json; try { json = JSON.stringify(v); } catch (e) { return markUnsaved(k, e); } return spill(k, json); } return MIRRORED.test(k) ? setMirrored(k, v) : lsSet(k, v); }
    const json = JSON.stringify(v);
    cache.set(k, json);
    if (mode === 'open') later(() => putKv(k, json)); // while locked, nothing private is written at all
  },
};

// A record with an optional Blob, as one run of bytes: length of the JSON part, the JSON, then the blob.
async function pack(value) {
  const { blob, ...rest } = value;
  const head = te.encode(JSON.stringify({ ...rest, blobType: blob ? blob.type : null }));
  const body = blob ? new Uint8Array(await blob.arrayBuffer()) : new Uint8Array(0);
  const out = new Uint8Array(4 + head.length + body.length);
  new DataView(out.buffer).setUint32(0, head.length);
  out.set(head, 4);
  out.set(body, 4 + head.length);
  return out;
}
function unpack(bytes) {
  const n = new DataView(bytes.buffer, bytes.byteOffset).getUint32(0);
  const { blobType, ...rest } = JSON.parse(td.decode(bytes.subarray(4, 4 + n)));
  if (blobType != null) rest.blob = new Blob([bytes.slice(4 + n)], { type: blobType });
  return rest;
}
const index = (name) => store.get('idx:' + name) || [];

// Document copies ("docs") and files waiting to be sent ("files"). Records are
// { key, …, text or blob }; the caller never sees whether they are encrypted.
export const idb = {
  async get(name, key) {
    if (mode === 'plain') return db.get(name, key);
    if (mode !== 'open') return null;
    await tail;
    const hashed = await vault.name(name + '|' + key), rec = await db.get(name, hashed);
    if (!rec) return null;
    try { return unpack(await vault.open(rec.data, hashed)); } catch { return null; }
  },
  // True if the record was stored. False when the browser refused it (idb.refused says why: QuotaExceededError when
  // there was no room), or the store is locked.
  async put(name, value) {
    if (mode === 'plain') return (await db.put(name, value)) != null;
    if (mode !== 'open') { db.refused = new DOMException('The copies on this device are locked.', 'InvalidStateError'); return false; }
    const hashed = await vault.name(name + '|' + value.key);
    let sealed;
    try { sealed = await vault.seal(await pack(value), hashed); } catch (e) { db.refused = e; return false; }   // too large to hold whole while encrypting
    if ((await db.put(name, { key: hashed, data: sealed })) == null) return false;
    if (!index(name).includes(value.key)) store.set('idx:' + name, [...index(name), value.key]);
    return true;
  },
  get refused() { return db.refused; },
  // Whether what was just stored can be read back from this device as it was written: the record is there, its file
  // is the size it should be, and its first and last bytes can be read (a file the browser lost, or only part of,
  // fails here), or its text is the same length. Nothing is counted as kept on this device until this says so.
  async readable(name, key, { size, length } = {}) {
    let rec;
    try { rec = await this.get(name, key); } catch { return false; }
    if (!rec) return false;
    if (rec.blob) {
      if (size != null && rec.blob.size !== size) return false;
      try {
        const n = rec.blob.size;
        await rec.blob.slice(0, Math.min(n, 64)).arrayBuffer();
        if (n > 64) await rec.blob.slice(n - 64).arrayBuffer();
        return true;
      } catch { return false; }
    }
    return typeof rec.text === 'string' && (length == null || rec.text.length === length);
  },
  async del(name, key) {
    if (mode === 'plain') return db.del(name, key);
    if (mode !== 'open') return null;
    await db.del(name, await vault.name(name + '|' + key));
    store.set('idx:' + name, index(name).filter((k) => k !== key));
    return null;
  },
  async keys(name) {
    if (mode === 'plain') return db.keys(name);
    return mode === 'open' ? index(name) : [];
  },
  // How many bytes a record takes on this device: its file, or its text as UTF-8; encrypted, what is stored, which
  // is measured without decrypting it. 0 if there is none (or the store is locked).
  async size(name, key) {
    if (mode === 'plain') {
      const r = await db.get(name, key);
      return !r ? 0 : r.blob ? r.blob.size : typeof r.text === 'string' ? utf8Length(r.text) : 0;
    }
    if (mode !== 'open') return 0;
    const r = await db.get(name, await vault.name(name + '|' + key));
    return r?.data?.byteLength || 0;
  },
};
function utf8Length(s) {
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x80) n += 1;
    else if (c < 0x800) n += 2;
    else if (c >= 0xd800 && c <= 0xdbff) { n += 4; i++; }   // a pair of surrogates is one character of four bytes
    else n += 3;
  }
  return n;
}

const privateKeys = () => Object.keys(localStorage).filter((k) => !PLAIN.has(k) && k !== VAULT_META);

export const local = {
  get mode() { return mode; },
  get canProtect() { return vault.available; },
  // Some value could not be kept anywhere on this device for want of room (`full`), or for another reason (`unsaved`:
  // the browser's error, or null). The reader says which: a refusal that is not for room is never called "full".
  get full() { return [...unsaved.values()].some(isFull); },
  get unsaved() { return unsaved.size ? [...unsaved.values()].find((e) => !isFull(e)) || [...unsaved.values()][0] : null; },
  onUnsaved(fn) { onUnsaved = fn; },
  // Call first. Says whether a passphrase is needed before anything can be read.
  start() { return (mode = vault.enabled ? 'locked' : 'plain'); },
  // Unprotected, call (and wait for) this next: the copies of the notes and the outbox kept in the larger store.
  load: () => (mode === 'plain' ? loadMirrors() : Promise.resolve()),

  async unlock(passphrase) {
    if (!(await vault.unlock(passphrase))) return false;
    cache.clear();
    for (const rec of (await db.all('kv')) || []) {
      try { const { k, json } = JSON.parse(td.decode(await vault.open(rec.data, rec.key))); cache.set(k, json); } catch {}
    }
    mode = 'open';
    return true;
  },
  // Forget the key and start again from the lock screen, so nothing decrypted stays on the page.
  lock() { vault.lock(); location.reload(); },
  whenSaved: () => tail,
  // Whether the value last set under this key is written (awaited: a value of the larger store is written later). False
  // while locked, or when the browser refused it. What is about to be let go of on the strength of a value waits on this.
  async saved(k) { await tail; return (mode === 'plain' || mode === 'open') && !unsaved.has(k); },
  unsavedOf: (k) => unsaved.get(k) || null,   // why that value was not written, if it was not

  // Turn protection on: everything stored so far is encrypted and the readable form removed.
  async protect(passphrase) {
    const values = privateKeys().map((k) => [k, localStorage.getItem(k)]);
    const records = { docs: (await db.all('docs')) || [], files: (await db.all('files')) || [] };
    await vault.create(passphrase);
    mode = 'open';
    for (const [k, json] of values) { if (k.startsWith('n:')) { localStorage.removeItem(k); continue; } const newer = mirrors.has(k) ? mirrors.get(k) : json; cache.set(k, newer); later(() => putKv(k, newer)); localStorage.removeItem(k); }
    for (const [k, json] of mirrors) if (!cache.has(k)) { cache.set(k, json); later(() => putKv(k, json)); }   // newer than the small store had, or not in it at all
    for (const k of mirrors.keys()) later(() => db.del('kv', mirrorKey(k)));
    mirrors.clear();
    for (const name of ['docs', 'files']) {
      for (const rec of records[name]) {
        if (rec.data) continue;
        await idb.put(name, rec);
        await db.del(name, rec.key);
      }
    }
    await tail;
  },
  // Turn protection off (needs it unlocked): everything is stored readable again.
  async unprotect() {
    if (mode !== 'open') return;
    await tail;
    const records = { docs: [], files: [] };
    for (const name of ['docs', 'files']) for (const key of index(name)) { const rec = await idb.get(name, key); if (rec) records[name].push(rec); }
    const values = [...cache].filter(([k]) => !k.startsWith('idx:'));
    for (const name of ['docs', 'files', 'kv']) await db.clear(name);
    vault.remove();
    mode = 'plain';
    cache.clear();
    for (const [k, json] of values) { let v; try { v = JSON.parse(json); } catch { continue; } if (LARGE.test(k)) spill(k, json); else if (MIRRORED.test(k)) setMirrored(k, v); else lsSet(k, v); }   // the details back to the larger store alone
    await tail;
    for (const name of ['docs', 'files']) for (const rec of records[name]) await db.put(name, rec);
  },
  // Remove every copy and every private value from this device. The server's data is untouched.
  async forget() {
    for (const name of ['docs', 'files', 'kv']) await db.clear(name);
    mirrors.clear();
    for (const k of privateKeys()) localStorage.removeItem(k);
    vault.remove();
    cache.clear();
    mode = 'plain';
  },
};
