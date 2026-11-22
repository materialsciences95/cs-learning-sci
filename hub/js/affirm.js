// TAATAP's affirmations (22 November 2026): the list, and its flyout and player, with nothing of the reader in it.
//
// One list shared by every app of the suite: this reader, the job app (its companion trades its workspace's list with
// the hub at each sync) and Time and Money (its desktop app, on the hub's computer). The hub keeps it
// (server-cpp/API.md, "Affirmations"; affirmations.json in its state folder). An affirmation is only added or removed,
// never edited. A removed id is kept, with the time it was removed, and wins for ever: an app or a device that had not
// heard of the removal cannot bring it back. Merging is a union of each, so it gives the same list whichever devices
// meet, in whatever order, however often (SUITE.html, "Syncing"). The rules here are the hub's (hub.cpp: affirm_id,
// affirm_text, affirm_time, merge_affirmations): a list cleaned here is one the hub keeps as it is.

export const LIMITS = { items: 2000, removed: 10000, text: 2000 };

const ID = /^[A-Za-z0-9._:-]{1,100}$/;
const TIME = /^\d{4}-\d{2}-\d{2}T[\x21-\x7e]*$/;
// No control characters but newline and tab. JavaScript counts a string in UTF-16 units, as the hub does.
const CONTROL = /[\u0000-\u0008\u000b-\u001f\u007f]/;
export const validId = (v) => typeof v === 'string' && ID.test(v);
export const validTime = (v) => typeof v === 'string' && v.length <= 40 && TIME.test(v);
export const validText = (v) => typeof v === 'string' && v.length <= LIMITS.text && !CONTROL.test(v) && /\S/.test(v);

export const emptyList = () => ({ items: [], removed: [] });

// Newest first, as every app lists them; the hub answers in this order too.
const newestFirst = (a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
const byId = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** A list as the hub keeps it, from whatever was stored or sent: what is not valid is left out. */
export function validList(v) {
  return merge(emptyList(), v && typeof v === 'object' ? v : emptyList());
}

/**
 * The union of two lists. An id removed in either is removed. The earliest time it was removed is kept. For one id with
 * different words (no app makes that), the earlier, then the smaller, wins, so the order of `a` and `b` never matters.
 */
export function merge(a, b) {
  const removed = new Map(), items = new Map();
  for (const list of [a, b]) for (const r of Array.isArray(list?.removed) ? list.removed.slice(0, LIMITS.removed) : []) {
    if (!validId(r?.id) || !validTime(r?.at)) continue;
    const had = removed.get(r.id);
    if (!had || r.at < had) removed.set(r.id, r.at);
  }
  for (const list of [a, b]) for (const i of Array.isArray(list?.items) ? list.items.slice(0, LIMITS.items) : []) {
    if (!validId(i?.id) || !validText(i?.text) || !validTime(i?.createdAt) || removed.has(i.id)) continue;
    const had = items.get(i.id), next = { id: i.id, text: i.text, createdAt: i.createdAt };
    if (!had) { if (items.size < LIMITS.items) items.set(i.id, next); }
    else if (next.createdAt < had.createdAt || (next.createdAt === had.createdAt && next.text < had.text)) items.set(i.id, next);
  }
  let gone = [...removed].map(([id, at]) => ({ id, at }));
  // Past the limit the removals longest ago are let go of, as the hub does.
  if (gone.length > LIMITS.removed) gone = gone.sort((x, y) => (x.at < y.at ? -1 : x.at > y.at ? 1 : 0)).slice(-LIMITS.removed);
  return { items: [...items.values()].sort(newestFirst), removed: gone.sort(byId) };
}

/** Whether `big` already holds everything in `small`: then nothing of `small` is still to be sent. */
export function covers(big, small) {
  const items = new Set(big.items.map((i) => i.id)), removed = new Set(big.removed.map((r) => r.id));
  return small.items.every((i) => items.has(i.id) || removed.has(i.id)) && small.removed.every((r) => removed.has(r.id));
}

const newId = () => {
  if (globalThis.crypto?.randomUUID) return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  return [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
};

/** The list with one more, made on this device; null if the words cannot be kept (empty, too long). */
export function added(list, words, now = new Date()) {
  const text = String(words ?? '').replace(/\r\n?/g, '\n').trim();
  if (!validText(text)) return null;
  return merge(list, { items: [{ id: newId(), text, createdAt: now.toISOString() }], removed: [] });
}

/** The list with one taken out, for good. */
export const without = (list, id, now = new Date()) => merge(list, { items: [], removed: [{ id, at: now.toISOString() }] });

/** The words in a new order each time they play. */
export function shuffled(items, rand = Math.random) {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

// ---- the flyout and the player ----------------------------------------------------------------------------------
// Drawn into elements the page gives; styled by the page (index.html, "TAATAP"). The page places the flyout, closes it
// on a press outside, and keeps the list.

const make = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

/**
 * The flyout's contents into `box`: a head (play, close), a field to add one, and the list, each with × to remove it.
 * `on`: { add(words) → true if kept, remove(id), play(), close() }. `said`: a line under the list (where it is kept).
 * Drawn again whenever the list changes (a sync's answer may come while one is typing): the head and the field are
 * made once and kept, so the field keeps its focus, its words and a phone's keyboard; only the list and the line
 * under it are made again.
 */
export function drawFly(box, list, on, said = '') {
  box.affOn = on;
  let parts = box.affParts;
  if (!parts || !box.contains(parts.form)) {
    const head = make('div', 'aHead'), name = make('b', '', 'Affirmations'), tools = make('div', 'aTools');
    const play = make('button', 'aPlay', '▶');
    play.type = 'button';
    play.title = 'Play them, full screen: one at a time, until pressed';
    play.setAttribute('aria-label', 'Play the affirmations, full screen');
    play.onclick = () => box.affOn.play();
    const x = make('button', 'x', '×');
    x.type = 'button';
    x.title = 'Close';
    x.setAttribute('aria-label', 'Close the affirmations');
    x.onclick = () => box.affOn.close();
    tools.append(play, x);
    head.append(name, tools);
    const form = make('form', 'aAdd'), field = make('input'), go = make('button', 'main', 'Add');
    field.type = 'text';
    field.maxLength = LIMITS.text;
    field.placeholder = 'Add an affirmation…';
    field.setAttribute('aria-label', 'New affirmation');
    field.autocomplete = 'off';
    go.type = 'submit';
    go.disabled = true;
    field.oninput = () => { go.disabled = !field.value.trim(); };
    form.onsubmit = (e) => {
      e.preventDefault();
      const words = field.value;
      if (box.affOn.add(words)) field.value = '';
      go.disabled = !field.value.trim();
      field.focus();
    };
    form.append(field, go);
    const rest = make('div', 'aRest');
    parts = box.affParts = { play, form, rest };
    box.replaceChildren(head, form, rest);
  }
  parts.play.disabled = !list.items.length;
  const shown = [];
  if (list.items.length) {
    const lines = make('ul', 'aList');
    for (const item of list.items) {
      const li = make('li'), words = make('span', '', item.text), out = make('button', 'x', '×');
      out.type = 'button';
      out.title = 'Remove it, in every app';
      out.setAttribute('aria-label', `Remove “${item.text}”`);
      out.onclick = () => box.affOn.remove(item.id);
      li.append(words, out);
      lines.append(li);
    }
    shown.push(lines);
  } else shown.push(make('p', 'aNone', 'None yet. Add one above: it is shared with the job app and Time and Money.'));
  if (said) shown.push(make('small', 'aSaid', said));
  parts.rest.replaceChildren(...shown);
}

/**
 * Full screen, one affirmation at a time in a new order: each fades in, stays `show` ms, fades out over `fade` ms, then
 * the next, round and round, until pressed (or a key). Returns a function that stops it. With reduced motion asked
 * for, each simply appears.
 */
export function play(texts, { onStop, show = 9000, fade = 1500 } = {}) {
  const order = shuffled(texts);
  const box = make('div', 'affirmPlayer'), words = make('p');
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-modal', 'true');
  box.setAttribute('aria-label', 'Affirmations, playing. Press anywhere to stop.');
  box.tabIndex = -1;
  words.setAttribute('aria-live', 'polite');
  box.append(words, make('small', '', 'press anywhere to stop'));
  document.body.append(box);
  let at = 0, timers = [], stopped = false;
  const next = () => {
    words.textContent = order[at % order.length];
    at++;
    requestAnimationFrame(() => requestAnimationFrame(() => words.classList.add('on')));
    timers = [setTimeout(() => words.classList.remove('on'), show), setTimeout(next, show + fade)];
  };
  const stop = () => {
    if (stopped) return;
    stopped = true;
    timers.forEach(clearTimeout);
    removeEventListener('keydown', key, true);
    box.remove();
    onStop?.();
  };
  const key = (e) => { e.preventDefault(); e.stopPropagation(); stop(); };
  box.onclick = stop;
  addEventListener('keydown', key, true);
  box.focus();
  next();
  return stop;
}
