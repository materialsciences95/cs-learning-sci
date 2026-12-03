// The inbox's one Music card in place of each song (hub/js/musicapp.js), in Node. That the inbox's page draws it, and
// that opening Music marks it seen, is the page's (app.js, `inboxBody`, `inboxMusicCard`, `musicSeen`).
//   node test/musicapp.mjs
import { musicOut, musicNews, musicSays } from '../js/musicapp.js';
let n = 0, bad = 0;
const check = (ok, what) => { n++; if (!ok) { bad++; console.log('FAIL  ' + what); } };
const eq = (got, want, what) => check(JSON.stringify(got) === JSON.stringify(want), `${what}\n   got:  ${JSON.stringify(got)}\n   want: ${JSON.stringify(want)}`);
const isMusic = (d) => /\.(mp3|flac|m4a)$/i.test(d.path) && !d.path.startsWith('Voice memos/');

const items = [{ path: 'a.pdf', changed: 50 }, { path: 'Music/x.mp3', changed: 40 }, { path: 'Voice memos/m.m4a', changed: 30 }, { path: 'pic.png', changed: 20 }, { path: 'Music/y.flac', changed: 10 }];
const split = musicOut(items, isMusic);
eq(split.music.map((d) => d.path), ['Music/x.mp3', 'Music/y.flac'], 'the songs are taken out of the inbox');
eq(split.rest.map((d) => d.path), ['a.pdf', 'Voice memos/m.m4a', 'pic.png'], 'everything else stays, in order; a voice memo is no song');
eq(musicOut([], isMusic), { music: [], rest: [] }, 'nothing: nothing');

eq(musicNews(split.music, { seen: 0 }), { songs: 2, fresh: 2, t: 40, waiting: false }, 'never opened: every song is new');
eq(musicNews(split.music, { seen: 20 }), { songs: 2, fresh: 1, t: 40, waiting: false }, 'what came after the last visit is new');
eq(musicNews(split.music, { seen: 45 }), { songs: 2, fresh: 0, t: 40, waiting: false }, 'opened since: nothing new');
eq(musicNews([], {}), null, 'no songs: no card');
const two = [{ path: 'A/s.flac', changed: 40, song: 1 }, { path: 'A/s.mp3', changed: 41, song: 1 }, { path: 'A/t.mp3', changed: 5, song: 2 }];
eq(musicNews(two, { songOf: (d) => d.song, seen: 10 }), { songs: 2, fresh: 1, t: 41, waiting: false }, 'a song in two formats is one song');
eq(musicNews([{ path: 'w.mp3', changed: 3 }], { when: () => Number.MAX_VALUE, seen: 99 }).waiting, true, 'one waiting to be sent is new and waiting');

eq(musicSays({ songs: 5, fresh: 3, t: 1, waiting: false }), '3 new songs since you last opened Music', 'the card says what is new');
eq(musicSays({ songs: 5, fresh: 1, t: 1, waiting: true }), '1 new song since you last opened Music, some waiting to be sent', 'one, and waiting');
eq(musicSays({ songs: 4, fresh: 0, t: 1, waiting: false }), '4 songs added lately, all seen', 'nothing new: what came lately');
eq(musicSays(null), '', 'no card: no words');

console.log(`${n - bad} of ${n} checks passed`);
process.exit(bad ? 1 : 0);
