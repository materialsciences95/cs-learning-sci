// What a video is called, from the page it plays on: { site, id, url, title, channel }, and the key its notes are kept
// under. A classic script (not a module): it is put into a page as a content script, before content.js, and the tests
// run it in Node (test/unit.mjs). It reads the page and nothing else, and what it reads is the page's to say: kept as
// text, cut short, never trusted beyond naming the video.
(function (root) {
  'use strict';
  const short = (s, n) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);
  const YT_ID = /^[A-Za-z0-9_-]{11}$/;
  // The addresses that carry nothing about which video it is: trackers, where it was shared from, the moment.
  const NOISE = /^(utm_\w+|fbclid|gclid|mc_\w+|si|feature|ref|ref_src|t|time_continue|start|ab_channel|pp|ved|ei)$/i;

  // A video an adapter knows by its site and id; null for any other address.
  function fromUrl(href) {
    let u;
    try { u = new URL(href); } catch { return null; }
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    const host = u.hostname.toLowerCase().replace(/^(www|m|music)\./, ''), parts = u.pathname.split('/').filter(Boolean);
    let id = '';
    if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
      if (parts[0] === 'watch') id = u.searchParams.get('v') || '';
      else if (['shorts', 'live', 'embed', 'v'].includes(parts[0])) id = parts[1] || '';
    } else if (host === 'youtu.be') id = parts[0] || '';
    if (YT_ID.test(id)) return { site: 'youtube', id, url: 'https://www.youtube.com/watch?v=' + id };
    let vid = '';
    if (host === 'vimeo.com' && /^\d{4,12}$/.test(parts[0] || '')) vid = parts[0];
    else if (host === 'player.vimeo.com' && parts[0] === 'video' && /^\d{4,12}$/.test(parts[1] || '')) vid = parts[1];
    if (vid) return { site: 'vimeo', id: vid, url: 'https://vimeo.com/' + vid };
    return null;
  }
  // Any other page: its own address for itself (canonical, else og:url), else where it is, without the noise.
  function canonical(href, doc) {
    const said = doc && (doc.querySelector('link[rel="canonical"]')?.href || doc.querySelector('meta[property="og:url"]')?.content);
    let u;
    try { u = new URL(said && /^https?:/i.test(said) ? said : href); } catch { return ''; }
    u.hash = '';
    for (const k of [...u.searchParams.keys()]) if (NOISE.test(k)) u.searchParams.delete(k);
    return u.href.slice(0, 2000);
  }
  // The video on this page: what an adapter knows of the address, else the page's own address. The title and channel
  // as the page gives them (a site's name taken off the end of the title).
  function fromPage(href, doc) {
    const known = fromUrl(href) || { site: 'web', id: '', url: canonical(href, doc) };
    let title = doc ? doc.querySelector('meta[property="og:title"]')?.content || doc.title : '';
    title = short(String(title || '').replace(/\s+[-–|]\s+(YouTube|Vimeo)$/i, ''), 300);
    const channel = doc ? short(doc.querySelector('#owner #channel-name a, ytd-channel-name a, [itemprop="author"] [itemprop="name"]')?.textContent
      || doc.querySelector('meta[name="author"]')?.content || doc.querySelector('link[itemprop="name"]')?.getAttribute('content'), 200) : '';
    return { ...known, title, channel };
  }
  // The key its notes are kept under: "youtube:dQw4w9WgXcQ", or "web:" and the address.
  const keyOf = (v) => (v.site === 'web' ? 'web:' + v.url : v.site + ':' + v.id);
  root.videoIdent = { fromUrl, canonical, fromPage, keyOf };
})(globalThis);
