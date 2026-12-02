// What the reader does when it comes back in front, with nothing of the reader in it (2 December 2026, asked: "some
// updates are on the PWA on the computer the hub runs from but not the other devices"; REVIEW.md 254). Tested in Node
// (test/wake.mjs).
//
// The hub's own computer keeps its page open and in front, and its live line (/api/events) says every change. A phone's
// web app is put to sleep in the background and woken days later without being loaded again: the live line was cut
// meanwhile (what changed then was never said to it, and the line may stay shut), and the page's files are checked
// for a newer version only when they are loaded, so a resumed page never asked. So, on waking with the hub in reach:
//   - `reopen`: the live line is opened again when it is shut (EventSource's readyState 2) or was never opened;
//   - `catchUp`: the list and the notes are taken again when the page was away long enough to have missed something
//     (`AWAY_MS`), or the line had to be reopened;
//   - `checkPage`: the service worker is asked to look at every file of the page, at most every `CHECK_MS`, so "a newer
//     version is ready" is offered without a reload.
export const AWAY_MS = 15e3, CHECK_MS = 10 * 60e3;
export const CLOSED = 2;   // EventSource.CLOSED

// `live`: the live line's readyState, null when there is none, 'poll' when the hub is asked every minute instead.
export function onWake({ online, awayMs = 0, live = null, checkedAgo = Infinity } = {}) {
  if (!online) return { reopen: false, catchUp: false, checkPage: false };   // the probe looks for the hub meanwhile
  const reopen = live !== 'poll' && (live == null || live === CLOSED);
  return { reopen, catchUp: reopen || awayMs >= AWAY_MS, checkPage: checkedAgo >= CHECK_MS };
}

// The live line opened again after a break (its onopen after an onerror): what was said while it was down is lost
// (the server does not say it again), so the list and the notes are taken again. Not on its first opening.
export const missedWhileDown = (hadBreak) => !!hadBreak;
