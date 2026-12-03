// Music, an app of its own; the inbox shows one Music card, not each song (3 December 2026, asked: "Make music its own
// App, reinforce that, and don't show every song I add to the hub in the inbox, just show a music card, to link to the
// music app and indicate its been updated, that's all. I want mostly other file types to show in inbox").
//
// So the inbox's page takes the music out of what it lists (a track of the Music Kind: a voice memo is a Recording and
// stays) and puts one card in its place, standing where the latest track came, which opens the Music app and says what
// came since the Music app was last opened on this device ("3 new songs"), else how many came lately.
//
// This file knows nothing of the page: app.js (`inboxBody`, `inboxMusicCard`, `musicSeen`) says what is music, what
// one song is and when each came, so the rule is checked in Node (test/musicapp.mjs).

// The inbox's things split: { music: the tracks, rest: everything else, in the order given }. `isMusic(d)`: whether a
// thing is a track of the Music Kind.
export function musicOut(items, isMusic) {
  const music = [], rest = [];
  for (const d of items || []) (d && isMusic(d) ? music : rest).push(d);
  return { music, rest };
}

// What the card says of the tracks. `songOf(d)`: a key for one song (two formats of a song, or the same bytes at two
// paths, are one); `when(d)`: when it came, in seconds, Infinity while it waits to be sent; `seen`: when the Music app
// was last opened on this device, in seconds (0 or none: never). → { songs, fresh (songs with a file that came after
// `seen`), t (the latest time, for where the card stands), waiting (any still to be sent) }; null when there are none.
export function musicNews(tracks, { songOf = (d) => d.path, when = (d) => d.changed || 0, seen = 0 } = {}) {
  const list = (tracks || []).filter(Boolean);
  if (!list.length) return null;
  const all = new Set(), fresh = new Set();
  let t = 0, waiting = false;
  for (const d of list) {
    const k = songOf(d) || d.path, w = when(d);
    all.add(k);
    if (w === Infinity || w === Number.MAX_VALUE) waiting = true;
    if (w > (seen || 0)) fresh.add(k);
    if (w > t) t = w;
  }
  return { songs: all.size, fresh: fresh.size, t, waiting };
}

// The card's line under "Music": what is new since the last visit, else what came lately.
export function musicSays(news) {
  if (!news) return '';
  const n = (k, one) => `${k} ${one}${k === 1 ? '' : 's'}`;
  if (news.fresh) return `${n(news.fresh, 'new song')} since you last opened Music${news.waiting ? ', some waiting to be sent' : ''}`;
  return `${n(news.songs, 'song')} added lately, all seen`;
}
