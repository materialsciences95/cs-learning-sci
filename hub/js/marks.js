// The timeline of a sound or video file with the notes on it: a pin for each moment, a band for each stretch, in the
// colour of its highlight type, and the note being passed named beside it as it plays. Pressing the timeline goes
// there; pressing a pin goes there and chooses that note; "mark" is on where it is playing; dragging along the timeline
// is on that stretch, as selecting words is in a document; "end at" makes the moment the note box is on (or the mark
// chosen) run on to where it is playing. Pins nearer than a pin's width are drawn as one, with a count. The mark chosen,
// or the moment or stretch held for the next note, has a grip at each end: dragging one moves that end anywhere along
// the timeline, without playing to it (a moment's end grip sits just after it: dragging it out makes a stretch, and
// dragging a stretch's end back onto its start makes it a moment again). A press on a grip without dragging goes there.
//
// Shared by the reader (hub/app.js) and the browser extension (extension/overlay.js), which carries a copy of this file
// (an extension may run only what it was packed with: see EXTENSION.md). So it knows nothing of either: it is given
// the notes, the file's length and where it is playing, and is told what to do when something is pressed. A note is
// one of the reader's (server-cpp/API.md, notes): `media: { t, end }`, seconds from the start; `type`; `text`; `id`.

// m:ss, or h:mm:ss from an hour on.
export const clock = (t) => {
  if (!Number.isFinite(t) || t < 0) return '0:00';
  const s = Math.floor(t), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, ss = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
};
export const ms = (t) => Math.round(t * 1000) / 1000;
export const atLabel = (m) => clock(m.t) + (m.end > m.t ? '–' + clock(m.end) : '');
export const timed = (n) => !!n && !!n.media && Number.isFinite(n.media.t);
const pct = (f) => (Math.min(1, Math.max(0, f)) * 100).toFixed(3) + '%';

// Which notes are drawn as one pin: each group starts at a note, and takes those after it that fall nearer than `gap`
// pixels to it, on a timeline `width` pixels wide. `marks` in the order of their moments.
export function pinGroups(marks, length, width, gap = 14) {
  const groups = [];
  for (const n of marks) {
    const x = (Math.min(n.media.t, length) / length) * width, last = groups[groups.length - 1];
    if (last && x - last.x < gap) last.list.push(n); else groups.push({ x, list: [n] });
  }
  return groups;
}
// The note being passed at `now`: of those whose stretch holds it (a moment counts for the five seconds after it),
// the one that began last. `marks` in the order of their moments.
export const passing = (marks, now) => marks.filter((n) => n.media.t <= now && now < (n.media.end > n.media.t ? n.media.end : n.media.t + 5)).pop() || null;

// One timeline. `o` holds what it is drawn from, read each time it is drawn:
//   length()          the file's length in seconds; 0 while it is not known
//   now()             where it is playing
//   marks()           the notes on the file (those without a moment are left out)
//   held()            the moment or stretch the next note is to be on ({ t, end }), or null
//   active()          the id of the note chosen, or null
//   endable()         the moment "end at" would stretch from ({ t }), or null
//   colour(n)         a CSS colour for the note, '' for the accent
//   label(n, most)    a few words for the note, at most `most` characters
// and what to do:
//   seek(t)           go to that moment
//   mark(rect)        mark where it is playing (`rect`: where "mark" is, for anything shown beside it)
//   pick(span, rect)  a stretch was dragged over: { t, end }, and where the drag ended
//   choose(n, rect)   a pin was pressed (it has been gone to already)
//   show(n)           the note being passed was pressed
//   endAt()           "end at" was pressed
//   retime(n, span)   optional: a grip of the chosen note was dragged, it is to be on { t, end } now (no `end`: a
//                     moment). Without it, the chosen note has no grips.
//   rehold(span)      optional: the same for the moment or stretch held. Without it, that has no grips.
//   adjustable(n)     optional: whether the chosen note's grips are shown (all timed notes by default)
// `o.doc` is the document to make it in (the page's own by default); `o.markTitle` the title on "mark".
// Returns { root, paint, tick, mark, destroy }: `paint` draws the pins again (after the notes change), `tick` what moves
// as it plays (call it on timeupdate), `mark` is a press on "mark", `destroy` lets it go. `root.dur` is the length it
// was last drawn for.
export function timeline(o) {
  const doc = o.doc || document;
  const el = (tag, cls, text) => { const e = doc.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const root = el('div', 'tl'), bar = el('div', 'tl-bar'), row = el('div', 'tl-row'), pick = el('div', 'tl-pick'), done = el('div', 'tl-done');
  const startG = el('span', 'tl-grip start'), endG = el('span', 'tl-grip end');
  const markB = el('button', 'tl-mark', 'mark 0:00'), endB = el('button', 'tl-end'), said = el('span', 'tl-now');
  root.dur = -1;
  bar.setAttribute('aria-label', 'Timeline, with the notes on it: press to go there, drag to mark a stretch');
  pick.hidden = endB.hidden = true;
  markB.type = endB.type = 'button';
  markB.title = o.markTitle || 'Mark where it is playing: a highlight on this moment, or a note';
  markB.onclick = () => o.mark(markB.getBoundingClientRect());
  endB.onclick = () => o.endAt();
  bar.append(done, pick, startG, endG);
  row.append(markB, endB, said);
  root.append(bar, row);
  const length = () => { const d = o.length(); return Number.isFinite(d) && d > 0 ? d : 0; };
  let marks = [], shownId = '-';

  // A press goes there; a drag marks the stretch dragged over.
  let from = null;
  const timeAt = (x) => { const r = bar.getBoundingClientRect(); return Math.min(length(), Math.max(0, ((x - r.left) / r.width) * length())); };
  const dragged = (e) => Math.abs(e.clientX - from.x) >= 5;
  bar.onpointerdown = (e) => {
    if (e.button || e.target.closest('.tl-pin, .tl-grip') || !length()) return;
    e.preventDefault();
    from = { x: e.clientX, t: timeAt(e.clientX) };
    bar.setPointerCapture(e.pointerId);
  };
  bar.onpointermove = (e) => {
    if (!from) return;
    const d = length(), t = timeAt(e.clientX);
    pick.hidden = !dragged(e) || !d;
    pick.classList.remove('moment');
    if (!pick.hidden) Object.assign(pick.style, { left: pct(Math.min(from.t, t) / d), width: pct(Math.abs(t - from.t) / d) });
  };
  bar.onpointerup = (e) => {
    if (!from) return;
    const moved = dragged(e), was = from, t = timeAt(e.clientX);
    from = null;
    if (!moved) { paint(); return void o.seek(t); }
    const r = bar.getBoundingClientRect();
    o.pick({ t: ms(Math.min(was.t, t)), end: ms(Math.max(was.t, t)) }, { left: e.clientX, width: 0, top: r.top, bottom: r.bottom });
  };
  bar.onpointercancel = () => { from = null; paint(); };

  function paint() {
    const d = length();
    root.dur = d;
    marks = o.marks().filter(timed).map((n) => (moving?.id && n.id === moving.id ? { ...n, media: { ...n.media, t: moving.t, end: moving.end } } : n)).sort((a, b) => a.media.t - b.media.t);
    shownId = '-';   // the note being passed is written again on the tick below
    for (const x of bar.querySelectorAll('.tl-pin, .tl-band')) x.remove();
    const held = moving && !moving.id ? moving : o.held();
    pick.hidden = !held || !d;
    if (!pick.hidden) {
      pick.classList.toggle('moment', !(held.end > held.t));
      Object.assign(pick.style, { left: pct(held.t / d), width: held.end > held.t ? pct((held.end - held.t) / d) : '' });
    }
    if (d) {
      for (const n of marks) {
        if (!(n.media.end > n.media.t)) continue;
        const band = el('span', 'tl-band');
        Object.assign(band.style, { left: pct(n.media.t / d), width: pct((Math.min(n.media.end, d) - n.media.t) / d) });
        if (o.colour(n)) band.style.setProperty('--c', o.colour(n));
        bar.append(band);
      }
      const active = o.active();
      for (const { list } of pinGroups(marks, d, bar.clientWidth || 1)) {
        const first = list[0], many = list.length > 1;
        const pin = el('button', 'tl-pin' + (list.some((n) => n.id === active) ? ' on' : '') + (list.some((n) => n.text) ? ' said' : ''), many ? String(list.length) : '');
        pin.type = 'button';
        pin.style.left = pct(first.media.t / d);
        if (o.colour(first)) pin.style.setProperty('--c', o.colour(first));
        pin.title = list.slice(0, 12).map((n) => atLabel(n.media) + ' · ' + o.label(n, 80)).join('\n') + (list.length > 12 ? `\n… and ${list.length - 12} more` : '');
        pin.setAttribute('aria-label', (many ? `${list.length} notes from ` : 'Note at ') + clock(first.media.t));
        pin.onclick = () => { o.seek(first.media.t); o.choose(first, pin.getBoundingClientRect()); };
        bar.append(pin);
      }
    }
    placeGrips(d, held);
    tick();
  }

  // The grips on the chosen note, or on what is held. `moving` is the span while one is dragged: { id (none for what
  // is held), t, end, which: 'start' | 'end', x, moved }. The grips stay on the page while the rest is drawn again, so
  // the one under the finger keeps it.
  const MIN = 0.5;   // a stretch is at least this long; an end dragged nearer its start makes a moment
  let moving = null;
  const chosen = () => {
    if (!o.retime) return null;
    const id = o.active(), n = id ? marks.find((x) => x.id === id) : null;
    return n && (!o.adjustable || o.adjustable(n)) ? n : null;
  };
  // What the grips are on: { id, t, end } (end missing on a moment), or null.
  const gripped = (held) => {
    if (moving) return moving;
    const n = chosen();
    if (n) return { id: n.id, t: n.media.t, end: n.media.end > n.media.t ? n.media.end : undefined };
    return held && o.rehold ? { t: held.t, end: held.end > held.t ? held.end : undefined } : null;
  };
  function placeGrips(d, held) {
    const g = d ? gripped(held) : null;
    startG.hidden = endG.hidden = !g;
    if (!g) return;
    const stretch = g.end > g.t;
    startG.style.left = pct(g.t / d);
    endG.style.left = stretch ? pct(Math.min(g.end, d) / d) : `calc(${pct(g.t / d)} + 16px)`;
    endG.classList.toggle('out', !stretch);   // a moment's: a tab after it, to pull out into a stretch
    const n = g.id ? marks.find((x) => x.id === g.id) : null;
    const c = n && o.colour(n);
    for (const x of [startG, endG]) { if (c) x.style.setProperty('--c', c); else x.style.removeProperty('--c'); }
    startG.dataset.t = clock(g.t);
    endG.dataset.t = clock(stretch ? g.end : g.t);
    startG.title = `${stretch ? 'Start' : 'This moment'}, ${clock(g.t)}: drag to move it, press to go there`;
    endG.title = stretch ? `End, ${clock(g.end)}: drag to move it (onto the start, it is a moment again), press to go there` : 'Drag to make this moment a stretch';
    startG.setAttribute('aria-label', (stretch ? 'Start of the stretch, ' : 'The moment, ') + clock(g.t));
    endG.setAttribute('aria-label', stretch ? 'End of the stretch, ' + clock(g.end) : 'Make the moment a stretch');
    startG.setAttribute('aria-valuenow', String(Math.round(g.t)));
    endG.setAttribute('aria-valuenow', String(Math.round(stretch ? g.end : g.t)));
    for (const x of [startG, endG]) { x.setAttribute('aria-valuemin', '0'); x.setAttribute('aria-valuemax', String(Math.round(d))); x.setAttribute('aria-valuetext', x.dataset.t); }
  }
  // Where a drag of one end puts the span: the start stays from 0 to just before the end (a moment moves freely), the
  // end from the start to the file's end, and an end within MIN of the start is no end.
  function moved(g, which, t) {
    const d = length();
    t = Math.min(d, Math.max(0, t));
    if (which === 'start') return g.end > g.t ? { ...g, t: Math.min(t, g.end - MIN) } : { ...g, t };
    return { ...g, end: t - g.t >= MIN ? t : undefined };
  }
  function commit(g) {
    const span = { t: ms(g.t), ...(g.end > g.t ? { end: ms(g.end) } : {}) };
    // The note itself, not the copy drawn while dragging.
    if (g.id) { const n = o.marks().find((x) => x.id === g.id); if (n) o.retime(n, span); } else o.rehold?.(span);
  }
  for (const [grip, which] of [[startG, 'start'], [endG, 'end']]) {
    grip.setAttribute('role', 'slider');
    grip.tabIndex = 0;
    grip.hidden = true;
    grip.onpointerdown = (e) => {
      const g = gripped(o.held());
      if (e.button || !g || !length()) return;
      e.preventDefault();
      e.stopPropagation();
      moving = { ...g, which, x: e.clientX, moved: false };
      grip.setPointerCapture(e.pointerId);
      grip.classList.add('dragging');
    };
    grip.onpointermove = (e) => {
      if (!moving || moving.which !== which) return;
      if (!moving.moved && Math.abs(e.clientX - moving.x) < 4) return;
      const { x, moved: _, ...g } = moving;
      moving = { ...moved(g, which, timeAt(e.clientX)), which, x, moved: true };
      paint();
    };
    const up = (e, cancel) => {
      if (!moving || moving.which !== which) return;
      const g = moving;
      moving = null;
      startG.classList.remove('dragging');
      endG.classList.remove('dragging');
      if (cancel) return void paint();
      if (!g.moved) { paint(); return void o.seek(which === 'end' && g.end > g.t ? g.end : g.t); }
      const { which: _w, x: _x, moved: _m, ...span } = g;
      commit(span);
      paint();
    };
    grip.onpointerup = (e) => up(e);
    grip.onpointercancel = (e) => up(e, true);
    grip.onclick = (e) => e.stopPropagation();
    // Arrow keys move the end by a second (with Shift, by ten).
    grip.onkeydown = (e) => {
      const step = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[e.key];
      const g = gripped(o.held());
      if (!step || !g || !length()) return;
      e.preventDefault();
      e.stopPropagation();
      const by = step * (e.shiftKey ? 10 : 1), at = which === 'end' ? (g.end > g.t ? g.end : g.t) : g.t;
      commit(moved(g, which, at + by));
    };
  }
  // What changes as it plays: the part played, the time on "mark", "end at", the note being passed.
  function tick() {
    const d = length();
    if (d !== root.dur) return paint();   // its length is known now, or it is another file
    const now = o.now() || 0;
    done.style.width = d ? pct(now / d) : '0%';
    markB.textContent = 'mark ' + clock(now);
    const start = o.endable();
    endB.hidden = !start || !(now > start.t + 0.5);
    if (!endB.hidden) { endB.textContent = 'end at ' + clock(now); endB.title = `Make it a stretch, from ${clock(start.t)} to ${clock(now)}`; }
    const on = d ? passing(marks, now) : null;
    if (shownId === (on?.id || '')) return;
    shownId = on?.id || '';
    said.replaceChildren();
    if (!on) return;
    const b = el('button', '', atLabel(on.media) + ' · ' + o.label(on, 160));
    b.type = 'button';
    b.title = 'Show this note';
    b.onclick = () => o.show(on);
    said.append(b);
  }
  // Drawn again when its width changes (two pins that would touch become one), once a frame at most.
  let waiting = false;
  const sized = typeof ResizeObserver === 'function' ? new ResizeObserver(() => {
    if (waiting) return;
    waiting = true;
    requestAnimationFrame(() => { waiting = false; paint(); });
  }) : null;
  sized?.observe(bar);
  return { root, paint, tick, mark: () => o.mark(markB.getBoundingClientRect()), destroy: () => sized?.disconnect() };
}
