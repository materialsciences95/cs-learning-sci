// Timestamps (hub/js/stamps.js) in Node: which notes are timestamps, the moments of a track in order, the one being
// played, and what is written out (lines of text, a table, labels for a sound editor). The list itself is drawn in the
// browser and checked there with the server off (test/offline.mjs, "timestamps").
//   node test/stamps.mjs
import { isStamp, nameOf, momentsOf, currentAt, asText, asCsv, asLabels, exportName, FORMATS } from '../js/stamps.js';
let n = 0, bad = 0;
const check = (ok, what) => { n++; if (!ok) { bad++; console.log('FAIL  ' + what); } };
const eq = (got, want, what) => check(got === want, `${what}\n   got:  ${JSON.stringify(got)}\n   want: ${JSON.stringify(want)}`);

const notes = [
  { id: 'c', doc: 'a.mp3', text: 'Chorus', media: { t: 83.5, stamp: true }, ts: '2026-11-14T10:02:00Z' },
  { id: 'n', doc: 'a.mp3', text: 'why does the key\nchange here?', type: 'q', media: { t: 83.5 }, ts: '2026-11-14T10:01:00Z' },
  { id: 'i', doc: 'a.mp3', text: '', media: { t: 0, stamp: true }, ts: '2026-11-14T10:00:00Z' },
  { id: 's', doc: 'a.mp3', text: 'Solo, "the long one"', media: { t: 3700, end: 3760.25, stamp: true }, ts: '2026-11-14T10:03:00Z' },
  { id: 'm', doc: 'a.mp3', text: '', media: { t: 200 }, ts: '2026-11-14T10:04:00Z' },
  { id: 'r', doc: 'a.mp3', replyTo: 'n', text: 'a reply', media: { t: 83.5 }, ts: '2026-11-14T10:05:00Z' },
  { id: 'o', doc: 'b.mp3', text: 'Other track', media: { t: 5, stamp: true }, ts: '2026-11-14T10:00:00Z' },
  { id: 'w', doc: 'a.mp3', quote: 'words', text: 'not on a moment', ts: '2026-11-14T10:00:00Z' },
];
check(isStamp(notes[0]) && !isStamp(notes[1]) && !isStamp(notes[7]) && !isStamp({ media: { stamp: true } }) && !isStamp({ media: { t: 1, stamp: 'yes' } }), 'a timestamp is a note on a moment with media.stamp true, and nothing else');
const ids = (l) => l.map((x) => x.id).join();
eq(ids(momentsOf(notes, 'a.mp3')), 'i,n,c,m,s', 'the moments of a track in order; two on one moment, the one made first; no replies, no other track, nothing without a moment');
eq(ids(momentsOf(notes, 'a.mp3', 'stamps')), 'i,c,s', 'the timestamps alone');
eq(ids(momentsOf(notes, 'a.mp3', 'notes')), 'n,m', 'the notes and marks alone');
const all = momentsOf(notes, 'a.mp3'), stamps = momentsOf(notes, 'a.mp3', 'stamps');
eq(currentAt(stamps, 10)?.id, 'i', 'the one being played: the last that has begun');
eq(currentAt(stamps, 83.5)?.id, 'c', 'at its own moment, it has begun');
eq(currentAt(momentsOf(notes, 'b.mp3'), 2), null, 'before the first: none');
eq(nameOf(notes[1]), 'why does the key change here?', 'a name on one line');
eq(nameOf({ text: 'see [the score](inbox/s.pdf) ![p](inbox/x.png)' }), 'see the score', 'a link by its words, a picture left out');
eq(nameOf({ text: 'x'.repeat(100) }, 10), 'x'.repeat(9) + '…', 'cut to length');
eq(asText(stamps), '0:00 Timestamp\n1:23 Chorus\n1:01:40–1:02:40 Solo, "the long one"\n', 'as text: a time and a name on each line, an hour written out, a stretch with its end');
eq(asText([]), '', 'nothing listed: nothing written');
eq(asCsv(all), 'time,seconds,end_seconds,label,kind\r\n0:00,0,,Timestamp,timestamp\r\n1:23,83.5,,why does the key change here?,note\r\n1:23,83.5,,Chorus,timestamp\r\n3:20,200,,Marked,mark\r\n1:01:40–1:02:40,3700,3760.25,"Solo, ""the long one""",timestamp\r\n', 'as a table: quoted where a name has a comma or quotes');
eq(asCsv([{ text: '=SUM(A1)', media: { t: 1, stamp: true } }]).split('\r\n')[1], "0:01,1,,'=SUM(A1),timestamp", 'a name that begins as a formula would is written as text');
eq(asLabels(stamps), '0.000000\t0.000000\tTimestamp\n83.500000\t83.500000\tChorus\n3700.000000\t3760.250000\tSolo, "the long one"\n', 'as labels: start, end and name with tabs between; a point ends where it starts');
eq(exportName('Lectures/Lecture 4: Graphs.m4a', 'txt'), 'Lecture 4 Graphs timestamps.txt', 'the file is named for the track, without what a file name cannot hold');
eq(exportName('', 'csv'), 'track timestamps.csv', 'and for no track at all');
check(FORMATS.length === 3 && FORMATS.every(([id, name, ext, type, write]) => id && name && ext && type && typeof write(stamps) === 'string'), 'every way out has a name, an ending, a type and a writer');
console.log(bad ? `${bad} of ${n} failed` : `ok    ${n} checks: timestamps`);
process.exit(bad ? 1 : 0);
