// The player's page opened by itself (2 December 2026, asked: "Playing a song should always automatically open the
// song playback/queue page in a new tab", then: "any new songs picked after that, switching to next song, etc
// shouldnt auto open it, when it opens it can just open in the background, not switch to the page").
//
// So: the first time music starts in a visit, the player's page (a sound file's own page: the player and the queue)
// is added as a tab beside the others in the pane being read, and not gone to: what is read stays in front. Only
// once a visit, and not at all when a tab already shows a player anywhere (it is there; never a second). Nothing
// after that opens it: another song, next, previous, the end of a track, play after pause.
//
// This file knows nothing of the page: app.js (`playerTabOnce`, from the player's "play") gives it the panes and
// does what it says, so the rule is checked in Node (test/playertab.mjs).

// What to do, or null for nothing. `panes`: the reader's [{ tabs, active }]; `active`: the pane being read; `done`:
// whether it has opened once this visit already. { pane, front }: add `path` as a tab of that pane, last; `front`
// only when the pane is empty (nothing to keep in front, so the player is shown there).
export function playerTabPlan({ panes, active = 0, path, done = false, isAudio }) {
  if (done || !path || !isAudio(path)) return null;
  const list = Array.isArray(panes) ? panes : [];
  if (list.some((p) => (p?.tabs || []).some((t) => isAudio(t)))) return null;
  const pane = list[active] ? active : 0;
  const p = list[pane];
  return { pane, front: !p || !p.active };
}

// The tabs of the pane with the player's added last, behind what is being read. A copy: the pane given is not changed.
export function withPlayerTab(pane, path) {
  const tabs = [...(pane?.tabs || [])];
  if (!tabs.includes(path)) tabs.push(path);
  return { ...pane, tabs, active: pane?.active || path };
}
