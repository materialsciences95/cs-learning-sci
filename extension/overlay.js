// The strip under the video: the reader's own timeline (marks.js, copied from hub/js/), drawn in a frame of the
// extension's own origin, so the page it sits on can read neither the notes nor what is typed here. It knows the video
// only through content.js in the page (where it is playing, its length, its name) and asks it to go to a moment; the
// notes it reads and writes itself, in the extension's storage (notes.js).
import { timeline, ms, atLabel, timed } from './marks.js';
import { TYPES, typeOf, load, change, newId, label } from './notes.js';

const $ = (id) => document.getElementById(id);
// What content.js last said: { key, video, t, length, paused, rate, ad }, and when it said it.
let st = null, at = 0, entry = null, held = null, active = null, sure = false, port = null, tabId = null;
let current = TYPES[0].id;
chrome.storage.local.get('hlType').then((r) => { if (TYPES.some((t) => t.id === r.hlType)) current = r.hlType; paintTypes(); });

// Where it is playing now: what was last said, run on by the time since while it plays.
const now = () => {
  if (!st) return 0;
  const t = st.paused ? st.t : st.t + ((performance.now() - at) / 1000) * st.rate;
  return st.length ? Math.min(t, st.length) : t;
};
const notes = () => (entry?.notes || []).filter(timed);
const say = (text) => { $('said').textContent = text; if (text) setTimeout(() => { if ($('said').textContent === text) $('said').textContent = ''; }, 4000); };
const fit = () => port?.postMessage({ kind: 'height', px: document.documentElement.scrollHeight });

const tl = timeline({
  length: () => st?.length || 0,
  now,
  marks: notes,
  held: () => held,
  active: () => active,
  endable: () => held || (active && notes().find((n) => n.id === active)?.media) || null,
  colour: (n) => (n.type ? typeOf(n.type).color : ''),
  label,
  seek: (t) => port?.postMessage({ kind: 'seek', t }),
  mark: () => mark(),
  pick: (span) => { if (st?.ad) return; held = span; active = null; open(); },
  choose: (n) => { held = null; active = n.id; open(n); },
  show: (n) => { held = null; active = n.id; open(n); },
  endAt,
  markTitle: 'Mark where it is playing (Alt+Shift+M): a highlight on this moment, or a note',
});
$('strip').append(tl.root);
// Beside "mark": the side panel with every note, and a way to put the strip away.
const row = tl.root.querySelector('.tl-row'), panelB = document.createElement('button'), hideB = document.createElement('button');
panelB.type = hideB.type = 'button';
panelB.textContent = 'all notes';
panelB.title = 'Every note on this video, and the export, in the side panel';
hideB.textContent = 'hide';
hideB.title = 'Put the timeline away (the extension’s button brings it back)';
hideB.setAttribute('aria-label', 'Put the timeline away');
panelB.className = 'side';
hideB.className = 'side';
row.append(panelB, hideB);
panelB.onclick = () => chrome.sidePanel.open({ tabId }).catch(() => say('The side panel did not open: use the extension’s menu, “Open side panel”.'));
hideB.onclick = () => port?.postMessage({ kind: 'hide' });

function mark() {
  if (!st?.length) return say('The video has no length yet: start it playing.');
  if (st.ad) return say('An advert is playing: wait for the video.');
  held = { t: ms(now()) };
  active = null;
  open();
}
// "end at": the moment just marked, or the note chosen, runs on to where it is playing.
function endAt() {
  const end = ms(now());
  if (held) { if (end > held.t + 0.5) held.end = end; tl.paint(); return; }
  const n = notes().find((x) => x.id === active);
  if (n && end > n.media.t + 0.5) save({ set: n.id, fields: { media: { t: n.media.t, end } } });
}
// The editor under the strip: the types, the note's words, save, delete.
function open(n) {
  sure = false;
  $('edit').hidden = false;
  $('text').value = n ? n.text : '';
  $('del').hidden = !n;
  $('del').textContent = 'delete';
  paintTypes(n);
  tl.paint();
  fit();
  $('text').focus();
}
function close() { held = null; active = null; $('edit').hidden = true; tl.paint(); fit(); }
function paintTypes(n = notes().find((x) => x.id === active)) {
  const box = $('types');
  box.replaceChildren();
  for (const t of TYPES) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'sw' + ((n ? n.type || '' : current) === t.id ? ' cur' : '');
    b.style.background = t.color;
    b.title = t.name + (n ? '' : ': mark it so');
    b.setAttribute('aria-label', t.name);
    b.onclick = () => pickType(t.id);
    box.append(b);
  }
}
async function save(step) {
  if (!st) return;
  try { await change(st.key, st.video, step); } catch (e) { say(e.message); }
}
// A type pressed: marks the moment held with it (then the words typed go on that mark), or retypes the note chosen.
async function pickType(id) {
  current = id;
  chrome.storage.local.set({ hlType: id });
  if (active) return save({ set: active, fields: { type: id } });
  if (!held) return;
  const note = { id: newId(), ts: new Date().toISOString(), type: id, text: $('text').value.trim(), media: held };
  held = null;
  active = note.id;
  await save({ add: note });
  $('del').hidden = false;
  $('text').focus();
}
async function write() {
  const text = $('text').value.trim();
  if (active) await save({ set: active, fields: { text } });
  else if (held) await save({ add: { id: newId(), ts: new Date().toISOString(), type: current, text, media: held } });
  close();
}
$('save').onclick = write;
$('close').onclick = close;
$('text').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); write(); } if (e.key === 'Escape') close(); });
$('del').onclick = async () => {
  if (!sure) { sure = true; $('del').textContent = 'really delete?'; return; }
  const id = active;
  close();
  await save({ del: id });
};

// What content.js says. It is the extension's own script, but in a page: what it passes on is checked as data.
const text = (s, n) => (typeof s === 'string' ? s.slice(0, n) : '');
function onPage(msg) {
  if (!msg || typeof msg !== 'object') return;
  if (msg.kind === 'mark') return mark();
  if (msg.kind !== 'state' || typeof msg.key !== 'string' || msg.key.length > 2100) return;
  const num = (x) => (Number.isFinite(x) && x >= 0 && x < 1e7 ? x : 0);
  const v = msg.video || {};
  const next = { key: msg.key, t: num(msg.t), length: num(msg.length), paused: !!msg.paused, rate: Number.isFinite(msg.rate) && msg.rate > 0 && msg.rate <= 16 ? msg.rate : 1, ad: !!msg.ad,
    video: { site: text(v.site, 20), id: text(v.id, 40), url: text(v.url, 2000), title: text(v.title, 300), channel: text(v.channel, 200), duration: num(msg.length) } };
  const moved = next.key !== st?.key;
  st = next;
  at = performance.now();
  tl.root.querySelector('.tl-mark').disabled = st.ad;
  if (moved) { held = null; active = null; $('edit').hidden = true; fit(); reload(); }
  else tl.tick();
}
async function reload() { entry = st ? await load(st.key) : null; tl.paint(); }
chrome.storage.onChanged.addListener((changes, area) => { if (area === 'local' && st && changes['video:' + st.key]) reload(); });
// Run on between what content.js says, four times a second while it plays.
setInterval(() => { if (st && !st.paused && !document.hidden) tl.tick(); }, 250);

// The tab this frame is in, and the line to content.js in its page.
(async () => {
  const tab = await chrome.tabs.getCurrent();
  if (!tab) return say('Not in a tab.');
  tabId = tab.id;
  port = chrome.tabs.connect(tabId, { name: 'overlay', frameId: 0 });
  port.onMessage.addListener(onPage);
  port.onDisconnect.addListener(() => { port = null; });
  fit();
})();
