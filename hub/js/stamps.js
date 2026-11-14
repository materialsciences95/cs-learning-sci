// Timestamps on a sound or video file (14 November 2026, asked: "as well as annotating, timestamping … able to label
// timestamp points, have them be exportable, and jump-to-able"). A timestamp is a point of a file with a name of the
// user's ("Chorus", "Question 3"): one of the reader's notes (server-cpp/API.md, notes) on a moment, with
// `media.stamp: true`, its name the note's `text` (empty: it is called by its time). So it is kept, sent, searched,
// linked to, tagged and put in a collection as any note is, and a hub from before timestamps keeps it as a note on
// that moment, its name its text. What tells it from a note: it is listed and exported as a point of the track, and
// the list can show the timestamps alone.
//
// This file knows nothing of the page: the list (app.js, "timestamps") gives it the notes and takes what to show and
// what to write out, so these are checked in Node (test/stamps.mjs).

import { clock, timed } from './marks.js';

export const isStamp = (n) => timed(n) && n.media.stamp === true;

// A few words for a moment: a timestamp's name, a note's first words, the words it is on; '' for a bare mark.
export function nameOf(n, most = 80) {
  const t = String(n.text || n.quote || '').replace(/!\[[^\]]*\]\([^)]*\)/g, ' ').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\s+/g, ' ').trim();
  return t.length > most ? t.slice(0, most - 1).trimEnd() + '…' : t;
}

// The moments of one file, in the order they come in it (two on one moment: the one made first). `which`: 'stamps'
// for the timestamps alone, 'notes' for the notes and marks alone, anything else for all. Replies are not moments.
export function momentsOf(notes, path, which = 'all') {
  return notes.filter((n) => n.doc === path && timed(n) && !n.replyTo && (which === 'stamps' ? isStamp(n) : which === 'notes' ? !isStamp(n) : true))
    .sort((a, b) => a.media.t - b.media.t || String(a.ts || '').localeCompare(String(b.ts || '')));
}

// The moment being played at `now`: the last one that has begun. `list` in order. null before the first.
export function currentAt(list, now) {
  let at = null;
  for (const n of list) { if (n.media.t <= now + 0.05) at = n; else break; }
  return at;
}

const span = (n) => clock(n.media.t) + (n.media.end > n.media.t ? '–' + clock(n.media.end) : '');
const called = (n) => nameOf(n, 400) || (isStamp(n) ? 'Timestamp' : 'Marked');

// As lines of text, one a moment: "1:23 Chorus". The form a list of chapters is written in (under a video, in a
// podcast's notes), so it can be pasted where one is wanted.
export const asText = (list) => list.map((n) => `${span(n)} ${called(n)}`).join('\n') + (list.length ? '\n' : '');

// As a table (CSV): the time as it is read, in seconds, the end of a stretch, the name, and which it is.
const cell = (s) => { let t = String(s); if (/^[=+\-@\t\r]/.test(t)) t = "'" + t; return /[",\n\r]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; };   // a name that begins as a formula would is written as text
export function asCsv(list) {
  const rows = [['time', 'seconds', 'end_seconds', 'label', 'kind']];
  for (const n of list) rows.push([span(n), n.media.t, n.media.end > n.media.t ? n.media.end : '', called(n), isStamp(n) ? 'timestamp' : n.text ? 'note' : 'mark']);
  return rows.map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
}

// As a label track for a sound editor (Audacity's "Import Labels"): start, end and name, with tabs between; a point's
// end is its start.
export function asLabels(list) {
  const s = (t) => Number(t).toFixed(6);
  return list.map((n) => `${s(n.media.t)}\t${s(n.media.end > n.media.t ? n.media.end : n.media.t)}\t${called(n).replace(/[\t\r\n]+/g, ' ')}`).join('\n') + (list.length ? '\n' : '');
}

// The ways out, as the list offers them: [id, what it is called, the file's ending, its type, the writer].
export const FORMATS = [
  ['text', 'Text (1:23 Name)', 'txt', 'text/plain', asText],
  ['csv', 'Table (CSV)', 'csv', 'text/csv', asCsv],
  ['labels', 'Labels for a sound editor', 'labels.txt', 'text/plain', asLabels],
];

// A file name for what is written out, from the track's.
export function exportName(track, ext) {
  const base = String(track || '').split('/').pop().replace(/\.[A-Za-z0-9]{1,5}$/, '').replace(/[\\/:*?"<>|\x00-\x1f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'track';
  return `${base} timestamps.${ext}`;
}
