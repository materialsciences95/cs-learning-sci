// The side panel: every note on the video in the tab that is open, to go to, edit or delete; every video with notes;
// and the export. Its notes are the extension's own (notes.js). The tab it asks about is the one open in this window,
// and it asks only content.js there (put in when the extension's button was pressed), never the page itself.
import { TYPES, typeOf, all, load, change, exportFile, download, fileName, atLabel } from './notes.js';

const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
let tab = null, here = null;   // the tab open, and what content.js there says of its video

async function look() {
  [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  here = null;
  if (tab?.id != null) here = await chrome.tabs.sendMessage(tab.id, { kind: 'which' }).catch(() => null);
  await draw();
}
async function draw() {
  const box = $('here');
  box.replaceChildren();
  if (!here) {
    box.append(el('p', 'sub', 'Press the extension’s button on a page with a video: its timeline appears under the video, and its notes here.'));
  } else {
    const entry = await load(here.key), title = here.video.title || here.video.url;
    box.append(el('h2', '', title));
    const notes = (entry?.notes || []).slice().sort((a, b) => a.media.t - b.media.t);
    if (!notes.length) box.append(el('p', 'sub', 'No notes on it yet: press “mark” under the video.'));
    for (const n of notes) box.append(noteRow(here.key, n));
    if (notes.length) {
      const b = el('button', '', 'export this video');
      b.onclick = () => download(exportFile([entry]), fileName(title));
      box.append(b);
    }
  }
  const list = $('all'), videos = await all();
  list.replaceChildren();
  if (!videos.length) list.append(el('p', 'sub', 'None yet.'));
  for (const v of videos) {
    const row = el('div', 'video'), name = el('button', 'link', v.source.title || v.source.url || v.key);
    name.title = v.source.url || '';
    name.onclick = () => { if (/^https:\/\//.test(v.source.url || '')) chrome.tabs.create({ url: v.source.url }); };
    row.append(name, el('small', '', `${v.notes.length} note${v.notes.length === 1 ? '' : 's'} · ${(v.updated || '').slice(0, 10)}`));
    list.append(row);
  }
  $('exportAll').disabled = !videos.length;
}
function noteRow(key, n) {
  const row = el('div', 'note'), go = el('button', 'at', atLabel(n.media)), sw = el('span', 'sw'), words = el('div', 'text', n.text || typeOf(n.type).name);
  sw.style.background = n.type ? typeOf(n.type).color : 'transparent';
  sw.title = n.type ? typeOf(n.type).name : 'no type';
  go.title = 'Play the video from here';
  go.onclick = () => chrome.tabs.sendMessage(tab.id, { kind: 'seek', t: n.media.t, play: true }).catch(() => {});
  if (!n.text) words.classList.add('sub');
  const edit = el('button', 'link', 'edit'), del = el('button', 'link', 'delete'), types = el('span', 'types');
  edit.onclick = () => {
    const box = el('textarea');
    box.value = n.text;
    box.maxLength = 10000;
    const ok = el('button', '', 'save');
    ok.onclick = async () => { await change(key, null, { set: n.id, fields: { text: box.value.trim() } }); };
    words.replaceChildren(box, ok);
    for (const t of TYPES) {
      const b = el('button', 'sw' + (n.type === t.id ? ' cur' : ''));
      b.style.background = t.color;
      b.title = t.name;
      b.onclick = () => change(key, null, { set: n.id, fields: { type: t.id } });
      types.append(b);
    }
    box.focus();
  };
  del.onclick = async () => {
    if (del.dataset.sure !== '1') { del.dataset.sure = '1'; del.textContent = 'really delete?'; return; }
    await change(key, null, { del: n.id });
  };
  const meta = el('div', 'meta');
  meta.append(types, edit, del);
  row.append(sw, go, words, meta);
  return row;
}
$('exportAll').onclick = async () => download(exportFile(await all()), fileName());
chrome.storage.onChanged.addListener((changes, area) => { if (area === 'local' && Object.keys(changes).some((k) => k.startsWith('video:'))) draw(); });
chrome.tabs.onActivated.addListener(look);
chrome.tabs.onUpdated.addListener((id, info) => { if (id === tab?.id && info.status === 'complete') look(); });
look();
