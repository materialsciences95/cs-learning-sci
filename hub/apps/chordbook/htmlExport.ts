// Chordbook's lib/htmlExport.ts, as the hub builds it (hub/apps/chordbook/build.mjs swaps it in).
//
// Chordbook's "HTML" export fetches its song viewer (public/song-viewer.html) and downloads the song as one page. Here
// the viewer is built into this page (the hub's page cannot fetch anything of the hub's), and in the hub the song is
// not downloaded but given to the reader, which saves it as a file of the workspace, Apps/Chordbook/Songs/<name>.html,
// never over another (a name taken gets " 2"): so it is a Song in the Studio's Songs and anywhere else the hub lists
// songs, kept on a device and read offline like any page, its player run because the hub trusts its hash
// (TRUSTED_SCRIPTS in server-cpp/src/hub.cpp; build.mjs says if this build's player has a hash the hub does not know).
// "Download a copy" then downloads it as Chordbook does. Opened by itself, the export downloads as before.
import * as own from 'chordbook-original:htmlExport';
import shell from 'chordbook-viewer-shell';
import { inHub, say, tell, flush } from './hub';

type Song = Parameters<typeof own.exportSongAsHtml>[0];

export const importSongFromHtml = own.importSongFromHtml;

const realFetch = window.fetch.bind(window);
window.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  if (/(^|\/)song-viewer\.html$/.test(url)) return Promise.resolve(new Response(shell, { headers: { 'Content-Type': 'text/html' } }));
  return realFetch(input as any, init);
}) as typeof window.fetch;

let asked = 0;
const waiting = new Map<number, (a: any) => void>();
if (inHub) window.addEventListener('message', (e) => {
  const d = e.data;
  if (e.source !== parent || !d || d.shelf !== 'answer' || !waiting.has(d.id)) return;
  waiting.get(d.id)!(d); waiting.delete(d.id);
});

export async function exportSongAsHtml(song: Song): Promise<void> {
  if (!inHub) return own.exportSongAsHtml(song);
  // Chordbook's own export makes the page and clicks a download link: the page is caught on its way, and the click held.
  let blob: Blob | null = null, name = 'song.html';
  const make = URL.createObjectURL;
  const click = HTMLAnchorElement.prototype.click;
  URL.createObjectURL = (b: Blob | MediaSource) => { if (b instanceof Blob) blob = b; return make.call(URL, b); };
  HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) { if (this.download) name = this.download; else click.call(this); };
  try { await own.exportSongAsHtml(song); } finally { URL.createObjectURL = make; HTMLAnchorElement.prototype.click = click; }
  if (!blob) throw new Error('The song page was not made.');
  const page: Blob = blob, text = await page.text();
  const download = () => {
    const url = make.call(URL, page), a = document.createElement('a');
    a.href = url; a.download = name; document.body.append(a); click.call(a); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  flush();
  say(`Saving “${song.name}” on the hub…`);
  const a = await new Promise<any>((resolve) => { const id = ++asked; waiting.set(id, resolve); tell({ shelf: 'song', name, text, id }); });
  say(a.ok ? `“${song.name}” is on the hub · ${a.path} · in the Studio’s Songs` : a.say || 'Not saved on the hub.', { label: 'Download a copy', run: download });
}
