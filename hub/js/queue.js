// The queue as a history (2 December 2026, asked: "Queued tracks that are listened should go above in history, so its
// a list with the currently playing in the middle, and user can go back and start from an earlier place in the
// history and the queue will replay, but dont keep tracks in the queue the way they do now").
//
// One list of paths, each once, read around what is playing (`now`): what is before it is the history (played), what
// is after it is what is queued (up next). A track that begins playing goes in right after the one that was playing,
// so the one before slides up into the history; one pressed further down the queue is lifted to there, so what was
// queued before it is not lost; one pressed in the history is gone back to, and everything after it plays again, in
// order. When nothing is queued after what is playing, the player goes on through the library (every track, in
// order, from the one after it), each track joining the list as it begins. With repeat "all" and a queue the user made
// (something queued, a folder played, a shuffle), the end of the queue goes round to the top of the list, the history
// first (2 December 2026, asked: "if repeat … the queue loops to the top at the end"); with repeat off, or with only
// tracks played from the library in the list, the library goes on. The history is kept to HISTORY_MAX tracks.
//
// This file knows nothing of the page: app.js (the queue's section) keeps the list and asks these what to do, so the
// rules are checked in Node (test/queue.mjs).

export const HISTORY_MAX = 50;

// Before what is playing, and after it. `now` not in the list: no history, all of it queued.
export const historyOf = (list, now) => { const i = now ? list.indexOf(now) : -1; return i < 0 ? [] : list.slice(0, i); };
export const upcomingOf = (list, now) => list.slice((now ? list.indexOf(now) : -1) + 1);

// The history cut to `keep` tracks before what is playing.
export function trim(list, now, keep = HISTORY_MAX) {
  const i = now ? list.indexOf(now) : -1;
  return i > keep ? list.slice(i - keep) : list;
}

// The list once `path` begins playing in place of `now`: right after it, so `now` slides up into the history (a
// track that was in the history, or further down the queue, leaves its place). `back`: gone back to, by a press on
// the history or by "previous": a track in the history is returned to, and what follows it plays again; one not in
// the history goes in before what was playing, which is then the next to play again.
export function begin(list, now, path, { back = false, keep = HISTORY_MAX } = {}) {
  if (!path || path === now) return list;
  let out = [...list];
  const at = out.indexOf(path), here = now ? out.indexOf(now) : -1;
  if (back && at >= 0 && here >= 0 && at < here) return trim(out, path, keep);
  if (at >= 0) out.splice(at, 1);
  if (now && !out.includes(now)) out = [now, ...out];   // what was playing was not in the list (nothing queued, or cleared): it is the history now
  const pos = now ? out.indexOf(now) : -1;
  out.splice(back ? Math.max(0, pos) : pos + 1, 0, path);
  return trim(out, path, keep);
}

// What plays after `now` (dir 1) or before it (dir -1): the list's next or the history's last. At the end of the
// queue, with `loop` (a queue the user made) and repeat "all": the top of the list. Otherwise, with nothing there,
// the library's (`all`, every track in order); at the library's end its start, or null with repeat "off".
// `ok(path)`: whether it can be played (on this device, or the server reachable).
export function stepOf(list, now, all, dir, repeat = 'all', ok = () => true, { loop = false } = {}) {
  const l = list.filter((p) => p === now || ok(p)), a = all.filter((p) => p === now || ok(p));
  const i = now ? l.indexOf(now) : -1;
  if (dir > 0 && l[i + 1]) return l[i + 1];
  if (dir < 0 && i > 0) return l[i - 1];
  if (dir > 0 && loop && repeat === 'all' && l.length > 1 && i === l.length - 1) return l[0];   // the queue round to its top
  if (!a.length) return null;
  const at = now ? a.indexOf(now) : -1;
  if (at < 0) return dir > 0 ? a[0] : a[a.length - 1];
  const to = at + dir;
  if (to >= 0 && to < a.length) return a[to];
  if (repeat === 'off') return null;
  const p = a[(to + a.length) % a.length];
  return p === now ? null : p;
}

// Paths put at the end of what is queued (each once: one in the history leaves it; one queued already stays where it is).
// What is playing (or ready, paused) added when it is not in the list goes in at its place: first, the rest after it.
export function addLast(list, now, paths) {
  let out = now && paths.includes(now) && !list.includes(now) ? [now, ...list] : list;
  const up = upcomingOf(out, now), add = paths.filter((p, i) => p && p !== now && !up.includes(p) && paths.indexOf(p) === i);
  if (!add.length) return out;
  return [...out.filter((p) => !add.includes(p)), ...add];
}

// Straight after what is playing (one in the history or further down leaves its place).
export function addNext(list, now, paths) {
  const add = paths.filter((p, i) => p && p !== now && paths.indexOf(p) === i);
  if (!add.length) return list;
  let out = list.filter((p) => !add.includes(p));
  if (now && !out.includes(now)) out = [now, ...out];
  out.splice((now ? out.indexOf(now) : -1) + 1, 0, ...add);
  return out;
}

// Move a queued track: one place (-1, 1), or 'top' (next to play) or 'bottom', never above what is playing.
export function move(list, now, path, to) {
  const at = list.indexOf(path);
  if (at < 0 || path === now) return list;
  const out = list.filter((p) => p !== path), lo = (now ? out.indexOf(now) : -1) + 1;
  const put = to === 'top' ? lo : to === 'bottom' ? out.length : Math.min(out.length, Math.max(lo, at + to));
  out.splice(put, 0, path);
  return out;
}

// What is queued in a random order (`mix` shuffles an array in place), the history and what is playing where they are.
// Nothing queued: every track of the library (`all`) but what is playing, which leave the history if they were in it.
export function shuffled(list, now, all, mix) {
  const up = upcomingOf(list, now), pool = mix((up.length ? up : all).filter((p) => p !== now));
  const past = historyOf(list, now).filter((p) => !pool.includes(p));
  return [...past, ...(now ? [now] : []), ...pool];
}

// Shuffle off: what is queued in `order` (the order it had before the shuffle), what was added since after it.
export function unshuffled(list, now, order) {
  const up = upcomingOf(list, now), back = order.length ? [...order.filter((p) => up.includes(p)), ...up.filter((p) => !order.includes(p))] : [];
  const past = historyOf(list, now), keepNow = now && list.includes(now) && (past.length || back.length);
  return [...past, ...(keepNow ? [now] : []), ...back];
}

// A track that says it has ended well before its length (2 December 2026, asked: "some tracks cutting short and
// skipping to the next randomly"). WebKit can end a file early when its loading stalls (the server out of reach for
// a moment, the phone's Wi-Fi asleep) or its length was guessed wrong; then the next track began. Now the player goes
// on from where it stopped, twice at most for a track, and not again at the same place (that is where it really
// ends: a length guessed long). `t`, `duration`: where it stopped and its length, in seconds; `tried`: [places gone
// on from already, for this track]. CUT_SHORT: how far from its end counts as early.
export const CUT_SHORT = 2;
export function cutShort(t, duration, tried = []) {
  if (!Number.isFinite(t) || !Number.isFinite(duration) || duration <= 0) return false;
  if (duration - t <= CUT_SHORT) return false;
  if (tried.length >= 2 || tried.some((x) => Math.abs(x - t) < 1)) return false;
  return true;
}
