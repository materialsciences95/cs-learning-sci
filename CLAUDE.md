# cs-learning — working instructions

A self-directed CS learning environment. The user works in small steps, irregularly. Depth over speed; explain the why.

## Layout

- `hub/` — the reader page; `server-cpp/` — the server (C++, `hubd`); `start.sh` starts it. Code, tracked in git.
- `sample/` — starter content tracked in git (the C lessons, project guides, discrete-math sources and lessons). Example material to develop the reader against.
- `data/` — the **live workspace**, ignored by git. It starts as a copy of `sample/`. The user's notes, highlights, uploads and front-page edits are here, and this is what the reader shows. Paths below are relative to `data/`.
  - `FRONTPAGE.md` — landing page; its `# Heading` is the title. The user's to edit.
  - `notes/notes.json` — the user's notes and highlights, written from the reader.
  - `responses/` — docs Claude writes in answer to the notes.
  - `references.md` — log of everything cited, with links.
  - `discrete-math/sources/` — do not edit.
  - A folder at its top may be a link to a folder elsewhere on the user's computer, served where it is rather than copied (`npm run folders` lists them; `server-cpp/API.md`, "Folders served where they are"). Those are the user's own files: never write into them, and never move or delete what such a link leads to. A response or a note about one goes in `data/` as for anything else.
  - `Focus Aid clips/<device>/`, if there: clips exported from Focus Aid (`klyle-11/focus-aidd`, `docs/hub-clip-export.md`) and uploaded, one markdown file per clip. A markdown file's front matter (a first line `---`, YAML, a line `---`) is not shown by the reader; its `tags` are tags in the hub, as if the file were put under each (`server-cpp/API.md`, "Listing"). The clip files are written by Focus Aid and replaced by its next export: do not edit them; a response about one goes in `responses/`.
- Run with `cd hub && npm start` (or `./start.sh`), then http://localhost:4321. Both run `server-cpp/hubd`; there is no Node server any more.
- The document engine, `marginalia-engine`: installed in `hub/node_modules/` from its private repository `klyle-11/annotation-engine` at a release tag (`hub/package.json`: `github:klyle-11/annotation-engine#semver:^0.8.0`; npm fetches it with git, so the machine's git must be able to read that repository), and served under `/vendor/marginalia/<version>/`, the version its `manifest.json` names (`server-cpp/src/engine.hpp`). The reader takes from it the text anchors and highlights of every document (`marginalia-engine/anchor`, `/html`), the flyout over a selection or a highlight (`/flyout`, themed by the reader's colours through its `--mg-flyout-*` variables), the find bar over a PDF, a book (its engine) and any page drawn here (`/find`, with `/html`'s `pageText` and `showFound`; themed through `--mg-find-*`), the note box's markdown keys (`/markdown`), the link picker over the note box and which notes link to which (`/picker`, `/notes`' `backlinks`, 0.8.0), and the selection and highlights on PDF and book pages; what each flyout button does, and keeping and listing the notes, stay the reader's; the package's `AGENTS.md` and `API.md` (in `hub/node_modules/marginalia-engine/`) are the rules and the reference. The hub keeps no copy of the engine's code: change the engine in its repository (until 21 October 2026, the `claude/marginalia` branch of `grounds-cc`), release it there, then move the hub to the new version here: `npm install` never does so by itself (the lockfile pins the commit); `cd hub && npm run engine` shows what is out, `npm run engine:update` moves within the range, and the lockfile is committed (`hub/README.md`; `TODO.md`, "The document engine").
- Devbox, the console (31 October 2026): a page of its own, first in the Code section (`devbox:console`, `showConsole` in `app.js`), for small programs typed and run on the device as in a browser's console (JavaScript, TypeScript; more planned), not for running a codebase's files. It is its own package, `klyle-11/devbox` (public), installed and served as the engine is (`hub/package.json` `github:klyle-11/devbox#semver:^0.1.0`; `/vendor/devbox/<version>/`, its runner with eval and nothing else: `REVIEW.md` 106); change it there (its `AGENTS.md`, `API.md`, `TODO.md`), release it, then `npm run devbox:update` here. Nothing is ever run on another computer. Its plan: `TODO.md` here ("Devbox") and its own `TODO.md`.
- Scanning (4 November 2026): photos of printed or handwritten pages made into one PDF on the device, the words Tesseract finds written into it as invisible text, so it is annotated as any PDF (`hub/js/scan.js`, nothing of the reader in it; `openScan`/`addOrScan` in `app.js`; `REVIEW.md` 112). Tesseract (tesseract.js, its core and English model, pinned in `hub/package.json`) is served under `/vendor/ocr/` and kept by the service worker when first used. Handwriting is read poorly: say so rather than promise it. Since 5 November 2026 each page has its own turn, clean-up and "words", and a scan carries its recipe and the photos as taken inside the PDF (embedded files), so "edit scan" can add, move, take out, turn and re-clean its pages; the edit replaces the file at the same path and moves the notes with their pages (`TODO.md`, "Scanning, next", item 3; `REVIEW.md` 113). Planned (5 November 2026): moving into the engine as `marginalia-engine/scan` with the engine's own OCR (ocrs, models as `.onnx`), and a per-document "Read the text" switch with box highlights for handwriting (`TODO.md`, "Scanning, next").
- Thumbnails (12 November 2026): a sound file's is its album's picture (the folder's cover or a picture beside the tracks) or the artwork inside it, read by ranges; a markdown document's, an HTML page's and a source file's is its first part drawn small as a page (`hub/js/thumbs.js`, nothing of the reader in it; `fileThumb` in `app.js`; `npm run test:thumbs`). Any file with none of its own takes the picture in its own folder (`artOf`). Made from the copy on the device when kept, so they show offline; keeping a track keeps its album's picture. A thumbnail can be hidden from an item's menu, on every device: `hub.json`'s `"thumbsOff"` (`server-cpp/API.md`), kept on the device too and sent when the hub answers (`TODO.md`, "Thumbnails for sound files, markdown, HTML and source; the folder's picture; hiding one"). A folder's picture is chosen by the reader (`folderCoverUrl`: its cover, a picture, a song's artwork, a book's or PDF's cover, last its first document drawn small; its sign only when none of these); it can be changed from the folder's menu (a file in it, or a different picture each visit): `hub.json`'s `"folderPics"`, kept and sent the same way (`chooseFolderPicture`).
- Adding things (12 November 2026): one "+" over the file list (`newBtn` in `app.js`) opens a menu of the four ways to add (files, a scan, a folder, a tag); the old four buttons are in the page, not shown, and are still what the code and the checks press. Files added go through a dialog (`addOrScan`), as folders do (`offerUpload`), and both have "Tags" (`tagField`). A tag is added to with `askAddTag` ("+ Add…"), a collection with `askAdd`; picking (`startPick`) is the other way, into a tag (`pick.tag`) or a collection (`pick.into`) with no name asked. Keep the list's controls few: a new action goes in a menu or behind "more…", not as one more button on a narrow panel (`REVIEW.md` 121).
- Gauntlet pages (3 November 2026): the modules of the user's Gauntlet workbook (`klyle-11/gauntlet-html-reader`, public), its site's pages or its "Export HTML" files, get a bar above them in the reader for their skin (Dots, Classic, the reader's theme) and light or dark (`gauntletBar` in `app.js`; `REVIEW.md` 109). `hub/js/gauntlet.js` is a generated copy of that workbook's styles, for a page uploaded without its `assets/` folder: do not edit it by hand; `node hub/js/gauntlet.js --from <its folder>` writes it again.
- `EVALUATION.md` — how to evaluate the hub as a whole (lenses, bars, blind spots, the scorecard; `npm run evaluate`, `server-cpp/test/pentest.py`); its findings go in `REVIEW.md`.
- `REVIEW.md` — findings and their state; `TODO.md` — the plan; `CERTIFICATES.md` — the hub's certificate authority; `SUITE.html` — what every app that uses that authority follows ("Building the hub", below); `server-cpp/API.md` — the contract between page and server. Keep these in step with the code when it changes.

## Docs on every commit

Several agents work on this repository and on the ones beside it, and each knows only what the docs tell it. So every commit brings the docs it touches up to date in the same commit, not later: what changed, why, what was checked (and what was not, e.g. Windows), and what is left. Another agent should be able to pick up from the docs alone, without reading the history.

- Here: `TODO.md` (a dated section for the work, `[x]` done and `[ ]` left), `REVIEW.md` (findings and fixes; any change to what is served or who may connect), `server-cpp/API.md` (the contract), `hub/README.md` (scripts and what the browser suite checks), `CERTIFICATES.md`, `WINDOWS.md`, and this file when a convention or a data shape changes.
- The document engine: `TODO.md` here ("The document engine"), and the engine's own repository (`klyle-11/annotation-engine`: its `README.md`, `TODO.md`, `docs/`) when the engine or the way the hub uses it changes. A change made in both (the anchors are one) is written up in both.
- Do not change OSL (`klyle-11/osl-social-library-pwa`) from work here, docs included: changes are made in this repository and the engine's only. OSL is to take up the engine once it is fully extracted from this hub (`TODO.md`, "The document engine": every step there done), and not before.

## Working on the hub's code

- The server must keep building on macOS, Linux (Raspberry Pi) and Windows. Anything system-specific goes in `server-cpp/src/platform.hpp`, with both halves written; `WINDOWS.md` says what has been tried where. The Windows half builds and passes the tests (MSYS2 UCRT64): after touching it, build and test on Windows or say that it was not.
- Start scripts are in `hub/package.json`; each has a `:win` twin for Windows. Add both when adding one.
- Build: `cd server-cpp && make`. Test: `make test` (compares answers with `test/expected.txt`; after an intended change, read the differences, then `UPDATE=1 ./test/contract.sh`).
- The user's hub is usually running, and on Windows a running `hubd.exe` cannot be replaced: `make` then fails at the link, and `make test` would test the old program. Claude builds and tests its own copy instead, `server-cpp/build/hubd-own`: `npm run test:own:win` (`make test-own`; to record, `UPDATE=1` in front). Never stop the user's hub to build; tell them the server needs a restart to pick the change up.
- A server change needs the server restarted. A page change (`hub/`) shows one reload late: the reader opens from the copy it kept and then offers "a newer version is ready".
- Try things on a scratch copy, never on `data/`: `PORT=4396 HUB_STATE=<dir> ./start.sh data-test --workspaces <dir>`. Put scratch state under `server-cpp/build/` (ignored by git).
- The real state folder is `~/.config/hub` (certificates, paired devices, `served.json`: the folders served where they are). Do not make, replace or delete certificates there without being asked: every device that trusts the hub has to follow by hand.
- Any change to who may connect, what is served, or how certificates are made gets a line in `REVIEW.md` and, if it affects devices, in `CERTIFICATES.md`.

New learning material the user should keep goes in `data/` (so they see it) and, if it is meant as part of the starter set, in `sample/` too. Never commit anything from `data/`. For testing, work on a scratch copy (`data-test/`, also ignored), not on `data/`.

## Building the hub

Memory efficiency and safety come first on every platform the hub runs on: a computer, a Raspberry Pi and Windows. Nothing grows with the number of files without a budget, nothing is held twice when it can be shared, files are moved in pieces, and a file the server cannot read is never written over. The same code does this everywhere; only the limits differ, set per platform in the profiles in `server-cpp/src/hub.cpp` (`desktop`, and `small` for a Raspberry Pi; see `server-cpp/API.md`, "Device profile"). Check a change against the small profile too (`HUBD_ARGS="--profile small" ./test/contract.sh`: only the device's own answers, the quota among them, should differ), and run `make memory` in `server-cpp/` (Linux): it measures the server on 20,000 files on both profiles and fails if either goes over its ceiling.

The ESP32 board was retired on 19 October 2026: its firmware, its profiles and the server code only it needed are gone from `main` (they are in git history, and on the `claude/esp32-store-tier` branch).

Other devices reach the hub at one name, `https://learner-servr.local:4321`, whatever the computer's IP address: the server announces it on the home network (`sys::announce` in `platform.hpp`), and an authority made now vouches for that name and nothing else (`secure.hpp`; `CERTIFICATES.md`). This computer itself uses `http://localhost:4321`, which needs no certificate.

The suite (10 November 2026): other apps of the user's use the hub's authority, reading `cert.pem`, `key.pem` and `cert.names` from the state folder of the computer they run on: Time and Money (`klyle-11/inventory-and-schedule`, branch `time-and-money`, port 47822; it announces the name itself where no hub listens) and the job app's companion (`klyle-11/job-app-app`, port 8787). Each computer has a name of its own, because a name is answered by one computer at a time: `learner-servr.local` is the one that runs the hub, and any other is `<label>.learner-servr.local`, with a certificate made here by `cd hub && npm run suite:computer -- <label> <new folder>` (`hub/suite.mjs`: it reads the issuer and writes nothing into the state folder; `npm run suite:check` says whether what is in a hub folder is right, reading only; `npm run test:suite`). `SUITE.html` is the convention, given to the agents of those apps, and its table of ports is the register; `SUITE.pdf` is printed from it (A4, two pages): after changing the one, print the other. A change to the state folder's files, to the names a certificate carries or to the announcement reaches those apps too (`REVIEW.md` 117, 118; `CERTIFICATES.md`, top; `TODO.md`, "One authority, a name for each computer").

## The reader on a phone, offline

The hub is installed on the user's phone (an iPhone) as a home-screen web app and used there heavily; reading what was downloaded with the hub out of reach is a core requirement, not an extra.

- Storage quota, eviction, and how the Cache API (the service worker's `hub-shell-v1`: the page, PDF.js, the engine) and IndexedDB (`local.js`: the kept copies) behave are first-class. Before blaming the device, look at what the browser reports (`navigator.storage.estimate()`, `persisted()` / `persist()`) and at the platform's own limits (Safari's per-site quota and its 7-day eviction of sites not persisted; Android Chrome's), and say which it was.
- Never report a download as saved until it has been read back from this device's storage, and is openable without the server (a PDF also needs what draws it kept: `keepViewer` in `app.js`; a file of saved links its gallery: `keepCards`). Quota errors are shown in the UI with what the browser reports, never as a generic failure (`noteRefusal`; `REVIEW.md` 83).
- The workspace's front page (`config.front`) is always kept on the device and cannot be removed from it; where its keep button was, a mark opens a flyout of the connection (online, the server, last connected): `pinned`, `statusFlyout` in `app.js` (`REVIEW.md` 121). Do not add a way to remove it.
- Test such a change with the server's process stopped, not only with the browser's offline switch: `cd hub && npm run test:offline` (`hub/README.md`).
- Open a pull request for review rather than pushing to `main`.

## Several threads at once

When several threads (Claude sessions) are working on this repository at the same time, do not open a pull request, or run CI, for each one as it finishes. Wait until all of them are done, then make one joint pull request with all their work and let CI run once on it. A thread that finishes first pushes its branch and waits (saying so), rather than opening its own.

## Notes

Each entry in `notes/notes.json`:

```json
{ "id": "...", "doc": "discrete-math/sources/1-functions-and-proofs.md", "heading": "slug", "headingText": "4.1 Injective",
  "quote": "text span the note is pinned to, may be empty", "type": "highlight type id from hub.json, may be empty",
  "text": "what the user wrote, empty for a bare highlight", "ts": "ISO time", "status": "open" }
```

A highlight made in the reader may also carry `"anchor": { "block", "nth", "start", "before", "after", "prev", "next" }`: where in the document its `quote` is (see the document engine's `marginalia-anchor.hpp`, in `hub/node_modules/marginalia-engine/dist/`; `prev` and `next`, the neighbouring blocks, are on anchors made since 21 October 2026 and absent from older ones). Leave it as it is; a note written here (a terminal question) has none. One made on a PDF or on a page of a book may carry `"mg": { "doc", "anchor" }` as well: the file's SHA-256 and the document engine's own anchor. Leave that as it is too.

A highlight on a PDF's page carries `"mg": { "doc", "anchor" }` instead: the file's SHA-256 and the document engine's anchor (`hub/node_modules/marginalia-engine/API.md`, "Anchor"). Its `headingText` is the page ("page 12") and its `heading` is empty. Leave `mg` exactly as it is: the engine finds the words by it. On a scan the hub made, the reader itself moves `mg` when the scan is edited (`unit` `p<N>` and `unitIndex` the page's new place, `doc` the new file's SHA-256); a note on a page taken out of the scan has `unit: "removed"` and `headingText` "page N, taken out of this scan": its page is gone, not the note.

A note carried to another version of its document (the reader's "carry them here", 25 October 2026) is a copy: it also has `"from": { "id", "doc", "at" }` (the note it was copied from), `"placed"` (`exact`, `nearby`, `fuzzy`, `heading` or `lost`: how its words were found in this version) and, where they differed, `"quoteFrom"` (the words on the original). Leave them as they are; answer it as any note (the original stays where it was, and may be answered too).

A note's `text` may link to another annotation (10 November 2026): `[words](ann:<id>)`, the id of any note or highlight in any document; older ones are `[words](path#note:<id>)` and mean the same (the id is what counts, not the path). The reader shows them collapsed, opens them in place, and lists "linked from" under the note linked to. A note written here may link so; never rewrite a user's link from one form to the other.

A note on a sound or video file carries `"media": { "t", "end" }` instead: the moment it is on, in seconds from the start (`end`, if there, makes it a stretch). Its `headingText` is that time ("12:34" or "12:34–13:10"), its `heading` and usually its `quote` are empty. Claude cannot watch or listen to the file: answer from the note's text, the file's name and folder, and any transcript or notes beside it, and say so where the moment itself would be needed.

A note's `text` is markdown, and the reader draws it so (headings, lists, `**bold**`, code between ```` ``` ```` lines coloured by the language named after them, links), keeping a line break where it was typed and showing any HTML in it as typed; a note written here may use it. A note's `text` may hold pictures, `![words](path)`, the path a file of the workspace's (one pasted into the note box is in `inbox/`, its name `pasted <time>.png`); the reader shows them small. Leave them as they are; Claude can look at the file at that path in `data/` where it helps to answer.

`status` is `highlight` for a highlight with no note (nothing to answer — but its type name, e.g. "Unclear" or "Question", says how the user read that passage and is useful context), `open` for a note awaiting a reply, `answered` once replied to. Type names and colours are in `hub.json` under `highlights`.

## When the user asks to assess / answer the notes

1. Read `notes/notes.json`; take the entries with `"status": "open"`. Read the surrounding section for each (use `doc` + `heading` + `quote`).
2. Group related notes. For each group write or extend a doc in `responses/` (`NN-short-topic.md`, starting with a `# Title`). It should:
   - supply the background that would let the user answer their own question,
   - say plainly where an observation is right and reinforce it, and where it is off and why,
   - show the code parallel where one genuinely exists (C for systems topics, C++ for discrete maths),
   - link back to the section: `[4.1 Injective](../discrete-math/sources/1-functions-and-proofs.md#4-1-injective-one-to-one)` (heading slugs are lowercase, non-alphanumerics → `-`).
3. On each note set `"status": "answered"`, `"reply"` (2–4 sentence direct answer, markdown), `"replyDoc"` (`responses/NN-topic.md#heading-slug`), `"replyTs"`. Never change the user's `text` or `quote`.
4. Add anything cited to `references.md`. Check a link resolves before logging it; do not write URLs from memory.

The reader live-reloads, so replies appear under the notes as the files are saved.

## Questions asked in the terminal

When the user asks a concept question in a session here, also append it to `notes/notes.json` as an answered note (their question as `text`, the answer as `reply`, `doc` set to the document it relates to) so the reader keeps the full log.
