// Chordbook in the hub (24 November 2026, asked: "Chordbook should be an app, since its already so integrated").
//
// The hub serves the built page at /apps/chordbook.html and frames it as a stranger (CSP_APP in server-cpp/src/hub.cpp:
// a sandbox without allow-same-origin), so the page has no IndexedDB, no localStorage and no request of the hub's. What
// Chordbook keeps (its songs, leads, saved voicings, custom chords) is one file of the workspace,
// Apps/Chordbook/chordbook.json, which the reader reads and writes for it on messages carrying the token it put in this
// page's address (`showHubApp` in hub/app.js, the same `shelf` messages as YouTube Shelf's: load, save, pref). Its
// device settings (the theme, the song open, the fretboard's look) are preferences, kept by the reader on the device.
//
// This module is the hub's, not Chordbook's: hub/apps/chordbook/build.mjs builds klyle-11/chordbook with lib/db.ts
// swapped for ./db.ts here, which keeps the tables in memory and hands them to this bridge. Chordbook itself is not
// changed.

const token = new URLSearchParams(location.hash.slice(1)).get('t') || '';
export const inHub = window.parent !== window && new URLSearchParams(location.search).has('hub') && /^[0-9a-f]{32}$/.test(token);

// A stranger's page may not touch localStorage (it throws), and Chordbook reads it for old data it moved long ago:
// an empty one in memory stands in, so those reads find nothing instead of failing.
function memoryStorage(): Storage {
  const m = new Map<string, string>();
  return {
    get length() { return m.size; },
    key: (i: number) => [...m.keys()][i] ?? null,
    getItem: (k: string) => (m.has(k) ? m.get(k)! : null),
    setItem: (k: string, v: string) => { m.set(k, String(v)); },
    removeItem: (k: string) => { m.delete(k); },
    clear: () => m.clear(),
  } as Storage;
}
try { void window.localStorage.length; } catch {
  try { Object.defineProperty(window, 'localStorage', { value: memoryStorage(), configurable: true }); } catch { /* left as it is */ }
}

type Answer = { ok?: boolean; say?: string; text?: string | null; where?: string; reload?: string; prefs?: Record<string, string> };
let asked = 0;
const waiting = new Map<number, (a: Answer) => void>();
function ask(msg: Record<string, unknown>): Promise<Answer> {
  return new Promise((resolve) => { const id = ++asked; waiting.set(id, resolve); parent.postMessage({ ...msg, id, t: token }, '*'); });
}
export const tell = (msg: Record<string, unknown>) => parent.postMessage({ ...msg, t: token }, '*');

// One line at the foot of the page saying where Chordbook's things are and whether they are saved (the app has no
// status line of its own). Quiet, and out of the way of the app's own buttons.
let line: HTMLDivElement | null = null;
export function say(text: string, action?: { label: string; run: () => void }) {
  if (!line) {
    line = document.createElement('div');
    line.id = 'hubLine';
    line.setAttribute('role', 'status');
    line.style.cssText = 'position:fixed;left:8px;bottom:8px;z-index:2147483000;max-width:calc(100vw - 16px);padding:4px 10px;border-radius:8px;' +
      'font:12px/1.4 system-ui,sans-serif;background:var(--bg-secondary,#f4f4f4);color:var(--text-muted,#666);border:1px solid var(--border,#ddd);opacity:.9;pointer-events:auto';
    document.body.append(line);
  }
  line.replaceChildren(text);
  if (action) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = action.label;
    b.style.cssText = 'margin-left:8px;font:inherit;background:none;border:0;padding:0;color:var(--accent,#2563eb);cursor:pointer;text-decoration:underline';
    b.onclick = action.run;
    line.append(b);
  }
}

// ---- The data file ---------------------------------------------------------------------------------------------
// Laid out as Chordbook's own backup (version 3.1: songs, leads, customChords, savedVoicings, timestamp, version), so
// the file on the hub can be restored in Chordbook on a computer ("Backup → Restore from file"), plus `appState`, the
// app's own records that are not this device's settings (which migrations it has done). Dates are written as ISO
// strings and read back as dates by their field names, as the backup does.
export interface Tables { songs: any[]; leads: any[]; customChords: any[]; savedVoicings: any[]; appState: any[] }
const DATE_FIELDS = new Set(['createdAt', 'updatedAt', 'lastOpened']);
const ISO = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z$/;
function revive(x: any): any {
  if (Array.isArray(x)) return x.map(revive);
  if (!x || typeof x !== 'object') return x;
  const out: any = {};
  for (const [k, v] of Object.entries(x)) out[k] = DATE_FIELDS.has(k) && typeof v === 'string' && ISO.test(v) ? new Date(v) : revive(v);
  return out;
}
const list = (x: unknown) => (Array.isArray(x) ? x.filter((r) => r && typeof r === 'object') : []);
export function readFile(text: string): Tables {
  const f = JSON.parse(text);
  if (!f || typeof f !== 'object' || !Array.isArray(f.songs)) throw new Error('This is not a Chordbook file (it has no songs).');
  return {
    songs: revive(list(f.songs)), leads: revive(list(f.leads)), customChords: revive(list(f.customChords)),
    savedVoicings: revive(list(f.savedVoicings)), appState: list(f.appState).filter((r: any) => typeof r.key === 'string'),
  };
}
export function writeFile(t: Tables): string {
  return JSON.stringify({ songs: t.songs, leads: t.leads, customChords: t.customChords, savedVoicings: t.savedVoicings,
    appState: t.appState, timestamp: new Date().toISOString(), version: '3.1', app: 'chordbook' }, null, 1);
}

// The app's records that are this device's settings, not its library: kept as the reader's preferences for the app.
// Any other key (the migrations' marks: 'chordbook-db-migrated', 'leadFretsCapoRelative') goes in the file, so a
// migration done on one device is not done again over its result on another.
export const DEVICE_KEYS = new Set(['selectedTheme', 'currentSongId', 'activeLeadId', 'fretboardCollapsed', 'fretboardStyle', 'analysisEnabled']);

// ---- Load, save ------------------------------------------------------------------------------------------------
let snapshot: () => string = () => '';
let onReplace: (t: Tables) => void = () => {};
let dirty = false, writing = false, timer: ReturnType<typeof setTimeout> | undefined, rev = 0;
export function bind(s: () => string, replace: (t: Tables) => void) { snapshot = s; onReplace = replace; }

export async function load(): Promise<{ tables: Tables | null; prefs: Record<string, string> }> {
  if (!inHub) return { tables: null, prefs: {} };
  say('Opening from the hub…');
  const a = await ask({ shelf: 'load' });
  let tables: Tables | null = null;
  if (typeof a.text === 'string' && a.text) {
    try { tables = readFile(a.text); } catch (e) { say('The Chordbook file on the hub could not be read: ' + (e as Error).message + ' It is left as it is; nothing is saved over it.'); readOnly = true; }
  }
  if (!readOnly) say(a.where ? `${a.say || 'Ready'} · ${a.where}` : a.say || 'Ready');
  return { tables, prefs: a.prefs || {} };
}
// A file on the hub this page could not read is never written over from here.
let readOnly = false;

export function changed() {
  if (!inHub || readOnly) return;
  dirty = true; rev++;
  clearTimeout(timer);
  timer = setTimeout(save, 700);
}
async function save() {
  if (writing) { clearTimeout(timer); timer = setTimeout(save, 400); return; }
  writing = true; const r = rev;
  say('Saving to the hub…');
  try {
    const a = await ask({ shelf: 'save', text: snapshot() });
    if (a.reload) {   // changed on another device meanwhile: that one is shown, this device's is beside it on the hub
      try { onReplace(readFile(a.reload)); } catch { /* shown as it was */ }
      dirty = false;
      say(a.say || 'Changed on another device meanwhile: that one is shown now.', { label: 'Reload', run: () => location.reload() });
      return;
    }
    if (rev === r) dirty = !a.ok;
    say(a.ok ? (dirty ? 'Saving…' : 'Saved on the hub') : a.say || 'Kept on this device, to be sent');
  } finally {
    writing = false;
    if (dirty && rev !== r) { clearTimeout(timer); timer = setTimeout(save, 600); }
  }
}
// At once, before the reader may take this page away (the focus leaving it, a key handed over).
export function flush() {
  if (!inHub || !dirty || readOnly) return;
  clearTimeout(timer);
  if (!writing) { void save(); return; }
  tell({ shelf: 'save', text: snapshot() });
}
export const setPref = (key: string, value: string | null) => { if (inHub) tell({ shelf: 'pref', key, value }); };

if (inHub) {
  window.addEventListener('message', (e) => {
    const d = e.data;
    if (e.source !== parent || !d || d.shelf !== 'answer' || !waiting.has(d.id)) return;
    waiting.get(d.id)!(d); waiting.delete(d.id);
  });
  // The hub came back or went away: back, what changed here is sent, or else the hub's copy is read again and, if it
  // differs, shown (the page drawn again from it). Away, it is only said. A change waiting is never read over.
  window.addEventListener('message', async (e) => {
    const d = e.data;
    if (e.source !== parent || !d || d.shelf !== 'net') return;
    if (!d.online) { say('The hub is out of reach · kept on this device, sent when it answers'); return; }
    if (dirty) { void save(); return; }
    const a = await ask({ shelf: 'load' });
    if (dirty || typeof a.text !== 'string' || !a.text) { say(a.say || 'Back in reach of the hub'); return; }
    let same = false;
    try { same = JSON.stringify(readFile(a.text)) === JSON.stringify(readFile(snapshot())); } catch { same = true; }
    if (!same) { location.reload(); return; }
    say(a.say || 'Back in reach of the hub');
  });
  addEventListener('blur', () => flush());
  addEventListener('pagehide', () => flush());
  // The hub's keys: a key of the reader's shortcuts pressed in here is the frame's, so it is handed over (the same
  // keys YouTube Shelf and Writings hand over; app.js, `hubKey`). Everything else is Chordbook's.
  const mac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent || '');
  const typing = (t: any) => !!t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName || ''));
  const keyOf = (e: KeyboardEvent) => {
    if ((e.code === 'ArrowLeft' || e.code === 'ArrowRight') && e.altKey && e.shiftKey && !e.ctrlKey && !e.metaKey) return !typing(e.target);   // the pane in focus, ⌥⇧← and ⌥⇧→ (28 November 2026)
    if (e.ctrlKey && !e.altKey && !e.metaKey && (e.code === 'Tab' || (mac && !e.shiftKey && e.code === 'KeyW'))) return true;
    if (e.altKey && !e.ctrlKey && !e.metaKey) {
      if (mac && typing(e.target)) return false;
      return e.shiftKey ? e.code === 'KeyW' : /^(BracketLeft|BracketRight|Digit[1-4]|Digit[78]|Comma|KeyN|Backslash|KeyW)$/.test(e.code);
    }
    const m = mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
    if (!m || e.altKey) return false;
    if (e.shiftKey) return e.code === 'Space';
    return /^(KeyO|KeyW|Digit[1-4]|Digit[78]|Comma)$/.test(e.code);
  };
  addEventListener('keydown', (e) => {
    if (!keyOf(e)) return;
    e.preventDefault(); e.stopImmediatePropagation();
    flush();
    tell({ hubKey: { code: e.code, key: e.key, metaKey: e.metaKey, ctrlKey: e.ctrlKey, altKey: e.altKey, shiftKey: e.shiftKey } });
  }, true);
  // A link out (a song's links to tabs and videos) is opened by the reader, which shows its whole address first.
  document.addEventListener('click', (e) => {
    const a = (e.target as Element)?.closest?.('a[href]');
    if (!a || a.hasAttribute('download')) return;
    let u: URL; try { u = new URL(a.getAttribute('href')!, location.href); } catch { return; }
    if (!/^https?:$/.test(u.protocol)) return;
    e.preventDefault(); e.stopImmediatePropagation();
    tell({ openOutside: u.href });
  }, true);
  // window.open, which SongLinks may use, goes the same way.
  const open = window.open.bind(window);
  window.open = ((url?: string | URL, ...rest: any[]) => {
    try { const u = new URL(String(url ?? ''), location.href); if (/^https?:$/.test(u.protocol)) { tell({ openOutside: u.href }); return null; } } catch { /* below */ }
    return open(url as any, ...rest);
  }) as typeof window.open;
}
