// The notes, kept in the extension's own storage (chrome.storage.local, which no page can read): one entry per video,
// "video:<key>" -> { source, notes, updated }, `source` being what ident.js says of it ({ site, id, url, title, channel,
// duration }) and each note one of cs-learning's (server-cpp/API.md, notes): { id, ts, type, text, media: { t, end } }.
// The overlay and the side panel both change them; every change reads the entry as it is now and applies one step to it,
// so the two do not undo each other. And the export file that cs-learning imports (EXTENSION.md, "The export file").
import { atLabel } from './marks.js';

// cs-learning's own four, by the same ids (server-cpp/src/hub.cpp, default_highlights).
export const TYPES = [
  { id: 'important', name: 'Important', color: '#fbeeb0' }, { id: 'definition', name: 'Definition', color: '#cfe8c6' },
  { id: 'question', name: 'Question', color: '#cfe0f5' }, { id: 'unclear', name: 'Unclear', color: '#f6d0d6' },
];
export const typeOf = (id) => TYPES.find((t) => t.id === id) || TYPES[0];
export const MOST_TEXT = 10000, MOST_NOTES = 5000;
const slot = (key) => 'video:' + key;
export const newId = () => 'x' + Date.now().toString(36) + Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => b.toString(36).padStart(2, '0')).join('').slice(0, 8);

export async function load(key) {
  const got = await chrome.storage.local.get(slot(key));
  return got[slot(key)] || null;
}
// Every video with notes, the one changed last first.
export async function all() {
  const everything = await chrome.storage.local.get(null);
  return Object.entries(everything).filter(([k, v]) => k.startsWith('video:') && v && Array.isArray(v.notes)).map(([k, v]) => ({ key: k.slice(6), ...v }))
    .sort((a, b) => (b.updated || '').localeCompare(a.updated || ''));
}
// One change to a video's notes: { add: note } | { set: id, fields } | { del: id }. `source` refreshes what is known of
// the video (its title, its length) as it is now. A video left with no notes is forgotten.
export async function change(key, source, step) {
  const was = (await load(key)) || { source: {}, notes: [] };
  let notes = was.notes.slice();
  if (step.add) { if (notes.length >= MOST_NOTES) throw new Error(`at most ${MOST_NOTES} notes on one video`); notes.push(clean(step.add)); }
  if (step.set) notes = notes.map((n) => (n.id === step.set ? clean({ ...n, ...step.fields }) : n));
  if (step.del) notes = notes.filter((n) => n.id !== step.del);
  if (!notes.length) return chrome.storage.local.remove(slot(key));
  const keep = { source: { ...was.source, ...(source || {}) }, notes, updated: new Date().toISOString() };
  await chrome.storage.local.set({ [slot(key)]: keep });
}
// What a note may hold, as cs-learning keeps it.
function clean(n) {
  const t = Number(n.media?.t), end = Number(n.media?.end);
  if (!Number.isFinite(t) || t < 0) throw new Error('a note needs a moment of the video');
  return {
    id: String(n.id).slice(0, 40), ts: String(n.ts || new Date().toISOString()), type: TYPES.some((x) => x.id === n.type) ? n.type : '',
    text: String(n.text || '').slice(0, MOST_TEXT), media: end > t ? { t, end } : { t },
  };
}

// The export file: every video given (all, or one), its notes as they are, with the types they use.
export function exportFile(videos) {
  return {
    format: 'cs-learning-video-notes', version: 1, exported: new Date().toISOString(), types: TYPES,
    videos: videos.map((v) => ({ source: v.source, notes: v.notes.slice().sort((a, b) => a.media.t - b.media.t) })),
  };
}
export function download(file, name) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(file, null, 2) + '\n'], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
export const fileName = (one) => `video-notes-${one ? one.replace(/[^A-Za-z0-9]+/g, '-').slice(0, 40) + '-' : ''}${new Date().toISOString().slice(0, 10)}.json`;
export const label = (n, most) => {
  const s = (n.text || typeOf(n.type).name).replace(/\s+/g, ' ').trim();
  return s.length > most ? s.slice(0, most) + '…' : s;
};
export { atLabel };
