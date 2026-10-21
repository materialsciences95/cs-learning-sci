# Notes on videos where they play: a plan for a browser extension

21 October 2026. Steps 0 and 1 are built, and the server's part of step 2 (see "Steps"); how to load and use it is in [`extension/README.md`](extension/README.md). Decisions still open are at the end.

## Why

Timed notes in the reader need the video on the hub (`TODO.md`, "Notes on a moment of a video or sound file"). The videos this is most wanted for are long lectures and courses on YouTube and similar sites: hours long, gigabytes each. Downloading them to annotate them is the wrong way round. A browser extension can put the same timeline on the video where it already plays, keep the notes in the browser, and hand them to cs-learning as a file. If the video is in cs-learning too (downloaded later, or already), the notes land on it there. If it is not, nothing has to be downloaded.

## What it does, as you use it

- On a page with a video (YouTube, Vimeo, a course site, any page with an HTML5 `<video>`), press the extension's button (or its shortcut). A strip appears under the player: the same timeline as in the reader, with pins for moments, bands for stretches, in the colours of your highlight types.
- **mark** (or the shortcut, `Alt+Shift+M` by default) marks where it is playing; the swatches come up, and **note** writes a note on it. Dragging along the strip marks a stretch; **end at** stretches the mark just made to where it is playing. Pressing a pin goes there. As it plays, the note being passed is shown beside the strip. These all work as they do in the reader today.
- A side panel lists every note on this video, oldest moment first, with the time to press, the text to edit, and delete. It also lists the other videos you have notes on, so you can go back to them.
- **Export** writes one file of your video notes (all of them, or this video's). In cs-learning, **import video notes…** reads it: notes on a video that is in the workspace go onto that file, at their times; the rest are listed, and handled as you decide (open question 2).
- Nothing is sent anywhere. The extension makes no network requests of its own.

## How it is built

**Parts** (Manifest V3, the current form of Chrome, Edge and Firefox extensions):

| Part | Runs in | Does |
|---|---|---|
| `content.js` | the video's page, in the extension's own isolated JavaScript world | finds the video, reads its time and length, seeks it, notices when the page goes to another video. Puts one frame on the page for the strip. Never puts note text into the page |
| `overlay.html` | that frame, from the extension's own origin (`chrome-extension://…`) | the strip: pins, bands, mark, drag, end at, the note being passed, the swatches, the note box |
| `panel.html` | the browser's side panel (Firefox: its sidebar) | the list of notes, editing, the other videos, export and import, settings |
| `worker.js` | the extension's background service worker | storage, export, the keyboard shortcut, the messages between the other parts |

The page's own scripts cannot read inside the frame or the side panel: they come from another origin. So the site sees an empty frame of a given size and nothing of what is written.

**Finding the video.** The largest `<video>` on the page that is in view and has a length, inside frames too where the site plays it in one (Vimeo embeds). Site adapters add what the generic rule cannot know:

- **YouTube**: the video's id from the address (`watch?v=`, `youtu.be/`, `/shorts/`, `/live/`, `/embed/`); YouTube changes videos without loading a new page, so the adapter follows the address and the player's own navigation event; adverts play in the same `<video>`, so marking is paused while the player shows one (it marks itself `ad-showing`), and times are never taken from an advert. YouTube's own `M` mutes, which is why the extension's shortcut is not `M`.
- **Vimeo**: the id from the address or the embed.
- **Any other site**: the page's canonical address (`<link rel="canonical">`, else `og:url`, else the address without its tracking parameters) is the video's name. A page with two videos is rare: the one playing is taken.

Players that do not use a page element (SoundCloud's player plays sound without one in the page) are not covered by the generic rule. SoundCloud would need an adapter that reads the time from its own progress bar; left for later.

**What a video is called.** `{ site, id, url, title, channel, duration }`: `site` and `id` where an adapter knows them (`youtube`, `dQw4w9WgXcQ`), else the canonical address. Title, channel and length are read from the page and kept as text only, cut to a few hundred characters: they help match a video in cs-learning later, and nothing is decided by them alone.

**Fullscreen.** When the player goes fullscreen only its own part of the page shows, so the strip's frame is moved into it, and back out after.

**The same timeline code in both.** The strip is the reader's (`marksRail`, `paintRails`, `tickRails` in `hub/app.js`). Step 0 below takes it out into a module of its own, `hub/js/marks.js`, with no tie to the rest of the reader: it is given the notes, the length, and functions to seek and to report a mark, and draws into an element it is given. The reader then loads it from `/js/marks.js` (the server serves `hub/js/` already), and the extension carries a copy: an extension may only run code it was packed with. `node extension/build.mjs` (and a `:win` script beside it, per `CLAUDE.md`) copies the module and the extension's own files into `extension/build/` (ignored by git), which is what the browser loads.

**Storage.** `chrome.storage.local`, which only the extension can read: one entry per video, with its notes. Not the browser's sync storage (that would send them to the browser maker's servers) unless asked for. Optionally a passphrase, as the reader has for its own copies (`hub/vault.js`: PBKDF2 to unwrap a random key, AES-256-GCM): the notes are then unreadable without it, and the extension asks for it once a session.

## The export file, and import into cs-learning

One JSON file, `video-notes-<date>.json`:

```json
{ "format": "cs-learning-video-notes", "version": 1, "exported": "2026-10-21T18:02:11Z",
  "types": [{ "id": "t1", "name": "Important", "color": "#fbeeb0" }],
  "videos": [{
    "source": { "site": "youtube", "id": "dQw4w9WgXcQ", "url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
                "title": "Lecture 3: Hash tables", "channel": "MIT OpenCourseWare", "duration": 4711.2 },
    "notes": [{ "id": "x1k3f9a2b7c8", "ts": "2026-10-21T17:40:03Z", "type": "t1",
                "text": "Why is this O(1) on average?", "media": { "t": 754.2, "end": 790 } }]
  }] }
```

The notes are the notes the reader already keeps (`server-cpp/API.md`, notes, `media`), so import is mostly placing them. **Import video notes…** (in the settings, and in a video's own bar in the reader) reads the file in the page and, for each video, looks for it in the workspace, in this order:

1. A video or sound file whose name carries the id in brackets, `Lecture 3 [dQw4w9WgXcQ].mp4`. That is yt-dlp's own naming: its default file name is `%(title)s [%(id)s].%(ext)s`.
2. A file beside it from yt-dlp's `--write-info-json` (`….info.json`) whose `id`, or `webpage_url`, is the video's.
3. A file of about the same length (within two seconds) whose name shares words with the title: offered, never taken without asking.

A video found gets its notes on its file: `doc` the file, `headingText` the time, `media` with `t`, `end`, and the video's address as `src` (so a second import finds them again, and so they can go back the other way later). Their ids are the extension's, kept: the server already takes a note sent twice as the same note, so importing the same file again adds nothing. Types are matched by name, and made where cs-learning has none of that name. Where the two lengths differ by more than two seconds (a version with an intro cut, a download with adverts taken out), import says so and offers a shift of so many seconds.

**Changes to cs-learning for this:**

- The server keeps `media.src` on a note: an `https:` address, at most 2,000 bytes, nothing else (`clean_media` in `hub.cpp`; a contract test; `API.md`).
- The reader: the import (reading the file, the checks below, the matching, the report of what went where), and an export of the other kind later (step 4).
- No new route on the server; import uses `POST /api/notes`, through the outbox, as any note does.

## Security

| Risk | What stops it |
|---|---|
| The video site reads your notes, or what you type | All note text is shown and typed in the extension's own frame and side panel, another origin, which page scripts cannot read. The content script puts no note text into the page and listens to no keys there |
| A page sends the extension false messages | No `externally_connectable`: pages cannot message the extension at all. The parts talk only through the extension's own messaging, and each message is checked: its sender is this extension (and, from the content script, the tab it was given), and its fields are the expected ones, of the expected kinds and sizes. The frame never trusts `window.postMessage` from the page |
| A page tells it lies (a false time, length, title) | Read as data: numbers checked as numbers in range, text kept as text, cut short. The worst a lying page can do is put a mark at the wrong moment of its own video |
| The extension can read every site | No access to any site when installed. The button gives it the one tab it was pressed in, for that visit (`activeTab`). "Always on this site" asks the browser for that one site, when you ask for it, and can be taken back. No permission to make network requests is asked for, and the extension's pages forbid them (`connect-src 'none'`) |
| A site detects that the extension is installed | The frame is the only file a page can reach. It has to be reachable from any page the button might be pressed on (a manifest names those sites in advance, and with `activeTab` that is every site), so a page could look for it. With `use_dynamic_url` its address changes each session instead of naming the extension, so there is no fixed address to look for (honoured by Chrome since version 130; Firefox uses a random address per browser already). The cost of being detected is small: a site learns that you use some extension, not what you wrote |
| Code that is not reviewed runs in it | No code from anywhere but the package (Manifest V3 forbids it), no `eval`, no libraries at all beyond the shared timeline module. Nothing is ever put into a page as HTML: text is set as text |
| Notes taken from a lost or shared computer | The passphrase option above. Without it, they are as safe as anything else stored in that browser profile |
| An export file, edited or from elsewhere, attacks cs-learning | Import checks the file before anything is saved: the format and version, at most 5 MB, at most a set number of videos and notes, every field of the expected kind and length, times as numbers within the video's length, addresses `https:` only. Text stays text: the reader shows a note's words as text and makes links only of `http(s)` addresses and workspace paths (`noteText`). Import only adds notes, never changes or removes one, and never one with an id that is there already |
| Pressing the strip is tricked (the page covers it) | It can only make or move a mark; deleting is in the side panel and asks first |

A `REVIEW.md` entry when it is built, as for anything that changes what is kept or accepted.

## Browsers

- **Chrome, Edge, Brave, Arc** first: one build. Loaded from `extension/build/` with developer mode on (no store needed), or packed. The side panel needs Chrome 114 or later.
- **Firefox**: the same code, with its sidebar in place of the side panel and `browser.` in place of `chrome.`. To stay installed it must be signed by Mozilla, which is free and can be unlisted (not in their store).
- **Safari** on the Mac, and on the iPhone, where YouTube in Safari could be annotated too: the same extension converted with Xcode. Keeping it beyond development needs an Apple developer account. Later.

## Testing

- Playwright, as `hub/test/browser.mjs` uses already: its bundled Chromium loads an unpacked extension with `launchPersistentContext` and `--load-extension` (Chrome and Edge themselves no longer allow that from the command line). Headless works with the bundled Chromium; if it does not on a machine, headed. Run against pages of our own, served locally: a plain `<video>`; one shaped like YouTube (an id in the address, a change of video without a new page, an advert); a video in a frame; fullscreen.
- Node tests for what has no page: the video's name from addresses, the export file's checks, the matching in import.
- In the reader's browser test: import a file, and its notes appear on the matching video, at their times; importing it again changes nothing; a file with a bad field is refused whole.
- By hand: YouTube itself, once, on each browser it is built for. A site's own page cannot be tested from here.

## Steps

0. [x] **The timeline as a module.** `hub/js/marks.js` out of `app.js` (21 October); the reader loads it from `/js/marks.js`, the service worker keeps it for starting without the server, and the `moments` browser check passes as before. Small, and worth it alone (`TODO.md` has "split `hub/app.js` into modules").
1. [x] **The extension, on Chromium** (21 October). `extension/`: the four parts, the generic video, the YouTube adapter (its addresses, a change of video without a new page, adverts) and Vimeo's addresses, the strip, the side panel, storage, export, the two shortcuts; `activeTab` only. `npm run extension:build`; `npm run test:extension`: 20 checks in Node (names from addresses, the timeline's arithmetic) and 20 in Playwright's Chromium on pages made by the test at a YouTube address and a course site's, among them that the page sees none of the notes, hears none of the keys typed in them, cannot read into the frame and cannot message the extension. **Not yet:** tried on YouTube itself; a video inside a frame of another site (a Vimeo player embedded in a course page): `activeTab` opens only the tab's own page, so that waits for "always on this site" (step 3); fullscreen, written but not tested; the side panel tried as a page, not as the browser's panel; the passphrase (step 3).
2. [ ] **Import into cs-learning.** [x] `media.src` on the server (21 October: kept if `https:`, at most 2,000 characters; "end at" in the reader keeps it). [ ] The import and its checks in the reader, which waits for decision 2 below; the file format written down in `API.md`; tests.
3. [ ] **Comfort and safety.** "Always on this site"; the passphrase; Firefox.
4. [ ] **Both ways.** An export from cs-learning of notes on a downloaded video, in the same format (the address from `media.src`, the file's name or its `.info.json`), imported by the extension, so notes made in the reader show on the site. Safari.

## Decisions to make

1. **Which browser first?** Chromium (Chrome, Edge, Brave, Arc) is assumed above. Firefox or Safari first changes step 1 a little.
2. **Notes on a video that is not in cs-learning:** leave them out of the import (listed, so you know), or keep them as a document in cs-learning, one per video, listing each note with a link that opens the video on its site at that moment (`…&t=754s`; nothing is loaded until a link is pressed)?
3. **The passphrase:** from the start, or in step 3 as planned?

## Not planned

- Playing a site's video inside cs-learning, or embedding its player there: decided against on 21 October (`TODO.md`).
- Sending notes from the extension straight to the hub. Possible later (the hub already pairs readers from other hubs by token), but a file needs no pairing, no address and no new route, and is what was asked for.
