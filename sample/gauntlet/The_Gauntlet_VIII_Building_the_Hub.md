# The Gauntlet VIII — Building the Hub: a Reverse-Engineering Walk

## Nine short modules that take apart the hub you read in every day: its UI pieces, the upload flow, where things are kept, offline, the C++ server, budgets, and how a 26,000-line page stays workable

This volume is different from the earlier ones. You are not asked to build something from a blank page; the thing is already built, and you use it daily. Each module names one part of the hub, says **how it is built and why**, points at the real files and functions in `klyle-11/cs-learning`, and ends with a slow walk: open this, find that, change one small thing on a scratch copy, and prove you understood it.

The modules are overviews: short, with the details that matter. Read them in order the first time; after that, each stands alone.

The center of gravity is **seeing the decisions inside working code**:

- the page vs the server, and the contract between them,
- the device's copy vs the hub's,
- what is drawn vs what exists,
- a budget vs a hope,
- a rule kept in one place vs the same rule kept in two.

## Fences for this volume

- **Work on a scratch copy, never on `data/`.** `PORT=4396 HUB_STATE=server-cpp/build/state ./start.sh data-test --workspaces server-cpp/build/ws`. Your notes and files stay out of every experiment.
- **Never read `data/notes/notes.json` for an exercise.** Make up notes on the scratch copy.
- **Change nothing on `main`.** Experiments live on a branch of your own, or are thrown away.

> **Code you use every day is the best textbook you have: every line in it is an answer to a question somebody had to ask.**

## How to run this volume

Each module has the workbook's shape, kept short: **Story · Ground Floor · Briefing · The trap · The feature · Decision map · Research targets · Measure ritual · Slow walk · Prove it**, and a last line, **Read in the code**, with the files to open. Keep one notebook page per module for a **Boundary Map**: every process, store and device involved, and what crosses between them (bytes, JSON, a stamp, a path).

The line numbers move as the code changes; search for the function's name instead (`grep -n "function addFiles" hub/app.js`).

---

# M83 — The Map · two programs, one contract · (S)

> **Story.** As a reader of this codebase, I want one picture of what runs where, so that every later file I open has a place on the map.
>
> **Acceptance criteria.**
> - You can name the two programs that make the hub and what each one owns.
> - You can follow one click (opening a document) from the page to the server's answer and back.
> - You can say which file is the contract between them, and why it exists.

## Ground Floor — How a page talks to a server

*Read this before the Briefing. It assumes you have opened a browser's DevTools and run a program from a terminal.*

**Look up:** an HTTP request and its answer (method, path, status, headers, body); `fetch`; what `localhost` and a port are.

**Do:** start the scratch hub, open the Network tab, reload, and read the first five requests: what each asked for and what came back.

## Briefing

The hub is two programs.

| Part | What it is | Where |
|---|---|---|
| **The reader** | one HTML page and its scripts, run by the browser (and installed on the phone as a home-screen app) | `hub/index.html` (styles, markup), `hub/app.js` (~26,000 lines), `hub/js/*.js` (small modules), `hub/local.js` (the device's store), `hub/sw.js` (the service worker) |
| **hubd** | a small HTTP/TLS server in C++17, no framework | `server-cpp/src/hub.cpp` (routes), `http.hpp` (the protocol), `platform.hpp` (what differs per OS), `secure.hpp` (certificates), `fs.hpp`, `zip.hpp`, `epub.hpp`, `links.hpp` |
| **The contract** | every request and answer, written down | `server-cpp/API.md`, checked by `server-cpp/test/contract.sh` against `test/expected.txt` |
| **The engine** | anchors, highlights, the flyout, find, PDF selection | installed from `klyle-11/annotation-engine` into `hub/node_modules/marginalia-engine/`, served under `/vendor/marginalia/<version>/` |

The server owns **the files**: the workspace folder (`data/`), the notes file, the settings (`hub.json`), the indexes. The reader owns **everything you see** and a copy of what you kept on the device. They talk only over HTTP: `GET /api/docs` for the list, `/raw/<path>` for a file's bytes, `/api/notes` for notes, `/api/events` (Server-Sent Events) for "something changed".

Every request from the page goes through one function, `call()` in `app.js`. It adds the reader's version (`X-Hub-Reader`), the workspace, the pairing token, and a timeout that grows with an upload's size; when the hub is out of reach it throws at once instead of waiting.

## The trap

1. **Reading `app.js` top to bottom.** It is 26,000 lines. Start from a feature and follow names, not lines.
2. **Thinking there is a framework.** There is none in the reader: no React, no build step. What you see is what runs. (One app inside it, Chordbook, *is* React, built by Vite into one file: `hub/apps/chordbook/build.mjs`. Compare the two in M84.)
3. **Changing one side only.** A new field the server keeps but `API.md` doesn't mention is a bug waiting for the next agent.

## The feature

A one-page **map of the hub** in your notebook: the two programs, the engine, the stores, and five arrows with what crosses each. Then trace one request of your choice (`/api/docs` is a good one) from `call()` to its block in `answer()` and back.

## Decision map

1. **Framework or none.** React/Vite · plain DOM.
   *Forcing:* the page must open from the service worker's copy with the server off, on an old iPhone, in under a second.
2. **One big file or many.** `app.js` holds what touches the DOM and state; `hub/js/*.js` hold rules with **nothing of the reader in them**, each with its own test.
3. **Where the truth is.** The hub's disk for files and notes; the device for what was kept and what waits to be sent.

## Research targets

- **Server-Sent Events — 25 min.**
  **Done when:** you can say why `/api/events` is one long GET and not a WebSocket, and what the page does when it drops.
- **What a service worker is allowed to do — 25 min.**
  **Done when:** you can say why the page still opens with hubd stopped.

## Measure ritual

**Numbers:** how many requests the reader makes to open the front page with an empty cache, and with a warm one (the Network tab, "Disable cache" on and off). Write both down; M88 explains the difference.

## The slow walk

1. Start a scratch hub (the fence above) and open http://localhost:4396.
2. Open the browser's network tab, then open any markdown document.
   **Check:** you see `/raw/…` and no `/api/notes` per document (notes come once, then by events).
3. Find `async function openDoc` in `app.js` and read only its first 40 lines.
4. Find the route for `/raw/` in `server-cpp/src/hub.cpp` (`grep -n '"/raw/' server-cpp/src/hub.cpp`).
5. Draw the Boundary Map: browser page, service worker, IndexedDB, hubd, the disk.
   **Check:** every arrow is labelled with what crosses it.

## Prove it — the three rooms

- **Interview:** "Why does a 26,000-line app have no framework?" Answer with the offline and start-up constraints, not taste.
- **Design review:** a peer wants to add a field to notes on the server only. Point them to `API.md` and `contract.sh`.
- **Meetup:** "My reading app is two programs and a document that says how they talk."

**Read in the code:** `hub/app.js` (`call`, `openDoc`), `server-cpp/src/hub.cpp` (`answer`, `route`), `server-cpp/API.md`, `CLAUDE.md` (the map the agents keep).

---

# M84 — Components Without a Framework · el(), panels, menus, sheets, a size scale · (M)

> **Story.** As a builder, I want UI pieces that are reused everywhere and look the same everywhere, without a component library, so that a new page is made of parts I already trust.
>
> **Acceptance criteria.**
> - You can explain `el()` and why almost all of the UI is made with it.
> - You can name three shared pieces (a panel that opens in place, an item's menu, a sheet) and the function behind each.
> - You can say what `npm run test:scale` refuses and why.

## Ground Floor — The DOM without a framework

*Read this before the Briefing. It assumes you know what an HTML element and a CSS class are.*

**Look up:** `document.createElement`, `textContent` vs `innerHTML`, `<details>`/`<summary>`, CSS custom properties (`--name`).

**Do:** in the console of any page, make a `<details>` with `createElement`, give it a summary, append it to `document.body`, and open it with the keyboard.

## Briefing

**The one helper.** Line 66 of `app.js`:

```js
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
```

Almost every node is made with it. `textContent`, never `innerHTML`, for anything a user or a file wrote: that is the hub's XSS rule in one line. Where HTML must be drawn (markdown), it goes through `marked` and then `DOMPurify` (`/vendor/purify.js`).

**A "component" is a function that returns a node.** No virtual DOM; a piece is drawn again by calling its function again. The shared ones:

| Piece | Function | Used for |
|---|---|---|
| A panel that opens where it is | `foldPanel({ key, name, sub, sign, cover, go, fill })` | the inbox's folders, the front page's folders and collections, a Kind's tags. A native `<details>`; `fill` runs only when opened, so a folder of 300 files costs nothing closed |
| An item's menu | `itemActions(it)` → `showItemMenu` | every file, folder, tag, collection. "Open" is always first (`openOf`) |
| A sheet from the foot (phone) | `swipeDown(box, close)` | every dialog on a phone: follows the finger, closes past 80 px |
| A picture when in sight | `coverSeen` (an `IntersectionObserver`) | thumbnails asked for only when their line scrolls into view |
| Tags typed with suggestions | `suggestOn` (`hub/js/tagsuggest.js`) | every field that takes a tag's name |

**One look, enforced.** The top of `hub/index.html`'s styles defines a scale (spacings, text sizes) and corners (`--r-xs`, `--r-ctl`, `--r-box`, `--r-card`, `--r-panel`). `npm run test:scale` fails CI on any padding, margin, gap, size or corner that is not on it. Buttons come in four kinds only: plain, `.main`, `.quiet`, `.danger`. A theme is a set of CSS variables (`--paper`, `--ink`, `--accent`, …); no component knows its colours.

**The React contrast.** Chordbook (`hub/apps/chordbook.html`) is React + Tailwind, built by Vite into a single file and run in a sandboxed frame (`CSP_APP` in `hub.cpp`). It talks to the reader only through `postMessage` with a token. Same hub, two ways of building UI: pick the one that fits the constraint.

## The trap

1. **Re-rendering everything on every change.** `renderTree()` redraws the file list; call it once after a batch, not per item (see the end of `addFiles`).
2. **A new size "just here".** It breaks the scale and fails CI. Take a value from the scale.
3. **`innerHTML` with a file's name in it.** One crafted filename and the page runs someone's script.

## The feature

Write one piece the hub's way, on a branch of your own: a function `chipList(names)` that returns a node (made with `el()`), uses only the scale's sizes and the theme's variables, and is drawn on a scratch page. **Check:** `npm run test:scale` passes, and it looks right in a light and a dark theme.

## Decision map

1. **Native element or custom.** `<details>` for panels, `<dialog>`-like overlays for asks. *Forcing:* keyboard and screen-reader behaviour for free.
2. **State in the DOM or in JS.** Opened/closed is kept in a map by `key` so a redraw restores it.
3. **Styling.** Utility classes (Chordbook) · one stylesheet with tokens (the reader).

## Research targets

- **`<details>`/`<summary>` and accessibility — 25 min.**
  **Done when:** you know what a screen reader announces for one, and why it beats a div with a click handler.
- **IntersectionObserver — 25 min.**
  **Done when:** you can explain why `coverSeen` makes a list of 2,000 files cheap to open.

## Measure ritual

**Numbers:** how many elements the file list makes for a folder of 300 files closed and opened (`document.querySelectorAll('#tree *').length`). The difference is what `foldPanel`'s `fill` saves.

## The slow walk

1. Read `foldPanel` in full (about 50 lines).
   **Check:** you can point to the line that delays `fill` until the panel opens.
2. Read the first 30 lines of `itemActions`.
3. On your scratch copy, add a `padding: 7px` to any rule in `hub/index.html` and run `cd hub && npm run test:scale`.
   **Check:** it fails and names your line. Take it out.
4. Open `hub/apps/chordbook/build.mjs` and find where Vite and the React plugin are loaded.

## Prove it — the three rooms

- **Interview:** "How do you build reusable UI without a framework?" Functions that return nodes, tokens for the look, a test that holds the scale.
- **Design review:** someone puts a user's filename into `innerHTML`. Explain the fix with `el()`.
- **Meetup:** "A panel in my app costs nothing until you open it."

**Read in the code:** `hub/app.js` (`el`, `foldPanel`, `itemActions`, `showItemMenu`, `swipeDown`, `coverSeen`), `hub/index.html` (the scale at the top of the styles), `hub/js/tagsuggest.js`, `hub/apps/chordbook/build.mjs`.

---

# M85 — UX That Survives a Thumb · phone controls, the way back, the contents dial, links out · (M)

> **Story.** As someone reading on an iPhone, I want every action reachable with one thumb and no surprises, so that the app gets out of the way of the reading.
>
> **Acceptance criteria.**
> - You can list the hub's phone rules (a line is a name and a mark; the rest is in its menu; dialogs are sheets).
> - You can say how "back" and the line over a page's title are kept in agreement.
> - You can explain why no link leaves the hub without a dialog.

## Ground Floor — Designing for touch

*Read this before the Briefing. It assumes you have used the hub on a phone.*

**Look up:** `matchMedia` and media queries for `pointer: coarse`; a long press; what a bottom sheet is; breadcrumbs.

**Do:** use the hub on your phone for five minutes and write down every action you took with your thumb, and where on the screen it was.

## Briefing

The hub's UX is a small set of **rules applied everywhere**, written in `CLAUDE.md` and enforced by browser checks, rather than a design per page.

| Rule | How it is built |
|---|---|
| **A phone is detected once.** | `const phone = matchMedia('(max-width: 760px), (pointer: coarse) and (max-height: 500px)')`; code asks `phone.matches` |
| **A line is its name and its keep mark.** Everything else is in its menu, opened by ⋯ or a long press. | `itemActions`; long press → `pressSelects`, picking more with taps (`pickLine`) and one bar at the foot |
| **Dialogs rise from the foot**, where the thumb is, and swipe down to close. | `swipeDown` |
| **Back always agrees with the trail over the title.** | `wayBack`, `placeSteps`, `crumbsNav`, `backTo`, `goBackTo` |
| **One contents button for every kind of page.** | `pageOutline` + `outlineKind` + `landmarks`: worked out from what is drawn, never fetched |
| **Nothing outside opens without showing its whole address.** | `goOutside`, with a capturing click listener (`outsideLinks`) so even links inside documents are caught |
| **Every key has a button, every button a key.** | `hub/js/keys.js` (`SHORTCUTS`), `runKey`; the quick row (`quickRow`) on a phone |
| **Escape closes whatever is in front**, and asks first if you typed something. | `gateTyped` |

Notice the pattern: each rule is one function that every page calls, so a new page gets the rule for free.

## The trap

1. **One more button on a narrow panel.** The hub's rule: a new action goes in a menu, not on the line (`REVIEW.md` 124).
2. **Hover-only affordances.** There is no hover on a phone; the long press is the same menu.
3. **A "back" that disagrees with the breadcrumbs.** Users stop trusting both.

## The feature

Pick one action you wanted on a phone and couldn't find. Write, in one paragraph, where it goes by the hub's rules (which menu, which key in `SHORTCUTS`, whether it needs a quick-row button) and why. Then find the nearest existing action in `itemActions` and say what you would add beside it.

## Decision map

1. **Where actions live.** On the line · in a menu · both on a computer only.
2. **How dialogs appear.** Centred modal · a sheet from the foot on a phone.
3. **External links.** Open directly · ask first. *Forcing:* the hub holds private notes; a link in an uploaded file is untrusted.

## Research targets

- **Touch target sizes (Apple HIG, WCAG 2.5.5) — 25 min.**
  **Done when:** you can say why the hub's phone lines are 56 px tall and its computer lines 34 px (`ROW` in `orgFiles`).
- **Pointer events vs touch events — 25 min.**
  **Done when:** you can say why `swipeDown` listens to touch events and ignores a touch that starts in a text box.

## Measure ritual

**Numbers:** the height of a file line on a phone and on a computer (DevTools, the box model), and how many presses it takes to tag a file on each.

## The slow walk

1. In Chromium's device toolbar, pick an iPhone and open your scratch hub.
2. Long-press a file line. **Check:** the menu opens; "Open" is first.
3. Read `swipeDown` (about 30 lines). Find the 80 px threshold.
4. Read `goOutside` and `outsideLinks`. **Check:** you can say why the listener is registered with `true` (capture).
5. Open a folder, then a document, then press back twice. Read `wayBack` to see why the trail matched.

## Prove it — the three rooms

- **Interview:** "How do you keep UX consistent across 30 kinds of page?" Rules as shared functions, written down, checked.
- **Design review:** a teammate adds a share button to every file line on a phone. Redirect it to the menu.
- **Meetup:** "My app never opens a link without showing you where it goes."

**Read in the code:** `hub/app.js` (`phone`, `swipeDown`, `itemActions`, `pickLine`, `wayBack`, `pageOutline`, `goOutside`, `runKey`), `hub/js/keys.js`, `hub/test/phone-bars.mjs`.

---

# M86 — The Upload Flow · device first, then the hub, then the same bytes once · (L)

> **Story.** As someone adding files from a phone on a train, I want "add" to work with the hub out of reach, never to lose a file, and never to store the same bytes twice, so that adding is something I never have to think about.
>
> **Acceptance criteria.**
> - You can follow one file from the file chooser to `sys::replace` on the hub's disk.
> - You can say at which point the file counts as "added", and why that point.
> - You can explain what `merge=1` and the answer `same` do.

## Ground Floor — Files in a browser

*Read this before the Briefing. It assumes you know what `fetch` does.*

**Look up:** `File` and `Blob`, `<input type="file">`, IndexedDB at the level of "a store of records by key", SHA-256 as "a fingerprint of the bytes".

**Do:** in a console, pick a file with an input, print its `name`, `size` and `type`, and read its first 16 bytes with `file.slice(0, 16).arrayBuffer()`.

## Briefing

The flow, in order:

1. **The chooser or a drop** → `$('fileInput').onchange` → `addOrScan(files, tags)`: a dialog listing each file, its size, "leave out", where it goes, a **Tags** field (`tagField`), and, when all are photos, an offer to make one scanned PDF.
2. **`addFiles(fileList, tags, dir)`** — the device first:
   - refuses a file over `min(uploadLimit, 200 MB)` and says why;
   - finds a free name (`name 2.pdf`);
   - checks room with `roomLeft()` (`navigator.storage.estimate()`);
   - writes the Blob into IndexedDB (`idb.put('files', …)`) and **reads it back** (`idb.readable`: size, first and last 64 bytes). Only then is it "added";
   - asks the browser to keep storage (`askDurable` → `navigator.storage.persist()`);
   - pushes `{ kind: 'file', path }` onto the **outbox**, shows it in the list at once, tags it, then calls `flush()`.
3. **`flush()`** sends the outbox in order. A file goes through `sendFile(op, blob)`: `POST /api/upload?path=…&merge=1` with the Blob as the body. If the hub says `skipped` (a different file is already at that path), it compares bytes in pieces (`sameBytes`) and, if they differ, renames the waiting copy (`renamePending`: written under the new name, read back, then the old removed) and tries again. Status codes in `FINAL` (400, 404, 409, …) are given up and listed; anything else stays queued for the next connection.
4. **On the hub** (`if (p == "/api/upload" && m == "POST")` in `hub.cpp`):
   - cleans the path (`clean_parts`), keeps it inside the workspace (`within`), refuses the notes and settings;
   - checks size (`profile.max_upload`) and room (`room_in`);
   - streams the body to a temp file in pieces (`req.save_body(tmp, max, profile.piece, …)`), **hashing SHA-256 as it arrives**, never holding the file;
   - with `merge=1`, asks the index (`same_in`) whether these bytes are already elsewhere; if so, deletes the temp and answers `{ same: "<path>" }`, and the reader moves its tags and notes there (`mergedInto`);
   - otherwise renames the temp into place (`sys::replace`, atomic), records it in the index (`index_file`), and tells open pages (`touch_tree` → an event).

## The trap

1. **Saying "uploaded" when the request was sent.** On iOS a Blob from IndexedDB may not even be readable (see the WebKit branch in `flush`). The hub only says "added" after the read-back.
2. **Holding the file in memory to hash it.** A 200 MB video on a Raspberry Pi. The hash is computed in the same pass that writes it.
3. **Writing straight to the final path.** A dropped connection leaves half a file under the real name. Write a temp, rename.
4. **Refusing before reading the body.** The browser then sees a broken connection, not your 413; `refuse` reads the body away first.

## The feature

On paper, a **sequence diagram** of one upload with the hub out of reach and then back: every function from the chooser to `sys::replace`, every store written, and the two moments the file is read back or compared. Mark where it becomes "added" and where it becomes "on the hub".

## Decision map

1. **When is it "added"?** Request sent · server answered · stored on the device and read back.
   *Forcing:* the phone is offline half the time.
2. **Duplicates.** Store both · refuse · keep one and point the second at it (`merge=1`, `same`).
3. **Name clash.** Overwrite · fail · next free name (`name 2`).
4. **Hash where?** On the device first · on the server as it arrives (cheaper, one read).

## Research targets

- **Atomic rename on POSIX and Windows — 25 min.**
  **Done when:** you can say what `sys::replace` in `platform.hpp` must do differently on Windows (`MoveFileExA` with `MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH`, where POSIX has `rename`).
- **Streaming request bodies — 25 min.**
  **Done when:** you can say how `save_body` limits time as well as size.

## Measure ritual

**Numbers:** upload a 100 MB file to the scratch hub and watch hubd's memory (`ps -o rss= -p <pid>` every second). The peak should be far under 100 MB: the body is moved in `profile.piece`-sized pieces.

## The slow walk

1. With the scratch hub running, add a picture. In DevTools → Application → IndexedDB, find it under `files`.
2. Stop hubd. Add another file. **Check:** it shows in the list with a waiting mark; the outbox holds it.
3. Start hubd again. **Check:** it is sent; the waiting mark goes.
4. Add the same picture under another name. **Check:** the answer has `same`; only one copy on the disk.
5. Read the upload route in `hub.cpp` from `if (p == "/api/upload"` to its `return`. Mark the four refusals and the one rename.

## Prove it — the three rooms

- **Interview:** "Design file upload for an offline-first app." Device store + read-back, an outbox, streamed hash, temp-then-rename, dedupe by hash.
- **Design review:** a peer reports success on `fetch` resolving. Show the iOS case where that is a lie.
- **Meetup:** "You can add a file to my hub on a plane; it reaches home on its own, once."

**Read in the code:** `hub/app.js` (`addOrScan`, `addFiles`, `flush`, `sendFile`, `sameBytes`, `renamePending`, `FINAL`), `hub/local.js` (`readable`), `server-cpp/src/hub.cpp` (the `/api/upload` route, `same_in`, `index_file`), `server-cpp/src/http.hpp` (`save_body`, `discard_body`), `server-cpp/API.md` ("Uploads and workspaces").

---

# M87 — Where Things Are Kept · JSON files, append-only lines, stamps, and the device's store · (L)

> **Story.** As the owner of years of notes, I want storage that can't silently lose them, that two devices can both write to, and that a bad write can be undone, without running a database server on a Raspberry Pi.
>
> **Acceptance criteria.**
> - You can list each file the hub keeps and say why it has the shape it has.
> - You can explain the notes' stamps and why they compare as text.
> - You can say what happens when `notes.json` is damaged.

## Ground Floor — Data on disk, and two writers

*Read this before the Briefing. It assumes you have read and written a JSON file from a program.*

**Look up:** what "atomic" means for a file write; append-only logs; why two devices editing the same thing need a rule for who wins.

**Do:** open the scratch workspace in a file manager, list every hidden file (`ls -la`), and guess what each is for before reading the table.

## Briefing

There is **no database server**. There are files, each with a shape chosen for how it is used:

| File (in the workspace) | Shape | Why that shape |
|---|---|---|
| `notes/notes.json` | one JSON array | read whole by the page once; written by the server only (`write_notes`) |
| `notes/.notes.prev.json`, `.notes.<day>.json` | copies | `keep_earlier`: the version before every write, and the first of each of the last 7 days. Undo is a file copy |
| `hub.json` | settings JSON with `"rev"` | every write counts one more `rev`; a device sends the `base` it last saw, and a list changed since is refused with **409** instead of overwritten |
| `.hub.tags.json` | one tag per line | tags can be huge (2,000 tags × 40,000 items in `make memory`): read and written a tag at a time, never parsed whole |
| `.hub-meta.jsonl` | append-only lines | details edited field by field, each with a stamp; later wins; "never parse it whole" |
| `.hub-index/` | lines bucketed by folder and by hash | the same-bytes index; rewritten a line at a time (`rewrite_lines`) |

**Stamps.** Each note change carries `at`, a hybrid logical clock: `"0001760000000000-0002-k3x9a1"` (16 digits of milliseconds, a 4-digit counter, the device's id). A device takes the later of its own clock and the latest stamp it has seen, so stamps sort as text in the order changes were made, even from a device whose clock is wrong (`server-cpp/API.md`, "Stamps").

**Damage is never "empty".** If `notes.json` or `hub.json` can't be parsed, the server changes nothing and answers 500 ("is damaged and was left as it is"), and the reader does not replace its copy with nothing.

**On the device** (`hub/local.js`): IndexedDB stores `files` (waiting uploads), `docs` (kept copies), and a larger store for indexes; `localStorage` (`store`) for small state. Everything read back before it counts (M88).

## The trap

1. **"Empty or unparseable, same thing."** Treating a damaged file as `[]` and saving one new note erases everything.
2. **Last write wins by wall clock.** A phone with its clock an hour off silently beats every change you made since.
3. **Parsing an ever-growing file on each request.** Fine at 100 lines, a stall at 100,000. Append, and read only what you need.

## The feature

Write the **shape sheet** for the hub's stores: for each file in the table, who writes it, who reads it, how big it can grow, and what undoes a bad write. Then add one row for a file you would add (say, reading progress) and choose its shape with reasons.

## Decision map

1. **Database or files.** SQLite · plain files. *Forcing:* the user reads and backs up the workspace with ordinary tools; it must also run on a Pi.
2. **Conflicts.** Lock · last-writer-wins by clock · stamps (HLC) · refuse with 409 and merge on the device (`sendGroups`, `bringCollsTogether` in `hub/js/sync.js`).
3. **Undo.** Event log · keep-earlier copies.

## Research targets

- **Hybrid logical clocks — 45 min (deep).**
  **Done when:** you can say why the counter is needed, and why the device id is at the end.
- **Optimistic concurrency (ETag, If-Match, 409/412) — 25 min.**
  **Done when:** you can map the hub's `rev`/`base` onto it.

## Measure ritual

**Numbers:** the size of `notes.json` with 1,000 made-up notes on the scratch hub, the time `GET /api/notes` takes for it (`curl -w '%{time_total}'`), and the same at 10,000.

## The slow walk

1. On the scratch hub, make a note, change it, change it again. Look in `ws/notes/`. **Check:** `.notes.prev.json` holds the version before the last change.
2. Read `keep_earlier` and `write_notes` in `hub.cpp` (about 30 lines).
3. Put a stray `,` into the scratch `notes.json`. Reload. **Check:** the 500 and the message; the reader still shows its own copy.
4. Read the "Stamps" paragraph in `API.md`, then find where the reader makes a stamp (`grep -n "seeStamps" hub/app.js`).

## Prove it — the three rooms

- **Interview:** "How would you sync notes between devices without a central database?" Stamps, a server that keeps earlier copies, 409 on stale lists, merge on the client.
- **Design review:** a peer stores tags inside `hub.json`. Show the memory test that fails at 2,000 tags.
- **Meetup:** "Every change to my notes can be undone by copying a file back."

**Read in the code:** `server-cpp/src/hub.cpp` (`keep_earlier`, `write_notes`, `write_settings`, `rewrite_lines`), `server-cpp/API.md` ("Notes and highlights", "Settings"), `hub/local.js`, `hub/js/sync.js`, `hub/js/tags.js` (`changesOf`).

---

# M88 — Offline Is the Default · the shell, kept copies, and the quota · (M)

> **Story.** As a phone reader, I want everything I downloaded to open with the hub switched off, and to be told the truth when the phone is out of room, so that I can trust "kept on this device".
>
> **Acceptance criteria.**
> - You can say what the service worker keeps and what `app.js` keeps, and why they are split.
> - You can describe "read back before it counts".
> - You can say what the hub shows when the browser refuses for want of room.

## Ground Floor — Caches and storage in the browser

*Read this before the Briefing. It assumes you have installed a website to a phone's home screen.*

**Look up:** a service worker's `install` and `fetch` events; the Cache API vs IndexedDB; `navigator.storage.estimate()` and `persist()`.

**Do:** in DevTools → Application, look at the hub's service worker, its cache `hub-shell-v1`, and its IndexedDB stores, and write what is in each.

## Briefing

Two stores, two jobs:

- **The shell** — `hub/sw.js`, Cache API `hub-shell-v1`: the page, every module in `SHELL`, the engine by version, PDF.js. It serves its copy **immediately**, then asks the server behind it whether anything changed; a new version is kept for the next load and the page offers "a newer version is ready". So every start is instant, with the server near, far or absent. `npm run test:shell` fails CI if a module `app.js` imports is missing from `SHELL` (it happened once: `js/find.js`).
- **Kept copies** — `hub/local.js`, IndexedDB: the documents you chose to keep, read by `readKept`. `keepCopy(path)` fetches, stores, then `idb.readable` checks it. A PDF is not "kept" until what draws it is kept too (`keepViewer`).

**Quota is first-class.** Before blaming the device: `navigator.storage.estimate()` (used and allowed) and `persisted()`/`persist()`. Safari clears a site's storage after 7 days without a visit unless it is persisted. When a write is refused, `noteRefusal(err, path)` turns `QuotaExceededError` into a lasting line: what the browser reports used of what it allows, whether it agreed to keep the copies, and what to do.

**Tested with the server's process stopped**, not just the browser's offline switch: `cd hub && npm run test:offline` (as Chromium and as an iPhone viewport).

## The trap

1. **The offline switch is not offline.** DevTools' switch leaves the service worker's network path different from a server that is simply gone.
2. **A generic "failed to save".** The user can't act on it; "no room: 1.9 GB used of 2 GB allowed" they can.
3. **Forgetting a module in the shell.** Works online, white screen offline.

## The feature

Keep three documents on the device (a markdown file, a PDF, a sound file), stop hubd, and open each. For the one that needs the most to open (the PDF), list everything it needed from the shell and from IndexedDB.

## Decision map

1. **Cache first or network first** for the page. *Forcing:* start-up time on a bad connection.
2. **What counts as saved.** `put` resolved · read back whole.
3. **Eviction.** Hope · ask for `persist()` and say when it was refused.

## Research targets

- **Safari storage policies (ITP 7-day cap, home-screen apps) — 45 min (deep).**
  **Done when:** you can say when an installed web app's IndexedDB can be cleared on iOS.
- **Service worker update flow — 25 min.**
  **Done when:** you can say why a page change shows "one reload late".

## Measure ritual

**Numbers:** `navigator.storage.estimate()` before and after keeping a 50 MB PDF; the time to open it with the hub stopped.

## The slow walk

1. Open your scratch hub, keep a PDF (its keep mark). Stop hubd.
2. Reload. **Check:** the page opens and the PDF draws.
3. Read the top 40 lines of `hub/sw.js`.
4. Read `noteRefusal`. Find where it is called in `addFiles`.
5. In the console: `await navigator.storage.estimate()` and `await navigator.storage.persisted()`.

## Prove it — the three rooms

- **Interview:** "How do you make a PWA reliable offline?" Shell cache + data store split, read-back, persisted storage, honest quota errors, tests with the server dead.
- **Design review:** someone shows "Saved!" after `idb.put`. Ask for the read-back.
- **Meetup:** "When my app says it's on your phone, it has already read it back."

**Read in the code:** `hub/sw.js` (`SHELL`, `AT_START`, `LATER`), `hub/local.js` (`readable`), `hub/app.js` (`keepCopy`, `keepViewer`, `readKept`, `roomLeft`, `askDurable`, `noteRefusal`), `hub/test/offline.mjs`.

---

# M89 — A Small C++ Server · hubd: bounded everything, one platform file, two profiles · (L)

> **Story.** As the person running the hub on a laptop, a Windows PC or a Raspberry Pi, I want one small server that strangers' bytes can't crash or bloat, so that the same code is safe everywhere.
>
> **Acceptance criteria.**
> - You can say how hubd handles connections and why every wait and size has a limit.
> - You can say what goes in `platform.hpp` and nowhere else.
> - You can name the two profiles and three limits that differ between them.

## Ground Floor — Sockets, threads and TLS

*Read this before the Briefing. It assumes you have compiled a C or C++ program.*

**Look up:** a TCP socket's `listen`/`accept`/`read`/`write`; a thread; what TLS adds to a connection; `make` and a `Makefile`.

**Do:** `cd server-cpp && make`, start the built `hubd` on a scratch folder, and `curl -v http://127.0.0.1:<port>/api/docs`. Read every header of the answer.

## Briefing

**Shape.** `server-cpp/src/http.hpp` is a small HTTP/1.1 server over sockets with TLS from **mbedTLS**: one thread per connection, several requests per connection. `hub.cpp`'s `answer(req)` is one long chain of `if (p == "/api/…" && m == "…")` blocks; `route(req)` wraps it with the headers every answer carries (CSP among them) and the events after a write. Background threads: `watch_loop` (changes made by other programs) and `index_loop` (the hashing pass, which waits while any request is being answered).

**Everything arriving is untrusted** (the comment at the top of `http.hpp`): 16 KB of headers; a body limit chosen per route; a fixed number of connections; deadlines for the handshake, the headers and the body (growing with its size, so a slow upload is fine but a stalled one is not). Bodies and files move **in pieces**, never whole.

**One file knows the OS.** `platform.hpp` holds `sys::replace` (atomic rename), `sys::open_read` (so Windows lets others rename a file being read), `sys::announce` (the `learner-servr.local` name on the network), path lengths, and the rest, both halves written: POSIX and Windows (MinGW-w64, MSYS2). Nothing else in the server uses `#ifdef _WIN32`.

**Profiles.** `struct Profile` in `hub.cpp`, picked at start (`detect_profile`, or `--profile`):

| | `desktop` | `small` (a Pi) |
|---|---|---|
| largest upload | 200 MB | 50 MB |
| connections / open pages | 64 / 16 | 24 / 8 |
| piece moved at a time | 64 KB | 16 KB |
| most of one file held | 16 MB | 4 MB |

**The contract test.** `make test` runs `test/contract.sh`: real requests against a fresh workspace, answers compared with `test/expected.txt`. After an intended change, read the diff, then `UPDATE=1 ./test/contract.sh`. `HUBD_ARGS="--profile small"` runs it as the Pi.

## The trap

1. **`#ifdef` scattered through the code.** One day a Windows build breaks in a file nobody thought was system-specific.
2. **Reading a request body into a `std::string`.** Fine until a 2 GB POST.
3. **No deadline on the header read.** One client sending a byte a minute holds a thread for ever (slowloris).

## The feature

Add a route to your own copy (on a branch): `GET /api/hello` answering `{"hello": "<the profile's name>"}`, written like its neighbours in `answer()`. Add it to `API.md` and to `test/contract.sh`, run `make test`, read the difference, record it with `UPDATE=1`. Throw the branch away after.

## Decision map

1. **Threads or an event loop.** One thread per connection, capped. *Forcing:* simple code, a small number of devices.
2. **TLS library.** OpenSSL · mbedTLS (small, builds the same on all three systems).
3. **Limits.** Constants · per-device profile.

## Research targets

- **Slowloris and request deadlines — 25 min.**
  **Done when:** you can point to the three deadlines in `http.hpp`.
- **mbedTLS basics — 25 min.**
  **Done when:** you can say what `mbedtls_ssl_handshake` needs before it is called.

## Measure ritual

**Numbers:** hubd's memory at rest on the scratch hub on each profile (`--profile small`), and the time for 100 `GET /api/docs` in a row.

## The slow walk

1. `cd server-cpp && make && make test`. **Check:** all pass.
2. Read the first 30 lines of `http.hpp` and of `platform.hpp`.
3. Find `struct Profile` and `PROFILES[]` in `hub.cpp`. Change nothing; read each field's comment.
4. `HUBD_ARGS="--profile small" ./test/contract.sh`. **Check:** only the device's own answers (the quota among them) differ.
5. Run the pentest, which starts hubs of its own on scratch folders: `python3 server-cpp/test/pentest.py` (after `make`).

## Prove it — the three rooms

- **Interview:** "How do you write a server that runs on a Pi and is safe on a home network?" Bounded inputs, pieces, deadlines, profiles, a contract test.
- **Design review:** a peer adds `#include <windows.h>` in `hub.cpp`. Move it to `platform.hpp`.
- **Meetup:** "My server's limits are a table, and the same tests pass on a Pi and on Windows."

**Read in the code:** `server-cpp/src/http.hpp`, `server-cpp/src/platform.hpp`, `server-cpp/src/hub.cpp` (`Profile`, `detect_profile`, `answer`, `route`, `watch_loop`, `index_loop`), `server-cpp/test/contract.sh`, `WINDOWS.md`.

---

# M90 — Budgets, Not Hopes · performance and memory on a phone and a Pi · (M)

> **Story.** As someone with 20,000 files and a 15 MB transcript full of pictures, I want the hub to open and scroll smoothly, so that the size of my library never shows in the app.
>
> **Acceptance criteria.**
> - You can name four places where the hub draws or holds only what is needed.
> - You can say what `make memory` measures and when it fails.
> - You can write a budget for one feature before coding it.

## Ground Floor — What makes a page slow

*Read this before the Briefing. It assumes you have used DevTools' Performance tab once.*

**Look up:** layout, paint and composite; a long task; a heap snapshot; why the number of DOM nodes matters.

**Do:** record ten seconds of scrolling the file list in the Performance tab and find the longest task.

## Briefing

The hub's rule: **nothing grows with the number of files without a budget; nothing is held twice when it can be shared; files move in pieces.** Where you can see it:

| Where | What is held back | How |
|---|---|---|
| Organize's table | only the rows in sight are drawn | fixed row height (`ROW`: 34 px, 56 on a phone) so position is arithmetic |
| Pictures inside markdown | `data:` pictures lifted out before drawing, shown only near the screen, their room kept | `hub/js/pictures.js`, `heldPictures`, `img.held` |
| Thumbnails | asked for when their line comes into view | `coverSeen` |
| Panels | inside drawn on open | `foldPanel`'s `fill` |
| A sheet's notes | what a rule found is kept until something it depends on changes | `rowsMemo`, `notesTick` |
| Server lists | sorted within a memory budget, in passes | `profile.sort_budget` |
| Server index | streamed a line at a time; never a bucket whole | `rewrite_lines` |
| The hashing pass | 32 KB pieces, waits while any request is answered | `pass_wait`, `serving` |

**Measured, not guessed.** `cd server-cpp && make memory` (Linux) builds a folder of 20,000 files, runs the server on both profiles with a heap counter loaded ahead of libc (`test/heapcount.c`), and fails if any request or the server at rest goes over its ceiling (about a third above what was measured).

## The trap

1. **Optimising before measuring.** Write the budget, measure, then change.
2. **"It's only one copy."** One copy per open document per pane per file, on a phone with 2 GB.
3. **Variable row heights in a virtual list.** Then you must measure every row to scroll, and the virtual list stops being cheap.

## The feature

Pick one list in the hub that is not virtualised and write its **budget sheet**: the most items it will hold, the nodes per item, the most nodes drawn, the memory per item, and the time to first paint you will accept. Say whether it needs a virtual list by the numbers.

## Decision map

1. **Virtualise or paginate** a long table.
2. **Where to cache.** Per request · per visit with an invalidation tick (`rowsMemo`).
3. **What to measure.** Peak heap · time to first paint · frames dropped.

## Research targets

- **Virtual scrolling — 25 min.**
  **Done when:** you can compute which rows to draw from `scrollTop`, the viewport height and `ROW`.
- **How the browser decodes images — 25 min.**
  **Done when:** you can say why a 15 MB string of `data:` images froze the phone.

## Measure ritual

Open Organize on a scratch hub with 5,000 files (make them with a shell loop). **Numbers:** time to open, the number of row elements in the DOM (`document.querySelectorAll` on its rows), and frames dropped while flinging the scroll (DevTools → Performance).

## The slow walk

1. Read `heldPictures` and `hub/js/pictures.js` (about 80 lines).
2. Find `const ROW` in `orgFiles` and the rows it draws.
3. Run `make memory` and read its table. **Check:** you can say which line is the server at rest.
4. Write a one-line budget for a feature you want (e.g. "a tag page with 10,000 items draws under 200 nodes").

## Prove it — the three rooms

- **Interview:** "Your list of 50,000 items is slow." Virtualise with a fixed row height; draw only what's seen; measure.
- **Design review:** someone holds every thumbnail as a data URL in an array. Ask for the budget.
- **Meetup:** "My server has a memory ceiling and a test that fails if it goes over."

**Read in the code:** `hub/js/pictures.js`, `hub/app.js` (`heldPictures`, `orgFiles`, `coverSeen`, `foldPanel`, `rowsMemo`), `server-cpp/test/memory.sh`, `server-cpp/src/hub.cpp` (`Profile`, `rewrite_lines`, `pass_wait`), `EVALUATION.md`.

---

# M91 — Keeping a Large App Workable · pure modules, rules in two places, docs on every commit · (M)

> **Story.** As the one person (with several agents) changing a large app, I want each change to stay small and each rule to have one home, so that the app can keep growing without falling apart.
>
> **Acceptance criteria.**
> - You can say what "nothing of the reader in it" means for a `hub/js/` module and why it matters.
> - You can name two rules kept in two places, and what keeps them in agreement.
> - You can say what goes in `TODO.md`, `REVIEW.md` and `API.md` with a change.

## Ground Floor — Why big codebases rot

*Read this before the Briefing. It assumes you have changed code someone else wrote.*

**Look up:** a pure function; a unit test vs an integration test; "functional core, imperative shell"; what a contract test is.

**Do:** pick any function in `app.js` and decide whether it could move to `hub/js/`: does it touch `document`, `state` or the network?

## Briefing

The hub is large and changed often, by different sessions that know only what the docs tell them. Four habits keep it workable:

1. **Pure modules beside the big file.** `hub/js/*.js` (tags, rules, find, sync, kinds, uploads, meta, pictures, …) take data and return data: no DOM, no global state, "nothing of the reader in it". Each has a Node test (`npm run test:tags`, `test:rules`, `test:find`, …; about 90 test scripts in `hub/package.json`). `app.js` is the glue: DOM, state, network.
2. **A rule in two places is named in both, and tested in both.** The search's terms: `hub/js/find.js` and `search_terms`/`fold_utf8` in `hub.cpp`. Sound file types: `isAudio` in `app.js` and `is_media`/`mime_of` in `hub.cpp`. Files another program keeps: `keptBy` in `hub/js/keptby.js` and `kept_by_another` in `hub.cpp`. Affirmations' merge: `affirm.js` and `merge_affirmations`. `CLAUDE.md` lists each pair, so changing one reminds you of the other.
3. **Drafts before writes.** Organize keeps every change as a draft on the device until "Apply", which first keeps a copy of the settings and then runs fixed steps, each safe to run again (`APPLY_STEPS`, `orgApply`).
4. **Docs on every commit.** `TODO.md` (a dated section: `[x]` done, `[ ]` left), `REVIEW.md` (findings, numbered; anything about who may connect or what is served), `server-cpp/API.md` (the contract), `hub/README.md` (scripts and checks). Another agent must be able to pick up from the docs alone.

And the tests are chosen by the change: `cd hub && npm run test:changed -- --list` says which quick checks, browser checks and server-off parts the branch's diff needs (`hub/test/changed.mjs`); CI runs everything on a pull request.

## The trap

1. **Logic in the event handler.** Then it can only be tested by clicking. Move it to a pure function in `hub/js/`.
2. **Fixing one copy of a twin rule.** The search finds a word on the phone (kept copy) that the hub doesn't, or the other way round.
3. **"I'll write the docs later."** The next session repeats a decision that was already reversed.

## The feature

Move one small rule out of `app.js` into a module of its own under `hub/js/` on a branch: no DOM in it, a Node test beside the others, the import in `app.js`, the file in `sw.js`'s `SHELL`. **Check:** `npm run test:shell` and your new test pass. Write the `TODO.md` lines you would add with it.

## Decision map

1. **Split the big file now** · keep `app.js` and pull out pure parts as they appear.
2. **One implementation shared** (WASM, the engine's way) · **two implementations with shared tests** (the hub's search).
3. **Docs as prose in the repo** · a wiki · comments only.

## Research targets

- **Functional core, imperative shell — 25 min.**
  **Done when:** you can sort ten functions of `app.js` into core and shell.
- **Contract testing — 25 min.**
  **Done when:** you can say what `contract.sh` catches that a unit test wouldn't.

## Measure ritual

**Numbers:** the number of `hub/js/` modules and of `test:` scripts today (`ls hub/js | wc -l`, `grep -c '"test:' hub/package.json`), and the lines of `app.js`. Note them; check again in a month.

## The slow walk

1. `ls hub/js` and open the smallest module. **Check:** it has no `document`.
2. Run its test: `cd hub && npm run test:<name>`.
3. Find the search's two homes: `hub/js/find.js` and `grep -n "search_terms" server-cpp/src/hub.cpp`.
4. Read the newest section of `TODO.md` and the newest finding in `REVIEW.md`. **Check:** you could continue that work from them alone.
5. `cd hub && node test/changed.mjs --list` on any branch.

## Prove it — the three rooms

- **Interview:** "How do you keep a large codebase maintainable with many contributors?" Pure modules with tests, named twin rules, drafts before writes, docs with every change, tests picked by the diff.
- **Design review:** a peer changes the fold table in `find.js` only. Point to `fold_cp` in `hub.cpp`.
- **Meetup:** "Any agent can pick up my project from its docs alone."

**Read in the code:** `hub/js/` (any module and its test in `hub/test/`), `CLAUDE.md`, `TODO.md`, `REVIEW.md`, `hub/test/changed.mjs`, `hub/js/organize.js` and `orgApply` in `app.js`.
