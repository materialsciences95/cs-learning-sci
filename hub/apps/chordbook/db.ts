// Chordbook's lib/db.ts, as the hub builds it (hub/apps/chordbook/build.mjs swaps it in; see ./hub.ts for why).
//
// In the hub the tables are held in memory, filled from Apps/Chordbook/chordbook.json when the page opens, and every
// change is handed to the reader (hub.ts `changed`), which keeps it on this device and sends it to the hub. Only the
// part of Dexie that Chordbook uses is here: get, put, bulkPut, delete, bulkDelete, clear, toArray, update,
// where(field).equals(v) / .anyOf(list), and transaction (a throw puts the tables back as they were). Records are
// copied in and out (structuredClone), as IndexedDB does, so a record changed after it was put changes nothing here.
// Opened by itself (not framed by the hub), the page is Chordbook as it is, on its own IndexedDB.
import { db as ownDb } from 'chordbook-original:db';
import { inHub, load, bind, changed, setPref, writeFile, DEVICE_KEYS, type Tables } from './hub';

export type { CustomChord, DbAppState } from 'chordbook-original:db';

type Name = keyof Tables;
const KEYS: Record<Name, string> = { songs: 'id', leads: 'id', customChords: 'id', savedVoicings: 'id', appState: 'key' };
const held: Record<Name, Map<string, any>> = { songs: new Map(), leads: new Map(), customChords: new Map(), savedVoicings: new Map(), appState: new Map() };
let prefs: Record<string, string> = {};

const fill = (t: Tables) => {
  for (const n of Object.keys(KEYS) as Name[]) {
    held[n].clear();
    for (const r of t[n]) if (r[KEYS[n]] != null && !(n === 'appState' && DEVICE_KEYS.has(r.key))) held[n].set(String(r[KEYS[n]]), r);
  }
};
const tables = (): Tables => ({ songs: [...held.songs.values()], leads: [...held.leads.values()], customChords: [...held.customChords.values()],
  savedVoicings: [...held.savedVoicings.values()], appState: [...held.appState.values()] });
bind(() => writeFile(tables()), fill);

const ready: Promise<void> = inHub ? load().then(({ tables: t, prefs: p }) => { if (t) fill(t); prefs = p || {}; }) : Promise.resolve();

const copy = <T>(x: T): T => (x === undefined ? x : structuredClone(x));

class Table {
  constructor(readonly name: Name) {}
  private get m() { return held[this.name]; }
  private keyOf(r: any) { return String(r[KEYS[this.name]]); }
  private wrote(keys: string[]) {
    if (this.name !== 'appState') return changed();
    // This device's settings are its preferences, kept by the reader; the rest of appState goes in the file.
    let file = false;
    for (const k of keys) {
      if (DEVICE_KEYS.has(k)) { const r = this.m.get(k); this.m.delete(k); if (r) prefs[k] = String(r.value); else delete prefs[k]; setPref(k, r ? String(r.value) : null); }
      else file = true;
    }
    if (file) changed();
  }
  async get(key: string) {
    await ready;
    if (this.name === 'appState' && DEVICE_KEYS.has(key)) return key in prefs ? { key, value: prefs[key] } : undefined;
    return copy(this.m.get(String(key)));
  }
  async put(r: any) { await ready; const k = this.keyOf(r); this.m.set(k, copy(r)); this.wrote([k]); return r[KEYS[this.name]]; }
  async bulkPut(rs: any[]) { await ready; const ks = rs.map((r) => { const k = this.keyOf(r); this.m.set(k, copy(r)); return k; }); this.wrote(ks); }
  async delete(key: string) {
    await ready;
    if (this.name === 'appState' && DEVICE_KEYS.has(key)) { delete prefs[key]; setPref(key, null); return; }
    this.m.delete(String(key)); this.wrote([String(key)]);
  }
  async bulkDelete(keys: string[]) { await ready; for (const k of keys) this.m.delete(String(k)); this.wrote(keys.map(String)); }
  async clear() { await ready; const ks = [...this.m.keys()]; this.m.clear(); this.wrote(ks); }
  async toArray() { await ready; return [...this.m.values()].map(copy); }
  async update(key: string, changes: Record<string, unknown>) {
    await ready;
    const r = this.m.get(String(key));
    if (!r) return 0;
    this.m.set(String(key), { ...r, ...copy(changes) }); this.wrote([String(key)]);
    return 1;
  }
  where(field: string) {
    const all = async () => { await ready; return [...this.m.values()]; };
    return {
      equals: (v: unknown) => ({ toArray: async () => (await all()).filter((r) => r[field] === v).map(copy) }),
      anyOf: (vs: unknown[]) => ({ toArray: async () => { const s = new Set(vs); return (await all()).filter((r) => s.has(r[field])).map(copy); } }),
    };
  }
}

const hubDb = {
  songs: new Table('songs'), leads: new Table('leads'), customChords: new Table('customChords'),
  savedVoicings: new Table('savedVoicings'), appState: new Table('appState'),
  // One at a time, and all or nothing: what the tables held is put back if the work throws.
  async transaction(_mode: string, ...rest: any[]) {
    await ready;
    const work = rest.pop() as () => Promise<unknown>;
    const before = (Object.keys(held) as Name[]).map((n) => [n, new Map(held[n])] as const);
    try { return await work(); } catch (e) {
      for (const [n, m] of before) held[n] = m;
      changed();
      throw e;
    }
  },
};

export const db = (inHub ? hubDb : ownDb) as typeof ownDb;
