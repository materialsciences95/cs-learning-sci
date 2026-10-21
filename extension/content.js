// In the video's page, in the extension's own JavaScript world (the page's scripts cannot see into it). Put there by
// worker.js when the extension's button or a shortcut is pressed, after ident.js. It finds the video, says to the
// timeline (overlay.html, in a frame of the extension's own) where it is playing and what it is, and goes where the
// timeline asks. That is all it does with the page: it holds no notes, puts no note's text into the page, and listens
// to none of the page's keys. What it reads from the page (times, the title) is data: checked, kept short.
(() => {
  'use strict';
  if (globalThis.__cslVideoNotes) return;   // put in again by a second press: the first one is already here
  globalThis.__cslVideoNotes = true;
  const ID = chrome.runtime.id, BASE_H = 72, MOST_H = 220;
  let video = null, frame = null, port = null, shown = false, height = BASE_H, queued = [], key = '', sentAt = 0;

  // The video: the largest one in sight that has, or is getting, a length. One that is playing wins.
  function findVideo() {
    let best = null, area = 0;
    for (const v of document.querySelectorAll('video')) {
      const r = v.getBoundingClientRect(), a = r.width * r.height * (v.paused ? 1 : 4);
      if (r.width < 160 || r.height < 90 || v.readyState === 0 && !v.src && !v.currentSrc) continue;
      if (a > area) { best = v; area = a; }
    }
    return best;
  }
  const EVENTS = ['timeupdate', 'durationchange', 'loadedmetadata', 'play', 'pause', 'seeked', 'emptied', 'ratechange'];
  function watch(v) {
    if (v === video) return;
    for (const e of EVENTS) video?.removeEventListener(e, onMedia);
    video = v;
    for (const e of EVENTS) video?.addEventListener(e, onMedia);
    observer.disconnect();
    if (video) observer.observe(video);
    onMedia();
  }
  // An advert on YouTube plays in the same element: no moment of it is the video's.
  const advert = () => !!video?.closest('.html5-video-player')?.classList.contains('ad-showing');
  function state() {
    const v = videoIdent.fromPage(location.href, document);
    const length = video && Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
    return { kind: 'state', key: videoIdent.keyOf(v), video: { ...v, duration: length }, t: video ? video.currentTime : 0, length, paused: !video || video.paused, rate: video?.playbackRate || 1, ad: advert() };
  }
  function send(msg) { if (port) port.postMessage(msg); else queued.push(msg); }
  function onMedia() {
    const s = state();
    if (s.key !== key) key = s.key;   // another video in the same element (YouTube changes videos without a new page)
    sentAt = Date.now();
    send(s);
    place();
  }

  // The frame: fixed under the video (over its foot, when there is no room below), inside the player in fullscreen.
  // A frame from the extension's own origin: the page cannot read what is in it.
  function show() {
    if (!frame) {
      frame = document.createElement('iframe');
      frame.src = chrome.runtime.getURL('overlay.html');
      frame.setAttribute('allowtransparency', 'true');
      frame.title = 'Notes on this video (cs-learning)';
      for (const [k, v] of Object.entries({ position: 'fixed', 'z-index': '2147483647', border: '0', margin: '0', padding: '0', 'color-scheme': 'normal', background: 'transparent', display: 'block', 'box-shadow': '0 2px 10px rgba(0,0,0,.25)' })) frame.style.setProperty(k, v, 'important');
    }
    shown = true;
    place();
  }
  function hide() { shown = false; frame?.remove(); frame = null; port?.disconnect(); port = null; queued = []; }
  function place() {
    if (!shown || !frame) return;
    if (!video?.isConnected) watch(findVideo());
    const host = document.fullscreenElement || document.documentElement;
    if (frame.parentNode !== host) { port = null; host.append(frame); }   // moved, the frame starts afresh and connects again
    const r = video ? video.getBoundingClientRect() : { left: 16, width: 480, bottom: 120, top: 0 };
    const width = Math.max(320, Math.min(r.width, innerWidth - 8)), left = Math.min(Math.max(4, r.left), innerWidth - width - 4);
    const room = r.bottom + height <= innerHeight - 4;
    const top = document.fullscreenElement ? r.bottom - height - 72 : room ? r.bottom + 2 : Math.max(4, r.bottom - height - 56);
    const out = r.bottom < 0 || r.top > innerHeight;
    const set = (k, v) => frame.style.setProperty(k, v, 'important');
    set('left', left + 'px'); set('top', top + 'px'); set('width', width + 'px'); set('height', height + 'px');
    set('visibility', out ? 'hidden' : 'visible');
  }
  const observer = new ResizeObserver(() => place());
  addEventListener('scroll', () => place(), { passive: true, capture: true });
  addEventListener('resize', () => place());
  document.addEventListener('fullscreenchange', () => place());
  // A page that swaps its player, or a video whose address changed while paused: looked at every second.
  setInterval(() => { if (!shown) return; if (!video?.isConnected) watch(findVideo()); else if (videoIdent.keyOf(videoIdent.fromPage(location.href, document)) !== key || Date.now() - sentAt > 2000) onMedia(); }, 1000);

  // What the timeline asks. Only the extension's own pages can reach this; each request is checked all the same.
  function onOverlay(msg) {
    if (!msg || typeof msg !== 'object') return;
    if (msg.kind === 'seek' && video && Number.isFinite(msg.t) && msg.t >= 0) {
      const d = Number.isFinite(video.duration) ? video.duration : msg.t;
      video.currentTime = Math.min(msg.t, d);
      if (msg.play) video.play().catch(() => {});
    } else if (msg.kind === 'height' && Number.isFinite(msg.px)) {
      height = Math.min(MOST_H, Math.max(BASE_H, Math.round(msg.px)));
      place();
    } else if (msg.kind === 'hide') hide();
    else if (msg.kind === 'state') onMedia();
  }
  chrome.runtime.onConnect.addListener((p) => {
    if (p.sender?.id !== ID || p.name !== 'overlay' || !frame) return;
    port = p;
    p.onMessage.addListener(onOverlay);
    p.onDisconnect.addListener(() => { if (port === p) port = null; });
    for (const m of queued.splice(0)) p.postMessage(m);
    onMedia();
  });
  // From the worker: the button, the shortcuts, the side panel asking which video this is.
  chrome.runtime.onMessage.addListener((msg, sender, reply) => {
    if (sender.id !== ID || !msg) return;   // only the extension's own pages can send here; checked all the same
    if (msg.kind === 'toggle') { if (shown) hide(); else { watch(findVideo()); show(); } reply({ found: !!video }); }
    else if (msg.kind === 'mark') { if (!shown) { watch(findVideo()); show(); } send({ kind: 'mark' }); reply({ found: !!video }); }
    else if (msg.kind === 'which') { if (!video) watch(findVideo()); reply(video ? state() : null); }
    else if (msg.kind === 'seek') { if (!video) watch(findVideo()); onOverlay(msg); reply({ found: !!video }); }
  });
})();
