// Voice memos: the choices js/memo.js makes (the format, the limit, the name, what is said when the microphone is refused).
// `node test/memo.mjs` (npm run test:memo). The recording itself is checked in Chromium by test/browser.mjs ("voice memo").
import { pickFormat, extFor, memoLimit, stopAtBytes, memoName, clock, micRefusal, MAX_MINUTES } from '../js/memo.js';

let n = 0, bad = 0;
const check = (ok, what) => { n++; if (!ok) { bad++; console.log('FAIL', what); } };

const safari = (t) => t.startsWith('audio/mp4'), oldChrome = (t) => t.startsWith('audio/webm'), firefox = (t) => t.startsWith('audio/ogg') || t.startsWith('audio/webm');
check(pickFormat(safari)?.ext === 'm4a', 'Safari: MP4 (AAC), as .m4a');
check(pickFormat(oldChrome)?.ext === 'weba', 'a Chrome before MP4: WebM, as .weba (sound, not video)');
check(pickFormat(firefox)?.ext === 'ogg', 'Firefox: Ogg (Opus)');
check(pickFormat(() => false) === null && pickFormat(() => { throw new Error('x'); }) === null, 'none it can make: null, a browser that throws included');
check(extFor('audio/mp4') === 'm4a' && extFor('audio/webm;codecs=opus') === 'weba' && extFor('video/webm') === 'weba' && extFor('audio/ogg; codecs=opus') === 'ogg' && extFor('', { ext: 'ogg' }) === 'ogg', 'the extension from what was made');

const big = memoLimit({ room: 50e9, upload: 200 * 1024 * 1024 });
check(big.seconds === MAX_MINUTES * 60 && big.why === 'cap', 'plenty of room: an hour at most');
const small = memoLimit({ room: 10 * 1024 * 1024, upload: 200 * 1024 * 1024 });
check(small.why === 'room' && small.bytes <= 5 * 1024 * 1024 + 1024 && small.seconds > 500 && small.seconds < 700, `10 MB left: half of it, about ten minutes (${small.seconds} s)`);
const pi = memoLimit({ room: null, upload: 2 * 1024 * 1024 });
check(pi.why === 'upload' && pi.bytes <= 2 * 1024 * 1024 + 1024, 'the hub takes less than the room: its limit');
check(memoLimit({ room: -5, upload: 0 }).seconds === 0, 'over quota already: nothing');
check(memoLimit({ room: null, upload: 0 }).why === 'cap', 'the browser says nothing of room: an hour');
check(stopAtBytes(small) > small.bytes, 'the recorder is stopped a little past the limit, never before');

const d = new Date(2026, 10, 12, 13, 5);
check(memoName(d, 'm4a') === 'Voice memo 2026-11-12 13.05.m4a', 'a name from the time');
check(memoName(d, 'm4a', '  Lecture: week 3/notes  ') === 'Lecture week 3 notes.m4a', 'a name given, made safe');
check(memoName(d, 'ogg', 'idea.m4a') === 'idea.ogg' && memoName(d, 'm4a', '...') === 'Voice memo 2026-11-12 13.05.m4a', 'its own extension; a name of dots alone is none');
check(clock(75) === '1:15' && clock(3600) === '60:00' && clock(9.9) === '0:09', 'the clock');

const ctx = { secure: true, standalone: false, ios: false };
check(/secure address/.test(micRefusal(null, { ...ctx, secure: false })), 'not a secure address: said, with where to open the hub');
check(/Website Settings/.test(micRefusal({ name: 'NotAllowedError' }, { ...ctx, ios: true })) && /Settings › Apps › Safari/.test(micRefusal({ name: 'NotAllowedError' }, { ...ctx, ios: true, standalone: true })), 'refused on an iPhone: where to allow it, in Safari or from the home screen');
check(/System Settings/.test(micRefusal({ name: 'NotAllowedError' }, ctx)), 'refused elsewhere: the site settings, and the system’s');
check(/no microphone/.test(micRefusal({ name: 'NotFoundError' }, ctx)) && /another app/.test(micRefusal({ name: 'NotReadableError' }, ctx)), 'none there, or in use');

console.log(`${n - bad} of ${n} checks passed`);
process.exit(bad ? 1 : 0);
