# The Gauntlet XII — The Grid Card Viewer: a Build Gauntlet

## Twelve stages, one sitting each, plain HTML and JavaScript with no framework: parse anything into cards, give each one identity, page, file, filter, view, play, and then make it hold up in memory, persistence and security

A build from your own project, grid-express: each stage maps to a part of it, so you can compare your version with the real one afterwards. It is the front-end twin of the hub ([Volume VIII](vol-VIII.html)): the same problems (identity by content, cards that cost only what is seen, data that survives, a local server only your page may use) in a smaller app you can rebuild end to end. Stages 2, 5 and 10 are data design: do them beside [Volume X](vol-X.html).

## Fences for this volume

- **Your own exports and links.** Media you saved or own; nothing scraped from accounts that are not yours.
- **The server listens on 127.0.0.1 only**, from stage 11 on, and refuses private and reserved addresses in anything it relays.

> **Don't start a stage until the previous one's check passes.**

## How to run this volume

Every stage lists its goal, the must-haves, the gotcha that bites, and a done-when check you prove in the browser. To reverse engineer a stage, read its functions in this order: the data they take, what they return, and who calls them. Then delete the stage in a copy and rebuild it from the done-when check.

**Boss round:** add a card-level action that edits a link (the page link, say) and have it show up everywhere at once: the card, every list's snapshot, the queue, the lightbox, and a rebuild from the original sources. If you can do that without the card losing its list membership, you have the model right.

# Stages 1–4: data in, cards out

## M128 — Parse anything into entries · Stage 1 · HTML, JavaScript · (M)

> **Story.** As the builder of a grid viewer, I want to turn pasted text, JSON or bookmark HTML into `{ mediaUrl, pageUrl, fullUrl?, meta? }` entries, so that the next stage stands on it.
>
> **Acceptance criteria.**
> - The same 5 links pasted as text, JSON and HTML give the same 5 entries.

### Ground Floor — Text in, structure out

*Read this before the Briefing.*

**Look up:** `JSON.parse` and its errors, `DOMParser` for HTML, a global regex with `matchAll`.

**Do:** paste one Instagram export line, one JSON record and one bookmark `<a>` into the console and pull the https links out of each by hand.

### Briefing

**Goal:** turn pasted text, JSON or bookmark HTML into `{ mediaUrl, pageUrl, fullUrl?, meta? }` entries.

**Must-haves:** detect the format (a leading `[` or `{` means JSON, `<a href` means HTML, anything else is text); pull https links with a regex; pair a media link with the page link beside it.

### The trap

1. A JSON record uses many key names (`mediaUrl`, `src`, `postUrl`, `linkUrl`). Map them in one table, not scattered `if`s.

### The feature

Build the stage in your own copy, then compare with grid-express: `parseSource`, `parseJsonEntries`, `pairLinks` in `grid.html`.

### Decision map

1. Detect the format by its first character · try each parser in turn.
2. Key-name aliases in one table · `if` chains.

### Research targets

- **DOMParser vs regex for HTML — 25 min.**
  **Done when:** you can say when a regex over HTML is fine (pulling hrefs) and when it isn't.

### Measure ritual

**Numbers:** entries per format for the same 5 links (all 5), and time to parse a 10,000-line export.

### The slow walk

1. Detect the format (a leading `[` or `{` means JSON, `<a href` means HTML, anything else is text).
2. Pull https links with a regex.
3. Pair a media link with the page link beside it.
4. Prove it in the browser.
   **Check:** the same 5 links pasted as text, JSON and HTML give the same 5 entries.

### Prove it — the three rooms

- **Interview:** "How do you accept data in several formats without the code becoming a tangle?"
- **Design review:** the gotcha above, explained to someone who just hit it.
- **Meetup:** "the same 5 links pasted as text, JSON and HTML give the same 5 entries."

---

## M129 — Identity and dedupe · Stage 2 · HTML, JavaScript · (M)

> **Story.** As the builder of a grid viewer, I want to one card per picture or video, however its link is signed or sized, so that the next stage stands on it.
>
> **Acceptance criteria.**
> - Pasting the same export twice adds 0 cards and refreshes the links.

### Ground Floor — What makes two links the same

*Read this before the Briefing.*

**Look up:** URL anatomy (`new URL`), query parameters, CDN signatures and expiry.

**Do:** take two links to the same picture from two exports and list every part that differs.

### Briefing

**Goal:** one card per picture or video, however its link is signed or sized.

**Must-haves:** an `urlKey(url)` that strips signatures, expiry and size parameters per host (Instagram uses the asset id, twimg the path plus format); a `Map(key → item)` for merging; a newer link replaces an older one.

### The trap

1. CDN links expire. Never use the raw URL as the id, or lists lose their cards on re-import.

### The feature

Build the stage in your own copy, then compare with grid-express: `urlKey`, `entryKey`, `dedupeEntries` in `assets/grid-core.js`.

### Decision map

1. Key from the asset id · the path · a hash of the bytes (the hub's choice for files: [VIII-M86](VIII-M86.html)).
2. On a duplicate: keep the old · replace with the newer link.

### Research targets

- **Signed URLs (CloudFront, Instagram CDN) — 25 min.**
  **Done when:** you can say which parameters expire and which identify the asset.

### Measure ritual

**Numbers:** cards added by importing the same export twice (0).

### The slow walk

1. An `urlKey(url)` that strips signatures, expiry and size parameters per host (Instagram uses the asset id, twimg the path plus format).
2. A `Map(key → item)` for merging.
3. A newer link replaces an older one.
4. Prove it in the browser.
   **Check:** pasting the same export twice adds 0 cards and refreshes the links.

### Prove it — the three rooms

- **Interview:** "How do you deduplicate records whose identifiers change?"
- **Design review:** the gotcha above, explained to someone who just hit it.
- **Meetup:** "pasting the same export twice adds 0 cards and refreshes the links."

---

## M130 — Render a card · Stage 3 · HTML, JavaScript · (M)

> **Story.** As the builder of a grid viewer, I want to `createCard(item)` builds media, link lines (tag · shortened link · copy icon) and controls, so that the next stage stands on it.
>
> **Acceptance criteria.**
> - A 300-character URL truncates and its icons stay visible at 390 px width.

### Ground Floor — A component is a function

*Read this before the Briefing.*

**Look up:** `document.createElement`, `textContent`, flex and grid, `min-width: 0`, `text-overflow`.

**Do:** build one card in the console with three nested elements.

### Briefing

**Goal:** `createCard(item)` builds media, link lines (tag · shortened link · copy icon) and controls.

**Must-haves:** `<img>` or `<video>` chosen by extension (fall back to video when an image fails); `text-overflow: ellipsis` with `min-width: 0` on every flex or grid child that holds a link.

### The trap

1. A long link pushes the icons off the card unless its column can shrink (`minmax(0, 1fr)`).

### The feature

Build the stage in your own copy, then compare with grid-express: `createCard`, `createUrlLine`, `shortenUrl`.

### Decision map

1. Template strings with escaping · `createElement` (the hub's `el()`: [VIII-M84](VIII-M84.html)).
2. Image or video decided by extension · by trying.

### Research targets

- **Why flex children don't shrink (min-width: auto) — 25 min.**
  **Done when:** you can explain the 300-character link that pushes icons off.

### Measure ritual

**Numbers:** the card's width at 390 px with a 300-character link (no overflow).

### The slow walk

1. `<img>` or `<video>` chosen by extension (fall back to video when an image fails).
2. `text-overflow: ellipsis` with `min-width: 0` on every flex or grid child that holds a link.
3. Prove it in the browser.
   **Check:** a 300-character URL truncates and its icons stay visible at 390 px width.

### Prove it — the three rooms

- **Interview:** "How do you build reusable UI pieces without a framework?"
- **Design review:** the gotcha above, explained to someone who just hit it.
- **Meetup:** "a 300-character URL truncates and its icons stay visible at 390 px width."

---

## M131 — Pagination · Stage 4 · HTML, JavaScript · (M)

> **Story.** As the builder of a grid viewer, I want to show N cards per page with « ‹ 1 2 3 › » controls, so that the next stage stands on it.
>
> **Acceptance criteria.**
> - 500 items at 50 per page show 10 pages, and filtering down to 3 shows page 1 of 1.

### Ground Floor — One pipeline

*Read this before the Briefing.*

**Look up:** `filter`, `sort`, `slice`, a page count with `Math.ceil`, clamping.

**Do:** write `items → filter → sort → slice` as one function with four lines.

### Briefing

**Goal:** show N cards per page with « ‹ 1 2 3 › » controls.

**Must-haves:** one pipeline (`items → filter → sort → slice(page)`) that every control re-runs; `currentPage` resets to 1 when the filter or tab changes; clamp to the last page.

### The trap

1. Don't rebuild every card on each render. Reuse DOM nodes by id (stage 9).

### The feature

Build the stage in your own copy, then compare with grid-express: `getDisplayItems`, `pageSize`, `renderGallery`.

### Decision map

1. Pages · infinite scroll.
2. Reset to page 1 on any change · keep the page.

### Research targets

- **Pagination UX patterns — 25 min.**
  **Done when:** you can say when infinite scroll hurts (finding your place again).

### Measure ritual

**Numbers:** pages for 500 items at 50 per page (10), and at 3 matching (1 of 1).

### The slow walk

1. One pipeline (`items → filter → sort → slice(page)`) that every control re-runs.
2. `currentPage` resets to 1 when the filter or tab changes.
3. Clamp to the last page.
4. Prove it in the browser.
   **Check:** 500 items at 50 per page show 10 pages, and filtering down to 3 shows page 1 of 1.

### Prove it — the three rooms

- **Interview:** "How do you keep a list's controls from disagreeing with each other?"
- **Design review:** the gotcha above, explained to someone who just hit it.
- **Meetup:** "500 items at 50 per page show 10 pages, and filtering down to 3 shows page 1 of 1."

---

# Stages 5–8: organize and view

## M132 — Lists and Favorites · Stage 5 · HTML, JavaScript · (M)

> **Story.** As the builder of a grid viewer, I want to save cards into named lists, shown as tabs (All, Favorites, then yours), so that the next stage stands on it.
>
> **Acceptance criteria.**
> - Add a card, clear the grid, reload, and the list still shows it.

### Ground Floor — Saving a selection

*Read this before the Briefing.*

**Look up:** object identity vs value, a snapshot, `addedAt` ordering.

**Do:** sketch the list record on paper with two entries.

### Briefing

**Goal:** save cards into named lists, shown as tabs (All, Favorites, then yours).

**Must-haves:** `list = { id, name, entries: [{ key, snapshot }], addedAt }`; the key is the stage 2 identity; the snapshot is a copy of the item so the list still works after the grid is cleared; tabs sorted by `addedAt`, and a list's cards newest first.

### The trap

1. When a link changes (a refresh or an edit), update every list's snapshot and key too, or the card "leaves" its list.

### The feature

Build the stage in your own copy, then compare with grid-express: `savedLists`, `listItemKey`, `listItemSnapshot`, `getListItems`.

### Decision map

1. Reference only (key) · reference plus snapshot.
2. Tabs by creation · by name.

### Research targets

- **Denormalization: when a copy is right — 25 min.**
  **Done when:** you can say why the snapshot is a deliberate copy ([X-M100](X-M100.html)).

### Measure ritual

**Numbers:** cards still shown in a list after clearing the grid and reloading (all).

### The slow walk

1. `list = { id, name, entries: [{ key, snapshot }], addedAt }`.
2. The key is the stage 2 identity.
3. The snapshot is a copy of the item so the list still works after the grid is cleared.
4. Tabs sorted by `addedAt`, and a list's cards newest first.
5. Prove it in the browser.
   **Check:** add a card, clear the grid, reload, and the list still shows it.

### Prove it — the three rooms

- **Interview:** "When would you store a copy of data instead of a reference?"
- **Design review:** the gotcha above, explained to someone who just hit it.
- **Meetup:** "add a card, clear the grid, reload, and the list still shows it."

---

## M133 — Filter and sort · Stage 6 · HTML, JavaScript · (M)

> **Story.** As the builder of a grid viewer, I want to a search box where spaces mean AND and commas mean OR, plus sort by added, name, site or type, and reverse, so that the next stage stands on it.
>
> **Acceptance criteria.**
> - `cat hat, dog` returns (cat AND hat) OR dog, and `@bob` doesn't match `@superbob`.

### Ground Floor — Search as a tiny language

*Read this before the Briefing.*

**Look up:** AND/OR precedence, `toLowerCase`, `decodeURIComponent`, a stable sort, debounce.

**Do:** write the parse of `cat hat, dog` into `[['cat','hat'],['dog']]` by hand.

### Briefing

**Goal:** a search box where spaces mean AND and commas mean OR, plus sort by added, name, site or type, and reverse.

**Must-haves:** match against a haystack of the card's links, lowercased and URL-decoded; special terms such as `@user` match a field exactly; a stable sort so ties keep the order they were added in.

### The trap

1. Debounce typing (about 150 ms) and keep shuffle order stable while filtering.

### The feature

Build the stage in your own copy, then compare with grid-express: `matchesFilter`, `sortItems`, `getOrderedItems`.

### Decision map

1. Spaces AND, commas OR · a query language with brackets.
2. Exact field terms (`@user`) · substring everywhere.

### Research targets

- **Array.prototype.sort stability — 25 min.**
  **Done when:** you can say since when JS sort is stable and why it matters for ties.

### Measure ritual

**Numbers:** filter time over 10,000 cards per keystroke (under 16 ms) and with debounce.

### The slow walk

1. Match against a haystack of the card's links, lowercased and URL-decoded.
2. Special terms such as `@user` match a field exactly.
3. A stable sort so ties keep the order they were added in.
4. Prove it in the browser.
   **Check:** `cat hat, dog` returns (cat AND hat) OR dog, and `@bob` doesn't match `@superbob`.

### Prove it — the three rooms

- **Interview:** "How would you design search for a list that a non-technical user can use?"
- **Design review:** the gotcha above, explained to someone who just hit it.
- **Meetup:** "`cat hat, dog` returns (cat AND hat) OR dog, and `@bob` doesn't match `@superbob`."

---

## M134 — Lightbox · Stage 7 · HTML, JavaScript · (M)

> **Story.** As the builder of a grid viewer, I want to an overlay viewer with ← →, Esc, a counter (`3 / 12`) and fit or full-size modes, so that the next stage stands on it.
>
> **Acceptance criteria.**
> - A 1200×3000 image fits whole, and Z switches to full size and back.

### Ground Floor — An overlay viewer

*Read this before the Briefing.*

**Look up:** `position: fixed`, flex centering, `max-width/max-height: 100%`, keyboard events, preloading with `new Image()`.

**Do:** open any image at its natural size in a fixed overlay with Esc to close.

### Briefing

**Goal:** an overlay viewer with ← →, Esc, a counter (`3 / 12`) and fit or full-size modes.

**Must-haves:** it steps through the same ordered list the grid shows; fit uses `max-width` and `max-height: 100%` inside a flex box of definite height; full size uses natural size with drag to pan; preload the neighbours.

### The trap

1. In a CSS grid cell, `max-height: 100%` resolves against the auto row, so tall images overflow and get clipped. Use flex.

### The feature

Build the stage in your own copy, then compare with grid-express: `openLightbox`, `renderLightboxItem`, `toggleLightboxFullSize`.

### Decision map

1. Fit inside a flex box · a grid cell (and its auto-row trap).
2. Preload neighbours · load on demand.

### Research targets

- **CSS percentage heights and definite sizes — 25 min.**
  **Done when:** you can explain why max-height: 100% fails in an auto grid row.

### Measure ritual

**Numbers:** time from ← to the next image shown, with and without preloading.

### The slow walk

1. It steps through the same ordered list the grid shows.
2. Fit uses `max-width` and `max-height: 100%` inside a flex box of definite height.
3. Full size uses natural size with drag to pan.
4. Preload the neighbours.
5. Prove it in the browser.
   **Check:** a 1200×3000 image fits whole, and Z switches to full size and back.

### Prove it — the three rooms

- **Interview:** "What breaks when you build a modal image viewer, and how do you fix it?"
- **Design review:** the gotcha above, explained to someone who just hit it.
- **Meetup:** "a 1200×3000 image fits whole, and Z switches to full size and back."

---

## M135 — Queue and players · Stage 8 · HTML, JavaScript · (L)

> **Story.** As the builder of a grid viewer, I want to queue cards and play them in picture-in-picture or draggable overlays, so that the next stage stands on it.
>
> **Acceptance criteria.**
> - 3 queued videos play in 1 PiP plus 2 overlays, and Stop closes all of them.

### Ground Floor — Playing media

*Read this before the Briefing.*

**Look up:** `<video>`, Picture-in-Picture API, `muted`, autoplay rules, draggable overlays.

**Do:** put one video in PiP from the console (`video.requestPictureInPicture()`).

### Briefing

**Goal:** queue cards and play them in picture-in-picture or draggable overlays.

**Must-haves:** queue entries keyed by media URL and saved; one player per entry; "audio one at a time" mutes every other video when one is unmuted.

### The trap

1. Only one PiP window exists. Any additional player has to be an overlay.

### The feature

Build the stage in your own copy, then compare with grid-express: `queue`, `renderQueue`, `toggleQueued`.

### Decision map

1. One PiP + overlays · overlays only.
2. Queue by media URL · by stage-2 key.

### Research targets

- **Browser autoplay policies — 25 min.**
  **Done when:** you can say when a video may start with sound.

### Measure ritual

**Numbers:** players open for 3 queued videos (1 PiP + 2 overlays), and all closed by Stop.

### The slow walk

1. Queue entries keyed by media URL and saved.
2. One player per entry.
3. "audio one at a time" mutes every other video when one is unmuted.
4. Prove it in the browser.
   **Check:** 3 queued videos play in 1 PiP plus 2 overlays, and Stop closes all of them.

### Prove it — the three rooms

- **Interview:** "How do you manage several media players without them fighting?"
- **Design review:** the gotcha above, explained to someone who just hit it.
- **Meetup:** "3 queued videos play in 1 PiP plus 2 overlays, and Stop closes all of them."

---

# Stages 9–12: make it hold up

## M136 — Memory: thousands of cards on a phone · Stage 9 · HTML, JavaScript · (L)

> **Story.** As the builder of a grid viewer, I want to a long grid that doesn't crash the tab, so that the next stage stands on it.
>
> **Acceptance criteria.**
> - Scrolling 1,000 cards on a phone keeps memory flat, and paging back doesn't flicker.

### Ground Floor — Memory in the browser

*Read this before the Briefing.*

**Look up:** `loading="lazy"`, `IntersectionObserver`, a Map as an LRU cache, how a video's buffer is freed.

**Do:** take a heap snapshot with 200 cards and with 1,000.

### Briefing

**Goal:** a long grid that doesn't crash the tab.

**Must-haves:** images use `loading="lazy"`; videos keep their link in `data-src` and an `IntersectionObserver` loads them near the screen and pauses them off it; a `cardCache` Map (id → { card, signature }) reuses card DOM, rebuilds only when the signature (its links joined) changes, and evicts the least recently shown first.

### The trap

1. To really free a video, `removeAttribute('src')` and then call `load()`. Pausing alone keeps the buffer.

### The feature

Build the stage in your own copy, then compare with grid-express: `cardCache`, `cardSignature`, `discardCard`, `releaseVideo`, `videoObserver`.

### Decision map

1. Reuse DOM by signature · rebuild on every render.
2. Evict least recently shown · oldest.

### Research targets

- **Freeing media memory (src removal and load()) — 25 min.**
  **Done when:** you can say why pause() alone keeps the buffer.

### Measure ritual

**Numbers:** heap after scrolling 1,000 cards on a phone viewport (flat), and frames dropped paging back.

### The slow walk

1. Images use `loading="lazy"`.
2. Videos keep their link in `data-src` and an `IntersectionObserver` loads them near the screen and pauses them off it.
3. A `cardCache` Map (id → { card, signature }) reuses card DOM, rebuilds only when the signature (its links joined) changes, and evicts the least recently shown first.
4. Prove it in the browser.
   **Check:** scrolling 1,000 cards on a phone keeps memory flat, and paging back doesn't flicker.

### Prove it — the three rooms

- **Interview:** "A page with thousands of images crashes on phones. What do you do?"
- **Design review:** the gotcha above, explained to someone who just hit it.
- **Meetup:** "scrolling 1,000 cards on a phone keeps memory flat, and paging back doesn't flicker."

---

## M137 — Persistence · Stage 10 · HTML, JavaScript · (L)

> **Story.** As the builder of a grid viewer, I want to everything survives a reload, so that the next stage stands on it.
>
> **Acceptance criteria.**
> - Clear site data, reload, and lists come back from the server.

### Ground Floor — Data that survives

*Read this before the Briefing.*

**Look up:** IndexedDB stores and Blobs, `URL.createObjectURL`/`revokeObjectURL`, `localStorage` limits, a `savedAt` timestamp.

**Do:** store one Blob in IndexedDB and get an object URL for it after a reload.

### Briefing

**Goal:** everything survives a reload.

**Must-haves:** IndexedDB for sources, the grid and uploaded Blobs (`URL.createObjectURL` again on load); localStorage for small preferences; a server copy of lists and settings with a `savedAt` timestamp, where the newer copy wins; saves debounced until things are quiet.

### The trap

1. Sanitize everything you read back. Keep only http(s) links, or a tampered file puts `javascript:` behind a link.

### The feature

Build the stage in your own copy, then compare with grid-express: `saveUploadedState`, `libraryStore`, `saveCdnMatch`, `sanitizeItem`.

### Decision map

1. Newer `savedAt` wins · merge per list (the hub's way: [X-M106](X-M106.html)).
2. Sanitize on read · on write · both.

### Research targets

- **IndexedDB and Blobs on Safari — 25 min.**
  **Done when:** you can say when a stored Blob can't be read back (the hub's WebKit case: [VIII-M88](VIII-M88.html)).

### Measure ritual

**Numbers:** lists back after clearing site data (all), and `javascript:` links accepted from a tampered file (0).

### The slow walk

1. IndexedDB for sources, the grid and uploaded Blobs (`URL.createObjectURL` again on load).
2. LocalStorage for small preferences.
3. A server copy of lists and settings with a `savedAt` timestamp, where the newer copy wins.
4. Saves debounced until things are quiet.
5. Prove it in the browser.
   **Check:** clear site data, reload, and lists come back from the server.

### Prove it — the three rooms

- **Interview:** "How do you keep client data safe across reloads, devices and tampering?"
- **Design review:** the gotcha above, explained to someone who just hit it.
- **Meetup:** "clear site data, reload, and lists come back from the server."

---

## M138 — Local server: relay and yt-dlp · Stage 11 · HTML, JavaScript, Node · (L)

> **Story.** As the builder of a grid viewer, I want to express on 127.0.0.1 that serves the page, relays media and runs `yt-dlp -g` for fresh links, so that the next stage stands on it.
>
> **Acceptance criteria.**
> - A signed CDN video seeks through the relay, and `/resolve` on `http://192.168.1.1` is refused.

### Ground Floor — A local server

*Read this before the Briefing.*

**Look up:** Express routes, streaming a response, the `Range` header, child processes with timeouts, browser connection limits per origin.

**Do:** run `curl -r 0-99` against any static server.

### Briefing

**Goal:** Express on 127.0.0.1 that serves the page, relays media and runs `yt-dlp -g` for fresh links.

**Must-haves:** the relay forwards `Range` for seeking and sends the page as Referer; extra media ports, because a browser opens at most 6 connections per origin; a cap on yt-dlp runs (2 at once, 45 s timeout).

### The trap

1. A relay is a proxy to anywhere. Resolve the hostname and refuse private, loopback and reserved addresses (stage 12).

### The feature

Build the stage in your own copy, then compare with grid-express: `server.js` (`/media`, `/resolve`, `/save`, `/settings`).

### Decision map

1. Relay through the server · fetch from the page.
2. Cap concurrent yt-dlp runs · queue all.

### Research targets

- **SSRF and why a relay is dangerous — 25 min.**
  **Done when:** you can list the address ranges a relay must refuse.

### Measure ritual

**Numbers:** a signed CDN video seeking through the relay; `/resolve` on a private address refused.

### The slow walk

1. The relay forwards `Range` for seeking and sends the page as Referer.
2. Extra media ports, because a browser opens at most 6 connections per origin.
3. A cap on yt-dlp runs (2 at once, 45 s timeout).
4. Prove it in the browser.
   **Check:** a signed CDN video seeks through the relay, and `/resolve` on `http://192.168.1.1` is refused.

### Prove it — the three rooms

- **Interview:** "What's the risk in a server that fetches URLs for a client?"
- **Design review:** the gotcha above, explained to someone who just hit it.
- **Meetup:** "a signed CDN video seeks through the relay, and `/resolve` on `http://192.168.1.1` is refused."

---

## M139 — Security pass · Stage 12 · HTML, JavaScript, Node · (M)

> **Story.** As the builder of a grid viewer, I want to only your page, on your machine, can use the server, so that the next stage stands on it.
>
> **Acceptance criteria.**
> - A test suite fires each attack and gets 403 or 400.

### Ground Floor — Only my page, on my machine

*Read this before the Briefing.*

**Look up:** the Host header and DNS rebinding, `Sec-Fetch-Site`, Origin checks, `nosniff`, CSP `sandbox` and `frame-ancestors`, scrypt and AES-GCM.

**Do:** read the hub's `server-cpp/API.md`, "Security", and compare.

### Briefing

**Goal:** only your page, on your machine, can use the server.

**Must-haves:** a Host header check (it blocks DNS rebinding); refuse `Sec-Fetch-Site: cross-site`; require the same Origin on PUT and POST; relay only video, audio and image types, sending anything else as `octet-stream` with `nosniff` and a `sandbox` CSP; `frame-ancestors 'none'`; a password-protected library encrypted with scrypt and AES-GCM, with tries rate-limited.

### The trap

1. Check the IP that the name resolves to, not how the URL is written (`[::ffff:127.0.0.1]`, decimal IPs).

### The feature

Build the stage in your own copy, then compare with grid-express: `localOnly` and `publicAddress` in `server.js`; `test/security.test.js`.

### Decision map

1. Check the resolved IP · the URL as written.
2. Library encrypted at rest · a password on the page only.

### Research targets

- **DNS rebinding attacks on localhost servers — 25 min.**
  **Done when:** you can explain why a Host check stops them.

### Measure ritual

**Numbers:** attacks in the test suite answered 403 or 400 (all).

### The slow walk

1. A Host header check (it blocks DNS rebinding).
2. Refuse `Sec-Fetch-Site: cross-site`.
3. Require the same Origin on PUT and POST.
4. Relay only video, audio and image types, sending anything else as `octet-stream` with `nosniff` and a `sandbox` CSP.
5. `frame-ancestors 'none'`.
6. A password-protected library encrypted with scrypt and AES-GCM, with tries rate-limited.
7. Prove it in the browser.
   **Check:** a test suite fires each attack and gets 403 or 400.

### Prove it — the three rooms

- **Interview:** "How do you secure a local web server that only your own page should use?"
- **Design review:** the gotcha above, explained to someone who just hit it.
- **Meetup:** "a test suite fires each attack and gets 403 or 400."

---
