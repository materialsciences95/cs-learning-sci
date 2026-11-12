// Voice memos (12 November 2026, asked): what the recorder decides, apart from the reader so it can be tested in Node
// (`node test/memo.mjs`). app.js (openMemo) holds the microphone, the dialog and the saving; nothing of the reader is here.
//
// The format is the browser's: each records only some. Safari (iPhone, iPad, Mac) records MP4 with AAC, Chrome and Edge
// MP4 too since version 126 (older ones WebM), Firefox Ogg or WebM with Opus. The first the browser says it can make
// is taken, MP4 first because every one of those browsers can also play it back.
export const FORMATS = [
  { type: 'audio/mp4;codecs=mp4a.40.2', ext: 'm4a' },
  { type: 'audio/mp4', ext: 'm4a' },
  { type: 'audio/ogg;codecs=opus', ext: 'ogg' },
  { type: 'audio/webm;codecs=opus', ext: 'weba' },   // ".weba": a WebM of sound alone, listed by the hub as sound, not video
  { type: 'audio/webm', ext: 'weba' },
];
// `can(type)`: MediaRecorder.isTypeSupported. Null when the browser can record none of them (or has no MediaRecorder).
export function pickFormat(can) {
  for (const f of FORMATS) { try { if (can(f.type)) return f; } catch { /* a browser that throws on a type: not that one */ } }
  return null;
}
// The extension for what the recorder actually made (it may differ from what was asked: Safari answers "audio/mp4").
export function extFor(type, asked) {
  const t = (type || '').toLowerCase();
  if (t.startsWith('audio/mp4') || t.startsWith('video/mp4')) return 'm4a';
  if (t.startsWith('audio/ogg')) return 'ogg';
  if (t.startsWith('audio/webm') || t.startsWith('video/webm')) return 'weba';
  return asked?.ext || 'm4a';
}

// Speech is clear at 64 kb/s in AAC or Opus: 8 KB a second, about 29 MB an hour.
export const BITRATE = 64000;
export const MAX_MINUTES = 60;   // one memo at most an hour, however much room there is
// How long a memo may run, in seconds, and why it stops there. `room`: what the browser reports this site may still
// store (quota less usage; null when it says nothing); `upload`: the most the hub takes in one file (its maxUpload).
// A memo is kept on this device until sent, and must leave room for everything else the reader keeps: so it may use at
// most half of what is left. `bytesPerSec` is what the recorder is asked for, with a margin for the container.
export function memoLimit({ room, upload, bitrate = BITRATE, cap = MAX_MINUTES * 60 }) {
  const bytesPerSec = (bitrate / 8) * 1.1;
  const byRoom = room == null ? Infinity : Math.floor(Math.max(0, room) / 2 / bytesPerSec);
  const byUpload = upload ? Math.floor(upload / bytesPerSec) : Infinity;
  const seconds = Math.max(0, Math.min(cap, byRoom, byUpload));
  const why = seconds === cap ? 'cap' : seconds === byRoom ? 'room' : 'upload';
  return { seconds, why, bytes: Math.ceil(seconds * bytesPerSec), bytesPerSec };
}
// The size past which a recording is stopped, whatever its running time: what the limit allows, with a little over.
export const stopAtBytes = (limit) => Math.ceil(limit.bytes * 1.05) + 64 * 1024;

const two = (n) => String(n).padStart(2, '0');
// "Voice memo 2026-11-12 13.22.m4a": local time, sorted by name as by date; no characters a file system refuses.
export function memoName(date, ext, given = '') {
  const clean = given.replace(/[\\/:*?"<>|\u0000-\u001f\u007f]/g, ' ').replace(/^\.+/, '').replace(/\s+/g, ' ').trim().slice(0, 120);
  const base = clean || `Voice memo ${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())} ${two(date.getHours())}.${two(date.getMinutes())}`;
  return base.replace(/\.(m4a|ogg|weba|webm|mp4|mp3|wav)$/i, '') + '.' + ext;
}
// 75 → "1:15"; 3600 → "60:00".
export const clock = (s) => `${Math.floor(s / 60)}:${two(Math.floor(s % 60))}`;

// Why the microphone could not be had, in words, from what getUserMedia threw (or from there being none to call).
export function micRefusal(err, { secure, standalone, ios }) {
  if (!secure) return 'The browser allows the microphone only on a secure address: open the hub at https://learner-servr.local:4321 (with its certificate installed on this device), or at http://localhost:4321 on the hub’s own computer.';
  const name = err?.name || '';
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    if (ios) return standalone
      ? 'The microphone was not allowed. On an iPhone or iPad: Settings › Apps › Safari › Microphone (Ask or Allow), then try again; the hub asks again each time it is opened from the home screen if it is set to Ask.'
      : 'The microphone was not allowed. In Safari: the “aA” menu › Website Settings › Microphone › Allow (or Ask), then try again.';
    return 'The microphone was not allowed for this site. Allow it in the browser’s site settings (the icon beside the address), then try again; on a Mac the browser itself also needs it in System Settings › Privacy & Security › Microphone, and on Windows in Settings › Privacy & security › Microphone.';
  }
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'There is no microphone on this device, or none the browser can use.';
  if (name === 'NotReadableError' || name === 'AbortError') return 'The microphone is in use by another app, or the system would not give it to the browser. Close the other app (a call, a recorder) and try again.';
  return 'The microphone could not be started' + (err?.message ? ': ' + err.message : '.');
}
